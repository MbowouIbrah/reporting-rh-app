import { useState, type CSSProperties, type MouseEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAnomaliesLot, useHistoriquePaie, useLignesLot, type LigneLot } from '../../api/saisie'
import { usePeut } from '../../auth/AuthContext'
import { doux } from '../../lib/doux'
import { MOIS, moisMin } from '../../lib/format'
import LienDoux from '../../v2/LienDoux'
import Progressif from '../../v2/Progressif'
import { useChargement } from '../../v2/useChargement'
import { groupeInitial, groupesDuControle, libLignes, pl, type GroupeAffiche, type PointControle } from './regroupementControle'
import { de, fichierCourant } from './importPaie'
import { EnteteAdmin } from './liste'
import './admin.css'
import './controle.css'

/* « Contrôler la paie » (étape 9a-3, maquette refonte-interface E.controle l.2724) : état de la paie en haut, bande des
   six groupes, une ligne par point (un seul ouvert), extrait des lignes du fichier. Seules les anomalies bloquent ;
   un point en aval d'un point non réglé de la même ligne ou du même salarié est grisé (étude anomalies-paie §5).
   Tranche (a) : lecture seule ; les réponses arrivent aux tranches suivantes. */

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

function Point({ lot, p, ouvert, basculer }: { lot: number; p: PointControle; ouvert: boolean; basculer: (id: string) => void }) {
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
        </div>
      )}
    </li>
  )
}

/** Valeur d'un groupe dans la bande (maquette val()). */
function ValeurGroupe({ g }: { g: GroupeAffiche }) {
  if (g.id === 'auto') return <span className="t-neutre">{pl(g.auto.length, 'correction')}</span>
  if (!g.points.length) return <span className="t-neutre">Rien à signaler</span>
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
  const [choix, setChoix] = useState<{ g: string | null; ouvert: string | null }>({ g: null, ouvert: null })
  const g = G.find((x) => x.id === choix.g) ?? groupeInitial(G)
  // À l'arrivée, le premier point du groupe est ouvert (maquette ctrlEtat) ; un point en attente ne s'ouvre pas d'office.
  const ouvert = choix.g === null && choix.ouvert === null ? (g.points.find((p) => !p.attente) ?? null)?.id ?? null : choix.ouvert
  const chargement = useChargement(hist.isFetching && !hist.data || q.isFetching && !q.data, !!q.data)

  const pts = G.flatMap((x) => x.points)
  const n = { bloq: pts.filter((p) => p.bloq).length, verif: pts.filter((p) => !p.bloq).length, total: pts.length }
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

  const compte = g.id === 'auto' || !g.points.length ? null : <small>{g.points.length} à régler sur {g.points.length}</small>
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
  ) : !g.points.length ? (
    <p className="t-neutre ctrl-vide">Rien à signaler dans ce groupe.</p>
  ) : (
    <ul className="ctrl-liste">
      {g.points.map((p) => <Point key={p.id} lot={lot!} p={p} ouvert={ouvert === p.id} basculer={basculer} />)}
    </ul>
  )

  const sansFichier = hist.data && !lot
  return (
    <>
      <EnteteAdmin titre={`Contrôler la paie : ${MOIS[mois - 1]} ${annee}`} lecture={lecture}
        parent={{ vers: retourVers, libelle: 'Renseigner des données' }}
        sous={courant && lot ? `${courant.fichier} · ${pl(courant.nb_lignes, 'salarié')} · 0 point réglé sur ${n.total}.` : ''} />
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
                    <span className="b-nom">{x.nom}</span><span className="b-val"><ValeurGroupe g={x} /></span>
                  </a>
                ))}
              </nav>
              <h2 className="section">{g.nom} {compte}</h2>
              <p className="ctrl-aide">{g.aide}</p>
              {corps}
            </>
          )}
        </Progressif>
      </main>
    </>
  )
}
