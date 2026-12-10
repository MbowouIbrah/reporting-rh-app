import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Services from './Services'
import { erreurApi, monter, type Appel } from './testSupport'

const SERVICES = [
  { id: 10, libelle: 'SAV PL', actif: true, actifs: 6, groupe: 'Equipement', departement: 'Equipement', departement_id: 1, productif: true, alias: [], comptes: ['Chef SAV'] },
  { id: 11, libelle: 'Commerce VN', actif: true, actifs: 3, groupe: 'Equipement', departement: 'Equipement', departement_id: 1, productif: false, alias: [], comptes: [] },
  { id: 12, libelle: 'Motul', actif: true, actifs: 0, groupe: null, departement: null, departement_id: null, productif: false, alias: [], comptes: [] },
]
const DEPARTEMENTS = [{ id: 1, libelle: 'Equipement', actif: true }, { id: 2, libelle: 'Winpart', actif: true }]

const servir = (a: Appel) => {
  if (a.method === 'POST' && a.url.endsWith('/referentiels/departement')) return { id: 7 }
  if (a.method === 'POST' && a.url.endsWith('/referentiels/service')) return { id: 50 }
  if (a.method !== 'GET') return {}
  if (a.url.endsWith('/departement')) return { valeurs: DEPARTEMENTS, alias: [] }
  return { dernier: '2026-02', elements: SERVICES, avis: { sans_service: 3 } }
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])

afterEach(() => vi.restoreAllMocks())

test('services par département avec totaux, productif, avis « sans service »', async () => {
  monter(<Services />, ['referentiel:write', 'saisie:write'], servir, '/admin/services')
  await waitFor(() => expect(document.querySelector('.tableau-squelette')).toBeNull())
  const t = screen.getByRole('table')
  const parent = within(t).getByRole('button', { name: /Equipement \(2\)/ }).closest('tr')!
  expect(parent).toHaveTextContent('1 productif')
  expect(parent).toHaveTextContent('9')
  expect(within(t).getByRole('button', { name: /Sans département \(1\)/ })).toBeInTheDocument()
  expect(screen.getByText(/3 employés n’ont pas de service/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Les rattacher' })).toHaveAttribute('href', '/admin/employes?vue=completer')
})

test('sans droit sur les employés : l’avis informe sans lien', async () => {
  monter(<Services />, ['referentiel:write'], servir, '/admin/services')
  expect(await screen.findByText(/Un compte qui gère les employés peut les rattacher/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Les rattacher' })).not.toBeInTheDocument()
})

test('nouveau service avec un nouveau département', async () => {
  const appels = monter(<Services />, ['referentiel:write'], servir, '/admin/services')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouveau service' }))
  const fiche = screen.getByRole('region', { name: 'Nouveau service' })
  fireEvent.change(within(fiche).getByLabelText('Nom *'), { target: { value: 'Pneumatique' } })
  fireEvent.click(within(fiche).getByRole('button', { name: 'Créer' }))
  expect(await within(fiche).findByRole('alert')).toHaveTextContent('Choisissez le département.')
  await within(fiche).findByRole('option', { name: 'Winpart' })
  fireEvent.change(within(fiche).getByLabelText('Département *'), { target: { value: '+' } })
  fireEvent.click(within(fiche).getByRole('button', { name: 'Créer' }))
  expect(await within(fiche).findByRole('alert')).toHaveTextContent('Indiquez le nom du nouveau département.')
  fireEvent.change(within(fiche).getByLabelText('Nom du nouveau département *'), { target: { value: 'Pneus' } })
  fireEvent.click(within(fiche).getByLabelText(/Service productif/))
  fireEvent.click(within(fiche).getByRole('button', { name: 'Créer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['POST', '/referentiels/departement', { libelle: 'Pneus' }],
    ['POST', '/referentiels/service', { libelle: 'Pneumatique' }],
    ['PUT', '/referentiels/service/50', { productif: true, departement_id: 7 }],
  ]))
  expect(await screen.findByText('Service « Pneumatique » créé.')).toBeInTheDocument()
})

test('fiche : comptes limités cités, désactivation confirmée', async () => {
  const appels = monter(<Services />, ['referentiel:write', 'saisie:write'], servir, '/admin/services')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier SAV PL' }))
  const fiche = screen.getByRole('region', { name: 'SAV PL' })
  expect(within(fiche).getByText('Renommer met à jour les droits de : Chef SAV.')).toBeInTheDocument()
  expect(within(fiche).getByRole('link', { name: 'Voir' })).toHaveAttribute('href', '/admin/employes?service=SAV%20PL')
  fireEvent.click(within(fiche).getByRole('button', { name: 'Désactiver' }))
  const d = screen.getByRole('dialog')
  expect(d).toHaveTextContent('1 compte(s) limité(s) à ce service')
  fireEvent.click(within(d).getByRole('button', { name: 'Désactiver' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/referentiels/service/10', { actif: false }]]))
})

test('échec après la création du département : l’erreur va sous le nom, le nouvel essai ne recrée pas le département', async () => {
  let refus = true
  let deps = DEPARTEMENTS
  const appels = monter(<Services />, ['referentiel:write'], (a) => {
    if (a.method === 'POST' && a.url.endsWith('/referentiels/departement')) {
      deps = [...DEPARTEMENTS, { id: 7, libelle: 'Pneus', actif: true }]
      return { id: 7 }
    }
    if (a.method === 'POST' && a.url.endsWith('/referentiels/service') && refus) {
      refus = false
      return erreurApi(500, 'Le serveur a rencontré une erreur.')
    }
    if (a.method === 'GET' && a.url.endsWith('/departement')) return { valeurs: deps, alias: [] }
    return servir(a)
  }, '/admin/services')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouveau service' }))
  const fiche = screen.getByRole('region', { name: 'Nouveau service' })
  fireEvent.change(within(fiche).getByLabelText('Nom *'), { target: { value: 'Pneumatique' } })
  await within(fiche).findByRole('option', { name: 'Winpart' })
  fireEvent.change(within(fiche).getByLabelText('Département *'), { target: { value: '+' } })
  fireEvent.change(within(fiche).getByLabelText('Nom du nouveau département *'), { target: { value: 'Pneus' } })
  fireEvent.click(within(fiche).getByRole('button', { name: 'Créer' }))
  expect(await within(fiche).findByText('Le serveur a rencontré une erreur.')).toBeInTheDocument()
  expect(within(fiche).queryByText('Un service porte déjà ce nom.')).toBeNull()
  await waitFor(() => expect(within(fiche).getByLabelText('Département *')).toHaveValue('7'))
  fireEvent.click(within(fiche).getByRole('button', { name: 'Créer' }))
  await waitFor(() => expect(ecritures(appels).filter(([, u]) => u === '/referentiels/departement')).toHaveLength(1))
  expect(await screen.findByText('Service « Pneumatique » créé.')).toBeInTheDocument()
  expect(ecritures(appels).at(-1)).toEqual(['PUT', '/referentiels/service/50', { departement_id: 7, productif: false }])
})
