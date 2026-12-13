// Banc de comparaison des styles de graphes (maquette, hors appli) : 3 styles × 5 graphes,
// chaque graphe prend la forme qui convient à son contenu. Données fictives.
import { createRoot } from 'react-dom/client'
import type { ReactNode } from 'react'
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import '../styles/tokens.css'

const MOIS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.']
const FIN = 6 // données 2026 de janvier à juin
const C = { bleu: '#3b5bdb', bleuClair: '#dbe4ff', navy: '#1a1f3c', gris: '#adb5bd', grisClair: '#e9ecef', rouge: '#e3001b', vert: '#2f9e44', muted: '#6b6f82', grille: '#eef0f4', cdi: '#3b5bdb', cdd: '#0c8599', stage: '#e8590c', interim: '#7048e8' }

const sin = (i: number, k: number) => Math.sin(i * 1.3 + k)
const ms = MOIS.map((m, i) => ({ m, n: i < FIN ? 86e6 * (1 + 0.02 * sin(i, 0) + 0.005 * i) : null, n1: 84e6 * (1 + 0.03 * sin(i, 2) + 0.006 * i), obj: 92e6 }))
const eff = MOIS.map((m, i) => (i < FIN ? { m, CDI: 118 + Math.round(2 * sin(i, 1)), CDD: 29 + Math.round(2 * sin(i, 3)), Stage: 9 + Math.round(sin(i, 5)), Intérim: 5 + Math.round(sin(i, 7)) } : { m }))
const prod = MOIS.map((m, i) => ({ m, n: i < FIN ? +(7.1 + 0.45 * sin(i, 4) + 0.12 * i).toFixed(1) : null, n1: +(6.6 + 0.45 * sin(i, 4)).toFixed(1) }))
const abs = MOIS.map((m, i) => ({ m, n: i < FIN ? [38, 44, 61, 41, 39, 52][i] : null, n1: [36, 40, 55, 42, 37, 48, 30, 22, 41, 44, 47, 33][i] }))
const ventes = MOIS.slice(0, FIN).map((m, i) => { const obj = 320, r = [298, 334, 341, 305, 352, 327][i]; return { m, r, obj, ecart: r - obj } })
const moyAbs = Math.round(abs.slice(0, FIN).reduce((a, x) => a + (x.n ?? 0), 0) / FIN)

const fr = (v: number, d = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d })
const M = (v: number) => `${fr(v / 1e6, 1)} M`
const Mc = (v: number) => `${fr(v / 1e6)} M`
const pct = (a: number, b: number) => { const v = (a / b - 1) * 100; return `${v >= 0 ? '+' : '−'}${fr(Math.abs(v), 1)} %` }

type Ligne = { nom: string; val: string; coul: string; trait?: boolean }
function Bulle({ active, label, lignes, pied }: { active?: boolean; label?: string; lignes: Ligne[]; pied?: string }) {
  if (!active || !lignes.length) return null
  return (
    <div className="bulle">
      <b>{label} 2026</b>
      {lignes.map((l) => <span key={l.nom}><i style={{ background: l.trait ? 'none' : l.coul, borderTop: l.trait ? `2px dashed ${l.coul}` : 'none' }} />{l.nom}<em>{l.val}</em></span>)}
      {pied && <small>{pied}</small>}
    </div>
  )
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const bulleDe = (f: (p: any) => { lignes: Ligne[]; pied?: string }) => (props: any) => props.active && props.payload?.length ? <Bulle active label={props.label} {...f(props.payload[0].payload)} /> : null

const axeX = { dataKey: 'm', tickLine: false, axisLine: false, tick: { fill: C.muted, fontSize: 12 }, interval: 0 } as const
const axeY = (fmt: (v: number) => string, extra = {}) => ({ tickLine: false, axisLine: false, tick: { fill: C.muted, fontSize: 12 }, tickFormatter: fmt, width: 56, ...extra })
const H = 240

type Carte = { titre: string; sous?: string; chiffre?: ReactNode; legende?: ReactNode; corps: ReactNode; message?: string }
function Panneau({ style, c }: { style: 'a' | 'b' | 'c'; c: Carte }) {
  return (
    <figure className={`carte s-${style}`}>
      <header>
        <div>
          {style === 'c' && c.message ? <><figcaption className="message">{c.message}</figcaption><p className="sous">{c.titre}{c.sous ? ` · ${c.sous}` : ''}</p></>
            : <><figcaption>{c.titre}</figcaption>{c.sous && <p className="sous">{c.sous}</p>}</>}
        </div>
        {c.chiffre}
      </header>
      {c.legende && <div className="legende">{c.legende}</div>}
      <div style={{ height: H }}><ResponsiveContainer width="100%" height="100%">{c.corps as React.ReactElement}</ResponsiveContainer></div>
    </figure>
  )
}
const Leg = ({ items }: { items: [string, string, 'carre' | 'trait' | 'point'][] }) => <>{items.map(([n, c, f]) => <span key={n} className={`lg ${f}`} style={{ ['--c' as string]: c }}>{n}</span>)}</>
const Chiffre = ({ v, d, libelle, bon }: { v: string; d?: string; libelle: string; bon?: boolean }) => (
  <div className="chiffre"><span className="v">{v}</span>{d && <span className={`delta ${bon === undefined ? '' : bon ? 'bon' : 'mauvais'}`}>{d}</span>}<span className="lib">{libelle}</span></div>
)

const der = ms[FIN - 1], derP = prod[FIN - 1], derE = eff[FIN - 1] as Record<string, number | string>
const totE = (r: Record<string, unknown>) => ['CDI', 'CDD', 'Stage', 'Intérim'].reduce((a, k) => a + ((r[k] as number) ?? 0), 0)
const effT = eff.map((r) => ({ ...r, total: 'CDI' in r ? totE(r) : null }))
const bulleMs = bulleDe((p) => ({ lignes: [p.n != null && { nom: '2026', val: M(p.n), coul: C.bleu }, { nom: '2025', val: M(p.n1), coul: C.gris, trait: true }, { nom: 'Objectif', val: M(p.obj), coul: C.navy, trait: true }].filter(Boolean) as Ligne[], pied: p.n != null ? `Sur un an ${pct(p.n, p.n1)} · objectif ${pct(p.n, p.obj)}` : undefined }))
const bulleEff = bulleDe((p) => ({ lignes: p.total == null ? [] : [...['Intérim', 'Stage', 'CDD', 'CDI'].map((k) => ({ nom: k, val: String(p[k]), coul: C[({ CDI: 'cdi', CDD: 'cdd', Stage: 'stage', 'Intérim': 'interim' } as const)[k as 'CDI']] })), { nom: 'Total', val: String(p.total), coul: C.navy }] }))
const bulleProd = bulleDe((p) => ({ lignes: [p.n != null && { nom: '2026', val: fr(p.n, 1), coul: C.bleu }, { nom: '2025', val: fr(p.n1, 1), coul: C.gris, trait: true }].filter(Boolean) as Ligne[], pied: p.n != null ? `Sur un an ${pct(p.n, p.n1)}` : undefined }))
const bulleAbs = bulleDe((p) => ({ lignes: [p.n != null && { nom: '2026', val: `${p.n} j`, coul: C.bleu }, { nom: '2025', val: `${p.n1} j`, coul: C.gris, trait: true }].filter(Boolean) as Ligne[], pied: p.n != null ? `Moyenne 2026 : ${moyAbs} j` : undefined }))
const bulleV = bulleDe((p) => ({ lignes: [{ nom: 'Réalisé', val: String(p.r), coul: C.navy }, { nom: 'Objectif', val: String(p.obj), coul: C.gris, trait: true }], pied: `Écart ${p.ecart >= 0 ? '+' : '−'}${Math.abs(p.ecart)} (${pct(p.r, p.obj)})` }))
const curseur = { fill: 'rgba(26,31,60,.05)' }

// ---------- Style A : sobre (barres fines arrondies, grille légère, chiffre clé, couleur + teinte claire) ----------
function styleA(): Carte[] {
  return [
    { titre: 'Masse salariale mensuelle', sous: 'FCFA · montant du mois', chiffre: <Chiffre v={M(der.n!)} d={pct(der.n!, der.n1)} libelle="juin · sur un an" />,
      legende: <Leg items={[['2026', C.bleu, 'carre'], ['2025', C.bleuClair, 'carre'], ['Objectif', C.navy, 'trait']]} />,
      corps: <ComposedChart data={ms} barGap={3} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Mc)} domain={[0, 120e6]} />
        <Tooltip content={bulleMs} cursor={curseur} /><Bar dataKey="n1" fill={C.bleuClair} radius={[5, 5, 0, 0]} barSize={12} /><Bar dataKey="n" fill={C.bleu} radius={[5, 5, 0, 0]} barSize={12} />
        <ReferenceLine y={92e6} stroke={C.navy} strokeDasharray="4 4" label={{ value: 'Objectif 92 M', position: 'insideTopRight', fill: C.navy, fontSize: 11 }} /></ComposedChart> },
    { titre: 'Effectif par type de contrat', sous: 'salariés en fin de mois', chiffre: <Chiffre v={String(totE(derE))} d="+2" libelle="juin · depuis janvier" />,
      legende: <Leg items={[['CDI', C.cdi, 'carre'], ['CDD', C.cdd, 'carre'], ['Stage', C.stage, 'carre'], ['Intérim', C.interim, 'carre']]} />,
      corps: <ComposedChart data={effT} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => fr(v))} />
        <Tooltip content={bulleEff} cursor={curseur} />{(['CDI', 'CDD', 'Stage', 'Intérim'] as const).map((k, j) => <Bar key={k} dataKey={k} stackId="e" fill={C[(['cdi', 'cdd', 'stage', 'interim'] as const)[j]]} barSize={22} radius={j === 3 ? [5, 5, 0, 0] : 0} stroke="#fff" strokeWidth={1}>{j === 3 && <LabelList dataKey="total" position="top" fill={C.navy} fontSize={11} />}</Bar>)}</ComposedChart> },
    { titre: 'Productivité', sous: 'ventes par vendeur · ratio', chiffre: <Chiffre v={fr(derP.n!, 1)} d={pct(derP.n!, derP.n1)} libelle="juin · sur un an" />,
      legende: <Leg items={[['2026', C.bleu, 'point'], ['2025', C.gris, 'trait']]} />,
      corps: <ComposedChart data={prod} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><defs><linearGradient id="gA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.bleu} stopOpacity={0.25} /><stop offset="1" stopColor={C.bleu} stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => fr(v, 1))} domain={[6, 8.5]} ticks={[6, 6.5, 7, 7.5, 8, 8.5]} />
        <Tooltip content={bulleProd} cursor={{ stroke: C.gris }} /><Line dataKey="n1" stroke={C.gris} strokeDasharray="4 4" dot={false} strokeWidth={1.5} type="monotone" />
        <Area dataKey="n" stroke={C.bleu} strokeWidth={2.5} fill="url(#gA)" type="monotone" dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }} connectNulls={false} /></ComposedChart> },
    { titre: 'Absences', sous: 'jours par mois', chiffre: <Chiffre v={`${abs[FIN - 1].n} j`} d={pct(abs[FIN - 1].n!, abs[FIN - 1].n1)} libelle="juin · sur un an" />,
      legende: <Leg items={[['2026', C.bleu, 'carre'], ['2025', C.gris, 'trait'], [`Moyenne ${moyAbs} j`, C.muted, 'trait']]} />,
      corps: <ComposedChart data={abs} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => fr(v))} />
        <Tooltip content={bulleAbs} cursor={curseur} /><Bar dataKey="n" fill={C.bleu} radius={[5, 5, 0, 0]} barSize={16} /><Line dataKey="n1" stroke={C.gris} strokeDasharray="4 4" dot={false} strokeWidth={1.5} type="monotone" />
        <ReferenceLine y={moyAbs} stroke={C.muted} strokeDasharray="2 3" /></ComposedChart> },
    { titre: 'Ventes : écart à l’objectif', sous: 'nombre de ventes au-dessus ou en dessous de 320', chiffre: <Chiffre v="+7" d="4 mois sur 6" libelle="juin · au-dessus de l’objectif" bon />,
      legende: <Leg items={[['Au-dessus', C.vert, 'carre'], ['En dessous', C.rouge, 'carre']]} />,
      corps: <ComposedChart data={ventes} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => `${v > 0 ? '+' : ''}${v}`)} />
        <Tooltip content={bulleV} cursor={curseur} /><ReferenceLine y={0} stroke={C.navy} /><Bar dataKey="ecart" barSize={22} radius={4}>{ventes.map((v) => <Cell key={v.m} fill={v.ecart >= 0 ? C.vert : C.rouge} />)}<LabelList dataKey="ecart" position="top" fontSize={11} fill={C.navy} formatter={(v: unknown) => `${(v as number) > 0 ? '+' : ''}${v}`} /></Bar></ComposedChart> },
  ]
}

// ---------- Style B : tableau de bord dense (valeurs sur les marques, légende en haut, repères forts) ----------
function styleB(): Carte[] {
  const lbl = { position: 'top' as const, fontSize: 10, fill: C.navy }
  return [
    { titre: 'MASSE SALARIALE MENSUELLE (FCFA)', chiffre: <div className="stats"><span>Cumul <b>{M(ms.slice(0, FIN).reduce((a, x) => a + x.n!, 0))}</b></span><span>Moy. <b>{M(ms.slice(0, FIN).reduce((a, x) => a + x.n!, 0) / FIN)}</b></span></div>,
      legende: <Leg items={[['2026', C.navy, 'carre'], ['2025', C.gris, 'carre'], ['Objectif', C.rouge, 'trait']]} />,
      corps: <ComposedChart data={ms} barGap={1} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY(Mc)} domain={[0, 120e6]} />
        <Tooltip content={bulleMs} cursor={curseur} /><Bar dataKey="n1" fill={C.grisClair} barSize={14} radius={2} /><Bar dataKey="n" fill={C.navy} barSize={14} radius={2}><LabelList dataKey="n" {...lbl} formatter={(v: unknown) => (v == null ? '' : fr((v as number) / 1e6))} /></Bar>
        <ReferenceLine y={92e6} stroke={C.rouge} strokeWidth={1.5} /></ComposedChart> },
    { titre: 'EFFECTIF PAR CONTRAT', chiffre: <div className="stats"><span>Juin <b>{totE(derE)}</b></span><span>CDI <b>{fr((derE.CDI as number) / totE(derE) * 100)} %</b></span></div>,
      legende: <Leg items={[['CDI', C.cdi, 'carre'], ['CDD', C.cdd, 'carre'], ['Stage', C.stage, 'carre'], ['Intérim', C.interim, 'carre']]} />,
      corps: <ComposedChart data={effT} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY((v) => fr(v))} />
        <Tooltip content={bulleEff} cursor={curseur} />{(['CDI', 'CDD', 'Stage', 'Intérim'] as const).map((k, j) => <Bar key={k} dataKey={k} stackId="e" fill={C[(['cdi', 'cdd', 'stage', 'interim'] as const)[j]]} barSize={26}>{j < 2 && <LabelList dataKey={k} position="center" fill="#fff" fontSize={10} />}</Bar>)}</ComposedChart> },
    { titre: 'PRODUCTIVITÉ (VENTES / VENDEUR)', chiffre: <div className="stats"><span>Juin <b>{fr(derP.n!, 1)}</b></span><span>Max <b>{fr(Math.max(...prod.slice(0, FIN).map((x) => x.n!)), 1)}</b></span></div>,
      legende: <Leg items={[['2026', C.navy, 'point'], ['2025', C.gris, 'trait']]} />,
      corps: <ComposedChart data={prod} margin={{ top: 18, right: 12, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY((v) => fr(v, 1))} domain={[6, 8.5]} ticks={[6, 6.5, 7, 7.5, 8, 8.5]} />
        <Tooltip content={bulleProd} /><Line dataKey="n1" stroke={C.gris} strokeDasharray="4 4" dot={false} /><Line dataKey="n" stroke={C.navy} strokeWidth={2} dot={{ r: 3.5, fill: C.navy }}><LabelList dataKey="n" {...lbl} formatter={(v: unknown) => (v == null ? '' : fr(v as number, 1))} /></Line></ComposedChart> },
    { titre: 'ABSENCES (JOURS)', chiffre: <div className="stats"><span>Cumul <b>{abs.slice(0, FIN).reduce((a, x) => a + x.n!, 0)} j</b></span><span>Moy. <b>{moyAbs} j</b></span></div>,
      legende: <Leg items={[['2026', C.navy, 'carre'], ['2025', C.gris, 'carre']]} />,
      corps: <ComposedChart data={abs} barGap={1} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY((v) => fr(v))} />
        <Tooltip content={bulleAbs} cursor={curseur} /><Bar dataKey="n1" fill={C.grisClair} barSize={12} radius={2} /><Bar dataKey="n" fill={C.navy} barSize={12} radius={2}><LabelList dataKey="n" {...lbl} /></Bar></ComposedChart> },
    { titre: 'VENTES VS OBJECTIF', chiffre: <div className="stats"><span>Réalisé <b>{ventes.reduce((a, v) => a + v.r, 0)}</b></span><span>Atteinte <b>{fr(ventes.reduce((a, v) => a + v.r, 0) / (320 * FIN) * 100, 1)} %</b></span></div>,
      legende: <Leg items={[['Réalisé', C.navy, 'carre'], ['Objectif', C.rouge, 'trait']]} />,
      corps: <ComposedChart data={ventes} margin={{ top: 18, right: 8, left: 0, bottom: 0 }}><CartesianGrid stroke={C.grille} /><XAxis {...axeX} axisLine={{ stroke: C.gris }} /><YAxis {...axeY((v) => fr(v))} domain={[0, 400]} />
        <Tooltip content={bulleV} cursor={curseur} /><Bar dataKey="r" fill={C.navy} barSize={26} radius={2}><LabelList dataKey="r" {...lbl} /></Bar><ReferenceLine y={320} stroke={C.rouge} strokeWidth={1.5} /></ComposedChart> },
  ]
}

// ---------- Style C : éditorial (titre = message, gris par défaut, un seul fait en couleur, annotations directes) ----------
function styleC(): Carte[] {
  const pic = abs.reduce((a, x, i) => (x.n != null && x.n > (abs[a].n ?? 0) ? i : a), 0)
  return [
    { message: 'La masse salariale reste sous l’objectif depuis janvier', titre: 'Masse salariale mensuelle', sous: 'FCFA',
      corps: <ComposedChart data={ms} margin={{ top: 16, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY(Mc)} domain={[60e6, 100e6]} />
        <Tooltip content={bulleMs} cursor={{ stroke: C.gris }} /><ReferenceLine y={92e6} stroke={C.navy} strokeDasharray="4 4" label={{ value: 'Objectif', position: 'right', fill: C.navy, fontSize: 12 }} />
        <Line dataKey="n1" stroke={C.gris} strokeWidth={1.5} dot={false} type="monotone"><LabelList dataKey="n1" content={(p) => (p.index === 11 ? <text x={(p.x as number) + 6} y={(p.y as number) + 4} fill={C.muted} fontSize={12}>2025</text> : null)} /></Line>
        <Line dataKey="n" stroke={C.bleu} strokeWidth={3} dot={false} type="monotone" activeDot={{ r: 5 }}><LabelList dataKey="n" content={(p) => (p.index === FIN - 1 ? <text x={(p.x as number) + 8} y={(p.y as number) + 4} fill={C.bleu} fontSize={12} fontWeight={600}>2026 · {M(p.value as number)}</text> : null)} /></Line></ComposedChart> },
    { message: `Les CDI font ${fr((derE.CDI as number) / totE(derE) * 100)} % de l’effectif, stable sur six mois`, titre: 'Effectif par type de contrat', sous: 'salariés en fin de mois',
      corps: <ComposedChart data={effT} margin={{ top: 8, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => fr(v))} />
        <Tooltip content={bulleEff} cursor={curseur} />{(['CDI', 'CDD', 'Stage', 'Intérim'] as const).map((k, j) => <Bar key={k} dataKey={k} stackId="e" fill={j === 0 ? C.bleu : ['', '#ced4da', '#dee2e6', '#e9ecef'][j]} barSize={24} stroke="#fff">
          <LabelList dataKey={k} content={(p) => (p.index === FIN - 1 && k !== 'Intérim' ? <text x={(p.x as number) + (p.width as number) + 6} y={(p.y as number) + (p.height as number) / 2 + 4} fill={j === 0 ? C.bleu : C.muted} fontSize={11} fontWeight={j === 0 ? 600 : 400}>{k === 'Stage' ? 'Stage, intérim' : k}</text> : null)} /></Bar>)}</ComposedChart> },
    { message: 'La productivité dépasse 2025 chaque mois', titre: 'Productivité', sous: 'ventes par vendeur',
      corps: <ComposedChart data={prod} margin={{ top: 16, right: 70, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => fr(v, 1))} domain={[6, 8.5]} ticks={[6, 6.5, 7, 7.5, 8, 8.5]} />
        <Tooltip content={bulleProd} cursor={{ stroke: C.gris }} /><Area dataKey="n1" stroke={C.gris} fill="none" strokeWidth={1.5} type="monotone" />
        <Line dataKey="n" stroke={C.bleu} strokeWidth={3} type="monotone" dot={false}><LabelList dataKey="n" content={(p) => (p.index === FIN - 1 ? <g><circle cx={p.x as number} cy={p.y as number} r={4} fill={C.bleu} /><text x={(p.x as number) + 8} y={(p.y as number) + 4} fill={C.bleu} fontSize={12} fontWeight={600}>{fr(p.value as number, 1)}</text></g> : null)} /></Line></ComposedChart> },
    { message: 'Mars, pic d’absences : 61 jours', titre: 'Absences', sous: 'jours par mois',
      corps: <ComposedChart data={abs} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => fr(v))} />
        <Tooltip content={bulleAbs} cursor={curseur} /><Bar dataKey="n" barSize={18}>{abs.map((x, i) => <Cell key={x.m} fill={i === pic ? C.rouge : '#ced4da'} />)}<LabelList dataKey="n" content={(p) => (p.index === pic ? <text x={(p.x as number) + (p.width as number) / 2} y={(p.y as number) - 6} textAnchor="middle" fill={C.rouge} fontSize={12} fontWeight={600}>{p.value as number} j</text> : null)} /></Bar></ComposedChart> },
    { message: 'Objectif de ventes atteint 4 mois sur 6', titre: 'Ventes : écart à l’objectif (320)', sous: 'nombre de ventes',
      corps: <ComposedChart data={ventes} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke={C.grille} /><XAxis {...axeX} /><YAxis {...axeY((v) => `${v > 0 ? '+' : ''}${v}`)} />
        <Tooltip content={bulleV} cursor={curseur} /><ReferenceLine y={0} stroke={C.navy} /><Bar dataKey="ecart" barSize={24}>{ventes.map((v) => <Cell key={v.m} fill={v.ecart >= 0 ? '#ced4da' : C.rouge} />)}<LabelList dataKey="ecart" position="top" fontSize={11} fill={C.muted} formatter={(v: unknown) => `${(v as number) > 0 ? '+' : ''}${v}`} /></Bar></ComposedChart> },
  ]
}

const STYLES = [
  ['a', 'A. Sobre', 'Barres fines arrondies, grille légère, 2025 en teinte claire, chiffre clé et écart en tête, bulle au survol.', styleA],
  ['b', 'B. Tableau de bord dense', 'Valeurs écrites sur les marques, statistiques en tête, objectif en trait plein rouge : se lit sans survoler.', styleB],
  ['c', 'C. Éditorial', 'Le titre dit le message ; tout en gris sauf le fait à voir ; étiquettes posées au bout des courbes, pas de légende.', styleC],
] as const

function Banc() {
  return (
    <main className="banc">
      {STYLES.map(([id, nom, desc, f]) => (
        <section key={id} id={`style-${id}`} className="style">
          <h1>{nom}</h1><p className="desc">{desc}</p>
          <div className="grille">{f().map((c) => <Panneau key={c.titre} style={id} c={c} />)}</div>
        </section>
      ))}
    </main>
  )
}

const css = `
body { margin: 0; background: #f4f5f8; font-family: var(--font-body); color: ${C.navy}; }
.banc { max-width: 1320px; margin: 0 auto; padding: 24px; }
.style { padding: 8px 0 28px; } .style h1 { margin: 0; font-size: 20px; } .desc { margin: 4px 0 16px; color: ${C.muted}; font-size: 14px; }
.grille { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.carte { margin: 0; padding: 18px 20px 14px; background: #fff; border: 1px solid #e6e8ee; }
.carte header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; min-height: 48px; }
.carte figcaption { font-size: 15px; font-weight: 600; } .sous { margin: 2px 0 0; color: ${C.muted}; font-size: 12px; }
.chiffre { display: grid; grid-template-columns: auto auto; align-items: baseline; gap: 0 8px; text-align: right; }
.chiffre .v { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; } .chiffre .lib { grid-column: 1 / -1; color: ${C.muted}; font-size: 11px; }
.delta { padding: 1px 6px; border-radius: 0; background: #f1f3f5; font-size: 12px; font-weight: 600; } .delta.bon { background: #ebfbee; color: #14663a; } .delta.mauvais { background: #fff5f5; color: ${C.rouge}; }
.legende { display: flex; gap: 14px; margin: 10px 0 4px; font-size: 12px; color: ${C.muted}; }
.lg::before { content: ''; display: inline-block; margin-right: 6px; vertical-align: middle; background: var(--c); }
.lg.carre::before { width: 10px; height: 10px; border-radius: 2px; } .lg.trait::before { width: 14px; height: 0; border-top: 2px dashed var(--c); background: none; } .lg.point::before { width: 8px; height: 8px; border-radius: 50%; }
.s-b { padding: 12px 14px 10px; } .s-b figcaption { font-size: 12px; letter-spacing: .04em; } .s-b header { min-height: 0; align-items: center; }
.s-b .legende { margin-top: 6px; } .stats { display: flex; gap: 14px; font-size: 12px; color: ${C.muted}; } .stats b { color: ${C.navy}; font-variant-numeric: tabular-nums; }
.s-c figcaption.message { font-size: 17px; font-weight: 700; line-height: 1.3; }
.bulle { display: grid; gap: 4px; min-width: 190px; padding: 10px 12px; background: #fff; border: 1px solid #e6e8ee; box-shadow: 0 8px 24px rgba(14,17,38,.12); font-size: 12px; }
.bulle b { font-size: 13px; margin-bottom: 2px; } .bulle span { display: flex; align-items: center; gap: 8px; color: ${C.muted}; }
.bulle i { width: 10px; height: 10px; border-radius: 2px; } .bulle em { margin-left: auto; font-style: normal; font-weight: 600; color: ${C.navy}; font-variant-numeric: tabular-nums; }
.bulle small { margin-top: 4px; padding-top: 6px; border-top: 1px solid #eef0f4; color: ${C.navy}; font-weight: 500; }
`
document.head.insertAdjacentHTML('beforeend', `<style>${css}</style>`)
createRoot(document.getElementById('banc')!).render(<Banc />)
