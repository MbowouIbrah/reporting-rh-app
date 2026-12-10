import { expect, type Page, test } from '@playwright/test'
import { ADMIN, connecter, lireJson } from './outils'

type Fiche = { id: number; matricule: string; nom: string; poste: string | null; type_contrat: string | null; activite: string | null; site: string | null; service: string | null; actif: boolean }
type Prepa = { salaries: { matricule: string; nom: string; saisi: boolean; attributs: Record<string, string | null> }[] }

const MATRICULE = 'FICHE01'
const NOM = 'Fiche Recette'
const NOM_2 = 'Fiche Recette Modifiée'

const salaries = (page: Page) => lireJson<Fiche[]>(page.request, 'salaries')
const trouver = async (page: Page, matricule: string) => (await salaries(page)).find((s) => s.matricule === matricule)
// Employés proposés pour septembre (mois sans saisie) : la liste dépend de la fiche seulement
const proposes = async (page: Page) => (await lireJson<Prepa>(page.request, 'donnees/preparation?annee=2026&mois=9')).salaries
const formulaire = (page: Page) => page.locator('section.fiche')
const ligne = (page: Page, matricule: string) => page.getByRole('row', { name: new RegExp(`^${matricule}\\b`) })

async function ouvrirEmployes(page: Page, vue?: 'tous') {
  await page.goto(vue ? `admin/employes?vue=${vue}` : 'admin/employes')
  await expect(page.getByRole('heading', { level: 1, name: 'Employés', exact: true })).toBeVisible()
  await expect(page.getByRole('table')).toBeVisible()
}

test.describe.serial('gestion des employés', () => {
  test.beforeEach(async ({ page }) => {
    await connecter(page, ADMIN)
  })

  test('liste : effectif affiché, filtre par employé, réinitialisation', async ({ page }) => {
    const tous = await salaries(page)
    await ouvrirEmployes(page)
    // Le compteur suit les lignes affichées (vue « actifs » sur la période par défaut)
    const compte = page.getByRole('group', { name: 'Filtres' }).getByRole('status')
    const lignesTableau = page.getByRole('table').locator('tbody tr')
    await expect(compte).toHaveText(/^\d+ employés?$/)
    const n = Number((await compte.textContent())!.split(' ')[0])
    expect(n).toBeGreaterThan(0)
    await expect(lignesTableau).toHaveCount(n)

    const un = tous.find((s) => s.matricule === 'EMP015')!
    await page.getByRole('combobox', { name: 'Employé' }).fill('EMP015')
    await page.locator('li[role=option]').first().click()
    await expect(compte).toHaveText(/^1 employé$/)
    await expect(page.getByRole('table')).toContainText(un.nom)

    await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click()
    await expect(compte).toHaveText(`${n} employé${n > 1 ? 's' : ''}`)
  })

  test('création : champs obligatoires et matricule déjà utilisé refusés, rien n’est créé', async ({ page }) => {
    const avant = (await salaries(page)).length
    const existant = (await trouver(page, 'EMP015'))!
    await ouvrirEmployes(page)
    await page.getByRole('button', { name: 'Nouvel employé' }).click()
    const f = formulaire(page)
    await expect(f).toBeVisible()

    await f.getByRole('button', { name: 'Créer', exact: true }).click()
    await expect(f.getByText('Indiquez le matricule.')).toBeVisible()
    await expect(f.getByText('Indiquez le nom et le prénom.')).toBeVisible()
    await expect(f.getByText(/^Choisissez le service/)).toBeVisible()

    // Matricule existant, même écrit autrement (casse, espaces) : refusé à l'écran
    await f.getByLabel('Matricule').fill('  emp015 ')
    await f.getByLabel('Nom et prénom').fill('Doublon')
    await f.getByLabel(/^Service */).selectOption({ label: 'Commerce VN' })
    await f.getByRole('button', { name: 'Créer', exact: true }).click()
    await expect(f.getByRole('alert')).toHaveText(`Le matricule EMP015 est déjà celui de ${existant.nom}.`)

    // Fiche modifiée : la fermer demande confirmation
    await f.getByRole('button', { name: 'Annuler', exact: true }).click()
    await page.getByRole('dialog', { name: 'Quitter sans enregistrer ?' }).getByRole('button', { name: 'Quitter sans enregistrer' }).click()
    await expect(f).toHaveCount(0)
    expect((await salaries(page)).length).toBe(avant)
    expect(await trouver(page, 'EMP015')).toMatchObject({ matricule: 'EMP015', nom: existant.nom })
    expect((await salaries(page)).filter((s) => s.nom === 'Doublon')).toHaveLength(0)

    // Même refus côté serveur, plus une valeur de liste inconnue
    const post = (data: object) => page.request.post('api/v1/salaries', { data })
    expect((await post({ matricule: 'emp015', nom: 'Doublon' })).status()).toBe(409)
    expect((await post({ matricule: '  ', nom: 'Sans matricule' })).status()).toBe(422)
    expect((await post({ matricule: MATRICULE, nom: '' })).status()).toBe(422)
    const inconnu = await post({ matricule: MATRICULE, nom: NOM, service: 'Service inexistant' })
    expect(inconnu.status()).toBe(422)
    expect((await inconnu.json()).detail).toContain('inconnu')
    expect(await trouver(page, MATRICULE)).toBeUndefined()
  })

  test('création : la fiche apparaît dans la liste et dans le choix des employés d’un mois', async ({ page }) => {
    // Jamais payé : il n'est pas « actif » (payé fin de période), il figure dans la vue « Tous »
    await ouvrirEmployes(page, 'tous')
    await page.getByRole('button', { name: 'Nouvel employé' }).click()
    const f = formulaire(page)
    await f.getByLabel('Matricule').fill(MATRICULE)
    await f.getByLabel('Nom et prénom').fill(NOM)
    await f.getByLabel(/^Poste */).selectOption({ index: 1 })
    await f.getByLabel('Type de contrat').selectOption({ index: 1 })
    await f.getByLabel(/^Site */).selectOption({ label: 'Douala' })
    await f.getByLabel(/^Service */).selectOption({ label: 'Commerce VN' })
    await f.getByRole('button', { name: 'Créer', exact: true }).click()
    await expect(f).toHaveCount(0)
    await expect(page.locator('.toast')).toContainText(`Employé « ${NOM} » créé.`)

    const fiche = await trouver(page, MATRICULE)
    expect(fiche).toMatchObject({ nom: NOM, site: 'Douala', service: 'Commerce VN', actif: true })
    expect(fiche!.poste).not.toBeNull()
    expect(fiche!.type_contrat).not.toBeNull()
    const rang = ligne(page, MATRICULE)
    for (const v of [NOM, fiche!.poste, fiche!.type_contrat, 'Douala', 'Commerce VN', 'Pas encore payé']) await expect(rang).toContainText(v!)

    // Journal d'audit
    const audit = await lireJson<{ action: string; entite_id: string; apres: { matricule: string } | null }[]>(page.request, 'audit')
    expect(audit.some((a) => a.action === 'creation_salarie' && a.entite_id === String(fiche!.id) && a.apres?.matricule === MATRICULE)).toBe(true)

    // Effet : l'employé est proposé pour le mois à saisir, avec ses attributs
    const prop = (await proposes(page)).find((s) => s.matricule === MATRICULE)
    expect(prop).toMatchObject({ nom: NOM, saisi: false })
    expect(prop!.attributs).toMatchObject({ service: 'Commerce VN', site: 'Douala' })

    await page.goto('admin/saisie')
    await page.getByRole('button', { name: /^Septembre : / }).click()
    await page.getByRole('button', { name: 'saisir dans l’application', exact: true }).click()
    await page.getByRole('searchbox').fill(MATRICULE)
    await expect(page.getByRole('region', { name: 'Employés' })).toContainText(NOM)
  })

  test('modification : le matricule est figé, nom et service changent partout', async ({ page }) => {
    const avant = (await trouver(page, MATRICULE))!
    await ouvrirEmployes(page, 'tous')
    await page.getByRole('button', { name: `Modifier ${NOM} (${MATRICULE})` }).click()
    const f = formulaire(page)
    await expect(f.getByLabel('Matricule')).toBeDisabled()
    await expect(f.getByLabel('Matricule')).toHaveValue(MATRICULE)

    // Nom effacé : refusé
    await f.getByLabel('Nom et prénom').fill('')
    await f.getByRole('button', { name: 'Enregistrer', exact: true }).click()
    await expect(f.getByText('Indiquez le nom et le prénom.')).toBeVisible()
    expect((await trouver(page, MATRICULE))!.nom).toBe(NOM)

    await f.getByLabel('Nom et prénom').fill(NOM_2)
    await f.getByLabel(/^Service */).selectOption({ label: 'Pneumatique' })
    await f.getByLabel(/^Poste */).selectOption({ label: '— à choisir —' })
    await f.getByRole('button', { name: 'Enregistrer', exact: true }).click()
    await expect(f).toHaveCount(0)
    await expect(page.locator('.toast')).toContainText(`${NOM_2} (${MATRICULE}) : modifications enregistrées.`)

    const apres = (await trouver(page, MATRICULE))!
    expect(apres).toMatchObject({ id: avant.id, nom: NOM_2, service: 'Pneumatique', poste: null, site: 'Douala', actif: true })
    const rang = ligne(page, MATRICULE)
    await expect(rang).toContainText(NOM_2)
    await expect(rang).toContainText('Pneumatique')

    const audit = await lireJson<{ action: string; entite_id: string; avant: Fiche; apres: Fiche }[]>(page.request, 'audit')
    const modif = audit.find((a) => a.action === 'modification_salarie' && a.entite_id === String(avant.id))
    expect(modif?.avant).toMatchObject({ nom: NOM, service: 'Commerce VN' })
    expect(modif?.apres).toMatchObject({ nom: NOM_2, service: 'Pneumatique' })

    const prop = (await proposes(page)).find((s) => s.matricule === MATRICULE)
    expect(prop).toMatchObject({ nom: NOM_2 })
    expect(prop!.attributs.service).toBe('Pneumatique')

    // Modification d'une fiche qui n'existe pas : refus
    const rep = await page.request.put('api/v1/salaries/999999', { data: { matricule: 'X', nom: 'X' } })
    expect(rep.status()).toBe(404)
  })

  test('annuler une modification ne change rien', async ({ page }) => {
    await ouvrirEmployes(page, 'tous')
    await page.getByRole('button', { name: `Modifier ${NOM_2} (${MATRICULE})` }).click()
    const f = formulaire(page)
    await f.getByLabel('Nom et prénom').fill('Ne doit pas être gardé')
    await expect(f.getByText('Non enregistré')).toBeVisible()
    await f.getByRole('button', { name: 'Annuler', exact: true }).click()
    const quitter = page.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })
    // « Annuler » du dialogue : on reste dans la fiche, saisie gardée
    await quitter.getByRole('button', { name: 'Annuler', exact: true }).click()
    await expect(f.getByLabel('Nom et prénom')).toHaveValue('Ne doit pas être gardé')
    await f.getByRole('button', { name: 'Annuler', exact: true }).click()
    await quitter.getByRole('button', { name: 'Quitter sans enregistrer' }).click()
    await expect(f).toHaveCount(0)
    await expect(ligne(page, MATRICULE)).toContainText(NOM_2)
    expect((await trouver(page, MATRICULE))!.nom).toBe(NOM_2)
  })

  test('désactivation : confirmée, retiré des employés proposés, annulable, puis réactivation', async ({ page }) => {
    const actif = async () => (await trouver(page, MATRICULE))!.actif
    const propose = async () => (await proposes(page)).some((s) => s.matricule === MATRICULE)
    const desactiver = async () => {
      await page.getByRole('button', { name: `Modifier ${NOM_2} (${MATRICULE})` }).click()
      await formulaire(page).getByRole('button', { name: 'Désactiver', exact: true }).click()
      await page.getByRole('dialog', { name: `Désactiver « ${NOM_2} (${MATRICULE}) » ?` }).getByRole('button', { name: 'Désactiver', exact: true }).click()
      await expect(formulaire(page)).toHaveCount(0)
      await expect(page.locator('.toast')).toContainText(`Employé « ${NOM_2} (${MATRICULE}) » désactivé.`)
      await expect.poll(actif).toBe(false)
    }
    await ouvrirEmployes(page, 'tous')
    await desactiver()
    expect(await propose()).toBe(false)

    // « Annuler » du message : la fiche redevient active
    await page.locator('.toast').getByRole('button', { name: 'Annuler' }).click()
    await expect.poll(actif).toBe(true)
    expect(await propose()).toBe(true)

    // Réactivation depuis la fiche
    await desactiver()
    await page.getByRole('button', { name: `Modifier ${NOM_2} (${MATRICULE})` }).click()
    await expect(formulaire(page).getByRole('button', { name: 'Désactiver', exact: true })).toHaveCount(0)
    await formulaire(page).getByRole('button', { name: 'Réactiver', exact: true }).click()
    await expect(formulaire(page)).toHaveCount(0)
    await expect.poll(actif).toBe(true)
    expect(await propose()).toBe(true)

    // Laissé inactif : il ne gêne pas les saisies des autres parcours
    await desactiver()
  })
})
