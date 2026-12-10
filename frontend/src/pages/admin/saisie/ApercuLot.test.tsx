import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Lot } from '../../../api/saisie'
import ApercuLot from './ApercuLot'

// Les tableaux du Reporting mensuel sont testés à part : ici on vérifie seulement ce qu'ils reçoivent.
vi.mock('../../../components/TableauxMensuel', () => ({
  default: ({ lib }: { lib: { prec: string; cour: string } }) => <p>Tableaux {lib.cour} / {lib.prec}</p>,
}))

afterEach(() => vi.restoreAllMocks())

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const lot = (plus: Partial<Lot> = {}): Lot => ({
  id: 5, fichier_nom: 'BrutFinal1026.csv', statut: 'pret', nb_lignes: 1, nb_bloquants: 0, nb_avert: 0, stats: null, ...plus,
})

const apercu = (l: Lot) => ({
  lot: l, nouvelle: 1, modifiee: 0, identique: 0, effaces: 0, nouveaux_salaries: [],
  employes: { total: 1, nouveaux: 0, existants: 1 }, total_lot: '1000', absents: [], nb_absents: 0,
  lignes: [{ annee: 2026, mois: 10, matricule: 'EMP1', nom: 'A', nouveau_salarie: false, statut: 'nouvelle', total_avant: null, total_apres: '1000', changements: [] }],
})

function rendre(l: Lot) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => {
    const url = String(u)
    if (url.includes('/modifications')) return json(200, [])
    if (url.includes('/apercu-mois')) {
      return json(200, { annee: 2026, mois: url.includes('mois=9') ? 9 : 10, periodes: [[2026, 9], [2026, 10]], mensuel: {} })
    }
    return json(200, apercu(l))
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
      <ApercuLot lot={l} parcours="fichier" onRetour={vi.fn()} onFini={vi.fn()} />
    </MemoryRouter></QueryClientProvider>,
  )
  return fetch
}

test('« Voir le mois » montre les tableaux du mois calculés sur le lot, puis revient aux contrôles', async () => {
  const fetch = rendre(lot())
  fireEvent.click(await screen.findByRole('button', { name: 'Voir le mois' }))
  expect(await screen.findByText('Tableaux Octobre 2026 / Septembre 2026')).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Détail de l\'aperçu', hidden: true })).not.toBeVisible()
  const appel = fetch.mock.calls.find(([u]) => String(u).includes('/imports/5/apercu-mois'))!
  expect(JSON.parse(String(appel[1]!.body))).toEqual({ garder: [] })
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '2026-9' } })
  expect(await screen.findByText('Tableaux Septembre 2026 / Août 2026')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Revenir aux contrôles' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Aperçu du mois' })).toBeNull())
})

test('fichier du dossier : le bouton final s’appelle « Confirmer l’intégration »', async () => {
  rendre(lot({ origine: 'dossier' }))
  expect(await screen.findByRole('button', { name: 'Confirmer l’intégration' })).toBeTruthy()
})

test('envoi manuel : le bouton final s’appelle aussi « Confirmer l’intégration »', async () => {
  rendre(lot({ origine: 'manuel' }))
  expect(await screen.findByRole('button', { name: 'Confirmer l’intégration' })).toBeTruthy()
})

test('fichier du dossier : titre « INTÉGRATION — <mois> », ou le nom du fichier sans mois', async () => {
  rendre(lot({ origine: 'dossier', mois: 'août 2026' }))
  expect(await screen.findByRole('heading', { name: 'INTÉGRATION — AOÛT 2026' })).toBeTruthy()
  cleanup()
  rendre(lot({ origine: 'dossier', mois: null, fichier_nom: 'BrutFinal.csv' }))
  expect(await screen.findByRole('heading', { name: 'INTÉGRATION — BrutFinal.csv' })).toBeTruthy()
})

test('volet « Ajouts aux listes » : valeurs créées à l’intégration, avec leur précision', async () => {
  const l = lot()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => String(u).includes('/modifications') ? json(200, []) : json(200, { ...apercu(l), creations: [
    { liste: 'departement', valeur: 'Énergie', precision: null },
    { liste: 'service', valeur: 'Lubrifiants', precision: 'Énergie' },
    { liste: 'site', valeur: 'Kribi', precision: 'Agence' },
    { liste: 'poste', valeur: 'Soudeur', precision: 'Atelier' },
  ] }))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
      <ApercuLot lot={l} parcours="fichier" onRetour={vi.fn()} onFini={vi.fn()} />
    </MemoryRouter></QueryClientProvider>,
  )
  const bouton = await screen.findByRole('button', { name: /Ajouts aux listes/ })
  expect(bouton).toHaveTextContent('4')
  if (bouton.getAttribute('aria-expanded') !== 'true') fireEvent.click(bouton)
  const lignes = screen.getAllByRole('row').map((r) => r.textContent)
  expect(lignes).toEqual(expect.arrayContaining([
    'DépartementÉnergie—', 'ServiceLubrifiantsdépartement Énergie', 'SiteKribitype Agence', 'EmploiSoudeuractivité Atelier',
  ]))
})

test('sans valeur nouvelle : pas de volet « Ajouts aux listes »', async () => {
  rendre(lot())
  await screen.findByRole('button', { name: 'Confirmer l’intégration' })
  expect(screen.queryByRole('button', { name: /Ajouts aux listes/ })).toBeNull()
})

const modif = (ordre: number, plus: Record<string, unknown> = {}) => {
  const m = {
    ordre, type: 'correction', action: 'Valeur corrigée', detail: '', annule: null,
    morceaux: [[`Ligne ${ordre + 1} · `, null], ['Site', 'col'], [' : ', null], ['« Kribi »', 'origine'], [' → Douala', null]],
    annulee: false, annulee_par: null, annulable: true, active: true, auteur_nom: 'A. Ndiaye', cree_le: '2026-12-10T08:41:00+00:00', ...plus,
  }
  return { ...m, morceaux: m.detail ? [[m.detail, null]] : m.morceaux }
}
const JOURNAL = [
  modif(0, { type: 'lecture', action: 'Fichier lu', detail: '1 lignes, 26 colonnes', annulable: false, active: false, auteur_nom: 'Réception auto' }),
  modif(1),
  modif(2, { type: 'rattachement', action: 'Valeur rattachée', detail: 'Service « Compta » → Comptabilité', annulable: false, active: false }),
]

function rendreJournal(l: Lot, apres: { lot: Lot; journal: unknown[] }, journalKo = false) {
  let annule = false
  const onAnomalies = vi.fn()
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => {
    const url = String(u)
    if (url.includes('/annuler')) { annule = true; return json(200, apres.lot) }
    if (url.includes('/modifications')) return journalKo ? json(500, { detail: 'panne' }) : json(200, annule ? apres.journal : JOURNAL)
    if (url.includes('/valider')) return json(200, { ...l, statut: 'valide' })
    if (url.includes('/anomalies')) return json(200, [])
    if (url.includes('/original')) return new Response('octets', { status: 200 })
    return json(200, apercu(annule ? apres.lot : l))
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
      <ApercuLot lot={l} parcours="fichier" onRetour={vi.fn()} onFini={vi.fn()} onAnomalies={onAnomalies} />
    </MemoryRouter></QueryClientProvider>,
  )
  return { fetch, onAnomalies, init: () => fetch.mock.calls.find(([u]) => String(u).includes('/annuler'))?.[1] }
}

test('volet « Modifications du fichier » : journal, version, original, bouton « Intégrer la version N »', async () => {
  const l = lot({ mois: 'novembre 2026' })
  const { fetch } = rendreJournal(l, { lot: l, journal: JOURNAL })
  expect(await screen.findByRole('button', { name: 'Intégrer la version 2' })).toBeEnabled()
  expect(screen.getByText(/fichier lu \+ 1 modification\)/)).toBeTruthy()
  const volet = screen.getByRole('button', { name: /Modifications du fichier/ })
  if (volet.getAttribute('aria-expanded') !== 'true') fireEvent.click(volet)
  const lignes = screen.getAllByRole('row').map((r) => r.textContent)
  expect(lignes).toEqual(expect.arrayContaining([
    expect.stringMatching(/^0.*Réception autoFichier lu1 lignes, 26 colonnes$/),
    expect.stringMatching(/^110\/12 09:41A\. NdiayeValeur corrigéeLigne 2 · Site : « Kribi » → DoualaAnnuler$/), // heure de Douala
    expect.stringMatching(/se défait dans Paramétrage$/),
  ]))
  expect(screen.getByText('Site', { selector: 'strong' })).toBeTruthy()
  expect(screen.getByText('« Kribi »')).toHaveClass('modif-origine')
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  fireEvent.click(screen.getByRole('button', { name: 'Télécharger l’original' }))
  await waitFor(() => expect(fetch.mock.calls.some(([u]) => String(u).includes('/imports/5/original'))).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: 'Intégrer la version 2' }))
  await waitFor(() => {
    const envoi = fetch.mock.calls.find(([u]) => String(u).includes('/valider'))
    expect(JSON.parse(String(envoi?.[1]?.body))).toMatchObject({ version: 2 })  // version vue, contrôlée par le serveur
  })
})

test('journal illisible : état d’erreur avec « Réessayer » dans le volet, intégration en attente', async () => {
  rendreJournal(lot({ mois: 'novembre 2026' }), { lot: lot(), journal: [] }, true)
  const bouton = await screen.findByRole('button', { name: 'Intégrer la version …' })
  expect(bouton).toBeDisabled()
  const volet = screen.getByRole('button', { name: /Modifications du fichier/ })
  if (volet.getAttribute('aria-expanded') !== 'true') fireEvent.click(volet)
  expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Télécharger l’original' })).toBeTruthy()
})

test('annuler une modification : confirmation, puis erreur bloquante revenue → bandeau et intégration bloquée', async () => {
  const l = lot({ mois: 'novembre 2026' })
  const bloque = lot({ mois: 'novembre 2026', statut: 'rejete', nb_bloquants: 1 })
  const { onAnomalies, init } = rendreJournal(l, { lot: bloque, journal: [
    JOURNAL[0], modif(1, { annulee: true, annulee_par: 3, annulable: false, active: false }), JOURNAL[2],
    modif(3, { type: 'annulation', action: 'Annulation', detail: 'du n° 1 (valeur corrigée)', annule: 1, annulable: false, active: false }),
  ] })
  const volet = await screen.findByRole('button', { name: /Modifications du fichier/ })
  if (volet.getAttribute('aria-expanded') !== 'true') fireEvent.click(volet)
  fireEvent.click(screen.getByRole('button', { name: 'Annuler le n° 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Non' }))
  expect(init()).toBeUndefined()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler le n° 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Oui' }))
  expect(await screen.findByText('Annulée par le n° 3')).toBeTruthy()
  expect(init()).toMatchObject({ method: 'POST' })
  expect(screen.getByText('Annulée par le n° 3').closest('tr')).toHaveClass('modif-annulee')
  const bandeau = await screen.findByText(/1 erreur bloquante réapparue après l’annulation : à traiter avant d’intégrer/)
  expect(screen.getByRole('button', { name: 'Intégrer la version 3' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Traiter les anomalies' }))
  expect(onAnomalies).toHaveBeenCalledWith(expect.objectContaining({ id: 5, nb_bloquants: 1 }))
  expect(bandeau).toBeTruthy()
})
