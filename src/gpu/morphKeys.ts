/**
 * The morph's keyframes as a list: adding one, moving one, taking one out and putting it back, a
 * preset run over them, and turning their order round. Pure, so morphKeys.test.ts can check that
 * nothing drawn goes missing on the way without rendering a pad.
 *
 * ⚠️ A KEYFRAME IS NAMED BY ITS PLACE, BUT IT IS ITS id. "Shape C" is whichever drawing stands
 * third; move it and it is "Shape B". The id goes with it, so React keeps its canvas (and its
 * pen in progress) and focus can follow it to the place it went.
 */
import type { Drawing, Pair } from './morph'
import { MAX_KEYS, keyLetter } from './morphClock'
import { padOf, setStrokes, type Pad } from './morphPad'
import { mixTint, nextSwatch, swatch, type Rgb } from './morphTint'

/** one drawing of the morph: its pad (the drawing and its Undo), its tint (a PALETTE index), and
 *  who it is */
export type Key = { readonly id: number; readonly pad: Pad; readonly tint: number }

/** a keyframe taken out, and the place it stood */
export type Removed = { readonly key: Key; readonly at: number }

/** how a keyframe is named, by its place: "Shape A" to "Shape H" */
export const keyName = (i: number) => `Shape ${keyLetter(i)}`

/** a keyframe holding `strokes`, with nothing to undo */
export const keyOf = (id: number, strokes: Drawing, tint: number): Key => ({
  id,
  pad: padOf(strokes),
  tint,
})

/** an empty pad after the last, in the swatch after the last one's — so it shows as a new colour
 *  the moment it is drawn in. At MAX_KEYS, the list as it was. */
export function addKey(keys: readonly Key[], id: number): readonly Key[] {
  if (keys.length >= MAX_KEYS) return keys
  return [...keys, keyOf(id, [], nextSwatch(keys[keys.length - 1]?.tint ?? -1))]
}

/**
 * Keyframe i one place earlier (by -1) or later (by 1), changing places with its neighbour. The
 * keyframe itself moves — drawing, Undo history and tint — because a history is about the drawing,
 * not about the place: Undo after a move takes back the moved drawing's own last change. At an end,
 * the list as it was.
 */
export function moveKey(keys: readonly Key[], i: number, by: -1 | 1): readonly Key[] {
  const j = i + by
  if (i < 0 || i >= keys.length || j < 0 || j >= keys.length) return keys
  const out = [...keys]
  out[i] = keys[j]
  out[j] = keys[i]
  return out
}

/** keyframe i taken out, with what `putBack` needs to undo it — or null, because a morph is two
 *  drawings at least and the last two cannot be removed */
export function removeKey(
  keys: readonly Key[],
  i: number,
): { keys: readonly Key[]; removed: Removed } | null {
  if (keys.length <= 2 || i < 0 || i >= keys.length) return null
  return { keys: keys.filter((_, k) => k !== i), removed: { key: keys[i], at: i } }
}

/** a removed keyframe back in its place, whole: the very keyframe, not one rebuilt from parts.
 *  Its place is clamped to the end, and a full list is left as it is. */
export function putBack(keys: readonly Key[], removed: Removed): readonly Key[] {
  if (keys.length >= MAX_KEYS) return keys
  const at = Math.max(0, Math.min(keys.length, removed.at))
  return [...keys.slice(0, at), removed.key, ...keys.slice(at)]
}

/**
 * A preset run: the drawings from A on, one per shape, each as one change its pad's Undo takes
 * back (a pad already holding that drawing is no change at all). It adds keyframes after the last
 * when the run is longer, and ⚠️ NEVER TAKES ONE AWAY when it is shorter: the pads past the run are
 * somebody's drawings, and a preset button is no place to lose them (CLAUDE.md §8).
 */
export function applyRun(
  keys: readonly Key[],
  shapes: readonly Drawing[],
  newId: () => number,
): readonly Key[] {
  let out = [...keys]
  for (let i = 0; i < Math.min(shapes.length, MAX_KEYS); i++) {
    if (i >= out.length) out = [...addKey(out, newId())]
    const k = out[i]
    const pad = setStrokes(k.pad, shapes[i])
    if (pad !== k.pad) out[i] = { ...k, pad }
  }
  return out
}

/**
 * The order of the drawings turned round — ⇄ Swap, for two. Each pad takes the drawing and the
 * tint of the pad opposite it, the drawing as one change its own Undo takes back (morphPad's
 * swapPads, for any number), so the pads stay where they are and their histories with them. The
 * middle of an odd number is opposite itself, and is no change.
 */
export function reverseKeys(keys: readonly Key[]): readonly Key[] {
  return keys.map((k, i) => {
    const o = keys[keys.length - 1 - i]
    if (o === k) return k
    return { ...k, pad: setStrokes(k.pad, o.pad.strokes), tint: o.tint }
  })
}

/**
 * The keyframes waiting to be put back (oldest first, so the newest comes back first), their
 * places mirrored for `count` keyframes turned round by reverseKeys — so that putting them all
 * back after ⇄ Reverse gives the turned order of putting them back without it, not a guess.
 * The newest goes back into a list `count` long, the one before it into a list one longer, and
 * so on: in a list n long, place `at` turned round is `n − at`.
 */
export function reverseRemoved(removed: readonly Removed[], count: number): readonly Removed[] {
  return removed.map((r, i) => ({
    ...r,
    at: Math.max(0, count + (removed.length - 1 - i) - r.at),
  }))
}

/**
 * The ink's colour at `t` of step `step`: each keyframe's own tint on its own frame, blended in
 * OKLab between (mixTint). ⚠️ AN EMPTY PAD LENDS NO COLOUR, as it lends no ink: pairUp gives an
 * empty side the other's points with no ink, so a drawing fades out — or in — where it stands,
 * and it does so in its OWN tint. Blending towards the empty pad's swatch would tint a fading
 * drawing with a colour nothing on the stage is drawn in.
 */
export function tintAt(keys: readonly Key[], pairs: readonly Pair[], step: number, t: number): Rgb {
  const p = pairs[step]
  const a = keys[step]
  const b = keys[step + 1]
  if (!p || !a || !b) return swatch(keys[0]?.tint ?? 0)
  const from = swatch(p.inkA ? a.tint : b.tint)
  const to = swatch(p.inkB ? b.tint : a.tint)
  return mixTint(from, to, t)
}
