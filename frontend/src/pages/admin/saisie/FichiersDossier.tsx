import { usePeut } from '../../../auth/AuthContext'
import { useState } from 'react'
import { ApiError } from '../../../api/client'
import { analyserFichierDossier, reglerPublicationAuto, useFichiersDossier, usePublicationAuto, type EtatFichier, type FichierDossier } from '../../../api/saisie'
import { Badge, Bouton } from '../../../components/Kit'
import { MOIS, recuLe } from '../../../lib/format'

const ETATS: Record<EtatFichier, { libelle: string; ton: 'neutre' | 'succes' | 'alerte' | 'erreur' | 'info' }> = {
  a_traiter: { libelle: 'À analyser', ton: 'info' },
  en_verification: { libelle: 'En vérification', ton: 'erreur' },
  fichier_a_regler: { libelle: 'Non lu : à régler', ton: 'erreur' },
  importe: { libelle: 'Importé', ton: 'succes' },
  annule: { libelle: 'Annulé', ton: 'neutre' },
  mois_introuvable: { libelle: 'Mois à choisir', ton: 'erreur' },
}

/** Fichier qui ne peut pas avancer sans l'admin : ligne sur fond rouge (maquette du parcours paie). */
const A_CORRIGER: EtatFichier[] = ['fichier_a_regler', 'mois_introuvable']


interface Props {
  /** Ouvre le lot d'un fichier reçu, comme après l'envoi d'un fichier. */
  onOuvrir: (nom: string, lotId: number) => void
}

/** Fichiers de paie reçus par le dossier surveillé (retirés du dossier dès réception) : état de chacun, analyse à la demande. */
export default function FichiersDossier({ onOuvrir }: Props) {
  const q = useFichiersDossier()
  const [enCours, setEnCours] = useState<number>()
  const [erreur, setErreur] = useState<string>()
  const auto = usePublicationAuto(!!q.data?.actif)
  const [reglage, setReglage] = useState(false)
  const ecriture = usePeut('import:write')
  const basculer = async (actif: boolean) => {
    setReglage(true)
    setErreur(undefined)
    try {
      await reglerPublicationAuto(actif)
      await auto.refetch()
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Réglage impossible.')
    } finally {
      setReglage(false)
    }
  }

  const analyser = async (f: FichierDossier, periode?: { annee: number; mois: number }) => {
    setEnCours(f.id)
    setErreur(undefined)
    try {
      const lot = await analyserFichierDossier(f.id, periode)
      onOuvrir(f.nom, lot.id)
    } catch (e) {
      setErreur(e instanceof ApiError && e.status === 409 && e.info?.lot_id ? 'Ce fichier a déjà été importé et enregistré.' : e instanceof Error ? e.message : 'Analyse impossible.')
      void q.refetch()
    } finally {
      setEnCours(undefined)
    }
  }

  const fichiers = q.data?.fichiers ?? []
  return (
    <section className="dossier-paie" aria-label="Fichiers reçus par le dossier de paie">
      <div className="dossier-paie-entete">
        <h3 className="saisie-sous-bandeau">FICHIERS REÇUS PAR LE DOSSIER DE PAIE</h3>
        <div className="dossier-paie-actions">
        {q.data?.actif && auto.data && (
          <label className="admin-case" title="Un fichier sans problème, ou dont le dernier problème vient d’être réglé, est rendu disponible sans clic. Jamais quand il modifie des lignes déjà enregistrées.">
            <input type="checkbox" checked={auto.data.actif} disabled={reglage || !ecriture} onChange={(e) => void basculer(e.target.checked)} />{' '}
            Publication automatique
          </label>
        )}
        <Bouton variante="lien" onClick={() => void q.refetch()} disabled={q.isFetching}>Actualiser</Bouton>
        </div>
      </div>
      {erreur && <p className="bandeau ko" role="alert">{erreur}</p>}
      {q.isLoading ? (
        <p className="note">Chargement…</p>
      ) : q.isError ? (
        <p className="note">La liste des fichiers reçus n’a pas pu être lue. Utilisez l’envoi manuel ou actualisez.</p>
      ) : !q.data?.actif ? (
        <p className="note">Dossier de paie non configuré (IMPORT_DIR) : utiliser l’envoi manuel.</p>
      ) : fichiers.length === 0 ? (
        <p className="note">Aucun fichier reçu pour l’instant : un fichier déposé dans le dossier de paie apparaît ici quelques secondes après.</p>
      ) : (
        <>
        <p className="note">Les imports à traiter sont toujours en tête de liste.</p>
        <table className="dense dossier-paie-liste">
          <thead>
            <tr><th className="libelle">Mois</th><th className="libelle">Fichier</th><th className="libelle">Reçu le</th><th className="libelle">Statut</th><th className="libelle"><span className="sr-only">Action</span></th></tr>
          </thead>
          <tbody>
            {fichiers.map((f) => (
              <Ligne key={f.id} f={f} ecriture={ecriture} occupe={enCours !== undefined} analyse={enCours === f.id} onVoir={() => f.lot_id && onOuvrir(f.nom, f.lot_id)} onAnalyser={(p) => void analyser(f, p)} />
            ))}
          </tbody>
        </table>
        </>
      )}
    </section>
  )
}

function Ligne({ f, ecriture, occupe, analyse, onVoir, onAnalyser }: {
  f: FichierDossier
  ecriture: boolean
  occupe: boolean
  analyse: boolean
  onVoir: () => void
  onAnalyser: (periode?: { annee: number; mois: number }) => void
}) {
  const [choix, setChoix] = useState({ annee: String(new Date().getFullYear()), mois: '' })
  const etat = ETATS[f.etat]
  return (
    <tr className={A_CORRIGER.includes(f.etat) ? 'a-corriger' : undefined}>
      <td>{f.mois && f.annee ? `${MOIS[f.mois - 1]} ${f.annee}` : '—'}</td>
      <td>{f.nom}</td>
      <td>{recuLe(f.recu_le, true)}</td>
      <td><Badge ton={etat.ton}>{etat.libelle}</Badge></td>
      <td>{ecriture && <>
        {f.etat === 'en_verification' && f.lot_id !== null && (
          <Bouton variante="secondaire" onClick={onVoir} aria-label={`Voir ${f.nom}`}>Voir</Bouton>
        )}
        {f.etat === 'fichier_a_regler' && f.lot_id !== null && (
          <Bouton variante="secondaire" onClick={onVoir} aria-label={`Corriger ${f.nom}`}>Corriger</Bouton>
        )}
        {(f.etat === 'a_traiter' || f.etat === 'annule') && (
          <Bouton variante="secondaire" disabled={occupe} onClick={() => onAnalyser()} aria-label={`Analyser maintenant ${f.nom}`}>
            {analyse ? 'Analyse…' : 'Analyser maintenant'}
          </Bouton>
        )}
        {f.etat === 'mois_introuvable' && (
          <form className="dossier-paie-mois" aria-label={`Choix du mois de ${f.nom}`} onSubmit={(e) => {
            e.preventDefault()
            onAnalyser({ annee: Number(choix.annee), mois: Number(choix.mois) })
          }}>
            <select aria-label={`Mois de ${f.nom}`} value={choix.mois} onChange={(e) => setChoix({ ...choix, mois: e.target.value })}>
              <option value="" disabled>Mois…</option>
              {MOIS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <input type="number" aria-label={`Année de ${f.nom}`} min={2000} max={2100} value={choix.annee} onChange={(e) => setChoix({ ...choix, annee: e.target.value })} />
            <button type="submit" className="bouton bouton-secondaire" disabled={occupe || !choix.mois || !choix.annee}>{analyse ? 'Analyse…' : 'Analyser'}</button>
          </form>
        )}
      </>}</td>
    </tr>
  )
}
