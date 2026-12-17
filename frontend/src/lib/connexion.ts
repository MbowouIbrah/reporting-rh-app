import { ApiError, ErreurReseau } from '../api/client'
/** Longueur minimale d'un mot de passe : même règle que le serveur, qui reste l'autorité. */
export const MDP_MIN = 8
/** Longueur comptée comme le serveur (Python) : en caractères, pas en unités UTF-16 (un émoji vaut 1). */
export const longueurMdp = (pw: string) => [...pw].length
/** Mêmes refus que `check_password` (backend/app/security/passwords.py), message court, ou null. */
export function erreurMdp(pw: string): string | null {
  if (longueurMdp(pw) < MDP_MIN) return `${MDP_MIN} caractères minimum.`
  if (!pw.trim()) return 'Pas uniquement des espaces.'
  if (new TextEncoder().encode(pw).length > 72) return '72 octets maximum : raccourcissez-le (les accents comptent double).'
  return null
}

const PAGES_CONNEXION = ['/login', '/changer-mot-de-passe', '/reinitialiser', '/connexion-rapide']

/**
 * Page d'arrivée demandée, seulement si elle reste dans l'application et n'est pas une page de connexion.
 * Lue comme le navigateur la lit : il retire tabulations et retours à la ligne, et « \\ » vaut « / ».
 */
export function cibleSure(next: string | null) {
  if (!next || !next.startsWith('/')) return '/resume'
  try {
    const base = window.location.origin
    const u = new URL(next, base)
    if (u.origin !== base) return '/resume'
    if (PAGES_CONNEXION.includes(u.pathname.replace(/\/+$/, ''))) return '/resume'
    return u.pathname + u.search + u.hash
  } catch {
    return '/resume'
  }
}

/** Message d'échec d'une page de connexion : dit si le serveur est injoignable ou en panne,
 *  plutôt qu'un « Réessayez » générique. `autre` sert pour toute autre erreur. */
export function messagePanne(err: unknown, autre: string): string {
  if (err instanceof ErreurReseau) return 'Le serveur est injoignable : réseau coupé ou serveur arrêté. Vérifiez votre connexion, puis réessayez dans quelques minutes.'
  if (err instanceof ApiError && err.status >= 500) {
    return `Le serveur a rencontré une erreur (${err.status}). Réessayez dans quelques minutes ; si cela dure, prévenez l’administrateur.`
  }
  return autre
}
