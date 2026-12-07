// Copie la feuille Données réelle (localhost:5188/admin) vers la maquette : style et page, sans les onglets d'administration.
const { chromium } = require('C:/tmp/rh-indicateurs/frontend/node_modules/playwright');
const fs = require('fs');
if (!process.env.RH_EMAIL || !process.env.RH_MDP) { console.error('Définir RH_EMAIL et RH_MDP (compte administrateur de l’appli locale).'); process.exit(1); }
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto('http://localhost:5188/connexion'); await p.fill('input[type=email]', process.env.RH_EMAIL); await p.fill('input[type=password]', process.env.RH_MDP); await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
  await p.goto('http://localhost:5188/admin'); await p.waitForSelector('section.page-ecran:not([aria-busy="true"]) table tbody tr td:not(:empty)'); await p.waitForFunction(() => !document.querySelector('[aria-busy="true"]') && [...document.querySelectorAll('section.page-ecran tbody td')].filter((t) => t.textContent.trim()).length > 20); await p.waitForTimeout(500);
  const R = {};
  R.css = await p.evaluate(() => [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n'));
  R.css = R.css.replace(/url\((["']?)\/node_modules\//g, 'url($1../../../frontend/node_modules/').replace(/url\((["']?)\/src\//g, 'url($1../../../frontend/src/');
  R.page = await p.evaluate(() => { const s = document.querySelector('section.page-ecran').cloneNode(true); s.querySelector('nav.admin-onglets')?.remove(); return s.outerHTML; });
  R.appClasses = await p.evaluate(() => document.querySelector('#root > div')?.className || 'app layout-ecran');
  R.titre = await p.evaluate(() => document.querySelector('section.page-ecran h1, section.page-ecran h2')?.outerHTML);
  fs.writeFileSync('C:/tmp/rh-indicateurs/docs/maquettes/administration/donnees-reel.js', '/* Copie de la feuille Données actuelle (capture-donnees.cjs, 04/12/2026) : ne pas retoucher à la main. */\nwindow.DON_REEL = ' + JSON.stringify(R) + ';\n');
  console.log('css', R.css.length, 'page', R.page.length, 'classes', R.appClasses, 'titre', R.titre);
  await b.close();
})();
