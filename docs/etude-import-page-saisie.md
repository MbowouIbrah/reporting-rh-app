# Import de la paie sur « Renseigner des données » (9a-1b)

Date : 18/12/2026. Maquette : `docs/maquettes/refonte-interface/index.html`, `E.saisie` (variante « Import de la paie »).

## Ce qui existe déjà côté serveur
- Envoi manuel `POST /imports?annee=&mois=` : original rangé au coffre avec son auteur (`fichier_source.recu_par`), analyse, contrôle du mois (`fichier.controler_mois` : mois choisi différent du nom → 409 avec le problème, confirmation `confirme=true`).
- Dossier surveillé (`imports/dossier.py`) : fichier rangé au coffre (base, immuable) puis retiré du dossier, qui reste vide ; hors règle → `refusés/`. Le coffre est l'emplacement dédié aux fichiers importés : rien à ajouter.
- Analyse automatique puis lot « en vérification » : rien n'est publié avant le contrôle (9a-3).

## Écarts à coder
1. **Renommage** : à l'import manuel depuis la page, le mois affiché est toujours transmis ; le lot porte le nom normé `BrutFinalMMAA.csv` (`lot.fichier_nom`), le nom d'origine reste au coffre (immuable). Un nom non conforme ne bloque plus.
2. **Historique** : `GET /imports/dossier` ne liste que les fichiers du dossier. Ajouter les imports manuels, l'auteur (nom de l'utilisateur), le nom d'origine et le nom enregistré.
3. **Page de l'appli** (aujourd'hui en consultation seule) : sur la ligne Paie, aucun fichier pour le mois → « Importer le fichier de paie » ; un fichier existe, quelle que soit son origine → « Remplacer le fichier » (avec « Contrôler la paie » s'il attend) ; l'ancien fichier reste en place jusqu'au contrôle du nouveau. Lecture en cours dans le bouton, lecture en cours dans le bouton, avis au-dessus du tableau (réussi, format refusé, mois différent du nom avec « Importer pour <mois> » / « Annuler »), volet « Historique des fichiers de paie ». Réutiliser `envoyerFichier` (`api/saisie.ts`) et `ChoixFichier` (registre §5 bis).

## Hors de cette étape
- Deux fichiers pour un même mois (fusionner, remplacer ou ignorer) : plus tard (le serveur détecte déjà le « second fichier » du dossier).
- Écran « Contrôler la paie » (anomalies, corrections, intégration) : 9a-3.
