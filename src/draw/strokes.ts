import { packDense, unpackDense } from './dense'
import { glowPad, neonGlow } from './neon'
import { dripsFrom } from './drip'
import { readHolds, ticksOf } from './frames'
import { furFrom } from './fur'
/**
 * A drawing, as the things you did rather than the pixels they left.
 *
 * ⚠️ STROKES, NOT A BITMAP — the same decision that made the instrument work, for the same
 * reasons. A song there is notes rather than audio; a picture here is a list of operations rather
 * than an image, and every property that made songs cheap falls out again:
 *
 *   · A drawing is a few kilobytes, so it fits in a profile block with no image hosting, no
 *     upload, no storage bill and no CDN.
 *   · Multiplayer is broadcasting the operation you just did — about eighty bytes — instead of
 *     syncing a canvas. The party channel already carries notes; strokes are the same shape.
 *   · It redraws at any size, so a thumbnail and a full-screen view come from one source.
 *   · Undo is `pop()`.
 *   · Alpha is just a number on a stroke, rather than a second image to composite.
 *
 * The honest cost is that this is not a pixel editor: there is no per-pixel eraser, no colour
 * picker sampling the canvas, no filters. FILL is the interesting exception and the reason this
 * can still feel like Paint — a fill is recorded as an OPERATION (a point and a colour) and
 * flood-filled at replay time. Replayed in order over the same starting canvas it is
 * deterministic, so it behaves like a stored pixel edit while staying a few bytes.
 *
 * ⚠️ Coordinates are 0–1, not pixels. A drawing made in a small window and shown full width has
 * to be the same drawing; storing pixels would make the canvas size part of the artwork and every
 * replay a guess about what it was drawn at.
 */

export type Tool =
  | 'brush'
  | 'eraser'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'fill'
  | 'spray'
  | 'marker'
  | 'nib'
  | 'pencil'
  | 'star'
  | 'arrow'
  | 'crayon'
  | 'neon'
  | 'triangle'
  | 'ember'
  | 'vine'
  | 'comet'
  | 'text'
  | 'drip'
  | 'fur'

/**
 * Tools that are no longer OFFERED, but are still drawn.
 *
 * ⚠️ THEY CANNOT BE DELETED, and the reason is two lines up from TOOL_ORDER: a packed stroke
 * stores its tool as an INDEX into TOOLS. Removing an entry shifts every tool after it, so every
 * drawing anybody has ever saved would silently repaint with the wrong tools — a brush stroke
 * becoming an eraser, and the picture gone with no error to explain it. The same rule that says
 * new tools go on the end says old ones stay where they are.
 *
 * So retiring is a PALETTE decision, not a format one: gone from the picker, still rendered
 * perfectly wherever one was already drawn, and still readable from a file. Putting one back is
 * deleting a line here.
 */
export const RETIRED_TOOLS = new Set<Tool>(['ember', 'vine'])

export const TOOLS: Array<[Tool, string, string]> = [
  ['brush', '🖌', 'Brush'],
  ['eraser', '🧽', 'Eraser'],
  ['line', '╱', 'Line'],
  ['rect', '▭', 'Box'],
  ['ellipse', '◯', 'Ellipse'],
  ['fill', '🪣', 'Fill'],
  ['spray', '💨', 'Spray'],
  ['ember', '🔥', 'Ember'],
  ['vine', '🌿', 'Vine'],
  ['comet', '☄', 'Comet'],
  ['marker', '🖍', 'Marker'],
  ['nib', '✒', 'Nib'],
  ['pencil', '✏', 'Pencil'],
  ['star', '⭐', 'Star'],
  ['arrow', '↗', 'Arrow'],
  ['crayon', '🖤', 'Crayon'],
  ['neon', '💡', 'Neon'],
  ['triangle', '△', 'Triangle'],
  /* ⚠️ ON THE END, like everything after it will be — see TOOL_ORDER. */
  ['text', 'T', 'Text'],
  /* ⚠️ AND SO IS THIS ONE. Wet ink that runs — see drip.ts, which holds the physics and the
     reason it is a pure function of the points rather than a live simulation. */
  ['drip', '💧', 'Drip'],
  /* ⚠️ AND THIS ONE. Fur that lies the way your hand went — see fur.ts. */
  ['fur', '🦔', 'Fur'],
]

/** How many mirrored copies a stroke is drawn as. 0 or 1 is "just the one". */
export const SYMMETRIES = [0, 2, 4, 6, 8, 12] as const
/** Fading copies trailing a stroke. 0 is just the one. */
export const ECHOES = [0, 1, 2, 3, 5] as const

export type Stroke = {
  t: Tool
  /**
   * Kaleidoscope segments for THIS stroke.
   *
   * ⚠️ Per stroke, not per drawing, because symmetry is something you switch on and off while
   * working — half a picture mirrored and half of it freehand is the normal way to use it, and a
   * single setting for the whole file could not express that.
   *
   * ⚠️ Stored as ONE NUMBER, not as copies of the stroke. Saving the mirrored copies would
   * multiply the file by up to twelve and freeze the symmetry into the geometry, so it could
   * never be changed or turned off afterwards. The copies are made at drawing time, which is the
   * same reason this format keeps strokes instead of pixels.
   */
  k?: number
  /**
   * How many fading copies trail behind the stroke, along the direction it was drawn.
   *
   * ⚠️ the offset comes from the stroke's OWN direction, first point to last, not from a
   * fixed diagonal. A fixed offset is a drop shadow and looks pasted on; following the gesture
   * makes it read as motion, which is the thing worth having.
   */
  e?: number
  /** css colour; ignored by the eraser */
  c: string
  /** 0–1 */
  a: number
  /** brush width as a fraction of the canvas's short side, so it scales with the picture */
  w: number
  /**
   * Which layer this stroke sits on, low to high. Absent means the bottom one.
   *
   * ⚠️ LAYERS AND FRAMES ARE THE SAME MECHANISM, which is why they are two plain numbers on
   * a stroke rather than nested arrays of strokes. Nesting would have meant a second shape for
   * every reader, packer, validator and the multiplayer path to learn, and cut/copy/paste would
   * have had to move strokes between containers. As numbers, a layer is "sort by this" and a
   * frame is "filter by that", the file stays one flat list, and every existing reader keeps
   * working because both fields are optional.
   */
  l?: number
  /**
   * Which animation frame this stroke belongs to, or ABSENT for every frame.
   *
   * ⚠️ "ON NO FRAME" IS THE USEFUL CASE, not an edge case. A stroke with no frame shows on
   * all of them, so the background you draw once and animate a character over is simply a stroke
   * that never picked a frame. That falls out of making the field optional, and it is exactly
   * what a static layer is for — so animating gets a background for free rather than by copying
   * it into all twenty frames, which is also what keeps the file small enough to publish.
   */
  f?: number
  /**
   * A name for this stroke while the program is running. NEVER SAVED.
   *
   * ⚠️ It exists so drawing together can say "take back the one I called this". Only finished
   * strokes were ever sent, so an undo was private: your copy lost the line, everybody else kept
   * it, and the two pictures disagreed from then on with nothing on screen to say so.
   *
   * ⚠️ It does not reach a file, and that is by construction rather than by remembering to strip
   * it: packDrawing lists the fields it writes, and readStroke lists the fields it reads, so a
   * property neither mentions cannot travel to disk or arrive from one.
   */
  id?: string
  /**
   * The words, for the text tool. Absent on every other stroke.
   *
   * ⚠️ THE ONLY THING IN THIS FORMAT THAT IS NOT A NUMBER, and it is worth saying why it is
   * allowed to be. Everything else about a stroke is geometry, which is what lets a drawing be
   * scaled, rotated, mirrored and echoed by arithmetic on `p` alone. Words cannot be reached that
   * way: a letter shape belongs to a font on the reader's machine, and the alternative — turning
   * typed words into outlines at placement time — would make them uneditable, enormous, and
   * different on every device that has a different font.
   *
   * ⚠️ SO THE GEOMETRY STAYS IN `p` AND ONLY THE CONTENT IS HERE. A text stroke is two points,
   * the baseline its words sit along, and the words are scaled to span it. That means the
   * selection tool's scale and rotate already work on text with no special case: they transform
   * two points, and the words follow. Nothing else in this file had to learn about text.
   */
  x?: string
  /** flat [x, y, x, y, …] in 0–1 space — two points for line/rect/ellipse/text, one for fill */
  p: number[]
}

/** The guide layers of a drawing, held apart from it — see Drawing.guide and guides.ts. */
export type Guide = {
  /** which layers they are, by index */
  layers: number[]
  /** what each is called, in the same order */
  names: string[]
  /** what is drawn on them, each stroke still saying which layer it is on */
  strokes: Stroke[]
}

export type Drawing = {
  v: 1
  name: string
  /** the shape of the page it was made on, so a replay knows its proportions */
  /**
   * The paper's shape as WIDTH OVER HEIGHT — 1.5 is a landscape 3:2, 0.75 is a portrait 3:4.
   *
   * ⚠️ Say it here because it was not said anywhere, and two readers had guessed the other way
   * round. PaintRoom writes w/h (see drawingRef), every drawing ever saved holds w/h, and the
   * profile block and the sprite baker were both computing height as width TIMES this — which
   * turns a wide picture into a tall thin one and a tall one into a wide one. Reported as art
   * coming out taller and skinnier than it was drawn.
   *
   * Height from a width is therefore `w / ratio`, never `w * ratio`.
   */
  ratio: number
  /**
   * What sits BEHIND the paint, or null for nothing.
   *
   * ⚠️ It is not a stroke, and that is the whole point. Erasing is destination-out, so a
   * background painted INTO the picture would be erased along with everything on top of it —
   * rub out a line over a black backdrop and you would punch a hole through to the page. Keeping
   * it behind the canvas means the eraser takes away paint and reveals the backdrop, which is
   * what erasing means everywhere else.
   */
  bg: string | null
  /** layer names, bottom first. Absent or short means the rest are unnamed. */
  layers?: string[]
  /** frames a second when this is played back */
  fps?: number
  /**
   * What KIND of hit each part throws, when its owner has said — part word to shape name.
   *
   * ⚠️ PLAIN STRINGS, BECAUSE THIS FILE MUST NOT KNOW WHAT THEY MEAN. The shapes and the
   * part kinds both live in the pets module, and rig.ts already imports from here — typing this
   * against PartKind or HitShape would make the dependency a circle. So the drawing carries the
   * map and the module that understands attacks does the understanding, which is the same split
   * layer NAMES already follow: a layer called "wing" means nothing here either.
   *
   * ⚠️ ABSENT MEANS THE DRAWING DECIDES, which is what it did before any of this existed.
   * Every creature made until now has no map, and must keep fighting exactly as it did.
   */
  hits?: Record<string, string>
  /**
   * What each LAYER acts like, overriding what it is called — keyed by layer index.
   *
   * ⚠️ THE NAME IS THE LOOK AND THIS IS WHAT IT IS, which is the split that was asked for: "in
   * some scenarios you want the animation of a layer over drawing whatever it is". Widening the
   * word list covers the common case — a cape flaps now because `cape` reads as a wing — but a
   * sword that should flap has no word, and never will without lying about what it is.
   *
   * ⚠️ ABSENT MEANS THE NAME DECIDES, exactly as an absent `hits` means the drawing decides. Not
   * a map of every layer saying what it already says: nothing stored is what keeps every creature
   * made before today animating, fighting and stacking precisely as it did.
   *
   * ⚠️ BY LAYER, NOT BY KIND, which is the one place it differs from `hits`. Two layers can both
   * read as `body` and want different things of it, and the thing being overridden IS the kind,
   * so keying by kind could not express a change at all.
   */
  acts?: Record<string, string>
  /**
   * What each FRAME is a pose of, keyed by frame index — a state's picture.
   *
   * ⚠️ A STATE IS A WHOLE-BODY POSE, WHICH IS WHAT A FRAME ALREADY IS. The stages of a move
   * (tell, after) are layers because they are usually an ADDITION, with the body still showing
   * underneath; what a creature looks like while it is hurt or beaten is the whole picture, and
   * encoding that as a layer would mean redrawing the creature inside one and hiding the real
   * body whenever it was on. Frames are whole-picture by construction, and a stroke with no
   * frame already means "shows on all of them" — which is exactly the parts that do not change
   * between poses.
   *
   * ⚠️ NAMED FRAMES ARE NOT THE ANIMATION. A drawing with frames and no names plays them on a
   * loop and always has; naming one takes it OUT of the loop and hands it to a state. So one
   * creature can be rig-driven, or hand-animated, or hand-animated with a death pose — and the
   * bottom rung of that ladder is every drawing that already exists.
   *
   * ⚠️ BY INDEX AND SPARSE, exactly like `acts`, and plain strings for the reason that one
   * gives: this file must not know what "down" means. The park understands states; the drawing
   * only carries the word.
   */
  poses?: Record<string, string>
  /**
   * Which CAST each spell layer is drawn for, keyed by layer index.
   *
   * ⚠️ BECAUSE "SPELL" PROMISED A THING IT DID NOT DO. The layer silently tunes the reach and
   * spread of whatever casts a creature already had, while its name says "draw your spell" —
   * reported as "i never understood how to use the spell layer", along with what was expected
   * instead: drawing the thing that flies. Choosing the cast is the first half of that. The
   * drawing stops being an invisible modifier to four presets and becomes a spell you picked.
   *
   * ⚠️ PLAIN STRINGS AND BY INDEX, exactly like acts and poses, and for the reason acts gives:
   * this file must not know what "bolt" means. The park owns the casts; the drawing only carries
   * the word.
   */
  spells?: Record<string, string>
  /**
   * How many ticks each FRAME stays up, keyed by frame index — 2 to 24, and absent means one.
   *
   * ⚠️ ABSENT IS WHAT EVERY DRAWING MADE UNTIL NOW SAYS, and it means the thing it always meant:
   * every frame is up for one tick of `fps`. A reader that has never heard of this plays the same
   * frames in the same order, each for one tick, which is a hurried drawing and not a broken one.
   * What a hold MEANS is frames.ts, once, for every player there is.
   */
  holds?: Record<string, number>
  /**
   * The guide layers: a sketch to trace, a horizon. Seen while you draw, and in nothing you make.
   *
   * ⚠️ HELD APART FROM `strokes`, NEVER MARKED INSIDE IT. A flag on a stroke would have to be
   * understood by every surface that paints a drawing and by every copy of this site already open
   * somewhere, and the first to miss it publishes the sketch. Apart, a reader that does not know
   * the word draws the picture without it, which is what it is for. packDrawing — the form other
   * people read — never writes it; packKept, your own copy, does. See guides.ts.
   */
  guide?: Guide
  strokes: Stroke[]
}

export const MAX_STROKES = 4000
export const MAX_POINTS = 2000
export const MAX_NAME = 60
/**
 * How many layers a drawing may have.
 *
 * ⚠️ IT WAS TWELVE AND THE ROOM SUGGESTED THIRTEEN PARTS. PART_WORDS lists thirteen words worth
 * typing and a creature wants a body layer besides, so the paint room was recommending more parts
 * than a drawing could physically hold — and the "+ layer" button went dead partway through
 * following its own instructions. Reported as hitting a limit while adding things to a minion,
 * which is exactly what it was.
 *
 * ⚠️ AN OLDER READER DEGRADES RATHER THAN BREAKS. `slot` clamps an index to max-1, so a build
 * that still believes in twelve draws every stroke of a twenty-four layer creature and merges the
 * top ones together. The picture survives; only the rig reads fewer parts.
 */
export const MAX_LAYERS = 24
export const MAX_FRAMES = 60

const TOOL_IDS = new Set<string>(TOOLS.map(([t]) => t))

/**
 * ⚠️ Colours are matched against a strict pattern, never passed through.
 *
 * This string is written into a canvas fillStyle, and a drawing travels: it is stored on a
 * profile and replayed on a stranger's machine. Canvas is not a CSS injection surface the way
 * innerHTML is, but "we pass an arbitrary string from one person's data into another person's
 * rendering call" is a sentence worth never being true. Hex only, so the set of things it can be
 * is finite and obvious.
 */
const HEX = /^#[0-9a-f]{6}$/i

/**
 * ⚠️ 'none' IS A COLOUR HERE, and that is the mental model rather than an implementation detail.
 *
 * Transparency was only reachable as a TOOL — the eraser — so you could erase a line but not
 * erase a region, because the fill bucket had no way to be given nothing. Making it a colour
 * means every tool gets it for free: a brush loaded with 'none' erases, a box outlines in
 * nothing, and a bucket of 'none' clears an area. Which is what you would expect if you think of
 * transparency as a paint rather than as a mode.
 */
export const NONE = 'none'

/**
 * Paint that keeps changing its mind.
 *
 * ⚠️ A COLOUR, not a tool or a mode — the same decision as NONE above, for the same reason. Every
 * tool gets it without knowing about it: a rainbow brush flows through the wheel as you draw, a
 * rainbow box is a gradient outline, a rainbow bucket picks its hue from where you clicked. A
 * "rainbow mode" flag would have to be understood separately by each of the six tools, and would
 * not survive being saved.
 *
 * ⚠️ It costs nothing in a saved file. The stroke still stores ONE short colour value, the
 * sentinel, and the actual hues are worked out at drawing time from the geometry that is already
 * there. Storing a colour per point would have been the obvious way and would have roughly
 * doubled the size of every rainbow stroke on a profile.
 */
export const RAINBOW = 'rainbow'

const colour = (v: unknown, fallback = '#000000') =>
  v === NONE || v === RAINBOW ? v : typeof v === 'string' && HEX.test(v) ? v : fallback

/**
 * A repeatable 0–1 from a number — the spray's stand-in for randomness.
 *
 * ⚠️ Deterministic on purpose: see the spray tool. Same input, same speckle, forever.
 */
const noise = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

/** A hue on the wheel, as a css colour. `t` turns once per 1. */
const wheel = (t: number) => `hsl(${(((t * 360) % 360) + 360) % 360} 92% 58%)`

const num = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d

/** Read a drawing from anywhere — a profile, storage, a peer. Null rather than throwing. */
export function readDrawing(v: unknown): Drawing | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  // ⚠️ the account's own form (dense.ts): the same rows written as one string. Anything in it
  // that does not add up is nothing at all, never half a picture.
  if (o.v === 6 && typeof o.z === 'string') {
    const rows = unpackDense(o)
    return rows ? unpack(rows) : null
  }
  // ⚠️ both forms, forever — drawings kept before the compact one existed are in people's
  // galleries, and a reader that dropped them would quietly delete work
  if (o.v === 2 || Array.isArray(o.s)) return unpack(o)
  if (!Array.isArray(o.strokes)) return null
  const strokes: Stroke[] = []
  for (const raw of o.strokes.slice(0, MAX_STROKES)) {
    const s = readStroke(raw)
    if (s) strokes.push(s)
  }
  const guide = readGuide(o.guide, strokes)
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
    holds: readHolds(o.holds, heldFrames({ strokes, guide })),
    guide,
    strokes,
  }
}

/**
 * The guide layers in something read from outside, or undefined when there are none.
 *
 * ⚠️ WHERE A LAYER IS CLAIMED TWICE, THE DRAWING WINS. A file saying layer 2 is a guide while the
 * picture itself has strokes on layer 2 would switch somebody's ink to "leave this out" the moment
 * it was opened, and the next save would publish the picture without it. So that layer is an
 * ordinary one, and the guide strokes that claimed it go: they were never part of the picture.
 *
 * ⚠️ AND THE TWO SHARE ONE LIMIT, the drawing's strokes first, because the room holds them in one
 * list. Counted apart, a file could bring in twice what a page may have.
 */
function readGuide(v: unknown, drawn: Stroke[]): Guide | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  if (!Array.isArray(o.layers)) return undefined
  const said = Array.isArray(o.names) ? o.names : []
  const taken = new Set(drawn.map((s) => s.l ?? 0))
  const layers: number[] = []
  const names: string[] = []
  o.layers.forEach((l: unknown, i) => {
    if (typeof l !== 'number' || !Number.isInteger(l) || l < 0 || l >= MAX_LAYERS) return
    if (taken.has(l) || layers.includes(l)) return
    layers.push(l)
    const name: unknown = said[i]
    names.push(typeof name === 'string' ? name.slice(0, 24) : '')
  })
  if (!layers.length) return undefined
  const strokes: Stroke[] = []
  const room = MAX_STROKES - drawn.length
  if (Array.isArray(o.strokes))
    for (const raw of o.strokes.slice(0, MAX_STROKES)) {
      if (strokes.length >= room) break
      const s = readStroke(raw)
      if (s && layers.includes(s.l ?? 0)) strokes.push(s)
    }
  return { layers, names, strokes }
}

/**
 * A small map of short strings, re-validated on the way OUT like everything else here.
 *
 * ⚠️ BOUNDED, NOT UNDERSTOOD. This cannot check that "slam" is a real shape without knowing
 * what shapes are, which is the pets module's business — so it checks what it CAN: that this is
 * an object of short strings and not very many of them. A name this build has never heard of is
 * left alone and simply ignored downstream, so a drawing from a newer build loses a shape rather
 * than becoming a different creature. localStorage is editable by anything on this origin and a
 * drawing ends up rendered on somebody else's profile, so an unbounded map is an unbounded map
 * somebody else's browser has to hold.
 */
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

/** Only the offered segment counts, so a hand-edited file cannot ask for 4000 copies. */
const segments = (v: unknown): number =>
  typeof v === 'number' && (SYMMETRIES as readonly number[]).includes(v) ? v : 0

const echoes = (v: unknown): number =>
  typeof v === 'number' && (ECHOES as readonly number[]).includes(v) ? v : 0

/**
 * A layer or frame index, or undefined.
 *
 * ⚠️ Clamped to a small whole number, and undefined stays undefined. These indices are used to
 * SIZE things — how many layer rows to render, how many frames to step through — so a file
 * claiming frame 900000 would otherwise ask the editor to build ninety thousand controls. The
 * distinction between 0 and absent is load-bearing for frames (absent means every frame), so
 * this cannot simply default to 0.
 */
const slot = (v: unknown, max: number): number | undefined =>
  // ⚠️ >= 0, not > 0. Frame 0 is a real frame — the FIRST one — and rejecting it here quietly
  // turned "the opening frame" into "every frame", which is the one case that must survive.
  typeof v === 'number' && Number.isFinite(v) && v >= 0
    ? Math.min(max - 1, Math.floor(v))
    : undefined

export function readStroke(raw: unknown): Stroke | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.t !== 'string' || !TOOL_IDS.has(o.t)) return null
  if (!Array.isArray(o.p) || o.p.length < 2) return null
  const p: number[] = []
  for (const n of o.p.slice(0, MAX_POINTS * 2)) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return null
    // clamped rather than rejected: a point slightly off-canvas is a normal thing to draw
    p.push(Math.max(-0.5, Math.min(1.5, n)))
  }
  if (p.length % 2) p.pop()
  if (p.length < 2) return null
  /* ⚠️ Capped and stripped of control characters, because this travels: a drawing goes onto a
     profile and is drawn in a stranger's browser. Canvas text is not an injection surface the way
     innerHTML is, but an unbounded string is still a payload, and a newline in fillText is drawn
     as a space by some engines and a box by others. */
  /**
   * ⚠️ NEWLINES ARE KEPT NOW, and only because paintOne splits on them before anything reaches
   * fillText — which draws a newline as a space on one engine and a box on another. Every other
   * control character still becomes a space. The cap went from 120 to 240 when this became a text
   * box rather than a line of words; a block of text is still a few hundred bytes.
   */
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

/**
 * Roughly where a stroke actually LANDS, in 0–1 space — as opposed to where its points are.
 *
 * ⚠️ POINTS ARE NOT EXTENT, and for several tools they are not even in the right PLACE. This is
 * why selecting was reported as "weirdly difficult because its stroke box is oddly shaped/placed
 * and not the exact stroke", and the answer is four separate ways a stroke escapes its points:
 *
 *   · a STAR is drawn from its centre outward, so its two points are the centre and one tip —
 *     the whole left side of a star dragged rightwards has no point anywhere near it
 *   · a KALEIDOSCOPE stroke is drawn k times around the middle of the paper, so the copy you are
 *     looking at can be on the opposite side of the picture from every point it has
 *   · an ECHO trails copies along the gesture, past the end of it
 *   · and every stroke is as wide as the brush, which on a fat one is most of its size
 *
 * ⚠️ IT IS DELIBERATELY GENEROUS RATHER THAN EXACT. A true bound would mean rasterising, or a
 * geometry routine per tool that has to be kept in step with how each one paints. A box that is
 * slightly too big makes a stroke easier to catch and its handles sit slightly outside the ink,
 * which is what a selection box looks like everywhere else anyway.
 */
export function strokeBox(s: Stroke, w: number, h: number) {
  const short = Math.min(w, h)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const add = (x: number, y: number) => {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }

  /**
   * ⚠️ TEXT HAS A BLOCK, NOT A LINE. Its points are the baseline, which has no height at all —
   * so the selection box round a piece of text was a flat sliver, and round a multi-line one it
   * missed every line but the first. The height is worked out from the letters rather than
   * measured, because strokeBox has no canvas to measure with: a line of n characters is roughly
   * n × 0.52 of the font size wide, which inverts to a font size, which gives a block height.
   */
  if (s.t === 'text' && s.x && s.p.length > 3) {
    const ax = s.p[0] * w
    const ay = s.p[1] * h
    const bx = s.p[2] * w
    const by = s.p[3] * h
    const len = Math.hypot(bx - ax, by - ay)
    const lines = s.x.split('\n')
    const m = textMeter()
    let wide = 1
    if (m) for (const ln of lines) wide = Math.max(wide, m.measureText(ln).width || 1)
    else for (const ln of lines) wide = Math.max(wide, ln.length * 52)
    /* the same scale paintOne uses — see textScale */
    const k = textScale(len)
    const up = TEXT_ASCENT * k
    const down = ((lines.length - 1) * TEXT_STEP + TEXT_DESCENT) * k
    const a = Math.atan2(by - ay, bx - ax)
    const nx = -Math.sin(a)
    const ny = Math.cos(a)
    /**
     * ⚠️ THE FAR END IS WHERE THE WORDS END, not where the line ended. Now the size comes from
     * the line instead of being squeezed to fit it, so the text is free to run past the end of the
     * drag — and a box drawn to the drag would leave the tail of a long piece of text outside its
     * own selection: unhittable, and unmoved by its own handles.
     */
    const runX = ax + Math.cos(a) * wide * k
    const runY = ay + Math.sin(a) * wide * k
    for (const [ex, ey] of [
      [ax, ay],
      [runX, runY],
    ] as Array<[number, number]>) {
      add(ex - nx * up, ey - ny * up)
      add(ex + nx * down, ey + ny * down)
    }
  } else if (s.t === 'star' && s.p.length > 3) {
    /* centre and radius, not corner to corner — see the star case in paintOne */
    const cx = s.p[0] * w
    const cy = s.p[1] * h
    const r = Math.hypot(s.p[2] * w - cx, s.p[3] * h - cy)
    add(cx - r, cy - r)
    add(cx + r, cy + r)
  } else {
    for (let i = 0; i + 1 < s.p.length; i += 2) add(s.p[i] * w, s.p[i + 1] * h)
  }
  if (x0 === Infinity) return { x0: 0, y0: 0, x1: 0, y1: 0 }

  const pad = Math.max(0.5, s.w * short) / 2 + 1
  x0 -= pad
  y0 -= pad
  x1 += pad
  y1 += pad

  const copies = s.t === 'fill' ? 0 : (s.e ?? 0)
  if (copies > 0) {
    const [dx, dy] = gestureDirection(s, w, h)
    add(x0 + Math.min(0, dx * copies), y0 + Math.min(0, dy * copies))
    add(x1 + Math.max(0, dx * copies), y1 + Math.max(0, dy * copies))
  }

  /* the mirrored copies, put through the same transform paintMirrored uses on the strokes */
  const k = s.k ?? 0
  if (k >= 2 && s.t !== 'fill') {
    const corners = cornersOf(x0, y0, x1, y1)
    for (let seg = 1; seg < k; seg++)
      for (const [x, y] of corners) add(...inPetal(x, y, seg, k, w, h))
  }

  return { x0: x0 / w, y0: y0 / h, x1: x1 / w, y1: y1 / h }
}

const cornersOf = (x0: number, y0: number, x1: number, y1: number): Array<[number, number]> => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
]

/** where a point goes in the seg-th of k petals: in numbers, the turn paintMirrored gives the canvas */
function inPetal(
  x: number,
  y: number,
  seg: number,
  k: number,
  w: number,
  h: number,
): [number, number] {
  const a = (seg / k) * Math.PI * 2
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const ox = x - w / 2
  const oy = (y - h / 2) * (seg % 2 ? -1 : 1)
  return [w / 2 + ox * cos - oy * sin, h / 2 + ox * sin + oy * cos]
}

/**
 * Paint one stroke onto a context sized w×h.
 *
 * ⚠️ The eraser is `destination-out`, not white. A drawing has no background of its own — it is
 * transparent, which is what lets it sit on any profile and pick up the page behind it — so
 * painting white would erase to a colour that only looks right on one theme. Alpha is the goal
 * feature and this is where it lives.
 */
/**
 * What words are drawn in.
 *
 * ⚠️ A STACK AND NOT A WEBFONT. A drawing travels — onto a profile, into somebody else's
 * browser — and fetching a face to render it would mean a network request to draw a picture,
 * which is the one thing every other part of this format avoids. These are faces people already
 * have; the last entry is the one nobody can fail to have.
 */
const TEXT_FACE =
  '"Avenir Next", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif'

/** the three numbers the layout is built from, at the nominal 100px the text is measured at */
const TEXT_STEP = 115
const TEXT_ASCENT = 78
const TEXT_DESCENT = 24

/**
 * One offscreen context, for asking how wide a line of text is without drawing it.
 *
 * ⚠️ MEASURED, NOT GUESSED. strokeBox worked the block's height out from a characters-per-width
 * fudge, which put the selection box round a one-line text at more than twice the height of the
 * letters. measureText is exact, and one 8×8 canvas reused for every call costs nothing — the
 * same reasoning as the scratch canvas the onion skin uses.
 */
let meter: CanvasRenderingContext2D | null = null
/**
 * How big the letters are, worked out from the line you dragged.
 *
 * ⚠️ THE LINE SETS THE SIZE. IT USED TO SET THE WIDTH, which is not the same thing and is the
 * difference between a control and a surprise. Dividing the line by the width of whatever you had
 * typed so far made the letters a function of HOW MUCH you typed: measured on one identical 400px
 * line, "A" came out 250px tall and "Hello" 126px. You dragged a line to say how big, and every
 * further character made it smaller. Reported as the text ignoring the sizing of the line, which
 * is what it was doing — obeying the line's LENGTH and overruling what that length was for.
 *
 * ⚠️ A FIXED REFERENCE, so the answer cannot depend on the words. Six characters' worth,
 * chosen so a short word still very nearly spans the line you drew — the old behaviour for the
 * common case, which is what makes this a correction rather than a different feature. Type more
 * and it runs on past the end of the line at the same size; type less and it stops short.
 *
 * ⚠️ MEASURED ONCE AND KEPT: the same string in the same face at the same size every time,
 * and this is asked per text stroke per frame.
 */
const TEXT_REF = 'Hello '
let refWide = 0
function textScale(len: number): number {
  if (!refWide) {
    const m = textMeter()
    /* the same rough 0.52-of-the-size-per-character fallback strokeBox already used */
    refWide = (m && m.measureText(TEXT_REF).width) || TEXT_REF.length * 52
  }
  return len / refWide
}

function textMeter(): CanvasRenderingContext2D | null {
  if (!meter && typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = 8
    c.height = 8
    meter = c.getContext('2d')
    if (meter) meter.font = `600 100px ${TEXT_FACE}`
  }
  return meter
}

/** A rainbow across a shape's bounding box, so a box or ellipse is not one flat hue. */
function boxWheel(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  turn: number,
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1)
  const start = (x0 + y0) / turn
  for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, wheel(start + i / 6))
  return g
}

/**
 * Draw a stroke, mirrored into however many segments it asks for.
 *
 * ⚠️ Around the CENTRE of the picture, not around where the stroke started. A kaleidoscope has one
 * axis and everything folds about it; folding each stroke about its own middle would give a row of
 * small independent snowflakes rather than one figure.
 *
 * ⚠️ Alternate segments are FLIPPED. Rotation alone repeats a shape around a circle, which reads
 * as a wheel; reflecting every other copy is what makes the seams meet and turns it into a
 * kaleidoscope.
 *
 * ⚠️ Never for the fill bucket. Flood fill reads the canvas back, so mirroring it would mean up to
 * twelve full-canvas reads for a tool whose result is already whatever region it landed in.
 */
export function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, w: number, h: number) {
  /* before the copies, so that however many there are the light is only worked out once */
  const light = s.t === 'neon' ? neonLight(s, w, h) : null
  if (s.e && s.t !== 'fill') paintTrail(ctx, s, w, h, light)
  paintMirrored(ctx, s, w, h, light)
}

/** how strong the i-th copy back is, as a share of the stroke itself: the furthest is the faintest */
const echoFade = (i: number, copies: number) => 1 - i / (copies + 1)

/** Whether a stroke takes paint away. The eraser is a brush loaded with Transparent: see paintOne. */
const erases = (s: Stroke) => s.t === 'eraser' || s.c === NONE

/**
 * The tools that lay ONE mark: one path, or words. Joined writing touches itself, and is a little
 * darker at the joins drawn faint than faded: up to 50 levels of 255, on a few dozen pixels of a word.
 *
 * ⚠️ THIS LIST IS FOR SPEED AND NOT FOR THE FADE. One mark drawn faint is the same picture as one mark
 * faded, without a canvas of its own, and most of all it saves the canvas round a fat pen. A tool that
 * is not in here fades just as well, so one added later belongs here only if it is one mark.
 */
const SINGLE_MARK = new Set<Tool>([
  'brush',
  'eraser',
  'line',
  'rect',
  'ellipse',
  'marker',
  'pencil',
  'star',
  'triangle',
  'text',
])

/** Whether a stroke is one mark. A Rainbow line is, in one run of colour from end to end, until it has
 *  more than two points: then it is a mark for each step along it. */
const oneMark = (s: Stroke) =>
  SINGLE_MARK.has(s.t) &&
  !(s.c === RAINBOW && (s.t === 'brush' || s.t === 'line') && s.p.length > 4)

/**
 * How far past its own box each tool throws ink, in brush widths. 0 is one that stays inside the
 * width of its line, and one that is not in here gets THROW, which is further than any of them goes.
 *
 * ⚠️ MEASURED OFF THE PIXELS, AND ROUNDED UP (30 Dec 2026). All of a trail's canvas is laid and
 * stamped, ink or not, so room a wide brush does not need is most of what its echo costs. A number
 * that is too small cuts the ends off the ink: echo.paint.test.ts asks every tool.
 */
const REACH: Partial<Record<Tool, number>> = {
  brush: 0,
  eraser: 0,
  line: 0,
  rect: 0,
  ellipse: 0,
  star: 0,
  triangle: 0,
  comet: 0,
  /* and what its letters need, which goes by their own size and not the pen's: see tallMarks */
  text: 0,
  pencil: 0.5,
  crayon: 0.5,
  nib: 1,
  neon: 1.5,
  spray: 2,
  arrow: 2,
  fur: 2.5,
  vine: 7,
  /* and the points of its corners, and the length of its runs: see inkBox */
  marker: 1,
  drip: 0.5,
}
const THROW = 16

/** how far the sharpest corner of a Marker line comes to a point, in brush widths. It has no rounded
 *  joins, and a canvas squares off a point that is more than ten times as long as the pen is wide. */
function sharpest(p: number[], w: number, h: number): number {
  let far = 0
  let [x, y] = [p[0] * w, p[1] * h]
  let was: number | null = null
  for (let i = 2; i + 1 < p.length; i += 2) {
    const [dx, dy] = [p[i] * w - x, p[i + 1] * h - y]
    /* the same place twice has no direction, and the line goes on as if it were there once */
    if (Math.hypot(dx, dy) < 0.001) continue
    const now = Math.atan2(dy, dx)
    const long: number = was === null ? 0 : 1 / Math.abs(Math.cos((now - was) / 2))
    if (long < 10.01) far = Math.max(far, 1.1 * long)
    ;[x, y] = [x + dx, y + dy]
    was = now
  }
  return far
}

/**
 * How far the letters of some words go past the box strokeBox gives them, for an accent or a stack of
 * marks above one, on a page of w by h.
 *
 * ⚠️ ASKED OF THE LETTERS. The pen's width has nothing to do with how big words are: going by that, a
 * thin pen cut the top off a tall accent, and a thick one laid most of a page for a small word.
 */
function tallMarks(s: Stroke, w: number, h: number): number {
  const m = textMeter()
  let far = 0
  for (const line of (s.x ?? '').split('\n')) {
    const at = m?.measureText(line)
    far = Math.max(
      far,
      (at?.actualBoundingBoxAscent ?? 130) - TEXT_ASCENT,
      (at?.actualBoundingBoxDescent ?? 0) - TEXT_DESCENT,
      at?.actualBoundingBoxLeft ?? 0,
      (at?.actualBoundingBoxRight ?? 0) - (at?.width ?? 0),
    )
  }
  /* and a little over, because letters are not quite the same shape at every size */
  return (far + 5) * textScale(Math.hypot((s.p[2] - s.p[0]) * w, (s.p[3] - s.p[1]) * h))
}

/** The box a stroke's ink is in, on a page of w by h, with its petals and its echo left out. */
function inkBox(s: Stroke, w: number, h: number): [number, number, number, number] {
  const box = strokeBox({ ...s, e: 0, k: 0 }, w, h)
  const [x0, y0, x1, y1] = [box.x0 * w, box.y0 * h, box.x1 * w, box.y1 * h]
  const short = Math.min(w, h)
  let far = REACH[s.t] ?? THROW
  let run = 0
  if (s.t === 'marker') far = Math.max(far, sharpest(s.p, w, h))
  /* ink runs down and nowhere else, so the room for that is only wanted under it */
  if (s.t === 'drip') for (const { fall } of dripsFrom(s.p, s.w)) run = Math.max(run, fall * short)
  const marks = s.t === 'text' && s.p.length > 3 ? tallMarks(s, w, h) : 0
  const room = 2 + Math.max(1, s.w * short) * far + marks
  return [x0 - room, y0 - room, x1 + room, y1 + run + room]
}

/** a canvas transform, as getTransform gives it */
type Turn = { a: number; b: number; c: number; d: number; e: number; f: number }

/** how far over and down the page the i-th copy goes, in whole pixels of it: see paintTrail */
const copyAt = (m: Turn, dx: number, dy: number, i: number): [number, number] => [
  Math.round((m.a * dx + m.c * dy) * i),
  Math.round((m.b * dx + m.d * dy) * i),
]

/** some of a stroke's petals, and the box they are in */
type TrailPart = { x0: number; y0: number; x1: number; y1: number; petals: number[] }

/**
 * The boxes an echo's trail is laid in, in the page's own pixels: one for the whole of an ordinary
 * stroke, and one for each lot of petals in a mandala.
 *
 * ⚠️ ONE BOX ROUND A WHOLE MANDALA IS MOSTLY ITS EMPTY MIDDLE, laid and stamped with the rest: six
 * short marks cost up to ten times what they had. Petals share a box only where the trail of one
 * could touch the trail of another, so doing the boxes one after another makes the same picture.
 *
 * ⚠️ AS FAR PAST THE EDGE OF THE PAGE AS THE LAST COPY MOVES, and no further. Ink that is off the
 * page in the stroke can be on it in a copy.
 */
function trailParts(
  s: Stroke,
  w: number,
  h: number,
  m: Turn,
  page: { width: number; height: number },
): TrailPart[] {
  const corners = cornersOf(...inkBox(s, w, h))
  const [over, down] = copyAt(m, ...gestureDirection(s, w, h), s.e ?? 0)
  const k = Math.max(1, s.k ?? 0)

  const parts: TrailPart[] = []
  for (let seg = 0; seg < k; seg++) {
    const at = corners.map(([x, y]) => inPetal(x, y, seg, k, w, h))
    const xs = at.map(([x, y]) => m.a * x + m.c * y + m.e)
    const ys = at.map(([x, y]) => m.b * x + m.d * y + m.f)
    /* with a clear pixel all round, for the soft edge of the ink */
    let part: TrailPart = {
      x0: Math.max(Math.floor(Math.min(...xs)) - 1, Math.min(0, -over)),
      y0: Math.max(Math.floor(Math.min(...ys)) - 1, Math.min(0, -down)),
      x1: Math.min(Math.ceil(Math.max(...xs)) + 1, page.width + Math.max(0, -over)),
      y1: Math.min(Math.ceil(Math.max(...ys)) + 1, page.height + Math.max(0, -down)),
      petals: [seg],
    }
    if (!(part.x1 > part.x0 && part.y1 > part.y0)) continue
    const meets = (o: TrailPart) =>
      o.x0 - Math.abs(over) < part.x1 &&
      o.x1 + Math.abs(over) > part.x0 &&
      o.y0 - Math.abs(down) < part.y1 &&
      o.y1 + Math.abs(down) > part.y0
    /* it is bigger once it has taken one in, so all the others are asked again */
    for (let i = parts.findIndex(meets); i >= 0; i = parts.findIndex(meets)) {
      const [o] = parts.splice(i, 1)
      part = {
        x0: Math.min(o.x0, part.x0),
        y0: Math.min(o.y0, part.y0),
        x1: Math.max(o.x1, part.x1),
        y1: Math.max(o.y1, part.y1),
        petals: [...o.petals, ...part.petals],
      }
    }
    parts.push(part)
  }
  return parts
}

/**
 * Whether this much of a trail is drawn again for each copy, rather than stamped. One petal of one mark
 * is one mark, and drawn faint it is the same picture without a canvas.
 */
const drawnAgain = (s: Stroke, part: TrailPart) => part.petals.length === 1 && oneMark(s)

/**
 * What an echo's trail costs on a page of w by h: how many petals are laid for it, and how much canvas
 * is stamped for each copy, as a share of the page. For shot.ts, and worked out from the same parts the
 * trail is painted from, so what is counted is what is painted.
 */
export function trailCost(s: Stroke, w: number, h: number): { laid: number; area: number } {
  let laid = 0
  let area = 0
  if (s.e && s.t !== 'fill') {
    const flat = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
    for (const part of trailParts(s, w, h, flat, { width: w, height: h })) {
      if (drawnAgain(s, part)) laid += s.e
      else {
        laid += part.petals.length
        area += (part.x1 - part.x0) * (part.y1 - part.y0)
      }
    }
  }
  return { laid, area: area / (w * h) }
}

let echoCanvas: HTMLCanvasElement | null = null

/** a clean canvas to lay a trail on, or null where there is none to spare */
function trailCanvas(width: number, height: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null
  if (!echoCanvas) echoCanvas = document.createElement('canvas')
  /* setting the size is also what wipes the last one off it */
  echoCanvas.width = width
  echoCanvas.height = height
  return echoCanvas.getContext('2d')
}

/**
 * An echo's trail: a picture of the stroke, stamped fainter for each copy.
 *
 * ⚠️ Drawn FURTHEST FIRST, so the freshest copy lands on top. Painting them in the other order puts the
 * faintest ghost over the sharp stroke, which reads as the drawing being smudged rather than as
 * something having moved.
 *
 * ⚠️ THE FADE CANNOT BE LEFT ON THE CANVAS for the copy to pick up, which is how it was first written:
 * the first thing paintOne does is set the stroke's own opacity there instead, so every copy went down
 * at full strength.
 *
 * ⚠️ AND A LINE MADE OF OVERLAPPING MARKS CANNOT BE FADED MARK BY MARK. A Rainbow brush is a short line
 * for every step, each lying over the last few, and a quarter of the strength four deep is most of the
 * way back to solid: the furthest of three copies came out at 75 per cent and a Comet's at 86, where
 * 25 was asked for. A finished picture has nothing left to add up. Where there is no canvas to lay one
 * on the marks are drawn faint all the same, and those tools leave a stronger trail than they should.
 *
 * ⚠️ WHAT A PICTURE COSTS IS THE CANVAS IT COVERS. A long line costs less this way than drawing it again
 * for each copy, and a short fat mark costs more, so the canvas is as small as the ink allows (see
 * inkBox and trailParts), and a single mark does without one.
 *
 * ⚠️ IN THE PAGE'S OWN PIXELS, under the page's own transform, so it is as sharp as the stroke on
 * any screen and at any zoom, and the stamps go a whole number of pixels over, or each would be
 * smoothed on the way down and come out softer than the line it follows.
 *
 * ⚠️ LAID AS PAINT EVEN WHEN IT RUBS OUT, and the stamp is what takes away. An eraser on an empty
 * canvas leaves it empty, and there would be nothing to stamp.
 */
function paintTrail(
  ctx: CanvasRenderingContext2D,
  s: Stroke,
  w: number,
  h: number,
  light: Light | null,
) {
  const copies = s.e ?? 0
  const [dx, dy] = gestureDirection(s, w, h)
  const m = ctx.getTransform()
  const rubs = erases(s)
  const ink: Stroke = rubs ? { ...s, t: s.t === 'eraser' ? 'brush' : s.t, c: '#000000' } : s

  for (const part of trailParts(s, w, h, m, ctx.canvas)) {
    const { x0, y0, x1, y1, petals } = part
    const c = drawnAgain(s, part) ? null : trailCanvas(x1 - x0, y1 - y0)
    if (!c) {
      for (let i = copies; i >= 1; i--) {
        ctx.save()
        ctx.translate(dx * i, dy * i)
        paintMirrored(ctx, { ...s, a: s.a * echoFade(i, copies) }, w, h, null, petals)
        ctx.restore()
      }
      continue
    }
    c.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0)
    paintMirrored(c, ink, w, h, light, petals)

    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    if (rubs) ctx.globalCompositeOperation = 'destination-out'
    for (let i = copies; i >= 1; i--) {
      const [over, down] = copyAt(m, dx, dy, i)
      ctx.globalAlpha = echoFade(i, copies)
      ctx.drawImage(c.canvas, x0 + over, y0 + down)
    }
    ctx.restore()
  }
}

/** the brush a neon stroke is drawn with, in pixels */
const neonBrush = (s: Stroke, w: number, h: number) => Math.max(1, s.w * Math.min(w, h))

/** a neon stroke's path, for its light and for its core */
function neonPath(ctx: CanvasRenderingContext2D, p: number[], w: number, h: number) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(p[0] * w, p[1] * h)
  if (p.length === 2) ctx.lineTo(p[0] * w, p[1] * h + 0.01)
  for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(p[i] * w, p[i + 1] * h)
}

/** the colour of a neon stroke's light. Loaded with Transparent it takes paint away, and what is
 *  taken is decided by how solid this is, not by its colour. */
const neonInk = (s: Stroke) => (s.c === RAINBOW ? wheel(0) : s.c === NONE ? '#000000' : s.c)

type Light = { from: HTMLCanvasElement; x: number; y: number; w: number; h: number }

let glowCanvas: HTMLCanvasElement | null = null

/** The light round one neon stroke, laid small on a canvas of its own: see glowPad for why. Null
 *  where there is no canvas to lay it on, and the light then goes straight onto the page. */
function neonLight(s: Stroke, w: number, h: number): Light | null {
  if (typeof document === 'undefined' || s.p.length < 2) return null
  const base = neonBrush(s, w, h)
  const pad = glowPad(s.p, base, w, h)
  if (!glowCanvas) glowCanvas = document.createElement('canvas')
  /* setting the size is also what wipes the last stroke's light off it */
  glowCanvas.width = pad.w
  glowCanvas.height = pad.h
  const c = glowCanvas.getContext('2d')
  if (!c) return null
  c.setTransform(1 / pad.q, 0, 0, 1 / pad.q, -pad.x / pad.q, -pad.y / pad.q)
  c.strokeStyle = neonInk(s)
  /* rings are counted in the pixels they are laid in: finer than one of those is work unseen */
  for (const glow of neonGlow(base / pad.q, s.a)) {
    c.globalAlpha = glow.a
    c.lineWidth = glow.w * pad.q
    neonPath(c, s.p, w, h)
    c.stroke()
  }
  return { from: glowCanvas, x: pad.x, y: pad.y, w: pad.w * pad.q, h: pad.h * pad.q }
}

/**
 * Which way the gesture went, as the offset one echo step should take.
 *
 * ⚠️ Scaled to the SHORT side, so an echo is the same visual distance on any canvas — a fraction
 * of the stroke's own length would make a long sweep echo across the whole picture and a dot echo
 * not at all.
 */
function gestureDirection(s: Stroke, w: number, h: number): [number, number] {
  const n = s.p.length
  if (n < 4) return [Math.min(w, h) * 0.02, Math.min(w, h) * 0.02]
  const dx = (s.p[n - 2] - s.p[0]) * w
  const dy = (s.p[n - 1] - s.p[1]) * h
  const len = Math.hypot(dx, dy) || 1
  const step = Math.min(w, h) * 0.022
  return [(-dx / len) * step, (-dy / len) * step]
}

function paintMirrored(
  ctx: CanvasRenderingContext2D,
  s: Stroke,
  w: number,
  h: number,
  light: Light | null,
  /** which of its petals, where that is not all of them: see trailParts */
  petals?: number[],
) {
  const k = s.k ?? 0
  if (k < 2 || s.t === 'fill') {
    paintOne(ctx, s, w, h, light)
    return
  }
  for (let seg = 0; seg < k; seg++) {
    if (petals && !petals.includes(seg)) continue
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.rotate((seg / k) * Math.PI * 2)
    if (seg % 2) ctx.scale(1, -1)
    ctx.translate(-w / 2, -h / 2)
    paintOne(ctx, s, w, h, light)
    ctx.restore()
  }
}

function paintOne(
  ctx: CanvasRenderingContext2D,
  s: Stroke,
  w: number,
  h: number,
  light: Light | null,
) {
  const short = Math.min(w, h)
  const X = (i: number) => s.p[i] * w
  const Y = (i: number) => s.p[i] * h

  /**
   * ⚠️ The eraser TOOL and the colour 'none' are the same thing, deliberately. The tool is a
   * shortcut for "brush loaded with nothing", so there is one code path for taking paint away
   * rather than two that can disagree about what erasing means.
   */
  const erasing = erases(s)
  const rainbow = !erasing && s.c === RAINBOW
  ctx.save()
  ctx.globalAlpha = s.a
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = Math.max(0.5, s.w * short)
  /**
   * ⚠️ A rainbow's hue comes from DISTANCE TRAVELLED, not from how many points the stroke has.
   * Points arrive faster when you draw slowly, so counting them would make a careful line cycle
   * through the whole wheel while a quick flick of the same length barely changed colour — the
   * speed of your hand would decide the colours. One turn per 1.2 short-sides of travel means a
   * stroke looks the same however it was drawn.
   */
  const TURN = short * 1.2
  const paint = rainbow ? wheel(0) : erasing ? '#000000' : s.c
  /**
   * A rainbow across whatever this stroke covers — for the tools that are not drawn segment by
   * segment.
   *
   * ⚠️ FIVE TOOLS WERE PAINTING FLAT RED ON RAINBOW, and the cause was the same in each: the
   * colour is chosen once at the top as `wheel(0)`, and only the freehand default case ever
   * replaces it per segment. Pencil, crayon, arrow and triangle never looked at `rainbow` at all,
   * and a line technically did — but a line is two points, so "one hue per segment" is one hue.
   *
   * ⚠️ A GRADIENT, not per-segment, because that is what rect and ellipse already do (see
   * boxWheel) and because several of these draw their path in batched passes that cannot carry a
   * colour each. Same look, one helper, and nothing new to learn about which tools rainbow
   * differently from which.
   */
  const spanWheel = () => {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let i = 0; i + 1 < s.p.length; i += 2) {
      const x = X(i)
      const y = Y(i + 1)
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
    // a dot has no span to run a gradient along, and a zero-length one throws
    if (!(x1 > x0 || y1 > y0)) return wheel(0)
    return boxWheel(ctx, x0, y0, x1, y1, TURN)
  }
  ctx.strokeStyle = paint
  ctx.fillStyle = paint
  if (erasing) ctx.globalCompositeOperation = 'destination-out'

  switch (s.t) {
    /**
     * Words along the line you dragged.
     *
     * ⚠️ SCALED TO SPAN THE BASELINE, which is what makes the drag mean something: a long drag
     * is big words and a short one is small, and there is no second control to find. It also
     * makes the selection tool's scale and rotate work on text for nothing — they move two
     * points, and the words are measured against wherever those two points now are.
     *
     * ⚠️ A FONT STACK, never one face. This is drawn in whoever's browser opened the drawing,
     * so the named face is a hope and the stack is the promise.
     *
     * ⚠️ WITH NO WORDS IT IS A GUIDE LINE, not nothing. That is the state while you are still
     * dragging one out, and a tool that draws nothing while you use it reads as broken.
     */
    case 'text': {
      const ax = X(0)
      const ay = Y(1)
      const bx = s.p.length > 3 ? X(2) : ax
      const by = s.p.length > 3 ? Y(3) : ay
      const len = Math.hypot(bx - ax, by - ay)
      if (!s.x) {
        if (len < 1) break
        ctx.globalAlpha = s.a * 0.5
        ctx.lineWidth = Math.max(0.5, short * 0.002)
        ctx.strokeStyle = paint
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.lineTo(bx, by)
        ctx.stroke()
        break
      }
      if (len < 1) break
      ctx.save()
      ctx.translate(ax, ay)
      ctx.rotate(Math.atan2(by - ay, bx - ax))
      ctx.font = `600 100px ${TEXT_FACE}`
      ctx.textBaseline = 'alphabetic'
      /**
       * ⚠️ THE WIDEST LINE SPANS THE BASELINE, and the rest sit under it at that same scale.
       * Scaling each line to the line you dragged would give every line a different letter size,
       * which is a ransom note rather than a paragraph.
       *
       * ⚠️ The first line sits ON the baseline, so a one-line text is exactly what it always
       * was and nothing anybody has already drawn moves.
       */
      const lines = s.x.split('\n')
      let wide = 1
      for (const ln of lines) wide = Math.max(wide, ctx.measureText(ln).width || 1)
      /* ⚠️ from the line, not from the words — see textScale. `wide` stays the real width of
         the longest line, because the rainbow needs to know how far the colours must reach. */
      const k = textScale(len)
      ctx.scale(k, k)
      ctx.fillStyle = rainbow
        ? boxWheel(ctx, 0, -100, wide, (lines.length - 1) * TEXT_STEP, TURN / k)
        : paint
      for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], 0, i * TEXT_STEP)
      ctx.restore()
      break
    }
    case 'fill':
      /* ⚠️ points 2–5, when it has them, are the region this fill covered when it was made —
         see floodFill. They are POINTS rather than a separate field so a transform moves them
         with the seed for free, and so the selection can see a fill as an area. */
      floodFill(
        ctx,
        X(0),
        Y(1),
        erasing ? null : rainbow ? wheel((X(0) + Y(1)) / TURN) : s.c,
        s.a,
        /* ⚠️ IN THE SEED'S UNITS. X() and Y() are what turn a stored 0–1 point into the
           space the seed above is written in; the box used to be handed over as the raw
           fractions and scaled by the canvas instead, which is the mismatch floodFill's note
           on `lim` describes. */
        s.p.length >= 6
          ? {
              x0: Math.min(X(2), X(4)),
              y0: Math.min(Y(3), Y(5)),
              x1: Math.max(X(2), X(4)),
              y1: Math.max(Y(3), Y(5)),
            }
          : null,
      )
      break
    case 'rect': {
      const x0 = X(0)
      const y0 = Y(1)
      const x1 = X(2)
      const y1 = Y(3)
      if (rainbow) ctx.strokeStyle = boxWheel(ctx, x0, y0, x1, y1, TURN)
      ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0))
      break
    }
    case 'ellipse': {
      const x0 = X(0)
      const y0 = Y(1)
      const x1 = X(2)
      const y1 = Y(3)
      if (rainbow) ctx.strokeStyle = boxWheel(ctx, x0, y0, x1, y1, TURN)
      ctx.beginPath()
      ctx.ellipse(
        (x0 + x1) / 2,
        (y0 + y1) / 2,
        Math.abs(x1 - x0) / 2,
        Math.abs(y1 - y0) / 2,
        0,
        0,
        Math.PI * 2,
      )
      ctx.stroke()
      break
    }
    /**
     * Ember — sparks thrown off the line, each one flown forward under gravity and drag.
     *
     * ⚠️ SIMULATED, BUT NOT LIVE, and that distinction is the whole reason this fits here. Every
     * spark's whole flight is integrated at DRAW time from its own index — launch angle, speed
     * and lifetime all come out of noise(seed), and the loop below is the physics. So the result
     * is a pure function of the points already in the stroke, which is what lets it survive
     * everything the format promises: it saves as the same ~80 bytes, replays identically on a
     * peer's screen, and comes back the same after undo.
     *
     * A brush that kept live particle state would break all three at once — there would be
     * nothing to write to a file, nothing to send, and no way to redraw it.
     */
    case 'ember': {
      const R = Math.max(1, s.w * short)
      // a hair thinner than the brush, so a spark looks thrown off it rather than drawn beside it
      ctx.lineWidth = Math.max(1, R * 0.35)
      for (let i = 0; i + 1 < s.p.length; i += 2) {
        const cx = X(i)
        const cy = Y(i + 1)
        // direction of travel, so sparks come off the line rather than out of a point
        const dx = i + 3 < s.p.length ? X(i + 2) - cx : 0
        const dy = i + 3 < s.p.length ? Y(i + 3) - cy : 0
        const head = Math.atan2(dy, dx)
        for (let k = 0; k < 3; k++) {
          const seed = i * 5.17 + k * 2.39
          const a = head + (noise(seed) - 0.5) * 2.2
          /* ⚠️ 16R, not the 2.6R this shipped with first. Drag compounds over the eight steps
             and the displacement is divided by them, so a spark launched at 2.6R travelled 2.5px
             from a 3px brush — the whole effect rendered as a dotted line. Measured: 16R lands
             each spark about five brush-widths out, which is what reads as a spark. */
          const speed = (0.4 + noise(seed + 1.3)) * R * 16
          const life = 0.35 + noise(seed + 2.9) * 0.65
          let px = cx
          let py = cy
          let vx = Math.cos(a) * speed
          let vy = Math.sin(a) * speed
          /* ⚠️ eight steps, not eighty. This runs for every spark of every point of every
             stroke on every repaint, and the difference between eight and eighty is invisible
             on a 20px arc and very visible in a frame budget. */
          const STEPS = 8
          ctx.beginPath()
          ctx.moveTo(px, py)
          for (let n = 0; n < STEPS; n++) {
            vy += R * 0.09 // gravity
            vx *= 0.86 // drag
            vy *= 0.86
            px += (vx * life) / STEPS
            py += (vy * life) / STEPS
            ctx.lineTo(px, py)
          }
          if (rainbow) ctx.strokeStyle = wheel(((i / 2) * 8) / TURN)
          ctx.globalAlpha = s.a * (0.25 + noise(seed + 4.1) * 0.5)
          ctx.stroke()
        }
      }
      ctx.globalAlpha = s.a
      break
    }
    /**
     * Vine — tendrils growing sideways off the line and curling as they go.
     *
     * ⚠️ Grown PERPENDICULAR to the direction of travel, which is what makes it follow the shape
     * of what you drew rather than sprouting in a fixed direction. A tendril that always went
     * "up" would look pasted on the moment you drew a vertical line.
     *
     * ⚠️ The curl accumulates along the tendril rather than being a fixed arc, so no two are the
     * same shape and none of them read as a stamp — which is the failure mode of every decorative
     * brush that repeats a motif.
     */
    case 'vine': {
      const R = Math.max(1, s.w * short)
      ctx.lineCap = 'round'
      /**
       * ⚠️ THE STEM FIRST, and it was missing. Drawing only the tendrils left a row of detached
       * curls with nothing joining them — it read as scattered squiggles rather than as a vine,
       * because a vine is a line that things grow OFF. Found by looking at it; the pixel counts
       * were perfectly healthy.
       */
      ctx.lineWidth = Math.max(1, R * 0.6)
      ctx.beginPath()
      ctx.moveTo(X(0), Y(1))
      for (let i = 2; i + 1 < s.p.length; i += 2) ctx.lineTo(X(i), Y(i + 1))
      ctx.stroke()
      ctx.lineWidth = Math.max(1, R * 0.5)
      for (let i = 0; i + 1 < s.p.length; i += 4) {
        const cx = X(i)
        const cy = Y(i + 1)
        const dx = i + 5 < s.p.length ? X(i + 4) - cx : 1
        const dy = i + 5 < s.p.length ? Y(i + 5) - cy : 0
        const head = Math.atan2(dy, dx)
        for (const side of [-1, 1]) {
          const seed = i * 3.91 + (side + 1) * 6.13
          if (noise(seed) < 0.35) continue // not every point sprouts, or it reads as a comb
          const len = (0.6 + noise(seed + 1.1) * 1.4) * R * 3.2
          const curl = (noise(seed + 2.2) - 0.5) * 0.9
          let a = head + side * (Math.PI / 2)
          let px = cx
          let py = cy
          const SEGS = 6
          ctx.beginPath()
          ctx.moveTo(px, py)
          for (let n = 0; n < SEGS; n++) {
            a += curl
            px += (Math.cos(a) * len) / SEGS
            py += (Math.sin(a) * len) / SEGS
            ctx.lineTo(px, py)
          }
          if (rainbow) ctx.strokeStyle = wheel(((i / 2) * 8) / TURN)
          ctx.stroke()
          // a leaf at the tip, so the tendril ends in something rather than stopping
          ctx.beginPath()
          ctx.ellipse(px, py, R * 0.55, R * 0.3, a, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      break
    }
    /**
     * Comet — a head, and a tail that lags behind where the line has been.
     *
     * ⚠️ The tail is drawn from EARLIER POINTS of the same stroke, not from a copy of it. That
     * makes the trail follow the real path — it bends through the corners you actually drew,
     * where an offset copy would cut them. It is also free: the points are already there.
     *
     * ⚠️ Widths taper along the tail rather than fading with s.a alone, because a trail that
     * only fades reads as a blur and one that also narrows reads as motion.
     */
    case 'comet': {
      const R = Math.max(1, s.w * short)
      const TAIL = 10
      ctx.lineCap = 'round'
      for (let i = 0; i + 1 < s.p.length; i += 2) {
        const cx = X(i)
        const cy = Y(i + 1)
        for (let n = 1; n <= TAIL; n++) {
          const j = i - n * 2
          if (j < 0) break
          const t = 1 - n / TAIL
          ctx.beginPath()
          ctx.moveTo(X(j), Y(j + 1))
          ctx.lineTo(cx, cy)
          ctx.lineWidth = Math.max(0.4, R * t * 0.9)
          if (rainbow) ctx.strokeStyle = wheel(((i / 2) * 8) / TURN)
          ctx.globalAlpha = s.a * t * 0.22
          ctx.stroke()
        }
        ctx.globalAlpha = s.a
        ctx.beginPath()
        ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = s.a
      break
    }
    /**
     * Spray — an airbrush: dots scattered around the path rather than a solid line.
     *
     * ⚠️ THE SCATTER IS DERIVED, NOT RANDOM. Math.random() here would be a different
     * picture every time the drawing was replayed — and drawings ARE replayed, on every resize,
     * every reload, and on someone else's profile. The whole promise of keeping strokes instead
     * of pixels is that redrawing gives you back the same picture, and one Math.random() in this
     * function would quietly break it. Hashing the point index gives the same speckle forever.
     */
    case 'spray': {
      const R = Math.max(1, s.w * short) * 1.7
      const dots = 5
      ctx.lineWidth = 1
      for (let i = 0; i + 1 < s.p.length; i += 2) {
        const cx = X(i)
        const cy = Y(i + 1)
        for (let k = 0; k < dots; k++) {
          const seed = i * 7.13 + k * 3.71
          const a = noise(seed) * Math.PI * 2
          const d = Math.sqrt(noise(seed + 1.7)) * R
          const r = 0.6 + noise(seed + 3.3) * (R * 0.16)
          if (rainbow) ctx.fillStyle = wheel(((i / 2) * 8) / TURN)
          ctx.beginPath()
          ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      break
    }
    /**
     * Marker — broad, flat-ended and translucent, so crossing your own line shows.
     *
     * ⚠️ butt caps and a miter join, which is the whole difference from Brush. Round caps
     * make a pen; a chisel tip makes a marker, and the corners are where you see it.
     */
    case 'marker': {
      ctx.lineCap = 'butt'
      ctx.lineJoin = 'miter'
      ctx.lineWidth = Math.max(1, s.w * short) * 2.2
      ctx.globalAlpha = s.a * 0.55
      /* found by checking every case rather than by waiting to be told about this one too */
      if (rainbow) ctx.strokeStyle = spanWheel()
      ctx.beginPath()
      ctx.moveTo(X(0), Y(1))
      if (s.p.length === 2) ctx.lineTo(X(0), Y(1) + 0.01)
      for (let i = 2; i + 1 < s.p.length; i += 2) ctx.lineTo(X(i), Y(i + 1))
      ctx.stroke()
      break
    }
    /**
     * Nib — a calligraphy pen: the line thickens and thins with the DIRECTION you draw.
     *
     * ⚠️ width comes from the angle between the stroke and a fixed nib, so the same gesture
     * drawn sideways is fat and drawn along the nib is hairline. That is what makes handwriting
     * with it look written rather than traced, and it is the only tool here whose thickness is not
     * a setting.
     */
    case 'nib': {
      const NIB = -Math.PI / 4
      const wide = Math.max(1, s.w * short) * 2.4
      ctx.lineCap = 'butt'
      for (let i = 0; i + 3 < s.p.length; i += 2) {
        const ax = X(i)
        const ay = Y(i + 1)
        const bx = X(i + 2)
        const by = Y(i + 3)
        const angle = Math.atan2(by - ay, bx - ax)
        ctx.lineWidth = Math.max(0.4, wide * (0.12 + 0.88 * Math.abs(Math.sin(angle - NIB))))
        if (rainbow) ctx.strokeStyle = wheel(((i / 2) * 6) / TURN)
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.lineTo(bx, by)
        ctx.stroke()
      }
      break
    }
    /**
     * Pencil — thin, hard-edged, and very slightly unsteady.
     *
     * ⚠️ the wobble is DERIVED from the point index, like the spray's scatter, so the same
     * line redraws identically forever. It is tiny on purpose — a fraction of the line width —
     * because the point is to take the mechanical perfection off a stroke, not to make it look
     * drawn by someone unwell.
     */
    case 'pencil': {
      ctx.lineWidth = Math.max(0.4, s.w * short * 0.45)
      ctx.lineCap = 'round'
      if (rainbow) ctx.strokeStyle = spanWheel()
      ctx.beginPath()
      for (let i = 0; i + 1 < s.p.length; i += 2) {
        const j = noise(i * 2.17) - 0.5
        const k = noise(i * 3.91) - 0.5
        const x = X(i) + j * ctx.lineWidth * 1.6
        const y = Y(i + 1) + k * ctx.lineWidth * 1.6
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      if (s.p.length === 2) ctx.lineTo(X(0), Y(1) + 0.01)
      ctx.stroke()
      break
    }
    /**
     * Star — dragged from its centre outward, so the drag sets both size AND rotation.
     *
     * ⚠️ a shape tool, which means two points and not a path. Its second point is the tip of
     * one arm rather than an opposite corner, because a star has no meaningful bounding box to
     * drag — the gesture that makes sense for it is "how big, and which way up".
     */
    case 'star': {
      const cx = X(0)
      const cy = Y(1)
      const rx = X(2) - cx
      const ry = Y(3) - cy
      const R = Math.hypot(rx, ry)
      if (R < 0.5) break
      const rot = Math.atan2(ry, rx)
      const POINTS = 5
      /* ⚠️ the last tool that was still painting flat red on rainbow. A star is drawn from its
         CENTRE outward, so its bounding box is the circle it fits in rather than the drag. */
      if (rainbow) ctx.strokeStyle = boxWheel(ctx, cx - R, cy - R, cx + R, cy + R, TURN)
      ctx.beginPath()
      for (let i = 0; i < POINTS * 2; i++) {
        const r = i % 2 === 0 ? R : R * 0.42
        const a = rot + (i / (POINTS * 2)) * Math.PI * 2
        const x = cx + Math.cos(a) * r
        const y = cy + Math.sin(a) * r
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.closePath()
      ctx.stroke()
      break
    }
    /**
     * Arrow — drag from tail to head, and the head is drawn in proportion to the shaft.
     *
     * ⚠️ the head scales with the LENGTH, not with the brush size. A fixed head on a long
     * arrow looks like a pin, and on a short one it swallows the whole shape; tying it to the
     * distance dragged is what keeps a two-inch arrow and a two-pixel one recognisably the same
     * object.
     */
    case 'arrow': {
      const x0 = X(0)
      const y0 = Y(1)
      const x1 = X(2)
      const y1 = Y(3)
      const len = Math.hypot(x1 - x0, y1 - y0)
      if (len < 0.5) break
      const a = Math.atan2(y1 - y0, x1 - x0)
      const head = Math.min(len * 0.32, Math.max(6, s.w * short * 4))
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      if (rainbow) ctx.strokeStyle = boxWheel(ctx, x0, y0, x1, y1, TURN)
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y1)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x1 - Math.cos(a - 0.42) * head, y1 - Math.sin(a - 0.42) * head)
      ctx.moveTo(x1, y1)
      ctx.lineTo(x1 - Math.cos(a + 0.42) * head, y1 - Math.sin(a + 0.42) * head)
      ctx.stroke()
      break
    }
    /**
     * Crayon — waxy and broken up, laid down in several offset passes.
     *
     * ⚠️ the gaps are the point, and they are DERIVED, not random. A crayon skips where the
     * paper is high, so three passes at slightly different offsets with a few segments dropped
     * gives the same broken coverage — and deriving the pattern from the point index means the
     * same stroke breaks up in the same places every time it is redrawn.
     */
    case 'crayon': {
      const base = Math.max(1, s.w * short)
      ctx.lineCap = 'round'
      ctx.globalAlpha = s.a * 0.5
      if (rainbow) ctx.strokeStyle = spanWheel()
      for (let pass = 0; pass < 3; pass++) {
        ctx.lineWidth = base * (0.9 - pass * 0.22)
        const ox = (noise(pass * 9.1) - 0.5) * base * 0.7
        const oy = (noise(pass * 5.7) - 0.5) * base * 0.7
        let drawing = false
        ctx.beginPath()
        for (let i = 0; i + 1 < s.p.length; i += 2) {
          /* a skipped segment is where the wax did not take */
          if (noise(i * 1.7 + pass * 31) < 0.22) {
            drawing = false
            continue
          }
          const x = X(i) + ox
          const y = Y(i + 1) + oy
          if (!drawing) {
            ctx.moveTo(x, y)
            drawing = true
          } else ctx.lineTo(x, y)
        }
        if (s.p.length === 2) {
          ctx.moveTo(X(0) + ox, Y(1) + oy)
          ctx.lineTo(X(0) + ox, Y(1) + oy + 0.01)
        }
        ctx.stroke()
      }
      break
    }
    /**
     * Neon — a wide soft halo with a bright thin core down the middle.
     *
     * ⚠️ passes of the SAME path, not a blur. Canvas shadow blur is expensive and gets baked
     * into the saved picture at whatever size it was drawn; stroking the path again — fat and
     * faint, then thin and bright — costs a few strokes and scales with the drawing, which is
     * the whole reason this format keeps strokes instead of pixels.
     *
     * ⚠️ AND THE HALO IS SEVERAL OF THEM NOW, NOT ONE. A single stroke at 22 per cent is the same
     * strength right up to a hard edge, and on dark paper that is a gray capsule round a line, not
     * light. neonGlow says how many, how wide and how faint, so that they fade to nothing at the
     * same width the capsule had. They have been laid already, once, by the time this runs: see
     * neonLight.
     */
    case 'neon': {
      const base = neonBrush(s, w, h)
      if (light) {
        /* it was laid as strong as it should look, so it goes down as it is */
        ctx.globalAlpha = 1
        ctx.drawImage(light.from, light.x, light.y, light.w, light.h)
      } else {
        for (const glow of neonGlow(base, s.a)) {
          ctx.globalAlpha = glow.a
          ctx.lineWidth = glow.w
          neonPath(ctx, s.p, w, h)
          ctx.stroke()
        }
      }
      ctx.globalAlpha = s.a
      ctx.lineWidth = Math.max(0.6, base * 0.45)
      ctx.strokeStyle = rainbow ? wheel(0.5) : '#ffffff'
      neonPath(ctx, s.p, w, h)
      ctx.stroke()
      break
    }
    /**
     * Triangle — drawn into the box you drag, like Box and Ellipse.
     *
     * ⚠️ it shares the two-corner gesture rather than Star's centre-and-tip one, because a
     * triangle HAS a sensible bounding box and a star does not. Matching the tool beside it is
     * worth more than being clever about it.
     */
    case 'triangle': {
      const x0 = X(0)
      const y0 = Y(1)
      const x1 = X(2)
      const y1 = Y(3)
      const l = Math.min(x0, x1)
      const r = Math.max(x0, x1)
      const t = Math.min(y0, y1)
      const b = Math.max(y0, y1)
      ctx.lineJoin = 'round'
      if (rainbow) ctx.strokeStyle = boxWheel(ctx, l, t, r, b, TURN)
      ctx.beginPath()
      ctx.moveTo((l + r) / 2, t)
      ctx.lineTo(r, b)
      ctx.lineTo(l, b)
      ctx.closePath()
      ctx.stroke()
      break
    }
    default: {
      // brush, eraser and line are all a polyline; a line just happens to have two points
      if (rainbow) {
        /* ⚠️ A LINE IS TWO POINTS, so "one hue per segment" is one hue for the whole thing —
           which is why a rainbow line came out flat red while a rainbow brush stroke did not. Two
           points get the gradient the shape tools use; anything longer keeps the per-segment walk,
           which follows the path rather than its bounding box. */
        if (s.p.length === 4) {
          ctx.strokeStyle = boxWheel(ctx, X(0), Y(1), X(2), Y(3), TURN)
          ctx.beginPath()
          ctx.moveTo(X(0), Y(1))
          ctx.lineTo(X(2), Y(3))
          ctx.stroke()
          break
        }
        /* segment by segment, because one path can only carry one colour — and the joins do not
           show, since round caps at this width overlap by more than a segment's length */
        let travelled = 0
        for (let i = 0; i + 3 < s.p.length; i += 2) {
          const ax = X(i)
          const ay = Y(i + 1)
          const bx = X(i + 2)
          const by = Y(i + 3)
          ctx.strokeStyle = wheel(travelled / TURN)
          ctx.beginPath()
          ctx.moveTo(ax, ay)
          ctx.lineTo(bx, by)
          ctx.stroke()
          travelled += Math.hypot(bx - ax, by - ay)
        }
        if (s.p.length === 2) {
          ctx.beginPath()
          ctx.moveTo(X(0), Y(1))
          ctx.lineTo(X(0), Y(1) + 0.01)
          ctx.stroke()
        }
        break
      }
      ctx.beginPath()
      ctx.moveTo(X(0), Y(1))
      if (s.p.length === 2) ctx.lineTo(X(0), Y(1) + 0.01) // a single tap should leave a dot
      for (let i = 2; i + 1 < s.p.length; i += 2) ctx.lineTo(X(i), Y(i + 1))
      ctx.stroke()
    }
  }
  /**
   * The runs a wet brush leaves behind it.
   *
   * ⚠️ NOT A `case`, SO THE LINE ITSELF COSTS NOTHING TO WRITE. `drip` falls into the default
   * branch above and is drawn as the polyline every freehand tool is — rainbow, eraser, taps and
   * all — and the ink it sheds is extra geometry on top rather than a second renderer that has
   * to be kept in step with the first.
   *
   * ⚠️ AFTER THE LINE, NOT BEFORE IT. A run leaves the underside of a stroke, so the stroke has
   * to be there for it to leave: painted first, the line sits over the top of every run and they
   * read as drips landing on it from something above.
   */
  /**
   * The coat, laid along the line.
   *
   * ⚠️ THE LAY IS WORKED OUT HERE AND NOT IN fur.ts, because it is the one part that needs the
   * canvas. A direction in the drawing's own space is not a direction on screen — x is scaled by
   * the width and y by the height — so the travel direction is taken in PIXELS and the hair's own
   * `turn` is added to the reverse of it. The same split ember makes, and the reason its sparks
   * leave the line correctly whatever shape the paper is.
   *
   * ⚠️ AND THE DIRECTION COMES FROM THE NEIGHBOUR BEHIND, falling back to the one ahead at the
   * very start. Reading only forwards would leave the last hair of every stroke with no direction
   * to lie along and standing bolt upright, which is exactly where the eye goes.
   */
  if (s.t === 'fur') {
    const hairs = furFrom(s.p, s.w)
    /* nearest point index for a hair, so the lay follows the line it actually grew on */
    const at = new Map<string, number>()
    for (let i = 0; i + 1 < s.p.length; i += 2) at.set(s.p[i] + ',' + s.p[i + 1], i)
    ctx.lineWidth = Math.max(0.4, s.w * short * 0.3)
    for (const hair of hairs) {
      const i = at.get(hair.x + ',' + hair.y)
      if (i === undefined) continue
      const bx = i >= 2 ? X(i) - X(i - 2) : i + 3 < s.p.length ? X(i + 2) - X(i) : 1
      const by = i >= 2 ? Y(i + 1) - Y(i - 1) : i + 3 < s.p.length ? Y(i + 3) - Y(i + 1) : 0
      /* straight BACK: the reverse of travel, which is which way a coat sweeps */
      const back = Math.atan2(-by, -bx)
      const a = back + hair.turn
      const px = X(i)
      const py = Y(i + 1)
      const len = hair.len * short
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len)
      ctx.stroke()
    }
  }
  if (s.t === 'drip') {
    const runs = dripsFrom(s.p, s.w)
    for (const d of runs) {
      const px = d.x * w
      const top = d.y * h
      const len = d.fall * short
      /* ⚠️ STRAIGHT DOWN IN THE PICTURE'S OWN SPACE, because that is where down is for whoever
         is looking at it. Following the stroke's normal would be more correct about the brush and
         less correct about gravity, and gravity is the thing anybody can see is wrong. */
      ctx.lineWidth = Math.max(0.4, d.thick * short)
      ctx.beginPath()
      ctx.moveTo(px, top)
      ctx.lineTo(px, top + len)
      ctx.stroke()
      /**
       * ⚠️ AND A BEAD ON THE END, which is the detail that makes it read as liquid rather than as
       * a tick. Surface tension gathers a run's ink at its lowest point; without it the taper
       * just stops, and a line that stops is a line.
       */
      const bead = Math.max(0.5, d.thick * short * 0.9)
      ctx.beginPath()
      ctx.arc(px, top + len, bead, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

/**
 * The same drawing, small enough to live in a profile block.
 *
 * ⚠️ Points become INTEGER THOUSANDTHS. A brush stroke is a list of fractions, and JSON writes
 * 0.4833333333333333 as eighteen characters of precision nobody can see — the canvas is at most a
 * couple of thousand pixels across, so a thousandth is already finer than a pixel. Measured on a
 * real doodle it is roughly a five-fold saving, which is the difference between a drawing fitting
 * on a profile and not.
 *
 * The tool becomes its index and the colour loses its hash, for the same reason: this is the same
 * picture written down more tersely, not a second format with its own meaning. It goes back out
 * through readDrawing, so a packed drawing gets exactly the same validation as any other.
 */
export type PackedDrawing = {
  /**
   * ⚠️ EVERY FIXED FIELD ADDED HERE GOES IN THE MIDDLE OF THE ROW, which is why the version has to
   * move each time. A row is positional — the points run to the end — so a reader that met a
   * newer row would take a modifier as its first x coordinate and draw nonsense. Older versions
   * are all still read, so nobody's saved work moves.
   *
   * v2 [tool, colour, alpha, width, ...points]
   * v3 + symmetry
   * v4 + echo
   */
  /** 4 for a flat drawing, 5 once layers or frames are in use — see packDrawing */
  v: 4 | 5
  n: string
  r: number
  /** background, hash-less hex, or 0 for none */
  b: string | 0
  /** layer names, v5 only */
  l?: string[]
  /** frames a second, v5 only */
  fp?: number
  /**
   * What kind of hit each part throws — see Drawing.hits.
   *
   * ⚠️ NO VERSION BUMP, AND THAT IS NOT AN OVERSIGHT. The rule above is about the stroke ROW,
   * which is positional — a new fixed field there shifts everything after it, so a reader that
   * did not know about it would take a modifier as a coordinate. This is a NAMED key on the
   * document, so an older build simply does not look at it and reads the same picture it always
   * did, and a newer build reading an older file finds nothing and lets the drawing decide.
   */
  h?: Record<string, string>
  /** what each LAYER acts like, by layer index — see Drawing.acts */
  ac?: Record<string, string>
  /** what each FRAME is a pose of, by frame index — see Drawing.poses. Named key, no bump. */
  po?: Record<string, string>
  /** what each LAYER casts, by layer index — see Drawing.spells. Named key, no bump. */
  sp?: Record<string, string>
  /** how many ticks each FRAME stays up, by frame index — see Drawing.holds. Named key, no bump. */
  ho?: Record<string, number>
  /**
   * [tool, colour, alpha%, width‰, segments, echoes, ...points‰] — colour 0 none, 1 rainbow.
   * v5 inserts [layer, frame] after echoes, frame -1 meaning every frame.
   */
  s: Array<[number, string | 0 | 1, number, number, number, number, ...number[]]>
}

/**
 * The guide layers, packed: which layers, what they are called, and their rows.
 *
 * ⚠️ ALWAYS THE LONG ROW, layer and frame included, whatever version the document says it is. A
 * flat drawing on one layer writes the short row — and its guide is on another layer by
 * definition, so the short row would put every guide stroke on the layer it was kept off.
 */
export type PackedGuide = { a: number[]; n?: string[]; s: PackedDrawing['s'] }

/**
 * The packed form for keeping: your gallery, your account, a backup file, a friend joining.
 *
 * ⚠️ `g` IS A NAMED KEY LIKE `h` AND `ho`, and an older copy of the site does not look at it — so
 * it opens the picture without its guide. That is the reason it is one key beside the rows rather
 * than rows of its own among them: a copy that did not know the word would have drawn them.
 */
export type PackedKept = PackedDrawing & { g?: PackedGuide }

/**
 * The tools you DRAG to draw a path, as opposed to those taking two corners or a single point.
 *
 * ⚠️ One definition, because the paint room asks this twice — once to decide what a new stroke
 * starts as, and again on every pointer move to decide whether to append a point or move a
 * corner. Those were two hand-written lists of the same two tools, and adding a third to one but
 * not the other gives you a brush that draws one straight line from where you pressed: it looks
 * like the tool is broken rather than like a list is out of date.
 */
/**
 * A stroke under a matrix — its points AND its thickness.
 *
 * ⚠️ THE WIDTH IS THE HALF THAT WAS MISSING, and leaving it out is what opens gaps in a
 * drawing you stretch: geometry is two-dimensional and lives in `p`, but thickness is one scalar
 * in `w`, so scaling a selection spread the points apart and left every line exactly as thin as
 * it was. Two strokes drawn overlapping came apart. Reported as gaps "in the lines that use to
 * overlap".
 *
 * ⚠️ THE FACTOR IS THE SQUARE ROOT OF THE DETERMINANT, which is the one number that answers
 * this for every matrix the room can build. A rotation's determinant is exactly 1, so turning
 * something never thickens it and no special case is needed. A uniform scale's is s², so the
 * factor is s. A stretch's is sx·sy, so the factor is the geometric mean — the honest scalar
 * answer to a question that has none, because one number cannot be wide across and narrow down.
 *
 * ⚠️ Clamped to the range readStroke allows, so a transform cannot produce a stroke the
 * reader would later reject or clamp differently on the way back in.
 */
/**
 * The same strokes, re-laid on a page of a different shape, keeping their proportions.
 *
 * ⚠️ CHANGING THE PAPER USED TO CHANGE THE PICTURE. Points are stored 0–1 against the page, so
 * a point sits at the same FRACTION of a page whatever shape it is — which means swapping a 16:9
 * page for a square one squashes everything on it. Right if the page is a window onto a bigger
 * idea, wrong for a drawing, where the thing you made is the thing you want to keep. Reported as
 * changing the shape still stretching the strokes.
 *
 * ⚠️ FITS RATHER THAN FILLS, so nothing is ever pushed off the page. Whichever axis has gained
 * room is the one that gives it back: going wider compresses x and leaves margins at the sides,
 * going narrower compresses y. The picture keeps its shape and its position in the middle.
 *
 * ⚠️ AND THE WIDTHS ARE LEFT ALONE. A stroke's width is a fraction of the page's SHORT side, and
 * the point of this is that the drawing comes out the same size on screen — scaling the widths by
 * the squeeze, the way a free transform does, would thin every line for no reason anybody asked
 * for.
 */
export function reshapeStrokes(strokes: Stroke[], from: number, to: number): Stroke[] {
  if (!(from > 0) || !(to > 0)) return strokes
  const k = from / to
  if (Math.abs(k - 1) < 0.002) return strokes
  const sx = k <= 1 ? k : 1
  const sy = k <= 1 ? 1 : 1 / k
  /* the same range readStroke allows, for the same reason xformStroke clamps */
  const at = (v: number, by: number) => Math.max(-0.5, Math.min(1.5, 0.5 + (v - 0.5) * by))
  return strokes.map((st) => {
    const p = st.p.slice()
    for (let i = 0; i + 1 < p.length; i += 2) {
      p[i] = at(p[i], sx)
      p[i + 1] = at(p[i + 1], sy)
    }
    return { ...st, p }
  })
}

export function xformStroke(
  s: Stroke,
  m: [number, number, number, number, number, number],
): Stroke {
  const [a, b, c, d, e, f] = m
  const p = s.p.slice()
  for (let i = 0; i + 1 < p.length; i += 2) {
    const x = p[i]
    const y = p[i + 1]
    /* ⚠️ clamped to the same range readStroke allows, because a transform is the one edit
       that can push a point arbitrarily far and these become canvas coordinates */
    p[i] = Math.max(-0.5, Math.min(1.5, a * x + c * y + e))
    p[i + 1] = Math.max(-0.5, Math.min(1.5, b * x + d * y + f))
  }
  const k = Math.sqrt(Math.abs(a * d - b * c)) || 1
  return { ...s, p, w: Math.max(0.0015, Math.min(0.25, s.w * k)) }
}

/**
 * The same drawing with the points nobody can see taken out.
 *
 * ⚠️ FOR CARRYING, NOT FOR KEEPING. A profile block holds the whole drawing inside a capped
 * config (CONFIG_LIMIT), and a pet is a whole drawing, so a detailed one can outgrow it — measured,
 * a pet of sixty smooth hand-drawn strokes wanted four times the room a block had. This is what makes it fit
 * without asking anybody to draw less: the room records a point every 0.002 of the canvas WHILE
 * DRAWING AT FULL SIZE, and the same pet on a profile is about 180 pixels across, where 0.002 is a
 * third of a pixel. Most of what is stored was never going to be visible there.
 *
 * The gallery and the Pets room keep the full-detail original either way. Only the copy that
 * travels into a block is thinned, because that copy has a size limit and a known display size.
 *
 * ⚠️ FREEHAND ONLY. A shape tool's points are not a path — two corners, a centre and a
 * radius, a baseline — and a fill's are a seed point followed by the region it was allowed to
 * cover. Running a path simplifier over either would not thin them, it would move them.
 *
 * ⚠️ Ramer–Douglas–Peucker, with an explicit stack rather than recursion: the depth is
 * data-dependent and a long smooth stroke is exactly the shape that makes it deep.
 */
/**
 * How hard to thin, in order, until it fits.
 *
 * ⚠️ ONE LADDER, BECAUSE THERE WERE THREE ANSWERS TO ONE QUESTION. Three places need a drawing
 * to fit somewhere it does not: the park (11,500 characters on the wire), a pet block and an art
 * block (64,000 in a profile config). The park thinned down a ladder until it fitted; the pet
 * block thinned ONCE at a fixed tolerance and greyed out anything still too big; the art block
 * did not thin at all and simply refused. Same problem, three behaviours, and two of them tell
 * somebody to go and draw something simpler.
 *
 * ⚠️ AND THE FIRST RUNG IS THE TOLERANCE THAT WAS ALWAYS USED, so a drawing that already fitted
 * travels exactly as it did — nothing anybody has made looks different today. Only a drawing
 * that would have been TURNED AWAY gets a rougher copy, and a rougher copy of your creature
 * somewhere beats your creature not being allowed there.
 */
export const THIN_LADDER = [0.0022, 0.0038, 0.0065, 0.011, 0.018, 0.03]

/**
 * Thin a drawing only as hard as it has to, until it fits where it is going.
 *
 * ⚠️ GENERIC IN WHAT IT MAKES, because the three callers measure different things: the park
 * measures a packed drawing's JSON, a pet block measures a packed PET, and an art block measures
 * the whole config object the drawing is one key of. Handing the ladder a `make` and a `fits` is
 * what lets one implementation answer all three without any of them knowing about the others.
 *
 * ⚠️ IT RETURNS THE ROUGHEST ATTEMPT WHEN NOTHING FITS, rather than null. The caller still has
 * to ask whether the answer fits — but it gets the best available copy to say that about, and
 * incompressible input is the only case that reaches it. Measured: a hand-drawn creature thins
 * 25x (282,690 characters to 11,361), while noise manages 43% and is what genuinely will not go.
 */
export function fitDrawing<T>(
  art: Drawing,
  make: (d: Drawing) => T,
  fits: (made: T) => boolean,
): T {
  let last = make(simplifyDrawing(art, THIN_LADDER[0]))
  for (const tol of THIN_LADDER) {
    last = make(simplifyDrawing(art, tol))
    if (fits(last)) return last
  }
  return last
}

export function simplifyDrawing(d: Drawing, tol: number): Drawing {
  return {
    ...d,
    strokes: d.strokes.map((s) =>
      isFreehand(s.t) && s.p.length > 6 ? { ...s, p: thin(s.p, tol) } : s,
    ),
  }
}

function thin(p: number[], tol: number): number[] {
  const n = p.length / 2
  if (n < 3) return p
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1
  const stack: Array<[number, number]> = [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    if (b - a < 2) continue
    const ax = p[a * 2]
    const ay = p[a * 2 + 1]
    const bx = p[b * 2]
    const by = p[b * 2 + 1]
    const dx = bx - ax
    const dy = by - ay
    const len = Math.hypot(dx, dy)
    let far = -1
    let best = tol
    for (let i = a + 1; i < b; i++) {
      const x = p[i * 2]
      const y = p[i * 2 + 1]
      /* distance to the segment, or to the point itself when the segment has no length */
      const gap = len
        ? Math.abs(dy * x - dx * y + bx * ay - by * ax) / len
        : Math.hypot(x - ax, y - ay)
      if (gap > best) {
        best = gap
        far = i
      }
    }
    if (far < 0) continue
    keep[far] = 1
    stack.push([a, far], [far, b])
  }
  const out: number[] = []
  for (let i = 0; i < n; i++)
    if (keep[i]) {
      out.push(p[i * 2], p[i * 2 + 1])
    }
  return out
}

export const isFreehand = (t: Tool) =>
  t === 'brush' ||
  t === 'eraser' ||
  t === 'spray' ||
  t === 'marker' ||
  t === 'nib' ||
  t === 'pencil' ||
  t === 'crayon' ||
  t === 'neon' ||
  /* ⚠️ AND BEING IN HERE MEANS ITS POINTS GET THINNED to fit a byte ceiling, which is the whole
     reason dripsFrom seeds itself from a point's POSITION and not its index — see drip.ts. */
  t === 'drip' ||
  t === 'fur'

/**
 * ⚠️ APPEND ONLY, NEVER REORDER. A packed stroke stores its tool as an INDEX into this
 * list, so moving an entry silently repaints every drawing anyone has ever saved — a brush stroke
 * becomes an eraser, and the picture is gone with no error to explain it. New tools go on the end.
 */
const TOOL_ORDER = TOOLS.map(([t]) => t)

/** Strokes as packed rows — the long one, with a layer and a frame in it, or the short one. */
const rowsOf = (strokes: Stroke[], layered: boolean): PackedDrawing['s'] =>
  /* ⚠️ The words go on the END of the row, after the points. A reader that does not know
     about text does `row.slice(fixed)` and then keeps only the numbers — so an older build
     drops the string and still draws the baseline, rather than choking on it. */
  strokes.map((k) => [
    Math.max(0, TOOL_ORDER.indexOf(k.t)),
    k.c === NONE ? 0 : k.c === RAINBOW ? 1 : k.c.slice(1),
    Math.round(k.a * 100),
    Math.round(k.w * 1000),
    k.k ?? 0,
    k.e ?? 0,
    // ⚠️ -1, not 0: "on every frame" has to survive the round trip, and 0 is a real frame
    ...(layered ? [k.l ?? 0, k.f ?? -1] : []),
    ...k.p.map((n) => Math.round(n * 1000)),
    ...(k.x ? [k.x] : []),
  ]) as PackedDrawing['s']

/**
 * A drawing as ANYBODY may read it: a profile, the park, a bout, a map, a shot file.
 *
 * ⚠️ IT NEVER WRITES THE GUIDE, and that is why it kept its name when packKept arrived beside it.
 * Every place that shares a drawing already calls this one, so a place nobody thought about is a
 * place that shares nothing extra.
 */
export function packDrawing(d: Drawing): PackedDrawing {
  /**
   * ⚠️ WRITTEN AS VERSION 4 UNLESS LAYERS OR FRAMES ARE ACTUALLY USED.
   *
   * Every fixed field costs two more numbers on EVERY stroke, and a block on a profile gets
   * a capped budget for everything it holds — so making all existing drawings pay for an animation
   * feature they do not use would take room away from the picture itself and, worse, would grow
   * files that are already saved the moment they were next opened. A flat drawing still writes
   * the format it wrote before, byte for byte, and only an animation pays for being one.
   */
  /**
   * ⚠️ NAMED LAYERS COUNT, EVEN WHEN THERE IS ONLY ONE. This asked whether any stroke carried
   * a truthy `l` or a frame — and layer ZERO is not truthy, so a drawing whose only layer was
   * named came out as a flat version-4 file with the `l` list dropped on the floor. Measured: a
   * one-layer drawing called `body` packed and unpacked to a drawing with no names at all, which
   * in the minions module is the difference between a creature that breathes and a creature the
   * rig cannot read. Three named layers with everything drawn on the first behaved the same way.
   */
  const layered = d.strokes.some((k) => k.l || k.f !== undefined) || !!d.layers?.length
  const holds = readHolds(d.holds, frameCount(d))
  return {
    v: layered ? 5 : 4,
    n: d.name,
    r: Math.round(d.ratio * 100) / 100,
    b: d.bg ? d.bg.slice(1) : 0,
    ...(layered && d.layers?.length ? { l: d.layers } : {}),
    ...(layered && d.fps ? { fp: d.fps } : {}),
    /* ⚠️ NOT GATED ON `layered`, unlike the two above. Those are animation fields and the note
       on packDrawing is about not making a flat drawing pay for being an animation — but a
       creature with one layer can still have chosen what its pounce does, and dropping that
       because it has no second layer would lose the choice of the simplest creature there is. */
    ...(d.hits && Object.keys(d.hits).length ? { h: d.hits } : {}),
    /* ⚠️ not gated on `layered` either, and for the same reason — see above */
    ...(d.acts && Object.keys(d.acts).length ? { ac: d.acts } : {}),
    ...(d.poses && Object.keys(d.poses).length ? { po: d.poses } : {}),
    ...(d.spells && Object.keys(d.spells).length ? { sp: d.spells } : {}),
    /* only frames that exist and only real holds, so one picture always packs one way */
    ...(holds ? { ho: holds } : {}),
    s: rowsOf(d.strokes, layered),
  }
}

/**
 * A drawing as YOU keep it: the same document, with its guide layers beside it.
 *
 * ⚠️ FOR YOUR OWN COPIES, AND FOR A FRIEND YOU ARE DRAWING WITH — the gallery, the account, a
 * backup file, and somebody joining the page, who is looking at your sketch already. Losing the
 * sketch when you press Keep would be losing work, which is the one thing Keep is for.
 */
export function packKept(d: Drawing): PackedKept {
  const g = d.guide
  if (!g?.layers.length) return packDrawing(d)
  /* ⚠️ THE HOLDS AGAIN, because the ones packDrawing wrote stop at the last frame of the PICTURE.
     A frame with only a sketch on it so far is a frame of yours, and how long it stays up came back
     as one tick from every save, with the room saying it was saved. */
  const holds = readHolds(d.holds, heldFrames(d))
  return {
    ...packDrawing(d),
    ...(holds ? { ho: holds } : {}),
    g: {
      a: g.layers,
      ...(g.names.some(Boolean) ? { n: g.names } : {}),
      s: rowsOf(g.strokes, true),
    },
  }
}

/**
 * A drawing as the ACCOUNT keeps it — and only the account. See dense.ts for why it is a
 * different shape from packDrawing and why nothing another person's browser reads may use it.
 */
export const packForAccount = (d: Drawing) => packDense(packKept(d))

/** Packed rows as raw strokes, `fixed` numbers in front of the points. Nothing here is trusted. */
function openRows(rows: unknown[], fixed: number): unknown[] {
  const strokes: unknown[] = []
  for (const row of rows.slice(0, MAX_STROKES)) {
    if (!Array.isArray(row) || row.length < 5) continue
    const [ti, c, a, w] = row as [number, string | 0 | 1, number, number]
    const k = fixed > 4 ? (row[4] as number) : 0
    const e = fixed > 5 ? (row[5] as number) : 0
    const l = fixed > 6 ? (row[6] as number) : 0
    const fr = fixed > 7 ? (row[7] as number) : -1
    /* the words, if this row has any — the colour is a string too, but it is never last */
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
      // ⚠️ anything below zero means the stroke never chose a frame, so it shows on all of them
      f: typeof fr === 'number' && fr >= 0 ? fr : undefined,
      x: words,
      p: pts.filter((n) => typeof n === 'number').map((n) => n / 1000),
    })
  }
  return strokes
}

function unpack(v: Record<string, unknown>): Drawing | null {
  if (!Array.isArray(v.s)) return null
  /**
   * ⚠️ ONE TABLE, not a chain of version checks. Each version added a fixed field in front of the
   * points, so the only thing a reader needs to know is HOW MANY there are — and the next
   * modifier is then a single line here rather than another branch through the loop. Anything
   * unrecognised, including a document with no version at all, is read as the original four.
   */
  const FIXED: Record<number, number> = { 2: 4, 3: 5, 4: 6, 5: 8 }
  const fixed = FIXED[typeof v.v === 'number' ? v.v : 2] ?? 4
  /* the guide's rows are the long ones whatever the document's version says — see PackedGuide */
  const g = v.g as Record<string, unknown> | null | undefined
  return readDrawing({
    name: v.n,
    ratio: v.r,
    bg: typeof v.b === 'string' ? `#${v.b}` : null,
    layers: Array.isArray(v.l) ? v.l : undefined,
    fps: typeof v.fp === 'number' ? v.fp : undefined,
    /* readDrawing is what decides whether any of this is allowed — see smallMap */
    hits: v.h,
    acts: v.ac,
    poses: v.po,
    spells: v.sp,
    holds: v.ho,
    guide:
      g && typeof g === 'object'
        ? { layers: g.a, names: g.n, strokes: Array.isArray(g.s) ? openRows(g.s, 8) : [] }
        : undefined,
    strokes: openRows(v.s, fixed),
  })
}

/** Replay a whole drawing onto a blank context. */
/**
 * Replay a whole drawing onto a blank context.
 *
 * ⚠️ The BACKGROUND IS NOT PAINTED HERE. It belongs behind the canvas, or the eraser would
 * cut through it — see Drawing.bg. Anything showing a drawing puts `d.bg` behind the surface and
 * calls this on top.
 */
export type DrawView = {
  /** which frame to show. Undefined shows frame 0 of an animation, or everything if it is flat. */
  frame?: number
  /** layer indices to leave out */
  hidden?: number[]
}

const framesOf = (strokes: Stroke[]): number =>
  strokes.reduce((n, s) => (s.f === undefined ? n : Math.max(n, s.f + 1)), 0)

/** How many frames the drawing has, or 0 for one that is not an animation. */
export const frameCount = (d: Drawing): number => framesOf(d.strokes)

/**
 * How many frames there are to hold in your own copy: the drawing's, and any its sketch runs on to.
 *
 * ⚠️ ONLY FOR WHAT IS KEPT, never for what is shown. A frame that is all guide is not in the
 * animation, so every player goes on asking frameCount.
 */
export const heldFrames = (d: Pick<Drawing, 'strokes' | 'guide'>): number =>
  Math.max(framesOf(d.strokes), framesOf(d.guide?.strokes ?? []))

/** The highest layer any stroke sits on, at least one. */
export const layerCount = (d: Drawing): number =>
  Math.max(
    d.layers?.length ?? 0,
    d.strokes.reduce((n, s) => Math.max(n, (s.l ?? 0) + 1), 1),
  )

/**
 * A run of strokes onto a context, with each layer erasing only itself.
 *
 * ⚠️ AN ERASER BELONGS TO ITS LAYER, and until this it belonged to the whole picture. Rubbing
 * out part of a middle layer took the layers behind it away as well, because the eraser is
 * destination-out and destination is whatever is already on the canvas — reported as "tough to
 * work with", which is generous.
 *
 * It is the argument the onion skin already makes about frames (onion.ts), and it is the same
 * argument: compositing a FINISHED image means the thing can only ever erase itself, which is
 * what a layer is. The fix was to notice that layers deserved the answer frames already had.
 *
 * ⚠️ AND IT COSTS NOTHING WHEN IT CHANGES NOTHING, which is the whole reason it is shaped like
 * this. Per-layer compositing is only ever VISIBLE when an eraser is in play: with no eraser the
 * layers land on the same pixels in the same order either way. So one layer, or no eraser, takes
 * the loop it always took — that is every drawing made before today and most made after, and it
 * means the common case pays nothing for a correctness fix it never needed.
 *
 * ⚠️ ITS OWN SURFACE, not the onion's. A ghost is painted onto one of its own by calling this,
 * and handing both the same canvas would have each wipe the other's work mid-frame.
 */
let deck: HTMLCanvasElement | null = null
function paintBand(ctx: CanvasRenderingContext2D, list: Stroke[], w: number, h: number) {
  let erases = false
  let spread = false
  let first = -1
  for (const s of list) {
    if (s.t === 'eraser') erases = true
    const l = s.l ?? 0
    if (first < 0) first = l
    else if (l !== first) spread = true
  }
  if (!erases || !spread) {
    for (const s of list) paintStroke(ctx, s, w, h)
    return
  }
  if (!deck) deck = document.createElement('canvas')
  if (deck.width !== w || deck.height !== h) {
    deck.width = w
    deck.height = h
  }
  const dc = deck.getContext('2d')
  if (!dc) {
    for (const s of list) paintStroke(ctx, s, w, h)
    return
  }
  /* ⚠️ the list arrives sorted by layer and the sort is stable, so a layer is a RUN in it —
     walking to the next boundary beats grouping into a map that is thrown away every frame */
  for (let i = 0; i < list.length; ) {
    const layer = list[i].l ?? 0
    let j = i
    while (j < list.length && (list[j].l ?? 0) === layer) j++
    dc.setTransform(1, 0, 0, 1, 0, 0)
    dc.clearRect(0, 0, w, h)
    for (let n = i; n < j; n++) paintStroke(dc, list[n], w, h)
    ctx.drawImage(deck, 0, 0)
    i = j
  }
}

export function paintDrawing(
  ctx: CanvasRenderingContext2D,
  d: Drawing,
  w: number,
  h: number,
  view?: DrawView,
) {
  ctx.clearRect(0, 0, w, h)
  const hidden = view?.hidden
  const visible = (s: Stroke) => !hidden?.length || !hidden.includes(s.l ?? 0)
  /**
   * ⚠️ Sorted by layer, and sort is stable, so strokes on the same layer keep the order they
   * were drawn in. Order is the ONLY thing a layer means to the renderer.
   */
  const ordered = (list: Stroke[]) => list.sort((a, b) => (a.l ?? 0) - (b.l ?? 0))
  const frames = frameCount(d)

  // a flat drawing, or an explicit request for everything at once
  if (!frames) {
    paintBand(ctx, ordered(d.strokes.filter(visible)), w, h)
    return
  }
  const now = Math.max(0, Math.min(frames - 1, view?.frame ?? 0))

  // ⚠️ a stroke with no frame belongs to every frame, so it is drawn here with whichever is up
  paintBand(
    ctx,
    ordered(d.strokes.filter((s) => (s.f === undefined || s.f === now) && visible(s))),
    w,
    h,
  )
}

/**
 * The one genuinely raster operation, kept because a paint program without a fill bucket is not
 * a paint program.
 *
 * ⚠️ Scanline flood, not the four-way recursion everyone writes first. Recursing per pixel
 * overflows the stack on any real area — a 900×600 region is half a million frames deep — and the
 * naive queue-of-pixels version allocates one entry per pixel. Filling whole horizontal runs and
 * queueing only the rows above and below keeps the queue proportional to the SHAPE rather than
 * its area.
 *
 * The tolerance exists because anti-aliased edges are not exactly the colour they look; without
 * it a fill stops dead at the soft edge of a brush stroke and leaves a halo.
 */
/**
 * @param limit the region the flood may touch, in 0–1 space, or null for the whole canvas
 * @param measure true to work out where it WOULD go without changing a pixel
 * @returns where it went, in 0–1 space, or null if it went nowhere
 *
 * ⚠️ THE LIMIT IS WHY A FILL SURVIVES ITS SHAPE MOVING. A fill is an operation replayed over
 * whatever is underneath it, so moving the strokes that bounded it changes what it finds — and an
 * opened boundary means it stops being a shape and becomes the whole page. Measured: move a filled
 * box out from under its own seed and the fill goes from 11% of the picture to 87% of it. Carrying
 * the region it covered the first time means the worst a moved boundary can now do is leave the
 * colour where it was, instead of swallowing the drawing.
 */
/**
 * A colour as three bytes, whatever kind of colour string it is.
 *
 * ⚠️ THE BUCKET ASSUMED HEX AND THE RAINBOW IS NOT HEX. Every other tool hands the canvas a
 * colour string and lets it parse; this one writes bytes into an ImageData by hand, and it read
 * them with parseInt on slices of a `#rrggbb`. A rainbow is `hsl(300 92% 58%)`, so slice(1,3) is
 * "sl", parseInt of that is NaN, and NaN stored into a Uint8ClampedArray is zero — which is why
 * filling with the rainbow painted flat black. Reported by somebody trying it for the first time.
 *
 * ⚠️ ASKED OF THE CANVAS RATHER THAN PARSED, because the set of colour syntaxes only grows and
 * a second parser beside the browser's is a second thing to be wrong. Hex stays a fast path since
 * it is nearly every fill.
 */
let inkPad: CanvasRenderingContext2D | null = null
function inkBytes(colour: string | null): [number, number, number] {
  if (!colour) return [0, 0, 0]
  if (/^#[0-9a-f]{6}$/i.test(colour))
    return [
      parseInt(colour.slice(1, 3), 16),
      parseInt(colour.slice(3, 5), 16),
      parseInt(colour.slice(5, 7), 16),
    ]
  try {
    if (!inkPad) {
      const c = document.createElement('canvas')
      c.width = 1
      c.height = 1
      inkPad = c.getContext('2d', { willReadFrequently: true })
    }
    if (!inkPad) return [0, 0, 0]
    inkPad.clearRect(0, 0, 1, 1)
    inkPad.fillStyle = '#000000'
    inkPad.fillStyle = colour
    inkPad.fillRect(0, 0, 1, 1)
    const d = inkPad.getImageData(0, 0, 1, 1).data
    return [d[0], d[1], d[2]]
  } catch {
    return [0, 0, 0]
  }
}

export function floodFill(
  ctx: CanvasRenderingContext2D,
  cssX: number,
  cssY: number,
  hex: string | null,
  alpha: number,
  limit?: { x0: number; y0: number; x1: number; y1: number } | null,
  measure = false,
): { x0: number; y0: number; x1: number; y1: number } | null {
  /**
   * ⚠️ DEVICE PIXELS, NOT CSS PIXELS — and getting this wrong is why only the top-left of the
   * picture could be filled.
   *
   * The context carries a dpr transform so drawing can be written in CSS units, but getImageData
   * and putImageData ignore transforms entirely: they always address the backing store. Passing
   * the CSS width meant reading a rectangle of (1/dpr) of the canvas, so on a normal 2x screen
   * the fill only ever saw the top-left QUARTER — drawable everywhere, fillable in one corner.
   *
   * So the whole flood works in device pixels and the seed point is converted on the way in.
   */
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  const t = ctx.getTransform()
  /**
   * ⚠️ THE WHOLE MATRIX, NOT TWO OF ITS SIX NUMBERS. `a` and `d` alone are a scale, which
   * is all the paint room's own canvas ever carries — but a posed creature is drawn with each
   * part under its own transform, and those turn. Using a/d there reads the wrong pixel by
   * however much the part is rotated. Written out in full this is the same answer wherever
   * b and c are zero, so nothing that worked stops working.
   */
  const toDevice = (x: number, y: number): [number, number] => [
    x * t.a + y * t.c + t.e,
    x * t.b + y * t.d + t.f,
  ]
  const [sxf, syf] = toDevice(cssX, cssY)
  const sx = Math.round(sxf)
  const sy = Math.round(syf)
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return null
  /**
   * The limit in device pixels, with a little slack for the soft edge a brush leaves.
   *
   * ⚠️ THROUGH THE SAME TRANSFORM AS THE SEED, which is what paintStroke's note beside
   * points 2–5 always claimed happened and never did. The seed was mapped by the matrix and
   * the box was multiplied by the canvas size, so the two only agreed where the drawing
   * happened to cover the whole backing store at 1:1 — true of the paint room's `base`, and
   * false of every posed creature, which is drawn cropped and scaled to its own ink box. The
   * region a fill recorded therefore landed somewhere else entirely on exactly the surface it
   * was supposed to be protecting.
   *
   * ⚠️ AND THE CORNERS ARE SORTED AFTERWARDS, because a creature facing left is drawn
   * through scale(-1, 1). A flipped box comes back with its edges the other way round, and an
   * x0 greater than x1 is a region nothing can be inside — the fill would simply never paint.
   */
  const lim = limit
    ? (() => {
        const [ax, ay] = toDevice(limit.x0, limit.y0)
        const [bx, by] = toDevice(limit.x1, limit.y1)
        return {
          x0: Math.max(0, Math.floor(Math.min(ax, bx)) - 6),
          y0: Math.max(0, Math.floor(Math.min(ay, by)) - 6),
          x1: Math.min(W - 1, Math.ceil(Math.max(ax, bx)) + 6),
          y1: Math.min(H - 1, Math.ceil(Math.max(ay, by)) + 6),
        }
      })()
    : null
  if (lim && (sx < lim.x0 || sx > lim.x1 || sy < lim.y0 || sy > lim.y1)) return null
  let img: ImageData
  try {
    img = ctx.getImageData(0, 0, W, H)
  } catch {
    return null // a tainted canvas; nothing should taint it, but a fill is not worth throwing over
  }
  const d = img.data
  const at = (x: number, y: number) => (y * W + x) * 4
  const start = at(sx, sy)
  const t0 = d[start]
  const t1 = d[start + 1]
  const t2 = d[start + 2]
  const t3 = d[start + 3]

  // a null colour is the bucket loaded with nothing: it clears the region instead of filling it
  const [r, g, b] = inkBytes(hex)
  const a = hex ? Math.round(alpha * 255) : 0
  if (!measure && t0 === r && t1 === g && t2 === b && t3 === a) return null // already this colour

  const TOL = 32
  const match = (i: number) =>
    Math.abs(d[i] - t0) <= TOL &&
    Math.abs(d[i + 1] - t1) <= TOL &&
    Math.abs(d[i + 2] - t2) <= TOL &&
    Math.abs(d[i + 3] - t3) <= TOL

  /**
   * ⚠️ ONE SEED PER RUN, AND NO ALLOCATION PER PIXEL. Measured before this: forty brush
   * strokes redraw in 0.2ms, and the same picture with ONE fill in it took 438ms — two thousand
   * times slower, paid again on every repaint, because paintDrawing replays every stroke and a
   * fill is a stroke.
   *
   * The algorithm was already scanline; the cost was the bookkeeping around it. Every pixel of
   * every run pushed a fresh `[x, y]` array onto the stack AND built a throwaway `[py-1, py+1]`
   * array to loop over — on a 2400x1600 canvas that is millions of short-lived allocations, which
   * is most of the time and all of the garbage. Worse, pushing a seed for every pixel of a run
   * means a stack that grows with the AREA rather than with the number of runs.
   *
   * So: a flat Int32Array stack of packed indices, and a neighbouring row scanned for CONTIGUOUS
   * runs with one seed each. Same tolerance, same result, same pixels.
   *
   * ⚠️ Not `willReadFrequently` — measured, and it changed nothing (268ms against 347ms, which
   * is noise). The readback was never the problem, so the hint that makes readbacks cheap was
   * never the fix.
   */
  const seen = new Uint8Array(W * H)
  /* what the flood actually touched, so the write-back is the changed region rather than the
     whole canvas — filling a shape costs the shape, not the page */
  let loX = W
  let loY = H
  let hiX = -1
  let hiY = -1
  let stack = new Int32Array(1024)
  let top = 0
  const push = (x: number, y: number) => {
    if (top === stack.length) {
      const bigger = new Int32Array(stack.length * 2)
      bigger.set(stack)
      stack = bigger
    }
    stack[top++] = y * W + x
  }
  push(sx, sy)
  while (top > 0) {
    const cell = stack[--top]
    const py = (cell / W) | 0
    const px = cell - py * W
    if (seen[cell] || !match(at(px, py))) continue
    if (lim && (py < lim.y0 || py > lim.y1)) continue
    const edgeL = lim ? lim.x0 : 0
    const edgeR = lim ? lim.x1 : W - 1
    if (px < edgeL || px > edgeR) continue
    let x0 = px
    while (x0 > edgeL && !seen[py * W + (x0 - 1)] && match(at(x0 - 1, py))) x0--
    let x1 = px
    while (x1 < edgeR && !seen[py * W + (x1 + 1)] && match(at(x1 + 1, py))) x1++
    for (let x = x0; x <= x1; x++) {
      const i = at(x, py)
      d[i] = r
      d[i + 1] = g
      d[i + 2] = b
      d[i + 3] = a
      seen[py * W + x] = 1
    }
    if (x0 < loX) loX = x0
    if (x1 > hiX) hiX = x1
    if (py < loY) loY = py
    if (py > hiY) hiY = py
    /* the rows above and below, one seed per unbroken run rather than one per pixel */
    for (let ny = py - 1; ny <= py + 1; ny += 2) {
      if (ny < 0 || ny >= H) continue
      let running = false
      for (let x = x0; x <= x1; x++) {
        const ok = !seen[ny * W + x] && match(at(x, ny))
        if (ok && !running) push(x, ny)
        running = ok
      }
    }
  }
  if (hiX < loX) return null // nothing matched; the seed itself was already the target colour
  /* ⚠️ measuring leaves the canvas alone: `img` is a copy out of getImageData, so skipping the
     write-back means nothing was changed — which is what lets the room ask "where would this go"
     before committing the stroke that will do it. */
  if (!measure) ctx.putImageData(img, 0, 0, loX, loY, hiX - loX + 1, hiY - loY + 1)
  return { x0: loX / W, y0: loY / H, x1: hiX / W, y1: hiY / H }
}

/**
 * Which frame holds the pose named this, or -1 for a drawing that has not drawn one.
 *
 * ⚠️ CASE AND SPACE FORGIVEN, for the reason partOf matches on a substring: nobody types
 * `down`, they type "Down" or "down pose". A state has to be findable by the word people
 * actually write or the feature belongs to whoever read the instructions.
 */
export const poseFrame = (d: Drawing, name: string): number => {
  if (!d.poses) return -1
  const want = name.toLowerCase()
  for (const [at, said] of Object.entries(d.poses))
    if (said.toLowerCase().includes(want)) {
      const i = Number(at)
      if (Number.isInteger(i) && i >= 0) return i
    }
  return -1
}

/**
 * The frames that are the ANIMATION — every frame nobody has given to a state.
 *
 * ⚠️ THIS IS WHAT KEEPS EVERY EXISTING DRAWING EXACTLY AS IT WAS. A drawing with frames and no
 * names returns all of them, in order, which is the loop that has always played. Naming one
 * removes it from this list and nothing else changes: the walk carries on, one frame shorter,
 * and the named frame is only ever shown when its state asks for it.
 *
 * ⚠️ AND AN EMPTY RESULT IS NOT AN EMPTY ANIMATION. A creature whose every frame is a pose has
 * no loop to play, so the caller falls back to the rig — which is the right answer rather than a
 * creature that renders as nothing. paintPet owns that decision; this only reports.
 */
export const loopFrames = (d: Drawing): number[] => {
  const n = frameCount(d)
  if (n <= 1) return []
  const out: number[] = []
  for (let i = 0; i < n; i++) if (!d.poses?.[String(i)]) out.push(i)
  return out
}

/** Every frame in order, each for as long as it is held: the whole reel, tick by tick. */
export const reelTicks = (d: Drawing): number[] =>
  ticksOf(
    Array.from({ length: frameCount(d) }, (_, i) => i),
    d.holds,
  )

/**
 * The same for the frames that are the ANIMATION — loopFrames, held.
 *
 * ⚠️ ASK `loopFrames(d).length > 1` FIRST. Whether a creature is animated is how many frames it
 * has and never how long one of them is up — see ticksOf.
 */
export const loopTicks = (d: Drawing): number[] => ticksOf(loopFrames(d), d.holds)

/**
 * Which frames the ORDINARY picture may use — `null` for "all of them, no restriction".
 *
 * ⚠️ THE OTHER HALF OF loopFrames, AND IT WAS MISSING. `loopFrames` decides what an animation
 * PLAYS, which is only consulted when there are two or more frames to play; a creature with
 * exactly one unnamed frame has no animation, falls through to the rig, and the rig drew every
 * stroke the drawing had. So a two-frame creature whose second frame is named `down` wore its
 * death pose while it walked about — the two frames painted on top of each other, with the named
 * one last and therefore winning. Measured through paintPet with no pose asked for: 8297 pixels
 * of the posed frame's colour and ZERO of the ordinary one's.
 *
 * ⚠️ AND THAT IS THE SIMPLEST USE OF THE FEATURE, which is what made it worth finding: draw a
 * creature, add one frame, name it. Nothing in the three states shipped so far is reachable
 * without passing through this case first.
 *
 * ⚠️ NULL WHEN EVERY FRAME IS A POSE, which keeps the decision the rig path already documents:
 * a creature whose every frame is named has no ordinary picture to show, and showing nothing
 * reads as a bug where showing the ink reads as a drawing. A single-frame creature answers null
 * for the same reason by a different route: it has no frames to tell apart.
 *
 * ⚠️ AND A DRAWING WITH NOTHING NAMED ANSWERS WITH ALL OF ITS FRAMES, not null — which is the
 * same thing as no restriction, because no stroke can fall outside it. Said here because the
 * first version of this sentence claimed null and was wrong about its own function.
 */
export const plainFrames = (d: Drawing): Set<number> | null => {
  const loop = loopFrames(d)
  return loop.length ? new Set(loop) : null
}
