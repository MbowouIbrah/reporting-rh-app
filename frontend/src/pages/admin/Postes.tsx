import { useActivites } from '../../api/admin'
import ListeOrga, { aliasCellule, somme, statut, type ConfigOrga, type Erreurs, type Saisie } from './ListeOrga'

const NON_CLASSES = 'Non classés'
// Front office avant Back office, comme la maquette.
const rang = (lib: string) => (/front/i.test(lib) ? 0 : 1)

function ChampsPoste({ s, maj, e }: { s: Saisie; maj: (p: Partial<Saisie>) => void; e: Erreurs }) {
  const acts = [...(useActivites().data?.valeurs ?? [])].sort((a, b) => rang(a.libelle) - rang(b.libelle))
  return (
    <>
      <fieldset className="radios" aria-invalid={e.activite ? true : undefined} aria-describedby={e.activite ? 'f-act-err' : undefined}>
        <legend>Activité *</legend>
        {acts.map((a) => (
          <label className="radio" key={a.id}>
            <input type="radio" name="tact" value={a.id} checked={s.activite === String(a.id)} onChange={() => maj({ activite: String(a.id) })} /> {a.libelle}
          </label>
        ))}
        <p className="aide">Range les employés de ce poste en front ou back office dans les rapports.</p>
      </fieldset>
      {e.activite && <p className="err" id="f-act-err" role="alert">{e.activite}</p>}
    </>
  )
}

const CFG: ConfigOrga = {
  dim: 'poste', page: 'postes', titre: 'Postes', type: 'Poste', du: 'du poste', libNom: 'Intitulé',
  phrase: 'Intitulés de poste reçus avec la paie, et leur activité (front ou back office).',
  vide: 'Aucun poste pour l’instant : ils arrivent avec le fichier de paie (colonne « emploi »).',
  groupe: (l) => l.activite ?? NON_CLASSES,
  ordreGroupes: (d) => [NON_CLASSES, ...[...new Set(d.elements.map((l) => l.activite).filter((x): x is string => !!x))]
    .sort((a, b) => rang(a) - rang(b) || a.localeCompare(b, 'fr'))],
  colonnes: [
    { cle: 'libelle', lib: 'Poste', rendu: (l) => <b>{l.libelle}</b> },
    { cle: 'actifs', lib: 'Employés actifs', num: true, val: (l) => l.actifs },
    { cle: 'alias', lib: 'Noms dans le fichier de paie', val: (l) => l.alias.map((a) => a.alias).join(' '), rendu: (l) => aliasCellule(l, 'Nom du poste seulement') },
    {
      cle: 'statut', lib: 'Statut', val: (l) => (l.activite ? (l.actif ? 'Actif' : 'Inactif') : 'À classer'),
      rendu: (l) => (l.activite ? statut(l) : <span className="statut manque">À classer</span>),
    },
  ],
  totaux: (ls) => ({ actifs: somme(ls) }),
  avis: (d, ouvrir, ecriture) => {
    const n = d.avis.a_classer ?? 0
    const premier = d.elements.filter((l) => l.actif && !l.activite).sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'))[0]
    if (!n || !premier) return null
    return (
      <p className="avis">
        <span aria-hidden="true">⚠</span>
        <span>
          {n} poste{n > 1 ? 's arrivés' : ' arrivé'} avec la paie {n > 1 ? 'n’ont' : 'n’a'} pas d’activité : leurs employés ne comptent ni en front ni en back office.
        </span>
        {ecriture && <button type="button" className="bouton bouton-secondaire petit" onClick={() => ouvrir(premier)}>Classer</button>}
      </p>
    )
  },
  sous: (l) => `${l.activite ?? 'Non classé'} · ${l.actif ? 'Actif' : 'Inactif'} · ${l.actifs} employés actifs`,
  confirmerDes: (l) => l.actifs
    ? `${l.actifs} employés actifs occupent ce poste : ils le gardent jusqu’à ce que vous les changiez dans Employés. Le poste ne sera plus proposé ; les mois passés restent dans les rapports.`
    : null,
  initial: (l) => ({ activite: l?.activite_id ? String(l.activite_id) : '' }),
  champs: (s, maj, e) => <ChampsPoste s={s} maj={maj} e={e} />,
  valider: (s) => (s.activite ? {} : { activite: 'Choisissez l’activité du poste.' }),
  envoi: (s) => ({ activite_id: Number(s.activite) }),
  aideAlias: 'Valeurs de la colonne « emploi » du fichier de paie rattachées à ce poste, en plus de son intitulé.',
  nomVide: 'Indiquez l’intitulé du poste.', nomPris: 'Un poste porte déjà cet intitulé.',
}

export default function Postes() {
  return <ListeOrga cfg={CFG} />
}
