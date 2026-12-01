import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type CSSProperties, Fragment, type ReactNode, useState } from 'react'
import { useEnregistrerColonnes } from '../api/admin'
import { getIndividuelTous } from '../api/rapports'
import type { Cell, IndividuelTous, MoisIndividuel, Val } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import ConfirmerColonne from '../components/ConfirmerColonne'
import Etat, { etatErreur } from '../components/Etat'
import { TitreRapport } from '../components/ExportPdf'
import FiltresPeriode, { libelleComparaison, libelleCourant } from '../components/FiltresPeriode'
import { useAttente } from '../hooks/useAttente'
import { useFiltres } from '../hooks/useFiltres'
import { useOrdreColonnes } from '../hooks/useOrdreColonnes'
import { useSalaries } from '../hooks/useSalaries'
import { abr, fp, NB, num, pcServeur, SEUIL_VAR } from '../lib/charges'
import { decimal2, fcfa, matriculeAffiche, montantEntier, MOIS_COURTS } from '../lib/format'

/** Rubriques du reporting individuel, dans l'ordre demandé (servies aussi par l'API). */
const COLONNES = [
  'Salaire brut garanti',
  'Commission',
  'Primes de productivité',
  'Brut réel',
  'Bonus',
  'Primes sur ventes',
  'Primes sur résultats',
  'Marge MAD + TVA',
  'Crédit téléphonique',
  'Frais de mission',
  'Primes exceptionnelles',
  'Logement site déporté',
  'Carburant véhicule service',
]
const LOGEMENT = 'Logement site déporté'
/** Composantes du brut réel (QUESTIONS_CLIENT F7) : lues en dépliant la ligne Brut réel. */
const BRUT_REEL = 'Brut réel'
const COMPO_BRUT = ['Salaire brut garanti', 'Commission', 'Bonus', 'Primes sur ventes']

type ColActivite = 'ventes' | 'clients' | 'productivite' | 'ca_individuel' | 'marge_individuelle'
type Mode = 'montants' | 'personnes'

/** Deux décimales fixes (indice de productivité) : « 1,5 » devient « 1,50 », « 2 » devient « 2,00 ». */
const deuxDecimales = (s: string) => (!/\d/.test(s) ? s : !s.includes(',') ? `${s},00` : s.length - s.indexOf(',') === 2 ? `${s}0` : s)
/** Montants (CA, marge) : partie entière, sans arrondi ; ventes, clients : deux décimales au plus ; indice : deux décimales.
 *  Valeur absente : « - », comme les mois sans données. */
const texteActivite = (cle: ColActivite, v: string | null | undefined) => {
  const t = cle === 'ca_individuel' || cle === 'marge_individuelle' ? montantEntier(v) : decimal2(v)
  return t === '—' ? '-' : cle === 'productivite' ? deuxDecimales(t) : t
}

/** Variation servie (ratio) en % ; couleur pour les écarts forts. Activité : une hausse est favorable. */
function variation(c: Cell | undefined, hausseFavorable = false) {
  const v = c?.m1 == null ? null : pcServeur(c.var_pct)
  if (v == null) return { txt: '-', classe: '' }
  const fort = Math.abs(v) >= SEUIL_VAR
  return { txt: fp(v), classe: !fort ? '' : (v > 0) !== hausseFavorable ? 'defavorable' : 'favorable' }
}

/** Effectif moyen servi : entier, ou une décimale s'il ne tombe pas juste. */
const effectif = (v: Val | undefined) => {
  const x = num(v)
  return x == null ? '-' : Number.isInteger(x) ? String(x) : x.toFixed(1).replace('.', ',')
}

/** Ancienneté servie (mois révolus à la fin de la période) : « 6 ans », « 1 an », « 8 mois ». */
function anciennete(n: number | null | undefined) {
  if (n == null || n < 0) return '-'
  if (n < 12) return `${n}${NB}mois`
  const a = Math.floor(n / 12)
  return `${a}${NB}an${a > 1 ? 's' : ''}`
}
/** Montant servi, « - » s'il est sans objet. */
const montant = (v: Val | undefined) => (num(v) == null ? '-' : fcfa(v!))

/** Titre court de la colonne comparée : son année, « 2024-2025 » sur deux années, « Comparé » dans la même année. */
function titreComparee(d: IndividuelTous) {
  if (!d.cmp_du || !d.cmp_au) return 'Comparé'
  const a1 = d.cmp_du.slice(0, 4)
  const a2 = d.cmp_au.slice(0, 4)
  if (a1 !== a2) return `${a1}-${a2}`
  return a1 !== d.du?.slice(0, 4) ? a1 : 'Comparé'
}

type Entete = Record<string, unknown>

/** Tableau d'un bloc : mois de la période, puis Total, période comparée et variation figés à droite. */
function Tableau({ d, titre, totalTitre, cmpTitre, cmpAide, children, pied }: {
  d: IndividuelTous; titre: string; totalTitre: string; cmpTitre: string; cmpAide: string; children: ReactNode; pied?: ReactNode
}) {
  const annees = new Set(d.mois.map((m) => m.annee))
  return (
    <div className="indiv-defile">
      <table className="indiv-table" style={{ '--nb-mois': d.mois.length } as CSSProperties}>
        <colgroup>
          <col className="rub" />
          {d.mois.map((m) => <col className="mois" key={`${m.annee}-${m.mois}`} />)}
          <col className="tot" /><col className="cmp" /><col className="var" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{titre}</th>
            {d.mois.map((m) => (
              <th scope="col" key={`${m.annee}-${m.mois}`}>
                {MOIS_COURTS[m.mois - 1]}{annees.size > 1 && m.annee ? ` ${String(m.annee).slice(2)}` : ''}
              </th>
            ))}
            <th scope="col" className="tot">{totalTitre}</th>
            <th scope="col" className="cmp" title={cmpAide}>{cmpTitre}</th>
            <th scope="col" className="var" title="Variation par rapport à la période comparée">Var.</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
        {pied && <tfoot>{pied}</tfoot>}
      </table>
    </div>
  )
}

/** Reporting individuel (R8) : tous les employés du périmètre par défaut, ou l'employé choisi. */
export default function Individuel() {
  const f = useFiltres({ avecMois: false, comparaison: 'annee', avecCalendrier: true })
  const ff = f.filtres
  const salaries = useSalaries(ff?.annee, ff?.calendrier, ff?.du, ff?.au)
  const q = useQuery({
    queryKey: ['individuel-tous', ff],
    queryFn: () => getIndividuelTous(ff!),
    enabled: !!ff,
    placeholderData: keepPreviousData,
  })
  const [maj, relais] = useAttente(q.isPlaceholderData)
  const d = q.data
  const lib = ff ? { prec: libelleComparaison(ff, 'annee'), cour: libelleCourant(ff) } : null

  const [mode, setMode] = useState<Mode>('montants')
  const [ouvert, setOuvert] = useState(false)
  const [horsOuvert, setHorsOuvert] = useState(false)

  // Ordre global des rubriques (serveur, commun avec DONNEES), modifiable en glissant les lignes par qui a le droit ;
  // chaque rubrique affichée est enregistrée par ses rubriques sources.
  const { can } = useAuth()
  const ecrire = useEnregistrerColonnes()
  const modifiable = can('referentiel:write') && !maj
  const colonnes = useOrdreColonnes(d?.rubriques ?? COLONNES, new Set(d?.exclues), {
    modifiable,
    enregistrer: (l) =>
      ecrire.mutateAsync(l.flatMap((x) => (d?.sources?.[x.colonne] ?? [x.colonne]).map((r) => ({ rubrique: r, exclu: x.exclu })))),
  })
  const { ordre, exclues } = colonnes
  const compo = ordre.includes(BRUT_REEL) ? COMPO_BRUT.filter((r) => ordre.includes(r)) : []
  const libres = ordre.filter((r) => !compo.includes(r))
  const comptees = libres.filter((r) => !exclues.has(r))
  const horsTotal = libres.filter((r) => exclues.has(r))

  const entete = (r: string): Entete => {
    const e = colonnes.entete(r)
    return modifiable ? { ...e, title: 'Glisser pour déplacer la ligne (Alt + ← / → au clavier)' } : e
  }

  const tete = (
    <>
      <TitreRapport titre="REPORTING INDIVIDUEL" />
      {ff && (
        <FiltresPeriode avecMois={false} avecProfil comparaison="annee" filtres={ff} departements={f.departements} services={f.services} sites={f.sites} typesSite={f.typesSite} postes={f.postes} activites={f.activites} typesContrat={f.typesContrat} salaries={f.garderSalaries(salaries)} partage={f.partage} periode={f.periode} onChange={f.set} puces />
      )}
      {f.erreur ? <Etat type={etatErreur(f.erreur)} onRetry={f.relancer} /> : f.vide && <Etat type="vide" />}
      {q.error && !q.isLoading &&
        (ff?.matricule && etatErreur(q.error) === '404' ? (
          <Etat type="404" titre="Matricule introuvable" aide="Cet employé n’a aucune donnée sur cette période dans votre périmètre." />
        ) : (
          <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />
        ))}
      {q.isLoading && !d && <Etat type="chargement" />}
      <ConfirmerColonne {...colonnes} />
    </>
  )
  const classe = `page-ecran rapport-excel indiv${maj ? ' maj' : ''}${relais ? ' relais' : ''}`
  if (!d) return <section className={classe} aria-busy={q.isLoading || undefined}>{tete}</section>

  const seul = !!d.matricule
  const pers = mode === 'personnes' && !seul
  const cmpTitre = titreComparee(d)
  const cmpAide = lib?.prec ?? ''

  // Logement site déporté : sans objet (« - ») dans un mois sans site déporté (au total : le serveur).
  // Mois sans données (pas encore importé ou hors périmètre) : « - », jamais 0 ; 0 reste un vrai zéro.
  const sansObjet = (r: string, m: MoisIndividuel) => r === LOGEMENT && m.present && !m.deporte
  const s = d.synthese

  const ligne = (r: string, classeLigne: string, contenu: ReactNode, glissable = true) => {
    const c = pers ? s?.rubriques[r]?.personnes : s?.rubriques[r]?.montant
    const fmt = pers ? effectif : montant
    const [tot, prec, va] = [fmt(c?.m), fmt(c?.m1), variation(c)]
    return (
      <tr className={classeLigne} key={r}>
        <th scope="row" {...(glissable ? entete(r) : {})}>
          {glissable && modifiable && <span className="poignee" aria-hidden="true">⠿</span>}
          {contenu}
        </th>
        {d.mois.map((m) => {
          const k = `${m.annee}-${m.mois}`
          if (!m.present || sansObjet(r, m)) return <td className="vide" key={k}>-</td>
          const v = pers ? String(m.staff?.[r] ?? 0) : (m.montants?.[r] ?? '0')
          if (Number(v) === 0) return <td className="zero" key={k}>0</td>
          return <td key={k}>{pers ? v : fcfa(v)}</td>
        })}
        <td className="tot">{tot}</td>
        <td className="cmp">{prec}</td>
        <td className={`var ${va.classe}`}>{va.txt}</td>
      </tr>
    )
  }

  // Charges de personnel : totaux, part du brut et hors total servis par le serveur (rubriques comptées seulement).
  const tc = s?.total.m ?? null
  const brut = s?.rubriques[BRUT_REEL]?.montant
  const brutPart = pcServeur(s?.brut_part ?? undefined)
  const hors = s?.hors ?? null
  const nb = d.nb_salaries ?? 0
  const qui = seul ? '1 salarié' : `${nb} salarié${nb > 1 ? 's' : ''}`

  // Activité : n'apparaît que si au moins un mois porte une valeur ; CA et marge individuels seulement avec le droit marge.
  const activites = d.mois.filter((m) => m.present && m.activite)
  const aActivite = activites.some((m) => Object.values(m.activite ?? {}).some((v) => v != null))
  const avecCaInd = activites.some((m) => m.activite && 'ca_individuel' in m.activite)
  const colsActivite: { cle: ColActivite; titre: string }[] = !aActivite ? [] : [
    { cle: 'ventes', titre: 'Nombre de ventes' },
    { cle: 'clients', titre: 'Nombre de clients' },
    { cle: 'productivite', titre: 'Indice de productivité' },
    ...(avecCaInd
      ? [{ cle: 'ca_individuel' as const, titre: 'CA individuel' }, { cle: 'marge_individuelle' as const, titre: 'Marge individuelle' }]
      : []),
  ]
  const at = d.activite_total
  const atPrec = d.activite_total_cmp
  const vaAct = (cle: ColActivite) => variation(s?.activite[cle], true)

  const carte = (titre: string, val: ReactNode, unite: string, sous: ReactNode, va?: { txt: string; classe: string }, horsTot = false) => (
    <div className={`indiv-carte${horsTot ? ' hors-total' : ''}`}>
      <h3>{titre}{va && <span className={`var ${va.classe}`}>{va.txt}</span>}</h3>
      <div className="val">{val}<small>{unite}</small></div>
      <div className="sous">{sous}</div>
    </div>
  )
  const ident = d.identite

  return (
    <section className={classe} aria-busy={maj || undefined}>
      {tete}
      <div className="indiv-corps" role="region" aria-label="Reporting individuel">
        {lib && <p className="periode-titre">Chiffres de <strong>{lib.cour}</strong>, évolution par rapport à <strong>{lib.prec}</strong></p>}
        {seul && (
          <div className="indiv-ident">
            <span className="nom">{d.nom}</span>
            <dl>
              <div><dt>Matricule</dt><dd>{matriculeAffiche(d.matricule) || '-'}</dd></div>
              <div><dt>Poste</dt><dd>{ident?.poste || '-'}</dd></div>
              <div><dt>Site</dt><dd>{ident?.site || '-'}</dd></div>
              <div><dt>Contrat</dt><dd>{ident?.contrat || '-'}</dd></div>
              <div><dt>Ancienneté</dt><dd>{anciennete(ident?.anciennete_mois)}</dd></div>
            </dl>
          </div>
        )}
        <div className="indiv-cartes">
          {carte('Charges de personnel', tc == null ? '-' : abr(Number(tc)), 'FCFA', qui, variation(s?.total))}
          {carte('Brut réel', brut?.m == null ? '-' : abr(Number(brut.m)), 'FCFA',
            brutPart == null ? (exclues.has(BRUT_REEL) ? 'hors total' : '-') : `${Math.round(brutPart)}${NB}% des charges`, variation(brut))}
          {carte('Hors total', hors == null ? '-' : abr(Number(hors)), 'FCFA',
            hors == null ? 'aucune rubrique hors total' : 'pour information, non compté', undefined, true)}
          {carte('Ventes', at?.ventes == null ? '-' : texteActivite('ventes', at.ventes), 'ventes',
            at?.productivite == null ? (at?.ventes == null ? 'aucune vente sur la période' : 'sur la période')
              : `indice de productivité moyen ${texteActivite('productivite', at.productivite)}`,
            at?.ventes == null ? undefined : vaAct('ventes'))}
        </div>

        <section className="indiv-bloc" aria-label="Charges de personnel">
          <div className="bloc-tete">
            <h2>Charges de personnel <span className="resume">· {tc == null ? '-' : abr(Number(tc))} FCFA · {qui}</span></h2>
            {!seul && (
              <div className="indiv-seg" role="group" aria-label="Valeurs affichées">
                <button type="button" aria-pressed={mode === 'montants'} onClick={() => setMode('montants')}>Montants</button>
                <button type="button" aria-pressed={mode === 'personnes'} onClick={() => setMode('personnes')}>Personnes concernées</button>
              </div>
            )}
          </div>
          <Tableau d={d} titre="Rubrique" totalTitre={pers ? 'Moyenne' : 'Total'} cmpTitre={cmpTitre} cmpAide={cmpAide}
            pied={pers ? (
              <tr>
                <th scope="row">EFFECTIF PAYÉ</th>
                {d.mois.map((m) => <td key={`${m.annee}-${m.mois}`}>{m.present ? (m.effectif ?? 0) : '-'}</td>)}
                <td className="tot">{effectif(s?.effectif.m)}</td>
                <td className="cmp">{effectif(s?.effectif.m1)}</td>
                {(() => { const va = variation(s?.effectif); return <td className={`var ${va.classe}`}>{va.txt}</td> })()}
              </tr>
            ) : (
              <tr>
                <th scope="row">TOTAL</th>
                {d.mois.map((m) => <td key={`${m.annee}-${m.mois}`}>{m.present ? fcfa(m.total ?? '0') : '-'}</td>)}
                <td className="tot">{montant(tc)}</td>
                <td className="cmp">{montant(s?.total.m1)}</td>
                {(() => { const va = variation(s?.total); return <td className={`var ${va.classe}`}>{va.txt}</td> })()}
              </tr>
            )}>
            {comptees.map((r) =>
              r === BRUT_REEL && compo.length ? (
                <Fragment key={r}>
                  {ligne(r, ouvert ? 'brut ouverte' : 'brut', (
                    <button type="button" className="depli" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)} title="Voir ce que contient le brut réel">
                      <span className="chev" aria-hidden="true">▶</span>{r}
                    </button>
                  ))}
                  {ouvert && compo.map((c, i) => ligne(c, i === compo.length - 1 ? 'compo dernier' : 'compo', c, false))}
                </Fragment>
              ) : (
                ligne(r, '', r)
              ),
            )}
          </Tableau>
        </section>

        {horsTotal.length > 0 && (
          <section className="indiv-bloc hors" aria-label="Hors total">
            <div className="bloc-tete">
              <button type="button" className="plier" aria-expanded={horsOuvert} onClick={() => setHorsOuvert((o) => !o)}>
                <span className="chev" aria-hidden="true">▶</span><h2>Hors total · pour information</h2>
              </button>
              <span className="resume">{hors == null ? '-' : fcfa(hors)} FCFA, non compté dans le total</span>
            </div>
            {horsOuvert && (
              <Tableau d={d} titre="Rubrique" totalTitre={pers ? 'Moyenne' : 'Total'} cmpTitre={cmpTitre} cmpAide={cmpAide}>
                {horsTotal.map((r) => ligne(r, '', r))}
              </Tableau>
            )}
          </section>
        )}

        {colsActivite.length > 0 && (
          <section className="indiv-bloc" aria-label="Activité">
            <div className="bloc-tete">
              <h2>Activité {seul ? 'du salarié' : 'du périmètre'}</h2>
              <span className="resume">ventes, clients, productivité</span>
            </div>
            <Tableau d={d} titre="Activité" totalTitre="Total" cmpTitre={cmpTitre} cmpAide={cmpAide}>
              {colsActivite.map(({ cle, titre }) => {
                const va = vaAct(cle)
                return (
                  <tr key={cle}>
                    <th scope="row">{titre}</th>
                    {d.mois.map((m) => <td key={`${m.annee}-${m.mois}`} className={m.present ? undefined : 'vide'}>{m.present ? texteActivite(cle, m.activite?.[cle]) : '-'}</td>)}
                    <td className="tot">{texteActivite(cle, at?.[cle])}</td>
                    <td className="cmp">{texteActivite(cle, atPrec?.[cle])}</td>
                    <td className={`var ${va.classe}`}>{va.txt}</td>
                  </tr>
                )
              })}
            </Tableau>
          </section>
        )}

        <p className="note">
          Montants en FCFA ; couleur seulement pour les écarts forts (≥ {SEUIL_VAR} %). Le TOTAL additionne les rubriques du tableau
          Charges de personnel ; le détail du brut réel (▸) n’est pas recompté. Les rubriques hors total se règlent sur la page Données ;
          l’ordre des lignes se change en les glissant (⠿), pour tous les tableaux.
        </p>
      </div>
    </section>
  )
}
