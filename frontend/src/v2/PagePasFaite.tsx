import { useLocation } from 'react-router-dom'
import Etat from './Etat'

/** Ancienne version, servie à part pendant la refonte pour comparer. */
const ANCIENNE = 'http://localhost:5191'

/** Écran pas encore refait depuis la maquette : état vide, avec le lien vers l'ancienne version en développement. */
export default function PagePasFaite() {
  const { pathname, search } = useLocation()
  return (
    <main className="page">
      <Etat
        titre="Cet écran n’est pas encore refait."
        texte="Il sera repris depuis la maquette à son tour. Les autres écrans restent accessibles par la barre."
        actions={
          import.meta.env.DEV && (
            <a className="btn principal compact" href={`${ANCIENNE}${pathname}${search}`}>
              Voir l’ancienne version
            </a>
          )
        }
      />
    </main>
  )
}
