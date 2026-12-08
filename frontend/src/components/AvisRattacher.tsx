import { Link } from 'react-router-dom'
import { useColonnesATraiter } from '../api/parametrage'
import { useAuth } from '../auth/AuthContext'

/** Avis « N colonnes du fichier de paie ne vont dans aucune rubrique (…) · Rattacher » : colonnes du dernier
 *  fichier ni additionnées ni ignorées, leur montant n'est compté nulle part. Rien sans le droit de les traiter
 *  (referentiel:write) ni sans colonne à traiter. `page` : Renseigner des données (« Rattacher ») ou Rubriques
 *  (« Les rattacher »). */
export default function AvisRattacher({ page = 'saisie' }: { page?: 'saisie' | 'rubriques' }) {
  const { can } = useAuth()
  const droit = can('referentiel:write')
  const q = useColonnesATraiter(droit)
  const n = q.data?.nombre ?? 0
  if (!droit || !n) return null
  const un = n === 1
  const verbe = page === 'saisie'
    ? (un ? 'ne va dans aucune rubrique' : 'ne vont dans aucune rubrique')
    : (un ? 'n’est additionnée dans aucune rubrique' : 'ne sont additionnées dans aucune rubrique')
  return (
    <p className="avis avis-ref">
      <span aria-hidden="true">⚠</span>
      <span>
        {n} {un ? 'colonne' : 'colonnes'} du fichier de paie {verbe} ({q.data!.colonnes.join(', ')}).
      </span>
      <Link className="bouton bouton-secondaire petit" to="/admin/correspondance">
        {page === 'saisie' ? 'Rattacher' : un ? 'La rattacher' : 'Les rattacher'}
      </Link>
    </p>
  )
}
