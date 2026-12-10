/** Collage depuis Excel dans une grille de saisie. */

/** Espaces insécables (Excel, format français) ramenées à une espace simple. */
export const nettoyer = (s: string) => s.replace(/[   ]/g, ' ').trim()

/**
 * Texte copié depuis Excel (TSV) -> tableau de cellules.
 * Gère \r\n, la ligne vide finale ajoutée par Excel et les cellules entre guillemets (retours à la ligne).
 */
export function lireTSV(texte: string): string[][] {
  const lignes: string[][] = []
  let ligne: string[] = []
  let cell = ''
  let i = 0
  const t = texte.replace(/\r\n?/g, '\n')
  while (i < t.length) {
    const c = t[i]
    if (c === '"' && cell === '') {
      // cellule entre guillemets : jusqu'au guillemet fermant, "" = guillemet littéral
      let j = i + 1
      let v = ''
      while (j < t.length) {
        if (t[j] === '"' && t[j + 1] === '"') { v += '"'; j += 2 } else if (t[j] === '"') { j++; break } else v += t[j++]
      }
      if (j >= t.length || t[j] === '\t' || t[j] === '\n') { cell = v; i = j; continue }
      cell = c // guillemet non fermant : texte littéral
      i++
      continue
    }
    if (c === '\t') { ligne.push(cell); cell = '' } else if (c === '\n') { ligne.push(cell); lignes.push(ligne); ligne = []; cell = '' } else cell += c
    i++
  }
  if (cell !== '' || ligne.length) { ligne.push(cell); lignes.push(ligne) }
  return lignes
}
