import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import RequireAuth from '../auth/RequireAuth'
import { monter } from '../pages/admin/testSupport'
import EnteteAdmin, { accesAdmin } from './EnteteAdmin'

afterEach(() => vi.restoreAllMocks())

const TOUS = ['saisie:write', 'users:write', 'referentiel:write']

test('fil « Administration › Page ▼ », h1 focalisé et titre de l’onglet', async () => {
  monter(<RequireAuth><EnteteAdmin page="correspondance" phrase="Aide." /></RequireAuth>, TOUS, () => ({}), '/admin/correspondance')
  const fil = await screen.findByRole('navigation', { name: 'Fil d’Ariane' })
  expect(within(fil).getByRole('link', { name: 'Administration' })).toHaveAttribute('href', '/admin')
  expect(within(fil).getByRole('button', { name: /Correspondance de la paie/ })).toHaveAttribute('aria-expanded', 'false')
  const h1 = screen.getByRole('heading', { level: 1, name: 'Correspondance de la paie' })
  expect(h1).toHaveFocus()
  expect(screen.getByText('Aide.')).toBeInTheDocument()
  expect(document.title).toBe('Correspondance de la paie · Administration · Reporting RH')
})

test('le sélecteur liste les pages permises par groupe ; flèches, Échap', async () => {
  monter(<RequireAuth><EnteteAdmin page="employes" /></RequireAuth>, TOUS, () => ({}), '/admin/employes')
  const bouton = await screen.findByRole('button', { name: /Employés/ })
  fireEvent.click(bouton)
  expect(bouton).toHaveAttribute('aria-expanded', 'true')
  const groupes = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
  expect(groupes).toEqual(['Paie et données du mois', 'Personnes et accès', 'Paramétrage'])
  const liens = screen.getAllByRole('link').filter((a) => a.closest('.liste'))
  expect(liens.map((a) => a.getAttribute('href'))).toEqual([
    '/admin/saisie', '/admin/donnees', '/admin/employes', '/admin/utilisateurs',
    '/admin/sites', '/admin/services', '/admin/postes', '/admin/rubriques', '/admin/correspondance',
  ])
  expect(liens[2]).toHaveAttribute('aria-current', 'page')
  expect(liens[0]).toHaveFocus()
  fireEvent.keyDown(liens[0], { key: 'ArrowDown' })
  expect(liens[1]).toHaveFocus()
  fireEvent.keyDown(liens[0], { key: 'ArrowUp' })
  expect(liens[0]).toHaveFocus()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(bouton).toHaveAttribute('aria-expanded', 'false')
  expect(bouton).toHaveFocus()
})

test('droit Référentiels seul : seul le groupe Paramétrage', async () => {
  monter(<RequireAuth><EnteteAdmin page="sites" /></RequireAuth>, ['referentiel:write'], () => ({}), '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: /Sites/ }))
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Paramétrage'])
  expect(screen.queryByRole('link', { name: /Employés/ })).toBeNull()
})

test('l’Administration s’ouvre sur son accueil dès qu’un de ses droits est accordé', () => {
  expect(accesAdmin((p) => p === 'users:write')).toBe('/admin')
  expect(accesAdmin(() => false)).toBeUndefined()
})
