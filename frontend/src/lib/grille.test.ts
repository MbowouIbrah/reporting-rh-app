import { lireTSV, nettoyer } from './grille'

test('espaces insécables ramenées à une espace simple', () => {
  expect(nettoyer(' 1 000 ')).toBe('1 000')
})

test('TSV Excel : tabulations, \\r\\n, ligne vide finale, cellules entre guillemets', () => {
  expect(lireTSV('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']])
  expect(lireTSV('1 000')).toEqual([['1 000']])
  expect(lireTSV('"x\ny"\t2\n\t3')).toEqual([['x\ny', '2'], ['', '3']])
  expect(lireTSV('"a""b"\tc')).toEqual([['a"b', 'c']])
})
