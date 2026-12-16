# Brief de hotfix 1.0.2 : compte-claude

Cadrage du 2026-12-16. Pierre veut faire tourner Brèves IA sur un autre compte Claude
(abonnement, pas de clé API) que celui de son Mac, sans toucher au compte de son terminal
ni de ses autres sessions Claude Code. Aujourd'hui, l'app utilise forcément le compte du
Mac.

Décisions de la séance de cadrage (Pierre et le brainstormer, 2026-12-16) :
- **Hotfix, pas itération** : l'évolution est bornée (un réglage, un passage
  d'environnement au SDK), sans nouveau parcours. Version patch 1.0.2, selon le § 1 du
  skill `release` (« une évolution bornée que son brief justifie »).
- **Mécanisme `CLAUDE_CONFIG_DIR`** : un réglage optionnel « Dossier de configuration
  Claude », transmis au SDK. La connexion se fait une fois, hors de l'app :
  `CLAUDE_CONFIG_DIR=~/.claude-breves claude auth login`. L'app ne stocke ni token ni
  secret. L'approche est validée sur le binaire réel (constat 1).
- **Vide = comportement actuel** : l'app ne définit pas `CLAUDE_CONFIG_DIR` tant que le
  champ est vide, et on peut le vider pour revenir au compte du Mac.

## Le manque, constaté le 2026-12-16

1. **Isolation du compte vérifiée** (Claude Code 2.1.348) : `claude auth status` avec
   `CLAUDE_CONFIG_DIR=<dossier vide>` rend `loggedIn: false`, `authMethod: none`. Sans la
   variable, il rend `loggedIn: true` (compte du Mac, `~/.claude`). Le compte du Trousseau
   macOS ne fuit donc pas vers un dossier tiers. Le CLI écrit aussitôt `.claude.json` et
   `backups/` dans le dossier, et y place `projects/`.
2. **`claude auth login|logout|status` existent** (`claude auth --help`).
3. **Aucun passage d'environnement au SDK** : les options de `runSkill` et de `runRaw`
   (`src/main/services/llm.service.ts`) ne posent pas `env`.
4. **Le vide est refusé partout** : `pathValid('')` rend `false`
   (`src/main/io/config.ts`), donc `buildSettingsState`, `validatePath` et `saveSettings`
   (`src/main/ipc/settings.handlers.ts`) rejettent une valeur vide. La vue Réglages
   (`src/renderer/pages/Settings.tsx`) valide chaque champ par `validatePath`. Aucun
   réglage n'est optionnel aujourd'hui.
5. **Six listes de clés à tenir ensemble** : `SettingKey` (`src/shared/types/api.ts`),
   `UserConfig` et `KEYS` (`src/main/io/config.ts`), `KINDS`
   (`src/main/ipc/settings.handlers.ts`), `FIELDS` (`Settings.tsx`), et l'hydratation du
   premier lancement, qui liste les trois clés en dur (`src/main/index.ts`). Une clé
   absente de `KEYS` est perdue en silence à la relecture de `config.json`.
6. **Points d'appel du SDK** : `runSkill` et `runRaw` reçoivent leurs paramètres des
   `deps` du moteur (`src/main/engine.ts` : `defaultDeps`, `applyConfig`, deux appels).

| | |
| --- | --- |
| **Référence** | `docs/modules/reglages/specs.md` (US-SET-01 et 02, résolution `env > file > défaut`) ; `docs/project/security.md` (aucun secret stocké par l'app) ; `docs/BRIEF.md` § 4 ; constats ci-dessus. |
| **Critère de sortie** ⚓ | 1. Réglage vide (défaut) : `options.env` n'est pas passé au SDK, comportement identique à v1.0.1 (test). 2. Réglage rempli : `options.env` part d'une copie de `process.env`, porte `CLAUDE_CONFIG_DIR` en chemin absolu (`~` développé) et ne contient ni `ANTHROPIC_API_KEY`, ni `ANTHROPIC_AUTH_TOKEN`, ni `CLAUDE_CODE_OAUTH_TOKEN`, pour `runSkill` comme pour `runRaw` (tests). 3. `process.env` du processus principal n'est jamais modifié (test). 4. Priorité `BREVES_CLAUDE_CONFIG_DIR` > `config.json` > vide (test). 5. Le champ se vide depuis la vue Réglages, l'enregistrement réussit, et la valeur vide persiste après relancement (test et essai réel). 6. Une valeur non vide qui n'est pas un dossier existant est refusée à l'enregistrement (test). 7. Essai réel avec l'app pointée sur un dossier vide : un run échoue sur un message lisible qui donne la commande `CLAUDE_CONFIG_DIR=<dossier> <claudeBin> auth login`, chemin absolu du binaire compris. 8. Commande verify du projet verte. 9. `.env.example` et `docs/modules/reglages/specs.md` décrivent le réglage. 10. `package.json` en 1.0.2. |
| **Conventions** ⚓ | aucune |
| **Dépendances amont** ⚓ | `main` à `c2a7f9c` ou après (adoption de la chaîne, contenu applicatif v1.0.1) ; aucune itération ouverte (itération 1 au statut TODO). |

## Objet

Ajouter un réglage optionnel « Dossier de configuration Claude » (`claudeConfigDir`,
variable `BREVES_CLAUDE_CONFIG_DIR`), transmis au Claude Agent SDK par
`CLAUDE_CONFIG_DIR`. Rempli, chaque run de l'app utilise le compte connecté dans ce
dossier. Vide, rien ne change. C'est le premier réglage optionnel de l'app, et c'est ce
point qui porte l'essentiel du risque.

## Périmètre

**Inclus**
- Résolution du réglage (`src/main/io/env.ts`) : défaut vide, `~` développé pour les trois
  sources, même priorité que les autres réglages.
- Persistance (`config.json`) et hydratation du premier lancement.
- Transmission au SDK par `runSkill` et `runRaw`, seulement quand le réglage est rempli :
  copie de `process.env`, ajout de `CLAUDE_CONFIG_DIR`, retrait des trois variables d'auth
  qui passeraient devant le compte choisi.
- Mise à jour à chaud à l'enregistrement (`applyConfig`) : une chaîne vide efface le
  réglage.
- Notion de réglage optionnel dans la validation (main et renderer) : vide = valide,
  sinon dossier existant. Champ en mode dossier avec « Parcourir… », et moyen explicite de
  le vider.
- Message clair pour un compte non connecté, avec la commande de connexion.
- `.env.example`, `docs/modules/reglages/specs.md` (nouvelle user story), manuel
  `docs/user/` si les Réglages y sont décrits.

**Exclus**
- Connexion OAuth depuis l'app, gestion de plusieurs comptes, clés API.
- Création du dossier par l'app (`claude auth login` s'en charge).
- Pré-vérification par `claude auth status` au démarrage ou à l'enregistrement : l'erreur
  au premier run suffit.
- Distinction des comptes dans le Brain Ledger (voir Risques).

## Risques & inconnues

- **Sémantique de `options.env` du SDK** (80 %) : en supposant que le SDK *remplace*
  l'environnement du sous-processus quand `env` est fourni, la copie de `process.env` est
  indispensable. S'il *fusionne*, elle reste sans effet. Dans les deux cas, ne passer
  `env` que si le réglage est rempli garantit le critère 1. À confirmer dans le `sdk.d.ts`
  installé (le worktree de cadrage n'avait pas de `node_modules`).
- **Forme du refus « Not logged in »** : ni le libellé exact ni son canal (texte du
  `result`, exception, stderr) ne sont vérifiés. La détection doit rester tolérante, et le
  message d'origine doit rester visible quand elle échoue.
- **Champ verrouillé par l'environnement** : si `BREVES_CLAUDE_CONFIG_DIR` est posée
  (`.env` ou shell), le champ est en lecture seule et ne se vide pas depuis l'app. C'est
  voulu (US-SET-01) : pour revenir au compte du Mac, on retire la variable.
- **Blocage de l'enregistrement par un champ vide** : si la vue désactive « Enregistrer »
  dès qu'un champ est invalide, un champ optionnel vide la bloque tant que la notion
  d'optionnel n'atteint pas le renderer. Le critère 5 le couvre.
- **Brain Ledger** : les runs du second compte sont émis sans distinction de compte. Un
  suivi de consommation par abonnement serait faussé. Accepté hors périmètre.
- **Historique des sessions déplacé** : les transcriptions vont dans `<dossier>/projects`,
  plus dans `~/.claude/projects`. Rien dans l'app ne semble les lire, à confirmer par une
  recherche dans `src/main`.
- **Registre en double** : `docs/ROADMAP.md` et `docs/BRIEF.md` § 6 inscrivent une
  itération 1 « compte-claude » au statut TODO, qui couvre le même besoin. Une fois le
  hotfix livré, cette ligne est caduque. Son retrait ou sa requalification revient à
  l'initializator.

## Essai avec le second compte (recette manuelle)

1. `mkdir -p ~/.claude-breves`
2. `CLAUDE_CONFIG_DIR=~/.claude-breves ~/.local/bin/claude auth login` : connexion au
   second compte dans le navigateur.
3. `CLAUDE_CONFIG_DIR=~/.claude-breves ~/.local/bin/claude auth status` : `loggedIn: true`
   et l'e-mail du second compte.
4. `claude auth status`, sans la variable : le compte du Mac n'a pas changé.
5. Dans l'app, Réglages : choisir `~/.claude-breves`, enregistrer, lancer une édition.
   Vider le champ, enregistrer, relancer : retour au compte du Mac.
