import { fitsAccount } from '../library/kept'
import {
  frameCount,
  loopFrames,
  MAX_FRAMES,
  MAX_STROKES,
  packForAccount,
  simplifyDrawing,
  THIN_LADDER,
  type Drawing,
  type Stroke,
} from './strokes'
import { morphSteps, stepPicture, type MorphMode } from './tween'

/**
 * A morph written into the drawing: the pictures the studio was showing, as frames you can draw on.
 *
 * ⚠️ THE FRAMES YOU DREW COME THROUGH EXACTLY. Every other way of doing this rebuilds them — the
 * tween resamples a line to the length of the one it meets — and a bake that smooths off the corner
 * somebody drew is a bake that damages the only copy. Only the pictures between are new.
 *
 * ⚠️ ALL OF IT OR NONE OF IT. It hands back a whole new drawing or one sentence saying why not, and
 * never touches the one it was given. A reel cut off at sixty is a walk with no last step.
 */

export type BakeHow = { each: number; mode: MorphMode; eased: boolean; fps: number }

/** The fastest a drawing plays. The studio goes to thirty, because a GIF can. */
export const DRAWING_FPS_MOST = 24

/** Frames that are named for something other than playing, in the order they were drawn. */
const posed = (d: Drawing): number[] => {
  const out: number[] = []
  for (let f = 0; f < frameCount(d); f++) if (d.poses?.[String(f)]) out.push(f)
  return out
}

/** How many frames the baked drawing would have, the ones named as a pose included. */
export const bakeCount = (d: Drawing, how: BakeHow): number =>
  morphSteps(loopFrames(d).length, how.each, how.mode).length + posed(d).length

/**
 * The drawing with its reel replaced by the morph.
 *
 * ⚠️ `mint` MUST BE THE ROOM'S OWN (drawParty.mark). Undo keeps any stroke whose id is not one of
 * yours, because it is somebody else's work — so strokes given ids any other way would survive the
 * Undo that is meant to take the bake back. And an in-between left with the id it was made from
 * would be six strokes with one name: a friend undoing one of them would take away all six.
 */
export function bakeMorph(d: Drawing, how: BakeHow, mint: () => string): Drawing | { why: string } {
  const reel = loopFrames(d)
  if (reel.length < 2) return { why: 'Draw two frames or more first.' }
  const steps = morphSteps(reel.length, how.each, how.mode)
  const poses = posed(d)
  const total = steps.length + poses.length
  if (total > MAX_FRAMES)
    return { why: `That is ${total} frames. A drawing holds ${MAX_FRAMES}. Use fewer in-betweens.` }

  const place = new Map(d.strokes.map((s, i) => [s, i]))
  const keys = reel.map((f) => d.strokes.filter((s) => s.f === f))
  type Placed = { s: Stroke; at: number; pic: number; made: boolean }
  const all: Placed[] = []
  const put = (s: Stroke, from: Stroke, pic: number, made = false) =>
    all.push({ s, at: place.get(from) ?? 0, pic, made })

  /* the background: on every frame, exactly as it was, and in the place it was drawn */
  for (const s of d.strokes) if (s.f === undefined) put(s, s, -1)

  /** the picture each frame you drew comes back as, the first time it is shown */
  const first = new Map<number, number>()
  steps.forEach((step, pic) => {
    const key = step.t <= 0 || step.from === step.to ? step.from : step.t >= 1 ? step.to : null
    if (key !== null) {
      const again = first.has(key)
      if (!again) first.set(key, pic)
      for (const s of keys[key]) put({ ...s, f: pic, ...(again ? { id: mint() } : {}) }, s, pic)
      return
    }
    for (const [s, from] of stepPicture(keys[step.from], keys[step.to], step, how.eased))
      put({ ...s, f: pic, id: mint() }, from, pic, true)
  })

  /* the frames a creature wears when it is hurt or asleep were never in the morph, so they follow
     it, in the order they were in, still named what they were named */
  const named: Record<string, string> = {}
  poses.forEach((f, i) => {
    const pic = steps.length + i
    named[String(pic)] = d.poses![String(f)]
    for (const s of d.strokes) if (s.f === f) put({ ...s, f: pic }, s, pic)
  })

  /* ⚠️ BY WHERE EACH WAS DRAWN, THEN BY PICTURE. Inside a frame the painter keeps the order of the
     list, so this is what keeps a bush drawn after the character in front of the character */
  all.sort((a, b) => a.at - b.at || a.pic - b.pic)

  /* ⚠️ A GUIDE IS NEVER MORPHED. It goes with the frame it was drawn for, and one drawn past the
     last frame stays past the last frame, where the next one was going to be drawn over it */
  const drawn = frameCount(d)
  const moved = (f: number): number => {
    const key = reel.indexOf(f)
    if (key >= 0) return first.get(key) ?? 0
    const pose = poses.indexOf(f)
    if (pose >= 0) return steps.length + pose
    return Math.min(MAX_FRAMES - 1, total + (f - drawn))
  }
  const guide = d.guide && {
    ...d.guide,
    strokes: d.guide.strokes.map((s) => (s.f === undefined ? s : { ...s, f: moved(s.f) })),
  }

  const lines = all.length + (guide?.strokes.length ?? 0)
  if (lines > MAX_STROKES)
    return { why: `That is ${lines} lines. A drawing holds ${MAX_STROKES}. Use fewer in-betweens.` }

  const made: Drawing = {
    ...d,
    strokes: all.map((x) => x.s),
    fps: Math.min(DRAWING_FPS_MOST, how.fps),
    poses: poses.length ? named : undefined,
    /* every picture was shown once in the preview, so every frame is up for one tick */
    holds: undefined,
    guide,
  }
  if (fitsAccount(packForAccount(made))) return made

  /* ⚠️ THINNED ONLY WHERE NOTHING WAS DRAWN. The in-betweens are the machine's own lines, at up to
     512 points each; simplifying the whole drawing would take the detail out of yours too */
  const thin = simplifyDrawing(
    { ...made, strokes: all.filter((x) => x.made).map((x) => x.s) },
    THIN_LADDER[0],
  )
  let next = 0
  const lighter = { ...made, strokes: all.map((x) => (x.made ? thin.strokes[next++] : x.s)) }
  if (fitsAccount(packForAccount(lighter))) return lighter
  return { why: 'That would be too big to keep. Use fewer in-betweens.' }
}
