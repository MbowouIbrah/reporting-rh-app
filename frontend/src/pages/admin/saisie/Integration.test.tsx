import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import * as saisie from '../../../api/saisie'
import type { AnomalieLot, ImportATraiter } from '../../../api/saisie'
import AlerteImport from '../../../components/AlerteImport'
import { PaieDe, paieDe } from '../../../lib/format'
import PointsAttention from './PointsAttention'

/** Tranche 5 du parcours paie (étude §15) : « Intégrer la paie de <mois> », groupe 6 par type, valeur proposée. */

const LOT = { id: 7, statut: 'pret' } as saisie.Lot
const envoi = (d: Partial<saisie.Decisions>): saisie.Decisions => ({ lignes: {}, ajouts: [], retirees: [], ignores: [], alias: [], ...d })

const ligne = (n: number) => ({
  ligne: n, annee: 2026, mois: 8, matricule: `EMP0${n}`, nom: 'John Doe', poste: 'Vendeur', type_contrat: null,
  activite: 'VN', site: 'Kribi', service: 'SAV PL', montants: {},
  brut: { 'ANNÉE': '2026', MOIS: 'Août', MATRICULE: `EMP0${n}`, Noms: 'John Doe', 'Type Contrat': '', Site: 'Kribi', Service: 'SAV PL' },
  choix: { Site: ['Douala', 'Yaoundé'], 'Type Contrat': ['CDD', 'CDI'] },
})

function point(code: string, n: number, colonne: string, extra: Partial<AnomalieLot> = {}): AnomalieLot {
  return { ligne: n, colonne, code, gravite: 'bloquant', valeur: null, message: `Message ligne ${n}`, matricule: `EMP0${n}`, nom: 'John Doe', ...extra }
}

function serveur(restants: AnomalieLot[] = []) {
  vi.spyOn(saisie, 'lireLigne').mockImplementation(async (_lot, n) => ligne(n))
  return {
    simuler: vi.spyOn(saisie, 'simulerDecisions').mockResolvedValue({ anomalies: restants }),
    appliquer: vi.spyOn(saisie, 'appliquerDecisions').mockResolvedValue(LOT),
  }
}

function controle(anomalies: AnomalieLot[], ouvert: string, onIntegrer = vi.fn(), pret?: boolean) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PointsAttention disposition="groupes" lotId={7} afficherLigne ouvert={ouvert} onOuvrir={() => {}} anomalies={anomalies}
        mois="août 2026" onIntegrer={onIntegrer} pret={pret} />
    </QueryClientProvider>,
  )
  return onIntegrer
}

afterEach(() => vi.restoreAllMocks())

const CDD = { proposition: { valeur: 'CDD', periode: 'juillet 2026' } }

test('« la paie d’août », « la paie de juillet », « la paie »', () => {
  expect(paieDe('août 2026')).toBe('la paie d’août 2026')
  expect(paieDe('juillet 2026')).toBe('la paie de juillet 2026')
  expect(paieDe(null)).toBe('la paie')
  expect(PaieDe('août 2026')).toBe('La paie d’août 2026')
  expect(PaieDe(null)).toBe('La paie')
})

const INTEGRER = 'Intégrer la paie d’août 2026'
const integrer = () => screen.getByRole('button', { name: INTEGRER })

/** Applique la valeur proposée au point de la ligne 40 (contrat vide), pour avoir un changement en attente. */
async function appliquerCdd() {
  const carte = screen.getByRole('article', { name: /non renseigné/ })
  await within(carte).findByText('→ CDD')
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
}

test('lot non prêt côté serveur (liste coupée) : « Intégrer » inactif même sans bloquant dans la liste', () => {
  serveur()
  controle([point('MONTANT_X10', 40, 'Formation', { gravite: 'avertissement', valeur: '500000' })], 'montants', vi.fn(), false)
  expect(integrer()).toBeDisabled()
})

test('vérification en cours puis en échec : « Intégrer » inactif, l’erreur est dite', async () => {
  serveur()
  const simuler = vi.spyOn(saisie, 'simulerDecisions').mockRejectedValue(new Error('Serveur indisponible'))
  controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', CDD)], 'donnees')
  await appliquerCdd()
  expect(integrer()).toBeDisabled()
  expect(await screen.findByText('Vérification…')).toBeInTheDocument()
  await vi.waitFor(() => expect(simuler).toHaveBeenCalled())
  expect(await screen.findByRole('alert')).toHaveTextContent('Serveur indisponible')
  expect(integrer()).toBeDisabled()
})

test('points nouveaux à traiter après vérification : « Intégrer » enregistre et reste, avec un message', async () => {
  const nouveau = point('MONTANT_X10', 41, 'Formation', { gravite: 'avertissement', valeur: '500000' })
  const { appliquer } = serveur([nouveau])
  const onIntegrer = controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', CDD)], 'donnees')
  await appliquerCdd()
  await vi.waitFor(() => expect(integrer()).toBeEnabled())
  fireEvent.click(integrer())
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledTimes(1))
  expect(await screen.findByText(/Vos corrections ont fait apparaître un nouveau point/)).toBeInTheDocument()
  expect(onIntegrer).not.toHaveBeenCalled()
})

test('point bloquant nouveau (oubli signalé) : « Intégrer » enregistre pour le montrer, sans intégrer', async () => {
  const oubli = { ...point('OUBLI_SIGNALE', 41, 'EMP508', { gravite: 'bloquant' }), ligne: null }
  const { appliquer } = serveur([oubli])
  const onIntegrer = controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', CDD)], 'donnees')
  await appliquerCdd()
  await vi.waitFor(() => expect(integrer()).toBeEnabled())
  fireEvent.click(integrer())
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledTimes(1))
  expect(await screen.findByText(/Vos corrections ont fait apparaître un nouveau point/)).toBeInTheDocument()
  expect(onIntegrer).not.toHaveBeenCalled()
})

test('mutation nouvelle (sans proposition, née d’une activité choisie) : comptée, « Intégrer » n’intègre pas', async () => {
  const mutation = point('MUTATION', 41, 'Activité', { gravite: 'avertissement' })
  const { appliquer } = serveur([mutation, { ...mutation, ligne: 42 }])
  const onIntegrer = controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', CDD)], 'donnees')
  await appliquerCdd()
  await vi.waitFor(() => expect(integrer()).toBeEnabled())
  fireEvent.click(integrer())
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledTimes(1))
  expect(await screen.findByText(/Vos corrections ont fait apparaître 2 nouveaux points/)).toBeInTheDocument()
  expect(onIntegrer).not.toHaveBeenCalled()
})

test('correction automatique nouvelle (rien à décider) : l’intégration continue', async () => {
  const auto = point('NORMALISE', 41, 'Service', { gravite: 'avertissement' })
  serveur([auto])
  const onIntegrer = controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', CDD)], 'donnees')
  await appliquerCdd()
  await vi.waitFor(() => expect(integrer()).toBeEnabled())
  fireEvent.click(integrer())
  await vi.waitFor(() => expect(onIntegrer).toHaveBeenCalledWith(LOT))
})

test('paie encore bloquée après l’enregistrement : on reste, avec un message ; double clic : un seul envoi', async () => {
  const { appliquer } = serveur()
  appliquer.mockResolvedValue({ ...LOT, statut: 'rejete' })
  const onIntegrer = controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', CDD)], 'donnees')
  await appliquerCdd()
  await vi.waitFor(() => expect(integrer()).toBeEnabled())
  const bouton = integrer()
  fireEvent.click(bouton)
  fireEvent.click(bouton)
  expect(await screen.findByText(/la paie reste bloquée/)).toBeInTheDocument()
  expect(appliquer).toHaveBeenCalledTimes(1)
  expect(onIntegrer).not.toHaveBeenCalled()
})

test('« Intégrer la paie d’août 2026 » : inactif tant qu’un bloquant reste, puis enregistre et passe à l’intégration', async () => {
  const { appliquer } = serveur()
  const onIntegrer = controle([point('VALEUR_MANQUANTE', 40, 'Type Contrat', CDD)], 'donnees')
  const integrer = screen.getByRole('button', { name: 'Intégrer la paie d’août 2026' })
  expect(integrer).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull()
  // Valeur proposée montrée dans la cellule, en vert.
  const carte = screen.getByRole('article', { name: /non renseigné/ })
  expect(await within(carte).findByText('→ CDD')).toHaveClass('sugg')
  fireEvent.click(within(carte).getByRole('button', { name: 'Appliquer' }))
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Intégrer la paie d’août 2026' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Intégrer la paie d’août 2026' }))
  await vi.waitFor(() => expect(onIntegrer).toHaveBeenCalledWith(LOT))
  expect(appliquer).toHaveBeenCalledWith(7, envoi({ lignes: { 40: { 'Type Contrat': 'CDD' } } }))
})

test('points non bloquants restants : « Intégrer » actif, sans rien enregistrer ; la progression le dit', () => {
  const { appliquer } = serveur()
  const onIntegrer = controle([point('MONTANT_X10', 40, 'Formation', { gravite: 'avertissement', valeur: '500000' })], 'montants')
  expect(screen.getByText('0 point réglé sur 1.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Intégrer la paie d’août 2026' }))
  expect(onIntegrer).toHaveBeenCalledWith()
  expect(appliquer).not.toHaveBeenCalled()
})

test('matricule retrouvé par le nom mais pas sûr : proposé sans être recommandé', () => {
  serveur()
  controle([point('VALEUR_MANQUANTE', 40, 'MATRICULE', { proposition: { corrections: [
    { valeur: 'EMP118', libelle: 'Reprendre le matricule de KAMGA Luc (EMP118)', sur: false }] } })], 'donnees')
  const carte = screen.getByRole('article', { name: /MATRICULE/ })
  expect(within(carte).queryByRole('radio', { checked: true })).toBeNull()
  expect(within(carte).getByRole('radio', { name: /Reprendre le matricule de KAMGA Luc/ })).not.toBeChecked()
})

test('groupe 6 : une ligne par type avec son nombre ; « Refuser » enregistre le refus de tous ses cas', async () => {
  const { appliquer } = serveur()
  const auto = { gravite: 'avertissement' as const }
  controle([
    point('NORMALISE', 40, 'Service', { ...auto, message: 'Écrit « sav pl », repris comme « SAV PL ».' }),
    point('NORMALISE', 41, 'Service', { ...auto, message: 'Écrit « sav pl », repris comme « SAV PL ».' }),
    point('ENTETE_INCONNU', 1, 'Prime X', { ...auto, message: 'Colonne inconnue, ignorée à l’import.' }),
  ], 'auto')
  const liste = document.querySelector<HTMLElement>('.auto-liste')!
  expect(within(liste).getByText(/Service : écriture harmonisée avec la liste/)).toBeInTheDocument()
  expect(within(liste).getByText('Colonnes du fichier non utilisées par l’application')).toBeInTheDocument()
  // Un seul « Refuser » : les colonnes non utilisées ne se refusent pas.
  const refuser = screen.getAllByRole('button', { name: /^Refuser/ })
  expect(refuser).toHaveLength(1)
  expect(refuser[0]).toHaveAccessibleName(/\(2\)$/)
  fireEvent.click(refuser[0])
  fireEvent.click(refuser[0])  // double clic : un seul envoi
  await vi.waitFor(() => expect(appliquer).toHaveBeenCalledWith(7, envoi({ ignores: ['!40|Service', '!41|Service'] })))
  expect(appliquer).toHaveBeenCalledTimes(1)
  expect(await screen.findByText('Corrections refusées : les 2 cas sont ajoutés aux données à corriger.')).toBeInTheDocument()
})

test('groupe 6 : refus en échec, pas de message de succès et rien ne reste en attente', async () => {
  const { appliquer } = serveur()
  appliquer.mockRejectedValue(new Error('Enregistrement impossible'))
  controle([point('TEXTE_CONVERTI', 40, 'Formation', { gravite: 'avertissement' })], 'auto')
  fireEvent.click(screen.getByRole('button', { name: /^Refuser/ }))
  expect(await screen.findByText('Enregistrement impossible')).toBeInTheDocument()
  expect(screen.queryByText(/Corrections refusées/)).toBeNull()
  expect(screen.getByRole('button', { name: /^Refuser/ })).toBeEnabled()
})

test('groupe 6 : espaces retirés et matricules réécrits, deux types distincts', () => {
  serveur()
  const auto = { gravite: 'avertissement' as const }
  controle([
    point('NORMALISE', 40, 'MATRICULE', { ...auto, valeur: "' EMP040 '", message: 'Espaces en trop supprimés.' }),
    point('NORMALISE', 41, 'MATRICULE', { ...auto, valeur: 'emp041', message: 'Écrit « emp041 », repris comme « EMP041 ».' }),
  ], 'auto')
  const liste = document.querySelector<HTMLElement>('.auto-liste')!
  expect(within(liste).getByText(/Espaces en trop retirés des matricules/)).toBeInTheDocument()
  expect(within(liste).getByText(/Matricules réécrits comme dans le registre/)).toBeInTheDocument()
})

test('matricule retrouvé par le nom, sûr : la solution est recommandée', () => {
  serveur()
  controle([point('VALEUR_MANQUANTE', 40, 'MATRICULE', { proposition: { corrections: [
    { valeur: 'EMP118', libelle: 'Reprendre le matricule de KAMGA Luc (EMP118)', sur: true }] } })], 'donnees')
  const carte = screen.getByRole('article', { name: /MATRICULE/ })
  expect(within(carte).queryByText('Aucune proposition : choisissez une solution.')).toBeNull()
  expect(within(carte).getByRole('radio', { name: /Reprendre le matricule de KAMGA Luc/ })).toBeChecked()
})

test('montant ambigu : le montant du dernier mois enregistré est rappelé', () => {
  serveur()
  controle([point('SEPARATEUR_AMBIGU', 40, 'Formation', { valeur: '45.000', proposition: {
    corrections: [{ valeur: '45000', libelle: 'Lire 45 000' }, { valeur: '45', libelle: 'Lire 45' }],
    avant: { valeur: '45 000', periode: 'juillet 2026' } } })], 'donnees')
  expect(screen.getAllByText(/Montant de juillet 2026 : 45 000\./).length).toBeGreaterThan(0)
})

test('emploi sans activité : activité majoritaire sûre présélectionnée, avec sa part', () => {
  serveur()
  controle([point('POSTE_SANS_ACTIVITE', 40, 'Poste', { valeur: 'Comptable', proposition: { dimension: 'poste',
    activite: { valeur: 'Front office', part: 86, departement: 'Atelier', sur: true } } })], 'referentiels')
  fireEvent.click(screen.getByRole('radio', { name: /Lui donner l’activité/ }))
  expect(screen.getByRole('combobox', { name: 'Lui donner l’activité' })).toHaveValue('Front office')
  expect(screen.getByText('Les emplois du département Atelier sont à 86 % en Front office.')).toBeInTheDocument()
})

test('alerte : intégration non terminée, import à corriger, contrôle à reprendre', () => {
  const base = { fichier_nom: 'BrutFinal0826.csv', code: null, raison: '', action: 'Terminer l’intégration' }
  const texte = (lot: Partial<ImportATraiter>) => {
    const { unmount } = render(<MemoryRouter><AlerteImport lots={[{ id: 1, statut: 'pret', mois: 'août 2026', ...base, ...lot }]} /></MemoryRouter>)
    const t = screen.getByRole('status').textContent
    expect(screen.getByRole('status')).toHaveClass('alerte-import')
    unmount()
    return t
  }
  expect(texte({})).toBe('Intégration de la paie d’août 2026 non terminée. Les contrôles sont faits ; il reste à intégrer le fichier.Terminer l’intégration')
  expect(texte({ statut: 'rejete', nb_bloquants: 2, action: 'Corriger' })).toBe('Import de la paie d’août 2026 à corriger. 2 problèmes bloquent l’intégration de BrutFinal0826.csv.Corriger')
  expect(texte({ statut: 'rejete', nb_bloquants: 1, action: 'Corriger' })).toBe('Import de la paie d’août 2026 à corriger. 1 problème bloque l’intégration de BrutFinal0826.csv.Corriger')
  expect(texte({ statut: 'rejete', nb_bloquants: 0, action: 'Corriger' })).toBe('Import de la paie d’août 2026 à corriger. Le contrôle de BrutFinal0826.csv est à reprendre.Corriger')
})

test('complément manquant (activité d’un emploi) : la carte ne s’applique pas, rien d’incomplet n’est intégré', () => {
  const { appliquer } = serveur()
  const onIntegrer = controle([point('POSTE_SANS_ACTIVITE', 40, 'Poste', { gravite: 'avertissement', valeur: 'Comptable', proposition: {
    dimension: 'poste' } })], 'referentiels')
  fireEvent.click(screen.getByRole('radio', { name: /Lui donner l’activité/ }))
  expect(screen.getByRole('combobox', { name: 'Lui donner l’activité' })).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Appliquer' })).toBeDisabled()
  // Rien en attente : « Intégrer » part sans envoyer d'emploi sans activité.
  fireEvent.click(integrer())
  expect(onIntegrer).toHaveBeenCalledTimes(1)
  expect(appliquer).not.toHaveBeenCalled()
})

test('groupe 6 : refus avec un changement en attente, envoyé avec le refus et gardé en cas d’échec', async () => {
  const auto = point('TEXTE_CONVERTI', 41, 'Formation', { gravite: 'avertissement' })
  const contrat = point('VALEUR_MANQUANTE', 40, 'Type Contrat', { gravite: 'avertissement', ...CDD })
  const { appliquer } = serveur([auto])
  appliquer.mockRejectedValueOnce(new Error('Enregistrement impossible'))
  const vue = (ouvert: string) => (
    <QueryClientProvider client={client}>
      <PointsAttention disposition="groupes" lotId={7} afficherLigne ouvert={ouvert} onOuvrir={() => {}} anomalies={[contrat, auto]}
        mois="août 2026" onIntegrer={vi.fn()} />
    </QueryClientProvider>
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { rerender } = render(vue('donnees'))
  await appliquerCdd()
  rerender(vue('auto'))
  const refuser = () => screen.getByRole('button', { name: /^Refuser/ })
  await vi.waitFor(() => expect(refuser()).toBeEnabled())
  fireEvent.click(refuser())
  expect(await screen.findByText('Enregistrement impossible')).toBeInTheDocument()
  await vi.waitFor(() => expect(refuser()).toBeEnabled())
  fireEvent.click(refuser())
  expect(await screen.findByText(/Corrections refusées/)).toBeInTheDocument()
  // Les deux envois portent le contrat CDD : le changement en attente part avec le refus et survit à l'échec.
  expect(appliquer).toHaveBeenCalledTimes(2)
  for (const [, corps] of appliquer.mock.calls) expect(JSON.stringify(corps)).toContain('CDD')
})

test('emploi remplacé par un autre emploi sans activité : le 1er est réglé, le point du 2e reste le sien', async () => {
  const commercial = point('POSTE_SANS_ACTIVITE', 2, 'Poste', { valeur: 'Commercial', message: 'Commercial sans activité', proposition: { dimension: 'poste', lignes: [2, 23] } })
  const chauffeur = point('POSTE_SANS_ACTIVITE', 11, 'Poste', { valeur: 'Chauffeur', message: 'Chauffeur sans activité', proposition: { dimension: 'poste', lignes: [11] } })
  // Après la solution, le serveur situe le point de Chauffeur à la 1re ligne qui porte la valeur : la ligne 2.
  const { simuler } = serveur([{ ...chauffeur, ligne: 2 }])
  controle([commercial, chauffeur], 'referentiels')
  fireEvent.click(screen.getByRole('radio', { name: /Retirer ces lignes de l’import/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Appliquer' }))
  // Vérification revenue : plus « Vérification… ».
  await waitFor(() => expect(simuler).toHaveBeenCalled())
  await waitFor(() => expect(screen.queryByText('Vérification…')).toBeNull())
  expect(screen.getByText(/Retirer/, { selector: '.pb-ligne.regle .txt' })).toBeInTheDocument()
  expect(screen.queryByText(/ne règle pas ce point/)).toBeNull()
  // Chauffeur reste à régler (pas « réglé » à tort), la paie reste bloquée.
  expect(await screen.findByText('Chauffeur sans activité')).toBeInTheDocument()
  expect(integrer()).toBeDisabled()
})
