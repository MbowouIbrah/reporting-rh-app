// Écran Budget réalisé (maquette, E.budget l.1518, cartesBudget() l.1468, suivi() l.1453) : cartes KPI en grille de paires,
// puis suivi mensuel (mois du cadre, mois hors période grisés, totaux de la période et de la période comparée, évolution).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { getAnnuel } from '../../api/rapports'
import type { Annuel, SerieMois, Val as Valeur } from '../../api/types'
import { usePeut } from '../../auth/AuthContext'
import { useFiltres } from '../../hooks/useFiltres'
import { baseAnnuel, dec, taux, vide } from '../../lib/annuel'
import { compact, fcfa, pct } from '../../lib/format'
import { indice, lireMois } from '../../lib/periode'
import CarteKpi, { type Kpi } from '../../v2/CarteKpi'
import EnteteEcran from '../../v2/EnteteEcran'
import FiltresV2 from '../../v2/filtres/FiltresV2'
import { nomValeur } from '../../v2/filtres/libelles'
import { grilleKpi } from '../../v2/grilleKpi'
import Progressif, { Val } from '../../v2/Progressif'
import { texteCharge, useChargement } from '../../v2/useChargement'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { moisLib, plageMois, signe, Variation } from './format'

/** Champs mensuels du suivi, dans l'ordre des colonnes (CA, marge et % marge seulement avec le droit « marge »). */
const COLONNES_CA = ['CA', 'Marge', '% marge']
const COLONNES = ['Masse salariale', 'Commissions', 'Primes prod.', 'Frais de mission', 'Logement site déporté']

export default function Budget() {
  const { pathname, search } = useLocation()
  const f = useFiltres({ avecMois: false, comparaison: 'annee', avecCalendrier: true, selections: true })
  const base = f.filtres && baseAnnuel(f.filtres)
  const ann = useQuery({
    queryKey: ['annuel', base],
    queryFn: () => getAnnuel(base!),
    enabled: !!base,
    placeholderData: keepPreviousData,
  })
  const chargement = useChargement(!base || ann.isFetching, !!ann.data)
  const att = chargement.attente
  const a: Annuel | undefined = ann.data
  const peutCa = usePeut('marge:read')

  // Période et comparaison : celles servies (R6), sinon celles choisies.
  const iDu = lireMois(a?.du) ?? f.periode?.sel.d ?? null
  const iAu = lireMois(a?.au) ?? f.periode?.sel.f ?? null
  const cDu = lireMois(a?.cmp_du) ?? f.periode?.cmp.d ?? null
  const cAu = lireMois(a?.cmp_au) ?? f.periode?.cmp.f ?? null
  const sel = f.selection
  const nomSel = (v: string) => (sel ? nomValeur(sel.dim, v) : v)
  const lib = iDu !== null && iAu !== null ? plageMois(iDu, iAu) : ''
  const cmpLib = sel ? nomSel(sel.b) : cDu !== null && cAu !== null ? plageMois(cDu, cAu) : ''

  // Sous filtre, le serveur renvoie null pour le CA et la marge qui n'existent pas à ce niveau : carte « — ».
  const filtre = !!(base && (base.departement || base.service || base.site || base.type_site || base.activite || base.type_contrat
    || base.poste || base.sexe || base.age || base.anciennete))
  const absent = (v: Valeur | undefined) => !!a && filtre && v == null
  const fcfaK = (v: Valeur | undefined) => (vide(v) ? '—' : compact(v))
  const ecart = (v: Valeur | undefined) => (vide(v) ? '—' : `${signe(compact(v))} FCFA`)
  const evolution = 'Évolution'
  const ms = a?.ms_front_back
  const fb = a?.front_back && a.front_back.total > 0 ? a.front_back : null

  const cartes: Kpi[] = [
    ...(peutCa ? [
      { id: 'ca', l: 'Chiffre d’affaires', val: absent(a?.ca_ytd) ? null : fcfaK(a?.ca_ytd), unite: 'FCFA', partiel: !!a?.lignes_ca_marge?.ca.partiel,
        g: evolution, d: <Variation v={a?.ca_cumul?.var_pct} neutre={!!sel} />, pied: ['Par employé front office', vide(a?.ca_par_front) ? '—' : `${compact(a?.ca_par_front)} FCFA`] } as Kpi,
      { id: 'marge', l: 'Marge', val: absent(a?.marge_ytd) ? null : fcfaK(a?.marge_ytd), unite: 'FCFA', partiel: !!a?.lignes_ca_marge?.marge.partiel,
        g: 'Taux de marge', d: pct(a?.taux_marge_ytd), pied: ['Par employé front office', vide(a?.marge_par_front) ? '—' : `${compact(a?.marge_par_front)} FCFA`] } as Kpi,
    ] : []),
    { id: 'commissions', l: 'Commissions', val: fcfaK(a?.commissions_ytd), unite: 'FCFA',
      g: evolution, d: <Variation v={a?.commissions_cumul.var_pct} neutre={!!sel} />, pied: ['Écart en montant', ecart(a?.commissions_cumul.var)] },
    { id: 'primes', l: 'Primes de productivité', val: fcfaK(a?.primes_ytd), unite: 'FCFA',
      g: evolution, d: <Variation v={a?.primes_cumul.var_pct} neutre={!!sel} />, pied: ['Écart en montant', ecart(a?.primes_cumul.var)] },
    { id: 'ms', l: 'Masse salariale', val: fcfaK(a?.cumul_ytd.m), unite: 'FCFA',
      g: evolution, d: <Variation v={a?.cumul_ytd.var_pct} neutre={!!sel} />,
      pied: ['Front office · Back office', ms && !vide(ms.front_pct) ? `${pct(ms.front_pct)} · ${pct(ms.back_pct)}` : '—'] },
    { id: 'effectif', l: 'Effectif global', val: dec(a?.effectif_fin.m),
      g: evolution, d: <Variation v={a?.effectif_fin.var_pct} neutre={!!sel} />,
      pied: ['Front office · Back office', fb ? `${pct(fb.front_pct)} · ${pct(fb.back_pct)}` : '—'] },
    { id: 'part_mad', l: 'Part des MAD', val: vide(a?.part_mad.m) ? '—' : taux(a?.part_mad.m),
      g: 'Pourcentage MAD sites déportés',
      d: a?.mad_deportes_fin.m == null ? '—' : `${dec(a.mad_deportes_fin.m)} · ${pct(a.mad_deportes_fin.part)}`,
      pied: ['MAD en fin de période', a?.mad_fin.m == null ? '—' : `${dec(a.mad_fin.m)} (${cAu !== null && !sel ? moisLib(cAu) : cmpLib} : ${dec(a.mad_fin.m1)})`] },
    ...(peutCa ? [
      { id: 'ca_salarie', l: 'CA par salarié', val: absent(a?.ca_par_effectif?.m) ? null : fcfaK(a?.ca_par_effectif?.m), unite: 'FCFA',
        g: evolution, d: <Variation v={a?.ca_par_effectif?.var_pct} neutre={!!sel} />, pied: ['Écart en montant', ecart(a?.ca_par_effectif?.var)] } as Kpi,
    ] : []),
  ]
  const n = cartes.length
  const G = grilleKpi(n)
  const finCartes = (n - 1) * 30 + 60
  const vers = (id: string) => ({ pathname: `${pathname.replace(/\/$/, '')}/${id}`, search })

  // Suivi mensuel : mois du cadre servi ; les derniers mois sans paie après la période ne sont pas affichés (note sous le tableau).
  const serie = a?.serie_n ?? []
  const iMois = (l: SerieMois, k: number) => (l.annee != null ? indice(l.annee, l.mois) : (iDu ?? 0) + k)
  const aPaie = (l: SerieMois) => l.ms != null
  let fin = serie.length - 1
  while (fin >= 0 && !aPaie(serie[fin]) && iAu !== null && iMois(serie[fin], fin) > iAu) fin--
  const montres = serie.slice(0, fin + 1)
  const caches = serie.slice(fin + 1)
  const note = caches.length && caches[0].annee != null
    ? `${caches.length > 1 ? 'Mois suivants' : 'Mois suivant'} (${plageMois(iMois(caches[0], fin + 1), iMois(caches[caches.length - 1], serie.length - 1))}) : pas encore de paie publiée.`
    : ''
  const dans = (l: SerieMois, k: number) => iDu === null || iAu === null || (iMois(l, k) >= iDu && iMois(l, k) <= iAu)
  const grises = montres.some((l, k) => !dans(l, k))
  // Période pas encore entièrement publiée : total marqué « partiel ».
  const partiel = montres.some((l, k) => dans(l, k) && !aPaie(l))

  const avecCa = peutCa && (!a || 'ca_ytd' in a)
  const valeursMois = (l: SerieMois): ReactNode[] => [
    ...(avecCa ? [fcfa(l.ca), fcfa(l.marge), vide(l.taux_marge) ? '—' : pct(l.taux_marge)] : []),
    fcfa(l.ms), fcfa(l.commissions), fcfa(l.primes), fcfa(l.frais_mission), fcfa(l.logement),
  ]
  const total: ReactNode[] = a ? [
    ...(avecCa ? [fcfa(a.ca_ytd), fcfa(a.marge_ytd), vide(a.taux_marge_ytd) ? '—' : pct(a.taux_marge_ytd)] : []),
    fcfa(a.cumul_ytd.m), fcfa(a.commissions_ytd), fcfa(a.primes_ytd), fcfa(a.frais_mission_ytd), fcfa(a.logement_ytd),
  ] : []
  const totalCmp: ReactNode[] = a ? [
    ...(avecCa ? [fcfa(a.ca_cumul?.m1), fcfa(a.lignes_ca_marge?.marge.m1), vide(a.taux_marge_cmp) ? '—' : pct(a.taux_marge_cmp)] : []),
    fcfa(a.cumul_ytd.m1), fcfa(a.commissions_cumul.m1), fcfa(a.primes_cumul.m1), fcfa(a.frais_mission?.m1), fcfa(a.logement_cumul?.m1),
  ] : []
  const evol: ReactNode[] = a ? [
    ...(avecCa ? [<Variation key="ca" v={a.ca_cumul?.var_pct} neutre={!!sel} />, <Variation key="marge" v={a.lignes_ca_marge?.marge.var_pct} neutre={!!sel} />, '—'] : []),
    ...[a.cumul_ytd, a.commissions_cumul, a.primes_cumul, a.frais_mission, a.logement_cumul].map((c, i) => <Variation key={i} v={c?.var_pct} neutre={!!sel} />),
  ] : []
  const k = montres.length
  const cellules = (vals: ReactNode[], r: number) => vals.map((x, i) => <td key={i} className="n"><Val ms={finCartes + r * 50}>{x}</Val></td>)
  const libA = sel ? nomSel(sel.a) : lib

  return (
    <>
      <EnteteEcran titre="Budget réalisé" transition="titre-budget" bas={f.filtres ? <FiltresV2 f={f} avecProfil /> : undefined} />
      <main className="page">
        <Progressif
          chargement={chargement}
          erreur={!!(f.erreur || (ann.error && !ann.data))}
          onReessayer={() => (f.erreur ? f.relancer() : void ann.refetch())}
          vide={f.vide ? { titre: 'Aucune donnée', texte: 'Aucune période de paie n’a encore été importée.' } : false}
        >
          <p className="contexte">
            {sel
              ? <>Chiffres de <b>{nomSel(sel.a)}</b> comparés à <b>{nomSel(sel.b)}</b>{lib && <>, {lib}</>}.</>
              : <>Chiffres de <b>{lib}</b>, évolution par rapport à <b>{cmpLib}</b>.</>}
            {att && chargement.etat !== 'attente' && <span className={`charge-texte ${chargement.etat}`}>{texteCharge(chargement.etat)}</span>}
          </p>
          <div className="tuiles kpis" style={G.grille}>
            {cartes.map((c, i) => (
              <CarteKpi key={c.id} c={c} ms={G.lecture[i] * 30} vers={vers(c.id)} style={{ ...G.place(i), viewTransitionName: `kpi-${c.id}` }} />
            ))}
          </div>
          <h2 className="section">
            Suivi mensuel · {lib}
            {grises && <small>Mois en gras : période choisie. Mois grisés : hors période, non comptés dans les totaux.</small>}
          </h2>
          <ZoneDefilante nom="Suivi mensuel">
            <div className="defile">
              <table className="dense">
                <thead>
                  <tr>
                    <th>Mois</th>
                    {[...(avecCa ? COLONNES_CA : []), ...COLONNES].map((c) => <th key={c} className="n">{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {montres.map((l, r) => {
                    const ici = dans(l, r)
                    return (
                      <tr key={`${l.annee ?? ''}-${l.mois}`} className={ici ? 'courant' : 'hors'}>
                        <td>
                          {moisLib(iMois(l, r))}
                          <span className="sr-only">{ici ? ' (dans la période)' : ' (hors période)'}</span>
                        </td>
                        {cellules(valeursMois(l), r)}
                      </tr>
                    )
                  })}
                </tbody>
                {a && (
                  <tfoot>
                    <tr><td>Total {libA}{partiel && <> <em className="partiel">partiel</em></>}</td>{cellules(total, k)}</tr>
                    <tr><td>Total {cmpLib}</td>{cellules(totalCmp, k + 1)}</tr>
                    <tr><td>{sel ? 'Écart' : 'Évolution'}</td>{cellules(evol, k + 2)}</tr>
                  </tfoot>
                )}
              </table>
            </div>
          </ZoneDefilante>
          {note && <p className="apres-tableau">{note}</p>}
        </Progressif>
      </main>
    </>
  )
}
