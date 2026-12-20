# Registre : audit du commit 3d8d5c0 (40-dq, « Contrôler la paie », réponses G3 à G5)

Passe 1 : auditeur, verdict non conforme. Corrections : 40-dr.

| N° | Lieu | Classe | Correction | Statut |
|---|---|---|---|---|
| 1 | `ControlePaie.tsx` appliquer/annuler | Annulation qui déborde sur le travail d'autrui | `POST /imports/{lot}/decisions` renvoie `ordres` (n° du journal créés par l'appel, rattachement exclu) ; le front les range dans `Fait` ; une seule réponse ou annulation à la fois (`bloque`) ; tests `test_decisions_renvoient_leurs_ordres…`, `test_rattachement_hors_des_ordres_annulables` | corrigé |
| 2 | `ControlePaie.tsx` annuler | Résultat appliqué au mauvais lot | `lot` rangé dans `Fait` et `ADefaire` ; résultat ignoré si le lot affiché a changé pendant l'attente (`vue.current.lot`) | corrigé |
| 3 | `reponsesControle.ts` `pret` | Valeur hors liste acceptée | `pret` exige une valeur de `champ.options` ; test « valeur par défaut absente de la liste » | corrigé |
| 4 | `PointRegle` | État sans affichage (erreur d'Annuler) | erreur affichée sous la ligne réglée ; chaque ordre annulé retiré (`defaireOrdres` renvoie le reste) | corrigé |
| 5 | `ControlePaie.tsx` appliquer, `catch` | Écran non relu après échec | points et journal relus (`invalidateQueries ['saisie']`) avant d'afficher l'erreur | corrigé |
| 6 | `ControlePaie.tsx` appliquer | Réponse enregistrée sans issue | point resté à régler ou relecture échouée : message distinct + « Défaire la réponse » (réponses annulables) ; pas de ligne verte si la relecture a échoué | corrigé |
| 7 | `reponsesControle.ts` saisie | Saisie non validée | `montantSaisiValide` = règle serveur `regles.RE_NOMBRE` ; message « Montant illisible » ; test | corrigé |
| 9 | `reponsesControle.test.ts` | Tests manquants | défaut hors liste, MONTANT_NEGATIF, OUBLI_SIGNALE, POSTE_NOUVEAU, MUTATION sans avant, facteurs multi-lignes, service sans département, décimales longues | corrigé |
| 17 | `reponsesControle.ts` | Unité absente | « FCFA » dans les résultats et le libellé « Prendre … FCFA » (maquette l.2657) | corrigé |
| m1 | `reponsesControle.ts` l.5, l.152 | Renvoi de section faux | « étude §3 » → §4 (grep « étude §3 » : 0) | corrigé |
| m2 | `docs/DECISIONS.md` | Règle sans trace | portée « Bloque la publication… » et annulation par `ordres` notées le 20/12 | corrigé |
| m3 | `ControlePaie.tsx` | Retour forcé au groupe | après l'attente, `setChoix` et le focus seulement si le groupe affiché n'a pas changé (`vue.current.g`) | corrigé |
| m4 | `reponsesControle.ts` l.82 | Libellé incomplet | « Créer cet emploi, dans l’activité » | corrigé |
| m5 | `reponsesControle.ts` l.93 | Colonne codée en dur | `{ [a.colonne ?? 'Poste']: v }` | corrigé |
| m6 | `ControlePaie.tsx` listes | État sans affichage (listes illisibles) | `listesKo` : « Liste illisible pour l’instant » ; liste vide : « ajoutez-la dans Paramétrage » | corrigé |
| 12-14, 20 | — | — | texte non repris dans la passation (« revoir après le bloquant 1 ») | à revoir à la contre-revue |

Différés (hors plan, PASSATION.md) : absents par salarié et « Tout confirmer », points réglés persistants après rechargement, extrait sans « Voir toutes les colonnes », montants bruts de l'extrait.
