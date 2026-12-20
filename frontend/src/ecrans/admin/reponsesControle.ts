import type { AnomalieLot, Decisions } from '../../api/saisie'
import { montantExact } from '../../lib/format'
import type { PointControle } from './regroupementControle'

/* Réponses d'un point de « Contrôler la paie » (étude anomalies-paie §4, groupes 3 à 5 ; maquette refonte-interface
   choixCtrl) : une carte par réponse, avec sa portée, le champ éventuel, la phrase « Résultat : … » et les décisions
   envoyées au serveur (`POST /imports/{lot}/decisions`). Une réponse vaut pour toutes les anomalies du point. */

export const RETENU = 'Retenu pour les prochains mois'
export const CE_FICHIER = 'Pour ce fichier seulement'

export interface Option { valeur: string; lib: string }

export interface Reponse {
  id: string
  /** Texte de la carte ; un champ suit quand il se termine par une virgule ou deux-points. */
  lib: string
  /** Portée affichée au pied de la carte ('' : aucune). */
  portee: string
  /** Liste de valeurs (choix obligatoire) ou montant à saisir. */
  champ?: { type: 'liste'; options: Option[]; defaut?: string } | { type: 'saisie'; placeholder: string }
  /** Ce qui sera fait, en clair (« Résultat : … »), selon la valeur choisie. */
  fait: (v: string) => string
  decisions: (v: string) => Decisions
  /** Défaisable par « Annuler » (un rattachement se défait dans Paramétrage). */
  annulable: boolean
  /** Réponse qui se donne ailleurs : « Appliquer » devient un lien vers « Renseigner des données » (rien n'est envoyé). */
  ailleurs?: boolean
}

/** Valeurs connues proposées dans les listes (libellés actifs). */
export interface Listes { sites: string[]; services: string[]; postes: string[]; activites: string[]; contrats: string[] }

export const TYPES_SITE: Option[] = [
  { valeur: 'agence', lib: 'Agence' }, { valeur: 'deporte', lib: 'Site déporté' }, { valeur: 'principal', lib: 'Siège / principal' },
]

/** Montant tapé lu comme un nombre par le serveur (`regles.RE_NOMBRE`) : signe, milliers séparés par une espace,
    virgule ou point décimal, autant de décimales que voulu. Sinon il serait rangé comme du texte. */
const RE_MONTANT = /^-?\d{1,3}(?: ?\d{3})*(?:[.,]\d+)?$|^-?\d+(?:[.,]\d+)?$/
/** Montant tel qu'envoy\u00e9 : espaces ins\u00e9cables (fine comprise) ramen\u00e9es \u00e0 une espace, comme le serveur les lit. */
export const montantNet = (v: string) => v.replace(/[\u00a0\u202f]/g, ' ').trim()
export const montantSaisiValide = (v: string) => RE_MONTANT.test(montantNet(v))

/** Réponse prête à appliquer : valeur de la liste proposée, ou montant lisible, quand la carte a un champ. */
export const pret = (r: Reponse | undefined, v: string) => !!r && (!r.champ
  || (r.champ.type === 'liste' ? r.champ.options.some((o) => o.valeur === v) : montantSaisiValide(v)))

const vide = (): Decisions => ({ lignes: {}, ajouts: [], retirees: [], ignores: [], alias: [] })
const options = (vals: string[], sauf?: string) => vals.filter((v) => v !== sauf).map((v) => ({ valeur: v, lib: v }))
const partout = (lignes: number[], v: Record<string, string>) => Object.fromEntries(lignes.map((n) => [n, v]))
/** Point accepté tel quel : la clé « ligne|colonne » de chaque anomalie (serveur `_controler`). */
const accepter = (anos: AnomalieLot[], prefixe = '') =>
  ({ ...vide(), ignores: anos.map((a) => `${prefixe}${a.ligne ?? ''}|${a.colonne ?? ''}`) })
const qui = (a: AnomalieLot) => a.nom || a.matricule || (a.ligne != null ? `la ligne ${a.ligne}` : 'ce salarié')

function retirer(p: PointControle): Reponse {
  const un = p.lignes.length === 1
  return {
    id: 'ret', lib: un ? 'Retirer cette ligne de l’import' : 'Retirer ces lignes de l’import',
    portee: un ? 'Elle ne sera pas intégrée' : 'Elles ne seront pas intégrées',
    fait: () => (un ? `La ligne ${p.lignes[0]} sera retirée de l’import.` : `Les ${p.lignes.length} lignes seront retirées de l’import.`),
    decisions: () => ({ ...vide(), retirees: [...p.lignes] }), annulable: true,
  }
}

/** « C'est le même … que » : la valeur du fichier devient un autre nom d'une valeur connue (retenu). */
function rattacher(p: PointControle, dimension: string, nom: string, vals: string[], proche?: string): Reponse {
  const a = p.anomalies[0], valeur = a.valeur ?? '', col = a.colonne ?? ''
  return {
    id: 'rat', lib: `C’est le même ${nom} que`, portee: RETENU,
    champ: { type: 'liste', options: options(vals, valeur), defaut: proche && vals.includes(proche) ? proche : undefined },
    fait: (v) => `« ${valeur} » sera lu comme ${nom === 'activité' ? 'l’activité' : `le ${nom}`} « ${v} ».`,
    decisions: (v) => ({ ...vide(), alias: [{ dimension, valeur, cible: v }], lignes: partout(p.lignes, { [col]: v }) }),
    annulable: false,
  }
}

function inconnues(p: PointControle, L: Listes): Reponse[] | null {
  const a = p.anomalies[0], valeur = a.valeur ?? '', prop = a.proposition
  if (!valeur) return null
  const ajout = (dimension: string, extra: Partial<Decisions['ajouts'][number]> = {}) =>
    ({ ...vide(), ajouts: [{ dimension, valeur, type_site: null, ...extra }] })
  if (a.code === 'POSTE_SANS_ACTIVITE' || a.code === 'POSTE_NOUVEAU') {
    const activite: Reponse = {
      id: 'act', lib: a.code === 'POSTE_NOUVEAU' ? 'Créer cet emploi, dans l’activité' : 'Lui donner l’activité', portee: RETENU,
      champ: { type: 'liste', options: options(L.activites), defaut: prop?.activite?.valeur },
      fait: (v) => a.code === 'POSTE_NOUVEAU' ? `L’emploi « ${valeur} » sera créé, classé en ${v}.` : `L’emploi « ${valeur} » sera classé en ${v}.`,
      decisions: (v) => ajout('poste', { activite: v }), annulable: true,
    }
    const autre = a.code === 'POSTE_NOUVEAU'
      ? rattacher(p, 'poste', 'emploi', L.postes, prop?.proche)
      : {
          id: 'rem', lib: 'Le remplacer par l’emploi', portee: CE_FICHIER,
          champ: { type: 'liste' as const, options: options(L.postes, valeur), defaut: prop?.proche },
          fait: (v: string) => `« ${valeur} » sera remplacé par « ${v} » dans ce fichier.`,
          decisions: (v: string) => ({ ...vide(), lignes: partout(p.lignes, { [a.colonne ?? 'Poste']: v }) }), annulable: true,
        }
    return [activite, autre, retirer(p)]
  }
  if (a.code !== 'REFERENTIEL_INCONNU') return null
  if (a.colonne === 'Site') {
    return [{
      id: 'cre', lib: 'Créer ce site, de type', portee: RETENU, champ: { type: 'liste', options: TYPES_SITE },
      fait: (v) => `Le site « ${valeur} » sera créé (${(TYPES_SITE.find((t) => t.valeur === v)?.lib ?? v).toLowerCase()}).`,
      decisions: (v) => ajout('site', { type_site: v }), annulable: true,
    }, rattacher(p, 'site', 'site', L.sites, prop?.proche), retirer(p)]
  }
  if (a.colonne === 'Service') {
    // Département facultatif ; celui du fichier, absent de la liste, est créé à l'intégration (`departement_nouveau`).
    const deps = prop?.departements ?? [], nouveau = prop?.departement_nouveau
    const opts = [...options(deps), ...(nouveau ? [{ valeur: nouveau, lib: `${nouveau} (nouveau département)` }] : [])]
    const avecDep = opts.length > 0
    return [{
      id: 'cre', lib: avecDep ? 'Créer ce service, dans le département' : 'Créer ce service', portee: RETENU,
      ...(avecDep ? { champ: { type: 'liste' as const, options: opts, defaut: prop?.departement ?? nouveau } } : {}),
      fait: (v) => `Le service « ${valeur} » sera créé${v ? ` dans le département ${v}` : ''}.`,
      decisions: (v) => ajout('service', { departement: v || null, ...(v && v === nouveau && !deps.includes(v) ? { departement_nouveau: true } : {}) }),
      annulable: true,
    }, rattacher(p, 'service', 'service', L.services, prop?.proche), retirer(p)]
  }
  if (a.colonne === 'Activité') {
    return [{
      id: 'cre', lib: 'Créer cette activité', portee: RETENU,
      fait: () => `L’activité « ${valeur} » sera créée.`, decisions: () => ajout('activite'), annulable: true,
    }, rattacher(p, 'activite', 'activité', L.activites, prop?.proche), retirer(p)]
  }
  if (a.colonne === 'Type Contrat') {
    return [{
      id: 'cre', lib: 'Créer ce type de contrat', portee: RETENU,
      fait: () => `Le type de contrat « ${valeur} » sera créé.`, decisions: () => ajout('type_contrat'), annulable: true,
    }, rattacher(p, 'type_contrat', 'type de contrat', L.contrats, prop?.proche), retirer(p)]
  }
  return null
}

const SUJET: Record<string, string> = { Service: 'service', Site: 'site', 'Type Contrat': 'type de contrat', 'Activité': 'activité' }
/** Valeur d'avant d'une mutation, citée dans le message du serveur (« passe de « X » »). */
const ancienne = (a: AnomalieLot) => /passe de « (.*?) »/.exec(a.message)?.[1]

function mouvements(p: PointControle): Reponse[] | null {
  const anos = p.anomalies, a = anos[0], n = anos.length, mois = a.valeur ?? 'ce mois'
  if (a.code === 'ENTREE') {
    return [{
      id: 'ok', lib: n > 1 ? `Confirmer ces ${n} entrées` : 'Confirmer cette entrée', portee: RETENU,
      fait: () => (n > 1 ? `Les ${n} entrées de ${mois} sont confirmées.` : `L’entrée de ${qui(a)} en ${mois} est confirmée.`),
      decisions: () => accepter(anos), annulable: true,
    }]
  }
  if (a.code === 'ABSENT') {
    return [{
      id: 'parti', lib: n > 1 ? `Ces ${n} salariés ont quitté l’entreprise` : `${qui(a)} a quitté l’entreprise`, portee: RETENU,
      fait: () => (n > 1 ? `Le départ des ${n} salariés sera enregistré en ${mois}.` : `Le départ de ${qui(a)} sera enregistré en ${mois}.`),
      decisions: () => accepter(anos), annulable: true,
    }, {
      // Oubli signalé : le point devient bloquant jusqu'au fichier complet (étude §4, pas « noté dans le rapport »).
      id: 'oubli', lib: 'C’est un oubli du fichier : le signaler', portee: 'Bloque la publication jusqu’au fichier complet',
      fait: () => `L’oubli sera signalé : la paie restera bloquée jusqu’au dépôt du fichier complet.`,
      decisions: () => accepter(anos, '!'), annulable: true,
    }]
  }
  if (a.code === 'OUBLI_SIGNALE') {
    return [{
      id: 'parti', lib: n > 1 ? `Confirmer finalement le départ des ${n} salariés` : 'Confirmer finalement son départ', portee: RETENU,
      fait: () => (n > 1 ? `Le départ des ${n} salariés sera enregistré en ${mois}.` : `Le départ de ${qui(a)} sera enregistré en ${mois}.`),
      decisions: () => accepter(anos), annulable: true,
    }, {
      // Le fichier complet se dépose sur « Renseigner des données » (étude §4 G4) : le point reste bloquant d'ici là.
      id: 'depot', lib: 'Déposer le fichier complet', portee: 'Sur « Renseigner des données »',
      fait: () => 'Le fichier complet remplacera celui-ci ; la paie reste bloquée d’ici là.',
      decisions: () => vide(), annulable: false, ailleurs: true,
    }]
  }
  if (a.code === 'MUTATION') {
    const sujet = SUJET[a.colonne ?? ''] ?? (a.colonne ?? '').toLowerCase(), avant = ancienne(a), quand = a.proposition?.mois
    const lignes = anos.map((x) => x.ligne).filter((x): x is number => x != null)
    const ok: Reponse = {
      id: 'ok', lib: `Confirmer ce changement${quand ? ` à partir de ${quand}` : ''}`, portee: RETENU,
      fait: () => (n > 1 ? `Le changement de ${sujet} des ${n} salariés est confirmé.` : `Le changement de ${sujet} de ${qui(a)} est confirmé.`),
      decisions: () => accepter(anos), annulable: true,
    }
    if (!avant || !a.colonne || !lignes.length) return [ok]
    return [ok, {
      id: 'non', lib: `C’est une erreur : garder « ${avant} »`, portee: CE_FICHIER,
      fait: () => (n > 1 ? `Les ${n} salariés restent sur « ${avant} » dans ce fichier.` : `${qui(a)} reste sur « ${avant} » dans ce fichier.`),
      decisions: () => ({ ...vide(), lignes: partout(lignes, { [a.colonne!]: avant }) }), annulable: true,
    }]
  }
  return null
}

const FACTEURS = ['MONTANT_X10', 'MONTANT_DIV10', 'MONTANT_MILLIERS']

function montants(p: PointControle): Reponse[] | null {
  const anos = p.anomalies.filter((x) => x.ligne != null), a = anos[0], n = anos.length
  if (!a || !a.colonne) return null
  const col = a.colonne
  const corrigees = anos.every((x) => x.proposition?.corrections?.length)
  /** Valeur proposée par le serveur pour chaque ligne (somme, montant corrigé, valeur positive). */
  const proposee = (lib1: string, libN: string): Reponse[] => !corrigees ? [] : [{
    id: 'prop', lib: n > 1 ? libN : lib1, portee: CE_FICHIER,
    fait: () => (n > 1 ? `Les ${n} montants « ${col} » seront corrigés dans ce fichier.`
      : `Le montant « ${col} » de ${qui(a)} sera ${montantExact(a.proposition!.corrections![0].valeur)} FCFA dans ce fichier.`),
    decisions: () => ({ ...vide(), lignes: Object.fromEntries(anos.map((x) => [x.ligne!, { [col]: x.proposition!.corrections![0].valeur }])) }),
    annulable: true,
  }]
  const juste = (lib1: string, libN: string, portee = ''): Reponse => ({
    id: 'juste', lib: n > 1 ? libN : lib1, portee,
    fait: () => (n > 1 ? `Les ${n} montants « ${col} » sont confirmés.` : `Le montant « ${col} » de ${qui(a)} est confirmé.`),
    // Toutes les anomalies du point, celles sans ligne comprises : sinon le point resterait ouvert.
    decisions: () => accepter(p.anomalies), annulable: true,
  })
  const saisie: Reponse[] = n !== 1 ? [] : [{
    id: 'cor', lib: 'Le corriger :', portee: CE_FICHIER, champ: { type: 'saisie', placeholder: 'Nouveau montant (FCFA)' },
    fait: (v) => `Le montant « ${col} » de ${qui(a)} sera ${montantNet(v)} FCFA dans ce fichier.`,
    decisions: (v) => ({ ...vide(), lignes: { [a.ligne!]: { [col]: montantNet(v) } } }), annulable: true,
  }]
  if (FACTEURS.includes(a.code)) {
    const lib1 = a.proposition?.corrections?.[0] ? `Prendre ${montantExact(a.proposition.corrections[0].valeur)} FCFA` : ''
    return [juste('Le montant est juste', 'Les montants sont justes'), ...proposee(lib1, 'Prendre le montant proposé sur chaque ligne'), ...saisie]
  }
  if (a.code === 'BRUT_REEL_ECART') {
    return [...proposee('Prendre la somme des composantes', 'Prendre la somme des composantes sur chaque ligne'),
      juste('Le Brut Réel du fichier est juste', 'Les Brut Réel du fichier sont justes')]
  }
  if (a.code === 'MONTANT_NEGATIF') {
    return [juste('C’est une régularisation', 'Ce sont des régularisations'), ...proposee('Corriger le signe', 'Corriger le signe sur chaque ligne')]
  }
  if (a.code === 'LIGNE_SANS_MONTANT') {
    return [{
      id: 'sans', lib: n > 1 ? `Ces ${n} salariés sont sans paie ce mois` : `${qui(a)} est sans paie ce mois`, portee: CE_FICHIER,
      fait: () => (n > 1 ? `Les ${n} lignes sans montant sont confirmées.` : `La ligne sans montant de ${qui(a)} est confirmée.`),
      decisions: () => accepter(p.anomalies), annulable: true,
    }, retirer(p)]
  }
  return null
}

/** Réponses proposées pour un point ; null : pas encore de réponse à l'écran pour ce code (tranches suivantes). */
export function reponsesDuPoint(p: PointControle, L: Listes): Reponse[] | null {
  if (p.groupe === 'referentiels') return inconnues(p, L)
  if (p.groupe === 'mouvements') return mouvements(p)
  if (p.groupe === 'montants') return montants(p)
  return null
}

