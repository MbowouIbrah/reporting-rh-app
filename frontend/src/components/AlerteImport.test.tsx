import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthContext'
import { courriel } from '../test/identites'
import AlerteImport, { useAlerteImport } from './AlerteImport'

afterEach(() => vi.restoreAllMocks())

const json = (corps: unknown, status = 200) => new Response(JSON.stringify(corps), { status })
const LOTS = [
  { id: 4, fichier_nom: 'BrutFinal1226.csv', statut: 'rejete', code: 'MOIS_A_CONFIRMER', raison: 'Mois du fichier à confirmer', action: 'Confirmer le mois',
    phrase: 'Le nom du fichier indique décembre 2026, mais son contenu correspond à novembre 2026.',
    recu_le: '2026-09-04T07:55:00', dernier_mois: 'juillet 2026' },
  { id: 3, fichier_nom: 'BrutFinal1126.csv', statut: 'pret', code: null, raison: 'Prêt à intégrer', action: 'Terminer l’intégration' },
]

function Gabarit() {
  return <AlerteImport lots={useAlerteImport()} />
}

function EcranImport() {
  return <p>écran import, lot {(useLocation().state as { ouvrirLot?: { id: number } })?.ouvrirLot?.id}</p>
}

function rendu(permissions: string[], url = '/resume') {
  const me = { id: 1, email: courriel('admin'), nom: 'Admin', fonction: '', permissions }
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) =>
    String(u).endsWith('/auth/me') ? json(me) : String(u).endsWith('/imports/a-traiter') ? json(LOTS) : json({ detail: 'inattendu' }, 500))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthProvider>
        <MemoryRouter initialEntries={[url]}>
          <Gabarit />
          <Routes>
            <Route path="/resume" element={<p>résumé</p>} />
            <Route path="/admin/saisie" element={<EcranImport />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
  return fetch
}

test('import à traiter : alerte non fermable, un seul bouton qui ouvre le fichier', async () => {
  rendu(['import:write', 'saisie:write'])
  await screen.findByRole('button', { name: 'Confirmer le mois' })
  expect(screen.getByRole('status').textContent).toBe('Mois du fichier de paie à confirmer. Le nom du fichier indique décembre 2026, mais son contenu correspond à novembre 2026. Et 1 autre fichier.Confirmer le mois')
  expect(screen.getAllByRole('button')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer le mois' }))
  expect(await screen.findByText('écran import, lot 4')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirmer le mois' })).toBeNull()  // pas répétée sur l'écran d'import
})

test('sans droit sur les imports : ni alerte ni appel', async () => {
  const fetch = rendu(['report:read'])
  await screen.findByText('résumé')
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  expect(fetch.mock.calls.some(([u]) => String(u).includes('a-traiter'))).toBe(false)
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByRole('status').textContent).toBe('')  // région annoncée montée, vide
})

test('fichier non lu sans phrase du serveur : titre repris avec le nom du fichier', async () => {
  const avant = { ...LOTS[0] }
  Object.assign(LOTS[0], { code: 'FICHIER_ILLISIBLE', raison: 'Format de fichier non reconnu', action: 'Corriger', phrase: null, mois: 'décembre 2026' })
  try {
    rendu(['import:write', 'saisie:write'])
    await screen.findByRole('button', { name: 'Corriger' })
    expect(screen.getByRole('status')).toHaveTextContent('Fichier de paie de décembre 2026 non lu. Format de fichier non reconnu (BrutFinal1226.csv).')
  } finally {
    Object.assign(LOTS[0], avant)
  }
})

test('accueil de l’Administration : pas d’alerte (ses cartes la portent)', async () => {
  rendu(['import:write', 'saisie:write'], '/admin')
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe(''))
})
