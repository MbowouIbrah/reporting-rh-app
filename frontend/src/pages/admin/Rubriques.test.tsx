import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Rubriques from './Rubriques'
import { monter, type Appel } from './testSupport'

const PERMS = ['referentiel:write']
const r = <T extends { id: number }>(o: T) => ({ unite: 'FCFA', ordre: 1, actif: true, moteur: false, nature: 'paie', groupe: 'Paie', mois_remplis: 2, colonnes_paie: [], jamais_remplie: false, ...o })
const RUBRIQUES = {
  annee: 2026, annees: [2026], mois_annee: 2,
  groupes: [],
  rubriques: [
    r({ id: 5, libelle: 'Brut Réel', moteur: true, colonnes_paie: ['BRUT'] }),
    r({ id: 6, libelle: 'Frais de mission', colonnes_paie: ['DEPALCEMENT PRO', 'RAPPEL DEPLAC. PRO'] }),
    r({ id: 7, libelle: 'Panier', mois_remplis: 0, jamais_remplie: true }),
    r({ id: 9, libelle: 'OR', unite: 'nombre', nature: 'activite', groupe: 'Résultat d’activité', colonnes_paie: null }),
    r({ id: 10, libelle: 'CA', nature: 'activite', groupe: 'Résultat financier', colonnes_paie: null, moteur: true }),
  ],
}
const COLONNES = {
  annee: 2026, mois: 2, groupes: [], a_traiter: ['PRIME PANIER'],
  colonnes: [
    { id: 1, colonne: 'BRUT', rubrique_id: 5, rubrique: 'Brut Réel', ignoree: false, etat: 'additionnee', total: '10' },
    { id: 2, colonne: 'DEPALCEMENT PRO', rubrique_id: 6, rubrique: 'Frais de mission', ignoree: false, etat: 'additionnee', total: '1' },
    { id: 3, colonne: 'RAPPEL DEPLAC. PRO', rubrique_id: 6, rubrique: 'Frais de mission', ignoree: false, etat: 'additionnee', total: '1' },
    { id: 4, colonne: 'ACOMPTE', rubrique_id: null, rubrique: null, ignoree: true, etat: 'ignoree', total: '5' },
    { id: null, colonne: 'PRIME PANIER', rubrique_id: null, rubrique: null, ignoree: false, etat: 'a_traiter', total: '7' },
  ],
}

const servir = (a: Appel) => {
  if (a.method === 'POST' && a.url.endsWith('/parametrage/rubriques')) return r({ id: 50, ...a.body, mois_remplis: 0, jamais_remplie: true })
  if (a.method !== 'GET') return {}
  if (a.url.includes('/rubriques/liste')) return RUBRIQUES
  if (a.url.includes('/a-traiter')) return { annee: 2026, mois: 2, nombre: 1, colonnes: ['PRIME PANIER'] }
  if (a.url.includes('/correspondance-paie/colonnes')) return COLONNES
  return {}
}
const ecritures = (appels: Appel[]) => appels.filter((a) => a.method !== 'GET')

afterEach(() => vi.restoreAllMocks())

test('rubriques groupées par nature : mois remplis, colonnes qui les alimentent, statut', async () => {
  monter(<Rubriques />, PERMS, servir)
  const frais = await screen.findByRole('row', { name: /Frais de mission/ })
  expect(within(frais).getByText('2 sur 2')).toBeInTheDocument()
  expect(within(frais).getByText('DEPALCEMENT PRO')).toBeInTheDocument()
  expect(within(frais).getByText('RAPPEL DEPLAC. PRO')).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: /Mois remplis en 2026/ })).toBeInTheDocument()
  const panier = screen.getByRole('row', { name: /Panier/ })
  expect(within(panier).getByText('Aucune colonne de paie')).toBeInTheDocument()
  expect(within(panier).getByText('Jamais remplie')).toBeInTheDocument()
  expect(within(screen.getByRole('row', { name: /^OR/ })).getByText('Saisie dans l’application')).toBeInTheDocument()
  const groupes = screen.getAllByRole('button', { name: /\(\d+\)$/ }).map((b) => b.textContent?.replace(/^\S+\s/, ''))
  expect(groupes).toEqual(['Paie (3)', 'Résultat financier (1)', 'Résultat d’activité (1)'])
  expect(screen.getByText('1 jamais remplie')).toBeInTheDocument()
  // avis des colonnes de paie à rattacher
  const avis = (await screen.findByText(/n’est additionnée dans aucune rubrique/)).closest('p')!
  expect(avis).toHaveTextContent('1 colonne du fichier de paie n’est additionnée dans aucune rubrique (PRIME PANIER).')
  expect(within(avis).getByRole('link', { name: 'La rattacher' })).toHaveAttribute('href', '/admin/correspondance')
})

test('nouvelle rubrique : champs obligatoires, unité cohérente avec la nature, création', async () => {
  const appels = monter(<Rubriques />, PERMS, servir)
  await screen.findByRole('row', { name: /Panier/ })
  fireEvent.click(screen.getByRole('button', { name: 'Nouvelle rubrique' }))
  const fiche = within(await screen.findByRole('region', { name: 'Nouvelle rubrique' }))
  fireEvent.click(fiche.getByRole('button', { name: 'Créer' }))
  expect(await fiche.findByText('Indiquez le libellé de la rubrique.')).toBeInTheDocument()
  expect(fiche.getByText('Choisissez la nature.')).toBeInTheDocument()
  expect(fiche.getByText('Choisissez l’unité.')).toBeInTheDocument()
  fireEvent.change(fiche.getByLabelText('Libellé *'), { target: { value: 'panier' } })
  fireEvent.click(fiche.getByRole('radio', { name: 'Paie' }))
  fireEvent.click(fiche.getByRole('radio', { name: 'Nombre' }))
  fireEvent.click(fiche.getByRole('button', { name: 'Créer' }))
  expect(await fiche.findByText('Une rubrique porte déjà ce libellé.')).toBeInTheDocument()
  expect(fiche.getByText('Une rubrique de paie est en FCFA ou en jours.')).toBeInTheDocument()
  expect(ecritures(appels)).toHaveLength(0)
  fireEvent.change(fiche.getByLabelText('Libellé *'), { target: { value: ' Transport ' } })
  fireEvent.click(fiche.getByRole('radio', { name: 'FCFA' }))
  fireEvent.click(fiche.getByRole('button', { name: 'Créer' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0]).toMatchObject({ method: 'POST', body: { libelle: 'Transport', unite: 'FCFA', nature: 'paie' } })
  expect(await screen.findByText('Rubrique « Transport » créée.')).toBeInTheDocument()
})

test('rubrique lue par les indicateurs : pas de désactivation ; saisie dans l’application : renvoi vers la saisie', async () => {
  monter(<Rubriques />, PERMS, servir)
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier CA' }))
  const fiche = within(await screen.findByRole('region', { name: 'CA' }))
  expect(fiche.getByText('Utilisée par les indicateurs : ne peut pas être désactivée.')).toBeInTheDocument()
  expect(fiche.queryByRole('button', { name: 'Désactiver' })).toBeNull()
  expect(fiche.getByRole('link', { name: 'Renseigner des données' })).toHaveAttribute('href', '/admin/saisie')
})

test('désactivation avec confirmation quand la rubrique a des valeurs, puis « Annuler »', async () => {
  const appels = monter(<Rubriques />, PERMS, servir)
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Frais de mission' }))
  const fiche = within(await screen.findByRole('region', { name: 'Frais de mission' }))
  await waitFor(() => expect(fiche.getByRole('button', { name: 'Désactiver' })).toBeEnabled())
  fireEvent.click(fiche.getByRole('button', { name: 'Désactiver' }))
  const dialogue = within(await screen.findByRole('dialog', { name: 'Désactiver « Frais de mission » ?' }))
  expect(dialogue.getByText(/Elle a des valeurs sur 2 mois en 2026/)).toBeInTheDocument()
  fireEvent.click(dialogue.getByRole('button', { name: 'Désactiver' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(1))
  expect(ecritures(appels)[0]).toMatchObject({ method: 'PUT', body: { actif: false } })
  expect(ecritures(appels)[0].url).toMatch(/rubriques\/6$/)
  expect(await screen.findByText('Rubrique « Frais de mission » désactivée.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(2))
  expect(ecritures(appels)[1]).toMatchObject({ method: 'PUT', body: { actif: true } })
})

test('colonnes de paie de la fiche : doublon refusé, ajout et retrait enregistrés', async () => {
  const appels = monter(<Rubriques />, PERMS, servir)
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Frais de mission' }))
  const fiche = within(await screen.findByRole('region', { name: 'Frais de mission' }))
  const champ = fiche.getByLabelText('Colonne de paie à ajouter')
  await waitFor(() => expect(appels.some((a) => a.url.includes('/correspondance-paie/colonnes'))).toBe(true))
  fireEvent.change(champ, { target: { value: 'brut' } })
  fireEvent.keyDown(champ, { key: 'Enter' })
  expect(await fiche.findByText('Cette colonne est déjà additionnée dans « Brut Réel ».')).toBeInTheDocument()
  fireEvent.change(champ, { target: { value: 'rappel deplac. pro' } })
  fireEvent.click(fiche.getByRole('button', { name: 'Ajouter' }))
  expect(await fiche.findByText('Ce nom est déjà dans la liste.')).toBeInTheDocument()
  fireEvent.change(champ, { target: { value: ' acompte ' } })
  fireEvent.click(fiche.getByRole('button', { name: 'Ajouter' }))
  fireEvent.change(champ, { target: { value: 'prime panier' } })
  fireEvent.click(fiche.getByRole('button', { name: 'Ajouter' }))
  fireEvent.click(fiche.getByRole('button', { name: 'Retirer DEPALCEMENT PRO' }))
  expect(fiche.getByText('Non enregistré')).toBeInTheDocument()
  fireEvent.click(fiche.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures(appels)).toHaveLength(3))
  const [retrait, ignoree, nouvelle] = ecritures(appels)
  expect(retrait).toMatchObject({ method: 'DELETE' })
  expect(retrait.url).toMatch(/correspondance-paie\/2$/)
  expect(ignoree).toMatchObject({ method: 'PUT', body: { colonne: 'ACOMPTE', rubrique_id: 6 } })
  expect(ignoree.url).toMatch(/correspondance-paie\/4$/)
  expect(nouvelle).toMatchObject({ method: 'POST', body: { colonne: 'PRIME PANIER', rubrique_id: 6 } })
  expect(await screen.findByText('Frais de mission : modifications enregistrées.')).toBeInTheDocument()
})

test('désactivation confirmée aussi quand les valeurs sont d’années précédentes', async () => {
  monter(<Rubriques />, PERMS, (a) => (a.method === 'GET' && a.url.includes('/rubriques/liste')
    ? { ...RUBRIQUES, rubriques: RUBRIQUES.rubriques.map((x) => (x.id === 6 ? { ...x, mois_remplis: 0 } : x)) }
    : servir(a)))
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier Frais de mission' }))
  const fiche = within(await screen.findByRole('region', { name: 'Frais de mission' }))
  await waitFor(() => expect(fiche.getByRole('button', { name: 'Désactiver' })).toBeEnabled())
  fireEvent.click(fiche.getByRole('button', { name: 'Désactiver' }))
  const dialogue = within(await screen.findByRole('dialog', { name: 'Désactiver « Frais de mission » ?' }))
  expect(dialogue.getByText(/Elle a des valeurs les années précédentes/)).toBeInTheDocument()
})
