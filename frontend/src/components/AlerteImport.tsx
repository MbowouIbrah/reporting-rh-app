import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useImportsATraiter, type ImportATraiter } from '../api/saisie'
import { useAuth } from '../auth/AuthContext'
import { PaieDe, recuLe } from '../lib/format'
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

/** Phrase de l'alerte (maquette du parcours paie) : prête à intégrer, bloquée, ou fichier non lu ;
 *  avec la réception du fichier et le mois sur lequel les rapports restent. */
function phrase(lot: ImportATraiter) {
  const Paie = PaieDe(lot.mois)
  const recu = recuLe(lot.recu_le, true)
  const fichier = `${lot.fichier_nom}${recu ? `, reçu le ${recu}` : ''}`
  const sur = lot.dernier_mois ? ` restent sur ${lot.dernier_mois}` : ''
  if (!lot.code && lot.statut === 'pret') {
    return <><strong><span aria-hidden="true">⚠ </span>{`${Paie} est prête à intégrer.`}</strong>{' Toutes les anomalies bloquantes sont traitées ; il reste à cliquer sur « Intégrer ».'}</>
  }
  if (!lot.code && lot.statut === 'rejete') {
    // Fichier lu mais refusé : nombre d'anomalies bloquantes, jamais « 0 » (contrôle à reprendre).
    const n = lot.nb_bloquants ?? 0, s = n > 1 ? 's' : ''
    return <><strong><span aria-hidden="true">⛔ </span>{`${Paie} est bloquée : ${n ? `${n} anomalie${s} bloquante${s} à corriger` : 'contrôle à reprendre'}`}</strong>{` (${fichier}).${sur ? ` Les rapports${sur}.` : ''}`}</>
  }
  // Titre du serveur repris en milieu de phrase : minuscule initiale, sauf sigle (« CSV… ») ou nom propre en tête.
  const sigle = lot.raison.length > 1 && lot.raison.charAt(1) === lot.raison.charAt(1).toUpperCase() && /\p{L}/u.test(lot.raison.charAt(1))
  const raison = sigle ? lot.raison : lot.raison.charAt(0).toLowerCase() + lot.raison.slice(1)
  return <><strong><span aria-hidden="true">⛔ </span>{`Fichier de paie non lu : ${raison}.`}</strong>{` ${fichier}. Rien n’est enregistré${sur ? ` ; les rapports${sur}` : ''}.`}</>
}

/** Alerte d'un import à traiter, en haut des pages (sauf l'écran d'import) : impossible à fermer, elle
 *  disparaît toute seule une fois le problème réglé. Un seul bouton, qui ouvre le fichier. La région
 *  annoncée reste montée ; seul son contenu change (annonce fiable, WCAG 4.1.3). */
export default function AlerteImport({ lots }: { lots: ImportATraiter[] }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // Accueil de l'Administration : ses cartes portent déjà les problèmes.
  const lot = pathname.startsWith(ECRAN_IMPORT) || pathname === '/admin' ? undefined : lots[0]
  const autres = lots.length - 1
  return (
    <div role="status" className={lot ? `alerte-import${lot.statut === 'pret' && !lot.code ? ' prete' : ''}` : undefined}>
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
