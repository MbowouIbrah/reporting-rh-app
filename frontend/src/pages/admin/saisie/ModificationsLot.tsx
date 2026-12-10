import { useState } from 'react'
import { annulerModification, type Lot, type Modification } from '../../../api/saisie'
import Etat, { etatErreur } from '../../../components/Etat'
import { Bouton } from '../../../components/Kit'
import { dateHeure } from '../../../lib/format'
import Volet from './Volet'

/** Modifications actives (règle du serveur) : celles qui comptent dans la version. */
export const nbActives = (j: Modification[]) => j.filter((m) => m.active).length

/** Détail mis en forme : colonne en gras, valeur du fichier atténuée. */
const Detail = ({ m }: { m: Modification }) => (
  <>{m.morceaux.map(([t, style], i) => (style === 'col' ? <strong key={i}>{t}</strong>
    : style === 'origine' ? <span key={i} className="modif-origine">{t}</span> : t))}</>
)

interface Props {
  lotId: number
  /** Journal lu ; absent tant qu'il charge ou s'il n'a pas pu être lu (voir `erreur`). */
  journal: Modification[] | undefined
  /** Lecture du journal en échec : état d'erreur avec « Réessayer ». */
  erreur?: unknown
  onRelire?: () => void
  ouvert: boolean
  onOuvrir: () => void
  /** Lot renvoyé après une annulation (contrôles relancés). */
  onAnnule: (lot: Lot) => void
}

/** Volet « Modifications du fichier » : journal du lot, du plus ancien au plus récent ; « Annuler » ajoute une ligne. */
export default function ModificationsLot({ lotId, journal, erreur, onRelire, ouvert, onOuvrir, onAnnule }: Props) {
  const [confirme, setConfirme] = useState<number>()
  const [envoi, setEnvoi] = useState<{ cours: boolean; erreur?: string }>({ cours: false })

  const annuler = async (ordre: number) => {
    setEnvoi({ cours: true })
    try {
      onAnnule(await annulerModification(lotId, ordre))
      setConfirme(undefined)
      setEnvoi({ cours: false })
    } catch (e) {
      setEnvoi({ cours: false, erreur: e instanceof Error ? e.message : 'Annulation impossible.' })
    }
  }

  const etat = (m: Modification) => {
    if (m.annulee_par !== null) return `Annulée par le n° ${m.annulee_par}`
    if (m.type === 'rattachement') return <span className="note">se défait dans Paramétrage</span>
    if (!m.annulable) return null
    if (confirme === m.ordre)
      return (
        <span className="modif-confirme">
          Annuler le n° {m.ordre} ?
          <Bouton className="petit" onClick={() => annuler(m.ordre)} disabled={envoi.cours}>Oui</Bouton>
          <Bouton className="petit" variante="secondaire" onClick={() => setConfirme(undefined)} disabled={envoi.cours}>Non</Bouton>
        </span>
      )
    return (
      <Bouton className="petit" variante="secondaire" onClick={() => { setConfirme(m.ordre); setEnvoi({ cours: false }) }} disabled={envoi.cours}
        aria-label={`Annuler le n° ${m.ordre}`}>Annuler</Bouton>
    )
  }

  return (
    <Volet titre="Modifications du fichier" valeur={journal ? nbActives(journal) : '…'}
      resume="ce qui a changé depuis la lecture, du plus ancien au plus récent" ouvert={ouvert} onOuvrir={onOuvrir}>
      {envoi.erreur && <p className="champ-erreur" role="alert">{envoi.erreur}</p>}
      {/* Erreur affichée même avec un journal déjà lu : une relecture ratée ne passe pas inaperçue. */}
      {erreur ? <Etat type={etatErreur(erreur)} onRetry={onRelire} /> : null}
      {!journal ? (erreur ? null : <Etat type="chargement" />)
        : journal.length === 0 ? <p className="note">Aucune modification enregistrée pour ce fichier.</p> : (
      <table className="dense">
        <thead>
          <tr><th scope="col" className="num">N°</th><th scope="col">Date</th><th scope="col">Par</th><th scope="col">Action</th>
            <th scope="col">Détail (fichier → retenu)</th><th scope="col" className="num">État</th></tr>
        </thead>
        <tbody>
          {journal.map((m) => (
            <tr key={m.ordre} className={m.annulee ? 'modif-annulee' : undefined}>
              <td className="num">{m.ordre}</td>
              <td>{dateHeure(m.cree_le)}</td>
              <td>{m.auteur_nom}</td>
              <th scope="row">{m.action}</th>
              <td className="modif-detail"><Detail m={m} /></td>
              <td className="modif-etat">{etat(m)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      )}
    </Volet>
  )
}
