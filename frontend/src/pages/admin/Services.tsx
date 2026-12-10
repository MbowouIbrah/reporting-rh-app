import { Link } from 'react-router-dom'
import { useReferentiel } from '../../api/admin'
import { usePeut } from '../../auth/AuthContext'
import ListeOrga, { aliasCellule, somme, statut, type ConfigOrga, type Erreurs, type Saisie } from './ListeOrga'

const SANS = 'Sans département'

function AvisSansService({ n }: { n: number }) {
  const peut = usePeut('saisie:write')
  if (!n) return null
  // Sans le droit de gérer les employés (page Employés interdite), l'avis informe sans lien.
  return (
    <p className="avis">
      <span aria-hidden="true">⚠</span>
      <span>
        {n} employé{n > 1 ? 's n’ont' : ' n’a'} pas de service : {n > 1 ? 'ils n’apparaissent' : 'il n’apparaît'} dans aucun rapport par service.
        {!peut && ' Un compte qui gère les employés peut les rattacher.'}
      </span>
      {peut && <Link className="bouton bouton-secondaire petit" to="/admin/employes?vue=completer">Les rattacher</Link>}
    </p>
  )
}

function ChampsService({ s, maj, e }: { s: Saisie; maj: (p: Partial<Saisie>) => void; e: Erreurs }) {
  const deps = (useReferentiel('departement').data?.valeurs ?? []).filter((d) => d.actif || String(d.id) === s.departement)
  return (
    <>
      <label htmlFor="f-dept">
        Département *
        <select
          id="f-dept" value={s.departement} aria-invalid={e.departement ? true : undefined}
          aria-describedby={e.departement ? 'f-dept-err' : undefined} onChange={(x) => maj({ departement: x.target.value })}
        >
          <option value="">— à choisir —</option>
          {deps.map((d) => <option key={d.id} value={String(d.id)}>{d.libelle}</option>)}
          <option value="+">+ Nouveau département</option>
        </select>
      </label>
      {e.departement && <p className="err" id="f-dept-err" role="alert">{e.departement}</p>}
      {s.departement === '+' && (
        <>
          <label htmlFor="f-dept-nouv">
            Nom du nouveau département *
            <input
              id="f-dept-nouv" autoComplete="off" value={s.departementNouveau} aria-invalid={e.departementNouveau ? true : undefined}
              aria-describedby={e.departementNouveau ? 'f-dept-nouv-err' : undefined} onChange={(x) => maj({ departementNouveau: x.target.value })}
            />
          </label>
          {e.departementNouveau && <p className="err" id="f-dept-nouv-err" role="alert">{e.departementNouveau}</p>}
        </>
      )}
      <label className="case">
        <input type="checkbox" checked={s.productif} onChange={(x) => maj({ productif: x.target.checked })} /> Service productif{' '}
        <span className="aide">compte dans la productivité des ateliers</span>
      </label>
    </>
  )
}

const CFG: ConfigOrga = {
  dim: 'service', page: 'services', titre: 'Services', type: 'Service', du: 'du service', libNom: 'Nom',
  phrase: 'Services rangés par département ; ils servent aux rapports et aux droits.', nouveau: 'Nouveau service',
  vide: 'Aucun service. Créez le premier avec « Nouveau service » ; son département se crée en même temps.',
  groupe: (l) => l.departement ?? SANS,
  // Départements par ordre alphabétique, « Sans département » en dernier.
  ordreGroupes: (d) => [...new Set(d.elements.map((l) => l.departement).filter((x): x is string => !!x))]
    .sort((a, b) => a.localeCompare(b, 'fr')).concat(SANS),
  colonnes: [
    { cle: 'libelle', lib: 'Service', rendu: (l) => <b>{l.libelle}</b> },
    { cle: 'productif', lib: 'Productif', val: (l) => (l.productif ? 'Oui' : 'Non'), rendu: (l) => (l.productif ? 'Oui' : 'Non') },
    { cle: 'actifs', lib: 'Employés actifs', num: true, val: (l) => l.actifs },
    { cle: 'alias', lib: 'Noms dans le fichier de paie', val: (l) => l.alias.map((a) => a.alias).join(' '), rendu: (l) => aliasCellule(l, 'Nom du service seulement') },
    { cle: 'statut', lib: 'Statut', val: (l) => (l.actif ? 'Actif' : 'Inactif'), rendu: statut },
  ],
  totaux: (ls) => {
    const n = ls.filter((l) => l.productif).length
    return { actifs: somme(ls), productif: n ? `${n} productif${n > 1 ? 's' : ''}` : '' }
  },
  avis: (d) => <AvisSansService n={d.avis.sans_service ?? 0} />,
  sous: (l) => `${l.departement ?? SANS} · ${l.actif ? 'Actif' : 'Inactif'} · ${l.actifs} employés actifs`,
  voir: 'service',
  confirmerDes: (l) => l.actifs
    ? `${l.actifs} employés actifs y sont rattachés : ils resteront dans ce service jusqu’à ce que vous les changiez dans Employés. Le service ne sera plus proposé ; les mois passés restent dans les rapports.${l.comptes?.length ? ` ${l.comptes.length} compte(s) limité(s) à ce service ne verront plus de nouvelles données.` : ''}`
    : null,
  noteComptes: (l) => (l.comptes?.length ? `Renommer met à jour les droits de : ${l.comptes.join(', ')}.` : null),
  initial: (l) => ({ departement: l?.departement_id ? String(l.departement_id) : '', productif: !!l?.productif }),
  champs: (s, maj, e) => <ChampsService s={s} maj={maj} e={e} />,
  valider: (s) => (!s.departement
    ? { departement: 'Choisissez le département.' }
    : s.departement === '+' && !s.departementNouveau.trim() ? { departementNouveau: 'Indiquez le nom du nouveau département.' } : {}),
  envoi: (s) => ({
    productif: s.productif,
    departement: s.departement === '+' ? { nouveau: s.departementNouveau.trim() } : { id: Number(s.departement) },
  }),
  aideAlias: 'Valeurs de la colonne service du fichier de paie rattachées à ce service, en plus de son nom.',
  nomVide: 'Indiquez le nom du service.', nomPris: 'Un service porte déjà ce nom.',
}

export default function Services() {
  return <ListeOrga cfg={CFG} />
}
