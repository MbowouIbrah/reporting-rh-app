import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Synthese } from '../../api/admin'
import Accueil from './Accueil'
import { erreurApi, monter } from './testSupport'

afterEach(() => vi.restoreAllMocks())

const TOUS = ['saisie:write', 'users:write', 'referentiel:write']
const SYNTHESE: Synthese = {
  annee: 2026,
  donnees: {
    colonnes: ['financier', 'activite', 'objectifs'],
    mois: [
      { mois: 1, paie: 'ok', financier: 'ok', activite: 'ok', objectifs: 'ok', budgets: 'ok', etat: 'valide', valide_le: '2026-02-05' },
      { mois: 2, paie: 'ok', financier: 'att', activite: 'ok', objectifs: 'ok', budgets: 'ok', etat: 'incomplet', valide_le: null },
      { mois: 3, paie: 'ko', financier: 'vide', activite: 'vide', objectifs: 'vide', budgets: 'vide', etat: 'a_corriger', valide_le: null },
    ],
    mois_ecoules: 11, mois_urgent: 3,
    aucune_paie: false,
  },
  employes: { annee: 2026, mois: 3, actifs: 154, arrivees: 3, departs: 1, sans_service: 2 },
  utilisateurs: { total: 11, actifs: 10, desactives: 1, provisoires: 1 },
  structure: { sites: { principal: 1, agence: 4, deporte: 2 }, departements: ['Commerce', 'Support'], services: 12, productifs: 5, postes: 30, postes_a_classer: 2 },
}

const carte = (titre: string) => screen.getByRole('link', { name: titre }).closest('article') as HTMLElement

test('quatre cartes qui naviguent, problèmes en pastilles, tableau des mois', async () => {
  monter(<Accueil />, TOUS, () => SYNTHESE)
  await screen.findByRole('link', { name: 'Renseigner des données' })
  expect(screen.getByRole('heading', { level: 1, name: 'Administration' })).toBeInTheDocument()
  expect(document.title).toBe('Administration · Reporting RH')

  const d = carte('Renseigner des données')
  expect(d).toHaveClass('ko')
  expect(d).toHaveTextContent('1/3 mois validés')
  expect(within(d).getByRole('link', { name: /2 à traiter, dont 1 bloquant/ })).toHaveAttribute('href', '/admin/saisie?annee=2026&mois=3')

  const e = carte('Employés')
  expect(e).toHaveTextContent('154 actifs')
  expect(e).toHaveTextContent('fin mars 2026')
  expect(within(e).getByRole('link', { name: '3 arrivées' })).toHaveAttribute('href', '/admin/employes?vue=arrivees')
  expect(within(e).getByRole('link', { name: '1 départ' })).toHaveAttribute('href', '/admin/employes?vue=departs')
  expect(within(e).getByRole('link', { name: /2 sans service/ })).toHaveAttribute('href', '/admin/employes?vue=completer')

  const u = carte('Utilisateurs')
  expect(u).toHaveClass('info')
  expect(u).toHaveTextContent('10 actifs')
  expect(u).toHaveTextContent('sur 11 comptes')
  expect(within(u).getByRole('link', { name: /1 mot de passe provisoire/ })).toBeInTheDocument()

  const s = carte('Structure')
  expect(s).toHaveTextContent('51 éléments') // 7 sites + 2 départements + 12 services + 30 postes
  expect(s).toHaveTextContent('1 principal · 4 agences · 2 déportés')
  expect(within(s).getByRole('link', { name: /2 postes à classer/ })).toHaveAttribute('href', '/admin/postes')

  const table = screen.getByRole('table', { name: /Données de 2026/ })
  expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
    'Mois', 'Paie', 'Résultats financiers', 'Résultats d’activité', 'Objectifs', 'Budgets', 'État', 'Validé le',
  ])
  const lignes = within(table).getAllByRole('row').slice(1)
  expect(lignes[0]).toHaveTextContent('Validé05/02/2026')
  expect(lignes[1]).toHaveTextContent('⚠ Manquant')
  expect(lignes[2]).toHaveTextContent('⛔ À corriger')
  expect(within(lignes[1]).getByRole('link', { name: 'Février' })).toHaveAttribute('href', '/admin/saisie?annee=2026&mois=2')
  expect(screen.getByRole('link', { name: /feuille Données/ })).toHaveAttribute('href', '/admin/donnees')
})

test('tout est à jour : aucune pastille, liserés verts', async () => {
  const ok: Synthese = {
    ...SYNTHESE,
    donnees: { ...SYNTHESE.donnees!, mois: [SYNTHESE.donnees!.mois[0]], mois_urgent: 1 },
    employes: { ...SYNTHESE.employes!, sans_service: 0 },
    utilisateurs: { total: 3, actifs: 3, desactives: 0, provisoires: 0 },
    structure: { ...SYNTHESE.structure!, postes_a_classer: 0 },
  }
  monter(<Accueil />, TOUS, () => ok)
  await screen.findByText('✓ Tout est à jour')
  for (const t of ['Renseigner des données', 'Employés', 'Utilisateurs', 'Structure']) expect(carte(t)).toHaveClass('ok')
  expect(screen.getByText('✓ Aucun compte à suivre')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /désactivé/ })).toBeNull()
})

test('sans aucune paie : « Importer la première paie »', async () => {
  monter(<Accueil />, ['saisie:write'], () => ({
    annee: 2026,
    donnees: { colonnes: ['activite'], mois: [{ mois: 1, paie: 'vide', activite: 'vide', budgets: 'vide', etat: 'aucune', valide_le: null }], mois_urgent: 1, aucune_paie: true },
    employes: { annee: null, mois: null, actifs: 0, arrivees: 0, departs: 0, sans_service: 0 },
  }))
  expect(await screen.findByRole('link', { name: /Importer la première paie/ })).toHaveAttribute('href', '/admin/saisie?annee=2026&mois=1')
  expect(screen.getByText('ils arrivent avec la première paie')).toBeInTheDocument()
  expect(screen.getByText('Aucune donnée')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Utilisateurs' })).toBeNull()
})

test('droit Utilisateurs seul : une carte, pas de tableau', async () => {
  monter(<Accueil />, ['users:write'], () => ({ annee: 2026, utilisateurs: SYNTHESE.utilisateurs }))
  await screen.findByRole('link', { name: 'Utilisateurs' })
  expect(screen.getAllByRole('article')).toHaveLength(1)
  expect(screen.queryByRole('table')).toBeNull()
})

test('erreur : message et « Réessayer »', async () => {
  let n = 0
  monter(<Accueil />, TOUS, () => (n++ ? SYNTHESE : erreurApi(400, 'refus')))
  fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }))
  expect(await screen.findByRole('link', { name: 'Structure' })).toBeInTheDocument()
})
