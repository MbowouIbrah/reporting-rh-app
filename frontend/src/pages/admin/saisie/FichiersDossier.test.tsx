import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import FichiersDossier from './FichiersDossier'
import ImportFichier from './ImportFichier'

// Droits du compte : écriture des imports accordée sauf dans le test de consultation.
const droits = vi.hoisted(() => ({ ecriture: true }))
vi.mock('../../../auth/AuthContext', async (orig) => ({
  ...(await orig<typeof import('../../../auth/AuthContext')>()),
  usePeut: () => droits.ecriture,
}))

afterEach(() => { vi.restoreAllMocks(); droits.ecriture = true })

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let ids = 0
const fichier = (nom: string, etat: string, plus: object = {}) => ({
  id: ++ids,
  nom, taille: 1200, recu_le: '2026-10-28T08:30:00+00:00', annee: 2026, mois: 10, etat, lot_id: null, ...plus,
})

function rendre(reponse: (url: string, init?: RequestInit) => Response | Promise<Response>, onOuvrir = vi.fn()) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => reponse(String(u), init))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
      <FichiersDossier onOuvrir={onOuvrir} />
    </MemoryRouter></QueryClientProvider>,
  )
  return { fetch, onOuvrir }
}

test('tableau des fichiers : mois, état et action de chaque ligne', async () => {
  rendre(() => json(200, {
    actif: true,
    fichiers: [
      fichier('BrutFinal1026.csv', 'en_verification', { lot_id: 4 }),
      fichier('BrutFinal0926.csv', 'importe', { mois: 9, lot_id: 3 }),
      fichier('BrutFinal0826.csv', 'a_traiter', { mois: 8 }),
      fichier('export.csv', 'mois_introuvable', { annee: null, mois: null }),
    ],
  }))
  const table = within(await screen.findByRole('table'))
  expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mois', 'Fichier', 'Reçu le', 'Statut', 'Action'])
  const ligne = (nom: string) => within(table.getByText(nom).closest('tr')!)
  expect(ligne('BrutFinal1026.csv').getByText('Octobre 2026')).toBeTruthy()
  expect(ligne('BrutFinal1026.csv').getByText('En vérification')).toBeTruthy()
  expect(ligne('BrutFinal1026.csv').getByRole('button', { name: 'Voir BrutFinal1026.csv' })).toBeTruthy()
  expect(ligne('BrutFinal0926.csv').getByText('Importé')).toBeTruthy()
  expect(ligne('BrutFinal0926.csv').queryByRole('button')).toBeNull()
  expect(ligne('BrutFinal0826.csv').getByRole('button', { name: 'Analyser maintenant BrutFinal0826.csv' })).toBeTruthy()
  expect(ligne('export.csv').getByText('—')).toBeTruthy()
  expect(ligne('export.csv').getByText('Mois à choisir')).toBeTruthy()
  expect(ligne('export.csv').getByRole('button', { name: 'Analyser' })).toBeDisabled()
})

test('fichier non lu : état « Non lu : à régler » et « Corriger » ouvre le lot', async () => {
  const { onOuvrir } = rendre(() => json(200, { actif: true, fichiers: [fichier('BrutFinal1226.csv', 'fichier_a_regler', { mois: 12, lot_id: 8 })] }))
  fireEvent.click(await screen.findByRole('button', { name: 'Corriger BrutFinal1226.csv' }))
  expect(screen.getByText('Non lu : à régler')).toBeTruthy()
  expect(onOuvrir).toHaveBeenCalledWith('BrutFinal1226.csv', 8)
})

test('« Voir » ouvre le lot en vérification', async () => {
  const { onOuvrir } = rendre(() => json(200, { actif: true, fichiers: [fichier('BrutFinal1026.csv', 'en_verification', { lot_id: 4 })] }))
  fireEvent.click(await screen.findByRole('button', { name: 'Voir BrutFinal1026.csv' }))
  expect(onOuvrir).toHaveBeenCalledWith('BrutFinal1026.csv', 4)
})

test('mois introuvable : mois et année choisis, puis analyse avec ce mois', async () => {
  const lot = { id: 12, statut: 'pret', fichier_nom: 'export.csv' }
  const { fetch, onOuvrir } = rendre((_url, init) =>
    init?.method === 'POST' ? json(201, lot) : json(200, { actif: true, fichiers: [fichier('export.csv', 'mois_introuvable', { annee: null, mois: null })] }))
  const form = within(await screen.findByRole('form', { name: 'Choix du mois de export.csv' }))
  fireEvent.change(form.getByLabelText('Mois de export.csv'), { target: { value: '7' } })
  fireEvent.change(form.getByLabelText('Année de export.csv'), { target: { value: '2026' } })
  fireEvent.click(form.getByRole('button', { name: 'Analyser' }))
  await waitFor(() => expect(onOuvrir).toHaveBeenCalledWith('export.csv', 12))
  const envoi = fetch.mock.calls.map(([u]) => String(u)).find((u) => u.includes('/imports/recus/'))
  expect(envoi).toMatch(/annee=2026/)
  expect(envoi).toMatch(/mois=7/)
})

test('« Analyser maintenant » : appel sans mois, erreur du serveur affichée', async () => {
  const { fetch, onOuvrir } = rendre((_url, init) =>
    init?.method === 'POST'
      ? json(422, { detail: 'Ce fichier ne ressemble pas à un export de paie.' })
      : json(200, { actif: true, fichiers: [fichier('BrutFinal0826.csv', 'a_traiter', { mois: 8 })] }))
  fireEvent.click(await screen.findByRole('button', { name: 'Analyser maintenant BrutFinal0826.csv' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/export de paie/)
  expect(onOuvrir).not.toHaveBeenCalled()
  const envoi = fetch.mock.calls.find(([, init]) => init?.method === 'POST')!
  expect(String(envoi[0])).toMatch(/\/imports\/recus\/\d+$/)
})

test('surveillance coupée, dossier vide et actualisation', async () => {
  let actif = false
  const { fetch } = rendre(() => json(200, actif ? { actif: true, fichiers: [] } : { actif: false, fichiers: [] }))
  expect(await screen.findByText('Dossier de paie non configuré (IMPORT_DIR) : utiliser l’envoi manuel.')).toBeTruthy()
  actif = true
  fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }))
  expect(await screen.findByText(/Aucun fichier reçu pour l’instant/)).toBeTruthy()
  expect(fetch.mock.calls.filter(([u]) => String(u).endsWith('/imports/dossier'))).toHaveLength(2)
})

test('case « Publication automatique » : lue puis réglée', async () => {
  let auto = false
  const { fetch } = rendre((url, init) => {
    if (url.endsWith('/imports/publication-auto')) {
      if (init?.method === 'PUT') auto = JSON.parse(String(init.body)).actif
      return json(200, { actif: auto })
    }
    return json(200, { actif: true, fichiers: [] })
  })
  const caseAuto = await screen.findByRole('checkbox', { name: /Publication automatique/ })
  expect(caseAuto).not.toBeChecked()
  fireEvent.click(caseAuto)
  await waitFor(() => expect(screen.getByRole('checkbox', { name: /Publication automatique/ })).toBeChecked())
  const put = fetch.mock.calls.find(([, i]) => i?.method === 'PUT')!
  expect(JSON.parse(String(put[1]!.body))).toEqual({ actif: true })
})

test('un lot du dossier s’ouvre sans renvoyer de fichier', async () => {
  const lot = { id: 4, statut: 'pret', fichier_nom: 'BrutFinal1026.csv' }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).includes('/anomalies') ? json(200, []) : json(200, lot))
  const onLot = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File([], 'BrutFinal1026.csv')} lotId={4} onLot={onLot} onAutre={() => {}} onRetour={() => {}} />
    </MemoryRouter></QueryClientProvider>,
  )
  await waitFor(() => expect(onLot).toHaveBeenCalledWith(lot))
  const urls = fetch.mock.calls.map(([u, init]) => `${init?.method ?? 'GET'} ${String(u)}`)
  expect(urls.some((u) => u.startsWith('POST'))).toBe(false)
  expect(urls.some((u) => u.endsWith('/imports/4'))).toBe(true)
})

test('nouveau fichier du mois reçu pendant le contrôle : bandeau qui ouvre le choix', async () => {
  const lot = { id: 4, statut: 'rejete', nb_bloquants: 2, fichier_nom: 'BrutFinal0926.csv' }
  const second = { id: 7, fichier_nom: 'BrutFinal0926.csv', statut: 'rejete', code: 'SECOND_FICHIER', autre_lot_id: 4,
    raison: 'Second fichier pour septembre 2026', phrase: 'BrutFinal0926.csv vient d’être déposé alors que BrutFinal0926.csv est en cours de contrôle : 3 modification(s) déjà faite(s).', action: 'Corriger' }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const u = String(url)
    if (u.includes('/a-traiter')) return json(200, [second, { ...second, id: 8, autre_lot_id: 99 }])
    return u.includes('/anomalies') ? json(200, []) : json(200, lot)
  })
  const onOuvrirLot = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File([], 'BrutFinal0926.csv')} lotId={4} onLot={() => {}} onAutre={() => {}} onRetour={() => {}} onOuvrirLot={onOuvrirLot} />
    </MemoryRouter></QueryClientProvider>,
  )
  const bandeau = await screen.findByRole('alert', { name: 'Nouveau fichier reçu' })
  expect(bandeau).toHaveTextContent('3 modification(s) déjà faite(s)')
  fireEvent.click(within(bandeau).getByRole('button', { name: 'Choisir le fichier à garder' }))
  expect(onOuvrirLot).toHaveBeenCalledWith('BrutFinal0926.csv', 7)
})

test('consultation seule : fichiers listés sans action, publication automatique non modifiable', async () => {
  droits.ecriture = false
  rendre((u) => u.includes('publication-auto')
    ? json(200, { actif: true })
    : json(200, { actif: true, fichiers: [fichier('BrutFinal0826.csv', 'a_traiter'), fichier('Brut0926.csv', 'en_verification', { lot_id: 4 })] }))
  await screen.findByText('BrutFinal0826.csv')
  expect(screen.queryByRole('button', { name: /Analyser|Voir|Corriger/ })).toBeNull()
  expect(await screen.findByRole('checkbox', { name: 'Publication automatique' })).toBeDisabled()
})
