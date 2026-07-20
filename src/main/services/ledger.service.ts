// Instrumentation Brain Ledger (route « emit au bord du SDK »).
//
// Ce module NE calcule AUCUNE télémétrie : il capte le message `result` du SDK
// (qui porte déjà usage/modelUsage/total_cost_usd) et le passe tel quel à
// l'émetteur partagé `brain-ledger emit --from-claude-json -`. Toute la logique
// de comptage de tokens, de tarification et d'écriture du ledger vit dans le
// repo contrat (bb-observable-ledger), jamais copiée ici.
//
// Invariants : ne jette jamais (une panne du ledger ne casse pas l'app) ;
// n'émet rien si la config `ops/metrics/ledger.config.json` est absente
// (projet non branché) ou si aucun message `result` n'est disponible.

import { spawn as realSpawn } from 'node:child_process';
import { existsSync as realExistsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

interface StdinLike {
  write(chunk: string): void;
  end(): void;
}
interface StderrLike {
  on(event: 'data', cb: (chunk: unknown) => void): void;
}
interface ChildLike {
  stdin: StdinLike | null;
  stderr: StderrLike | null;
  on(event: 'error', cb: (err: Error) => void): void;
  on(event: 'close', cb: (code: number | null) => void): void;
}
export type SpawnLike = (cmd: string, args: string[], opts: { cwd: string }) => ChildLike;

export interface EmitLedgerArgs {
  projectRoot: string;
  pipelineId: string;
  units: Record<string, number>;
  status: 'success' | 'partial' | 'failure';
  claudeResult?: unknown;
  gitMode?: 'none' | 'commit' | 'commit_push';
  ledgerBin?: string;
  // Injections (tests) :
  spawn?: SpawnLike;
  existsSync?: (p: string) => boolean;
  log?: (msg: string) => void;
}

export interface EmitLedgerResult {
  emitted: boolean;
  reason?: string;
}

const CONFIG_REL = ['ops', 'metrics', 'ledger.config.json'];

// L'app packagée lancée par le Finder n'hérite pas du PATH du shell de login
// (~/bin est absent), donc un simple `brain-ledger` échouerait (spawn ENOENT).
// On résout un chemin absolu : override env, puis emplacements usuels sous le
// home, sinon on retombe sur le PATH (cas terminal/CLI, où il est présent).
function resolveLedgerBin(existsSync: (p: string) => boolean): string {
  const override = process.env.BREVES_LEDGER_BIN;
  if (override) return override;
  const home = homedir();
  for (const cand of [join(home, 'bin', 'brain-ledger'), join(home, '.local', 'bin', 'brain-ledger')]) {
    if (existsSync(cand)) return cand;
  }
  return 'brain-ledger';
}

// Convention figée de l'émetteur : un `--units kind=count` par dénominateur ;
// au moins un élément est requis par le contrat 1.1.
function unitArgs(units: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(units)) {
    out.push('--units', `${k}=${Math.max(0, Math.trunc(v))}`);
  }
  return out.length ? out : ['--units', 'breve=0'];
}

export async function emitLedger(args: EmitLedgerArgs): Promise<EmitLedgerResult> {
  const {
    projectRoot,
    pipelineId,
    units,
    status,
    claudeResult,
    gitMode = 'commit',
    ledgerBin,
    spawn = realSpawn as unknown as SpawnLike,
    existsSync = realExistsSync,
    log = (m: string) => console.error(m),
  } = args;
  const bin = ledgerBin ?? resolveLedgerBin(existsSync);

  // Diagnostic (BREVES_LEDGER_DEBUG=1) : trace la pipeline et les CLÉS de modelUsage.
  // Utile pour repérer une nouvelle variante d'id de modèle (une clé absente de la
  // grille fait échouer l'émission). On lit les clés via Object.keys — fiable, à la
  // différence d'un JSON.stringify du message SDK (objet à toJSON allégé).
  if (process.env.BREVES_LEDGER_DEBUG) {
    const mu =
      claudeResult && typeof claudeResult === 'object'
        ? (claudeResult as { modelUsage?: Record<string, unknown> }).modelUsage
        : undefined;
    log(`[ledger] appel: pipeline=${pipelineId} status=${status} modelUsage=[${mu ? Object.keys(mu).join(', ') : 'n/a'}]`);
  }

  if (claudeResult == null) return { emitted: false, reason: 'no-result' };
  if (!existsSync(join(projectRoot, ...CONFIG_REL))) return { emitted: false, reason: 'no-config' };

  const cliArgs = [
    'emit',
    '--from-claude-json',
    '-',
    '--pipeline-id',
    pipelineId,
    '--status',
    status,
    '--git',
    gitMode,
    ...unitArgs(units),
  ];
  // Message d'erreur volontairement absent : zéro contenu client dans le ledger.
  if (status === 'failure') cliArgs.push('--error-type', 'skill_failure');

  return await new Promise<EmitLedgerResult>((resolve) => {
    let child: ChildLike;
    try {
      child = spawn(bin, cliArgs, { cwd: projectRoot });
    } catch (e) {
      log(`[ledger] spawn impossible (${(e as Error).name}) — événement non émis`);
      resolve({ emitted: false, reason: 'spawn-failed' });
      return;
    }
    let stderr = '';
    let settled = false;
    const done = (r: EmitLedgerResult): void => {
      if (settled) return;
      settled = true;
      resolve(r);
    };
    child.stderr?.on('data', (c) => {
      stderr += String(c);
    });
    child.on('error', (e) => {
      log(`[ledger] emit erreur process (${e.name}) — événement non émis`);
      done({ emitted: false, reason: 'proc-error' });
    });
    child.on('close', (code) => {
      if (code === 0) {
        log(`[ledger] émis: ${pipelineId} ${JSON.stringify(units)} (${status})`);
        done({ emitted: true });
      } else {
        const tail = stderr.trim().split('\n').slice(-3).join(' | ');
        log(`[ledger] emit code ${code} — ${tail}`);
        done({ emitted: false, reason: `exit-${code}` });
      }
    });
    try {
      child.stdin?.write(JSON.stringify(claudeResult));
      child.stdin?.end();
    } catch (e) {
      log(`[ledger] écriture stdin échouée (${(e as Error).name})`);
    }
  });
}
