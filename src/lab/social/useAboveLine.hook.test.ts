// @vitest-environment happy-dom
/**
 * useAboveLine, mounted: the one slot above the toy (BusPanel's BusLine), which the party tour and
 * a follow's invite share. What it decides is which of the two is drawn and where a press goes;
 * what each says is busWords.ts's and tour.ts's, tested there.
 *
 * ⚠️ NOTHING SITS ON A DEFAULT: the bus line here has a button, a clock (pin) and a request in
 * flight, and the invite floats and leaves a seat — so a hook that drew the wrong one, dropped the
 * pin or pressed through the wrong store goes red.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { busNow, type BusModel } from './busNow'
import type { BusButton } from './busWords'
import { inviteNow } from './inviteNow'
import type { Invite } from './tour'
import { useAboveLine } from './useAboveLine'

const COME: BusButton = { act: 'come', label: 'Come too', toy: 'chess', n: 2 }
const ROLL: BusButton = { act: 'roll', label: '🎲 Roll', n: 3 }
/** a bus line, as useBus publishes it: only what the line above the toy reads */
const busWith = (text: string, b: BusButton, pin: boolean, pending: BusModel['pending'] = null) =>
  ({ above: { text, buttons: [b], pin }, pending }) as unknown as BusModel
const INVITE: Invite = {
  toy: 'hearts',
  text: '👣 Ann went to Hearts',
  label: 'Leave my game and join Ann',
  leaves: 'seat',
  pin: false,
  said: 'unused here',
}
const FLOATING: Invite = { ...INVITE, label: 'Join Ann in Hearts', leaves: undefined, pin: true }

const owner = {}
beforeAll(() => {
  renderHook(() => null).unmount()
})
afterEach(() => {
  cleanup()
  busNow.clear()
  inviteNow.release(owner)
})

describe('the line above the toy: the bus or a follow’s invite, in one slot', () => {
  it('while following, the invite wins; when it goes, the bus line comes back', () => {
    const acts: BusButton[] = []
    const joins: Invite[] = []
    busNow.set({
      model: busWith('🚌 Leaving for Chess', COME, true),
      canStart: false,
      act: (b) => acts.push(b),
    })
    const { result } = renderHook(() => useAboveLine())
    expect(result.current).toMatchObject({ from: 'bus', text: '🚌 Leaving for Chess', pin: true })
    expect(result.current?.button).toMatchObject({ key: 'yes', label: 'Come too' })
    act(() => inviteNow.set(owner, { invite: INVITE, following: true, join: (i) => joins.push(i) }))
    expect(result.current).toMatchObject({
      from: 'invite',
      text: '👣 Ann went to Hearts',
      pin: false,
    })
    expect(result.current?.button).toMatchObject({
      key: 'join',
      label: 'Leave my game and join Ann',
    })
    /* a press goes to whoever drew the line */
    act(() => result.current?.button?.press())
    expect([acts, joins]).toEqual([[], [INVITE]])
    act(() => inviteNow.set(owner, { invite: null, following: true, join: (i) => joins.push(i) }))
    expect(result.current).toMatchObject({ from: 'bus', text: '🚌 Leaving for Chess' })
    act(() => result.current?.button?.press())
    expect([acts, joins]).toEqual([[COME], [INVITE]])
  })

  it('an invite after a lapsed follow gives way to the bus, and has the slot when the bus has none', () => {
    const joins: Invite[] = []
    act(() =>
      inviteNow.set(owner, { invite: FLOATING, following: false, join: (i) => joins.push(i) }),
    )
    const { result } = renderHook(() => useAboveLine())
    expect(result.current).toMatchObject({ from: 'invite', pin: true })
    act(() =>
      busNow.set({
        model: busWith('🚌 Your turn to roll', ROLL, false, 'roll'),
        canStart: false,
        act: () => {},
      }),
    )
    /* and the bus's own request in flight still says so */
    expect(result.current).toMatchObject({ from: 'bus', pin: false })
    expect(result.current?.button).toMatchObject({ key: 'roll', label: 'Rolling…' })
    act(() => busNow.clear())
    expect(result.current).toMatchObject({ from: 'invite', text: '👣 Ann went to Hearts' })
  })

  it('nothing to draw is nothing', () => {
    const { result } = renderHook(() => useAboveLine())
    expect(result.current).toBeNull()
  })

  it('one Lab writes the invite: a second waits, and takes the line with its own when the first goes', () => {
    const other = {}
    const first = vi.fn()
    const second = vi.fn()
    inviteNow.set(owner, { invite: INVITE, following: true, join: first })
    inviteNow.set(other, { invite: FLOATING, following: true, join: second })
    expect(inviteNow.get().invite).toBe(INVITE)
    inviteNow.join(INVITE)
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 0])
    /* the first Lab unmounts: the second's latest is drawn, and presses go to it */
    inviteNow.release(owner)
    expect(inviteNow.get().invite).toBe(FLOATING)
    inviteNow.join(FLOATING)
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1])
    /* and a released Lab writing late changes nothing */
    inviteNow.set(owner, { invite: INVITE, following: true, join: first })
    expect(inviteNow.get().invite).toBe(FLOATING)
    inviteNow.release(other)
    expect(inviteNow.get().invite).toBe(INVITE)
    inviteNow.release(owner)
    expect(inviteNow.get().invite).toBeNull()
  })

  it('a waiting Lab going leaves the owner’s line alone, and is never drawn after it', () => {
    /* a second Lab mounted at once and unmounted while the first still draws: its release is its
       own leaving, not the line's — and what it last asked for must not outlive it */
    const other = {}
    const first = vi.fn()
    inviteNow.set(owner, { invite: INVITE, following: true, join: first })
    inviteNow.set(other, { invite: FLOATING, following: false, join: vi.fn() })
    inviteNow.release(other)
    expect(inviteNow.get()).toMatchObject({ invite: INVITE, following: true })
    inviteNow.join(INVITE)
    expect(first).toHaveBeenCalledTimes(1)
    inviteNow.release(owner)
    expect(inviteNow.get().invite).toBeNull()
  })
})
