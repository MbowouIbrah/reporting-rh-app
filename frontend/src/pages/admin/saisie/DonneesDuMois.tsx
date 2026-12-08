import { useRef, useState, type ReactNode } from 'react'
import { useSynthese, type EtatCase, type MoisSynthese } from '../../../api/admin'
import { ApiError } from '../../../api/client'
import { usePilotage, useSaisies, type Groupe, type VueSaisies } from '../../../api/pilotage'
import { analyserFichierDossier, urlModele, urlRapport, useFichiersDossier, type FichierDossier } from '../../../api/saisie'
import { usePeut } from '../../../auth/AuthContext'
import ChoixUnique from '../../../components/ChoixUnique'
import Etat, { etatErreur } from '../../../components/Etat'
import { FileDown, RefreshCw, Upload } from 'lucide-react'
import { Bouton, ChoixFichier } from '../../../components/Kit'
import { useAttente } from '../../../hooks/useAttente'
import { MOIS, MOIS_COURTS, recuLe } from '../../../lib/format'
import ConflitsSaisie from './ConflitsSaisie'
import FichiersDossier from './FichiersDossier'
import { ACCEPT_IMPORT } from './ImportFichier'

/** « de novembre 2026 », « d’octobre 2026 ». */
export const deMois = (periode: string) => (/^[aeiouyéè]/i.test(periode) ? 'd’' : 'de ') + periode

/** États de la frise : ✓ validé, ⛔ paie à corriger, ⚠ incomplet ou à traiter, · rien / à venir. */
type Ton = 'r' | 'c' | 'm' | 'f'
function etatFrise(m: MoisSynthese | undefined, aVenir: boolean): [Ton, string] {
  if (!m) return ['f', 'À venir']
  switch (m.etat) {
    case 'valide': return ['r', 'Validé']
    case 'a_corriger': return ['c', 'À corriger']
    case 'a_confirmer': return ['m', 'À confirmer']
    case 'en_cours': return ['m', 'En cours']
    case 'incomplet': return ['m', 'Incomplet']
    default: return ['f', aVenir ? 'À venir' : 'Aucune donnée']
  }
}
const ICONE: Record<Ton, string> = { r: '✓', c: '⛔', m: '⚠', f: '·' }

const GROUPES: { id: Groupe; titre: string; quoi: string; marge: boolean }[] = [
  { id: 'ca_marge', titre: 'Résultats financiers', quoi: 'les résultats financiers', marge: true },
  { id: 'activite', titre: 'Résultats d’activité', quoi: 'les résultats d’activité', marge: false },
  { id: 'obj_ca_marge', titre: 'Objectifs financiers', quoi: 'les objectifs financiers', marge: true },
  { id: 'obj_activite', titre: 'Objectifs d’activité', quoi: 'les objectifs d’activité', marge: false },
]

/** Une valeur complète pour chaque indicateur : « ok » ; une partie : « partiel » ; rien : « vide ». */
function etatGroupe(v: VueSaisies | undefined): { e: 'ok' | 'partiel' | 'vide' | 'charge'; r: number; a: number } {
  if (!v) return { e: 'charge', r: 0, a: 0 }
  const ts = Object.values(v.totaux)
  const r = ts.reduce((s, t) => s + t.renseignes, 0)
  const a = ts.reduce((s, t) => s + t.attendus, 0)
  if (ts.length && ts.every((t) => t.valeur != null && !t.partiel)) return { e: 'ok', r, a }
  return { e: ts.some((t) => t.valeur != null) ? 'partiel' : 'vide', r, a }
}

/** Fichier du mois dont l'admin doit s'occuper en premier (le plus récent sinon). */
const RANG: Partial<Record<FichierDossier['etat'], number>> = { fichier_a_regler: 4, trop_volumineux: 4, en_verification: 3, a_traiter: 2, annule: 1 }

interface Props {
  annee: number
  /** Mois choisi ; null : le plus urgent selon le serveur. */
  mois: number | null
  annees: number[]
  depotManuel: boolean
  onPeriode: (annee: number, mois: number | null) => void
  onOuvrirLot: (nom: string, lotId: number) => void
  /** Fichier déposé depuis la ligne d'un mois : ce mois fait foi. */
  onImporter: (f: File, periode: { annee: number; mois: number }) => void
  onSaisirApplication: (mois: number) => void
  onDonnees: (mois: number, groupe: Groupe) => void
  onBudgets: (mois: number) => void
}

/** Renseigner des données : sélecteur d'année, frise des 12 mois, puis un seul tableau « Données du mois »
 *  (paie, ex-Imports de la paie, et données de pilotage), avec une seule action principale. */
export default function DonneesDuMois(props: Props) {
  const { annee, annees, onPeriode } = props
  const syn = useSynthese(annee, true)
  const d = syn.data?.donnees
  const mois = props.mois ?? d?.mois_urgent ?? null
  const [premier, relais] = useAttente(syn.isPending)
  return (
    <div className={`${premier ? 'chargement' : ''}${relais ? ' relais' : ''}`.trim() || undefined} aria-busy={premier || undefined}>
      <div className="filtres filtres-rapport filtres-puces saisie-periode" role="group" aria-label="Année à renseigner">
        <ChoixUnique
          libelle="Année" valeur={String(annee)} onChange={(v) => onPeriode(Number(v), null)}
          options={annees.map((a) => ({ valeur: String(a), nom: String(a) }))}
        />
      </div>
      {premier ? (
        <MoisSquelette mois={props.mois} />
      ) : syn.isError || !d || mois === null ? (
        <Etat type={etatErreur(syn.error)} onRetry={() => syn.refetch()} enCours={syn.isFetching} />
      ) : (
        <>
          <div className="frise-annee" role="group" aria-label={`Mois de ${annee}`}>
            {MOIS_COURTS.map((court, i) => {
              const [ton, lib] = etatFrise(d.mois[i], i + 1 > d.mois_ecoules)
              return (
                <button key={court} type="button" aria-pressed={i + 1 === mois} aria-label={`${MOIS[i]} : ${lib}`} onClick={() => onPeriode(annee, i + 1)}>
                  <b>{court}</b>
                  <span className={ton}><span aria-hidden="true">{ICONE[ton]}</span> {lib}</span>
                </button>
              )
            })}
          </div>
          <TableauMois {...props} mois={mois} infos={d.mois[mois - 1]} aVenir={mois > d.mois_ecoules} />
        </>
      )}
    </div>
  )
}

/** Premier chargement : frise des 12 mois et tableau « Données du mois » à leur forme, états en squelette. */
function MoisSquelette({ mois }: { mois: number | null }) {
  const avecLecture = usePeut('import:read')
  const avecMarge = usePeut('marge:read')
  const groupes = avecLecture ? GROUPES.filter((g) => !g.marge || avecMarge) : []
  const ligne = (titre: string, cle: string) => (
    <tr key={cle}>
      <th scope="row">{titre}</th>
      <td><span className="statut inactif sk-texte">À renseigner</span></td>
      <td />
      <td />
    </tr>
  )
  return (
    <>
      <div className="frise-annee" role="group" aria-label="Mois de l’année">
        {MOIS_COURTS.map((court, i) => (
          <button key={court} type="button" disabled aria-pressed={i + 1 === mois}>
            <b>{court}</b>
            <span className="f sk-texte">Aucune donnée</span>
          </button>
        ))}
      </div>
      <section className="bloc">
        <h2>Données du mois — <span className="sk-texte">{mois ? MOIS[mois - 1] : 'Mois'} 0000</span></h2>
        <table className="dense donnees-mois">
          <thead>
            <tr><th scope="col">Données</th><th scope="col" className="libelle">État</th><th scope="col" className="libelle">Détail</th><th scope="col"><span className="sr-only">Action</span></th></tr>
          </thead>
          <tbody>
            <tr className="groupe"><th scope="rowgroup" colSpan={4}>Paie</th></tr>
            {ligne('Paie du mois', 'paie')}
            <tr className="groupe"><th scope="rowgroup" colSpan={4}>Pilotage</th></tr>
            {groupes.map((g) => ligne(g.titre, g.id))}
            {ligne('Budgets', 'budgets')}
          </tbody>
        </table>
      </section>
    </>
  )
}

function TableauMois({ annee, mois, infos, aVenir, depotManuel, onOuvrirLot, onImporter, onSaisirApplication, onDonnees, onBudgets }: Props & { mois: number; infos: MoisSynthese | undefined; aVenir: boolean }) {
  const avecLecture = usePeut('import:read')
  const avecMarge = usePeut('marge:read')
  const periode = `${MOIS[mois - 1]} ${annee}`
  const dePeriode = deMois(periode.toLowerCase())
  const groupes = avecLecture ? GROUPES.filter((g) => !g.marge || avecMarge) : []
  const montres = new Set(groupes.map((g) => g.id))
  // Nombre fixe d'appels (règle des hooks) ; seuls les groupes permis sont chargés.
  const vues = {
    ca_marge: useSaisies('ca_marge', annee, mois, montres.has('ca_marge')),
    activite: useSaisies('activite', annee, mois, montres.has('activite')),
    obj_ca_marge: useSaisies('obj_ca_marge', annee, mois, montres.has('obj_ca_marge')),
    obj_activite: useSaisies('obj_activite', annee, mois, montres.has('obj_activite')),
  }
  const pilotage = usePilotage(annee, mois, true)
  const dossier = useFichiersDossier()
  const [analyse, setAnalyse] = useState<string>()
  const [erreur, setErreur] = useState<string>()
  const fichierRef = useRef<HTMLInputElement>(null)

  const fichiers = (dossier.data?.fichiers ?? [])
    .filter((f) => f.annee === annee && f.mois === mois)
    .sort((a, b) => (RANG[b.etat] ?? 0) - (RANG[a.etat] ?? 0) || (b.recu_le ?? b.modifie_le).localeCompare(a.recu_le ?? a.modifie_le))
  const sansMois = (dossier.data?.fichiers ?? []).filter((f) => f.etat === 'mois_introuvable')

  const analyser = async (f: FichierDossier) => {
    setAnalyse(f.nom)
    setErreur(undefined)
    try {
      const lot = await analyserFichierDossier(f.nom)
      onOuvrirLot(f.nom, lot.id)
    } catch (e) {
      setErreur(e instanceof ApiError && e.status === 409 && e.info?.lot_id ? 'Ce fichier a déjà été importé et enregistré.' : e instanceof Error ? e.message : 'Analyse impossible.')
      void dossier.refetch()
    } finally {
      setAnalyse(undefined)
    }
  }

  // ---- ligne Paie ----
  const paie: EtatCase = infos?.paie ?? 'vide'
  const premier = fichiers[0]
  const [statut, libelle] = ((): [string, string] => {
    if (paie === 'ok') return ['actif', 'Intégrée']
    if (paie === 'ko') return ['ko', premier?.etat === 'fichier_a_regler' || premier?.etat === 'trop_volumineux' ? 'Fichier non lu' : 'À corriger']
    if (paie === 'conf') return ['manque', 'Mois à confirmer']
    if (paie === 'enc') return ['manque', 'Intégration en cours']
    if (premier?.etat === 'a_traiter') return ['manque', 'À analyser']
    return aVenir ? ['inactif', 'À recevoir'] : ['manque', 'À importer']
  })()
  const actionPaie = ((): { texte: string; faire: () => void } | null => {
    if (!premier) return null
    if ((premier.etat === 'en_verification' || premier.etat === 'fichier_a_regler') && premier.lot_id !== null) {
      const lot = premier.lot_id
      const texte = paie === 'conf' ? 'Confirmer le mois' : paie === 'enc' ? 'Terminer l’intégration' : premier.etat === 'fichier_a_regler' || paie === 'ko' ? 'Corriger' : 'Voir'
      return { texte, faire: () => onOuvrirLot(premier.nom, lot) }
    }
    if (premier.etat === 'a_traiter' || premier.etat === 'annule') return { texte: analyse === premier.nom ? 'Analyse…' : 'Analyser maintenant', faire: () => void analyser(premier) }
    return null
  })()
  const paieUrgente = paie !== 'ok' && (actionPaie !== null || (!aVenir && depotManuel && !premier))
  const rapport = paie === 'ok' ? fichiers.find((f) => f.etat === 'importe' && f.lot_id !== null) : undefined

  // ---- lignes Pilotage ----
  const lignes = groupes.map((g) => ({ ...g, etat: etatGroupe(vues[g.id].data), erreur: vues[g.id].isError, vue: vues[g.id] }))
  const nbBudgets = pilotage.data ? Object.values(pilotage.data.budgets).flat().filter((x) => x.valeur !== null).length : 0
  const budgets: 'ok' | 'vide' | 'charge' = !pilotage.data ? 'charge' : nbBudgets > 0 ? 'ok' : 'vide'
  const premiereVide = paieUrgente ? null : lignes.find((l) => l.etat.e !== 'ok')?.id ?? (budgets !== 'ok' ? 'budgets' : null)
  const faits = (paie === 'ok' ? 1 : 0) + lignes.filter((l) => l.etat.e === 'ok').length + (budgets === 'ok' ? 1 : 0)
  const total = 2 + lignes.length

  const autres = (
    <span className="sec">
      Autres moyens : <Bouton variante="lien" onClick={() => onSaisirApplication(mois)}>saisir dans l’application</Bouton>
      {depotManuel && <> · <a className="bouton bouton-lien" href={urlModele(annee, mois)} download>modèle Excel vide</a> · <a className="bouton bouton-lien" href={urlModele()} download>modèle sur plusieurs mois</a></>}
    </span>
  )
  const detailPaie: ReactNode = premier ? (
    <>
      {premier.nom} · reçu le {recuLe(premier.recu_le ?? premier.modifie_le, true)}
      {premier.etat === 'trop_volumineux' && ' · trop volumineux (20 Mo maximum)'}
      {fichiers.slice(1).map((f) => (
        <span key={f.nom} className="sec">{f.etat === 'importe' ? 'Envoi précédent' : 'Autre envoi'} : {f.nom}, reçu le {recuLe(f.recu_le ?? f.modifie_le, true)}</span>
      ))}
      {paie !== 'ok' && !actionPaie && autres}
    </>
  ) : paie === 'ok' ? (
    'Paie enregistrée (envoi manuel ou saisie dans l’application).'
  ) : (
    <>
      {dossier.data?.actif ? 'Aucun fichier pour l’instant ; il apparaîtra dès son dépôt dans le dossier de paie.' : 'Aucune paie pour ce mois.'}
      {autres}
    </>
  )
  const bouton = (prim: boolean, children: ReactNode, onClick: () => void, aria?: string) => (
    <Bouton variante={prim ? 'primaire' : 'secondaire'} onClick={onClick} aria-label={aria}>{children}</Bouton>
  )
  // Ouvre une page de saisie : libellé court (le mois est dans le titre du tableau), nom complet pour les lecteurs d'écran.
  const boutonPage = (prim: boolean, texte: string, onClick: () => void) =>
    bouton(prim, <>{texte}<span aria-hidden="true"> →</span></>, onClick, `${texte} ${dePeriode} →`)
  const celluleActionPaie = actionPaie ? (
    bouton(true, actionPaie.texte, actionPaie.faire, `${actionPaie.texte} : ${premier!.nom}`)
  ) : paie === 'ok' && (rapport || depotManuel) ? (
    // Paie intégrée : un fichier plus à jour se dépose ici ; l'import le contrôle puis remplace la paie du mois.
    <span className="actions-paie">
      {rapport && <a className="bouton bouton-secondaire" href={urlRapport(rapport.lot_id!)} download>Voir le rapport<span className="bouton-icone" aria-hidden="true"><FileDown size={16} /></span></a>}
      {depotManuel && <ChoixFichier libelle="Remplacer le fichier" icone={<RefreshCw size={16} />} accept={ACCEPT_IMPORT} inputRef={fichierRef} onFichier={(f) => f && onImporter(f, { annee, mois })} />}
    </span>
  ) : paie !== 'ok' && !premier && depotManuel ? (
    <ChoixFichier libelle="Importer l’export de paie" icone={<Upload size={16} />} variante={paieUrgente ? 'primaire' : 'secondaire'} accept={ACCEPT_IMPORT} inputRef={fichierRef} onFichier={(f) => f && onImporter(f, { annee, mois })} />
  ) : null

  const etatLigne = (l: (typeof lignes)[number]) =>
    l.erreur ? <span className="statut inactif">Non lu</span>
      : l.etat.e === 'charge' ? <span className="statut inactif">…</span>
      : l.etat.e === 'ok' ? <span className="statut actif">Renseigné</span>
      : l.etat.e === 'partiel' ? <span className="statut manque">En partie</span>
      : <span className="statut manque">À renseigner</span>

  return (
    <>
      {sansMois.length > 0 && (
        <p className="avis-ref">
          <span aria-hidden="true">⚠ </span>
          {sansMois.length === 1 ? '1 fichier du dossier de paie n’a pas de mois reconnu' : `${sansMois.length} fichiers du dossier de paie n’ont pas de mois reconnu`} ({sansMois.map((f) => f.nom).join(', ')}) : choisissez le mois dans « Tous les fichiers du dossier de paie », sous le tableau.
        </p>
      )}
      {erreur && <p className="bandeau ko" role="alert">{erreur}</p>}
      <section className="bloc">
        <h2>
          Données du mois — {periode}
          <span className={`niv ${faits === total ? 'ok' : 'att'}`}>{faits} sur {total}</span>
        </h2>
        <table className="dense donnees-mois">
          <caption className="sr-only">Données {dePeriode} : paie et pilotage</caption>
          <thead>
            <tr><th scope="col">Données</th><th scope="col" className="libelle">État</th><th scope="col" className="libelle">Détail</th><th scope="col"><span className="sr-only">Action</span></th></tr>
          </thead>
          <tbody>
            <tr className="groupe"><th scope="rowgroup" colSpan={4}>Paie</th></tr>
            <tr>
              <th scope="row">Paie du mois</th>
              <td><span className={`statut ${statut}`}>{libelle}</span></td>
              <td>{detailPaie}</td>
              <td>{celluleActionPaie}</td>
            </tr>
            <tr className="groupe"><th scope="rowgroup" colSpan={4}>Pilotage</th></tr>
            {lignes.map((l) => (
              <tr key={l.id}>
                <th scope="row">{l.titre}</th>
                <td>{etatLigne(l)}</td>
                <td>
                  {l.etat.e === 'partiel' ? `${l.etat.r} valeurs sur ${l.etat.a}` : ''}
                  {/* Écart saisie / employés : lu et réglé ici, comme dans la page de saisie. */}
                  {l.vue.data && !l.vue.isPlaceholderData && <ConflitsSaisie vue={l.vue.data} max={2} />}
                </td>
                <td>{boutonPage(l.id === premiereVide, `${l.etat.e === 'ok' ? 'Modifier' : 'Saisir'} ${l.quoi}`, () => onDonnees(mois, l.id))}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">Budgets</th>
              <td>
                {pilotage.isError ? <span className="statut inactif">Non lu</span>
                  : budgets === 'charge' ? <span className="statut inactif">…</span>
                  : budgets === 'ok' ? <span className="statut actif">Renseigné</span>
                  : <span className="statut manque">À renseigner</span>}
              </td>
              <td>
                {budgets === 'vide' && pilotage.data?.reprise
                  ? `Ceux ${deMois(`${MOIS[pilotage.data.reprise.mois - 1]} ${pilotage.data.reprise.annee}`.toLowerCase())} pourront servir de point de départ.`
                  : ''}
              </td>
              <td>{boutonPage(premiereVide === 'budgets', `${budgets === 'ok' ? 'Modifier' : 'Saisir'} les budgets`, () => onBudgets(mois))}</td>
            </tr>
          </tbody>
        </table>
      </section>
      {dossier.data?.actif && (
        <details className="dossier-tous" open={sansMois.length > 0 || undefined}>
          <summary>Tous les fichiers du dossier de paie ({dossier.data.fichiers.length}) et publication automatique</summary>
          <FichiersDossier onOuvrir={onOuvrirLot} />
        </details>
      )}
    </>
  )
}
