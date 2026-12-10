import { useEffect, useRef, type ReactNode } from 'react'
import { useLocation, type To } from 'react-router-dom'
import FilNav from './FilNav'

/** Élément du fil d'Ariane : un parent (lien qui garde période et filtres, ou étape précédente d'un parcours). */
export interface Miette { lib: string; to?: To; onClick?: () => void }

export type TonStatut = 'att' | 'ok' | 'neutre'

/** `<title>` : « Page · Section · Reporting RH » (parties vides omises). */
export function useTitrePage(...parties: (string | undefined)[]) {
  const titre = [...parties.filter(Boolean), 'Reporting RH'].join(' · ')
  useEffect(() => {
    const avant = document.title
    document.title = titre
    return () => { document.title = avant }
  }, [titre])
}

interface Props {
  /** Parents, du plus haut au plus proche ; absent sur une entrée du menu. */
  fil?: Miette[]
  /** Remplace la page courante du fil (sélecteur des pages sœurs). */
  courante?: ReactNode
  titre: string
  statut?: { ton: TonStatut; lib: string; aide?: string }
  /** Ligne de contexte sous le titre. */
  meta?: ReactNode
  /** Actions à droite : une seule principale. */
  actions?: ReactNode
  /** Filtres en boutons sous le titre. */
  ctx?: ReactNode
  /** Onglets ou étapes attachés au bas de l'en-tête. */
  bas?: ReactNode
  /** Section du titre de l'onglet du navigateur (ex. « Administration »). */
  section?: string
}

/**
 * En-tête commun des pages : bande blanche, « ← Retour » et fil d'Ariane (modèle Répartition des charges),
 * titre + statut, contexte, actions à droite, onglets ou étapes en bas. Titre d'onglet et focus sur le h1
 * à chaque changement d'adresse (annoncé aux lecteurs d'écran).
 */
export default function EntetePage({ fil, courante, titre, statut, meta, actions, ctx, bas, section }: Props) {
  const { pathname } = useLocation()
  const h1 = useRef<HTMLHeadingElement>(null)
  useTitrePage(titre, section && section !== titre ? section : undefined)
  useEffect(() => { h1.current?.focus({ preventScroll: true }) }, [pathname])

  return (
    <header className="ph">
      {fil && fil.length > 0 && <FilNav fil={fil} courant={courante ?? titre} />}
      <div className="ph-titre">
        <div>
          <h1 ref={h1} tabIndex={-1}>
            {titre}
            {statut && <span className={`statut ${statut.ton}`} title={statut.aide}>{statut.lib}</span>}
          </h1>
          {meta && <p className="meta">{meta}</p>}
        </div>
        {actions && <div className="actions">{actions}</div>}
      </div>
      {ctx && <div className="ctx">{ctx}</div>}
      {bas ?? <div className="ph-fin" />}
    </header>
  )
}

/** Onglets soulignés attachés au bas de l'en-tête ; `fin` se pose en bout de ligne (ex. ‹ ›). */
export function OngletsPage({ label, children, fin }: { label: string; children: ReactNode; fin?: ReactNode }) {
  return (
    <div className="ph-onglets">
      <nav aria-label={label}>{children}</nav>
      {fin}
    </div>
  )
}
