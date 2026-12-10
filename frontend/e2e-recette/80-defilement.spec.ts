import { expect, type Page, test } from '@playwright/test'
import { ADMIN, connecter } from './outils'

/** Aucun cadre de tableau ne défile ni ne coupe son contenu ; seules les sections défilent. */
async function etat(page: Page) {
  return page.evaluate(() => {
    const corps = [...document.querySelectorAll<HTMLElement>('.snap-section .panneau-corps')]
    const sections = [...document.querySelectorAll<HTMLElement>('.snap-section')]
    return {
      cadresDefilants: corps.filter((c) => ['auto', 'scroll'].includes(getComputedStyle(c).overflowY)).length,
      cadresCoupes: corps.filter((c) => {
        const t = c.querySelector('table')
        return t && t.getBoundingClientRect().height > c.getBoundingClientRect().height + 1
      }).length,
      sectionsDefilables: sections.filter((s) => getComputedStyle(s).overflowY === 'auto').length,
      sections: sections.length,
      totauxFiges: [...document.querySelectorAll('.snap-section tbody.pied')].filter((b) => getComputedStyle(b).position === 'sticky').length,
      ligneMin: Math.min(...[...document.querySelectorAll('.snap-section tbody tr')].map((r) => r.getBoundingClientRect().height), 99),
      accrochage: getComputedStyle(document.querySelector('.snap-scroll')!).scrollSnapType,
    }
  })
}

for (const [w, h] of [[1440, 900], [1366, 640]]) {
  test(`défilement des sections ${w}×${h} : tableaux entiers, la section défile`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: w, height: h })
    await connecter(page, ADMIN)
    // Mensuel et Annuel ont laissé place à Répartition des charges (sans sections) : seul Graphes reste en sections
    for (const ecran of ['graphes']) {
      await page.goto(ecran)
      // Premier affichage après les imports de la recette : compilation de Vite et calculs annuels, jusqu'à ~30 s
      await expect.poll(() => page.locator('.snap-section').count(), { timeout: 45_000 }).toBeGreaterThan(1)
      await page.waitForLoadState('networkidle')
      const e = await etat(page)
      expect(e.cadresDefilants, ecran).toBe(0)
      expect(e.cadresCoupes, ecran).toBe(0)
      expect(e.sectionsDefilables, ecran).toBe(e.sections)
      expect(e.accrochage, ecran).toContain('mandatory')
      expect(e.totauxFiges, ecran).toBe(0)
      expect(e.ligneMin, ecran).toBeGreaterThanOrEqual(27.5)
      if (ecran === 'graphes') {
        // Titre du groupe visible sur la même ligne que le menu des groupes
        const menu = (await page.locator('.graphes-tete .menu-groupes').boundingBox())!
        const titre = (await page.locator('.graphes-tete-titre').boundingBox())!
        expect(Math.abs(menu.y + menu.height / 2 - (titre.y + titre.height / 2))).toBeLessThan(1.5)
        expect(titre.x).toBeGreaterThan(menu.x + menu.width)
        await expect(page.locator('.snap-section .graphes-groupe-titre').first()).toBeHidden()
        const premier = await page.locator('.graphes-tete-titre').textContent()
        await page.locator('.rail-point').nth(1).click()
        await expect(page.locator('.graphes-tete-titre')).not.toHaveText(premier!)
      }
      await page.screenshot({ path: `test-results/defilement-${ecran}-${w}x${h}.png` })
    }
  })
}

test('molette : la section haute défile d’abord, puis on passe à la suivante', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1366, height: 640 })
  await connecter(page, ADMIN)
  await page.goto('graphes')
  await expect.poll(() => page.locator('.snap-section').count(), { timeout: 20_000 }).toBeGreaterThan(1)
  await page.waitForLoadState('networkidle')
  // Première section qui dépasse l'écran
  const i = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.snap-section')].findIndex((s) => s.scrollHeight > s.clientHeight + 1),
  )
  test.skip(i < 0, 'aucune section plus haute que l’écran à cette taille')
  const section = page.locator('.snap-section').nth(i)
  await section.evaluate((s) => s.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(400)
  // Le bouton du rail porte le titre de la section suivante, même au milieu d'une section
  await expect(page.locator('.rail-suite')).toHaveAttribute('aria-label', (await page.locator('.rail-point').nth(i + 1).getAttribute('aria-label'))!)
  const box = (await section.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 200)
  await expect.poll(() => section.evaluate((s) => s.scrollTop)).toBeGreaterThan(0)
  const avant = await page.locator('.rail-point').nth(i).getAttribute('aria-label')
  // Même geste qui arrive au bout de la section : on reste sur la section
  await section.evaluate((s) => { s.scrollTop = s.scrollHeight - s.clientHeight - 40 })
  await page.waitForTimeout(400)
  for (let k = 0; k < 8; k++) {
    await page.mouse.wheel(0, 120)
    await page.waitForTimeout(40)
  }
  await page.waitForTimeout(600)
  await expect(page.locator('.rail-point.actif')).toHaveAttribute('aria-label', avant!)
  // Relâché puis nouveau geste : section suivante
  await page.mouse.wheel(0, 120)
  await expect.poll(() => page.locator('.rail-point.actif').getAttribute('aria-label')).not.toBe(avant)
  // La flèche du rail mène aussi à la suite
  const ici = await page.locator('.rail-point.actif').getAttribute('aria-label')
  await page.waitForTimeout(800)
  const cible = await page.locator('.rail-suite').getAttribute('aria-label')
  await page.locator('.rail-suite').click()
  await expect(page.locator('.rail-point.actif')).toHaveAttribute('aria-label', cible!)
  expect(cible).not.toBe(ici)
})

test('individuel : rubriques à gauche, Total, période comparée et Var. figés au défilement horizontal', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1024, height: 768 })
  await connecter(page, ADMIN)
  await page.goto('individuel')
  const defile = page.locator('.indiv-defile').first()
  await expect(defile).toBeVisible({ timeout: 20_000 })
  // Année entière : plusieurs mois en colonnes, plus large que l'écran
  await page.getByRole('button', { name: /^Période/ }).click()
  const calendrier = page.getByRole('dialog', { name: 'Période' })
  await calendrier.getByRole('button', { name: '2026', exact: true }).click()
  await calendrier.getByRole('button', { name: 'OK' }).click()
  await expect.poll(() => defile.locator('thead th').count(), { timeout: 20_000 }).toBeGreaterThan(6)
  await page.waitForLoadState('networkidle')
  test.skip(!(await defile.evaluate((d) => d.scrollWidth > d.clientWidth + 1)), 'tableau entier à cette largeur')
  const cadre = (await defile.boundingBox())!
  const dedans = async (sel: string, cote: string) => {
    const b = (await defile.locator(sel).boundingBox())!
    expect(b.x, `${sel} (${cote})`).toBeGreaterThanOrEqual(cadre.x - 1)
    expect(b.x + b.width, `${sel} (${cote})`).toBeLessThanOrEqual(cadre.x + cadre.width + 1)
  }
  for (const [cote, pos] of [['début', 0], ['fin', 1e6]] as const) {
    await defile.evaluate((d, x) => { d.scrollLeft = x }, pos)
    for (const sel of ['thead th:first-child', 'thead th.tot', 'thead th.cmp', 'thead th.var']) await dedans(sel, cote)
  }
  // Colonnes figées opaques : un mois défilé dessous ne se voit pas au travers
  const fonds = await defile.locator('tbody tr:first-child :is(th, .tot, .cmp, .var)').evaluateAll((els) =>
    els.map((e) => getComputedStyle(e).backgroundColor))
  expect(fonds.filter((c) => c === 'rgba(0, 0, 0, 0)' || c === 'transparent')).toEqual([])
  await page.screenshot({ path: 'test-results/individuel-fige.png' })
})

test('rail : points fixes, le bouton remonte en haut sur la dernière section', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await connecter(page, ADMIN)
  await page.goto('graphes')
  await expect.poll(() => page.locator('.snap-section').count(), { timeout: 20_000 }).toBeGreaterThan(1)
  const points = page.locator('.rail-point')
  const y0 = (await points.first().boundingBox())!.y
  await points.last().click()
  await expect(points.last()).toHaveClass(/actif/)
  await expect(page.locator('.rail-suite.haut')).toBeVisible()
  expect(Math.abs((await points.first().boundingBox())!.y - y0)).toBeLessThan(1)
  await page.locator('.rail-suite').click()
  await expect(points.first()).toHaveClass(/actif/)
})

test('graphes 1912×995 : aucune barre de défilement inutile', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1912, height: 995 })
  await connecter(page, ADMIN)
  await page.goto('graphes')
  await expect.poll(() => page.locator('.snap-section').count(), { timeout: 20_000 }).toBeGreaterThan(1)
  await page.waitForLoadState('networkidle')
  const debords = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.snap-section')].filter((s) => s.scrollHeight > s.clientHeight + 1).length,
  )
  expect(debords).toBe(0)
})

test('graphes : les graphiques apparaissent dans l’ordre de lecture', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1912, height: 995 })
  // Note l'ordre d'apparition des tracés (position du graphe dans le document)
  await page.addInitScript(() => {
    const vus: number[] = []
    ;(window as unknown as { ordreGraphes: number[] }).ordreGraphes = vus
    new MutationObserver(() => {
      const figures = [...document.querySelectorAll('figure.graphe')]
      figures.forEach((f, i) => {
        if (f.querySelector('.recharts-responsive-container') && !f.hasAttribute('data-vu')) {
          f.setAttribute('data-vu', '')
          vus.push(i)
        }
      })
    }).observe(document, { childList: true, subtree: true })
  })
  await connecter(page, ADMIN)
  await page.goto('graphes')
  await expect.poll(() => page.locator('figure.graphe .recharts-responsive-container').count(), { timeout: 20_000 }).toBeGreaterThan(3)
  await page.waitForTimeout(1500)
  const ordre = await page.evaluate(() => (window as unknown as { ordreGraphes: number[] }).ordreGraphes)
  expect(ordre.length).toBeGreaterThan(3)
  expect(ordre).toEqual([...ordre].sort((a, b) => a - b))
})
