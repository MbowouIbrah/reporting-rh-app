import { useContext, type CSSProperties, type ReactNode } from 'react'
import { type To } from 'react-router-dom'
import LienDoux from './LienDoux'
import { ChargementCtx, Val } from './Progressif'

/** Carte KPI (maquette, carteKpi() l.1504, registre §5 bis) : trois lignes fixes (titre / valeur, ligne 2, pied). */
export interface Kpi {
  id: string
  /** Libellé (ligne 1, à gauche). */
  l: string
  /** Valeur affichée ; null = non disponible pour ces filtres (« — » partout, aucune ligne retirée). */
  val: ReactNode | null
  /** Unité en petit après la valeur (FCFA, %…). */
  unite?: string
  partiel?: boolean
  /** Ligne 2 : libellé et valeur. */
  g: string
  d: ReactNode
  /** Ligne 3 (pied) : libellé et valeur. */
  pied: [string, ReactNode]
}

export const Manque = () => <span className="manque" title="Non disponible pour ces filtres">—</span>

interface Props {
  c: Kpi
  /** Délai d'arrivée des valeurs (cascade). */
  ms: number
  style?: CSSProperties
  vers: To
  action?: string
}

export default function CarteKpi({ c, ms, style, vers, action = 'voir le détail' }: Props) {
  const { attente } = useContext(ChargementCtx)
  const absent = c.val === null
  const x = (v: ReactNode) => <Val ms={ms}>{absent ? <Manque /> : v}</Val>
  return (
    <LienDoux sens="vt-aller" className="kpi" to={vers} style={style} aria-label={`${c.l} : ${action}`}>
      <div>
        <span className="lib">
          <span className="nom">{c.l}</span>
          {c.partiel && !attente && <Val ms={ms}><em className="partiel">partiel</em></Val>}
          <span className="chevron" aria-hidden="true">›</span>
        </span>
        <span className="val">
          <Val ms={ms}>{absent ? <Manque /> : c.val}</Val>
          {!absent && c.unite && <small>{c.unite}</small>}
        </span>
      </div>
      <div className="ligne"><span>{c.g}</span><span>{x(c.d)}</span></div>
      <div className="ligne pied"><span>{c.pied[0]}</span><span>{x(c.pied[1])}</span></div>
    </LienDoux>
  )
}
