import type { ReactNode } from 'react'

export interface ItemGroupe {
  id: string
  numero: number
  titre: string
  compte?: { texte: string; ton: 'ko' | 'attention' | 'ok' | 'info' }
  /** Groupe pas encore accessible (fichier non lu) : affiché grisé sous « Après lecture du fichier ». */
  desactive?: boolean
}

interface Props {
  items: ItemGroupe[]
  actif?: string
  onChoisir: (id: string) => void
  /** Anomalies traitées sur le total ; une phrase seule quand rien n'est encore compté. */
  progression: { faits: number; total: number; bloquants: number } | string
  /** Pied de la liste : « Intégrer la paie de <mois> ». */
  action?: ReactNode
  children: ReactNode
}

const s = (n: number) => (n > 1 ? 's' : '')

/** « 3 sur 8 anomalies traitées · 2 bloquantes restantes » ; sans bloquante, ce qui reste à vérifier. */
function phrase({ faits, total, bloquants }: { faits: number; total: number; bloquants: number }) {
  const reste = total - faits
  return `${faits} sur ${total} anomalie${s(total)} traitée${s(total)}${bloquants
    ? ` · ${bloquants} bloquante${s(bloquants)} restante${s(bloquants)}`
    : reste > 0 ? ` · ${reste} à vérifier (non bloquante${s(reste)})` : ''}`
}

/** Contrôle de la paie : groupes d'anomalies par ordre de priorité à gauche, détail du groupe ouvert à droite. */
export default function ControleGroupes({ items, actif, onChoisir, progression, action, children }: Props) {
  const p = typeof progression === 'string' ? null : progression
  const pct = p && p.total > 0 ? Math.round((p.faits / p.total) * 100) : 0
  const premierGrise = items.findIndex((g) => g.desactive)
  return (
    <div className="controle">
      <nav className="controle-groupes" aria-label="Groupes d’anomalies">
        <h3>Par ordre de priorité</h3>
        {items.map((g, i) => (
          <div key={g.id}>
            {i === premierGrise && <h3 className="sous-titre">Après lecture du fichier</h3>}
            <button type="button" className="controle-groupe" disabled={g.desactive}
              aria-current={g.id === actif ? 'true' : undefined} onClick={() => onChoisir(g.id)}>
              <span className="controle-num" aria-hidden="true">{g.numero}</span>
              <span className="controle-nom">{g.titre}</span>
              {g.compte && <span className={`controle-compte compte-${g.compte.ton}`}>{g.compte.texte}</span>}
            </button>
          </div>
        ))}
        <div className="controle-pied">
          <div className="controle-progression" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Anomalies traitées">
            <span style={{ width: `${pct}%` }} />
          </div>
          <span className="muted">
            {typeof progression === 'string' ? progression : phrase(progression)}
          </span>
          {action}
        </div>
      </nav>
      <section className="controle-detail">{children}</section>
    </div>
  )
}

/** En-tête du groupe ouvert : numéro, nom, ce qu'il réunit. */
export function TeteGroupe({ numero, titre, aide, children }: { numero: number; titre: string; aide: string; children?: ReactNode }) {
  return (
    <div className="controle-tete">
      <div>
        <h3>{`${numero}. ${titre}`}</h3>
        <p className="muted">{aide}</p>
      </div>
      {children}
    </div>
  )
}
