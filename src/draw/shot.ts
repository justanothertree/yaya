import { fitsAccount } from '../library/kept'
import {
  MAX_NAME,
  MAX_POINTS,
  MAX_STROKES,
  packDrawing,
  packForAccount,
  readDrawing,
  trailCost,
  type Drawing,
  type Tool,
} from './strokes'

/**
 * A drawing as a file you can send somebody, and open here again.
 *
 * ⚠️ EVERYTHING THAT COMES IN IS SOMEBODY ELSE'S. A file can have been written by an older copy of
 * this site, a newer one, a person with a text editor, or somebody who would like your browser to
 * stop answering.
 *
 * ⚠️ AND IT OPENS WHOLE OR NOT AT ALL. The reader everything else goes through (readDrawing) is
 * built to be forgiving: it drops a stroke it cannot read and pulls a number back into range, which
 * is right for your own gallery and wrong here. A friend's walk that opens with a leg missing looks
 * like a walk they drew with a leg missing.
 *
 * ⚠️ SO THE CHECK IS THE ROUND TRIP ITSELF. What was read is written back out and compared with what
 * was in the file; if anything at all was dropped, clamped or not understood, the two differ. There
 * is no second list of rules here to fall behind the first — see packDrawing, which is the only
 * place that says what a drawing may contain.
 */

export const SHOT_V = 1
/** The most a file may weigh. Anything the account would keep comes to well under this. */
export const SHOT_FILE_BYTES = 1048576
/**
 * How much painting a file may ask for.
 *
 * ⚠️ A SMALL FILE CAN BE A LOT OF WORK. A fill floods the whole paper every time the page is
 * repainted, so four thousand fills is about 60 KB and a tab that never comes back. And one line at
 * twelve-fold symmetry with an echo is twenty-four lines: twelve, and twelve more to lay its trail. It
 * is seventy-two with five echoes where its twelve stand apart, because each is then drawn again for
 * every copy (see drawnAgain in strokes.ts).
 *
 * ⚠️ COUNTED IN PIECES DRAWN, NOT IN POINTS. Counted in points this could never say no: the most
 * points the account keeps, times the most times any was drawn, came to less than the limit was, so
 * the size always answered first. And a point is not one piece. Every point of a Comet draws a tail
 * of ten lines, so a file the size of a photograph's thumbnail asked for thirty-nine million of them
 * and opened.
 *
 * ⚠️ AND A COMET COSTS WHAT IT CROSSES AS WELL. Each of those ten lines reaches back over the last ten
 * points, so points set far apart are few pieces and long ones: a Comet of twenty-five points was
 * fifteen times slower than the count said. See COMET_REACH.
 *
 * ⚠️ AND A STAMPED TRAIL COSTS THE CANVAS IT COVERS, HOWEVER FEW POINTS IT HAS (see paintTrail in
 * strokes.ts). Two points from corner to corner are next to nothing to draw, and are most of a page to
 * lay and to stamp again for each copy. See TRAIL_STAMP.
 *
 * ⚠️ TIMED, NOT GUESSED (26 Dec 2026, on a desktop with a good graphics card). The heaviest page
 * that is let through paints in two to eight seconds there with most tools, and about fifteen with
 * the widest Ember, Fur or Vine; a phone will be slower. It was two million, from reading alone, and
 * twenty thousand pieces of Comet had already taken two seconds.
 *
 * ⚠️ THE ONES WITH AN ECHO WERE TIMED AGAIN when trails came to be stamped (30 Dec 2026, the same
 * desktop): about eight seconds at most. With no graphics card stamping adds about eleven seconds at
 * most, and the slowest page, four thousand of the widest Rainbow Marker lines, takes a minute and a
 * half. It did before as well: that is the lines and not the echo.
 */
export const SHOT_FILLS = 300
export const SHOT_WORK = 600000
/** what a Comet costs, in pieces, for every time it goes the width of the page */
export const COMET_REACH = 400
/**
 * What stamping an echo's trail costs, in pieces, for every page of canvas it covers. Clearing that
 * canvas and laying the trail on it comes to about four stamps more. Measured with no graphics card,
 * where it costs the most.
 */
export const TRAIL_STAMP = 60
/**
 * How many pieces one point of each tool draws, where it is more than one.
 *
 * ⚠️ WRITTEN DOWN HERE AND COUNTED IN THE TEST, by painting every tool there is and counting what it
 * asks the canvas for. A tool that starts drawing more, or a new one that does, fails there.
 */
export const PIECES: Partial<Record<Tool, number>> = {
  spray: 5,
  ember: 24,
  vine: 6,
  comet: 11,
  crayon: 3,
  neon: 29,
  drip: 2,
  fur: 2,
}

const NOT_ONE = 'That is not a shot file.'
const NEWER = 'That shot was made by a newer copy of this site. Reload the page and try again.'
const TOO_BIG = 'That file is too big for a shot.'
const DAMAGED = 'That shot file is damaged, so nothing was opened.'
const HEAVY = 'That shot is too heavy to open here.'

type Bag = Record<string, unknown>
const bag = (v: unknown): v is Bag => !!v && typeof v === 'object' && !Array.isArray(v)

/** Whether two things JSON can hold are the same, whatever order their keys are in. */
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a))
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]))
  if (!bag(a)) return a === b
  if (!bag(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]))
  )
}

/** how far a line goes, in pages */
function lengthOf(p: number[]): number {
  let far = 0
  for (let i = 2; i + 1 < p.length; i += 2) far += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])
  return far
}

/** Whether painting it would be more than a page should be asked for — see SHOT_WORK. */
const heavy = (d: Drawing): boolean => {
  let fills = 0
  let work = 0
  for (const s of d.strokes) {
    if (s.t === 'fill') fills++
    const once =
      (s.p.length / 2) * (PIECES[s.t] ?? 1) + (s.t === 'comet' ? COMET_REACH * lengthOf(s.p) : 0)
    /* a stamped trail is the stroke drawn once more, however many copies are stamped from it */
    const { laid, area } = trailCost(s, 1000 * d.ratio, 1000)
    work += once * (Math.max(1, s.k ?? 0) + laid) + TRAIL_STAMP * (4 + (s.e ?? 0)) * area
  }
  return fills > SHOT_FILLS || work > SHOT_WORK
}

/**
 * The drawing in a shot file, or one sentence saying why nothing was opened.
 *
 * ⚠️ CHEAPEST QUESTIONS FIRST, AND THE SIZE BEFORE ALL OF THEM: parsing is the first thing that can
 * be made expensive.
 */
export function readShot(text: string): Drawing | { why: string } {
  if (text.length > SHOT_FILE_BYTES) return { why: TOO_BIG }
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    return { why: NOT_ONE }
  }
  if (!bag(file) || file.what !== 'yaya-shot') return { why: NOT_ONE }
  if (typeof file.v === 'number' && Number.isInteger(file.v) && file.v > SHOT_V)
    return { why: NEWER }
  if (file.v !== SHOT_V) return { why: NOT_ONE }
  const said = file.drawing
  if (!same(Object.keys(file).sort(), ['drawing', 'v', 'what']) || !bag(said))
    return { why: DAMAGED }
  /* the form anybody's copy can read, not the account's own */
  if (said.v !== 4 && said.v !== 5) return { why: DAMAGED }
  const rows = said.s
  /* a row is at most eight numbers about the line, its points, and its words */
  const longest = 8 + MAX_POINTS * 2 + 1
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_STROKES) return { why: DAMAGED }
  if (!rows.every((r) => Array.isArray(r) && r.length <= longest)) return { why: DAMAGED }

  const d = readDrawing(said)
  if (!d || !same(packDrawing(d), said)) return { why: DAMAGED }
  if (heavy(d)) return { why: HEAVY }
  /* over this, it would open and then never be kept */
  if (!fitsAccount(packForAccount(d))) return { why: TOO_BIG }
  return d
}

/**
 * The same, for a file somebody has just chosen.
 *
 * ⚠️ ITS SIZE BEFORE ITS TEXT. Anything can be chosen, and reading four gigabytes of video into a
 * string to find out that it is not a drawing is a tab that dies before it can say so.
 */
export async function readShotFile(file: Blob): Promise<Drawing | { why: string }> {
  if (file.size > SHOT_FILE_BYTES) return { why: TOO_BIG }
  try {
    return readShot(await file.text())
  } catch {
    /* moved or deleted between being chosen and being read */
    return { why: NOT_ONE }
  }
}

/**
 * The drawing as the text of a shot file, or one sentence saying why it cannot be one.
 *
 * ⚠️ IT ASKS THE READER ABOUT ITS OWN WORK BEFORE HANDING IT OVER. A file this site would refuse to
 * open is worse than no file: it is found out later, by somebody else, when the drawing may be gone.
 *
 * ⚠️ NO GUIDE LAYERS, because packDrawing never writes one.
 */
export function packShot(d: Drawing): { text: string } | { why: string } {
  /* through the reader once first, so what is written is what is left after its rounding */
  const settled = readDrawing(packDrawing(d))
  if (!settled?.strokes.length) return { why: 'There is nothing drawn to save.' }
  const text = JSON.stringify({ what: 'yaya-shot', v: SHOT_V, drawing: packDrawing(settled) })
  const back = readShot(text)
  if (!('why' in back)) return { text }
  return {
    why:
      back.why === HEAVY
        ? 'This drawing is too heavy for a shot file.'
        : 'This drawing is too big for a shot file.',
  }
}

/**
 * A name nothing of yours has already, so keeping what you were sent cannot replace your own.
 *
 * ⚠️ WHATEVER THE CAPITALS, because the gallery is: keeping "Walk" replaces "walk". A friend's shot
 * called walk would otherwise take the place of yours the moment you pressed Keep.
 *
 * ⚠️ AND IT IS THE NAME THE GALLERY WOULD WRITE DOWN: cut and trimmed the way readDrawing does it.
 * A name that changes on the way in was never checked: a blank one could come back as " 2", which is
 * kept as "2" over a picture called that, and a long one cut at sixty can land on one already here.
 *
 * ⚠️ A BLANK ONE IS "Shot", NOT "" OR "Untitled". Left blank it is kept as "Untitled", over any
 * other picture called that, and the room reads "Untitled" as having no name at all.
 */
export function freeName(name: string, taken: string[], most = MAX_NAME): string {
  const has = new Set(taken.map((t) => t.trim().toLowerCase()))
  const said = name.slice(0, most).trim() || 'Shot'
  if (!has.has(said.toLowerCase())) return said
  for (let n = 2; ; n++) {
    const tail = ` ${n}`
    const next = said.slice(0, most - tail.length).trim() + tail
    if (!has.has(next.toLowerCase())) return next
  }
}
