// Copie l'écran Utilisateurs réel (localhost:5188) vers la maquette : style, page, fiche de chaque compte.
const { chromium } = require('C:/tmp/rh-indicateurs/frontend/node_modules/playwright');
const fs = require('fs');
if (!process.env.RH_EMAIL || !process.env.RH_MDP) { console.error('Définir RH_EMAIL et RH_MDP (compte administrateur de l’appli locale).'); process.exit(1); }
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto('http://localhost:5188/connexion'); await p.fill('input[type=email]', process.env.RH_EMAIL); await p.fill('input[type=password]', process.env.RH_MDP); await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
  await p.goto('http://localhost:5188/admin/utilisateurs'); await p.waitForSelector('.ligne-compte'); await p.waitForTimeout(500);
  const droite = () => p.evaluate(() => document.querySelector('.comptes-duo').children[1].outerHTML);
  const R = {};
  R.css = await p.evaluate(() => [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n'));
  R.css = R.css.replace(/url\((["']?)\/node_modules\//g, 'url($1../../../frontend/node_modules/').replace(/url\((["']?)\/src\//g, 'url($1../../../frontend/src/');
  R.page = await p.evaluate(() => { const s = document.querySelector('section.page-ecran').cloneNode(true); s.querySelector('nav.admin-onglets')?.remove(); return s.outerHTML; });
  R.invite = await droite();
  const n = await p.locator('.ligne-compte').count(); R.fiches = []; R.suppr = [];
  for (let i = 0; i < n; i++) {
    await p.locator('.ligne-compte').nth(i).click(); await p.waitForTimeout(350);
    R.fiches.push(await droite());
    const sup = p.getByRole('button', { name: 'Supprimer ce compte' });
    if (await sup.count()) { await sup.click(); await p.waitForTimeout(200); R.suppr.push(await droite()); await p.locator('.suppression-actions button', { hasText: 'Annuler' }).click(); await p.waitForTimeout(200); }
    else R.suppr.push(null);
  }
  // barre Enregistrer / Annuler (affichée dès qu'une fiche est modifiée)
  await p.locator('.ligne-compte').nth(3).click(); await p.waitForTimeout(300);
  await p.locator('.fiche-compte input[type=password]').fill('x'); await p.waitForTimeout(150);
  R.barre = await p.evaluate(() => document.querySelector('.fiche-barre:not(.fiche-barre-discrete)').outerHTML);
  await p.getByRole('button', { name: 'Annuler' }).click();
  await p.getByRole('button', { name: 'Nouveau compte' }).click(); await p.waitForTimeout(300);
  R.nouveau = await droite();
  R.appClasses = 'app layout-ecran';
  fs.writeFileSync('C:/tmp/rh-indicateurs/docs/maquettes/administration/utilisateurs-reel.js', '/* Copie de l’écran Utilisateurs actuel (capture-usr.cjs, 04/12/2026) : ne pas retoucher à la main. */\nwindow.USR_REEL = ' + JSON.stringify(R) + ';\n');
  console.log('comptes', n, 'css', R.css.length, 'page', R.page.length, 'fiches', R.fiches.map((f) => f.length).join(','));
  await b.close();
})();
