// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Modal } from '../circuit/ui/Modal'
import { mayWalkRooms } from './roomKeys'

/** what App's own listener is told, which is on the window like this one */
let walks: boolean[] = []
const hear = (e: KeyboardEvent) => void walks.push(mayWalkRooms(e))
beforeEach(() => {
  walks = []
  window.addEventListener('keydown', hear)
})
afterEach(() => {
  window.removeEventListener('keydown', hear)
  cleanup()
})

describe('an arrow key walks to the next room', () => {
  const room = (dialog: boolean) => (
    <>
      <button onKeyDown={(e) => e.key === 'ArrowLeft' && e.preventDefault()}>a tab</button>
      <input aria-label="a field" />
      {dialog && (
        <Modal title="A rating" onClose={() => undefined}>
          nothing saved yet
        </Modal>
      )}
    </>
  )
  const press = (name: string, key = 'ArrowRight', held = {}) => {
    walks = []
    fireEvent.keyDown(screen.getByRole(name === 'a field' ? 'textbox' : 'button', { name }), {
      key,
      ...held,
    })
    return walks
  }

  it('from a button, and not from a field, with Alt, or when something has answered it', () => {
    render(room(false))
    expect(press('a tab')).toEqual([true])
    expect(press('a field')).toEqual([false])
    expect(press('a tab', 'ArrowRight', { altKey: true })).toEqual([false])
    expect(press('a tab', 'ArrowLeft')).toEqual([false])
  })

  /* a photo at full size and the phone's menu cover the page without being one of the site's dialogs */
  it('nor from behind anything else that covers the page', () => {
    const { rerender } = render(
      <>
        {room(false)}
        <div role="dialog" aria-modal="true" aria-label="A photo">
          <button>a photo</button>
        </div>
      </>,
    )
    expect(press('a photo')).toEqual([false])
    rerender(room(false))
    expect(press('a tab')).toEqual([true])
  })

  /* ⚠️ the dialog went with the room, and what was filled in with it */
  it('and not while a dialog is open, and again once it is shut', () => {
    const { rerender } = render(room(true))
    expect(press('Close')).toEqual([false])
    walks = []
    fireEvent.keyDown(document.body, { key: 'ArrowRight' })
    expect(walks).toEqual([false])
    rerender(room(false))
    expect(press('a tab')).toEqual([true])
  })
})
