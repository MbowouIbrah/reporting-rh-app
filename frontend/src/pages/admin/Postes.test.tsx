import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Postes from './Postes'
import { monter, type Appel } from './testSupport'

const POSTES = [
  { id: 30, libelle: 'Vendeur', actif: true, actifs: 5, groupe: 'Front office', activite: 'Front office', activite_id: 1, alias: [{ id: 3, alias: 'vendeur pieces' }] },
  { id: 31, libelle: 'Magasinier', actif: true, actifs: 2, groupe: 'Back Office', activite: 'Back Office', activite_id: 2, alias: [] },
  { id: 32, libelle: 'Technicien diagnostic', actif: true, actifs: 3, groupe: null, activite: null, activite_id: null, alias: [] },
  { id: 33, libelle: 'Gestionnaire de stock', actif: true, actifs: 1, groupe: null, activite: null, activite_id: null, alias: [] },
]
const ACTIVITES = [{ id: 2, libelle: 'Back Office', actif: true }, { id: 1, libelle: 'Front office', actif: true }]

const servir = (a: Appel) => {
  if (a.method !== 'GET') return {}
  if (a.url.endsWith('/activite')) return { valeurs: ACTIVITES, alias: [] }
  return { dernier: '2026-02', elements: POSTES, avis: { a_classer: 2 } }
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])

afterEach(() => vi.restoreAllMocks())

test('postes : « Non classés » en tête, puis Front et Back office ; pas de création', async () => {
  monter(<Postes />, ['referentiel:write'], servir, '/admin/postes')
  await waitFor(() => expect(document.querySelector('.tableau-squelette')).toBeNull())
  const t = screen.getByRole('table')
  const groupes = within(t).getAllByRole('button', { name: /\(\d\)$/ }).map((b) => b.textContent?.trim())
  expect(groupes).toEqual(['▾ Non classés (2)', '▾ Front office (1)', '▾ Back Office (1)'])
  expect(within(t).getAllByText('À classer')).toHaveLength(2)
  expect(within(t).getByText('VENDEUR PIECES')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Nouveau/ })).not.toBeInTheDocument()
})

test('« Classer » ouvre le premier poste non classé ; activité obligatoire', async () => {
  const appels = monter(<Postes />, ['referentiel:write'], servir, '/admin/postes')
  expect(await screen.findByText(/2 postes arrivés avec la paie n’ont pas d’activité/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Classer' }))
  const fiche = screen.getByRole('region', { name: 'Gestionnaire de stock' })
  expect(fiche).toHaveTextContent('Non classé · Actif · 1 employés actifs')
  fireEvent.click(within(fiche).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(fiche).findByRole('alert')).toHaveTextContent('Choisissez l’activité du poste.')
  fireEvent.click(await within(fiche).findByLabelText('Back Office'))
  fireEvent.click(within(fiche).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['PUT', '/referentiels/poste/33', { libelle: 'Gestionnaire de stock', activite_id: 2 }],
  ]))
})
