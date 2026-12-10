import { useEffect, useRef, useState, type KeyboardEvent as ToucheReact, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth, usePeut } from '../auth/AuthContext'
import EntetePage, { useTitrePage, type TonStatut } from './EntetePage'

/** Droits qui ouvrent l'Administration : un seul suffit pour l'accueil `/admin`. */
export const DROITS_ADMIN = ['saisie:read', 'users:read', 'referentiel:read']

export const GROUPES_ADMIN = ['Paie et données du mois', 'Personnes et accès', 'Paramétrage'] as const

export type PageAdmin =
  | 'saisie' | 'donnees' | 'employes' | 'utilisateurs'
  | 'sites' | 'services' | 'postes' | 'rubriques' | 'correspondance'

interface DefPage { id: PageAdmin; lib: string; to: string; perm: string; groupe: number }

export const PAGES_ADMIN: DefPage[] = [
  { id: 'saisie', lib: 'Renseigner des données', to: '/admin/saisie', perm: 'saisie:read', groupe: 0 },
  { id: 'donnees', lib: 'Données', to: '/admin/donnees', perm: 'saisie:read', groupe: 0 },
  { id: 'employes', lib: 'Employés', to: '/admin/employes', perm: 'saisie:read', groupe: 1 },
  { id: 'utilisateurs', lib: 'Utilisateurs', to: '/admin/utilisateurs', perm: 'users:read', groupe: 1 },
  { id: 'sites', lib: 'Sites', to: '/admin/sites', perm: 'referentiel:read', groupe: 2 },
  { id: 'services', lib: 'Services', to: '/admin/services', perm: 'referentiel:read', groupe: 2 },
  { id: 'postes', lib: 'Postes', to: '/admin/postes', perm: 'referentiel:read', groupe: 2 },
  { id: 'rubriques', lib: 'Rubriques', to: '/admin/rubriques', perm: 'referentiel:read', groupe: 2 },
  { id: 'correspondance', lib: 'Correspondance de la paie', to: '/admin/correspondance', perm: 'referentiel:read', groupe: 2 },
]

/** Droit d'écriture qui correspond au droit d'ouverture d'une page (`saisie:read` → `saisie:write`). */
export const ecriturePage = (perm: string) => perm.replace(/:read$/, ':write')

/** Accueil de l'Administration si l'un de ses droits est accordé ; sinon l'Administration n'existe pas pour ce compte. */
export const accesAdmin = (can: (perm: string) => boolean) => (DROITS_ADMIN.some(can) ? '/admin' : undefined)

/** `<title>` des pages d'administration : « Page · Administration · Reporting RH ». */
export const useTitreAdmin = (lib?: string) => useTitrePage(lib, 'Administration')

/** Dernier élément du fil « Administration › Page ▼ » : le nom de la page ouvre la liste groupée des autres pages permises. */
function SoeursAdmin({ page }: { page: PageAdmin }) {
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
    <span
      className="soeurs"
      ref={zone}
      onBlur={(e) => { if (!zone.current?.contains(e.relatedTarget as Node)) setOuvert(false) }}
    >
      <button
        ref={bouton}
        type="button"
        className="soeurs-btn"
        aria-current="page"
        aria-expanded={ouvert}
        aria-controls="menu-pages-admin"
        title="Aller à une autre page de l’Administration"
        onClick={() => setOuvert((o) => !o)}
      >
        {courante.lib}<span className="chev" aria-hidden="true">▼</span>
      </button>
      <div className="liste" id="menu-pages-admin" hidden={!ouvert} ref={menu} onKeyDown={fleches}>
        {GROUPES_ADMIN.map((g, gi) => {
          const ps = PAGES_ADMIN.filter((p) => p.groupe === gi && can(p.perm))
          if (!ps.length) return null
          return (
            <div key={g}>
              <h3>{g}</h3>
              {ps.map((p) => (
                <Link key={p.id} to={p.to} aria-current={p.id === page ? 'page' : undefined} onClick={() => setOuvert(false)}>
                  {p.lib}
                </Link>
              ))}
            </div>
          )
        })}
      </div>
    </span>
  )
}

/** En-tête d'une page d'administration : fil « Administration › Page ▼ », titre (même libellé), phrase, actions à droite. */
export default function EnteteAdmin({ page, phrase, droite, statut }: {
  page: PageAdmin; phrase?: ReactNode; droite?: ReactNode; statut?: { ton: TonStatut; lib: string }
}) {
  const { lib, perm } = PAGES_ADMIN.find((p) => p.id === page)!
  const lecture = !usePeut(ecriturePage(perm))
  return (
    <EntetePage
      fil={[{ lib: 'Administration', to: '/admin' }]}
      courante={<SoeursAdmin page={page} />}
      titre={lib}
      statut={lecture ? { ton: 'neutre', lib: 'Consultation seule', aide: 'Vous pouvez consulter cette page sans la modifier.' } : statut}
      meta={phrase}
      actions={droite}
      section="Administration"
    />
  )
}
