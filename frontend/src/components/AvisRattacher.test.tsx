import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { monter, type Appel } from '../pages/admin/testSupport'
import AvisRattacher from './AvisRattacher'

const servir = (nombre: number, colonnes: string[]) => (a: Appel) =>
  a.url.includes('/a-traiter') ? { annee: 2026, mois: 11, nombre, colonnes } : {}

afterEach(() => vi.restoreAllMocks())

test('colonnes à traiter : avis et lien « Rattacher » vers la Correspondance de la paie', async () => {
  monter(<AvisRattacher />, ['referentiel:write'], servir(2, ['PRIME PANIER', 'INDEMNITE TRANSPORT']))
  const avis = (await screen.findByText(/ne vont dans aucune rubrique/)).closest('p')!
  expect(avis).toHaveTextContent('2 colonnes du fichier de paie ne vont dans aucune rubrique (PRIME PANIER, INDEMNITE TRANSPORT).')
  expect(within(avis).getByRole('link', { name: 'Rattacher' })).toHaveAttribute('href', '/admin/correspondance')
})

test('rien à traiter : pas d’avis', async () => {
  const appels = monter(<AvisRattacher />, ['referentiel:write'], servir(0, []))
  await waitFor(() => expect(appels.some((a) => a.url.includes('/a-traiter'))).toBe(true))
  expect(screen.queryByText(/aucune rubrique/)).toBeNull()
})

test('sans le droit de traiter les colonnes : ni avis ni appel', async () => {
  const appels = monter(<AvisRattacher />, ['saisie:write'], servir(2, ['A', 'B']))
  await new Promise((r) => setTimeout(r, 50))
  expect(appels.some((a) => a.url.includes('/a-traiter'))).toBe(false)
  expect(screen.queryByText(/aucune rubrique/)).toBeNull()
})
