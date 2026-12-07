import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useImportsATraiter, type ImportATraiter } from '../api/saisie'
import { useAuth } from '../auth/AuthContext'
import { PaieDe } from '../lib/format'
import { Bouton } from './Kit'

/** Écran où l'import se règle : l'alerte n'y est pas répétée (la liste du dossier y met ces fichiers en tête). */
export const ECRAN_IMPORT = '/admin/saisie'

/** Imports à traiter, pour l'alerte et le compteur du menu (administrateurs des imports seulement).
 *  Un seul appel, dans le gabarit commun, partagé par l'alerte et le menu. */
export function useAlerteImport(): ImportATraiter[] {
  const { can } = useAuth()
  const { pathname } = useLocation()
  const actif = can('import:write')
  const q = useImportsATraiter(actif)
  const { refetch } = q
  // Relu à chaque changement de page : l'alerte disparaît dès que le problème est réglé.
  useEffect(() => { if (actif) void refetch() }, [pathname, actif, refetch])
  return actif ? q.data ?? [] : []
}

/** Phrase de l'alerte : la paie du mois prête à intégrer ou bloquée ; sinon le fichier et sa raison. */
function phrase(lot: ImportATraiter) {
  const Paie = PaieDe(lot.mois)
  if (lot.mois && !lot.code && lot.statut === 'pret') {
    return <><strong>{`${Paie} est prête à intégrer.`}</strong>{` Toutes les anomalies bloquantes sont traitées ; il reste à cliquer sur « ${lot.action} ».`}</>
  }
  if (lot.mois && !lot.code && lot.statut === 'rejete' && lot.nb_bloquants) {
    const n = lot.nb_bloquants, s = n > 1 ? 's' : ''
    return <><strong>{`${Paie} est bloquée : ${n} anomalie${s} bloquante${s} à corriger`}</strong>{` (${lot.fichier_nom}).`}</>
  }
  return <><strong>Import à traiter</strong> — {lot.fichier_nom} : {lot.raison}.</>
}

/** Alerte d'un import à traiter, en haut des pages (sauf l'écran d'import) : impossible à fermer, elle
 *  disparaît toute seule une fois le problème réglé. Un seul bouton, qui ouvre le fichier. La région
 *  annoncée reste montée ; seul son contenu change (annonce fiable, WCAG 4.1.3). */
export default function AlerteImport({ lots }: { lots: ImportATraiter[] }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const lot = pathname.startsWith(ECRAN_IMPORT) ? undefined : lots[0]
  const autres = lots.length - 1
  return (
    <div role="status" className={lot ? 'alerte-import' : undefined}>
      {lot && (
        <>
          <p>
            {phrase(lot)}
            {autres > 0 && ` Et ${autres} autre${autres > 1 ? 's' : ''} fichier${autres > 1 ? 's' : ''}.`}
          </p>
          <Bouton onClick={() => navigate(ECRAN_IMPORT, { state: { ouvrirLot: { id: lot.id, nom: lot.fichier_nom } } })}>{lot.action}</Bouton>
        </>
      )}
    </div>
  )
}
