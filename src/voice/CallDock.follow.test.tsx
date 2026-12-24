// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PartyEnvelope } from './voiceSession'

/**
 * The call dock's 👁 Follow, as many people share.
 *
 * ⚠️ ONE BUTTON A SHARER WAS A ROW A SHARER. The dock is two rows since #546 — the call's name
 * and the volume, then the controls — and a 👁 for each person sharing a window took the controls
 * onto a third row, a fourth and a fifth: 197 px tall at 375 with eleven of twelve sharing.
 * Evan, 11 Dec 2026 (docs/OPEN-DECISIONS.md §32): with more than two sharing, the per-person
 * buttons collapse into one "Follow…" menu so the dock stays two rows; two or fewer keep their own.
 * Two rows is what it gets at 820 and 1440; a phone's dock is three rows from the first sharer, so
 * there it stays at three however many share. The opener reads "👁 Follow" (see CallDock.tsx).
 *
 * The real shared.ts store is fed the call's own `win` offers, as voiceSession hands them over;
 * the session, its chat and the other two panels' contents are stand-ins.
 */
const heard = vi.hoisted(() => new Set<(m: PartyEnvelope) => void>())
vi.mock('./voiceSession', () => ({
  onParty: (fn: (m: PartyEnvelope) => void) => (heard.add(fn), () => heard.delete(fn)),
  sendParty: () => {},
  /* as voiceSession's state always is: a roster, which shared.ts reads for who has left */
  voiceSession: { subscribe: () => () => {}, getState: () => ({ inCall: true, peers: [] }) },
}))
vi.mock('./useVoiceSession', () => ({
  useVoiceSession: () => ({
    inCall: true,
    roomId: 'r1',
    roomName: 'Game night',
    roomKind: 'circuit',
    peers: [],
    muted: false,
    leave() {},
    toggleMute() {},
    peerVolume: {},
    setMaster() {},
    usesWebAudio: () => true,
    sharing: false,
    shareError: null,
    shareMode: 'motion',
    crowded: false,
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
vi.mock('./CallRoster', () => ({ CallRoster: () => null }))
vi.mock('../party/party', () => ({ routeIsPrivate: () => false }))

const { CallDock } = await import('./CallDock')
const { shared } = await import('../party/shared')

let stop: () => void = () => {}
beforeEach(() => {
  stop = shared.start()
})
afterEach(() => {
  cleanup()
  /* start()'s own teardown empties the offers; a standing follow is the dock's to clear */
  for (const p of shared.getState().followingAll) shared.unfollowAll(p)
  stop()
})

/** a window offered on the call, as somebody's browser announces it */
const offer = (from: string, name: string, id = 'visualizer') =>
  act(() => heard.forEach((fn) => fn({ from, name, kind: 'win', body: { act: 'offer', id } })))
const drop = (from: string, id = 'visualizer') =>
  act(() => heard.forEach((fn) => fn({ from, name: '', kind: 'win', body: { act: 'drop', id } })))

const PEOPLE = [
  ['p-bo', 'Bo Smith'],
  ['p-cy', 'Cy Jones'],
  ['p-dee', 'Dee Park'],
  ['p-eve', 'Eve Lin'],
  ['p-fin', 'Fin Hale'],
] as const
const sharing = (n: number) => PEOPLE.slice(0, n).forEach(([id, name]) => void offer(id, name))

const dock = () => document.querySelector('.call-dock') as HTMLElement
/** the controls on the dock itself, not inside one of its panels */
const onDock = (name: RegExp | string) =>
  within(dock())
    .queryAllByRole('button', { name })
    .filter((b) => !b.closest('[role=dialog]'))
const opener = () => screen.getByRole('button', { name: 'Follow someone sharing' })
const menu = () => screen.queryByRole('dialog', { name: 'Follow someone sharing' })

describe('two sharing or fewer', () => {
  it('keeps a 👁 for each of them on the dock, and no menu', () => {
    sharing(2)
    render(<CallDock />)
    expect(onDock(/^Follow /).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Follow Bo',
      'Follow Cy',
    ])
    expect(screen.queryByRole('button', { name: 'Follow someone sharing' })).toBeNull()
    fireEvent.click(onDock('Follow Bo')[0])
    expect(shared.getState().followingAll).toEqual(['p-bo'])
    expect(onDock('Follow Bo')[0].getAttribute('aria-pressed')).toBe('true')
  })
})

describe('three sharing or more', () => {
  it('puts one Follow opener on the dock in place of a 👁 each', () => {
    sharing(3)
    render(<CallDock />)
    expect(onDock(/^Follow /).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Follow someone sharing',
    ])
    /* it opens a panel, as 👥, 💬 and ⚙ do: expanded, never pressed */
    expect(opener().getAttribute('aria-expanded')).toBe('false')
    expect(opener().hasAttribute('aria-pressed')).toBe(false)
    expect(menu()).toBeNull()
  })

  it('and five, whose names are all in the menu and none on the dock', () => {
    sharing(5)
    render(<CallDock />)
    expect(onDock(/^Follow /)).toHaveLength(1)
    fireEvent.click(opener())
    const names = within(menu()!)
      .getAllByRole('button', { name: /^Follow / })
      .map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual(['Follow Bo', 'Follow Cy', 'Follow Dee', 'Follow Eve', 'Follow Fin'])
  })

  it('names each sharer and how many windows they have open, in words', () => {
    sharing(3)
    void offer('p-bo', 'Bo Smith', 'instrument')
    render(<CallDock />)
    fireEvent.click(opener())
    const rows = within(menu()!).getAllByRole('listitem')
    /* a title is not on a phone: what the row says is what a thumb gets */
    expect(rows.map((r) => r.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '👁 Bo2 windows open',
      '👁 Cy1 window open',
      '👁 Dee1 window open',
    ])
  })

  it('follows and stops following from the menu, and the opener says whether you follow anyone', () => {
    sharing(3)
    render(<CallDock />)
    expect(opener().className).not.toMatch(/\bis-on\b/)
    expect(opener().textContent).toContain('👁')
    fireEvent.click(opener())
    const cy = within(menu()!).getByRole('button', { name: 'Follow Cy' })
    expect(cy.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(cy)
    expect(shared.getState().followingAll).toEqual(['p-cy'])
    expect(
      within(menu()!).getByRole('button', { name: 'Follow Cy' }).getAttribute('aria-pressed'),
    ).toBe('true')
    /* the eyes open at once; the menu stays open after a choice, so a second is one press away */
    expect(opener().textContent).toContain('👀')
    expect(menu()).not.toBeNull()
    /* and shut, it is lit — as an opener is lit only while its panel shows, without a title */
    fireEvent.click(opener())
    expect(menu()).toBeNull()
    expect(opener().className).toMatch(/\bis-on\b/)
    expect(opener().textContent).toContain('👀')
    fireEvent.click(opener())
    fireEvent.click(within(menu()!).getByRole('button', { name: 'Follow Cy' }))
    expect(shared.getState().followingAll).toEqual([])
    expect(opener().textContent).toContain('👁')
    fireEvent.click(opener())
    expect(opener().className).not.toMatch(/\bis-on\b/)
  })

  it('stays dark for a standing follow of somebody who is not sharing now', () => {
    /* followingAll keeps the answer past a person's last window; the menu cannot show them */
    shared.followAll('p-gone')
    sharing(3)
    render(<CallDock />)
    expect(opener().className).not.toMatch(/\bis-on\b/)
    expect(opener().textContent).toContain('👁')
  })

  it('is one of the dock’s panels: opening it closes the others, and theirs close it', () => {
    sharing(3)
    render(<CallDock />)
    fireEvent.click(screen.getByRole('button', { name: 'Microphone settings' }))
    expect(screen.queryByRole('dialog', { name: 'Microphone settings' })).not.toBeNull()
    fireEvent.click(opener())
    expect(screen.queryByRole('dialog', { name: 'Microphone settings' })).toBeNull()
    expect(menu()).not.toBeNull()
    expect(opener().getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Microphone settings' }))
    expect(menu()).toBeNull()
    expect(opener().getAttribute('aria-expanded')).toBe('false')
    /* and it is a toggle, and its ✕ closes it */
    fireEvent.click(opener())
    fireEvent.click(opener())
    expect(menu()).toBeNull()
    fireEvent.click(opener())
    fireEvent.click(within(menu()!).getByRole('button', { name: 'Close' }))
    expect(menu()).toBeNull()
  })

  it('closes when the sharers drop to two, and does not come back by itself at three', () => {
    sharing(3)
    render(<CallDock />)
    fireEvent.click(opener())
    expect(menu()).not.toBeNull()
    drop('p-dee')
    expect(menu()).toBeNull()
    expect(onDock(/^Follow /).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Follow Bo',
      'Follow Cy',
    ])
    void offer('p-dee', 'Dee Park')
    expect(menu()).toBeNull()
    expect(opener().getAttribute('aria-expanded')).toBe('false')
  })
})
