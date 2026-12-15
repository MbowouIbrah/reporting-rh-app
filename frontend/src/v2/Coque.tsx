import { useEffect, useRef } from 'react'
import { Outlet } from 'react-router-dom'
import BarreApp from './BarreApp'
import { equiperPage } from '../lib/elastique'

/** Coque de l'application : barre, puis l'écran (qui rend son bandeau de contexte, son en-tête et son <main class="page">). */
export default function Coque() {
  const app = useRef<HTMLDivElement>(null)
  useEffect(() => (app.current ? equiperPage(app.current) : undefined), [])
  return (
    <div className="app" ref={app}>
      <BarreApp />
      <Outlet />
    </div>
  )
}
