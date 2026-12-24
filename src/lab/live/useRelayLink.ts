import { useEffect, useMemo, useReducer, useRef } from 'react'
import { NetClient } from '../../game/net'
import { myPeerId } from '../../voice/voiceSession'
import { friendIdsNow } from '../social/friends'
import {
  LINK_OFF,
  genOf,
  linkAfter,
  linksOf,
  readTries,
  storedTries,
  wakeAt,
  type Link,
  type LinkEvent,
  type LinkState,
} from './link'
import type { LinkFrame, Links } from './referee'
import { EMPTY_OUTBOX, drain, enqueue, readBody, writeBody, type Body, type Outbox } from './wire'

/**
 * The game-server link (link.ts's machine) wired to the relay: one NetClient per socket, a timer
 * at every moment the machine asks for, the outbox (wire.ts) drained at its pace, and the bodies
 * that arrive read and handed on with the relay's own stamp of who sent them
 * (docs/2026-11-23-lab-live-tables.md, step 6). A live table asks for it with its code; the link
 * opens, waits, retries and gives up by itself, and the table lays out what it says.
 *
 * ⚠️ ONE NetClient PER SOCKET, AND NetClient ITSELF IS UNCHANGED. Its `connect` closes the old
 * socket, whose `onclose` still fires later and would mark the new one lost; a client per socket,
 * each reporting with the number the machine gave it (`gen`), is how a late event from a socket
 * the machine has left changes nothing.
 *
 * ⚠️ THE OUTBOX IS EMPTIED WHEN ITS SOCKET CLOSES, AND NOTHING QUEUES WHILE NO SOCKET IS IN. An
 * input or a snapshot from before a loss is stale by the time a new socket is let in, and a new
 * socket's first frames are what the table says again from its labin (the claim it holds, its
 * away), never what was waiting for the old one.
 *
 * ⚠️ `from` AND `uid` ARE THE RELAY'S, never anything inside `d`. The relay stamps every `lab`
 * frame with the socket that sent it and the account it let in; a body naming somebody else
 * names them only as far as useLiveTable's rules believe it.
 *
 * ⚠️ EVERY SOCKET COUNTS ACROSS A RELOAD. The machine's times go to sessionStorage
 * (`live.tries.v1`) as absolute times, and come back on the next page: a reload is the same tab's
 * minute, and the minute's six (backoff.ts) is per address at the relay whatever the page did.
 * Times only: the code goes nowhere but the hello, is never logged in production, never stored
 * and never put in a URL, and the account ids the relay names stay in memory.
 *
 * ⚠️ DEV ONLY, ON THE DEV CALL ONLY: `stub-who`. scripts/park-stub-relay.mjs has no Supabase, so a
 * dev tab says who it is and who its friends are instead of signing in, on `welcome` (the stub
 * reads it only in a Lab room, which `onOpen` comes before). The dev call's sessionStorage key is
 * read inside the DEV branch rather than by importing src/dev/labCall.ts: an import of a module
 * with work at its top is how a dev harness reached a production chunk before (CLAUDE.md §2).
 * So a developer signed in for real never sends their real friends' ids, wherever VITE_WS_URL
 * points; and the real relay drops `stub-who` unread (labDoor.mjs's kindAllowed).
 */

/** what a Lab room says to a socket: read by link.ts, or a `lab` frame for the table */
type LabIn = { type: string } & Partial<Record<string, unknown>>
type LabOut =
  | { type: 'lab'; d: string; to?: string }
  | { type: 'stub-who'; uid: string; friends: string[] }

/** where the link keeps its sockets' times for the tab */
export const TRIES_KEY = 'live.tries.v1'

export type RelayLink = {
  state: LinkState
  /** my socket id, from welcome; null outside a socket */
  sock: string | null
  /** everybody else in the room while my link is in it (referee.ts's Links), else null */
  links: Links
  /** of those, the sockets that were in the room before mine: my account's older tabs among them */
  before: ReadonlySet<string>
  /** the latest sentence for the status region (CONNECTED, BACK_ON), `n` counting each time */
  said: { words: string; n: number } | null
  /**
   * Queue a body: `to` is an account let into the room, or null for everybody. A `ref`, `away`
   * or `go` goes ahead of the game's own frames; of those, a `snap` replaces one still waiting,
   * and an `in` or `out` replaces only one queued with the same `key`, when the toy gives one
   */
  send(b: Body, to?: string | null, key?: string): void
  /** every `lab` frame read as a body, with its sending socket and the account the relay let in */
  onBody(fn: (b: Body, from: string, uid: string) => void): () => void
  /** every change of who is in the room: my labin, and each lab-here and lab-gone after it */
  onRoom(fn: (f: LinkFrame) => void): () => void
  retry(): void
  /** the call's round is over: a link that gave up during it comes back by itself */
  roundOver(): void
  /**
   * The room as the link holds it NOW, not as of the last render: what a body or a room frame's
   * handler must read, since it runs before the render the frame causes
   */
  peek(): { sock: string | null; links: Links; before: ReadonlySet<string> }
}

/** the relay's address, or null when this build has none: a page over https needs wss */
function relayUrl(): string | null {
  const raw = import.meta.env.VITE_WS_URL as string | undefined
  if (!raw) return null
  return location.protocol === 'https:' && raw.startsWith('ws://') ? 'wss://' + raw.slice(5) : raw
}

const NOBODY: ReadonlySet<string> = new Set<string>()
const UNSET: LinkState = Object.freeze({ k: 'gave-up' as const, why: 'unset' as const })

type Engine = {
  link: Link
  code: string | null
  g: string
  /** no relay to reach, while a table wants one */
  unset: boolean
  net: NetClient<LabIn, LabOut> | null
  out: Outbox
  /** how many bodies were queued, for a key nobody else has */
  queued: number
  tick: ReturnType<typeof setTimeout> | null
  pump: ReturnType<typeof setTimeout> | null
  said: { words: string; n: number } | null
  warned: boolean
  bodies: Set<(b: Body, from: string, uid: string) => void>
  rooms: Set<(f: LinkFrame) => void>
  render: () => void
}

function stored(): number[] {
  try {
    return readTries(sessionStorage.getItem(TRIES_KEY), performance.timeOrigin, performance.now())
  } catch {
    return []
  }
}

function keep(tries: readonly number[]) {
  try {
    sessionStorage.setItem(TRIES_KEY, storedTries(tries, performance.timeOrigin))
  } catch {
    /* no storage: the minute's six still holds for this page */
  }
}

function step(e: Engine, ev: LinkEvent) {
  const was = e.link
  const { l, act } = linkAfter(was, ev, performance.now())
  e.link = l
  if (act.close) {
    const net = e.net
    e.net = null
    e.out = EMPTY_OUTBOX
    if (e.pump !== null) clearTimeout(e.pump)
    e.pump = null
    net?.disconnect()
  }
  if (act.open) open(e, act.open.gen, act.open.code)
  if (import.meta.env.DEV && act.welcomed && e.net) {
    let devCall = false
    try {
      devCall = sessionStorage.getItem('dev_call') !== null
    } catch {
      /* no storage, no dev call */
    }
    if (devCall)
      e.net.send({ type: 'stub-who', uid: myPeerId() ?? '', friends: [...(friendIdsNow() ?? [])] })
  }
  if (l.tries !== was.tries) keep(l.tries)
  if (act.said) e.said = { words: act.said, n: (e.said?.n ?? 0) + 1 }
  if (e.tick !== null) clearTimeout(e.tick)
  e.tick = null
  const at = wakeAt(l.s)
  if (at !== null)
    e.tick = setTimeout(() => step(e, { e: 'tick' }), Math.max(0, at - performance.now()))
  if (l.s !== was.s || act.said) e.render()
  if (act.room) for (const fn of [...e.rooms]) fn(act.room)
}

function open(e: Engine, gen: number, code: string) {
  const url = relayUrl()
  if (!url) return
  const net: NetClient<LabIn, LabOut> = new NetClient<LabIn, LabOut>(url, {
    onOpen: () => step(e, { e: 'open', gen }),
    onMessage: (m) => heard(e, gen, m),
    onClose: () => step(e, { e: 'close', gen }),
    onError: () => step(e, { e: 'close', gen }),
  })
  e.net = net
  net.connect('lab:' + code)
}

/** a frame off socket `gen`: a body for the table, or something the machine reads */
function heard(e: Engine, gen: number, m: LabIn) {
  if (m.type !== 'lab') return step(e, { e: 'frame', gen, f: m })
  if (genOf(e.link.s) !== gen || e.link.s.k !== 'in') return
  const { d, from, uid } = m
  if (typeof d !== 'string' || typeof from !== 'string' || typeof uid !== 'string') return
  const b = readBody(d, e.g)
  if (b === 'version') return step(e, { e: 'version', gen })
  if (b === null) return
  for (const fn of [...e.bodies]) fn(b, from, uid)
}

/** send what the outbox lets go now, and come back when it lets more */
function pump(e: Engine) {
  if (e.pump !== null) clearTimeout(e.pump)
  e.pump = null
  const r = drain(e.out, performance.now())
  e.out = r.o
  for (const q of r.send)
    e.net?.send(q.to ? { type: 'lab', d: q.d, to: q.to } : { type: 'lab', d: q.d })
  if (r.nextAt !== null)
    e.pump = setTimeout(() => pump(e), Math.max(0, r.nextAt - performance.now()))
}

function send(e: Engine, b: Body, to: string | null = null, key?: string) {
  if (e.link.s.k !== 'in' || e.net === null) return
  const d = writeBody(b)
  if (d === null) {
    if (import.meta.env.DEV && !e.warned) {
      e.warned = true
      console.warn(`[live] a ${b.t} body over the relay's 4,096 bytes was not sent`)
    }
    return
  }
  const ctl = b.t === 'ref' || b.t === 'away' || b.t === 'go'
  const k = key ?? (b.t === 'snap' ? `snap ${to ?? ''}` : `${b.t} ${++e.queued}`)
  e.out = enqueue(e.out, { key: k, ctl, to, d })
  pump(e)
}

/**
 * The link for a live table: open while `code` is a table's code, closed while it is null.
 * `g` is the toy, which every body names.
 */
export function useRelayLink(code: string | null, g: string): RelayLink {
  const [, render] = useReducer((n: number) => n + 1, 0)
  const ref = useRef<Engine | null>(null)
  if (ref.current === null)
    ref.current = {
      link: { ...LINK_OFF, tries: stored() },
      code: null,
      g,
      unset: false,
      net: null,
      out: EMPTY_OUTBOX,
      queued: 0,
      tick: null,
      pump: null,
      said: null,
      warned: false,
      bodies: new Set(),
      rooms: new Set(),
      render,
    }
  const e = ref.current
  e.g = g

  useEffect(() => {
    const want = code || null
    e.code = want
    if (want === null) return
    if (relayUrl() === null) {
      e.unset = true
      e.render()
      return () => {
        e.unset = false
        e.code = null
        e.render()
      }
    }
    step(e, { e: 'want', code: want })
    /* ⚠️ in the cleanup's own turn: a toy that goes, or a gate that shuts, closes the socket now */
    return () => {
      e.code = null
      step(e, { e: 'unwant' })
    }
  }, [code, e])

  useEffect(() => {
    /* a page going away closes its socket rather than leaving the relay to find it dead; a page
       restored from the back-forward cache opens it again */
    const hide = () => step(e, { e: 'unwant' })
    const show = (ev: PageTransitionEvent) => {
      if (ev.persisted && e.code !== null && !e.unset) step(e, { e: 'want', code: e.code })
    }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    return () => {
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
      if (e.tick !== null) clearTimeout(e.tick)
      if (e.pump !== null) clearTimeout(e.pump)
      e.tick = e.pump = null
    }
  }, [e])

  const s = e.unset ? UNSET : e.link.s
  const said = e.said
  return useMemo<RelayLink>(
    () => ({
      state: s,
      sock: s.k === 'door' || s.k === 'in' ? s.sock : null,
      links: linksOf(s),
      before: s.k === 'in' ? s.before : new Set<string>(),
      said,
      send: (b, to, key) => send(e, b, to ?? null, key),
      onBody: (fn) => {
        e.bodies.add(fn)
        return () => void e.bodies.delete(fn)
      },
      onRoom: (fn) => {
        e.rooms.add(fn)
        return () => void e.rooms.delete(fn)
      },
      retry: () => {
        if (!e.unset) step(e, { e: 'retry' })
      },
      roundOver: () => {
        if (!e.unset) step(e, { e: 'roundOver' })
      },
      peek: () => {
        const now = e.link.s
        return now.k === 'in'
          ? { sock: now.sock, links: now.links, before: now.before }
          : { sock: null, links: null, before: NOBODY }
      },
    }),
    [e, s, said],
  )
}
