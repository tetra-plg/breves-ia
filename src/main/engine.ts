import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runSkill as realRunSkill, runRaw as realRunRaw } from '@main/services/llm.service';
import type { RunResult, RunRawResult, StreamEvent } from '@main/services/llm.service';
import { emitLedger as realEmitLedger } from '@main/services/ledger.service';
import { readSoul as realReadSoul } from '@main/io/soul.io';
import type { SoulSummary } from '@main/io/soul.io';
import { listEditions as realListEditions } from '@main/io/editions.io';
import type { EditionSummary } from '@main/io/editions.io';
export type { EditionSummary };
import { loadEngineConfig, buildWikiMcp, expandHome } from '@main/io/env';
import type { WikiMcp } from '@main/io/env';
import type { UserConfig } from '@main/io/config';
import {
  parseSoul,
  replaceSoulSections,
  replaceSoulEchantillons,
  type Soul,
  type Echantillon,
  type SoulSectionEdits,
} from '@domain/soul';
import { parseAgent, toAgentDefinition, serializeAgent, type Agent, type AgentDefinition } from '@domain/agents';
import { parseCommand, serializeCommand, type Command, type CommandEdits } from '@domain/commands';
export type { CommandEdits };

const SOUL_PARTS = ['.claude', 'breves-ia', 'SOUL.md'];

export interface EngineDeps {
  bbDir: string;
  repoDir: string;
  claudeBin: string;
  claudeConfigDir?: string;
  wikiMcp?: WikiMcp;
  runSkill: typeof realRunSkill;
  runRaw: typeof realRunRaw;
  // Instrumentation Brain Ledger (optionnelle : no-op si absente ou si le projet
  // n'a pas de config ledger). Câblée dans defaultDeps.
  emitLedger?: typeof realEmitLedger;
  readSoul: (baseDir: string) => SoulSummary;
  listEditions: (bbDir: string) => EditionSummary[];
  readFile: (p: string) => string;
  writeFile: (p: string, t: string) => void;
  readdir: (p: string) => string[];
}

export function defaultDeps(env: NodeJS.ProcessEnv = process.env, userConfig: UserConfig = {}): EngineDeps {
  const { bbDir, repoDir, claudeBin, claudeConfigDir, wikiMcp } = loadEngineConfig(env, userConfig);
  return {
    bbDir,
    repoDir,
    claudeBin,
    claudeConfigDir,
    wikiMcp,
    runSkill: realRunSkill,
    runRaw: realRunRaw,
    emitLedger: realEmitLedger,
    readSoul: realReadSoul,
    listEditions: realListEditions,
    readFile: (p) => readFileSync(p, 'utf8'),
    writeFile: (p, t) => writeFileSync(p, t, 'utf8'),
    readdir: (p) => readdirSync(p),
  };
}

export function applyConfig(deps: EngineDeps, patch: UserConfig, env: NodeJS.ProcessEnv = process.env): void {
  if (patch.bbDir != null) deps.bbDir = patch.bbDir;
  if (patch.repoDir != null) deps.repoDir = patch.repoDir;
  if (patch.claudeBin != null) deps.claudeBin = patch.claudeBin;
  if (patch.claudeConfigDir != null) deps.claudeConfigDir = expandHome(patch.claudeConfigDir);
  deps.wikiMcp = buildWikiMcp(env, deps.bbDir);
}

export function loadAgents(deps: EngineDeps): { defs: Record<string, AgentDefinition>; byName: Record<string, Agent> } {
  const dir = join(deps.repoDir, '.claude', 'agents');
  let files: string[] = [];
  try {
    files = deps.readdir(dir);
  } catch {
    return { defs: {}, byName: {} };
  }
  const defs: Record<string, AgentDefinition> = {};
  const byName: Record<string, Agent> = {};
  for (const f of files.filter((x) => x.endsWith('.md'))) {
    const a = parseAgent(deps.readFile(join(dir, f)));
    if (!a.name) continue;
    byName[a.name] = a;
    if (a.enabled) defs[a.name] = toAgentDefinition(a);
  }
  return { defs, byName };
}

export function getSoul(deps: EngineDeps): Soul | null {
  try {
    return parseSoul(deps.readFile(join(deps.repoDir, ...SOUL_PARTS)));
  } catch {
    return null;
  }
}

export function saveSoulSections(deps: EngineDeps, edits: SoulSectionEdits): { ok: boolean; error?: string } {
  const req: (keyof SoulSectionEdits)[] = ['quiParle', 'audience', 'voix', 'lignesRouges'];
  for (const k of req) {
    if (typeof edits?.[k] !== 'string' || !edits[k].trim()) return { ok: false, error: `${k} vide` };
  }
  try {
    const raw = deps.readFile(join(deps.repoDir, ...SOUL_PARTS));
    deps.writeFile(join(deps.repoDir, ...SOUL_PARTS), replaceSoulSections(raw, edits));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function saveSoulEchantillons(deps: EngineDeps, entries: Echantillon[]): { ok: boolean; error?: string } {
  if (!Array.isArray(entries) || entries.length > 3) return { ok: false, error: 'max 3 échantillons' };
  if (entries.some((e) => typeof e?.texte !== 'string' || !e.texte.trim())) {
    return { ok: false, error: 'échantillon vide' };
  }
  try {
    const path = join(deps.repoDir, ...SOUL_PARTS);
    deps.writeFile(path, replaceSoulEchantillons(deps.readFile(path), entries));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

// Lit une édition archivée. Nom strictement validé (anti-traversal). Renvoie null sinon.
export function readEdition(deps: EngineDeps, file: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}-breves-ia-merim(-[a-z0-9-]+)?\.md$/.test(String(file))) return null;
  try {
    return deps.readFile(join(deps.bbDir, 'raw', 'notes', file));
  } catch {
    return null;
  }
}

export interface DispatchArgs {
  skill: string;
  inputs: Record<string, unknown>;
  onEvent?: (ev: StreamEvent) => void;
}

// Dénominateur `breve` par pipeline : verify compte les sujets vérifiés (sortie),
// draft et archive comptent les brèves reçues en entrée (`topics`).
function breveCount(skill: string, inputs: Record<string, unknown>, r: RunResult): number {
  if (skill === 'breves-verify') {
    const topics = r.ok ? (r.value as { topics?: unknown[] } | null)?.topics : undefined;
    return Array.isArray(topics) ? topics.length : 0;
  }
  return Array.isArray(inputs.topics) ? (inputs.topics as unknown[]).length : 0;
}

export async function dispatch({ skill, inputs, onEvent }: DispatchArgs, deps: EngineDeps): Promise<RunResult> {
  const { defs, byName } = loadAgents(deps);
  const finalInputs: Record<string, unknown> = { ...inputs };
  if (skill === 'breves-verify' && finalInputs.sceptique == null) {
    const s = byName.sceptique;
    finalInputs.sceptique = s && s.enabled && s.mode ? s.mode : 'off';
  }
  if (skill === 'breves-draft' && finalInputs.redacteur == null) {
    const r = byName.redacteur;
    finalInputs.redacteur = r && r.enabled ? 'on' : 'off';
  }
  const r = await deps.runSkill({
    skill,
    inputs: finalInputs,
    bbDir: deps.repoDir,
    pathToClaudeCodeExecutable: deps.claudeBin,
    claudeConfigDir: deps.claudeConfigDir,
    mcpServers: deps.wikiMcp ? { 'boiling-brain-wiki': deps.wikiMcp } : undefined,
    agents: Object.keys(defs).length ? defs : undefined,
    onEvent,
  });
  // Émission Brain Ledger au bord du SDK (jamais bloquante). `/ingest` (runRaw)
  // n'est pas instrumenté : il reste volontairement hors ledger.
  if (deps.emitLedger) {
    try {
      await deps.emitLedger({
        projectRoot: deps.repoDir,
        pipelineId: skill,
        units: { breve: breveCount(skill, finalInputs, r) },
        status: r.ok ? 'success' : 'failure',
        claudeResult: (r as { claudeResult?: unknown }).claudeResult,
      });
    } catch {
      // le ledger ne casse jamais l'app
    }
  }
  // On ne renvoie pas `claudeResult` au renderer (message result volumineux, interne).
  return r.ok ? { ok: true, value: r.value } : { ok: false, error: r.error };
}

export interface Dashboard {
  soul: SoulSummary | null;
  editions: EditionSummary[];
}

export function getDashboard(deps: EngineDeps): Dashboard {
  let soul: SoulSummary | null = null;
  try {
    soul = deps.readSoul(deps.repoDir);
  } catch {
    soul = null;
  }
  let editions: EditionSummary[] = [];
  try {
    editions = deps.listEditions(deps.bbDir);
  } catch {
    editions = [];
  }
  return { soul, editions };
}

export function getAgents(deps: EngineDeps): Agent[] {
  const { byName } = loadAgents(deps);
  return Object.values(byName).sort((a, b) => a.name.localeCompare(b.name));
}

export interface AgentEdits {
  systemPrompt: string;
  model?: string;
  tools?: string[];
  enabled?: boolean;
  mode?: string;
  description?: string;
}

// Rejette un nom qui sortirait du dossier cible (séparateurs ou `..`) — anti path-traversal.
function isSafeName(name: string): boolean {
  return !!name && !/[\\/]/.test(name) && !name.includes('..');
}

export function saveAgent(deps: EngineDeps, name: string, edits: AgentEdits): { ok: boolean; error?: string } {
  if (!isSafeName(name)) return { ok: false, error: 'nom invalide' };
  if (typeof edits?.systemPrompt !== 'string' || !edits.systemPrompt.trim()) {
    return { ok: false, error: 'prompt vide' };
  }
  const path = join(deps.repoDir, '.claude', 'agents', `${name}.md`);
  try {
    const current = parseAgent(deps.readFile(path));
    const merged: Agent = {
      ...current,
      model: edits.model ?? current.model,
      tools: edits.tools ?? current.tools,
      systemPrompt: edits.systemPrompt,
      enabled: edits.enabled ?? current.enabled,
      mode: edits.mode ?? current.mode,
      description: edits.description ?? current.description,
    };
    deps.writeFile(path, serializeAgent(merged));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function loadCommands(deps: EngineDeps): Command[] {
  const dir = join(deps.repoDir, '.claude', 'commands');
  let files: string[] = [];
  try {
    files = deps.readdir(dir);
  } catch {
    return [];
  }
  const out: Command[] = [];
  for (const f of files.filter((x) => x.endsWith('.md'))) {
    const { description, body } = parseCommand(deps.readFile(join(dir, f)));
    out.push({ name: f.replace(/\.md$/, ''), description, body });
  }
  return out;
}

export function getCommands(deps: EngineDeps): Command[] {
  return loadCommands(deps).sort((a, b) => a.name.localeCompare(b.name));
}

export function saveCommand(deps: EngineDeps, name: string, edits: CommandEdits): { ok: boolean; error?: string } {
  if (!isSafeName(name)) return { ok: false, error: 'nom invalide' };
  if (typeof edits?.body !== 'string' || !edits.body.trim()) {
    return { ok: false, error: 'corps vide' };
  }
  const path = join(deps.repoDir, '.claude', 'commands', `${name}.md`);
  try {
    deps.writeFile(path, serializeCommand({ description: edits.description ?? '', body: edits.body }));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export interface ArchiveArgs {
  teamsText: string;
  topics: unknown[];
  sources: unknown[];
  leconSOUL?: string;
  onEvent?: (ev: StreamEvent) => void;
}

export async function archiveAndIngest(
  { teamsText, topics, sources, leconSOUL, onEvent }: ArchiveArgs,
  deps: EngineDeps,
): Promise<RunResult & { ingest?: RunRawResult }> {
  const archiveResult = await dispatch(
    { skill: 'breves-archive', inputs: { teamsText, topics, sources, leconSOUL }, onEvent },
    deps,
  );
  if (!archiveResult.ok) return archiveResult;
  const ingest = await deps.runRaw({
    prompt: '/ingest',
    cwd: deps.bbDir,
    pathToClaudeCodeExecutable: deps.claudeBin,
    claudeConfigDir: deps.claudeConfigDir,
    mcpServers: deps.wikiMcp ? { 'boiling-brain-wiki': deps.wikiMcp } : undefined,
    onEvent,
  });
  return { ...archiveResult, ingest };
}
