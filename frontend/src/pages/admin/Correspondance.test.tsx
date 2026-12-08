import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Correspondance from './Correspondance'
import { erreurApi, monter, type Appel } from './testSupport'

const PERMS = ['referentiel:write']
const COLONNES = {
  annee: 2026, mois: 11, en_attente: false,
  colonnes: [
    { id: null, colonne: 'PRIME PANIER', rubrique_id: null, rubrique: null, ignoree: false, etat: 'a_traiter', rubrique_inactive: false, unite: null, total: '180000' },
    { id: null, colonne: 'INDEMNITE TRANSPORT', rubrique_id: null, rubrique: null, ignoree: false, etat: 'a_traiter', rubrique_inactive: false, unite: null, total: '41300.5' },
    { id: 1, colonne: 'BRUT', rubrique_id: 5, rubrique: 'Brut Réel', ignoree: false, etat: 'additionnee', rubrique_inactive: false, unite: 'FCFA', total: '101234.567' },
    { id: 2, colonne: 'COMMISSIONS', rubrique_id: 6, rubrique: 'Commission', ignoree: false, etat: 'additionnee', rubrique_inactive: false, unite: 'FCFA', total: null },
    { id: 3, colonne: 'NET A PAYER', rubrique_id: null, rubrique: null, ignoree: true, etat: 'ignoree', rubrique_inactive: false, unite: null, total: '900000' },
  ],
  groupes: [
    { etat: 'a_traiter', nombre: 2, total: null },
    { etat: 'additionnee', nombre: 2, total: '101234.567' },
    { etat: 'ignoree', nombre: 1, total: null },
  ],
  a_traiter: ['INDEMNITE TRANSPORT', 'PRIME PANIER'],
}
const RUBRIQUES = {
  annee: 2026, annees: [2026], mois_annee: 11, groupes: [],
  rubriques: [
    { id: 5, libelle: 'Brut Réel', unite: 'FCFA', ordre: 1, actif: true, moteur: true, nature: 'paie', groupe: 'Paie', mois_remplis: 11, colonnes_paie: ['BRUT'], jamais_remplie: false },
    { id: 6, libelle: 'Commission', unite: 'FCFA', ordre: 2, actif: true, moteur: true, nature: 'paie', groupe: 'Paie', mois_remplis: 11, colonnes_paie: ['COMMISSIONS'], jamais_remplie: false },
    { id: 7, libelle: 'Panier', unite: 'FCFA', ordre: 3, actif: true, moteur: false, nature: 'paie', groupe: 'Paie', mois_remplis: 0, colonnes_paie: [], jamais_remplie: true },
    { id: 8, libelle: 'Ancienne', unite: 'FCFA', ordre: 4, actif: false, moteur: false, nature: 'paie', groupe: 'Paie', mois_remplis: 0, colonnes_paie: [], jamais_remplie: true },
    { id: 9, libelle: 'OR', unite: 'nombre', ordre: 5, actif: true, moteur: false, nature: 'activite', groupe: 'Résultat d’activité', mois_remplis: 3, colonnes_paie: null, jamais_remplie: false },
  ],
}

const servir = (donnees = COLONNES) => (a: Appel) => {
  if (a.method === 'POST') return { id: 40, colonne: a.body?.colonne, rubrique_id: a.body?.rubrique_id ?? null, rubrique: 'Panier', ignoree: !!a.body?.ignoree }
  if (a.method === 'PUT') return { id: Number(a.url.split('/').pop()), colonne: a.body?.colonne, rubrique_id: a.body?.rubrique_id ?? null, rubrique: null, ignoree: !!a.body?.ignoree }
  if (a.url.includes('/correspondance-paie/colonnes')) return donnees
  if (a.url.includes('/rubriques/liste')) return RUBRIQUES
  return {}
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET')

afterEach(() => vi.restoreAllMocks())

test('groupes À traiter, Additionnées, Ignorées (repliée) avec les totaux exacts du mois', async () => {
  monter(<Correspondance />, PERMS, servir())
  const brut = await screen.findByRole('row', { name: /BRUT/ })
  expect(within(brut).getByText('101 234,567 FCFA')).toBeInTheDocument()
  expect(within(brut).getByRole('link', { name: 'Brut Réel' })).toHaveAttribute('href', '/admin/rubriques')
  expect(within(brut).getByText('Additionnée')).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: /Total novembre/ })).toBeInTheDocument()
  // groupe « À traiter » d'abord ; total de groupe en FCFA seulement (unité des colonnes à traiter inconnue)
  const parents = screen.getAllByRole('button', { name: /\(\d+\)$/ })
  expect(parents.map((b) => b.textContent?.replace(/^\S+\s/, ''))).toEqual(['À traiter (2)', 'Additionnées (2)', 'Ignorées (1)'])
  expect(within(parents[1].closest('tr')!).getByText('101 234,567 FCFA')).toBeInTheDocument()
  expect(within(screen.getByRole('row', { name: /PRIME PANIER/ })).getByText('180 000')).toBeInTheDocument()
  // colonne connue absente du fichier : tiret
  expect(within(screen.getByRole('row', { name: /COMMISSIONS/ })).getByText('—')).toBeInTheDocument()
  // Ignorées repliée par défaut, se déplie
  expect(screen.queryByRole('row', { name: /NET A PAYER/ })).toBeNull()
  expect(parents[2]).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(parents[2])
  expect(within(screen.getByRole('row', { name: /NET A PAYER/ })).getByText('Ignorée')).toBeInTheDocument()
})

test('avis « Traiter » : ouvre la première colonne à traiter ; choix obligatoire ; additionnée dans une rubrique', async () => {
  const appels = monter(<Correspondance />, PERMS, servir())
  const avis = (await screen.findByText(/ne sont ni additionnées ni ignorées/)).closest('p')!
  expect(avis).toHaveTextContent('2 colonnes du fichier de paie de novembre')
  fireEvent.click(within(avis).getByRole('button', { name: 'Traiter' }))
  const fiche = within(await screen.findByRole('region', { name: 'INDEMNITE TRANSPORT' }))
  expect(fiche.getByText(/À traiter · 41 300,5 en novembre/)).toBeInTheDocument()
  fireEvent.click(fiche.getByRole('button', { name: 'Enregistrer' }))
  expect(await fiche.findByText('Choisissez quoi faire de cette colonne.')).toBeInTheDocument()
  fireEvent.click(fiche.getByRole('radio', { name: /L’additionner/ }))
  fireEvent.click(fiche.getByRole('button', { name: 'Enregistrer' }))
  expect(await fiche.findByText('Choisissez la rubrique.')).toBeInTheDocument()
  await waitFor(() => expect(fiche.getAllByRole('option')).toHaveLength(4))
  // rubriques de paie actives seulement
  expect(fiche.getAllByRole('option').map((o) => o.textContent)).toEqual(['— à choisir —', 'Brut Réel', 'Commission', 'Panier'])
  fireEvent.change(fiche.getByLabelText('Rubrique'), { target: { value: '7' } })
  fireEvent.click(fiche.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0]).toMatchObject({ method: 'POST', body: { colonne: 'INDEMNITE TRANSPORT', rubrique_id: 7 } })
  expect(await screen.findByText('INDEMNITE TRANSPORT : modifications enregistrées.')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'INDEMNITE TRANSPORT' })).toBeNull()
})

test('une colonne additionnée passe en ignorée (PUT) ; erreur du serveur sous le formulaire', async () => {
  let refus = true
  const appels = monter(<Correspondance />, PERMS, (a) => {
    if (a.method === 'PUT' && refus) {
      refus = false
      return erreurApi(409, 'Cette colonne de paie est déjà associée à une rubrique')
    }
    return servir()(a)
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier BRUT' }))
  const fiche = within(await screen.findByRole('region', { name: 'BRUT' }))
  expect(fiche.getByRole('radio', { name: /L’additionner/ })).toBeChecked()
  fireEvent.click(fiche.getByRole('radio', { name: /L’ignorer/ }))
  expect(fiche.getByText('Non enregistré')).toBeInTheDocument()
  fireEvent.click(fiche.getByRole('button', { name: 'Enregistrer' }))
  expect(await fiche.findByText('Cette colonne de paie est déjà associée à une rubrique')).toBeInTheDocument()
  fireEvent.click(fiche.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(2))
  expect(ecritures(appels)[1]).toMatchObject({ method: 'PUT', body: { colonne: 'BRUT', ignoree: true } })
  expect(ecritures(appels)[1].url).toMatch(/correspondance-paie\/1$/)
})

test('quitter une fiche modifiée demande confirmation', async () => {
  monter(<Correspondance />, PERMS, servir())
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier BRUT' }))
  const fiche = within(await screen.findByRole('region', { name: 'BRUT' }))
  fireEvent.click(fiche.getByRole('radio', { name: /L’ignorer/ }))
  fireEvent.click(fiche.getByRole('button', { name: 'Annuler' }))
  expect(await screen.findByText('Les modifications de cette fiche seront perdues.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Quitter sans enregistrer' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'BRUT' })).toBeNull())
})

test('aucun fichier lu : message, ni avis ni tableau', async () => {
  monter(<Correspondance />, PERMS, servir({ annee: null, mois: null, colonnes: [], groupes: [], a_traiter: [] } as never))
  expect(await screen.findByText(/elles apparaissent avec le premier fichier de paie importé/)).toBeInTheDocument()
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.queryByText(/ni additionnées ni ignorées/)).toBeNull()
})

test('rubrique désactivée : colonne à traiter avec son statut ; fichier en attente : avis de renvoi après un choix', async () => {
  const donnees = {
    ...COLONNES, en_attente: true,
    colonnes: [
      ...COLONNES.colonnes.filter((c) => c.colonne !== 'COMMISSIONS'),
      { id: 2, colonne: 'COMMISSIONS', rubrique_id: 8, rubrique: 'Ancienne', ignoree: false, etat: 'a_traiter', rubrique_inactive: true, unite: 'FCFA', total: '5' },
    ],
  }
  monter(<Correspondance />, PERMS, servir(donnees as typeof COLONNES))
  const ligne = await screen.findByRole('row', { name: /COMMISSIONS/ })
  expect(within(ligne).getByText('Rubrique désactivée')).toBeInTheDocument()
  expect(within(ligne).getByText('5 FCFA')).toBeInTheDocument()
  expect(screen.queryByText(/renvoyez-le/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Modifier COMMISSIONS' }))
  const fiche = within(await screen.findByRole('region', { name: 'COMMISSIONS' }))
  expect(fiche.getByText(/« Ancienne » désactivée : comptée nulle part/)).toBeInTheDocument()
  fireEvent.click(fiche.getByRole('radio', { name: /L’ignorer/ }))
  fireEvent.click(fiche.getByRole('button', { name: 'Enregistrer' }))
  const avis = (await screen.findByText(/renvoyez-le/)).closest('p')!
  expect(avis).toHaveTextContent('Le fichier de paie de novembre en attente a été lu avant ce changement')
  expect(within(avis).getByRole('link', { name: 'Renseigner des données' })).toHaveAttribute('href', '/admin/saisie')
})
