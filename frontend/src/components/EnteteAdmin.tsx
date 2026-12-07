import { useEffect, useRef, useState, type KeyboardEvent as ToucheReact, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

/** Droits qui ouvrent l'Administration : un seul suffit pour l'accueil `/admin`. */
export const DROITS_ADMIN = ['saisie:write', 'users:write', 'referentiel:write']

export const GROUPES_ADMIN = ['Paie et données du mois', 'Personnes et accès', 'Paramétrage'] as const

export type PageAdmin =
  | 'saisie' | 'donnees' | 'employes' | 'utilisateurs'
  | 'sites' | 'services' | 'postes' | 'rubriques' | 'correspondance'

interface DefPage { id: PageAdmin; lib: string; to: string; perm: string; groupe: number }

export const PAGES_ADMIN: DefPage[] = [
  { id: 'saisie', lib: 'Renseigner des données', to: '/admin/saisie', perm: 'saisie:write', groupe: 0 },
  { id: 'donnees', lib: 'Données', to: '/admin/donnees', perm: 'saisie:write', groupe: 0 },
  { id: 'employes', lib: 'Employés', to: '/admin/employes', perm: 'saisie:write', groupe: 1 },
  { id: 'utilisateurs', lib: 'Utilisateurs', to: '/admin/utilisateurs', perm: 'users:write', groupe: 1 },
  { id: 'sites', lib: 'Sites', to: '/admin/sites', perm: 'referentiel:write', groupe: 2 },
  { id: 'services', lib: 'Services', to: '/admin/services', perm: 'referentiel:write', groupe: 2 },
  { id: 'postes', lib: 'Postes', to: '/admin/postes', perm: 'referentiel:write', groupe: 2 },
  { id: 'rubriques', lib: 'Rubriques', to: '/admin/rubriques', perm: 'referentiel:write', groupe: 2 },
  { id: 'correspondance', lib: 'Correspondance de la paie', to: '/admin/correspondance', perm: 'referentiel:write', groupe: 2 },
]

/** Accueil de l'Administration si l'un de ses droits est accordé ; sinon l'Administration n'existe pas pour ce compte. */
export const accesAdmin = (can: (perm: string) => boolean) => (DROITS_ADMIN.some(can) ? '/admin' : undefined)

/** `<title>` des pages d'administration : « Page · Administration · Reporting RH ». */
export function useTitreAdmin(lib?: string) {
  useEffect(() => {
    const avant = document.title
    document.title = `${lib ? `${lib} · ` : ''}Administration · Reporting RH`
    return () => { document.title = avant }
  }, [lib])
}

/** Fil d'Ariane « Administration › Page ▾ » : le nom de la page ouvre la liste groupée des autres pages permises. */
export function FilAdmin({ page }: { page: PageAdmin }) {
  const { can } = useAuth()
  const [ouvert, setOuvert] = useState(false)
  const zone = useRef<HTMLElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const courante = PAGES_ADMIN.find((p) => p.id === page)!

  useEffect(() => {
    if (!ouvert) return
    menu.current?.querySelector('a')?.focus()
    const clic = (e: MouseEvent) => { if (!zone.current?.contains(e.target as Node)) setOuvert(false) }
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOuvert(false); bouton.current?.focus() } }
    document.addEventListener('click', clic)
    document.addEventListener('keydown', echap)
    return () => { document.removeEventListener('click', clic); document.removeEventListener('keydown', echap) }
  }, [ouvert])

  const fleches = (e: ToucheReact) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const liens = [...(menu.current?.querySelectorAll('a') ?? [])]
    const i = liens.indexOf(document.activeElement as HTMLAnchorElement)
    const n = liens.length
    liens[(e.key === 'ArrowDown' ? i + 1 : i - 1 + n) % n]?.focus()
  }

  return (
    <nav
      className="fil"
      aria-label="Fil d’Ariane"
      ref={zone}
      onBlur={(e) => { if (!zone.current?.contains(e.relatedTarget as Node)) setOuvert(false) }}
    >
      <Link to="/admin">Administration</Link>
      <span className="sep" aria-hidden="true">›</span>
      <button
        ref={bouton}
        type="button"
        className="selecteur"
        aria-expanded={ouvert}
        aria-controls="menu-pages-admin"
        onClick={() => setOuvert((o) => !o)}
      >
        {courante.lib} <span aria-hidden="true">▾</span>
      </button>
      <div className="menu-pages" id="menu-pages-admin" hidden={!ouvert} ref={menu} onKeyDown={fleches}>
        <div className="groupes">
          {GROUPES_ADMIN.map((g, gi) => {
            const ps = PAGES_ADMIN.filter((p) => p.groupe === gi && can(p.perm))
            if (!ps.length) return null
            return (
              <div className="groupe-pages" key={g}>
                <h3>{g}</h3>
                {ps.map((p) => (
                  <Link key={p.id} to={p.to} aria-current={p.id === page ? 'page' : undefined} onClick={() => setOuvert(false)}>
                    <b>{p.lib}</b><span className="chev" aria-hidden="true">›</span>
                  </Link>
                ))}
              </div>
            )
          })}
        </div>
      </div>
    </nav>
  )
}

/** En-tête d'une page d'administration : fil d'Ariane, titre (même libellé que le sélecteur), phrase, actions à droite. */
export default function EnteteAdmin({ page, phrase, droite }: { page: PageAdmin; phrase?: ReactNode; droite?: ReactNode }) {
  const lib = PAGES_ADMIN.find((p) => p.id === page)!.lib
  useTitreAdmin(lib)
  return (
    <>
      <FilAdmin page={page} />
      <header className="admin-entete">
        <div>
          <h1 className="bandeau-titre">{lib.toUpperCase()}</h1>
          {phrase && <p>{phrase}</p>}
        </div>
        {droite && <div className="droite">{droite}</div>}
      </header>
    </>
  )
}
