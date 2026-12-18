import type { KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSynthese, type EtatCase, type EtatMois, type MoisSynthese } from '../../api/admin'
import { useStructure } from '../../api/donnees'
import { useSaisies, type Groupe } from '../../api/pilotage'
import { useFichiersDossier, type EtatFichier, type FichierDossier } from '../../api/saisie'
import { usePeut } from '../../auth/AuthContext'
import { MOIS, MOIS_COURTS } from '../../lib/format'
import Badge, { TexteStatut, type GenreStatut } from '../../v2/Badge'
import LienDoux from '../../v2/LienDoux'
import Progressif, { Val } from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import { EnteteAdmin } from './liste'
import './admin.css'

/* « Renseigner des données » (maquette E.saisie l.2410) : année, frise des 12 mois, données du mois
   (Paie / Pilotage / Budgets) et fichiers reçus par le dossier de paie. Le mois choisi vit dans l'URL
   (?annee=&mois=), comme les liens du moyeu de l'Administration. */

type Statut = [string, GenreStatut?]

/** État du mois dans la frise (maquette etatDuMois()). */
const ETAT: Record<EtatMois, Statut> = {
  valide: ['Validé'], incomplet: ['Incomplet'], en_cours: ['En attente'], a_confirmer: ['À confirmer', 'att'], a_corriger: ['À corriger'],
  aucune: ['À renseigner'],
}
const A_VENIR: Statut = ['À venir']
/** Paie reçue (intégrée ou en cours de contrôle) : le mois n'est plus « à venir ». */
const PAIE_RECUE: EtatCase[] = ['ok', 'enc', 'ko', 'conf']

/** Groupes de pilotage, dans l'ordre de la maquette. */
const PILOTAGE: { groupe: Groupe; lib: string; action: string }[] = [
  { groupe: 'ca_marge', lib: 'Résultats financiers', action: 'Saisir les résultats financiers' },
  { groupe: 'activite', lib: 'Résultats d’activité', action: 'Saisir les résultats d’activité' },
  { groupe: 'obj_ca_marge', lib: 'Objectifs financiers', action: 'Saisir les objectifs financiers' },
  { groupe: 'obj_activite', lib: 'Objectifs d’activité', action: 'Saisir les objectifs d’activité' },
]

const FICHIER: Record<EtatFichier, Statut> = {
  a_traiter: ['En attente'], en_verification: ['En attente'], fichier_a_regler: ['À corriger'], importe: ['Intégrée'],
  annule: ['Ignorée'], mois_introuvable: ['À corriger'],
}

const dateFr = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const nomMois = (m: number) => MOIS[m - 1].toLowerCase()
const lien = (chemin: string, annee: number, mois: number, plus = '') => `/admin/saisie/${chemin}?annee=${annee}&mois=${mois}${plus}`

/** Dernier fichier reçu pour le mois (le plus récent d'abord). */
const fichierDuMois = (fichiers: FichierDossier[], annee: number, mois: number) =>
  fichiers.filter((f) => f.annee === annee && f.mois === mois).sort((a, b) => b.recu_le.localeCompare(a.recu_le))[0]

interface Ligne {
  cle: string
  lib: string
  statut: Statut
  detail: string
  action?: { lib: string; vers: string }
}

/** Ligne de la paie : elle s'importe (maquette : Intégrée, En attente, À venir). */
function lignePaie(e: EtatCase, venir: boolean, f: FichierDossier | undefined, annee: number, mois: number): Ligne {
  const vers = lien('paie', annee, mois)
  if (venir) {
    const suiv = mois === 12 ? 'janvier' : nomMois(mois + 1)
    return { cle: 'paie', lib: 'Paie du mois', statut: A_VENIR, detail: `La paie de ${nomMois(mois)} arrive début ${suiv}.`, action: { lib: 'Envoyer le fichier', vers } }
  }
  if (e === 'ok') return { cle: 'paie', lib: 'Paie du mois', statut: ['Intégrée'], detail: f ? `Paie enregistrée (${f.nom}).` : 'Paie enregistrée.', action: { lib: 'Remplacer le fichier', vers } }
  if (e === 'enc' || e === 'conf') {
    return { cle: 'paie', lib: 'Paie du mois', statut: ['En attente'], detail: f ? `Fichier reçu le ${dateFr(f.recu_le)}, pas encore contrôlé.` : 'Fichier reçu, pas encore contrôlé.', action: { lib: 'Contrôler la paie', vers } }
  }
  if (e === 'ko') return { cle: 'paie', lib: 'Paie du mois', statut: ['À corriger'], detail: 'Le fichier reçu a des points à régler.', action: { lib: 'Contrôler la paie', vers } }
  return { cle: 'paie', lib: 'Paie du mois', statut: ['À importer', 'att'], detail: 'Aucun fichier reçu pour ce mois.', action: { lib: 'Envoyer le fichier', vers } }
}

/** Une ligne de pilotage : « n valeurs sur N » d'après les totaux du mois (serveur). */
function useLignePilotage(p: (typeof PILOTAGE)[number], annee: number, mois: number, venir: boolean): { ligne: Ligne; charge: boolean } {
  const q = useSaisies(p.groupe, annee, mois, !venir)
  const base = { cle: p.groupe, lib: p.lib }
  if (venir) return { ligne: { ...base, statut: A_VENIR, detail: '' }, charge: true }
  const vue = q.data
  const action = { lib: p.action, vers: lien('donnees', annee, mois, `&groupe=${p.groupe}`) }
  if (!vue) return { ligne: { ...base, statut: ['À renseigner'], detail: '', action }, charge: false }
  const n = vue.indicateurs.length
  const faits = vue.indicateurs.filter((i) => vue.totaux[i]?.valeur != null && !vue.totaux[i]?.partiel).length
  const entames = vue.indicateurs.filter((i) => (vue.totaux[i]?.renseignes ?? 0) > 0).length
  const statut: Statut = n > 0 && faits === n ? ['Renseigné'] : entames > 0 ? ['En partie'] : ['À renseigner']
  const detail = entames > 0 ? `${faits} ${faits > 1 ? 'valeurs' : 'valeur'} sur ${n}` : ''
  return { ligne: { ...base, statut, detail, action }, charge: true }
}

function ligneBudgets(e: EtatCase, venir: boolean, annee: number, mois: number): Ligne {
  const base = { cle: 'budgets', lib: 'Budgets du mois' }
  if (venir) return { ...base, statut: A_VENIR, detail: '' }
  const vers = lien('budgets', annee, mois)
  if (e === 'ok') return { ...base, statut: ['Renseigné'], detail: 'Budgets enregistrés.', action: { lib: 'Modifier les budgets', vers } }
  return { ...base, statut: e === 'enc' ? ['En partie'] : ['À renseigner'], detail: '', action: { lib: 'Saisir les budgets', vers } }
}

const fait = (l: Ligne) => l.statut[0] === 'Intégrée' || l.statut[0] === 'Renseigné'
const aFaire = (l: Ligne) => !fait(l) && l.statut[0] !== 'À venir' && !!l.action

export default function Saisie() {
  const [params, setParams] = useSearchParams()
  const ecrire = usePeut('saisie:write')
  const anneeUrl = Number(params.get('annee')) || undefined
  const q = useSynthese(anneeUrl, true)
  const structure = useStructure()
  const fichiers = useFichiersDossier()
  const annee = q.data?.annee ?? anneeUrl ?? new Date().getFullYear()
  const don = q.data?.donnees
  const moisUrl = Number(params.get('mois'))
  const mois = moisUrl >= 1 && moisUrl <= 12 ? moisUrl : don ? (don.aucune_paie ? 1 : don.mois_urgent) : 1
  const ecoules = don?.mois_ecoules ?? 12
  const msyn: MoisSynthese | undefined = don?.mois.find((m) => m.mois === mois)
  // Mois pas encore terminé dont la paie n'est pas arrivée : « À venir » (maquette ; le serveur le dit « incomplet »).
  const venirDe = (m: MoisSynthese | undefined, n: number) => n > ecoules && !PAIE_RECUE.includes(m?.paie ?? 'vide')
  const venir = venirDe(msyn, mois)

  const pilotage = [
    useLignePilotage(PILOTAGE[0], annee, mois, venir),
    useLignePilotage(PILOTAGE[1], annee, mois, venir),
    useLignePilotage(PILOTAGE[2], annee, mois, venir),
    useLignePilotage(PILOTAGE[3], annee, mois, venir),
  ]
  const f = fichierDuMois(fichiers.data?.fichiers ?? [], annee, mois)
  const lignes: [string, Ligne[]][] = [
    ['Paie', [lignePaie(msyn?.paie ?? 'vide', venir, f, annee, mois)]],
    ['Pilotage', pilotage.map((p) => p.ligne)],
    ['Budgets', [ligneBudgets(msyn?.budgets ?? 'vide', venir, annee, mois)]],
  ]
  const toutes = lignes.flatMap(([, ls]) => ls)
  // Le premier élément à traiter porte le bouton principal (maquette, `premier`).
  const premier = toutes.find(aFaire)?.cle
  const chargement = useChargement(q.isFetching || pilotage.some((p) => !p.charge), !!q.data)

  const annees = [...new Set([...(structure.data?.filtres.annees ?? []), annee])].sort()
  const choisirMois = (m: number) => setParams({ annee: String(annee), mois: String(m) }, { replace: true })
  // Frise : flèches gauche / droite, Début / Fin (maquette, « Ce qui change »), le focus suit le mois choisi.
  const clavier = (e: KeyboardEvent<HTMLDivElement>) => {
    const cible = { ArrowLeft: mois - 1, ArrowRight: mois + 1, Home: 1, End: 12 }[e.key]
    if (!cible || cible < 1 || cible > 12) return
    e.preventDefault()
    choisirMois(cible)
    e.currentTarget.querySelectorAll('button')[cible - 1]?.focus()
  }
  const choisirAnnee = (a: number) => setParams({ annee: String(a) }, { replace: true })
  const dossier = fichiers.data

  return (
    <>
      <EnteteAdmin titre="Renseigner des données" lecture={!ecrire}
        sous="Choisissez un mois pour voir où en sont ses données et renseigner ce qui manque." />
      <main className="page">
        <Progressif chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()}>
          <div className="barre-saisie">
            <label className="champ choix-annee">
              <span>Année :</span>
              <select value={annee} onChange={(e) => choisirAnnee(Number(e.target.value))} aria-label="Année">
                {annees.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
          </div>
          <div className="frise" role="list" aria-label={`Mois de ${annee}`} onKeyDown={clavier}>
            {MOIS_COURTS.map((court, i) => {
              const m = don?.mois.find((x) => x.mois === i + 1)
              const [t, g] = venirDe(m, i + 1) ? A_VENIR : ETAT[m?.etat ?? 'aucune']
              return (
                <div role="listitem" key={court}>
                  <button type="button" aria-current={i + 1 === mois ? 'date' : undefined} onClick={() => choisirMois(i + 1)}
                    aria-label={`${MOIS[i]} ${annee} : ${t}`}>
                    <b>{court}</b><Val ms={i * 20}><TexteStatut texte={t} genre={g} /></Val>
                  </button>
                </div>
              )
            })}
          </div>
          <h2 className="section">
            Données du mois : {nomMois(mois)} {annee} <small><Val>{`${toutes.filter(fait).length} sur ${toutes.length} renseignées`}</Val></small>
          </h2>
          <div className="defile">
            <table className="dense t-admin t-donnees-mois">
              <thead>
                <tr><th>Données</th><th>État</th><th>Détail</th><th className="act"><span className="sr">Action</span></th></tr>
              </thead>
              <tbody>
                {lignes.map(([groupe, ls]) => [
                  <tr className="groupe" key={groupe}><td colSpan={4}>{groupe}</td></tr>,
                  ...ls.map((l, i) => (
                    <tr key={l.cle}>
                      <td>{l.lib}</td>
                      <td><Val ms={120 + i * 20}><Badge texte={l.statut[0]} genre={l.statut[1]} /></Val></td>
                      <td className="t-neutre"><Val ms={120 + i * 20}>{l.detail}</Val></td>
                      <td className="act">
                        {ecrire && l.action && (
                          <LienDoux sens="vt-aller" to={l.action.vers} className={`btn compact${premier === l.cle ? ' principal' : ''}`}>
                            {l.action.lib}
                          </LienDoux>
                        )}
                      </td>
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
          <details className="volet-fichiers">
            <summary>Tous les fichiers reçus par le dossier de paie ({dossier?.actif ? dossier.fichiers.length : 0})</summary>
            <div>
              {dossier && !dossier.actif ? (
                <p className="avis info"><span>Le dossier de paie n’est pas encore relié : utilisez l’envoi manuel.</span></p>
              ) : dossier && dossier.fichiers.length === 0 ? (
                <p className="t-neutre">Aucun fichier reçu pour l’instant.</p>
              ) : (
                <div className="defile">
                  <table className="dense t-admin">
                    <thead><tr><th>Fichier</th><th>Reçu le</th><th>Mois de paie</th><th>Statut</th></tr></thead>
                    <tbody>
                      {(dossier?.fichiers ?? []).map((x) => (
                        <tr key={x.id}>
                          <td><code className="code-paie">{x.nom}</code></td>
                          <td>{dateFr(x.recu_le)}</td>
                          <td>{x.annee && x.mois ? `${MOIS[x.mois - 1]} ${x.annee}` : <span className="t-neutre">Non lu</span>}</td>
                          <td><Badge texte={FICHIER[x.etat][0]} genre={FICHIER[x.etat][1]} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </details>
        </Progressif>
      </main>
    </>
  )
}
