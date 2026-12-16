import { useEffect, useRef } from 'react'
import { Outlet } from 'react-router-dom'
import BarreApp from './BarreApp'
import { equiperPage } from '../lib/elastique'
import { GuideProvider } from '../guide/Guide'

/** Coque de l'application : barre, puis l'écran (qui rend son bandeau de contexte, son en-tête et son <main class="page">) ;
 *  calque de la visite guidée par-dessus. */
export default function Coque() {
  const app = useRef<HTMLDivElement>(null)
  useEffect(() => (app.current ? equiperPage(app.current) : undefined), [])
  // Ombre de la barre dès que la page défile (maquette 40-ax).
  useEffect(() => {
    const a = app.current
    if (!a) return
    const maj = () => a.classList.toggle('defile', a.scrollTop > 0)
    a.addEventListener('scroll', maj, { passive: true })
    return () => a.removeEventListener('scroll', maj)
  }, [])
  return (
    <GuideProvider>
      <div className="app" ref={app}>
        <BarreApp />
        <Outlet />
      </div>
    </GuideProvider>
  )
}
