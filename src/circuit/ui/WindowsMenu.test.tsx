// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanvasPane, LaunchableWindow } from './CircuitCanvas'
import { WindowsMenu } from './WindowsMenu'
import { useWindowsMenu } from './useWindowsMenu'

/**
 * The canvas's ⊞ Windows menu from a keyboard: where focus is when it opens, where it is when it
 * closes, and what a screen reader is told it is.
 *
 * It lost focus at both ends. The panel is drawn a render after the first open (it waits to be
 * told where the button is), so the call that focused its filter ran against nothing and focus
 * stayed on the button — and the panel is portaled to the end of <body>, where Tab from the button
 * does not go. Closing it removed the focused filter and left focus on <body>.
 *
 * The hook and the menu are drawn together the way the canvas draws them, with a control either
 * side so "somewhere else on the page" is a real place.
 */
const PANES: CanvasPane[] = [{ id: 'board', title: 'Board', node: null }]
const CATALOG: LaunchableWindow[] = [
  { id: 'board', title: 'Board' },
  { id: 'paint', title: 'Paint' },
]
const onToggleWindow = vi.fn()
const onTab = vi.fn()

function Bar() {
  const menu = useWindowsMenu()
  return (
    <>
      <button>Tile</button>
      <WindowsMenu
        menu={menu}
        panes={PANES}
        wins={{}}
        topId="board"
        launchableWindows={CATALOG}
        launcherOpenIds={['board']}
        onToggleWindow={onToggleWindow}
        onTab={onTab}
        portalTarget={document.body}
      />
    </>
  )
}

const opener = () => screen.getByRole('button', { name: /⊞/ })
const panel = () => screen.queryByRole('dialog', { name: 'Windows' })
const filter = () => screen.getByRole('searchbox', { name: 'Filter windows' })
/** press the ⊞ button the way Enter does: with focus on it */
const open = () => {
  act(() => opener().focus())
  fireEvent.click(opener())
}

afterEach(() => {
  cleanup()
  onToggleWindow.mockClear()
  onTab.mockClear()
})

describe('opening the Windows menu', () => {
  it('puts focus in the filter the first time, not only from the second', () => {
    render(<Bar />)
    open()
    expect(panel()).toBeTruthy()
    expect(document.activeElement).toBe(filter())
  })

  it('puts it there every time after that too', () => {
    render(<Bar />)
    open()
    fireEvent.keyDown(filter(), { key: 'Escape' })
    open()
    expect(document.activeElement).toBe(filter())
  })

  it('leaves focus where you moved it when the page scrolls under the open menu', () => {
    render(<Bar />)
    open()
    const row = within(panel()!).getByRole('button', { name: 'Add Paint' })
    act(() => row.focus())
    /* a scroll re-measures where the panel goes, which must not be read as the menu opening */
    fireEvent.scroll(window)
    fireEvent(window, new Event('resize'))
    expect(document.activeElement).toBe(row)
  })
})

describe('closing the Windows menu', () => {
  it('hands focus back to the ⊞ button on Escape', () => {
    render(<Bar />)
    open()
    fireEvent.change(filter(), { target: { value: 'pai' } })
    fireEvent.keyDown(filter(), { key: 'Escape' })
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(opener())
  })

  it('does not take the focus when a press somewhere else closes it', () => {
    render(<Bar />)
    open()
    /* a bare pointerdown, as the canvas and a window's title bar leave it: both cancel theirs,
       so no mousedown follows to move the focus anywhere. Put on the ⊞ button here, the next
       Space would open this menu again instead of reaching the room the press was for. */
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Tile' }))
    expect(panel()).toBeNull()
    expect(document.activeElement).not.toBe(opener())
    expect(document.activeElement).toBe(document.body)
  })

  it('and the close after that one hands it back as before', () => {
    render(<Bar />)
    open()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Tile' }))
    /* the press is spent by the close it caused, not remembered for the next */
    open()
    fireEvent.keyDown(filter(), { key: 'Escape' })
    expect(document.activeElement).toBe(opener())
  })

  it('hands it back when the ⊞ button itself closes it', () => {
    render(<Bar />)
    open()
    /* Safari does not focus a button it is clicked on, so focus is still in the filter here */
    fireEvent.click(opener())
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(opener())
  })

  it('leaves focus alone when it had already gone somewhere else', () => {
    render(<Bar />)
    open()
    const tile = screen.getByRole('button', { name: 'Tile' })
    act(() => tile.focus())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(tile)
  })

  it('keeps what was typed in the filter for the next time', () => {
    render(<Bar />)
    open()
    fireEvent.change(filter(), { target: { value: 'pai' } })
    fireEvent.keyDown(filter(), { key: 'Escape' })
    open()
    expect((filter() as HTMLInputElement).value).toBe('pai')
  })
})

describe('what a screen reader is told the Windows menu is', () => {
  it('a button that opens a dialog, and a dialog of plain buttons', () => {
    render(<Bar />)
    expect(opener().getAttribute('aria-haspopup')).toBe('dialog')
    expect(opener().getAttribute('aria-expanded')).toBe('false')
    open()
    expect(opener().getAttribute('aria-expanded')).toBe('true')
    const inside = within(panel()!)
    /* no menu is promised, so nothing in here is an item of one */
    expect(inside.queryAllByRole('menuitem')).toEqual([])
    expect(inside.queryAllByRole('menuitemcheckbox')).toEqual([])
    /* each row is read by what it shows, and its switch by what pressing does */
    expect(inside.getByRole('button', { name: 'Board front' })).toBeTruthy()
    expect(inside.getByRole('button', { name: 'Remove Board' })).toBeTruthy()
    expect(inside.getByRole('button', { name: 'Paint' })).toBeTruthy()
    fireEvent.click(inside.getByRole('button', { name: 'Add Paint' }))
    expect(onToggleWindow).toHaveBeenCalledWith('paint')
  })
})
