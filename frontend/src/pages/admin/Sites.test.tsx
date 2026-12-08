import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Sites from './Sites'
import { erreurApi, monter, type Appel } from './testSupport'

const SITES = [
  { id: 1, libelle: 'Yaoundé', actif: true, actifs: 12, groupe: 'principal', type_site: 'principal', alias: [], comptes: [] },
  { id: 2, libelle: 'Douala', actif: true, actifs: 4, groupe: 'agence', type_site: 'agence', alias: [{ id: 5, alias: 'cfao douala' }], comptes: ['Chef Douala'] },
  { id: 3, libelle: 'Kribi', actif: false, actifs: 0, groupe: 'deporte', type_site: 'deporte', alias: [], comptes: [] },
]
const LISTE = { dernier: '2026-02', elements: SITES, avis: { etablissements: [{ valeur: 'CFAO EDEA', lignes: 7, lot_id: 9 }] } }
const PERMS = ['referentiel:write', 'saisie:write']

const servir = (a: Appel) => {
  if (a.method === 'POST' && a.url.endsWith('/referentiels/site')) return { id: 40 }
  if (a.method !== 'GET') return {}
  return LISTE
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])

afterEach(() => vi.restoreAllMocks())

test('sites groupés par type, dépliables, avec noms du fichier de paie et statut', async () => {
  monter(<Sites />, PERMS, servir, '/admin/sites')
  await waitFor(() => expect(document.querySelector('.tableau-squelette')).toBeNull())
  const t = screen.getByRole('table')
  expect(within(t).getByRole('button', { name: /Site principal \(1\)/ })).toHaveAttribute('aria-expanded', 'true')
  expect(within(t).getByText('CFAO DOUALA')).toBeInTheDocument()
  expect(within(t).getAllByText('Nom du site seulement')).toHaveLength(2)
  expect(within(t).getByText('Inactif')).toBeInTheDocument()
  fireEvent.click(within(t).getByRole('button', { name: /Agences \(1\)/ }))
  expect(within(t).queryByText('Douala')).not.toBeInTheDocument()
  // avis : établissement de la paie rattaché à aucun site
  expect(screen.getByText(/rattaché à aucun site/)).toHaveTextContent('CFAO EDEA (7 salariés)')
})

test('« Créer le site » depuis l’avis : fiche pré-remplie, type obligatoire, création', async () => {
  const appels = monter(<Sites />, PERMS, servir, '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Créer le site' }))
  const fiche = screen.getByRole('region', { name: 'Nouveau site' })
  expect(within(fiche).getByLabelText('Nom *')).toHaveValue('CFAO EDEA')
  fireEvent.click(within(fiche).getByRole('button', { name: 'Créer' }))
  expect(await within(fiche).findByRole('alert')).toHaveTextContent('Choisissez le type du site.')
  fireEvent.click(within(fiche).getByLabelText('Agence'))
  fireEvent.click(within(fiche).getByRole('button', { name: 'Créer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['POST', '/referentiels/site', { libelle: 'CFAO EDEA', type_site: 'agence' }]]))
  expect(await screen.findByText('Site « CFAO EDEA » créé.')).toBeInTheDocument()
})

test('modifier : noms du fichier de paie ajoutés et retirés, contrôles de nom', async () => {
  const appels = monter(<Sites />, PERMS, servir, '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Douala' }))
  const fiche = screen.getByRole('region', { name: 'Douala' })
  expect(fiche).toHaveTextContent('Agence · Actif · 4 employés actifs Voir · 1 compte limité à ce site')
  expect(within(fiche).getByText(/Renommer met à jour les droits/)).toBeInTheDocument()
  const entree = within(fiche).getByLabelText('Nom à ajouter')
  fireEvent.change(entree, { target: { value: 'yaounde' } })
  fireEvent.keyDown(entree, { key: 'Enter' })
  expect(within(fiche).getByRole('alert')).toHaveTextContent('Ce nom est déjà rattaché à Yaoundé.')
  fireEvent.change(entree, { target: { value: 'cfao  bonabéri' } })
  fireEvent.click(within(fiche).getByRole('button', { name: 'Ajouter' }))
  fireEvent.click(within(fiche).getByRole('button', { name: 'Retirer CFAO DOUALA' }))
  expect(within(fiche).getByText('Non enregistré')).toBeInTheDocument()
  fireEvent.change(within(fiche).getByLabelText('Nom *'), { target: { value: 'kribi' } })
  fireEvent.click(within(fiche).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(fiche).findByRole('alert')).toHaveTextContent('Un site porte déjà ce nom.')
  fireEvent.change(within(fiche).getByLabelText('Nom *'), { target: { value: 'Douala Port' } })
  fireEvent.click(within(fiche).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([
    ['PUT', '/referentiels/site/2', { libelle: 'Douala Port', type_site: 'agence' }],
    ['DELETE', '/referentiels/site/alias/5', undefined],
    ['POST', '/referentiels/site/alias', { alias: 'CFAO BONABÉRI', cible_id: 2 }],
  ]))
  expect(await screen.findByText('Douala Port : modifications enregistrées.')).toBeInTheDocument()
})

test('désactiver : confirmation quand des employés y sont rattachés, puis « Annuler »', async () => {
  const appels = monter(<Sites />, PERMS, servir, '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Yaoundé' }))
  fireEvent.click(screen.getByRole('button', { name: 'Désactiver' }))
  const d = screen.getByRole('dialog', { name: 'Désactiver « Yaoundé » ?' })
  expect(d).toHaveTextContent('12 employés actifs y sont rattachés')
  fireEvent.click(within(d).getByRole('button', { name: 'Désactiver' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/referentiels/site/1', { actif: false }]]))
  expect(await screen.findByText('Site « Yaoundé » désactivé.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(2))
  expect(ecritures(appels)[1]).toEqual(['PUT', '/referentiels/site/1', { actif: true }])
})

test('garde « Quitter sans enregistrer ? » et erreur du serveur sous le nom', async () => {
  monter(<Sites />, PERMS, (a) => (a.method === 'PUT' ? erreurApi(409, 'Libellé déjà utilisé') : servir(a)), '/admin/sites')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Kribi' }))
  const fiche = screen.getByRole('region', { name: 'Kribi' })
  expect(within(fiche).getByRole('button', { name: 'Réactiver' })).toBeInTheDocument()
  fireEvent.change(within(fiche).getByLabelText('Nom *'), { target: { value: 'Kribi Port' } })
  fireEvent.keyDown(within(fiche).getByLabelText('Nom *'), { key: 'Escape' })
  const d = screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })
  fireEvent.click(within(d).getByRole('button', { name: 'Annuler' }))
  fireEvent.click(within(fiche).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(fiche).findByRole('alert')).toHaveTextContent('Un site porte déjà ce nom.')
})
