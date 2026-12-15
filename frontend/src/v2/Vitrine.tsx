import { useEffect, useState } from 'react'
import Badge from './Badge'
import Bouton from './Bouton'
import EnteteEcran from './EnteteEcran'
import { SEP } from '../lib/format'
import Onglets from './Onglets'
import Progressif, { LigneContexte, Val } from './Progressif'
import { useChargement } from './useChargement'
import FiltresV2 from './filtres/FiltresV2'
import { useFiltres } from '../hooks/useFiltres'
import { useSalaries } from '../hooks/useSalaries'

type Vue = 'boutons' | 'badges' | 'tableau' | 'etats' | 'filtres'

/** Filtres réels (période, comparaison, listes de l'API), comme sur Graphes. */
function DemoFiltres() {
  const f = useFiltres({ avecMois: false, comparaison: 'annee', selections: true })
  const s = useSalaries(f.filtres?.annee, f.calendrier, f.filtres?.du, f.filtres?.au)
  return <FiltresV2 f={f} salaries={f.garderSalaries(s)} avecProfil />
}

const LIGNES: [string, number, number][] = [
  ['Siège', 1248, 1190],
  ['Agence Nord', 812, 845],
  ['Agence Sud', 655, 655],
]
const fmt = (n: number) => n.toLocaleString('fr-FR').replace(/\s/g, SEP)
const evo = (n: number, n1: number) => {
  const p = ((n - n1) / n1) * 100
  const c = p > 0 ? 'hausse' : p < 0 ? 'baisse' : 'stable'
  return <span className={`var ${c}`}>{p === 0 ? '=' : `${p > 0 ? '+' : ''}${p.toFixed(1).replace('.', ',')} %`}</span>
}

/** Vitrine des composants globaux v2 (développement seulement) : pour les comparer à la maquette. */
export default function Vitrine() {
  const [vue, setVue] = useState<Vue>('boutons')
  return (
    <>
      <EnteteEcran
        titre="Composants"
        sousTitre="Pièces communes à tous les écrans, copiées de la maquette."
        actions={
          <>
            <Bouton compact>Copier le lien</Bouton>
            <Bouton compact>Exporter (Excel)</Bouton>
          </>
        }
        bas={
          <div className="entete-onglets">
            <Onglets
              libelle="Composants"
              panneau="vitrine"
              actif={vue}
              onChange={setVue}
              onglets={[
                { cle: 'boutons', libelle: 'Boutons' },
                { cle: 'badges', libelle: 'Badges' },
                { cle: 'tableau', libelle: 'Tableau' },
                { cle: 'etats', libelle: 'États' },
                { cle: 'filtres', libelle: 'Filtres' },
              ]}
            />
            {vue === 'filtres' && <DemoFiltres />}
          </div>
        }
      />
      <main className="page" id="vitrine" role="tabpanel">
        {vue === 'boutons' && (
          <div className="actions">
            <Bouton variante="principal">Enregistrer</Bouton>
            <Bouton>Annuler</Bouton>
            <Bouton variante="lien">
              Voir le détail <span className="chev" aria-hidden="true">›</span>
            </Bouton>
            <Bouton variante="principal" compact>Publier</Bouton>
            <Bouton compact>Exporter</Bouton>
            <Bouton disabled>Indisponible</Bouton>
          </div>
        )}
        {vue === 'badges' && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {['Validé', 'Actif', 'À renseigner', 'Incomplet', 'En attente', 'À venir', 'À corriger', 'Inactif'].map((t) => (
              <Badge key={t} texte={t} />
            ))}
          </div>
        )}
        {vue === 'tableau' && <Tableau />}
        {vue === 'etats' && <DemoEtats />}
      </main>
    </>
  )
}

/** Tableau type : les valeurs passent par <Val> (pavés pendant un chargement progressif). */
function Tableau() {
  const tot = LIGNES.reduce((s, [, n, n1]) => [s[0] + n, s[1] + n1], [0, 0])
  return (
    <table className="dense">
      <thead>
        <tr>
          <th>Site</th>
          <th className="n">2026</th>
          <th className="n">2025</th>
          <th className="n">Évolution</th>
        </tr>
      </thead>
      <tbody>
        {LIGNES.map(([l, n, n1], i) => (
          <tr key={l}>
            <td>{l}</td>
            <td className="n"><Val ms={i * 50}>{fmt(n)}</Val></td>
            <td className="n"><Val ms={i * 50}>{fmt(n1)}</Val></td>
            <td className="n"><Val ms={i * 50}>{evo(n, n1)}</Val></td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>Total</td>
          <td className="n"><Val ms={150}>{fmt(tot[0])}</Val></td>
          <td className="n"><Val ms={150}>{fmt(tot[1])}</Val></td>
          <td className="n"><Val ms={150}>{evo(tot[0], tot[1])}</Val></td>
        </tr>
      </tfoot>
    </table>
  )
}

type Scenario = 'premier' | 'lent' | 'filtre' | 'vide' | 'erreur'

/** Rejoue les états d'un écran avec les temps de la maquette (simuler() l.1408). */
function DemoEtats() {
  const [occupe, setOccupe] = useState(false)
  const [deja, setDeja] = useState(true)
  const [fin, setFin] = useState<'donnees' | 'vide' | 'erreur'>('donnees')
  const [lance, setLance] = useState<{ duree: number; n: number } | null>(null)
  const chargement = useChargement(occupe, deja)
  useEffect(() => {
    if (!lance) return
    const id = setTimeout(() => setOccupe(false), lance.duree)
    return () => clearTimeout(id)
  }, [lance])
  const jouer = (s: Scenario) => {
    setDeja(s === 'filtre')
    setFin(s === 'vide' ? 'vide' : s === 'erreur' ? 'erreur' : 'donnees')
    setOccupe(true)
    setLance({ duree: s === 'lent' ? 12000 : s === 'filtre' ? 2500 : 4000, n: (lance?.n ?? 0) + 1 })
  }
  return (
    <>
      <div className="actions" style={{ marginBottom: 24 }}>
        <Bouton compact onClick={() => jouer('premier')}>Premier chargement</Bouton>
        <Bouton compact onClick={() => jouer('lent')}>Chargement lent (12 s)</Bouton>
        <Bouton compact onClick={() => jouer('filtre')}>Changement de filtre</Bouton>
        <Bouton compact onClick={() => jouer('vide')}>Vide</Bouton>
        <Bouton compact onClick={() => jouer('erreur')}>Erreur</Bouton>
      </div>
      <Progressif
        chargement={chargement}
        erreur={fin === 'erreur'}
        onReessayer={() => jouer('premier')}
        vide={fin === 'vide' && { titre: 'Aucune donnée pour févr. 2026.', texte: 'La paie de cette période n’est pas encore publiée. Les chiffres apparaîtront ici dès sa publication.', actions: <><Bouton variante="principal" compact>Voir le dernier mois publié</Bouton><Bouton compact>Changer de période</Bouton></> }}
      >
        <LigneContexte periode="févr. 2026" comparaison="févr. 2025" />
        <Tableau />
      </Progressif>
    </>
  )
}
