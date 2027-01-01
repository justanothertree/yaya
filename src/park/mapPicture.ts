import {
  loopFrames,
  packDrawing,
  paintDrawing,
  simplifyDrawing,
  THIN_LADDER,
  type Drawing,
  type PackedDrawing,
  type Stroke,
} from '../draw/strokes'
import { packPieces, readMapDoc, type MapDoc } from './mapDoc'

/**
 * A park map as a PICTURE of itself, for somebody's page.
 *
 * ⚠️ THE STAMPS TRAVEL, NOT A FLAT COPY OF THEM. One drawing with every stamp pressed into it would
 * have been less code and a different picture: an eraser stroke takes away whatever is under it, so
 * a stamp's own eraser would cut the grass, and a fill floods the page it is on. So each stamp is
 * painted on a small canvas of its own and laid down whole, which is what the map maker and the
 * park both do.
 *
 * ⚠️ AND ONLY WHAT CAN BE SEEN. A page can be shown to anybody, and a map holds more than its
 * picture: a door names another of your maps, a drawing in the palette has a name you gave it, and
 * there is the no-walk grid and the place you start. None of that is drawn, so none of it is sent.
 */

/**
 * How hard to thin a map, in order: distances across the whole map.
 *
 * ⚠️ IT STARTS FINER THAN A DRAWING'S LADDER, because a map is looked at closer. On a full-width
 * block the ladder's first rung is a wobble of two and a half pixels, and one of those round a tree
 * forty pixels wide made a leafy top a pentagon (seen beside the map maker, 30 Dec 2026). This is
 * under a pixel there, and a plain map still takes a few hundredths of the block.
 */
const LADDER = [0.0008, ...THIN_LADDER]
/** the roughest a stamp is ever thinned, across its own paper */
const ROUGHEST = THIN_LADDER[THIN_LADDER.length - 1]

/**
 * How big one stamp's own canvas may be, in pixels. The least is the size the map maker draws every
 * stamp at, so a small one is shrunk from a good picture rather than drawn tiny; the most is so that
 * one stamp as wide as the map is not a canvas as wide as the screen, 24 times over.
 */
const BAKE = { least: 192, most: 1024 }

const isOn = (f: number) => (s: Stroke) => s.f === undefined || s.f === f

/**
 * Which frame a stamp is shown by, or undefined when there is nothing on it to see.
 *
 * ⚠️ THE FIRST FRAME THAT HAS SOMETHING ON IT, not the first frame. The map maker plays an animated
 * stamp, so one that starts on an empty frame is still a thing you can see there.
 */
function frameOf(d: Drawing): number | undefined {
  const loop = loopFrames(d)
  return (loop.length > 1 ? loop : [0]).find((f) => d.strokes.some(isOn(f)))
}

/** The one still picture of a stamp, or null when there is nothing on it. */
function still(d: Drawing): Drawing | null {
  const f = frameOf(d)
  if (f === undefined) return null
  const strokes = d.strokes.filter(isOn(f)).map((s) => ({ ...s, f: undefined }))
  return { v: 1, name: '', ratio: d.ratio, bg: null, strokes }
}

/** the widest each drawing is stamped, by its place in the palette, in fractions of the map */
function widest(doc: MapDoc): Map<number, number> {
  const out = new Map<number, number>()
  for (const p of doc.pieces) out.set(p.art, Math.max(out.get(p.art) ?? 0, p.wide))
  return out
}

/** a map as a page keeps it: readMapDoc takes it back, with no doors, no start and no no-walk grid */
export type MapPicture = {
  v: 1
  name: string
  palette: PackedDrawing[]
  pieces: number[][]
  ground: PackedDrawing | null
}

function pack(doc: MapDoc, tol: number): MapPicture {
  const palette: PackedDrawing[] = []
  const seat = new Map<number, number>()
  for (const [i, wide] of widest(doc)) {
    const art = doc.palette[i] && still(doc.palette[i])
    /* ⚠️ LEFT OUT HERE, AND THE REST RENUMBERED. readMapDoc drops a drawing with nothing on it, and
       every later one then moves up a place — so a map sent with an empty one in it comes back with
       its trees where its rocks were. */
    if (!art) continue
    /* ⚠️ `tol` is a distance across the MAP, and a stamp's points are fractions of the stamp. A rock
       a twentieth of the map wide can be thinned twenty times harder for the same wobble on the
       page, and that is most of what makes a map full of creatures fit in a block. */
    seat.set(i, palette.length)
    palette.push(packDrawing(simplifyDrawing(art, Math.min(ROUGHEST, tol / wide))))
  }
  const ground = doc.ground && still(doc.ground)
  return {
    v: 1,
    name: doc.name,
    palette,
    /* ⚠️ WHICH, WHERE AND HOW WIDE, and no more. What a stamp is made of, how high it stands and
       whether it is alive are the park's business, and readMapDoc takes a missing one as flat. Two
       numbers fewer on each is 12,000 characters on a map brushed full of grass: thinning cannot
       touch this list, and with all six such a map was refused (30 Dec 2026). */
    pieces: packPieces(
      doc.pieces.flatMap((p) => {
        const art = seat.get(p.art)
        return art === undefined ? [] : [{ ...p, art }]
      }),
    ).map((p) => p.slice(0, 4)),
    ground: ground && packDrawing(simplifyDrawing(ground, tol)),
  }
}

/** The copy that goes on a page, thinned only as hard as it has to be — or null when nothing fits. */
export function mapForPage(doc: MapDoc, fits: (p: MapPicture) => boolean): MapPicture | null {
  for (const tol of LADDER) {
    const p = pack(doc, tol)
    if (fits(p)) return p
  }
  return null
}

/**
 * Whether there is anything to look at. A map can be a no-walk grid and nothing else.
 *
 * ⚠️ OR STAMPS WITH NOTHING ON THE FRAME THAT SHOWS, which cannot be seen in the map maker either.
 * Counted as a picture, a map of only those went on a page as something nobody could see, name or
 * take off again.
 */
export const hasPicture = (doc: MapDoc) =>
  [doc.ground, ...[...widest(doc).keys()].map((i) => doc.palette[i])].some(
    (d) => !!d && frameOf(d) !== undefined,
  )

/** One read back off a page, which is somebody else's data: readMapDoc is what decides. */
export function readMapPicture(v: unknown): MapDoc | null {
  const doc = readMapDoc(v)
  return doc && hasPicture(doc) ? doc : null
}

/**
 * Draw it, `w` by `h` in the canvas's own pixels: the ground, then every stamp in the order it was
 * put down.
 *
 * ⚠️ EACH STAMP KEEPS ITS OWN SHAPE, as in the map maker — not the square the park draws it in
 * (docs/OPEN-DECISIONS.md, 53j).
 */
export function paintMap(ctx: CanvasRenderingContext2D, doc: MapDoc, w: number, h: number) {
  if (doc.ground) paintDrawing(ctx, doc.ground, w, h)
  else ctx.clearRect(0, 0, w, h)
  const wide = widest(doc)
  const baked = new Map<number, HTMLCanvasElement>()
  for (const p of doc.pieces) {
    const { ratio } = doc.palette[p.art]
    let pic = baked.get(p.art)
    if (!pic) {
      const want = Math.max(BAKE.least, (wide.get(p.art) ?? 0) * w)
      const k = Math.min(1, BAKE.most / Math.max(want, want / ratio))
      pic = document.createElement('canvas')
      pic.width = Math.max(1, Math.round(want * k))
      pic.height = Math.max(1, Math.round((want * k) / ratio))
      const c = pic.getContext('2d')
      if (c) paintDrawing(c, doc.palette[p.art], pic.width, pic.height)
      baked.set(p.art, pic)
    }
    const mw = p.wide * w
    const mh = mw / ratio
    ctx.drawImage(pic, p.at.x * w - mw / 2, p.at.y * h - mh / 2, mw, mh)
  }
}
