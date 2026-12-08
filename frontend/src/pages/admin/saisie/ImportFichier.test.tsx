import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import ImportFichier from './ImportFichier'

afterEach(() => vi.restoreAllMocks())

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

test('fichier déjà en vérification : reprise des modifications enregistrées', async () => {
  const lot = { id: 7, statut: 'pret', fichier_nom: 'f.xlsx' }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).includes('/anomalies')
      ? json(200, [])
      : String(url).includes('reprise=reprendre')
      ? json(201, lot)
      : json(409, { detail: { message: 'Vérification en cours pour ce fichier', lot_id: 7, reprise: true, modifications: 3 } }))
  const onLot = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File(['x'], 'f.xlsx')} onLot={onLot} onAutre={() => {}} onRetour={() => {}} />
    </MemoryRouter></QueryClientProvider>,
  )
  expect(await screen.findByText(/3 modifications enregistrées/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Tout annuler et recommencer' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Reprendre la vérification' }))
  await waitFor(() => expect(onLot).toHaveBeenCalledWith(lot))
  // 409, réimport en reprise, puis lecture des points (aucun à confirmer : on avance).
  expect(fetch).toHaveBeenCalledTimes(3)
})

test('export de paie sans mois dans le nom : choix du mois, puis envoi avec année et mois', async () => {
  const lot = { id: 9, statut: 'pret', fichier_nom: 'export.csv' }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).includes('/anomalies')
      ? json(200, [])
      : String(url).includes('mois=10')
      ? json(201, lot)
      : json(422, { detail: 'Mois du fichier introuvable : son nom n’est pas de la forme BrutFinalMMAA. Choisir le mois à importer.' }))
  const onLot = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File(['x'], 'export.csv')} onLot={onLot} onAutre={() => {}} onRetour={() => {}} />
    </MemoryRouter></QueryClientProvider>,
  )
  const form = within(await screen.findByRole('form', { name: 'Mois du fichier' }))
  expect(screen.queryByRole('button', { name: 'Importer ce mois' })).toBeDisabled()
  fireEvent.change(form.getByLabelText('Mois'), { target: { value: '10' } })
  fireEvent.change(form.getByLabelText('Année'), { target: { value: '2026' } })
  fireEvent.click(form.getByRole('button', { name: 'Importer ce mois' }))
  await waitFor(() => expect(onLot).toHaveBeenCalledWith(lot))
  const envoi = fetch.mock.calls.map(([u]) => String(u)).find((u) => u.includes('mois=10'))
  expect(envoi).toMatch(/annee=2026/)
})

const PB_MOIS = {
  code: 'MOIS_A_CONFIRMER', titre: 'Mois du fichier à confirmer',
  phrase: 'Le nom du fichier indique décembre 2026, mais son contenu correspond à novembre 2026.',
  indices: ['Le mois attendu est novembre 2026 : il suit le dernier mois intégré (octobre 2026).'],
  proposition: 'Les indices désignent novembre 2026.', conseil: null, annee: 2026, mois: 12,
  options: [
    { action: 'lire', annee: 2026, mois: 11, libelle: 'Lire le fichier comme la paie de novembre 2026' },
    { action: 'lire', annee: 2026, mois: 12, libelle: 'Lire le fichier comme la paie de décembre 2026' },
    { action: 'autre_mois', libelle: 'Un autre mois' },
    { action: 'ecarter', libelle: 'Écarter ce fichier : rien n’est enregistré' },
  ],
}

test('fichier du dossier non lu : carte « Le fichier », choix d’un autre mois puis lecture', async () => {
  const pbLot = { id: 4, statut: 'rejete', fichier_nom: 'BrutFinal1226.csv', origine: 'dossier', stats: { fichier: PB_MOIS } }
  const lu = { id: 5, statut: 'pret', fichier_nom: 'BrutFinal1226.csv' }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).includes('/anomalies') ? json(200, []) : String(url).endsWith('/imports/4/fichier') ? json(200, lu) : json(200, pbLot))
  const onLot = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File([''], 'BrutFinal1226.csv')} lotId={4} onLot={onLot} onAutre={() => {}} onRetour={() => {}} />
    </MemoryRouter></QueryClientProvider>,
  )
  expect(await screen.findByRole('heading', { name: 'Mois du fichier à confirmer' })).toBeTruthy()
  expect(screen.getByText(/Le mois attendu est novembre 2026/)).toBeTruthy()
  expect(screen.getByRole('radio', { name: 'Lire le fichier comme la paie de novembre 2026' })).toBeChecked()
  expect(screen.getByText('Recommandé')).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'Un autre mois' }))
  const appliquer = screen.getByRole('button', { name: 'Appliquer' })
  expect(appliquer).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Mois'), { target: { value: '9' } })
  fireEvent.click(appliquer)
  await waitFor(() => expect(onLot).toHaveBeenCalledWith(lu))
  const [, init] = fetch.mock.calls.find(([u]) => String(u).endsWith('/imports/4/fichier'))!
  expect(JSON.parse(String(init?.body))).toEqual({ action: 'lire', annee: 2026, mois: 9 })
})

test('envoi manuel refusé pour le mois : la même carte, puis renvoi avec le mois confirmé', async () => {
  const lot = { id: 9, statut: 'pret', fichier_nom: 'BrutFinal1226.csv' }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).includes('/anomalies') ? json(200, []) : String(url).includes('confirme=true') ? json(201, lot)
      : json(409, { detail: { message: PB_MOIS.phrase, fichier: PB_MOIS } }))
  const onRetour = vi.fn()
  const onLot = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File(['x'], 'BrutFinal1226.csv')} onLot={onLot} onAutre={() => {}} onRetour={onRetour} />
    </MemoryRouter></QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Appliquer' }))
  await waitFor(() => expect(onLot).toHaveBeenCalledWith(lot))
  const envoi = fetch.mock.calls.map(([u]) => String(u)).find((u) => u.includes('confirme=true'))
  expect(envoi).toMatch(/annee=2026/)
  expect(envoi).toMatch(/mois=11/)
})

/** Un point à vérifier : sans lui, une paie prête passe directement à l'intégration. */
const A_VERIFIER = [{ ligne: 40, colonne: 'Formation', code: 'MONTANT_X10', gravite: 'avertissement', valeur: '500000',
  message: 'Montant inhabituel.', matricule: 'EMP040', nom: 'John Doe' }]

function lotLu(lot: Record<string, unknown>) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => (String(url).includes('/anomalies') ? json(200, A_VERIFIER) : json(201, lot)))
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File(['x'], 'BrutFinal0826.csv')} onLot={vi.fn()} onAutre={() => {}} onRetour={() => {}} />
    </MemoryRouter></QueryClientProvider>,
  )
}

test('paie prête : titre du mois, seul le lien du rapport en contexte, état « prête » dans la colonne des groupes', async () => {
  lotLu({ id: 7, statut: 'pret', fichier_nom: 'BrutFinal0826.csv', mois: 'août 2026', nb_bloquants: 0, nb_avert: 0, nb_lignes: 143, cree_le: '2026-09-04T07:55:00' })
  expect(await screen.findByRole('heading', { name: /^Contrôle de la paie — août 2026$/i })).toBeTruthy()
  // Le lien n'apparaît qu'une fois le squelette de lecture parti ; le détail reste en info-bulle du lien.
  const lien = await screen.findByRole('link', { name: 'Rapport d’anomalies (fichier Excel)' })
  expect(document.querySelector('.ph .meta')!.textContent).toBe('⭳ Rapport d’anomalies (fichier Excel)')
  expect(lien).toHaveAttribute('title', 'BrutFinal0826.csv · reçu le 04/09/2026 à 07:55 · 143 lignes')
  expect(lien).toHaveAttribute('href', expect.stringContaining('/imports/7/rapport.xlsx'))
  const nav = await screen.findByRole('navigation', { name: 'Groupes à vérifier' })
  expect(await within(nav).findByText(/^Paie prête : /)).toHaveAttribute('role', 'status')
  expect(within(nav).getByRole('button', { name: /^Intégrer la paie d’août 2026$/ })).toBeEnabled()
})

test('paie bloquée : état « bloquée » dans la colonne des groupes, intégration impossible', async () => {
  lotLu({ id: 7, statut: 'rejete', fichier_nom: 'BrutFinal0826.csv', mois: 'août 2026', nb_bloquants: 2, nb_avert: 0 })
  const nav = await screen.findByRole('navigation', { name: 'Groupes à vérifier' })
  expect(await within(nav).findByText(/^Paie bloquée/)).toHaveAttribute('role', 'status')
  expect(within(nav).getByRole('button', { name: /^Intégrer la paie d’août 2026$/ })).toBeDisabled()
})

test('mois choisi dans Renseigner : envoyé avec le fichier, autre mois = simple avertissement', async () => {
  const lot = { id: 11, statut: 'pret', fichier_nom: 'BrutFinal0826.csv' }
  const pb = { ...PB_MOIS, code: 'MOIS_DIFFERENT', indices: ['Le nom du fichier indique août 2026 (08/26).'] }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).includes('/anomalies') ? json(200, []) : String(url).includes('confirme=true') ? json(201, lot)
      : json(409, { detail: { message: pb.phrase, fichier: pb } }))
  const onLot = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File(['x'], 'BrutFinal0826.csv')} moisChoisi={{ annee: 2026, mois: 9 }} onLot={onLot} onAutre={() => {}} onRetour={() => {}} />
    </MemoryRouter></QueryClientProvider>,
  )
  const alerte = await screen.findByRole('alert', { name: 'Mois du fichier' })
  expect(alerte.textContent).toMatch(/comme la paie de septembre 2026, le mois choisi/)
  expect(within(alerte).getByText('Le nom du fichier indique août 2026 (08/26).')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Appliquer' })).toBeNull()
  expect(String(fetch.mock.calls[0][0])).toMatch(/annee=2026&mois=9/)
  fireEvent.click(within(alerte).getByRole('button', { name: 'Poursuivre quand même' }))
  await waitFor(() => expect(onLot).toHaveBeenCalledWith(lot))
  const envoi = fetch.mock.calls.map(([u]) => String(u)).find((u) => u.includes('confirme=true'))
  expect(envoi).toMatch(/annee=2026&mois=9/)
})

test('avertissement de mois : « Annuler » revient à Renseigner sans rien envoyer', async () => {
  const pb = { ...PB_MOIS, code: 'MOIS_DIFFERENT' }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(409, { detail: { message: pb.phrase, fichier: pb } }))
  const onRetour = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter>
      <ImportFichier fichier={new File(['x'], 'BrutFinal0826.csv')} moisChoisi={{ annee: 2026, mois: 4 }} onLot={vi.fn()} onAutre={() => {}} onRetour={onRetour} />
    </MemoryRouter></QueryClientProvider>,
  )
  const alerte = await screen.findByRole('alert', { name: 'Mois du fichier' })
  expect(alerte.textContent).toMatch(/la paie d’avril 2026/)
  fireEvent.click(within(alerte).getByRole('button', { name: 'Annuler' }))
  expect(onRetour).toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(1)
})
