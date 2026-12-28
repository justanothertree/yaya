import { memo, useMemo, type MouseEvent } from 'react'
import { CANOPY, ringAround, type Canopy, type Limb as LimbShape } from './canopy'
import {
  aimLine,
  bareLeavesOn,
  bowOf,
  budsOn,
  cloudsOf,
  fallenUnder,
  leavesOn,
  lineageOf,
  nearestLimb,
  seedOf,
  spinePath,
  sprigOn,
  sprigs,
  tipBud,
  tipTurn,
  trunkArt,
  woodPath,
} from './canopyArt'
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
 * ⚠️ AND NO NAME IS DRAWN. A limb is wood and leaves; the branch's name is in the list and the
 * inspector. Names painted into the canopy would be on screen for anybody looking over a shoulder
 * at a phone, which a list that scrolls out of the way is not, and they collide at any useful size
 * anyway. The only words in the picture are the Root Bed's count.
 *
 * ⚠️ DRAWN IN LAYERS, AND THE LIMBS STAY IN THE LIST'S ORDER. From the back: a glow, the soft shapes
 * behind the big boughs, the limbs with their leaves, the trunk, the pot. The limbs are not sorted
 * by depth, because the list's keyboard finds "the limb for this branch" by its place, and they do
 * not need to be: every piece of wood is one opaque colour, so which is drawn first cannot show.
 * (canopyArt.ts is the geometry; tree.css is the colours and what moves.)
 *
 * ⚠️ TWO THINGS ARE DRAWN ONLY FOR A MOMENT, AND NEITHER TAKES A PRESS. While a suggestion in the
 * Root Bed is under the pointer or has the keyboard, a dotted line runs from the pot to the limb
 * it names and a leaf of that kind sits where it would land (`aim`). And a limb that took something
 * in the filing just made is lit for a moment (`grew`). The words beside the picture already say
 * both, so neither is announced.
 */

/** the pot, under the trunk's foot: what the extra height below the canopy's own box is for */
const POT = { top: CANOPY.trunk.foot - 6, rim: 14, half: 170, shelf: 772 }
export const TREE_VIEWBOX = `0 0 ${CANOPY.width} ${POT.shelf + 14}`
/** how many of the things waiting in the Root Bed are drawn lying on its soil */
export const BED_LEAVES = 6
const BED_SPOTS = [-52, 52, -88, 88, -122, 122]
/** how near a bend a press must land to mean that limb: half of tree.css's 30px band, or 19 units */
const HIT = { pixels: 15, units: 19 }

export function TreeCanopy({
  shape,
  kinds,
  seasons,
  selected,
  cursor,
  lit,
  bed,
  bedKinds,
  aim = null,
  grew = null,
  onPick,
}: {
  shape: Canopy
  /** each limb's first leaves, one letter a kind (canopyArt's leafKinds), from the filter strip */
  kinds: ReadonlyMap<string, string>
  seasons: ReadonlyMap<string, Season>
  /** a branch id, '' for the Root Bed, or null */
  selected: string | null
  /** where the list's keyboard is: a branch id, '' for the Root Bed, or null */
  cursor: string | null
  /** what a search found, the rest drawn faint; null when nothing is being searched */
  lit: ReadonlySet<string> | null
  /** how many things wait in the Root Bed */
  bed: number
  /** the first few of them, one letter a kind, drawn lying on the soil */
  bedKinds: string
  /** where the waiting thing being looked at would go: a branch's id, and its kind's letter */
  aim?: { to: string; kind: string } | null
  /** the branches that have just taken something */
  grew?: ReadonlySet<string> | null
  onPick: (id: string) => void
}) {
  const x = CANOPY.trunk.x
  const trunk = useMemo(trunkArt, [])
  /* a picked branch keeps itself, the branches above it and everything inside it lit */
  const kept = useMemo(() => lineageOf(shape.limbs, selected), [shape, selected])
  const small = useMemo(() => sprigs(shape.limbs, kept), [shape, kept])
  /* a suggestion for a branch that is not drawn (archived since, or gone) draws no line */
  const aimed = aim ? shape.limbs.find((l) => l.id === aim.to) : undefined
  const way = aimed
    ? aimLine(aimed, bowOf(aimed, seasons.get(aimed.id) ?? 'spring'), {
        x,
        y: POT.top,
        half: POT.half,
      })
    : null
  /**
   * One listener for the whole picture, which answers "which branch was that?" by distance.
   *
   * ⚠️ NOT A LISTENER ON EACH LIMB. That asks the browser which shape is on top, and on a small
   * screen the last limb drawn is on top of all its neighbours (canopyArt's nearestLimb has the
   * measurement). So a real press is measured in the picture's own units: the nearest bend within
   * a finger's reach, which is 15 screen pixels or 19 of the picture's units, whichever is more.
   * A press that is nearer no bend than that still counts for the limb whose leaf or wood it
   * landed on, and a click with no place of its own (a script's, a test's) is taken from its
   * target the same way.
   */
  const press = (e: MouseEvent<SVGSVGElement>) => {
    const on = e.target as Element
    if (on.closest('.tree-pot')) return onPick('')
    const m = e.detail > 0 ? e.currentTarget.getScreenCTM?.() : null
    if (m) {
      const inv = m.inverse()
      const at = {
        x: inv.a * e.clientX + inv.c * e.clientY + inv.e,
        y: inv.b * e.clientX + inv.d * e.clientY + inv.f,
      }
      const reach = Math.max(HIT.units, HIT.pixels / (Math.hypot(m.a, m.b) || 1))
      const near = nearestLimb(shape.limbs, (id) => seasons.get(id) ?? 'spring', at, reach)
      if (near) return onPick(near)
    }
    const limb = on.closest('.tree-limb')
    if (!limb) return
    /* the limbs are drawn in the list's order, and nothing in the picture carries a branch's id */
    const i = [...e.currentTarget.querySelectorAll('.tree-limb')].indexOf(limb)
    if (shape.limbs[i]) onPick(shape.limbs[i].id)
  }
  return (
    <svg
      className={'tree-canopy' + (kept ? ' has-pick' : '')}
      viewBox={TREE_VIEWBOX}
      role="img"
      onClick={press}
      aria-label={`Your tree: ${count(shape.limbs.length, 'branch', 'branches')}, ${count(bed, 'thing', 'things')} in the Root Bed`}
    >
      <Shapes />
      <circle className="tree-hearth" cx={x} cy={300} r={340} fill="url(#tol-hearth)" />
      <g className="tree-clouds">
        {shape.limbs.map((l) => (
          <Cloud
            key={l.id}
            limb={l}
            season={seasons.get(l.id) ?? 'spring'}
            faint={lit != null && !lit.has(l.id)}
            kept={kept?.has(l.id) ?? false}
          />
        ))}
      </g>
      <rect
        className="tree-shelf"
        x={120}
        y={POT.shelf - 6}
        width={CANOPY.width - 240}
        height={12}
        rx={6}
      />
      <path className="tree-shelf-grain" d={`M 150 ${POT.shelf - 2} H ${CANOPY.width - 150}`} />
      {shape.limbs.map((l) => (
        <Limb
          key={l.id}
          limb={l}
          kinds={kinds.get(l.id) ?? ''}
          season={seasons.get(l.id) ?? 'spring'}
          on={selected === l.id}
          aimed={aimed === l}
          glow={grew?.has(l.id) ?? false}
          ring={cursor === l.id}
          faint={lit != null && !lit.has(l.id)}
          kept={kept?.has(l.id) ?? false}
          sprig={small.has(l.id)}
        />
      ))}
      <path className="tree-trunk" d={trunk.body} />
      <path className="tree-grain is-lit" d={trunk.lit} />
      <path className="tree-grain is-shade" d={trunk.shade} />
      <g
        className={
          'tree-pot' + (selected === '' ? ' is-on' : '') + (cursor === '' ? ' is-ring' : '')
        }
      >
        <path
          className="tree-bowl"
          d={
            `M ${x - 156} ${POT.top + POT.rim} C ${x - 150} ${POT.top + 76} ${x - 120} ${POT.shelf - 22} ${x - 104} ${POT.shelf - 10} ` +
            `Q ${x - 98} ${POT.shelf - 6} ${x - 88} ${POT.shelf - 6} H ${x + 88} ` +
            `Q ${x + 98} ${POT.shelf - 6} ${x + 104} ${POT.shelf - 10} ` +
            `C ${x + 120} ${POT.shelf - 22} ${x + 150} ${POT.top + 76} ${x + 156} ${POT.top + POT.rim} Z`
          }
        />
        <path
          className="tree-bowl-rib"
          d={
            `M ${x - 142} ${POT.top + 48} Q ${x} ${POT.top + 66} ${x + 142} ${POT.top + 48} ` +
            `M ${x - 118} ${POT.top + 100} Q ${x} ${POT.top + 116} ${x + 118} ${POT.top + 100}`
          }
        />
        <path
          className="tree-soil"
          d={`M ${x - 152} ${POT.top + 4} Q ${x} ${POT.top - 20} ${x + 152} ${POT.top + 4} Z`}
        />
        <path
          className="tree-moss"
          d={`M ${x - 112} ${POT.top - 3} Q ${x} ${POT.top - 17} ${x + 112} ${POT.top - 3}`}
        />
        {[...bedKinds.slice(0, BED_LEAVES)].map((k, i) => (
          <use
            key={i}
            className="tree-rest"
            href={`#tol-leaf-${k}`}
            transform={`translate(${x + BED_SPOTS[i]} ${Math.round(POT.top - 8 + (BED_SPOTS[i] / 152) ** 2 * 12)}) rotate(${Math.sign(BED_SPOTS[i]) * (62 + 9 * (i % 3))}) scale(0.8)`}
          />
        ))}
        <rect
          className="tree-rim"
          x={x - POT.half}
          y={POT.top}
          width={POT.half * 2}
          height={POT.rim}
          rx={7}
        />
        <path
          className="tree-rim-lit"
          d={`M ${x - POT.half + 10} ${POT.top + 3.5} H ${x + POT.half - 10}`}
        />
        {bed > 0 && (
          <>
            <circle className="tree-bed-dot" cx={x} cy={POT.top + POT.rim + 50} r={26} />
            <text
              className="tree-bed-count"
              x={x}
              y={POT.top + POT.rim + 50}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {bed > 99 ? '99+' : bed}
            </text>
          </>
        )}
      </g>
      {aim && way && (
        <g className="tree-aim">
          <path className="tree-aim-line" d={way.d} />
          <use className="tree-aim-leaf" href={`#tol-leaf-${aim.kind}`} transform={at(way, 1)} />
        </g>
      )}
    </svg>
  )
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * The leaf shapes, drawn once and used by reference. Each grows from (0, 0) and points up.
 *
 * ⚠️ THEIR COLOURS ARE CUSTOM PROPERTIES, NOT RULES ABOUT WHERE THEY SIT. A `<use>` copies a shape
 * into a closed tree of its own, where a selector like `.is-summer .tree-leaf path` finds nothing.
 * A custom property is inherited straight through it, so `--leaf` set on a limb for its season
 * reaches every leaf that limb uses (tree.css sets them; the classes here only read them).
 *
 * A note is a plain almond leaf, a goal a small blossom, a routine a matched pair, an activity a
 * three-lobed sprig. Autumn's own leaf is narrow and notched and winter's is an outline, whatever
 * the kind: in those two seasons the shape says the season first.
 */
const Shapes = memo(function Shapes() {
  return (
    <defs>
      <radialGradient id="tol-hearth" cx="50%" cy="44%" r="50%">
        <stop className="tree-hearth-in" offset="0%" />
        <stop className="tree-hearth-out" offset="100%" />
      </radialGradient>
      <g id="tol-leaf-n">
        <path className="tree-leaf-fill" d="M 0 0 C -8 -6 -9 -19 0 -27 C 9 -19 8 -6 0 0 Z" />
        <path className="tree-leaf-vein" d="M 0 -2 L 0 -21" />
      </g>
      <g id="tol-leaf-g">
        <path className="tree-leaf-hi" d="M 0 -2 C -6 -5 -7 -14 0 -20 C 7 -14 6 -5 0 -2 Z" />
        <path
          className="tree-leaf-fill"
          d="M 0 -11 C -7 -16 -14 -13 -14 -8 C -10 -4 -4 -6 0 -11 Z"
        />
        <path className="tree-leaf-fill" d="M 0 -11 C 7 -16 14 -13 14 -8 C 10 -4 4 -6 0 -11 Z" />
        <circle className="tree-leaf-eye" cx={0} cy={-11} r={2.2} />
      </g>
      <g id="tol-leaf-r">
        <path
          className="tree-leaf-fill"
          d="M -1 -2 C -9 -5 -14 -13 -11 -20 C -5 -17 -1 -10 -1 -2 Z"
        />
        <path className="tree-leaf-hi" d="M 1 -2 C 9 -5 14 -13 11 -20 C 5 -17 1 -10 1 -2 Z" />
        <path className="tree-leaf-vein" d="M 0 0 L -6 -13 M 0 0 L 6 -13" />
      </g>
      <g id="tol-leaf-a">
        <path
          className="tree-leaf-fill"
          d="M 0 0 C -5 -5 -12 -7 -13 -14 C -8 -15 -5 -13 -3 -16 C -6 -21 -3 -27 0 -30 C 3 -27 6 -21 3 -16 C 5 -13 8 -15 13 -14 C 12 -7 5 -5 0 0 Z"
        />
        <path className="tree-leaf-vein" d="M 0 -2 L 0 -24 M 0 -11 L -7 -13 M 0 -11 L 7 -13" />
      </g>
      <g id="tol-leaf-autumn">
        <path
          className="tree-leaf-fill"
          d="M 0 0 C -7 -6 -5 -15 -8 -19 C -3 -21 -2 -25 2 -27 C 7 -21 9 -13 5 -6 C 4 -3 2 -1 0 0 Z"
        />
        <path
          className="tree-leaf-vein"
          d="M 0 -2 Q 2 -13 1 -23 M 1 -10 L -4 -14 M 2 -15 L 5 -18"
        />
      </g>
      <g id="tol-leaf-bare">
        <path className="tree-leaf-line" d="M 0 0 C -6 -5 -7 -16 0 -22 C 7 -16 6 -5 0 0 Z" />
        <path
          className="tree-leaf-line is-vein"
          d="M 0 -2 L 0 -18 M 0 -8 L -3 -11 M 0 -12 L 3 -15"
        />
      </g>
      <g id="tol-crown">
        <path className="tree-leaf-hi" d="M 0 0 C -4 -4 -4 -11 0 -14 C 4 -11 4 -4 0 0 Z" />
        <path className="tree-leaf-hi" d="M -1 -1 C -6 -2 -9 -6 -8 -10 C -4 -9 -1 -6 -1 -1 Z" />
        <path className="tree-leaf-hi" d="M 1 -1 C 6 -2 9 -6 8 -10 C 4 -9 1 -6 1 -1 Z" />
      </g>
    </defs>
  )
})

/** The soft shapes behind one big bough, in its season's colour. Nothing for a small twig. */
const Cloud = memo(function Cloud({
  limb: l,
  season,
  faint,
  kept,
}: {
  limb: LimbShape
  season: Season
  /** a search is on and did not find this branch */
  faint: boolean
  /** a branch is picked, and this is it, one above it or one inside it */
  kept: boolean
}) {
  const rounds = cloudsOf(l, bowOf(l, season))
  if (!rounds.length) return null
  return (
    <g
      className={'tree-cloud is-' + season + (faint ? ' is-faint' : '') + (kept ? ' is-kept' : '')}
    >
      {rounds.map((c, i) => (
        <circle key={i} cx={c.x} cy={c.y} r={c.r} />
      ))}
    </g>
  )
})

const at = (p: { x: number; y: number; turn: number }, scale: number) =>
  `translate(${p.x} ${p.y}) rotate(${p.turn})` + (scale === 1 ? '' : ` scale(${scale})`)

/**
 * One limb and its leaves.
 *
 * ⚠️ MEMOISED, SO PICKING A BRANCH REDRAWS THE LIMBS IT CHANGES AND NOT A HUNDRED. Each limb's
 * props are its own numbers and words, so a draw that changes none of them skips it. It takes no
 * function at all: a press is heard once, on the picture (`press` above).
 *
 * ⚠️ WHICH IS WHY A LIMB IS TOLD IT IS KEPT AND NEVER THAT IT IS DIMMED. Picking a branch steps
 * every other limb back, and "you are dimmed" would be a new prop on nearly all of them. Instead
 * the picture carries `has-pick` and the few limbs on the picked branch's line carry `is-kept`;
 * tree.css dims whatever is not kept. A pick redraws the old line and the new one.
 *
 * ⚠️ THE LEAVES SWAY AS A GROUP AND THE WOOD DOES NOT. A branch inside this one is drawn from this
 * one's tip and is not inside this group, so a limb that turned would pull away from the branches
 * growing on it. The group turns about the limb's foot, in the picture's own units.
 *
 * ⚠️ AND A GROUP THAT HOLDS ONLY BUDS IS NOT THAT GROUP: it is `tree-tips`, which nothing sways. A
 * bud turned by under a degree moves less than a pixel, and it costs what a full limb costs: on
 * the 100-branch tree 81 groups were being animated, most of them a twig's one or two buds.
 */
const Limb = memo(function Limb({
  limb: l,
  kinds,
  season,
  on,
  aimed,
  glow,
  ring,
  faint,
  kept,
  sprig,
}: {
  limb: LimbShape
  kinds: string
  season: Season
  on: boolean
  /** a waiting thing being looked at would be filed here */
  aimed: boolean
  /** something was filed here a moment ago */
  glow: boolean
  /** the list's keyboard is on this branch */
  ring: boolean
  /** a search is on and did not find this branch */
  faint: boolean
  /** a branch is picked, and this is it, one above it or one inside it */
  kept: boolean
  /** a small twig on a big tree: a bud or two at the tip in place of its leaves */
  sprig: boolean
}) {
  const bow = bowOf(l, season)
  const spine = spinePath(l, bow)
  const scale = l.depth > 2 ? 0.8 : 1
  const leaves = sprig
    ? []
    : season === 'winter'
      ? bareLeavesOn(l, kinds.length, bow)
      : leavesOn(l, kinds.length, season, bow)
  const shape = (i: number) =>
    season === 'winter' ? 'bare' : season === 'autumn' ? 'autumn' : kinds[i]
  /* nothing filed, and nothing else at the tip (summer has its crown, winter its own buds):
     one bud, so a branch made today is not drawn as dead wood */
  const fresh = !sprig && leaves.length === 0 && (season === 'spring' || season === 'autumn')
  const bud = fresh ? tipBud(l, bow) : null
  /* buds and nothing else: there is nothing here whose sway could be seen */
  const still = sprig || fresh
  return (
    <g
      className={
        'tree-limb is-' +
        season +
        (l.depth > 2 ? ' is-far' : '') +
        (on ? ' is-on' : '') +
        (ring ? ' is-ring' : '') +
        (faint ? ' is-faint' : '') +
        (kept ? ' is-kept' : '')
      }
    >
      {ring && <path className="tree-limb-ring" d={ringAround(l)} />}
      {(on || aimed) && <path className="tree-limb-halo" d={spine} strokeWidth={l.width + 16} />}
      {glow && <path className="tree-limb-glow" d={spine} strokeWidth={l.width + 24} />}
      <path className="tree-wood" d={woodPath(l, bow)} />
      {/* what a finger hits: its width is tree.css's, in screen pixels */}
      <path className="tree-hit" d={spine} />
      <g
        className={still ? 'tree-tips' : 'tree-foliage'}
        style={
          still
            ? undefined
            : {
                transformOrigin: `${l.x1}px ${l.y1}px`,
                animationDelay: `-${(seedOf(l.id) * 6).toFixed(1)}s`,
              }
        }
      >
        {leaves.map((p, i) => (
          <use
            key={i}
            className="tree-leaf"
            href={`#tol-leaf-${shape(i)}`}
            transform={at(p, scale)}
          />
        ))}
        {bud && <circle className="tree-bud is-new" cx={bud.x} cy={bud.y} r={4.5 * scale} />}
        {sprig &&
          sprigOn(l, bow).map((p, i) => (
            <circle key={i} className="tree-bud is-sprig" cx={p.x} cy={p.y} r={4.5} />
          ))}
        {!sprig && season === 'summer' && (
          <use
            className="tree-crown"
            href="#tol-crown"
            transform={at({ x: l.x2, y: l.y2, turn: tipTurn(l, bow) }, scale)}
          />
        )}
        {!sprig &&
          season === 'autumn' &&
          fallenUnder(l, leaves.length, bow).map((p, i) => (
            <use key={i} className="tree-fallen" href="#tol-leaf-autumn" transform={at(p, 0.8)} />
          ))}
        {!sprig &&
          season === 'winter' &&
          budsOn(l, bow).map((p, i) => (
            <circle key={i} className="tree-bud" cx={p.x} cy={p.y} r={3.2} />
          ))}
      </g>
    </g>
  )
})
