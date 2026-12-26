import type { Drawing, Stroke } from '../draw/strokes'

/**
 * The creature on the front door.
 *
 * ⚠️ IT IS A DRAWING, NOT A PICTURE OF ONE. This is the same `Drawing` the Paint room saves and
 * the park walks — strokes in 0–1 space on named layers — handed to the same `PetView` every
 * other minion on the site is drawn by. So nothing on the landing page has to be told how a
 * minion moves: the wing flaps because its layer is called `wing`, which is the whole idea being
 * explained, demonstrated rather than illustrated. A poster of a creature would have to be kept
 * in step with the rig by hand, and the first change to how a tail wags would make it a lie.
 *
 * ⚠️ BRUSH STROKES ONLY, NO `fill`. rig.ts warns that a flood fill on a part that moves is
 * painted where it was made rather than where the part now is. A fat brush stroke is a blob with
 * round ends, which is all a body or a head needs, and it turns with its layer like any other
 * stroke.
 *
 * ⚠️ PLAIN LITERALS, AND NOTHING READ FROM THE VISITOR'S BROWSER. `pets.ts` and `gallery.ts` hold
 * somebody's real saved work; a demo that reached for them would be showing a signed-out stranger
 * whatever the last person at this machine drew. This file imports types and nothing else.
 */

const GREEN = '#34d399'
const DEEP = '#059669'
const BELLY = '#a7f3d0'
const PINK = '#f0abfc'
const WHITE = '#f8fafc'
const INK = '#0f172a'

const brush = (l: number, c: string, w: number, p: number[]): Stroke => ({
  t: 'brush',
  c,
  a: 1,
  w,
  l,
  p,
})

/**
 * Back to front, because layer order is paint order. Each name is a word the rig knows: the
 * sample would still be drawn with a layer called `stripe`, it would simply not move.
 */
export const SAMPLE_LAYERS = [
  'tail',
  'back leg',
  'front leg',
  'body',
  'wing',
  'head',
  'ear',
  'eye',
] as const

export const SAMPLE_MINION: Drawing = {
  v: 1,
  name: 'Pip',
  ratio: 1,
  bg: null,
  layers: [...SAMPLE_LAYERS],
  strokes: [
    /* tail — a curl up behind the body */
    brush(0, DEEP, 0.055, [0.34, 0.62, 0.24, 0.6, 0.17, 0.52, 0.17, 0.42, 0.22, 0.37]),
    /* two legs on two layers, so they take turns rather than hopping as a pair */
    brush(1, DEEP, 0.06, [0.43, 0.7, 0.42, 0.84, 0.47, 0.85]),
    brush(2, DEEP, 0.06, [0.57, 0.7, 0.58, 0.84, 0.63, 0.85]),
    /* body, and a paler belly on the same layer so it breathes with it */
    brush(3, GREEN, 0.3, [0.42, 0.58, 0.56, 0.58]),
    brush(3, BELLY, 0.13, [0.45, 0.64, 0.55, 0.64]),
    /* wing — rooted at the shoulder, which is where the rig will find its hinge */
    brush(4, PINK, 0.1, [0.46, 0.5, 0.34, 0.38]),
    brush(4, PINK, 0.06, [0.36, 0.4, 0.26, 0.3, 0.24, 0.4, 0.34, 0.48]),
    /* head */
    brush(5, GREEN, 0.25, [0.67, 0.38, 0.69, 0.38]),
    /* ears ride the head — rig.ts's PART_PARENT — so they are drawn after it */
    brush(6, DEEP, 0.05, [0.62, 0.29, 0.59, 0.18]),
    brush(6, DEEP, 0.05, [0.73, 0.28, 0.77, 0.18]),
    /* eye: a white and a pupil, one layer, so they blink together */
    brush(7, WHITE, 0.075, [0.725, 0.36, 0.73, 0.36]),
    brush(7, INK, 0.038, [0.737, 0.364, 0.741, 0.364]),
  ],
}

/**
 * Three things the rig says about this drawing, written down so that the first download does not
 * have to carry the rig to say them.
 *
 * ⚠️ COPIED, AND TWO OF THE THREE ARE HELD TO THE SOURCE BY A TEST. The rig (src/pets/rig.ts) is
 * what measures a creature and decides what each of its layers does, and it comes with the stroke
 * painter, which is fetched on its own (HomeMinion.tsx has why). The front door needs three of
 * its answers before it arrives: how wide this creature is for its height, what its four
 * moving layers do, and how far a pose reaches past its box. They are below as plain numbers and
 * words. showcase.test.ts asks the rig for the first two again, so if a tail is retuned to swish,
 * or the sample is redrawn a different shape, a test says so and the page does not go on quietly
 * saying something the rig no longer does. The third needs a real canvas to ask, so it is a
 * measurement with a date on it: `SAMPLE_ROOM` below says what it costs if it goes stale.
 */

/** `petRatio` for the sample: its ink's width over its height. One shape, so one number. */
export const SAMPLE_RATIO = 0.9258626580116158

/**
 * The box the sample is drawn in when it is `size` tall: what `petBox` answers, for a creature
 * taller than it is wide. Every coat and every rubbed-out part is the same shape, so the same box.
 */
export const sampleBox = (size: number): { w: number; h: number } => ({
  w: Math.round(size * SAMPLE_RATIO),
  h: Math.round(size),
})

/**
 * How far past its own box the sample's poses reach, as a share of that box: the answer `poseRoom`
 * gives for it, to the last digit. Asked in the Browser pane on 23 Dec 2026, and it is one answer
 * for all 48 pictures three coats and four switches can make (the page shows eighteen of them).
 *
 * ⚠️ THE ONE NUMBER HERE NO TEST CAN ASK FOR. `poseRoom` measures with a real canvas, and the
 * test runner has none: there it answers nought. So this is a measurement with a date on it, and
 * the way to take it again is one line in the pane: `poseRoom(SAMPLE_MINION)`.
 *
 * ⚠️ IT IS ONLY USED UNTIL THE REAL ANSWER IS IN. A creature that is not drawn yet still has to
 * take up exactly the room it will need, or the page moves when it arrives. With these digits the
 * padding is the same to the pixel before and after, at every size from 12 to 400 (asked of all
 * 48 pictures; to three places it was a pixel out at nineteen of those sizes, the smallest of
 * them 187). Once a creature is drawn, the measured number is what pads it. So if the rig is
 * retuned and this goes stale, the cost is a pixel or two of movement the first time a creature
 * appears — never a wrong picture, and never a creature hanging out of its box.
 */
export const SAMPLE_ROOM = { x: 0.10692586403181117, y: 0.07709981597344268 }

/** That room as css padding round a box: up and down, then across. */
export const paddingFor = (box: { w: number; h: number }, room: { x: number; y: number }): string =>
  `${Math.round(box.h * room.y)}px ${Math.round(box.w * room.x)}px`

/**
 * What each layer worth a switch does, in the rig's own words (`PART_DOES`): the four whose
 * motion can be seen at the size the front door draws them.
 */
export const SAMPLE_DOES = {
  tail: 'wags',
  wing: 'flaps',
  ear: 'twitches',
  eye: 'blinks',
} as const

/**
 * How tall the sample is drawn on a sheet of paper `paper` css pixels wide, beside its switches.
 *
 * A share of the paper, between a size at which its eye can still be seen to blink and the size
 * it has when there is room to spare. The share is what leaves the longest switch its one line on
 * the narrowest sheets the page makes — measured in the pane, see MinionParts.tsx. Before the
 * paper has been measured there is nothing to take a share of, and it is the full size.
 */
export const MINION_SMALL = 84
export const MINION_BIG = 124
export const minionSize = (paper: number): number =>
  paper > 0 ? Math.max(MINION_SMALL, Math.min(MINION_BIG, Math.round(paper * 0.38))) : MINION_BIG

/**
 * The same creature in other colours — the friends it meets in the park.
 *
 * ⚠️ RECOLOURED, NOT REDRAWN. Three hand-written creatures would be three things to keep
 * believable; three coats on one skeleton is a single drawing and a lookup. It is also true to
 * the room: plenty of real minions are a favourite shape done again in another colour.
 */
export function recolour(d: Drawing, name: string, swap: Record<string, string>): Drawing {
  return {
    ...d,
    name,
    strokes: d.strokes.map((s) => ({ ...s, c: swap[s.c] ?? s.c })),
  }
}

export const SAMPLE_FRIEND: Drawing = recolour(SAMPLE_MINION, 'Dot', {
  [GREEN]: '#fbbf24',
  [DEEP]: '#d97706',
  [BELLY]: '#fde68a',
  [PINK]: '#7dd3fc',
})

export const SAMPLE_BOSS: Drawing = recolour(SAMPLE_MINION, 'Big Pip', {
  [GREEN]: '#a78bfa',
  [DEEP]: '#6d28d9',
  [BELLY]: '#ddd6fe',
  [PINK]: '#fca5a5',
})

/**
 * The sample with only some of its layers drawn — what the creature looks like before a part has
 * been added. Layers keep their numbers, so a part that is left out leaves a gap in the list
 * rather than renaming everything after it; the rig skips a layer with no ink on it.
 */
export function withLayers(d: Drawing, keep: readonly string[]): Drawing {
  const on = new Set(keep)
  return {
    ...d,
    strokes: d.strokes.filter((s) => on.has(d.layers?.[s.l ?? 0] ?? '')),
  }
}

/**
 * The sample with some of its layers drawn in invisible ink — what the front door's "press a
 * part" toy shows when a part has been rubbed out.
 *
 * ⚠️ HIDDEN, NOT REMOVED, and the difference is the whole creature jumping. A minion is cropped to
 * its own ink (`pictureBox` in src/pets/rig.ts), so taking the tail's strokes away would re-crop
 * the picture and everything left would shift and grow at the moment you pressed. Ink at alpha 0
 * keeps the box, keeps the rig, and draws nothing.
 *
 * ⚠️ AND REMEMBERED, because every new drawing object is measured from scratch: `poseRoom` walks
 * every stance of a creature it has not seen, which is the most expensive thing the front door
 * does (inTurn.ts has the figures). Four parts are sixteen pictures; each is built once and
 * handed back after that, so each is measured once.
 */
const HIDDEN = new WeakMap<Drawing, Map<string, Drawing>>()
export function hideLayers(d: Drawing, hidden: readonly string[]): Drawing {
  if (!hidden.length) return d
  const key = [...hidden].sort().join('|')
  let made = HIDDEN.get(d)
  if (!made) HIDDEN.set(d, (made = new Map()))
  const had = made.get(key)
  if (had) return had
  const off = new Set(hidden)
  const next: Drawing = {
    ...d,
    strokes: d.strokes.map((s) => (off.has(d.layers?.[s.l ?? 0] ?? '') ? { ...s, a: 0 } : s)),
  }
  made.set(key, next)
  return next
}
