import { fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import * as saisie from '../../../api/saisie'
import type { AnomalieLot } from '../../../api/saisie'
import PointsAttention, { repartir } from './PointsAttention'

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
  const carte = screen.getByRole('article', { name: /Valeur manquante : Type Contrat/ })
  expect(within(carte).getByText('Message ligne 40')).toBeInTheDocument()
  expect(await within(carte).findByRole('table', { name: 'Ligne 40 du fichier' })).toBeInTheDocument()
  expect(within(carte).getByText('Proposition : Reprendre la valeur de juillet 2026 (CDD).')).toBeInTheDocument()
  const reco = within(carte).getByRole('radio', { name: /Reprendre la valeur de juillet 2026 \(CDD\)/ })
  expect(reco).toBeChecked()
  expect(within(carte).getByRole('radio', { name: /Retirer la ligne de l’import/ })).not.toBeChecked()
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  expect(screen.queryByRole('article', { name: /Valeur manquante/ })).toBeNull()
  expect(screen.getByText('Anomalies traitées (1)')).toBeInTheDocument()
  // Annuler (dans l'annonce) : la carte revient.
  fireEvent.click(screen.getAllByRole('button', { name: 'Annuler' })[0])
  expect(await screen.findByRole('article', { name: /Valeur manquante/ })).toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('article', { name: /Valeur manquante/ })).getByRole('button', { name: 'Appliquer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { 'Type Contrat': 'CDD' } } })))
})

test('sans proposition : rien de coché, « Appliquer » inactif ; « Saisir » pose la valeur tapée', async () => {
  const { appliquer } = serveur()
  controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat')])
  const carte = screen.getByRole('article', { name: /Valeur manquante/ })
  expect(within(carte).getByText('Aucune proposition : choisissez une solution.')).toBeInTheDocument()
  expect(within(carte).getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  fireEvent.change(await within(carte).findByRole('textbox', { name: 'Autre valeur' }), { target: { value: 'CDI' } })
  fireEvent.click(within(carte).getByRole('radio', { name: /Saisir une autre valeur/ }))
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
  expect(within(carte[0]).getByRole('checkbox', { name: 'Ligne 41' })).not.toBeChecked()
  expect(within(carte[0]).getByText('aucune proposition')).toBeInTheDocument()
  fireEvent.click(within(carte[0]).getByRole('button', { name: 'Appliquer aux lignes cochées (1)' }))
  const reste = await screen.findByRole('article', { name: /Valeur manquante : Service/ })
  expect(within(reste).getByText(/1 ligne\(s\) déjà traitée\(s\)/)).toBeInTheDocument()
  expect(within(reste).queryByRole('checkbox', { name: 'Ligne 40' })).toBeNull()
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

test('« Appliquer les 2 corrections proposées » traite les cartes qui ont une proposition', async () => {
  const { appliquer } = serveur()
  controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', { proposition: { valeur: 'CDD', periode: 'juillet 2026' } }),
    point('LIGNE_TOTAL', 41, 'MATRICULE'), point('VALEUR_MANQUANTE', 42, 'Site')])
  fireEvent.click(screen.getByRole('button', { name: 'Appliquer les 2 corrections proposées' }))
  expect(screen.getAllByRole('article')).toHaveLength(1)
  fireEvent.click(await screen.findByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ retirees: [41] , lignes: { 40: { 'Type Contrat': 'CDD' } } })))
})
