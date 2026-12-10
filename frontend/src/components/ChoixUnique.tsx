import { useEffect, useId, useRef, useState } from 'react'

interface Props {
  libelle: string
  options: { valeur: string; nom: string }[]
  valeur: string
  onChange: (v: string) => void
}

/** Filtre à un seul choix, au rendu des autres filtres (puce « Libellé : valeur ▾ » et menu de l'appli,
 *  pas la liste native du navigateur). Flèches, Entrée et Échap au clavier ; un clic à côté ferme. */
export default function ChoixUnique({ libelle, options, valeur, onChange }: Props) {
  const id = useId()
  const racine = useRef<HTMLDivElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const [ouvert, setOuvert] = useState(false)
  const [actif, setActif] = useState(0)
  const courant = options.find((o) => o.valeur === valeur)

  useEffect(() => {
    if (!ouvert) return
    const dehors = (e: MouseEvent) => {
      if (!racine.current?.contains(e.target as Node)) setOuvert(false)
    }
    document.addEventListener('mousedown', dehors)
    return () => document.removeEventListener('mousedown', dehors)
  }, [ouvert])

  const ouvrir = () => {
    setActif(Math.max(0, options.findIndex((o) => o.valeur === valeur)))
    setOuvert(true)
  }
  const choisir = (v: string) => {
    setOuvert(false)
    bouton.current?.focus()
    if (v !== valeur) onChange(v)
  }

  const clavier = (e: React.KeyboardEvent) => {
    if (!ouvert) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ouvrir() }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOuvert(false); bouton.current?.focus() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActif((i) => Math.min(i + 1, options.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choisir(options[actif].valeur) }
  }

  return (
    <div className="filtre multi-choix choix-unique" ref={racine} onKeyDown={clavier}>
      <span id={`${id}-lib`}>{libelle}</span>
      <button
        ref={bouton} type="button" className="multi-bouton"
        aria-haspopup="listbox" aria-expanded={ouvert} aria-controls={`${id}-menu`}
        aria-labelledby={`${id}-lib ${id}-val`}
        aria-activedescendant={ouvert ? `${id}-${actif}` : undefined}
        onClick={() => (ouvert ? setOuvert(false) : ouvrir())}
      >
        <span id={`${id}-val`}>{courant?.nom ?? valeur}</span>
      </button>
      {ouvert && (
        <ul id={`${id}-menu`} className="multi-menu choix-unique-menu" role="listbox" aria-label={libelle}>
          {options.map((o, i) => (
            <li
              key={o.valeur} id={`${id}-${i}`} role="option" aria-selected={o.valeur === valeur}
              className={i === actif ? 'actif' : undefined}
              onMouseEnter={() => setActif(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choisir(o.valeur)}
            >
              {o.nom}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
