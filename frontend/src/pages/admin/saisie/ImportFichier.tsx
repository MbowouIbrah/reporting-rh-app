import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, queryRetry } from '../../../api/client'
import { deciderFichier, envoyerFichier, lireAnomalies, lireLot, problemeDuLot, urlRapport, useImportsATraiter, type Lot, type ProblemeFichier } from '../../../api/saisie'
import EntetePage from '../../../components/EntetePage'
import { Bouton, ChoixFichier } from '../../../components/Kit'
import { MOIS, PaieDe, paieDe, recuLe } from '../../../lib/format'
import CarteFichier, { type DecisionFichier } from './CarteFichier'
import Etapes from './Etapes'
import FormulesRefusees, { CODES_FORMULE } from './FormulesRefusees'
import ControleGroupes, { ControleSquelette, TeteGroupe } from './ControleGroupes'
import { useAttente } from '../../../hooks/useAttente'
import PointsAttention, { aConfirmer, GROUPES_CONTROLE, groupeAOuvrir } from './PointsAttention'

const ACCEPT = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
/** Fichier à importer : classeur Excel ou export de paie. */
const ACCEPT_IMPORT = `${ACCEPT},.csv,text/csv`
/** Réponse du serveur quand le nom d'un fichier de paie ne donne pas le mois. */
const MOIS_INTROUVABLE = /^Mois du fichier introuvable/

interface Props {
  fichier: File
  /** Lot déjà créé (fichier du dossier de paie) : il est ouvert sans renvoyer le fichier. */
  lotId?: number
  /** Mois de la ligne d'où part l'import (Renseigner) : il fait foi, pas le nom du fichier. */
  moisChoisi?: { annee: number; mois: number; confirme?: boolean }
  onLot: (lot: Lot) => void
  onAutre: (f: File | undefined) => void
  onRetour: () => void
  /** Ouvre un autre lot du dossier : nouveau fichier du mois reçu pendant le contrôle. */
  onOuvrirLot?: (nom: string, lotId: number) => void
}

/** Analyse d'un fichier : prêt -> aperçu ; refusé -> erreurs à corriger dans Excel, rapport téléchargeable. */
export default function ImportFichier({ fichier, lotId, moisChoisi, onLot, onAutre, onRetour, onOuvrirLot }: Props) {
  // `probleme` : fichier entier non lu (groupe 0) ; `lot` s'il vient du dossier de paie, rien pour un envoi manuel.
  const [etat, setEtat] = useState<{ lot?: Lot; erreur?: string; modifications?: number; moisAChoisir?: boolean; avertiMois?: ProblemeFichier; probleme?: { pb: ProblemeFichier; lot?: Lot } }>({})
  // Hauteur de la bande collante, reprise par la liste des groupes (collante sous la bande).
  const bandeRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const b = bandeRef.current
    if (!b || typeof ResizeObserver === 'undefined') return
    const mesurer = () => b.parentElement?.style.setProperty('--bande', `${b.offsetHeight}px`)
    mesurer()
    const o = new ResizeObserver(mesurer)
    o.observe(b)
    return () => o.disconnect()
  }, [])
  const [occupe, setOccupe] = useState(false)
  const qc = useQueryClient()
  // Choix fait pour ce fichier-là seulement : un autre fichier repose la question.
  const [reprise, setReprise] = useState<{ fichier: File; choix: 'reprendre' | 'recommencer' }>()
  const choix = reprise?.fichier === fichier ? reprise.choix : undefined
  // Mois choisi pour ce fichier-là seulement (export de paie dont le nom n'indique pas le mois).
  const [periode, setPeriode] = useState<{ fichier: File; annee: number; mois: number; confirme?: boolean }>()
  const [saisie, setSaisie] = useState({ annee: String(new Date().getFullYear()), mois: '' })
  const mois = periode?.fichier === fichier ? { annee: periode.annee, mois: periode.mois, confirme: periode.confirme } : moisChoisi
  // Groupe ouvert par l'utilisateur ; sinon le premier qui a quelque chose à traiter.
  const [volet, setVolet] = useState<string>()
  const [pied, setPied] = useState<HTMLElement | null>(null)
  const input = useRef<HTMLInputElement>(null)

  // Lot prêt : on n'avance que si aucun point « à confirmer » n'attend de solution.
  const avancer = useCallback(async (l: Lot, actif: () => boolean = () => true) => {
    const pb = l.statut === 'rejete' ? problemeDuLot(l) : undefined
    if (pb) return setEtat({ probleme: { pb, lot: l } })
    if (l.statut !== 'pret') return setEtat({ lot: l })
    const anos = await lireAnomalies(l.id)
    if (!actif()) return
    if (!anos.some(aConfirmer)) return onLot(l)
    setEtat({ lot: l })
  }, [onLot])

  useEffect(() => {
    let actif = true
    setEtat({})
    const demande = lotId !== undefined ? lireLot(lotId) : envoyerFichier(fichier, choix, mois)
    demande
      .then((lot) => (actif ? avancer(lot, () => actif) : undefined))
      .catch((e) => {
        if (!actif) return
        if (e instanceof ApiError && e.status === 422 && MOIS_INTROUVABLE.test(e.message)) return setEtat({ moisAChoisir: true })
        const deja = e instanceof ApiError && e.status === 409
        const pb = deja ? (e.info?.fichier as ProblemeFichier | undefined) : undefined
        // Mois choisi dans Renseigner : un fichier qui semble d'un autre mois n'est qu'un avertissement.
        if (pb && moisChoisi && pb.code.startsWith('MOIS_')) return setEtat({ avertiMois: pb })
        if (pb) return setEtat({ probleme: { pb } })
        if (deja && e.info?.reprise) return setEtat({ modifications: Number(e.info.modifications) })
        setEtat({ erreur: deja ? 'Ce fichier a déjà été importé et enregistré.' : e instanceof Error ? e.message : 'Fichier illisible.' })
      })
    return () => { actif = false }
  }, [fichier, lotId, choix, mois?.annee, mois?.mois, mois?.confirme, moisChoisi, avancer])

  // Choix sur le fichier entier : fichier du dossier -> décision du serveur ; envoi manuel -> renvoi avec le mois.
  const appliquer = async (c: DecisionFichier) => {
    const pbLot = etat.probleme?.lot
    if (!pbLot) {
      if (c.action === 'lire' && c.annee && c.mois) return setPeriode({ fichier, annee: c.annee, mois: c.mois, confirme: true })
      return onRetour()
    }
    setOccupe(true)
    try {
      const l = await deciderFichier(pbLot.id, c)
      // Alerte, compteur du menu et liste du dossier relus tout de suite.
      void qc.invalidateQueries({ queryKey: ['saisie', 'a-traiter'] })
      void qc.invalidateQueries({ queryKey: ['saisie', 'dossier'] })
      // « Garder le fichier en cours » : le nouveau lot est annulé, on rouvre le contrôle en cours.
      const enCours = etat.probleme?.pb.autre_lot_id
      if (l.statut === 'annule' && c.action === 'garder' && enCours && onOuvrirLot) return onOuvrirLot(fichier.name, enCours)
      if (l.statut === 'annule') return onRetour()
      await avancer(l)
    } catch (e) {
      setEtat({ erreur: e instanceof Error ? e.message : 'Choix impossible.' })
    } finally {
      setOccupe(false)
    }
  }

  const lot = etat.lot
  const anomalies = useQuery({
    queryKey: ['saisie', 'anomalies', lot?.id],
    queryFn: () => lireAnomalies(lot!.id),
    enabled: !!lot,
    retry: queryRetry,
  })
  const formules = !!anomalies.data?.some((a) => CODES_FORMULE.includes(a.code))
  const pret = lot?.statut === 'pret'
  const nbConfirmer = anomalies.data?.filter(aConfirmer).length ?? 0
  // Nouveau fichier du même mois reçu pendant le contrôle : il attend le choix « garder / remplacer » (relu toutes les 15 s).
  const recus = useImportsATraiter(!!lot && !!onOuvrirLot, 15_000)
  const nouveau = lot ? recus.data?.find((x) => x.code === 'SECOND_FICHIER' && x.autre_lot_id === lot.id) : undefined
  // Mois affiché dès la lecture : celui du lot, sinon celui choisi dans Renseigner.
  const moisPaie = lot?.mois ?? (mois ? `${MOIS[mois.mois - 1].toLowerCase()} ${mois.annee}` : undefined)
  // Lecture en cours (y compris lot reçu mais points pas encore lus) : page du contrôle en squelette.
  const lecture = !etat.erreur && !etat.probleme && !etat.avertiMois && etat.modifications === undefined && !etat.moisAChoisir
    && (!lot || (!anomalies.data && !anomalies.isError))
  const [premier, relais] = useAttente(lecture)
  const Paie = PaieDe(moisPaie)
  // Sous-titre de la bande : fichier, mois confirmé, réception, salariés, rapport ; « rien n’est enregistré » s'il n'est pas lu.
  const lotFichier = lot ?? etat.probleme?.lot
  const recu = recuLe(lotFichier?.cree_le, true)
  const sous = [
    lotFichier?.fichier_nom ?? fichier.name,
    premier ? 'lecture en cours' : '',
    lot?.mois_confirme && moisPaie ? `mois confirmé par vous : ${moisPaie}` : '',
    recu ? `reçu le ${recu}` : '',
    lot ? `${lot.nb_lignes} ligne${lot.nb_lignes > 1 ? 's' : ''}` : etat.probleme ? 'rien n’est enregistré' : '',
  ].filter(Boolean).join(' · ')

  return (
    <section className={`page-ecran rapport-excel saisie-apercu${premier ? ' chargement' : ''}${relais ? ' relais' : ''}`} aria-busy={premier || undefined}>
      {/* Bande collante (maquette du parcours paie) : retour, titre du mois, sous-titre ; étapes à droite. */}
      {/* En-tête commun des pages (fil, titre, contexte), étapes à droite ; collant pendant le contrôle. */}
      <div className="bande-controle" ref={bandeRef}>
        <EntetePage
          fil={[{ lib: 'Administration', to: '/admin' }, { lib: 'Renseigner des données', onClick: onRetour }]}
          courante="Contrôle de la paie"
          titre={etat.erreur ? `Fichier non intégré — ${moisPaie ?? fichier.name}` : `Contrôle de la paie${moisPaie ? ` — ${moisPaie}` : ''}`}
          section="Administration"
          meta={lot && !premier
            ? <a className="bouton bouton-lien" href={urlRapport(lot.id)} title={sous} download><span aria-hidden="true">⭳ </span>Rapport d’anomalies<span className="sr-only"> (fichier Excel)</span></a>
            : <span className="meta-txt" title={sous}>{sous}</span>}
          actions={<Etapes parcours="fichier" actuelle={lot && !premier ? 2 : 1} />}
        />
      </div>
      {/* Région toujours montée : « fichier non lu » est annoncé dès que le problème apparaît (WCAG 4.1.3). */}
      <p className="sr-only" role="status">{etat.probleme ? `Fichier non lu : ${etat.probleme.pb.titre}. Rien n’est enregistré.` : ''}</p>
      {etat.probleme && (
        <>
          <ControleGroupes onChoisir={() => {}} actif="fichier" progression="Les lignes seront contrôlées une fois le fichier lisible."
            etat={{ texte: 'Paie bloquée : le fichier n’est pas lisible.', ton: 'ko' }}
            items={[{ id: 'fichier', titre: 'Le fichier', compte: { texte: '1 à régler', ton: 'ko' } },
              ...GROUPES_CONTROLE.map((g) => ({ ...g, desactive: true }))]}>
            <TeteGroupe titre="Le fichier" aide="Tant que ce point n’est pas réglé, aucune ligne n’est lue et rien n’est enregistré." />
            <CarteFichier key={`${etat.probleme.lot?.id ?? 'envoi'}-${etat.probleme.pb.code}`} probleme={etat.probleme.pb} occupe={occupe} onAppliquer={(c) => void appliquer(c)} />
          </ControleGroupes>
        </>
      )}
      {etat.avertiMois && moisChoisi && (
        <div className="bandeau ko" role="alert" aria-label="Mois du fichier">
          <span>
            <strong>Ce fichier semble correspondre à un autre mois.</strong> Il sera intégré comme {paieDe(`${MOIS[moisChoisi.mois - 1].toLowerCase()} ${moisChoisi.annee}`)}, le mois choisi.
            {etat.avertiMois.indices.length > 0 && <ul className="bandeau-indices">{etat.avertiMois.indices.map((t) => <li key={t}>{t}</li>)}</ul>}
          </span>
          <Bouton onClick={() => setPeriode({ fichier, ...moisChoisi, confirme: true })}>Poursuivre quand même</Bouton>
          <button type="button" className="bouton bouton-lien" onClick={onRetour}>Annuler</button>
        </div>
      )}
      {etat.modifications !== undefined && (
        <p className="bandeau ko" role="status">
          <span>
            Ce fichier est déjà en cours de vérification, avec {etat.modifications} modification{etat.modifications > 1 ? 's' : ''} enregistrée{etat.modifications > 1 ? 's' : ''}.
          </span>
          <Bouton variante="secondaire" onClick={() => setReprise({ fichier, choix: 'reprendre' })}>Reprendre la vérification</Bouton>
          <button type="button" className="bouton bouton-lien" onClick={() => setReprise({ fichier, choix: 'recommencer' })}>Tout annuler et recommencer</button>
        </p>
      )}
      {etat.moisAChoisir && (
        <form className="bandeau ko" aria-label="Mois du fichier" onSubmit={(e) => {
          e.preventDefault()
          setPeriode({ fichier, annee: Number(saisie.annee), mois: Number(saisie.mois) })
        }}>
          <span>Le nom du fichier n’indique pas le mois (modèle : BrutFinal1026.csv, pour octobre 2026). Choisissez le mois à importer.</span>
          <label className="decision">
            <span>Mois</span>
            <select value={saisie.mois} onChange={(e) => setSaisie({ ...saisie, mois: e.target.value })}>
              <option value="" disabled>Choisir…</option>
              {MOIS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </label>
          <label className="decision">
            <span>Année</span>
            <input type="number" min={2000} max={2100} value={saisie.annee} onChange={(e) => setSaisie({ ...saisie, annee: e.target.value })} />
          </label>
          <button type="submit" className="bouton bouton-primaire" disabled={!saisie.mois || !saisie.annee}>Importer ce mois</button>
        </form>
      )}
      {nouveau && onOuvrirLot && (
        <div className="bandeau ko" role="alert" aria-label="Nouveau fichier reçu">
          <span>
            <strong>Nouveau fichier reçu pendant le contrôle.</strong> {nouveau.phrase ?? `${nouveau.fichier_nom} vient d’être déposé.`} Rien n’est perdu tant que vous n’avez pas choisi.
          </span>
          <Bouton onClick={() => onOuvrirLot(nouveau.fichier_nom, nouveau.id)}>Choisir le fichier à garder</Bouton>
        </div>
      )}
      {premier && <ControleSquelette groupes={GROUPES_CONTROLE} />}
      {(etat.erreur || (lot && formules && !premier)) && (
        <p className={pret && !etat.erreur ? 'bandeau' : 'bandeau ko'} role={pret && !etat.erreur ? 'status' : 'alert'}>
          {etat.erreur ?? (pret ? `${Paie} est prête à intégrer. Toutes les anomalies bloquantes sont traitées${nbConfirmer > 0 ? ` ; ${nbConfirmer > 1 ? `${nbConfirmer} points restent` : 'un point reste'} à vérifier, puis cliquez` : ' : cliquez'} sur « Intégrer ». Rien n’est intégré pour l’instant.` : formules ? 'Fichier refusé : des formules n’ont pas de valeur utilisable. Corrigez le fichier dans Excel, puis importez-le de nouveau. Rien n’est enregistré.' : `${Paie} est bloquée : ${lot!.nb_bloquants ? `${lot!.nb_bloquants} anomalie${lot!.nb_bloquants > 1 ? 's' : ''} bloquante${lot!.nb_bloquants > 1 ? 's' : ''} à corriger` : 'contrôle à reprendre'}. Rien n’est intégré pour l’instant.`)}
        </p>
      )}
      {lot && formules && !premier && <FormulesRefusees anomalies={anomalies.data!} />}
      {lot && !formules && !premier && (
        anomalies.data && <PointsAttention anomalies={anomalies.data} lotId={lot?.id} onLot={(l) => void avancer(l).catch((e) => setEtat({ erreur: e instanceof Error ? e.message : 'Erreur.' }))}
          afficherLigne disposition="groupes" ouvert={volet ?? groupeAOuvrir(anomalies.data) ?? null} onOuvrir={setVolet} pied={pied}
          mois={moisPaie} pret={pret} onIntegrer={(l) => onLot(l ?? lot)} />
      )}
      {/* Liens à gauche ; à droite, les actions posées par le contrôle (« Intégrer » est dans la colonne des groupes). */}
      <div className="saisie-pied">
        <span className="pied-liens">
          {(lot || etat.erreur || etat.moisAChoisir || etat.probleme || etat.avertiMois) && <ChoixFichier variante="lien" libelle="Choisir un autre fichier" accept={ACCEPT_IMPORT} inputRef={input} onFichier={onAutre} />}
        </span>
        <span ref={setPied} className="pied-actions" />
      </div>
    </section>
  )
}

export { ACCEPT, ACCEPT_IMPORT }
