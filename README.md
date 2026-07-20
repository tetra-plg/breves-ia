# Compagnon Brèves IA

App de bureau locale (Electron) qui pilote la commande `/breves-ia` du BoilingBrain :
on jette des sujets IA en vrac, l'app lance la vérification (fan-out d'enquêteurs via
le Claude Agent SDK), rédige dans la plume de Pierre (SOUL), tu valides ou corriges,
puis elle archive (clip + note + SOUL + ingest) dans le wiki personnel.

## Prérequis

- **Node ≥ 22** (voir `.nvmrc` ; `nvm use`)
- **Auth Claude locale** : l'app utilise le Claude Agent SDK avec les identifiants de
  Claude Code déjà présents sur la machine.
- **Repo BoilingBrain** accessible. Par défaut `/Users/pleguern/Workspace/BoilingBrain` ;
  surchargeable via `BREVES_BB_DIR` (fichier `.env`, voir `.env.example`).
  Les sous-commandes `/breves-verify`, `/breves-draft`, `/breves-archive` et la `SOUL`
  vivent dans ce repo (`.claude/`).

## Installation

```bash
npm install
```

## Lancer l'app

```bash
npm start
```

Une fenêtre compagnon (400×760) s'ouvre. Parcours : Dashboard → Nouvelle édition
(sujets en vrac) → Vérification → Rédaction (éditable) → Valider / Corriger → Archivé.

Vues de configuration accessibles depuis l'en-tête : **SOUL** (la plume), **Agents**
(modèle/outils/prompt des sous-agents), **Commandes** (slash-commands), **Historique**
(relecture des éditions archivées).

## Construire l'app macOS (.dmg)

```bash
npm run make
```

Produit `out/make/Brèves IA-<version>-arm64.dmg` (Apple Silicon), avec l'icône de l'app.
L'app est **signée ad-hoc** (pas de Developer ID / notarisation) : au 1er lancement,
**clic-droit sur l'app → Ouvrir** pour passer Gatekeeper. Installation : monter le `.dmg`
et glisser « Brèves IA » dans Applications.

## Développement

```bash
npm run storybook       # design system + primitives (Storybook)
npm run typecheck       # tsc --noEmit
npm run lint            # eslint
```

Un hook **pre-commit** (Husky) rejoue `typecheck + lint + test` à chaque commit.

## Moteur en ligne de commande (sans UI)

```bash
npm run breves verify "GLM 5.2, modèle chinois open source 753B"
npm run breves draft  < verify-output.json
npm run breves archive < draft-output.json   # écrit dans le wiki
```

## Tests

```bash
npm test
```

Couvre la logique pure (moteur + UI) : validation des entrées, contrats de sortie,
parsing du flux, runner (SDK mocké), lecteurs SOUL/éditions, machine d'états des vues,
modèle des cartes de vérification, helpers de formatage, dispatch moteur.

## Notes

- **`breves-archive` écrit dans le wiki** (`raw/` via le MCP `boiling-brain-wiki` +
  `/ingest`). Ne valide une édition que lorsqu'elle est prête.
- **Garde-fou central** : l'app n'invente jamais. Un fait non confirmé est signalé
  (`non_verifie`), jamais affirmé.
- **Progression « checking »** : les 5 étapes se cochent sur des événements réels. Si le
  moteur n'émet pas de jalons intermédiaires, la carte se termine quand même via le
  résultat final (pas de fausse animation).
- L'app est **locale, mono-utilisateur** : pas d'auth applicative, pas de serveur.

## Brain Ledger (capture)

Les pipelines de brèves sont mesurées dans le **Brain Ledger** (dashboard d'observabilité,
repo contrat `bb-observable-ledger`). Contexte : l'app appelle Claude via le **Claude Agent
SDK en process** (`query()`), donc ni la route `hooks` (settings.json non chargé par le SDK)
ni la route `run` (enveloppe `claude -p`) du contrat ne s'appliquent. Route retenue :
**emit au bord du SDK**. Le message `result` du SDK (qui porte déjà `usage`/`modelUsage`/
`total_cost_usd`, forme identique à `claude -p --output-format json`) est passé tel quel à
l'émetteur partagé via `brain-ledger emit --from-claude-json -` ([ledger.service.ts](src/main/services/ledger.service.ts),
appelé depuis [engine.ts](src/main/engine.ts) `dispatch`). **Aucun code de capture n'est
développé ni copié dans le projet** : seul un branchement mince appelle le binaire du contrat.

| Pipeline (`pipeline_id`) | Mesurée | Route | Comptage (`--units`) | kind |
| --- | --- | --- | --- | --- |
| `breves-verify` | oui | emit SDK | `output.topics.length` | `breve` |
| `breves-draft` | oui | emit SDK | `inputs.topics.length` | `breve` |
| `breves-archive` | oui | emit SDK | `inputs.topics.length` | `breve` |
| `/ingest` (post-archive) | **non** | — | — | — |

- **Substrat** : `claude_code_subscription` → `cost.type: normalized` (coût fictif recalculé
  depuis la grille `ops/metrics/pricing/anthropic-2026-07.json`, jamais une facture réelle).
- **Sous-agents capturés nativement** : `modelUsage` du message `result` agrège déjà
  `enqueteur`/`sceptique`/`redacteur`. Modèles attendus : `claude-opus-4-8[1m]`
  (orchestrateur, défaut machine) et `claude-sonnet-5` (sous-agents).
- **Coût recalculé, pas facturé** : l'émetteur recalcule depuis la grille ; le
  `total_cost_usd` du SDK ne sert qu'à l'étalonnage.
- **Limite assumée — WebSearch** : `enqueteur`/`sceptique` font du WebSearch (facturé
  $10/1000 requêtes), **non couvert** par la grille de tokens. `breves-verify` porte donc un
  résidu de coût ; `breves-draft` et `breves-archive` (sans WebSearch) sont exacts à l'étalonnage.
- **Limite assumée — statut** : `success`/`failure` selon le résultat du skill (pas de
  `partial`). Un échec émet quand même un événement (coût réel du run raté), `--error-type
  skill_failure` sans message (zéro contenu client dans le ledger).
- **Limite assumée — `/ingest` hors ledger** : l'ingestion wiki (`runRaw`, cwd BoilingBrain)
  n'est pas instrumentée (plomberie côté wiki, hors production de brèves).
- **Robustesse** : l'emit est ancré sur `repoDir` (résolu via `BREVES_REPO_DIR`). Le binaire
  `brain-ledger` est résolu par **chemin absolu** (`BREVES_LEDGER_BIN`, puis `~/bin` /
  `~/.local/bin`, sinon PATH) pour fonctionner même lancé par le Finder (dont le PATH ne
  contient pas `~/bin`). Si la config `ops/metrics/ledger.config.json` n'est pas trouvée, ou
  le binaire introuvable, l'emit est un **no-op silencieux** — le ledger ne casse jamais l'app.
- **Publication** : `git: commit` (commit local à chaque run, pas de push à chaque brève) ;
  le dashboard ne voit le ledger qu'après un **push** vers la branche par défaut distante.
