import { fitsAccount } from '../library/kept'
import { splitGuides, type Page } from './guides'
import {
  frameCount,
  layerCount,
  loopFrames,
  MAX_FRAMES,
  MAX_LAYERS,
  MAX_STROKES,
  packForAccount,
  reshapeStrokes,
  type Drawing,
  type Stroke,
} from './strokes'

/**
 * A picture from the gallery, brought onto the page as a layer of its own.
 *
 * ⚠️ ONLY WHAT IT DREW. Its paper, its moves, its poses, its timing and its guide layers all stay
 * behind: they are facts about that picture, and this page has its own. A guide could not come if
 * somebody tried — `art.strokes` does not hold one (see guides.ts).
 */

export type Into = {
  page: Page
  /** the shape of the page it is landing on, width over height */
  ratio: number
  /** the frame you are on, or null with Frames closed */
  frame: number | null
}

/** A layer's name, with a number after it from the second one on. Both have to fit in 24. */
const called = (name: string, n: number) => {
  const tail = n ? ` ${n + 1}` : ''
  return name.trim().slice(0, 24 - tail.length) + tail
}

/**
 * The page with `art` on it, or a sentence saying why it will not go.
 *
 * ⚠️ `mint` MUST BE THE ROOM'S OWN (drawParty.mark), for the reason written in morphBake.ts: a
 * stroke with any other kind of id is somebody else's as far as Undo knows, and it stays put.
 *
 * ⚠️ EVERY LIMIT IS ASKED BEFORE ANYTHING IS PUT DOWN, and the format's readers are why. They cut a
 * list that is too long, and squeeze a frame past sixty into the sixtieth — both of them quietly,
 * and both of them the next time the picture is opened rather than now.
 */
export function importLayer(
  into: Into,
  art: Drawing,
  mint: () => string,
): { page: Page; layer: number; strokes: number } | { why: string } {
  const { page, frame } = into

  /**
   * ⚠️ ONE FRAME IS A PICTURE, NOT AN ANIMATION, and it goes on every frame. The same question
   * every player asks of a drawing (see ticksOf), so a still picture brought in with Frames open
   * does not turn up on one frame and vanish on the next.
   */
  const loop = loopFrames(art)
  const plays = frame !== null && loop.length > 1
  /* the first frame with anything on it, and one that is not a pose if there is one: loopFrames
     says nothing at all about a drawing with a single frame, or with every frame named */
  const first = [...loop, ...Array.from({ length: frameCount(art) }, (_, f) => f)].find((f) =>
    art.strokes.some((s) => s.f === f),
  )
  const shown = plays ? loop : [first]
  if (plays && frame + loop.length > MAX_FRAMES)
    return {
      why: `That would make ${frame + loop.length} frames. A drawing holds ${MAX_FRAMES}.`,
    }
  const wanted = art.strokes.filter((s) => s.f === undefined || shown.includes(s.f))
  if (!wanted.length) return { why: 'There is nothing in that picture to bring in.' }

  /**
   * ⚠️ POURED INTO ONE LAYER, UNLESS IT RUBS ITSELF OUT. In paint order one layer looks the same as
   * several — until there is an eraser, which takes away only what is on its own layer. Pour a
   * picture like that together and the eraser cuts through everything that was under it.
   */
  const from = [...new Set(wanted.map((s) => s.l ?? 0))].sort((a, b) => a - b)
  const apart = from.length > 1 && wanted.some((s) => s.t === 'eraser')
  const top = Math.max(layerCount({ strokes: page.strokes, layers: page.names } as Drawing), 1)
  const layers = apart ? from.length : 1
  if (top + layers > MAX_LAYERS)
    return { why: `That would make ${top + layers} layers. A drawing holds ${MAX_LAYERS}.` }
  const lines = page.strokes.length + wanted.length
  if (lines > MAX_STROKES)
    return { why: `That would make ${lines} lines. A drawing holds ${MAX_STROKES}.` }

  /* the order they are painted in, which for one layer is the only thing left that says what is in
     front of what */
  const inOrder = from.flatMap((l) => wanted.filter((s) => (s.l ?? 0) === l))
  const landed = reshapeStrokes(inOrder, art.ratio, into.ratio).map((s): Stroke => {
    const next: Stroke = {
      ...s,
      p: s.p.slice(),
      id: mint(),
      l: top + (apart ? from.indexOf(s.l ?? 0) : 0),
    }
    if (plays && s.f !== undefined) next.f = frame + loop.indexOf(s.f)
    else delete next.f
    return next
  })

  const names = [...page.names]
  while (names.length < top) names.push('')
  for (let i = 0; i < layers; i++) names.push(called(art.name || 'picture', i))
  const next: Page = { strokes: [...page.strokes, ...landed], names, guides: page.guides }

  const split = splitGuides(next)
  const whole: Drawing = { v: 1, name: art.name, ratio: into.ratio, bg: null, ...split }
  if (!fitsAccount(packForAccount(whole)))
    return { why: 'That would make this picture too big to keep.' }
  /* the top one, so what you draw next goes over the picture rather than between two halves of it */
  return { page: next, layer: top + layers - 1, strokes: landed.length }
}
