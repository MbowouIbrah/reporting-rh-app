/**
 * Cellule d'un CSV ouvert par Excel. Un texte qui commence par = + - @ tabulation ou retour chariot serait
 * lu comme une formule : une apostrophe le neutralise. Les nombres, même signés et formatés (« +1 234,5 % »,
 * « -3 FCFA »), restent tels quels.
 * Guillemets autour de toute cellule qui contient ; " \r ou \n.
 */
const NOMBRE = /^[+-]?\d[\d \u00a0\u202f]*([.,]\d+)?[ \u00a0\u202f]?(%|pts?|FCFA)?$/

export function celluleCsv(v: string | number | null | undefined): string {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !NOMBRE.test(s)) s = `'${s}`
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
