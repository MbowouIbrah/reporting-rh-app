import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useEnregistrerColonnes } from '../../api/admin'
import { useStructure, useTableau, type FiltresTableau, type LigneTableau } from '../../api/donnees'
import { useAuth } from '../../auth/AuthContext'
import EnteteAdmin from '../../components/EnteteAdmin'
import BoutonReinitialiser from '../../components/BoutonReinitialiser'
import ChoixSalarie from '../../components/ChoixSalarie'
import ConfirmerColonne from '../../components/ConfirmerColonne'
import Etat, { etatErreur } from '../../components/Etat'
import { useAttente } from '../../hooks/useAttente'
import { useFenetre } from '../../hooks/useFenetre'
import { usePartage } from '../../hooks/useFiltres'
import { useOrdreColonnes } from '../../hooks/useOrdreColonnes'
import { largeurEntete, matriculeAffiche, MOIS, valeurBrute } from '../../lib/format'
import BandeauEnregistre from './saisie/Enregistre'

// Ligne 1 de la feuille DONNEES (REPORTING_RH_V5.xlsx).
// Les quatre premières colonnes (ANNÉE à Noms) restent figées au défilement horizontal.
const FIGEES = ['ANNÉE', 'MOIS', 'MATRICULE', 'Noms']
const FIXES = [...FIGEES, 'Poste', 'Type Contrat', 'Activité', 'Site', 'Service']
const EXCLUSIONS = 'Total des colonnes exclues'
const TOTAL = 'TOTAL CHARGES (FCFA)'
const CLES = ['annee', 'mois', 'service', 'site', 'matricule'] as const

const texte = (l: LigneTableau) => [
  l.annee, MOIS[l.mois - 1], matriculeAffiche(l.matricule), l.nom, l.poste ?? '', l.type_contrat, l.activite, l.site, l.service,
]
const classeFixe = (i: number) => (i < FIGEES.length ? `fige fige-${i + 1}` : undefined)

/** Premier chargement : lignes vides sous l'en-tête complet ; le squelette commun (aria-busy) les habille. */
function LignesSquelette({ lignes, classes }: { lignes: number; classes: (string | undefined)[] }) {
  return Array.from({ length: lignes }, (_, l) => (
    <tr key={l} aria-hidden="true">
      {classes.map((c, i) => <td key={i} className={c} />)}
    </tr>
  ))
}

/** Hauteur des lignes non rendues (avant la fenêtre) : tbody à part, l'alternance des lignes rendues reste juste. */
function Espace({ hauteur, colonnes }: { hauteur: number; colonnes: number }) {
  return (
    <tbody aria-hidden="true">
      <tr className="espace"><td colSpan={colonnes} style={{ height: hauteur }} /></tr>
    </tbody>
  )
}

export default function Donnees() {
  // Filtres partagés avec les pages de reporting : « Toutes » / « Tous » retire la valeur partagée.
  const { partage, set: changer } = usePartage()
  const filtres: FiltresTableau = Object.fromEntries(CLES.map((k) => [k, partage[k]]))
  const q = useTableau(filtres)
  const s = useStructure()
  const d = q.data
  // En-tête et filtres : ceux des lignes affichées, sinon la structure seule (premier chargement).
  const st = d ?? s.data
  // Filtres sans aucune ligne (souvent hérités d'une autre page) : le plus précis est retiré, jusqu'à retrouver des lignes.
  const vide = !!d && !q.isPlaceholderData && d.lignes.length === 0
  const aRetirer = vide ? (['matricule', 'site', 'service', 'mois', 'annee'] as const).find((c) => filtres[c]) : undefined
  useEffect(() => {
    if (aRetirer) changer({ [aRetirer]: undefined })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aRetirer])
  const [charge] = useAttente(q.isLoading || q.isPlaceholderData)
  // Aucune ligne à habiller (premier chargement, ou tableau précédent vide) : lignes vides en squelette.
  const [squelette] = useAttente(q.isLoading || (q.isPlaceholderData && !d?.lignes.length))
  // Des milliers de lignes × une trentaine de colonnes : seules celles proches de la zone visible sont rendues.
  const { ref, debut, fin, avant, apres } = useFenetre(squelette ? 0 : d?.lignes.length ?? 0)

  // Rubriques exclues du total d'abord (bloc hachuré), puis les comptées ; ordre global (serveur),
  // déplaçable par qui a le droit de modifier le paramétrage.
  const { can } = useAuth()
  const ecrire = useEnregistrerColonnes()
  const colonnes = useOrdreColonnes(st?.colonnes ?? [], new Set(st?.exclues), {
    modifiable: can('referentiel:write'),
    enregistrer: (l) => ecrire.mutateAsync(l.map((x) => ({ rubrique: x.colonne, exclu: x.exclu }))),
  })
  const { ordre: rubriques, exclues } = colonnes
  // Trait rouge au début de chaque suite de colonnes hachurées.
  const classeRubrique = (i: number) => {
    if (!exclues.has(rubriques[i])) return 'num'
    return `num exclu${i === 0 || !exclues.has(rubriques[i - 1]) ? ' exclu-debut' : ''}`
  }
  const classes = [
    // Colonnes fixes : texte issu des données (squelette « var ») ; les quatre premières restent figées.
    ...FIXES.map((_, i) => (i < FIGEES.length ? `${classeFixe(i)} var` : 'var')),
    ...rubriques.map((_, i) => classeRubrique(i)),
    ...(st ? ['num total', 'num exclu exclu-debut fige-dx'] : []),
  ]

  return (
    <section className="page-ecran rapport-excel donnees-excel" aria-busy={charge || undefined}>
      <EnteteAdmin page="donnees" phrase="Importer, saisir et corriger les chiffres de chaque mois." />
      <div className="filtres" role="group" aria-label="Filtres">
        <label>
          Année
          <select value={filtres.annee ?? ''} onChange={(e) => changer({ annee: e.target.value })}>
            <option value="">Toutes</option>
            {st?.filtres.annees.map((a) => <option key={a}>{a}</option>)}
          </select>
        </label>
        <label>
          Mois
          <select value={filtres.mois ?? ''} onChange={(e) => changer({ mois: e.target.value })}>
            <option value="">Tous</option>
            {(st?.filtres.mois ?? MOIS.map((_, i) => i + 1)).map((n) => (
              <option key={n} value={n}>{MOIS[n - 1]}</option>
            ))}
          </select>
        </label>
        <label>
          Service
          <select value={filtres.service ?? ''} onChange={(e) => changer({ service: e.target.value })}>
            <option value="">Tous</option>
            {st?.filtres.services.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>
          Site
          <select value={filtres.site ?? ''} onChange={(e) => changer({ site: e.target.value })}>
            <option value="">Tous</option>
            {st?.filtres.sites.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        {/* Employé et Réinitialiser forment un bloc insécable : le bouton reste sur la ligne du filtre. */}
        <div className="filtres-fin">
          {/* Pas de <label> englobant : un clic sur une option rouvrirait la liste. */}
          <div className="filtre">
            <span aria-hidden="true">Employé</span>
            <ChoixSalarie
              salaries={st?.filtres.salaries ?? []}
              valeur={filtres.matricule ?? ''}
              onChange={(m) => changer({ matricule: m })}
            />
          </div>
          <BoutonReinitialiser
            actif={CLES.some((k) => partage[k])}
            onClick={() => changer(Object.fromEntries(CLES.map((k) => [k, undefined])))}
          />
        </div>
      </div>
      <BandeauEnregistre />
      {q.isError && <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />}
      {(d || q.isLoading) && (
        <>
          <p className="bandeau">
            <span className="val">{d ? `${d.lignes.length} ligne${d.lignes.length > 1 ? 's' : ''}` : '—'}</span>
            {exclues.size > 0 && <span className="legende-exclu">Colonnes hachurées : exclues du TOTAL</span>}
            {can('saisie:write') && <Link className="bouton bouton-primaire bandeau-action" to="/admin/saisie">Renseigner des données</Link>}
          </p>
          <ConfirmerColonne {...colonnes} />
          {d && d.lignes.length === 0 && !charge ? (
            <Etat type="vide" />
          ) : (
            <div className="panneau">
              <div ref={ref} className="panneau-corps" tabIndex={0} role="region" aria-label="Lignes de la feuille DONNEES">
                <table className="dense">
                  <thead>
                    <tr>
                      {FIXES.map((c, i) => <th key={c} scope="col" className={classeFixe(i)} style={i < FIGEES.length ? undefined : { minWidth: largeurEntete(c) }}>{c}</th>)}
                      {rubriques.map((c, i) => (
                        <th key={c} scope="col" className={classeRubrique(i)} style={{ minWidth: largeurEntete(c) }} {...colonnes.entete(c)}>
                          {c}
                          {exclues.has(c) && <span className="exclu-mention"> (exclu)</span>}
                        </th>
                      ))}
                      {st && (
                        <>
                          <th scope="col" className="num total">{TOTAL}</th>
                          <th scope="col" className="num exclu exclu-debut fige-dx">{EXCLUSIONS}</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  {avant > 0 && <Espace hauteur={avant} colonnes={classes.length} />}
                  <tbody className="fenetre">
                    {squelette && <LignesSquelette lignes={10} classes={classes} />}
                    {!squelette && d?.lignes.slice(debut, fin).map((l) => (
                      <tr key={`${l.annee}-${l.mois}-${l.matricule}`}>
                        {texte(l).map((v, i) => (
                          <td key={FIXES[i]} className={classes[i]} title={i === 3 ? String(v) : undefined}>{v}</td>
                        ))}
                        {rubriques.map((c, i) => <td key={c} className={classeRubrique(i)}>{valeurBrute(l.montants[c])}</td>)}
                        <td className="num total">{valeurBrute(l.total)}</td>
                        <td className="num exclu exclu-debut fige-dx">{valeurBrute(l.exclusions)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tbody>
                    {apres > 0 && <tr className="espace" aria-hidden="true"><td colSpan={classes.length} style={{ height: apres }} /></tr>}
                    {/* Ligne de remplissage : le tableau occupe toute la hauteur du panneau, même avec peu de lignes. */}
                    <tr className="reste" aria-hidden="true">
                      {classes.map((_, i) => <td key={i} />)}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
