"""Coffre des fichiers reçus : l'original de chaque fichier, rangé en base une seule fois par contenu.

Un fichier n'y entre qu'avec son empreinte SHA-256 ; il n'en sort jamais modifié (la base refuse UPDATE,
DELETE et TRUNCATE). Les reprises (« Lire quand même », changement de mois) relisent ici, jamais le dossier de dépôt."""

import hashlib

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, undefer

from app.models.imports import FichierSource


def empreinte(contenu: bytes) -> str:
    return hashlib.sha256(contenu).hexdigest()


def trouver(db: Session, sha: str) -> FichierSource | None:
    return db.scalar(select(FichierSource).where(FichierSource.sha256 == sha))


def ranger(db: Session, nom: str, contenu: bytes, origine: str, user_id: int | None = None
           ) -> tuple[FichierSource, bool]:
    """Range l'original ; (fichier, nouveau). Contenu déjà au coffre : le premier exemplaire est gardé tel quel
    (nom et date de la première réception). Ne valide pas la transaction : l'appelant le fait. À appeler en tête
    de transaction : si le même contenu est rangé au même instant par un autre processus, la transaction est
    annulée (pas de point de sauvegarde : sous SQLite, sa libération validerait tout) et l'exemplaire déjà rangé
    est renvoyé."""
    sha = empreinte(contenu)
    deja = trouver(db, sha)
    if deja is not None:
        return deja, False
    f = FichierSource(sha256=sha, nom=nom[:255], taille=len(contenu), origine=origine, recu_par=user_id,
                      contenu=contenu)
    db.add(f)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        deja = trouver(db, sha)
        if deja is None:
            raise
        return deja, False
    return f, True


def contenu(db: Session, sha: str) -> bytes | None:
    """Original de contenu `sha`, empreinte vérifiée ; None s'il n'est pas au coffre ou s'il a été altéré."""
    f = db.scalar(select(FichierSource).options(undefer(FichierSource.contenu)).where(FichierSource.sha256 == sha))
    if f is None or empreinte(f.contenu) != sha:
        return None
    return f.contenu
