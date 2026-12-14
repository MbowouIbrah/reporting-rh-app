import { Outlet } from 'react-router-dom'
import BarreApp from './BarreApp'

/** Coque de l'application : barre, puis l'écran (qui rend son en-tête et son <main class="page">). */
export default function Coque() {
  return (
    <div className="app">
      <BarreApp />
      <Outlet />
    </div>
  )
}
