import { describe, expect, it } from 'vitest'
import type { AnomalieLot } from '../../api/saisie'
import { groupesDuControle, type PointControle } from './regroupementControle'
import { montantExact } from '../../lib/format'
import { pret, reponsesDuPoint, RETENU, CE_FICHIER, type Listes } from './reponsesControle'

const ano = (x: Partial<AnomalieLot>): AnomalieLot => ({
  ligne: null, colonne: null, code: 'X', gravite: 'avertissement', valeur: null, message: 'm', groupe: 'erreurs',
  nature: null, cle: 'X', attente: null, ...x,
})
const L: Listes = { sites: ['Douala', 'Yaoundé'], services: ['Commerce VN'], postes: ['Vendeur', 'Comptable'], activites: ['Front office', 'Back Office'], contrats: ['CDI', 'CDD'] }
/** Le point unique formé par ces anomalies (même clé). */
const point = (anos: Partial<AnomalieLot>[]): PointControle =>
  groupesDuControle(anos.map((a) => ano({ cle: 'K', ...a }))).flatMap((g) => g.points)[0]
const rep = (p: PointControle, id: string) => reponsesDuPoint(p, L)!.find((r) => r.id === id)!

describe('valeurs inconnues', () => {
  const site = point([{ groupe: 'referentiels', code: 'REFERENTIEL_INCONNU', gravite: 'bloquant', ligne: 40, colonne: 'Site', valeur: 'Kribi',
    proposition: { lignes: [40, 41], proche: 'Douala' } }])

  it('site : créer (type obligatoire), même site que (proche proposé), retirer', () => {
    const r = reponsesDuPoint(site, L)!
    expect(r.map((x) => [x.id, x.portee])).toEqual([['cre', RETENU], ['rat', RETENU], ['ret', 'Elles ne seront pas intégrées']])
    expect(pret(r[0], '')).toBe(false)
    expect(r[0].fait('agence')).toBe('Le site « Kribi » sera créé (agence).')
    expect(r[0].decisions('agence').ajouts).toEqual([{ dimension: 'site', valeur: 'Kribi', type_site: 'agence' }])
    expect(r[1].champ).toMatchObject({ defaut: 'Douala' })
    expect(r[1].annulable).toBe(false)
    expect(r[1].decisions('Douala')).toMatchObject({ alias: [{ dimension: 'site', valeur: 'Kribi', cible: 'Douala' }],
      lignes: { 40: { Site: 'Douala' }, 41: { Site: 'Douala' } } })
    expect(r[2].decisions('').retirees).toEqual([40, 41])
  })

  it('emploi sans activité : activité proposée, remplacement pour ce fichier', () => {
    const p = point([{ groupe: 'referentiels', code: 'POSTE_SANS_ACTIVITE', gravite: 'bloquant', ligne: 7, colonne: 'Poste', valeur: 'Caissier',
      proposition: { activite: { valeur: 'Front office', part: 0.8, departement: null, sur: true } } }])
    const act = rep(p, 'act')
    expect(act.champ).toMatchObject({ defaut: 'Front office' })
    expect(act.decisions('Front office').ajouts).toEqual([{ dimension: 'poste', valeur: 'Caissier', type_site: null, activite: 'Front office' }])
    expect(rep(p, 'rem')).toMatchObject({ portee: CE_FICHIER })
    expect(rep(p, 'rem').decisions('Vendeur').lignes).toEqual({ 7: { Poste: 'Vendeur' } })
  })

  it('service : département du fichier nouveau, créé à l’intégration', () => {
    const p = point([{ groupe: 'referentiels', code: 'REFERENTIEL_INCONNU', gravite: 'bloquant', ligne: 3, colonne: 'Service', valeur: 'SAV',
      proposition: { departements: ['Commercial'], departement_nouveau: 'Après-vente' } }])
    const cre = rep(p, 'cre')
    expect(cre.decisions('Après-vente').ajouts[0]).toMatchObject({ departement: 'Après-vente', departement_nouveau: true })
    expect(cre.decisions('Commercial').ajouts[0]).toMatchObject({ departement: 'Commercial' })
    expect(cre.decisions('Commercial').ajouts[0]).not.toHaveProperty('departement_nouveau')
  })
})

describe('mouvements', () => {
  it('absents groupés : départ (clé « |matricule ») ou oubli (« !|matricule »)', () => {
    const p = point([
      { groupe: 'mouvements', code: 'ABSENT', colonne: 'EMP014', valeur: 'décembre 2026', nom: 'Fouda Paul' },
      { groupe: 'mouvements', code: 'ABSENT', colonne: 'EMP020', valeur: 'décembre 2026' },
    ])
    expect(rep(p, 'parti').lib).toBe('Ces 2 salariés ont quitté l’entreprise')
    expect(rep(p, 'parti').decisions('').ignores).toEqual(['|EMP014', '|EMP020'])
    expect(rep(p, 'oubli').decisions('').ignores).toEqual(['!|EMP014', '!|EMP020'])
  })

  it('mutation : confirmer, ou garder la valeur d’avant sur chaque ligne', () => {
    const msg = 'Le service de Abena Inès passe de « Commerce VN » (novembre 2026) à « Commerce pièces » (décembre 2026) : mutation ou erreur ?'
    const p = point([{ groupe: 'mouvements', code: 'MUTATION', ligne: 11, colonne: 'Service', valeur: 'Commerce pièces', message: msg, nom: 'Abena Inès',
      proposition: { mois: 'décembre 2026' } }])
    expect(rep(p, 'ok').lib).toBe('Confirmer ce changement à partir de décembre 2026')
    expect(rep(p, 'ok').decisions('').ignores).toEqual(['11|Service'])
    expect(rep(p, 'non').lib).toBe('C’est une erreur : garder « Commerce VN »')
    expect(rep(p, 'non').decisions('').lignes).toEqual({ 11: { Service: 'Commerce VN' } })
  })

  it('entrées : une seule réponse pour toutes', () => {
    const p = point([
      { groupe: 'mouvements', code: 'ENTREE', ligne: 5, colonne: 'Mouvement', valeur: 'décembre 2026' },
      { groupe: 'mouvements', code: 'ENTREE', ligne: 9, colonne: 'Mouvement', valeur: 'décembre 2026' },
    ])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['ok'])
    expect(rep(p, 'ok').decisions('').ignores).toEqual(['5|Mouvement', '9|Mouvement'])
  })
})

describe('montants', () => {
  it('montant ×10 sur une ligne : juste, valeur proposée, ou saisie', () => {
    const p = point([{ groupe: 'montants', code: 'MONTANT_X10', ligne: 23, colonne: 'Brut Réel', valeur: '4 200 000', nom: 'Zang Jules',
      proposition: { corrections: [{ valeur: '420000', libelle: 'Corriger en 420 000' }] } }])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['juste', 'prop', 'cor'])
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 23: { 'Brut Réel': '420000' } })
    expect(pret(rep(p, 'cor'), ' ')).toBe(false)
    expect(rep(p, 'cor').decisions(' 412000 ').lignes).toEqual({ 23: { 'Brut Réel': '412000' } })
  })

  it('plusieurs lignes : pas de saisie unique, chaque ligne reçoit sa valeur proposée', () => {
    const p = point([
      { groupe: 'montants', code: 'BRUT_REEL_ECART', ligne: 2, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '100', libelle: '' }] } },
      { groupe: 'montants', code: 'BRUT_REEL_ECART', ligne: 8, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '250.5', libelle: '' }] } },
    ])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['prop', 'juste'])
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 2: { 'Brut Réel': '100' }, 8: { 'Brut Réel': '250.5' } })
  })

  it('ligne sans montant : confirmer ou retirer', () => {
    const p = point([{ groupe: 'montants', code: 'LIGNE_SANS_MONTANT', ligne: 131, colonne: 'Salaire brut garanti' }])
    expect(rep(p, 'sans').decisions('').ignores).toEqual(['131|Salaire brut garanti'])
    expect(rep(p, 'ret').decisions('').retirees).toEqual([131])
  })
})

it('groupes 1, 2 et 6 : pas encore de réponse', () => {
  expect(reponsesDuPoint(point([{ groupe: 'erreurs', code: 'NON_NUMERIQUE', ligne: 1, colonne: 'Brut Réel' }]), L)).toBeNull()
})

describe('cas limites', () => {
  it('valeur par défaut absente de la liste : pas prête, une valeur de la liste l’est', () => {
    const p = point([{ groupe: 'referentiels', code: 'POSTE_SANS_ACTIVITE', gravite: 'bloquant', ligne: 7, colonne: 'Poste', valeur: 'Caissier',
      proposition: { proche: 'Caissière' } }])
    const rem = rep(p, 'rem')
    expect(rem.champ).toMatchObject({ defaut: 'Caissière' })
    expect(pret(rem, 'Caissière')).toBe(false)
    expect(pret(rem, 'Vendeur')).toBe(true)
    expect(pret(rep(p, 'act'), 'Inconnue')).toBe(false)
  })

  it('emploi nouveau : créer dans une activité, ou même emploi que (retenu, se défait dans Paramétrage)', () => {
    const p = point([{ groupe: 'referentiels', code: 'POSTE_NOUVEAU', gravite: 'bloquant', ligne: 4, colonne: 'Poste', valeur: 'Conseiller',
      proposition: { proche: 'Comptable' } }])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['act', 'rat', 'ret'])
    expect(rep(p, 'act').lib).toBe('Créer cet emploi, dans l’activité')
    expect(rep(p, 'act').fait('Back Office')).toBe('L’emploi « Conseiller » sera créé, classé en Back Office.')
    expect(rep(p, 'rat')).toMatchObject({ annulable: false, champ: { defaut: 'Comptable' } })
  })

  it('service sans département connu : créé sans champ, département vide', () => {
    const p = point([{ groupe: 'referentiels', code: 'REFERENTIEL_INCONNU', gravite: 'bloquant', ligne: 3, colonne: 'Service', valeur: 'SAV' }])
    const cre = rep(p, 'cre')
    expect(cre.champ).toBeUndefined()
    expect(pret(cre, '')).toBe(true)
    expect(cre.fait('')).toBe('Le service « SAV » sera créé.')
    expect(cre.decisions('').ajouts).toEqual([{ dimension: 'service', valeur: 'SAV', type_site: null, departement: null }])
  })

  it('oubli signalé : confirmer finalement le départ (clé « |matricule »)', () => {
    const p = point([{ groupe: 'mouvements', code: 'OUBLI_SIGNALE', gravite: 'bloquant', colonne: 'EMP014', valeur: 'décembre 2026', nom: 'Fouda Paul' }])
    expect(reponsesDuPoint(p, L)!.map((r) => [r.id, r.lib])).toEqual([['parti', 'Confirmer finalement son départ'], ['depot', 'Déposer le fichier complet']])
    // R2 : la réponse se donne sur « Renseigner des données », rien n'est envoyé d'ici.
    expect(rep(p, 'depot')).toMatchObject({ ailleurs: true, annulable: false })
    expect(rep(p, 'depot').decisions('')).toEqual({ lignes: {}, ajouts: [], retirees: [], ignores: [], alias: [] })
    expect(rep(p, 'parti').decisions('').ignores).toEqual(['|EMP014'])
    expect(rep(p, 'parti').fait('')).toBe('Le départ de Fouda Paul sera enregistré en décembre 2026.')
  })

  it('mutation sans valeur d’avant lisible : confirmer seulement', () => {
    const p = point([{ groupe: 'mouvements', code: 'MUTATION', ligne: 11, colonne: 'Service', valeur: 'Commerce pièces', message: 'Changement de service.' }])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['ok'])
    expect(rep(p, 'ok').lib).toBe('Confirmer ce changement')
  })

  it('montant négatif : régularisation ou signe corrigé', () => {
    const p = point([{ groupe: 'montants', code: 'MONTANT_NEGATIF', ligne: 6, colonne: 'Prime', valeur: '-15000', nom: 'Eto Marc',
      proposition: { corrections: [{ valeur: '15000', libelle: '' }] } }])
    expect(reponsesDuPoint(p, L)!.map((r) => [r.id, r.lib])).toEqual([['juste', 'C’est une régularisation'], ['prop', 'Corriger le signe']])
    expect(rep(p, 'juste').decisions('').ignores).toEqual(['6|Prime'])
    expect(rep(p, 'prop').fait('')).toBe(`Le montant « Prime » de Eto Marc sera ${montantExact('15000')} FCFA dans ce fichier.`)
  })

  it('facteur sur plusieurs lignes : juste ou proposé, sans saisie', () => {
    const p = point([
      { groupe: 'montants', code: 'MONTANT_DIV10', ligne: 2, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '420000', libelle: '' }] } },
      { groupe: 'montants', code: 'MONTANT_DIV10', ligne: 5, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '380000', libelle: '' }] } },
    ])
    expect(reponsesDuPoint(p, L)!.map((r) => [r.id, r.lib])).toEqual([['juste', 'Les montants sont justes'], ['prop', 'Prendre le montant proposé sur chaque ligne']])
  })

  it('montant saisi : lisible comme un nombre, décimales longues gardées telles quelles, FCFA dans le résultat', () => {
    const p = point([{ groupe: 'montants', code: 'MONTANT_X10', ligne: 23, colonne: 'Brut Réel', nom: 'Zang Jules',
      proposition: { corrections: [{ valeur: '420000.123456789012345', libelle: '' }] } }])
    const cor = rep(p, 'cor')
    for (const v of ['412000', '412 000', '412 000,5', '-12,25', '1.123456789012345']) expect(pret(cor, v)).toBe(true)
    for (const v of ['4l2 000', '412,', '1,2.3', '12 34']) expect(pret(cor, v)).toBe(false)
    expect(cor.fait('412 000')).toBe('Le montant « Brut Réel » de Zang Jules sera 412 000 FCFA dans ce fichier.')
    expect(rep(p, 'prop').decisions('').lignes).toEqual({ 23: { 'Brut Réel': '420000.123456789012345' } })
  })

  it('type de contrat inconnu : créer, même type que (liste des contrats), retirer', () => {
    const p = point([{ groupe: 'referentiels', code: 'REFERENTIEL_INCONNU', gravite: 'bloquant', ligne: 9, colonne: 'Type Contrat', valeur: 'C.D.I',
      proposition: { proche: 'CDI' } }])
    expect(reponsesDuPoint(p, L)!.map((r) => r.id)).toEqual(['cre', 'rat', 'ret'])
    const rat = rep(p, 'rat')
    expect(rat.lib).toBe('C’est le même type de contrat que')
    expect(rat.champ).toMatchObject({ defaut: 'CDI', options: [{ valeur: 'CDI', lib: 'CDI' }, { valeur: 'CDD', lib: 'CDD' }] })
    expect(rat.decisions('CDI')).toMatchObject({ alias: [{ dimension: 'type_contrat', valeur: 'C.D.I', cible: 'CDI' }], lignes: { 9: { 'Type Contrat': 'CDI' } } })
    expect(rat.fait('CDI')).toBe('« C.D.I » sera lu comme le type de contrat « CDI ».')
  })

  it('montant juste : les anomalies sans ligne du point sont acceptées aussi', () => {
    const p = point([
      { groupe: 'montants', code: 'BRUT_REEL_ECART', ligne: 4, colonne: 'Brut Réel' },
      { groupe: 'montants', code: 'BRUT_REEL_ECART', ligne: null, colonne: 'Brut Réel' },
    ])
    expect(rep(p, 'juste').decisions('').ignores).toEqual(['4|Brut Réel', '|Brut Réel'])
  })

  it('montant saisi avec espaces insécables : envoyé avec des espaces simples', () => {
    const p = point([{ groupe: 'montants', code: 'MONTANT_X10', ligne: 23, colonne: 'Brut Réel', proposition: { corrections: [{ valeur: '1', libelle: '' }] } }])
    const cor = rep(p, 'cor')
    for (const v of ['412 000', '412 000,5']) expect(pret(cor, v)).toBe(true)
    expect(cor.decisions(' 412 000 ').lignes).toEqual({ 23: { 'Brut Réel': '412 000' } })
  })
})
