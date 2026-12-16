import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { UserConfig } from '@main/io/config';
import type { SettingKey } from '@shared/types/api';
export type { SettingKey };

export interface WikiMcp {
  type: 'stdio';
  command: string;
  args: string[];
}

export interface EngineConfig {
  bbDir: string;
  repoDir: string;
  claudeBin: string;
  claudeConfigDir: string;
  wikiMcp: WikiMcp;
}

export const DEFAULTS: Record<SettingKey, string> = {
  bbDir: '/Users/pleguern/Workspace/BoilingBrain',
  repoDir: '/Users/pleguern/Workspace/breves-ia',
  claudeBin: '/Users/pleguern/.local/bin/claude',
  claudeConfigDir: '',
};

export const ENV_KEYS: Record<SettingKey, string> = {
  bbDir: 'BREVES_BB_DIR',
  repoDir: 'BREVES_REPO_DIR',
  claudeBin: 'BREVES_CLAUDE_BIN',
  claudeConfigDir: 'BREVES_CLAUDE_CONFIG_DIR',
};

export function expandHome(p: string): string {
  if (p === '~') return homedir();
  if (p.startsWith('~/')) return join(homedir(), p.slice(2));
  return p;
}

// Le SDK REMPLACE l'environnement du sous-processus quand `env` est fourni : on part donc d'une copie complète.
export function buildSdkEnv(
  base: NodeJS.ProcessEnv,
  claudeConfigDir: string,
): Record<string, string | undefined> | undefined {
  if (!claudeConfigDir) return undefined;
  const out: Record<string, string | undefined> = { ...base };
  delete out.ANTHROPIC_API_KEY;
  delete out.ANTHROPIC_AUTH_TOKEN;
  delete out.CLAUDE_CODE_OAUTH_TOKEN;
  out.CLAUDE_CONFIG_DIR = expandHome(claudeConfigDir);
  return out;
}

export function resolveSetting(
  key: SettingKey,
  env: NodeJS.ProcessEnv,
  userConfig: UserConfig,
): { value: string; source: 'env' | 'file' | 'default' } {
  const envVal = env[ENV_KEYS[key]];
  if (envVal) return { value: envVal, source: 'env' };
  const fileVal = userConfig[key];
  if (fileVal) return { value: fileVal, source: 'file' };
  return { value: DEFAULTS[key], source: 'default' };
}

export function buildWikiMcp(env: NodeJS.ProcessEnv, bbDir: string): WikiMcp {
  return {
    type: 'stdio',
    command: env.BREVES_WIKI_PY || '/Users/pleguern/.local/pipx/venvs/fastmcp/bin/python',
    args: [env.BREVES_WIKI_SCRIPT || join(bbDir, 'scripts', 'mcp', 'mcp-wiki.py')],
  };
}

export function loadEngineConfig(env: NodeJS.ProcessEnv = process.env, userConfig: UserConfig = {}): EngineConfig {
  const bbDir = resolveSetting('bbDir', env, userConfig).value;
  const repoDir = resolveSetting('repoDir', env, userConfig).value;
  const claudeBin = resolveSetting('claudeBin', env, userConfig).value;
  const claudeConfigDir = expandHome(resolveSetting('claudeConfigDir', env, userConfig).value);
  return { bbDir, repoDir, claudeBin, claudeConfigDir, wikiMcp: buildWikiMcp(env, bbDir) };
}

// Chargeur .env minimal (sans dépendance). Format : KEY=valeur ; # et lignes vides ignorés ; guillemets optionnels.
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    if (!key) continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

// Charge `path` dans `env` SANS écraser une variable déjà définie. Fichier absent → no-op.
export function loadEnvFile(path = '.env', env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return {};
  }
  const parsed = parseEnv(text);
  const applied: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (env[k] === undefined) {
      env[k] = v;
      applied[k] = v;
    }
  }
  return applied;
}
