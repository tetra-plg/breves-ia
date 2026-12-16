# Plan hotfix compte-claude
**Objectif** : réglage optionnel `claudeConfigDir` transmis au SDK par `CLAUDE_CONFIG_DIR`, vide = v1.0.1 à l'identique · **Spec** : `docs/hotfixes/compte-claude/spec.md`
**Architecture** : la décision (résolution, `~`, construction de l'env) vit dans des fonctions pures de `src/main/io/env.ts` ; `llm.service` et `engine` ne font que câbler ; la notion d'optionnel se décide dans `settings.handlers` (main), la vue ne fait que la relayer.

Worktree de travail, en toutes lettres : `/Users/pleguern/Workspace/BRAIN/breves-ia/.claude/worktrees/fix+compte-claude`.
Commande verify : `npm run typecheck && npm run lint && npm test` (à lancer en trois commandes séparées dans le worktree).

Vagues : vague 1 = Task 1 et Task 5 ; vague 2 = Task 2 et Task 3 (fichiers disjoints) ; vague 3 = Task 4.

## Contraintes globales
- Clé : `claudeConfigDir` ; variable : `BREVES_CLAUDE_CONFIG_DIR` ; défaut : `''`.
- Variable transmise au SDK : `CLAUDE_CONFIG_DIR`, chemin absolu (`~` développé).
- Variables retirées de l'env transmis : `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`.
- `options.env` n'est posé QUE si le réglage est non vide. `process.env` n'est jamais modifié.
- Le SDK REMPLACE l'environnement quand `env` est passé : on part d'une copie de `process.env`.
- Libellé du champ : `Dossier de configuration Claude (optionnel)` ; bouton : `Vider`.
- Ligne d'aide : `Compte Claude non connecté dans <dossier> : lance \`CLAUDE_CONFIG_DIR=<dossier> <claudeBin> auth login\`` (`<claudeBin>` absent → `claude`).
- Motif d'auth (insensible à la casse) : `/not logged in|log in|login|authenticat|unauthorized|\b401\b|oauth/i`.
- Commits : Conventional Commits en anglais, aucune trace d'IA.

## Helpers partagés
- `tests/main/llm.service.test.mjs` : `captureQuery()` (Task 3) — renvoie `{ fq, seen }`, `fq` mémorise `arg.options` dans `seen.options` et émet un `result` succès `'```json\n{"topics":[]}\n```'`. Réutilisé par tous les nouveaux tests de câblage de ce fichier ; `fakeQuery` existant est réutilisé pour les échecs.
- `tests/main/settings.handlers.test.mjs` : `fakeIpc`, `fakeSys` existants ; Task 2 ajoute `baseDeps()` (renvoie l'objet deps aujourd'hui recopié trois fois, avec `claudeConfigDir: ''`) et remplace les trois copies par lui.

### Task 1 — Résolution, environnement du SDK et persistance du réglage
**Fichiers** : modifiés `src/shared/types/api.ts`, `src/main/io/env.ts`, `src/main/io/config.ts`, `src/main/ipc/settings.handlers.ts` (ajout mécanique seulement), `src/main/index.ts` ; tests `tests/main/env.test.mjs`, `tests/main/config.test.mjs`.
**Interfaces produites** :
- `SettingKey = 'bbDir' | 'repoDir' | 'claudeBin' | 'claudeConfigDir'` (api.ts).
- `env.ts` : `DEFAULTS.claudeConfigDir = ''`, `ENV_KEYS.claudeConfigDir = 'BREVES_CLAUDE_CONFIG_DIR'` ; `EngineConfig.claudeConfigDir: string` ; `export function expandHome(p: string): string` ; `export function buildSdkEnv(base: NodeJS.ProcessEnv, claudeConfigDir: string): Record<string, string | undefined> | undefined`.
- `loadEngineConfig` rend `claudeConfigDir: expandHome(resolveSetting('claudeConfigDir', env, userConfig).value)`.
- `config.ts` : `UserConfig.claudeConfigDir?: string`, `KEYS` gagne `'claudeConfigDir'`.
**Étapes** :
- test qui échoue, `tests/main/env.test.mjs` :
  - `expandHome` : `'~'` → `os.homedir()` ; `'~/x'` → `join(homedir(),'x')` ; `'/abs'` → `'/abs'` ; `''` → `''`.
  - `loadEngineConfig claudeConfigDir : env > file > vide` : `({BREVES_CLAUDE_CONFIG_DIR:'/e'},{claudeConfigDir:'/f'})` → `'/e'` ; `({},{claudeConfigDir:'~/f'})` → `join(homedir(),'f')` ; `({},{})` → `''`.
  - `buildSdkEnv vide → undefined` : `buildSdkEnv({PATH:'/bin'}, '')` → `undefined`.
  - `buildSdkEnv rempli` : base `{PATH:'/bin', ANTHROPIC_API_KEY:'k', ANTHROPIC_AUTH_TOKEN:'t', CLAUDE_CODE_OAUTH_TOKEN:'o'}`, dossier `'~/.claude-breves'` → `PATH === '/bin'`, `CLAUDE_CONFIG_DIR === join(homedir(),'.claude-breves')`, les trois clés absentes (`!('ANTHROPIC_API_KEY' in r)` etc.), et `base` toujours égal à sa copie d'avant l'appel (`structuredClone` pris avant).
  - commande `npx vitest run tests/main/env.test.mjs` → échecs sur les imports manquants.
- test qui échoue, `tests/main/config.test.mjs` : `round-trip claudeConfigDir vide et rempli` — écrire `{claudeConfigDir:''}` relit `{claudeConfigDir:''}` ; écrire `{claudeConfigDir:'/x'}` relit `'/x'`.
- code : `expandHome` via `os.homedir()` et `path.join` ; `buildSdkEnv` : `if (!claudeConfigDir) return undefined;` puis `const out = { ...base }`, suppression des trois clés, `out.CLAUDE_CONFIG_DIR = expandHome(claudeConfigDir)`.
- code (pour garder le typecheck vert, sans logique) : `KINDS.claudeConfigDir = 'directory'` dans settings.handlers ; `buildSettingsState` rend aussi `claudeConfigDir: mk('claudeConfigDir')`. L'optionnel arrive en Task 2.
- code : `src/main/index.ts` ligne d'hydratation → `{ bbDir: eff.bbDir, repoDir: eff.repoDir, claudeBin: eff.claudeBin, claudeConfigDir: eff.claudeConfigDir }`.
- vérification : `npx vitest run tests/main/env.test.mjs tests/main/config.test.mjs` vert, puis `npm run typecheck` vert.
- commit : `feat(settings): resolve optional claude config dir and build sdk env`.
**Critères d'acceptation** : tests ci-dessus verts ; typecheck vert. **Contraintes** : ne touche ni `llm.service.ts`, ni `engine.ts`, ni le renderer ; `resolveSetting` inchangé.

### Task 2 — Validation du réglage optionnel (main, IPC, preload)
**Fichiers** : modifiés `src/main/ipc/settings.handlers.ts`, `src/shared/types/api.ts` (signature `validatePath`), `src/preload/index.ts` ; test `tests/main/settings.handlers.test.mjs`.
**Interfaces consommées** : `expandHome` (Task 1), `pathValid(p, kind)` (config.ts).
**Interfaces produites** :
- `export function settingValid(key: SettingKey, value: string): boolean` : `OPTIONAL.includes(key) && value === ''` → `true` ; sinon `pathValid(expandHome(value), KINDS[key])`. `const OPTIONAL: SettingKey[] = ['claudeConfigDir']`.
- IPC `validatePath` : payload `{ path?: string; kind?: 'directory'|'file'; optional?: boolean }` ; `optional && path === ''` → `true`, sinon `pathValid(expandHome(path ?? ''), kind)`.
- `Api.validatePath(path: string, kind: 'directory' | 'file', optional?: boolean): Promise<boolean>` ; preload : `ipcRenderer.invoke(IPC.validatePath, { path, kind, optional })`.
**Étapes** :
- harnais : `baseDeps()` remplace les trois objets deps recopiés.
- test qui échoue :
  - `settingValid` : `('claudeConfigDir','')` → true ; `('claudeConfigDir', <mkdtemp>)` → true ; `('claudeConfigDir','/n/existe/pas')` → false ; `('claudeConfigDir', <fichier créé dans un mkdtemp>)` → false ; `('bbDir','')` → false.
  - `saveSettings accepte claudeConfigDir vide` : `{claudeConfigDir:''}` → `ok:true`, `readUserConfig(userData).claudeConfigDir === ''`.
  - `saveSettings refuse claudeConfigDir inexistant` : `{claudeConfigDir:'/n/existe/pas'}` → `ok:false`, `readUserConfig(userData)` vaut `{}`.
  - `getSettings rend claudeConfigDir vide et valide` : env `{}` → `st.claudeConfigDir` `{value:'', source:'default', valid:true}`.
  - `validatePath honore optional` : `{path:'', kind:'directory', optional:true}` → true ; `{path:'', kind:'directory'}` → false.
  - commande `npx vitest run tests/main/settings.handlers.test.mjs`.
- code : `buildSettingsState` et `saveSettings` passent par `settingValid` (la boucle de `saveSettings` garde son test `v != null`).
- vérification : le fichier de test vert, `npm run typecheck` vert.
- commit : `feat(settings): treat claude config dir as optional setting`.
**Critères d'acceptation** : tests verts, typecheck vert. **Contraintes** : ne touche pas `pathValid` (sa règle vide = invalide reste vraie pour les réglages obligatoires) ; ne touche pas au renderer, à `llm.service.ts` ni à `engine.ts`. `applyConfig` est appelé tel quel (Task 3 le complète).

### Task 3 — Transmission au SDK et message de connexion
**Fichiers** : modifiés `src/main/services/llm.service.ts`, `src/main/engine.ts` ; tests `tests/main/llm.service.test.mjs`, `tests/main/engine.test.mjs`.
**Interfaces consommées** : `buildSdkEnv`, `expandHome` (Task 1).
**Interfaces produites** :
- `RunSkillArgs.claudeConfigDir?: string`, `RunRawArgs.claudeConfigDir?: string`.
- `export function withLoginHint(error: string, claudeConfigDir: string | undefined, claudeBin: string | undefined): string`.
- `EngineDeps.claudeConfigDir?: string` (optionnel : les doubles de test existants n'ont pas à le porter) ; `defaultDeps` le remplit depuis `loadEngineConfig`.
**Étapes** :
- harnais : `captureQuery()` dans `llm.service.test.mjs` ; les deux tests existants « insère mcpServers » et « insère agents » passent par lui.
- test qui échoue, `llm.service.test.mjs` :
  - `withLoginHint` : `('boom', '', '/b/claude')` → `'boom'` ; `('Not logged in · Please run /login', '/d', '/b/claude')` → commence par le message d'origine et contient `CLAUDE_CONFIG_DIR=/d /b/claude auth login` ; `('JSON invalide', '/d', '/b/claude')` → inchangé ; `('Invalid API key · 401', '/d', undefined)` → contient `CLAUDE_CONFIG_DIR=/d claude auth login`.
  - `runSkill pose env quand claudeConfigDir rempli` : `seen.options.env.CLAUDE_CONFIG_DIR === '/d'`.
  - `runSkill n'a pas de clé env quand vide` : `claudeConfigDir: ''` → `!('env' in seen.options)`.
  - `runRaw pose env quand rempli` et `runRaw sans env quand absent` (mêmes assertions).
  - `runSkill ajoute l'aide sur un result d'auth en échec` : `fakeQuery([{type:'result',subtype:'error',is_error:true,result:'Not logged in'}])`, `claudeConfigDir:'/d'`, `pathToClaudeCodeExecutable:'/b/claude'` → `r.error` contient `auth login`.
  - `runRaw ajoute l'aide sur une exception d'auth` : query qui lève `new Error('Not logged in')` → `r.text` contient `auth login`.
- test qui échoue, `engine.test.mjs` :
  - `dispatch transmet claudeConfigDir à runSkill` : deps `claudeConfigDir:'/d'` → argument reçu `claudeConfigDir === '/d'`.
  - `archiveAndIngest transmet claudeConfigDir à runRaw` : même chose sur le double `runRaw`.
  - `applyConfig met à jour et efface claudeConfigDir` : `{claudeConfigDir:'~/x'}` → `join(homedir(),'x')` ; puis `{claudeConfigDir:''}` → `''` ; puis `{bbDir:'/n'}` → `claudeConfigDir` inchangé.
  - commande `npx vitest run tests/main/llm.service.test.mjs tests/main/engine.test.mjs`.
- code : dans `runSkill` et `runRaw`, `const env = buildSdkEnv(process.env, claudeConfigDir ?? ''); if (env) options.env = env;`. Chaque chemin d'échec renvoie `withLoginHint(<message>, claudeConfigDir, pathToClaudeCodeExecutable)` : dans `runSkill`, le `catch` et `if (!sdkOk)` ; dans `runRaw`, le `catch` et le retour `{ ok: false, text }` (seulement quand `ok` est faux). `withLoginHint` développe `claudeConfigDir` par `expandHome`.
- code : `engine.ts` — `dispatch` passe `claudeConfigDir: deps.claudeConfigDir` à `runSkill` ; `archiveAndIngest` le passe à `runRaw` ; `applyConfig` : `if (patch.claudeConfigDir != null) deps.claudeConfigDir = expandHome(patch.claudeConfigDir);`.
- vérification : les deux fichiers de test verts, `npm run typecheck` vert.
- recherche demandée par la spec : `grep -rn "projects" src/main` ; consigner le résultat dans le rapport (aucune lecture de `~/.claude/projects` attendue).
- commit : `feat(llm): pass claude config dir to the sdk and hint at login`.
**Critères d'acceptation** : tests verts, typecheck vert. **Contraintes** : ne touche ni `settings.handlers.ts`, ni `env.ts`, ni le renderer ; ne modifie jamais `process.env` ; ne rejoue aucun cas de `buildSdkEnv` (prouvé en Task 1) : les tests de câblage n'assertent que la présence/absence de `env` et la valeur de `CLAUDE_CONFIG_DIR`.

### Task 4 — Champ optionnel et bouton « Vider » dans la vue Réglages
**Fichiers** : modifiés `src/renderer/components/PathField.tsx`, `src/renderer/components/PathField.stories.tsx`, `src/renderer/pages/Settings.tsx`.
**Interfaces consommées** : `window.api.validatePath(path, kind, optional?)` (Task 2).
**Interfaces produites** : `PathFieldProps.onClear?: () => void`.
**Étapes** :
- code : `PathField` — si `onClear && value !== '' && !locked`, un `<Button variant="ghost" onClick={onClear}>Vider</Button>` après « Parcourir… ».
- code : story `Optionnel` dans `PathField.stories.tsx` : `{ label: 'Dossier de configuration Claude (optionnel)', value: '~/.claude-breves', valid: true, onClear: () => {} }`.
- code : `Settings.tsx` — `FIELDS` gagne un champ `optional?: boolean` et l'entrée `{ key: 'claudeConfigDir', label: 'Dossier de configuration Claude (optionnel)', kind: 'directory', optional: true }` ; `setValue(key, kind, value, optional)` passe `optional` à `validatePath` ; `PathField` reçoit `onClear={f.optional ? () => void setValue(f.key, f.kind, '', true) : undefined}` ; `browse` relaie `optional`.
- vérification : `npm run typecheck`, `npm run lint`, `npx vitest run tests/renderer` verts (dont `stories-coverage`).
- commit : `feat(settings): add optional claude config dir field with clear button`.
**Critères d'acceptation** : vérifications vertes. **Contraintes** : pas de test de rendu (le projet n'en a pas, la story tient lieu de preuve visuelle) ; ne touche pas au main ; ne change pas l'état du bouton Enregistrer.

### Task 5 — Documentation du réglage
**Fichiers** : modifiés `.env.example`, `docs/modules/reglages/specs.md`, `docs/user/reglages/guide.md`.
**Étapes** :
- `.env.example` : ligne commentée `# BREVES_CLAUDE_CONFIG_DIR=~/.claude-breves` précédée d'un commentaire d'une ligne (compte Claude distinct, connexion par `CLAUDE_CONFIG_DIR=<dossier> claude auth login`, vide = compte du Mac).
- `docs/modules/reglages/specs.md` : section `### US-SET-06 — Utiliser un autre compte Claude` après US-SET-05, au format des US existantes (critères : vide = compte du Mac ; rempli = dossier existant, transmis en `CLAUDE_CONFIG_DIR` ; priorité env > file > vide ; bouton Vider ; verrouillé si la variable est posée ; message de connexion) ; une règle « réglage optionnel » dans « Règles métier (synthèse) » ; un état « vide (optionnel) » dans « Mockups ».
- `docs/user/reglages/guide.md` : paragraphe « Utiliser un autre compte Claude » reprenant les 5 étapes de la recette du brief (`docs/briefs/hotfix-1.0.2-compte-claude.md`, § Essai avec le second compte).
- vérification : `npm run lint` vert.
- commit : `docs(settings): document the claude config dir setting`.
**Critères d'acceptation** : les trois fichiers décrivent le réglage. **Contraintes** : ne touche à aucun fichier sous `src/` ni `tests/`.
