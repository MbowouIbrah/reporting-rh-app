"""correspondance de la paie : colonne ignorée volontairement

Une colonne du fichier de paie enregistrée sans rubrique est ignorée par décision de l'administrateur
(retenue sur le net, total, information) ; une colonne absente de la table reste « à traiter ».
Downgrade : les colonnes ignorées sont supprimées (l'ancien schéma ne sait pas les représenter).

Revision ID: 0031
Revises: 0030
"""
from alembic import op
import sqlalchemy as sa


revision = '0031'
down_revision = '0030'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("correspondance_paie") as b:
        b.alter_column("rubrique_id", existing_type=sa.Integer(), nullable=True)


def downgrade() -> None:
    op.execute("DELETE FROM correspondance_paie WHERE rubrique_id IS NULL")
    with op.batch_alter_table("correspondance_paie") as b:
        b.alter_column("rubrique_id", existing_type=sa.Integer(), nullable=False)
