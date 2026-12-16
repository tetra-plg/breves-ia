# Roadmap — registre des itérations

Source de vérité de l'avancement. Registre léger : une ligne par itération. Le
découpage en parties d'une itération vit dans docs/roadmaps/iteration-N.md, produit à
son démarrage par initializator (mode extension).

Statuts ⚓ : TODO / IN_PROGRESS / QA / DONE en `tracage=complet` ; réduits à
TODO / IN_PROGRESS / DONE en `tracage=leger`, où aucune étape du socle ne
lit ni ne consomme un statut QA distinct.

| Itération | Brief | Roadmap détaillée | Critère de sortie ⚓ | Statut ⚓ |
|---|---|---|---|---|

## Hotfixes
Une ligne par hotfix publié : la PR du hotfix l'écrit après sa création, pour que
la ligne voyage dans son squash.

| Version | Brief | PR | Date |
|---|---|---|---|
| 1.0.2 | docs/briefs/hotfix-1.0.2-compte-claude.md | #4 | 2026-12-16 |

## Journal
Une entrée par itération terminée ⚓ : date, verdict du critère de sortie, écarts
notables vs brief, enseignements pour l'itération suivante.

- 2026-12-16 — adoption de la chaîne factory sur un produit déjà livré (v1.0.1, livré
  hors chaîne et sans branche d'intégration ; historique conservé tel quel). Itération 1
  enregistrée TODO : son brief sera écrit par le brainstormer, puis l'initializator
  (mode extension) l'ouvrira et la découpera.
- 2026-12-16 — itération 1 « compte-claude » (TODO, jamais ouverte) retirée du registre :
  son objet a été livré par le hotfix 1.0.2 (v1.0.2, PR #4, docs/hotfixes/compte-claude/).
  Aucune itération en attente ; la prochaine, numérotée 1, sera enregistrée quand le
  brainstormer en aura produit le brief.
