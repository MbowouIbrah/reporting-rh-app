import { usePeut } from '../../auth/AuthContext'
import { Fragment, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  useActiverRubrique,
  useColonnesPaie,
  useCreerColonnePaie,
  useCreerRubrique,
  useModifierColonnePaie,
  useRetirerColonnePaie,
  useRubriques,
  type GroupeRubrique,
  type LigneRubrique,
  type RubriqueIn,
} from '../../api/parametrage'
import AvisRattacher from '../../components/AvisRattacher'
import EnteteAdmin from '../../components/EnteteAdmin'
import Etat, { etatErreur } from '../../components/Etat'
import { Confirmer } from '../../components/Kit'
import {
  ChampFiche,
  ListeAdmin,
  VoletFiche,
  ZoneFiche,
  focusLigne,
  useGardeFiche,
  useMessage,
  useSurligne,
  type Colonne,
  type Tri,
} from '../../components/ListeAdmin'

/* Rubriques (étude §6.6 ter, maquette « Rubriques ») : rubriques de paie et d'activité groupées par nature, ce qui
   les alimente et ce qui est rempli. Libellé, nature et unité sont fixés à la création. */

const ORDRE: GroupeRubrique[] = ['Paie', 'Résultat financier', 'Résultat d’activité']
const UNITES = { FCFA: 'FCFA', nombre: 'Nombre', jours: 'Jours' } as const
const cleDe = (r: LigneRubrique) => String(r.id)
const normer = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase()

function Statut({ r }: { r: LigneRubrique }) {
  if (!r.actif) return <span className="statut inactif">Inactif</span>
  if (r.jamais_remplie) return <span className="statut manque">Jamais remplie</span>
  return <span className="statut actif">Actif</span>
}
const rangStatut = (r: LigneRubrique) => (!r.actif ? 2 : r.jamais_remplie ? 1 : 0)

export default function Rubriques() {
  const q = useRubriques()
  const ecriture = usePeut('referentiel:write')
  const activer = useActiverRubrique()
  const [tri, setTri] = useState<Tri>({ cle: 'libelle', sens: 1 })
  const [replies, setReplies] = useState(() => new Set<string>())
  const [choix, setChoix] = useState<string | null>(null)
  const [aConfirmer, setAConfirmer] = useState<LigneRubrique | null>(null)
  const [nouvelle, setNouvelle] = useSurligne()
  const garde = useGardeFiche()
  const msg = useMessage()
  const boutonNouveau = useRef<HTMLButtonElement>(null)

  const d = q.data
  const lignes = d?.rubriques ?? []
  const choisie = choix === 'nouveau' ? null : lignes.find((r) => cleDe(r) === choix) ?? null

  const deplier = (g: string) => setReplies((r) => {
    const s = new Set(r)
    s.delete(g)
    return s
  })
  const ouvrir = (cle: string) =>
    garde.garder(() => {
      garde.setModifie(false)
      setNouvelle(null)
      setChoix(cle)
    })
  const fermer = (cle: string | null) => {
    garde.setModifie(false)
    setChoix(null)
    requestAnimationFrame(() => focusLigne(cle, boutonNouveau.current))
  }

  const basculer = async (r: LigneRubrique) => {
    const actif = !r.actif
    await activer.mutateAsync({ id: r.id, actif })
    fermer(cleDe(r))
    msg.afficher(`Rubrique « ${r.libelle} » ${actif ? 'réactivée' : 'désactivée'}.`, () => {
      void activer.mutateAsync({ id: r.id, actif: !actif }).then(() => requestAnimationFrame(() => focusLigne(cleDe(r))))
    })
  }

  const colonnes: Colonne<LigneRubrique>[] = [
    { cle: 'libelle', lib: 'Rubrique', rendu: (r) => <b>{r.libelle}</b> },
    { cle: 'unite', lib: 'Unité', val: (r) => UNITES[r.unite], rendu: (r) => UNITES[r.unite] },
    {
      cle: 'mois', lib: `Mois remplis en ${d?.annee ?? ''}`.trim(), num: true, val: (r) => r.mois_remplis,
      rendu: (r) => `${r.mois_remplis} sur ${d?.mois_annee ?? 0}`,
    },
    {
      cle: 'alias', lib: 'Alimentée par', val: (r) => (r.colonnes_paie == null ? '~' : r.colonnes_paie.join(' ')),
      rendu: (r) => r.colonnes_paie == null
        ? <span className="sec-i">Saisie dans l’application</span>
        : r.colonnes_paie.length
          ? r.colonnes_paie.map((a, i) => <Fragment key={a}>{i ? ' ' : ''}<code className="alias">{a}</code></Fragment>)
          : <span className="statut manque">Aucune colonne de paie</span>,
    },
    { cle: 'statut', lib: 'Statut', val: rangStatut, rendu: (r) => <Statut r={r} /> },
  ]

  return (
    <section className="page-ecran rapport-excel admin-excel admin-liste">
      <EnteteAdmin
        page="rubriques"
        phrase="Rubriques de paie et d’activité suivies dans les rapports : d’où elles viennent, ce qui est rempli."
        droite={ecriture &&
          <button
            ref={boutonNouveau} type="button" className="bouton bouton-primaire" disabled={!d}
            onClick={() => garde.garder(() => { garde.setModifie(false); setNouvelle(null); setChoix('nouveau') })}
          >
            Nouvelle rubrique
          </button>
        }
      />
      {q.isLoading ? (
        <Etat type="chargement" colonnes={['Rubrique', 'Unité', 'Mois remplis', 'Alimentée par', 'Statut']} lignes={6} />
      ) : q.isError ? (
        <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <>
          {lignes.length > 0 && <AvisRattacher page="rubriques" />}
          <ZoneFiche
            liste={
              <ListeAdmin
                lecture={!ecriture}
                titre="Rubriques" lignes={lignes} colonnes={colonnes} cle={cleDe} nomDe={(r) => r.libelle}
                tri={tri} onTri={setTri} groupe={(r) => r.groupe} ordreGroupes={ORDRE} depliable replies={replies}
                onReplier={(g) => setReplies((r) => {
                  const s = new Set(r)
                  if (s.has(g)) s.delete(g)
                  else s.add(g)
                  return s
                })}
                totaux={(m) => {
                  const v = m.filter((r) => r.jamais_remplie).length
                  return { statut: v ? `${v} jamais remplie${v > 1 ? 's' : ''}` : '' }
                }}
                choisie={choix} nouvelle={nouvelle} onOuvrir={(r) => ouvrir(cleDe(r))}
                vide="Aucune rubrique. Créez la première avec « Nouvelle rubrique »."
              />
            }
            fiche={choix === 'nouveau' ? (
              <FicheNouvelle
                lignes={lignes} modifie={garde.modifie} onSaisie={() => garde.setModifie(true)}
                onAnnuler={() => garde.garder(() => fermer(null))}
                onCree={(r) => {
                  deplier(r.groupe)
                  setNouvelle(cleDe(r))
                  fermer(cleDe(r))
                  msg.afficher(`Rubrique « ${r.libelle} » créée.`)
                }}
              />
            ) : choisie && d && (
              <FicheRubrique
                key={choix} r={choisie} annee={d.annee} moisAnnee={d.mois_annee} modifie={garde.modifie}
                onSaisie={() => garde.setModifie(true)}
                onAnnuler={() => garde.garder(() => fermer(choix))}
                onEnregistre={() => {
                  fermer(cleDe(choisie))
                  msg.afficher(`${choisie.libelle} : modifications enregistrées.`)
                }}
                onBasculer={() => garde.garder(() => {
                  if (choisie.actif && !choisie.jamais_remplie) setAConfirmer(choisie)
                  else void basculer(choisie)
                })}
              />
            )}
          />
        </>
      )}
      <Confirmer
        ouvert={!!aConfirmer} titre={`Désactiver « ${aConfirmer?.libelle ?? ''} » ?`} confirmer="Désactiver"
        onAnnuler={() => setAConfirmer(null)}
        onConfirmer={() => {
          const r = aConfirmer
          setAConfirmer(null)
          if (r) void basculer(r)
        }}
      >
        <p>
          {aConfirmer?.mois_remplis ? `Elle a des valeurs sur ${aConfirmer.mois_remplis} mois en ${d?.annee}` : 'Elle a des valeurs les années précédentes'} : elles sont gardées, mais la rubrique
          disparaît de la saisie{aConfirmer?.nature === 'paie' ? ' et ses colonnes de paie ne seront plus additionnées aux prochains imports' : ''}.
        </p>
      </Confirmer>
      {garde.dialogue}
      {msg.element}
    </section>
  )
}

function FicheRubrique({ r, annee, moisAnnee, modifie, onSaisie, onAnnuler, onEnregistre, onBasculer }: {
  r: LigneRubrique
  annee: number
  moisAnnee: number
  modifie: boolean
  onSaisie: () => void
  onAnnuler: () => void
  onEnregistre: () => void
  onBasculer: () => void
}) {
  const colonnesPaie = useColonnesPaie()
  const creer = useCreerColonnePaie()
  const modifier = useModifierColonnePaie()
  const retirer = useRetirerColonnePaie()
  const importee = r.colonnes_paie != null
  const [alias, setAlias] = useState<string[]>(r.colonnes_paie ?? [])
  const [saisie, setSaisie] = useState('')
  const [errAlias, setErrAlias] = useState<string | null>(null)
  const [errServeur, setErrServeur] = useState<string | null>(null)
  const champ = useRef<HTMLInputElement>(null)
  const envoi = creer.isPending || modifier.isPending || retirer.isPending || (importee && colonnesPaie.isPending)
  const connues = colonnesPaie.data?.colonnes ?? []

  const ajouter = () => {
    const v = saisie.replace(/\s+/g, ' ').trim().toUpperCase()
    setErrAlias(null)
    if (!v) return
    const autre = connues.find((c) => normer(c.colonne) === normer(v) && c.rubrique_id != null && c.rubrique_id !== r.id)
    if (alias.some((a) => normer(a) === normer(v))) setErrAlias('Ce nom est déjà dans la liste.')
    else if (autre) setErrAlias(`Cette colonne est déjà additionnée dans « ${autre.rubrique} ».`)
    else {
      setAlias((a) => [...a, v])
      setSaisie('')
      onSaisie()
    }
    champ.current?.focus()
  }
  const enlever = (a: string, i: number) => {
    setAlias((l) => l.filter((x) => x !== a))
    onSaisie()
    requestAnimationFrame(() => {
      const restants = document.querySelectorAll<HTMLButtonElement>('#f-alias .alias button')
      ;(restants[Math.min(i, restants.length - 1)] ?? champ.current)?.focus()
    })
  }

  const enregistrer = async () => {
    if (!importee || !modifie) {
      onEnregistre()
      return
    }
    if (!colonnesPaie.data) {
      // Sans la liste des colonnes, les retraits seraient sautés et les ajouts refusés.
      setErrServeur('Colonnes du fichier de paie non chargées : réessayez dans un instant.')
      return false
    }
    const avant = new Set((r.colonnes_paie ?? []).map(normer))
    const apres = new Set(alias.map(normer))
    setErrServeur(null)
    try {
      for (const c of connues) {
        if (c.rubrique_id === r.id && c.id != null && !apres.has(normer(c.colonne))) await retirer.mutateAsync(c.id)
      }
      for (const a of alias) {
        if (avant.has(normer(a))) continue
        const c = connues.find((x) => normer(x.colonne) === normer(a) && x.id != null)
        if (c?.id != null) await modifier.mutateAsync({ id: c.id, colonne: c.colonne, rubrique_id: r.id })
        else await creer.mutateAsync({ colonne: a, rubrique_id: r.id })
      }
      onEnregistre()
    } catch (x) {
      setErrServeur(x instanceof Error ? x.message : 'Enregistrement impossible.')
      return false
    }
  }

  const ecriture = usePeut('referentiel:write')
  const statut = !r.actif ? 'Inactif' : r.jamais_remplie ? 'Jamais remplie' : 'Actif'
  const gauche = r.moteur
    ? <span className="sec-i verrou">Utilisée par les indicateurs : ne peut pas être désactivée.</span>
    : (
      <button type="button" className={`bouton ${r.actif ? 'bouton-danger' : 'bouton-secondaire'}`} onClick={onBasculer} disabled={envoi}>
        {r.actif ? 'Désactiver' : 'Réactiver'}
      </button>
    )
  return (
    <VoletFiche
      titre={r.libelle} sous={`${r.groupe} · ${UNITES[r.unite]} · ${statut}`} modifie={modifie} envoi={envoi}
      gauche={ecriture && gauche} lecture={!ecriture} onAnnuler={onAnnuler} onEnregistrer={enregistrer} onSaisie={onSaisie}
    >
      <fieldset>
        <legend>Remplissage en {annee}</legend>
        <p className="aide">
          {r.mois_remplis} mois sur {moisAnnee}. Libellé, nature et unité sont fixés à la création ; l’ordre des rubriques
          se règle dans la feuille Données.
        </p>
      </fieldset>
      {importee ? (
        <fieldset>
          <legend>Colonnes du fichier de paie additionnées</legend>
          <div className="alias-liste" id="f-alias">
            {alias.length
              ? alias.map((a, i) => (
                <span key={a} className="alias">
                  {a}
                  <button type="button" aria-label={`Retirer ${a}`} onClick={() => enlever(a, i)}>×</button>
                </span>
              ))
              : <span className="sec-i">Aucune</span>}
          </div>
          <div className="ajout-alias">
            <input
              ref={champ} aria-label="Colonne de paie à ajouter" autoComplete="off" value={saisie}
              aria-invalid={errAlias ? true : undefined} aria-describedby={errAlias ? 'f-alias-err' : undefined}
              onChange={(e) => { setSaisie(e.target.value); setErrAlias(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouter() } }}
            />
            <button type="button" className="bouton bouton-secondaire petit" onClick={ajouter}>Ajouter</button>
          </div>
          {errAlias && <p className="err" id="f-alias-err" role="alert">{errAlias}</p>}
        </fieldset>
      ) : (
        <p className="aide">Renseignée chaque mois dans <Link to="/admin/saisie">Renseigner des données</Link>.</p>
      )}
      {errServeur && <p className="err" role="alert">{errServeur}</p>}
    </VoletFiche>
  )
}

const NATURES: { lib: GroupeRubrique; nature: RubriqueIn['nature'] }[] = [
  { lib: 'Paie', nature: 'paie' },
  { lib: 'Résultat financier', nature: 'activite' },
  { lib: 'Résultat d’activité', nature: 'activite' },
]

function FicheNouvelle({ lignes, modifie, onSaisie, onAnnuler, onCree }: {
  lignes: LigneRubrique[]
  modifie: boolean
  onSaisie: () => void
  onAnnuler: () => void
  onCree: (r: LigneRubrique) => void
}) {
  const creer = useCreerRubrique()
  const [libelle, setLibelle] = useState('')
  const [nature, setNature] = useState<GroupeRubrique | ''>('')
  const [unite, setUnite] = useState<RubriqueIn['unite'] | ''>('')
  const [err, setErr] = useState<{ lib?: string; nat?: string; uni?: string; serveur?: string }>({})

  const enregistrer = async () => {
    const l = libelle.trim()
    const e: typeof err = {}
    if (!l) e.lib = 'Indiquez le libellé de la rubrique.'
    else if (lignes.some((x) => x.libelle.toLowerCase() === l.toLowerCase())) e.lib = 'Une rubrique porte déjà ce libellé.'
    if (!nature) e.nat = 'Choisissez la nature.'
    if (!unite) e.uni = 'Choisissez l’unité.'
    else if (nature === 'Paie' && unite === 'nombre') e.uni = 'Une rubrique de paie est en FCFA ou en jours.'
    else if (nature === 'Résultat financier' && unite !== 'FCFA') e.uni = 'Un résultat financier est en FCFA.'
    else if (nature === 'Résultat d’activité' && unite === 'FCFA') e.uni = 'Un résultat d’activité est en nombre ou en jours.'
    setErr(e)
    if (e.lib || e.nat || e.uni) return false
    try {
      const r = await creer.mutateAsync({ libelle: l, unite: unite as RubriqueIn['unite'], nature: NATURES.find((n) => n.lib === nature)!.nature })
      onCree({ ...r, groupe: nature as GroupeRubrique, mois_remplis: 0, colonnes_paie: nature === 'Paie' ? [] : null, jamais_remplie: true })
    } catch (x) {
      setErr({ serveur: x instanceof Error ? x.message : 'Création impossible.' })
      return false
    }
  }

  return (
    <VoletFiche
      titre="Nouvelle rubrique" sous="Libellé, nature et unité ne pourront plus être changés." nouveau
      modifie={modifie} envoi={creer.isPending} onAnnuler={onAnnuler} onEnregistrer={enregistrer} onSaisie={onSaisie}
    >
      <ChampFiche lib="Libellé *" erreur={err.lib}>
        {(p) => <input {...p} autoComplete="off" value={libelle} onChange={(e) => { setLibelle(e.target.value); setErr((x) => ({ ...x, lib: undefined })) }} />}
      </ChampFiche>
      <fieldset className="radios" id="f-nat" aria-invalid={err.nat ? true : undefined} aria-describedby={err.nat ? 'f-nat-err' : undefined}>
        <legend>Nature *</legend>
        {NATURES.map((n) => (
          <label key={n.lib} className="radio">
            <input type="radio" name="tnat" value={n.lib} checked={nature === n.lib} onChange={() => { setNature(n.lib); setErr((x) => ({ ...x, nat: undefined, uni: undefined })) }} />
            {n.lib}
          </label>
        ))}
      </fieldset>
      {err.nat && <p className="err" id="f-nat-err" role="alert">{err.nat}</p>}
      <fieldset className="radios" id="f-uni" aria-invalid={err.uni ? true : undefined} aria-describedby={err.uni ? 'f-uni-err' : undefined}>
        <legend>Unité *</legend>
        {(Object.keys(UNITES) as RubriqueIn['unite'][]).map((u) => (
          <label key={u} className="radio">
            <input type="radio" name="tuni" value={u} checked={unite === u} onChange={() => { setUnite(u); setErr((x) => ({ ...x, uni: undefined })) }} />
            {UNITES[u]}
          </label>
        ))}
      </fieldset>
      {err.uni && <p className="err" id="f-uni-err" role="alert">{err.uni}</p>}
      {err.serveur && <p className="err" role="alert">{err.serveur}</p>}
      <p className="aide">Une rubrique de paie se remplit à l’import : rattachez-lui ensuite ses colonnes du fichier de paie.</p>
    </VoletFiche>
  )
}
