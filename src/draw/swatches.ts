import type { Stroke } from './strokes'

/**
 * Two short lists of colours beside the shade pads: the ones you have been drawing with, and the
 * ones this drawing is made of.
 *
 * ⚠️ THE FIRST IS KEPT AND THE SECOND IS NOT. What you drew with last week is a fact about you, on
 * this browser; what a drawing is made of is a fact about the drawing, and it is already in it —
 * a stored copy would be one more thing that can disagree with the page.
 */

export const RECENT_MAX = 10
export const DRAWING_MAX = 12

const KEY = 'paint_recent_v1'
/* six digits only, so Transparent and Rainbow — colours to the room, not to a swatch — never match */
const PLAIN = /^#[0-9a-f]{6}$/

/** a colour in the one spelling the room compares them in, or null for anything that is not one */
const plain = (v: unknown): string | null => {
  const c = typeof v === 'string' ? v.toLowerCase() : ''
  return PLAIN.test(c) ? c : null
}

/** A list from storage, or from anywhere: only real colours, each once, and never too many. */
export function readRecent(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const real = raw.map(plain).filter((c) => c !== null)
  return [...new Set(real)].slice(0, RECENT_MAX)
}

/**
 * This colour first.
 *
 * ⚠️ THE SAME ARRAY BACK WHEN NOTHING CHANGED, because this is asked after every stroke and most of
 * them are in the colour of the one before: the room neither draws again nor writes to the disk for
 * the tenth line in green.
 */
export function pushRecent(list: string[], colour: string): string[] {
  const c = plain(colour)
  if (!c || list[0] === c) return list
  return [c, ...list.filter((x) => x !== c)].slice(0, RECENT_MAX)
}

/**
 * The colours a drawing is made of: the paper, then the ones most of its strokes are in.
 *
 * ⚠️ CHOSEN BY USE, SHOWN BY AGE. Twelve at most, and the twelve worth having are the ones used
 * most — but shown in that order they would trade places while you drew, and the swatch you were
 * reaching for would be somewhere else. So they stand in the order the drawing first used them.
 *
 * A hidden layer's colours count: they are in the drawing, whether or not you are looking at them.
 */
export function coloursIn(strokes: readonly Stroke[], paper: string | null): string[] {
  const used = new Map<string, number>()
  for (const s of strokes) {
    /* a rubbed-out line keeps whatever colour was loaded when it was made, and shows none of it */
    const c = s.t === 'eraser' ? null : plain(s.c)
    if (c) used.set(c, (used.get(c) ?? 0) + 1)
  }
  const ground = plain(paper)
  if (ground) used.delete(ground)
  const seen = [...used.keys()]
  /* a sort keeps equal ones in the order it found them, so a tie goes to the older colour */
  const best = new Set(
    [...seen].sort((a, b) => used.get(b)! - used.get(a)!).slice(0, DRAWING_MAX - (ground ? 1 : 0)),
  )
  return [...(ground ? [ground] : []), ...seen.filter((c) => best.has(c))]
}

export function loadRecent(): string[] {
  try {
    return readRecent(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return []
  }
}

export function saveRecent(list: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    /* private mode, or a full browser: the list lasts for this visit */
  }
}
