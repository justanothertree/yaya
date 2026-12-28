import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { gridStep, pitchRange, rollSize, toEvents, toNotes, type Note } from '../audio/noteEdit'
import {
  loopState,
  seekTo,
  setLayerEvents,
  setMetronome,
  setQuantize,
  subscribeLoop,
  type Layer,
} from '../audio/looper'
import { SnapPicker } from '../audio/SnapPicker'
import { isBlack } from '../audio/keyboardSpan'
import { hits, isSame, roomAfter } from '../audio/rollNotes'
import { noteOff, noteOn } from '../audio/synth'
import {
  atPlayhead,
  clipNow,
  copyNotes,
  placeClip,
  sameBarShift,
  setPasteAt,
  subscribeClip,
  takePending,
  type PasteAt,
} from '../audio/noteClip'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { handsAreOn } from '../instrument/keyOwner'

/**
 * Editing what you played, instead of playing it again.
 *
 * This is the payoff for a decision made much earlier: a take is stored as NOTES rather than as
 * recorded audio. Because of that, "move the third note back a bit" is arithmetic on a small
 * array, not surgery on a waveform — the editor is a view over data that already existed, and it
 * needed a converter (noteEdit.ts) rather than a new recording format.
 *
 *
 * WHY DIVS RATHER THAN A CANVAS
 *
 * A loop take is tens of notes, not thousands, so the usual reason to reach for canvas does not
 * apply. Elements bring hit-testing, focus, keyboard access and the site's own theming for free,
 * and every one of those would otherwise have to be rebuilt by hand against a bitmap. The
 * visualiser is on canvas because it draws a new picture sixty times a second; this draws a
 * static picture that changes when you change it.
 *
 * The playhead is the one exception — it moves every frame, so it is positioned by a rAF loop
 * writing a transform, never by React state. Same reasoning as the party cursors.
 */

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const nameOf = (m: number) => `${NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`

const ROW_H = 18
/**
 * Grab within this fraction of a note's right edge and you are resizing, not moving.
 *
 * ⚠️ THE ZONE WAS ALWAYS HERE; WHAT WAS MISSING WAS ANY SIGN OF IT. No cursor change, no
 * grip, nothing drawn — on a one-cell note the target is about ten pixels of otherwise identical
 * note. A feature nobody can see is one that does not exist, which is why this was reported as
 * missing when it had been working all along. The grip element below is the whole fix.
 */
const HANDLE = 0.3

/**
 * Lengths you can draw in, as note values.
 *
 * ⚠️ SEPARATE FROM THE SNAP, which is the point. A new note used to be exactly one grid
 * step long, so asking for finer placement — 1/16 to nudge something into the pocket — also
 * meant every note you drew afterwards was a semiquaver. Those are two different questions:
 * where a note starts, and how long it is. `null` keeps the old behaviour of following the
 * snap, and it stays the default so nothing changes for anyone who never opens this.
 */
const LENGTHS: Array<[number | null, string]> = [
  /* ⚠️ "Grid", NOT "Snap". This option means "one cell, whatever a cell currently is", and
     calling it Snap was survivable only while snap had no control of its own in this toolbar.
     Now that it does, the old label put a button called Snap immediately beside a group called
     Snap that did something else — which is the confusion this whole row exists to end. */
  [null, 'Grid'],
  [16, '1/16'],
  [8, '1/8'],
  [4, '1/4'],
  [2, '1/2'],
  [1, '1'],
]

/**
 * A drag in progress.
 *
 * ⚠️ It carries a SNAPSHOT of the notes as they were when the gesture started, and the edit is
 * recomputed from that snapshot on every move rather than applied on top of the last one.
 *
 * The version without it committed each move straight to the layer, and dragging a note across
 * another one of the same pitch destroyed it: the overlap rule trims the earlier note to meet the
 * later one, that trim was committed, and moving on left the damage behind. Passing over a note
 * chopped it. Worse, committing re-sorted the array, so the index being dragged could quietly
 * start pointing at a different note halfway through the gesture.
 *
 * Recomputing from the snapshot makes a drag a preview of one edit rather than a sequence of
 * hundreds, so nothing is destroyed on the way past and only the release writes anything.
 */
type Drag =
  | { kind: 'move'; i: number; dx: number; dy: number; from: Note[]; col: number; row: number }
  | { kind: 'resize'; i: number; from: Note[]; col: number }
  | null

export function PianoRoll({
  layer,
  bpm,
  quantize,
  position,
  loopLen,
  held,
  onClose,
  inPanel = false,
  partName,
}: {
  layer: Layer
  bpm: number
  quantize: number
  /**
   * ⚠️ The notes your hands are on right now, so the editor answers "which row is that?".
   *
   * Finding a pitch in a grid of rows means counting from a labelled C, every time. The keyboard
   * below already lights what you are holding; the roll is the same information in the same room
   * and had no reason not to. It is a hint, not state — nothing here edits it.
   */
  held: number[]
  /** 0–1 through the LOOP, which may be longer than this take — see the playhead note */
  position: number
  loopLen: number
  onClose: () => void
  /**
   * Inside the part's own menu (PartPanel), which has its own close and is already where the
   * person is looking — so no Done of its own, and no scrolling the page to bring it into view.
   */
  inPanel?: boolean
  /** what other parts are called, so a paste can say where its notes came from */
  partName?: (id: string) => string | null
}) {
  /**
   * The selected note, by WHAT IT IS rather than where it sits in the array.
   *
   * ⚠️ It was an index, and that could delete the wrong note. `notes` is derived fresh from
   * the layer's events and sorted on every change, so adding or moving anything reshuffles it —
   * the index you selected then points at a different note, and the delete button acts on that
   * one instead. A pitch and a start time identify a note uniquely now that two notes of one
   * pitch cannot overlap, so there is nothing to go stale.
   */
  const [sel, setSel] = useState<{ midi: number; t: number } | null>(null)
  /**
   * ⚠️ NOTES ARE NAMED BY PITCH AND START, never by their index.
   *
   * `notes` is rebuilt from the layer's events on every edit, so an index means something
   * different the moment anything changes — and a selection that quietly starts pointing at
   * other notes is how you delete the wrong bar. Pitch and start are what actually identify a
   * note here; `isSame` above already relies on it, and two notes can never share both.
   */
  const [picks, setPicks] = useState<Array<{ midi: number; t: number }>>([])
  const [selecting, setSelecting] = useState(false)
  /* ⚠️ THE CLIPBOARD IS THE ROOM'S, NOT THIS EDITOR'S — see noteClip.ts. It was component state,
     so a phrase could only be pasted back into the part it came from. */
  const shared = useSyncExternalStore(subscribeClip, clipNow, clipNow)
  const clip = shared.clip?.notes ?? []
  /** what the last paste could not put down, said rather than swallowed */
  const [pasteSaid, setPasteSaid] = useState<string | null>(null)
  /** the rectangle being dragged out, in grid cells; a ref because it changes per pointer event */
  const band = useRef<{ c0: number; r0: number; c1: number; r1: number } | null>(null)
  const [bandBox, setBandBox] = useState<{ c0: number; r0: number; c1: number; r1: number } | null>(
    null,
  )
  /** where you last put the pointer down, so a paste knows where you want it */
  const anchor = useRef<{ col: number; row: number } | null>(null)

  const isPicked = (n: Note) => picks.some((p) => p.midi === n.midi && Math.abs(p.t - n.t) < 1e-6)
  const picked = () => notes.filter(isPicked)
  const [drag, setDrag] = useState<Drag>(null)
  /**
   * A note being drawn, before you have let go of it.
   *
   * ⚠️ IT USED TO LAND ON POINTER-DOWN, so where a note went was decided by the first pixel
   * your finger touched rather than the last. Press slightly wrong and the note was already
   * placed and already wrong; and because nothing was tracking the drag, holding the button and
   * moving did what an unhandled drag on a page of divs does — it tried to drag the grid itself
   * around, which is what "the drag tries to drag the note editor background" is.
   *
   * So pressing starts a preview, moving steers it, and RELEASING is the only thing that writes.
   * That also makes a plain click behave exactly as before: press and release in one cell is a
   * gesture that never moved.
   */
  const [draw, setDraw] = useState<{ col: number; row: number } | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)

  const step = gridStep(bpm, quantize)
  const [drawLen, setDrawLen] = useState<number | null>(null)
  /**
   * ⚠️ HOLDING THE RIGHT BUTTON RUBS NOTES OUT, which is what a right button held down
   * means in every editor that has one. A single right-click already deleted one note; needing
   * to aim at each of twenty separately is the part that made clearing a passage tedious, and
   * the gesture people reach for instead is exactly this.
   *
   * A ref rather than state: it is read inside pointer handlers that fire far faster than React
   * re-renders, and nothing on screen depends on knowing about it except the notes that vanish.
   */
  const erasing = useRef(false)
  const metronome = useSyncExternalStore(
    subscribeLoop,
    () => loopState().metronome,
    () => loopState().metronome,
  )
  /** how long a note you draw comes out — the snap, unless you have said otherwise */
  const newDur = drawLen == null ? step : gridStep(bpm, drawLen)
  const notes = useMemo(() => toNotes(layer.events, layer.len), [layer.events, layer.len])
  /**
   * The pitch range on show — decided ONCE, when the editor opens for this layer.
   *
   * ⚠️ It must not follow the notes. Deriving it from them meant that adding a note near the top
   * widened the range, which pushed every existing row down to make space — so the note you just
   * placed appeared somewhere other than where you clicked, and so did everything else. The
   * placement was right and the picture moved underneath it, which is indistinguishable from the
   * placement being wrong.
   *
   * Fixed instead, with two octaves of room around whatever you recorded, and every edit clamped
   * inside it. Because you can only click within the grid and a drag is clamped to the same
   * bounds, no edit can ever fall outside — so the range never needs to change, and the grid
   * never moves while you work.
   */
  const [baseLo, baseHi] = useMemo(
    () => {
      const [a, b] = pitchRange(toNotes(layer.events, layer.len))
      const pad = Math.max(0, 24 - (b - a))
      return [Math.max(0, a - Math.ceil(pad / 2)), Math.min(127, b + Math.floor(pad / 2))]
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layer.id],
  )
  /**
   * ⚠️ SLIDING THE WINDOW IS ALLOWED; RESIZING IT STILL IS NOT.
   *
   * The note above is about the range CHANGING ON ITS OWN, and that stays true — a grid that
   * grows because of where you put a note moves every other note out from under your finger. A
   * shift you asked for is the opposite: you know the rows moved, because you moved them. So the
   * window keeps exactly its height and slides by whole octaves, which also means a note is
   * always the same distance from the row above it.
   *
   * Whole octaves rather than free scrolling so the labelled C rows stay where the eye expects.
   */
  const [octave, setOctave] = useState(0)
  useEffect(() => setOctave(0), [layer.id])
  const span = baseHi - baseLo
  /* the ends of the slide, so the slider has no dead travel at either end: past these the
     clamp below pins `lo` and moving the control would do nothing */
  const octMin = Math.ceil(-baseLo / 12)
  const octMax = Math.floor((127 - span - baseLo) / 12)
  const lo = Math.max(0, Math.min(127 - span, baseLo + octave * 12))
  const hi = lo + span
  const canUp = hi < 127
  const canDown = lo > 0
  const rows = useMemo(() => {
    const r: number[] = []
    for (let m = hi; m >= lo; m--) r.push(m)
    return r
  }, [lo, hi])
  /**
   * ⚠️ PLAY A NOTE OFF THE TOP AND THE VIEW COMES TO IT.
   *
   * The roll already lights the row of whatever your hands are on — but only if that row happens
   * to be on screen, and the window is two octaves of an eighty-eight key instrument. Reach for
   * something above or below it and the one hint the editor gives you silently stops existing,
   * which reads as the highlight being broken rather than as the note being elsewhere.
   *
   * ⚠️ BUT NEVER MID-GESTURE. The whole reason this window does not resize itself is that a
   * grid which moves under your hand makes a correct placement look wrong (see baseLo). A slide
   * you did not ask for, arriving while you are dragging a note, is that same bug with a different
   * cause — so anything in progress wins, and the view catches up on the next note you play.
   */
  const heldKey = held.join(',')
  useEffect(() => {
    if (drag || draw || band.current) return
    const out = held.find((m) => m < lo || m > hi)
    if (out == null) return
    setOctave((cur) => {
      const curLo = Math.max(0, Math.min(127 - span, baseLo + cur * 12))
      if (out >= curLo && out <= curLo + span) return cur
      // whole octaves, so the labelled C rows stay where the eye expects them
      const by =
        out > curLo + span ? Math.ceil((out - (curLo + span)) / 12) : -Math.ceil((curLo - out) / 12)
      return Math.max(octMin, Math.min(octMax, cur + by))
    })
    // ⚠️ keyed on what is HELD, not on lo/hi: depending on the window would re-run this every
    // time it moved, which is the shape of a loop rather than of a reaction.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldKey])

  /**
   * ⚠️ THE TAKE IS FITTED TO THE PANEL, not drawn at a fixed size and left to overflow. Eight
   * bars at 1/16 is 128 steps, which at a fixed 32px is a four-thousand-pixel grid — so the
   * editor was mostly off-screen and reading a phrase meant scrolling back and forth over it.
   *
   * Only ever DOWN, to ROLL_CELL_MIN: past that a note is too small to grab and scrolling is the
   * honest answer, and stretching a short take across a wide screen would make two bars look
   * like a symphony. Measured rather than guessed at with breakpoints, because the panel's width
   * depends on the window, the key column and whether this is a canvas pane.
   */
  const scrollRef = useRef<HTMLDivElement>(null)
  const [avail, setAvail] = useState(0)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setAvail(e.contentRect.width))
    ro.observe(el)
    setAvail(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  /* how wide the take is drawn, and how that width divides — see rollSize, which is pure so
     "a snap is not a zoom" can be asserted without a browser */
  const { cols, cellW, bars, barW } = rollSize({ len: layer.len, bpm, quantize, avail })

  /**
   * What is on screen: the committed notes, or the preview of the drag in progress.
   *
   * One edit, recomputed from the gesture's starting point every time the pointer moves.
   */
  const shown = useMemo(() => {
    if (!drag) return notes
    const next = [...drag.from]
    const was = next[drag.i]
    if (!was) return notes
    const n = { ...was }
    if (drag.kind === 'move') {
      n.t = Math.max(0, Math.min(cols - 1, drag.col - drag.dx)) * step
      n.midi = Math.max(lo, Math.min(hi, hi - (drag.row - drag.dy)))
      /**
       * ⚠️ A move onto an occupied slot is REFUSED, not merged.
       *
       * Landing one note on another of the same pitch used to replace it — which is what most
       * sequencers do, and which is still one note fewer than you had without ever saying so. It
       * also made the overlap rule reachable from the mouse, and every overlap is a chance for
       * the pairing to come out wrong.
       *
       * Refusing means the note simply stays where it was until you find a free slot: nothing is
       * ever lost by dragging, and there is no state in which two notes of one pitch sound at
       * once. The pointer keeps moving, so it costs nothing to try again.
       */
      /**
       * ⚠️ A PICKED GROUP MOVES TOGETHER, by the same offset, all or nothing.
       *
       * Dragging one note of a selection and leaving the rest behind would take the phrase apart
       * — the intervals and the rhythm inside it are the thing you selected. So the offset the
       * dragged note wants is applied to every picked note, and if ANY of them would leave the
       * grid or land on another pitch's neighbour the whole move is refused rather than the
       * group arriving bent. Same rule as one note, applied to the set: nothing is ever lost by
       * dragging, and the pointer is still moving so it costs nothing to try again.
       */
      if (picks.length > 1 && isPicked(was)) {
        const dt = n.t - was.t
        const dm = n.midi - was.midi
        if (!dt && !dm) return notes
        const moving = new Map<number, Note>()
        for (let i = 0; i < next.length; i++) {
          if (!isPicked(next[i])) continue
          const t = next[i].t + dt
          const midi = next[i].midi + dm
          if (t < 0 || t > (cols - 1) * step || midi < lo || midi > hi) return notes
          moving.set(i, { ...next[i], t, midi })
        }
        for (const [i, m] of moving) {
          const clash = next.some(
            (o, j) =>
              j !== i &&
              !moving.has(j) &&
              o.midi === m.midi &&
              m.t < o.t + o.dur - 1e-6 &&
              m.t + m.dur > o.t + 1e-6,
          )
          if (clash) return notes
        }
        for (const [i, m] of moving) next[i] = m
        return next
      }
      if (hits(next, drag.i, n)) return notes
    } else {
      const endCol = Math.max(Math.round(n.t / step) + 1, drag.col + 1)
      // stretch up to the next note of this pitch and no further, so lengthening cannot
      // swallow a neighbour either
      n.dur = Math.min(layer.len - n.t, endCol * step - n.t, roomAfter(next, drag.i, n))
    }
    next[drag.i] = n
    return next
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, notes, cols, step, lo, hi, layer.len, picks])

  /** Click an empty cell adds; clicking an occupied one must not stack a second note on it. */
  const occupied = (list: Note[], midi: number, t: number) =>
    list.some((o) => o.midi === midi && t < o.t + o.dur - 1e-6 && t + step > o.t + 1e-6)

  /** Write back through the looper, which is the single source of truth. */
  const write = useCallback(
    (next: Note[]) => setLayerEvents(layer.id, toEvents(next, layer.len)),
    [layer.id, layer.len],
  )

  /**
   * ⚠️ UNDO, which this editor did not have.
   *
   * It had cut, copy, paste, select-all and three ways to delete a note — and no way to take any
   * of it back. That is the wrong thing to be missing here in particular: the gestures this roll
   * is built around are destructive and easy to fire by accident. Dragging a phrase moves every
   * note in it, the right-hand edge of a note resizes instead of moving, and right-click or
   * double-click deletes with no confirmation. Every one of those is a good design decision only
   * if the mistake costs nothing.
   *
   * ⚠️ ONE ENTRY PER COMPLETED ACTION, which comes free from where commit sits. A drag writes
   * once when you let go rather than on every frame (see the note on the drag preview), so the
   * stack records "you moved that phrase", not four hundred intermediate positions.
   *
   * ⚠️ Snapshots of the note list, not a log of operations. The list is tens of notes — the
   * whole reason this is divs and not canvas — so copying it is free, and a snapshot cannot
   * disagree with itself the way an inverse-operation log can once two edits overlap.
   */
  const HISTORY_LIMIT = 60
  const undoStack = useRef<Note[][]>([])
  const redoStack = useRef<Note[][]>([])
  const [hist, setHist] = useState({ undo: 0, redo: 0 })
  const syncHist = () => setHist({ undo: undoStack.current.length, redo: redoStack.current.length })

  const commit = useCallback(
    (next: Note[]) => {
      undoStack.current.push(notes)
      if (undoStack.current.length > HISTORY_LIMIT) undoStack.current.shift()
      /* a new edit ends the redo branch, same as every editor */
      redoStack.current.length = 0
      syncHist()
      write(next)
    },
    [notes, write],
  )

  /* ⚠️ Selection is dropped on the way through: it is identified by pitch-and-start, and after
     stepping back the note it named may not be there any more. See the note on `sel`. */
  const undo = useCallback(() => {
    const prev = undoStack.current.pop()
    if (!prev) return
    redoStack.current.push(notes)
    syncHist()
    setSel(null)
    setPicks([])
    write(prev)
  }, [notes, write])

  const redo = useCallback(() => {
    const next = redoStack.current.pop()
    if (!next) return
    undoStack.current.push(notes)
    syncHist()
    setSel(null)
    setPicks([])
    write(next)
  }, [notes, write])

  /* ⚠️ A different take is a different history. Undoing into the previous layer's notes would
     write them onto this one, which is worse than having no undo at all. */
  useEffect(() => {
    undoStack.current = []
    redoStack.current = []
    setHist({ undo: 0, redo: 0 })
    /* ⚠️ and "where you last clicked" was a cell in the OTHER part's grid, whose rows are other
       pitches — so it is forgotten, and a paste there waits for a click in this one */
    anchor.current = null
    setPasteSaid(null)
  }, [layer.id])

  /**
   * "Copy all its notes to…" from another part's menu lands HERE, once this part's notes are open
   * — see `pending` in noteClip.ts. After the history reset above, which runs first because it is
   * declared first, so the paste is the first step on this part's own undo rather than wiped by it.
   * Taken before it is done, so a second run of the effect (Strict Mode's) finds nothing to do.
   */
  useEffect(() => {
    if (shared.pending?.into !== layer.id) return
    takePending()
    pastePicked('same', true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request, acted on once; see above
  }, [shared.pending, layer.id])

  /**
   * Hear what you just did.
   *
   * ⚠️ Through the layer's OWN part and effects, not the live knobs — otherwise a note auditioned
   * while editing a reverbed bassline would come back dry, and you would be judging the edit
   * against a sound the take does not have. Its volume as well: a part that has not been played
   * yet has never been given one, so its notes came back at full.
   */
  const audition = useCallback(
    (midi: number) => {
      const id = `roll:${layer.id}`
      noteOn(id, layer.instrument, midi, undefined, {
        key: `L${layer.id}`,
        fx: layer.fx,
        gain: layer.gain,
      })
      window.setTimeout(() => noteOff(id), 220)
    },
    [layer.id, layer.instrument, layer.fx, layer.gain],
  )

  /**
   * Click the ruler to move the playhead there.
   *
   * ⚠️ IT KEEPS THE LAP YOU ARE IN. A take shorter than the loop tiles inside it, so a point
   * in the picture is several points in time and picking the first one would throw you back to
   * the top of the loop whenever you clicked near the end of a repetition — which reads as the
   * click being wrong rather than as a decision you did not know had been made. Staying in the
   * current repetition is the one answer nobody has to think about.
   *
   * The mapping is deliberately the same arithmetic as the playhead above, so the marker lands
   * exactly where you pressed rather than a fraction off.
   */
  const onRulerDown = (e: React.PointerEvent) => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    // ⚠️ the rect's OWN width, not cols * cellW — the two differ the moment anything is scaled,
    // and a fraction of the element is what a click along it actually means
    if (box.width <= 0 || layer.len <= 0) return
    const into = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * layer.len
    const lap = Math.floor((posRef.current % Math.max(loopLen, 1e-6)) / layer.len)
    seekTo(lap * layer.len + into)
  }

  // ── the playhead, positioned outside React ────────────────────────────────
  const posRef = useRef(position)
  posRef.current = position
  const cellRef = useRef(cellW)
  cellRef.current = cellW
  const lenRef = useRef({ loopLen, own: layer.len })
  lenRef.current = { loopLen, own: layer.len }
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const el = headRef.current
      if (!el) return
      const { loopLen: L, own } = lenRef.current
      /**
       * ⚠️ Wrapped into the TAKE's length, not the loop's. A two-bar take inside a four-bar loop
       * plays twice (see the tiling note in looper.ts), so the loop's playhead passes through
       * this take twice per lap. Showing the loop's position directly would send the marker off
       * the right-hand edge for the whole second half.
       */
      const intoLoop = posRef.current * L
      const x = own > 0 ? ((intoLoop % own) / own) * cols * cellRef.current : 0
      el.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [cols])

  // ── dragging ──────────────────────────────────────────────────────────────
  /**
   * ⚠️ THE GRID MAY BE SCALED. getBoundingClientRect reports SCREEN pixels, and cellW and
   * ROW_H are CSS pixels — the same number only while nothing is transformed. On the canvas a
   * window is scaled, so dividing a screen distance by an unscaled cell size put every note in
   * the wrong column, further out the further you clicked from the top left.
   *
   * offsetWidth is the untransformed width, so the ratio between the two is the scale in force,
   * whatever produced it.
   */
  const cellFrom = (e: React.PointerEvent) => {
    const el = gridRef.current
    const box = el?.getBoundingClientRect()
    if (!el || !box) return null
    const scale = el.offsetWidth > 0 ? box.width / el.offsetWidth : 1
    return {
      col: Math.floor((e.clientX - box.left) / (cellW * scale)),
      row: Math.floor((e.clientY - box.top) / (ROW_H * scale)),
    }
  }

  const onNoteDown = (e: React.PointerEvent, i: number) => {
    e.stopPropagation()
    e.preventDefault()
    if (e.button === 2 || (e.buttons & 2) !== 0) {
      erasing.current = true
      removeNote(notes[i])
      return
    }
    const n = notes[i]
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const c = cellFrom(e)
    if (!c) return
    anchor.current = { col: c.col, row: c.row }
    /**
     * ⚠️ IN SELECT MODE, AN UNPICKED NOTE JOINS THE PILE AND A PICKED ONE DRAGS IT.
     *
     * Both gestures start with a press on a note, so one of them has to be decided by what the
     * note already is. Picking things up one at a time and then moving the group is the order
     * you do it in anyway, and it means the group can be dragged without leaving the mode you
     * gathered it in. Taking a note back out is the box again, or Escape and start over.
     */
    if (selecting && !isPicked(n)) {
      setPicks((p) => [...p, { midi: n.midi, t: n.t }])
      setSel({ midi: n.midi, t: n.t })
      return
    }
    setSel({ midi: n.midi, t: n.t })
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    const onGrip = (e.target as HTMLElement).classList?.contains('roll-grip')
    if (onGrip || e.clientX > box.right - Math.max(6, box.width * HANDLE)) {
      setDrag({ kind: 'resize', i, from: notes, col: c.col })
    } else {
      setDrag({
        kind: 'move',
        i,
        from: notes,
        dx: c.col - Math.round(n.t / step),
        dy: c.row - (hi - n.midi),
        col: c.col,
        row: c.row,
      })
    }
  }

  /** Rub out whatever note is under the pointer, if there is one. */
  const eraseAt = (e: React.PointerEvent) => {
    const c = cellFrom(e)
    if (!c) return
    const midi = hi - c.row
    const t = c.col * step
    /* ⚠️ the note SPANNING this cell, not one starting in it. A long note is erased by touching
       any part of it, which is what rubbing something out means — otherwise only its first cell
       would work and the rest would look like a bug. */
    const hit = notes.find(
      (n) => n.midi === midi && t >= n.t - 1e-6 && t < n.t + Math.max(n.dur, step) - 1e-6,
    )
    if (hit) removeNote(hit)
  }

  const onMove = (e: React.PointerEvent) => {
    if (draw) {
      const c = cellFrom(e)
      if (!c || (c.col === draw.col && c.row === draw.row)) return
      // the pitch under the hand, same as dragging a note gives you
      if (c.row !== draw.row) audition(Math.max(lo, Math.min(hi, hi - c.row)))
      setDraw(c)
      return
    }
    if (band.current) {
      const c = cellFrom(e)
      if (!c) return
      band.current = { ...band.current, c1: c.col, r1: c.row }
      setBandBox(band.current)
      return
    }
    if (erasing.current) {
      eraseAt(e)
      return
    }
    if (!drag) return
    const c = cellFrom(e)
    if (!c) return
    if (drag.kind === 'move') {
      if (c.col === drag.col && c.row === drag.row) return
      if (c.row !== drag.row) audition(Math.max(lo, Math.min(hi, hi - (c.row - drag.dy))))
      setDrag({ ...drag, col: c.col, row: c.row })
    } else {
      if (c.col === drag.col) return
      setDrag({ ...drag, col: c.col })
    }
  }

  /** ⚠️ The ONLY place a drag writes anything. See the note on Drag. */
  const endDrag = () => {
    erasing.current = false
    if (draw) {
      endDraw()
      return
    }
    if (band.current) {
      const r = band.current
      band.current = null
      setBandBox(null)
      const c0 = Math.min(r.c0, r.c1)
      const c1 = Math.max(r.c0, r.c1)
      const r0 = Math.min(r.r0, r.r1)
      const r1 = Math.max(r.r0, r.r1)
      /* ⚠️ a note is caught if any part of it is inside the box, not only its start: a long note
         crossing the box is one you meant to catch, and requiring its head to be inside makes
         held notes almost impossible to pick */
      const got = notes.filter((n) => {
        const row = hi - n.midi
        if (row < r0 || row > r1) return false
        const a = Math.round(n.t / step)
        const b = Math.round((n.t + Math.max(n.dur, step)) / step) - 1
        return b >= c0 && a <= c1
      })
      setPicks(got.map((n) => ({ midi: n.midi, t: n.t })))
      setSel(got.length ? { midi: got[0].midi, t: got[0].t } : null)
      return
    }
    if (drag) commit(shown)
    setDrag(null)
  }

  /** Click an empty cell to put a note there. An occupied one is left alone. */
  const onGridDown = (e: React.PointerEvent) => {
    /* ⚠️ the same preventDefault onNoteDown has always had, and its absence here is why a drag
       on the GRID — which is how a selection box is made — could still start the browser's own
       text selection and, on the next press, its own drag. See the note on .inst-roll-host. */
    e.preventDefault()
    /* ⚠️ button 2 is the right one; buttons is checked too, because a drag that STARTS on a note
       and continues onto the grid arrives here with no fresh button press of its own */
    if (e.button === 2 || (e.buttons & 2) !== 0) {
      erasing.current = true
      eraseAt(e)
      return
    }
    const c = cellFrom(e)
    if (!c) return
    anchor.current = { col: c.col, row: c.row }
    /* ⚠️ a box on the grid selects; it never draws. Placing and selecting cannot share a drag,
       so selecting is a mode you turn on, the same decision the paint room made. */
    if (selecting) {
      band.current = { c0: c.col, r0: c.row, c1: c.col, r1: c.row }
      setBandBox(band.current)
      ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
      return
    }
    const midi = hi - c.row
    if (midi < lo || midi > hi || c.col < 0 || c.col >= cols) return
    // the preview starts here and the release decides where it lands — see `draw`
    setDraw({ col: c.col, row: c.row })
    audition(midi)
    /* ⚠️ CAPTURE THE POINTER, so steering the note keeps working past the edge of the grid
       and the browser stops treating the gesture as a drag of the page. */
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }

  /**
   * Put the note where the gesture ENDED. Everything refused here was refused on pointer-down
   * before; it is the same set of rules asked at the moment they can actually be answered.
   */
  const endDraw = () => {
    const c = draw
    setDraw(null)
    if (!c) return
    const midi = hi - c.row
    const t = c.col * step
    if (midi < lo || midi > hi || c.col < 0 || c.col >= cols) return
    // ⚠️ releasing where a note already is must not drop a second one on top of it — the
    // press fell through the note element's own handler only because it was a miss, and a miss on
    // an occupied cell means the pointer was in the gap, not that you wanted two notes there
    if (occupied(notes, midi, t)) return
    /* clamped to what is left of the take: a bar-long note drawn in the last beat would
       otherwise be trimmed by the scheduler anyway, and silently coming out shorter than the
       button you pressed is worse than visibly hitting the end */
    const n: Note = { midi, t, dur: Math.min(newDur, loopLen - t) }
    // select the note you just made, by identity — see the note on `sel`
    setSel({ midi: n.midi, t: n.t })
    commit([...notes, n])
  }

  const dropPicks = () => setPicks([])

  const copyPicked = () => {
    const list = picked()
    if (list.length) copyNotes(list, layer.id)
  }
  const cutPicked = () => {
    const list = picked()
    if (!list.length) return
    copyNotes(list, layer.id)
    commit(notes.filter((n) => !isPicked(n)))
    dropPicks()
    setSel(null)
  }
  const deletePicked = () => {
    if (!picks.length) return
    commit(notes.filter((n) => !isPicked(n)))
    dropPicks()
    setSel(null)
  }

  /**
   * Paste what was copied — from this part or another — in one of three places.
   *
   * - **In the same bar** it came from (the default): copy a phrase from the lead and it lands in
   *   the bass at the same moment of the song, which is what copying between parts is for. A
   *   shorter part plays its bars over again, so it lands at that beat of the bar (sameBarShift).
   * - **At the playhead**, on the nearest step: put the loop where you want it, and paste.
   * - **Where you last clicked**, the editor's first paste: the block's top note goes on the row
   *   you clicked, so it can move up or down as well as along. Only a click in THIS part counts,
   *   because a row in another part's grid is another pitch.
   *
   * ⚠️ EVERY ONE KEEPS THE BLOCK'S OWN SHAPE — one shift for the whole block, so the rhythm and
   * the intervals inside it survive, which is the only reason to copy a phrase at all.
   *
   * ⚠️ NOTHING ALREADY HERE IS DISTURBED, and what could not be put down is SAID. A note landing
   * inside one of its own pitch, or off either end of the part, is refused by placeClip and
   * counted, rather than stacked, clamped against the last bar, or dropped in silence.
   *
   * One commit, so ↶ takes the whole paste back.
   */
  const pastePicked = (where: PasteAt = shared.pasteAt, announce = false) => {
    if (!clip.length) return
    const len = layer.len
    let shift = 0
    let pitch = 0
    if (where === 'same') shift = sameBarShift(clip, len)
    else if (where === 'playhead') {
      const intoTake = loopLen > 0 && len > 0 ? (posRef.current * loopLen) % len : 0
      shift = atPlayhead(clip, intoTake, step, len)
    } else {
      const a = anchor.current
      if (!a) {
        setPasteSaid('Click where it should go first, then paste.')
        return
      }
      const t0 = Math.min(...clip.map((n) => n.t))
      const top = Math.max(...clip.map((n) => n.midi))
      shift = a.col * step - t0
      pitch = hi - a.row - top
    }
    const { notes: out, placed, refused } = placeClip(clip, notes, len, shift, pitch)
    const left = refused
      ? `${refused} note${refused === 1 ? '' : 's'} did not fit and ${refused === 1 ? 'was' : 'were'} left out.`
      : ''
    setPasteSaid(
      !placed.length
        ? 'Nothing fitted there — every note would land on one already there or off the end.'
        : announce
          ? `Copied ${placed.length} note${placed.length === 1 ? '' : 's'} here${clipFrom ? ` from ${clipFrom}` : ''}. ↶ takes ${placed.length === 1 ? 'it' : 'them'} back. ${left}`.trim()
          : left || null,
    )
    if (!placed.length) return
    commit(out)
    setPicks(placed.map((n) => ({ midi: n.midi, t: n.t })))
    setSel({ midi: placed[0].midi, t: placed[0].t })
    /* ⚠️ BRING THE PASTE INTO VIEW. Notes copied from a higher part can land above this window,
       which is fixed per part (see baseLo) — present and invisible reads as a paste that did
       nothing. Whole octaves, so the labelled C rows stay where the eye expects them. */
    const top = Math.max(...placed.map((n) => n.midi))
    const low = Math.min(...placed.map((n) => n.midi))
    if (top > hi || low < lo) {
      const want = top > hi ? Math.ceil((top - hi) / 12) : -Math.ceil((lo - low) / 12)
      setOctave((cur) => Math.max(octMin, Math.min(octMax, cur + want)))
    }
  }
  /** where the copied notes came from, in words, when it is another part */
  const clipFrom =
    shared.clip && shared.clip.from !== layer.id
      ? (partName?.(shared.clip.from) ?? 'another part')
      : null

  /**
   * ⚠️ CHANGE ONE, CHANGE ALL — but only the ones you picked.
   *
   * With a group selected the length buttons stop meaning "what I draw next" and start meaning
   * "make these that long", because that is plainly what you are asking for while several notes
   * are lit. With nothing selected they go back to setting the next note's length, which is what
   * they have always done.
   */
  const setPickedLength = (dur: number) => {
    if (!picks.length) return
    commit(notes.map((n) => (isPicked(n) ? { ...n, dur: Math.min(dur, loopLen - n.t) } : n)))
  }

  /**
   * Move the picked notes onto a grid — tidying a part you have already played, which is the
   * moment you actually want snapping and the one moment it was never available.
   *
   * ⚠️ Off leaves them alone rather than doing something clever. "Off" in this row means
   * "no grid", and the only honest reading of "put these on no grid" is that nothing happens —
   * the timing they have IS the un-snapped timing, and there is no earlier version to go back to.
   *
   * ⚠️ A NOTE THAT WOULD LAND ON ANOTHER OF ITS OWN PITCH STAYS PUT. Two notes a hair
   * apart snap onto the same slot, and the overlap rule would then trim one to meet the other —
   * so tidying a fast run would quietly eat half of it. Refusing is the same answer dragging
   * already gives, and it leaves the ones it could not move visibly where they were rather than
   * silently gone.
   */
  const setPickedSnap = (q: number) => {
    if (!picks.length || !q) return
    const grid = gridStep(bpm, q)
    const out = notes.map((n) => ({ ...n }))
    const moved: Array<{ midi: number; t: number }> = []
    for (let i = 0; i < out.length; i++) {
      if (!isPicked(notes[i])) continue
      const t = Math.max(0, Math.min(loopLen - 1e-6, Math.round(out[i].t / grid) * grid))
      const want = { ...out[i], t, dur: Math.min(out[i].dur, loopLen - t) }
      if (hits(out, i, want)) {
        moved.push({ midi: out[i].midi, t: out[i].t })
        continue
      }
      out[i] = want
      moved.push({ midi: want.midi, t: want.t })
    }
    commit(out)
    // the selection follows the notes it named, or it would point at where they used to be
    setPicks(moved)
    setSel(moved.length ? moved[0] : null)
  }

  /** Delete one note, whichever way you asked for it to go. */
  const removeNote = useCallback(
    (n: Note) => {
      commit(notes.filter((o) => !(o.midi === n.midi && Math.abs(o.t - n.t) < 1e-6)))
      setSel(null)
    },
    [notes, commit],
  )

  const removeSelected = useCallback(() => {
    const n = notes.find((x) => isSame(x, sel))
    if (n) removeNote(n)
  }, [sel, notes, removeNote])

  /** the canvas window this is in, through the panel it is drawn in: see keyOwner.ts */
  const { paneId } = useContext(InCanvasWindow)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      /* ⚠️ before everything else, and NOT gated on a selection — undo is the one shortcut you
         reach for when the last thing you did was wrong, which is exactly when nothing is
         usefully selected. Shift+Z and Y both redo, because both are muscle memory somewhere.
         ⚠️ On the canvas, only when the hands are here: the side panel stays open while you draw
         in the window beside it, and that window's Ctrl+Z is its own (see keyOwner.ts). */
      const back = mod && k === 'z' && !e.shiftKey
      const fwd = mod && ((k === 'z' && e.shiftKey) || k === 'y')
      if (back || fwd) {
        if (!handsAreOn(e, paneId)) return
        e.preventDefault()
        if (back) undo()
        else redo()
        return
      }
      if (mod && k === 'c' && picks.length) {
        e.preventDefault()
        copyPicked()
        return
      }
      if (mod && k === 'x' && picks.length) {
        e.preventDefault()
        cutPicked()
        return
      }
      if (mod && k === 'v' && clip.length) {
        e.preventDefault()
        pastePicked()
        return
      }
      if (mod && k === 'a' && selecting) {
        e.preventDefault()
        setPicks(notes.map((n) => ({ midi: n.midi, t: n.t })))
        return
      }
      if (e.key === 'Escape' && picks.length) {
        dropPicks()
        return
      }
      /* ⚠️ A SECOND ESCAPE LEAVES THE TOOL, before the one below closes the editor. One press
         clears what the box caught; a second says you are done selecting and want to place notes
         again. Without it the only way out was finding the ⬚ button, which is the same
         complaint the paint room's selection had. */
      if (e.key === 'Escape' && selecting) {
        setSelecting(false)
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && picks.length) {
        e.preventDefault()
        deletePicked()
        return
      }
      if (e.key === 'Escape') onClose()
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        removeSelected()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
    /**
     * ⚠️ NO DEPENDENCY LIST, deliberately. This handler reads the picked notes, the clipboard and
     * the notes themselves, and a list that named only some of them left the shortcuts holding a
     * selection from several edits ago — Ctrl+C copying notes you had already replaced. Swapping
     * one window listener per render is far cheaper than the class of bug that causes.
     */
  })

  /**
   * ⚠️ BRING THE EDITOR TO THE PERSON WHO OPENED IT.
   *
   * The roll renders below the room's own controls, which on a phone is around 1500px down a
   * 750px screen — so tapping "New part" appeared to do nothing at all, and the grid you place
   * notes on was two screens further still. It was only ever discoverable by scrolling on a
   * hunch.
   *
   * Scrolling on mount rather than moving it in the layout: the editor belongs after the layer
   * it edits, and a phone-only reordering would have put it above the list it came from.
   *
   * `block: 'start'` rather than 'center', because the roll is taller than a phone screen and
   * centring a tall thing hides its top.
   *
   * ⚠️ INSTANT, NOT SMOOTH, and that is a measurement rather than a taste. Smooth was written
   * first and observed doing NOTHING AT ALL in one browser while 'auto' moved correctly in the
   * same place — and a nicety that silently leaves the editor off-screen is worse than no
   * nicety, because the failure looks exactly like the bug this fixes. A jump of fifteen hundred
   * pixels is also a long ride to animate, and instant cannot be interrupted by somebody
   * starting to draw halfway through it.
   */
  const rollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (inPanel) return
    rollRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
  }, [layer.id, inPanel])

  return (
    <div
      className="roll"
      ref={rollRef}
      /**
       * ⚠️ NO NATIVE DRAGS IN HERE, EVER. The CSS stops text being SELECTED, which removes the
       * usual way one starts; this refuses the drag itself, so anything else draggable that ever
       * lands in the roll — an image, a link, a future control — cannot cancel a gesture either.
       * A native dragstart makes the browser fire POINTERCANCEL, which is what actually breaks
       * the select tool: the band never starts and any band in progress is torn down.
       */
      onDragStart={(e) => e.preventDefault()}
    >
      <div className="roll-bar">
        <strong>Notes</strong>
        {/* one string, so a tool that reads the page node by node gets "2 notes", not "2 note s" */}
        <span className="muted">
          {`${shown.length} note${shown.length === 1 ? '' : 's'} · ${layer.len.toFixed(1)}s`}
        </span>
        <span className="muted roll-hint">
          Click to add · drag to move · drag the grip to resize ·{' '}
          <strong>right-click or double-click a note to delete it</strong>
        </span>
        {/* ⚠️ OUTSIDE the selection group, because undo is what you want when the last thing you
            did was wrong — and at that moment there is usually nothing selected. Buttons as well
            as Ctrl+Z: a shortcut nobody is told about is not a way out on a laptop trackpad, and
            on a phone there is no keyboard to press it on at all. */}
        <span className="roll-hist" role="group" aria-label="Undo and redo">
          <button
            className="btn"
            onClick={undo}
            disabled={!hist.undo}
            title="Undo the last change (Ctrl+Z)"
            aria-label="Undo"
          >
            ↶
          </button>
          <button
            className="btn"
            onClick={redo}
            disabled={!hist.redo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
          >
            ↷
          </button>
        </span>
        {/* ⚠️ Sits with the editor's own tools, not with Snap out in the room. They read as one
            setting when they are next to each other, and being one setting is the thing that was
            wrong. */}
        <span className="roll-pick" role="group" aria-label="Selecting notes">
          <button
            className={'btn' + (selecting ? ' is-on' : '')}
            aria-pressed={selecting}
            onClick={() => {
              setSelecting((v) => !v)
              dropPicks()
            }}
            title="Drag a box round some notes, then copy, move or retime them together"
          >
            {/* ⚠️ A WORD, because this is the way into copying notes to another part, and a
                glyph explained only by its tooltip is no door at all on a phone */}
            ⬚ Select
          </button>
          {selecting && (
            <>
              <button
                className="btn"
                onClick={() => setPicks(notes.map((n) => ({ midi: n.midi, t: n.t })))}
                title="Select every note in this part"
              >
                All
              </button>
              <span className="muted roll-pick-count">
                {picks.length ? `${picks.length} picked` : 'drag a box'}
              </span>
              <button className="btn" onClick={copyPicked} disabled={!picks.length} title="Copy">
                ⧉
              </button>
              <button className="btn" onClick={cutPicked} disabled={!picks.length} title="Cut">
                ✂
              </button>
              <button
                className="btn"
                onClick={() => pastePicked()}
                disabled={!clip.length}
                title="Paste the copied notes — where is chosen beside Paste below"
                aria-label="Paste"
              >
                📋{clip.length ? ` ${clip.length}` : ''}
              </button>
              <button
                className="btn"
                onClick={deletePicked}
                disabled={!picks.length}
                title="Delete the picked notes"
              >
                ✕
              </button>
            </>
          )}
        </span>
        <span className="roll-oct" role="group" aria-label="Which octaves are shown">
          <button
            className="btn"
            onClick={() => setOctave((v) => v + 1)}
            disabled={!canUp}
            title="Show higher notes"
            aria-label="Show higher notes"
          >
            ▲
          </button>
          <span className="muted roll-oct-at" title="The octaves on screen">
            {nameOf(lo)}–{nameOf(hi)}
          </span>
          <button
            className="btn"
            onClick={() => setOctave((v) => v - 1)}
            disabled={!canDown}
            title="Show lower notes"
            aria-label="Show lower notes"
          >
            ▼
          </button>
        </span>
        <span className="roll-len" role="group" aria-label="Length of notes you draw">
          <span className="muted">Length</span>
          {LENGTHS.map(([v, label]) => (
            <button
              key={label}
              className={'btn' + (drawLen === v ? ' is-on' : '')}
              aria-pressed={drawLen === v}
              onClick={() => {
                setDrawLen(v)
                /* ⚠️ with notes picked these stop meaning "what I draw next" and start meaning
                   "make these that long" — see setPickedLength */
                if (picks.length) setPickedLength(v == null ? step : gridStep(bpm, v))
              }}
              title={
                picks.length
                  ? `Make the ${picks.length} picked note${picks.length === 1 ? '' : 's'} ${label} long`
                  : v == null
                    ? 'One cell of the grid'
                    : `Draw ${label}-length notes`
              }
            >
              {label}
            </button>
          ))}
        </span>
        {/* ⚠️ The same doorway argument the Click button makes below: snap lived out in the
            room's toolbar, which is above the layer list and off screen by the time the editor is
            open — and here it gains a second meaning the room has no use for, because here there
            can be notes picked to apply it to. One component, so the two can never drift. */}
        <SnapPicker
          value={quantize}
          onPick={setQuantize}
          applyTo={{ count: picks.length, onApply: setPickedSnap }}
        />
        <button
          className="btn"
          onClick={removeSelected}
          disabled={!sel}
          title="Delete the selected note (or right-click it)"
        >
          ✕ Note
        </button>
        {/* ⚠️ The click is ALSO here, not only out in the room's toolbar. Editing a part means
            listening to it over and over, and the metronome is the first thing you want gone —
            but the toolbar is above the layer list and off screen on a phone by the time the roll
            is open. A control you have to go looking for during the one task that needs it is a
            control in the wrong place. Same state, same setter, second doorway. */}
        <button
          className={'btn' + (metronome ? ' is-on' : '')}
          aria-pressed={metronome}
          onClick={() => setMetronome(!metronome)}
          title={metronome ? 'Silence the click' : 'Click on every beat'}
        >
          🎯 Click
        </button>
        {!inPanel && (
          <button className="btn" onClick={onClose} title="Close the editor (Esc)">
            Done
          </button>
        )}
      </div>
      {/**
       * ⚠️ PASTE IS HERE WHENEVER THERE IS SOMETHING TO PASTE, not only inside the ⬚ tools. The
       * notes on the clipboard usually came from ANOTHER part, and the person pasting them has just
       * opened this one — asking them to find ⬚ first, in an editor where nothing is picked yet, is
       * a door behind a door. Ctrl+V does the same thing, to the same place.
       */}
      {clip.length > 0 && (
        <div className="roll-paste" role="group" aria-label="Paste copied notes">
          <button
            className="btn"
            onClick={() => pastePicked()}
            title={`Paste ${clip.length} copied note${clip.length === 1 ? '' : 's'} (Ctrl+V)`}
          >
            📋 Paste {clip.length} note{clip.length === 1 ? '' : 's'}
          </button>
          <label className="inst-pick roll-paste-where">
            <span className="muted">{clipFrom ? `from ${clipFrom}, into` : 'into'}</span>
            <select
              value={shared.pasteAt}
              onChange={(e) => {
                setPasteAt(e.target.value as PasteAt)
                setPasteSaid(null)
                e.target.blur()
              }}
            >
              <option value="same">the same bar</option>
              <option value="playhead">the playhead</option>
              <option value="clicked">where you clicked</option>
            </select>
          </label>
          {pasteSaid && (
            <span className="muted roll-paste-said" role="status">
              {pasteSaid}
            </span>
          )}
        </div>
      )}

      <div className="roll-body">
        {/* ⚠️ THE SLIDER THAT WAS HERE HAS MOVED TO THE KEYBOARD ITSELF, which is where it
            was asked for. Beside this key column it was the pitch axis of the EDITOR — a
            different thing that reads the same in a sentence — and it broke the row it sat in.
            ▲ and ▼ above still move this window an octave at a time. */}
        <div className="roll-keys" aria-hidden>
          {/* ⚠️ the ruler adds height on the right only, so without this the key names sit
              one strip lower than the rows they label. Same height, same place, no cleverness. */}
          <div className="roll-ruler-pad" />
          {rows.map((m) => (
            <div
              key={m}
              className={
                'roll-key' + (isBlack(m) ? ' is-black' : '') + (held.includes(m) ? ' is-held' : '')
              }
            >
              {m % 12 === 0 ? nameOf(m) : ''}
            </div>
          ))}
        </div>

        <div className="roll-scroll" ref={scrollRef}>
          {/* ⚠️ Inside the same scroller as the grid, so it cannot drift out of alignment
              when you scroll sideways. A ruler that does not line up with the notes is worse
              than none. */}
          <div
            className="roll-ruler"
            style={{ width: cols * cellW }}
            onPointerDown={onRulerDown}
            title="Click to jump the playhead here"
          >
            {Array.from({ length: bars }, (_, b) => (
              <span key={b} className="roll-ruler-bar" style={{ left: b * barW }}>
                {b + 1}
              </span>
            ))}
          </div>
          <div
            ref={gridRef}
            className="roll-grid"
            style={{ width: cols * cellW, height: rows.length * ROW_H }}
            onPointerDown={onGridDown}
            /* ⚠️ NOT while drawing. The pointer is captured for that gesture, so moves keep
               arriving past the edge of the grid — ending it here would place the note the moment
               your hand strayed off the top row, which is exactly when you are still aiming. */
            onPointerLeave={() => {
              if (!draw) endDrag()
            }}
            onContextMenu={(e) => e.preventDefault()}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {/* Rows first, so a black-key stripe sits under the bar lines rather than over them */}
            {rows.map((m, r) => (
              <div
                key={m}
                className={'roll-row' + (isBlack(m) ? ' is-black' : '')}
                style={{ top: r * ROW_H, height: ROW_H }}
              />
            ))}
            {Array.from({ length: cols + 1 }, (_, i) => (
              <div
                key={i}
                className={
                  // a heavier line every beat, heaviest every bar — the same cue the transport
                  // uses, so the grid reads as bars rather than as undifferentiated squares
                  'roll-line' +
                  (i % Math.max(1, Math.round(((60 / bpm) * 4) / step)) === 0
                    ? ' is-bar'
                    : i % Math.max(1, Math.round(60 / bpm / step)) === 0
                      ? ' is-beat'
                      : '')
                }
                style={{ left: i * cellW }}
              />
            ))}

            {/* ⚠️ behind the notes, never over them: this is a hint about where a pitch lives,
                and a band painted on top would hide the very notes you are placing */}
            {held.map((m) =>
              m >= lo && m <= hi ? (
                <div
                  key={'h' + m}
                  className="roll-held-row"
                  style={{ top: (hi - m) * ROW_H, height: ROW_H - 1 }}
                  aria-hidden
                />
              ) : null,
            )}
            {bandBox && (
              /* ⚠️ drawn over the grid and never committed anywhere: it is a gesture, not content */
              <div
                className="roll-band"
                style={{
                  left: Math.min(bandBox.c0, bandBox.c1) * cellW,
                  top: Math.min(bandBox.r0, bandBox.r1) * ROW_H,
                  width: (Math.abs(bandBox.c1 - bandBox.c0) + 1) * cellW,
                  height: (Math.abs(bandBox.r1 - bandBox.r0) + 1) * ROW_H,
                }}
              />
            )}
            {draw && (
              /* ⚠️ A GHOST, so "it lands where you let go" is something you can see rather
                 than a rule you have to be told. It is drawn at the same size the real note will
                 be, and it turns red where one cannot go — which answers "why did nothing
                 happen?" before it happens instead of after. */
              <div
                className={
                  'roll-ghost' +
                  (occupied(notes, hi - draw.row, draw.col * step) ? ' is-blocked' : '')
                }
                style={{
                  left: draw.col * cellW,
                  top: draw.row * ROW_H,
                  width: Math.max(6, (newDur / step) * cellW - 1),
                  height: ROW_H - 1,
                }}
                aria-hidden
              />
            )}
            {shown.map((n, i) => (
              <div
                key={i}
                className={
                  'roll-note' +
                  (isSame(n, sel) ? ' is-sel' : '') +
                  (isPicked(n) ? ' is-picked' : '')
                }
                style={{
                  left: (n.t / step) * cellW,
                  top: (hi - n.midi) * ROW_H,
                  width: Math.max(6, (n.dur / step) * cellW - 1),
                  height: ROW_H - 1,
                }}
                onPointerDown={(e) => onNoteDown(e, i)}
                onPointerMove={onMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                /**
                 * ⚠️ Two ways to delete a note, because the one that existed — select it, then
                 * press Delete or find a button that is disabled until you do — was invisible.
                 * Right-click is what every sequencer does, and a double-click is what people
                 * try when right-click is awkward. Neither needs a selection first, which was
                 * the part nobody discovered.
                 */
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  removeNote(n)
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  removeNote(n)
                }}
                title={`${nameOf(n.midi)} · ${n.dur.toFixed(2)}s — right-click or double-click to delete`}
              >
                {/* ⚠️ A REAL ELEMENT, not just a coordinate range. It draws the affordance, it
                    carries its own ew-resize cursor, and it can be widened for a fingertip
                    without widening the invisible zone that decides move-versus-resize. */}
                <span className="roll-grip" aria-hidden />
              </div>
            ))}

            <div ref={headRef} className="roll-head" aria-hidden />
          </div>
        </div>
      </div>
    </div>
  )
}
