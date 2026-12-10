import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Confirmer } from './Kit'

/* Modèle de liste unique des pages d'administration (étude §6.5, maquette « Modèle de liste unique ») :
   cartes-vues, tableau trié par en-tête (groupes dépliables possibles), « Modifier » nommé par ligne,
   volet de fiche à droite (pleine largeur sous 1100 px), garde « Quitter sans enregistrer ? »,
   message en bas d'écran avec « Annuler ». Les styles sont portés par `.admin-liste` (base.css). */


/** Compare deux nombres décimaux écrits en texte (« -12.5 », « 1234.50 »), sans passer par un flottant.
    Texte vide ou non numérique : rangé après les nombres. */
export function cmpDecimal(a: string, b: string): number {
  const re = /^-?\d+(\.\d+)?$/
  const na = re.test(a)
  const nb = re.test(b)
  if (!na || !nb) return na === nb ? a.localeCompare(b, 'fr') : na ? -1 : 1
  const negA = a.startsWith('-')
  const negB = b.startsWith('-')
  if (negA !== negB) return negA ? -1 : 1
  const [ea, da = ''] = (negA ? a.slice(1) : a).split('.')
  const [eb, db = ''] = (negB ? b.slice(1) : b).split('.')
  const ia = ea.replace(/^0+(?=\d)/, '')
  const ib = eb.replace(/^0+(?=\d)/, '')
  const n = Math.max(da.length, db.length)
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)
  // même nombre de chiffres : l'ordre des textes est celui des nombres
  const r = ia.length - ib.length || cmp(ia, ib) || cmp(da.padEnd(n, '0'), db.padEnd(n, '0'))
  return negA ? -r : r
}
export interface Colonne<L> {
  cle: string
  lib: string
  num?: boolean
  /** Valeur de tri (par défaut : la propriété `cle` de la ligne). */
  val?: (l: L) => string | number | null | undefined
  /** Contenu de la cellule (par défaut : la valeur brute). */
  rendu?: (l: L) => ReactNode
}
export interface Tri {
  cle: string
  sens: 1 | -1
}
export interface VueListe {
  id: string
  lib: string
  n: number
  sous: string
  /** Chiffre en orange quand il n'est pas nul (« À compléter »). */
  alerte?: boolean
  /** Carte masquée à 0, sauf si c'est la vue affichée. */
  cacheSiVide?: boolean
}

const brut = (l: unknown, cle: string) => (l as Record<string, unknown>)[cle]

/** Cartes de chiffres servant de vues : un chiffre = ce qu'affiche le clic. */
export function CartesVues({ vues, vue, onVue }: { vues: VueListe[]; vue: string; onVue: (id: string) => void }) {
  return (
    <div className="kpis" role="group" aria-label="Afficher">
      {vues.filter((v) => !(v.cacheSiVide && !v.n && v.id !== vue)).map((v) => (
        <button
          key={v.id} type="button" className={`kpi${v.alerte && v.n ? ' att' : ''}`} aria-pressed={v.id === vue}
          data-vue={v.id} onClick={() => onVue(v.id)}
        >
          <span className="k-lib">{v.lib}</span>
          <span className="k-val">{v.n}</span>
          <span className="k-sous">{v.sous}</span>
        </button>
      ))}
    </div>
  )
}

/** Focus rendu au bouton « Modifier » d'une ligne (ou, à défaut, à l'élément de repli) ; vrai si la ligne est visible. */
export function focusLigne(cle: string | null | undefined, repli?: HTMLElement | null) {
  const b = cle ? document.querySelector<HTMLButtonElement>(`[data-modifier="${CSS.escape(cle)}"]`) : null
  if (b) {
    b.closest('tr')?.scrollIntoView?.({ block: 'nearest' })
    b.focus({ preventScroll: true })
    return true
  }
  repli?.focus()
  return false
}

export function ListeAdmin<L>({
  titre, lignes, colonnes, cle, nomDe, tri, onTri, groupe, ordreGroupes, depliable, replies, onReplier, totaux,
  choisie, nouvelle, onOuvrir, vide, lecture,
}: {
  /** Consultation seule : le bouton de ligne ouvre la fiche en lecture (« Voir »). */
  lecture?: boolean
  /** Légende (lecteurs d'écran) : « Employés, trié par Nom ». */
  titre: string
  lignes: L[]
  colonnes: Colonne<L>[]
  cle: (l: L) => string
  nomDe: (l: L) => string
  tri: Tri
  onTri: (t: Tri) => void
  /** Groupe d'une ligne ; les groupes suivent `ordreGroupes`, puis l'ordre alphabétique. */
  groupe?: (l: L) => string
  ordreGroupes?: string[]
  /** Groupes dépliables (ligne parente + enfants en retrait) ; sinon simple intertitre. */
  depliable?: boolean
  replies?: Set<string>
  onReplier?: (g: string) => void
  /** Cellules de la ligne parente d'un groupe, par clé de colonne. */
  totaux?: (membres: L[]) => Record<string, ReactNode>
  choisie?: string | null
  nouvelle?: string | null
  onOuvrir: (l: L) => void
  /** Message quand la liste est vide (avec ses éventuels boutons). */
  vide: ReactNode
}) {
  if (!lignes.length) return <div className="vide-liste">{vide}</div>
  const col = colonnes.find((c) => c.cle === tri.cle) ?? colonnes[0]
  const valTri = (l: L) => String((col.val ? col.val(l) : brut(l, col.cle)) ?? '')
  // Groupes nommés dans `ordreGroupes` d'abord (dans cet ordre), puis les autres par ordre alphabétique.
  const rangG = (g: string) => {
    const i = (ordreGroupes ?? []).indexOf(g)
    return i < 0 ? Infinity : i
  }
  const cmpG = (a: L, b: L) => {
    const ga = groupe!(a)
    const gb = groupe!(b)
    return rangG(ga) - rangG(gb) || (rangG(ga) === Infinity ? ga.localeCompare(gb, 'fr') : 0)
  }
  const cmpVal = col.num ? (a: string, b: string) => cmpDecimal(a, b) : (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true })
  const triees = [...lignes].sort((a, b) => (groupe ? cmpG(a, b) : 0) || cmpVal(valTri(a), valTri(b)) * tri.sens)

  const corps: ReactNode[] = []
  let dernier: string | null = null
  for (const l of triees) {
    if (groupe) {
      const g = groupe(l)
      if (g !== dernier) {
        dernier = g
        const membres = triees.filter((x) => groupe(x) === g)
        if (depliable) {
          const ferme = !!replies?.has(g)
          const tot = totaux?.(membres) ?? {}
          corps.push(
            <tr key={`g-${g}`} className="g-parent">
              <th scope="rowgroup">
                <button type="button" className="deplier" data-depl={g} aria-expanded={!ferme} onClick={() => onReplier?.(g)}>
                  <span aria-hidden="true">{ferme ? '▸' : '▾'}</span> {g} ({membres.length})
                </button>
              </th>
              {colonnes.slice(1).map((c) => <td key={c.cle} className={c.num ? 'num' : undefined}>{tot[c.cle] ?? ''}</td>)}
              <td />
            </tr>,
          )
        } else {
          corps.push(<tr key={`g-${g}`} className="groupe"><td colSpan={colonnes.length + 1}>{g} ({membres.length})</td></tr>)
        }
      }
      if (depliable && replies?.has(g)) continue
    }
    const id = cle(l)
    const cls = [depliable ? 'enfant' : '', choisie === id ? 'choisie' : '', nouvelle === id ? 'nouvelle' : ''].filter(Boolean).join(' ')
    corps.push(
      // La ligne se clique à la souris ; au clavier, c'est le bouton « Modifier » (« Voir » en consultation) (nommé avec la ligne) qui ouvre la fiche.
      <tr
        key={id} className={cls || undefined} data-id={id}
        onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button, input, select')) onOuvrir(l) }}
      >
        {colonnes.map((c) => (
          <td key={c.cle} className={c.num ? 'num' : undefined}>{c.rendu ? c.rendu(l) : String(brut(l, c.cle) ?? '')}</td>
        ))}
        <td className="col-act">
          <button
            type="button" className="bouton bouton-secondaire petit" data-modifier={id} aria-label={`${lecture ? 'Voir' : 'Modifier'} ${nomDe(l)}`}
            aria-expanded={choisie === id ? true : undefined} onClick={() => onOuvrir(l)}
          >
            {lecture ? 'Voir' : 'Modifier'}
          </button>
        </td>
      </tr>,
    )
  }
  return (
    <table className="dense liste">
      <caption className="sr-only">{`${titre}, trié par ${col.lib}`}</caption>
      <thead>
        <tr>
          {colonnes.map((c) => {
            const actif = tri.cle === c.cle
            return (
              <th key={c.cle} scope="col" className={c.num ? 'num' : 'libelle'} aria-sort={actif ? (tri.sens > 0 ? 'ascending' : 'descending') : undefined}>
                <button type="button" data-tri={c.cle} onClick={() => onTri({ cle: c.cle, sens: actif ? (tri.sens === 1 ? -1 : 1) : 1 })}>
                  {c.lib}<span className="fl" aria-hidden="true">{actif ? (tri.sens > 0 ? '▲' : '▼') : '↕'}</span>
                </button>
              </th>
            )
          })}
          <th scope="col" className="col-act"><span className="sr-only">Action</span></th>
        </tr>
      </thead>
      <tbody>{corps}</tbody>
    </table>
  )
}

/** Liste + volet de fiche côte à côte (le volet passe au-dessus sous 1100 px). */
export function ZoneFiche({ liste, fiche }: { liste: ReactNode; fiche?: ReactNode }) {
  return (
    <div className={`zone${fiche ? ' avec-fiche' : ''}`}>
      <div className="tab-wrap">{liste}</div>
      {fiche}
    </div>
  )
}

/** Volet de fiche : titre, ×, corps (formulaire), pied (action à gauche, « Non enregistré », Annuler, Enregistrer/Créer).
 *  Échap = Annuler ; focus sur le premier champ à l'ouverture ; `onEnregistrer` rend `false` s'il y a des erreurs :
 *  le focus va alors au premier champ en erreur (`aria-invalid`). */
export function VoletFiche({
  titre, sous, nouveau, modifie, envoi, gauche, lecture, onAnnuler, onEnregistrer, onSaisie, children,
}: {
  titre: ReactNode
  sous?: ReactNode
  nouveau?: boolean
  modifie: boolean
  envoi?: boolean
  /** Action du pied à gauche (« Désactiver » / « Réactiver »). */
  gauche?: ReactNode
  /** Consultation seule : champs désactivés, pied réduit à « Fermer ». */
  lecture?: boolean
  onAnnuler: () => void
  onEnregistrer: () => boolean | void | Promise<boolean | void>
  /** Toute saisie dans le formulaire (marque la fiche « Non enregistré »). */
  onSaisie?: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const f = ref.current
    if (!f) return
    f.scrollIntoView?.({ block: 'nearest' })
    f.querySelector<HTMLElement>('.corps input:not([type=hidden]):not([disabled]), .corps select:not([disabled])')?.focus({ preventScroll: true })
  }, [])
  const enregistrer = async () => {
    const ok = await onEnregistrer()
    if (ok === false) {
      requestAnimationFrame(() => {
        const c = ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ;(c?.matches('input, select, textarea') ? c : c?.querySelector<HTMLElement>('input, select'))?.focus()
      })
    }
  }
  return (
    <section
      ref={ref} className="fiche" aria-labelledby="f-titre"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault()
          e.stopPropagation()
          onAnnuler()
        }
      }}
    >
      <header>
        <div>
          <h2 id="f-titre">{titre}</h2>
          {sous && <p>{sous}</p>}
        </div>
        <button type="button" className="fermer" aria-label="Fermer la fiche" onClick={onAnnuler}>×</button>
      </header>
      <form className="corps" noValidate onSubmit={(e) => { e.preventDefault(); if (!lecture) void enregistrer() }} onInput={onSaisie} onChange={onSaisie}>
        {lecture ? <fieldset className="lecture-seule" disabled>{children}</fieldset> : children}
      </form>
      {lecture ? (
        <footer>
          <button type="button" className="bouton bouton-secondaire" onClick={onAnnuler}>Fermer</button>
        </footer>
      ) : (
      <footer>
        {!nouveau && gauche && <span className="gauche">{gauche}</span>}
        {modifie && <span className="modif">Non enregistré</span>}
        <button type="button" className="bouton bouton-secondaire" onClick={onAnnuler} disabled={envoi}>Annuler</button>
        <button type="button" className="bouton bouton-primaire" onClick={() => void enregistrer()} disabled={envoi}>
          {nouveau ? 'Créer' : 'Enregistrer'}
        </button>
      </footer>
      )}
    </section>
  )
}

/** Champ de fiche : libellé au-dessus, contrôle, erreur sous le champ (`role="alert"`). */
export function ChampFiche({ lib, erreur, children }: {
  lib: string
  erreur?: string
  children: (p: { 'aria-invalid'?: true; 'aria-describedby'?: string; id: string }) => ReactNode
}) {
  const id = `f-${lib.replace(/[^a-z0-9]/gi, '').toLowerCase()}`
  return (
    <>
      <label htmlFor={id}>
        {lib}
        {children({ id, ...(erreur ? { 'aria-invalid': true, 'aria-describedby': `${id}-err` } : {}) })}
      </label>
      {erreur && <p className="err" id={`${id}-err`} role="alert">{erreur}</p>}
    </>
  )
}

/** Garde « Quitter sans enregistrer ? » : `garder(suite)` exécute la suite tout de suite si la fiche n'a pas
 *  de modification, sinon après confirmation. */
export function useGardeFiche() {
  const [modifie, setModifie] = useState(false)
  const [attente, setAttente] = useState<(() => void) | null>(null)
  const garder = useCallback((suite: () => void) => {
    if (!modifie) suite()
    else setAttente(() => suite)
  }, [modifie])
  const dialogue = (
    <Confirmer
      ouvert={!!attente} titre="Quitter sans enregistrer ?" confirmer="Quitter sans enregistrer"
      onAnnuler={() => setAttente(null)}
      onConfirmer={() => {
        const s = attente
        setAttente(null)
        setModifie(false)
        s?.()
      }}
    >
      <p>Les modifications de cette fiche seront perdues.</p>
    </Confirmer>
  )
  return { modifie, setModifie, garder, dialogue }
}

/** Ligne créée : surlignée une fois (3 s). */
export function useSurligne() {
  const [cle, setCle] = useState<string | null>(null)
  useEffect(() => {
    if (!cle) return
    const t = setTimeout(() => setCle(null), 3000)
    return () => clearTimeout(t)
  }, [cle])
  return [cle, setCle] as const
}

/** Message en bas d'écran. Avec « Annuler » : le focus va dessus ; Échap ou Tab le referment et rendent le focus
 *  là où il était ; le message reste tant qu'il a le focus ou le survol (8 s sinon, WCAG 2.2.1). */
export function useMessage() {
  const [msg, setMsg] = useState<{ txt: string; annuler?: () => void; n: number } | null>(null)
  const zone = useRef<HTMLDivElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const retour = useRef<Element | null>(null)
  const afficher = useCallback((txt: string, annuler?: () => void) => {
    retour.current = document.activeElement
    setMsg((m) => ({ txt, annuler, n: (m?.n ?? 0) + 1 }))
  }, [])
  useLayoutEffect(() => {
    if (msg?.annuler) bouton.current?.focus()
  }, [msg])
  useEffect(() => {
    if (!msg) return
    let t: ReturnType<typeof setTimeout>
    const armer = () => {
      t = setTimeout(() => (zone.current?.matches(':hover, :focus-within') ? armer() : setMsg(null)), 8000)
    }
    armer()
    return () => clearTimeout(t)
  }, [msg])
  const element = (
    <div ref={zone} className={`toast${msg ? ' vu' : ''}`} role="status" aria-live="polite">
      <span>{msg?.txt}</span>
      {msg?.annuler && (
        <button
          ref={bouton} type="button"
          onClick={() => { const a = msg.annuler; setMsg(null); a?.() }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key === 'Tab') {
              e.preventDefault()
              setMsg(null)
              if (retour.current instanceof HTMLElement && retour.current.isConnected) retour.current.focus()
            }
          }}
        >
          Annuler
        </button>
      )}
    </div>
  )
  return { afficher, element }
}
