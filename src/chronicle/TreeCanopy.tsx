import { CANOPY, leavesOn, type Canopy } from './canopy'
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
  bed,
  onPick,
}: {
  shape: Canopy
  /** how many leaves to draw on each limb, from what the filter strip lets through */
  leaves: ReadonlyMap<string, number>
  seasons: ReadonlyMap<string, Season>
  /** a branch id, '' for the Root Bed, or null */
  selected: string | null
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
        <g
          key={l.id}
          className={
            'tree-limb is-' + (seasons.get(l.id) ?? 'spring') + (selected === l.id ? ' is-on' : '')
          }
          onClick={() => onPick(l.id)}
        >
          {selected === l.id && (
            <line
              className="tree-limb-halo"
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              strokeWidth={l.width + 14}
            />
          )}
          <line
            className="tree-wood"
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            strokeWidth={l.width}
          />
          {/* a fat invisible line, so a thin twig can still be hit with a finger */}
          <line
            className="tree-hit"
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            strokeWidth={Math.max(l.width, 34)}
          />
          {(seasons.get(l.id) === 'winter' ? [] : leavesOn(l, leaves.get(l.id) ?? 0)).map(
            (p, i) => (
              <ellipse
                key={i}
                className="tree-leaf"
                cx={p.x}
                cy={p.y}
                rx={15}
                ry={9}
                transform={`rotate(${l.angle + p.side * 35} ${p.x} ${p.y})`}
              />
            ),
          )}
        </g>
      ))}
      <g className={'tree-pot' + (selected === '' ? ' is-on' : '')} onClick={() => onPick('')}>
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
