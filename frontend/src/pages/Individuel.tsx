import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Fragment, memo, useLayoutEffect, useRef, useState } from 'react'
import { useEnregistrerColonnes } from '../api/admin'
import { getIndividuelTous } from '../api/rapports'
import type { IndividuelTous, Val } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { Panneau } from '../components/BlocsRapport'
import BoutonReinitialiser from '../components/BoutonReinitialiser'
import ConfirmerColonne from '../components/ConfirmerColonne'
import Etat, { etatErreur } from '../components/Etat'
import MultiChoix from '../components/MultiChoix'
import { ChoixAnnee, ChoixCalendrier, ChoixEmploye, ChoixPoste, ChoixTypeSite, TitreFiltres } from '../components/FiltresPeriode'
import { useAttente } from '../hooks/useAttente'
import { useFiltres } from '../hooks/useFiltres'
import { useOrdreColonnes } from '../hooks/useOrdreColonnes'
import { useSalaries } from '../hooks/useSalaries'
import { cls, decimal2, fcfa, montantEntier, matriculeAffiche, MOIS, somme } from '../lib/format'
import { type Calendrier, ordreMois } from '../lib/exercice'
import { entetesDeuxLignes, plafonnerTout } from '../lib/plafond'
import { TitreRapport } from '../components/ExportPdf'

/** Colonnes du reporting individuel, dans l'ordre demandé (servies aussi par l'API). */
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

type ColActivite = 'ventes' | 'clients' | 'productivite' | 'ca_individuel' | 'marge_individuelle'
/** Montants (CA, marge) : partie entière, sans arrondi ; nombres de ventes ou de clients et indice : deux décimales au plus. */
const texteActivite = (cle: ColActivite, v: string | null | undefined) => (cle === 'ca_individuel' || cle === 'marge_individuelle' ? montantEntier(v) : decimal2(v))

const MODELE_VIDE: IndividuelTous = {
  annee: 0, matricule: null, nom: null, rubriques: COLONNES,
  exclues: ['Salaire brut garanti', 'Commission', 'Primes de productivité', 'Primes sur ventes', 'Primes sur résultats'],
  mois: [],
}
const modeleVide = (cal?: Calendrier): IndividuelTous => ({ ...MODELE_VIDE, mois: ordreMois(cal).map((m) => ({ mois: m, present: false })) })

/** Clic ou Entrée sur l'en-tête de ligne : ouvre ou ferme le détail hors total. */
function EnteteDepliable({ nom, ouvert, actif, onBascule }: { nom: string; ouvert: boolean; actif: boolean; onBascule: () => void }) {
  if (!actif) return <>{nom}</>
  return (
    <button type="button" className="depli-ligne" aria-expanded={ouvert} onClick={onBascule} title="Voir les rubriques hors total">
      <span className="chevron" aria-hidden="true">{ouvert ? '▾' : '▸'}</span> {nom}
    </button>
  )
}

/**
 * Lignes du tableau : refaites seulement quand les données, les colonnes ou les lignes dépliées changent,
 * jamais au simple rendu de la page (glisser d'un en-tête, attente, filtres). `cle` résume l'ordre et la
 * zone des colonnes. Les rubriques hors total (déjà dans le brut réel) n'ont plus de colonne : elles se
 * lisent dans un détail dépliable sous le mois ou sous le total.
 */
const CorpsIndividuel = memo(
  function CorpsIndividuel({ d, rubriques, horsTotal, activite }: { d: IndividuelTous; rubriques: string[]; horsTotal: string[]; activite: ColActivite[]; cle: string }) {
    const [ouverts, setOuverts] = useState<ReadonlySet<string>>(new Set())
    const basculer = (k: string) =>
      setOuverts((o) => {
        const n = new Set(o)
        if (n.has(k)) n.delete(k)
        else n.add(k)
        return n
      })
    const depliable = horsTotal.length > 0
    const largeur = rubriques.length + activite.length
    const detail = (k: string, montant: (r: string) => string, staff: (r: string) => number) =>
      ouverts.has(k) && (
        <tr className="detail-hors-total">
          <th scope="row" className="fige-g">Hors total</th>
          <td colSpan={largeur}>
            <ul className="hors-total">
              {horsTotal.map((r) => (
                <li key={r}>
                  <span className="lib">{r}</span> <span className="num">{fcfa(montant(r))}</span>{' '}
                  <span className="staff">{staff(r)} staff</span>
                </li>
              ))}
            </ul>
          </td>
          <td className="fige-d1" />
        </tr>
      )
    const val = (v: Val | undefined) => v ?? '0'
    const totalMois = (m: IndividuelTous['mois'][number]) => m.total ?? '0'
    // Logement site déporté : sans objet (« - ») quand aucun site déporté ne figure dans le mois.
    const aDeporte = d.mois.some((x) => x.deporte)
    const sansObjet = (r: string, m?: IndividuelTous['mois'][number]) => r === LOGEMENT && (m ? m.present && !m.deporte : !aDeporte)
    // Mois sans données (pas encore importé ou hors périmètre) : « - », jamais 0 ; 0 reste un vrai zéro.
    const aucun = !d.mois.some((m) => m.present)
    const totalRub = (r: string) => somme(d.mois.map((m) => m.montants?.[r] ?? null)) ?? '0'
    const totalStaff = (r: string) => d.mois.reduce((n, m) => n + (m.staff?.[r] ?? 0), 0)
    return (
      <>
      <tbody>
        {d.mois.map((m) => (
          <Fragment key={m.mois}>
            <tr className="groupe">
              <th scope="row" className="fige-g">
                <EnteteDepliable nom={MOIS[m.mois - 1]} ouvert={ouverts.has(String(m.mois))} actif={depliable && m.present} onBascule={() => basculer(String(m.mois))} />
              </th>
              {rubriques.map((r) => (
                <td className={!m.present || sansObjet(r, m) ? 'num' : cls(val(m.montants?.[r]))} key={r}>
                  {!m.present || sansObjet(r, m) ? '-' : fcfa(val(m.montants?.[r]))}
                </td>
              ))}
              {activite.map((c, i) => (
                <td key={c} className={i ? 'num activite' : 'num activite debut'}>{m.present ? texteActivite(c, m.activite?.[c]) : '-'}</td>
              ))}
              <td className="num fige-d1">{m.present ? fcfa(totalMois(m)) : '-'}</td>
            </tr>
            {m.present && detail(String(m.mois), (r) => val(m.montants?.[r]), (r) => m.staff?.[r] ?? 0)}
            <tr className="sous">
              <th scope="row" className="fige-g">Staff</th>
              {rubriques.map((r) => (
                <td className="num" key={r}>
                  {!m.present || sansObjet(r, m) ? '-' : (m.staff?.[r] ?? 0)}
                </td>
              ))}
              {activite.map((c, i) => <td key={c} className={i ? 'activite' : 'activite debut'} />)}
              <td className="fige-d1" />
            </tr>
          </Fragment>
        ))}
      </tbody>
      <tbody className="pied-fige">
        <tr className="total">
          <th scope="row" className="fige-g">
            <EnteteDepliable nom="Total MS" ouvert={ouverts.has('total')} actif={depliable && !aucun} onBascule={() => basculer('total')} />
          </th>
          {rubriques.map((r) => (
            <td className="num" key={r}>
              {aucun || sansObjet(r) ? '-' : fcfa(totalRub(r))}
            </td>
          ))}
          {activite.map((c, i) => (
            <td key={c} className={i ? 'num activite' : 'num activite debut'}>{aucun ? '-' : texteActivite(c, d.activite_total?.[c])}</td>
          ))}
          <td className="num fige-d1">{aucun ? '-' : fcfa(somme(d.mois.filter((m) => m.present).map(totalMois)) ?? '0')}</td>
        </tr>
        {!aucun && detail('total', totalRub, totalStaff)}
        <tr className="total staff">
          <th scope="row" className="fige-g">Total Staff</th>
          {rubriques.map((r) => (
            <td className="num" key={r}>
              {aucun || sansObjet(r) ? '-' : totalStaff(r)}
            </td>
          ))}
          {activite.map((c, i) => <td key={c} className={i ? 'activite' : 'activite debut'} />)}
          <td className="fige-d1" />
        </tr>
      </tbody>
      </>
    )
  },
  (a, b) => a.d === b.d && a.cle === b.cle,
)

/** Reporting individuel, calqué sur l'onglet REPORTING_RH_INDIVIDUEL : tous les employés par défaut. */
export default function Individuel() {
  const f = useFiltres({ avecMois: false, avecCalendrier: true })
  const matricule = f.filtres?.matricule ?? ''
  const setMatricule = (m: string) => f.set({ matricule: m })
  const annee = f.filtres?.annee
  const service = f.filtres?.service
  const site = f.filtres?.site
  const typeSite = f.filtres?.type_site
  const poste = f.filtres?.poste
  const calendrier = f.filtres?.calendrier
  const salaries = useSalaries(annee, calendrier)
  const q = useQuery({
    queryKey: ['individuel-tous', annee, matricule, service, site, typeSite, poste, calendrier],
    queryFn: () => getIndividuelTous({ annee: annee!, matricule, service, site, type_site: typeSite, poste, calendrier }),
    enabled: annee !== undefined,
    placeholderData: keepPreviousData,
  })
  // Premier chargement : le vrai tableau (colonnes et mois sont statiques) avec des valeurs vides,
  // que le squelette commun masque ; seules les valeurs chargent.
  const [maj, relais] = useAttente(q.isPlaceholderData || q.isLoading)
  const d = q.data ?? (q.isLoading ? modeleVide(calendrier) : undefined)
  // Comme DONNEES : colonnes exclues du total (hachurées) d'abord, juste après le mois, puis les
  // colonnes comptées dans le TOTAL MENSUEL (servi par le serveur, sans les hachurées).
  // Ordre global (serveur, commun avec DONNEES), modifiable en glissant les en-têtes par qui a le droit ;
  // chaque colonne affichée est enregistrée par ses rubriques sources.
  const { can } = useAuth()
  const ecrire = useEnregistrerColonnes()
  const colonnes = useOrdreColonnes(d?.rubriques ?? COLONNES, new Set(d?.exclues), {
    modifiable: can('referentiel:write') && !maj,
    enregistrer: (l) =>
      ecrire.mutateAsync(l.flatMap((x) => (d?.sources?.[x.colonne] ?? [x.colonne]).map((r) => ({ rubrique: r, exclu: x.exclu })))),
  })
  const { ordre, exclues } = colonnes
  // R8 : seules les colonnes comptées dans le TOTAL MENSUEL s'affichent ; les rubriques hors total
  // (déjà dans le brut réel) passent dans le détail dépliable. Leur zone se règle sur la page Données.
  const rubriques = ordre.filter((r) => !exclues.has(r))
  const horsTotal = ordre.filter((r) => exclues.has(r))
  const cleColonnes = [...ordre, '|', ...exclues].join('\u0000')

  // Activité du périmètre : n'apparaît que si au moins un mois porte une valeur ; CA et marge individuels
  // seulement avec le droit marge (clés absentes sinon).
  const activites = (d?.mois ?? []).filter((m) => m.present && m.activite)
  const aActivite = activites.some((m) => Object.values(m.activite ?? {}).some((v) => v != null))
  const avecCaInd = activites.some((m) => m.activite && 'ca_individuel' in m.activite)
  // Total de l'année calculé par le serveur (productivité = moyenne des mois renseignés).
  const colsActivite: { cle: ColActivite; titre: string }[] = !aActivite ? [] : [
    { cle: 'ventes', titre: 'Nombre de ventes' },
    { cle: 'clients', titre: 'Nombre de clients' },
    { cle: 'productivite', titre: 'Indice de productivité' },
    ...(avecCaInd
      ? [
          { cle: 'ca_individuel' as const, titre: 'CA individuel' },
          { cle: 'marge_individuelle' as const, titre: 'Marge individuelle' },
        ]
      : []),
  ]

  // Le tableau s'étire sur la hauteur restante, sans dépasser la hauteur de ligne plafonnée.
  // À refaire si les lignes ou les colonnes changent, ou à la fin de l'attente, pas à chaque rendu.
  const zone = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const poser = () => {
      zone.current?.querySelectorAll<HTMLElement>('table.individuel').forEach(entetesDeuxLignes)
      if (zone.current) plafonnerTout(zone.current.querySelectorAll<HTMLElement>(':scope > .panneau'))
    }
    poser()
    window.addEventListener('resize', poser)
    return () => window.removeEventListener('resize', poser)
  }, [d, cleColonnes, maj])

  return (
    <section ref={zone} className={`page-ecran page-etroite rapport-excel individuel-excel${maj ? ' maj' : ''}${relais ? ' relais' : ''}`} aria-busy={maj || undefined}>
      <TitreRapport titre="REPORTING INDIVIDUEL" />
      {f.filtres && (
        <div className="filtres filtres-rapport" role="group" aria-label="Filtres">
          <TitreFiltres />
          <ChoixCalendrier filtres={f.filtres} onChange={f.set} />
          <ChoixAnnee filtres={f.filtres} annees={f.annees} onChange={f.set} />
          <MultiChoix libelle="Service" pluriel="services" options={f.services} valeur={service ?? ''} onChange={(v) => f.set({ service: v })} />
          {f.typesSite.length > 0 && (
            <ChoixTypeSite valeur={typeSite ?? ''} types={f.typesSite} onChange={(v) => f.set({ type_site: v })} />
          )}
          <MultiChoix libelle="Site" pluriel="sites" options={f.sites} valeur={site ?? ''} onChange={(v) => f.set({ site: v })} />
          {f.postes.length > 0 && (
            <ChoixPoste valeur={poste ?? ''} postes={f.postes} onChange={(v) => f.set({ poste: v })} />
          )}
          <ChoixEmploye salaries={f.garderSalaries(salaries) ?? []} valeur={matricule} onChange={setMatricule} />
          <div className="filtres-actions">
            <BoutonReinitialiser
              actif={(['matricule', 'site', 'service', 'type_site', 'poste', 'annee', 'calendrier', 'exercice'] as const).some((k) => f.partage[k])}
              onClick={() =>
                f.set({ matricule: undefined, site: undefined, service: undefined, type_site: undefined, poste: undefined, annee: undefined, exercice: undefined, calendrier: undefined })
              }
            />
          </div>
        </div>
      )}
      {d && (
        <p className="note note-entete">
          {d.matricule
            ? <>Employé retenu : <span className="val">{d.nom}{matriculeAffiche(d.matricule) ? ` (${matriculeAffiche(d.matricule)})` : ''}</span></>
            : q.isLoading ? <span className="val">—</span> : 'Aucun employé sélectionné : cumul de tous les employés du périmètre.'}
        </p>
      )}
      {f.erreur ? <Etat type={etatErreur(f.erreur)} onRetry={f.relancer} /> : f.vide && <Etat type="vide" />}
      {q.error &&
        (matricule && etatErreur(q.error) === '404' ? (
          <Etat type="404" titre="Matricule introuvable" aide="Cet employé n’a aucune donnée cette année dans votre périmètre." />
        ) : (
          <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />
        ))}
      <ConfirmerColonne {...colonnes} />
      {d && (
        <Panneau titre="Reporting individuel" sansTitre>
          <table className="dense individuel">
            <thead>
              <tr>
                <th scope="col" className="fige-g">Mois</th>
                {rubriques.map((r) => (
                  <th scope="col" key={r} {...colonnes.entete(r)}>
                    {r}
                  </th>
                ))}
                {colsActivite.map((c, i) => (
                  <th scope="col" key={c.cle} className={i ? 'num activite' : 'num activite debut'} title="Activité du périmètre">{c.titre}</th>
                ))}
                <th scope="col" className="num fige-d1">Total mensuel</th>
              </tr>
            </thead>
            <CorpsIndividuel d={d} rubriques={rubriques} horsTotal={horsTotal} activite={colsActivite.map((c) => c.cle)} cle={cleColonnes} />
          </table>
        </Panneau>
      )}
      {d && (
        <p className="note">
          Note : le TOTAL MENSUEL additionne les colonnes ci-dessus, hors{' '}
          <span className="legende-activite">colonnes d’activité</span> (hors total, autre nature).
          {horsTotal.length > 0 && <> Les rubriques hors total, déjà comprises dans le brut réel, se lisent en dépliant un mois ou le total (▸).</>}
        </p>
      )}
    </section>
  )
}
