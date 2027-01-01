import { readDrawing, type Drawing } from '../draw/strokes'
import { inkBox } from '../pets/rig'
import { ASPECT } from './strike'
import { PARK, VIEW, type Spot } from './walk'
import { readZone } from './zone'
import type { Place, PlaceKind } from './mapOf'

/**
 * A map as a list of things you placed, rather than a drawing read for layer names.
 *
 * ⚠️ WHY THIS EXISTS ALONGSIDE mapOf. That reader takes a drawing and treats each named layer
 * as one place, which was cheap to build because the paint room already had layers and names —
 * and is the wrong container for a map. Asked for as wanting to "draw things and then stamp
 * them all over", which layers cannot do: twenty rocks would be twenty layers against a cap of
 * twenty-four, and each one would have to be named again. An instance list has no such ceiling
 * and nothing to name twice.
 *
 * ⚠️ AND IT CARRIES ITS OWN ART. The pieces point at drawings kept WITH the map rather than at
 * the gallery by name. Both were on the table: a reference would mean editing a rock updated
 * every map that used it, which is lovely right up until somebody renames or deletes it and a
 * map loses its ground. Keeping copies makes a map a complete thing that cannot be broken from
 * outside — and costs nothing per stamp, because the palette is per map and the pieces are
 * indices into it, so fifty rocks are fifty positions and one drawing.
 */

/** one thing, placed */
export type Piece = {
  /** which of the map's own drawings this is — an index into `palette` */
  art: number
  /** where its middle sits, in world units across the whole park */
  at: Spot
  /**
   * How wide it is, in WORLD UNITS.
   *
   * ⚠️ SAID ONCE, HERE, AND CONVERTED ONLY IN placesOf. The old reader stored this as
   * `Place.size`, which is a radius in screen-HEIGHTS, and computed it as a full width in
   * screen-WIDTHS — two conversions missing at once, and because a half and a sixteen-tenths
   * very nearly cancel, the result was 25% out rather than obviously broken. A number whose
   * unit is only implied is a number that gets multiplied by the wrong thing eventually.
   */
  wide: number
  kind: PlaceKind
  /** how high you stand on it, in pet-heights; 0 is the grass */
  top: number
  /**
   * That this stamp is ALIVE, and what it comes in as.
   *
   * ⚠️ A SEPARATE FIELD FROM `kind`, NOT TWO MORE KINDS. A kind says how a place is drawn and
   * what you can stand on — it feeds placesOf and solid.ts — and a creature is neither of those
   * things. Folding "minion" into that list would have every wall-and-pond reader quietly
   * inherit a case it has no answer for, which is how a boss ends up being something you climb.
   *
   * ⚠️ ABSENT MEANS SCENERY, so every map ever saved is unchanged and the common case costs
   * nothing to store — see `tight`, which only writes the seventh number when there is one.
   */
  life?: Life
}

/**
 * ⚠️ WHAT A ROLE IS: how MUCH of a creature you get, from the same drawing — see minionOf,
 * which takes the boss's art and gives back something smaller and quicker. So a stamp says
 * which drawing and which role, and nothing here needs a second picture.
 */
export type Life = 'minion' | 'boss'

/**
 * A way out, and where it goes.
 *
 * ⚠️ IT POINTS AT A NAME, NOT AT A MAP. Every other reference in this format was
 * deliberately avoided — the palette carries whole drawings rather than pointing at the
 * gallery, precisely so a map cannot be broken from outside. A door cannot work that way: the
 * thing it leads to is another map, and copying it in would copy its doors, and theirs.
 *
 * ⚠️ SO IT IS ALLOWED TO DANGLE, AND THAT IS THE DESIGN RATHER THAN A GAP. Maps are
 * one-name-one-thing, so a name is a stable handle; delete the map it leads to and the door
 * stays, leading nowhere, and says so when you walk into it. The alternative — deleting doors
 * that point at a deleted map — would reach into every other map from a delete button, and
 * would quietly destroy work when somebody renames rather than removes.
 */
export type Door = {
  /** the middle of it, in world units across the whole park */
  at: Spot
  /** how wide, in world units — the same unit Piece.wide uses */
  wide: number
  /**
   * the NAME of the map it leads to.
   *
   * ⚠️ A NAME IN THE COLLECTION OF WHOEVER DREW THIS MAP, which is why a hosted park resolves
   * a door against the HOST's maps and not the walker's — your door to "the caves" means
   * nothing in my account. One map's doors only ever make sense inside one person's set, so
   * the host's set is the only one that can be consistent for everybody at once. See
   * doorMeans in room.ts.
   */
  to: string
}

export type MapDoc = {
  v: 1
  name: string
  /** the drawings this map is made of, kept with it */
  palette: Drawing[]
  pieces: Piece[]
  /**
   * What is painted on the ground, under every piece — one drawing across the whole world.
   *
   * ⚠️ BECAUSE STAMPING IS NOT DRAWING, and only one of the two was here. Asked for as
   * "raw drawing on a massive map", and reported the short way round as the paint tools not
   * working in the map editor — which was true: the editor was a field you pressed, with no
   * surface to draw on at all. A stamp is a thing somebody made ONCE and repeated; a path
   * worn through grass, a shoreline, a patch of sand are none of them things you make once.
   *
   * ⚠️ AND IT IS A Drawing, SO IT COSTS NOTHING NEW. Same strokes, same reader, same
   * renderer, same packing — the ground is drawn by paintDrawing exactly as a creature is.
   * A bitmap here would have been the one thing in this project that could not be resized,
   * could not be undone with pop(), and could not fit in a hundred kilobytes.
   *
   * ⚠️ ITS PAPER IS THE WORLD, which is the whole reason MAP_GUIDE.paper exists. Points are
   * fractions of the world the same way a Piece's `at` is, so a stroke at 0.5,0.5 is the
   * middle of the park — and `ratio` is the world's own shape, so a circle stays a circle.
   */
  ground: Drawing | null
  /**
   * Where you land when you walk in, or null for the room to decide.
   *
   * ⚠️ BECAUSE THE GUESS CAN ONLY EVER BE A GUESS. Without one, the park starts you at
   * the average of everything placed — which cannot strand you, and that is the whole of what
   * it is good for. A map of two clusters starts you between them, in the empty middle; a map
   * with a gate at one end starts you nowhere near the gate. Saying where a map begins is a
   * thing only the person who drew it knows.
   *
   * ⚠️ A POINT, AND THE ROOM SPREADS AROUND IT. Asked for as a spawn AREA, and an area
   * is what it has to become on arrival anyway — two people landing on one pixel is the bug
   * the random spread already exists to stop. So this is the middle of that spread rather than
   * a second rectangle to draw and keep in step.
   */
  spawn: Spot | null
  /**
   * Where you may not walk, painted as a grid — see zone.ts, which owns the format.
   *
   * ⚠️ PACKED EVEN IN MEMORY, unlike every other field here. The other parts of a map
   * are the shapes you worked with; this is 23040 cells, and the editor keeps the Uint8Array it
   * is painting while the document keeps the string. Storing the array would mean a MapDoc that
   * cannot be compared, cannot be JSON'd without a custom step, and has a mutable buffer inside
   * a value everything else treats as frozen.
   */
  block: string | null
  doors: Door[]
}

/**
 * A picture's own shape, width over height. One that makes no sense counts as square, which is
 * the rule the map maker draws by.
 */
export const ratioOf = (art: Drawing | undefined): number =>
  art && art.ratio > 0.05 && art.ratio < 20 ? art.ratio : 1

/**
 * The same drawing with the empty paper around it taken off.
 *
 * ⚠️ BECAUSE A STAMP IS THE THING, NOT THE PAGE IT WAS DRAWN ON. Somebody draws a small
 * tree in the corner of a big sheet, stamps it, and gets a mostly-empty square with a tree in
 * one corner of it — the transparent paper is placed just as faithfully as the ink. Reported
 * exactly that way. A creature does not have this problem because the pet renderer already
 * crops to the ink; a map piece had nothing doing that for it.
 *
 * ⚠️ TIGHT, WITH NO HEADROOM. inkBox's `room` adds 12% for a creature to animate inside;
 * a rock does not flap, and the headroom would be exactly the empty margin this exists to
 * remove.
 *
 * ⚠️ AND THE STROKE WIDTHS COME WITH IT. `w` is a fraction of the SHORT SIDE, so cropping
 * the paper without rescaling it makes every line thinner in proportion — zoom into a quarter
 * of a page and the same line is a quarter as thick relative to what is around it. The factor
 * is the short side before over the short side after, which is 1 when nothing was cropped.
 */
export function cropToInk(d: Drawing): Drawing {
  const b = inkBox(d, [], false)
  if (!b) return d
  const bw = b.x1 - b.x0
  const bh = b.y1 - b.y0
  if (!(bw > 0) || !(bh > 0)) return d
  /* already tight: nothing to gain, and a no-op keeps the palette's identity checks simple */
  if (bw > 0.985 && bh > 0.985) return d
  const ratio = ratioOf(d)
  const shortBefore = Math.min(ratio, 1)
  const shortAfter = Math.min(bw * ratio, bh)
  const fat = shortAfter > 0 ? shortBefore / shortAfter : 1
  return {
    ...d,
    ratio: (ratio * bw) / bh,
    strokes: d.strokes.map((k) => ({
      ...k,
      w: k.w * fat,
      /* every pair in `p` is a point, including a fill's recorded region — see paintStroke */
      p: k.p.map((n, i) => (i % 2 === 0 ? (n - b.x0) / bw : (n - b.y0) / bh)),
    })),
  }
}

const MAX_PALETTE = 24

/**
 * ⚠️ FOUR HUNDRED WAS A NUMBER FOR CLICKING, AND THE BRUSH BROKE IT IMMEDIATELY. A
 * press put one thing down, so four hundred was more than anybody would ever place by hand;
 * a drag puts down ten a second, and it was reported as being hit straight away. What actually
 * costs is bytes on a 200KB map and boxes to collide against — the drawing is in the palette
 * and fifty copies of it are fifty positions, which is why the number can move at all.
 *
 * ⚠️ AND IT ONLY FITS BECAUSE OF `tight`. Written as objects a piece is about sixty-six
 * characters, so two thousand of them is 132KB of a 200KB budget with the pictures still to
 * pay for. As six numbers it is twenty-one, and the same two thousand is 42KB.
 */
export const MAX_PIECES = 2000

/**
 * ⚠️ APPEND ONLY, NEVER REORDER — the same rule TOOLS carries, for the same reason. A
 * packed piece stores its kind as an INDEX into this list, so moving an entry turns every wall
 * anybody has saved into a pond.
 */
const KINDS: PlaceKind[] = ['pond', 'grove', 'ring', 'rocks', 'wall', 'flat']

/**
 * ⚠️ APPEND ONLY, like KINDS, and INDEX 0 IS "NOT ALIVE". A packed piece carries this as its
 * seventh number, which every map saved before creatures existed simply does not have — so the
 * missing value has to mean scenery, and that is what 0 is for. Reordering this would turn
 * somebody's minions into bosses.
 */
const LIVES: Array<Life | ''> = ['', 'minion', 'boss']

/**
 * How many doors a map may have.
 *
 * ⚠️ SMALL ON PURPOSE. A door is a thing you look for and walk to, and a map with
 * thirty of them is not a place, it is a menu. Eight is more than any hand-drawn map has used.
 */
const MAX_DOORS = 8
/**
 * The longest a map's name — or a door's reference to one — may be.
 *
 * ⚠️ IT IS EXPORTED BECAUSE IT TRAVELS NOW. A door's target goes over the relay when a guest
 * asks the host to open one, and a cap typed in again at the far end is a cap free to disagree
 * with this one. CLAUDE.md: a bound written beside the table that owns the answer will agree
 * with the bug. This is the table.
 */
export const MAP_NAME_MAX = 40

const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback

/**
 * A piece as six numbers.
 *
 * ⚠️ BECAUSE THE KEYS WERE BIGGER THAN THE VALUES. `{"art":0,"at":{"x":0.1234,"y":0.5678},
 * "wide":0.0366,"kind":"flat","top":0}` is sixty-six characters of which eleven are the actual
 * numbers; the rest is the same five words repeated once per rock. Asked for as a smart way to
 * save space after the brush hit the piece limit in a few seconds, and this is where the space
 * was — not in what a map contains, in how it was spelled.
 *
 * ⚠️ AND QUANTISED, WHICH IS THE OTHER HALF. A position is stored to one part in ten thousand
 * of the world, which is a third of a pixel on a phone and far finer than anything a hand
 * places; a width to one in a hundred thousand; a height to one in a hundred of a creature.
 * Full doubles would have put `0.30000000000000004` in the file more than once.
 *
 * ⚠️ AND THE OLD SHAPE STILL READS. Every map saved before this is objects, and `loose` below
 * takes either — a format that could not read its own past would be a format that eats work.
 */
const tight = (p: Piece): number[] => {
  const six = [
    p.art,
    Math.round(p.at.x * 1e4),
    Math.round(p.at.y * 1e4),
    Math.round(p.wide * 1e5),
    Math.max(0, KINDS.indexOf(p.kind)),
    Math.round(p.top * 100),
  ]
  /* ⚠️ the seventh only when it is alive, so a map of scenery packs to exactly what it always
     did and nobody's saved map grows a column of zeroes — see LIVES */
  const life = p.life ? LIVES.indexOf(p.life) : 0
  return life > 0 ? [...six, life] : six
}

export const packPieces = (pieces: Piece[]): number[][] => pieces.map(tight)

/**
 * Which frame of an animated stamp is showing, and when.
 *
 * ⚠️ HERE BECAUSE TWO RENDERERS HAVE TO AGREE. The park bakes every stamp onto one canvas and so
 * does the map maker, for the same reason and with the same code shape — so the frame each one
 * lands on is a fact about the MAP rather than about either canvas. Written twice it would drift,
 * and the drift would show up as a piece that animates differently while you place it than it
 * does when you walk it, which is the most confusing possible version of this feature.
 *
 * ⚠️ THE PHASE COMES FROM THE PIECE'S POSITION, so a lake of identical water does not pulse as
 * one tile — and position is the only source that agrees on every MACHINE as well. A random
 * phase, or one taken from insertion order, would give two people in the same park two
 * different-looking maps, and the park's whole bargain is that being in one room means standing
 * on one drawing.
 *
 * ⚠️ AND THE CLAMP IS THE CREATURES' CLAMP — see pets/paint.ts, which reads `fps` the same way.
 * A drawing that did not say gets eight and nothing gets to ask for four hundred.
 */
export function stampFrame(frames: number, fps: number | undefined, at: Spot, t: number): number {
  if (!(frames > 1)) return 0
  const rate = Math.max(1, Math.min(24, fps ?? 8))
  const n = Math.abs(Math.sin(at.x * 127.1 + at.y * 311.7) * 43758.5453)
  const phase = n - Math.floor(n)
  const i = Math.floor(t * rate + phase * frames) % frames
  /* a negative t would wrap the wrong way, and a clock is not this function's to trust */
  return i < 0 ? i + frames : i
}

/* ⚠️ omitted rather than set to undefined, so a scenery piece is === what it has always been
   and the packed form of a re-read map is byte-identical to what was written */
const livePart = (life: Life | '' | undefined): { life?: Life } => (life ? { life } : {})

const loose = (raw: unknown): Piece | null => {
  if (Array.isArray(raw)) {
    const [art, x, y, wide, kind, top, life] = raw
    if (typeof art !== 'number' || typeof wide !== 'number') return null
    const w = num(wide, 1, 1e5, 0) / 1e5
    if (!(w > 0)) return null
    return {
      art: Math.round(num(art, 0, MAX_PALETTE - 1, -1)),
      at: { x: num(x, 0, 1e4, 5e3) / 1e4, y: num(y, 0, 1e4, 5e3) / 1e4 },
      wide: w,
      kind: KINDS[Math.round(num(kind, 0, KINDS.length - 1, KINDS.length - 1))] ?? 'flat',
      top: num(top, 0, 400, 0) / 100,
      /* absent on every map saved before creatures, which reads as scenery — see LIVES */
      ...livePart(LIVES[Math.round(num(life, 0, LIVES.length - 1, 0))]),
    }
  }
  if (!raw || typeof raw !== 'object') return null
  const p = raw as Record<string, unknown>
  const at = p.at as { x?: unknown; y?: unknown } | undefined
  const wide = num(p.wide, 0.001, 1, 0)
  if (!(wide > 0)) return null
  return {
    art: Math.round(num(p.art, 0, MAX_PALETTE - 1, -1)),
    at: { x: num(at?.x, 0, 1, 0.5), y: num(at?.y, 0, 1, 0.5) },
    wide,
    kind: KINDS.includes(p.kind as PlaceKind) ? (p.kind as PlaceKind) : 'flat',
    top: num(p.top, 0, 4, 0),
    ...livePart(LIVES.includes(p.life as Life) ? (p.life as Life) : ''),
  }
}

/**
 * Read one, from anywhere.
 *
 * ⚠️ VALIDATED ON THE WAY OUT AS WELL AS IN, which is the rule the gallery states and the
 * reason it states it: localStorage is editable by anything on this origin, so what a trusted
 * path wrote is not necessarily what comes back. Every drawing in the palette goes through
 * readDrawing, which is the security boundary for art and already refuses everything it should.
 */
export function readMapDoc(v: unknown): MapDoc | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (!Array.isArray(o.palette) || !Array.isArray(o.pieces)) return null

  const palette: Drawing[] = []
  for (const raw of o.palette.slice(0, MAX_PALETTE)) {
    const art = readDrawing(raw)
    if (art && art.strokes.length) palette.push(art)
  }

  /* ⚠️ readDrawing, which caps strokes and points and refuses everything it should — the
     ground is ink from the same boundary as every other drawing, not a special case */
  const read = o.ground ? readDrawing(o.ground) : null
  const ground = read && read.strokes.length ? read : null

  const pieces: Piece[] = []
  for (const raw of o.pieces.slice(0, MAX_PIECES)) {
    const p = loose(raw)
    /* a piece pointing at a drawing that did not survive validation is a piece with no picture */
    if (!p || p.art < 0 || p.art >= palette.length) continue
    pieces.push(p)
  }
  /* ⚠️ EITHER ONE IS A MAP. It used to insist on pieces, which was right when stamping was
     the only thing this room could do; a map that is a painted island and nothing else is a
     map, and refusing it would have silently eaten somebody's drawing on the way back in. */
  if (!pieces.length && !ground && !readZone(o.block)) return null

  const at = o.spawn as { x?: unknown; y?: unknown } | undefined
  const spawn =
    at && typeof at === 'object' && typeof at.x === 'number' && typeof at.y === 'number'
      ? { x: num(at.x, 0, 1, 0.5), y: num(at.y, 0, 1, 0.5) }
      : null

  /* readZone is the boundary: wrong length, wrong alphabet and wrong type all come back null */
  const block = readZone(o.block) ? (o.block as string) : null

  const doors: Door[] = []
  if (Array.isArray(o.doors))
    for (const raw of o.doors.slice(0, MAX_DOORS)) {
      if (!raw || typeof raw !== 'object') continue
      const d = raw as Record<string, unknown>
      /* somebody else's string, and it is about to be looked up and shown on the field */
      if (typeof d.to !== 'string' || !d.to.trim()) continue
      const at = d.at as { x?: unknown; y?: unknown } | undefined
      doors.push({
        at: { x: num(at?.x, 0, 1, 0.5), y: num(at?.y, 0, 1, 0.5) },
        wide: num(d.wide, 0.004, 0.5, 0.05),
        to: d.to.slice(0, MAP_NAME_MAX).trim(),
      })
    }

  const name = typeof o.name === 'string' ? o.name.slice(0, MAP_NAME_MAX).trim() : ''
  return { v: 1, name: name || 'Map', palette, pieces, ground, spawn, block, doors }
}

/**
 * Half a stamp's width and half its height as drawn, both in screen-heights.
 *
 * ⚠️ TWO NUMBERS, BECAUSE `wide` IS A FRACTION OF THE WORLD'S WIDTH AND ONLY ITS WIDTH. The same
 * fraction of the world's height is a shorter thing to look at, and a stamp's box used half of
 * `wide` both ways: every solid picture was a wall five eighths as tall as it was wide, whatever
 * had been drawn. So the height is asked for here, from the picture, and comes back in the unit
 * the width does.
 */
const radiusOf = (p: Piece): number => ((p.wide * PARK.across) / 2) * ASPECT
const halfOf = (doc: MapDoc, p: Piece): number => radiusOf(p) / ratioOf(doc.palette[p.art])

/**
 * How big the world has to be to hold what was placed.
 *
 * ⚠️ COMPUTED, NOT STORED, so "it expands as far as you draw" is a fact about the pieces
 * rather than a second number that can disagree with them. Move the furthest rock back and the
 * world shrinks again, which is the same answer read the other way round.
 *
 * ⚠️ AND NEVER SMALLER THAN THE PARK EVERYBODY SHARES. A map with three things near the middle
 * is still somewhere to walk, and a world that hugged them would be a field with no room to run
 * up to anything.
 */
export function worldOf(doc: MapDoc): { across: number; down: number } {
  let x1 = 0
  let y1 = 0
  for (const p of doc.pieces) {
    x1 = Math.max(x1, p.at.x + p.wide / 2)
    y1 = Math.max(y1, p.at.y + halfOf(doc, p) * VIEW.h)
  }
  return {
    across: Math.max(PARK.across, Math.ceil(x1 * PARK.across)),
    down: Math.max(PARK.down, Math.ceil(y1 * PARK.down)),
  }
}

/**
 * The pieces as the places the park already knows how to walk.
 *
 * ⚠️ THE ONE PLACE A WIDTH BECOMES A `size`, and the only reason this function exists rather
 * than the editor writing `size` directly. `Place.size` is a RADIUS in screen-HEIGHTS: the
 * renderer draws `(size * 2) / ASPECT` of the field's width. So a width in world units becomes
 *
 *     size = wide * PARK.across * ASPECT / 2
 *
 * — across to turn world units into screenfuls, ASPECT to turn a width into a height, and the
 * half to turn a diameter into a radius. Written out, because the last version of this had two
 * of those three missing and nearly cancelling.
 *
 * ⚠️ AND THE ONE PLACE A STAMP'S HEIGHT IS WORKED OUT, from the picture's own shape: `half`, in
 * the unit `size` is in. The drawing, the wall, the part you can stand on, "You are at" and what
 * a blow rocks all read that one number, because they have to change together. The park used to
 * draw every stamp square, which hid that its walls were not: with only the drawing put right, a
 * wide fence would have stopped people at nothing, above it and below it.
 */
/**
 * ⚠️ SCENERY ONLY. A stamp with a `life` on it is a creature, and a creature is not a place:
 * it must not be collided with, stood on, drawn as a mound, or named in the landmark list you
 * can tell a friend to meet you at. Everything downstream of this function — solid.ts, the
 * marks, the camera's idea of what is around you — is about ground, so the filter belongs here
 * rather than as a case in each of them.
 */
export function placesOf(doc: MapDoc): Place[] {
  return doc.pieces
    .filter((p) => !p.life)
    .map((p, i) => {
      const half = halfOf(doc, p)
      /* the box is in world units and always has been — see solid.ts, where a wall is its box.
         A half of each, and not one number for both: see halfOf */
      const hw = p.wide / 2
      const hh = half * VIEW.h
      return {
        /* ⚠️ unique, because a Mark is keyed by name and two rocks are two things. The index is
         what makes fifty copies of one drawing fifty separate places you can stand on. */
        name: `${doc.palette[p.art]?.name || 'place'} ${i + 1}`,
        at: p.at,
        size: radiusOf(p),
        half,
        kind: p.kind,
        top: p.top,
        box: { x0: p.at.x - hw, y0: p.at.y - hh, x1: p.at.x + hw, y1: p.at.y + hh },
        /* ⚠️ AND THE PICTURE ITSELF, which is the whole point of stamping one. Without this the
         park draws its own mound for the kind and the drawing never appears anywhere but the
         editor — two views of one map that do not agree. */
        art: doc.palette[p.art],
      }
    })
}

/**
 * The creatures somebody stamped, ready for the room to stand up.
 *
 * ⚠️ IT HANDS BACK THE DRAWING, NOT AN INDEX, because the caller is the park and the park has
 * no business knowing a map has a palette. Everything it needs to make a minion or a boss —
 * minionOf and makeBoss both take a Drawing — is in what comes back.
 *
 * ⚠️ AND IT DROPS A PIECE WHOSE ART IS MISSING rather than handing back a hole. A palette index
 * is validated on read, but a map edited by hand in localStorage can still point past the end,
 * and "the room crashed walking into a map" is a worse answer than "that one did not appear".
 */
export function livesOf(doc: MapDoc): Array<{ art: Drawing; at: Spot; wide: number; as: Life }> {
  const out: Array<{ art: Drawing; at: Spot; wide: number; as: Life }> = []
  for (const p of doc.pieces) {
    if (!p.life) continue
    const art = doc.palette[p.art]
    if (!art) continue
    out.push({ art, at: p.at, wide: p.wide, as: p.life })
  }
  return out
}
