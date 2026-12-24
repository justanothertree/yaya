/* Simple WebSocket game server implementing server-authoritative round IDs.
 * Responsibilities:
 *  - Manage rooms and host assignment
 *  - On host 'restart' request: generate UUID roundId, broadcast restart { roundId }
 *  - Immediately (or after tiny delay) broadcast seed { type:'seed', roundId, seedData:{ seed, settings } }
 *  - Echo player messages needed by client (name, ready, spectate, preview, tick, over, settings)
 *  - Reassign host on host disconnect
 *  - Finalize multiplayer rounds via Supabase finalize_round_rpc (server-owned finalize).
 */

import { createServer } from 'http'
import { WebSocketServer } from 'ws'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'
// The SAME parser the CLI uses — see the note in that file.
import { parseTrades } from './lib/parseTrades.mjs'
/* the room-settings allowlist, lifted out so it can be asked a question without opening a
   socket — see the header of that file */
import { DEFAULT_SETTINGS, boardModeFor, sanitizeSettings } from './lib/settings.mjs'
import { r2Operations, r2Storage } from './lib/r2ops.mjs'
import { clientAddr, makeConnGate } from './lib/connGate.mjs'
/* "did Supabase answer, or could it not be asked", and how long to keep a yes: see tokenAnswer */
import { keepYes, sureOf } from './lib/supabaseAnswer.mjs'
/* what an `auth` frame's answers mean, and when a doubt is asked again — see the header there */
import { nextTry, signInStep, standingOf } from './lib/signIn.mjs'
import { adminOf, refusalFor } from './lib/adminCheck.mjs'
import { turnSecondsLeft } from './lib/turnLife.mjs'
import { OWNER_RETRY_MS, makeParkHosts, ownerOfRoom } from './lib/parkHost.mjs'
import { stampOfServer } from './lib/buildStamp.mjs'
/* the largest frame read from a client, and why it is that size — see the header of that file */
import { MAX_MSG_BYTES } from './lib/frameCap.mjs'
import { forgetRoom } from './lib/forgetRoom.mjs'
/* every decision about a Lab table room — see the header of that file, and the note under isBout */
import {
  LAB,
  SAY,
  charge,
  doorFor,
  forgetSpent,
  helloAgain,
  helloFrames,
  isLabId,
  isLive,
  kindAllowed,
  leaveFrames,
  listable,
  looksLab,
  reachesAnother,
  readLab,
  verdictOf,
  vouchTimerCloses,
} from './lib/labDoor.mjs'

const PORT = process.env.PORT ? Number(process.env.PORT) : 8080
const WS_DEBUG = process.env.WS_DEBUG === '1' || process.env.WS_DEBUG === 'true'

/**
 * Which relay this is: a fingerprint of the files it is running from, served on /health so a
 * deploy can be checked against the commit it was meant to ship (scripts/relay-smoke.mjs).
 * Computed once, at start, from the files beside this one — see server/lib/buildStamp.mjs.
 *
 * ⚠️ A RELAY THAT CANNOT READ ITS OWN SOURCE STILL SERVES. The stamp is a diagnostic; a crash
 * here would fail Render's health check and keep the previous build serving, so every fix after
 * it would be blocked over a fingerprint. It says null instead, which the smoke reads as "not the
 * build you merged" — the same answer, without the outage.
 */
const BUILD = (() => {
  try {
    return stampOfServer(fileURLToPath(new URL('.', import.meta.url)))
  } catch (err) {
    console.error('[relay] could not stamp the build', err?.message || err)
    return null
  }
})()

/**
 * ⚠️ HOW LONG THE RELAY WAITS ON ANYTHING OUTSIDE ITSELF. Every `fetch` below had no timeout at
 * all, so a Supabase or Cloudflare endpoint that accepts a connection and then says nothing holds
 * the handler open indefinitely — and in `tokenAnswer`/`standingAnswer`/`adminAnswer` that means a
 * join request that never answers rather than one that is refused.
 *
 * Every one of those three catches, and a catch lets nobody in: all three say 'unsure', which no
 * door reads as a yes — the `auth` frame asks again, inside PARK_VOUCH_MS, and every HTTP door
 * answers 503 "could not check" and hands out nothing. The two Cloudflare ones and
 * `finalize_round_rpc` either catch or throw into a caller that does — so a timeout lands on the
 * existing failure path and the auth checks stay FAIL-CLOSED, which is the property that mattered
 * before adding this. scripts/relay-fail-closed.test.mjs holds every door to that.
 *
 * The environment can shorten it, for that test, and never lengthen it. A shorter wait can only
 * turn an answer into a refusal, never a refusal into an answer.
 */
const OUTBOUND_TIMEOUT_MS = Math.min(8000, Number(process.env.OUTBOUND_TIMEOUT_MS) || 8000)
// Max length for user-supplied strings before they are truncated.
const MAX_NAME_LEN = 64
// In-match chat. Nothing is stored: the relay forwards a line to the room and forgets it.
const MAX_CHAT_LEN = 300
// A relay that forwards anything to everyone needs a ceiling, or one client can flood a room.
const CHAT_BURST = 5
const CHAT_WINDOW_MS = 4000
const MAX_ROOM_ID_LEN = 64
/**
 * The park: a room people walk about in rather than play a round in.
 *
 * A park room is told apart by its id alone, and that matters for more than routing. Everything
 * below is a ceiling on what one of these can cost the relay, and the relay is not only the
 * park — it also serves /ice, which is every voice call on the site. Snake rooms are made and
 * thrown away around a round; a park is meant to sit there, so what it holds has to be bounded
 * rather than merely short-lived.
 *
 * ⚠️ THE RELAY NEVER LOOKS INSIDE A DRAWING. A `look` is stored and forwarded as an opaque blob
 * with a size limit on it, exactly as a chat line is forwarded as text. readDrawing on the
 * CLIENT is the security boundary for what a stroke list may contain, the same door a backup
 * file and a stranger's gallery file come through — see draw/strokes.ts. A relay that parsed
 * pictures would be a second, worse copy of that check running somewhere it cannot be fixed.
 */
const PARK_PREFIX = 'park'
const isPark = (roomId) => roomId === PARK_PREFIX || roomId.startsWith(PARK_PREFIX + ':')
/**
 * A bout: two people running the same fight, frame for frame.
 *
 * ⚠️ THE RULE IS ABOUT PICTURES, NOT ABOUT ROOMS. Snake is open to strangers and stays open,
 * because what travels there is a handle, a score and a chat line that goes through a profanity
 * list. A park and a bout both carry a DRAWING onto somebody else's screen, and there is no filter
 * for a picture — so the door is on the thing being carried rather than on the game being played.
 */
const isBout = (roomId) => roomId.startsWith('fight:')
/**
 * A Lab table: friends on a call playing one game together, live. The call carries who sits
 * where; the game's own messages come through here, in a room whose id is a random code that only
 * the people on that call were sent. Every decision about one is in ./lib/labDoor.mjs, which the
 * stub relay imports too; what is here is the wiring.
 *
 * ⚠️ A LAB ROOM IS QUIET, WHICH NO OTHER ROOM HERE IS. Snake, the park and a bout all tell the room
 * when somebody arrives or leaves, before anybody has asked who they are. A Lab room tells an
 * arrival its own id and nothing else, tells the room nothing until the door has let them in, and
 * tells nobody anything about a socket it refused. So it has its own hello, its own leave and its
 * own two frames — `auth` and `lab` — and never reaches the shared switch below, every case of
 * which broadcasts without asking who is listening.
 *
 * ⚠️ THE DOOR IS FRIENDS ONLY, ASKED OF SUPABASE PAIR BY PAIR: a verified token, good standing,
 * and `are_friends` with every account already let in. That is stronger than the call's own gate,
 * which only the sender enforces. Ids go to the people let in — each of them already sees that id
 * on the call — and nowhere else, which is a deliberate exception to "peers learn names, never
 * account ids" (see the `auth` case), confined to these rooms.
 *
 * Both timers can be shortened for a test, never lengthened past what the door allows.
 */
const LAB_VOUCH_MS = Math.min(LAB.vouchMs, Number(process.env.LAB_VOUCH_MS) || LAB.vouchMs)
const LAB_DOOR_MS = Math.min(LAB.doorMs, Number(process.env.LAB_DOOR_MS) || LAB.doorMs)
/** every `lab` frame forwarded in the last second, across all Lab rooms — see labDoor's charge() */
let labTimes = []
/**
 * The same, per account: uid -> times, whatever socket or table each came from — LAB.personHz,
 * so one account's share of `labTimes` is a share. An entry goes once its last second is over
 * (labDoor's forgetSpent, on a leave and on the heartbeat), never while it still counts: a
 * reconnect inside the second must not buy the account a fresh window.
 */
const labPersonTimes = new Map()

/**
 * Keep a Map bounded by dropping its OLDEST entries.
 *
 * ⚠️ THREE CACHES HERE USED `.clear()` AT CAPACITY, which empties the whole thing. That is not
 * an eviction policy, it is a periodic outage: the moment the 201st token arrives, the 200 live
 * sessions all lose their cached verification at once and every one of them re-verifies against
 * Supabase on its next frame. A busy moment is exactly when the cache fills AND exactly when you
 * least want a thundering herd of outbound calls. Worse, it is trivially reachable from outside:
 * a client that sends 200 junk tokens flushes everybody else's.
 *
 * A JavaScript Map iterates in insertion order, so the oldest key is `keys().next().value` and
 * dropping one per insert keeps the size steady without touching anything else. Note that
 * re-`set`ting an existing key does NOT move it, so this is FIFO rather than LRU — which is what
 * is wanted for entries that expire on a timer anyway.
 */
function capMap(map, max) {
  while (map.size > max) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

/**
 * Who owns a hosted park, if it is one — see server/lib/parkHost.mjs, which holds the rule for
 * what may be remembered: an answer for good, a failure for PARK_OWNER_RETRY_MS. Shortened by the
 * environment for a test, never lengthened, as OUTBOUND_TIMEOUT_MS is.
 */
const PARK_OWNER_RETRY_MS = Math.min(
  OWNER_RETRY_MS,
  Number(process.env.PARK_OWNER_RETRY_MS) || OWNER_RETRY_MS,
)
const parkHosts = makeParkHosts({
  ask: (id) => ownerOfRoom(createSupabaseServiceClient(), id, OUTBOUND_TIMEOUT_MS),
  retryMs: PARK_OWNER_RETRY_MS,
})
async function hostOfParkRoom(roomId) {
  if (!isPark(roomId)) return null
  const id = roomId.slice(PARK_PREFIX.length + 1)
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  return parkHosts(id)
}
const carriesArt = (roomId) => isPark(roomId) || isBout(roomId)
/**
 * ⚠️ ONE INPUT PER FRAME AT SIXTY FRAMES A SECOND, and a fight runs for minutes. The window is
 * a second, so this is twice what a client at full tilt sends and still a hard ceiling on what a
 * console can push. Frames are small — a number and six bits — which is why this can be generous.
 */
const STEP_BURST = 130
/** One creature, packed and thinned by the client. Comfortably under MAX_MSG_BYTES. */
const MAX_LOOK_BYTES = 12000
/**
 * Calling a boss out, and putting it away again.
 *
 * ⚠️ AN ANNOUNCEMENT, NOT A FIREHOSE. This is the one park message that carries a whole drawing,
 * so a burst of them is the expensive one — a handful in a few seconds is far more than pressing
 * a button can produce and far less than a script would want. Where the boss IS goes out on
 * `bstep`, which is a fistful of numbers and has the walk ceiling.
 */
const BOSS_BURST = 6
const BOSS_WINDOW_MS = 5000
/** So a roster broadcast cannot grow without limit, and neither can what the room holds. */
const MAX_PARK_CLIENTS = Number(process.env.MAX_PARK_CLIENTS || 24)
/**
 * ⚠️ POSITION IS A FIREHOSE AND NEEDS ITS OWN CEILING. The client sends about fifteen a second;
 * a browser console can send ten thousand. Same sliding window as chat, sized for the real
 * client with room to spare, and dropped silently for the same reason.
 */
const WALK_BURST = 45
const WALK_WINDOW_MS = 1000
/**
 * How long a socket may stand in a park without having proved it belongs there.
 *
 * ⚠️ THE PROOF ARRIVES AFTER THE JOIN AND CANNOT ARRIVE BEFORE IT. NetClient sends its hello
 * and then its token, and verifying the token is a round trip to Supabase — so there is always a
 * window where somebody is in the room and not yet vouched for. The window is what is bounded
 * here; what happens INSIDE it is bounded by broadcastPark, which sends them nothing.
 *
 * ⚠️ AND IT IS THE `auth` FRAME'S WINDOW FOR ASKING AGAIN, in every kind of room. A check that
 * Supabase did not answer is retried only while it would start inside this many ms of the frame
 * (server/lib/signIn.mjs's nextTry), so a sign-in is settled by about the time the park says
 * who it is for — and one that lands a moment after still lets them in, because the roster
 * clears the message on the client.
 *
 * Shortened by the environment for a test, never lengthened, as OUTBOUND_TIMEOUT_MS is.
 */
const PARK_VOUCH_MS = Math.min(12000, Number(process.env.PARK_VOUCH_MS) || 12000)
/** How many rooms may exist at once. See the room-leak note in the hello handler. */
const MAX_ROOMS = Number(process.env.MAX_ROOMS || 500)
/**
 * How fast one address may open sockets, and how many may be open at once.
 *
 * MAX_ROOMS bounds what a flood can allocate; it does nothing about the flood itself. Opening
 * and dropping sockets costs a TLS handshake and an event-loop slot each, and every one of
 * them is unauthenticated — so the ceiling has to sit in front of the handshake, not after it.
 *
 * Sized against real use, not a guess: the shipped client opens ONE socket per room join, and
 * the busiest hour this relay has ever seen is a single player finishing 13 rounds. Thirty a
 * minute is far above anything a person produces and far below what a script needs.
 */
const CONN_BURST = Number(process.env.CONN_BURST || 30)
/** Total connections a minute, across everyone — the backstop for a forged address. */
const CONN_BURST_GLOBAL = Number(process.env.CONN_BURST_GLOBAL || 240)
const CONN_WINDOW_MS = Number(process.env.CONN_WINDOW_MS || 60000)
const MAX_CLIENTS = Number(process.env.MAX_CLIENTS || 400)
/** Whether x-forwarded-for can be believed. True on Render; false if exposed directly. */
const TRUST_PROXY = process.env.TRUST_PROXY !== 'false'

// Supabase env (server-side). These should be configured in Render:
// SUPABASE_URL, SUPABASE_ANON_KEY
const SUPABASE_URL = process.env.SUPABASE_URL || ''
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || ''
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const SCHED_INTERVAL_MS = Number(process.env.SCHEDULE_TICK_MS || 30000)
const SCHEDULE_BATCH_SIZE = Number(process.env.SCHEDULE_BATCH_SIZE || 50)

function createSupabaseServiceClient() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/**
 * ⚠️ `run_due_scheduled_trades` DOES NOT EXIST in the database, and neither does the
 * `finance.scheduled_trades` table it was meant to drain. Checked across every schema on
 * 2026-08-21: no such function, no such table. The feature was documented in
 * docs/supabase-contract.md and wired up here, but never actually shipped server-side.
 *
 * Left running, this fired every 30 seconds forever — roughly 2,880 failed service-role calls a
 * day, each logging an error line. That is Render CPU and log volume spent on nothing, and a
 * steady drip of noise that would bury a real error.
 *
 * So the tick DISABLES ITSELF the first time the function turns out to be missing, rather than
 * being deleted: if the feature is ever built, a restart picks it straight back up. Any other
 * error still just logs, because a transient failure should not switch the scheduler off.
 */
let schedulerTimer = null
let schedulerOff = false

function isMissingFunction(error) {
  const code = String(error?.code || '')
  const msg = String(error?.message || error || '')
  // PostgREST: PGRST202 = no matching function; Postgres: 42883 = undefined_function
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    /could not find the function|does not exist/i.test(msg)
  )
}

async function runDueScheduledTradesTick(sb) {
  if (!sb || schedulerOff) return
  try {
    const { data, error } = await sb.rpc('run_due_scheduled_trades', {
      limit_count: SCHEDULE_BATCH_SIZE,
    })
    if (error) {
      if (isMissingFunction(error)) {
        schedulerOff = true
        if (schedulerTimer) clearInterval(schedulerTimer)
        console.warn(
          '[ws][scheduler] run_due_scheduled_trades does not exist — scheduler stopped. ' +
            'Build the function and restart to re-enable.',
        )
        return
      }
      console.error('[ws][scheduler] run_due_scheduled_trades failed', error.message || error)
      return
    }
    const processed = Number(data?.processed ?? 0)
    const done = Number(data?.done ?? 0)
    const failed = Number(data?.failed ?? 0)
    if (processed > 0 || done > 0 || failed > 0) {
      console.log(`[ws][scheduler] processed=${processed} done=${done} failed=${failed}`)
    }
  } catch (err) {
    console.error('[ws][scheduler] unexpected error', err)
  }
}

/** Room state structure */
const rooms = new Map()
// rooms.set(roomId, {
//   clients: Map<id, ws>,
//   hostId,
//   settings,
//   seed,
//   roundId,
//   visitorCounter,
//   state: Map<id, { name?: string, ready?: boolean, spectate?: boolean, lastScore?: number, finished?: boolean }>,
//   round: {
//     active: boolean,
//     id: string | null,
//     participants: Set<string>, // frozen for the duration of the round (except disconnects)
//     finished: Set<string>, // participants that have sent a terminal "over" (or been dropped)
//     finishOrder: string[],
//     finalizing?: boolean,
//     finalized?: boolean,
//   },
//   meta: { name: string, public: boolean, createdAt: number }
// })

/**
 * Open rooms by kind, for /relay-config. Every room that is not a park, a bout or a Lab table is
 * a Snake room — that is how `hello` treats an id it has no special rule for. `labLive` counts
 * the Lab rooms two different people have been let into, which are the ones LAB.rooms caps.
 */
function roomCounts() {
  const n = { snake: 0, park: 0, bout: 0, lab: 0, labLive: 0 }
  for (const [roomId, room] of rooms) {
    if (room.lab) {
      n.lab++
      if (isLive(labVouched(room))) n.labLive++
    } else n[isPark(roomId) ? 'park' : isBout(roomId) ? 'bout' : 'snake']++
  }
  return n
}

/** The account id of every socket let into a Lab room, one per socket: a second tab twice. */
function labVouched(room) {
  const uids = []
  for (const cid of room.clients.keys()) {
    const st = room.state.get(cid)
    if (st?.vouched) uids.push(st.uid)
  }
  return uids
}

/** labVouched for every Lab room on the relay but `room`: what the door's relay-wide limits read. */
function labElsewhere(room) {
  const out = []
  for (const r of rooms.values()) if (r.lab && r !== room) out.push(labVouched(r))
  return out
}

/**
 * The same, with each of those rooms' arrivals still being checked: every place an account holds
 * elsewhere, which its next arrival is counted against before it may queue (labDoor's doorFor).
 */
function labHeldElsewhere(room) {
  const out = []
  for (const r of rooms.values()) if (r.lab && r !== room) out.push(r.lab.door.held(labVouched(r)))
  return out
}

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID()
  return crypto.randomBytes(16).toString('hex')
}

function pickHost(room) {
  const ids = Array.from(room.clients.keys())
  if (!ids.length) return null
  // Prefer existing host if still connected
  if (room.hostId && room.clients.has(room.hostId)) return room.hostId
  room.hostId = ids[0]
  return room.hostId
}

function broadcast(room, payload, exceptId) {
  const str = JSON.stringify(payload)
  for (const [id, ws] of room.clients) {
    if (ws.readyState === ws.OPEN && id !== exceptId) {
      try {
        ws.send(str)
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * Like broadcast, but only to people the park has let in.
 *
 * ⚠️ SILENCE IS THE POINT, NOT THE REFUSAL. Refusing to RELAY a stranger's creature stops them
 * drawing on everybody's screen, and does nothing at all about them sitting in the room watching
 * whose creatures are there and where they are walking. A park that admits lurkers has not been
 * made members-only; it has been made members-write.
 */
function broadcastVouched(room, payload, exceptId) {
  const str = JSON.stringify(payload)
  for (const [id, ws] of room.clients) {
    if (ws.readyState !== ws.OPEN || id === exceptId) continue
    if (!room.state.get(id)?.vouched) continue
    try {
      ws.send(str)
    } catch {
      /* ignore */
    }
  }
}

function send(ws, payload) {
  try {
    ws.send(JSON.stringify(payload))
  } catch {
    /* ignore */
  }
}

function makeSeed(room) {
  // Random seed for engine; store for potential debugging
  room.seed = Math.floor(Math.random() * 1e9)
  const settings = room.settings || DEFAULT_SETTINGS
  const roundId = room.roundId || uuid() // fallback (should already exist post-restart)
  const seedData = { seed: room.seed, settings }
  /**
   * Race apples ride ALONG WITH the seed rather than in a message after it.
   *
   * They used to be a separate broadcast, and the board started empty for a second or two:
   * the seed makes the client throw its engine away and build a new one, so an apple list that
   * arrives around the same moment lands on whichever engine happens to exist right then.
   * Carrying them in the seed makes the round and its apples one atomic thing — there is no
   * ordering left to get wrong.
   */
  if (settings.race) {
    startRace(room)
    seedData.apples = room.apples
  }
  // Tron's board is empty at the start by definition — the trails ARE the round — so there is
  // nothing to send with the seed, only state to clear.
  /**
   * Distinct starting cells whenever snakes can collide with each other — which is tron OR
   * solid bodies, not tron alone.
   *
   * Every engine spawns on the middle square facing right. That is invisible while boards are
   * private, and fatal the moment they aren't: with crash on, every player begins stacked on one
   * cell travelling the same way, so a race ended in a pile-up before anyone had turned. Tron got
   * starts when it was built; solid bodies arrived later and inherited the bug.
   */
  if (settings.solidBodies) room.crashed = new Set()
  if (settings.tron) startTron(room)
  if (settings.tron || settings.solidBodies) seedData.starts = tronStarts(room)
  return { type: 'seed', roundId, seedData }
}

/* ── race mode: the relay owns the apples ────────────────────────────────────
 * In classic, every client spawns its own apples from a shared seed. The seed makes the
 * STARTING board identical, but each client respawns when ITS player eats, so the boards drift
 * apart the moment anyone scores. That's fine for "same course, separate runs" and it is not a
 * race: nobody can take an apple from anybody.
 *
 * Race makes the apples shared, and shared state needs one owner. This is it. Clients claim an
 * apple; the relay decides who got there first, and the score it keeps is the one the winner is
 * judged on — a client that grew optimistically and lost the race still doesn't score for it.
 */

/** mulberry32, same as the client's, so a room's apples are reproducible from its seed. */
function makeRand(seed) {
  let t = seed >>> 0
  return function rand() {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function spawnApples(room) {
  const grid = (room.settings || DEFAULT_SETTINGS).grid || 30
  const want = (room.settings || DEFAULT_SETTINGS).apples || 2
  /**
   * ⚠️ SNAKES COUNT AS TAKEN, not just other apples — this checked apples alone and nothing
   * else, so the relay would drop an apple straight inside somebody's snake. Reported from a
   * race: "apple spawned inside one of our snakes".
   *
   * The relay already knows every body: st.body is the player's CURRENT occupancy as cell keys,
   * replaced on every preview (see the state handler), which is exactly what solid-bodies
   * collision reads. It was simply never consulted here.
   *
   * Skipped, deliberately, and for the same reasons the collision check skips them: spectators
   * occupy nothing, and a disconnected or crashed player is not on the board — room.state is
   * never deleted on disconnect, so without those two an abandoned tab would keep a slice of
   * the board apple-free for the rest of the round.
   *
   * ⚠️ room.crashed only exists in solid-bodies rooms, so it is checked rather than assumed.
   * Missing bodies degrade to the old behaviour rather than throwing.
   */
  const occupied = new Set()
  if (room.state) {
    for (const [pid, pst] of room.state) {
      if (!pst || !Array.isArray(pst.body) || pst.spectate) continue
      if (room.clients && !room.clients.has(pid)) continue
      if (room.crashed && room.crashed.has(pid)) continue
      for (const k of pst.body) occupied.add(k)
    }
  }
  const taken = (p) =>
    room.apples.some((a) => a.x === p.x && a.y === p.y) || occupied.has(cellKey(p.x, p.y))
  // Bounded: a full board would otherwise spin here forever.
  let guard = grid * grid * 4
  while (room.apples.length < want && guard-- > 0) {
    const p = { x: Math.floor(room.rand() * grid), y: Math.floor(room.rand() * grid) }
    if (!taken(p)) room.apples.push(p)
  }
}

/* ── tron: the relay owns the trails ─────────────────────────────────────────
 * Ghost snakes are drawn but not solid, because collision needs an arbiter and a phantom death
 * from someone else's lag feels terrible. Tron is the mode where they ARE solid, so it needs
 * that arbiter — and this is the same shape as apples: one owner, clients claim, relay decides.
 *
 * Each move a client claims the cell it is entering. Taken already, by anyone including itself?
 * That client crashed. Free? The cell becomes trail and everyone is told to draw it.
 *
 * This works here because the round trip is well under one tick (~32ms measured against the
 * deployed relay, versus 110ms a tick at normal speed), so a claim resolves before the player's
 * next move. It would be the wrong design on a slow link, where you would die a tick after the
 * fact for a cell that looked empty.
 */

function startTron(room) {
  // A Map, not a Set: the cell has to remember WHOSE line it is, because whether a rival's
  // trail is lethal is a setting. Without an owner the relay can only answer "is this taken",
  // which is the wrong question when only your own line kills you.
  room.trail = new Map()
  room.crashed = new Set()
}

/**
 * Where each player starts when snakes can hit each other.
 *
 * Every snake is spawned on the middle cell, which is fine when boards are private — in classic
 * and race you each have your own copy of the grid. Tron shares one board, so identical starts
 * mean everyone is stacked on the same square and the round is decided on tick one. Riders are
 * spread evenly around a circle, each facing along it, so nobody begins pointed at a wall or at
 * somebody's face.
 */
function tronStarts(room) {
  const grid = (room.settings || DEFAULT_SETTINGS).grid || 30
  const ids = Array.from(room.clients.keys()).filter((pid) => !(room.state.get(pid) || {}).spectate)
  const r = Math.max(3, Math.floor(grid / 3))
  const mid = Math.floor(grid / 2)
  const starts = {}
  ids.forEach((pid, i) => {
    const a = (i / Math.max(1, ids.length)) * Math.PI * 2
    const x = Math.min(grid - 1, Math.max(0, Math.round(mid + Math.cos(a) * r)))
    const y = Math.min(grid - 1, Math.max(0, Math.round(mid + Math.sin(a) * r)))
    /**
     * Tangent to the circle, SNAPPED TO ONE AXIS: everyone sets off the same way round, so the
     * opening is a chase rather than a head-on.
     *
     * Rounding both components independently produced diagonals — a start of (1,-1) came out of
     * the very first test — and a snake has no diagonal. Taking whichever component is larger
     * gives the nearest legal heading.
     */
    const tx = -Math.sin(a)
    const ty = Math.cos(a)
    const dir =
      Math.abs(tx) >= Math.abs(ty) ? { x: tx >= 0 ? 1 : -1, y: 0 } : { x: 0, y: ty >= 0 ? 1 : -1 }
    starts[pid] = { x, y, dir }
  })
  return starts
}

const cellKey = (x, y) => x + ',' + y

/**
 * Who is still riding.
 *
 * Two things this must NOT do. It must not count people who merely have the page open: a round's
 * participants are frozen at the start, so somebody sitting in the lobby or who joined midway
 * would otherwise keep the round alive forever because they can never crash. And it must not
 * count people who have gone: room.state is deliberately never deleted on disconnect, so a
 * departed player would linger as an eternal survivor.
 */
function stillRiding(room) {
  const r = room.round
  const pool =
    r && r.active && r.participants && r.participants.size
      ? Array.from(r.participants)
      : Array.from(room.clients.keys())
  return pool.filter(
    (pid) =>
      room.clients.has(pid) && !room.crashed.has(pid) && !(room.state.get(pid) || {}).spectate,
  )
}

/** Start a race round: fresh apples, scores back to zero. */
function startRace(room) {
  room.rand = makeRand(room.seed || 1)
  room.apples = []
  room.raceScores = new Map()
  room.raceWinner = null
  spawnApples(room)
}

function raceScorePayload(room) {
  const target = (room.settings || DEFAULT_SETTINGS).raceTarget || 50
  const scores = []
  for (const [id, score] of room.raceScores || []) {
    scores.push({ id, name: (room.state.get(id) || {}).name, score })
  }
  scores.sort((a, b) => b.score - a.score)
  return { type: 'race', scores, target, ...(room.raceWinner ? { winner: room.raceWinner } : {}) }
}

/**
 * Returns { items, reason }. `items` is null when nothing was written, and `reason` always says
 * why in a word.
 *
 * ⚠️ EVERY FAILURE PATH REPORTS. Two of them used to `return null` in silence — an unconfigured
 * relay and a response that was not an array — so a round that vanished looked exactly like one
 * that saved, from the log as well as the screen. The reason travels back to the client and is
 * shown under the results, deliberately coarse: enough to tell a misconfiguration from a
 * rejection without putting a status line from someone else's server into a game UI.
 */
async function finalizeRoundOnSupabase(roomId, roundId, gameMode, baseItems) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error('[ws] finalize skipped — relay has no SUPABASE_URL / SUPABASE_ANON_KEY')
    return { items: null, reason: 'relay-unconfigured' }
  }
  const payload = {
    p_room_id: roomId,
    p_round_id: roundId,
    p_game_mode: gameMode || 'survival',
    p_items: baseItems.map((row) => ({
      id: String(row.id),
      name: row.name,
      score: Number(row.score || 0),
      finishIdx: Number(row.finishIdx ?? 9999),
    })),
    /**
     * The vouching half of the contract. finalize_round_rpc reads these as tmp_claims and
     * credits a claimed handle only when the id here matches the account that owns the name.
     * Rows without a userId are still sent — an unclaimed handle needs no proof — and the RPC
     * skips crediting anyone whose claim is absent, exactly as before.
     */
    p_players: baseItems.map((row) => ({
      id: String(row.id),
      name: row.name,
      ...(row.userId ? { userId: String(row.userId) } : {}),
    })),
  }
  try {
    /**
     * Called with the SERVICE ROLE key, not the anon key.
     *
     * This function writes the leaderboard, the trophies AND `player_registry`, which is where
     * names are reserved — so an anonymous caller could forge results and squat nicknames that
     * belong to real people. The anon key is public by design, so "only the relay calls this"
     * was a convention, not a rule.
     *
     * Using the service key lets EXECUTE be revoked from anon and authenticated, which turns it
     * into a rule. Falls back to anon so a relay without the key keeps working — but that is a
     * misconfiguration worth shouting about, because the revoke will make it fail.
     */
    if (!SUPABASE_SERVICE_ROLE_KEY) {
      console.warn(
        '[ws] finalize_round_rpc falling back to the ANON key — set SUPABASE_SERVICE_ROLE_KEY',
      )
    }
    const finalizeKey = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/finalize_round_rpc`, {
      method: 'POST',
      headers: {
        apikey: finalizeKey,
        Authorization: `Bearer ${finalizeKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    })
    if (!res.ok) {
      console.error('[ws] finalize_round_rpc HTTP error', res.status, await res.text())
      return { items: null, reason: `rejected-${res.status}` }
    }
    const data = await res.json()
    if (!Array.isArray(data)) {
      console.error('[ws] finalize_round_rpc returned a non-array body', typeof data)
      return { items: null, reason: 'bad-response' }
    }
    return { items: data, reason: null }
  } catch (err) {
    console.error('[ws] finalize_round_rpc exception', err?.name || err)
    return { items: null, reason: 'unreachable' }
  }
}

/**
 * Which board a round belongs on.
 *
 * ⚠️ Mirrors modeKeyFor in src/game/leaderboard.ts — change both together. It cannot be imported
 * (that file is client TypeScript), and the two disagreeing would put multiplayer rounds on a
 * different board from solo runs played under the same rules, which is worse than either choice
 * alone.
 *
 * Only the rule-changing modes split the board. Hunger, apple count, grid and speed are
 * modifiers: a key per combination shatters one leaderboard into dozens holding a single entry
 * each. tron wins over race for the same reason it does on the client — a tron round can carry
 * race scoring, but the trails are what decide how it is played.
 */
async function tryFinalize(room, roomId) {
  const r = room.round
  if (!r || !r.active || !r.id) return
  // Guard against duplicate finalization for the same (room, round)
  if (r.finalizing || r.finalized) return
  const parts = Array.from(r.participants || [])
  if (parts.length === 0) return
  // Ensure all participants have finished using the round-local finished set.
  // Spectators and non-participants are never considered here.
  if (!r.finished) r.finished = new Set()
  for (const pid of parts) {
    if (!r.finished.has(pid)) return
  }
  r.finalizing = true
  // Build base results {id,name,score,finishIdx}
  const base = parts.map((pid) => {
    const st = room.state.get(pid) || {}
    const name = (st.name || 'Player').trim()
    const score = Number(st.lastScore || 0)
    const idx = r.finishOrder.indexOf(pid)
    // userId is only ever present because this socket proved it — see the 'auth' handler
    return { id: pid, name, score, finishIdx: idx >= 0 ? idx : 9999, userId: st.userId || null }
  })
  base.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.finishIdx - b.finishIdx))
  // Default local placement (used if Supabase is unavailable)
  let items = []
  let prevScore = null
  let prevPlace = 0
  for (let i = 0; i < base.length; i++) {
    const row = base[i]
    const place = prevScore !== null && row.score === prevScore ? prevPlace : i + 1
    items.push({ id: row.id, name: row.name, score: row.score, place })
    prevScore = row.score
    prevPlace = place
  }
  let awarded = false
  // Attempt server-owned Supabase finalize_round_rpc; idempotent in DB
  // ⚠️ was hardcoded 'survival', so every race and tron round ever recorded was filed as a
  // survival score and compared against runs it has nothing in common with
  const finalizeOutcome = await finalizeRoundOnSupabase(
    roomId,
    r.id,
    boardModeFor(room.settings),
    base,
  )
  const rpcResults = finalizeOutcome.items
  let awardedReason = finalizeOutcome.reason
  if (Array.isArray(rpcResults) && rpcResults.length) {
    items = rpcResults.map((row) => ({
      id: String(row.id),
      name: String(row.name || 'Player'),
      score: Number(row.score || 0),
      place: Number(row.place || 0) || 0,
      // whether THIS player's score reached the leaderboard. A claimed handle whose session
      // could not be verified is skipped by design, and the round still saves — so "the round
      // was recorded" and "your score was kept" are different answers and must be reported
      // separately. Older relays did not send it; the client treats absent as "no news".
      credited: row.credited !== false,
    }))
    awarded = true
    awardedReason = null
  } else if (!awardedReason) {
    awardedReason = 'empty-result'
  }
  const payload = {
    type: 'results',
    roundId: r.id,
    total: items.length,
    awarded,
    ...(awarded ? {} : { awardedReason }),
    items,
  }
  // Broadcast unified results to all clients
  broadcast(room, payload)
  // Mark round inactive until next restart; exactly-once guard
  r.active = false
  r.finalized = true
  r.finalizing = false
}

/**
 * Rescue rounds that can never finish on their own.
 *
 * A player whose socket stays open but who stops sending — a frozen tab, a phone put to
 * sleep, a laptop lid closed — leaves the round un-finalizable forever, and everyone
 * else's scores die with it when the room is eventually dropped.
 *
 * Keyed on SILENCE, not elapsed time, and that distinction is the whole safety argument:
 * a client that is actually playing sends `tick` every game tick and `preview` every
 * animation frame, so it is impossible for someone still playing to trip this. Only a
 * client that has said nothing for two solid minutes is treated as gone, and it keeps the
 * last score they were seen playing — the same rule as a clean disconnect.
 */
const STUCK_IDLE_MS = Number(process.env.STUCK_IDLE_MS || 120000)
// Check often enough that the rescue actually lands near the threshold rather than up to a
// sweep late — and so a shorter threshold stays meaningful instead of being rounded away.
const STUCK_SWEEP_MS = Math.max(1000, Math.min(15000, Math.floor(STUCK_IDLE_MS / 2)))

async function sweepStuckRounds() {
  const now = Date.now()
  for (const [roomId, room] of rooms) {
    const r = room.round
    if (!r || !r.active || r.finalizing || r.finalized) continue
    if (!r.participants || r.participants.size === 0) continue
    if (!r.finished) r.finished = new Set()
    let rescued = false
    for (const pid of r.participants) {
      if (r.finished.has(pid)) continue
      const st = room.state.get(pid) || {}
      const seen = Number(st.lastSeen || 0)
      if (seen && now - seen > STUCK_IDLE_MS) {
        r.finished.add(pid) // keeps st.lastScore, same as a disconnect
        rescued = true
        if (WS_DEBUG) console.log(`[ws] stuck participant ${pid} in ${roomId} — treating as gone`)
      }
    }
    if (rescued) await tryFinalize(room, roomId)
  }
}

setInterval(() => {
  void sweepStuckRounds()
}, STUCK_SWEEP_MS).unref?.()

/**
 * Short-lived TURN credentials, minted here because the API token cannot go in the browser.
 *
 * WHY TURN AT ALL: without a relay, two people whose networks both refuse direct connections
 * simply never connect — the call reports "Some networks block direct calls", which is honest
 * but unfixable from the client. TURN forwards their media through Cloudflare instead. Only the
 * minority of connections that cannot go peer-to-peer ever use it.
 *
 * Credentials are short-lived by design: they are handed to the browser, so a long-lived one is
 * a long-lived secret sitting in someone's dev tools. The API token itself never leaves here.
 *
 * Unconfigured is not an error. Without the env vars this returns the plain STUN list and calls
 * work exactly as they did before — which keeps the relay deployable without a Cloudflare
 * account at all.
 */
const TURN_KEY_ID = process.env.CF_TURN_KEY_ID || ''
const TURN_API_TOKEN = process.env.CF_TURN_API_TOKEN || ''
/** an hour is plenty for a call and short enough that a leaked credential is worth little */
const TURN_TTL = Number(process.env.CF_TURN_TTL || 3600)
const FALLBACK_ICE = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]

/** cached because every joiner asks, and the credentials are valid for the whole TTL anyway */
let iceCache = { at: 0, servers: null }

async function iceServers() {
  if (!TURN_KEY_ID || !TURN_API_TOKEN) return FALLBACK_ICE
  // re-mint at half life, so nobody is ever handed one that expires mid-call
  if (iceCache.servers && Date.now() - iceCache.at < (TURN_TTL * 1000) / 2) return iceCache.servers
  try {
    const r = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${TURN_KEY_ID}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TURN_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: TURN_TTL }),
        signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
      },
    )
    if (!r.ok) throw new Error(`turn ${r.status}`)
    const data = await r.json()
    const servers = Array.isArray(data?.iceServers)
      ? data.iceServers
      : data?.iceServers
        ? [data.iceServers]
        : null
    if (!servers) throw new Error('turn: unexpected shape')
    iceCache = { at: Date.now(), servers }
    return servers
  } catch (err) {
    // A relay we cannot reach must not take calls down with it: fall back to STUN, which is
    // exactly the behaviour before TURN existed.
    console.error('[ice] falling back to STUN:', err?.message || err)
    return FALLBACK_ICE
  }
}

/**
 * Account-wide TURN usage, straight from Cloudflare.
 *
 * The client can measure its OWN relayed bytes from getStats, but that is one device's view of
 * a bill that covers everyone. This is Cloudflare's own accounting — the same numbers they
 * charge from — so it is both account-wide and authoritative.
 *
 * Costs nothing per call: it is one query, made only when someone opens the usage panel, and
 * cached for a quarter of an hour on top of that. Nothing is added to the call path, which is
 * the part that must stay cheap.
 *
 * Needs a token with the Account Analytics permission — NOT the TURN key token, which can only
 * mint credentials. Unset means the endpoint politely says so and the UI falls back.
 */
/**
 * Who is asking?
 *
 * Both endpoints below were wide open when written, and neither should be:
 *  - `/ice` HANDS OUT TURN CREDENTIALS. Anyone who could curl it could relay their own traffic
 *    through this Cloudflare account, on our quota and eventually our bill.
 *  - `/usage` reports what the account has spent, which is nobody else's business.
 *
 * Verified against Supabase rather than with a shared secret, because the browser already holds
 * a session and a secret shipped to the browser is not a secret. Cached briefly so a busy call
 * doesn't re-verify the same token on every request.
 */
const tokenCache = new Map()
const TOKEN_TTL = 60_000

function bearer(req) {
  const raw = req.headers?.authorization || ''
  return raw.startsWith('Bearer ') ? raw.slice(7) : ''
}

/**
 * Verify a bare access token and return the user it belongs to, or null.
 *
 * Split out of the HTTP side's check so the WebSocket side can use it too: a socket has no Authorization
 * header, but a signed-in player still needs to be able to prove who they are — without that,
 * finalize_round_rpc refuses to credit any claimed handle and multiplayer results go nowhere.
 *
 * ⚠️ The token is checked against Supabase, never decoded and believed here, and the id it
 * yields is never taken from the client's own message. That distinction is the whole point:
 * accepting a userId the client typed would let anyone post scores to anyone's handle, which is
 * exactly what the RPC's claimed-handle rule exists to prevent.
 *
 * Every caller asks `tokenAnswer`, which also says how SURE a null user is
 * (server/lib/supabaseAnswer.mjs):
 * 'no' when Supabase refused the token, 'unsure' when it could not be asked. A door that turns
 * people away with words needs the difference, and so does one that is only ever asked once:
 * the WebSocket `auth` frame asks again on 'unsure' (server/lib/signIn.mjs), and the HTTP routes
 * answer it with a 503 "could not check" rather than as a refusal (server/lib/adminCheck.mjs).
 */
async function tokenAnswer(token) {
  /* no token, or one no real session could have: definite, and never worth a round trip */
  if (!token) return { user: null, sure: 'no' }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return { user: null, sure: sureOf(null) }
  /**
   * ⚠️ THE LENGTH IS CHECKED BEFORE ANYTHING ELSE, AND AN OVERSIZED TOKEN IS NEVER CACHED. A real
   * Supabase access token is a JWT of a few hundred bytes; there is no legitimate one anywhere
   * near this. Refusing first means a megabyte of junk costs a string compare instead of an
   * outbound round trip — and not caching it means the junk cannot take a slot in a bounded map,
   * which would otherwise let somebody push every real session out with garbage. The `auth`
   * frame has its own 4096 check at the call site; this is the one that covers every OTHER
   * caller, including the HTTP side (/ice and the import's commit, through tokenAnswer).
   */
  if (token.length > 4096) return { user: null, sure: 'no' }
  const hit = tokenCache.get(token)
  if (hit && Date.now() - hit.at < hit.keep) return hit.answer
  let answer
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    })
    const sure = sureOf(r.status)
    if (sure !== 'yes') answer = { user: null, sure }
    else {
      const user = await r.json()
      answer = user?.id ? { user, sure: 'yes' } : { user: null, sure: 'no' }
    }
  } catch (err) {
    return { user: null, sure: sureOf(err) }
  }
  /**
   * ⚠️ A REFUSAL IS CACHED TOO — BUT ONLY A SURE ONE. An expired token is the common case — a
   * tab left open overnight retries on every frame — and each retry was a fresh call to
   * Supabase for an answer that cannot change until the token does. Caching the 'no' for the
   * same minute makes a stale tab cost one round trip rather than hundreds, and makes a
   * deliberate flood of one bad token cost one as well.
   *
   * ⚠️ AND A 5xx WAS CACHED AS ONE, UNTIL 23 Nov 2026. This used to cache on `!r.ok`, so a second
   * of Supabase trouble refused that token for the next sixty, to someone who had done nothing
   * wrong. 'unsure' is never kept: it is the one answer that asking again can change, and the
   * auth frame's own allowance (one in flight, five a minute) is what bounds the asking.
   *
   * ⚠️ AND A YES IS KEPT NO LONGER THAN THE TOKEN LIVES (keepYes). Until 26 Nov 2026 it was kept
   * the minute whatever the token said, so one said yes to in its last minute was believed here
   * after it had expired, by this cache and nothing else — Supabase refused it everywhere. Every
   * `are_friends` asked with it was then a 401, which is unsure and never kept, and each of that
   * account's Lab door checks cost a round trip for an answer nobody could change. The token's
   * own `exp` is read only to forget it sooner, never to believe anything.
   */
  if (answer.sure !== 'unsure') {
    const at = Date.now()
    const keep = answer.sure === 'yes' ? keepYes(token, at, TOKEN_TTL) : TOKEN_TTL
    if (keep > 0) {
      tokenCache.set(token, { at, keep, answer })
      // the cache is per-token and unbounded otherwise; a call has a handful of tokens at most
      capMap(tokenCache, 200)
    } else tokenCache.delete(token)
  }
  return answer
}

/**
 * Is this account in good standing?
 *
 * ⚠️ AN ACCOUNT EXISTING IS NOT AN ACCOUNT IN GOOD STANDING, and for a room that carries drawings
 * onto other people's screens the difference is the whole point of having a door. Suspension is
 * the database's own rule — `is_suspended`, the same function the site asks — rather than a copy
 * of it kept here, for the same reason `is_admin` is asked rather than reimplemented: a second
 * copy of a rule is a second place for it to be out of date.
 *
 * ⚠️ REFUSES ON DOUBT, unlike the token check. If Supabase cannot be reached, a token cannot be
 * verified at all and nobody gets in — so the failure is already closed. Here the token is good
 * and only the standing is unknown, and the safe answer for a room somebody's family is in is to
 * wait rather than to wave them through.
 *
 * `standingAnswer` says which kind of no it was, as `tokenAnswer` does: 'no' for a suspended
 * account (or a refused token), 'unsure' when nobody could be asked. Both callers — the Lab's
 * door and the `auth` frame (signInStep) — let somebody in on 'yes' alone; the `auth` frame asks
 * again on 'unsure', and neither ever reads it as a yes.
 *
 * ⚠️ ONLY A 2xx IS CACHED, as before, because only a 2xx is a fact about THE PERSON. The cache is
 * keyed by user, and a 401 here is about the token in hand — keeping it would refuse that
 * person's next, perfectly good token for a minute.
 *
 * ⚠️ AND ONLY A 2xx THAT SAYS SOMETHING IS AN ANSWER (standingOf). Until 27 Nov 2026 a 2xx NULL
 * counted as good standing — the one way through this door that failed OPEN. It is 'unsure' now:
 * never cached, asked again by the auth frame's retry, and never a yes.
 */
const standingCache = new Map()

async function standingAnswer(token, userId) {
  if (!userId) return 'no'
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return sureOf(null)
  const hit = standingCache.get(userId)
  if (hit && Date.now() - hit.at < TOKEN_TTL) return hit.answer
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_suspended`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ p_user_id: userId }),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    })
    const sure = sureOf(r.status)
    if (sure !== 'yes') return sure
    const answer = standingOf(r.status, await r.json())
    if (answer === 'unsure') return answer
    standingCache.set(userId, { at: Date.now(), answer })
    capMap(standingCache, 200)
    return answer
  } catch (err) {
    return sureOf(err)
  }
}

/**
 * Are these two accounts friends? 'yes' | 'no' | 'unsure', asked as `me`, with my own token.
 *
 * The database's own rule, `are_friends`, rather than a copy of it here — the same reason
 * `is_suspended` and `is_admin` are asked. It answers when the caller is one of the pair, and `me`
 * is always the id Supabase gave for the token in hand, never one the client sent.
 *
 * ⚠️ ONLY A 2xx IS AN ANSWER ABOUT THE PAIR, so ONLY a 2xx can be a no. sureOf would call a 401
 * 'no', and here that would be a refused TOKEN told to somebody as "not your friend" — the one
 * sentence this door must never say wrongly. A NULL body (are_friends' "not your business") is
 * unsure for the same reason.
 *
 * ⚠️ CACHED BY THE PAIR, SORTED, and only when definite. A friendship is a fact about two people
 * whichever of them asks, so Ann asking about Bo answers Bo asking about Ann; an unsure is the one
 * answer that asking again can change, so it is never kept. A friendship ended inside the minute
 * is still believed for the rest of it — as a park's vouching is never re-checked at all.
 */
const friendCache = new Map()

async function friendAnswer(token, me, other) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return sureOf(null)
  const key = me < other ? `${me} ${other}` : `${other} ${me}`
  const hit = friendCache.get(key)
  if (hit && Date.now() - hit.at < LAB.friendTtl) return hit.answer
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/are_friends`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ u1: me, u2: other }),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    })
    if (sureOf(r.status) !== 'yes') return 'unsure'
    const body = await r.json()
    const answer = body === true ? 'yes' : body === false ? 'no' : 'unsure'
    if (answer !== 'unsure') {
      friendCache.set(key, { at: Date.now(), answer })
      capMap(friendCache, LAB.friendMax)
    }
    return answer
  } catch {
    return 'unsure'
  }
}

/** Admin per the database's own rule (is_admin -> admin_users), never a copy of it here. */
/**
 * ⚠️ 'yes', 'no' OR 'unsure' — NEVER false FOR AN OUTAGE. This answered false for a 5xx, a timeout
 * and a throw exactly as for a real "not an admin", so a Supabase blip told the admin "admin only"
 * on every admin route (server/lib/adminCheck.mjs says the rest). No token, or a relay with no
 * Supabase configured, is a definite no: neither can ever become a yes by asking again.
 */
async function adminAnswer(req) {
  const token = bearer(req)
  if (!token || !SUPABASE_URL || !SUPABASE_ANON_KEY) return 'no'
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_admin`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    })
    return adminOf(r.status, r.ok ? await r.json().catch(() => undefined) : null)
  } catch (err) {
    return adminOf(err, null)
  }
}

/** Answer a door's refusal: 403 for a real "not an admin", 503 "could not check" for a doubt. */
function refuse(res, answer) {
  const { status, body } = refusalFor(answer)
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

const CF_ACCOUNT_ID = process.env.CF_ACCOUNT_ID || ''
const CF_ANALYTICS_TOKEN = process.env.CF_ANALYTICS_TOKEN || ''
/**
 * ⚠️ TURN AND SFU SHARE THE 1,000 GB, AND THIS ASKED ABOUT ONE OF THEM. Cloudflare's Realtime
 * pricing is one allowance across both products — "SFU and TURN share this allowance; they do
 * not have independent free tiers" — so a panel built on the TURN dataset alone reports a
 * fraction of what the bill is measured against. Nothing on this site uses the SFU today, which
 * is exactly why it was easy to leave out and exactly why it has to be in: the figure's job is to
 * answer "am I about to be charged", and it cannot do that about a product it does not look at.
 *
 * ⚠️ AND IT IS BILLED ON EGRESS ONLY. `ingressBytes` is still fetched and still reported, because
 * what came IN is worth seeing — but it is not added to the billable total any more. Checked
 * against Cloudflare's own docs rather than assumed: billing is "based on data sent from
 * Cloudflare edge to your application", at $0.05/GB past the shared 1,000.
 */
const USAGE_QUERY = `query turnUsage($accountId: String!, $from: Date!, $to: Date!) {
  viewer {
    accounts(filter: { accountTag: $accountId }) {
      callsTurnUsageAdaptiveGroups(limit: 1000, filter: { date_geq: $from, date_leq: $to }) {
        sum { egressBytes ingressBytes }
      }
      callsSfuUsageAdaptiveGroups(limit: 1000, filter: { date_geq: $from, date_leq: $to }) {
        sum { egressBytes ingressBytes }
      }
    }
  }
}`

/**
 * R2, which is where the pictures live.
 *
 * ⚠️ TWO DATASETS, BECAUSE R2 BILLS TWO DIFFERENT THINGS. Storage is a GB-month figure and is
 * read as the MAX over the window (`r2StorageAdaptiveGroups` reports a level, not a flow, so
 * summing it would multiply one bucket by the number of days). Operations are a COUNT and are
 * read as the sum of `requests` grouped by `actionType` — which is the only way to split Class A
 * from Class B, because the two are priced an order of magnitude apart and the dataset does not
 * do the split for you.
 *
 * ⚠️ AND THE FILTER IS `datetime_*`, NOT `date_*`. The Calls datasets above take a `Date`; these
 * take a `Time`. A `date_geq` here is a GraphQL type error, which comes back as an `errors` array
 * and reads like a dead token.
 *
 * `metadataSize` is fetched beside `payloadSize` because R2 bills the sum of both, and a bucket
 * of small objects is mostly metadata. Omitting it is how a figure quietly runs under.
 */
const R2_QUERY = `query r2Usage($accountId: String!, $from: Time!, $to: Time!) {
  viewer {
    accounts(filter: { accountTag: $accountId }) {
      r2StorageAdaptiveGroups(limit: 1000, filter: { datetime_geq: $from, datetime_leq: $to }) {
        max { objectCount payloadSize metadataSize }
      }
      r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: $from, datetime_leq: $to }) {
        sum { requests }
        dimensions { actionType }
      }
    }
  }
}`

let usageCache = { at: 0, body: null }

async function turnUsage() {
  if (!CF_ACCOUNT_ID || !CF_ANALYTICS_TOKEN) {
    return { configured: false, reason: 'CF_ACCOUNT_ID / CF_ANALYTICS_TOKEN not set' }
  }
  if (usageCache.body && Date.now() - usageCache.at < 15 * 60_000) return usageCache.body
  const now = new Date()
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    .toISOString()
    .slice(0, 10)
  const to = now.toISOString().slice(0, 10)
  try {
    const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CF_ANALYTICS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: USAGE_QUERY,
        variables: { accountId: CF_ACCOUNT_ID, from, to },
      }),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    })
    /**
     * ⚠️ Check the HTTP status BEFORE trusting the body.
     *
     * GraphQL errors were handled, but a transport-level failure was not: a 401 or 403 from a
     * stale CF_ANALYTICS_TOKEN can answer with a body that has no `errors` array, in which case
     * `groups` falls through to [] and this reports egressBytes: 0 — "you have used nothing" —
     * and caches that for 15 minutes.
     *
     * Reporting zero usage when the real answer is unknown is the worst possible failure for
     * this endpoint, because its entire purpose is to answer "am I about to be charged". An
     * error says "go and look"; a confident zero says "no need".
     */
    if (!r.ok) {
      const detail = (await r.text().catch(() => '')).slice(0, 200)
      throw new Error(`cloudflare http ${r.status}${detail ? ` — ${detail}` : ''}`)
    }
    const data = await r.json()
    if (data?.errors?.length) throw new Error(data.errors[0]?.message || 'graphql error')
    const acct = data?.data?.viewer?.accounts?.[0] ?? {}
    let egress = 0
    let ingress = 0
    /* both products, because the free allowance is one allowance across both */
    for (const key of ['callsTurnUsageAdaptiveGroups', 'callsSfuUsageAdaptiveGroups']) {
      for (const g of acct[key] ?? []) {
        egress += Number(g?.sum?.egressBytes || 0)
        ingress += Number(g?.sum?.ingressBytes || 0)
      }
    }
    /**
     * ⚠️ `billableBytes` IS EGRESS ALONE, AND THE PANEL USED TO ADD THE PAIR. This comment said
     * "billed on the total moved through the relay", which is not what Cloudflare bills: the
     * charge is on data sent from their edge to the application. Adding ingress overstated the
     * figure — harmless in the sense that it only ever alarmed, and exactly the wrong direction
     * for a number somebody reads to decide whether to look at a dashboard.
     *
     * Both parts stay in the body. The old pair of fields stay too, under their old names, so a
     * browser running an older bundle keeps working rather than reporting nothing.
     */
    const body = {
      configured: true,
      from,
      to,
      egressBytes: egress,
      ingressBytes: ingress,
      billableBytes: egress,
    }
    usageCache = { at: Date.now(), body }
    return body
  } catch (err) {
    return { configured: true, error: String(err?.message || err) }
  }
}

let r2Cache = { at: 0, body: null }

/**
 * What R2 has stored and been asked to do this month.
 *
 * ⚠️ ITS OWN CACHE, NOT `turnUsage`'s, because one failing must not blank the other. They are two
 * GraphQL round trips to the same account with the same token; folding them into one body behind
 * one cache would mean a transient error on either reporting both as unknown for fifteen minutes.
 * The 15-minute window and the admin gate are the same.
 *
 * ⚠️ AND A MISSING FIELD IS `null`, NEVER 0. The whole lesson of the `!r.ok` paragraph above:
 * this endpoint exists to answer "am I about to be charged", so a confident zero is the one
 * answer it must never invent. If Cloudflare adds a field, renames a dataset, or the token loses
 * the R2 scope, the panel says "unknown" and the operator goes and looks.
 */
async function r2Usage() {
  if (!CF_ACCOUNT_ID || !CF_ANALYTICS_TOKEN) {
    return { configured: false, reason: 'CF_ACCOUNT_ID / CF_ANALYTICS_TOKEN not set' }
  }
  if (r2Cache.body && Date.now() - r2Cache.at < 15 * 60_000) return r2Cache.body
  const now = new Date()
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
  const to = now.toISOString()
  try {
    const r = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CF_ANALYTICS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: R2_QUERY,
        variables: { accountId: CF_ACCOUNT_ID, from, to },
      }),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    })
    if (!r.ok) {
      const detail = (await r.text().catch(() => '')).slice(0, 200)
      throw new Error(`cloudflare http ${r.status}${detail ? ` — ${detail}` : ''}`)
    }
    const data = await r.json()
    if (data?.errors?.length) throw new Error(data.errors[0]?.message || 'graphql error')
    const acct = data?.data?.viewer?.accounts?.[0]
    if (!acct) throw new Error('cloudflare returned no account')

    /* the two folds live in server/lib/r2ops.mjs, where a test can reach them -- the `max`
       versus `sum` decision and the Class A/B price list are both there, with the reasoning */
    const { bytes, objects } = r2Storage(acct.r2StorageAdaptiveGroups)
    const { classA, classB, freeOps, unknown } = r2Operations(acct.r2OperationsAdaptiveGroups)

    const body = {
      configured: true,
      from,
      to,
      bytes,
      objects,
      classA,
      classB,
      freeOps,
      /* an action neither list knows, priced as a write and named so it can be looked up rather
         than discovered on a bill */
      unknownActions: unknown.slice(0, 12),
    }
    r2Cache = { at: Date.now(), body }
    return body
  } catch (err) {
    return { configured: true, error: String(err?.message || err) }
  }
}

const server = createServer((req, res) => {
  /**
   * ⚠️ TWO VALUES, ON PURPOSE. `url` is the PATH, for routing; `rawUrl` still has the query
   * string, for anything that needs to read one.
   *
   * There used to be only the stripped one, and /import-trades read its `commit=1` flag off it —
   * a flag that could therefore never be true. Pressing Import parsed the file, reported a
   * dry-run summary and wrote nothing, which looks identical to a successful import that had
   * nothing to add. It cost an evening and a wrong accusation about a missing key.
   */
  const rawUrl = req.url || ''
  const url = rawUrl.split('?')[0]
  if (url === '/usage') {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    // What the account has spent is the operator's business and nobody else's.
    void adminAnswer(req).then(async (answer) => {
      if (answer !== 'yes') return refuse(res, answer)
      /**
       * ⚠️ R2 ARRIVES AS A SIBLING FIELD, AND AN OLDER BROWSER MUST NOT NOTICE. The Realtime
       * fields stay exactly where they were at the top level; `r2` is added beside them. A
       * bundle that has never heard of it reads the body as before, and a bundle that has it
       * against a relay not yet redeployed sees `r2: undefined` — which is the "unknown" state
       * the panel is written for, rather than a zero.
       *
       * Both are fetched in parallel: they are two round trips to the same API and nothing in
       * either depends on the other. Each has its own cache, so one failing leaves the other.
       */
      const [calls, r2] = await Promise.all([turnUsage(), r2Usage()])
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ...calls, r2 }))
    })
    return
  }
  if (url === '/ice') {
    // the browser fetches this cross-origin from the site
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    /**
     * Signed in gets the relay; everyone else still gets STUN.
     *
     * Deliberately not a 401: refusing outright would break calls for anyone whose session had
     * expired, to protect a resource they may not even need. Falling back to STUN costs a
     * stranger nothing that was ours and still connects the majority of calls.
     */
    /* ⚠️ a check that could not be made hands out nothing: a 503, which the client answers by
       keeping the config it had — while it still works — and asking again. It used to be STUN
       alone with `relay: false`, which could replace a working config and blamed the relay. Only
       a relay with no Supabase configured — which can never check — still gives STUN as its
       definite answer. TURN goes out with `expiresIn`, its seconds left, which is how the client
       knows when what it kept has stopped working (server/lib/turnLife.mjs). */
    void tokenAnswer(bearer(req)).then(async ({ user, sure }) => {
      if (sure === 'unsure' && SUPABASE_URL && SUPABASE_ANON_KEY) return refuse(res, 'unsure')
      const servers = user ? await iceServers() : FALLBACK_ICE
      const minted = servers === iceCache.servers
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          iceServers: servers,
          relay: !!user,
          ...(minted && { expiresIn: turnSecondsLeft(iceCache.at, TURN_TTL, Date.now()) }),
        }),
      )
    })
    return
  }
  /**
   * Importing broker CSVs without a terminal.
   *
   * The whole reason this exists: doing it from the command line means downloading a file,
   * finding it, and putting a SERVICE-ROLE KEY on a command line — a step that can fail four
   * ways and reports the same message for all of them. A process with that many steps does not
   * become a monthly habit, and that is how the trades and the prices both went months stale.
   *
   * Here, being signed in as an admin IS the credential. The service key never leaves this
   * process, and the browser never sees one.
   *
   * ⚠️ Parsing is shared/parseTrades.mjs — the SAME module the CLI uses. A second parser would
   * be a second set of answers about somebody's money.
   *
   * POST /import-trades          -> parse only, return the summary. Writes nothing.
   * POST /import-trades?commit=1 -> parse, then insert + even-split via the admin RPCs.
   */
  /**
   * ⚠️⚠️ RENDER'S HEALTH CHECK POINTS AT THIS PATH. IT MUST STAY UNAUTHENTICATED AND RETURN 2xx.
   *
   * This is not a preference. Render probes `/health` after every deploy and waits for a success
   * code before switching traffic to the new instance. An admin-gated route here answered its
   * probe with 403, so every deploy "succeeded" at build time and then FAILED at the health
   * check, and Render quietly kept serving the previous build. That is the whole reason a string
   * of pushes appeared to deploy and did nothing — including the fix for the import bug they
   * were meant to carry.
   *
   * Explicitly routed rather than left to the catch-all below, so that changing the catch-all
   * later cannot silently break deployment again.
   *
   * `build` is the one thing it says besides ok: which code is answering (see BUILD). It is a
   * hash of source that is public anyway, so it costs this route nothing to be open — and it is
   * the answer to the question the story above could not get: did the deploy actually go live?
   */
  if (url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, build: BUILD }))
    return
  }

  /**
   * What this relay is actually configured with. Admin only, and BOOLEANS ONLY — never a value,
   * not even a prefix.
   *
   * Deliberately NOT on /health, for the reason directly above.
   *
   * Added because "I pressed the button and I can't tell if it worked" had no answerable form:
   * a missing env var on Render looks identical from the outside to a bug in the code, and the
   * only way to tell them apart was to guess. A check that can distinguish them is worth more
   * than another round of guessing.
   */
  if (url === '/relay-config') {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    void adminAnswer(req).then((answer) => {
      if (answer !== 'yes') return refuse(res, answer)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          node: process.version,
          uptimeSeconds: Math.round(process.uptime()),
          /**
           * What the proxy in front of us actually sends, and what the rate limiter makes of it.
           *
           * ⚠️ CORRECTED 4 Nov 2026: this said the ceiling had keyed on the rightmost entry,
           * "which turned out to vary per connection on Render, so every caller got a fresh
           * budget and nothing was ever refused" — the same claim the note over clientAddr
           * below retracts, sitting 240 lines away from its own retraction. What was measured
           * is that Render sends a SINGLE entry, so leftmost and rightmost are the same value
           * and nothing was ever bounding nothing.
           *
           * The block earns its place anyway, for the reason the retraction gives: this is one
           * of the two places that report what actually arrives, rather than what somebody
           * reasoned. Admin-only, and it only ever reveals the caller's own chain.
           */
          xff: {
            raw: req.headers['x-forwarded-for'] ?? null,
            socket: req.socket?.remoteAddress ?? null,
            trustProxy: TRUST_PROXY,
            usedAsKey: clientAddr(req, TRUST_PROXY),
          },
          connections: {
            perAddressPerWindow: CONN_BURST,
            globalPerWindow: CONN_BURST_GLOBAL,
            windowMs: CONN_WINDOW_MS,
            addressesTracked: connGate.addresses,
            inWindow: connGate.inWindow,
            open: wss.clients.size,
          },
          /**
           * How many rooms of each kind are open right now. A deploy restarts this process and
           * ends every one of them — a park walk, a pet bout, a Snake round, a Lab table — so
           * this is the reading to take before merging a relay change. Counts only, never an id:
           * a bout's id is its invite and a Lab table's is its key (see `list`). And here rather
           * than on /health, because how busy the relay is, and when, is the operator's business
           * and not a stranger's. `lab` is every Lab room, `labLive` the ones two different
           * people have been let into; the difference is tables waiting for somebody — a member
           * alone, or sockets that arrived and have not been checked yet.
           */
          rooms: roomCounts(),
          has: {
            SUPABASE_URL: !!SUPABASE_URL,
            SUPABASE_ANON_KEY: !!SUPABASE_ANON_KEY,
            SUPABASE_SERVICE_ROLE_KEY: !!SUPABASE_SERVICE_ROLE_KEY,
            CF_TURN_KEY_ID: !!TURN_KEY_ID,
            CF_TURN_API_TOKEN: !!TURN_API_TOKEN,
          },
          // the one that decides whether Admin -> Import can write anything at all
          canImport: !!SUPABASE_SERVICE_ROLE_KEY && !!SUPABASE_URL,
        }),
      )
    })
    return
  }

  // `url` is already the path, so no need to test for a query suffix that cannot be there.
  if (url === '/import-trades') {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'POST a CSV' }))
      return
    }
    void handleImport(req, res, rawUrl)
    return
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' })
  res.end('ok')
})

/** A broker export is a few hundred KB at most; anything larger is not one. */
const MAX_CSV_BYTES = 8 * 1024 * 1024

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      // Stop READING rather than checking at the end — the point of a limit is not to hold the
      // thing you are refusing.
      if (size > limit) {
        reject(new Error('too large'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function handleImport(req, res, rawUrl) {
  const say = (code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const admin = await adminAnswer(req)
  if (admin !== 'yes') {
    const { status, body } = refusalFor(admin)
    return say(status, body)
  }

  /**
   * Refuse on the declared size BEFORE reading a byte.
   *
   * The streaming guard below destroys the socket, which is correct for a lying or absent
   * Content-Length — but a destroyed connection reaches the browser as a network error rather
   * than a sentence, and "something went wrong" is the worst possible answer to "your file is
   * too big". Answering first costs one header read.
   */
  const declared = Number(req.headers['content-length'] || 0)
  if (declared > MAX_CSV_BYTES) {
    return say(413, {
      error: `That file is ${(declared / 1048576).toFixed(1)} MB. Broker exports are a fraction of that — is it definitely the activity CSV?`,
    })
  }

  let payload
  try {
    payload = JSON.parse(await readBody(req, MAX_CSV_BYTES))
  } catch (err) {
    return say(400, {
      error:
        err?.message === 'too large'
          ? 'that file is too big to be a broker export'
          : 'bad request body',
    })
  }

  const csv = typeof payload?.csv === 'string' ? payload.csv : ''
  const name = typeof payload?.name === 'string' ? payload.name.slice(0, 200) : 'upload.csv'
  const since =
    typeof payload?.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.since)
      ? payload.since
      : null
  if (!csv.trim()) return say(400, { error: 'no CSV content' })

  let parsed
  try {
    parsed = parseTrades(csv, { source: payload?.source || null, since })
  } catch (err) {
    return say(400, { error: String(err?.message || err) })
  }

  // Exact: `commit=10` is not `commit=1`, and this one boolean decides whether anything
  // is written at all.
  const commit = /[?&]commit=1(&|$)/.test(rawUrl)
  if (!commit) return say(200, { name, committed: false, ...parsed.summary })

  // Checked HERE and not earlier: a dry run writes nothing, so it has no business needing a
  // service key. Gating the preview on one meant a relay missing the key couldn't even show you
  // what was in your file — refusing to read because it might later be asked to write.
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    return say(500, {
      error: 'the relay has no service key configured, so it cannot write',
      ...parsed.summary,
      committed: false,
    })
  }

  // ── the write half ────────────────────────────────────────────────────────
  // Same two RPCs the CLI calls, in the same order. The owner is the signed-in admin rather
  // than an environment variable, which is one fewer thing to get wrong.
  /* the same token, asked again: a blip between the two checks is "could not check", not a 403 */
  const { user: me, sure } = await tokenAnswer(bearer(req))
  if (!me?.id) {
    const { status, body } = refusalFor(sure === 'unsure' ? 'unsure' : 'no')
    return say(status, body)
  }

  const rpc = async (fn, body) => {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    })
    const text = await r.text()
    if (!r.ok) throw new Error(`${fn}: ${text.slice(0, 300)}`)
    return text ? JSON.parse(text) : null
  }

  /**
   * ⚠️ THE TWO CALLS ARE REPORTED SEPARATELY, because only the first one decides whether
   * anything was written. They used to share a `try`, so a failure in the SPLIT — which runs
   * after the trades are already in — came back as `committed: false`. The panel believes that
   * word: it shows "Ready to import" and offers the button again, so the honest response to
   * being told nothing happened is to do it twice. The trades were in the database the whole
   * time.
   *
   * `admin_even_split_trades` is idempotent housekeeping and can be re-run on its own; losing it
   * is a thing to report, not a thing to roll back. So `committed` says what it means — the
   * trades landed — and `splitError` says the rest.
   */
  let imported
  try {
    imported = await rpc('admin_import_trades', { p_user_id: me.id, p_trades: parsed.trades })
  } catch (err) {
    return say(502, { error: String(err?.message || err), ...parsed.summary, committed: false })
  }

  try {
    const split = await rpc('admin_even_split_trades', { p_user_id: me.id })
    say(200, { name, committed: true, ...parsed.summary, imported, split })
  } catch (err) {
    say(200, {
      name,
      committed: true,
      ...parsed.summary,
      imported,
      split: null,
      splitError: String(err?.message || err),
    })
  }
}

const schedulerClient = createSupabaseServiceClient()
if (schedulerClient) {
  schedulerTimer = setInterval(
    () => {
      void runDueScheduledTradesTick(schedulerClient)
    },
    Math.max(5000, SCHED_INTERVAL_MS),
  )
  // the first tick is what discovers the function is missing and switches the rest off
  void runDueScheduledTradesTick(schedulerClient)
} else {
  console.warn('[ws][scheduler] disabled: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
}

/**
 * The last line of defence. Several call sites are `void somePromise()` — handleImport,
 * adminAnswer(req).then(...), tryFinalize(...).finally(...) — and a throw inside any of those
 * callbacks reaches here, where the default behaviour is to exit. For a relay whose whole
 * job is to still be running, logging and carrying on is the right trade: the alternative is
 * an outage of multiplayer, voice TURN and the import route together.
 */
process.on('uncaughtException', (err) => {
  console.error('[relay] uncaught exception — staying up', err)
})
process.on('unhandledRejection', (err) => {
  console.error('[relay] unhandled rejection — staying up', err)
})

/**
 * The flood gate now lives in ./lib/connGate.mjs — `clientAddr` and `makeConnGate`, imported
 * above, with the measured notes about what Render's proxy actually sends.
 *
 * ⚠️ IT MOVED SO THAT SOMETHING COULD ASK IT A QUESTION. This file opens a listening socket at
 * import, so the one decision whose own comment said it "cannot be verified from the client
 * side" was also the one nothing could call without starting a server. server/lib/connGate.
 * test.mjs now sweeps both window boundaries, the shared-fuse behaviour of the global cap, and
 * the forged-address property that cap exists for. The arithmetic moved line for line: same
 * `<=` on the verdict, same `<` on the per-address filter and `>=` on the global shift.
 *
 * What stayed here is what belongs to the server rather than to the decision: the diagnostic
 * budget below, and `process.pid` on the log line — an in-memory counter bounds nothing once
 * there is more than one process, so those lines are how a second instance would announce
 * itself.
 */
const connGate = makeConnGate({
  windowMs: CONN_WINDOW_MS,
  perAddr: CONN_BURST,
  globalCap: CONN_BURST_GLOBAL,
})
/** How many connections still get to describe their address on the log. See the block below. */
let addrDiag = Number(process.env.ADDR_DIAG || 8)

/* ⚠️ `maxPayload` REFUSES AN OVERSIZED FRAME BEFORE BUFFERING IT. `ws` reads a frame's declared
   length first and closes the socket with 1009 the moment a message would pass the cap, so the
   bytes are never held. Without it the ceiling is `ws`'s default of 100 MiB, whatever the length
   check in handleMessage says, because that check runs on a message already assembled in memory.

   ⚠️ ONE NUMBER FOR BOTH, AND THE TRANSPORT'S IS THE ONE THAT BITES. With `maxPayload` equal to
   MAX_MSG_BYTES the check in handleMessage cannot fire: `ws` never hands over a message longer
   than the cap. It stays as the rule written where the message is read, for the day this socket
   is built some other way. A frame AT the cap is read; one byte past it closes that socket and
   only that socket (scripts/relay-frame-cap.test.mjs). What sets the size is in
   ./lib/frameCap.mjs: the largest frame a real client sends, with headroom. */
const wss = new WebSocketServer({ server, maxPayload: MAX_MSG_BYTES })

wss.on('connection', (ws, req) => {
  /**
   * Refused before any state is allocated: no id, no room, no listeners. 4029 is the private-use
   * close code for "too many requests" — the close itself is the whole message, deliberately.
   * The chat limiter a few hundred lines down says nothing when it drops a line, on the grounds
   * that telling a flooder they have been limited tells them how fast to go; a closed socket
   * cannot be hidden the same way, so it carries a code a real client can act on and nothing
   * that describes the budget.
   */
  if (wss.clients.size > MAX_CLIENTS) {
    try {
      ws.close(4029, 'too many connections')
    } catch {
      /* already gone */
    }
    return
  }
  const addr = clientAddr(req, TRUST_PROXY)
  /**
   * The first few connections after a restart say what the proxy actually sends.
   *
   * ⚠️ Not decoration. This ceiling has now been wrong TWICE — once keyed on the rightmost
   * x-forwarded-for entry, once on the leftmost — and both times it deployed, refused nothing,
   * and looked fine, because a local relay has no proxy in front of it and so cannot reproduce
   * the only condition that matters. Reasoning about this header has a worse track record than
   * reading it.
   *
   * `tracked` is the tell: if it climbs with every connection then each one is getting a unique
   * key, which is exactly how a per-address ceiling ends up bounding nothing.
   *
   * Bounded to a handful per process so it can stay in permanently — a deploy prints them and
   * then goes quiet.
   */
  const verdict = connGate.allow(addr)
  /**
   * The decision, on the log, where it can actually be read.
   *
   * Measured on the real deployment: one pid, perAddr climbing 1..40 against a ceiling of 30,
   * ACCEPT through 30 and REFUSE from 31. The ceiling works. It could not be seen working from
   * outside, because the close never reaches the caller — see the header of ./lib/connGate.mjs,
   * where that decision now lives and where a test asserts the same accept-N-refuse-N+1 shape
   * against a window it can move without waiting.
   *
   * pid stays on the line because an in-memory counter bounds nothing once there is more than
   * one process: if this relay is ever scaled past a single instance, these lines will show it
   * immediately as several pids each counting to 30, and the per-address ceiling will need to
   * move to shared state or be dropped in favour of the global one.
   */
  if (addrDiag > 0 || !verdict.ok) {
    if (addrDiag > 0) addrDiag--
    console.log(
      '[relay][addr] pid=%d xff=%j key=%j perAddr=%d/%d global=%d/%d tracked=%d %s',
      process.pid,
      req?.headers?.['x-forwarded-for'] ?? null,
      addr,
      verdict.perAddr,
      CONN_BURST,
      verdict.global,
      CONN_BURST_GLOBAL,
      connGate.addresses,
      verdict.ok ? 'ACCEPT' : 'REFUSE',
    )
  }
  if (!verdict.ok) {
    /**
     * ⚠️ THE MESSAGE IS THE ONLY PART THE CALLER ACTUALLY RECEIVES.
     *
     * Close code 4029 was chosen as "a code a real client can act on", and through Render's
     * proxy it never arrives — a refused socket sits there looking open. Ordinary data frames
     * do get through (the whole relay runs on them), so the frame below is the only signal a
     * legitimate client has that it should stop and back off.
     *
     * This reverses the earlier call to stay silent, which borrowed the chat limiter's logic
     * that telling a flooder only tells them how fast to go. That trade is wrong here: a
     * flooder learns nothing they could not measure from the connection dying anyway, while
     * someone sharing an address — a household, an office — otherwise gets a socket that
     * never works and never says why. The close still follows, for clients not behind a proxy
     * that eats it.
     */
    try {
      send(ws, { type: 'error', code: 'rate-limited', message: 'Too many connections — slow down' })
    } catch {
      /* the socket may already be gone */
    }
    try {
      ws.close(4029, 'too many connections')
    } catch {
      /* already gone */
    }
    return
  }
  const id = uuid().slice(0, 12)
  let joinedRoomId = null
  /** see PARK_VOUCH_MS — cleared on close, or a dropped socket keeps a timer alive */
  let parkVouchTimer = null
  /**
   * ⚠️ ONE AUTH FRAME IN FLIGHT AND FIVE A MINUTE, per socket. An `auth` frame is a few hundred
   * bytes to send and costs this process an outbound round trip to Supabase — and the handler is
   * fire-and-forget, so nothing upstream was counting them. A client that sent a hundred bought a
   * hundred concurrent fetches for almost nothing, and the token cache cannot absorb that because
   * each junk token is a different key.
   *
   * ⚠️ THIS IS THE ONLY CEILING AN AUTH FRAME MEETS. This note used to point at a "message
   * limiter below" that counted frames per socket, and there is no such thing. What exists is a
   * size cap on every frame (MAX_MSG_BYTES) and a window per kind for the ones that are firehoses
   * or broadcasts — chat, walk, boss, bstep, step — so a kind with no window of its own has none.
   *
   * Five a minute is far past honest use. A client authenticates once on joining, and again only
   * if it reconnects — which opens a new socket and gets a fresh allowance anyway.
   */
  let authInFlight = false
  let authTimes = []
  /** Whether one more auth frame may be checked now; if so it is counted and marked in flight. */
  const takeAuthSlot = () => {
    if (authInFlight) return false
    const nowMs = Date.now()
    authTimes = authTimes.filter((t) => nowMs - t < 60_000)
    if (authTimes.length >= 5) return false
    authTimes.push(nowMs)
    authInFlight = true
    return true
  }
  /** the Lab id this socket first knocked with, if any — it knocks nowhere else (helloAgain) */
  let labTable = null
  // see the heartbeat below — a half-open socket answers no pong and gets terminated,
  // which runs this connection's normal close handler and frees its room
  ws.isAlive = true
  ws.on('pong', () => {
    ws.isAlive = true
  })

  /**
   * Out of a Lab room: forgotten at once, and the room told only what leaveFrames says — which is
   * nothing at all unless this socket had been let in, and then only to the others let in.
   */
  const leaveLab = (room, roomId) => {
    const st = room.state.get(id)
    if (st?.timer) clearTimeout(st.timer)
    room.clients.delete(id)
    room.state.delete(id)
    /* windows that are spent, which this account's is not if it sent anything this second */
    if (st?.vouched) forgetSpent(labPersonTimes, Date.now())
    if (room.clients.size === 0) {
      forgetRoom(rooms, roomId, room)
      return
    }
    for (const frame of leaveFrames(id, !!st?.vouched)) broadcastVouched(room, frame)
  }

  /**
   * A Lab room's refusal: its sentence, then out of the room and closed.
   *
   * ⚠️ OUT OF THE ROOM BEFORE THE CLOSE COMPLETES, not when it does. A close waits for the other
   * end to answer, and a client that never answers would otherwise hold one of the room's sockets
   * until `ws` gives up on it.
   */
  const refuseLab = (code) => {
    send(ws, { type: 'error', code, message: SAY[code] })
    const room = joinedRoomId ? rooms.get(joinedRoomId) : null
    if (room?.lab) {
      leaveLab(room, joinedRoomId)
      joinedRoomId = null
    }
    try {
      ws.close(1008)
    } catch {
      /* already gone */
    }
  }

  /**
   * A hello to a `lab:` id. It creates the room or joins it — never `room-not-found`, so a hello
   * behaves the same whether or not the code is in use — and the arrival hears its own id and
   * nothing else, while the room hears nothing at all.
   *
   * ⚠️ AND NEVER `lab-full`: NOTHING HERE COUNTS WHO IS AT THE TABLE. A knock at sixteen sockets
   * used to push out the one silent longest, which let a stranger push out a friend who had their
   * welcome and not yet their answer, and count the table by knocking. The door's eight, after
   * the token, is the only count of a table; what bounds one account's knocks is its own places,
   * counted at the door too (see LAB and doorFor in labDoor.mjs).
   */
  const helloLab = (roomId) => {
    if (!isLabId(roomId)) return refuseLab('bad-room')
    let room = rooms.get(roomId)
    if (room && !room.lab) return refuseLab('bad-room')
    if (!room) {
      if (rooms.size >= MAX_ROOMS) {
        send(ws, { type: 'error', code: 'too-many-rooms', message: 'The relay is full' })
        try {
          ws.close(1008)
        } catch {
          /* already gone */
        }
        return
      }
      room = { clients: new Map(), state: new Map(), lab: { door: doorFor(), times: [] } }
      rooms.set(roomId, room)
    }
    leavePrevious(roomId)
    room.clients.set(id, ws)
    const st = {
      lastSeen: Date.now(),
      sentAuth: false,
      vouched: false,
      uid: null,
      times: [],
      timer: null,
    }
    room.state.set(id, st)
    joinedRoomId = roomId
    for (const frame of helloFrames(id)) send(ws, frame)
    /* a socket that never says who it is goes at LAB_VOUCH_MS from this, its one Lab hello; one
       whose check is running or queued does not — see vouchTimerCloses, and labAuth's deadline.
       ⚠️ THE TIMER BELONGS TO THIS ENTRY, so nothing done for any other entry can clear it. */
    st.timer = setTimeout(() => {
      st.timer = null
      if (room.state.get(id) !== st) return
      if (vouchTimerCloses(st)) refuseLab('members-only')
    }, LAB_VOUCH_MS)
  }

  /**
   * An `auth` frame in a Lab room: the whole door, once per socket.
   *
   * The token, then the standing, then — inside the room's one-at-a-time chain — `are_friends`
   * with everybody let in, all in parallel (labDoor's doorFor). Let in, the socket is told who is
   * here (`labin`) and they are told about it (`lab-here`). Refused, it hears the reason and is
   * closed.
   *
   * ⚠️ A DEADLINE OF ITS OWN, FROM THIS FRAME. The silent-socket timer does not close a socket
   * whose check is still running, so this is what bounds one: a check that has not finished by
   * LAB_DOOR_MS ends in `door-unavailable`, never in silence and never in `not-friends`.
   */
  const labAuth = (room, roomId, st, token) => {
    if (typeof token !== 'string' || !token || token.length > 4096) return
    /* one check per socket: a refused one is closed, and a socket let in has nothing to prove */
    if (st.sentAuth || st.vouched) return
    if (!takeAuthSlot()) return
    st.sentAuth = true
    let settled = false
    /* ⚠️ THE SAME ENTRY, NOT ONLY THE SAME ROOM. Every await below can outlive the place this
       check is for: a socket that left and came back is in the room again with a NEW entry, and
       an answer about the old one let a detached entry in — the room told lab-here about somebody
       who could neither speak nor hear, whose timer the answer cleared and whose leaving nobody
       was told about. helloAgain stops a socket coming back at all; this holds without it. */
    const here = () =>
      !settled &&
      joinedRoomId === roomId &&
      rooms.get(roomId) === room &&
      room.clients.get(id) === ws &&
      room.state.get(id) === st &&
      ws.readyState === ws.OPEN
    const refuse = (code) => {
      if (!here()) return
      settled = true
      refuseLab(code)
    }
    const deadline = setTimeout(() => refuse('door-unavailable'), LAB_DOOR_MS)
    void (async () => {
      const t = await tokenAnswer(token)
      if (!here()) return
      const uid = t.user?.id ?? null
      const standing = t.sure === 'yes' ? await standingAnswer(token, uid) : undefined
      if (!here()) return
      const early = verdictOf({ token: t.sure, standing })
      if (early) return refuse(early)
      const verdict = await room.lab.door.check({
        uid,
        vouched: () => labVouched(room),
        elsewhere: () => labElsewhere(room),
        heldElsewhere: () => labHeldElsewhere(room),
        ask: (other) => friendAnswer(token, uid, other),
        gone: () => !here(),
        enter: () => {
          settled = true
          st.vouched = true
          st.uid = uid
          if (st.timer) clearTimeout(st.timer)
          st.timer = null
          const who = []
          for (const cid of room.clients.keys()) {
            const cs = room.state.get(cid)
            if (cid !== id && cs?.vouched) who.push({ from: cid, uid: cs.uid })
          }
          send(ws, { type: 'labin', who })
          broadcastVouched(room, { type: 'lab-here', from: id, uid }, id)
        },
      })
      if (verdict && verdict !== 'admit') refuse(verdict)
    })()
      .catch(() => refuse('door-unavailable'))
      .finally(() => {
        clearTimeout(deadline)
        authInFlight = false
      })
  }

  /**
   * A game's message, forwarded as it came: opaque, from somebody let in, to everybody let in or
   * — with `to` — to one person's sockets only. `from` and `uid` are written here, never taken
   * from the frame, so nobody can speak as somebody else.
   *
   * Over any of the four windows — the socket's, the account's, the room's and the relay's — it
   * is dropped without a word, as a walk is: telling a flooder they were limited only tells them
   * how fast to go.
   *
   * ⚠️ A FRAME THAT REACHES NOBODY ELSE IS DROPPED BEFORE IT IS CHARGED. The windows exist to bound
   * what the relay sends, and the relay-wide one is shared by every table — so a member alone at
   * a table, sending to nobody, used to spend it as fast as anybody could, and a real table's
   * moves were the ones dropped. Then the same member with a second tab, sending to that: it
   * reached somebody, so it was charged (labDoor's reachesAnother). Alone, with however many tabs,
   * a member now costs the relay a parse and nothing else.
   */
  const labForward = (room, st, msg) => {
    if (!st.vouched) return
    const m = readLab(msg, labVouched(room))
    if (!m) return
    const to = []
    const uids = []
    for (const [cid, cws] of room.clients) {
      if (cid === id || cws.readyState !== cws.OPEN) continue
      const cs = room.state.get(cid)
      if (cs?.vouched && (!m.to || cs.uid === m.to)) {
        to.push(cws)
        uids.push(cs.uid)
      }
    }
    if (!reachesAnother(st.uid, uids)) return
    const now = Date.now()
    const c = charge(
      [
        [st.times, LAB.socketHz],
        [labPersonTimes.get(st.uid) ?? [], LAB.personHz],
        [room.lab.times, LAB.roomHz],
        [labTimes, LAB.globalHz],
      ],
      now,
    )
    st.times = c.times[0]
    labPersonTimes.set(st.uid, c.times[1])
    room.lab.times = c.times[2]
    labTimes = c.times[3]
    if (!c.ok) return
    const out = JSON.stringify({ type: 'lab', from: id, uid: st.uid, d: m.d })
    for (const cws of to) {
      try {
        cws.send(out)
      } catch {
        /* gone */
      }
    }
  }

  /**
   * Out of whatever room this socket was in, on its way into `roomId`.
   *
   * ⚠️ A LAB ROOM IS LEFT THROUGH ITS OWN DOOR. The path below broadcasts `host` and `presence` to
   * the whole room unconditionally, which is right for the rooms it was written for and would be
   * a socket announcing itself to a room it may never have been let into.
   */
  function leavePrevious(roomId) {
    if (!joinedRoomId || joinedRoomId === roomId) return
    /* ⚠️ A PARK'S DOOR STAYS IN THE PARK. Its timer lives on the connection, and its callback reads
       the park it was set for — where a socket that has moved on has no entry, so it counted as
       never let in: the park's members-only reached a socket in a Snake room, and twice a socket
       in the next park. Leaving is when it stops meaning anything. */
    if (parkVouchTimer) {
      clearTimeout(parkVouchTimer)
      parkVouchTimer = null
    }
    const prev = rooms.get(joinedRoomId)
    if (!prev) return
    if (prev.lab) return leaveLab(prev, joinedRoomId)
    prev.clients.delete(id)
    prev.state.delete(id)
    if (prev.hostId === id) {
      prev.hostId = null
      pickHost(prev)
      if (prev.hostId) broadcast(prev, { type: 'host', hostId: prev.hostId })
    }
    if (prev.clients.size === 0) rooms.delete(joinedRoomId)
    else broadcast(prev, { type: 'presence', count: prev.clients.size })
  }

  const handleMessage = (data) => {
    // Never true while `maxPayload` is MAX_MSG_BYTES — see the note on `wss`.
    if (data.length > MAX_MSG_BYTES) {
      send(ws, { type: 'error', code: 'msg-too-large', message: 'Message exceeds size limit' })
      return
    }
    let msg
    try {
      msg = JSON.parse(data.toString())
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object') return

    // Heartbeat for the stuck-round sweeper below. Any message counts: a client that is
    // actually playing sends `tick` every game tick and `preview` every animation frame,
    // so silence means genuinely gone, never "still playing".
    if (joinedRoomId) {
      const rm = rooms.get(joinedRoomId)
      const st = rm && rm.state.get(id)
      if (st) {
        st.lastSeen = Date.now()
        rm.state.set(id, st)
      }
    }

    // Allow lobby list discovery without joining a room
    if (msg.type === 'list') {
      /**
       * ⚠️ A BOUT CODE IS THE INVITE, AND THIS HANDED THEM OUT. `list` is unauthenticated — any
       * browser console on any origin can ask — and it enumerated every room id the relay held,
       * which now includes `fight:<code>`. The code IS the way into a bout, so publishing the live
       * ones let a stranger take the second seat before the friend the link was sent to; the
       * members-only door would refuse them, and the person who was actually invited would still
       * arrive to find the room full.
       *
       * Snake's lobby is what this exists for and is untouched. Nothing that carries a drawing is
       * a room you find by browsing — you are told about it or you are in it. A Lab table's code
       * is the same kind of thing, and is left out for the same reason.
       */
      const items = Array.from(rooms.entries())
        .filter(([rid]) => !carriesArt(rid) && listable(rid))
        .map(([rid, r]) => {
          const meta = r.meta || { name: rid, public: true }
          return {
            id: rid,
            name: typeof meta.name === 'string' ? meta.name : rid,
            count: r.clients.size,
          }
        })
      send(ws, { type: 'rooms', items })
      return
    }

    if (msg.type === 'hello') {
      const roomId =
        String(msg.room || '')
          .trim()
          .slice(0, MAX_ROOM_ID_LEN) || 'default'
      /* a socket's Lab table is its first room and its only one: knocked on once, from nowhere,
         and left for nowhere else (helloAgain) */
      const again = helloAgain(labTable, roomId, !!joinedRoomId)
      if (again === 'same') return
      /* bound before any refusal, so nothing said while the close completes puts it in a room */
      if (looksLab(roomId)) labTable ??= roomId
      if (again) return refuseLab(again)
      /* before anything below: none of it may run for a Lab id, well-formed or not */
      if (looksLab(roomId)) return helloLab(roomId)
      let room = rooms.get(roomId)
      // If room doesn't exist and client is not creating, return an error
      if (!room && !msg.create) {
        send(ws, { type: 'error', code: 'room-not-found', message: 'Room does not exist' })
        return
      }
      /* ⚠️ A park has a door policy, because it is the one room strangers are invited into by a
         link on a public page rather than by somebody who knows them. */
      if (room && isPark(roomId) && room.clients.size >= MAX_PARK_CLIENTS) {
        send(ws, { type: 'error', code: 'room-full', message: 'The park is full right now' })
        return
      }
      /**
       * ⚠️ A BOUT IS BETWEEN TWO PEOPLE, and a link can be forwarded. Without this a third arrival
       * is not refused so much as undefined: every side takes the last `look` it saw as its
       * opponent, so three people in one room means at least two of them are fighting somebody who
       * is not fighting them back, and the seat rule quietly disagrees with itself.
       */
      if (room && isBout(roomId) && room.clients.size >= 2) {
        send(ws, {
          type: 'error',
          code: 'bout-full',
          message: 'That bout already has two fighters in it',
        })
        return
      }
      if (!room) {
        // A ceiling, so that a bug or a bored stranger cannot turn room creation into memory
        // exhaustion. Far above any real lobby: this relay has never held more than a handful.
        if (rooms.size >= MAX_ROOMS) {
          send(ws, { type: 'error', code: 'too-many-rooms', message: 'The relay is full' })
          return
        }
        room = {
          clients: new Map(),
          hostId: null,
          /**
           * A new room takes the CREATOR'S settings, not the defaults.
           *
           * You pick apples, board size, speed and edges in solo — that is the only place the
           * controls are usable before a room exists — then open a room to play with a friend,
           * and every one of those choices was thrown away: the room was born at DEFAULT_SETTINGS
           * and the panel kept showing yours until the first seed arrived and snapped it back.
           * The reset looked like a bug in the panel; it was the room never having been told.
           *
           * Safe to take from the client because sanitizeSettings is a bounded allowlist, and
           * this branch only runs when the room does not exist — a joiner cannot use it to
           * rewrite rules that are already in force.
           */
          settings: sanitizeSettings(msg.settings, DEFAULT_SETTINGS),
          seed: 0,
          roundId: null,
          visitorCounter: 0,
          state: new Map(),
          round: {
            active: false,
            id: null,
            participants: new Set(),
            finished: new Set(),
            finishOrder: [],
            finalizing: false,
            finalized: false,
          },
          meta: {
            name: roomId,
            public: true,
            createdAt: Date.now(),
          },
        }
        rooms.set(roomId, room)
      }
      /**
       * ⚠️ LEAVE THE ROOM YOU ARE IN BEFORE JOINING ANOTHER.
       *
       * `hello` used to reassign joinedRoomId without removing this client from the previous
       * room, and `close` only ever cleans up the LAST one. So the old room kept an entry for
       * a socket that had gone, its clients.size could never reach 0, and it was therefore
       * never deleted — one socket could mint rooms forever and they outlived it.
       *
       * Measured before fixing: 60,000 hellos down a single socket in 4.1s left 59,999 rooms
       * resident at 186MB, and `list` — unauthenticated, and it enumerates every room — turned
       * a 15-byte request into a 7.2MB response stringified on the event loop. The shipped
       * client never hit it because it opens a fresh socket per room.
       */
      leavePrevious(roomId)
      room.clients.set(id, ws)
      room.state.set(id, {
        ready: false,
        spectate: false,
        lastScore: 0,
        finished: false,
        lastSeen: Date.now(),
      })
      joinedRoomId = roomId
      // Visitor numbering only if client did not supply id
      const visitor = room.visitorCounter++
      const hostBefore = room.hostId
      pickHost(room)
      send(ws, { type: 'welcome', id, visitor })
      if (hostBefore !== room.hostId && room.hostId) {
        broadcast(room, { type: 'host', hostId: room.hostId })
        send(ws, { type: 'host', hostId: room.hostId })
      } else if (room.hostId) {
        send(ws, { type: 'host', hostId: room.hostId })
      }
      // Emit presence count
      broadcast(room, { type: 'presence', count: room.clients.size })
      send(ws, { type: 'presence', count: room.clients.size })
      /**
       * The room's rules, on arrival. Without this a guest sat in the lobby looking at their OWN
       * saved settings — editable-looking, and wrong — until the first seed replaced them mid
       * countdown. The settings broadcast only fires when the host CHANGES something, so a host
       * who was already happy with the room never sent one.
       */
      send(ws, { type: 'settings', settings: room.settings })
      /**
       * ⚠️ A PARK IS FOR PEOPLE WITH AN ACCOUNT, and nothing about that can be enforced by the
       * page: this socket is unauthenticated and accepts any origin, so a client that simply does
       * not offer the choice is a client somebody can skip. The door is here.
       *
       * Snake is open to strangers and should stay open — what a stranger gets there is a handle,
       * a score and a chat line, and the chat line goes through a profanity list. What a stranger
       * gets HERE is a drawing rendered on everybody else's screen, and there is no filter for a
       * picture. That is the difference, and it is the whole argument.
       *
       * The roster is not sent here any more; it is sent when the token comes back, because being
       * handed the roster IS being let in. Until then this socket receives nothing a park sends.
       */
      if (carriesArt(roomId)) {
        parkVouchTimer = setTimeout(() => {
          const st = room.state.get(id)
          if (st?.vouched) return
          send(ws, {
            type: 'error',
            code: 'members-only',
            message: isPark(roomId)
              ? 'The park is for people with an account on the site'
              : 'A bout is between people with accounts on the site',
          })
        }, PARK_VOUCH_MS)
      }
      return
    }

    // Ignore anything until joined
    if (!joinedRoomId) return
    const room = rooms.get(joinedRoomId)
    if (!room) return

    /**
     * A Lab room takes `auth` and `lab` and nothing else, and never reaches the switch below (or
     * the debug log, which would print the room's id — its key).
     *
     * ⚠️ ITS OWN TRY/CATCH, WHICH DROPS ONLY THE MESSAGE. The handler's backstop answers a throw
     * with an error frame; here a throw says nothing, because a socket nobody has let in must
     * hear nothing but its welcome and the door's answer.
     */
    if (room.lab) {
      if (!kindAllowed(msg.type)) return
      try {
        const st = room.state.get(id)
        if (!st) return
        if (msg.type === 'auth') labAuth(room, joinedRoomId, st, msg.token)
        else labForward(room, st, msg)
      } catch (err) {
        console.error('[lab] a message was dropped:', err?.name || 'error')
      }
      return
    }

    // Optional debug logging for message routing
    if (WS_DEBUG && msg.type !== 'preview' && msg.type !== 'tick' && msg.type !== 'input') {
      console.log('[ws] message received', {
        type: msg.type,
        joinedRoomId,
        from: id,
      })
    }

    // Maintain last seen host; re-validate if host disconnects later
    switch (msg.type) {
      case 'name': {
        const st = room.state.get(id) || {}
        if (typeof msg.name === 'string' && msg.name.trim()) {
          // Truncate to prevent oversized payloads being relayed to peers.
          st.name = msg.name.trim().slice(0, MAX_NAME_LEN)
          room.state.set(id, st)
          // Broadcast name updates to peers, matching legacy behavior
          broadcast(room, { type: 'name', name: st.name, from: id }, id)
        }
        break
      }
      case 'claim': {
        // The client is entering a cell and wants to know whether it survives it. Two things can
        // be in the way: a tron trail (permanent) or another player's body (moving).
        const cfg = room.settings || DEFAULT_SETTINGS
        if (!cfg.tron && !cfg.solidBodies) break
        if (cfg.tron && !room.trail) break
        if (!room.crashed) room.crashed = new Set()
        if (room.crashed.has(id)) break
        const grid = (room.settings || DEFAULT_SETTINGS).grid || 30
        const x = Math.floor(Number(msg.x))
        const y = Math.floor(Number(msg.y))
        if (!Number.isFinite(x) || !Number.isFinite(y)) break
        if (x < 0 || y < 0 || x >= grid || y >= grid) break
        const key = cellKey(x, y)
        /**
         * Somebody else's snake, right now. Their body is as of their last preview, so this
         * picture can be up to a tick stale — which is the honest cost of solid bodies and why
         * they are opt-in. At ~32ms round trip against ~110ms a tick that window is small, but
         * it is not zero: you can die to where someone WAS.
         */
        if (cfg.solidBodies) {
          for (const [pid, pst] of room.state) {
            if (pid === id || !pst.body || pst.spectate) continue
            // Gone, or already out. room.state is never deleted on disconnect — by design, so
            // scores survive finalization — which means without this check a player who closed
            // their tab would leave their last body behind as a wall nobody can see.
            if (!room.clients.has(pid) || room.crashed.has(pid)) continue
            if (pst.body.includes(key)) {
              room.crashed.add(id)
              send(ws, { type: 'crash', x, y })
              const alive = stillRiding(room)
              if (alive.length <= 1) {
                const winnerId = alive[0]
                broadcast(room, {
                  type: 'tron',
                  over: true,
                  ...(winnerId
                    ? { winner: { id: winnerId, name: (room.state.get(winnerId) || {}).name } }
                    : {}),
                })
              }
              break
            }
          }
          if (room.crashed.has(id)) break
        }
        if (!cfg.tron) break
        const owner = room.trail.get(key)
        // `tronRivals: false` means only your own line is deadly — you ride through everyone
        // else's. Their trails are still drawn, so the board fills up and still reads as a maze;
        // it just isn't a lethal one.
        const rivalsAreSolid = (room.settings || DEFAULT_SETTINGS).tronRivals !== false
        const deadly = owner !== undefined && (owner === id || rivalsAreSolid)
        if (deadly) {
          // Taken. Told only to the player who hit it — everyone else finds out because their
          // ghost stops moving, which is the same information without a broadcast per death.
          room.crashed.add(id)
          send(ws, { type: 'crash', x, y })
          const alive = stillRiding(room)
          // Last one standing, or nobody: the round is decided.
          if (alive.length <= 1) {
            const winnerId = alive[0]
            broadcast(room, {
              type: 'tron',
              over: true,
              ...(winnerId
                ? { winner: { id: winnerId, name: (room.state.get(winnerId) || {}).name } }
                : {}),
            })
          }
          break
        }
        room.trail.set(key, id)
        // Just the new cell. Sending the whole trail every move would grow with the round —
        // exactly the thing that makes a long game get heavier the longer it goes.
        broadcast(room, { type: 'trail', x, y, from: id })
        break
      }
      case 'eat': {
        // Only meaningful in race, and only for a round that's actually running.
        if (!(room.settings || DEFAULT_SETTINGS).race || !Array.isArray(room.apples)) break
        if (room.raceWinner) break
        const x = Math.floor(Number(msg.x))
        const y = Math.floor(Number(msg.y))
        if (!Number.isFinite(x) || !Number.isFinite(y)) break
        const idx = room.apples.findIndex((a) => a.x === x && a.y === y)
        // Gone already: somebody else's claim arrived first. Nothing is sent back — their client
        // has grown a segment it didn't earn, but the SCORE is here, and the score is what the
        // round is judged on. Rolling their snake back would be a worse lie than one extra
        // segment, because it would rewrite a board the player already reacted to.
        if (idx === -1) break

        room.apples.splice(idx, 1)
        spawnApples(room)
        const next = (room.raceScores.get(id) || 0) + 1
        room.raceScores.set(id, next)

        const target = (room.settings || DEFAULT_SETTINGS).raceTarget || 50
        if (next >= target) {
          room.raceWinner = { id, name: (room.state.get(id) || {}).name, score: next }
        }
        // Everyone, including the eater: their apple list has to match the room's.
        broadcast(room, { type: 'apples', apples: room.apples, roundId: room.roundId })
        broadcast(room, raceScorePayload(room))
        break
      }
      case 'chat': {
        const st = room.state.get(id) || {}
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, MAX_CHAT_LEN) : ''
        if (!text) break
        // Sliding window, per client. Dropped silently rather than answered with an error:
        // telling a flooder they've been limited just tells them how fast to go.
        const now = Date.now()
        const recent = (st.chatTimes || []).filter((t) => now - t < CHAT_WINDOW_MS)
        if (recent.length >= CHAT_BURST) {
          st.chatTimes = recent
          room.state.set(id, st)
          break
        }
        recent.push(now)
        st.chatTimes = recent
        room.state.set(id, st)
        // `name` comes from what this client already told the room, never from this message —
        // otherwise a sender could attribute a line to somebody else. Sender is excluded, same
        // as 'name' and 'ready'; the client shows its own line locally.
        broadcast(room, { type: 'chat', text, from: id, name: st.name }, id)
        break
      }
      /**
       * What you look like in the park: a name and a drawing.
       *
       * ⚠️ SENT ONCE ON ARRIVAL AND KEPT, so somebody who joins later sees you without waiting
       * for you to move. That is the only thing the relay stores for a park, and it is capped.
       */
      case 'look': {
        if (!carriesArt(joinedRoomId)) break
        /* ⚠️ the same check the roster makes, on the other side of it: nothing a stranger draws
           reaches anybody, and nothing anybody draws reaches a stranger */
        if (!room.state.get(id)?.vouched) break
        const art = msg.art
        if (!art || typeof art !== 'object') break
        let size = 0
        try {
          size = JSON.stringify(art).length
        } catch {
          break
        }
        if (size > MAX_LOOK_BYTES) {
          send(ws, {
            type: 'error',
            code: 'look-too-big',
            message: 'That creature is too detailed for the park',
          })
          break
        }
        const st = room.state.get(id) || {}
        st.look = art
        if (typeof msg.name === 'string' && msg.name.trim())
          st.name = msg.name.trim().slice(0, MAX_NAME_LEN)
        room.state.set(id, st)
        broadcastVouched(room, { type: 'look', from: id, name: st.name || '', art }, id)
        break
      }

      /**
       * Where you are, about fifteen times a second.
       *
       * ⚠️ NOTHING HERE IS TRUSTED AS A NUMBER. x and y arrive as whatever JSON allows —
       * strings, NaN, Infinity, 1e30 — and every one of those ends up in a CSS percentage on
       * somebody else's screen. Clamped to the field rather than rejected, so a bad frame is a
       * peer standing at the edge rather than a peer who disappears.
       */
      case 'walk': {
        if (!isPark(joinedRoomId)) break
        if (!room.state.get(id)?.vouched) break
        const st = room.state.get(id) || {}
        const now = Date.now()
        const recent = (st.walkTimes || []).filter((t) => now - t < WALK_WINDOW_MS)
        if (recent.length >= WALK_BURST) {
          st.walkTimes = recent
          room.state.set(id, st)
          break
        }
        recent.push(now)
        st.walkTimes = recent
        const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
        const at = {
          x: Math.max(0, Math.min(1, num(msg.x))),
          y: Math.max(0, Math.min(1, num(msg.y))),
          f: msg.f === -1 ? -1 : 1,
          m: msg.m ? 1 : 0,
          /**
           * ⚠️ WHICH SWING IS OUT, AS A SMALL WHOLE NUMBER. 0 is none, 1..6 are the slots of
           * the mover's own move table, and 7..9 are the three big casts — the relay does not
           * know or care what any of them mean, it just will not forward a number outside that
           * range. Everything about what the move IS lives in the drawing the other end already
           * has.
           *
           * ⚠️ 10 RATHER THAN 6 BECAUSE A CAST HAS TO REACH THE HOST, and 10 rather than 9 because
           * there is a fourth kind now — the ceiling is SLOTS.length + 6 and moves whenever that
           * list does. Damage to a shared boss
           * is worked out by the machine running it, from what everybody else broadcasts — so a
           * cast the relay clipped was a cast that did nothing to a friend's boss at all.
           */
          a: Math.max(0, Math.min(10, Math.round(num(msg.a)))),
          /** which of eight ways it is aimed — see octantOf; absent reads as straight ahead */
          d: Math.max(0, Math.min(7, Math.round(num(msg.d)))),
          /**
           * ⚠️ HOW FAR OFF THE GROUND, IN TENTHS. A jump is drawn on everybody's screen, so
           * the height has to travel — but it is a picture rather than a rule: nothing anybody
           * else sends decides what hits YOU, so a tenth is all the precision that is worth
           * fifteen messages a second. Absent reads as standing, which is what an old client is.
           */
          j: Math.max(0, Math.min(9, Math.round(num(msg.j)))),
          /**
           * ⚠️ HOW HARD A BOLT WAS THROWN, IN TENTHS. Only the bolt charges, so this is 0
           * for everything else — and a client that does not send it means exactly that, which
           * is why absent reads as none rather than as anything. Damage to a shared boss is
           * worked out by the machine running it from what everybody broadcasts, so without
           * this a friend's charged bolt landed as a plain one. See BOLT_UP in cast.ts.
           */
          c: Math.max(0, Math.min(9, Math.round(num(msg.c)))),
          /**
           * ⚠️ ON THE FLOOR, AS ONE BIT. Being down is already drawn for yourself; without
           * this it was drawn for nobody else, so the one moment in a shared fight worth
           * reacting to was invisible. It decides nothing — a peer can neither hurt you nor be
           * hurt by you — so the worst a lie here buys is lying down.
           */
          k: msg.k ? 1 : 0,
        }
        st.at = at
        room.state.set(id, st)
        broadcastVouched(room, { type: 'walk', from: id, ...at }, id)
        break
      }

      /**
       * A boss in the park: one person's minion, stood up big for everybody.
       *
       * ⚠️ SOMEBODY HAS TO OWN IT, and whoever called it is the only honest candidate. A relay
       * that ran the boss would be a relay with an opinion about a fight — the thing the bout
       * handler below goes out of its way never to be — and a boss nobody owned would be a boss
       * each machine ran its own copy of, which is exactly the "why do our hits disagree" this
       * exists to stop. So: its caller runs it, everybody else is TOLD about it, and the relay's
       * whole job is making sure there is one of them.
       *
       * ⚠️ ONE PER PARK, ARBITRATED HERE. Two people pressing the button in the same second
       * cannot both own it, and no amount of client agreement settles that race — the relay is
       * the only place that can say which press arrived first.
       *
       * ⚠️ AND IT IS A DRAWING, so it goes through the same size cap and the same silence a look
       * does. The relay still never looks inside one.
       */
      case 'boss': {
        if (!isPark(joinedRoomId)) break
        const st = room.state.get(id) || {}
        if (!st.vouched) break
        const now = Date.now()
        const recent = (st.bossTimes || []).filter((t) => now - t < BOSS_WINDOW_MS)
        if (recent.length >= BOSS_BURST) {
          st.bossTimes = recent
          room.state.set(id, st)
          break
        }
        recent.push(now)
        st.bossTimes = recent
        room.state.set(id, st)
        /* sending no drawing is putting it away, and only whoever called it may */
        if (msg.art == null) {
          if (room.boss && room.boss.by === id) {
            room.boss = null
            broadcastVouched(room, { type: 'boss', from: id, art: null }, id)
          }
          break
        }
        if (room.boss && room.boss.by !== id) {
          send(ws, {
            type: 'error',
            code: 'boss-taken',
            message: 'Somebody else has a boss out already',
          })
          /* ⚠️ AND HAND THEM THE ONE THAT IS OUT. The loser of the race has already stood a boss
             up on their own screen — waiting for permission before showing it would put a round
             trip in front of every boss anybody ever calls. Sending the real one here is what
             lets them back their own out and join this fight instead, with nothing to plumb. */
          send(ws, {
            type: 'boss',
            from: room.boss.by,
            name: room.boss.name || '',
            art: room.boss.art,
            ...(room.boss.at || {}),
          })
          break
        }
        if (typeof msg.art !== 'object') break
        let bossSize = 0
        try {
          bossSize = JSON.stringify(msg.art).length
        } catch {
          break
        }
        if (bossSize > MAX_LOOK_BYTES) {
          send(ws, {
            type: 'error',
            code: 'look-too-big',
            message: 'That creature is too detailed to stand up as a boss',
          })
          break
        }
        const bossName = typeof msg.name === 'string' ? msg.name.trim().slice(0, MAX_NAME_LEN) : ''
        room.boss = { by: id, name: bossName, art: msg.art, at: null }
        broadcastVouched(room, { type: 'boss', from: id, name: bossName, art: msg.art }, id)
        break
      }

      /**
       * Where the boss is and how much of it is left, from the machine running it.
       *
       * ⚠️ THE SAME SHAPE AS A WALK AND THE SAME SUSPICION OF IT — clamped rather than rejected,
       * so a bad frame is a boss at the edge of the field rather than a boss that disappears.
       *
       * ⚠️ `h` IS A FRACTION ON PURPOSE. What is left of a boss goes out as a share of what it
       * started with, so the relay needs no idea how much health a boss has — that number can be
       * retuned on the client, or differ per boss later, without this file ever knowing.
       */
      case 'bstep': {
        if (!isPark(joinedRoomId)) break
        const st = room.state.get(id) || {}
        if (!st.vouched) break
        if (!room.boss || room.boss.by !== id) break
        const now = Date.now()
        const recent = (st.bstepTimes || []).filter((t) => now - t < WALK_WINDOW_MS)
        if (recent.length >= WALK_BURST) {
          st.bstepTimes = recent
          room.state.set(id, st)
          break
        }
        recent.push(now)
        st.bstepTimes = recent
        room.state.set(id, st)
        const bnum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
        const bat = {
          x: Math.max(0, Math.min(1, bnum(msg.x))),
          y: Math.max(0, Math.min(1, bnum(msg.y))),
          f: msg.f === -1 ? -1 : 1,
          /**
           * The move slot, or a cast above it.
           *
           * ⚠️ 0–10 RATHER THAN 0–6. Six are the move slots and 0 is "nothing"; everything
           * above is one of the boss's big committed attacks, which ride here so they cost no
           * message of their own — see cast.ts. The ceiling is SLOTS.length + 6 and moves when
           * that list does; this said "seven, eight and nine" while the code already allowed
           * ten, which is the arithmetic a fourth kind changed. Still clamped, because this
           * object is rebuilt rather than relayed and a console should not name a kind that
           * does not exist.
           */
          a: Math.max(0, Math.min(10, Math.round(bnum(msg.a)))),
          /* how hard a charged thing was thrown, in tenths — see the note on the peer's `c` */
          c: Math.max(0, Math.min(9, Math.round(bnum(msg.c)))),
          h: Math.max(0, Math.min(1, bnum(msg.h))),
          /**
           * Mid-pivot, so the window is visible to everybody and not only to whoever is running
           * the boss.
           *
           * ⚠️ COERCED, NOT FORWARDED. Every other field here is clamped or squared off
           * because this object is rebuilt rather than relayed — a whitelist is what stops a
           * console sending a boss with a thousand-wide hitbox. A boolean gets the same
           * treatment, which is `=== true` rather than anything truthy.
           *
           * ⚠️ AND A CLIENT THAT DOES NOT SEND IT IS FINE. Absent reads as false, which is
           * what the park did before the pivot existed.
           */
          t: msg.t === true,
          /**
           * Which of eight ways its swing points — see octantOf.
           *
           * ⚠️ IT HAS TO TRAVEL OR TWO MACHINES DISAGREE ABOUT WHAT HIT YOU. A remote boss's
           * swing is re-derived on each viewer's machine from what it sent; with only a facing,
           * a diagonal attack is diagonal on the host's screen and horizontal on everyone
           * else's. That is the one disagreement a fight cannot survive.
           *
           * ⚠️ CLAMPED TO 0–7 like every other field here, because this object is rebuilt
           * rather than relayed. Absent reads as 0, which is straight ahead — what a client from
           * before omnidirectional attacks was effectively saying.
           */
          d: Math.max(0, Math.min(7, Math.round(bnum(msg.d)))),
        }
        room.boss.at = bat
        broadcastVouched(room, { type: 'bstep', from: id, ...bat }, id)
        break
      }

      /**
       * One player's buttons for one frame of a bout.
       *
       * ⚠️ THE RELAY DOES NOT SIMULATE ANYTHING, and that is the design rather than a shortcut.
       * Both machines run the same fight from the same inputs — the simulation is a pure function
       * of state and inputs, checked bit-identical over 20,000 frames — so all that has to cross
       * the wire is which buttons were down on which frame. Nobody is authoritative, neither
       * player waits to be told what happened to them, and the relay cannot be wrong about a fight
       * because it has no opinion about one.
       *
       * ⚠️ SIX BITS AND A FRAME NUMBER. An input is a bitmask, so validating it is a mask and a
       * range check rather than six field checks that a future button would silently escape.
       */
      case 'step': {
        if (!isBout(joinedRoomId)) break
        const st = room.state.get(id)
        if (!st?.vouched) break
        const n = msg.n
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 216000) break
        const now = Date.now()
        const recent = (st.stepTimes || []).filter((t) => now - t < WALK_WINDOW_MS)
        if (recent.length >= STEP_BURST) {
          st.stepTimes = recent
          room.state.set(id, st)
          break
        }
        recent.push(now)
        st.stepTimes = recent
        room.state.set(id, st)
        broadcastVouched(room, { type: 'step', from: id, n, in: (msg.in | 0) & 63 }, id)
        break
      }

      case 'auth': {
        /**
         * A signed-in player proving who they are, so their results can be credited.
         *
         * ⚠️ WITHOUT THIS, MULTIPLAYER SCORES GO NOWHERE FOR ANYONE WHO HAS CLAIMED A HANDLE.
         * finalize_round_rpc skips any name owned by an account unless the caller vouches for
         * the player using it, and the relay had no way to vouch — so YAYA and Krazay could
         * play a full round and have it credited to neither of them, silently. That rule is
         * right: a handle with an account behind it must not be writable by whoever types it.
         * The missing half was the proof, and this is it.
         *
         * The id comes from Supabase's answer, never from the message — a client-supplied
         * userId would hand anyone else's handle to anyone who asked.
         *
         * Never broadcast: peers learn names, never account ids.
         *
         * ⚠️ A DOUBT IS ASKED AGAIN, BECAUSE THIS FRAME IS NEVER SENT TWICE. The client sends it
         * once per socket, so until 27 Nov 2026 one 503 or timeout here was the answer for the
         * socket's whole life: a claimed handle uncredited for the round, a member never let into
         * a park or a bout and told at PARK_VOUCH_MS that it is for people with an account. Now a
         * refused token or a suspended account is final, as before, and anything Supabase did not
         * answer is asked again a few times inside PARK_VOUCH_MS — what each answer means and how
         * long to wait are server/lib/signIn.mjs's, and only a 'yes' ever lets anybody in.
         * scripts/relay-signin-retry.test.mjs plays it against a Supabase that blips;
         * scripts/relay-fail-closed.test.mjs still holds an outage that lasts to a refusal.
         */
        if (typeof msg.token !== 'string' || msg.token.length > 4096) break
        /* see authInFlight above: cheap frames with an expensive tail, counted here because
           nothing else counts them — the only general ceiling is a frame's size. It is held
           for every retry below, so a client cannot start a second check beside them. */
        if (!takeAuthSlot()) break
        const token = msg.token
        /* the room this frame was sent in, which is the only door it is an answer for */
        const authRoomId = joinedRoomId
        const needsStanding = carriesArt(authRoomId)
        const startedAt = Date.now()
        /* ⚠️ still in that room. A hello elsewhere deletes this socket's entry here (leavePrevious);
           a close keeps it, on purpose — a Snake player who drops keeps their score in the round,
           and an answer already on its way still credits it — so asking AGAIN also needs the
           socket open. Nobody is asked about once they have gone. */
        const stillHere = () => joinedRoomId === authRoomId && !!room.state.get(id)
        const worthAsking = () => stillHere() && ws.readyState === ws.OPEN
        void (async () => {
          for (let attempt = 1; ; attempt++) {
            const t = await tokenAnswer(token)
            if (!stillHere()) return null
            let standing
            if (t.sure === 'yes') {
              const st0 = room.state.get(id)
              st0.userId = t.user.id
              room.state.set(id, st0)
              /* ⚠️ only rooms that carry a drawing pay for this round trip — Snake credits scores
                 off the token alone and always has, and asking twice there would slow every join
                 to buy nothing */
              if (needsStanding) standing = await standingAnswer(token, t.user.id)
              if (!stillHere()) return null
            }
            const step = signInStep({ token: t.sure, standing, needsStanding })
            if (step === 'vouched') return t.user
            if (step !== 'retry' || !worthAsking()) return null
            const wait = nextTry(attempt, startedAt, Date.now(), PARK_VOUCH_MS)
            if (wait === null) return null
            await new Promise((resolve) => setTimeout(resolve, wait))
            if (!worthAsking()) return null
          }
        })()
          .then((user) => {
            if (!user?.id) return
            const st = room.state.get(id)
            if (!st) return
            st.vouched = true
            room.state.set(id, st)
            /**
             * ⚠️ BEING HANDED THE ROSTER IS BEING LET IN, so it is sent here rather than on the
             * hello. Anybody still waiting on this round trip has received nothing a park sends,
             * which is what makes the door a door rather than a sign.
             *
             * Built from room.clients rather than room.state, because state is deliberately never
             * deleted on disconnect — walking that map instead would populate the park with
             * everybody who had ever visited it.
             */
            if (parkVouchTimer) clearTimeout(parkVouchTimer)
            const who = []
            for (const other of room.clients.keys()) {
              if (other === id) continue
              const o = room.state.get(other)
              if (!o || !o.vouched || !o.look) continue
              who.push({ from: other, name: o.name || '', art: o.look, ...(o.at || {}) })
            }
            /* ⚠️ WHOEVER ARRIVES LATE IS TOLD, or joining a fight would mean waiting for the
               boss to be called out again. The roster is already the "here is what is going on"
               message, and a boss in the field is part of what is going on. */
            const outNow =
              room.boss && room.boss.by !== id
                ? {
                    from: room.boss.by,
                    name: room.boss.name || '',
                    art: room.boss.art,
                    ...(room.boss.at || {}),
                  }
                : null
            /* ⚠️ AND THE SCENE, for the same reason the boss rides along: somebody who arrives
               after the host said which map everyone is in has no other way to learn it. */
            send(ws, {
              type: 'park',
              who,
              boss: outNow,
              /* the sender is ours and stays here: peers learn what the room is doing, never
                 which socket said so — the same rule the auth note states about account ids */
              scene: room.scene ? { map: room.scene.map, at: room.scene.at } : null,
            })
          })
          /* released whatever happened, including a rejection — a flag left true by a failure
             would lock the socket out of ever authenticating again */
          .finally(() => {
            authInFlight = false
          })
        break
      }
      /**
       * The host saying what the room is doing — see Scene in src/park/room.ts.
       *
       * ⚠️ REFUSED FROM ANYBODY WHO IS NOT THE OWNER, and that check cannot live in the client.
       * Every other park message is a fact about the sender's own body, which is why none of
       * them need a sender check; a scene says where EVERYBODY is standing, so one guest could
       * otherwise move the whole room.
       *
       * ⚠️ AND REFUSED SILENTLY. A client that is not the host has no business sending one, so
       * an error back would only tell somebody probing that they had found the right message.
       */
      case 'scene': {
        if (!isPark(joinedRoomId)) break
        const st = room.state.get(id) || {}
        if (!st.vouched || !st.userId) break
        const at = typeof msg.at === 'number' && Number.isFinite(msg.at) ? msg.at : null
        if (at === null) break
        const map = typeof msg.map === 'string' ? msg.map.slice(0, 64) : null
        void hostOfParkRoom(joinedRoomId).then((owner) => {
          if (!owner || owner !== st.userId) return
          /* ⚠️ the relay keeps the ordering too, or a late scene could un-say a newer one for
             whoever joins next — the roster hands this out, so it has to be the newest */
          if (room.scene && at <= room.scene.at) return
          room.scene = { map, at, by: id }
          broadcastVouched(room, { type: 'scene', from: id, map, at }, id)
        })
        break
      }
      /**
       * A guest asking the host to take the room through a door — see Asked in src/park/room.ts.
       *
       * ⚠️ ANYBODY IN THE ROOM MAY ASK, AND THAT IS NOT THE SAME HOLE a scene would be. A scene
       * SAYS where everybody is standing, so it is owner-only; an ask is a request, and the host
       * answers it against the doors of the map everyone is actually in. The relay cannot make
       * that judgement — it does not know what a map contains — so it does not pretend to.
       *
       * ⚠️ FORWARDED TO THE ROOM RATHER THAN TO THE OWNER, because the relay does not track
       * which socket an owner is on and would have to guess. Guests receive an ask they ignore,
       * which costs a few bytes; a lookup per ask to avoid that would cost a round trip.
       *
       * ⚠️ VOUCHED ONLY, like everything else in a park. A socket Supabase has not yet verified
       * is one the room does not show to anybody, and it must not be able to move them either.
       */
      case 'door': {
        if (!isPark(joinedRoomId)) break
        const st = room.state.get(id) || {}
        if (!st.vouched) break
        /* ⚠️ 40 IS MAP_NAME_MAX in src/park/mapDoc.ts, which is the table that owns it —
           readMapDoc trims every door target to that, so a longer ask could not match a door on
           any map that exists. This file cannot import from src, so it names the source rather
           than pretending the number is its own. */
        const to = typeof msg.to === 'string' ? msg.to.slice(0, 40) : ''
        if (!to) break
        broadcastVouched(room, { type: 'door', from: id, to }, id)
        break
      }
      case 'ready': {
        const st = room.state.get(id) || {}
        st.ready = true
        room.state.set(id, st)
        // Inform peers of ready state (server does not echo to sender)
        broadcast(room, { type: 'ready', from: id }, id)
        break
      }
      case 'spectate': {
        const st = room.state.get(id) || {}
        st.spectate = !!msg.on
        if (st.spectate) st.ready = false
        room.state.set(id, st)
        // Broadcast spectate toggles so lobby lists stay in sync
        broadcast(room, { type: 'spectate', from: id, on: !!msg.on }, id)
        break
      }
      case 'preview': {
        const st = room.state.get(id) || {}
        if (typeof msg.score === 'number') st.lastScore = Number(msg.score)
        /**
         * Remember where this snake actually IS.
         *
         * The relay only forwarded previews before; solid bodies need it to hold them, because
         * "did I just run into someone" can only be answered by whoever knows where everyone
         * is. A body is not a trail: it moves and the tail vacates, so this is the CURRENT
         * occupancy, replaced every preview, not a set that grows all round.
         */
        if (msg.state && Array.isArray(msg.state.snake)) {
          // ⚠️ the ELEMENTS are checked, not just the array. A single null in here threw
          // straight out of the message handler and stopped the process.
          st.body = msg.state.snake
            .slice(0, 4096)
            .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
            .map((p) => cellKey(Math.floor(p.x), Math.floor(p.y)))
        }
        room.state.set(id, st)
        // Only relay known fields – never spread the full client message to prevent
        // arbitrary field injection from being forwarded to other clients.
        broadcast(
          room,
          {
            type: 'preview',
            from: id,
            state: msg.state ?? null,
            score: typeof msg.score === 'number' ? Number(msg.score) : 0,
            name: typeof msg.name === 'string' ? msg.name.slice(0, MAX_NAME_LEN) : undefined,
            spectate: msg.spectate === true ? true : undefined,
          },
          id,
        )
        break
      }
      case 'tick': {
        const st = room.state.get(id) || {}
        if (typeof msg.score === 'number') st.lastScore = Number(msg.score)
        room.state.set(id, st)
        break
      }
      case 'over': {
        const r = room.round
        // Ignore over messages if there is no active round
        if (!r || !r.active) break
        // Ignore spectators and non-participants for lifecycle purposes
        if (!r.participants.has(id)) break
        const st = room.state.get(id) || {}
        if (typeof msg.score === 'number') st.lastScore = Number(msg.score)
        st.finished = true
        room.state.set(id, st)
        // Maintain per-round finished set and finish order for tie-breaks
        if (!r.finished) r.finished = new Set()
        if (!r.finished.has(id)) {
          r.finished.add(id)
          if (!r.finishOrder.includes(id)) r.finishOrder.push(id)
        }
        void tryFinalize(room, joinedRoomId)
        break
      }
      case 'error': {
        // Only relay a sanitized subset – never spread the full client message
        // to avoid forwarding arbitrary attacker-controlled fields to peers.
        const relayCode = typeof msg.code === 'string' ? msg.code.slice(0, 64) : undefined
        const relayMessage = typeof msg.message === 'string' ? msg.message.slice(0, 256) : undefined
        broadcast(room, {
          type: 'error',
          from: id,
          ...(relayCode !== undefined ? { code: relayCode } : {}),
          ...(relayMessage !== undefined ? { message: relayMessage } : {}),
        })
        break
      }
      case 'settings': {
        if (id === room.hostId && msg.settings) {
          room.settings = sanitizeSettings(msg.settings, room.settings)
          broadcast(room, { type: 'settings', settings: room.settings })
        }
        break
      }
      case 'restart': {
        if (WS_DEBUG) {
          console.log('[ws] restart received', {
            room: joinedRoomId,
            from: id,
            hostId: room.hostId,
            isHost: id === room.hostId,
            state: Array.from(room.state.entries()).map(([pid, st]) => ({
              pid,
              ready: !!st.ready,
              spectate: !!st.spectate,
            })),
          })
        }

        if (id !== room.hostId) {
          if (WS_DEBUG) {
            console.warn('[ws] restart ignored: not host', {
              room: joinedRoomId,
              from: id,
              hostId: room.hostId,
            })
          }
          break
        }

        // Generate new roundId server-side
        room.roundId = uuid()
        if (WS_DEBUG) {
          console.log(`[ws] restart accepted room=${joinedRoomId} roundId=${room.roundId}`)
        }
        // Capture fresh participants snapshot: ready && not spectating at restart time.
        // This Set is frozen for the duration of the round (except disconnects).
        const participants = new Set(
          Array.from(room.state.entries())
            .filter(([, st]) => st.ready && !st.spectate)
            .map(([pid]) => pid),
        )
        // Initialize a brand new round object; discard any previous per-round flags
        room.round = {
          active: true,
          id: room.roundId,
          participants,
          finished: new Set(),
          finishOrder: [],
          finalizing: false,
          finalized: false,
        }
        // Reset per-round flags for all known players; participants will rebuild scores
        for (const [pid, stRaw] of room.state.entries()) {
          const st = stRaw || {}
          st.finished = false
          if (participants.has(pid)) {
            st.lastScore = 0
          }
          room.state.set(pid, st)
        }
        // Broadcast restart WITH roundId for clients that want early display
        broadcast(room, { type: 'restart', roundId: room.roundId })
        // Follow with seed broadcast containing same roundId
        const seedPayload = makeSeed(room)
        if (WS_DEBUG) {
          console.log(`[ws] seed room=${joinedRoomId} roundId=${room.roundId} seed=${room.seed}`)
        }
        broadcast(room, seedPayload)
        // The apples themselves went out inside the seed above; this is just the empty
        // scoreboard, so everyone starts the round showing zeroes rather than last round's.
        if ((room.settings || DEFAULT_SETTINGS).race) {
          broadcast(room, raceScorePayload(room))
        }
        // Explicit ack back to the sender so client can verify path
        send(ws, { type: 'restart-ack', roundId: room.roundId })
        break
      }
      case 'results': {
        // Client-emitted results are ignored; server is the sole source of canonical results
        break
      }
      case 'roommeta': {
        // Persist basic metadata and forward to peers; all rooms are treated as public
        const meta = room.meta || { name: joinedRoomId, public: true, createdAt: Date.now() }
        if (typeof msg.name === 'string' && msg.name.trim())
          meta.name = msg.name.trim().slice(0, MAX_ROOM_ID_LEN)
        meta.public = true
        room.meta = meta
        broadcast(room, { type: 'roommeta', name: meta.name, public: true })
        break
      }
      default: {
        // Unknown message; ignore or send error
        break
      }
    }
  }

  /**
   * ⚠️ A RELAY MUST NOT DIE OF A PEER'S PAYLOAD.
   *
   * ws.on(...) invokes this synchronously, so anything thrown in there escapes emit() and
   * takes the process down — and the process is not only multiplayer: it also serves /ice
   * (the TURN credentials every voice call needs), /usage, /relay-config and /import-trades.
   * The socket is unauthenticated and accepts any origin, so one malformed frame from any
   * browser console was an outage for all of it, repeatable as fast as Render restarts.
   *
   * Found by review: {"type":"preview","state":{"snake":[null]}} dereferenced p.x and killed
   * it. That specific hole is closed below where the body is read, but validating each field
   * one at a time is a race the relay loses eventually. This is the backstop that makes the
   * whole class survivable.
   */
  ws.on('message', (data) => {
    try {
      handleMessage(data)
    } catch (err) {
      console.error('[ws] message handler threw — connection kept alive', err)
      try {
        send(ws, { type: 'error', code: 'bad-message', message: 'Message could not be processed' })
      } catch {
        /* the socket may already be gone; there is nothing further to do */
      }
    }
  })

  ws.on('close', () => {
    if (parkVouchTimer) clearTimeout(parkVouchTimer)
    if (!joinedRoomId) return
    const room = rooms.get(joinedRoomId)
    if (!room) return
    /* no host, no `over`, no presence: a Lab room hears only that somebody it let in has gone */
    if (room.lab) return leaveLab(room, joinedRoomId)
    room.clients.delete(id)
    /* ⚠️ A BOSS IS RUN BY THE MACHINE THAT CALLED IT, so when that machine goes the boss goes —
       otherwise the park keeps a boss nobody is stepping and nobody else is allowed to replace.
       Peers drop their own copy on the `over` broadcast below, which they already handle. */
    if (room.boss && room.boss.by === id) room.boss = null
    /* ⚠️ AND THE SCENE GOES WITH ITS HOST, for the same reason the boss does: a room cannot be
       run by somebody who has left, and a scene nobody can change is a map everybody is stuck
       in. Whoever is still here keeps walking what they have; whoever arrives next is told
       nothing rather than something out of date. See the lobby design — a room that outlives
       its host needs a host election, which is a lot of machinery for eight people. */
    if (room.scene && room.scene.by === id) room.scene = null
    // Prune participant from active round, if present.
    // Policy: disconnecting participants are removed from the round and
    // no longer required (or counted) for finalization.
    try {
      const r = room.round
      if (r && r.active && r.participants && r.participants.has(id)) {
        if (!r.finished) r.finished = new Set()
        // Keep them IN the round, with the score they had when they left.
        //
        // We used to drop leavers from the round entirely, so a player who died and
        // closed the tab vanished from the results. Their score is still right here --
        // room.state is never deleted on disconnect and lastScore is updated live -- so
        // there is no reason to throw it away. Mark them finished instead: they can't
        // finish later, and leaving them un-finished blocks the round for everyone else.
        //
        // Deliberately NOT added to finishOrder: on a tie, someone who played it out
        // should rank above someone who left, and finishIdx defaults to last.
        r.finished.add(id)
        // If this was the last player still going, this finalizes the round now.
        void tryFinalize(room, joinedRoomId)
      }
    } catch {
      /* ignore */
    }
    const wasHost = room.hostId === id
    if (wasHost) {
      room.hostId = null
      pickHost(room)
      if (room.hostId) broadcast(room, { type: 'host', hostId: room.hostId })
    }
    if (room.clients.size === 0) {
      // A round exists only in this process's memory, so dropping the room is what
      // silently loses everyone's scores when the last person leaves. Finalize first,
      // then delete — otherwise the async finalize races the delete and loses.
      const r = room.round
      if (r && r.active && !r.finalized && !r.finalizing) {
        /* ⚠️ AFTER AN AWAIT, SO BY IDENTITY AND NOT BY NAME — see forgetRoom (#536) */
        void tryFinalize(room, joinedRoomId).finally(() => forgetRoom(rooms, joinedRoomId, room))
      } else {
        rooms.delete(joinedRoomId)
      }
    } else {
      // Notify remaining peers that this player has left so they can
      // clear lobby rows and any per-player state.
      try {
        broadcast(room, { type: 'over', from: id, reason: 'quit' })
      } catch {
        /* ignore */
      }
      broadcast(room, { type: 'presence', count: room.clients.size })
    }
  })

  ws.on('error', () => {
    try {
      ws.close()
    } catch {
      /* ignore */
    }
  })
})

/**
 * ⚠️ A SOCKET THAT DIED WITHOUT SAYING SO STILL HOLDS ITS ROOM.
 *
 * TCP does not necessarily tell you when a peer vanishes — a laptop lid, a dropped mobile
 * connection, a NAT timeout — so ws never fires 'close' and the client stays in room.clients
 * forever. clients.size can then never reach 0, so the room is never deleted. That is the same
 * end state as the room leak fixed in the hello handler, arrived at with nobody doing anything
 * wrong.
 *
 * The standard ws remedy: mark every connection dead, ping, and let a pong revive it. Anything
 * still dead on the next sweep is terminated, which runs its close handler and frees the room
 * properly rather than just dropping the reference.
 */
const HEARTBEAT_MS = Number(process.env.HEARTBEAT_MS || 30000)
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) {
      try {
        ws.terminate()
      } catch {
        /* already gone */
      }
      return
    }
    ws.isAlive = false
    try {
      ws.ping()
    } catch {
      /* the next sweep will terminate it */
    }
  })
  // and drop connection-rate entries that have aged out, so the gate cannot grow without bound
  connGate.prune()
  // and the Lab's per-account windows nobody has used this second, for the same reason
  forgetSpent(labPersonTimes, Date.now())
}, HEARTBEAT_MS)
// unref so the interval never keeps the process alive on its own during a shutdown
heartbeat.unref?.()
wss.on('close', () => clearInterval(heartbeat))

/* the port actually bound, not the one asked for: PORT=0 lets the OS choose, which is how
   scripts/relay-harness.mjs starts a relay for a test that cannot collide with one running */
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[ws-server] listening on :${server.address().port}`)
})
