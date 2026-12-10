import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import * as saisie from '../../../api/saisie'
import type { AnomalieLot } from '../../../api/saisie'
import PointsAttention, { cle, repartir, type Plan } from './PointsAttention'
import { complementSur, departementVoisin, montantLisible, optionSure, oublier } from './CartesAnomalie'

const LOT = { id: 7, statut: 'pret' } as saisie.Lot
const envoi = (d: Partial<saisie.Decisions>): saisie.Decisions => ({ lignes: {}, ajouts: [], retirees: [], ignores: [], alias: [], ...d })

const ligne = (n: number) => ({
  ligne: n, annee: 2026, mois: 8, matricule: `EMP0${n}`, nom: 'John Doe', poste: 'Vendeur', type_contrat: null,
  activite: 'VN', site: 'Kribi', service: 'SAV PL', montants: {},
  brut: { 'ANNÉE': '2026', MOIS: 'Août', MATRICULE: `EMP0${n}`, Noms: 'John Doe', 'Type Contrat': '', Site: 'Kribi', Service: '' },
  choix: { Site: ['Douala', 'Yaoundé'], 'Type Contrat': ['CDD', 'CDI'], Service: ['Autofast', 'Pneumatique'] },
})

function point(code: string, n: number, colonne: string, extra: Partial<AnomalieLot> = {}): AnomalieLot {
  return { ligne: n, colonne, code, gravite: 'bloquant', valeur: null, message: `Message ligne ${n}`, matricule: `EMP0${n}`, nom: 'John Doe', ...extra }
}

/** La vérification renvoie les points restants ; rien n'est enregistré avant « Enregistrer ». */
function serveur(restants: AnomalieLot[] = []) {
  vi.spyOn(saisie, 'lireLigne').mockImplementation(async (_lot, n) => ligne(n))
  return {
    simuler: vi.spyOn(saisie, 'simulerDecisions').mockResolvedValue({ anomalies: restants }),
    appliquer: vi.spyOn(saisie, 'appliquerDecisions').mockResolvedValue(LOT),
  }
}

function controle(anomalies: AnomalieLot[]) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PointsAttention disposition="groupes" lotId={7} afficherLigne ouvert={repartir(anomalies)[0].id} onOuvrir={() => {}} anomalies={anomalies} />
    </QueryClientProvider>,
  )
}

afterEach(() => vi.restoreAllMocks())

/** Un seul point ouvert à la fois : ouvre celui-ci s'il est fermé. */
function ouvrir(carte: HTMLElement) {
  const resume = carte.querySelector<HTMLButtonElement>('button.pb-resume')!
  if (resume.getAttribute('aria-expanded') !== 'true') fireEvent.click(resume)
  return carte
}

/** Ligne verte d'un point réglé (texte du journal). */
const regle = (texte: RegExp | string) => screen.getByText(texte).closest<HTMLElement>('.pb-ligne.regle')!

test("carte : phrase, extrait, solution recommandée cochée ; « Appliquer » la sort, « Annuler » la rend, « Enregistrer » envoie", async () => {
  const p = point('VALEUR_MANQUANTE', 40, 'Type Contrat', { proposition: { valeur: 'CDD', periode: 'juillet 2026' } })
  const { appliquer } = serveur()
  controle([p])
  const carte = screen.getByRole('article', { name: /Type Contrat non renseigné/ })
  expect(within(carte).getByText('Message ligne 40')).toBeInTheDocument()
  expect(await within(carte).findByRole('table', { name: 'Ligne 40 du fichier' })).toBeInTheDocument()
  const reco = within(carte).getByRole('radio', { name: /Reprendre la valeur de juillet 2026 \(CDD\)/ })
  expect(reco).toBeChecked()
  expect(within(carte).getByRole('radio', { name: /Retirer cette ligne de l’import/ })).not.toBeChecked()
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  expect(screen.queryByRole('article', { name: /non renseigné/ })).toBeNull()
  // Ligne verte du point réglé ; « Annuler » : la carte revient.
  const fait = regle(/Type Contrat non renseigné.* : Reprendre la valeur de juillet 2026 \(CDD\)/)
  fireEvent.click(within(fait).getByRole('button', { name: 'Annuler' }))
  expect(await screen.findByRole('article', { name: /non renseigné/ })).toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('article', { name: /non renseigné/ })).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { 'Type Contrat': 'CDD' } } })))
})

test('contrôle quitté puis rouvert (autre fichier reçu, « Garder ») : les choix non enregistrés sont repris', async () => {
  const p = point('VALEUR_MANQUANTE', 40, 'Type Contrat', { proposition: { valeur: 'CDD', periode: 'juillet 2026' } })
  const { appliquer } = serveur()
  controle([p])
  const carte = screen.getByRole('article', { name: /Type Contrat non renseigné/ })
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  cleanup()
  controle([p])
  expect(regle(/Type Contrat non renseigné.* : Reprendre la valeur de juillet 2026 \(CDD\)/)).toBeInTheDocument()
  expect(screen.queryByRole('article', { name: /non renseigné/ })).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { 'Type Contrat': 'CDD' } } })))
  // Enregistré : plus rien à reprendre.
  cleanup()
  controle([p])
  expect(screen.getByRole('article', { name: /Type Contrat non renseigné/ })).toBeInTheDocument()
})

test('sans proposition : rien de coché, Appliquer inactif ; Remplacer par pose la valeur choisie', async () => {
  const { appliquer } = serveur()
  controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat')])
  const carte = screen.getByRole('article', { name: /non renseigné/ })
  // Sans proposition : rien de coché, Appliquer inactif
  expect(within(carte).queryByRole('radio', { checked: true })).toBeNull()
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  // Colonne à liste : Le remplacer par [liste] (libellé mis à jour).
  fireEvent.change(await within(carte).findByRole('combobox', { name: 'Valeur de remplacement' }), { target: { value: 'CDI' } })
  expect(within(carte).getByRole('radio', { name: /Le remplacer par/ })).toBeChecked()
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { 'Type Contrat': 'CDI' } }, ignores: ['40|Type Contrat'] })))
})

test('plusieurs lignes : une carte, lignes avec proposition cochées, les autres restent dans la carte', async () => {
  const avec = point('VALEUR_MANQUANTE', 40, 'Service', { gravite: 'avertissement', proposition: { valeur: 'SAV', periode: 'juillet 2026' } })
  const sans = point('VALEUR_MANQUANTE', 41, 'Service', { gravite: 'avertissement' })
  serveur([sans])
  controle([avec, sans])
  const carte = screen.getAllByRole('article')
  expect(carte).toHaveLength(1)
  expect(within(carte[0]).getByRole('radio', { name: /Reprendre la valeur de juillet 2026 \(SAV\)/ })).toBeChecked()
  expect(await within(carte[0]).findByRole('checkbox', { name: 'Ligne 40' })).toBeChecked()
  expect(within(carte[0]).getByRole('checkbox', { name: 'Ligne 41, aucune proposition' })).not.toBeChecked()
  expect(within(carte[0]).getByText('aucune proposition')).toBeInTheDocument()
  // Ligne cochée sans solution de cette nature : signalée, pas comptée.
  fireEvent.click(within(carte[0]).getByRole('checkbox', { name: 'Ligne 41, aucune proposition' }))
  expect(within(carte[0]).getByText("Cette solution ne s’applique pas à la ligne 41 : elle reste à régler.")).toBeInTheDocument()
  fireEvent.click(within(carte[0]).getByRole('button', { name: 'Appliquer' }))
  const reste = await screen.findByRole('article', { name: /Service non renseigné/ })
  expect(regle(/ligne 40 : Reprendre la valeur de juillet 2026 \(SAV\)/)).toBeInTheDocument()
  expect(within(reste).queryByRole('checkbox', { name: 'Ligne 40' })).toBeNull()
  // Carte réduite à une ligne : la case reste.
  expect(await within(reste).findByRole('checkbox', { name: 'Ligne 41' })).toBeInTheDocument()
})

test('créer un site : type présélectionné (agence), obligatoire avant « Appliquer », envoyé avec l’ajout', async () => {
  const { appliquer } = serveur()
  controle([point('REFERENTIEL_INCONNU', 40, 'Site', { valeur: 'Kribi', proposition: { dimension: 'site', lignes: [40] } })])
  const carte = screen.getByRole('article', { name: /Site « Kribi » absent de la liste/ })
  expect(within(carte).getByRole('radio', { name: /Créer ce site, de type/ })).toBeChecked()
  const type = within(carte).getByRole('combobox', { name: 'Créer ce site, de type' })
  expect(type).toHaveValue('agence')
  fireEvent.change(type, { target: { value: '' } })
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  fireEvent.change(type, { target: { value: 'agence' } })
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7,
    envoi({ ajouts: [{ dimension: 'site', valeur: 'Kribi', type_site: 'agence' }] })))
})

// Étape G (étude du parcours paie §16) : département d'un service créé.
const SERVICE = (extra = {}) => point('REFERENTIEL_INCONNU', 40, 'Service', { valeur: 'Lubrifiants',
  proposition: { dimension: 'service', lignes: [40], departements: ['Après-vente', 'Commercial'], ...extra } })

test('créer un service : département du fichier pré-rempli, envoyé avec l’ajout', async () => {
  const { appliquer } = serveur()
  controle([SERVICE({ departement: 'Commercial' })])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer ce service, dans le département/ }))
  expect(within(carte).getByRole('combobox', { name: 'Créer ce service, dans le département' })).toHaveValue('Commercial')
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7,
    envoi({ ajouts: [{ dimension: 'service', valeur: 'Lubrifiants', type_site: null, departement: 'Commercial' }] })))
})

test('créer un service sans département dans le fichier : choix obligatoire avant « Appliquer »', () => {
  serveur()
  controle([SERVICE()])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer ce service, dans le département/ }))
  const choix = within(carte).getByRole('combobox', { name: 'Créer ce service, dans le département' })
  expect(choix).toHaveValue('')
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  fireEvent.change(choix, { target: { value: 'Après-vente' } })
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeEnabled()
})

test('créer un service : « ＋ Nouveau département… » demande un nom, envoyé comme nouveau', async () => {
  const { appliquer } = serveur()
  controle([SERVICE()])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer ce service, dans le département/ }))
  fireEvent.change(within(carte).getByRole('combobox', { name: 'Créer ce service, dans le département' }), { target: { value: '__nouveau__' } })
  const nom = within(carte).getByRole('textbox', { name: /Nom du nouveau département/ })
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  fireEvent.change(nom, { target: { value: ' Énergie ' } })
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  expect(await screen.findByText(/rattaché au nouveau département Énergie/)).toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7,
    envoi({ ajouts: [{ dimension: 'service', valeur: 'Lubrifiants', type_site: null, departement: 'Énergie', departement_nouveau: true }] })))
})

test('aucun département défini : « Aucun » par défaut, création d’un département possible', () => {
  serveur()
  controle([point('REFERENTIEL_INCONNU', 40, 'Service', { valeur: 'Lubrifiants', proposition: { dimension: 'service', lignes: [40] } })])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer ce service, dans le département/ }))
  const choix = within(carte).getByRole('combobox', { name: 'Créer ce service, dans le département' })
  expect(choix).toHaveValue('')
  expect(within(choix).getByRole('option', { name: 'Aucun' })).toBeInTheDocument()
  expect(within(choix).getByRole('option', { name: '＋ Nouveau département…' })).toBeInTheDocument()
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeEnabled()
})

test('créer un service : la note du pré-remplissage suit le choix ; le journal dit le département', async () => {
  serveur()
  controle([SERVICE({ departement: 'Commercial' })])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer ce service, dans le département/ }))
  const choix = within(carte).getByRole('combobox', { name: 'Créer ce service, dans le département' })
  fireEvent.change(choix, { target: { value: 'Après-vente' } })
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  // Ligne verte du point réglé.
  expect(regle(/rattaché au département Après-vente/)).toBeInTheDocument()
})

test('« Remplacer par [liste] » sur toutes les lignes garde le retrait d’une ligne décidé sur une autre carte', async () => {
  const { appliquer } = serveur()
  controle([point('REFERENTIEL_INCONNU', 40, 'Site', { valeur: 'Kribi', proposition: { dimension: 'site', lignes: [40, 41] } }),
    point('REFERENTIEL_INCONNU', 41, 'Service', { valeur: 'Xyz', proposition: { dimension: 'service', lignes: [41] } })])
  const service = ouvrir(screen.getByRole('article', { name: /Service « Xyz » absent de la liste/ }))
  fireEvent.click(within(service).getByRole('radio', { name: /Retirer cette ligne/ }))
  fireEvent.click(within(service).getByRole('button', { name: 'Appliquer' }))
  const site = screen.getByRole('article', { name: /Site « Kribi » absent de la liste/ })
  fireEvent.change(await within(site).findByRole('combobox', { name: 'Valeur de remplacement' }), { target: { value: 'Douala' } })
  fireEvent.click(within(site).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { Site: 'Douala' } }, retirees: [41], ignores: ['40|Site'] })))
})

test('valeur absente : « Remplacer par [liste] » vaut pour toutes les lignes qui portent la valeur', async () => {
  const { appliquer } = serveur()
  controle([point('REFERENTIEL_INCONNU', 40, 'Site', { valeur: 'Kribi', proposition: { dimension: 'site', lignes: [40, 41] } })])
  const carte = screen.getByRole('article', { name: /Site « Kribi » absent de la liste/ })
  fireEvent.change(await within(carte).findByRole('combobox', { name: 'Valeur de remplacement' }), { target: { value: 'Douala' } })
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { Site: 'Douala' }, 41: { Site: 'Douala' } }, ignores: ['40|Site', '41|Site'] })))
})

test('« Appliquer les 2 corrections proposées » traite les cartes qui ont une proposition', async () => {
  const { appliquer } = serveur()
  controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', { proposition: { valeur: 'CDD', periode: 'juillet 2026' } }),
    point('LIGNE_TOTAL', 41, 'MATRICULE'), point('VALEUR_MANQUANTE', 42, 'Site')])
  fireEvent.click(screen.getByRole('button', { name: 'Appliquer les 2 corrections proposées' }))
  expect(screen.getAllByRole('article')).toHaveLength(1)
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ retirees: [41] , lignes: { 40: { 'Type Contrat': 'CDD' } } })))
})

test('montant ambigu : deux lectures, aucune recommandée ni appliquée en bloc', async () => {
  serveur()
  const corrections = [{ libelle: 'Lire 45 000', valeur: '45000' }, { libelle: 'Lire 45', valeur: '45' }]
  controle([point('SEPARATEUR_AMBIGU', 40, 'Transport', { valeur: '45.000', proposition: { corrections } }),
    point('SEPARATEUR_AMBIGU', 41, 'Prime', { valeur: '12.500', proposition: { corrections } })])
  const carte = screen.getAllByRole('article', { name: /Format de montant ambigu/ })[0]
  expect(within(carte).queryByRole('radio', { checked: true })).toBeNull()
  expect(within(carte).getByRole('radio', { name: /Lire 45 000/ })).not.toBeChecked()
  expect(screen.queryByRole('button', { name: /corrections proposées/ })).toBeNull()
})

test('cellule lue comme vide : une seule solution « Laisser vide »', () => {
  serveur()
  controle([point('SANS_MONTANT', 40, 'Prime', { gravite: 'avertissement' })])
  const carte = screen.getByRole('article', { name: /Cellule lue comme vide/ })
  expect(within(carte).getAllByRole('radio', { name: /Laisser vide/ })).toHaveLength(1)
})

test('une entrée et un « Annuler » par application ; point réglé par un autre changement sans « Annuler »', async () => {
  const p = (n: number) => point('VALEUR_MANQUANTE', n, 'Service', { gravite: 'avertissement', proposition: { valeur: 'SAV', periode: 'juillet 2026' } })
  const autre = point('MONTANT_NEGATIF', 50, 'Prime', { gravite: 'avertissement', valeur: '-10' })
  serveur([autre])
  controle([p(40), p(41), autre])
  const carte = screen.getByRole('article', { name: /Service non renseigné/ })
  fireEvent.click(await within(carte).findByRole('checkbox', { name: 'Ligne 41' }))
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  const reste = await screen.findByRole('article', { name: /Service non renseigné/ })
  fireEvent.click(await within(reste).findByRole('checkbox', { name: 'Ligne 41' }))
  fireEvent.click(within(reste).getByRole('button', { name: 'Appliquer' }))
  await vi.waitFor(() => expect(screen.queryByRole('article', { name: /Service non renseigné/ })).toBeNull())
  const l40 = regle(/ligne 40 : Reprendre la valeur de juillet 2026 \(SAV\)/)
  const l41 = regle(/ligne 41 : Reprendre la valeur de juillet 2026 \(SAV\)/)
  expect(within(l40).getByRole('button', { name: 'Annuler' })).toBeInTheDocument()
  // Annuler la ligne 41 seulement : la carte revient avec elle, ouverte.
  fireEvent.click(within(l41).getByRole('button', { name: 'Annuler' }))
  const revenue = await screen.findByRole('article', { name: /Service non renseigné/ })
  expect(await within(revenue).findByRole('checkbox', { name: 'Ligne 41' })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Annuler' })).toHaveLength(1)
})

test('point réglé par un autre changement en attente : dit comme tel, sans « Annuler »', async () => {
  const a = point('VALEUR_MANQUANTE', 40, 'Type Contrat', { proposition: { valeur: 'CDD', periode: 'juillet 2026' } })
  const b = point('VALEUR_MANQUANTE', 40, 'Site')
  serveur([])
  controle([a, b])
  fireEvent.click(within(screen.getByRole('article', { name: /Type Contrat non renseigné/ })).getByRole('button', { name: 'Appliquer' }))
  const autre = await vi.waitFor(() => regle('Site non renseigné — ligne 40 : Réglé par un autre changement en attente'))
  expect(within(autre).queryByRole('button', { name: 'Annuler' })).toBeNull()
  expect(screen.getAllByRole('button', { name: 'Annuler' })).toHaveLength(1)
})

describe('oublier', () => {
  const pt = (ligne: number, colonne: string, code: string): AnomalieLot =>
    ({ ligne, colonne, code, gravite: 'bloquant', valeur: null, message: '' })
  const vide: Plan = { modifs: {}, choix: {}, typeSite: {}, activitePoste: {}, departementService: {}, ignores: [], rattache: {}, journal: [] }

  it('retire la solution d’une autre carte qui retirait la ligne du point oublié', () => {
    const site = pt(40, 'Site', 'VALEUR_MANQUANTE')
    const doublon = pt(39, 'MATRICULE', 'DOUBLON')
    const plan: Plan = { ...vide, choix: { [cle(doublon)]: { index: 0, ligne: 39, decision: { libelle: 'Garder la ligne 39', retirer: [40] } } } }
    expect(oublier([site], plan).choix).toEqual({})
  })

  it('garde la solution qui retire la ligne quand le point oublié avait sa propre solution', () => {
    const site = pt(40, 'Site', 'VALEUR_MANQUANTE')
    const doublon = pt(39, 'MATRICULE', 'DOUBLON')
    const plan: Plan = { ...vide, choix: {
      [cle(site)]: { index: 0, ligne: 40, decision: { libelle: 'Douala', valeurs: { Site: 'Douala' } } },
      [cle(doublon)]: { index: 0, ligne: 39, decision: { libelle: 'Garder la ligne 39', retirer: [40] } },
    } }
    expect(Object.keys(oublier([site], plan).choix)).toEqual([cle(doublon)])
  })

  it('retire le département d’un service créé dont le choix est oublié', () => {
    const s = pt(40, 'Service', 'REFERENTIEL_INCONNU')
    const plan: Plan = { ...vide, departementService: { Lubrifiants: 'Commercial' },
      choix: { [cle(s)]: { index: 0, ligne: 40, decision: { libelle: 'Créer', ajout: { dimension: 'service', valeur: 'Lubrifiants' } } } } }
    expect(oublier([s], plan).departementService).toEqual({})
  })

  it('retire les compléments devenus orphelins et garde ceux encore utilisés', () => {
    const a = pt(9, 'Site', 'REFERENTIEL_INCONNU')
    const b = pt(12, 'Poste', 'REFERENTIEL_INCONNU')
    const plan: Plan = { ...vide,
      choix: {
        [cle(a)]: { index: 0, ligne: 9, decision: { libelle: 'Créer', ajout: { dimension: 'site', valeur: 'Bonamoussadi' } } },
        [cle(b)]: { index: 0, ligne: 12, decision: { libelle: 'Créer', ajout: { dimension: 'poste', valeur: 'Soudeur' } } },
      },
      typeSite: { Bonamoussadi: 'agence' }, activitePoste: { Soudeur: 'atelier' },
    }
    const reste = oublier([a], plan)
    expect(reste.typeSite).toEqual({})
    expect(reste.activitePoste).toEqual({ Soudeur: 'atelier' })
  })
})

describe('mouvements du personnel (§14)', () => {
  const entree = (n: number) => point('ENTREE', n, 'Mouvement', { gravite: 'avertissement', valeur: 'août 2026', message: `Salarié ${n} : entrée en août 2026.` })
  const absent = (mat: string, extra: Partial<AnomalieLot> = {}) => point('ABSENT', 0, mat, {
    ligne: null, gravite: 'avertissement', valeur: 'août 2026', message: `${mat} figurait dans la paie de juillet 2026 et ne figure pas dans ce fichier.`, ...extra,
  })

  test('entrées : une carte, confirmation recommandée et cochée, en bloc avec la sortie', async () => {
    const { appliquer } = serveur()
    controle([entree(40), entree(41), absent('EMP118', { proposition: { incomplet: false } })])
    expect(screen.getByRole('heading', { name: /Mouvements du personnel/ })).toBeInTheDocument()
    const carte = screen.getByRole('article', { name: /Nouveau salarié/ })
    expect(within(carte).getByRole('radio', { name: /Confirmer l’entrée en août 2026/ })).toBeChecked()
    expect(screen.getByRole('article', { name: /Salarié absent du fichier/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Appliquer les 2 corrections proposées' }))
    expect(screen.queryByRole('article', { name: /Nouveau salarié|absent/ })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
    await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ ignores: ['40|Mouvement', '41|Mouvement', '|EMP118'] })))
  })

  test('absent : sortie recommandée ; « Signaler un oubli » envoie « !|matricule »', async () => {
    const { appliquer } = serveur()
    controle([absent('EMP118')])
    const carte = screen.getByRole('article', { name: /Salarié absent du fichier/ })
    expect(within(carte).queryByRole('table')).toBeNull()
    expect(within(carte).getByRole('radio', { name: /Confirmer la sortie en août 2026/ })).toBeChecked()
    fireEvent.click(within(carte).getByRole('radio', { name: /Signaler un oubli : le fichier est incomplet/ }))
    fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
    expect(screen.getByText('Salarié absent du fichier : Signaler un oubli : le fichier est incomplet')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
    await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ ignores: ['!|EMP118'] })))
  })

  test('fichier qui semble incomplet : aucune sortie proposée d’office, l’oubli présélectionné', () => {
    serveur()
    controle([absent('EMP118', { proposition: { incomplet: true } }), absent('EMP119', { proposition: { incomplet: true } })])
    const cartes = screen.getAllByRole('article', { name: /Salarié absent du fichier/ })
    expect(cartes).toHaveLength(2)
    expect(within(cartes[0]).getByRole('radio', { name: /Signaler un oubli/ })).toBeChecked()
    expect(within(cartes[0]).getByRole('radio', { name: /Confirmer la sortie/ })).not.toBeChecked()
    expect(screen.queryByRole('button', { name: /corrections proposées/ })).toBeNull()
  })

  test('lignes illisibles qui concernent peut-être l’absent : sortie non proposée', () => {
    serveur()
    controle([absent('EMP118', { proposition: { incomplet: false, incertain: true } })])
    const carte = screen.getByRole('article', { name: /Salarié absent du fichier/ })
    expect(within(carte).getAllByRole('radio').length).toBeGreaterThan(0)
    expect(within(carte).getByRole('radio', { name: /Confirmer la sortie/ })).not.toBeChecked()
  })

  test('oubli enregistré : bloquant, « Confirmer finalement la sortie » reste possible', async () => {
    const { appliquer } = serveur()
    controle([absent('EMP118', { code: 'OUBLI_SIGNALE', gravite: 'bloquant' })])
    const carte = screen.getByRole('article', { name: /Salarié oublié : fichier incomplet/ })
    expect(within(carte).getByText('Bloquant :')).toBeInTheDocument()
    fireEvent.click(within(carte).getByRole('radio', { name: /Confirmer finalement la sortie en août 2026/ }))
    fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
    await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ ignores: ['|EMP118'] })))
  })

  test('mutation : une seule solution, recommandée seulement pour les lignes dont l’emploi a changé', async () => {
    serveur()
    const mut = (n: number, emploi?: { avant: string; apres: string }) => point('MUTATION', n, 'Service', {
      gravite: 'avertissement', proposition: { valeur: 'SAV PL', periode: 'juillet 2026', mois: 'août 2026', emploi },
    })
    controle([mut(40, { avant: 'Mécanicien', apres: 'Vendeur pièces' }), mut(41)])
    const carte = screen.getByRole('article', { name: /Changement d’affectation : Service/ })
    expect(within(carte).getByRole('radio', { name: /^Confirmer la mutation à partir de août 2026/ })).toBeChecked()
    expect(within(carte).queryByRole('radio', { name: /Confirmer le changement/ })).toBeNull()
    expect(within(carte).getByRole('radio', { name: /^Retirer ces lignes de l’import/ })).toBeInTheDocument()
    expect(within(carte).getAllByRole('radio')).toHaveLength(2)
    expect(await within(carte).findByRole('checkbox', { name: 'Ligne 40' })).toBeChecked()
    expect(within(carte).getByRole('checkbox', { name: 'Ligne 41, aucune proposition' })).not.toBeChecked()
  })
})

test('mutation sur une ligne : confirmer, remplacer par une valeur choisie (crue, point accepté) ou retirer la ligne', async () => {
  const { appliquer } = serveur()
  controle([point('MUTATION', 40, 'Service', { gravite: 'avertissement', valeur: 'SAV PL',
    proposition: { valeur: 'Pneumatique', periode: 'juillet 2026', mois: 'septembre 2026' } })])
  const carte = ouvrir(screen.getByRole('article', { name: /Changement d’affectation/ }))
  await within(carte).findByRole('combobox', { name: 'Valeur de remplacement' })
  expect(within(carte).getAllByRole('radio').map((r) => r.closest('label')?.textContent ?? '')).toEqual([
    expect.stringMatching(/^Confirmer la mutation à partir de septembre 2026/), expect.stringMatching(/^Le remplacer par le service/),
    expect.stringMatching(/^Retirer cette ligne de l’import/)])
  fireEvent.change(await within(carte).findByRole('combobox', { name: 'Valeur de remplacement' }), { target: { value: 'Autofast' } })
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { Service: 'Autofast' } }, ignores: ['40|Service'] })))
})

test('departementVoisin : même nom (accents, casse, espaces), nom proche, ou rien', () => {
  const deps = ['Après-vente', 'Énergie', 'Direction générale']
  expect(departementVoisin('  apres-VENTE ', deps)).toEqual({ meme: 'Après-vente' })
  expect(departementVoisin('Energi', deps)).toEqual({ proche: 'Énergie' })
  expect(departementVoisin('Direction', deps)).toEqual({ proche: 'Direction générale' })
  expect(departementVoisin('Logistique', deps)).toEqual({})
  expect(departementVoisin('   ', deps)).toEqual({})
  // ancien nom (renommage) : le même département, jamais « nouveau »
  expect(departementVoisin('Pièces  Détachées', deps, { 'pieces detachees': 'Winpart' })).toEqual({ meme: 'Winpart' })
})

describe('présélection la plus sûre', () => {
  const o = (id: string, propose = false) => ({ id, propose })
  it('garde la solution recommandée', () => {
    expect(optionSure([o('confirmer'), o('proche', true)])?.id).toBe('proche')
  })
  it('sans recommandation : garder le fichier avant corriger, retirer en dernier', () => {
    expect(optionSure([o('positif'), o('retirer'), o('confirmer')])?.id).toBe('confirmer')
    expect(optionSure([o('sortie'), o('oubli')])?.id).toBe('oubli')
    expect(optionSure([o('retirer'), o('vide')])?.id).toBe('vide')
    expect(optionSure([o('#1'), o('#0')])?.id).toBe('#0')
  })
  it('ne présélectionne jamais une supposition ni un retrait', () => {
    expect(optionSure([o('saisie'), o('rattacher'), o('corriger#0'), o('corriger#1'), o('retirer')])).toBeUndefined()
    expect(optionSure([o('corriger#0'), o('vide')], false)).toBeUndefined()
  })
  it('pré-remplit le complément de « Créer »', () => {
    const creer = (dimension: string) => ({ id: 'creer', pour: () => ({ libelle: '', ajout: { dimension, valeur: 'X' } }) })
    const p = (proposition: AnomalieLot['proposition']) => point('REFERENTIEL_INCONNU', 3, 'Poste', { proposition })
    expect(complementSur(creer('poste'), p({ activite: { valeur: 'back office', part: 60, departement: null, sur: false } })).complement).toBe('Back Office')
    expect(complementSur(creer('site'), p({})).complement).toBe('agence')
    expect(complementSur(creer('service'), p({ departement: 'Ventes', departements: ['Ventes'] }))).toEqual({ complement: 'Ventes', nomDep: '' })
    expect(complementSur(creer('service'), p({ departements: [], departement_nouveau: 'Atelier' }))).toEqual({ complement: '__nouveau__', nomDep: 'Atelier' })
  })
})

test('carte sans solution recommandée : la plus sûre est cochée d’office', async () => {
  serveur()
  controle([point('MONTANT_NEGATIF', 12, 'Brut', { gravite: 'avertissement', valeur: '-1500' })])
  const carte = ouvrir(screen.getAllByRole('article')[0])
  expect(await within(carte).findByRole('radio', { name: /Confirmer la régularisation/ })).toBeChecked()
  expect(within(carte).getByRole('radio', { name: /Remplacer par 1500/ })).not.toBeChecked()
})

test('montant saisi à la main : du texte grise « Appliquer » et le dit, un nombre est accepté', async () => {
  serveur()
  vi.spyOn(saisie, 'lireLigne').mockImplementation(async (_lot, n) => ({ ...ligne(n), brut: { ...ligne(n).brut, 'Assurance Maladie': '99999999' } }))
  controle([point('MONTANT_HORS_BORNES', 45, 'Assurance Maladie', { valeur: '99999999' })])
  const carte = ouvrir(screen.getByRole('article', { name: /Montant hors limites/ }))
  const champ = await within(carte).findByRole('textbox', { name: 'Autre valeur' })
  fireEvent.focus(champ)
  fireEvent.change(champ, { target: { value: 'Recette' } })
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  expect(within(carte).getByText(/Saisissez un montant en chiffres/)).toBeInTheDocument()
  fireEvent.change(champ, { target: { value: '1 234,56' } })
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeEnabled()
  fireEvent.change(champ, { target: { value: '-12.5' } })
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeEnabled()
})

test('montant saisi : même lecture que le serveur (nombre simple ou milliers évidents, jamais ambigu)', () => {
  for (const t of ['25 000', '25000', '1250,5', '-12.75', '1.250.000', '1,250,000', '1.250,5', '0,123', '999'])
    expect(montantLisible(t), t).toBe(true)
  for (const t of ['1,234', '45.000', '1.250', '25 000 FCFA', 'abc', '1.2,3', '', '1,25.5'])
    expect(montantLisible(t), t).toBe(false)
})
