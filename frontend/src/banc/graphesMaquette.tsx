// Graphes de la maquette refonte-interface rendus avec les composants Recharts du banc (style A).
// Construit en IIFE (vite.maquette.config.ts) : expose window.GraphesRC.monter(el, spec).
// La maquette calcule les séries, l'échelle, les étiquettes et le contenu des bulles ; ce module ne fait que le tracé.
import { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { CarteBanc, CSS_BANC, type SpecBanc } from './cartesBanc'
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'

type Style = 'n' | 'n1' | 'obj' | 'b' | 'pile' | 'ligne'
type Serie = { nom: string; style: Style; coul: string; vals: (number | null)[] }
export type Spec = {
  type: 'barres' | 'empile' | 'courbe' | 'aire' | 'moyenne' | 'ecart' | 'lignes'
  series: Serie[]
  mois: string[]
  domaine: [number, number]
  ticks: number[]
  tickLbl: string[]
  bulles: string[] // HTML de la bulle de chaque mois (vide : pas de bulle)
  etiq?: (string | null)[] // valeur écrite au-dessus de chaque barre (total empilé, écart signé)
  ecart?: (number | null)[]
  ref?: { y: number; lbl: string; moyenne?: boolean } // objectif constant ou moyenne de l'année
  anim?: boolean
}

const C = { navy: '#1a1f3c', gris: '#adb5bd', muted: '#6b6f82', grille: '#eef0f4', bleu: '#3b5bdb', bleuClair: '#dbe4ff', vert: '#2f9e44', rouge: '#e3001b' }
const curseur = { fill: 'rgba(26,31,60,.05)' }

// Les couleurs de la maquette sont des variables CSS : on les résout sur l'élément hôte.
function resoudre(el: Element, c: string) {
  const m = /^var\((--[\w-]+)\)$/.exec(c.trim())
  return m ? getComputedStyle(el).getPropertyValue(m[1]).trim() || c : c
}
// Teinte claire (barre jumelle de l'année précédente, comme bleuClair du banc).
function eclaircir(hex: string, part = 0.17) {
  if (hex.toLowerCase() === C.bleu) return C.bleuClair
  const h = hex.replace('#', '')
  if (h.length !== 6) return hex
  const v = [0, 2, 4].map((k) => Math.round(parseInt(h.slice(k, k + 2), 16) * part + 255 * (1 - part)))
  return `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}`
}

function Graphe({ s, el, uid }: { s: Spec; el: Element; uid: number }) {
  // graphe étroit (< 440 px) : un mois sur deux, étiquette de l'objectif reportée dans la légende (classe gm-etroit sur la carte)
  const [etroit, setEtroit] = useState(false)
  const mesurer = (w: number) => { const e = w > 0 && w < 440; el.closest('.gm')?.classList.toggle('gm-etroit', e); if (e !== etroit) setEtroit(e) }
  const series = s.series.map((x) => ({ ...x, coul: resoudre(el, x.coul) }))
  const N = series.find((x) => x.style === 'n')
  const tous = s.mois.map((m, i) => {
    const r: Record<string, unknown> = { m, i }
    series.forEach((x, k) => { r[`s${k}`] = x.vals[i] })
    if (s.etiq) r.etiq = s.etiq[i]
    if (s.ecart) r.ecart = s.ecart[i]
    return r
  })
  // Écart à l'objectif : seuls les mois connus, comme sur le banc.
  const data = s.type === 'ecart' ? tous.filter((r) => r.ecart != null) : tous
  const anim = !!s.anim
  const lbl = (v: number) => { const k = s.ticks.findIndex((t) => Math.abs(t - v) < 1e-9); return k >= 0 ? s.tickLbl[k] : '' }
  const enBarres = s.type === 'barres' || s.type === 'moyenne'
  const ordre: Partial<Record<Style, number>> = { n1: 0, n: 1, b: 2 }
  const barres = enBarres ? series.map((x, k) => ({ x, k })).filter(({ x }) => x.style in ordre && !(s.type === 'moyenne' && x.style === 'n1')).sort((a, b) => ordre[a.x.style]! - ordre[b.x.style]!) : []
  const larg = s.type === 'moyenne' ? 16 : barres.length > 2 ? 9 : 12
  const marques: React.ReactNode[] = []

  if (s.type === 'ecart') {
    marques.push(<ReferenceLine key="zero" y={0} stroke={C.navy} />)
    marques.push(<Bar key="ecart" dataKey="ecart" barSize={22} radius={4} isAnimationActive={anim}>
      {data.map((d) => <Cell key={d.m as string} fill={(d.ecart as number) >= 0 ? C.vert : C.rouge} />)}
      <LabelList dataKey="ecart" position="top" fontSize={11} fill={C.navy} formatter={(v: unknown) => `${(v as number) > 0 ? '+' : ''}${Math.round(v as number)}`} />
    </Bar>)
  } else if (s.type === 'empile') {
    const piles = series.map((x, k) => ({ x, k })).filter(({ x }) => x.style === 'pile')
    piles.forEach(({ x, k }, j) => marques.push(
      <Bar key={k} dataKey={`s${k}`} stackId="e" fill={x.coul} barSize={22} radius={j === piles.length - 1 ? [5, 5, 0, 0] : 0} stroke="#fff" strokeWidth={1} isAnimationActive={anim}>
        {j === piles.length - 1 && <LabelList dataKey="etiq" position="top" fill={C.navy} fontSize={11} />}
      </Bar>))
  } else {
    barres.forEach(({ x, k }) => marques.push(
      <Bar key={k} dataKey={`s${k}`} fill={x.style === 'n1' ? eclaircir(N ? N.coul : x.coul) : x.coul} radius={[5, 5, 0, 0]} barSize={larg} isAnimationActive={anim} />))
  }

  const pris = new Set(barres.map(({ k }) => k))
  series.forEach((x, k) => {
    if (pris.has(k) || x.style === 'pile' || (s.type === 'ecart')) return
    if (x.style === 'obj') {
      if (!s.ref) marques.push(<Line key={k} dataKey={`s${k}`} stroke={C.navy} strokeDasharray="4 4" dot={false} strokeWidth={1.5} isAnimationActive={anim} />)
      return
    }
    if (x.style === 'n1') { marques.push(<Line key={k} dataKey={`s${k}`} stroke={C.gris} strokeDasharray="4 4" dot={false} strokeWidth={1.5} type="monotone" isAnimationActive={anim} />); return }
    if (x.style === 'n' && (s.type === 'courbe' || s.type === 'aire')) {
      marques.push(<Area key={k} dataKey={`s${k}`} stroke={x.coul} strokeWidth={2.5} fill={`url(#rcA${uid})`} type="monotone" dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }} connectNulls={false} isAnimationActive={anim} />)
      return
    }
    const points = s.type === 'lignes'
    marques.push(<Line key={k} dataKey={`s${k}`} stroke={x.coul} strokeWidth={2.5} type="monotone" dot={points ? { r: 3, fill: x.coul, strokeWidth: 0 } : false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }} isAnimationActive={anim} />)
  })

  if (s.ref) marques.push(s.ref.moyenne ? <ReferenceLine key="ref" y={s.ref.y} stroke={C.muted} strokeDasharray="2 3" />
    : <ReferenceLine key="ref" y={s.ref.y} stroke={C.navy} strokeDasharray="4 4" label={etroit ? undefined : { value: s.ref.lbl, position: 'insideTopRight', fill: C.navy, fontSize: 11 }} />)

  // Bulle : contenu calculé par la maquette, rendu dans le cadre du banc.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bulle = (p: any) => {
    const i = p.active && p.payload?.length ? (p.payload[0].payload.i as number) : -1
    return i >= 0 && s.bulles[i] ? <div className="bulle" dangerouslySetInnerHTML={{ __html: s.bulles[i] }} /> : null
  }
  const ligneSurvol = s.type === 'courbe' || s.type === 'aire' || s.type === 'lignes'
  const haut = s.type === 'empile' ? 18 : s.type === 'ecart' ? 16 : 8

  return (
    <ResponsiveContainer width="100%" height="100%" onResize={mesurer}>
      <ComposedChart data={data} barGap={3} margin={{ top: haut, right: 8, left: 0, bottom: 0 }}>
        <defs><linearGradient id={`rcA${uid}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={N?.coul ?? C.navy} stopOpacity={0.25} /><stop offset="1" stopColor={N?.coul ?? C.navy} stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke={C.grille} />
        <XAxis dataKey="m" tickLine={false} axisLine={false} tick={{ fill: C.muted, fontSize: 12 }} interval={etroit ? 1 : 0} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: C.muted, fontSize: 12 }} width={56} domain={s.domaine} ticks={s.ticks} tickFormatter={lbl} allowDataOverflow />
        <Tooltip content={bulle} cursor={ligneSurvol ? { stroke: C.gris } : curseur} isAnimationActive={false} />
        {marques}
      </ComposedChart>
    </ResponsiveContainer>
  )
}

let uid = 0
const racines = new Map<Element, Root>()
let cssPose = false
// Spec avec « forme » : carte complète du banc (en-tête, légende, tracé) ; sinon tracé seul (Détail, comparaison).
function monter(el: Element, spec: Spec | SpecBanc) {
  let r = racines.get(el)
  if (!r) { r = createRoot(el); racines.set(el, r) }
  if ('forme' in spec) {
    if (!cssPose) { document.head.insertAdjacentHTML('beforeend', `<style>${CSS_BANC}</style>`); cssPose = true }
    r.render(<CarteBanc s={spec} />)
  } else r.render(<Graphe s={spec} el={el} uid={++uid} />)
}
// Démontage des graphes retirés du document (la maquette réécrit son HTML à chaque action).
function nettoyer() { racines.forEach((r, el) => { if (!el.isConnected) { r.unmount(); racines.delete(el) } }) }

declare global { interface Window { GraphesRC: { monter: typeof monter; nettoyer: typeof nettoyer } } }
window.GraphesRC = { monter, nettoyer }
