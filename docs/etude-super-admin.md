# Étude : compte « Super administrateur » (consultation totale)

## Besoin
Un compte qui gère les comptes et les droits, voit toutes les données (noms, CA et marge, anomalies, historique des imports, paramétrage) et ouvre toutes les pages, sans pouvoir modifier aucune donnée : ni import, ni correction d'anomalie, ni saisie, ni paramétrage. Les autres comptes ne changent pas ; l'administrateur RH garde la gestion des comptes (décision du 10/12).

## Existant
- Les droits ne sont plus des rôles figés : catalogue de permissions (`backend/app/security/policy.py`, `CATALOGUE`), chacune ouvrant des actions (`import:read`, `saisie:write`…), attribuées par compte ; modèles de départ dans `MODELES` (Administrateur RH, Lecteur global, Lecteur de périmètre), copiés dans `frontend/src/lib/droits.ts`.
- Lecture et écriture sont liées : « Importer la paie » ouvre `import:read` et `import:write`, « Corriger les données » n'a pas de lecture propre. 12 routes de lecture (`GET`) exigent une action d'écriture (`donnees.py`, `imports.py`, `parametrage.py`, `salaries.py`).
- Côté écran, les pages d'administration et leurs entrées de menu sont ouvertes par une action d'écriture (`App.tsx`, `EnteteAdmin.tsx`).
- Garde-fou existant : on ne peut pas se retirer soi-même la gestion des comptes (`admin.py:261`). Rien n'empêche de s'accorder soi-même une permission.

## Options
| Option | Pour | Contre |
|---|---|---|
| A. Rôle à part, testé en dur (`if super_admin`) dans les routes | Rapide à écrire | Contourne le catalogue ; chaque nouvelle route devra y penser ; deux systèmes de droits |
| B. Permission « Tout consulter » dans le catalogue + actions de lecture séparées (`saisie:read`, `referentiel:read`) + modèle « Super administrateur » | Un seul système ; refus par défaut conservé ; la lecture devient accordable à d'autres comptes plus tard sans développement | Les 12 routes de lecture et les écrans doivent distinguer lecture et écriture |

**Choix : B.**

## Conception
- Catalogue : actions `saisie:read` (ajoutée à « Corriger les données ») et `referentiel:read` (ajoutée à « Gérer les sites… ») ; nouvelle permission `consultation`, « Tout consulter sans modifier » : `import:read`, `saisie:read`, `referentiel:read`, exige l'accès à toutes les données.
- Modèle `super` : « Super administrateur », toutes les données, permissions `consultation`, `nominatif`, `marge`, `comptes`, `journal`.
- Les 12 routes de lecture passent à l'action de lecture correspondante ; toute écriture garde son action d'écriture (403 pour le super administrateur).
- Garde-fou : un compte ne peut plus modifier ses propres permissions ni ses données visibles (sinon le super administrateur pourrait s'accorder l'import). L'administrateur RH n'y perd rien : il a déjà tout.
- Écrans : pages et menu ouverts par l'action de lecture ; chaque commande d'écriture (Modifier, Ajouter, Intégrer, Corriger, Annuler, Enregistrer, Envoyer un fichier…) n'apparaît qu'avec l'action d'écriture. Un bandeau discret « Consultation seule » sur les pages d'administration explique l'absence de ces commandes.

## Impacts
- Données : aucune migration (permissions stockées comme texte libre par compte).
- Sécurité : le serveur reste l'autorité ; tests : chaque route d'écriture renvoie 403 au super administrateur, chaque route de lecture 200.
- Documentation : `P0_CADRAGE.md` §2 et `DECISIONS.md`.

## Risques
- Une commande d'écriture oubliée à l'écran : le serveur la refuse (403), mais l'écran serait trompeur. Parade : e2e qui parcourt toutes les pages d'administration avec un super administrateur et vérifie l'absence de commandes d'écriture.
