import { describe, expect, it } from 'vitest'
import type { AnomalieLot } from '../../api/saisie'
import { groupesDuControle, type PointControle } from './regroupementControle'
import { pret, reponsesDuPoint, RETENU, CE_FICHIER, type Listes } from './reponsesControle'

const ano = (x: Partial<AnomalieLot>): AnomalieLot => ({
  ligne: null, colonne: null, code: 'X', gravite: 'avertissement', valeur: null, message: 'm', groupe: 'erreurs',
  nature: null, cle: 'X', attente: null, ...x,
})
const L: Listes = { sites: ['Douala', 'Yaoundé'], services: ['Commerce VN'], postes: ['Vendeur', 'Comptable'], activites: ['Front office', 'Back Office'] }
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
