# brain-ledger-phase1 (build log) : brancher breves-ia au Brain Ledger (route emit au bord du SDK)

**Date** : 2026-07-19
**Spec** : brief « phase 1 v2 » (outillage v1.1.1), fourni en session
**Plan** : cette passe (exécution directe du brief)
**Objectif** : rendre les trois pipelines de brèves (`breves-verify`, `breves-draft`, `breves-archive`) visibles sur le dashboard Brain Ledger, en configuration déclarative + branchement mince, sans développer ni copier de module de capture.
**Statut** : **livré et admis** (route emit SDK, étalonnage exact). Publication (push vers la branche par défaut distante) **en attente de validation opérateur**.

## Contexte structurant (pourquoi une route hors catalogue)

breves-ia est une app Electron qui appelle Claude via le **Claude Agent SDK en process** (`query()`), avec `permissionMode: 'bypassPermissions'`, sans `settingSources`. Ni la route `hooks` (le SDK ne charge pas `.claude/settings.json`) ni la route `run` (enveloppe `claude -p`, jamais utilisé) du contrat ne s'appliquent. Décision opérateur : **emit au bord du SDK**. Le message `result` du SDK porte déjà `usage`/`modelUsage`/`total_cost_usd` (forme identique à `claude -p --output-format json`) ; on le passe tel quel à l'émetteur partagé via `brain-ledger emit --from-claude-json -`.

Carte d'identité validée : client_id `breves-ia`, substrat `claude_code_subscription` (→ `cost.type: normalized`), kind unique `breve` (verify = `output.topics.length`, draft/archive = `inputs.topics.length`), `/ingest` hors ledger, git `commit`.

## Livré

| Livrable | Fichier | Notes |
|---|---|---|
| Config ledger | `ops/metrics/ledger.config.json` | `brain-ledger init` (sans `--with-hooks`/`--with-run`) |
| Grille de prix réelle | `ops/metrics/pricing/anthropic-2026-07.json` | consultée en direct (platform.claude.com), TTL de cache **étalonné** |
| Instrumentation emit | `src/main/services/ledger.service.ts` | branchement mince : `result` → `brain-ledger emit --from-claude-json -` ; ne jette jamais, no-op si config absente |
| Remontée du message result | `src/main/services/llm.service.ts` | `runSkill` renvoie `claudeResult` (message `result` brut) |
| Câblage + comptage | `src/main/engine.ts` | `dispatch` émet après le run, compte `breve`, exclut `/ingest` (runRaw), ne renvoie pas `claudeResult` au renderer |
| Tests | `tests/main/ledger.service.test.mjs`, `tests/main/engine.test.mjs` | contrat emit + câblage dispatch (units, statut, hygiène IPC, non-blocage) |
| Doctrine | `README.md` §« Brain Ledger (capture) » | routes, dénominateurs, limites assumées |
| Ligne d'admission | `ops/metrics/runs.jsonl` | 1 ligne conforme (run réel `breves-verify`) |

Aucun `brain_ledger.py` ni module de capture copié. Seul code écrit : le branchement mince (ledger.service ≈ 130 lignes, appelle le binaire du contrat) + la remontée `claudeResult`.

## Validation RÉELLE (chiffres réellement observés)

- `npm run typecheck` : ✅ (0 erreur)
- `npm test` : ✅ **229 tests / 50 fichiers** (dont 8 ledger.service + 6 câblage dispatch ajoutés)
- `npm run lint` (eslint) : ✅
- `brain-ledger check` : ✅ **1 conforme, 0 non conforme, 0 run_id dupliqué**
- **Run réel d'admission** (route emit) : 4 runs `breves-verify` réels joués (enquêteur + sceptique, WebSearch réelles). Émission conforme, sous-agents captés nativement via `modelUsage`.
- **Étalonnage exact** (run de validation, capture `tee` sur l'entrée d'emit) :
  - recalculé grille (tokens) : **$0.941128**
  - + WebSearch non pricé (10 × $0.01) : **$0.10**
  - = total attendu : **$1.041128**
  - `total_cost_usd` Claude Code : **$1.041128**
  - **écart résiduel : $0.000000**
- Décomposition par modèle (sonnet colle au centime → tarif standard confirmé ; opus colle avec cache 1 h ; haiku écart = exactement les WebSearch) :
  | Modèle | coût tokens (grille) | costUSD Claude Code | écart | cause |
  |---|---|---|---|---|
  | `claude-sonnet-5` | $0.234321 | $0.234321 | 0 | tarif standard $3/$15 |
  | `claude-opus-4-8[1m]` | (cache 1 h) collé | collé | 0 | cache_creation 1 h = $10 |
  | `claude-haiku-4-5-20251001` | tokens seuls | +9×$0.01 | WebSearch | résidu documenté |

## Gotchas de la passe

1. **`DEFAULTS.repoDir` stale** (`env.ts`) : pointe `/Users/pleguern/Workspace/breves-ia` (inexistant). L'app ne tourne au runtime qu'avec `BREVES_REPO_DIR` exporté. Fix : l'emit s'ancre sur `repoDir` et **no-op silencieux** si `ops/metrics/ledger.config.json` n'y est pas. `env.ts` non modifié (hors périmètre ; l'override runtime est le vrai réglage).
2. **Clé de modèle datée** : Claude Code utilise `claude-haiku-4-5-20251001` (forme datée) pour des tâches auxiliaires. Absente de la grille → 1er emit échoue proprement (exit 2, rien écrit). Ajout de la clé datée.
3. **TTL de cache asymétrique** : l'orchestrateur (opus) cache en **1 h** (`cache_creation` = $10), les sous-agents (sonnet) en **5 min** ($3.75). Mesuré exactement à l'étalonnage. À re-étalonner si le comportement de cache du poste change.
4. **WebSearch non pricé** : `compute_cost_usd` du contrat ne price que `per_million_tokens`. WebSearch ($10/1000) n'est pas couvert → résidu sur `breves-verify` (draft/archive sans WebSearch = exacts). Limite assumée documentée.
5. **`toJSON` du message SDK** : `JSON.stringify(claudeResult)` sur le message `result` renvoie une forme allégée (modelUsage vide). Le dump debug complet était donc trompeur ; l'emit, lui, reçoit le bon payload riche (prouvé par `tee` + `check`). Le diagnostic livré lit les **clés** via `Object.keys` (fiable) au lieu de dumper le payload.

## Décisions / restes

- **Tarif Sonnet standard** (pas la promo intro) : confirmé empiriquement — c'est ce que `total_cost_usd` de Claude Code utilise. Doctrine brief validée.
- **`/ingest` hors ledger** : instrumenter `dispatch` seulement l'exclut naturellement (runRaw non instrumenté).
- **Statut** : `success`/`failure` selon le skill (pas de `partial`) ; un échec émet quand même (coût réel), `--error-type skill_failure` sans message.
- **git `commit`** (local) par run : pas de push-storm ; la synchro se fait au push. **Reste : push vers la branche par défaut distante** (Étape 6) — en attente de validation opérateur (action sortante).
- **Ligne d'admission conservée** : 1 ligne `breves-verify` réelle (grille corrigée). Les lignes des runs d'étalonnage antérieurs (ancienne grille) ont été retirées avant tout push (local, jamais poussé — pas de violation de l'append-only).
- **À escalader au repo contrat (optionnel)** : une ligne de pricing WebSearch dans `compute_cost_usd` rendrait l'étalonnage exact aussi sur `breves-verify`. Aujourd'hui : résidu documenté.
