import { expect, type Page, test } from '@playwright/test'
import { PW, courriel } from './identites'

async function connecter(page: Page, email: string) {
  await page.goto('login')
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PW)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
}

test('admin : accueil à cartes, fil d’Ariane avec sélecteur de page', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.getByRole('link', { name: 'Administration' }).click()
  await expect(page).toHaveURL(/admin$/)
  await expect(page.getByRole('heading', { name: 'ADMINISTRATION', level: 1 })).toBeVisible()
  await expect(page).toHaveTitle('Administration · Reporting RH')
  for (const t of ['Renseigner des données', 'Employés', 'Utilisateurs', 'Structure']) {
    await expect(page.getByRole('article').getByRole('link', { name: t, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('table', { name: /Données de \d{4}/ })).toBeVisible()
  // Page → liste des pages → autre page, puis retour à l'accueil par le fil
  await page.getByRole('article').getByRole('link', { name: 'Utilisateurs', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'UTILISATEURS', level: 1 })).toBeVisible()
  const fil = page.getByRole('navigation', { name: 'Fil d’Ariane' })
  await fil.getByRole('button', { name: /Utilisateurs/ }).click()
  await fil.getByRole('link', { name: 'Employés' }).click()
  await expect(page).toHaveURL(/admin\/employes$/)
  await expect(page).toHaveTitle('Employés · Administration · Reporting RH')
  await fil.getByRole('link', { name: 'Administration' }).click()
  await expect(page).toHaveURL(/admin$/)
})

test('admin : feuille DONNEES filtrable puis réinitialisée', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.getByRole('link', { name: 'Administration' }).click()
  await page.getByRole('link', { name: /feuille Données/ }).click()
  await expect(page).toHaveURL(/admin\/donnees$/)
  await expect(page.getByRole('heading', { name: 'DONNÉES', level: 1 })).toBeVisible()
  // Filtres de la feuille : aucun n'est posé à l'ouverture, Réinitialiser est donc grisé
  const filtres = page.getByRole('group', { name: 'Filtres' })
  await expect(filtres).toBeVisible()
  await expect(filtres.getByLabel('Année')).toHaveValue('')
  await expect(filtres.getByRole('button', { name: 'Réinitialiser les filtres' })).toBeDisabled()
  await expect(page.getByRole('columnheader')).toHaveCount(28)
  // Fin de feuille : le total des rubriques comptées, puis celui des colonnes exclues du total
  await expect(page.getByRole('columnheader').nth(26)).toHaveText('TOTAL CHARGES (FCFA)')
  await expect(page.getByRole('columnheader').last()).toHaveText('Total des colonnes exclues')
  const lignes = page.locator('tbody tr:not(.reste)')
  await expect(lignes).toHaveCount(6)
  await page.getByLabel('Mois').selectOption('Février')
  await expect(page).toHaveURL(/mois=2/)
  await expect(lignes).toHaveCount(3)
  const e2 = lignes.filter({ hasText: 'E2' })
  await expect(e2.locator('td').nth(26)).toHaveText(/^2\s?100$/)
  await expect(e2.locator('td').nth(27)).toHaveText('999')
  const employe = page.getByRole('combobox', { name: 'Employé' })
  await employe.fill('Ann')
  await employe.press('Enter')
  await expect(page).toHaveURL(/matricule=/)
  await expect(lignes).toHaveCount(1)
  await page.getByRole('button', { name: 'Réinitialiser' }).click()
  await expect(lignes).toHaveCount(6)
  await expect(page.getByLabel('Mois')).toHaveValue('')
})

test('session conservée après expiration du jeton d’accès', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.context().clearCookies({ name: 'access_token' })
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
  await expect(page).not.toHaveURL(/login/)
})

test('anciens liens d’administration : renvoi vers l’accueil de l’Administration', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.goto('admin/cloture')
  await expect(page).toHaveURL(/admin$/)
  await expect(page.getByRole('heading', { name: 'ADMINISTRATION', level: 1 })).toBeVisible()
})

test('lecteur de périmètre : pas d’administration', async ({ page }) => {
  await connecter(page, courriel('dps.equipment'))
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0)
  await page.goto('admin')
  // Page non accordée : renvoi vers le résumé, sans page d'erreur
  await expect(page).toHaveURL(/resume$/)
  await expect(page.getByRole('heading', { name: /ADMINISTRATION/ })).toHaveCount(0)
})

// L'export xlsx des rapports a été retiré de l'écran au profit de l'export PDF : même règle vérifiée,
// le rapport s'ouvre avec les filtres de l'écran (période choisie).
test('export PDF des charges : le rapport s’ouvre avec les filtres de l’écran', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.getByRole('link', { name: 'Répartition des charges' }).click()
  await page.getByRole('button', { name: /^Période/ }).click()
  await page.getByRole('button', { name: 'janvier 2026' }).click()
  await page.getByRole('button', { name: 'OK' }).click()
  await page.getByRole('button', { name: 'Exporter en PDF' }).click()
  const [rapport] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Exporter', exact: true }).click()])
  await expect(rapport).toHaveURL(/\/rapport\?(?=.*periode=)(?=.*sections=charges(&|$))/)
  await expect(rapport.locator('.snap-section').first()).toBeVisible()
  await expect(rapport.getByRole('navigation', { name: 'Rapports' })).toHaveCount(0)
})
