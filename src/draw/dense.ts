import type { PackedDrawing, PackedGuide, PackedKept } from './strokes'

/**
 * A packed drawing with its strokes written as ONE STRING — the form the ACCOUNT keeps.
 *
 * ⚠️ WHY A SECOND FORM AT ALL. The account measures a library item as the bytes of jsonb's own
 * text, which puts a space after every comma — and a packed drawing is thousands of
 * comma-separated numbers, at about five bytes each once the database has written them out. A
 * picture nobody would call big was refused at 131,072 (three of them, found live on 9 Dec 2026).
 * A string is one value to jsonb, with nothing inside it to space: the same strokes as small
 * differences in base64 come to well under half the size (dense.test.ts holds it to that for a
 * drawn line and for noise), so the picture fits and nothing on the server has to change.
 *
 * ⚠️ FOR THE ACCOUNT'S COPY AND NOTHING ELSE. packDrawing's rows are read by OTHER people's
 * browsers — a profile block, the park, a drawing party, a backup file somebody restores next
 * year — and a browser on last week's bundle must go on reading them. A library row is only
 * ever read back by its own member, through readDrawing, which knows both.
 *
 * ⚠️ AND IT IS NOT A NEW PICTURE, only the same rows written down differently: packDense takes
 * what packDrawing made and unpackDense gives those rows back, number for number and word for
 * word, so everything that validates a drawing still does and nothing is validated twice in two
 * ways. Every document key (the name, the layers, what each part does) is carried across
 * untouched, including ones that do not exist yet.
 *
 * ⚠️ A READER THAT DOES NOT KNOW IT MUST GET NOTHING, NOT NONSENSE. There is no `s` and no
 * `strokes` here on purpose: readDrawing in a tab left open on an older bundle answers null and
 * adopts nothing. A newer row LAYOUT under the old key would have been read as version 2 and
 * drawn as garbage, then pushed back over the real picture by the next edit there.
 *
 * The string, stroke after stroke, every number a varint (seven bits a byte, low first):
 *   tool · colour (0 none, 1 rainbow, 2+ an index into `c`) · alpha% · width‰ · segments · echoes
 *   · layer · frame + 1 (0 = every frame) · count × 2 + (1 if it has words)
 *   then `count` numbers, each the zigzag of its difference from the number TWO back — the last x
 *   for an x, the last y for a y — which is what makes a line of small steps small.
 * Colours and words stay outside it as plain JSON: they are text, base64 would grow them by a
 * third, and a colour keeps the letter case it was saved with.
 */
type DenseRows = {
  /** every stroke's numbers — see the layout above */
  z: string
  /** the colours used, hash-less, in the order first met */
  c?: string[]
  /** the words of the strokes that have any, in stroke order */
  x?: string[]
}

/**
 * ⚠️ THE GUIDE LAYERS KEEP THEIR OWN STRING, COLOURS AND WORDS, inside `g`. Written into the
 * drawing's lists instead, a copy of the site that does not know what a guide is would find
 * strokes and words it could not account for — and the first word of a sketch would come out as
 * the first word of the picture.
 */
export type DenseGuide = Omit<PackedGuide, 's'> & DenseRows

export type DenseDrawing = Omit<PackedDrawing, 'v' | 's'> &
  DenseRows & {
    v: 6
    g?: DenseGuide
  }

/** far past anything a drawing holds (coordinates are ±1500); keeps every difference in 32 bits */
const LIMIT = 2 ** 29

const whole = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n > -LIMIT && n < LIMIT

const toBase64 = (bytes: number[]): string => {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.slice(i, i + 0x8000))
  return btoa(bin)
}

/** Rows as one string, with `fixed` numbers in front of the points — or null for rows this cannot
    write exactly. */
function packRows(rows: unknown[][], fixed: number): DenseRows | null {
  const bytes: number[] = []
  const put = (n: number) => {
    while (n > 127) {
      bytes.push((n & 127) | 128)
      n = Math.floor(n / 128)
    }
    bytes.push(n)
  }
  const colours: string[] = []
  const place = new Map<string, number>()
  const words: string[] = []

  for (const row of rows) {
    const tail = row[row.length - 1]
    const said = row.length > fixed && typeof tail === 'string' ? tail : undefined
    const points = row.slice(fixed, said === undefined ? row.length : -1)
    const frame = fixed > 7 ? row[7] : -1
    const head = [row[0], row[2], row[3], row[4], row[5], fixed > 6 ? row[6] : 0]
    if (!head.every((n) => whole(n) && n >= 0) || !whole(frame) || frame < -1) return null
    if (!points.every(whole)) return null

    const c = row[1]
    let colour: number
    if (c === 0 || c === 1) colour = c
    else if (typeof c === 'string') {
      let at = place.get(c)
      if (at === undefined) {
        at = colours.length
        colours.push(c)
        place.set(c, at)
      }
      colour = at + 2
    } else return null

    put(head[0] as number)
    put(colour)
    for (const n of head.slice(1)) put(n as number)
    put(frame + 1)
    put(points.length * 2 + (said === undefined ? 0 : 1))
    for (let i = 0; i < points.length; i++) {
      const d = (points[i] as number) - (i > 1 ? (points[i - 2] as number) : 0)
      put(d < 0 ? -d * 2 - 1 : d * 2)
    }
    if (said !== undefined) words.push(said)
  }

  return {
    ...(colours.length ? { c: colours } : {}),
    ...(words.length ? { x: words } : {}),
    z: toBase64(bytes),
  }
}

/**
 * The account's form of a packed drawing.
 *
 * ⚠️ TOTAL: anything it cannot write exactly is handed back as it came. A drawing that went
 * through readDrawing is all whole numbers and always fits this form — but packDrawing does not
 * clamp, and a row holding a fraction or a NaN must not be rounded into a different picture
 * here. The plain form is still a valid body; it is only bigger.
 */
export function packDense(p: PackedKept): DenseDrawing | PackedKept {
  const rows = packRows(p.s, p.v === 5 ? 8 : 6)
  /* the guide's rows are the long ones whatever the document's version says — see PackedGuide */
  const guide = p.g && packRows(p.g.s, 8)
  if (!rows || guide === null) return p
  const doc: Record<string, unknown> = { ...p }
  delete doc.s
  if (p.g && guide) {
    const kept: Record<string, unknown> = { ...p.g }
    delete kept.s
    doc.g = { ...kept, ...guide }
  }
  return { ...(doc as Omit<DenseDrawing, 'v' | 'z' | 'c' | 'x'>), v: 6, ...rows }
}

/**
 * The rows packDense was given, as a version-5 packed drawing, or null.
 *
 * ⚠️ NULL FOR ANYTHING THAT DOES NOT ADD UP — a string that is not base64, a number that runs
 * off the end, a colour or a word the lists do not hold. Never a partial picture: a row off the
 * network that read as half a drawing would be adopted as the whole of it under that name.
 *
 * ⚠️ AND A GUIDE THAT DOES NOT ADD UP TAKES THE WHOLE ANSWER WITH IT, for the same reason. The
 * picture would read perfectly well without it, and then the next save would put that back over
 * the copy that still had the sketch.
 */
export function unpackDense(o: Record<string, unknown>): Record<string, unknown> | null {
  const rows = unpackRows(o)
  if (!rows) return null
  const doc: Record<string, unknown> = { ...o }
  delete doc.z
  delete doc.c
  delete doc.x
  if ('g' in o) {
    const g = o.g
    if (!g || typeof g !== 'object' || Array.isArray(g)) return null
    const kept: Record<string, unknown> = { ...g }
    const read = unpackRows(kept)
    /* every word has a stroke that says it, or a stroke has gone missing off the end */
    if (!read || read.said !== (Array.isArray(kept.x) ? kept.x.length : 0)) return null
    delete kept.z
    delete kept.c
    delete kept.x
    doc.g = { ...kept, s: read.rows }
  }
  return { ...doc, v: 5, s: rows.rows }
}

/** The string back as rows, and how many of its words were used. */
function unpackRows(o: Record<string, unknown>): { rows: unknown[][]; said: number } | null {
  if (typeof o.z !== 'string') return null
  let bin: string
  try {
    bin = atob(o.z)
  } catch {
    return null
  }
  const colours = Array.isArray(o.c) ? o.c : []
  const words = Array.isArray(o.x) ? o.x : []
  let at = 0
  let word = 0
  let bad = false
  const take = (): number => {
    let n = 0
    for (let scale = 1; ; scale *= 128) {
      if (at >= bin.length || scale > 2 ** 28) {
        bad = true
        return 0
      }
      const b = bin.charCodeAt(at++)
      n += (b & 127) * scale
      if (b < 128) return n
    }
  }

  const rows: unknown[][] = []
  while (at < bin.length) {
    const tool = take()
    const colour = take()
    const row: unknown[] = [tool, colour, take(), take(), take(), take(), take(), take() - 1]
    const n = take()
    if (bad) return null
    if (colour > 1) {
      const c = colours[colour - 2]
      if (typeof c !== 'string') return null
      row[1] = c
    }
    for (let i = 0; i < Math.floor(n / 2); i++) {
      const u = take()
      /* ⚠️ HERE, NOT AFTER THE LOOP: a count is only a number somebody wrote, and twenty bytes
         can claim seventeen billion points. Stopping at the first one that is not there means
         the work is bounded by the bytes that arrived, never by what they say. */
      if (bad) return null
      const d = u % 2 ? -(u + 1) / 2 : u / 2
      row.push(d + (i > 1 ? (row[8 + i - 2] as number) : 0))
    }
    if (n % 2) {
      const said = words[word++]
      if (typeof said !== 'string') return null
      row.push(said)
    }
    rows.push(row)
  }
  return { rows, said: word }
}
