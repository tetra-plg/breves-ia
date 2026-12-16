# Spec — hotfix 1.0.2 : compte-claude

Brief : `docs/briefs/hotfix-1.0.2-compte-claude.md` (fait foi pour le besoin, le
périmètre et le critère de sortie, numérotés C1 à C10 ci-dessous). Taille : petit
changement, design court.

## Intention

Faire tourner Brèves IA sur un autre compte Claude (abonnement) que celui du Mac,
sans toucher au compte du terminal. Un réglage optionnel « Dossier de configuration
Claude » (`claudeConfigDir`, variable `BREVES_CLAUDE_CONFIG_DIR`) est transmis au SDK
par `CLAUDE_CONFIG_DIR`. Vide (défaut) : comportement de la v1.0.1, à l'identique.

Anti-buts : modifier `process.env` du processus principal ; stocker un token ;
passer `options.env` quand le réglage est vide.

## Constat qui lève le risque du brief

`sdk.d.ts` (claude-agent-sdk installé) : « When set, this value REPLACES the
subprocess environment entirely — it is not merged with `process.env` ». La copie de
`process.env` est donc obligatoire quand `env` est passé.

## Approches

| Approche | Compromis | Choix |
|---|---|---|
| Fonction pure `buildSdkEnv` + `llm.service` qui pose `env` | une seule couche décide ; `llm.service` connaît le dossier, ce qu'exige aussi le message « non connecté » | **retenue** (Pierre, 2026-12-16) |
| Le moteur construit `env`, `llm.service` le relaie tel quel | `llm.service` neutre, mais doit quand même recevoir le dossier pour le message | écartée |
| Poser `process.env.CLAUDE_CONFIG_DIR` | contredit C3 et fuit vers tout le processus | écartée |

## Décisions

1. **Résolution** (`src/main/io/env.ts`) : `SettingKey` gagne `claudeConfigDir`.
   `DEFAULTS.claudeConfigDir = ''`, `ENV_KEYS.claudeConfigDir =
   'BREVES_CLAUDE_CONFIG_DIR'`. `resolveSetting` est inchangé (env > file > défaut ;
   une chaîne vide en env ou en fichier tombe au rang suivant, donc à `''`).
   `EngineConfig` gagne `claudeConfigDir: string`, valeur résolue puis passée par
   `expandHome` (`~` ou `~/…` → `os.homedir()`), pour les trois sources.
2. **Environnement du SDK** : fonction pure exportée de `src/main/io/env.ts`,
   `buildSdkEnv(base: NodeJS.ProcessEnv, claudeConfigDir: string):
   Record<string, string | undefined> | undefined`. Vide → `undefined`. Rempli →
   copie de `base`, `CLAUDE_CONFIG_DIR` = `claudeConfigDir` tel que reçu (déjà
   absolu : `~` est développé par `loadEngineConfig` et `applyConfig`), et
   suppression de `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
   `CLAUDE_CODE_OAUTH_TOKEN`. Ne modifie jamais `base`.
3. **Transmission** (`src/main/services/llm.service.ts`) : `RunSkillArgs` et
   `RunRawArgs` gagnent `claudeConfigDir?: string`. `options.env =
   buildSdkEnv(process.env, claudeConfigDir)` seulement si le résultat est défini.
4. **Moteur** (`src/main/engine.ts`) : `EngineDeps.claudeConfigDir?: string`,
   alimenté par `defaultDeps`. Les deux appels (`dispatch` → `runSkill`,
   `archiveAndIngest` → `runRaw`) passent `claudeConfigDir: deps.claudeConfigDir`.
   `applyConfig` : `patch.claudeConfigDir != null` → `deps.claudeConfigDir =
   expandHome(patch.claudeConfigDir)` ; une chaîne vide efface.
5. **Persistance** : `UserConfig` et `KEYS` (`src/main/io/config.ts`) gagnent
   `claudeConfigDir` ; une valeur `''` est lue et réécrite telle quelle.
   L'hydratation du premier lancement (`src/main/index.ts`) écrit aussi
   `claudeConfigDir: eff.claudeConfigDir`.
6. **Réglage optionnel** (`src/main/ipc/settings.handlers.ts`) : `KINDS` gagne
   `claudeConfigDir: 'directory'` et une table `OPTIONAL: SettingKey[] =
   ['claudeConfigDir']`. La validité passe par une fonction pure
   `pathSettingValid(value, kind, optional)` : optionnel et vide → valide ;
   optionnel → `pathValid(expandHome(value), kind)` ; obligatoire →
   `pathValid(value, kind)`, sans développement de `~` (le moteur ne développe
   jamais `~` pour `bbDir`, `repoDir`, `claudeBin`). `settingValid(key, value)` et
   l'IPC `validatePath` appellent tous deux `pathSettingValid`. `buildSettingsState`,
   `saveSettings` passent par `settingValid` ; `buildSettingsState` rend les quatre clés.
   L'IPC `validatePath` accepte un champ optionnel `optional?: boolean` dans son
   payload (vide + optional → `true`) ; le preload et `window.api.validatePath`
   gagnent ce troisième paramètre optionnel.
7. **Vue Réglages** (`src/renderer/pages/Settings.tsx`) : `FIELDS` gagne
   `{ key: 'claudeConfigDir', label: 'Dossier de configuration Claude (optionnel)',
   kind: 'directory', optional: true }`. `setValue` passe `optional`. Le bouton
   Enregistrer reste actif (comportement actuel).
8. **Vider** (`src/renderer/components/PathField.tsx`) : prop optionnelle
   `onClear?: () => void`. Bouton fantôme « Vider » à côté de « Parcourir… », rendu
   seulement si `onClear` est fourni, la valeur non vide et le champ non verrouillé.
   Settings ne passe `onClear` qu'aux champs optionnels. Story ajoutée dans
   `PathField.stories.tsx`.
9. **Message « non connecté »** : fonction pure exportée de `llm.service.ts`
   (ou d'un module de domaine voisin, au choix du plan) `withLoginHint(error,
   claudeConfigDir, claudeBin)`. Dossier vide ou erreur sans motif d'auth →
   `error` inchangé. Motif d'auth (insensible à la casse : `not logged in`,
   `log in`, `login`, `authenticat`, `unauthorized`, `401`, `oauth`) → `error`
   suivi d'une ligne (`<dossier absolu>` est la valeur des deps, déjà développée) « Compte Claude non connecté dans <dossier absolu> : lance
   `CLAUDE_CONFIG_DIR=<dossier absolu> <claudeBin> auth login` ». Appliquée aux
   chemins d'échec de `runSkill` (exception et `result` non-succès) et de `runRaw`.
   `runRaw` et `runSkill` reçoivent déjà `pathToClaudeCodeExecutable` : c'est le
   `<claudeBin>` ; absent → `claude`.
10. **Docs** : `.env.example` (ligne commentée `BREVES_CLAUDE_CONFIG_DIR=`),
    `docs/modules/reglages/specs.md` (US-SET-06 « Utiliser un autre compte
    Claude », règle « réglage optionnel », état « vide »), `docs/user/reglages/
    guide.md` (le champ, la commande de connexion, le retour au compte du Mac).
11. **Version** : `package.json` (et `package-lock.json`) en 1.0.2, commit dédié
    (étape bump du hotfix).

Constat demandé par le brief : aucune lecture de `~/.claude/projects` dans
`src/main` (à confirmer par recherche au plan ; résultat consigné au buildlog).

## Comportements et preuves

| Comportement | Couche | Cas |
|---|---|---|
| Priorité `BREVES_CLAUDE_CONFIG_DIR` > `config.json` > `''` (C4) | `env.ts` — `resolveSetting` (calcul pur) | env posé et fichier posé → env ; fichier seul → fichier ; aucun → `''` |
| `~` développé aux deux points d'entrée (`loadEngineConfig`, `applyConfig`) | `env.ts` — `expandHome` (calcul pur) + câblage | `expandHome` : `~` ; `~/x` ; chemin absolu inchangé ; `''` inchangé. Un cas `~/…` par point d'entrée : `loadEngineConfig` et `applyConfig` |
| Vide → pas d'env (C1) | `env.ts` — `buildSdkEnv` | `''` → `undefined` |
| Rempli → copie + `CLAUDE_CONFIG_DIR` absolu, sans les 3 variables d'auth (C2) | `env.ts` — `buildSdkEnv` | base avec `PATH` et les 3 variables → `PATH` gardé, 3 absentes, `CLAUDE_CONFIG_DIR` absolu |
| `process.env`/`base` jamais modifié (C3) | `env.ts` — `buildSdkEnv` | `base` identique après appel |
| `runSkill` et `runRaw` posent `options.env` seulement si rempli (C1, C2) | `llm.service` (câblage) | par fonction : rempli → `options.env.CLAUDE_CONFIG_DIR` présent ; vide → clé `env` absente |
| Le moteur transmet `deps.claudeConfigDir` aux deux appels | `engine` (câblage) | `dispatch` et `archiveAndIngest` : argument reçu par les doubles |
| `applyConfig` met à jour et efface | `engine` (transition d'état) | chemin absolu → posé ; `''` → efface ; clé absente → inchangé |
| `config.json` lit et réécrit `claudeConfigDir`, vide compris (C5) | `config.ts` (I/O) | aller-retour avec `''` et avec un chemin |
| Optionnel vide valide, non vide = dossier existant (C5, C6) | `settings.handlers` — `pathSettingValid` | `''` → valide ; dossier existant → valide ; inexistant → invalide ; fichier → invalide |
| Enregistrement : vide accepté, non-dossier refusé (C5, C6) | `settings.handlers` — `saveSettings` (câblage) | `''` → `ok: true` et persistance ; inexistant → `ok: false` |
| `getSettings` rend la 4e clé ; `validatePath` honore `optional` | `settings.handlers` (câblage) | état à 4 clés ; `{path:'', optional:true}` → `true` |
| Message de connexion ajouté sur erreur d'auth (C7) | `withLoginHint` (calcul pur) | dossier vide → inchangé ; motif d'auth → message d'origine + commande ; autre erreur → inchangé |
| Les chemins d'échec appliquent le message | `llm.service` (câblage) | un échec `result` de `runSkill` et une exception de `runRaw` |
| Bouton « Vider » affiché selon la règle | `PathField` (story) | story « optionnel rempli » ; pas de test de rendu (le projet n'en a pas) |
| Essai réel : vider, enregistrer, relancer ; dossier vide → message lisible (C5, C7) | recette manuelle | brief § « Essai avec le second compte », consignée au buildlog |

## Laissé au plan

Découpage des tâches et helpers de test partagés (fixture de `process.env`
factice, doubles de `query`) ; emplacement exact de `withLoginHint` ; libellés
d'interface autres que ceux fixés ci-dessus.

## Amendements en cours de développement

2026-12-16 : trois amendements faits pendant le build et la QA, pour aligner la
spec sur le code livré.

1. **Décision 4** : `EngineDeps.claudeConfigDir` est optionnel (`?: string`), et non
   `string`. Les doubles de test existants n'ont pas la clé ; aucun comportement ne change.
2. **Décision 6** : la validité passe par `pathSettingValid(value, kind, optional)`.
   `~` n'est développé que pour le réglage optionnel. Le moteur ne développe pas `~`
   pour `bbDir`, `repoDir`, `claudeBin` : un `~/x` aurait passé la validation puis
   échoué à l'usage (décision T2 du buildlog).
3. **Table des preuves** : les lignes `~` et ordre de priorité prouvent `expandHome` et
   `resolveSetting`, où le comportement vit ; la ligne `applyConfig` couvre chemin
   absolu, `''` et clé absente ; la validité optionnelle se prouve sur `pathSettingValid`.

2026-12-16 : **Décisions 1, 2, 9** : `~` n'est développé qu'aux deux points d'entrée de
la valeur dans les deps du moteur (`loadEngineConfig`, `applyConfig`). `buildSdkEnv` et
`withLoginHint` reçoivent un chemin déjà absolu et ne développent plus rien.
