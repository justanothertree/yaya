// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Your circles on Account, and the Certain choosers that fill a list from them — rendered.
 *
 * A chooser copies a circle's members when it is pressed, and the server keeps any accepted
 * friend on a Certain list, so that copy is a grant. The choosers share one roster, read once and
 * kept, and nothing here used to say a circle had changed: take somebody out of "Nearest" here,
 * press Nearest in a chooser on the same page, and they were back on the list. Every write that
 * SAVED says `rosterChanged()`; a refused one changed nothing and says nothing.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = {
  data: null,
  error: { message: 'P0001: that is not one of your circles' },
  status: 400,
}

const NEAR = {
  id: 'c1',
  name: 'Nearest',
  created_at: '2026-10-01T00:00:00Z',
  members: [
    { username: 'quill', name: 'Quill' },
    { username: 'marlow', name: 'Marlow' },
  ],
  ex_friends: 0,
}
const FRIENDS = [
  { username: 'quill', name: 'Quill', status: 'accepted', direction: 'out' },
  { username: 'marlow', name: 'Marlow', status: 'accepted', direction: 'in' },
  { username: 'bramble', name: 'Bramble', status: 'accepted', direction: 'out' },
]

/** what each rpc answers, one entry per call, the last repeating — a promise is one on its way */
let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
const calls: string[] = []
const fake = {
  rpc: (fn: string) => {
    calls.push(fn)
    const q = answers[fn] ?? [refused]
    return Promise.resolve(q.length > 1 ? q.shift()! : q[0])
  },
}
const { rosterChanged } = vi.hoisted(() => ({ rosterChanged: vi.fn() }))
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))
vi.mock('./friendRoster', () => ({ rosterChanged }))

const { CirclesCard } = await import('./CirclesCard')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

beforeEach(() => {
  calls.length = 0
  rosterChanged.mockClear()
  answers = {
    my_visibility_circles: [ok([NEAR])],
    list_friends: [ok(FRIENDS)],
    visibility_circle_save: [ok(null)],
    visibility_circle_set_member: [ok(null)],
    visibility_circle_delete: [ok(null)],
  }
})
afterEach(cleanup)

const takeOut = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: `Take ${name} out of Nearest` }))

describe('a circle edited on Account', () => {
  it('says the roster changed once the removal has SAVED, not when it is sent', async () => {
    let land!: (a: Answer) => void
    answers.visibility_circle_set_member = [new Promise<Answer>((r) => (land = r))]
    render(<CirclesCard />)
    await settle()
    takeOut('Marlow')
    await settle()
    expect(calls).toContain('visibility_circle_set_member')
    /* a chooser re-read now would race the write and could copy the circle as it was */
    expect(rosterChanged).not.toHaveBeenCalled()
    land(ok(null))
    await settle()
    expect(rosterChanged).toHaveBeenCalledTimes(1)
  })

  it('a refused removal changed nothing, so nothing is forgotten', async () => {
    answers.visibility_circle_set_member = [refused]
    render(<CirclesCard />)
    await settle()
    takeOut('Marlow')
    await settle()
    expect(calls).toContain('visibility_circle_set_member')
    expect(screen.getByText('that is not one of your circles')).toBeTruthy()
    expect(rosterChanged).not.toHaveBeenCalled()
  })

  /* ⚠️ A REPLY THAT NEVER CAME IS NOT A REFUSAL (found in review): a connection dropped after the
     server committed answers `error` too, and a chooser still holding the circle as it was then
     copies somebody back onto a list. Only the server saying no (a 4xx) proves nothing changed. */
  it('forgets the roster after a removal whose answer was lost, which may have saved', async () => {
    answers.visibility_circle_set_member = [
      { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 },
    ]
    render(<CirclesCard />)
    await settle()
    const before = calls.filter((c) => c === 'my_visibility_circles').length
    takeOut('Marlow')
    await settle()
    expect(rosterChanged).toHaveBeenCalledTimes(1)
    /* and the card reads its own circles again, rather than keep drawing Marlow in Nearest */
    expect(calls.filter((c) => c === 'my_visibility_circles').length).toBe(before + 1)
  })

  /* ⚠️ AND THE READ AFTERWARDS USUALLY FAILS TOO (found in review): the dropped connection that
     lost the write's reply is still down when the card reads itself again, and a failed read used
     to come back as "no circles" — so taking Marlow out of Nearest on a bad signal ended with
     every circle gone and "You haven't made a circle yet", with nothing to press. */
  it('says it could not read the circles after a lost reply, rather than that there are none', async () => {
    const lost = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
    answers.visibility_circle_set_member = [lost]
    answers.my_visibility_circles = [ok([NEAR]), lost, ok([NEAR])]
    answers.list_friends = [ok(FRIENDS), lost, ok(FRIENDS)]
    render(<CirclesCard />)
    await settle()
    takeOut('Marlow')
    await settle()
    expect(screen.queryByText('You haven’t made a circle yet.')).toBeNull()
    expect(screen.getByText(/Couldn’t load your circles/)).toBeTruthy()
    expect(screen.getByText('That may not have saved.')).toBeTruthy()
    /* nothing can be made from a list nobody could read */
    expect(screen.queryByRole('button', { name: 'New circle' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(/Couldn’t load your circles/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Take Marlow out of Nearest' })).toBeTruthy()
  })

  it('says so when the circles cannot be read at all, with Retry', async () => {
    answers.my_visibility_circles = [
      { data: null, error: { message: 'upstream timeout' }, status: 504 },
      ok([NEAR]),
    ]
    render(<CirclesCard />)
    await settle()
    expect(screen.queryByText('You haven’t made a circle yet.')).toBeNull()
    expect(screen.getByText(/Couldn’t load your circles/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.getByRole('button', { name: 'Take Quill out of Nearest' })).toBeTruthy()
  })

  /* the friends half fails alone: every Add select used to vanish with nothing said */
  it('says so when only the friends cannot be read', async () => {
    answers.list_friends = [{ data: null, error: { message: 'upstream timeout' }, status: 504 }]
    render(<CirclesCard />)
    await settle()
    expect(screen.getByText(/Couldn’t load your circles/)).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('every write that saved says so — adding, making and deleting a circle too', async () => {
    render(<CirclesCard />)
    await settle()
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'bramble' } })
    await settle()
    expect(rosterChanged).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'New circle' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'New circle name' }), {
      target: { value: 'Workshop' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Make it' }))
    await settle()
    expect(rosterChanged).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete “Nearest”' }))
    await settle()
    expect(rosterChanged).toHaveBeenCalledTimes(3)
    expect(calls.filter((c) => c.startsWith('visibility_circle_'))).toEqual([
      'visibility_circle_set_member',
      'visibility_circle_save',
      'visibility_circle_delete',
    ])
  })
})

/**
 * A circle's name is any 40 characters, and none of them has to be a space.
 *
 * ⚠️ `minWidth: 0` WAS ALREADY ON THE NAME AND DID NOT HOLD IT: that lets the name shrink inside
 * its row, while the row's own least width still came from the unbreakable name — and the page's
 * one column is sized from that. `overflow-wrap: anywhere` is what lowers it. The confirm button
 * repeats the name, so it needs the same. happy-dom lays nothing out: the rule is asked here, and
 * the width is the Browser pane's question at 320px.
 */
describe('a circle with a long name and no spaces', () => {
  const LONG = 'TheWholeExtendedFamilyAndTheNeighbours40'

  it('lets the name break, rather than widen the page', async () => {
    expect(LONG).toHaveLength(40)
    answers.my_visibility_circles = [ok([{ ...NEAR, name: LONG }])]
    render(<CirclesCard />)
    await settle()
    expect(screen.getByText(LONG).style.overflowWrap).toBe('anywhere')
    /* and a floor in pixels: without one the name is what gives way to Rename and Delete */
    expect(screen.getByText(LONG).style.minWidth).toBe('80px')
  })

  it('and the button that repeats it to confirm a delete', async () => {
    answers.my_visibility_circles = [ok([{ ...NEAR, name: LONG }])]
    render(<CirclesCard />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const confirm = screen.getByRole('button', { name: `Delete “${LONG}”` })
    expect(confirm.style.overflowWrap).toBe('anywhere')
  })
})
