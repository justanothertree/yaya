import { myPeerId, onParty, sendParty, voiceSession } from '../voice/voiceSession'
import { joinGuides } from '../draw/guides'
import { MAX_LAYERS, readDrawing, readStroke, type Drawing, type Stroke } from '../draw/strokes'
import { readLayerOp, type LayerOp } from '../draw/layerOps'

/**
 * Drawing on the same page as somebody else.
 *
 * ⚠️ STROKES TRAVEL, NOT PIXELS — the same trade as the jam, and it holds for the same reasons. A
 * committed stroke is a tool, a colour and a short list of points: under a hundred bytes, against
 * a canvas share that would be a video of one person's window. So everybody renders it themselves
 * at their own resolution, it stays sharp, and it costs about what a chat message costs.
 *
 * ⚠️ A STROKE IS SENT WHEN IT IS FINISHED, not while it is being drawn. Streaming every pointer
 * move would be dozens of messages a second per person for a line that is not final yet, and the
 * only thing it buys is watching a hand move. What it costs is a shared picture that disagrees
 * with itself whenever somebody changes their mind mid-stroke, because half the room already has
 * the abandoned version. Finished strokes are atomic, so the picture is always somebody's actual
 * work.
 *
 * There is deliberately no conflict resolution, because strokes do not conflict: paint is applied
 * in the order it arrives, and two people drawing in the same place get what two people drawing in
 * the same place get. Ordering differences between machines are invisible unless the strokes
 * overlap, and when they do, "whoever's arrived last is on top" is what happens on paper too.
 */

/** Most strokes a second one person may add before the rest are dropped. */
const BURST = 20
const WINDOW_MS = 1000

type State = { on: boolean; peers: Record<string, string> }
let state: State = { on: false, peers: {} }
const listeners = new Set<() => void>()

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

const rate = new Map<string, number[]>()
function allowed(peer: string): boolean {
  const now = performance.now()
  const hits = (rate.get(peer) ?? []).filter((t) => now - t < WINDOW_MS)
  if (hits.length >= BURST) {
    rate.set(peer, hits)
    return false
  }
  hits.push(now)
  rate.set(peer, hits)
  return true
}

/**
 * ⚠️ TURNING SHARING ON USED TO PUT YOU IN FRONT OF A BLANK PAGE.
 *
 * Only finished strokes travel, and only from the moment you are listening — so everything drawn
 * before you arrived simply did not exist for you. Two people were then drawing on two different
 * pictures, with nothing on screen to say so, and every stroke after that made the gap wider. It
 * is the same failure clearing and undo each had, one layer up: the room had messages for
 * CHANGES and none for the state those changes are changes to.
 *
 * So a blank arrival asks, and whoever has the picture sends it.
 *
 * ⚠️ ONLY WHEN YOUR PAGE IS BLANK, and that is a rule about consent rather than about bytes. If
 * you have drawn something, you are not joining their picture — you are bringing your own, and
 * replacing it with theirs would destroy work to fix a synchronisation problem. Two people who
 * each already have a drawing stay as they are; there is no honest merge of two different
 * pictures, and pretending otherwise would pick a winner silently.
 */
const ASK_FOR_MS = 12000
/**
 * Packed JSON, split so no single message is enormous.
 *
 * ⚠️ SIZED FROM THE LARGEST ORDINARY PICTURE, not from a comfortable-looking number: the pair below
 * covers 3,900 lines of 60 points. It does not cover everything the format allows. 4,000 of those are
 * past it, and so are 900 of 300 points, and a picture past it is never sent and nothing says so.
 *
 * ⚠️ FEWER, BIGGER MESSAGES rather than many small ones. The chunking exists to stay under
 * a per-message size limit; a hundred sends in a tight loop trades that for a per-second rate
 * limit, which drops messages instead of rejecting them and would leave a transfer permanently
 * one chunk short.
 */
const CHUNK = 48000
/** Only ever a limit on what a peer may make US hold while a transfer is in flight. */
const MAX_CHUNKS = 40

let asking = 0
let parts: string[] = []
let partIds: unknown[] = []
let partHidden: unknown[] = []
let partsOf = 0
/** whose picture is arriving, and which of their answers: pieces of two put together would be neither.
    ⚠️ The same friend can send a second while a piece of the first is missing, because somebody else
    asked. Filled from that one, the picture was half of each, and the names were for the wrong lines */
let partsFrom = ''
let partsIn: unknown
/** the last ask from here that its sender had heard: see `said` */
let partsAsk = 0
/** since when its sender has had everything that was said, or null from a friend on the old code: see `heardFrom` */
let partsHeard: number | null = null
/**
 * ⚠️ ONE LOST PIECE USED TO LOSE THE PICTURE FOR GOOD. Asking stops at the first one, because another
 * ask would start the whole transfer again, and nothing started it again when the rest never came. So
 * when no piece has come for this long it is asked for again.
 */
let stalled: ReturnType<typeof setTimeout> | null = null
const STALL_MS = 5000
let answerTimer: ReturnType<typeof setTimeout> | null = null

/**
 * ⚠️ THE ASK HAS TO BE REPEATED, and not asking twice is what made joining a drawing already
 * in progress land on a blank page. "Share everything" can be on already when the room mounts,
 * which is the one moment the call's channel is least likely to exist yet. sendParty drops a
 * message on the floor when there is no channel, silently and correctly, so the single ask
 * evaporated and nothing ever asked again: a blank page, no error, and every stroke afterwards
 * widening the gap.
 *
 * It stops the instant a chunk of a drawing arrives, and misses its turn while this page has something
 * of its own — then you are not joining theirs, and the room's own rule takes over.
 */
let askTimer: ReturnType<typeof setInterval> | null = null
let asks = 0
const MAX_ASKS = 8
const ASK_EVERY_MS = 1500

/**
 * What friends have put on this page since it asked.
 *
 * ⚠️ A FRIEND DOES NOT STOP DRAWING BECAUSE YOU ASKED. The next line they finished landed on the
 * blank page, which was then not blank, so their picture was refused: one line and no drawing, and
 * nothing asked again. So a page holding only these is still waiting for the picture, and the room
 * puts the picture under them.
 */
let since = new Set<string>()
/** the last paper anybody picked in that time, you or a friend, which does not make the page yours */
let sincePaper: string | null = null
/** and the last that anybody said about which frame to be on, which comes with the speed: who it was, and the
    last ask from here by then. See `speedFor` */
let sinceReel: { fps: number; by: string; at: number } | null = null
/**
 * Who has changed something other than by drawing, 'me' or a friend's id, and the last ask there had been
 * when they did.
 *
 * ⚠️ A PICTURE ONLY KNOWS WHAT ITS SENDER HAD HEARD. One that left just before your new layer, your
 * paper or another friend's Undo reached them is from before it, and would take it off this page and
 * no other. It says the last ask its sender had heard, and messages arrive in the order they were sent:
 * if that ask came after the change, the change is in it. If not it is let go, and asked for again. What
 * its sender did is in it in any case. (Somebody who was not there to hear of what you did never has it, however
 * often they are asked: that is `setUp`.)
 */
let said = new Map<string, number>()
/**
 * When you first changed the paper or the layers while waiting. That is not yet a page of your own.
 *
 * ⚠️ A FRIEND WHO COMES WITH A BLANK PAGE AFTER THAT NEVER HEARS OF IT. The first line they drew made
 * theirs a page with something to send, and it was sent to you: your paper and your layers were gone. So
 * an ask says how long ago it was, and somebody who came later than that has nothing for you. You have
 * every line they have drawn since they came. Unless they came with a drawing, have opened one, or have
 * been sent what was there before: that is what you are waiting for, and a paper you picked meanwhile is no
 * reason to go without it.
 */
let setUp = Infinity
const settingUp = () => {
  if (waiting() && setUp === Infinity) setUp = performance.now()
}
/**
 * How far back this page goes: when there was first anything on it, and since when it has everything that
 * was said. That is since it was turned on here, in a call that was joined by then, or for ever if there was
 * a drawing here by then. Once it has been sent another's page, or their drawing, that is as long as they
 * have: see `h`.
 *
 * ⚠️ A PAGE THAT IS NOT THE DRAWING IS MOSTLY YOUR OWN, SENT BACK. A friend with a blank page heard the
 * paper you picked, and then had something to send: yours, as it was a moment ago, without what you had
 * done since. And with two of them, the one that came first was taken for good, which could be the one
 * with a paper and nothing else. So an ask says how far back you have, and a page that began after that
 * is not sent: you have heard all of it. And one that is sent says how old it is, because of two of them
 * the older has all there is on the other, unless somebody brought one of them. ⚠️ Not by the clock on the
 * wall, which can be put back or on while you draw.
 */
let began = Infinity
/** in ms, and sent for what was there when this was turned on */
const AS_OLD_AS_CAN_BE = 1e12
let heardFrom = 0
/** and how old the oldest of those pages is that has been put on this one */
let taken = Infinity
const marked = () => {
  if (began === Infinity) began = performance.now()
}
/** how many drawings have been let go, for being out of date or for never finishing: neither need ever stop */
let passed = 0
const MAX_PASSED = 3
/**
 * Which ask an answer is for.
 *
 * ⚠️ TWO PEOPLE CAN ANSWER, AND THE SECOND ANSWER TO AN ASK YOU HAVE GIVEN UP ON LOOKS LIKE THE FIRST
 * ANSWER TO YOUR NEXT ONE. Waiting a while cannot tell them apart: how late it is depends on how far
 * away they are. So each ask has a number, an answer says whose asks it is for and the last number it
 * heard from each, and one from before `firstAsk` is not taken. Numbered by the clock, so that a page
 * that has been reloaded does not begin again at one.
 */
let lastAsk = 0
let firstAsk = 0
/** the same for each friend on the old code who has sent a page that was let go: their answers have no number.
    Infinity is the next ask. ⚠️ Not `firstAsk`, or the drawing that somebody further away has just sent is
    let go with it */
let firstOf = new Map<string, number>()
/** who has asked since this page last answered, the number they gave, how far back they have, and when they
    set something up: see `setUp`. ⚠️ No number is a friend whose tab is from before this, who takes any page
    for the drawing */
let askers = new Map<string, { q: number | null; from: number; up: number }>()
/** everybody who can answer waits at least this long after they are first asked. It is all there is to go
    by when an answer does not say who it is for, which is a friend whose tab is from before it did */
const SOONEST_MS = 150
/**
 * And this much longer when they are waiting themselves.
 *
 * ⚠️ WHAT THEY HAVE IS NOT THE DRAWING. It is the last few lines, and a paper or some layers if they set
 * any up. But there may be nobody else to ask, so they answer as well: after anybody who has the
 * drawing, and saying what it is, which nothing in it shows. See where it is taken.
 */
const AFTER_THEM_MS = 1000

/**
 * The speed to have with a page that answers `ask`, if somebody has said one that it may not have heard of.
 *
 * ⚠️ HANDED TO THE ROOM WITH THE PICTURE, AND NO REASON TO LET THE PICTURE GO, as a layer or a paper is.
 * It was sent twice because a friend stepped to another frame, and a line of your own in that second was
 * the end of it.
 *
 * ⚠️ BUT NOT ONE FROM BEFORE THE ASK, which its sender has heard, or was not there for and has their own,
 * if only the 8 that a page begins with. Opening Frames says 8, and the animation a friend then came with
 * was at 8 here, and on their own page at the next frame you went to. Nor one they said themselves: what
 * they send has the last of those. ⚠️ And a friend on the old code does not say which ask it is, so that one goes by theirs.
 */
function speedFor(from: string, ask: number, heard: number | null): number | null {
  if (!sinceReel || heard === null) return null
  return sinceReel.by !== from && sinceReel.at >= ask ? sinceReel.fps : null
}

/** a cleared page is back at 8, which nobody says */
function clearedBy(who: string) {
  said.set(who, lastAsk)
  if (sinceReel) sinceReel = { fps: 8, by: who, at: lastAsk }
}

/** is there anything here that a friend did not just put here? Then it is your page, and stays so */
function yours(): boolean {
  const mine = myPicture?.()
  if (!mine) return false
  return (!!mine.bg && mine.bg !== sincePaper) || mine.ids.some((id) => !id || !since.has(id))
}

/** still waiting to be sent the drawing somebody else has? */
const waiting = (): boolean => asking > 0 && Date.now() - asking <= ASK_FOR_MS
/** and is what is here only what has been put here since? See `AFTER_THEM_MS` */
const stillWaiting = (): boolean => waiting() && !yours()

/** no longer about to answer: it has been done, by this page or by somebody else */
function dropAnswer() {
  if (answerTimer) clearTimeout(answerTimer)
  answerTimer = null
  askers = new Map()
}

/** What has arrived of a picture, let go of: it was put together, or it is out of date. */
function dropParts() {
  if (stalled) clearTimeout(stalled)
  stalled = null
  parts = []
  partIds = []
  partHidden = []
  partsOf = 0
  partsFrom = ''
  partsIn = undefined
  partsAsk = 0
  partsHeard = null
}

function stopAsking() {
  if (askTimer) clearInterval(askTimer)
  askTimer = null
  asks = 0
}

function resetCatchUp() {
  asking = 0
  dropParts()
  since = new Set()
  sincePaper = null
  sinceReel = null
  said = new Map()
  setUp = Infinity
  taken = Infinity
  passed = 0
  stopAsking()
  dropAnswer()
}

/** a picture as it was sent, or nothing if it cannot be read */
function opened(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * The names of a friend's lines, as this machine has them.
 *
 * ⚠️ THE SENDER'S OWN STROKES ARRIVE CALLED "me:". Every stroke is named for who made
 * it so undo can travel, and the sender's copy of its own strokes is named from its own
 * side of the conversation. Left alone, a later "take back me:4" from them would find
 * nothing here, and the two pictures would part company over exactly the thing this
 * whole message exists to prevent. The transport stamped `from`, so the rename needs no
 * trust and no knowledge of anybody's id.
 *
 * ⚠️ AND YOUR OWN COME BACK AS YOURS, if they were on your friend's page from an earlier time
 * together. Under a friend's name your Undo would put the line on a second time.
 *
 * ⚠️ ONE THAT CAME OUT OF THEIR GALLERY HAS NO NAME, so it is given one that is theirs. A line
 * with none counts as your own (isMine), and your Undo would take it off. Not its place in the
 * list: that is another line by the time the next person joins. ⚠️ And a number, above any that
 * `seq` gets to, because it is theirs again after they reload, and only a number can be sent.
 */
function namesHere(from: string, named: unknown[]): string[] {
  const mine = `${myPeerId()}:`
  return named.map((v) => {
    if (typeof v !== 'string') return `${from}:${1e9 + Math.floor(Math.random() * 1e15)}`
    if (v.startsWith('me:')) return `${from}:${v.slice(3)}`
    return (v.startsWith(mine) ? `me:${v.slice(mine.length)}` : v).slice(0, 60)
  })
}

/** which layers a friend has switched off, clamped to real layer numbers: this list SIZES nothing, but it
    is compared against layer indices, and junk in it is a layer that can never be shown again */
function hiddenThere(said: unknown): number[] {
  return [...new Set(Array.isArray(said) ? said : [])]
    .filter((v): v is number => typeof v === 'number' && Number.isInteger(v))
    .filter((v) => v >= 0 && v < MAX_LAYERS)
}

/** Is a friend's page what is on this one already? All that is sent, but for how each line looks, and the
    name and the shape, which are your own. */
function sameHere(page: Drawing, ids: string[], hidden: number[]): boolean {
  const mine = myPicture?.()
  const own = mine && readDrawing(mine.packed)
  if (!own) return false
  const all = (d: Drawing, lines: (string | undefined)[], off: number[]) => {
    const { names, guides } = joinGuides(d)
    const rest = { ...d, name: '', ratio: 1, strokes: [], layers: names, guide: guides }
    return JSON.stringify([rest, [...lines].sort(), [...off].sort()])
  }
  return all(page, ids, hidden) === all(own, mine.ids, mine.hidden)
}

/** A friend's picture, handed to the room. */
function land(
  packed: unknown,
  ids: string[],
  switchedOff: unknown,
  heard: ReadonlySet<string>,
  framed: boolean,
  speed: number | null,
) {
  if (!packed) return
  try {
    onPicture?.({ packed, ids, hidden: hiddenThere(switchedOff), since: heard, framed, speed })
  } catch {
    /* a room that cannot take a picture keeps its own */
  }
}

/**
 * Somebody else's stroke names, in the names THIS machine uses.
 *
 * ⚠️ WITHOUT THIS, EVERY EDIT TO AN EXISTING STROKE WAS A NO-OP ON THE FAR END. A stroke is
 * numbered locally as `me:4` and filed by everyone else under `${'${from}'}:4` (see mark), so an op
 * that names strokes — dragging a selection, restyling one — travelled carrying names that
 * exist on the sender's machine and nowhere else. The receiver looked them up, found nothing,
 * and changed nothing: the drag simply did not happen for the other person, with both ends
 * believing it had. The stroke and undo paths never hit this because they send a NUMBER and let
 * the receiver build the name; these ops carry a list, so the list is translated instead.
 *
 * Both directions: their `me:` is our `${'${from}'}:`, and our own id coming back is our `me:`.
 * Built from the id the transport stamped, so it needs no trust — the same reasoning as the
 * rename in the picture handler.
 */
function theirIds(op: LayerOp, from: string): LayerOp {
  if (op.k !== 'style' && op.k !== 'xform') return op
  const mine = myPeerId()
  const ids = op.ids.map((id) => {
    if (id.startsWith('me:')) return `${from}:${id.slice(3)}`
    if (mine && id.startsWith(`${mine}:`)) return `me:${id.slice(mine.length + 1)}`
    return id
  })
  return { ...op, ids }
}

/* ⚠️ NOT FROM ONE. On a real call your id is your account's, so it is the same after a reload, and your
   lines from before it are still on your friend's page. Numbered from one again, your next line had the
   name of an old one, and taking it back took that one off both pages as well. */
let seq = Math.floor(Math.random() * 9e8)
let onRemote: ((s: Stroke, from: string) => void) | null = null
let onUndo: ((id: string) => void) | null = null
let onPaper: ((bg: string | null) => void) | null = null
let onClear: (() => void) | null = null
/** the whole picture, for somebody who just arrived to a drawing already in progress */
type Picture = { packed: unknown; ids: Array<string | undefined>; hidden: number[] }
/** and what was heard while it was on its way, which may be on the page already: see `since`. `framed` is
    whether you or a friend said which frame to be on in that time, and `speed` is for instead of its own, or
    null: see `speedFor` */
type Arrival = Picture & { since: ReadonlySet<string>; framed: boolean; speed: number | null }
let onPicture: ((pic: Arrival) => void) | null = null
let onLayers: ((op: LayerOp) => void) | null = null
let onReel: ((r: { frame: number | null; fps: number }) => void) | null = null
let myPicture: (() => (Picture & { bg: string | null }) | null) | null = null
let detach: Array<() => void> = []

export const drawParty = {
  getState: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },

  /** The room hands over what to do with somebody else's stroke. */
  setHandler(fn: ((s: Stroke, from: string) => void) | null) {
    onRemote = fn
  },

  /** what to do when somebody takes a stroke back, or repaints the paper */
  setUndoHandler(fn: ((id: string) => void) | null) {
    onUndo = fn
  },
  setPaperHandler(fn: ((bg: string | null) => void) | null) {
    onPaper = fn
  },
  setClearHandler(fn: (() => void) | null) {
    onClear = fn
  },
  /** ⚠️ Takes a PACKED drawing straight off the wire — the room hands it to readDrawing, the
      same validator a file from a stranger's gallery goes through. Nothing here trusts it. */
  setPictureHandler(fn: ((pic: Arrival) => void) | null) {
    onPicture = fn
  },
  /** What to send somebody who arrives to a drawing already in progress. Null means "I have
      nothing", which is also the answer while your own page is blank. */
  setPictureSource(fn: typeof myPicture) {
    myPicture = fn
  },

  setLayerHandler(fn: ((op: LayerOp) => void) | null) {
    onLayers = fn
  },
  setReelHandler(fn: ((r: { frame: number | null; fps: number }) => void) | null) {
    onReel = fn
  },

  /**
   * Which frame the room is looking at, and how fast it plays.
   *
   * ⚠️ THE FRAME IS SHARED, UNLIKE THE LAYER YOU ARE DRAWING ON, and the difference is worth
   * saying because they look like the same kind of thing. Two people on different LAYERS of one
   * picture both see everything either of them draws — that is collaboration. Two people on
   * different FRAMES see different pictures, which is not a shared canvas at all; it is the state
   * this whole module exists to prevent, reached by pressing a button that looks harmless.
   *
   * ⚠️ PLAYING IS NOT SHARED, though, and is the one exception. The play loop writes the
   * frame on every tick, so broadcasting it would be a message per frame per person; and watching
   * it back is a preview you take and then return from, not a change to the picture. Your view
   * rejoins theirs when you stop.
   */
  reel(frame: number | null, fps: number) {
    if (!state.on) return
    /* your friends go there with you, and their drawing would take you off it by yourself */
    sinceReel = { fps, by: 'me', at: lastAsk }
    marked()
    sendParty('art', { reel: { f: frame, fps } })
  },

  /**
   * Rearranging the layers, for everybody.
   *
   * ⚠️ THE ONE CHANGE NOBODY CAN SEE GO WRONG. A stroke that does not arrive is one stroke
   * missing. A reorder or a delete that does not arrive REWRITES which layer existing strokes sit
   * on — so the same picture is painted in a different order on one screen, or is missing a layer
   * on another, and neither person has anything on screen telling them the two have parted. See
   * applyLayerOp, which both ends run so they cannot disagree about what the change meant.
   */
  layers(op: LayerOp) {
    if (!state.on) return
    said.set('me', lastAsk)
    settingUp()
    marked()
    sendParty('art', { lay: op })
  },

  /**
   * "I just got here and my page is blank — does anyone have the picture?"
   *
   * ⚠️ ASKED BY THE NEWCOMER, not offered by the room. An offer would mean everybody pushing
   * their whole drawing at everybody else every time somebody's sharing switch flipped, and the
   * one person who needs it is the only one who knows they need it. Asking also makes the
   * accept window narrow: a picture that arrives while nobody asked is dropped.
   */
  catchUp() {
    if (!state.on) return
    resetCatchUp()
    /* layers that were there before it was turned on have been set up too */
    if (began < heardFrom) setUp = heardFrom
    drawParty.ask()
  },

  /** Is this page still waiting for the drawing somebody else has? */
  waiting,

  /** Ask, and keep asking until somebody answers. What friends have drawn since the first ask is
      still theirs when this is a second one: see `since`. */
  ask() {
    stopAsking()
    dropParts()
    firstAsk = Math.max(Date.now(), lastAsk + 1)
    firstOf = new Map()
    const ask = () => {
      if (!state.on) return stopAsking()
      if (++asks > MAX_ASKS) return stopAsking()
      /* something of our own means we are not arriving to theirs, so an answer is not invited. ⚠️ Not
         this time, rather than never again: a line drawn while you waited may be taken back */
      if (yours()) return
      asking = Date.now()
      /* never below `firstAsk`, which a clock put back would be, and then no answer is taken */
      lastAsk = Math.max(asking, lastAsk + 1, firstAsk)
      for (const [who, at] of firstOf) if (at === Infinity) firstOf.set(who, lastAsk)
      sendParty('art', {
        want: 1,
        q: lastAsk,
        on: performance.now() - heardFrom,
        ...(setUp < Infinity ? { ago: performance.now() - setUp } : {}),
      })
    }
    askTimer = setInterval(ask, ASK_EVERY_MS)
    ask()
  },

  setOn(on: boolean) {
    if (on === state.on) return
    const had = on ? myPicture?.() : null
    heardFrom = had?.ids.length ? -Infinity : performance.now()
    began = had ? -Infinity : Infinity
    if (!on) sendParty('art', { leave: true })
    // a transfer in flight is about a room you are no longer in
    if (!on) resetCatchUp()
    set({ on, peers: on ? state.peers : {} })
    /**
     * ⚠️ ASK THE MOMENT SHARING COMES ON, because that is the only moment anybody knows you have
     * just arrived. Strokes travel forward from when you started listening, so without this you sit
     * in front of a blank page while everyone else looks at a drawing — two pictures, no sign of
     * it, and every stroke afterwards widening the gap. Nothing is asked for if you already have
     * something: you are not joining their picture, you are bringing your own.
     *
     * ⚠️ HERE, NOT BESIDE A SWITCH. There are two that turn this on, the call's and the room's own
     * button, and only the call's used to ask: "Draw together" left you on the blank page.
     */
    if (on) drawParty.catchUp()
  },

  /**
   * Name a stroke before it is committed, so it can be referred to later.
   *
   * ⚠️ NUMBERED LOCALLY AND NAMESPACED ON ARRIVAL. The sender only counts and does not need
   * to know its own peer id; the receiver files it under `${'${from}'}:${'${n}'}`. Two people cannot
   * collide, and nobody can name a stroke into somebody else's namespace, because the only
   * name a stroke's own message can produce is built from the id the transport itself stamped on
   * it. (A whole picture does carry the names of everybody who drew on it, as its sender has them.)
   */
  mark(): string {
    const id = `me:${++seq}`
    /* ⚠️ yours, whatever a friend's page has called by that name, or their drawing would go over it */
    since.delete(id)
    return id
  },

  /** Offer a finished stroke to the room. A no-op unless drawing together is on. */
  send(s: Stroke) {
    if (!state.on) return
    marked()
    sendParty('art', { s, n: Number(s.id?.slice(3)) || 0 })
  },

  /**
   * ⚠️ UNDO HAD TO TRAVEL TOO, and it could not until strokes could be named.
   *
   * Only finished strokes were ever sent, so taking one back was a private event: your copy lost
   * the line and everyone else kept it, and from then on the two pictures disagreed for good.
   * Worse, it was silent — the person who undid saw the right thing.
   *
   * A stroke now carries a transient id, so "remove the one I called this" is a message anybody
   * can act on without knowing anything about the order of their own array. The id is assigned
   * where the stroke is sent, lives only in memory, and is never written to a file: packDrawing
   * lists the fields it emits, so an extra property simply does not travel to disk.
   */
  undo(id: string) {
    if (!state.on || !id.startsWith('me:')) return
    said.set('me', lastAsk)
    sendParty('art', { undo: Number(id.slice(3)) || 0 })
  },

  /** The paper everyone is drawing on. Sent because it is the one thing that is not a stroke. */
  paper(bg: string | null) {
    if (!state.on) return
    said.set('me', lastAsk)
    sincePaper = bg
    settingUp()
    marked()
    sendParty('art', { bg: bg ?? 0 })
  },

  /**
   * Start again — everybody.
   *
   * ⚠️ CLEARING WAS PRIVATE, and it was the worst kind of private. Undo already travelled and
   * paper already travelled, but "✕ Clear" only emptied your own array: you got a blank page,
   * everyone else kept the drawing, and from that moment the two pictures disagreed about
   * everything with nothing on screen to say so. You would carry on drawing into what you
   * thought was empty space.
   *
   * ⚠️ Not expressible as strokes. The module's whole premise is that strokes never conflict —
   * paint lands on paint — which is why there is no conflict resolution here. A clear is the
   * opposite kind of event: it is about the document rather than a mark on it, and it is exactly
   * why `undo`, `paper` and now this are separate messages rather than clever strokes.
   */
  clear() {
    if (!state.on) return
    clearedBy('me')
    sendParty('art', { clear: true })
  },

  start() {
    if (detach.length) return () => {}
    const off = onParty((m) => {
      if (m.kind !== 'art' || !state.on) return
      const b = m.body as {
        s?: unknown
        n?: unknown
        leave?: unknown
        undo?: unknown
        bg?: unknown
        clear?: unknown
        want?: unknown
        q?: unknown
        ago?: unknown
        on?: unknown
        w?: unknown
        /** and how long its sender has had everything that was said: see `heardFrom` */
        h?: unknown
        a?: unknown
        pic?: unknown
        i?: unknown
        of?: unknown
        ids?: unknown
        hid?: unknown
        lay?: unknown
        reel?: unknown
      }
      if (b && 'reel' in b) {
        if (!allowed(m.from)) return
        const r = b.reel as { f?: unknown; fps?: unknown }
        if (!r || typeof r !== 'object') return
        /* clamped to the editor's own limits — 60 frames and 24fps — because these SIZE things:
           a frame number is used to step through, and an fps of nought is a timer that never
           fires while an enormous one is a render loop with no brakes */
        const f =
          r.f === null
            ? null
            : typeof r.f === 'number' && Number.isInteger(r.f) && r.f >= 0 && r.f < 60
              ? r.f
              : undefined
        if (f === undefined) return
        const fps =
          typeof r.fps === 'number' && Number.isFinite(r.fps)
            ? Math.max(1, Math.min(24, Math.round(r.fps)))
            : 8
        sinceReel = { fps, by: m.from, at: lastAsk }
        marked()
        onReel?.({ frame: f, fps })
        return
      }
      if (b && 'lay' in b) {
        if (!allowed(m.from)) return
        const op = readLayerOp(b.lay)
        if (!op) return
        said.set(m.from, lastAsk)
        marked()
        onLayers?.(theirIds(op, m.from))
        return
      }
      /**
       * Somebody arrived to a blank page and wants what is already drawn.
       *
       * ⚠️ A DRAWING IS SENT BY ONE PERSON, WITHOUT ELECTING ONE. Everyone able to answer waits a
       * short random moment and drops out the instant they see the first chunk of somebody else's. No
       * coordinator, no tie-break on peer ids, nothing to be wrong when a peer list is
       * momentarily out of date — and in a room of two, which is nearly every room, it costs one
       * unnoticeable delay.
       */
      if (b?.want === 1) {
        if (!allowed(m.from)) return
        if (!myPicture?.()) return
        const when = (ms: unknown) => (typeof ms === 'number' ? performance.now() - ms : Infinity)
        askers.set(m.from, {
          q: typeof b.q === 'number' && Number.isFinite(b.q) ? b.q : null,
          from: when(b.on),
          up: when(b.ago),
        })
        /* ⚠️ not again from the beginning. They ask over and over, and the longer of the two waits is as
           long as that takes, so it was never over */
        if (answerTimer) return
        answerTimer = setTimeout(
          () => {
            const asked = [...askers]
            dropAnswer()
            if (!state.on) return
            /* ⚠️ TAKEN AS IT IS SENT, not as it was asked for. What was taken back or cleared in
               between has already been said, and would be on their page again. */
            const mine = myPicture?.()
            if (!mine) return
            const still = stillWaiting()
            /* ⚠️ not from a page that was blank, and came after theirs was set up: see `setUp`. Asked now and
               not when they did, because this page may have been sent another since. A page that is not the
               drawing is for whoever has not heard all of it: see `began`. And one with only layers on it is
               not for a friend on the old code, whose last answer it would be */
            const notIt = still || !mine.ids.length
            const from = Number.isFinite(began) ? began : -Infinity
            const bare = !mine.ids.length && !mine.bg
            /* ⚠️ a line with no name came with a drawing that was opened, which nobody is ever told of */
            const all = mine.ids.some((id) => !id) ? -Infinity : heardFrom
            const whose = asked.filter(
              ([, them]) =>
                all <= them.up && (!notIt || (from < them.from && !(bare && them.q === null))),
            )
            if (!whose.length) return
            let text: string
            try {
              text = JSON.stringify(mine.packed)
            } catch {
              return
            }
            const of = Math.ceil(text.length / CHUNK)
            if (of < 1 || of > (still ? 1 : MAX_CHUNKS)) return
            /* two answers are never in the same moment: see SOONEST_MS */
            const a = Date.now()
            const q = Object.fromEntries(
              whose.flatMap(([who, them]) => (them.q === null ? [] : [[who, them.q]])),
            )
            const age = (at: number) => Math.min(performance.now() - at, AS_OLD_AS_CAN_BE)
            /* how long this page has had everything that was said, and how old it is */
            const how = { h: age(all), ...(notIt ? { w: age(from) } : {}) }
            for (let i = 0; i < of; i++) {
              sendParty('art', {
                pic: text.slice(i * CHUNK, (i + 1) * CHUNK),
                i,
                of,
                a,
                // ⚠️ only with the first chunk: the names are small next to the picture, and
                // repeating them on every chunk would be the largest thing in some messages
                /* ⚠️ hidden rides along because packDrawing does not carry it — it is not part
                   of the saved picture, it is part of the shared VIEW of it, and a newcomer who
                   could see layers everybody else had switched off would be looking at a
                   different arrangement from the first second. */
                ...(i === 0 ? { ids: mine.ids, hid: mine.hidden, q, ...how } : {}),
              })
            }
          },
          SOONEST_MS + Math.floor(Math.random() * 450) + (stillWaiting() ? AFTER_THEM_MS : 0),
        )
        return
      }
      if (typeof b?.pic === 'string') {
        /* from somebody still waiting for it, or with no line on it: see below. ⚠️ A friend whose tab is
           from before this does not say which */
        const notIt =
          b.of === 1 && Array.isArray(b.ids) && (typeof b.w === 'number' || !b.ids.length)
        /* somebody has answered, so this page need not. ⚠️ Before the line that turns away a page that
           never asked, which is every page that could have answered */
        if (!notIt) dropAnswer()
        /**
         * ⚠️ ACCEPTED ONLY WHILE WE ASKED. An unsolicited picture is a peer replacing your
         * drawing, which is the one thing this module must never let anybody do — so the window
         * is opened by catchUp() and closed the moment a picture lands or twelve seconds pass.
         */
        if (!asking || Date.now() - asking > ASK_FOR_MS) return
        const i = b.i
        const of = b.of
        if (typeof i !== 'number' || typeof of !== 'number') return
        if (!Number.isInteger(i) || !Number.isInteger(of)) return
        if (of < 1 || of > MAX_CHUNKS || i < 0 || i >= of) return
        if (b.pic.length > CHUNK) return
        // somebody else answered first, and two half-transfers interleaved would be neither
        if (partsOf && (partsOf !== of || partsFrom !== m.from || partsIn !== b.a)) return
        /* ⚠️ and only from its beginning, or the tail of one that was on its way to somebody else is put
           together with the start of the next, which is a different picture by then */
        if (!partsOf && i !== 0) return
        /* and not an answer to an ask that was given up on: see `firstAsk`. Nor one that is for somebody
           else, sent before your ask got there: yours gets its own in a moment */
        let ask = partsAsk
        let heard = partsHeard
        if (!partsOf) {
          const asked = b.q && typeof b.q === 'object' ? (b.q as Record<string, unknown>) : null
          const q = asked?.[myPeerId() ?? '']
          const first = firstOf.get(m.from) ?? firstAsk
          if (asked ? !(typeof q === 'number' && q >= firstAsk) : Date.now() < first + SOONEST_MS)
            return
          ask = typeof q === 'number' ? q : first
          heard = typeof b.h === 'number' ? performance.now() - Math.max(0, b.h) : null
        }
        const outOfDate = () => [...said].some(([who, at]) => who !== m.from && at >= ask)
        /**
         * ⚠️ A PAGE THAT IS NOT THE DRAWING DOES NOT END THE ASKING. It is a paper, some layers and whatever
         * has been drawn since, and taken for the drawing it was the last answer: the friend who did have
         * that was a moment behind, and was never asked again. So it goes on this page, the oldest of them
         * if there are more (see `began`), and the drawing can still come and go over it.
         *
         * ⚠️ ONE THAT IS OUT OF DATE IS NOT TAKEN, and does not count as an ask. Somebody who tried one paper
         * after another until the last of the eight never got their friend's layers. Nor if that was the
         * last: it is asked for again. One that does not say which ask it answers is taken for the first, and
         * for its sender that is the next one from now on.
         */
        if (notIt) {
          const old = typeof b.w === 'number' ? performance.now() - b.w : -Infinity
          if (partsOf || yours() || old >= taken) return
          if (outOfDate()) {
            asks = 0
            if (!askTimer) drawParty.ask()
            else if (heard === null) firstOf.set(m.from, Infinity)
            return
          }
          const sent = opened(b.pic)
          const page = readDrawing(sent)
          if (!page) return
          const ids = namesHere(m.from, b.ids as unknown[])
          taken = old
          began = Math.min(began, old)
          /* ⚠️ THE PAPER AND THE LAYERS HERE ARE ITS SENDER'S NOW, and go back no further than they do. What
             was said before they came was here and is gone, and this page was sent on over the one of
             whoever had said it. ⚠️ A friend on the old code does not say: since now, then, which sends
             nobody too much */
          heardFrom = heard ?? performance.now()
          const speed = speedFor(m.from, ask, heard)
          const same = speed === null ? page : { ...page, fps: speed }
          if (sameHere(same, ids, hiddenThere(b.hid))) return
          sincePaper = page.bg
          land(sent, ids, b.hid, since, !!sinceReel, speed)
          for (const id of ids) since.add(id)
          return
        }
        /* an answer is on its way, so stop asking — another ask would only make the answerer
           start the whole transfer again from the top, mid-transfer */
        stopAsking()
        partsOf = of
        partsFrom = m.from
        partsIn = b.a
        partsAsk = ask
        partsHeard = heard
        parts[i] = b.pic
        /* a big one over a slow line takes longer than an ask is good for, and it is still coming */
        asking = Date.now()
        if (stalled) clearTimeout(stalled)
        stalled = setTimeout(() => {
          if (passed++ < MAX_PASSED) drawParty.ask()
          else resetCatchUp()
        }, STALL_MS)
        if (Array.isArray(b.ids)) partIds = b.ids
        if (Array.isArray(b.hid)) partHidden = b.hid
        for (let k = 0; k < of; k++) if (parts[k] === undefined) return
        /* not onto a page of your own, which may be theirs again in a moment: see `ask` */
        if (yours()) return drawParty.ask()
        if (outOfDate() && passed++ < MAX_PASSED) return drawParty.ask()
        const text = parts.join('')
        /* ⚠️ READ BEFORE THE RESET, which empties them: after it, every picture arrived with no names
           and nothing hidden, so what a friend took back or recoloured stayed as it was here */
        const named = partIds
        const switchedOff = partHidden
        const lines = since
        const framed = !!sinceReel
        const speed = speedFor(m.from, ask, heard)
        resetCatchUp()
        /* ⚠️ and this page has all that its sender had, which is not all there is when they came after a
           paper or layers and drew before they had been sent them: see `heardFrom` */
        heardFrom = heard ?? -Infinity
        began = -Infinity
        land(opened(text), namesHere(m.from, named), switchedOff, lines, framed, speed)
        return
      }
      if (b?.clear === true) {
        if (!allowed(m.from)) return
        clearedBy(m.from)
        onClear?.()
        return
      }
      if (typeof b?.undo === 'number') {
        if (!allowed(m.from)) return
        // ⚠️ built from the sender's own id, so nobody can take back a stroke that is not theirs
        said.set(m.from, lastAsk)
        onUndo?.(`${m.from}:${b.undo}`)
        return
      }
      if (b && 'bg' in b) {
        if (!allowed(m.from)) return
        // ⚠️ the same hex test the file reader uses; a colour goes into a style, so never raw
        const c = b.bg === 0 ? null : b.bg
        if (c !== null && !(typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) return
        said.set(m.from, lastAsk)
        marked()
        sincePaper = c
        onPaper?.(c)
        return
      }
      if (b?.leave) {
        const peers = { ...state.peers }
        delete peers[m.from]
        set({ peers })
        return
      }
      if (!allowed(m.from)) return
      /**
       * ⚠️ Through the same reader every other path uses. A stroke off the wire ends up in a
       * canvas call and in the picture somebody may then save to their profile, so a peer's
       * data gets exactly the validation a file's would: known tool, hex colour, clamped
       * numbers, bounded point count.
       */
      const s = readStroke(b.s)
      if (!s) return
      s.id = `${m.from}:${typeof b.n === 'number' ? b.n : 0}`
      if (asking) since.add(s.id)
      marked()
      const name = typeof m.name === 'string' ? m.name.slice(0, 40) : 'Someone'
      if (state.peers[m.from] !== name) set({ peers: { ...state.peers, [m.from]: name } })
      try {
        onRemote?.(s, m.from)
      } catch {
        /* a room that cannot take a stroke keeps its own picture */
      }
    })

    let joining = voiceSession.getState().joining
    const offVoice = voiceSession.subscribe(() => {
      const call = voiceSession.getState()
      /* ⚠️ nothing is heard before the call is joined, and it can be turned on well before that */
      if (joining && !call.joining && heardFrom > -Infinity) {
        heardFrom = performance.now()
        /* ⚠️ and what was set up here before that counts from then, or whoever came in between keeps quiet
           about a line that they drew in it */
        if (setUp < Infinity) setUp = heardFrom
      }
      joining = call.joining
      if (!call.inCall && (state.on || Object.keys(state.peers).length))
        set({ on: false, peers: {} })
    })

    detach = [off, offVoice]
    return () => {
      detach.forEach((d) => d())
      detach = []
    }
  },
}
