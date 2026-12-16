import type { CSSProperties, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSynthese, type EtatCase, type EtatMois, type GroupeSynthese, type Synthese } from '../../api/admin'
import { useColonnesATraiter, useRubriques } from '../../api/parametrage'
import { usePeut } from '../../auth/AuthContext'
import { MOIS } from '../../lib/format'
import Badge, { TexteStatut, type GenreStatut } from '../../v2/Badge'
import CarteKpi from '../../v2/CarteKpi'
import Contenu from '../../v2/Contenu'
import EnteteEcran from '../../v2/EnteteEcran'
import LienDoux from '../../v2/LienDoux'
import { useChargement } from '../../v2/useChargement'
import './admin.css'

const pl = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`
const lienMois = (annee: number, mois: number) => `/admin/saisie?annee=${annee}&mois=${mois}`
const d = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties

/** Mot d'une case de la grille des mois (maquette, etatMot() ; §18.4 règle 7), texte seul. */
const CASE: Record<EtatCase, [string, GenreStatut?]> = {
  ok: ['Renseigné'], att: ['À renseigner'], ko: ['À corriger'], vide: ['En attente'], conf: ['À confirmer', 'att'], enc: ['En partie'],
}
const motCase = (e: EtatCase | undefined, paie = false): [string, GenreStatut?] =>
  paie && e === 'ok' ? ['Intégrée'] : CASE[e ?? 'vide'] ?? CASE.vide
/** État du mois (maquette, etatDuMois()). */
const ETAT: Record<EtatMois, [string, GenreStatut?]> = {
  valide: ['Validé'], incomplet: ['Incomplet'], en_cours: ['Incomplet'], a_confirmer: ['À confirmer', 'att'], a_corriger: ['À corriger'],
  aucune: ['Aucune donnée', 'neutre'],
}
const LIB_GROUPE: Record<GroupeSynthese, string> = {
  financier: 'Résultats financiers', activite: 'Résultats d’activité', objectifs: 'Objectifs',
}
const dateFr = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const nomMois = (m: number) => MOIS[m - 1]

function Cases({ annee, d: don, arrivee, depart }: { annee: number; d: NonNullable<Synthese['donnees']>; arrivee: boolean; depart: number }) {
  const naviguer = useNavigate()
  const cel = (e: EtatCase | undefined, cle: string, paie = false, venir = false) => {
    const [t, g] = venir ? ['À venir'] : motCase(e, paie)
    return <td key={cle}><TexteStatut texte={t} genre={g} /></td>
  }
  return (
    <>
      <h2 className="section">
        Données de {annee}{' '}
        <LienDoux sens="vt-aller" to="/admin/donnees" className="btn lien compact">
          Voir toutes les lignes (feuille Données) <span className="chev" aria-hidden="true">›</span>
        </LienDoux>
      </h2>
      {don.mois.length ? (
        <>
          <div className="defile">
            <table className="dense t-admin t-mois">
              <thead>
                <tr>
                  <th>Mois</th><th>Paie</th>
                  {don.colonnes.map((g) => <th key={g}>{LIB_GROUPE[g]}</th>)}
                  <th>Budgets</th><th>État</th><th>Validé le</th>
                </tr>
              </thead>
              <tbody>
                {don.mois.map((m, i) => {
                  const venir = m.mois > don.mois_ecoules
                  const [te, ge] = venir ? ['À venir', undefined] as [string, GenreStatut?] : ETAT[m.etat]
                  return (
                    <tr key={m.mois} className={arrivee ? 'cliquable arrive-bloc' : 'cliquable'} style={arrivee ? d(Math.min(depart + i * 50, 440)) : undefined}
                      onClick={(e) => { if (!(e.target as Element).closest('a')) naviguer(lienMois(annee, m.mois)) }}>
                      <td><LienDoux sens="vt-aller" to={lienMois(annee, m.mois)}>{nomMois(m.mois)}</LienDoux></td>
                      {cel(m.paie, 'paie', true, venir)}
                      {don.colonnes.map((g) => cel(m[g], g, false, venir))}
                      {cel(m.budgets, 'budgets', false, venir)}
                      <td><Badge texte={te} genre={ge} /></td>
                      <td className={m.valide_le ? undefined : 't-neutre'}>{m.valide_le ? dateFr(m.valide_le) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="note-bas">Choisir un mois ouvre ses données dans « Renseigner des données ».</p>
        </>
      ) : (
        <p className="note-bas">Aucun mois terminé en {annee}.</p>
      )}
    </>
  )
}

/** Bande Structure (maquette l.2368, §18 bis) : 5 cases cliquables, nom puis nombre ou « à traiter ». */
function Structure({ s, rubriques, aTraiter, arrivee, depart }: {
  s: NonNullable<Synthese['structure']>; rubriques?: number; aTraiter?: number; arrivee: boolean; depart: number
}) {
  const sites = (s.sites.principal ?? 0) + (s.sites.agence ?? 0) + (s.sites.deporte ?? 0)
  const att = (t: string) => <span className="t-att">{t}</span>
  const cases: [string, string, ReactNode][] = [
    ['sites', 'Sites', sites],
    ['services', 'Services', s.services],
    ['postes', 'Postes', s.postes_a_classer ? <>{s.postes} · {att(`${s.postes_a_classer} à classer`)}</> : s.postes],
    ['rubriques', 'Rubriques', rubriques ?? '—'],
    ['correspondance', 'Correspondance de la paie', aTraiter ? att(`${aTraiter} à traiter`) : aTraiter === 0 ? 'À jour' : '—'],
  ]
  return (
    <nav className="bande-structure" aria-label="Structure">
      <span className="lib">Structure</span>
      <ul className="liens-structure">
        {cases.map(([page, nom, n], i) => (
          <li key={page} className={arrivee ? 'arrive-bloc' : undefined} style={arrivee ? d(depart + i * 30) : undefined}>
            <LienDoux sens="vt-aller" to={`/admin/${page}`}>
              <b>{nom}</b><span className="n">{n}</span><span className="chev" aria-hidden="true">›</span>
            </LienDoux>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Accueil de l'Administration (maquette E.admin l.2356) : moyeu à cartes, bande Structure, tableau des mois de l'année. */
export default function Admin() {
  const q = useSynthese(undefined, true)
  const structure = usePeut('referentiel:read')
  const rub = useRubriques(structure)
  const at = useColonnesATraiter(structure)
  const chargement = useChargement(q.isFetching || rub.isFetching || at.isFetching, !!q.data)
  const s = q.data
  const annee = s?.annee ?? new Date().getFullYear()
  const arrivee = chargement.arrive

  const cartes = s ? [
    s.donnees && (() => {
      const m = s.donnees.mois.slice(0, s.donnees.mois_ecoules), valides = m.filter((x) => x.etat === 'valide').length
      const incomplets = m.filter((x) => x.etat !== 'valide' && x.etat !== 'aucune').length
      const dernier = m[m.length - 1]
      const [tp, gp] = motCase(dernier?.paie, true)
      return {
        id: 'saisie', l: 'Renseigner des données', val: `${valides} sur ${m.length}`, unite: 'mois validés',
        g: 'Mois incomplets', d: incomplets ? <span className="t-att">{incomplets}</span> : <span className="t-ok">Aucun</span>,
        pied: (s.donnees.aucune_paie || !dernier
          ? ['Première paie', <span className="t-att">À importer</span>]
          : [`Paie de ${nomMois(dernier.mois).toLowerCase()}`, <TexteStatut texte={tp} genre={gp} />]) as [string, ReactNode],
        vers: s.donnees.aucune_paie ? lienMois(annee, 1) : lienMois(annee, s.donnees.mois_urgent),
      }
    })(),
    s.employes && {
      id: 'employes', l: 'Employés', val: s.employes.actifs, unite: 'actifs',
      g: 'Sans service', d: s.employes.sans_service ? <span className="t-att">{s.employes.sans_service}</span> : <span className="t-ok">Aucun</span>,
      pied: (s.employes.mois === null
        ? ['Première paie', 'pas encore reçue']
        : [`${nomMois(s.employes.mois)} ${s.employes.annee}`, `${pl(s.employes.arrivees, 'arrivée', 'arrivées')} · ${pl(s.employes.departs, 'départ', 'départs')}`]) as [string, ReactNode],
      vers: '/admin/employes',
    },
    s.utilisateurs && {
      id: 'utilisateurs', l: 'Utilisateurs', val: s.utilisateurs.actifs, unite: 'actifs',
      g: 'Comptes à suivre',
      d: s.utilisateurs.provisoires
        ? <span className="t-att">{pl(s.utilisateurs.provisoires, 'mot de passe provisoire', 'mots de passe provisoires')}</span>
        : <span className="t-ok">Aucun</span>,
      pied: ['Comptes', s.utilisateurs.total] as [string, ReactNode],
      vers: '/admin/utilisateurs',
    },
  ].filter((c) => !!c) : []

  return (
    <>
      <EnteteEcran titre="Administration" transition="titre-admin"
        sousTitre={`Données à renseigner, employés, comptes et structure de l’année ${annee}.`} />
      <main className="page">
        <Contenu chargement={chargement} erreur={q.isError} onReessayer={() => void q.refetch()} admin lignes={12}>
          {s && (
            <>
              {cartes.length > 0 && (
                <div className={arrivee ? 'tuiles trois admin-cartes arrivee' : 'tuiles trois admin-cartes'}>
                  {cartes.map((c, i) => (
                    <CarteKpi key={c.id} c={c} ms={0} vers={c.vers} action="ouvrir la page" style={arrivee ? d(i * 30) : undefined} />
                  ))}
                </div>
              )}
              {s.structure && (
                <Structure s={s.structure} rubriques={rub.data?.rubriques.filter((r) => r.actif).length} aTraiter={at.data?.nombre}
                  arrivee={arrivee} depart={cartes.length * 30} />
              )}
              {s.donnees && <Cases annee={annee} d={s.donnees} arrivee={arrivee} depart={(cartes.length + (s.structure ? 5 : 0)) * 30} />}
            </>
          )}
        </Contenu>
      </main>
    </>
  )
}
