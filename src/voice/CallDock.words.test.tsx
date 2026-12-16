// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { VoicePeer } from './voiceSession'

/**
 * What the call dock's headcount and its ⚠ say to somebody holding a phone.
 *
 * ⚠️ BOTH WERE EXPLAINED ONLY BY A TOOLTIP, AND A PHONE HAS NO TOOLTIPS (CLAUDE.md §6; Evan's
 * queue, docs/OPEN-DECISIONS.md §32). `👥 6` was an emoji and a number, named by its glyph, with
 * "Who's in this call" in its `title` — so mobileAudit listed it as wordless. From seven on the
 * call a `⚠ 7 in call` chip appeared beside it, and why it was showing — everybody sends their
 * voice to everybody, so a big call can get choppy — was in the chip's `title` and nowhere else.
 * The chip was a span, so a thumb on it did nothing at all.
 *
 * A word on the dock would cost a row: its second row had 21 px left at 375 with nobody sharing,
 * and 13 at 1440 with three sharing (measured 16 Dec 2026). So the button keeps its face, takes a
 * fixed name, and what it opens says it in words: the roster's head is the headcount, and in a big
 * call the reason is the roster's first line. The ⚠ is that button's face in a big call, so the
 * thing that warns is the thing you tap to find out why — and the headcount is said once.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so "no extra row" is not asked here; it was measured with
 * Playwright on a #dev-call (OPEN-DECISIONS.md §32, 16 Dec). The real roster is rendered; the
 * session, its chat, the other panels and the backend are stand-ins.
 */
const call = vi.hoisted(() => ({ peers: [] as VoicePeer[], crowded: false }))
vi.mock('./voiceSession', () => ({
  onParty: () => () => {},
  sendParty: () => {},
  voiceSession: { subscribe: () => () => {}, getState: () => ({ inCall: true }) },
  partyMeter: () => null,
}))
vi.mock('./useVoiceSession', () => ({
  useVoiceSession: () => ({
    inCall: true,
    roomId: 'r1',
    roomName: 'Game night',
    roomKind: 'circuit',
    peers: call.peers,
    muted: false,
    leave() {},
    toggleMute() {},
    peerVolume: {},
    setMaster() {},
    usesWebAudio: () => true,
    sharing: false,
    shareError: null,
    shareMode: 'motion',
    crowded: call.crowded,
    startShare: async () => {},
    stopShare() {},
    setShareMode: async () => {},
  }),
}))
vi.mock('./useCallMessages', () => ({
  useCallMessages: () => ({ unseen: 0, msgs: [], inRoom: true, err: null, songs: [] }),
}))
vi.mock('./MicSettings', () => ({ MicSettings: () => null }))
vi.mock('./CallChat', () => ({ CallChat: () => null }))
vi.mock('../party/party', () => ({ routeIsPrivate: () => false }))
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ rpc: () => Promise.resolve({ data: [], error: null, status: 200 }) }),
}))
vi.mock('../lab/social/where', () => ({ useFriendsOnToys: () => [], useToyNames: () => null }))

const { CallDock } = await import('./CallDock')

const NAMES = ['Bo', 'Cy', 'Dee', 'Eve', 'Fin', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lu']
/** a call of `n`, you included, as voiceSession counts it: crowded past CALL_SOFT_LIMIT, six */
function inCall(n: number) {
  call.peers = NAMES.slice(0, n - 1).map(
    (name, i) =>
      ({ id: `p${i}`, name, status: 'connected', speaking: false, relayed: false }) as VoicePeer,
  )
  call.crowded = n > 6
}
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })
afterEach(cleanup)

const dock = () => document.querySelector('.call-dock') as HTMLElement
const NAME = "Who's in this call"
const opener = () => screen.getByRole('button', { name: NAME })
/** the same button found by what it shows rather than by its name, so a test of what it opens
    does not stand or fall with the name */
const headcount = () =>
  within(dock())
    .getAllByRole('button')
    .find((b) => /^(👥|⚠) \d+\b/.test(words(b)))!
const roster = () => screen.queryByRole('dialog', { name: "Who's in the call" })
/** what a person can read: the page's words, which a `title` is not one of */
const words = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()
const REASON = /Everyone sends their voice to everyone, so each person is handling (\d+) streams/

describe('👥 N, in a call of six', () => {
  it('has a name in words of its own, not its glyph and a tooltip', () => {
    inCall(6)
    render(<CallDock />)
    /* found by its accessible name, which was "👥 6" — the glyph read aloud, and the count */
    const b = opener()
    expect(words(b)).toBe('👥 6')
    /* mobileAudit's wordless rule (needsAName) is no word, a title, and no aria-label; its own
       tests call the aria-label the fix, and the probe runs the real sweep on the dock */
    expect(b.getAttribute('aria-label')).toBe(NAME)
  })

  it('still tells a screen reader the count, as the description of its fixed name', () => {
    /* the name no longer carries the 6, so the title — read as the description when there is an
       aria-label, and a mouse's tooltip — does */
    inCall(6)
    render(<CallDock />)
    expect(opener().getAttribute('title')).toBe('6 in this call')
    cleanup()
    inCall(12)
    render(<CallDock />)
    expect(opener().getAttribute('title')).toMatch(/^12 in this call\. Everyone sends their voice/)
  })

  it('opens a roster that says, in words, what the 6 is', async () => {
    inCall(6)
    render(<CallDock />)
    fireEvent.click(headcount())
    await settle()
    const head = roster()!.querySelector('.callroster-head')!
    expect(words(head)).toMatch(/^6 in this call\b/)
    /* the number on the button is the number of rows a person can count, you first */
    expect(within(roster()!).getAllByRole('listitem')).toHaveLength(6)
    /* and nothing warns about a call of six */
    expect(words(roster()!)).not.toMatch(REASON)
    expect(words(dock())).not.toContain('⚠')
  })
})

describe('the ⚠ in a call of twelve', () => {
  it('is something a thumb can press, and pressing it says why, in words', async () => {
    inCall(12)
    render(<CallDock />)
    const warn = within(dock())
      .getAllByRole('button')
      .filter((b) => words(b).includes('⚠'))
    expect(warn).toHaveLength(1)
    expect(words(warn[0])).toBe('⚠ 12 in call')
    expect(words(document.body)).not.toMatch(REASON)
    fireEvent.click(warn[0])
    await settle()
    expect(warn[0].getAttribute('aria-expanded')).toBe('true')
    /* in the page's text, where a phone shows it — not in an attribute only a mouse can read */
    expect(REASON.exec(words(roster()!))?.[1]).toBe('11')
    expect(words(roster()!.querySelector('.callroster-head')!)).toMatch(/^12 in this call\b/)
  })

  it('says the headcount once: the warning is the roster button, not a chip beside it', () => {
    inCall(12)
    render(<CallDock />)
    /* the dock's own words, panels shut: the 12 was the chip's and the button's, side by side */
    expect(words(dock()).match(/\b12\b/g)).toHaveLength(1)
    expect(opener().getAttribute('aria-label')).toBe(NAME)
  })
})

describe('one name, whatever the call', () => {
  it('is the same button at six and at twelve, open or shut; expanded says which', () => {
    inCall(6)
    const { rerender } = render(<CallDock />)
    expect(opener().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(opener())
    expect(opener().getAttribute('aria-expanded')).toBe('true')
    /* the same button object, renamed by nothing, as the call grows past six */
    const before = opener()
    inCall(12)
    rerender(<CallDock />)
    expect(opener()).toBe(before)
    expect(opener().getAttribute('aria-expanded')).toBe('true')
    /* a panel opener: expanded, never pressed (💬, ⚙ and Follow are the same) */
    expect(opener().hasAttribute('aria-pressed')).toBe(false)
  })
})
