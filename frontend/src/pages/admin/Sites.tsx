import ListeOrga, { aliasCellule, somme, statut, type ConfigOrga } from './ListeOrga'

const TYPES = [['principal', 'Site principal'], ['agence', 'Agence'], ['deporte', 'Site déporté']] as const
const GROUPES: Record<string, string> = { principal: 'Site principal', agence: 'Agences', deporte: 'Sites déportés' }
const libType = (t?: string) => TYPES.find(([v]) => v === t)?.[1] ?? 'Site'

const CFG: ConfigOrga = {
  dim: 'site', page: 'sites', titre: 'Sites', type: 'Site', du: 'du site', libNom: 'Nom',
  phrase: 'Site principal, agences et sites déportés.', nouveau: 'Nouveau site',
  vide: 'Aucun site. Créez le site principal avec « Nouveau site » ; les agences suivent.',
  groupe: (l) => GROUPES[l.type_site ?? ''] ?? 'Autres',
  ordreGroupes: () => ['Site principal', 'Agences', 'Sites déportés'],
  colonnes: [
    { cle: 'libelle', lib: 'Site', rendu: (l) => <b>{l.libelle}</b> },
    { cle: 'actifs', lib: 'Employés actifs', num: true, val: (l) => l.actifs },
    { cle: 'alias', lib: 'Noms dans le fichier de paie', val: (l) => l.alias.map((a) => a.alias).join(' '), rendu: (l) => aliasCellule(l, 'Nom du site seulement') },
    { cle: 'statut', lib: 'Statut', val: (l) => (l.actif ? 'Actif' : 'Inactif'), rendu: statut },
  ],
  totaux: (ls) => ({ actifs: somme(ls) }),
  // Établissement inconnu : on crée le site pré-rempli, ou on ajoute le nom à un site existant (sa fiche).
  avis: (d, ouvrir, ecriture) => (d.avis.etablissements ?? []).map((e) => (
    <p className="avis" key={e.valeur}>
      <span aria-hidden="true">⚠</span>
      <span>
        Le fichier de paie en attente contient un établissement rattaché à aucun site : <b>{e.valeur}</b> ({e.lignes} salarié{e.lignes > 1 ? 's' : ''}).
        Créez le site, ou ajoutez ce nom à un site existant (bouton « Modifier »).
      </span>
      {ecriture && <button type="button" className="bouton bouton-secondaire petit" onClick={() => ouvrir('nouveau', { libelle: e.valeur })}>Créer le site</button>}
    </p>
  )),
  sous: (l) => `${libType(l.type_site)} · ${l.actif ? 'Actif' : 'Inactif'} · ${l.actifs} employés actifs`,
  voir: 'site',
  confirmerDes: (l) => l.actifs
    ? `${l.actifs} employés actifs y sont rattachés : ils resteront sur ce site jusqu’à ce que vous les changiez dans Employés. Le site ne sera plus proposé ; les mois passés restent dans les rapports.`
    : null,
  noteComptes: (l) => (l.comptes?.length ? 'Renommer met à jour les droits du compte limité à ce site.' : null),
  initial: (l) => ({ type_site: l?.type_site ?? '' }),
  champs: (s, maj, e) => (
    <>
      <fieldset className="radios" aria-invalid={e.type_site ? true : undefined} aria-describedby={e.type_site ? 'f-type-err' : undefined}>
        <legend>Type *</legend>
        {TYPES.map(([v, lib]) => (
          <label className="radio" key={v}>
            <input type="radio" name="tsite" value={v} checked={s.type_site === v} onChange={() => maj({ type_site: v })} /> {lib}
          </label>
        ))}
        <p className="aide">Sert au filtre « Type de site » des rapports.</p>
      </fieldset>
      {e.type_site && <p className="err" id="f-type-err" role="alert">{e.type_site}</p>}
    </>
  ),
  valider: (s) => (s.type_site ? {} : { type_site: 'Choisissez le type du site.' }),
  envoi: (s) => ({ type_site: s.type_site }),
  aideAlias: 'Valeurs de la colonne « Intitulé établissement » rattachées à ce site, en plus de son nom.',
  nomVide: 'Indiquez le nom du site.', nomPris: 'Un site porte déjà ce nom.',
}

export default function Sites() {
  return <ListeOrga cfg={CFG} />
}
