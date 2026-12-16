# BRIEF — Brèves IA

Synthèse de cadrage au format de la chaîne factory, posée à l'adoption de la chaîne
(2026-12-16) sur un produit déjà livré (v1.0.1). La rétro-documentation détaillée
reste la référence : `docs/project/vision.md`, `docs/project/specs.md`,
`docs/project/architecture.md`, `docs/project/security.md`, `docs/project/tests.md`,
le manuel `docs/user/` et le registre des écarts `docs/REVERSE_GAPS.md`.

## 1. Produit

Compagnon de bureau local (Electron, macOS) qui pilote le Claude Agent SDK : on jette
des sujets d'actualité IA en vrac, l'app lance une vérification parallèle
(sous-agents enquêteurs, passe sceptique), rédige dans la plume de Pierre (SOUL), puis
archive (clip, note, MAJ SOUL, ingest) dans le wiki BoilingBrain. Il permet de tenir
une cadence de newsletter IA fiable, à sa voix, sans y passer des heures.

## 2. Utilisateurs & usages

- Opérateur unique : Pierre, VP Engineering / référent IA chez Merim, profil expert
  (CLI, Claude Code, BoilingBrain).
- Lecteurs finaux des brèves (hors outil) : PM Merim non spécialistes IA.
- Parcours : Dashboard → Nouvelle édition → Vérification → Rédaction → Valider /
  Corriger → Archivé ; vues de configuration SOUL, Agents, Commandes, Réglages,
  Historique.

## 3. Périmètre

Livré avant la chaîne (v1.0.1) : pipeline verify / draft / archive, SOUL éditable,
suivi live, vues de configuration, historique et lecteur, CLI hors UI, packaging DMG
signé ad-hoc, design system et Storybook. Détail : `docs/project/vision.md` § Périmètre v1.

Exclus : distribution externe ou SaaS ; multi-rédacteurs / multi-SOUL (v2) ;
notarisation Apple ; planification automatique.

## 4. Contraintes & critères de succès

- App locale macOS mono-utilisateur, Node ≥ 22, binaire `claude` local et ses
  identifiants, repo BoilingBrain et MCP wiki pour l'archivage, SDK externalisé hors asar,
  `bypassPermissions` assumé (`docs/project/vision.md` § Contraintes).
- Critères : régularité de publication, fidélité à la plume, zéro fait inventé.

## 5. Risques & inconnues

Fidélité de la SOUL dans le temps, fiabilité du fan-out d'enquête, dépendance au MCP
BoilingBrain, portabilité des chemins, régularité d'usage (`docs/project/vision.md`
§ Risques). Écarts ouverts : `docs/REVERSE_GAPS.md`.

## 6. Itérations

| Itération | Nom | Brief | Critère de sortie |
|---|---|---|---|

Aucune itération prévue : l'itération 1 « compte-claude » a été livrée par le hotfix
1.0.2 (v1.0.2) et retirée du registre (docs/ROADMAP.md, journal).
