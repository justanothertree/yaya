// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CircuitState, Movie, MovieRating } from '../types'
import { subscribeToast } from '../toast'

/**
 * What the rating dialog folds away behind "Add more", and that folding loses none of it.
 *
 * ⚠️ 60 OF THE 549 SAVED RATINGS CARRY EXTRAS, AND 12 OF THOSE STACK A VIBE. Opening one and pressing
 * Save has to write back exactly what was there, whether or not anybody opened the fold.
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
  save: vi.fn(async () => {}),
  del: vi.fn(async () => {}),
  picture: vi.fn(async (): Promise<{ why: string } | null> => null),
}))
vi.mock('../store', () => ({
  useCircuit: () => state,
  circuitStore: { getState: () => state, saveRating: write.save, deleteRating: write.del },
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
  for (const f of [write.save, write.del, write.picture, closed]) f.mockClear()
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
    expect(screen.getByRole('group', { name: 'Recommend having it?' })).toBeTruthy()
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

  /* a first rating that was refused has no row to hang it on, and the refusal has been said */
  it('does not talk over the reason a first rating was refused', async () => {
    write.picture.mockImplementation(async () => ({ why: 'no such rating' }))
    open()
    fireEvent.click(screen.getByRole('radio', { name: '9 out of 10' }))
    await send()
    await answer({ id: 'pic-9' })
    await save()
    expect(toasts).toEqual([])
  })
})
