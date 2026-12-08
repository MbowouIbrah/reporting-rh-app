import FilNav from '../FilNav'
import type { Libelles } from './Cartes'

/** Fil d'Ariane de la vue d'un axe, avec retour à la vue d'ensemble. */
export default function FilAriane({ nom, lib, search }: { nom: string; lib: Libelles; search: string }) {
  return (
    <FilNav fil={[{ lib: 'Répartition des charges', to: { search, hash: '' } }]} courant={nom}>
      <p className="fil-ctx">{lib.cour}<span className="sep-ctx">comparé à</span>{lib.prec}</p>
    </FilNav>
  )
}
