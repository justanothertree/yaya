/**
 * The relay's Lab room, in memory, behind a stand-in WebSocket: the double the live table's hook
 * tests run against (useRelayLink, useLiveTable). Tests only.
 *
 * ⚠️ IT RUNS THE REAL DOOR, AS scripts/park-stub-relay.mjs DOES, rather than a copy of it. Every
 * frame a socket sends goes through server/lib/labDoor.mjs's own functions: `helloAgain` and
 * `isLabId` at the hello, the friends chain (`doorFor`) for an arrival, `readLab` for a `lab`
 * frame (so a `to` naming nobody refuses the whole frame), `reachesAnother` (so a frame that
 * reaches only its sender's own tabs is never delivered and costs nothing) and `charge` over the
 * relay's four windows (so past any of them a frame is dropped without a word). It speaks the
 * relay's frames as the relay writes them: `welcome` (helloFrames), `labin {who}`, `lab-here`,
 * `lab-gone` (leaveFrames), `error {code}`, and `lab {from, uid, d}` stamped by the relay.
 *
 * ⚠️ KEYED BY SOCKET, SEVERAL TO AN ACCOUNT, and the sockets' ids are NOT in the order they
 * arrived: referee.test.ts's double keys a tab by its account, so one account can never have two
 * tabs there, and nothing here may lean on "the lowest id arrived first".
 *
 * What it stubs, as the stub relay does: Supabase's three answers. A socket says who it is with
 * `stub-who {uid, friends}` (the dev call's way), or with `auth {token}` where the token is
 * `token:<uid>` and the friends answer is the double's `friends(a, b)`.
 *
 * And what a test can do to it that a real relay does by accident: `lag` on every frame, `hold` a
 * socket's inbox (a slow link) and let it go, `drop` the next frame matching a rule, `down` (every
 * new socket refused at once, a relay not there), `kill` (every socket closed, a deploy), and
 * `eatClose` (the close after an error never arrives, Render's proxy), and `cut` (one socket
 * closed without a word, a dropped connection).
 */
import {
  LAB,
  SAY,
  charge,
  doorFor,
  forgetSpent,
  helloAgain,
  helloFrames,
  isLabId,
  kindAllowed,
  leaveFrames,
  looksLab,
  reachesAnother,
  readLab,
  vouchTimerCloses,
} from '../../../../server/lib/labDoor.mjs'

type Frame = { type: string } & Record<string, unknown>

/** a socket at the relay */
type Sock = {
  id: string
  ws: FakeSocket
  /** the Lab id this socket first knocked with, as the relay keeps it */
  table: string | null
  room: string | null
  uid: string | null
  sentAuth: boolean
  vouched: boolean
  times: number[]
  timer: ReturnType<typeof setTimeout> | null
  held: Frame[] | null
}

type Room = { clients: Map<string, Sock>; door: ReturnType<typeof doorFor>; times: number[] }

export type RelayOpts = {
  /** every frame either way arrives this late, in ms (STUB_LAG) */
  lag?: number
  /** the friends answer for the `auth` path (stub-who carries its own) */
  friends?: (a: string, b: string) => boolean
}

/** the double now listening; FakeSocket attaches to it */
let active: ReturnType<typeof labRelay> | null = null

/** the browser's WebSocket, as far as NetClient uses it */
export class FakeSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  readyState = 0
  readonly url: string
  /** the tab that opened it: the double's `current` when it was made */
  readonly owner: string
  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  onclose: ((ev: { code: number }) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  /** everything the client sent, parsed, in order */
  readonly sent: Frame[] = []
  constructor(url: string) {
    if (!active) throw new Error('no relay double is listening')
    this.url = url
    this.owner = active.current
    active.attach(this)
  }
  send(data: string) {
    if (this.readyState !== 1) throw new Error('send on a socket that is not open')
    const f = JSON.parse(data) as Frame
    this.sent.push(f)
    active?.fromClient(this, f)
  }
  /** the client closes: the relay hears it, and the client's onclose comes later, as a browser's */
  close() {
    if (this.readyState >= 2) return
    this.readyState = 2
    active?.gone(this)
    setTimeout(() => {
      this.readyState = 3
      this.onclose?.({ code: 1000 })
    }, 0)
  }
}

/** ids that are not in the order they were handed out */
const SHUFFLE = [7, 2, 9, 4, 0, 6, 1, 8, 3, 5]
const idFor = (n: number) => `s${Math.floor(n / 10)}${SHUFFLE[n % 10]}`

export function labRelay(opts: RelayOpts = {}) {
  const lag = opts.lag ?? 0
  const friends = opts.friends ?? (() => true)
  const socks = new Map<FakeSocket, Sock>()
  const rooms = new Map<string, Room>()
  /** uid -> the friends its tab said it has (stub-who) */
  const said = new Map<string, Set<string>>()
  const personTimes = new Map<string, number[]>()
  let globalTimes: number[] = []
  let made = 0
  let isDown = false
  let eat = false
  const drops: ((to: string, f: Frame) => boolean)[] = []

  const later = (fn: () => void) => setTimeout(fn, lag)
  const vouchedOf = (room: Room) =>
    [...room.clients.values()].filter((c) => c.vouched).map((c) => c.uid!)
  const elsewhere = (room: Room) => [...rooms.values()].filter((r) => r !== room).map(vouchedOf)
  const heldElsewhere = (room: Room) =>
    [...rooms.values()].filter((r) => r !== room).map((r) => r.door.held(vouchedOf(r)))

  /** a frame to a socket's client: late by `lag`, or into its inbox while it is held */
  function deliver(s: Sock, f: Frame) {
    const i = drops.findIndex((rule) => rule(s.id, f))
    if (i >= 0) {
      drops.splice(i, 1)
      r.dropped.push({ to: s.id, f })
      return
    }
    if (s.held) return void s.held.push(f)
    later(() => {
      if (s.ws.readyState !== 1) return
      r.delivered.push({ to: s.id, f, at: Date.now() })
      r.trace.push(`> ${s.id} ${f.type}`)
      r.as(s.ws.owner, () => s.ws.onmessage?.({ data: JSON.stringify(f) }))
    })
  }

  /** the relay closes a socket: out of its room now, and the client's close after what was sent */
  function closeFromRelay(s: Sock, eatIt = false) {
    leave(s)
    socks.delete(s.ws)
    later(() => {
      if (s.ws.readyState >= 2) return
      s.ws.readyState = 3
      if (!eatIt) r.as(s.ws.owner, () => s.ws.onclose?.({ code: 1008 }))
    })
  }

  function leave(s: Sock) {
    if (s.timer) clearTimeout(s.timer)
    const room = s.room === null ? undefined : rooms.get(s.room)
    if (!room) return
    room.clients.delete(s.id)
    s.room = null
    if (s.vouched) forgetSpent(personTimes, Date.now())
    if (room.clients.size === 0) rooms.delete([...rooms].find(([, x]) => x === room)![0])
    else
      for (const frame of leaveFrames(s.id, s.vouched))
        for (const c of room.clients.values()) if (c.vouched) deliver(c, frame)
  }

  function refuse(s: Sock, code: string) {
    deliver(s, { type: 'error', code, message: SAY[code] ?? code })
    closeFromRelay(s, eat)
  }

  function hello(s: Sock, want: string) {
    if (!isLabId(want)) return refuse(s, 'bad-room')
    let room = rooms.get(want)
    if (!room) rooms.set(want, (room = { clients: new Map(), door: doorFor(), times: [] }))
    room.clients.set(s.id, s)
    s.room = want
    for (const f of helloFrames(s.id)) deliver(s, f)
    s.timer = setTimeout(() => {
      if (rooms.get(want)?.clients.get(s.id) === s && vouchTimerCloses(s)) refuse(s, 'members-only')
    }, LAB.vouchMs)
  }

  /** an arrival that has said who it is: the friends chain, through the door's own `check` */
  function arrive(s: Sock, room: Room, uid: string, ask: (other: string) => 'yes' | 'no') {
    s.sentAuth = true
    const here = () => s.room !== null && rooms.get(s.room) === room && room.clients.get(s.id) === s
    void room.door
      .check({
        uid,
        vouched: () => vouchedOf(room),
        elsewhere: () => elsewhere(room),
        heldElsewhere: () => heldElsewhere(room),
        ask,
        gone: () => !here(),
        enter: () => {
          s.vouched = true
          s.uid = uid
          if (s.timer) clearTimeout(s.timer)
          const who: { from: string; uid: string }[] = []
          for (const [cid, c] of room.clients)
            if (cid !== s.id && c.vouched) who.push({ from: cid, uid: c.uid! })
          deliver(s, { type: 'labin', who })
          for (const [cid, c] of room.clients)
            if (cid !== s.id && c.vouched) deliver(c, { type: 'lab-here', from: s.id, uid })
        },
      })
      .then((verdict) => {
        if (verdict && verdict !== 'admit' && here()) refuse(s, verdict)
      })
  }

  function lab(s: Sock, room: Room, msg: Frame) {
    const m = readLab(msg, vouchedOf(room))
    if (!m) return void r.refusedFrames.push(msg)
    const to = [...room.clients].filter(
      ([cid, c]) => cid !== s.id && c.vouched && (!m.to || c.uid === m.to),
    )
    if (
      !reachesAnother(
        s.uid!,
        to.map(([, c]) => c.uid!),
      )
    )
      return void r.unheard.push(msg)
    const c = charge(
      [
        [s.times, LAB.socketHz],
        [personTimes.get(s.uid!) ?? [], LAB.personHz],
        [room.times, LAB.roomHz],
        [globalTimes, LAB.globalHz],
      ],
      Date.now(),
    )
    let mine: number[]
    ;[s.times, mine, room.times, globalTimes] = c.times
    personTimes.set(s.uid!, mine)
    if (!c.ok) return void r.overWindow.push(msg)
    r.forwarded++
    for (const [, o] of to) deliver(o, { type: 'lab', from: s.id, uid: s.uid!, d: m.d })
  }

  const r = {
    /** the tab whose code is running: a test sets it with `as`, and a socket made now is its */
    current: '',
    delivered: [] as { to: string; f: Frame; at: number }[],
    /** every frame either way, in the order it happened: `> s07 welcome`, `< s07 stub-who` */
    trace: [] as string[],
    dropped: [] as { to: string; f: Frame }[],
    /** `lab` frames readLab refused, reaching nobody but their sender's account, or over a window */
    refusedFrames: [] as Frame[],
    unheard: [] as Frame[],
    overWindow: [] as Frame[],
    forwarded: 0,
    /** every socket ever made, in the order made */
    made: [] as FakeSocket[],
    as<T>(owner: string, fn: () => T): T {
      const was = r.current
      r.current = owner
      try {
        return fn()
      } finally {
        r.current = was
      }
    },
    attach(ws: FakeSocket) {
      r.made.push(ws)
      if (isDown) {
        /* nothing listening: the browser reports the socket failed, soon */
        later(() => {
          ws.readyState = 3
          r.as(ws.owner, () => {
            ws.onerror?.(new Event('error'))
            ws.onclose?.({ code: 1006 })
          })
        })
        return
      }
      const s: Sock = {
        id: idFor(made++),
        ws,
        table: null,
        room: null,
        uid: null,
        sentAuth: false,
        vouched: false,
        times: [],
        timer: null,
        held: null,
      }
      socks.set(ws, s)
      later(() => {
        if (ws.readyState !== 0) return
        ws.readyState = 1
        r.as(ws.owner, () => ws.onopen?.(new Event('open')))
      })
    },
    fromClient(ws: FakeSocket, msg: Frame) {
      const s = socks.get(ws)
      if (!s) return
      r.trace.push(`< ${s.id} ${msg.type}`)
      later(() => {
        if (!socks.has(ws)) return
        if (msg.type === 'hello') {
          const want = String(msg.room ?? '').trim()
          const again = helloAgain(s.table, want, s.room !== null)
          if (again === 'same') return
          if (looksLab(want)) s.table ??= want
          if (again) return refuse(s, again)
          if (looksLab(want)) return hello(s, want)
          return
        }
        const room = s.room === null ? undefined : rooms.get(s.room)
        if (!room) return
        if (msg.type === 'stub-who') {
          const uid = typeof msg.uid === 'string' ? msg.uid.slice(0, 64) : ''
          if (!uid || s.sentAuth || s.vouched) return
          const list = Array.isArray(msg.friends) ? (msg.friends as unknown[]) : []
          said.set(uid, new Set(list.filter((f): f is string => typeof f === 'string')))
          return arrive(s, room, uid, (o) =>
            said.get(uid)?.has(o) && said.get(o)?.has(uid) ? 'yes' : 'no',
          )
        }
        if (!kindAllowed(msg.type)) return
        if (msg.type === 'auth') {
          const t = typeof msg.token === 'string' ? msg.token : ''
          if (!t.startsWith('token:') || s.sentAuth || s.vouched) return
          const uid = t.slice(6)
          return arrive(s, room, uid, (o) => (friends(uid, o) ? 'yes' : 'no'))
        }
        if (!s.vouched) return
        lab(s, room, msg)
      })
    },
    /** the client closed its socket */
    gone(ws: FakeSocket) {
      const s = socks.get(ws)
      if (!s) return
      socks.delete(ws)
      later(() => leave(s))
    },
    /** the id the relay gave a client's socket */
    idOf(ws: FakeSocket) {
      return socks.get(ws)?.id ?? null
    },
    /** the socket with this id, as the relay knows it */
    sock(id: string) {
      return [...socks.values()].find((s) => s.id === id)
    },
    /** every socket in the room `lab:<code>`, let in or not: id, account and whose tab */
    inRoom(code: string) {
      const room = rooms.get('lab:' + code)
      return room
        ? [...room.clients.values()].map((s) => ({ id: s.id, uid: s.uid, vouched: s.vouched }))
        : []
    },
    /** hold a socket's inbox (a slow link), or let everything in it through */
    hold(id: string, on: boolean) {
      const s = r.sock(id)
      if (!s) return
      if (on) s.held ??= []
      else {
        const waiting = s.held ?? []
        s.held = null
        for (const f of waiting) deliver(s, f)
      }
    },
    /** drop the next frame to a socket that matches `rule` */
    drop(rule: (to: string, f: Frame) => boolean) {
      drops.push(rule)
    },
    /** refuse the relay's own error and close a socket now, as the door would */
    refuse(id: string, code: string) {
      const s = r.sock(id)
      if (s) refuse(s, code)
    },
    /** the relay closes one socket without a word, as a dropped connection does */
    cut(id: string) {
      const s = r.sock(id)
      if (s) closeFromRelay(s)
    },
    /** the id the next socket will get, and skip ids, so a test can choose one below another */
    nextId: () => idFor(made),
    skipIds(k: number) {
      made += k
    },
    /** a relay that is not there: every new socket fails at once */
    down(on: boolean) {
      isDown = on
    },
    /**
     * The relay goes away: every socket closed, and nobody told that anybody left — a relay that
     * stops says nothing more, so the rooms go before the sockets do
     */
    kill() {
      rooms.clear()
      for (const s of [...socks.values()]) closeFromRelay(s)
    },
    /** Render's proxy eating the relay's close frame after an error */
    eatClose(on: boolean) {
      eat = on
    },
    /**
     * Listen: `new WebSocket(url)` makes a FakeSocket at this double. And a timer set while a tab
     * is acting runs as that tab, so a socket the link opens from its own timer (a try after a
     * loss, the minute's six letting one go) belongs to the tab whose link it is. Install after
     * the test's fake timers, so it is their setTimeout that is wrapped.
     */
    install() {
      active = r
      const g = globalThis as unknown as { WebSocket: unknown; setTimeout: typeof setTimeout }
      const was = g.WebSocket
      const wasTimeout = g.setTimeout
      g.WebSocket = FakeSocket
      g.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...a: unknown[]) => {
        const owner = r.current
        return wasTimeout(() => r.as(owner, () => fn(...a)), ms)
      }) as typeof setTimeout
      return () => {
        g.WebSocket = was
        g.setTimeout = wasTimeout
        if (active === r) active = null
      }
    },
  }
  return r
}

export type LabRelay = ReturnType<typeof labRelay>
