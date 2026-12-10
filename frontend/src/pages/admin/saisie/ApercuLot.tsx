import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { apercuMois, lireAnomalies, lireApercu, telechargerOriginal, useModifications, validerLot, type Cle, type LigneApercu, type Lot } from '../../../api/saisie'
import { queryRetry } from '../../../api/client'
import Etat, { etatErreur } from '../../../components/Etat'
import TableauxMensuel from '../../../components/TableauxMensuel'
import { Badge, Bouton } from '../../../components/Kit'
import { matriculeAffiche, MOIS, valeurBrute } from '../../../lib/format'
import BarreParcours from './BarreParcours'
import Etapes from './Etapes'
import ModificationsLot, { nbActives } from './ModificationsLot'
import PointsAttention, { VOLET_ERREURS } from './PointsAttention'
import Volet from './Volet'

const cle = (l: LigneApercu) => `${l.annee}-${l.mois}-${l.matricule}`
const periode = (l: { annee: number; mois: number }) => `${MOIS[l.mois - 1]} ${l.annee}`
const s = (n: number) => (n > 1 ? 's' : '')
/** Nom affiché des listes où le lot ajoute des valeurs. */
const LISTES: Record<string, string> = { departement: 'Département', service: 'Service', site: 'Site', poste: 'Emploi', activite: 'Activité', type_contrat: 'Type de contrat' }
const val = (v: string | null) => (v === null ? '(vide)' : /^-?\d/.test(v) ? valeurBrute(v) : v)

interface Props {
  lot: Lot
  parcours: 'grille' | 'fichier'
  onRetour: () => void
  onFini: (lot: Lot, enregistrees: number) => void
  /** Retour au traitement des anomalies (erreur bloquante revenue après une annulation). */
  onAnomalies?: (lot: Lot) => void
}

/** Ce que l'enregistrement va changer ; pour chaque ligne déjà présente, l'utilisateur choisit de remplacer ou garder. */
export default function ApercuLot({ lot: recu, parcours, onRetour, onFini, onAnomalies }: Props) {
  // Une correction sur place relance les contrôles : compteurs et statut suivent le lot renvoyé.
  const [lot, setLot] = useState(recu)
  const q = useQuery({ queryKey: ['saisie', 'apercu', lot.id], queryFn: () => lireApercu(lot.id), retry: queryRetry })
  const anomalies = useQuery({
    queryKey: ['saisie', 'anomalies', lot.id],
    queryFn: () => lireAnomalies(lot.id),
    enabled: lot.nb_avert + lot.nb_bloquants > 0,
    retry: queryRetry,
  })
  // Parcours fichier : journal des modifications (volet, n° de version).
  const journal = useModifications(lot.id, parcours === 'fichier')
  const qc = useQueryClient()
  const [telechargement, setTelechargement] = useState<{ cours: boolean; erreur?: string }>({ cours: false })
  // Bloquants revenus après une annulation : le bandeau le dit.
  const [apresAnnulation, setApresAnnulation] = useState(false)
  const [gardees, setGardees] = useState<Set<string>>(new Set())
  const [envoi, setEnvoi] = useState<{ cours: boolean; erreur?: string }>({ cours: false })
  // Volet ouvert : le plus prioritaire tant que l'utilisateur n'en a pas choisi un autre.
  const [choixVolet, setChoixVolet] = useState<string>()
  const volets = useRef<HTMLDivElement>(null)
  // Volet déplié par l'utilisateur : amené en haut de la liste des volets, qui défile seule.
  useEffect(() => {
    if (choixVolet === undefined) return
    const doux = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const cadre = volets.current
    const v = cadre?.querySelector('.volet-ouvert')
    if (!cadre || !v) return
    const comportement = doux ? 'smooth' : 'auto'
    // Grand écran : seule la liste des volets défile, la page ne bouge pas.
    if (cadre.scrollHeight > cadre.clientHeight)
      cadre.scrollTo?.({ top: cadre.scrollTop + v.getBoundingClientRect().top - cadre.getBoundingClientRect().top - 12, behavior: comportement })
    else v.scrollIntoView?.({ block: 'start', behavior: comportement })
  }, [choixVolet])
  const [enAttente, setEnAttente] = useState(0)
  const [pied, setPied] = useState<HTMLElement | null>(null)
  // Aperçu du mois : tableaux Mensuel calculés sur le lot, rien n'est écrit.
  const [voirMois, setVoirMois] = useState(false)
  const [moisChoisi, setMoisChoisi] = useState<{ annee: number; mois: number }>()
  const d = q.data
  // Annulation : contrôles relancés côté serveur ; chiffres, points et journal relus.
  const surAnnulation = (l: Lot) => {
    // « réapparue » seulement si l'annulation fait revenir des bloquants (aucun juste avant)
    setApresAnnulation(lot.nb_bloquants === 0 && l.nb_bloquants > 0)
    setLot(l)
    for (const k of ['apercu', 'anomalies', 'modifications']) void qc.invalidateQueries({ queryKey: ['saisie', k, l.id] })
  }
  const version = journal.data?.at(-1)?.ordre
  const original = async () => {
    setTelechargement({ cours: true })
    try {
      await telechargerOriginal(lot.id, lot.fichier_nom)
      setTelechargement({ cours: false })
    } catch (e) {
      setTelechargement({ cours: false, erreur: e instanceof Error ? e.message : 'Téléchargement impossible.' })
    }
  }

  if (q.isLoading) return <Etat type="chargement" />
  if (q.isError || !d) return <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />

  const modifiees = d.lignes.filter((l) => l.statut === 'modifiee')
  const nouvelles = d.lignes.filter((l) => l.statut === 'nouvelle')
  const ouvert = choixVolet !== undefined ? choixVolet
    : d.nb_absents > 0 ? 'absents'
    : lot.nb_bloquants > 0 ? VOLET_ERREURS
    : modifiees.length > 0 ? 'modifiees'
    : nouvelles.length > 0 ? 'nouvelles' : null
  // Effectif du dernier mois couvert : employés distincts ayant une ligne ce mois-là.
  const dernier = d.lignes.reduce<{ annee: number; mois: number } | undefined>(
    (m, l) => (!m || l.annee * 12 + l.mois > m.annee * 12 + m.mois ? l : m), undefined)
  const effectif = dernier && new Set(d.lignes.filter((l) => l.annee === dernier.annee && l.mois === dernier.mois).map((l) => l.matricule)).size
  const aEcrire = nouvelles.length + modifiees.length - gardees.size
  const garderCles = (): Cle[] => modifiees.filter((l) => gardees.has(cle(l))).map(({ annee, mois, matricule }) => ({ annee, mois, matricule }))
  const choisir = (k: string, garder: boolean) =>
    setGardees((g) => {
      const n = new Set(g)
      if (garder) n.add(k)
      else n.delete(k)
      return n
    })

  const enregistrer = async () => {
    setEnvoi({ cours: true })
    const garder = garderCles()
    try {
      const fini = await validerLot(lot.id, garder, parcours === 'fichier' ? version : undefined)
      onFini(fini, aEcrire)
    } catch (e) {
      setEnvoi({ cours: false, erreur: e instanceof Error ? e.message : 'Enregistrement impossible.' })
    }
  }

  // Ce qui est vérifié : le fichier importé, ou le mois saisi dans la grille.
  const objet = parcours === 'fichier' ? lot.mois?.toUpperCase() ?? lot.fichier_nom : [...new Set(d.lignes.map(periode))].join(', ').toUpperCase()

  return (
    <section className="page-ecran rapport-excel saisie-apercu saisie-verif">
      <BarreParcours courant="Vérification avant enregistrement" libelle={parcours === 'grille' ? 'Saisie des montants' : 'Choix du fichier'} onRetour={onRetour} desactive={envoi.cours}>
        <Etapes parcours={parcours} actuelle={3} />
      </BarreParcours>
      <h2 className="bandeau-titre">{parcours === 'fichier' ? 'INTÉGRATION' : 'VÉRIFICATION AVANT ENREGISTREMENT'}{objet && ` — ${objet}`}</h2>
      {parcours === 'fichier' && (
        <p className="note bandeau-sous lot-original">
          {lot.mois && <span>{lot.fichier_nom}</span>}
          {journal.data && version !== undefined && (
            <span>{lot.mois && '· '}Version <b>{version}</b> (fichier lu + {nbActives(journal.data)} modification{s(nbActives(journal.data))})</span>
          )}
          <Bouton variante="lien" onClick={original} disabled={telechargement.cours}>
            {telechargement.cours ? 'Téléchargement…' : 'Télécharger l’original'}
          </Bouton>
          {telechargement.erreur && <span className="champ-erreur" role="alert">{telechargement.erreur}</span>}
        </p>
      )}
      {parcours === 'fichier' && lot.nb_bloquants > 0 && (
        <p className="bandeau ko" role="alert">
          {lot.nb_bloquants} erreur{s(lot.nb_bloquants)} bloquante{s(lot.nb_bloquants)}
          {apresAnnulation ? ` réapparue${s(lot.nb_bloquants)} après l’annulation : à traiter` : ' à traiter'} avant d’intégrer.
          {onAnomalies && <Bouton variante="secondaire" className="petit bandeau-action" onClick={() => onAnomalies(lot)}>Traiter les anomalies</Bouton>}
        </p>
      )}
      <div className="saisie-synthese" role="status">
        <section aria-label="Lignes" className="saisie-carte-chiffre">
          <h3>Lignes ({d.lignes.length})</h3>
          <ul>
            <li><Badge ton="succes">{d.nouvelle}</Badge> à ajouter (pas encore enregistrée{s(d.nouvelle)})</li>
            <li><Badge ton="alerte">{d.modifiee}</Badge> à mettre à jour (déjà enregistrée{s(d.modifiee)}, montants différents)</li>
            <li><Badge>{d.identique}</Badge> déjà enregistrée{s(d.identique)} à l’identique (ignorée{s(d.identique)})</li>
          </ul>
          <p className="saisie-chiffre"><span>Total des charges : <strong>{valeurBrute(d.total_lot)}</strong> FCFA</span></p>
        </section>
        <section aria-label="Employés" className="saisie-carte-chiffre">
          <h3>Employés ({d.employes.total})</h3>
          <ul>
            <li><Badge>{d.employes.existants}</Badge> déjà connu{s(d.employes.existants)}</li>
            <li><Badge ton={d.employes.nouveaux ? 'info' : 'neutre'}>{d.employes.nouveaux}</Badge> nouvel{s(d.employes.nouveaux)} employé{s(d.employes.nouveaux)} (à créer)</li>
            <li><Badge ton={d.nb_absents ? 'erreur' : 'neutre'}>{d.nb_absents}</Badge> <span className="saisie-oubli">oubli{s(d.nb_absents)}</span> ou départ{s(d.nb_absents)} (présent{s(d.nb_absents)} le mois précédent, sans ligne ici)</li>
            {!!d.nb_sorties && <li><Badge>{d.nb_sorties}</Badge> sortie{s(d.nb_sorties)} confirmée{s(d.nb_sorties)}</li>}
          </ul>
          {dernier && <p className="saisie-chiffre"><span>Effectif {periode(dernier)} : <strong>{effectif}</strong></span></p>}
        </section>
        <section aria-label="Contrôles">
          <h3>Contrôles</h3>
          <ul>
            <li><Badge ton={lot.nb_bloquants ? 'erreur' : 'succes'}>{lot.nb_bloquants}</Badge> erreur{s(lot.nb_bloquants)} bloquante{s(lot.nb_bloquants)}</li>
            <li><Badge ton={lot.nb_avert ? 'alerte' : 'succes'}>{lot.nb_avert}</Badge> point{s(lot.nb_avert)} d’attention</li>
            <li><Badge ton={d.effaces ? 'erreur' : 'neutre'}>{d.effaces}</Badge> montant{s(d.effaces)} enregistré{s(d.effaces)} vidé{s(d.effaces)} en cas de remplacement</li>
          </ul>
        </section>
      </div>
      {d.effaces > 0 && (
        <p className="bandeau ko" role="alert">
          {d.effaces} montant{s(d.effaces)} existant{s(d.effaces)} {d.effaces > 1 ? 'seront' : 'sera'} effacé{s(d.effaces)} (cellule vide dans la saisie) si vous remplacez la ligne.
        </p>
      )}
      {voirMois && <ApercuDuMois lotId={lot.id} garder={garderCles()} choix={moisChoisi} onChoix={setMoisChoisi} />}
      <div className="panneau" hidden={voirMois}>
        <div ref={volets} className="panneau-corps volets" role="region" aria-label="Détail de l'aperçu">
          {(d.nb_absents > 0 || !!d.nb_sorties) && (
            <Volet titre={d.nb_absents > 0 ? <><span className="saisie-oubli">Oublis</span> ou départs</> : 'Sorties confirmées'}
              valeur={d.nb_absents > 0 ? d.nb_absents : d.nb_sorties} ton={d.nb_absents > 0 ? 'ko' : undefined}
              resume={d.nb_absents > 0 ? 'présents le mois précédent, sans ligne ici : à ajouter si oubli, sinon départ'
                : 'présents le mois précédent, sortie confirmée au contrôle'}
              ouvert={ouvert === 'absents'} onOuvrir={() => setChoixVolet('absents')}>
              <table className="dense">
                <thead><tr><th scope="col">Matricule</th><th scope="col">Nom</th><th scope="col">Mois</th>{d.mouvements && <th scope="col">Décision</th>}</tr></thead>
                <tbody>
                  {d.absents.map((a) => (
                    <tr key={`${a.annee}-${a.mois}-${a.matricule}`}><td>{matriculeAffiche(a.matricule) || "—"}</td><td>{a.nom}</td><td>{periode(a)}</td>{d.mouvements && <td>{a.sortie ? 'Sortie confirmée' : 'À décider'}</td>}</tr>
                  ))}
                </tbody>
              </table>
            </Volet>
          )}
          {modifiees.length > 0 && (
            <Volet titre="Lignes à mettre à jour" valeur={modifiees.length} resume="remplacer par la saisie ou garder l’existant ?"
              ouvert={ouvert === 'modifiees'} onOuvrir={() => setChoixVolet('modifiees')}>
              <p className="saisie-tout">
                <button type="button" className="bouton bouton-lien" onClick={() => setGardees(new Set())}>Tout remplacer</button>
                <button type="button" className="bouton bouton-lien" onClick={() => setGardees(new Set(modifiees.map(cle)))}>Tout garder</button>
              </p>
              <table className="dense">
                <thead>
                  <tr>
                    <th scope="col">Choix</th>
                    <th scope="col">Employé</th>
                    <th scope="col">Mois</th>
                    <th scope="col">Changements (avant → après)</th>
                    <th scope="col" className="num">Total avant</th>
                    <th scope="col" className="num">Total après</th>
                  </tr>
                </thead>
                <tbody>
                  {modifiees.map((l) => {
                    const k = cle(l)
                    const garde = gardees.has(k)
                    return (
                      <tr key={k} className={garde ? 'gardee' : undefined}>
                        <td>
                          <fieldset className="saisie-choix-ligne">
                            <legend className="sr-only">{l.nom ?? (matriculeAffiche(l.matricule) || "employé")}, {periode(l)}</legend>
                            <label><input type="radio" name={k} checked={!garde} onChange={() => choisir(k, false)} /> Remplacer</label>
                            <label><input type="radio" name={k} checked={garde} onChange={() => choisir(k, true)} /> Garder</label>
                          </fieldset>
                        </td>
                        <th scope="row">{l.nom} <span className="note">{matriculeAffiche(l.matricule)}</span></th>
                        <td>{periode(l)}</td>
                        <td>
                          <ul className="saisie-changements">
                            {l.changements.map((c) => (
                              <li key={c.colonne} className={c.apres === null ? 'efface' : undefined}>
                                <strong>{c.colonne}</strong> : {val(c.avant)} → {val(c.apres)}
                              </li>
                            ))}
                          </ul>
                        </td>
                        <td className="num">{l.total_avant && valeurBrute(l.total_avant)}</td>
                        <td className="num">{valeurBrute(l.total_apres)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </Volet>
          )}
          {nouvelles.length > 0 && (
            <Volet titre="Lignes à ajouter" valeur={nouvelles.length} ton="ok" resume="pas encore enregistrées"
              ouvert={ouvert === 'nouvelles'} onOuvrir={() => setChoixVolet('nouvelles')}>
              <table className="dense">
                <thead>
                  <tr><th scope="col">Employé</th><th scope="col">Mois</th><th scope="col" className="num">Total</th></tr>
                </thead>
                <tbody>
                  {nouvelles.map((l) => (
                    <tr key={cle(l)}>
                      <th scope="row">{l.nom} <span className="note">{matriculeAffiche(l.matricule)}</span>{l.nouveau_salarie && <Badge ton="info">Nouvel employé</Badge>}</th>
                      <td>{periode(l)}</td>
                      <td className="num">{valeurBrute(l.total_apres)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Volet>
          )}
          {d.nouveaux_salaries.length > 0 && (
            <Volet titre="Nouveaux employés" valeur={d.nouveaux_salaries.length} resume="absents de la base : créés à l’enregistrement"
              ouvert={ouvert === 'salaries'} onOuvrir={() => setChoixVolet('salaries')}>
              <table className="dense">
                <thead><tr><th scope="col">Matricule</th><th scope="col">Nom</th></tr></thead>
                <tbody>
                  {d.nouveaux_salaries.map((m) => (
                    <tr key={m}><td>{matriculeAffiche(m) || "—"}</td><td>{d.lignes.find((l) => l.matricule === m)?.nom}</td></tr>
                  ))}
                </tbody>
              </table>
            </Volet>
          )}
          {(d.creations?.length ?? 0) > 0 && (
            <Volet titre="Ajouts aux listes" valeur={d.creations!.length} resume="valeurs nouvelles : créées à l’intégration seulement"
              ouvert={ouvert === 'creations'} onOuvrir={() => setChoixVolet('creations')}>
              <table className="dense">
                <thead><tr><th scope="col">Liste</th><th scope="col">Valeur</th><th scope="col">Précision</th></tr></thead>
                <tbody>
                  {d.creations!.map((c) => (
                    <tr key={`${c.liste}|${c.valeur}`}><td>{LISTES[c.liste] ?? c.liste}</td><td>{c.valeur}</td>
                      <td>{c.precision ? (c.liste === 'service' ? `département ${c.precision}` : c.liste === 'site' ? `type ${c.precision}` : `activité ${c.precision}`) : '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </Volet>
          )}
          {parcours === 'fichier' && (
            <ModificationsLot lotId={lot.id} journal={journal.data} erreur={journal.error ?? undefined} onRelire={() => journal.refetch()}
              ouvert={ouvert === 'modifications'} onOuvrir={() => setChoixVolet('modifications')} onAnnule={surAnnulation} />
          )}
          {anomalies.data && <PointsAttention anomalies={anomalies.data} lotId={lot.id} onLot={setLot} onAttente={setEnAttente} afficherLigne={parcours === 'fichier'} lectureSeule ouvert={ouvert} onOuvrir={setChoixVolet} pied={pied} />}
        </div>
      </div>
      <div className="saisie-pied">
        {envoi.erreur && <span className="champ-erreur" role="alert">{envoi.erreur}</span>}
        {enAttente > 0 && <span className="muted">Enregistrez ou annulez d’abord les corrections.</span>}
        {parcours === 'fichier' && journal.isError && <span className="muted">Journal des modifications illisible : le relire dans le volet avant d’intégrer.</span>}
        <span ref={setPied} className="pied-actions" />
        <Bouton variante="secondaire" onClick={onRetour} disabled={envoi.cours}>Revenir à l’étape précédente</Bouton>
        {lot.statut === 'pret' && aEcrire > 0 && (
          <Bouton variante="secondaire" onClick={() => setVoirMois((v) => !v)} disabled={envoi.cours || enAttente > 0} aria-pressed={voirMois}>
            {voirMois ? 'Revenir aux contrôles' : 'Voir le mois'}
          </Bouton>
        )}
        {/* Parcours fichier : on intègre une version précise ; journal pas encore lu : on attend. */}
        <Bouton onClick={enregistrer} disabled={envoi.cours || enAttente > 0 || (parcours === 'fichier' && (lot.nb_bloquants > 0 || !journal.isSuccess))}>
          {parcours === 'fichier' && aEcrire > 0 ? (version !== undefined ? `Intégrer la version ${version}` : journal.isSuccess ? 'Confirmer l’intégration' : 'Intégrer la version …') : aEcrire > 0 ? `Enregistrer ${aEcrire} ligne${aEcrire > 1 ? 's' : ''}` : 'Terminer sans rien changer'}
        </Bouton>
      </div>
    </section>
  )
}

/** Les tableaux du Reporting mensuel du mois, tels que les utilisateurs les verront une fois le lot rendu disponible. */
function ApercuDuMois({ lotId, garder, choix, onChoix }: {
  lotId: number; garder: Cle[]; choix?: { annee: number; mois: number }; onChoix: (p: { annee: number; mois: number }) => void
}) {
  const q = useQuery({
    queryKey: ['saisie', 'apercu-mois', lotId, garder, choix],
    queryFn: () => apercuMois(lotId, garder, choix),
    retry: queryRetry,
  })
  if (q.isLoading) return <p className="note">Calcul du mois…</p>
  if (q.error || !q.data) return <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />
  const { annee, mois, periodes, mensuel } = q.data
  const prec = mois === 1 ? { annee: annee - 1, mois: 12 } : { annee, mois: mois - 1 }
  return (
    <section className="apercu-mois" aria-label="Aperçu du mois">
      <h3 className="saisie-sous-bandeau">
        APERÇU DU MOIS — {periode({ annee, mois }).toUpperCase()} (visible par vous seul tant que non rendu disponible)
      </h3>
      {periodes.length > 1 && (
        <label className="champ">Mois{' '}
          <select value={`${annee}-${mois}`} onChange={(e) => { const [a, m] = e.target.value.split('-').map(Number); onChoix({ annee: a, mois: m }) }}>
            {periodes.map(([a, m]) => <option key={`${a}-${m}`} value={`${a}-${m}`}>{periode({ annee: a, mois: m })}</option>)}
          </select>
        </label>
      )}
      <TableauxMensuel d={mensuel} lib={{ prec: periode(prec), cour: periode({ annee, mois }) }} />
    </section>
  )
}
