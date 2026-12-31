// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dialogIsOpen, useDialogContract } from './dialogContract'

/**
 * One dialog open over another, asked through the hook itself.
 *
 * Every dialog here listens on `window`, so two open at once both heard every key: Escape closed
 * the pair, and Tab was answered by each in turn until focus sat on the top one's ✕ for good (the
 * 22 Dec 2026 client audit, found on a rating sheet opened from a review's detail). The keys are
 * pressed on a control INSIDE the top dialog, where a real one starts — dispatched on `window`,
 * the two listeners would run in the order they were added and prove nothing about a person.
 */

/** A dialog the way every one on this site is built: ✕ first, then the content, on the body. */
function Dialog({
  name,
  onClose,
  open = true,
  children,
}: {
  name: string
  onClose: () => void
  open?: boolean
  children?: ReactNode
}) {
  const box = useRef<HTMLDivElement | null>(null)
  useDialogContract(box, onClose, open)
  if (!open) return null
  return createPortal(
    <div ref={box} role="dialog" aria-label={name} tabIndex={-1}>
      <button onClick={onClose}>Close {name}</button>
      {children}
    </div>,
    document.body,
  )
}

const closeDetail = vi.fn()
const closeRating = vi.fn()

/** A review's detail, and the rating sheet its Edit button opens over it. */
function Stack({ detail = true, rating = false }: { detail?: boolean; rating?: boolean }) {
  return (
    <>
      {detail && (
        <Dialog key="detail" name="detail" onClose={closeDetail}>
          <button>Edit</button>
        </Dialog>
      )}
      {rating && (
        <Dialog key="rating" name="rating" onClose={closeRating}>
          <input aria-label="Score" />
          <textarea aria-label="Hot take" />
          <button>Save</button>
        </Dialog>
      )}
    </>
  )
}

afterEach(() => {
  cleanup()
  closeDetail.mockClear()
  closeRating.mockClear()
})

/** the detail first, then the sheet over it — two commits, the way a press on Edit makes them */
function openBoth() {
  const view = render(<Stack />)
  view.rerender(<Stack rating />)
  return view
}

describe('one dialog open over another', () => {
  it('Escape closes the one on top and leaves the one under it open', () => {
    openBoth()
    fireEvent.keyDown(screen.getByLabelText('Score'), { key: 'Escape' })
    expect(closeRating).toHaveBeenCalledTimes(1)
    expect(closeDetail).not.toHaveBeenCalled()
  })

  it('Tab moves on from a field in the top dialog instead of jumping to its ✕', () => {
    openBoth()
    const score = screen.getByLabelText('Score')
    score.focus()
    /* true = nobody prevented it, so the browser takes focus to the next control by itself */
    expect(fireEvent.keyDown(score, { key: 'Tab' })).toBe(true)
    expect(document.activeElement).toBe(score)
    expect(fireEvent.keyDown(score, { key: 'Tab', shiftKey: true })).toBe(true)
    expect(document.activeElement).toBe(score)
  })

  it('Tab off the last control of the top dialog comes round to its own first one', () => {
    openBoth()
    const save = screen.getByRole('button', { name: 'Save' })
    save.focus()
    fireEvent.keyDown(save, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close rating' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(save)
  })

  it('closing the top one gives the keys back to the one under it', () => {
    const view = openBoth()
    view.rerender(<Stack />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit' }), { key: 'Escape' })
    expect(closeDetail).toHaveBeenCalledTimes(1)
    expect(closeRating).not.toHaveBeenCalled()
  })

  it('the top one keeps the keys when the one under it is the first to go', () => {
    const view = openBoth()
    view.rerender(<Stack detail={false} rating />)
    fireEvent.keyDown(screen.getByLabelText('Score'), { key: 'Escape' })
    expect(closeRating).toHaveBeenCalledTimes(1)
    expect(closeDetail).not.toHaveBeenCalled()
  })

  it('a dialog that is mounted but closed does not take the keys from an open one', () => {
    /* the bug report stays mounted and renders nothing until it is opened */
    const closeReport = vi.fn()
    render(
      <>
        <Stack />
        <Dialog name="report" onClose={closeReport} open={false} />
      </>,
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit' }), { key: 'Escape' })
    expect(closeDetail).toHaveBeenCalledTimes(1)
    expect(closeReport).not.toHaveBeenCalled()
  })
})

describe('a dialog that stays mounted while it is closed, as the bug report does', () => {
  const page = (open: boolean) => (
    <>
      <button>first</button>
      <button>second</button>
      <Dialog name="report" onClose={() => {}} open={open} />
    </>
  )

  it('gives the focus back to what opened it this time, not what opened it the first time', () => {
    const view = render(page(false))
    for (const from of ['first', 'second']) {
      const opener = screen.getByRole('button', { name: from })
      opener.focus()
      view.rerender(page(true))
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close report' }))
      view.rerender(page(false))
      expect(document.activeElement).toBe(opener)
    }
  })

  /* a new room takes the focus, and not from under a dialog */
  it('counts as one that is open only while it is', () => {
    const view = render(page(false))
    expect(dialogIsOpen()).toBe(false)
    view.rerender(page(true))
    expect(dialogIsOpen()).toBe(true)
    view.rerender(page(false))
    expect(dialogIsOpen()).toBe(false)
  })
})
