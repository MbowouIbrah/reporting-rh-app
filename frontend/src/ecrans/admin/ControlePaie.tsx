import { useQueryClient } from '@tanstack/react-query'
import { useState, type CSSProperties, type MouseEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useActivites, useReferentiel, type ValeurRef } from '../../api/admin'
import {
  annulerModification, appliquerDecisions, lireModifications, useAnomaliesLot, useHistoriquePaie, useLignesLot,
  type AnomalieLot, type LigneLot,
} from '../../api/saisie'
import { usePeut } from '../../auth/AuthContext'
import { doux } from '../../lib/doux'
import { moisMin } from '../../lib/format'
import LienDoux from '../../v2/LienDoux'
import Progressif from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import { groupeInitial, groupesDuControle, libLignes, ordrePoints, pl, type GroupeAffiche, type PointControle } from './regroupementControle'
import { pret, RETENU, reponsesDuPoint, type Listes, type Reponse } from './reponsesControle'
import { de, fichierCourant } from './importPaie'
import { EnteteAdmin } from './liste'
import './admin.css'
import './controle.css'

/* « Contrôler la paie » (étape 9a-3, maquette refonte-interface E.controle l.2724) : état de la paie en haut, bande des
   six groupes, une ligne par point (un seul ouvert), extrait des lignes du fichier. Seules les anomalies bloquent ;
   un point en aval d'un point non réglé de la même ligne ou du même salarié est grisé (étude anomalies-paie §5).
   Tranche (b) : réponses des groupes 3 à 5 (cartes de choix, « Appliquer », ligne réglée avec « Annuler »). */

/** Colonnes de l'extrait (maquette COLS_P) : colonne du fichier → valeur lue. */
const COLONNES: { col: string; lib: string; lu: (l: LigneLot) => string | null | undefined; n?: boolean }[] = [
  { col: 'MATRICULE', lib: 'Matricule', lu: (l) => l.matricule },
  { col: 'Noms', lib: 'Nom', lu: (l) => l.nom },
  { col: 'Poste', lib: 'Emploi', lu: (l) => l.poste },
  { col: 'Activité', lib: 'Activité', lu: (l) => l.activite },
  { col: 'Site', lib: 'Site', lu: (l) => l.site },
  { col: 'Service', lib: 'Service', lu: (l) => l.service },
  { col: 'Brut Réel', lib: 'Brut', lu: (l) => l.montants['Brut Réel'], n: true },
]
/** Lignes montrées dans l'extrait d'un point groupé. */
const EXTRAIT_MAX = 5

function Extrait({ lot, p }: { lot: number; p: PointControle }) {
  const nums = p.lignes.slice(0, EXTRAIT_MAX)
  const q = useLignesLot(lot, nums)
  if (!p.lignes.length) {
    return <p className="t-neutre ctrl-hors">{p.absent ? 'Aucune ligne dans ce fichier.' : 'Ce point concerne tout le fichier.'}</p>
  }
  const lignes = q.data ?? []
  return (
    <>
      <div className="defile">
        <table className="dense t-admin t-extrait">
          <thead><tr><th>Ligne</th>{COLONNES.map((c) => <th key={c.col} className={c.n ? 'n' : undefined}>{c.lib}</th>)}</tr></thead>
          <tbody>
            {q.isPending ? (
              <tr><td colSpan={COLONNES.length + 1} className="t-neutre">Lecture des lignes…</td></tr>
            ) : q.isError ? (
              <tr><td colSpan={COLONNES.length + 1} className="t-err">Lignes illisibles pour l’instant.</td></tr>
            ) : lignes.map((l) => (
              <tr key={l.ligne}>
                <td>{l.ligne}</td>
                {COLONNES.map((c) => {
                  // Valeur telle qu'écrite dans le fichier (une valeur refusée n'est pas lue), sinon la valeur lue.
                  const v = (l.brut ? l.brut[c.col] : undefined) ?? c.lu(l) ?? ''
                  const cause = c.col === p.colonne
                  return (
                    <td key={c.col} className={[c.n && 'n', cause && 'cause', cause && v === '' && 'vide'].filter(Boolean).join(' ') || undefined}>
                      {v === '' ? <span className="sr-only">vide</span> : v}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {p.lignes.length > EXTRAIT_MAX && <p className="t-neutre ctrl-plus">Et {pl(p.lignes.length - EXTRAIT_MAX, 'autre ligne')}.</p>}
    </>
  )
}

/** Réponse choisie pour un point : carte cochée et valeur du champ. */
interface Sel { o: string; v: string }
/** Point réglé pendant la visite : phrase du résultat, entrées du journal à annuler (null : pas d'« Annuler »). */
interface Fait { texte: string; point: PointControle; ordres: number[] | null }

/** « Que faire ? » : une carte par réponse, champ de la réponse cochée, résultat avant d'appliquer (maquette choixCtrl). */
function Reponses({ p, rs, sel, occupe, choisir, saisir, appliquer }: {
  p: PointControle; rs: Reponse[]; sel: Sel | undefined; occupe: boolean
  choisir: (r: Reponse) => void; saisir: (r: Reponse, v: string) => void; appliquer: (r: Reponse, v: string) => void
}) {
  const lib = (r: Reponse) => r.lib.replace(/\s*:\s*$/, '')
  const r = rs.find((x) => x.id === sel?.o)
  const v = sel?.v ?? ''
  const ok = pret(r, v)
  const champ = r?.champ
  return (
    <>
      <fieldset className="ctrl-choix" style={{ '--n': rs.length } as CSSProperties}>
        <legend>Que faire ?</legend>
        {rs.map((x) => (
          <label key={x.id} className={`choix${x.id === r?.id ? ' coche' : ''}`}>
            <span className="ch-tete">
              <input type="radio" name={`sol-${p.id}`} value={x.id} checked={x.id === r?.id} onChange={() => choisir(x)} />
              <span>{lib(x)}</span>
            </span>
            {x.portee && <span className={`ch-portee${x.portee === RETENU ? ' retenu' : ''}`}>{x.portee}</span>}
          </label>
        ))}
      </fieldset>
      <div className="ctrl-pied">
        {r && champ?.type === 'liste' && (
          <select className="ch-champ" data-val={`${p.id}|${r.id}`} aria-label={lib(r)} value={v} onChange={(e) => saisir(r, e.target.value)}>
            <option value="">{lib(r)}…</option>
            {champ.options.map((o) => <option key={o.valeur} value={o.valeur}>{o.lib}</option>)}
          </select>
        )}
        {r && champ?.type === 'saisie' && (
          <input className="ch-champ" inputMode="decimal" placeholder={champ.placeholder} data-val={`${p.id}|${r.id}`} aria-label={lib(r)}
            value={v} onChange={(e) => saisir(r, e.target.value)} />
        )}
        <p className={`ctrl-apercu${ok ? ' pret' : ''}`} aria-live="polite">
          {ok ? <><b>Résultat :</b> {r!.fait(v)}</> : 'Choisissez une réponse : le résultat s’affiche ici avant d’appliquer.'}
        </p>
        <button type="button" className="btn principal" data-appliquer={p.id} disabled={!ok || occupe} onClick={() => appliquer(r!, v)}>
          {occupe ? 'Application…' : 'Appliquer'}
        </button>
      </div>
    </>
  )
}

function Point({ lot, p, ouvert, basculer, reponses, erreur }: {
  lot: number; p: PointControle; ouvert: boolean; basculer: (id: string) => void
  /** Réponses du point (null : consultation seule, point en attente ou réponses à venir). */
  reponses: Parameters<typeof Reponses>[0] | null; erreur: string | undefined
}) {
  const etat = p.bloq ? 'À corriger' : 'À vérifier'
  return (
    <li className={`ctrl-pt${ouvert ? ' ouvert' : ''}${p.attente ? ' attente' : ''}`}>
      <button type="button" className="ctrl-ligne" data-pt={p.id} aria-expanded={ouvert} onClick={() => basculer(p.id)}>
        <span className={`pastille ${p.attente ? 'gris' : p.bloq ? 'err' : 'att'}`} aria-hidden="true" />
        <span className="sr-only">{p.attente ? `${etat}, en attente` : etat} : </span>
        <span className="ctrl-phrase">{p.phrase}</span>
        <span className="ctrl-lignes">{libLignes(p)}</span>
        <span className="chev" aria-hidden="true">›</span>
      </button>
      {ouvert && (
        <div className="ctrl-detail">
          <Extrait lot={lot} p={p} />
          {p.attente && <p className="ctrl-attente">{p.attente}</p>}
          {reponses && <Reponses {...reponses} />}
          {erreur && <p className="t-err ctrl-attente" role="alert">{erreur}</p>}
        </div>
      )}
    </li>
  )
}

function PointRegle({ f, lecture, occupe, annuler }: { f: Fait; lecture: boolean; occupe: boolean; annuler: () => void }) {
  return (
    <li className="ctrl-pt fait">
      <div className="ctrl-fait">
        <span className="ctrl-coche" aria-hidden="true">✓</span>
        <span>{f.texte}</span>
        {lecture ? null : f.ordres ? (
          <button type="button" className="btn lien compact" data-annuler-pt={f.point.id} disabled={occupe} onClick={annuler}>
            {occupe ? 'Annulation…' : 'Annuler'}
          </button>
        ) : <span className="t-neutre">Se défait dans Paramétrage</span>}
      </div>
    </li>
  )
}

const actifs = (vals: ValeurRef[] | undefined) => (vals ?? []).filter((v) => v.actif).map((v) => v.libelle)
const message = (e: unknown) => (e instanceof Error && e.message ? e.message : 'La réponse n’a pas pu être enregistrée.')

/** Valeur d'un groupe dans la bande (maquette val()). */
function ValeurGroupe({ g, regles }: { g: GroupeAffiche; regles: number }) {
  if (g.id === 'auto') return <span className="t-neutre">{pl(g.auto.length, 'correction')}</span>
  if (!g.points.length) return regles ? <span className="t-ok">✓ Réglé</span> : <span className="t-neutre">Rien à signaler</span>
  const b = g.points.filter((p) => p.bloq).length
  return b ? <span className="t-err">{b} à corriger</span> : <span className="t-att">{g.points.length} à vérifier</span>
}

export default function ControlePaie() {
  const [params] = useSearchParams()
  const lecture = !usePeut('import:write')
  const annee = Number(params.get('annee')) || new Date().getFullYear()
  const m = Number(params.get('mois'))
  const mois = m >= 1 && m <= 12 ? m : new Date().getMonth() + 1
  const hist = useHistoriquePaie()
  const courant = hist.data ? fichierCourant(hist.data, { annee, mois }) : undefined
  const lot = courant?.statut === 'en_attente' ? courant.lot_id : null
  const q = useAnomaliesLot(lot)
  const G = groupesDuControle(q.data ?? [])
  const qc = useQueryClient()
  const [sel, setSel] = useState<Record<string, Sel>>({})
  const [faitsTous, setFaits] = useState<Record<string, Fait>>({})
  const [occupe, setOccupe] = useState<string | null>(null)
  const [erreurs, setErreurs] = useState<Record<string, string>>({})
  const [pour, setPour] = useState(lot)
  if (pour !== lot) { setPour(lot); setFaits({}); setSel({}); setErreurs({}) }
  const sites = useReferentiel('site'), services = useReferentiel('service'), postes = useReferentiel('poste'), acts = useActivites()
  const listes: Listes = { sites: actifs(sites.data?.valeurs), services: actifs(services.data?.valeurs), postes: actifs(postes.data?.valeurs),
    activites: (acts.data?.valeurs ?? []).map((v) => v.libelle) }
  const [choix, setChoix] = useState<{ g: string | null; ouvert: string | null }>({ g: null, ouvert: null })
  const g = G.find((x) => x.id === choix.g) ?? groupeInitial(G)
  // À l'arrivée, le premier point du groupe est ouvert (maquette ctrlEtat) ; un point en attente ne s'ouvre pas d'office.
  const ouvert = choix.g === null && choix.ouvert === null ? (g.points.find((p) => !p.attente) ?? null)?.id ?? null : choix.ouvert
  const chargement = useChargement(hist.isFetching && !hist.data || q.isFetching && !q.data, !!q.data)

  const pts = G.flatMap((x) => x.points)
  // Un point réglé qui revient dans la liste du serveur (annulé ailleurs) redevient à régler.
  const faits = Object.values(faitsTous).filter((f) => !pts.some((p) => p.id === f.point.id))
  const faitsDe = (id: string) => faits.filter((f) => f.point.groupe === id)
  const n = { bloq: pts.filter((p) => p.bloq).length, verif: pts.filter((p) => !p.bloq).length, total: pts.length + faits.length, faits: faits.length }
  const retourVers = `/admin/saisie?annee=${annee}&mois=${mois}`
  const nomMois = moisMin(mois)

  const allerGroupe = (e: MouseEvent, id: string) => {
    e.preventDefault()
    const cible = G.find((x) => x.id === id)!
    doux(() => setChoix({ g: id, ouvert: cible.points.find((p) => !p.attente)?.id ?? null }))
    document.querySelector<HTMLElement>(`.bande-ctrl [data-cg="${id}"]`)?.focus({ preventScroll: true })
  }
  const basculer = (id: string) => {
    doux(() => setChoix({ g: g.id, ouvert: ouvert === id ? null : id }))
    document.querySelector<HTMLElement>(`[data-pt="${CSS.escape(id)}"]`)?.focus({ preventScroll: true })
  }

  /** Envoie la réponse, relit les points ; la ligne passe au vert et le point suivant s'ouvre (maquette agirCtrl). */
  const appliquer = async (p: PointControle, r: Reponse, v: string) => {
    if (!lot) return
    setOccupe(p.id)
    setErreurs((e) => ({ ...e, [p.id]: '' }))
    try {
      const avant = Math.max(0, ...(await lireModifications(lot)).map((x) => x.ordre))
      await appliquerDecisions(lot, r.decisions(v))
      // Entrées du journal créées par cette réponse : « Annuler » les défait de la plus récente à la plus ancienne.
      const ordres = (await lireModifications(lot)).filter((x) => x.ordre > avant && x.annulable).map((x) => x.ordre)
      await qc.invalidateQueries({ queryKey: ['saisie'] })
      const apres = groupesDuControle(qc.getQueryData<AnomalieLot[]>(['saisie', 'anomalies', lot]) ?? [])
      if (apres.some((x) => x.points.some((y) => y.id === p.id))) {
        setErreurs((e) => ({ ...e, [p.id]: 'Réponse enregistrée, mais le point reste à régler : vérifiez les lignes concernées.' }))
        return
      }
      const suivant = apres.find((x) => x.id === g.id)?.points.find((x) => !x.attente)?.id ?? null
      doux(() => {
        setFaits((f) => ({ ...f, [p.id]: { texte: r.fait(v), point: p, ordres: r.annulable ? ordres : null } }))
        setChoix({ g: g.id, ouvert: suivant })
      })
      const cible = document.querySelector<HTMLElement>(suivant ? `[data-pt="${CSS.escape(suivant)}"]` : '.ctrl-suite .cs-aller')
      cible?.focus({ preventScroll: true })
      cible?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    } catch (e) {
      setErreurs((x) => ({ ...x, [p.id]: message(e) }))
    } finally {
      setOccupe(null)
    }
  }
  const annuler = async (f: Fait) => {
    if (!lot || !f.ordres) return
    setOccupe(f.point.id)
    try {
      for (const o of [...f.ordres].sort((a, b) => b - a)) await annulerModification(lot, o)
      await qc.invalidateQueries({ queryKey: ['saisie'] })
      doux(() => {
        setFaits((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== f.point.id)))
        setChoix({ g: g.id, ouvert: f.point.id })
      })
      document.querySelector<HTMLElement>(`[data-pt="${CSS.escape(f.point.id)}"]`)?.focus({ preventScroll: true })
    } catch (e) {
      setErreurs((x) => ({ ...x, [f.point.id]: message(e) }))
    } finally {
      setOccupe(null)
    }
  }
  const choisir = (p: PointControle, r: Reponse) => {
    setSel((s) => ({ ...s, [p.id]: { o: r.id, v: s[p.id]?.o === r.id ? s[p.id].v : (r.champ?.type === 'liste' ? r.champ.defaut ?? '' : '') } }))
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-val="${CSS.escape(`${p.id}|${r.id}`)}"]`)?.focus({ preventScroll: true }))
  }
  const saisir = (p: PointControle, r: Reponse, v: string) => setSel((s) => ({ ...s, [p.id]: { o: r.id, v } }))
  const reponses = (p: PointControle) => {
    const rs = lecture || p.attente ? null : reponsesDuPoint(p, listes)
    return rs && {
      p, rs, sel: sel[p.id], occupe: occupe === p.id,
      choisir: (r: Reponse) => choisir(p, r), saisir: (r: Reponse, v: string) => saisir(p, r, v),
      appliquer: (r: Reponse, v: string) => void appliquer(p, r, v),
    }
  }

  const etat = lecture ? (
    <p className="avis info" role="status"><span>Consultation seule : {n.bloq ? `${pl(n.bloq, 'anomalie')} à corriger, ` : ''}{pl(n.verif, 'point')} à vérifier.</span></p>
  ) : n.bloq ? (
    <p className="avis" role="status">
      <span><b>Paie bloquée</b> : encore {pl(n.bloq, 'anomalie')} à corriger{n.verif ? `, et ${pl(n.verif, 'point')} à vérifier` : ''}. Rien n’est publié avant la fin du contrôle.</span>
    </p>
  ) : (
    <p className="avis info" role="status">
      <span>
        <b>Plus rien ne bloque</b> la paie {de(nomMois)}
        {n.verif ? ` : ${pl(n.verif, 'point')} à vérifier ne ${n.verif > 1 ? 'bloquent' : 'bloque'} pas la publication` : ''}. Revenez sur « Renseigner des données » pour la publier.
      </span>
      <LienDoux sens="vt-retour" to={retourVers} className="btn principal compact">Revenir pour publier</LienDoux>
    </p>
  )

  const regles = faitsDe(g.id)
  const totalG = g.points.length + regles.length
  const compte = g.id === 'auto' || !totalG ? null
    : g.points.length ? <small>{g.points.length} à régler sur {totalG}</small> : <small className="t-ok">✓ Tout est réglé</small>
  const corps = g.id === 'auto' ? (
    g.auto.length ? (
      <div className="defile">
        <table className="dense t-admin">
          <thead><tr><th>Correction</th><th>Exemple</th><th className="n">Lignes</th></tr></thead>
          <tbody>
            {g.auto.map((c) => <tr key={c.nature}><td>{c.nature}</td><td className="t-neutre">{c.exemple}</td><td className="n">{c.lignes}</td></tr>)}
          </tbody>
        </table>
      </div>
    ) : <p className="t-neutre ctrl-vide">Aucune correction automatique dans ce fichier.</p>
  ) : !totalG ? (
    <p className="t-neutre ctrl-vide">Rien à signaler dans ce groupe.</p>
  ) : (
    <ul className="ctrl-liste">
      {[...g.points, ...regles.map((f) => f.point)].sort(ordrePoints).map((p) => {
        const f = regles.find((x) => x.point.id === p.id)
        return f
          ? <PointRegle key={p.id} f={f} lecture={lecture} occupe={occupe === p.id} annuler={() => void annuler(f)} />
          : <Point key={p.id} lot={lot!} p={p} ouvert={ouvert === p.id} basculer={basculer} reponses={reponses(p)} erreur={erreurs[p.id] || undefined} />
      })}
    </ul>
  )
  // Groupe fini : « Groupe réglé » et le groupe suivant qui reste à régler, sinon la publication (maquette finP).
  const suivantG = G.slice(G.indexOf(g) + 1).concat(G.slice(0, G.indexOf(g))).find((x) => x.points.length)
  const restants = G.filter((x) => x !== g && x.points.length).length
  const bilan = (titre: string) => (
    <div className="cs-fait"><span className="cs-coche" aria-hidden="true">✓</span>
      <span><b>{titre}</b><small>{g.nom} · {pl(totalG, 'point')} traité{totalG > 1 ? 's' : ''}</small></span></div>
  )
  const fin = lecture || g.id === 'auto' || !totalG || g.points.length ? null : suivantG ? (
    <div className="ctrl-suivant ctrl-suite">
      {bilan('Groupe réglé')}
      <button type="button" className="cs-aller" data-cg={suivantG.id} onClick={(e) => allerGroupe(e, suivantG.id)}>
        <span className="cs-sur">Groupe suivant · encore {pl(restants, 'groupe')} à régler</span>
        <span className="cs-nom">{suivantG.nom}</span>
        <span className="cs-val"><ValeurGroupe g={suivantG} regles={faitsDe(suivantG.id).length} /></span>
        <span className="cs-btn">Continuer<span className="chevron" aria-hidden="true">›</span></span>
      </button>
    </div>
  ) : (
    <div className="ctrl-suivant ctrl-suite">
      {bilan('Contrôle terminé')}
      <LienDoux sens="vt-retour" to={retourVers} className="cs-aller fin">
        <span className="cs-sur">Étape suivante</span>
        <span className="cs-nom">Publier la paie {de(nomMois)}</span>
        <span className="cs-sur">Sur « Renseigner des données »</span>
        <span className="cs-btn">Y aller<span className="chevron" aria-hidden="true">›</span></span>
      </LienDoux>
    </div>
  )

  const sansFichier = hist.data && !lot
  return (
    <>
      <EnteteAdmin titre={`Contrôler la paie : ${nomMois} ${annee}`} lecture={lecture}
        parent={{ vers: retourVers, libelle: 'Renseigner des données' }}
        sous={courant && lot ? `${courant.fichier} · ${pl(courant.nb_lignes, 'salarié')} · ${n.faits} point${n.faits > 1 ? 's' : ''} réglé${n.faits > 1 ? 's' : ''} sur ${n.total}.` : ''} />
      <main className="page">
        <Progressif chargement={chargement} erreur={hist.isError || q.isError}
          onReessayer={() => void (hist.isError ? hist.refetch() : q.refetch())}>
          {sansFichier ? (
            <p className="avis info" role="status">
              <span>Aucun fichier de paie en contrôle pour {nomMois} {annee}.</span>
              <LienDoux sens="vt-retour" to={retourVers} className="btn compact">Revenir à « Renseigner des données »</LienDoux>
            </p>
          ) : (
            <>
              {etat}
              <nav className="bande bande-ctrl" aria-label="Groupes à contrôler" style={{ '--nb': G.length } as CSSProperties}>
                {G.map((x) => (
                  <a key={x.id} href="#" data-cg={x.id} aria-current={x.id === g.id ? 'page' : undefined} onClick={(e) => allerGroupe(e, x.id)}>
                    <span className="b-nom">{x.nom}</span><span className="b-val"><ValeurGroupe g={x} regles={faitsDe(x.id).length} /></span>
                  </a>
                ))}
              </nav>
              <h2 className="section">{g.nom} {compte}</h2>
              <p className="ctrl-aide">{g.aide}</p>
              {corps}
              {fin}
            </>
          )}
        </Progressif>
      </main>
    </>
  )
}
