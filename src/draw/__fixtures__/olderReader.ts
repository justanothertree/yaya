import type { Drawing, Stroke, Tool } from '../strokes'

/**
 * How a drawing was read on 25 December 2026, before holds and guide layers — kept as it was.
 *
 * ⚠️ NOT THE CODE, AND IT MUST NEVER BE "BROUGHT UP TO DATE". Somebody always has last week's copy
 * of the site open: a tab nobody closed, a phone with the app installed. This is that copy. A
 * picture saved with a new field in it is handed to this and has to come out as the same picture
 * without the field — not as nothing, and not with a sketch drawn into it as ink. Lifted whole from
 * strokes.ts and dense.ts with the comments left behind; the reasons are still in those files.
 */
const NONE = 'none'
const RAINBOW = 'rainbow'
const MAX_STROKES = 4000
const MAX_POINTS = 2000
const MAX_NAME = 60
const MAX_LAYERS = 24
const MAX_FRAMES = 60
const SYMMETRIES = [0, 2, 4, 6, 8, 12]
const ECHOES = [0, 1, 2, 3, 5]
const TOOL_ORDER: Tool[] = [
  'brush',
  'eraser',
  'line',
  'rect',
  'ellipse',
  'fill',
  'spray',
  'ember',
  'vine',
  'comet',
  'marker',
  'nib',
  'pencil',
  'star',
  'arrow',
  'crayon',
  'neon',
  'triangle',
  'text',
  'drip',
  'fur',
]
const TOOL_IDS = new Set<string>(TOOL_ORDER)

const HEX = /^#[0-9a-f]{6}$/i

const colour = (v: unknown, fallback = '#000000') =>
  v === NONE || v === RAINBOW ? v : typeof v === 'string' && HEX.test(v) ? v : fallback

const num = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d

export function readAsBefore(v: unknown): Drawing | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.v === 6 && typeof o.z === 'string') {
    const rows = unpackDense(o)
    return rows ? unpack(rows) : null
  }
  if (o.v === 2 || Array.isArray(o.s)) return unpack(o)
  if (!Array.isArray(o.strokes)) return null
  const strokes: Stroke[] = []
  for (const raw of o.strokes.slice(0, MAX_STROKES)) {
    const s = readStroke(raw)
    if (s) strokes.push(s)
  }
  return {
    v: 1,
    name: typeof o.name === 'string' ? o.name.slice(0, MAX_NAME).trim() || 'Untitled' : 'Untitled',
    ratio: num(o.ratio, 0.2, 5, 1.5),
    bg: typeof o.bg === 'string' && HEX.test(o.bg) ? o.bg : null,
    layers: Array.isArray(o.layers)
      ? o.layers.slice(0, MAX_LAYERS).map((n) => (typeof n === 'string' ? n.slice(0, 24) : ''))
      : undefined,
    fps: typeof o.fps === 'number' && o.fps >= 1 && o.fps <= 24 ? Math.round(o.fps) : undefined,
    hits: smallMap(o.hits, 16),
    acts: smallMap(o.acts, MAX_LAYERS),
    poses: smallMap(o.poses, MAX_FRAMES),
    spells: smallMap(o.spells, MAX_LAYERS),
    strokes,
  }
}

function smallMap(v: unknown, most: number): Record<string, string> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const out: Record<string, string> = {}
  let n = 0
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (n >= most) break
    if (typeof k !== 'string' || typeof val !== 'string') continue
    const key = k.slice(0, 20).trim()
    const shape = val.slice(0, 12).trim()
    if (!key || !shape) continue
    out[key] = shape
    n++
  }
  return n ? out : undefined
}

const segments = (v: unknown): number => (typeof v === 'number' && SYMMETRIES.includes(v) ? v : 0)

const echoes = (v: unknown): number => (typeof v === 'number' && ECHOES.includes(v) ? v : 0)

const slot = (v: unknown, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0
    ? Math.min(max - 1, Math.floor(v))
    : undefined

function readStroke(raw: unknown): Stroke | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.t !== 'string' || !TOOL_IDS.has(o.t)) return null
  if (!Array.isArray(o.p) || o.p.length < 2) return null
  const p: number[] = []
  for (const n of o.p.slice(0, MAX_POINTS * 2)) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return null
    p.push(Math.max(-0.5, Math.min(1.5, n)))
  }
  if (p.length % 2) p.pop()
  if (p.length < 2) return null
  let words = ''
  if (typeof o.x === 'string')
    for (const ch of o.x.slice(0, 240)) {
      const n = ch.codePointAt(0) ?? 0
      words += n === 10 ? '\n' : n < 32 || n === 127 ? ' ' : ch
    }
  words = words
    .split('\n')
    .slice(0, 12)
    .map((l) => l.trimEnd())
    .join('\n')
    .trim()
  return {
    t: o.t as Tool,
    c: colour(o.c),
    ...(words ? { x: words } : {}),
    a: num(o.a, 0.02, 1, 1),
    w: num(o.w, 0.0015, 0.25, 0.01),
    k: segments(o.k),
    e: echoes(o.e),
    l: slot(o.l, MAX_LAYERS),
    f: slot(o.f, MAX_FRAMES),
    p,
  }
}

function unpack(v: Record<string, unknown>): Drawing | null {
  if (!Array.isArray(v.s)) return null
  const FIXED: Record<number, number> = { 2: 4, 3: 5, 4: 6, 5: 8 }
  const fixed = FIXED[typeof v.v === 'number' ? v.v : 2] ?? 4
  const strokes: unknown[] = []
  for (const row of v.s.slice(0, MAX_STROKES)) {
    if (!Array.isArray(row) || row.length < 5) continue
    const [ti, c, a, w] = row as [number, string | 0 | 1, number, number]
    const k = fixed > 4 ? (row[4] as number) : 0
    const e = fixed > 5 ? (row[5] as number) : 0
    const l = fixed > 6 ? (row[6] as number) : 0
    const fr = fixed > 7 ? (row[7] as number) : -1
    const tail = row[row.length - 1]
    const words = typeof tail === 'string' && row.length > fixed + 2 ? tail : undefined
    const pts = row.slice(fixed) as number[]
    strokes.push({
      t: TOOL_ORDER[typeof ti === 'number' ? ti : 0] ?? 'brush',
      c: c === 0 ? NONE : c === 1 ? RAINBOW : typeof c === 'string' ? `#${c}` : '#000000',
      a: typeof a === 'number' ? a / 100 : 1,
      w: typeof w === 'number' ? w / 1000 : 0.01,
      k,
      e,
      l,
      f: typeof fr === 'number' && fr >= 0 ? fr : undefined,
      x: words,
      p: pts.filter((n) => typeof n === 'number').map((n) => n / 1000),
    })
  }
  return readAsBefore({
    name: v.n,
    ratio: v.r,
    bg: typeof v.b === 'string' ? `#${v.b}` : null,
    layers: Array.isArray(v.l) ? v.l : undefined,
    fps: typeof v.fp === 'number' ? v.fp : undefined,
    hits: v.h,
    acts: v.ac,
    poses: v.po,
    spells: v.sp,
    strokes,
  })
}

function unpackDense(o: Record<string, unknown>): Record<string, unknown> | null {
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
  const doc: Record<string, unknown> = { ...o }
  delete doc.z
  delete doc.c
  delete doc.x
  return { ...doc, v: 5, s: rows }
}
