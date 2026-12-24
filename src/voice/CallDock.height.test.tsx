// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * `--dock-h`, the call dock's height as everything that clears the dock reads it.
 *
 * ⚠️ IT WAS WATCHED BY ONE BOX AND READ FROM ANOTHER. CallDock published
 * `getBoundingClientRect().height` — the BORDER box, padding and border included — from a
 * ResizeObserver that watched the default box, the CONTENT box. A change to the dock's padding
 * or border above or below moves the first and not the second, so nothing fired and the token
 * kept the old height: measured with Playwright on a #dev-call, 150 px more padding below and
 * `--dock-h` still 87px at 1440 with the dock 237 px tall (85 of 235 at 820, 84 of 234 at 375;
 * OPEN-DECISIONS.md §32, 16 Dec 2026). A border all round was seen, but only because the dock's
 * width is set, so a wider border narrows its content. Every page's end, the chat's composer, a
 * match's corner, the snake games' chat, back to top and the corner pet are placed from that token.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT AND ITS ResizeObserver NEVER FIRES, so the observer here is a
 * model of the browser's: it remembers the size last reported for each target, in the box that
 * target was observed by (`content-box` unless asked), and calls back only when that size changes
 * — once on `observe` for a box that is not empty, as a browser does. The dock's own box is a
 * model too: its content, its padding and its border, and `getBoundingClientRect` answers with
 * all three, as a browser's does. The real dock is rendered; the session and its panels are
 * stand-ins.
 */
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
    peers: [{ id: 'p0', name: 'Bo', status: 'connected', speaking: false, relayed: false }],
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
vi.mock('../party/party', () => ({ routeIsPrivate: () => false }))
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ rpc: () => Promise.resolve({ data: [], error: null, status: 200 }) }),
}))
vi.mock('../lab/social/where', () => ({ useFriendsOnToys: () => [], useToyNames: () => null }))

const { CallDock } = await import('./CallDock')

/**
 * The dock as a browser lays it out. Its width is set (`min(92vw, 26rem)`) and every box on the
 * site is `box-sizing: border-box`, so the content box is what the padding and the border leave of
 * that width; its height is two rows of content plus 0.4rem of padding above and below (6.4 px at
 * a phone's root size) and a 1 px border — 85 px, a call of two at 820.
 */
const START = {
  width: 416,
  content: 70.2,
  padX: 9.6,
  padTop: 6.4,
  padBottom: 6.4,
  borderX: 1,
  borderTop: 1,
  borderBottom: 1,
}
const dock = { ...START }
const contentBox = () => [dock.width - 2 * dock.padX - 2 * dock.borderX, dock.content]
const borderBox = () => [
  dock.width,
  dock.content + dock.padTop + dock.padBottom + dock.borderTop + dock.borderBottom,
]

type Watch = { box: ResizeObserverBoxOptions; last: string }
/** a browser's ResizeObserver, as far as which changes it reports */
class ModelObserver {
  static live = new Set<ModelObserver>()
  watched = new Map<Element, Watch>()
  readonly callback: ResizeObserverCallback
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    ModelObserver.live.add(this)
  }
  observe(target: Element, options?: ResizeObserverOptions) {
    /* an observation starts from an empty box, so one with a size is reported once at the start */
    this.watched.set(target, { box: options?.box ?? 'content-box', last: '0x0' })
  }
  unobserve(target: Element) {
    this.watched.delete(target)
  }
  disconnect() {
    this.watched.clear()
    ModelObserver.live.delete(this)
  }
  /** what the browser does after a layout: report each target whose observed box changed size,
      in either direction */
  deliver() {
    for (const [target, w] of this.watched) {
      const size = (w.box === 'border-box' ? borderBox() : contentBox()).join('x')
      if (size === w.last) continue
      w.last = size
      this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
  }
}
/** a layout pass: every observer that would fire, fires */
const layout = () =>
  act(() => {
    for (const o of ModelObserver.live) o.deliver()
  })

const published = () => document.documentElement.style.getPropertyValue('--dock-h')

beforeEach(() => {
  Object.assign(dock, START)
  vi.stubGlobal('ResizeObserver', ModelObserver)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const [w, h] = this.classList.contains('call-dock') ? borderBox() : [0, 0]
    return { x: 0, y: 0, top: 0, left: 0, right: w, bottom: h, width: w, height: h } as DOMRect
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ModelObserver.live.clear()
})

describe('--dock-h, the height everything that clears the dock is placed from', () => {
  it('is the dock’s whole height in a call: content, padding and border', async () => {
    render(<CallDock />)
    await layout()
    expect(published()).toBe('85px')
  })

  it('follows the dock when it grows by a row', async () => {
    render(<CallDock />)
    await layout()
    dock.content += 38
    await layout()
    expect(published()).toBe('123px')
  })

  it('follows the dock when only its padding below changes', async () => {
    render(<CallDock />)
    await layout()
    /* the checker's own change: 150 px more padding, and not a pixel more content */
    dock.padBottom += 150
    await layout()
    expect(published()).toBe('235px')
  })

  it('follows the dock when only its border above and below changes', async () => {
    render(<CallDock />)
    await layout()
    dock.borderTop += 5
    dock.borderBottom += 5
    await layout()
    expect(published()).toBe('95px')
  })

  it('follows the dock when its border changes all round, narrowing its content', async () => {
    render(<CallDock />)
    await layout()
    dock.borderX += 5
    dock.borderTop += 5
    dock.borderBottom += 5
    await layout()
    expect(published()).toBe('95px')
  })
})
