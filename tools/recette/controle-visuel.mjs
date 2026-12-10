/**
 * Recette visuelle du contrôle de la paie (navigateur visible) : dépôt d'un fichier chargé d'anomalies dans le
 * dossier surveillé, ouverture du contrôle, résolution groupe par groupe par l'interface, second dépôt en cours
 * de travail, intégration. Captures et rapport dans RECETTE_SORTIE/captures.
 *
 *   cd frontend && node ../tools/recette/controle-visuel.mjs [--sans-fenetre]
 *
 * Prérequis : API en mode dossier sur RECETTE_SORTIE/depot, front (RECETTE_WEB, défaut 5183), fichiers générés par
 * fichier_anomalies.py dans RECETTE_SORTIE/genere. Compte : ligne « admin » de tools/recette/comptes.local.csv
 * (généré par generer_comptes.py), ou RECETTE_EMAIL et RECETTE_MDP.
 */
import { createRequire } from 'node:module'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const { chromium } = createRequire(pathToFileURL(resolve('package.json')))('@playwright/test')

const VISIBLE = !process.argv.includes('--sans-fenetre')
const SORTIE = (process.env.RECETTE_SORTIE || join(tmpdir(), 'rh-recette-visuelle')).replace(/\\/g, '/').replace(/\/$/, '')
const URL = `http://localhost:${process.env.RECETTE_WEB || 5183}`
const FICHIER = 'BrutFinal0926.csv'
const CAPTURES = `${SORTIE}/captures`
const COMPTES = join(dirname(fileURLToPath(import.meta.url)), 'comptes.local.csv')

/** Compte admin : variables RECETTE_EMAIL / RECETTE_MDP, sinon ligne « admin » de comptes.local.csv. */
function lireAdmin() {
  if (process.env.RECETTE_EMAIL && process.env.RECETTE_MDP) return { email: process.env.RECETTE_EMAIL, mdp: process.env.RECETTE_MDP }
  if (!existsSync(COMPTES)) throw new Error(`Comptes introuvables : ${COMPTES} (python tools/recette/generer_comptes.py)`)
  const [entete, ...lignes] = readFileSync(COMPTES, 'utf-8').split(/\r?\n/).filter((l) => l.trim())
  const col = entete.split(';')
  const v = lignes.map((l) => l.split(';')).find((x) => x[col.indexOf('identifiant')] === 'admin')
  if (!v) throw new Error('Compte « admin » absent de comptes.local.csv')
  return { email: v[col.indexOf('email')], mdp: v[col.indexOf('mot_de_passe')] }
}
const ADMIN = lireAdmin()
const GROUPE_SECOND_DEPOT = 2

const journal = []
const ecarts = []
// Journal écrit au fil de l'eau : lisible même si le parcours reste bloqué.
const note = (t) => { journal.push(t); console.log(t); appendFileSync(`${CAPTURES}/journal.txt`, `${t}\n`) }
const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim()
let nCapture = 0
const capturer = async (page, nom) => {
  const f = `${CAPTURES}/${String(++nCapture).padStart(2, '0')}-${nom}.png`
  await page.screenshot({ path: f, fullPage: true })
  note(`  capture ${f}`)
}

async function connexion(page) {
  await page.goto(`${URL}/login`)
  const g = page.getByRole('group', { name: 'Connexion' })
  await g.getByLabel('Adresse e-mail').fill(ADMIN.email)
  await g.getByLabel('Mot de passe', { exact: true }).fill(ADMIN.mdp)
  await g.getByLabel('Mot de passe', { exact: true }).press('Enter')
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 })
}

/** Attend la ligne du fichier dans « Fichiers reçus », recharge l'écran tant qu'elle n'y est pas. */
async function attendreFichier(page) {
  const t0 = Date.now()
  const ligne = page.getByRole('row').filter({ hasText: 'Paie du mois' }).filter({ hasText: FICHIER })
  const bouton = ligne.locator('a, button').filter({ hasText: /^\s*(Corriger|Voir|Terminer)/ })
  while (Date.now() - t0 < 120000) {
    if (await bouton.first().waitFor({ timeout: 45000 }).then(() => true, () => false)) return { bouton: bouton.first(), ms: Date.now() - t0 }
    await page.reload()
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
  }
  throw new Error(`${FICHIER} n'apparaît pas dans les fichiers reçus après 2 min`)
}

const etatControle = async (page) => norm(await page.getByRole('navigation', { name: 'Groupes à vérifier' }).locator('.controle-etat[role=status]').innerText().catch(() => ''))
const progression = async (page) => page.getByRole('progressbar', { name: 'Points réglés' }).getAttribute('aria-valuenow').catch(() => null)

/** Règle une carte ouverte : solution présélectionnée par l'écran (recommandée ou la plus sûre) sinon la première, complément éventuel, puis « Appliquer ». */
async function reglerCarte(page, carte) {
  const titre = norm(await carte.getAttribute('aria-label'))
  const resume = carte.locator('button.pb-resume')
  if ((await resume.getAttribute('aria-expanded')) !== 'true') await resume.click()
  const radios = carte.locator('fieldset.choix input[type=radio]')
  if (!(await radios.count())) return { titre, regle: false, motif: 'aucune solution proposée' }
  const preselection = (await carte.locator('fieldset.choix input[type=radio]:checked').count()) > 0
  if (!preselection) await radios.first().check()
  // Fichier jugé incomplet : l'écran présélectionne l'oubli, qui bloque l'intégration ; la recette confirme la sortie.
  const sortie = carte.locator('fieldset.choix label.opt', { hasText: 'Confirmer la sortie' }).locator('input[type=radio]')
  if (await carte.locator('fieldset.choix label.opt:has(input[type=radio]:checked)', { hasText: 'Signaler un oubli' }).count() && await sortie.count()) await sortie.first().check()
  const option = carte.locator('fieldset.choix label.opt:has(input[type=radio]:checked)').first()
  const libelle = norm(await option.locator('.lib').innerText().catch(() => ''))
  const liste = option.locator('select')
  if (await liste.count()) {
    const valeurs = await liste.first().locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean))
    if (valeurs.length && !(await liste.first().inputValue())) await liste.first().selectOption(valeurs[0])
  }
  const saisie = option.locator('input[type=text]')
  if ((await saisie.count()) && !(await saisie.first().inputValue())) await saisie.first().fill(/montant/i.test(titre) ? '1000' : 'Recette')
  const appliquer = carte.getByRole('button', { name: 'Appliquer', exact: true })
  if (!(await appliquer.count()) || await appliquer.isDisabled()) return { titre, regle: false, motif: `« ${libelle} » : Appliquer grisé` }
  await appliquer.click()
  await page.waitForTimeout(600)
  return { titre, regle: true, libelle, preselection }
}

async function traiterGroupe(page, nom) {
  const enBloc = page.getByRole('button', { name: /^Appliquer les \d+ corrections proposées$/ })
  if (await enBloc.isVisible().catch(() => false)) {
    note(`  ${norm(await enBloc.innerText())}`)
    await enBloc.click()
    await page.waitForTimeout(1000)
  }
  const vus = new Set()
  for (let tour = 0; tour < 80; tour++) {
    const cartes = page.locator('article.pb-ligne')
    const n = await cartes.count()
    let carte = null
    for (let i = 0; i < n; i++) {
      const c = cartes.nth(i)
      const t = (await c.getAttribute('id')) || norm(await c.getAttribute('aria-label'))
      if (vus.has(t)) continue
      if (await c.getByRole('button', { name: 'Appliquer', exact: true }).count() === 0 && await c.locator('fieldset.choix').count() === 0
        && (await c.locator('button.pb-resume').getAttribute('aria-expanded')) === 'true') { vus.add(t); continue }
      carte = c
      vus.add(t)
      break
    }
    if (!carte) break
    try {
      const r = await reglerCarte(page, carte)
      note(r.regle ? `  ✓ ${r.titre} → ${r.libelle}` : `  ✗ ${r.titre} : ${r.motif}`)
      if (!r.regle) ecarts.push(`${nom} — ${r.titre} : ${r.motif}`)
    } catch (e) {
      note(`  ✗ erreur : ${String(e.message).split('\n')[0]}`)
      ecarts.push(`${nom} : ${String(e.message).split('\n')[0]}`)
    }
  }
}

async function main() {
  mkdirSync(CAPTURES, { recursive: true })
  writeFileSync(`${CAPTURES}/journal.txt`, '')
  const navigateur = await chromium.launch({ channel: process.env.RECETTE_NAVIGATEUR || 'msedge', headless: !VISIBLE, slowMo: VISIBLE ? 150 : 0 })
  const page = await navigateur.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => ecarts.push(`erreur JS : ${e.message}`))
  // Diagnostic : appels de décisions (simulation ou enregistrement), durée et issue.
  const reseau = (t) => appendFileSync(`${CAPTURES}/reseau.txt`, `${new Date().toISOString().slice(11, 23)} ${t}
`)
  writeFileSync(`${CAPTURES}/reseau.txt`, '')
  const debuts = new Map()
  page.on('request', (r) => { if (r.url().includes('/decisions')) { debuts.set(r, Date.now()); reseau(`-> ${r.postData()?.includes('"simuler":true') ? 'simul' : 'ENREG'} ${r.postData()?.length}`) } })
  page.on('requestfinished', async (r) => {
    if (!debuts.has(r)) return
    const rep = await r.response()
    reseau(`<- ${rep?.status()} ${Date.now() - debuts.get(r)} ms`)
    const b = await rep?.json().catch(() => null)
    if (b?.anomalies) writeFileSync(`${CAPTURES}/derniere-simulation.json`, JSON.stringify(b.anomalies.filter((a) => a.gravite === 'bloquant'), null, 1))
  })
  page.on('requestfailed', (r) => { if (debuts.has(r)) reseau(`<- ÉCHEC ${r.failure()?.errorText}`) })
  try {
    note('1. Connexion et ouverture de « Renseigner des données »')
    await connexion(page)
    await page.goto(`${URL}/admin/saisie`)
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})

    note(`2. Dépôt de ${FICHIER} (69 points) dans le dossier surveillé`)
    copyFileSync(`${SORTIE}/genere/${FICHIER}`, `${SORTIE}/depot/${FICHIER}`)
    const { bouton, ms } = await attendreFichier(page)
    note(`  reçu et analysé en ${Math.round(ms / 1000)} s`)
    await capturer(page, 'fichier-recu')

    note('3. Ouverture du contrôle de la paie')
    await bouton.click()
    const nav = page.getByRole('navigation', { name: 'Groupes à vérifier' })
    await nav.waitFor({ timeout: 30000 })
    await page.waitForTimeout(1500)
    note(`  état : ${await etatControle(page)}`)
    await capturer(page, 'controle-ouvert')

    const groupes = nav.locator('button.controle-groupe')
    const ng = await groupes.count()
    for (let i = 0; i < ng; i++) {
      const g = groupes.nth(i)
      const nom = norm(await g.innerText())
      if (await g.isDisabled()) { note(`4.${i} ${nom} : désactivé`); continue }
      note(`4.${i} Groupe « ${nom} »`)
      await g.click()
      await page.waitForTimeout(800)
      await traiterGroupe(page, nom)
      note(`  progression : ${await progression(page)} %, état : ${await etatControle(page)}`)
      await capturer(page, `groupe-${i}`)

      if (i === GROUPE_SECOND_DEPOT) {
        note('5. Second dépôt pendant le travail (même mois, fichier propre)')
        copyFileSync(`${SORTIE}/genere/second/${FICHIER}`, `${SORTIE}/depot/${FICHIER}`)
        const bandeau = page.getByRole('alert', { name: /Nouveau fichier reçu/i })
        const vu = await bandeau.waitFor({ timeout: 60000 }).then(() => true, () => false)
        await capturer(page, 'second-depot')
        if (!vu) {
          note('  aucun bandeau « Nouveau fichier reçu »')
          ecarts.push('second dépôt : rien à l’écran')
        } else {
          note(`  bandeau : ${norm(await bandeau.innerText())}`)
          await bandeau.getByRole('button', { name: /Choisir le fichier à garder/i }).click()
          const carte = page.locator('section.carte-fichier')
          await carte.waitFor({ timeout: 30000 })
          await capturer(page, 'second-depot-choix')
          note(`  choix : ${norm(await carte.locator('input[type=radio]:checked').locator('xpath=..').innerText())}`)
          await carte.getByRole('button', { name: 'Appliquer' }).click()
          // La barre des groupes existe aussi sur l'écran « fichier » : attendre que la carte parte.
          await carte.waitFor({ state: 'detached', timeout: 30000 })
          await nav.waitFor({ timeout: 30000 })
          await page.waitForTimeout(1500)
          note(`  retour au contrôle en cours : ${await progression(page)} %, état : ${await etatControle(page)}`)
        }
      }
    }

    note('6. Intégration : « Intégrer la paie », écran INTÉGRATION, puis « Intégrer la version N »')
    const integrer = page.getByRole('button', { name: /^Intégrer la paie d/ })
    await page.waitForTimeout(5000)
    note(`  pied après 5 s : ${norm(await page.locator('.controle-groupes [role=status], [role=status]').allInnerTexts().then((t) => t.join(' | ')))}`)
    note(`  cache : ${await page.evaluate(() => Object.keys(sessionStorage).map((k) => `${k}=${sessionStorage.getItem(k).length}`).join(', '))}`)
    if (!(await integrer.count()) || await integrer.isDisabled()) {
      note('  « Intégrer la paie » absent ou grisé : des points restent')
      ecarts.push('Intégrer la paie grisé à la fin du parcours')
    } else {
      await integrer.click()
      const ecranIntegration = page.getByRole('heading', { name: /^INTÉGRATION —/ })
      // La simulation de l'intégration peut faire apparaître des points non bloquants : l'écran demande un second clic.
      const nouveaux = page.getByText(/ont fait apparaître \d+ nouveaux? points?/)
      let vu = await Promise.race([
        ecranIntegration.waitFor({ timeout: 120000 }).then(() => true, () => false),
        nouveaux.waitFor({ timeout: 120000 }).then(() => 'nouveaux', () => false),
      ])
      if (vu === 'nouveaux') {
        note(`  ${norm(await nouveaux.innerText())} (état : ${await etatControle(page)})`)
        await capturer(page, 'nouveaux-points')
        if (await integrer.isDisabled()) vu = false
        else {
          await integrer.click()
          vu = await ecranIntegration.waitFor({ timeout: 120000 }).then(() => true, () => false)
        }
      }
      if (!vu) {
        note(`  écran d’intégration non atteint : ${await etatControle(page)}`)
        ecarts.push('écran d’intégration non atteint')
      } else {
        await capturer(page, 'integration')
        const final = page.getByRole('button', { name: /^(Intégrer la version \d+|Confirmer l’intégration|Terminer sans rien changer)$/ }).first()
        await final.waitFor({ timeout: 30000 })
        note(`  bouton final : ${norm(await final.textContent())}`)
        await final.click()
        const fini = await page.waitForURL(/admin\/donnees$/, { timeout: 90000 }).then(() => true, () => false)
        note(`  après intégration : ${fini ? norm(await page.getByText(/Enregistré :/).first().innerText().catch(() => '')) : 'pas de retour sur Données'}`)
        if (!fini) ecarts.push('intégration : pas de retour sur Administration : Données')
      }
    }
    await capturer(page, 'fin')
  } catch (e) {
    ecarts.push(`arrêt : ${String(e.message).split('\n')[0]}`)
    note(`ARRÊT : ${e.message}`)
    await capturer(page, 'arret').catch(() => {})
  } finally {
    writeFileSync(`${CAPTURES}/rapport.json`, JSON.stringify({ journal, ecarts }, null, 2))
    note(`\nÉcarts : ${ecarts.length}`)
    for (const e of ecarts) note(`  - ${e}`)
    if (VISIBLE) await page.waitForTimeout(5000)
    await navigateur.close()
  }
}

await main()
