import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Fragment, memo, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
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
import { cls, decimal2, fcfa, montantEntier, matriculeAffiche, MOIS_COURTS, somme } from '../lib/format'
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

/** Composantes du brut réel (QUESTIONS_CLIENT F7) : lues en dépliant la ligne Brut réel. */
const BRUT_REEL = 'Brut réel'
const COMPO_BRUT = ['Salaire brut garanti', 'Commission', 'Bonus', 'Primes sur ventes']

type Mois = IndividuelTous['mois'][number]
type Entete = Record<string, unknown>

/**
 * R8 : mois en colonnes, rubriques en lignes. Le brut réel se déplie pour montrer ses composantes ;
 * le staff s'affiche en petit sous chaque montant. Viennent ensuite le TOTAL MENSUEL, les rubriques hors
 * total (non comptées) et l'activité du périmètre. Lignes refaites seulement quand les données ou
 * l'ordre des rubriques (`cle`) changent.
 */
const CorpsIndividuel = memo(
  function CorpsIndividuel({ d, comptees, compo, horsTotal, activite, entete }: {
    d: IndividuelTous; comptees: string[]; compo: string[]; horsTotal: string[]; activite: { cle: ColActivite; titre: string }[]; entete: (r: string) => Entete; cle: string
  }) {
    const [ouvert, setOuvert] = useState(false)
    const val = (v: Val | undefined) => v ?? '0'
    // Logement site déporté : sans objet (« - ») quand aucun site déporté ne figure dans le mois.
    const aDeporte = d.mois.some((x) => x.deporte)
    const sansObjet = (r: string, m?: Mois) => r === LOGEMENT && (m ? m.present && !m.deporte : !aDeporte)
    // Mois sans données (pas encore importé ou hors périmètre) : « - », jamais 0 ; 0 reste un vrai zéro.
    const aucun = !d.mois.some((m) => m.present)
    const totalRub = (r: string) => somme(d.mois.map((m) => m.montants?.[r] ?? null)) ?? '0'
    const nb = d.mois.length + 1

    const ligne = (r: string, classe: string, tete: ReactNode, avecEntete = true) => (
      <tr className={classe} key={r}>
        <th scope="row" className="fige-g" {...(avecEntete ? entete(r) : {})}>{tete}</th>
        {d.mois.map((m) => {
          if (!m.present || sansObjet(r, m)) return <td className="num" key={m.mois}>-</td>
          const v = val(m.montants?.[r])
          return (
            <td className={cls(v)} key={m.mois}>
              {fcfa(v)}
              <span className="staff">{m.staff?.[r] ?? 0} staff</span>
            </td>
          )
        })}
        <td className="num fige-d1">{aucun || sansObjet(r) ? '-' : fcfa(totalRub(r))}</td>
      </tr>
    )
    const section = (titre: string) => (
      <tr className="section" key={titre}>
        <th scope="row" className="fige-g">{titre}</th>
        <td colSpan={nb} />
      </tr>
    )

    return (
      <tbody>
        {comptees.map((r) =>
          r === BRUT_REEL && compo.length ? (
            <Fragment key={r}>
              {ligne(r, 'brut', (
                <button type="button" className="depli-ligne" aria-expanded={ouvert} onClick={() => setOuvert((o) => !o)} title="Voir ce que contient le brut réel">
                  <span className="chevron" aria-hidden="true">{ouvert ? '▾' : '▸'}</span> {r}
                </button>
              ))}
              {ouvert && compo.map((c, i) => ligne(c, i === compo.length - 1 ? 'compo dernier' : 'compo', c, false))}
            </Fragment>
          ) : (
            ligne(r, '', r)
          ),
        )}
        <tr className="total">
          <th scope="row" className="fige-g">TOTAL MENSUEL</th>
          {d.mois.map((m) => <td className="num" key={m.mois}>{m.present ? fcfa(m.total ?? '0') : '-'}</td>)}
          <td className="num fige-d1">{aucun ? '-' : fcfa(somme(d.mois.filter((m) => m.present).map((m) => m.total ?? '0')) ?? '0')}</td>
        </tr>
        {horsTotal.length > 0 && section('Hors total (non compté)')}
        {horsTotal.map((r) => ligne(r, 'hors', r))}
        {activite.length > 0 && section('Activité du périmètre')}
        {activite.map(({ cle, titre }) => (
          <tr className="act" key={cle}>
            <th scope="row" className="fige-g">{titre}</th>
            {d.mois.map((m) => <td className="num" key={m.mois}>{m.present ? texteActivite(cle, m.activite?.[cle]) : '-'}</td>)}
            <td className="num fige-d1">{aucun ? '-' : texteActivite(cle, d.activite_total?.[cle])}</td>
          </tr>
        ))}
      </tbody>
    )
  },
  (a, b) => a.d === b.d && a.cle === b.cle && a.entete === b.entete,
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
  // R8 : les composantes du brut réel se lisent en dépliant sa ligne ; le reste suit l'ordre global,
  // rubriques comptées puis hors total (zone réglée sur la page Données).
  const compo = ordre.includes(BRUT_REEL) ? COMPO_BRUT.filter((r) => ordre.includes(r)) : []
  const libres = ordre.filter((r) => !compo.includes(r))
  const comptees = libres.filter((r) => !exclues.has(r))
  const horsTotal = libres.filter((r) => exclues.has(r))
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
                <th scope="col" className="fige-g">Rubrique</th>
                {d.mois.map((m) => (
                  <th scope="col" className="num" key={m.mois}>{MOIS_COURTS[m.mois - 1]}</th>
                ))}
                <th scope="col" className="num fige-d1">Total</th>
              </tr>
            </thead>
            <CorpsIndividuel d={d} comptees={comptees} compo={compo} horsTotal={horsTotal} activite={colsActivite} entete={colonnes.entete} cle={cleColonnes} />
          </table>
        </Panneau>
      )}
      {d && (
        <p className="note">
          Note : le TOTAL MENSUEL additionne les rubriques au-dessus ; le détail du brut réel (▸) n’est pas recompté.
          Les rubriques hors total et l’activité du périmètre ne sont pas comptées. Sous chaque montant : le nombre de personnes concernées.
        </p>
      )}
    </section>
  )
}
