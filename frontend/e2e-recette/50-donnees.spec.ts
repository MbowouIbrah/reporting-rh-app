import { expect, type Page, test } from '@playwright/test'
import { ADMIN, connecter, lireJson, reinitialiserFiltres } from './outils'

type Ligne = { matricule: string; nom: string; service: string; montants: Record<string, string>; total: string }
type Tableau = { colonnes: string[]; exclues: string[]; lignes: (Ligne & { annee: number; mois: number })[] }

const tableau = (page: Page, qs = 'annee=2026&mois=8') => lireJson<Tableau>(page.request, `donnees/tableau?${qs}`)
const nombre = (v: string | undefined) => Number((v ?? '0').replace(',', '.'))

test.describe.serial('feuille DONNEES et journal d’audit', () => {
  test.beforeEach(async ({ page }) => {
    await connecter(page, ADMIN)
  })

  test('la feuille DONNEES reprend les lignes importées et se filtre', async ({ page }) => {
    const api = await tableau(page)
    expect(api.lignes.length).toBeGreaterThan(10)
    await page.goto('admin/donnees')
    await expect(page.getByRole('heading', { level: 1, name: 'Données', exact: true })).toBeVisible({ timeout: 20_000 })
    await reinitialiserFiltres(page)
    await page.getByRole('combobox', { name: 'Année', exact: true }).selectOption('2026')
    await page.getByRole('combobox', { name: 'Mois', exact: true }).selectOption({ label: 'Août' })

    // Une ligne affichée = une ligne de l'API : matricule, nom et service identiques
    const un = api.lignes[0]
    const rang = page.getByRole('row', { name: new RegExp(`\\b${un.matricule}\\b`) }).first()
    await expect(rang).toContainText(un.nom)
    await expect(rang).toContainText(un.service)
    expect(api.lignes.every((l) => l.annee === 2026 && l.mois === 8)).toBe(true)

    // Filtre par service : les lignes de l'API suivent
    const service = un.service
    await page.getByLabel('Service').selectOption(service)
    const filtre = await tableau(page, `annee=2026&mois=8&service=${encodeURIComponent(service)}`)
    expect(filtre.lignes.length).toBeGreaterThan(0)
    expect(filtre.lignes.length).toBeLessThan(api.lignes.length)
    expect(filtre.lignes.every((l) => l.service === service)).toBe(true)
    await expect(page.getByRole('row', { name: new RegExp(`\\b${un.matricule}\\b`) }).first()).toBeVisible()

    // Le total d'une ligne est la somme des rubriques non exclues du total
    const somme = api.colonnes.filter((c) => !api.exclues.includes(c)).reduce((s, c) => s + nombre(un.montants[c]), 0)
    expect(nombre(un.total)).toBeCloseTo(somme, 2)
    await reinitialiserFiltres(page)
  })

  test('les imports validés apparaissent dans le journal d’audit', async ({ page }) => {
    const audit = await lireJson<{ action: string; entite: string; utilisateur?: string }[]>(page.request, 'audit?limit=500')
    const valides = audit.filter((a) => a.action === 'import_valide')
    expect(valides.length).toBeGreaterThanOrEqual(1)
    expect(audit.some((a) => a.action === 'import_analyse')).toBe(true)
  })
})
