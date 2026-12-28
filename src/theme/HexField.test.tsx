// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HexField } from './ColorField'

/** the code box beside a pad, with everything it hands on written down */
let handed: string[] = []
function Beside({ start = '#4422aa' }: { start?: string }) {
  const [colour, setColour] = useState(start)
  const [open, setOpen] = useState(true)
  return (
    <>
      {open && (
        <HexField
          label="Colour code"
          value={colour}
          onChange={(c) => {
            handed.push(c)
            setColour(c)
          }}
        />
      )}
      <button onClick={() => setColour('#00aa55')}>drag the pad</button>
      <button onClick={() => setOpen(false)}>close it</button>
      <output>{colour}</output>
    </>
  )
}

const box = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Colour code' })
const colour = () => screen.getByRole('status').textContent
/** one key at a time, as it arrives */
const type = (text: string) => {
  for (let i = 1; i <= text.length; i++)
    fireEvent.change(box(), { target: { value: text.slice(0, i) } })
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  handed = []
})
afterEach(cleanup)

describe('typing a colour code', () => {
  it('is used at the sixth digit, and never half way', () => {
    render(<Beside />)
    type('#FF8800')
    /* not #ff8, which is a colour too, on the way there */
    expect(handed).toEqual(['#ff8800'])
    /* and the characters stay as they were typed until the box is left */
    expect(box().value).toBe('#FF8800')
    fireEvent.blur(box())
    expect(box().value).toBe('#ff8800')
    expect(handed).toEqual(['#ff8800'])
  })

  it('takes three digits when the box is left, or on Enter', () => {
    render(<Beside />)
    type('f80')
    expect(handed).toEqual([])
    fireEvent.blur(box())
    expect([colour(), box().value]).toEqual(['#ff8800', '#ff8800'])
    type('0a3')
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect([colour(), box().value]).toEqual(['#00aa33', '#00aa33'])
  })

  it('takes them when the box is closed over them, too', () => {
    /* pressing the paper folds the popover away, and the field goes without being left */
    render(<Beside />)
    type('f80')
    act(() => press('close it'))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(colour()).toBe('#ff8800')
  })

  it('says what is wrong on Enter, keeps what was typed, and lets go of it on the way out', () => {
    render(<Beside />)
    type('zzz')
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(screen.getByRole('alert').textContent).toBe('Six digits, like #ff8800.')
    expect(box().getAttribute('aria-invalid')).toBe('true')
    expect(box().getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
    expect(box().value).toBe('zzz')

    fireEvent.blur(box())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(box().value).toBe('#4422aa')
    expect(handed).toEqual([])
  })

  it('does not move the swatches under a press on one after a code was refused', () => {
    render(<Beside />)
    const line = () => document.querySelector<HTMLElement>('.cf-code-help')
    type('zzz')
    /* no gap for it until it has something to say */
    expect(line()).toBeNull()
    fireEvent.keyDown(box(), { key: 'Enter' })
    const said = line()!
    expect(said.style.visibility).toBe('')

    /* the press takes the focus out of the box while the mouse is still down: the line stops being
       said and goes on taking up its room, or the click lands beside the swatch */
    fireEvent.blur(box())
    expect(line()).toBe(said)
    expect(said.style.visibility).toBe('hidden')
    type('ff')
    expect(line()).toBe(said)
    /* and the next one refused is said again */
    fireEvent.keyDown(box(), { key: 'Enter' })
    expect(screen.getByRole('alert')).toBe(said)
  })

  it('puts the colour back on Escape, which goes no further', () => {
    const heard: string[] = []
    const listen = (e: KeyboardEvent) => heard.push(e.key)
    window.addEventListener('keydown', listen)
    try {
      render(<Beside />)
      type('12345')
      fireEvent.keyDown(box(), { key: 'Escape' })
      expect(box().value).toBe('#4422aa')
      expect(heard).toEqual([])
    } finally {
      window.removeEventListener('keydown', listen)
    }
  })

  it('follows the pad, with something half typed in it', () => {
    render(<Beside />)
    type('ff88')
    press('drag the pad')
    expect(box().value).toBe('#00aa55')
    /* and leaving it does not put anything typed for the old colour over the new one */
    fireEvent.blur(box())
    expect(colour()).toBe('#00aa55')
  })

  it('is empty where there is no colour to write down', () => {
    render(<Beside start="" />)
    expect(box().value).toBe('')
    expect(box().placeholder).toBe('#rrggbb')
  })
})
