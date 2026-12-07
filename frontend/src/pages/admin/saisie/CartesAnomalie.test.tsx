import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import * as saisie from '../../../api/saisie'
import type { AnomalieLot } from '../../../api/saisie'
import PointsAttention, { cle, repartir, type Plan } from './PointsAttention'
import { departementVoisin, oublier } from './CartesAnomalie'

const LOT = { id: 7, statut: 'pret' } as saisie.Lot
const envoi = (d: Partial<saisie.Decisions>): saisie.Decisions => ({ lignes: {}, ajouts: [], retirees: [], ignores: [], alias: [], ...d })

const ligne = (n: number) => ({
  ligne: n, annee: 2026, mois: 8, matricule: `EMP0${n}`, nom: 'John Doe', poste: 'Vendeur', type_contrat: null,
  activite: 'VN', site: 'Kribi', service: 'SAV PL', montants: {},
  brut: { 'ANNÉE': '2026', MOIS: 'Août', MATRICULE: `EMP0${n}`, Noms: 'John Doe', 'Type Contrat': '', Site: 'Kribi', Service: '' },
  choix: { Site: ['Douala', 'Yaoundé'], 'Type Contrat': ['CDD', 'CDI'] },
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

test('carte : phrase, extrait, solution recommandée cochée ; « Appliquer » la sort, « Annuler » la rend, « Enregistrer » envoie', async () => {
  const p = point('VALEUR_MANQUANTE', 40, 'Type Contrat', { proposition: { valeur: 'CDD', periode: 'juillet 2026' } })
  const { appliquer } = serveur()
  controle([p])
  const carte = screen.getByRole('article', { name: /Type Contrat non renseigné/ })
  expect(within(carte).getByText('Message ligne 40')).toBeInTheDocument()
  expect(await within(carte).findByRole('table', { name: 'Ligne 40 du fichier' })).toBeInTheDocument()
  expect(within(carte).getByText('Proposition : Reprendre la valeur de juillet 2026 (CDD).')).toBeInTheDocument()
  const reco = within(carte).getByRole('radio', { name: /Reprendre la valeur de juillet 2026 \(CDD\)/ })
  expect(reco).toBeChecked()
  expect(within(carte).getByRole('radio', { name: /Retirer la ligne de l’import/ })).not.toBeChecked()
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  expect(screen.queryByRole('article', { name: /non renseigné/ })).toBeNull()
  expect(screen.getByText('Anomalies traitées (1)')).toBeInTheDocument()
  // Annuler (dans l'annonce) : la carte revient.
  fireEvent.click(screen.getAllByRole('button', { name: 'Annuler' })[0])
  expect(await screen.findByRole('article', { name: /non renseigné/ })).toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('article', { name: /non renseigné/ })).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { 'Type Contrat': 'CDD' } } })))
})

test('sans proposition : rien de coché, « Appliquer » inactif ; « Remplacer par » pose la valeur choisie', async () => {
  const { appliquer } = serveur()
  controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat')])
  const carte = screen.getByRole('article', { name: /non renseigné/ })
  expect(within(carte).getByText('Aucune proposition : choisissez une solution.')).toBeInTheDocument()
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  // Colonne à liste : « Remplacer par [liste] ».
  fireEvent.change(await within(carte).findByRole('combobox', { name: 'Autre valeur' }), { target: { value: 'CDI' } })
  expect(within(carte).getByRole('radio', { name: /Remplacer par/ })).toBeChecked()
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { 'Type Contrat': 'CDI' } } })))
})

test('plusieurs lignes : une carte, lignes avec proposition cochées, les autres restent dans la carte', async () => {
  const avec = point('VALEUR_MANQUANTE', 40, 'Service', { gravite: 'avertissement', proposition: { valeur: 'SAV', periode: 'juillet 2026' } })
  const sans = point('VALEUR_MANQUANTE', 41, 'Service', { gravite: 'avertissement' })
  serveur([sans])
  controle([avec, sans])
  const carte = screen.getAllByRole('article')
  expect(carte).toHaveLength(1)
  expect(within(carte[0]).getByText('Proposition pour 1 ligne sur 2 : Reprendre la valeur de juillet 2026 (SAV).')).toBeInTheDocument()
  expect(await within(carte[0]).findByRole('checkbox', { name: 'Ligne 40' })).toBeChecked()
  expect(within(carte[0]).getByRole('checkbox', { name: 'Ligne 41, aucune proposition' })).not.toBeChecked()
  expect(within(carte[0]).getByText('aucune proposition')).toBeInTheDocument()
  // Ligne cochée sans solution de cette nature : signalée, pas comptée.
  fireEvent.click(within(carte[0]).getByRole('checkbox', { name: 'Ligne 41, aucune proposition' }))
  expect(within(carte[0]).getByText('Cette solution ne s’applique pas à la ligne 41 : elle reste à traiter.')).toBeInTheDocument()
  fireEvent.click(within(carte[0]).getByRole('button', { name: 'Appliquer à la ligne cochée (1)' }))
  const reste = await screen.findByRole('article', { name: /Service non renseigné/ })
  expect(within(reste).getByText(/1 ligne déjà traitée ·/)).toBeInTheDocument()
  expect(within(reste).getByText('1 ligne est concernée.')).toBeInTheDocument()
  expect(within(reste).queryByRole('checkbox', { name: 'Ligne 40' })).toBeNull()
  // Carte réduite à une ligne : la case reste.
  expect(await within(reste).findByRole('checkbox', { name: 'Ligne 41' })).toBeInTheDocument()
})

test('créer un site : type obligatoire avant « Appliquer », envoyé avec l’ajout', async () => {
  const { appliquer } = serveur()
  controle([point('REFERENTIEL_INCONNU', 40, 'Site', { valeur: 'Kribi', proposition: { dimension: 'site', lignes: [40] } })])
  const carte = screen.getByRole('article', { name: /Site « Kribi » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer le site « Kribi »/ }))
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  fireEvent.change(within(carte).getByRole('combobox', { name: /Type du nouveau site/ }), { target: { value: 'agence' } })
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
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer le service « Lubrifiants »/ }))
  expect(within(carte).getByRole('combobox', { name: /Département de rattachement/ })).toHaveValue('Commercial')
  expect(within(carte).getByText(/Pré-rempli avec le département du fichier/)).toBeInTheDocument()
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7,
    envoi({ ajouts: [{ dimension: 'service', valeur: 'Lubrifiants', type_site: null, departement: 'Commercial' }] })))
})

test('créer un service sans département dans le fichier : choix obligatoire avant « Appliquer »', () => {
  serveur()
  controle([SERVICE()])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer le service « Lubrifiants »/ }))
  const choix = within(carte).getByRole('combobox', { name: /Département de rattachement/ })
  expect(choix).toHaveValue('')
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  fireEvent.change(choix, { target: { value: 'Après-vente' } })
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeEnabled()
})

test('créer un service : « ＋ Nouveau département… » demande un nom, envoyé comme nouveau', async () => {
  const { appliquer } = serveur()
  controle([SERVICE()])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer le service « Lubrifiants »/ }))
  fireEvent.change(within(carte).getByRole('combobox', { name: /Département de rattachement/ }), { target: { value: '__nouveau__' } })
  const nom = within(carte).getByRole('textbox', { name: /Nom du nouveau département/ })
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  fireEvent.change(nom, { target: { value: ' Énergie ' } })
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  await vi.waitFor(() => expect(screen.getByText(/Anomalies traitées/).closest('details')).toHaveTextContent('rattaché au nouveau département Énergie'))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7,
    envoi({ ajouts: [{ dimension: 'service', valeur: 'Lubrifiants', type_site: null, departement: 'Énergie', departement_nouveau: true }] })))
})

test('aucun département défini : « Aucun » par défaut, création d’un département possible', () => {
  serveur()
  controle([point('REFERENTIEL_INCONNU', 40, 'Service', { valeur: 'Lubrifiants', proposition: { dimension: 'service', lignes: [40] } })])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer le service « Lubrifiants »/ }))
  const choix = within(carte).getByRole('combobox', { name: /Département de rattachement/ })
  expect(choix).toHaveAttribute('aria-required', 'false')
  expect(choix).toHaveValue('')
  expect(within(choix).getByRole('option', { name: 'Aucun (service sans département)' })).toBeInTheDocument()
  expect(within(choix).getByRole('option', { name: '＋ Nouveau département…' })).toBeInTheDocument()
  expect(within(carte).getByText('Aucun département n’est défini : le service est créé sans département, sauf si vous en créez un.')).toBeInTheDocument()
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeEnabled()
  expect(screen.getByText(/« Remplacer par » ne vaut que pour ce fichier/)).toBeInTheDocument()
})

test('créer un service : la note du pré-remplissage suit le choix ; le journal dit le département', async () => {
  serveur()
  controle([SERVICE({ departement: 'Commercial' })])
  const carte = screen.getByRole('article', { name: /Service « Lubrifiants » absent de la liste/ })
  fireEvent.click(within(carte).getByRole('radio', { name: /Créer le service « Lubrifiants »/ }))
  const choix = within(carte).getByRole('combobox', { name: /Département de rattachement/ })
  expect(choix).toHaveAttribute('aria-required', 'true')
  fireEvent.change(choix, { target: { value: 'Après-vente' } })
  expect(within(carte).queryByText(/Pré-rempli avec le département du fichier/)).toBeNull()
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  // Annonce et entrée de la liste « Anomalies traitées ».
  await vi.waitFor(() => expect(screen.getByText(/Anomalies traitées/).closest('details')).toHaveTextContent('rattaché au département Après-vente'))
})

test('« Remplacer par [liste] » sur toutes les lignes garde le retrait d’une ligne décidé sur une autre carte', async () => {
  const { appliquer } = serveur()
  controle([point('REFERENTIEL_INCONNU', 40, 'Site', { valeur: 'Kribi', proposition: { dimension: 'site', lignes: [40, 41] } }),
    point('REFERENTIEL_INCONNU', 41, 'Service', { valeur: 'Xyz', proposition: { dimension: 'service', lignes: [41] } })])
  const service = screen.getByRole('article', { name: /Service « Xyz » absent de la liste/ })
  fireEvent.click(within(service).getByRole('radio', { name: /Retirer la ligne/ }))
  fireEvent.click(within(service).getByRole('button', { name: 'Appliquer' }))
  const site = screen.getByRole('article', { name: /Site « Kribi » absent de la liste/ })
  fireEvent.change(await within(site).findByRole('combobox', { name: 'Autre valeur' }), { target: { value: 'Douala' } })
  fireEvent.click(within(site).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { Site: 'Douala' } }, retirees: [41] })))
})

test('valeur absente : « Remplacer par [liste] » vaut pour toutes les lignes qui portent la valeur', async () => {
  const { appliquer } = serveur()
  controle([point('REFERENTIEL_INCONNU', 40, 'Site', { valeur: 'Kribi', proposition: { dimension: 'site', lignes: [40, 41] } })])
  const carte = screen.getByRole('article', { name: /Site « Kribi » absent de la liste/ })
  fireEvent.change(await within(carte).findByRole('combobox', { name: 'Autre valeur' }), { target: { value: 'Douala' } })
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { Site: 'Douala' }, 41: { Site: 'Douala' } } })))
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
  expect(within(carte).getByText('Aucune proposition : choisissez une solution.')).toBeInTheDocument()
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
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer à la ligne cochée (1)' }))
  const reste = await screen.findByRole('article', { name: /Service non renseigné/ })
  fireEvent.click(await within(reste).findByRole('checkbox', { name: 'Ligne 41' }))
  fireEvent.click(within(reste).getByRole('button', { name: 'Appliquer à la ligne cochée (1)' }))
  const traites = await screen.findByText('Anomalies traitées (2)')
  const liste = traites.closest('details')!
  expect(within(liste).getByText(/ligne 40 : Reprendre la valeur de juillet 2026 \(SAV\)/)).toBeInTheDocument()
  expect(within(liste).getByText(/ligne 41 : Reprendre la valeur de juillet 2026 \(SAV\)/)).toBeInTheDocument()
  expect(within(liste).getAllByRole('button', { name: 'Annuler' })).toHaveLength(2)
  // Annuler la ligne 41 seulement : la carte revient avec elle.
  fireEvent.click(within(liste).getAllByRole('button', { name: 'Annuler' })[1])
  const revenue = await screen.findByRole('article', { name: /Service non renseigné/ })
  expect(within(revenue).getByText('Ligne 41 : Message ligne 41')).toBeInTheDocument()
  expect(screen.getByText('Anomalies traitées (1)')).toBeInTheDocument()
})

test('point réglé par un autre changement en attente : dit comme tel, sans « Annuler »', async () => {
  const a = point('VALEUR_MANQUANTE', 40, 'Type Contrat', { proposition: { valeur: 'CDD', periode: 'juillet 2026' } })
  const b = point('VALEUR_MANQUANTE', 40, 'Site')
  serveur([])
  controle([a, b])
  fireEvent.click(within(screen.getByRole('article', { name: /Type Contrat non renseigné/ })).getByRole('button', { name: 'Appliquer' }))
  const liste = (await screen.findByText('Anomalies traitées (2)')).closest('details')!
  expect(within(liste).getByText('Site non renseigné — ligne 40 : Réglé par un autre changement en attente')).toBeInTheDocument()
  expect(within(liste).getAllByRole('button', { name: 'Annuler' })).toHaveLength(1)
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
    expect(within(carte).getByText('Proposition pour 2 lignes sur 2 : Confirmer l’entrée en août 2026.')).toBeInTheDocument()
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

  test('fichier qui semble incomplet : aucune sortie proposée d’office', () => {
    serveur()
    controle([absent('EMP118', { proposition: { incomplet: true } }), absent('EMP119', { proposition: { incomplet: true } })])
    const cartes = screen.getAllByRole('article', { name: /Salarié absent du fichier/ })
    expect(cartes).toHaveLength(2)
    expect(within(cartes[0]).getByText('Aucune proposition : choisissez une solution.')).toBeInTheDocument()
    expect(within(cartes[0]).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /corrections proposées/ })).toBeNull()
  })

  test('lignes illisibles qui concernent peut-être l’absent : sortie non proposée', () => {
    serveur()
    controle([absent('EMP118', { proposition: { incomplet: false, incertain: true } })])
    const carte = screen.getByRole('article', { name: /Salarié absent du fichier/ })
    expect(within(carte).getByText('Aucune proposition : choisissez une solution.')).toBeInTheDocument()
  })

  test('oubli enregistré : bloquant, « Confirmer finalement la sortie » reste possible', async () => {
    const { appliquer } = serveur()
    controle([absent('EMP118', { code: 'OUBLI_SIGNALE', gravite: 'bloquant' })])
    const carte = screen.getByRole('article', { name: /Salarié oublié : fichier incomplet/ })
    expect(within(carte).getByText('Bloquant')).toBeInTheDocument()
    fireEvent.click(within(carte).getByRole('radio', { name: /Confirmer finalement la sortie en août 2026/ }))
    fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
    await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ ignores: ['|EMP118'] })))
  })

  test('mutation : une seule solution, recommandée seulement pour les lignes dont l’emploi a changé', () => {
    serveur()
    const mut = (n: number, emploi?: { avant: string; apres: string }) => point('MUTATION', n, 'Service', {
      gravite: 'avertissement', proposition: { valeur: 'SAV PL', periode: 'juillet 2026', mois: 'août 2026', emploi },
    })
    controle([mut(40, { avant: 'Mécanicien', apres: 'Vendeur pièces' }), mut(41)])
    const carte = screen.getByRole('article', { name: /Changement d’affectation : Service/ })
    expect(within(carte).getByRole('radio', { name: /^Confirmer la mutation à partir de août 2026/ })).toBeChecked()
    expect(within(carte).queryByRole('radio', { name: /Confirmer le changement/ })).toBeNull()
    expect(within(carte).getByRole('radio', { name: /^Remplacer par SAV PL \(erreur dans le fichier\)/ })).toBeInTheDocument()
    expect(within(carte).getAllByRole('radio')).toHaveLength(2)
    expect(within(carte).getByText('Proposition pour 1 ligne sur 2 : Confirmer la mutation à partir de août 2026.')).toBeInTheDocument()
  })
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
