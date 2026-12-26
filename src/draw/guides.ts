import type { Drawing, Guide, Stroke } from './strokes'

/**
 * Taking the guide layers out of a page, and putting them back.
 *
 * A guide layer is one you draw on to help yourself — a sketch to trace, a horizon to stand
 * things on — and it must never be in anything that leaves the room.
 *
 * ⚠️ SO IT IS KEPT BESIDE THE DRAWING RATHER THAN MARKED INSIDE IT, which is the whole design. A
 * flag on a stroke or on a layer would have to be understood by everything that paints a drawing:
 * a profile, the park, a bout, a map, the visualiser, two GIF writers — and by every copy of this
 * site already open in somebody's browser, none of which know the word. The first one to miss it
 * publishes the sketch. Held apart, `drawing.strokes` simply does not contain it, and a caller
 * nobody updated is a caller that shares nothing extra.
 */

/** Everything on the page, as the room holds it: one list of strokes, and which layers guide. */
export type Page = {
  strokes: Stroke[]
  names: string[]
  /** layer indices that are guides, in no particular order */
  guides: number[]
}

/**
 * The page as a drawing and its guide.
 *
 * ⚠️ WITH NO GUIDES IT HANDS BACK THE VERY SAME ARRAYS. That is every drawing made before guide
 * layers existed, and the room compares these by identity to decide what to repaint.
 *
 * ⚠️ THE GUIDE'S PLACE IN THE NAMES IS LEFT EMPTY, NOT CLOSED UP. What a layer acts like and what
 * it casts are both kept by layer NUMBER (Drawing.acts, Drawing.spells), so renumbering the
 * layers when the guide comes out would hand a wing's part to the arm above it. An empty layer is
 * already harmless: the rig walks the strokes, and a layer with none makes no part. Only a guide at
 * the very top gives its place up, because joinGuides makes room for it again.
 */
export function splitGuides(p: Page): {
  strokes: Stroke[]
  layers: string[] | undefined
  guide: Guide | undefined
} {
  if (!p.guides.length)
    return { strokes: p.strokes, layers: p.names.length ? p.names : undefined, guide: undefined }
  /* sorted, so the same page is always written down the same way whichever was switched on first */
  const at = [...new Set(p.guides)].sort((a, b) => a - b)
  const is = new Set(at)
  const names = p.names.map((n, i) => (is.has(i) ? '' : n))
  while (names.length && is.has(names.length - 1)) names.pop()
  return {
    strokes: p.strokes.filter((s) => !is.has(s.l ?? 0)),
    layers: names.length ? names : undefined,
    guide: {
      layers: at,
      names: at.map((i) => p.names[i] ?? ''),
      strokes: p.strokes.filter((s) => is.has(s.l ?? 0)),
    },
  }
}

/**
 * The drawing and its guide as one page again.
 *
 * ⚠️ DRAWING STROKES FIRST, THEN THE GUIDE'S, and three other places count on it: the packer, the
 * list of ids sent to a friend who joins, and the signature that says whether there is unsaved
 * work. Between two layers the order means nothing to the painter, which sorts by layer.
 *
 * ⚠️ EVERY GUIDE LAYER GETS A PLACE IN THE NAMES, NAMED OR NOT. The room counts its layers from
 * the names and from the strokes, so an unnamed guide with nothing on it yet would be a layer that
 * does not exist but is still on the list — and the next "+ layer" would land on its number and
 * come up as a guide nobody asked for, leaving a drawn layer out of the picture.
 */
export function joinGuides(d: Pick<Drawing, 'strokes' | 'layers' | 'guide'>): Page {
  const guide = d.guide
  if (!guide?.layers.length) return { strokes: d.strokes, names: d.layers ?? [], guides: [] }
  const names = [...(d.layers ?? [])]
  guide.layers.forEach((at, i) => {
    while (names.length <= at) names.push('')
    names[at] = guide.names[i] ?? ''
  })
  return {
    strokes: [...d.strokes, ...guide.strokes],
    names,
    guides: [...guide.layers],
  }
}
