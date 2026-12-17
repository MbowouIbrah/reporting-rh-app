import { expect, test } from 'vitest'
import { erreurMdp, longueurMdp } from './connexion'

// Mêmes refus que check_password (backend/app/security/passwords.py), dans le même ordre.
test('mot de passe : longueur en caractères, espaces seuls, 72 octets', () => {
  expect(longueurMdp('😀😀😀😀')).toBe(4)
  expect(erreurMdp('court')).toBe('8 caractères minimum.')
  expect(erreurMdp('😀😀😀😀')).toBe('8 caractères minimum.')
  expect(erreurMdp('        ')).toBe('Pas uniquement des espaces.')
  expect(erreurMdp('a'.repeat(72))).toBeNull()
  expect(erreurMdp('a'.repeat(73))).toMatch(/72 octets maximum/)
  expect(erreurMdp('é'.repeat(37))).toMatch(/72 octets maximum/)
  expect(erreurMdp('provisoire1')).toBeNull()
})
