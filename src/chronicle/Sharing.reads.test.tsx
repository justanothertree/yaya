// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Chronicle's sharing panel when `chronicle_sharing_mine` cannot be read — rendered.
 *
 * A failed read became EMPTY: the timeline switch drawn OFF and, under the goals fold, "No goals
 * yet" — so a member whose Chronicle IS shared with friends was told it was not, by the one
 * control that can change it. The same happened on the reload after pressing the switch and after
 * changing an activity's level (Supabase failure audit, Sharing.tsx:274). A failure is said, with
 * Retry, and no switch is drawn from a state that was never read.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const ok = (data: unknown): Answer => ({ data, error: null, status: 200 })
const refused: Answer = { data: null, error: { message: 'upstream timeout' }, status: 504 }

const GYM = {
  id: 'a1',
  name: 'Gym',
  cat: 'free',
  colour: null,
  shared: true,
  visibility: 'friends',
  reaches: true,
}
/** sharing ON, reaching somebody — every flag away from EMPTY's `false`, so EMPTY cannot pass */
const ON = {
  timeline: true,
  hasCard: true,
  wantsGoals: true,
  timelineReaches: true,
  goalsReach: true,
  activities: [GYM],
  goals: [],
}
const OFF = { ...ON, timeline: false, timelineReaches: false }

/** what each rpc answers, one entry per call, the last repeating — a promise is an answer still on its way */
let answers: Record<string, (Answer | Promise<Answer>)[]> = {}
const calls: string[] = []
const fake = {
  rpc: (fn: string) => {
    calls.push(fn)
    const q = answers[fn] ?? [refused]
    return Promise.resolve(q.length > 1 ? q.shift()! : q[0])
  },
}
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => fake,
  /* who hears the account change (useMyCeiling, under each Seen-by row): nobody here, and nothing
     in this file changes it */
  getSupabaseClientOrNull: () => null,
}))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))
/* the friends a Certain list is chosen from — the roster has its own tests (CertainChooser.reads) */
vi.mock('../components/friendRoster', () => ({
  useFriendRoster: () => ({
    state: 'ok',
    data: { friends: [{ username: 'quill', name: 'Quill', status: 'accepted' }], circles: [] },
    retry: () => {},
    retrying: false,
  }),
}))

const { Sharing } = await import('./Sharing')

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

beforeEach(() => {
  calls.length = 0
  answers = { my_visibility_ceiling: [ok('friends')] }
})
afterEach(cleanup)

const theSwitch = () => screen.queryByRole('checkbox', { name: /Share my Chronicle/ })
const FAILED = /Couldn.t load who can see your Chronicle/

describe('a sharing read that answered', () => {
  it('draws the switch as the server has it, and the honest empty goals', async () => {
    answers.chronicle_sharing_mine = [ok(OFF)]
    render(<Sharing authed />)
    await settle()
    expect((theSwitch() as HTMLInputElement).checked).toBe(false)
    expect(screen.getByText(/No goals yet/)).toBeTruthy()
    expect(screen.queryByText(FAILED)).toBeNull()
  })
})

describe('a sharing read that failed', () => {
  it('is said, with Retry — never a switch drawn off or "No goals yet"', async () => {
    answers.chronicle_sharing_mine = [refused, ok(ON)]
    render(<Sharing authed />)
    await settle()
    expect(theSwitch()).toBeNull()
    expect(screen.queryByText(/No goals yet/)).toBeNull()
    const notice = screen.getByText(FAILED)
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByText(FAILED)).toBeNull()
    expect((theSwitch() as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText('Sharing is on')).toBeTruthy()
  })

  /* the reload after the switch: it saved, and the panel must not then say it is off */
  it('on the reload after turning sharing on is said, not drawn as off', async () => {
    answers.chronicle_sharing_mine = [ok(OFF), refused]
    answers.chronicle_share_timeline = [ok(null)]
    render(<Sharing authed />)
    await settle()
    fireEvent.click(theSwitch()!)
    await settle()
    expect(calls).toContain('chronicle_share_timeline')
    expect(theSwitch()).toBeNull()
    expect(screen.getByText(FAILED)).toBeTruthy()
  })

  it('on the reload after changing an activity’s level is said, not drawn as off', async () => {
    answers.chronicle_sharing_mine = [ok(ON), refused]
    answers.chronicle_activity_set_visibility = [ok('private')]
    render(<Sharing authed />)
    await settle()
    const gym = screen.getByRole('radiogroup', { name: 'Who can see Gym?' })
    fireEvent.click(within(gym).getByRole('radio', { name: 'Only me' }))
    await settle()
    expect(calls).toContain('chronicle_activity_set_visibility')
    expect(theSwitch()).toBeNull()
    expect(screen.queryByText(/No goals yet/)).toBeNull()
    expect(screen.getByText(FAILED)).toBeTruthy()
  })
})

/**
 * Two reloads in flight at once, the OLDER landing last.
 *
 * `busy` names one row, so while Gym's level is saving and its reload is out, Reading's picker is
 * live: set it, and a second write and a second reload follow. The first reload was answered on the
 * server before Reading's write committed, so whatever it says about Reading is from before. When it
 * comes back after the second one, it used to win — clearing a newer failure and redrawing the
 * panel, or overwriting a newer answer, with Reading at "Only me" while friends can see it.
 */
describe('two reloads that land out of order', () => {
  const READING = {
    ...GYM,
    id: 'a2',
    name: 'Reading',
    shared: false,
    visibility: 'private',
    reaches: false,
  }
  const PRIVATE = { visibility: 'private', shared: false, reaches: false }
  /** before either press: Gym shared, Reading not */
  const BEFORE = { ...ON, activities: [GYM, READING] }
  /** what the first reload saw: Gym's write landed, Reading's had not */
  const STALE = { ...ON, activities: [{ ...GYM, ...PRIVATE }, READING] }
  /** what the second reload saw: both writes */
  const FRESH = {
    ...ON,
    activities: [
      { ...GYM, ...PRIVATE },
      { ...READING, visibility: 'friends', shared: true, reaches: true },
    ],
  }

  const later = () => {
    let land!: (a: Answer) => void
    const answer = new Promise<Answer>((r) => (land = r))
    return { answer, land }
  }

  /** both presses made, both reloads out and unanswered */
  async function overlap() {
    const first = later()
    const second = later()
    answers.chronicle_sharing_mine = [ok(BEFORE), first.answer, second.answer]
    answers.chronicle_activity_set_visibility = [ok('private'), ok('friends')]
    render(<Sharing authed />)
    await settle()
    const gym = screen.getByRole('radiogroup', { name: 'Who can see Gym?' })
    fireEvent.click(within(gym).getByRole('radio', { name: 'Only me' }))
    await settle()
    const reading = screen.getByRole('radiogroup', { name: 'Who can see Reading?' })
    fireEvent.click(within(reading).getByRole('radio', { name: 'Friends' }))
    await settle()
    /* both writes sent and both reloads asked, or this is not the race */
    expect(calls.filter((c) => c === 'chronicle_activity_set_visibility')).toHaveLength(2)
    expect(calls.filter((c) => c === 'chronicle_sharing_mine')).toHaveLength(3)
    return { first, second }
  }

  it('an older answer does not clear a newer failure', async () => {
    const { first, second } = await overlap()
    second.land(refused)
    await settle()
    expect(screen.getByText(FAILED)).toBeTruthy()
    first.land(ok(STALE))
    await settle()
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(screen.queryByRole('radiogroup', { name: 'Who can see Reading?' })).toBeNull()
  })

  it('an older answer does not overwrite a newer one', async () => {
    const { first, second } = await overlap()
    second.land(ok(FRESH))
    await settle()
    const said = () =>
      within(screen.getByRole('radiogroup', { name: 'Who can see Reading?' })).getByRole('radio', {
        checked: true,
      }).textContent
    expect(said()).toBe('Friends')
    expect(screen.getByText(/1 activity and 0 goals/)).toBeTruthy()
    first.land(ok(STALE))
    await settle()
    expect(said()).toBe('Friends')
    expect(screen.getByText(/1 activity and 0 goals/)).toBeTruthy()
    expect(screen.queryByText(FAILED)).toBeNull()
  })
})

/**
 * ⚠️ A LIST CHOSEN IN A ROW IS A CHANGE TO WHAT THE PANEL SAYS (found in review). Setting an
 * activity to Certain friends reloads the panel, and with nobody on the list yet the row says
 * "nobody picked yet" and the summary that nothing is shared. Picking somebody in the chooser under
 * that row saved the list and told nobody, so the panel went on saying nothing was shared while a
 * friend could see the sittings — the dangerous direction, on the panel's normal path.
 */
describe('a Certain list chosen in a row', () => {
  const WORK = {
    ...GYM,
    id: 'a3',
    name: 'Work',
    shared: false,
    visibility: 'certain',
    reaches: false,
  }
  it('reads the panel again, so the row and the summary say who it reaches', async () => {
    answers.chronicle_sharing_mine = [
      ok({ ...ON, timelineReaches: false, activities: [WORK] }),
      ok({ ...ON, activities: [{ ...WORK, shared: true, reaches: true }] }),
    ]
    answers.visibility_certain_get = [ok([])]
    answers.visibility_certain_set = [ok(1)]
    render(<Sharing authed />)
    await settle()
    expect(screen.getByText('Certain friends — nobody picked yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Quill' }))
    await settle()
    expect(calls).toContain('visibility_certain_set')
    expect(calls.filter((c) => c === 'chronicle_sharing_mine')).toHaveLength(2)
    expect(screen.queryByText('Certain friends — nobody picked yet')).toBeNull()
  })

  it('reads it again after a save that came back failed, which may have been written all the same', async () => {
    /* a connection dropped after the server committed answers `error` too: the list is unknown,
       the chooser reads its own again, and the row and the summary must not stay on "nobody" */
    answers.chronicle_sharing_mine = [
      ok({ ...ON, timelineReaches: false, activities: [WORK] }),
      ok({ ...ON, activities: [{ ...WORK, shared: true, reaches: true }] }),
    ]
    answers.visibility_certain_get = [ok([]), ok([{ username: 'quill' }])]
    answers.visibility_certain_set = [
      { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 },
    ]
    render(<Sharing authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Quill' }))
    await settle()
    expect(calls.filter((c) => c === 'chronicle_sharing_mine')).toHaveLength(2)
    expect(screen.queryByText('Certain friends — nobody picked yet')).toBeNull()
  })

  it('still says the save may not have gone through when the panel then cannot be read', async () => {
    /* the same dropped connection usually fails the reload too, and the failed panel takes the
       chooser — and its error line — off the screen: the panel says it instead (found in review) */
    answers.chronicle_sharing_mine = [
      ok({ ...ON, timelineReaches: false, activities: [WORK] }),
      refused,
    ]
    answers.visibility_certain_get = [ok([]), refused]
    answers.visibility_certain_set = [
      { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 },
    ]
    render(<Sharing authed />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Quill' }))
    await settle()
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(screen.getByText(/may not have saved/)).toBeTruthy()
  })
})

describe('the switch, when its answer is lost', () => {
  /* ⚠️ A FAILED REPLY IS NOT A REFUSAL (found in review): a connection dropped after the server
     committed answers `error` as well, and the switch put itself back and said "Off. Nobody can see
     your sittings" about a timeline friends could see. It reads the panel again either way. */
  it('reads the panel again rather than drawing the switch as it was', async () => {
    answers.chronicle_sharing_mine = [ok(OFF), ok(ON)]
    answers.chronicle_share_timeline = [
      { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 },
    ]
    render(<Sharing authed />)
    await settle()
    fireEvent.click(theSwitch()!)
    await settle()
    expect(calls.filter((c) => c === 'chronicle_sharing_mine')).toHaveLength(2)
    expect((theSwitch() as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText(/may not have saved/)).toBeTruthy()
  })
})
