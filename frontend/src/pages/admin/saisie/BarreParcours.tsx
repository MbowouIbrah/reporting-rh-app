import type { ReactNode } from 'react'
import FilNav from '../../../components/FilNav'

interface Props {
  /** Écran auquel le retour ramène. */
  libelle: string
  /** Écran affiché. */
  courant: string
  onRetour: () => void
  desactive?: boolean
  /** Fil d'étapes, aligné à droite de la barre. */
  children?: ReactNode
}

/** Barre du parcours de saisie : « ← Retour » | Administration › écran précédent › écran affiché | étapes à droite. */
export default function BarreParcours({ libelle, courant, onRetour, desactive, children }: Props) {
  return (
    <FilNav fil={[{ lib: 'Administration', to: '/admin' }, { lib: libelle, onClick: onRetour }]} courant={courant} onRetour={onRetour} desactive={desactive}>
      {children}
    </FilNav>
  )
}
