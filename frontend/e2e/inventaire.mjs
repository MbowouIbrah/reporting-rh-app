// Inventaire de l'interface : capture et audit axe (WCAG 2.2 A/AA) de chaque écran.
// Usage : E2E_PASSWORD=... E2E_WEB_PORT=5190 node e2e/inventaire.mjs <dossier>
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const PW = process.env.E2E_PASSWORD
if (!PW) throw new Error('E2E_PASSWORD absent')
const BASE = `http://localhost:${process.env.E2E_WEB_PORT || 5173}/`
const dossier = `captures/${process.argv[2] || 'inventaire'}`
mkdirSync(dossier, { recursive: true })

const ecrans = [
  'budget-realise', 'budget-realise/ms', 'charges', 'graphes', 'individuel', 'rapport',
  'admin', 'admin/donnees', 'admin/saisie', 'admin/employes', 'admin/sites', 'admin/services',
  'admin/postes', 'admin/rubriques', 'admin/correspondance', 'admin/utilisateurs',
]
const mobiles = ['budget-realise', 'charges', 'admin', 'admin/saisie']
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const rapport = []

const browser = await chromium.launch({ executablePath: process.env.E2E_CHROMIUM || undefined })
async function session(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } })
  const page = await ctx.newPage()
  await page.goto(`${BASE}login`)
  return { ctx, page }
}
async function prendre(page, nom, w, axe) {
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${dossier}/${nom.replaceAll('/', '_') || 'connexion'}-${w}.png`, fullPage: w > 500 })
  if (!axe) return
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  for (const v of r.violations) {
    rapport.push(`${nom}: [${v.impact}] ${v.id} x${v.nodes.length} ${v.nodes[0].target.join(' ')}`)
  }
}
async function connecter(page) {
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill('admin@exemple.invalid')
  await page.getByLabel('Mot de passe', { exact: true }).fill(PW)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.waitForURL((u) => !u.pathname.endsWith('/login'))
}

for (const [w, h, liste] of [[1440, 900, ecrans], [390, 844, mobiles]]) {
  const { ctx, page } = await session(w, h)
  await prendre(page, 'connexion', w, w === 1440)
  await connecter(page)
  for (const e of liste) {
    await page.goto(`${BASE}${e}`)
    await prendre(page, e, w, w === 1440)
  }
  await ctx.close()
}
await browser.close()
writeFileSync(`${dossier}/axe.txt`, rapport.join('\n') + '\n')
console.log(`${rapport.length} violation(s) axe -> ${dossier}/axe.txt`)
