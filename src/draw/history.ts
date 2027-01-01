import { holdOf, type Ids, type Reel } from './frames'
import { applyLayerOp, reelOps, type LayerOp, type Stack } from './layerOps'
import { layerCount, MAX_FRAMES, MAX_LAYERS, type Drawing, type Stroke } from './strokes'

/**
 * Undo, with somebody else drawing on the same page.
 *
 * A step is a snapshot of the whole page, which is right on your own and wrong with a friend: it is
 * a picture from before whatever they have done since. Three things came of that, and all three put
 * a sketch into the picture or took the picture out of it:
 *
 *   - you drew a line, they marked their sketch as a guide, you pressed Undo — and the mark went
 *     too, on both screens, because the snapshot had never heard of it. Whoever saved next
 *     published the sketch;
 *   - you removed a guide layer and undid it. Your page put it back in the middle; theirs only
 *     heard your strokes again, on the old numbers, with nothing moved up to meet them;
 *   - the marks were sent last, behind every stroke, and a page takes twenty messages a second.
 *
 * So: a friend's change is made to every step as well as to the page (`followed`), and a step back
 * moves the layers and frames on both pages before it says anything about a stroke (`stepTo`).
 *
 * ⚠️ A LAYER IS A NUMBER, AND THE NUMBER MOVES. "Layer 2 is a guide" is about whatever is on 2 NOW,
 * and in a step from before you deleted layer 0 that is layer 3. `Ids` is the answer: a private name
 * for each row and each frame, moved whenever they are, so a step can be asked where a layer is
 * rather than what it is called. They are never sent and never saved — each page has its own, and
 * nobody else could read them.
 */

/** The page with its ids: what the room has now, and what a step puts back. */
export type Board = Stack & { ids: Ids }

/** One thing to say to the room: a change to the layers or the reel, or one stroke of yours. */
export type News = { lay: LayerOp } | { undo: string } | { send: Stroke }

/** What a step has to hold for any of this. The room's own steps carry more. */
type Kept = { strokes: Stroke[]; names: string[]; reel?: Reel }

/**
 * ⚠️ TWICE AS MANY AS A DRAWING CAN HOLD, so taking one out never leaves a real layer or frame
 * without a name. What is at the end of the list is nothing yet, and becomes the next one you add.
 */
const ROWS = MAX_LAYERS * 2
const CELLS = MAX_FRAMES * 2

let last = 0
/** a name nothing on any page has had */
export const nextId = (): number => ++last
/** the ids for a page that has just been replaced: nothing on it is anything a step knows */
export const freshIds = (): Ids => ({
  rows: Array.from({ length: ROWS }, nextId),
  cells: Array.from({ length: CELLS }, nextId),
})

const at = (s: Stroke) => s.l ?? 0

/** yours, or from a file — a stroke that has never had a name has never left this machine */
export const isMine = (k: Stroke) => !k.id || k.id.startsWith('me:')

const layersOf = (b: { strokes: Stroke[]; names: string[] }): number =>
  layerCount({ strokes: b.strokes, layers: b.names } as Drawing)

/** one past the last frame there is anything to say about: drawn on, held, or named */
const framesOf = (b: Board): number =>
  Math.max(
    b.strokes.reduce((n, s) => Math.max(n, (s.f ?? -1) + 1), 0),
    ...[...Object.keys(b.holds ?? {}), ...Object.keys(b.poses ?? {})].map(
      (k) => Number(k) + 1 || 0,
    ),
  )

/**
 * A change made to a page that has ids, or the very same page when the change is refused.
 *
 * `born` names whatever the change brings in. ⚠️ ONE FOR THE WHOLE CHANGE, handed to the page and to
 * every step alike, or the layer a friend just added would be a different layer in each of them.
 */
export function applied(b: Board, op: LayerOp, born: number, layers = layersOf(b)): Board {
  const next = applyLayerOp(b, op, layers)
  return next === b ? b : { ...next, ids: moved(b.ids, op, born) }
}

const without = (list: number[], i: number, born: number) => [
  ...list.slice(0, i),
  ...list.slice(i + 1),
  born,
]
const withNew = (list: number[], i: number, born: number) => [
  ...list.slice(0, i),
  born,
  ...list.slice(i, -1),
]
function moved(ids: Ids, op: LayerOp, born: number): Ids {
  if (op.k === 'remove' || op.k === 'merge') return { ...ids, rows: without(ids.rows, op.i, born) }
  if (op.k === 'open') return { ...ids, rows: withNew(ids.rows, op.i, born) }
  if (op.k === 'move') {
    const rows = [...ids.rows]
    rows[op.i] = ids.rows[op.to]
    rows[op.to] = ids.rows[op.i]
    return { ...ids, rows }
  }
  if (op.k === 'unframe') return { ...ids, cells: without(ids.cells, op.f, born) }
  if (op.k === 'gap') return { ...ids, cells: withNew(ids.cells, op.f, born) }
  return ids
}

/**
 * The same change, said about another page: one where those layers and frames may be somewhere else.
 *
 * Null when what it is about is not there. That is also what keeps a change made after a Clear out
 * of the page from before it: the two have no id in common.
 *
 * ⚠️ RECOLOURING AND DRAGGING ARE NOT FOLLOWED (`style`, `xform`), which is how it was. They name
 * strokes rather than numbers, and a drag copies every point of each one it touches: forty steps of
 * that, for one gesture, on somebody else's machine. Nor is `hide`, because a step has never held
 * which layers are hidden.
 */
function elsewhere(op: LayerOp, from: Board, to: Board): LayerOp | null {
  const find = (a: number[], b: number[], i: number, most: number): number | null => {
    const n = b.indexOf(a[i])
    return n < 0 || n >= most ? null : n
  }
  const row = (i: number) => find(from.ids.rows, to.ids.rows, i, MAX_LAYERS)
  const cell = (f: number) => find(from.ids.cells, to.ids.cells, f, MAX_FRAMES)
  /** where something put in at `i` goes: in front of the first thing after it that is there too */
  const ahead = (i: number, most: number, look: (i: number) => number | null): number | null => {
    for (let j = i; j < most; j++) {
      const n = look(j)
      if (n !== null) return n
    }
    return null
  }
  switch (op.k) {
    case 'add': {
      /* the row it became, which this page may have to be made tall enough to have */
      const i = row(layersOf(from))
      return i === null ? null : { k: 'name', i, name: op.name || to.names[i] || '' }
    }
    case 'name':
    case 'guide':
    case 'remove': {
      const i = row(op.i)
      return i === null ? null : { ...op, i }
    }
    case 'hold': {
      const i = row(op.i)
      const f = op.f === null ? null : cell(op.f)
      return i === null || (op.f !== null && f === null) ? null : { ...op, i, f }
    }
    case 'move': {
      const i = row(op.i)
      const n = row(op.to)
      return i === null || n === null ? null : { k: 'move', i, to: n }
    }
    case 'merge': {
      const i = row(op.i)
      const into = row(op.into)
      return i === null || into === null ? null : { k: 'merge', i, into }
    }
    case 'open': {
      const i = ahead(op.i, MAX_LAYERS, row)
      return i === null ? null : { ...op, i }
    }
    case 'ticks':
    case 'unframe': {
      const f = cell(op.f)
      return f === null ? null : { ...op, f }
    }
    case 'gap': {
      const f = ahead(op.f, MAX_FRAMES, cell)
      return f === null ? null : { ...op, f }
    }
    default:
      return null
  }
}

/** A step as a page. Which layers are hidden, and where your hand is, are not in a step. */
export const boardOf = (step: Kept): Board => ({
  strokes: step.strokes,
  names: step.names,
  hidden: [],
  layer: 0,
  guides: step.reel?.guides ?? [],
  holds: step.reel?.holds ?? {},
  poses: step.reel?.poses ?? {},
  ids: step.reel?.ids ?? freshIds(),
})

/**
 * A step with a change made to it that is not one of your own steps: a friend's, or one of the few
 * you can make that leave nothing to undo.
 *
 * `from` is the page as it was before the change, which is the page its numbers are about.
 *
 * ⚠️ A LAYER OR A FRAME THEY REMOVED STAYS IN YOUR STEPS IF YOUR OWN WORK IS ON IT. Everything else
 * of theirs is followed exactly, and following that too would throw your drawing out of the only
 * place it still is: a friend deletes the wrong layer, and Undo is how you get your half of it
 * back. Theirs goes, because it was theirs to delete and theirs to put back.
 */
export function followed<S extends Kept>(step: S, op: LayerOp, from: Board, born: number): S {
  const was = boardOf(step)
  const here = elsewhere(op, from, was)
  if (!here) return step
  const gone = (s: Stroke) =>
    here.k === 'remove' ? at(s) === here.i : here.k === 'unframe' && s.f === here.f
  const left = was.strokes.filter((s) => !gone(s) || isMine(s))
  /* before the change rather than instead of it: a step with one layer refuses to lose it */
  const swept = left.length < was.strokes.length ? { ...was, strokes: left } : was
  /* ⚠️ a step from before a layer was added has the row for it and no layer there yet, so the count
     is made to reach it. Not for a guide mark, which makes the layer itself when it is told the true
     count: a mark left on a layer that is not there is the next "+ layer" made a guide. */
  const named = [
    'i' in here && here.k !== 'guide' ? here.i : -1,
    here.k === 'move' ? here.to : -1,
    here.k === 'merge' ? here.into : -1,
  ]
  const next = left.some(gone)
    ? swept
    : applied(swept, here, born, Math.max(layersOf(was), ...named.map((n) => n + 1)))
  if (next === was) return step
  const { strokes, names, guides = [], holds = {}, poses = {}, ids } = next
  return { ...step, strokes, names, reel: { ...step.reel, guides, holds, poses, ids } }
}

/** A step without a stroke somebody has taken back, so your Undo is not what puts it on again. */
export const takenBack = <S extends Kept>(step: S, id: string): S =>
  step.strokes.some((k) => k.id === id)
    ? { ...step, strokes: step.strokes.filter((k) => k.id !== id) }
    : step

/**
 * Your steps, once a friend's picture has become the page.
 *
 * They are from the page before it, which has no layer in common with this one. Putting one back took
 * the layer names and the paper off, and told your friend that their guide sketch was not a guide. So
 * each becomes the page as it is now with what was yours in that step on it, and one with nothing of
 * yours to add or take away goes: a press of Undo that does nothing is worse than none to press.
 *
 * ⚠️ EVERY LINE GETS A NAME, if `named` gives one to those that have none. One out of a file has never
 * had one, and a line with no name is never sent: put back, it was on this page and not on theirs.
 *
 * ⚠️ A SKETCH STAYS A SKETCH, AND A LINE IN THE PICTURE STAYS IN IT. Your layer 2 may be a guide where
 * theirs is not, or the other way round, and the line would change which it is by landing on that
 * number. Then it goes on a layer of its own, on top.
 *
 * ⚠️ A LAYER PUT BACK IS THE ONE IT WAS, BY ITS ID, and not the page's next spare. The next one your
 * friend adds is that spare, and the two were then one layer: your sketch made theirs a guide, and what
 * they had drawn on it was left out of what either of you kept.
 */
export function ontoTheirs<S extends Kept>(
  steps: S[],
  page: Board,
  named: (k: Stroke) => Stroke = (k) => k,
): S[] {
  const there = new Set(page.strokes.map((k) => k.id).filter(Boolean))
  const guides = page.guides ?? []
  const kept: S[] = []
  /* from the newest back, because what a step changes is what it has that the one after it has not */
  let after: Stroke[] = []
  for (const step of [...steps].reverse()) {
    const yours = step.strokes.filter((k) => isMine(k) && !(k.id && there.has(k.id))).map(named)
    if (yours.length === after.length && yours.every((k, i) => k === after[i])) continue
    const sketches = step.reel?.guides ?? []
    const fits = (l: number) => sketches.includes(l) === guides.includes(l)
    const layers = [...new Set(yours.map(at))].sort((a, b) => a - b)
    const names = [...page.names]
    const marks = [...guides]
    const rows = [...page.ids.rows]
    const own = boardOf(step).ids.rows
    let top = layersOf(page)
    /** a layer of yours that theirs has nothing on, with the name it had */
    const put = (l: number, i: number) => {
      while (names.length < i) names.push('')
      names[i] = step.names[l] ?? ''
      rows[i] = own[l]
      top = i + 1
    }
    for (const l of layers) if (fits(l) && l >= top) put(l, l)
    const moved = new Map<number, number>()
    for (const l of layers) {
      if (fits(l)) continue
      if (sketches.includes(l)) marks.push(top)
      moved.set(l, top)
      put(l, top)
    }
    const strokes = [
      ...page.strokes,
      ...yours.map((k) => (moved.has(at(k)) ? { ...k, l: moved.get(at(k)) } : k)),
    ]
    /* more layers than a page can have, which a friend's would refuse */
    if (top > MAX_LAYERS) continue
    after = yours
    const { holds = {}, poses = {} } = page
    const ids = { ...page.ids, rows }
    kept.unshift({ ...step, strokes, names, reel: { guides: marks, holds, poses, ids } })
  }
  return kept
}

/**
 * Putting a step back, on this page and on a friend's.
 *
 * `turn` is the layers and frames going back to where they were, and `news` is everything to say to
 * the other end, that first. With it done and nothing else, theirs is the page `base` is here — so
 * whatever still differs between `base` and `page` is what is left to say.
 *
 * ⚠️ THE ORDER IS PART OF IT. A page takes twenty changes a second from one person and drops the
 * rest (BURST in party/draw.ts), so the lines go after anything that says which layer they are on or
 * whether that layer is a guide. A line that is lost is one line missing; a mark that is lost is a
 * sketch in the picture.
 *
 * ⚠️ WORKED OUT BY COMPARING THE TWO PAGES, NOT BY REMEMBERING WHAT EACH PRESS DID. A press would
 * need an opposite written for it, and moved along by everything a friend did after it. Where each
 * layer is now, and where it was, says the same with nothing to keep in step.
 *
 * ⚠️ AND WHAT A FRIEND HAS DRAWN SINCE KEEPS ITS PLACE. You add a frame, they draw on it, you undo
 * the frame: the frame stays, with their drawing on it, and only what was yours comes off.
 */
export function stepTo(
  now: Board,
  to: Board,
): {
  page: Board
  turn: LayerOp[]
  news: News[]
  /** another page altogether, so nothing about where you were in this one means anything on it */
  swap: boolean
} {
  /**
   * ⚠️ MATCHED ON THE NAME rather than on object identity, because a step is not always the same
   * objects: a drag files a copy, and a friend's change rebuilds the strokes it moved. Identity would
   * find nothing in common and add every friend's stroke a second time.
   */
  const known = new Set(to.strokes.map((k) => k.id).filter(Boolean))
  const since = (b: Board) => b.strokes.filter((k) => !isMine(k) && !known.has(k.id))

  const turn: LayerOp[] = []
  let base = now
  let goal = to
  const say = (op: LayerOp, born = 0) => {
    const next = applied(base, op, born)
    if (next === base) return
    base = next
    turn.push(op)
  }

  /* ⚠️ A page that was opened, cleared or baked over is another page, and has no layer in common with
     this one. Its strokes and its marks go across as they always did; moving a friend's layers about
     to match a picture they were never shown would be deleting their work. */
  const swap = !now.ids.rows.some((id) => to.ids.rows.includes(id))
  if (!swap) {
    const theirs = since(now)
    const after = (a: number[], b: number[], i: number) => {
      for (let j = i - 1; j >= 0; j--) if (b.includes(a[j])) return b.indexOf(a[j]) + 1
      return 0
    }
    now.ids.rows.forEach((id, i) => {
      if (!theirs.some((k) => at(k) === i)) return
      const name = now.names[i] ?? ''
      const there = goal.ids.rows.indexOf(id)
      if (there < 0) {
        const guide = (now.guides ?? []).includes(i)
        const put = after(now.ids.rows, goal.ids.rows, i)
        goal = applied(goal, { k: 'open', i: put, name, guide }, id)
        /* past the end of what the step had: the layer you added and they have drawn on */
      } else if (there >= goal.names.length)
        goal = applied(goal, { k: 'name', i: there, name }, 0, there + 1)
    })
    now.ids.cells.forEach((id, f) => {
      if (goal.ids.cells.includes(id) || !theirs.some((k) => k.f === f)) return
      const put = after(now.ids.cells, goal.ids.cells, f)
      goal = applied(goal, { k: 'gap', f: put, n: holdOf(now.holds, f) }, id)
    })

    /* ⚠️ what the step has and this page has not got to yet goes on before anything comes off: a page
       never gives up its last layer, so one that is losing all it has would refuse */
    const tall = layersOf(goal)
    const rows = goal.ids.rows.slice(0, tall)
    const reach = Math.max(...rows.map((id) => base.ids.rows.indexOf(id))) + 1
    for (let i = layersOf(base); i < reach; i++)
      say({ k: 'add', name: goal.names[rows.indexOf(base.ids.rows[i])] ?? '' })

    /* from the end back, so a number is still the right one after the ones past it have gone */
    for (let i = layersOf(now) - 1; i >= 0; i--) {
      const id = now.ids.rows[i]
      if (goal.ids.rows.includes(id)) continue
      const into = base.ids.rows.indexOf(goal.ids.rows[landsOn(now, i, goal)])
      if (into < 0) say({ k: 'remove', i })
      else {
        /* ⚠️ a guide is never poured into the picture (see `merge`), so a friend who has changed one
           of the two since has the mark evened up first: what goes into a guide is a guide */
        say({ k: 'guide', i, on: (base.guides ?? []).includes(into) })
        say({ k: 'merge', i, into })
      }
    }
    for (let f = framesOf(now) - 1; f >= 0; f--)
      if (!goal.ids.cells.includes(now.ids.cells[f])) say({ k: 'unframe', f })

    rows.forEach((id, i) => {
      if (base.ids.rows.includes(id)) return
      const guide = (goal.guides ?? []).includes(i)
      say({ k: 'open', i, name: goal.names[i] ?? '', ...(guide ? { guide } : {}) }, id)
    })
    const long = Math.min(framesOf(goal), MAX_FRAMES)
    for (let f = 0; f < long; f++) {
      const id = goal.ids.cells[f]
      if (base.ids.cells.includes(id)) continue
      const n = holdOf(goal.holds, f)
      say({ k: 'gap', f, ...(n > 1 ? { n } : {}) }, id)
    }

    rows.forEach((id, i) => {
      const was = base.ids.rows.indexOf(id)
      if (was > i) say({ k: 'move', i: was, to: i })
    })

    /* and the ones on the end, which have no layer after them to have moved */
    const stands = Math.max(tall, ...since(base).map((k) => at(k) + 1))
    for (let i = layersOf(base) - 1; i >= stands; i--) say({ k: 'remove', i })
    /* a name is what a part moves as (see `name` in layerOps), so a rename taken back is said too */
    rows.forEach((_, i) => {
      const name = goal.names[i] ?? ''
      if (name !== (base.names[i] ?? '')) say({ k: 'name', i, name })
    })

    /* ⚠️ ALL OF IT OR NONE OF IT. A page that is full refuses a layer or a frame, and one that is
       half moved has every number above the gap meaning something else. Then it is said the way it
       always was: your strokes, and the marks. */
    const lined = (a: number[], b: number[], n: number) =>
      a.slice(0, n).every((id, i) => id === b[i])
    if (
      !lined(goal.ids.rows, base.ids.rows, tall) ||
      !lined(goal.ids.cells, base.ids.cells, long)
    ) {
      turn.length = 0
      base = now
      goal = to
    }
  }

  /* ⚠️ THE STEP'S OWN LIST WHEN NOBODY HAS DRAWN SINCE, not a copy of it: a starter knows that its
     pick was undone, or redone, by which list the page has turned into (see `picks` in PaintRoom) */
  const added = since(base)
  const strokes = added.length ? [...goal.strokes, ...added] : goal.strokes
  const page: Board = {
    ...goal,
    strokes,
    hidden: base.hidden,
    /* ⚠️ NEVER PAST THE TOP. Undoing "+ layer" used to leave the brush on a layer that had gone, and
       the next line drawn brought it back with no name */
    layer: Math.min(base.layer, layersOf({ strokes, names: goal.names }) - 1),
  }
  const marks = reelOps(base, page)
  const news: News[] = [
    ...[...turn, ...marks.filter((op) => op.k === 'guide')].map((op) => ({ lay: op })),
    ...strokeNews(base.strokes, strokes),
    ...marks.filter((op) => op.k !== 'guide').map((op) => ({ lay: op })),
  ]
  return { page, turn, news, swap }
}

/** Which row of `goal` the strokes on row `i` of `now` are on there, or -1 when they are gone. */
function landsOn(now: Board, i: number, goal: Board): number {
  const ids = new Set<string>()
  const lines = new Set<number[]>()
  for (const s of now.strokes)
    if (at(s) === i) {
      if (s.id) ids.add(s.id)
      lines.add(s.p)
    }
  /* ⚠️ by its points as well, which nothing that moves a stroke between layers ever copies: one that
     came out of a file has no name to look for */
  const found = goal.strokes.find((s) => (s.id && ids.has(s.id)) || lines.has(s.p))
  return found ? at(found) : -1
}

/**
 * How many frames the reel runs to, after a frame has been put in or taken out of it.
 *
 * ⚠️ ONLY A FRAME DOES THIS. It used to be worked out from how many frames were DRAWN before and
 * after, and a line drawn on a blank last frame is one more drawn frame and not one more frame: Undo
 * and then Redo of that line put a phantom fourth on the end of three.
 */
export const endAfter = (end: number, op: LayerOp): number =>
  op.k === 'gap' && op.f < end ? end + 1 : op.k === 'unframe' && op.f < end ? end - 1 : end

/**
 * Which frame you are on once a step has put frames in or taken them out.
 *
 * A frame that comes back is the one you are shown, because it is what the press was about. When one
 * goes you stay on the frame you were on, which is one number lower if it was after the one that
 * went, and if it WAS the one that went you are on the frame before it.
 *
 * ⚠️ THE NUMBER ON ITS OWN IS NOT ENOUGH. It used to stay as it was, so undoing "Duplicate frame" on
 * the last frame left you on a frame past the end: "3 / 3" of an animation with two, and blank.
 */
export const standsOn = (at: number, turn: LayerOp[]): number =>
  turn.reduce(
    (f, op) => (op.k === 'gap' ? op.f : op.k === 'unframe' && op.f <= f ? Math.max(0, f - 1) : f),
    at,
  )

const alike = (a: Stroke, b: Stroke): boolean => {
  if (a === b) return true
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Stroke)[])
  for (const k of keys) {
    if (k === 'p' || k === 'l') continue
    if (a[k] !== b[k]) return false
  }
  return (
    at(a) === at(b) &&
    (a.p === b.p || (a.p.length === b.p.length && a.p.every((v, i) => v === b.p[i])))
  )
}

/**
 * What to say about YOUR strokes to turn one page into another: taken back, or here it is.
 *
 * ⚠️ BY ID, AND ONLY EVER ABOUT YOUR OWN. The two messages that already exist are "take back
 * the one called this" and "here is a stroke"; between them they express everything a snapshot
 * swap can do to a stroke of yours — gone, new, or changed, where changed is the two in a row.
 * Nothing here can name a peer's stroke, so nothing here can reach one.
 *
 * ⚠️ A stroke with no name cannot travel, which is the same limitation drawing together has
 * always had: an id is what the room calls a stroke, and one loaded from a gallery file has
 * never had one.
 *
 * ⚠️ AND "CHANGED" IS WHAT IT SAYS, NOT WHICH OBJECT IT IS. Moving a layer rebuilds every stroke
 * above it, and by identity all of them would be taken back and sent again to a page that has just
 * moved them itself — past twenty a second, which is where the rest are dropped.
 */
function strokeNews(from: Stroke[], to: Stroke[]): News[] {
  const mine = (list: Stroke[]) => {
    const m = new Map<string, Stroke>()
    for (const k of list) if (k.id?.startsWith('me:')) m.set(k.id, k)
    return m
  }
  const was = mine(from)
  const now = mine(to)
  const news: News[] = []
  for (const id of was.keys()) if (!now.has(id)) news.push({ undo: id })
  for (const [id, k] of now) {
    const before = was.get(id)
    if (before && alike(before, k)) continue
    /* changed: taken back and re-stated under the same name, so both ends agree on what it
       is called and an undo and a redo stay exactly each other */
    if (before) news.push({ undo: id })
    news.push({ send: k })
  }
  return news
}
