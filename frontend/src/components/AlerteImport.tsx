import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useImportsATraiter, type ImportATraiter } from '../api/saisie'
import { useAuth } from '../auth/AuthContext'
import { paieDe } from '../lib/format'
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

/** Phrase de l'alerte (maquette de l'Administration) : un titre en gras, puis une phrase. */
function phrase(lot: ImportATraiter) {
  const paie = paieDe(lot.mois)
  const titre = (t: string, suite: string) => <><b>{t}</b>{` ${suite}`}</>
  if (lot.code) {
    // Problème du fichier entier : phrase du serveur ; à défaut, son titre.
    const suite = lot.phrase || `${lot.raison.replace(/\.$/, '')} (${lot.fichier_nom}).`
    return lot.code.startsWith('MOIS_')
      ? titre('Mois du fichier de paie à confirmer.', suite)
      : titre(`Fichier de paie${lot.mois ? ` ${paie.slice('la paie '.length)}` : ''} non lu.`, suite)
  }
  if (lot.statut === 'pret') {
    return titre(`Intégration de ${paie} non terminée.`, 'Les contrôles sont faits ; il reste à intégrer le fichier.')
  }
  // Fichier lu mais refusé : nombre d'anomalies bloquantes, jamais « 0 » (contrôle à reprendre).
  const n = lot.nb_bloquants ?? 0
  return titre(`Import de ${paie} à corriger.`, n
    ? `${n} problème${n > 1 ? 's bloquent' : ' bloque'} l’intégration de ${lot.fichier_nom}.`
    : `Le contrôle de ${lot.fichier_nom} est à reprendre.`)
}

/** Alerte d'un import à traiter, en haut des pages (sauf l'écran d'import) : impossible à fermer, elle
 *  disparaît toute seule une fois le problème réglé. Un seul bouton, qui ouvre le fichier. La région
 *  annoncée reste montée ; seul son contenu change (annonce fiable, WCAG 4.1.3). */
export default function AlerteImport({ lots }: { lots: ImportATraiter[] }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // Accueil de l'Administration : ses cartes portent déjà les problèmes. Écran d'import : le fichier y est ouvert (en attendant une adresse par étape).
  const lot = pathname === '/admin' || pathname.startsWith(ECRAN_IMPORT) ? undefined : lots[0]
  const autres = lots.length - 1
  return (
    <div role="status" className={lot ? 'alerte-import' : undefined}>
      {lot && (
        <>
          <p>
            {phrase(lot)}
            {autres > 0 && ` Et ${autres} autre${autres > 1 ? 's' : ''} fichier${autres > 1 ? 's' : ''}.`}
          </p>
          <Bouton className="petit" onClick={() => navigate(ECRAN_IMPORT, { state: { ouvrirLot: { id: lot.id, nom: lot.fichier_nom } } })}>{lot.action}</Bouton>
        </>
      )}
    </div>
  )
}
