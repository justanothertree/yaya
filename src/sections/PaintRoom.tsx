import {
  useCallback,
  useMemo,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { drafts } from '../drafts/device'
import { makeAutosave, whenKept, type Draft } from '../drafts/drafts'
import {
  contentSig,
  EMPTY_SIG,
  allHere,
  offerFor,
  packPaintDraft,
  readPaintDraft,
  type PaintDraft,
} from '../draw/paintDraft'
import { useNoPullToRefresh } from '../hooks/useNoPullToRefresh'
import { HexField, ShadePad } from '../theme/ColorField'
import { useAsk } from '../ui/ask'
import { PaintPicks } from '../draw/PaintPicks'
import { coloursIn, loadRecent, pushRecent, saveRecent } from '../draw/swatches'
import { pickedColour } from '../draw/pickedColour'
import { dropperKey, takesLetters } from '../draw/dropperKey'
import { layerMark, layerSelf } from '../draw/layerMark'
import { loadLastKit, saveLastKit } from '../draw/paintKit'
import {
  NONE,
  RAINBOW,
  TOOLS,
  paintDrawing,
  paintStroke,
  type Drawing,
  type Stroke,
  type Tool,
  isFreehand,
  RETIRED_TOOLS,
  SYMMETRIES,
  ECHOES,
  frameCount,
  poseFrame,
  layerCount,
  reshapeStrokes,
  readDrawing,
  strokeBox,
  floodFill,
  xformStroke,
  MAX_FRAMES,
  MAX_LAYERS,
  packKept,
  reelTicks,
} from '../draw/strokes'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { keyIsFor, watchCanvasHands } from '../circuit/ui/canvasHands'
import {
  gallery,
  gallerySaved,
  keepTrouble,
  removeArt,
  saveArt,
  subscribeGallery,
  type Art,
} from '../draw/gallery'
import { slotKey } from '../library/kept'
import { notKept, notKeptLine, subscribeNotKept } from '../library/notKept'
import { nowCalled, nowCalledSince, renamesSoFar, subscribeRenamed } from '../library/renamed'
import { ArtThumb } from '../draw/ArtThumb'
import { SaveArt } from '../draw/SaveArt'
import { StarterStrip } from '../draw/StarterStrip'
import {
  keepFirst,
  nothingMade,
  starterNote,
  starterOn,
  starterSteps,
  type Starter,
} from '../draw/starters'
import { MorphStudio } from '../draw/MorphStudio'
import { copyFits, frameLine } from '../draw/frameBar'
import { HOLD_MOST, holdOf, onFrame, stampReel, type Reel } from '../draw/frames'
import { joinGuides, splitGuides } from '../draw/guides'
import { importLayer } from '../draw/importLayer'
import { bakeMorph, type BakeHow } from '../draw/morphBake'
import { GHOST_MOST, ghostTints, paintGhosts, paperOf } from '../draw/onion'
import { onSheet, type Sheet } from '../draw/sheet'
import { freeName, readShotFile } from '../draw/shot'
import { paintNote, type PaintViewer } from '../draw/paintNote'
import { penAndHand } from '../draw/penAndHand'
import { together } from '../party/together'
import { drawParty } from '../party/draw'
import {
  applied,
  boardOf,
  endAfter,
  followed,
  freshIds,
  isMine,
  nextId,
  ontoTheirs,
  standsOn,
  stepTo,
  takenBack,
  type Board,
} from '../draw/history'
import type { LayerOp } from '../draw/layerOps'
import { paintSession } from '../draw/session'
import {
  WHEEL_HINT,
  ZOOM,
  pressScale,
  wheelHintDue,
  wheelScale,
  wheelZooms,
  zoomAbout,
  zoomKey,
} from '../draw/paperZoom'
import { learnWheel, wheelLearned } from '../draw/wheelHint'
import { PET_NAME_MAX, petsSaved, petsTrouble, savePet } from '../pets/pets'
import { asleepLine, budgetFrom, fightRow, sleeping } from '../pets/budget'
import { keptNoteMs, madeNote, stampNext, type Note } from '../pets/madeNote'
import { PaintNote, StampDoor } from '../pets/PaintNote'
import { subscribeWins, winsWith } from '../park/records'
import { backIfSent, type Errand } from '../pets/errand'
import { comeIntoView, whenShown } from '../nav/comeIntoView'
import { whenFollowed } from '../nav/followHere'
import { errandEnds, MINIONS_AT } from '../nav/places'
import {
  PART_DOES,
  PART_WORDS,
  FIGHT_WORDS,
  rigOf,
  POSE_WORDS,
  inFrontOfOrder,
  inkBox,
  kindOf,
  notBodyLayers,
  partOf,
  type PartKind,
} from '../pets/rig'
import { MoveShow } from '../pets/MoveShow'
import { saysOf, temperOf } from '../park/temper'
import { CastShow } from '../pets/CastShow'
import { TryField } from '../pets/TryField'
import { swapRanged, whyCasts } from '../park/temper'
import { castShapeOf } from '../park/castShape'
import { RigStrip } from '../pets/RigStrip'
import { slotTarget, type SlotKind } from '../pets/rigSlots'

/** how a footprint multiplier reads out loud — see petSpell */
/**
 * Every kind a layer can be told to act like.
 *
 * ⚠️ OFF PART_DOES, so a kind added to the rig appears here without anybody remembering to come
 * and add it — the same reason the word-list test walks the list rather than restating it.
 */
const ACT_KINDS = Object.keys(PART_DOES) as PartKind[]

/**
 * What the board says over a hit, tell or after layer the park will not use.
 *
 * ⚠️ THE READOUT DOES NOT GO AWAY, IT SAYS SO. An asleep part has no reach and no wind-up, and a
 * corner that went blank while you drew would read as the stroke not counting — the sentence
 * under "So far:" says which parts and what wakes one.
 */
const ASLEEP_HERE = 'asleep in the park'

/** the longest new name a picture can be given — what strokes.ts reads back of one. A minion keeps
    less of its own: PET_NAME_MAX. */
const NAME_MAX = 60
/** and a layer, which layerOps cuts to the same length at a friend's end */
const LAYER_NAME_MAX = 24

const said = (v: number) =>
  v > 1.3
    ? 'reach much further'
    : v > 1.08
      ? 'reach further'
      : v < 0.92
        ? 'land closer in'
        : 'reach about as far'
const saidWide = (v: number) =>
  v > 1.3
    ? 'cover much more ground'
    : v > 1.08
      ? 'cover more ground'
      : v < 0.92
        ? 'stay tighter'
        : 'cover about as much'

/**
 * What the spell layer you have drawn did, in one line.
 *
 * ⚠️ "BUT", NOT "AND", AND THAT ONE WORD IS THE WHOLE BALANCE CHANGE. Reach and width used to
 * go up together, so a big shape was better at everything and the sentence honestly read "and".
 * They trade now — reach times width is exactly 1 for every drawing — so the word joining the
 * two halves is the only thing on screen that says drawing for range costs you ground. Asked
 * for in those words: "it should cost something".
 */
const spellSays = (
  s: { reach: number; spread: number; bend: number; beats: number },
  hasBolt: boolean,
) => {
  const flat = s.reach > 0.92 && s.reach < 1.08
  /* ⚠️ NOT "LEFT" OR "RIGHT", because which of those it is depends on the way the cast is
     aimed, and a sentence that is true facing east and wrong facing west is worse than none.
     "The way you drew it" is the rule, and the preview underneath is the demonstration. */
  const curve = s.bend ? 'what travels curves the way you drew it' : ''
  /**
   * ⚠️ SUBJUNCTIVE WHEN THERE IS NO BOLT, because only the bolt reads a rhythm and not every
   * creature gets one. "Its bolt fires three" about a creature that cannot throw one is the
   * exact failure whyCasts has a note about — a line that can disagree with the thing it
   * describes is worse than no line — and saying nothing at all is the OTHER failure, the one
   * that started all of this: "the wizard tells me nothing about it".
   */
  const rhythm = s.beats > 1 ? `${hasBolt ? 'its' : 'a'} bolt fires ${s.beats} thinner ones` : ''
  const trade = flat ? '' : `these ${said(s.reach)} but ${saidWide(s.spread)}`
  const all = [trade, curve, rhythm].filter(Boolean)
  if (!all.length) return 'Your spell layer: these land about where they would anyway.'
  return `Your spell layer: ${all.join(', and ')}.`
}

import { CAST } from '../park/cast'
import { ALL_CASTS } from '../park/loadout'
import { movesOf, reachRuler, stagesOf, type Attack } from '../pets/attack'
import { AlsoTogether } from '../ui/AlsoTogether'
import { useMenuRoom } from '../ui/menuRoom'
import { useVoiceSession } from '../voice/useVoiceSession'
import { MapMaker } from '../park/MapMaker'

/**
 * A place to draw.
 *
 * ⚠️ THE CANVAS IS NOT THE DOCUMENT. What you have made is the list of strokes; the canvas is a
 * rendering of it that gets thrown away and rebuilt whenever the window changes size. Every
 * feature that matters falls out of that: undo pops a stroke and repaints, resizing reflows the
 * picture instead of stretching a bitmap, and saving to a profile stores a few kilobytes of
 * numbers rather than an image nobody has to host. See draw/strokes.ts.
 *
 * ⚠️ TWO SURFACES, and the second one is what makes dragging a shape feel right. Committed
 * strokes live on `base`; the stroke you are in the middle of is drawn on top of a copy each
 * frame. Without that, dragging a rectangle would either leave a trail of every intermediate
 * rectangle or force a full repaint of the whole drawing on every pointer move — the first is
 * wrong and the second gets slower the more you have drawn.
 */

const SWATCHES = [
  '#000000',
  '#ffffff',
  '#e02020',
  '#f5a623',
  '#f8e71c',
  '#7ed321',
  '#22c55e',
  '#00bcd4',
  '#2563eb',
  '#7c3aed',
  '#e91e63',
  '#8b5a2b',
]

/**
 * What you were last drawing with, read ONCE rather than per render.
 *
 * ⚠️ the room used to open at its defaults every single time, so the six controls that
 * decide what a mark looks like had to be set again before every drawing. Read at module load
 * because it is only ever the seed for the initial state; re-reading it later would fight the
 * controls the person is currently using.
 */
const LAST = loadLastKit()

/**
 * Shapes the paper can be held to, as width over height.
 *
 * ⚠️ Named by what they are FOR rather than by their numbers, because "3:2" tells you the
 * arithmetic and not the decision. Free stays first and stays the default: it is what the room
 * has always done, and a fixed shape is a thing to reach for rather than a thing to be given.
 */
/**
 * The tool belt: the few brushes you actually used, kept one press away.
 *
 * ⚠️ WHY NOT ALL SEVENTEEN. They were a full-width strip above the paper, and the note on
 * .paint-bar records why they had to leave the rail: at 21rem they wrap to five rows and push
 * Undo — the button you reach for most — off the bottom of the column. But a strip that wide is
 * also a strip a long way from the colour you are about to draw with, which is how it was
 * reported: "the brushes feel far from the colors and stuff". Both are true, and a belt is the
 * thing that is neither: his own suggestion, "a smart belt that keeps the last few tools you used
 * clickable but the tools are behind a dropdown".
 *
 * ⚠️ FIVE, BECAUSE THAT IS WHAT A ROW HOLDS. The panel is 21rem and a chip is about 5rem,
 * so five and the All button is two tidy rows rather than five untidy ones.
 */
const BELT_SIZE = 5
const BELT_KEY = 'paint_belt_v1'
/** A starting kit: what somebody opening Paint for the first time reaches for. */
const BELT_SEED: Tool[] = ['brush', 'eraser', 'line', 'rect', 'fill']

const readBelt = (): Tool[] => {
  const live = (t: unknown): t is Tool =>
    typeof t === 'string' && TOOLS.some(([id]) => id === t) && !RETIRED_TOOLS.has(t as Tool)
  let saved: unknown
  try {
    saved = JSON.parse(localStorage.getItem(BELT_KEY) || 'null')
  } catch {
    saved = null
  }
  /* ⚠️ re-validated on the way OUT, like every other local store here — localStorage is
     editable by anything on this origin, and a retired tool would render a button that draws
     nothing. Short reads are topped up from the seed so the belt is always the same length. */
  const kept = Array.isArray(saved) ? saved.filter(live) : []
  const out: Tool[] = []
  for (const t of [...kept, ...BELT_SEED])
    if (!out.includes(t) && out.length < BELT_SIZE) out.push(t)
  return out
}

const PAPER_SHAPES: Array<[string, string, number]> = [
  ['free', 'Free', 0],
  ['16/9', 'Wide 16:9', 16 / 9],
  ['3/2', 'Photo 3:2', 3 / 2],
  ['4/3', 'Classic 4:3', 4 / 3],
  /* ⚠️ THE PARK'S OWN SHAPE, which is three 16:10 screens each way — so the whole world is
     1.6 wide. It is in the list because the map guide can point out that a drawing will be
     stretched and then leave somebody with nothing to do about it; this is the something. */
  ['16/10', 'Park map 16:10', 16 / 10],
  ['1/1', 'Square', 1],
  ['3/4', 'Portrait 3:4', 3 / 4],
  ['9/16', 'Phone 9:16', 9 / 16],
]

/** How strongly a guide layer shows over the page: enough to trace, plainly not the drawing. */
const GUIDE_SHOWS = 0.45

/* one sentence for the two things that would send hundreds of strokes at once — a friend's copy
   takes twenty a second and drops the rest */
const NOT_TOGETHER = 'Not while drawing together. Stop sharing first.'

/**
 * @param viewer App's own `viewer`, which says where a drawing you keep goes — see paintNote.
 *   REQUIRED, not defaulted: a default visitor is exactly the old bug, a member told the visitor's
 *   line, and a mount that forgot the prop would bring it back with nothing failing. And the whole
 *   viewer, not a boolean built at the mount: that was `hasFinanceSupabaseEnv() &&
 *   isFinanceAuthed`, which dropped the suspension and told a paused member — whose keeps the
 *   account refuses — that their drawings follow it.
 */
export function PaintRoom({ viewer }: { viewer: PaintViewer }) {
  const host = useRef<HTMLDivElement>(null)
  /** the whole room, so fullscreen keeps the tools with the picture */
  const wrap = useRef<HTMLElement>(null)
  const view = useRef<HTMLCanvasElement>(null)
  /** everything committed, rendered once and reused while a stroke is in progress */
  const base = useRef<HTMLCanvasElement | null>(null)
  const size = useRef({ w: 0, h: 0, dpr: 1 })

  /**
   * What the room comes back to, with its guide layers put back among the strokes.
   *
   * ⚠️ JOINED BEFORE THE FIRST RENDER, NEVER IN AN EFFECT AFTER IT. The room writes itself into the
   * session as soon as it is up, so one that opened on the drawing alone and fetched its guide a
   * moment later would already have saved the page without it.
   */
  const [arrived] = useState(() => {
    const s = paintSession.restore()
    return s ? joinGuides({ strokes: s.strokes, layers: s.layerNames, guide: s.guide }) : null
  })
  /* ⚠️ seeded from the session, so flipping canvas mode — which unmounts this room and mounts
     it somewhere else in the tree — no longer throws the picture away. See draw/session.ts. */
  const [strokes, setStrokes] = useState<Stroke[]>(arrived?.strokes ?? [])
  /**
   * What sits behind the paint. null is the checkerboard — a genuinely transparent picture.
   *
   * ⚠️ Behind the canvas, not painted into it. Erasing is destination-out, so a background
   * drawn into the picture would be rubbed out along with the line on top of it: you would erase
   * a stroke over a black backdrop and punch a hole through to the page. Behind means the eraser
   * takes away paint and reveals the backdrop, which is what erasing means everywhere else.
   */
  const [bg, setBg] = useState<string | null>(() => paintSession.restore()?.bg ?? null)
  const { inWindow, paneId } = useContext(InCanvasWindow)

  /**
   * The view: how far in, and where.
   *
   * ⚠️ ZOOM IS A VIEW, NOT AN EDIT. Nothing about the drawing changes — `scale` and the offset
   * only decide which part of the 0–1 space the screen is showing. That is only possible because
   * strokes are stored in fractions rather than pixels, and it is why zooming in gives you a
   * genuinely sharper line instead of a magnified one: the stroke is re-rendered at the new size
   * rather than blown up.
   */
  const [scale, setScale] = useState(1)
  /* where the zoom has got to, for events that arrive faster than renders do: see zoomTo */
  const scaleNow = useRef(scale)
  scaleNow.current = scale
  const off = useRef({ x: 0, y: 0 })
  const pan = useRef<{ x: number; y: number } | null>(null)
  /**
   * WHAT THE PICTURE WAS, BEFORE EACH THING YOU DID.
   *
   * ⚠️ A SNAPSHOT HISTORY, replacing an undo that was `pop()` on the stroke list. That version
   * could only take back an ADDED stroke, so moving, turning, resizing, cutting, pasting, a layer
   * delete and Clear were all one-way — and pressing Undo after a rotate deleted a stroke instead
   * of putting the rotation back, which is worse than doing nothing.
   *
   * ⚠️ IT IS NOT AS EXPENSIVE AS IT SOUNDS, and that was the worry worth answering. A step
   * holds the ARRAY, not the strokes: every stroke object in it is the same object still in the
   * picture, because a stroke is never edited in place — every path here rebuilds the ones it
   * touches ({ ...k, p: [...] }) and leaves the rest alone. So a step costs one pointer per
   * stroke, about 8 bytes. Forty steps of a three-hundred-stroke drawing is under 100KB; the
   * 4000-stroke ceiling would be 1.3MB, and a drawing that size is 128KB on disk.
   *
   * ⚠️ NONE OF IT IS SAVED. It is React state and nothing else: paintSession keeps strokes,
   * bg, hidden and layer names, and packDrawing writes the fields it lists. A history cannot
   * reach a file, a gallery item, a profile block or a peer.
   */
  /**
   * ⚠️ THE PAPER IS IN HERE TOO, and it was not. Clear deliberately resets the background — a
   * page with a colour on it and nothing drawn is still a page with something to clear — but the
   * history only ever held the strokes and the names, so undoing a Clear brought the drawing back
   * onto a page whose colour had gone. Two halves of one picture, one of them undoable.
   */
  /**
   * ⚠️ AND WHAT CLEAR TAKES BESIDES THE PICTURE, on the one step that takes it. Clear also empties
   * the picture's name, its frame rate, its hit shapes and the names of its frames, and with the
   * minion guide open the layers' "acts like" and the spell choices — none of which a step held, so
   * undoing a Clear gave back a creature with its drawing and without its rig. That was survivable while
   * Clear closed the guide; it stays open now, and "Start fresh" in the guide's own question is a
   * Clear one press from Undo (live playtest on build 177d306, 22 Dec 2026). Only Clear's step
   * carries it: every other step leaves `rig` out and is restored exactly as before.
   */
  /**
   * ⚠️ AND WHERE THE MINION GUIDE WAS, because Clear moves the guide as well as the picture. With
   * the guide or its question up, Clear sends it to "Draw the body" — and that step is finished
   * the moment its layer has a stroke on it (the watcher beside petStep). So one Undo after "Start
   * fresh" brought the drawing back UNDER a guide still waiting for a body, and the guide took it:
   * the layer named "body", the guide on its parts, Save offering the picture's own name, and the
   * Redo list emptied by the naming. That is the takeover the question exists to prevent, one
   * press after answering it, behind the very line that says Undo brings the drawing back (found
   * reading the change, 23 Dec 2026). So the step also holds what the guide was doing with the
   * picture it took, and restore puts the two back together — see there for the three cases.
   */
  type GuideAt = { step: PetStep | null; ask: boolean }
  type Rig = {
    name: string
    /** where the sync's renames had got to then, because it may have renamed this one since */
    named: number
    fps: number
    hits: Record<string, string>
    acts: Record<string, string>
    poses: Record<string, string>
    spells: Record<string, string>
    guide: GuideAt
  }
  type Step = { label: string; strokes: Stroke[]; names: string[]; bg: string | null; rig?: Rig }
  const [past, setPast] = useState<Step[]>([])
  const [future, setFuture] = useState<Step[]>([])
  /* read by mark() and by undo/redo, which run from handlers rather than from a render */
  const strokesNow = useRef<Stroke[]>(strokes)
  strokesNow.current = strokes
  const HISTORY = 40

  /**
   * Record where we are, before changing it.
   *
   * ⚠️ CALLED AT EVERY PLACE THAT USED TO CLEAR THE REDO LIST, which is what makes the
   * coverage complete rather than hopeful: every mutation already had to say "and now redo is
   * meaningless", so every mutation already had a line to replace.
   */
  /* ⚠️ AND THE LAYER NAMES. They were outside the history while they were decoration; they
     are the rig a pet is read from now (see pets/rig.ts), so losing one to a mis-tap is work
     lost. Twelve short strings is nothing next to the stroke array beside it. */
  const namesNow = useRef<string[]>([])
  /* read by mark() and by undo/redo, which run from handlers rather than from a render */
  const bgNow = useRef<string | null>(null)
  /* read by Clear's mark and by undo/redo of it — see Rig. Written further down, beside petAsk,
     once the last of the states it reads has been declared. It is also how wipe knows whether the
     guide is up: wipe is one callback for the life of the room (the party's clear handler holds
     the first render's copy), so it can read a ref and not a render's `petStep`. */
  const rigNow = useRef<Rig>({
    name: '',
    named: 0,
    fps: 8,
    hits: {},
    acts: {},
    poses: {},
    spells: {},
    guide: { step: null, ask: false },
  })
  const markAs = useCallback((label: string, snap: Stroke[], rig?: Rig) => {
    setPast((p) => [
      ...p.slice(-(HISTORY - 1)),
      {
        label,
        strokes: snap,
        names: namesNow.current,
        bg: bgNow.current,
        ...(rig ? { rig } : null),
      },
    ])
    setFuture([])
    /* ⚠️ and the reel as it was — see stampReel. Read here and not inside the updater: that runs
       later, and by then the ref can already hold the reel this step is changing it to */
    const reel = reelNow.current
    setPast((p) => stampReel(p as Kept[], reel))
  }, [])
  const mark = useCallback((label: string) => markAs(label, strokesNow.current), [markAs])
  /**
   * ⚠️ LAYERS AND FRAMES ARE ONE FEATURE HERE, because they are one field each on a stroke.
   * A layer decides what is drawn OVER what, a frame decides WHEN — everything else about the
   * room, every tool, undo, the party feed, is untouched by both. See Stroke.l and Stroke.f.
   */
  const [layer, setLayer] = useState(0)
  const [hidden, setHidden] = useState<number[]>(() => paintSession.restore()?.hidden ?? [])
  const [layerNames, setLayerNames] = useState<string[]>(arrived?.names ?? [])
  namesNow.current = layerNames
  bgNow.current = bg
  /**
   * Which layers are guides, how long each frame stays up, and how far the reel runs.
   *
   * ⚠️ A GUIDE LAYER'S STROKES ARE IN `strokes` LIKE EVERY OTHER, and only here. Everything the room
   * does to a stroke — select, move, undo, recolour — it does to a guide's without being told. What
   * LEAVES the room is `split`, where the guide is held apart and nothing that draws a picture can
   * reach it: see drawingRef, which is made from it, and guides.ts.
   */
  const [guides, setGuides] = useState<number[]>(arrived?.guides ?? [])
  const [holds, setHolds] = useState<Record<string, number>>(
    () => paintSession.restore()?.holds ?? {},
  )
  /**
   * How many frames the reel ran to when a blank one was last put on the end of it.
   *
   * ⚠️ THE ONLY PLACE A BLANK LAST FRAME EXISTS. A frame is a number on a stroke, so one with no
   * strokes is nothing at all — and without this, stepping back from it to look at the frame before
   * made it disappear. It is not saved, and it goes when Frames closes.
   */
  const [reelEnd, setReelEnd] = useState(0)
  /* which layer and which frame each number is, for undo to find them by — see history.ts. A page
     that is replaced gets new ones, everywhere one is: nothing on it is anything a step knows. */
  const [ids, setIds] = useState(freshIds)
  /* a step with the reel stamped on it — see markAs and restore */
  type Kept = Step & { reel?: Reel }
  /* read by markAs and by undo/redo; written further down, once the poses it reads are declared */
  const reelNow = useRef<Reel>({ holds, guides, poses: {} })
  const split = useMemo(
    () => splitGuides({ strokes, names: layerNames, guides }),
    [strokes, layerNames, guides],
  )
  /**
   * ⚠️ NULL MEANS "NOT ANIMATING", and that is the default so the room stays a paint
   * program until you ask for more. A stroke drawn while this is null gets no frame at all,
   * which is what makes it show on every frame if you start animating later — the drawing you
   * already had becomes the background of the animation rather than being stranded on frame 0.
   */
  const [frame, setFrame] = useState<number | null>(null)
  /* how many frames show through each way — see onion.ts */
  const [before, setBefore] = useState(2)
  const [after, setAfter] = useState(1)
  /* what the board looks like with no paper on it, so the ghosts can be coloured to stand out */
  const [board, setBoard] = useState('#ffffff')
  const [playing, setPlaying] = useState(false)
  /* ⚠️ the picture's rate, not the room's — see PaintSession.fps */
  const [fps, setFps] = useState(() => paintSession.restore()?.fps ?? 8)

  /**
   * ⚠️ SELECTING IS NOT A TOOL, and deliberately not in the TOOLS list.
   *
   * Every entry in TOOLS is a kind of STROKE — it is validated against that list on the way in
   * and written into saved files — so putting "select" beside brush and eraser would have added
   * a stroke type that can never be drawn, to a format that travels to other people's machines.
   * It is a mode the room is in, which is what it actually is.
   */
  const [selecting, setSelecting] = useState(false)
  const [sel, setSel] = useState<number[]>([])
  const [clip, setClip] = useState<Stroke[]>([])
  /** the rectangle being dragged, and the move in progress — refs, they change per pointer event */
  const band = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  /* `from` is the picture as the drag began — one array reference, see the history note */
  const shove = useRef<{ x: number; y: number; from: Stroke[] } | null>(null)
  const markRef = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const selRef = useRef<number[]>([])

  const [tool, setTool] = useState<Tool>(() => LAST?.tool ?? 'brush')
  const [belt, setBelt] = useState<Tool[]>(readBelt)
  /**
   * What kind of hit each part throws, when it has been asked.
   *
   * ⚠️ KEYED BY PART WORD, NOT BY LAYER. attacksOf builds one attack per KIND — the biggest
   * part of that kind wins — so two layers both called "arm" are one move, and a map keyed by
   * layer would be two answers to a question that has one. It also survives renaming a layer from
   * "arm" to "arm 2", which a layer index would not.
   */
  const [hits, setHits] = useState<Record<string, string>>(() => paintSession.restore()?.hits ?? {})
  /* ⚠️ WHAT A LAYER IS, when that is not what it is called — see Drawing.acts. Absent means the
     name decides, which is what keeps every creature made before today exactly as it was. */
  const [acts, setActs] = useState<Record<string, string>>(() => paintSession.restore()?.acts ?? {})
  /* ⚠️ WHICH FRAME IS A POSE OF WHAT — see Drawing.poses. Absent means the frame is part of the
     animation, which is what every frame anybody has ever drawn already is. */
  const [poses, setPoses] = useState<Record<string, string>>(
    () => paintSession.restore()?.poses ?? {},
  )
  /* ⚠️ WHICH CAST EACH SPELL LAYER IS FOR — see Drawing.spells. Absent means the drawing decides,
     which is what it did for every creature made before the choice existed. */
  const [spells, setSpells] = useState<Record<string, string>>(
    () => paintSession.restore()?.spells ?? {},
  )
  /* ⚠️ which of the nine the park-scale field is showing: a swing picked above, or null for the
     cast its own picker chose. One field, two pickers, no third row of buttons. */
  const [shownSwing, setShownSwing] = useState<Attack | null>(null)
  /* ⚠️ the field either plays a move AT you or hands it over — see TryField */
  const [trying, setTrying] = useState(false)
  /**
   * When each tool was last picked, as a counter rather than a clock.
   *
   * ⚠️ A REF, BECAUSE NOTHING RENDERS FROM IT. It only decides which slot a new tool takes,
   * which is a question asked at the moment of picking one — keeping it in state would redraw the
   * whole room to record a fact nobody can see.
   */
  const toolUsed = useRef<Record<string, number>>({})
  const toolTick = useRef(0)
  const [colour, setColour] = useState(() => LAST?.colour ?? '#22c55e')
  /* folded away by default — see the note where it is rendered */
  const [paperOpen, setPaperOpen] = useState(false)
  /* only read on narrow screens, where the brush row becomes a menu */
  const [toolsOpen, setToolsOpen] = useState(false)
  /* the shade pad, folded — see the note where it is rendered */
  const [colourOpen, setColourOpen] = useState(false)
  /* symmetry and echo, folded — set once per picture, twelve buttons wide */
  const [fxOpen, setFxOpen] = useState(false)
  /* everything above the paper, folded away — see the note by the button */
  const [toolsHidden, setToolsHidden] = useState(false)
  /**
   * Watching the picture draw itself.
   *
   * ⚠️ IT COSTS NOTHING TO STORE, and that is not a happy accident — it is what the format has
   * been for since the beginning. A drawing here is an ORDERED LIST OF STROKES, not an image, so
   * the recording of how it was made is the file. Replaying is reading the list you already have,
   * in the order it is already in. No second format, nothing extra saved, nothing to keep in step,
   * and it works on anything in the gallery the moment you open it.
   *
   * ⚠️ A COUNT, NOT A CLOCK. The state is how many strokes are showing; the speed only decides
   * how fast that number climbs. Which means scrubbing, pausing and finishing early are all just
   * setting a number, and a replay can never drift out of step with the picture.
   */
  const [replayAt, setReplayAt] = useState<number | null>(null)
  const [replaySpeed, setReplaySpeed] = useState(12)
  /* repaint reads it from a ref, because the timer below drives it far faster than a render */
  const replayRef = useRef<number | null>(null)
  replayRef.current = replayAt
  /**
   * The paper's shape, as width over height — or free, meaning whatever the window leaves.
   *
   * ⚠️ FREE IS WHAT IT ALWAYS DID, and it is the reason art came out a shape nobody chose. The
   * board fills the width and takes a clamped height, so its aspect is a leftover: whatever is
   * beside the controls, on whatever screen, after they wrap. On a phone that is tall and narrow,
   * and the drawing saved with that shape because the shape IS the document. Picking one makes
   * the paper a decision instead of a consequence.
   */
  const [shape, setShape] = useState(() => {
    try {
      return localStorage.getItem('paint_shape_v1') ?? 'free'
    } catch {
      return 'free'
    }
  })
  /** the board's real pixel size, so the shape you are drawing on is never a guess */
  const [dims, setDims] = useState({ w: 0, h: 0 })
  /**
   * The shape a FREE page settled on, once there was something on it.
   *
   * ⚠️ A PICTURE CANNOT KEEP CHANGING SHAPE UNDER ITS OWN STROKES. Points are stored 0–1
   * against the paper, so the paper's aspect IS the drawing's proportions — and on Free the board
   * simply filled whatever space the furniture left it. Measured at 1400x820: pressing ⌈ Tools took
   * the board from 1.768 to 2.102, which stretches everything already drawn 19% sideways, and
   * dragging the window edge did the same thing continuously. Reported as the paint tripping him
   * out, and as not being able to tell what was real.
   *
   * ⚠️ SO FREE MEANS "YOU HAVE NOT CHOSEN YET", NOT "IT FOLLOWS THE FURNITURE". The moment a
   * stroke lands, the shape the room had is the shape the picture has, and from then on the board
   * scales rather than stretches. Choosing a real shape still wins, and clearing hands the choice
   * back. (The Tools button stopped moving the board on 25 Dec 2026: see PAPER THAT STAYS PUT in
   * index.css. The window edge and the text size still do.)
   */
  const [freeAr, setFreeAr] = useState<number | null>(() => paintSession.restore()?.ratio ?? null)
  /**
   * What this picture is called, if it has been called anything.
   *
   * ⚠️ BOTH STORES REPLACE BY NAME, and the room was asking for the name from scratch every
   * time. Keeping a drawing under the name it already had updates it; under any other name it
   * makes a second one — so a blank prompt turns every edit into a duplicate unless you happen to
   * remember the old name and type it exactly. Worst on the minion room's Edit, which exists to
   * open something you already keep.
   */
  const [docName, setDocName] = useState<string>(() => paintSession.restore()?.name ?? '')
  const chosenAr = PAPER_SHAPES.find(([id]) => id === shape)?.[2] || 0
  /* a shape you picked beats one the page settled into, and either beats the furniture */
  const shapeAr = chosenAr || freeAr || 0
  /**
   * ⚠️ ALWAYS FULL AT THE START, and deliberately not restored from the last session.
   *
   * Every other brush setting is worth remembering — the tool, the colour, the width are all
   * things you were in the middle of. Opacity is not like them: it is turned down for one
   * particular effect and then it is done, and coming back a day later to paint that is quietly
   * see-through is confusing in a way that a remembered brush width never is. The value still
   * goes into a saved kit, where it was chosen on purpose.
   */
  const [alpha, setAlpha] = useState(1)
  const [width, setWidth] = useState(() => LAST?.width ?? 0.008)
  /**
   * Kaleidoscope segments and trailing copies for strokes drawn from now on — see Stroke.k and .e.
   *
   * ⚠️ THESE TWO DELIBERATELY DO NOT COME BACK WITH THE REST OF THE KIT, and the rest of the kit
   * is right to. A tool, a colour, a width and an opacity are what you draw WITH; symmetry and
   * echo are a mode the room is IN, and they multiply every mark you make. Arriving in a mode you
   * did not switch on this session — behind a folded button, signalled by a badge the size of two
   * characters — is a room that has started drawing for you. Watched happening to somebody making
   * their first minion: every stroke came out six times and it took a while to work out why, and
   * turning the one they found off left the other one on.
   *
   * ⚠️ STILL SAVED, so a NAMED kit keeps them: a setup you deliberately gave a name to is a
   * different thing from whatever the room happened to be doing when you last closed the tab.
   */
  const [symmetry, setSymmetry] = useState(0)
  const [echo, setEcho] = useState(0)
  /* ⚠️ Stored on CHANGE, not on leaving: a tab closed or crashed never gets an unload handler,
     and losing the setup in exactly the case where you were interrupted is the worst of both. */
  useEffect(() => {
    saveLastKit({ tool, colour, alpha, width, symmetry, echo })
  }, [tool, colour, alpha, width, symmetry, echo])

  const live = useRef<Stroke | null>(null)
  /**
   * Whether the map maker is open instead of the paper.
   *
   * ⚠️ IT LIVES HERE NOW, WHERE THE DRAWINGS ARE. It was in the park, beside the picker
   * that chooses where to walk — which is where the WANT turns up, but not where the material
   * is. Every stamp is a picture out of this room's own gallery, so the maker belongs next to
   * the thing that makes them. Asked for directly.
   *
   * ⚠️ AND IT REPLACES THE BOARD RATHER THAN SITTING UNDER IT, for the reason the park
   * learned: two big fields stacked is a room asking which one you meant.
   */
  const [making, setMaking] = useState(false)
  /**
   * The kept picture the map maker should open holding, by id — "Stamp it on a map", the door a
   * clean Keep offers (see stampNext, and the note on doors in handoff.ts).
   *
   * ⚠️ FOR ONE OPENING. The maker is mounted fresh each time and reads this once, so left set it
   * would choose the same picture the next time somebody pressed 🗺 Make a map for a different
   * reason. It is forgotten as soon as the maker is closed, here rather than in the close button,
   * so every way of closing it — that button, or an errand to make a minion — forgets it the same.
   */
  const [stampFirst, setStampFirst] = useState<string | null>(null)
  if (!making && stampFirst) setStampFirst(null)
  /**
   * Pressing that door, wherever it is drawn — in the gallery menu the Keep opened, or in the
   * note (see StampDoor).
   *
   * ⚠️ THE MAP MAKER TAKES THE ROOM, so the gallery is put away first — a menu left hanging over
   * a room that has changed under it — and the note goes with the press: "Kept" has been read by
   * whoever pressed its door. The picture is named by its id, never by "the newest": a picture
   * kept in another window in between is newer, and is not the one this door was about.
   */
  const openStamp = (id: string) => {
    setGalleryOpen(false)
    setStampFirst(id)
    setMaking(true)
    setNote(null)
  }
  /**
   * The picture the morph studio is showing, or null while it is closed.
   *
   * ⚠️ A COPY TAKEN WHEN IT OPENS, and the studio takes the room over like the map maker does —
   * the board and the tools step aside, so nothing here can change under it. The studio still
   * changes nothing itself: the one thing it can do to this drawing is ask the room for a bake,
   * which is one press and one Undo (see `bake`, and OPEN-DECISIONS §40 and §60).
   */
  const [morphing, setMorphing] = useState<Drawing | null>(null)
  const morphOpener = useRef<HTMLButtonElement>(null)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const galleryAnchor = useRef<HTMLSpanElement>(null)
  /**
   * The picture the download panel is pointed at — the board, or one out of the gallery.
   *
   * ⚠️ A DRAWING, NOT A FLAG, so one panel serves both. The board and a kept picture are the same
   * kind of thing and the panel only ever needed one of them; a boolean plus "which gallery item"
   * would be two states that can disagree about what is being saved.
   */
  const [saving, setSaving] = useState<Drawing | null>(null)
  const saved = useSyncExternalStore(subscribeGallery, gallery, gallery)
  useMenuRoom(galleryOpen, galleryAnchor, '.paint-gallery', saved.length, '.paint-savebar')
  /* which of them the account does not have — written by the sync, read here (library/notKept.ts) */
  const offAccount = useSyncExternalStore(subscribeNotKept, notKept, notKept)
  /**
   * ⚠️ SIGNED OUT, ONLY "TOO BIG". The lines are kept through a sign-out (notKept.ts noteAccount),
   * and the line under the paper then says signing in carries what you keep to your account —
   * which a picture too big for any account is the exception to, so it is named. "Your account
   * is full" or "paused" is about an account nobody here is signed in as; it comes back if that
   * account signs in again.
   */
  const artOff = useMemo(() => {
    const here = new Set(saved.map((a) => slotKey('art', a.name)))
    return offAccount.filter(
      (i) =>
        i.kind === 'art' &&
        here.has(slotKey('art', i.name)) &&
        (viewer.authed || i.why === 'too-big'),
    )
  }, [offAccount, saved, viewer.authed])
  const artOffLine = notKeptLine(artOff)
  const call = useVoiceSession()
  const party = useSyncExternalStore(drawParty.subscribe, drawParty.getState, drawParty.getState)
  const [note, setNote] = useState<Note | null>(null)

  /**
   * Somebody else's stroke.
   *
   * ⚠️ It goes into the SAME list as your own, so it is undoable, savable and part of the
   * picture exactly like anything you drew. Keeping other people's marks in a separate layer
   * would mean two pictures that only look like one, and a save that quietly dropped half of what
   * is on screen.
   */
  /**
   * Start again: no strokes, no selection, nothing to redo — and plain paper.
   *
   * ⚠️ THE PAPER IS PART OF THE PICTURE. Clearing used to empty the strokes and leave whatever
   * colour you had painted the background, so "clear the whole picture" handed you a picture
   * that was still visibly the old one. If the paper is not a mark, it is not a mark you can
   * take back either — which is precisely why bg travels over drawParty as its own message.
   */
  const wipe = useCallback(() => {
    /* with the rig, so Undo brings back the creature and not only its drawing, and the guide to
       where it was with that creature — see Rig and GuideAt */
    const rig = rigNow.current
    markAs('clearing the picture', strokesNow.current, rig)
    setSel([])
    setStrokes([])
    setBg(null)
    /**
     * ⚠️ THE LAYERS GO TOO, and they did not. layerCount reads the NAME list as well as the
     * strokes, so clearing only the strokes left an empty picture still carrying however many
     * named layers it had — reported as "clearing the image doesn't clear the parts layers". The
     * pet panel went on describing a creature that was no longer there, and the next thing drawn
     * landed on somebody else's part.
     */
    setLayerNames([])
    setHidden([])
    /* and what was said about layers and frames that are gone: a guide mark left on layer 2 would
       take the next thing drawn there out of the picture, and a frame's name left behind would make
       a pose of whatever is drawn on that frame next, as its hold would hold it */
    setGuides([])
    setHolds({})
    setPoses({})
    setReelEnd(0)
    const blank = freshIds()
    setIds(blank)
    /* now rather than at the next render — see `landed`: what a friend says next is about this page */
    const bare = { strokes: [], names: [], hidden: [], layer: 0, guides: [], ids: blank }
    stackRef.current = { ...stackRef.current, ...bare, holds: {}, poses: {} }
    setLayer(0)
    /* an empty page has no proportions to protect — see freeAr — and is nothing's edit */
    setFreeAr(null)
    setDocName('')
    setHits({})
    setFps(8)
    /**
     * ⚠️ THE GUIDE GOES BACK TO ITS FIRST STEP, AND IT USED TO CLOSE. The note here said "the
     * guide was walking you through parts that no longer exist", which is right about the parts
     * and was the wrong conclusion about the guide: somebody who clears the page in the middle of
     * making a minion is starting the minion again, not leaving, and closing it took the pinned
     * Save bar with it and left them looking for the button that opens it (live playtest on build
     * 177d306, 22 Dec 2026). Layer 0 because the lines above have just made that the only layer.
     *
     * ⚠️ AND WHAT IT WAS HOLDING ABOUT THE OLD CREATURE GOES WITH THE PARTS. "Acts like" and the
     * spell choice are keyed by layer NUMBER, so left behind they would land on whatever the next
     * creature draws in the same slots; the field it was walking in and the swing it was being shown
     * belong to a creature that is gone. Undo puts both maps back with the drawing (see Rig).
     *
     * ⚠️ THE QUESTION COUNTS AS THE GUIDE. Clearing while "Keep drawing / Start fresh" is up has
     * answered it, and Start fresh is this function — so both land on step 1 here.
     *
     * ⚠️ AND THE ROOM IS MADE READY TO DRAW A BODY, the way openGuide makes it. "Draw the body" is
     * an instruction, and it was being given to a room that could not follow it: still on frame 3
     * of the creature that had just gone, so the body went onto one frame in three and the guide
     * went on to play "your 3 frames"; or with ⬚ Select on, where a drag across the paper draws a
     * box and no body; or holding Text or Fill, which cannot make one. Only "Start fresh" got this
     * right, by calling openGuide afterwards, while the note on clearPage said the two were one
     * path. They are now: it is done here, with setters only, because a friend's Clear arrives
     * through this same function and has no render of its own to read `frame` or `tool` from.
     * Nothing is sent to the room about the reel — a Clear that came off the wire must not go back
     * out, and after a Clear there is no frame left for anybody to be shown.
     *
     * With the guide closed nothing in this block runs, so acts and spells stay where they are,
     * which is the owner's call and not this change. The poses are not in here: they are names for
     * frames, and go with the frames whichever it is.
     */
    if (rig.guide.step || rig.guide.ask) {
      setActs({})
      setSpells({})
      setShownSwing(null)
      setTrying(false)
      setSelecting(false)
      /* as goFrame does before it moves the reel. Nothing reads `playing` while there is no frame,
         so nothing on screen changes with this line and no test can pin it; it is here so the
         flag is not left standing for the next way into Frames to find. */
      setPlaying(false)
      setFrame(null)
      setTool((t) => (t === 'text' || t === 'fill' ? 'brush' : t))
      setPetAsk(false)
      setPetStep({ phase: 'body', layer: 0 })
    }
    /* nothing to come back to — carrying the cleared picture forward would be the bug */
    paintSession.forget()
  }, [markAs])

  /**
   * ⚠️ Kept on CHANGE, not on unmount. A cleanup that saves runs after React has already decided
   * to tear the tree down, and in StrictMode it runs on a mount nobody asked for — writing state
   * at teardown is how you save the wrong thing or nothing at all. Committed strokes change a
   * few times a minute, so this is cheap.
   */
  useEffect(() => {
    paintSession.keep({
      strokes: split.strokes,
      bg,
      hidden,
      layerNames: split.layers ?? [],
      ratio: shapeAr || undefined,
      name: docName || undefined,
      fps,
      hits: Object.keys(hits).length ? hits : undefined,
      acts: Object.keys(acts).length ? acts : undefined,
      poses: Object.keys(poses).length ? poses : undefined,
      spells: Object.keys(spells).length ? spells : undefined,
      holds: Object.keys(holds).length ? holds : undefined,
      guide: split.guide,
    })
  }, [split, bg, hidden, shapeAr, docName, fps, hits, acts, poses, spells, holds])

  /**
   * ⚠️ PINNED ON THE FIRST STROKE, not on every render. Before there is anything on the page
   * there is nothing to distort, so Free is free; after there is, the shape is part of what has
   * been made. Reading it from the measured board rather than from a constant means the page you
   * started on is the page you keep.
   */
  useEffect(() => {
    if (chosenAr || freeAr !== null) return
    if (!strokes.length || dims.w < 2 || dims.h < 2) return
    setFreeAr(dims.w / dims.h)
  }, [strokes.length, chosenAr, freeAr, dims.w, dims.h])

  useEffect(() => drawParty.start(), [])
  useEffect(() => {
    drawParty.setHandler((s) => {
      /* ⚠️ in its place when it is here already, and never twice. A page put back over this one can have
         lost the names of your lines, and its Undo then says every one of them again */
      const put = (list: Stroke[]) =>
        s.id && list.some((k) => k.id === s.id)
          ? list.map((k) => (k.id === s.id ? s : k))
          : [...list, s]
      landed({ strokes: put(stackRef.current.strokes) })
      setStrokes(put)
    })
    /* ⚠️ by name, not by position: their array is not ours and never was */
    drawParty.setUndoHandler((id) => {
      setSel([])
      landed({ strokes: stackRef.current.strokes.filter((k) => k.id !== id) })
      setStrokes((prev) => prev.filter((k) => k.id !== id))
      /* and out of your steps, or your own Undo would be what put it on again */
      setPast((p) => p.map((s) => takenBack(s, id)))
      setFuture((p) => p.map((s) => takenBack(s, id)))
    })
    drawParty.setPaperHandler((c) => setBg(c))
    drawParty.setClearHandler(() => wipe())
    /**
     * ⚠️ THROUGH readDrawing, which is the same door a stranger's gallery file comes
     * through. This is a whole picture handed over by a peer and it ends up in canvas calls and
     * possibly on somebody's profile, so it gets a file's validation rather than a friend's
     * benefit of the doubt: known tools, hex colours, clamped numbers, bounded point counts.
     */
    /* ⚠️ The same transform the press runs, applied to this side's own stack — see
       applyLayerOp. `false` because a change that came off the wire must not be sent back out;
       two people echoing each other's reorders is a loop that ends with the layers somewhere
       neither of them asked for. */
    drawParty.setLayerHandler((op) => runLayerOp(op, false))
    /* ⚠️ Stops your playback, deliberately. Somebody stepped to a frame to look at it, and
       arriving there while your own preview keeps rolling means you never see what they meant. */
    drawParty.setReelHandler(({ frame: f, fps: n }) => {
      setPlaying(false)
      setFrame(f)
      /* closed from their side is closed: the same as goFrame does for a press here */
      if (f === null) setReelEnd(0)
      setFps(n)
    })
    drawParty.setPictureHandler(({ packed, ids, hidden: theirHidden, since, framed, speed }) => {
      const d = readDrawing(packed)
      if (!d) return
      /* ⚠️ Only onto a page with nothing of yours on it, checked again HERE and not only where we
         asked. The ask and the answer are seconds apart and you may well have started drawing in
         between — and the rule is that joining never destroys your own work. Lines a friend finished
         in that time are not yours (`since`), and the picture goes under them.

         ⚠️ Read from the ref, not inside a setStrokes updater. An updater has to be pure:
         React is free to run it twice, and the setters this needs alongside it would then fire
         twice for one message. And from stackRef, which a friend's line is in the moment it lands
         and not a render later.

         ⚠️ AND IT ASKS THE PAGE, NOT THE PICTURE. A page with only a guide sketch on it is an
         empty DRAWING, so asking drawingRef would call it blank and put a friend's picture over
         the sketch somebody had just made to draw it from. */
      const there = stackRef.current.strokes
      if (there.some((k) => !k.id || !since.has(k.id))) return
      setBg(d.bg)
      setSel([])
      const page = joinGuides(d)
      setLayerNames(page.names)
      setGuides(page.guides)
      setHolds(d.holds ?? {})
      setReelEnd(0)
      /* ⚠️ with its speed, its frames' names and its moves, as openArt has them. Without the speed, the
         first press of Frames here set everybody's back to 8 */
      const fps = speed ?? d.fps
      if (fps) setFps(fps)
      setPoses(d.poses ?? {})
      setHits(d.hits ?? {})
      setActs(d.acts ?? {})
      setSpells(d.spells ?? {})
      /* ⚠️ never on a layer this page has not got: the next line would make it, for both of you. Nor on
         one that is switched off or a guide, when there is another: what you drew on the first was on
         neither screen, and on the second it was left out of what either of you kept */
      const top = layerCount({ strokes: page.strokes, layers: page.names } as Drawing) - 1
      const was = Math.max(0, Math.min(stackRef.current.layer, top))
      const far = (l: number) => Math.abs(l - was)
      const on =
        Array.from({ length: top + 1 }, (_, l) => l)
          .filter((l) => !theirHidden.includes(l) && !page.guides.includes(l))
          .sort((a, b) => far(a) - far(b))[0] ?? was
      setLayer(on)
      /* and a line you are half way through, which has had its layer and its frame since it was begun */
      if (live.current) {
        live.current.l = on
        if (!framed && live.current.f !== undefined) live.current.f = 0
      }
      /* ⚠️ A GUIDE WAITING FOR A BODY WOULD TAKE THEIRS FOR IT, and call it that on their page too. So it
         asks, as it does of a picture that is on the page before the guide is: see petAsk. And of a page
         with only a sketch of theirs on it, which that does not. Nothing is asked about a page with nothing
         drawn on it: the body is still to come */
      if (rigNow.current.guide.step && !page.strokes.length && !there.length) {
        setPetStep({ phase: 'body', layer: on })
      } else if (rigNow.current.guide.step) {
        askTakesFocus.current = !!guideRef.current?.contains(document.activeElement)
        setPetStep(null)
        setPetAsk(true)
      }
      const fresh = freshIds()
      setIds(fresh)
      /* ⚠️ and at its beginning — see the same line in openArt. Not when you or a friend has said which
         frame to be on, which is where everybody is who was there to hear it */
      if (!framed) setFrame((f) => (f === null ? null : 0))
      // which layers are switched off is part of the shared view, not of the saved picture
      setHidden(theirHidden)
      /* the names let a later "take back the one I called this" find the right stroke — see the
         rename in draw.ts. A stroke with no name simply cannot be undone from afar. They come in
         the order joinGuides puts a page in, which is the order they were sent in below. */
      const list = [
        ...page.strokes.map((k, i) => (ids[i] ? { ...k, id: ids[i] } : k)),
        ...there.filter((k) => !ids.includes(k.id)),
      ]
      setStrokes(list)
      const { names, guides } = page
      landed({
        strokes: list,
        names,
        guides,
        layer: on,
        holds: d.holds ?? {},
        poses: d.poses ?? {},
        hidden: theirHidden,
        ids: fresh,
      })
      /* ⚠️ AND NO STEP IS FILED, because it is not something you did: one press of Undo by somebody who
         had drawn nothing emptied their page. What you did before it is still yours to put back, and
         goes onto this page: see ontoTheirs. Clear's step gives up its rig, which is keyed by the
         numbers of layers that are theirs now. */
      const now = stackRef.current
      /* one name for a line however many steps it is in */
      const given = new Map<Stroke, Stroke>()
      const named = (k: Stroke) => {
        if (k.id) return k
        const as = given.get(k) ?? { ...k, id: drawParty.mark() }
        given.set(k, as)
        return as
      }
      const onto = (steps: Step[]) =>
        ontoTheirs(steps as Kept[], now, named).map((s) => ({ ...s, bg: d.bg, rig: undefined }))
      setPast(onto)
      setFuture(onto)
    })
    /* null while your own page is blank: "I have nothing" and "I have an empty page" are the
       same answer, and it keeps two blank arrivals from sending each other nothing at length */
    drawParty.setPictureSource(() => {
      const d = drawingRef.current
      const { strokes: all, names, guides = [] } = stackRef.current
      if (!all.length && !d.bg && !guides.length && names.length < 2 && !names[0]) return null
      /* ⚠️ with the guide layers, and marked as guides: a friend drawing with you sees your sketch,
         and their copy leaves it out of what they save exactly as yours does */
      const sent = [...d.strokes, ...(d.guide?.strokes ?? [])]
      return {
        /* ⚠️ the speed again, because a page with nothing on a frame yet is packed without it */
        packed: { ...packKept(d), fp: d.fps },
        ids: sent.map((k) => k.id),
        /* ⚠️ from the ref: this is the first render's function for as long as the room is open */
        hidden: stackRef.current.hidden,
        bg: d.bg,
      }
    })
    return () => {
      drawParty.setHandler(null)
      drawParty.setUndoHandler(null)
      drawParty.setPaperHandler(null)
      drawParty.setClearHandler(null)
      drawParty.setPictureHandler(null)
      drawParty.setPictureSource(null)
      drawParty.setLayerHandler(null)
      drawParty.setReelHandler(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => () => drawParty.setOn(false), [])
  /* ⚠️ re-applied on arrival, for the same reason as the instrument room: leaving turns sharing
     off, so a preference that was only read once would stop being true the moment you wandered */
  useEffect(() => {
    const apply = () => drawParty.setOn(together.getState().on)
    apply()
    return together.subscribe(apply)
  }, [])

  /**
   * ⚠️ A CLICK ANYWHERE ELSE CLOSES THEM. A popover you can only shut by finding the button that
   * opened it is a popover that is open by accident most of the time — and with three of them
   * (paper, the mix pad, effects) they end up stacked over each other and over the paper.
   *
   * `pointerdown`, not click: it has to close before the canvas starts a stroke underneath, or
   * the first press after finishing with a colour is spent dismissing something.
   */
  useEffect(() => {
    if (!paperOpen && !colourOpen && !fxOpen) return
    const away = (e: PointerEvent) => {
      const t = e.target
      /* and a question asked over the room is not somewhere else in it (ui/ask.tsx) */
      if (t instanceof Element && t.closest('.paint-fold, .ask-scrim')) return
      setPaperOpen(false)
      setColourOpen(false)
      setFxOpen(false)
    }
    /* capture, so it runs before the board's own pointerdown handler */
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [paperOpen, colourOpen, fxOpen])

  /**
   * ⚠️ FULLSCREEN STARTS WITH THE TOOLS AWAY, because that is what going fullscreen was for.
   * Arriving at a wall of controls on a bigger screen is the thing that made it feel pointless.
   * Leaving puts them back, so the ordinary page is never mysteriously bare — and the button is
   * still there in both states, so this is a starting position rather than a rule.
   */
  /**
   * ⚠️ AND A CLASS BESIDE THE PSEUDO-CLASS. The fullscreen layout is styled off `:fullscreen`,
   * which is correct and which nothing outside a real fullscreen session can produce — including
   * every way of checking the layout short of a person pressing the button and looking. A class
   * carrying the same fact makes the rules reachable, which is the difference between a layout
   * that was tested and one that was reasoned about. It is set from the same event, so the two
   * can never disagree about whether we are fullscreen.
   */
  const [isFull, setIsFull] = useState(false)
  useEffect(() => {
    const onFull = () => {
      const on = !!document.fullscreenElement
      /**
       * ⚠️ FULLSCREEN NO LONGER TAKES THE TOOLS AWAY. Hiding them was right when the only
       * place they could go was above the paper, where they were the thing making fullscreen worth
       * pressing. It stopped being right the moment they could sit beside it: what hiding them
       * actually did was leave you full-screen with no brush, no colour and no layer names, which
       * is every single thing you need to make a pet — reported as not being able to draw one in
       * there. The ⌃ Tools button still gives bare paper for anybody who wants it, and now that
       * is a choice rather than what fullscreen means.
       */
      setIsFull(on)
    }
    document.addEventListener('fullscreenchange', onFull)
    return () => document.removeEventListener('fullscreenchange', onFull)
  }, [])

  const toggleFull = () => {
    const el = wrap.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void el.requestFullscreen?.().catch(() => {})
  }

  /**
   * The drawing, as it would be saved.
   *
   * ⚠️ `strokes` HERE LEAVES THE GUIDE LAYERS OUT, and that is the whole safety of them. Every
   * picture, GIF, minion and preview in the room is made from this, so a new one that never heard of
   * guides cannot publish somebody's tracing lines. What the room itself counts and points at by
   * position — a selection, the next layer's number, whether the page is blank — asks pageRef.
   */
  const drawingRef = useRef<Drawing>({
    v: 1,
    name: 'Untitled',
    ratio: 1.5,
    bg: null,
    strokes: [],
  })
  drawingRef.current = {
    v: 1,
    name: docName || 'Untitled',
    ratio: size.current.h ? size.current.w / size.current.h : 1.5,
    bg,
    layers: split.layers,
    fps,
    hits: Object.keys(hits).length ? hits : undefined,
    acts: Object.keys(acts).length ? acts : undefined,
    poses: Object.keys(poses).length ? poses : undefined,
    spells: Object.keys(spells).length ? spells : undefined,
    holds: Object.keys(holds).length ? holds : undefined,
    guide: split.guide,
    strokes: split.strokes,
  }
  /** the same page with every stroke on it, guide layers and all — see drawingRef */
  const pageRef = useRef<Drawing>(drawingRef.current)
  pageRef.current = {
    ...drawingRef.current,
    layers: layerNames.length ? layerNames : undefined,
    guide: undefined,
    strokes,
  }
  reelNow.current = { holds, guides, poses, ids }

  /**
   * The stack as it is right now.
   *
   * ⚠️ A REF, for the same reason drawingRef above is one: the transform runs from a press
   * AND from a message off the wire, and the wire handler is installed once with no dependencies.
   * Closing over state would hand a peer's change the layer list as it stood when the room
   * opened — which is a change applied to the wrong picture, silently.
   */
  const stackRef = useRef<Board>({ strokes, names: layerNames, hidden, layer, ids })
  stackRef.current = { strokes, names: layerNames, hidden, layer, guides, holds, poses, ids }
  /**
   * What a friend has just changed, before React has drawn it.
   *
   * ⚠️ MESSAGES DO NOT WAIT FOR A RENDER. One Undo at the other end can be a layer put back, a guide
   * mark and a run of lines, and they land one behind the other. Read from the last render, the
   * second was made to the page as it was before the first — and whatever the first did was gone.
   */
  const landed = (what: Partial<Board>) => {
    stackRef.current = { ...stackRef.current, ...what }
  }

  /**
   * Put `base` on screen, cropped to whatever the view is showing.
   *
   * ⚠️ `base` is ALWAYS rendered unzoomed, at the document's own resolution, and the zoom is
   * applied only when blitting it here. That is not an optimisation — it is what keeps the fill
   * bucket honest. A flood fill reads the pixels that are actually on a canvas, so computing one
   * against a zoomed view would fill only what happened to be visible and give a different
   * result at every zoom level. Filling against the unzoomed document means a fill is the same
   * fill however far in you were when you asked for it.
   */
  /**
   * Where the handles are, in 0-1 space: four corners plus a rotate knob above the top edge.
   *
   * ⚠️ KEPT INSIDE WHAT YOU CAN SEE, which is the whole reason this is not four corners and a
   * subtraction. Select → All puts the box around the entire picture, so at rest the corners sit
   * exactly ON the canvas edges, half of each one clipped — and the rotate knob, which lives
   * ABOVE the top edge, lands at a negative y and is not on screen at all. Zoom in and the whole
   * lot leaves. The outline still shows where the selection truly is; the things you have to grab
   * are brought to where your hand can reach them.
   *
   * ⚠️ ONE FUNCTION FOR DRAWING AND FOR HIT-TESTING, which is what makes that safe: a handle
   * painted somewhere the press test does not look for it is worse than one off screen, because
   * it looks grabbable.
   *
   * ⚠️ THE OPPOSITE CORNER IS CARRIED, not worked out by comparing coordinates. Scaling
   * pivots on the corner diagonally across, and the old code found it by asking whether the
   * handle's x equalled the box's — which stops being true the moment a handle is clamped, and
   * was already ambiguous on a selection with no width.
   */
  const gripPoints = useCallback(
    (b: { x0: number; y0: number; x1: number; y1: number }) => {
      const vw = size.current.w || 1
      const vh = size.current.h || 1
      /* the visible window in the drawing's own coordinates — px(fx) = (fx - off.x) * w * scale,
       so the left edge is off.x and the window is 1/scale wide. Inset by a handle's own size. */
      const mx = 14 / (vw * scale)
      const my = 14 / (vh * scale)
      const x0 = off.current.x + mx
      const x1 = off.current.x + 1 / scale - mx
      const y0 = off.current.y + my
      const y1 = off.current.y + 1 / scale - my
      const inx = (v: number) => (x1 > x0 ? Math.max(x0, Math.min(x1, v)) : v)
      const iny = (v: number) => (y1 > y0 ? Math.max(y0, Math.min(y1, v)) : v)
      const at = (x: number, y: number, ox: number, oy: number) => ({
        x: inx(x),
        y: iny(y),
        ox,
        oy,
      })
      return {
        corners: [
          at(b.x0, b.y0, b.x1, b.y1),
          at(b.x1, b.y0, b.x0, b.y1),
          at(b.x1, b.y1, b.x0, b.y0),
          at(b.x0, b.y1, b.x1, b.y0),
        ],
        /** the point the stalk leaves from, so it does not shoot off after a clamped knob */
        top: { x: inx((b.x0 + b.x1) / 2), y: iny(b.y0) },
        rotate: { x: inx((b.x0 + b.x1) / 2), y: iny(b.y0 - 0.045) },
      }
      /* ⚠️ Stable per zoom level, because `blit` depends on it. Left as a plain const it was a
       new function every render, so either the painter listed a dependency that changed on every
       render — rebuilding the canvas callback constantly — or it lied about what it uses. */
    },
    [scale],
  )

  /**
   * ⚠️ HOW CLOSE COUNTS, IN SCREEN PIXELS. It was a flat 0.022 of the picture, which is a
   * different physical distance at every zoom: at 4× the four corners of a small selection all
   * answer to the same press, and zoomed out a handle is a few pixels wide and unhittable. The
   * handle is drawn at a fixed screen size, so what counts as near it has to be as well.
   */
  const gripNear = (x: number, y: number, p: { x: number; y: number }) => {
    const tx = 16 / ((size.current.w || 1) * scale)
    const ty = 16 / ((size.current.h || 1) * scale)
    return Math.abs(x - p.x) < tx && Math.abs(y - p.y) < ty
  }

  /**
   * Whether the stroke in progress has to go through the full repaint rather than be dropped on
   * top of the finished picture.
   *
   * ⚠️ ONLY AN ERASER, AND ONLY OVER MORE THAN ONE LAYER. `base` is the picture already
   * flattened, so an eraser painted onto it cuts through every layer at once — which is exactly
   * the bug being fixed one file over, reappearing for the length of a drag. Measured before this:
   * mid-drag a column through both bands read empty, and layer 1 came back on release. Watching
   * it take everything and then give half of it back is worse than either answer on its own.
   *
   * ⚠️ DECIDED ONCE PER DRAG, NOT PER MOVE. It is a scan of the stroke list to see whether
   * anything sits on another layer, which is cheap once and wasteful sixty times a second — and
   * it cannot change mid-stroke, because nobody else's strokes land while your pointer is down.
   */
  const bakeLive = useRef(false)

  /**
   * The frame that says how big your creature is, kept on the picture while you move it.
   *
   * ⚠️ IT IS FURNITURE DRAWN IN DOCUMENT COORDINATES, so it has to be mapped through the same
   * zoom and pan the picture is. Positioned as a plain percentage of the board it simply stayed
   * put while the drawing moved out from under it — reported as "i dont like how the hitbox
   * stays if i zoom in", which is exactly what it did.
   *
   * ⚠️ AND IT MOVES ON blit RATHER THAN THROUGH REACT, because `off` is a ref on purpose: the
   * note further up this file records that setting state per pan frame is where the stutter when
   * zooming with a lot on the page came from. This is the one function that already knows both
   * numbers, so the frame rides along with the picture it belongs to.
   */
  const cropRef = useRef<HTMLSpanElement>(null)
  const placeCrop = useCallback(() => {
    const el = cropRef.current
    if (!el) return
    const b = cropAt.current
    if (!b) return
    const at = (v: number, o: number) => `${((v - o) * scale * 100).toFixed(3)}%`
    el.style.left = at(b.x0, off.current.x)
    el.style.top = at(b.y0, off.current.y)
    el.style.width = `${((b.x1 - b.x0) * scale * 100).toFixed(3)}%`
    el.style.height = `${((b.y1 - b.y0) * scale * 100).toFixed(3)}%`
  }, [scale])

  /**
   * The onion skin and the guide layers, each on a canvas of its own beside `base`.
   *
   * ⚠️ NEITHER IS PAINTED INTO `base`, because base is what the dropper reads and the fill bucket
   * floods. With the ghosts in it, which they were, the dropper came away with a colour off the
   * last frame and a fill stopped at the edge of a pose that was not there. Null until something
   * needs them, and the flags say whether they are on screen: neither is, while anything plays.
   */
  const ghostSheet = useRef<Sheet | null>(null)
  const guideSheet = useRef<Sheet | null>(null)
  const showing = useRef({ ghosts: false, guide: false })

  const blit = useCallback(() => {
    const b = base.current
    const v = view.current
    if (!b || !v) return
    const { w, h, dpr } = size.current
    const vc = v.getContext('2d')
    if (!vc) return
    vc.setTransform(1, 0, 0, 1, 0, 0)
    vc.clearRect(0, 0, v.width, v.height)
    vc.imageSmoothingEnabled = true
    /* every sheet through the same crop, or tracing over a zoomed page would miss its own lines */
    const lay = (from: HTMLCanvasElement) => {
      vc.setTransform(1, 0, 0, 1, 0, 0)
      vc.drawImage(
        from,
        off.current.x * from.width,
        off.current.y * from.height,
        from.width / scale,
        from.height / scale,
        0,
        0,
        v.width,
        v.height,
      )
    }
    lay(b)
    const inHand = () => {
      if (!live.current || bakeLive.current) return
      // the stroke in progress is drawn straight onto the view, so it needs the same mapping
      vc.setTransform(
        dpr * scale,
        0,
        0,
        dpr * scale,
        -off.current.x * w * dpr * scale,
        -off.current.y * h * dpr * scale,
      )
      paintStroke(vc, live.current, w, h)
    }
    /* a line being drawn on a guide layer goes over the guides, and any other one goes under */
    const onGuide = !!live.current && reelNow.current.guides.includes(live.current.l ?? 0)
    if (!onGuide) inHand()
    if (showing.current.guide && guideSheet.current) {
      vc.globalAlpha = GUIDE_SHOWS
      lay(guideSheet.current.canvas)
      vc.globalAlpha = 1
    }
    if (onGuide) inHand()
    /* ⚠️ LAST, AND UNDERNEATH. Laid down first, an eraser in the hand rubbed a hole through the
       ghosts as well as the page until it was let go; slid in behind everything afterwards, there
       is nothing left to rub them out */
    if (showing.current.ghosts && ghostSheet.current) {
      vc.globalCompositeOperation = 'destination-over'
      lay(ghostSheet.current.canvas)
      vc.globalCompositeOperation = 'source-over'
    }
    /**
     * ⚠️ The selection is drawn ON THE VIEW, never into `base`. It is not part of the picture,
     * so it must not survive a save, appear in the gallery thumbnail, or be there when somebody
     * else opens the drawing. Anything painted into base is the drawing; this is furniture.
     */
    placeCrop()
    const box = markRef.current
    if (box) {
      vc.setTransform(dpr, 0, 0, dpr, 0, 0)
      const px = (fx: number) => (fx - off.current.x) * w * scale
      const py = (fy: number) => (fy - off.current.y) * h * scale
      vc.save()
      vc.lineWidth = 1
      vc.setLineDash([5, 4])
      vc.strokeStyle = 'rgba(255,255,255,0.85)'
      vc.strokeRect(px(box.x0), py(box.y0), px(box.x1) - px(box.x0), py(box.y1) - py(box.y0))
      vc.setLineDash([])
      vc.strokeStyle = 'rgba(0,0,0,0.55)'
      vc.strokeRect(
        px(box.x0) - 1,
        py(box.y0) - 1,
        px(box.x1) - px(box.x0) + 2,
        py(box.y1) - py(box.y0) + 2,
      )
      /**
       * ⚠️ HANDLES ONLY ON A REAL SELECTION, never on the rectangle you are dragging out.
       * markRef carries both — the band while you are catching things, the box once you have —
       * and putting grab points on a band being drawn would offer you a corner of something that
       * does not exist yet.
       *
       * ⚠️ Drawn in SCREEN pixels, not scaled with the zoom. A handle is something to hit with
       * a finger, so it wants to be the same size to the hand at every zoom level; scaling it with
       * the picture makes it unusably small exactly when you have zoomed out to see the whole
       * thing you are about to rotate.
       */
      if (!band.current) {
        const g = gripPoints(box)
        const R = 5
        vc.lineWidth = 1.5
        for (const p of [...g.corners, g.rotate]) {
          vc.beginPath()
          vc.arc(px(p.x), py(p.y), R, 0, Math.PI * 2)
          vc.fillStyle = 'rgba(255,255,255,0.95)'
          vc.fill()
          vc.strokeStyle = 'rgba(0,0,0,0.6)'
          vc.stroke()
        }
        /* a stalk from the top edge to the rotate knob, so it reads as attached rather than as a
           stray dot floating above the picture */
        vc.beginPath()
        vc.moveTo(px(g.top.x), py(g.top.y))
        vc.lineTo(px(g.rotate.x), py(g.rotate.y) + R)
        vc.strokeStyle = 'rgba(255,255,255,0.65)'
        vc.stroke()
      }
      vc.restore()
    }
    vc.setTransform(dpr, 0, 0, dpr, 0, 0)
  }, [scale, gripPoints, placeCrop])

  /* ⚠️ only while Frames is open, so changing the paper costs a repaint only when there is an
     onion skin whose colours depend on it */
  const paper = frame === null ? '' : (bg ?? board)
  useEffect(() => {
    if (frame === null || playing || bg || !host.current) return
    setBoard(paperOf(getComputedStyle(host.current).backgroundColor))
  }, [frame, playing, bg])

  /** Rebuild `base` from the committed strokes, then show it. */
  const repaint = useCallback(() => {
    const b = base.current
    const v = view.current
    if (!b || !v) return
    const { w, h } = size.current
    if (w < 1 || h < 1) return
    const bc = b.getContext('2d')
    if (!bc) return
    /**
     * ⚠️ The view is passed EVERY repaint rather than baked into the drawing, because which
     * frame you are on and which layers you have hidden are things about looking, not about the
     * picture. Save the file and none of it travels; it is the same drawing seen from here.
     */
    /**
     * ⚠️ WHILE A HANDLE IS HELD, THE PICTURE IS DRAWN FROM THE SNAPSHOT, transformed. Not
     * from the current strokes, and not by applying each move on top of the last: recomputing one
     * edit from where the gesture started is what makes dragging out and back land exactly where
     * you began, instead of drifting through a hundred compounded multiplications. The same
     * reasoning the note editor's drag already uses.
     */
    /* ⚠️ The replay slices the SAME list the picture is drawn from, so there is no second
       render path to keep correct — a half-played drawing is just a drawing with fewer strokes. */
    const upTo = replayRef.current
    const g = grip.current
    const m = gripLive.current
    const d = drawingRef.current
    const moved =
      upTo === null && g && m
        ? splitGuides({
            /* ⚠️ from the snapshot, through the same one function the committed edit and
               the peers' copy go through — so what you watch while you drag is what you get.
               ⚠️ And over the WHOLE page, split afterwards: a selection is positions in that
               list, and in the drawing's own list the same positions are different strokes. */
            strokes: pageRef.current.strokes.map((k, i) =>
              selRef.current.includes(i) && g.from[i] ? xformStroke(g.from[i], m) : k,
            ),
            names: [],
            guides: reelNow.current.guides,
          })
        : d
    /* ⚠️ the eraser in progress goes IN the picture, not on top of it — see bakeLive — and into the
       half of the page it is rubbing out: over a guide layer, that is the guide */
    const rub = bakeLive.current ? live.current : null
    const rubsGuide = !!rub && reelNow.current.guides.includes(rub.l ?? 0)
    const ink = upTo !== null ? d.strokes.slice(0, Math.floor(upTo)) : moved.strokes
    const lines = moved.guide?.strokes ?? []
    const paint = (to: CanvasRenderingContext2D, list: Stroke[]) =>
      /* ⚠️ the frame's own strokes, chosen here — see onFrame. Left to the painter, a blank last
         frame shows the one before it. */
      paintDrawing(to, { ...d, strokes: onFrame(list, frame) }, w, h, {
        frame: frame ?? undefined,
        hidden,
      })
    paint(bc, rub && !rubsGuide ? [...ink, rub] : ink)

    const still = !playing && upTo === null
    const sketch = rub && rubsGuide ? [...lines, rub] : lines
    showing.current = {
      ghosts: still && frame !== null && before + after > 0,
      guide: still && sketch.length > 0,
    }
    if (showing.current.guide)
      guideSheet.current = onSheet(guideSheet.current, size.current, [sketch, frame, hidden], (c) =>
        paint(c, sketch),
      )
    if (showing.current.ghosts && frame !== null)
      ghostSheet.current = onSheet(
        ghostSheet.current,
        size.current,
        /* d.strokes, and not what is being dragged or rubbed out: ghosts are of the OTHER frames */
        [d.strokes, frame, before, after, hidden, paper],
        (c) => paintGhosts(c, d, w, h, { now: frame, before, after, hidden, paper }),
      )
    blit()
  }, [blit, frame, hidden, before, after, playing, paper])

  const preview = blit

  // ── sizing ────────────────────────────────────────────────────────────────
  useEffect(() => {
    const el = host.current
    const v = view.current
    if (!el || !v) return
    if (!base.current) base.current = document.createElement('canvas')

    const fit = () => {
      const r = el.getBoundingClientRect()
      if (r.width < 1) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.round(r.width)
      const h = Math.round(r.height)
      if (w === size.current.w && h === size.current.h && dpr === size.current.dpr) return
      size.current = { w, h, dpr }
      setDims({ w, h })
      for (const c of [v, base.current!]) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
        c.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      /**
       * ⚠️ The picture is REDRAWN at the new size, not stretched. Coordinates are 0–1, so a
       * resize reflows the artwork the way text reflows — which is only possible because the
       * canvas was never the document.
       */
      repaint()
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    // the observer does not fire in every embedding, and a canvas that missed its size stays blank
    const poll = window.setInterval(fit, 1000)
    return () => {
      ro.disconnect()
      window.clearInterval(poll)
    }
  }, [repaint])

  useEffect(() => {
    repaint()
  }, [strokes, guides, repaint])
  /* the outline lives on the view, so a change of selection needs a blit and not a repaint */
  useEffect(() => {
    blit()
  }, [sel, selecting, blit])
  /**
   * ⚠️ A SELECTION IS A LIST OF POSITIONS IN THE STROKE ARRAY, so anything that renumbers that
   * array leaves it pointing at the wrong strokes — undo and redo do, and so does moving to a
   * frame or layer where the caught strokes are not even visible. Dropping it is the honest
   * answer: a selection that silently means something else is how you delete the wrong thing.
   */
  /**
   * ⚠️ UNLESS THE FRAME CHANGE WAS A COPY, which is the one case where the new frame holds the
   * very strokes the selection is about. Duplicate frame moves you to a new frame AND puts the copies
   * there, so the clear above was undoing it a render later: the selection it set never survived
   * the press, and you were left in the select tool with nothing caught — which is why the next
   * drag started a rubber band instead of moving anything. ⧉ From last never hit this, because
   * it copies onto the frame you are already on and this effect does not fire.
   *
   * ⚠️ KEYED ON THE FRAME IT WAS MEANT FOR, not a bare flag, so it can only ever apply to the
   * arrival it was armed for.
   */
  const selFor = useRef<{ frame: number; sel: number[] } | null>(null)
  useEffect(() => {
    const want = selFor.current
    selFor.current = null
    setSel(want && want.frame === frame ? want.sel : [])
  }, [frame, layer])
  /**
   * ⚠️ ONE BLIT PER FRAME, NOT ONE PER WHEEL EVENT.
   *
   * A wheel is not one event per notch. A trackpad or a smooth mouse wheel sends a stream of
   * them, ten or twenty inside a single frame, and each one set the scale, re-rendered, and
   * blitted the whole document again. Measured at 2048x1536 into a 2560x1600 view that is about
   * 2.7ms a blit, so a frame's worth of wheel spent 30-50ms redrawing the same picture over and
   * over and only the last one was ever seen. That is the stutter when zooming with a lot on the
   * canvas, and it got worse the more there was to draw.
   *
   * Scheduling on an animation frame collapses the burst into the single blit that was the only
   * one that could reach the screen anyway.
   */
  const blitSoon = useRef(0)
  /**
   * ⚠️ THROUGH A REF, because blit() is rebuilt whenever `scale` changes.
   *
   * Calling the captured blit would draw the scale from the FIRST event of the burst and then
   * skip the other fourteen, since the guard below stops them scheduling anything of their own —
   * the zoom would visibly lag a notch behind the wheel and stop early. The ref always holds the
   * newest one, so the single blit that does run is the one for where the wheel actually ended.
   */
  const latestBlit = useRef(blit)
  latestBlit.current = blit
  useEffect(() => {
    if (blitSoon.current) return
    blitSoon.current = requestAnimationFrame(() => {
      blitSoon.current = 0
      latestBlit.current()
    })
  }, [scale, blit])
  useEffect(
    () => () => {
      if (blitSoon.current) cancelAnimationFrame(blitSoon.current)
    },
    [],
  )

  // ── drawing ───────────────────────────────────────────────────────────────
  /**
   * Where the pointer is IN THE DRAWING, not on the screen.
   *
   * ⚠️ Through the view, or every stroke would land where the cursor is rather than where you
   * are pointing the moment you zoom in. The screen fraction is divided by the scale and shifted
   * by the offset, which is the inverse of what blit() does to get the picture on screen.
   */
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = view.current!.getBoundingClientRect()
    return [
      off.current.x + (e.clientX - r.left) / r.width / scale,
      off.current.y + (e.clientY - r.top) / r.height / scale,
    ]
  }

  /** Keep the view over the picture: at 1x it is exactly the picture, further in it can roam. */
  const clampOffset = (nextScale: number) => {
    const span = 1 - 1 / nextScale
    off.current.x = Math.max(0, Math.min(span, off.current.x))
    off.current.y = Math.max(0, Math.min(span, off.current.y))
  }

  /**
   * Zoom to `next`, keeping one point of the screen on the same speck of paint. Everything that
   * zooms except the two-finger pinch comes through here: the wheel, + and -, the two buttons and
   * the slider. The sums are paperZoom.ts, which can be asked a question without a browser.
   *
   * ⚠️ FROM `scaleNow` AND NOT `scale`, because several of these can arrive before React renders
   * once. A trackpad pinch is ten or twenty wheel events in a frame, and read from the state every
   * one of them started from the same old scale, so all but the last were thrown away.
   */
  const zoomTo = (next: number, fx: number, fy: number) => {
    const from = scaleNow.current
    if (next === from) return
    const v = zoomAbout({ scale: from, x: off.current.x, y: off.current.y }, fx, fy, next)
    off.current = { x: v.x, y: v.y }
    scaleNow.current = next
    setScale(next)
  }

  /** a button, a key or the slider has no pointer, so it zooms about the middle of the view */
  const zoomMiddle = (next: number) => zoomTo(next, 0.5, 0.5)

  /**
   * "Hold Ctrl and scroll to zoom", said on the paper the first time somebody scrolls over it.
   *
   * ⚠️ THE WHEEL USED TO ZOOM ON ITS OWN, so for anybody who knew that the paper has simply
   * stopped answering. The only sentence about the wheel was a tooltip on the word Zoom, which a
   * phone never shows and nobody hovers. Once a visit, and never again once it has been used.
   */
  const [hint, setHint] = useState(false)
  const hintShown = useRef(false)
  const hintTimer = useRef(0)
  const sayHint = () => {
    if (!wheelHintDue({ learned: wheelLearned(), shownThisVisit: hintShown.current })) return
    hintShown.current = true
    setHint(true)
    hintTimer.current = window.setTimeout(() => setHint(false), 4000)
  }
  /** they have zoomed the new way, so the line has done its job on this device */
  const knowsZoom = () => {
    learnWheel()
    window.clearTimeout(hintTimer.current)
    setHint(false)
  }
  useEffect(() => () => window.clearTimeout(hintTimer.current), [])

  /**
   * ⚠️ A PLAIN WHEEL IS THE PAGE'S, and it leaves here untouched. Taking it meant the page could
   * not be scrolled from over the biggest thing on it.
   *
   * ⚠️ AND A ZOOMING ONE IS TAKEN EVEN WHEN IT CHANGES NOTHING, at 1x and at 12x. Left alone at
   * the ends, the last of a pinch would be the browser's and would zoom the whole site. It stops
   * here as well: on the canvas the plane zooms on a wheel of its own (CircuitCanvas), and one
   * gesture must not zoom both.
   */
  const onWheel = (e: WheelEvent) => {
    if (!wheelZooms(e)) {
      sayHint()
      return
    }
    e.preventDefault()
    e.stopPropagation()
    knowsZoom()
    const r = view.current!.getBoundingClientRect()
    if (!r.width || !r.height) return
    zoomTo(
      wheelScale(scaleNow.current, e),
      (e.clientX - r.left) / r.width,
      (e.clientY - r.top) / r.height,
    )
  }
  const wheelNow = useRef(onWheel)
  wheelNow.current = onWheel

  /**
   * ⚠️ ATTACHED BY HAND, because React's onWheel is PASSIVE and a passive listener is forbidden
   * to preventDefault.
   *
   * The handler above always called preventDefault and it was always ignored, so the wheel
   * zoomed the picture AND scrolled the page under it — the drawing went in while the room went
   * up, which is exactly what it looked like. Nothing about the code said so: the call is there,
   * it just has no effect from a listener React added with { passive: true }.
   *
   * ⚠️ ONCE, THROUGH A REF, as the map maker's is. This note used to choose re-attaching on every
   * change of `scale` over a ref shadowing the state. What decided it is the burst described on
   * zoomTo: the ref has to exist anyway, and a listener swapped after a render is a listener that
   * was the wrong one for every event before it.
   */
  useEffect(() => {
    const el = view.current
    if (!el) return
    const turn = (e: WheelEvent) => wheelNow.current(e)
    el.addEventListener('wheel', turn, { passive: false })
    return () => el.removeEventListener('wheel', turn)
  }, [])

  /**
   * ⚠️ PLAYBACK IS A TIMER, not an animation loop, because the frames are not moving pictures —
   * each one is a full repaint of committed strokes, and asking for a redraw sixty times a
   * second to show eight frames would do the work seven times for nothing. Onion skin is turned
   * off while playing above: ghosts are a drawing aid, and during playback they would just be
   * every frame smeared over every other one. So are the guide layers, for the same reason.
   *
   * ⚠️ ONE TICK IS ONE FRAME OF THE SPEED, AND A HELD FRAME TAKES SEVERAL. It walks the reel
   * written out tick by tick (reelTicks), which is what a minion and the GIF walk, so what plays
   * here is what plays everywhere. Setting the frame it is already on repaints nothing.
   */
  const animating = frame !== null
  const frameNow = useRef(frame)
  frameNow.current = frame
  useEffect(() => {
    if (!playing || !animating) return
    /* from the first tick of the frame it is standing on. Nothing else moves the reel while it
       plays: every other way of choosing a frame stops it first — see goFrame */
    let tick = Math.max(0, reelTicks(drawingRef.current).indexOf(frameNow.current ?? 0))
    const id = window.setInterval(
      () => {
        // ⚠️ counted INSIDE the tick, not captured when the timer was made: add a frame while it
        // is playing and a captured total would loop over the old length and never show it
        if (frameCount(drawingRef.current) < 2) return
        const ticks = reelTicks(drawingRef.current)
        tick = (tick + 1) % ticks.length
        setFrame(ticks[tick])
      },
      Math.round(1000 / Math.max(1, Math.min(24, fps))),
    )
    return () => window.clearInterval(id)
    // ⚠️ `frame` is deliberately not a dependency — it changes on every tick, and depending on it
    // would tear the timer down and build a new one sixty times a minute instead of running one
  }, [playing, animating, fps])

  const layers = layerCount(pageRef.current)
  const frames = frameCount(pageRef.current)
  /** how many frames there are to step through, the blank ones you made included — see reelEnd */
  const reel = Math.max(frames, reelEnd, (frame ?? 0) + 1)

  /**
   * Does this layer hold still across every frame?
   *
   * ⚠️ DERIVED FROM THE STROKES, not stored anywhere, and that is what makes it free. A
   * stroke with no frame already shows on all of them — it is how everything drawn before you
   * pressed Frames becomes the background — so "this layer does not change" is not a new idea
   * needing a new field, a new place in the file format and a new thing to keep in sync. It is a
   * question the strokes can already answer.
   *
   * Which also means it needs no sharing of its own: the strokes carry it, and the strokes
   * already travel.
   */
  const layerHolds = (i: number) => {
    const on = strokes.filter((k) => (k.l ?? 0) === i)
    return on.length > 0 && on.every((k) => k.f === undefined)
  }

  /**
   * ⚠️ A NEW STROKE GOES ON THE FRAME YOU ARE ON, even on a layer that currently holds still.
   *
   * It inherited the layer's held-ness for about ten minutes, on the reasoning that adding to the
   * background should stay in the background. Tested, and it is a trap: everything drawn before
   * you press Frames is frameless, so the layer you start on ALWAYS reads as held — and the first
   * pose you draw was silently made part of the background too, on the layer you were most likely
   * to animate on. A feature that quietly refuses to animate is worse than one that needs a
   * second press.
   *
   * So nothing is inherited, the ↻ button says what is actually true of the strokes, and folding
   * a new mark into the background is a press you can see.
   */
  const frameForNew = () => frame ?? undefined

  /**
   * Put every mark from the frame before this one onto this one.
   *
   * ⚠️ THE ANSWER TO "I DO NOT WANT TO REDRAW IT". The other half is the layer that holds
   * still, and the two cover different things: a background belongs on a held layer, but a pose
   * that is ALMOST the last one is not background — it is the last one, moved. So this copies it
   * and leaves it selected, and the move is a drag rather than a redraw.
   *
   * ⚠️ ONLY ONTO AN EMPTY FRAME. Copying on top of work already here would be additive and
   * silent — twice as many strokes, all overlapping, and no way back but undo pressed as many
   * times as the frame is long.
   */
  /**
   * Put a copy of frame `from` onto frame `to`, ready to be moved.
   *
   * ⚠️ Each stroke sent on its own, through the same door a drawn stroke goes through. A
   * bulk message would be a second way for a stroke to arrive, with its own validation to get
   * right, to save a handful of sends that happen once per frame.
   *
   * ⚠️ Selected AND the select tool turned on, because "move it instead of redrawing it" is
   * the entire feature and leaving you to go and find the tool is leaving the job half done.
   * A selection you cannot drag is just an outline.
   *
   * ⚠️ UNLESS `grab` IS FALSE, which is Duplicate frame with a brush in the hand: the copy is there
   * and nothing else about the room moves. Somebody who means to draw the next pose rather than drag
   * it had their brush taken off them on every new frame.
   *
   * ⚠️ THE CALLER MARKS. Making a frame can open a gap in the reel first, and the two together are
   * one press and so one undo.
   */
  const carryFrame = (from: number, to: number, grab: boolean) => {
    /* the sources, WITH where they were, so a selection can be carried across as well as the art */
    const source = strokes.map((k, i) => ({ k, i })).filter((x) => x.k.f === from)
    const made: Stroke[] = source.map((x) => ({
      ...x.k,
      f: to,
      p: [...x.k.p],
      id: drawParty.mark(),
    }))
    if (!made.length) return
    setStrokes((prev) => [...prev, ...made])
    for (const k of made) drawParty.send(k)
    if (!grab) return

    /**
     * ⚠️ A SELECTION SURVIVES THE PRESS. This used to select the whole copied frame, which threw
     * away the one thing you had just done: selecting the arm. The walk cycle is select the arm,
     * Duplicate frame, nudge, Duplicate frame, nudge — and re-finding the arm on every new frame is
     * the work that makes anybody give up on animating. If the same strokes are still selected, the
     * only thing left to do on the new frame is move them.
     *
     * ⚠️ The originals do not move. A copy is new strokes on a new frame, so the pose you just
     * left keeps its arm exactly where it was.
     *
     * ⚠️ Nothing selected falls back to selecting everything, which is what it always did — with
     * no selection to preserve, "here is the whole pose, move what you like" is still the right
     * offer.
     */
    const kept = source
      .map((x, j) => (sel.includes(x.i) ? strokes.length + j : -1))
      .filter((n) => n >= 0)
    const next = kept.length ? kept : made.map((_, i) => strokes.length + i)
    /* survives the frame change — see selFor by the effect that clears a selection */
    selFor.current = { frame: to, sel: next }
    setSel(next)
    setSelecting(true)
  }

  const copyPrevFrame = () => {
    const at = frame ?? 0
    if (at <= 0) return
    mark('copying the frame')
    carryFrame(at - 1, at, true)
  }
  /**
   * Make a layer hold still across every frame, or put it back on the frame you are on.
   *
   * ⚠️ IT EDITS THE STROKES, which is why it needs nothing of its own to share: a held
   * stroke is one with no frame, the strokes already travel, and layerHolds reads the answer back
   * off them. Turning it off puts them on the CURRENT frame rather than the one they came from,
   * because they came from all of them — there is no earlier answer to restore.
   */
  const holdLayer = (i: number, on: boolean) => {
    mark(on ? 'holding that layer' : 'putting that layer on this frame')
    runLayerOp({ k: 'hold', i, f: on ? null : (frame ?? 0) }, true)
  }

  /**
   * The colour, opacity and width controls, acting on what you have SELECTED.
   *
   * ⚠️ THE SAME TRADE THE NOTE EDITOR'S LENGTH BUTTONS MAKE: while things are lit, a control
   * that could plainly act on them should, and with nothing lit it goes back to setting what you
   * draw next. Picking a colour with a selection live and watching it change only the NEXT stroke
   * is the version that makes you undo, reselect and go looking for a menu.
   *
   * ⚠️ IT STILL SETS THE TOOL TOO. You almost always want the thing you just recoloured and
   * the thing you draw next to match — and a control that stops setting the tool while something
   * is selected is a control whose meaning depends on state you might not have noticed.
   *
   * ⚠️ Strokes with no id are restyled locally and not announced. An id is the name the room
   * knows a stroke by; one loaded from a gallery file has never had one, which is the same limit
   * undo has always had rather than a new one.
   */
  const restyle = (patch: { c?: string; a?: number; w?: number; sy?: number; e?: number }) => {
    if (!sel.length) return
    const ids = sel.map((i) => strokes[i]?.id).filter((v): v is string => !!v)
    mark('that change')
    if (ids.length) runLayerOp({ k: 'style', ids, ...patch }, true)
    /* ⚠️ AND the unnamed ones, in the same press. These were an `else`, so a MIXED selection —
       anything drawn before sharing was switched on, picked together with anything drawn after —
       changed the named strokes and silently left the rest exactly as they were. */
    if (ids.length < sel.length)
      setStrokes((prev) =>
        prev.map((st, i) =>
          sel.includes(i) && !st.id
            ? {
                ...st,
                ...(patch.c !== undefined ? { c: patch.c } : {}),
                ...(patch.a !== undefined ? { a: patch.a } : {}),
                ...(patch.w !== undefined ? { w: patch.w } : {}),
                /* ⚠️ `sy` on the wire, `k` on the stroke: the op already spends `k` on which KIND
                   of op it is, so the field could not also be called that. Spread blindly and a
                   symmetry change would have set the stroke's k to the string 'style'. */
                ...(patch.sy !== undefined ? { k: patch.sy } : {}),
                ...(patch.e !== undefined ? { e: patch.e } : {}),
              }
            : st,
        ),
      )
  }
  const pickColour = (c: string) => {
    setColour(c)
    restyle({ c })
  }
  /* four controls change the paper, and everybody drawing on the page has to hear each of them */
  const pickPaper = (c: string | null) => {
    setBg(c)
    drawParty.paper(c)
  }

  /**
   * Armed to take the next colour off the picture instead of drawing with it.
   *
   * ⚠️ NOT A TOOL, because it makes no mark. `Tool` is the union a stroke's `t` is drawn
   * from — putting a dropper in it would mean a stroke type that paintStroke, the packer and
   * every reader of a drawing have to know about and then do nothing with. It is a mode the way
   * the selection is a mode: a flag that changes what the next press means.
   *
   * ⚠️ AND IT DISARMS ITSELF. One press, one colour. A sampler you have to turn off is a
   * sampler that eats the stroke you meant to draw next, which is the same trap the text tool
   * was reported for: a button that stayed lit and swallowed every drag after it.
   */
  const [dropper, setDropper] = useState(false)

  /** The colours you last drew with, newest first — see commit, the only thing that adds to them. */
  const [recent, setRecent] = useState(loadRecent)
  const recentRef = useRef(recent)
  /* ⚠️ only while one of the two popovers that show it is open: it walks every stroke there is, and
     this component renders on every move of a drag */
  const drawingColours = useMemo(
    () => (colourOpen || paperOpen ? coloursIn(strokes, bg) : []),
    [strokes, bg, colourOpen, paperOpen],
  )

  /**
   * Every question this room asks. ⚠️ THE ROOM CARRIES ON WHILE ONE IS UP — a friend's strokes
   * still land — so whatever a handler does after its await, it reads from a ref. See ui/ask.tsx.
   */
  const ask = useAsk()
  /** One line under the tools for a while. Clears only itself — see the same line in finishPet. */
  const say = (text: string) => {
    const said = { text }
    setNote(said)
    window.setTimeout(() => setNote((now) => (now === said ? null : now)), 9000)
  }

  /**
   * The colour actually on the paper at a point.
   *
   * ⚠️ READ OFF `base`, WHICH IS THE COMPOSITE. It is what the picture looks like with
   * every visible layer stacked — so this answers "the colour of the picture there", which is
   * nearly always the question somebody pointing at their own drawing is asking. Reading the
   * current layer would hand back nothing wherever the colour they are pointing at came from
   * another one. Not a guide layer's colour: that is on a sheet of its own over this one, so
   * pointing at a sketch gives what is under it.
   *
   * ⚠️ DEVICE PIXELS, NOT CSS PIXELS, for the reason floodFill spells out one file over:
   * the context carries a dpr transform, and getImageData ignores transforms entirely and
   * always addresses the backing store. Using the CSS size here would sample the top-left
   * quarter of the picture on any normal phone.
   */
  const sampleAt = (x: number, y: number): string | null => {
    const b = base.current
    const bc = b?.getContext('2d')
    if (!b || !bc) return null
    const px = Math.max(0, Math.min(b.width - 1, Math.round(x * b.width)))
    const py = Math.max(0, Math.min(b.height - 1, Math.round(y * b.height)))
    let d: Uint8ClampedArray
    try {
      d = bc.getImageData(px, py, 1, 1).data
    } catch {
      return null // a tainted canvas; nothing should taint it, and a colour is not worth throwing over
    }
    /* ⚠️ BARE PAPER IS TRANSPARENT, WHICH IS A COLOUR HERE. The swatch row already carries
       it as something any tool can be loaded with, so pointing at a blank part of the page and
       getting the rubber is a true answer rather than a failure to find one.

       ⚠️ UNLESS THE PAGE HAS A PAPER COLOUR, which is behind the picture and not in it: `base` is
       empty there too, and somebody pointing at blue was handed a brush that rubs out. Then the
       paper is what is seen, and what thin paint over it is seen through — see pickedColour. */
    return pickedColour(d, bg)
  }

  const nameOf = (i: number) => layerNames[i]?.trim() || `Layer ${i + 1}`

  /**
   * Every change to the stack goes through here, and only through here.
   *
   * ⚠️ APPLIED AND SENT IN ONE PLACE, so "does this travel?" is not a question you have to ask
   * about each button. The four of them used to hold their own copies of the arithmetic, which is
   * also why none of them travelled: adding sharing would have meant four more messages and four
   * more chances to describe the change slightly differently at the other end. Now there is one
   * transform (applyLayerOp) and one message.
   *
   * ⚠️ AND ONE THAT IS NOT A STEP OF YOUR OWN IS MADE TO EVERY STEP AS WELL — a friend's, and the few
   * of yours that leave nothing to undo. A step is the whole page, so one that has never heard of a
   * change takes it back: you undid a line and your friend's sketch stopped being a guide, on both
   * screens. See `followed`.
   */
  const runLayerOp = useCallback((op: LayerOp, send: boolean, undoable = send) => {
    const was = stackRef.current
    const born = nextId()
    const next = applied(was, op, born)
    setStrokes(next.strokes)
    setLayerNames(next.names)
    setHidden(next.hidden)
    setLayer(next.layer)
    setGuides(next.guides ?? [])
    setHolds(next.holds ?? {})
    setPoses(next.poses ?? {})
    setIds(next.ids)
    if (next !== was) {
      setReelEnd((n) => endAfter(n, op))
      if (!undoable) {
        const follow = (list: Step[]) => list.map((s) => followed(s as Kept, op, was, born))
        setPast(follow)
        setFuture(follow)
      }
    }
    stackRef.current = next
    if (send) drawParty.layers(op)
  }, [])

  /**
   * THE PET WIZARD.
   *
   * ⚠️ IT LIVES IN PAINT, NOT IN THE PETS ROOM, and that was the question worth settling first.
   * Every step of making a pet except the very last one is DRAWING — body, add a layer, draw a
   * part, name it, repeat. All of that needs the paint room's tools and the paint room's state.
   * A wizard on the Pets page could only say "now go somewhere else and do six things, then come
   * back", which is exactly what the written instructions already say and exactly what was not
   * enough. The one Pets-side step, adopting it, is a single function call and can happen from
   * here.
   *
   * ⚠️ IT NAMES THE PART BEFORE YOU DRAW IT, which is the whole reason it teaches anything.
   * "Draw something, then tell me what it was" leaves you staring at a blank layer; "now draw a
   * wing" is an instruction. It also means the thing that makes a pet move — the layer's name —
   * gets set by pressing the word rather than by remembering to.
   *
   * ⚠️ IT WATCHES RATHER THAN ASKING. There is no Next button: the step is done when the layer
   * it is waiting on has a stroke on it, which the room already knows. A wizard you have to
   * confirm your way through is a form. (It asks once, on the way in, and only over a drawing
   * that is already on the page — see petAsk.)
   */
  type PetStep =
    | { phase: 'body'; layer: number }
    | { phase: 'pick' }
    | { phase: 'draw'; part: string; layer: number }
  const [petStep, setPetStep] = useState<PetStep | null>(null)
  /**
   * The one question the guide does ask: there is a drawing on the page, so is it the minion?
   *
   * ⚠️ AN EXCEPTION TO "IT WATCHES RATHER THAN ASKING", and a deliberate one. Pressing Make a
   * minion over a picture took the picture as the body without a word — the layer renamed, the
   * guide already on its second step — and the Save at the end offers the picture's own name,
   * which replaces it in the gallery. Reported as the guide silently taking over open art (live
   * playtest on build 177d306, 22 Dec 2026). The steps still advance by watching; only the way in
   * asks, and only when there is something to lose.
   *
   * ⚠️ ITS OWN STATE, NOT A FOURTH PHASE. Everything that reads `petStep` as "the guide is on" —
   * the pinned Save bar, the hitbox frame over the paper, the reach ruler, the draft's "minion"
   * label — would each have needed teaching that one phase is not really the guide. With petStep
   * still null while this is up they are all off without being told, and nothing has been renamed.
   */
  const [petAsk, setPetAsk] = useState(false)
  /* whether the question, as it opens, takes the keyboard — see the effect beside guideRef */
  const askTakesFocus = useRef(false)
  /** the guide or its question: what 🐾 Make a minion has open, and what pressing it again closes */
  const guideUp = !!petStep || petAsk
  /* everything Clear's step remembers besides the picture — see Rig, and GuideAt for the last */
  rigNow.current = {
    name: docName,
    named: renamesSoFar(),
    fps,
    hits,
    acts,
    poses,
    spells,
    guide: { step: petStep, ask: petAsk },
  }

  /**
   * Words being written onto the picture, before they are a stroke.
   *
   * ⚠️ IT IS THE LIVE STROKE, not a separate preview. The pending text is written into
   * `live.current` — the same slot a half-drawn brush stroke uses — so it is painted by the same
   * code that paints the finished thing, at the same place, in the same colour and opacity. There
   * is no second rendering path that could disagree with the first, which is the failure mode
   * every "preview" feature has.
   */
  const [typing, setTyping] = useState<{
    line: [number, number, number, number]
    words: string
  } | null>(null)
  const typeBox = useRef<HTMLTextAreaElement>(null)

  /** The guide opens on this step, with the room ready to draw. (A Clear that leaves the guide
      open readies the room the same way, in wipe — keep the two in step.) */
  const openGuide = (step: PetStep) => {
    setSelecting(false)
    if (frame !== null) goFrame(null)
    /* ⚠️ The room remembers the tool you left on (saveLastKit), so "draw the body" could arrive
       with Text selected — and the first drag would open a prompt instead of drawing. Only the two
       that cannot make a body are overridden; a marker or a crayon is a fine way to draw one. */
    if (tool === 'text' || tool === 'fill') setTool('brush')
    setPetAsk(false)
    setPetStep(step)
  }

  /* ⚠️ A DRAWING ON THE PAGE IS ASKED ABOUT, on any layer — see petAsk. An empty page has nothing
     to ask about and goes straight to the body, as it always did, and so does one with only a guide
     sketch on it: "Keep drawing" would build a minion on nothing. Nothing else happens until the
     question is answered, so closing it leaves the room exactly as it was found. */
  const startPetWizard = () => {
    if (split.strokes.length) {
      /* asked for by the person, so it takes the keyboard — see askTakesFocus */
      askTakesFocus.current = true
      setPetAsk(true)
    } else openGuide({ phase: 'body', layer })
  }

  /* "Keep drawing": what the button used to do without asking. Whatever is already on the board
     is the body — starting over would throw away work. */
  const keepDrawing = () => {
    if (strokes.some((k) => (k.l ?? 0) === layer)) {
      nameLayerIfBlank(layer, 'body')
      openGuide({ phase: 'pick' })
    } else {
      openGuide({ phase: 'body', layer })
    }
  }

  /**
   * ✕ Clear, and "Start fresh" in the guide's question: one function, so they cannot drift.
   *
   * ⚠️ THE ROOM AS WELL AS THE PAGE. While drawing together a clear is everybody's — a page
   * emptied here and left standing there is two pictures that the next Undo would try to merge.
   *
   * ⚠️ "START FRESH" IS THIS AND NOTHING ELSE. It used to call openGuide afterwards, which is how
   * it came to leave Frames and Select and ✕ Clear did not. With the question up, wipe is what
   * sends the guide to the body and readies the room to draw one (see the guide's block in wipe),
   * so the button that asks for a fresh page and the button that clears one are the same press.
   */
  const clearPage = () => {
    wipe()
    drawParty.clear()
  }

  /**
   * What the address bar asked this room to OPEN: on the way in, and again each time somebody
   * presses a link that asks.
   *
   * ⚠️ BECAUSE "GO TO PAINT AND THEN PRESS THE BUTTON" IS THE JOURNEY BEING SHORTENED. The games
   * room's Minions page offers Make a minion and Make a map, and a link that only reaches the
   * page leaves you looking for the control — which is most of what was wrong with having these
   * spread over three tabs in the first place.
   *
   * ⚠️ AN ENTRANCE, NOT A MIRROR, which is the rule GamesRoom's own hash reader states: never
   * written back, so the room never edits the address bar from under you.
   *
   * ⚠️ AND ON THE CANVAS THE ROOM IS OFTEN OPEN ALREADY, so "Make a minion" pressed in the Games
   * window only brought Paint to the front (OPEN-DECISIONS §103). It hears PRESSES, and never a
   * hashchange: after Save minion the step before is the finished errand, so Back lands on it with the
   * creature still on the page, and a hashchange cannot tell that from somebody asking. Nor is the
   * press that opens Paint heard twice, because it is sent before the room is there.
   *
   * ⚠️ STARTED FROM AN EFFECT ON `sent`, NOT FROM THE LISTENER, the way `wayBack` is below. App moves
   * the keyboard to the page when the room changes (its effect on `active`), which is this same
   * commit, and a question opened in it lost the keyboard to that. From here it opens in the next one.
   * A new object each time, so the same link pressed twice is two presses.
   */
  /**
   * ⚠️ AND WHETHER THERE IS A WAY BACK, which is the other half of the errand. Arriving here from
   * the minions room to make something and then being left in Paint means walking Games → Minions
   * → whatever you were doing, by hand, every time: "after finishing in paint i still have to go
   * into games > minions > whatever im doing". A round trip somebody STARTED is a round trip they
   * should not have to finish on foot.
   *
   * ⚠️ ONLY WHEN THEY CAME TO MAKE SOMETHING. Somebody who opened Paint to draw a picture has not
   * asked to be sent to the games room when they are done, and sending them would be worse than
   * the walk. The outward journey is what earns the return one, which is why this is a ref set by
   * the link that sent them rather than a setting. Closing the guide does not end it.
   *
   * ⚠️ AND SOMEBODY A GAME SENT GOES BACK TO THAT GAME, with the friend's scrap or park they were
   * on their way to still in the address. `errandTo` is read with the errand, because the bar may
   * say anything by the time it is finished — see errandEnds. The newest press wins. A map's button
   * says Minions, so a map always ends there.
   */
  const errand = useRef<Errand | null>(null)
  const errandTo = useRef<`#${string}`>(MINIONS_AT)
  /* the one part of it that is drawn: what the map maker's button says it will do */
  const [mapErrand, setMapErrand] = useState(false)
  const [sent, setSent] = useState<{ by: string } | null>(null)
  /* the guide or its question, already open when an errand arrives: brought into view once more */
  const [again, setAgain] = useState<object | null>(null)
  useEffect(
    () =>
      whenFollowed((to) => {
        if (to === 'paint') setSent({ by: window.location.hash })
      }),
    [],
  )
  useEffect(() => {
    const by = sent?.by ?? window.location.hash
    const make = new URLSearchParams(by.split('?')[1] ?? '').get('make')
    if (make !== 'map' && make !== 'minion') return
    errand.current = make
    errandTo.current = make === 'minion' ? errandEnds(by) : MINIONS_AT
    setMapErrand(make === 'map')
    /* whatever has the room or lies over the guide steps aside, as it does for 〰 Morph. An unsaved
       map goes the way ✕ Close sends it: a draft on this device, offered when the maker next opens */
    setMorphing(null)
    setTrying(false)
    setSaving(null)
    setMaking(make === 'map')
    if (make === 'map') return
    setToolsHidden(false)
    if (!guideUp) return startPetWizard()
    /* ⚠️ NOT startPetWizard OVER A GUIDE THAT IS OPEN: it would put the question on top of it. The step
       stays as it is, and the question gets the keyboard back — owed only while the question is up, or
       the next Undo to bring it back would pay it */
    askTakesFocus.current = petAsk
    setAgain({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent])

  /**
   * ⚠️ THE WIZARD COMES TO YOU WHEN IT OPENS, because on a wide screen it is no longer the first
   * thing in the rail — the tools are, and the guide is 468px of dense reading that used to sit
   * between you and every brush. Below the fold without this, pressing Make a minion would look
   * exactly like pressing nothing.
   */
  /* ⚠️ AND SO DOES ITS QUESTION, which stands in the same place and is as easy to miss. One ref
     for both, since only one of them is ever on the page; answering "Keep drawing" swaps the short
     box for the tall one, so the guide is brought into view again when it replaces the question.
     On a phone the pinned Save bar and the nav cover the bottom of the screen, and the stylesheet
     gives both boxes a scroll margin so `nearest` stops above them — see .paint-pet-guide.
     ⚠️ On the canvas only Paint's own window may scroll, and a minimised one is waited for: see
     comeIntoView and whenShown. */
  const guideRef = useRef<HTMLDivElement>(null)
  const wizardOn = !!petStep
  useEffect(() => {
    const box = guideRef.current
    if (!box || (!wizardOn && !petAsk)) return
    return whenShown(box, () => {
      if (inWindow) comeIntoView(box)
      else box.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    })
  }, [wizardOn, petAsk, again, inWindow])

  /* ⚠️ AND A MAP'S ERRAND COMES IN AT THE TOP OF THE MAP MAKER. On the canvas this window is where the
     last press left it, which after a minion is down at the guide: the field in view, and the way
     back, the name and Keep all above it. Nowhere else, because the page App opens starts at its top. */
  const mapTop = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const top = mapTop.current
    if (!top || !mapErrand || !inWindow) return
    return whenShown(top, () => comeIntoView(top))
  }, [sent, making, mapErrand, inWindow])

  /**
   * ⚠️ THE QUESTION TAKES THE KEYBOARD, AND GIVES IT BACK. The guide never needed this, because
   * it does not ask: it opens above the button that opened it and waits to be read. A question
   * that opens BEHIND the focus is one a keyboard has to go looking for, and one a screen reader
   * is told nothing about beyond "expanded" — and its two answers take themselves off the page
   * when pressed, which drops the focus on <body> and starts the next Tab from the top.
   *
   * So opening it moves the focus to the box (its name and the two lines in it are what gets
   * read), and when it goes the focus returns to 🐾 Make a minion — where it would have been had
   * the guide opened without asking, and the button that closes the guide again. The morph
   * studio hands the focus back to its own button the same way (see morphOpener).
   *
   * ⚠️ THE BOX, NOT "KEEP DRAWING". Enter on a button repeats while it is held, so putting the
   * focus on an answer would let the press that opened the question also answer it — the takeover
   * without asking that the question is there to stop.
   *
   * ⚠️ ONLY FOR SOMEBODY WHO ASKED FOR THE GUIDE — the button, or the address that stands for it
   * (#paint?make=minion). Undo can bring the question back as well (see restore), and Undo is the
   * button pressed again and again: taking the focus off it would turn the second press into
   * nothing. `askTakesFocus` is set by startPetWizard, which both of the first two go through, and
   * by an errand that finds the question up already (`again`), and spent here.
   *
   * ⚠️ AND IT GOES BACK ONLY WHEN IT WENT WITH THE BOX. ✕ Clear answers the question too, and so
   * can a friend's Clear; somebody who pressed Clear, or is typing a name somewhere else, keeps
   * the focus they have. preventScroll both ways: the effect above is what brings the box into
   * view, with the phone's scroll margin, and a focus that scrolled would fight it.
   */
  const minionOpener = useRef<HTMLButtonElement>(null)
  /* names the question's two lines, so the box can say it is described by them */
  const askId = useId()
  const askWasUp = useRef(false)
  useEffect(() => {
    if (petAsk) {
      askWasUp.current = true
      const box = askTakesFocus.current ? guideRef.current : null
      askTakesFocus.current = false
      return box ? whenShown(box, () => box.focus({ preventScroll: true })) : undefined
    }
    if (!askWasUp.current) return
    askWasUp.current = false
    const at = document.activeElement
    if (!at || at === document.body || !at.isConnected)
      minionOpener.current?.focus({ preventScroll: true })
  }, [petAsk, again])

  /**
   * Back to the games room, once, if that is where the errand started — see errand.ts.
   *
   * ⚠️ ASKED FOR WITH THE SAVE, TAKEN AFTER ITS COMMIT. The return tells App at once (goHere), and
   * App answers by moving `active`, which off the canvas deletes this room. Called straight from
   * Save minion, that move landed in the same render as the save's own `setDocName(name)`, so the
   * room went with the name still pending: the keep effect never wrote it into paintSession, and
   * Paint came back with the creature on the board under whatever the page was called before —
   * the name the next Save offers, and the one its park wins are read by. From an effect it
   * leaves once the save has committed and every effect of that commit has run, because App's
   * move is a new render and React finishes a commit's effects before starting one. A new object
   * each time, so a second ask is heard — backIfSent is what makes it once.
   */
  const [wayBack, setWayBack] = useState<{ from: Errand } | null>(null)
  useEffect(() => {
    if (wayBack && backIfSent(errand, wayBack.from, errandTo.current)) setMapErrand(false)
  }, [wayBack])
  const goBackIfSent = (from: Errand) => setWayBack({ from })

  /**
   * ⚠️ WHAT OPENS IN DOWNLOAD'S PLACE CLOSES IT, as 〰 Morph already did. On a wide screen the
   * download panel lies over the tools, and the minion guide is IN the tools: opened underneath
   * it, 🐾 Make a minion would look like a button that does nothing. So is the question it asks
   * first about a drawing already on the page, which is petAsk and not yet wizardOn. The map maker
   * takes the whole room, and the panel would sit on a corner of it.
   */
  useEffect(() => {
    if (wizardOn || petAsk || making) setSaving(null)
  }, [wizardOn, petAsk, making])
  /**
   * ⚠️ AND SO DOES A LINE THE ROOM HAS TO SAY, because it is said in the tools, underneath. With
   * Download open and the gallery full, ⬇ Keep looked like a button that does nothing: the
   * sentence saying why came and went behind the panel.
   *
   * ⚠️ ITS OWN EFFECT. In the one above, a line going away again while the guide is up would close
   * a panel opened since.
   */
  useEffect(() => {
    if (note) setSaving(null)
  }, [note])

  const nameLayerIfBlank = (i: number, to: string) => {
    /* ⚠️ NEVER A GUIDE. It is not in the creature, so "body" on one named the sketch as the body and
       left whatever is really there with no name. The lowest layer in the picture is the body. */
    if (guides.includes(i)) {
      const lowest = Math.min(...split.strokes.map((k) => k.l ?? 0))
      if (Number.isFinite(lowest)) nameLayerIfBlank(lowest, to)
      return
    }
    if ((layerNames[i] ?? '').trim()) return
    /* a name is in the snapshot, so writing one without marking leaves the history describing a
       picture that is not the one on the page — see markAs */
    mark(`naming it ${to}`)
    runLayerOp({ k: 'name', i, name: to }, true)
  }

  const petAddPart = (part: string) => {
    if (layers >= MAX_LAYERS) return
    const at = layers
    mark(`a ${part} layer`)
    /* ⚠️ ONE op, not an add and then a name — see the note on LayerOp.add */
    runLayerOp({ k: 'add', name: part }, true)
    setLayer(at)
    /* ⚠️ A BODY HAS A STEP OF ITS OWN. Only the Body slot can ask for one here (the row below has
       no `body` in it), and it does when no layer is a body any more: deleted, renamed, or told
       to act like something else. Sent to the draw step like a part, it read "this part breathes
       on its own. Draw it where it belongs on the body".

       ⚠️ AND IT GOES ON TOP, LIKE ANY NEW LAYER, though under the parts is where it belongs. That
       would move every other layer up a number, and `acts` and `spells` are kept by layer number
       and follow no layer op, so each of them would land on the wrong part. */
    setPetStep(part === 'body' ? { phase: 'body', layer: at } : { phase: 'draw', part, layer: at })
  }

  /**
   * A press on Body, Head, Arms or Legs at the top of the guide.
   *
   * ⚠️ THE ROW BELOW ONLY EVER ADDS, so the guide could make a head and could not take you back
   * to it: that was a walk to the layers rail, and pressing `head` again made a second one. A
   * slot makes the layer the first time and returns to it after that. Which layer that is, is
   * pets/rigSlots.ts, where it can be asked without a page; this only turns the answer into a
   * step.
   *
   * ⚠️ A LAYER WITH INK ON IT GOES TO THE PARTS STEP, NEVER TO "DRAW THE…". The watcher below
   * ends a body or draw step the moment its layer has a stroke, so asking for one on a drawn
   * layer would show the instruction for one render and take it away again.
   *
   * ⚠️ NOT MARKED WHEN IT ONLY MOVES BETWEEN LAYERS. Which layer your hand is on is not part of
   * the picture — the rail's own rows do not mark it either — and a step in the history that
   * restores nothing is an Undo that appears to do nothing. petAddPart marks its own add.
   */
  const goSlot = (kind: SlotKind) => {
    const to = slotTarget(drawingRef.current, kind, layer)
    if ('add' in to) {
      petAddPart(to.add)
      return
    }
    setLayer(to.go)
    setPetStep(
      to.inked
        ? { phase: 'pick' }
        : kind === 'body'
          ? { phase: 'body', layer: to.go }
          : { phase: 'draw', part: to.name, layer: to.go },
    )
  }

  /* ⚠️ the step advances when the drawing says so, not when a button is pressed. The DRAWING: a
     line on a guide layer is not a body and not a part, so the step goes on waiting for one */
  useEffect(() => {
    if (!petStep) return
    if (petStep.phase === 'pick') return
    /* ⚠️ and while a friend's drawing is on its way, a line of theirs is that drawing and not a part */
    const here = split.strokes.some(
      (k) => (k.l ?? 0) === petStep.layer && (isMine(k) || !drawParty.waiting()),
    )
    if (!here) return
    if (petStep.phase === 'body') nameLayerIfBlank(petStep.layer, 'body')
    setPetStep({ phase: 'pick' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [split, petStep])

  /**
   * The guide, on a page that has only been sketched on.
   *
   * ⚠️ IT WENT STRAIGHT PAST THE BODY. Anything on the layer you are on counts as the body, so a
   * sketch did: the guide asked for a wing to go on nothing, the sketch layer was called "body",
   * and Save made a minion with no drawing in it. So with nothing in the picture yet it is "Draw the
   * body", and you are put on a layer the picture has — an empty one if there is one, or a new one
   * over the sketch, which is where somebody tracing means to draw.
   *
   * ⚠️ ONLY WHEN THE STEP CHANGES. Making the layer you are on a guide partway through is somebody
   * starting a sketch, and taking their brush to another layer for it would be a room that argues.
   *
   * ⚠️ AND ONLY WITH A GUIDE LAYER ON THE PAGE. On an empty one somebody may start with the head, and
   * "Skip this one" there goes to the parts, not back to a body they have already walked past.
   */
  useEffect(() => {
    if (!guides.length) return
    if (!petStep || petStep.phase === 'draw') return
    if (petStep.phase === 'body' && !guides.includes(petStep.layer)) return
    if (split.strokes.length) {
      /* a guide with nothing on it yet, over a drawing: the drawing is the body */
      if (petStep.phase !== 'body') return
      nameLayerIfBlank(petStep.layer, 'body')
      setPetStep({ phase: 'pick' })
      return
    }
    const free = Array.from({ length: layers }, (_, i) => i).find((i) => !guides.includes(i))
    if (free === undefined && layers >= MAX_LAYERS) return
    if (free === undefined) {
      mark('a body layer')
      runLayerOp({ k: 'add', name: 'body' }, true)
    }
    const on = free ?? layers
    setLayer(on)
    setPetStep({ phase: 'body', layer: on })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [petStep])

  /**
   * ── Unsaved work, and a reload ─────────────────────────────────────────────────────────────
   *
   * ⚠️ A WHOLE MINION WAS LOST TO A PULL-TO-REFRESH, on 27 Nov 2026: built on a phone, the page
   * pulled down while looking for Save, everything gone. The picture lived in draw/session.ts,
   * which survives walking between rooms and nothing else. So, from here down:
   *
   * - what is UNSAVED is the page's content against the last thing saved or opened (contentSig);
   * - unsaved work is kept as a DRAFT on this device, per person (drafts/), and dropped once saved;
   * - a draft the page does not already show is OFFERED back on arrival — never applied over the
   *   page, and the autosave is paused until it is answered, so the empty page cannot overwrite
   *   the very thing being offered;
   * - leaving with unsaved work asks first, and pull-to-refresh is off while the room is open;
   * - on a phone, Save minion is pinned above the nav (the bar at the end of the room).
   */
  const sig = useMemo(
    () =>
      contentSig({
        strokes: split.strokes,
        bg,
        layerNames: split.layers ?? [],
        fps,
        hits,
        acts,
        poses,
        spells,
        holds,
        guide: split.guide,
      }),
    [split, bg, fps, hits, acts, poses, spells, holds],
  )
  /* the committed render's signature, for effects that must read the page AFTER it changed */
  const sigRef = useRef(sig)
  sigRef.current = sig
  const [baseline, setBaseline] = useState(() => paintSession.baseline() ?? EMPTY_SIG)
  /**
   * Bumped to say "what is about to land on the page is already kept": a picture opened from the
   * gallery, or a minion handed over from the Minions room. The baseline is then read from the
   * page AFTER it has landed, by the same contentSig, rather than recomputed from the source —
   * which spells some fields differently from the room and would read as unsaved on arrival.
   *
   * ⚠️ AND A STARTER DOODLE, WHICH IS KEPT NOWHERE. It is here for the other reason there is
   * nothing to lose: nobody has made anything yet — see loadStarter.
   */
  const [cleanAsk, setCleanAsk] = useState(() => (paintSession.arrivedSaved() ? 1 : 0))
  useEffect(() => paintSession.arrivalSeen(), [])
  useEffect(() => {
    if (cleanAsk) setBaseline(sigRef.current)
  }, [cleanAsk])
  useEffect(() => paintSession.setBaseline(baseline), [baseline])
  const unsaved = strokes.length > 0 && sig !== baseline

  const [draftRefused, setDraftRefused] = useState(false)
  const [autosave] = useState(() =>
    makeAutosave<unknown>(
      { write: (b) => drafts.write('paint', b), drop: () => drafts.drop('paint') },
      600,
      (ok) => setDraftRefused(!ok),
    ),
  )
  const [offer, setOffer] = useState<Draft<PaintDraft> | null>(null)
  /* for startFresh, which has a question of its own up while this one can go */
  const offerNow = useRef(offer)
  offerNow.current = offer
  const offerRef = useRef<HTMLDivElement>(null)
  const togetherRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let live = true
    autosave.pause()
    void drafts.read('paint', readPaintDraft).then((d) => {
      if (!live) return
      if (offerFor(d?.body ?? null, sigRef.current)) setOffer(d)
      else autosave.resume()
    })
    return () => {
      live = false
    }
  }, [autosave])
  /* ⚠️ NOT OVER A DRAWING THAT HAS IT. Coming back after a reload to one you were making with a friend,
     your lines came with theirs and the question stayed up. Bring it back then took the friend's newer
     lines off your page and no other. Its name and the guide are not in what a friend sends, so those
     are brought back here: see bringBack. */
  useEffect(() => {
    if (!party.on || !offer) return
    const { session, minion } = offer.body
    const page = { strokes, bg, layerNames, guides, fps, holds, hits, acts, poses, spells }
    if (!allHere(offer.body, page)) return
    /* or the next Tab is from the top of the page */
    if (offerRef.current?.contains(document.activeElement))
      togetherRef.current?.focus({ preventScroll: true })
    setOffer(null)
    setDocName((name) => name || (session.name ?? ''))
    /* ⚠️ a friend's drawing is not your body until you say so: see petAsk */
    if (minion && !petAsk) {
      if (strokes.some(isMine)) setPetStep((step) => step ?? { phase: 'pick' })
      else if (!petStep) setPetAsk(true)
    }
    say(`Your unsaved ${minion ? 'minion' : 'drawing'} is already here.`)
    autosave.resume()
  }, [
    party.on,
    offer,
    strokes,
    bg,
    layerNames,
    guides,
    fps,
    holds,
    hits,
    acts,
    poses,
    spells,
    petStep,
    petAsk,
    autosave,
  ])
  /* ⚠️ paintSession.restore() is the session the keep effect above wrote in this same commit —
     effects run in the order they are declared — so the draft and the in-memory copy are one
     object and cannot disagree about what the picture is */
  useEffect(() => {
    const now = paintSession.restore()
    /* not redone when it is turned on or off: it is about the last thing that was done to the page */
    const { on } = drawParty.getState()
    autosave.change(unsaved && now ? packPaintDraft(now, wizardOn, on) : null)
  }, [autosave, unsaved, sig, hidden, shapeAr, docName, wizardOn])
  /* the sync gave the kept copy another name: what is open here is that one, and so is what is
     being offered back (library/renamed.ts) */
  useEffect(
    () =>
      subscribeRenamed((now) => {
        setDocName((name) => nowCalled(now, name))
        setOffer((o) => {
          const name = o?.body.session.name
          if (!o || !name || nowCalled(now, name) === name) return o
          const session = { ...o.body.session, name: nowCalled(now, name) }
          return { ...o, body: { ...o.body, session } }
        })
      }),
    [],
  )
  /* the way a phone leaves a page is to hide it, so that is when the last change is written */
  useEffect(() => {
    const out = () => void autosave.flush()
    const whenHidden = () => {
      if (document.visibilityState === 'hidden') out()
    }
    window.addEventListener('pagehide', out)
    document.addEventListener('visibilitychange', whenHidden)
    return () => {
      window.removeEventListener('pagehide', out)
      document.removeEventListener('visibilitychange', whenHidden)
      out()
    }
  }, [autosave])
  useEffect(() => {
    if (!unsaved) return
    const ask = (e: BeforeUnloadEvent) => {
      void autosave.flush()
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved, autosave])
  useNoPullToRefresh()

  /** Kept for real: what is on the page is the new baseline, and its draft goes now, not later. */
  const markSaved = () => {
    /* ⚠️ from the ref: the name is asked for between the press and this, and a stroke a friend sent
       meanwhile is in what was just saved — `sig` from the press would call it unsaved at once */
    setBaseline(sigRef.current)
    paintSession.setBaseline(sigRef.current)
    autosave.change(null)
    void autosave.flush()
  }

  const bringBack = () => {
    if (!offer) return
    const { session: s, minion } = offer.body
    /* ⚠️ UNDOABLE, because the page may not have been empty — see offerFor */
    mark('bringing back what was not saved')
    setSel([])
    setBg(s.bg)
    setHidden(s.hidden)
    setLayer(0)
    const page = joinGuides({ strokes: s.strokes, layers: s.layerNames, guide: s.guide })
    setLayerNames(page.names)
    setGuides(page.guides)
    setHolds(s.holds ?? {})
    setReelEnd(0)
    setIds(freshIds())
    if (frame !== null) setFrame(0)
    setFps(s.fps ?? 8)
    setHits(s.hits ?? {})
    setActs(s.acts ?? {})
    setPoses(s.poses ?? {})
    setSpells(s.spells ?? {})
    setFreeAr(s.ratio ?? null)
    /* so keeping it again updates the picture it was an edit of, rather than making a second */
    setDocName(s.name ?? '')
    setStrokes(page.strokes)
    /* ⚠️ AND THE GUIDE, AT ITS LAST STEP. What was lost was a minion, and a picture without the
       guide leaves somebody looking for the button that makes it one — how they lost it */
    if (minion) {
      /* the question, if it was up, was about the page this has just replaced */
      setPetAsk(false)
      setPetStep({ phase: 'pick' })
    }
    setOffer(null)
    autosave.resume()
  }
  const startFresh = async () => {
    if (!offer) return
    const what = offer.body.minion ? 'minion' : 'drawing'
    const sure = await ask.confirm({
      title: `Throw away the unsaved ${what}?`,
      body: 'It cannot be brought back.',
      yes: 'Throw it away',
      no: 'Keep it',
    })
    /* ⚠️ or there is nothing left to throw away: a friend's drawing came with all of it, and what is
       saved by now is the page the two of you are on */
    if (!sure || !offerNow.current) return
    setOffer(null)
    void drafts.drop('paint').then(() => autosave.resume())
  }
  const offerWhen = offer ? whenKept(offer.at) : ''

  /**
   * ── Starter doodles (draw/starters.ts, draw/StarterStrip.tsx) ──────────────────────────────
   *
   * ⚠️ ONLY ON AN EMPTY PAGE, so a starter never lands on top of somebody's drawing and nothing
   * here ever has to ask "replace this?". A blank frame of a reel is not one, and neither is a page
   * with a paper colour or a guide layer: see nothingMade. Not while a draft is being offered back
   * (that question owns the paper), not while words are being typed onto it, and not while drawing
   * together: a stroke that was never given a name does not travel (see tellRoom), so a starter
   * would be on one screen and missing from everybody else's.
   *
   * ⚠️ FRAME 1'S HOLD AND ITS NAME COUNT ONLY WITH FRAMES OPEN, which is the only time either is on the
   * screen to say why there are no doodles. With Frames closed they are offered, and a pick keeps both.
   */
  const blank =
    nothingMade({
      strokes: strokes.length,
      paper: bg,
      reel,
      holds: frame !== null ? holds : {},
      guides,
      posed: frame !== null && !!poses['0'],
    }) &&
    !offer &&
    !typing &&
    !party.on
  /**
   * What a pick changes besides the picture, which Undo has to give back as well.
   *
   * ⚠️ A STEP HOLDS THE STROKES, THE LAYER NAMES AND THE PAPER, and that was all one Undo undid.
   * The page looked empty and was not as it had been: the next line still went on the starter's
   * layer, over empty ones nobody had made; the guide a minion opened was still open, so a Crystal
   * Tree picked next — Undo and pick again is the only way to look through the six — arrived as a
   * creature's body; and Clear, pick, Undo, Undo gave a minion back without its "acts like" and its
   * spells, which the pick had emptied.
   *
   * ⚠️ THE FRAMES' HOLDS AND NAMES ARE NOT IN HERE, because every step has the reel stamped on it (see
   * stampReel) and Undo and Redo put both back from that. Kept here as well, the names were a second
   * copy, and the one that was put back last.
   *
   * ⚠️ KEPT BESIDE THE HISTORY, NOT IN IT, and found by the stroke list itself. Undo and Redo hand
   * back the very array the step was made from, so "this list has just turned into that one" means
   * the pick was undone, or redone, and nothing else: a stroke, a Clear and a friend's line each
   * make a new list. The map holds its lists weakly, so an entry goes when the history lets go.
   *
   * ⚠️ THE GUIDE IS ONLY MOVED WHILE IT IS UP. Undo closes the one the pick opened, and sends the
   * one that was waiting for a body back to waiting; it never opens a guide somebody has closed.
   */
  type Around = {
    layer: number
    hidden: number[]
    name: string
    /** see Rig */
    named: number
    hits: Record<string, string>
    acts: Record<string, string>
    spells: Record<string, string>
    guide: PetStep | null
  }
  type Picked = { from: Stroke[]; before: Around; after: Around; baseline: string; said: Note }
  const picks = useRef(new WeakMap<Stroke[], Picked>())
  const setAround = useCallback((a: Around) => {
    setLayer(a.layer)
    setHidden(a.hidden)
    setDocName(nowCalledSince(a.named, a.name))
    setHits(a.hits)
    setActs(a.acts)
    setSpells(a.spells)
  }, [])
  const strokesWere = useRef(strokes)
  useEffect(() => {
    const was = strokesWere.current
    strokesWere.current = strokes
    const undone = picks.current.get(was)
    if (undone && undone.from === strokes) {
      setAround(undone.before)
      setPetStep((now) => (now ? undone.before.guide : null))
      /* or a kept picture, cleared and brought back past a pick, would read as unsaved work */
      setBaseline(undone.baseline)
      /* it says the doodle is on the page */
      setNote((now) => (now === undone.said ? null : now))
    }
    const redone = picks.current.get(strokes)
    if (redone && redone.from === was) {
      setAround(redone.after)
      if (redone.after.guide) setPetStep(redone.after.guide)
      setCleanAsk((n) => n + 1)
    }
  }, [strokes, setAround])
  /**
   * Put a starter on the page — the gallery's Open, for a picture nobody has kept.
   *
   * ⚠️ IT WRITES TO NO STORE. The strokes go on the page and that is all; the gallery, the
   * minions and the account hear of it only if somebody keeps it, under a name they type.
   *
   * ⚠️ NO NAME, DELIBERATELY. Both stores replace by name, so offering "Star Sprite" at Keep
   * would make the second remix silently overwrite the first.
   *
   * ⚠️ AND AN UNTOUCHED STARTER IS NOT UNSAVED WORK. cleanAsk re-reads the baseline once the
   * strokes have landed, so pressing one button and leaving asks nothing and leaves no draft to
   * be offered back; the first mark drawn on it makes it unsaved in the ordinary way.
   *
   * ⚠️ THE PAGE'S SHAPE IS LEFT AS IT IS. It is a choice somebody made about this page before
   * picking, and starterOn fits the doodle to the page rather than the reverse.
   *
   * ⚠️ AND WHAT FRAME 1 WAS GIVEN IS KEPT, its hold and its name, because with Frames closed the
   * doodles are offered over both. A hold or a name past frame 1 goes: it is left over from a blank
   * frame that has gone — see keepFirst. Frames and guide layers are not touched here at all, because
   * the doodles are not offered on a page that has any.
   */
  const loadStarter = (s: Starter) => {
    const on = starterOn(s, drawingRef.current.ratio, !!petStep)
    const said: Note = { text: starterNote(s) }
    const from = strokesNow.current
    const before: Around = {
      layer,
      hidden,
      name: docName,
      named: renamesSoFar(),
      hits,
      acts,
      spells,
      guide: petStep,
    }
    const after: Around = {
      layer: on.layer,
      /* a layer hidden on the last picture would hide this one's head — see the gallery's Open */
      hidden: [],
      name: '',
      named: 0,
      /* leftovers of whatever was on the page before it was emptied */
      hits: {},
      acts: {},
      spells: {},
      /* straight at its parts step: the body is already drawn, so the preview is moving and
         Walk it around works */
      guide: on.guide ? { phase: 'pick' } : null,
    }
    /* one Undo gives the empty page back, and the starters with it — see Around for the rest */
    mark(`starting from “${s.label}”`)
    picks.current.set(on.strokes, { from, before, after, baseline, said })
    /* all of `after` is set here, in the press; the effect above is for a Redo of it */
    strokesWere.current = on.strokes
    setSel([])
    setLayerNames(on.layerNames)
    setHolds(keepFirst(holds))
    setPoses(keepFirst(poses))
    setIds(freshIds())
    setAround(after)
    setStrokes(on.strokes)
    setCleanAsk((n) => n + 1)
    if (after.guide) {
      /* the room made ready the way startPetWizard makes it */
      setSelecting(false)
      if (frame !== null) goFrame(null)
      if (tool === 'text' || tool === 'fill') setTool('brush')
      setPetStep(after.guide)
    }
    setNote(said)
    /* clears only itself — see the same line in finishPet */
    window.setTimeout(() => setNote((now) => (now === said ? null : now)), 9000)
  }

  /**
   * Ask what to call it, offering the name it has.
   *
   * ⚠️ THE SYNC CAN RENAME IT WHILE THE BOX IS OPEN (library/renamed.ts). Keeping it under the name
   * that was offered then made one more, so that name back means the picture, whatever it is now.
   */
  const askName = async (box: { title: string; max: number; yes: string }) => {
    const place = renamesSoFar()
    const name = await ask.text({ label: 'Name', value: docName, ...box })
    return name === docName ? nowCalledSince(place, name) : name
  }

  const finishPet = async () => {
    /* ⚠️ offered back, so keeping an edited creature under its own name updates it */
    const name = await askName({
      title: 'What is your minion called?',
      max: PET_NAME_MAX,
      yes: 'Save minion',
    })
    if (!name) return
    /* ⚠️ NOTHING BELOW MAY WAIT FOR ANYTHING. The name and the way back have to land in one render
       — see goBackIfSent — and everything set after a single await still does */
    setDocName(name)
    const art = { ...drawingRef.current, name }
    /**
     * ⚠️ THIS ENDS IN TWO KEEPS, AND THE MESSAGE USED TO ASK ONLY ONE OF THEM. Finishing
     * a minion saves the drawing to the gallery AND the creature to the minions, which are
     * separate stores with separate caps and separate disks — and this read gallerySaved() to
     * decide whether a MINION had been kept. It can now say that the minion is yours while the
     * picture was refused, which is a real outcome and was previously reported as success.
     */
    const kept = saveArt(art)
    const made = savePet(name, art)
    /* the minion holds the drawing, so a kept minion is a kept picture: its draft can go */
    if (made) markSaved()
    setPetStep(null)
    const onDisk = gallerySaved() && petsSaved()
    /* the sentences live in madeNote, where they can be asked about without a page */
    const said = madeNote({
      made: made?.name ?? null,
      petTrouble: petsTrouble(),
      pictureKept: !!kept,
      pictureTrouble: keepTrouble(),
      onDisk,
    })
    setNote(said)
    /**
     * ⚠️ NINE SECONDS FOR ALL OF THEM NOW, because the clean one carries a link — six was long
     * enough to read "find them in 🐾 Minions" and short for reading it AND reaching for it.
     *
     * ⚠️ AND IT CLEARS ONLY ITSELF. Anything else said in those nine seconds — a Keep, the text
     * tool's instructions — is a different note, and this timer wiping it early would take the
     * newer sentence down on the older one's schedule.
     *
     * ⚠️ AND IT RUNS WHEN THE ERRAND GOES BACK TOO. Off the canvas going back unmounts this room
     * and the timer has nothing left to clear; on the canvas Paint stays open beside Games, and
     * returning before the timer was set left "find them in 🐾 Minions" there until something
     * else was said.
     */
    window.setTimeout(() => setNote((now) => (now === said ? null : now)), 9000)
    /**
     * ⚠️ ONLY WHEN IT ALL WORKED, because every other outcome is a sentence somebody has to read.
     * A minion that is yours while the picture was refused, or a browser out of room, is a real
     * result and the note is the only place it is said — leaving the page would take the warning
     * with it. On a clean finish the note says "find them in 🐾 Minions", which is a direction
     * nobody needs when they are already standing there.
     */
    if (made && kept && onDisk) goBackIfSent('minion')
  }

  /**
   * The pet as it stands, for the strip at the top of the guide and every readout under it.
   *
   * ⚠️ MEMOISED ON WHAT A PET IS MADE OF, and it matters: PetView reads the rig out of the
   * drawing, which walks every stroke twice, and this component re-renders on every pointermove
   * of a drag. Keyed on the committed strokes means it rebuilds when you finish a stroke rather
   * than while you are making one — which is also when there is anything new to show.
   */
  const petPreview = useMemo(
    () => ({ ...drawingRef.current }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [strokes, layerNames, bg, fps, hits, acts, poses, spells, guides, holds],
  )

  /**
   * How many of its named parts this creature may use in the park, and which are asleep.
   *
   * ⚠️ READ THE WAY THE PARK READS IT — wins by name, through the store — so a minion being
   * edited here gets the slots it has earned, and a new one, whose name has won nothing, gets
   * four. Paint asked nothing for a long time, which made every fight readout below a promise
   * about a creature with no budget at all. See budget.ts.
   *
   * ⚠️ THE NAME IS docName, which is what Save minion offers back — so it is the creature this
   * drawing will be kept as unless somebody changes the name when it asks.
   */
  const petWins = useSyncExternalStore(
    subscribeWins,
    () => winsWith(docName),
    () => 0,
  )
  /* ⚠️ one walk of the rig for every reading below — rigOf goes through every stroke */
  const petRig = useMemo(() => rigOf(petPreview), [petPreview])
  const petBudget = useMemo(() => budgetFrom(petRig, petWins), [petRig, petWins])
  const petAllowed = petBudget.allowed
  /**
   * The selected layer is a part the park will not use.
   *
   * ⚠️ SAID ON THE BOARD RATHER THAN LEFT BLANK. The hit's reach and the tell's wind-up are read
   * out while you draw them, and an asleep one has neither — a readout that simply went away
   * would look like the stroke had not counted, which is the opposite of what happened.
   */
  const layerAsleep = !!petStep && sleeping(petBudget).some((p) => p.layer === layer)

  /**
   * ⚠️ REBUILT FROM THE PICKERS EVERY TIME, which is what makes the colour and the size live:
   * the pending stroke is never stored, it is derived, so changing a swatch changes the words on
   * the paper on the next repaint without anything having to remember to tell it.
   */
  const pendingText = (): Stroke | null => {
    if (!typing) return null
    const [x0, y0, x1, y1] = typing.line
    return {
      t: 'text',
      c: colour,
      a: alpha,
      w: width,
      k: symmetry,
      e: echo,
      l: layer,
      f: frameForNew(),
      x: typing.words,
      /* ⚠️ exactly the line you dragged. Size and angle are the drag, and after it is placed
         they are the selection handles — which is two ways of saying "drag it", rather than a
         third set of buttons doing the same job worse. */
      p: [x0, y0, x1, y1],
    }
  }

  useEffect(() => {
    if (!typing) return
    live.current = pendingText()
    preview()
    /**
     * ⚠️ Pressing a swatch moves the focus onto that button, so the next letter would be typed
     * into nothing. Taking it back on every picker change is what lets the colour be chosen
     * mid-word — which is the whole reason the words are live in the first place.
     *
     * ⚠️ preventScroll, AND IT IS THE WHOLE BUG — reported as text that "doesn't anchor where
     * i drew the line to". Focusing an element scrolls the page to bring it into view, and this
     * one sits above the paper in the document, so the browser scrolled UP and the paper moved
     * 371 measured pixels DOWN the viewport at the instant the drag ended. The words were always
     * at the right fraction of the canvas; the canvas was no longer where the line had been drawn.
     * React's autoFocus does the same thing and takes no options, which is why it is gone.
     */
    typeBox.current?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typing, colour, alpha, symmetry, echo])

  const placeText = () => {
    const s = pendingText()
    setTyping(null)
    if (!s || !s.x?.trim()) {
      live.current = null
      preview()
      return
    }
    /**
     * ⚠️ IT ARRIVES SELECTED, with the select tool on. Asked for directly, and it is the right
     * answer to both of the things buttons were doing badly: the corner handles resize it and the
     * knob turns it, so the size and the angle you dragged are a starting point rather than a
     * decision you are stuck with. commit appends, so the new stroke is at the end of the list as
     * it stands now.
     */
    const at = strokes.length
    commit({ ...s, x: s.x.trim().slice(0, 240) })
    setSel([at])
    setSelecting(true)
  }

  /**
   * A text box does not outlive the tool that opened it.
   *
   * ⚠️ AN EMPTY ONE WAS A DEAD END. Draw a line, type nothing, press ⚬ Select: you land in
   * select mode with an invisible field still holding the focus, so every key you press goes into
   * a text box you cannot see and the effect beside pendingText keeps taking the focus back.
   * Reported as being stopped from switching to select mode, and it is — the mode changed, the
   * keyboard did not.
   *
   * ⚠️ IT PLACES RATHER THAN DISCARDS, because placeText already draws the distinction: words
   * are committed, an empty box is thrown away. Walking off mid-word should not lose the word.
   *
   * ⚠️ ONLY THE TOOL AND THE MODE. Colour, size, opacity and the effects deliberately do NOT
   * end it — being able to change those while the words are still live is the whole reason this is
   * a live text box rather than the browser prompt it replaced.
   */
  useEffect(() => {
    if (!typing) return
    if (tool !== 'text' || selecting) placeText()
    /* ⚠️ not on `typing`: this reacts to LEAVING, and listing it would fire the moment a box
       opens. eslint cannot see that distinction. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, selecting])

  const dropText = () => {
    setTyping(null)
    live.current = null
    preview()
  }

  /**
   * How the text tool works, up for as long as it is the tool.
   *
   * ⚠️ ON THE TOOL AND NOT ON THE TYPING. Put up when a text box opened, it added a line to
   * the page at the exact moment the drag finished — reflowing everything below the paper while
   * the hand was still moving. Tied to the tool, the layout settles when you press T, and the
   * instructions are readable BEFORE you drag, which is when they are any use.
   */
  useEffect(() => {
    if (tool !== 'text') return
    setNote({
      text: 'Drag a line for the size and angle, then type. Shift+Enter for a new line, Enter to place.',
    })
    return () => setNote(null)
  }, [tool])

  /** what the wizard has understood so far, in the pet's own words */
  /* ⚠️ the word you typed, deduped by what it does — see the same note in PetsRoom */
  const petParts = [
    ...new Map(
      layerNames
        .map((n, i) => ({ n: (n ?? '').trim(), i }))
        /* ⚠️ and not a guide layer: one you had called "wing" is a sketch of a wing, and the
           creature has none — see drawingRef, which is what it is made from */
        .filter((x) => x.n && !guides.includes(x.i) && strokes.some((k) => (k.l ?? 0) === x.i))
        .map((x) => [
          kindOf(drawingRef.current, x.i),
          `${x.n.toLowerCase().slice(0, 18)} ${PART_DOES[kindOf(drawingRef.current, x.i)]}`,
        ]),
    ).values(),
  ]

  /**
   * What this creature could fight with.
   *
   * ⚠️ THE ROOM SAID WHAT EVERY PART DOES AND NOT WHAT ANY OF THEM IS FOR. "head bobs and
   * tilts, wing flaps" is the whole answer for a creature that only ever stands in a corner, and
   * no answer at all for one you are drawing to take into a scrap — you had to keep it, adopt it,
   * open the games tab and press things to find out that a tail is your long one. The rig was
   * invisible until the preview existed; the move list was invisible until this did.
   *
   * ⚠️ IT NAMES THE DIRECTIONS, because that is the part nobody would guess: which of your
   * parts answers up, and which answers down, is decided by what you drew rather than by you.
   */
  /**
   * A part painted over something it usually sits behind.
   *
   * ⚠️ SAID, NOT SORTED. Layer order is paint order and paint order is a choice somebody made
   * while drawing — a tail crossing in front of the body may be exactly the creature they meant.
   * The arrows to fix it are already on the layer row; the only thing missing was knowing to look.
   */
  const petStack = useMemo(() => inFrontOfOrder(petPreview)[0] ?? null, [petPreview])

  /**
   * The frame that actually becomes your creature.
   *
   * ⚠️ WHERE AND HOW BIG YOU DRAW IS THROWN AWAY, and nothing said so. A creature is cropped to
   * its own ink and then drawn at one fixed height wherever it appears, so a tiny sketch in a
   * corner and a huge one filling the page come out identical — which is exactly right, and
   * exactly the thing that reads as "drawing in different sizes isn't representing what your guy
   * will look like". Showing the crop turns an invisible rule into a rectangle.
   *
   * ⚠️ ONLY WHILE MAKING A MINION. On an ordinary drawing there is no creature and the frame
   * would be a box around your picture for no reason.
   */
  /* ⚠️ held in a ref as well, so blit can place the frame without re-rendering — see placeCrop */
  const cropAt = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null)

  const petCrop = useMemo(() => {
    /**
     * ⚠️ THE BODY, NOT THE BITMAP — AND THAT IS A CORRECTION. This framed the whole picture,
     * which is the box the CANVAS has to be, and a canvas has to hold whatever you can swing. So
     * the moment somebody drew a hit layer across the page the frame became the page, and the
     * one thing it was there to show — how big your creature is — was gone. Reported in those
     * words: "even though there is a hitbox outline on the canvas it turns into full outline
     * most of the time after im done drawing i think because of the hit or spell layers".
     *
     * ⚠️ AND THE BODY IS THE USEFUL FACT ANYWAY, because it is the one the GAME asks. It is what
     * bodyRatio measures, so it is the size you are drawn at and the target anybody has to reach
     * to hit you — see notBodyLayers. A swing drawn past it is still thrown; it is just not part
     * of what you are, which is exactly what the frame now says by leaving it outside.
     *
     * ⚠️ UNPADDED, for the same reason bodyRatio is: this is what an enemy has to reach, not
     * what the canvas has to hold.
     */
    const b = petStep ? inkBox(petPreview, notBodyLayers(petPreview), false) : null
    if (!b) return null
    /* ⚠️ HELD INSIDE THE PAGE. inkBox pads out past the ink, and past the paper with it, so an
       unclamped frame hangs off the board — where the board's own overflow clips it and takes the
       label with it. The part off the page is not paper anyway. */
    const at = (v: number) => Math.max(0, Math.min(1, v))
    return { x0: at(b.x0), y0: at(b.y0), x1: at(b.x1), y1: at(b.y1) }
  }, [petStep, petPreview])

  /* ⚠️ mirrored into a ref so blit can place the frame at the zoom and pan it already knows,
     without this memo having to become a dependency of the thing that paints sixty times a
     second — see placeCrop */
  cropAt.current = petCrop
  useEffect(() => {
    placeCrop()
  }, [petCrop, placeCrop])

  /**
   * A ruler for the one layer nobody can see the rules of.
   *
   * ⚠️ NOBODY HAS EVER DRAWN ONE. Across the thirteen drawings on this machine there is not a
   * single `hit` layer — the feature for drawing your own attack is a feature nothing uses, and
   * the owner said why: "it doesnt make sense to add a horn/wings or things i dont want but i
   * lack in ability now", and "there isnt too much space to draw outside of your guy if thats
   * what is supposed to happen". The second half of that is the real barrier. You are asked to
   * draw in the empty space around a creature with no idea where the scale starts, where it
   * ends, or whether what you have drawn counts as long.
   *
   * ⚠️ SO THE RULE IS DRAWN ON THE PAPER. Reach is measured from the middle of the BODY, in
   * body-heights, and it stops mattering past a point — so the middle gets a line and the point
   * gets a line, and the space between them is the whole of what "further reaches further"
   * means. A rule you can see is a rule you can aim at.
   *
   * ⚠️ AND THE NUMBERS COME FROM THE SAME SUM drawnAttacks USES, budget and all, so the far mark
   * and the "reach · hits for" beside it are measured against the same parts — see reachRuler.
   * It is told which layer it stands over, because that one is never body, even asleep: counted
   * in, an asleep hit's own slash moved the marks away from the pen as it drew.
   */
  const hitGuide = useMemo(() => {
    if (!petStep) return null
    if (kindOf(petPreview, layer) !== 'hit') return null
    return reachRuler(petPreview, petAllowed, layer)
  }, [petStep, layer, petPreview, petAllowed])

  /**
   * And what the hit you have drawn so far is actually worth.
   *
   * ⚠️ ASKED FOR IN THOSE WORDS — "a balanced stat mechanic that showed you live as you draw
   * it". This is the cheapest true version of that: the move table already falls out of the
   * drawing on every stroke, so the attack you are drawing has a reach and a bite right now and
   * nothing was showing them until you left the canvas.
   */
  /* ⚠️ the park's move table, budget and all — see petBudget. An asleep hit has no move to read. */
  const hitNow = useMemo(() => {
    if (!hitGuide || layerAsleep) return null
    const drawn = movesOf(petPreview, petAllowed).find((m) => m.from === 'hit')
    return drawn ? { reach: drawn.reach, bite: drawn.bite } : null
  }, [hitGuide, layerAsleep, petPreview, petAllowed])

  /**
   * And what the wind-up you have drawn so far costs, while you are drawing it.
   *
   * ⚠️ THE SAME ANSWER hitNow GIVES, FOR THE OTHER STAGE. A tell's whole mechanic is that a
   * bigger pose is a slower one, and nothing about that is visible while you draw — which is
   * the complaint the hit readout exists because of, in the same words: "a balanced stat
   * mechanic that showed you live as you draw it".
   *
   * ⚠️ IN MULTIPLES OF WHAT IT WOULD HAVE BEEN, not in seconds, for the reason spellSays gives
   * about its own numbers: "twice as long" is a thing somebody can check by drawing and 0.18 is
   * not. movesOf has already applied the tell, so what it would have been is this less the
   * slow it bought.
   */
  const tellNow = useMemo(() => {
    if (!petStep) return null
    const kind = kindOf(petPreview, layer)
    if (kind !== 'tell' && kind !== 'after') return null
    if (layerAsleep) return ASLEEP_HERE
    /* ⚠️ BOTH BUDGETED, OR NEITHER: the stages and the moves have to be read off the same parts,
       or an asleep follow-through's hang is divided into moves that never had it */
    const s = stagesOf(petPreview, petAllowed)
    const a = movesOf(petPreview, petAllowed)[0]
    if (!a) return null
    /* ⚠️ A READOUT THAT CANNOT BE COMPUTED SAYS NOTHING, rather than saying NaN. This printed
       "knocks back NaN×" on every stroke for a while, which is worse than an empty corner: a
       number nobody can act on next to a stroke somebody just made reads as the drawing being
       wrong rather than the badge. Everything below goes through this. */
    const times = (now: number, was: number) =>
      was > 0.001 && Number.isFinite(now) && Number.isFinite(was) ? now / was : null
    if (kind === 'tell') {
      const t = times(a.live[0] * a.span, a.live[0] * a.span - s.slow)
      return t === null ? null : `winds up ${t.toFixed(1)}× as long`
    }
    /* ⚠️ THE RECOVERY SAYS BOTH HALVES OF ITS TRADE, because unlike the wind-up it has a buy as
       well as a cost — and a readout that showed only what it cost would make the stage look
       like a straight penalty while you drew it. */
    const open = a.span - a.live[1] * a.span
    const t = times(open, open - s.hang)
    if (t === null || !Number.isFinite(s.push)) return null
    return `open ${t.toFixed(1)}× as long · knocks back ${s.push.toFixed(1)}×`
  }, [petStep, layer, layerAsleep, petPreview, petAllowed])

  /* ⚠️ the six the PARK will build, so an asleep hit is not one of them — see petBudget */
  const petMoves = useMemo(() => {
    const table = movesOf(petPreview, petAllowed)
    return table.length ? table : null
  }, [petPreview, petAllowed])

  /**
   * What this drawing would be if somebody stood it up in the park.
   *
   * ⚠️ THE PARK ALREADY SAYS THIS AND THE PLACE YOU DRAW DID NOT. Size, health, pace, nerve and
   * the range it fights at are all read out of the picture — and the one room where you can still
   * change the picture was the one room that never mentioned them. Asked for twice, in those words:
   * the more you can see of what everything will be, the better.
   *
   * ⚠️ THE SAME temperOf THE BOSS IS BUILT FROM, not a second reading of the drawing. A sentence
   * that could disagree with the creature it describes is worse than no sentence.
   *
   * ⚠️ MEMOISED with the move table beside it: it walks every stroke through rigOf twice.
   */
  /**
   * What the spell layer is doing, in words, or null when there is not one.
   *
   * ⚠️ SAID IN MULTIPLES OF "AS IT WOULD HAVE BEEN", not in pet-heights, because that is
   * what the number IS — a drawn footprint scales the cast the creature was already going to
   * throw. "Half again as far" is a thing somebody can check by drawing; "1.4" is not.
   */
  const petSpell = useMemo(() => castShapeOf(petPreview), [petPreview])

  /**
   * Which of the fight layers this creature actually has, and which it has not.
   *
   * ⚠️ THE GAPS ARE THE INSTRUCTIONS. A row of buttons says what you could press; this says
   * where you have got to, and "○ after" is the only thing in the room that tells somebody a
   * follow-through is a thing they have not drawn yet. It reads the same kinds the rig reads, so
   * it cannot disagree with what the creature will actually do.
   *
   * ⚠️ AND `down` IS IN IT THOUGH IT IS NOT A LAYER, because from where somebody is standing it
   * is the same question — "what can this creature do that I have not drawn". That it lives on a
   * frame rather than a layer is an implementation detail they should not have to hold. A frame
   * is not a part, so the budget never puts it to sleep.
   *
   * ⚠️ AND A DRAWN LAYER THE PARK WILL NOT USE IS ASLEEP, NOT ✓ — see fightRow.
   */
  const petFight = useMemo(
    () => [
      ...fightRow(petRig, petAllowed),
      {
        word: 'down pose',
        state: poseFrame(petPreview, 'down') >= 0 ? ('awake' as const) : ('none' as const),
      },
    ],
    [petRig, petAllowed, petPreview],
  )
  /* the one line under "So far:" when the park will not use everything drawn — see asleepLine */
  const petAsleep = useMemo(() => asleepLine(petBudget), [petBudget])

  const petBoss = useMemo(() => {
    const t = temperOf(petPreview)
    /* ⚠️ the whole Temper now, not three fields off it. whyCasts and swapRanged read the dials
       — that is the rule they follow, and picking fields here would decide for them which. */
    return { ...t, says: saysOf(t) }
  }, [petPreview])

  /** One sentence in the room's own note, which clears only itself — see the same line in finishPet. */
  const tell = (text: string) => {
    const said: Note = { text }
    setNote(said)
    window.setTimeout(() => setNote((now) => (now === said ? null : now)), 9000)
  }

  /**
   * Put a kept picture, or a shot file, on the board in place of what is there.
   *
   * ⚠️ ONE WAY TO OPEN A PICTURE. This was the body of the gallery's Open button, and a shot file
   * needs every line of it. Two copies is how the names, then the moves, then the shape were each
   * found missing from one of them.
   */
  const openArt = (art: Drawing, name: string) => {
    /**
     * ⚠️ OPENING A PICTURE BROUGHT BACK ITS STROKES AND NOTHING ELSE, and the
     * missing part was the layer NAMES. They saved correctly the whole time —
     * the gallery holds them, packDrawing writes them, readDrawing reads them
     * — they simply were not put back on the board, so every creature you
     * reopened had its parts again and no idea what any of them were. Reported
     * as the names not saving, which is what it looks like from the outside
     * and is the one thing that was never true.
     *
     * ⚠️ AND THE REST OF THE BOARD IS THE PICTURE'S TOO. Frames a second
     * belongs to the drawing that was made at it. Which layers are switched
     * off does NOT travel with a picture (see the party handler, same rule),
     * but the ones you had hidden refer to a drawing that is no longer here —
     * left alone, layer 2 of whatever you just opened comes back invisible and
     * reads as content that failed to load. A selection and an active layer
     * belonging to the old picture are stale in exactly the same way.
     */
    mark(name ? `opening “${name}”` : 'opening that picture')
    /* its guide layers go back among the strokes, marked — see joinGuides */
    const page = joinGuides(art)
    setBg(art.bg)
    setSel([])
    setHidden([])
    setLayer(0)
    setLayerNames(page.names)
    setGuides(page.guides)
    setHolds(art.holds ?? {})
    setReelEnd(0)
    setIds(freshIds())
    /* ⚠️ AND AT ITS FIRST FRAME. The one you were on belongs to the picture that has gone, exactly as
       the layer and the selection do: on frame 6, a picture with two frames opened as a blank page
       with "7 / 7" beside it, which looks like a picture that failed to load. */
    if (frame !== null) setFrame(0)
    if (art.fps) setFps(art.fps)
    /* ⚠️ AND ITS MOVES. The shapes are part of what was made, the same way
       the layer names are — opening a creature to find its slam had gone back
       to a swipe is the "names not saving" bug in a second place. */
    setHits(art.hits ?? {})
    setActs(art.acts ?? {})
    setPoses(art.poses ?? {})
    setSpells(art.spells ?? {})
    /* ⚠️ AND ITS SHAPE. A drawing's ratio is its proportions; opening it onto
       whatever shape this window happens to be was the same stretch as
       resizing — see freeAr. */
    if (art.ratio > 0.05 && art.ratio < 20) setFreeAr(art.ratio)
    /* so keeping it again updates this picture rather than making a second */
    setDocName(name)
    setStrokes(page.strokes)
  }

  /** what the gallery menu last said about bringing something in, under its list */
  const [menuSays, setMenuSays] = useState('')
  useEffect(() => {
    if (!galleryOpen) setMenuSays('')
  }, [galleryOpen])

  /**
   * A kept picture as a layer on top of this one — see importLayer, which decides and refuses.
   *
   * ⚠️ THE TOOL STAYS IN YOUR HAND. The layer you are on becomes the new one, because what arrives
   * is what you are about to work on; nothing else about the room moves.
   */
  const bringIn = (item: Art) => {
    if (party.on) return setMenuSays(NOT_TOGETHER)
    const got = importLayer(
      { page: { strokes, names: layerNames, guides }, ratio: drawingRef.current.ratio, frame },
      { ...item.art, name: item.name },
      drawParty.mark,
    )
    if ('why' in got) return setMenuSays(got.why)
    mark(`adding “${item.name}”`)
    setSel([])
    setStrokes(got.page.strokes)
    setLayerNames(got.page.names)
    setLayer(got.layer)
    const made = got.layer + 1 - Math.max(layers, 1)
    setMenuSays(`“${item.name}” is on ${made > 1 ? `${made} new layers` : 'a new layer'}.`)
  }

  /**
   * A shot file, opened like a kept picture.
   *
   * ⚠️ IT READS AS UNSAVED UNTIL IT IS KEPT, which is why this does not say so the way the gallery's
   * Open does: nothing on this site holds it yet, and leaving would lose it.
   *
   * ⚠️ AND IT NEVER TAKES A NAME YOU ARE USING. Keep replaces by name, so a friend's shot called
   * "walk" would take the place of your own the moment you pressed it — see freeName.
   */
  const openShot = async (file: File) => {
    const d = await readShotFile(file)
    if ('why' in d) return setMenuSays(d.why)
    const name =
      d.name === 'Untitled'
        ? ''
        : freeName(
            d.name,
            saved.map((a) => a.name),
          )
    openArt(d, name)
    setMenuSays(`Opened ${name ? `“${name}”` : 'it'}. Press Keep to add it to your gallery.`)
  }

  /** Take the layer you are on out of the picture and trace over it, or put it back in. */
  const toggleGuide = () => {
    const on = !guides.includes(layer)
    mark(on ? `making ${nameOf(layer)} a guide` : `putting ${nameOf(layer)} back into the picture`)
    runLayerOp({ k: 'guide', i: layer, on }, true)
  }

  /** How many ticks the frame you are on stays up. One pick is one step to undo. */
  const setHold = (n: number) => {
    const f = frame ?? 0
    mark(`how long frame ${f + 1} stays`)
    runLayerOp({ k: 'ticks', f, n }, true)
  }

  /**
   * The morph studio's Bake to frames: the pictures it was playing, as this drawing's reel.
   *
   * ⚠️ ONE UNDO, WITH THE SPEED IN IT. A bake changes the strokes, the holds, the poses and how fast
   * it plays, and a step only ever held the first three — so undoing one would have brought the old
   * frames back running at the studio's speed.
   *
   * @returns a sentence for the studio to say, or null when it is done and the studio has closed
   */
  const bake = (how: BakeHow): string | null => {
    if (party.on) return NOT_TOGETHER
    const made = bakeMorph(drawingRef.current, how, drawParty.mark)
    if ('why' in made) return made.why
    mark('baking the morph')
    const was: Reel = { ...reelNow.current, fps }
    setPast((p) => stampReel(p as Kept[], was))
    const page = joinGuides(made)
    setSel([])
    setStrokes(page.strokes)
    setLayerNames(page.names)
    setGuides(page.guides)
    setHolds(made.holds ?? {})
    setPoses(made.poses ?? {})
    setReelEnd(0)
    setIds(freshIds())
    goFrame(0, made.fps)
    setMorphing(null)
    /* back to the button that opened it, as ← Back to drawing does */
    window.setTimeout(() => morphOpener.current?.focus(), 0)
    return null
  }

  const addLayer = () => {
    if (layers >= MAX_LAYERS) return
    /* ⚠️ the wizard's part button marks and this one did not, so the same action — adding a
       layer — was undoable from one path and not from the other, and this is the common one */
    mark('a new layer')
    runLayerOp({ k: 'add' }, true)
    /* ⚠️ Only the person who pressed it moves to the new layer — see applyLayerOp. Taking a
       peer's brush off what they were drawing on is not sharing, it is interfering. */
    setLayer(layers)
  }
  /**
   * Move a layer past its neighbour, taking its strokes with it.
   *
   * ⚠️ A LAYER IS A NUMBER ON A STROKE, not a container — see Stroke.l — so reordering is a swap
   * of that number on both sides rather than moving anything. The name, the hidden flag and which
   * layer you are drawing on all follow, or the row you just moved would be wearing its
   * neighbour's label.
   *
   * ⚠️ `s.l ?? 0` everywhere, because absent means the bottom layer. Comparing s.l directly would
   * quietly leave every stroke from before layers existed behind on layer zero.
   */
  /**
   * Dragging one layer onto another pours it in.
   *
   * ⚠️ THE ROW IS THE HANDLE, not a separate grip, because the row is already the thing you
   * point at to choose a layer — and a merge is "put this one into that one", which is a sentence
   * about two rows. Asked for directly.
   *
   * ⚠️ ONE OP. A move followed by a remove would be two ops off one handler, both reading the
   * stack as it was before either — see the note on `add` in layerOps.
   */
  const [dragLayer, setDragLayer] = useState<number | null>(null)
  const mergeLayer = (i: number, into: number) => {
    if (i === into) return
    /* ⚠️ SAID, BECAUSE THE OP ONLY REFUSES. One way round publishes the sketch and the other takes
       what you drew out of the picture; neither is what a pour looks like it does */
    if (guides.includes(i) !== guides.includes(into)) {
      tell('A guide layer cannot be poured into a drawing layer.')
      return
    }
    /**
     * ⚠️ MARKED, LIKE EVERY OTHER MUTATION. The history is a snapshot of the strokes and the
     * layer names, and mark() is the only thing that pushes one — so without this a merge was not
     * undoable at all. Worse than nothing happening: the last snapshot in the list is from before
     * whatever you did BEFORE the merge, so one press of Undo took that away as well, and a stale
     * redo survived a merge that had invalidated it.
     */
    mark(`pouring ${nameOf(i)} into ${nameOf(into)}`)
    runLayerOp({ k: 'merge', i, into }, true)
  }

  const moveLayer = (i: number, dir: 1 | -1) => {
    const to = i + dir
    if (to < 0 || to >= layers) return
    /* ⚠️ and reordering is a mutation too — it rewrites `l` on every stroke of two layers, so
       leaving it out of the history left a redo list a reorder had already made wrong */
    mark(`moving ${nameOf(i)}`)
    runLayerOp({ k: 'move', i, to }, true)
  }

  /**
   * Remove a layer and everything drawn on it.
   *
   * ⚠️ ASKS FIRST WHEN THERE IS SOMETHING TO LOSE. Undo DOES bring it back now — the history
   * is a snapshot one, so a layer and its forty strokes come back in one press — but a question
   * before deleting forty strokes is still worth asking, and the history is forty steps deep
   * rather than forever. An empty layer is nothing to lose and goes without a question.
   *
   * ⚠️ Everything above it shifts DOWN a number, or the strokes on those layers would be
   * pointing at a layer that is no longer there and would all collapse onto the bottom.
   */
  const removeLayer = async (i: number) => {
    if (layers <= 1) return
    const count = strokes.filter((st) => (st.l ?? 0) === i).length
    /**
     * ⚠️ ASKS FIRST WHEN THERE IS SOMETHING TO LOSE. An empty layer goes without a question.
     *
     * ⚠️ AND UNDO *CAN* BRING IT BACK — this comment said the opposite until today, and it had
     * been wrong since `9230dab` ("undo remembers the picture, not just the last stroke", 15 Sep
     * 2026) made the history a snapshot forty steps deep. It used to step back one stroke at a
     * time, which is where "forty strokes is forty presses away even in principle" came from; a
     * `Step` now carries the whole stroke array, the layer names and the background, and `restore`
     * assigns them, so a deleted layer comes back in ONE press.
     *
     * The question stays anyway, and for a better reason than the one it had: undo is a different
     * room's worth of attention away. Losing a layer you did not mean to lose is only cheap if
     * you NOTICE, and the glyph that does it is 24px wide next to three others.
     *
     * The question is asked HERE and not at the other end: the peer is being told what happened,
     * and asking them to approve a decision somebody already made is how you get two different
     * pictures, which is the thing this travels to prevent.
     *
     * ⚠️ AND A FRIEND CAN CHANGE THE STACK WHILE IT IS UP. Layer 2 when it was asked can be a
     * different layer when it is answered, or have forty more strokes on it than the question
     * said, so the layer is looked at again — see layerMark. The count above came from the press.
     */
    if (count) {
      const which = () => layerMark(strokesNow.current, namesNow.current, i)
      const asked = which()
      const sure = await ask.confirm({
        title: `Delete ${nameOf(i)} and the ${count} ${count === 1 ? 'stroke' : 'strokes'} on it?`,
        /* ⚠️ said only when it is true for everybody looking. Undo puts the whole layer back here,
           and gives a friend back only the strokes on it that were yours — see tellRoom. And not
           under a layer that is switched off: that one moves down a number, Undo moves it back up
           without its switch, and the wrong layer is left off — the one it brought back, if they
           were neighbours. */
        body: party.on || hidden.some((h) => h > i) ? undefined : 'Undo brings it back.',
        yes: 'Delete layer',
        no: 'Keep it',
        /* the top layer's ✕ goes with its row, and then the keyboard goes to the layer you are
           left on; any other's stays, and is the one that slid down into its place */
        backTo: () =>
          wrap.current?.querySelector<HTMLElement>('.paint-layer-pick[aria-pressed="true"]') ??
          null,
      })
      if (!sure) return
      if (which() !== asked || layerCount(pageRef.current) <= 1) {
        say('The layers changed, so nothing was deleted.')
        return
      }
    }
    mark(`removing ${nameOf(i)}`)
    setSel([])
    runLayerOp({ k: 'remove', i }, true)
  }

  /**
   * Call a layer something, or nothing.
   *
   * ⚠️ BOTH VOCABULARIES IN THE HINT, because a layer name decides two different things and this
   * text only knew about one of them. mapOf shipped the day `pond` started meaning somewhere you
   * can walk, and the only place the words are ever offered still listed parts of a creature. The
   * map half of that vocabulary is now the stamp maker's pickers, where a kind is chosen rather
   * than typed.
   *
   * ⚠️ AN EMPTY NAME IS AN ANSWER AND CANCEL IS NOT ONE: cleared, it is "Layer 2" again.
   */
  const renameLayer = async (i: number) => {
    const which = () => layerSelf(strokesNow.current, namesNow.current, i)
    const asked = which()
    const to = await ask.text({
      title: 'Name this layer',
      label: 'Name',
      value: layerNames[i] ?? '',
      max: LAYER_NAME_MAX,
      mayBeEmpty: true,
      hint: 'Wing, head, leg, tail, ear, eye, arm or antenna makes it move in Minions. Pond, trees, rocks, hedge or clearing makes it a place on a map, and a number after it is how high you stand on it. Leave it empty for no name.',
      yes: 'Rename',
    })
    if (to === null) return
    if (which() !== asked) {
      say('The layers changed, so nothing was renamed.')
      return
    }
    mark(`renaming ${nameOf(i)}`)
    runLayerOp({ k: 'name', i, name: to.slice(0, LAYER_NAME_MAX) }, true)
  }

  /**
   * ⚠️ Starting an animation puts you on frame 1, not frame 0.
   *
   * Everything already drawn has no frame, so it shows on all of them — it has become the
   * background. Landing on frame 0 would invite you to draw the first pose ON TOP of that shared
   * background with no way to tell them apart afterwards, whereas frame 1 makes "the bit that
   * stays" and "the bit that moves" two different places from the first stroke.
   */
  /**
   * Move the room's reel: which frame is showing, and how fast it plays back.
   *
   * ⚠️ SENT FROM THE BUTTON, not from an effect watching `frame`. The play loop writes the
   * frame every tick, so anything watching the value would broadcast a message per frame per
   * person — and an effect would also fire on a frame that ARRIVED, sending it straight back.
   * Only a press travels, which makes both problems not exist rather than guarded against.
   */
  const goFrame = (next: number | null, nextFps = fps) => {
    setPlaying(false)
    setFrame(next)
    /* a blank last frame is only there while you are working on the reel — see reelEnd */
    if (next === null) setReelEnd(0)
    if (nextFps !== fps) setFps(nextFps)
    drawParty.reel(next, nextFps)
  }

  /**
   * ⚠️ IT USED TO OPEN ON FRAME 2. `Math.max(1, frames)` is index 1 on a drawing that has no
   * frames yet, so pressing 🎬 Frames read "2 / 2" and left a frame 1 that nobody had made —
   * asked directly: "what is frame 1". Nothing was: everything drawn before the press becomes the
   * background, which shows on EVERY frame, and the reel itself started empty. So it starts at the
   * beginning now, and the first pose goes on frame 1.
   */
  const startFrames = () => goFrame(frame === null ? 0 : null)

  /**
   * Take this frame out, closing the gap behind it.
   *
   * ⚠️ The last frame leaving means there is no animation any more, so it leaves the mode too:
   * sitting on "frame 1 of 0" is a state with nothing to draw on and no way to read it.
   */
  const dropFrame = () => {
    const at = frame ?? 0
    /* a blank one past the last drawn frame is not in the drawing, so there is nothing to undo */
    const drawn = at < frames
    if (drawn) mark(`frame ${at + 1}`)
    setSel([])
    runLayerOp({ k: 'unframe', f: at }, true, drawn)
    const left = reel - 1
    if (left <= 0) goFrame(null)
    else goFrame(Math.max(0, Math.min(left - 1, at)))
  }

  /**
   * ⚠️ STOPS THE ANIMATION FIRST, or it does not work at all.
   *
   * The play loop writes `frame` on every tick, so a new frame chosen while it is running is
   * overwritten before you ever see it — the button appeared to do nothing while the animation
   * carried on, which is exactly how it was reported. And stopping is what you wanted anyway:
   * you add a frame in order to draw on it.
   */
  /**
   * ⚠️ A NEW FRAME STARTS AS A COPY OF THIS ONE, which is the whole difference between an
   * animation tool and a stack of blank pages.
   *
   * It used to land you on an empty frame, and the way to get anything onto it was to notice
   * ⌘ From last — a second button, in a row of eight, that you had to know about before the
   * obvious gesture would do anything. Reported exactly that way: selecting a stroke and moving it
   * "is not enough to hold that frame because nothing was added unless you did a From last". It
   * was not: on an empty frame the only thing there to grab is the held background, and moving
   * THAT moves it on every frame, which is why nothing appeared to be added.
   *
   * Now the press that makes a frame also fills it, selects it and puts you in the select tool,
   * so the next pose is one drag away. A frame with nothing on it still gives a blank one, and
   * ⌘ From last still exists for a frame you already made and left empty.
   *
   * ⚠️ AND THEN IT TOOK THE BRUSH OUT OF THE HAND OF EVERYBODY WHO MEANT TO DRAW. One button was
   * doing two people's jobs: whoever nudges the last pose wants the copy, selected; whoever draws
   * each pose fresh wants a clean page and the marker they were holding. So it is two buttons, and
   * what each of the reports above asked for is still here:
   *
   *   Duplicate frame    the copy. With ⬚ Select on it is the walk cycle exactly as it was, down to
   *                      which strokes are caught. With a brush in the hand it stays there.
   *   + Blank frame      the clean page. What used to make that a trap is said beside the buttons
   *                      for as long as the frame is empty — see frameLine.
   *
   * ⚠️ RIGHT AFTER THE FRAME YOU ARE ON, not at the end of the reel. At the end they are the same
   * place. In the middle, the pose between two poses is the one you are looking for, and the frames
   * after it move along with their holds and their names.
   *
   * ⚠️ ONE GAP, THEN THE COPY. The op reads the stack as it was before the press and the copy is
   * added to whatever it leaves behind, so the two compose; two OPS here would not — see `gap`.
   */
  const addFrameAfter = (copy: boolean) => {
    if (reel >= MAX_FRAMES) return
    const here = frame ?? 0
    const at = here + 1
    if (copy && (!ownLines || !copyFits(strokes.length, ownLines))) return
    const held = copy ? holdOf(holds, here) : 1
    const undoable = at < frames || copy
    if (undoable) mark(copy ? `duplicating frame ${here + 1}` : `a blank frame after ${here + 1}`)
    /* ⚠️ a blank last frame can be held and then go, and its hold stays behind on a number nothing
       is on. Left there, the next frame with that number comes up held by nobody. */
    const stale = holdOf(holds, at) > 1
    if (at < reel || held > 1)
      runLayerOp({ k: 'gap', f: at, ...(held > 1 ? { n: held } : {}) }, true, undoable)
    else if (stale) runLayerOp({ k: 'ticks', f: at, n: 1 }, true, undoable)
    /* ⚠️ only for a blank one put on the end, which nothing else has heard of. One put in before the
       end moves it along by itself, and moves it back when that is undone — see endAfter */
    if (!copy && at >= reel) setReelEnd(reel + 1)
    goFrame(at)
    if (copy) carryFrame(here, at, selecting)
  }

  /** what is on the frame you are on, and on the one before it, for the buttons and the line */
  const ownLines = frame === null ? 0 : strokes.filter((k) => k.f === frame).length
  const lastLines = !frame ? 0 : strokes.filter((k) => k.f === frame - 1).length
  const frameSays =
    frame === null || playing
      ? null
      : frameLine({
          at: frame,
          reel,
          lines: strokes.length,
          own: ownLines,
          last: lastLines,
          selecting,
          behind: strokes.some((k) => k.f === undefined && !hidden.includes(k.l ?? 0)),
        })

  /**
   * Which strokes a rectangle catches.
   *
   * ⚠️ ONLY WHAT YOU CAN SEE. A stroke on a hidden layer, or belonging to another frame, is
   * not offered to the rectangle — dragging a box on frame three and cutting something out of
   * frame one would be indistinguishable from the program losing your work. What is selectable
   * has to be what is on screen.
   *
   * Any point inside counts, rather than the whole stroke: a long line half in the box is
   * something you meant to catch, and requiring containment makes big strokes almost unselectable.
   */
  const inBand = (r: { x0: number; y0: number; x1: number; y1: number }) => {
    const lo = { x: Math.min(r.x0, r.x1), y: Math.min(r.y0, r.y1) }
    const hi = { x: Math.max(r.x0, r.x1), y: Math.max(r.y0, r.y1) }
    const out: number[] = []
    const { w, h } = size.current
    strokes.forEach((k, i) => {
      if (hidden.includes(k.l ?? 0)) return
      if (frame !== null && k.f !== undefined && k.f !== frame) return
      for (let n = 0; n < k.p.length; n += 2) {
        if (k.p[n] >= lo.x && k.p[n] <= hi.x && k.p[n + 1] >= lo.y && k.p[n + 1] <= hi.y) {
          out.push(i)
          return
        }
      }
      /**
       * ⚠️ AND FOR THE TWO THAT ARE NOT WHERE THEIR POINTS ARE, the box as well. A star's
       * points are its centre and one tip, and a kaleidoscope stroke is drawn k times around the
       * middle of the paper — so dragging a band over the copy you can SEE catches nothing, which
       * is the part of this that felt broken rather than merely imprecise.
       *
       * ⚠️ Only those two. Overlapping boxes for everything would make a long diagonal brush
       * stroke, whose box is most of the picture, get caught by almost any band — trading a
       * selection that misses for one that grabs things you did not point at.
       */
      if (!w || !h) return
      /* ⚠️ A FILL IS AN AREA, and until it carried one its only point was the spot you clicked —
         so a band round the shape you filled caught the outline and left the colour behind, which
         is exactly how a fill gets separated from the thing it fills. */
      if (k.t !== 'star' && k.t !== 'fill' && (k.k ?? 0) < 2) return
      const b = strokeBox(k, w, h)
      if (b.x1 >= lo.x && b.x0 <= hi.x && b.y1 >= lo.y && b.y0 <= hi.y) out.push(i)
    })
    return out
  }

  /** the box around the current selection, in 0-1 space, or null */
  /**
   * ⚠️ ROUND WHAT IS PAINTED, not round the points. The box used to be the extent of the point
   * list, which for a fat brush is inside the ink, for a star is half of it, and for a
   * kaleidoscope stroke can be on the other side of the paper — "its stroke box is oddly
   * shaped/placed and not the exact stroke". See strokeBox.
   */
  const selBox = () => {
    if (!sel.length) return null
    const { w, h } = size.current
    if (!w || !h) return null
    let x0 = 1
    let y0 = 1
    let x1 = 0
    let y1 = 0
    for (const i of sel) {
      const k = strokes[i]
      if (!k) continue
      const b = strokeBox(k, w, h)
      x0 = Math.min(x0, b.x0)
      x1 = Math.max(x1, b.x1)
      y0 = Math.min(y0, b.y0)
      y1 = Math.max(y1, b.y1)
    }
    return x1 > x0 || y1 > y0 ? { x0, y0, x1, y1 } : null
  }

  /**
   * Scaling and rotating what you have caught.
   *
   * ⚠️ ONE GESTURE, ONE MATRIX, APPLIED ON RELEASE — the same shape the note editor's drag has,
   * and for the same reason. The live picture is recomputed from the selection AS IT WAS when the
   * grip was taken, so dragging is a preview of one edit rather than hundreds stacked on each
   * other: drag out and back and you are exactly where you started, with no drift accumulated
   * through a hundred tiny multiplications.
   *
   * ⚠️ AND CORNERS ANCHOR ON THE OPPOSITE CORNER, which is what makes a drag feel like pulling
   * the box rather than moving it. Rotating pivots on the centre, because a corner pivot sends
   * the thing you are looking at off the page on the first degree.
   */
  const grip = useRef<{
    kind: 'scale' | 'rotate'
    /** the corner being dragged, and the one it pivots on */
    ax: number
    ay: number
    box: { x0: number; y0: number; x1: number; y1: number }
    from: Stroke[]
  } | null>(null)

  /** The matrix a pointer at (x, y) implies for the grip in progress. */
  const gripMatrix = (x: number, y: number): [number, number, number, number, number, number] => {
    const g = grip.current!
    if (g.kind === 'rotate') {
      const cx = (g.box.x0 + g.box.x1) / 2
      const cy = (g.box.y0 + g.box.y1) / 2
      const a0 = Math.atan2(g.ay - cy, g.ax - cx)
      const a1 = Math.atan2(y - cy, x - cx)
      const t = a1 - a0
      const cos = Math.cos(t)
      const sin = Math.sin(t)
      /* rotate about (cx, cy): translate to origin, rotate, translate back */
      return [cos, sin, -sin, cos, cx - cx * cos + cy * sin, cy - cx * sin - cy * cos]
    }
    /* scale from the opposite corner, which stays put */
    const px = g.ax
    const py = g.ay
    const w0 = g.box.x1 - g.box.x0
    const h0 = g.box.y1 - g.box.y0
    /* ⚠️ A FLOOR, NOT A CLAMP TO ZERO. A selection squashed to nothing cannot be dragged back
       out — every point would already be the same point — so the smallest it will go is a
       thousandth of the paper, which still looks collapsed and is still recoverable. */
    const sx = w0 > 1e-4 ? Math.max(0.001, Math.abs(x - px) / w0) * Math.sign(x - px || 1) : 1
    const sy = h0 > 1e-4 ? Math.max(0.001, Math.abs(y - py) / h0) * Math.sign(y - py || 1) : 1
    const fx = g.ax === g.box.x0 ? 1 : -1
    const fy = g.ay === g.box.y0 ? 1 : -1
    const a = sx * fx
    const d = sy * fy
    return [a, 0, 0, d, px - px * a, py - py * d]
  }

  /** the matrix the grip currently implies, for the preview only — never committed from here */
  const gripLive = useRef<[number, number, number, number, number, number] | null>(null)
  /**
   * ⚠️ ONE TIMER, AT A FIXED RATE, ADVANCING BY A FRACTION. Ticking once per stroke would
   * make the interval itself the speed control, and at sixty strokes a second that is a 16ms
   * timer whose jitter IS the timing. A steady 30Hz tick that adds speed/30 strokes each time
   * keeps the pace honest at every setting, and the count is floored only when it is read.
   *
   * ⚠️ AND IT STOPS AT THE END rather than looping. A replay is a thing you watch finish; a
   * loop would leave the picture flickering back to empty behind whatever you did next.
   */
  useEffect(() => {
    if (replayAt === null) return
    /* ⚠️ the drawing's, not the page's: a guide layer is not in the replay, and counting it in
       would leave forty beats of nothing at the end of one with forty guide lines */
    const total = split.strokes.length
    if (!total) {
      setReplayAt(null)
      return
    }
    let at = replayAt
    const id = window.setInterval(() => {
      at += replaySpeed / 30
      if (at >= total) {
        setReplayAt(null)
        return
      }
      setReplayAt(at)
    }, 1000 / 30)
    return () => window.clearInterval(id)
    // ⚠️ deliberately NOT depending on replayAt: this effect owns the count while it runs, and
    // re-arming the interval on every tick would restart the clock thirty times a second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayAt === null, replaySpeed, split.strokes.length])

  useEffect(() => {
    repaint()
  }, [replayAt, repaint])

  const drop = () => setSel([])

  /**
   * Picking a brush, from the belt or from behind the All button.
   *
   * ⚠️ ONE HANDLER, because there are two ways in now and they must do the same four things.
   * The belt and the grid disagreeing about whether choosing a tool drops the selection is the
   * kind of difference nobody would find for weeks.
   */
  const chooseTool = (id: Tool) => {
    setTool(id)
    /**
     * ⚠️ CHOOSING A BRUSH LEAVES THE SELECTION TOOL, which is how every paint program
     * behaves and what was missing here. Selecting stayed on until you went back and switched it
     * off by hand, so finishing with a selection and wanting to draw meant hunting for the ⬚
     * again — reported as jarring, and it is: reaching for a brush IS saying you are done
     * selecting.
     */
    setSelecting(false)
    drop()
    setToolsOpen(false)

    toolUsed.current[id] = ++toolTick.current
    setBelt((b) => {
      if (b.includes(id)) return b
      /**
       * ⚠️ THE SLOTS DO NOT REORDER, and that is the whole difference between a belt and a
       * shuffling list. A most-recent-first belt moves every button every time you press one, so
       * the tool you wanted next is never where you just looked — the classic way this idea is
       * got wrong. A new tool takes the place of the one used longest ago and everything else
       * stays exactly where it was, so the belt learns without moving.
       */
      let worst = 0
      for (let i = 1; i < b.length; i++)
        if ((toolUsed.current[b[i]] ?? 0) < (toolUsed.current[b[worst]] ?? 0)) worst = i
      const next = b.slice()
      next[worst] = id
      return next
    })
  }

  /* a per-browser convenience, so the belt is the one you left — never anything but that */
  useEffect(() => {
    try {
      localStorage.setItem(BELT_KEY, JSON.stringify(belt))
    } catch {
      /* private window or full storage: the belt is simply the seed next time */
    }
  }, [belt])
  /* ⚠️ through a ref: blit is a useCallback on [scale] and must not be rebuilt per drag event */
  markRef.current = band.current ?? selBox()
  /* the selection, for repaint — which runs from a ref during a drag and would otherwise close
     over whatever it was when the callback was last built */
  selRef.current = sel
  /**
   * Everything — on the layer you are working on, and then everything everywhere.
   *
   * ⚠️ THE LAYER FIRST, because that is what you meant nine times in ten. Anybody pressing
   * All is in the middle of doing something to a layer, and handing them every stroke in the
   * picture means the next drag moves the parts they had carefully left alone. Asked for exactly
   * that way. inBand already skips hidden layers and other frames, so this only adds the one
   * thing it was missing.
   *
   * ⚠️ AND PRESSING IT AGAIN WIDENS to the whole picture, so nothing is taken away — moving
   * an entire drawing is still two presses rather than impossible. On a one-layer drawing the two
   * are the same set and nobody can tell the difference, which is the property that makes this
   * safe to change under drawings that already exist.
   */
  const selectAll = () => {
    const every = inBand({ x0: -1, y0: -1, x1: 2, y1: 2 })
    const mine = every.filter((i) => (strokes[i].l ?? 0) === layer)
    const already = mine.length === sel.length && mine.every((i) => sel.includes(i))
    setSel(mine.length && !already ? mine : every)
  }
  const copy = () => {
    if (!sel.length) return
    setClip(sel.map((i) => ({ ...strokes[i], p: [...strokes[i].p] })).filter(Boolean))
  }
  const cut = () => {
    if (!sel.length) return
    copy()
    mark('cutting that out')
    setStrokes((prev) => prev.filter((_, i) => !sel.includes(i)))
    drop()
  }
  const erase = () => {
    if (!sel.length) return
    mark('erasing that')
    setStrokes((prev) => prev.filter((_, i) => !sel.includes(i)))
    drop()
  }
  /**
   * ⚠️ PASTE STAMPS THE LAYER AND FRAME YOU ARE ON NOW, which is what makes this the
   * animation tool rather than only a copy tool. Select a frame, copy, add a frame, paste, and
   * nudge — that is frame-by-frame animation with the previous drawing as the starting point,
   * which is exactly what onion skin is for. Pasting things back onto the frame they came from
   * would have made the obvious workflow impossible.
   *
   * Offset slightly so a paste is visibly a second copy rather than an invisible one exactly on
   * top of the original.
   */
  const paste = () => {
    if (!clip.length) return
    const same = clip.every((k) => (k.f ?? -1) === (frame ?? -1) && (k.l ?? 0) === layer)
    const nudge = same ? 0.02 : 0
    const add = clip.map((k) => ({
      ...k,
      l: layer,
      f: frame ?? undefined,
      p: k.p.map((n) => n + nudge),
    }))
    mark('pasting')
    setStrokes((prev) => {
      const at = prev.length
      setSel(add.map((_, i) => at + i))
      return [...prev, ...add]
    })
  }

  const commit = (s: Stroke) => {
    live.current = null
    mark('that stroke')
    s.id = drawParty.mark()
    setStrokes((prev) => [...prev, s])
    /* ⚠️ RECENT IS WHAT YOU DREW WITH, so it is remembered here: every mark of your own passes
       through this function and nobody else's does. On the pad instead, one drag across the shades
       would push out everything worth keeping. The eraser says NONE because its stroke carries
       whatever colour was loaded, and none of it lands on the page. */
    const next = pushRecent(recentRef.current, s.t === 'eraser' ? NONE : s.c)
    if (next !== recentRef.current) {
      recentRef.current = next
      setRecent(next)
      saveRecent(next)
    }
    // ⚠️ sent on COMPLETION, never while dragging — see party/draw.ts for why a half-drawn
    // stroke is not something the room should be shown
    drawParty.send(s)
  }

  /**
   * Two fingers: shove the picture about and pinch it bigger.
   *
   * ⚠️ IT IS THE PHONE'S MIDDLE BUTTON AND WHEEL, and it was simply missing. Zooming in is
   * how you draw anything small, and the room offered two ways to do it that a phone does not
   * have: a scroll wheel, and a middle-button drag. The slider moves the magnification but never
   * the part of the picture you are looking at, so on a touch screen you could go in and not go
   * anywhere — asked for as two fingers "moving panning stretching/pinching".
   *
   * ⚠️ THE SECOND FINGER CANCELS WHAT THE FIRST ONE STARTED, and that is not optional. The
   * first finger has already begun a stroke, a band, or a drag of the selection by the time the
   * second lands, and there is no gesture on a touch screen that starts with two fingers at
   * exactly the same instant. Every one of those has to be put back rather than committed, or
   * pinching to look closer would leave a smear across the picture every single time.
   *
   * ⚠️ ANCHORED BETWEEN THE FINGERS, for the reason the wheel is anchored under the pointer
   * — see onWheel. Zooming about the middle of the paper means whatever you leaned in to look at
   * slides out from under you while you do it.
   */
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ gap: number; scale: number; ax: number; ay: number } | null>(null)
  /** which touches are the hand holding a pen — see draw/penAndHand.ts */
  const palms = useRef<ReturnType<typeof penAndHand>>(undefined)
  palms.current ??= penAndHand()

  const twoOf = () => {
    const it = fingers.current.values()
    const a = it.next().value
    const b = it.next().value
    return a && b ? ([a, b] as const) : null
  }

  /** put back whatever one finger had started, so a pinch cannot draw */
  const dropGesture = () => {
    live.current = null
    band.current = null
    grip.current = null
    gripLive.current = null
    pan.current = null
    bakeLive.current = false
    if (shove.current) {
      const was = shove.current.from
      shove.current = null
      setStrokes(was)
    }
  }

  const onDown = (e: React.PointerEvent) => {
    const hand = palms.current!
    /* a pen the paper no longer holds has gone, whether or not it said so */
    if (hand.pen !== null && !e.currentTarget.hasPointerCapture(hand.pen)) hand.lost(e.timeStamp)
    const landing = hand.down(e.pointerId, e.pointerType, e.timeStamp)
    if (landing === 'ignore') return
    if (landing === 'takeover') {
      dropGesture()
      fingers.current.clear()
      pinch.current = null
      repaint()
    }
    /**
     * ⚠️ A PRIMARY PRESS IS THE START OF A GESTURE, so nothing may still be down — and saying
     * so here is what stops a finger that left the glass without a pointerup from haunting the
     * map forever and making the next ordinary press look like the second finger of a pinch. The
     * obvious fix, ending the gesture on pointerleave, is worse: a mouse fires that simply for
     * being moved off the paper, and where the browser refused the pointer capture the room
     * deliberately keeps drawing to the edge (see the catch below), so it would cut strokes short.
     */
    if (e.isPrimary) fingers.current.clear()
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.current.size === 2) {
      const two = twoOf()
      dropGesture()
      if (two) {
        const [a, b] = two
        const anchor = at({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 })
        pinch.current = {
          gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
          scale,
          ax: anchor[0],
          ay: anchor[1],
        }
      }
      repaint()
      return
    }
    /* a third finger is not a gesture this room has, and must not become a stroke either */
    if (fingers.current.size > 2) return
    /* ⚠️ Touching the paper ends the replay rather than drawing into a half-shown picture —
       which would look like the rest of your strokes had been lost. */
    if (replayRef.current !== null) setReplayAt(null)
    /**
     * ⚠️ CLICKING OFF A TEXT BOX PLACES IT, the way Paint's does — and the press is then spent,
     * because a click that both commits the words and starts the next box is one press doing two
     * things, which is how you end up with an empty text box you did not ask for.
     *
     * ⚠️ An EMPTY box is thrown away instead, and the press carries on into a normal drag. There
     * is nothing to commit, so making you click twice would just be a rule for its own sake.
     */
    if (typing) {
      if (typing.words.trim()) {
        placeText()
        return
      }
      dropText()
    }
    // middle button, or any button while zoomed out of reach, drags the picture around
    if (e.button === 1 || e.button === 2) {
      pan.current = { x: e.clientX, y: e.clientY }
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* nothing to capture */
      }
      return
    }
    const [x, y] = at(e)
    /* ⚠️ BEFORE THE CAPTURE AND BEFORE EVERY TOOL. Taking a colour is not the start of a
       gesture — there is nothing to follow with the pointer and nothing to end on release — so
       it must not capture, or the press that sampled would go on owning the pointer. */
    if (dropper) {
      const got = sampleAt(x, y)
      if (got) pickColour(got)
      setDropper(false)
      return
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* some inputs cannot be captured; drawing still works, it just stops at the edge */
    }
    /**
     * ⚠️ Inside the current selection starts a MOVE, anywhere else starts a new rectangle. It is
     * the behaviour every editor has and the only one that lets you drag something you have just
     * caught without catching something else instead.
     */
    if (selecting) {
      const box = selBox()
      const pad = 0.02
      /* ⚠️ HANDLES FIRST. They sit ON the edge of the box, so the move test below would
         otherwise swallow every one of them — you would grab a corner and the whole selection
         would slide instead of stretching. */
      if (box) {
        const g = gripPoints(box)
        const from = strokes.map((k) => ({ ...k, p: [...k.p] }))
        if (gripNear(x, y, g.rotate)) {
          grip.current = { kind: 'rotate', ax: x, ay: y, box, from }
          preview()
          return
        }
        const c = g.corners.find((p) => gripNear(x, y, p))
        if (c) {
          /* the corner it pivots on is the one diagonally opposite, carried on the handle */
          grip.current = { kind: 'scale', ax: c.ox, ay: c.oy, box, from }
          preview()
          return
        }
      }
      if (box && x >= box.x0 - pad && x <= box.x1 + pad && y >= box.y0 - pad && y <= box.y1 + pad) {
        shove.current = { x, y, from: strokesNow.current }
        preview()
        return
      }
      /**
       * ⚠️ WITH THE TEXT TOOL, EMPTY PAPER MEANS ANOTHER TEXT BOX, and without this the tool
       * is a liar: placing text turns the selection on so the handles can resize and turn it, and
       * the selection then swallowed every drag after it. The button stayed lit, the note still
       * said to drag a line, and dragging did nothing at all — reported as the text line "not
       * working… entirely up to the selection tool".
       *
       * It is the rule the tool row already follows one screen down: reaching for a brush IS
       * saying you are done selecting. Reaching for empty paper with the Text tool says it too.
       * Handles and the inside of the box are tested first, above, so adjusting what you just
       * wrote still works — it is only a drag somewhere else that starts the next one.
       */
      if (tool === 'text') {
        setSel([])
        setSelecting(false)
      } else {
        band.current = { x0: x, y0: y, x1: x, y1: y }
        setSel([])
        preview()
        return
      }
    }
    if (tool === 'fill') {
      /**
       * ⚠️ MEASURED NOW, AGAINST THE PICTURE AS IT IS. A fill is replayed over whatever is
       * under it, so if the strokes that bounded it are moved later it finds a different shape —
       * and an opened boundary turns a filled box into a filled page. Recording the region it
       * actually covered, here, at the one moment the boundary is known, gives the replay
       * somewhere to stop.
       *
       * ⚠️ THE PICTURE, AND NOT A GUIDE LAYER, which is on a sheet of its own. A fill goes straight
       * through a sketch, here and wherever it is replayed, because the sketch is not there to be
       * stopped by in anything the drawing is made into.
       *
       * ⚠️ `measure` leaves base alone; this reads the canvas and writes nothing.
       */
      const bc = base.current?.getContext('2d')
      /**
       * ⚠️ IN THE SAME UNITS THE STROKES ARE DRAWN IN, which is what this call was
       * missing. `at` hands back 0–1 across the drawing; floodFill maps what it is given
       * through the canvas transform, and `base` carries the dpr scale — so a fraction
       * arrived as a pixel or two and every measurement was taken at the top-left CORNER of
       * the page. It duly measured the region the corner is in, which is the background, so
       * the box recorded on every fill ever made has been roughly the whole sheet.
       *
       * The painting was never wrong, because paintStroke multiplies by the drawing's size on
       * the way in — which is exactly what is done here now. Only the SAFEGUARD was wrong,
       * and a safeguard the size of the page is one that has never stopped anything.
       */
      const { w: pw, h: ph } = size.current
      const ext = bc
        ? floodFill(bc, x * pw, y * ph, colour === NONE ? null : colour, alpha, null, true)
        : null
      commit({
        t: 'fill',
        c: colour,
        a: alpha,
        w: width,
        k: 0,
        e: 0,
        /**
         * ⚠️ THE LAYER AND THE FRAME, WHICH THIS ONE CALL WAS MISSING. Every other tool
         * builds its stroke through `live.current` a few lines below, which takes `l` and `f`
         * from the room. The bucket is the only tool that commits directly, and `commit` adds
         * neither — so it was the only tool that forgot them.
         *
         * ⚠️ AND AN ABSENT LAYER IS NOT "NO LAYER", IT IS LAYER 0 — `s.l ?? 0`, read that
         * way everywhere. Strokes are drawn sorted by layer, so a fill with no layer sank to
         * the bottom of the picture and was replayed BEFORE the outline meant to stop it. A
         * fill is stored as an OPERATION and flood-filled again at replay, so a boundary that
         * has not been drawn yet is a boundary that does not exist: the flood ran to the edge
         * of the paper, held back only by the region box recorded above — which turns the
         * shape somebody filled into the rectangle around it.
         *
         * ⚠️ WHICH IS WHY IT LOOKED FINE ALONE AND BROKE MAKING A MINION. The sort is
         * stable, so a fill that shares its layer with the outline keeps its place after it and
         * is bounded correctly. Drawing on one layer never showed this; the minion flow puts
         * the body and each part on layers of their own, and every fill in it sank underneath
         * them. Reported as the bucket filling the whole background.
         */
        l: layer,
        f: frameForNew(),
        p: ext ? [x, y, ext.x0, ext.y0, ext.x1, ext.y1] : [x, y],
      })
      return
    }
    /* ⚠️ once, here, rather than on every move — see bakeLive */
    bakeLive.current =
      tool === 'eraser' && strokes.some((k) => (k.l ?? 0) !== layer) && strokes.length > 0
    live.current = {
      t: tool,
      c: colour,
      a: alpha,
      w: width,
      k: symmetry,
      e: echo,
      l: layer,
      f: frameForNew(),
      p: isFreehand(tool) ? [x, y] : [x, y, x, y],
    }
    preview()
  }

  const onMove = (e: React.PointerEvent) => {
    if (palms.current!.move(e.pointerId, e.pointerType, e.timeStamp)) return
    if (fingers.current.has(e.pointerId))
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const held = pinch.current
    if (held) {
      const two = twoOf()
      if (!two) return
      const [a, b] = two
      const r = view.current!.getBoundingClientRect()
      const gap = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
      const next = Math.max(1, Math.min(12, held.scale * (gap / held.gap)))
      const fx = ((a.x + b.x) / 2 - r.left) / r.width
      const fy = ((a.y + b.y) / 2 - r.top) / r.height
      off.current.x = held.ax - fx / next
      off.current.y = held.ay - fy / next
      clampOffset(next)
      /**
       * ⚠️ BOTH, EVERY TIME, and the obvious version of this was wrong. Two fingers do not
       * move in one event — each reports separately — so within a single batch the first finger's
       * move computes a gap the second has not caught up with yet. Asking `next === scale` to
       * decide whether to set it compares against the value React has not re-rendered with, so
       * the correcting update from the second finger was dropped and the zoom stuck at whatever
       * the half-updated gap implied. Measured: a pure shove with the gap identical at both ends
       * drove 3.0x to 1.1x.
       *
       * setScale with the value it already holds is a no-op React bails out of, and blit is what
       * actually moves the picture when only the offset changed — so doing both is correct for a
       * pinch and for a shove, and costs one extra paint on the frames that zoom.
       */
      setScale(next)
      blit()
      return
    }
    if (pan.current) {
      const r = view.current!.getBoundingClientRect()
      off.current.x -= (e.clientX - pan.current.x) / r.width / scale
      off.current.y -= (e.clientY - pan.current.y) / r.height / scale
      pan.current = { x: e.clientX, y: e.clientY }
      clampOffset(scale)
      blit()
      return
    }
    if (band.current) {
      const [bx, by] = at(e)
      band.current.x1 = bx
      band.current.y1 = by
      preview()
      return
    }
    if (grip.current) {
      const [gx, gy] = at(e)
      gripLive.current = gripMatrix(gx, gy)
      repaint()
      return
    }
    if (shove.current) {
      const [mx, my] = at(e)
      const dx = mx - shove.current.x
      const dy = my - shove.current.y
      shove.current = { x: mx, y: my, from: shove.current.from }
      // ⚠️ moved in place rather than re-added, so the indices the selection holds stay valid
      setStrokes((prev) => {
        /**
         * ⚠️ THE SELECTION CANNOT BE PUSHED OFF THE PAPER — "if I drag the strokes off the
         * screen they exist still but are gone."
         *
         * Exactly that: coordinates are fractions of the paper and nothing stopped them leaving
         * 0..1, so the strokes stayed in the file, stayed in the saved drawing, and were simply
         * nowhere anybody could see or reach them. Undo is per stroke and a drag is one move of
         * many strokes, so getting them back was not realistic either.
         *
         * A corner of the selection always stays on the paper. The pointer is still tracked
         * normally while it is out there, so dragging past the edge and coming back picks the
         * strokes up again rather than leaving them stuck where you gave up.
         */
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const i of sel) {
          const k = prev[i]
          if (!k) continue
          for (let j = 0; j + 1 < k.p.length; j += 2) {
            if (k.p[j] < minX) minX = k.p[j]
            if (k.p[j] > maxX) maxX = k.p[j]
            if (k.p[j + 1] < minY) minY = k.p[j + 1]
            if (k.p[j + 1] > maxY) maxY = k.p[j + 1]
          }
        }
        if (!Number.isFinite(minX)) return prev
        /** how much of the selection has to stay on the paper, as a fraction of it */
        const KEEP = 0.04
        const cx = Math.max(KEEP - maxX, Math.min(1 - KEEP - minX, dx))
        const cy = Math.max(KEEP - maxY, Math.min(1 - KEEP - minY, dy))
        if (!cx && !cy) return prev
        return prev.map((k, i) =>
          sel.includes(i) ? { ...k, p: k.p.map((n, j) => n + (j % 2 ? cy : cx)) } : k,
        )
      })
      return
    }
    const s = live.current
    if (!s) return
    const [x, y] = at(e)
    if (isFreehand(s.t)) {
      // ⚠️ skip points closer than a fraction of a percent — a fast drag emits hundreds of
      // events a second and every one of them would be stored forever in the saved file
      const px = s.p[s.p.length - 2]
      const py = s.p[s.p.length - 1]
      if (Math.hypot(x - px, y - py) < 0.002) return
      s.p.push(x, y)
    } else {
      s.p[2] = x
      s.p[3] = y
    }
    /* ⚠️ a baked eraser needs the whole picture rebuilt, because what it may touch is decided
       inside paintDrawing; everything else is one stroke dropped onto a finished canvas */
    if (bakeLive.current) repaint()
    else preview()
  }

  const onUp = (e?: React.PointerEvent) => {
    /* the hand lifting ends nothing: the line is the pen's */
    if (e && palms.current!.up(e.pointerId, e.timeStamp)) return
    if (e) fingers.current.delete(e.pointerId)
    /* the gesture ends when it stops being two fingers, and the one still down must not go on
       to draw — dropGesture already emptied everything onUp below looks at */
    if (fingers.current.size < 2) pinch.current = null
    pan.current = null
    bakeLive.current = false
    if (band.current) {
      const r = band.current
      band.current = null
      // a tap rather than a drag clears the selection instead of catching nothing
      const tiny = Math.abs(r.x1 - r.x0) < 0.005 && Math.abs(r.y1 - r.y0) < 0.005
      setSel(tiny ? [] : inBand(r))
      preview()
      return
    }
    if (grip.current) {
      const m = gripLive.current
      const g = grip.current
      grip.current = null
      gripLive.current = null
      repaint()
      if (!m) return
      /* ⚠️ Plain mark, because a grip's preview never touches state — it paints from its own
         snapshot (see the note on grip), so the strokes at this moment are still the ones from
         before the gesture. Filed here rather than at pointerdown so a press that turns out not
         to move files no step at all. */
      mark(g.kind === 'rotate' ? 'turning it' : 'resizing it')
      const ids = sel.map((i) => g.from[i]?.id).filter((v): v is string => !!v)
      /* ⚠️ Same as restyle: named strokes travel, unnamed ones are edited here only. An id is
         what the room calls a stroke, and one loaded from a gallery file has never had one. */
      if (ids.length) runLayerOp({ k: 'xform', ids, m }, true)
      /* ⚠️ AND the unnamed ones — see restyle. As an `else` this left half of a mixed
         selection sitting where it started while the other half moved. */
      if (ids.length < sel.length)
        setStrokes((prev) => prev.map((k, i) => (sel.includes(i) && !k.id ? xformStroke(k, m) : k)))
      return
    }
    if (shove.current) {
      /* ⚠️ The array as it was when the drag began, which is one pointer — a move rebuilds
         the strokes it touches on every pointermove, so the objects in it stay untouched. */
      const was = shove.current.from
      const moved = was !== strokesNow.current
      shove.current = null
      if (moved) markAs('moving it', was)
      return
    }
    const s = live.current
    if (!s) return
    /**
     * ⚠️ TEXT ASKS FOR ITS WORDS ON RELEASE, and until then the drag has been drawing a guide
     * line (see the text case in paintOne). The order matters: the guide stays on screen while
     * the prompt is open, so you can see the size and angle you are about to type into.
     *
     * ⚠️ A TAP GETS A SENSIBLE BASELINE rather than nothing. Dragging sets the size and the
     * angle, which is the whole interaction — but somebody who simply clicks meant to put words
     * there, and a tool that does nothing on a click reads as broken.
     */
    if (s.t === 'text') {
      const dx = (s.p[2] ?? s.p[0]) - s.p[0]
      const dy = (s.p[3] ?? s.p[1]) - s.p[1]
      const line: [number, number, number, number] =
        Math.hypot(dx, dy) < 0.02
          ? [s.p[0], s.p[1], s.p[0] + 0.28, s.p[1]]
          : [s.p[0], s.p[1], s.p[2], s.p[3]]
      /**
       * ⚠️ NOT A PROMPT. A browser dialog is modal, unstyled, and — the reason it actually had
       * to go — it stops you touching anything else, so the colour and the size cannot be changed
       * while the words are being written. The whole point of text on a drawing is seeing it in
       * the picture before you commit to it.
       */
      live.current = null
      setTyping({ line, words: '' })
      preview()
      return
    }
    commit(s)
  }

  /**
   * Put a remembered picture back.
   *
   * ⚠️ WHAT A PEER HAS DRAWN SINCE IS KEPT. This is the whole reason undo cannot simply assign
   * the old array: while drawing together the picture holds everybody's marks, and a snapshot from
   * before somebody else's stroke does not contain it. Assigning it would delete their work with
   * your undo key — the same trap the old per-stroke undo documented and stepped around.
   *
   * ⚠️ AND SO IS WHAT THEY HAVE SAID ABOUT THE LAYERS AND THE FRAMES, which is in the step already —
   * see runLayerOp. What goes back, where their drawing lands, and what to tell them and in which
   * order are all worked out in one place: see stepTo.
   */
  const restore = (step: Step) => {
    const { page, turn, news, swap } = stepTo(stackRef.current, boardOf(step))
    const next = page.strokes
    /* ⚠️ THE HOLDS, THE GUIDES AND THE POSES, AS THEY WERE. A frame taken out and undone came back
       without its name, because a step was only ever strokes, names and paper — see stampReel */
    setGuides(page.guides ?? [])
    setHolds(page.holds ?? {})
    setPoses(page.poses ?? {})
    const speed = (step as Kept).reel?.fps
    if (speed !== undefined) setFps(speed)
    setIds(page.ids)
    setHidden(page.hidden)
    setLayer(page.layer)
    /* and a blank last frame stays on the end, wherever the end has moved to */
    setReelEnd((n) => turn.reduce(endAfter, n))
    /* undoing "opening" is opening the one before, which may not run as far as the frame you are on */
    const runs = frameCount({ ...drawingRef.current, strokes: next })
    if (swap) setFrame((f) => (f === null || f < runs ? f : 0))
    setSel([])
    setStrokes(next)
    setLayerNames(page.names)
    setBg(step.bg)
    /* only Clear's step carries one — see Rig */
    if (step.rig) {
      setDocName(nowCalledSince(step.rig.named, step.rig.name))
      setFps(step.rig.fps)
      setHits(step.rig.hits)
      setActs(step.rig.acts)
      setPoses(step.rig.poses)
      setSpells(step.rig.spells)
      /**
       * ⚠️ AND THE GUIDE GOES WITH THE PICTURE IT WAS GUIDING — see GuideAt for what went wrong
       * while it stayed where Clear had left it. Three cases, and in none of them does a drawing
       * arrive under a guide that is waiting for a body:
       *
       *   it was on a step for this picture   back to that step, and onto the layer it waits on —
       *                                       Clear in the middle of a creature, then Undo, is
       *                                       the creature and the guide as they were
       *   it was asking, or was not open      a drawing that comes back is asked about, exactly
       *                                       as one found on the page is: Undo after "Start
       *                                       fresh" is the question again, nothing named
       *   and the page comes back empty,      nothing to ask about, so the body step, as an
       *   or with only a guide sketch on it   empty page always gets
       *
       * ⚠️ ONLY WHILE THE GUIDE IS UP. Whether it is open belongs to the person: Undo does not
       * open a guide they closed, and does not close one they opened. It only moves it.
       *
       * Redo is the same function with the step Undo left behind, which holds where the guide was
       * at that moment — so redoing "Start fresh" is the body step on the empty page again.
       */
      const now = rigNow.current.guide
      if (now.step || now.ask) {
        const was = step.rig.guide.step
        if (was) {
          setPetAsk(false)
          setPetStep(was)
          if (was.phase !== 'pick') setLayer(was.layer)
        } else if (next.some((k) => !page.guides?.includes(k.l ?? 0))) {
          setPetStep(null)
          setPetAsk(true)
        } else {
          setPetAsk(false)
          setPetStep({ phase: 'body', layer: 0 })
          setLayer(0)
        }
      }
    }
    // ⚠️ outside the updater: React may run an updater twice, and this one leaves the machine
    for (const n of news)
      if ('lay' in n) drawParty.layers(n.lay)
      else if ('undo' in n) drawParty.undo(n.undo)
      else drawParty.send(n.send)
    /* after the frames themselves, or a friend is sent to one that is not there yet. Not while it is
       playing: the player is choosing the frame then */
    if (swap || frame === null || playing) return
    const stands = standsOn(frame, turn)
    if (stands !== frame) goFrame(stands, speed)
  }

  /**
   * The reel as it is, for the step on the other side of an undo or a redo.
   *
   * ⚠️ WITH THE SPEED WHEN THE STEP BEING PUT BACK HAS ONE, or redoing a bake would bring its frames
   * back at the speed the drawing had before it.
   */
  const reelFor = (step: Step): Reel =>
    (step as Kept).reel?.fps === undefined ? reelNow.current : { ...reelNow.current, fps }

  const undo = () => {
    const step = past[past.length - 1]
    if (!step) return
    setPast((p) => p.slice(0, -1))
    setFuture((f) => [
      ...f,
      {
        label: step.label,
        strokes: strokesNow.current,
        names: namesNow.current,
        bg: bgNow.current,
        /* a step that put a rig back leaves the one it replaced, so the other direction is exact */
        ...(step.rig ? { rig: rigNow.current } : null),
      },
    ])
    const reelIs = reelFor(step)
    setFuture((f) => stampReel(f as Kept[], reelIs))
    restore(step)
  }

  const redo = () => {
    const step = future[future.length - 1]
    if (!step) return
    setFuture((f) => f.slice(0, -1))
    setPast((p) => [
      ...p,
      {
        label: step.label,
        strokes: strokesNow.current,
        names: namesNow.current,
        bg: bgNow.current,
        /* a step that put a rig back leaves the one it replaced, so the other direction is exact */
        ...(step.rig ? { rig: rigNow.current } : null),
      },
    ])
    const reelIs = reelFor(step)
    setPast((p) => stampReel(p as Kept[], reelIs))
    restore(step)
  }

  /**
   * A menu closes when you press somewhere that is not it.
   *
   * ⚠️ CAPTURE, AND pointerdown RATHER THAN click. Capture means this runs before the
   * button's own handler, so pressing the Gallery button while it is open is still that button's
   * toggle and not a close-then-reopen that leaves it stuck open. pointerdown means the menu is
   * gone the instant you touch the paper rather than on the mouse-up — the stroke you started is
   * the stroke you get.
   *
   * ⚠️ A PRESS INSIDE THE MENU IS NOT OUTSIDE IT, which is what the closest() checks are for:
   * choosing a tool, opening a picture or deleting one all happen inside and must not be treated
   * as dismissals. Each of those closes the menu itself where that is the right thing to do.
   * Nor is a press on the question a menu asked: "Delete “fox”?" is drawn over the whole room, and
   * answering it closed the gallery the picture was being deleted from.
   */
  useEffect(() => {
    if (!galleryOpen && !toolsOpen) return
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (t?.closest?.('.ask-scrim')) return
      if (galleryOpen && !t?.closest?.('.paint-gallery-anchor')) setGalleryOpen(false)
      if (toolsOpen && !t?.closest?.('.paint-bar')) setToolsOpen(false)
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [galleryOpen, toolsOpen])

  /**
   * ⚠️ ON THE CANVAS THE KEYS BELONG TO THE WINDOW THE HANDS ARE IN. The room's key listeners
   * are on `window` — the one below, the Try field's and the morph studio's — and as a page of
   * its own that is right: Paint is the only room there. In a canvas window it is one room of
   * several, and it took every key it heard — Ctrl+Z pressed in the Log beside it took back a
   * workout there AND a stroke here, and Backspace next door rubbed out whatever was selected on
   * the paper.
   *
   * Whose a key is comes from canvasHands.ts, which is the Instrument's rule and the one the
   * Circuit and the profile editor ask too: the window last pressed or focused in, and only then
   * the one the key comes from. ⚠️ PAINT ASKED THOSE THE OTHER WAY ROUND until 30 Dec 2026, so a
   * note drawn in the Instrument with a brush button here still focused undid a stroke as well as
   * the note, and a key from a piano key with the hands on this window's title bar did nothing.
   *
   * ⚠️ DRAGGING THE BARE CANVAS DOES NOT TAKE THE KEYS AWAY. It is the commonest thing anybody does
   * there, and a Ctrl+Z that went dead after it would only come back with a press in here, where
   * the handiest thing to press is the paper, which paints a dot for the undo to take in place of
   * the stroke.
   *
   * One answer for every key listener the room owns: the Try field and the morph studio are handed
   * this rather than each keeping an opinion of its own. ⚠️ NOT THE MAP MAKER'S SPACE, which asks
   * nobody. It takes nothing from another window — no preventDefault — and changes nothing until
   * something is dragged on the map itself.
   */
  const pane = inWindow ? paneId : null
  useEffect(() => (pane === null ? undefined : watchCanvasHands()), [pane])
  const ownsKey = useCallback((e: KeyboardEvent) => keyIsFor(e, pane), [pane])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      /* ⚠️ THE MORPH STUDIO HAS THE ROOM, so the drawing's keys stand down with its board — Ctrl+Z
         undoing a picture nobody can see is a change made behind somebody's back. So has the map
         maker, which puts the paper and every tool away. Not the Try field: ↶ Undo is on screen
         beside that one, and the key does what the button does */
      if (morphing || making) {
        /* ⚠️ AND THE BROWSER MAY NOT HAVE IT EITHER. Its own undo goes to the last field typed in, so
           Ctrl+Z after a line on the map took away the map's name and left the line */
        const z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'
        if (z && !takesLetters(e.target as HTMLInputElement | null) && ownsKey(e))
          e.preventDefault()
        return
      }
      /* and so has a question, which stops these keys inside its own box; this is for a press that
         lands anywhere else while it is up */
      if (ask.open) return
      /**
       * ⚠️ I IS READ ABOVE THE LINE THAT IGNORES INPUTS, ON PURPOSE. A slider is an input, and
       * focus stays on it after Size has been moved — which is just when somebody wants a colour
       * off the picture, and just when a key read below that line does nothing. dropperKey asks the
       * narrower question, whether a letter would have been typed there.
       *
       * ⚠️ OFF IN A CANVAS WINDOW, because every room there hears the window's keys and the
       * instrument beside this one plays a note on I.
       */
      const arm = dropperKey(e, e.target as HTMLElement | null, {
        armed: dropper,
        menuOpen: galleryOpen || toolsOpen,
        busy: making || trying || !!saving || !!typing,
        mine: !inWindow,
      })
      if (arm) {
        e.preventDefault()
        setDropper(arm === 'toggle' ? (v) => !v : false)
        return
      }
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      /* ⚠️ BEFORE EVERY KEY THIS LISTENER TAKES, NOT ONLY CTRL+Z. Escape, Delete, Backspace and
         the clipboard keys all change the picture or the room, and each of them leaked the same
         way — see ownsKey */
      if (!ownsKey(e)) return
      /* ⚠️ A MENU GETS ESCAPE FIRST, before the selection ladder below. What is on top of the
         screen is what a person means to dismiss, and Escape falling through to "drop the
         selection" while a menu covers half the room is a keypress that appears to do nothing. */
      if (e.key === 'Escape' && (galleryOpen || toolsOpen || saving)) {
        /* the download panel is one of these now: it lies over the tools on a wide screen. From
           inside it, SaveArt hears Escape for itself */
        setGalleryOpen(false)
        setToolsOpen(false)
        setSaving(null)
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      /* + and - zoom. Not while the map maker or the Try field has the room: the paper is put away
         then, and a zoom nobody can see is found later as a picture that has moved */
      const dir = zoomKey(e)
      if (dir && !making && !trying) {
        e.preventDefault()
        knowsZoom()
        zoomMiddle(pressScale(scaleNow.current, dir))
        return
      }
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === 'c' && sel.length) {
        e.preventDefault()
        copy()
      } else if (mod && k === 'x' && sel.length) {
        e.preventDefault()
        cut()
      } else if (mod && k === 'v' && clip.length) {
        e.preventDefault()
        paste()
      } else if (mod && k === 'a' && selecting) {
        e.preventDefault()
        selectAll()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
        e.preventDefault()
        erase()
      } else if (e.key === 'Escape' && sel.length) {
        drop()
      } else if (e.key === 'Escape' && selecting) {
        /* ⚠️ the SECOND Escape leaves the tool. One press clears what you have caught, which is
           what you want when the box grabbed the wrong thing; a second says you are finished
           selecting altogether. Getting out used to mean finding the ⬚ button again. */
        setSelecting(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  /** The map maker, the field a minion is walked in, or the morph studio has the room. */
  const boardAway = making || trying || !!morphing
  /**
   * Whether the pinned ✓ Save minion bar is on the page — see the bar itself, at the end.
   *
   * ⚠️ ONLY WHILE THE MINION'S OWN BOARD IS ON SCREEN. It asked `petStep` and nothing else, and it
   * is portalled to <body>, so the rule that hides the tools while the map maker is open never
   * reached it: measured at 360x800, "✓ Save minion · Draft kept on this device" stayed pinned
   * over the map, with its 88px of room still held open under the maker (live playtest on build
   * 177d306, 22 Dec 2026). The try-out field and the morph studio put the board away the same way,
   * so they are treated the same — a Save over a thing that is not the minion is the wrong button
   * in the place a thumb lands. `petStep` is left alone, so closing whichever it was brings the
   * guide and the bar back together.
   *
   * ⚠️ ONE CONSTANT FOR THE BAR AND FOR THE ROOM IT NEEDS. `has-savebar` is the padding that lets
   * the last row scroll out from under the bar; two copies of this condition is how the padding
   * would outlive the bar again.
   */
  const saveBarOn = !!petStep && !inWindow && !boardAway

  return (
    /* ⚠️ In a canvas window the board takes the height it is GIVEN. Outside one it has to pick
       a height, and vh is the only sensible guess — but inside a window that guess ignored the
       window, so dragging the bottom edge made it wider and never taller. */
    <section
      className={
        'paint-wrap' +
        (inWindow ? ' is-inwindow' : '') +
        (toolsHidden ? ' tools-away' : '') +
        /* ⚠️ ON THE WRAP, NOT ON THE PANEL. Hiding the panel is already a decision this
           section makes — `tools-away` — and it makes it from here because the rules that
           lay the panel out are all `.paint-wrap X .paint-tools-panel`. A class on the panel
           alone loses to every one of them on specificity and reads as doing nothing. */
        (making ? ' is-mapping' : '') +
        (morphing ? ' is-morphing' : '') +
        (isFull ? ' is-full' : '') +
        (saveBarOn ? ' has-savebar' : '')
      }
      ref={wrap}
    >
      {/**
       * ⚠️ EIGHTEEN BRUSHES IS A SCROLL ON A PHONE, so there it is one button that opens them.
       *
       * The row is fine on a desktop and stays exactly as it was — every brush visible, one press
       * each. On a narrow screen the same row pushed the paper down the page and had to be
       * scrolled past to reach anything else, which is the complaint. The button names the brush
       * you are on, so the state is still on screen when the list is not.
       *
       * ⚠️ One list, shown or hidden by a media query, rather than two renderings of it. Two
       * would drift, and the second copy would be the one nobody tested.
       */}
      {/**
       * Everything that is not the paper, as ONE panel.
       *
       * ⚠️ IT WAS TWO SIBLINGS, and that is why fullscreen could not do anything better with
       * them than take a slice of the picture. Two rows in the column flow can be hidden, but they
       * cannot be lifted OVER the drawing without overlapping each other — so wrapping them is
       * what makes the overlay below possible at all, and it costs one element.
       */}
      {/**
       * The brushes, back in the panel and directly above the colour.
       *
       * ⚠️ THIS NOTE USED TO ARGUE THE OPPOSITE, and the measurement it was built on was
       * real: the tool grid lived in the rail once, and at 21rem the seventeen tools wrapped to
       * five rows and ate 190px of a column that only has 538, with Effects, Undo, Redo, Clear,
       * Zoom and Fit all pushed below the fold. Undo is the button you reach for most and it was
       * off screen in the layout's resting state. So the tools went out to a full-width strip.
       *
       * ⚠️ WHAT CHANGED IS THAT THERE ARE NO LONGER SEVENTEEN OF THEM HERE. The belt is five
       * and a button, and the grid behind that button is an overlay that is only in the DOM while
       * it is open — so the thing that could not fit in the column is not in the column. The
       * strip had a cost of its own, which is the one that brought this back: "the brushes feel
       * far from the colors and stuff", and a full-width row at the top of the screen is about as
       * far from the rail as anything can be.
       *
       * ⚠️ AND THE STACKED LAYOUT DOES NOT NOTICE. Below 781px the board is order -2 and this
       * is order -1, with the panel after both — so being the panel's FIRST child puts it in
       * exactly the same place it was, between the paper and the rest of the controls. Between 781
       * and 1024 the panel is display:contents, so it is a wrap child either way. Only the rail
       * layout and fullscreen see a difference, which is where the complaint came from.
       */}
      {/* ⚠️ AND IT GOES AWAY WHILE THE MAP MAKER IS OPEN. Reported as the paint tools not
          working in the map editor — and the first half of that was true, because the map maker
          had no drawing surface at all. The second half is this: every one of these controls
          stayed on screen, aimed at a canvas that was already hidden, so the room showed two
          toolbars and only one of them did anything. On a phone it was fourteen hundred pixels
          of dead controls to scroll past before reaching the map. */}
      <div className="paint-tools-panel">
        <div className="paint-bar">
          {/**
           * The belt: the last few you used, plus the way to everything else. See BELT_SIZE.
           *
           * ⚠️ THE CURRENT TOOL IS ALWAYS ON IT, because choosing one puts it there — so the
           * belt never shows you five brushes none of which is the one you are holding.
           */}
          <div className="paint-belt">
            {belt.map((id) => {
              const found = TOOLS.find(([x]) => x === id)
              if (!found) return null
              const [, icon, label] = found
              return (
                <button
                  key={id}
                  className={'fx-style-btn' + (tool === id ? ' is-on' : '')}
                  aria-pressed={tool === id}
                  onClick={() => chooseTool(id)}
                >
                  <span aria-hidden>{icon}</span>
                  <span className="fx-style-label">{label}</span>
                </button>
              )
            })}
            <button
              className="btn paint-tool-open"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen((v) => !v)}
              title="Every brush"
            >
              <span aria-hidden>⋯</span> All
              <span aria-hidden>{toolsOpen ? '▴' : '▾'}</span>
            </button>
          </div>
          {/* ⚠️ RENDERED ONLY WHEN OPEN, not hidden with CSS, so the seventeen tools take no
            room in the column at all — which is the thing that drove them out of the rail. It is
            an overlay when it is up; see .paint-tools.is-open. */}
          {toolsOpen && (
            <div className="fx-style-row paint-tools is-open">
              {/* ⚠️ Retired ones are hidden here rather than deleted from TOOLS — the packed format
              stores a tool as an index into that list, so removing one repaints every saved
              drawing. See RETIRED_TOOLS. */}
              {TOOLS.filter(([id]) => !RETIRED_TOOLS.has(id)).map(([id, icon, label]) => (
                <button
                  key={id}
                  className={'fx-style-btn' + (tool === id ? ' is-on' : '')}
                  aria-pressed={tool === id}
                  onClick={() => chooseTool(id)}
                >
                  <span aria-hidden>{icon}</span>
                  <span className="fx-style-label">{label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="paint-row paint-select">
          {/* ⚠️ SELECTING USED TO BE HERE, and the note that argued for it was about space:
            two rows each holding one button most of the time. It has gone to sit beside opacity
            and size, asked for, and it is the better home — choosing a colour, a width and then a
            handful of strokes to apply them to is one activity, while this row is now purely the
            stack. Frames left for its own row for a different reason; see the note there. */}
          <span className="muted paint-stack-label">Layers</span>
          {Array.from({ length: layers }, (_, i) => layers - 1 - i).map((i) => (
            <span
              key={i}
              className={
                'paint-layer' +
                (layer === i ? ' is-on' : '') +
                (dragLayer === i ? ' is-lifting' : '') +
                (dragLayer !== null && dragLayer !== i ? ' is-target' : '')
              }
              draggable
              onDragStart={(e) => {
                setDragLayer(i)
                e.dataTransfer.effectAllowed = 'move'
                /* Firefox will not start a drag without something on the transfer */
                e.dataTransfer.setData('text/plain', String(i))
              }}
              onDragEnd={() => setDragLayer(null)}
              onDragOver={(e) => {
                if (dragLayer === null || dragLayer === i) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
              }}
              onDrop={(e) => {
                e.preventDefault()
                const from = dragLayer
                setDragLayer(null)
                if (from !== null) mergeLayer(from, i)
              }}
              title={
                dragLayer !== null && dragLayer !== i ? `Drop to pour into ${nameOf(i)}` : undefined
              }
            >
              <button
                className="paint-layer-pick"
                aria-pressed={layer === i}
                onClick={() => setLayer(i)}
                title={`Draw on ${nameOf(i)}`}
              >
                {nameOf(i)}
                {/* the word, on every guide layer's own chip, because which of these is not in the
                    picture is the one thing a list of names cannot say */}
                {guides.includes(i) && <span className="paint-layer-tag"> guide</span>}
              </button>
              {/**
               * ⚠️ THE NAME IS THE RIG NOW, which is why this is a control of its own rather
               * than a double-click on the label. A pet's parts are read from its layer names
               * (pets/rig.ts), so naming a layer `wing` is the difference between a picture that
               * bobs and a bird that flaps — and a gesture with no button cannot be found by
               * somebody who has not been told, and does not exist at all on a phone.
               *
               * ⚠️ THE QUESTION SAYS WHICH WORDS DO SOMETHING. It is the only moment where that
               * fact is useful, and the alternative is a page of documentation nobody opens.
               */}
              <button
                className="paint-layer-eye"
                aria-pressed={!hidden.includes(i)}
                /* ⚠️ DELIBERATELY NOT MARKED, and it is the only layer op that is not. A Step holds
                   the strokes, the names and the paper — what the picture IS — and `hidden` is
                   what you are looking at while you work on it. Marking would push a step that
                   restores nothing, so Undo would appear to do nothing at all. */
                onClick={() => runLayerOp({ k: 'hide', i, on: !hidden.includes(i) }, true)}
                /**
                 * ⚠️ A NAME, AND IT NAMES THE LAYER RATHER THAN THE ACTION. `👁` is not a word,
                 * so this was announced as its own glyph and explained only by a `title` — which
                 * is nothing on a phone. Reported by scripts/mobile-audit.js.
                 *
                 * The name is STATIC and `aria-pressed` carries the state, which is the way
                 * round the APG asks for: a toggle whose name flips to "Show" / "Hide" while
                 * also reporting pressed says the same thing twice and contradicts itself half
                 * the time. And it says WHICH layer, because a list of five identical eyes is
                 * five controls called "Hide this layer".
                 */
                aria-label={`${nameOf(i)} visible`}
                title={hidden.includes(i) ? 'Show this layer' : 'Hide this layer'}
              >
                {hidden.includes(i) ? '🚫' : '👁'}
              </button>
              {/* ⚠️ ONLY WHILE ANIMATING, because off an animation it would be a switch with no
                observable effect — every stroke shows on the one picture either way. */}
              {frame !== null && (
                <button
                  className={'paint-layer-eye paint-layer-hold' + (layerHolds(i) ? ' is-on' : '')}
                  aria-pressed={layerHolds(i)}
                  /* same again, and the sweep could NOT have found this one — it only exists
                     while an animation is open, and a control behind a state is a control the
                     audit never reaches. Worth remembering when a clean report feels complete. */
                  aria-label={`Keep ${nameOf(i)} in every frame`}
                  onClick={() => holdLayer(i, !layerHolds(i))}
                  disabled={!strokes.some((k) => (k.l ?? 0) === i)}
                  title={
                    !strokes.some((k) => (k.l ?? 0) === i)
                      ? 'Draw something on this layer first'
                      : layerHolds(i)
                        ? `${nameOf(i)} is in every frame — put it back on this one only`
                        : `Keep ${nameOf(i)} in every frame, so you never redraw it`
                  }
                >
                  {/* ⚠️ ONE GLYPH, LIT OR NOT. It was ↻ against →, and → does not say "only on
                    this frame" to anybody — it is a second symbol to learn for the state that is
                    simply the absence of the first. Lit or unlit is the same pattern every other
                    toggle in the room uses. */}
                  ↻
                </button>
              )}
              {/**
               * ⚠️ ONLY ON THE LAYER YOU ARE ON, and that one rule takes four buttons off every
               * other row. Each chip carried six controls, so twelve layers was seventy-two of
               * them and 263 pixels — half the side rail, for a list. It reads as a wall rather
               * than a stack, and it was the last thing in this room still growing without a
               * limit.
               *
               * The split is what you actually do to which layer. Hiding one is something you do
               * to the OTHERS — to see past them while you work — so the eye stays on every row.
               * Renaming, reordering and deleting are things you do to the one you are working on,
               * and selecting it first is a click you were making anyway.
               */}
              {layer === i && (
                <>
                  <button
                    className="paint-layer-eye"
                    onClick={() => renameLayer(i)}
                    title={`Rename ${nameOf(i)}`}
                    aria-label={`Rename ${nameOf(i)}`}
                  >
                    ✎
                  </button>
                  {/* ⚠️ Up means further FORWARD in the picture, which is up this list too — the rows
                  are drawn highest first, so the arrows point the way the layer actually moves. */}
                  <button
                    className="paint-layer-move"
                    onClick={() => moveLayer(i, 1)}
                    disabled={i >= layers - 1}
                    title={`Move ${nameOf(i)} in front`}
                    aria-label={`Move ${nameOf(i)} in front`}
                  >
                    ▲
                  </button>
                  <button
                    className="paint-layer-move"
                    onClick={() => moveLayer(i, -1)}
                    disabled={i <= 0}
                    title={`Move ${nameOf(i)} behind`}
                    aria-label={`Move ${nameOf(i)} behind`}
                  >
                    ▼
                  </button>
                  {/**
                   * ⚠️ MERGING NEEDS A BUTTON, and the note further up this row already said why:
                   * a gesture with no button cannot be found by somebody who has not been told,
                   * and does not exist at all on a phone. Dragging one row onto another is how you
                   * pour any layer into any other, and it is HTML5 drag — no touch device fires
                   * it, and no keyboard reaches it. So the common case gets a control: into the
                   * one below, which is the direction a stack is usually flattened.
                   *
                   * ⚠️ DOWN, NOT UP, so the lower layer's name survives and its strokes stay
                   * underneath — the same way round as dropping this row onto the one beneath it.
                   */}
                  <button
                    className="paint-layer-move"
                    onClick={() => mergeLayer(i, i - 1)}
                    disabled={i <= 0}
                    title={`Pour ${nameOf(i)} into ${nameOf(i - 1)}`}
                    aria-label={`Pour ${nameOf(i)} into ${nameOf(i - 1)}`}
                  >
                    ⤵
                  </button>
                  <button
                    className="paint-layer-move"
                    onClick={() => removeLayer(i)}
                    disabled={layers <= 1}
                    title={`Delete ${nameOf(i)}`}
                    aria-label={`Delete ${nameOf(i)}`}
                  >
                    ✕
                  </button>
                </>
              )}
            </span>
          ))}
          {/* ⚠️ THE TWO BUTTONS START A LINE OF THEIR OWN. Pressing "Guide layer" puts a word on the
              chip, and with one layer that pushed "+ layer" onto the next line, exactly where the
              press had just been: changing your mind added a layer. */}
          <span className="paint-line-break" aria-hidden />
          <button
            className="btn"
            onClick={addLayer}
            disabled={layers >= MAX_LAYERS}
            title="Add a layer above"
          >
            + layer
          </button>
          {/* ⚠️ HERE AND NOT ON THE CHIP. The chip of the layer you are on already carries six
              controls and is the widest thing in the strip on a phone; this acts on that layer and
              one of them is enough. The name never changes — pressed is what says whether. */}
          <button
            className={'btn' + (guides.includes(layer) ? ' is-on' : '')}
            aria-pressed={guides.includes(layer)}
            onClick={toggleGuide}
            title="Trace over this layer. No picture you save or share shows it"
          >
            Guide layer
          </button>
          {/* ⚠️ IN THE ROW, AFTER THE BUTTON, like the armed dropper's line and for the reason
              written there: beside the panel's rows it is ordered against them, so in the rail it
              came out above the button and pushed it down a line as it was pressed — and full
              screen, which hides the room's prose, hid the one sentence that says what a guide
              layer is left out of. scripts/paint-dropper-line.test.mjs holds both lines to it. */}
          {guides.includes(layer) && (
            <p className="muted paint-note" role="status">
              You see a guide layer while you draw. It is left out of pictures, GIFs, minions and
              anything you share.
              {/* ⚠️ the one place somebody else does see it, and the line above says nobody does */}
              {party.on && ' Anybody drawing with you sees it too.'}
              {/* drawn with Frames open it is on one frame, which is not what a sketch to trace is */}
              {frame !== null &&
                strokes.some((k) => (k.l ?? 0) === layer) &&
                !layerHolds(layer) &&
                ' Press ↻ on the layer to keep it on every frame.'}
            </p>
          )}
        </div>

        {/* ⚠️ WHERE THE OLD MAP PANEL WAS. That one read a DRAWING as a map — one named
            layer per place — and the stamp maker replaced it: you draw a thing once and put it
            down as often as you like, with nothing to name. Two ways to make a map would be two
            things to keep right. */}
        {/* ⚠️ ONLY THE WAY IN. The way OUT lives with the map maker instead, because this
            whole panel is hidden while it is open — a button that closes something has to be
            beside the thing it closes, not underneath it. */}
        <button className="btn" onClick={() => setMaking(true)}>
          🗺 Make a map
        </button>

        {/**
         * Animating, on a line of its own.
         *
         * ⚠️ BECAUSE THE LAYER STRIP HAS NO MAXIMUM WIDTH. Every layer adds a chip of about two
         * hundred pixels carrying six controls, up to twelve of them — so in a wrapping row the
         * strip decides where everything after it lands. Reported exactly that way: as you add
         * layers the frame controls get split across lines. It is not that they were crowded, it
         * is that their position was a function of how many layers you happened to have, and the
         * eight controls of an open animation were dealt out across whatever gaps were left.
         *
         * ⚠️ AND IT COSTS NOTHING NOW, which is why it can simply be fixed rather than traded
         * against. This row sits below the paper since the layout pass, so the line it takes comes
         * out of space that was already under the fold — the board's height is worked out from the
         * furniture above it and does not know or care how many rows are beneath.
         */}
        <div className="paint-row paint-frames">
          <button
            className={'btn' + (frame !== null ? ' is-on' : '')}
            aria-pressed={frame !== null}
            onClick={startFrames}
            title={
              frame !== null
                ? 'Back to drawing one picture'
                : 'Animate — what you have drawn so far stays behind every frame'
            }
          >
            🎬 Frames
          </button>
          {/* ⚠️ BESIDE 🎬 FRAMES AND ALWAYS THERE, because the frames are what it morphs and the
              examples inside it are how somebody with no frames yet finds out what it is for.
              An action, like 🗺 Make a map: it opens the studio and the studio's own ← Back is
              the way out, so it carries no pressed state. */}
          <button
            ref={morphOpener}
            className="btn"
            onClick={() => {
              /* the studio takes the room over, so whatever else was open steps aside: a replay
                 ticking behind it, a creature walking (whose keys would eat the sliders'
                 arrows), and the Download panel with its own GIF */
              setPlaying(false)
              setReplayAt(null)
              setTrying(false)
              setSaving(null)
              setSel([])
              setMorphing({ ...drawingRef.current })
            }}
            title="Make the pictures between your frames, and save it as a GIF"
          >
            〰 Morph
          </button>
          {frame !== null && (
            <>
              <button
                className="btn"
                onClick={() => goFrame(Math.max(0, (frame ?? 0) - 1))}
                disabled={(frame ?? 0) <= 0}
                title="Previous frame"
              >
                ◀
              </button>
              <span className="muted paint-frame-at">
                {(frame ?? 0) + 1} / {reel}
              </span>
              <button
                className="btn"
                onClick={() => goFrame(Math.min(reel - 1, (frame ?? 0) + 1))}
                disabled={(frame ?? 0) >= reel - 1}
                title="Next frame"
              >
                ▶
              </button>
              {/* ⚠️ TWO BUTTONS WHERE THERE WAS ONE, and neither touches the tool, its size or its
                  colour — see addFrameAfter. When one of them is grey, the line at the end of this
                  row is on screen and says why. */}
              <button
                className="btn"
                onClick={() => addFrameAfter(false)}
                disabled={reel >= MAX_FRAMES}
                title="An empty frame after this one"
              >
                + Blank frame
              </button>
              <button
                className="btn"
                onClick={() => addFrameAfter(true)}
                disabled={reel >= MAX_FRAMES || !ownLines || !copyFits(strokes.length, ownLines)}
                title="A copy of this frame after it, ready to change"
              >
                Duplicate frame
              </button>
              {/* ⚠️ Next to the two that add, because the pair is the point — anything you can add
                  and not remove is a press you have to be careful with, and this one could not be
                  undone even by hand: there was no way to take a frame out at all. */}
              <button
                className="btn"
                onClick={dropFrame}
                disabled={frames < 1 && reel <= 1}
                title={
                  reel <= 1
                    ? 'Remove this frame — it is the last one, so the animation ends too'
                    : `Remove frame ${(frame ?? 0) + 1} and close the gap`
                }
              >
                − frame
              </button>
              {/* ⚠️ The pair that answer "do I have to draw all this again". This one is for a
                pose that is nearly the last one; the ↻ on a layer row is for the parts that never
                change at all. Disabled with work already here, because copying on top of it would
                double every stroke silently. */}
              <button
                className="btn"
                onClick={copyPrevFrame}
                disabled={!!ownLines || !lastLines || !copyFits(strokes.length, lastLines)}
                title={
                  ownLines
                    ? 'There is already something on this frame'
                    : 'Copy the frame before this one, so you can move it instead of redrawing it'
                }
              >
                ⧉ From last
              </button>
              {/* ⚠️ A LIST, NOT A SLIDER. Twenty-four steps in a track this wide is three pixels a
                  step under a thumb, and every one it passed on the way would have been a step to
                  undo. One pick is one step. */}
              <label className="paint-onion paint-hold" title="How long this frame stays up">
                <span className="sr-only">How long frame {(frame ?? 0) + 1} stays up</span>
                {/* the frame it is about changes under the hand while it plays */}
                <select
                  className="viz-select"
                  disabled={playing}
                  value={holdOf(holds, frame ?? 0)}
                  onChange={(e) => setHold(Number(e.target.value))}
                >
                  {Array.from({ length: HOLD_MOST }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {`Hold ×${n}`}
                    </option>
                  ))}
                </select>
              </label>
              {/* ⚠️ THE WORD SAYS WHICH IS WHICH AND THE COLOUR ONLY REPEATS IT, for anybody who
                  cannot tell the two apart. The dots are the colours actually painted. */}
              <label className="paint-onion" title="How many earlier frames show through">
                <span
                  className="paint-onion-dot"
                  style={{ background: ghostTints(paper).before }}
                  aria-hidden
                />
                <span className="muted">
                  Onion before<span className="sr-only">, frames showing through</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={GHOST_MOST}
                  step={1}
                  value={before}
                  onChange={(e) => setBefore(Number(e.target.value))}
                />
              </label>
              <label className="paint-onion" title="How many later frames show through">
                <span
                  className="paint-onion-dot"
                  style={{ background: ghostTints(paper).after }}
                  aria-hidden
                />
                <span className="muted">
                  Onion after<span className="sr-only">, frames showing through</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={GHOST_MOST}
                  step={1}
                  value={after}
                  onChange={(e) => setAfter(Number(e.target.value))}
                />
              </label>
              <button
                className="btn"
                /* ⏸ / ▶️ names what pressing does: an action, no pressed state and no `is-on` */
                onClick={() => setPlaying((v) => !v)}
                disabled={frameCount(drawingRef.current) < 2}
                title={playing ? 'Stop' : 'Play the animation'}
              >
                {playing ? '⏸' : '▶️'}
              </button>
              {/**
               * ⚠️ THE ONE PLACE A FRAME BECOMES A STATE. Without this the encoding is real and
               * unusable: `poses` could only be set by editing saved data, which is a feature
               * for whoever wrote it and nobody else.
               *
               * ⚠️ A LIST RATHER THAN A TEXT BOX, because the words are a vocabulary the room
               * owns and not a label somebody invents — typing "dead" when the park looks for
               * "down" is a pose that silently never shows. The same reason the part buttons are
               * buttons. See POSE_WORDS, which holds only the states that actually do something.
               *
               * ⚠️ AND IT SAYS WHAT THE DEFAULT COSTS YOU, which is nothing: a frame nobody has
               * claimed plays in the animation, exactly as every frame always has.
               */}
              {frame !== null && (
                <label className="paint-onion" title="What this frame is a pose of">
                  <span className="muted">frame {frame + 1} is</span>
                  <select
                    className="viz-select"
                    value={poses[String(frame)] ?? ''}
                    onChange={(e) => {
                      const v = e.target.value
                      mark('naming a frame')
                      setPoses((p) => {
                        const next = { ...p }
                        if (!v) delete next[String(frame)]
                        else next[String(frame)] = v
                        return next
                      })
                    }}
                  >
                    <option value="">part of the animation</option>
                    {POSE_WORDS.map((w) => (
                      <option key={w} value={w}>
                        the {w} pose
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="paint-onion" title="Frames a second">
                <span className="muted">{fps}fps</span>
                <input
                  type="range"
                  min={1}
                  max={24}
                  step={1}
                  value={fps}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    setFps(n)
                    drawParty.reel(frame, n)
                  }}
                />
              </label>
              {/* ⚠️ LAST IN THE ROW, so it takes a line under the controls and coming or going never
                  moves the button somebody is pressing — see frameLine for what it says and why */}
              {frameSays && (
                <p className="muted paint-note" role="status">
                  {frameSays}
                </p>
              )}
            </>
          )}
        </div>

        {/* colour, paper, opacity and size — named, because the layout orders on this class */}
        <div className="paint-row paint-draw">
          <span className="paint-swatches" role="group" aria-label="Colour">
            {/* ⚠️ Transparency sits in the SWATCH ROW, not as a tool. It is a colour you can load
              into anything: brush with it and you rub out, fill with it and you clear a region,
              draw a box in it and you cut an outline. Reaching it only through an eraser tool
              meant the bucket could never be given nothing, so an area could be painted but not
              un-painted. */}
            <button
              className={'paint-swatch paint-swatch-none' + (colour === NONE ? ' is-on' : '')}
              aria-label="Transparent"
              aria-pressed={colour === NONE}
              title="Transparent — paint or fill with nothing"
              onClick={() => pickColour(NONE)}
            />
            {/* Next to transparency because it is the same kind of thing: a colour any tool can be
              loaded with, rather than a mode the tools have to know about. */}
            <button
              className={'paint-swatch paint-swatch-rainbow' + (colour === RAINBOW ? ' is-on' : '')}
              aria-label="Rainbow"
              aria-pressed={colour === RAINBOW}
              title="Rainbow — the colour moves along as you draw"
              onClick={() => pickColour(RAINBOW)}
            />
            {SWATCHES.map((c) => (
              <button
                key={c}
                className={'paint-swatch' + (colour === c ? ' is-on' : '')}
                style={{ background: c }}
                aria-label={c}
                aria-pressed={colour === c}
                onClick={() => pickColour(c)}
              />
            ))}
          </span>
          {/**
           * ⚠️ THE SITE'S OWN PAD, not the operating system's colour dialog.
           *
           * `input type=color` hands the choice to a native window that looks like nothing else
           * here, covers what you are painting, and on some platforms is a modal you have to
           * dismiss before you can see whether the colour was right. The theme already has a pad
           * built for exactly this — hue rail, shade square, live — and a paint room choosing
           * colours is the same job. Reusing it also means one place to improve rather than two
           * that drift.
           */}
          {/**
           * ⚠️ FOLDED AWAY LIKE THE PAPER, and for a reason the screenshot made obvious: the pad is
           * about a hundred and fifty pixels tall and it was open all the time, which made it far
           * and away the largest thing between the tools and the paper. The controls were taking
           * more of the screen than the drawing.
           *
           * ⚠️ The swatches immediately to the left do NOT fold, which is what makes this safe.
           * Changing colour is most of what anybody does in here, and that is what those are for;
           * the pad is for mixing a shade the swatches do not have, which is a thing you go looking
           * for. The chip shows the colour you are on, so folding the controls does not fold the
           * state away with them.
           */}
          <span className="paint-colour paint-fold">
            <button
              className={'btn paint-fold-open' + (colourOpen ? ' is-on' : '')}
              aria-expanded={colourOpen}
              onClick={() => setColourOpen((v) => !v)}
              title="Any colour the swatches do not have"
            >
              <span
                className="paint-fold-chip"
                aria-hidden
                style={colour === NONE || colour === RAINBOW ? undefined : { background: colour }}
              />
              {/* ⚠️ "MIX" DID NOT READ AS A COLOUR PICKER. Watched somebody reach for the rainbow
                  swatch wanting a custom colour, because a band of every colour looks far more like
                  "choose one" than a word that could equally mean blending two. The swatches beside
                  it are all colours, so the odd one out has to say what it is for. */}
              Any colour
            </button>
            {colourOpen && (
              <span className="paint-fold-pop">
                <ShadePad
                  label="Colour"
                  value={colour === NONE || colour === RAINBOW ? '#22c55e' : colour}
                  onChange={pickColour}
                />
                <HexField
                  label="Colour code"
                  value={colour === NONE || colour === RAINBOW ? '' : colour}
                  onChange={pickColour}
                />
                <PaintPicks
                  recent={recent}
                  drawing={drawingColours}
                  value={colour}
                  onPick={pickColour}
                />
              </span>
            )}
          </span>
          {/**
           * ⚠️ BESIDE THE PAD, BECAUSE IT IS THE OTHER ANSWER TO THE SAME QUESTION. The pad
           * is for mixing a colour the swatches do not have; this is for one that is already in
           * the picture, and mixing it again by eye is the thing nobody should have to do.
           *
           * ⚠️ IT SAYS WHAT IT IS IN WORDS. A control explained only by a `title` is a
           * control unexplained on every phone on this site — the rule the games bar follows for
           * the same reason — and while it is armed the room says what it is waiting for on a line
           * at the end of this row, because on a touch screen there is no hover to tell you the
           * next press on the picture takes a colour rather than painting one.
           */}
          <button
            type="button"
            className={'btn paint-dropper' + (dropper ? ' is-on' : '')}
            /* ⚠️ A SWITCH UNDER ONE NAME, AND THE NAME IS THE WORDS ON IT. Armed, it used to read
               "Choose a spot" — an instruction about the picture, not about this button, since
               pressing it disarms — and with a fixed `aria-label` over it, what you read and what
               it was called were different words, so a voice-control user saying the ones on
               screen found nothing (WCAG 2.5.3). It reads "Copy a colour" either way, pressed
               while armed; the instruction moved to a line at the end of this row.

               ⚠️ AND THE I AFTER THEM IS THE KEY, NOT PART OF THE NAME: hidden from a reader, who
               is told it by aria-keyshortcuts, and from a finger, which has no key to press. The
               stylesheet takes it off for that, and in a canvas window, where the key is off. */
            aria-pressed={dropper}
            aria-keyshortcuts={inWindow ? undefined : 'I'}
            title="Take a colour that is already in the picture"
            onClick={() => setDropper((v) => !v)}
          >
            <span aria-hidden>💧</span> Copy a colour
            <span className="paint-key" aria-hidden>
              I
            </span>
          </button>
          {/**
           * ⚠️ PAPER IS FOLDED AWAY, and the reason is how often each one is wanted rather than
           * how important they are. Two identical pads side by side read as one choice with two
           * halves, so the wrong half got hit — and changing the paper is the rarer intention by a
           * long way, while changing the brush is most of what anybody does in here.
           *
           * ⚠️ The swatch still SHOWS the current paper, so folding it does not hide the state —
           * only the controls for it. That also takes a whole pad out of a toolbar that had grown
           * bulky enough to be worth complaining about.
           */}
          <span className="paint-colour paint-fold">
            <button
              className={'btn paint-fold-open' + (paperOpen ? ' is-on' : '')}
              aria-expanded={paperOpen}
              onClick={() => setPaperOpen((v) => !v)}
              title="The backdrop behind the picture — everything else here is paint"
            >
              <span
                className="paint-fold-chip"
                aria-hidden
                style={bg ? { background: bg } : undefined}
              />
              Paper
            </button>
            {paperOpen && (
              <span className="paint-fold-pop">
                <ShadePad label="Paper" value={bg ?? '#111111'} onChange={pickPaper} />
                <HexField label="Paper code" value={bg ?? ''} onChange={pickPaper} />
                <PaintPicks
                  recent={recent}
                  drawing={drawingColours}
                  value={bg}
                  onPick={pickPaper}
                />
                <button
                  className={'btn' + (bg === null ? ' is-on' : '')}
                  aria-pressed={bg === null}
                  onClick={() => pickPaper(null)}
                  title="No paper — the picture stays transparent"
                >
                  None
                </button>
              </span>
            )}
          </span>
          <label className="appearance-slider">
            {/* Renamed: "Alpha" read as a mode when it is really just how thin the paint is.
              Transparency proper is the swatch above. */}
            <span className="muted" title="How thin the paint is — 100 is solid">
              Opacity
            </span>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.01}
              value={alpha}
              onChange={(e) => {
                const a = Number(e.target.value)
                setAlpha(a)
                restyle({ a })
              }}
            />
            <span className="appearance-slider-val">{Math.round(alpha * 100)}</span>
          </label>
          <label className="appearance-slider">
            <span className="muted">Size</span>
            <input
              type="range"
              min={0.0015}
              max={0.09}
              step={0.0005}
              value={width}
              onChange={(e) => {
                const w = Number(e.target.value)
                setWidth(w)
                restyle({ w })
              }}
            />
            <span className="appearance-slider-val">{Math.round(width * 1000)}</span>
          </label>
          {/* ⚠️ BESIDE THE COLOUR AND THE SIZE, asked for. Picking a colour, picking a width
             and picking which strokes to apply them to is one activity, and selecting was two rows
             away from the other two — next to the layer stack, which is a different question. */}
          <span className="paint-row-divide" aria-hidden />
          <button
            className={'btn' + (selecting ? ' is-on' : '')}
            aria-pressed={selecting}
            onClick={() => {
              setSelecting((v) => !v)
              drop()
            }}
            title="Drag a box round some strokes, then move, copy or cut them"
          >
            ⬚ Select
          </button>
          {selecting && (
            <>
              <button
                className="btn"
                onClick={selectAll}
                title={`Everything on ${layerNames[layer]?.trim() || `layer ${layer + 1}`} — press again for every layer`}
              >
                All
              </button>
              <span className="muted paint-select-count">
                {sel.length ? `${sel.length} picked` : 'drag a box'}
              </span>
              <button className="btn" onClick={copy} disabled={!sel.length} title="Copy (Ctrl+C)">
                Copy
              </button>
              <button className="btn" onClick={cut} disabled={!sel.length} title="Cut (Ctrl+X)">
                Cut
              </button>
              {/* ⚠️ paste lands on the layer and frame you are on now — see paste() */}
              <button
                className="btn"
                onClick={paste}
                disabled={!clip.length}
                title={
                  frame === null
                    ? 'Paste (Ctrl+V)'
                    : 'Paste onto this frame (Ctrl+V) — the way to build the next pose'
                }
              >
                Paste{clip.length ? ` · ${clip.length}` : ''}
              </button>
              <button
                className="btn"
                onClick={erase}
                disabled={!sel.length}
                title="Delete the selection"
              >
                ✕
              </button>
            </>
          )}
          {/**
           * ⚠️ THE ARMED DROPPER'S WORDS, ON A LINE OF THEIR OWN rather than in `note`, the way
           * the text tool says how it works for as long as it is the tool. Set into `note`, the
           * disarm would clear whatever else it held — the text tool's instructions while T is
           * still the tool, or a "Kept" that has not timed out yet.
           *
           * ⚠️ AND LAST IN THIS ROW, NOT BESIDE `note` IN THE PANEL. A line that appears when you
           * press something must not appear above what you pressed — the reflow the text tool's
           * note was tied to the tool to avoid. Beside `note` it was a panel child with no order,
           * which in the rail (64rem and up) is 0 against this row's 1: arming the dropper put
           * the line above the 💧 button, dropped the button a line, and the second press, to
           * cancel, landed on a swatch. Inside the row, after the button, no breakpoint's
           * ordering of the rows can separate the two. scripts/paint-dropper-line.test.mjs holds
           * it there.
           */}
          {dropper && (
            <p className="muted paint-note" role="status">
              Choose a spot on the picture to copy its colour.
            </p>
          )}
        </div>

        {/**
         * What you do TO the picture, rather than what you draw it with.
         *
         * ⚠️ SPLIT OUT OF THE COLOUR ROW, which had grown to twenty-four controls holding
         * things you touch every few seconds next to things you touch once a session — swatches
         * and the size slider beside Clear, Fit and the zoom. One row of equal-looking buttons is
         * a list to read rather than a place you know your way around, and the only way to find
         * the size slider was to scan past everything else. Split by how often a hand reaches for
         * it, they sort themselves: colour and size stay under the paper where they are wanted
         * constantly, and this row sits lower with the rest of the furniture.
         */}
        <div className="paint-row paint-picture">
          {/**
           * ⚠️ FOLDED, because these two are the least reached for and cost the most room.
           *
           * Symmetry and Echo are twelve buttons between them, and on a 1024px screen they were
           * most of what pushed the main row onto a third line — measured at 133px for that row
           * alone. They are also modifiers you set once for a picture and then leave, unlike the
           * colour and the size, which change constantly. Behind one button they cost 37px instead,
           * and the button says when either is on so a mandala is never a mystery.
           */}
          <span className="paint-fold">
            <button
              /* ⚠️ reads as ON while an effect is live, not merely while the fold is open. A badge
                 two characters wide was not enough to notice — see the note on symmetry above,
                 and the person who could not find what was multiplying their strokes. */
              className={
                'btn paint-fold-open' +
                (fxOpen ? ' is-on' : '') +
                (symmetry || echo ? ' is-live' : '')
              }
              aria-expanded={fxOpen}
              onClick={() => setFxOpen((v) => !v)}
              title="Mirroring and trailing copies"
            >
              Effects
              {symmetry || echo ? (
                <span className="paint-fold-badge">
                  {symmetry ? `×${symmetry}` : ''}
                  {symmetry && echo ? ' ' : ''}
                  {echo ? `≈${echo}` : ''}
                </span>
              ) : null}
            </button>
            {fxOpen && (
              <span className="paint-fold-pop paint-fold-wide">
                {/* ⚠️ A MODIFIER, not a tool: it applies to whichever of the fifteen tools is selected, so
            one control multiplies the whole toolbar rather than adding one more thing to it. It
            is remembered per stroke, so turning it off later leaves what you already drew. */}
                <label className="inst-pick">
                  <span
                    className="muted"
                    title="Mirror what you draw around the middle of the picture"
                  >
                    Symmetry
                  </span>
                  <span className="paint-sym-row">
                    {SYMMETRIES.map((n) => (
                      <button
                        key={n}
                        className={'btn' + (symmetry === n ? ' is-on' : '')}
                        aria-pressed={symmetry === n}
                        onClick={() => {
                          setSymmetry(n)
                          restyle({ sy: n })
                        }}
                        title={n === 0 ? 'No mirroring' : `${n} mirrored segments`}
                      >
                        {n === 0 ? 'Off' : n}
                      </button>
                    ))}
                  </span>
                </label>
                {/* the second modifier, and it composes with the first: an echoed mandala is one stroke
            drawn twelve times, twice over, from two numbers in the file */}
                <label className="inst-pick">
                  <span className="muted" title="Fading copies trailing the way you drew">
                    Echo
                  </span>
                  <span className="paint-sym-row">
                    {ECHOES.map((n) => (
                      <button
                        key={n}
                        className={'btn' + (echo === n ? ' is-on' : '')}
                        aria-pressed={echo === n}
                        onClick={() => {
                          setEcho(n)
                          restyle({ e: n })
                        }}
                        title={
                          n === 0
                            ? 'No trailing copies'
                            : `${n} trailing ${n === 1 ? 'copy' : 'copies'}`
                        }
                      >
                        {n === 0 ? 'Off' : n}
                      </button>
                    ))}
                  </span>
                </label>
              </span>
            )}
          </span>
          {/* ⚠️ NAMED BRUSHES WERE REMOVED — "the name this brush is kind of pointless".
            The argument for them was that six controls make a way of drawing rather than a
            setting, which is true and still was not worth the row: naming a brush is a thing you
            have to decide to do before you can benefit from it, and nobody did. The tool, colour,
            width, symmetry and echo you were last using are still restored on their own (see
            saveLastKit), which is the part people actually relied on.

            paintKits is left in place and untouched, so anything already saved is still there and
            putting this back is a few lines rather than a rebuild. */}
          {/* ⚠️ NAMED, like the profile editor's. "Undo" is a promise you have to take on
              trust; "Undo turning it" is one you can check before you press it — which matters far
              more now that a press can take back a rotate, a paste or a whole cleared page rather
              than always exactly one stroke. */}
          <button
            className="btn"
            onClick={undo}
            disabled={!past.length}
            title={past.length ? `Undo ${past[past.length - 1].label} (Ctrl+Z)` : 'Nothing to undo'}
          >
            {/**
             * ⚠️ THE LABEL IS FIXED, and what it is about to undo lives in the title beside the
             * shortcut. Naming the step inline meant the button changed width with the last thing
             * you did — "Undo" to "Undo clearing the picture" is ninety pixels — in a row that
             * wraps, so finishing a stroke could push Redo, Clear and the zoom onto another line.
             * A control that moves the moment you use it is the same fault the text tool had, and
             * it is worse here because Undo is the one button you reach for repeatedly and fast.
             */}
            ↶ Undo
          </button>
          <button
            className="btn"
            onClick={redo}
            disabled={!future.length}
            title={
              future.length
                ? `Redo ${future[future.length - 1].label} (Ctrl+Shift+Z)`
                : 'Nothing to redo'
            }
          >
            ↷ Redo
          </button>
          <button
            className="btn"
            /* ⚠️ the paper counts. Clear resets the background too now, so a page with a colour on
             it and nothing drawn is still a page with something to clear — gating on strokes
             alone left the one case the fix was reported for unreachable. */
            disabled={!strokes.length && !bg}
            onClick={async () => {
              /* ⚠️ the question names the audience, because the answer changes what it does: while
               drawing together this clears everybody's page, not just yours. ⚠️ AND IT IS ASKED
               AGAIN IF THE AUDIENCE CHANGED WHILE IT WAS UP: a yes to clearing your own page is
               not a yes to clearing the one a friend has just started drawing on. */
              let all: boolean
              do {
                all = drawParty.getState().on
                const sure = await ask.confirm({
                  title: all
                    ? 'Clear the whole picture for everyone drawing?'
                    : 'Clear the whole picture?',
                  /* here, and not for a friend: see removeLayer. Undo gives the rest back with it: the
                     name, the speed and a minion's rig travel on a Clear's own step (see Rig) */
                  body: all ? undefined : 'Undo brings the drawing back.',
                  yes: 'Clear it',
                  no: 'Keep it',
                })
                if (!sure) return
              } while (all !== drawParty.getState().on)
              clearPage()
            }}
          >
            ✕ Clear
          </button>
          {/* ⚠️ THE BUTTONS ARE OUTSIDE THE LABEL, or pressing one would also put the focus on the
              slider, and the room ignores its keys, + and - among them, while an input has it. The
              slider zooms about the middle as they do; it used to hold the top-left corner still, so
              what you were looking at slid away as you dragged. */}
          <span className="paint-zoom" role="group" aria-label="Zoom">
            <button
              className="btn"
              aria-label="Zoom out"
              disabled={scale <= ZOOM.min}
              onClick={() => zoomMiddle(pressScale(scaleNow.current, -1))}
            >
              −
            </button>
            <label className="appearance-slider">
              <span className="muted">Zoom</span>
              <input
                type="range"
                min={ZOOM.min}
                max={ZOOM.max}
                step={0.1}
                value={scale}
                onChange={(e) => zoomMiddle(Number(e.target.value))}
              />
              <span className="appearance-slider-val">{scale.toFixed(1)}×</span>
            </label>
            <button
              className="btn"
              aria-label="Zoom in"
              disabled={scale >= ZOOM.max}
              onClick={() => zoomMiddle(pressScale(scaleNow.current, 1))}
            >
              +
            </button>
          </span>
          <button
            className="btn"
            disabled={scale === 1 && !off.current.x && !off.current.y}
            onClick={() => {
              off.current = { x: 0, y: 0 }
              setScale(1)
            }}
            title="Back to the whole picture"
          >
            ⤢ Fit
          </button>
        </div>

        {/* ⚠️ The board is transparent, not white. A drawing has no background of its own, which is
          what lets the same picture sit on a light profile and a dark one — so the checkerboard
          behind it is the page telling you where the paint ends and the page begins. */}
        {/* ⚠️ the stamp door is drawn here only while the gallery menu is shut — open, the menu
            hangs over this line on a phone, and draws the door itself (see StampDoor) */}
        {note && <PaintNote note={note} onStamp={galleryOpen ? undefined : openStamp} />}

        {/* ⚠️ The paper is a BACKDROP, not paint. See `bg` above — this is the same colour a
          profile block will put behind the strokes, so what you draw against is what other
          people will see it against. With no paper the checkerboard shows through, which is how
          you can tell transparent from white. */}
        {/**
         * ⚠️ THE SHAPE AND THE SIZE, said out loud, right above the paper.
         *
         * The board's aspect used to be whatever was left over once the controls had wrapped, and
         * the aspect IS the document — coordinates are fractions of it. So art came out a shape
         * nobody chose, and differently on a phone than on a desktop. Naming the shape makes it a
         * decision; printing the pixels means you never have to infer it from looking.
         */}
        {/**
         * The pet guide, in the rail with the other controls.
         *
         * ⚠️ IT USED TO SIT ACROSS THE TOP, and the note here said that was because every
         * instruction on it is about what to do on the paper. That was true when the controls were
         * a band above the picture, and it is the wrong shape now: measured, at the "add a part
         * that moves" step it is a 918x268 slab that pushed the paper down to y=568 on a 768-tall
         * screen — most of the paper off the bottom of it. Reported as the paint being shifted
         * when the pet wizard opens.
         *
         * The reason it gave still holds — it belongs beside the paper — and the rail IS beside
         * the paper now. Fourteen part buttons are four short rows in a column instead of one very
         * wide line, which is the shape they wanted all along.
         */}
        {/**
         * ⚠️ THE QUESTION, IN THE PAGE AND WHERE THE GUIDE WILL BE — see petAsk. Not
         * window.confirm: OK and Cancel cannot say which of them keeps the drawing, a phone's
         * dialog covers the drawing it is asking about, and this is a choice between two ways of
         * going on, not a warning to wave past.
         *
         * ⚠️ "KEEP DRAWING" FIRST AND FILLED, because it is the one that loses nothing and the one
         * the button did before it asked. "Start fresh" is ✕ Clear by another door (clearPage), so
         * what it takes is one Undo away, and the line under them says so — except while drawing
         * together, where the thing worth one line is that the page goes for everybody, the same
         * way ✕ Clear's own question changes its wording there.
         *
         * ⚠️ AND AN UNSAVED DRAWING IS TOLD WHAT UNDO IS WORTH. ✕ Clear asks "are you sure" first;
         * this is one press, and Undo is the whole of its net. That net is the room's history,
         * which is this visit's and no longer: the cleared page is no longer unsaved work, so its
         * draft on this device is dropped with it, and walking to another room and back returns an
         * empty page with nothing to undo. For a drawing that is kept somewhere that costs
         * nothing. For one that is not, "Undo brings the drawing back" was true and a good deal
         * less than it sounded, on the button a new minion is started from — so that case says
         * that the drawing is not saved, and how long Undo lasts.
         *
         * ⚠️ FOCUSABLE, AND DESCRIBED BY ITS TWO LINES — see the effect beside guideRef, which
         * puts the keyboard here when it opens. The name is what the button that opened it says.
         */}
        {petAsk && (
          <div
            className="paint-row paint-pet-guide paint-pet-ask"
            role="group"
            aria-label="Make a minion"
            aria-describedby={`${askId}-says ${askId}-undo`}
            tabIndex={-1}
            ref={guideRef}
          >
            <strong id={`${askId}-says`}>There is a drawing on this page.</strong>
            <span className="paint-pet-parts">
              <button className="btn" onClick={keepDrawing}>
                Keep drawing
              </button>
              <button className="btn btn-ghost" onClick={clearPage}>
                Start fresh
              </button>
            </span>
            <span className="muted" id={`${askId}-undo`}>
              {party.on
                ? 'Start fresh clears the page for everyone drawing.'
                : unsaved
                  ? 'This drawing is not saved. Undo brings it back until you leave Paint.'
                  : 'Undo brings the drawing back.'}
            </span>
          </div>
        )}
        {petStep && (
          <div className="paint-row paint-pet-guide" ref={guideRef}>
            {/**
             * ⚠️ FIRST, AND OUTSIDE EVERY STEP, so the creature and its four main parts are in
             * the same place whichever step is showing. First in the markup rather than by a
             * CSS `order`, so a keyboard and a screen reader meet it where the eye does.
             *
             * ⚠️ `petPreview` ITSELF, the object the moves and the casts below are handed — see
             * RigStrip's note on `art`.
             */}
            <RigStrip
              art={petPreview}
              layer={layer}
              full={layers >= MAX_LAYERS}
              clip={guideRef}
              onSlot={goSlot}
            />
            {petStep.phase === 'body' && (
              <>
                <strong>1 · Draw the body.</strong>
                <span className="muted">
                  Just the body — head, wings and legs come next, one layer each.
                </span>
              </>
            )}

            {petStep.phase === 'draw' && (
              <>
                <strong>Draw the {petStep.part}.</strong>
                {/**
                 * ⚠️ PICK THE ATTACK, THEN DRAW IT. The spell layer was the one thing in here
                 * nobody could use — "i never understood how to use the spell layer" — and the
                 * reason is that its name promises you are making a spell while its behaviour
                 * is to silently retune whichever casts the drawing had already earned. Choosing
                 * which cast you are drawing for turns an invisible modifier into a thing you
                 * decided to make, and puts it on 1 so the preview below plays exactly it.
                 *
                 * ⚠️ AND "the drawing decides" IS STILL THE DEFAULT, because it is what every
                 * creature made before today does and because whyCasts is a good answer when
                 * nobody has an opinion. This is a say in the order, not a replacement for it.
                 */}
                {partOf(petStep.part) === 'spell' && (
                  <label className="paint-pet-acts">
                    <span className="muted">This spell is a</span>
                    <select
                      className="viz-select"
                      value={spells[petStep.layer] ?? ''}
                      onChange={(e) => {
                        const v = e.target.value
                        mark('choosing a spell')
                        setSpells((s) => {
                          const next = { ...s }
                          if (!v) delete next[petStep.layer]
                          else next[petStep.layer] = v
                          return next
                        })
                      }}
                    >
                      <option value="">whatever the drawing earns</option>
                      {ALL_CASTS.map((k) => (
                        <option key={k} value={k}>
                          {CAST[k].short}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {/* ⚠️ A HIT IS NOT A BODY PART AND THE GENERIC SENTENCE SAID IT WAS. "Draw it
                    where it belongs on the body" is meaningless for an attack, and the word itself
                    is ambiguous — asked directly whether `hit` meant hitting them or being hit. */}
                {/* ⚠️ THE ONE PLACE THE MECHANIC HAS TO BE SAID. Where you draw it decides
                    reach, height and damage, and none of that is visible while you draw. The word
                    is also ambiguous — asked directly whether `hit` meant hitting them or being
                    hit — so it says whose swing it is in four words rather than a sentence. */}
                {partOf(petStep.part) === 'hit' ? (
                  <span className="muted">
                    A <code>hit</code> is a swing <em>you throw</em>. Out to the side reaches
                    further, above the head launches, bigger hurts more.
                  </span>
                ) : /* ⚠️ THE SECOND HALF OF A PAIR, AND IT HAS TO SAY SO. A tell is useless on
                       its own — it is the stage before a hit — so the one sentence it gets names
                       the hit, says when it is seen, and states the trade in the same breath.
                       The same shape the hit's own line uses, for the same reason: this is the
                       only place the mechanic is said, and nothing about it is visible while you
                       draw. */
                partOf(petStep.part) === 'tell' ? (
                  <span className="muted">
                    A <code>tell</code> is the pose it winds up in, just before every{' '}
                    <code>hit</code>. Draw it big and it winds up slower — easier to read coming,
                    easier to punish.
                  </span>
                ) : /* ⚠️ THE OTHER SIDE OF THE HIT, SAID IN THE SAME SHAPE. Three stages is three
                       sentences somebody has to hold at once, so each one names when it is seen
                       and what drawing it big costs — and they have to read as a set or the
                       middle one stops being obviously the middle. */
                partOf(petStep.part) === 'after' ? (
                  <span className="muted">
                    An <code>after</code> is the pose it lands in, once the <code>hit</code> is
                    done. Draw it big and it knocks them further back, and leaves you open longer.
                  </span>
                ) : (
                  <span className="muted">
                    You are on a new layer called <code>{petStep.part}</code>, so this part{' '}
                    {PART_DOES[partOf(petStep.part)]} on its own. Draw it where it belongs on the
                    body.
                  </span>
                )}
                <button className="btn btn-ghost" onClick={() => setPetStep({ phase: 'pick' })}>
                  Skip this one
                </button>
              </>
            )}

            {petStep.phase === 'pick' && (
              <>
                <strong>Add a part that moves.</strong>
                <span className="muted">Press one, then draw it. The name is what moves it.</span>
                <span className="paint-pet-parts">
                  {PART_WORDS.map((w) => (
                    <button
                      key={w}
                      className="btn"
                      disabled={layers >= MAX_LAYERS}
                      onClick={() => petAddPart(w)}
                      title={`A layer called ${w} — it ${PART_DOES[partOf(w)]}`}
                    >
                      {w}
                    </button>
                  ))}
                </span>
                {/**
                 * ⚠️ ITS OWN HEADING, BECAUSE FOUR BUTTONS IN A ROW OF EIGHTEEN WERE NOT A
                 * SYSTEM ANYBODY COULD SEE. `hit`, `tell`, `after` and `spell` used to sit at
                 * the end of the parts row under "Add a part that moves" — which is not what
                 * they do — and each explained itself only once you had pressed it, so finding
                 * out what they were for required already suspecting they were interesting.
                 * Reported exactly that way: "i am trying to test the new ability system but i
                 * cant understand it."
                 *
                 * ⚠️ AND IT SAYS WHAT THE SET IS BEFORE YOU PRESS ANYTHING. One sentence naming
                 * the three stages in the order they happen is the difference between four words
                 * and a thing with a shape.
                 */}
                <strong className="paint-pet-fight">Or give it a fight.</strong>
                <span className="muted">
                  A move has three stages and you can draw each one: the <code>tell</code> it winds
                  up in, the <code>hit</code> itself, the <code>after</code> it lands in.{' '}
                  <code>spell</code> aims the big ones.
                </span>
                <span className="paint-pet-parts">
                  {FIGHT_WORDS.map((w) => (
                    <button
                      key={w}
                      className="btn"
                      disabled={layers >= MAX_LAYERS}
                      onClick={() => petAddPart(w)}
                      title={`A layer called ${w} — it ${PART_DOES[partOf(w)]}`}
                    >
                      {w}
                    </button>
                  ))}
                </span>
                {/**
                 * ⚠️ WHAT IT HAS AND WHAT IT HAS NOT, which is how somebody learns a system
                 * exists at all. A list of buttons tells you what you could press; this tells
                 * you where you are in it, and the gaps are the instructions.
                 */}
                {/* ⚠️ ◌ FOR ASLEEP, which is neither: ✓ promised a move the park would not
                    give, and ○ would ask for a part that is already drawn */}
                <span className="muted paint-pet-has">
                  {petFight.map((f) => (
                    <span key={f.word} className={f.state === 'awake' ? 'is-on' : ''}>
                      {f.state === 'awake' ? '✓' : f.state === 'asleep' ? '◌' : '○'} {f.word}
                      {f.state === 'asleep' && ' (asleep)'}
                    </span>
                  ))}
                </span>
                {/* ⚠️ "SAVE", BECAUSE THAT IS THE WORD SOMEBODY LOOKS FOR. It said "✓ That is
                    everything", and the minion that was lost was lost while looking for Save.
                    On a phone this one is hidden while the pinned bar stands in for it, and is
                    back whenever the bar is not there — `.has-savebar`, see saveBarOn. */}
                <button
                  className="btn paint-pet-done"
                  disabled={!split.strokes.length}
                  onClick={finishPet}
                >
                  ✓ Save minion
                </button>
              </>
            )}

            {/**
             * ⚠️ THE ANSWER TO "RATHER THAN GUESSING WHAT IT WILL MOVE LIKE". Naming a layer and
             * hoping was the whole problem: the rig is invisible, so the only way to find out was to
             * keep it, adopt it, and go and look. The creature itself — the real renderer at the
             * real speed on the real drawing — is in RigStrip at the top of the guide now, where it
             * can be seen while you draw. This block is what it has UNDERSTOOD, in words, and what
             * it can do with it; both update every time you finish a stroke or name a part.
             *
             * ⚠️ AND THE STRIP SHOWS FRAMES WHEN THERE ARE FRAMES, because paintPet already
             * prefers a drawn animation over the rig — so it doubles as a way to watch a frame
             * animation without leaving the room, and the line below says which of the two a
             * given drawing is getting.
             */}
            {!!split.strokes.length && (
              <div className="paint-pet-preview">
                <span className="muted">
                  {frameCount(petPreview) > 1
                    ? `Playing your ${frameCount(petPreview)} frames — a drawing with frames is animated by them rather than by its layer names.`
                    : petParts.length
                      ? `So far: ${petParts.join(', ')}`
                      : 'Nothing is named yet, so all of it just breathes.'}
                </span>
                {/* ⚠️ ONLY WHEN SOMETHING IS ASLEEP — and it states, it does not suggest. Paint
                    never refuses a part; this is the one place it says the park will not use
                    one. See asleepLine. */}
                {petAsleep && <span className="muted">{petAsleep}</span>}
                {/**
                  ⚠️ THE NAME IS THE LOOK; THIS IS WHAT IT IS. Widening the word list covers the
                  common case — a cape flaps now because `cape` reads as a wing — but a sword that
                  should flap has no word and never will without lying about what it is. Asked for
                  as "in some scenarios you want the animation of a layer over drawing whatever it
                  is", and chosen as ACTS rather than MOVES: it changes the kind, so the motion,
                  the move it gives you, what it draws in front of and what it hangs off all
                  follow together. One idea instead of two.

                  ⚠️ A SELECT, NOT A ROW OF BUTTONS, and not in the layer rail. There are fifteen
                  kinds, the layer row already carries seven controls at 34–40px, and the wizard
                  has just been cut down for feeling like a lot. One control, on the layer you
                  have selected, next to the line that says what that layer does.

                  ⚠️ AND THE FIRST OPTION IS "WHAT IT IS CALLED", which is how you get back to
                  nothing stored. An override of a thing onto itself would be a map on every
                  drawing anybody ever opened this on — the same reason `swipe` is the absence of
                  a hit shape rather than a hit shape.
                */}
                {/* ⚠️ AND ON AN UNNAMED LAYER TOO, which the first version hid. A layer with no
                    name is a `body` that breathes, and "I drew a thing and never named it, but it
                    should flap" is the same wish as the named case — hiding the control there
                    would mean naming a layer something you do not mean, just to get at the dial
                    that exists so you do not have to. */}
                {petStep && (
                  <label className="paint-pet-acts">
                    <span className="muted">
                      Your{' '}
                      <strong>
                        {(layerNames[layer] ?? '').trim().toLowerCase().slice(0, 18) || 'layer'}
                      </strong>{' '}
                      acts like
                    </span>
                    <select
                      className="viz-select"
                      value={acts[layer] ?? ''}
                      onChange={(e) => {
                        const v = e.target.value
                        setActs((a) => {
                          const next = { ...a }
                          if (!v) delete next[layer]
                          else next[layer] = v
                          return next
                        })
                      }}
                    >
                      {/**
                        ⚠️ "ITSELF", BECAUSE THE SENTENCE HAS TO SURVIVE THE DROPDOWN. The label
                        and the option are read as one line, and this said "Your body acts like
                        what it is called — a body", which states the same fact three times and
                        answers a question nobody asked. Reported as reading odd, and it did.
                        "Your body acts like itself — it breathes" is the same information in the
                        order somebody would say it, and "a wing — it flaps" finishes the sentence
                        the same way.
                      */}
                      <option value="">itself — it {PART_DOES[partOf(layerNames[layer])]}</option>
                      {ACT_KINDS.map((k) => (
                        <option key={k} value={k}>
                          a {k} — it {PART_DOES[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {/**
                 * ⚠️ IT USED TO NAME THE MOVES AND NEVER SHOW ONE. "In a scrap: swipe, heavy
                 * gore, up buffet, down sweep" is four words, and four words is not a reason to
                 * call a layer `horn` — you had to take it on trust, keep the creature, adopt it
                 * and go and press things to find out what you had made. Said plainly: nobody
                 * picks a layer name for a fighting style they have never been shown.
                 */}
                {frameCount(petPreview) <= 1 && petStack && (
                  <span className="muted paint-pet-moves">
                    Your <strong>{petStack.name}</strong> is in front of your{' '}
                    <strong>{petStack.over}</strong>. <strong>▼</strong> on its row tucks it behind.
                    Looks only.
                  </span>
                )}
                {frameCount(petPreview) <= 1 && petMoves && (
                  <>
                    {/* ⚠️ SAY THAT THE LETTERS ARE KEYS. The buttons read "F kick" and
                        "↑ G big hit", which is a key, a direction and a name run together — and
                        nothing said so, so the row read as six move names with noise in front
                        of them. Reported as being confused by the preview options, with all
                        three rows of them pasted in as one block. */}
                    <span className="muted paint-pet-moves">
                      Your six moves, with the keys that throw them. Press one to watch it.
                    </span>
                    <MoveShow
                      art={petPreview}
                      moves={petMoves}
                      tall={92}
                      hits={hits}
                      /* ⚠️ the field below shows whichever of the nine you last pressed — see
                         CastShow.swing. No new control for it: the two pickers already exist. */
                      onPick={setShownSwing}
                      onShape={(part, shape) =>
                        setHits((h) => {
                          /* ⚠️ swipe is the ABSENCE of a choice, not a choice. Storing it would
                             put a map on every drawing anybody ever opened the wizard on, and
                             "nothing said means the drawing decides" is what keeps a creature
                             made before today fighting exactly as it did. */
                          const next = { ...h }
                          if (shape === 'swipe') delete next[part]
                          else next[part] = shape
                          return next
                        })
                      }
                    />
                    {/*
                      ⚠️ THE BIG ONES GET THE SAME TREATMENT THE SIX SWINGS ALREADY HAD, and
                      they needed it more: a swing at least happens next to the creature that
                      threw it. These cover most of a screen, arrive in pieces, and are the
                      only part of a creature you could not see without adopting it and walking
                      into the park. Asked for in those words.
                    */}
                    {/**
                      ⚠️ TWO SENTENCES HERE WENT STALE THE DAY THE PARK CHANGED UNDER THEM. This
                      said "three big ones on one cooldown" and "the picture decides which" —
                      both true when written, both wrong now: each has its own wait, and as a
                      PLAYER you choose your three before you walk in. The picture still decides
                      for the boss, which is the half that is still true and the half this room
                      is about.
                    */}
                    {/* ⚠️ and the same for 1, 2 and 3, for the same reason */}
                    <span className="muted paint-pet-moves">
                      And three big ones, on 1, 2 and 3 — each with its own wait.
                    </span>
                    {/**
                      ⚠️ THE SAME SPACE, NOT A NEW PANEL. Everything above this is something you
                      WATCH — a loop playing one move at a time — and what was asked for three
                      times is to MOVE: how fast you walk, how far that swing reaches when you are
                      the one swinging it, how big you are beside it. None of those are questions
                      a loop answers. It takes over the field rather than sitting under it,
                      because the wizard has already been cut down once for feeling like a lot.
                    */}
                    <CastShow
                      art={petPreview}
                      casts={petBoss.casts}
                      scale={petBoss.scale}
                      swing={shownSwing}
                      onPickCast={() => setShownSwing(null)}
                    />
                    {/* ⚠️ THE BUTTON IS HERE AND THE FIELD IS NOT — see the room level, beside the
                        map maker. This rail is about 300px wide, so a field in it is 300x187 and a
                        creature standing PARK_TALL of that is seventeen pixels tall: proportionally
                        honest and far too small to look at, let alone drive. "the walk it around is
                        so tiny inside the minion wizard." A thing you PLAY takes the room. */}
                    <button className="btn" onClick={() => setTrying(true)}>
                      ▶ Walk it around
                    </button>
                    {/**
                      ⚠️ WHY IT GOT THESE, WHICH NOTHING SAID. CastShow plays the three at the
                      real size and speed and saysOf describes how it fights, but nothing joined
                      the two — so "the picture decides which" was a rule you could only learn by
                      drawing twenty creatures. Reported the hard way: "I'm not sure how to cast
                      the bolt", about a creature that did not have one and could not have had
                      one. Every line is read off the same Temper the park fights, never off the
                      layer names — see whyCasts.
                    */}
                    {/**
                      ⚠️ FOLDED, BECAUSE THE READOUT GREW PAST WHAT ANYBODY READS. Under the
                      thumbnail there were seven paragraphs and a three-item list — each one
                      added for a real reason, none of them aware of the others — in a preview
                      that is already 526px tall inside a rail capped at 322. Reported plainly:
                      "the wizard feels like a lot and its not exactly helpful to me". A wall of
                      true sentences is not more helpful than one, it is less.

                      ⚠️ ONE DISCLOSURE, NOT THREE, and it NAMES what it is about rather than
                      saying "it" — both of those are EvanCook's lesson about the write-ups,
                      which were three identical dropdowns in a row until somebody looked at the
                      page signed out. What stays unfolded is what changes as you draw; what
                      folds is the reasoning, which you read once.
                    */}
                    <details className="paint-pet-why-more">
                      <summary>Why it got these three</summary>
                      <ul className="paint-pet-why">
                        {whyCasts(petBoss).map(({ kind, because }) => (
                          <li key={kind}>
                            <strong>{CAST[kind].short}</strong> — {because}
                          </li>
                        ))}
                      </ul>
                      <span className="muted paint-pet-moves">{swapRanged(petBoss)}</span>
                      <span className="muted paint-pet-moves">
                        As a boss the picture decides which three; walking it into the park
                        yourself, you choose.
                      </span>
                      <span className="muted paint-pet-moves">
                        Called out as a boss: {petBoss.says} <strong>{petBoss.life}</strong> health.
                      </span>
                    </details>
                    {/**
                      ⚠️ WHAT THE SPELL LAYER DID, BECAUSE IT SAID NOTHING AT ALL. The layer was
                      recognised — "spell is where your big moves land" appeared in the list of
                      parts — and then nothing anywhere told you it had changed the casts you
                      were looking at. Reported as "the wizard tells me nothing about it", which
                      is the same failure as a control explained only by a tooltip: the feature
                      happened and the person could not tell.

                      ⚠️ AND IT SAYS WHAT TO DRAW when there is none, because "you can shape
                      these" is not discoverable from an absence. The wording is the hit layer's,
                      which has taught this idea for a long time: draw a longer one and it
                      reaches further.
                    */}
                    {/* ⚠️ STAYS UNFOLDED, because it is the one line here that answers "did
                       what I just drew do anything" — see the note above on what folds. Short
                       enough to read at a glance: the how-to half only appears when there is no
                       spell layer to describe, since that is the only time it is news. */}
                    <span className="muted paint-pet-moves">
                      {petSpell
                        ? spellSays(petSpell, petBoss.casts.includes('bolt'))
                        : 'Name a layer spell to aim these: long reaches further, fat covers wider, one or the other. A curved line curves what travels; more lines make a burst.'}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="paint-shape-row">
        <label className="paint-shape">
          {/* ⚠️ SHAPE, because "Paper" is already the background COLOUR two rows up. The same
             word on two controls that do different things is not a naming quibble: one of them is
             always the wrong one to have pressed. */}
          <span className="muted">Shape</span>
          <select
            className="viz-select"
            value={shape}
            onChange={(e) => {
              /**
               * ⚠️ THE PICTURE COMES WITH IT. Points are a fraction of the page, so a new page
               * shape re-proportions everything already on it — see reshapeStrokes. The strokes are
               * re-laid to keep what was drawn, and only the empty page is a free swap.
               *
               * ⚠️ AND FREE KEEPS WHAT YOU HAD rather than handing the page back to the
               * furniture, which is the same rule the first stroke follows.
               */
              const id = e.target.value
              const before = shapeAr || (dims.h ? dims.w / dims.h : 0)
              const after = PAPER_SHAPES.find(([k]) => k === id)?.[2] || 0
              if (
                strokes.length &&
                before > 0 &&
                after > 0 &&
                Math.abs(before / after - 1) > 0.002
              ) {
                mark('changing the paper shape')
                setStrokes((list) => reshapeStrokes(list, before, after))
              }
              if (!after && before > 0) setFreeAr(before)
              setShape(id)
              try {
                localStorage.setItem('paint_shape_v1', id)
              } catch {
                /* private mode: it holds for this visit */
              }
            }}
          >
            {PAPER_SHAPES.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {/* ⚠️ MOVED DOWN FROM THE BRUSH ROW. Keeping a picture, opening the gallery and the
            stroke count are about the DOCUMENT, which is what this row already is — and that row
            had fourteen controls in it, twice its own width, so it wrapped onto three lines and
            pushed the paper off the bottom of the screen. */}
        {/**
         * ⚠️ A MENU ON ITS OWN BUTTON, NOT A ROW IN THE RAIL. The list used to be a full-width
         * row in the layout, which on a wide screen meant it opened INSIDE the column of controls
         * and pushed everything under it down: "when gallery is open it makes you have to scroll
         * the settings". Sixteen kept pictures is a taller list than the rail is, and always will
         * be, so it cannot be a thing the rail makes room for.
         *
         * Anchored to the button that opens it, it costs the layout nothing whether it is up or
         * down — the same bargain the tool grid makes. It opens UPWARDS while this row sits at the
         * bottom of the screen, and below the row once the page has scrolled it up: see useMenuRoom.
         */}
        <span className="paint-gallery-anchor" ref={galleryAnchor}>
          <button
            className={'btn' + (galleryOpen ? ' is-on' : '')}
            aria-expanded={galleryOpen}
            onClick={() => setGalleryOpen((v) => !v)}
            title="Drawings you have kept"
          >
            🖼️ Gallery{saved.length ? ` · ${saved.length}` : ''}
          </button>
          {galleryOpen && (
            <div className="paint-gallery">
              {/* ⚠️ "Stamp it on a map", ABOVE THE PICTURE JUST KEPT. A Keep opens this menu,
                  and the menu covers the note the door would otherwise be in — see StampDoor.
                  It draws nothing unless the note is a clean Keep's. */}
              <StampDoor note={note} onStamp={openStamp} intoView />
              {!saved.length ? (
                <span className="muted">
                  Nothing kept yet. Draw something, then press <strong>Keep</strong>.
                </span>
              ) : (
                <>
                  {/* ⚠️ SAID HERE, WHERE THE PICTURES ARE. The line under the canvas says what you
                      keep follows your account; when the account would not take one, this is
                      the only place that could ever have told you which. */}
                  {artOffLine && (
                    <p className="muted paint-gallery-off" role="status">
                      {artOffLine}
                    </p>
                  )}
                  <ul className="paint-gallery-list">
                    {saved.map((a: Art) => (
                      <li key={a.id}>
                        <ArtThumb art={a.art} />
                        <span className="paint-gallery-name" title={a.name}>
                          {a.name}
                        </span>
                        <span className="muted paint-gallery-meta">
                          {a.art.strokes.length} strokes
                        </span>
                        <button
                          className="btn"
                          onClick={() => {
                            openArt(a.art, a.name)
                            setMenuSays('')
                            /* a kept picture, so not unsaved — read once it has landed */
                            setCleanAsk((n) => n + 1)
                          }}
                          title="Open this, replacing what is on the board"
                        >
                          Open
                        </button>
                        <button
                          className="btn"
                          onClick={() => bringIn(a)}
                          title={`Put “${a.name}” on top of this picture, as a layer`}
                        >
                          + Layer
                        </button>
                        <button
                          className="btn"
                          onClick={() => setSaving(a.art)}
                          title={`Save “${a.name}” as a picture, an animation or a shot file`}
                        >
                          ⤓
                        </button>
                        <button
                          className="btn"
                          aria-label={`Delete “${a.name}”`}
                          onClick={async (e) => {
                            /* read before the question: by the time it is answered the event is
                               over, and after a yes this button has gone with its row */
                            const menu = e.currentTarget.closest('.paint-gallery-anchor')
                            const sure = await ask.confirm({
                              title: `Delete “${a.name}”?`,
                              yes: 'Delete',
                              no: 'Keep it',
                              backTo: () => menu?.querySelector('button') ?? null,
                            })
                            if (sure) removeArt(a.id)
                          }}
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {/* ⚠️ AFTER THE LIST AND NOT INSIDE IT, so somebody with nothing kept can still open
                  the shot a friend sent them. The line beside it answers this and + Layer both. */}
              <div className="paint-shot-open">
                <label className="btn">
                  Open a shot file
                  <input
                    type="file"
                    accept=".json,application/json"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      /* or choosing the same file again, once it has been fixed, does nothing */
                      e.target.value = ''
                      if (file) void openShot(file)
                    }}
                  />
                </label>
                <span className="muted" role="status">
                  {menuSays}
                </span>
              </div>
            </div>
          )}
        </span>
        {/* ⚠️ paint-keep: the one button in this room that has to be FOUND rather than looked
            for. Asked for in these words — "the keep button is the smallest button and i want
            everyone to save anything they make" — and it was: 64x21 at 1440, the smallest
            labelled control in a row of six. See the rule in index.css for the sizes. */}
        <button
          className="btn paint-keep"
          disabled={!strokes.length}
          onClick={async () => {
            const name = await askName({
              title: 'Name this picture',
              max: NAME_MAX,
              yes: 'Keep it',
            })
            if (!name) return
            setDocName(name)
            const item = saveArt({ ...drawingRef.current, name })
            if (item) markSaved()
            /**
             * ⚠️ WHICH WALL, RATHER THAN JUST "NO". A keep can now fail three ways and
             * they want three different things done about them — draw something, simplify it,
             * or delete a picture — so one message would be wrong twice. The store knows which
             * and says so through keepTrouble; repeating its rules here would be a second copy
             * free to disagree with them.
             *
             * ⚠️ AND WHETHER IT REACHED THE DISK, which used to pass in silence. A full
             * quota is caught inside the store and the picture stays for the visit — a keep
             * that threw would be worse — but somebody who is told "Kept" and then loses it on
             * reload has been misled by this line rather than by the storage. See gallerySaved.
             */
            const why = item
              ? null
              : keepTrouble() === 'too-big'
                ? 'That picture is too big to keep. Try it with fewer strokes.'
                : keepTrouble() === 'full'
                  ? 'Your gallery is full — delete a picture to make room for this one.'
                  : 'Nothing to keep yet.'
            const said = {
              text: why
                ? why
                : gallerySaved()
                  ? `Kept “${item!.name}”`
                  : `“${item!.name}” is here for now, but this browser is out of room — delete a picture to keep it for good.`,
              /* a clean Keep offers the map maker, holding this picture — see stampNext */
              next: stampNext(item, gallerySaved()),
            }
            setNote(said)
            /* clears only itself — see the same line in finishPet. How long: see keptNoteMs */
            window.setTimeout(
              () => setNote((now) => (now === said ? null : now)),
              keptNoteMs(said.next),
            )
            if (item) setGalleryOpen(true)
          }}
        >
          ⬇ Keep
        </button>
        {/* ⚠️ Beside Keep because it ENDS in a keep — it is the same job with the steps said out
            loud, and the minion falls out at the end. */}
        <button
          /* where the focus goes back to when the guide's question is answered — see askWasUp */
          ref={minionOpener}
          className={'btn' + (guideUp ? ' is-on' : '')}
          /* ⚠️ AN OPENER, SO EXPANDED, NOT PRESSED. It opens the minion guide (`.paint-pet-guide`,
             which scrolls itself into view) and pressing it again closes the guide and leaves the
             drawing exactly as it is. On `aria-pressed` the shared look drew it hollow at rest —
             "off" — between a filled Keep and a filled Download, on the button the Games room's
             Minions page sends people here to press. Download and the pets' Adopt are the same.
             ⚠️ THE QUESTION BEFORE THE GUIDE IS OPEN TOO (see petAsk): it stands where the guide
             does, and pressing this again is the third answer to it — neither, leave it all. */
          aria-expanded={guideUp}
          onClick={() => {
            if (!guideUp) return startPetWizard()
            setPetAsk(false)
            setPetStep(null)
          }}
          title={
            guideUp
              ? 'Stop the guide — your drawing stays exactly as it is'
              : 'Walk me through making a creature that moves'
          }
        >
          🐾 Make a minion
        </button>
        {/**
         * ⚠️ A DIFFERENT WORD AND A DIFFERENT ARROW FROM KEEP, deliberately. Keep puts a picture
         * in the gallery on this site; this puts a file on your device. Two buttons a thumb apart
         * that both say ⬇ would be the same button as far as anybody reading quickly is
         * concerned, and the one that writes to your downloads folder is the wrong one to guess.
         */}
        <button
          className={'btn' + (saving ? ' is-on' : '')}
          /* it opens the save panel below, so expanded, not pressed: pressed drew it hollow at
             rest, and hollow AND faded on a blank canvas, beside a Keep that was only faded */
          aria-expanded={!!saving}
          /* ⚠️ the drawing's strokes: a page with only a guide on it would download as blank */
          disabled={!split.strokes.length}
          /* ⚠️ under its own name, or none. A shot file is opened by somebody else, who sees the
             name it was saved with and nothing else to tell two of them apart by. */
          onClick={() => setSaving((v) => (v ? null : { ...drawingRef.current, name: docName }))}
          title="Save this as a picture, an animation or a shot file you can send"
        >
          ⤓ Download
        </button>
        {call.inCall && (
          <button
            className={'btn' + (party.on ? ' is-on' : '')}
            /* a switch: "◉ Drawing together" said what was true, which is a state rather than
               what pressing does, so the name stays "Draw together" and pressed says whether —
               the ◉ / ◎ is a marker for the eye */
            aria-pressed={party.on}
            ref={togetherRef}
            onClick={() => drawParty.setOn(!party.on)}
            title={
              party.on
                ? 'Stop sending your strokes to the call'
                : 'Draw together — finished strokes go to everyone in the call, and a blank page gets their drawing'
            }
          >
            <span aria-hidden>{party.on ? '◉' : '◎'}</span> Draw together
          </button>
        )}
        {party.on && Object.keys(party.peers).length > 0 && (
          <span className="muted paint-peers">with {Object.values(party.peers).join(', ')}</span>
        )}
        {/* one string, as the piano roll's count is: a node-by-node reader got "20 stroke s" */}
        <span className="muted paint-count">
          {`${strokes.length} stroke${strokes.length === 1 ? '' : 's'}`}
        </span>
        <span className="muted paint-dims" role="status">
          {dims.w > 0 ? `${dims.w}×${dims.h}` : '—'}
          {dims.h > 0 ? ` · ${(dims.w / dims.h).toFixed(2)}:1` : ''}
        </span>
        {/**
         * ⚠️ THE TOOLS FOLD AWAY, the way the visualiser's panel does — asked for because
         * fullscreen still had a wall of controls above the paper. It is most useful there, and
         * it costs nothing on the ordinary page, so it is not hidden behind a media query.
         *
         * ⚠️ IT NO LONGER RESIZES THE PAPER, which is why the class it sets is `tools-away`. The
         * tools go and their place stays, so the picture is where you left it whichever way you
         * press this.
         *
         * ⚠️ This row stays, whatever happens, because the way back is in it. A control that can
         * hide the control that un-hides it is a trap.
         */}
        <button
          className="btn"
          /* a fold, so it says expanded, as the visualiser's ▴ / ▾ does: pressed made "⌄ Tools,
             pressed" mean the tools were HIDDEN, and drew the resting state hollow */
          aria-expanded={!toolsHidden}
          onClick={() => setToolsHidden((v) => !v)}
          title={toolsHidden ? 'Show the tools' : 'Hide the tools and draw'}
        >
          {toolsHidden ? '⌄ Tools' : '⌃ Tools'}
        </button>
        {/**
         * ⚠️ FREE, AND THAT IS WHY IT EXISTS. You asked whether a stroke-by-stroke replay would
         * cost too much space: it costs NONE. A drawing here has always been an ordered list of
         * strokes rather than an image, so the recording of how it was made IS the file — this
         * reads the list you already have, in the order it is already in. Nothing is saved,
         * nothing is duplicated, and it works on anything in the gallery the moment you open it.
         *
         * Offered only once there is something to watch, because a replay of one stroke is a
         * button that appears to do nothing.
         */}
        {split.strokes.length > 1 && (
          <button
            className="btn"
            /* ⏹ / ▶ Replay names what pressing does: an action, no pressed state */
            onClick={() => setReplayAt((v) => (v === null ? 0 : null))}
            title={replayAt !== null ? 'Stop and show the whole picture' : 'Watch it draw itself'}
          >
            {replayAt !== null ? '⏹ Replay' : '▶ Replay'}
          </button>
        )}
        {replayAt !== null && (
          <label className="appearance-slider paint-replay-speed" title="Strokes a second">
            <span className="muted">Speed</span>
            <input
              type="range"
              min={1}
              max={60}
              step={1}
              value={replaySpeed}
              onChange={(e) => setReplaySpeed(Number(e.target.value))}
            />
            <span className="appearance-slider-val">{replaySpeed}</span>
          </label>
        )}
        <button
          className="btn"
          onClick={toggleFull}
          title="Fill the screen with the room — the tools come too"
        >
          ⛶
        </button>
      </div>
      {typing && (
        /**
         * ⚠️ NOTHING TO LOOK AT, ON PURPOSE. The bar that used to sit here showed you the words
         * you could already see on the paper, and offered a size you could already set by
         * dragging. What is left is a field with no appearance, which exists for the two things a
         * window keydown listener cannot do: raise the keyboard on a phone, and let an IME
         * compose a character.
         *
         * ⚠️ IT TAKES THE FOCUS BACK whenever a picker is touched — choosing a colour mid-word
         * moves the focus to that button, and the next letter would go nowhere. See the effect
         * beside pendingText.
         */
        <textarea
          ref={typeBox}
          className="paint-typing-hidden"
          value={typing.words}
          maxLength={240}
          aria-label="The words to put on the picture"
          onChange={(e) => setTyping((v) => (v ? { ...v, words: e.target.value } : v))}
          onKeyDown={(e) => {
            /* ⚠️ stopped as well as handled: the room listens for Escape and Ctrl+Z on the
               window, and a half-typed word is not a selection to drop or an edit to undo */
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              e.stopPropagation()
              placeText()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              dropText()
            } else if (e.key === 'Enter') {
              /* Shift+Enter is a new line, and the window must not hear it either */
              e.stopPropagation()
            }
          }}
        />
      )}
      {saving && <SaveArt art={saving} onClose={() => setSaving(null)} />}
      {ask.dialog}
      {making && (
        <>
          {/* ⚠️ CLOSING IS FINISHING, so an errand that started in the minions room ends back
              there — see goBackIfSent. A map is made to be walked, and the place you walk it is
              exactly the room the button was pressed in. On the canvas the maker stays open in this
              window after that, and the button closes it again. */}
          <button
            ref={mapTop}
            className="btn is-on paint-map-close"
            onClick={() => {
              if (errand.current === 'map') goBackIfSent('map')
              else setMaking(false)
            }}
          >
            {mapErrand ? '✓ Done — back to Minions' : '✕ Close the map maker'}
          </button>
          <MapMaker stamp={stampFirst} />
        </>
      )}
      {/* ⚠️ AT THE ROOM'S WIDTH, LIKE THE MAP MAKER, AND FOR THE SAME REASON. Inside the rail
          this was 300px across, which puts a creature at seventeen pixels — the one number the
          field exists to show, shown too small to see. A thing you drive takes the room over and
          gives the board back when you are done. */}
      {trying && (
        <TryField
          art={petPreview}
          allowed={petAllowed}
          ownsKey={ownsKey}
          onDone={() => setTrying(false)}
        />
      )}
      {morphing && (
        <MorphStudio
          art={morphing}
          ownsKey={ownsKey}
          onClose={() => {
            setMorphing(null)
            /* back to the button that opened it, so a keyboard is where it left off */
            window.setTimeout(() => morphOpener.current?.focus(), 0)
          }}
          onBake={bake}
          bakeOff={party.on ? NOT_TOGETHER : undefined}
        />
      )}
      <div
        className={
          'paint-board' +
          (bg ? ' has-paper' : '') +
          (shapeAr ? ' has-shape' : '') +
          (boardAway ? ' is-away' : '')
        }
        ref={host}
        /* ⚠️ Asked for, and the cost is honest: a double-click here also leaves two dots, because
           the board is a drawing surface and every press on it paints. The browser's own
           double-click rules do the work, so two deliberate presses in one spot go fullscreen and
           two strokes anywhere apart do not — and undo takes the dots back. */
        onDoubleClick={toggleFull}
        style={
          shapeAr
            ? ({
                ...(bg ? { background: bg } : null),
                '--paint-ar': String(shapeAr),
              } as CSSProperties)
            : bg
              ? { background: bg }
              : undefined
        }
      >
        <canvas
          ref={view}
          className={'paint-canvas' + (dropper ? ' is-picking' : '')}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onContextMenu={(e) => e.preventDefault()}
        />
        {/**
         * ⚠️ OVER THE PAPER, SO NOTHING IS DRAWN UNDER A QUESTION. Bringing a draft back replaces
         * the page, so a stroke made while it is being asked would be thrown away by the answer.
         * Covering only the paper leaves every other control where it was.
         */}
        {offer && (
          <div className="paint-offer" role="group" aria-label="Unsaved work" ref={offerRef}>
            <ArtThumb
              art={{
                v: 1,
                name: offer.body.session.name ?? '',
                ratio: offer.body.session.ratio ?? 1,
                bg: offer.body.session.bg,
                layers: offer.body.session.layerNames,
                /* ⚠️ the sketch when the sketch is all there is, or the question is asked beside
                   an empty picture and Start fresh throws away work nobody was shown */
                strokes: offer.body.session.strokes.length
                  ? offer.body.session.strokes
                  : (offer.body.session.guide?.strokes ?? []),
              }}
              w={96}
              h={72}
            />
            <strong>Your unsaved {offer.body.minion ? 'minion' : 'drawing'}</strong>
            <span className="muted">from {offerWhen}</span>
            <span className="paint-offer-do">
              <button className="btn" onClick={bringBack}>
                Bring it back
              </button>
              <button className="btn btn-ghost" onClick={startFresh}>
                Start fresh
              </button>
            </span>
          </div>
        )}
        <StarterStrip
          show={blank}
          board={host}
          steps={starterSteps(viewer.authed && !viewer.suspended)}
          onPick={loadStarter}
        />
        {hitGuide && (
          <span className="paint-reach" aria-hidden>
            <i className="paint-reach-mid" style={{ left: `${hitGuide.cx * 100}%` }} />
            <i style={{ left: `${hitGuide.left * 100}%` }} />
            <i style={{ left: `${hitGuide.right * 100}%` }} />
            <b style={{ left: `${hitGuide.right * 100}%`, top: `${hitGuide.cy * 100}%` }}>
              {/* ⚠️ THE PINCHED CASE HAS TO SAY SO. When the body is big the outer mark lands
                  on the page edge and the dashed line coincides with the board's own border,
                  where it is invisible — watched exactly that. The line being lost is fine
                  because the answer is then simply "the edge", but only if something says it. */}
              {layerAsleep
                ? ASLEEP_HERE
                : hitNow
                  ? `reach ${hitNow.reach.toFixed(1)} · hits for ${hitNow.bite}`
                  : hitGuide.pinched
                    ? 'full reach — the edge of the page'
                    : 'full reach'}
            </b>
          </span>
        )}
        {/* ⚠️ ON THE BOARD, WHERE THE HIT'S OWN READOUT IS, because it answers the same question
            about the stroke you are making right now. No ruler beside it: a tell has no reach to
            measure, only a cost, so a mark on the page would be drawing a line that means
            nothing. */}
        {tellNow !== null && (
          <span className="paint-reach paint-reach-say" aria-hidden>
            <b>{tellNow}</b>
          </span>
        )}
        {petCrop && (
          <span
            className="paint-crop"
            ref={cropRef}
            /* ⚠️ no position here: placeCrop owns it, because the zoom and the pan live in refs
               that React never re-renders for. Set in both places they would disagree. */
            aria-hidden
          >
            <i>your minion · hitbox</i>
          </span>
        )}
        {/* ⚠️ ALWAYS HERE, AND EMPTY UNTIL THERE IS SOMETHING TO SAY. A status line added to the
            page together with its words is often not read out at all. */}
        <span className="paint-wheel-hint" role="status">
          {hint ? WHEEL_HINT : ''}
        </span>
      </div>

      {/* ⚠️ BELOW THE PICTURE. It is a standing note rather than a control, and thirty-five
          pixels of it sat between the tools and the paper on every visit. */}
      {!call.inCall && (
        <AlsoTogether id="paint">Anyone in a call with you can draw on this page too.</AlsoTogether>
      )}
      {/* ⚠️ THE ONLY PART OF THIS ANYBODY NEEDED. It used to explain that drawings are kept as
          strokes rather than an image, and that this is why they stay sharp, why undo is free and
          why one fits in a profile — all of which are reasons the format was chosen, not things
          somebody drawing a cat has to know. The sentence they might actually want is where a
          kept drawing goes — and that depends on who is looking, which is why it is four
          sentences: "Nothing here is uploaded." was said to members too, whose drawings sync, the
          members' line would be false for a paused account, whose keeps are refused, and the
          visitor's "sign in" is a door a build with no backend does not have.

          ⚠️ AND IT GOES WITH THE PAPER WHILE THE MAP MAKER IS OPEN. Every one of those sentences
          is about a DRAWING, and the map maker has a Keep of its own into a store with other
          rules: maps are not one of the kinds library/cloud.ts syncs, so a visitor's kept map is
          never carried to the account by signing in, and a paused member's refused one is not
          owed. Left up, the line sat under "⬇ Keep the map" promising both. MapMaker says where
          each map went itself. */}
      {!making && <p className="muted paint-note">{paintNote(viewer)}</p>}
      {/**
       * ⚠️ PINNED ABOVE THE NAV ON A PHONE, WHERE A THUMB ALREADY IS. The guide's own Save sits
       * at the bottom of a box that scrolls inside the page, so on a phone it was under the fold of
       * a scroller under the fold — and the drag that goes looking for it is the same drag that,
       * at the top of the page, refreshes it. CSS shows this bar only below the 700px rail, and
       * hides the guide's button while this bar is on the page, so there is one Save, not two —
       * and not none: the guide's own comes back whenever this one steps aside (`.has-savebar`).
       *
       * ⚠️ PORTALLED TO <body>, because a fixed box inside a transformed ancestor is fixed to the
       * ancestor: rooms reveal with a transform, which would carry this bar off its anchor.
       *
       * ⚠️ WHICH IS ALSO WHY NO RULE ABOUT THE ROOM HIDES IT. Out here it is not inside
       * `.paint-wrap`, so it is on the page exactly when `saveBarOn` says so and at no other time.
       */}
      {saveBarOn &&
        createPortal(
          <div className="paint-savebar" role="region" aria-label="Save your minion">
            <button className="btn" disabled={!split.strokes.length} onClick={finishPet}>
              ✓ Save minion
            </button>
            {unsaved && (
              <span className="muted">
                {draftRefused ? 'Not kept on this device — save soon' : 'Draft kept on this device'}
              </span>
            )}
          </div>,
          document.body,
        )}
    </section>
  )
}
