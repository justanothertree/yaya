// @vitest-environment happy-dom
import { lazy } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ts from 'typescript'
import app from '../App.tsx?raw'
import { DidNotLoad, ShellPiece } from './ShellPiece'

/**
 * A shell piece that never arrives costs only itself: the page beside it stays, and a dialog that
 * somebody asked for says so rather than doing nothing.
 */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/* a chunk that is not there any more, as a deploy leaves one for a tab that is still open */
const Gone = lazy(() => Promise.reject(new Error('Failed to fetch dynamically imported module')))

describe('ShellPiece', () => {
  it('shows what arrives', async () => {
    const Dock = lazy(() => Promise.resolve({ default: () => <p>the dock</p> }))
    render(
      <ShellPiece>
        <Dock />
      </ShellPiece>,
    )
    expect(await screen.findByText('the dock')).toBeTruthy()
  })

  it('keeps the rest of the page when a piece fails to arrive', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <main>
        <p>the room</p>
        <ShellPiece>
          <Gone />
        </ShellPiece>
      </main>,
    )
    /* inside act, so React has retried the rejected load and thrown before anything is read */
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(console.error).toHaveBeenCalled()
    expect(screen.getByText('the room')).toBeTruthy()
    expect(document.querySelector('main')?.textContent).toBe('the room')
  })

  it('tells somebody who asked for a dialog that it did not load, with a way out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const close = vi.fn()
    render(
      <ShellPiece failed={<DidNotLoad onClose={close} />}>
        <Gone />
      </ShellPiece>,
    )
    expect((await screen.findByRole('alert')).textContent).toMatch(/didn’t load/)
    screen.getByRole('button', { name: 'Close' }).click()
    expect(close).toHaveBeenCalledTimes(1)
  })
})

describe('the pieces of the shell the app fetches', () => {
  /* ⚠️ READ FROM THE SOURCE, because the app cannot be drawn in a test. The floating visualiser
     was the one piece with nothing round it: popped out of a tab that a deploy had left behind,
     it replaced the whole site with an error card (found 30 Dec 2026). */
  const file = ts.createSourceFile('App.tsx', app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const inside = (piece: string) => {
    const out: string[][] = []
    const visit = (node: ts.Node, above: string[]) => {
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText() === piece) out.push(above)
      const here = ts.isJsxElement(node) ? [...above, node.openingElement.tagName.getText()] : above
      ts.forEachChild(node, (child) => visit(child, here))
    }
    visit(file, [])
    return out
  }

  it('each have a boundary of their own, the floating visualiser with the rest', () => {
    for (const piece of ['VizFloat', 'AudioDock', 'BugReport', 'WhatsHere', 'AppearanceDialog']) {
      const places = inside(piece)
      expect(places.length, `${piece} is drawn in one place`).toBe(1)
      expect(places[0], piece).toContain('ShellPiece')
    }
    /* the control: a room is not one of them */
    expect(inside('PaintRoom')[0]).not.toContain('ShellPiece')
  })
})
