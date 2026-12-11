// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import room from '../sections/InstrumentRoom.tsx?raw'
import { WhatsNew } from './WhatsNew'

/**
 * "New in Instrument" under the song (OPEN-DECISIONS §30e, Evan, 4 Dec 2026): where it sits in the
 * room, and what a keyboard is left holding when Got it takes the note away.
 */

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('New in Instrument', () => {
  it('sits under the keys and under the song, so the 1-2-3 steps come first', () => {
    /* read from the room's markup: the steps are SongControls', and the song ends with SongTools */
    const at = (s: string) => {
      const i = room.indexOf(s)
      expect(i, s).toBeGreaterThan(-1)
      return i
    }
    const news = at('<WhatsNew />')
    expect(room.indexOf('<WhatsNew', news + 1), 'drawn once').toBe(-1)
    expect(news).toBeGreaterThan(at('className="inst-keys"'))
    expect(news).toBeGreaterThan(at('<SongControls'))
    expect(news).toBeGreaterThan(at('<SongTools'))
  })

  it('Got it from the keyboard hands focus on, past a sentence with no control in it', () => {
    /* the room after the note, in miniature: its help sentence, the theatre's Show button while
       the visuals float (hidden), and the next control anybody can reach */
    render(
      <div>
        <WhatsNew />
        <p className="muted inst-note">Tap the keys. Nothing is recorded or sent anywhere.</p>
        <section>
          <button hidden>▸ Visuals</button>
        </section>
        <section>
          <button>⧉ Pop out</button>
        </section>
      </div>,
    )
    const gotIt = screen.getByRole('button', { name: 'Got it' })
    gotIt.focus()
    fireEvent.click(gotIt)
    expect(screen.queryByText('New in Instrument')).toBeNull()
    expect(document.activeElement?.textContent).toBe('⧉ Pop out')
  })

  it('a press that never held focus moves nothing, and the note stays closed', () => {
    render(
      <div>
        <WhatsNew />
        <button>⧉ Pop out</button>
      </div>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
    expect(document.activeElement).toBe(document.body)
    cleanup()
    render(<WhatsNew />)
    expect(screen.queryByText('New in Instrument')).toBeNull()
  })
})
