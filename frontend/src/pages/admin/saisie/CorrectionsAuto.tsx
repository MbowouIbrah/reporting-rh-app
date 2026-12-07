import { useState } from 'react'
import type { AnomalieLot } from '../../../api/saisie'
import { Bouton } from '../../../components/Kit'
import { TeteGroupe } from './ControleGroupes'
import { cle, CODES_AUTO } from './PointsAttention'

/** Espaces retirés d'un matricule : le serveur garde alors la valeur brute entre guillemets (« ' E001 ' »),
 *  là où un matricule réécrit comme dans le registre garde la valeur lue telle quelle. */
const espacesRetires = (a: AnomalieLot) => /^(['"]).*\1$/s.test(a.valeur ?? '')

/** Type d'une correction automatique : clé de regroupement, libellé, refusable ou non. */
export function typeDe(a: AnomalieLot): { cle: string; libelle: string; refusable: boolean } {
  const col = a.colonne ?? ''
  // Corrections faites d'office qu'on peut refuser (mêmes codes que « Conserver / Refuser » des cartes).
  const refusable = CODES_AUTO.includes(a.code) && a.ligne != null && col !== ''
  if (a.code === 'NORMALISE' && col === 'MATRICULE') {
    return espacesRetires(a)
      ? { cle: 'NORMALISE|espaces', libelle: 'Espaces en trop retirés des matricules', refusable }
      : { cle: 'NORMALISE|MATRICULE', libelle: 'Matricules réécrits comme dans le registre du personnel', refusable }
  }
  if (a.code === 'NORMALISE') return { cle: `NORMALISE|${col}`, libelle: `${col} : écriture harmonisée avec la liste (majuscules, accents, espaces)`, refusable }
  if (a.code === 'TEXTE_CONVERTI') return { cle: `TEXTE_CONVERTI|${col}`, libelle: `${col} : nombres saisis en texte convertis`, refusable }
  const fixes: Record<string, string> = {
    ENTETE_INCONNU: 'Colonnes du fichier non utilisées par l’application',
    ENTETE_ALIAS: 'Colonnes reconnues sous un autre nom',
    LIAISON_EXTERNE: 'Cellules liées à un autre classeur : valeur lue telle qu’Excel l’a calculée',
    CIVILITE_INCONNUE: 'Civilités non reconnues, laissées vides',
  }
  return { cle: a.code, libelle: fixes[a.code] ?? a.message, refusable: false }
}

interface Props {
  tete: { numero: number; titre: string; aide: string }
  points: AnomalieLot[]
  /** Clés des points encore présents (changements en attente compris). */
  restants: Set<string>
  occupe: boolean
  /** Enregistre le refus ; `fait` n'est appelé qu'une fois l'enregistrement réussi. */
  onRefuser: (points: AnomalieLot[], fait: () => void) => void
  onGroupe1: () => void
}

/** Groupe 6 : une ligne par type de correction automatique, son nombre, le détail dépliable et « Refuser ». */
export default function CorrectionsAuto({ tete, points, restants, occupe, onRefuser, onGroupe1 }: Props) {
  // Nombre de cas du dernier refus enregistré (0 : aucun message).
  const [refuses, setRefuses] = useState(0)
  const types = new Map<string, { libelle: string; refusable: boolean; points: AnomalieLot[] }>()
  for (const a of points.filter((x) => restants.has(cle(x)))) {
    const t = typeDe(a)
    const g = types.get(t.cle) ?? { libelle: t.libelle, refusable: t.refusable, points: [] }
    g.points.push(a)
    types.set(t.cle, g)
  }
  return (
    <>
      <TeteGroupe numero={tete.numero} titre={tete.titre}
        aide="Aucune action requise. Chaque type de correction peut être refusé : les cas concernés passent alors au groupe 1, à corriger." />
      {/* Région annoncée toujours montée ; le message ne vient qu'après l'enregistrement réussi du refus. */}
      <div role="status">
        {refuses > 0 && (
          <p className="fin-groupe">
            <b>{`Corrections refusées : ${refuses > 1 ? `les ${refuses} cas sont ajoutés` : 'le cas est ajouté'} au groupe 1.`}</b>
            <Bouton variante="secondaire" onClick={onGroupe1}>Aller au groupe 1 →</Bouton>
          </p>
        )}
      </div>
      {types.size === 0
        ? <p className="muted">Aucune correction automatique.</p>
        : (
          <ul className="auto-liste">
            {[...types.entries()].map(([k, t]) => (
              <li key={k}>
                <details>
                  <summary>{t.libelle} <span className="n">({t.points.length})</span></summary>
                  <ul className="auto-cas">
                    {t.points.map((a) => (
                      <li key={cle(a)}>{a.ligne != null && `Ligne ${a.ligne} · `}{a.colonne && `${a.colonne} : `}{a.message}</li>
                    ))}
                  </ul>
                </details>
                {t.refusable && (
                  <Bouton variante="secondaire" className="petit" disabled={occupe}
                    aria-label={`Refuser : ${t.libelle} (${t.points.length})`}
                    onClick={() => { const n = t.points.length; setRefuses(0); onRefuser(t.points, () => setRefuses(n)) }}>Refuser</Bouton>
                )}
              </li>
            ))}
          </ul>
        )}
    </>
  )
}
