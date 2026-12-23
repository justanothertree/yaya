import type { BranchNode } from './branches'

/**
 * Where each branch is drawn on the Tree of Life: a trunk at the bottom, the top-level branches
 * fanning out above it, and each branch's own branches fanning out from its tip.
 *
 * ⚠️ PURE GEOMETRY IN A FIXED BOX, so the picture can be asked a question without a browser. The
 * room scales the box to the screen with an SVG viewBox; nothing here knows how wide the screen is,
 * which is why a phone and a desk get the same tree rather than two layouts to keep in step.
 *
 * ⚠️ AND IT FITS BY CONSTRUCTION, never by clamping. Every limb leans at most `spread / 2` from
 * upright, so each one climbs; the four lengths sum to less than the room above the trunk and the
 * room to each side. canopy.test.ts sweeps trees of every shape to keep that true. A clamp would
 * hide a layout that had gone wrong; this cannot go wrong that way.
 *
 * Space is shared by how many twigs a branch carries, so a busy area spreads and a bare one stays
 * slim. Length grows with how much is filed there, on a log scale: the first few things make a
 * visible difference and the hundredth does not push the tree off the page.
 */

export const CANOPY = {
  width: 1000,
  height: 640,
  /** the trunk's foot and its top, where the top-level branches start */
  trunk: { x: 500, foot: 630, top: 440, width: 22 },
  /** the widest fan, in degrees, shared by the top-level branches */
  spread: 150,
  /** a branch's full length at each depth (index 1 = on the trunk) */
  reach: [0, 150, 110, 80, 60],
  /** the shortest a branch is drawn, as a share of its full length */
  least: 0.55,
  /** how many things filed under a branch make it full length */
  fullAt: 40,
  /** the thickest and thinnest a branch is drawn */
  thick: 14,
  thin: 2,
} as const

export type Limb = {
  id: string
  parent: string | null
  depth: number
  x1: number
  y1: number
  x2: number
  y2: number
  /** degrees from upright: negative leans left */
  angle: number
  /** 0..1 of its full length */
  growth: number
  width: number
}

export type Canopy = {
  viewBox: string
  trunk: { x1: number; y1: number; x2: number; y2: number; width: number }
  limbs: Limb[]
}

const filedIn = (n: BranchNode): number =>
  n.filed.activities +
  n.filed.goals +
  n.filed.routines +
  n.filed.notes +
  n.children.reduce((a, c) => a + filedIn(c), 0)

/** Twigs: branches with nothing inside, counted under this one (itself, if it has none). */
const twigs = (n: BranchNode): number =>
  n.children.length ? n.children.reduce((a, c) => a + twigs(c), 0) : 1

/** How far along its full length a branch holding `things` is drawn. */
export function growthOf(things: number): number {
  const t = Math.max(0, things)
  return CANOPY.least + (1 - CANOPY.least) * Math.min(1, Math.log1p(t) / Math.log1p(CANOPY.fullAt))
}

const round = (v: number) => Math.round(v * 100) / 100

/** The whole tree laid out. `tree` is branchTree's answer, in its order: left to right. */
export function canopy(tree: readonly BranchNode[]): Canopy {
  const { trunk, spread } = CANOPY
  const limbs: Limb[] = []
  const all = tree.reduce((a, n) => a + twigs(n), 0)
  const lay = (
    nodes: readonly BranchNode[],
    from: number,
    to: number,
    x: number,
    y: number,
    parent: string | null,
  ) => {
    const total = nodes.reduce((a, n) => a + twigs(n), 0)
    let at = from
    for (const n of nodes) {
      const share = ((to - from) * twigs(n)) / total
      const angle = at + share / 2
      const growth = growthOf(filedIn(n))
      const len = (CANOPY.reach[Math.min(n.depth, CANOPY.reach.length - 1)] ?? 0) * growth
      const rad = (angle * Math.PI) / 180
      const x2 = x + Math.sin(rad) * len
      const y2 = y - Math.cos(rad) * len
      const weight = Math.sqrt(twigs(n) / Math.max(1, all))
      const width = Math.max(
        CANOPY.thin,
        (CANOPY.thin + (CANOPY.thick - CANOPY.thin) * weight) * (1 - 0.18 * (n.depth - 1)),
      )
      limbs.push({
        id: n.id,
        parent,
        depth: n.depth,
        x1: round(x),
        y1: round(y),
        x2: round(x2),
        y2: round(y2),
        angle: round(angle),
        growth: round(growth),
        width: round(width),
      })
      lay(n.children, at, at + share, x2, y2, n.id)
      at += share
    }
  }
  if (tree.length) lay(tree, -spread / 2, spread / 2, trunk.x, trunk.top, null)
  return {
    viewBox: `0 0 ${CANOPY.width} ${CANOPY.height}`,
    trunk: { x1: trunk.x, y1: trunk.foot, x2: trunk.x, y2: trunk.top, width: trunk.width },
    limbs,
  }
}

/**
 * Where the leaves on one limb sit: `count` points spread along its outer two thirds, alternating
 * sides, at most `CANOPY_LEAVES` of them. The room draws one leaf per point and says how many more
 * there are, so a branch holding 300 things is still a branch and not a smudge.
 */
export const CANOPY_LEAVES = 9
export function leavesOn(limb: Limb, count: number): { x: number; y: number; side: -1 | 1 }[] {
  const n = Math.max(0, Math.min(CANOPY_LEAVES, Math.floor(count)))
  const dx = limb.x2 - limb.x1
  const dy = limb.y2 - limb.y1
  const len = Math.hypot(dx, dy) || 1
  /* the perpendicular, so a leaf sits beside the branch and not on it */
  const px = -dy / len
  const py = dx / len
  const off = Math.max(4, limb.width)
  return Array.from({ length: n }, (_, i) => {
    const t = 1 / 3 + ((2 / 3) * (i + 1)) / (n + 1)
    const side = (i % 2 === 0 ? 1 : -1) as -1 | 1
    return {
      x: round(limb.x1 + dx * t + px * off * side),
      y: round(limb.y1 + dy * t + py * off * side),
      side,
    }
  })
}

/**
 * A focus ring for a limb: a box around the line, turned with it, standing a little off the wood
 * on every side, so it reads as the ring a focused button gets rather than as part of the tree.
 */
export function ringAround(l: Pick<Limb, 'x1' | 'y1' | 'x2' | 'y2' | 'width'>): string {
  const dx = l.x2 - l.x1
  const dy = l.y2 - l.y1
  const len = Math.hypot(dx, dy) || 1
  const off = l.width / 2 + 10
  /* along the limb, and across it */
  const [ux, uy] = [(dx / len) * off, (dy / len) * off]
  const [nx, ny] = [-uy, ux]
  const at = (x: number, y: number) => `${+x.toFixed(1)} ${+y.toFixed(1)}`
  return (
    `M ${at(l.x1 - ux + nx, l.y1 - uy + ny)} L ${at(l.x2 + ux + nx, l.y2 + uy + ny)} ` +
    `L ${at(l.x2 + ux - nx, l.y2 + uy - ny)} L ${at(l.x1 - ux - nx, l.y1 - uy - ny)} Z`
  )
}
