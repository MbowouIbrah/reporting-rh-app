# Étude : refonte de l'interface en repartant de la maquette (40, 14/12)

Référence de dessin : `docs/maquettes/refonte-interface/index.html` (« la maquette »). Normes, système de design v2 et composants validés : `docs/etude-refonte-interface.md` §2, §5, §5 bis, §11-14, §17. Cette étude ne les répète pas : elle dit **comment** passer de la maquette au code sans retomber dans les conflits de 39-h à 39-k.

## 1. Besoin et critères d'acceptation

Reproduire à l'identique, écran par écran, la maquette validée : polices, tailles, graisses, interlignes, espacements, couleurs, bordures, ombres, animations, transitions et comportements (navigation, chargement, défilement). Ordre : socle commun, Graphes, Budget réalisé (avec le détail d'un indicateur).

Critères vérifiables, pour chaque écran livré :
1. **Styles mesurés** : le script de mesure (§6) ne relève aucun écart sur les paires d'éléments de l'écran (polices et couleurs exactes ; tailles, marges et espacements à 0,5 px près), à 1440 px (largeurs intermédiaires du §5.11 de l'étude de refonte : contrôle visuel).
2. **Comportements** : chaque comportement listé dans la table de l'écran (§5) est joué dans l'appli et dans la maquette, avec le même résultat (états, durées, courbes).
3. **Données réelles** : les valeurs viennent de l'API existante (filtre de périmètre côté serveur, inchangé) ; les données fictives de la maquette ne sont pas un critère.
4. **Aucune régression** sur les écrans pas encore refaits (Répartition, Individuel, Administration) : même rendu qu'avant (capture comparée).
5. Typage, tests et recette ciblée verts ; validation de l'utilisateur sur l'écran (lien + parcours de test).

## 2. Ce qui a fait échouer 39-h à 39-k

- La maquette n'est stylée que par `tokens.css` et sa propre feuille, entièrement rangée sous `.app`. L'appli charge en plus `base.css` (2 680 lignes) : remise à zéro globale (`* { margin: 0 }`), règles sur `h1`, `button`, `table`… et surtout **les mêmes noms de classes** (`table.dense`, `.entete`, `.btn`, `.kpi`…) avec d'autres valeurs.
- Chaque écran refait héritait donc de règles qu'il ne voulait pas ; on les écrasait une par une (140 règles d'écrasement), et chaque écrasement cassait un autre écran.
- Conclusion : il ne suffit pas d'ajouter la feuille de la maquette ; il faut que **les écrans refaits ne voient plus du tout `base.css`**, et que les écrans pas encore refaits continuent de la voir.

## 3. Existant

| Domaine | Gardé tel quel | Remplacé |
|---|---|---|
| Serveur | Tout (API, KPI, droits, filtre de périmètre) ; identique à 39-k | — |
| Données côté client | `api/*`, `hooks/*` (`useFiltres`, `useAttente`, `useMontageDiffere`…), `lib/*` (format, période, groupes de graphes) | — |
| Connexion, routes | `auth/*`, `App.tsx` (mêmes chemins), `PageConnexion` | — |
| Coque | — | `Layout.tsx` (barre), `MenuProfil`, `Cloche`, `Fond` |
| Écrans | Répartition, Individuel, Administration (jusqu'à leur tour) | `Graphes.tsx`, `Resume.tsx`, `DetailKpi.tsx` |
| Graphes | `banc/graphesMaquette.tsx` + `banc/cartesBanc.tsx` (ceux-là même que la maquette charge, compilés en `rc/graphes.js`) | Rendus recharts propres à `Graphes.tsx` |

## 4. Isoler les écrans refaits de `base.css`

| Option | Pour | Contre |
|---|---|---|
| A. Écraser au cas par cas (méthode 39-h à 39-k) | Rien à préparer | Conflits sans fin : c'est ce qui a échoué |
| B. `base.css` dans une couche (`@layer ancien`) | Une ligne ; le nouveau gagne toujours en cas de conflit | Les propriétés que la maquette ne fixe pas fuient quand même (marges, interlignes, `h1`) : rendu différent de la maquette |
| C. Préfixer toutes les classes neuves (`v2-…`) | Aucun conflit de nom | Feuille et balisage de la maquette réécrits à la main : source d'écarts, contraire à « copié de la maquette » |
| D. Shadow DOM par écran | Isolation totale | Casse les portails, les tests (Testing Library), le focus et l'export PDF |
| **E. `base.css` bornée par `@scope (:root) to (.v2)`** | Les sous-arbres `.v2` ne reçoivent **aucune** règle de `base.css` ; les écrans pas encore refaits sont inchangés (la portée n'ajoute aucune spécificité) ; feuille de la maquette copiée telle quelle | `@keyframes` et `@import` à sortir du bloc ; navigateurs récents seulement (Chrome/Edge 118+, Safari 17.4+, Firefox 146+) |

**Choix : E.** C'est la seule option où un écran refait est stylé exactement comme la maquette (tokens + feuille de la maquette) sans toucher aux autres. Le parc visé (Edge et Chrome à jour en entreprise) la prend en charge.

Mise en œuvre :
1. `styles/base.css` : `@import './tokens.css'` et les 11 `@keyframes` restent dehors ; tout le reste entre dans `@scope (:root) to (.v2) { … }`.
2. Remise à zéro de la maquette : celle du navigateur (comme dans la maquette), plus les règles de `.app` (police, fond, focus) portées sur `.v2`.
3. Portée du marqueur `.v2` : la barre d'application, et la racine de chaque écran refait. La coque (`Layout`) ne le porte pas : un écran pas encore refait, affiché sous la nouvelle barre, reste dans la portée de `base.css`.
4. Portails (menus déroulants rendus hors de l'écran) : le conteneur du portail porte `.v2` quand il sert un écran refait.
5. **Épreuve avant tout portage** (étape 3a) : capture des 17 écrans avant / après le seul changement de `base.css` : 0 pixel de différence attendu.

## 5. Découpage et table de correspondance maquette → code

Règles : un composant React neuf par bloc de la maquette, dans `frontend/src/v2/` ; une feuille par écran (`v2/<ecran>.css`) copiée de la maquette, sélecteurs inchangés, préfixés par la racine de l'écran ; le socle a sa feuille `v2/socle.css`. L'ancien composant et ses règles sont supprimés quand l'écran est remplacé. Les numéros de ligne renvoient à la maquette.

### 5.1 Socle (`v2/socle.css`, marqueur `.v2`)

| Maquette (JS) | Maquette (CSS) | Composant | Données / logique reprises |
|---|---|---|---|
| `.app` (l.49-53) | l.49-53 | règles de `.v2` + `body` | `--barre-h`, fond `--surface-sunken`, `scroll-padding-top` ; la page défile (fenêtre), pas un cadre |
| `barre()` l.1261 | l.55-109 | `BarreApp` (marque, onglets, Aide, cloche, compte, Menu, tiroir) | `NAV` filtré par droits (`accesAdmin`, `usePeut`), compteur d'imports (`useAlerteImport`), notifications (`Cloche`), menu compte (`MenuProfil`), `prechargerGraphes` |
| `entete()` l.1296, `titreSousPage` l.1818 | l.110-130 | `EnteteEcran` (titre, actions, sous-titre, bas ; puce « ‹ Parent ») | `TitreRapport` (export PDF) |
| boutons | l.131-142 | `Bouton` v2 (principal, secondaire, lien, compact) | — |
| `filtres()`/`filtresHtml()` l.1305-1340, `apercuFiltres()` l.2923 | l.143-203 | `FiltresV2` (ligne Période ↔ Comparer, grille équilibrée, bande Périmètre, repli au survol, bouton « Filtres (n) ») | `useFiltres`, `ChoixPeriode`, `MultiChoix` (contenu des menus : la maquette ne les dessine pas, on garde ceux de l'appli dans la coque v2) |
| onglets de page | l.204-210 | `Onglets` | — |
| `.contexte` | l.211-223 | `LigneContexte` | libellés de `lib/periode` |
| `contexteLecture()` l.1821, `equiperContexte()` l.2932 | l.374-400 | `BandeauContexte` | — |
| `equiperDefilement()` l.2867, `ELAST`/`elastique()` l.2835-2860 | l.281-349 | `ZoneDefilante` + module `butee.ts` (page = fenêtre) | `useLignesFigees` |
| `table.dense` | l.278-280 | classe `table.dense` de `v2/socle.css` | — |
| `badge` | l.350-358 | `Badge` | — |
| `etatVide()`, `contenu()` l.1351-1385 | l.656-668 | `EtatV2` (vide, erreur + Réessayer) | `etatErreur` |
| `D()`, `etatCharge()`, `progressif()` l.1386-1400 | l.817-861 | `useChargement` + `Attente` (pavés fixes, barre fine, cascade `.arrive`) | `useAttente` (seuils 300 ms / 1 s / 10 s) |
| `doux()`, `naviguer()`, `allerEcran()` l.2803-2830 | l.401-445 | `naviguerAvecTransition` (View Transitions, `.vt-*`) | `react-router` `navigate` |
| `menuAide()` | l.1059+ | `MenuAide` : bouton et menu dans la barre dès le socle ; la visite guidée est une étape à part (plan, étape 8) | — |

### 5.2 Graphes (`v2/graphes.css`, racine `.ecran-graphes`)

| Maquette | CSS | Composant | Repris |
|---|---|---|---|
| `E.graphes` l.2716 | l.491-529, 582-638 | `EcranGraphes` | `getAnnuel`, `exporterGraphes`, `useFiltres`, `useSalaries`, `lib/groupesGraphes`, `useNomsGroupes`, `usePreference`, `PersonnaliserGroupes` (contenu) |
| `bande()` l.1831 | l.372, 491 | `Bande` (groupes, collante sous la barre, `?groupe=`) | — |
| `carteGraphe()` l.2686, `FORMES_G` l.2681, `seriesG` l.2655, `titreSousG` l.2673 | l.505-529 | `CarteGraphe` autour de `banc/cartesBanc.tsx` (sans copie) | séries annuelles du serveur, objectif par mois, `remuneration_hors_ms` |
| volet « Voir les données » | l.582-638 | `VoletDonnees` (`table.dense`, un seul ouvert, Échap) | — |
| `grapheMois()` l.1594-1740 | l.446-490 | `GrapheMois` (SVG maison ; comparaison A/B et détail) | — |

### 5.3 Budget réalisé et détail (`v2/budget.css`, racines `.ecran-budget`, `.ecran-detail`)

| Maquette | CSS | Composant | Repris |
|---|---|---|---|
| `E.budget` l.1510, `cartesBudget()` l.1460, `grilleKpi()` l.1477, `carteKpi()` l.1496 | l.224-277 | `EcranBudget`, `CarteKpi`, `GrilleKpi` | hooks de `Resume.tsx` (requêtes, calcul côté serveur) |
| `suivi()`, `cadreMois()`, `per()` l.1417-1459 | l.278 | `SuiviMensuel` | logique de `TableauxMensuel` (cadre de 12 mois, mois masqués, totaux) |
| `E.detail` l.1839, `fiche()` l.1540, `resume()` l.1753, `repartitions()` l.1771 | l.370-490, 639-644 | `EcranDetail`, `BandeKpi`, `ResumeKpi`, `Repartition` | requêtes de `DetailKpi.tsx` |

Avant chaque écran, la table ci-dessus est détaillée règle par règle (sélecteur maquette → sélecteur appli) dans une annexe de cette étude ; c'est la liste des paires que mesure le script.

## 6. Méthode de mesure

- Script `tools/mesure/comparer.mjs` (Playwright, Edge) : ouvre la maquette en « Aperçu réel » (servie depuis la racine du dépôt, car elle charge `../../../frontend/…`) et l'appli (port 5190, compte DRH), à 1440 × 900, dans le même état (écran, onglet, survol, focus, menu ouvert).
- Pour chaque paire du fichier `tools/mesure/paires-<ecran>.json` (`{ "maquette": sélecteur, "appli": sélecteur, "etat": … }`), compare les styles calculés : `font-family`, `font-size`, `font-weight`, `line-height`, `letter-spacing`, `color`, `background-color`, `border-*`, `border-radius`, `box-shadow`, `padding-*`, `margin-*`, `gap`, `width`/`height` (éléments à taille fixe), `transition-*`, `animation-*`.
- Tolérances : 0 sur polices, couleurs, durées et courbes ; 0,5 px sur les longueurs. Sortie : un tableau des écarts seulement.
- Comportements : courtes séquences jouées des deux côtés (survol des filtres, repli à 2,5 s, chargement lent simulé, transition carte → détail), captures recadrées côte à côte.

## 7. Impacts

- Données, migrations, droits, sécurité : aucun (serveur inchangé).
- Performance : `@scope` n'a pas de coût mesurable ; les feuilles v2 ne sont chargées que par les écrans refaits (import dans le composant d'écran).
- Tests : tests des composants remplacés réécrits sur les nouveaux ; recette Playwright adaptée écran par écran (sélecteurs).
- Export PDF (`/rapport`) : il réutilise les rendus des écrans ; à vérifier à chaque écran refait.

## 8. Risques

| Risque | Parade |
|---|---|
| `@scope` mal pris en charge par un poste client | Vérifier la version d'Edge du parc avant le déploiement ; à défaut, option B en repli (la feuille v2 reste valable) |
| Un écran pas encore refait change de rendu | Épreuve 3a (captures avant / après, 0 pixel) et contrôle visuel à chaque étape |
| Écart de comportement entre la maquette (cadre défilant `.app`) et l'appli (fenêtre) | `butee.ts` écrit pour la fenêtre ; mesure des comportements §6 |
| Contenu des menus de filtres absent de la maquette | Menus actuels gardés, posés dans la coque v2 et stylés selon §5 de l'étude de refonte |

## 9. Décisions prises par défaut

1. Isolation par `@scope` (option E), épreuve d'abord.
2. Code neuf dans `frontend/src/v2/`, une feuille par écran, copiée de la maquette.
3. Bouton et menu Aide présents dès le socle ; la visite guidée arrive en étape à part, après Budget réalisé.
4. Mobile (390 px) hors plan, comme le dit la passation : traité après Budget réalisé.
