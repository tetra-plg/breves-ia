import { test } from 'vitest';
import assert from 'node:assert/strict';
import os from 'node:os';
import { join } from 'node:path';
import { emitLedger } from '@main/services/ledger.service';

// Faux enfant contrôlable (imite ChildProcess pour stdin/stderr/close).
function makeFakeChild() {
  const listeners = {};
  const stdin = [];
  return {
    stdin: { write: (s) => stdin.push(String(s)), end: () => {} },
    stderr: { on: (ev, cb) => { if (ev === 'data') listeners.data = cb; } },
    on: (ev, cb) => { listeners[ev] = cb; },
    _stdin: stdin,
    _fire: (ev, arg) => listeners[ev] && listeners[ev](arg),
  };
}

const RESULT = { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.12, modelUsage: {} };

test('emitLedger no-op si aucun message result', async () => {
  let called = false;
  const r = await emitLedger({
    projectRoot: '/repo', pipelineId: 'breves-verify', units: { breve: 3 }, status: 'success',
    claudeResult: undefined,
    spawn: () => { called = true; return makeFakeChild(); }, existsSync: () => true, log: () => {},
  });
  assert.equal(r.emitted, false);
  assert.equal(r.reason, 'no-result');
  assert.equal(called, false);
});

test('emitLedger no-op si config ledger absente (projet non branché)', async () => {
  let called = false;
  const r = await emitLedger({
    projectRoot: '/repo', pipelineId: 'breves-verify', units: { breve: 3 }, status: 'success',
    claudeResult: RESULT,
    spawn: () => { called = true; return makeFakeChild(); }, existsSync: () => false, log: () => {},
  });
  assert.equal(r.emitted, false);
  assert.equal(r.reason, 'no-config');
  assert.equal(called, false);
});

test('emitLedger passe le JSON result à emit --from-claude-json et émet sur succès', async () => {
  let captured = null;
  const p = emitLedger({
    projectRoot: '/repo', pipelineId: 'breves-verify', units: { breve: 3 }, status: 'success',
    claudeResult: RESULT, ledgerBin: 'brain-ledger',
    spawn: (cmd, args, opts) => { captured = { cmd, args, opts, child: makeFakeChild() }; return captured.child; },
    existsSync: () => true, log: () => {},
  });
  captured.child._fire('close', 0);
  const r = await p;
  assert.equal(r.emitted, true);
  assert.equal(captured.cmd, 'brain-ledger');
  assert.equal(captured.opts.cwd, '/repo');
  assert.deepEqual(captured.args, [
    'emit', '--from-claude-json', '-',
    '--pipeline-id', 'breves-verify',
    '--status', 'success',
    '--git', 'commit',
    '--units', 'breve=3',
  ]);
  assert.equal(captured.child._stdin.join(''), JSON.stringify(RESULT));
});

test('emitLedger sur échec ajoute --error-type sans message (zéro contenu client)', async () => {
  let captured = null;
  const p = emitLedger({
    projectRoot: '/repo', pipelineId: 'breves-draft', units: { breve: 0 }, status: 'failure',
    claudeResult: RESULT,
    spawn: (cmd, args) => { captured = { args, child: makeFakeChild() }; return captured.child; },
    existsSync: () => true, log: () => {},
  });
  captured.child._fire('close', 0);
  await p;
  assert.ok(captured.args.includes('--status'));
  assert.equal(captured.args[captured.args.indexOf('--status') + 1], 'failure');
  assert.ok(captured.args.includes('--error-type'));
  assert.equal(captured.args[captured.args.indexOf('--error-type') + 1], 'skill_failure');
  // aucun --error-message
  assert.equal(captured.args.includes('--error-message'), false);
});

test('emitLedger tronque le count en entier ≥ 0', async () => {
  let captured = null;
  const p = emitLedger({
    projectRoot: '/repo', pipelineId: 'breves-verify', units: { breve: 3.9 }, status: 'success',
    claudeResult: RESULT,
    spawn: (cmd, args) => { captured = { args, child: makeFakeChild() }; return captured.child; },
    existsSync: () => true, log: () => {},
  });
  captured.child._fire('close', 0);
  await p;
  assert.equal(captured.args[captured.args.indexOf('--units') + 1], 'breve=3');
});

test('emitLedger ne jette pas sur code de sortie non nul', async () => {
  let captured = null;
  const p = emitLedger({
    projectRoot: '/repo', pipelineId: 'breves-verify', units: { breve: 1 }, status: 'success',
    claudeResult: RESULT,
    spawn: (cmd, args) => { captured = { child: makeFakeChild() }; return captured.child; },
    existsSync: () => true, log: () => {},
  });
  captured.child._fire('data', 'modele absent de la table de prix');
  captured.child._fire('close', 1);
  const r = await p;
  assert.equal(r.emitted, false);
  assert.equal(r.reason, 'exit-1');
});

test('emitLedger résout ~/bin/brain-ledger par chemin absolu (app GUI sans PATH)', async () => {
  const prev = process.env.BREVES_LEDGER_BIN;
  delete process.env.BREVES_LEDGER_BIN;
  try {
    const bin = join(os.homedir(), 'bin', 'brain-ledger');
    const config = join('/repo', 'ops', 'metrics', 'ledger.config.json');
    let captured = null;
    const p = emitLedger({
      projectRoot: '/repo', pipelineId: 'breves-verify', units: { breve: 1 }, status: 'success',
      claudeResult: RESULT,
      spawn: (cmd) => { captured = { cmd, child: makeFakeChild() }; return captured.child; },
      existsSync: (pth) => pth === config || pth === bin,
      log: () => {},
    });
    captured.child._fire('close', 0);
    await p;
    assert.equal(captured.cmd, bin);
  } finally {
    if (prev !== undefined) process.env.BREVES_LEDGER_BIN = prev;
  }
});

test('emitLedger ne jette pas si le process émet error (binaire absent)', async () => {
  let captured = null;
  const p = emitLedger({
    projectRoot: '/repo', pipelineId: 'breves-verify', units: { breve: 1 }, status: 'success',
    claudeResult: RESULT,
    spawn: () => { captured = makeFakeChild(); return captured; },
    existsSync: () => true, log: () => {},
  });
  captured._fire('error', Object.assign(new Error('spawn ENOENT'), { name: 'Error' }));
  const r = await p;
  assert.equal(r.emitted, false);
  assert.equal(r.reason, 'proc-error');
});
