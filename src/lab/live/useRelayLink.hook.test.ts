// @vitest-environment happy-dom
/**
 * useRelayLink, mounted: link.ts's machine wired to NetClient, against the relay double
 * (__fixtures__/labRelay.ts), which runs the real door's functions behind a stand-in WebSocket.
 * What is asked here is what link.test.ts cannot reach: that a socket is opened with the right
 * hello, that the dev call's `stub-who` goes after the welcome and only on the dev call, that the
 * outbox paces what goes and is emptied when its socket closes, that a body arrives with the
 * relay's stamp of who sent it, that a socket the link has left cannot mark the new one lost, and
 * that the sockets' times survive a reload.
 *
 * ⚠️ EACH TAB IS A renderHook, AND THE DOUBLE KNOWS WHOSE TAB IS ACTING (`relay.as`): a socket
 * belongs to the tab that made it, and its frames reach that tab with the tab's own identity
 * current, so `myPeerId` answers for the right tab. The identities differ in their first, middle
 * and last characters, and the codes in both ends.
 */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import labCallSrc from '../../dev/labCall.ts?raw'
import { LAB } from '../../../server/lib/labDoor.mjs'
import { FakeSocket, labRelay, type LabRelay } from './__fixtures__/labRelay'
import relayLinkSrc from './useRelayLink.ts?raw'
import { CONNECTED, REFUSED } from './liveWords'
import { lineOf } from './link'
import { TRIES_KEY, useRelayLink, type RelayLink } from './useRelayLink'
import { OUT_HZ, type Body } from './wire'

const world = vi.hoisted(() => ({
  relay: null as null | { current: string },
  /** the account each tab is signed in as */
  uid: (owner: string) => `${owner}-7c${owner.length}e`,
  owners: [] as string[],
}))
vi.mock('../../voice/voiceSession', () => ({
  myPeerId: () => (world.relay?.current ? world.uid(world.relay.current) : null),
}))
vi.mock('../social/friends', () => ({
  /* everybody on the dev call is everybody's friend */
  friendIdsNow: () =>
    new Set(world.owners.filter((o) => o !== world.relay?.current).map(world.uid)),
}))
vi.mock('../../finance/client', () => ({
  getSupabaseClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }),
}))

const G = 'fireworks'
const CODE_A = 'Hq2Lm8Rt4Vx6Zb1Nd3Pf5J'
const CODE_B = 'k0Ws9Ey7Gu5Ii3Ko1Mq2aB'

let relay: LabRelay
let uninstall: () => void

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] })
  vi.stubEnv('VITE_WS_URL', 'ws://relay.test')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  sessionStorage.clear()
  sessionStorage.setItem('dev_call', JSON.stringify({ id: 'x', name: 'x' }))
  relay = labRelay()
  world.relay = relay
  world.owners = ['ann', 'bo', 'cyrus']
  uninstall = relay.install()
})
afterEach(() => {
  cleanup()
  uninstall()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** `owner`'s tab with a live table on `code` */
function tab(owner: string, code: string | null = CODE_A) {
  const h = relay.as(owner, () =>
    renderHook(({ code }: { code: string | null }) => useRelayLink(code, G), {
      initialProps: { code },
    }),
  )
  const sockets = () => relay.made.filter((ws) => ws.owner === owner)
  return {
    h,
    get link(): RelayLink {
      return h.result.current
    },
    sockets,
    get ws() {
      return sockets().at(-1)!
    },
    rerender: (code: string | null) => relay.as(owner, () => h.rerender({ code })),
    unmount: () => relay.as(owner, () => h.unmount()),
    bodies: [] as { b: Body; from: string; uid: string }[],
    listen() {
      this.link.onBody((b, from, uid) => this.bodies.push({ b, from, uid }))
      return this
    },
  }
}
const run = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const snap = (k: number, s: unknown): Body => ({ v: 1, g: G, r: 4, t: 'snap', e: 2, k, s })
const input = (k: number): Body => ({ v: 1, g: G, r: 4, t: 'in', k, i: { tap: k } })
const ref: Body = { v: 1, g: G, r: 4, t: 'ref', said: 'claim', e: 2, by: 'ann-7c3e' }

describe('opening the link', () => {
  it('says hello to the table’s room, says who it is after the welcome on the dev call, and is let in', async () => {
    const ann = tab('ann')
    await run(20)
    expect(ann.sockets().length).toBe(1)
    expect(ann.ws.url).toBe('ws://relay.test')
    const id = relay.idOf(ann.ws)!
    expect(ann.ws.sent.map((f) => f.type)).toEqual(['hello', 'stub-who'])
    expect(ann.ws.sent[0]).toMatchObject({ room: 'lab:' + CODE_A })
    expect(ann.ws.sent[1]).toEqual({
      type: 'stub-who',
      uid: 'ann-7c3e',
      friends: ['bo-7c2e', 'cyrus-7c5e'],
    })
    /* the stub reads stub-who only in a Lab room: after the welcome, never at the socket's open */
    const order = relay.trace.filter((t) => t.includes(id))
    expect(order.slice(0, 3)).toEqual([`< ${id} hello`, `> ${id} welcome`, `< ${id} stub-who`])
    expect(ann.link.state.k).toBe('in')
    expect(ann.link.sock).toBe(id)
    expect(ann.link.said).toEqual({ words: CONNECTED, n: 1 })
  })

  it('never says stub-who off the dev call, so the door never lets that tab in', async () => {
    sessionStorage.removeItem('dev_call')
    const ann = tab('ann')
    await run(LAB.vouchMs + 50)
    expect(ann.sockets()[0].sent.map((f) => f.type)).toEqual(['hello'])
    expect(relay.trace.some((t) => t.endsWith('stub-who'))).toBe(false)
    /* the door's silent-socket timer refused it: members-only, which the link does not retry */
    expect(ann.link.state).toMatchObject({ k: 'refused', code: 'members-only' })
  })

  it('reads the dev call’s key where the dev call writes it', () => {
    expect(labCallSrc).toMatch(/const KEY = 'dev_call'\n/)
    expect(relayLinkSrc).toContain("sessionStorage.getItem('dev_call')")
    expect(relayLinkSrc).not.toMatch(/from '\.\.\/\.\.\/dev\//)
  })

  it('opens wss from an https page, and nothing at all with no relay to reach', async () => {
    ;(window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(
      'https://evancook.dev/#lab',
    )
    const ann = tab('ann')
    await run(20)
    expect(ann.ws.url).toBe('wss://relay.test')
    cleanup()
    vi.stubEnv('VITE_WS_URL', '')
    const bo = tab('bo')
    await run(80_000)
    expect(bo.sockets()).toEqual([])
    expect(bo.link.state).toEqual({ k: 'gave-up', why: 'unset' })
    expect(lineOf(bo.link.state, 0, false)?.buttons).toEqual(['alone'])
  })
})

describe('what goes over it', () => {
  it('hands on a body with the relay’s stamp of who sent it, never what it says of itself', async () => {
    const ann = tab('ann').listen()
    const bo = tab('bo').listen()
    await run(20)
    /* a claim naming Cyrus, sent by Ann's socket: the stamp is Ann's */
    bo.link.send({ ...ref, by: 'cyrus-7c5e' })
    await run(20)
    expect(ann.bodies).toEqual([
      { b: { ...ref, by: 'cyrus-7c5e' }, from: relay.idOf(bo.ws), uid: 'bo-7c2e' },
    ])
    expect(bo.bodies).toEqual([])
  })

  it('sends a body for one account to that account alone', async () => {
    const ann = tab('ann').listen()
    const bo = tab('bo').listen()
    const cy = tab('cyrus').listen()
    await run(20)
    ann.link.send(input(3), 'bo-7c2e')
    await run(20)
    expect(bo.bodies.map((x) => x.b)).toEqual([input(3)])
    expect(cy.bodies).toEqual([])
  })

  it('reaches nobody from one person alone with two tabs, as the relay forwards nothing', async () => {
    const one = tab('ann').listen()
    const two = tab('ann').listen()
    await run(20)
    one.link.send(snap(9, { score: 4 }))
    await run(20)
    expect(two.bodies).toEqual([])
    expect(relay.unheard.length).toBe(1)
  })

  it('sends a claim ahead of the inputs waiting, and no more than OUT_HZ inside any second', async () => {
    const ann = tab('ann')
    const bo = tab('bo').listen()
    await run(20)
    for (let k = 0; k < 3 * OUT_HZ; k++) ann.link.send(input(k + 11))
    await run(20)
    expect(bo.bodies.length).toBe(OUT_HZ)
    /* two seconds' worth still waiting, and then a claim */
    ann.link.send(ref)
    await run(1000)
    expect(bo.bodies[OUT_HZ].b).toEqual(ref)
    await run(5000)
    expect(bo.bodies.length).toBe(3 * OUT_HZ + 1)
    /* as the relay counts a second: a frame `now - t < 1000` ago is still in it */
    const times = relay.delivered.filter((d) => d.f.type === 'lab').map((d) => d.at)
    let most = 0
    for (const t of times) most = Math.max(most, times.filter((u) => u <= t && t - u < 1000).length)
    expect(most).toBe(OUT_HZ)
  })

  it('collapses snapshots waiting to the latest', async () => {
    const ann = tab('ann')
    const bo = tab('bo').listen()
    await run(20)
    for (let k = 0; k < OUT_HZ; k++) ann.link.send(input(k + 1))
    for (let k = 0; k < 5; k++) ann.link.send(snap(40 + k, { left: k }))
    await run(1100)
    expect(bo.bodies.filter((x) => x.b.t === 'snap').map((x) => x.b)).toEqual([
      snap(44, { left: 4 }),
    ])
  })

  it('refuses a body over the relay’s bytes, and sends nothing for it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ann = tab('ann')
    const bo = tab('bo').listen()
    await run(20)
    ann.link.send(snap(5, '😀'.repeat(1100)))
    await run(20)
    expect(bo.bodies).toEqual([])
    expect(ann.ws.sent.filter((f) => f.type === 'lab')).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('takes a later version of the Lab as a refusal to reload', async () => {
    const ann = tab('ann')
    const bo = tab('bo')
    await run(20)
    bo.ws.send(JSON.stringify({ type: 'lab', d: JSON.stringify({ v: 2, g: G, t: 'deal' }) }))
    await run(20)
    expect(ann.link.state).toMatchObject({ k: 'refused', code: 'version' })
    expect(lineOf(ann.link.state, 0, false)).toEqual({
      words: REFUSED.version,
      buttons: ['reload'],
    })
  })
})

describe('losing it, and leaving it', () => {
  it('sends nothing that was waiting for a socket that closed, on the next one', async () => {
    const ann = tab('ann')
    const bo = tab('bo').listen()
    await run(20)
    for (let k = 0; k < 2 * OUT_HZ; k++) ann.link.send(input(k + 1))
    await run(20)
    const first = ann.ws
    expect(first.sent.filter((f) => f.type === 'lab').length).toBe(OUT_HZ)
    relay.kill()
    await run(20)
    expect(ann.link.state.k).toBe('lost')
    await run(1500)
    expect(ann.sockets().length).toBe(2)
    expect(ann.link.state.k).toBe('in')
    await run(5000)
    expect(ann.ws).not.toBe(first)
    expect(ann.ws.sent.filter((f) => f.type === 'lab')).toEqual([])
    expect(bo.bodies.length).toBe(OUT_HZ)
    /* what the new socket is given to say is all it says: the twenty left waiting are gone */
    ann.link.send(input(500))
    await run(5000)
    expect(ann.ws.sent.filter((f) => f.type === 'lab').length).toBe(1)
    expect(bo.bodies.map((x) => x.b).slice(OUT_HZ)).toEqual([input(500)])
    /* and nothing queues while no socket is in */
    relay.kill()
    await run(20)
    ann.link.send(input(99))
    await run(1500)
    expect(ann.link.state.k).toBe('in')
    ann.link.send(input(501))
    await run(100)
    expect(ann.ws.sent.filter((f) => f.type === 'lab').map((f) => f.d)).toEqual([
      JSON.stringify(input(501)),
    ])
  })

  it('closes the socket the moment an error arrives, with the relay’s close never coming', async () => {
    relay.eatClose(true)
    const ann = tab('ann')
    await run(20)
    const ws = ann.ws
    relay.refuse(relay.idOf(ws)!, 'lab-full')
    await run(1)
    expect(ws.readyState).toBeGreaterThanOrEqual(FakeSocket.CLOSING)
    expect(ann.link.state).toMatchObject({ k: 'refused', code: 'lab-full' })
  })

  it('lets no late close from the last socket mark the next one lost', async () => {
    const ann = tab('ann')
    await run(20)
    const first = ann.ws
    ann.rerender(CODE_B)
    /* the old socket's close arrives after the new one has opened */
    expect(first.readyState).toBe(FakeSocket.CLOSING)
    await run(20)
    expect(first.readyState).toBe(FakeSocket.CLOSED)
    expect(ann.sockets().length).toBe(2)
    expect(ann.ws.sent[0]).toMatchObject({ room: 'lab:' + CODE_B })
    expect(ann.link.state.k).toBe('in')
  })

  it('closes the socket in the same turn as the toy goes, and when the page goes', async () => {
    const ann = tab('ann')
    await run(20)
    const ws = ann.ws
    ann.unmount()
    expect(ws.readyState).toBe(FakeSocket.CLOSING)
    const bo = tab('bo')
    await run(20)
    act(() => void window.dispatchEvent(new Event('pagehide')))
    expect(bo.ws.readyState).toBe(FakeSocket.CLOSING)
    expect(bo.link.state.k).toBe('off')
    /* restored from the back-forward cache: open again */
    relay.as('bo', () =>
      act(
        () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })),
      ),
    )
    await run(20)
    expect(bo.sockets().length).toBe(2)
    expect(bo.link.state.k).toBe('in')
  })

  it('counts the sockets its last page opened, after a reload, and keeps only their times', async () => {
    const ann = tab('ann')
    await run(20)
    const raw = sessionStorage.getItem(TRIES_KEY)!
    expect(raw).not.toContain(CODE_A)
    expect(JSON.parse(raw)).toEqual([expect.any(Number)])
    ann.unmount()
    /* the page before it had opened five more in the last half minute */
    const now = performance.timeOrigin + performance.now()
    const six = [
      ...(JSON.parse(raw) as number[]),
      ...[25, 20, 15, 10, 5].map((s) => now - s * 1000),
    ]
    sessionStorage.setItem(TRIES_KEY, JSON.stringify(six))
    const again = tab('ann')
    await run(20)
    expect(again.sockets().length).toBe(1)
    expect(again.link.state).toMatchObject({ k: 'due', since: null })
    expect(lineOf(again.link.state, performance.now(), false)?.words).toBe(REFUSED['rate-limited'])
    const oldest = Math.min(...six)
    await run(oldest + 60_000 - (performance.timeOrigin + performance.now()) - 30)
    expect(again.sockets().length).toBe(1)
    await run(60)
    expect(again.sockets().length).toBe(2)
  })
})
