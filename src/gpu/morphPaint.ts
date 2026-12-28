/**
 * A frame of the morph on a 2D canvas, drawn on the CPU: the filmstrip's thumbnails, the export's
 * sheet cells and its GIF frames are all `paintFrame`, so a frame is the same picture wherever the
 * CPU draws it, at whatever size.
 *
 * ⚠️ IT IS NOT THE STAGE. The stage is drawn by morph.wgsl on the GPU — capsules with a max blend
 * for Glide, a texture-sampled field with a glow for Melt — and this is the same morph worked out
 * by the same sums (`frameAt`, `meltFrame`) and drawn by Canvas 2D: the shapes, the timing and the
 * tints agree, the anti-aliasing and the stage's look do not — this is plain ink whichever look
 * the stage is in (morphLook.ts). It exists so the filmstrip and the export work where there is no
 * WebGPU at all, and so neither has to read pixels back from a GPU.
 */
import { SEGMENT_FLOATS, frameAt, meltFrame, meltLayers, type Pair, type Style } from './morph'

/** the stage's own dark (lab.css), which the pads, the thumbnails and the exports share */
export const DARK = '#05050d'
const DARK_RGB = [5, 5, 13] as const

/** one step's two melt fields, A's end and B's, each `size` × `size` */
export type Fields = readonly [Float32Array, Float32Array]

/** a glide frame: frameAt, the same mix the vertex shader makes, as round-ended segments */
export function paintGlide(
  ctx: CanvasRenderingContext2D,
  pair: Pair,
  t: number,
  size: number,
  ink: string,
) {
  const seg = frameAt(pair, t)
  const half = size / 2
  ctx.strokeStyle = ink
  ctx.lineCap = 'round'
  for (let i = 0; i < pair.n; i++) {
    const o = i * SEGMENT_FLOATS
    const a = seg[o + 5]
    if (a <= 0) continue
    ctx.globalAlpha = a
    ctx.lineWidth = Math.max(1, 2 * seg[o + 4] * half)
    ctx.beginPath()
    ctx.moveTo(half + seg[o] * half, half + seg[o + 1] * half)
    ctx.lineTo(half + seg[o + 2] * half, half + seg[o + 3] * half)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

/**
 * A melt frame: meltFrame over the two fields, inked below zero with a pixel of softening — the
 * fragment shader's sum, without its glow. One texel is one pixel, so it is as sharp as its fields
 * are fine: the filmstrip's are 64 a side, the export's the size of what it makes.
 */
export function paintMelt(
  ctx: CanvasRenderingContext2D,
  fields: Fields,
  pair: Pair,
  t: number,
  ink: string,
) {
  const n = Math.round(Math.sqrt(fields[0].length))
  const d = meltFrame(fields[0], fields[1], t, pair.bulge)
  const lit = Math.max(0, Math.min(1, pair.inkA * (1 - t) + pair.inkB * t))
  const rgb = (ink.match(/\d+/g) ?? []).map(Number)
  const texel = 2 / n
  const img = ctx.createImageData(n, n)
  for (let k = 0; k < n * n; k++) {
    const a = Math.max(0, Math.min(1, 0.5 - d[k] / texel)) * lit
    for (let c = 0; c < 3; c++) img.data[k * 4 + c] = DARK_RGB[c] + (rgb[c] - DARK_RGB[c]) * a
    img.data[k * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
}

/** what one frame shows: its step's pair, how far through it, the style, the melt fields (null
 *  for Glide, or for a step with nothing to melt) and the ink */
export type FrameArt = {
  pair: Pair | undefined
  t: number
  style: Style
  fields: Fields | null
  colour: string
}

/**
 * The whole frame on a `size` × `size` canvas: the stage's dark, then the morph at that point.
 * ⚠️ MELT NEEDS FIELDS OF THIS SIZE — paintMelt puts one texel per pixel — and with none it draws
 * the glide, as the filmstrip always has for a step whose ends are both empty.
 */
export function paintFrame(ctx: CanvasRenderingContext2D, size: number, f: FrameArt) {
  ctx.fillStyle = DARK
  ctx.fillRect(0, 0, size, size)
  if (!f.pair || f.pair.n === 0) return
  if (f.style === 'melt' && f.fields) paintMelt(ctx, f.fields, f.pair, f.t, f.colour)
  else paintGlide(ctx, f.pair, f.t, size, f.colour)
}

/**
 * Drawing j's own points, as its melt field is worked out from: the A side of the step it starts,
 * or the B side of the last step for the last drawing — or null for an empty pad, which lends no
 * field (its end of a step melts from the neighbour's, `meltLayers`).
 */
export function meltSource(pairs: readonly Pair[], j: number): Float32Array | null {
  if (j < pairs.length) return pairs[j].inkA ? pairs[j].a : null
  const last = pairs[j - 1]
  return last?.inkB ? last.b : null
}

/* a step's two fields as one object, so a thumbnail sees the same pair of fields for as long as
   both drawings stand and keeps the picture it has */
const fieldPairs = new WeakMap<Float32Array, WeakMap<Float32Array, Fields>>()
function fieldsOf(a: Float32Array, b: Float32Array): Fields {
  let row = fieldPairs.get(a)
  if (!row) fieldPairs.set(a, (row = new WeakMap()))
  let both = row.get(b)
  if (!both) row.set(b, (both = [a, b] as const))
  return both
}

/** each step's two fields from each drawing's own (`own[j]`, null for an empty pad), by
 *  meltLayers — null for a step with both ends empty */
export function stepFields(
  own: readonly (Float32Array | null)[],
  pairs: readonly Pair[],
): (Fields | null)[] {
  return pairs.map((p, s) => {
    const [la, lb] = meltLayers(p, s)
    const fa = own[la]
    const fb = own[lb]
    return fa && fb ? fieldsOf(fa, fb) : null
  })
}
