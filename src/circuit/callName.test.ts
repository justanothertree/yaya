import { describe, expect, it } from 'vitest'
import {
  LOUNGE_ID_PENDING,
  LOUNGE_NAME_PENDING,
  loungeIdRead,
  type LoungeId,
  type LoungeName,
} from './loungeName'
import {
  callIdFor,
  callNameFor,
  heldBecause,
  presenceKeyInCall,
  presenceNameInCall,
} from './callName'

/**
 * Who a call announces you as.
 *
 * ⚠️ THE LOUNGE CALL WAS THE LEAK LEFT AFTER THE ALIAS FIX. The Lounge strip stopped carrying a
 * member's real name, but a call in the Lounge still did, two ways: Chat handed VoiceBar the real
 * name, which voice sends to everybody in the call in its hello and here; and App's voice presence
 * tracked the FULL real name for the call's room, which every Lounge member's room list and bell
 * show as "In the call: …" (found in review, 28 Nov 2026).
 */
const REAL = 'Evan Cook'
const known = (name: string | null): LoungeName => ({ status: 'known', name })

describe('the name a call joins with', () => {
  it('in the Lounge it is the Lounge name, never the real one', () => {
    expect(callNameFor('lounge', known('Moth'), REAL)).toBe('Moth')
  })

  it('in the Lounge, with the Lounge name not yet known or failed to load, there is no name — no call', () => {
    expect(callNameFor('lounge', LOUNGE_NAME_PENDING, REAL)).toBeNull()
    expect(callNameFor('lounge', { status: 'failed' }, REAL)).toBeNull()
  })

  it('everywhere else it is your usual name, as before', () => {
    expect(callNameFor('dm', LOUNGE_NAME_PENDING, REAL)).toBe(REAL)
    expect(callNameFor('circuit', known('Moth'), REAL)).toBe(REAL)
    expect(callNameFor(undefined, { status: 'failed' }, REAL)).toBe(REAL)
  })

  /* ⚠️ found in review: Chat held the WHOLE call bar on the real name's read — the live strip with
     Leave in it, and a Lounge call that never says that name. The name is held here instead, only
     where it is the name a call announces. */
  it('holds a call in a room that announces the real name, while that name is not known', () => {
    expect(callNameFor('dm', LOUNGE_NAME_PENDING, null)).toBeNull()
    expect(callNameFor('circuit', known('Moth'), null)).toBeNull()
  })

  it('does not hold a Lounge call on the real name, which the Lounge never hears', () => {
    expect(callNameFor('lounge', known('Moth'), null)).toBe('Moth')
  })
})

describe('the name presence carries for the room a call is in', () => {
  it('is the name the call joined with — the Lounge name in the Lounge', () => {
    expect(presenceNameInCall({ inCall: true, myName: 'Moth' }, REAL)).toBe('Moth')
  })

  it('is your usual name when there is no call', () => {
    expect(presenceNameInCall({ inCall: false, myName: null }, REAL)).toBe(REAL)
  })
})

/**
 * Who a call and its presence say you ARE — the half the alias fixes above left standing.
 *
 * ⚠️ A NAME IS NOT THE ONLY THING A CHANNEL SHOWS. Lounge presence was keyed by the account id
 * (`presence: { key: myId }`), and a presence key is visible to everybody on the channel; the
 * Lounge call stamped every hello, offer and ice with `from: <account id>` beside the alias. So any
 * member could read the account behind an alias out of presenceState() (Evan, 29 Nov 2026: "Key
 * Lounge presence by a server-issued opaque id, so an alias can't be linked back to an account").
 */
const ACCOUNT = '6f1c2b1e-0000-4000-a000-0000000000aa'
const ISSUED = '9d0e4a77-0000-4000-b000-0000000000bb'
const issued = (id: string | null): LoungeId => ({ status: 'known', id })

describe('the id a call is in as', () => {
  it('in the Lounge it is the id the server issued, never the account id', () => {
    expect(callIdFor('lounge', issued(ISSUED), ACCOUNT)).toBe(ISSUED)
  })

  it('in the Lounge, with that id pending, failed or never issued, there is no id — no call', () => {
    expect(callIdFor('lounge', LOUNGE_ID_PENDING, ACCOUNT)).toBeNull()
    expect(callIdFor('lounge', { status: 'failed' }, ACCOUNT)).toBeNull()
    expect(callIdFor('lounge', issued(null), ACCOUNT)).toBeNull()
  })

  it('everywhere else it is the account id, as before — those rooms know who you are', () => {
    expect(callIdFor('dm', issued(ISSUED), ACCOUNT)).toBe(ACCOUNT)
    expect(callIdFor('circuit', LOUNGE_ID_PENDING, ACCOUNT)).toBe(ACCOUNT)
    expect(callIdFor(undefined, { status: 'failed' }, ACCOUNT)).toBe(ACCOUNT)
  })
})

describe('the key voice presence carries for the room a call is in', () => {
  it('is the id the call joined with — the issued one in a Lounge call', () => {
    expect(presenceKeyInCall({ inCall: true, myId: ISSUED }, ACCOUNT)).toBe(ISSUED)
  })

  it('is the account id with no call, when nothing is tracked under it', () => {
    expect(presenceKeyInCall({ inCall: false, myId: null }, ACCOUNT)).toBe(ACCOUNT)
  })

  it('nothing a Lounge call is keyed by, or stamps on what it sends, is the account id', () => {
    /* the world's question, asked of the whole chain: join with what Chat hands VoiceBar, then
       key presence with what App derives from the call that joined */
    const joined = callIdFor('lounge', issued(ISSUED), ACCOUNT)
    const key = presenceKeyInCall({ inCall: true, myId: joined }, ACCOUNT)
    expect([joined, key]).not.toContain(ACCOUNT)
  })
})

describe('reading the issued id', () => {
  it('an answer is the id', () => {
    expect(loungeIdRead({ data: ISSUED, error: null })).toEqual(issued(ISSUED))
  })

  it('no id, because there is no Lounge name to be present as, is an answer too', () => {
    expect(loungeIdRead({ data: null, error: null })).toEqual(issued(null))
  })

  it('an error is a failure, never an id — and never the account id standing in for one', () => {
    expect(loungeIdRead({ data: null, error: { message: 'offline' } })).toEqual({
      status: 'failed',
    })
  })

  it('an answer that is not an id is a failure rather than something to key presence with', () => {
    expect(loungeIdRead({ data: 42, error: null })).toEqual({ status: 'failed' })
    expect(loungeIdRead({ data: '', error: null })).toEqual({ status: 'failed' })
  })
})

/* ⚠️ found in the third review: the held Call's reason was written when only the Lounge could hold
   one, and Chat now holds a DM's on the real name too — which the old words called "your Lounge
   name" */
describe('heldBecause — why a Call is held, in the room it is held in', () => {
  it('says nothing when the call can go', () => {
    expect(heldBecause('dm', 'Ada', 'me-1')).toBeNull()
    expect(heldBecause('lounge', 'Moth', 'pid-1')).toBeNull()
  })

  it('names the Lounge only in the Lounge', () => {
    expect(heldBecause('lounge', null, 'pid-1')).toBe('Your Lounge name has not loaded yet')
    expect(heldBecause('lounge', 'Moth', null)).toBe('Your Lounge name has not loaded yet')
  })

  it('names your own name everywhere else', () => {
    expect(heldBecause('dm', null, 'me-1')).toBe('Your name has not loaded yet')
    expect(heldBecause('circuit', null, 'me-1')).toBe('Your name has not loaded yet')
    expect(heldBecause(undefined, null, 'me-1')).toBe('Your name has not loaded yet')
  })
})
