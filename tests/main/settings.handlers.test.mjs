// tests/main/settings.handlers.test.mjs
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSettingsState, registerSettingsHandlers, settingValid, pathSettingValid } from '@main/ipc/settings.handlers';
import { readUserConfig } from '@main/io/config';

function fakeIpc() {
  const h = {};
  return { ipc: { handle: (ch, fn) => { h[ch] = fn; } }, h };
}
const baseDeps = (args = []) => ({ bbDir: '/o', repoDir: '/o', claudeBin: '/o', wikiMcp: { type: 'stdio', command: 'p', args } });
const fakeSys ={ writeClipboard() {}, openExternal() {}, hideWindow() {}, pickPath: async () => null, quit() {} };

// Enregistre les handlers sur un userData neuf ; renvoie handlers, userData et deps.
function setup(env = {}, wikiArgs = []) {
  const { ipc, h } = fakeIpc();
  const userData = mkdtempSync(join(tmpdir(), 'ud-'));
  const deps = baseDeps(wikiArgs);
  registerSettingsHandlers(ipc, deps, fakeSys, userData, env);
  return { h, userData, deps };
}

test('buildSettingsState: source=env quand variable définie', () => {
  const st = buildSettingsState({ BREVES_BB_DIR: '/x' }, {});
  assert.equal(st.bbDir.source, 'env');
  assert.equal(st.bbDir.value, '/x');
});

test('buildSettingsState: source=file + valid quand dossier existe', () => {
  const d = mkdtempSync(join(tmpdir(), 'set-'));
  const st = buildSettingsState({}, { repoDir: d });
  assert.equal(st.repoDir.source, 'file');
  assert.equal(st.repoDir.valid, true);
});

test('saveSettings: persiste + applique quand chemins valides', async () => {
  const { h, userData, deps } = setup({}, ['/o/scripts/mcp/mcp-wiki.py']);
  const valid = mkdtempSync(join(tmpdir(), 'ok-'));
  const r = await h['save-settings'](null, { bbDir: valid, repoDir: valid });
  assert.equal(r.ok, true);
  assert.equal(deps.bbDir, valid);
  assert.equal(deps.wikiMcp.args[0], join(valid, 'scripts/mcp/mcp-wiki.py'));
  assert.equal(readUserConfig(userData).bbDir, valid);
});

test('saveSettings: chemin invalide → ok:false, rien persisté', async () => {
  const { h, userData } = setup();
  const r = await h['save-settings'](null, { bbDir: '/n/existe/pas' });
  assert.equal(r.ok, false);
  assert.deepEqual(readUserConfig(userData), {});
});

test('getSettings handler renvoie un SettingsState', async () => {
  const { h } = setup({ BREVES_BB_DIR: '/x' });
  const st = await h['get-settings'](null);
  assert.equal(st.bbDir.source, 'env');
});

test('pathSettingValid: règle des chemins optionnels et obligatoires', () => {
  const d = mkdtempSync(join(tmpdir(), 'cfg-'));
  const f = join(d, 'fichier');
  writeFileSync(f, '');
  assert.equal(pathSettingValid('', 'directory', true), true);
  assert.equal(pathSettingValid(d, 'directory', true), true);
  assert.equal(pathSettingValid('/n/existe/pas', 'directory', true), false);
  assert.equal(pathSettingValid(f, 'directory', true), false);
  assert.equal(pathSettingValid('', 'directory', false), false);
  assert.equal(pathSettingValid('~', 'directory', false), false);
  assert.equal(pathSettingValid('~', 'directory', true), true);
});

test('settingValid: câble le caractère optionnel de claudeConfigDir', () => {
  assert.equal(settingValid('claudeConfigDir', ''), true);
  assert.equal(settingValid('bbDir', ''), false);
});

test('saveSettings accepte claudeConfigDir vide', async () => {
  const { h, userData } = setup();
  const r = await h['save-settings'](null, { claudeConfigDir: '' });
  assert.equal(r.ok, true);
  assert.equal(readUserConfig(userData).claudeConfigDir, '');
});

test('saveSettings refuse claudeConfigDir inexistant', async () => {
  const { h, userData } = setup();
  const r = await h['save-settings'](null, { claudeConfigDir: '/n/existe/pas' });
  assert.equal(r.ok, false);
  assert.deepEqual(readUserConfig(userData), {});
});

test('getSettings rend claudeConfigDir vide et valide', async () => {
  const { h } = setup();
  const st = await h['get-settings'](null);
  assert.equal(st.claudeConfigDir.valid, true);
  assert.equal(st.claudeConfigDir.source, 'default');
});

test('validatePath: optionnel vide valide, chemin absent invalide', async () => {
  const { h } = setup();
  assert.equal(await h['validate-path'](null, { path: '', kind: 'directory', optional: true }), true);
  assert.equal(await h['validate-path'](null, { path: '/n/existe/pas', kind: 'directory' }), false);
});
