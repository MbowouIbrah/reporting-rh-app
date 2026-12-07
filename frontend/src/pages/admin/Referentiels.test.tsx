import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import RequireAuth from '../../auth/RequireAuth'
import Referentiels from './Referentiels'
import { erreurApi, monter, type Appel } from './testSupport'

const SITES = [
  { id: 1, libelle: 'Yaoundé', actif: true, type_site: 'principal' },
  { id: 2, libelle: 'Douala', actif: true, type_site: 'agence' },
]
const SERVICES = [
  { id: 10, libelle: 'SAV PL', actif: false, departement_id: 1 },
  { id: 11, libelle: 'Motul', actif: true, departement_id: null },
]
const DEPARTEMENTS = [{ id: 1, libelle: 'Equipment', actif: true }, { id: 2, libelle: 'Winpart', actif: true }]
const POSTES = [
  { id: 30, libelle: 'Vendeur', actif: true, activite_id: 1 },
  { id: 31, libelle: 'Comptable', actif: true, activite_id: null },
]
const ACTIVITES = [{ id: 1, libelle: 'Front office', actif: true }, { id: 2, libelle: 'Back Office', actif: true }]
const PERMS = ['referentiel:write', 'saisie:write']

const servir = (a: Appel) => {
  if (a.method === 'PUT' && a.url.includes('apercu=true')) return { perimetres_maj: 2, comptes_maj: 1 }
  if (a.method !== 'GET') return {}
  if (a.url.includes('/colonnes/remplissage')) return { annee: 2026, annees: [2026], colonnes: [{ id: 1, libelle: 'Brut Réel', nature: 'paie', unite: 'FCFA', actif: true, moteur: true, valeurs: 6, dernier_mois: 2 }] }
  if (a.url.endsWith('/poste')) return { valeurs: POSTES, alias: [] }
  if (a.url.endsWith('/activite')) return { valeurs: ACTIVITES, alias: [] }
  if (a.url.endsWith('/departement')) return { valeurs: DEPARTEMENTS, alias: [] }
  return { valeurs: a.url.endsWith('/site') ? SITES : SERVICES, alias: [] }
}
const page = <Referentiels page="sites" />
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET')

afterEach(() => vi.restoreAllMocks())

test('deux blocs : sites avec leur type et leur statut, services', async () => {
  monter(page, PERMS, servir)
  const sites = within(await screen.findByRole('region', { name: 'Sites' }))
  expect(await sites.findByRole('row', { name: /Douala/ })).toBeInTheDocument()
  expect(sites.getByLabelText('Type de site de Douala')).toHaveValue('agence')
  expect(sites.getByLabelText('Type de site de Yaoundé')).toHaveValue('principal')
  expect([...(sites.getByLabelText('Type de site de Douala') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Principal', 'Agence', 'Déporté'])
  const services = within(screen.getByRole('region', { name: 'Services' }))
  const ligne = await services.findByRole('row', { name: /SAV PL/ })
  expect(within(ligne).getByText('Inactif')).toBeInTheDocument()
  expect(services.queryByRole('columnheader', { name: 'Type de site' })).toBeNull()
})

test('types de contrat : liste fixe en lecture seule, Stage compris', async () => {
  monter(page, PERMS, servir)
  const bloc = within(await screen.findByRole('region', { name: 'Types de contrat' }))
  expect(bloc.getAllByRole('rowheader').map((c) => c.textContent)).toEqual(['CDI', 'CDD', 'MAD', 'Stage'])
  expect(bloc.queryByRole('button')).toBeNull()
  expect(bloc.queryByRole('textbox')).toBeNull()
})

test('sans droit sur les sites et services : renvoyé au premier onglet d’administration permis', async () => {
  monter(
    <Routes>
      <Route path="/admin/referentiels" element={<RequireAuth perm="referentiel:write"><Referentiels page="sites" /></RequireAuth>} />
      <Route path="/admin" element={<p>Données</p>} />
    </Routes>,
    ['saisie:write'], servir, '/admin/referentiels',
  )
  expect(await screen.findByText('Données')).toBeInTheDocument()
})

test('ajout d’un site : POST /referentiels/site avec le type choisi', async () => {
  const appels = monter(page, PERMS, servir)
  const form = within(await screen.findByRole('form', { name: 'Ajouter un site' }))
  fireEvent.change(form.getByLabelText('Nouveau site'), { target: { value: ' Garoua Nord ' } })
  fireEvent.change(form.getByLabelText('Type de site'), { target: { value: 'deporte' } })
  fireEvent.click(form.getByRole('button', { name: 'Ajouter' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0].url).toMatch(/\/referentiels\/site$/)
  expect(ecritures(appels)[0].body).toEqual({ libelle: 'Garoua Nord', type_site: 'deporte' })
  await waitFor(() => expect(form.getByLabelText('Nouveau site')).toHaveValue(''))
})

test('ajout d’un service : POST /referentiels/service sans type de site', async () => {
  const appels = monter(page, PERMS, servir)
  const form = within(await screen.findByRole('form', { name: 'Ajouter un service' }))
  expect(form.queryByLabelText('Type de site')).toBeNull()
  fireEvent.change(form.getByLabelText('Nouveau service'), { target: { value: 'Qualité' } })
  fireEvent.click(form.getByRole('button', { name: 'Ajouter' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0].url).toMatch(/\/referentiels\/service$/)
  expect(ecritures(appels)[0].body).toEqual({ libelle: 'Qualité' })
})

test('ajout refusé par l’API (libellé existant) : message affiché, champ conservé', async () => {
  monter(page, PERMS, (a) => (a.method === 'POST' ? erreurApi(409, 'Libellé déjà utilisé') : servir(a)))
  const form = within(await screen.findByRole('form', { name: 'Ajouter un site' }))
  fireEvent.change(form.getByLabelText('Nouveau site'), { target: { value: 'Douala' } })
  fireEvent.click(form.getByRole('button', { name: 'Ajouter' }))
  expect(await form.findByRole('alert')).toHaveTextContent('Libellé déjà utilisé')
  expect(form.getByLabelText('Nouveau site')).toHaveValue('Douala')
})

test('ajout sans libellé : champ signalé invalide, aucun appel', async () => {
  const appels = monter(page, PERMS, servir)
  const form = within(await screen.findByRole('form', { name: 'Ajouter un site' }))
  fireEvent.click(form.getByRole('button', { name: 'Ajouter' }))
  expect(await form.findByText('Libellé obligatoire')).toBeInTheDocument()
  expect(form.getByLabelText('Nouveau site')).toHaveAttribute('aria-invalid', 'true')
  expect(ecritures(appels)).toHaveLength(0)
})

test('type de site : PUT /referentiels/site/{id} avec type_site', async () => {
  const appels = monter(page, PERMS, servir)
  fireEvent.change(await screen.findByLabelText('Type de site de Douala'), { target: { value: 'deporte' } })
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0].url).toMatch(/\/referentiels\/site\/2$/)
  expect(ecritures(appels)[0].body).toEqual({ type_site: 'deporte' })
})

test('activation d’un service : PUT {actif}', async () => {
  const appels = monter(page, PERMS, servir)
  fireEvent.click(await screen.findByRole('button', { name: 'Réactiver SAV PL' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0].url).toMatch(/\/referentiels\/service\/10$/)
  expect(ecritures(appels)[0].body).toEqual({ actif: true })
})

test('renommage : aperçu des périmètres mis à jour, puis PUT avec le nouveau libellé', async () => {
  const appels = monter(page, PERMS, servir)
  fireEvent.click(await screen.findByRole('button', { name: 'Renommer Douala' }))
  const champ = screen.getByLabelText('Nouveau libellé de Douala')
  const valider = screen.getByRole('button', { name: 'Renommer' })
  expect(valider).toBeDisabled() // libellé inchangé
  fireEvent.change(champ, { target: { value: 'Douala Port' } })
  expect(await screen.findByText(/2 périmètres et 1 compte mis à jour/)).toHaveTextContent('« Douala » reste reconnu à l’import')
  const apercu = appels.find((a) => a.url.includes('apercu=true'))!
  expect(apercu.url).toMatch(/\/referentiels\/site\/2\?apercu=true$/)
  expect(apercu.body).toEqual({ libelle: 'Douala Port' })
  expect(ecritures(appels).filter((a) => !a.url.includes('apercu'))).toHaveLength(0) // rien d'écrit avant confirmation
  fireEvent.click(valider)
  await waitFor(() => expect(ecritures(appels).filter((a) => !a.url.includes('apercu'))).toHaveLength(1))
  const put = ecritures(appels).find((a) => !a.url.includes('apercu'))!
  expect(put.url).toMatch(/\/referentiels\/site\/2$/)
  expect(put.body).toEqual({ libelle: 'Douala Port' })
})

test('renommage en conflit : l’erreur de l’aperçu est affichée et la confirmation bloquée', async () => {
  monter(page, PERMS, (a) => (a.url.includes('apercu=true') ? erreurApi(409, 'Libellé déjà utilisé') : servir(a)))
  fireEvent.click(await screen.findByRole('button', { name: 'Renommer Douala' }))
  const champ = screen.getByLabelText('Nouveau libellé de Douala')
  fireEvent.change(champ, { target: { value: 'Yaoundé' } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Libellé déjà utilisé')
  expect(champ).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('button', { name: 'Renommer' })).toBeDisabled()
})

test('postes : activité de chaque poste, non classé possible, PUT avec activite_id', async () => {
  const appels = monter(page, PERMS, servir)
  const postes = within(await screen.findByRole('region', { name: 'Postes' }))
  const vendeur = await postes.findByLabelText('Activité de Vendeur')
  await waitFor(() => expect(vendeur).toHaveValue('1'))
  const comptable = postes.getByLabelText('Activité de Comptable')
  expect(comptable).toHaveValue('')
  expect([...(comptable as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Non classé', 'Front office', 'Back Office'])
  fireEvent.change(comptable, { target: { value: '2' } })
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0].url).toMatch(/\/referentiels\/poste\/31$/)
  expect(ecritures(appels)[0].body).toEqual({ activite_id: 2 })
  fireEvent.change(postes.getByLabelText('Activité de Vendeur'), { target: { value: '' } })
  await waitFor(() => expect(ecritures(appels)).toHaveLength(2))
  expect(ecritures(appels)[1].body).toEqual({ activite_id: null })
})

test('départements : liste, ajout et désactivation', async () => {
  const appels = monter(page, PERMS, servir)
  const bloc = within(await screen.findByRole('region', { name: 'Départements' }))
  expect(await bloc.findByRole('row', { name: /Winpart/ })).toBeInTheDocument()
  expect(bloc.queryByRole('columnheader', { name: 'Productif' })).toBeNull()
  fireEvent.change(bloc.getByLabelText('Nouveau département'), { target: { value: ' Lubrifiants ' } })
  fireEvent.click(within(screen.getByRole('form', { name: 'Ajouter un département' })).getByRole('button', { name: 'Ajouter' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0].url).toMatch(/\/referentiels\/departement$/)
  expect(ecritures(appels)[0].body).toEqual({ libelle: 'Lubrifiants' })
  fireEvent.click(bloc.getByRole('button', { name: 'Désactiver Winpart' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(2))
  expect(ecritures(appels)[1].url).toMatch(/\/referentiels\/departement\/2$/)
  expect(ecritures(appels)[1].body).toEqual({ actif: false })
})

test('service : le département se choisit, « Non rattaché » le retire', async () => {
  const appels = monter(page, PERMS, servir)
  const services = within(await screen.findByRole('region', { name: 'Services' }))
  const motul = (await services.findByLabelText('Département de Motul')) as HTMLSelectElement
  expect(motul).toHaveValue('')
  expect([...motul.options].map((o) => o.textContent)).toEqual(['Non rattaché', 'Equipment', 'Winpart'])
  expect(services.getByLabelText('Département de SAV PL')).toHaveValue('1')
  fireEvent.change(motul, { target: { value: '2' } })
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0].url).toMatch(/\/referentiels\/service\/11$/)
  expect(ecritures(appels)[0].body).toEqual({ departement_id: 2 })
  fireEvent.change(services.getByLabelText('Département de SAV PL'), { target: { value: '' } })
  await waitFor(() => expect(ecritures(appels)).toHaveLength(2))
  expect(ecritures(appels)[1].body).toEqual({ departement_id: null })
})

test('R5 : sites rangés par type, avec le nombre de sites de chaque groupe', async () => {
  monter(page, PERMS, servir)
  const sites = within(await screen.findByRole('region', { name: 'Sites' }))
  await sites.findByRole('row', { name: /Douala/ })
  const lignes = sites.getAllByRole('row').map((r) => r.textContent ?? '')
  const i = (t: string) => lignes.findIndex((l) => l.startsWith(t))
  expect(i('Sites principaux (1)')).toBeGreaterThan(-1)
  expect(i('Agences (1)')).toBeGreaterThan(i('Yaoundé'))
  expect(i('Douala')).toBeGreaterThan(i('Agences (1)'))
  expect(i('Sites déportés (0)')).toBeGreaterThan(i('Douala'))
})
