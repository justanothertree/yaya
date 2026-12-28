import { HOLD_MOST, holdOf } from './frames'
import { ECHOES, MAX_FRAMES, MAX_LAYERS, SYMMETRIES, xformStroke, type Stroke } from './strokes'

/**
 * Changing the stack of layers — as one definition, so it happens the same way for everybody.
 *
 * ⚠️ A LAYER IS A NUMBER ON A STROKE, not a container (see Stroke.l). Which means reordering and
 * deleting are not tidy container moves: they REWRITE `l` on strokes that already exist, and
 * deleting throws strokes away. Drawing together, that is the difference between the two
 * divergences this module exists to prevent and the one it cannot:
 *
 *   - a stroke that does not arrive is one stroke missing, and it is obvious;
 *   - a reorder that does not arrive silently repaints the whole picture in a different order on
 *     one screen and not the other, and neither person can see that it happened.
 *
 * Strokes already travel and already carry their layer, so drawing on layer 2 has always landed
 * on layer 2. The STRUCTURE never travelled at all.
 *
 * ⚠️ ONE PURE FUNCTION, CALLED BY BOTH SIDES. The local press and the message off the wire run
 * this same transform over their own state. Two implementations of "move a layer down" is two
 * chances to disagree about what happens to the hidden flags, and the whole point is that
 * everybody ends up with the same picture — so there is only one, and the way to be sure the
 * receiver does what the sender did is that it is literally the same code.
 *
 * ⚠️ WHAT DOES NOT TRAVEL: which layer you are drawing on. That is where your hand is, not what
 * the picture is, and moving somebody else's brush to another layer mid-stroke is not sharing.
 * It only follows a move or a delete, where the layer it pointed at went somewhere or stopped
 * existing — see `layer` below.
 *
 * ⚠️ AND THE LIMIT, said plainly: these are applied in the order they arrive. Two people doing
 * layer surgery in the same second can still end up different, because "delete layer 1" and
 * "move layer 2 up" do not commute and nothing here resolves that. Strokes never conflict, which
 * is why they need no such machinery; this is the one part of the room that does, and the honest
 * answer for a handful of friends drawing together is that deliberate, rare, one-at-a-time
 * operations do not race. A real fix is a version vector, which is a different project.
 */
export type LayerOp =
  /**
   * @param name what to call it, for an add that already knows.
   *
   * ⚠️ ONE OP RATHER THAN AN ADD FOLLOWED BY A NAME, and the reason is a real bug rather than
   * tidiness. runLayerOp computes from a ref that is refreshed on render, so two ops fired from
   * one handler both see the stack as it was BEFORE either — and `name` refuses an index that is
   * past the layer count it can see, so the second one silently did nothing. The pet guide's new
   * layer came out called "Layer 2". Anything that has to happen together has to be one op.
   */
  | { k: 'add'; name?: string }
  /** swap with the neighbour at `to` — an index rather than a direction, so it cannot mean
      something different on a screen whose list is drawn the other way up */
  | { k: 'move'; i: number; to: number }
  /**
   * Pour one layer into another and drop the empty row.
   *
   * ⚠️ ONE OP, NOT A MOVE FOLLOWED BY A REMOVE. Two ops fired from one handler both read the
   * stack as it was before either of them — the note on `add` above is the bug that taught this
   * room so — and half a merge is a layer of strokes with no row to its name.
   */
  | { k: 'merge'; i: number; into: number }
  | { k: 'remove'; i: number }
  /**
   * Give a layer a name.
   *
   * ⚠️ THE NAMES WERE READ, SAVED AND SHOWN, AND COULD NEVER BE SET. Drawing.layers has
   * carried them since the frame editor arrived, nameOf() falls back to "Layer 3" when one is
   * missing, and the only thing that ever called setLayerNames was a picture arriving from a peer
   * — whose names had nowhere to come from either. So every layer on the site was unnamed, and
   * the Pets room, which reads those names as a creature's skeleton, could only ever find a body.
   *
   * ⚠️ AN OP RATHER THAN LOCAL STATE, like every other thing you can do to a layer here. A
   * rename that did not travel would mean the same layer was called different things on two
   * screens in the same shared picture — and it is the names that decide how a pet moves, so the
   * two would disagree about the creature, not just about a label.
   */
  | { k: 'name'; i: number; name: string }
  | { k: 'hide'; i: number; on: boolean }
  /**
   * Put every stroke on this layer onto one frame, or onto all of them.
   *
   * ⚠️ IT IS AN OP, not a flag, and that is what makes "this layer never changes" cost
   * nothing to store, nothing to save and nothing to sync on its own. A stroke with no frame
   * already shows on every one — it is how anything drawn before you pressed Frames becomes the
   * background — so holding a layer still is an edit to strokes that already travel, and reading
   * it back is a question the strokes answer (see layerHolds).
   *
   * ⚠️ THE FRAME TRAVELS WITH IT. `null` means every frame; a number means that one. Letting
   * each end use its OWN current frame would put the same layer on frame 2 here and frame 5
   * there, from one press.
   */
  | { k: 'hold'; i: number; f: number | null }
  /**
   * Take a frame out of the reel.
   *
   * ⚠️ FRAMES COULD BE ADDED AND NEVER REMOVED. + frame, ◀ ▶ and ⧉ From last were all there
   * and there was no way back — so one accidental press left a blank frame in the middle of an
   * animation permanently, and the only cure was to redraw the whole thing.
   *
   * ⚠️ EVERYTHING ABOVE IT SHIFTS DOWN, exactly as a layer remove does, or every stroke on a
   * later frame would be pointing at a frame that is no longer there and the reel would grow a
   * hole. A stroke with no frame is untouched: it was never on this one, it is on all of them.
   */
  | { k: 'unframe'; f: number }
  /**
   * Restyle strokes that are already drawn — the colour, opacity and width controls acting on a
   * selection instead of on the next stroke.
   *
   * ⚠️ BY ID, not by index, and that is the only way it can travel. An index means a position
   * in MY array, which is not anybody else's; a stroke's id is the name the room already uses to
   * take one back (see drawParty.undo). A stroke with no id — one loaded from a gallery file
   * rather than drawn or received — is restyled locally and cannot be named to anyone, which is
   * the same limit undo has always had.
   *
   * ⚠️ EVERY FIELD OPTIONAL, because these are three separate controls. Sending the whole
   * style on each would mean moving the opacity slider also re-applied whatever colour happened to
   * be loaded, which is not what anybody pressed.
   */
  | { k: 'style'; ids: string[]; c?: string; a?: number; w?: number; sy?: number; e?: number }
  /**
   * Move, scale and rotate strokes that are already drawn — as one affine matrix.
   *
   * ⚠️ A MATRIX RATHER THAN THE RESULTING POINTS, which is the difference between six numbers
   * and every coordinate of everything you selected. A stroke can carry two thousand points; a
   * handful of them dragged across the page would be a message of tens of kilobytes for a gesture
   * anybody can repeat by accident.
   *
   * ⚠️ AND ONE OPERATION COVERS ALL THREE, so there is no "scale op" that has to agree with a
   * "rotate op" about what happens when you do both. [a, b, c, d, e, f] is the same layout canvas
   * and SVG use: x' = a·x + c·y + e, y' = b·x + d·y + f.
   */
  | { k: 'xform'; ids: string[]; m: [number, number, number, number, number, number] }
  /**
   * Make a layer a guide, or make it part of the picture again — see guides.ts.
   *
   * ⚠️ IT TRAVELS, so a friend drawing with you leaves your sketch out of what THEY save too. Kept
   * to one screen, the other would hold your tracing lines as ordinary ink and publish them.
   */
  | { k: 'guide'; i: number; on: boolean }
  /** How many ticks a frame stays up: 1 to 24, and 1 is how you take a hold off. Not called
      `hold`, which already means something else here — a layer that is on every frame. */
  | { k: 'ticks'; f: number; n: number }
  /**
   * Open an empty frame at `f`, moving that one and everything after it along by one.
   *
   * ⚠️ IT CARRIES THE NEW FRAME'S OWN HOLD rather than being followed by a `ticks`. Two ops fired
   * from one press both read the stack as it was before either — the bug written on `add` above —
   * so the second would have put the hold on the frame that used to have this number.
   */
  | { k: 'gap'; f: number; n?: number }
  /**
   * Put a layer in at `i`, moving that one and everything above it up by one.
   *
   * ⚠️ IT IS WHAT A STEP BACK SENDS, AND NOTHING USED TO BE. Removing a layer travelled and undoing
   * it only sent your strokes again, on the numbers they used to have — onto a page where nothing
   * had moved back up to meet them. So a sketch came back as ink, and what a friend had drawn above
   * it was one layer too low, on the number about to be marked as the guide: their part of the
   * picture was left out of everything they saved.
   *
   * ⚠️ THE NAME AND THE GUIDE MARK RIDE WITH IT, for the reason on `add` above. A layer that is a
   * guide one message later is a layer that is ink until then.
   */
  | { k: 'open'; i: number; name?: string; guide?: boolean }

export type Stack = {
  strokes: Stroke[]
  names: string[]
  /** the layers that are not being drawn */
  hidden: number[]
  /** which layer this person is drawing on */
  layer: number
  /** the layers that are guides — see guides.ts */
  guides?: number[]
  /** how long each frame stays up, by frame — see Drawing.holds */
  holds?: Record<string, number>
  /** what each frame is a pose of, by frame — see Drawing.poses */
  poses?: Record<string, string>
}

/** `s.l ?? 0` everywhere: absent means the bottom layer, and every stroke from before layers
    existed has no `l` at all. Comparing `s.l` directly leaves all of them behind on layer 0. */
const at = (s: Stroke) => s.l ?? 0

/**
 * A map kept by number, with every number moved — null takes the entry out.
 *
 * ⚠️ FOR WHAT IS WRITTEN ABOUT A FRAME RATHER THAN ON IT. A stroke carries its own frame and moves
 * with it; a name and a hold sit in a list beside them and stay where they were unless somebody
 * moves them. Taking a frame out used to leave the names behind, so a creature whose fourth frame
 * was "down" fell over on whatever became its fourth.
 */
const shifted = <T>(
  m: Record<string, T> | undefined,
  to: (n: number) => number | null,
): Record<string, T> | undefined => {
  if (!m) return undefined
  const out: Record<string, T> = {}
  for (const [k, v] of Object.entries(m)) {
    const was = Number(k)
    /* a key that is no frame at all is nothing this can move, and not this function's to delete */
    const n = Number.isInteger(was) ? to(was) : k
    if (n !== null) out[String(n)] = v
  }
  return out
}

/**
 * Apply one change to the stack. Pure: it reads `stack` and returns a new one.
 *
 * `layers` is the current count, which is derived from the strokes AND the names (see
 * layerCount) rather than stored — so it is passed in rather than recomputed here.
 *
 * ⚠️ EVERY RETURN STARTS FROM `...stack` AND NAMES ONLY WHAT IT CHANGED. They used to list all
 * four fields by hand, which is right until a fifth arrives: then renaming one layer hands back a
 * stack with no guides in it, and every sketch on the page is part of the picture.
 */
export function applyLayerOp(stack: Stack, op: LayerOp, layers: number): Stack {
  const { strokes, names, hidden, layer, guides = [] } = stack
  /** names is a sparse parallel array; anything past its end is an unnamed layer */
  const padded = (to = layers) => {
    const n = [...names]
    while (n.length < to) n.push('')
    return n
  }

  if (op.k === 'add') {
    /**
     * ⚠️ THE FORMAT'S LIMIT, NOT A SECOND COPY OF IT. This said 12, and MAX_LAYERS became 24 —
     * raised precisely because the pet guide suggests more parts than a drawing could hold and the
     * "+ layer" button went dead partway through following its own instructions. Half of that fix
     * landed: the format and the room both moved, this did not, so the button is enabled all the
     * way to 24 and has quietly done nothing since 12. Measured: added at 5 and 11, refused at 12,
     * 13 and 20, with sixteen parts on offer in the maker.
     */
    if (layers >= MAX_LAYERS) return stack
    const n = padded()
    n.push(op.name ?? '')
    // ⚠️ `layer` deliberately untouched. The person who pressed + moves to the new layer; a peer
    // watching it appear does not get their brush taken off what they were drawing on.
    return { ...stack, names: n }
  }

  if (op.k === 'name') {
    if (op.i >= layers) return stack
    const n = padded()
    n[op.i] = op.name
    return { ...stack, names: n }
  }

  if (op.k === 'hide') {
    const on = hidden.includes(op.i)
    if (on === op.on) return stack
    return {
      ...stack,
      hidden: op.on ? [...hidden, op.i] : hidden.filter((x) => x !== op.i),
    }
  }

  if (op.k === 'open') {
    const { i } = op
    if (i < 0 || Math.max(layers, i) >= MAX_LAYERS) return stack
    const up = (l: number) => (l >= i ? l + 1 : l)
    const n = padded(Math.max(layers, i))
    n.splice(i, 0, op.name ?? '')
    return {
      ...stack,
      strokes: strokes.map((s) => (at(s) >= i ? { ...s, l: at(s) + 1 } : s)),
      names: n,
      hidden: hidden.map(up),
      guides: [...guides.map(up), ...(op.guide ? [i] : [])],
      layer: up(layer),
    }
  }

  if (op.k === 'guide') {
    if (op.i < 0 || op.i >= MAX_LAYERS || guides.includes(op.i) === op.on) return stack
    return {
      ...stack,
      /* ⚠️ A MARK FOR A LAYER THAT IS NOT THERE YET MAKES IT, RATHER THAN BEING DROPPED. Undoing a
         Clear sends the marks before the strokes, onto a friend's page that has one layer. Dropped,
         the sketch that followed would have landed there as ink. */
      names: op.i >= layers ? padded(op.i + 1) : names,
      guides: op.on ? [...guides, op.i] : guides.filter((x) => x !== op.i),
    }
  }

  if (op.k === 'ticks') {
    const holds = { ...stack.holds }
    if ((holds[String(op.f)] ?? 1) === op.n) return stack
    /* one tick is what absent already means, so it is written down as absent */
    if (op.n > 1) holds[String(op.f)] = op.n
    else delete holds[String(op.f)]
    return { ...stack, holds }
  }

  if (op.k === 'gap') {
    /**
     * ⚠️ REFUSED ON A FULL REEL, NEVER SQUEEZED IN. A frame index is clamped when a drawing is
     * read (see `slot` in strokes.ts), so a sixty-first frame would not be lost: it would be
     * opened as the sixtieth, both of them painted on top of each other for good.
     */
    const full = strokes.some((s) => s.f !== undefined && s.f >= MAX_FRAMES - 1)
    if (full || op.f < 0 || op.f >= MAX_FRAMES) return stack
    const up = (f: number) => (f >= op.f ? f + 1 : f)
    const holds = { ...shifted(stack.holds, up) }
    if (op.n !== undefined && op.n > 1) holds[String(op.f)] = op.n
    return {
      ...stack,
      strokes: strokes.map((s) => (s.f !== undefined && s.f >= op.f ? { ...s, f: s.f + 1 } : s)),
      holds,
      poses: shifted(stack.poses, up),
    }
  }

  if (op.k === 'unframe') {
    const down = (f: number) => (f === op.f ? null : f > op.f ? f - 1 : f)
    return {
      ...stack,
      strokes: strokes
        .filter((s) => s.f !== op.f)
        .map((s) => (s.f !== undefined && s.f > op.f ? { ...s, f: s.f - 1 } : s)),
      holds: shifted(stack.holds, down),
      poses: shifted(stack.poses, down),
    }
  }

  if (op.k === 'hold') {
    const f = op.f === null ? undefined : op.f
    return { ...stack, strokes: strokes.map((s) => (at(s) === op.i ? { ...s, f } : s)) }
  }

  if (op.k === 'style') {
    const want = new Set(op.ids)
    return {
      ...stack,
      strokes: strokes.map((st) =>
        st.id && want.has(st.id)
          ? {
              ...st,
              ...(op.c !== undefined ? { c: op.c } : {}),
              ...(op.a !== undefined ? { a: op.a } : {}),
              ...(op.w !== undefined ? { w: op.w } : {}),
              /* ⚠️ mirroring and trailing copies are style too — see restyle */
              ...(op.sy !== undefined ? { k: op.sy } : {}),
              ...(op.e !== undefined ? { e: op.e } : {}),
            }
          : st,
      ),
    }
  }

  if (op.k === 'xform') {
    const want = new Set(op.ids)
    return {
      ...stack,
      /* ⚠️ points and thickness both — see xformStroke, which is also what the room's own
         preview and its unnamed strokes go through, so a peer cannot end up with a different
         picture from the person who did the stretching */
      strokes: strokes.map((st) => (st.id && want.has(st.id) ? xformStroke(st, op.m) : st)),
    }
  }

  if (op.k === 'move') {
    const { i, to } = op
    if (i === to || i < 0 || to < 0 || i >= layers || to >= layers) return stack
    const n = padded()
    const keep = n[i]
    n[i] = n[to]
    n[to] = keep
    return {
      ...stack,
      strokes: strokes.map((s) => {
        const l = at(s)
        if (l === i) return { ...s, l: to }
        if (l === to) return { ...s, l: i }
        return s
      }),
      names: n,
      hidden: hidden.map((x) => (x === i ? to : x === to ? i : x)),
      guides: guides.map((x) => (x === i ? to : x === to ? i : x)),
      // it follows, or your brush ends up on whatever swapped into the row you were on
      layer: layer === i ? to : layer === to ? i : layer,
    }
  }

  if (op.k === 'merge') {
    const { i, into } = op
    if (i === into || i < 0 || into < 0 || i >= layers || into >= layers || layers <= 1)
      return stack
    /* ⚠️ A GUIDE CANNOT BE POURED INTO THE PICTURE, NOR THE PICTURE INTO A GUIDE. The first would
       publish the sketch by accident and the second would take what you drew out of the picture.
       Two guides are fine. The room says so; this is what makes it true off the wire too. */
    if (guides.includes(i) !== guides.includes(into)) return stack
    /* which number the survivor ends up on, once the row below it has gone */
    const landed = into > i ? into - 1 : into
    const low = Math.min(i, into)
    const high = Math.max(i, into)
    const down = (l: number) => (l > i ? l - 1 : l)
    /**
     * ⚠️ THE LOWER LAYER'S STROKES STAY UNDERNEATH. Paint order is the layer number first and
     * the array order within it, so renumbering alone would let a stroke that was behind come out
     * in front of one it used to sit under — and a merge that changes the picture is not a merge.
     * Reordering across layers is free: the painter sorts by layer and the sort is stable.
     */
    const kept: Stroke[] = []
    const lower: Stroke[] = []
    const upper: Stroke[] = []
    for (const st of strokes) {
      const l = at(st)
      if (l === low) lower.push({ ...st, l: landed })
      else if (l === high) upper.push({ ...st, l: landed })
      else kept.push({ ...st, l: down(l) })
    }
    return {
      ...stack,
      strokes: [...kept, ...lower, ...upper],
      /* the row you dropped ONTO keeps its name, because that is the one you aimed at */
      names: names.filter((_, k) => k !== i),
      hidden: hidden.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
      guides: guides.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
      layer: landed,
    }
  }

  // remove
  const { i } = op
  if (layers <= 1 || i < 0 || i >= layers) return stack
  return {
    ...stack,
    // ⚠️ everything above shifts DOWN a number, or the strokes on those layers would point at a
    // layer that is no longer there and would all collapse onto the bottom one
    strokes: strokes
      .filter((s) => at(s) !== i)
      .map((s) => (at(s) > i ? { ...s, l: at(s) - 1 } : s)),
    names: names.filter((_, k) => k !== i),
    hidden: hidden.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
    guides: guides.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)),
    layer: Math.min(layer > i ? layer - 1 : layer, layers - 2),
  }
}

type Marks = Pick<Stack, 'guides' | 'holds'>

/**
 * What to tell the room when a step back changed which layers are guides, or how long a frame stays.
 *
 * ⚠️ BECAUSE UNDO ONLY EVER SPOKE ABOUT STROKES. Pressing "Guide layer" travels; taking it back
 * did not, so your sketch was a sketch again here and still ordinary ink on your friend's screen,
 * and in whatever they saved. One op for each thing that differs, and the same ops the buttons
 * send, so there is nothing new for the other end to understand.
 */
export function reelOps(from: Marks, to: Marks): LayerOp[] {
  const ops: LayerOp[] = []
  const [were, are] = [from.guides ?? [], to.guides ?? []]
  for (const i of new Set([...were, ...are])) {
    const on = are.includes(i)
    if (on !== were.includes(i)) ops.push({ k: 'guide', i, on })
  }
  for (const key of new Set([...Object.keys(from.holds ?? {}), ...Object.keys(to.holds ?? {})])) {
    const f = Number(key)
    const n = holdOf(to.holds, f)
    if (n !== holdOf(from.holds, f)) ops.push({ k: 'ticks', f, n })
  }
  return ops
}

/**
 * An operation off the wire, or null.
 *
 * ⚠️ Indices are CLAMPED BY THE CALLER's own layer count, not trusted from the message, because
 * `applyLayerOp` is the thing that rejects an out-of-range index and it is given the receiver's
 * `layers`. What this does is make sure the shape is an operation at all: nothing here reaches a
 * canvas, but it does reach everybody's strokes, and a `remove` with a junk index would be a
 * picture quietly losing a layer.
 */
export function readLayerOp(raw: unknown): LayerOp | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  /**
   * ⚠️ AND THE SAME NUMBER ON THE WAY IN. With 12 here, every rename, hide, reorder, merge and
   * remove aimed at layers 12 to 23 read as null and was dropped — so two people drawing together
   * could not agree about the top half of a creature's stack, which is the exact divergence the
   * note at the top of this file says the module exists to prevent. Checked at 0 and 11 (through),
   * 12, 15 and 23 (all four ops dropped).
   */
  const whole = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < MAX_LAYERS ? v : null
  if (o.k === 'add')
    return { k: 'add', ...(typeof o.name === 'string' ? { name: o.name.slice(0, 24) } : {}) }
  if (o.k === 'hide') {
    const i = whole(o.i)
    return i === null || typeof o.on !== 'boolean' ? null : { k: 'hide', i, on: o.on }
  }
  if (o.k === 'move') {
    const i = whole(o.i)
    const to = whole(o.to)
    return i === null || to === null ? null : { k: 'move', i, to }
  }
  if (o.k === 'merge') {
    const i = whole(o.i)
    const into = whole(o.into)
    return i === null || into === null ? null : { k: 'merge', i, into }
  }
  if (o.k === 'remove') {
    const i = whole(o.i)
    return i === null ? null : { k: 'remove', i }
  }
  /* ⚠️ frames run to 60, not to 24 — `whole` is the LAYER bound and would refuse most of them */
  const frame = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < MAX_FRAMES ? v : null
  const ticks = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= HOLD_MOST ? v : null
  if (o.k === 'unframe') {
    const f = frame(o.f)
    return f === null ? null : { k: 'unframe', f }
  }
  if (o.k === 'guide') {
    const i = whole(o.i)
    return i === null || typeof o.on !== 'boolean' ? null : { k: 'guide', i, on: o.on }
  }
  if (o.k === 'open') {
    const i = whole(o.i)
    /* ⚠️ a guide mark that is not one refuses the whole op: opening the layer without it is a
       sketch arriving as ink */
    if (i === null || (o.guide !== undefined && typeof o.guide !== 'boolean')) return null
    return {
      k: 'open',
      i,
      ...(typeof o.name === 'string' ? { name: o.name.slice(0, 24) } : {}),
      ...(o.guide ? { guide: true } : {}),
    }
  }
  if (o.k === 'ticks') {
    const f = frame(o.f)
    const n = ticks(o.n)
    return f === null || n === null ? null : { k: 'ticks', f, n }
  }
  if (o.k === 'gap') {
    const f = frame(o.f)
    if (f === null) return null
    if (o.n === undefined) return { k: 'gap', f }
    /* ⚠️ a hold that is not a hold refuses the whole op, as every other junk number here does:
       opening the frame without it would leave the two pictures timed differently */
    const n = ticks(o.n)
    return n === null ? null : { k: 'gap', f, n }
  }
  if (o.k === 'name') {
    const i = whole(o.i)
    if (i === null || typeof o.name !== 'string') return null
    /* the same 24 characters readDrawing allows, so a name that travels is a name that saves */
    return { k: 'name', i, name: o.name.slice(0, 24) }
  }
  if (o.k === 'style') {
    if (!Array.isArray(o.ids)) return null
    /* ⚠️ The same caps the stroke reader uses, because this ends up in a canvas call and in a
       picture somebody may save: a known colour word or a six-digit hex, and numbers clamped to
       the ranges readStroke itself clamps them to. */
    const ids = o.ids
      .slice(0, 4000)
      .filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 60)
    if (!ids.length) return null
    const op: LayerOp = { k: 'style', ids }
    if (
      typeof o.c === 'string' &&
      (o.c === 'none' || o.c === 'rainbow' || /^#[0-9a-f]{6}$/i.test(o.c))
    )
      op.c = o.c
    if (typeof o.a === 'number' && Number.isFinite(o.a)) op.a = Math.max(0.02, Math.min(1, o.a))
    if (typeof o.w === 'number' && Number.isFinite(o.w))
      op.w = Math.max(0.0015, Math.min(0.25, o.w))
    /**
     * ⚠️ ONLY THE VALUES THE ROOM OFFERS, the way readStroke already treats these two: a
     * kaleidoscope draws its stroke k times around the middle of the picture and an echo repeats
     * it, so a number arriving from somebody else's tab is a multiplier on how much work every
     * frame does. Whole numbers off the menu, or nothing.
     */
    if (typeof o.sy === 'number' && (SYMMETRIES as readonly number[]).includes(o.sy)) op.sy = o.sy
    if (typeof o.e === 'number' && (ECHOES as readonly number[]).includes(o.e)) op.e = o.e
    return op.c === undefined &&
      op.a === undefined &&
      op.w === undefined &&
      op.sy === undefined &&
      op.e === undefined
      ? null
      : op
  }
  if (o.k === 'xform') {
    if (!Array.isArray(o.ids) || !Array.isArray(o.m) || o.m.length !== 6) return null
    const ids = o.ids
      .slice(0, 4000)
      .filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 60)
    if (!ids.length) return null
    /* ⚠️ Every term finite and bounded. An unbounded scale is not a drawing edit, it is a way
       to turn every point into the same coordinate; the clamp in the transform above stops the
       damage either way, but a matrix that cannot be sane is better refused than applied. */
    const m = o.m.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN))
    if (m.some((v) => Number.isNaN(v) || Math.abs(v) > 1000)) return null
    return { k: 'xform', ids, m: m as [number, number, number, number, number, number] }
  }
  if (o.k === 'hold') {
    const i = whole(o.i)
    if (i === null) return null
    if (o.f === null) return { k: 'hold', i, f: null }
    /* ⚠️ REJECTED, NOT DEFAULTED. Bounded by MAX_FRAMES because the number becomes a frame
       index and the editor sizes its frame list from the largest one it can see — but a junk
       value must not fall back to `null`, because null is a real instruction here ("every
       frame"), and quietly promoting a malformed message into a layer-wide edit is worse than
       dropping it. */
    const f = frame(o.f)
    return f === null ? null : { k: 'hold', i, f }
  }
  return null
}
