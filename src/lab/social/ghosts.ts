/**
 * Friends' ghosts on a call: each friend's best run of a toy this call, kept so it can ride beside
 * yours, and your own best kept so it can be sent to them. Pure — the book and every decision about
 * it — so ghosts.test.ts and useCallGhosts.hook.test.ts can ask it without a call; useCallGhosts.ts
 * joins it to the party channel. The first toy is Bike trials (gpu/trialsGhost.ts holds its codec).
 *
 * The wire is one party kind, `ghost`, on the call's own channel:
 * - `{act:'run', toy, v:1, course, frames, every, run}` — a finished run, your best this call, sent
 *   once when it finishes and again only in answer to an ask;
 * - `{act:'ask', toy, v:1}` — sent once when you arrive on the toy (and when the Lab's gate opens
 *   again), so you get the runs friends finished before you came.
 *
 * ⚠️ BEST THIS CALL, NOT EVERY RUN, AND ONLY THE FASTEST IS KEPT. A friend who remounts the toy
 * starts a new best and sends a slower run than the one you hold; it never replaces it. A new call
 * is a new book, on both sides.
 *
 * ⚠️ AN ASK IS ANSWERED AT MOST ONCE EVERY ANSWER_MS, WITH ONE TRAILING ANSWER. Everybody on a call
 * arriving on the toy at once (a bus stop, a follow) is N asks in a moment, and an answer goes to
 * the whole call — so answering each would be N² messages for one fact. The first ask is answered
 * at once, and anybody who asks inside the next two seconds is answered once at their end. A run
 * sent for any reason counts: an answer within two seconds of your own finish would only repeat it.
 */
import { isToyId } from './gate'

/** the party kind a ghost travels as */
export const GHOST_KIND = 'ghost'
/** an ask is answered at most once in this long, with one trailing answer */
export const ANSWER_MS = 2000
/** every friend on a full call (CALL_HARD_LIMIT 12, less you) */
export const MAX_CALL_GHOSTS = 11

/** how one toy's runs travel: read is the codec's own decoder, which refuses anything it did not write */
export type GhostCodec<T> = {
  /** the course a run was ridden on; another course's ghost would ride through this ground */
  course: string
  /** frames between samples, as the run was packed */
  every: number
  read(run: string, frames: number, every: number): T | null
}

export type GhostWire =
  | {
      act: 'run'
      toy: string
      v: 1
      course: string
      frames: number
      every: number
      run: string
    }
  | { act: 'ask'; toy: string; v: 1 }

/**
 * A ghost message as it may arrive from somebody else's client, or null. Only its shape: what the
 * run holds is the codec's to believe, and whom it is from the hook's (the call's roster).
 */
export function readGhostWire(body: unknown): GhostWire | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (b.v !== 1 || !isToyId(b.toy)) return null
  if (b.act === 'ask') return { act: 'ask', toy: b.toy, v: 1 }
  if (b.act !== 'run') return null
  if (typeof b.course !== 'string' || typeof b.run !== 'string') return null
  if (!Number.isInteger(b.frames) || !Number.isInteger(b.every)) return null
  return {
    act: 'run',
    toy: b.toy,
    v: 1,
    course: b.course,
    frames: b.frames as number,
    every: b.every as number,
    run: b.run,
  }
}

/** a friend's run, held: drawn in GHOST_TINTS[colour % 6] (gpu/trials.ts) and named in the legend */
export type CallGhost<T> = { id: string; name: string; frames: number; colour: number; ghost: T }

export type Book<T> = {
  /** your best finished run this call, as it was sent */
  mine: { frames: number; run: string } | null
  /** each friend's fastest run this call, in the order they first arrived */
  theirs: readonly CallGhost<T>[]
  /** when your run last went out (a finish or an answer), and when a trailing answer is due */
  sentAt: number | null
  due: number | null
}

export const newBook = <T>(): Book<T> => ({ mine: null, theirs: [], sentAt: null, due: null })

export const askWire = (toy: string): GhostWire => ({ act: 'ask', toy, v: 1 })
export const runWire = (
  toy: string,
  codec: Pick<GhostCodec<unknown>, 'course' | 'every'>,
  mine: { frames: number; run: string },
): GhostWire => ({
  act: 'run',
  toy,
  v: 1,
  course: codec.course,
  frames: mine.frames,
  every: codec.every,
  run: mine.run,
})

/** a finished run of yours: kept, and to be sent, only when it beats your best this call */
export function offerMine<T>(
  book: Book<T>,
  frames: number,
  run: string,
  now: number,
): { book: Book<T>; send: boolean } {
  if (book.mine && frames >= book.mine.frames) return { book, send: false }
  /* the run going out answers anybody still waiting on a trailing answer */
  return { book: { ...book, mine: { frames, run }, sentAt: now, due: null }, send: true }
}

/** the lowest colour nobody holds, so a friend keeps theirs while others come and go */
function firstFree(theirs: readonly { colour: number }[]) {
  const taken = new Set(theirs.map((g) => g.colour))
  let k = 0
  while (taken.has(k)) k++
  return k
}

/**
 * A friend's run off the call: held when it is for this toy and course, the codec believes it, and
 * it is faster than the one already held from them. A friend keeps their colour when their run is
 * replaced; a newcomer takes the lowest one free. The sender being on the call is the caller's to
 * ask (useCallGhosts, from the call's own roster).
 */
export function receiveRun<T>(
  book: Book<T>,
  from: string,
  name: string,
  wire: Extract<GhostWire, { act: 'run' }>,
  toy: string,
  codec: GhostCodec<T>,
): Book<T> {
  if (wire.toy !== toy || wire.course !== codec.course) return book
  const held = book.theirs.find((g) => g.id === from)
  if (held && wire.frames >= held.frames) return book
  if (!held && book.theirs.length >= MAX_CALL_GHOSTS) return book
  const ghost = codec.read(wire.run, wire.frames, wire.every)
  if (ghost === null) return book
  const next: CallGhost<T> = {
    id: from,
    name: name.slice(0, 40),
    frames: wire.frames,
    colour: held ? held.colour : firstFree(book.theirs),
    ghost,
  }
  return {
    ...book,
    theirs: held ? book.theirs.map((g) => (g === held ? next : g)) : [...book.theirs, next],
  }
}

/**
 * A friend asked for runs: send yours now, or once at the end of the ANSWER_MS since it last went
 * out (`wake` is when to come back for it), or not at all when you have none this call.
 */
export function answerAsk<T>(
  book: Book<T>,
  now: number,
): { book: Book<T>; send: boolean; wake: number | null } {
  if (!book.mine) return { book, send: false, wake: null }
  if (book.sentAt === null || now - book.sentAt >= ANSWER_MS)
    return { book: { ...book, sentAt: now, due: null }, send: true, wake: null }
  if (book.due !== null) return { book, send: false, wake: book.due }
  const due = book.sentAt + ANSWER_MS
  return { book: { ...book, due }, send: false, wake: due }
}

/** the trailing answer, when its moment has come */
export function answerDue<T>(book: Book<T>, now: number): { book: Book<T>; send: boolean } {
  if (book.due === null || now < book.due || !book.mine) return { book, send: false }
  return { book: { ...book, sentAt: now, due: null }, send: true }
}

/** only friends still on the call: somebody who has left takes their ghost with them */
export function prune<T>(book: Book<T>, roster: ReadonlySet<string>): Book<T> {
  const theirs = book.theirs.filter((g) => roster.has(g.id))
  return theirs.length === book.theirs.length ? book : { ...book, theirs }
}

/** the legend's order: fastest first, a tie by colour */
export const fastestFirst = <T>(theirs: readonly CallGhost<T>[]) =>
  [...theirs].sort((a, b) => a.frames - b.frames || a.colour - b.colour)

/** what the status region has said: each friend and time told already, and whom it names now */
export type News = { told: ReadonlySet<string>; naming: readonly string[] }
export const noNews: News = { told: new Set(), naming: [] }

/**
 * What a screen reader is told about friends' runs: each friend's run once, when it arrives, and
 * again only when they beat it — never again because somebody else's arrived, and never for a list
 * that merely re-rendered. `said` is null when there is nothing new, so the status region keeps its
 * last sentence rather than being emptied and refilled, which some readers would announce twice.
 *
 * ⚠️ AND `''` WHEN A FRIEND IT NAMES IS NO LONGER DRAWN. A status region is read long after it is
 * announced — a screen reader's cursor finds it in the page — so its sentence is a standing claim,
 * and on 77256a28 it kept saying Josh's run rode with you after the legend had gone: a stranger
 * joining, sharing off, Josh leaving, the call ending. Emptying it is not announced, and `told`
 * keeps everything said, so the same run drawn again when the gate opens is not said twice.
 */
export function ghostNews(
  news: News,
  ghosts: readonly Pick<CallGhost<unknown>, 'id' | 'name' | 'frames'>[],
  time: (frames: number) => string,
): { news: News; said: string | null } {
  const fresh = ghosts.filter((g) => !news.told.has(`${g.id}:${g.frames}`))
  if (!fresh.length) {
    const drawn = new Set(ghosts.map((g) => g.id))
    if (news.naming.every((id) => drawn.has(id))) return { news, said: null }
    return { news: { ...news, naming: [] }, said: '' }
  }
  return {
    news: {
      told: new Set([...news.told, ...fresh.map((g) => `${g.id}:${g.frames}`)]),
      naming: fresh.map((g) => g.id),
    },
    said: fresh
      .map((g) => `${g.name}'s best run this call, ${time(g.frames)}, rides with you as a ghost.`)
      .join(' '),
  }
}
