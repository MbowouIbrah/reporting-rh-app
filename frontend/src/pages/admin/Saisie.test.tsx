import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../../auth/AuthContext'
import { courriel } from '../../test/identites'
import Saisie from './Saisie'
import BandeauEnregistre from './saisie/Enregistre'

const vide = { rubrique: [], service: [], site: [] }
const PILOTAGE = {
  annee: 2026, mois: 2, periode_id: null, ca: null, marge: null, taux_marge: null,
  budgets: { ...vide, service: [{ cible_id: 1, libelle: 'SAV PL', actif: true, exclue: false, valeur: '300.000' }] },
  totaux: { rubrique: null, service: '300.000', site: null }, reprise: null,
}

const vierge = { saisi: null, employes: null, valeur: null, origine: null, ecart: null, propose: null }
const SITES = [{ id: 1, libelle: 'Douala' }, { id: 2, libelle: 'Yaoundé' }]
const SERVICES = [{ id: 1, libelle: 'SAV PL', productif: true }]
const SAISIES_CA = {
  annee: 2026, mois: 2, groupe: 'ca_marge', periode_id: null, indicateurs: ['ca', 'marge'],
  niveau: 'global', niveau_enregistre: null, niveau_par_defaut: true, a_repartir: {}, sites: SITES, services: SERVICES,
  cases: [{
    site_id: null, service_id: null,
    valeurs: { ca: { saisi: null, employes: '800000.000', valeur: '800000.000', origine: 'calcule', ecart: null }, marge: vierge },
  }],
  totaux: {
    ca: { valeur: '800000.000', partiel: false, renseignes: 1, attendus: 1 },
    marge: { valeur: null, partiel: true, renseignes: 0, attendus: 1 },
  },
  taux_marge: null,
}
const SAISIES_ACTIVITE = {
  annee: 2026, mois: 2, groupe: 'activite', periode_id: 4, indicateurs: ['or', 'devis', 'factures'],
  niveau: 'site', niveau_enregistre: 'site', niveau_par_defaut: false, a_repartir: {}, sites: SITES, services: SERVICES,
  cases: [
    { site_id: 1, service_id: null, valeurs: {
      or: { saisi: '500.000', employes: null, valeur: '500.000', origine: 'saisi', ecart: null },
      devis: { saisi: '300.000', employes: '280.000', valeur: '300.000', origine: 'saisi', ecart: '20.000' },
      factures: vierge } },
    { site_id: 2, service_id: null, valeurs: { or: vierge, devis: vierge, factures: vierge } },
  ],
  totaux: {
    or: { valeur: '500.000', partiel: true, renseignes: 1, attendus: 2 },
    devis: { valeur: '300.000', partiel: true, renseignes: 1, attendus: 2 },
    factures: { valeur: null, partiel: true, renseignes: 0, attendus: 2 },
  },
}

const SYNTHESE = {
  annee: 2026,
  donnees: {
    colonnes: ['financier', 'activite', 'objectifs'], mois_urgent: 2, mois_ecoules: 11, aucune_paie: false,
    mois: Array.from({ length: 12 }, (_, i) => ({
      mois: i + 1, paie: i === 0 ? 'ok' : 'att', financier: 'att', activite: 'att', objectifs: 'att', budgets: 'att',
      etat: i === 0 ? 'incomplet' : 'incomplet', valide_le: null,
    })),
  },
}

const appels: { url: string; corps?: unknown }[] = []
let reponsePut: (corps: Record<string, unknown>) => Response = () => new Response('{}')
/** Réponse du GET /pilotage/saisies, remplaçable par un test ; sinon le niveau demandé est celui renvoyé. */
let reponseGet: ((url: URL) => unknown) | null = null
let reponsePost: () => Response = () => new Response('{}')
function rendu(perms = ['import:read', 'import:write', 'saisie:write', 'marge:read']) {
  appels.length = 0
  localStorage.clear()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => {
    const url = String(u)
    appels.push({ url, corps: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (url.includes('/derniere-periode')) return new Response(JSON.stringify({ annee: 2026, mois: 1, lignes: 3 }))
    if (url.includes('/auth/me')) return new Response(JSON.stringify({ id: 1, email: courriel('admin'), fonction: '', permissions: perms }))
    if (url.includes('/pilotage/saisies')) {
      if (init?.method === 'PUT') return reponsePut(JSON.parse(String(init.body)))
      if (init?.method === 'POST') return reponsePost()
      const adresse = new URL(url, 'http://localhost')
      if (reponseGet) return new Response(JSON.stringify(reponseGet(adresse)))
      const base = url.includes('groupe=activite') ? SAISIES_ACTIVITE : SAISIES_CA
      const niveau = adresse.searchParams.get('niveau')
      return new Response(JSON.stringify(niveau ? { ...base, niveau } : base))
    }
    if (url.includes('/pilotage')) return new Response(JSON.stringify(PILOTAGE))
    if (url.includes('/admin/synthese')) return new Response(JSON.stringify(SYNTHESE))
    return new Response('{}')
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/admin/saisie?annee=2026']}>
          <Routes>
            <Route path="/admin/saisie" element={<Saisie />} />
            <Route path="/admin/donnees" element={<BandeauEnregistre />} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  )
  return qc
}
const ouvrirDonnees = async () => fireEvent.click(await screen.findByRole('button', { name: 'Saisir les résultats financiers de février 2026 →' }))
afterEach(() => {
  vi.restoreAllMocks()
  reponsePut = () => new Response('{}')
  reponseGet = null
  reponsePost = () => new Response('{}')
})

test('conflit CA : la carte montre les deux chiffres, le choix part au serveur et le conflit disparaît', async () => {
  const conflit = { saisi: '1000000.000', employes: '800000.000', valeur: '800000.000', origine: 'calcule', ecart: '200000.000', conflit: true, propose: null }
  const avec = { ...SAISIES_CA, periode_id: 4, cases: [{ site_id: null, service_id: null, valeurs: { ca: conflit, marge: vierge } }] }
  const regle = { ...avec, cases: [{ site_id: null, service_id: null, valeurs: {
    ca: { ...conflit, valeur: '1000000.000', origine: 'saisi', conflit: false }, marge: vierge } }] }
  let vue: unknown = avec
  reponseGet = (url) => (url.searchParams.get('groupe') === 'ca_marge' ? vue : SAISIES_ACTIVITE)
  reponsePost = () => { vue = regle; return new Response(JSON.stringify(regle)) }
  rendu(['import:read', 'import:write', 'marge:read', 'saisie:write'])
  expect(await screen.findByText('1 conflit avec les employés')).toBeInTheDocument()
  expect(screen.getByText(/^Saisie : 1\s000\s000 FCFA · Employés : 800\s000 FCFA$/)).toBeInTheDocument()
  expect(screen.getByText(/somme des employés est retenue/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Garder la saisie : CA, Global' }))
  await waitFor(() => expect(screen.queryByText('1 conflit avec les employés')).not.toBeInTheDocument())
  const envoi = appels.find((a) => a.url.includes('/pilotage/saisies/conflit'))
  expect(envoi?.corps).toEqual({ annee: 2026, mois: 2, site_id: null, service_id: null, indicateur: 'ca', choix: 'saisie', saisie: '1000000.000', employes: '800000.000' })
})

test('conflit CA : un choix refusé affiche la raison et recharge les chiffres du serveur', async () => {
  const conflit = { saisi: '1000000.000', employes: '800000.000', valeur: '1000000.000', origine: 'saisi', ecart: '200000.000', conflit: true, propose: null }
  const avec = { ...SAISIES_CA, periode_id: 4, cases: [{ site_id: null, service_id: null, valeurs: { ca: conflit, marge: vierge } }] }
  const apres = { ...avec, cases: [{ site_id: null, service_id: null, valeurs: { ca: { ...conflit, employes: '900000.000' }, marge: vierge } }] }
  let vue: unknown = avec
  reponseGet = (url) => (url.searchParams.get('groupe') === 'ca_marge' ? vue : SAISIES_ACTIVITE)
  reponsePost = () => { vue = apres; return new Response(JSON.stringify({ detail: 'Ce conflit a changé : vérifiez les chiffres à jour.' }), { status: 409 }) }
  rendu(['import:read', 'import:write', 'marge:read', 'saisie:write'])
  fireEvent.click(await screen.findByRole('button', { name: 'Garder la saisie : CA, Global' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Ce conflit a changé')
  expect(await screen.findByText(/Employés : 900\s000 FCFA$/)).toBeInTheDocument()
})

test('conflit CA : le choix refusé garde sa raison même si le conflit a disparu', async () => {
  const conflit = { saisi: '1000000.000', employes: '800000.000', valeur: '1000000.000', origine: 'saisi', ecart: '200000.000', conflit: true, propose: null }
  const avec = { ...SAISIES_CA, periode_id: 4, cases: [{ site_id: null, service_id: null, valeurs: { ca: conflit, marge: vierge } }] }
  const apres = { ...avec, cases: [{ site_id: null, service_id: null, valeurs: { ca: { ...conflit, conflit: false }, marge: vierge } }] }
  let vue: unknown = avec
  reponseGet = (url) => (url.searchParams.get('groupe') === 'ca_marge' ? vue : SAISIES_ACTIVITE)
  reponsePost = () => { vue = apres; return new Response(JSON.stringify({ detail: 'Ce conflit a changé : vérifiez les chiffres à jour.' }), { status: 409 }) }
  rendu(['import:read', 'import:write', 'marge:read', 'saisie:write'])
  fireEvent.click(await screen.findByRole('button', { name: 'Garder la saisie : CA, Global' }))
  await waitFor(() => expect(screen.queryByText('1 conflit avec les employés')).not.toBeInTheDocument())
  expect(screen.getByRole('alert')).toHaveTextContent('Ce conflit a changé')
})

test('conflit CA : grille modifiée, le choix est bloqué ; le montant retenu reste au chiffre près', async () => {
  const conflit = { saisi: '1000.4', employes: '1000.2', valeur: '1000.2', origine: 'calcule', ecart: '0.2', conflit: true, propose: null }
  const avec = { ...SAISIES_CA, periode_id: 4, cases: [{ site_id: null, service_id: null, valeurs: { ca: conflit, marge: vierge } }] }
  reponseGet = (url) => (url.searchParams.get('groupe') === 'ca_marge' ? avec : SAISIES_ACTIVITE)
  rendu(['import:read', 'import:write', 'marge:read', 'saisie:write'])
  await ouvrirDonnees()
  const champ = await screen.findByLabelText(/^Marge : /)
  expect(screen.getByText(/^conflit, retenu : 1\s000,2$/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Prendre la somme des employés : CA, Global' })).toBeEnabled()
  fireEvent.change(champ, { target: { value: '5' } })
  expect(screen.getByRole('button', { name: 'Prendre la somme des employés : CA, Global' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Garder la saisie : CA, Global' })).toBeDisabled()
  expect(screen.getByText(/Enregistrez d’abord vos modifications/)).toBeInTheDocument()
})

test('conflit CA : prendre la somme des employés part au serveur et garde le niveau affiché', async () => {
  const conflit = { saisi: '1000', employes: '800', valeur: '800', origine: 'calcule', ecart: '200', conflit: true, propose: null }
  const avec = { ...SAISIES_CA, periode_id: 4, cases: [{ site_id: null, service_id: null, valeurs: { ca: conflit, marge: vierge } }] }
  const regle = { ...avec, cases: [{ site_id: null, service_id: null, valeurs: { ca: { ...conflit, saisi: null, conflit: false }, marge: vierge } }] }
  let vue: unknown = avec
  const niveaux: (string | null)[] = []
  reponseGet = (url) => {
    if (url.searchParams.get('groupe') !== 'ca_marge') return SAISIES_ACTIVITE
    niveaux.push(url.searchParams.get('niveau'))
    return vue
  }
  reponsePost = () => { vue = regle; return new Response(JSON.stringify(regle)) }
  rendu(['import:read', 'import:write', 'marge:read', 'saisie:write'])
  await ouvrirDonnees()
  fireEvent.click(await screen.findByRole('button', { name: 'Prendre la somme des employés : CA, Global' }))
  await waitFor(() => expect(screen.queryByText('1 conflit avec les employés')).not.toBeInTheDocument())
  expect(appels.find((a) => a.url.includes('/pilotage/saisies/conflit'))?.corps).toMatchObject({ choix: 'employes', saisie: '1000', employes: '800' })
  await waitFor(() => expect(niveaux).toContain(avec.niveau))
})

test('conflit CA : sans droit de saisie, le conflit se lit mais les choix ne sont pas proposés', async () => {
  const conflit = { saisi: '1000000.000', employes: '800000.000', valeur: '1000000.000', origine: 'saisi', ecart: '200000.000', conflit: true, propose: null }
  const avec = { ...SAISIES_CA, periode_id: 4, cases: [{ site_id: null, service_id: null, valeurs: { ca: conflit, marge: vierge } }] }
  reponseGet = (url) => (url.searchParams.get('groupe') === 'ca_marge' ? avec : SAISIES_ACTIVITE)
  rendu(['import:read', 'import:write', 'marge:read'])
  expect(await screen.findByText('1 conflit avec les employés')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Garder la saisie/ })).not.toBeInTheDocument()
})

test('données du mois : CA et marge saisis à plat, case vide calculée depuis les employés, corps du PUT', async () => {
  reponsePut = () => new Response(JSON.stringify({
    ...SAISIES_CA,
    periode_id: 4,
    niveau_enregistre: 'global',
    cases: [{ site_id: null, service_id: null, valeurs: {
      ca: { saisi: '1000000.000', employes: '800000.000', valeur: '1000000.000', origine: 'saisi', ecart: '200000.000' },
      marge: { saisi: '-50000.000', employes: null, valeur: '-50000.000', origine: 'saisi', ecart: null },
    } }],
    totaux: {
      ca: { valeur: '1000000.000', partiel: false, renseignes: 1, attendus: 1 },
      marge: { valeur: '-50000.000', partiel: false, renseignes: 1, attendus: 1 },
    },
    taux_marge: '-0.05',
  }))
  rendu()
  await ouvrirDonnees()
  expect(await screen.findByRole('heading', { name: 'DONNÉES — FÉVRIER 2026' })).toBeInTheDocument()
  expect(await screen.findByRole('tab', { name: 'Résultats financiers' })).toHaveAttribute('aria-selected', 'true')
  const ca = await screen.findByRole('textbox', { name: 'CA : Global' })
  const marge = screen.getByRole('textbox', { name: 'Marge : Global' })
  // Case vide : grise, valeur des employés en indication.
  expect(ca).toHaveValue('')
  expect(ca.getAttribute('placeholder')).toMatch(/^800\s000$/)
  expect(ca).toHaveAttribute('title', 'Somme des employés')
  expect(ca.closest('td')).toHaveClass('calcule')
  expect(marge.closest('td')).not.toHaveClass('calcule')
  expect(screen.getByRole('link', { name: 'Détail par employé' })).toHaveAttribute('href', '/admin/donnees')
  const enregistrer = screen.getByRole('button', { name: 'Enregistrer' })
  expect(enregistrer).toBeDisabled() // rien de modifié
  fireEvent.change(ca, { target: { value: '-1' } })
  expect(ca).toHaveAttribute('aria-invalid', 'true')
  expect(enregistrer).toBeDisabled()
  fireEvent.change(ca, { target: { value: '1 000 000' } })
  fireEvent.change(marge, { target: { value: '-50 000' } })
  fireEvent.click(enregistrer)
  await screen.findByText('Enregistré.')
  const envoi = appels.find((a) => a.url.includes('/pilotage/saisies') && a.corps)!
  expect(envoi.corps).toEqual({
    annee: 2026, mois: 2, groupe: 'ca_marge', niveau: 'global',
    cases: [{ site_id: null, service_id: null, valeurs: { ca: '1000000', marge: '-50000' } }],
  })
  // Champs remis au format affiché, taux et part non répartie donnés par le serveur.
  expect((screen.getByRole('textbox', { name: 'CA : Global' }) as HTMLInputElement).value).toMatch(/^1\s000\s000$/)
  expect(screen.getByText(/non réparti : 200\s000/)).toBeInTheDocument()
  expect(screen.getAllByText(/-5\s%/).length).toBeGreaterThan(0)
  expect(screen.queryByRole('tab', { name: 'Budgets' })).toBeNull()
  // Retour au choix du mois : la ligne Budgets dit l'état du mois.
  fireEvent.click(screen.getByRole('button', { name: 'Retour : Choix du mois' }))
  const budgets = (await screen.findByRole('rowheader', { name: 'Budgets' })).closest('tr')!
  expect(budgets).toHaveTextContent('Renseigné')
  expect(within(budgets).getByRole('button', { name: 'Modifier les budgets de février 2026 →' })).toBeInTheDocument()
})

test('changement de niveau : confirmation avant d’effacer les chiffres saisis, puis une ligne par site', async () => {
  reponsePut = (corps) => new Response(JSON.stringify({ ...SAISIES_CA, niveau: corps.niveau, niveau_enregistre: corps.niveau }))
  rendu()
  await ouvrirDonnees()
  const ca = await screen.findByRole('textbox', { name: 'CA : Global' })
  fireEvent.change(ca, { target: { value: '900000' } })
  fireEvent.click(screen.getByRole('radio', { name: 'Par site' }))
  const dialogue = screen.getByRole('dialog', { name: 'Changer de niveau de saisie ?' })
  expect(dialogue).toHaveTextContent('Les chiffres tapés et non enregistrés seront effacés.')
  // Annuler : on reste au niveau global, le chiffre tapé est gardé.
  fireEvent.click(within(dialogue).getByRole('button', { name: 'Annuler' }))
  expect(screen.getByRole('radio', { name: 'Global' })).toBeChecked()
  expect((screen.getByRole('textbox', { name: 'CA : Global' }) as HTMLInputElement).value).toMatch(/^900\s000$/)
  fireEvent.click(screen.getByRole('radio', { name: 'Par site' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Changer de niveau de saisie ?' })).getByRole('button', { name: 'Changer de niveau' }))
  expect(screen.getByRole('radio', { name: 'Par site' })).toBeChecked()
  // Le niveau choisi est demandé au serveur ; la grille par site arrive avec sa réponse.
  fireEvent.change(await screen.findByRole('textbox', { name: 'CA : Douala' }), { target: { value: '600 000' } })
  expect(appels.some((a) => a.url.includes('/pilotage/saisies') && a.url.includes('niveau=site'))).toBe(true)
  expect(screen.queryByRole('textbox', { name: 'CA : Global' })).toBeNull()
  expect(screen.getByRole('textbox', { name: 'CA : Yaoundé' })).toHaveValue('')
  // Total recalculé en local, incomplet tant qu'un site n'est pas renseigné.
  expect(within(screen.getByRole('row', { name: /TOTAL/ })).getByText('partiel (1 site sur 2)')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await screen.findByText('Enregistré.')
  const envoi = appels.find((a) => a.url.includes('/pilotage/saisies') && a.corps)!
  expect(envoi.corps).toEqual({
    annee: 2026, mois: 2, groupe: 'ca_marge', niveau: 'site',
    cases: [
      { site_id: 1, service_id: null, valeurs: { ca: '600000', marge: null } },
      { site_id: 2, service_id: null, valeurs: { ca: null, marge: null } },
    ],
  })
})

test('OR, devis, factures : total partiel, part non répartie, erreur du serveur affichée', async () => {
  reponsePut = () => new Response(JSON.stringify({ detail: 'Mois clos : saisie impossible.' }), { status: 409 })
  rendu()
  await ouvrirDonnees()
  fireEvent.click(await screen.findByRole('tab', { name: 'Résultats d’activité' }))
  expect(await screen.findByRole('textbox', { name: 'OR : Douala' })).toHaveValue('500')
  expect(screen.getByRole('radio', { name: 'Par site' })).toBeChecked()
  expect(screen.getByText(/non réparti : 20/)).toBeInTheDocument()
  const total = within(screen.getByRole('row', { name: /TOTAL/ }))
  expect(total.getAllByText('partiel (1 site sur 2)')).toHaveLength(2)
  expect(total.getByText('partiel (0 site sur 2)')).toBeInTheDocument()
  fireEvent.change(screen.getByRole('textbox', { name: 'Factures : Yaoundé' }), { target: { value: '70' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Mois clos')
})

test('sans le droit marge : pas d’onglet CA et marge, on arrive sur l’activité', async () => {
  rendu(['import:read', 'import:write', 'saisie:write'])
  expect(await screen.findByRole('rowheader', { name: 'Résultats d’activité' })).toBeInTheDocument()
  expect(screen.queryByRole('rowheader', { name: 'Résultats financiers' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Saisir les résultats d’activité de février 2026 →' }))
  await screen.findByRole('tab', { name: 'Résultats d’activité' })
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'OR : Douala' })).toBeInTheDocument())
  expect(screen.queryByRole('tab', { name: 'Résultats financiers' })).toBeNull()
  expect(screen.getByRole('tab', { name: 'Résultats d’activité' })).toHaveAttribute('aria-selected', 'true')
})

test('sans le droit de lecture des imports : seule la carte Budgets, aucune grille demandée', async () => {
  rendu(['saisie:write'])
  await screen.findByRole('button', { name: 'Modifier les budgets de février 2026 →' })
  expect(screen.queryByRole('button', { name: 'Saisir les résultats financiers de février 2026 →' })).toBeNull()
  expect(appels.some((a) => a.url.includes('/pilotage/saisies'))).toBe(false)
})

test('changement de niveau : la grille est pré-remplie par la proposition du serveur et la part à répartir est affichée', async () => {
  reponseGet = (url) => {
    const niveau = url.searchParams.get('niveau') ?? 'global'
    if (niveau === 'global') return { ...SAISIES_CA, niveau_enregistre: 'global', niveau_par_defaut: false }
    return {
      ...SAISIES_CA, niveau, niveau_enregistre: 'global', niveau_par_defaut: false,
      a_repartir: { marge: '50000.000' },
      cases: [{ site_id: 1, service_id: null, valeurs: { ca: { ...vierge, propose: '600000.000' }, marge: vierge } }],
    }
  }
  rendu()
  await ouvrirDonnees()
  await screen.findByRole('textbox', { name: 'CA : Global' })
  fireEvent.click(screen.getByRole('radio', { name: 'Par site' })) // rien de tapé : pas de confirmation
  const douala = await screen.findByRole('textbox', { name: 'CA : Douala' })
  expect((douala as HTMLInputElement).value).toMatch(/^600\s000$/)
  expect(screen.getByRole('textbox', { name: 'CA : Yaoundé' })).toHaveValue('')
  expect(screen.getByText(/À répartir : Marge 50\s000/)).toBeInTheDocument()
  // La proposition n'est pas enregistrée : le bouton est actif.
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
})

test('collage d’un bloc Excel, Entrée vers la case du dessous', async () => {
  rendu()
  await ouvrirDonnees()
  fireEvent.click(await screen.findByRole('tab', { name: 'Résultats d’activité' }))
  const orDouala = await screen.findByRole('textbox', { name: 'OR : Douala' })
  orDouala.focus()
  fireEvent.keyDown(orDouala, { key: 'Enter' })
  expect(screen.getByRole('textbox', { name: 'OR : Yaoundé' })).toHaveFocus()
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'OR : Yaoundé' }), { key: 'Enter', shiftKey: true })
  expect(orDouala).toHaveFocus()
  // Deux lignes, trois colonnes, milliers et virgule acceptés ; une ligne de trop est ignorée.
  const bloc = '10\t1 200,5\t30\n40\t50\t60\n70\t80\t90'
  fireEvent.paste(orDouala, { clipboardData: { getData: () => bloc } })
  expect((screen.getByRole('textbox', { name: 'Devis : Douala' }) as HTMLInputElement).value).toMatch(/^1\s200,5$/)
  expect(screen.getByRole('textbox', { name: 'Factures : Yaoundé' })).toHaveValue('60')
  expect(screen.getByText(/6 cases collées ; 1 ligne hors de la grille ignorée/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
})

test('par site et service : lignes rangées par site avec leur total, clavier et collage continus d’un site à l’autre', async () => {
  const cases = SITES.flatMap((si) => [{ id: 1 }, { id: 2 }].map((se, k) => {
    const pleine = (v: string) => (si.id === 1 ? { ...vierge, saisi: v, valeur: v, origine: 'saisi' } : vierge)
    return { site_id: si.id, service_id: se.id, valeurs: { obj_factures: pleine(k === 0 ? '100.000' : '200.000'), obj_productivite: pleine(k === 0 ? '10.000' : '20.000') } }
  }))
  const CELLULES = {
    ...SAISIES_ACTIVITE, groupe: 'obj_activite', indicateurs: ['obj_factures', 'obj_productivite'], niveau: 'cellule', niveau_enregistre: 'cellule',
    services: [{ id: 1, libelle: 'SAV PL', productif: true }, { id: 2, libelle: 'Atelier', productif: true }], cases,
    totaux: { obj_factures: { valeur: '300.000', partiel: true, renseignes: 2, attendus: 4 }, obj_productivite: { valeur: '15.000', partiel: true, renseignes: 2, attendus: 4 } },
  }
  reponseGet = (a) => {
    const g = a.searchParams.get('groupe')
    return g === 'obj_activite' ? CELLULES : g === 'activite' ? SAISIES_ACTIVITE : SAISIES_CA
  }
  rendu()
  await ouvrirDonnees()
  fireEvent.click(await screen.findByRole('tab', { name: 'Objectifs d’activité' }))
  const douala = (await screen.findByText('Douala')).closest('tr')!
  // Sous-total du site : les objectifs s'additionnent, la productivité se moyenne.
  expect(within(douala).getByText('300')).toBeInTheDocument()
  expect(within(douala).getByText(/^15/)).toBeInTheDocument()
  expect(within(douala).queryByRole('textbox')).toBeNull()
  expect(within(screen.getByText('Yaoundé').closest('tr')!).queryByRole('textbox')).toBeNull()
  // Le service seul à l'écran, le libellé complet pour les lecteurs d'écran.
  expect(screen.getAllByRole('rowheader', { name: 'Atelier' })).toHaveLength(2)
  const fin = screen.getByRole('textbox', { name: 'Objectif factures : Douala — Atelier' })
  fin.focus()
  fireEvent.keyDown(fin, { key: 'Enter' })
  const suite = screen.getByRole('textbox', { name: 'Objectif factures : Yaoundé — SAV PL' })
  expect(suite).toHaveFocus()
  fireEvent.paste(fin, { clipboardData: { getData: () => '1\n2\n3' } })
  expect(fin).toHaveValue('1')
  expect(suite).toHaveValue('2')
  expect(screen.getByRole('textbox', { name: 'Objectif factures : Yaoundé — Atelier' })).toHaveValue('3')
  // Le total du site suit la saisie : 100 + 1 pour Douala.
  expect(within(douala).getByText('101')).toBeInTheDocument()
})

test('changement de mois depuis la page de données : onglet gardé, confirmation si la saisie n’est pas enregistrée, bornes', async () => {
  rendu()
  await ouvrirDonnees()
  fireEvent.click(await screen.findByRole('tab', { name: 'Résultats d’activité' }))
  await screen.findByRole('textbox', { name: 'OR : Yaoundé' })
  const zone = screen.getByRole('group', { name: 'Mois affiché' })
  fireEvent.click(within(zone).getByRole('button', { name: 'Mois suivant' }))
  expect(await screen.findByRole('heading', { name: 'DONNÉES — MARS 2026' })).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'Résultats d’activité' })).toHaveAttribute('aria-selected', 'true')
  await waitFor(() => expect(appels.some((a) => a.url.includes('groupe=activite') && a.url.includes('mois=3'))).toBe(true))
  // Saisie non enregistrée : on demande avant de changer, et annuler la garde.
  const yaounde = await screen.findByRole('textbox', { name: 'OR : Yaoundé' })
  fireEvent.change(yaounde, { target: { value: '70' } })
  fireEvent.change(within(zone).getByLabelText('Mois'), { target: { value: '5' } })
  const dialogue = screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })
  fireEvent.click(within(dialogue).getByRole('button', { name: 'Annuler' }))
  expect(screen.getByRole('heading', { name: 'DONNÉES — MARS 2026' })).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'OR : Yaoundé' })).toHaveValue('70')
  fireEvent.change(within(zone).getByLabelText('Mois'), { target: { value: '5' } })
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })).getByRole('button', { name: 'Quitter sans enregistrer' }))
  expect(await screen.findByRole('heading', { name: 'DONNÉES — MAI 2026' })).toBeInTheDocument()
  expect(await screen.findByRole('textbox', { name: 'OR : Yaoundé' })).toHaveValue('')
  // « Plusieurs mois » n'a pas de sens ici ; les flèches s'arrêtent aux bornes de la liste.
  const moisListe = within(zone).getByLabelText('Mois') as HTMLSelectElement
  expect(moisListe.options).toHaveLength(12)
  const anneeListe = within(zone).getByLabelText('Année') as HTMLSelectElement
  fireEvent.change(anneeListe, { target: { value: anneeListe.options[0].value } })
  fireEvent.change(moisListe, { target: { value: '1' } })
  await waitFor(() => expect(within(zone).getByRole('button', { name: 'Mois précédent' })).toBeDisabled())
})

test('validation identique au serveur : 12 décimales au plus, erreur visible sur la case', async () => {
  rendu()
  await ouvrirDonnees()
  fireEvent.click(await screen.findByRole('tab', { name: 'Résultats d’activité' }))
  const or = await screen.findByRole('textbox', { name: 'OR : Yaoundé' })
  fireEvent.change(or, { target: { value: '1,123456789012' } })
  expect(or).not.toHaveAttribute('aria-invalid')
  fireEvent.change(or, { target: { value: '1,1234567890123' } })
  expect(or).toHaveAttribute('aria-invalid', 'true')
  expect(or).toHaveAccessibleDescription('Valeur invalide')
  expect(screen.getByText(/1 valeur invalide :/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  fireEvent.change(or, { target: { value: '1 234 567 890 123 456' } }) // 16 chiffres
  expect(or).toHaveAttribute('aria-invalid', 'true')
})

test('saisie en cours gardée au rechargement, alerte en quittant, confirmation en changeant de mois, Ctrl+S', async () => {
  reponsePut = (corps) => new Response(JSON.stringify({ ...SAISIES_ACTIVITE, niveau: corps.niveau }))
  let serveur = '500.000'
  reponseGet = () => ({
    ...SAISIES_ACTIVITE,
    cases: [{ ...SAISIES_ACTIVITE.cases[0], valeurs: { ...SAISIES_ACTIVITE.cases[0].valeurs, or: { ...vierge, saisi: serveur, valeur: serveur, origine: 'saisi' } } }, SAISIES_ACTIVITE.cases[1]],
  })
  const qc = rendu()
  await ouvrirDonnees()
  fireEvent.click(await screen.findByRole('tab', { name: 'Résultats d’activité' }))
  const yaounde = await screen.findByRole('textbox', { name: 'OR : Yaoundé' })
  const alerte = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }
  expect(alerte()).toBe(false)
  fireEvent.change(yaounde, { target: { value: '70' } })
  expect(alerte()).toBe(true)
  // Rechargement : la case tapée reste, la case intacte reprend la valeur du serveur.
  serveur = '900.000'
  await act(async () => { await qc.invalidateQueries({ queryKey: ['saisies'] }) })
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'OR : Douala' })).toHaveValue('900'))
  expect(screen.getByRole('textbox', { name: 'OR : Yaoundé' })).toHaveValue('70')
  // Revenir au choix du mois : confirmation, annuler garde la saisie.
  fireEvent.click(screen.getByRole('button', { name: 'Retour : Choix du mois' }))
  const dialogue = screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })
  fireEvent.click(within(dialogue).getByRole('button', { name: 'Annuler' }))
  expect(screen.getByRole('heading', { name: 'DONNÉES — FÉVRIER 2026' })).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'OR : Yaoundé' })).toHaveValue('70')
  // Ctrl+S enregistre.
  fireEvent.keyDown(window, { key: 's', ctrlKey: true })
  await screen.findByText('Enregistré.')
  expect(appels.some((a) => a.url.includes('/pilotage/saisies') && a.corps)).toBe(true)
  expect(alerte()).toBe(false)
})

test('données du mois : modèle sur plusieurs mois sans date, une seule action principale, mois choisi dans la frise', async () => {
  rendu()
  const lien = await screen.findByRole('link', { name: 'modèle sur plusieurs mois' })
  expect(lien.getAttribute('href')).toMatch(/modele\.xlsx\?$/)
  // Paie manquante d'un mois passé : l'import est l'action principale, les autres restent secondaires.
  const primaires = () => document.querySelectorAll('.donnees-mois .bouton-primaire')
  await waitFor(() => expect(primaires()).toHaveLength(1))
  expect(primaires()[0]).toHaveTextContent('Importer l’export de paie')
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Données du mois — Février 2026')
  fireEvent.click(screen.getByRole('button', { name: 'Mai : Incomplet' }))
  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent('Données du mois — Mai 2026')
  expect(screen.getByRole('button', { name: 'Mai : Incomplet' })).toHaveAttribute('aria-pressed', 'true')
})

test('données du mois : paie intégrée, « Remplacer le fichier » secondaire lance l’import du nouveau fichier', async () => {
  rendu()
  fireEvent.click(await screen.findByRole('button', { name: 'Janvier : Incomplet' }))
  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent('Données du mois — Janvier 2026')
  const ligne = screen.getByRole('row', { name: /Paie du mois/ })
  expect(within(ligne).getByText('Intégrée')).toBeInTheDocument()
  const remplacer = within(ligne).getByRole('button', { name: 'Remplacer le fichier' })
  expect(remplacer).toHaveClass('bouton-secondaire')
  expect(within(ligne).queryByRole('button', { name: 'Importer l’export de paie' })).toBeNull()
  const entree = ligne.querySelector('input[type="file"]') as HTMLInputElement
  const clic = vi.spyOn(entree, 'click')
  fireEvent.click(remplacer)
  expect(clic).toHaveBeenCalled()
})

test('consultation seule : état du mois visible, ni import, ni saisie, ni modèle à remplir', async () => {
  rendu(['import:read', 'saisie:read', 'marge:read'])
  await waitFor(() => expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Données du mois — Février 2026'))
  await screen.findByRole('rowheader', { name: 'Budgets' })
  expect(document.querySelectorAll('.donnees-mois button, .donnees-mois input[type="file"]')).toHaveLength(0)
  expect(screen.queryByRole('link', { name: 'modèle sur plusieurs mois' })).toBeNull()
})
