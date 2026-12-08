import type { ReactNode } from 'react'

export interface ItemGroupe {
  id: string
  titre: string
  compte?: { texte: string; ton: 'ko' | 'attention' | 'ok' | 'info' }
  /** Groupe pas encore accessible (fichier non lu) : affiché grisé sous « Après lecture du fichier ». */
  desactive?: boolean
}

interface Props {
  items: ItemGroupe[]
  actif?: string
  onChoisir: (id: string) => void
  /** Seul endroit qui dit où en est la paie : en tête de la colonne. */
  etat?: { texte: string; ton: 'ko' | 'ok' }
  /** Points réglés sur le total ; une phrase seule quand rien n'est encore compté. */
  progression: { faits: number; total: number } | string
  /** Pied de la liste : « Intégrer la paie de <mois> ». */
  action?: ReactNode
  children: ReactNode
}

const s = (n: number) => (n > 1 ? 's' : '')

/** Contrôle de la paie : état de la paie et groupes à gauche, détail du groupe ouvert à droite. */
export default function ControleGroupes({ items, actif, onChoisir, etat, progression, action, children }: Props) {
  const p = typeof progression === 'string' ? null : progression
  const pct = p && p.total > 0 ? Math.round((p.faits / p.total) * 100) : 0
  const premierGrise = items.findIndex((g) => g.desactive)
  return (
    <div className="controle">
      <nav className="controle-groupes" aria-label="Groupes à vérifier">
        {/* Région toujours montée : le changement d'état est annoncé. */}
        <div className={etat ? `controle-etat ${etat.ton}` : 'controle-etat vide'} role="status" title={etat?.texte}>{etat?.texte}</div>
        {items.map((g, i) => (
          <div key={g.id}>
            {i === premierGrise && <h3 className="sous-titre">Après lecture du fichier</h3>}
            <button type="button" className="controle-groupe" disabled={g.desactive}
              aria-current={g.id === actif ? 'true' : undefined} onClick={() => onChoisir(g.id)}>
              <span className="controle-nom" title={g.titre}>{g.titre}</span>
              {g.compte && <span className={`controle-compte compte-${g.compte.ton}`}>{g.compte.texte}</span>}
            </button>
          </div>
        ))}
        <div className="controle-pied">
          <div className="controle-progression" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Points réglés">
            <span style={{ width: `${pct}%` }} />
          </div>
          <span className="muted">
            {p ? `${p.faits} point${s(p.faits)} réglé${s(p.faits)} sur ${p.total}.` : progression as string}
          </span>
          {action}
        </div>
      </nav>
      <section className="controle-detail">{children}</section>
    </div>
  )
}

/** En-tête du groupe ouvert : nom, phrase d'aide d'une ligne, et à droite ce qui reste à régler. */
export function TeteGroupe({ titre, aide, children }: { titre: string; aide: string; children?: ReactNode }) {
  return (
    <div className="controle-tete">
      <div>
        <h2>{titre}</h2>
        <p className="muted" title={aide}>{aide}</p>
      </div>
      {children}
    </div>
  )
}
