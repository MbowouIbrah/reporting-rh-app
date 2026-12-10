"""Migration de départ 0001 : schéma égal aux modèles, données de départ, original immuable, descente."""
import pytest
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import DatabaseError

from alembic import command
from app.core.config import settings
from app.db.session import Base
from app.seed import PERIMETRES


@pytest.fixture
def migree(tmp_path, monkeypatch):
    url = f"sqlite+pysqlite:///{tmp_path / 'm.db'}"
    monkeypatch.setattr(settings, "DATABASE_URL", url)
    cfg = Config("alembic.ini")
    command.upgrade(cfg, "head")
    eng = create_engine(url)
    yield cfg, eng
    eng.dispose()


def test_schema_egal_aux_modeles(migree):
    _, eng = migree
    assert set(Base.metadata.tables) <= set(inspect(eng).get_table_names())
    with eng.connect() as c:
        assert compare_metadata(MigrationContext.configure(c), Base.metadata) == []


def test_donnees_de_depart(migree):
    _, eng = migree
    with eng.connect() as c:
        assert set(c.execute(text("SELECT libelle FROM departement")).scalars()) == {
            "Equipment", "Winpart"}
        services = c.execute(text(
            "SELECT s.libelle, d.libelle, s.productif FROM service s "
            "JOIN departement d ON d.id = s.departement_id")).all()
        assert {(s, d, bool(p)) for s, d, p in services} == {
            ("SAV Chariot", "Equipment", True), ("Winpart", "Winpart", False),
            ("Motul", "Winpart", False), ("Autofast", "Winpart", False)}
        assert list(c.execute(text("SELECT libelle FROM type_contrat")).scalars()) == ["Stage"]
        regles = c.execute(text(
            "SELECT p.code, r.valeur FROM perimetre p JOIN perimetre_regle r "
            "ON r.perimetre_id = p.id WHERE r.dimension = 'service'")).all()
        par_code = {}
        for code, valeur in regles:
            par_code.setdefault(code, set()).add(valeur)
        assert par_code["winpart"] == {"Winpart", "Motul", "Autofast"}
        assert par_code["dps"] == {"Commerce Pièces", "SAV PL", "SAV Engins", "SAV Chariot",
                                   "Sites Déportés"}
        assert len(par_code) == 8 and len(regles) == 19
        # Même liste que seed.py (base de test créée sans migrations) : une seule vérité.
        libelles = dict(c.execute(text("SELECT code, libelle FROM perimetre")).all())
        assert {k: (libelles[k], v) for k, v in par_code.items()} == {
            k: (lib, set(sv)) for k, (lib, sv) in PERIMETRES.items()}


def test_original_immuable(migree):
    _, eng = migree
    with eng.begin() as c:
        c.execute(text("INSERT INTO fichier_source (sha256, nom, taille, origine, recu_le, contenu) "
                       "VALUES ('a', 'paie.csv', 1, 'manuel', '2026-01-01', x'00')"))
    for ordre in ("UPDATE fichier_source SET nom = 'autre.csv'", "DELETE FROM fichier_source"):
        with pytest.raises(DatabaseError, match="immuable"), eng.begin() as c:
            c.execute(text(ordre))
    with pytest.raises(DatabaseError), eng.begin() as c:
        c.execute(text("INSERT INTO fichier_source (sha256, nom, taille, origine, recu_le) "
                       "VALUES ('b', 'vide.csv', 0, 'manuel', '2026-01-01')"))


def test_descente_et_remontee(migree):
    cfg, eng = migree
    command.downgrade(cfg, "base")
    assert set(inspect(eng).get_table_names()) <= {"alembic_version"}
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM sqlite_master WHERE type = 'trigger'")
                         ).scalar() == 0
    command.upgrade(cfg, "head")
    assert set(Base.metadata.tables) <= set(inspect(eng).get_table_names())
