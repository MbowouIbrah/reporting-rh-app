import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useSynthese, type EtatCase, type EtatMois, type GroupeSynthese, type Synthese } from '../../api/admin'
import EntetePage from '../../components/EntetePage'
import { usePeut } from '../../auth/AuthContext'
import Etat, { etatErreur } from '../../components/Etat'
import { useAttente } from '../../hooks/useAttente'
import { MOIS } from '../../lib/format'
import { useGabarit } from '../../lib/gabarit'

type Niveau = 'ko' | 'att' | 'info' | 'ok'
type Probleme = [Niveau, string, string]

const ICONE: Record<Exclude<Niveau, 'ok'>, string> = { ko: '⛔', att: '⚠', info: 'ℹ' }
const pl = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`
const lienMois = (annee: number, mois: number) => `/admin/saisie?annee=${annee}&mois=${mois}`

function Problemes({ pbs }: { pbs: Probleme[] }) {
  return (
    <ul className="hc-pb">
      {pbs.map(([n, t, l]) => (
        <li key={t} className={n}>
          <Link to={l}>
            <span className="ic" aria-hidden="true">{n === 'ok' ? '' : ICONE[n]}</span>
            <span className="sk-texte">{t}</span>
            <span className="chev" aria-hidden="true">›</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Gabarit unique : titre (lien) · chiffre + unité · sous-ligne · un problème par pastille, ou « ✓ … ». */
function Carte({ titre, lien, val, unite, sous, pbs, ok, pied = [] }: {
  titre: string; lien: string; val: ReactNode; unite: string; sous: string; pbs: Probleme[]; ok: string; pied?: [string, string][]
}) {
  const niv = pbs.find((p) => p[0] === 'ko')?.[0] ?? pbs[0]?.[0] ?? 'ok'
  return (
    <article className={`hc ${niv}`}>
      <header className="hc-tete">
        <h2><Link to={lien}>{titre}</Link></h2>
        <p className="hc-chiffre"><span className="hc-val sk-texte">{val}</span> {unite}</p>
      </header>
      <p className="hc-sous">
        <span className="sk-texte">{sous}</span>
        {pied.map(([t, l]) => <span key={t}> · <Link className="sk-texte" to={l}>{t}</Link></span>)}
      </p>
      {pbs.length ? <Problemes pbs={pbs} /> : <p className="hc-ok"><span className="sk-texte">✓ {ok}</span></p>}
    </article>
  )
}

function CarteDonnees({ annee, d }: { annee: number; d: NonNullable<Synthese['donnees']> }) {
  const valides = d.mois.filter((m) => m.etat === 'valide').length
  const aTraiter = d.mois.filter((m) => m.etat !== 'valide' && m.etat !== 'aucune').length
  const bloquants = d.mois.filter((m) => m.etat === 'a_corriger').length
  const lien = lienMois(annee, d.mois_urgent)
  const pbs: Probleme[] = d.aucune_paie
    ? [['att', 'Importer la première paie', lien]]
    : aTraiter
      ? [[bloquants ? 'ko' : 'att', `${aTraiter} à traiter${bloquants ? `, dont ${bloquants} bloquant${bloquants > 1 ? 's' : ''}` : ''}`, lien]]
      : []
  return (
    <Carte titre="Renseigner des données" lien={lien} val={`${valides}/${d.mois.length}`} unite="mois validés"
      sous={`en ${annee}`} pbs={pbs} ok="Tout est à jour" />
  )
}

function CarteEmployes({ e }: { e: NonNullable<Synthese['employes']> }) {
  const sansPaie = e.mois === null
  return (
    <Carte titre="Employés" lien="/admin/employes" val={e.actifs} unite="actifs"
      sous={sansPaie ? 'ils arrivent avec la première paie' : `fin ${MOIS[e.mois! - 1].toLowerCase()} ${e.annee}`}
      pbs={e.sans_service ? [['att', `${e.sans_service} sans service`, '/admin/employes?vue=completer']] : []}
      ok="Fiches complètes"
      pied={sansPaie ? [] : [
        [pl(e.arrivees, 'arrivée', 'arrivées'), '/admin/employes?vue=arrivees'],
        [pl(e.departs, 'départ', 'départs'), '/admin/employes?vue=departs'],
      ]}
    />
  )
}

function CarteUtilisateurs({ u }: { u: NonNullable<Synthese['utilisateurs']> }) {
  return (
    <Carte titre="Utilisateurs" lien="/admin/utilisateurs" val={u.actifs} unite="actifs" sous={`sur ${pl(u.total, 'compte', 'comptes')}`}
      pbs={u.provisoires ? [['info', pl(u.provisoires, 'mot de passe provisoire', 'mots de passe provisoires'), '/admin/utilisateurs']] : []}
      ok="Aucun compte à suivre"
      pied={u.desactives ? [[pl(u.desactives, 'désactivé', 'désactivés'), '/admin/utilisateurs']] : []}
    />
  )
}

function CarteStructure({ s }: { s: NonNullable<Synthese['structure']> }) {
  const nb = (t: 'principal' | 'agence' | 'deporte') => s.sites[t] ?? 0
  const sites = nb('principal') + nb('agence') + nb('deporte')
  const total = sites + s.departements.length + s.services + s.postes
  const pbs: Probleme[] = s.postes_a_classer ? [['att', pl(s.postes_a_classer, 'poste à classer', 'postes à classer'), '/admin/postes']] : []
  return (
    <article className={`hc struct ${pbs.length ? 'att' : 'ok'}`}>
      <header className="hc-tete">
        <h2><Link to="/admin/sites">Structure</Link></h2>
        <p className="hc-chiffre"><span className="hc-val sk-texte">{total}</span> éléments</p>
      </header>
      <p className="hc-sous">du plus large au plus fin</p>
      <ol className="hierarchie">
        <li>
          <Link to="/admin/sites"><b className="sk-texte">{sites}</b>&nbsp;{sites > 1 ? 'sites' : 'site'}</Link>
          <small className="sk-texte">{pl(nb('principal'), 'principal', 'principaux')} · {pl(nb('agence'), 'agence', 'agences')} · {pl(nb('deporte'), 'déporté', 'déportés')}</small>
        </li>
        <li>
          <Link to="/admin/services"><b className="sk-texte">{s.departements.length}</b>&nbsp;{s.departements.length > 1 ? 'départements' : 'département'}</Link>
          <small className="sk-texte">{s.departements.join(' · ')}</small>
        </li>
        <li>
          <Link to="/admin/services"><b className="sk-texte">{s.services}</b>&nbsp;{s.services > 1 ? 'services' : 'service'}</Link>
          <small className="sk-texte">dont {s.productifs} productif{s.productifs > 1 ? 's' : ''}</small>
        </li>
        <li>
          <Link to="/admin/postes"><b className="sk-texte">{s.postes}</b>&nbsp;{s.postes > 1 ? 'postes' : 'poste'}</Link>
          <small className="sk-texte">front et back office</small>
        </li>
      </ol>
      {pbs.length ? <Problemes pbs={pbs} /> : <p className="hc-ok"><span className="sk-texte">✓ Structure à jour</span></p>}
    </article>
  )
}

const LIB_GROUPE: Record<GroupeSynthese, string> = {
  financier: 'Résultats financiers', activite: 'Résultats d’activité', objectifs: 'Objectifs',
}
const CASE: Record<EtatCase, [string, string]> = {
  ok: ['ok', '✓ Validé'], att: ['att', '⚠ Manquant'], ko: ['ko', '⛔ À corriger'],
  vide: ['vide', '— En attente'], conf: ['att', '⚠ À confirmer'], enc: ['vide', '… En cours'],
}
const ETAT: Record<EtatMois, [string, string]> = {
  valide: ['actif', 'Validé'], aucune: ['inactif', 'Aucune donnée'], a_corriger: ['ko', 'À corriger'],
  a_confirmer: ['manque', 'À confirmer'], en_cours: ['manque', 'En cours'], incomplet: ['manque', 'Incomplet'],
}
const dateFr = (iso: string) => iso.split('-').reverse().join('/')

function TableauAnnee({ annee, d }: { annee: number; d: NonNullable<Synthese['donnees']> }) {
  const naviguer = useNavigate()
  const cel = (e: EtatCase | undefined, cle: string) => {
    const [c, t] = CASE[e ?? 'vide'] ?? CASE.vide
    return <td key={cle}><span className={`c sk-texte ${c}`}>{t}</span></td>
  }
  return (
    <section className="bloc">
      <h2>
        Données de {annee}
        <span className="lien-droite"><Link to="/admin/donnees">Voir toutes les lignes (feuille Données) →</Link></span>
      </h2>
      {d.mois.length ? (
        <table className="dense annee">
          <caption className="sr-only">Données de {annee} par mois ; le nom du mois ouvre le mois</caption>
          <thead>
            <tr>
              <th scope="col" className="libelle">Mois</th>
              <th scope="col" className="libelle">Paie</th>
              {d.colonnes.map((g) => <th scope="col" className="libelle" key={g}>{LIB_GROUPE[g]}</th>)}
              <th scope="col" className="libelle">Budgets</th>
              <th scope="col" className="libelle">État</th>
              <th scope="col" className="libelle">Validé le</th>
            </tr>
          </thead>
          <tbody>
            {d.mois.map((m) => {
              const [ce, te] = ETAT[m.etat]
              return (
                <tr key={m.mois} onClick={(e) => { if (!(e.target as Element).closest('a')) naviguer(lienMois(annee, m.mois)) }}>
                  <th scope="row"><Link to={lienMois(annee, m.mois)}>{MOIS[m.mois - 1]}</Link></th>
                  {cel(m.paie, 'paie')}
                  {d.colonnes.map((g) => cel(m[g], g))}
                  {cel(m.budgets, 'budgets')}
                  <td><span className={`statut sk-texte ${ce}`}>{te}</span></td>
                  <td><span className="sk-texte">{m.valide_le ? dateFr(m.valide_le) : '—'}</span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : (
        <p className="bloc-vide">Aucun mois terminé en {annee}.</p>
      )}
    </section>
  )
}

/** Premier chargement sans gabarit : synthèse vide à la forme de la page, selon les droits (valeurs en squelette). */
function syntheseVide(donnees: boolean, utilisateurs: boolean, structure: boolean): Synthese {
  const annee = new Date().getFullYear()
  return {
    annee,
    ...(donnees && {
      donnees: {
        colonnes: ['financier', 'activite', 'objectifs'],
        mois: Array.from({ length: 12 }, (_, i) => ({ mois: i + 1, paie: 'vide', budgets: 'vide', etat: 'aucune', valide_le: '2000-01-01' })),
        mois_urgent: 1, mois_ecoules: 12, aucune_paie: false,
      },
      employes: { annee, mois: 1, actifs: 100, arrivees: 10, departs: 10, sans_service: 0 },
    }),
    ...(utilisateurs && { utilisateurs: { total: 100, actifs: 100, desactives: 0, provisoires: 0 } }),
    ...(structure && {
      structure: { sites: { principal: 10, agence: 10, deporte: 10 }, departements: ['Département'], services: 10, productifs: 10, postes: 100, postes_a_classer: 0 },
    }),
  }
}

/** Accueil de l'Administration : cartes qui mènent aux pages (filtrées par droit), puis l'état des mois de l'année. */
export default function Accueil() {
  const q = useSynthese()
  const [premier, relais] = useAttente(q.isPending)
  const gab = useGabarit('admin-synthese', q.data, !!q.data)
  const vide = syntheseVide(usePeut('saisie:write'), usePeut('users:write'), usePeut('referentiel:write'))
  // Premier chargement : la page à la forme de la dernière synthèse (sinon d'une synthèse vide), valeurs en squelette.
  const s = premier ? (gab ?? vide) : q.data
  return (
    <section className={`page-ecran rapport-excel admin-excel admin-accueil${premier ? ' chargement' : ''}${relais ? ' relais' : ''}`} aria-busy={premier || undefined}>
      <EntetePage titre="Administration" section="Administration" />
      {!premier && (q.isError || !s) ? (
        <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} enCours={q.isFetching} />
      ) : s && (
        <>
          <div className="hub-cartes">
            {s.donnees && <CarteDonnees annee={s.annee} d={s.donnees} />}
            {s.employes && <CarteEmployes e={s.employes} />}
            {s.utilisateurs && <CarteUtilisateurs u={s.utilisateurs} />}
            {s.structure && <CarteStructure s={s.structure} />}
          </div>
          {s.donnees && <TableauAnnee annee={s.annee} d={s.donnees} />}
        </>
      )}
    </section>
  )
}
