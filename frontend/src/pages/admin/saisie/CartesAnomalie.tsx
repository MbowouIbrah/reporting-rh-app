import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { lireLigne, type AnomalieLot, type LigneLot } from '../../../api/saisie'
import { Bouton } from '../../../components/Kit'
import { TeteGroupe } from './ControleGroupes'
import {
  ACTIVITES_POSTE, cellule, cle, decisions, enumerer, ignorable, LigneFichier, TYPES_SITE,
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
  'MUTATION:reprendre': 'Remplacer par la valeur du mois précédent (erreur dans le fichier)',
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
  if (a0.gravite === 'bloquant' && points.every((a) => a.ligne != null) && aucune('retirer') && a0.code !== 'DOUBLON') {
    liste.push({ id: 'retirer', libelle: multi ? 'Retirer les lignes de l’import' : 'Retirer la ligne de l’import', propose: false, pour: RETIRER, extra: 'retirer' })
  }
  return liste
}

interface Props {
  /** En-tête du groupe ouvert : le bouton « Appliquer les N corrections proposées » s'y place. */
  tete: { numero: number; titre: string; aide: string }
  /** Points du groupe ouvert. */
  points: AnomalieLot[]
  /** Tous les points du lot : couleur des cellules de l'extrait. */
  tous: AnomalieLot[]
  lotId: number
  edition: Edition
  /** Vérification des changements en cours : une carte appliquée reste hors de la liste en attendant. */
  enAttente: boolean
  /** Clés des points encore présents dans le lot enregistré : les autres sont réglés et enregistrés. */
  enregistres: Set<string>
  /** La vérification des changements a répondu (sinon on ne dit pas qu'une solution ne règle pas le point). */
  verifiable: boolean
}

/** Cartes d'anomalie du groupe ouvert (étude du parcours paie §9.5, §9.6, §13). */
export default function CartesAnomalie({ tete, points, tous, lotId, edition, enAttente, enregistres, verifiable }: Props) {
  const { plan, setPlan, restants } = edition
  // Dernière action annoncée : numéros des entrées du journal et texte.
  const [dernier, setDernier] = useState<{ texte: string; entrees: number[] } | null>(null)
  const present = (a: AnomalieLot) => restants.has(cle(a)) && !(planifie(a, plan) && enAttente)
  const cartes = regrouper(points)
  const actionnable = (a: AnomalieLot) => a.gravite === 'bloquant' || decisions(a) !== null
  const ouvertes = cartes.filter((c) => c.points.some(present) && c.points.some(actionnable))
  const info = cartes.filter((c) => c.points.some(present) && !c.points.some(actionnable))
  // Anomalies traitées : une entrée par application, puis les points réglés autrement (saisie, autre changement, enregistrés).
  const duGroupe = new Set(points.map(cle))
  // Journal relu contre le plan : seuls les points dont la solution y est encore (le plan a pu changer ailleurs).
  const entrees = plan.journal.map((e) => ({ ...e, points: e.points.filter((a) => planifie(a, plan)) }))
    .filter((e) => e.points.some((a) => duGroupe.has(cle(a))))
  const journalises = new Set(entrees.flatMap((e) => e.points.map(cle)))
  const autres = cartes.flatMap((c) => {
    const faits = c.points.filter((a) => !present(a) && !journalises.has(cle(a)) && (planifie(a, plan) || !restants.has(cle(a))))
    const etat = (a: AnomalieLot) => (planifie(a, plan) ? resume(a, plan) : enregistres.has(cle(a)) ? 'Réglé par un autre changement en attente' : 'Réglé et enregistré')
    const parEtat = new Map<string, AnomalieLot[]>()
    for (const a of faits) parEtat.set(etat(a), [...(parEtat.get(etat(a)) ?? []), a])
    return [...parEtat].map(([texte, pts]) => ({ id: `${c.id}|${texte}`, texte: `${titreCarte(pts[0])}${lignesTxt(pts)} : ${texte}`, pts,
      annulable: pts.some((a) => planifie(a, plan)) }))
  })
  // Correction en bloc : solution recommandée sans complément, appliquée aux seules lignes qui l'ont.
  const enBloc = ouvertes.flatMap((c) => {
    const reste = c.points.filter(present)
    const o = options(reste, c.multi, false).find((x) => x.propose)
    if (!o || o.id === 'creer' || o.id === 'rattacher') return []
    const cibles = reste.map((a) => [a, conseille(o, a) ? o.pour(a) : undefined] as const).filter((x): x is Paire => x[1] != null)
    return cibles.length ? [{ libelle: o.libelle, cibles }] : []
  })
  /** Applique une solution à des points : leurs anciennes décisions sont retirées, puis la nouvelle est notée au journal. */
  const appliquer = (lots: { libelle: string; points: AnomalieLot[]; poser: (p: Plan) => Plan }[], texte: string) => {
    const entrees: Entree[] = lots.map((l) => ({ n: ++numero, libelle: l.libelle, points: l.points }))
    setPlan((p) => lots.reduce((s, l, k) => {
      const suite = l.poser(oublier(l.points, s))
      return { ...suite, journal: [...suite.journal, entrees[k]] }
    }, p))
    setDernier({ texte, entrees: entrees.map((e) => e.n) })
  }
  const annuler = (e: { n?: number[]; points: AnomalieLot[] }) => {
    setPlan((p) => oublier(e.points, { ...p, journal: p.journal.filter((x) => !e.n?.includes(x.n)) }))
    setDernier(null)
  }
  const annonce = dernier && entrees.filter((e) => dernier.entrees.includes(e.n))
  const nbTraites = entrees.length + autres.length
  return (
    <>
      <TeteGroupe {...tete}>
        {enBloc.length > 1 && !edition.lectureSeule && (
          <Bouton className="bouton-valider" disabled={edition.occupe} onClick={() => appliquer(
            enBloc.map((x) => ({ libelle: x.libelle, points: x.cibles.map(([a]) => a), poser: (p: Plan) => poser(x.cibles, p) })),
            `${enBloc.length} corrections proposées appliquées`)}>{`Appliquer les ${enBloc.length} corrections proposées`}</Bouton>
        )}
      </TeteGroupe>
      <p className="annonce-action" aria-live="polite">
        {dernier && annonce && annonce.length > 0 && (
          <>
            {`✓ ${dernier.texte}`}
            {!edition.lectureSeule && (
              <button type="button" className="lien" disabled={edition.occupe}
                onClick={() => annuler({ n: annonce.map((e) => e.n), points: annonce.flatMap((e) => e.points) })}>Annuler</button>
            )}
          </>
        )}
      </p>
      <div className="liste-pb">
        {ouvertes.map((c, i) => (
          <CarteAnomalie key={c.id} carte={c} points={c.points.filter(present)} tous={tous} lotId={lotId} edition={edition}
            rang={`${i + 1} sur ${ouvertes.length}`}
            revenu={verifiable && !enAttente && c.points.some((a) => planifie(a, plan) && restants.has(cle(a)))}
            onAppliquer={(libelle, pts, poser, texte) => appliquer([{ libelle, points: pts, poser }], texte)} />
        ))}
        {info.map((c) => (
          <article key={c.id} className="pb info" aria-label={titreCarte(c.points[0])}>
            <div className="pb-tete"><h4>{titreCarte(c.points[0])}<span className="niveau info">Pour information</span></h4></div>
            {c.points.filter(present).map((a) => <p key={cle(a)} className="phrase">{a.ligne != null && c.points.length > 1 ? `Ligne ${a.ligne} : ` : ''}{a.message}</p>)}
            <p className="phrase muted">Aucune action requise.</p>
          </article>
        ))}
      </div>
      {nbTraites > 0 && (
        <details className="traites">
          <summary>{`Anomalies traitées (${nbTraites})`}</summary>
          <ul>
            {entrees.map((e) => (
              <li key={`j${e.n}`}>
                <span>{`${titreCarte(e.points[0])}${lignesTxt(e.points)} : ${e.libelle}`}</span>
                {!edition.lectureSeule && (
                  <button type="button" className="lien" disabled={edition.occupe} onClick={() => annuler({ n: [e.n], points: e.points })}>Annuler</button>
                )}
              </li>
            ))}
            {autres.map((x) => (
              <li key={x.id}>
                <span>{x.texte}</span>
                {x.annulable && !edition.lectureSeule && (
                  <button type="button" className="lien" disabled={edition.occupe} onClick={() => annuler({ points: x.pts })}>Annuler</button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

interface CarteProps {
  carte: Carte
  /** Points encore à traiter dans la carte. */
  points: AnomalieLot[]
  tous: AnomalieLot[]
  lotId: number
  edition: Edition
  rang: string
  /** Une solution appliquée n'a pas réglé le point. */
  revenu: boolean
  onAppliquer: (libelle: string, points: AnomalieLot[], poser: (p: Plan) => Plan, texte: string) => void
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

function CarteAnomalie({ carte, points, tous, lotId, edition, rang, revenu, onAppliquer }: CarteProps) {
  const a0 = points[0]
  const { multi } = carte
  // Doublon : toutes les lignes en cause, pour les comparer ; sinon les lignes des points.
  const nums = a0.code === 'DOUBLON' && (a0.proposition?.lignes?.length ?? 0) > 1
    ? [...a0.proposition!.lignes!].sort((x, y) => x - y)
    : [...new Set(points.map((a) => a.ligne).filter((n): n is number => n != null))]
  const qs = useQueries({ queries: nums.map((n) => ({ queryKey: ['saisie', 'ligne', lotId, n], queryFn: () => lireLigne(lotId, n) })) })
  const donnees = qs.map((q) => q.data).filter((d): d is LigneLot => d != null)
  const ligne0 = donnees.find((d) => d.ligne === a0.ligne)
  const brut0 = ligne0?.brut
  const saisissable = !multi && a0.ligne != null && a0.colonne != null && brut0 != null && a0.colonne in brut0
    && !['DOUBLON', 'LIGNE_TOTAL'].includes(a0.code)
  // Colonne à liste (Site, Service…) : « Remplacer par [liste] » au lieu d'un texte libre.
  const valeursListe = a0.colonne ? (ligne0?.choix?.[a0.colonne] ?? []).filter((v) => v !== brut0?.[a0.colonne!]) : []
  const opts = options(points, multi, saisissable)
  const reco = opts.find((o) => o.propose)
  const [choisi, setChoisi] = useState<string | null>(reco?.id ?? null)
  const [saisie, setSaisie] = useState('')
  const [complement, setComplement] = useState('')
  // « ＋ Nouveau département… » : nom saisi, créé à l'intégration seulement.
  const [nomDep, setNomDep] = useState('')

  const avec = (o: Option | undefined) => (o ? points.filter((a) => o.pour(a) || o.extra === 'vide' || o.extra === 'saisie') : [])
  const [cochees, setCochees] = useState<Set<number>>(() => new Set(avec(reco).filter((a) => conseille(reco!, a)).map((a) => a.ligne!)))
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
  const pret = option != null && nb > 0 && (!besoin || comp !== '') && (option.extra !== 'saisie' || saisie.trim() !== '')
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
    const texte = `${libelle}${suite}${lignesTxt(pts)}`
    if (extra) {
      // Saisie ou cellule laissée vide : l'ancienne décision du point a déjà été retirée (saisie et vide s'excluent).
      onAppliquer(`${libelle}${suite}`, pts, (p) => (option.extra === 'vide'
        ? { ...p, ignores: [...p.ignores, ...pts.map(cellule)] }
        : { ...p, modifs: pts.reduce((m, a) => ({ ...m, [a.ligne!]: { ...m[a.ligne!], [a.colonne!]: saisie.trim() } }), p.modifs) }), texte)
      return
    }
    onAppliquer(`${libelle}${suite}`, pts, (p) => {
      const s = poser(paires, p)
      if (ajout?.dimension === 'site') return { ...s, typeSite: { ...s.typeSite, [ajout.valeur]: complement } }
      if (ajout?.dimension === 'poste') return { ...s, activitePoste: { ...s.activitePoste, [ajout.valeur]: complement } }
      if (ajout?.dimension === 'service' && comp) return { ...s, departementService: { ...s.departementService, [ajout.valeur]: comp } }
      if (rattache) return { ...s, rattache: { ...s.rattache, [`${rattache.dimension}|${rattache.valeur}`]: complement } }
      return s
    }, texte)
  }
  const id = `pb-${carte.id.replace(/[^\w-]/g, '_')}`
  const titre = titreCarte(a0)
  const bloquant = a0.gravite === 'bloquant'
  const nbReco = reco ? points.filter((a) => conseille(reco, a)).length : 0
  const listeRattache = rattache ? (donnees[0]?.choix?.[rattache.colonne] ?? []).filter((v) => v !== rattache.valeur) : []
  const deja = carte.points.length - points.length
  const toutes = points.every((a) => cochees.has(a.ligne!))
  // Emploi nouveau : activité majoritaire du département présélectionnée quand elle est sûre (§9.4, §15).
  const act = a0.proposition?.activite
  // Service créé : département que le fichier donne au service, s'il est dans la liste (§16) ;
  // absent de la liste : « Nouveau département » pré-rempli avec ce nom (§10.3).
  const depFichier = a0.proposition?.departement && a0.proposition.departements?.includes(a0.proposition.departement) ? a0.proposition.departement : ''
  const depNouveauFichier = a0.proposition?.departement_nouveau ?? ''
  const activiteSure = act?.sur ? ACTIVITES_POSTE.find((v) => v.toLowerCase() === act.valeur.toLowerCase()) ?? '' : ''
  const choisirOption = (o: Option) => {
    setChoisi(o.id)
    const dim = o.id === 'creer' ? o.pour(a0)?.ajout?.dimension : undefined
    setComplement(dim === 'poste' ? activiteSure : dim === 'service' ? depFichier || (depNouveauFichier ? NOUVEAU_DEP : '') : '')
    if (dim === 'service' && !depFichier && depNouveauFichier) setNomDep(depNouveauFichier)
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
  return (
    <article className={`pb ${bloquant ? 'bloquant' : 'verifier'}`} aria-labelledby={`${id}-t`}>
      <div className="pb-tete">
        <h4 id={`${id}-t`}>{titre}<span className={`niveau ${bloquant ? 'bloquant' : 'verifier'}`}><span aria-hidden="true">{bloquant ? '⛔ ' : '⚠ '}</span>{bloquant ? 'Bloquant' : 'À vérifier'}</span></h4>
        <span className="rang">{deja > 0 ? `${pluriel(deja, 'ligne')} déjà traitée${deja > 1 ? 's' : ''} · ` : ''}{rang}</span>
      </div>
      {multi
        ? (
          <>
            <p className="phrase">{points.length > 1 ? `${points.length} lignes sont concernées.` : '1 ligne est concernée.'}</p>
            <ul className="indices">{points.map((a) => <li key={cle(a)}>{`Ligne ${a.ligne} : ${a.message}${rappel(a)}`}</li>)}</ul>
          </>
        )
        : <p className="phrase">{`${a0.message}${rappel(a0)}`}</p>}
      {revenu && <p className="champ-erreur" role="alert">La solution choisie ne règle pas ce point : choisissez-en une autre ou saisissez la valeur.</p>}
      {nums.length > 0 && (qs.every((q) => q.isSuccess)
        ? (
          <LigneFichier fleches numeros signalee={a0.ligne ?? nums[0]} cible={a0.colonne} restants={edition.restants} enCours={occupe}
            colonnes={nums.length > 1 ? [...new Set(donnees.flatMap((d) => Object.keys(d.montants)))] : undefined}
            coches={multi ? { cochees, sans, basculer: (n) => setCochees((s) => { const t = new Set(s); if (t.has(n)) t.delete(n); else t.add(n); return t }),
              toutes, basculerToutes: () => setCochees(new Set(toutes ? [] : points.map((a) => a.ligne!))) } : undefined}
            rangs={donnees.map((l) => ({
              num: l.ligne, l, points: tous.filter((x) => x.ligne === l.ligne), modifs: edition.lignes[l.ligne],
              onModifie: l.brut && !lectureSeule ? modifier(l.ligne, l.brut) : undefined, proposes: proposes(l.ligne),
            }))} />
        )
        : <p className="muted extrait-attente">{qs.some((q) => q.isPending) ? 'Chargement de la ligne…' : 'Ligne indisponible.'}</p>)}
      {!lectureSeule && opts.length === 0 && qs.every((q) => !q.isPending) && (
        <p className="phrase muted">Aucune solution possible dans l’écran : corrigez le fichier et déposez-le à nouveau.</p>
      )}
      {!lectureSeule && opts.length > 0 && (
        <div className="solution">
          <p className={reco ? 'propo' : 'propo aucune'}>
            {reco
              ? (multi ? `Proposition pour ${pluriel(nbReco, 'ligne')} sur ${points.length} : ${reco.libelle}.` : `Proposition : ${reco.libelle}.`)
              : 'Aucune proposition : choisissez une solution.'}
          </p>
          <fieldset className="options" disabled={occupe}>
            <legend>{multi ? 'Solution pour les lignes cochées' : 'Solution'}</legend>
            {opts.map((o) => (
              <div key={o.id}>
                <label className={o === reco ? 'opt reco' : 'opt'}>
                  <input type="radio" name={id} value={o.id} checked={choisi === o.id} onChange={() => choisirOption(o)} />
                  <span>{o.id === 'rattacher' ? `Rattacher « ${a0.valeur} » à` : o.extra === 'saisie' && valeursListe.length ? 'Remplacer par' : o.libelle}</span>
                  {o.extra === 'saisie' && (valeursListe.length
                    ? (
                      <select aria-label="Autre valeur" value={saisie} onChange={(e) => { setChoisi('saisie'); setSaisie(e.target.value) }}>
                        <option value="" disabled>Choisir…</option>
                        {valeursListe.map((v) => <option key={v} value={v}>{v}</option>)}
                      </select>
                    )
                    : (
                      <input type="text" size={16} value={saisie} aria-label="Autre valeur"
                        onFocus={() => setChoisi('saisie')} onChange={(e) => setSaisie(e.target.value)} />
                    ))}
                  {o.id === 'rattacher' && (
                    <select aria-label="Valeur de la liste" value={choisi === 'rattacher' ? complement : ''}
                      onChange={(e) => { setChoisi('rattacher'); setComplement(e.target.value) }}>
                      <option value="" disabled>Choisir…</option>
                      {listeRattache.map((v) => <option key={v} value={v}>{v}</option>)}
                    </select>
                  )}
                  {o === reco && <span className="badge-reco">Recommandé</span>}
                </label>
                {o.id === 'creer' && choisi === 'creer' && (
                  <div className="complement">
                    {ajout?.dimension === 'site' && (
                      <label>Type du nouveau site <span className="oblig">obligatoire</span>
                        <select value={complement} aria-required="true" onChange={(e) => setComplement(e.target.value)}>
                          <option value="" disabled>Choisir…</option>
                          {TYPES_SITE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </label>
                    )}
                    {ajout?.dimension === 'poste' && (
                      <label>Activité de l’emploi <span className="oblig">obligatoire</span>
                        <select value={complement} aria-required="true" onChange={(e) => setComplement(e.target.value)}>
                          <option value="" disabled>Choisir…</option>
                          {ACTIVITES_POSTE.map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                      </label>
                    )}
                    {ajout?.dimension === 'poste' && act && (
                      <p className="note">{`Les emplois ${act.departement ? `du département ${act.departement}` : 'de ce département'} sont à ${act.part} % en ${act.valeur}${act.sur ? ' : activité présélectionnée.' : '.'}`}</p>
                    )}
                    {ajout?.dimension === 'service' && (
                      <label>Département de rattachement {deps.length > 0 && <span className="oblig">obligatoire</span>}
                        <select value={complement} aria-required={deps.length > 0} onChange={(e) => setComplement(e.target.value)}>
                          {deps.length > 0 ? <option value="" disabled>Choisir…</option> : <option value="">Aucun (service sans département)</option>}
                          {deps.map((v) => <option key={v} value={v}>{v}</option>)}
                          <option value={NOUVEAU_DEP}>＋ Nouveau département…</option>
                        </select>
                      </label>
                    )}
                    {ajout?.dimension === 'service' && complement === NOUVEAU_DEP && (
                      <label>Nom du nouveau département <span className="oblig">obligatoire</span>
                        <input type="text" size={22} maxLength={a0.proposition?.longueur_max} value={nomDep} aria-required="true"
                          aria-describedby={`${id}-dep`} onChange={(e) => setNomDep(e.target.value)} />
                      </label>
                    )}
                    {ajout?.dimension === 'service' && complement === NOUVEAU_DEP && (
                      <p className="note" id={`${id}-dep`} role="status">{voisin.meme
                        ? `« ${voisin.meme} » existe déjà : le service y sera rattaché, aucun département n’est créé.`
                        : voisin.proche ? `Nom proche de « ${voisin.proche} » : vérifiez qu’il ne s’agit pas du même département.`
                          : depNouveauFichier && nomDep === depNouveauFichier ? 'Pré-rempli avec le département du fichier, absent de la liste.' : ''}</p>
                    )}
                    {ajout?.dimension === 'service' && (
                      <p className="note">{deps.length === 0 && complement !== NOUVEAU_DEP
                        ? 'Aucun département n’est défini : le service est créé sans département, sauf si vous en créez un.'
                        : `${depFichier && complement === depFichier ? 'Pré-rempli avec le département du fichier. ' : ''}Le service sera visible par les comptes qui voient tout ou ce département ; les comptes limités à certains services ne le verront que si vous le leur accordez.`}</p>
                    )}
                    <p className="note">{sansPoste
                      ? 'L’activité est enregistrée avec la paie ; « Annuler » la retire.'
                      : 'Créé seulement à l’intégration ; « Annuler » le retire.'}</p>
                  </div>
                )}
              </div>
            ))}
          </fieldset>
          {exclues.length > 0 && (
            <p className="note" role="status">{`Cette solution ne s’applique pas ${exclues.length > 1 ? 'aux lignes' : 'à la ligne'} ${enumerer(exclues.map((a) => a.ligne!))} : ${exclues.length > 1 ? 'elles restent' : 'elle reste'} à traiter.`}</p>
          )}
          <div className="solution-pied">
            {multi
              ? <span className="aide-coche">Les lignes traitées disparaissent ; les autres restent ici.</span>
              : <span />}
            <Bouton className="bouton-valider" disabled={!pret || occupe} onClick={valider}>
              {multi ? (nb === 1 ? 'Appliquer à la ligne cochée (1)' : `Appliquer aux lignes cochées (${nb})`) : 'Appliquer'}
            </Bouton>
          </div>
        </div>
      )}
    </article>
  )
}
