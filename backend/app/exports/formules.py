from openpyxl import Workbook


def neutraliser(wb: Workbook) -> Workbook:
    """Aucune cellule écrite par l'application n'est une formule : un texte venu des données
    (nom, valeur d'un fichier, libellé) qui commence par « = » reste un texte dans Excel."""
    for ws in wb.worksheets:
        for ligne in ws.iter_rows():
            for c in ligne:
                if c.data_type == "f":
                    c.data_type = "s"
    return wb
