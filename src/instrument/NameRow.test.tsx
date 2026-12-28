// @vitest-environment happy-dom
import { StrictMode, useState, type ComponentProps } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { watchHands } from './keyOwner'
import { NameRow } from './NameRow'

/**
 * The box a song is named in, in the page. StrictMode because the app runs in it: every effect here
 * mounts twice in development, and a focus that only works once would be a focus nobody gets there.
 */
type Props = ComponentProps<typeof NameRow>
const saves = vi.fn<Props['onSave']>()
const ask = (over: Partial<Props> = {}) => (
  <StrictMode>
    <NameRow title="t" label="Name this song" disabled={false} onSave={saves} {...over}>
      Keep
    </NameRow>
    <button>Elsewhere</button>
  </StrictMode>
)

const opener = () => screen.getByRole('button', { name: 'Keep' }) as HTMLButtonElement
const box = () => screen.queryByRole('textbox', { name: 'Name this song' }) as HTMLInputElement
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
const press = (el: Element, key: string, more = {}) => fireEvent.keyDown(el, { key, ...more })
const type = (value: string) => fireEvent.change(box(), { target: { value } })
const settle = () => act(async () => {})

/** what reaches the window, which is where the room and its side panels listen */
let heard: string[] = []
const hear = (e: KeyboardEvent) => heard.push(e.key)
beforeEach(() => {
  heard = []
  saves.mockReset().mockReturnValue(true)
  window.addEventListener('keydown', hear)
})
afterEach(() => {
  window.removeEventListener('keydown', hear)
  cleanup()
})

describe('opening it', () => {
  it('puts the hands in the box, with the offered name selected so typing replaces it', () => {
    render(ask({ offered: 'Funk sketch' }))
    expect(box()).toBeNull()
    expect(opener().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(opener())
    expect(document.activeElement).toBe(box())
    expect([box().value, box().selectionStart, box().selectionEnd]).toEqual(['Funk sketch', 0, 11])
    expect(opener().getAttribute('aria-expanded')).toBe('true')
    /* and the button names the box it opened */
    expect(document.getElementById(opener().getAttribute('aria-controls')!)!.contains(box())).toBe(
      true,
    )
  })

  it('opens with the offered name again after a name typed and cancelled', () => {
    render(ask({ offered: 'Funk sketch' }))
    fireEvent.click(opener())
    type('something else')
    fireEvent.click(button('Cancel'))
    expect(box()).toBeNull()
    fireEvent.click(opener())
    expect(box().value).toBe('Funk sketch')
  })

  it('not with nothing to save, and it can still be closed if that happens while it is open', () => {
    const { rerender } = render(ask({ disabled: true }))
    expect(opener().disabled).toBe(true)
    rerender(ask())
    fireEvent.click(opener())
    type('Mine')
    rerender(ask({ disabled: true }))
    expect(button('Save').disabled).toBe(true)
    press(box(), 'Enter')
    expect(saves).not.toHaveBeenCalled()
    expect(opener().disabled).toBe(false)
    fireEvent.click(opener())
    expect(box()).toBeNull()
  })
})

describe('saving', () => {
  it('Enter saves the name without its spaces, closes the box and goes back to the button', async () => {
    render(ask())
    fireEvent.click(opener())
    type('  Late one  ')
    press(box(), 'Enter')
    await settle()
    expect(saves.mock.calls).toEqual([['Late one']])
    expect(box()).toBeNull()
    expect(document.activeElement).toBe(opener())
  })

  it('so does Save', async () => {
    render(ask())
    fireEvent.click(opener())
    type('Late one')
    fireEvent.click(button('Save'))
    await settle()
    expect(saves.mock.calls).toEqual([['Late one']])
    expect(box()).toBeNull()
  })

  it('no name is no save', () => {
    render(ask())
    fireEvent.click(opener())
    expect(button('Save').disabled).toBe(true)
    type('   ')
    expect(button('Save').disabled).toBe(true)
    press(box(), 'Enter')
    expect(saves).not.toHaveBeenCalled()
    expect(box()).not.toBeNull()
  })

  /* an Enter held from the press that opened it, and the Enter that picks a word in an IME */
  it.each([{ repeat: true }, { isComposing: true }, { keyCode: 229 }])(
    'not on an Enter with %o',
    (more) => {
      render(ask({ offered: 'Funk sketch' }))
      fireEvent.click(opener())
      press(box(), 'Enter', more)
      expect(saves).not.toHaveBeenCalled()
    },
  )

  it('a save that was refused leaves the name there to try again, and says why under it', async () => {
    saves.mockReturnValue('No room.')
    render(ask())
    const said = () => screen.getByRole('status', { hidden: true }).textContent
    const line = screen.getByRole('status', { hidden: true })
    fireEvent.click(opener())
    type('Late one')
    press(box(), 'Enter')
    await settle()
    expect(box().value).toBe('Late one')
    expect(document.activeElement).toBe(box())
    expect(said()).toBe('No room.')
    /* the same region throughout, or a reader is not told */
    expect(screen.getByRole('status')).toBe(line)
    fireEvent.click(button('Cancel'))
    expect(said()).toBe('')
    fireEvent.click(opener())
    expect(said()).toBe('')
    /* the Enter that asked, still held, does not ask again and again */
    saves.mockClear()
    type('Late one')
    press(box(), 'Enter')
    await settle()
    press(box(), 'Enter', { repeat: true })
    expect(saves).toHaveBeenCalledTimes(1)
    /* a plain no is somebody else's to explain */
    saves.mockReturnValue(false)
    type('Late one')
    fireEvent.click(button('Save'))
    await settle()
    expect([box().value, said()]).toEqual(['Late one', ''])
  })

  /* the Enter that saved, held a little long, and by now over the button that opens the box */
  it('a held Enter does not open it again', async () => {
    render(ask())
    fireEvent.click(opener())
    type('Late one')
    press(box(), 'Enter')
    await settle()
    expect(document.activeElement).toBe(opener())
    /* false is "prevented", which is what stops the browser clicking the button */
    expect(press(opener(), 'Enter', { repeat: true })).toBe(false)
    expect(press(opener(), 'Enter')).toBe(true)
    expect(press(opener(), 'z', { repeat: true })).toBe(true)
  })

  /* a kept name is cut at sixty units wherever a song is read, which can go through an emoji */
  it('takes sixty characters, and offers no half of one', () => {
    render(ask({ offered: 'x'.repeat(59) + '🎵'.slice(0, 1) }))
    fireEvent.click(opener())
    expect(box().maxLength).toBe(60)
    expect(box().value).toBe('x'.repeat(59))
    type('y'.repeat(70))
    expect(box().value).toBe('y'.repeat(60))
  })
})

/** a save that takes a while, as the page's does */
function Slow({ answer }: { answer: Promise<boolean> }) {
  const [busy, setBusy] = useState(false)
  return ask({
    busy,
    busyWords: 'Saving it…',
    onSave: async (name) => {
      void saves(name)
      setBusy(true)
      try {
        return await answer
      } finally {
        setBusy(false)
      }
    },
  })
}

describe('while it saves', () => {
  const start = () => {
    let say!: (ok: boolean) => void
    render(<Slow answer={new Promise<boolean>((r) => (say = r))} />)
    fireEvent.click(opener())
    type('Late one')
    fireEvent.click(button('Save'))
    return (ok: boolean) => act(async () => say(ok))
  }

  it('says so, and cannot be sent twice, renamed or closed', async () => {
    const say = start()
    await settle()
    expect(box().readOnly).toBe(true)
    expect(opener().disabled).toBe(true)
    for (const name of ['Saving it…', 'Cancel']) {
      expect(button(name).getAttribute('aria-disabled')).toBe('true')
      /* and not `disabled`, which would drop the focus on the page */
      expect(button(name).disabled).toBe(false)
      fireEvent.click(button(name))
    }
    press(box(), 'Enter')
    press(box(), 'Escape')
    expect(saves).toHaveBeenCalledTimes(1)
    expect(box()).not.toBeNull()
    await say(true)
    expect(box()).toBeNull()
  })

  it('somebody who has gone on to another control is left there', async () => {
    const say = start()
    await settle()
    act(() => button('Elsewhere').focus())
    await say(true)
    expect(box()).toBeNull()
    expect(document.activeElement).toBe(button('Elsewhere'))
  })

  it('and somebody who has pressed the page itself is left with nothing focused', async () => {
    for (const ok of [true, false]) {
      const say = start()
      await settle()
      act(() => (document.activeElement as HTMLElement).blur())
      await say(ok)
      expect(document.activeElement, ok ? 'saved' : 'refused').toBe(document.body)
      cleanup()
    }
  })

  /* a stroke in Paint takes the press and leaves the focus in the box, and the next Ctrl+Z goes by
     whichever of the two was last */
  it('hands in another window on the canvas are left there', async () => {
    const stop = watchHands()
    try {
      for (const pressed of ['circuit:paint', 'circuit:instrument']) {
        let say!: (ok: boolean) => void
        const answer = new Promise<boolean>((r) => (say = r))
        render(
          <InCanvasWindow value={{ inWindow: true, paneId: 'circuit:instrument' }}>
            <div data-czid="circuit:instrument">
              <Slow answer={answer} />
              <p data-testid="circuit:instrument" />
            </div>
            <div data-czid="circuit:paint" data-testid="circuit:paint" />
          </InCanvasWindow>,
        )
        fireEvent.click(opener())
        type('Late one')
        act(() => button('Save').focus())
        fireEvent.click(button('Save'))
        await settle()
        fireEvent.pointerDown(screen.getByTestId(pressed))
        await act(async () => say(true))
        expect(box()).toBeNull()
        const here = pressed === 'circuit:instrument'
        expect(document.activeElement === opener(), pressed).toBe(here)
        cleanup()
      }
    } finally {
      stop()
    }
  })
})

describe('Escape', () => {
  it('closes the box and nothing behind it, from anywhere in it: the window never hears it', () => {
    render(ask({ offered: 'Funk sketch' }))
    for (const from of [box, () => button('Save'), () => button('Cancel')]) {
      fireEvent.click(opener())
      act(() => from().focus())
      press(from(), 'Escape')
      expect(box()).toBeNull()
      expect(heard).toEqual([])
      expect(document.activeElement).toBe(opener())
    }
  })

  it('held a little long goes no further either, and a fresh one on the button does', () => {
    render(ask())
    fireEvent.click(opener())
    press(box(), 'Escape')
    expect(document.activeElement).toBe(opener())
    press(opener(), 'Escape', { repeat: true })
    expect(heard).toEqual([])
    press(opener(), 'Escape')
    expect(heard).toEqual(['Escape'])
  })

  it('that drops a word half picked in an IME leaves the box, and goes no further either', () => {
    render(ask())
    fireEvent.click(opener())
    press(box(), 'Escape', { isComposing: true })
    /* the same key as Safari sends it, with the word already ended */
    press(box(), 'Escape', { keyCode: 229 })
    expect(box()).not.toBeNull()
    expect(heard).toEqual([])
  })

  it('every other key still reaches the room', () => {
    render(ask())
    fireEvent.click(opener())
    press(box(), 'z', { ctrlKey: true })
    press(box(), 'Enter')
    expect(heard).toEqual(['z', 'Enter'])
  })
})

/* Z rings a note and is also a letter: held while the box is opened with the mouse, it repeats */
it('a note held as it opens does not type itself over the name', () => {
  render(ask({ offered: 'Funk sketch' }))
  fireEvent.click(opener())
  expect(press(box(), 'z', { repeat: true })).toBe(false)
  /* the room still hears it, as it hears every key */
  expect(heard).toEqual(['z'])
  /* let go of: from the next key pressed here, a held one types as it does anywhere */
  expect(press(box(), 'o')).toBe(true)
  expect(press(box(), 'o', { repeat: true })).toBe(true)
  /* and again the next time it opens */
  fireEvent.click(button('Cancel'))
  fireEvent.click(opener())
  expect(press(box(), 'z', { repeat: true })).toBe(false)
})

describe('the song changing while it is open', () => {
  it('a name only offered follows the song, and one that was typed is left alone', () => {
    const { rerender } = render(ask({ offered: 'Funk sketch' }))
    fireEvent.click(opener())
    rerender(ask({ offered: 'Slow blues' }))
    expect(box().value).toBe('Slow blues')
    type('Song for Mum')
    rerender(ask({ offered: 'Sunday' }))
    expect(box().value).toBe('Song for Mum')
    rerender(ask({ offered: '' }))
    expect(box().value).toBe('Song for Mum')
  })

  it('why it was refused stays until what it was about changes', async () => {
    saves.mockReturnValue('No room.')
    const { rerender } = render(ask({ about: '200', offered: 'Funk sketch' }))
    fireEvent.click(opener())
    press(box(), 'Enter')
    await settle()
    rerender(ask({ about: '200', offered: 'Slow blues' }))
    expect(screen.getByRole('status').textContent).toBe('No room.')
    rerender(ask({ about: '199', offered: 'Slow blues' }))
    expect(screen.getByRole('status').textContent).toBe('')
    /* and the box is still there to try again from */
    expect(box().value).toBe('Slow blues')
  })
})
