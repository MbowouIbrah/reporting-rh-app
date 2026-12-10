import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import RequireAuth from '../../auth/RequireAuth'
import Employes from './Employes'
import { erreurApi, monter, type Appel } from './testSupport'

const fiche = { poste: null, type_contrat: 'CDI', activite: null, site: 'Douala', departement: null, arrivees: 0, departs: 0, jamais_paye: false, derniere_paie: '2026-02' }
const ANN = { ...fiche, id: 1, matricule: 'E1', nom: 'Ann', poste: 'Chef atelier', service: 'SAV PL', departement: 'Après-vente', actif: true, paye_fin: true, present: true, depuis: '2026-01' }
const ELODIE = { ...fiche, id: 2, matricule: 'E2', nom: 'Élodie', service: null, actif: true, paye_fin: true, present: true, depuis: '2026-02', arrivees: 1 }
const BOB = { ...fiche, id: 3, matricule: 'E3', nom: 'Bob', service: 'SAV PL', actif: true, paye_fin: false, present: false, depuis: null, derniere_paie: '2026-01', departs: 1 }
const PRESENCE = {
  du: '2026-01', au: '2026-02', premier: '2026-01', dernier: '2026-02',
  compteurs: { tous: 3, actifs: 2, completer: 1, departs: 1, arrivees: 1 },
  employes: [ANN, ELODIE, BOB],
  noms: [
    { matricule: 'E1', nom: 'Ann', dans_periode: true }, { matricule: 'E2', nom: 'Élodie', dans_periode: true },
    { matricule: 'E3', nom: 'Bob', dans_periode: true }, { matricule: 'E9', nom: 'Zed', dans_periode: false },
  ],
}
const LISTES = { poste: ['Chef atelier', 'Mécanicien'], type_contrat: ['CDD', 'CDI'], activite: ['SAV'], site: ['Douala'], service: ['SAV PL'] }
const PERMS = ['saisie:write']

const servir = (a: Appel) => {
  if (a.method !== 'GET') return {}
  return a.url.endsWith('/salaries/listes') ? LISTES : PRESENCE
}
const page = <Employes />
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET').map((a) => [a.method, a.url.replace(/.*\/api\/v1/, ''), a.body])
const noms = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1].querySelector('b')?.textContent)

afterEach(() => vi.restoreAllMocks())

test('vue « Actifs » par défaut, cartes-vues, présence et service manquant', async () => {
  monter(page, PERMS, servir, '/admin/employes')
  await screen.findByRole('row', { name: /Ann/ })
  expect(screen.getByRole('button', { name: /^Actifs/ })).toHaveAttribute('aria-pressed', 'true')
  expect(noms()).toEqual(['Ann', 'Élodie'])
  expect(screen.getByText('2 employés')).toBeInTheDocument()
  const ann = screen.getByRole('row', { name: /Ann/ })
  expect(ann).toHaveTextContent('Depuis janv. 2026ou avant (début des données)')
  expect(ann).toHaveTextContent('SAV PLAprès-vente')
  const elodie = screen.getByRole('row', { name: /Élodie/ })
  expect(within(elodie).getByText('⚠ Sans service')).toBeInTheDocument()
  expect(elodie).toHaveTextContent('arrivé sur la période')
  // « À compléter » en orange quand il n'est pas nul
  expect(screen.getByRole('button', { name: /^À compléter/ })).toHaveClass('att')
  fireEvent.click(screen.getByRole('button', { name: /^Départs/ }))
  expect(noms()).toEqual(['Bob'])
  expect(screen.getByRole('row', { name: /Bob/ })).toHaveTextContent('Parti après janv. 2026')
  expect(screen.getByRole('button', { name: /^Départs/ })).toHaveAttribute('aria-pressed', 'true')
})

test('tri par en-tête : aria-sort et sens inversé au second clic', async () => {
  monter(page, PERMS, servir, '/admin/employes')
  await screen.findByRole('row', { name: /Ann/ })
  const t = screen.getByRole('table')
  expect(within(t).getByRole('columnheader', { name: 'Nom' })).toHaveAttribute('aria-sort', 'ascending')
  fireEvent.click(within(t).getByRole('button', { name: 'Nom' }))
  expect(within(t).getByRole('columnheader', { name: 'Nom' })).toHaveAttribute('aria-sort', 'descending')
  expect(noms()).toEqual(['Élodie', 'Ann'])
  fireEvent.click(within(t).getByRole('button', { name: 'Matricule' }))
  expect(within(t).getByRole('columnheader', { name: 'Matricule' })).toHaveAttribute('aria-sort', 'ascending')
  expect(within(t).getByRole('columnheader', { name: 'Nom' })).not.toHaveAttribute('aria-sort')
})

test('employé hors période : période étendue à toutes les données et vue « Tous »', async () => {
  const appels = monter(page, PERMS, servir, '/admin/employes')
  await screen.findByRole('row', { name: /Ann/ })
  const champ = screen.getByRole('combobox', { name: 'Employé' })
  fireEvent.click(champ)
  // proposé seulement à la recherche
  expect(screen.queryByRole('option', { name: /Zed/ })).toBeNull()
  fireEvent.change(champ, { target: { value: 'zed' } })
  fireEvent.click(screen.getByRole('option', { name: /Zed.*hors période/ }))
  await waitFor(() => expect(appels.some((a) => /presence\?du=2026-01&au=2026-02&matricule=E9/.test(a.url))).toBe(true))
  expect(screen.getByRole('button', { name: /^Tous/ })).toHaveAttribute('aria-pressed', 'true')
})

test('sans le droit de saisie : renvoyé au Résumé', async () => {
  monter(
    <Routes>
      <Route path="/admin/employes" element={<RequireAuth perm="saisie:write"><Employes /></RequireAuth>} />
      <Route path="/resume" element={<p>Accueil</p>} />
    </Routes>,
    ['nominatif:read'], servir, '/admin/employes',
  )
  expect(await screen.findByText('Accueil')).toBeInTheDocument()
})

test('création : contrôles (obligatoires, matricule pris), puis POST /salaries', async () => {
  const appels = monter(page, PERMS, servir, '/admin/employes')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouvel employé' }))
  const f = within(screen.getByRole('region', { name: 'Nouvel employé' }))
  fireEvent.click(f.getByRole('button', { name: 'Créer' }))
  expect(await f.findByText('Indiquez le matricule.')).toBeInTheDocument()
  expect(f.getByText('Indiquez le nom et le prénom.')).toBeInTheDocument()
  expect(f.getByText(/Choisissez le service/)).toBeInTheDocument()
  expect(f.getByLabelText('Matricule *')).toHaveAttribute('aria-invalid', 'true')
  await waitFor(() => expect(f.getByLabelText('Matricule *')).toHaveFocus())
  fireEvent.change(f.getByLabelText('Matricule *'), { target: { value: ' e9 ' } })
  fireEvent.change(f.getByLabelText('Nom et prénom *'), { target: { value: 'Zoé' } })
  await waitFor(() => expect(f.getByRole('option', { name: 'Mécanicien' })).toBeInTheDocument())
  fireEvent.change(f.getByLabelText(/^Service \*/), { target: { value: 'SAV PL' } })
  fireEvent.change(f.getByLabelText(/^Poste \*/), { target: { value: 'Mécanicien' } })
  fireEvent.click(f.getByRole('button', { name: 'Créer' }))
  expect(await f.findByText('Le matricule E9 est déjà celui de Zed.')).toBeInTheDocument()
  fireEvent.change(f.getByLabelText('Matricule *'), { target: { value: ' e7 ' } })
  fireEvent.click(f.getByRole('button', { name: 'Créer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['POST', '/salaries', {
    matricule: 'E7', nom: 'Zoé', poste: 'Mécanicien', type_contrat: 'CDI', activite: null, site: null, service: 'SAV PL', actif: true,
  }]]))
  expect(await screen.findByText('Employé « Zoé » créé.')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Nouvel employé' })).toBeNull()
})

test('création refusée par l’API : le message est affiché, la fiche reste ouverte', async () => {
  monter(page, PERMS, (a) => (a.method === 'POST' ? erreurApi(409, 'Matricule déjà existant') : servir(a)), '/admin/employes')
  fireEvent.click(await screen.findByRole('button', { name: 'Nouvel employé' }))
  const f = within(screen.getByRole('region', { name: 'Nouvel employé' }))
  fireEvent.change(f.getByLabelText('Matricule *'), { target: { value: 'E8' } })
  fireEvent.change(f.getByLabelText('Nom et prénom *'), { target: { value: 'Doublon' } })
  await waitFor(() => expect(f.getAllByRole('option', { name: 'SAV PL' }).length).toBeGreaterThan(0))
  fireEvent.change(f.getByLabelText(/^Service \*/), { target: { value: 'SAV PL' } })
  fireEvent.click(f.getByRole('button', { name: 'Créer' }))
  expect(await f.findByRole('alert')).toHaveTextContent('Matricule déjà existant')
  expect(f.getByRole('button', { name: 'Créer' })).toBeEnabled()
})

test('modification : matricule figé, garde à l’Échap, PUT /salaries/{id}', async () => {
  const appels = monter(page, PERMS, servir, '/admin/employes')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Ann (E1)' }))
  expect(screen.getByRole('button', { name: 'Modifier Ann (E1)' })).toHaveAttribute('aria-expanded', 'true')
  const region = screen.getByRole('region', { name: 'Ann' })
  const f = within(region)
  expect(region).toHaveTextContent('E1 · depuis janv. 2026 ou avant')
  expect(f.getByLabelText('Matricule *')).toBeDisabled()
  fireEvent.change(f.getByLabelText('Nom et prénom *'), { target: { value: 'Ann Marie' } })
  expect(f.getByText('Non enregistré')).toBeInTheDocument()
  fireEvent.keyDown(f.getByLabelText('Nom et prénom *'), { key: 'Escape' })
  const d = screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })
  fireEvent.click(within(d).getByRole('button', { name: 'Annuler' }))
  fireEvent.click(f.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toEqual([['PUT', '/salaries/1', {
    matricule: 'E1', nom: 'Ann Marie', poste: 'Chef atelier', type_contrat: 'CDI', activite: null, site: 'Douala', service: 'SAV PL', actif: true,
  }]]))
  expect(await screen.findByText('Ann Marie (E1) : modifications enregistrées.')).toBeInTheDocument()
})

test('fiche sans service : avertissement d’impact', async () => {
  monter(page, PERMS, servir, '/admin/employes')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Élodie (E2)' }))
  expect(within(screen.getByRole('region', { name: 'Élodie' })).getByText(/aucun rapport par service/)).toBeInTheDocument()
})

test('désactivation : confirmation, PUT actif inversé, puis « Annuler » réactive', async () => {
  const appels = monter(page, PERMS, servir, '/admin/employes')
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Ann (E1)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Désactiver' }))
  const d = screen.getByRole('dialog', { name: 'Désactiver « Ann (E1) » ?' })
  fireEvent.click(within(d).getByRole('button', { name: 'Désactiver' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0]).toEqual(['PUT', '/salaries/1', expect.objectContaining({ matricule: 'E1', actif: false })])
  expect(await screen.findByText('Employé « Ann (E1) » désactivé.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(2))
  expect(ecritures(appels)[1]).toEqual(['PUT', '/salaries/1', expect.objectContaining({ matricule: 'E1', actif: true })])
})

test('échec de l’API sur la liste : état d’erreur', async () => {
  monter(page, PERMS, () => erreurApi(500, 'boom'), '/admin/employes')
  expect(await screen.findByText('Le serveur a rencontré une erreur')).toBeInTheDocument()
})
