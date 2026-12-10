/**
 * Recette du parcours complet : la paie dépose deux fichiers dans le dossier surveillé, l'administrateur
 * est prévenu, vérifie, corrige et publie ; les chiffres affichés sont comparés aux attendus.
 *
 *   cd frontend && node ../tools/recette/parcours-complet.mjs [--sans-fenetre]
 *
 * Étapes : 0 préparation (base, fichiers de paie, dossier vide) ; 1 lancement API (8012) et front (5175) ;
 * 2 relevé API avant dépôt ; 3 dépôt des deux fichiers, attente des notifications ; 4 parcours A (admin,
 * sans publier) ; 5 corrections et publication par l'interface ; 6 parcours C (mêmes écrans) ; 7 rapport.
 *
 * Variables : PARCOURS_SORTIE (défaut C:/tmp/parcours-complet), PARCOURS_SMTP=1 pour reprendre SMTP_*
 * de l'environnement (sinon SMTP vide : aucun envoi). Les e-mails ne peuvent viser que
 * ibmbowou-ext@cfao.com (MAIL_DESTINATAIRES_AUTORISES). Code de sortie 1 si un écart chiffré est relevé.
 */
import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { chromium, request } = createRequire(pathToFileURL(resolve('package.json')))('@playwright/test')

const ARGS = process.argv.slice(2)
const VISIBLE = !ARGS.includes('--sans-fenetre')
const FRONT = resolve('.')
const RACINE = resolve('..')
const BACKEND = resolve(RACINE, 'backend')
const PY = resolve(BACKEND, '.venv', 'Scripts', 'python.exe')
const COMPTES = resolve(RACINE, 'tools', 'recette', 'comptes.local.csv')
const SORTIE = (process.env.PARCOURS_SORTIE || 'C:/tmp/parcours-complet').replace(/\/$/, '')
const GENERE = `${SORTIE}/genere`
const DEPOT = `${SORTIE}/depot`
const BASE = 'recette-parcours.db'
const BASE_ABS = resolve(BACKEND, BASE).replace(/\\/g, '/')
const PORT_API = 8012
const PORT_WEB = 5175
const API = `http://127.0.0.1:${PORT_API}`
const URL = `http://localhost:${PORT_WEB}`
const ADMIN_MAIL = 'ibmbowou-ext@cfao.com'
const FICHIERS = ['BrutFinal0926.csv', 'BrutFinal1026.csv']
const MOIS_RELEVES = [{ n: 8, nom: 'Août' }, { n: 9, nom: 'Septembre' }, { n: 10, nom: 'Octobre' }]
const SEUIL_LENT_MS = 3000
const NAVIGATEURS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]

const attente = (ms) => new Promise((r) => setTimeout(r, ms))
const norm = (t) => String(t ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()

// ------------------------------------------------------------------ rapport

const checklist = [] // { etape, point, ok, note }
const constats = [] // { ecran, type, detail }
const ecarts = [] // écarts chiffrés : provoquent un code de sortie 1
const temps = [] // { ecran, ms }
const gestes = [] // { type, matricule, ligne, geste, ok, note }
const rapport = {} // données brutes de rapport.json
let etape = 0

function cocher(point, ok, note = '') {
  checklist.push({ etape, point, ok, note })
  console.log(`  ${ok === null ? '-' : ok ? 'OK' : 'KO'} ${point}${note ? ` (${note})` : ''}`)
}
function constater(ecran, type, detail) {
  if (constats.some((c) => c.ecran === ecran && c.detail === detail)) return
  constats.push({ ecran, type, detail })
  console.log(`  ! ${type} : ${detail}`)
}
function ecart(detail) {
  ecarts.push(detail)
  console.log(`  ECART : ${detail}`)
}
function titre(n, texte) {
  etape = n
  console.log(`\n${n}. ${texte}`)
}
async function capture(page, nom) {
  await page.screenshot({ path: `${SORTIE}/captures/${String(etape).padStart(2, '0')}-${nom}.png` }).catch(() => {})
}

// ------------------------------------------------------------------ processus

const processus = []
function lancer(nom, cmd, args, { cwd, env, journal }) {
  const fd = openSync(journal, 'a')
  const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', fd, fd], windowsHide: true })
  p.on('error', (e) => console.log(`  ! ${nom} : ${e.message}`))
  processus.push({ nom, p })
  return p
}
function arreter() {
  for (const { p } of processus.splice(0)) {
    if (!p.pid) continue
    try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* déjà arrêté */ }
  }
}
function executer(cmd, args, opts) {
  return execFileSync(cmd, args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...opts })
}
async function attendreUrl(url, ms, quoi) {
  const fin = Date.now() + ms
  while (Date.now() < fin) {
    try { if ((await fetch(url)).status < 500) return } catch { /* pas encore prêt */ }
    await attente(500)
  }
  throw new Error(`${quoi} ne répond pas après ${ms / 1000} s (${url})`)
}

// ------------------------------------------------------------------ comptes et API

function lireAdmin() {
  if (!existsSync(COMPTES)) throw new Error(`Comptes introuvables : ${COMPTES} (python tools/recette/generer_comptes.py)`)
  const [entete, ...lignes] = readFileSync(COMPTES, 'utf-8').split(/\r?\n/).filter((l) => l.trim())
  const col = entete.split(';')
  const v = lignes.map((l) => l.split(';')).find((x) => x[col.indexOf('identifiant')] === 'admin')
  if (!v) throw new Error('Compte « admin » absent de comptes.local.csv')
  return { email: ADMIN_MAIL, mdp: v[col.indexOf('mot_de_passe')] }
}

let ctxApi
async function api(chemin, { tolere = [] } = {}) {
  const r = await ctxApi.get(`api/v1/${chemin}`)
  if (r.status() === 200) return r.json()
  if (r.status() === 404 || tolere.includes(r.status())) return null
  throw new Error(`GET ${chemin} : HTTP ${r.status()}`)
}

const empreinte = (x) => createHash('sha1').update(JSON.stringify(x)).digest('hex').slice(0, 12)

/** Chiffres de synthèse d'un mois lu par l'API (null si le mois n'est pas publié). */
async function releveApi(annee, mois) {
  const m = await api(`rapports/mensuel?annee=${annee}&mois=${mois}`)
  if (!m) return null
  const s = m.synthese
  return {
    effectif_debut: s.effectif.debut, recrutements: s.effectif.recrutements, departs: s.effectif.departs, effectif: s.effectif.fin,
    masse_salariale: s.ms.m, masse_salariale_m1: s.ms.m1, remuneration_globale: s.remuneration_globale,
    salaire: s.salaire.m, commissions: s.commissions.m, primes_total: s.primes_total.m,
    ca: s.ca, marge: s.marge, bloquants: (m.controles ?? []).filter((c) => c.bloquant).length,
    empreinte: empreinte(m),
  }
}

async function releveComplet() {
  const periodes = await api('rapports/periodes')
  const mois = {}
  for (const { n } of MOIS_RELEVES) mois[n] = await releveApi(2026, n)
  const annuel = {}
  for (const { n } of MOIS_RELEVES) {
    const a = await api(`rapports/annuel?annee=2026&mois=${n}`)
    annuel[n] = a ? empreinte(a) : null
  }
  return { periodes: periodes.filter((p) => p.annee === 2026).map((p) => p.mois), mois, annuel }
}

// ------------------------------------------------------------------ 0. préparation

function preparer() {
  titre(0, 'Préparation : base, fichiers de paie, dossier surveillé vide')
  rmSync(SORTIE, { recursive: true, force: true })
  for (const d of [SORTIE, `${SORTIE}/captures`, GENERE, DEPOT]) mkdirSync(d, { recursive: true })
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8' }
  const r = executer(PY, ['-X', 'utf8', '-W', 'ignore', '../tools/recette/reinit.py', '--base', BASE, '--fin', '2026-08'], { cwd: BACKEND, env })
  writeFileSync(`${SORTIE}/reinit.log`, r)
  cocher('Base de recette réinitialisée jusqu’à août 2026', existsSync(BASE_ABS), BASE)
  const g = executer(PY, ['-X', 'utf8', '../tools/recette/fichiers_paie.py', GENERE, '--base', BASE, '--admin-mail'], { cwd: BACKEND, env })
  writeFileSync(`${SORTIE}/fichiers_paie.log`, g)
  const manifeste = JSON.parse(readFileSync(`${GENERE}/manifeste.json`, 'utf-8'))
  cocher('Fichiers de paie générés', FICHIERS.every((f) => existsSync(`${GENERE}/${f}`)), FICHIERS.join(', '))
  cocher('Dossier surveillé vide', readdirSync(DEPOT).length === 0)
  rapport.manifeste = manifeste
  return manifeste
}

// ------------------------------------------------------------------ 1. lancement

async function demarrer() {
  titre(1, `Lancement de l’API (${PORT_API}) et du front (${PORT_WEB})`)
  const smtp = process.env.PARCOURS_SMTP === '1'
  const env = {
    ...process.env,
    DATABASE_URL: `sqlite:///${BASE_ABS}`, ENV: 'dev', COOKIE_SECURE: 'false',
    SECRET_KEY: 'parcours-complet-' + 'x'.repeat(40),
    IMPORT_MODE: 'dossier', IMPORT_DIR: DEPOT, IMPORT_SCRUTATION_SECONDES: '2',
    APP_URL: URL, MAIL_DESTINATAIRES_AUTORISES: ADMIN_MAIL, PYTHONIOENCODING: 'utf-8',
  }
  if (!smtp) env.SMTP_HOST = ''
  for (const k of Object.keys(env)) if (!smtp && k.startsWith('SMTP_') && k !== 'SMTP_HOST') delete env[k]
  rapport.smtp = smtp ? { actif: true, hote: env.SMTP_HOST || '', port: env.SMTP_PORT || '' } : { actif: false }
  lancer('api', PY, ['-X', 'utf8', '-m', 'uvicorn', 'app.main:app', '--port', String(PORT_API), '--log-level', 'info'],
    { cwd: BACKEND, env, journal: `${SORTIE}/api.log` })
  lancer('vite', process.execPath, [resolve(FRONT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT_WEB), '--strictPort'],
    { cwd: FRONT, env: { ...process.env, API_PORT: String(PORT_API) }, journal: `${SORTIE}/vite.log` })
  await attendreUrl(`${API}/health`, 60000, 'API')
  await attendreUrl(`${URL}/`, 60000, 'Front')
  cocher('API et front démarrés', true, smtp ? 'SMTP repris de l’environnement' : 'SMTP vide : aucun envoi')
  ctxApi = await request.newContext({ baseURL: `${API}/` })
  const admin = lireAdmin()
  const r = await ctxApi.post('api/v1/auth/login', { data: { email: admin.email, password: admin.mdp } })
  if (r.status() !== 200) throw new Error(`Connexion API de ${admin.email} impossible (HTTP ${r.status()})`)
  cocher(`Connexion API de ${admin.email}`, true)
  return admin
}

// ------------------------------------------------------------------ 3. dépôt

function lignesJournal(motifs) {
  if (!existsSync(`${SORTIE}/api.log`)) return []
  return readFileSync(`${SORTIE}/api.log`, 'utf-8').split(/\r?\n/).filter((l) => motifs.some((m) => l.includes(m)))
}

/** Attend que le lot et sa notification existent pour un fichier déposé. */
async function attendreLot(fichier, limiteMs = 90000) {
  const t0 = Date.now()
  let lot = null
  let notif = null
  while (Date.now() - t0 < limiteMs) {
    await attente(2000)
    lot = (await api('imports')).find((l) => l.fichier_nom === fichier && l.statut !== 'annule') ?? null
    notif = ((await api('notifications')).notifications ?? []).find((n) => /^Fichier reçu/.test(n.titre) && n.titre.includes(fichier)) ?? null
    if (lot && notif) break
  }
  return { lot, notif, ms: Date.now() - t0 }
}

async function deposer() {
  titre(3, 'Dépôt des deux fichiers dans le dossier surveillé (un par un)')
  const [premier, second] = FICHIERS
  // Premier fichier seul : c'est le seul qui peut déclencher un e-mail.
  copyFileSync(`${GENERE}/${premier}`, `${DEPOT}/${premier}`)
  const r1 = await attendreLot(premier)
  let envoye = false
  if (rapport.smtp.actif) {
    // Attente de la ligne « E-mail envoyé » du journal de l'API (60 s au plus).
    const t1 = Date.now()
    while (Date.now() - t1 < 60000) {
      if (lignesJournal(['E-mail envoyé']).length > 0) { envoye = true; break }
      await attente(1000)
    }
  }
  // Coupure immédiate des e-mails de l'administrateur : plus aucun envoi ensuite.
  const rp = await ctxApi.put('api/v1/notifications/preferences', { data: { notif_mail: false } })
  const pref = rp.status() === 200 ? await rp.json() : null
  const coupe = rp.status() === 200 && pref?.notif_mail === false
  cocher('E-mails de l’administrateur désactivés avant le second dépôt', coupe, `HTTP ${rp.status()}`)
  if (!coupe) throw new Error('Impossible de désactiver les e-mails de l’administrateur : arrêt avant le second dépôt')
  copyFileSync(`${GENERE}/${second}`, `${DEPOT}/${second}`)
  const r2 = await attendreLot(second)
  const ms = r1.ms + r2.ms
  const lots = [r1.lot, r2.lot].filter(Boolean)
  const notifs = [r1.notif, r2.notif].filter(Boolean)
  cocher('Les deux fichiers sont devenus des lots', lots.length === 2, `${(ms / 1000).toFixed(1)} s`)
  const restes = readdirSync(DEPOT, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name)
  cocher('Dossier surveillé vide après réception (originaux rangés en base)', restes.length === 0, restes.join(', '))
  cocher('Deux notifications « Fichier reçu » dans la cloche admin', notifs.length >= 2, notifs.map((n) => `${n.titre} : ${n.texte}`).join(' | '))
  const mails = lignesJournal(['E-mail envoyé', 'E-mail non envoyé', 'E-mail « fichier reçu » impossible', 'SMTP'])
  const nbEnvoyes = mails.filter((l) => l.includes('E-mail envoyé')).length
  if (rapport.smtp.actif) cocher('Un seul e-mail envoyé au total', nbEnvoyes <= 1, `${nbEnvoyes} ligne(s) « E-mail envoyé »`)
  rapport.depot = { delai_s: +(ms / 1000).toFixed(1), lots, notifications: notifs, mails }
  rapport.email = rapport.smtp.actif
    ? (envoye || nbEnvoyes > 0 ? 'envoyé (un seul), puis e-mails de l’administrateur désactivés' : 'aucun envoi relevé malgré SMTP actif')
    : 'aucun envoi : SMTP vide (e-mail non envoyé faute de serveur)'
  console.log(`  e-mail : ${rapport.email}`)
  return lots
}

// ------------------------------------------------------------------ navigateur : outils

const sansLien = (t) => norm(t)

async function textePrincipal(page) {
  return norm(await page.locator('main').first().innerText().catch(() => ''))
}

/** Ouvre un écran et mesure le temps jusqu'à ce que le contenu soit affiché. */
async function ouvrir(page, ecran, { menu, url, attendu }) {
  const t0 = Date.now()
  if (menu) await menu.first().click()
  else await page.goto(`${URL}${url}`)
  let ok = true
  try {
    await page.locator('main').first().waitFor({ timeout: 20000 })
    if (attendu) await page.getByText(attendu).first().waitFor({ timeout: 20000 })
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
  } catch {
    ok = false
  }
  const ms = Date.now() - t0
  temps.push({ ecran, ms })
  if (!ok) cocher(`${ecran} : contenu affiché`, false, `« ${attendu} » absent après 20 s`)
  if (ms > SEUIL_LENT_MS) constater(ecran, 'Lenteur', `affichage en ${(ms / 1000).toFixed(1)} s (seuil ${SEUIL_LENT_MS / 1000} s)`)
  return ok
}

const menuHaut = (page, nom) => page.locator('header').getByRole('link', { name: nom, exact: true })

async function connexionNavigateur(page, admin) {
  await page.goto(`${URL}/login`)
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Adresse e-mail').fill(admin.email)
  await page.getByRole('group', { name: 'Connexion' }).getByLabel('Mot de passe', { exact: true }).fill(admin.mdp)
  const t0 = Date.now()
  await page.getByRole('button', { name: 'Se connecter' }).click()
  const menu = page.getByRole('navigation', { name: 'Rapports' })
  await menu.waitFor({ timeout: 20000 })
  temps.push({ ecran: 'Connexion administrateur', ms: Date.now() - t0 })
  cocher('Connexion de l’administrateur dans le navigateur', true)
}

/** Le calendrier de période propose-t-il ce mois (bouton actif) ? Ouvre puis ferme le calendrier. */
async function moisProposeCalendrier(page, mois, annee = 2026) {
  await page.getByRole('button', { name: /^Période/ }).first().click()
  const calendrier = page.getByRole('dialog', { name: 'Période' })
  await calendrier.waitFor({ timeout: 10000 })
  const affichee = async () => Number(await calendrier.locator('.cal-annee').textContent())
  for (let i = 0; i < 6 && (await affichee()) !== annee; i++) {
    await calendrier.getByRole('button', { name: (await affichee()) < annee ? 'Année suivante' : 'Année précédente' }).click()
  }
  const bouton = calendrier.getByRole('button', { name: `${mois.toLowerCase()} ${annee}` })
  const dispo = (await bouton.count()) > 0 && (await bouton.first().isEnabled())
  await page.keyboard.press('Escape')
  await attente(300)
  return dispo
}

/** Ouvre un écran de rapport sur un mois (paramètre d'adresse « periode », comme le calendrier). */
async function ouvrirMois(page, ecran, chemin, n, attendu) {
  return ouvrir(page, ecran, { url: `${chemin}?periode=2026-${String(n).padStart(2, '0')}`, attendu })
}

// ------------------------------------------------------------------ chiffres affichés

const grouper = (s) => s.replace(/\B(?=(\d{3})+$)/g, ' ')
const entier = (v) => grouper(String(v).replace(/^-/, '').split('.')[0])
const arrondi = (v) => grouper(String(Math.round(Math.abs(Number(v)))))
const abrege = (v) => {
  const n = Math.abs(Number(v))
  const [d, u] = Math.round(n / 100) >= 10000 ? [1e6, 'M'] : [1e3, 'K']
  return `${(n / d).toFixed(1).replace('.', ',')} ${u}`
}

const abregeEntier = (v) => {
  const n = Math.abs(Number(v))
  return n >= 1e6 ? `${Math.round(n / 1e6)} M` : `${Math.round(n / 1e3)} K`
}

/** Chiffres attendus d'un mois (relevé API) et leurs écritures possibles à l'écran. */
function attendus(r) {
  const montant = (nom, v) => ({ nom, valeur: v, formes: [...new Set([entier(v), arrondi(v), abrege(v), abregeEntier(v)])] })
  return [
    { nom: 'Effectif fin de mois', valeur: String(r.effectif), mot: true, formes: [String(r.effectif)] },
    montant('Masse salariale', r.masse_salariale),
    montant('Rémunération globale', r.remuneration_globale),
    montant('Salaire', r.salaire),
    montant('Commissions', r.commissions),
  ]
}

function verifierAffichage(texte, r) {
  return attendus(r).map((a) => {
    const trouve = a.mot
      ? new RegExp(`(^|[^\\d])${a.formes[0]}([^\\d]|$)`).test(texte)
      : a.formes.some((f) => texte.includes(f))
    return { figure: a.nom, attendu: a.valeur, formes: a.formes.join(' | '), trouve }
  })
}

/** Relève, pour chaque mois voulu, les chiffres de « Répartition des charges » et « Budget réalisé ». */
async function releverChiffres(page, phase, releveApiMois) {
  const sortie = {}
  for (const { n, nom } of MOIS_RELEVES) {
    const entree = { dispo: false, ecrans: {} }
    sortie[n] = entree
    await page.goto(`${URL}/charges`)
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
    entree.dispo = await moisProposeCalendrier(page, nom)
    if (!entree.dispo) {
      cocher(`${phase} : ${nom} 2026 proposé dans le calendrier`, null, 'mois non proposé (non publié)')
      continue
    }
    for (const [ecran, chemin, attendu] of [['Répartition des charges', '/charges', 'Types de charge'], ['Budget réalisé', '/resume', null]]) {
      await ouvrirMois(page, `${ecran} (${nom})`, chemin, n, attendu)
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
      await attente(800)
      const texte = await textePrincipal(page)
      const alerte = norm(await page.getByRole('alert').first().innerText().catch(() => ''))
      const r = releveApiMois[n]
      entree.ecrans[ecran] = { alerte, extrait: texte.slice(0, 300), chiffres: r ? verifierAffichage(texte, r) : [] }
      await capture(page, `${phase.toLowerCase().replace(/\W+/g, '')}-${ecran.toLowerCase().replace(/\W+/g, '-')}-${n}`)
    }
  }
  return sortie
}

// ------------------------------------------------------------------ parcours des écrans

async function parcourirEcrans(page, phase) {
  const vus = []
  const ecrans = [
    ['Budget réalisé', menuHaut(page, 'Budget réalisé'), null],
    ['Graphes', menuHaut(page, 'Graphes'), null],
    ['Répartition des charges', menuHaut(page, 'Répartition des charges'), 'Types de charge'],
    ['Individuel', menuHaut(page, 'Individuel'), null],
    // Administration : accueil à cartes et fil d'Ariane, sans menu latéral ; chaque page s'ouvre par son adresse.
    ['Administration : accueil', '/admin', 'Renseigner des données'],
    ['Administration : Données', '/admin/donnees', null],
    ['Administration : Employés', '/admin/employes', null],
    ['Administration : Sites', '/admin/sites', null],
    ['Administration : Correspondance de la paie', '/admin/correspondance', null],
    ['Administration : Utilisateurs', '/admin/utilisateurs', null],
  ]
  for (const [ecran, menu, attendu] of ecrans) {
    const url = typeof menu === 'string' ? menu : null
    if (!url && !(await menu.count())) { cocher(`${phase} : ${ecran}`, false, 'entrée de menu absente'); continue }
    const ok = await ouvrir(page, ecran, url ? { url, attendu } : { menu, attendu })
    const texte = await textePrincipal(page)
    const alerte = norm(await page.getByRole('alert').first().innerText().catch(() => ''))
    cocher(`${phase} : ${ecran} affiché`, ok && !alerte, alerte || '')
    if (alerte) constater(ecran, 'Alerte affichée', alerte.slice(0, 160))
    vus.push({ ecran, ok, alerte, extrait: texte.slice(0, 200) })
    await capture(page, `${phase.toLowerCase().replace(/\W+/g, '')}-${ecran.toLowerCase().replace(/\W+/g, '-')}`)
  }
  const cloche = page.getByRole('button', { name: /^Notifications/ })
  if (await cloche.count()) {
    await cloche.click()
    await attente(800)
    const panneau = page.locator('[role=dialog], [role=menu], .cloche-panneau, .cloche-liste').first()
    const texte = norm(await ((await panneau.count()) ? panneau : page.locator('header')).innerText().catch(() => ''))
    vus.push({ ecran: 'Cloche de notifications', ok: true, extrait: texte.slice(0, 400) })
    await capture(page, `${phase.toLowerCase().replace(/\W+/g, '')}-cloche`)
    await page.keyboard.press('Escape')
  }
  return vus
}

// ------------------------------------------------------------------ écran Saisie

async function ouvrirSaisie(page) {
  await page.goto(`${URL}/admin`)
  await page.getByRole('link', { name: 'Renseigner des données' }).click()
  await page.getByRole('heading', { name: 'RENSEIGNER DES DONNÉES' }).waitFor({ timeout: 20000 })
  // La liste de tous les fichiers reçus est repliée sous le tableau du mois.
  const tous = page.locator('details.dossier-tous')
  await tous.waitFor({ timeout: 20000 })
  if ((await tous.getAttribute('open')) === null) await tous.locator('summary').click()
  await page.getByRole('region',{ name: 'Fichiers reçus par le dossier de paie' }).waitFor({ timeout: 20000 })
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
}

async function listeDossier(page) {
  const lignes = page.getByRole('region', { name: 'Fichiers reçus par le dossier de paie' }).locator('tbody tr')
  const n = await lignes.count()
  const sortie = []
  for (let i = 0; i < n; i++) sortie.push(norm(await lignes.nth(i).innerText()))
  return sortie
}

/** Libellé de chaque problème que l'écran montre pour le lot en cours d'ouverture. */
async function problemesAffiches(page) {
  const reg = page.getByRole('region', { name: 'Erreurs du fichier' })
  await reg.waitFor({ timeout: 30000 }).catch(() => {})
  await attente(1500)
  const titreEcran = norm(await page.locator('h2.bandeau-titre').first().innerText().catch(() => ''))
  const alerte = norm(await page.getByRole('alert').first().innerText().catch(() => ''))
  const volets = []
  const boutons = reg.locator('button[aria-expanded]')
  const nb = await boutons.count()
  for (let i = 0; i < nb && i < 12; i++) volets.push(norm(await boutons.nth(i).innerText().catch(() => '')))
  const rangs = reg.locator('tbody tr')
  const nr = await rangs.count()
  const lignes = []
  for (let i = 0; i < nr && i < 60; i++) {
    const t = norm(await rangs.nth(i).innerText().catch(() => ''))
    if (t) lignes.push(t.slice(0, 220))
  }
  return { titre: titreEcran, alerte, volets, lignes }
}

async function voirLot(page, nom) {
  const b = page.getByRole('button', { name: `Voir ${nom}`, exact: true })
  await b.waitFor({ timeout: 20000 })
  await b.click()
}

// ------------------------------------------------------------------ corrections par l'interface

const regionErreurs = (page) => page.getByRole('region', { name: 'Erreurs du fichier' })
const re = (t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
const boutonLigne = (page, n) => page.getByRole('button', { name: `Détail de la ligne ${n}`, exact: true })

/**
 * Ouvre le volet qui porte le point (ligne, colonne), déplie la ligne et rend la zone de détail
 * (une seule à la fois dans l'écran : un volet ouvert, une ligne dépliée).
 */
async function ouvrirPoint(page, ligne, colonne, motif) {
  const reg = regionErreurs(page)
  const volets = reg.locator('button.volet-bouton')
  const nb = await volets.count()
  for (let i = 0; i < nb; i++) {
    const v = volets.nth(i)
    if ((await v.getAttribute('aria-expanded')) !== 'true') {
      await v.click()
      await page.waitForTimeout(500)
    }
    let rangs = reg.locator('tr').filter({ has: boutonLigne(page, ligne) })
    if (colonne) rangs = rangs.filter({ hasText: colonne })
    if (motif) rangs = rangs.filter({ hasText: motif })
    if (!(await rangs.count())) continue
    const rang = rangs.first()
    const b = rang.getByRole('button', { name: `Détail de la ligne ${ligne}`, exact: true })
    if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click()
    const detail = rang.locator('xpath=following-sibling::tr[1]')
    await detail.locator('.actions-point, .ligne-fichier').first().waitFor({ timeout: 15000 })
    await page.waitForTimeout(300)
    return detail
  }
  return null
}

/** Choisit, dans la zone de détail, l'option de la liste de décisions dont le libellé correspond. */
async function choisirDans(page, zone, regex) {
  const sel = zone.locator('select').filter({ has: page.locator('option', { hasText: regex }) }).first()
  if (!(await sel.count())) return null
  const opt = sel.locator('option').filter({ hasText: regex }).first()
  const libelle = norm(await opt.textContent())
  const valeur = await opt.getAttribute('value')
  await sel.selectOption(valeur !== null ? { value: valeur } : { index: 1 }, { timeout: 8000 })
  await page.waitForTimeout(500)
  return libelle
}

async function corrigerCellule(page, zone, ligne, colonne, valeur) {
  const t = zone.getByRole('table', { name: `Ligne ${ligne} du fichier` })
  await t.waitFor({ timeout: 10000 })
  const entetes = (await t.locator('thead th').allTextContents()).map(norm)
  const rang = entetes.indexOf(colonne)
  if (rang < 0) throw new Error(`colonne « ${colonne} » absente de la ligne affichée`)
  await t.locator('tbody tr').first().locator('td').nth(rang).click()
  const nom = `${colonne}, ligne ${ligne}`
  const champ = page.getByRole('textbox', { name: nom }).or(page.getByRole('combobox', { name: nom }))
  await champ.fill(valeur, { timeout: 5000 })
  await champ.press('Enter')
  await champ.waitFor({ state: 'detached', timeout: 10000 })
  return `cellule « ${colonne} » ligne ${ligne} saisie à ${valeur}`
}

const CODE_DEFAUT = {
  montant_non_numerique: /^NON_NUMERIQUE$/,
  site_inconnu: /^REFERENTIEL_INCONNU$/,
  service_mal_orthographie: /^REFERENTIEL_INCONNU$/,
  service_nouveau: /^REFERENTIEL_INCONNU$/,
  matricule_en_double: /^DOUBLON$/,
  matricule_manquant: /^VALEUR_MANQUANTE$/,
  montant_negatif: /^MONTANT_NEGATIF$/,
}

/** Anomalie (lue par l'API, lecture seule) qui correspond à un défaut du manifeste : donne la ligne et la colonne telles que l'écran les montre. */
function anomalieDuDefaut(liste, d) {
  const lignes = [d.ligne, d.ligne_doublon].filter((x) => x != null)
  return liste.find((a) => lignes.includes(a.ligne) && CODE_DEFAUT[d.type]?.test(a.code))
    ?? liste.find((a) => d.matricule && a.matricule === d.matricule && CODE_DEFAUT[d.type]?.test(a.code))
}

/** Applique, par l'interface, le geste de correction de chaque défaut du manifeste. */
async function corrigerDefaut(page, d, a) {
  const ligne = a?.ligne ?? d.ligne
  const colonne = a?.colonne ?? d.colonne
  const trace = { type: d.type, matricule: d.matricule, ligne, colonne, geste: '', ok: false, note: '' }
  try {
    const zone = await ouvrirPoint(page, ligne, colonne)
    if (!zone) throw new Error(`ligne ${ligne} introuvable dans les volets`)
    switch (d.type) {
      case 'montant_non_numerique':
      case 'matricule_manquant':
        trace.geste = await corrigerCellule(page, zone, ligne, colonne, String(d.valeur_correcte))
        break
      case 'site_inconnu':
      case 'service_mal_orthographie': {
        const o = await choisirDans(page, zone, re(`Remplacer par « ${d.valeur_correcte} »`))
        if (!o) throw new Error(`aucune proposition « Remplacer par « ${d.valeur_correcte} » »`)
        trace.geste = o
        break
      }
      case 'matricule_en_double': {
        const o = await choisirDans(page, zone, re(`Garder la ligne ${ligne}`))
        if (!o) throw new Error(`aucun choix « Garder la ligne ${ligne} »`)
        trace.geste = o
        break
      }
      case 'montant_negatif': {
        const o = await choisirDans(page, zone, /Corriger en/)
        if (!o) throw new Error('aucune proposition « Corriger en … »')
        trace.geste = o
        break
      }
      case 'service_nouveau': {
        const o = await choisirDans(page, zone, re(`Ajouter « ${d.valeur_saisie} »`))
        if (!o) throw new Error(`aucune proposition « Ajouter « ${d.valeur_saisie} » à la liste »`)
        trace.geste = o
        const dep = await choisirDans(page, zone, re(d.departement || 'Equipment'))
        trace.note = dep ? `rattaché : ${dep}` : 'pas de geste prévu pour rattacher le service au département « Equipment » (aucun choix de département proposé)'
        break
      }
      default:
        throw new Error(`type de défaut inconnu : ${d.type}`)
    }
    trace.ok = true
  } catch (e) {
    trace.note = e.message.split('\n')[0]
    trace.ok = false
  }
  return trace
}

/** Quand le geste attendu n'existe pas : l'action la plus proche, notée telle quelle. */
async function repli(page, d, trace) {
  const zone = await ouvrirPoint(page, trace.ligne, trace.colonne).catch(() => null)
  const essais = [/Supprimer la ligne/, /Ignorer la valeur/, /Laisser vide/, /Continuer sans matricule/, /Garder la ligne/]
  if (zone) {
    for (const e of essais) {
      const o = await choisirDans(page, zone, e).catch(() => null)
      if (o) return { ...trace, geste: `pas de geste prévu pour « ${d.type} » : repli « ${o} »`, ok: false, repli: o }
    }
  }
  return { ...trace, geste: `pas de geste prévu pour « ${d.type} » : aucun repli proposé`, repli: null }
}

/** Activité donnée à un poste sans activité : règle simple sur l'intitulé (choix noté dans le rapport). */
const activiteDuPoste = (poste) => (/commercial|vend|conseill|accueil|r[ée]ception|magasin|caiss|comptoir|client|showroom/i.test(poste) ? 'Front office' : 'Back Office')

/** Un poste sans activité : « Choisir l'activité du poste », puis Front office ou Back Office. */
async function corrigerPoste(page, a) {
  const trace = { type: 'poste_sans_activite', matricule: a.matricule, ligne: a.ligne, colonne: a.colonne, geste: '', ok: false, note: '' }
  try {
    const zone = await ouvrirPoint(page, a.ligne, a.colonne || 'Poste', 'activité')
    if (!zone) throw new Error(`ligne ${a.ligne} introuvable dans les volets`)
    const o = await choisirDans(page, zone, /Choisir l.activité du poste/)
    if (!o) throw new Error('aucune proposition « Choisir l’activité du poste »')
    const act = activiteDuPoste(a.valeur || '')
    const lab = zone.locator('label.decision').filter({ has: page.locator('span', { hasText: /^Activité du poste$/ }) }).locator('select').first()
    await lab.waitFor({ timeout: 5000 })
    await lab.selectOption({ value: act }, { timeout: 8000 })
    await page.waitForTimeout(300)
    trace.geste = `${o} : ${act}`
    trace.ok = true
  } catch (e) {
    trace.note = e.message.replace(/\x1b\[\d+m/g, '').split('\n').slice(0, 16).join(' / ')
    try {
      const z = await ouvrirPoint(page, a.ligne, a.colonne || 'Poste', 'activité')
      if (z) writeFileSync('C:/tmp/debug-poste.html', await z.evaluate((n) => n.outerHTML))
    } catch {}
  }
  return trace
}

const PRIORITE = [/Changement à partir de ce mois/, /confirmé|Confirmer/i, /Conserver/, /Continuer/, /Laisser vide/, /Garder/]

/** Choisit, pour chaque question encore sans réponse, la décision qui garde la valeur du fichier (ligne par ligne, volet par volet). */
async function confirmerPoints(page, journal) {
  const reg = regionErreurs(page)
  let faits = 0
  const volets = reg.locator('button.volet-bouton')
  const nb = await volets.count()
  for (let i = 0; i < nb; i++) {
    const v = volets.nth(i)
    if ((await v.getAttribute('aria-expanded')) !== 'true') {
      await v.click()
      await page.waitForTimeout(500)
    }
    const rangs = reg.locator('tr').filter({ has: page.getByRole('button', { name: /^Détail de la ligne \d+$/ }) })
    const n = await rangs.count()
    for (let j = 0; j < n && j < 80; j++) {
      const rang = rangs.nth(j)
      if (/Réglé ·/.test(await rang.innerText().catch(() => ''))) continue
      const b = rang.getByRole('button', { name: /^Détail de la ligne \d+$/ })
      if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click({ timeout: 5000 }).catch(() => {})
      const detail = rang.locator('xpath=following-sibling::tr[1]')
      await detail.locator('.actions-point').first().waitFor({ timeout: 8000 }).catch(() => {})
      const s = detail.locator('.actions-point select').first()
      if (!(await s.count())) continue
      if ((await s.inputValue().catch(() => 'x')) !== '') continue
      const options = (await s.locator('option:not([disabled])').allTextContents()).map(norm)
      const choix = PRIORITE.map((p) => options.find((o) => p.test(o))).find(Boolean) ?? options.find((o) => o && !/^Choisir|^Annuler/.test(o))
      if (!choix) continue
      await s.selectOption({ label: choix }).catch(() => {})
      journal.push(choix)
      faits += 1
      await page.waitForTimeout(400)
    }
  }
  return faits
}

/** Clique « Enregistrer » (pied de l'écran) quand il est actif, puis attend la fin de l'enregistrement. */
async function cliquerEnregistrer(page) {
  const b = page.getByRole('button', { name: 'Enregistrer', exact: true })
  if (!(await b.count())) return { ok: false, raison: 'bouton Enregistrer absent (aucune modification en attente)' }
  const t0 = Date.now()
  while (Date.now() - t0 < 30000 && !(await b.first().isEnabled().catch(() => false))) await page.waitForTimeout(500)
  if (!(await b.first().isEnabled().catch(() => false))) {
    const msg = norm(await page.locator('.corrections-pied').first().innerText().catch(() => ''))
    return { ok: false, raison: `bouton Enregistrer inactif : ${msg}` }
  }
  await b.first().click()
  await page.waitForTimeout(1000)
  const t1 = Date.now()
  // l'enregistrement est en cours tant qu'un bouton « Enregistrement… » est affiché
  while (Date.now() - t1 < 90000 && (await page.getByRole('button', { name: /^Enregistrement/ }).count())) await page.waitForTimeout(1000)
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
  return { ok: true }
}

/** Mène un lot jusqu'à l'enregistrement : points à confirmer, vérification, bouton « Enregistrer N lignes ». */
async function enregistrerLot(page, nom, journal) {
  let refus = 0
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(1500)
    const final = page.getByRole('button', { name: /^(Enregistrer \d+ lignes?|Rendre disponible|Terminer sans rien changer)$/ })
    if (await final.count()) {
      const libelle = norm(await final.first().textContent())
      await capture(page, `verification-${nom.replace(/\W+/g, '-')}`)
      await final.first().click()
      await page.waitForURL(/admin$/, { timeout: 90000 })
      const msg = page.getByText(/Enregistré :/).first()
      await msg.waitFor({ timeout: 90000 })
      return { ok: true, bouton: libelle, message: norm(await msg.innerText()) }
    }
    const h = norm(await page.locator('h2.bandeau-titre').first().innerText().catch(() => ''))
    const alerte = norm(await page.getByRole('alert').first().innerText().catch(() => ''))
    if (/POINTS À CONFIRMER/.test(h)) {
      const k = await confirmerPoints(page, journal)
      await capture(page, `points-${nom.replace(/\W+/g, '-')}`)
      const r = await cliquerEnregistrer(page)
      if (!r.ok) return { ok: false, raison: `${r.raison} (${k} choix faits) : ${alerte}` }
      continue
    }
    if (/FICHIER REFUSÉ/.test(h)) {
      refus++
      if (refus >= 3) return { ok: false, raison: `erreurs bloquantes restantes : ${alerte}` }
    }
  }
  return { ok: false, raison: 'enregistrement non atteint après 12 tours' }
}

// ------------------------------------------------------------------ programme

const nomPourFichier = (f) => f.replace(/\W+/g, '-')

async function corps() {
  const manifeste = preparer()
  const admin = await demarrer()
  const f26 = manifeste.fichiers['BrutFinal0926.csv']
  const f10 = manifeste.fichiers['BrutFinal1026.csv']

  // 2. relevé avant dépôt
  titre(2, 'Relevé API avant dépôt (administrateur connecté)')
  const avant = await releveComplet()
  rapport.avant_api = avant
  cocher('Août 2026 publié, septembre et octobre absents', avant.mois[8] !== null && avant.mois[9] === null && avant.mois[10] === null,
    `périodes 2026 : ${avant.periodes.join(', ')}`)
  console.log(`  août : effectif ${avant.mois[8]?.effectif}, masse salariale ${avant.mois[8]?.masse_salariale}`)

  // 3. dépôt
  const lots = await deposer()

  const navigateur = await chromium.launch({
    headless: !VISIBLE,
    ...(NAVIGATEURS.find(existsSync) ? { executablePath: process.env.E2E_CHROMIUM || NAVIGATEURS.find(existsSync) } : {}),
  })
  const page = await (await navigateur.newContext({ viewport: { width: 1600, height: 950 }, locale: 'fr-FR' })).newPage()
  page.setDefaultTimeout(20000)
  try {
    await connexionNavigateur(page, admin)

    // 4. parcours A : sans publier
    titre(4, 'Parcours A (administrateur) : chaque écran, sans rien publier')
    const ecransA = await parcourirEcrans(page, 'A')
    const chiffresA = await releverChiffres(page, 'A', avant.mois)
    const apresDepot = await releveComplet()
    rapport.parcours_a = { ecrans: ecransA, chiffres: chiffresA, api: apresDepot }
    cocher('Septembre et octobre non publiés (API)', apresDepot.mois[9] === null && apresDepot.mois[10] === null)
    cocher('Septembre et octobre non proposés dans le calendrier', !chiffresA[9].dispo && !chiffresA[10].dispo)
    if (apresDepot.mois[9] !== null || apresDepot.mois[10] !== null) ecart('Un mois déposé est visible avant publication')
    const memeAout = JSON.stringify(apresDepot.mois[8]) === JSON.stringify(avant.mois[8]) && apresDepot.annuel[8] === avant.annuel[8]
    cocher('Chiffres d’août identiques à l’étape 2 (API)', memeAout)
    if (!memeAout) ecart('Août a changé après le dépôt, avant toute publication')
    for (const x of chiffresA[8].ecrans['Répartition des charges']?.chiffres ?? []) {
      if (!x.trouve) constater('Répartition des charges (août)', 'Chiffre non retrouvé à l’écran', `${x.figure} attendu ${x.attendu} (formes : ${x.formes})`)
    }

    const postesSans = (a) => (a?.liste ?? []).filter((x) => x.code === 'POSTE_SANS_ACTIVITE')
    // Écran Saisie : lots et libellé de chaque problème
    await ouvrirSaisie(page)
    await capture(page, 'saisie-liste')
    const liste = await listeDossier(page)
    const lotsSaisie = {}
    for (const f of FICHIERS) {
      await ouvrirSaisie(page)
      await voirLot(page, f).catch(() => {})
      lotsSaisie[f] = await problemesAffiches(page)
      await capture(page, `saisie-${nomPourFichier(f)}`)
    }
    rapport.saisie_avant = { liste, lots: lotsSaisie }

    // Problèmes détectés (API) et rapprochement avec les défauts injectés
    const lotsApi = (await api('imports')).filter((l) => FICHIERS.includes(l.fichier_nom) && l.statut !== 'annule')
    const anomalies = {}
    for (const l of lotsApi) anomalies[l.fichier_nom] = { lot: l, liste: await api(`imports/${l.id}/anomalies?limit=1000`) }
    rapport.anomalies = anomalies
    const a26 = anomalies['BrutFinal0926.csv']
    const a10 = anomalies['BrutFinal1026.csv']
    const rapprochement = f10.defauts.map((d) => {
      const trouvees = (a10?.liste ?? []).filter((a) => a.ligne === d.ligne || a.ligne === d.ligne_doublon || (d.matricule && a.matricule === d.matricule))
      return { defaut: d, detecte: trouvees.length > 0, anomalies: trouvees.map((a) => `ligne ${a.ligne} ${a.colonne ?? ''} ${a.code} (${a.gravite}) : ${a.message}`) }
    })
    rapport.rapprochement = rapprochement
    for (const r of rapprochement) cocher(`Défaut injecté détecté : ${r.defaut.type} (${r.defaut.matricule || 'sans matricule'}, ligne ${r.defaut.ligne})`, r.detecte,
      r.detecte ? r.anomalies[0] : 'aucune anomalie sur cette ligne')
    if (a26 && a26.lot.nb_bloquants > 0) {
      const sp = postesSans(a26).length
      constater('Saisie', 'Septembre « propre » mais bloqué', `${a26.lot.nb_bloquants} erreur(s) bloquante(s) dont ${sp} poste(s) sans activité (aucun défaut injecté en septembre) ; ${a26.lot.nb_avert} avertissement(s)`)
    }

    // 5. corrections et publication
    titre(5, 'Corrections et publication par l’interface')
    const restantsBloquants = async (a) => {
      const l = a?.lot?.id != null ? await api(`imports/${a.lot.id}/anomalies?limit=1000`) : []
      return (l ?? []).filter((x) => x.gravite === 'bloquant').map((x) => `ligne ${x.ligne} ${x.colonne ?? ''} ${x.code}`)
    }

    // Septembre : aucun défaut injecté, mais les postes sans activité sont bloquants.
    await ouvrirSaisie(page)
    await voirLot(page, 'BrutFinal0926.csv')
    await regionErreurs(page).waitFor()
    await regionErreurs(page).locator('button.volet-bouton').first().waitFor({ timeout: 60000 })
    await page.waitForTimeout(1500)
    const traces26 = []
    for (const a of postesSans(a26)) {
      const t = await corrigerPoste(page, a)
      traces26.push(t)
      gestes.push(t)
      if (!t.ok) constater('Saisie', 'Pas de geste prévu', `poste sans activité (« ${a.valeur} », ligne ${a.ligne}) : ${t.note}`)
      console.log(`  ${t.ok ? 'geste' : 'KO'} septembre poste « ${a.valeur} » : ${t.geste || t.note}`)
    }
    await capture(page, 'septembre-corrections')
    const enreg26 = await cliquerEnregistrer(page)
    if (!enreg26.ok) constater('Saisie', 'Enregistrement des corrections', `septembre : ${enreg26.raison}`)
    const journal26 = []
    const pub26 = await enregistrerLot(page, 'BrutFinal0926.csv', journal26)
    if (!pub26.ok) pub26.restants = await restantsBloquants(a26)
    rapport.publication_septembre = { ...pub26, choix: journal26, gestes: traces26 }
    cocher('Septembre publié par l’interface', pub26.ok, pub26.ok ? pub26.message : `${pub26.raison}${pub26.restants?.length ? ` | restent : ${pub26.restants.slice(0, 6).join(' ; ')}` : ''}`)
    await capture(page, 'septembre-publie')

    // Octobre : les sept défauts injectés, puis les postes sans activité.
    await ouvrirSaisie(page)
    await voirLot(page, 'BrutFinal1026.csv')
    await regionErreurs(page).waitFor()
    await regionErreurs(page).locator('button.volet-bouton').first().waitFor({ timeout: 60000 })
    await page.waitForTimeout(1500)
    const traces = []
    for (const d of f10.defauts) {
      const a = anomalieDuDefaut(a10?.liste ?? [], d)
      let t = await corrigerDefaut(page, d, a)
      if (!t.ok) {
        constater('Saisie', 'Pas de geste prévu', `${d.type} (${d.matricule || 'sans matricule'}, ligne ${t.ligne}) : ${t.note}`)
        t = await repli(page, d, t)
      } else if (t.note) {
        constater('Saisie', 'Pas de geste prévu', `${d.type} (${d.matricule}, ligne ${t.ligne}) : ${t.note}`)
      }
      traces.push(t)
      gestes.push(t)
      console.log(`  ${t.ok ? 'geste' : 'repli'} ${d.type} : ${t.geste}${t.note ? ` [${t.note}]` : ''}`)
    }
    // Les postes déjà réglés avec septembre restent signalés dans le lot d'octobre (analysé avant) : l'écran
    // propose de les régler de nouveau, ce que le serveur refuse (« déjà dans la liste »). On ne les touche pas.
    const postes26 = new Set(postesSans(a26).map((x) => x.valeur))
    const dejaReglesEnSeptembre = postesSans(a10).filter((x) => postes26.has(x.valeur))
    if (dejaReglesEnSeptembre.length) {
      constater('Saisie', 'Lot analysé avant la publication d’un autre mois', `${dejaReglesEnSeptembre.length} poste(s) réglé(s) avec septembre restent signalés « sans activité » dans le lot d’octobre (analysé au dépôt) : ${dejaReglesEnSeptembre.map((x) => x.valeur).join(', ')}. Pas de geste prévu pour relancer l’analyse d’un lot déjà en vérification ; ces points ne sont pas touchés.`)
    }
    for (const a of postesSans(a10).filter((x) => !postes26.has(x.valeur))) {
      const t = await corrigerPoste(page, a)
      traces.push(t)
      gestes.push(t)
      if (!t.ok) constater('Saisie', 'Pas de geste prévu', `poste sans activité (« ${a.valeur} », ligne ${a.ligne}) : ${t.note}`)
      console.log(`  ${t.ok ? 'geste' : 'KO'} octobre poste « ${a.valeur} » : ${t.geste || t.note}`)
    }
    await capture(page, 'octobre-corrections')
    const enreg10 = await cliquerEnregistrer(page)
    if (!enreg10.ok) constater('Saisie', 'Enregistrement des corrections', `octobre : ${enreg10.raison}`)
    const journal10 = []
    const pub10 = await enregistrerLot(page, 'BrutFinal1026.csv', journal10)
    if (!pub10.ok) pub10.restants = await restantsBloquants(a10)
    rapport.publication_octobre = { ...pub10, choix: journal10, gestes: traces }
    cocher('Octobre publié par l’interface', pub10.ok, pub10.ok ? pub10.message : `${pub10.raison}${pub10.restants?.length ? ` | restent : ${pub10.restants.slice(0, 6).join(' ; ')}` : ''}`)
    await capture(page, 'octobre-publie')

    // 6. parcours C
    titre(6, 'Parcours C (administrateur) : mêmes écrans après publication')
    const apres = await releveComplet()
    rapport.apres_api = apres
    const ecransC = await parcourirEcrans(page, 'C')
    const chiffresC = await releverChiffres(page, 'C', apres.mois)
    rapport.parcours_c = { ecrans: ecransC, chiffres: chiffresC }

    // Attendus selon les actions réellement faites
    const lignesRetirees = traces.filter((t) => /Supprimer la ligne|Garder la ligne/.test(t.geste) && !/supprimer/i.test('')).length
    const doublonGarde = traces.some((t) => t.type === 'matricule_en_double' && /Garder la ligne/.test(t.geste))
    const effOct = f10.effectif_attendu
    const effectifAttenduOct = traces.some((t) => /Supprimer la ligne/.test(t.geste) && t.type !== 'matricule_en_double')
      ? effOct - traces.filter((t) => /Supprimer la ligne/.test(t.geste) && t.type !== 'matricule_en_double').length
      : effOct
    rapport.attendus = { septembre: f26.effectif_attendu, octobre: effectifAttenduOct, doublon_garde: doublonGarde, lignes_retirees: lignesRetirees }
    const verif = (cond, point, detail) => { cocher(point, cond, detail); if (!cond) ecart(`${point} : ${detail}`) }
    // Un mois non publié n'est pas un écart chiffré : c'est un échec de publication (déjà compté en KO ci-dessus).
    const effectifMois = (m, attendu, nom) => (apres.mois[m] == null
      ? cocher(`${nom} : effectif API = attendu`, false, 'mois non publié : aucun chiffre à comparer')
      : verif(apres.mois[m].effectif === attendu, `${nom} : effectif API = attendu`, `API ${apres.mois[m].effectif}, attendu ${attendu}`))
    effectifMois(9, f26.effectif_attendu, 'Septembre')
    effectifMois(10, effectifAttenduOct, 'Octobre')
    verif(JSON.stringify(apres.mois[8]) === JSON.stringify(avant.mois[8]) && apres.annuel[8] === avant.annuel[8], 'Août inchangé après publication', `empreinte ${avant.mois[8]?.empreinte} -> ${apres.mois[8]?.empreinte}`)
    for (const { n, nom } of MOIS_RELEVES) {
      for (const [ecran, e] of Object.entries(chiffresC[n]?.ecrans ?? {})) {
        for (const x of e.chiffres.filter((c) => c.figure === 'Effectif fin de mois')) {
          verif(x.trouve, `${nom} : effectif affiché (${ecran}) = API`, `attendu ${x.attendu}`)
        }
        for (const x of e.chiffres.filter((c) => c.figure !== 'Effectif fin de mois' && !c.trouve)) {
          constater(`${ecran} (${nom})`, 'Chiffre non retrouvé à l’écran', `${x.figure} attendu ${x.attendu} (formes : ${x.formes})`)
        }
      }
      cocher(`${nom} proposé et affiché dans le calendrier après publication`, chiffresC[n].dispo)
    }
    // Sommes de rubriques du manifeste (octobre) contre les chiffres de l'API quand la rubrique est dans la synthèse
    const sommes = f10.sommes_rubriques ?? {}
    const confrontations = [
      ['Commission', apres.mois[10]?.commissions],
      ['Charges Patronales', null],
    ]
    for (const [rub, val] of confrontations) {
      if (val == null || sommes[rub] == null) continue
      const attendu = Number(sommes[rub])
      const lu = Number(val)
      verif(attendu === lu, `Octobre : « ${rub} » API = somme du fichier`, `API ${val}, fichier ${sommes[rub]}`)
    }
    const detail10 = await api('rapports/mensuel?annee=2026&mois=10')
    rapport.synthese_octobre = detail10?.synthese ?? null
    rapport.confrontation_rubriques = sommes

    return true
  } finally {
    await navigateur.close().catch(() => {})
  }
}

// ------------------------------------------------------------------ 7. rapport

function ecrireRapport(erreurFatale) {
  titre(7, 'Rapport')
  const L = []
  const a = rapport.avant_api
  const b = rapport.apres_api
  L.push('# Recette du parcours complet', '')
  L.push(`Date : ${new Date().toLocaleString('fr-FR')} | SMTP : ${rapport.smtp?.actif ? 'actif' : 'vide (aucun envoi)'} | destinataire autorisé : ${ADMIN_MAIL}`, '')
  if (erreurFatale) L.push(`**Arrêt anticipé** : ${erreurFatale}`, '')
  L.push(`Verdict : ${ecarts.length || erreurFatale ? `${ecarts.length} écart(s) chiffré(s)${erreurFatale ? ' + arrêt anticipé' : ''}` : 'aucun écart chiffré'}`, '')
  if (ecarts.length) L.push(...ecarts.map((e) => `- ECART : ${e}`), '')

  L.push('## 1. Chiffres avant / après (API, administrateur)', '')
  if (a && b) {
    L.push('| Mois | Indicateur | Avant dépôt | Après publication |', '|---|---|---|---|')
    for (const { n, nom } of MOIS_RELEVES) {
      const x = a.mois[n]
      const y = b.mois[n]
      const champs = [['Effectif fin', 'effectif'], ['Recrutements', 'recrutements'], ['Départs', 'departs'], ['Masse salariale', 'masse_salariale'],
        ['Rémunération globale', 'remuneration_globale'], ['Salaire', 'salaire'], ['Commissions', 'commissions'], ['Primes', 'primes_total'], ['Contrôles bloquants', 'bloquants']]
      for (const [lib, k] of champs) L.push(`| ${nom} 2026 | ${lib} | ${x ? x[k] : 'non publié'} | ${y ? y[k] : 'non publié'} |`)
    }
    L.push('', `Rapport annuel 2026 (empreinte) : ${[8, 9, 10].map((n) => `${n}/2026 ${a.annuel[n] ?? '—'} -> ${b.annuel[n] ?? '—'}`).join(' ; ')}`, '')
  } else L.push('Relevé incomplet.', '')

  const m = rapport.manifeste?.fichiers
  if (m) {
    L.push('## 2. Attendus du manifeste', '')
    for (const [f, v] of Object.entries(m)) L.push(`- ${f} : ${v.nb_lignes} lignes, effectif attendu ${v.effectif_attendu}, mouvements ${JSON.stringify(v.mouvements)}`)
    L.push(`- Attendu retenu : septembre ${rapport.attendus?.septembre ?? '?'}, octobre ${rapport.attendus?.octobre ?? '?'} (selon les actions faites)`, '')
  }

  L.push('## 3. Dépôt et notifications', '')
  if (rapport.depot) {
    L.push(`- Délai jusqu’aux deux lots : ${rapport.depot.delai_s} s`)
    for (const n of rapport.depot.notifications) L.push(`- Cloche : « ${n.titre} » : ${n.texte}`)
    L.push(`- E-mail : ${rapport.email}`)
    if (rapport.depot.mails.length) L.push(...rapport.depot.mails.map((l) => `  - ${l}`))
    L.push('')
  }

  L.push('## 4. Problèmes détectés et défauts injectés', '')
  if (rapport.rapprochement) {
    L.push('| Défaut injecté | Matricule | Ligne | Détecté | Ce que l’application dit |', '|---|---|---|---|---|')
    for (const r of rapport.rapprochement) {
      L.push(`| ${r.defaut.type} | ${r.defaut.matricule || '(vide)'} | ${r.defaut.ligne} | ${r.detecte ? 'oui' : 'NON'} | ${r.anomalies.join(' ; ').replace(/\|/g, '/') || '-'} |`)
    }
    L.push('')
    const toutes = rapport.anomalies ?? {}
    for (const [f, v] of Object.entries(toutes)) {
      const nb = v.liste.length
      const att = rapport.rapprochement.flatMap((r) => r.anomalies)
      const autres = v.liste.filter((x) => !att.some((t) => t.startsWith(`ligne ${x.ligne} `)))
      L.push(`- ${f} : ${nb} anomalie(s) au total, ${v.lot.nb_bloquants} bloquante(s), ${v.lot.nb_avert} avertissement(s) ; hors défauts injectés : ${autres.length}`)
      for (const x of autres.slice(0, 15)) L.push(`  - ligne ${x.ligne} ${x.colonne ?? ''} ${x.code} (${x.gravite}) : ${x.message}`)
    }
    L.push('')
  }
  if (rapport.saisie_avant) {
    L.push('## 5. Écran Saisie avant corrections (libellés affichés)', '', '```')
    L.push(...rapport.saisie_avant.liste)
    for (const [f, v] of Object.entries(rapport.saisie_avant.lots)) {
      L.push('', `${f} : ${v.titre}`, `  alerte : ${v.alerte}`, `  volets : ${v.volets.join(' | ')}`, ...v.lignes.map((x) => `  - ${x}`))
    }
    L.push('```', '')
  }

  L.push('## 6. Gestes de correction', '')
  L.push(`- Septembre : ${rapport.publication_septembre?.ok ? `publié (${rapport.publication_septembre.bouton})` : `NON publié : ${rapport.publication_septembre?.raison ?? 'non atteint'}`}; choix faits : ${(rapport.publication_septembre?.choix ?? []).join(' ; ') || 'aucun'}`)
  L.push(`- Octobre : ${rapport.publication_octobre?.ok ? `publié (${rapport.publication_octobre.bouton})` : `NON publié : ${rapport.publication_octobre?.raison ?? 'non atteint'}`}; choix faits : ${(rapport.publication_octobre?.choix ?? []).join(' ; ') || 'aucun'}`, '')
  if (gestes.length) {
    L.push('| Défaut | Matricule | Ligne | Geste réalisé | Note |', '|---|---|---|---|---|')
    for (const g of gestes) L.push(`| ${g.type} | ${g.matricule || '(vide)'} | ${g.ligne} | ${g.geste.replace(/\|/g, '/')} | ${g.ok ? 'geste prévu' : 'PAS DE GESTE PRÉVU : ' + g.note.replace(/\|/g, '/')} |`)
    L.push('')
  }

  L.push('## 7. Chiffres affichés à l’écran (relevé du texte des écrans)', '')
  for (const [phase, donnees] of [['Parcours A (avant publication)', rapport.parcours_a?.chiffres], ['Parcours C (après publication)', rapport.parcours_c?.chiffres]]) {
    if (!donnees) continue
    L.push(`### ${phase}`, '')
    for (const { n, nom } of MOIS_RELEVES) {
      const e = donnees[n]
      if (!e) continue
      if (!e.dispo) { L.push(`- ${nom} 2026 : non proposé dans le calendrier`); continue }
      for (const [ecran, v] of Object.entries(e.ecrans)) {
        L.push(`- ${nom} 2026, ${ecran} : ${v.chiffres.map((c) => `${c.figure} ${c.trouve ? 'retrouvé' : 'ABSENT'} (${c.attendu})`).join(' ; ') || 'pas de relevé API'}${v.alerte ? ` ; alerte : ${v.alerte}` : ''}`)
      }
    }
    L.push('')
  }

  L.push('## 8. Checklist', '', '| Étape | Point | Résultat | Note |', '|---|---|---|---|')
  for (const c of checklist) L.push(`| ${c.etape} | ${c.point.replace(/\|/g, '/')} | ${c.ok === null ? 'n/a' : c.ok ? 'OK' : 'KO'} | ${String(c.note).replace(/\|/g, '/').slice(0, 220)} |`)
  L.push('')

  L.push('## 9. Constats', '')
  if (constats.length) L.push('| Écran | Type | Détail |', '|---|---|---|', ...constats.map((c) => `| ${c.ecran} | ${c.type} | ${c.detail.replace(/\|/g, '/')} |`))
  else L.push('Aucun constat.')
  L.push('', '## 10. Temps d’affichage', '', '| Écran | Durée |', '|---|---|')
  for (const t of temps) L.push(`| ${t.ecran} | ${(t.ms / 1000).toFixed(1)} s${t.ms > SEUIL_LENT_MS ? ' (lent)' : ''} |`)
  L.push('', 'Captures : dossier `captures/`. Journal API : `api.log`.')

  writeFileSync(`${SORTIE}/rapport.md`, L.join('\n'), 'utf-8')
  writeFileSync(`${SORTIE}/rapport.json`, JSON.stringify({ ecarts, constats, checklist, temps, gestes, ...rapport }, null, 2), 'utf-8')
  console.log(`  rapport : ${SORTIE}/rapport.md`)
}

let fatale = null
process.on('SIGINT', () => { arreter(); process.exit(130) })
try {
  await corps()
} catch (e) {
  fatale = e instanceof Error ? e.message.split('\n')[0] : String(e)
  console.log(`\n  ARRET : ${e instanceof Error ? e.stack : e}`)
} finally {
  arreter()
  await ctxApi?.dispose().catch(() => {})
}
try { ecrireRapport(fatale) } catch (e) { console.log(`  rapport impossible : ${e.message}`) }
const bilan = checklist.filter((c) => c.ok === false).length
console.log(`\nBilan : ${checklist.filter((c) => c.ok).length} OK, ${bilan} KO, ${ecarts.length} écart(s), ${constats.length} constat(s).`)
process.exit(ecarts.length || fatale ? 1 : 0)
