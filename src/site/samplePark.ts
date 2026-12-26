import type { Drawing, Stroke } from '../draw/strokes'

/**
 * The park on the front door: a small one, drawn the way a real one is.
 *
 * ⚠️ STROKES, PAINTED BY `paintDrawing`. A map in the park is painted ground with drawings stamped
 * onto it, so the honest picture of one is exactly that — a `Drawing`, handed to the renderer the
 * Paint room uses. It is meant to look hand-made, because the real ones are: nobody's park is a
 * rendered landscape, it is what they drew on a Tuesday.
 *
 * ⚠️ IT IS NOT A MAP DOCUMENT. `mapDoc.ts` is the saved format, with a palette, pieces, a no-walk
 * grid and a spawn point, and reading one pulls in the store that holds a visitor's own maps. The
 * landing needs a picture and three places a creature cannot stand, so that is all this is; it
 * imports types and nothing else.
 */

/** the park's shape, width over height */
export const PARK_RATIO = 1.6

const GRASS = '#7cb86a'
const brush = (l: number, c: string, w: number, p: number[], a = 1): Stroke => ({
  t: 'brush',
  c,
  a,
  w,
  l,
  p,
})

export const SAMPLE_PARK: Drawing = {
  v: 1,
  name: 'A small park',
  ratio: PARK_RATIO,
  bg: GRASS,
  layers: ['ground', 'pond', 'rocks', 'trees', 'flowers'],
  strokes: [
    /* ground: lighter and darker patches, then a path worn across it */
    brush(0, '#8fca7a', 0.5, [0.2, 0.2, 0.36, 0.3], 0.7),
    brush(0, '#6aa85a', 0.42, [0.78, 0.86, 0.92, 0.8], 0.6),
    brush(0, '#8fca7a', 0.3, [0.62, 0.62, 0.7, 0.66], 0.6),
    brush(
      0,
      '#e6d5a2',
      0.11,
      [0, 0.8, 0.16, 0.74, 0.3, 0.78, 0.44, 0.68, 0.6, 0.56, 0.78, 0.52, 1, 0.44],
    ),
    /* pond */
    brush(1, '#5b9bf0', 0.3, [0.2, 0.3, 0.3, 0.3]),
    brush(1, '#8ec1fb', 0.2, [0.21, 0.28, 0.28, 0.28]),
    brush(1, '#dbeafe', 0.022, [0.16, 0.24, 0.21, 0.21, 0.27, 0.21]),
    /* rocks */
    brush(2, '#8b98ab', 0.13, [0.52, 0.86, 0.55, 0.86]),
    brush(2, '#b6c0cf', 0.08, [0.585, 0.89, 0.6, 0.89]),
    brush(2, '#cbd5e1', 0.03, [0.505, 0.83, 0.53, 0.82]),
    /* trees: a trunk and a crown each */
    brush(3, '#7c4a1e', 0.045, [0.7, 0.3, 0.7, 0.4]),
    brush(3, '#2f7d3b', 0.2, [0.695, 0.2, 0.705, 0.2]),
    brush(3, '#3f9a4c', 0.11, [0.68, 0.17, 0.69, 0.17]),
    brush(3, '#7c4a1e', 0.045, [0.86, 0.22, 0.86, 0.32]),
    brush(3, '#2f7d3b', 0.18, [0.855, 0.13, 0.865, 0.13]),
    brush(3, '#3f9a4c', 0.1, [0.845, 0.105, 0.85, 0.105]),
    /* flowers, because every drawn park has them */
    brush(4, '#fda4af', 0.035, [0.4, 0.5, 0.402, 0.5]),
    brush(4, '#fde047', 0.03, [0.44, 0.46, 0.442, 0.46]),
    brush(4, '#fda4af', 0.03, [0.9, 0.62, 0.902, 0.62]),
    brush(4, '#f8fafc', 0.03, [0.12, 0.6, 0.122, 0.6]),
    brush(4, '#fde047', 0.03, [0.3, 0.92, 0.302, 0.92]),
  ],
}

/**
 * Where a creature cannot stand, as circles in the park's own 0–1 space — the pond, the rocks and
 * the two trunks. `r` is a fraction of the park's HEIGHT, the same unit a stroke's width is in, so
 * a circle here is the size of the blob it stands for.
 *
 * In the real park these would be pieces marked "Solid — blocks you" and a no-walk grid; on the
 * landing they are a short list, because five things do not need a grid.
 */
export const PARK_SOLIDS: ReadonlyArray<{ x: number; y: number; r: number; name: string }> = [
  { x: 0.25, y: 0.3, r: 0.17, name: 'pond' },
  { x: 0.535, y: 0.86, r: 0.075, name: 'rocks' },
  { x: 0.7, y: 0.36, r: 0.05, name: 'tree' },
  { x: 0.86, y: 0.28, r: 0.05, name: 'tree' },
]
