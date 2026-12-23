import { memo } from 'react'
import { CANOPY, leavesOn, ringAround, type Canopy, type Limb as LimbShape } from './canopy'
import type { Season } from './vitality'

/**
 * The picture: a trunk, its limbs, their leaves, and the pot the trunk stands in, which is the
 * Root Bed where unfiled things wait.
 *
 * ⚠️ A PICTURE, NOT THE CONTROL. Every limb answers a click, because pointing at the branch you mean
 * is the natural thing to do, but nothing here takes focus: the keyboard and a screen reader use
 * the list of branches beside it, which says the same things in words. An SVG made of focusable
 * groups would be a second, worse list that announces coordinates.
 *
 * ⚠️ SO THE KEYBOARD MOVES THROUGH THE PICTURE BY WAY OF THE LIST (TreeBranches): the limb the
 * list's keyboard is on is ringed here (`cursor`), and the pot when the Root Bed is, so arrowing
 * through the list walks a ring over the tree. A search dims every limb it did not find (`lit`).
 *
 * ⚠️ AND NO NAME IS DRAWN. A limb is a line; the branch's name is in the list and the inspector.
 * Names painted into the canopy would be on screen for anybody looking over a shoulder at a phone,
 * which a list that scrolls out of the way is not, and they collide at any useful size anyway.
 */

/** the pot, under the trunk's foot: what the extra height below the canopy's own box is for */
const POT = { top: CANOPY.trunk.foot - 6, rim: 14, half: 170, deep: 112, shelf: 772 }
export const TREE_VIEWBOX = `0 0 ${CANOPY.width} ${POT.shelf + 14}`

export function TreeCanopy({
  shape,
  leaves,
  seasons,
  selected,
  cursor,
  lit,
  bed,
  onPick,
}: {
  shape: Canopy
  /** how many leaves to draw on each limb, from what the filter strip lets through */
  leaves: ReadonlyMap<string, number>
  seasons: ReadonlyMap<string, Season>
  /** a branch id, '' for the Root Bed, or null */
  selected: string | null
  /** where the list's keyboard is: a branch id, '' for the Root Bed, or null */
  cursor: string | null
  /** what a search found, the rest drawn faint; null when nothing is being searched */
  lit: ReadonlySet<string> | null
  /** how many things wait in the Root Bed */
  bed: number
  onPick: (id: string) => void
}) {
  const { trunk } = shape
  const x = CANOPY.trunk.x
  return (
    <svg
      className="tree-canopy"
      viewBox={TREE_VIEWBOX}
      role="img"
      aria-label={`Your tree: ${count(shape.limbs.length, 'branch', 'branches')}, ${count(bed, 'thing', 'things')} in the Root Bed`}
    >
      <line className="tree-shelf" x1={120} x2={CANOPY.width - 120} y1={POT.shelf} y2={POT.shelf} />
      <line
        className="tree-trunk"
        x1={trunk.x1}
        y1={trunk.y1}
        x2={trunk.x2}
        y2={trunk.y2}
        strokeWidth={trunk.width}
      />
      {shape.limbs.map((l) => (
        <Limb
          key={l.id}
          limb={l}
          leaves={leaves.get(l.id) ?? 0}
          season={seasons.get(l.id) ?? 'spring'}
          on={selected === l.id}
          ring={cursor === l.id}
          faint={lit != null && !lit.has(l.id)}
          onPick={onPick}
        />
      ))}
      <g
        className={
          'tree-pot' + (selected === '' ? ' is-on' : '') + (cursor === '' ? ' is-ring' : '')
        }
        onClick={() => onPick('')}
      >
        <path
          className="tree-bowl"
          d={`M ${x - POT.half + 14} ${POT.top + POT.rim} Q ${x} ${POT.top + POT.rim + POT.deep * 1.6} ${x + POT.half - 14} ${POT.top + POT.rim} Z`}
        />
        <rect
          className="tree-rim"
          x={x - POT.half}
          y={POT.top}
          width={POT.half * 2}
          height={POT.rim}
          rx={4}
        />
        {bed > 0 && (
          <>
            <circle className="tree-bed-dot" cx={x} cy={POT.top + POT.rim + 46} r={26} />
            <text
              className="tree-bed-count"
              x={x}
              y={POT.top + POT.rim + 46}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {bed > 99 ? '99+' : bed}
            </text>
          </>
        )}
      </g>
    </svg>
  )
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * One limb and its leaves.
 *
 * ⚠️ MEMOISED, SO PICKING A BRANCH REDRAWS TWO LIMBS AND NOT A HUNDRED. A full tree is 100 limbs
 * and up to 900 leaves, and every pick, filter and season used to rebuild all of them. Each limb's
 * props are its own numbers and words, so only the one that was picked and the one that was let go
 * change. It needs `onPick` to stay the same function between draws, which TreeOfLife keeps.
 */
const Limb = memo(function Limb({
  limb: l,
  leaves,
  season,
  on,
  ring,
  faint,
  onPick,
}: {
  limb: LimbShape
  leaves: number
  season: Season
  on: boolean
  /** the list's keyboard is on this branch */
  ring: boolean
  /** a search is on and did not find this branch */
  faint: boolean
  onPick: (id: string) => void
}) {
  return (
    <g
      className={
        'tree-limb is-' +
        season +
        (on ? ' is-on' : '') +
        (ring ? ' is-ring' : '') +
        (faint ? ' is-faint' : '')
      }
      onClick={() => onPick(l.id)}
    >
      {ring && <path className="tree-limb-ring" d={ringAround(l)} />}
      {on && (
        <line
          className="tree-limb-halo"
          x1={l.x1}
          y1={l.y1}
          x2={l.x2}
          y2={l.y2}
          strokeWidth={l.width + 14}
        />
      )}
      <line className="tree-wood" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} strokeWidth={l.width} />
      {/* a fat invisible line, so a thin twig can still be hit with a finger */}
      <line
        className="tree-hit"
        x1={l.x1}
        y1={l.y1}
        x2={l.x2}
        y2={l.y2}
        strokeWidth={Math.max(l.width, 34)}
      />
      {(season === 'winter' ? [] : leavesOn(l, leaves)).map((p, i) => (
        <ellipse
          key={i}
          className="tree-leaf"
          cx={p.x}
          cy={p.y}
          rx={15}
          ry={9}
          transform={`rotate(${l.angle + p.side * 35} ${p.x} ${p.y})`}
        />
      ))}
    </g>
  )
})
