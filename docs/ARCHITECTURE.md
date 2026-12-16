# Architecture — Brèves IA

Ce document décrit le produit tel qu'il est : composants, responsabilités, interfaces. Le découpage d'une itération en parties vit dans `docs/roadmaps/iteration-N.md`. Le détail constaté (modèles de données, séquences, 20 canaux IPC tracés au fichier) reste dans `docs/project/architecture.md`.

## 1. Vue d'ensemble

Brèves IA est une app de bureau locale (Electron, macOS, mono-utilisateur, sans serveur) qui pilote le Claude Agent SDK en trois phases : vérification des sujets (fan-out d'enquêteurs, passe sceptique), rédaction dans la plume de Pierre (SOUL), archivage dans le wiki BoilingBrain. Ce n'est ni un SaaS ni un outil multi-rédacteurs.

Principe porteur : une architecture en couches strictes. Le `domain` est pur et testable seul. `main` et `renderer` ne s'importent jamais et ne se parlent que par le contrat IPC de `shared`. Les prompts (agents, commandes, SOUL) sont des données externes au bundle, éditables depuis l'app.

## 2. Composants

| Composant | Responsabilité | Dépend de |
|---|---|---|
| `domain` (`src/domain/`) | Logique pure : SOUL (parse, réécriture), édition (rendu HTML, sentinelles `«BREVES»`, extraction JSON), machine d'états de vérification, agents/commandes (parse, sérialisation), navigation, formatage. | rien (ni Electron, ni React) |
| `shared` (`src/shared/`) | Contrats main ↔ renderer : schémas Zod d'entrée et de sortie des skills, types `Api` et canaux IPC, liste des skills autorisés et construction des prompts. | `domain` |
| `main` (`src/main/`) | Processus Electron : boot, handlers IPC par groupe, `engine` (orchestration du pipeline, CRUD SOUL/agents/commandes, dashboard), `services/llm` (pont SDK), `services/ledger` (émission d'usage vers le Brain Ledger), `io/` (config utilisateur, résolution env > fichier > défaut, lecture SOUL et éditions). | `domain`, `shared`, SDK, données externes |
| `preload` (`src/preload/`) | Pont `contextBridge` : expose `window.api` au renderer. | `shared` |
| `renderer` (`src/renderer/`) | UI React + store Zustand unique : 14 vues (Dashboard, pipeline Compose → Checking → Editor → Archived, SOUL, Agents, Commandes, Réglages, Historique), design system tokenisé (`components/ui/`, Storybook). | `preload` (via `window.api`), `domain`, `shared` |
| Prompts du pipeline (`.claude/`) | Sous-agents `enqueteur`, `sceptique`, `redacteur`, commandes `breves-verify`, `breves-draft`, `breves-archive`, profil éditorial `breves-ia/SOUL.md`. Données, hors asar. | — |
| CLI (`scripts/breves-cli.ts`) | Moteur sans UI (`npm run breves`), outil de dev non embarqué. | `main` |
| Externes | Claude Agent SDK et binaire `claude` (identifiants locaux), repo BoilingBrain (`raw/`), MCP wiki (Python fastmcp, stdio), Brain Ledger. | — |

## 3. Interfaces

- **Contrat IPC** (`src/shared/types/ipc.ts`) : 19 canaux `invoke` (pipeline, dashboard, SOUL, agents, commandes, système, réglages) et un flux push `command-event` (`StreamEvent`). Inventaire tracé : `docs/project/architecture.md` § Surface IPC.
- **Skills SDK** : entrées validées par `validateInputs` (Zod strict) avant l'appel, sorties JSON validées par `validate*Output`. Seuls les skills de `ALLOWED_SKILLS` sont lancés.
- **Sentinelles `«BREVES»`** : lignes texte émises par le SDK pendant la vérification, converties en `TopicEvent` par `parseSentinels` et réduites en cartes par `applyEvent`.
- **Configuration** : réglages `bbDir`, `repoDir`, `claudeBin` résolus env (`BREVES_*`) > `{userData}/config.json` > défaut ; MCP wiki par `BREVES_WIKI_PY` / `BREVES_WIKI_SCRIPT`. Appliquée à chaud par `applyConfig`. Quatrième réglage, optionnel : `claudeConfigDir` (défaut `''`, variable `BREVES_CLAUDE_CONFIG_DIR`). Non vide, `runSkill` et `runRaw` reçoivent `options.env` : copie de `process.env` avec `CLAUDE_CONFIG_DIR`, sans `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` ni `CLAUDE_CODE_OAUTH_TOKEN` ; vide, `options.env` n'est pas posé. Canal `validate-path` : payload `{ path, kind, optional? }` ; `Api.validatePath(path, kind, optional?)` côté preload.
- **Fichiers d'échange** : SOUL (`.claude/breves-ia/SOUL.md`, sections §1 à §6), agents et commandes (Markdown à frontmatter sous `.claude/`), éditions archivées et clippings sous `BoilingBrain/raw/`.
- **Contrats vérifiés mécaniquement** : chaque primitive `components/ui/` a sa story (`tests/renderer/stories-coverage.test.mjs`) ; alias d'import (`tests/alias.test.mjs`).

## 4. Arborescence

```
.
├── .claude/                 agents/, commands/, breves-ia/ (SOUL), settings.json
├── build/                   entitlements macOS
├── docs/                    socle factory (BRIEF, CONVENTIONS, ARCHITECTURE, ROADMAP, briefs/, roadmaps/, brainstorms/, parts/)
│                            + rétro-doc (project/, user/, modules/, REVERSE_*.md), buildlog/, superpowers/
├── ops/metrics/             configuration et journal du Brain Ledger
├── scripts/                 breves-cli.ts, typecheck.mjs, smoke-boot.mjs, install-local.sh
├── src/
│   ├── config/              constantes de fenêtre
│   ├── domain/              logique pure
│   ├── shared/              schémas Zod, types IPC/API, skills
│   ├── main/                index.ts, engine.ts, ipc/, io/, services/ (llm, ledger)
│   ├── preload/             contextBridge
│   ├── renderer/            App, layouts/, pages/, components/ (ui/), hooks/, store/, styles/
│   └── assets/
├── tests/                   domain/, main/, renderer/, shared/, fixtures/ (Vitest)
├── forge.config.ts, vite.{main,preload,renderer}.config.ts, vitest.config.mjs, tsconfig.json, eslint.config.mjs
└── package.json
```
