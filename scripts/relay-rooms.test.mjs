import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { SAY } from '../server/lib/labDoor.mjs'
import { lowest } from '../src/lab/social/room.ts'
import { openSocket, sleep, startRelay, until } from './relay-harness.mjs'

/**
 * A room's life on the REAL relay, asked as rules: somebody arrives, somebody leaves, the last
 * one goes — and what an empty room leaves behind, which must be nothing.
 *
 * scripts/relay-frames.test.mjs is a RECORDING of the hello and the close, frame for frame, and
 * scripts/relay-lab.test.mjs is the Lab table's door. Neither asks what this file does:
 *
 *  - WHO HOSTS, AS A RULE. The recording has rooms where the creator hosts and the next one takes
 *    over. Socket ids are random, so a relay that handed the room to the lowest id would pass
 *    that about half the time, and one that handed it to the newest arrival passes whenever two
 *    are left. Here every id is known before anybody joins, so the room is filled in an order no
 *    other rule agrees with.
 *  - THAT AN EMPTY ROOM IS GONE. Nothing checked it. ws-server.js removes a room in four places —
 *    a close, a close with a round still on, a socket walking out to another room, and a Lab
 *    table's own leave — and the third was once missing altogether: 60,000 hellos down one
 *    socket left 59,999 rooms (the note in the hello handler). Each place has a case below.
 *  - WHAT THE RELAY SHOWS EVERYBODY AT A LAB TABLE — see the last describe. The relay names no
 *    host there at all.
 *
 * ⚠️ NOT A DOUBLE, AND NOTHING UNDER server/ CHANGED FOR IT. scripts/relay-harness.mjs starts the
 * same ws-server.js Render runs, on a port the OS picks. Its Supabase is a stand-in on loopback
 * that answers what the relay's doors ask, so a token really is checked and a friendship really
 * is asked about, by the relay's own code. Nothing in the relay knows it is under test, and no
 * door is opened for it.
 *
 * ⚠️ "GONE" IS READ TWO WAYS THAT SHARE NOTHING. One is the relay's own count of its rooms
 * (/relay-config, the admin's reading): `rooms` is the one map everything about a room hangs
 * from — who is in it, its rules, its round, its boss, its scene, a Lab table's door. The other
 * is the protocol: a name nobody holds cannot be joined (`room-not-found`), and whoever makes it
 * next is visitor 0, its host, on their own rules, under its own name in the lobby. Before a
 * room is emptied every one of those is made something a new room's is not, because a room left
 * at its defaults reads as new whether it was removed or not.
 *
 * ⚠️ WHAT THIS CANNOT SEE: A TIMER. A park's door timer and a Lab socket's silent timer are
 * cleared when their socket goes. One left running would fire into a room that no longer holds
 * that socket and say nothing, which is exactly what a cleared one says — so from outside the
 * two are the same, and nothing here claims to tell them apart. (A timer that DOES speak after
 * its socket has moved on is relay-frames' last case.) Nor is the relay's memory of who owns a
 * hosted park asked about: it is kept past the room on purpose (server/lib/parkHost.mjs).
 *
 * ⚠️ NO STEP WAITS ON A CLOCK. The relay answers a socket in order, so a `list` sent after a step
 * is answered after everything that step made the relay send that socket (`lobby`). And `ws`
 * drops a socket from the server's set in the same turn the relay's close handler runs, so once
 * the relay's count of open sockets has fallen, everything a close does has been done (`leave`).
 * "Nobody was told anything" is then a reading, not a guess at how long to listen.
 */

const ADMIN = 'tok-the-admin'
/** a hosted park: its id is a park_rooms row's, and the stand-in says Ann owns it */
const PARK = `park:${randomUUID()}`
const PARK_OWNER = 'rooms-ann'

/** 'a|b', sorted: the stand-in's friendships, by account id */
const pairs = new Set()
const pair = (a, b) => [a, b].sort().join('|')
/** every round the relay sent to be saved: its room, its id, and who scored what */
const saved = []
/**
 * While set, a save is answered only once this is called — so a case can stand in the gap where the
 * relay is waiting on Supabase with a room nobody is in. `saving` counts the saves asked for.
 */
let holdSaves = null
let saving = 0

/**
 * What the relay asks Supabase, answered on loopback. `tok-<id>` is a session for the account
 * `<id>` and anything else is refused; nobody is suspended; two accounts are friends if `pairs`
 * says so, told only to one of the pair, as the real function tells it; ADMIN is the admin.
 *
 * ⚠️ THE SERVICE KEY STARTS THE TRADE SCHEDULER, as relay-frames' stand-in says: its first call
 * is told the function does not exist, which switches it off for good, as production's does.
 */
const standIn = createServer((req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '')
  const path = (req.url || '').split('?')[0]
  const caller = token.startsWith('tok-') ? token.slice(4) : null
  let raw = ''
  req.on('data', (c) => (raw += c))
  req.on('end', () => {
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    const body = raw ? JSON.parse(raw) : {}
    if (path === '/auth/v1/user') {
      if (!caller) return json(401, { msg: 'stand-in: no such session' })
      return json(200, { id: caller, aud: 'authenticated' })
    }
    if (path === '/rest/v1/rpc/is_admin') return json(200, token === ADMIN)
    if (path === '/rest/v1/rpc/is_suspended') return json(200, false)
    if (path === '/rest/v1/rpc/are_friends') {
      if (caller !== body.u1 && caller !== body.u2) return json(200, null)
      return json(200, pairs.has(pair(body.u1, body.u2)))
    }
    if (path === '/rest/v1/park_rooms') {
      const rows = req.url.includes(`id=eq.${PARK.slice('park:'.length)}`)
        ? [{ owner: PARK_OWNER }]
        : []
      /* maybeSingle on a GET asks for a list and takes its one row; asked for an object, one */
      if (String(req.headers.accept).includes('vnd.pgrst.object')) return json(200, rows[0] ?? null)
      return json(200, rows)
    }
    if (path === '/rest/v1/rpc/run_due_scheduled_trades')
      return json(404, { code: 'PGRST202', message: 'stand-in: could not find the function' })
    if (path === '/rest/v1/rpc/finalize_round_rpc') {
      saving++
      const answer = () => {
        saved.push({
          room: body.p_room_id,
          round: body.p_round_id,
          scores: body.p_items.map((row) => ({ id: row.id, name: row.name, score: row.score })),
        })
        json(
          200,
          body.p_items.map((row, i) => ({ ...row, place: i + 1, credited: true })),
        )
      }
      if (holdSaves) return void holdSaves.then(answer)
      return answer()
    }
    json(404, { message: 'not in the stand-in' })
  })
})

let relay
beforeAll(async () => {
  await new Promise((r) => standIn.listen(0, '127.0.0.1', r))
  relay = await startRelay({
    HEARTBEAT_MS: '600000',
    /* every case opens its sockets from this one address, past a person's thirty a minute */
    CONN_BURST: '100000',
    CONN_BURST_GLOBAL: '100000',
    SUPABASE_URL: `http://127.0.0.1:${standIn.address().port}`,
    SUPABASE_ANON_KEY: 'anon-key-for-the-stand-in',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key-for-the-stand-in',
  })
})
afterAll(async () => {
  await relay?.stop()
  standIn.closeAllConnections()
  await new Promise((r) => standIn.close(r))
})

/** no room of any kind: what /relay-config counts when the relay holds nothing */
const NONE = { snake: 0, park: 0, bout: 0, lab: 0, labLive: 0 }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** The relay's own count: its rooms by kind, and how many sockets it holds open. */
async function relayNow() {
  const res = await fetch(`${relay.http}/relay-config`, {
    headers: { authorization: `Bearer ${ADMIN}` },
  })
  const body = await res.json()
  return { rooms: body.rooms, open: body.connections.open }
}
const held = async () => (await relayNow()).rooms

/** The first reading `ok` accepts, or the last one taken within `ms`. */
async function reading(read, ok, ms = 5000) {
  const end = Date.now() + ms
  for (;;) {
    const got = await read()
    if (ok(got) || Date.now() >= end) return got
    await sleep(20)
  }
}

const open = []
/* ⚠️ EVERY CASE LEAVES AN EMPTY RELAY, pass or fail: the counts below are the whole relay's, so a
   case that failed halfway and left a room standing would turn the next one red for nothing. */
afterEach(async () => {
  for (const s of open.splice(0)) s.close()
  await reading(relayNow, (now) => now.open === 0 && same(now.rooms, NONE), 3000)
  pairs.clear()
  saved.length = 0
  holdSaves = null
  saving = 0
})

const name = (what) => `relay-rooms-${what}-${randomBytes(4).toString('hex')}`
const table = () => `lab:${randomBytes(16).toString('base64url')}`

const host = (hostId) => ({ type: 'host', hostId })
const presence = (count) => ({ type: 'presence', count })
const settings = (s) => ({ type: 'settings', settings: s })
/* `reason: 'quit'` is what takes a player off the list: manager.tsx deletes the row for it, and
   park/room.ts and pets/boutRoom.ts drop their peer on `over` too. `presence` only moves a count. */
const over = (from) => ({ type: 'over', from, reason: 'quit' })
const refused = (code) => ({ type: 'error', code, message: SAY[code] })

const art = (n) => ({ v: 1, n, strokes: [[n, n + 1, n + 2]] })

const heard = (s, type) => s.inbox.filter((f) => f.type === type)
const has = (s, type, ms = 5000) => until(() => heard(s, type).length > 0, ms)
const closed = (s, ms = 5000) => until(() => s.ws.readyState === WebSocket.CLOSED, ms)
/**
 * Every DIFFERENT thing `s` was told in frames of one kind. The relay tells a room's creator
 * `host` and `presence` twice (relay-frames pins that, as an oddity), and being told a thing
 * twice is not being told two things.
 */
const told = (s, type) =>
  [...new Set(heard(s, type).map((f) => JSON.stringify(f)))].map((j) => JSON.parse(j))

/** A socket, open and in no room. Every socket in this file is made here, so `open` is all of them. */
async function socket() {
  const s = openSocket(relay.url)
  open.push(s)
  await s.opened
  return s
}

/**
 * The lobby as the relay shows it to `s` — and, because the relay answers a socket in order,
 * proof that every frame it sent `s` before this has arrived. Any socket may ask, in any room.
 */
async function lobby(s) {
  s.send({ type: 'list' })
  expect(await until(() => heard(s, 'rooms').length > 0, 5000), 'list was answered').toBe(true)
  return s.inbox.splice(
    s.inbox.findIndex((f) => f.type === 'rooms'),
    1,
  )[0].items
}
/** every frame the relay has sent these sockets so far is in their inboxes */
async function caughtUp(...socks) {
  for (const s of socks) await lobby(s)
}
/** `s` sends these in order, and has heard everything the relay sent it in answer */
async function say(s, ...msgs) {
  for (const m of msgs) s.send(m)
  await lobby(s)
}

/** A new socket that has said hello to `room` and heard the whole answer; `id` is its own. */
async function arrive(room, extra = {}) {
  const s = await socket()
  await say(s, { type: 'hello', room, ...extra })
  s.id = heard(s, 'welcome')[0]?.id
  expect(typeof s.id, 'welcomed').toBe('string')
  return s
}

/** Close these, and wait until the relay itself has let go of them and done all a close does. */
async function leave(...socks) {
  for (const s of socks) s.close()
  const still = open.filter((s) => s.ws.readyState === WebSocket.OPEN).length
  const now = await reading(relayNow, (r) => r.open === still)
  expect(now.open, 'sockets the relay still holds').toBe(still)
}

/** What a newcomer is told on asking to JOIN `room` without making it: 'welcome', or the refusal. */
async function knock(room) {
  const s = await socket()
  await say(s, { type: 'hello', room })
  const first = s.inbox[0]
  await leave(s)
  return first?.type === 'error' ? first.code : first?.type
}

/**
 * A socket the park's door has let in as the account `who`: being handed the roster is being let
 * in, so `park` arriving is the proof (the auth handler in ws-server.js).
 */
async function member(room, who) {
  const s = await arrive(room, { create: true })
  s.send({ type: 'auth', token: `tok-${who}` })
  expect(await has(s, 'park'), `${who} let in`).toBe(true)
  return s
}
const roster = (s) => heard(s, 'park')[0]

/* Two boards with no field in common. FIRST has none at its default (server/lib/settings.mjs);
   SECOND cannot say the same, because differing from FIRST in a boolean puts it at the default —
   so a creator's edges dropped is FIRST's to catch, and every room made on SECOND here follows
   one made on FIRST. */
const FIRST = { grid: 20, apples: 2, passThroughEdges: false, canvasSize: 'small' }
const SECOND = { grid: 44, apples: 9, passThroughEdges: true, canvasSize: 'large' }

describe('joining a room', () => {
  it('the newcomer is told who hosts, how many are here and the room’s own rules; whoever was here is told somebody came', async () => {
    const room = name('join')
    const ann = await arrive(room, { create: true, settings: FIRST })
    ann.inbox.length = 0
    /* the shipped client sends its settings only when it makes the room (net.ts); a hello that
       carries them anyway must not rewrite rules already in force */
    const bo = await arrive(room, { settings: SECOND })
    await caughtUp(ann)
    expect(heard(bo, 'welcome').map((f) => f.visitor)).toEqual([1])
    expect(told(bo, 'host')).toEqual([host(ann.id)])
    expect(told(bo, 'presence')).toEqual([presence(2)])
    expect(told(bo, 'settings')).toEqual([settings(expect.objectContaining(FIRST))])
    expect(new Set(bo.inbox.map((f) => f.type))).toEqual(
      new Set(['welcome', 'host', 'presence', 'settings']),
    )
    /* and Ann: that there are two now, and nothing about who hosts, because nothing changed */
    expect(ann.inbox).toEqual([presence(2)])

    /* a Snake room has no roster: each learns the other's name when it is said, with the id the
       relay wrote on it */
    ann.inbox.length = 0
    bo.inbox.length = 0
    await say(bo, { type: 'name', name: 'Bo' })
    await say(ann, { type: 'name', name: 'Ann' })
    await caughtUp(ann, bo)
    expect(ann.inbox).toEqual([{ type: 'name', name: 'Bo', from: bo.id }])
    expect(bo.inbox).toEqual([{ type: 'name', name: 'Ann', from: ann.id }])
  })

  /* a park does have a roster, and it is how a member is SHOWN somebody: by the creature they
     drew, under the socket id the relay wrote on it — never before the door has let both in */
  it('a park: the newcomer is handed everybody here by the creature each drew; whoever was here is told of the newcomer by theirs', async () => {
    const room = `park:${name('join')}`
    const ann = await member(room, 'rooms-ann')
    await say(ann, { type: 'look', name: 'Ann', art: art(1) })
    ann.inbox.length = 0
    const bo = await member(room, 'rooms-bo')
    expect(roster(bo)).toEqual({
      type: 'park',
      who: [{ from: ann.id, name: 'Ann', art: art(1) }],
      boss: null,
      scene: null,
    })
    await say(bo, { type: 'look', name: 'Bo', art: art(2) })
    await caughtUp(ann)
    /* the count when Bo arrived, then Bo: his being let in is told to nobody but him */
    expect(ann.inbox).toEqual([presence(2), { type: 'look', from: bo.id, name: 'Bo', art: art(2) }])
  })
})

describe('leaving a room', () => {
  it('everyone left is told `over` with the leaver’s id, then the count; the host stays, and the next arrival is counted without the leaver', async () => {
    const room = name('leave')
    const ann = await arrive(room, { create: true })
    const bo = await arrive(room)
    const cy = await arrive(room)
    await caughtUp(ann, bo)
    for (const s of [ann, bo, cy]) s.inbox.length = 0
    await leave(bo)
    await caughtUp(ann, cy)
    expect(ann.inbox).toEqual([over(bo.id), presence(2)])
    expect(cy.inbox).toEqual([over(bo.id), presence(2)])

    ann.inbox.length = 0
    cy.inbox.length = 0
    const dee = await arrive(room)
    await caughtUp(ann, cy)
    /* the same room, still counting its visitors, and three in it: Ann, Cy and Dee */
    expect(heard(dee, 'welcome').map((f) => f.visitor)).toEqual([3])
    expect(told(dee, 'host')).toEqual([host(ann.id)])
    expect(told(dee, 'presence')).toEqual([presence(3)])
    expect(ann.inbox).toEqual([presence(3)])
    expect(cy.inbox).toEqual([presence(3)])
  })
})

/**
 * ⚠️ THE RELAY'S HOST IS WHOEVER HAS BEEN IN THE ROOM LONGEST, AND AN ID NEVER COMES INTO IT.
 * That is `pickHost`: the host stays while it is connected, and when it goes the room passes to
 * the first of those left to have arrived. It is the opposite of the Lab's rule (the last
 * describe), where the lowest id hosts and a newcomer can take over: here no newcomer ever does.
 *
 * A Snake room, a park and a bout reach it through the same hello and the same close, and neither
 * asks what kind of room it is in when it chooses a host: the kinds part only on who may come in
 * (a park's cap, a bout's two). That is a reading of ws-server.js, and a change to it would not
 * announce itself, so each kind is asked here — Snake and a park with four people, a bout with
 * the two it holds. A park and a bout are walked into as a member the door has let in, as the
 * shipped client is.
 *
 * ⚠️ A SOCKET'S ID IS RANDOM AND ONLY ITS OWN WELCOME SAYS IT, so each socket says hello to a
 * room of its own first. The four are then sorted, and sent into the room under test in an order
 * chosen so that every other rule names somebody else: with a < b < c < d arriving as b, c, d, a,
 * the first handover is c's — where "lowest" and "newest" both say a, and "highest" says d. A
 * bout cannot hold four, so it takes two bouts in opposite orders: b then a, where "lowest" and
 * "newest" say a; and c then d, where "highest" and "newest" say d.
 */
describe('who hosts a Snake room, a park or a bout', () => {
  /** four sockets, each in a room of its own, sorted by id: a < b < c < d */
  async function fourSorted() {
    const four = []
    for (let i = 0; i < 4; i++) four.push(await arrive(name('own'), { create: true }))
    four.sort((x, y) => (x.id < y.id ? -1 : 1))
    const [a, b, c, d] = four
    expect(a.id < b.id && b.id < c.id && c.id < d.id, 'four different ids, in order').toBe(true)
    return four
  }
  /* every member is an account of their own: the relay remembers a token's answer for a minute */
  let accounts = 0
  /** `s` walks into `room` and has heard the answer — into a park or a bout, let in by its door */
  async function walkIn(s, room, create = false) {
    await say(s, { type: 'hello', room, create })
    if (!/^(park|fight):/.test(room)) return
    s.send({ type: 'auth', token: `tok-rooms-host-${++accounts}` })
    expect(await has(s, 'park'), 'let in').toBe(true)
  }

  for (const [what, kind, idOf] of [
    ['a Snake room', 'snake', (n) => n],
    ['a park', 'park', (n) => `park:${n}`],
  ])
    it(`${what}: whoever has been there longest — no arrival takes over, whichever way its id sorts, and a host who goes hands on to the next to have arrived`, async () => {
      const four = await fourSorted()
      const [a, b, c, d] = four
      const fresh = () => four.forEach((s) => (s.inbox.length = 0))
      const room = idOf(name('host'))

      fresh()
      await walkIn(b, room, true)
      expect(told(b, 'host')).toEqual([host(b.id)])

      /* two with a higher id than the host's, then one with a lower: nobody takes over */
      const inside = [b]
      for (const arrival of [c, d, a]) {
        fresh()
        await walkIn(arrival, room)
        await caughtUp(...inside)
        expect(told(arrival, 'host')).toEqual([host(b.id)])
        /* told the count and nothing else: no `host` frame is how a client knows nothing changed */
        for (const s of inside) expect(s.inbox).toEqual([presence(inside.length + 1)])
        inside.push(arrival)
      }
      /* each left its own room by walking out of it, and those are gone too */
      expect(await held()).toEqual({ ...NONE, [kind]: 1 })

      fresh()
      await leave(b)
      await caughtUp(c, d, a)
      for (const s of [c, d, a]) expect(s.inbox).toEqual([host(c.id), over(b.id), presence(3)])

      fresh()
      await leave(c)
      await caughtUp(d, a)
      for (const s of [d, a]) expect(s.inbox).toEqual([host(d.id), over(c.id), presence(2)])

      /* and whoever arrives now is told the host there is, not one who has gone */
      const late = await socket()
      await walkIn(late, room)
      expect(told(late, 'host')).toEqual([host(d.id)])
      expect(told(late, 'presence')).toEqual([presence(3)])
    })

  it('a bout: the first of its two to arrive hosts, whichever way the ids sort, and the one left hosts when the host goes', async () => {
    const four = await fourSorted()
    const [a, b, c, d] = four
    /* what each was told about the room of its own it came from */
    four.forEach((s) => (s.inbox.length = 0))
    const bouts = [
      ['b then a', b, a, `fight:${name('host')}`],
      ['c then d', c, d, `fight:${name('host')}`],
    ]
    for (const [order, first, second, bout] of bouts) {
      await walkIn(first, bout, true)
      first.inbox.length = 0
      await walkIn(second, bout)
      await caughtUp(first)
      expect(told(second, 'host'), order).toEqual([host(first.id)])
      expect(first.inbox, order).toEqual([presence(2)])
    }
    expect(await held()).toEqual({ ...NONE, bout: 2 })

    for (const [order, first, second] of bouts) {
      second.inbox.length = 0
      await leave(first)
      await caughtUp(second)
      expect(second.inbox, order).toEqual([host(second.id), over(first.id), presence(1)])
    }

    /* and whoever takes the empty seat is told the host there is, not one who has gone */
    const late = await socket()
    await walkIn(late, bouts[0][3])
    expect(told(late, 'host')).toEqual([host(a.id)])
    expect(told(late, 'presence')).toEqual([presence(2)])
  })
})

describe('an empty room', () => {
  for (const [what, kind, idOf] of [
    ['a Snake room', 'snake', (n) => n],
    ['a park', 'park', (n) => `park:${n}`],
    ['a bout', 'bout', (n) => `fight:${n}`],
  ])
    it(`${what} is gone when the last socket in it closes, and whoever takes its name next is given a new room`, async () => {
      const room = idOf(name('empty'))
      /* the control: what a name nobody holds reads as, before as well as after */
      expect(await knock(room)).toBe('room-not-found')

      const ann = await arrive(room, { create: true, settings: FIRST })
      await say(ann, { type: 'name', name: 'Ann' }, { type: 'roommeta', name: 'Friday night' })
      const bo = await arrive(room)
      /* it is a room, with a second visitor, its own rules and its own name */
      expect(heard(bo, 'welcome').map((f) => f.visitor)).toEqual([1])
      expect(told(bo, 'settings')).toEqual([settings(expect.objectContaining(FIRST))])
      expect(await held()).toEqual({ ...NONE, [kind]: 1 })
      if (kind === 'snake')
        expect(await lobby(bo)).toEqual([{ id: room, name: 'Friday night', count: 2 }])

      await leave(bo)
      await leave(ann)
      expect(await held()).toEqual(NONE)
      expect(await knock(room)).toBe('room-not-found')

      const cy = await arrive(room, { create: true, settings: SECOND })
      expect(heard(cy, 'welcome').map((f) => f.visitor)).toEqual([0])
      expect(told(cy, 'host')).toEqual([host(cy.id)])
      expect(told(cy, 'presence')).toEqual([presence(1)])
      expect(told(cy, 'settings')).toEqual([settings(expect.objectContaining(SECOND))])
      if (kind === 'snake') expect(await lobby(cy)).toEqual([{ id: room, name: room, count: 1 }])
    })

  it('a room whose round nobody is playing is gone with its last socket too', async () => {
    const room = name('idle-round')
    const ann = await arrive(room, { create: true })
    /* a round started with nobody ready: on, and with no player who could ever finish it */
    await say(ann, { type: 'restart' })
    expect(heard(ann, 'restart-ack')).toHaveLength(1)
    await leave(ann)
    expect(await held()).toEqual(NONE)
    expect(await knock(room)).toBe('room-not-found')
  })

  it('the last player leaving mid-round takes the room with them, and their round is still sent to be saved', async () => {
    const room = name('mid-round')
    const ann = await arrive(room, { create: true })
    await say(
      ann,
      { type: 'name', name: 'Ann' },
      { type: 'ready' },
      { type: 'restart' },
      { type: 'tick', score: 7 },
    )
    const round = heard(ann, 'restart')[0]?.roundId
    expect(typeof round, 'a round was started').toBe('string')
    await leave(ann)
    expect(await held()).toEqual(NONE)
    expect(await knock(room)).toBe('room-not-found')
    /* a round lives only in the room, so the room going is what would lose the score */
    expect(await until(() => saved.length > 0, 5000), 'the round was sent').toBe(true)
    expect(saved).toEqual([{ room, round, scores: [{ id: ann.id, name: 'Ann', score: 7 }] }])
  })

  /**
   * ⚠️ WHILE ITS ROUND IS BEING SAVED (#536). The save is a round trip to Supabase, and #536 asked
   * what happens to somebody who arrives in it. The answer on the real relay: there is no room to
   * arrive in. The last player out starts the save and the room is removed AT ONCE, not when the
   * save answers — so whoever comes next makes a new room, which the old round's answer neither
   * removes nor reaches. server/lib/forgetRoom.mjs guards the one path that removes AFTER a save,
   * which today never waits; this pins the gap the guard would matter in.
   */
  it('a newcomer while its round is being saved makes a new room, which the save leaves alone', async () => {
    const room = name('saving')
    const ann = await arrive(room, { create: true })
    await say(
      ann,
      { type: 'name', name: 'Ann' },
      { type: 'ready' },
      { type: 'restart' },
      { type: 'tick', score: 7 },
    )
    let free
    holdSaves = new Promise((r) => (free = r))
    await leave(ann)
    expect(await until(() => saving === 1, 5000), 'the save is out').toBe(true)
    /* inside the gap: gone already */
    expect(await held()).toEqual(NONE)
    expect(await knock(room)).toBe('room-not-found')
    const bo = await arrive(room, { create: true })
    expect(heard(bo, 'welcome').map((f) => f.visitor)).toEqual([0])
    free()
    expect(await until(() => saved.length === 1, 5000), 'the round was saved').toBe(true)
    await caughtUp(bo)
    expect(heard(bo, 'results')).toEqual([])
    expect(await held()).toEqual({ ...NONE, snake: 1 })
    const cy = await arrive(room)
    expect(told(cy, 'presence')).toEqual([presence(2)])
  })

  /* no shipped client does this — NetClient opens a socket per room — but any socket may, and it
     is the leak the hello handler's note measured */
  it('a room is gone when the last socket in it walks out to another: one socket through five rooms leaves one', async () => {
    const rooms = Array.from({ length: 5 }, (_, i) => name(`hop-${i}`))
    const s = await socket()
    for (const room of rooms) await say(s, { type: 'hello', room, create: true })
    expect(await held()).toEqual({ ...NONE, snake: 1 })
    expect(await lobby(s)).toEqual([{ id: rooms[4], name: rooms[4], count: 1 }])
    for (const room of rooms.slice(0, 4)) expect(await knock(room), room).toBe('room-not-found')
  })

  /**
   * A boss and a scene go with whoever ran them when that socket CLOSES, room or no room. The one
   * way a park can be emptied with both still standing is their owner walking out, and then only
   * the room being removed takes them — so that is how this park is emptied.
   */
  it('a park: whoever has gone is off the roster, and once everybody has, the next arrival is told of no boss, no scene and nobody', async () => {
    const ann = await member(PARK, PARK_OWNER)
    const bo = await member(PARK, 'rooms-bo')
    await say(ann, { type: 'look', name: 'Ann', art: art(1) })
    await say(bo, { type: 'look', name: 'Bo', art: art(2) })
    await say(
      ann,
      { type: 'boss', name: 'Big', art: art(3) },
      { type: 'scene', map: 'cave', at: 5 },
    )
    /* the scene is the owner's to set, and the relay asks who that is before it tells anybody */
    expect(await has(bo, 'scene')).toBe(true)

    /* the control: all of it is there to be handed to whoever arrives while the park is in use */
    const dee = await member(PARK, 'rooms-dee')
    expect(roster(dee)).toEqual({
      type: 'park',
      who: [
        { from: ann.id, name: 'Ann', art: art(1) },
        { from: bo.id, name: 'Bo', art: art(2) },
      ],
      boss: { from: ann.id, name: 'Big', art: art(3) },
      scene: { map: 'cave', at: 5 },
    })

    await caughtUp(ann, dee)
    ann.inbox.length = 0
    await leave(bo)
    await caughtUp(ann)
    expect(ann.inbox).toEqual([over(bo.id), presence(2)])
    const eve = await member(PARK, 'rooms-eve')
    expect(roster(eve).who).toEqual([{ from: ann.id, name: 'Ann', art: art(1) }])

    await leave(dee, eve)
    await say(ann, { type: 'hello', room: name('elsewhere'), create: true })
    expect(await held()).toEqual({ ...NONE, snake: 1 })

    const cy = await member(PARK, 'rooms-cy')
    expect(heard(cy, 'welcome').map((f) => f.visitor)).toEqual([0])
    expect(told(cy, 'host')).toEqual([host(cy.id)])
    expect(roster(cy)).toEqual({ type: 'park', who: [], boss: null, scene: null })
  })
})

/**
 * ⚠️ THE RELAY NAMES NO HOST AT A LAB TABLE, AND A LIVE TABLE DOES NOT TAKE ITS HOST FROM THE
 * RELAY EITHER. The handover a table has — a friend with a lower id arrives and hosts at once — is
 * `lowest` in src/lab/social/room.ts: the lowest ACCOUNT id among the people present, worked out
 * by every tab for itself, with no election. "Present" is who is on the call's toy, for a
 * two-seat room (useLabRoom) and for the four-chair table alike: src/lab/live/chairs.ts's
 * `hostOf` is `lowest(me, present)` over the toy, seated or not. roomLowest.test.ts and
 * room.test.ts ask the rule itself, a lower id joining included. ws-server.js holds no such rule,
 * and sends a Lab room no `host`, `presence` or `over` at all.
 *
 * What a table will read from the relay is who is LINKED to it. chairs.ts's `startable` checks
 * every seated person against a set of who is here — the host asks it of the toy, the table of
 * who is linked to the relay, which is what "Waiting for Bo to connect…" is about. No client
 * reads the relay's Lab frames yet (none opens a Lab table before step 5 of
 * docs/2026-11-23-lab-live-tables.md), so this asks the relay's half: everybody it lets in is told
 * the account id of everybody else let in (`labin`), told when one arrives (`lab-here`) and when
 * a SOCKET goes (`lab-gone`) — and every id is the one Supabase gave for a token, never one a
 * client typed. Each case keeps, per socket, nothing but what the relay sent it, and checks that
 * every socket holds exactly the others.
 *
 * That "who is here" check is what proves every socket was told the same people. It then asks
 * the client's own `lowest` of each socket's set as a cross-check on the ids' FORM, not on who
 * is present (two different sets can share a lowest member): the string comparison every table
 * runs on, made over the ids exactly as the relay passed them on, must pick the person whose
 * NUMBER is smallest.
 *
 * ⚠️ THE EXPECTED ANSWER COMES FROM NUMBERS, NOT FROM A SORT. An account id is a uuid spelt from
 * a BigInt, as roomLowest.test.ts makes them, and the expected answer is the smallest BigInt at
 * the table — which shares nothing with the string comparison `lowest` makes.
 */
describe('a Lab table: no host from the relay, and the same vouched ids on every socket', () => {
  /* a case's people are its own: the relay remembers a token, a standing and a friendship for a
     minute, and a case that reused somebody would be asking that memory, not the door */
  let cases = 0n
  beforeEach(() => {
    cases += 1n
  })
  const uuidOf = (n) => {
    const h = n.toString(16).padStart(32, '0')
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
  }
  /** `n` is who they are among the case's people; the case's own number fills the last group */
  const person = (who, n) => ({ who, n, uid: uuidOf((n << 32n) | cases) })
  const least = (...people) => people.reduce((x, y) => (y.n < x.n ? y : x))
  const befriend = (...people) => {
    for (const x of people) for (const y of people) if (x !== y) pairs.add(pair(x.uid, y.uid))
  }
  const auth = (p) => ({ type: 'auth', token: `tok-${p.uid}` })

  /** A socket the door has let in as `p`. */
  async function seat(code, p) {
    const s = await arrive(code)
    s.as = p
    s.send(auth(p))
    expect(await has(s, 'labin'), `${p.who} let in`).toBe(true)
    return s
  }
  /** Who else is at the table, as one socket knows it from the relay alone: socket id -> account. */
  function tableOf(s) {
    const here = new Map()
    for (const f of s.inbox) {
      if (f.type === 'labin') for (const w of f.who) here.set(w.from, w.uid)
      if (f.type === 'lab-here') here.set(f.from, f.uid)
      if (f.type === 'lab-gone') here.delete(f.from)
    }
    return here
  }
  /**
   * Who `lowest` names at the table these sockets are at — after checking that every one of them
   * knows exactly the others, by the account the relay vouches for; has been sent no frame that
   * names a host; and works out, with the client's own rule, the person whose NUMBER is smallest.
   */
  async function lowestAt(socks) {
    await caughtUp(...socks)
    const smallest = least(...socks.map((s) => s.as))
    for (const s of socks) {
      const others = socks.filter((o) => o !== s).map((o) => [o.id, o.as.uid])
      expect(Object.fromEntries(tableOf(s)), `${s.as.who}: who is here`).toEqual(
        Object.fromEntries(others),
      )
      expect(
        s.inbox
          .map((f) => f.type)
          .filter((t) => !/^(welcome|labin|lab-here|lab-gone|lab)$/.test(t)),
        `${s.as.who}: only a Lab table's own frames`,
      ).toEqual([])
      expect(lowest(s.as.uid, [...tableOf(s).values()]), `${s.as.who}: who lowest names`).toBe(
        smallest.uid,
      )
    }
    return smallest.who
  }

  it('every socket is told the same people: a higher id joining changes nothing `lowest` names, a lower one is named at once on every socket, and when that one goes the next lowest is', async () => {
    const bo = person('Bo', 0x1b00_0000_0000_0000_0000_00ffn)
    const cy = person('Cy', 0x5c00_0000_0000_0000_0000_0001n)
    const dee = person('Dee', 0xde00_0000_0000_0000_0000_0000n)
    befriend(bo, cy, dee)
    const code = table()

    const c = await seat(code, cy)
    expect(await lowestAt([c])).toBe('Cy')
    const d = await seat(code, dee)
    expect(await lowestAt([c, d])).toBe('Cy')
    const b = await seat(code, bo)
    expect(await lowestAt([c, d, b])).toBe('Bo')

    /* and every frame says truly whose it is: the relay writes `from` and `uid` itself, so Dee
       cannot speak as Bo however she labels what she sends */
    await say(b, { type: 'lab', d: 'hello' })
    await say(d, { type: 'lab', d: 'still mine', from: b.id, uid: bo.uid })
    await caughtUp(c)
    expect(heard(c, 'lab')).toEqual([
      { type: 'lab', from: b.id, uid: bo.uid, d: 'hello' },
      { type: 'lab', from: d.id, uid: dee.uid, d: 'still mine' },
    ])

    await leave(b)
    expect(await lowestAt([c, d])).toBe('Cy')
    expect(c.inbox.at(-1)).toEqual({ type: 'lab-gone', from: b.id })
    await leave(c)
    expect(await lowestAt([d])).toBe('Dee')
  })

  it('somebody with two tabs is still at the table when one closes: `lab-gone` names a socket, never a person', async () => {
    const bo = person('Bo', 0x0b00_0000_0000_0000_0000_0002n)
    const cy = person('Cy', 0xc000_0000_0000_0000_0000_0001n)
    befriend(bo, cy)
    const code = table()
    const c = await seat(code, cy)
    const b1 = await seat(code, bo)
    const b2 = await seat(code, bo)
    expect(await lowestAt([c, b1, b2])).toBe('Bo')
    await leave(b1)
    expect(await lowestAt([c, b2])).toBe('Bo')
    expect(heard(c, 'lab-gone')).toEqual([{ type: 'lab-gone', from: b1.id }])
    await leave(b2)
    expect(await lowestAt([c])).toBe('Cy')
  })

  it('somebody the door turns away is shown to nobody, however low their id, and nor is a socket that never says who it is', async () => {
    const zed = person('Zed', 0x0100_0000_0000_0000_0000_0000n)
    const cy = person('Cy', 0x5c00_0000_0000_0000_0000_0001n)
    const dee = person('Dee', 0xde00_0000_0000_0000_0000_0000n)
    befriend(cy, dee)
    /* a friend of one of them is not a friend of everybody here */
    befriend(zed, cy)
    /* the premise: had Zed been shown to the table, `lowest` would name him on every socket there */
    expect(least(zed, cy, dee)).toBe(zed)
    const code = table()
    const c = await seat(code, cy)
    const d = await seat(code, dee)
    expect(await lowestAt([c, d])).toBe('Cy')
    const before = [c.inbox.length, d.inbox.length]

    const z = await arrive(code)
    z.send(auth(zed))
    expect(await closed(z)).toBe(true)
    expect(z.inbox).toEqual([{ type: 'welcome', id: z.id }, refused('not-friends')])
    const silent = await arrive(code)
    await leave(silent)

    expect(await lowestAt([c, d])).toBe('Cy')
    expect([c.inbox.length, d.inbox.length]).toEqual(before)
  })

  it('whoever has left is nobody’s business: the next arrival is not asked about them, and is not told of them', async () => {
    const ann = person('Ann', 0x0a00_0000_0000_0000_0000_0003n)
    const bo = person('Bo', 0x1b00_0000_0000_0000_0000_00ffn)
    const cy = person('Cy', 0x5c00_0000_0000_0000_0000_0001n)
    befriend(bo, cy)
    befriend(ann, cy)
    const code = table()
    const b = await seat(code, bo)
    const c = await seat(code, cy)
    /* the control: while Bo is at the table, Ann, who is no friend of his, is turned away */
    const early = await arrive(code)
    early.send(auth(ann))
    expect(await closed(early)).toBe(true)
    expect(early.inbox.at(-1)).toEqual(refused('not-friends'))

    await leave(b)
    const a = await seat(code, ann)
    expect(heard(a, 'labin')).toEqual([{ type: 'labin', who: [{ from: c.id, uid: cy.uid }] }])
    expect(await lowestAt([c, a])).toBe('Ann')
  })

  it('a table goes with the last socket at it — let in, turned away, or never heard from — and its code is a new table to whoever knocks next', async () => {
    const ann = person('Ann', 0x0a00_0000_0000_0000_0000_0003n)
    const bo = person('Bo', 0x1b00_0000_0000_0000_0000_00ffn)
    const dee = person('Dee', 0xde00_0000_0000_0000_0000_0000n)
    befriend(ann, bo)
    const code = table()
    const a = await seat(code, ann)
    const b = await seat(code, bo)
    expect(await held()).toEqual({ ...NONE, lab: 1, labLive: 1 })
    await leave(b)
    await leave(a)
    expect(await held()).toEqual(NONE)

    /* a stranger to both of them, at the same code: nobody is here to be a friend of */
    const d = await seat(code, dee)
    expect(heard(d, 'labin')).toEqual([{ type: 'labin', who: [] }])
    expect(await held()).toEqual({ ...NONE, lab: 1 })
    await leave(d)
    expect(await held()).toEqual(NONE)

    /* turned away: out of the room before the close completes, and the room with it */
    const bad = await arrive(code)
    expect(await held()).toEqual({ ...NONE, lab: 1 })
    bad.send({ type: 'auth', token: 'not-a-session' })
    expect(await closed(bad)).toBe(true)
    expect(bad.inbox.at(-1)).toEqual(refused('members-only'))
    expect(await held()).toEqual(NONE)

    const silent = await arrive(code)
    expect(await held()).toEqual({ ...NONE, lab: 1 })
    await leave(silent)
    expect(await held()).toEqual(NONE)
  })
})
