"""schéma de départ et données de départ (regroupe les révisions 0001 à 0031 et la 0032 non publiée, aucune base déployée)

Données de départ : départements, périmètres et leurs règles, services Winpart et SAV Chariot,
type de contrat Stage. fichier_source et import_modification sont immuables : UPDATE, DELETE (et TRUNCATE sous Postgres) refusés par des déclencheurs.

Revision ID: 0001
Revises:
"""
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = '0001'
down_revision = None
branch_labels = None
depends_on = None


PERIMETRES = [
    ("dps", "DPS", ["Commerce Pièces", "SAV PL", "SAV Engins", "SAV Chariot", "Sites Déportés"]),
    ("commerce_vn", "Commerce VN", ["Commerce VN"]),
    ("pneumatique", "Pneumatique", ["Pneumatique"]),
    ("sav_pl", "SAV PL", ["SAV PL"]),
    ("sav_engins", "SAV Engins", ["SAV Engins"]),
    ("sites_deportes", "Sites Déportés", ["Sites Déportés"]),
    ("equipment", "Equipment",
     ["Commerce Pièces", "SAV PL", "SAV Engins", "SAV Chariot", "Sites Déportés", "Pneumatique"]),
    ("winpart", "Winpart", ["Winpart", "Motul", "Autofast"]),
]
DEPARTEMENTS = ["Equipment", "Winpart"]
# (libellé, département, productif)
SERVICES = [("SAV Chariot", "Equipment", True), ("Winpart", "Winpart", False),
            ("Motul", "Winpart", False), ("Autofast", "Winpart", False)]
CONTRATS = ["Stage"]


def _donnees_de_depart() -> None:
    conn = op.get_bind()
    for libelle in DEPARTEMENTS:
        conn.execute(sa.text("INSERT INTO departement (libelle, actif) VALUES (:l, :a)"),
                     {"l": libelle, "a": True})
    dep = dict(conn.execute(sa.text("SELECT libelle, id FROM departement")).all())
    for libelle, departement, productif in SERVICES:
        conn.execute(sa.text("INSERT INTO service (libelle, actif, productif, departement_id) "
                             "VALUES (:l, :a, :p, :d)"),
                     {"l": libelle, "a": True, "p": productif, "d": dep[departement]})
    for libelle in CONTRATS:
        conn.execute(sa.text("INSERT INTO type_contrat (libelle, actif) VALUES (:l, :a)"),
                     {"l": libelle, "a": True})
    for code, libelle, _ in PERIMETRES:
        conn.execute(sa.text("INSERT INTO perimetre (code, libelle) VALUES (:c, :l)"),
                     {"c": code, "l": libelle})
    per = dict(conn.execute(sa.text("SELECT code, id FROM perimetre")).all())
    for code, _, services in PERIMETRES:
        for service in services:
            conn.execute(sa.text("INSERT INTO perimetre_regle (perimetre_id, dimension, valeur) "
                                 "VALUES (:p, 'service', :v)"), {"p": per[code], "v": service})


def _immuable(table: str) -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute(f"CREATE OR REPLACE FUNCTION {table}_immuable() RETURNS trigger AS $$ BEGIN "
                   f"RAISE EXCEPTION '{table} est immuable (% refusé)', TG_OP; END; $$ LANGUAGE plpgsql")
        op.execute(f"CREATE TRIGGER {table}_immuable BEFORE UPDATE OR DELETE ON {table} "
                   f"FOR EACH ROW EXECUTE FUNCTION {table}_immuable()")
        op.execute(f"CREATE TRIGGER {table}_immuable_truncate BEFORE TRUNCATE ON {table} "
                   f"FOR EACH STATEMENT EXECUTE FUNCTION {table}_immuable()")
    else:
        for o in ("UPDATE", "DELETE"):
            op.execute(f"CREATE TRIGGER {table}_immuable_{o.lower()} BEFORE {o} ON {table} "
                       f"BEGIN SELECT RAISE(ABORT, '{table} est immuable ({o} refusé)'); END")


def upgrade() -> None:
    op.create_table('activite',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('libelle', sa.String(length=200), nullable=False),
    sa.Column('actif', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('libelle')
    )
    op.create_table('audit_event',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('ts', sa.DateTime(timezone=True), nullable=False),
    sa.Column('utilisateur_id', sa.Integer(), nullable=True),
    sa.Column('action', sa.String(length=50), nullable=False),
    sa.Column('entite', sa.String(length=50), nullable=False),
    sa.Column('entite_id', sa.String(length=50), nullable=True),
    sa.Column('avant', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=True),
    sa.Column('apres', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_audit_event_ts'), 'audit_event', ['ts'], unique=False)
    op.create_table('departement',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('libelle', sa.String(length=200), nullable=False),
    sa.Column('actif', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('libelle')
    )
    op.create_table('fichier_source',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('sha256', sa.String(length=64), nullable=False),
    sa.Column('nom', sa.String(length=255), nullable=False),
    sa.Column('taille', sa.Integer(), nullable=False),
    sa.Column('origine', sa.String(length=10), nullable=False),
    sa.Column('recu_le', sa.DateTime(timezone=True), nullable=False),
    sa.Column('recu_par', sa.Integer(), nullable=True),
    sa.Column('contenu', sa.LargeBinary(), nullable=False),
    sa.CheckConstraint("origine IN ('dossier','manuel')"),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('sha256')
    )
    op.create_table('lot_import',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('fichier_nom', sa.String(length=255), nullable=False),
    sa.Column('sha256', sa.String(length=64), nullable=False),
    sa.Column('taille', sa.Integer(), nullable=False),
    sa.Column('statut', sa.String(length=10), nullable=False),
    sa.Column('cree_par', sa.Integer(), nullable=True),
    sa.Column('cree_le', sa.DateTime(timezone=True), nullable=False),
    sa.Column('valide_par', sa.Integer(), nullable=True),
    sa.Column('valide_le', sa.DateTime(timezone=True), nullable=True),
    sa.Column('annule_par', sa.Integer(), nullable=True),
    sa.Column('annule_le', sa.DateTime(timezone=True), nullable=True),
    sa.Column('nb_lignes', sa.Integer(), nullable=False),
    sa.Column('nb_bloquants', sa.Integer(), nullable=False),
    sa.Column('nb_avert', sa.Integer(), nullable=False),
    sa.Column('stats', sa.JSON(), nullable=True),
    sa.Column('feuille', sa.JSON(), nullable=True),
    sa.Column('origine', sa.String(length=10), server_default='manuel', nullable=False),
    sa.Column('chemin', sa.String(length=500), nullable=True),
    sa.CheckConstraint("statut IN ('pret','rejete','valide','annule')"),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('uq_lot_sha256_actif', 'lot_import', ['sha256'], unique=True, postgresql_where=sa.text("statut IN ('pret','valide')"), sqlite_where=sa.text("statut IN ('pret','valide')"))
    op.create_table('parametre',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('cle', sa.String(length=40), nullable=False),
    sa.Column('valeur', sa.Numeric(precision=18, scale=3), nullable=False),
    sa.Column('date_debut', sa.Date(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('cle', 'date_debut')
    )
    op.create_table('perimetre',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('code', sa.String(length=50), nullable=False),
    sa.Column('libelle', sa.String(length=200), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('code')
    )
    op.create_table('periode',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('annee', sa.SmallInteger(), nullable=False),
    sa.Column('mois', sa.SmallInteger(), nullable=False),
    sa.CheckConstraint('mois BETWEEN 1 AND 12'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('annee', 'mois')
    )
    op.create_table('ref_alias',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('dimension', sa.String(length=20), nullable=False),
    sa.Column('alias_norm', sa.String(length=200), nullable=False),
    sa.Column('cible_id', sa.Integer(), nullable=False),
    sa.CheckConstraint("dimension IN ('service','activite','site','type_contrat','poste','rubrique','mois','departement')", name='ck_ref_alias_dimension'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('dimension', 'alias_norm')
    )
    op.create_table('reglage_global',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('cle', sa.String(length=60), nullable=False),
    sa.Column('valeur', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('cle')
    )
    op.create_table('rubrique',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('libelle', sa.String(length=200), nullable=False),
    sa.Column('unite', sa.String(length=10), nullable=False),
    sa.Column('ordre', sa.Integer(), nullable=False),
    sa.Column('actif', sa.Boolean(), nullable=False),
    sa.Column('nature', sa.String(length=10), server_default='paie', nullable=False),
    sa.CheckConstraint("nature IN ('paie','activite')", name='ck_rubrique_nature'),
    sa.CheckConstraint("unite IN ('FCFA','jours','nombre')", name='ck_rubrique_unite'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('libelle')
    )
    op.create_table('site',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('libelle', sa.String(length=200), nullable=False),
    sa.Column('actif', sa.Boolean(), nullable=False),
    sa.Column('type_site', sa.String(length=20), server_default='principal', nullable=False),
    sa.CheckConstraint("type_site IN ('principal','agence','deporte')", name='ck_site_type_site'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('libelle')
    )
    op.create_table('type_contrat',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('libelle', sa.String(length=200), nullable=False),
    sa.Column('actif', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('libelle')
    )
    op.create_table('utilisateur',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('email', sa.String(length=255), nullable=False),
    sa.Column('nom', sa.String(length=200), nullable=False),
    sa.Column('password_hash', sa.String(length=100), nullable=False),
    sa.Column('actif', sa.Boolean(), nullable=False),
    sa.Column('cree_le', sa.DateTime(timezone=True), nullable=False),
    sa.Column('fonction', sa.String(length=200), server_default='', nullable=False),
    sa.Column('doit_changer_mdp', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('notif_mail', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('notif_mail_depuis', sa.DateTime(timezone=True), nullable=True),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('email')
    )
    op.create_table('budget',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('periode_id', sa.Integer(), nullable=False),
    sa.Column('axe', sa.String(length=10), nullable=False),
    sa.Column('cible_id', sa.Integer(), nullable=False),
    sa.Column('valeur', sa.Numeric(precision=18, scale=3), nullable=False),
    sa.CheckConstraint("axe IN ('rubrique','service','site')", name='ck_budget_axe'),
    sa.ForeignKeyConstraint(['periode_id'], ['periode.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('periode_id', 'axe', 'cible_id', name='uq_budget')
    )
    op.create_table('correspondance_paie',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('colonne', sa.String(length=200), nullable=False),
    sa.Column('colonne_norm', sa.String(length=200), nullable=False),
    sa.Column('rubrique_id', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['rubrique_id'], ['rubrique.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('colonne_norm')
    )
    op.create_table('import_anomalie',
    sa.Column('id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), nullable=False),
    sa.Column('lot_id', sa.Integer(), nullable=False),
    sa.Column('num_ligne', sa.Integer(), nullable=True),
    sa.Column('colonne', sa.String(length=100), nullable=True),
    sa.Column('code', sa.String(length=40), nullable=False),
    sa.Column('gravite', sa.String(length=20), nullable=False),
    sa.Column('valeur', sa.String(length=500), nullable=True),
    sa.Column('message', sa.String(length=500), nullable=False),
    sa.ForeignKeyConstraint(['lot_id'], ['lot_import.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_anomalie_lot_gravite', 'import_anomalie', ['lot_id', 'gravite'], unique=False)
    op.create_table('lien_connexion',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('utilisateur_id', sa.Integer(), nullable=False),
    sa.Column('empreinte', sa.String(length=64), nullable=False),
    sa.Column('cree_le', sa.DateTime(timezone=True), nullable=False),
    sa.Column('expire_le', sa.DateTime(timezone=True), nullable=False),
    sa.Column('revoque_le', sa.DateTime(timezone=True), nullable=True),
    sa.Column('derniere_utilisation', sa.DateTime(timezone=True), nullable=True),
    sa.Column('nb_utilisations', sa.Integer(), server_default='0', nullable=False),
    sa.ForeignKeyConstraint(['utilisateur_id'], ['utilisateur.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('empreinte')
    )
    op.create_index(op.f('ix_lien_connexion_utilisateur_id'), 'lien_connexion', ['utilisateur_id'], unique=False)
    op.create_table('import_modification',
    sa.Column('id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), nullable=False),
    sa.Column('lot_id', sa.Integer(), nullable=False),
    sa.Column('ordre', sa.Integer(), nullable=False),
    sa.Column('type', sa.String(length=30), nullable=False),
    sa.Column('donnees', sa.JSON(), nullable=False),
    sa.Column('annule', sa.Integer(), nullable=True),
    sa.Column('auteur', sa.Integer(), nullable=True),
    sa.Column('cree_le', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['lot_id'], ['lot_import.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('lot_id', 'ordre')
    )
    op.create_table('lot_import_precedent',
    sa.Column('id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), nullable=False),
    sa.Column('lot_id', sa.Integer(), nullable=False),
    sa.Column('periode_id', sa.Integer(), nullable=False),
    sa.Column('salarie_id', sa.Integer(), nullable=False),
    sa.Column('etat', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False),
    sa.ForeignKeyConstraint(['lot_id'], ['lot_import.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_lot_import_precedent_lot_id'), 'lot_import_precedent', ['lot_id'], unique=False)
    op.create_table('notification',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('utilisateur_id', sa.Integer(), nullable=False),
    sa.Column('type', sa.String(length=40), nullable=False),
    sa.Column('titre', sa.String(length=200), nullable=False),
    sa.Column('texte', sa.String(length=500), nullable=False),
    sa.Column('lien', sa.String(length=200), nullable=True),
    sa.Column('lot_id', sa.Integer(), nullable=True),
    sa.Column('cree_le', sa.DateTime(timezone=True), nullable=False),
    sa.Column('lue_le', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['lot_id'], ['lot_import.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['utilisateur_id'], ['utilisateur.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_notification_utilisateur_id'), 'notification', ['utilisateur_id'], unique=False)
    op.create_table('notification_envoi',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('utilisateur_id', sa.Integer(), nullable=False),
    sa.Column('annee', sa.SmallInteger(), nullable=False),
    sa.Column('mois', sa.SmallInteger(), nullable=False),
    sa.Column('canal', sa.String(length=10), nullable=False),
    sa.Column('envoye_le', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['utilisateur_id'], ['utilisateur.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('utilisateur_id', 'annee', 'mois', 'canal')
    )
    op.create_table('perimetre_regle',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('perimetre_id', sa.Integer(), nullable=False),
    sa.Column('dimension', sa.String(length=20), nullable=False),
    sa.Column('valeur', sa.String(length=200), nullable=False),
    sa.ForeignKeyConstraint(['perimetre_id'], ['perimetre.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('perimetre_id', 'dimension', 'valeur')
    )
    op.create_table('poste',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('libelle', sa.String(length=200), nullable=False),
    sa.Column('actif', sa.Boolean(), nullable=False),
    sa.Column('activite_id', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['activite_id'], ['activite.id'], name='fk_poste_activite'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('libelle')
    )
    op.create_table('preference_utilisateur',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('utilisateur_id', sa.Integer(), nullable=False),
    sa.Column('cle', sa.String(length=60), nullable=False),
    sa.Column('valeur', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False),
    sa.ForeignKeyConstraint(['utilisateur_id'], ['utilisateur.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('utilisateur_id', 'cle', name='uq_preference_utilisateur')
    )
    op.create_table('rubrique_regle',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('rubrique_id', sa.Integer(), nullable=False),
    sa.Column('regle', sa.String(length=30), nullable=False),
    sa.Column('date_debut', sa.Date(), nullable=False),
    sa.Column('date_fin', sa.Date(), nullable=True),
    sa.CheckConstraint("regle IN ('exclu_total_ligne','exclu_total_general')"),
    sa.CheckConstraint('date_fin IS NULL OR date_fin >= date_debut'),
    sa.ForeignKeyConstraint(['rubrique_id'], ['rubrique.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('service',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('libelle', sa.String(length=200), nullable=False),
    sa.Column('actif', sa.Boolean(), nullable=False),
    sa.Column('productif', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('departement_id', sa.Integer(), nullable=True),
    sa.ForeignKeyConstraint(['departement_id'], ['departement.id'], name='fk_service_departement'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('libelle')
    )
    op.create_table('staging_ligne',
    sa.Column('id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), nullable=False),
    sa.Column('lot_id', sa.Integer(), nullable=False),
    sa.Column('num_ligne', sa.Integer(), nullable=False),
    sa.Column('annee', sa.SmallInteger(), nullable=True),
    sa.Column('mois', sa.SmallInteger(), nullable=True),
    sa.Column('matricule', sa.String(length=30), nullable=True),
    sa.Column('donnees', sa.JSON(), nullable=False),
    sa.Column('bloquant', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['lot_id'], ['lot_import.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_staging_lot', 'staging_ligne', ['lot_id'], unique=False)
    op.create_table('utilisateur_permission',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('utilisateur_id', sa.Integer(), nullable=False),
    sa.Column('permission', sa.String(length=30), nullable=False),
    sa.ForeignKeyConstraint(['utilisateur_id'], ['utilisateur.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('utilisateur_id', 'permission')
    )
    op.create_table('utilisateur_portee',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('utilisateur_id', sa.Integer(), nullable=False),
    sa.Column('type', sa.String(length=20), nullable=False),
    sa.Column('perimetre_id', sa.Integer(), nullable=True),
    sa.Column('valeur', sa.String(length=200), nullable=True),
    sa.ForeignKeyConstraint(['perimetre_id'], ['perimetre.id'], ),
    sa.ForeignKeyConstraint(['utilisateur_id'], ['utilisateur.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('date_employes',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('periode_id', sa.Integer(), nullable=False),
    sa.Column('indicateur', sa.String(length=20), nullable=False),
    sa.Column('site_id', sa.Integer(), nullable=True),
    sa.Column('service_id', sa.Integer(), nullable=True),
    sa.Column('modifie_le', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['periode_id'], ['periode.id'], ),
    sa.ForeignKeyConstraint(['service_id'], ['service.id'], ),
    sa.ForeignKeyConstraint(['site_id'], ['site.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index("uq_date_employes", "date_employes",
                    ["periode_id", "indicateur", sa.text("COALESCE(site_id, 0)"),
                     sa.text("COALESCE(service_id, 0)")], unique=True)
    op.create_table('salarie',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('matricule', sa.String(length=30), nullable=False),
    sa.Column('matricule_norm', sa.String(length=30), nullable=False),
    sa.Column('nom', sa.String(length=200), nullable=False),
    sa.Column('poste_id', sa.Integer(), nullable=True),
    sa.Column('service_id', sa.Integer(), nullable=True),
    sa.Column('site_id', sa.Integer(), nullable=True),
    sa.Column('activite_id', sa.Integer(), nullable=True),
    sa.Column('type_contrat_id', sa.Integer(), nullable=True),
    sa.Column('actif', sa.Boolean(), server_default=sa.true(), nullable=False),
    sa.Column('sexe', sa.String(length=1), nullable=True),
    sa.Column('date_naissance', sa.Date(), nullable=True),
    sa.Column('date_embauche', sa.Date(), nullable=True),
    sa.ForeignKeyConstraint(['activite_id'], ['activite.id'], name='fk_salarie_activite_id'),
    sa.ForeignKeyConstraint(['poste_id'], ['poste.id'], name='fk_salarie_poste_id'),
    sa.ForeignKeyConstraint(['service_id'], ['service.id'], name='fk_salarie_service_id'),
    sa.ForeignKeyConstraint(['site_id'], ['site.id'], name='fk_salarie_site_id'),
    sa.ForeignKeyConstraint(['type_contrat_id'], ['type_contrat.id'], name='fk_salarie_type_contrat_id'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('matricule_norm')
    )
    op.create_table('valeur_saisie',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('periode_id', sa.Integer(), nullable=False),
    sa.Column('indicateur', sa.String(length=20), nullable=False),
    sa.Column('site_id', sa.Integer(), nullable=True),
    sa.Column('service_id', sa.Integer(), nullable=True),
    sa.Column('valeur', sa.Numeric(), nullable=False),
    sa.Column('modifie_le', sa.DateTime(timezone=True), nullable=False),
    sa.Column('tranche_le', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint("indicateur IN ('ca','marge','or','devis','factures','obj_ca','obj_marge','obj_ventes','obj_clients','obj_factures','obj_productivite')", name='ck_valeur_saisie_indicateur'),
    sa.ForeignKeyConstraint(['periode_id'], ['periode.id'], ),
    sa.ForeignKeyConstraint(['service_id'], ['service.id'], ),
    sa.ForeignKeyConstraint(['site_id'], ['site.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index("uq_valeur_saisie", "valeur_saisie",
                    ["periode_id", "indicateur", sa.text("COALESCE(site_id, 0)"),
                     sa.text("COALESCE(service_id, 0)")], unique=True)
    op.create_table('situation_mensuelle',
    sa.Column('id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), nullable=False),
    sa.Column('periode_id', sa.Integer(), nullable=False),
    sa.Column('salarie_id', sa.Integer(), nullable=False),
    sa.Column('service_id', sa.Integer(), nullable=False),
    sa.Column('site_id', sa.Integer(), nullable=False),
    sa.Column('activite_id', sa.Integer(), nullable=False),
    sa.Column('type_contrat_id', sa.Integer(), nullable=False),
    sa.Column('poste_id', sa.Integer(), nullable=True),
    sa.Column('lot_import_id', sa.Integer(), nullable=True),
    sa.Column('reference_activite', sa.String(length=200), nullable=True),
    sa.ForeignKeyConstraint(['activite_id'], ['activite.id'], ),
    sa.ForeignKeyConstraint(['lot_import_id'], ['lot_import.id'], ),
    sa.ForeignKeyConstraint(['periode_id'], ['periode.id'], ),
    sa.ForeignKeyConstraint(['poste_id'], ['poste.id'], ),
    sa.ForeignKeyConstraint(['salarie_id'], ['salarie.id'], ),
    sa.ForeignKeyConstraint(['service_id'], ['service.id'], ),
    sa.ForeignKeyConstraint(['site_id'], ['site.id'], ),
    sa.ForeignKeyConstraint(['type_contrat_id'], ['type_contrat.id'], ),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('periode_id', 'salarie_id')
    )
    op.create_index('ix_situation_periode_service', 'situation_mensuelle', ['periode_id', 'service_id'], unique=False)
    op.create_table('montant',
    sa.Column('situation_id', sa.BigInteger().with_variant(sa.Integer(), 'sqlite'), nullable=False),
    sa.Column('rubrique_id', sa.Integer(), nullable=False),
    sa.Column('valeur', sa.Numeric(), nullable=False),
    sa.ForeignKeyConstraint(['rubrique_id'], ['rubrique.id'], ),
    sa.ForeignKeyConstraint(['situation_id'], ['situation_mensuelle.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('situation_id', 'rubrique_id')
    )
    _immuable('fichier_source')
    _immuable('import_modification')
    _donnees_de_depart()


def downgrade() -> None:
    op.drop_table('montant')
    op.drop_index('ix_situation_periode_service', table_name='situation_mensuelle')
    op.drop_table('situation_mensuelle')
    op.drop_index("uq_valeur_saisie", table_name="valeur_saisie")
    op.drop_table('valeur_saisie')
    op.drop_table('salarie')
    op.drop_index("uq_date_employes", table_name="date_employes")
    op.drop_table('date_employes')
    op.drop_table('utilisateur_portee')
    op.drop_table('utilisateur_permission')
    op.drop_index('ix_staging_lot', table_name='staging_ligne')
    op.drop_table('staging_ligne')
    op.drop_table('service')
    op.drop_table('rubrique_regle')
    op.drop_table('preference_utilisateur')
    op.drop_table('poste')
    op.drop_table('perimetre_regle')
    op.drop_table('notification_envoi')
    op.drop_index(op.f('ix_notification_utilisateur_id'), table_name='notification')
    op.drop_table('notification')
    op.execute("DROP TABLE IF EXISTS import_modification")  # absente d'une base créée avant la tranche 2
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP FUNCTION IF EXISTS import_modification_immuable()")
    op.drop_index(op.f('ix_lot_import_precedent_lot_id'), table_name='lot_import_precedent')
    op.drop_table('lot_import_precedent')
    op.drop_index(op.f('ix_lien_connexion_utilisateur_id'), table_name='lien_connexion')
    op.drop_table('lien_connexion')
    op.drop_index('ix_anomalie_lot_gravite', table_name='import_anomalie')
    op.drop_table('import_anomalie')
    op.drop_table('correspondance_paie')
    op.drop_table('budget')
    op.drop_table('utilisateur')
    op.drop_table('type_contrat')
    op.drop_table('site')
    op.drop_table('rubrique')
    op.drop_table('reglage_global')
    op.drop_table('ref_alias')
    op.drop_table('periode')
    op.drop_table('perimetre')
    op.drop_table('parametre')
    op.drop_index('uq_lot_sha256_actif', table_name='lot_import', postgresql_where=sa.text("statut IN ('pret','valide')"), sqlite_where=sa.text("statut IN ('pret','valide')"))
    op.drop_table('lot_import')
    op.drop_table('fichier_source')
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP FUNCTION IF EXISTS fichier_source_immuable()")
    op.drop_table('departement')
    op.drop_index(op.f('ix_audit_event_ts'), table_name='audit_event')
    op.drop_table('audit_event')
    op.drop_table('activite')
