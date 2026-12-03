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

/** what each rpc answers, one entry per call, the last repeating */
let answers: Record<string, Answer[]> = {}
const calls: string[] = []
const fake = {
  rpc: (fn: string) => {
    calls.push(fn)
    const q = answers[fn] ?? [refused]
    return Promise.resolve(q.length > 1 ? q.shift()! : q[0])
  },
}
vi.mock('../finance/client', () => ({ getSupabaseClient: () => fake }))
vi.mock('../dev/previewMember', () => ({ previewMember: false }))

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
