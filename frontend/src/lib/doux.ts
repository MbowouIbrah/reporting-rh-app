import { flushSync } from 'react-dom'

/** Nomme les blocs de l'appli pour la transition (maquette, nommerBlocs l.2789). */
function nommerBlocs() {
  const n: Record<string, number> = {}
  const nommer = (el: HTMLElement, nom: string, cl: string) => {
    el.style.setProperty('view-transition-name', nom)
    el.style.setProperty('view-transition-class', cl)
    el.dataset.vt = ''
  }
  const app = document.querySelector<HTMLElement>('.app')
  if (!app) return
  const barre = app.querySelector<HTMLElement>(':scope > .barre')
  const tiroir = app.querySelector<HTMLElement>(':scope > nav.tiroir.ouvert')
  const ent = app.querySelector<HTMLElement>(':scope > .entete')
  if (barre) nommer(barre, 'b-barre', 'haut')
  if (tiroir) nommer(tiroir, 'b-tiroir', 'tiroir')
  if (ent) nommer(ent, 'b-entete', 'bloc')
  app.querySelectorAll<HTMLElement>('.deroulant').forEach((el) => nommer(el, 'b-pop-' + el.id, 'pop'))
  app.querySelectorAll<HTMLElement>('main > *, main > * > .liste-admin, main > * > .fiche-admin, main .charge > *').forEach((el) => {
    if (el.matches('.charge, script') || el.querySelector(':scope > .liste-admin')) return
    const fiche = el.matches('.fiche-admin')
    const c = el.classList[0] || el.tagName.toLowerCase()
    const k = fiche ? 'fiche' : `${c}-${(n[c] = (n[c] || 0) + 1)}`
    nommer(el, 'b-' + k, fiche ? 'fiche' : 'bloc')
  })
}

let enCours: ViewTransition | null = null

/** Changement doux (maquette, doux() l.2804) : menus, tiroir et blocs glissent au lieu d'être remplacés. */
export function doux(maj: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    maj()
    return
  }
  const h = document.documentElement
  nommerBlocs()
  h.classList.add('vt-doux')
  const vt = (enCours = document.startViewTransition(() => {
    flushSync(maj)
    nommerBlocs()
  }))
  vt.ready.catch(() => {})
  vt.finished.finally(() => {
    if (enCours !== vt) return
    enCours = null
    h.classList.remove('vt-doux')
    document.querySelectorAll<HTMLElement>('[data-vt]').forEach((el) => {
      el.style.removeProperty('view-transition-name')
      el.style.removeProperty('view-transition-class')
      delete el.dataset.vt
    })
  })
}
