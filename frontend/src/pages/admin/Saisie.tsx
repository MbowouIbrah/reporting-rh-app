import { useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { apresImport, usePilotage, type Groupe } from '../../api/pilotage'
import { useDernierePeriode, usePreparation, type Lot } from '../../api/saisie'
import Etat, { etatErreur } from '../../components/Etat'
import { Bouton, Confirmer } from '../../components/Kit'
import { MOIS } from '../../lib/format'
import type { Ligne } from '../../lib/grille'
import ApercuLot from './saisie/ApercuLot'
import AvisRattacher from '../../components/AvisRattacher'
import EnteteAdmin from '../../components/EnteteAdmin'
import BarreParcours from './saisie/BarreParcours'
import DonneesDuMois from './saisie/DonneesDuMois'
import SaisieBudgets from './saisie/SaisieBudgets'
import SaisieDonnees from './saisie/SaisieDonnees'
import { cleBrouillon, effacerBrouillon, lireBrouillon, nouveauBrouillonId } from './saisie/brouillon'
import ChoixEmployes, { selectionDefaut } from './saisie/ChoixEmployes'
import type { Enregistrement } from './saisie/Enregistre'
import GrilleSaisie, { lignesSelection } from './saisie/GrilleSaisie'
import ImportFichier from './saisie/ImportFichier'

type Etape =
  | { e: 'depart' }
  | { e: 'choix' }
  | { e: 'grille'; lignes: Ligne[]; brouillonId: string }
  | { e: 'fichier'; fichier: File; lotId?: number; moisChoisi?: { annee: number; mois: number } }
  | { e: 'apercu'; lot: Lot; depuis: 'grille' | 'fichier' }
  | { e: 'budgets' }
  | { e: 'donnees'; groupe?: Groupe }

const suivant = (a: number, m: number) => (m === 12 ? [a + 1, 1] : [a, m + 1])

export default function Saisie() {
  const qc = useQueryClient()
  const { me } = useAuth()
  // Mode « dossier » : les fichiers arrivent par le dossier de paie, le dépôt manuel disparaît du menu.
  const depotManuel = me?.import_mode !== 'dossier'
  const derniere = useDernierePeriode()
  const auj = new Date()
  const [choixPeriode, setChoixPeriode] = useState<[number, number] | null>(null)
  const propose: [number, number] = derniere.data
    ? (suivant(derniere.data.annee, derniere.data.mois) as [number, number])
    : [auj.getFullYear(), auj.getMonth() + 1]
  const [annee, mois] = choixPeriode ?? propose
  // Écran d'accueil de la saisie : année et mois dans l'adresse (liens de l'accueil, retour du navigateur).
  const [params, setParams] = useSearchParams()
  const annees = Array.from({ length: 5 }, (_, i) => auj.getFullYear() - 3 + i)
  const urlAnnee = annees.includes(Number(params.get('annee'))) ? Number(params.get('annee')) : auj.getFullYear()
  const urlMois = Number(params.get('mois')) >= 1 && Number(params.get('mois')) <= 12 ? Number(params.get('mois')) : null
  const allerA = (a: number, m: number | null) => setParams(m ? { annee: String(a), mois: String(m) } : { annee: String(a) }, { replace: true })
  // Retour au choix du mois : la frise montre le mois sur lequel on travaillait.
  const retourDepart = () => { allerA(annee, mois || null); setEtape({ e: 'depart' }) }
  // Arrivée par l'alerte « Import à traiter » : le fichier du dossier est ouvert tout de suite.
  const location = useLocation()
  const ouvrirLot = (location.state as { ouvrirLot?: { id: number; nom: string } } | null)?.ouvrirLot
  const [etape, setEtape] = useState<Etape>(() => ouvrirLot ? { e: 'fichier', fichier: new File([], ouvrirLot.nom), lotId: ouvrirLot.id } : { e: 'depart' })
  const [selection, setSelection] = useState<string[] | null>(null)
  const grille = useRef<{ lignes: Ligne[]; brouillonId: string } | null>(null)
  const navigate = useNavigate()
  // Demande consommée : un rechargement ou un retour ne rouvre pas un fichier déjà réglé.
  useEffect(() => {
    if (ouvrirLot) navigate(location.pathname, { replace: true, state: null })
  }, [ouvrirLot, navigate, location.pathname])
  // Saisie non enregistrée dans la grille de données : toute action qui la quitterait demande confirmation.
  const [sale, setSale] = useState(false)
  const [enAttente, setEnAttente] = useState<{ action: () => void } | null>(null)
  const garde = (action: () => void) => (sale ? setEnAttente({ action }) : action())
  // Valeurs lues avant la confirmation : une liste contrôlée revient à sa valeur tant que le choix n'est pas appliqué.
  const changerPeriode = (a: number, m: number) => garde(() => setChoixPeriode([a, m]))

  const prepa = usePreparation(annee, mois, etape.e === 'choix' || etape.e === 'grille')
  const pilotage = usePilotage(annee, mois, mois > 0 && etape.e === 'budgets')
  const periode = `${MOIS[mois - 1]} ${annee}`
  const cle = cleBrouillon(annee, mois)
  const [brouillon, setBrouillon] = useState(() => lireBrouillon(cle))

  const surLot = useCallback((lot: Lot) => setEtape((et) => ({ e: 'apercu', lot, depuis: et.e === 'fichier' ? 'fichier' : 'grille' })), [])
  const choisirFichier = (f: File | undefined) => f && setEtape({ e: 'fichier', fichier: f })
  // Fichier du dossier de paie : seul son nom compte, le lot est déjà créé côté serveur.
  const ouvrirDuDossier = (nom: string, lotId: number) => setEtape({ e: 'fichier', fichier: new File([], nom), lotId })
  // Enregistré : retour sur la feuille DONNEES, qui confirme et propose d'annuler.
  const fini = (lot: Lot, enregistrees: number) => {
    if (etape.e === 'apercu' && etape.depuis === 'grille') effacerBrouillon(cle)
    grille.current = null
    apresImport(qc)
    const enregistrement: Enregistrement = { lot: lot.id, fichier: lot.fichier_nom, lignes: enregistrees }
    navigate('/admin/donnees', { state: { enregistrement } })
  }


  if (etape.e === 'depart') {
    // Mois figé pour les étapes suivantes : un rafraîchissement du « dernier mois saisi » ne doit plus le déplacer.
    const ouvrir = (m: number, suite: () => void) => garde(() => { setChoixPeriode([urlAnnee, m]); suite() })
    return (
      <section className="page-ecran rapport-excel admin-excel saisie-depart renseigner">
        <EnteteAdmin page="saisie" phrase="Choisissez un mois pour voir où en sont ses données et renseigner ce qui manque." />
        {/* Colonnes du dernier fichier de paie comptées nulle part : signalées seulement sur l'année en cours. */}
        {urlAnnee === auj.getFullYear() && <AvisRattacher />}
        <DonneesDuMois
          annee={urlAnnee}
          mois={urlMois}
          annees={annees}
          depotManuel={depotManuel}
          onPeriode={allerA}
          onOuvrirLot={(nom, lotId) => garde(() => ouvrirDuDossier(nom, lotId))}
          onImporter={(f, moisChoisi) => garde(() => setEtape({ e: 'fichier', fichier: f, moisChoisi }))}
          onSaisirApplication={(m) => ouvrir(m, () => {
            const c = cleBrouillon(urlAnnee, m)
            setSelection(null)
            setBrouillon(lireBrouillon(c))
            setEtape({ e: 'choix' })
          })}
          onDonnees={(m, groupe) => ouvrir(m, () => setEtape({ e: 'donnees', groupe }))}
          onBudgets={(m) => ouvrir(m, () => setEtape({ e: 'budgets' }))}
        />
      </section>
    )
  }

  if (etape.e === 'donnees') {
    return (
      <section className="page-ecran rapport-excel saisie-donnees-page">
        <BarreParcours libelle="Choix du mois" courant={`Données — ${periode}`} onRetour={() => garde(() => { setSale(false); retourDepart() })} />
        <div className="titre-rapport saisie-donnees-titre">
          <h2 className="bandeau-titre">DONNÉES — {periode.toUpperCase()}</h2>
          <div className="filtres saisie-periode" role="group" aria-label="Mois affiché">
            <Bouton variante="secondaire" aria-label="Mois précédent" disabled={annee === annees[0] && mois === 1} onClick={() => garde(() => setChoixPeriode(mois === 1 ? [annee - 1, 12] : [annee, mois - 1]))}>
              <ChevronLeft size={16} aria-hidden />
            </Bouton>
            <label>
              Année
              <select value={annee} onChange={(e) => changerPeriode(Number(e.target.value), mois)}>
                {annees.map((a) => <option key={a}>{a}</option>)}
              </select>
            </label>
            <label>
              Mois
              <select value={mois} onChange={(e) => changerPeriode(annee, Number(e.target.value))}>
                {MOIS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </label>
            <Bouton variante="secondaire" aria-label="Mois suivant" disabled={annee === annees[annees.length - 1] && mois === 12} onClick={() => garde(() => setChoixPeriode(mois === 12 ? [annee + 1, 1] : [annee, mois + 1]))}>
              <ChevronRight size={16} aria-hidden />
            </Bouton>
          </div>
        </div>
        <SaisieDonnees annee={annee} mois={mois} periode={periode} onModifs={setSale} garde={garde} ongletInitial={etape.groupe} />
        <Confirmer
          ouvert={enAttente !== null}
          titre="Quitter sans enregistrer ?"
          confirmer="Quitter sans enregistrer"
          onConfirmer={() => {
            const a = enAttente
            setEnAttente(null)
            a?.action()
          }}
          onAnnuler={() => setEnAttente(null)}
        >
          <p>Les chiffres tapés dans la grille et non enregistrés seront perdus.</p>
        </Confirmer>
      </section>
    )
  }

  if (etape.e === 'budgets') {
    if (!pilotage.data) return <Etat type={pilotage.isError ? etatErreur(pilotage.error) : 'chargement'} onRetry={() => pilotage.refetch()} />
    return <SaisieBudgets key={periode} vue={pilotage.data} periode={periode} onRetour={retourDepart} />
  }

  if (etape.e === 'fichier') {
    // « Choisir un autre fichier » garde le mois de la ligne d'où part l'import.
    const { moisChoisi } = etape
    return <ImportFichier fichier={etape.fichier} lotId={etape.lotId} moisChoisi={moisChoisi} onLot={surLot} onAutre={(f) => f && setEtape({ e: 'fichier', fichier: f, moisChoisi })} onRetour={() => setEtape({ e: 'depart' })} onOuvrirLot={ouvrirDuDossier} />
  }

  if (etape.e === 'apercu') {
    const retour = () => (etape.depuis === 'grille' && grille.current ? setEtape({ e: 'grille', ...grille.current }) : setEtape({ e: 'depart' }))
    return <ApercuLot lot={etape.lot} parcours={etape.depuis} onRetour={retour} onFini={fini} onAnomalies={(l) => ouvrirDuDossier(l.fichier_nom, l.id)} />
  }

  if (prepa.isLoading) return <Etat type="chargement" />
  if (prepa.isError || !prepa.data) return <Etat type={etatErreur(prepa.error)} onRetry={() => prepa.refetch()} />
  const p = prepa.data

  if (etape.e === 'choix') {
    return (
      <ChoixEmployes
        prepa={p}
        selection={selection ?? (brouillon ? brouillon.lignes.filter((l) => l._connu).map((l) => l.matricule) : selectionDefaut(p))}
        brouillon={brouillon}
        onRetour={retourDepart}
        onReprendre={() => brouillon && setEtape({ e: 'grille', lignes: brouillon.lignes, brouillonId: brouillon.id })}
        onOublier={() => { effacerBrouillon(cle); setBrouillon(null) }}
        onImporter={choisirFichier}
        onValider={(mats, nouveaux) => {
          setSelection(mats)
          // Saisie en cours : on garde ce qui est déjà tapé, on ajoute les cochés et les nouveaux employés, on retire les décochés.
          const enCours = [...(brouillon?.lignes.filter((l) => l._connu) ?? []), ...nouveaux]
          setEtape({ e: 'grille', lignes: lignesSelection(p, mats, enCours), brouillonId: brouillon?.id ?? nouveauBrouillonId() })
        }}
      />
    )
  }

  return (
    <GrilleSaisie
      key={etape.brouillonId}
      prepa={p}
      lignesInitiales={etape.lignes}
      brouillonId={etape.brouillonId}
      onImporter={choisirFichier}
      onRetour={() => { setBrouillon(lireBrouillon(cle)); setEtape({ e: 'choix' }) }}
      onLot={(lot) => {
        grille.current = { lignes: lireBrouillon(cle)?.lignes ?? etape.lignes, brouillonId: etape.brouillonId }
        surLot(lot)
      }}
    />
  )
}
