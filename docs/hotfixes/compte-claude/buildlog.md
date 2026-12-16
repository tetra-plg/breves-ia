# compte-claude (buildlog) : hotfix 1.0.2, autre compte Claude par CLAUDE_CONFIG_DIR

**Date** : 2026-12-16 → … · **Spec** : spec.md · **Plan** : plan.md
**Objectif** : réglage optionnel `claudeConfigDir` transmis au SDK, vide = v1.0.1 · **Statut** : en cours
**Lancement** : dispatch · **Session** : breves-ia-orchestrator-hotfix-compte-claude

## Déroulé
| Tâche | Rôle · modèle · effort ⚓ | Résultat | Reprises |
|-------|--------|----------|----------|

## Validation RÉELLE

## Gotchas
- Le SDK (`sdk.d.ts`) REMPLACE l'environnement du sous-processus quand `options.env` est passé : la copie de `process.env` est obligatoire. Risque du brief levé à la spec.

## Décisions / dettes / restes
- Spec validée par Pierre le 2026-12-16 (seul arrêt, `hitl.validation=design`) : fonction pure `buildSdkEnv` + câblage dans `llm.service`, bouton « Vider », aide de connexion sur une erreur d'authentification seulement.
- Registre en double (itération 1 « compte-claude » au statut TODO) : caduc après ce hotfix ; son retrait revient à l'initializator.
