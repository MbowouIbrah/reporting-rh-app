/* Contenu du guide (docs/etude-guide-utilisateur.md §10 ; maquette refonte-interface, CH_BUDGET, CH_GRAPHES l.3149-3169).
   Une page = un chapitre ; seules les pages déjà refondues ont le leur (les autres l'auront avec leur écran).
   Les exemples de la maquette citaient ses chiffres fictifs : ici, ils restent vrais quelles que soient les données. */

export type Profil = 'admin' | 'lecteur'

/** Texte d'une bulle : fixe, ou selon le mode mobile. */
type Texte = string | ((mobile: boolean) => string)

export interface Etape {
  /** Écran de l'étape (clé de ECRANS) et chapitre ; posés par `chapitre()`. */
  ecran: CleEcran
  chap: string
  scenario: string
  /** Sélecteur de l'élément mis en avant ; `mobile` : celui à viser en mobile (sinon `cible`). */
  cible: string
  mobile?: string
  titre: string
  texte: Texte
  exemple?: string
  puces?: string[]
  /** Étape propre au bureau (survol) : retirée en mobile. */
  bureau?: boolean
  /** Filtres cachés montrés comme au survol, sur la barre visée. */
  ouvrir?: boolean
}

export type CleEcran = 'budget' | 'graphes'

/** Écrans de la visite : chemin d'arrivée et chemins reconnus (mêmes motifs que les onglets de la barre). */
export const ECRANS: Record<CleEcran, { chemin: string; actif: RegExp }> = {
  budget: { chemin: '/resume', actif: /^\/(resume|budget-realise)\/?$/ },
  graphes: { chemin: '/graphes', actif: /^\/graphes\/?$/ },
}

type Chapitre = { chap: string; ecran: CleEcran; scenario: string; etapes: Omit<Etape, 'ecran' | 'chap' | 'scenario'>[] }

const CH_BUDGET: Chapitre = {
  chap: 'Budget réalisé',
  ecran: 'budget',
  scenario: 'vous voulez savoir comment le dernier mois s’est passé par rapport au précédent.',
  etapes: [
    {
      cible: '.fz-tete', mobile: '[data-filtres]', titre: 'Choisissez la période',
      texte: (m) => (m
        ? 'Touchez <b>Filtres</b> : choisissez le mois à analyser, celui auquel le comparer et, si besoin, un site, un service ou une catégorie de personnel.'
        : 'Indiquez le mois à analyser, puis celui auquel le comparer.'),
    },
    {
      bureau: true, ouvrir: true, cible: '#fz-grille', titre: 'Affinez si besoin',
      texte: 'Cliquez sur <b>Afficher les filtres</b> : les autres apparaissent sous la barre ; la ligne <b>Périmètre</b> résume toujours ce qui est filtré. Ciblez un site, un service ou une catégorie de personnel.',
      puces: ['Chaque choix s’applique à <b>toute la page</b>.'],
    },
    {
      cible: '.tuiles.kpis', titre: 'Repérez ce qui bouge', exemple: 'si la masse salariale a augmenté, cliquez sur sa carte pour voir d’où vient la hausse.',
      texte: 'Chaque carte montre le chiffre de la période et, le plus souvent, son évolution depuis la période comparée. Pour comprendre un chiffre, <b>cliquez sur sa carte</b>.',
    },
    {
      cible: 'main .defile', titre: 'Vérifiez mois par mois', exemple: 'vous retrouvez la masse salariale de chaque mois, et son évolution en bas de colonne.',
      texte: 'Le tableau donne chaque indicateur mois après mois. En bas, le <b>total</b> de la période et son <b>évolution</b> par rapport à la période comparée.',
    },
  ],
}

const CH_GRAPHES: Chapitre = {
  chap: 'Graphes',
  ecran: 'graphes',
  scenario: 'vous préparez le comité de direction et devez montrer la masse salariale de l’année.',
  etapes: [
    {
      cible: '.fz-tete', mobile: '[data-filtres]', titre: 'Vérifiez la période',
      texte: 'Mêmes filtres que sur Budget réalisé, toujours actifs. Ce qui change : la période est l’année, mois par mois, comparée à l’année précédente.',
    },
    {
      cible: '.bande', titre: 'Choisissez un thème', exemple: 'la masse salariale est dans le groupe « Effectif et masse salariale ».',
      texte: 'Les graphes sont rangés par groupe. Avec <b>Personnaliser</b>, vous composez vos propres groupes.',
    },
    {
      cible: '.gm.panneau', titre: 'Lisez l’année',
      texte: 'En haut, le dernier mois et son écart sur un an ; en dessous, l’année à côté de la précédente et le trait de l’objectif. <b>Survolez</b> un mois pour ses chiffres.',
      puces: ['<b>Voir les données</b> affiche les mêmes chiffres en tableau.'],
    },
    {
      cible: '[data-exporter]', titre: 'Exportez vos graphes', exemple: 'vous cochez la masse salariale et l’effectif, puis les exportez ensemble.',
      texte: 'Cliquez sur <b>Exporter</b>, cochez les graphes voulus, puis exportez-les en une seule fois.',
    },
  ],
}

const chapitre = (c: Chapitre): Etape[] => c.etapes.map((e) => ({ ecran: c.ecran, chap: c.chap, scenario: c.scenario, ...e }))
const VISITE: Etape[] = [CH_BUDGET, CH_GRAPHES].flatMap(chapitre)

/** Version du contenu : la changer repropose la visite (point rouge sur Aide). */
export const GUIDE_V = 1

/** Étapes de la visite ; l'étape propre au bureau est retirée d'avance en mobile. Les pages refondues
 *  sont ouvertes à tous les profils : le profil ne change que l'accueil et l'aide. */
export const etapesVisite = (mobile: boolean): Etape[] => VISITE.filter((e) => !(mobile && e.bureau))

export const ACCUEIL: Record<Profil, string> = {
  admin: 'Vous préparez les données de chaque mois et lisez les rapports.',
  lecteur: 'Vous lisez les rapports de votre périmètre.',
}

/** Phrase « Sur cet écran » du menu Aide (maquette ECRAN_AIDE), pour les écrans refondus. */
export const ECRAN_AIDE: { actif: RegExp; texte: string }[] = [
  { actif: /^\/(resume|budget-realise)\/?$/, texte: 'Les indicateurs de la période choisie et leur évolution, puis le suivi mois par mois.' },
  { actif: /^\/(resume|budget-realise)\/[^/]+\/?$/, texte: 'Un indicateur en détail : résumé, graphe mensuel et répartitions.' },
  { actif: /^\/graphes\/?$/, texte: 'Les graphes mensuels de l’année, par groupe ; plusieurs peuvent s’exporter ensemble.' },
]
export const aideEcran = (chemin: string) => ECRAN_AIDE.find((x) => x.actif.test(chemin))?.texte

export const texte = (t: Texte, mobile: boolean) => (typeof t === 'function' ? t(mobile) : t)
export const dureeVisite = (n: number) => {
  const m = Math.max(1, Math.round(n / 5))
  return m === 1 ? 'une minute' : `${m} minutes`
}
export const chapitres = (l: Etape[]) => [...new Set(l.map((e) => e.chap))]
export const enListe = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}` : l.join(''))

export interface EtatGuide {
  etat: 'fait' | 'reporte'
  date?: string
  v: number
}
/** Valeur venue du serveur ou du navigateur : forme vérifiée, sinon rien. */
export const lireEtatGuide = (v: unknown): EtatGuide | null => {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if ((o.etat !== 'fait' && o.etat !== 'reporte') || typeof o.v !== 'number') return null
  return { etat: o.etat, v: o.v, ...(typeof o.date === 'string' && { date: o.date }) }
}
export const visiteFaite = (g: EtatGuide | null) => g?.etat === 'fait' && g.v === GUIDE_V
