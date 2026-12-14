import { Outlet } from 'react-router-dom'

/** Coque de l'application (barre reprise à l'étape suivante) ; chaque écran rend son en-tête et son <main class="page">. */
export default function Coque() {
  return (
    <div className="app">
      <Outlet />
    </div>
  )
}
