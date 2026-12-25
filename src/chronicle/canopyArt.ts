import { CANOPY, type Limb } from './canopy'
import type { Filed, FileKind } from './branches'
import type { Season } from './vitality'

/**
 * How the Tree of Life is DRAWN, on top of where canopy.ts says each branch is: a limb that bends
 * and tapers, a trunk with a foot, leaves that follow the bend, buds on a bare branch, and the soft
 * shapes behind the big boughs.
 *
 * ⚠️ PURE, AND IT MOVES NO END OF ANY LIMB. canopy.ts fits the tree in its box by construction, and
 * a branch starts exactly where the one it is in stops. Everything here is drawn BETWEEN a limb's
 * two ends: the bend is one control point at most BOW_MOST of the limb's length off its straight
 * line, so the curve strays half of that and no further. canopyArt.test.ts sweeps trees of every
 * shape and season to keep the wood, the leaves and the buds inside the picture.
 *
 * ⚠️ THE SAME PICTURE EVERY TIME. Anything that looks like chance (which way a spring limb leans,
 * how many buds a winter one carries) comes from the branch's id, so a limb does not twitch between
 * two draws and a test can ask for the same answer twice.
 *
 * ⚠️ A SEASON IS SAID FOUR WAYS, AND COLOUR IS ONLY ONE. The bend (up in summer, down in autumn,
 * further in winter), how many leaves, their shape, and the word in the list. A screen in black
 * and white, or eyes that cannot split green from amber, still tell the four apart.
 */

/** A number in [0, 1) from a branch's id (FNV-1a), the same on every draw. */
export function seedOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 1000) / 1000
}

/**
 * How far a limb's middle is pushed off its straight line, as a share of its length. Positive is
 * outward and down, the way a tired branch hangs; negative lifts it. Spring only leans a little,
 * to one side or the other.
 */
export const POSTURE: Record<Season, number> = {
  summer: -0.06,
  spring: 0,
  autumn: 0.06,
  winter: 0.11,
}
/** the lean every limb gets from its own id, either way, on top of its season's */
export const LEAN = 0.01
/** spring's own lean, either way: its whole posture */
export const SPRING_LEAN = 0.03
/** the most a control point is ever moved, as a share of the limb's length */
export const BOW_MOST = 0.12

/** how much thinner a limb's tip is than its foot */
export const TAPER = 0.56

const r1 = (v: number) => Math.round(v * 10) / 10

export type Bow = { cx: number; cy: number }

/** The one control point that bends a limb for its season. Its two ends are canopy.ts's. */
export function bowOf(l: Limb, season: Season): Bow {
  const dx = l.x2 - l.x1
  const dy = l.y2 - l.y1
  const len = Math.hypot(dx, dy) || 1
  const s = seedOf(l.id)
  /* across the limb. For one leaning right this points right and down; for one leaning left the
     outward, downward side is the other one, so `out` flips it. An upright limb has no downhill
     side, and its id picks one so that it still says its season. */
  const out = Math.abs(dx) < 0.5 ? (s < 0.5 ? -1 : 1) : Math.sign(dx)
  const lean = (s * 2 - 1) * (season === 'spring' ? SPRING_LEAN : LEAN)
  const push = Math.max(-BOW_MOST, Math.min(BOW_MOST, POSTURE[season] + lean)) * len * out
  return {
    cx: r1(l.x1 + dx / 2 + (-dy / len) * push),
    cy: r1(l.y1 + dy / 2 + (dx / len) * push),
  }
}

/** A point `t` of the way along a bent limb, with the direction it is heading there. */
export function along(
  l: Limb,
  b: Bow,
  t: number,
): { x: number; y: number; ux: number; uy: number } {
  const u = 1 - t
  const tx = 2 * u * (b.cx - l.x1) + 2 * t * (l.x2 - b.cx)
  const ty = 2 * u * (b.cy - l.y1) + 2 * t * (l.y2 - b.cy)
  const m = Math.hypot(tx, ty) || 1
  return {
    x: u * u * l.x1 + 2 * u * t * b.cx + t * t * l.x2,
    y: u * u * l.y1 + 2 * u * t * b.cy + t * t * l.y2,
    ux: tx / m,
    uy: ty / m,
  }
}

/** how much wider a limb is where it leaves the wood it grows from, and how far that lasts */
export const FLARE = { by: 0.2, over: 0.25 }
/**
 * Half the wood's width `t` of the way along: widest where it leaves the wood it grows from, then
 * narrowing all the way to the tip. A join between two branches is a swelling, never a notch.
 */
export function halfWidth(l: Limb, t: number): number {
  const foot = Math.max(1.2, l.width * 0.56)
  const flare = 1 + FLARE.by * Math.max(0, 1 - t / FLARE.over) ** 2
  return foot * (1 - (1 - TAPER) * t) * flare
}

/** The bent limb as a line down its middle: what a finger hits and what the halo follows. */
export const spinePath = (l: Limb, b: Bow): string =>
  `M ${l.x1} ${l.y1} Q ${b.cx} ${b.cy} ${l.x2} ${l.y2}`

const STEPS = 6
/**
 * The wood: a closed ribbon along the bend, wide at the foot and narrow at the tip, with a round
 * tip and a round knuckle at the foot. The knuckle is what makes a branch grow OUT of the one it is
 * on: two ribbons meeting at an angle leave a notch, and a circle the foot's own width fills it.
 */
export function woodPath(l: Limb, b: Bow): string {
  const left: string[] = []
  const right: string[] = []
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS
    const p = along(l, b, t)
    const w = halfWidth(l, t)
    left.push(`${r1(p.x - p.uy * w)} ${r1(p.y + p.ux * w)}`)
    right.unshift(`${r1(p.x + p.uy * w)} ${r1(p.y - p.ux * w)}`)
  }
  const tip = r1(halfWidth(l, 1))
  const foot = r1(halfWidth(l, 0))
  return (
    `M ${left.join(' L ')} A ${tip} ${tip} 0 0 0 ${right[0]} L ${right.slice(1).join(' L ')} Z ` +
    `M ${r1(l.x1 - foot)} ${l.y1} a ${foot} ${foot} 0 1 0 ${r1(foot * 2)} 0 a ${foot} ${foot} 0 1 0 ${r1(-foot * 2)} 0 Z`
  )
}

/**
 * The trunk: a foot that spreads into the soil, a waist, and a shoulder where the first branches
 * leave it, with two lines of grain. One shape, since the trunk never moves. The foot is widest
 * below the soil line, where the pot hides it, so what shows above the moss is the flare.
 */
export function trunkArt(): { body: string; lit: string; shade: string } {
  const { x, foot, top } = CANOPY.trunk
  /* half-widths: under the soil, at the waist, at the shoulder */
  const [f, w, s] = [34, 12.5, 15]
  const waist = foot - 85
  const side = (d: 1 | -1) =>
    `C ${x + d * (f - 12)} ${foot - 20} ${x + d * (w + 0.5)} ${foot - 45} ${x + d * w} ${waist} ` +
    `C ${x + d * (w - 0.5)} ${waist - 40} ${x + d * s} ${top + 30} ${x + d * s} ${top}`
  /* up the left side, over the shoulder, and the same curve read backwards down the right */
  const back =
    `C ${x + s} ${top + 30} ${x + w - 0.5} ${waist - 40} ${x + w} ${waist} ` +
    `C ${x + w + 0.5} ${foot - 45} ${x + f - 12} ${foot - 20} ${x + f} ${foot}`
  return {
    body: `M ${x - f} ${foot} ${side(-1)} Q ${x} ${top - 12} ${x + s} ${top} ${back} Z`,
    lit: `M ${x - 17} ${foot - 26} C ${x - 9} ${foot - 50} ${x - 8} ${waist - 30} ${x - 10} ${top + 22}`,
    shade: `M ${x + 18} ${foot - 28} C ${x + 9} ${foot - 52} ${x + 8} ${waist - 26} ${x + 10} ${top + 28}`,
  }
}

/** the most leaves one limb is ever drawn with */
export const CANOPY_LEAVES = 9
/**
 * The most leaves a season shows. Fewer leaves is one of the ways a quiet branch says so, and a
 * bare one keeps none: it carries buds instead (budsOn).
 */
export const LEAVES_AT_MOST: Record<Season, number> = {
  summer: CANOPY_LEAVES,
  spring: 6,
  autumn: 4,
  winter: 0,
}
/** how far a drawn leaf reaches from the point it grows from, in the picture's units */
export const LEAF_REACH = 30

export type LeafSpot = {
  x: number
  y: number
  /** degrees clockwise from pointing straight up: which way the leaf points */
  turn: number
  side: -1 | 1
}

const turnOf = (ux: number, uy: number) => (Math.atan2(ux, -uy) * 180) / Math.PI

/**
 * Where the leaves on one limb grow: up to `count` of them, never more than its season shows,
 * along its outer two thirds, alternating sides, each standing on the wood's edge and pointing
 * outward and onward. A branch holding 300 things is still a branch and not a smudge; the list
 * says how many there are.
 */
export function leavesOn(l: Limb, count: number, season: Season, b = bowOf(l, season)): LeafSpot[] {
  const n = Math.max(0, Math.min(LEAVES_AT_MOST[season], Math.floor(count)))
  return Array.from({ length: n }, (_, i) => {
    const t = 1 / 3 + ((2 / 3) * (i + 1)) / (n + 1)
    const side = (i % 2 === 0 ? 1 : -1) as -1 | 1
    const p = along(l, b, t)
    const off = halfWidth(l, t) * 0.6
    return {
      x: r1(p.x - p.uy * off * side),
      y: r1(p.y + p.ux * off * side),
      turn: r1(turnOf(p.ux, p.uy) + side * 52),
      side,
    }
  })
}

/** Which way the limb is heading at its very tip, in degrees clockwise from straight up. */
export function tipTurn(l: Limb, b: Bow): number {
  const p = along(l, b, 1)
  return r1(turnOf(p.ux, p.uy))
}

/**
 * A bare branch is not an empty one: three to five closed buds sit along the bark, and up to two
 * leaves are left as outlines. Winter is a rest, and the picture should not read as dead wood.
 */
export function budsOn(l: Limb, b: Bow): { x: number; y: number }[] {
  const n = 3 + Math.floor(seedOf(l.id) * 3)
  return Array.from({ length: n }, (_, i) => {
    const t = 0.3 + (0.7 * (i + 1)) / (n + 0.5)
    const side = i % 2 === 0 ? 1 : -1
    const p = along(l, b, Math.min(1, t))
    const off = halfWidth(l, Math.min(1, t)) + 2
    return { x: r1(p.x - p.uy * off * side), y: r1(p.y + p.ux * off * side) }
  })
}
/** the outlined leaves a bare branch keeps: none if nothing is filed there, two at most */
export const bareLeavesOn = (l: Limb, count: number, b: Bow): LeafSpot[] =>
  leavesOn(l, Math.min(2, count), 'spring', b)

/**
 * The leaves an autumn branch has let go: one or two, poised under its outer half, clear of the
 * wood and on its downhill side, so that even an upright limb's leaf falls beside it and not down
 * its own bark. None when the branch shows fewer than two leaves, so one with a single thing in it
 * does not seem to have lost any.
 */
export function fallenUnder(l: Limb, shown: number, b: Bow): LeafSpot[] {
  if (shown < 2) return []
  const s = seedOf(l.id)
  const out = Math.abs(l.x2 - l.x1) < 0.5 ? (s < 0.5 ? -1 : 1) : Math.sign(l.x2 - l.x1)
  return Array.from({ length: s < 0.5 ? 1 : 2 }, (_, i) => {
    const t = 0.55 + 0.3 * i
    const p = along(l, b, t)
    return {
      x: r1(p.x + out * (halfWidth(l, t) + 8 + 5 * i)),
      y: r1(p.y + 18 + 9 * i),
      turn: r1(out * (115 + 50 * s * (i === 0 ? 1 : -1))),
      side: (i === 0 ? 1 : -1) as -1 | 1,
    }
  })
}

/**
 * The soft shapes behind a big bough: three overlapping rounds over its outer half. On a small tree
 * they make it look painted; on a full one they gather a hundred twigs into a few masses of
 * foliage. Only the first two levels have them, so they stay few.
 */
export const CLOUD_DEPTH = 2
export function cloudsOf(l: Limb, b: Bow): { x: number; y: number; r: number }[] {
  if (l.depth > CLOUD_DEPTH) return []
  const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1)
  const r = Math.max(22, len * (l.depth === 1 ? 0.3 : 0.34))
  return [0.55, 0.8, 1].map((t, i) => {
    const p = along(l, b, t)
    const side = i === 1 ? -1 : 1
    return {
      x: r1(p.x - p.uy * r * 0.3 * side),
      y: r1(p.y + p.ux * r * 0.3 * side),
      r: r1(r * (i === 2 ? 0.8 : 1)),
    }
  })
}

/** how finely a bend is walked when a touch is measured against it */
const WALK = 10
/**
 * The limb a touch at `p` means: the one whose bend passes nearest, if any passes within `reach`
 * (both in the picture's units).
 *
 * ⚠️ BY DISTANCE, NEVER BY WHICH SHAPE IS ON TOP. A phone shows the picture about 270 pixels wide,
 * and on a young tree every limb is then some 20 pixels long and they all leave one point. Any
 * band wide enough for a finger covers its neighbours, and the shape drawn last would take every
 * touch: measured at 320 pixels, a tap on the third branch of six opened the sixth. Asking which
 * bend is nearest gives the branch that was pointed at, whatever is drawn over it.
 */
export function nearestLimb(
  limbs: readonly Limb[],
  seasonOf: (id: string) => Season,
  p: { x: number; y: number },
  reach: number,
): string | null {
  let best: string | null = null
  let least = reach
  for (const l of limbs) {
    const b = bowOf(l, seasonOf(l.id))
    let from = along(l, b, 0)
    for (let i = 1; i <= WALK; i++) {
      const to = along(l, b, i / WALK)
      /* how far the touch is from this short straight piece of the bend */
      const [dx, dy] = [to.x - from.x, to.y - from.y]
      const span = dx * dx + dy * dy
      const t = span
        ? Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.y - from.y) * dy) / span))
        : 0
      const d = Math.hypot(p.x - (from.x + dx * t), p.y - (from.y + dy * t))
      if (d < least) {
        least = d
        best = l.id
      }
      from = to
    }
  }
  return best
}

/** One letter for each kind of thing, so a limb's leaves can be handed over as a short word. */
export const KIND_LETTER: Record<FileKind, string> = {
  activity: 'a',
  goal: 'g',
  routine: 'r',
  note: 'n',
}
const FILED_KEY: Array<[keyof Filed, FileKind]> = [
  ['activities', 'activity'],
  ['goals', 'goal'],
  ['routines', 'routine'],
  ['notes', 'note'],
]
/**
 * What the first `most` leaves of a branch are, one letter each (KIND_LETTER), taken in turn so
 * that a branch holding forty activities and one goal shows the goal. `only` is the filter strip's
 * choice: with it, every leaf is that kind.
 */
export function leafKinds(filed: Filed, only: keyof Filed | null, most = CANOPY_LEAVES): string {
  const left = FILED_KEY.filter(([k]) => only == null || k === only).map(
    ([k, kind]) => [KIND_LETTER[kind], Math.max(0, Math.floor(filed[k]))] as [string, number],
  )
  let out = ''
  while (out.length < most && left.some(([, n]) => n > 0))
    for (const row of left)
      if (row[1] > 0 && out.length < most) {
        out += row[0]
        row[1]--
      }
  return out
}

/** a tree with more branches than this is drawn with its small twigs simplified */
export const DETAIL_UP_TO = 24
/** the levels that keep their leaves whatever the size of the tree */
export const DETAIL_DEPTH = 2

/** A branch, the ones above it and everything inside it: what a picked branch keeps lit. */
export function lineageOf(limbs: readonly Limb[], id: string | null): Set<string> | null {
  if (!id) return null
  const by = new Map(limbs.map((l) => [l.id, l]))
  if (!by.has(id)) return null
  /* canopy.ts lays a branch out before the branches inside it, so one pass down finds them all */
  const out = new Set<string>([id])
  for (const l of limbs) if (l.parent != null && out.has(l.parent)) out.add(l.id)
  for (let at = by.get(id); at; at = at.parent ? by.get(at.parent) : undefined) out.add(at.id)
  return out
}

/**
 * The limbs drawn as a sprig (a bud or two at the tip) instead of leaf by leaf. A full tree is a
 * hundred limbs, and nine leaves on each twig is a smudge on a phone and nine hundred shapes for
 * the browser. So past DETAIL_UP_TO branches only the first two levels keep their leaves, along
 * with the picked branch, the ones above it and everything inside it.
 */
export function sprigs(limbs: readonly Limb[], picked: ReadonlySet<string> | null): Set<string> {
  const out = new Set<string>()
  if (limbs.length <= DETAIL_UP_TO) return out
  for (const l of limbs) if (l.depth > DETAIL_DEPTH && !picked?.has(l.id)) out.add(l.id)
  return out
}

/**
 * Just past a limb's tip, carrying on the way the limb was going: where one bud sits.
 *
 * It is what a branch with nothing filed in it shows. A new tree is nothing but such branches, and
 * drawn as bare wood it looked like winter on the day it was planted.
 */
export function tipBud(l: Limb, b: Bow): { x: number; y: number } {
  const tip = along(l, b, 1)
  return { x: r1(tip.x + tip.ux * 3), y: r1(tip.y + tip.uy * 3) }
}

/** Where a sprig's bud or two sit: at the tip, and sometimes one a little way back. */
export function sprigOn(l: Limb, b: Bow): { x: number; y: number }[] {
  const out = [tipBud(l, b)]
  if (seedOf(l.id) >= 0.5) {
    const p = along(l, b, 0.7)
    const w = halfWidth(l, 0.7) + 2
    out.push({ x: r1(p.x - p.uy * w), y: r1(p.y + p.ux * w) })
  }
  return out
}

/** how far along a limb a thing headed for it is shown landing */
export const AIM_AT = 0.7
/** how far past the further of its two ends the line to a limb swings out, in the picture's units */
export const AIM_SWING = 70

/**
 * The line from the Root Bed to the limb a waiting thing would be filed on, and the place on the
 * limb where it would land: what the picture draws while a suggestion is under the pointer or has
 * the keyboard, so "Maybe: Fitness" is also a place.
 *
 * It leaves the pot's rim on the limb's side of the trunk, swings out past whichever of its two
 * ends is further from the trunk, and comes in AIM_AT of the way along the bend.
 *
 * Nothing here holds it inside the picture, because nothing has to: a line with one bend goes
 * half as far past its ends as the point it bends toward, so half of AIM_SWING, and no layout
 * puts a landing place that near an edge. canopyArt.test.ts walks every line of every tree to
 * say so, and is what goes red if a layout ever does.
 */
export function aimLine(
  l: Limb,
  b: Bow,
  rim: { x: number; y: number; half: number },
): { d: string; x: number; y: number; turn: number } {
  const land = along(l, b, AIM_AT)
  const side = land.x < rim.x ? -1 : 1
  const from = rim.x + side * rim.half * 0.55
  const cx = side > 0 ? Math.max(from, land.x) + AIM_SWING : Math.min(from, land.x) - AIM_SWING
  return {
    d: `M ${r1(from)} ${rim.y} Q ${r1(cx)} ${r1((rim.y + land.y) / 2)} ${r1(land.x)} ${r1(land.y)}`,
    x: r1(land.x),
    y: r1(land.y),
    /* the way a leaf on that side of the limb points: outward and onward (leavesOn) */
    turn: r1(turnOf(land.ux, land.uy) + side * 52),
  }
}
