import { useState } from 'react'
import Badge from './Badge'
import Bouton from './Bouton'
import EnteteEcran from './EnteteEcran'
import { SEP } from '../lib/format'
import Onglets from './Onglets'

type Vue = 'boutons' | 'badges' | 'tableau'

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
  const tot = LIGNES.reduce((s, [, n, n1]) => [s[0] + n, s[1] + n1], [0, 0])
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
              ]}
            />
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
        {vue === 'tableau' && (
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
              {LIGNES.map(([l, n, n1]) => (
                <tr key={l}>
                  <td>{l}</td>
                  <td className="n">{fmt(n)}</td>
                  <td className="n">{fmt(n1)}</td>
                  <td className="n">{evo(n, n1)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="n">{fmt(tot[0])}</td>
                <td className="n">{fmt(tot[1])}</td>
                <td className="n">{evo(tot[0], tot[1])}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </main>
    </>
  )
}
