"""Journal des modifications d'un lot (table `import_modification`, en ajout seul).

N° 0 « lecture » : la feuille lue dans le fichier (version 0). Ensuite, chaque choix de l'utilisateur est une
ligne de plus ; une annulation aussi. L'état courant (le cache `lot.feuille`) est le rejeu de la version 0 et
des modifications non annulées, dans l'ordre. Rejeu pur : il ne dépend pas des listes du jour (une correction
garde l'indice de sa colonne)."""
import copy

# Ce qui change le résultat et que l'utilisateur peut annuler ; c'est aussi ce que compte
# « N modifications enregistrées ».
ANNULABLES = ("correction", "ligne_retiree", "ignore", "ajout")
# Traces sans effet sur la feuille : rattachement (écrit tout de suite dans les listes),
# décision sur un fichier non lu.
TYPES = ("lecture", *ANNULABLES, "mois_confirme", "rattachement", "decision_fichier", "annulation")
_DECISIONS = ("ajouts", "retirees", "ignores", "mois_confirme")


def annulees(modifs) -> set[int]:
    """N° d'ordre annulés ; `modifs` : (ordre, type, donnees, annule)."""
    return {a for _o, t, _d, a in modifs if t == "annulation" and a is not None}


def rejouer(version0: dict, modifs) -> dict:
    """Version 0 + modifications non annulées, dans l'ordre. `modifs` : (ordre, type, donnees, annule), sans
    la lecture. Une version 0 qui porte déjà des décisions (lot d'avant le journal) les garde."""
    f = {k: v for k, v in copy.deepcopy(version0).items() if k not in _DECISIONS}
    ordre = [n for n, _ in f["lignes"]]
    lignes = {n: list(r) for n, r in f["lignes"]}
    ajouts = {d: dict(v) for d, v in (version0.get("ajouts") or {}).items()}
    retirees = list(version0.get("retirees") or [])
    ignores = set(version0.get("ignores") or [])
    mois = bool(version0.get("mois_confirme"))
    hors = annulees(modifs)
    for o, t, d, _a in sorted(modifs, key=lambda m: m[0]):
        if o in hors:
            continue
        if t == "correction":
            n = d["ligne"]
            row = lignes[n]
            for _col, (j, v) in d["cellules"].items():
                row += [None] * (j + 1 - len(row))
                row[j] = v
            # Une cellule saisie à la main perd ses décisions passées (correction refusée, point ignoré) ;
            # le Brut Réel recalculé à sa suite les garde.
            ignores -= {f"{p}{n}|{c}" for c in d.get("saisi", d["cellules"]) for p in ("", "!")}
        elif t == "ligne_retiree":
            retirees.append(d["ligne"])
        elif t == "ignore":
            ignores |= set(d["cellules"])
        elif t == "ajout":
            ajouts.setdefault(d["dimension"], {})[d["valeur"]] = d.get("extra")
        elif t == "mois_confirme":
            mois = True
    f["lignes"] = [[n, lignes[n]] for n in ordre if n not in set(retirees)]
    if ajouts:
        f["ajouts"] = ajouts
    if retirees:
        f["retirees"] = retirees
    if ignores:
        f["ignores"] = sorted(ignores)
    if mois:
        f["mois_confirme"] = True
    return f
