import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { getAnnuel } from '../api/rapports'
import type { Annuel, Cell, SerieMois, Val } from '../api/types'
import { usePeut } from '../auth/AuthContext'
import EntetePage, { OngletsPage } from '../components/EntetePage'
import Etat, { etatErreur } from '../components/Etat'
import { libelleComparaison, libelleCourant, nomValeur } from '../components/FiltresPeriode'
import { useFiltres } from '../hooks/useFiltres'
import { baseAnnuel, dec, exact, perimetre, taux, vide } from '../lib/annuel'
import { MOIS_COURTS, pct, SEP } from '../lib/format'
import { indice, libelleTexte, lireMois } from '../lib/periode'

/** Les 8 indicateurs du Budget réalisé, dans l'ordre des cartes (maquette budget-realise-v3). */
export const KPIS = [
  { id: 'ca', titre: 'Chiffre d’affaires', groupe: 'Activité', ca: true },
  { id: 'marge', titre: 'Marge', groupe: 'Activité', ca: true },
  { id: 'ca_salarie', titre: 'CA par salarié', groupe: 'Activité', ca: true },
  { id: 'ms', titre: 'Masse salariale', groupe: 'Coûts salariaux', ca: false },
  { id: 'commissions', titre: 'Commissions', groupe: 'Coûts salariaux', ca: false },
  { id: 'primes', titre: 'Primes de productivité', groupe: 'Coûts salariaux', ca: false },
  { id: 'effectif', titre: 'Effectif global', groupe: 'Effectifs', ca: false },
  { id: 'part_mad', titre: 'Part des MAD', groupe: 'Effectifs', ca: false },
] as const
export type IdKpi = (typeof KPIS)[number]['id']

const MOIS_3 = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc']
const signe = (n: number) => (n > 0 ? '+' : '')
const NF2 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
const espace = (s: string) => s.replace(/[  ]/g, SEP)
type Nb = Val | number | undefined | null
const absent = (v: Nb): v is null | undefined | 'n/a' => v === null || v === undefined || v === 'n/a'

/** Montant abrégé à deux décimales (« 80,12 M ») : en-tête, graphe, répartitions. Affichage seulement ;
 *  le montant exact reste dans les chiffres clés, l'infobulle et l'export. */
const court = (v: Nb): string => {
  if (absent(v)) return '—'
  const n = Number(v), a = Math.abs(n)
  if (a < 1000) return espace(NF2.format(n))
  // 999 996 donnerait « 1 000 K » : passe en M dès que l'arrondi en K atteint 1 000.
  const [div, u] = Math.round(a / 10) >= 100000 ? [1e6, 'M'] : [1e3, 'K']
  return `${espace(NF2.format(n / div))}${SEP}${u}`
}
/** Part arrondie à l'unité (« 54 % »). */
const pct0 = (v: Nb) => (absent(v) ? '—' : `${Math.round(Number(v) * 100)}${SEP}%`)
/** Évolution en % du serveur : signée, « stable » si nulle. */
const evolPct = (v: Val | undefined) => (vide(v) ? '—' : Number(v) === 0 ? 'stable' : `${signe(Number(v))}${pct(v)}`)
const ecartMontant = (v: Val | undefined) => (vide(v) ? '—' : `${signe(Number(v))}${exact(v)}`)
const ecartNombre = (v: Val | undefined) => (vide(v) ? '—' : Number(v) === 0 ? 'stable' : `${signe(Number(v))}${dec(v)}`)
/** Écart de deux taux en points (affichage seulement), arrondi avant le signe : jamais « -0 pt ». */
const diffPts = (t: Val | undefined, t1: Val | undefined) => (vide(t) || vide(t1) ? null : Math.round((Number(t) - Number(t1)) * 1e4) / 100)
const ecartPts = (t: Val | undefined, t1: Val | undefined) => {
  const d = diffPts(t, t1)
  return d === null ? '—' : d === 0 ? 'stable' : `${signe(d)}${dec(String(d))}${SEP}pt`
}
/** Vert / rouge seulement quand une hausse est clairement bonne (activité) ; sinon neutre. */
const sensCls = (v: Nb, sens: boolean) => (!sens || absent(v) || Number(v) === 0 ? '' : Number(v) > 0 ? 'fav' : 'defav')

/** Évolution d'en-tête : flèche et % en gras, valeur comparée en rappel discret. */
function Evolution({ texte, valeur, sens, rappel }: { texte: string; valeur: number | null; sens: boolean; rappel: string }) {
  const fleche = valeur === null ? '' : valeur > 0 ? '▲ ' : valeur < 0 ? '▼ ' : '= '
  return (
    <div className={`evo ${sensCls(valeur, sens) || 'neutre'}`}>
      <span className="p">{fleche && <span aria-hidden="true">{fleche}</span>}{valeur === 0 ? 'stable' : texte}</span>
      {rappel && <span className="ref">{rappel}</span>}
    </div>
  )
}

/** Barre front / back office. */
const Split = ({ a, b }: { a: number; b: number }) => (a + b > 0 ? (
  <div className="split" title="Front office / Back office" aria-hidden="true"><i style={{ width: `${(a / (a + b)) * 100}%` }} /><i /></div>
) : null)

/** Ligne des chiffres clés ; `x` : valeurs brutes N et N-1 pour l'export. */
type Ligne = { lib: string; n: string; n1?: string; ecart?: string; cls?: string; tot?: boolean; x?: [Val | undefined, Val | undefined] }
const ligneMontant = (lib: string, c: Cell | undefined, sens = false, tot = false): Ligne => ({
  lib, n: exact(c?.m), n1: exact(c?.m1), ecart: evolPct(c?.var_pct), cls: sensCls(c?.var_pct, sens), tot, x: [c?.m, c?.m1],
})
const ligneNombre = (lib: string, c: Cell | undefined, tot = false): Ligne => ({ lib, n: dec(c?.m), n1: dec(c?.m1), ecart: ecartNombre(c?.var), tot, x: [c?.m, c?.m1] })

type Rep = { lib: string; m: Val; m1: Val; evol: string; part?: Val }
type Bloc = { titre: string; nb: boolean; lignes: Rep[] }
/** Lignes non nulles, de la plus grande à la plus petite ; part du total N (ratio d'affichage si le serveur ne la donne pas). */
function lignesRep(lignes: Rep[]) {
  const l = lignes.filter((x) => Number(x.m ?? 0) > 0 || Number(x.m1 ?? 0) > 0).sort((a, b) => Number(b.m ?? 0) - Number(a.m ?? 0))
  if (l.length < 2) return []
  const total = l.reduce((s, x) => s + Number(vide(x.m) ? 0 : x.m), 0)
  return l.map((x) => ({ ...x, p: x.part !== undefined && !vide(x.part) ? Number(x.part) : total > 0 && !vide(x.m) ? Number(x.m) / total : null }))
}
function Repartition({ bloc, anN, anN1 }: { bloc: Bloc; anN: string; anN1: string }) {
  const l = lignesRep(bloc.lignes)
  if (!l.length) return null
  const fmt = bloc.nb ? dec : court
  return (
    <div className="rep-bloc">
      <h4>{bloc.titre}</h4>
      <div className="tableau-defile">
        <table className="rep">
          <thead><tr>
            <th scope="col"><span className="sr-only">Libellé</span></th><th scope="col" className="num">{anN}</th>
            <th scope="col" className="num">{anN1}</th><th scope="col" className="num">Évol.</th><th scope="col" className="part">Part de {anN}</th>
          </tr></thead>
          <tbody>
            {l.map((x) => (
              <tr key={x.lib}>
                <th scope="row">{x.lib}</th>
                <td className="num" title={bloc.nb ? undefined : exact(x.m)}>{fmt(x.m)}</td>
                <td className="num" title={bloc.nb ? undefined : exact(x.m1)}>{fmt(x.m1)}</td>
                <td className="num">{x.evol}</td>
                <td className="part">{x.p === null ? '—' : (
                  <><span className="barre" style={{ width: `${Math.max(0, Math.min(1, x.p)) * 70}%` }} /><span>{pct0(x.p)}</span></>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

type Point = { lib: string; n: number | null; n1: number | null }
/** Graphe N / N-1 mois par mois, sans cadre : 6 emplacements au moins, valeurs affichées jusqu'à 12 mois. */
function Graphe({ points, fmt, titre, anN, anN1 }: { points: Point[]; fmt: (v: number) => string; titre: string; anN: string; anN1: string }) {
  if (points.every((p) => p.n === null && p.n1 === null)) {
    return <p className="note">Pas de série mensuelle disponible pour ces filtres.</p>
  }
  const W = Math.max(520, points.length * 40), H = 170, haut = 18, bas = 22
  const vals = points.flatMap((p) => [p.n, p.n1]).filter((v): v is number => v !== null)
  const max = Math.max(0, ...vals), min = Math.min(0, ...vals)
  const etendue = (max - min) * 1.04 || 1
  const y = (v: number) => haut + ((max - v) / etendue) * (H - haut - bas)
  const pas = W / Math.max(points.length, 6)
  const x0 = (W - pas * points.length) / 2
  const larg = pas * 0.32
  const etiquettes = points.length <= 12
  const barre = (v: number | null, x: number, classe: string, info: string) => v === null ? null : (
    <rect className={classe} x={x} width={larg} y={Math.min(y(v), y(0))} height={Math.max(1, Math.abs(y(v) - y(0)))}>
      <title>{`${info} : ${fmt(v)}`}</title>
    </rect>
  )
  return (
    <>
      <svg className="graphe" viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: Math.max(720, W) }} role="img" aria-label={`${titre}, mois par mois, ${anN} comparé à ${anN1}`}>
        <line className="axe" x1={0} x2={W} y1={y(0)} y2={y(0)} />
        {points.map((p, i) => {
          const c = x0 + i * pas + pas / 2
          return (
            <g key={i}>
              {barre(p.n1, c - larg - 1, 'b-n1', `${p.lib}, ${anN1}`)}
              {barre(p.n, c + 1, 'b-n', `${p.lib}, ${anN}`)}
              {etiquettes && p.n !== null && <text className="val" x={c + 1 + larg / 2} y={y(Math.max(p.n, 0)) - 4} textAnchor="middle">{fmt(p.n)}</text>}
              <text className="mois" x={c} y={H - 6} textAnchor="middle">{p.lib}</text>
            </g>
          )
        })}
      </svg>
      <p className="legende"><span><span className="pastille b-n" />{anN}</span><span><span className="pastille b-n1" />{anN1}</span></p>
    </>
  )
}

const nombre = (v: Nb) => (absent(v) ? null : Number(v))

/** Année courte d'une période pour les en-têtes de répartition : « 2025 », ou « 2024-25 » à cheval sur deux années. */
const anneeCourte = (du?: string | null, au?: string | null) => {
  if (!au) return ''
  const a1 = (du ?? au).slice(0, 4), a2 = au.slice(0, 4)
  return a1 === a2 ? a2 : `${a1}-${a2.slice(2)}`
}

type Detail = {
  v: Val | undefined; texte: string; unite?: string; evo: ReactNode; bloc?: ReactNode
  points: Point[]; fmtGraphe: (v: number) => string; cles: Ligne[]; reps: Bloc[]; partiel: boolean; anN: string; anN1: string
}

/** Tout ce que montre la page (et que reprend l'export), calculé une seule fois depuis la réponse du serveur. */
function construire(a: Annuel, id: IdKpi, perTab: string, perCmp: string, filtres: { du?: string; au?: string } | null | undefined): Detail {
  const moisFin = a.mois_fin ? MOIS_COURTS[a.mois_fin - 1] : ''
  const fb = a.front_back && a.front_back.total > 0 ? a.front_back : null
  const msFb = a.ms_front_back && !vide(a.ms_front_back.front_pct) ? a.ms_front_back : null
  // Mois de la période (le cadre peut en montrer d'autres) ; la série N-1 est alignée sur la série N.
  const iDu = lireMois(a.du ?? filtres?.du)
  const iAu = lireMois(a.au ?? filtres?.au)
  const dansPeriode = (l: SerieMois) =>
    l.annee == null || iDu === null || iAu === null || (indice(l.annee, l.mois) >= iDu && indice(l.annee, l.mois) <= iAu)
  const idx = a.serie_n.map((_, j) => j).filter((j) => dansPeriode(a.serie_n[j]))
  const annees = new Set(idx.map((j) => a.serie_n[j].annee))
  const libMois = (l: SerieMois) => `${MOIS_3[l.mois - 1]}${annees.size > 1 && l.annee ? ` ${String(l.annee).slice(2)}` : ''}`
  const paye = (s: SerieMois[], cle: 'commissions' | 'primes') =>
    idx.filter((j) => s[j] && !vide(s[j][cle]) && Number(s[j][cle]) !== 0).length

  // Valeur mensuelle du graphe (affichage seulement).
  const serie = (l: SerieMois | undefined): number | null => {
    if (!l) return null
    switch (id) {
      case 'ca': return nombre(l.ca)
      case 'marge': return nombre(l.marge)
      case 'ms': return nombre(l.ms)
      case 'commissions': return nombre(l.commissions)
      case 'primes': return nombre(l.primes)
      case 'effectif': return l.effectif
      case 'ca_salarie': { const c = nombre(l.ca); return c !== null && l.effectif ? c / l.effectif : null }
      case 'part_mad': return l.effectif && l.effectif_contrat ? (l.effectif_contrat.MAD ?? 0) / l.effectif : null
    }
  }
  const fmtGraphe = id === 'effectif' ? (v: number) => dec(String(v)) : id === 'part_mad' ? (v: number) => pct(String(v)) : court
  const points: Point[] = idx.map((j) => ({ lib: libMois(a.serie_n[j]), n: serie(a.serie_n[j]), n1: serie(a.serie_n1[j]) }))

  // En-tête : grande valeur, évolution, contexte.
  const rappel = (t: string) => (perCmp ? `${perCmp} : ${t}` : '')
  const evol = (c: Cell | undefined, sens = false, fmt: (v: Nb) => string = court) => (
    <Evolution texte={evolPct(c?.var_pct)} valeur={vide(c?.var_pct) ? null : Number(c?.var_pct)} sens={sens} rappel={rappel(fmt(c?.m1))} />
  )
  const parFront = (v: Val | undefined) => (vide(v) ? undefined : <span>Par employé front office : <b>{court(v)}</b></span>)
  const tete: Pick<Detail, 'v' | 'texte' | 'unite' | 'evo' | 'bloc'> = (() => {
    switch (id) {
      case 'ca': return { v: a.ca_ytd, texte: court(a.ca_ytd), unite: 'FCFA', evo: evol(a.ca_cumul, true), bloc: parFront(a.ca_par_front) }
      case 'marge': return {
        v: a.marge_ytd, texte: court(a.marge_ytd), unite: 'FCFA', bloc: parFront(a.marge_par_front),
        evo: <Evolution texte={`Taux de marge ${taux(a.taux_marge_ytd)}`} valeur={null} sens={false} rappel={rappel(taux(a.taux_marge_cmp))} />,
      }
      case 'ca_salarie': return {
        v: a.ca_par_effectif?.m, texte: court(a.ca_par_effectif?.m), unite: 'FCFA', evo: evol(a.ca_par_effectif, true),
        bloc: <span>CA ÷ effectif moyen ({dec(a.effectif_moyen?.m)}{SEP}pers.)</span>,
      }
      case 'ms': return {
        v: a.cumul_ytd.m, texte: court(a.cumul_ytd.m), unite: 'FCFA', evo: evol(a.cumul_ytd),
        bloc: msFb && <>
          <span>Front office <b>{pct0(msFb.front_pct)}</b> · Back office <b>{pct0(msFb.back_pct)}</b></span>
          <Split a={Number(msFb.front)} b={Number(msFb.back)} />
        </>,
      }
      case 'commissions': return { v: a.commissions_ytd, texte: court(a.commissions_ytd), unite: 'FCFA', evo: evol(a.commissions_cumul) }
      case 'primes': return { v: a.primes_ytd, texte: court(a.primes_ytd), unite: 'FCFA', evo: evol(a.primes_cumul) }
      case 'effectif': return {
        v: a.effectif_fin.m, texte: dec(a.effectif_fin.m), unite: `pers. fin ${moisFin}`, evo: evol(a.effectif_fin, false, (v) => dec(typeof v === 'number' ? String(v) : v ?? undefined)),
        bloc: fb && <>
          <span>Front office <b>{dec(String(fb.front))}</b> · Back office <b>{dec(String(fb.back))}</b></span>
          <Split a={fb.front} b={fb.back} />
        </>,
      }
      case 'part_mad': {
        const d = diffPts(a.part_mad.m, a.part_mad.m1)
        return {
          v: a.part_mad.m, texte: taux(a.part_mad.m),
          evo: <Evolution texte={ecartPts(a.part_mad.m, a.part_mad.m1)} valeur={d} sens={false} rappel={rappel(taux(a.part_mad.m1))} />,
          bloc: vide(a.mad_deportes_fin?.m) ? undefined
            : <span>MAD sites déportés : <b>{dec(a.mad_deportes_fin.m)}</b> sur {dec(a.mad_fin?.m)} ({pct0(a.mad_deportes_fin.part)})</span>,
        }
      }
    }
  })()

  // Chiffres clés : N, N-1, écart.
  const budget = (c: (Cell & { budget?: Val; ecart?: Val; ecart_pct?: Val }) | undefined): Ligne[] => !c || vide(c.budget) ? [] : [
    { lib: 'Budget', n: exact(c.budget), x: [c.budget, undefined] },
    { lib: 'Écart au budget', n: `${ecartMontant(c.ecart)}${vide(c.ecart_pct) ? '' : ` (${evolPct(c.ecart_pct)})`}`, cls: sensCls(c.ecart, true), x: [c.ecart, undefined] },
  ]
  const front = (lib: string, v: Val | undefined): Ligne[] => vide(v) ? [] : [
    { lib: `${lib} par employé front office`, n: exact(v), x: [v, undefined] },
    { lib: 'Effectif moyen front office', n: dec(a.effectif_moyen_front), x: [a.effectif_moyen_front, undefined] },
  ]
  const nbMois = a.cumul_ytd.nb_mois
  const cles: Ligne[] = (() => {
    switch (id) {
      case 'ca': return [ligneMontant('Chiffre d’affaires', a.ca_cumul, true, true), ...budget(a.lignes_ca_marge?.ca), ...front('CA', a.ca_par_front)]
      case 'marge': return [
        { lib: 'Marge', n: exact(a.marge_ytd), tot: true, x: [a.marge_ytd, undefined] },
        {
          lib: 'Taux de marge', n: taux(a.taux_marge_ytd), n1: taux(a.taux_marge_cmp), ecart: ecartPts(a.taux_marge_ytd, a.taux_marge_cmp),
          cls: sensCls(diffPts(a.taux_marge_ytd, a.taux_marge_cmp), true),
        },
        ...budget(a.lignes_ca_marge?.marge),
        { lib: 'CA des mois avec marge saisie', n: exact(a.ca_avec_marge), x: [a.ca_avec_marge, undefined] },
        { lib: 'Mois avec marge saisie', n: a.nb_mois_marge != null ? `${a.nb_mois_marge} sur ${nbMois}` : '—' },
        ...front('Marge', a.marge_par_front),
      ]
      case 'ca_salarie': return [
        ligneMontant('CA par salarié', a.ca_par_effectif, true, true), ligneMontant('Chiffre d’affaires', a.ca_cumul, true), ligneNombre('Effectif moyen', a.effectif_moyen),
      ]
      case 'ms': return [
        ligneMontant('Masse salariale', a.cumul_ytd, false, true),
        ...(msFb ? [
          { lib: `dont front office (${pct0(msFb.front_pct)})`, n: exact(msFb.front), x: [msFb.front, undefined] as Ligne['x'] },
          { lib: `dont back office (${pct0(msFb.back_pct)})`, n: exact(msFb.back), x: [msFb.back, undefined] as Ligne['x'] },
        ] : []),
      ]
      case 'commissions':
      case 'primes': {
        const c = id === 'commissions' ? a.commissions_cumul : a.primes_cumul
        return [
          ligneMontant(id === 'commissions' ? 'Commissions' : 'Primes de productivité', c, false, true),
          { lib: 'Mois avec un montant payé', n: `${paye(a.serie_n, id)} sur ${idx.length}`, n1: `${paye(a.serie_n1, id)} sur ${idx.length}` },
        ]
      }
      case 'effectif': return [
        ligneNombre(`Effectif fin ${moisFin}`, a.effectif_fin, true),
        ...(fb ? [
          { lib: `dont front office (${pct0(fb.front_pct)})`, n: dec(String(fb.front)), x: [String(fb.front), undefined] as Ligne['x'] },
          { lib: `dont back office (${pct0(fb.back_pct)})`, n: dec(String(fb.back)), x: [String(fb.back), undefined] as Ligne['x'] },
        ] : []),
        ligneNombre('Effectif moyen sur la période', a.effectif_moyen),
      ]
      case 'part_mad': return [
        { lib: 'Part des MAD', n: taux(a.part_mad.m), n1: taux(a.part_mad.m1), ecart: ecartPts(a.part_mad.m, a.part_mad.m1), tot: true },
        ligneNombre('Effectif moyen MAD', a.effectif_moyen_mad),
        ligneNombre('Effectif moyen total', a.effectif_moyen),
        ligneNombre(`MAD fin ${moisFin}`, a.mad_fin),
        ligneNombre('dont sur sites déportés', a.mad_deportes_fin),
      ]
    }
  })()

  const reps: Bloc[] = id === 'ms' ? [
    { titre: 'Par type de contrat', nb: false, lignes: Object.entries(a.ms_contrat).map(([c, x]) => ({ lib: c, m: x.m, m1: x.m1, evol: evolPct(x.var_pct), part: x.part })) },
    { titre: 'Par service', nb: false, lignes: a.par_service.map((x) => ({ lib: x.service, m: x.m, m1: x.m1, evol: evolPct(x.var_pct) })) },
    { titre: 'Par site', nb: false, lignes: a.c_site.map((x) => ({ lib: x.site, m: x.ms.m, m1: x.ms.m1, evol: evolPct(x.ms.var_pct) })) },
  ] : id === 'effectif' ? [
    { titre: `Par type de contrat (fin ${moisFin})`, nb: true, lignes: Object.entries(a.effectif_fin_contrat).map(([c, x]) => ({ lib: c, m: x.m, m1: x.m1, evol: ecartNombre(x.var), part: x.part })) },
    { titre: 'Par site (personnes payées sur la période)', nb: true, lignes: a.c_site.map((x) => ({ lib: x.site, m: x.effectif.m, m1: x.effectif.m1, evol: ecartNombre(x.effectif.var) })) },
  ] : []

  return {
    ...tete, points, fmtGraphe, cles, reps,
    partiel: (id === 'ca' || id === 'marge') && !!a.lignes_ca_marge?.[id].partiel,
    anN: anneeCourte(a.du, a.au) || perTab, anN1: anneeCourte(a.cmp_du, a.cmp_au) || perCmp,
  }
}

/** Export tableur : CSV séparé par « ; », UTF-8 avec BOM (Excel l'ouvre tel quel), montants exacts à virgule. */
type Cel = string | Val | undefined
function telechargerCsv(nom: string, lignes: Cel[][]) {
  const cel = (v: Cel) => {
    const t = v == null ? '' : v.replace(/[  ]/g, ' ')
    return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  const csv = '﻿' + lignes.map((l) => l.map(cel).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const lien = document.createElement('a')
  lien.href = url
  lien.download = nom
  document.body.appendChild(lien)
  lien.click()
  lien.remove()
  URL.revokeObjectURL(url)
}
/** Valeur brute du serveur pour le tableur : virgule décimale, aucun arrondi. */
const brut = (v: Val | undefined) => (vide(v) ? '' : v.replace('.', ','))
function lignesExport(d: Detail, titre: string, periode: string, perTab: string, perCmp: string, portee: string): Cel[][] {
  const out: Cel[][] = [[titre], ['Période', periode], ...(perTab === periode ? [['Comparé à', perCmp]] : [['Comparaison', `${perTab} / ${perCmp}`]]), ['Périmètre', portee], [], ['Chiffres clés'], ['Indicateur', perTab, perCmp, 'Écart']]
  for (const l of d.cles) {
    out.push(l.x ? [l.lib, brut(l.x[0]) || l.n, brut(l.x[1]) || (l.n1 ?? ''), l.ecart ?? ''] : [l.lib, l.n, l.n1 ?? '', l.ecart ?? ''])
  }
  for (const b of d.reps) {
    const l = lignesRep(b.lignes)
    if (!l.length) continue
    out.push([], [`Répartition ${b.titre.toLowerCase()}`], ['Libellé', d.anN, d.anN1, 'Évol.', `Part de ${d.anN}`])
    for (const x of l) out.push([x.lib, brut(x.m), brut(x.m1), x.evol, x.p === null ? '' : `${String(Math.round(x.p * 1000) / 10).replace('.', ',')} %`])
  }
  return out
}

/** Sur mobile, l'onglet actif peut sortir de la rangée : on le ramène à l'écran. */
const montrer = (el: HTMLAnchorElement | null) => { el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }

export default function DetailKpi() {
  const { pathname, search } = useLocation()
  const [, racine = 'budget-realise', id] = pathname.split('/')
  const f = useFiltres({ avecMois: false, comparaison: 'annee', avecCalendrier: true, selections: true })
  const base = f.filtres && baseAnnuel(f.filtres)
  const ann = useQuery({
    queryKey: ['annuel', base],
    queryFn: () => getAnnuel(base!),
    enabled: !!base,
    placeholderData: keepPreviousData,
  })
  const peutCa = usePeut('marge:read')
  const [copie, setCopie] = useState('')
  const autorises = KPIS.filter((k) => peutCa || !k.ca)
  const i = autorises.findIndex((k) => k.id === id)
  if (i < 0) return <Navigate replace to={{ pathname: `/${racine}/${autorises[0].id}`, search }} />
  const k = autorises[i]
  const prec = autorises[(i - 1 + autorises.length) % autorises.length]
  const suiv = autorises[(i + 1) % autorises.length]
  const lien = (x: string) => ({ pathname: `/${racine}/${x}`, search })

  const a = ann.data
  // R9 : deux sélections comparées sur la même période (comme le résumé) : A et B remplacent N et N-1.
  const sel = f.selection
  const periode = libelleTexte(a?.du, a?.au) || (f.filtres ? libelleCourant(f.filtres) : '')
  const perTab = sel ? nomValeur(sel.dim, sel.a) : periode
  const perCmp = sel ? nomValeur(sel.dim, sel.b) : libelleTexte(a?.cmp_du, a?.cmp_au) || (f.filtres ? libelleComparaison(f.filtres, 'annee') : '')
  const zone = f.filtres ? perimetre(sel ? { ...f.filtres, [sel.dim]: undefined } : f.filtres) : []
  const portee = zone.length ? zone.join(' · ') : 'Tout le groupe'
  const calc = a ? construire(a, k.id, perTab, perCmp, f.filtres) : null
  const d = calc && sel ? { ...calc, anN: perTab, anN1: perCmp } : calc

  const copier = () => {
    navigator.clipboard?.writeText(window.location.href).then(() => setCopie(pathname + search), () => undefined)
  }
  const exporter = () => {
    if (d) telechargerCsv(`${k.id}-${a?.du ?? ''}-${a?.au ?? ''}.csv`, lignesExport(d, `Budget réalisé : ${k.titre}`, periode, perTab, perCmp, portee))
  }

  return (
    <section className={`page-ecran page-etroite detail-kpi${ann.isPlaceholderData ? ' maj' : ''}`} aria-busy={ann.isFetching || undefined}>
      <EntetePage
        fil={[{ lib: 'Budget réalisé', to: { pathname: `/${racine}`, search } }]}
        titre={k.titre}
        section="Budget réalisé"
        statut={d?.partiel ? { ton: 'att', lib: 'Partiel', aide: 'Total incomplet : une case attendue n’est pas renseignée' } : undefined}
        meta={<>Famille : {k.groupe}{periode && (
          <> · Cumul <strong>{periode}</strong>{sel
            ? <> · <strong>{perTab}</strong> comparé à <strong>{perCmp}</strong></>
            : perCmp && <> · comparé à <strong>{perCmp}</strong></>} · {portee}</>
        )}</>}
        actions={<>
          <button type="button" className="bouton bouton-secondaire" onClick={copier}>{copie === pathname + search ? 'Lien copié' : 'Copier le lien'}</button>
          <button type="button" className="bouton bouton-secondaire" onClick={exporter} disabled={!d}>Exporter (Excel)</button>
        </>}
        bas={
          <OngletsPage
            label="Autres indicateurs"
            fin={
              <nav className="pn" aria-label="Indicateur voisin">
                <Link to={lien(prec.id)} aria-label={`Indicateur précédent : ${prec.titre}`} title={`Précédent : ${prec.titre}`}>‹</Link>
                <Link to={lien(suiv.id)} aria-label={`Indicateur suivant : ${suiv.titre}`} title={`Suivant : ${suiv.titre}`}>›</Link>
              </nav>
            }
          >
            {autorises.map((x) => (
              <Link key={x.id} to={lien(x.id)} aria-current={x.id === k.id ? 'page' : undefined} ref={x.id === k.id ? montrer : undefined}>{x.titre}</Link>
            ))}
          </OngletsPage>
        }
      />
      {f.erreur ? <Etat type={etatErreur(f.erreur)} onRetry={f.relancer} /> : f.vide && <Etat type="vide" />}
      {ann.error && !a && <Etat type={etatErreur(ann.error)} onRetry={() => ann.refetch()} />}
      {!a && !ann.error && !f.erreur && !f.vide && <Etat type="chargement" />}
      {d && <Contenu d={d} id={k.id} titre={k.titre} perTab={perTab} perCmp={perCmp} />}
    </section>
  )
}

function Contenu({ d, id, titre, perTab, perCmp }: { d: Detail; id: IdKpi; titre: string; perTab: string; perCmp: string }) {
  const reps = d.reps.filter((b) => lignesRep(b.lignes).length)
  return (
    <>
      <div className="det-tete">
        <div>
          {vide(d.v)
            ? <div className="v">—<span className="u"> Non disponible pour ces filtres</span></div>
            : <div className="v">{d.texte}{d.unite && <span className="u">{SEP}{d.unite}</span>}</div>}
          {!vide(d.v) && d.evo}
        </div>
        {d.bloc && <div className="bloc">{d.bloc}</div>}
      </div>
      <section className="carte-sec">
        <h3>Évolution mois par mois</h3>
        <Graphe points={d.points} fmt={d.fmtGraphe} titre={titre} anN={perTab} anN1={perCmp} />
      </section>
      <section className="carte-sec">
        <h3>Chiffres clés</h3>
        <div className="tableau-defile">
          <table className="lst cles">
            <thead><tr>
              <th scope="col"><span className="sr-only">Indicateur</span></th><th scope="col" className="num">{perTab}</th>
              <th scope="col" className="num">{perCmp}</th><th scope="col" className="num">Écart</th>
            </tr></thead>
            <tbody>
              {d.cles.map((l) => (
                <tr key={l.lib} className={l.tot ? 'tot' : undefined}>
                  <th scope="row">{l.lib}</th><td className="num">{l.n}</td><td className="num">{l.n1 ?? '—'}</td>
                  <td className={`num${l.cls ? ` ${l.cls}` : ''}`}>{l.ecart ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {d.partiel && <p className="note">Total partiel : une case attendue n’est pas renseignée.</p>}
        {id === 'part_mad' && <p className="note">Part des MAD = effectif moyen MAD ÷ effectif moyen total.</p>}
      </section>
      {reps.length > 0 && (
        <section className="carte-sec">
          <h3>Répartition</h3>
          {reps.map((b) => <Repartition key={b.titre} bloc={b} anN={d.anN} anN1={d.anN1} />)}
        </section>
      )}
    </>
  )
}
