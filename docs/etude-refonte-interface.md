# Étude : refonte de l'interface (tranche 39, étape 4)

Date : 2026-12-11. Statut : maquette à valider (`docs/maquettes/refonte-interface/index.html`), aucun code écrit.

## 1. Besoin

Rendre toute l'application cohérente et conforme aux normes reconnues, sans changer ce qu'elle fait ni ce qu'elle montre :
mêmes données, mêmes droits, mêmes parcours. On harmonise la présentation écran par écran à partir d'un système de design unique.

Critères d'acceptation :
- un seul modèle d'en-tête de page, de tableau, de tuile, de badge de statut, de bouton et d'onglet sur les 17 écrans ;
- WCAG 2.2 niveau AA : axe sans violation sur les 17 écrans, cibles d'au moins 24 px, focus jamais masqué par la barre collante ;
- aucune couleur ni taille de texte écrite en dur hors `tokens.css` (aujourd'hui : 80 couleurs, 47 tailles) ;
- tests existants verts (pytest, Vitest, e2e), captures « après » comparées aux captures « avant ».

## 2. Normes retenues et ce qu'elles imposent ici

| Norme | Règles appliquées à cette application |
|---|---|
| WCAG 2.2 AA | Contraste 4,5:1 (texte) et 3:1 (composants) ; 2.4.11 focus non masqué (barre collante → `scroll-padding-top`) ; 2.5.8 cible ≥ 24 px ; 3.2.3/3.2.4 navigation et libellés identiques d'une page à l'autre ; 3.3.7 pas de ressaisie (filtres conservés dans l'URL, déjà acquis) ; 1.4.1 jamais la couleur seule (déjà acquis). |
| Nielsen (10 heuristiques) | n°4 cohérence et standards : un même élément a le même aspect partout ; n°8 esthétique minimaliste : pas de texte répété dans chaque tuile ; n°1 visibilité de l'état : onglet actif, filtre actif, statut d'un mois ; n°3 contrôle : retour et fil d'Ariane au même endroit. |
| Material 3 | Barre d'application et navigation : indicateur d'onglet actif discret, couleur forte réservée à l'action principale ; échelle de texte à rôles fixes ; états (survol, focus, pressé, désactivé) identiques sur tous les contrôles. |
| IBM Carbon | En-tête de page (fil, titre, sous-titre, actions à droite, onglets), tableau de données (en-tête, tri, lignes de groupe, actions en fin de ligne, densité), casse de phrase pour titres et boutons, surfaces unies sans effet décoratif derrière les données. |

## 3. Existant (inventaire)

Captures « avant » : `frontend/captures/avant-39/` (17 écrans en 1440 px, 4 en 390 px), produites par `frontend/e2e/inventaire.mjs`, qui fait aussi l'audit axe.
Audit axe (WCAG 2.0 à 2.2 A/AA) : **1 violation** (contraste du pied de tableau `.cmp`, page Individuel).

Le socle est solide (jetons, états vide/chargement/erreur, `Variation`, focus visible, impression). Le problème est la **cohérence** : chaque tranche a posé ses propres variantes.

| Élément | Variantes trouvées | Écrans |
|---|---|---|
| En-tête de page | 3 : titre en MAJUSCULES sur le fond photo ; titre sur bande blanche sans fil ; bande blanche avec « ← Retour », fil, titre, sous-titre | Budget réalisé, Graphes, Répartition, Individuel / Administration / pages d'administration et détail KPI |
| Onglet actif | 2 : pastille rouge pleine (menu principal) ; soulignement rouge (détail KPI) | toutes |
| En-tête de tableau | 3 : marine plein ; gris clair (détail KPI) ; bandeau marine + en-têtes gris en majuscules (Utilisateurs) | toutes |
| Titres de section | MAJUSCULES (« SUIVI MENSUEL », « DONNÉES DE 2026 », « EFFECTIF ») et casse de phrase (« Chiffres clés ») mélangées | 31 règles `uppercase` |
| Tuile de chiffre | 3 : chiffre à droite du libellé (Budget réalisé) ; chiffre sous le libellé (Individuel) ; carte avec liste (Répartition) ; « Évolution par rapport à Janv. 2026 » répété dans 8 tuiles | Budget réalisé, Répartition, Individuel |
| Statut | « Actif » en texte vert, « Validé » coche verte, « Incomplet » badge jaune, « Manquant » triangle orange gras répété sur 40 cellules | Administration, Sites, Utilisateurs |
| Rayons | 0, 8 px, 10 px, `--radius`, `--radius-lg`, pastille : 6 valeurs | — |
| Fond | photo floutée sous toutes les pages (`Fond.tsx`) : bruit visuel derrière les tableaux, contraste variable selon la zone | toutes |
| Mobile | barre sur 2 lignes, tuiles en 2 colonnes serrées, libellés coupés | 390 px |
| Vides | panneau pointillé de 600 px vide (Utilisateurs), zone vide sous Répartition | Utilisateurs, Répartition |

Écrans : Connexion ; Budget réalisé ; Détail d'un indicateur ; Graphes ; Répartition des charges ; Individuel ; Rapport ; Administration (accueil) ; Données ; Renseigner des données ; Employés ; Sites ; Services ; Postes ; Rubriques ; Correspondance ; Utilisateurs.

## 4. Options

| Option | Pour | Contre |
|---|---|---|
| A. Harmonisation : un système de design unique (jetons inchangés, composants communs), appliqué écran par écran | Identité CFAO gardée ; risque faible ; livrable par tranches testables ; les utilisateurs retrouvent leurs écrans | Moins spectaculaire |
| B. Nouvel univers visuel (palette, polices, mise en page) | Rupture visible | Contraire à l'engagement de marque (PRODUCT.md) ; toutes les maquettes validées à refaire ; risque sur les chiffres |
| C. Corrections ponctuelles page par page sans système | Rapide au début | Les variantes reviennent à chaque tranche : c'est la cause du problème actuel |

**Choix : A.**

## 5. Système de design proposé (v2)

Jetons de `tokens.css` conservés (rouge, marine, DM Sans, échelles). Ajouts et règles :

1. **Fond** : uni (`--surface-sunken`) sur les pages de l'application ; la photo reste sur la page de connexion. *(point à valider, bascule dans la maquette)*
2. **Barre d'application** : blanche, une ligne ; onglet actif = texte marine gras + filet rouge de 3 px dessous (même indicateur que les onglets de page). Le rouge plein est réservé au bouton principal et aux alertes, comme le dit déjà DESIGN.md.
3. **En-tête de page unique** (composant `EntetePage` étendu) : bande blanche ; ligne 1 « ← Retour » + fil d'Ariane (niveau 2 seulement) ; ligne 2 titre (casse de phrase, `--fs-2xl`) + actions à droite (secondaires, puis une seule action principale) ; ligne 3 sous-titre ; puis filtres ou onglets dans la même bande.
4. **Casse** : titres, sections, boutons et en-têtes de colonnes en casse de phrase ; plus de MAJUSCULES sauf sigles (CA, MAD, CDI, FCFA).
5. **Tableau** (`table.dense`, un seul modèle) : en-tête marine plein, texte blanc 600 ; lignes de groupe gris clair ; total sur fond `--rapport-total` avec filet haut ; montants à droite en chiffres tabulaires ; action de ligne « Modifier » en fin de ligne, bouton secondaire compact.
6. **Tuile de chiffre** : libellé en haut, chiffre en grand dessous, variation sous le chiffre (flèche + signe + texte) ; la phrase « évolution par rapport à … » n'est écrite qu'une fois, au-dessus de la grille.
7. **Statut** : un seul composant `Badge` (texte + fond doux) ; même statut = même couleur partout : succès (Validé, Actif, Intégré), attention (Incomplet, En partie, À renseigner), neutre (En attente), erreur (Refusé, Inactif). « Manquant » dans une grille devient un texte attention sans icône répétée.
8. **Boutons** : principal rouge, secondaire contour marine, lien ; hauteur 36 px (cible ≥ 24 px) ; rayon 8 px ; désactivé à 40 % d'opacité avec curseur interdit.
9. **Angles** : droits partout ; 8 px seulement sur boutons, onglets et champs.
10. **États** : chargement (squelette), vide (une phrase + action), erreur (message + « Réessayer ») à la taille du contenu, jamais de grand cadre vide.
11. **Mobile (≤ 720 px)** : barre sur une ligne (logo, cloche, Menu) ; filtres repliés derrière un bouton « Filtres (n) » ; tuiles sur une colonne ; tableaux défilants avec première colonne figée.
12. **Focus** : anneau 2 px `--focus` décalé de 2 px ; `scroll-padding-top` égal à la hauteur de la barre collante.

## 6. Impacts

- Données, API, droits, masquage : aucun (présentation seulement, règle de P5b).
- Code : `styles/` (couleurs et tailles en dur remplacées par des jetons), `Layout`, `EntetePage`, `Tuile`, `Kit` (Badge, Bouton), `ListeAdmin`, JSX des 17 pages. Pas de nouvelle dépendance.
- Tests : textes en MAJUSCULES rendus par CSS seulement (les tests lisent le texte source, pas d'impact attendu) ; e2e qui ciblent la pastille d'onglet à vérifier.
- Performance : retrait du fond photo flouté (`backdrop-filter`) = rendu plus léger.

## 7. Risques

- Habitude des utilisateurs : faible, la structure des écrans ne bouge pas.
- Régression visuelle d'un écran oublié : captures « après » de tous les écrans comparées aux « avant ».

## 8. Plan de code (après validation de la maquette)

1. Socle : jetons complétés, couleurs et tailles en dur remplacées, fond uni, barre d'application, `EntetePage`, `Badge`, `Bouton`, `table.dense`, `Tuile`.
2. Écrans de lecture : Budget réalisé, Détail d'un indicateur, Répartition des charges, Graphes, Individuel, Rapport.
3. Administration : accueil, Renseigner des données, Données, Employés, Sites, Services, Postes, Rubriques, Correspondance, Utilisateurs.
4. Connexion et pages publiques (réinitialisation, désabonnement).
5. Vérification : axe 17 écrans, captures « après », Vitest, pytest, e2e ; mise à jour de DESIGN.md.

## 9. Point à trancher par l'utilisateur

- Fond uni sur les pages de l'application (recommandé) ou photo floutée conservée : bascule « Fond » en haut de la maquette.
