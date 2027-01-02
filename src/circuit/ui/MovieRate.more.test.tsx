// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Profiler } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie, MovieRating } from '../types'
import { subscribeToast } from '../toast'

/**
 * What the rating dialog folds away behind "Add more", and that folding loses none of it.
 *
 * ⚠️ ABOUT ONE SAVED RATING IN NINE CARRIES EXTRAS, AND SOME OF THOSE STACK A VIBE (read 1 Jan 2027).
 * Opening one and pressing Save has to write back exactly what was there, whether or not anybody opened
 * the fold.
 *
 * The real photo control, over a stand-in for the upload: a photo on its way up is the one thing in
 * here that is not finished when the fold shuts.
 */
const ME = 'acct-bo'
/* `seenIn` is no field of ours: a rating written by something older or newer than this dialog */
const FULL: MovieRating = {
  score: 82,
  icons: ['fire', 'pop', 'fire', 'fire'],
  review: {
    sentiment: 3,
    rewatch: 2,
    rec: 'm',
    tips: ['plot', 'babes'],
    tags: ['banger', 'left the lights on'],
    note: 'twice in a week',
    ...{ seenIn: 'IMAX' },
  },
  picture: 'pic-1',
}
const title = (rating?: MovieRating, kind = 'movie'): Movie => ({
  id: 'dune',
  title: 'Dune',
  kind,
  ratings: rating ? { [ME]: rating } : {},
})
const board = (movies: Movie[] = []): CircuitState => ({
  people: [],
  logs: [],
  watchlist: [],
  movies,
  ratings: [],
})
let state = board()
const write = vi.hoisted(() => ({
  /** whether it landed, as the store answers */
  save: vi.fn(async () => true),
  del: vi.fn(async () => {}),
  hung: vi.fn(),
  refresh: vi.fn(async () => {}),
  picture: vi.fn(async (): Promise<{ why: string } | null> => null),
}))
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: {
    getState: () => state,
    saveRating: write.save,
    deleteRating: write.del,
    pictureHung: write.hung,
    refresh: write.refresh,
  },
}))
vi.mock('../../finance/auth', () => ({ peekPersistedUserId: () => ME }))
vi.mock('../../pictures/seen', () => ({ useSeenPicture: () => null }))
vi.mock('../../pictures/useBigPicture', () => ({
  useBigPicture: () => ({ open: () => {}, viewer: null }),
}))
vi.mock('../picture', () => ({ setRatingPicture: write.picture }))
type Answer = { id: string } | { why: string }
const upload = vi.hoisted(() => ({
  answer: (() => {}) as (a: { id: string } | { why: string }) => void,
}))
vi.mock('../../pictures/cloud', () => ({
  prepare: async () => {
    const blob = new Blob(['x'], { type: 'image/webp' })
    return { full: { blob, w: 1, h: 1, quality: 0.8 }, thumb: { blob, w: 1, h: 1, quality: 0.8 } }
  },
  keepPicture: () => new Promise<Answer>((done) => (upload.answer = done)),
}))
const { MovieRate } = await import('./MovieRate')

const closed = vi.fn()
const toasts: string[] = []
let hush: () => void
beforeEach(() => {
  state = board()
  toasts.length = 0
  for (const f of [write.save, write.del, write.picture, write.hung, write.refresh, closed])
    f.mockClear()
  write.picture.mockImplementation(async () => null)
  hush = subscribeToast((m) => toasts.push(m))
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL() {} }),
  )
})
afterEach(() => {
  hush()
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const sheet = (movie: Movie) => (
  <MovieRate movie={movie} personId={ME} personName="Bo" color="#c33" onClose={closed} />
)
const open = (rating?: MovieRating, kind?: string) => render(sheet(title(rating, kind)))
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })
const more = () => screen.getByRole('button', { name: /^Add more/ })
const unfold = () => fireEvent.click(more())
const save = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await settle()
}
const says = () => document.querySelector('.rate-says')!.textContent
const group = (name: string | RegExp) => within(screen.getByRole('group', { name }))
const chip = (where: string | RegExp, name: RegExp, pressed: boolean) =>
  group(where).getByRole('button', { name, pressed })

describe('the fold', () => {
  it('is shut at first, and says so', () => {
    open()
    expect(more().getAttribute('aria-expanded')).toBe('false')
    expect(more().textContent).toContain('Add more')
    for (const name of ['Vibes', 'Gut reaction', 'Tags', 'Hot take', 'Photo'])
      expect(screen.queryByRole('group', { name }), name).toBeNull()
    unfold()
    expect(more().getAttribute('aria-expanded')).toBe('true')
    for (const name of ['Vibes', 'Gut reaction', 'Tags', 'Hot take', 'Photo'])
      expect(screen.getByRole('group', { name }), name).toBeTruthy()
  })

  it('points at what it opens', () => {
    open()
    const box = document.getElementById(more().getAttribute('aria-controls')!)!
    expect(box.hidden).toBe(true)
    unfold()
    expect(box.hidden).toBe(false)
  })

  it('says how much is already in there, and keeps count', () => {
    open(FULL)
    /* two vibes, gut, again, recommend, two tips, two tags, the note and the photo */
    expect(more().textContent).toContain('Add more · 11 added')
    unfold()
    fireEvent.click(chip('Tags', /^banger$/, true))
    expect(more().textContent).toContain('Add more · 10 added')
  })

  it('says nothing about a count when there is nothing', () => {
    open({ score: 82 })
    expect(more().textContent).not.toMatch(/added/)
  })
})

describe('opened and saved with nothing touched', () => {
  const same = () =>
    expect(write.save.mock.calls).toEqual([
      [
        {
          id: `dune::${ME}`,
          movieId: 'dune',
          userId: ME,
          score: FULL.score,
          icons: FULL.icons,
          review: FULL.review,
        },
      ],
    ])

  it('writes back every part of it, with the fold never opened', async () => {
    open(FULL)
    await save()
    same()
    expect(write.picture).not.toHaveBeenCalled()
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('and with the fold opened, and shut again', async () => {
    open(FULL)
    unfold()
    unfold()
    await save()
    same()
  })

  it('and for something that is not a film, whose tips are not asked about', async () => {
    open(FULL, 'game')
    await save()
    same()
  })

  /* the smallest version of the same thing: nothing else of a review is there to carry it */
  it('and a part this dialog does not ask about, when that is all there is', async () => {
    const review = { seenIn: 'IMAX' } as MovieRating['review']
    open({ score: 50, review })
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({ review: expect.objectContaining({ seenIn: 'IMAX' }) }),
    )
    cleanup()
    write.save.mockClear()
    open({ score: 50, review: { ...review, tags: ['banger'] } })
    unfold()
    fireEvent.click(chip('Tags', /^banger$/, true))
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({ review: expect.objectContaining({ seenIn: 'IMAX', tags: [] }) }),
    )
  })

  it('sends no review when there is nothing in one', async () => {
    open({ score: 50 })
    await save()
    expect(write.save).toHaveBeenCalledWith(expect.objectContaining({ review: undefined }))
  })

  it('keeps a note without the spaces round it', async () => {
    open({ score: 50 })
    unfold()
    fireEvent.change(screen.getByRole('textbox', { name: 'Hot take' }), {
      target: { value: '  cold, and good \n' },
    })
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({ review: expect.objectContaining({ note: 'cold, and good' }) }),
    )
  })

  it('keeps a change made before the fold was shut', async () => {
    open(FULL)
    unfold()
    fireEvent.change(screen.getByRole('textbox', { name: 'Hot take' }), {
      target: { value: 'three times now' },
    })
    fireEvent.click(chip('Gut reaction', /Loved it/, false))
    unfold()
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({
        icons: FULL.icons,
        review: { ...FULL.review, note: 'three times now', sentiment: 4 },
      }),
    )
  })
})

describe('vibes', () => {
  const vibe = (name: RegExp, pressed: boolean) => chip('Vibes', name, pressed)
  const sent = () => (write.save.mock.calls as unknown as [{ icons?: string[] }][])[0][0].icons

  it('go on with a tap and off with another', async () => {
    open({ score: 50 })
    unfold()
    fireEvent.click(vibe(/Popcorn/, false))
    fireEvent.click(vibe(/Fire/, false))
    fireEvent.click(vibe(/Popcorn/, true))
    expect(vibe(/Popcorn/, false)).toBeTruthy()
    await save()
    expect(sent()).toEqual(['fire'])
  })

  it('say their name, since a picture alone is explained only by its tooltip', () => {
    open()
    unfold()
    expect(
      group('Vibes')
        .getAllByRole('button')
        .map((b) => b.textContent!.replace(/^\S+ /, '')),
    ).toEqual(['Popcorn', 'Boom', 'Candy', 'Soda', 'Snooze', 'Star', 'Fire'])
  })

  it('stack with a button of their own, which is there once one is on', async () => {
    open({ score: 50 })
    unfold()
    expect(screen.queryByRole('button', { name: 'Another Fire' })).toBeNull()
    fireEvent.click(vibe(/Fire/, false))
    fireEvent.click(screen.getByRole('button', { name: 'Another Fire' }))
    fireEvent.click(screen.getByRole('button', { name: 'Another Fire' }))
    expect(vibe(/Fire/, true).textContent).toContain('×3')
    await save()
    expect(sent()).toEqual(['fire', 'fire', 'fire'])
  })

  it('show a saved stack, and a right-click takes one off it', async () => {
    open(FULL)
    unfold()
    expect(vibe(/Fire/, true).textContent).toContain('×3')
    expect(fireEvent.contextMenu(vibe(/Fire/, true))).toBe(false)
    expect(vibe(/Fire/, true).textContent).toContain('×2')
    await save()
    expect(sent()!.filter((i) => i === 'fire')).toHaveLength(2)
    expect(sent()).toContain('pop')
  })

  it('a tap takes the whole stack off', async () => {
    open(FULL)
    unfold()
    fireEvent.click(vibe(/Fire/, true))
    await save()
    expect(sent()).toEqual(['pop'])
  })
})

describe('the words and the tags for what it is', () => {
  it('asks a film about watching and a beer about having', () => {
    open(undefined, 'movie')
    unfold()
    expect(screen.getByRole('group', { name: 'Watch it again?' })).toBeTruthy()
    expect(screen.getByRole('group', { name: /Tip of the cap/ })).toBeTruthy()
    cleanup()
    open(undefined, 'beer')
    unfold()
    expect(screen.getByRole('group', { name: 'Have it again?' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Recommend it?' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: /Tip of the cap/ })).toBeNull()
    expect(screen.queryByText(/watch/i)).toBeNull()
    expect(group('Tags').getByRole('button', { name: 'hoppy', pressed: false })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'horror' })).toBeNull()
  })

  it('saves the same number whatever the answer is called', async () => {
    open({ score: 50 }, 'music')
    unfold()
    fireEvent.click(chip('Listen to it again?', /On repeat/, false))
    fireEvent.click(chip('Recommend listening to it?', /Yes/, false))
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({ review: expect.objectContaining({ rewatch: 3, rec: 'y' }) }),
    )
  })

  it('does not offer Babes, and lets a rating that has it take it off and change its mind', () => {
    open({ score: 50 })
    unfold()
    expect(screen.queryByRole('button', { name: /Babes/ })).toBeNull()
    cleanup()
    open(FULL)
    unfold()
    const it = chip(/Tip of the cap/, /Babes/, true)
    fireEvent.click(it)
    /* still there to put back: a chip that vanished under the finger takes the focus with it */
    expect(chip(/Tip of the cap/, /Babes/, false)).toBe(it)
  })

  it('shows the tips already on something that is not a film', () => {
    open(FULL, 'game')
    unfold()
    expect(
      group(/Tip of the cap/)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['📖 Plot', '💋 Babes'])
  })

  it('shows a saved tag nobody suggested as chosen, and takes a typed one', async () => {
    open(FULL, 'restaurant')
    unfold()
    const own = chip('Tags', /^left the lights on$/, true)
    fireEvent.click(own)
    expect(chip('Tags', /^left the lights on$/, false)).toBe(own)
    const typed = screen.getByRole('textbox', { name: 'Your own tag' })
    fireEvent.change(typed, { target: { value: '  Great Chips ' } })
    fireEvent.keyDown(typed, { key: 'Enter' })
    expect(chip('Tags', /^great chips$/, true)).toBeTruthy()
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({
        review: expect.objectContaining({ tags: ['banger', 'great chips'] }),
      }),
    )
  })
})

describe('a tag of your own', () => {
  const type = (value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: 'Your own tag' }), { target: { value } })
  const tags = () =>
    (write.save.mock.calls as unknown as [{ review?: { tags?: string[] } }][])[0][0].review?.tags

  /* the button for it is inside the fold, and Save is not: typed and saved, it was dropped */
  it('typed and not added is saved with the rest', async () => {
    open({ score: 50, review: { tags: ['banger'] } })
    unfold()
    type('  Great Chips ')
    await save()
    expect(tags()).toEqual(['banger', 'great chips'])
  })

  it('is enough to save on its own, and says what will happen', async () => {
    open()
    unfold()
    type('great chips')
    expect(says()).toBe('It will save with no score.')
    await save()
    expect(tags()).toEqual(['great chips'])
  })

  it('that is on already stays on, added or saved', async () => {
    open({ score: 50, review: { tags: ['banger'] } })
    unfold()
    type('Banger')
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(chip('Tags', /^banger$/, true)).toBeTruthy()
    type('banger')
    await save()
    expect(tags()).toEqual(['banger'])
  })
})

describe('a board that did not load', () => {
  const bad = (movies: Movie[]) => ({ ...board(movies), loadFailed: ['circuit_ratings' as const] })

  /* the fault of 27 Nov 2026: a blank form, and Save wrote it over the review */
  it('holds Save, and writes nothing, until the board has loaded', async () => {
    state = bad([title()])
    const ui = open()
    const button = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(button().disabled).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: '3 out of 10' }))
    await save()
    expect([write.save.mock.calls, write.del.mock.calls, closed.mock.calls]).toEqual([[], [], []])
    expect(screen.getByRole('alert').closest('.rate-foot')).toBeTruthy()
    state = board([title(FULL)])
    ui.rerender(sheet(title()))
    expect(button().disabled).toBe(false)
  })
})

/* the one this device kept, which is what every visit starts on */
describe('a board that is on its way', () => {
  const kept = (movies: Movie[]): CircuitState => ({ ...board(movies), kept: true })
  const button = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement
  const land = (ui: ReturnType<typeof render>, rating?: MovieRating) => {
    state = board([title(rating)])
    ui.rerender(sheet(title(rating)))
  }

  it('holds Save and says what for, and then keeps what was typed', async () => {
    state = kept([title(FULL)])
    const ui = open(FULL)
    fireEvent.click(screen.getByRole('radio', { name: '3 out of 10' }))
    expect([button().disabled, says()]).toEqual([true, 'Getting the latest ratings…'])
    await save()
    expect([write.save.mock.calls, closed.mock.calls]).toEqual([[], []])
    state = board([title(FULL)])
    ui.rerender(sheet(title(FULL)))
    expect([button().disabled, says()]).toEqual([false, ''])
    await save()
    expect(write.save).toHaveBeenCalledWith(expect.objectContaining({ score: 30 }))
    /* nothing about the photo, which has not changed */
    expect(write.picture).not.toHaveBeenCalled()
  })

  it('and is filled in from it when it says something else, and nothing was touched', async () => {
    for (const was of [undefined, { score: 50 }]) {
      state = kept([title(was)])
      const ui = open(was)
      land(ui, FULL)
      expect([button().disabled, says()]).toEqual([false, 'Filled in again from what is saved.'])
      await save()
      expect(write.save).toHaveBeenCalledWith(
        expect.objectContaining({ score: 82, icons: FULL.icons, review: FULL.review }),
      )
      expect(write.picture).not.toHaveBeenCalled()
      cleanup()
      write.save.mockClear()
    }
  })

  it('and keeps the parts you had filled in, over the rest of it', async () => {
    for (const was of [undefined, { score: 50 }]) {
      state = kept([title(was)])
      const ui = open(was)
      fireEvent.click(screen.getByRole('radio', { name: '3 out of 10' }))
      land(ui, FULL)
      expect(says()).toBe('Your saved rating had changed. What you filled in here is kept.')
      expect(more().textContent).toContain('Add more · 11 added')
      await save()
      expect(write.save).toHaveBeenCalledWith(
        expect.objectContaining({ score: 30, icons: FULL.icons, review: FULL.review }),
      )
      expect(write.picture).not.toHaveBeenCalled()
      cleanup()
      write.save.mockClear()
    }
  })

  /* ⚠️ THE WHOLE DIALOG WAS BUILT AGAIN. The focus went to ✕ in the middle of a word, and the next
     space pressed it: no dialog, no note, and nothing said (review, 2 Jan 2027) */
  it('with the words being typed, the focus and the dialog left as they are', async () => {
    const before = document.body.appendChild(document.createElement('button'))
    before.focus()
    state = kept([title({ score: 50 })])
    const ui = open({ score: 50 })
    unfold()
    const take = screen.getByRole('textbox', { name: 'Hot take' }) as HTMLTextAreaElement
    take.focus()
    fireEvent.change(take, { target: { value: 'great film b' } })
    land(ui, FULL)
    expect(take.isConnected).toBe(true)
    expect(document.activeElement).toBe(take)
    expect(take.value).toBe('great film b')
    /* and the tags it was saved with are there to be taken off */
    expect(chip('Tags', /^left the lights on$/, true)).toBeTruthy()
    fireEvent.keyDown(take, { key: 'Escape' })
    expect(closed).toHaveBeenCalledTimes(1)
    ui.unmount()
    expect(document.activeElement).toBe(before)
    before.remove()
  })

  it('and a photo taken off there is not put back by a Save here', async () => {
    state = kept([title(FULL)])
    const ui = open(FULL)
    land(ui, { ...FULL, picture: null })
    await save()
    expect(write.picture).not.toHaveBeenCalled()
    expect(write.save).toHaveBeenCalledTimes(1)
  })

  const box = () => screen.getByRole('spinbutton') as HTMLInputElement

  /* ⚠️ EMPTIED TO TYPE ANOTHER, AND 80 WAS PUT IN UNDER THE CARET: 72 typed after it was 8072, which is
     100, and Save wrote it (review, 2 Jan 2027) */
  it('a score put in where you are about to type one is typed over, and not added to', () => {
    const picked = vi.spyOn(HTMLInputElement.prototype, 'select')
    for (const [was, typed] of [
      [{ score: 64 }, ''],
      [{ score: 64 }, null],
      [undefined, null],
    ] as const) {
      picked.mockClear()
      state = kept([title(was)])
      const ui = open(was)
      box().focus()
      if (typed != null) fireEvent.change(box(), { target: { value: typed } })
      picked.mockClear()
      land(ui, { score: 80 })
      expect(box().value).toBe('80')
      expect(picked.mock.contexts).toEqual([box()])
      cleanup()
    }
    picked.mockRestore()
  })

  it('and half a number that is there already is left under the caret', () => {
    const picked = vi.spyOn(HTMLInputElement.prototype, 'select')
    /* nor one that is put right as it is typed: 150 is 100, and this dialog said so, not the server */
    open()
    box().focus()
    for (const typed of ['150', '-5', '7.6', '800']) {
      fireEvent.change(box(), { target: { value: typed } })
      expect(picked, typed).not.toHaveBeenCalled()
    }
    cleanup()
    state = kept([title({ score: 64 })])
    const ui = open({ score: 64 })
    box().focus()
    fireEvent.change(box(), { target: { value: '7' } })
    land(ui, { score: 80 })
    fireEvent.change(box(), { target: { value: '72' } })
    expect(box().value).toBe('72')
    /* nor one put in while the focus is somewhere else */
    cleanup()
    state = kept([title({ score: 64 })])
    land(open({ score: 64 }), { score: 80 })
    expect(picked).not.toHaveBeenCalled()
    picked.mockRestore()
  })

  it('a vibe of yours goes with the ones from there', async () => {
    state = kept([title({ score: 50 })])
    const ui = open({ score: 50 })
    unfold()
    fireEvent.click(chip('Vibes', /Snooze/, false))
    land(ui, { score: 50, icons: ['pop', 'pop'] })
    expect(chip('Vibes', /Popcorn.*×2/, true)).toBeTruthy()
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({ icons: ['pop', 'pop', 'zzz'] }),
    )
  })

  it('says that yours is kept when it is only the note that is', () => {
    state = kept([title({ score: 50 })])
    const ui = open({ score: 50 })
    unfold()
    fireEvent.change(screen.getByRole('textbox', { name: 'Hot take' }), { target: { value: 'hm' } })
    land(ui, { score: 80 })
    expect([box().value, says()]).toEqual([
      '80',
      'Your saved rating had changed. What you filled in here is kept.',
    ])
  })

  /* a line break on its own is no note: Save writes none */
  it('and does not say so of a note with nothing in it', () => {
    state = kept([title({ score: 50 })])
    const ui = open({ score: 50 })
    unfold()
    fireEvent.change(screen.getByRole('textbox', { name: 'Hot take' }), { target: { value: '\n' } })
    land(ui, { score: 80 })
    expect(says()).toBe('Filled in again from what is saved.')
  })

  /* ⚠️ THE THUMB IS DOWN ON THE SLIDER TO SCROLL, AND THE BOARD LANDS BEFORE THE BROWSER KNOWS. What was put
     back was the score from before both, and Save wrote that over the newer one, or took the rating
     away when there had been none here (review, 2 Jan 2027) */
  it('a scroll from on top of the slider puts back the score that has landed since', async () => {
    const scroll = (ui: ReturnType<typeof render>, rating: MovieRating) => {
      const slider = screen.getByRole('slider')
      fireEvent.pointerDown(slider, { clientX: 390 })
      fireEvent.change(slider, { target: { value: '88' } })
      land(ui, rating)
      expect(box().value).toBe('88')
      fireEvent.pointerCancel(slider)
    }
    for (const was of [{ score: 64 }, undefined]) {
      state = kept([title(was)])
      scroll(open(was), { score: 72 })
      expect([box().value, says()]).toEqual(['72', 'Filled in again from what is saved.'])
      cleanup()
    }
    /* and one that was cleared here, which was the old one: the same as clearing it with no press at all */
    state = kept([title({ score: 30 })])
    const gone = open({ score: 30 })
    fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
    scroll(gone, { score: 72 })
    expect([box().value, says()]).toEqual(['72', 'Filled in again from what is saved.'])
    cleanup()
    state = kept([title({ score: 30 })])
    const same = open({ score: 30 })
    fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
    scroll(same, { score: 30 })
    expect(box().value).toBe('')
    cleanup()
    /* but one that was chosen here is still the one chosen here */
    state = kept([title({ score: 64 })])
    const ui = open({ score: 64 })
    fireEvent.click(screen.getByRole('radio', { name: '3 out of 10' }))
    scroll(ui, { score: 72 })
    expect([box().value, says()]).toEqual([
      '30',
      'Your saved rating had changed. What you filled in here is kept.',
    ])
    await save()
    expect(write.save).toHaveBeenCalledWith(expect.objectContaining({ score: 30 }))
  })

  it('a tag half typed is still there, and is said to be', async () => {
    state = kept([title({ score: 50 })])
    const ui = open({ score: 50 })
    unfold()
    const own = screen.getByRole('textbox', { name: 'Your own tag' }) as HTMLInputElement
    fireEvent.change(own, { target: { value: 'cosy' } })
    land(ui, { score: 80 })
    expect(own.value).toBe('cosy')
    expect(says()).toBe('Your saved rating had changed. What you filled in here is kept.')
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({ score: 80, review: expect.objectContaining({ tags: ['cosy'] }) }),
    )
  })

  it('every chip there was is still offered, with the ones it came with', () => {
    state = kept([title({ score: 50, review: { tags: ['only here'] } })])
    const ui = open({ score: 50, review: { tags: ['only here'] } })
    unfold()
    land(ui, FULL)
    expect(chip('Tags', /^only here$/, false)).toBeTruthy()
    expect(chip('Tags', /^left the lights on$/, true)).toBeTruthy()
    /* one that is not offered any more, and that this rating has */
    expect(chip(/Tip of the cap/, /Babes/, true)).toBeTruthy()
  })

  it('emptied after that, it is taken away, though there was none when it was opened', async () => {
    state = kept([title()])
    const ui = open()
    land(ui, { score: 50 })
    fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
    expect(says()).toContain('Nothing is left, so Save takes this rating away.')
    await save()
    expect(write.del).toHaveBeenCalledWith(`dune::${ME}`)
  })

  /* the old form, with Save open over it, for as long as one press takes */
  it('Save is never open over the form from before, and the line never speaks of it', () => {
    state = kept([title({ score: 50 })])
    const drawn: [boolean, string, string | null][] = []
    const watched = (rating: MovieRating) => (
      <Profiler id="sheet" onRender={() => drawn.push([button().disabled, box().value, says()])}>
        {sheet(title(rating))}
      </Profiler>
    )
    const ui = render(watched({ score: 50 }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
    drawn.length = 0
    state = board([title({ score: 80 })])
    ui.rerender(watched({ score: 80 }))
    expect(drawn.at(-1)![0]).toBe(false)
    for (const [shut, score, said] of drawn)
      if (shut) expect(said).toBe('Getting the latest ratings…')
      else expect([score, said]).toEqual(['80', 'Filled in again from what is saved.'])
  })

  /* the focus went to the page behind, and the next Tab started again at ✕ */
  it('the focus stays in the dialog when what it was on goes', () => {
    state = kept([title({ score: 50 })])
    const ui = open({ score: 50 })
    screen.getByRole('button', { name: 'Clear score' }).focus()
    land(ui, { score: null, review: { note: 'no score' } })
    expect(document.activeElement).toBe(more())
    cleanup()
    /* hidden, and not gone: a browser still names it for a moment, and then it is the page behind too */
    state = kept([title({ score: 50 })])
    const again = open({ score: 50 })
    unfold()
    document.querySelector<HTMLElement>('input[type=file]')!.focus()
    land(again, FULL)
    expect(document.activeElement).toBe(more())
  })

  it('and when it was on Retry, and the board came by itself', async () => {
    vi.useFakeTimers()
    state = kept([title({ score: 50 })])
    const ui = open({ score: 50 })
    await act(async () => void (await vi.advanceTimersByTimeAsync(15_500)))
    screen.getByRole('button', { name: 'Retry' }).focus()
    land(ui, { score: 50 })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.activeElement).toBe(more())
  })

  it('but it is taken from nothing that is still there', () => {
    for (const at of [
      () => box(),
      () => screen.getByRole('textbox', { name: 'Hot take' }),
      () => screen.getByRole('slider'),
    ]) {
      state = kept([title({ score: 50 })])
      const ui = open({ score: 50 })
      unfold()
      const on = at()
      on.focus()
      land(ui, FULL)
      expect(document.activeElement).toBe(on)
      cleanup()
    }
  })

  /* a stalled line answers nothing for minutes, and Cancel, which loses the score, was the only way out */
  it('says so when it is a long time coming, with a way to ask again', async () => {
    vi.useFakeTimers()
    state = kept([title()])
    write.refresh.mockImplementationOnce(() => new Promise(() => {}))
    const ui = open()
    fireEvent.click(screen.getByRole('radio', { name: '3 out of 10' }))
    const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
    await wait(14_000)
    expect(screen.queryByRole('alert')).toBeNull()
    await wait(1_500)
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t load the ratings. Retry')
    expect(says()).not.toContain('Getting')
    expect(button().disabled).toBe(true)
    /* ⚠️ BESIDE SAVE, which is what it is about. At the top of the part that scrolls, somebody writing a
       note saw a grey Save with nothing said */
    expect(screen.getByRole('alert').closest('.rate-foot')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(write.refresh).toHaveBeenCalledTimes(1)
    /* ⚠️ the button is greyed, and the focus went with it to the page behind: a space there scrolled it */
    const foot = document.activeElement!
    /* a browser gives the focus to no div that does not ask for it, and the one in these tests does */
    expect([foot.className, foot.getAttribute('tabindex')]).toEqual(['rate-foot', '-1'])
    /* and a space there is not passed on to the page, while one on a button in it is a press */
    expect(fireEvent.keyDown(foot, { key: ' ' })).toBe(false)
    expect(fireEvent.keyDown(foot, { key: 'Tab' })).toBe(true)
    expect(fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: ' ' })).toBe(
      true,
    )
    await wait(19_000)
    expect((screen.getByRole('button', { name: 'Retrying…' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    /* that one is not coming either, and it can be asked again */
    await wait(1_500)
    expect((screen.getByRole('button', { name: 'Retry' }) as HTMLButtonElement).disabled).toBe(
      false,
    )
    expect(document.activeElement).toBe(foot)
    land(ui)
    expect(document.activeElement).toBe(foot)
    expect(vi.getTimerCount()).toBe(0)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(button().disabled).toBe(false)
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('30')
    /* and the next one has its own while to come */
    state = kept([title()])
    ui.rerender(sheet(title()))
    expect([screen.queryByRole('alert'), says()]).toEqual([null, 'Getting the latest ratings…'])
    await wait(14_000)
    land(ui)
    state = kept([title()])
    ui.rerender(sheet(title()))
    await wait(1_500)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  /* a write that failed fetches the board again, and what is drawn meanwhile is the kept one */
  it('a dialog already filled from a real one waits too, and is not filled again', () => {
    state = board([title(FULL)])
    const ui = open(FULL)
    fireEvent.click(screen.getByRole('radio', { name: '3 out of 10' }))
    state = kept([title({ score: 50 })])
    ui.rerender(sheet(title({ score: 50 })))
    expect(button().disabled).toBe(true)
    state = board([title({ score: 50 })])
    ui.rerender(sheet(title({ score: 50 })))
    expect([button().disabled, says()]).toEqual([false, ''])
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('30')
  })
})

/**
 * ⚠️ WHAT THE DIALOG WAS OPENED ON IS WHAT SAVE COMPARES WITH. The board under it goes on changing:
 * rated on a phone while this was open on a laptop, Save with nothing given took the phone's rating
 * away, and a photo added there came off.
 */
describe('a rating that changed on another device while this was open', () => {
  const meanwhile = (ui: ReturnType<typeof render>, rating?: MovieRating) => {
    state = board([title(rating)])
    ui.rerender(sheet(title(rating)))
  }

  it('is left alone by somebody who gave nothing', async () => {
    state = board([title()])
    const ui = open()
    meanwhile(ui, FULL)
    expect(says()).toBe('Nothing to save yet.')
    await save()
    expect([write.save.mock.calls, write.del.mock.calls]).toEqual([[], []])
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('keeps a photo that was added there', async () => {
    state = board([title({ score: 50 })])
    const ui = open({ score: 50 })
    meanwhile(ui, FULL)
    await save()
    expect(write.save).toHaveBeenCalledTimes(1)
    expect(write.picture).not.toHaveBeenCalled()
  })

  it('and one taken off here comes off, whatever was there', async () => {
    state = board([title(FULL)])
    const ui = open(FULL)
    unfold()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    meanwhile(ui, { ...FULL, picture: null })
    await save()
    expect(write.picture).toHaveBeenCalledWith('dune', null)
  })

  it('saved again after it was taken away there, has its photo hung on it again', async () => {
    state = board([title(FULL)])
    const ui = open(FULL)
    meanwhile(ui)
    await save()
    expect(write.save).toHaveBeenCalledWith(expect.objectContaining({ score: 82 }))
    expect(write.picture.mock.calls).toEqual([['dune', 'pic-1']])
  })

  it('is taken away by somebody who cleared it, though it had gone by then', async () => {
    state = board([title({ score: 50 })])
    const ui = open({ score: 50 })
    fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
    meanwhile(ui)
    expect(says()).toBe('Nothing is left, so Save takes this rating away.')
  })
})

describe('a board that changes under it', () => {
  /* realtime brings a new board for every edit anybody makes, and it used to wipe what was typed */
  it('moves no score, shuts no fold, and keeps what was typed', () => {
    state = board([title(FULL)])
    const ui = open(FULL)
    unfold()
    fireEvent.click(screen.getByRole('radio', { name: '3 out of 10' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Hot take' }), { target: { value: 'hm' } })
    const theirs = title({ ...FULL, score: 91, review: { note: 'from another device' } })
    state = board([theirs])
    ui.rerender(sheet(theirs))
    expect(more().getAttribute('aria-expanded')).toBe('true')
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('30')
    expect((screen.getByRole('textbox', { name: 'Hot take' }) as HTMLTextAreaElement).value).toBe(
      'hm',
    )
  })

  it('leaves the fold open when the board loads late and the form is filled again', () => {
    state = { ...board([title()]), loadFailed: ['circuit_ratings'] }
    const ui = open()
    unfold()
    state = board([title(FULL)])
    ui.rerender(sheet(title()))
    /* filled from the board that loaded (rateSheet.ts), with the fold where they left it */
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('82')
    expect(more().getAttribute('aria-expanded')).toBe('true')
  })
})

describe('a photo', () => {
  /** a file chosen, squeezed, and Keep it pressed: now it is on its way */
  const choose = async () => {
    vi.useFakeTimers()
    if (more().getAttribute('aria-expanded') === 'false') unfold()
    const file = new File(['x'], 'x.png', { type: 'image/png' })
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } })
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)))
  }
  const send = async () => {
    await choose()
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    await settle()
  }
  const answer = async (a: Answer) => {
    upload.answer(a)
    await settle()
  }

  it('still going up when the fold shuts is added when it lands', async () => {
    open({ score: 50 })
    await send()
    unfold()
    expect(says()).toBe('Your photo is going up.')
    await answer({ id: 'pic-9' })
    expect(says()).toBe('')
    expect(more().textContent).toContain('1 added')
    await save()
    expect(write.picture).toHaveBeenCalledWith('dune', 'pic-9')
  })

  /* ⚠️ the control it is in goes when there is a photo to show, and would have taken it along */
  it('on its way, or chosen, is not lost to the photo that turns out to be saved already', async () => {
    for (const go of [choose, send]) {
      state = { ...board([title({ score: 50 })]), kept: true }
      const ui = open({ score: 50 })
      await go()
      state = board([title(FULL)])
      ui.rerender(sheet(title(FULL)))
      expect(says()).toContain(
        go === send ? 'Your photo is going up.' : 'Your photo is not added yet.',
      )
      expect(screen.getByRole('button', { name: 'Keep it' })).toBeTruthy()
      if (go === send) await answer({ id: 'pic-9' })
      /* chosen and never kept: the one that was saved stays */
      await save()
      expect(write.picture.mock.calls).toEqual(go === send ? [['dune', 'pic-9']] : [])
      cleanup()
      write.picture.mockClear()
    }
  })

  /* the picker, or the phone's camera, is open for as long as it takes, and the photo chosen in it was
     dropped without a word when a saved one turned up meanwhile */
  it('chosen in a picker that was open when a saved one turned up is there all the same', async () => {
    state = { ...board([title({ score: 50 })]), kept: true }
    const ui = open({ score: 50 })
    unfold()
    const picker = document.querySelector('input[type=file]')!
    state = board([title(FULL)])
    ui.rerender(sheet(title(FULL)))
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy()
    expect(screen.queryByText('+ Add a photo')!.closest('[hidden]')).toBeTruthy()
    expect(picker.isConnected).toBe(true)
    await choose()
    expect(says()).toContain('Your photo is not added yet.')
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    await settle()
    await answer({ id: 'pic-9' })
    await save()
    expect(write.picture.mock.calls).toEqual([['dune', 'pic-9']])
  })

  /* "Keep it" is greyed and "Remove" goes, and the focus went with each to the page behind */
  it('the focus stays beside Save when what it was on goes', async () => {
    const foot = () => document.querySelector('.rate-foot')
    open({ score: 50 })
    await choose()
    screen.getByRole('button', { name: 'Keep it' }).focus()
    expect(document.activeElement).not.toBe(foot())
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    await settle()
    expect(document.activeElement).toBe(foot())
    await answer({ id: 'pic-9' })
    expect(document.activeElement).toBe(foot())
    screen.getByRole('button', { name: 'Remove' }).focus()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(document.activeElement).toBe(foot())
    /* and it is not taken from somebody who has gone on to something else */
    await choose()
    screen.getByRole('button', { name: 'Keep it' }).focus()
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    const note = screen.getByRole('textbox', { name: 'Hot take' })
    note.focus()
    await answer({ id: 'pic-10' })
    expect(document.activeElement).toBe(note)
  })

  it('landing takes nothing from what was typed while it went up', async () => {
    open({ score: 50 })
    await send()
    fireEvent.change(screen.getByRole('textbox', { name: 'Hot take' }), { target: { value: 'hm' } })
    fireEvent.click(chip('Vibes', /Snooze/, false))
    await answer({ id: 'pic-9' })
    await save()
    expect(write.save).toHaveBeenCalledWith(
      expect.objectContaining({
        score: 50,
        icons: ['zzz'],
        review: expect.objectContaining({ note: 'hm' }),
      }),
    )
  })

  it('holds Save until it has landed, and then saves the form as it is by then', async () => {
    open({ score: 50 })
    await send()
    unfold()
    await save()
    expect(write.save).not.toHaveBeenCalled()
    expect(closed).not.toHaveBeenCalled()
    expect(says()).toBe('Waiting for your photo, then this saves.')
    fireEvent.click(screen.getByRole('radio', { name: '9 out of 10' }))
    await answer({ id: 'pic-9' })
    expect(write.save).toHaveBeenCalledTimes(1)
    expect(write.save).toHaveBeenCalledWith(expect.objectContaining({ score: 90 }))
    expect(write.picture).toHaveBeenCalledWith('dune', 'pic-9')
    expect(closed).toHaveBeenCalledTimes(1)
  })

  /* an upload has no time limit, and both of the photo's own buttons are off while it runs */
  it('that will not land can be left behind, and the score is saved', async () => {
    open({ score: 50 })
    await send()
    unfold()
    const without = () => screen.queryByRole('button', { name: 'Save without it' })
    expect(without()).toBeNull()
    await save()
    fireEvent.click(without()!)
    await settle()
    expect(write.save).toHaveBeenCalledTimes(1)
    expect(write.save).toHaveBeenCalledWith(expect.objectContaining({ score: 50 }))
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('that lands after the rating was saved without it writes nothing more', async () => {
    const ui = open({ score: 50 })
    await send()
    await save()
    fireEvent.click(screen.getByRole('button', { name: 'Save without it' }))
    ui.unmount()
    await answer({ id: 'pic-9' })
    expect(write.save).toHaveBeenCalledTimes(1)
    expect(write.picture).not.toHaveBeenCalled()
  })

  /* without it there would be nothing to save, and for a rating that is there, a delete */
  it('that is all there is offers no Save without it', async () => {
    for (const rating of [undefined, { score: 45 }]) {
      open(rating)
      if (rating) fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
      await send()
      await save()
      expect(says()).toContain('Waiting for your photo, then this saves.')
      expect(screen.queryByRole('button', { name: 'Save without it' })).toBeNull()
      cleanup()
    }
  })

  /* it said "then this saves" and "Save takes this rating away" in one breath, and it did the first */
  it('on its way is counted in what Save is said to do', async () => {
    for (const rating of [undefined, { score: 45 }]) {
      open(rating)
      if (rating) fireEvent.click(screen.getByRole('button', { name: 'Clear score' }))
      await send()
      expect(says()).toBe('Your photo is going up. It will save with no score.')
      await save()
      expect(says()).toBe('Waiting for your photo, then this saves. It will save with no score.')
      await answer({ id: 'pic-9' })
      expect(write.del).not.toHaveBeenCalled()
      expect(write.save).toHaveBeenCalledWith(expect.objectContaining({ score: null }))
      expect(write.picture).toHaveBeenCalledWith('dune', 'pic-9')
      cleanup()
    }
  })

  it('is not written over a board that stopped loading while it was waited for', async () => {
    state = board([title({ score: 50 })])
    const ui = open({ score: 50 })
    await send()
    await save()
    state = { ...state, loadFailed: ['circuit_ratings'] }
    ui.rerender(sheet(title({ score: 50 })))
    await answer({ id: 'pic-9' })
    expect(write.save).not.toHaveBeenCalled()
    expect(closed).not.toHaveBeenCalled()
  })

  it('after one that failed is added when Save is pressed, and not before', async () => {
    open({ score: 50 })
    await send()
    await save()
    await answer({ why: 'that did not go up' })
    await send()
    expect(says()).toBe('Your photo is going up.')
    await answer({ id: 'pic-9' })
    expect(write.save).not.toHaveBeenCalled()
    expect(closed).not.toHaveBeenCalled()
  })

  it('that failed is not spoken of once it has been put away', async () => {
    open({ score: 50 })
    await send()
    await answer({ why: 'that did not go up' })
    expect(says()).toContain('Your photo was not added')
    fireEvent.click(group('Photo').getByRole('button', { name: 'Cancel' }))
    await settle()
    expect(says()).toBe('')
  })

  it('that fails says so beside Save with the fold shut, and goes on saying it', async () => {
    open({ score: 50 })
    await send()
    unfold()
    await save()
    await answer({ why: 'that did not go up' })
    expect(says()).toBe('Your photo was not added. Try it again under Add more.')
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)))
    expect(says()).toContain('Your photo was not added')
    /* nothing was saved behind the failure, and Save is there to be pressed without the photo */
    expect(write.save).not.toHaveBeenCalled()
    await save()
    expect(write.save).toHaveBeenCalledTimes(1)
    expect(write.picture).not.toHaveBeenCalled()
  })

  it('chosen and not kept is said too, since the button for that is inside the fold', async () => {
    open({ score: 50 })
    await choose()
    unfold()
    expect(says()).toBe('Your photo is not added yet. Press Keep it under Add more.')
  })

  it('that lands after the dialog was cancelled saves nothing', async () => {
    const ui = open({ score: 50 })
    await send()
    await save()
    ui.unmount()
    await answer({ id: 'pic-9' })
    expect(write.save).not.toHaveBeenCalled()
  })

  it('that would not go on the rating is said on the page, the dialog having shut', async () => {
    write.picture.mockImplementation(async () => ({ why: 'no such picture' }))
    open({ score: 50 })
    await send()
    await answer({ id: 'pic-9' })
    await save()
    expect(closed).toHaveBeenCalled()
    expect(toasts).toEqual(['Your photo was not added'])
  })

  it('is not sent when the rating was refused, and says nothing over the reason', async () => {
    write.save.mockImplementationOnce(async () => false)
    open({ score: 50 })
    await send()
    await answer({ id: 'pic-9' })
    await save()
    expect(write.picture).not.toHaveBeenCalled()
    expect(toasts).toEqual([])
  })

  it('taken off is sent as none, and the board is told once it has gone', async () => {
    open(FULL)
    unfold()
    fireEvent.click(group('Photo').getByRole('button', { name: 'Remove' }))
    expect(more().textContent).toContain('10 added')
    await save()
    expect(write.picture.mock.calls).toEqual([['dune', null]])
    expect(write.hung.mock.calls).toEqual([[`dune::${ME}`, null]])
    expect(toasts).toEqual([])
  })

  it('that would not come off is said in those words, and is still on the board', async () => {
    write.picture.mockImplementation(async () => ({ why: 'no' }))
    open(FULL)
    unfold()
    fireEvent.click(group('Photo').getByRole('button', { name: 'Remove' }))
    await save()
    expect(toasts).toEqual(['Your photo was not taken off'])
    expect(write.hung).not.toHaveBeenCalled()
  })
})
