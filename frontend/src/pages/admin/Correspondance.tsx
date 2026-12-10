import { usePeut } from '../../auth/AuthContext'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  useColonnesPaie,
  useCreerColonnePaie,
  useModifierColonnePaie,
  useRubriques,
  type ColonnePaie,
  type EtatColonne,
} from '../../api/parametrage'
import EnteteAdmin from '../../components/EnteteAdmin'
import Etat, { etatErreur } from '../../components/Etat'
import { ListeAdmin, VoletFiche, ZoneFiche, focusLigne, useGardeFiche, useMessage, type Colonne, type Tri } from '../../components/ListeAdmin'
import { MOIS, montantExact } from '../../lib/format'

/* Correspondance de la paie (étude §6.6 quater, maquette « Correspondance de la paie ») : vue du fichier de paie,
   où va chaque colonne. Les colonnes viennent du fichier : pas de création. */

const GROUPES: Record<EtatColonne, string> = { a_traiter: 'À traiter', additionnee: 'Additionnées', ignoree: 'Ignorées' }
const ORDRE = ['À traiter', 'Additionnées', 'Ignorées']
const cleDe = (c: ColonnePaie) => (c.id != null ? String(c.id) : `n:${c.colonne}`)
/* Unité de la rubrique ; colonne hors rubrique : unité inconnue, nombre seul (un code ou un nombre
   d'enfants n'est pas un montant). */
const avecUnite = (t: string, unite: string | null) => (unite ? `${montantExact(t)} ${unite}` : montantExact(t))
const montant = (t: string | null, unite: string | null) => (t == null ? <span className="sec-i">—</span> : avecUnite(t, unite))

function Statut({ c }: { c: ColonnePaie }) {
  if (c.etat === 'additionnee') return <span className="statut actif">Additionnée</span>
  if (c.etat === 'ignoree') return <span className="statut inactif">Ignorée</span>
  if (c.rubrique_inactive) return <span className="statut manque">Rubrique désactivée</span>
  return <span className="statut manque">À traiter</span>
}

export default function Correspondance() {
  const q = useColonnesPaie()
  const ecriture = usePeut('referentiel:write')
  const [tri, setTri] = useState<Tri>({ cle: 'colonne', sens: 1 })
  const [replies, setReplies] = useState(() => new Set(['Ignorées']))
  const [choix, setChoix] = useState<string | null>(null)
  const [aRelire, setARelire] = useState(false)
  const garde = useGardeFiche()
  const msg = useMessage()

  const d = q.data
  const nomMois = d?.mois ? MOIS[d.mois - 1].toLowerCase() : null
  const lignes = d?.colonnes ?? []
  const choisie = lignes.find((c) => cleDe(c) === choix) ?? null
  const totalGroupe = (e: EtatColonne) => d?.groupes.find((g) => g.etat === e)?.total ?? null

  const ouvrir = (c: ColonnePaie) =>
    garde.garder(() => {
      garde.setModifie(false)
      setReplies((r) => {
        const s = new Set(r)
        s.delete(GROUPES[c.etat])
        return s
      })
      setChoix(cleDe(c))
    })
  const fermer = (cle: string | null) => {
    garde.setModifie(false)
    setChoix(null)
    requestAnimationFrame(() => focusLigne(cle))
  }

  const colonnes: Colonne<ColonnePaie>[] = [
    { cle: 'colonne', lib: 'Colonne du fichier de paie', rendu: (c) => <code className="alias">{c.colonne}</code> },
    {
      cle: 'rubrique', lib: 'Rubrique', val: (c) => c.rubrique ?? '',
      rendu: (c) => (c.rubrique ? <Link to="/admin/rubriques">{c.rubrique}</Link> : <span className="sec-i">—</span>),
    },
    { cle: 'total', lib: nomMois ? `Total ${nomMois}` : 'Total du mois', num: true, val: (c) => c.total ?? '', rendu: (c) => montant(c.total, c.unite) },
    { cle: 'statut', lib: 'Statut', val: (c) => ORDRE.indexOf(GROUPES[c.etat]), rendu: (c) => <Statut c={c} /> },
  ]

  const premiere = [...lignes].filter((c) => c.etat === 'a_traiter').sort((a, b) => a.colonne.localeCompare(b.colonne, 'fr'))[0]
  const nb = d?.a_traiter.length ?? 0

  return (
    <section className="page-ecran rapport-excel admin-excel admin-liste">
      <EnteteAdmin
        page="correspondance"
        phrase="Colonnes du fichier de paie : celles additionnées dans une rubrique, celles ignorées, celles à traiter."
      />
      {q.isLoading ? (
        <Etat type="chargement" colonnes={['Colonne du fichier de paie', 'Rubrique', 'Total', 'Statut']} lignes={6} />
      ) : q.isError ? (
        <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />
      ) : (
        <>
          {nb > 0 && premiere && (
            <p className="avis avis-ref">
              <span aria-hidden="true">⚠</span>
              <span>
                {nb} {nb > 1 ? 'colonnes' : 'colonne'} du fichier de paie{nomMois ? ` de ${nomMois}` : ''}{' '}
                {nb > 1 ? 'ne sont ni additionnées ni ignorées' : 'n’est ni additionnée ni ignorée'} : leur montant
                n’est compté nulle part.
              </span>
              {ecriture && <button type="button" className="bouton bouton-secondaire petit" onClick={() => ouvrir(premiere)}>Traiter</button>}
            </p>
          )}
          {aRelire && d?.en_attente && (
            <p className="avis avis-ref" role="status">
              <span aria-hidden="true">ⓘ</span>
              <span>
                Le fichier de paie{nomMois ? ` de ${nomMois}` : ''} en attente a été lu avant ce changement : renvoyez-le pour
                qu’il en tienne compte.
              </span>
              <Link className="bouton bouton-secondaire petit" to="/admin/saisie">Renseigner des données</Link>
            </p>
          )}
          <ZoneFiche
            liste={
              <ListeAdmin
                lecture={!ecriture}
                titre="Correspondance de la paie" lignes={lignes} colonnes={colonnes} cle={cleDe} nomDe={(c) => c.colonne}
                tri={tri} onTri={setTri} groupe={(c) => GROUPES[c.etat]} ordreGroupes={ORDRE} depliable replies={replies}
                onReplier={(g) => setReplies((r) => {
                  const s = new Set(r)
                  if (s.has(g)) s.delete(g)
                  else s.add(g)
                  return s
                })}
                totaux={(m) => ({ total: m[0] ? montant(totalGroupe(m[0].etat), 'FCFA') : '' })}
                choisie={choix} onOuvrir={ouvrir}
                vide="Aucune colonne pour l’instant : elles apparaissent avec le premier fichier de paie importé."
              />
            }
            fiche={choisie && (
              <FicheColonne
                key={choix} c={choisie} nomMois={nomMois} modifie={garde.modifie} onSaisie={() => garde.setModifie(true)}
                onAnnuler={() => garde.garder(() => fermer(choix))}
                onEnregistre={(r) => {
                  msg.afficher(`${r.colonne} : modifications enregistrées.`)
                  if (d?.en_attente) setARelire(true)
                  fermer(cleDe(r))
                }}
              />
            )}
          />
        </>
      )}
      {garde.dialogue}
      {msg.element}
    </section>
  )
}

function FicheColonne({ c, nomMois, modifie, onSaisie, onAnnuler, onEnregistre }: {
  c: ColonnePaie
  nomMois: string | null
  modifie: boolean
  onSaisie: () => void
  onAnnuler: () => void
  onEnregistre: (r: ColonnePaie) => void
}) {
  const ecriture = usePeut('referentiel:write')
  const rubriques = useRubriques()
  const creer = useCreerColonnePaie()
  const modifier = useModifierColonnePaie()
  const [que, setQue] = useState<'add' | 'ign' | ''>(c.etat === 'additionnee' ? 'add' : c.etat === 'ignoree' ? 'ign' : '')
  const [rub, setRub] = useState(c.rubrique_id != null ? String(c.rubrique_id) : '')
  const [err, setErr] = useState<{ choix?: string; rub?: string; serveur?: string }>({})
  const options = (rubriques.data?.rubriques ?? [])
    .filter((r) => r.nature === 'paie' && (r.actif || r.id === c.rubrique_id))
    .sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'))
  const envoi = creer.isPending || modifier.isPending

  const enregistrer = async () => {
    const e = !que ? { choix: 'Choisissez quoi faire de cette colonne.' } : que === 'add' && !rub ? { rub: 'Choisissez la rubrique.' } : {}
    setErr(e)
    if (e.choix || e.rub) return false
    const corps = que === 'add' ? { colonne: c.colonne, rubrique_id: Number(rub) } : { colonne: c.colonne, ignoree: true as const }
    try {
      const r = c.id == null ? await creer.mutateAsync(corps) : await modifier.mutateAsync({ id: c.id, ...corps })
      onEnregistre({ ...c, ...r })
    } catch (x) {
      setErr({ serveur: x instanceof Error ? x.message : 'Enregistrement impossible.' })
      return false
    }
  }

  const etat = c.etat === 'additionnee' ? `Additionnée dans « ${c.rubrique} »`
    : c.etat === 'ignoree' ? 'Ignorée'
    : c.rubrique_inactive ? `« ${c.rubrique} » désactivée : comptée nulle part` : 'À traiter'
  const total = c.total == null ? 'absente du dernier fichier' : `${avecUnite(c.total, c.unite)}${nomMois ? ` en ${nomMois}` : ''}`
  return (
    <VoletFiche
      titre={c.colonne} sous={`${etat} · ${total}`} modifie={modifie} envoi={envoi} lecture={!ecriture}
      onAnnuler={onAnnuler} onEnregistrer={enregistrer} onSaisie={onSaisie}
    >
      <fieldset className="choix-cor" id="f-cor" aria-invalid={err.choix ? true : undefined} aria-describedby={err.choix ? 'f-cor-err' : undefined}>
        <legend>Que faire de cette colonne ?</legend>
        <label className="radio">
          <input type="radio" name="tcor" value="add" checked={que === 'add'} onChange={() => { setQue('add'); setErr({}) }} />
          L’additionner dans une rubrique
        </label>
        <label className="sous-champ" htmlFor="f-rub">
          Rubrique
          <select
            id="f-rub" value={rub} aria-invalid={err.rub ? true : undefined} aria-describedby={err.rub ? 'f-rub-err' : undefined}
            onChange={(e) => { setRub(e.target.value); if (e.target.value) setQue('add'); setErr({}) }}
          >
            <option value="">— à choisir —</option>
            {options.map((r) => <option key={r.id} value={r.id}>{r.libelle}{r.actif ? '' : ' (désactivée)'}</option>)}
          </select>
        </label>
        {err.rub && <p className="err" id="f-rub-err" role="alert">{err.rub}</p>}
        <label className="radio">
          <input type="radio" name="tcor" value="ign" checked={que === 'ign'} onChange={() => { setQue('ign'); setErr({}) }} />
          L’ignorer <span className="aide">retenue sur le net, total ou information</span>
        </label>
      </fieldset>
      {err.choix && <p className="err" id="f-cor-err" role="alert">{err.choix}</p>}
      {err.serveur && <p className="err" role="alert">{err.serveur}</p>}
      <p className="aide">Plusieurs colonnes peuvent aller dans la même rubrique. Le choix s’applique aux prochains fichiers de paie reçus ; un fichier déjà en attente doit être renvoyé.</p>
    </VoletFiche>
  )
}
