# compte-claude (buildlog) : hotfix 1.0.2, autre compte Claude par CLAUDE_CONFIG_DIR

**Date** : 2026-12-16 → … · **Spec** : spec.md · **Plan** : plan.md
**Objectif** : réglage optionnel `claudeConfigDir` transmis au SDK, vide = v1.0.1 · **Statut** : en cours
**Lancement** : dispatch · **Session** : breves-ia-orchestrator-hotfix-compte-claude

## Déroulé
| Tâche | Rôle · modèle · effort ⚓ | Résultat | Reprises |
|-------|--------|----------|----------|
| 1 — Résolution, env du SDK, persistance | implémenteur · sonnet · medium | 449107f ; `expandHome`, `buildSdkEnv`, clé `claudeConfigDir` (env, config, hydratation) | — |
| 2 — Validation optionnelle | implémenteur · sonnet · medium | 55e8d81 + c3dc179 ; `settingValid`, `validatePath` avec `optional` | 1 ronde de correctif (même agent) : `~` développé seulement pour le réglage optionnel |
| 3 — Transmission au SDK, aide de connexion | implémenteur · sonnet · medium | 0d1af7b ; `options.env` posé seulement si rempli, `withLoginHint`, `applyConfig` | — |
| 4 — Vue Réglages, bouton « Vider » | implémenteur · haiku · medium | 52642a4 ; story `Optionnel` | — |
| 5 — Documentation | implémenteur · haiku · medium | 2e8eb71 + fcce1c9 | 1 ronde de correctif (même agent) : le guide comptait encore « trois chemins » |

Exécution en série : `vagues.sh` rend « mode : série (plan sans déclaration) ». Pas de revue par tâche (`dev.methode=subagents`).

### QA

| Cran | Tête vue | Résultat |
|---|---|---|
| 1 simplify | — | inactif (`qa.simplify=off`) |
| 2 security-review | — | inactif (`qa.security-review=off`) |
| 3 code-review whole-branch (base 0029a82) | c5ce525 | axe Standards · opus · high ; axe Spec · opus · high. Bloquants corrigés : libellé et motif de `withLoginHint` ramenés à la spec ; décisions prouvées une seule fois, à leur couche (`pathSettingValid`, `expandHome`, `resolveSetting`) ; mise en place de test partagée (`setup`, `RAW`, `cfgDeps`) ; règle « optionnel » non dupliquée entre `settingValid` et `validatePath` ; ARCHITECTURE.md et implementation.md mis à jour ; spec amendée. Correctifs : c57d40e, a9dc5d4, 5d25104 (implémenteur · sonnet · medium), 1192671, 4ee25bf (implémenteur · haiku · medium) |
| 3 re-revue bornée | 4ee25bf | relecteur · sonnet · medium. Preuve indépendante des retraits : 3 « preuve manquante » (le `~` dans `loadEngineConfig`, `applyConfig`, `buildSdkEnv`). Décision : `~` développé aux deux seuls points d'entrée, cas de câblage rétablis, développement redondant retiré de `buildSdkEnv`/`withLoginHint` : ab2f4ad, 53c85b2 (même implémenteur). Diff de cette ronde relu par l'orchestrator. |
| 4 Commande verify | 53c85b2 | ✅ (ci-dessous) |

Filet : la branche modifie `package.json`, `package-lock.json` (version 1.0.1 → 1.0.2 seulement, relu ligne à ligne) et `tests/` (relu ligne à ligne : les tests d'avant la branche passent sur les helpers partagés avec les mêmes assertions ; aucun invariant détendu).

Écartés (signalements de goût de l'axe Standards) : drapeau `(kind, optional)` relayé en paire ; liste `OPTIONAL` à une clé. Mineurs laissés : `getSettings` ne vérifie plus `value === ''` (la valeur vient de `resolveSetting`, prouvé) ; `const fakeSys ={` mal espacé (le lint ne l'impose pas).

## Validation RÉELLE
- `npm run typecheck` ✅ · `npm run lint` ✅ · `npm test` ✅ 50 fichiers, 255 tests (base avant dev : 50 fichiers, 230 tests), tête 53c85b2.
- Ratio lignes de test / lignes de code ajoutées (`git diff --numstat 0029a82 HEAD -- src tests`) : 222 / 120.
- Recette manuelle du brief (C5 réel, C7) : **non jouée**. Elle demande la connexion d'un second compte Claude (`claude auth login`), un geste de Pierre.

## Gotchas
- Le SDK (`sdk.d.ts`) REMPLACE l'environnement du sous-processus quand `options.env` est passé : la copie de `process.env` est obligatoire. Risque du brief levé à la spec.

## Décisions / dettes / restes
- Spec validée par Pierre le 2026-12-16 (seul arrêt, `hitl.validation=design`) : fonction pure `buildSdkEnv` + câblage dans `llm.service`, bouton « Vider », aide de connexion sur une erreur d'authentification seulement.
- Décision (T2) : `expandHome` n'est appliqué qu'aux réglages optionnels. La décision 6 de la spec l'appliquait à tous, mais le moteur ne développe pas `~` pour `bbDir`/`repoDir`/`claudeBin` : un `~/x` aurait passé la validation puis échoué à l'usage. Coût si faux : `~` reste refusé pour les réglages obligatoires, comme en v1.0.1.
- Décision (pré-scan) : `EngineDeps.claudeConfigDir` est optionnel (la spec disait `string`) : les doubles de test existants n'ont pas la clé ; aucun comportement ne change.
- Écart admis (T4) : `optional` est relayé aussi dans `onChange` de la vue, nécessaire pour qu'un champ vidé à la main soit valide.
- Constat demandé par le brief : `grep -rn projects src/main` → aucune occurrence ; rien dans l'app ne lit `~/.claude/projects`.
- Motif d'auth de `withLoginHint` : exactement celui de la spec (corrigé en QA) ; il ne s'applique que si le réglage est rempli.
- Registre en double (itération 1 « compte-claude » au statut TODO) : caduc après ce hotfix ; son retrait revient à l'initializator.
- Spec amendée en QA (2026-12-16) : décisions 4 et 6 et table des preuves alignées sur le code livré (voir § Amendements de la spec).
