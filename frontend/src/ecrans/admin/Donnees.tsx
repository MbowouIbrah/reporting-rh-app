import { useLayoutEffect, useRef, useState } from 'react'
import { useStructure, useTableau, type FiltresTableau, type LigneTableau } from '../../api/donnees'
import type { FiltresPage } from '../../api/rapports'
import { useDernierePeriode } from '../../api/saisie'
import { usePeut } from '../../auth/AuthContext'
import { useFenetre } from '../../hooks/useFenetre'
import { valeurs } from '../../hooks/useFiltres'
import type { Patch } from '../../lib/filtresPartages'
import { matriculeAffiche, MOIS, valeurBrute } from '../../lib/format'
import { anneeDe, indice, lireTexte, moisDe, plage, versTexte, type Sel } from '../../lib/periode'
import FiltresV2, { type Filtres } from '../../v2/filtres/FiltresV2'
import LienDoux from '../../v2/LienDoux'
import Progressif from '../../v2/Progressif'
import ZoneDefilante from '../../v2/ZoneDefilante'
import { useChargement } from '../../v2/useChargement'
import { EnteteAdmin } from './liste'
import './admin.css'

/* Données (maquette E.donnees l.2460) : la feuille des chiffres, une ligne par employé et par mois, dans le périmètre
   du demandeur (filtré par le serveur). Quatre colonnes figées (Année à Nom, figerFeuille() l.3063), rubriques dans
   l'ordre du serveur, colonnes exclues du total hachurées. Montants tels que saisis (valeurBrute : aucune décimale perdue).
   L'API filtre sur une année, un mois, un site, un service, un employé : une période sur plusieurs mois ou plusieurs
   sites cochés se complètent ici, sur les lignes reçues. */

const FIXES = ['Année', 'Mois', 'Matricule', 'Nom', 'Poste', 'Contrat', 'Activité', 'Site', 'Service']
const FIGEES = 4
const FILTRES_AFFICHES = { cle: 'filtres.donnees', defaut: ['service', 'site'] }

type Fil = { site: string; service: string; matricule: string }
const SANS_FILTRE: Fil = { site: '', service: '', matricule: '' }

const texte = (l: LigneTableau) => [
  l.annee, MOIS[l.mois - 1], matriculeAffiche(l.matricule), l.nom, l.poste ?? '', l.type_contrat, l.activite, l.site, l.service,
]
const fg = (j: number) => (j < FIGEES ? `fg fg${j + 1}` : undefined)

/** Hauteur des lignes non rendues avant la fenêtre : tbody à part, l'alternance des lignes rendues reste juste. */
function Espace({ hauteur, colonnes }: { hauteur: number; colonnes: number }) {
  return (
    <tbody aria-hidden="true">
      <tr className="espace"><td colSpan={colonnes} style={{ height: hauteur }} /></tr>
    </tbody>
  )
}

/** Page Données (maquette E.donnees l.2460). */
export default function Donnees() {
  const lecture = !usePeut('saisie:write')
  const s = useStructure()
  const dp = useDernierePeriode()
  const [per, setPer] = useState<Sel | null>(null)
  const [fil, setFil] = useState<Fil>(SANS_FILTRE)

  // ---- période : par défaut l'année de la dernière période, de janvier à ce mois (« 2026, tous les mois ») ----
  const max = dp.data ? indice(dp.data.annee, dp.data.mois) : null
  const annees = s.data?.filtres.annees ?? []
  const min = max === null ? null : indice(annees.length ? Math.min(...annees) : anneeDe(max), 1)
  const sel = per ?? (max === null ? null : plage(indice(anneeDe(max), 1), max))

  // ---- requête : ce que l'API sait filtrer ; le reste est filtré sur les lignes reçues ----
  const sites = valeurs(fil.site)
  const services = valeurs(fil.service)
  const req: FiltresTableau = {}
  if (sel && anneeDe(sel.d) === anneeDe(sel.f)) {
    req.annee = String(anneeDe(sel.f))
    if (sel.d === sel.f) req.mois = String(moisDe(sel.f))
  }
  if (sites.length === 1) req.site = sites[0]
  if (services.length === 1) req.service = services[0]
  if (fil.matricule) req.matricule = fil.matricule
  const q = useTableau(req)
  const d = q.data
  const attente = dp.isLoading || q.isLoading || q.isPlaceholderData
  const chargement = useChargement(attente, !!d)

  const lignes = (d?.lignes ?? []).filter((l) => {
    const i = indice(l.annee, l.mois)
    return (!sel || (i >= sel.d && i <= sel.f))
      && (!sites.length || sites.includes(l.site))
      && (!services.length || services.includes(l.service))
  })
  const st = d ?? s.data
  const rubriques = st?.colonnes ?? []
  const exclues = new Set(st?.exclues)
  const nbColonnes = FIXES.length + rubriques.length + 2

  // ---- filtres : FiltresV2 alimenté par l'état de la page (filtres propres, non partagés avec les rapports) ----
  const appliquer = (patch: Patch) => {
    const v = (k: keyof Patch) => (patch[k] === undefined ? '' : String(patch[k]))
    if ('periode' in patch) setPer(patch.periode && max !== null ? lireTexte(String(patch.periode), max) : null)
    const n: Partial<Fil> = {}
    if ('site' in patch) n.site = v('site')
    if ('service' in patch) n.service = v('service')
    if ('matricule' in patch) n.matricule = v('matricule')
    setFil((f) => ({ ...f, ...n }))
  }
  const choisis = { site: fil.site || undefined, service: fil.service || undefined, matricule: fil.matricule || undefined }
  const filtres: Filtres = {
    filtres: sel ? ({ annee: anneeDe(sel.f), mois: moisDe(sel.f), ...choisis } as FiltresPage) : null,
    set: appliquer,
    partage: { periode: per ? versTexte(per) : undefined, ...choisis },
    periode: sel && min !== null && max !== null ? { sel, cmp: sel, min, max } : null,
    cmpDim: undefined,
    periodes: [],
    typesSite: [], sites: st?.filtres.sites ?? [], departements: undefined, services: st?.filtres.services ?? [],
    activites: [], postes: [], typesContrat: [],
  }

  // ---- feuille : rendu fenêtré (des milliers de lignes × une trentaine de colonnes) ----
  const { ref, debut, fin, avant, apres } = useFenetre(lignes.length)
  const table = useRef<HTMLTableElement>(null)
  // Chaque colonne figée se cale sur la largeur réelle de celles qui la précèdent (maquette figerFeuille() l.3063).
  useLayoutEffect(() => {
    const t = table.current
    if (!t) return
    const figer = () => {
      let g = 0
      t.querySelectorAll<HTMLElement>('thead th.fg').forEach((c, i) => {
        const fixe = getComputedStyle(c).position === 'sticky' && !(t.closest('.mobile') && i < 3)
        t.style.setProperty(`--g${i + 1}`, `${fixe ? g : 0}px`)
        if (fixe) g += c.getBoundingClientRect().width
      })
    }
    figer()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(figer)
    t.querySelectorAll('thead th.fg').forEach((c) => ro?.observe(c))
    return () => ro?.disconnect()
  })

  const pose = !!(fil.site || fil.service || fil.matricule || per)
  const nb = `${lignes.length} ligne${lignes.length > 1 ? 's' : ''}`

  return (
    <>
      <EnteteAdmin
        titre="Données" lecture={lecture}
        sous="Importer, saisir et corriger les chiffres de chaque mois."
        action={<LienDoux sens="vt-aller" to="/admin/saisie" className="btn principal compact">Renseigner des données</LienDoux>}
        bas={st && <FiltresV2 f={filtres} salaries={st.filtres.salaries} sansComparaison affiches={FILTRES_AFFICHES} pret={!chargement.attente} />}
      />
      <main className="page">
        <Progressif
          chargement={chargement} erreur={q.isError || dp.isError}
          onReessayer={() => { void q.refetch(); void dp.refetch() }}
          vide={!!d && !lignes.length && (pose ? {
            titre: 'Aucune donnée pour ces filtres.',
            texte: 'Élargissez la période ou retirez un filtre.',
            actions: <button type="button" className="btn compact" onClick={() => { setPer(null); setFil(SANS_FILTRE) }}>Réinitialiser les filtres</button>,
          } : {
            titre: 'Aucune donnée.',
            texte: 'Les chiffres arrivent avec le fichier de paie de chaque mois.',
            actions: !lecture && <LienDoux sens="vt-aller" to="/admin/saisie" className="btn principal compact">Renseigner des données</LienDoux>,
          })}
        >
          <div className="info-feuille">
            <b>{nb}</b>
            {exclues.size > 0 && <span className="legende-hach"><i aria-hidden="true" />Colonnes hachurées : exclues du total</span>}
            <span>Montants en FCFA.</span>
          </div>
          <ZoneDefilante nom="Données">
          <div className="defile feuille" ref={ref}>
            <table ref={table} className="dense t-admin t-feuille">
              <thead>
                <tr>
                  {FIXES.map((x, j) => (
                    <th key={x} className={fg(j)} aria-sort={j === 0 ? 'ascending' : undefined}>
                      {x}{j === 0 && <> <span className="tri" aria-hidden="true">▲</span></>}
                    </th>
                  ))}
                  {rubriques.map((c) => <th key={c} className={exclues.has(c) ? 'n hach' : 'n'}>{c}</th>)}
                  <th className="n">Total charges</th>
                  <th className="n hach">Total des colonnes exclues</th>
                </tr>
              </thead>
              {avant > 0 && <Espace hauteur={avant} colonnes={nbColonnes} />}
              <tbody className="fenetre">
                {lignes.slice(debut, fin).map((l) => (
                  <tr key={`${l.annee}-${l.mois}-${l.matricule}`}>
                    {texte(l).map((x, j) => <td key={FIXES[j]} className={fg(j)} title={j === 3 ? String(x) : undefined}>{x}</td>)}
                    {rubriques.map((c) => <td key={c} className={exclues.has(c) ? 'n hach' : 'n'}>{valeurBrute(l.montants[c])}</td>)}
                    <td className="n"><b>{valeurBrute(l.total)}</b></td>
                    <td className="n hach">{valeurBrute(l.exclusions)}</td>
                  </tr>
                ))}
              </tbody>
              {apres > 0 && <Espace hauteur={apres} colonnes={nbColonnes} />}
            </table>
          </div>
          </ZoneDefilante>
        </Progressif>
      </main>
    </>
  )
}
