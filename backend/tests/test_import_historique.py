"""Historique des fichiers de paie : nom normé de l'import manuel, imports manuels et dossier listés ensemble,
statuts (dont « Remplacé »), téléchargement de l'original sous son nom d'origine."""

from urllib.parse import quote

from sqlalchemy import select

from app.imports import coffre, dossier, historique
from app.models.imports import FichierSource, LotImport
from tests.test_import_dossier import ADMIN, DRH, deposer, paie  # noqa: F401
from tests.test_import_paie import csv_bytes, employe, poser_poste

NOM = "paie octobre corrigée.csv"


def _lot(db, nom: str, contenu: bytes, statut: str, stats: dict | None = None, origine: str = "manuel") -> LotImport:
    src, _ = coffre.ranger(db, nom, contenu, origine)
    lot = LotImport(fichier_nom=nom, sha256=src.sha256, taille=len(contenu), statut=statut, origine=origine,
                    stats=stats)
    db.add(lot)
    db.commit()
    return lot


def test_import_manuel_nomme_du_mois_nom_d_origine_garde(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    r = c.post("/api/v1/imports?annee=2026&mois=10",
               files={"fichier": (NOM, csv_bytes([employe()]), "text/csv")})
    assert r.status_code == 201 and r.json()["fichier_nom"] == "BrutFinal1026.csv"
    assert db.scalar(select(FichierSource.nom)) == NOM
    [ligne] = c.get("/api/v1/imports/historique").json()
    assert ligne["fichier"] == "BrutFinal1026.csv" and ligne["nom_origine"] == NOM
    assert (ligne["origine"], ligne["statut"], ligne["annee"], ligne["mois"]) == ("manuel", "en_attente", 2026, 10)
    assert ligne["auteur"] and ligne["auteur_id"] and ligne["nb_lignes"] == 1 and ligne["probleme"] is None


def test_mois_different_du_nom_question_puis_nom_du_mois_choisi(db, make_client):
    poser_poste(db)
    c = make_client(ADMIN)
    contenu = csv_bytes([employe()])
    r = c.post("/api/v1/imports?annee=2026&mois=9", files={"fichier": ("BrutFinal1026.csv", contenu, "text/csv")})
    assert r.status_code == 409 and r.json()["detail"]["fichier"]["code"] == "MOIS_DIFFERENT"
    assert db.scalar(select(FichierSource)) is None  # rien n'est gardé avant la réponse
    r = c.post("/api/v1/imports?annee=2026&mois=9&confirme=true",
               files={"fichier": ("BrutFinal1026.csv", contenu, "text/csv")})
    assert r.status_code == 201 and r.json()["fichier_nom"] == "BrutFinal0926.csv"


def test_dossier_et_manuel_ensemble_le_plus_recent_d_abord(paie, db):  # noqa: F811
    lu = dossier.traiter(db, deposer(paie))
    coffre.ranger(db, "BrutFinal0926.csv", b"pas encore lu", "dossier")
    db.commit()
    lignes = historique.lister(db)
    assert [(x["fichier"], x["statut"], x["origine"]) for x in lignes] == [
        ("BrutFinal0926.csv", "non_lu", "dossier"), ("BrutFinal1026.csv", "en_attente", "dossier")]
    assert lignes[1]["lot_id"] == lu.id and lignes[1]["auteur"] is None
    assert (lignes[0]["annee"], lignes[0]["mois"], lignes[0]["lot_id"]) == (2026, 9, None)


def test_statuts_remplace_annule_a_regler(db):
    oct_ = {"paie": "2026-10 → 2026-10"}
    ancien = _lot(db, "BrutFinal1026.csv", b"a", "valide", oct_)
    recent = _lot(db, "BrutFinal1026.csv", b"b", "valide", oct_)
    sept = _lot(db, "BrutFinal0926.csv", b"c", "valide", {"paie": "2026-09 → 2026-09"})
    annule = _lot(db, "BrutFinal1126.csv", b"d", "annule", {"paie": "2026-11 → 2026-11"})
    pb = {"fichier": {"code": "SECOND_FICHIER", "annee": 2026, "mois": 12}}
    regler = _lot(db, "BrutFinal1226.csv", b"e", "rejete", pb, origine="dossier")
    _lot(db, "grille.xlsx", b"f", "pret")  # pas un fichier de paie
    statuts = {x["lot_id"]: (x["statut"], x["annee"], x["mois"]) for x in historique.lister(db)}
    assert statuts == {ancien.id: ("remplace", 2026, 10), recent.id: ("integre", 2026, 10),
                       sept.id: ("integre", 2026, 9), annule.id: ("annule", 2026, 11),
                       regler.id: ("a_regler", 2026, 12)}
    [ligne] = [x for x in historique.lister(db) if x["lot_id"] == regler.id]
    assert ligne["probleme"]["code"] == "SECOND_FICHIER"


def test_original_telecharge_sous_son_nom_d_origine(db, make_client):
    c = make_client(ADMIN)
    src, _ = coffre.ranger(db, NOM, b"contenu", "manuel")
    db.commit()
    r = c.get(f"/api/v1/imports/sources/{src.id}/original")
    assert r.status_code == 200 and r.content == b"contenu"
    assert quote(NOM, safe="") in r.headers["content-disposition"]
    assert r.headers["x-content-type-options"] == "nosniff"
    assert c.get("/api/v1/imports/sources/999/original").status_code == 404


def test_historique_reserve_aux_droits_d_import(make_client):
    c = make_client(DRH)
    assert c.get("/api/v1/imports/historique").status_code == 403
    assert c.get("/api/v1/imports/sources/1/original").status_code == 403
