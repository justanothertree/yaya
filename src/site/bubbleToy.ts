import { blow, flingOf, hit, MIN_R, type Bubble } from '../gpu/bubbles'

/**
 * The front door's bubbles as a toy: what a press, a drag, a release and a key do to the sky.
 *
 * ⚠️ THE PHYSICS IS THE LAB'S, UNCHANGED. `stepBubbles`, `hit`, `blow` and `flingOf` are imported
 * from src/gpu/bubbles.ts and nothing here re-derives them: a held bubble grows at the Lab's rate,
 * a film drains at the Lab's rate and bursts at the Lab's thickness. What this file adds is only
 * the part the Lab does with its own stage — turning a finger into those calls — written as pure
 * functions so each one can be asked a question without a browser.
 */

/** x and y as fractions of the sky, r as a fraction of its height, film in nanometres */
export const SKY_BUBBLES: ReadonlyArray<{ x: number; y: number; r: number; film: number }> = [
  { x: 0.2, y: 0.58, r: 0.3, film: 520 },
  { x: 0.47, y: 0.36, r: 0.2, film: 380 },
  { x: 0.7, y: 0.62, r: 0.26, film: 690 },
  { x: 0.88, y: 0.27, r: 0.13, film: 300 },
  { x: 0.36, y: 0.82, r: 0.1, film: 840 },
  { x: 0.58, y: 0.14, r: 0.075, film: 450 },
]

/** the most bubbles the sky holds; one more and the oldest goes */
export const MOST = 14
/** the sky tops itself up to this many, so it is a sky with bubbles in it however long it is left */
export const COMPANY = 5
/** a held bubble stops growing at this share of the sky's height: the Lab's 140px is a bigger room */
export const BIGGEST = 0.42

/**
 * A touch the browser takes back within this many seconds of landing was the start of a scroll,
 * and is undone. ⚠️ SHORTER THAN A BURST (the Lab's POP_TIME, 0.25s), so the bubble such a touch
 * burst is still in the sky to be made whole again; after it, the bubble is gone, and bringing it
 * back would be a bubble appearing from nowhere under a thumb.
 */
export const TAKEN_BACK = 0.2

/** the bubbles that are whole: not in the middle of bursting */
export const whole = (list: readonly Bubble[]): number => list.filter((b) => !b.popping).length

/** the sky as the page first shows it, in the sky's own pixels */
export function seedSky(w: number, h: number): Bubble[] {
  return SKY_BUBBLES.map((b, i) => ({
    x: b.x * w,
    y: b.y * h,
    r: b.r * h,
    vx: 0,
    vy: 0,
    film: b.film,
    seed: i + 1,
    popping: 0,
    held: false,
  }))
}

/**
 * The sky changed size — a phone turned over, a window dragged wider. Every bubble keeps its place
 * as a share of the sky and its size as a share of the height, which is what `seedSky` measured
 * them in to begin with. Without it, a sky that grew keeps its bubbles in the corner it used to be.
 */
export function fitSky(
  list: readonly Bubble[],
  was: { w: number; h: number },
  now: { w: number; h: number },
): Bubble[] {
  if (!was.w || !was.h) return [...list]
  const sx = now.w / was.w
  const sy = now.h / was.h
  return list.map((b) => ({ ...b, x: b.x * sx, y: b.y * sy, r: b.r * sy }))
}

/** room for one more: past the most, the oldest whole bubble bursts to make it */
function makeRoom(list: readonly Bubble[]): Bubble[] {
  const next = [...list]
  while (whole(next) >= MOST) {
    const oldest = next.findIndex((b) => !b.popping && !b.held)
    if (oldest < 0) break
    next.splice(oldest, 1)
  }
  return next
}

/**
 * A press on the sky. On a bubble it bursts it — the one in front, which is the Lab's rule. On
 * open sky it starts a new one on the finger, and says which, so a drag and a release can find it.
 */
export function press(
  list: readonly Bubble[],
  x: number,
  y: number,
  seed: number,
): { list: Bubble[]; held: number | null } {
  const at = hit(list, x, y)
  if (at >= 0) {
    return { list: list.map((b, i) => (i === at ? { ...b, popping: 1e-6 } : b)), held: null }
  }
  return { list: [...makeRoom(list), blow(x, y, seed)], held: seed }
}

/**
 * The press never happened. A phone that takes a touch back to scroll the page with has already
 * told the sky about it — the bubble under the thumb is bursting, or a new one is on it — and the
 * visitor meant neither. So what the press burst is whole again, what it pushed out to make room
 * is back, and what it started is gone.
 *
 * `before` is the sky as the press found it and `made` is the seed of the bubble it started, if
 * it started one. Every other bubble is left where it has drifted to since.
 */
export function unpress(
  now: readonly Bubble[],
  before: readonly Bubble[],
  made: number | null,
): Bubble[] {
  const here = new Set(now.map((b) => b.seed))
  const was = new Map(before.map((b) => [b.seed, b]))
  const kept = now
    .filter((b) => b.seed !== made)
    .map((b) => {
      const then = was.get(b.seed)
      /* whole when the press landed and bursting now: that is the one it burst */
      return then && !then.popping && b.popping ? { ...b, popping: 0 } : b
    })
  /* whole then and not here now: pushed out for the new one. Oldest first, as they were. */
  const back = before.filter((b) => !b.popping && !here.has(b.seed))
  return [...back, ...kept]
}

/** the held bubble goes where the finger goes */
export function carry(list: readonly Bubble[], seed: number, x: number, y: number): Bubble[] {
  return list.map((b) => (b.held && b.seed === seed ? { ...b, x, y } : b))
}

/** the finger lifts: the bubble is free, and leaves the way the finger was moving */
export function letGo(
  list: readonly Bubble[],
  seed: number,
  trail: readonly { x: number; y: number; t: number }[],
): Bubble[] {
  const [vx, vy] = flingOf(trail)
  return list.map((b) => (b.held && b.seed === seed ? { ...b, held: false, vx, vy } : b))
}

/**
 * A bubble with nobody's finger on it: what the "Blow a bubble" button makes, and what drifts in
 * when the sky has gone quiet. Let go near the bottom, where the seed says, already rising.
 */
export function breathe(list: readonly Bubble[], w: number, h: number, seed: number): Bubble[] {
  /* a share of the sky, so a phone's breath and a laptop's are the same size in their own sky */
  const r = Math.max(MIN_R, h * (0.09 + 0.13 * ((seed * 0.37) % 1)))
  const x = r + ((seed * 0.618) % 1) * Math.max(0, w - 2 * r)
  const b: Bubble = {
    ...blow(x, h - r, seed),
    r,
    held: false,
    vx: ((seed % 3) - 1) * 14,
    vy: -(26 + (seed % 5) * 7),
  }
  return [...makeRoom(list), b]
}

/** a bubble set down where the sky was tapped: what a tap makes when nothing is allowed to grow */
export function setDown(
  list: readonly Bubble[],
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
): Bubble[] {
  const r = Math.max(MIN_R, h * (0.1 + 0.1 * ((seed * 0.37) % 1)))
  const b: Bubble = {
    ...blow(Math.max(r, Math.min(w - r, x)), Math.max(r, Math.min(h - r, y)), seed),
    r,
    held: false,
  }
  return [...makeRoom(list), b]
}

/** the "Pop one" button: the oldest whole bubble starts to burst */
export function popOne(list: readonly Bubble[]): Bubble[] {
  const at = list.findIndex((b) => !b.popping && !b.held)
  return at < 0 ? [...list] : list.map((b, i) => (i === at ? { ...b, popping: 1e-6 } : b))
}

/**
 * With motion reduced, or the sky scrolled off the screen, nothing is animated, so there is no burst
 * to watch: a bubble that was popped is simply gone, and nothing is left on a finger.
 */
export function settle(list: readonly Bubble[]): Bubble[] {
  return list.filter((b) => !b.popping).map((b) => (b.held ? { ...b, held: false } : b))
}
