import { IPC, type IpcLike } from '@shared/types/ipc';
import type { EngineDeps } from '@main/engine';
import { applyConfig } from '@main/engine';
import type { SystemBridge } from '@main/ipc/system.handlers';
import { readUserConfig, writeUserConfig, pathValid, type UserConfig } from '@main/io/config';
import { expandHome, resolveSetting } from '@main/io/env';
import type { SettingKey, SettingsState } from '@shared/types/api';

const KINDS: Record<SettingKey, 'directory' | 'file'> = {
  bbDir: 'directory',
  repoDir: 'directory',
  claudeBin: 'file',
  claudeConfigDir: 'directory',
};

const OPTIONAL: SettingKey[] = ['claudeConfigDir'];

// Règle unique de validité d'un chemin de réglage : un réglage optionnel peut être
// vide et accepte `~` ; un réglage obligatoire doit pointer un chemin existant.
export function pathSettingValid(value: string, kind: 'directory' | 'file', optional: boolean): boolean {
  if (optional && value === '') return true;
  return pathValid(optional ? expandHome(value) : value, kind);
}

export function settingValid(key: SettingKey, value: string): boolean {
  return pathSettingValid(value, KINDS[key], OPTIONAL.includes(key));
}

export function buildSettingsState(env: NodeJS.ProcessEnv, userConfig: UserConfig): SettingsState {
  const mk = (key: SettingKey): SettingsState[SettingKey] => {
    const { value, source } = resolveSetting(key, env, userConfig);
    return { value, source, valid: settingValid(key, value) };
  };
  return { bbDir: mk('bbDir'), repoDir: mk('repoDir'), claudeBin: mk('claudeBin'), claudeConfigDir: mk('claudeConfigDir') };
}

export function registerSettingsHandlers(
  ipc: IpcLike,
  deps: EngineDeps,
  sys: SystemBridge,
  userDataDir: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  ipc.handle(IPC.getSettings, () => buildSettingsState(env, readUserConfig(userDataDir)));

  ipc.handle(IPC.validatePath, (_e, payload: unknown) => {
    const { path, kind, optional } = (payload ?? {}) as {
      path?: string;
      kind?: 'directory' | 'file';
      optional?: boolean;
    };
    return pathSettingValid(path ?? '', kind === 'file' ? 'file' : 'directory', optional === true);
  });

  ipc.handle(IPC.pickPath, (_e, kind: unknown) => sys.pickPath(kind === 'file' ? 'file' : 'directory'));

  ipc.handle(IPC.saveSettings, (_e, payload: unknown) => {
    const patch = (payload ?? {}) as UserConfig;
    for (const key of Object.keys(patch) as SettingKey[]) {
      if (!(key in KINDS)) continue;
      const v = patch[key];
      if (v != null && !settingValid(key, v)) {
        return { ok: false, error: `Chemin invalide pour ${key} : ${v}` };
      }
    }
    try {
      writeUserConfig(userDataDir, { ...readUserConfig(userDataDir), ...patch });
      applyConfig(deps, patch, env);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });

  ipc.handle(IPC.quitApp, () => {
    sys.quit();
  });
}
