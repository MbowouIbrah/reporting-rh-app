/* Pages Utilisateurs et Données de la maquette = copies à l'identique de l'écran actuel (utilisateurs-reel.js, donnees-reel.js),
   affichées sous le fil d'Ariane. Seul changement (tranche de navigation) : le titre devient le h1 de la page, au nom du moyeu
   (« ADMINISTRATION DES UTILISATEURS » → « UTILISATEURS »), puisque les onglets qu'il complétait disparaissent. */
const scriptHauteur = `function hauteur() { requestAnimationFrame(() => parent.postMessage({ usrHauteur: Math.ceil(document.querySelector("section.page-ecran").getBoundingClientRect().height + 24) }, '*')); }
    new ResizeObserver(hauteur).observe(document.body); document.addEventListener('toggle', hauteur, true); hauteur();`;
function pageReelle(R, titreCadre, h1, script = scriptHauteur) {
  const page = R.page.replace(/<h2 class="bandeau-titre">[^<]*<\/h2>/, `<h1 class="bandeau-titre">${h1}</h1>`);
  const doc = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>${R.css}</style>
    <style>html, body, .app, main.page { background: transparent !important; min-height: 0 !important; } .app::before, .app::after, body::before, body::after { display: none !important; }
    body { margin: 0; } section.page-ecran { margin-inline: 0 !important; max-width: none !important; padding-right: 0 !important; } main.page { margin: 0 !important; padding: 0 0 24px !important; max-width: none !important; width: auto !important; }</style></head>
    <body><div id="root"><div class="${R.appClasses}"><main class="page">${page}</main></div></div><script>(() => {
    // Liens vers d'autres pages de l'application (hors maquette) : rien ne s'ouvre dans le cadre.
    document.addEventListener('click', (e) => { if (e.target.closest('a[href^="/"]')) e.preventDefault(); }, true);
    ${script} })();<\/script></body></html>`;
  $('#app').innerHTML = fil() + `<iframe id="usrReel" title="${titreCadre}" style="display:block;width:100%;border:0;height:900px;background:transparent" allowtransparency="true"></iframe>`;
  $('#usrReel').srcdoc = doc;
}
function pageUtilisateursReel() {
  const R = window.USR_REEL;
  const script = `
    const R = ${JSON.stringify(R).replace(/<\//g, '<\\/')};
    const plier = (t) => t.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase();
    const duo = () => document.querySelector('.comptes-duo');
    let choix = null, modifie = false;
    const html = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
    const message = (ok, texte) => { document.querySelector('.msg-maquette')?.remove(); if (!texte) return;
      const m = html('<p class="msg-maquette ' + (ok ? 'bandeau' : 'bandeau ko') + '" role="' + (ok ? 'status' : 'alert') + '"></p>'); m.textContent = texte; duo().before(m); };
    const droite = (h) => { duo().children[1].replaceWith(html(h)); modifie = false; hauteur(); };
    const marquer = () => document.querySelectorAll('.ligne-compte').forEach((b, i) => i === choix ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
    const choisir = (c) => { if (modifie && c !== choix) { message(false, 'Enregistrez ou annulez les modifications en cours avant de changer de compte.'); return; }
      message(); choix = c; marquer(); droite(c === null ? R.invite : c === 'nouveau' ? R.nouveau : R.fiches[c]); };
    document.addEventListener('click', (e) => {
      const l = e.target.closest('.ligne-compte'); if (l) { choisir([...document.querySelectorAll('.ligne-compte')].indexOf(l)); return; }
      const b = e.target.closest('button'); if (!b) return; const t = b.textContent.trim();
      if (t === 'Nouveau compte') { choisir('nouveau'); return; }
      if (t === 'Effacer la recherche') { const q = document.querySelector('.filtres input[type=search]'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return; }
      if (t === 'Supprimer ce compte') { droite(R.suppr[choix]); return; }
      if (b.closest('.suppression-actions')) { if (t === 'Annuler') { droite(R.fiches[choix]); return; }
        const nom = document.querySelector('.suppression-nom').textContent; document.querySelectorAll('.comptes-liste tbody tr')[choix].remove(); compter();
        choix = null; droite(R.invite); message(true, 'Compte de ' + nom + ' supprimé.'); return; }
      if (b.closest('.fiche-barre') && t === 'Annuler') { const c = choix; modifie = false; if (c === 'nouveau') { choix = null; droite(R.invite); } else droite(R.fiches[c]); return; }
    });
    document.addEventListener('submit', (e) => { e.preventDefault(); const nom = e.target.querySelector('input')?.value || '';
      if (choix === 'nouveau') { choix = null; droite(R.invite); message(true, 'Compte de ' + nom + ' créé.'); } else { droite(R.fiches[choix]); message(true, 'Modifications enregistrées.'); } });
    document.addEventListener('input', (e) => {
      if (e.target.matches('.filtres input[type=search]')) { const m = plier(e.target.value.trim()); let n = 0;
        document.querySelectorAll('.comptes-liste tbody tr').forEach((tr) => { const v = !m || plier(tr.textContent).includes(m); tr.hidden = !v; if (v) n++; });
        compter(n); const eff = [...document.querySelectorAll('.filtres button')].find((x) => x.textContent.trim() === 'Effacer la recherche'); if (eff) eff.disabled = !e.target.value; return; }
      const f = e.target.closest('.fiche-compte form'); if (!f || modifie || choix === 'nouveau') return;
      modifie = true; f.querySelector('.fiche-barre-discrete')?.remove(); f.append(html(R.barre)); hauteur();
    });
    document.addEventListener('change', (e) => { if (e.target.closest('.fiche-compte form')) e.target.dispatchEvent(new Event('input', { bubbles: true })); });
    function compter(n) { if (n === undefined) n = [...document.querySelectorAll('.comptes-liste tbody tr')].filter((tr) => !tr.hidden).length;
      const v = document.querySelector('.bandeau .val'); if (v) v.textContent = n + ' utilisateur' + (n > 1 ? 's' : ''); }
    ${scriptHauteur}`;
  pageReelle(R, 'Utilisateurs (écran actuel)', 'UTILISATEURS', script);
}
window.addEventListener('message', (e) => { const f = document.getElementById('usrReel'); if (f && e.data?.usrHauteur) f.style.height = e.data.usrHauteur + 'px'; });
