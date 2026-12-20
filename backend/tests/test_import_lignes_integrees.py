"""Données après les lignes vides (LIGNES_IGNOREES) : « Les intégrer » ou « les ignorer » (étude anomalies §6)."""
from app.imports.journal import morceaux, rejouer
from app.imports.lecture import MAX_LIGNES_VIDES, lire
from tests.test_import_api import ADMIN, API, up
from tests.test_import_propositions import points
from tests.test_import_regles import ENTETES, ligne, xlsx

VIDES = [[None] * len(ENTETES)] * MAX_LIGNES_VIDES
FICHIER = [ligne(), *VIDES, ligne(MATRICULE="EMP002", Noms="C D"), *VIDES[:3], ligne(MATRICULE="EMP003", Noms="E F")]
APRES = 3 + MAX_LIGNES_VIDES  # 1re ligne remplie après le trou (en-tête en 1, données en 2)


def test_lecture_garde_toutes_les_lignes_apres_le_trou():
    f = lire(xlsx(FICHIER))
    assert [n for n, _ in f.lignes] == [2]
    assert f.ligne_ignoree == APRES
    assert [n for n, _ in f.suite] == [APRES, APRES + 4]


def test_rejeu_integre_puis_annulation_rend_le_point():
    v0 = {"entete_ligne": 1, "entetes": ["A"], "lignes": [[2, ["x"]]], "ligne_ignoree": 60,
          "suite": [[60, ["y"]], [64, ["z"]]]}
    f = rejouer(v0, [(1, "lignes_integrees", {"lignes": [60, 64]}, None)])
    assert f["lignes"] == [[2, ["x"]], [60, ["y"]], [64, ["z"]]]
    assert f["ligne_ignoree"] is None and "suite" not in f
    f = rejouer(v0, [(1, "lignes_integrees", {"lignes": [60, 64]}, None), (2, "annulation", {}, 1)])
    assert f["lignes"] == [[2, ["x"]]] and f["ligne_ignoree"] == 60 and f["suite"] == v0["suite"]
    # Lot lu avant cette version (sans `suite`) : le point reste.
    ancien = {k: v for k, v in v0.items() if k != "suite"}
    assert rejouer(ancien, [])["ligne_ignoree"] == 60


def test_detail_du_journal():
    assert morceaux("lignes_integrees", {"lignes": [53, 57]}) == [("2 lignes (lignes 53 à 57)", None)]
    assert morceaux("lignes_integrees", {"lignes": [53]}) == [("1 ligne (ligne 53)", None)]


def test_api_proposition_puis_integrer(make_client):
    c = make_client(ADMIN)
    lot = up(c, FICHIER).json()
    assert lot["statut"] == "rejete"
    (p,) = points(c, lot, "LIGNES_IGNOREES")
    assert p["proposition"]["integrer"] == [APRES, APRES + 4]
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"integrer": True, "simuler": True})
    assert "LIGNES_IGNOREES" not in {a["code"] for a in r.json()["anomalies"]}
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"integrer": True})
    assert r.status_code == 200, r.text
    assert r.json()["statut"] == "pret" and not points(c, lot, "LIGNES_IGNOREES")
    mods = c.get(f"{API}/imports/{lot['id']}/modifications").json()
    assert any(m["action"] == "Lignes intégrées" for m in mods)
    # Plus rien à intégrer : refusé.
    assert c.post(f"{API}/imports/{lot['id']}/decisions", json={"integrer": True}).status_code == 409
    # Annulée : les lignes repartent, le point revient.
    (m,) = [m for m in mods if m["action"] == "Lignes intégrées"]
    assert c.post(f"{API}/imports/{lot['id']}/modifications/{m['ordre']}/annuler").status_code == 200
    assert points(c, lot, "LIGNES_IGNOREES")


def test_api_les_ignorer_pour_ce_fichier(make_client):
    c = make_client(ADMIN)
    lot = up(c, FICHIER).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions", json={"ignores": [f"{APRES}|"]})
    assert r.status_code == 200, r.text
    assert r.json()["statut"] == "pret" and not points(c, lot, "LIGNES_IGNOREES")


def test_api_corriger_une_ligne_integree_dans_le_meme_envoi(make_client):
    c = make_client(ADMIN)
    lot = up(c, FICHIER).json()
    r = c.post(f"{API}/imports/{lot['id']}/decisions",
               json={"integrer": True, "lignes": {str(APRES): {"Noms": "C Dupont"}}})
    assert r.status_code == 200, r.text
