from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE, Cell

_check_string_openpyxl = Cell.check_string


def _texte_sans_controle(self, value):
    """Caractère de contrôle (venu d'un fichier reçu ou d'une saisie) : retiré au lieu de faire
    échouer l'écriture du classeur entier (IllegalCharacterError, puis erreur 500)."""
    if isinstance(value, str):
        value = ILLEGAL_CHARACTERS_RE.sub("", value)
    return _check_string_openpyxl(self, value)


# Tous les classeurs écrits par l'application passent par ce module (neutraliser) :
# la règle vaut partout.
Cell.check_string = _texte_sans_controle


def neutraliser(wb: Workbook) -> Workbook:
    """Aucune cellule écrite par l'application n'est une formule : un texte venu des données
    (nom, valeur d'un fichier, libellé) qui commence par « = » reste un texte dans Excel."""
    for ws in wb.worksheets:
        for ligne in ws.iter_rows():
            for c in ligne:
                if c.data_type == "f":
                    c.data_type = "s"
    return wb
