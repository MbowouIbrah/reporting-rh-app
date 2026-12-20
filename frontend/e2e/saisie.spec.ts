import { expect, type Page, test } from '@playwright/test'
import { PW, courriel } from './identites'

async function connecter(page: Page, email: string) {
  await page.goto('login')
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PW)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByRole('navigation', { name: 'Rapports' })).toBeVisible()
}

/** Page de départ de la saisie, sur le mois voulu (frise des mois de l'année en cours). */
async function choisirMois(page: Page, mois: string, annee = '2026') {
  await page.getByRole('list', { name: `Mois de ${annee}` }).getByRole('button', { name: new RegExp(`^${mois} ${annee} :`) }).click()
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^Données du mois : ${mois} ${annee}`, 'i') })).toBeVisible()
}

// Sous-écrans de saisie (résultats financiers, budgets) pas encore refaits (étape 9a-2) : le test reprendra avec eux.
test.fixme('pilotage d’un mois sans paie : CA, marge et budgets ouvrent le mois', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 })
  await connecter(page, courriel('admin'))
  await page.goto('admin/saisie')
  await choisirMois(page, 'Octobre')

  // CA et marge : grille au niveau global (une ligne, deux cases)
  await page.getByRole('button', { name: 'Saisir les résultats financiers d’octobre 2026 →' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'DONNÉES — OCTOBRE 2026' })).toBeVisible()
  await page.getByRole('textbox', { name: 'CA : Global' }).fill('1 000 000')
  await page.getByRole('textbox', { name: 'Marge : Global' }).fill('-250 000')
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(page.getByText('Enregistré.', { exact: true })).toBeVisible()
  await expect(page.getByRole('row', { name: /^TOTAL/ }).getByRole('cell').last()).toHaveText(/^[-−]25(,0)?\s%$/)
  await page.screenshot({ path: 'test-results/saisie-pilotage.png', fullPage: true })

  await page.getByRole('button', { name: 'Retour : Choix du mois' }).click()
  await page.getByRole('button', { name: 'Saisir les budgets d’octobre 2026 →' }).click()
  await expect(page.getByRole('heading', { name: 'BUDGETS — OCTOBRE 2026' })).toBeVisible()
  const sites = page.getByRole('table', { name: /sites/ })
  await sites.getByRole('textbox').first().fill('12 000 000')
  await expect(sites.locator('tfoot td')).toHaveText(/12\s000\s000/)
  await page.screenshot({ path: 'test-results/saisie-budgets-grille.png' })
  await page.getByRole('button', { name: 'Vérifier avant d’enregistrer' }).click()
  await expect(page.getByRole('heading', { name: /VÉRIFICATION AVANT ENREGISTREMENT — BUDGETS OCTOBRE 2026/ })).toBeVisible()
  await page.screenshot({ path: 'test-results/saisie-budgets-verif.png' })
  await page.getByRole('button', { name: 'Enregistrer 1 budget' }).click()
  await expect(page.getByText('Budgets enregistrés.')).toBeVisible()
  await page.screenshot({ path: 'test-results/saisie-budgets.png' })

  await page.getByRole('button', { name: 'Retour : Choix du mois' }).click()
  await expect(page.getByRole('row', { name: /^Budgets/ })).toContainText('Renseigné')
})

test('départ : import du fichier de paie proposé pour un mois sans paie', async ({ page }) => {
  await connecter(page, courriel('admin'))
  await page.goto('admin')
  await page.getByRole('link', { name: 'Renseigner des données' }).click()
  await expect(page.getByRole('navigation', { name: 'Fil d’Ariane' }).getByRole('link', { name: 'Administration' })).toBeVisible()
  await choisirMois(page, 'Mai')
  await expect(page.locator('tr[data-ligne="paie"]').getByRole('button', { name: 'Importer le fichier de paie' })).toBeVisible()
  await page.screenshot({ path: 'test-results/saisie-depart.png' })
})
