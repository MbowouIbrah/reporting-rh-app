import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { appliquerDecisions, lireLigne, simulerDecisions, type AnomalieLot, type Decisions, type LigneLot, type Lot } from '../../../api/saisie'
import { Bouton } from '../../../components/Kit'
import { MOIS, paieDe, valeurBrute } from '../../../lib/format'
import { ecrireCache, lireCache } from '../../../lib/cacheSession'
import ListeChoix, { ID_LISTE, idOption } from './ListeChoix'
import ControleGroupes, { TeteGroupe, type ItemGroupe } from './ControleGroupes'
import CartesAnomalie, { elaguer } from './CartesAnomalie'
import CorrectionsAuto from './CorrectionsAuto'
import Volet from './Volet'

type Niveau = 'corriger' | 'confirmer' | 'auto' | 'info'

const NIVEAUX: Record<Niveau, { libelle: string; ton?: 'ko' | 'attention' }> = {
  corriger: { libelle: 'À corriger', ton: 'ko' },
  confirmer: { libelle: 'À confirmer', ton: 'attention' },
  auto: { libelle: 'Corrigé automatiquement' },
  info: { libelle: 'Pour information' },
}

interface Groupe {
  id: string
  /** Rang dans l'ordre de priorité (1 à 6). */
  titre: string
  niveau: Niveau
  aide: string
  retenir: (a: AnomalieLot) => boolean
}

const codes = (...liste: string[]) => (a: AnomalieLot) => liste.includes(a.code)

/** Identifiant du groupe des données manquantes ou illisibles (erreurs bloquantes), pour l'ouvrir d'office. */
export const VOLET_ERREURS = 'donnees'

const IDENTITE = codes('NOM_PROCHE', 'NOM_INCOHERENT', 'NOM_SIMILAIRE', 'MATRICULE_DOUTEUX', 'MATRICULE_NUMERIQUE')
const MOUVEMENTS = codes('MUTATION', 'ENTREE', 'ABSENT', 'OUBLI_SIGNALE')
const REFERENTIELS = codes('REFERENTIEL_INCONNU', 'POSTE_NOUVEAU', 'POSTE_SANS_ACTIVITE')
const AUTOMATIQUES = codes('NORMALISE', 'TEXTE_CONVERTI', 'ENTETE_INCONNU', 'ENTETE_ALIAS', 'LIAISON_EXTERNE', 'LIGNES_IGNOREES',
  'CIVILITE_INCONNUE', 'COLONNE_EN_DOUBLE', 'ENCODAGE_LATIN1')
const DONNEES = codes('VALEUR_MANQUANTE', 'DOUBLON', 'LIGNE_TOTAL', 'SEPARATEUR_AMBIGU', 'NON_NUMERIQUE', 'MONTANT_HORS_BORNES',
  'ABSENCES_HORS_BORNES', 'ANNEE_INVALIDE', 'MATRICULE_ESPACE', 'TEXTE_TROP_LONG', 'CORRECTION_REFUSEE', 'SANS_MATRICULE')

/**
 * Groupes du contrôle de la paie, du plus important au moins important (étude du parcours paie §3.2 et §12).
 * Un point tombe dans le groupe de son code ; un point bloquant sans groupe va dans le 1, tout autre point dans le 5.
 */
const GROUPES: Groupe[] = [
  { id: VOLET_ERREURS, titre: 'Données manquantes ou illisibles', niveau: 'corriger',
    aide: 'Ces lignes ne peuvent pas être intégrées telles quelles.',
    retenir: (a) => !IDENTITE(a) && !MOUVEMENTS(a) && !REFERENTIELS(a) && (DONNEES(a) || a.gravite === 'bloquant') },
  { id: 'identite', titre: 'Identification des salariés', niveau: 'confirmer',
    aide: 'Vérifiez les salariés que le fichier écrit autrement que le registre du personnel.',
    retenir: IDENTITE },
  { id: 'mouvements', titre: 'Mouvements du personnel', niveau: 'confirmer',
    aide: 'Vérifiez les arrivées, départs et changements depuis le mois dernier.',
    retenir: MOUVEMENTS },
  { id: 'referentiels', titre: 'Valeurs inconnues de l’application', niveau: 'confirmer',
    aide: 'Dites quoi faire des emplois, sites et services que l’application ne connaît pas encore.',
    retenir: REFERENTIELS },
  { id: 'montants', titre: 'Contrôles de cohérence des montants', niveau: 'confirmer',
    aide: 'Vérifiez ces montants inhabituels : ils ne bloquent pas l’intégration.',
    retenir: (a) => !AUTOMATIQUES(a) },
  { id: 'auto', titre: 'Corrections automatiques appliquées', niveau: 'auto',
    aide: 'Rien à faire. Refusez une correction pour traiter ses cas vous-même.',
    retenir: () => true },
]

/** Noms des groupes, pour les montrer avant la lecture du fichier. */
export const GROUPES_CONTROLE = GROUPES.map(({ id, titre }) => ({ id, titre }))

const groupeDe = (a: AnomalieLot) => GROUPES.find((g) => g.retenir(a))!

/** Point qui attend une décision : on n'avance pas tant qu'il reste sans solution. */
export function aConfirmer(a: AnomalieLot) {
  return a.gravite !== 'bloquant' && groupeDe(a).niveau !== 'auto' && decisions(a) !== null
}

/** Point qui demande une action : erreur bloquante ou décision attendue. */
const aTraiter = (a: AnomalieLot) => a.gravite === 'bloquant' || aConfirmer(a)

/** Groupes non vides, dans l'ordre de priorité. */
export function repartir(anomalies: AnomalieLot[]) {
  const lignes = new Map(GROUPES.map((g) => [g.id, [] as AnomalieLot[]]))
  for (const a of anomalies) lignes.get(groupeDe(a).id)!.push(a)
  return GROUPES.map((g) => ({ ...g, lignes: lignes.get(g.id)! })).filter((g) => g.lignes.length > 0)
}

/** Premier groupe qui a quelque chose à traiter (sinon le premier groupe). */
export function groupeAOuvrir(anomalies: AnomalieLot[]) {
  const gs = repartir(anomalies)
  return (gs.find((g) => g.lignes.some(aTraiter)) ?? gs[0])?.id
}

interface Props {
  anomalies: AnomalieLot[]
  /** Lot importé : permet de rouvrir la ligne du fichier. Absent pour une saisie en grille. */
  lotId?: number
  /** Lot renvoyé après l'enregistrement des corrections (contrôles relancés). */
  onLot?: (lot: Lot) => void
  /** Nombre de changements pas encore enregistrés. */
  onAttente?: (n: number) => void
  /** Numéro de ligne du fichier : sans objet pour une saisie en grille. */
  afficherLigne: boolean
  /** Volet ouvert, partagé avec le reste de l'aperçu : un seul à la fois. */
  ouvert: string | null
  onOuvrir: (id: string) => void
  /** Pied de l'écran où placer « Annuler (n modifications) » et « Enregistrer ». */
  pied?: HTMLElement | null
  /** Écran de vérification : rien ne se modifie, on revient à l'étape précédente pour corriger. */
  lectureSeule?: boolean
  /** « groupes » : liste des groupes à gauche, détail du groupe ouvert à droite (contrôle de la paie). */
  disposition?: 'volets' | 'groupes'
  /** Contrôle de la paie : « Intégrer la paie de <mois> » enregistre les changements en attente, puis passe à
   *  l'intégration (lot relu, ou celui déjà ouvert s'il n'y avait rien à enregistrer). */
  onIntegrer?: (lot?: Lot) => void
  /** Mois de paie du fichier, en clair (« août 2026 »). */
  mois?: string | null
  /** Statut du lot vu par le serveur (aucun bloquant) : la liste des points peut être coupée, il fait foi. */
  pret?: boolean
}

export const cle = (a: { ligne: number | null; colonne: string | null; code: string }) => `${a.ligne}|${a.colonne}|${a.code}`
/** Codes dont la solution vaut pour toutes les lignes qui portent la valeur (emploi, site, service inconnu). */
export const PAR_VALEUR = ['REFERENTIEL_INCONNU', 'POSTE_NOUVEAU', 'POSTE_SANS_ACTIVITE']
type PointServeur = { ligne: number | null; colonne: string | null; code: string; valeur?: string | null }
/**
 * Points vérifiés, recalés sur les points connus : un point « par valeur » est la valeur, pas sa 1re ligne.
 * Ex. « Commercial » remplacé par « Chauffeur » : le point de Chauffeur passe à la ligne de Commercial,
 * il reste pourtant le point de Chauffeur (et celui de Commercial est réglé).
 */
export function recaler<T extends PointServeur>(verifies: T[], connus: PointServeur[]): T[] {
  const parValeur = new Map(connus.filter((a) => PAR_VALEUR.includes(a.code) && a.valeur != null)
    .map((a) => [`${a.code}|${a.colonne}|${a.valeur}`, a.ligne]))
  return verifies.map((a) => {
    const ligne = PAR_VALEUR.includes(a.code) && a.valeur != null ? parValeur.get(`${a.code}|${a.colonne}|${a.valeur}`) : undefined
    return ligne === undefined ? a : { ...a, ligne }
  })
}
/** Point sans ligne (salarié absent du fichier) : « |colonne », comme côté serveur. */
export const cellule = (a: AnomalieLot) => `${a.ligne ?? ''}|${a.colonne ?? ''}`

/** Changements en attente jusqu'à « Enregistrer » : cellules saisies, solution choisie par point, valeurs ignorées. */
export interface Plan {
  modifs: Record<number, Record<string, string | null>>
  choix: Record<string, { index: number; decision: Decision; ligne: number }>
  /** Type de chaque nouveau site, par nom de site. */
  typeSite: Record<string, string>
  /** Activité de chaque poste créé ou classé, par nom de poste. */
  activitePoste: Record<string, string>
  /** Département de chaque service créé, par nom de service. */
  departementService: Record<string, string>
  /** « ligne|colonne » : cellule laissée vide, point accepté. */
  ignores: string[]
  /** Valeur connue choisie pour chaque valeur rattachée, par « dimension|valeur ». */
  rattache: Record<string, string>
  /** Solutions appliquées depuis les cartes, une entrée par application (liste des anomalies traitées, « Annuler »). */
  journal: Entree[]
}

/** Une application de solution : points réglés et solution, en clair. */
export interface Entree { n: number; libelle: string; points: AnomalieLot[] }

const VIDE: Plan = { modifs: {}, choix: {}, typeSite: {}, activitePoste: {}, departementService: {}, ignores: [], rattache: {}, journal: [] }

function nombre(p: Plan) {
  return Object.keys(p.choix).length + p.ignores.length
    + Object.values(p.modifs).reduce((n, m) => n + Object.keys(m).length, 0)
}

/** Corps envoyé au serveur : valeurs par ligne (choix, puis saisies, puis cellules ignorées vidées). */
function corps(p: Plan): Decisions {
  const lignes: Decisions['lignes'] = {}
  const ajouts = new Map<string, Decisions['ajouts'][number]>()
  const retirees = new Set<number>()
  const acceptes: string[] = []
  const alias: NonNullable<Decisions['alias']> = []
  for (const { decision: d, ligne } of Object.values(p.choix)) {
    if (d.accepter) acceptes.push(d.accepter)
    if (d.valeurs) lignes[ligne] = { ...lignes[ligne], ...d.valeurs }
    for (const [n, v] of Object.entries(d.parLigne ?? {})) lignes[+n] = { ...lignes[+n], ...v }
    if (d.ajout) {
      const typeSite = d.ajout.dimension === 'site' ? p.typeSite[d.ajout.valeur] ?? null : null
      const activite = d.ajout.dimension === 'poste' ? { activite: p.activitePoste[d.ajout.valeur] ?? null } : {}
      // Département hors de la liste proposée : « Nouveau département », créé à l'intégration.
      const dep = d.ajout.dimension === 'service' ? p.departementService[d.ajout.valeur] || null : null
      const departement = d.ajout.dimension === 'service'
        ? { departement: dep, ...(dep && !(d.ajout.departements ?? []).includes(dep) ? { departement_nouveau: true } : {}) } : {}
      const { dimension, valeur } = d.ajout
      ajouts.set(`${dimension}|${valeur}`, { dimension, valeur, type_site: typeSite, ...activite, ...departement })
    }
    d.retirer?.forEach((n) => retirees.add(n))
    const r = d.rattacher
    const cible = r && p.rattache[`${r.dimension}|${r.valeur}`]
    if (r && cible) {
      alias.push({ dimension: r.dimension, valeur: r.valeur, cible })
      for (const n of r.lignes) lignes[n] = { ...lignes[n], [r.colonne]: cible }
    }
  }
  for (const [n, m] of Object.entries(p.modifs)) lignes[+n] = { ...lignes[+n], ...m }
  for (const i of p.ignores) {
    const [n, col] = i.split('|')
    lignes[+n] = { ...lignes[+n], [col]: null }
  }
  for (const n of retirees) delete lignes[n]
  return { lignes, ajouts: [...ajouts.values()], retirees: [...retirees], ignores: [...p.ignores, ...acceptes], alias }
}

/** Ce que le détail d'un point lit et change dans le plan commun. */
export interface Edition {
  plan: Plan
  lignes: Decisions['lignes']
  /** Clés des points encore présents (après vérification des changements en attente). */
  restants: Set<string>
  occupe: boolean
  setPlan: (f: (p: Plan) => Plan) => void
  lectureSeule?: boolean
}

/** Points regroupés par nature et par niveau (à corriger, à confirmer, corrigé automatiquement). */
export default function PointsAttention({ anomalies, lotId, onLot, onAttente, afficherLigne, ouvert, onOuvrir, pied, lectureSeule, disposition = 'volets', onIntegrer, mois, pret }: Props) {
  // Choix en cours gardés par lot le temps de la session : quitter le contrôle (autre fichier reçu,
  // « Garder » le fichier en cours) puis y revenir ne perd rien de ce qui n'est pas encore enregistré.
  const planDe = (id?: number | null) => (id != null && !lectureSeule && lireCache<Plan>(`plan-lot:${id}`)) || VIDE
  const [plan, setPlan] = useState<Plan>(() => planDe(lotId))
  const [planLot, setPlanLot] = useState(lotId)
  if (planLot !== lotId) { setPlanLot(lotId); setPlan(planDe(lotId)) }
  useEffect(() => { if (planLot != null && !lectureSeule) ecrireCache(`plan-lot:${planLot}`, nombre(plan) || plan.journal.length ? plan : null) }, [plan, planLot, lectureSeule])
  // Après « Intégrer » sans intégration : points apparus à la vérification (sans carte encore), ou paie
  // encore bloquée. On enregistre et on reste pour les montrer.
  const [avis, setAvis] = useState<string | null>(null)
  useEffect(() => { setAvis(null) }, [lotId])
  // Garde synchrone : un double clic n'envoie pas deux enregistrements (isPending arrive au rendu suivant).
  const envoiEnCours = useRef(false)
  const qc = useQueryClient()
  // Un point réglé reste affiché (en vert) : la liste ne bouge pas sous les yeux.
  const memoire = useRef<{ lot?: number; points: Map<string, AnomalieLot> }>({ lot: lotId, points: new Map() })
  if (memoire.current.lot !== lotId) memoire.current = { lot: lotId, points: new Map() }
  const vus = new Map<string, number>()
  for (const a of anomalies) {
    const k = cle(a)
    vus.set(k, (vus.get(k) ?? 0) + 1)
    memoire.current.points.set(`${k}#${vus.get(k)}`, a)
  }
  const tous = lotId != null ? [...memoire.current.points.values()] : anomalies
  const n = nombre(plan)
  const envoi = n > 0 ? corps(plan) : null
  // Vérification des changements en attente, un instant après la dernière saisie.
  const texte = JSON.stringify(envoi)
  const [verifie, setVerifie] = useState<Decisions | null>(null)
  const simulation = useQuery({
    queryKey: ['saisie', 'simulation', lotId, verifie], queryFn: () => simulerDecisions(lotId!, verifie!),
    enabled: lotId != null && verifie != null, placeholderData: keepPreviousData, retry: false,
  })
  // Une seule vérification à la fois : le serveur met plusieurs secondes, des saisies rapides les
  // empileraient. La suivante part avec le dernier état dès que la précédente est revenue.
  const enVol = simulation.isFetching
  useEffect(() => {
    if (enVol) return
    const t = window.setTimeout(() => setVerifie(JSON.parse(texte)), 300)
    return () => window.clearTimeout(t)
  }, [texte, enVol])
  // `integrer` : « Intégrer la paie » ; sinon enregistrement seul (refus d'une correction automatique).
  const enregistrer = useMutation({
    mutationFn: (v: { corps: Decisions; integrer?: boolean }) => appliquerDecisions(lotId!, v.corps),
    onSuccess: async (lot, v) => {
      const integrer = v.integrer && lot.statut === 'pret' && onIntegrer
      if (v.integrer && lot.statut !== 'pret') {
        setAvis('Vos corrections sont enregistrées, mais la paie reste bloquée : traitez les points en rouge, puis cliquez de nouveau sur « Intégrer ».')
      }
      if (!integrer) onLot?.(lot)
      // Points relus avant de vider le plan : ceux réglés passent au vert sans repasser par le rouge.
      await qc.invalidateQueries({ queryKey: ['saisie'], predicate: (q) => q.queryKey[1] !== 'simulation' })
      setPlan(VIDE)
      if (integrer) integrer(lot)
    },
    onError: () => setAvis(null),
    onSettled: () => { envoiEnCours.current = false },
  })
  /** Enregistrement protégé du double clic ; `apres` : succès ou échec propres à l'appel. */
  const envoyer = (v: { corps: Decisions; integrer?: boolean }, apres?: { onSuccess?: () => void; onError?: () => void }) => {
    if (envoiEnCours.current) return
    envoiEnCours.current = true
    enregistrer.mutate(v, apres)
  }
  useEffect(() => { onAttente?.(n) }, [n, onAttente])
  const verifies = simulation.data ? recaler(simulation.data.anomalies, anomalies) : undefined
  const restants = new Set((envoi && verifies ? verifies : anomalies).map(cle))
  const occupe = enregistrer.isPending
  const sansType = envoi?.ajouts.some((a) => a.dimension === 'site' && !a.type_site) ?? false
  const sansActivite = envoi?.ajouts.some((a) => a.dimension === 'poste' && !a.activite) ?? false
  // Service créé : département obligatoire dès que la liste des départements n'est pas vide (§16).
  const sansDepartement = Object.values(plan.choix).some(({ decision: { ajout: a } }) =>
    a?.dimension === 'service' && (a.departements?.length ?? 0) > 0 && !plan.departementService[a.valeur])
  const sansCible = Object.values(plan.choix).some(({ decision: { rattacher: r } }) => r && !plan.rattache[`${r.dimension}|${r.valeur}`])
  const edition: Edition = { plan, lignes: envoi?.lignes ?? {}, restants, occupe, setPlan, lectureSeule }
  // Changements pas encore vérifiés par le serveur : une carte appliquée reste hors de la liste en attendant.
  // Vérification en erreur : les cartes restent affichées, le message d'erreur est dans le pied.
  const enAttente = envoi != null && !simulation.error && (texte !== JSON.stringify(verifie) || simulation.isFetching || !simulation.data)
  const erreur = enregistrer.error ?? (envoi ? simulation.error : null)
  // Barre des corrections : dans le pied de l'écran quand il est fourni, sinon sous les volets.
  const etat = n > 0 ? (sansType ? 'Choisir le type du nouveau site' : sansActivite ? 'Choisir l’activité de l’emploi'
    : sansDepartement ? 'Choisir le département du nouveau service'
    : envoi && simulation.isFetching ? 'Vérification…' : null) : null
  // Texte visible de la barre ; l'annonce passe par une région toujours montée (disposition volets, plus bas).
  const barre = lotId != null && afficherLigne && !lectureSeule && (n > 0 || erreur) ? (
    <span className="corrections-pied">
      <span className="muted" aria-hidden="true">{etat}</span>
      {erreur && <span className="champ-erreur" role="alert">{erreur.message}</span>}
      {n > 0 && <Bouton variante="secondaire" className="bouton-annuler" disabled={occupe} onClick={() => setPlan(() => VIDE)}>{`Annuler (${n} modification${n > 1 ? 's' : ''})`}</Bouton>}
      {n > 0 && (
        <Bouton disabled={occupe || sansType || sansActivite || sansDepartement || sansCible} onClick={() => envoyer({ corps: envoi! })}>
          {occupe ? 'Enregistrement…' : 'Enregistrer'}
        </Bouton>
      )}
    </span>
  ) : null
  const groupes = repartir(tous)
  const contenu = (g: (typeof groupes)[number], ton: 'ko' | 'attention' | undefined) => (
    <>
      {g.id === 'auto' && lotId != null && afficherLigne && !lectureSeule
        && g.lignes.some((a) => CODES_AUTO.includes(a.code) && restants.has(cle(a)) && !plan.choix[cle(a)]) && (
        <p className="actions-volet">
          <Bouton variante="secondaire" disabled={occupe} onClick={() => setPlan((p) => toutConserver(g.lignes, p))}>Tout conserver</Bouton>
        </p>
      )}
      <Tableau lignes={g.lignes} tous={tous} lotId={lotId} afficherLigne={afficherLigne}
        ton={ton} edition={lotId != null ? edition : undefined} />
    </>
  )
  const portail = barre && (pied ? createPortal(barre, pied) : barre)
  // Ton d'un groupe : rouge tant qu'il garde une erreur bloquante, sinon celui de son niveau.
  const tonDe = (g: (typeof groupes)[number]) =>
    g.lignes.some((a) => a.gravite === 'bloquant' && restants.has(cle(a))) ? 'ko' as const : NIVEAUX[g.niveau].ton

  if (disposition === 'groupes') {
    const suivis = tous.filter(aTraiter)
    const faits = suivis.filter((a) => !restants.has(cle(a))).length
    const bloquants = suivis.filter((a) => a.gravite === 'bloquant' && restants.has(cle(a))).length
    const items: ItemGroupe[] = groupes.map((g) => {
      const reste = g.lignes.filter((a) => aTraiter(a) && restants.has(cle(a))).length
      // Points sans décision possible (pour information) : comptés en gris, jamais « Traité ».
      const presents = g.lignes.filter((a) => restants.has(cle(a))).length
      return {
        id: g.id, titre: g.titre,
        compte: reste > 0 ? { texte: `${reste} à régler`, ton: tonDe(g) === 'ko' ? 'ko' : 'attention' }
          : g.niveau === 'auto' || presents > 0 ? { texte: String(presents), ton: 'info' }
          : { texte: '✓ Réglé', ton: 'ok' },
      }
    })
    const actif = groupes.find((g) => g.id === ouvert) ?? groupes[0]
    const i = groupes.indexOf(actif)
    const suivant = groupes[i + 1]
    const resteDe = (g: (typeof groupes)[number]) => g.lignes.filter((a) => aTraiter(a) && restants.has(cle(a))).length
    // Groupe fini : on propose le suivant seulement s'il reste quelque chose à y régler.
    const termine = actif && actif.niveau !== 'auto' && resteDe(actif) === 0 && suivant != null && resteDe(suivant) > 0
    // Bloquants vus par le serveur, changements en attente compris (un point nouveau n'a pas encore de carte).
    // Sans changement en attente, le statut du lot fait foi : la liste lue peut être coupée.
    const bloquantsServeur = (envoi && simulation.data ? simulation.data.anomalies : anomalies).filter((a) => a.gravite === 'bloquant').length
    const bloque = envoi ? bloquantsServeur > 0 : pret === false || bloquantsServeur > 0
    const modifiable = lotId != null && afficherLigne && !lectureSeule
    // Seul endroit qui dit où en est la paie (en tête de la colonne des groupes).
    const reste = suivis.length - faits
    const pl = (n: number) => (n > 1 ? 's' : '')
    const nbBloq = bloquants || bloquantsServeur
    const etatPaie = bloque
      ? { ton: 'ko' as const, texte: nbBloq > 0 ? `Paie bloquée : encore ${nbBloq} point${pl(nbBloq)} à régler.` : 'Paie bloquée : contrôle à reprendre.' }
      : { ton: 'ok' as const, texte: reste > 0 ? `Paie prête : ${reste} point${pl(reste)} à vérifier.` : 'Paie prête à intégrer.' }
    const attente = sansType ? 'Choisir le type du nouveau site' : sansActivite ? 'Choisir l’activité de l’emploi'
      : sansDepartement ? 'Choisir le département du nouveau service' : sansCible ? 'Choisir la valeur de rattachement' : enAttente ? 'Vérification…' : null
    // Enregistrer (« Intégrer », « Refuser ») : impossible tant que la vérification attend ou a échoué.
    const verrou = occupe || attente != null || (envoi != null && simulation.error != null)
    const integrer = modifiable && onIntegrer ? (
      <>
        {/* Régions annoncées toujours montées : seul leur contenu change (annonce fiable). */}
        <span className="muted" role="status">{attente}</span>
        <span className="champ-erreur" role="status">{!occupe && avis}</span>
        {erreur && <span className="champ-erreur" role="alert">{erreur.message}</span>}
        {/* Bloquants nouveaux, nés des changements en attente (oubli signalé…) : sans carte tant que rien
            n'est enregistré. « Intégrer » reste possible : il enregistre, n'intègre pas et les montre. */}
        <Bouton disabled={verrou || (envoi ? bloquants > 0 : bloque)}
          onClick={() => {
            setAvis(null)
            if (!envoi) return onIntegrer()
            // Points nouveaux qui demandent une action (pas les simples informations ni les corrections d'office).
            // Un point vérifié n'a pas de proposition : une mutation demande pourtant toujours une décision.
            const connus = new Set(tous.map(cle))
            const nouveaux = (verifies ?? [])
              .filter((a) => !connus.has(cle(a)) && (a.code === 'MUTATION' && a.ligne != null
                || aTraiter({ ...a, valeur: a.valeur ?? null } as AnomalieLot))).length
            if (nouveaux > 0) {
              setAvis(`Vos corrections ont fait apparaître ${nouveaux > 1 ? `${nouveaux} nouveaux points` : 'un nouveau point'} : ${nouveaux > 1 ? 'ils sont ajoutés' : 'il est ajouté'} aux groupes. Vérifiez, puis cliquez de nouveau sur « Intégrer ».`)
            }
            envoyer({ corps: envoi, integrer: nouveaux === 0 })
          }}>
          {occupe ? 'Intégration…' : `Intégrer ${paieDe(mois)}`}
        </Bouton>
      </>
    ) : null
    // Refus d'un type de correction automatique : enregistré aussitôt (avec les changements en attente), pour
    // que les cas apparaissent au groupe 1 avec leur carte. En échec, le plan d'avant le refus revient.
    const refuser = (points: AnomalieLot[], fait: () => void) => {
      if (verrou || envoiEnCours.current) return
      const avant = plan
      const choix = { ...plan.choix }
      for (const a of points) {
        const d = decisions(a)?.choix[1]
        if (d && a.ligne != null) choix[cle(a)] = { index: 1, decision: d, ligne: a.ligne }
      }
      const p2 = { ...plan, choix }
      setPlan(p2)
      envoyer({ corps: corps(p2) }, { onSuccess: fait, onError: () => setPlan(avant) })
    }
    return (
      <ControleGroupes items={items} actif={actif?.id} onChoisir={onOuvrir} etat={etatPaie}
        progression={{ faits, total: suivis.length }} action={integrer}>
        {actif && (
          <>
            {actif.niveau !== 'auto' && lotId != null && afficherLigne
              ? <CartesAnomalie key={actif.id} tete={{ titre: actif.titre, aide: actif.aide }} points={actif.lignes} tous={tous} lotId={lotId} edition={edition} enAttente={enAttente}
                enregistres={new Set(anomalies.map(cle))} verifiable={!simulation.error} />
              : actif.niveau === 'auto' && modifiable
                ? <CorrectionsAuto key={actif.id} tete={{ titre: actif.titre, aide: actif.aide }} points={actif.lignes}
                  restants={restants} occupe={verrou} onRefuser={refuser} onGroupe1={() => onOuvrir(VOLET_ERREURS)} />
                : <><TeteGroupe titre={actif.titre} aide={actif.aide} />{contenu(actif, tonDe(actif))}</>}
            {termine && (
              <p className="fin-groupe">
                <span>✓ Ce groupe est réglé.</span>
                <Bouton variante="secondaire" onClick={() => onOuvrir(suivant.id)}>{`Passer à : ${suivant.titre} →`}</Bouton>
              </p>
            )}
          </>
        )}
        {!integrer && portail}
      </ControleGroupes>
    )
  }
  return (
    <>
      {groupes.map((g) => {
        const reste = g.lignes.filter((a) => restants.has(cle(a))).length
        return (
          <Volet key={g.id} titre={g.titre} valeur={reste} ton={reste === 0 ? 'ok' : tonDe(g)}
            resume={<><span className="volet-niveau">{NIVEAUX[g.niveau].libelle}</span> : {g.aide}</>}
            ouvert={ouvert === g.id} onOuvrir={() => onOuvrir(g.id)}>
            {contenu(g, tonDe(g))}
          </Volet>
        )
      })}
      {lotId != null && afficherLigne && !lectureSeule && <span className="sr-only" role="status">{etat}</span>}
      {portail}
    </>
  )
}

const ancrable = (a: AnomalieLot) => a.ligne != null && !a.code.startsWith('ENTETE_') && a.code !== 'LIGNES_IGNOREES'

function employe(a: AnomalieLot) {
  return [a.matricule, a.nom].filter(Boolean).join(' · ')
}

interface TableauProps {
  lignes: AnomalieLot[]
  tous: AnomalieLot[]
  lotId?: number
  afficherLigne: boolean
  /** Couleur de la bordure du détail déplié : celle du niveau du volet. */
  ton?: 'ko' | 'attention'
  /** Absent : saisie en grille, rien à corriger ici. */
  edition?: Edition
}

function Tableau({ lignes, tous, lotId, afficherLigne, ton, edition }: TableauProps) {
  const [deplie, setDeplie] = useState<string | null>(null)
  const table = useRef<HTMLTableElement>(null)
  // Ligne dépliée placée juste sous l'en-tête figé : son détail et les lignes suivantes restent visibles.
  useEffect(() => {
    const tr = deplie && table.current?.querySelector<HTMLElement>('tr[data-ouvert]')
    if (!tr) return
    tr.style.scrollMarginTop = `${table.current!.tHead?.offsetHeight ?? 0}px`
    const doux = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    tr.scrollIntoView?.({ block: 'start', behavior: doux ? 'smooth' : 'auto' })
    // Le détail se charge après coup et agrandit le volet : la ligne est replacée quand il arrive.
    if (typeof ResizeObserver === 'undefined') return
    let premier = true
    const suivi = new ResizeObserver(() => {
      if (premier) { premier = false; return }
      tr.scrollIntoView?.({ block: 'start', behavior: doux ? 'smooth' : 'auto' })
    })
    suivi.observe(table.current!)
    const fin = window.setTimeout(() => suivi.disconnect(), 2000)
    return () => { suivi.disconnect(); window.clearTimeout(fin) }
  }, [deplie])
  return (
    <table ref={table} className={ton ? `dense points bord-${ton}` : 'dense points'}>
      <thead>
        <tr>
          {afficherLigne && <th scope="col" className="num">Ligne</th>}
          <th scope="col">Employé</th>
          <th scope="col">Colonne</th>
          <th scope="col">Valeur</th>
          <th scope="col">Détail</th>
        </tr>
      </thead>
      <tbody>
        {lignes.map((a, i) => {
          const k = `${cle(a)}|${i}`
          const depliable = afficherLigne && lotId != null && edition != null && ancrable(a)
          const ouvert = depliable && deplie === k
          const regle = edition != null && !edition.restants.has(cle(a))
          return (
            <Fragment key={k}>
              {/* Toute la ligne ouvre le détail ; le bouton ▸ reçoit le clic au clavier (il remonte jusqu'à la ligne). */}
              <tr className={[depliable && 'depliable', regle && 'point-regle'].filter(Boolean).join(' ') || undefined}
                data-ouvert={ouvert || undefined}
                onClick={depliable ? () => setDeplie(ouvert ? null : k) : undefined}>
                {afficherLigne && (
                  <td className={ouvert ? 'num ouvert' : 'num'}>
                    {depliable ? (
                      <button type="button" className="deplier" aria-expanded={ouvert} aria-label={`Détail de la ligne ${a.ligne}`}>
                        <span aria-hidden="true">{ouvert ? '▾' : '▸'}</span> {a.ligne}
                      </button>
                    ) : (a.ligne ?? '')}
                  </td>
                )}
                <td>{employe(a)}</td>
                <td>{a.colonne}</td>
                <td>{a.valeur}</td>
                <td>{regle && <span className="regle">Réglé · </span>}{a.message}</td>
              </tr>
              {ouvert && (
                <DetailLigne lotId={lotId!} num={a.ligne!} cible={a.colonne} point={a} edition={edition}
                  points={tous} />
              )}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}

const ATTRIBUTS: [string, (l: LigneLot) => string | null][] = [
  ['ANNÉE', (l) => l.annee?.toString() ?? null],
  ['MOIS', (l) => (l.mois ? MOIS[l.mois - 1] : null)],
  ['MATRICULE', (l) => l.matricule],
  ['Noms', (l) => l.nom],
  ['Poste', (l) => l.poste],
  ['Type Contrat', (l) => l.type_contrat],
  ['Activité', (l) => l.activite],
  ['Site', (l) => l.site],
  ['Service', (l) => l.service],
]

/** ANNÉE, MOIS, MATRICULE, Noms restent visibles pendant le défilement. */
const FIGEES = 4
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ') || undefined
const sansAccents = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

interface DetailProps {
  lotId: number
  num: number
  cible: string | null
  /** Point déplié : les décisions proposées dépendent de son code. */
  point: AnomalieLot
  /** Points du lot : cellule rouge ou orange tant que le point reste, verte une fois réglé. */
  points: AnomalieLot[]
  edition: Edition
}

/** Liste de valeurs où ajouter une valeur inconnue, selon la colonne. */
const LISTES: Record<string, { dimension: string; pluriel: string }> = {
  Site: { dimension: 'site', pluriel: 'sites' },
  Service: { dimension: 'service', pluriel: 'services' },
  'Activité': { dimension: 'activite', pluriel: 'activités' },
  'Type Contrat': { dimension: 'type_contrat', pluriel: 'types de contrat' },
  Poste: { dimension: 'poste', pluriel: 'postes' },
}

/** Complément du verbe « Créer », selon la colonne. */
const CREER: Record<string, string> = { Site: 'le site', Service: 'le service', 'Activité': 'l’activité', 'Type Contrat': 'le type de contrat', Poste: 'l’emploi' }

export const TYPES_SITE = [['agence', 'Agence'], ['deporte', 'Site déporté'], ['principal', 'Siège / principal']]
export const ACTIVITES_POSTE = ['Front office', 'Back Office']

/** Décision possible sur un point : ce qu'elle change dans la ligne, ajoute à une liste ou retire du lot. */
export interface Decision {
  libelle: string
  valeurs?: Record<string, string | null>
  /** Valeur à créer ; service : départements où le rattacher (choix obligatoire si la liste n'est pas vide). */
  ajout?: { dimension: string; valeur: string; departements?: string[] }
  retirer?: number[]
  /** « ligne|colonne » : valeur du fichier gardée, point accepté sans rien changer. */
  accepter?: string
  /** Valeur du fichier gardée comme autre nom d'une valeur connue, choisie dans une liste. */
  rattacher?: { dimension: string; valeur: string; colonne: string; lignes: number[] }
  /** Valeurs posées sur d'autres lignes (toutes celles du même employé). */
  parLigne?: Record<number, Record<string, string | null>>
  /** Nature de la solution : la même sur chaque ligne d'une carte qui en regroupe plusieurs. */
  sorte?: string
  /** Solution tirée des données (mois précédent, valeur proche, lecture devinée…) : recommandée. */
  propose?: boolean
}

/** Mêmes valeurs sur chaque ligne de l'employé. */
function partout(lignes: number[], v: Record<string, string>) {
  return Object.fromEntries(lignes.map((n) => [n, v]))
}

/** Noms et matricules : la décision vaut pour toutes les lignes du même matricule. */
function decisionsNoms(point: AnomalieLot): { question: string; choix: Decision[] } | null {
  const prop = point.proposition
  const n = point.ligne
  if (n == null) return null
  const lignes = prop?.lignes?.length ? prop.lignes : [n]
  const emp = prop?.employe
  if (point.code === 'MATRICULE_DOUTEUX' && emp) {
    return {
      question: `Matricule « ${point.valeur} » inconnu : qui est-ce ?`,
      choix: [{ libelle: `Rattacher à ${emp.matricule} — ${emp.nom}`, sorte: 'employe', propose: true,
        parLigne: partout(lignes, { MATRICULE: emp.matricule }) },
      { libelle: `Créer un nouveau salarié avec le matricule « ${point.valeur} »`, sorte: 'confirmer', accepter: `${n}|MATRICULE` }],
    }
  }
  if (point.code === 'NOM_SIMILAIRE' && emp) {
    return {
      question: `Nom proche de ${emp.nom} (${emp.matricule}) : même personne ?`,
      choix: [{ libelle: `Rattacher à ${emp.matricule} — ${emp.nom}`, sorte: 'employe', propose: true,
        parLigne: partout(lignes, { MATRICULE: emp.matricule, Noms: emp.nom }) },
      { libelle: 'Confirmer : personne différente', sorte: 'confirmer', accepter: `${n}|Noms` }],
    }
  }
  if ((point.code === 'NOM_PROCHE' || point.code === 'NOM_INCOHERENT') && prop?.noms?.length) {
    const reg = prop.enregistre
    const garder: Decision[] = reg ? [{ libelle: `Remplacer par le nom enregistré « ${reg} »`, sorte: 'enregistre', propose: true, parLigne: partout(lignes, { Noms: reg }) }] : []
    return {
      question: reg ? `Nom différent de celui enregistré (« ${reg} ») : lequel garder ?` : 'Noms différents selon les lignes : lequel garder ?',
      choix: [...garder, ...prop.noms.map((nom, i) => ({
        libelle: reg ? `Confirmer le nouveau nom « ${nom} »` : `Remplacer par « ${nom} » sur toutes les lignes`, sorte: `nom#${i}`,
        parLigne: partout(lignes, { Noms: nom }), accepter: `${n}|Noms` }))],
    }
  }
  if (point.code === 'MATRICULE_NUMERIQUE' && point.valeur) {
    return { question: `Matricule « ${point.valeur} » : que faire ?`, choix: [{ libelle: `Confirmer le matricule « ${point.valeur} »`, sorte: 'confirmer', accepter: `${n}|MATRICULE` }] }
  }
  return null
}

/** Entrée, absent, oubli signalé (§14) : avertissements acceptés ; l'oubli (« !|matricule ») rend le fichier non intégrable. */
function decisionsMouvement(point: AnomalieLot): { question: string; choix: Decision[] } | null {
  const mois = point.valeur ?? 'ce mois'
  if (point.code === 'ENTREE' && point.ligne != null) {
    return { question: 'Nouveau salarié : entrée ?', choix: [{ libelle: `Confirmer l’entrée en ${mois}`, sorte: 'entree', propose: true, accepter: `${point.ligne}|${point.colonne}` }] }
  }
  const sortie: Decision = { libelle: `Confirmer la sortie en ${mois}`, sorte: 'sortie', accepter: `|${point.colonne}` }
  if (point.code === 'ABSENT' && point.colonne) {
    // Plus de 10 % d'absents (fichier qui semble incomplet) ou lignes illisibles qui le concernent peut-être :
    // la sortie n'est plus proposée d'office.
    return {
      question: 'Sortie ou oubli ?',
      choix: [{ ...sortie, propose: !point.proposition?.incomplet && !point.proposition?.incertain },
        { libelle: 'Signaler un oubli : le fichier est incomplet', sorte: 'oubli', accepter: `!|${point.colonne}` }],
    }
  }
  if (point.code === 'OUBLI_SIGNALE' && point.colonne) {
    return { question: 'Fichier incomplet', choix: [{ ...sortie, libelle: `Confirmer finalement la sortie en ${mois}` }] }
  }
  return null
}

/** Valeurs corrigées d'office : « Conserver » ou « Refuser » (la cellule passe alors en erreur à corriger). */
export const CODES_AUTO = ['NORMALISE', 'TEXTE_CONVERTI']

/** Contrôles de vraisemblance : [décision qui garde la valeur du fichier, question]. */
const CONFIRMER: Record<string, [string, string]> = {
  PERIODE_ISOLEE: ['Confirmer la période', 'Mois différent du reste du fichier : que faire ?'],
  MONTANT_X10: ['Confirmer le montant', 'Montant inhabituel : que faire ?'],
  MONTANT_DIV10: ['Confirmer le montant', 'Montant inhabituel : que faire ?'],
  MONTANT_MILLIERS: ['Confirmer le montant', 'Montant en milliers ? Que faire ?'],
  BRUT_REEL_ECART: ['Confirmer le Brut Réel du fichier', 'Brut Réel différent de la somme : que faire ?'],
  LIGNE_SANS_MONTANT: ['Confirmer : aucun montant ce mois', 'Ligne sans montant : que faire ?'],
  SANS_MATRICULE: ['Confirmer sans matricule', 'Employé sans matricule : que faire ?'],
  SANS_MONTANT: ['Laisser vide (aucun montant)', 'Cellule lue comme vide : que faire ?'],
}

/** Nature de la décision qui garde la valeur du fichier (cellule vide gardée : « vide », une seule fois par carte). */
const SORTE_CONFIRMER: Record<string, string> = { SANS_MONTANT: 'vide' }

/** « Tout conserver » : la première décision (Conserver) sur chaque correction automatique encore ouverte. */
function toutConserver(lignes: AnomalieLot[], p: Plan): Plan {
  const choix = { ...p.choix }
  for (const a of lignes) {
    const d = decisions(a)
    if (CODES_AUTO.includes(a.code) && d && a.ligne != null && !choix[cle(a)]) choix[cle(a)] = { index: 0, decision: d.choix[0], ligne: a.ligne }
  }
  return { ...p, choix }
}

/** Question posée par la liste et décisions proposées, selon le code du point (choix présélectionné : `optionSure`). */
export function decisions(point: AnomalieLot): { question: string; choix: Decision[] } | null {
  const col = point.colonne ?? ''
  const prop = point.proposition
  const precedent: Decision[] = prop?.valeur
    ? [{ libelle: `Reprendre la valeur de ${prop.periode} (${prop.valeur})`, sorte: 'reprendre', propose: true, valeurs: { [col]: prop.valeur } }]
    : []
  if (point.code === 'LIGNE_TOTAL') {
    return { question: 'Ligne de total : que faire ?', choix: [{ libelle: 'Retirer la ligne de l’import', sorte: 'retirer', propose: true, retirer: [point.ligne!] }] }
  }
  const noms = decisionsNoms(point)
  if (noms) return noms
  if (point.code === 'MUTATION' && prop?.valeur && point.ligne != null) {
    // Recommandée seulement quand le serveur la juge probable (`emploi` : §9.4, §14) ; même solution sinon.
    // Les autres solutions sont ajoutées par la carte : « Le remplacer par » (valeur choisie, crue telle quelle)
    // et « Retirer la ligne ». Plus de « Remplacer par la valeur précédente » : elle est dans la liste.
    const mois = prop.mois ?? 'ce mois'
    return {
      question: 'Mutation ou erreur ?',
      choix: [{ libelle: `Confirmer la mutation à partir de ${mois}`, sorte: 'confirmer', propose: !!prop.emploi, accepter: `${point.ligne}|${col}` }],
    }
  }
  const mvt = decisionsMouvement(point)
  if (mvt) return mvt
  if (CODES_AUTO.includes(point.code) && point.ligne != null && col) {
    return {
      question: 'Correction automatique : la garder ?',
      choix: [{ libelle: 'Conserver', accepter: `${point.ligne}|${col}` },
        { libelle: 'Refuser : je saisis la bonne valeur', accepter: `!${point.ligne}|${col}` }],
    }
  }
  const confirmer = CONFIRMER[point.code]
  if (confirmer && point.ligne != null && col) {
    return {
      question: confirmer[1],
      choix: [...(prop?.corrections ?? []).map((c, i) => ({ libelle: c.libelle, sorte: `corriger#${i}`, propose: true, valeurs: { [col]: c.valeur } })),
        { libelle: confirmer[0], sorte: SORTE_CONFIRMER[point.code] ?? 'confirmer', accepter: `${point.ligne}|${col}` },
        ...(point.code === 'LIGNE_SANS_MONTANT' ? [{ libelle: 'Retirer la ligne de l’import', sorte: 'retirer', retirer: [point.ligne] }] : [])],
    }
  }
  if (point.code === 'MONTANT_NEGATIF' && point.ligne != null && point.valeur) {
    const positif = point.valeur.trim().replace(/^[-−]\s*/, '')
    return {
      question: 'Montant négatif : régularisation ou erreur de signe ?',
      choix: [{ libelle: 'Confirmer la régularisation', sorte: 'confirmer', accepter: `${point.ligne}|${col}` },
        { libelle: `Remplacer par ${positif}`, sorte: 'positif', valeurs: { [col]: positif } }],
    }
  }
  const liste = LISTES[col]
  if (['REFERENTIEL_INCONNU', 'POSTE_NOUVEAU', 'POSTE_SANS_ACTIVITE'].includes(point.code) && liste && point.valeur) {
    // Une seule décision pour toutes les lignes qui portent cette valeur.
    const lignes = prop?.lignes?.length ? prop.lignes : point.ligne != null ? [point.ligne] : []
    const remplacer: Decision[] = prop?.proche
      ? [{ libelle: `Remplacer par « ${prop.proche} »`, sorte: 'proche', propose: true, parLigne: partout(lignes, { [col]: prop.proche }) }]
      : []
    const sansActivite = point.code === 'POSTE_SANS_ACTIVITE'
    const dimension = prop?.dimension ?? liste.dimension
    const rattacher: Decision[] = sansActivite ? [] : [{ libelle: `Rattacher « ${point.valeur} » à une valeur de la liste`, sorte: 'rattacher',
      rattacher: { dimension, valeur: point.valeur, colonne: col, lignes } }]
    const plusieurs = lignes.length > 1 ? ` (${lignes.length} lignes)` : ''
    return {
      question: sansActivite ? `Poste « ${point.valeur} » sans activité${plusieurs} : que faire ?`
        : `${col} « ${point.valeur} » absent de la liste des ${liste.pluriel}${plusieurs} : que faire ?`,
      choix: [{ libelle: sansActivite ? `Choisir l’activité de l’emploi « ${point.valeur} »`
        : `Créer ${CREER[col] ?? `la valeur`} « ${point.valeur} »`, sorte: 'creer',
        ajout: { dimension, valeur: point.valeur, ...(dimension === 'service' && prop?.departements ? { departements: prop.departements } : {}) } },
        ...remplacer, ...rattacher, ...precedent],
    }
  }
  if (prop?.corrections?.length) {
    return {
      question: point.code === 'SEPARATEUR_AMBIGU' ? `« ${point.valeur} » : quelle lecture ?`
        : point.valeur ? `« ${point.valeur} » : que faire ?` : `${col} vide : que faire ?`,
      // Montant ambigu : deux lectures également possibles, aucune n'est recommandée (§9.4).
      // Matricule retrouvé par le nom : recommandé seulement si le serveur le juge sûr (`sur`).
      choix: prop.corrections.map((c, i) => ({ libelle: c.libelle, sorte: `corriger#${i}`, propose: c.sur ?? point.code !== 'SEPARATEUR_AMBIGU',
        valeurs: { [col]: c.valeur } })),
    }
  }
  if (point.code === 'VALEUR_MANQUANTE' && point.gravite !== 'bloquant' && point.ligne != null && col) {
    return { question: `${col} vide : que faire ?`, choix: [...precedent, { libelle: 'Laisser vide', sorte: 'vide', accepter: `${point.ligne}|${col}` }] }
  }
  if (point.code === 'VALEUR_MANQUANTE' && precedent.length) return { question: `${col} vide : que faire ?`, choix: precedent }
  if (point.code === 'DOUBLON' && prop?.lignes && prop.lignes.length > 1) {
    return {
      question: 'Employé sur plusieurs lignes du même mois : quelle ligne garder ?',
      choix: prop.lignes.map((n) => {
        const autres = prop.lignes!.filter((x) => x !== n)
        return {
          libelle: `Garder la ligne ${n}, retirer ${autres.length > 1 ? 'les lignes' : 'la ligne'} ${autres.join(', ')} de l’import`, sorte: `garder#${n}`,
          retirer: autres,
        }
      }),
    }
  }
  return null
}

/** Montants illisibles ou douteux : la cellule peut rester vide. */
const MONTANT_VIDE = ['SANS_MONTANT', 'NON_NUMERIQUE', 'SEPARATEUR_AMBIGU', 'MONTANT_HORS_BORNES']

/** Seules les cellules qui peuvent rester vides s'ignorent (montants, nom, poste) ; jamais une colonne obligatoire. */
export function ignorable(a: AnomalieLot) {
  if (!a.colonne) return false
  if (MONTANT_VIDE.includes(a.code)) return !ATTRIBUTS.some(([n]) => n === a.colonne)
  return ['VALEUR_MANQUANTE', 'TEXTE_TROP_LONG'].includes(a.code) && ['Noms', 'Poste'].includes(a.colonne)
}

/** Sous le point, comme le détail par contrat : la ligne du fichier (en-tête et valeurs), cellules en cause surlignées. */
function DetailLigne({ lotId, num, cible, point, points, edition }: DetailProps) {
  // Doublon : toutes les lignes en cause, dans l'ordre du fichier, pour les comparer.
  const ordre = point.code === 'DOUBLON' && (point.proposition?.lignes?.length ?? 0) > 1
    ? [...point.proposition!.lignes!].sort((a, b) => a - b) : [num]
  const qs = useQueries({ queries: ordre.map((n) => ({ queryKey: ['saisie', 'ligne', lotId, n], queryFn: () => lireLigne(lotId, n) })) })
  const q = qs[ordre.indexOf(num)]
  const comparer = ordre.length > 1
  // Mêmes colonnes sur chaque ligne comparée.
  const colonnes = [...new Set(qs.flatMap((x) => Object.keys(x.data?.montants ?? {})))]
  const { plan, setPlan, occupe } = edition
  const k = cle(point)
  const c = cellule(point)
  const proposees = decisions(point)
  const choisi = plan.choix[k]
  const ignore = plan.ignores.includes(c)
  const nouveauSite = choisi?.decision.ajout?.dimension === 'site' ? choisi.decision.ajout.valeur : null
  const nouveauPoste = choisi?.decision.ajout?.dimension === 'poste' ? choisi.decision.ajout.valeur : null
  const depService = choisi?.decision.ajout?.dimension === 'service' ? plan.departementService[choisi.decision.ajout.valeur] ?? '' : ''
  // Département à créer (choisi dans une carte ou cité par le fichier) : affiché dans la liste, avec la mention « nouveau ».
  const depNouveau = depService && !(choisi?.decision.ajout?.departements ?? []).includes(depService) ? depService : ''
  const nouveauService = choisi?.decision.ajout?.dimension === 'service' && (choisi.decision.ajout.departements?.length || depNouveau) ? choisi.decision.ajout : null
  const rattache = choisi?.decision.rattacher
  const cleRattache = rattache ? `${rattache.dimension}|${rattache.valeur}` : ''
  const regle = !edition.restants.has(k) && choisi == null && !ignore
  // Choisir une solution annule « ignorer » sur la même cellule, et inversement.
  // Service créé : département du fichier pré-rempli s'il n'est pas déjà choisi (§16).
  // Changer ou annuler un choix retire les compléments devenus sans objet (type, activité, département).
  const choisir = (i: number) => setPlan((p) => {
    const a = proposees!.choix[i].ajout
    const q = elaguer({ ...p, ignores: p.ignores.filter((x) => x !== c),
      choix: { ...p.choix, [k]: { index: i, decision: proposees!.choix[i], ligne: num } } })
    // Département du fichier absent de la liste : proposé comme nouveau département (§10.3).
    const dep = a?.dimension === 'service' && !q.departementService[a.valeur]
      && (point.proposition?.departement || point.proposition?.departement_nouveau)
    return dep ? { ...q, departementService: { ...q.departementService, [a!.valeur]: dep } } : q
  })
  // Sans valeur : annule le choix fait sur ce point seulement.
  const ignorer = (garder = true) => setPlan((p) => {
    const choix = { ...p.choix }
    delete choix[k]
    return elaguer({ ...p, choix, ignores: [...p.ignores.filter((x) => x !== c), ...(garder ? [c] : [])] })
  })
  const question = proposees?.question
    ?? `${point.colonne}${point.valeur ? ` « ${point.valeur} »` : ' vide'} : que faire ?`
  // Revenir à la valeur du fichier efface la modification ; saisir une valeur annule « ignorer » sur la cellule.
  const modifier = (n: number, brut: Record<string, string | null>) => (col: string, v: string | null) => setPlan((p) => {
    const ligne = { ...p.modifs[n] }
    delete ligne[col]
    if (v !== (brut[col] ?? null)) ligne[col] = v
    const modifs = { ...p.modifs, [n]: ligne }
    if (!Object.keys(ligne).length) delete modifs[n]
    return { ...p, modifs, ignores: p.ignores.filter((x) => x !== `${n}|${col}`) }
  })
  const tout = qs.every((x) => x.isSuccess)
  return (
    <tr className={edition.restants.has(k) ? 'detail-contrat' : 'detail-contrat detail-regle'}>
      <td colSpan={5} className={comparer ? 'comparer' : undefined}>
        {tout ? (
          <>
            {/* Doublon : un seul en-tête, les lignes en cause l'une sous l'autre. */}
            <LigneFichier signalee={num} cible={cible} colonnes={comparer ? colonnes : undefined}
              restants={edition.restants} enCours={occupe}
              rangs={ordre.map((n, i) => {
                const d = qs[i].data!
                return { num: n, l: d, points: points.filter((x) => x.ligne === n), modifs: edition.lignes[n],
                  onModifie: d.brut && !edition.lectureSeule ? modifier(n, d.brut) : undefined }
              })} />
            {q.data!.brut && (regle
              ? <p className="actions-point regle">Point réglé.</p>
              : edition.lectureSeule
                ? <p className="actions-point">Valeur lue gardée. Pour la changer, revenez à l'étape précédente et corrigez le fichier.</p>
              : !(proposees || ignorable(point))
                ? <p className="actions-point">{point.gravite === 'bloquant'
                  ? 'Veuillez saisir une valeur conforme : cliquez sur la cellule en cause pour la corriger.'
                  : 'Valeur lue gardée. Pour la changer, cliquez sur la cellule en cause.'}</p>
                : (
                <div className="actions-point">
                  <label className="decision">
                    <span>{question}</span>
                    <select value={ignore ? 'ignorer' : (choisi?.index ?? '')} disabled={occupe}
                      onChange={(e) => (e.target.value === 'ignorer' || e.target.value === ''
                        ? ignorer(e.target.value === 'ignorer') : choisir(Number(e.target.value)))}>
                      {choisi || ignore
                        ? <option value="">Annuler ce choix (garder la valeur du fichier)</option>
                        : <option value="" disabled>Choisir une solution…</option>}
                      {proposees?.choix.map((d, i) => <option key={d.libelle} value={i}>{d.libelle}</option>)}
                      {/* Une décision « Laisser vide » existe déjà : pas de second choix au même effet. */}
                      {ignorable(point) && !proposees?.choix.some((d) => d.libelle.startsWith('Laisser vide')) && <option value="ignorer">Ignorer la valeur (laisser vide)</option>}
                    </select>
                  </label>
                  {nouveauSite && (
                    <label className="decision">
                      <span>Type du nouveau site</span>
                      <select value={plan.typeSite[nouveauSite] ?? ''} disabled={occupe}
                        onChange={(e) => setPlan((p) => ({ ...p, typeSite: { ...p.typeSite, [nouveauSite]: e.target.value } }))}>
                        <option value="" disabled>Choisir…</option>
                        {TYPES_SITE.map(([v, libelle]) => <option key={v} value={v}>{libelle}</option>)}
                      </select>
                    </label>
                  )}
                  {nouveauPoste && (
                    <label className="decision">
                      <span>Activité de l’emploi</span>
                      <select value={plan.activitePoste[nouveauPoste] ?? ''} disabled={occupe}
                        onChange={(e) => setPlan((p) => ({ ...p, activitePoste: { ...p.activitePoste, [nouveauPoste]: e.target.value } }))}>
                        <option value="" disabled>Choisir…</option>
                        {ACTIVITES_POSTE.map((a) => <option key={a} value={a}>{a}</option>)}
                      </select>
                    </label>
                  )}
                  {nouveauService && (
                    <label className="decision">
                      <span>Département de rattachement {(nouveauService.departements?.length ?? 0) > 0 && <span className="oblig">obligatoire</span>}</span>
                      <select value={depService} disabled={occupe} aria-required={(nouveauService.departements?.length ?? 0) > 0}
                        onChange={(e) => setPlan((p) => ({ ...p, departementService: { ...p.departementService, [nouveauService.valeur]: e.target.value } }))}>
                        <option value="" disabled={(nouveauService.departements?.length ?? 0) > 0}>{(nouveauService.departements?.length ?? 0) > 0 ? 'Choisir…' : 'Aucun (service sans département)'}</option>
                        {depNouveau && <option value={depNouveau}>{`${depNouveau} (nouveau, créé à l’intégration)`}</option>}
                        {(nouveauService.departements ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
                      </select>
                      {depService && (depService === point.proposition?.departement || depService === point.proposition?.departement_nouveau) && (
                        <span className="note">Pré-rempli avec le département du fichier.</span>
                      )}
                    </label>
                  )}
                  {rattache && (
                    <label className="decision">
                      <span>Valeur de la liste (reconnue d’office dans les prochains fichiers)</span>
                      <select value={plan.rattache[cleRattache] ?? ''} disabled={occupe}
                        onChange={(e) => setPlan((p) => ({ ...p, rattache: { ...p.rattache, [cleRattache]: e.target.value } }))}>
                        <option value="" disabled>Choisir…</option>
                        {(q.data!.choix?.[rattache.colonne] ?? []).filter((v) => v !== rattache.valeur)
                          .map((v) => <option key={v} value={v}>{v}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              ))}
          </>
        )
          : <span className="muted">{qs.some((x) => x.isPending) ? 'Chargement…' : 'Contenu indisponible.'}</span>}
      </td>
    </tr>
  )
}


/** Ligne du fichier montrée sous le point ; plusieurs pour un doublon. */
export interface Rang {
  num: number
  l: LigneLot
  points: AnomalieLot[]
  /** Valeurs changées, pas encore enregistrées. */
  modifs?: Record<string, string | null>
  /** Absent : ligne en lecture seule (lot analysé avant les corrections sur place). */
  onModifie?: (colonne: string, valeur: string | null) => void
  /** Valeur que la solution choisie mettrait dans chaque colonne (montrée « → valeur », en vert). */
  proposes?: Record<string, string | null>
}

interface LigneProps {
  rangs: Rang[]
  /** Ligne du point déplié : seule sa cellule en cause est ciblée. */
  signalee: number
  cible: string | null
  /** Rubriques à afficher en plus de celles des lignes (lignes comparées). */
  colonnes?: string[]
  /** Clés des points encore présents ; absent : tous. */
  restants?: Set<string>
  enCours?: boolean
  /** Carte sur plusieurs lignes : une case par ligne ; « sans » : lignes sans proposition. */
  coches?: { cochees: Set<number>; sans: Set<number>; basculer: (num: number) => void; toutes?: boolean; basculerToutes?: () => void }
  /** Flèches ‹ › au-dessus du tableau pour faire défiler les colonnes. */
  fleches?: boolean
  /** Colonne « Ligne » figée même pour une seule ligne (cartes d'anomalie). */
  numeros?: boolean
  /** Extrait réduit : Matricule, Nom, Emploi, Activité, Site, Service, Brut et les colonnes en cause. */
  reduit?: boolean
}

/** Colonnes de l'extrait réduit et leur titre. */
const REDUITES: Record<string, string> = { MATRICULE: 'Matricule', Noms: 'Nom', Poste: 'Emploi', Activité: 'Activité', Site: 'Site', Service: 'Service' }
const BRUT = 'Brut Réel'

/** « 3 », « 3 et 5 », « 3, 5 et 7 ». */
export const enumerer = (v: (string | number)[]) => (v.length > 1 ? `${v.slice(0, -1).join(', ')} et ${v[v.length - 1]}` : String(v[0] ?? ''))

export function LigneFichier({ rangs, signalee, cible, colonnes = [], restants, enCours, coches, fleches, numeros, reduit }: LigneProps) {
  const [edition, setEdition] = useState<{ num: number; col: string; valeur: string; actif: number; saisi?: boolean } | null>(null)
  const [ancre, setAncre] = useState<HTMLElement | null>(null)
  const comparer = rangs.length > 1 || coches != null || Boolean(numeros)
  // Lignes comparées : leur numéro en tête, figé avec ANNÉE, MOIS, MATRICULE, Noms.
  const figees = (reduit ? 0 : FIGEES) + (comparer ? 1 : 0)
  const rang = edition ? rangs.find((r) => r.num === edition.num) : undefined
  const ouvrir = (r: Rang, n: string) => {
    ferme.current = false
    setEdition({ num: r.num, col: n, valeur: (r.modifs && n in r.modifs ? r.modifs[n] : r.l.brut?.[n]) ?? '', actif: -1 })
  }
  // Comme la grille de saisie : valeur vide ou connue, toutes les valeurs ; sinon celles qui la contiennent.
  // À l'ouverture ou sans valeur qui corresponde (valeur inconnue du fichier), la liste entière reste proposée.
  const toutes = edition ? (edition.col === 'MOIS' ? MOIS : rang?.l.choix?.[edition.col]) ?? [] : []
  const tape = sansAccents(edition?.valeur.trim() ?? '')
  const filtrees = toutes.filter((o) => sansAccents(o).includes(tape))
  const options = !edition?.saisi || !tape || !filtrees.length || toutes.some((o) => sansAccents(o) === tape) ? toutes : filtrees
  // Échap ou Entrée retire le champ, ce qui déclenche aussi sa perte de focus : une seule fermeture compte.
  const ferme = useRef(false)
  const fermer = (garder: boolean, choisie?: string) => {
    if (!edition || ferme.current) return
    ferme.current = true
    const v = (choisie ?? edition.valeur).trim()
    setEdition(null)
    if (garder) rang?.onModifie?.(edition.col, v || null)
  }
  const reste = (p: AnomalieLot) => !restants || restants.has(cle(p))
  const enCause = new Set(rangs.flatMap((r) => r.points.map((p) => p.colonne ?? '')))
  const rubriques = [...new Set(reduit
    ? [...rangs.flatMap((r) => r.points.map((p) => p.colonne ?? '')), BRUT]
    : [...rangs.flatMap((r) => [...Object.keys(r.l.montants), ...r.points.map((p) => p.colonne ?? '')]), ...colonnes])]
    .filter((c) => c && !ATTRIBUTS.some(([n]) => n === c))
  const attributs = reduit ? ATTRIBUTS.filter(([n]) => n in REDUITES || enCause.has(n)) : ATTRIBUTS
  const cellules = (l: LigneLot): [string, string | null][] => [
    ...attributs.map(([n, f]): [string, string | null] => [n, f(l)]),
    ...rubriques.map((r): [string, string | null] => [r, l.montants?.[r] != null ? valeurBrute(l.montants[r]) : null]),
  ]
  const noms = cellules(rangs[0].l).map(([n]) => n)
  const cadre = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const div = cadre.current
    if (!div) return
    // Le tableau des points peut être plus large que son volet : la ligne du fichier se limite à la partie visible.
    const volet = div.closest<HTMLElement>('.volet-corps')
    if (volet) div.style.width = `${volet.clientWidth - 3}px`
    // Colonnes figées : chacune se cale à droite des précédentes.
    const entetes = [...div.querySelectorAll<HTMLElement>('thead th')]
    for (let i = 0; i < figees; i++) {
      div.querySelectorAll<HTMLElement>(`tr > :nth-child(${i + 1})`).forEach((c) => { c.style.left = `${entetes[i].offsetLeft - entetes[0].offsetLeft}px` })
    }
    const gauche = entetes[figees].offsetLeft - entetes[0].offsetLeft
    // Défilement horizontal animé jusqu'à centrer la cellule en cause dans la partie non figée.
    const td = div.querySelector<HTMLElement>('td.cellule-cible:not(.fige)')
    if (!td) return
    const visible = div.clientWidth - gauche
    const doux = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const minuterie = window.setTimeout(() => div.scrollTo?.({
      left: td.offsetLeft - gauche - (visible - td.offsetWidth) / 2, behavior: doux ? 'smooth' : 'auto',
    }), doux ? 250 : 0)
    return () => window.clearTimeout(minuterie)
  }, [])
  const defiler = (sens: number) => cadre.current?.scrollBy?.({ left: sens * cadre.current.clientWidth * 0.6, behavior: 'smooth' })
  const tableau = (
    <div className="ligne-fichier" ref={cadre}>
      <table className="dense points" aria-label={rangs.length > 1 ? `Lignes ${enumerer(rangs.map((r) => r.num))} du fichier` : `Ligne ${rangs[0]?.num ?? signalee} du fichier`}>
        <thead>
          <tr>
            {comparer && (
              <th scope="col" className="fige num-ligne">
                {coches?.basculerToutes
                  ? <label className="coche-ligne"><input type="checkbox" checked={Boolean(coches.toutes)} disabled={enCours} onChange={coches.basculerToutes} aria-label="Cocher toutes les lignes" />Ligne</label>
                  : 'Ligne'}
              </th>
            )}
            {noms.map((n, j) => {
              const i = j + (comparer ? 1 : 0)
              return <th key={n} scope="col" className={cx(i < figees && 'fige', i === figees - 1 && 'fige-bord')}>{reduit ? REDUITES[n] ?? (n === BRUT ? 'Brut' : n) : n}</th>
            })}
          </tr>
        </thead>
        <tbody>
          {rangs.map((r) => {
            const { l, num, modifs = {}, onModifie } = r
            // Un point restant l'emporte sur un point réglé de la même colonne.
            const parColonne = new Map([...r.points].sort((a, b) => Number(reste(a)) - Number(reste(b))).map((p) => [p.colonne, p]))
            return (
              <tr key={num}>
                {comparer && (
                  <th scope="row" className="fige num-ligne">
                    {coches ? (
                      <label className="coche-ligne">
                        <input type="checkbox" checked={coches.cochees.has(num)} onChange={() => coches.basculer(num)} aria-label={`Ligne ${num}${coches.sans.has(num) ? ', aucune proposition' : ''}`} />
                        {num}
                        {coches.sans.has(num) && <span className="sans-propo">aucune proposition</span>}
                      </label>
                    ) : num}
                  </th>
                )}
                {cellules(l).map(([n, brute], j) => {
                  const i = j + (comparer ? 1 : 0)
                  const change = n in modifs
                  const v = change ? modifs[n] : brute
                  const p = parColonne.get(n)
                  const ok = p != null && !reste(p)
                  const classe = cx(ok && 'cellule-ok', p && !ok && !change && (p.gravite === 'bloquant' ? 'cellule-ko' : 'cellule-attention'),
                    change && !ok && 'cellule-modifiee', p && !ok && !change && MOUVEMENTS(p) && 'cellule-ref',
                    j >= attributs.length && 'mt', num === signalee && n === cible && 'cellule-cible', i < figees && 'fige', i === figees - 1 && 'fige-bord')
                  const modifiable = onModifie != null && l.brut != null && n in l.brut && !enCours
                  if (edition?.num === num && edition?.col === n) {
                    const ouverte = options.length > 0
                    const touche = (e: KeyboardEvent) => {
                      // Liste ouverte : les flèches parcourent les valeurs, Entrée retient celle en surbrillance.
                      if (ouverte && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                        e.preventDefault()
                        const k = options.length, pas = e.key === 'ArrowDown' ? 1 : -1
                        setEdition({ ...edition, actif: edition.actif < 0 && pas < 0 ? k - 1 : (edition.actif + pas + k) % k })
                      } else if (e.key === 'Enter') fermer(true, ouverte && edition.actif >= 0 ? options[edition.actif] : undefined)
                      else if (e.key === 'Escape') fermer(false)
                    }
                    return (
                      <td key={n} ref={setAncre} className={cx(classe, 'en-saisie')} title={p?.message}>
                        {/* Valeur gardée, invisible : la cellule garde sa taille, le champ se pose dessus. */}
                        <span className="fantome" aria-hidden="true">{change ? v : v ?? p?.valeur ?? ''}</span>
                        <input autoFocus aria-label={`${n}, ligne ${num}`} value={edition.valeur}
                          {...(toutes.length ? {
                            role: 'combobox', 'aria-autocomplete': 'list' as const, 'aria-expanded': ouverte,
                            'aria-controls': ouverte ? ID_LISTE : undefined,
                            'aria-activedescendant': ouverte && edition.actif >= 0 ? idOption(edition.actif) : undefined,
                          } : {})}
                          onChange={(e) => setEdition({ num, col: n, valeur: e.target.value, actif: -1, saisi: true })} onBlur={() => fermer(true)}
                          onKeyDown={touche} />
                        {ouverte && ancre && (
                          <ListeChoix ancre={ancre} options={options} actif={edition.actif} valeur={edition.valeur}
                            onChoisir={(o) => fermer(true, o)} onSurvol={(k) => setEdition({ ...edition, actif: k })} />
                        )}
                      </td>
                    )
                  }
                  // Cellule changée, pas encore enregistrée : « ancienne → nouvelle » ; sinon la valeur proposée en vert.
                  const ancienne = brute ?? p?.valeur ?? null
                  const proposee = !change && r.proposes && n in r.proposes ? r.proposes[n] : undefined
                  return (
                    <td key={n} className={cx(classe, modifiable && 'modifiable')} title={p?.message}
                      onClick={modifiable ? () => ouvrir(r, n) : undefined}>
                      {change
                        ? <><span className="ancienne">{ancienne || 'vide'}</span>{` → ${v ?? 'vide'}`}</>
                        : <>{p && !ok && (v ?? p.valeur ?? '') === '' ? <span className="vide">vide</span> : v ?? p?.valeur ?? ''}
                          {proposee !== undefined && <span className="sugg">{`→ ${proposee ?? 'vide'}`}</span>}</>}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
  if (!fleches) return tableau
  return (
    <div className="extrait">
      <div className="defile-outils">
        <span />
        <span>
          <button type="button" className="fleche" onClick={() => defiler(-1)} aria-label="Colonnes précédentes">‹</button>
          <button type="button" className="fleche" onClick={() => defiler(1)} aria-label="Colonnes suivantes">›</button>
        </span>
      </div>
      {tableau}
    </div>
  )
}
