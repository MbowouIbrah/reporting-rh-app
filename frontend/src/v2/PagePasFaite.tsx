import { useLocation } from 'react-router-dom'
import EnteteEcran, { type Parent } from './EnteteEcran'
import Etat from './Etat'

/** Ancienne version, servie à part pendant la refonte pour comparer. */
const ANCIENNE = 'http://localhost:5191'

const ADMIN: Parent = { vers: '/admin', libelle: 'Administration', transition: 'titre-admin' }
const BUDGET: Parent = { vers: '/resume', libelle: 'Budget réalisé', transition: 'titre-budget' }

const PAGES_ADMIN: Record<string, string> = {
  donnees: 'Données',
  saisie: 'Renseigner des données',
  employes: 'Employés',
  sites: 'Sites',
  services: 'Services',
  postes: 'Postes',
  rubriques: 'Rubriques',
  correspondance: 'Correspondance',
  utilisateurs: 'Utilisateurs',
}

/** Titre de l'écran (et parent pour une sous-page), d'après l'adresse ; noms de la maquette. */
function titreDe(chemin: string): { titre: string; parent?: Parent; transition?: string } {
  const [a, b] = chemin.split('/').filter(Boolean)
  if (a === 'resume' || a === 'budget-realise') return b ? { titre: 'Détail de l’indicateur', parent: BUDGET } : { titre: 'Budget réalisé', transition: 'titre-budget' }
  if (a === 'admin') return b ? { titre: PAGES_ADMIN[b] ?? 'Administration', parent: ADMIN } : { titre: 'Administration', transition: 'titre-admin' }
  const simples: Record<string, string> = {
    graphes: 'Graphes',
    charges: 'Répartition des charges',
    individuel: 'Individuel',
    profil: 'Mon profil',
    preferences: 'Préférences de notification',
  }
  return { titre: simples[a] ?? 'Reporting RH', transition: a === 'charges' ? 'titre-charges' : undefined }
}

/** Écran pas encore refait depuis la maquette : son en-tête, puis l'état vide avec le lien vers l'ancienne version en développement. */
export default function PagePasFaite() {
  const { pathname, search } = useLocation()
  return (
    <>
      <EnteteEcran {...titreDe(pathname)} />
      <main className="page">
        <Etat
          titre="Cet écran n’est pas encore refait."
          texte="Il sera repris depuis la maquette à son tour. Les autres écrans restent accessibles par la barre."
          actions={
            import.meta.env.DEV && (
              <a className="btn principal compact" href={`${ANCIENNE}${pathname}${search}`}>
                Voir l’ancienne version
              </a>
            )
          }
        />
      </main>
    </>
  )
}
