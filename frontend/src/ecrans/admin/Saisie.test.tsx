import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { MoisSynthese, Synthese } from '../../api/admin'
import Saisie from './Saisie'
import { monter, type Appel } from './testSupport'

const mois = (m: number, e: Partial<MoisSynthese> = {}): MoisSynthese =>
  ({ mois: m, paie: 'vide', budgets: 'vide', etat: 'aucune', valide_le: null, ...e }) as MoisSynthese
const synthese: Synthese = {
  annee: 2026,
  donnees: {
    colonnes: ['financier', 'activite', 'objectifs'],
    mois_urgent: 11, mois_ecoules: 11, aucune_paie: false,
    mois: [
      mois(1, { paie: 'ok', budgets: 'ok', etat: 'valide' }),
      ...Array.from({ length: 9 }, (_, i) => mois(i + 2, { paie: 'ok', etat: 'incomplet' })),
      mois(11, { paie: 'enc', etat: 'en_cours' }),
      mois(12, { paie: 'att', etat: 'incomplet' }),
    ],
  },
}
const totaux = (vals: [number, number][]) =>
  Object.fromEntries(vals.map(([r, a], i) => [`I${i}`, { valeur: r === a ? '10' : null, partiel: r > 0 && r < a, renseignes: r, attendus: a }]))
const vue = (groupe: string) => {
  // Résultats financiers : 1 valeur sur 2 ; activité : tout ; objectifs : rien.
  const t = groupe === 'ca_marge' ? totaux([[5, 5], [2, 5]]) : groupe === 'activite' ? totaux([[5, 5], [5, 5], [5, 5]]) : totaux([[0, 5], [0, 5]])
  return { indicateurs: Object.keys(t), totaux: t }
}
const servir = (a: Appel) => {
  if (a.url.includes('/admin/synthese')) return synthese
  if (a.url.includes('/donnees/structure')) return { colonnes: [], exclues: [], filtres: { annees: [2025, 2026], services: [], sites: [], salaries: [] } }
  if (a.url.includes('/imports/dossier')) {
    return { actif: true, fichiers: [{ id: 1, nom: 'paie_2026-11.xlsx', taille: 1, recu_le: '2026-12-04T10:00:00', annee: 2026, mois: 11, etat: 'en_verification', lot_id: 3 }] }
  }
  const g = /\/saisies\/(\w+)/.exec(a.url)?.[1] ?? new URL(a.url, 'http://x').searchParams.get('groupe')
  if (g) return vue(g)
  return {}
}

afterEach(() => vi.restoreAllMocks())

test('mois urgent par défaut : paie en attente avec le bouton principal, pilotage compté, fichiers reçus', async () => {
  monter(<Saisie />, ['saisie:write'], servir, '/admin/saisie')
  expect(await screen.findByText(/Données du mois : novembre 2026/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Novembre 2026 : En attente' })).toHaveAttribute('aria-current', 'date')
  expect(screen.getByRole('button', { name: 'Décembre 2026 : À venir' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Janvier 2026 : Validé' })).toBeInTheDocument()
  const controler = await screen.findByRole('link', { name: 'Contrôler la paie' })
  expect(controler).toHaveClass('principal')
  expect(controler).toHaveAttribute('href', '/admin/saisie/paie?annee=2026&mois=11')
  expect(screen.getByText('Fichier reçu le 4 déc. 2026, pas encore contrôlé.')).toBeInTheDocument()
  const fin = (await screen.findByText('Résultats financiers')).closest('tr')!
  expect(within(fin).getByText('En partie')).toBeInTheDocument()
  expect(within(fin).getByText('1 valeur sur 2')).toBeInTheDocument()
  expect(within(screen.getByText('Résultats d’activité').closest('tr')!).getByText('Renseigné')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Saisir les résultats financiers' })).not.toHaveClass('principal')
  expect(screen.getByText('Tous les fichiers reçus par le dossier de paie (1)')).toBeInTheDocument()
  expect(screen.getByText('paie_2026-11.xlsx')).toBeInTheDocument()
})

test('choisir un mois validé : rien de principal sur la paie, le premier manque porte le bouton principal', async () => {
  monter(<Saisie />, ['saisie:write'], servir, '/admin/saisie?annee=2026&mois=1')
  expect(await screen.findByText(/Données du mois : janvier 2026/)).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Remplacer le fichier' })).not.toHaveClass('principal')
  expect(await screen.findByRole('link', { name: 'Saisir les résultats financiers' })).toHaveClass('principal')
  expect(screen.getByRole('link', { name: 'Modifier les budgets' })).toHaveAttribute('href', '/admin/saisie/budgets?annee=2026&mois=1')
  // Flèches du clavier : mois suivant, puis Fin
  fireEvent.keyDown(screen.getByRole('button', { name: 'Janvier 2026 : Validé' }), { key: 'ArrowRight' })
  expect(await screen.findByText(/Données du mois : février 2026/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Février 2026 : Incomplet' })).toHaveFocus()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Février 2026 : Incomplet' }), { key: 'End' })
  expect(await screen.findByText(/Données du mois : décembre 2026/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Saisir les/ })).not.toBeInTheDocument()
})

test('consultation seule : badge, aucune action', async () => {
  monter(<Saisie />, ['saisie:read'], servir, '/admin/saisie')
  expect(await screen.findByText('Consultation seule')).toBeInTheDocument()
  await screen.findByText('1 valeur sur 2')
  expect(screen.queryByRole('link', { name: /Contrôler|Saisir|Modifier/ })).not.toBeInTheDocument()
})
