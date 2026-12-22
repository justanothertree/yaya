// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TYPING_KEYS } from '../audio/hands'
import { KeysHelp } from './KeysHelp'
import { INSTRUMENT_KEYS, KEY_ROWS } from './shortcuts'

/** The list of keys, held against the keys: a sheet that is out of date is worse than none. */

afterEach(cleanup)
const drawn = KEY_ROWS.flatMap(({ between, row }) => [...between, ...row]).filter((k) => k !== null)

describe('the keys on the card', () => {
  it('are every key that plays, once each', () => {
    expect([...drawn].sort()).toEqual(Object.keys(TYPING_KEYS).sort())
  })

  it('climb from left to right, each one between its neighbours', () => {
    for (const { between, row } of KEY_ROWS)
      between.forEach((k, i) => {
        const [left, right] = [TYPING_KEYS[row[i]], TYPING_KEYS[row[i + 1]]]
        /* a gap is where the two either side are next to each other */
        expect(right - left, `${row[i]} to ${row[i + 1]}`).toBe(k ? 2 : 1)
        if (k) expect(TYPING_KEYS[k], k).toBe(left + 1)
      })
  })

  it('are the ones the site’s ? overlay lists too', () => {
    const said = INSTRUMENT_KEYS.slice(0, 2)
      .flatMap(([keys, what]) => [...keys.split(' '), ...(what.match(/\b[A-Z\d]\b/g) ?? [])])
      .map((k) => k.toLowerCase())
    expect(said.sort()).toEqual([...drawn].sort())
  })
})

describe('the sheet', () => {
  const open = (over: Partial<Parameters<typeof KeysHelp>[0]> = {}) => {
    const onClose = vi.fn()
    render(<KeysHelp says={(i) => `note ${i}`} lit={() => false} onClose={onClose} {...over} />)
    return onClose
  }

  it('says what each key plays now, and lights the one being played', () => {
    open({ lit: (i) => i === 4 })
    const board = document.querySelector<HTMLElement>('.inst-help-board')!
    const c = within(board).getByText('C').closest('li')!
    expect(c.textContent).toBe('Cnote 4')
    expect([...board.querySelectorAll('.is-lit')]).toEqual([c])
  })

  it('closes from its button', () => {
    const onClose = open()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Escape closes it once, and nothing under it', () => {
    /* the note editor, which listens on window and is re-bound on every render */
    const under = vi.fn()
    const Editor = () => {
      useEffect(() => {
        const key = (e: KeyboardEvent) => void (e.key === 'Escape' && under())
        window.addEventListener('keydown', key)
        return () => window.removeEventListener('keydown', key)
      })
      return null
    }
    render(<Editor />)
    const onClose = open()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(under).not.toHaveBeenCalled()
  })

  it('leaves Escape to a dialog opened on top of it', () => {
    const onClose = open()
    const over = document.createElement('div')
    over.setAttribute('role', 'dialog')
    over.setAttribute('aria-modal', 'true')
    document.body.append(over)
    const theirs = vi.fn()
    window.addEventListener('keydown', theirs)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    window.removeEventListener('keydown', theirs)
    over.remove()
    expect(theirs).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
