import { useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../api/client'
import {
  EchecFiche, normNom, useActiverOrga, useEnregistrerFiche, useListeOrga,
  type DimOrga, type ElementOrga, type FicheOrga, type ListeOrga as DonneesOrga,
} from '../../api/referentiels'
import { usePeut } from '../../auth/AuthContext'
import EnteteAdmin from '../../components/EnteteAdmin'
import Etat, { etatErreur } from '../../components/Etat'
import { Confirmer } from '../../components/Kit'
import {
  ChampFiche, focusLigne, ListeAdmin, useGardeFiche, useMessage, useSurligne, VoletFiche, ZoneFiche,
  type Colonne, type Tri,
} from '../../components/ListeAdmin'

/* Pages Sites, Services, Postes (maquette « Sites », « Services », « Postes ») : liste courte groupée en lignes
   dépliables, ni cartes ni filtres ; fiche à droite avec les noms du fichier de paie rattachés. */

/** Saisie de la fiche (champs communs + champs propres à la page). */
export interface Saisie {
  libelle: string
  type_site: string
  /** Service : id du département, '+' pour un nouveau, '' à choisir. */
  departement: string
  departementNouveau: string
  productif: boolean
  activite: string
  alias: string[]
}
export type Erreurs = Partial<Record<'libelle' | 'type_site' | 'departement' | 'departementNouveau' | 'activite' | 'alias', string>>

export interface ConfigOrga {
  dim: DimOrga
  page: 'sites' | 'services' | 'postes'
  titre: string
  /** « Site », « Service », « Poste ». */
  type: string
  /** « du site », « du service », « du poste ». */
  du: string
  phrase: string
  /** Bouton « Nouveau … » ; absent : pas de création (les postes naissent de l'import). */
  nouveau?: string
  vide: ReactNode
  groupe: (l: ElementOrga) => string
  ordreGroupes: (d: DonneesOrga) => string[]
  colonnes: Colonne<ElementOrga>[]
  totaux: (ls: ElementOrga[]) => Record<string, ReactNode>
  avis?: (d: DonneesOrga, ouvrir: (l: ElementOrga | 'nouveau', pre?: Partial<Saisie>) => void, ecriture: boolean) => ReactNode
  /** Sous-titre de la fiche d'un élément (avant le lien « Voir » et les comptes). */
  sous: (l: ElementOrga) => string
  /** Paramètre du lien « Voir » vers Employés (`site` / `service`). */
  voir?: 'site' | 'service'
  confirmerDes: (l: ElementOrga) => string | null
  initial: (l: ElementOrga | null) => Partial<Saisie>
  /** Champs propres (après le nom, avant les noms du fichier de paie). */
  champs: (s: Saisie, maj: (p: Partial<Saisie>) => void, e: Erreurs, l: ElementOrga | null) => ReactNode
  valider: (s: Saisie) => Erreurs
  /** Champs envoyés au serveur (hors nom et noms du fichier de paie). */
  envoi: (s: Saisie, l: ElementOrga | null) => Partial<FicheOrga>
  /** « Valeurs de la colonne … rattachées à ce site, en plus de son nom. » */
  aideAlias: string
  /** « Nom » / « Intitulé ». */
  libNom: string
  /** Message quand le nom est vide. */
  nomVide: string
  /** Message quand le nom est déjà pris. */
  nomPris: string
  /** Note sous le nom quand des comptes sont limités à l'élément. */
  noteComptes?: (l: ElementOrga) => string | null
  /** Créé / créée. */
  fem?: boolean
}

const VIDE: Saisie = { libelle: '', type_site: '', departement: '', departementNouveau: '', productif: false, activite: '', alias: [] }

export const statut = (l: ElementOrga) => <span className={`statut ${l.actif ? 'actif' : 'inactif'}`}>{l.actif ? 'Actif' : 'Inactif'}</span>
export const aliasCellule = (l: ElementOrga, seul: string) =>
  l.alias.length
    ? <>{l.alias.map((a, i) => <span key={a.id}>{i > 0 && ' '}<code className="alias">{a.alias.toUpperCase()}</code></span>)}</>
    : <span className="sec-i">{seul}</span>
export const somme = (ls: ElementOrga[]) => ls.reduce((t, l) => t + l.actifs, 0)

const message = (e: unknown) => (e instanceof Error ? e.message : 'Enregistrement impossible.')

export default function ListeOrga({ cfg }: { cfg: ConfigOrga }) {
  const q = useListeOrga(cfg.dim)
  const enregistrer = useEnregistrerFiche()
  const activer = useActiverOrga()
  const peutEmployes = usePeut('saisie:read')
  const ecriture = usePeut('referentiel:write')
  const [tri, setTri] = useState<Tri>({ cle: 'libelle', sens: 1 })
  const [replies, setReplies] = useState<Set<string>>(new Set())
  const [choix, setChoix] = useState<number | 'nouveau' | null>(null)
  const [saisie, setSaisie] = useState<Saisie>(VIDE)
  const [erreurs, setErreurs] = useState<Erreurs>({})
  const [aliasIn, setAliasIn] = useState('')
  const [confirmDes, setConfirmDes] = useState<string | null>(null)
  const [nouvelle, setNouvelle] = useSurligne()
  const garde = useGardeFiche()
  const msg = useMessage()
  const boutonNouveau = useRef<HTMLButtonElement>(null)
  const entree = useRef<HTMLInputElement>(null)

  const d = q.data
  const lignes = d?.elements ?? []
  const choisie = typeof choix === 'number' ? lignes.find((l) => l.id === choix) ?? null : null
  const ouverte = choix === 'nouveau' || !!choisie

  const ouvrir = (l: ElementOrga | 'nouveau', pre?: Partial<Saisie>) =>
    garde.garder(() => {
      const el = l === 'nouveau' ? null : l
      setChoix(el ? el.id : 'nouveau')
      setSaisie({ ...VIDE, libelle: el?.libelle ?? '', alias: el ? el.alias.map((a) => a.alias.toUpperCase()) : [], ...cfg.initial(el), ...pre })
      setErreurs({})
      setAliasIn('')
      setNouvelle(null)
      garde.setModifie(!!pre)
    })
  const fermer = () => {
    const id = choisie?.id
    setChoix(null)
    garde.setModifie(false)
    requestAnimationFrame(() => focusLigne(id ? String(id) : null, boutonNouveau.current))
  }
  const maj = (p: Partial<Saisie>) => {
    setSaisie((s) => ({ ...s, ...p }))
    garde.setModifie(true)
    setErreurs((e) => {
      const n = { ...e }
      for (const k of Object.keys(p) as (keyof Erreurs)[]) delete n[k]
      return n
    })
  }

  // ---- noms du fichier de paie ----
  const ajouterAlias = () => {
    const v = aliasIn.trim().toUpperCase().split(/\s+/).join(' ')
    if (!v) return
    const n = normNom(v)
    const autre = lignes.find((x) => x.id !== choisie?.id && (normNom(x.libelle) === n || x.alias.some((a) => a.alias === n)))
    const err = saisie.alias.some((a) => normNom(a) === n)
      ? 'Ce nom est déjà dans la liste.'
      : normNom(saisie.libelle) === n
        ? `C'est déjà le nom ${cfg.du}.`
        : autre ? `Ce nom est déjà rattaché à ${autre.libelle}.` : null
    if (err) {
      setErreurs((e) => ({ ...e, alias: err }))
      entree.current?.focus()
      return
    }
    maj({ alias: [...saisie.alias, v] })
    setAliasIn('')
    entree.current?.focus()
  }
  const retirerAlias = (i: number, cible: HTMLElement) => {
    const liste = cible.closest('.alias-liste')
    const voisins = liste ? [...liste.querySelectorAll<HTMLButtonElement>('button')] : []
    const suivant = voisins[i + 1] ?? voisins[i - 1] ?? entree.current
    maj({ alias: saisie.alias.filter((_, j) => j !== i) })
    requestAnimationFrame(() => (suivant?.isConnected ? suivant : entree.current)?.focus())
  }

  // ---- enregistrement ----
  const valider = async () => {
    const lib = saisie.libelle.trim()
    const e: Erreurs = { ...cfg.valider(saisie) }
    if (!lib) e.libelle = cfg.nomVide
    else if (lignes.some((x) => x.id !== choisie?.id && normNom(x.libelle) === normNom(lib))) e.libelle = cfg.nomPris
    if (Object.keys(e).length) {
      setErreurs(e)
      return false
    }
    const avant = choisie?.alias ?? []
    const gardes = new Set(saisie.alias.map(normNom))
    const connus = new Set(avant.map((a) => a.alias))
    const fiche: FicheOrga = {
      dim: cfg.dim, id: choisie?.id, libelle: lib, ...cfg.envoi(saisie, choisie),
      aliasRetires: avant.filter((a) => !gardes.has(a.alias)).map((a) => a.id),
      aliasAjoutes: saisie.alias.filter((a) => !connus.has(normNom(a))),
    }
    try {
      const id = await enregistrer.mutateAsync(fiche)
      const nouveau = !choisie
      setChoix(null)
      garde.setModifie(false)
      if (nouveau) {
        setNouvelle(String(id))
        setReplies(new Set())
      }
      requestAnimationFrame(() => focusLigne(String(id), boutonNouveau.current))
      msg.afficher(nouveau ? `${cfg.type} « ${lib} » ${cfg.fem ? 'créée' : 'créé'}.` : `${lib} : modifications enregistrées.`)
      return true
    } catch (err) {
      if (!(err instanceof EchecFiche)) {
        setErreurs({ libelle: message(err) })
        return false
      }
      const doublon = err.cause instanceof ApiError && err.cause.status === 409
      // Nouveau département déjà créé : le nouvel essai le reprend au lieu de le recréer.
      if (err.departementId !== undefined) maj({ departement: String(err.departementId), departementNouveau: '' })
      if (err.etape === 'departement') setErreurs({ departementNouveau: doublon ? 'Un département porte déjà ce nom.' : message(err.cause) })
      else if (err.etape === 'alias') {
        // Élément enregistré, noms du fichier de paie en échec : la fiche reste ouverte sur l'élément.
        if (err.id !== undefined && !choisie) setChoix(err.id)
        setErreurs({ alias: `Noms du fichier de paie non enregistrés : ${message(err.cause)}` })
      } else setErreurs({ libelle: doublon && /libell/i.test(message(err.cause)) ? cfg.nomPris : message(err.cause) })
      return false
    }
  }

  // ---- désactivation (confirmation si des employés y sont rattachés) puis « Annuler » 8 s ----
  const basculer = async (l: ElementOrga) => {
    const actif = !l.actif
    try {
      await activer.mutateAsync({ dim: cfg.dim, id: l.id, actif })
    } catch (err) {
      setErreurs({ libelle: message(err) })
      return
    }
    setChoix(null)
    garde.setModifie(false)
    requestAnimationFrame(() => focusLigne(String(l.id), boutonNouveau.current))
    msg.afficher(`${cfg.type} « ${l.libelle} » ${actif ? (cfg.fem ? 'réactivée' : 'réactivé') : cfg.fem ? 'désactivée' : 'désactivé'}.`, () => {
      activer.mutate({ dim: cfg.dim, id: l.id, actif: !actif })
      requestAnimationFrame(() => focusLigne(String(l.id)))
    })
  }
  const demanderBascule = () => {
    if (!choisie) return
    const txt = choisie.actif ? cfg.confirmerDes(choisie) : null
    if (txt) setConfirmDes(txt)
    else void basculer(choisie)
  }

  const sous = choisie
    ? <>
        {cfg.sous(choisie)}
        {cfg.voir && peutEmployes && choisie.actifs > 0 && (
          <> <Link to={`/admin/employes?${cfg.voir}=${encodeURIComponent(choisie.libelle)}`}>Voir</Link></>
        )}
        {!!choisie.comptes?.length && ` · ${choisie.comptes.length} compte${choisie.comptes.length > 1 ? 's' : ''} limité${choisie.comptes.length > 1 ? 's' : ''} à ce${cfg.fem ? 'tte' : ''} ${cfg.type.toLowerCase()}`}
      </>
    : 'Les champs marqués * sont obligatoires.'
  const note = choisie && cfg.noteComptes?.(choisie)

  const fiche = ouverte && (
    <VoletFiche
      key={String(choix)}
      titre={choisie ? choisie.libelle : `${cfg.nouveau}`}
      sous={sous}
      nouveau={!choisie}
      modifie={garde.modifie}
      envoi={enregistrer.isPending || activer.isPending}
      lecture={!ecriture}
      gauche={ecriture && choisie && (
        <button type="button" className={`bouton ${choisie.actif ? 'bouton-danger' : 'bouton-secondaire'}`} onClick={demanderBascule}>
          {choisie.actif ? 'Désactiver' : 'Réactiver'}
        </button>
      )}
      onAnnuler={() => garde.garder(fermer)}
      onEnregistrer={valider}
    >
      <ChampFiche lib={`${cfg.libNom} *`} erreur={erreurs.libelle}>
        {(p) => <input {...p} value={saisie.libelle} autoComplete="off" onChange={(e) => maj({ libelle: e.target.value })} />}
      </ChampFiche>
      {note && <p className="aide">{note}</p>}
      {cfg.champs(saisie, maj, erreurs, choisie)}
      <fieldset>
        <legend>Noms dans le fichier de paie</legend>
        <p className="aide">{cfg.aideAlias}</p>
        <div className="alias-liste">
          {saisie.alias.length
            ? saisie.alias.map((a, i) => (
                <span key={a} className="alias">
                  {a}
                  <button type="button" aria-label={`Retirer ${a}`} onClick={(e) => retirerAlias(i, e.currentTarget)}>×</button>
                </span>
              ))
            : <span className="sec-i vide">Aucun</span>}
        </div>
        <div className="ajout-alias">
          <input
            ref={entree} aria-label="Nom à ajouter" autoComplete="off" value={aliasIn}
            aria-invalid={erreurs.alias ? true : undefined} aria-describedby={erreurs.alias ? 'f-alias-err' : undefined}
            onChange={(e) => { setAliasIn(e.target.value); setErreurs((x) => ({ ...x, alias: undefined })) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); ajouterAlias() } }}
          />
          <button type="button" className="bouton bouton-secondaire petit" onClick={ajouterAlias}>Ajouter</button>
        </div>
        {erreurs.alias && <p className="err" id="f-alias-err" role="alert">{erreurs.alias}</p>}
      </fieldset>
    </VoletFiche>
  )

  return (
    <section className="page-ecran rapport-excel admin-excel admin-liste">
      <EnteteAdmin
        page={cfg.page} phrase={cfg.phrase}
        droite={ecriture && cfg.nouveau && (
          <button ref={boutonNouveau} type="button" className="bouton bouton-primaire" onClick={() => ouvrir('nouveau')}>{cfg.nouveau}</button>
        )}
      />
      {q.isLoading && <Etat type="chargement" colonnes={cfg.colonnes.map((c) => c.lib)} lignes={6} />}
      {q.isError && <Etat type={etatErreur(q.error)} onRetry={() => q.refetch()} />}
      {d && (
        <>
          {cfg.avis?.(d, ouvrir, ecriture)}
          <ZoneFiche
            fiche={fiche || undefined}
            liste={
              <ListeAdmin
                lecture={!ecriture}
                titre={cfg.titre} lignes={lignes} colonnes={cfg.colonnes} cle={(l) => String(l.id)} nomDe={(l) => l.libelle}
                tri={tri} onTri={setTri} groupe={cfg.groupe} ordreGroupes={cfg.ordreGroupes(d)} depliable
                replies={replies}
                onReplier={(g) => setReplies((s) => {
                  const n = new Set(s)
                  if (!n.delete(g)) n.add(g)
                  return n
                })}
                totaux={cfg.totaux} choisie={choisie ? String(choisie.id) : null} nouvelle={nouvelle}
                onOuvrir={(l) => ouvrir(l)} vide={cfg.vide}
              />
            }
          />
        </>
      )}
      {garde.dialogue}
      <Confirmer
        ouvert={!!confirmDes} titre={choisie ? `Désactiver « ${choisie.libelle} » ?` : 'Désactiver ?'} confirmer="Désactiver"
        onAnnuler={() => setConfirmDes(null)}
        onConfirmer={() => {
          setConfirmDes(null)
          if (choisie) void basculer(choisie)
        }}
      >
        <p>{confirmDes}</p>
      </Confirmer>
      {msg.element}
    </section>
  )
}
