import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { ListeAdmin, VoletFiche, cmpDecimal, useGardeFiche, useMessage, type Colonne, type Tri } from './ListeAdmin'

interface L { id: string; nom: string; groupe: string; n: number }
const LIGNES: L[] = [
  { id: 'a', nom: 'Bravo', groupe: 'Agences', n: 2 },
  { id: 'b', nom: 'Alpha', groupe: 'Site principal', n: 10 },
  { id: 'c', nom: 'Charlie', groupe: 'Agences', n: 1 },
]
const COLS: Colonne<L>[] = [{ cle: 'nom', lib: 'Nom' }, { cle: 'n', lib: 'Effectif', num: true }]

function Liste({ onOuvrir = () => {}, lignes = LIGNES }: { onOuvrir?: (l: L) => void; lignes?: L[] }) {
  const [tri, setTri] = useState<Tri>({ cle: 'nom', sens: 1 })
  const [replies, setReplies] = useState(new Set<string>())
  return (
    <ListeAdmin
      titre="Sites" lignes={lignes} colonnes={COLS} cle={(l) => l.id} nomDe={(l) => l.nom} tri={tri} onTri={setTri}
      groupe={(l) => l.groupe} ordreGroupes={['Site principal']} depliable replies={replies}
      onReplier={(g) => setReplies((s) => { const x = new Set(s); if (x.has(g)) x.delete(g); else x.add(g); return x })}
      totaux={(m) => ({ n: m.reduce((s, l) => s + l.n, 0) })}
      onOuvrir={onOuvrir} vide={<p>Rien</p>}
    />
  )
}
const lignesVues = () => screen.getAllByRole('row').slice(1).map((r) => r.textContent)

afterEach(() => vi.useRealTimers())

test('groupes dans l’ordre donné, totaux, tri et aria-sort, légende', () => {
  render(<Liste />)
  expect(lignesVues()).toEqual(['▾ Site principal (1)10', 'Alpha10Modifier', '▾ Agences (2)3', 'Bravo2Modifier', 'Charlie1Modifier'])
  expect(screen.getByRole('table')).toHaveAccessibleName('Sites, trié par Nom')
  expect(screen.getByRole('columnheader', { name: 'Nom' })).toHaveAttribute('aria-sort', 'ascending')
  fireEvent.click(screen.getByRole('button', { name: 'Nom' }))
  expect(screen.getByRole('columnheader', { name: 'Nom' })).toHaveAttribute('aria-sort', 'descending')
  expect(lignesVues()).toEqual(['▾ Site principal (1)10', 'Alpha10Modifier', '▾ Agences (2)3', 'Charlie1Modifier', 'Bravo2Modifier'])
  // tri numérique
  fireEvent.click(screen.getByRole('button', { name: 'Effectif' }))
  expect(lignesVues().slice(3)).toEqual(['Charlie1Modifier', 'Bravo2Modifier'])
  expect(screen.getByRole('table')).toHaveAccessibleName('Sites, trié par Effectif')
})

test('groupe replié : enfants masqués, aria-expanded', () => {
  render(<Liste />)
  const b = screen.getByRole('button', { name: /Agences \(2\)/ })
  expect(b).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(b)
  expect(b).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Bravo')).toBeNull()
  expect(screen.getByText('Alpha')).toBeInTheDocument()
})

test('« Modifier » nommé avec la ligne ; clic sur la ligne ouvre aussi ; liste vide', () => {
  const ouvrir = vi.fn()
  const { unmount } = render(<Liste onOuvrir={ouvrir} />)
  fireEvent.click(screen.getByRole('button', { name: 'Modifier Bravo' }))
  expect(ouvrir).toHaveBeenLastCalledWith(LIGNES[0])
  fireEvent.click(screen.getByText('Charlie'))
  expect(ouvrir).toHaveBeenLastCalledWith(LIGNES[2])
  expect(ouvrir).toHaveBeenCalledTimes(2)
  unmount()
  render(<Liste lignes={[]} />)
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByText('Rien')).toBeInTheDocument()
})

function Fiche({ onFin }: { onFin: () => void }) {
  const garde = useGardeFiche()
  const [ouvert, setOuvert] = useState(true)
  const [err, setErr] = useState(false)
  if (!ouvert) return <p>fermée</p>
  return (
    <>
      <VoletFiche
        titre="Douala" modifie={garde.modifie} onSaisie={() => garde.setModifie(true)}
        onAnnuler={() => garde.garder(() => { setOuvert(false); onFin() })}
        onEnregistrer={() => { setErr(true); return false }}
      >
        <label>Code<input /></label>
        <label>Nom<input aria-invalid={err || undefined} /></label>
      </VoletFiche>
      {garde.dialogue}
    </>
  )
}

test('volet : focus au premier champ, Échap = Annuler, garde si modifié, focus sur le champ en erreur', async () => {
  const fin = vi.fn()
  render(<Fiche onFin={fin} />)
  const fiche = screen.getByRole('region', { name: 'Douala' })
  expect(within(fiche).getByLabelText('Code')).toHaveFocus()
  fireEvent.click(within(fiche).getByRole('button', { name: 'Enregistrer' }))
  await vi.waitFor(() => expect(within(fiche).getByLabelText('Nom')).toHaveFocus())
  fireEvent.input(within(fiche).getByLabelText('Code'), { target: { value: 'x' } })
  expect(within(fiche).getByText('Non enregistré')).toBeInTheDocument()
  fireEvent.keyDown(within(fiche).getByLabelText('Code'), { key: 'Escape' })
  const d = screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })
  fireEvent.click(within(d).getByRole('button', { name: 'Annuler' }))
  expect(fin).not.toHaveBeenCalled()
  fireEvent.click(within(fiche).getByRole('button', { name: 'Fermer la fiche' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })).getByRole('button', { name: 'Quitter sans enregistrer' }))
  expect(fin).toHaveBeenCalledOnce()
  expect(screen.getByText('fermée')).toBeInTheDocument()
})

test('volet non modifié : Échap ferme sans confirmation', () => {
  const fin = vi.fn()
  render(<Fiche onFin={fin} />)
  fireEvent.keyDown(screen.getByLabelText('Code'), { key: 'Escape' })
  expect(fin).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).toBeNull()
})

function Message({ annuler }: { annuler: () => void }) {
  const m = useMessage()
  return (
    <>
      <button type="button" onClick={() => m.afficher('Site désactivé.', annuler)}>Agir</button>
      {m.element}
    </>
  )
}

test('message avec « Annuler » : focus dessus, Échap rend le focus, disparaît après 8 s', () => {
  vi.useFakeTimers()
  const annuler = vi.fn()
  render(<Message annuler={annuler} />)
  const agir = screen.getByRole('button', { name: 'Agir' })
  agir.focus()
  fireEvent.click(agir)
  const b = screen.getByRole('button', { name: 'Annuler' })
  expect(b).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Site désactivé.')
  fireEvent.keyDown(b, { key: 'Escape' })
  expect(screen.queryByRole('button', { name: 'Annuler' })).toBeNull()
  expect(agir).toHaveFocus()
  expect(annuler).not.toHaveBeenCalled()

  fireEvent.click(agir)
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(annuler).toHaveBeenCalledOnce()

  fireEvent.click(agir)
  agir.focus()
  act(() => { vi.advanceTimersByTime(8000) })
  expect(screen.getByRole('status')).toHaveTextContent('')
})

test('tri des montants en texte : décimales et négatifs comparés comme des nombres, sans flottant', () => {
  const t = ['1234.6', '1234.50', '-3', '-12.5', '99', '', '1234.5', '00099.0', '123456789012345678.1', '123456789012345678.09']
  expect([...t].sort(cmpDecimal)).toEqual(
    ['-12.5', '-3', '99', '00099.0', '1234.50', '1234.5', '1234.6', '123456789012345678.09', '123456789012345678.1', ''])
})
