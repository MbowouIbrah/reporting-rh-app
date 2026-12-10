import { usePeut } from '../../auth/AuthContext'
import { useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  useCreerSalarie, useListes, useModifierSalarie, usePresence, type EmployePresence, type FicheIn,
} from '../../api/admin'
import ChoixPeriode from '../../components/ChoixPeriode'
import EnteteAdmin from '../../components/EnteteAdmin'
import Etat, { etatErreur } from '../../components/Etat'
import { TitreFiltres } from '../../components/FiltresPeriode'
import { Confirmer } from '../../components/Kit'
import {
  CartesVues, ChampFiche, ListeAdmin, VoletFiche, ZoneFiche, focusLigne, useGardeFiche, useMessage, useSurligne,
  type Colonne, type Tri, type VueListe,
} from '../../components/ListeAdmin'
import MultiChoix from '../../components/MultiChoix'
import ChoixSalarie from '../../components/ChoixSalarie'
import { useAttente } from '../../hooks/useAttente'
import { libelle, mois as moisSel, plage, texteMois, type Sel } from '../../lib/periode'

const VUES = ['tous', 'actifs', 'completer', 'departs', 'arrivees'] as const
type IdVue = (typeof VUES)[number]
const FILTRE_VUE: Record<IdVue, (e: EmployePresence) => boolean> = {
  tous: () => true,
  actifs: (e) => e.paye_fin,
  completer: (e) => !e.service,
  departs: (e) => e.departs > 0,
  arrivees: (e) => e.arrivees > 0,
}
const AU_CHOIX = '— à choisir —'

/** « 2026-03 » → indice de mois. */
const lire = (t: string | null | undefined) => (t ? Number(t.slice(0, 4)) * 12 + Number(t.slice(5, 7)) - 1 : null)
/** « 2026-03 » → « mars 2026 ». */
const moisC = (t: string | null | undefined) => {
  const i = lire(t)
  return i === null ? '' : libelle(moisSel(i)).toLowerCase()
}
const presenceTxt = (e: EmployePresence, premier: string | null) =>
  e.jamais_paye ? 'pas encore payé'
  : e.present ? `depuis ${moisC(e.depuis)}${e.depuis === premier ? ' ou avant' : ''}`
  : `parti après ${moisC(e.derniere_paie)} (dernière paie)`

/** Corps d'écriture : la fiche seule, sans les champs de présence calculés par le serveur. */
const versFiche = ({ matricule, nom, poste, type_contrat, activite, site, service, actif }: EmployePresence): FicheIn =>
  ({ matricule, nom, poste, type_contrat, activite, site, service, actif })

type Erreurs = Partial<Record<'matricule' | 'nom' | 'service', string>>

function FicheEmploye({ e, premier, matricules, garde, onFin }: {
  e: EmployePresence | null
  premier: string | null
  matricules: Map<string, string>
  garde: ReturnType<typeof useGardeFiche>
  onFin: (cle: string | null, quoi: 'ferme' | 'cree' | 'modifie' | 'bascule', nom?: string) => void
}) {
  const listes = useListes()
  const creer = useCreerSalarie()
  const modifier = useModifierSalarie()
  const [f, setF] = useState<FicheIn>(() => (e ? versFiche(e) : {
    matricule: '', nom: '', poste: null, type_contrat: 'CDI', activite: null, site: null, service: null, actif: true,
  }))
  const [err, setErr] = useState<Erreurs>({})
  const [erreurApi, setErreurApi] = useState<string | null>(null)
  const [confirmer, setConfirmer] = useState(false)
  const maj = <K extends keyof FicheIn>(c: K, v: FicheIn[K]) => {
    setF((x) => ({ ...x, [c]: v }))
    if (c in err) setErr((x) => ({ ...x, [c]: undefined }))
  }
  const opts = (c: 'poste' | 'type_contrat' | 'site', v: string | null) => {
    const l = listes.data?.[c] ?? []
    return [...(v && !l.includes(v) ? [v] : []), ...l]
  }

  const enregistrer = async () => {
    const mat = f.matricule.trim().toUpperCase()
    const nom = f.nom.trim()
    const e2: Erreurs = {}
    if (!e) {
      if (!mat) e2.matricule = 'Indiquez le matricule.'
      else if (matricules.has(mat.toLowerCase())) e2.matricule = `Le matricule ${mat} est déjà celui de ${matricules.get(mat.toLowerCase())}.`
    }
    if (!nom) e2.nom = 'Indiquez le nom et le prénom.'
    if (!f.service) e2.service = 'Choisissez le service : sans service, l’employé n’apparaît dans aucun rapport par service.'
    setErr(e2)
    setErreurApi(null)
    if (Object.keys(e2).length) return false
    const corps: FicheIn = { ...f, matricule: e ? f.matricule : mat, nom }
    try {
      if (e) await modifier.mutateAsync({ ...corps, id: e.id })
      else await creer.mutateAsync(corps)
    } catch (x) {
      setErreurApi((x as Error).message)
      return false
    }
    garde.setModifie(false)
    onFin(corps.matricule, e ? 'modifie' : 'cree', nom)
  }

  const basculer = async () => {
    if (!e) return
    setConfirmer(false)
    try {
      await modifier.mutateAsync({ ...versFiche(e), id: e.id, actif: !e.actif })
    } catch (x) {
      setErreurApi((x as Error).message)
      return
    }
    garde.setModifie(false)
    onFin(e.matricule, 'bascule')
  }

  const ecriture = usePeut('saisie:write')
  return (
    <VoletFiche
      titre={e ? e.nom : 'Nouvel employé'}
      sous={e ? `${e.matricule} · ${presenceTxt(e, premier)}` : 'Les champs marqués * sont obligatoires.'}
      nouveau={!e} modifie={garde.modifie} envoi={creer.isPending || modifier.isPending}
      onSaisie={() => garde.setModifie(true)}
      onAnnuler={() => garde.garder(() => onFin(e?.matricule ?? null, 'ferme'))}
      onEnregistrer={enregistrer}
      lecture={!ecriture}
      gauche={ecriture && e && (e.actif
        ? <button type="button" className="bouton bouton-danger" onClick={() => setConfirmer(true)}>Désactiver</button>
        : <button type="button" className="bouton bouton-secondaire" onClick={() => void basculer()}>Réactiver</button>)}
    >
      <fieldset>
        <legend>Identité</legend>
        <div className="ligne2">
          <div>
            <ChampFiche lib="Matricule *" erreur={err.matricule}>
              {(p) => <input {...p} type="text" autoComplete="off" value={f.matricule} disabled={!!e} onChange={(x) => maj('matricule', x.target.value)} />}
            </ChampFiche>
          </div>
          <div>
            <ChampFiche lib="Type de contrat *">
              {(p) => (
                <select {...p} value={f.type_contrat ?? ''} onChange={(x) => maj('type_contrat', x.target.value || null)}>
                  {opts('type_contrat', f.type_contrat).map((v) => <option key={v}>{v}</option>)}
                </select>
              )}
            </ChampFiche>
          </div>
        </div>
        <ChampFiche lib="Nom et prénom *" erreur={err.nom}>
          {(p) => <input {...p} type="text" autoComplete="off" value={f.nom} onChange={(x) => maj('nom', x.target.value)} />}
        </ChampFiche>
      </fieldset>
      <fieldset>
        <legend>Rattachement</legend>
        <ChampFiche lib="Poste *">
          {(p) => (
            <select {...p} value={f.poste ?? ''} onChange={(x) => maj('poste', x.target.value || null)}>
              <option value="">{AU_CHOIX}</option>
              {opts('poste', f.poste).map((v) => <option key={v}>{v}</option>)}
            </select>
          )}
        </ChampFiche>
        <div className="ligne2">
          <div>
            <ChampFiche lib="Site *">
              {(p) => (
                <select {...p} value={f.site ?? ''} onChange={(x) => maj('site', x.target.value || null)}>
                  <option value="">{AU_CHOIX}</option>
                  {opts('site', f.site).map((v) => <option key={v}>{v}</option>)}
                </select>
              )}
            </ChampFiche>
          </div>
          <div>
            <ChampFiche lib="Service *" erreur={err.service}>
              {(p) => (
                <select {...p} value={f.service ?? ''} onChange={(x) => maj('service', x.target.value || null)}>
                  <option value="">{AU_CHOIX}</option>
                  {(listes.data?.service ?? []).map((v) => <option key={v}>{v}</option>)}
                </select>
              )}
            </ChampFiche>
          </div>
        </div>
        {e && !e.service && <p className="note-impact">Sans service, cet employé n’apparaît dans aucun rapport par service.</p>}
      </fieldset>
      {erreurApi && <p className="err" role="alert">{erreurApi}</p>}
      <Confirmer
        ouvert={confirmer} titre={`Désactiver « ${e?.nom} (${e?.matricule}) » ?`} confirmer="Désactiver"
        onAnnuler={() => setConfirmer(false)} onConfirmer={() => void basculer()}
      >
        <p>Il disparaît des prochaines listes de saisie ; ses mois passés restent dans les rapports. Vous pourrez le réactiver.</p>
      </Confirmer>
    </VoletFiche>
  )
}

export default function Employes() {
  const ecriture = usePeut('saisie:write')
  const [params, setParams] = useSearchParams()
  const vue = (VUES as readonly string[]).includes(params.get('vue') ?? '') ? (params.get('vue') as IdVue) : 'actifs'
  const [per, setPer] = useState<{ du?: string; au?: string }>({})
  const [fil, setFil] = useState<{ site: string; service: string; contrat: string; matricule: string }>(() => ({
    site: params.get('site') ?? '', service: params.get('service') ?? '', contrat: '', matricule: '',
  }))
  const q = usePresence({ ...per, ...fil })
  const [premierChargement] = useAttente(q.isLoading)
  const listes = useListes()
  const modifier = useModifierSalarie()
  const [tri, setTri] = useState<Tri>({ cle: 'nom', sens: 1 })
  const [choix, setChoix] = useState<string | null>(null) // matricule ou « nouveau »
  const [nouvelle, setNouvelle] = useSurligne()
  const garde = useGardeFiche()
  const message = useMessage()
  const btnNouveau = useRef<HTMLButtonElement>(null)

  const d = q.data
  const premier = d?.premier ?? null
  const base = d?.employes ?? []
  const lignes = base.filter(FILTRE_VUE[vue])
  const pose = !!(fil.site || fil.service || fil.contrat || fil.matricule)
  const sel: Sel | null = d?.du && d.au ? plage(lire(d.du)!, lire(d.au)!) : null
  const unMois = d?.du === d?.au
  const matricules = useMemo(() => new Map((d?.noms ?? []).map((n) => [n.matricule.toLowerCase(), n.nom])), [d?.noms])

  const changerVue = (id: string) => {
    const p = new URLSearchParams(params)
    p.set('vue', id)
    p.delete('site')
    p.delete('service')
    setParams(p, { replace: true })
  }
  const fermer = (cle: string | null) => {
    setChoix(null)
    requestAnimationFrame(() => focusLigne(cle, btnNouveau.current))
  }
  const ouvrir = (cle: string) => garde.garder(() => { setChoix(cle); setNouvelle(null) })
  const choisirEmploye = (m: string) => {
    const n = d?.noms.find((x) => x.matricule === m)
    setFil((x) => ({ ...x, matricule: m }))
    // Employé hors de la période : la période s'étend à toutes les données, vue « Tous ».
    if (n && !n.dans_periode && d?.premier && d.dernier) {
      setPer({ du: d.premier, au: d.dernier })
      changerVue('tous')
    }
  }
  const reinitialiser = () => setFil({ site: '', service: '', contrat: '', matricule: '' })
  const desactive = (e: EmployePresence) => {
    message.afficher(`Employé « ${e.nom} (${e.matricule}) » ${e.actif ? 'désactivé' : 'réactivé'}.`, () => {
      modifier.mutate({ ...versFiche(e), id: e.id }, { onSuccess: () => requestAnimationFrame(() => focusLigne(e.matricule)) })
    })
  }

  // Les cartes comptent des mouvements (même règle que les rapports) ; un employé parti puis revenu
  // en compte plusieurs : le nombre de lignes affichées au clic est alors précisé.
  const personnes = (k: 'departs' | 'arrivees') => {
    const n = d?.compteurs[k] ?? 0
    const p = (d?.employes ?? []).filter((e) => e[k] > 0).length
    return n !== p ? ` · ${p} employé${p > 1 ? 's' : ''}` : ''
  }
  const vues: VueListe[] = [
    { id: 'tous', lib: 'Tous', n: d?.compteurs.tous ?? 0, sous: unMois ? `payés ou partis en ${moisC(d?.au)}` : 'payés ou partis sur la période' },
    { id: 'actifs', lib: 'Actifs', n: d?.compteurs.actifs ?? 0, sous: `payés fin ${moisC(d?.au)}` },
    { id: 'completer', lib: 'À compléter', n: d?.compteurs.completer ?? 0, sous: 'sans service', alerte: true, cacheSiVide: true },
    {
      id: 'departs', lib: 'Départs', n: d?.compteurs.departs ?? 0,
      sous: `${unMois ? `en ${moisC(d?.au)}` : 'sur la période'}${personnes('departs')}`,
    },
    {
      id: 'arrivees', lib: 'Arrivées', n: d?.compteurs.arrivees ?? 0,
      sous: `${d?.du === premier ? `${moisC(premier)} exclu (1er mois des données)` : unMois ? `en ${moisC(d?.au)}` : 'sur la période'}${personnes('arrivees')}`,
    },
  ]
  const colonnes: Colonne<EmployePresence>[] = [
    { cle: 'matricule', lib: 'Matricule' },
    { cle: 'nom', lib: 'Nom', rendu: (e) => <><b>{e.nom}</b>{e.poste && <span className="sec">{e.poste}</span>}</> },
    { cle: 'type_contrat', lib: 'Contrat', rendu: (e) => e.type_contrat ?? '' },
    { cle: 'site', lib: 'Site', rendu: (e) => e.site ?? '' },
    {
      cle: 'service', lib: 'Service', rendu: (e) => e.service
        ? <>{e.service}{e.departement && <span className="sec">{e.departement}</span>}</>
        : <span className="statut manque">⚠ Sans service</span>,
    },
    {
      cle: 'presence', lib: 'Présence',
      val: (e) => (e.jamais_paye ? '9999' : e.present ? `1${e.depuis}` : `0${e.derniere_paie}`),
      rendu: (e) => e.jamais_paye ? <span className="parti">Pas encore payé</span>
        : e.present ? (
          <>
            Depuis {moisC(e.depuis)}
            {e.depuis === premier ? <span className="sec">ou avant (début des données)</span>
              : e.arrivees > 0 ? <span className="sec nouveau">arrivé sur la période</span> : null}
          </>
        ) : (
          <><span className="parti">Parti après {moisC(e.derniere_paie)}</span><span className="sec">dernière paie : {moisC(e.derniere_paie)}</span></>
        ),
    },
  ]
  const choisie = choix && choix !== 'nouveau' ? base.find((e) => e.matricule === choix) ?? null : null
  const nomHors = fil.matricule && !lignes.length ? d?.noms.find((n) => n.matricule === fil.matricule) : undefined
  const vide = !base.length && !pose
    ? 'Aucun employé enregistré. Les fiches se créent à l’import de la paie, ou avec « Nouvel employé ».'
    : pose ? (
      <>
        {nomHors ? `${nomHors.nom} n’apparaît pas dans cette vue. ` : 'Aucun résultat avec ces filtres. '}
        <button type="button" className="bouton bouton-lien" onClick={reinitialiser}>Réinitialiser les filtres</button>
      </>
    ) : 'Rien dans cette vue.'

  return (
    <section className="page-ecran rapport-excel admin-excel admin-liste">
      <EnteteAdmin
        page="employes" phrase="Fiches des salariés : rattachement au poste, au site et au service."
        droite={ecriture &&
          <button ref={btnNouveau} type="button" className="bouton bouton-primaire" onClick={() => garde.garder(() => { setChoix('nouveau'); setNouvelle(null) })}>
            Nouvel employé
          </button>
        }
      />
      {q.isError && !premierChargement && <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />}
      {premierChargement && <Etat type="chargement" colonnes={colonnes.map((c) => c.lib)} lignes={8} />}
      {d && !premierChargement && (
        <>
          <div className="filtres filtres-rapport" role="group" aria-label="Filtres">
            <TitreFiltres />
            {sel && d.premier && d.dernier && (
              <ChoixPeriode
                titre="Période" valeur={sel} min={lire(d.premier)!} max={lire(d.dernier)!}
                onChange={(s) => garde.garder(() => { setChoix(null); setPer({ du: texteMois(s.d), au: texteMois(s.f) }) })}
              />
            )}
            <MultiChoix libelle="Site" pluriel="sites" options={listes.data?.site ?? []} valeur={fil.site} onChange={(v) => setFil((x) => ({ ...x, site: v }))} />
            <MultiChoix libelle="Service" pluriel="services" options={listes.data?.service ?? []} valeur={fil.service} onChange={(v) => setFil((x) => ({ ...x, service: v }))} />
            <MultiChoix libelle="Contrat" pluriel="contrats" options={listes.data?.type_contrat ?? []} valeur={fil.contrat} onChange={(v) => setFil((x) => ({ ...x, contrat: v }))} souple={false} />
            <div className="filtre souple">
              <span aria-hidden="true">Employé</span>
              <ChoixSalarie salaries={d.noms} valeur={fil.matricule} onChange={choisirEmploye} hors={(m) => d.noms.find((n) => n.matricule === m)?.dans_periode === false} />
            </div>
            <div className="filtres-actions">
              {pose && <button type="button" className="bouton bouton-secondaire reinitialiser" onClick={reinitialiser}>Réinitialiser</button>}
              <span className="compte" role="status">{`${lignes.length} employé${lignes.length > 1 ? 's' : ''}`}</span>
            </div>
          </div>
          <CartesVues vues={vues} vue={vue} onVue={changerVue} />
          <ZoneFiche
            liste={
              <ListeAdmin
                lecture={!ecriture}
                titre="Employés" lignes={lignes} colonnes={colonnes} cle={(e) => e.matricule} nomDe={(e) => `${e.nom} (${e.matricule})`}
                tri={tri} onTri={setTri} choisie={choix} nouvelle={nouvelle} onOuvrir={(e) => ouvrir(e.matricule)} vide={vide}
              />
            }
            fiche={(choix === 'nouveau' || choisie) && (
              <FicheEmploye
                key={choix} e={choisie} premier={premier} matricules={matricules} garde={garde}
                onFin={(cle, quoi, nom) => {
                  const avant = choisie
                  fermer(cle)
                  if (quoi === 'cree' && cle) {
                    setNouvelle(cle)
                    message.afficher(`Employé « ${nom} » créé.`)
                  } else if (quoi === 'modifie') message.afficher(`${nom} (${cle}) : modifications enregistrées.`)
                  else if (quoi === 'bascule' && avant) desactive(avant)
                }}
              />
            )}
          />
        </>
      )}
      {garde.dialogue}
      {message.element}
    </section>
  )
}
