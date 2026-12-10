import { useQuery } from '@tanstack/react-query'
import { api, BASE, queryRetry, telecharger } from './client'
import { qs } from './rapports'
import type { Mensuel } from './types'

export const ATTRIBUTS = ['poste', 'type_contrat', 'activite', 'site', 'service'] as const
export type Attribut = (typeof ATTRIBUTS)[number]

export interface SalariePrepa {
  matricule: string
  nom: string
  /** Une ligne existe déjà pour ce mois : ses montants sont repris dans la grille. */
  saisi: boolean
  present_precedent: boolean
  attributs: Record<Attribut, string | null>
  montants: Record<string, string>
}

export interface Preparation {
  annee: number
  mois: number
  rubriques: { libelle: string; unite: string }[]
  exclues: string[]
  referentiels: Record<Attribut, string[]>
  salaries: SalariePrepa[]
}

export interface LigneSaisie {
  matricule: string
  nom: string | null
  poste: string | null
  type_contrat: string | null
  activite: string | null
  site: string | null
  service: string | null
  montants: Record<string, string | null>
}

export interface AnomalieSaisie {
  /** Index de la ligne envoyée (0 = première). */
  ligne: number
  colonne: string | null
  code: string
  gravite: 'bloquant' | 'avertissement'
  message: string
}

export interface Verification {
  anomalies: AnomalieSaisie[]
  totaux: ({ total: string; exclusions: string } | null)[]
}

export interface Lot {
  id: number
  fichier_nom: string
  statut: 'pret' | 'rejete' | 'valide' | 'annule'
  nb_lignes: number
  nb_bloquants: number
  nb_avert: number
  /** Réception du fichier (ISO). */
  cree_le?: string | null
  stats: Record<string, unknown> | null
  /** Envoi manuel ou fichier déposé dans le dossier de paie. */
  origine?: 'manuel' | 'dossier'
  /** Mois de paie lu dans le fichier, en clair (« août 2026 ») ; absent sans mois lisible. */
  mois?: string | null
  /** Informations sur le fichier entier, sans point d'attention (ex. encodage Latin-1). */
  avis?: { code: string; message: string }[]
  /** Mois confirmé par l'admin (le nom du fichier en indiquait un autre). */
  mois_confirme?: boolean
}

/** Option d'un problème de fichier : `lire` (mois donné), `autre_mois` (mois à choisir), écarter, garder, remplacer. */
export interface OptionFichier {
  action: 'lire' | 'autre_mois' | 'ecarter' | 'garder' | 'remplacer'
  libelle: string
  annee?: number
  mois?: number
}

/** Problème du fichier entier (groupe 0) : le fichier n'est pas lu tant que l'admin n'a pas choisi. */
export interface ProblemeFichier {
  code: 'FICHIER_ILLISIBLE' | 'MOIS_DIFFERENT' | 'MOIS_A_CONFIRMER' | 'SECOND_FICHIER'
  titre: string
  phrase: string
  indices: string[]
  proposition: string | null
  conseil: string | null
  options: OptionFichier[]
  annee: number | null
  mois: number | null
  /** Second fichier du mois : lot en cours de contrôle (« Garder » y ramène, « Remplacer » l'abandonne). */
  autre_lot_id?: number | null
}

/** Problème de fichier porté par un lot du dossier de paie (lot non lu). */
export const problemeDuLot = (l: Lot) => (l.stats?.fichier as ProblemeFichier | undefined) ?? undefined

export interface Changement {
  colonne: string
  avant: string | null
  apres: string | null
}

export interface LigneApercu {
  annee: number
  mois: number
  matricule: string
  nom: string | null
  nouveau_salarie: boolean
  statut: 'nouvelle' | 'modifiee' | 'identique'
  total_avant: string | null
  total_apres: string
  changements: Changement[]
}

export interface Apercu {
  lot: Lot
  nouvelle: number
  modifiee: number
  identique: number
  effaces: number
  nouveaux_salaries: string[]
  /** Valeurs ajoutées aux listes (départements d'abord), créées à l'intégration ; `precision` : type de site,
   *  activité de l'emploi ou département du service. */
  creations?: { liste: string; valeur: string; precision: string | null }[]
  employes: { total: number; nouveaux: number; existants: number }
  total_lot: string
  /** Présents le mois précédent, absents du lot (100 premiers). */
  absents: { annee: number; mois: number; matricule: string; nom: string; sortie?: boolean }[]
  /** Absents sans décision (oubli ou départ ?) ; les sorties confirmées au contrôle sont comptées à part. */
  nb_absents: number
  nb_sorties?: number
  /** Fichier de paie complet : absents décidés au contrôle (colonne Décision). */
  mouvements?: boolean
  lignes: LigneApercu[]
}

export interface AnomalieLot {
  ligne: number | null
  colonne: string | null
  code: string
  gravite: 'bloquant' | 'avertissement'
  valeur: string | null
  message: string
  /** Employé de la ligne : nom du fichier, sinon celui déjà enregistré ; absents pour une ligne d'en-tête. */
  matricule?: string | null
  nom?: string | null
  /** Aide à la décision : lignes du doublon, valeur du dernier mois enregistré, liste où ajouter une valeur inconnue. */
  proposition?: {
    lignes?: number[]; valeur?: string; periode?: string; dimension?: string
    /** Valeur inconnue : valeur existante la plus ressemblante, proposée en remplacement. */
    proche?: string
    /** Nombre mal écrit : lecture(s) devinée(s), deux si le séparateur est ambigu. */
    corrections?: { valeur: string; libelle: string; sur?: boolean }[]
    /** Montant ambigu : montant du même salarié au dernier mois enregistré (cité, jamais recommandé). */
    avant?: { valeur: string; periode: string }
    /** Emploi nouveau ou sans activité : activité majoritaire des emplois du département (§9.4) ;
     *  `salaries` : à défaut, activité déjà enregistrée des salariés de l'emploi. */
    activite?: { valeur: string; part: number; departement: string | null; sur: boolean; salaries?: number }
    /** Service inconnu : départements où le rattacher (liste vide possible) et celui que le fichier lui donne (§16) ;
     *  `departement_nouveau` : département du fichier absent de la liste, proposé à la création ;
     *  `longueur_max` : longueur maximale d'un nom de département. */
    departements?: string[]; departement?: string; departement_nouveau?: string; longueur_max?: number
    /** Anciens noms (normalisés) des départements actifs -> libellé actuel. */
    anciens_noms?: Record<string, string>
    /** Noms et matricules : noms du fichier, nom enregistré, employé connu le plus probable. */
    noms?: string[]; enregistre?: string | null; employe?: { matricule: string; nom: string }
    /** Mutation : mois de la ligne ; emploi changé en même temps (la mutation est alors probable). */
    mois?: string; emploi?: { avant: string; apres: string }
    /** Absent : plus de 10 % des salariés du mois précédent manquent, le fichier semble incomplet. */
    incomplet?: boolean
    /** Absent : des lignes illisibles du fichier le concernent peut-être, la sortie n'est pas recommandée. */
    incertain?: boolean
  } | null
}

/** Ligne du fichier telle que lue : une valeur refusée est absente. */
export interface LigneLot {
  ligne: number
  annee: number | null
  mois: number | null
  matricule: string | null
  nom: string | null
  poste: string | null
  type_contrat: string | null
  activite: string | null
  site: string | null
  service: string | null
  montants: Record<string, string>
  /** Valeurs telles qu'écrites dans le fichier, par colonne : absent pour un lot analysé avant les corrections sur place. */
  brut: Record<string, string | null> | null
  /** Valeurs proposées par colonne (on peut en taper une autre). */
  choix: Record<string, string[]> | null
}

export type Cle = { annee: number; mois: number; matricule: string }

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

export const useDernierePeriode = () =>
  useQuery({
    queryKey: ['saisie', 'derniere-periode'],
    queryFn: () => api<{ annee: number; mois: number; lignes: number } | null>('/donnees/derniere-periode'),
    retry: queryRetry,
  })

export const usePreparation = (annee: number, mois: number, actif: boolean) =>
  useQuery({
    queryKey: ['saisie', 'preparation', annee, mois],
    queryFn: () => api<Preparation>(`/donnees/preparation${qs({ annee, mois })}`),
    enabled: actif,
    retry: queryRetry,
  })

export const verifier = (annee: number, mois: number, lignes: LigneSaisie[], signal?: AbortSignal) =>
  api<Verification>('/donnees/verifier', { ...json({ annee, mois, lignes }), signal })

export const creerLotSaisie = (brouillon_id: string, annee: number, mois: number, lignes: LigneSaisie[]) =>
  api<Lot>('/donnees/lots', json({ brouillon_id, annee, mois, lignes }))

/** `reprise` : réponse au refus 409 d'un fichier déjà en vérification avec des modifications enregistrées. */
export function envoyerFichier(f: File, reprise?: 'reprendre' | 'recommencer', periode?: { annee: number; mois: number; confirme?: boolean }) {
  const fd = new FormData()
  fd.append('fichier', f)
  const confirme = periode?.confirme ? 'true' : undefined
  return api<Lot>(reprise || periode ? `/imports${qs({ reprise, annee: periode?.annee, mois: periode?.mois, confirme })}` : '/imports', { method: 'POST', body: fd })
}

/** Choix sur un fichier du dossier non lu ; renvoie le lot obtenu (nouveau lot si le fichier est lu). */
export const deciderFichier = (id: number, choix: { action: string; annee?: number; mois?: number }) =>
  api<Lot>(`/imports/${id}/fichier`, json(choix))

export const lireLot = (id: number) => api<Lot>(`/imports/${id}`)

/** État d'un fichier reçu par le dossier de paie : à analyser, en vérification, importé, annulé, mois à choisir. */
export type EtatFichier = 'a_traiter' | 'en_verification' | 'fichier_a_regler' | 'importe' | 'annule' | 'mois_introuvable'

export interface FichierDossier {
  /** Fichier reçu (coffre) : le dépôt est vidé dès la réception. */
  id: number
  nom: string
  taille: number
  /** « Reçu le » : réception du fichier par le dossier de paie (ISO). */
  recu_le: string
  annee: number | null
  mois: number | null
  etat: EtatFichier
  lot_id: number | null
}

/** `actif` faux : dossier de paie non configuré (IMPORT_DIR), seul l'envoi manuel reste possible. */
export interface DossierPaie {
  actif: boolean
  fichiers: FichierDossier[]
}

/** Fichier du dossier de paie qui attend l'admin : `action` est le libellé du bouton de l'alerte. */
export interface ImportATraiter {
  id: number
  fichier_nom: string
  statut: 'pret' | 'rejete'
  /** Mois de paie lu dans le fichier (« août 2026 ») ; null s'il n'est pas lisible. */
  mois?: string | null
  nb_bloquants?: number
  code: ProblemeFichier['code'] | null
  raison: string
  /** Phrase du problème du fichier entier (serveur) ; null hors problème de fichier. */
  phrase?: string | null
  /** Second fichier du mois : lot en cours de contrôle que « Remplacer » abandonnerait. */
  autre_lot_id?: number | null
  action: string
  /** Réception du fichier (ISO). */
  recu_le?: string | null
  /** Dernier mois intégré (« juillet 2026 ») : les rapports restent dessus ; null s'il n'y en a pas. */
  dernier_mois?: string | null
}

/** Imports à traiter (alerte en haut des pages) ; relus chaque minute et à chaque changement de page. */
export const useImportsATraiter = (actif: boolean, intervalle = 60_000) =>
  useQuery({
    queryKey: ['saisie', 'a-traiter'],
    queryFn: () => api<ImportATraiter[]>('/imports/a-traiter'),
    enabled: actif,
    refetchInterval: intervalle,
    retry: false,
  })

export const useFichiersDossier = () =>
  useQuery({
    queryKey: ['saisie', 'dossier'],
    queryFn: () => api<DossierPaie>('/imports/dossier'),
    refetchOnMount: 'always',
    retry: queryRetry,
  })

/** Analyse maintenant un fichier reçu par le dossier ; `periode` : mois choisi quand le nom du fichier n'en donne pas. */
export const analyserFichierDossier = (id: number, periode?: { annee: number; mois: number }) =>
  api<Lot>(`/imports/recus/${id}${periode ? qs({ ...periode }) : ''}`, { method: 'POST' })

export const lireApercu = (id: number) => api<Apercu>(`/imports/${id}/apercu`)
export const lireAnomalies = (id: number, gravite?: string) =>
  api<AnomalieLot[]>(`/imports/${id}/anomalies${qs({ gravite, limit: 1000 })}`)
export const lireLigne = (id: number, num: number) => api<LigneLot>(`/imports/${id}/lignes/${num}`)
export const corrigerLigne = (id: number, num: number, valeurs: Record<string, string | null>) =>
  api<Lot>(`/imports/${id}/lignes/${num}`, { method: 'PUT', body: JSON.stringify({ valeurs }) })
export const ajouterReferentiel = (id: number, dimension: string, valeur: string, type_site?: string, activite?: string) =>
  api<Lot>(`/imports/${id}/referentiels`, json({ dimension, valeur, type_site: type_site ?? null, activite: activite ?? null }))
export const retirerLigne = (id: number, num: number) => api<Lot>(`/imports/${id}/lignes/${num}`, { method: 'DELETE' })

/** Toutes les décisions de l'écran Vérification, enregistrées ensemble. */
export interface Decisions {
  lignes: Record<number, Record<string, string | null>>
  ajouts: { dimension: string; valeur: string; type_site: string | null; activite?: string | null; departement?: string | null; departement_nouveau?: boolean }[]
  retirees: number[]
  ignores: string[]
  /** Valeurs du fichier rattachées à une valeur connue de la liste (reconnues d'office ensuite). */
  alias?: { dimension: string; valeur: string; cible: string }[]
}
export const appliquerDecisions = (id: number, d: Decisions) => api<Lot>(`/imports/${id}/decisions`, json(d))
/** Points qui resteraient après ces décisions, sans rien enregistrer. */
export const simulerDecisions = (id: number, d: Decisions) =>
  api<{ anomalies: { ligne: number | null; colonne: string | null; code: string; gravite: string; valeur?: string | null }[] }>(
    `/imports/${id}/decisions`, json({ ...d, simuler: true }))
/** `version` : version affichée ; le serveur refuse (409) si le fichier a changé depuis. */
export const validerLot = (id: number, garder: Cle[], version?: number) =>
  api<Lot>(`/imports/${id}/valider`, json({ garder, version }))
/** Tableaux Mensuel du mois calculés comme si le lot était enregistré ; rien n'est écrit. */
export interface ApercuMois { annee: number; mois: number; periodes: [number, number][]; mensuel: Mensuel }
export const apercuMois = (id: number, garder: Cle[], periode?: { annee: number; mois: number }) =>
  api<ApercuMois>(`/imports/${id}/apercu-mois${periode ? qs({ ...periode }) : ''}`, json({ garder }))
/** Publication automatique des fichiers du dossier sans problème (coupée par défaut). */
export const usePublicationAuto = (enabled: boolean) =>
  useQuery({ queryKey: ['saisie', 'publication-auto'], queryFn: () => api<{ actif: boolean }>('/imports/publication-auto'), enabled, retry: queryRetry })
export const reglerPublicationAuto = (actif: boolean) =>
  api<{ actif: boolean }>('/imports/publication-auto', { ...json({ actif }), method: 'PUT' })
export const annulerLot = (id: number) => api<Lot>(`/imports/${id}/annuler`, { method: 'POST' })

/** Une ligne du journal du lot : n° 0 = fichier lu, puis chaque choix (annulations comprises). */
export interface Modification {
  ordre: number
  type: string
  action: string
  /** Valeur d'origine → valeur retenue, en clair. */
  detail: string
  /** Même détail en morceaux : `col` = colonne (gras), `origine` = valeur du fichier (atténuée). */
  morceaux: [string, 'col' | 'origine' | null][]
  annule: number | null
  annulee: boolean
  annulee_par: number | null
  annulable: boolean
  /** Compte dans la version (« fichier lu + N modifications »). */
  active: boolean
  auteur_nom: string
  cree_le: string | null
}
export const useModifications = (id: number, actif: boolean) =>
  useQuery({ queryKey: ['saisie', 'modifications', id], queryFn: () => api<Modification[]>(`/imports/${id}/modifications`), enabled: actif, retry: queryRetry })
export const annulerModification = (id: number, ordre: number) =>
  api<Lot>(`/imports/${id}/modifications/${ordre}/annuler`, { method: 'POST' })
/** Copie conforme du fichier reçu (coffre). */
export const telechargerOriginal = (id: number, nom: string) => telecharger(`/imports/${id}/original`, {}, nom)
export const urlRapport = (id: number) => `${BASE}/imports/${id}/rapport.xlsx`

/** Modèle xlsx vide d'un mois ; sans année ni mois : modèle de plusieurs mois (mois indiqué sur chaque ligne). */
export const urlModele = (annee?: number, mois?: number) => `${BASE}/donnees/modele.xlsx${qs({ annee, mois })}`

/** Modèle xlsx du mois avec exactement ces lignes, valeurs comprises ; aucune ligne : modèle vide. */
export const telechargerModele = (annee: number, mois: number, lignes: LigneSaisie[]) =>
  telecharger('/donnees/modele.xlsx', json({ annee, mois, lignes }), `donnees_${annee}_${String(mois).padStart(2, '0')}.xlsx`)
