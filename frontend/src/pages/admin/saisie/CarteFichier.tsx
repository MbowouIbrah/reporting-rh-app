import { useId, useState } from 'react'
import type { ProblemeFichier } from '../../../api/saisie'
import { Bouton } from '../../../components/Kit'
import { MOIS } from '../../../lib/format'

/** Choix appliqué : action du serveur, avec le mois quand le fichier est lu. */
export interface DecisionFichier {
  action: 'lire' | 'ecarter' | 'garder' | 'remplacer'
  annee?: number
  mois?: number
}

interface Props {
  probleme: ProblemeFichier
  /** Appliquer est désactivé pendant l'envoi du choix. */
  occupe?: boolean
  onAppliquer: (choix: DecisionFichier) => void
}

/** Groupe 0 « Le fichier » : le fichier n'est pas lu tant que ce point n'est pas réglé. Même carte qu'une
 *  anomalie : phrase, indices, proposition, solutions en choix exclusifs (la première recommandée), Appliquer. */
export default function CarteFichier({ probleme, occupe, onAppliquer }: Props) {
  const [choisie, setChoisie] = useState(0)
  const nom = useId()
  const [autre, setAutre] = useState({ annee: String(probleme.annee ?? new Date().getFullYear()), mois: '' })
  const option = probleme.options[choisie]
  const autreMois = option?.action === 'autre_mois'
  const pret = !!option && (!autreMois || (!!autre.mois && !!autre.annee))

  const appliquer = () => {
    if (!option) return
    if (option.action === 'autre_mois') return onAppliquer({ action: 'lire', annee: Number(autre.annee), mois: Number(autre.mois) })
    onAppliquer({ action: option.action, annee: option.annee, mois: option.mois })
  }

  return (
    <section className="carte-fichier" aria-labelledby="carte-fichier-titre">
      <p className="carte-fichier-groupe">0. Le fichier — tant que ce point n’est pas réglé, aucune ligne n’est lue et rien n’est enregistré.</p>
      <div className="carte-fichier-tete">
        <h3 id="carte-fichier-titre">{probleme.titre}</h3>
        <span className="niveau-bloquant">Bloquant</span>
      </div>
      <p className="carte-fichier-phrase">{probleme.phrase}</p>
      {probleme.indices.length > 0 && (
        <ul className="carte-fichier-indices" aria-label="Indices">
          {probleme.indices.map((i) => <li key={i}>{i}</li>)}
        </ul>
      )}
      <div className="carte-fichier-solution">
        {(probleme.proposition || probleme.conseil) && (
          <p className={`carte-fichier-propo${probleme.proposition ? '' : ' aucune'}`}>{probleme.proposition ?? probleme.conseil}</p>
        )}
        <fieldset className="carte-fichier-options">
          <legend>Solution</legend>
          {probleme.options.map((o, i) => (
            <div key={`${o.action}-${o.annee ?? ''}-${o.mois ?? ''}`} className="carte-fichier-option">
              <label>
                <input type="radio" name={nom} checked={i === choisie} onChange={() => setChoisie(i)} />
                <span>{o.libelle}</span>
              </label>
              {o.action === 'autre_mois' && i === choisie && (
                <>
                  <select aria-label="Mois" value={autre.mois} onChange={(e) => setAutre({ ...autre, mois: e.target.value })}>
                    <option value="" disabled>Mois…</option>
                    {MOIS.map((m, k) => <option key={m} value={k + 1}>{m}</option>)}
                  </select>
                  <input type="number" aria-label="Année" min={2000} max={2100} value={autre.annee} onChange={(e) => setAutre({ ...autre, annee: e.target.value })} />
                </>
              )}
              {i === 0 && probleme.options.length > 1 && <span className="badge-reco">Recommandé</span>}
            </div>
          ))}
        </fieldset>
        <div className="carte-fichier-pied">
          <Bouton disabled={!pret || occupe} onClick={appliquer}>{occupe ? 'Application…' : 'Appliquer'}</Bouton>
        </div>
      </div>
    </section>
  )
}
