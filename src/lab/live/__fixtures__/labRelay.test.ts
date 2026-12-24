import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LAB } from '../../../../server/lib/labDoor.mjs'
import { FakeSocket, labRelay, type LabRelay } from './labRelay'

/**
 * The relay double's own tests (CLAUDE.md §2: "a faithful double is the hard part, and an
 * unfaithful one looks exactly like a product bug"). Each asks it something the real relay
 * answers in a way referee.test.ts's simpler double does not: one account's two sockets, a frame
 * reaching only its sender's own tabs, a `to` naming nobody, and the windows. Driven with raw
 * sockets, so nothing here depends on the client under test.
 */

const ROOM = 'lab:Zz9yX8wV7uT6sR5qP4oN3m'
let relay: LabRelay
let uninstall: () => void

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] })
  relay = labRelay()
  uninstall = relay.install()
})
afterEach(() => {
  uninstall()
  vi.useRealTimers()
})

type Tab = { ws: FakeSocket; heard: Record<string, unknown>[]; closed: boolean }

/**
 * A socket opened by `owner`'s tab, said hello to the room, and signed in as `uid`: with a token
 * (everybody a friend of everybody), or, given `friends`, the dev call's way with that list
 */
async function knock(owner: string, uid: string, friends?: string[]): Promise<Tab> {
  const t: Tab = {
    ws: relay.as(owner, () => new FakeSocket('ws://relay.test')),
    heard: [],
    closed: false,
  }
  t.ws.onmessage = (ev) => t.heard.push(JSON.parse(ev.data) as Record<string, unknown>)
  t.ws.onclose = () => (t.closed = true)
  await vi.advanceTimersByTimeAsync(1)
  t.ws.send(JSON.stringify({ type: 'hello', room: ROOM, clientId: owner }))
  await vi.advanceTimersByTimeAsync(1)
  t.ws.send(
    JSON.stringify(
      friends ? { type: 'stub-who', uid, friends } : { type: 'auth', token: `token:${uid}` },
    ),
  )
  await vi.advanceTimersByTimeAsync(5)
  return t
}
const say = (t: Tab, d: string, to?: string) =>
  t.ws.send(JSON.stringify(to === undefined ? { type: 'lab', d } : { type: 'lab', d, to }))
const labs = (t: Tab) => t.heard.filter((f) => f.type === 'lab')

describe('the relay double', () => {
  it('welcomes, lets in, and tells the room who came and went, in the relay’s own frames', async () => {
    const ann = await knock('ann', 'ann-41c7', ['bo-9e02'])
    const bo = await knock('bo', 'bo-9e02', ['ann-41c7'])
    const annId = (ann.heard[0] as { id: string }).id
    const boId = (bo.heard[0] as { id: string }).id
    expect(ann.heard.slice(0, 2)).toEqual([
      { type: 'welcome', id: annId },
      { type: 'labin', who: [] },
    ])
    expect(bo.heard.slice(0, 2)).toEqual([
      { type: 'welcome', id: boId },
      { type: 'labin', who: [{ from: annId, uid: 'ann-41c7' }] },
    ])
    expect(ann.heard[2]).toEqual({ type: 'lab-here', from: boId, uid: 'bo-9e02' })
    bo.ws.close()
    await vi.advanceTimersByTimeAsync(5)
    expect(ann.heard.at(-1)).toEqual({ type: 'lab-gone', from: boId })
    /* and the ids are not handed out in the order the sockets came */
    const ids = []
    for (let i = 0; i < 5; i++)
      ids.push(((await knock(`t${i}`, 'ann-41c7')).heard[0] as { id: string }).id)
    expect([...ids].sort()).not.toEqual(ids)
  })

  it('refuses a stranger at the door, and closes them', async () => {
    await knock('ann', 'ann-41c7', ['bo-9e02'])
    const eve = await knock('eve', 'eve-7d31', ['ann-41c7'])
    expect(eve.heard.at(-1)).toMatchObject({ type: 'error', code: 'not-friends' })
    expect(eve.closed).toBe(true)
  })

  it('delivers nothing that reaches only its sender’s own tabs, and charges it nothing', async () => {
    const one = await knock('ann', 'ann-41c7')
    const two = await knock('ann', 'ann-41c7')
    say(one, 'to myself')
    await vi.advanceTimersByTimeAsync(5)
    expect(labs(two)).toEqual([])
    expect(relay.forwarded).toBe(0)
    expect(relay.unheard.length).toBe(1)
    /* with another account in the room, it reaches them, and the sender's other tab too */
    const bo = await knock('bo', 'bo-9e02')
    say(one, 'to the room')
    await vi.advanceTimersByTimeAsync(5)
    const from = (one.heard[0] as { id: string }).id
    expect(labs(bo)).toEqual([{ type: 'lab', from, uid: 'ann-41c7', d: 'to the room' }])
    expect(labs(two)).toEqual([{ type: 'lab', from, uid: 'ann-41c7', d: 'to the room' }])
  })

  it('refuses a whole frame whose `to` names nobody in the room, and sends one with `to` to that account alone', async () => {
    const ann = await knock('ann', 'ann-41c7')
    const bo = await knock('bo', 'bo-9e02')
    const cy = await knock('cy', 'cy-50aa')
    say(ann, 'for nobody', 'eve-7d31')
    say(ann, 'for Bo', 'bo-9e02')
    await vi.advanceTimersByTimeAsync(5)
    expect(relay.refusedFrames.length).toBe(1)
    expect(labs(bo).map((f) => f.d)).toEqual(['for Bo'])
    expect(labs(cy)).toEqual([])
  })

  it('drops past the room’s window without a word, as the relay does', async () => {
    const tabs = []
    for (const who of ['a1', 'b2', 'c3']) tabs.push(await knock(who, `${who}-uid`))
    /* three senders, each under its own windows, together over the room's */
    for (let i = 0; i < 45; i++) for (const t of tabs) say(t, `f${i}`)
    await vi.advanceTimersByTimeAsync(5)
    expect(relay.forwarded).toBe(LAB.roomHz)
    expect(relay.overWindow.length).toBe(45 * 3 - LAB.roomHz)
    await vi.advanceTimersByTimeAsync(1000)
    say(tabs[0], 'a second later')
    await vi.advanceTimersByTimeAsync(5)
    expect(relay.forwarded).toBe(LAB.roomHz + 1)
  })
})
