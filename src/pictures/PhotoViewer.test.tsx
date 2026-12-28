// @vitest-environment happy-dom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PhotoViewer } from './PhotoViewer'

afterEach(cleanup)

/** a thumbnail button that opens the viewer, the way the Feed's LogPhoto does */
function Opener({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Open the photo</button>
      <button>＋ Kudos</button>
      {open && (
        <PhotoViewer
          src="x.jpg"
          alt="a run"
          onClose={() => {
            onClose()
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

describe('PhotoViewer', () => {
  it('takes focus when it opens', () => {
    render(<Opener />)
    const open = screen.getByRole('button', { name: 'Open the photo' })
    open.focus()
    fireEvent.click(open)
    expect(document.activeElement).toBe(screen.getByRole('dialog'))
  })

  it('keeps Tab on itself rather than walking the page under the scrim', () => {
    render(<Opener />)
    fireEvent.click(screen.getByRole('button', { name: 'Open the photo' }))
    const dialog = screen.getByRole('dialog')
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    dialog.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(dialog)
  })

  it('gives focus back to the thumbnail when it closes', () => {
    const closed = vi.fn()
    render(<Opener onClose={closed} />)
    const open = screen.getByRole('button', { name: 'Open the photo' })
    open.focus()
    fireEvent.click(open)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(closed).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(open)
  })
})
