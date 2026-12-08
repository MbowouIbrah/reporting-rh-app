import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import ChoixUnique from './ChoixUnique'

const OPTIONS = ['2025', '2026', '2027'].map((a) => ({ valeur: a, nom: a }))

test('menu de l’appli : choix à la souris, au clavier, Échap ferme sans changer', () => {
  const onChange = vi.fn()
  render(<ChoixUnique libelle="Année" options={OPTIONS} valeur="2026" onChange={onChange} />)
  const bouton = screen.getByRole('button', { name: 'Année 2026' })
  fireEvent.click(bouton)
  expect(screen.getByRole('option', { name: '2026' })).toHaveAttribute('aria-selected', 'true')
  fireEvent.click(screen.getByRole('option', { name: '2025' }))
  expect(onChange).toHaveBeenCalledWith('2025')
  expect(screen.queryByRole('listbox')).toBeNull()

  fireEvent.keyDown(bouton, { key: 'ArrowDown' })
  fireEvent.keyDown(bouton, { key: 'ArrowDown' })
  fireEvent.keyDown(bouton, { key: 'Enter' })
  expect(onChange).toHaveBeenLastCalledWith('2027')

  fireEvent.click(bouton)
  fireEvent.keyDown(bouton, { key: 'Escape' })
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(onChange).toHaveBeenCalledTimes(2)
})
