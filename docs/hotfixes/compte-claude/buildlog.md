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

## Validation RÉELLE

## Gotchas
- Le SDK (`sdk.d.ts`) REMPLACE l'environnement du sous-processus quand `options.env` est passé : la copie de `process.env` est obligatoire. Risque du brief levé à la spec.

## Décisions / dettes / restes
- Spec validée par Pierre le 2026-12-16 (seul arrêt, `hitl.validation=design`) : fonction pure `buildSdkEnv` + câblage dans `llm.service`, bouton « Vider », aide de connexion sur une erreur d'authentification seulement.
- Décision (T2) : `expandHome` n'est appliqué qu'aux réglages optionnels. La décision 6 de la spec l'appliquait à tous, mais le moteur ne développe pas `~` pour `bbDir`/`repoDir`/`claudeBin` : un `~/x` aurait passé la validation puis échoué à l'usage. Coût si faux : `~` reste refusé pour les réglages obligatoires, comme en v1.0.1.
- Décision (pré-scan) : `EngineDeps.claudeConfigDir` est optionnel (la spec disait `string`) : les doubles de test existants n'ont pas la clé ; aucun comportement ne change.
- Écart admis (T4) : `optional` est relayé aussi dans `onChange` de la vue, nécessaire pour qu'un champ vidé à la main soit valide.
- Constat demandé par le brief : `grep -rn projects src/main` → aucune occurrence ; rien dans l'app ne lit `~/.claude/projects`.
- Motif d'auth de `withLoginHint` volontairement large ; il ne s'applique que si le réglage est rempli.
- Registre en double (itération 1 « compte-claude » au statut TODO) : caduc après ce hotfix ; son retrait revient à l'initializator.
- Spec amendée en QA (2026-12-16) : décisions 4 et 6 et table des preuves alignées sur le code livré (voir § Amendements de la spec).
