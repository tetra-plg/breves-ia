// test/runner.test.mjs
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runSkill, runRaw, withLoginHint } from '@main/services/llm.service';

// Fabrique un faux query() du SDK : émet des messages assistant puis un result.
function fakeQuery(messages) {
  return async function* () { for (const m of messages) yield m; };
}
const asst = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const result = (text) => ({ type: 'result', subtype: 'success', is_error: false, result: text });

test('runSkill verify : émet les events et renvoie la valeur validée', async () => {
  const events = [];
  const stream = [
    asst('«BREVES» topic glm | GLM-5.2'),
    asst('«BREVES» step glm source'),
    asst('«BREVES» done glm'),
    result('```json\n{"topics":[{"key":"glm","sujet":"GLM-5.2","date_reelle":"2026-06-13","fiabilite":"confirme","faits":["x"],"source":"Z.ai","url_citee":"u","url_clippee":"u","slug":"glm","clipping_contenu":"c"}]}\n```'),
  ];
  const r = await runSkill({
    skill: 'breves-verify', inputs: { sujets: 'GLM-5.2' }, bbDir: '/tmp/bb',
    onEvent: (e) => events.push(e), query: fakeQuery(stream),
  });
  assert.equal(r.ok, true);
  assert.equal(r.value.topics[0].key, 'glm');
  assert.deepEqual(events.map((e) => e.type), ['topic-detected', 'topic-progress', 'topic-done']);
});

test('runSkill rejette des inputs invalides sans appeler query', async () => {
  let called = false;
  const r = await runSkill({
    skill: 'breves-verify', inputs: { sujets: '   ' }, bbDir: '/tmp/bb',
    onEvent: () => {}, query: () => { called = true; return (async function* () {})(); },
  });
  assert.equal(r.ok, false);
  assert.equal(called, false);
});

test('runSkill signale un JSON final invalide', async () => {
  const events = [];
  const r = await runSkill({
    skill: 'breves-draft', inputs: { topics: [] }, bbDir: '/tmp/bb',
    onEvent: (e) => events.push(e),
    query: fakeQuery([result('pas de json')]),
  });
  assert.equal(r.ok, false);
  assert.ok(events.some((e) => e.type === 'result-error'));
});

test('runSkill remonte un échec SDK (result is_error)', async () => {
  const r = await runSkill({
    skill: 'breves-draft', inputs: { topics: [] }, bbDir: '/tmp/bb',
    onEvent: () => {},
    query: fakeQuery([{ type: 'result', subtype: 'error', is_error: true, result: 'boom' }]),
  });
  assert.equal(r.ok, false);
});

// Faux query() qui capture les arguments reçus (seen.options) et émet un result de succès.
function captureQuery(text = '```json\n{"topics":[]}\n```') {
  const seen = {};
  const query = (arg) => {
    seen.options = arg.options;
    return (async function* () { yield result(text); })();
  };
  return { seen, query };
}

const VERIFY = { skill: 'breves-verify', inputs: { sujets: 'x' }, bbDir: '/cwd', onEvent: () => {} };

test('runSkill insère mcpServers dans les options', async () => {
  const { seen, query } = captureQuery();
  await runSkill({ ...VERIFY, mcpServers: { wiki: { command: 'py', args: ['s'] } }, query });
  assert.equal(seen.options.cwd, '/cwd');
  assert.deepEqual(seen.options.mcpServers, { wiki: { command: 'py', args: ['s'] } });
});

test('runRaw renvoie ok sur succès SDK sans exiger de JSON', async () => {
  const fq = () => (async function* () { yield { type: 'result', subtype: 'success', is_error: false, result: 'ingéré 3 sources' }; })();
  const r = await runRaw({ prompt: '/ingest', cwd: '/bb', onEvent: () => {}, query: fq });
  assert.equal(r.ok, true);
  assert.equal(r.text, 'ingéré 3 sources');
});

test('runRaw remonte un échec SDK', async () => {
  const fq = () => (async function* () { yield { type: 'result', subtype: 'error', is_error: true, result: 'boom' }; })();
  const r = await runRaw({ prompt: '/ingest', cwd: '/bb', onEvent: () => {}, query: fq });
  assert.equal(r.ok, false);
});

test('runSkill insère agents dans les options', async () => {
  const { seen, query } = captureQuery();
  await runSkill({ ...VERIFY, agents: { enqueteur: { description: 'd', prompt: 'p' } }, query });
  assert.deepEqual(seen.options.agents, { enqueteur: { description: 'd', prompt: 'p' } });
});

test('withLoginHint : inchangé sans dossier de config ou hors auth', () => {
  assert.equal(withLoginHint('boom', '', '/b/claude'), 'boom');
  assert.equal(withLoginHint('JSON invalide', '/d', '/b/claude'), 'JSON invalide');
});

test('withLoginHint : ajoute la commande de connexion sur une erreur d\'auth', () => {
  const m = 'Not logged in · Please run /login';
  const out = withLoginHint(m, '/d', '/b/claude');
  assert.ok(out.startsWith(m));
  assert.ok(out.includes('CLAUDE_CONFIG_DIR=/d /b/claude auth login'));
  assert.ok(withLoginHint('Invalid API key · 401', '/d', undefined).includes('CLAUDE_CONFIG_DIR=/d claude auth login'));
});

test('runSkill pose env quand claudeConfigDir rempli', async () => {
  const { seen, query } = captureQuery();
  await runSkill({ ...VERIFY, claudeConfigDir: '/d', query });
  assert.equal(seen.options.env.CLAUDE_CONFIG_DIR, '/d');
});

test('runSkill n\'a pas de clé env quand vide', async () => {
  const { seen, query } = captureQuery();
  await runSkill({ ...VERIFY, claudeConfigDir: '', query });
  assert.equal('env' in seen.options, false);
});

test('runRaw pose env quand rempli', async () => {
  const { seen, query } = captureQuery('ok');
  await runRaw({ prompt: '/ingest', cwd: '/bb', claudeConfigDir: '/d', query });
  assert.equal(seen.options.env.CLAUDE_CONFIG_DIR, '/d');
});

test('runRaw sans env quand absent', async () => {
  const { seen, query } = captureQuery('ok');
  await runRaw({ prompt: '/ingest', cwd: '/bb', query });
  assert.equal('env' in seen.options, false);
});

test('runSkill ajoute l\'aide sur un result d\'auth en échec', async () => {
  const r = await runSkill({
    ...VERIFY, claudeConfigDir: '/d', pathToClaudeCodeExecutable: '/b/claude',
    query: fakeQuery([{ type: 'result', subtype: 'error', is_error: true, result: 'Not logged in' }]),
  });
  assert.equal(r.ok, false);
  assert.ok(r.error.includes('auth login'));
});

test('runRaw ajoute l\'aide sur une exception d\'auth', async () => {
  const query = () => (async function* () { throw new Error('Not logged in'); })();
  const r = await runRaw({ prompt: '/ingest', cwd: '/bb', claudeConfigDir: '/d', query });
  assert.equal(r.ok, false);
  assert.ok(r.text.includes('auth login'));
});
