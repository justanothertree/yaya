// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie, MovieRating } from '../types'

/**
 * The rating dialog, score first (Evan, 1 Jan 2027).
 *
 * Ten taps, a slider and a box are three ways to say one number, so each is pressed here and the
 * other two are asked. ⚠️ AND AN UNSET SCORE IS NOT 0: the slider sat at its left end, and a screen
 * reader was told "0", for a title nobody had scored.
 */
const ME = 'bo'
const title = (rating?: MovieRating): Movie => ({
  id: 'dune',
  title: 'Dune',
  kind: 'movie',
  ratings: rating ? { [ME]: rating } : {},
})
let state: CircuitState
const board = (movies: Movie[] = []): CircuitState => ({
  people: [],
  logs: [],
  watchlist: [],
  movies,
  ratings: [],
})
const write = vi.hoisted(() => ({ save: vi.fn(async () => true), del: vi.fn(async () => {}) }))
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state, saveRating: write.save, deleteRating: write.del },
}))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => null }))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../../pictures/AddPicture', () => ({ AddPicture: () => null }))
vi.mock('../picture', () => ({ setRatingPicture: async () => null }))
const { MovieRate } = await import('./MovieRate')

beforeEach(() => {
  state = board()
  write.save.mockClear()
  write.del.mockClear()
})
afterEach(cleanup)
const open = (rating?: MovieRating) =>
  render(
    <MovieRate
      movie={title(rating)}
      personId={ME}
      personName="Bo"
      color="#c33"
      onClose={() => {}}
    />,
  )

const row = () => screen.getByRole('radiogroup', { name: 'Score out of 10' })
const taps = () => within(row()).getAllByRole('radio') as HTMLButtonElement[]
const tap = (n: number) => fireEvent.click(screen.getByRole('radio', { name: `${n} out of 10` }))
const slider = () => screen.getByRole('slider', { name: 'Score out of 100' }) as HTMLInputElement
const box = () => screen.getByRole('spinbutton', { name: 'Score out of 100' }) as HTMLInputElement
const lit = () =>
  within(row())
    .queryAllByRole('radio', { checked: true })
    .map((b) => b.getAttribute('aria-label'))
/** the three controls, and the words beside them, as they stand */
const now = () => ({
  row: lit(),
  slider: slider().value,
  heard: slider().getAttribute('aria-valuetext'),
  box: box().value,
  words: document.getElementById(row().getAttribute('aria-describedby')!)!.textContent,
})
const AT = (n: number, tapped: number, word: string) => ({
  row: [`${tapped} out of 10`],
  slider: String(n),
  heard: `${n}, ${word}`,
  box: String(n),
  words: word,
})

describe('ten taps, a slider and a box', () => {
  it('has ten, each saying what it is out of', () => {
    open()
    expect(taps().map((b) => b.getAttribute('aria-label'))).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `${n} out of 10`),
    )
    expect(
      taps()
        .map((b) => b.textContent)
        .join(' '),
    ).toBe('1 2 3 4 5 6 7 8 9 10')
    /* the element is the keyboard: a span with the role takes neither focus nor Enter */
    for (const b of taps()) expect(b.tagName).toBe('BUTTON')
  })

  it('sets all three from a tap', () => {
    open()
    tap(8)
    expect(now()).toEqual(AT(80, 8, 'really good'))
    tap(1)
    expect(now()).toEqual(AT(10, 1, 'really bad'))
  })

  it('sets all three from the slider', () => {
    open()
    fireEvent.change(slider(), { target: { value: '82' } })
    expect(now()).toEqual(AT(82, 8, 'really good'))
  })

  it('sets all three from the box', () => {
    open()
    fireEvent.change(box(), { target: { value: '95' } })
    expect(now()).toEqual(AT(95, 10, 'excellent'))
  })

  it('takes a tap on the lit one as that number exactly', () => {
    open({ score: 82 })
    expect(lit()).toEqual(['8 out of 10'])
    tap(8)
    expect(now()).toEqual(AT(80, 8, 'really good'))
  })

  it('keeps a typed score to a whole number from 0 to 100, which is all that can be saved', () => {
    open()
    fireEvent.change(box(), { target: { value: '150' } })
    expect(now()).toEqual(AT(100, 10, 'perfect'))
    fireEvent.change(box(), { target: { value: '-5' } })
    expect(now()).toEqual(AT(0, 1, 'really bad'))
    fireEvent.change(box(), { target: { value: '82.5' } })
    expect(now()).toEqual(AT(83, 8, 'really good'))
  })

  it('says the word with the box, and draws the line as long as the score', () => {
    open({ score: 82 })
    expect(document.getElementById(box().getAttribute('aria-describedby')!)!.textContent).toBe(
      'really good',
    )
    const line = () =>
      (document.querySelector('.rate-score') as HTMLElement).style.getPropertyValue('--rate-n')
    expect(Number(line())).toBe(0.82)
    tap(3)
    expect(Number(line())).toBe(0.3)
  })

  it('saves the number on screen', () => {
    open()
    tap(7)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(write.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'dune::bo', score: 70 }))
  })
})

describe('the row with a keyboard', () => {
  const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k })
  const on = () => document.activeElement?.getAttribute('aria-label')

  it('is one stop for Tab, on the lit one', () => {
    open({ score: 82 })
    expect(taps().filter((b) => b.tabIndex === 0)).toEqual([taps()[7]])
  })

  it('moves and sets with the arrows, and stops at each end', () => {
    open({ score: 82 })
    taps()[7].focus()
    key('ArrowRight')
    expect([on(), box().value]).toEqual(['9 out of 10', '90'])
    key('ArrowDown')
    key('ArrowRight')
    /* a 10 that went round to a 1 would be the worst slip in the dialog */
    expect([on(), box().value]).toEqual(['10 out of 10', '100'])
    key('Home')
    expect([on(), box().value]).toEqual(['1 out of 10', '10'])
    key('ArrowLeft')
    expect([on(), box().value]).toEqual(['1 out of 10', '10'])
    key('End')
    key('ArrowUp')
    expect([on(), box().value]).toEqual(['9 out of 10', '90'])
  })

  it('starts from the middle when there is no score', () => {
    open()
    expect(taps().filter((b) => b.tabIndex === 0)).toEqual([taps()[4]])
    taps()[4].focus()
    expect(lit()).toEqual([])
    key('ArrowRight')
    expect([on(), box().value]).toEqual(['6 out of 10', '60'])
  })

  /* Alt and an arrow is the browser's Back */
  it('leaves the arrows alone with a key held down that is not its own', () => {
    open({ score: 82 })
    taps()[7].focus()
    for (const held of ['altKey', 'ctrlKey', 'metaKey'])
      expect(
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft', [held]: true }),
        held,
      ).toBe(true)
    expect([on(), box().value]).toEqual(['8 out of 10', '82'])
  })

  it('leaves every other key alone', () => {
    open()
    taps()[4].focus()
    expect(key('Tab')).toBe(true)
    expect(key('a')).toBe(true)
    expect(box().value).toBe('')
    expect(key('ArrowRight')).toBe(false)
  })
})

describe('no score', () => {
  const NONE = { row: [], slider: '50', heard: 'No score yet', box: '', words: 'No score yet' }

  it('does not look or sound like 0', () => {
    open()
    expect(now()).toEqual(NONE)
    expect(slider().classList.contains('is-unset')).toBe(true)
    /* no colour of a score either: 0 is the red end */
    expect(document.querySelector('.rate-score')!.getAttribute('style') ?? '').not.toContain('hsl')
    expect(document.querySelector('.rate-score')!.getAttribute('style') ?? '').not.toContain('#')
  })

  it('and a real 0 does', () => {
    open({ score: 0 })
    expect(now()).toEqual(AT(0, 1, 'really bad'))
    expect(slider().classList.contains('is-unset')).toBe(false)
    expect(screen.queryByText('No score yet')).toBeNull()
  })

  /* the handle waits in the middle, so a press that does not move it changes no value and the
     browser says nothing: somebody who wanted 50 would press it and nothing would happen */
  it('takes a press on the waiting handle as the 50 it sits on', () => {
    open()
    fireEvent.pointerDown(slider())
    expect(now()).toEqual(NONE)
    fireEvent.pointerUp(slider())
    expect(now()).toEqual(AT(50, 5, 'okay'))
  })

  it('takes nothing else let go over the slider for one', () => {
    open()
    const nothing = (what: string) => expect(now(), what).toEqual(NONE)
    /* words being selected, or a tap slid off to cancel it */
    fireEvent.pointerUp(slider())
    nothing('begun somewhere else')
    fireEvent.pointerDown(slider(), { button: 2 })
    fireEvent.pointerUp(slider(), { button: 2 })
    nothing('a right-click')
    /* a finger that went on to scroll the sheet */
    fireEvent.pointerDown(slider())
    fireEvent.pointerCancel(slider())
    fireEvent.pointerUp(slider())
    nothing('a scroll')
    /* let go off the slider, and a later press brought over it */
    fireEvent.pointerDown(slider())
    fireEvent.pointerLeave(slider())
    fireEvent.pointerUp(slider())
    nothing('a press that left')
  })

  /* a browser that moves the handle to a press on the line has said so by then. One that does not
     (WebKit on a phone) would have had the far right end of it mean 50 */
  it('takes a press on the line, away from the handle, for none', () => {
    open()
    slider().getBoundingClientRect = () => ({ left: 100, width: 300 }) as DOMRect
    fireEvent.pointerDown(slider(), { clientX: 390 })
    fireEvent.pointerUp(slider(), { clientX: 390 })
    expect(now()).toEqual(NONE)
    fireEvent.pointerDown(slider(), { clientX: 244 })
    fireEvent.pointerUp(slider(), { clientX: 244 })
    expect(now()).toEqual(AT(50, 5, 'okay'))
  })

  /* ⚠️ A THUMB THAT LANDS ON THE SLIDER TO SCROLL THE SHEET. A browser moves the handle to it at once, and
     only then knows it for a scroll: a 64 was an 88, a row nearly out of sight, and Save wrote it
     (review, 2 Jan 2027) */
  it('takes back what a press gave that turned out to be a scroll', () => {
    for (const was of [64, 0, null]) {
      open(was == null ? undefined : { score: was })
      const before = now()
      fireEvent.pointerDown(slider(), { clientX: 390 })
      fireEvent.change(slider(), { target: { value: '88' } })
      fireEvent.change(slider(), { target: { value: '89' } })
      fireEvent.pointerCancel(slider())
      fireEvent.pointerLeave(slider())
      expect(now(), String(was)).toEqual(before)
      /* one that gave nothing takes nothing back, and neither does a later one */
      fireEvent.change(slider(), { target: { value: '30' } })
      fireEvent.pointerCancel(slider())
      fireEvent.pointerDown(slider())
      fireEvent.pointerCancel(slider())
      expect(now()).toEqual(AT(30, 3, 'bad'))
      cleanup()
    }
  })

  it('and leaves a score that a press has just set', () => {
    open()
    fireEvent.pointerDown(slider())
    fireEvent.change(slider(), { target: { value: '82' } })
    fireEvent.pointerUp(slider())
    expect(now()).toEqual(AT(82, 8, 'really good'))
    fireEvent.pointerDown(slider())
    fireEvent.pointerUp(slider())
    expect(now()).toEqual(AT(82, 8, 'really good'))
  })

  it('is one button away, which then goes, and leaves the focus on the row', () => {
    open({ score: 82 })
    const clear = screen.getByRole('button', { name: 'Clear score' })
    clear.focus()
    fireEvent.click(clear)
    expect(now()).toEqual(NONE)
    expect(screen.queryByRole('button', { name: 'Clear score' })).toBeNull()
    expect(document.activeElement).toBe(taps()[4])
  })

  it('offers no way to clear what is not there', () => {
    open()
    expect(screen.queryByRole('button', { name: 'Clear score' })).toBeNull()
  })
})

/* ⚠️ it is right under a row of ten, and somebody typed 8 for a great film and was told "really bad" */
it('the box says what it is out of, to whoever can see it: its name says it to the rest', () => {
  open()
  const of = box().nextElementSibling!
  expect([of.textContent, of.getAttribute('aria-hidden')]).toEqual(['/ 100', 'true'])
})

/* ⚠️ the box, "/ 100", "really good" and a longer button are two lines on a phone, where "good" is one: the
   rest of the sheet went down and up again under a finger on the slider */
it('clearing it is one short word beside them, and its name says what', () => {
  open()
  tap(8)
  expect(screen.getByRole('button', { name: 'Clear score' }).textContent).toBe('Clear')
})

describe('where it ranks', () => {
  const other = (id: string, score: number): Movie => ({
    id,
    title: id,
    ratings: { [ME]: { score }, ann: { score: 99 } },
  })
  const places = () =>
    [...document.querySelectorAll('[role=dialog] span:not(.rate-of)')]
      .map((s) => s.textContent)
      .join('|')
      .match(/\d+\|[a-z]+(?: \(this\))?\|\d+/gi)

  it('puts this one once among your own others, under any it ties with', () => {
    state = board([
      other('heat', 90),
      { ...title({ score: 10 }) },
      other('ronin', 70),
      other('up', 40),
    ])
    open({ score: 10 })
    tap(7)
    expect(places()).toEqual(['1|heat|90', '2|ronin|70', '3|Dune (this)|70', '4|up|40'])
    fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
    expect(places()).toBeNull()
  })
})

describe('signed out', () => {
  /* the demo lets anybody rate, and a photo goes to an account's own gallery */
  it('offers everything but a photo', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: /^Add more/ }))
    expect(screen.getByRole('group', { name: 'Hot take' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Photo' })).toBeNull()
  })
})

describe('what Save will do, said beside Save', () => {
  const says = () => screen.getByRole('status').textContent
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  it('nothing, with nothing given: and nothing is sent', () => {
    open()
    expect(says()).toBe('Nothing to save yet.')
    save()
    expect([write.save.mock.calls.length, write.del.mock.calls.length]).toEqual([0, 0])
  })

  it('nothing to say, with a score', () => {
    open({ score: 82 })
    expect(says()).toBe('')
  })

  it('take the rating away, when its score was all it had', () => {
    open({ score: 82 })
    fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
    expect(says()).toBe('Nothing is left, so Save takes this rating away.')
    save()
    expect(write.del).toHaveBeenCalledWith('dune::bo')
    expect(write.save).not.toHaveBeenCalled()
  })

  it('save without a score, when there is something else in it', () => {
    open({ score: 82, review: { note: 'twice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
    expect(says()).toBe('It will save with no score.')
    save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({ score: null, review: expect.objectContaining({ note: 'twice' }) }),
    )
  })
})
