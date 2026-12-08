import type { ReactNode } from 'react'
import { Link, useNavigate, useNavigationType } from 'react-router-dom'
import type { Miette } from './EntetePage'

interface Props {
  /** Parents, du plus haut au plus proche. */
  fil: Miette[]
  /** Page affichée, dernier maillon (texte ou sélecteur des pages sœurs). */
  courant: ReactNode
  /** Action du bouton Retour ; par défaut, page précédente si on y est venu en naviguant, sinon le parent le plus proche. */
  onRetour?: () => void
  desactive?: boolean
  /** Contexte aligné à droite (période comparée, étapes…). */
  children?: ReactNode
}

/** Navigation entre écrans, modèle de la Répartition des charges : « ← Retour » | fil d'Ariane | contexte à droite. */
export default function FilNav({ fil, courant, onRetour, desactive, children }: Props) {
  const navigate = useNavigate()
  const type = useNavigationType()
  const parent = fil[fil.length - 1]
  const retour = onRetour ?? parent.onClick ?? (() => (type === 'PUSH' || !parent.to ? navigate(-1) : navigate(parent.to)))
  return (
    <div className="fil-nav">
      <button type="button" className="bouton bouton-secondaire petit" id="retour" onClick={retour} disabled={desactive} aria-label={`Retour : ${parent.lib}`}>← Retour</button>
      <span className="fil-sep" aria-hidden="true" />
      <nav aria-label="Fil d’Ariane">
        <ol>
          {fil.map((m) => (
            <li key={m.lib}>
              {m.to !== undefined
                ? <Link to={m.to}>{m.lib}</Link>
                : <button type="button" className="fil-lien" onClick={m.onClick ?? retour} disabled={desactive}>{m.lib}</button>}
            </li>
          ))}
          <li>{typeof courant === 'string' ? <span aria-current="page">{courant}</span> : courant}</li>
        </ol>
      </nav>
      {children}
    </div>
  )
}
