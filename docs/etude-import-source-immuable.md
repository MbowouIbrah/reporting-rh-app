# Étude : fichier source immuable, dossier de dépôt toujours vide

Date : 2026-12-08. Statut : validée le 2026-12-10 ; tranche 1 livrée (décisions dans `DECISIONS.md`).

## 1. Besoin

- Le dossier de dépôt (surveillé) reste **vide** : chaque fichier déposé en est retiré dès sa réception.
- Le fichier reçu est rangé dans un emplacement sécurisé et **ne change plus jamais**.
- Il ne sert qu'une fois : on le lit, tout est enregistré en base.
- Chaque choix de l'utilisateur est enregistré comme une **modification** (historique) ; on peut reconstruire n'importe quelle version à partir de l'original + des modifications.

## 2. Ce que fait l'application aujourd'hui

| Point | Aujourd'hui | Problème |
|---|---|---|
| Dossier de dépôt | Les fichiers restent dans le dossier ; la liste « fichiers du dossier » les montre avec leur état. | Le dossier se remplit, les utilisateurs voient d'anciens fichiers, risque de redéposer ou de supprimer le mauvais. |
| Fichier original | Seule l'empreinte (`sha256`) et le chemin sont gardés. Les décisions sur le fichier entier (`dossier.decider`) **relisent le fichier dans le dossier**. | Si quelqu'un déplace ou supprime le fichier, le lot ne peut plus être repris. L'original n'est pas conservé. |
| Données lues | `lot.feuille` (JSON) contient les lignes lues, **réécrites à chaque correction**. | La version lue d'origine est perdue après la 1re correction. |
| Choix de l'utilisateur | Journal d'audit (`import_correction`, `import_ignore`, …) avec avant/après, mais une partie des choix vit seulement dans `lot.feuille` (lignes ignorées, mouvements, ajouts). | Le journal ne suffit pas à rejouer exactement l'état ; il sert à compter, pas à reconstruire. |

## 3. Pratiques recommandées pour ce type de flux

1. **Zone de dépôt / zone de stockage séparées** (« landing » puis « raw zone ») : le dépôt n'est qu'un guichet ; rien n'y est conservé.
2. **Original immuable et adressé par son contenu** : le fichier est identifié par son empreinte SHA-256 ; un même contenu n'est stocké qu'une fois (dépôt en double = reconnu, sans copie).
3. **Déplacement sûr** : copier → vérifier l'empreinte → enregistrer en base → seulement alors retirer du dépôt. Une panne au milieu ne perd jamais le fichier et l'opération peut être relancée sans effet de bord (idempotente).
4. **Historique en ajout seul** (« event log ») : chaque choix est une ligne nouvelle, jamais modifiée ni supprimée ; une annulation est une nouvelle ligne qui annule la précédente.
5. **État courant = original lu + rejeu des modifications**. L'état calculé peut être gardé en cache pour l'affichage, mais il est toujours reconstructible.
6. **Traçabilité jusqu'au résultat** : les données intégrées gardent le lot et le numéro de la dernière modification appliquée.

## 4. Workflow recommandé

```
Dossier de dépôt  ──(1) réception──▶  Coffre (base)  ──(2) lecture──▶  Version 0
   (toujours vide)                    original figé                    lignes lues
                                                                          │
                                          (3) choix de l'utilisateur  ◀───┘
                                          = modifications n°1, 2, 3…
                                                                          │
                                          (4) intégration ◀── version N ──┘
```

### Étape 1 : réception (automatique)
1. Le fichier apparaît dans le dépôt ; on attend qu'il soit complet (taille stable, fichier non verrouillé par Excel).
2. Contrôles d'entrée : extension (.csv seul, l'export de paie ; le classeur .xlsx reste accepté en envoi manuel), taille maximale. Fichiers système de Windows (`Thumbs.db`, `desktop.ini`) ignorés. Hors règle → déplacé dans `refusés/` ; les administrateurs sont prévenus dans l'application, et par e-mail ceux qui l'ont activé (si l'envoi d'e-mails est configuré) ; le dépôt reste vide.
3. Empreinte SHA-256 calculée.
4. **Coffre** : l'original est enregistré dans une table `fichier_source` (contenu binaire, empreinte, nom d'origine, taille, date, qui/quoi l'a déposé). La table refuse toute modification et toute suppression (règle au niveau de la base : déclencheurs sur UPDATE, DELETE et, sous Postgres, TRUNCATE). Même empreinte déjà présente → pas de nouvelle copie, on rattache à l'existante.
5. Une fois l'enregistrement validé en base (transaction terminée), le fichier est **retiré du dépôt**.
6. Si le fichier ne peut pas être retiré (ouvert dans Excel) : nouvel essai plus tard ; il reste marqué « reçu » pour ne pas être traité deux fois.

Pourquoi la base plutôt qu'un dossier « sécurisé » sur disque : les fichiers de paie font quelques Mo ; en base ils sont sauvegardés avec le reste, protégés par les mêmes droits, et la réception est une seule transaction (pas de fichier orphelin ni de ligne sans fichier). Un dossier d'archive reste possible en option si le client veut aussi une copie disque.

### Étape 2 : lecture (une seule fois)
- L'original est lu une fois ; le résultat (en-têtes + lignes) est enregistré comme **version 0**, figée.
- Les contrôles (anomalies) sont calculés sur l'état courant.
- Les reprises (« Lire quand même », changement de mois) relisent depuis le coffre, jamais depuis le dépôt.

### Étape 3 : choix de l'utilisateur = modifications
Table `import_modification` en ajout seul : lot, numéro d'ordre, type, données, auteur, date, et le cas échéant le numéro de la modification qu'elle annule.

Types couverts (tout ce qui change le résultat) : correction de cellule, ligne retirée, point ignoré/confirmé, mouvement confirmé (sortie, oubli…), valeur ajoutée au référentiel, mois confirmé, décision sur le fichier entier.

- État courant = version 0 + rejeu des modifications non annulées, dans l'ordre.
- `lot.feuille` devient un simple cache de cet état (recalculable à tout moment).
- « Annuler » ajoute une modification d'annulation ; rien n'est effacé.
- Le compteur « N modifications enregistrées » et la reprise d'un contrôle interrompu lisent cette table.

### Étape 4 : intégration
- On intègre la version courante ; le lot garde le numéro de la dernière modification incluse.
- Le rapport d'anomalies peut montrer : valeur d'origine → valeur retenue, par qui, quand.

## 5. Conséquences à l'écran

- « Fichiers du dossier de paie » (Renseigner) devient **« Fichiers reçus »** : la liste vient de la base, plus du dossier.
- Un fichier déposé disparaît du dossier en quelques secondes ; l'utilisateur le retrouve dans l'application.
- L'import manuel (bouton Importer) suit le même chemin : coffre → version 0 → modifications.
- Option : « Télécharger l'original » sur un lot (copie conforme, empreinte vérifiée).

## 6. Cas limites

| Cas | Traitement |
|---|---|
| Fichier en cours de copie | Attente de stabilité (existant) avant toute lecture. Limite : une copie qui marque une pause de plus d'une seconde peut passer ce contrôle ; la copie partielle est alors rangée au coffre (elle y reste, immuable) et analysée comme un fichier ordinaire (rien n'est publié sans validation de l'administrateur) ; le fichier complet, de contenu différent, est reçu au passage suivant et devient le second fichier du mois. L'outil de la paie doit écrire sous un nom temporaire (`.tmp`, `.part`) puis renommer. |
| Fichier ouvert dans Excel (verrou Windows) | Enregistré au coffre, retrait du dépôt réessayé ; jamais traité deux fois, et pas de notification « Fichier déjà reçu » quand le retrait réussit enfin. |
| Fichier réécrit sur place pendant le retrait | Le fichier est renommé avant suppression et son empreinte recontrôlée : un contenu nouveau reprend sa place et est reçu au passage suivant. |
| Deux fichiers déposés ensemble | Le premier avis reçoit tout le dépôt et analyse tous les fichiers reçus, par mois croissant. |
| « Analyser maintenant » pendant l'analyse automatique du même fichier | Verrou du fichier : un seul lot créé. |
| Même fichier déposé deux fois (même sous un autre nom, ou déjà envoyé à la main) | Reconnu par l'empreinte ; retiré du dépôt ; notification aux administrateurs « Fichier déjà reçu » (premier nom, date de réception). |
| Même nom, contenu différent | Deux originaux distincts (identifiés par l'empreinte, pas par le nom). |
| Panne pendant la réception | Le retrait n'a lieu qu'après l'enregistrement : au pire le fichier est encore dans le dépôt et sera reconnu au passage suivant. |
| Fichier refusé (format, taille) | Déplacé dans `refusés/`, administrateurs prévenus. |
| Fichiers déjà présents dans le dossier aujourd'hui | Migration : reçus au coffre au premier passage, puis retirés ; lots existants rattachés par empreinte. |

## 7. Découpage proposé (tranches testables)

1. **Coffre + réception** : table `fichier_source` (immuable), réception depuis le dépôt et depuis l'import manuel, retrait du dépôt, dossier `refusés/`, reprises lues depuis le coffre. Liste « Fichiers reçus ».
2. **Version 0 + journal des modifications** : table `import_modification`, rejeu, `lot.feuille` en cache ; toutes les actions actuelles passent par le journal ; annulation par ajout.
3. **Traçabilité** : numéro de version à l'intégration, « valeur d'origine → retenue » dans le rapport, téléchargement de l'original.

## 8. Points à trancher

- Durée de conservation des originaux (règle du client sur les données de paie).
- Copie disque en plus de la base : oui / non (recommandation : non, base seule).
