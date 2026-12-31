/**
 * Starter doodles: six drawings somebody can begin from, offered while Paint's page is empty.
 *
 * ⚠️ AN EMPTY PAGE IS THE HARDEST PART OF THE ROOM, and it was all a first visit got. The guide
 * says "Draw the body" and the front door says "Draw a minion", and both leave somebody who
 * cannot draw looking at blank paper. A starter is something to draw ON: one press puts a small
 * creature or a prop on the page as ordinary strokes, on ordinary layers, and from there it is
 * theirs — recolour it, give it a hat, add a tail.
 *
 * ⚠️ THEY ARE DRAWINGS, NOT A FEATURE OF THE FORMAT. Everything here is a plain `Drawing` in the
 * shape strokes.ts reads, so a starter on the page cannot be told from one drawn by hand: it
 * undoes, keeps, syncs, stamps and walks through the same code as everything else, and nothing
 * anywhere has to know where it came from.
 *
 * ⚠️ AND PICKING ONE WRITES NOTHING. The gallery and the minions both replace by name and both
 * sync to the account; the maps store holds the only copy of seven maps. A "sample" that saved
 * itself would spend somebody's slots, could overwrite a picture of theirs under the same name,
 * and would do it for a press that only meant "show me". So a starter goes on the PAGE and stays
 * there until they keep it themselves, under a name they chose.
 *
 * ⚠️ NOTHING BUT ./strokes AND ./frames IS IMPORTED, on purpose: no store, no rig, no DOM. It stays in
 * Paint's own chunk, and vitest can ask it anything without a browser (starters.test.ts asks the
 * rig and the gallery about these from the outside instead).
 */
import { holdOf } from './frames'
import { reshapeStrokes, type Drawing, type Stroke } from './strokes'

export type Starter = {
  id: string
  /** the words on its button — and unique ignoring case, because both stores replace by name */
  label: string
  /** a minion arrives split into the layers the rig reads; scenery is one flat picture */
  kind: 'minion' | 'scenery'
  art: Drawing
}

/**
 * One brush stroke, written on a 0–100 grid.
 *
 * ⚠️ WHOLE AND HALF UNITS ONLY, AND THAT IS WHAT MAKES A STARTER SURVIVE A SAVE. packDrawing
 * stores points and widths as rounded thousandths, so a doodle authored at three decimals comes
 * back from ⬇ Keep and a reload as exactly itself, while one authored finer would come back
 * nearly itself — and "nearly" is a diff nobody can see and a test nobody can write.
 *
 * ⚠️ BRUSH, FULL ALPHA, NOTHING ELSE. No fill (a flood on a part that moves is undefined — see
 * the note at the top of pets/rig.ts), no neon or echo (each is per-frame cost on a creature that
 * will be drawn sixty times a second), no text (a font is the reader's, not the drawing's).
 */
const ink = (l: number | undefined, c: string, w: number, xy: number[]): Stroke => ({
  t: 'brush',
  c,
  a: 1,
  w: w / 100,
  ...(l === undefined ? null : { l }),
  p: xy.map((n) => n / 100),
})

/**
 * A minion's layers, back to front.
 *
 * ⚠️ THE NAMES ARE THE SKELETON (pets/rig.ts), so these four words are what make a starter move:
 * the legs shuffle, the arms sway, the head bobs, and the body breathes under all of them. The
 * order is the order the rig expects things painted in, so the guide has nothing to complain of.
 *
 * ⚠️ BOTH LEGS ON ONE LAYER AND BOTH ARMS ON ONE, DELIBERATELY. A new minion may use four named
 * parts in the park (pets/budget.ts) and anything past that is asleep there. A leg each and an
 * arm each would be five — one over, on a creature somebody was handed — where this is three
 * with room for one more. Adding that fourth part is the first thing the guide then offers.
 */
const LEG = 0
const BODY = 1
const ARM = 2
const HEAD = 3
const MINION_LAYERS = ['leg', 'body', 'arm', 'head']

const minion = (id: string, label: string, strokes: Stroke[]): Starter => ({
  id,
  label,
  kind: 'minion',
  art: { v: 1, name: label, ratio: 1, bg: null, layers: [...MINION_LAYERS], strokes },
})

/**
 * ⚠️ SCENERY HAS NO LAYERS AND NO NAMES, and both halves matter. With neither it packs as the
 * small flat form (packDrawing's version 4), and there is no name for the rig to read: a layer
 * called "leaf" is a wing and one called "glow" is a pulse, so a tree with helpful layer names
 * would flap in the park.
 */
const scenery = (id: string, label: string, strokes: Stroke[]): Starter => ({
  id,
  label,
  kind: 'scenery',
  art: { v: 1, name: label, ratio: 1, bg: null, strokes },
})

/* Mid-tones, so a doodle reads on light paper, on dark paper and stamped on a green map. */
const FACE = '#1f2937'

/**
 * ⚠️ ROUND THINGS ARE SHORT FAT STROKES. There is no filled shape in this format — a box, an
 * ellipse and a star are outlines, and the bucket is the raster flood ruled out above — so a body
 * is a one-unit line drawn with a brush as wide as the body. The reader caps a width at a quarter
 * of the page's short side, so nothing below is wider than 25.
 *
 * ⚠️ EVERY LIMB STARTS INSIDE THE BODY'S INK, not beside it. The parts move separately, and a
 * limb that only touched at rest would show a gap the moment it swung.
 *
 * Three minions, then three props — the order the strip shows them in.
 */
export const STARTERS: readonly Starter[] = [
  minion('star-sprite', 'Star Sprite', [
    ink(LEG, '#b45309', 6, [45, 70, 44, 84, 39, 86]),
    ink(LEG, '#b45309', 6, [55, 70, 56, 84, 61, 86]),
    ink(BODY, '#f59e0b', 22, [48, 60, 52, 60]),
    ink(
      BODY,
      '#fde68a',
      2.5,
      [
        50, 55, 51.5, 59, 55.5, 59, 52.5, 62, 53.5, 66, 50, 63.5, 46.5, 66, 47.5, 62, 44.5, 59,
        48.5, 59, 50, 55,
      ],
    ),
    ink(ARM, '#b45309', 5, [39, 58, 29, 52]),
    ink(ARM, '#b45309', 5, [61, 58, 71, 52]),
    /* the head is the star: a neck, its outline as one fat line, and a blob to close the middle.
       ⚠️ THE NECK IS NOT DECORATION. The notch between a star's two lower points is open, so
       without it the head only rested on the body at two corners, with paper showing between them
       — and every bob of the head opened that into a gap. It ends at 49 because the head turns
       about its own lowest point only while that is above the creature's middle */
    ink(HEAD, '#f59e0b', 8, [50, 43, 50, 49]),
    ink(
      HEAD,
      '#f59e0b',
      6,
      [
        50, 13, 55.5, 24.5, 68, 26, 58.5, 35, 61, 47.5, 50, 41, 39, 47.5, 41.5, 35, 32, 26, 44.5,
        24.5, 50, 13,
      ],
    ),
    ink(HEAD, '#f59e0b', 24, [49.5, 32, 50.5, 32]),
    ink(HEAD, FACE, 3.5, [45.5, 31, 46, 31]),
    ink(HEAD, FACE, 3.5, [54, 31, 54.5, 31]),
    ink(HEAD, FACE, 1.5, [46.5, 36, 50, 38, 53.5, 36]),
  ]),
  minion('neon-bot', 'Neon Bot', [
    ink(LEG, '#6366f1', 7, [42, 72, 42, 86, 37.5, 86]),
    ink(LEG, '#6366f1', 7, [58, 72, 58, 86, 62.5, 86]),
    /* a box, as two wide lines one above the other */
    ink(BODY, '#06b6d4', 14, [40, 54, 60, 54]),
    ink(BODY, '#06b6d4', 14, [40, 66, 60, 66]),
    ink(BODY, '#ec4899', 5, [49.5, 60, 50.5, 60]),
    ink(ARM, '#ec4899', 6, [34, 55, 24, 55, 24, 66]),
    ink(ARM, '#ec4899', 6, [66, 55, 76, 55, 76, 66]),
    /* the neck is on the head's layer, so the head never lifts off the body when it bobs */
    ink(HEAD, '#6366f1', 7, [50, 40, 50, 47]),
    ink(HEAD, '#6366f1', 3, [50, 20, 50, 13]),
    ink(HEAD, '#ec4899', 5, [49.5, 11.5, 50.5, 11.5]),
    ink(HEAD, '#22d3ee', 20, [43, 30, 57, 30]),
    ink(HEAD, '#1e1b4b', 5, [44, 29, 44.5, 29]),
    ink(HEAD, '#1e1b4b', 5, [55.5, 29, 56, 29]),
    ink(HEAD, '#1e1b4b', 2, [45, 35.5, 55, 35.5]),
  ]),
  minion('sprout-frog', 'Sprout Frog', [
    ink(LEG, '#15803d', 7, [36, 72, 28, 83, 21, 85]),
    ink(LEG, '#15803d', 7, [64, 72, 72, 83, 79, 85]),
    ink(BODY, '#22c55e', 25, [40, 62, 60, 62]),
    ink(BODY, '#bbf7d0', 10, [46, 66, 54, 66]),
    ink(ARM, '#15803d', 5, [43, 70, 42, 82, 38, 83]),
    ink(ARM, '#15803d', 5, [57, 70, 58, 82, 62, 83]),
    ink(HEAD, '#22c55e', 22, [42, 42, 58, 42]),
    ink(HEAD, '#22c55e', 12, [38.5, 30, 39, 30]),
    ink(HEAD, '#22c55e', 12, [61, 30, 61.5, 30]),
    ink(HEAD, '#f0fdf4', 7, [38.5, 30, 39, 30]),
    ink(HEAD, '#f0fdf4', 7, [61, 30, 61.5, 30]),
    ink(HEAD, '#14532d', 3.5, [39, 30.5, 39.5, 30.5]),
    ink(HEAD, '#14532d', 3.5, [60.5, 30.5, 61, 30.5]),
    ink(HEAD, '#14532d', 2, [41, 45, 50, 47.5, 59, 45]),
    /* ⚠️ the sprout is on the HEAD's layer, not one of its own: a layer named for a leaf is a
       wing to the rig, and that would be the fourth part spent before anybody chose it */
    ink(HEAD, '#15803d', 3, [50, 31, 50, 21]),
    ink(HEAD, '#4ade80', 6, [50, 21, 44, 16]),
    ink(HEAD, '#4ade80', 6, [50, 21, 57, 17]),
  ]),
  scenery('crystal-tree', 'Crystal Tree', [
    ink(undefined, '#8b5e3c', 8, [50, 88, 50, 56]),
    ink(undefined, '#8b5e3c', 5, [50, 74, 35, 62]),
    ink(undefined, '#8b5e3c', 5, [50, 70, 65, 59]),
    /* each crystal is a diamond's outline and a paler line down the middle that closes it */
    ink(undefined, '#8b5cf6', 7, [30, 38, 36, 50, 30, 62, 24, 50, 30, 38]),
    ink(undefined, '#c4b5fd', 5, [30, 45, 30, 55]),
    ink(undefined, '#0ea5e9', 7, [70, 34, 76, 46, 70, 58, 64, 46, 70, 34]),
    ink(undefined, '#7dd3fc', 5, [70, 41, 70, 51]),
    ink(undefined, '#14b8a6', 8, [50, 12, 59, 32, 50, 52, 41, 32, 50, 12]),
    ink(undefined, '#5eead4', 10, [50, 21, 50, 43]),
  ]),
  scenery('glow-shroom', 'Glow Shroom', [
    ink(undefined, '#c4a57b', 14, [50, 84, 50, 56]),
    ink(undefined, '#a855f7', 22, [37, 45, 63, 45]),
    ink(undefined, '#a855f7', 16, [44, 34, 56, 34]),
    ink(undefined, '#7e22ce', 4, [31, 54, 69, 54]),
    ink(undefined, '#fbbf24', 6, [39.5, 44, 40, 44]),
    ink(undefined, '#fbbf24', 7, [51, 35, 51.5, 35]),
    ink(undefined, '#fbbf24', 5, [61, 46, 61.5, 46]),
    ink(undefined, '#fbbf24', 2.5, [50, 14, 50, 20]),
    ink(undefined, '#fbbf24', 2.5, [26, 24, 30, 28]),
    ink(undefined, '#fbbf24', 2.5, [74, 24, 70, 28]),
    ink(undefined, '#22c55e', 3, [41, 90, 37, 83]),
    ink(undefined, '#22c55e', 3, [59, 90, 63, 83]),
  ]),
  scenery('park-lantern', 'Park Lantern', [
    ink(undefined, '#64748b', 6, [50, 88, 50, 40]),
    ink(undefined, '#64748b', 8, [43, 89, 57, 89]),
    ink(undefined, '#fbbf24', 17, [50, 24, 50, 30]),
    ink(undefined, '#64748b', 2, [50, 17, 50, 37]),
    ink(undefined, '#64748b', 5, [41, 15, 59, 15]),
    ink(undefined, '#64748b', 4, [50, 13, 50, 9]),
    ink(undefined, '#64748b', 4, [42, 39, 58, 39]),
    ink(undefined, '#f59e0b', 2.5, [34, 27, 28, 27]),
    ink(undefined, '#f59e0b', 2.5, [66, 27, 72, 27]),
    ink(undefined, '#f59e0b', 2.5, [36, 17, 32, 13]),
    ink(undefined, '#f59e0b', 2.5, [64, 17, 68, 13]),
  ]),
]

/**
 * A starter, as it lands on a page of this shape.
 *
 * ⚠️ AUTHORED SQUARE, AND THAT IS LOAD-BEARING. reshapeStrokes fits a picture onto another paper
 * without stretching it, and a width is a share of the page's SHORT side — which is exactly the
 * side of a square fitted into any page. So the line weight keeps its proportion to the figure on
 * every paper there is, and nothing here carries an aspect correction by hand the way
 * morphPresets.ts has to for its 3:2 page.
 *
 * ⚠️ ALWAYS NEW OBJECTS. reshapeStrokes hands back the SAME array when the shapes already match,
 * and the room keeps what it is given: the strokes go into the undo history and the selection
 * tools rebuild them in place of the old ones. Handing out the originals would let one edit on a
 * square page change the starter for the rest of the visit.
 *
 * @param pageRatio the page's width over its height; anything that is not a positive number
 *   reads as a square page
 * @param guideOpen the minion guide is open. Whatever lands on the page under it is the
 *   creature — "whatever is already on the board is the body" is the guide's own rule — so a
 *   prop picked there arrives as a body and the guide moves on, in the same step. Left to the
 *   guide's watcher it was named a render LATER, which made a starter nobody had touched read as
 *   unsaved work, and a guide waiting on a layer the load had just removed never moved again.
 */
export function starterOn(
  s: Starter,
  pageRatio: number,
  guideOpen = false,
): { strokes: Stroke[]; layerNames: string[]; layer: number; guide: boolean } {
  const to = Number.isFinite(pageRatio) && pageRatio > 0 ? pageRatio : 1
  const strokes = reshapeStrokes(s.art.strokes, s.art.ratio, to).map((k) => ({ ...k, p: [...k.p] }))
  const layerNames = s.art.layers ? [...s.art.layers] : guideOpen ? ['body'] : []
  return {
    strokes,
    layerNames,
    layer: topOf(layerNames),
    guide: s.kind === 'minion' || guideOpen,
  }
}

/**
 * Whether there is nothing on the page at all, which is the only page a starter is offered on.
 *
 * ⚠️ "NO STROKES" WAS THE WHOLE QUESTION, and an animation is mostly pages with no strokes on them
 * yet. + Blank frame offered the doodles over a reel somebody had just started, and picking one put
 * them back on "1 / 1" with their frames, their holds and their guide layers gone. Paper with a
 * colour on it was called empty as well, when choosing it is the first thing done to a picture.
 *
 * So each of those is something already made: a colour, a second frame, a guide layer, or a first
 * frame that is held or named as a pose.
 *
 * ⚠️ BUT A FRAME'S HOLD AND ITS NAME ARE ASKED ABOUT ONLY WHILE FRAMES IS OPEN. Both are set and shown
 * there and nowhere else, so with Frames closed a hold hid the doodles and nothing on the screen said
 * why: hold frame 1, press Make a minion, and there were none to pick. A pick keeps them instead —
 * see keepFirst.
 *
 * ⚠️ ONLY THE FIRST FRAME'S HOLD IS READ. A blank frame that was held and then went leaves its hold
 * behind on a number nothing is on (addFrameAfter clears it when that number comes round again),
 * and an empty page with no doodles and nothing to show why would be a worse fault than this one.
 */
export function nothingMade(p: {
  strokes: number
  paper: string | null
  /** how many frames the room says there are; 1 with Frames closed */
  reel: number
  /** how long the frames stay up; empty with Frames closed */
  holds: Record<string, number>
  guides: readonly number[]
  /** the first frame is named as a pose, with Frames open to show it */
  posed: boolean
}): boolean {
  return (
    !p.strokes &&
    p.paper === null &&
    p.reel <= 1 &&
    !p.guides.length &&
    holdOf(p.holds, 0) <= 1 &&
    !p.posed
  )
}

/**
 * What a pick keeps of the frames' holds, or of their names: frame 1's, and nothing else.
 *
 * ⚠️ FRAME 1'S IS SOMEBODY'S AND THE REST ARE NOBODY'S. The doodle lands on one frame, so a number
 * past it belongs to a blank frame that has gone. Left there, a hold on frame 2 would be the hold of
 * the next picture brought in with + Layer that has a second frame.
 */
export const keepFirst = <T>(m: Record<string, T>): Record<string, T> =>
  m['0'] === undefined ? {} : { '0': m['0'] }

/**
 * Where the next stroke goes: the top layer, which on a minion is its head.
 *
 * ⚠️ IT WAS THE BODY, because everything else hangs off that — and the body is painted UNDER the
 * arms and the head. A line being drawn is shown over the finished picture and only takes its
 * layer's place when the pointer lifts, so a hat or a smile drawn on the face was there for the
 * length of the drag and then gone. Nothing covers the top layer.
 */
const topOf = (names: readonly string[]) => Math.max(0, names.length - 1)

/**
 * The one line under the doodles: what this room is the first step of.
 *
 * ⚠️ TWO SENTENCES, BECAUSE THE PARK NEEDS AN ACCOUNT AND MOST PEOPLE READING THIS HAVE NONE.
 * Telling a visitor to "walk in together" points them at a gate that says members only. The
 * visitor's line is a loop they can finish: Games' Playground and Scrap want a saved minion and
 * nothing else.
 *
 * @param canWalkIn signed in AND not paused. The park's Walk button is off for a visitor and the
 *   relay refuses a paused member (server/lib/signIn.mjs), so both get the line they can finish.
 */
export const starterSteps = (canWalkIn: boolean): string =>
  canWalkIn
    ? 'Draw a minion. Draw it a park. Walk in together.'
    : 'Draw a minion. Save it. Play it in Games.'

/**
 * What the room says once a starter is on the page.
 *
 * ⚠️ IT NAMES TWO BUTTONS BY THEIR OWN LABELS — the guide's ▶ Walk it around and the room's
 * ⬇ Keep — so starters.test.ts reads the room's source for both. A sentence that points at a
 * button has to be renamed with it.
 *
 * ⚠️ AND A MINION'S SAYS WHICH LAYER YOU ARE ON, because a stroke belongs to its layer and so does
 * the eraser. Rubbing at a leg while the head is the active layer does nothing, which reads as a
 * broken eraser to somebody who was handed the layers and never chose one.
 */
export const starterNote = (s: Starter): string => {
  const names = s.art.layers
  return names
    ? `“${s.label}” is on the page, a layer for each part. You are drawing on its ${names[topOf(names)]}. ▶ Walk it around is in the guide.`
    : `“${s.label}” is on the page. Draw on it, then ⬇ Keep.`
}

/** Where "I have hidden the starters" is remembered: this browser only, never the account. */
export const STRIP_KEY = 'paint_starters_v1'

/**
 * Whether the strip is open.
 *
 * ⚠️ OPEN UNLESS SOMEBODY SHUT IT. No key, no storage at all, and storage that throws (private
 * mode, a blocked origin) all read as open: the strip exists for a first visit, which is exactly
 * the visit with nothing stored.
 */
export function stripOpen(store: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return store?.getItem(STRIP_KEY) !== 'shut'
  } catch {
    return true
  }
}

/** Remember the choice. A full or blocked store loses the memory, never the press. */
export function rememberStrip(store: Pick<Storage, 'setItem'> | null, open: boolean): void {
  try {
    store?.setItem(STRIP_KEY, open ? 'open' : 'shut')
  } catch {
    /* it stays as chosen for this visit, and opens again on the next */
  }
}
