// Les 15 graphes du banc (banc-graphes.html : styles A, B, C × 5 formes) rendus à l'identique sur les données de la maquette.
// Le JSX de chaque forme est repris de BancGraphes.tsx ; seules les données et les formats d'unité sont paramétrés.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ReactNode } from 'react'
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'

export type Forme = 'a1' | 'a2' | 'a3' | 'a4' | 'a5' | 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'c1' | 'c2' | 'c3' | 'c4' | 'c5'
export type SpecBanc = {
  forme: Forme
  titre: string // nom de l'indicateur
  sous: string // unité et lecture
  unite: 'fcfa' | 'nb' | 'j' | 'ratio'
  an: string
  anN1: string
  mois: string[] // 12 libellés « Janv. »…
  moisL: string[] // 12 libellés longs en minuscules « janvier »…
  n: (number | null)[]
  n1: (number | null)[]
  obj: number | null
  piles?: { nom: string; vals: (number | null)[] }[]
  anim?: boolean
}

const C = { bleu: '#3b5bdb', bleuClair: '#dbe4ff', navy: '#1a1f3c', gris: '#adb5bd', grisClair: '#e9ecef', rouge: '#e3001b', vert: '#2f9e44', muted: '#6b6f82', grille: '#eef0f4' }
const PILES = ['#3b5bdb', '#0c8599', '#e8590c', '#7048e8']
const PILES_C = [C.bleu, '#ced4da', '#dee2e6', '#e9ecef']
const H = 240
const curseur = { fill: 'rgba(26,31,60,.05)' }

const fr = (v: number, d = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d })
const pct = (a: number, b: number) => { const v = (a / b - 1) * 100; return `${v >= 0 ? '+' : '−'}${fr(Math.abs(v), 1)} %` }
const net = (m: number) => { const q = 10 ** Math.floor(Math.log10(m)); return [1, 2, 2.5, 5, 10].find((k) => k * q >= m - 1e-9)! * q }
const maj = (t: string) => t.replace(/^./, (c) => c.toUpperCase())
type F = 'carre' | 'trait' | 'point'

type Ligne = { nom: string; val: string; coul: string; trait?: boolean }
function Bulle({ label, lignes, pied }: { label?: string; lignes: Ligne[]; pied?: string }) {
  return (
    <div className="bulle">
      <b>{label}</b>
      {lignes.map((l) => <span key={l.nom}><i style={{ background: l.trait ? 'none' : l.coul, borderTop: l.trait ? `2px dashed ${l.coul}` : 'none' }} />{l.nom}<em>{l.val}</em></span>)}
      {pied && <small>{pied}</small>}
    </div>
  )
}
const Leg = ({ items }: { items: [string, string, F][] }) => <>{items.map(([n, c, f]) => <span key={n} className={`lg ${f}`} style={{ ['--c' as string]: c }}>{n}</span>)}</>
const Chiffre = ({ v, d, libelle, bon }: { v: string; d?: string; libelle: string; bon?: boolean }) => (
  <div className="chiffre"><span className="v">{v}</span>{d && <span className={`delta ${bon === undefined ? '' : bon ? 'bon' : 'mauvais'}`}>{d}</span>}<span className="lib">{libelle}</span></div>
)

export function CarteBanc({ s }: { s: SpecBanc }) {
  const anim = !!s.anim
  const idx = s.n.map((x, i) => (x == null ? -1 : i)).filter((i) => i >= 0)
  const der = idx[idx.length - 1], moisD = s.moisL[der]
  const connus = idx.map((i) => s.n[i]!)
  // Formats selon l'unité : valeur complète (bulle, chiffre clé), graduation, étiquette posée sur la marque.
  const ech = (m: number) => (m >= 1e9 ? [1e9, 'Md'] : m >= 1e6 ? [1e6, 'M'] : m >= 1e3 ? [1e3, 'K'] : [1, '']) as [number, string]
  const maxAbs = Math.max(...[...s.n, ...s.n1, s.obj].filter((x): x is number => x != null).map(Math.abs))
  const [div, suf] = s.unite === 'fcfa' ? ech(maxAbs) : [1, '']
  const V = (v: number) => (s.unite === 'fcfa' ? `${fr(v / ech(Math.abs(v))[0], 1)} ${ech(Math.abs(v))[1]}`.trim() : s.unite === 'ratio' ? fr(v, 1) : s.unite === 'j' ? `${fr(v)} j` : fr(v))
  const Ax = (v: number) => (s.unite === 'fcfa' ? `${fr(v / div, Math.abs(v / div) < 10 && v % div ? 1 : 0)} ${suf}`.trim() : s.unite === 'ratio' ? fr(v, 1) : fr(v))
  const Et = (v: number) => (s.unite === 'fcfa' ? fr(v / div, Math.abs(v / div) < 10 ? 1 : 0) : s.unite === 'ratio' ? fr(v, 1) : fr(v))
  const Sg = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${s.unite === 'fcfa' ? Ax(Math.abs(v)) : fr(Math.abs(v))}`
  const moy = connus.reduce((a, x) => a + x, 0) / connus.length
  const moyR = s.unite === 'nb' || s.unite === 'j' ? Math.round(moy) : moy

  // Échelles : barres à zéro, courbes resserrées sur les valeurs (comme le banc).
  const zero = (m: number) => { const p = net((m * 1.15) / 4); return { domain: [0, p * 4] as [number, number], ticks: [0, 1, 2, 3, 4].map((k) => k * p) } }
  const serre = (vals: number[]) => {
    const lo = Math.min(...vals), hi = Math.max(...vals), r = hi - lo || hi * 0.1
    let p = net((r * 1.6) / 5), b = Math.max(0, Math.floor((lo - r * 0.3) / p) * p)
    while (b + 5 * p < hi + r * 0.1) { p = net(p * 1.01); b = Math.max(0, Math.floor((lo - r * 0.3) / p) * p) }
    return { domain: [b, b + 5 * p] as [number, number], ticks: [0, 1, 2, 3, 4, 5].map((k) => b + k * p) }
  }
  const tous = [...s.n, ...s.n1].filter((x): x is number => x != null)

  const ms = s.mois.map((m, i) => ({ m, n: s.n[i], n1: s.n1[i] }))
  const piles = s.piles ?? []
  const eff = s.mois.map((m, i) => {
    const r: Record<string, unknown> = { m }
    if (piles[0] && piles[0].vals[i] != null) { piles.forEach((p, k) => { r[`p${k}`] = p.vals[i] }); r.total = piles.reduce((a, p) => a + (p.vals[i] ?? 0), 0) }
    return r
  })
  const ventes = s.obj == null ? [] : idx.map((i) => ({ m: s.mois[i], r: s.n[i]!, obj: s.obj!, ecart: s.n[i]! - s.obj! }))

  const bulleDe = (f: (p: any) => { lignes: Ligne[]; pied?: string }) => (props: any) => {
    if (!props.active || !props.payload?.length) return null
    const r = f(props.payload[0].payload)
    return r.lignes.length ? <Bulle label={`${props.label} ${s.an}`} {...r} /> : null
  }
  const bulleMs = bulleDe((p) => ({
    lignes: [p.n != null && { nom: s.an, val: V(p.n), coul: C.bleu }, p.n1 != null && { nom: s.anN1, val: V(p.n1), coul: C.gris, trait: true }, s.obj != null && { nom: 'Objectif', val: V(s.obj), coul: C.navy, trait: true }].filter(Boolean) as Ligne[],
    pied: p.n != null ? maj([p.n1 != null ? `sur un an ${pct(p.n, p.n1)}` : '', s.obj != null ? `objectif ${pct(p.n, s.obj)}` : ''].filter(Boolean).join(' · ')) || undefined : undefined,
  }))
  const bulleEff = bulleDe((p) => ({ lignes: p.total == null ? [] : [...piles.map((x, k) => ({ nom: x.nom, val: V(p[`p${k}`]), coul: PILES[k] })).reverse(), { nom: 'Total', val: V(p.total), coul: C.navy }] }))
  const bulleProd = bulleDe((p) => ({ lignes: [p.n != null && { nom: s.an, val: V(p.n), coul: C.bleu }, p.n1 != null && { nom: s.anN1, val: V(p.n1), coul: C.gris, trait: true }].filter(Boolean) as Ligne[], pied: p.n != null && p.n1 != null ? `Sur un an ${pct(p.n, p.n1)}` : undefined }))
  const bulleAbs = bulleDe((p) => ({ lignes: [p.n != null && { nom: s.an, val: V(p.n), coul: C.bleu }, p.n1 != null && { nom: s.anN1, val: V(p.n1), coul: C.gris, trait: true }].filter(Boolean) as Ligne[], pied: p.n != null ? `Moyenne ${s.an} : ${V(moyR)}` : undefined }))
  const bulleV = bulleDe((p) => ({ lignes: [{ nom: 'Réalisé', val: V(p.r), coul: C.navy }, { nom: 'Objectif', val: V(p.obj), coul: C.gris, trait: true }], pied: `Écart ${Sg(p.ecart)} (${pct(p.r, p.obj)})` }))

  const axeX = { dataKey: 'm', tickLine: false, axisLine: false, tick: { fill: C.muted, fontSize: 12 }, interval: 'preserveStartEnd', minTickGap: 4 } as const // mobile : mois sautés plutôt que chevauchés
  const axeY = (fmt: (v: number) => string, extra = {}) => ({ tickLine: false, axisLine: false, tick: { fill: C.muted, fontSize: 12 }, tickFormatter: fmt, width: 56, allowDataOverflow: true, ...extra })
  const dn = s.n[der]!, dn1 = s.n1[der]
  const surUnAn = dn1 != null ? pct(dn, dn1) : undefined
  const totD = eff[der].total as number, tot0 = eff[idx[0]].total as number
  const ecarts = ventes.map((v) => v.ecart), dessus = ecarts.filter((e) => e >= 0).length
  // Écarts : échelle qui garde les mois en dessous de l'objectif (valeurs négatives).
  const domEc = (() => { const lo = Math.min(0, ...ecarts), hi = Math.max(0, ...ecarts), p = net(((hi - lo) * 1.15) / 4 || 1), b = Math.floor(lo / p) * p, h = Math.ceil(hi / p) * p; return { domain: [b, h] as [number, number], ticks: Array.from({ length: Math.round((h - b) / p) + 1 }, (_, k) => b + k * p) } })()
  const nomPile = piles.map((p) => p.nom)
  const totMax = () => Math.max(...eff.map((r) => (r.total as number) ?? 0))

  let titre = s.titre, sous: string | undefined = s.sous, chiffre: ReactNode = null, legende: ReactNode = null, corps: ReactNode = null, message = ''
  const style = s.forme[0] as 'a' | 'b' | 'c'
  const lbl = { position: 'top' as const, fontSize: 10, fill: C.navy }

  switch (s.forme) {
    // ---------- Style A : sobre ----------
    case 'a1': {
      const e = zero(Math.max(...tous, s.obj ?? 0))
      chiffre = <Chiffre v={V(dn)} d={surUnAn} libelle={`${moisD} · sur un an`} />
      legende = <Leg items={[[s.an, C.bleu, 'carre'], [s.anN1, C.bleuClair, 'carre'], ...(s.obj != null ? [['Objectif', C.navy, 'trait'] as [string, string, F]] : [])]} />
      corps = <ComposedChart data={ms} barGap={3} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleMs} cursor={curseur} /><Bar dataKey="n1" fill={C.bleuClair} radius={[5, 5, 0, 0]} barSize={12} isAnimationActive={anim} /><Bar dataKey="n" fill={C.bleu} radius={[5, 5, 0, 0]} barSize={12} isAnimationActive={anim} />
        {s.obj != null && <ReferenceLine y={s.obj} stroke={C.navy} strokeDasharray="4 4" label={{ value: `Objectif ${Ax(s.obj)}`, position: 'insideTopRight', fill: C.navy, fontSize: 11 }} />}</ComposedChart>
      break
    }
    case 'a2': {
      const e = zero(totMax())
      chiffre = <Chiffre v={V(totD)} d={der > idx[0] ? Sg(totD - tot0) : undefined} libelle={`${moisD} · depuis ${s.moisL[idx[0]]}`} />
      legende = <Leg items={piles.map((p, k) => [p.nom, PILES[k], 'carre'] as [string, string, F])} />
      corps = <ComposedChart data={eff} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleEff} cursor={curseur} />{piles.map((_, j) => <Bar key={j} dataKey={`p${j}`} stackId="e" fill={PILES[j]} barSize={22} radius={j === piles.length - 1 ? [5, 5, 0, 0] : 0} stroke="#fff" strokeWidth={1} isAnimationActive={anim}>{j === piles.length - 1 && <LabelList dataKey="total" position="top" fill={C.navy} fontSize={11} formatter={(v: unknown) => (v == null ? '' : Et(v as number))} />}</Bar>)}</ComposedChart>
      break
    }
    case 'a3': {
      const e = serre(tous)
      chiffre = <Chiffre v={V(dn)} d={surUnAn} libelle={`${moisD} · sur un an`} />
      legende = <Leg items={[[s.an, C.bleu, 'point'], [s.anN1, C.gris, 'trait']]} />
      corps = <ComposedChart data={ms} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><defs><linearGradient id="gA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.bleu} stopOpacity={0.25} /><stop offset="1" stopColor={C.bleu} stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleProd} cursor={{ stroke: C.gris }} /><Line dataKey="n1" stroke={C.gris} strokeDasharray="4 4" dot={false} strokeWidth={1.5} type="monotone" isAnimationActive={anim} />
        <Area dataKey="n" stroke={C.bleu} strokeWidth={2.5} fill="url(#gA)" type="monotone" dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }} connectNulls={false} isAnimationActive={anim} /></ComposedChart>
      break
    }
    case 'a4': {
      const e = zero(Math.max(...tous))
      chiffre = <Chiffre v={V(dn)} d={surUnAn} libelle={`${moisD} · sur un an`} />
      legende = <Leg items={[[s.an, C.bleu, 'carre'], [s.anN1, C.gris, 'trait'], [`Moyenne ${V(moyR)}`, C.muted, 'trait']]} />
      corps = <ComposedChart data={ms} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleAbs} cursor={curseur} /><Bar dataKey="n" fill={C.bleu} radius={[5, 5, 0, 0]} barSize={16} isAnimationActive={anim} /><Line dataKey="n1" stroke={C.gris} strokeDasharray="4 4" dot={false} strokeWidth={1.5} type="monotone" isAnimationActive={anim} />
        <ReferenceLine y={moy} stroke={C.muted} strokeDasharray="2 3" /></ComposedChart>
      break
    }
    case 'a5': {
      const fin = ecarts[ecarts.length - 1]
      titre = `${s.titre} : écart à l’objectif`
      chiffre = <Chiffre v={Sg(fin)} d={`${dessus} mois sur ${ecarts.length}`} libelle={`${moisD} · ${fin >= 0 ? 'au-dessus' : 'en dessous'} de l’objectif`} bon={dessus * 2 >= ecarts.length} />
      legende = <Leg items={[['Au-dessus', C.vert, 'carre'], ['En dessous', C.rouge, 'carre']]} />
      corps = <ComposedChart data={ventes} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => `${v > 0 ? '+' : ''}${Ax(v)}`, domEc)} />
        <Tooltip content={bulleV} cursor={curseur} /><ReferenceLine y={0} stroke={C.navy} /><Bar dataKey="ecart" barSize={22} radius={4} isAnimationActive={anim}>{ventes.map((v) => <Cell key={v.m} fill={v.ecart >= 0 ? C.vert : C.rouge} />)}<LabelList dataKey="ecart" position="top" fontSize={11} fill={C.navy} formatter={(v: unknown) => `${(v as number) > 0 ? '+' : ''}${Et(v as number)}`} /></Bar></ComposedChart>
      break
    }
    // ---------- Style B : tableau de bord dense ----------
    case 'b1':
    case 'b4': {
      const e = zero(Math.max(...tous, s.forme === 'b1' ? (s.obj ?? 0) : 0)), cumul = connus.reduce((a, x) => a + x, 0)
      titre = s.titre.toUpperCase() + (s.unite === 'fcfa' ? ' (FCFA)' : s.unite === 'j' ? ' (JOURS)' : ''); sous = undefined
      chiffre = <div className="stats"><span>Cumul <b>{V(cumul)}</b></span><span>Moy. <b>{V(s.unite === 'fcfa' ? cumul / connus.length : Math.round(cumul / connus.length))}</b></span></div>
      const b1 = s.forme === 'b1', obj = b1 && s.obj != null
      legende = <Leg items={[[s.an, C.navy, 'carre'], [s.anN1, C.gris, 'carre'], ...(obj ? [['Objectif', C.rouge, 'trait'] as [string, string, F]] : [])]} />
      corps = <ComposedChart data={ms} barGap={1} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={b1 ? bulleMs : bulleAbs} cursor={curseur} /><Bar dataKey="n1" fill={C.grisClair} barSize={b1 ? 14 : 12} radius={2} isAnimationActive={anim} /><Bar dataKey="n" fill={C.navy} barSize={b1 ? 14 : 12} radius={2} isAnimationActive={anim}><LabelList dataKey="n" {...lbl} formatter={(v: unknown) => (v == null ? '' : b1 ? fr((v as number) / div) : Et(v as number))} /></Bar>
        {obj && <ReferenceLine y={s.obj!} stroke={C.rouge} strokeWidth={1.5} />}</ComposedChart>
      break
    }
    case 'b2': {
      const e = zero(totMax())
      titre = s.titre.toUpperCase(); sous = undefined
      chiffre = <div className="stats"><span>{maj(moisD)} <b>{V(totD)}</b></span><span>{nomPile[0]} <b>{fr(((eff[der].p0 as number) / totD) * 100)} %</b></span></div>
      legende = <Leg items={piles.map((p, k) => [p.nom, PILES[k], 'carre'] as [string, string, F])} />
      corps = <ComposedChart data={eff} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleEff} cursor={curseur} />{piles.map((_, j) => <Bar key={j} dataKey={`p${j}`} stackId="e" fill={PILES[j]} barSize={26} isAnimationActive={anim}>{j < 2 && <LabelList dataKey={`p${j}`} position="center" fill="#fff" fontSize={10} formatter={(v: unknown) => (v == null ? '' : Et(v as number))} />}</Bar>)}</ComposedChart>
      break
    }
    case 'b3': {
      const e = serre(tous)
      titre = s.titre.toUpperCase(); sous = undefined
      chiffre = <div className="stats"><span>{maj(moisD)} <b>{V(dn)}</b></span><span>Max <b>{V(Math.max(...connus))}</b></span></div>
      legende = <Leg items={[[s.an, C.navy, 'point'], [s.anN1, C.gris, 'trait']]} />
      corps = <ComposedChart data={ms} margin={{ top: 18, right: 12, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleProd} /><Line dataKey="n1" stroke={C.gris} strokeDasharray="4 4" dot={false} isAnimationActive={anim} /><Line dataKey="n" stroke={C.navy} strokeWidth={2} dot={{ r: 3.5, fill: C.navy }} isAnimationActive={anim}><LabelList dataKey="n" {...lbl} formatter={(v: unknown) => (v == null ? '' : Et(v as number))} /></Line></ComposedChart>
      break
    }
    case 'b5': {
      const e = zero(Math.max(...connus, s.obj!)), cumul = connus.reduce((a, x) => a + x, 0)
      titre = `${s.titre.toUpperCase()} VS OBJECTIF`; sous = undefined
      chiffre = <div className="stats"><span>Réalisé <b>{V(cumul)}</b></span><span>Atteinte <b>{fr((cumul / (s.obj! * connus.length)) * 100, 1)} %</b></span></div>
      legende = <Leg items={[['Réalisé', C.navy, 'carre'], ['Objectif', C.rouge, 'trait']]} />
      corps = <ComposedChart data={ventes} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleV} cursor={curseur} /><Bar dataKey="r" fill={C.navy} barSize={26} radius={2} isAnimationActive={anim}><LabelList dataKey="r" {...lbl} formatter={(v: unknown) => Et(v as number)} /></Bar><ReferenceLine y={s.obj!} stroke={C.rouge} strokeWidth={1.5} /></ComposedChart>
      break
    }
    // ---------- Style C : éditorial ----------
    case 'c1': {
      const e = serre([...tous, ...(s.obj != null ? [s.obj] : [])])
      const sousObj = s.obj != null ? idx.filter((i) => s.n[i]! < s.obj!).length : 0
      const k = idx.filter((i) => s.n1[i] != null && s.n[i]! > s.n1[i]!).length
      message = s.obj != null
        ? (sousObj === idx.length ? `${s.titre} : sous l’objectif depuis ${s.moisL[idx[0]]}` : sousObj === 0 ? `${s.titre} : au-dessus de l’objectif chaque mois` : `${s.titre} : objectif atteint ${idx.length - sousObj} mois sur ${idx.length}`)
        : k === idx.length ? `${s.titre} : au-dessus de ${s.anN1} chaque mois` : `${s.titre} : ${surUnAn} sur un an en ${moisD}`
      corps = <ComposedChart data={ms} margin={{ top: 16, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleMs} cursor={{ stroke: C.gris }} />{s.obj != null && <ReferenceLine y={s.obj} stroke={C.navy} strokeDasharray="4 4" label={{ value: 'Objectif', position: 'right', fill: C.navy, fontSize: 12 }} />}
        <Line dataKey="n1" stroke={C.gris} strokeWidth={1.5} dot={false} type="monotone" isAnimationActive={anim}><LabelList dataKey="n1" content={(p) => (p.index === 11 ? <text x={(p.x as number) + 6} y={(p.y as number) + 4} fill={C.muted} fontSize={12}>{s.anN1}</text> : null)} /></Line>
        <Line dataKey="n" stroke={C.bleu} strokeWidth={3} dot={false} type="monotone" activeDot={{ r: 5 }} isAnimationActive={anim}><LabelList dataKey="n" content={(p) => (p.index === der ? <text x={(p.x as number) + 8} y={(p.y as number) + 4} fill={C.bleu} fontSize={12} fontWeight={600}>{s.an} · {V(p.value as number)}</text> : null)} /></Line></ComposedChart>
      break
    }
    case 'c2': {
      const e = zero(totMax())
      message = `Les ${nomPile[0]} font ${fr(((eff[der].p0 as number) / totD) * 100)} % ${/ffectif/.test(s.titre) ? 'de l’effectif' : `du total`} en ${moisD}`
      const nomC = (k: number) => (piles.length === 4 && k === 2 ? `${nomPile[2]}, ${nomPile[3].toLowerCase()}` : nomPile[k])
      corps = <ComposedChart data={eff} margin={{ top: 8, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleEff} cursor={curseur} />{piles.map((_, j) => <Bar key={j} dataKey={`p${j}`} stackId="e" fill={PILES_C[j]} barSize={24} stroke="#fff" isAnimationActive={anim}>
          <LabelList dataKey={`p${j}`} content={(p) => (p.index === der && !(piles.length === 4 && j === 3) ? <text x={(p.x as number) + (p.width as number) + 6} y={(p.y as number) + (p.height as number) / 2 + 4} fill={j === 0 ? C.bleu : C.muted} fontSize={11} fontWeight={j === 0 ? 600 : 400}>{nomC(j)}</text> : null)} /></Bar>)}</ComposedChart>
      break
    }
    case 'c3': {
      const e = serre(tous), k = idx.filter((i) => s.n1[i] != null && s.n[i]! > s.n1[i]!).length
      message = k === idx.length ? `${s.titre} : au-dessus de ${s.anN1} chaque mois` : k === 0 ? `${s.titre} : en dessous de ${s.anN1} chaque mois` : `${s.titre} : au-dessus de ${s.anN1} ${k} mois sur ${idx.length}`
      corps = <ComposedChart data={ms} margin={{ top: 16, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleProd} cursor={{ stroke: C.gris }} /><Area dataKey="n1" stroke={C.gris} fill="none" strokeWidth={1.5} type="monotone" isAnimationActive={anim} />
        <Line dataKey="n" stroke={C.bleu} strokeWidth={3} type="monotone" dot={false} isAnimationActive={anim}><LabelList dataKey="n" content={(p) => (p.index === der ? <g><circle cx={p.x as number} cy={p.y as number} r={4} fill={C.bleu} /><text x={(p.x as number) + 8} y={(p.y as number) + 4} fill={C.bleu} fontSize={12} fontWeight={600}>{V(p.value as number)}</text></g> : null)} /></Line></ComposedChart>
      break
    }
    case 'c4': {
      const e = zero(Math.max(...connus)), pic = idx.reduce((a, i) => (s.n[i]! > s.n[a]! ? i : a), idx[0])
      message = `${maj(s.moisL[pic])}, pic ${/^[aeiouhéè]/i.test(s.titre) ? 'd’' : 'de '}${s.titre.toLowerCase()} : ${V(s.n[pic]!)}`
      corps = <ComposedChart data={ms} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Ax)} domain={e.domain} ticks={e.ticks} />
        <Tooltip content={bulleAbs} cursor={curseur} /><Bar dataKey="n" barSize={18} isAnimationActive={anim}>{ms.map((x, i) => <Cell key={x.m} fill={i === pic ? C.rouge : '#ced4da'} />)}<LabelList dataKey="n" content={(p) => (p.index === pic ? <text x={(p.x as number) + (p.width as number) / 2} y={(p.y as number) - 6} textAnchor="middle" fill={C.rouge} fontSize={12} fontWeight={600}>{V(p.value as number)}</text> : null)} /></Bar></ComposedChart>
      break
    }
    case 'c5': {
      message = `${s.titre} : objectif atteint ${dessus} mois sur ${ecarts.length}`
      titre = `${s.titre} : écart à l’objectif (${Ax(s.obj!)})`
      corps = <ComposedChart data={ventes} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => `${v > 0 ? '+' : ''}${Ax(v)}`, domEc)} />
        <Tooltip content={bulleV} cursor={curseur} /><ReferenceLine y={0} stroke={C.navy} /><Bar dataKey="ecart" barSize={24} isAnimationActive={anim}>{ventes.map((v) => <Cell key={v.m} fill={v.ecart >= 0 ? '#ced4da' : C.rouge} />)}<LabelList dataKey="ecart" position="top" fontSize={11} fill={C.muted} formatter={(v: unknown) => `${(v as number) > 0 ? '+' : ''}${Et(v as number)}`} /></Bar></ComposedChart>
      break
    }
  }

  return (
    <div className={`carte s-${style}`}>
      <header>
        <div>
          {style === 'c' ? <><p className="titre message">{message}</p><p className="sous">{titre}{sous ? ` · ${sous}` : ''}</p></>
            : <><p className="titre">{titre}</p>{sous && <p className="sous">{sous}</p>}</>}
        </div>
        {chiffre}
      </header>
      {legende && <div className="legende">{legende}</div>}
      <div style={{ height: H }}><ResponsiveContainer width="100%" height="100%">{corps as React.ReactElement}</ResponsiveContainer></div>
    </div>
  )
}

// CSS du banc, limitée aux cartes de la maquette (.rcF).
export const CSS_BANC = `
.rcF .carte { margin: 0; color: ${C.navy}; }
.rcF .carte header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; min-height: 48px; }
.rcF .carte .titre { margin: 0; font-size: 15px; font-weight: 600; } .rcF .sous { margin: 2px 0 0; color: ${C.muted}; font-size: 12px; }
.rcF .chiffre { display: grid; grid-template-columns: auto auto; align-items: baseline; gap: 0 8px; text-align: right; }
.rcF .chiffre .v { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; } .rcF .chiffre .lib { grid-column: 1 / -1; color: ${C.muted}; font-size: 11px; }
.rcF .delta { padding: 1px 6px; border-radius: 0; background: #f1f3f5; font-size: 12px; font-weight: 600; } .rcF .delta.bon { background: #ebfbee; color: #14663a; } .rcF .delta.mauvais { background: #fff5f5; color: ${C.rouge}; }
.rcF .legende { display: flex; gap: 14px; margin: 10px 0 4px; font-size: 12px; color: ${C.muted}; }
.rcF .lg::before { content: ''; display: inline-block; margin-right: 6px; vertical-align: middle; background: var(--c); }
.rcF .lg.carre::before { width: 10px; height: 10px; border-radius: 2px; } .rcF .lg.trait::before { width: 14px; height: 0; border-top: 2px dashed var(--c); background: none; } .rcF .lg.point::before { width: 8px; height: 8px; border-radius: 50%; }
.rcF .s-b .titre { font-size: 12px; letter-spacing: .04em; } .rcF .s-b header { min-height: 0; align-items: center; }
.rcF .s-b .legende { margin-top: 6px; } .rcF .stats { display: flex; gap: 14px; font-size: 12px; color: ${C.muted}; } .rcF .stats b { color: ${C.navy}; font-variant-numeric: tabular-nums; }
.rcF .s-c .titre.message { font-size: 17px; font-weight: 700; line-height: 1.3; }
.rcF .bulle { display: grid; gap: 4px; min-width: 190px; padding: 10px 12px; background: #fff; border: 1px solid #e6e8ee; box-shadow: 0 8px 24px rgba(14,17,38,.12); font-size: 12px; color: ${C.navy}; white-space: nowrap; }
.rcF .bulle b { font-size: 13px; margin-bottom: 2px; } .rcF .bulle span { display: flex; align-items: center; gap: 8px; color: ${C.muted}; }
.rcF .bulle i { width: 10px; height: 10px; border-radius: 2px; } .rcF .bulle em { margin-left: auto; font-style: normal; font-weight: 600; color: ${C.navy}; font-variant-numeric: tabular-nums; }
.rcF .bulle small { margin-top: 4px; padding-top: 6px; border-top: 1px solid #eef0f4; color: ${C.navy}; font-weight: 500; }
`
