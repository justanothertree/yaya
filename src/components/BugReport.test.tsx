// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import css from '../index.css?raw'
import { SettingsMenu } from './SettingsMenu'

/** no database here: a report goes nowhere, and `answer` is what comes back for it */
let answer: (r: { error: { message: string } | null }) => Promise<void>
const insert = vi.fn(() => {
  let reply: (r: { error: { message: string } | null }) => void
  const back = new Promise<{ error: { message: string } | null }>((r) => (reply = r))
  answer = (r) => act(async () => (reply(r), void (await back)))
  return back
})
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ from: () => ({ insert }) }),
}))
const { BugReport } = await import('./BugReport')

/**
 * The bug report as a box over the page: what closes it, what does not, and that it is over the
 * page at all. The class that puts it there had no rule in any stylesheet, so it was a block at the
 * top left of the document.
 */
const onClose = vi.fn()
beforeEach(() => {
  onClose.mockClear()
  insert.mockClear()
})
afterEach(cleanup)

const open = () => render(<BugReport open onClose={onClose} />)
const words = () => screen.getByRole<HTMLTextAreaElement>('textbox')
const behind = () => document.querySelector<HTMLElement>('.modal-back')!
/** a press the way a browser sends one: down where it began, up and the click where it ended */
const press = (from: HTMLElement, to = from, detail = 1) => {
  fireEvent.mouseDown(from, { detail })
  fireEvent.mouseUp(to, { detail })
  /* the click goes to the nearest thing holding both ends */
  fireEvent.click(from === to ? from : behind(), { detail })
}
const button = (name: string) => screen.getByRole('button', { name })
/** Enter on a button: a click with no press before it */
const enterOn = (el: HTMLElement) => {
  el.focus()
  fireEvent.click(el, { detail: 0 })
}

describe('the bug report closes', () => {
  it('on a press on the page behind it, on Cancel, and on Escape', () => {
    open()
    press(behind())
    expect(onClose).toHaveBeenCalledTimes(1)
    press(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(words(), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('and not on a press inside it, or one that began in the words and ended outside', () => {
    open()
    press(words())
    press(screen.getByRole('dialog', { name: 'Report a bug' }))
    press(words(), behind())
    expect(onClose).not.toHaveBeenCalled()
  })

  it('nor on the second half of the double click that opened it', () => {
    open()
    press(behind(), behind(), 2)
    expect(onClose).not.toHaveBeenCalled()
  })

  /* a right press sends no click, so it was held against the next one: Enter on Send it closed the
     box, and whether the report went was never said */
  it.each([
    ['right', 2],
    ['middle', 1],
  ])('nor on a %s press beside it, or on the key that sends the words after one', (_which, b) => {
    open()
    fireEvent.change(words(), { target: { value: 'the bird walks backwards' } })
    fireEvent.mouseDown(behind(), { button: b, detail: 1 })
    fireEvent.mouseUp(behind(), { button: b, detail: 1 })
    enterOn(button('Send it'))
    expect(insert).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('and still has what was typed when it is opened again', () => {
    const page = open()
    fireEvent.change(words(), { target: { value: 'the bird walks backwards' } })
    page.rerender(<BugReport open={false} onClose={onClose} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    page.rerender(<BugReport open onClose={onClose} />)
    expect(words().value).toBe('the bird walks backwards')
  })
})

describe('while it is being sent', () => {
  const sending = () => {
    const page = open()
    fireEvent.change(words(), { target: { value: 'the bird walks backwards' } })
    enterOn(button('Send it'))
    return page
  }

  it('it goes once, the focus stays, and a press beside the box does not close it', async () => {
    sending()
    enterOn(button('Sending…'))
    press(behind())
    expect(insert).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(button('Sending…').getAttribute('aria-disabled')).toBe('true')
    /* a disabled button would have dropped it on the page behind */
    expect(button('Sending…').matches(':disabled')).toBe(false)
    await answer({ error: null })
    /* and on to the next thing there is to press, which reads out that it went */
    expect(document.activeElement).toBe(button('Close'))
    const said = document.activeElement!.getAttribute('aria-describedby')!
    expect(document.getElementById(said)!.textContent).toMatch(/Got it/)
  })

  it('a failure is said, and is still said if the box had been closed by then', async () => {
    const page = sending()
    page.rerender(<BugReport open={false} onClose={onClose} />)
    await answer({ error: { message: 'no network' } })
    page.rerender(<BugReport open onClose={onClose} />)
    expect(screen.getByRole('alert').textContent).toBe('Not sent yet. no network')
    expect(words().value).toBe('the bird walks backwards')
    /* until it is sent again */
    enterOn(button('Send it'))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('the keyboard and the bug report', () => {
  /* Paint deletes on Delete, and the site changes room on the arrows: both listen on the window */
  it('keeps its own keys, but for the two that are the dialog’s', () => {
    const heard = vi.fn((e: KeyboardEvent) => e.key)
    window.addEventListener('keydown', heard)
    open()
    for (const key of ['ArrowRight', 'Delete', '?', 'Escape', 'Tab'])
      fireEvent.keyDown(button('Cancel'), { key })
    window.removeEventListener('keydown', heard)
    expect(heard.mock.results.map((r) => r.value)).toEqual(['Escape', 'Tab'])
  })

  /* a browser gives the focus to the nearest thing round a press that can have it. With nothing here
     to take it, a press on the heading left it on the page behind, and Ctrl+Z took back a stroke */
  it('takes the focus itself when its words are pressed, and Tab goes on from there', () => {
    open()
    const box = screen.getByRole('dialog')
    expect(screen.getByRole('heading').closest('[tabindex]')).toBe(box)
    const first = words()
    const last = screen
      .getAllByRole('button')
      .filter((b) => !b.hasAttribute('disabled'))
      .pop()!
    const from = (shiftKey: boolean) => {
      box.focus()
      expect(document.activeElement).toBe(box)
      fireEvent.keyDown(box, { key: 'Tab', shiftKey })
      return document.activeElement
    }
    expect(from(false)).toBe(first)
    expect(from(true)).toBe(last)
  })

  it('a held Enter makes new lines, and presses no button', () => {
    open()
    /* false = somebody prevented it */
    expect(fireEvent.keyDown(words(), { key: 'Enter', repeat: true })).toBe(true)
    expect(fireEvent.keyDown(button('Cancel'), { key: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(button('Cancel'), { key: 'Enter' })).toBe(true)
  })

  /* the row that opens it goes as the menu closes, so there was nothing to give the focus back to
     and the next Tab began at the top of the page */
  it('gives the focus back to the ⚙ it was opened from', () => {
    const no = () => {}
    function Site() {
      const [menu, setMenu] = useState(false)
      const [bug, setBug] = useState(false)
      return (
        <>
          <SettingsMenu
            theme="light"
            onTheme={no}
            uiScale={1}
            onScale={no}
            canvasOpen={false}
            onToggleCanvas={no}
            canvasCapable={false}
            desktop
            motionOff={false}
            motionBySystem={false}
            onToggleMotion={no}
            customPalette={false}
            authed={false}
            isAdmin={false}
            name={null}
            email={null}
            elsewhere={[]}
            onGo={no}
            onAppearance={no}
            onReportBug={() => setBug(true)}
            open={menu}
            onOpenChange={setMenu}
            onSignIn={no}
            onSignOut={no}
          />
          <BugReport open={bug} onClose={() => setBug(false)} />
        </>
      )
    }
    render(<Site />)
    const cog = button('Settings')
    enterOn(cog)
    enterOn(screen.getByRole('menuitem', { name: /Report a bug/ }))
    expect(document.activeElement).toBe(words())
    fireEvent.keyDown(words(), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(cog)
  })
})

describe('where the bug report is drawn', () => {
  const rules = (sel: string) =>
    css
      .split(`\n${sel} {`)
      .slice(1)
      .map((r) => r.split('\n}')[0])

  it('over the whole window, and not in the page', () => {
    open()
    expect(rules(`.${behind().className}`)).toHaveLength(1)
    const [back] = rules(`.${behind().className}`)
    expect(back).toMatch(/position: fixed/)
    expect(back).toMatch(/inset: 0/)
    /* a short window, or a phone's keyboard, leaves less than the box needs */
    expect(back).toMatch(/overflow-y: auto/)
  })

  it('on a ground of its own, said in one place', () => {
    /* the block was in the file twice, so a change to the first was undone by the second */
    expect(rules('.bug-card')).toHaveLength(1)
    expect(rules('.bug-card')[0]).toMatch(/background: var\(--panel\)/)
    expect(rules('.bug-text')).toHaveLength(1)
  })
})
