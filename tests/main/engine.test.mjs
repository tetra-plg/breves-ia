import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { dispatch, getDashboard, readEdition, getSoul, saveSoulSections, saveSoulEchantillons, archiveAndIngest, loadAgents, getAgents, saveAgent, applyConfig, getCommands, saveCommand } from '@main/engine';

const SOUL_FIXTURE = readFileSync(new URL('../fixtures/SOUL.full.md', import.meta.url), 'utf8');

test('dispatch passe les bons arguments à runSkill', async () => {
  let seen = null;
  const deps = { repoDir: '/tmp/bb', bbDir: '/tmp/bb', readdir: () => [], runSkill: async (a) => { seen = a; return { ok: true, value: { topics: [] } }; } };
  const onEvent = () => {};
  const r = await dispatch({ skill: 'breves-verify', inputs: { sujets: 'x' }, onEvent }, deps);
  assert.equal(r.ok, true);
  assert.equal(seen.skill, 'breves-verify');
  assert.equal(seen.bbDir, '/tmp/bb');
  assert.equal(seen.onEvent, onEvent);
});
test('getDashboard agrège soul + editions', () => {
  const deps = {
    repoDir: '/tmp/repo',
    bbDir: '/tmp/bb',
    readSoul: () => ({ version: 'v8', rules: ['r'], examples: [], lessons: [] }),
    listEditions: () => [{ date: '2026-06-17', range: '2026-06-17', count: 3, corr: 0, file: 'f' }],
  };
  const d = getDashboard(deps);
  assert.equal(d.soul.version, 'v8');
  assert.equal(d.editions.length, 1);
});
test('getDashboard tolère une SOUL absente', () => {
  const deps = {
    repoDir: '/tmp/repo',
    bbDir: '/tmp/bb',
    readSoul: () => { throw new Error('ENOENT'); },
    listEditions: () => [],
  };
  const d = getDashboard(deps);
  assert.equal(d.soul, null);
  assert.deepEqual(d.editions, []);
});
test('readEdition lit le fichier validé', () => {
  let asked = null;
  const deps = { bbDir: '/tmp/bb', readFile: (p) => { asked = p; return '# contenu'; } };
  assert.equal(readEdition(deps, '2026-06-17-breves-ia-merim.md'), '# contenu');
  assert.match(asked, /\/tmp\/bb\/raw\/notes\/2026-06-17-breves-ia-merim\.md$/);
});
test('readEdition rejette un nom hors motif (anti-traversal)', () => {
  const deps = { bbDir: '/tmp/bb', readFile: () => 'x' };
  assert.equal(readEdition(deps, '../../etc/passwd'), null);
  assert.equal(readEdition(deps, 'autre.md'), null);
});
test('readEdition renvoie null si lecture échoue', () => {
  const deps = { bbDir: '/tmp/bb', readFile: () => { throw new Error('ENOENT'); } };
  assert.equal(readEdition(deps, '2026-06-17-breves-ia-merim.md'), null);
});
test('getSoul parse le fichier SOUL au bon chemin', () => {
  let asked = null;
  const deps = { repoDir: '/repo', readFile: (p) => { asked = p; return SOUL_FIXTURE; } };
  const s = getSoul(deps);
  assert.equal(s.quiParle, 'Je suis Pierre, VP Engineering.');
  assert.match(asked, /\/repo\/\.claude\/breves-ia\/SOUL\.md$/);
});
test('getSoul renvoie null si lecture échoue', () => {
  const deps = { repoDir: '/repo', readFile: () => { throw new Error('ENOENT'); } };
  assert.equal(getSoul(deps), null);
});
test('saveSoulSections écrit le markdown avec §1-4 modifiés', () => {
  let wrote = null;
  const deps = { repoDir: '/repo', readFile: () => SOUL_FIXTURE, writeFile: (p, t) => { wrote = { p, t }; } };
  const r = saveSoulSections(deps, { quiParle: 'A', audience: 'B', voix: '- C', lignesRouges: '- D' });
  assert.equal(r.ok, true);
  assert.match(wrote.p, /\/repo\/\.claude\/breves-ia\/SOUL\.md$/);
  assert.match(wrote.t, /## 1\. Qui parle\nA\n/);
  assert.ok(wrote.t.includes('## 5.'));                    // §5 toujours présente
});
test('saveSoulSections refuse un champ vide (n\'écrit pas)', () => {
  let called = false;
  const deps = { repoDir: '/repo', readFile: () => SOUL_FIXTURE, writeFile: () => { called = true; } };
  assert.equal(saveSoulSections(deps, { quiParle: '  ', audience: 'B', voix: 'C', lignesRouges: 'D' }).ok, false);
  assert.equal(called, false);
});

test('dispatch utilise repoDir comme cwd + injecte le MCP wiki', async () => {
  let seen = null;
  const deps = { repoDir: '/repo', bbDir: '/bb', wikiMcp: { command: 'py', args: ['s'] }, readdir: () => [],
    runSkill: async (a) => { seen = a; return { ok: true, value: { topics: [] } }; } };
  await dispatch({ skill: 'breves-verify', inputs: { sujets: 'x' }, onEvent: () => {} }, deps);
  assert.equal(seen.bbDir, '/repo');                       // cwd = repoDir
  assert.deepEqual(seen.mcpServers, { 'boiling-brain-wiki': { command: 'py', args: ['s'] } });
});

test('archiveAndIngest enchaîne archive (repoDir) puis /ingest (bbDir)', async () => {
  const calls = [];
  const deps = {
    repoDir: '/repo', bbDir: '/bb', wikiMcp: { command: 'py', args: ['s'] }, readdir: () => [],
    runSkill: async (a) => { calls.push(['skill', a.skill, a.bbDir]); return { ok: true, value: { archiveSteps: [], newsletterText: 'x', soulVersion: 'v2' } }; },
    runRaw: async (a) => { calls.push(['raw', a.prompt, a.cwd]); return { ok: true, text: 'ingéré' }; },
  };
  const r = await archiveAndIngest({ teamsText: 't', topics: [], sources: [], onEvent: () => {} }, deps);
  assert.equal(r.ok, true);
  assert.equal(r.ingest.ok, true);
  assert.deepEqual(calls[0], ['skill', 'breves-archive', '/repo']);
  assert.deepEqual(calls[1], ['raw', '/ingest', '/bb']);
});

test('archiveAndIngest ne lance pas /ingest si l\'archive échoue', async () => {
  let ingestCalled = false;
  const deps = { repoDir: '/repo', bbDir: '/bb', readdir: () => [],
    runSkill: async () => ({ ok: false, error: 'boom' }),
    runRaw: async () => { ingestCalled = true; return { ok: true, text: '' }; } };
  const r = await archiveAndIngest({ teamsText: 't', topics: [], sources: [], onEvent: () => {} }, deps);
  assert.equal(r.ok, false);
  assert.equal(ingestCalled, false);
});

test('loadAgents lit les agents activés en définitions SDK', () => {
  const files = { 'enqueteur.md': '---\nname: enqueteur\ndescription: d\ntools: WebSearch\nmodel: sonnet\n---\nprompt enq',
                  'sceptique.md': '---\nname: sceptique\nbreves_enabled: false\nbreves_mode: ciblé\n---\nprompt scep' };
  const deps = { repoDir: '/repo', readdir: () => Object.keys(files), readFile: (p) => files[p.split('/').pop()] };
  const { defs, byName } = loadAgents(deps);
  assert.deepEqual(defs.enqueteur, { description: 'd', prompt: 'prompt enq', tools: ['WebSearch'], model: 'sonnet' });
  assert.equal(defs.sceptique, undefined);           // désactivé → non injecté
  assert.equal(byName.sceptique.mode, 'ciblé');
});

test('getAgents liste tous les agents triés par nom', () => {
  const files = { 'sceptique.md': '---\nname: sceptique\nbreves_mode: ciblé\n---\np scep',
                  'enqueteur.md': '---\nname: enqueteur\ntools: WebSearch\n---\np enq' };
  const deps = { repoDir: '/repo', readdir: () => Object.keys(files), readFile: (p) => files[p.split('/').pop()] };
  const list = getAgents(deps);
  assert.deepEqual(list.map((a) => a.name), ['enqueteur', 'sceptique']);   // trié
  assert.equal(list[0].tools[0], 'WebSearch');
});
test('saveAgent fusionne les edits et écrit', () => {
  let wrote = null;
  const existing = '---\nname: sceptique\ndescription: Réfute.\ntools: WebSearch\nmodel: sonnet\nbreves_enabled: true\nbreves_mode: ciblé\n---\nancien prompt';
  const deps = { repoDir: '/repo', readFile: () => existing, writeFile: (p, t) => { wrote = { p, t }; } };
  const r = saveAgent(deps, 'sceptique', { model: 'haiku', tools: ['WebSearch', 'WebFetch'], systemPrompt: 'nouveau prompt', enabled: false, mode: 'toujours' });
  assert.equal(r.ok, true);
  assert.match(wrote.p, /\/repo\/\.claude\/agents\/sceptique\.md$/);
  assert.match(wrote.t, /model: haiku/);
  assert.match(wrote.t, /breves_enabled: false/);
  assert.match(wrote.t, /breves_mode: toujours/);
  assert.match(wrote.t, /tools: WebSearch, WebFetch/);
  assert.match(wrote.t, /nouveau prompt/);
  assert.match(wrote.t, /description: Réfute\./);   // conservé (non édité)
});
test('saveAgent refuse un prompt vide (n\'écrit pas)', () => {
  let called = false;
  const deps = { repoDir: '/repo', readFile: () => '---\nname: x\n---\np', writeFile: () => { called = true; } };
  assert.equal(saveAgent(deps, 'x', { model: 'sonnet', tools: [], systemPrompt: '   ', enabled: true }).ok, false);
  assert.equal(called, false);
});

test('dispatch injecte les agents + le mode sceptique dans les inputs verify', async () => {
  let seen = null;
  const files = { 'sceptique.md': '---\nname: sceptique\nbreves_enabled: true\nbreves_mode: toujours\n---\np' };
  const deps = { repoDir:'/repo', bbDir:'/bb', readdir:()=>Object.keys(files), readFile:(p)=>files[p.split('/').pop()],
    runSkill: async (a)=>{ seen=a; return { ok:true, value:{ topics:[] } }; } };
  await dispatch({ skill:'breves-verify', inputs:{ sujets:'x' }, onEvent:()=>{} }, deps);
  assert.equal(seen.inputs.sceptique, 'toujours');
  assert.ok(seen.agents.sceptique);
});

const SOUL_MIN = '# SOUL\n\n## 5. Échantillons vivants\n> p\n### [2026-06-17]\n**Vieux.** x.\n\n## 6. Journal\n> j\n- [2026-06-24] l.';

test('saveSoulEchantillons écrit §5 (≤ 3)', () => {
  let wrote = null;
  const deps = { repoDir: '/repo', readFile: () => SOUL_MIN, writeFile: (p, t) => { wrote = { p, t }; } };
  const r = saveSoulEchantillons(deps, [{ date: '2026-06-18', source: 'z.ai', texte: '**Neuf.** corps.' }]);
  assert.equal(r.ok, true);
  assert.match(wrote.p, /SOUL\.md$/);
  assert.match(wrote.t, /### \[2026-06-18\] · z\.ai/);
  assert.doesNotMatch(wrote.t, /Vieux/);
});
test('saveSoulEchantillons refuse > 3 et texte vide, sans écrire', () => {
  let called = false;
  const deps = { repoDir: '/repo', readFile: () => SOUL_MIN, writeFile: () => { called = true; } };
  const quatre = [1, 2, 3, 4].map((n) => ({ date: '2026-06-18', source: '', texte: `**${n}.** x.` }));
  assert.equal(saveSoulEchantillons(deps, quatre).ok, false);
  assert.equal(saveSoulEchantillons(deps, [{ date: '2026-06-18', source: '', texte: '   ' }]).ok, false);
  assert.equal(called, false);
});

test('dispatch breves-draft : redacteur on si agent activé, off sinon', async () => {
  const files = { 'redacteur.md': '---\nname: redacteur\nmodel: opus\nbreves_enabled: true\n---\nprompt' };
  let seen = null;
  const deps = { repoDir: '/repo', readdir: () => Object.keys(files), readFile: (p) => files[p.split('/').pop()],
    runSkill: async (a) => { seen = a; return { ok: true, value: { teamsText: 'x', corrections: [], sources: [], soulLessonProposee: null } }; } };
  await dispatch({ skill: 'breves-draft', inputs: { topics: [] }, onEvent() {} }, deps);
  assert.equal(seen.inputs.redacteur, 'on');

  const filesOff = { 'redacteur.md': '---\nname: redacteur\nbreves_enabled: false\n---\nprompt' };
  const depsOff = { ...deps, readdir: () => Object.keys(filesOff), readFile: (p) => filesOff[p.split('/').pop()] };
  await dispatch({ skill: 'breves-draft', inputs: { topics: [] }, onEvent() {} }, depsOff);
  assert.equal(seen.inputs.redacteur, 'off');
});
test("dispatch breves-draft : n'écrase pas un redacteur explicite", async () => {
  let seen = null;
  const deps = { repoDir: '/repo', readdir: () => [], readFile: () => '',
    runSkill: async (a) => { seen = a; return { ok: true, value: { teamsText: 'x', corrections: [], sources: [], soulLessonProposee: null } }; } };
  await dispatch({ skill: 'breves-draft', inputs: { topics: [], redacteur: 'off' }, onEvent() {} }, deps);
  assert.equal(seen.inputs.redacteur, 'off');
});

// --- Ledger (emit au bord du SDK) ---

const RESULT = { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.1, modelUsage: {} };

test('dispatch émet le ledger : verify compte output.topics, pipeline=skill, claudeResult remonté', async () => {
  let seen = null;
  const deps = {
    repoDir: '/repo', bbDir: '/bb', readdir: () => [],
    runSkill: async () => ({ ok: true, value: { topics: [{ key: 'a' }, { key: 'b' }, { key: 'c' }] }, claudeResult: RESULT }),
    emitLedger: async (a) => { seen = a; return { emitted: true }; },
  };
  const r = await dispatch({ skill: 'breves-verify', inputs: { sujets: 'x' }, onEvent: () => {} }, deps);
  assert.equal(r.ok, true);
  assert.equal(seen.pipelineId, 'breves-verify');
  assert.equal(seen.projectRoot, '/repo');
  assert.deepEqual(seen.units, { breve: 3 });
  assert.equal(seen.status, 'success');
  assert.equal(seen.claudeResult, RESULT);
});

test('dispatch émet le ledger : draft compte inputs.topics', async () => {
  let seen = null;
  const deps = {
    repoDir: '/repo', readdir: () => [],
    runSkill: async () => ({ ok: true, value: { teamsText: 'x', corrections: [], sources: [], soulLessonProposee: null }, claudeResult: RESULT }),
    emitLedger: async (a) => { seen = a; return { emitted: true }; },
  };
  await dispatch({ skill: 'breves-draft', inputs: { topics: [{ k: 1 }, { k: 2 }], redacteur: 'off' }, onEvent: () => {} }, deps);
  assert.equal(seen.pipelineId, 'breves-draft');
  assert.deepEqual(seen.units, { breve: 2 });
});

test('dispatch émet status failure sur échec du skill', async () => {
  let seen = null;
  const deps = {
    repoDir: '/repo', readdir: () => [],
    runSkill: async () => ({ ok: false, error: 'boom', claudeResult: RESULT }),
    emitLedger: async (a) => { seen = a; return { emitted: false }; },
  };
  const r = await dispatch({ skill: 'breves-verify', inputs: { sujets: 'x' }, onEvent: () => {} }, deps);
  assert.equal(r.ok, false);
  assert.equal(seen.status, 'failure');
  assert.deepEqual(seen.units, { breve: 0 });
});

test('dispatch ne renvoie pas claudeResult à l\'appelant (hygiène IPC)', async () => {
  const deps = {
    repoDir: '/repo', readdir: () => [],
    runSkill: async () => ({ ok: true, value: { topics: [] }, claudeResult: RESULT }),
    emitLedger: async () => ({ emitted: true }),
  };
  const r = await dispatch({ skill: 'breves-verify', inputs: { sujets: 'x' }, onEvent: () => {} }, deps);
  assert.equal('claudeResult' in r, false);
});

test('dispatch ne casse pas si emitLedger absent (projet non branché)', async () => {
  const deps = {
    repoDir: '/repo', readdir: () => [],
    runSkill: async () => ({ ok: true, value: { topics: [] } }),
  };
  const r = await dispatch({ skill: 'breves-verify', inputs: { sujets: 'x' }, onEvent: () => {} }, deps);
  assert.equal(r.ok, true);
});

test('dispatch ne propage pas une erreur de emitLedger', async () => {
  const deps = {
    repoDir: '/repo', readdir: () => [],
    runSkill: async () => ({ ok: true, value: { topics: [{ k: 1 }] }, claudeResult: RESULT }),
    emitLedger: async () => { throw new Error('ledger cassé'); },
  };
  const r = await dispatch({ skill: 'breves-verify', inputs: { sujets: 'x' }, onEvent: () => {} }, deps);
  assert.equal(r.ok, true);
});

// --- Commands ---

function repoWithCommands() {
  const repo = mkdtempSync(join(tmpdir(), 'repo-'));
  mkdirSync(join(repo, '.claude', 'commands'), { recursive: true });
  writeFileSync(join(repo, '.claude', 'commands', 'breves-verify.md'), '---\ndescription: P1\n---\n\nCorps V.');
  writeFileSync(join(repo, '.claude', 'commands', 'breves-archive.md'), '---\ndescription: P3\n---\n\nCorps A.');
  return repo;
}
const depsFor = (repo) => ({
  repoDir: repo,
  readdir: (p) => readdirSync(p),
  readFile: (p) => readFileSync(p, 'utf8'),
  writeFile: (p, t) => writeFileSync(p, t, 'utf8'),
});

test('getCommands: liste triée, name = filename', () => {
  const deps = depsFor(repoWithCommands());
  const cmds = getCommands(deps);
  assert.equal(cmds.length, 2);
  assert.equal(cmds[0].name, 'breves-archive'); // trié alpha
  assert.equal(cmds[0].description, 'P3');
  assert.equal(cmds[1].name, 'breves-verify');
  assert.equal(cmds[1].body, 'Corps V.');
});

test('getCommands: dossier absent → []', () => {
  const deps = depsFor(mkdtempSync(join(tmpdir(), 'empty-')));
  assert.deepEqual(getCommands(deps), []);
});

test('saveCommand: refuse corps vide, écrit sinon, name figé', () => {
  const deps = depsFor(repoWithCommands());
  assert.equal(saveCommand(deps, 'breves-verify', { description: 'D', body: '' }).ok, false);
  const r = saveCommand(deps, 'breves-verify', { description: 'D', body: 'Nouveau corps.' });
  assert.equal(r.ok, true);
  const c = getCommands(deps).find((x) => x.name === 'breves-verify');
  assert.equal(c.body, 'Nouveau corps.');
  assert.equal(c.description, 'D');
});

function spyWriteDeps(repo) {
  const writes = [];
  const deps = {
    repoDir: repo,
    readFile: (p) => readFileSync(p, 'utf8'),
    writeFile: (p, t) => { writes.push(p); writeFileSync(p, t, 'utf8'); },
    readdir: (p) => readdirSync(p),
  };
  return { deps, writes };
}

test('saveCommand: refuse un nom traversant (aucune écriture)', () => {
  const repo = mkdtempSync(join(tmpdir(), 'repo-'));
  mkdirSync(join(repo, '.claude', 'commands'), { recursive: true });
  const { deps, writes } = spyWriteDeps(repo);
  for (const bad of ['../evil', '..', 'a/b', 'a\\b']) {
    assert.equal(saveCommand(deps, bad, { description: 'd', body: 'b' }).ok, false, bad);
  }
  assert.deepEqual(writes, []);
});

test('saveAgent: refuse un nom traversant (n\'écrase pas un fichier hors agents/)', () => {
  const repo = mkdtempSync(join(tmpdir(), 'repo-'));
  mkdirSync(join(repo, '.claude', 'agents'), { recursive: true });
  // cible traversante existante et valide (un cran au-dessus de agents/)
  writeFileSync(join(repo, '.claude', 'evil.md'), '---\nname: evil\n---\nx');
  const { deps, writes } = spyWriteDeps(repo);
  assert.equal(saveAgent(deps, '../evil', { systemPrompt: 'pwn', tools: [], model: '', enabled: true }).ok, false);
  assert.deepEqual(writes, []);
});

test('applyConfig mute les champs fournis et recompute wikiMcp depuis bbDir', () => {
  const deps = {
    bbDir: '/old', repoDir: '/r', claudeBin: '/c',
    wikiMcp: { type: 'stdio', command: 'py', args: ['/old/scripts/mcp/mcp-wiki.py'] },
  };
  applyConfig(deps, { bbDir: '/new', claudeBin: '/newclaude' }, {});
  assert.equal(deps.bbDir, '/new');
  assert.equal(deps.claudeBin, '/newclaude');
  assert.equal(deps.repoDir, '/r'); // non fourni → inchangé
  assert.equal(deps.wikiMcp.args[0], '/new/scripts/mcp/mcp-wiki.py');
});

test('applyConfig met à jour et efface claudeConfigDir', () => {
  const deps = { bbDir: '/old', repoDir: '/r', claudeBin: '/c' };
  applyConfig(deps, { claudeConfigDir: '/x' }, {});
  assert.equal(deps.claudeConfigDir, '/x');
  applyConfig(deps, { claudeConfigDir: '~/x' }, {});
  assert.equal(deps.claudeConfigDir, join(homedir(), 'x'));
  applyConfig(deps, { claudeConfigDir: '' }, {});
  assert.equal(deps.claudeConfigDir, '');
  applyConfig(deps, { claudeConfigDir: '/d' }, {});
  applyConfig(deps, { bbDir: '/n' }, {});
  assert.equal(deps.claudeConfigDir, '/d'); // non fourni → inchangé
});

// Deps minimales avec un dossier de config Claude réglé.
const cfgDeps = (extra) => ({ repoDir: '/repo', bbDir: '/bb', claudeConfigDir: '/d', readdir: () => [], ...extra });

test('dispatch transmet claudeConfigDir à runSkill', async () => {
  let seen = null;
  const deps = cfgDeps({ runSkill: async (a) => { seen = a; return { ok: true, value: { topics: [] } }; } });
  await dispatch({ skill: 'breves-verify', inputs: { sujets: 'x' }, onEvent: () => {} }, deps);
  assert.equal(seen.claudeConfigDir, '/d');
});

test('archiveAndIngest transmet claudeConfigDir à runRaw', async () => {
  let seen = null;
  const deps = cfgDeps({
    runSkill: async () => ({ ok: true, value: { archiveSteps: [], newsletterText: 'x', soulVersion: 'v2' } }),
    runRaw: async (a) => { seen = a; return { ok: true, text: 'ingéré' }; },
  });
  await archiveAndIngest({ teamsText: 't', topics: [], sources: [], onEvent: () => {} }, deps);
  assert.equal(seen.claudeConfigDir, '/d');
});
