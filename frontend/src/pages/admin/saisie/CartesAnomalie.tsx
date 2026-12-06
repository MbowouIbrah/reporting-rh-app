import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { lireLigne, type AnomalieLot, type LigneLot } from '../../../api/saisie'
import { Bouton } from '../../../components/Kit'
import {
  ACTIVITES_POSTE, cellule, cle, decisions, ignorable, LigneFichier, TYPES_SITE,
  type Decision, type Edition, type Plan,
} from './PointsAttention'

/** Nature du problème, en tête de carte. */
const TITRES: Record<string, string> = {
  VALEUR_MANQUANTE: 'Valeur manquante', DOUBLON: 'Salarié sur plusieurs lignes', LIGNE_TOTAL: 'Ligne de total',
  SEPARATEUR_AMBIGU: 'Montant ambigu', NON_NUMERIQUE: 'Montant illisible', MONTANT_HORS_BORNES: 'Montant hors limites',
  ABSENCES_HORS_BORNES: 'Absences hors limites', ANNEE_INVALIDE: 'Année invalide', MATRICULE_ESPACE: 'Matricule avec espaces',
  TEXTE_TROP_LONG: 'Texte trop long', CORRECTION_REFUSEE: 'Correction refusée', SANS_MATRICULE: 'Matricule manquant',
  NOM_PROCHE: 'Nom différent du registre', NOM_INCOHERENT: 'Noms différents selon les lignes',
  NOM_SIMILAIRE: 'Nom proche d’un autre salarié', MATRICULE_DOUTEUX: 'Matricule non reconnu', MATRICULE_NUMERIQUE: 'Matricule à vérifier',
  MUTATION: 'Changement d’affectation', REFERENTIEL_INCONNU: 'Valeur absente de la liste', POSTE_NOUVEAU: 'Nouvel emploi',
  POSTE_SANS_ACTIVITE: 'Emploi sans activité', MONTANT_X10: 'Montant inhabituel', MONTANT_DIV10: 'Montant inhabituel',
  MONTANT_MILLIERS: 'Montant en milliers ?', MONTANT_NEGATIF: 'Montant négatif', BRUT_REEL_ECART: 'Brut Réel différent de la somme',
  LIGNE_SANS_MONTANT: 'Ligne sans montant', SANS_MONTANT: 'Cellule lue comme vide', PERIODE_ISOLEE: 'Mois différent du reste du fichier',
}
const SANS_COLONNE = ['LIGNE_TOTAL', 'DOUBLON', 'LIGNE_SANS_MONTANT', 'MATRICULE_DOUTEUX', 'NOM_SIMILAIRE', 'NOM_PROCHE', 'NOM_INCOHERENT']

/** Codes qui se décident ligne par ligne : une seule carte pour toutes les lignes d'une même colonne. */
const PAR_LIGNE = ['VALEUR_MANQUANTE', 'MUTATION', 'MONTANT_X10', 'MONTANT_DIV10', 'MONTANT_MILLIERS', 'BRUT_REEL_ECART',
  'LIGNE_SANS_MONTANT', 'SANS_MONTANT', 'PERIODE_ISOLEE', 'MONTANT_NEGATIF', 'NON_NUMERIQUE', 'MONTANT_HORS_BORNES', 'SANS_MATRICULE']

/** Libellé commun d'une solution quand il change d'une ligne à l'autre. */
const GENERIQUES: Record<string, string> = {
  reprendre: 'Reprendre la valeur du mois précédent', corriger: 'Remplacer par la valeur proposée', positif: 'Remplacer par le montant positif',
}

interface Carte { id: string; points: AnomalieLot[]; multi: boolean }

export function titreCarte(a: AnomalieLot) {
  const t = TITRES[a.code] ?? 'Point à vérifier'
  if (a.code === 'REFERENTIEL_INCONNU' && a.colonne) return `${a.colonne} « ${a.valeur ?? ''} » absent de la liste`
  if (['POSTE_NOUVEAU', 'POSTE_SANS_ACTIVITE'].includes(a.code)) return `${t} : « ${a.valeur ?? ''} »`
  return a.colonne && !SANS_COLONNE.includes(a.code) ? `${t} : ${a.colonne}` : t
}

/** Points du groupe rangés en cartes, dans l'ordre du fichier. */
export function regrouper(points: AnomalieLot[]): Carte[] {
  const cartes = new Map<string, Carte>()
  points.forEach((a, i) => {
    const multi = PAR_LIGNE.includes(a.code) && a.ligne != null
    const id = multi ? `${a.code}|${a.colonne}|${a.gravite}` : `${cle(a)}#${i}`
    const c = cartes.get(id)
    if (c) c.points.push(a)
    else cartes.set(id, { id, points: [a], multi })
  })
  return [...cartes.values()].map((c) => ({ ...c, multi: c.multi && c.points.length > 1 }))
}

/** Le plan contient une décision pour ce point (solution, cellule saisie, cellule laissée vide, ligne retirée). */
export function planifie(a: AnomalieLot, p: Plan) {
  if (p.choix[cle(a)] || p.ignores.includes(cellule(a))) return true
  if (a.ligne == null) return false
  if (a.colonne && p.modifs[a.ligne] && a.colonne in p.modifs[a.ligne]) return true
  return Object.values(p.choix).some((c) => c.decision.retirer?.includes(a.ligne!))
}

/** Décision du plan, en clair, pour la liste des anomalies traitées. */
function resume(a: AnomalieLot, p: Plan) {
  const c = p.choix[cle(a)]
  if (c) return c.decision.libelle
  if (p.ignores.includes(cellule(a))) return 'Laisser vide'
  if (a.ligne != null && a.colonne && p.modifs[a.ligne] && a.colonne in p.modifs[a.ligne]) return `Saisi : ${p.modifs[a.ligne][a.colonne] ?? 'vide'}`
  if (a.ligne != null && Object.values(p.choix).some((x) => x.decision.retirer?.includes(a.ligne!))) return 'Ligne retirée de l’import'
  return 'Réglé et enregistré'
}

/** Retire du plan tout ce qui touche ces points. */
function oublier(points: AnomalieLot[], p: Plan): Plan {
  const choix = { ...p.choix }
  const modifs = { ...p.modifs }
  for (const a of points) {
    delete choix[cle(a)]
    if (a.ligne != null && a.colonne && modifs[a.ligne]) {
      const l = { ...modifs[a.ligne] }
      delete l[a.colonne]
      if (Object.keys(l).length) modifs[a.ligne] = l
      else delete modifs[a.ligne]
    }
  }
  const cells = new Set(points.map(cellule))
  return { ...p, choix, modifs, ignores: p.ignores.filter((x) => !cells.has(x)) }
}

/** Solution proposée par la carte. */
interface Option {
  id: string
  libelle: string
  propose: boolean
  /** Solution de chaque point (absente : pas de solution de cette nature pour la ligne). */
  pour: (a: AnomalieLot) => Decision | undefined
  /** Solutions ajoutées par la carte. */
  extra?: 'saisie' | 'vide' | 'retirer'
}

const RETIRER = (a: AnomalieLot): Decision => ({ libelle: 'Retirer la ligne de l’import', sorte: 'retirer', retirer: [a.ligne!] })

function options(points: AnomalieLot[], multi: boolean, saisissable: boolean): Option[] {
  const sortes: { sorte: string; propose: boolean; libelles: Set<string> }[] = []
  const toutes = points.map((a) => decisions(a)?.choix ?? [])
  toutes.forEach((ds) => ds.forEach((d, i) => {
    const sorte = d.sorte ?? `#${i}`
    const s = sortes.find((x) => x.sorte === sorte)
    if (s) s.libelles.add(d.libelle)
    else sortes.push({ sorte, propose: Boolean(d.propose), libelles: new Set([d.libelle]) })
  }))
  sortes.sort((a, b) => Number(b.propose) - Number(a.propose))
  const liste: Option[] = sortes.map(({ sorte, propose, libelles }) => ({
    id: sorte, propose,
    libelle: libelles.size === 1 ? [...libelles][0] : GENERIQUES[sorte.split('#')[0]] ?? [...libelles][0],
    pour: (a) => decisions(a)?.choix.find((d, i) => (d.sorte ?? `#${i}`) === sorte),
  }))
  const a0 = points[0]
  const aucune = (s: string) => !sortes.some((x) => x.sorte === s)
  if (!multi && saisissable) liste.push({ id: 'saisie', libelle: 'Saisir une autre valeur :', propose: false, pour: () => undefined, extra: 'saisie' })
  if (points.every(ignorable) && aucune('vide')) liste.push({ id: 'vide', libelle: 'Laisser vide', propose: false, pour: () => undefined, extra: 'vide' })
  if (a0.gravite === 'bloquant' && points.every((a) => a.ligne != null) && aucune('retirer') && a0.code !== 'DOUBLON') {
    liste.push({ id: 'retirer', libelle: multi ? 'Retirer les lignes de l’import' : 'Retirer la ligne de l’import', propose: false, pour: RETIRER, extra: 'retirer' })
  }
  return liste
}

interface Props {
  /** Points du groupe ouvert. */
  points: AnomalieLot[]
  /** Tous les points du lot : couleur des cellules de l'extrait. */
  tous: AnomalieLot[]
  lotId: number
  edition: Edition
  /** Vérification des changements en cours : une carte appliquée reste hors de la liste en attendant. */
  enAttente: boolean
}

/** Cartes d'anomalie du groupe ouvert (étude du parcours paie §9.5, §9.6, §13). */
export default function CartesAnomalie({ points, tous, lotId, edition, enAttente }: Props) {
  const { plan, setPlan, restants } = edition
  const [dernier, setDernier] = useState<{ texte: string; points: AnomalieLot[] } | null>(null)
  const present = (a: AnomalieLot) => restants.has(cle(a)) && !(planifie(a, plan) && enAttente)
  const cartes = regrouper(points)
  const actionnable = (a: AnomalieLot) => a.gravite === 'bloquant' || decisions(a) !== null
  const ouvertes = cartes.filter((c) => c.points.some(present) && c.points.some(actionnable))
  const info = cartes.filter((c) => c.points.some(present) && !c.points.some(actionnable))
  const traitees = cartes.map((c) => ({ c, faits: c.points.filter((a) => !present(a) && (planifie(a, plan) || !restants.has(cle(a)))) }))
    .filter((x) => x.faits.length > 0)
  // Correction en bloc : solution recommandée sans complément, appliquée aux seules lignes qui l'ont.
  const enBloc = ouvertes.flatMap((c) => {
    const reste = c.points.filter(present)
    const o = options(reste, c.multi, false).find((x) => x.propose)
    if (!o || o.id === 'creer' || o.id === 'rattacher') return []
    const cibles = reste.map((a) => [a, o.pour(a)] as const).filter((x): x is readonly [AnomalieLot, Decision] => x[1] != null)
    return cibles.length ? [{ c, cibles }] : []
  })
  const appliquer = (cibles: (readonly [AnomalieLot, Decision])[], texte: string, plus?: (p: Plan) => Plan, touches?: AnomalieLot[]) => {
    setPlan((p) => {
      let suite = oublier(cibles.map(([a]) => a), p)
      const choix = { ...suite.choix }
      for (const [a, d] of cibles) {
        const index = decisions(a)?.choix.indexOf(d) ?? -1
        choix[cle(a)] = { index, decision: d, ligne: a.ligne! }
      }
      suite = { ...suite, choix }
      return plus ? plus(suite) : suite
    })
    setDernier({ texte, points: touches ?? cibles.map(([a]) => a) })
  }
  const annuler = (pts: AnomalieLot[]) => {
    setPlan((p) => oublier(pts, p))
    setDernier(null)
  }
  return (
    <>
      {enBloc.length > 1 && !edition.lectureSeule && (
        <p className="actions-groupe">
          <Bouton disabled={edition.occupe} onClick={() => appliquer(enBloc.flatMap((x) => x.cibles),
            `${enBloc.length} corrections proposées appliquées`)}>{`Appliquer les ${enBloc.length} corrections proposées`}</Bouton>
        </p>
      )}
      <p className="annonce-action" aria-live="polite">
        {dernier && (
          <>
            {`✓ ${dernier.texte}`}
            <button type="button" className="lien" onClick={() => annuler(dernier.points)}>Annuler</button>
          </>
        )}
      </p>
      <div className="liste-pb">
        {ouvertes.map((c, i) => (
          <CarteAnomalie key={c.id} carte={c} points={c.points.filter(present)} tous={tous} lotId={lotId} edition={edition}
            rang={`${i + 1} sur ${ouvertes.length}`} revenu={!enAttente && c.points.some((a) => planifie(a, plan) && restants.has(cle(a)))}
            onAppliquer={appliquer} />
        ))}
        {info.map((c) => (
          <article key={c.id} className="pb info" aria-label={titreCarte(c.points[0])}>
            <div className="pb-tete"><h4>{titreCarte(c.points[0])}<span className="niveau info">Pour information</span></h4></div>
            {c.points.filter(present).map((a) => <p key={cle(a)} className="phrase">{a.ligne != null && c.points.length > 1 ? `Ligne ${a.ligne} : ` : ''}{a.message}</p>)}
            <p className="phrase muted">Aucune action requise.</p>
          </article>
        ))}
      </div>
      {traitees.length > 0 && (
        <details className="traites">
          <summary>{`Anomalies traitées (${traitees.length})`}</summary>
          <ul>
            {traitees.map(({ c, faits }) => {
              const lignes = faits.map((a) => a.ligne).filter((n) => n != null)
              const enregistre = faits.every((a) => !planifie(a, plan))
              return (
                <li key={c.id}>
                  <span>{`${titreCarte(c.points[0])}${lignes.length ? ` — ligne${lignes.length > 1 ? 's' : ''} ${lignes.join(', ')}` : ''} : ${resume(faits[0], plan)}`}</span>
                  {!enregistre && !edition.lectureSeule && (
                    <button type="button" className="lien" disabled={edition.occupe} onClick={() => annuler(faits)}>Annuler</button>
                  )}
                </li>
              )
            })}
          </ul>
        </details>
      )}
    </>
  )
}

interface CarteProps {
  carte: Carte
  /** Points encore à traiter dans la carte. */
  points: AnomalieLot[]
  tous: AnomalieLot[]
  lotId: number
  edition: Edition
  rang: string
  /** Une solution appliquée n'a pas réglé le point. */
  revenu: boolean
  onAppliquer: (cibles: (readonly [AnomalieLot, Decision])[], texte: string, plus?: (p: Plan) => Plan, touches?: AnomalieLot[]) => void
}

function CarteAnomalie({ carte, points, tous, lotId, edition, rang, revenu, onAppliquer }: CarteProps) {
  const a0 = points[0]
  const { multi } = carte
  // Doublon : toutes les lignes en cause, pour les comparer ; sinon les lignes des points.
  const nums = a0.code === 'DOUBLON' && (a0.proposition?.lignes?.length ?? 0) > 1
    ? [...a0.proposition!.lignes!].sort((x, y) => x - y)
    : [...new Set(points.map((a) => a.ligne).filter((n): n is number => n != null))]
  const qs = useQueries({ queries: nums.map((n) => ({ queryKey: ['saisie', 'ligne', lotId, n], queryFn: () => lireLigne(lotId, n) })) })
  const donnees = qs.map((q) => q.data).filter((d): d is LigneLot => d != null)
  const brut0 = donnees.find((d) => d.ligne === a0.ligne)?.brut
  const saisissable = !multi && a0.ligne != null && a0.colonne != null && brut0 != null && a0.colonne in brut0
    && !['DOUBLON', 'LIGNE_TOTAL'].includes(a0.code)
  const opts = options(points, multi, saisissable)
  const reco = opts.find((o) => o.propose)
  const [choisi, setChoisi] = useState<string | null>(reco?.id ?? null)
  const [saisie, setSaisie] = useState('')
  const [complement, setComplement] = useState('')
  const avec = (o: Option | undefined) => (o ? points.filter((a) => o.pour(a) || o.extra === 'vide' || o.extra === 'saisie') : [])
  const [cochees, setCochees] = useState<Set<number>>(() => new Set(avec(reco).map((a) => a.ligne!)))
  const option = opts.find((o) => o.id === choisi)
  const d0 = option?.pour(a0)
  const ajout = option?.id === 'creer' ? d0?.ajout : undefined
  const rattache = option?.id === 'rattacher' ? d0?.rattacher : undefined
  const besoin = ajout?.dimension === 'site' ? 'type' : ajout?.dimension === 'poste' ? 'activite' : rattache ? 'cible' : null
  const sans = new Set(multi && reco ? points.filter((a) => !reco.pour(a)).map((a) => a.ligne!) : [])
  const cibles = multi ? points.filter((a) => cochees.has(a.ligne!)) : points
  const pret = option != null && cibles.length > 0 && (!besoin || complement !== '') && (option.extra !== 'saisie' || saisie.trim() !== '')
  const { setPlan, occupe, lectureSeule } = edition
  // Revenir à la valeur du fichier efface la modification (comme dans le détail d'un point).
  const modifier = (n: number, brut: Record<string, string | null>) => (col: string, v: string | null) => setPlan((p) => {
    const ligne = { ...p.modifs[n] }
    delete ligne[col]
    if (v !== (brut[col] ?? null)) ligne[col] = v
    const modifs = { ...p.modifs, [n]: ligne }
    if (!Object.keys(ligne).length) delete modifs[n]
    return { ...p, modifs, ignores: p.ignores.filter((x) => x !== `${n}|${col}`) }
  })
  const lignesTxt = (pts: AnomalieLot[]) => (pts.length && pts[0].ligne != null
    ? ` — ligne${pts.length > 1 ? 's' : ''} ${pts.map((a) => a.ligne).join(', ')}` : '')
  const valider = () => {
    if (!option) return
    const texte = (pts: AnomalieLot[]) => `${option.extra === 'saisie' ? `Saisi : ${saisie.trim()}` : option.libelle.replace(/ :$/, '')}${lignesTxt(pts)}`
    if (option.extra === 'saisie' || option.extra === 'vide') {
      setPlan((p) => {
        let s = p
        for (const a of cibles) {
          const c = cellule(a)
          const choix = { ...s.choix }
          delete choix[cle(a)]
          s = option.extra === 'vide'
            ? { ...s, choix, ignores: [...s.ignores.filter((x) => x !== c), c] }
            : { ...s, choix, modifs: { ...s.modifs, [a.ligne!]: { ...s.modifs[a.ligne!], [a.colonne!]: saisie.trim() } } }
        }
        return s
      })
      onAppliquer([], texte(cibles), undefined, cibles)
      return
    }
    const paires = cibles.map((a) => [a, option.pour(a)] as const).filter((x): x is readonly [AnomalieLot, Decision] => x[1] != null)
    const plus = (p: Plan): Plan => {
      if (ajout?.dimension === 'site') return { ...p, typeSite: { ...p.typeSite, [ajout.valeur]: complement } }
      if (ajout?.dimension === 'poste') return { ...p, activitePoste: { ...p.activitePoste, [ajout.valeur]: complement } }
      if (rattache) return { ...p, rattache: { ...p.rattache, [`${rattache.dimension}|${rattache.valeur}`]: complement } }
      return p
    }
    onAppliquer(paires, texte(paires.map(([a]) => a)), plus)
  }
  const id = `pb-${carte.id.replace(/[^\w-]/g, '_')}`
  const titre = titreCarte(a0)
  const bloquant = a0.gravite === 'bloquant'
  const nbReco = reco ? points.filter((a) => reco.pour(a)).length : 0
  const listeRattache = rattache ? (donnees[0]?.choix?.[rattache.colonne] ?? []).filter((v) => v !== rattache.valeur) : []
  const deja = carte.points.length - points.length
  return (
    <article className={`pb ${bloquant ? 'bloquant' : 'verifier'}`} aria-labelledby={`${id}-t`}>
      <div className="pb-tete">
        <h4 id={`${id}-t`}>{titre}<span className={`niveau ${bloquant ? 'bloquant' : 'verifier'}`}>{bloquant ? '⛔ Bloquant' : '⚠ À vérifier'}</span></h4>
        <span className="rang">{deja > 0 ? `${deja} ligne(s) déjà traitée(s) · ` : ''}{rang}</span>
      </div>
      {multi
        ? (
          <>
            <p className="phrase">{`${points.length} lignes sont concernées.`}</p>
            <ul className="indices">{points.map((a) => <li key={cle(a)}>{`Ligne ${a.ligne} : ${a.message}`}</li>)}</ul>
          </>
        )
        : <p className="phrase">{a0.message}</p>}
      {revenu && <p className="champ-erreur" role="alert">La solution choisie ne règle pas ce point : choisissez-en une autre ou saisissez la valeur.</p>}
      {nums.length > 0 && (qs.every((q) => q.isSuccess)
        ? (
          <LigneFichier fleches signalee={a0.ligne ?? nums[0]} cible={a0.colonne} restants={edition.restants} enCours={occupe}
            colonnes={nums.length > 1 ? [...new Set(donnees.flatMap((d) => Object.keys(d.montants)))] : undefined}
            coches={multi ? { cochees, sans, basculer: (n) => setCochees((s) => { const t = new Set(s); if (t.has(n)) t.delete(n); else t.add(n); return t }) } : undefined}
            rangs={donnees.map((l) => ({
              num: l.ligne, l, points: tous.filter((x) => x.ligne === l.ligne), modifs: edition.lignes[l.ligne],
              onModifie: l.brut && !lectureSeule ? modifier(l.ligne, l.brut) : undefined,
            }))} />
        )
        : <p className="muted extrait-attente">{qs.some((q) => q.isPending) ? 'Chargement de la ligne…' : 'Ligne indisponible.'}</p>)}
      {!lectureSeule && opts.length === 0 && qs.every((q) => !q.isPending) && (
        <p className="phrase muted">Aucune solution possible dans l’écran : corrigez le fichier et déposez-le à nouveau.</p>
      )}
      {!lectureSeule && opts.length > 0 && (
        <div className="solution">
          <p className={reco ? 'propo' : 'propo aucune'}>
            {reco
              ? (multi ? `Proposition pour ${nbReco} ligne${nbReco > 1 ? 's' : ''} sur ${points.length} : ${reco.libelle}.` : `Proposition : ${reco.libelle}.`)
              : 'Aucune proposition : choisissez une solution.'}
          </p>
          <fieldset className="options" disabled={occupe}>
            <legend>{multi ? 'Solution pour les lignes cochées' : 'Solution'}</legend>
            {opts.map((o) => (
              <div key={o.id}>
                <label className={o.propose && o === reco ? 'opt reco' : 'opt'}>
                  <input type="radio" name={id} value={o.id} checked={choisi === o.id}
                    onChange={() => { setChoisi(o.id); setComplement(''); if (multi) setCochees(new Set(avec(o).map((a) => a.ligne!))) }} />
                  <span>{o.id === 'rattacher' ? `Rattacher « ${a0.valeur} » à` : o.libelle}</span>
                  {o.extra === 'saisie' && (
                    <input type="text" size={16} value={saisie} aria-label="Autre valeur"
                      onFocus={() => setChoisi('saisie')} onChange={(e) => setSaisie(e.target.value)} />
                  )}
                  {o.id === 'rattacher' && (
                    <select aria-label="Valeur de la liste" value={choisi === 'rattacher' ? complement : ''}
                      onChange={(e) => { setChoisi('rattacher'); setComplement(e.target.value) }}>
                      <option value="" disabled>Choisir…</option>
                      {listeRattache.map((v) => <option key={v} value={v}>{v}</option>)}
                    </select>
                  )}
                  {o === reco && <span className="badge-reco">Recommandé</span>}
                </label>
                {o.id === 'creer' && choisi === 'creer' && (
                  <div className="complement">
                    {ajout?.dimension === 'site' && (
                      <label>Type du nouveau site <span className="oblig">obligatoire</span>
                        <select value={complement} onChange={(e) => setComplement(e.target.value)}>
                          <option value="" disabled>Choisir…</option>
                          {TYPES_SITE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </label>
                    )}
                    {ajout?.dimension === 'poste' && (
                      <label>Activité de l’emploi <span className="oblig">obligatoire</span>
                        <select value={complement} onChange={(e) => setComplement(e.target.value)}>
                          <option value="" disabled>Choisir…</option>
                          {ACTIVITES_POSTE.map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                      </label>
                    )}
                    {ajout?.dimension === 'service' && (
                      <p className="note">Le service est rattaché au département lu dans le fichier. Il sera visible par les comptes qui voient tout
                        ou ce département, pas par les comptes limités à certains services.</p>
                    )}
                    <p className="note">Créé seulement à l’enregistrement ; « Annuler » le retire.</p>
                  </div>
                )}
              </div>
            ))}
          </fieldset>
          <div className="solution-pied">
            <span className="aide-coche">{multi ? 'Les lignes traitées disparaissent ; les autres restent ici.' : ''}</span>
            <Bouton disabled={!pret || occupe} onClick={valider}>{multi ? `Appliquer aux lignes cochées (${cibles.length})` : 'Appliquer'}</Bouton>
          </div>
        </div>
      )}
    </article>
  )
}
