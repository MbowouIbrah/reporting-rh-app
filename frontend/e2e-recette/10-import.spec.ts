import { expect, type Page, test } from '@playwright/test'
import { ADMIN, appliquerCarte, choisirPeriode, connecter, corrigerCellule, deplier, fichiers, groupesControle, importer, lireJson, ouvrirCarte, ouvrirVolet, reinitialiserFiltres } from './outils'

// Import de juillet 2026 (avec erreurs) puis d'août 2026 (propre), dans l'ordre : l'état se transmet d'un test à l'autre.
test.describe.serial('import de fichiers', () => {
  let f: ReturnType<typeof fichiers>
  test.beforeAll(() => { f = fichiers() })

  /** Mouvements du personnel : changements d'affectation, entrées et sorties confirmés, carte par carte. */
  async function confirmerChangements(page: Page) {
    await ouvrirVolet(page, /Mouvements du personnel/)
    const cartes = page.getByRole('article', { name: /Changement d’affectation|Nouveau salarié|Salarié absent du fichier/ })
    for (let n = await cartes.count(); n > 0; n--) {
      const carte = cartes.first()
      await ouvrirCarte(carte)
      await carte.getByRole('radio', { name: /Confirmer (la mutation|la sortie|l’entrée)/ }).first().check()
      await carte.getByRole('button', { name: /^Appliquer/ }).click()
      await expect(cartes).toHaveCount(n - 1)
    }
  }

  test('juillet : fichier refusé, erreurs listées, rapport téléchargeable, enregistrement impossible', async ({ page }) => {
    await connecter(page, ADMIN)
    await importer(page, f.juilletErreurs)
    await expect(page.getByRole('heading', { name: /^Contrôle de la paie — juillet 2026$/i })).toBeVisible()
    await expect(groupesControle(page).getByRole('status').first()).toHaveText('Paie bloquée : encore 6 points à régler.')
    await expect(page.getByRole('button', { name: 'Intégrer la paie de juillet 2026' })).toBeDisabled()

    // Les erreurs sont rangées par groupe : chacune se trouve dans l'un d'eux.
    const groupes = groupesControle(page)
    const attendus = ['douze mille', 'Bonamoussadi', 'Pneumatiques', 'Juilet', f.manifeste.cibles.doublon]
    const vus = new Set<string>()
    const boutons = groupes.locator('button.controle-groupe')
    for (let i = 0, n = await boutons.count(); i < n; i++) {
      if (!(await boutons.nth(i).isEnabled())) continue
      await boutons.nth(i).click()
      const cartes = page.getByRole('article')
      for (let k = 0, m = await cartes.count(); k < m; k++) {
        await ouvrirCarte(cartes.nth(k))
        const texte = (await cartes.nth(k).textContent()) ?? ''
        for (const a of attendus) if (new RegExp(a).test(texte)) vus.add(a)
      }
    }
    expect([...vus].sort()).toEqual([...attendus].sort())

    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: /Rapport d.anomalies/ }).click(),
    ])
    expect(dl.suggestedFilename()).toMatch(/\.xlsx$/)
    const chemin = await dl.path()
    const { readFileSync } = await import('node:fs')
    const octets = readFileSync(chemin)
    expect(octets.length).toBeGreaterThan(1000)
    expect(octets.subarray(0, 2).toString()).toBe('PK')

    // Rien n'est enregistré : le lot reste refusé et le serveur refuse de le valider.
    const lots = await lireJson<{ id: number; statut: string; fichier_nom: string }[]>(page.request, 'imports')
    const lot = lots.find((l) => l.fichier_nom === 'juillet_2026_erreurs.xlsx' && l.statut !== 'annule')!
    expect(lot.statut).toBe('rejete')
    const valider = await page.request.post(`api/v1/imports/${lot.id}/valider`, { data: {} })
    expect(valider.status()).toBe(409)
    const periodes = await lireJson<{ annee: number; mois: number }[]>(page.request, 'rapports/periodes')
    expect(periodes.some((p) => p.annee === 2026 && p.mois === 7)).toBe(false)
  })

  test('juillet : correction des erreurs dans l’écran, confirmation des points, enregistrement', async ({ page }) => {
    test.slow() // toutes les lignes vérifiées puis enregistrées : dépasse le délai par défaut
    const c = f.manifeste.cibles
    await connecter(page, ADMIN)
    await importer(page, f.juilletErreurs)
    await expect(groupesControle(page).getByRole('status').first()).toHaveText('Paie bloquée : encore 6 points à régler.')

    // Montant illisible : cellule à saisir
    await deplier(page, 6)
    await corrigerCellule(page, 6, 'Crédit téléphonique', '12000')
    // Site inconnu : ajouté à la liste, avec son type
    await deplier(page, 9)
    await appliquerCarte(page, /Site « Bonamoussadi » absent de la liste/, /Créer ce site/,
      (c) => c.getByRole('combobox', { name: 'Créer ce site, de type' }).selectOption({ label: 'Agence' }).then(() => {}))
    // Service mal orthographié : remplacé par le service proche
    await deplier(page, 12)
    await appliquerCarte(page, /Service « Pneumatiques » absent de la liste/, /Remplacer par « Pneumatique »/)
    // Ligne sans matricule ni nom : on les retape
    await deplier(page, 15)
    await corrigerCellule(page, 15, 'MATRICULE', c.sans_matricule)
    await corrigerCellule(page, 15, 'Noms', f.manifeste.noms.sans_matricule)
    // Doublon : on garde la première ligne
    await deplier(page, 18)
    await appliquerCarte(page, /Salarié sur plusieurs lignes/, 'Garder la ligne 18, retirer la ligne 19 de l’import')
    // Mois mal écrit
    await deplier(page, 25)
    await corrigerCellule(page, 25, 'MOIS', 'Juillet')

    // Les corrections vérifiées par le serveur : plus de bloquante, « Intégrer » devient possible
    await expect(groupesControle(page).getByRole('status').first()).not.toHaveText(/Paie bloquée/, { timeout: 60_000 })
    const integrer = page.getByRole('button', { name: 'Intégrer la paie de juillet 2026' })
    await expect(integrer).toBeEnabled({ timeout: 60_000 })
    // Restent des points à vérifier : changements d'affectation, mois isolé, montant négatif
    await confirmerChangements(page)
    await ouvrirVolet(page, /Contrôles de cohérence des montants/)
    await deplier(page, 22)
    await appliquerCarte(page, /Mois différent du reste du fichier/, 'Corriger en Juillet, comme les autres lignes', undefined, 22)
    await deplier(page, 28)
    await appliquerCarte(page, /Montant négatif/, 'Confirmer la régularisation', undefined, 28)
    // « Intégrer » enregistre tout (vérification de tout le fichier), puis ouvre l'intégration. Si la
    // vérification fait apparaître de nouveaux points à traiter, on les confirme et on clique une seconde
    // fois : deux essais au plus, le second doit intégrer.
    const fin = page.getByRole('heading', { name: 'INTÉGRATION — JUILLET 2026' })
    const cliquerIntegrer = async () => {
      await expect(integrer).toBeEnabled({ timeout: 60_000 })
      const enregistrement = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/decisions')
        && !(r.request().postData() ?? '').includes('"simuler"'), { timeout: 120_000 })
      await integrer.click()
      expect((await enregistrement).status()).toBe(200)
    }
    await cliquerIntegrer()
    await expect(fin.or(page.getByText(/Vos corrections ont fait apparaître/))).toBeVisible({ timeout: 30_000 })
    if (!(await fin.isVisible())) {
      await confirmerChangements(page)
      await cliquerIntegrer()
    }
    await expect(fin).toBeVisible({ timeout: 30_000 })

    // Intégration : toutes les lignes de juin à ajouter, aucun départ, aucun nouvel employé
    await expect(page.getByRole('heading', { name: 'INTÉGRATION — JUILLET 2026' })).toBeVisible()
    await expect(page.getByRole('heading', { name: `Lignes (${f.manifeste.lignes_base})` })).toBeVisible()
    await expect(page.getByRole('heading', { name: `Employés (${f.manifeste.lignes_base})` })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Contrôles' })).toContainText('0 erreur bloquante')
    await page.getByRole('button', { name: /^Intégrer la version \d+$/ }).click()

    await expect(page).toHaveURL(/admin\/donnees$/, { timeout: 30_000 })
    await expect(page.getByText(new RegExp(`^Enregistré : ${f.manifeste.lignes_base} lignes`))).toBeVisible({ timeout: 30_000 })
  })

  test('juillet : visible dans Répartition des charges, valeurs corrigées retrouvées', async ({ page }) => {
    await connecter(page, ADMIN)
    const m = await lireJson(page.request, 'rapports/mensuel?annee=2026&mois=7')
    expect(m.synthese.effectif.fin).toBe(f.manifeste.lignes_base)
    expect(m.controles.filter((x: { bloquant: boolean }) => x.bloquant)).toEqual([])

    // Le Reporting mensuel a laissé place à Répartition des charges
    await page.goto('charges')
    await reinitialiserFiltres(page)
    await choisirPeriode(page, 'Juillet')
    await expect(page.locator('#contenu')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)

    // Chaque correction retrouvée dans la feuille de données de juillet
    const sites = await lireJson<{ valeurs: { libelle: string; type_site: string }[] }>(page.request, 'referentiels/site')
    expect(sites.valeurs.find((v) => v.libelle === 'Bonamoussadi')?.type_site).toBe('agence')
    const jul = await lireJson<{ lignes: { matricule: string; nom: string; site: string; service: string; montants: Record<string, string> }[] }>(page.request, 'donnees?annee=2026&mois=7')
    const ligne = (mat: string) => jul.lignes.filter((l) => l.matricule === mat)
    const c = f.manifeste.cibles
    expect(jul.lignes).toHaveLength(f.manifeste.lignes_base)
    expect(Number(ligne(c.non_numerique)[0].montants['Crédit téléphonique'])).toBe(12000)
    expect(ligne(c.site_inconnu)[0].site).toBe('Bonamoussadi')
    expect(ligne(c.service_faute)[0].service).toBe('Pneumatique')
    expect(ligne(c.sans_matricule)[0].nom).toBe(f.manifeste.noms.sans_matricule)
    expect(ligne(c.doublon)).toHaveLength(1)
    expect(ligne(c.mois_isole)).toHaveLength(1)
    expect(ligne(c.mois_faux)).toHaveLength(1)
    expect(Number(ligne(c.negatif)[0].montants['Frais de mission'])).toBe(-2500)
  })

  test('août : fichier propre, aperçu des départs et du nouvel employé, enregistrement', async ({ page }) => {
    test.slow() // enregistrement d'un mois complet : dépasse le délai par défaut
    await connecter(page, ADMIN)
    await importer(page, f.aout)
    // Le site et le service créés en juillet pour deux employés s'y retrouvent : c'est un changement par rapport à juin
    await expect(page.getByRole('heading', { name: 'CONTRÔLE DE LA PAIE — AOÛT 2026' })).toBeVisible()
    await expect(groupesControle(page).getByRole('status').first()).toHaveText(/^Paie prête/)
    await confirmerChangements(page)
    await page.getByRole('button', { name: 'Intégrer la paie d’août 2026' }).click()
    await expect(page.getByRole('heading', { name: 'INTÉGRATION — AOÛT 2026' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('heading', { name: `Lignes (${f.manifeste.lignes_aout})` })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Employés' })).toContainText('1 nouvel employé')
    // Sorties confirmées au contrôle : comptées à part, plus d'oubli possible.
    await expect(page.getByRole('region', { name: 'Employés' })).toContainText('0 oubli ou départ')
    await expect(page.getByRole('region', { name: 'Employés' })).toContainText('2 sorties confirmées')
    await expect(page.getByRole('region', { name: 'Contrôles' })).toContainText('0 erreur bloquante')
    await page.getByRole('button', { name: /Sorties confirmées/ }).click()
    for (const m of f.manifeste.departs_aout) await expect(page.getByRole('region', { name: "Détail de l'aperçu" })).toContainText(m)
    await page.getByRole('button', { name: /Nouveaux employés/ }).click()
    await expect(page.getByRole('region', { name: "Détail de l'aperçu" })).toContainText(f.manifeste.nouveau.matricule)

    // Aperçu du mois : tableaux du Reporting mensuel calculés sur le lot, rien n'est écrit.
    await page.getByRole('button', { name: 'Voir le mois' }).click()
    const mois = page.getByRole('region', { name: 'Aperçu du mois' })
    await expect(mois.getByRole('heading', { name: /APERÇU DU MOIS — AOÛT 2026/ })).toBeVisible({ timeout: 30_000 })
    await expect(mois.getByRole('heading', { name: '1. Reporting global' })).toBeVisible()
    if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE })
    const avant = await lireJson<{ annee: number; mois: number }[]>(page.request, 'rapports/periodes')
    expect(avant.some((p) => p.annee === 2026 && p.mois === 8)).toBe(false)
    await page.getByRole('button', { name: 'Revenir aux contrôles' }).click()
    await expect(mois).toHaveCount(0)

    await page.getByRole('button', { name: /^Intégrer la version \d+$/ }).click()
    await expect(page).toHaveURL(/admin\/donnees$/, { timeout: 30_000 })
    await expect(page.getByText(new RegExp(`^Enregistré : ${f.manifeste.lignes_aout} lignes`))).toBeVisible({ timeout: 30_000 })

    const m = await lireJson(page.request, 'rapports/mensuel?annee=2026&mois=8')
    expect(m.synthese.effectif.fin).toBe(f.manifeste.lignes_aout)
    // Le Reporting mensuel a laissé place à Répartition des charges
    await page.goto('charges')
    await reinitialiserFiltres(page)
    await choisirPeriode(page, 'Août')
    await expect(page.locator('#contenu')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('août : le même fichier réimporté est refusé, rien ne change', async ({ page }) => {
    await connecter(page, ADMIN)
    await importer(page, f.aout)
    await expect(page.getByRole('alert')).toContainText('Ce fichier a déjà été importé et enregistré.')
    const m = await lireJson(page.request, 'rapports/mensuel?annee=2026&mois=8')
    expect(m.synthese.effectif.fin).toBe(f.manifeste.lignes_aout)
  })

  test('août : un fichier révisé remplace le mois après choix ligne par ligne', async ({ page }) => {
    test.slow() // enregistrement d'un mois complet : dépasse le délai par défaut
    const rev = f.manifeste.revisions_aout
    await connecter(page, ADMIN)
    await importer(page, f.aoutRevise)
    await expect(page.getByRole('heading', { name: 'CONTRÔLE DE LA PAIE — AOÛT 2026' })).toBeVisible()
    await confirmerChangements(page)
    await page.getByRole('button', { name: 'Intégrer la paie d’août 2026' }).click()
    await expect(page.getByRole('heading', { name: 'INTÉGRATION — AOÛT 2026' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('region', { name: 'Lignes' })).toContainText(`${rev.length} à mettre à jour`)
    await ouvrirVolet(page, /Lignes à mettre à jour/)
    const detail = page.getByRole('region', { name: "Détail de l'aperçu" })
    for (const r of rev) {
      const ligne = detail.getByRole('row', { name: new RegExp(r.matricule) })
      await expect(ligne).toContainText('Frais de mission')
    }

    // Le premier employé garde ses montants enregistrés, les autres sont remplacés
    await detail.getByRole('row', { name: new RegExp(rev[0].matricule) }).getByLabel('Garder').check()
    await page.getByRole('button', { name: /^Intégrer la version \d+$/ }).click()
    await expect(page).toHaveURL(/admin\/donnees$/, { timeout: 30_000 })
    await expect(page.getByText(new RegExp(`^Enregistré : ${rev.length - 1} lignes`))).toBeVisible({ timeout: 30_000 })

    const aout = await lireJson<{ lignes: { matricule: string; montants: Record<string, string> }[] }>(page.request, 'donnees?annee=2026&mois=8')
    const frais = (mat: string) => Number(aout.lignes.find((l) => l.matricule === mat)!.montants['Frais de mission'] ?? 0)
    expect(frais(rev[0].matricule)).toBe(rev[0].avant)
    for (const r of rev.slice(1)) expect(frais(r.matricule)).toBe(r.apres)
  })
})
