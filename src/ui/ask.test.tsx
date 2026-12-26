// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAsk, type ConfirmAsk, type TextAsk } from './ask'

/**
 * The question itself, asked by a page the way a room asks one.
 *
 * ⚠️ WHAT EVERY ONE OF THESE COUNTS IS THE ANSWER, because a promise nobody settles looks exactly
 * like a button that does nothing: no error, no warning, and nothing on the screen to say so.
 */

const DELETE: ConfirmAsk = {
  title: 'Delete “fox”?',
  body: 'It cannot be brought back.',
  yes: 'Delete',
  no: 'Keep it',
}
const NAME: TextAsk = { title: 'Name this picture', label: 'Name', value: 'Sunset', yes: 'Keep it' }

let answers: unknown[] = []
let api: ReturnType<typeof useAsk>
/** a row with a ✕ that asks, a button that wants a name, and a second row to land on */
function Page() {
  const ask = useAsk()
  api = ask
  const [fox, setFox] = useState(true)
  return (
    <div>
      <button
        id="menu"
        onClick={async () => {
          answers.push(await ask.text(NAME))
        }}
      >
        Keep
      </button>
      {fox && (
        <button
          id="cross"
          onClick={async () => {
            const sure = await ask.confirm({
              ...DELETE,
              backTo: () => document.querySelector<HTMLElement>('#menu'),
            })
            answers.push(sure)
            if (sure) setFox(false)
          }}
        >
          ✕
        </button>
      )}
      <output>{ask.open ? 'asking' : 'quiet'}</output>
      {ask.dialog}
    </div>
  )
}

const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 20)))
/** press a button the way a person does, with the keyboard on it afterwards */
const press = async (el: HTMLElement) => {
  el.focus()
  await act(async () => fireEvent.click(el))
}
const button = (name: string) => screen.getByRole('button', { name })
const askName = () => press(button('Keep'))
const askDelete = () => press(button('✕'))
const box = () => document.querySelector<HTMLElement>('.ask-box')
const field = () => screen.getByLabelText<HTMLInputElement>('Name')
/**
 * Enter, and what the browser does with one that nothing prevented: press the button that has the
 * focus, or the form's own button when a field does — if it is not greyed out.
 */
const enter = async (repeat = false) => {
  const at = document.activeElement as HTMLElement
  await act(async () => {
    if (!fireEvent.keyDown(at, { key: 'Enter', repeat })) return
    const target =
      at.tagName === 'BUTTON'
        ? (at as HTMLButtonElement)
        : at.closest('form')?.querySelector<HTMLButtonElement>('[type=submit]')
    if (target && !target.disabled) fireEvent.click(target)
  })
}
const key = (k: string) =>
  act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: k }))

beforeEach(() => {
  answers = []
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('every way of saying no', () => {
  it('Escape, once, and the keyboard is back where it was', async () => {
    render(<Page />)
    await askName()
    expect(screen.getByRole('status', { hidden: true }).textContent).toBe('asking')
    await key('Escape')
    await settle()
    expect(answers).toEqual([null])
    expect(box()).toBeNull()
    expect(document.activeElement).toBe(button('Keep'))
    expect(screen.getByRole('status').textContent).toBe('quiet')
  })

  it('the other button', async () => {
    render(<Page />)
    await askDelete()
    await press(button('Keep it'))
    await settle()
    expect(answers).toEqual([false])
    expect(document.activeElement).toBe(button('✕'))
  })

  it('a press on the page behind — but not letting go there after dragging in the field', async () => {
    render(<Page />)
    await askName()
    const scrim = document.querySelector<HTMLElement>('.ask-scrim')!
    /* selecting the name by dragging out of the box: the browser's click goes to the scrim */
    fireEvent.mouseDown(field())
    fireEvent.mouseUp(scrim)
    fireEvent.click(scrim)
    await settle()
    expect(answers).toEqual([])
    expect(box()).not.toBeNull()

    fireEvent.mouseDown(scrim)
    fireEvent.mouseUp(scrim)
    fireEvent.click(scrim)
    await settle()
    expect(answers).toEqual([null])
  })

  it('a press on the page behind when it was asked in a window that drags on a press', async () => {
    /* the canvas: it takes a press on anything that is not a control, and cancels it — and React
       sends it the ones made in the question too, wherever the question is drawn */
    let drags = 0
    render(
      <div
        onPointerDown={(e) => {
          drags++
          e.preventDefault()
        }}
      >
        <Page />
      </div>,
    )
    /** a press the way a browser sends one: no mouse half if the pointer half was cancelled */
    const pressAt = (el: HTMLElement) => {
      const mouse = fireEvent.pointerDown(el)
      if (mouse) fireEvent.mouseDown(el)
      fireEvent.pointerUp(el)
      if (mouse) fireEvent.mouseUp(el)
      fireEvent.click(el)
    }
    pressAt(screen.getByRole('status'))
    expect(drags).toBe(1)

    await askName()
    pressAt(screen.getByRole('heading', { name: 'Name this picture' }))
    await settle()
    expect([drags, answers]).toEqual([1, []])
    pressAt(document.querySelector<HTMLElement>('.ask-scrim')!)
    await settle()
    expect([drags, answers]).toEqual([1, [null]])
  })

  it('but not the second half of a double click on the button that asked', async () => {
    render(<Page />)
    await askDelete()
    const scrim = document.querySelector<HTMLElement>('.ask-scrim')!
    fireEvent.mouseDown(scrim, { detail: 2 })
    fireEvent.mouseUp(scrim, { detail: 2 })
    fireEvent.click(scrim, { detail: 2 })
    await settle()
    expect(answers).toEqual([])
    expect(box()).not.toBeNull()
  })

  it('leaving the page it was asked on, and asking on a page that has gone', async () => {
    const page = render(<Page />)
    await askName()
    page.unmount()
    await settle()
    expect(answers).toEqual([null])
    expect(box()).toBeNull()
    expect(await api.confirm(DELETE)).toBe(false)
  })

  it('another question, which is then the one on the screen', async () => {
    render(<Page />)
    await askName()
    let second: unknown = 'waiting'
    await act(async () => void api.confirm(DELETE).then((a) => (second = a)))
    expect(answers).toEqual([null])
    expect(document.querySelectorAll('.ask-box')).toHaveLength(1)
    expect(screen.getByRole('alertdialog', { name: 'Delete “fox”?' })).toBe(box())
    expect(second).toBe('waiting')
    await press(button('Delete'))
    await settle()
    expect(second).toBe(true)
    expect(answers).toEqual([null])
  })
})

describe('asking for a name', () => {
  it('starts in the field with what it is called now selected, and Enter keeps it', async () => {
    render(<Page />)
    await askName()
    expect(screen.getByRole('dialog', { name: 'Name this picture' })).toBe(box())
    expect(document.activeElement).toBe(field())
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, 'Sunset'.length])
    await enter()
    await settle()
    expect(answers).toEqual(['Sunset'])
  })

  it('answers with what was typed, without the spaces round it', async () => {
    render(<Page />)
    await askName()
    fireEvent.change(field(), { target: { value: '  Two foxes ' } })
    await press(button('Keep it'))
    await settle()
    expect(answers).toEqual(['Two foxes'])
  })

  it('has nothing to press while the name is blank', async () => {
    render(<Page />)
    await askName()
    fireEvent.change(field(), { target: { value: '   ' } })
    expect(button('Keep it')).toHaveProperty('disabled', true)
    await enter()
    /* and a form sent some other way is not an answer either */
    fireEvent.submit(field().closest('form')!)
    await settle()
    expect(answers).toEqual([])
    expect(box()).not.toBeNull()
  })

  it('takes an empty name where there may be none, and it is not the same as Cancel', async () => {
    render(<Page />)
    const said: unknown[] = []
    const rename: TextAsk = { ...NAME, title: 'Name this layer', mayBeEmpty: true }
    await act(async () => void api.text(rename).then((a) => said.push(a)))
    fireEvent.change(field(), { target: { value: '' } })
    await enter()
    await settle()
    await act(async () => void api.text(rename).then((a) => said.push(a)))
    await press(button('Cancel'))
    await settle()
    expect(said).toEqual(['', null])
  })

  it('does nothing with an Enter still held down from the button that asked', async () => {
    render(<Page />)
    await askName()
    await enter(true)
    await enter(true)
    await settle()
    expect(answers).toEqual([])
    /* and the same key pressed on purpose is the answer */
    await enter()
    await settle()
    expect(answers).toEqual(['Sunset'])
  })
})

describe('a question that can lose something', () => {
  it('starts on the answer that loses nothing, so Enter keeps it', async () => {
    render(<Page />)
    await askDelete()
    expect(screen.getByRole('alertdialog').textContent).toContain('It cannot be brought back.')
    expect(document.activeElement).toBe(button('Keep it'))
    await enter()
    await settle()
    expect(answers).toEqual([false])
    expect(button('✕')).toBeTruthy()
  })

  it('leaves the keyboard somewhere when a yes takes the button that asked away', async () => {
    render(<Page />)
    await askDelete()
    await press(button('Delete'))
    await settle()
    expect(answers).toEqual([true])
    expect(document.querySelector('#cross')).toBeNull()
    expect(document.activeElement).toBe(button('Keep'))
  })
})

describe('the keys of the page behind', () => {
  it('do not hear the ones pressed in the box, except Escape and Tab', async () => {
    const heard: string[] = []
    const listen = (e: KeyboardEvent) => heard.push(e.key)
    window.addEventListener('keydown', listen)
    try {
      render(<Page />)
      await askDelete()
      for (const k of ['ArrowRight', 'Delete', 'z', 'i']) await key(k)
      expect(heard).toEqual([])
      expect(box()).not.toBeNull()
      await key('Tab')
      await key('Escape')
      expect(heard).toEqual(['Tab', 'Escape'])
    } finally {
      window.removeEventListener('keydown', listen)
    }
  })
})

describe('where it is drawn', () => {
  it('stays up in development, where React mounts everything twice', async () => {
    render(
      <StrictMode>
        <Page />
      </StrictMode>,
    )
    await askName()
    await settle()
    expect(answers).toEqual([])
    expect(document.activeElement).toBe(field())
    await enter()
    await settle()
    expect(answers).toEqual(['Sunset'])
  })

  it('is inside whatever fills the screen, and leaving that is a no', async () => {
    const full = document.body.appendChild(document.createElement('div'))
    /* happy-dom has no fullscreen, so this one is stood in */
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full })
    try {
      render(<Page />)
      await askName()
      /* on the body it would be there, hold the keyboard, and not be painted */
      expect(full.contains(box())).toBe(true)
      await act(async () => void document.dispatchEvent(new Event('fullscreenchange')))
      await settle()
      expect(answers).toEqual([null])
      expect(box()).toBeNull()
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement')
      full.remove()
    }
  })
})
