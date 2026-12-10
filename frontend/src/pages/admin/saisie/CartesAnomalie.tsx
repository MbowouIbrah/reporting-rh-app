import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useQueries } from '@tanstack/react-query'
import { lireLigne, type AnomalieLot, type LigneLot } from '../../../api/saisie'
import { Bouton } from '../../../components/Kit'
import { TeteGroupe } from './ControleGroupes'
import {
  ACTIVITES_POSTE, cellule, cle, decisions, enumerer, ignorable, LigneFichier, PAR_VALEUR, TYPES_SITE,
  type Decision, type Edition, type Entree, type Plan,
} from './PointsAttention'

/** Nature du problème, en tête de carte. */
const TITRES: Record<string, string> = {
  VALEUR_MANQUANTE: 'Valeur manquante', DOUBLON: 'Salarié sur plusieurs lignes', LIGNE_TOTAL: 'Ligne de total à exclure',
  SEPARATEUR_AMBIGU: 'Format de montant ambigu', NON_NUMERIQUE: 'Montant illisible', MONTANT_HORS_BORNES: 'Montant hors limites',
  ABSENCES_HORS_BORNES: 'Absences hors limites', ANNEE_INVALIDE: 'Année invalide', MATRICULE_ESPACE: 'Matricule avec espaces',
  TEXTE_TROP_LONG: 'Texte trop long', CORRECTION_REFUSEE: 'Correction refusée', SANS_MATRICULE: 'Matricule manquant',
  NOM_PROCHE: 'Nom différent du registre', NOM_INCOHERENT: 'Noms différents selon les lignes',
  NOM_SIMILAIRE: 'Nom proche d’un autre salarié', MATRICULE_DOUTEUX: 'Matricule non reconnu', MATRICULE_NUMERIQUE: 'Matricule à vérifier',
  MUTATION: 'Changement d’affectation', REFERENTIEL_INCONNU: 'Valeur absente de la liste', POSTE_NOUVEAU: 'Nouvel emploi',
  POSTE_SANS_ACTIVITE: 'Emploi sans activité', MONTANT_X10: 'Montant inhabituel', MONTANT_DIV10: 'Montant inhabituel',
  MONTANT_MILLIERS: 'Montant en milliers ?', MONTANT_NEGATIF: 'Montant négatif', BRUT_REEL_ECART: 'Brut Réel différent de la somme',
  LIGNE_SANS_MONTANT: 'Ligne sans montant', SANS_MONTANT: 'Cellule lue comme vide', PERIODE_ISOLEE: 'Mois différent du reste du fichier',
  ENTREE: 'Nouveau salarié', ABSENT: 'Salarié absent du fichier', OUBLI_SIGNALE: 'Salarié oublié : fichier incomplet',
}
/** Colonnes au féminin, pour « … non renseigné(e) ». */
const FEMININ = ['Activité']
const SANS_COLONNE = ['LIGNE_TOTAL', 'DOUBLON', 'LIGNE_SANS_MONTANT', 'MATRICULE_DOUTEUX', 'NOM_SIMILAIRE', 'NOM_PROCHE', 'NOM_INCOHERENT',
  'ENTREE', 'ABSENT', 'OUBLI_SIGNALE']

/** Codes qui se décident ligne par ligne : une seule carte pour toutes les lignes d'une même colonne. */
const PAR_LIGNE = ['VALEUR_MANQUANTE', 'MUTATION', 'MONTANT_X10', 'MONTANT_DIV10', 'MONTANT_MILLIERS', 'BRUT_REEL_ECART',
  'LIGNE_SANS_MONTANT', 'SANS_MONTANT', 'PERIODE_ISOLEE', 'MONTANT_NEGATIF', 'NON_NUMERIQUE', 'MONTANT_HORS_BORNES', 'SANS_MATRICULE', 'ENTREE']

/** Libellé commun d'une solution quand il change d'une ligne à l'autre. */
const GENERIQUES: Record<string, string> = {
  reprendre: 'Reprendre la valeur du mois précédent', corriger: 'Remplacer par la valeur proposée', positif: 'Remplacer par le montant positif',
  'MUTATION:confirmer': 'Confirmer la mutation à partir du mois de chaque ligne',
}

interface Carte { id: string; points: AnomalieLot[]; multi: boolean }

/** Valeur de la liste des départements qui ouvre le champ « Nom du nouveau département ». */
const NOUVEAU_DEP = '__nouveau__'

/** Nom comparable : sans accents, espaces réduits, minuscules (comme le serveur). */
const comparable = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** Distance d'édition entre deux noms comparables. */
function distance(a: string, b: string) {
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cour = [i]
    for (let j = 1; j <= b.length; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prec = cour
  }
  return prec[b.length]
}

/** Nouveau département saisi : département existant de même nom ou d'ancien nom, sinon le plus proche (faute de frappe probable). */
export function departementVoisin(nom: string, deps: string[], anciens: Record<string, string> = {}): { meme?: string; proche?: string } {
  const n = comparable(nom)
  if (!n) return {}
  const meme = deps.find((d) => comparable(d) === n) ?? Object.entries(anciens).find(([a]) => comparable(a) === n)?.[1]
  if (meme) return { meme }
  const proche = deps.find((d) => {
    const c = comparable(d)
    return c.includes(n) || n.includes(c) || distance(c, n) <= Math.max(1, Math.floor(Math.max(c.length, n.length) / 5))
  })
  return proche ? { proche } : {}
}

export function titreCarte(a: AnomalieLot) {
  const t = TITRES[a.code] ?? 'Point à vérifier'
  if (a.code === 'REFERENTIEL_INCONNU' && a.colonne) return `${a.colonne} « ${a.valeur ?? ''} » absent de la liste`
  if (['POSTE_NOUVEAU', 'POSTE_SANS_ACTIVITE'].includes(a.code)) return `${t} : « ${a.valeur ?? ''} »`
  if (a.code === 'VALEUR_MANQUANTE' && a.colonne) return `${a.colonne} non renseigné${FEMININ.includes(a.colonne) ? 'e' : ''}`
  return a.colonne && !SANS_COLONNE.includes(a.code) ? `${t} : ${a.colonne}` : t
}

/** Points du groupe rangés en cartes, dans l'ordre du fichier. */
export function regrouper(points: AnomalieLot[]): Carte[] {
  const cartes = new Map<string, Carte>()
  points.forEach((a, i) => {
    const multi = PAR_LIGNE.includes(a.code) && a.ligne != null
    const id = multi ? `${a.code}|${a.colonne}|${a.gravite}` : `${cle(a)}#${i}`
    const c = cartes.get(id)
    if (c) c.points.push(a)
    else cartes.set(id, { id, points: [a], multi })
  })
  return [...cartes.values()].map((c) => ({ ...c, multi: c.multi && c.points.length > 1 }))
}

/** Le plan contient une décision pour ce point (solution, cellule saisie, cellule laissée vide, ligne retirée). */
export function planifie(a: AnomalieLot, p: Plan) {
  if (p.choix[cle(a)] || p.ignores.includes(cellule(a))) return true
  if (a.ligne == null) return false
  if (a.colonne && p.modifs[a.ligne] && a.colonne in p.modifs[a.ligne]) return true
  return Object.values(p.choix).some((c) => c.decision.retirer?.includes(a.ligne!))
}

/** Décision du plan, en clair, pour un point traité hors des cartes (saisie dans l'extrait, ligne retirée par une autre carte). */
function resume(a: AnomalieLot, p: Plan) {
  const c = p.choix[cle(a)]
  if (c) return c.decision.libelle
  if (p.ignores.includes(cellule(a))) return 'Laisser vide'
  if (a.ligne != null && a.colonne && p.modifs[a.ligne] && a.colonne in p.modifs[a.ligne]) return `Saisi : ${p.modifs[a.ligne][a.colonne] ?? 'vide'}`
  return 'Ligne retirée de l’import'
}

/** Ligne(s) d'un ensemble de points : « — ligne 4 », « — lignes 4, 6 et 9 ». */
export function lignesTxt(pts: AnomalieLot[]) {
  const n = [...new Set(pts.map((a) => a.ligne).filter((x): x is number => x != null))]
  return n.length ? ` — ligne${n.length > 1 ? 's' : ''} ${enumerer(n)}` : ''
}

/**
 * Retire du plan tout ce qui touche ces points : leur solution, leur cellule saisie ou laissée vide,
 * la solution d'une autre carte qui retire leur ligne, et les compléments (type, activité, rattachement) devenus orphelins.
 */
export function oublier(points: AnomalieLot[], p: Plan): Plan {
  const cles = new Set(points.map(cle))
  const retirees = new Set(points.filter((a) => a.ligne != null && !p.choix[cle(a)]).map((a) => a.ligne!))
  const choix = Object.fromEntries(Object.entries(p.choix)
    .filter(([k, c]) => !cles.has(k) && !c.decision.retirer?.some((n) => retirees.has(n))))
  const modifs = { ...p.modifs }
  for (const a of points) {
    if (a.ligne != null && a.colonne && modifs[a.ligne]) {
      const l = { ...modifs[a.ligne] }
      delete l[a.colonne]
      if (Object.keys(l).length) modifs[a.ligne] = l
      else delete modifs[a.ligne]
    }
  }
  const cells = new Set(points.map(cellule))
  const journal = p.journal.map((e) => ({ ...e, points: e.points.filter((a) => !cles.has(cle(a))) })).filter((e) => e.points.length > 0)
  return elaguer({ ...p, choix, modifs, ignores: p.ignores.filter((x) => !cells.has(x)), journal })
}

/** Garde les compléments (type de site, activité, département, rattachement) des seules valeurs encore choisies. */
export function elaguer(p: Plan): Plan {
  const sert = (f: (d: Decision) => string | undefined) => new Set(Object.values(p.choix).map((c) => f(c.decision)).filter(Boolean))
  const sites = sert((d) => (d.ajout?.dimension === 'site' ? d.ajout.valeur : undefined))
  const postes = sert((d) => (d.ajout?.dimension === 'poste' ? d.ajout.valeur : undefined))
  const services = sert((d) => (d.ajout?.dimension === 'service' ? d.ajout.valeur : undefined))
  const rattaches = sert((d) => (d.rattacher ? `${d.rattacher.dimension}|${d.rattacher.valeur}` : undefined))
  const garder = (r: Record<string, string>, s: Set<string | undefined>) => Object.fromEntries(Object.entries(r).filter(([k]) => s.has(k)))
  return {
    ...p,
    typeSite: garder(p.typeSite, sites), activitePoste: garder(p.activitePoste, postes),
    departementService: garder(p.departementService, services), rattache: garder(p.rattache, rattaches),
  }
}

/** Numéro des entrées du journal, unique pour la session. */
let numero = 0

/** Solution de chaque point posée dans le plan. */
function poser(cibles: Paire[], p: Plan): Plan {
  const choix = { ...p.choix }
  for (const [a, d] of cibles) {
    const index = decisions(a)?.choix.findIndex((x) => x.libelle === d.libelle && x.sorte === d.sorte) ?? -1
    choix[cle(a)] = { index, decision: d, ligne: a.ligne! }
  }
  return { ...p, choix }
}

type Paire = readonly [AnomalieLot, Decision]

/** Solution proposée par la carte. */
interface Option {
  id: string
  libelle: string
  propose: boolean
  /** Solution de chaque point (absente : pas de solution de cette nature pour la ligne). */
  pour: (a: AnomalieLot) => Decision | undefined
  /** Lignes où la solution est recommandée (une mutation n'est recommandée que si l'emploi change aussi). */
  conseil?: (a: AnomalieLot) => boolean
  /** Solutions ajoutées par la carte. */
  extra?: 'saisie' | 'vide' | 'retirer'
}

/** Solution recommandée pour cette ligne : recommandée par le point lui-même (solutions de la carte : partout où elles s'appliquent). */
const conseille = (o: Option, a: AnomalieLot) => (o.conseil ? o.conseil(a) : Boolean(o.pour(a)))

const RETIRER = (a: AnomalieLot): Decision => ({ libelle: 'Retirer la ligne de l’import', sorte: 'retirer', retirer: [a.ligne!] })

/**
 * Ordre de sûreté quand aucune solution n'est recommandée : garder le fichier tel quel d'abord, puis corriger.
 * Jamais présélectionnées : « Saisir » et « Rattacher » (valeur que seul l'utilisateur connaît), une lecture
 * que le serveur juge incertaine (« corriger » non recommandé : montant ambigu, matricule douteux) et le
 * retrait d'une ligne (perte de données). Absent douteux : « oubli » (bloque) avant la sortie.
 */
const SURETE = ['oubli', 'confirmer', 'entree', 'vide', 'enregistre', '#0', 'employe', 'reprendre', 'proche', 'creer',
  'nom', 'positif', 'garder', 'sortie']

/**
 * Solution présélectionnée : la recommandée, sinon la première de la carte dans l'ordre `SURETE` (aucune si la
 * carte n'offre que des solutions jamais présélectionnées). « reprendre » et « proche » y figurent : candidat
 * unique tiré du registre, l'administrateur le voit présélectionné et choisit toujours (présélection n'est pas
 * recommandation).
 * `celluleVide` : « Laisser vide » n'est sûr que si la cellule l'est déjà (sinon la valeur du fichier serait perdue).
 */
export function optionSure<O extends Pick<Option, 'id' | 'propose'>>(opts: O[], celluleVide = true): O | undefined {
  const reco = opts.find((o) => o.propose)
  if (reco) return reco
  const rang = (o: O) => (o.id === 'vide' && !celluleVide ? -1 : SURETE.indexOf(o.id.startsWith('#') ? o.id : o.id.split('#')[0]))
  return opts.filter((o) => rang(o) >= 0).sort((a, b) => rang(a) - rang(b))[0]
}

/**
 * Complément le plus sûr d'une solution « Créer » : activité majoritaire du département (§9.4, §15),
 * département que le fichier donne au service s'il est dans la liste (§16), sinon « Nouveau département »
 * pré-rempli avec ce nom (§10.3) ; site : agence, le type le plus courant.
 */
export function complementSur(o: Pick<Option, 'id' | 'pour'>, a0: AnomalieLot): { complement: string; nomDep: string } {
  const dim = o.id === 'creer' ? o.pour(a0)?.ajout?.dimension : undefined
  const prop = a0.proposition
  if (dim === 'poste') {
    const act = prop?.activite
    return { complement: act ? ACTIVITES_POSTE.find((v) => v.toLowerCase() === act.valeur.toLowerCase()) ?? '' : '', nomDep: '' }
  }
  if (dim === 'site') return { complement: 'agence', nomDep: '' }
  if (dim === 'service') {
    const dep = prop?.departement && prop.departements?.includes(prop.departement) ? prop.departement : ''
    const nouveau = prop?.departement_nouveau ?? ''
    return dep ? { complement: dep, nomDep: '' } : nouveau ? { complement: NOUVEAU_DEP, nomDep: nouveau } : { complement: '', nomDep: '' }
  }
  return { complement: '', nomDep: '' }
}

function options(points: AnomalieLot[], multi: boolean, saisissable: boolean): Option[] {
  const sortes: { sorte: string; propose: boolean; libelles: Set<string> }[] = []
  const toutes = points.map((a) => decisions(a)?.choix ?? [])
  toutes.forEach((ds) => ds.forEach((d, i) => {
    const sorte = d.sorte ?? `#${i}`
    const s = sortes.find((x) => x.sorte === sorte)
    if (s) { s.libelles.add(d.libelle); s.propose ||= Boolean(d.propose) }
    else sortes.push({ sorte, propose: Boolean(d.propose), libelles: new Set([d.libelle]) })
  }))
  sortes.sort((a, b) => Number(b.propose) - Number(a.propose))
  const liste: Option[] = sortes.map(({ sorte, propose, libelles }) => ({
    id: sorte, propose,
    libelle: libelles.size === 1 ? [...libelles][0]
      : GENERIQUES[`${points[0].code}:${sorte.split('#')[0]}`] ?? GENERIQUES[sorte.split('#')[0]] ?? [...libelles][0],
    pour: (a) => decisions(a)?.choix.find((d, i) => (d.sorte ?? `#${i}`) === sorte),
    conseil: (a) => Boolean(decisions(a)?.choix.find((d, i) => (d.sorte ?? `#${i}`) === sorte)?.propose),
  }))
  const a0 = points[0]
  const aucune = (s: string) => !sortes.some((x) => x.sorte === s)
  if (!multi && saisissable) {
    const libelle = a0.colonne === 'MATRICULE' ? 'Saisir un autre matricule :' : 'Saisir une autre valeur :'
    liste.push({ id: 'saisie', libelle, propose: false, pour: () => undefined, extra: 'saisie' })
  }
  if (points.every(ignorable) && aucune('vide')) liste.push({ id: 'vide', libelle: 'Laisser vide', propose: false, pour: () => undefined, extra: 'vide' })
  // Mutation douteuse : la ligne peut aussi être écartée (après « Confirmer » et « Le remplacer par »).
  if ((a0.gravite === 'bloquant' || a0.code === 'MUTATION') && points.every((a) => a.ligne != null) && aucune('retirer') && a0.code !== 'DOUBLON') {
    liste.push({ id: 'retirer', libelle: multi ? 'Retirer les lignes de l’import' : 'Retirer la ligne de l’import', propose: false, pour: RETIRER, extra: 'retirer' })
  }
  return liste
}

interface Props {
  /** En-tête du groupe ouvert : le bouton « Appliquer les N corrections proposées » s'y place. */
  tete: { titre: string; aide: string }
  /** Points du groupe ouvert. */
  points: AnomalieLot[]
  /** Tous les points du lot : couleur des cellules de l'extrait. */
  tous: AnomalieLot[]
  lotId: number
  edition: Edition
  /** Vérification des changements en cours : un point appliqué reste réglé en attendant. */
  enAttente: boolean
  /** Clés des points encore présents dans le lot enregistré : les autres sont réglés et enregistrés. */
  enregistres: Set<string>
  /** La vérification des changements a répondu (sinon on ne dit pas qu'une solution ne règle pas le point). */
  verifiable: boolean
}

/** Point réglé, montré en vert à la place de sa ligne. */
interface Regle { id: string; texte: string; annuler?: () => void }

const doux = () => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Points du groupe ouvert, une ligne chacun (maquette contrôle de la paie v2) : un seul ouvert à la fois ;
 * « Appliquer » passe la ligne au vert sur place et ouvre le point suivant.
 */
export default function CartesAnomalie({ tete, points, tous, lotId, edition, enAttente, enregistres, verifiable }: Props) {
  const { plan, setPlan, restants } = edition
  const present = (a: AnomalieLot) => restants.has(cle(a)) && !(planifie(a, plan) && enAttente)
  const cartes = regrouper(points)
  const actionnable = (a: AnomalieLot) => a.gravite === 'bloquant' || decisions(a) !== null
  const actives = cartes.filter((c) => c.points.some(present) && c.points.some(actionnable))
  const aRegler = cartes.filter((c) => c.points.some(actionnable))
  // Point ouvert : `undefined` ouvre le premier qui reste à régler, `null` les laisse tous fermés.
  const [ouvert, setOuvert] = useState<string | null | undefined>(undefined)
  const auto = actives.find((c) => c.points.some((a) => present(a) && !planifie(a, plan))) ?? actives[0]
  const ouvertId = ouvert === null ? null : ouvert !== undefined && actives.some((c) => c.id === ouvert) ? ouvert : auto?.id ?? null
  // Après « Appliquer », le point qui s'ouvre est amené à l'écran.
  const amener = useRef(false)
  useEffect(() => {
    if (!amener.current || !ouvertId) return
    amener.current = false
    document.getElementById(idCarte(ouvertId))?.scrollIntoView?.({ block: 'nearest', behavior: doux() ? 'smooth' : 'auto' })
  }, [ouvertId])
  // Points réglés : une entrée par application, puis les points réglés autrement (saisie, autre changement, enregistrés).
  const duGroupe = new Set(points.map(cle))
  const carteDe = new Map(cartes.flatMap((c) => c.points.map((a) => [cle(a), c.id] as const)))
  // Journal relu contre le plan : seuls les points dont la solution y est encore (le plan a pu changer ailleurs).
  const entrees = plan.journal.map((e) => ({ ...e, points: e.points.filter((a) => planifie(a, plan)) }))
    .filter((e) => e.points.some((a) => duGroupe.has(cle(a))))
  const journalises = new Set(entrees.flatMap((e) => e.points.map(cle)))
  const annuler = (e: { n?: number[]; points: AnomalieLot[] }, carte?: string) => {
    setPlan((p) => oublier(e.points, { ...p, journal: p.journal.filter((x) => !e.n?.includes(x.n)) }))
    if (carte) setOuvert(carte)
  }
  const regles = new Map<string, Regle[]>()
  const noter = (carte: string | undefined, r: Regle) => { if (carte) regles.set(carte, [...(regles.get(carte) ?? []), r]) }
  for (const e of entrees) {
    const carte = carteDe.get(cle(e.points.find((a) => duGroupe.has(cle(a)))!))
    noter(carte, { id: `j${e.n}`, texte: `${titreCarte(e.points[0])}${lignesTxt(e.points)} : ${e.libelle}`,
      annuler: edition.lectureSeule ? undefined : () => annuler({ n: [e.n], points: e.points }, carte) })
  }
  for (const c of cartes) {
    const faits = c.points.filter((a) => !present(a) && !journalises.has(cle(a)) && (planifie(a, plan) || !restants.has(cle(a))))
    const etat = (a: AnomalieLot) => (planifie(a, plan) ? resume(a, plan) : enregistres.has(cle(a)) ? 'Réglé par un autre changement en attente' : 'Réglé et enregistré')
    const parEtat = new Map<string, AnomalieLot[]>()
    for (const a of faits) parEtat.set(etat(a), [...(parEtat.get(etat(a)) ?? []), a])
    for (const [texte, pts] of parEtat) {
      noter(c.id, { id: `${c.id}|${texte}`, texte: `${titreCarte(pts[0])}${lignesTxt(pts)} : ${texte}`,
        annuler: pts.some((a) => planifie(a, plan)) && !edition.lectureSeule ? () => annuler({ points: pts }, c.id) : undefined })
    }
  }
  // Correction en bloc : solution recommandée sans complément, appliquée aux seules lignes qui l'ont.
  const enBloc = actives.flatMap((c) => {
    const reste = c.points.filter(present)
    const o = options(reste, c.multi, false).find((x) => x.propose)
    if (!o || o.id === 'creer' || o.id === 'rattacher') return []
    const cibles = reste.map((a) => [a, conseille(o, a) ? o.pour(a) : undefined] as const).filter((x): x is Paire => x[1] != null)
    return cibles.length ? [{ libelle: o.libelle, cibles }] : []
  })
  /** Applique une solution à des points : leurs anciennes décisions sont retirées, puis la nouvelle est notée au journal. */
  const appliquer = (lots: { libelle: string; points: AnomalieLot[]; poser: (p: Plan) => Plan }[]) => {
    const entrees: Entree[] = lots.map((l) => ({ n: ++numero, libelle: l.libelle, points: l.points }))
    setPlan((p) => lots.reduce((s, l, k) => {
      const suite = l.poser(oublier(l.points, s))
      return { ...suite, journal: [...suite.journal, entrees[k]] }
    }, p))
    amener.current = true
    setOuvert(undefined)
  }
  const bloque = actives.some((c) => c.points.some((a) => present(a) && a.gravite === 'bloquant'))
  return (
    <>
      <TeteGroupe {...tete}>
        {enBloc.length > 1 && !edition.lectureSeule && (
          <Bouton className="bouton-valider" disabled={edition.occupe} onClick={() => appliquer(
            enBloc.map((x) => ({ libelle: x.libelle, points: x.cibles.map(([a]) => a), poser: (p: Plan) => poser(x.cibles, p) })))}>
            {`Appliquer les ${enBloc.length} corrections proposées`}
          </Bouton>
        )}
        {actives.length > 0
          ? <span className={`controle-compte compte-${bloque ? 'ko' : 'attention'}`}>{`${actives.length} à régler sur ${aRegler.length}`}</span>
          : aRegler.length > 0 && <span className="fin">✓ Tout est réglé</span>}
      </TeteGroupe>
      <div className="pb-liste">
        {cartes.map((c) => {
          const active = actives.includes(c)
          const lignes = regles.get(c.id) ?? []
          return (
            <Fragment key={c.id}>{[
            ...lignes.map((r) => (
              <div key={r.id} className="pb-ligne regle">
                <div className="pb-resume">
                  <span className="txt" title={r.texte}>{r.texte}</span>
                  {r.annuler && <button type="button" className="lien" disabled={edition.occupe} onClick={r.annuler}>Annuler</button>}
                </div>
              </div>
            )),
            active && (
              <CarteAnomalie key={c.id} carte={c} points={c.points.filter(present)} tous={tous} lotId={lotId} edition={edition}
                ouvert={ouvertId === c.id} onBasculer={() => setOuvert(ouvertId === c.id ? null : c.id)}
                revenu={verifiable && !enAttente && c.points.some((a) => planifie(a, plan) && restants.has(cle(a)))}
                onAppliquer={(libelle, pts, poser) => appliquer([{ libelle, points: pts, poser }])} />
            ),
            !active && c.points.some(present) && (
              <div key={c.id} className="pb-ligne info">
                <div className="pb-resume">
                  <span className="chev" aria-hidden="true" />
                  <span className="puce info" aria-hidden="true" />
                  <span className="txt" title={c.points.find(present)!.message}>{c.points.length > 1 ? `${titreCarte(c.points[0])}.` : c.points[0].message}</span>
                  <span className="nb">Pour information</span>
                </div>
              </div>
            ),
            ]}</Fragment>
          )
        })}
      </div>
    </>
  )
}

const idCarte = (id: string) => `pb-${id.replace(/[^\w-]/g, '_')}`

interface CarteProps {
  carte: Carte
  /** Points encore à traiter dans la carte. */
  points: AnomalieLot[]
  tous: AnomalieLot[]
  lotId: number
  edition: Edition
  ouvert: boolean
  onBasculer: () => void
  /** Une solution appliquée n'a pas réglé le point. */
  revenu: boolean
  onAppliquer: (libelle: string, points: AnomalieLot[], poser: (p: Plan) => Plan) => void
}

/** « le site », « l’emploi »… pour « Le remplacer par … ». */
const ARTICLES: Record<string, string> = { Site: 'le site', Service: 'le service', Poste: 'l’emploi', Activité: 'l’activité', Département: 'le département' }
const MEME: Record<string, string> = { site: 'C’est le même site que', service: 'C’est le même service que', poste: 'C’est le même emploi que' }
const MONTANT_SAISI = ['NON_NUMERIQUE', 'MONTANT_HORS_BORNES', 'SEPARATEUR_AMBIGU']
const NOMBRE = /^-?\d{1,3}(?:\s?\d{3})*(?:[.,]\d+)?$|^-?\d+(?:[.,]\d+)?$/
const MILLIERS = /^-?\d{1,3}([.,])\d{3}(?:\1\d{3})*(?:([.,])\d+)?$/

/**
 * Montant saisi que le serveur lira sans nouveau point bloquant (même règle que `nombre` et `interpretations`
 * de regles.py) : nombre simple (« 25 000 », « 1250,5 »), ou milliers évidents (« 1.250.000 », « 1.250,5 »).
 * Refusé : un seul séparateur suivi de trois chiffres (« 1,234 » : milliers ou décimales ?), texte, unité.
 */
export function montantLisible(t: string): boolean {
  const brut = t.replace(/\u00a0/g, ' ').trim()
  const s = brut.replace(/\s/g, '')
  if (/^-?[1-9]\d{0,2}[.,]\d{3}$/.test(s)) return false
  if (NOMBRE.test(brut)) return !(s.includes(',') && s.includes('.'))
  const m = MILLIERS.exec(s)
  return !!m && m[2] !== m[1] && (!!m[2] || s.split(m[1]).length > 2)
}
const POUR_CE_FICHIER = ['saisie', 'vide', 'reprendre', 'corriger', 'positif']

function CarteAnomalie({ carte, points, tous, lotId, edition, ouvert, onBasculer, revenu, onAppliquer }: CarteProps) {
  const a0 = points[0]
  const { multi } = carte
  // Doublon : toutes les lignes en cause, pour les comparer ; sinon les lignes des points.
  const nums = a0.code === 'DOUBLON' && (a0.proposition?.lignes?.length ?? 0) > 1
    ? [...a0.proposition!.lignes!].sort((x, y) => x - y)
    : [...new Set(points.map((a) => a.ligne).filter((n): n is number => n != null))]
  const qs = useQueries({ queries: nums.map((n) => ({ queryKey: ['saisie', 'ligne', lotId, n], queryFn: () => lireLigne(lotId, n), enabled: ouvert })) })
  const donnees = qs.map((q) => q.data).filter((d): d is LigneLot => d != null)
  const ligne0 = donnees.find((d) => d.ligne === a0.ligne)
  const brut0 = ligne0?.brut
  const saisissable = !multi && a0.ligne != null && a0.colonne != null && brut0 != null && a0.colonne in brut0
    && !['DOUBLON', 'LIGNE_TOTAL'].includes(a0.code)
  // Colonne à liste (Site, Service…) : « Remplacer par [liste] » au lieu d'un texte libre.
  const valeursListe = a0.colonne ? (ligne0?.choix?.[a0.colonne] ?? []).filter((v) => v !== brut0?.[a0.colonne!]) : []
  const opts = options(points, multi, saisissable)
  const reco = opts.find((o) => o.propose)
  // Présélection : la solution recommandée, sinon la plus sûre, avec son complément pré-rempli.
  const [defaut] = useState(() => optionSure(opts, points.every((a) => !a.valeur?.trim())))
  const [choisi, setChoisi] = useState<string | null>(defaut?.id ?? null)
  const [saisie, setSaisie] = useState('')
  const [complement, setComplement] = useState(() => (defaut ? complementSur(defaut, a0).complement : ''))
  // « ＋ Nouveau département… » : nom saisi, créé à l'intégration seulement.
  const [nomDep, setNomDep] = useState(() => (defaut ? complementSur(defaut, a0).nomDep : ''))
  // « Voir toutes les colonnes » : l'extrait montre toute la ligne du fichier.
  const [toutesColonnes, setToutesColonnes] = useState(false)
  // Solution qui n'a pas réglé le point : dès qu'une autre est choisie, l'ancienne n'est plus montrée.
  const [rechoisi, setRechoisi] = useState(false)
  const ancienne = revenu && !rechoisi

  const avec = (o: Option | undefined) => (o ? points.filter((a) => o.pour(a) || o.extra === 'vide' || o.extra === 'saisie') : [])
  const [cochees, setCochees] = useState<Set<number>>(() => new Set(avec(defaut).filter((a) => defaut!.id !== reco?.id || conseille(defaut!, a)).map((a) => a.ligne!)))
  const option = opts.find((o) => o.id === choisi)
  const d0 = option?.pour(a0)
  const ajout = option?.id === 'creer' ? d0?.ajout : undefined
  const rattache = option?.id === 'rattacher' ? d0?.rattacher : undefined
  const deps = ajout?.dimension === 'service' ? ajout.departements ?? [] : []
  // Nom saisi égal à un département existant : le service y est rattaché, rien n'est créé.
  const voisin: { meme?: string; proche?: string } = complement === NOUVEAU_DEP ? departementVoisin(nomDep, deps, a0.proposition?.anciens_noms) : {}
  const comp = complement === NOUVEAU_DEP ? voisin.meme ?? nomDep.replace(/\s+/g, ' ').trim() : complement
  const besoin = ajout?.dimension === 'site' ? 'type' : ajout?.dimension === 'poste' ? 'activite'
    : deps.length || complement === NOUVEAU_DEP ? 'departement'
    : rattache ? 'cible' : null
  const sans = new Set(multi && reco ? points.filter((a) => !conseille(reco, a)).map((a) => a.ligne!) : [])
  const cibles = multi ? points.filter((a) => cochees.has(a.ligne!)) : points
  // Lignes cochées sans solution de cette nature : elles restent à traiter, on le dit.
  const extra = option?.extra === 'saisie' || option?.extra === 'vide'
  const paires = option && !extra ? cibles.map((a) => [a, option.pour(a)] as const).filter((x): x is Paire => x[1] != null) : []
  const exclues = option && !extra ? cibles.filter((a) => !option.pour(a)) : []
  const nb = extra ? cibles.length : paires.length
  // Montant saisi à la main : un nombre (« 1 234,56 », « -12.5 »), sinon le serveur le signalerait après coup.
  const montantIllisible = option?.extra === 'saisie' && MONTANT_SAISI.includes(a0.code) && saisie.trim() !== '' && !montantLisible(saisie)
  const pret = option != null && nb > 0 && (!besoin || comp !== '') && (option.extra !== 'saisie' || saisie.trim() !== '') && !montantIllisible
  const { setPlan, occupe, lectureSeule } = edition
  // Revenir à la valeur du fichier efface la modification (comme dans le détail d'un point).
  const modifier = (n: number, brut: Record<string, string | null>) => (col: string, v: string | null) => setPlan((p) => {
    const ligne = { ...p.modifs[n] }
    delete ligne[col]
    if (v !== (brut[col] ?? null)) ligne[col] = v
    const modifs = { ...p.modifs, [n]: ligne }
    if (!Object.keys(ligne).length) delete modifs[n]
    return { ...p, modifs, ignores: p.ignores.filter((x) => x !== `${n}|${col}`) }
  })
  const valider = () => {
    if (!option) return
    const libelle = option.extra === 'saisie' ? `${valeursListe.length ? 'Remplacer par' : 'Saisi :'} ${saisie.trim()}` : option.libelle.replace(/ :$/, '')
    // « Remplacer par [liste] » vaut pour toutes les lignes qui portent la valeur, comme la valeur proche (§16).
    const partout = option.extra === 'saisie' && valeursListe.length > 0 && (a0.proposition?.lignes?.length ?? 0) > 0
    // Lignes déjà retirées par une autre décision : laissées hors du remplacement (leur retrait reste acquis).
    const retirees = new Set(Object.values(edition.plan.choix).flatMap((c) => c.decision.retirer ?? []))
    const pts = partout ? a0.proposition!.lignes!.filter((n) => n === a0.ligne || !retirees.has(n)).map((n) => ({ ...a0, ligne: n }))
      : extra ? cibles : paires.map(([a]) => a)
    // Valeur créée : son complément figure dans le journal (« …, rattaché au département X »).
    const suite = ajout && comp ? (ajout.dimension === 'service' ? `, rattaché au ${complement === NOUVEAU_DEP && !voisin.meme ? 'nouveau ' : ''}département ${comp}`
      : ajout.dimension === 'site' ? `, type ${TYPES_SITE.find(([v]) => v === complement)?.[1] ?? complement}`
        : ajout.dimension === 'poste' ? `, activité ${complement}` : '') : ''
    if (option.extra === 'saisie' && valeursListe.length > 0) {
      // Valeur choisie dans la liste : on croit l'utilisateur. Le point est accepté avec la nouvelle valeur,
      // sans qu'un nouvel avertissement naisse sur la cellule (ex. mutation vers le service choisi) ;
      // une erreur bloquante, elle, reste signalée par le serveur.
      const v = saisie.trim()
      onAppliquer(libelle, pts, (p) => {
        const modifs = { ...p.modifs }
        for (const a of pts) {
          const m = { ...modifs[a.ligne!] }
          delete m[a.colonne!]
          if (Object.keys(m).length) modifs[a.ligne!] = m
          else delete modifs[a.ligne!]
        }
        const choix = { ...p.choix }
        for (const a of pts) {
          choix[cle(a)] = { index: -1, ligne: a.ligne!,
            decision: { libelle, sorte: 'saisie', valeurs: { [a.colonne!]: v }, accepter: `${a.ligne}|${a.colonne}` } }
        }
        return { ...p, modifs, choix }
      })
      return
    }
    if (extra) {
      // Saisie ou cellule laissée vide : l'ancienne décision du point a déjà été retirée (saisie et vide s'excluent).
      onAppliquer(`${libelle}${suite}`, pts, (p) => (option.extra === 'vide'
        ? { ...p, ignores: [...p.ignores, ...pts.map(cellule)] }
        : { ...p, modifs: pts.reduce((m, a) => ({ ...m, [a.ligne!]: { ...m[a.ligne!], [a.colonne!]: saisie.trim() } }), p.modifs) }))
      return
    }
    onAppliquer(`${libelle}${suite}`, pts, (p) => {
      const s = poser(paires, p)
      if (ajout?.dimension === 'site') return { ...s, typeSite: { ...s.typeSite, [ajout.valeur]: complement } }
      if (ajout?.dimension === 'poste') return { ...s, activitePoste: { ...s.activitePoste, [ajout.valeur]: complement } }
      if (ajout?.dimension === 'service' && comp) return { ...s, departementService: { ...s.departementService, [ajout.valeur]: comp } }
      if (rattache) return { ...s, rattache: { ...s.rattache, [`${rattache.dimension}|${rattache.valeur}`]: complement } }
      return s
    })
  }
  const id = idCarte(carte.id)
  const titre = titreCarte(a0)
  const bloquant = a0.gravite === 'bloquant'
  const listeRattache = rattache ? (donnees[0]?.choix?.[rattache.colonne] ?? []).filter((v) => v !== rattache.valeur) : []
  const toutes = points.every((a) => cochees.has(a.ligne!))
  const act = a0.proposition?.activite
  const choisirOption = (o: Option) => {
    setChoisi(o.id)
    setRechoisi(true)
    const c = complementSur(o, a0)
    setComplement(c.complement)
    if (c.nomDep) setNomDep(c.nomDep)
    if (multi) setCochees(new Set(avec(o).filter((a) => o.id !== reco?.id || conseille(o, a)).map((a) => a.ligne!)))
  }
  // Valeur que la solution choisie mettrait dans chaque cellule de la ligne (lignes cochées seulement).
  const proposes = (n: number): Record<string, string | null> | undefined => {
    if (!option || extra) return undefined
    const out: Record<string, string | null> = {}
    for (const a of points) {
      if (a.ligne !== n || !a.colonne || (multi && !cochees.has(n))) continue
      const d = option.pour(a)
      // `null` (cellule vidée) est une valeur proposée : seul « absent » passe à la valeur par ligne.
      const v = d?.valeurs && a.colonne in d.valeurs ? d.valeurs[a.colonne] : d?.parLigne?.[n]?.[a.colonne]
      if (v !== undefined) out[a.colonne] = v
    }
    return Object.keys(out).length ? out : undefined
  }
  const rappel = (a: AnomalieLot) => (a.proposition?.avant ? ` Montant de ${a.proposition.avant.periode} : ${a.proposition.avant.valeur}.` : '')
  const sansPoste = a0.code === 'POSTE_SANS_ACTIVITE'
  // Lignes en cause : toutes celles qui portent la valeur pour un emploi, site ou service inconnu.
  const enCause = PAR_VALEUR.includes(a0.code) && (a0.proposition?.lignes?.length ?? 0) > 0 ? a0.proposition!.lignes! : nums
  const nbLignes = enCause.length
  const resumeTxt = multi ? `${titre}.` : a0.message
  const lignesResume = nbLignes ? `${nbLignes} ligne${nbLignes > 1 ? 's' : ''} : ${enCause.slice(0, 6).join(', ')}${nbLignes > 6 ? '…' : ''}` : ''
  const libelleDe = (o: Option) => {
    const d = o.pour(a0)
    if (o.id === 'creer' && d?.ajout) {
      const dim = d.ajout.dimension
      if (dim === 'site') return 'Créer ce site, de type'
      if (dim === 'service') return 'Créer ce service, dans le département'
      if (dim === 'poste') return sansPoste ? 'Lui donner l’activité' : 'Créer cet emploi, d’activité'
    }
    if (o.id === 'rattacher') return MEME[d?.rattacher?.dimension ?? ''] ?? `Rattacher « ${a0.valeur ?? ''} » à`
    if (o.extra === 'saisie') {
      if (valeursListe.length) return `Le remplacer par ${ARTICLES[a0.colonne ?? ''] ?? 'la valeur'}`
      return a0.colonne === 'MATRICULE' ? 'Saisir un autre matricule' : 'Saisir une autre valeur'
    }
    if (o.id === 'retirer') return nbLignes > 1 ? 'Retirer ces lignes de l’import' : 'Retirer cette ligne de l’import'
    return o.libelle.replace(/ :$/, '')
  }
  const noteDe = (o: Option) => (o.id === 'creer' || o.id === 'rattacher' ? 'Retenu pour les prochains mois'
    : o.id === 'retirer' ? (nbLignes > 1 ? 'Elles ne seront pas intégrées' : 'Elle ne sera pas intégrée')
      : POUR_CE_FICHIER.includes(o.id.split('#')[0]) ? 'Pour ce fichier seulement' : '')
  // Liste de la solution « Créer » : type du site, activité de l'emploi ou département du service.
  const listeCreer = (o: Option): [string, string][] => {
    const dim = o.pour(a0)?.ajout?.dimension
    if (dim === 'site') return TYPES_SITE.map(([v, l]) => [v, l] as [string, string])
    if (dim === 'poste') return ACTIVITES_POSTE.map((v) => [v, v] as [string, string])
    if (dim === 'service') return [...(o.pour(a0)?.ajout?.departements ?? []).map((v) => [v, v] as [string, string]), [NOUVEAU_DEP, '＋ Nouveau département…']]
    return []
  }
  const choisirAvec = (o: Option, v: string) => {
    if (choisi !== o.id) choisirOption(o)
    setComplement(v)
  }
  const manque = option == null ? ''
    : option.extra === 'saisie' && saisie.trim() === '' ? (valeursListe.length ? 'Choisissez une valeur dans la liste.' : 'Saisissez la valeur.')
      : montantIllisible ? 'Saisissez un montant en chiffres (ex. 1 234,56).'
      : besoin && comp === '' ? (complement === NOUVEAU_DEP ? 'Saisissez le nom du nouveau département.' : 'Choisissez une valeur dans la liste.')
        : ''
  const optChoisie = opts.find((o) => o.id === choisi)
  const noteChoisie = optChoisie ? noteDe(optChoisie) : ''
  const erreur = ancienne ? 'La solution choisie ne règle pas ce point : choisissez-en une autre.' : manque
  // Cellules de la carte sans la valeur de l'ancienne solution (le reste de la ligne garde ses modifications).
  const sansCellules = (m: Record<string, string | null> | undefined, n: number) => {
    if (!m) return m
    const r = { ...m }
    for (const a of points) if (a.ligne === n && a.colonne) delete r[a.colonne]
    if (a0.colonne && enCause.includes(n)) delete r[a0.colonne]
    return Object.keys(r).length ? r : undefined
  }
  const vaut = multi ? 'les lignes cochées' : nbLignes > 1 ? `les ${nbLignes} lignes` : 'cette ligne'
  return (
    <article id={id} aria-label={titre} className={['pb-ligne', ouvert && 'ouvert', !bloquant && 'att'].filter(Boolean).join(' ')}>
      <button type="button" className="pb-resume" aria-expanded={ouvert} aria-controls={ouvert ? `${id}-c` : undefined} onClick={onBasculer}>
        <span className="chev" aria-hidden="true">›</span>
        <span className={`puce ${bloquant ? 'ko' : 'att'}`} title={bloquant ? 'Bloque l’intégration' : 'À vérifier'} />
        <span className="sr-only">{bloquant ? 'Bloquant : ' : 'À vérifier : '}</span>
        <span className="txt" title={resumeTxt}>{resumeTxt}</span>
        <span className="nb">{lignesResume}</span>
      </button>
      {ouvert && (
        <div className="pb-corps" id={`${id}-c`}>
          {nums.length > 0 && (qs.every((q) => q.isSuccess)
            ? (
              <LigneFichier key={toutesColonnes ? 'toutes' : 'reduit'} numeros reduit={!toutesColonnes} fleches={toutesColonnes}
                signalee={a0.ligne ?? nums[0]} cible={a0.colonne} restants={edition.restants} enCours={occupe}
                colonnes={toutesColonnes && nums.length > 1 ? [...new Set(donnees.flatMap((d) => Object.keys(d.montants)))] : undefined}
                coches={multi ? { cochees, sans, basculer: (n) => setCochees((s) => { const t = new Set(s); if (t.has(n)) t.delete(n); else t.add(n); return t }),
                  toutes, basculerToutes: () => setCochees(new Set(toutes ? [] : points.map((a) => a.ligne!))) } : undefined}
                rangs={donnees.map((l) => ({
                  num: l.ligne, l, points: tous.filter((x) => x.ligne === l.ligne), modifs: revenu && !ancienne ? sansCellules(edition.lignes[l.ligne], l.ligne) : edition.lignes[l.ligne],
                  onModifie: l.brut && !lectureSeule ? modifier(l.ligne, l.brut) : undefined, proposes: proposes(l.ligne),
                }))} />
            )
            : <p className="muted">{qs.some((q) => q.isPending) ? 'Chargement de la ligne…' : 'Ligne indisponible.'}</p>)}
          <div className="sous">
            <span>{`La solution choisie vaut pour ${vaut}.${multi ? '' : rappel(a0)}`}{noteChoisie && <> · <span className="portee">{noteChoisie}</span></>}</span>
            {nums.length > 0 && (
              <button type="button" className="lien" onClick={() => setToutesColonnes((v) => !v)}>
                {toutesColonnes ? 'Voir moins de colonnes' : 'Voir toutes les colonnes'}
              </button>
            )}
          </div>
          {!lectureSeule && opts.length === 0 && qs.every((q) => !q.isPending) && (
            <p className="muted">Aucune solution possible dans l’écran : corrigez le fichier et déposez-le à nouveau.</p>
          )}
          {!lectureSeule && opts.length > 0 && (
            <>
              <div className="decision">
              <fieldset className="choix" disabled={occupe} style={{ '--colonnes': Math.min(opts.length, 3) } as CSSProperties}>
                <legend className="q">Que faire ?</legend>
                {opts.map((o) => {
                  const liste = o.id === 'creer' ? listeCreer(o) : []
                  return (
                    <label key={o.id} className="opt">
                      <input type="radio" name={id} value={o.id} checked={choisi === o.id} onChange={() => choisirOption(o)} />
                      <span className="lib">{libelleDe(o)}</span>
                      {o.extra !== 'saisie' && o.id !== 'rattacher' && liste.length === 0 && (
                        <span className="desc">{noteDe(o) || `Vaut pour ${vaut}`}</span>
                      )}
                      {o.extra === 'saisie' && (valeursListe.length
                        ? (
                          <select aria-label="Valeur de remplacement" value={saisie} onChange={(e) => { setChoisi('saisie'); setRechoisi(true); setSaisie(e.target.value) }}>
                            <option value="">Choisir…</option>
                            {valeursListe.map((v) => <option key={v} value={v}>{v}</option>)}
                          </select>
                        )
                        : (
                          <input type="text" size={16} value={saisie} aria-label="Autre valeur"
                            onFocus={() => { setChoisi('saisie'); setRechoisi(true) }} onChange={(e) => setSaisie(e.target.value)} />
                        ))}
                      {o.id === 'rattacher' && (
                        <select aria-label="Valeur de la liste" value={choisi === 'rattacher' ? complement : ''}
                          onChange={(e) => { setChoisi('rattacher'); setRechoisi(true); setComplement(e.target.value) }}>
                          <option value="">Choisir…</option>
                          {listeRattache.map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                      )}
                      {liste.length > 0 && (
                        <select aria-label={libelleDe(o)} value={choisi === o.id ? complement : ''} onChange={(e) => choisirAvec(o, e.target.value)}>
                          <option value="">{deps.length === 0 && o.pour(a0)?.ajout?.dimension === 'service' ? 'Aucun' : 'Choisir…'}</option>
                          {liste.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      )}
                    </label>
                  )
                })}
                <div className="actions">
                  <Bouton className="bouton-valider" disabled={!pret || occupe} onClick={valider}>Appliquer</Bouton>
                </div>
              </fieldset>
              <span className="err" role={ancienne ? 'alert' : 'status'}>{erreur}</span>
              </div>
              {choisi === 'creer' && complement === NOUVEAU_DEP && (
                <div className="complement">
                  <label>Nom du nouveau département
                    <input type="text" size={22} maxLength={a0.proposition?.longueur_max} value={nomDep} aria-required="true"
                      aria-describedby={`${id}-dep`} onChange={(e) => setNomDep(e.target.value)} />
                  </label>
                  <span className="note" id={`${id}-dep`} role="status">{voisin.meme
                    ? `« ${voisin.meme} » existe déjà : le service y sera rattaché.`
                    : voisin.proche ? `Nom proche de « ${voisin.proche} » : vérifiez qu’il ne s’agit pas du même département.` : ''}</span>
                </div>
              )}
              {choisi === 'creer' && ajout?.dimension === 'poste' && act && (
                <p className="note">{act.salaries ? `Les salariés de cet emploi sont à ${act.part} % en ${act.valeur} au dernier mois enregistré.` : `Les emplois ${act.departement ? `du département ${act.departement}` : 'de ce département'} sont à ${act.part} % en ${act.valeur}.`}</p>
              )}
              {exclues.length > 0 && (
                <p className="note" role="status">{`Cette solution ne s’applique pas ${exclues.length > 1 ? 'aux lignes' : 'à la ligne'} ${enumerer(exclues.map((a) => a.ligne!))} : ${exclues.length > 1 ? 'elles restent' : 'elle reste'} à régler.`}</p>
              )}
            </>
          )}
        </div>
      )}
    </article>
  )
}
