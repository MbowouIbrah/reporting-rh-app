"""Super administrateur : consulte tout, gère les comptes, ne modifie aucune donnée."""

import pytest

from app.security.policy import ACTIONS, MODELES, Portee, Principal, is_allowed
from tests.conftest import PW, mot_de_passe_choisi
from tests.identites import courriel

API = "/api/v1"
ADMIN = courriel("admin")
_, _, PERMS_SUPER = MODELES["super"]
SUPER = Principal(1, "s@x", PERMS_SUPER, Portee(tout=True))


def test_aucune_ecriture_hors_comptes():
    ecritures = {a for a in ACTIONS if a.endswith(":write") and is_allowed(SUPER, a)}
    assert ecritures == {"users:write"}


def test_toutes_les_lectures():
    lectures = {a for a in ACTIONS if a.endswith(":read")}
    assert all(is_allowed(SUPER, a) for a in lectures), lectures


def test_consultation_sans_toutes_les_donnees_sans_effet():
    p = Principal(1, "s@x", frozenset({"consultation"}), Portee(perimetres=frozenset({5})))
    assert not any(is_allowed(p, a) for a in ("import:read", "saisie:read", "referentiel:read"))


@pytest.fixture
def super_client(db, make_client):
    admin = make_client(ADMIN)
    r = admin.post(f"{API}/users", json={
        "email": courriel("super.test"), "nom": "Super", "password": PW,
        "permissions": sorted(PERMS_SUPER), "portee": {"tout": True}})
    assert r.status_code == 201, r.text
    mot_de_passe_choisi(db, courriel("super.test"))
    return make_client(courriel("super.test")), admin


LECTURES = [
    "/donnees", "/donnees/structure", "/donnees/derniere-periode", "/salaries",
    "/salaries/listes", "/imports/dossier", "/imports/a-traiter",
    "/parametrage/correspondance-paie", "/parametrage/correspondance-paie/colonnes",
    "/parametrage/correspondance-paie/a-traiter", "/users", "/audit", "/admin/synthese",
]


def test_routes_de_lecture_ouvertes(super_client):
    c, _ = super_client
    for chemin in LECTURES:
        r = c.get(API + chemin)
        assert r.status_code not in (401, 403), (chemin, r.status_code, r.text)


# Le corps est valide quand c'est simple ; sinon le refus vient de `authorize`, appelé avant
# toute lecture du lot. 403 est exigé : une 422 masquerait un droit accordé par erreur.
ECRITURES = [
    ("post", "/imports/1/decisions", {"decisions": []}),
    ("post", "/imports/1/valider", None),
    ("post", "/imports/1/annuler", None),
    ("post", "/imports/1/modifications/1/annuler", None),
    ("post", "/periodes", {"annee": 2026, "mois": 1}),
    ("delete", "/imports/1/lignes/1", None),
    ("delete", "/perimetres/1", None),
    ("delete", "/parametrage/correspondance-paie/1", None),
    ("delete", "/referentiels/service/alias/1", None),
]


def test_routes_d_ecriture_refusees(super_client):
    c, _ = super_client
    for methode, chemin, corps in ECRITURES:
        r = (c.delete(API + chemin) if methode == "delete"
             else getattr(c, methode)(API + chemin, json=corps))
        assert r.status_code == 403, (chemin, r.status_code, r.text)


def test_gere_les_comptes(super_client):
    c, _ = super_client
    r = c.post(f"{API}/users", json={"email": courriel("lecteur"), "nom": "L", "password": PW,
                                     "permissions": ["nominatif"], "portee": {"tout": True}})
    assert r.status_code == 201, r.text


def test_ne_peut_pas_s_accorder_l_import(super_client):
    c, _ = super_client
    moi = c.get(f"{API}/auth/me").json()["id"]
    r = c.put(f"{API}/users/{moi}", json={"permissions": sorted(PERMS_SUPER | {"import"})})
    assert r.status_code == 409
    # renvoyer ses droits inchangés avec une autre modification reste permis
    r = c.put(f"{API}/users/{moi}", json={"nom": "Super 2", "permissions": sorted(PERMS_SUPER),
                                          "portee": {"tout": True}})
    assert r.status_code == 200, r.text


def test_synthese_admin_complete(super_client):
    c, _ = super_client
    r = c.get(f"{API}/admin/synthese")
    assert r.status_code == 200, r.text
    assert {"donnees", "employes", "utilisateurs", "structure"} <= r.json().keys()
