import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Utilisateurs from './Utilisateurs'
import { erreurApi, monter, type Appel } from './testSupport'

// Toutes les actions du catalogue : peut accorder chaque permission.
const TOUT = [
  'users:write', 'report:read', 'perimetre:read', 'nominatif:read', 'marge:read', 'import:write', 'saisie:write', 'periode:write',
  'report:write', 'referentiel:write', 'perimetre:write', 'audit:read',
]
const ADMIN = ['nominatif', 'marge', 'import', 'saisie', 'referentiel', 'comptes', 'journal', 'consultation']
const portee = (tout: boolean, perimetres: number[] = [], sites: string[] = []) => ({ tout, perimetres, services: [], sites, departements: [] })
const U = (id: number, nom: string, permissions: string[], p: ReturnType<typeof portee>, o: Record<string, unknown> = {}) => ({
  id, nom, email: `u${id}@exemple.invalid`, fonction: '', actif: true, doit_changer_mdp: false, permissions, portee: p, ...o,
})
const COMPTES = [
  U(1, 'Moi Admin', ADMIN, portee(true), { fonction: 'Administratrice RH' }),
  U(2, 'Bob Lecteur', [], portee(false, [10], ['Douala']), { fonction: 'Directeur commercial' }),
  U(4, 'Autre Admin', ADMIN, portee(true)),
]
const PERIMETRES = [
  { id: 10, code: 'EQ', libelle: 'Equipment', regles: [] },
  { id: 11, code: 'WP', libelle: 'Winpart', regles: [] },
]

const servir = (a: Appel) => {
  if (a.method === 'POST') return { ...U(9, String(a.body?.nom), [], portee(false)) }
  if (a.method !== 'GET') return {}
  return a.url.includes('/perimetres') ? PERIMETRES : COMPTES
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const fiche = (nom: string) => screen.getByRole('complementary', { name: nom })
const ouvrir = async (nom: string) => {
  fireEvent.click(await screen.findByRole('button', { name: `Modifier ${nom}` }))
  return fiche(nom)
}

afterEach(() => vi.restoreAllMocks())

test('liste : (vous), modèle déduit des droits, données visibles résumées, recherche', async () => {
  monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  expect(await screen.findByText('Moi Admin (vous)')).toBeInTheDocument()
  expect(screen.getByText('3 comptes')).toBeInTheDocument()
  const bob = screen.getByText('Bob Lecteur').closest('tr')!
  expect(within(bob).getByText('Lecteur de périmètre')).toBeInTheDocument()
  expect(within(bob).getByText('Equipment, Douala')).toBeInTheDocument()
  expect(within(screen.getByText('Autre Admin').closest('tr')!).getByText('Administrateur RH')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Rechercher'), { target: { value: 'commercial' } })
  expect(screen.getByText('1 sur 3 comptes')).toBeInTheDocument()
  expect(screen.queryByText('Autre Admin')).not.toBeInTheDocument()
})

test('création : contrôles, modèle appliqué, droits envoyés', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouveau compte' }))
  const f = fiche('Nouveau compte')
  expect(within(f).getByRole('radio', { name: 'Lecteur de périmètre' })).toBeChecked()
  fireEvent.click(within(f).getByRole('button', { name: 'Créer' }))
  expect(await within(f).findByText('Indiquez le nom.')).toBeInTheDocument()
  expect(within(f).getByText('Adresse e-mail invalide.')).toBeInTheDocument()
  expect(within(f).getByText('8 caractères minimum.')).toBeInTheDocument()
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Zoé Martin' } })
  fireEvent.change(within(f).getByRole('textbox', { name: 'Adresse e-mail' }), { target: { value: 'u2@exemple.invalid' } })
  fireEvent.change(within(f).getByLabelText(/Mot de passe provisoire/), { target: { value: 'provisoire1' } })
  fireEvent.click(within(f).getByRole('radio', { name: 'Lecteur global' }))
  expect(within(f).getByRole('checkbox', { name: 'Tout' })).toBeChecked()
  fireEvent.click(within(f).getByRole('button', { name: 'Créer' }))
  expect(await within(f).findByText('Un compte utilise déjà cette adresse.')).toBeInTheDocument()
  fireEvent.change(within(f).getByRole('textbox', { name: 'Adresse e-mail' }), { target: { value: 'zoe@exemple.invalid' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Créer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['POST', '/users', {
    email: 'zoe@exemple.invalid', nom: 'Zoé Martin', fonction: '', password: 'provisoire1', permissions: ['nominatif', 'marge'], portee: portee(true),
  }]]))
  expect(await screen.findByText('Compte de Zoé Martin créé.')).toBeInTheDocument()
})

test('modification : seuls les champs changés partent', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  fireEvent.change(within(f).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Bob L.' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { nom: 'Bob L.' }]]))
  expect(await screen.findByText('Bob L. : modifications enregistrées.')).toBeInTheDocument()
})

test('données visibles : sans « Tout », permissions qui l’exigent grisées ; restriction directe décochable', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  expect(within(f).getByRole('checkbox', { name: 'Voir le CA et la marge' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Voir les noms et fiches individuelles' })).toBeEnabled()
  expect(within(f).getByRole('checkbox', { name: 'Site Douala' })).toBeChecked()
  fireEvent.click(within(f).getByRole('checkbox', { name: 'Winpart' }))
  fireEvent.click(within(f).getByRole('checkbox', { name: 'Site Douala' }))
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { permissions: [], portee: portee(false, [10, 11]) }]]))
})

test('son propre compte : avis, droits grisés, « Changer mon mot de passe », pas de Désactiver', async () => {
  monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const f = await ouvrir('Moi Admin')
  expect(within(f).getByText(/Vos propres données visibles se modifient/)).toBeInTheDocument()
  expect(within(f).getByRole('checkbox', { name: 'Tout' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Gérer les comptes et les droits' })).toBeDisabled()
  expect(within(f).getByRole('checkbox', { name: 'Compte actif' })).toBeDisabled()
  expect(within(f).getByRole('link', { name: 'Changer mon mot de passe' })).toHaveAttribute('href', '/changer-mot-de-passe?next=/admin/utilisateurs')
  expect(within(f).queryByRole('button', { name: 'Désactiver' })).not.toBeInTheDocument()
  expect(within(f).getByRole('textbox', { name: 'Nom' })).toBeEnabled()
})

test('réinitialiser le mot de passe : champ provisoire contrôlé puis envoyé seul', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  const f = await ouvrir('Bob Lecteur')
  fireEvent.click(within(f).getByRole('button', { name: 'Réinitialiser le mot de passe' }))
  const mdp = within(f).getByLabelText(/Nouveau mot de passe provisoire/)
  fireEvent.change(mdp, { target: { value: 'court' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  expect(await within(f).findByText('8 caractères minimum.')).toBeInTheDocument()
  fireEvent.change(mdp, { target: { value: 'provisoire2' } })
  fireEvent.click(within(f).getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { password: 'provisoire2' }]]))
})

test('désactiver : message avec « Annuler » qui réactive ; refus du serveur affiché', async () => {
  const appels = monter(<Utilisateurs />, TOUT, servir, '/admin/utilisateurs')
  fireEvent.click(within(await ouvrir('Bob Lecteur')).getByRole('button', { name: 'Désactiver' }))
  expect(await screen.findByText('Compte de Bob Lecteur désactivé.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/users/2', { actif: false }], ['PUT', '/users/2', { actif: true }]]))
})

test('refus du serveur : message dans la fiche', async () => {
  monter(<Utilisateurs />, TOUT, (a) => (a.method === 'PUT' ? erreurApi(409, 'Il doit rester au moins un compte actif qui a tous les droits') : servir(a)), '/admin/utilisateurs')
  const f = await ouvrir('Autre Admin')
  fireEvent.click(within(f).getByRole('button', { name: 'Désactiver' }))
  expect(await within(f).findByRole('alert')).toHaveTextContent('Il doit rester au moins un compte actif')
})

test('compte aux droits supérieurs : consultation seule', async () => {
  monter(<Utilisateurs />, ['users:write', 'report:read', 'perimetre:read'], servir, '/admin/utilisateurs')
  const f = await ouvrir('Autre Admin')
  expect(within(f).getByText('Ce compte a des droits que vous n’avez pas : consultation seule.')).toBeInTheDocument()
  expect(within(f).queryByRole('textbox')).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Désactiver' })).not.toBeInTheDocument()
  expect(within(f).queryByRole('button', { name: 'Réinitialiser le mot de passe' })).not.toBeInTheDocument()
})

test('modèle non accordable grisé ; consultation sans droit d’écriture', async () => {
  monter(<Utilisateurs />, ['users:write', 'report:read', 'perimetre:read'], servir, '/admin/utilisateurs')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouveau compte' }))
  const f = fiche('Nouveau compte')
  expect(within(f).getByRole('radio', { name: 'Administrateur RH' })).toBeDisabled()
  expect(within(f).getByRole('radio', { name: 'Lecteur de périmètre' })).toBeEnabled()
})

test('lecture seule : badge, « Voir », pas de « Nouveau compte »', async () => {
  monter(<Utilisateurs />, ['users:read'], servir, '/admin/utilisateurs')
  expect(await screen.findByRole('button', { name: 'Voir Bob Lecteur' })).toBeInTheDocument()
  expect(screen.getByText('Consultation seule')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Nouveau compte' })).not.toBeInTheDocument()
})
