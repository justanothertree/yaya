import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { moveTab } from '../ui/tabStrip'
import {
  TAPS,
  hasTap,
  binCount,
  fftSize,
  liveTaps,
  readSpectrum,
  readSpectrumAll,
  readWaveform,
  readWaveformAll,
  binCountAll,
  fftSizeAll,
  subscribeTaps,
  type TapId,
} from '../audio/audioTap'
import { vizFloat } from '../audio/floatingViz'
import { usePlayingTaps } from '../audio/usePlayingTaps'
import { monitorOn, setMonitor, startLocalMic, stopLocalMic } from '../audio/localMic'
import { stageDoors } from '../audio/stageDoors'
import { playCallSound } from '../voice/ringtone'
import {
  VISUALS,
  ART_STYLES,
  type ArtStyle,
  defaultTrail,
  makeVisual,
  ownsItsBuffer,
  type Ink,
  type VisualId,
} from '../audio/visualModes'
import { makeFeatureReader } from '../audio/audioFeatures'
import { CLEAN_MODES, EFFECTS_OFF, readKept, writeKept } from '../audio/cleanLook'
import {
  PALETTES,
  morphLabel,
  morphOrder,
  morphRamp,
  morphStart,
  type RGB,
} from '../audio/palettes'
import { readInk as readInkShared } from '../audio/ink'
import { PATHS, pathPoint, type PathId } from '../audio/autoPath'
import {
  deletePreset,
  presetsSaved,
  readPresets,
  savePreset,
  type VizPreset,
} from '../audio/vizPresets'
import { gallery, subscribeGallery } from '../draw/gallery'
import { bakeSize, bakeSprite, type Sprite } from '../audio/artSprite'
import { useSharedWindow } from '../party/useSharedWindow'
import { motionReduced, onMotionChange } from '../ui/motion'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { handsAreOn, inPane } from '../instrument/keyOwner'
import { storedNumber } from '../ui/storedNumber'
import {
  musicName,
  playFile,
  sharedOn,
  shareTabAudio,
  stopMusic,
  stopShared,
} from '../audio/musicSource'
import { onMixerChange, setVolume, volume, type Channel } from '../audio/mixer'
import { announceVizPrefs } from '../profile/audioBackdrop'

/**
 * A window that shows you the sound.
 *
 * ⚠️ THE PICTURE IS THE POINT, so it gets the room. This started as a modest canvas over a block
 * of controls, which is the shape of a settings page rather than of something you want to watch.
 * The stage now takes the whole pane and the controls collapse out of the way entirely; there is
 * a fullscreen button because the honest end state of "make the visuals the star" is nothing on
 * screen but the visuals.
 *
 * It never opens an audio graph of its own except for the mic button, which is explicitly asked
 * for. Everything else is read from analysers the call and the ringtone already had — see
 * audioTap.ts. Sources come and go on their own, and the picker subscribes rather than
 * snapshotting, so a call starting mid-frame becomes selectable without a refresh.
 *
 * TWO TOOLS APPLY TO EVERY MODE, which is what stops sixteen modes being sixteen private
 * implementations of the same ideas:
 *
 *   · Trails. Modes draw into an offscreen buffer that is only PARTLY erased each frame, so a
 *     line becomes a smear and a particle becomes a comet. Each mode ships a default, because the
 *     right amount is a property of the drawing (Nebula is nothing without it; Bars is unreadable
 *     with it) — but it is a dial, so any mode can be pushed somewhere its author didn't intend.
 *   · Mirror. The buffer is composited into N kaleidoscope wedges. Sixteen modes times six
 *     symmetries is a lot of pictures for one extra blit per wedge.
 */

const MODE_KEY = 'viz_mode_v1'
const SRC_KEY = 'viz_src_v1'
/**
 * What is watched beside the keys: the Instrument room's own panel, and the window popped out of
 * it. Its default is the Instrument, not All.
 *
 * ⚠️ A KEY OF ITS OWN, because one key for every Visualiser is how the panel came to open on
 * Ringtone (Gemini's playtest, 22 Dec 2026). Pressing 🔔 Ringtone on the Visualiser's page once
 * was a choice there and a flat picture here on every visit after, with the keys drawing nothing.
 *
 * ⚠️ AND ONLY A PRESS IN THE SOUND SOURCE ROW IS WRITTEN DOWN (`choose`), never the default. The
 * page's key is written as it opens, so a stored All there cannot be told from a picked one, and
 * a new default behind it would have reached nobody who had ever opened a Visualiser.
 */
const SRC_KEYS_KEY = 'viz_src_inst_v1'
const GAIN_KEY = 'viz_gain_v1'
const PANEL_KEY = 'viz_panel_v1'
const MIRROR_KEY = 'viz_mirror_v1'
const PALETTE_KEY = 'viz_palette_v1'
const ZOOM_KEY = 'viz_zoom_v1'
const SPIN_KEY = 'viz_spin_v1'
const SWAY_KEY = 'viz_sway_v1'
const SWAY_ON_KEY = 'viz_sway_on_v1'
/**
 * Dials that can move on their own, with the range they live in and how far they swing.
 *
 * ⚠️ ONE SPEED FOR ALL OF THEM, and a different PHASE each. Per-dial speeds would be a second
 * slider per row and would still mostly be set to the same number; what actually makes several
 * moving dials look alive rather than mechanical is that they do not cross zero together, which
 * costs nothing and needs no control at all.
 *
 * ⚠️ Amplitude is per dial rather than a share of the range, because the ranges are not
 * comparable — a third of zoom's 0.3..3 is an enormous lurch, a third of bloom's 0..1 is a gentle
 * breath. These are the numbers that look like breathing on each one.
 */
const SWAY_DIALS: Array<[string, string, number, number, number]> = [
  ['bloom', 'Bloom', 0, 1, 0.3],
  ['depth', 'Depth', 0, 1, 0.3],
  ['zoom', 'Zoom', 0.3, 3, 0.35],
  ['spin', 'Spin', -1, 1, 0.4],
  ['split', 'Split', 0, 1, 0.3],
]
const SWAY_IDS = SWAY_DIALS.map(([id]) => id)
const SHAKE_KEY = 'viz_shake_v1'
const SPLIT_KEY = 'viz_split_v1'
const ANCHOR_KEY = 'viz_anchor_v1'
/**
 * Whether the pin's ring is DRAWN. It always still works.
 *
 * ⚠️ Hiding it is not unpinning it, and that distinction is the whole feature. The ring is a
 * 22px circle sitting on top of the artwork — genuinely useful while you are placing it, and an
 * eyesore once it is where you want it, which is most of the time. Unpinning would hand the
 * picture back to the auto-path and change what you are looking at; this changes only whether
 * you can see the handle.
 */
const ANCHOR_SHOW_KEY = 'viz_anchor_show_v1'
/** Two taps closer together than this are one gesture. */
const DOUBLE_TAP_MS = 320
/** How long the mouse has to sit still before the controls duck out of the way. */
const IDLE_MS = 2600
const DEPTH_KEY = 'viz_depth_v1'
const PATH_KEY = 'viz_path_v1'
const PATHSPEED_KEY = 'viz_pathspeed_v1'
const BLOOM_KEY = 'viz_bloom_v1'
const BRIGHT_KEY = 'viz_bright_v1'
const ART_KEY = 'viz_art_v1'
const ARTSTYLE_KEY = 'viz_artstyle_v1'
const PUNCH_KEY = 'viz_punch_v1'
const ECHO_KEY = 'viz_echo_v1'
const STAMP_KEY = 'viz_stamp_v1'
const MORPH_KEY = 'viz_morph_v1'
const MORPH_PICK_KEY = 'viz_morph_pick_v1'
const TRAIL_KEY = 'viz_trail_v1'

const MIRRORS: Array<[number, string]> = [
  [1, 'Off'],
  [2, '2'],
  [3, '3'],
  [4, '4'],
  [6, '6'],
  [8, '8'],
]

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return allowed.includes(v as T) ? (v as T) : fallback
  } catch {
    return fallback
  }
}

const VISUAL_IDS = VISUALS.map(([id]) => id)
const PALETTE_IDS = PALETTES.map((p) => p.id)
const PATH_IDS = PATHS.map(([id]) => id)

/**
 * The panel, in four sections.
 *
 * Ordered by how often you reach for them: the mode is the thing you change constantly, the
 * source next, then how it looks, then the dials you set once and leave.
 */
type VizTab = 'modes' | 'sound' | 'look' | 'motion'
const VIZ_TABS: Array<[VizTab, string, string]> = [
  ['modes', '◉', 'Modes'],
  ['sound', '🔊', 'Sound'],
  ['look', '🎨', 'Look'],
  ['motion', '✨', 'Motion'],
]
const TAB_KEY = 'viz_tab_v1'
const TAB_IDS = VIZ_TABS.map(([id]) => id)

/**
 * "All" is a source you can pick, but not a tap that exists.
 *
 * ⚠️ Kept as a separate union rather than added to TapId, because everywhere else in the
 * codebase a TapId names one real analyser somebody registered. Letting a fictional id into that
 * type would mean every consumer — the backdrop, the readers, a future instrument room — has to
 * remember it is not real.
 */
const ALL = 'all' as const
type SrcChoice = TapId | typeof ALL
const TAP_IDS = [ALL, ...TAPS.map((t) => t.id)] as SrcChoice[]

/**
 * ⚠️ ONE MICROPHONE IN THE PICKER, BECAUSE THERE IS ONE MICROPHONE.
 *
 * The registry holds two mic taps and it is right to: 'mic' is the CALL's analyser and dies when
 * the call does, 'local' is one this page opened and must survive somebody else hanging up. That
 * is a lifetime distinction between two producers, and it belongs in the registry — not in front
 * of a visitor, who met “Your mic”, “This mic” and a “Use my mic” button and had three controls
 * for one microphone with nothing on screen saying which was which.
 *
 * So the picker offers one chip, under the id of the tap that can exist without this page asking
 * for anything. It reads as live if EITHER tap is, pressing it opens a microphone when neither
 * is, and the frame reads whichever one is actually there — see micTap.
 */
const PICK_TAPS = TAPS.filter((t) => t.id !== 'local').map((t) =>
  t.id === 'mic' ? { ...t, label: 'My mic' } : t,
)
const isMic = (s: SrcChoice) => s === 'mic' || s === 'local'
/**
 * Which mic analyser to actually read. Prefers the one this page opened: it is the one that is
 * still there after the call ends, so the picture does not go flat the moment somebody hangs up.
 *
 * ⚠️ Resolved per FRAME, not in the effect's deps. It is two Map lookups next to a full
 * canvas repaint, and it cannot go stale — which a dependency on “is the mic live” could, in the
 * gap between a call ending and React hearing about it.
 */
const micTap = (): TapId => (hasTap('local') ? 'local' : 'mic')

/**
 * One output level.
 *
 * Subscribes to the mixer rather than owning the number, so a level changed anywhere — here, or
 * later from an instrument room or a call — shows up on every slider that displays it.
 */
function VolumeRow({ c, label }: { c: Channel; label: string }) {
  const [v, setV] = useState(() => volume(c))
  useEffect(() => onMixerChange(() => setV(volume(c))), [c])
  return (
    <label className="appearance-slider">
      <span className="muted">{label}</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={v}
        onChange={(e) => {
          const next = Number(e.target.value)
          setV(next)
          setVolume(c, next)
        }}
      />
      <span className="appearance-slider-val">{Math.round(v * 100)}%</span>
    </label>
  )
}

/**
 * `embedded` — the small panel inside the instrument room rather than the page of its own.
 *
 * ⚠️ IT ONLY TURNS OFF THE DOUBLE-CLICK GESTURE, and that is the whole reason it exists.
 * Reported as firing by accident "most of the time" — while reaching for the keys, and while
 * trying to work the picture itself. On its own page the gesture is what every video player has
 * trained people to try; in a panel beside a keyboard it is a surprise attached to an ordinary
 * click, and there is a ⛶ button an arm's length away either way.
 *
 * `besideKeys` — watching the Instrument unless told otherwise, and remembering that apart from
 * the page's own choice. The room's panel, and the window popped out of it. Fixed for as long as
 * this is mounted.
 *
 * `startOn` — what the panel was watching when that window was popped out of it, which may be a
 * track or a shared tab nobody chose in the Sound source row and so nothing has written down.
 */
export function AudioVisualizer({
  embedded = false,
  besideKeys = embedded,
  startOn = null,
}: { embedded?: boolean; besideKeys?: boolean; startOn?: string | null } = {}) {
  const host = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  const [mode, setMode] = useState<VisualId>(() => readStored(MODE_KEY, VISUAL_IDS, 'bars'))
  const [src, setSrc] = useState<SrcChoice>(() =>
    besideKeys
      ? (TAP_IDS.find((t) => t === startOn) ??
        readStored<SrcChoice>(SRC_KEYS_KEY, TAP_IDS, 'instrument'))
      : readStored(SRC_KEY, TAP_IDS, ALL),
  )
  /* the panel says what it is watching for as long as it is here, for a pop-out to open on */
  useEffect(() => {
    if (!embedded) return
    vizFloat.panelWatches(src)
    return () => vizFloat.panelWatches(null)
  }, [embedded, src])
  const [gain, setGain] = useState(() => {
    const v = Number(localStorage.getItem(GAIN_KEY))
    return Number.isFinite(v) && v >= 0.5 && v <= 4 ? v : 1.5
  })
  /**
   * ⚠️ Persisted, unlike before — and that omission was the bug.
   *
   * Trails lived only in component state, so it reset on every visit AND the site background had
   * no way to read it: the backdrop mirrors the visualiser through localStorage, and a setting
   * that never lands there is a setting the background can never follow. A stored value wins over
   * the mode's default, or picking a mode would silently undo a choice you had made by hand.
   */
  /* while clean is on, your own mirror and trails wait here and the usual keys hold what is shown */
  const [kept] = useState(() => readKept(MIRRORS.map(([n]) => n)))
  const [clean, setClean] = useState(kept !== null)
  const [trail, setTrail] = useState(
    () =>
      kept?.trail ??
      storedNumber(TRAIL_KEY, 0, 0.97) ??
      defaultTrail(readStored(MODE_KEY, VISUAL_IDS, 'bars')),
  )
  const [palette, setPalette] = useState(() => readStored(PALETTE_KEY, PALETTE_IDS, 'theme'))
  const [mirror, setMirror] = useState(() => {
    if (kept) return kept.mirror
    const v = Number(localStorage.getItem(MIRROR_KEY))
    return MIRRORS.some(([n]) => n === v) ? v : 1
  })
  /**
   * Saved arrangements. Kept in component state as well as localStorage so the list updates the
   * moment you save one — the store is the truth, this is what the row is drawn from.
   */
  const [presets, setPresets] = useState<VizPreset[]>(() => readPresets())
  const [presetName, setPresetName] = useState('')
  const [lookSaid, setLookSaid] = useState<string | null>(null)

  /**
   * Keep the panel as a look.
   *
   * ⚠️ ONE FUNCTION BECAUSE IT WAS TWO COPIES, and neither of them said anything at all.
   * Enter and the Save button ran the same three lines, and savePreset can refuse — there is
   * no room, or the write did not reach the disk — with the only sign being a dropdown that
   * did not change. A save that silently does nothing is the failure this whole sweep is about.
   *
   * ⚠️ IT ASKS THE RETURNED LIST rather than a second copy of the rule: savePreset hands
   * back what is now saved, so the look being in it IS the answer.
   */
  const keepLook = () => {
    const name = presetName.trim()
    if (!name) return
    const next = savePreset(name, readSettings())
    setPresets(next)
    const kept = next.find((x) => x.name === name)
    setChosen(kept?.id ?? '')
    setLookSaid(
      !kept
        ? 'No room for another look — delete one to make space.'
        : presetsSaved()
          ? `Kept “${name}”`
          : `“${name}” is here for now, but this browser is out of room — delete a look to keep it for good.`,
    )
    window.setTimeout(() => setLookSaid(null), kept && presetsSaved() ? 4000 : 9000)
  }
  const [chosen, setChosen] = useState('')

  const [panel, setPanel] = useState(() => {
    try {
      return localStorage.getItem(PANEL_KEY) !== '0'
    } catch {
      return true
    }
  })
  const [zoom, setZoom] = useState(() => storedNumber(ZOOM_KEY, 0.3, 3) ?? 1)
  const [depth, setDepth] = useState(() => storedNumber(DEPTH_KEY, 0, 1) ?? 0)
  /* signed: negative turns the other way, and 0 in the middle is the off position */
  const [spin, setSpin] = useState(() => storedNumber(SPIN_KEY, -1, 1) ?? 0)
  /** how fast the swaying dials breathe; 0 is off */
  const [sway, setSway] = useState(() => storedNumber(SWAY_KEY, 0, 1) ?? 0)
  const [swayOn, setSwayOn] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(SWAY_ON_KEY) || '[]')
      return Array.isArray(raw) ? raw.filter((x) => SWAY_IDS.includes(x)) : []
    } catch {
      return []
    }
  })
  const [shake, setShake] = useState(() => storedNumber(SHAKE_KEY, 0, 1) ?? 0)
  const [split, setSplit] = useState(() => storedNumber(SPLIT_KEY, 0, 1) ?? 0)
  /**
   * A pinned stand-in for the pointer, kept as FRACTIONS of the surface rather than pixels.
   *
   * ⚠️ Fractions because everything about this surface moves: the window resizes, a canvas pane
   * is dragged wider, and zoom changes what the modes think the canvas measures without a resize
   * happening at all. A remembered pixel would mean the pin drifting off the picture the first
   * time any of those changed — the same mistake that sent nebula into the corner.
   */
  const [showAnchor, setShowAnchor] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ANCHOR_SHOW_KEY) !== '0'
    } catch {
      return true
    }
  })
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(() => {
    try {
      const raw = localStorage.getItem(ANCHOR_KEY)
      if (!raw) return null
      const v = JSON.parse(raw) as { x?: unknown; y?: unknown }
      if (typeof v?.x !== 'number' || typeof v?.y !== 'number') return null
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) return null
      return { x: Math.max(0, Math.min(1, v.x)), y: Math.max(0, Math.min(1, v.y)) }
    } catch {
      return null
    }
  })
  const [path, setPath] = useState<PathId>(() => readStored(PATH_KEY, PATH_IDS, 'off'))
  const [pathSpeed, setPathSpeed] = useState(() => storedNumber(PATHSPEED_KEY, 0.02, 1) ?? 0.12)
  const [bloom, setBloom] = useState(() => storedNumber(BLOOM_KEY, 0, 1) ?? 0.25)
  /**
   * ⚠️ BRIGHTNESS IS FREE AND BLOOM IS NOT, which is the whole reason this control exists.
   *
   * Both make the picture lighter, but they charge completely differently. This one changes the
   * colour a shape is drawn in - the same pixels, different bytes - so it costs nothing at any
   * size. Bloom blurs a copy of the finished frame and adds it back on top, which is real work
   * per pixel every frame and is what makes a fullscreen visualiser expensive.
   *
   * People were reaching for bloom to fix darkness because it was the only lever there was. With
   * a brightness control the cheap want has a cheap answer, and bloom goes back to being the
   * effect it is rather than a workaround.
   */
  const [bright, setBright] = useState(() => storedNumber(BRIGHT_KEY, 0, 0.6) ?? 0.28)
  /**
   * ⚠️ SHOWN, because a picture that quietly softens itself is worse than one that says so.
   *
   * The governor only moves when frames are genuinely being missed, and it puts the resolution
   * straight back if dropping it did not help - but from the outside that is indistinguishable
   * from the mode just looking worse than you remembered. One honest line means it is never a
   * mystery, and it is the only way to tell "this mode is soft" from "this mode is being held
   * back". Stays hidden at full resolution, which is where it sits in a window.
   */
  const [renderQ, setRenderQ] = useState(1)

  /**
   * ⚠️ WHICH OF YOUR DRAWINGS, and how it is arranged. Only the `art` mode reads either.
   *
   * The drawing is chosen by id rather than copied in, so editing it in the paint room and
   * coming back shows the new version instead of a stale snapshot — and nothing here has to own
   * a second copy of somebody's picture.
   */
  const [artId, setArtId] = useState<string>(() => {
    try {
      return localStorage.getItem(ART_KEY) ?? ''
    } catch {
      return ''
    }
  })
  const [artStyle, setArtStyle] = useState<ArtStyle>(() => {
    try {
      const v = localStorage.getItem(ARTSTYLE_KEY)
      return v === 'totem' || v === 'bars' ? v : 'swarm'
    } catch {
      return 'swarm'
    }
  })
  const art = useSyncExternalStore(subscribeGallery, gallery, gallery)
  const chosenArt = art.find((a) => a.id === artId) ?? null
  /* ⚠️ a ref, so choosing a different drawing does not restart the whole render effect */
  const artRef = useRef(chosenArt)
  artRef.current = chosenArt
  const [punch, setPunch] = useState(() => storedNumber(PUNCH_KEY, 0, 1) ?? 0)
  const [echo, setEcho] = useState(() => storedNumber(ECHO_KEY, 0, 1) ?? 0)
  /**
   * Stamp — the frame held in place instead of drifting away from itself.
   *
   * ⚠️ IT IS ECHO WITH THE MOVEMENT TAKEN OUT, and that turns out to be a different effect
   * rather than a weaker one. Echo copies the picture back slightly LARGER and slightly turned,
   * so every repetition is a copy of a copy sliding outward — tunnels, spirals, and a drawing
   * that leaves itself behind. Asked for: something that "doesn't drift off but paints over".
   *
   * ⚠️ AND AN IN-PLACE COPY IS NOT A NO-OP HERE, which is the only reason this works. Source
   * and destination are the same pixels, so the COLOUR cannot change — but this buffer is
   * genuinely transparent (Trail erases with destination-out rather than painting a background),
   * and copying it onto itself adds opacity back. So stamp does not smear the picture sideways;
   * it holds against the fade, in place, where each mark was actually drawn.
   *
   * ⚠️ WHICH IS ALSO WHY IT DOES NOT GO WHITE. A drifting echo lays slightly-offset copies
   * over each other and the overlaps average toward the bright end of the ramp — and fifteen of
   * the twenty-seven palettes end within a hair of white, so "the bright end" is white. Nothing
   * overlaps anything it was not already on top of here, so a mark keeps its own colour however
   * long it is held.
   */
  const [stamp, setStamp] = useState(() => storedNumber(STAMP_KEY, 0, 1) ?? 0)
  /**
   * Morph — how fast the whole ramp slides along, so the colours move.
   *
   * ⚠️ THE SOUND STILL PICKS THE POSITION; THIS MOVES WHAT THE POSITION MEANS. Loudness,
   * depth and band all keep choosing a number between 0 and 1 exactly as they did — they are what
   * makes a visual read as the music. Sliding the ramp underneath them changes the palette over
   * time without touching that relationship, which is the difference between colours that morph
   * and colours that have been overridden.
   *
   * ⚠️ ONE NUMBER, EVERY MODE. It ends up on Ink and is applied inside hue(), which is the
   * single place all twenty-odd visuals ask for colour — so this is worth more than any one mode
   * would be, for the same reason the ramps themselves were.
   */
  const [morph, setMorph] = useState(() => storedNumber(MORPH_KEY, 0, 1) ?? 0)
  /**
   * Which palette the tour has reached, for the reader rather than the renderer.
   *
   * ⚠️ THE WHOLE COMPLAINT ABOUT THE FIRST VERSION WAS THAT IT WAS NOT CLEAR WHAT IT DID.
   * A slider that changes colours slowly is indistinguishable from a slider that does nothing
   * until you have watched it for a while and guessed. Naming the palette as it arrives turns it
   * into something you can read in a second.
   *
   * ⚠️ Set from the frame loop, so it is throttled HARD — only when the name actually changes.
   * A state write per frame would re-render this component sixty times a second to print a word
   * that changes every few seconds.
   */
  const [morphNow, setMorphNow] = useState('')
  /**
   * Which palettes the tour visits. Empty means all of them.
   *
   * ⚠️ THE SWATCHES DO THIS, rather than a second grid of twenty-seven of them. While Morph is
   * off they pick your palette exactly as they always have; while it is on they pick who is IN the
   * tour — one control with one meaning at a time, and the meaning is tied to something already
   * visible on screen. A separate picker would have been the same twenty-seven buttons twice, and
   * the copy nobody used would be the one that drifted.
   */
  const [morphPick, setMorphPick] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(MORPH_PICK_KEY) || '[]')
      return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : []
    } catch {
      return []
    }
  })
  /* the positions it walks, rebuilt only when the choice changes — the frame loop must not
     filter a list of twenty-seven every frame to find out where it is */
  const morphTour = useMemo(() => morphOrder(morphPick), [morphPick])
  /* the swatches change job while the tour runs — one flag, read in three places */
  const touring = morph > 0 && !clean
  /* what the picture is drawn with: your own two, or none of either while clean is on */
  const mirrorShown = clean ? 1 : mirror
  const trailShown = clean ? defaultTrail(mode) : trail
  const [tab, setTab] = useState<VizTab>(() => readStored(TAB_KEY, TAB_IDS, 'modes'))
  /* ⚠️ `useId`, not a written-in name: this component draws in three places — its own section, a
     pinned canvas window and a profile block — and two of those can be on screen at once, which
     is two panels answering to one id and a tab pointing at whichever came first. */
  const tabsId = useId()
  const panelId = `${tabsId}-panel`
  const tabAt = VIZ_TABS.findIndex(([id]) => id === tab)
  const [full, setFull] = useState(false)

  /**
   * Looking at the same visualiser together.
   *
   * ⚠️ The DIALS travel, not the picture and not the sound. Everyone renders it themselves from
   * their own audio, which is why it stays sharp and interactive instead of being a video of
   * somebody's window — and in a call the audio is largely the same audio anyway, since the
   * source that matters is everyone in the room.
   *
   * `src` is deliberately part of it and `full` deliberately is not: which sound to watch is the
   * shared decision, whereas whether YOUR window is fullscreen is about your screen and nobody
   * else's. Volume is left out for the same reason — following somebody must never change how
   * loud your machine is.
   */
  /**
   * ⚠️ NAMED, rather than written inline into useSharedWindow, because presets want exactly the
   * same two things: a snapshot of how this window is arranged, and a checked way to put one
   * back. Sharing the pair means a preset can never carry a setting a peer could not, and a
   * control added to the panel joins both at once.
   */
  const readSettings = useCallback(
    () => ({
      mode,
      /* ⚠️ "the Instrument" beside the keys goes out as All, which has it in: whoever follows this
         window, or loads the look on the Visualiser's page, may have no Instrument to watch */
      src: besideKeys && src === 'instrument' ? ALL : src,
      gain,
      mirror,
      trail,
      palette,
      zoom,
      depth,
      spin,
      shake,
      split,
      path,
      pathSpeed,
      bloom,
      bright,
      punch,
      echo,
      stamp,
      morph,
      sway,
      swayOn,
      /**
       * ⚠️ THE ARRANGEMENT TRAVELS; WHICH DRAWING DOES NOT.
       *
       * A drawing is chosen by an id out of YOUR gallery, and a gallery is local — the same id
       * on somebody else's machine means a different picture or, far more often, nothing at all.
       * Sending it would be sending a name only one person can read.
       *
       * Sending the picture itself would work and is a kilobyte or two, but it would break the
       * promise at the top of shared.ts: what travels is a window's settings, about a hundred
       * bytes of them, not its contents. And the fallback is better than the compromise — a
       * follower sees this mode arranged the way you arranged it, made out of THEIR art. Same
       * window, their picture, which is exactly what the visualiser already does with audio.
       */
      artStyle,
      clean,
    }),
    [
      mode,
      clean,
      src,
      besideKeys,
      gain,
      mirror,
      trail,
      palette,
      zoom,
      depth,
      spin,
      shake,
      split,
      path,
      pathSpeed,
      bloom,
      bright,
      punch,
      echo,
      stamp,
      morph,
      artStyle,
      sway,
      swayOn,
    ],
  )

  const applySettings = useCallback((d: unknown) => {
    if (!d || typeof d !== 'object') return
    const v = d as Record<string, unknown>
    // everything off the wire is checked against the same tables the UI offers, so a patched
    // peer cannot put this window into a state it has no controls for
    if (typeof v.mode === 'string' && VISUAL_IDS.includes(v.mode as VisualId))
      setMode(v.mode as VisualId)
    /* a look saved before clean existed was never clean, so absent is off */
    setClean(v.clean === true)
    if (v.artStyle === 'swarm' || v.artStyle === 'totem' || v.artStyle === 'bars')
      setArtStyle(v.artStyle)
    if (typeof v.src === 'string' && TAP_IDS.includes(v.src as SrcChoice))
      setSrc(v.src as SrcChoice)
    if (typeof v.palette === 'string' && PALETTE_IDS.includes(v.palette)) setPalette(v.palette)
    if (typeof v.path === 'string' && PATH_IDS.includes(v.path as PathId)) setPath(v.path as PathId)
    if (typeof v.mirror === 'number' && MIRRORS.some(([n]) => n === v.mirror)) setMirror(v.mirror)
    const num = (k: string, lo: number, hi: number, set: (n: number) => void) => {
      const x = v[k]
      if (typeof x === 'number' && Number.isFinite(x)) set(Math.max(lo, Math.min(hi, x)))
    }
    num('gain', 0.2, 4, setGain)
    num('trail', 0, 0.97, setTrail)
    num('zoom', 0.3, 3, setZoom)
    num('depth', 0, 1, setDepth)
    num('spin', -1, 1, setSpin)
    num('shake', 0, 1, setShake)
    num('split', 0, 1, setSplit)
    num('pathSpeed', 0.02, 1, setPathSpeed)
    num('bloom', 0, 1, setBloom)
    num('bright', 0, 0.6, setBright)
    num('punch', 0, 1, setPunch)
    num('echo', 0, 1, setEcho)
  }, [])

  const party = useSharedWindow('visualizer', 'Visualiser', readSettings, applySettings)

  /**
   * ⚠️ Pulled out of `party` so the effect below depends on VALUES rather than on the object the
   * hook returns. That object is a fresh literal every render, so listing it would run the effect
   * on every render forever — harmless here, since push is a no-op when you are not sharing, but
   * it is the shape of a bug and it costs nothing to not write.
   */
  const sharingViz = party.sharing
  const pushViz = party.push

  /**
   * Push on every change, and let the throttle in shared.ts decide what actually goes out.
   *
   * ⚠️ Depends on the VALUES, not on a handler. Half of these move through paths that never
   * touch a click handler — a stored default, a mode changing its own trail, the background
   * wallpaper syncing — and a push wired to the buttons would silently miss every one of them.
   */
  useEffect(() => {
    if (sharingViz) pushViz()
  }, [
    mode,
    src,
    gain,
    mirror,
    trail,
    palette,
    sway,
    swayOn,
    zoom,
    depth,
    spin,
    shake,
    split,
    path,
    pathSpeed,
    bloom,
    bright,
    punch,
    echo,
    stamp,
    morph,
    morph,
    morph,
    morph,
    stamp,
    stamp,
    stamp,
    artStyle,
    clean,
    sharingViz,
    pushViz,
  ])
  // a canvas window sizes itself; see the note on the wrapper's class below
  const { inWindow, paneId } = useContext(InCanvasWindow)
  const [micBusy, setMicBusy] = useState(false)
  const [micDenied, setMicDenied] = useState(false)
  // ⚠️ Never restored from storage: a playback-of-your-own-mic setting that came back on by
  // itself would greet somebody with feedback on load.
  const [hearing, setHearing] = useState(monitorOn)
  const [track, setTrack] = useState('')
  const [sharing, setSharing] = useState(sharedOn)
  const [srcErr, setSrcErr] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const filePick = useRef<HTMLInputElement>(null)

  /**
   * The pointer, kept in a REF rather than in state.
   *
   * ⚠️ A mousemove that called setState would re-render this component on every pixel of
   * movement, and the render tears down and rebuilds the whole animation effect — the visual
   * would restart continuously and never draw anything. The loop reads the ref instead, so the
   * pointer reaches the canvas without React ever hearing about it.
   */
  /**
   * The dials the animation loop reads every frame.
   *
   * ⚠️ A ref, not the effect's dependency list. Zoom, depth and the auto-path change while you
   * drag a slider or spin a wheel; putting them in the deps would tear down and rebuild the whole
   * visual on every step of that drag — particles reseeded, spectrogram wiped, trails cleared.
   * The loop reads the current value instead, so they take effect instantly without a restart.
   */
  const dials = useRef({
    sway,
    swayOn,
    zoom,
    depth,
    path,
    pathSpeed,
    bloom,
    bright,
    punch,
    echo,
    stamp,
    morph,
    morphTour,
    artStyle,
    spin,
    anchor,
    shake,
    split,
  })
  dials.current = {
    sway,
    swayOn,
    zoom,
    depth,
    path,
    pathSpeed,
    bloom,
    bright,
    punch,
    echo,
    stamp,
    morph,
    morphTour,
    artStyle,
    spin,
    anchor,
    shake,
    split,
    ...(clean ? EFFECTS_OFF : null),
  }

  const ptr = useRef({
    x: 0,
    y: 0,
    inside: false,
    vx: 0,
    vy: 0,
    down: false,
    sinceClick: 99,
    clickX: 0,
    clickY: 0,
  })

  const live = useSyncExternalStore(
    subscribeTaps,
    useCallback(() => liveTaps().join(','), []),
    useCallback(() => '', []),
  )
  const liveSet = live ? live.split(',') : []
  /**
   * ⚠️ THE LIVE SOURCES TAKEN TO MEAN SOMETHING IS PLAYING: every one but the ringtone's. Its bus
   * is registered by the visit's first press and stays (ringtone.ts `audio()`; see
   * `countsAsPlaying`), so counting it made the stage full from the first click onwards. Every
   * "is anything on" in this room asks this list, the chosen source's included.
   *
   * ⚠️ THE INSTRUMENT IS LISTENED TO, because its tap stays from the first note played anywhere
   * until the Instrument room unmounts; see `usePlayingTaps`. In that room's own panel the first
   * sound settles it for the visit, or the line and the controls would come and go in every rest.
   *
   * ⚠️ THE OTHERS ARE NOT A LEVEL, so a ring is never seen: with the ringtone chosen, the stage
   * says nothing is playing on it even while it rings, as its chip in the tray does — and with All
   * chosen, which mixes the ring bus in, the picture moves with a ring while the stage says
   * nothing is playing and offers its ways out. That one is the price of the alternative, which
   * was the stage changing its mind mid-press: on a cold load the press that registered the ring
   * took Open a track away before its click arrived, with the ringtone chosen as much as with All.
   */
  const playing = usePlayingTaps(embedded ? Infinity : undefined)
  /**
   * The microphone this page opened. ⚠️ ASKED OF THE TAPS, NEVER REMEMBERED. The panel and the window
   * popped out of it swap in one go: the one arriving is drawn before the one leaving lets go of the
   * microphone (the release below), so a copy taken as it arrived said On about one that was off, and
   * My mic, which does nothing while it is on, was dead until somebody found ⏹ Stop mic.
   */
  const micOn = liveSet.includes('local')
  const micLive = liveSet.includes('mic') || micOn
  /**
   * Is the chosen source silent? Read twice: once by the hint that says so, and once by the idle
   * watcher below, which must not tidy the controls away over a canvas with nothing on it. The
   * ways out below never need to ask: they are offered only while `playing` is empty, and then
   * every chosen source is silent.
   */
  const nothingOn =
    src === ALL ? playing.length === 0 : isMic(src) ? !micLive : !playing.includes(src)

  const [reduced, setReduced] = useState(motionReduced)
  useEffect(() => onMotionChange(() => setReduced(motionReduced())), [])
  /* the ways out an empty stage offers, drawn over the picture — which, and when, is stageDoors' */
  const doors = stageDoors({ live: playing.length, src, reduced, embedded })

  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, mode)
      if (!besideKeys) localStorage.setItem(SRC_KEY, src)
      localStorage.setItem(GAIN_KEY, String(gain))
      localStorage.setItem(MIRROR_KEY, String(mirrorShown))
      localStorage.setItem(PALETTE_KEY, palette)
      localStorage.setItem(ZOOM_KEY, String(zoom))
      localStorage.setItem(DEPTH_KEY, String(depth))
      localStorage.setItem(SPIN_KEY, String(spin))
      localStorage.setItem(SWAY_KEY, String(sway))
      localStorage.setItem(SWAY_ON_KEY, JSON.stringify(swayOn))
      localStorage.setItem(SHAKE_KEY, String(shake))
      localStorage.setItem(SPLIT_KEY, String(split))
      if (anchor) localStorage.setItem(ANCHOR_KEY, JSON.stringify(anchor))
      else localStorage.removeItem(ANCHOR_KEY)
      localStorage.setItem(ANCHOR_SHOW_KEY, showAnchor ? '1' : '0')
      localStorage.setItem(PATH_KEY, path)
      localStorage.setItem(PATHSPEED_KEY, String(pathSpeed))
      localStorage.setItem(TAB_KEY, tab)
      localStorage.setItem(BLOOM_KEY, String(bloom))
      localStorage.setItem(BRIGHT_KEY, String(bright))
      localStorage.setItem(ART_KEY, artId)
      localStorage.setItem(ARTSTYLE_KEY, artStyle)
      localStorage.setItem(PUNCH_KEY, String(punch))
      localStorage.setItem(ECHO_KEY, String(echo))
      localStorage.setItem(STAMP_KEY, String(stamp))
      localStorage.setItem(MORPH_KEY, String(morph))
      localStorage.setItem(MORPH_PICK_KEY, JSON.stringify(morphPick))
      localStorage.setItem(TRAIL_KEY, String(trailShown))
      writeKept(clean ? { mirror, trail } : null)
      localStorage.setItem(PANEL_KEY, panel ? '1' : '0')
    } catch {
      /* private mode — the choices still hold for this visit */
    }
    // the site background mirrors these, so tell it rather than making it poll localStorage
    announceVizPrefs()
  }, [
    mode,
    src,
    besideKeys,
    gain,
    clean,
    mirror,
    mirrorShown,
    trail,
    trailShown,
    palette,
    sway,
    swayOn,
    zoom,
    depth,
    spin,
    shake,
    split,
    anchor,
    showAnchor,
    path,
    pathSpeed,
    bloom,
    bright,
    punch,
    echo,
    stamp,
    morph,
    morphPick,
    artId,
    artStyle,
    tab,
    panel,
  ])

  /**
   * ⚠️ Only the MICROPHONE is released on the way out.
   *
   * Music and tab audio deliberately keep playing: stopping them here is what made the player a
   * toy you had to stand still to use, and the AudioDock exists precisely so you can wander off
   * with the sound still going. The mic is different — it is a device with a recording
   * indicator, and leaving that burning because you clicked a link would be indefensible.
   */
  useEffect(
    () => () => {
      stopLocalMic()
    },
    [],
  )

  /**
   * H hides and shows the panel, F goes fullscreen.
   *
   * ⚠️ Ignored while a control has focus, or pressing H after clicking a slider would toggle
   * the panel out from under the thing you were adjusting. Bare keys, no modifiers, for the
   * reason the instrument's layout documents.
   *
   * ⚠️ AND NOT WHILE THE INSTRUMENT IS ON THE PAGE, WHERE A LETTER IS A NOTE (22 Dec 2026). The room
   * draws this panel beside its keys, and the pop-out floats over them. H is the G♯ in the lower
   * row, so playing it folded the controls away and back; F sits between two black keys and plays
   * nothing, so a slip between them threw the room into fullscreen in the middle of a phrase. Both
   * are buttons here as well. Asked at the press, because the pop-out outlives the room.
   *
   * ⚠️ EXCEPT IN A CANVAS WINDOW OF ITS OWN, WHEN THE HANDS ARE IN IT (28 Dec 2026). The keys being
   * anywhere on the page used to turn both off, so an Instrument in the next window left H and F
   * dead here. Its own window is not enough to ask about on its own: the Instrument's letters play
   * from every window, so playing H over there would fold this one's controls again. So it is the
   * hands that are asked for (keyOwner.ts), and the room with the keys is the one watching them.
   *
   * ⚠️ ONCE A PRESS, NOT ONCE A REPEAT: a letter held in this window is also a long note over there,
   * and the controls would flap open and shut for as long as it rang.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (
        document.querySelector('.inst-keys') &&
        (paneId === null || inPane(paneId, '.inst-keys') || !handsAreOn(e, paneId))
      )
        return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return
      if (e.key === 'h' || e.key === 'H') setPanel((v) => !v)
      // any key is also movement, so the duck-out clears — see the idle watcher
      if (e.key === 'f' || e.key === 'F') goFullRef.current?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paneId])

  /**
   * The controls step out of the way when you stop moving, and come back the moment you do.
   *
   * ⚠️ A SEPARATE STATE FROM `panel`, not a flip of it. `panel` is your choice and is remembered
   * between visits; this is a temporary duck-out. Folding the two together would mean going idle
   * quietly rewrote a preference — you would come back tomorrow to a panel you never chose to
   * hide — and moving the mouse would then "unhide" a panel you had deliberately put away.
   *
   * ⚠️ Never while the pointer is over the controls, and never while one of them has focus. The
   * whole failure mode of an auto-hiding panel is it vanishing out from under the slider you are
   * reaching for, and stillness is exactly what careful aiming looks like.
   *
   * ⚠️ AND NEVER OVER AN EMPTY CANVAS, which is what a first visit is. The duck is for getting
   * out of the way of something worth watching; with nothing playing there is nothing to watch,
   * and 2.6 seconds is less than it takes to read the paragraph at the top of the page. A
   * stranger opening the Visualiser therefore lost every control on it — all thirty-four modes,
   * the source picker, the mic — before they had looked away from the heading, and the way back
   * was one unlabelled ▾ whose only explanation is a tooltip, which a phone does not have. The
   * room was telling them "use your mic" and hiding the mic button while it said so.
   */
  const [ducked, setDucked] = useState(false)
  useEffect(() => {
    if (!panel || nothingOn) return
    let timer = 0
    const overControls = (t: EventTarget | null) =>
      t instanceof Element && !!t.closest('.viz-controls')
    const focusedControl = () => {
      const a = document.activeElement
      return !!a && a !== document.body && !!a.closest?.('.viz-controls')
    }
    const arm = (e?: Event) => {
      setDucked(false)
      window.clearTimeout(timer)
      if (overControls(e?.target ?? null) || focusedControl()) return
      timer = window.setTimeout(() => {
        if (!focusedControl()) setDucked(true)
      }, IDLE_MS)
    }
    arm()
    window.addEventListener('pointermove', arm, { passive: true })
    window.addEventListener('pointerdown', arm, { passive: true })
    window.addEventListener('keydown', arm)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', arm)
      window.removeEventListener('pointerdown', arm)
      window.removeEventListener('keydown', arm)
      setDucked(false)
    }
  }, [panel, nothingOn])
  const showPanel = panel && !ducked

  // fullscreen can also be left with Escape, which fires no click of ours — so track the browser
  // rather than assuming our own button is the only way out
  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === stage.current)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  useEffect(() => {
    if (reduced) return
    const box = host.current
    const cv = canvas.current
    if (!box || !cv) return
    const view = cv.getContext('2d')
    if (!view) return

    /**
     * Modes draw HERE, not onto the visible canvas.
     *
     * ⚠️ The buffer is what makes trails and mirroring possible at all. Persistence needs a
     * surface that survives the frame, and a kaleidoscope needs to composite the drawing several
     * times — neither works if the mode paints straight onto the canvas the viewer sees.
     */
    const buf = document.createElement('canvas')
    const ctx = buf.getContext('2d')
    if (!ctx) return

    /**
     * Where the glow is built, at a THIRD of the size.
     *
     * ⚠️ Downscaling is not a saving here, it is the technique. Blurring a third-size copy and
     * stretching it back gives a blur three times as wide for a ninth of the pixels — and the
     * softness hides the fact that it was ever small.
     *
     * Measured at 2880×1800 (fullscreen on a retina laptop), against the same glow width done
     * at full resolution with blur(15px):
     *
     *   third-size blur(5px)   747µs/frame    4.5% of a 60Hz frame
     *   full-size  blur(15px)  3984µs/frame  24%  of a 60Hz frame
     *
     * Five times cheaper for a picture nobody can tell apart, because the thing being stretched
     * is already a smooth gradient.
     */
    const glow = document.createElement('canvas')
    const gctx = glow.getContext('2d')

    /**
     * The kaleidoscope, built once a frame so the effects on top of it composite the MIRRORED
     * picture rather than one raw wedge of it.
     *
     * ⚠️ Depth and Split used to draw straight from `buf`, and they ran BEFORE the mirror. So
     * the receding copies and the colour fringes were single unmirrored images sitting under a
     * mirrored sharp one — reported as depth still being "within the single mirror". Bloom never
     * had the bug, because it reads the finished canvas instead, which is the arrangement the
     * other two now follow.
     *
     * ⚠️ Only allocated when there is mirroring to do. With the mirror off, `source()` hands
     * back `buf` untouched and this canvas stays 0x0 — the common case pays nothing.
     */
    const mir = document.createElement('canvas')
    const mctx = mir.getContext('2d')

    /* where the picture waits while the buffer is being resized under it — see resize() */
    const keep = document.createElement('canvas')
    const kctx = keep.getContext('2d')

    // how hard the last beat hit, decaying — see the punch composite below
    let hit = 0
    // the spin the feedback copy carries, so an echo tunnel turns instead of just receding
    let swirl = 0
    /** how far the picture has turned so far, in radians */
    let spinA = 0
    /* how far along the tour of palettes, in palettes; the fraction is the crossfade */
    let morphAt = 0
    /* one array, refilled each frame — see morphRamp on why it does not allocate */
    const morphBuf: RGB[] = []
    /* the last name announced, so the label is written once per palette rather than per frame */
    let morphShown = ''
    /** which way the current knock threw the picture, held for its whole decay */
    let shakeDir = 0

    // how far the auto-path has travelled, in turns
    let pathT = 0
    const visual = makeVisual(mode)
    const owns = ownsItsBuffer(mode)
    const features = makeFeatureReader()
    let w = 0
    let h = 0
    let raf = 0
    let last = performance.now()
    let onScreen = true
    let visible = document.visibilityState === 'visible'
    let dpr = 1
    // the element size the canvas was last built for, so a drift can be spotted
    let cssW = -1
    let cssH = -1

    const spec = new Uint8Array(2048)
    const wav = new Uint8Array(2048)
    // a second buffer the mixer folds each source through, allocated once like the others
    const scratch = new Uint8Array(2048)
    // your pointer, converted into the zoomed drawing space — reused rather than rebuilt each
    // frame, for the same reason the buffers are
    const scaled = {
      x: 0,
      y: 0,
      inside: false,
      vx: 0,
      vy: 0,
      down: false,
      sinceClick: 99,
      clickX: 0,
      clickY: 0,
    }
    // the pointer turned back out of the spin, reused rather than rebuilt each frame
    const turned = {
      x: 0,
      y: 0,
      inside: false,
      vx: 0,
      vy: 0,
      down: false,
      sinceClick: 99,
      clickX: 0,
      clickY: 0,
    }
    // the pointer folded into the kaleidoscope's source wedge, reused rather than rebuilt
    const folded = {
      x: 0,
      y: 0,
      inside: false,
      vx: 0,
      vy: 0,
      down: false,
      sinceClick: 99,
      clickX: 0,
      clickY: 0,
    }
    // the auto-path's pointer, reused rather than rebuilt each frame
    const auto = {
      x: 0,
      y: 0,
      inside: true,
      vx: 0,
      vy: 0,
      down: false,
      sinceClick: 99,
      clickX: 0,
      clickY: 0,
    }

    /* ⚠️ Shared with the panel beside the instrument — see audio/ink.ts. Two surfaces run
       these modes now, and every mode asks for colour the same way, so a second copy of this
       would not recolour one drawing, it would recolour all of them. */
    const readInk = (): Ink => readInkShared(cv, palette)
    let ink = readInk()

    /**
     * ⚠️ BAKED HERE, AND ONLY WHEN IT HAS TO BE. Rasterising a drawing is real work, so it is
     * done when the picture changes or when the canvas has grown enough that the old bake would
     * show — not every frame, and not on every resize nudge. `bakedAt` remembers the size it was
     * made for so a window being dragged does not rebuild it continuously.
     */
    let sprite: Sprite | null = null
    let bakedFor = ''
    let bakedAt = 0
    const freshenSprite = () => {
      const want = bakeSize(w, h)
      const drawing = artRef.current
      if (!drawing) {
        sprite = null
        bakedFor = ''
        return
      }
      const same = bakedFor === drawing.id && Math.abs(want - bakedAt) / Math.max(1, bakedAt) < 0.25
      if (same) return
      sprite = bakeSprite(drawing.art, want)
      bakedFor = drawing.id
      bakedAt = want
    }

    /**
     * ⚠️ HOW MANY PIXELS WE ARE ALLOWED TO DRAW, lowered when the drawing cannot keep up.
     *
     * Fullscreen on a retina laptop is 2880x1800, and a frame is not one pass over it. Trail
     * fades the whole buffer, mirror and echo each copy it back, bloom takes it down and puts it
     * back up: a busy frame writes the full canvas six or seven times, so roughly 35 million
     * pixels at 60Hz. That is what "it lagged my browser in fullscreen" is - fill rate, nothing
     * to do with which colours or how many shapes.
     *
     * Backing scale is the right dial because cost goes with its SQUARE: 0.7 is half the work,
     * 0.5 is a quarter. On a soft, glowing, trailed picture it is close to invisible, which is
     * the same trick the glow buffer already plays at a third size.
     *
     * Measured at 2880x1800, per frame: the whole-canvas compositing is only about 2.2ms, while
     * the aurora mode on its own is 32ms and weave is 26ms. So the expense is the MODE's drawing,
     * not the passes over the finished frame - and backing scale is still the right dial, because
     * that drawing is rasterisation and shrinks with it: aurora 32ms to 10ms at half scale, weave
     * 26ms to 7ms. See the frame loop for how it decides, which is less obvious than it looks.
     */
    let qual = 1
    let pace = 16.7
    let held = 0
    let probe: { before: number; at: number } | null = null

    const resize = () => {
      // clientWidth/Height, not getBoundingClientRect: a rect is the VISUAL size and includes
      // any transform an ancestor applies, so on a scaled page it disagrees with the layout the
      // canvas actually occupies
      cssW = box.clientWidth
      cssH = box.clientHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2) * qual
      w = Math.max(1, cssW)
      h = Math.max(1, cssH)
      /**
       * ⚠️ THE PICTURE SURVIVES THE RESIZE, and this is the difference between a quality step
       * you never notice and one that throws your drawing away.
       *
       * Setting width or height on a canvas wipes it — that is what the attribute does, not a
       * side effect worth arguing with. `buf` is the only surface holding anything worth keeping:
       * trails, the feedback tunnel, rain's whole scrolling history. Everything else here is
       * rebuilt from scratch every frame.
       *
       * So a quality step used to erase the picture, and a step the probe then UNDID erased it
       * twice inside a second — which lands exactly when a trailed visual has built up enough to
       * be worth looking at, because that is also when it is costing the most. Reported as the
       * visual resetting right as it gets good.
       *
       * Copying it out and back scales the history into the new resolution instead. It goes
       * slightly softer on a step down, which is the honest cost of drawing fewer pixels, and it
       * does not go away. Window resizes keep their trails now too.
       */
      const px = Math.round(w * dpr)
      const py = Math.round(h * dpr)
      /**
       * ⚠️ ONLY WHEN THE SIZE ACTUALLY CHANGED, and this is not an optimisation.
       *
       * Assigning canvas.width clears the canvas even when you assign the SAME number back. The
       * ResizeObserver calls this on every observed change and a single window drag fires it many
       * times, so the old unconditional assignment was wiping the buffer on each of them — and
       * the second call through would also skip the copy above, because by then the dimensions
       * match and there is nothing to preserve. Measured: the picture survived the first call and
       * was erased by the one immediately after it.
       */
      if (buf.width !== px || buf.height !== py) {
        let kept: HTMLCanvasElement | null = null
        if (buf.width > 0 && buf.height > 0) {
          keep.width = buf.width
          keep.height = buf.height
          kctx?.setTransform(1, 0, 0, 1, 0, 0)
          kctx?.drawImage(buf, 0, 0)
          kept = keep
        }
        buf.width = px
        buf.height = py
        if (kept && ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          ctx.drawImage(kept, 0, 0, px, py)
        }
      }
      /* the visible canvas holds nothing between frames, so it only needs the size */
      if (cv.width !== px || cv.height !== py) {
        cv.width = px
        cv.height = py
      }
      /* both are rebuilt from scratch every frame, so clearing them costs nothing — but the
         same "assigning the same number still clears" rule applies, so skip the work anyway */
      const gw = Math.max(1, Math.round((w * dpr) / 3))
      const gh = Math.max(1, Math.round((h * dpr) / 3))
      if (glow.width !== gw || glow.height !== gh) {
        glow.width = gw
        glow.height = gh
      }
      /* sized with the buffer it mirrors, and only while mirroring is on — see `mir` */
      if (mir.width && (mir.width !== px || mir.height !== py)) {
        mir.width = px
        mir.height = py
      }
      /**
       * ⚠️ THE BACKING BUFFER IS SET HERE; THE CSS SIZE IS NOT.
       *
       * It used to also write cv.style.width/height from this measurement, and inside a canvas
       * window that was wrong. A pane body carries `zoom` between 0.6 and 1 (scaleFor in
       * CircuitCanvas), and getBoundingClientRect reports the VISUAL size — already multiplied by
       * that zoom. Feeding the number back as a CSS length inside the same zoomed box multiplies
       * it again, so at zoom 0.6 the canvas rendered at 0.6 of its container: measured 144px
       * inside a 240px box. A drawing centred on a surface smaller than the space around it sits
       * up in the corner, which is precisely what "off-centre and not properly sizing" looks
       * like.
       *
       * The stylesheet already says width/height 100%. Letting it own the layout and using the
       * measurement only for pixel density is correct at any zoom.
       */
      view.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ink = readInk()
      freshenSprite()
      visual.init(w, h)
    }

    const frame = (now: number) => {
      /**
       * ⚠️ CHECK THE SIZE EVERY FRAME, rather than trusting the ResizeObserver.
       *
       * The panel's height changes when you switch tabs, which changes the surface beneath it —
       * and the observer did not fire for it. The canvas kept a bitmap sized for a 413px surface
       * while the element showed 311, so the drawing was scaled to a box it was not drawn for:
       * a band of the picture that never had anything painted into it. That is the blank
       * rectangle, and it moved with the tabs rather than the zoom, which is why it survived
       * every zoom fix.
       *
       * Two integer reads per frame is nothing next to the drawing, and it cannot miss a resize
       * whatever the cause — a hidden observer, a font load, a scrollbar appearing. The observer
       * stays as the fast path.
       */
      if (box.clientWidth !== cssW || box.clientHeight !== cssH) resize()

      const gap = now - last
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      const {
        sway: swaySpeed,
        swayOn: swaying,
        zoom: zRaw,
        depth: depRaw,
        path: pathId,
        pathSpeed: pspeed,
        bloom: blmRaw,
        bright: bri,
        punch: pun,
        echo: ech,
        stamp: stmp,
        morph: mrph,
        morphTour: tour,
        spin: spnRaw,
        anchor: anc,
        shake: shk,
        split: splRaw,
      } = dials.current
      /**
       * Dials that move on their own.
       *
       * ⚠️ Applied HERE, where the loop reads them, and never written back to the sliders. The
       * slider is the setting; this is the picture breathing around it. Writing it back would
       * fight your hand every frame, lose the number you chose the moment you looked away, and
       * save that drift into a preset.
       *
       * ⚠️ CLAMPED to each dial's own range rather than scaled to fit inside it. A setting near
       * the end of its travel then swings as far as it can and rests against the stop, which is
       * what you would expect; shrinking the swing instead would make the effect quietly die
       * exactly where somebody had deliberately pushed a dial hard.
       */
      const swayAt = (key: string, base: number) => {
        if (swaySpeed <= 0 || !swaying.includes(key)) return base
        const d = SWAY_DIALS.find(([id]) => id === key)
        if (!d) return base
        const [, , lo, hi, amp] = d
        const phase = SWAY_IDS.indexOf(key) * 1.7
        const v = base + amp * Math.sin((now / 1000) * swaySpeed * 1.6 + phase)
        return Math.max(lo, Math.min(hi, v))
      }
      const z = swayAt('zoom', zRaw)
      const dep = swayAt('depth', depRaw)
      const blm = swayAt('bloom', blmRaw)
      const spn = swayAt('spin', spnRaw)
      const spl = swayAt('split', splRaw)
      // one assignment a frame, rather than rebuilding ink: the modes read it through hue()
      ink.lift = bri
      /**
       * ⚠️ ACCUMULATED FROM ELAPSED TIME, not from a frame count — the same rule the spin and
       * the sway already follow. A dropped frame or a 120Hz screen would otherwise change how fast
       * the colours move, which is the one thing a "speed" must not depend on.
       *
       * Squared, so the slider has somewhere slow to live: the bottom third is a drift you notice
       * over a whole song, and the top is a wash that turns while you watch it.
       */
      /**
       * ⚠️ THE RAMP IS SWAPPED, NOT SLID. The first version moved the sample position along
       * whichever palette you had chosen: the colours changed, the PALETTE did not, and what it
       * looked like was Ember cycling rather than Ember becoming Ocean. This walks the tour —
       * `phase` counts palettes and its fraction crossfades to the next — and hands hue() a
       * genuinely different ramp, which is what "shift between the palettes" meant.
       *
       * ⚠️ STARTING FROM THE ONE YOU PICKED, so choosing Neon and turning Morph up begins at
       * Neon rather than jumping to wherever the list happens to start.
       *
       * Accumulated from elapsed time like the spin and the sway, and squared so the bottom of
       * the slider is a change you notice across a song rather than a strobe.
       */
      if (mrph > 0) {
        morphAt += dt * mrph * mrph * 0.25
        /* ⚠️ the START is looked up per frame rather than fixed when the loop began, because
           removing the palette you started on has to move the tour rather than leave it pointing
           at a position that is no longer in the list */
        const phase = morphStart(palette, tour) + morphAt
        ink.stops = morphRamp(phase, morphBuf, tour)
        const name = morphLabel(phase, tour)
        if (name !== morphShown) {
          morphShown = name
          setMorphNow(name)
        }
      } else if (ink.stops === morphBuf) {
        /* the tour was on and is not now: put the palette you actually chose back */
        ink = readInk()
      }
      // cheap: returns immediately unless the chosen drawing actually changed
      freshenSprite()
      const all = src === ALL
      // one chip in the picker, two possible analysers behind it — see micTap
      const pick = isMic(src) ? micTap() : (src as TapId)
      const bins = Math.min(spec.length, all ? binCountAll() : binCount(pick))
      const waveN = Math.min(wav.length, all ? fftSizeAll() : fftSize(pick))
      const gotSpec = all ? readSpectrumAll(spec, scratch) : readSpectrum(pick, spec)
      const gotWave = all ? readWaveformAll(wav, scratch) : readWaveform(pick, wav)
      if (!gotSpec) spec.fill(0)
      if (!gotWave) wav.fill(128)
      if (gain !== 1 && gotSpec) {
        for (let i = 0; i < bins; i++) spec[i] = Math.min(255, spec[i] * gain)
      }
      if (gain !== 1 && gotWave) {
        for (let i = 0; i < waveN; i++) {
          wav[i] = Math.max(0, Math.min(255, 128 + (wav[i] - 128) * gain))
        }
      }
      // RMS from the buffer we already have — see the note in audioTap.readLevel about why this
      // is not a second read
      let sum = 0
      for (let i = 0; i < waveN; i++) {
        const v = (wav[i] - 128) / 128
        sum += v * v
      }
      const rms = Math.sqrt(sum / Math.max(1, waveN)) * 2.5
      const f = features.read(spec, Math.max(1, bins), rms, dt)
      ptr.current.sinceClick += dt

      /**
       * Zoom is a change of SCALE on the drawing, not of the picture afterwards.
       *
       * ⚠️ Scaling the finished buffer would just magnify pixels — blurry going in, and no
       * extra detail coming out. Instead the modes are told the canvas is w/zoom across and the
       * transform is scaled to match, so they lay themselves out for that size and draw at full
       * resolution either way. Zooming out genuinely shows more of the pattern rather than a
       * smaller copy of the same one.
       */
      const vw = w / z
      const vh = h / z
      ctx.setTransform(dpr * z, 0, 0, dpr * z, 0, 0)

      /**
       * Persistence: erase only PART of the last frame.
       *
       * destination-out with a partial alpha subtracts opacity rather than painting over, which
       * keeps the buffer genuinely transparent. Filling with a background colour instead would
       * look identical on a dark page and leave an opaque slab on a light one.
       */
      if (!owns) {
        const fade = 1 - Math.max(0, Math.min(0.97, trailShown))
        ctx.globalCompositeOperation = 'destination-out'
        ctx.fillStyle = `rgba(0,0,0,${fade})`
        // ⚠️ vw/vh, not w/h. This runs under the zoom transform, so a rect of w would only
        // reach w×zoom of the way across the bitmap: zoomed out, the outer band of the buffer
        // never got faded and held a ring of stale frame that no trail setting could clear.
        ctx.fillRect(0, 0, vw, vh)
        ctx.globalCompositeOperation = 'source-over'
      }

      /**
       * The pointer the modes see: yours if it is over the canvas, otherwise the auto-path.
       *
       * ⚠️ YOURS HAS TO BE DIVIDED BY THE ZOOM. The modes were just told the canvas is w/zoom
       * across, but pointer events arrive in real CSS pixels — so at 2x every coordinate handed
       * to a mode was double what it should be. The cursor appeared to sit somewhere other than
       * where it was, and the "centre" a mode recentred on was off the canvas entirely. It only
       * lined up at exactly 1x, which is why zoom seemed to work sometimes and not others.
       *
       * Velocity and the click point scale too — they are lengths in the same space.
       */
      let seen = ptr.current
      if (seen.inside && z !== 1) {
        scaled.x = seen.x / z
        scaled.y = seen.y / z
        scaled.vx = seen.vx / z
        scaled.vy = seen.vy / z
        scaled.clickX = seen.clickX / z
        scaled.clickY = seen.clickY / z
        scaled.inside = true
        scaled.down = seen.down
        scaled.sinceClick = seen.sinceClick
        seen = scaled
      }
      /**
       * A pinned pointer, when there is one and your hand is not on the picture.
       *
       * ⚠️ Ranked BELOW your own pointer and ABOVE the auto-path, which is the same order the
       * auto-path already followed: whatever you are actually doing wins, and the fallbacks only
       * fill the gap. Pinning would be worthless if it fought the mouse, and pointless if the
       * path could talk over it.
       *
       * ⚠️ Zero velocity, deliberately. A pin is a place, not a gesture, and modes that read a
       * flick would otherwise inherit whatever speed the pointer happened to have when it left.
       */
      if (!seen.inside && anc) {
        auto.x = anc.x * vw
        auto.y = anc.y * vh
        auto.vx = 0
        auto.vy = 0
        auto.inside = true
        seen = auto
      } else if (!seen.inside && pathId !== 'off') {
        pathT += dt * pspeed
        const [nx, ny] = pathPoint(pathId, pathT)
        const px = vw / 2 + nx * vw * 0.38
        const py = vh / 2 + ny * vh * 0.38
        auto.vx = (px - auto.x) / Math.max(0.008, dt)
        auto.vy = (py - auto.y) / Math.max(0.008, dt)
        auto.x = px
        auto.y = py
        auto.inside = true
        seen = auto
      }

      /**
       * Feedback: the frame drawn into itself, slightly larger and slightly turned.
       *
       * ⚠️ Different in kind from Trails, which only fades what is already there. This COPIES the
       * picture back in transformed, so each repetition is a copy of a copy — which is where
       * infinite tunnels and spiral corridors come from, and why a single dot becomes a
       * receding chain rather than a smear.
       *
       * Drawn BEFORE the mode, so this frame's fresh drawing sits on top of the history rather
       * than being immediately swallowed by it. Scaling slightly above 1 pushes the echo outward
       * — below 1 pulls it into the middle, which reads as falling down a hole instead.
       */
      /**
       * ⚠️ The angle accumulates from ELAPSED TIME, not from a frame count. A dropped frame or a
       * 120Hz screen would otherwise change how fast the picture turns.
       */
      /**
       * ⚠️ SQUARED, so the slider has somewhere to go at the top without losing the bottom.
       *
       * It was linear at 1.2 rad/s flat out — one turn every five seconds at the very end of the
       * travel, which is why the whole slider felt like one slow setting and most of it seemed to
       * do nothing. Squaring spends the resolution where the interesting settings are: a drift
       * slow enough to lay history down as a spirograph still sits under the first third, the
       * midpoint lands within a hair of where it used to (0.75 rad/s against 0.6), and the last
       * quarter now actually whirls.
       */
      spinA += dt * Math.sign(spn) * spn * spn * 3

      /**
       * ⚠️ NOT ON A MODE THAT OWNS ITS BUFFER, for the same reason the trail fade is not.
       *
       * Echo draws the buffer back onto itself at up to 0.78 alpha, which compounds: every pixel
       * takes its neighbour's alpha on top of its own, every frame. On an ordinary mode the trail
       * fade pulls that back down and the two settle into a feedback tunnel, which is the whole
       * point of it. Rain has no fade by design — its buffer is a scrolling spectrogram, a record
       * rather than a trail — so nothing counteracts it and the picture goes solid ink within a
       * second or two. Reported as rain being easy to turn fully white with some settings.
       *
       * A feedback copy of a record is not a meaningful effect anyway; it is the same mistake as
       * fading it. The slider is disabled and reads n/a on these modes, exactly as Trail does.
       */
      if (ech > 0.01 && !owns) {
        swirl += dt * 0.35 * ech
        ctx.save()
        ctx.globalAlpha = 0.28 + ech * 0.5
        ctx.translate(vw / 2, vh / 2)
        ctx.rotate(Math.sin(swirl) * 0.02 * ech)
        const es = 1 + 0.035 * ech
        ctx.scale(es, es)
        ctx.translate(-vw / 2, -vh / 2)
        ctx.drawImage(ctx.canvas, 0, 0, vw, vh)
        ctx.restore()
      }

      /**
       * Stamp: the same copy, with nowhere to go.
       *
       * ⚠️ NO TRANSLATE, NO ROTATE, NO SCALE — and that is the entire difference from Echo
       * above. It cannot change any pixel's COLOUR, because the source and the destination are the
       * same pixels; what it changes is opacity, because Trail erases with destination-out and
       * leaves this buffer genuinely transparent. So a mark is held where it was drawn instead of
       * being pushed outward by a copy of itself.
       *
       * ⚠️ Kept UNDER one, deliberately. At full opacity the copy would cancel the fade
       * completely and the picture would never clear — which is the "solid ink within a second"
       * failure the note above describes for modes that own their buffer. Topping out at 0.7 means
       * the strongest setting still loses a little every frame, so a held picture eventually
       * yields to what you are playing now.
       */
      if (stmp > 0.01 && !owns) {
        ctx.save()
        ctx.globalAlpha = stmp * 0.7
        ctx.drawImage(ctx.canvas, 0, 0, vw, vh)
        ctx.restore()
      }

      /**
       * Spin: the drawing turns, the history does not.
       *
       * ⚠️ Applied around the MODE ONLY, after the trail fade and the feedback copy. Rotating
       * those as well would turn the whole accumulated picture every frame, and a trail that is
       * re-rotated on top of itself smears into a blurred disc within a second — the frames
       * behind are supposed to stay where they were drawn. Turning only the new drawing is what
       * makes a slow spin lay its history down as a spirograph instead.
       *
       * ⚠️ The pointer is turned the OTHER way by the same angle, so a mode still finds it under
       * the actual cursor. Without this, every pointer-driven mode would put its effect somewhere
       * else on the screen the moment the picture was turned, and the further it had spun the
       * further off it would be.
       */
      /**
       * ⚠️ THE POINTER IS FOLDED INTO THE SOURCE WEDGE, rather than the source wedge being moved
       * to the pointer. This is the whole difference between a kaleidoscope and a snap.
       *
       * The previous attempt picked the sector the pointer was in and rotated THAT into every
       * wedge. It fixed the real complaint — draw outside sector zero and nothing appeared — but
       * the sector index is a whole number, so crossing a boundary rotated the entire source
       * region by a full wedge at once. Your own trail looked continuous because it sits at the
       * seam; everything else in the picture jumped. Reported as the mirrors shifting and
       * rotating while circling the middle.
       *
       * So the mirrors stop moving and the INPUT is folded instead, which is what a real
       * kaleidoscope does: an object at angle θ is seen at ±θ in every wedge, and the mirrors
       * themselves never go anywhere.
       *
       * ⚠️ THE FOLD REFLECTS, it does not wrap, and that is what makes it smooth. Rotating by
       * whole sectors alone would hand back a sawtooth that jumps from +seg/2 to −seg/2 at every
       * boundary. Odd wedges are drawn flipped by the compositor below, so the fold flips with
       * them — and then approaching a boundary from either side arrives at the same place, which
       * is continuity rather than an accident. Velocity is reflected too, so a mode reading
       * direction sees the mirrored one rather than the original pointing the wrong way.
       *
       * ⚠️ AN ODD MIRROR COUNT KEEPS ONE SEAM, and no arrangement of this fold can remove it.
       * Alternately flipped wedges do not close up around an odd number: go once round and you
       * come back with the opposite handedness, so somewhere two unflipped wedges must meet.
       * Reflection is what buys continuity and reflection needs an even count — a real
       * kaleidoscope with three mirrors shows SIX wedges for exactly this reason.
       *
       * Measured by sweeping the angle in 4000 steps and counting the jumps: 2, 4, 6 and 8 have
       * none at all; 3 has one, out of the three it used to have. Only 3 is offered in the UI of
       * the odd counts, so this is one catch in one setting rather than the every-boundary snap
       * that was there before. Making it truly seamless means "3" drawing six wedges, which is a
       * different picture and somebody's decision rather than a fix.
       */
      if (mirrorShown > 1) {
        const wedge = (Math.PI * 2) / mirrorShown
        const rx = seen.x - vw / 2
        const ry = seen.y - vh / 2
        const k = Math.round(Math.atan2(ry, rx) / wedge)
        const ca = Math.cos(-k * wedge)
        const sa = Math.sin(-k * wedge)
        /* ⚠️ the parity of the WEDGE the compositor will draw, not of the raw sector count. They
           differ once k wraps past the last wedge, and with an odd mirror count that disagreement
           is a whole-sector jump — caught by sweeping the angle and watching for one. */
        const i = ((k % mirrorShown) + mirrorShown) % mirrorShown
        const flip = i % 2 !== 0 ? -1 : 1
        const cx2 = seen.clickX - vw / 2
        const cy2 = seen.clickY - vh / 2
        folded.x = vw / 2 + (rx * ca - ry * sa)
        folded.y = vh / 2 + (rx * sa + ry * ca) * flip
        folded.vx = seen.vx * ca - seen.vy * sa
        folded.vy = (seen.vx * sa + seen.vy * ca) * flip
        folded.clickX = vw / 2 + (cx2 * ca - cy2 * sa)
        folded.clickY = vh / 2 + (cx2 * sa + cy2 * ca) * flip
        folded.inside = seen.inside
        folded.down = seen.down
        folded.sinceClick = seen.sinceClick
        seen = folded
      }

      const turning = Math.abs(spn) > 0.001
      if (turning) {
        if (seen.inside) {
          const ca = Math.cos(-spinA)
          const sa = Math.sin(-spinA)
          const rx = seen.x - vw / 2
          const ry = seen.y - vh / 2
          turned.x = vw / 2 + rx * ca - ry * sa
          turned.y = vh / 2 + rx * sa + ry * ca
          turned.vx = seen.vx * ca - seen.vy * sa
          turned.vy = seen.vx * sa + seen.vy * ca
          const cx2 = seen.clickX - vw / 2
          const cy2 = seen.clickY - vh / 2
          turned.clickX = vw / 2 + cx2 * ca - cy2 * sa
          turned.clickY = vh / 2 + cx2 * sa + cy2 * ca
          turned.inside = true
          turned.down = seen.down
          turned.sinceClick = seen.sinceClick
          seen = turned
        }
        ctx.save()
        ctx.translate(vw / 2, vh / 2)
        ctx.rotate(spinA)
        ctx.translate(-vw / 2, -vh / 2)
      }

      visual.draw({
        ctx,
        w: vw,
        h: vh,
        dt,
        spec,
        bins: Math.max(1, bins),
        wave: wav,
        waveN: Math.max(2, waveN),
        f,
        p: seen,
        ink,
        art: sprite,
        artStyle: dials.current.artStyle,
      })

      if (turning) ctx.restore()

      view.clearRect(0, 0, w, h)

      /**
       * Punch: the whole picture leans toward you on an onset.
       *
       * The beat detector has existed since the first pass and only four modes ever used it.
       * Doing it at composite time means every mode answers the rhythm, including the ones with
       * no notion of a beat at all — a spectrogram cannot punch itself, but it can be punched.
       *
       * ⚠️ It DECAYS rather than switching, and the decay is per second rather than per frame,
       * or the same music would kick differently on a 60Hz screen and a 144Hz one.
       */
      hit = Math.max(0, hit - dt * 3.4)
      if (f.beat) hit = Math.max(hit, 0.35 + f.beatStrength * 0.65)
      const kick = 1 + hit * pun * 0.09
      /**
       * Shake: the same onset that drives Punch, spent on POSITION instead of scale.
       *
       * ⚠️ It reuses `hit` rather than detecting anything of its own, so a beat that punches also
       * shakes and the two stay in step — two independent decays would drift apart and read as
       * one effect being late.
       *
       * ⚠️ The direction is random per beat but HELD for the whole decay, not re-rolled each
       * frame. Re-rolling is a vibration, which looks like a fault; one shove that settles is what
       * a knock looks like.
       */
      if (f.beat) shakeDir = Math.random() * Math.PI * 2
      const shove = hit * shk * Math.min(w, h) * 0.045
      const moved = pun > 0.01 || shove > 0.05
      if (moved) {
        view.save()
        if (shove > 0.05) view.translate(Math.cos(shakeDir) * shove, Math.sin(shakeDir) * shove)
        if (pun > 0.01 && kick !== 1) {
          view.translate((w * (1 - kick)) / 2, (h * (1 - kick)) / 2)
          view.scale(kick, kick)
        }
      }

      /**
       * ⚠️ THE MIRROR IS BUILT FIRST, and everything below composites its result.
       *
       * Depth and Split used to draw from `buf` and run before the kaleidoscope, so both were
       * unmirrored copies of one wedge sitting underneath a mirrored sharp image — "depth is
       * still within the single mirror". The mirror is part of the PICTURE; depth and split are
       * things done to a picture, so they have to come after it.
       *
       * With the mirror off this is `buf` and nothing extra happens at all.
       */
      const source = (() => {
        if (mirrorShown <= 1) return buf
        if (mir.width !== buf.width || mir.height !== buf.height) {
          mir.width = buf.width
          mir.height = buf.height
        }
        if (!mctx) return buf
        mctx.setTransform(1, 0, 0, 1, 0, 0)
        mctx.clearRect(0, 0, mir.width, mir.height)
        mctx.save()
        mctx.scale(dpr, dpr)
        const cx = w / 2
        const cy = h / 2
        const seg = (Math.PI * 2) / mirrorShown
        const reach = Math.hypot(w, h)
        for (let i = 0; i < mirrorShown; i++) {
          mctx.save()
          mctx.translate(cx, cy)
          /* this wedge's angle, then the flip that makes it a MIRROR of its neighbour rather
             than another copy of it — the pointer fold above is built to match this convention */
          mctx.rotate(i * seg)
          if (i % 2) mctx.scale(1, -1)
          mctx.beginPath()
          mctx.moveTo(0, 0)
          mctx.arc(0, 0, reach, -seg / 2, seg / 2)
          mctx.closePath()
          mctx.clip()
          mctx.translate(-cx, -cy)
          mctx.drawImage(buf, 0, 0, w, h)
          mctx.restore()
        }
        mctx.restore()
        return mir
      })()

      /**
       * Depth: the same frame composited again at smaller scales, dimmer, behind itself.
       *
       * ⚠️ Drawn SMALLEST FIRST. These are meant to read as copies receding away from you, so
       * the far ones have to be underneath — painting them after the sharp one would put the
       * haze in front and look like fog on a window instead of distance.
       *
       * A real perspective projection would need every mode to think in three dimensions. This
       * costs one extra blit per layer and gives the eye the cue it actually uses: things further
       * away are smaller, fainter, and behind.
       */
      /**
       * ⚠️ LAYERS FADE IN; THEY DO NOT APPEAR. The count used to be Math.round(1 + dep * 3), an
       * integer, so a whole extra copy of the picture popped into existence at three points along
       * the travel and nothing much happened between them. That is the "all the way on or all the
       * way off" — the slider was really four settings pretending to be continuous.
       *
       * The four layers are always considered now and each one ramps up over its own quarter of
       * the travel, so depth grows by a copy getting gradually less transparent rather than by one
       * arriving whole.
       */
      const LAYERS = 4
      for (let e = dep > 0.02 ? LAYERS : 0; e >= 1; e--) {
        const k = e / (LAYERS + 1)
        const reach = Math.max(0, Math.min(1, dep * LAYERS - (e - 1)))
        if (reach <= 0) continue
        const scale = 1 - k * 0.55 * dep
        const alpha = (1 - k) * 0.55 * dep * reach
        if (alpha <= 0.01) continue
        view.save()
        view.globalAlpha = alpha
        view.translate((w * (1 - scale)) / 2, (h * (1 - scale)) / 2)
        view.drawImage(source, 0, 0, w * scale, h * scale)
        view.restore()
      }

      /**
       * Split: the picture again, twice, nudged apart and hue-shifted the other way.
       *
       * ⚠️ TWO EXTRA COPIES, not a per-pixel filter. A true chromatic aberration separates the
       * colour channels, which canvas cannot do without reading every pixel back — at 60fps on a
       * full-screen canvas that is the one thing certain to make a laptop fan spin. Offsetting the
       * whole frame and rotating its hue produces the same fringe on the edges, which is the part
       * anyone actually sees, for two drawImage calls.
       *
       * ⚠️ Underneath the sharp copy, and additively, so the fringes appear at the EDGES rather
       * than washing over the middle — the same reasoning as Bloom drawing last.
       */
      if (spl > 0.01) {
        const off = spl * Math.min(w, h) * 0.02
        view.save()
        view.globalCompositeOperation = 'lighter'
        view.globalAlpha = 0.4 + spl * 0.35
        view.filter = 'hue-rotate(-28deg)'
        view.drawImage(source, -off, 0, w, h)
        view.filter = 'hue-rotate(28deg)'
        view.drawImage(source, off, 0, w, h)
        view.filter = 'none'
        view.restore()
      }

      /**
       * ⚠️ THE SOURCE WEDGE IS FIXED, at angle zero, and it must stay that way.
       *
       * It used to follow the pointer, to answer a real complaint: every wedge shows the same
       * source sector, so drawing anywhere else was clipped away in all of them and the
       * kaleidoscope was live in one slice and dead in the rest. Chasing the pointer fixed that
       * and bought a worse problem — the sector is a whole number, so crossing a boundary swung
       * the entire source region round by a full wedge and the picture snapped.
       *
       * The pointer is folded into that wedge before the modes draw (see the fold above), so
       * what lands there is already in the right place and there is nothing to chase. Mirrors
       * that never move cannot snap. The wedges themselves are assembled into `source` further
       * up, so by here the picture is already mirrored and this is one blit.
       */
      view.drawImage(source, 0, 0, w, h)
      /**
       * Bloom, added LAST and additively.
       *
       * ⚠️ 'lighter' rather than drawing over: glow is light arriving on top of what is already
       * there, so it has to add. Painted normally at partial alpha it would DIM the bright parts
       * it is supposed to be spilling out of, which looks like fog rather than brightness.
       *
       * Built from the composited view, not the buffer, so the mirror wedges and the depth
       * copies glow too — otherwise the sharp original would bloom and its own reflections would
       * not, which reads as a mistake even if you cannot say why.
       */
      if (blm > 0.01 && gctx) {
        gctx.setTransform(1, 0, 0, 1, 0, 0)
        gctx.clearRect(0, 0, glow.width, glow.height)
        gctx.filter = `blur(${(2 + blm * 5).toFixed(1)}px)`
        gctx.drawImage(cv, 0, 0, glow.width, glow.height)
        gctx.filter = 'none'
        view.save()
        view.globalCompositeOperation = 'lighter'
        /**
         * ⚠️ FROM NEARLY NOTHING, AND IT NEVER SATURATES. This was 0.35 + blm * 0.75, which is
         * two faults in one line: the faintest setting the slider offers already landed at 35%
         * glow, so switching it on was a step rather than a start; and it reached full opacity at
         * 0.87, so the last eighth of the travel had nowhere left to go. Between a cliff at one
         * end and a ceiling at the other there was not much slider left in the middle.
         *
         * A small floor keeps the lowest setting visible — it should do SOMETHING — and the
         * curve spends the rest of the travel on the range people actually tune in.
         */
        view.globalAlpha = 0.05 + Math.pow(blm, 1.4) * 0.85
        view.drawImage(glow, 0, 0, w, h)
        view.restore()
      }

      if (moved) view.restore()

      /**
       * ⚠️ TIMING THE DRAWING WITH performance.now() MEASURES ALMOST NOTHING, which is how
       * the first version of this was wrong. Canvas 2D calls queue work and return; they do not
       * wait for it. Measured on the aurora mode at 2880x1800: the draw call takes 0.77ms to
       * return and the frame really costs 39ms. Ninety-seven per cent of the expense is invisible
       * to a clock wrapped around the call, and it is invisible for precisely the modes that
       * cause the problem. The only way to make that clock honest is to read a pixel back, and a
       * readback every frame stalls the pipeline it is trying to measure.
       *
       * So this watches the GAP BETWEEN FRAMES instead. The browser cannot present the next frame
       * until the last one is finished, so the cadence tells the truth about GPU work that no
       * timer in here can see.
       *
       * ⚠️ A SLOW CADENCE IS NOT PROOF THAT WE ARE THE CAUSE - it is also what a 30Hz
       * screen, a throttled tab or a busy machine looks like, and shrinking the canvas would then
       * cost quality for a problem that was never ours. So a step down is treated as an
       * EXPERIMENT: remember the cadence, take the step, and check afterwards whether it actually
       * helped. If it did not, put the resolution back and do not try again for half a minute.
       * Being able to tell "we are slow" from "something else is slow" is worth the one brief
       * probe it costs.
       */
      pace = pace * 0.9 + Math.min(200, gap) * 0.1
      held++
      if (probe) {
        if (held > 45) {
          // no real improvement means the pixels were never the problem: undo it and back off
          if (pace > probe.before * 0.88) {
            qual = probe.at
            resize()
            setRenderQ(qual)
            held = -1500
          } else {
            held = 0
          }
          probe = null
        }
        /**
         * ⚠️ 24ms, not 21, and two and a half seconds of it rather than one and a half.
         *
         * 21ms is 47fps — a rich trailed scene sits there quite happily and does not look broken,
         * so the old cap was stepping in on visuals that were merely expensive rather than
         * actually struggling. 24ms is 42fps, which is where a picture starts to feel like it is
         * dragging rather than just working hard, and the longer hold stops one heavy moment in
         * the music from counting as a trend.
         *
         * Worth raising only because the step is cheap now: with the picture surviving the
         * resize, being wrong about this costs some sharpness for a few seconds instead of
         * somebody's drawing.
         */
      } else if (pace > 24 && qual > 0.5 && held > 150) {
        probe = { before: pace, at: qual }
        qual = Math.max(0.5, qual - 0.25)
        held = 0
        resize()
        setRenderQ(qual)
      } else if (pace < 17.5 && qual < 1 && held > 720) {
        qual = Math.min(1, qual + 0.25)
        held = 0
        resize()
        setRenderQ(qual)
      }

      raf = requestAnimationFrame(frame)
    }

    const start = () => {
      if (raf || !visible || !onScreen) return
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
    const stop = () => {
      if (!raf) return
      cancelAnimationFrame(raf)
      raf = 0
    }

    const ro = new ResizeObserver(() => resize())
    ro.observe(box)
    const io = new IntersectionObserver((es) => {
      onScreen = es.some((e) => e.isIntersecting)
      if (onScreen) start()
      else stop()
    })
    io.observe(box)
    const onVis = () => {
      visible = document.visibilityState === 'visible'
      if (visible) start()
      else stop()
    }
    document.addEventListener('visibilitychange', onVis)

    /**
     * Pointer, in the surface's own coordinates.
     *
     * Velocity is worked out here rather than in a mode, because it needs the time between two
     * real events — a mode only sees frames, and two frames can pass with no movement at all.
     */
    /**
     * Where the pointer is in the SURFACE's own coordinates, not the screen's.
     *
     * ⚠️ getBoundingClientRect is the VISUAL box and clientX is unzoomed viewport space, so the
     * difference between them is in visual pixels — while everything that draws works in the
     * box's LAYOUT pixels (box.clientWidth, which is what resize() measures for the same reason).
     * Inside a canvas window those disagree: a pane body carries a zoom between 0.6 and 1
     * (scaleFor in CircuitCanvas), so the cursor arrived at 60% of the distance it should and the
     * visuals answered somewhere up and to the left of the actual mouse. Reported as the
     * visualiser window not hovering the mouse correctly in canvas mode.
     *
     * ⚠️ The factor is MEASURED rather than imported. Dividing layout by visual gives 1/zoom
     * whatever produced it — a pane zoom, a page zoom, an ancestor transform — and is exactly 1
     * everywhere else, so the normal page is untouched. Per axis, so a non-uniform transform
     * cannot skew it, and guarded because a hidden box measures zero.
     */
    const toSurface = (e: PointerEvent, r: DOMRect) => {
      const sx = r.width > 0 ? box.clientWidth / r.width : 1
      const sy = r.height > 0 ? box.clientHeight / r.height : 1
      return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy }
    }

    let lastMove = performance.now()
    const onMove = (e: PointerEvent) => {
      const r = box.getBoundingClientRect()
      const { x: nx, y: ny } = toSurface(e, r)
      const now = performance.now()
      const gap = Math.max(0.008, (now - lastMove) / 1000)
      lastMove = now
      const q = ptr.current
      q.vx = (nx - q.x) / gap
      q.vy = (ny - q.y) / gap
      q.x = nx
      q.y = ny
      q.inside = true
    }
    const onLeave = () => {
      ptr.current.inside = false
      ptr.current.vx = 0
      ptr.current.vy = 0
    }
    const onDown = (e: PointerEvent) => {
      const r = box.getBoundingClientRect()
      const q = ptr.current
      q.down = true
      q.sinceClick = 0
      /* same correction as onMove — a click that lands somewhere else than the cursor is the
         same bug wearing different clothes, and the modes that answer clicks felt it worse */
      const p = toSurface(e, r)
      q.clickX = p.x
      q.clickY = p.y
    }
    /**
     * Double-tap or double-click the picture to go fullscreen, and back.
     *
     * ⚠️ IT USED TO BE TOUCH ONLY, on the reasoning that a mouse already has a button and the F
     * key, and that several modes answer clicks so taking the gesture would fight them. Asked for
     * on desktop anyway, which settles it: the button is easy to miss on a big screen and every
     * video player has trained people to try this. The cost is real and worth saying — a mode
     * that answers clicks still gets both of them — but it is a gesture somebody has to mean.
     *
     * ⚠️ BOTH PRESSES HAVE TO LAND IN THE SAME PLACE, which is what keeps it from firing during
     * ordinary play. Clicking twice in quick succession while working a mode means two different
     * spots; a double-click means one. Twenty-four pixels is generous enough for a shaky hand and
     * far tighter than the distance a mode's second click would usually be.
     *
     * ⚠️ Not on the controls or the pin: tapping twice on a slider is ordinary use of a slider,
     * and a second tap on the pin is how you would grab it again after nudging it.
     */
    let lastTap = 0
    let lastTapX = 0
    let lastTapY = 0
    let wasStill = false
    let downX = 0
    let downY = 0
    const onDownPos = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
    }
    window.addEventListener('pointerdown', onDownPos, true)
    const onUp = (e: PointerEvent) => {
      ptr.current.down = false
      const t = e.target
      /**
       * ⚠️ ONLY OVER THE PICTURE. The listener is on the WINDOW so that releasing outside the
       * canvas still ends a drag — without that a pointer let go over the page would leave the
       * visualiser thinking a button was held. But the double-click belongs to the picture alone,
       * and dropping the touch-only gate without adding this made a double-click ANYWHERE on the
       * page go fullscreen: in the nav, on a slider, in another window on the canvas. Reported
       * exactly that way.
       */
      if (!(t instanceof Node) || !box.contains(t)) return
      /* nor on the empty stage's buttons: two quick presses of My mic are two presses of a button */
      if (t instanceof Element && t.closest('.viz-controls, .viz-anchor, .viz-float, .viz-start'))
        return
      /* ⚠️ A DRAG IS NOT HALF A DOUBLE-CLICK. Comparing only where the two presses ENDED let
         a mode being worked — two strokes finishing near each other — read as the gesture. Both
         have to be a press and a release in the same spot, which is what a click is. */
      const still = Math.hypot(e.clientX - downX, e.clientY - downY) < 6
      const now = performance.now()
      const near = Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 24
      if (!embedded && still && wasStill && now - lastTap < DOUBLE_TAP_MS && near) {
        lastTap = 0
        goFullRef.current?.()
        return
      }
      lastTap = still ? now : 0
      wasStill = still
      lastTapX = e.clientX
      lastTapY = e.clientY
    }
    /**
     * The wheel zooms.
     *
     * ⚠️ preventDefault, or the page scrolls out from under the canvas while you are trying to
     * zoom it. Multiplicative steps rather than additive, because zoom is perceived in ratios: a
     * fixed +0.1 crawls when you are zoomed out and lurches when you are in.
     */
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setZoom((z) => {
        const next = z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)
        return Math.max(0.3, Math.min(3, Math.round(next * 100) / 100))
      })
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    box.addEventListener('pointermove', onMove)
    box.addEventListener('pointerleave', onLeave)
    box.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)

    resize()
    start()
    return () => {
      stop()
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', onVis)
      box.removeEventListener('wheel', onWheel)
      box.removeEventListener('pointermove', onMove)
      box.removeEventListener('pointerleave', onLeave)
      box.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerdown', onDownPos, true)
      window.removeEventListener('pointerup', onUp)
    }
    /* ⚠️ `embedded` IS IN HERE BECAUSE THE pointerup HANDLER READS IT. It is fixed per mount
       in practice -- the page renders <AudioVisualizer /> and the instrument room renders it
       `embedded` -- so this costs nothing today. What it buys is that the double-tap-to-
       fullscreen gesture cannot be left switched the wrong way by a prop change nobody
       expected, which is a thing no screen would show. */
  }, [mode, src, gain, reduced, trailShown, mirrorShown, palette, embedded])

  const pickMode = (id: VisualId) => {
    setClean(false)
    setMode(id)
    // each mode's own default, because the right amount of trail is a property of the drawing —
    // and it stays a dial, so this is a starting point rather than a decision
    setTrail(defaultTrail(id))
  }

  /** One of the clean looks. It leaves every slider where it is — see cleanLook.ts. */
  const pickClean = (id: VisualId) => {
    setClean(true)
    setMode(id)
  }

  /**
   * ⚠️ MOVING AN EFFECT IS ASKING FOR IT, so it ends clean — otherwise every slider on two tabs
   * moves and nothing happens. Read from the press and not from the values, because a shared
   * visualiser changes the values too, and being sent a clean look must not undo it. Rows marked
   * `data-keeps-clean` are colour, brightness and zoom, which a clean picture obeys.
   */
  const onEffectTouched = (e: { target: EventTarget }) => {
    if (!clean || (tab !== 'look' && tab !== 'motion')) return
    const t = e.target
    if (!(t instanceof Element) || t.closest('[data-keeps-clean]')) return
    if (t.closest('button, input, select')) setClean(false)
  }

  // the key handler is bound once, so it reaches the current goFull through a ref
  const goFullRef = useRef<(() => void) | null>(null)
  const goFull = () => {
    const el = stage.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void el.requestFullscreen?.().catch(() => {})
  }

  const openFile = async (file: File | undefined) => {
    if (!file) return
    setSrcErr(null)
    const err = await playFile(file)
    if (err) {
      setSrcErr(err)
      setTrack('')
      return
    }
    setTrack(musicName())
    setSrc('music')
  }

  // "All" is live whenever anything is; a single source is live only if it is
  goFullRef.current = goFull

  /**
   * ⚠️ ECHO AND STAMP BOTH NEED SOMETHING LEFT TO WORK ON, and neither said so.
   *
   * Every frame clears by Trail's amount and THEN the mode draws. With Trail at zero the clear is
   * total, so there is no previous frame for Echo to copy outward or for Stamp to hold in place:
   * both sliders moved and nothing happened, on a panel where everything else does something
   * immediately. Reported, exactly, as "it's not clear what morph or stamp is doing — do they
   * only work while trails are above like 50%".
   *
   * The answer was yes and it was invisible. This is the same shape as the ownsItsBuffer rule
   * beside it: a control that cannot act says so, rather than being a slider you have to work out
   * the precondition for. Not a hard gate at 50% — any trail at all gives them something, and the
   * threshold is only where the effect stops being visible at all.
   */
  const noHistory = trail < 0.04
  /* ⚠️ NAMES THE TAB. Trails lives under Motion and these two under Look, so "turn Trail up"
     on its own sends somebody hunting through four tabs for a control that is not in the one they
     are reading. A precondition is only useful if it says where to satisfy it. */
  const needsTrail =
    'Turn Trails up in ✨ Motion first — with no trail there is no previous frame to work on'

  const srcLabel = isMic(src)
    ? 'your mic'
    : src === ALL
      ? 'anything'
      : (TAPS.find((t) => t.id === src)?.label ?? src)

  /**
   * Turning the microphone on is now what PICKING it does, rather than a second button you had to
   * find afterwards — so the chip and the empty state can both call this and mean the same thing.
   */
  const askForMic = async () => {
    if (micBusy || micOn) return
    setMicBusy(true)
    /* the last one's "Hear myself" went with it, whoever closed it */
    setHearing(monitorOn())
    const ok = await startLocalMic()
    setMicBusy(false)
    setMicDenied(!ok)
  }

  /**
   * A press in the Sound source row. Beside the keys it is the one thing that is remembered: a
   * track opened there, the 🔔 test and a look loaded change what is watched until the panel is
   * next closed. On the page every change is, by the effect above, as it always was.
   */
  const choose = (s: SrcChoice) => {
    setSrc(s)
    if (!besideKeys) return
    try {
      localStorage.setItem(SRC_KEYS_KEY, s)
    } catch {
      /* private mode: the choice still holds until this closes */
    }
  }

  /**
   * ⚠️ ONE PRESS EACH FOR THE 🔊 SOUND TAB AND THE EMPTY STAGE, never a copy. The stage's buttons
   * (see stageDoors.ts) are the Sound tab's own controls offered where a first visit is looking,
   * so the browser's permission prompt, "Asking…", the refusal and the file picker's one hidden
   * input are the same ones whichever of the two was pressed.
   */
  const pickMic = (watch: (s: SrcChoice) => void) => {
    watch('mic')
    // picking the microphone is what turns the microphone on
    if (!micLive) void askForMic()
  }
  const openTrack = () => filePick.current?.click()
  /**
   * ⚠️ A TRACK THAT WILL NOT PLAY SAYS SO ON THE STAGE TOO, wherever the 🔊 Sound tab's own note
   * is not on screen: beside the ways out while they are offered, on the line along the bottom
   * otherwise (`stillErr`). That note was the only place `srcErr` was ever drawn, which was fine while
   * the Sound tab was the only way to open a track. The stage's Open a track is pressed with the
   * tray on ◉ Modes or put away, so a file the browser refused left the same empty stage and the
   * same buttons, with nothing to say the press had been heard.
   */
  const errOnStage = srcErr && !(showPanel && tab === 'sound') ? srcErr : null
  /**
   * …and when the stage is not offering its ways out, the line along the bottom says it instead:
   * the Instrument room's own panel, animations off, and a stage some other source counts as
   * playing on all drop a file with no buttons to put the sentence beside.
   */
  const stillErr = doors.length === 0 ? errOnStage : null

  /**
   * What the stage says while the chosen source is silent — along its bottom edge, or above the
   * ways out when those are offered, and never both: on the visualiser's own page the two would
   * sit on top of each other.
   *
   * ⚠️ WITH THE BUTTONS UNDER IT THE FIRST SENTENCE IS THE WHOLE LINE. "Drop a track, use your
   * mic, or play the instrument" is those three buttons read aloud, and the second line it costs
   * at 375 is a row of the picture on the one screen where the picture is smallest.
   */
  const stillSays = (
    <>
      Nothing playing on <strong>{srcLabel}</strong> yet.
      {src === ALL
        ? doors.length
          ? null
          : ' Drop a track on this page, use your mic, or play the instrument.'
        : isMic(src)
          ? micDenied
            ? ' The browser said no to the microphone.'
            : ' Press My mic again to turn it on.'
          : src === 'ring'
            ? ' Try the ringtone below.'
            : src === 'music'
              ? doors.length
                ? null
                : ' Drop a track anywhere on this page.'
              : src === 'instrument'
                ? embedded
                  ? ' Play a key.'
                  : besideKeys
                    ? ' Play something there.'
                    : ' Open the Instrument page and play something.'
                : ' Join a call and it will appear here.'}
    </>
  )

  return (
    /**
     * ⚠️ A canvas window is NOT the viewport.
     *
     * The stage was sized with `62vh`, which is right on a page and meaningless inside a floating
     * window: the window has its own height, so on anything but a full-height window the canvas
     * was taller than the box containing it — overflowing, cropped, and visibly off-centre. In a
     * window the stage fills whatever it is given instead of asking the screen.
     */
    <section
      className={'viz-wrap' + (showPanel ? '' : ' is-bare') + (inWindow ? ' is-inwindow' : '')}
    >
      <div
        className="viz-stage"
        ref={stage}
        data-full={full || undefined}
        onDragOver={(e) => {
          // preventDefault is what MAKES this a drop target; without it the browser navigates
          // away to the file instead, which loses the page
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          if (!dragging) setDragging(true)
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
          setDragging(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          void openFile(e.dataTransfer.files?.[0])
        }}
      >
        <div className="viz-surface" ref={host}>
          <canvas ref={canvas} className="viz-canvas" aria-hidden />

          {/**
           * The pin, when there is one — drag it to say where the pointer-driven part of a mode
           * should sit without having to hold the mouse there.
           *
           * ⚠️ Positioned in PERCENTAGES, from the same fractions the loop reads, so the handle
           * and the effect cannot drift apart when the surface resizes or the zoom changes.
           *
           * ⚠️ Arrow keys move it too. It is a control, and a control that can only be dragged
           * cannot be used without a mouse — which on this particular one would be an odd thing
           * to ship, since the whole point is standing in for a pointer.
           */}
          {anchor && showAnchor && !clean && (
            <div
              className="viz-anchor"
              style={{ left: `${anchor.x * 100}%`, top: `${anchor.y * 100}%` }}
              role="application"
              tabIndex={0}
              aria-label="Pinned pointer — drag or use the arrow keys to move it"
              title="Drag to move it. Double-click, or the button in Motion, to remove it."
              onDoubleClick={() => setAnchor(null)}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 0.08 : 0.02
                const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
                const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
                if (!dx && !dy) return
                e.preventDefault()
                /* ⚠️ and stop it here: the arrow keys page between sections of the site, so
                   nudging the pin one step to the right used to walk you off the visualiser
                   entirely — measured, it landed on the instrument */
                e.stopPropagation()
                setAnchor((a) =>
                  a
                    ? {
                        x: Math.max(0, Math.min(1, a.x + dx)),
                        y: Math.max(0, Math.min(1, a.y + dy)),
                      }
                    : a,
                )
              }}
              onPointerDown={(e) => {
                /**
                 * ⚠️ THE SAME THREE RULES AS THE POP-OUT WINDOW (VizFloat), found the same way on
                 * 22 Dec 2026: after a right-click, whose menu takes the pointerup with it, the
                 * pin followed a mouse with no button down. Measured: from the middle of the
                 * picture to wherever the mouse next crossed it. The main button only for a
                 * mouse, one pointer, and a move with nothing held is a release that went
                 * somewhere else.
                 */
                if (e.pointerType === 'mouse' && e.button !== 0) return
                e.preventDefault()
                e.stopPropagation()
                const el = e.currentTarget
                const id = e.pointerId
                /* allowed to fail: without it the pin still moves under the pointer, and a throw
                   here used to stop the listeners below being added at all */
                try {
                  el.setPointerCapture(id)
                } catch {
                  /* not a pointer the browser will capture */
                }
                function up(ev: PointerEvent) {
                  if (ev.pointerId !== id) return
                  el.removeEventListener('pointermove', move)
                  el.removeEventListener('pointerup', up)
                  el.removeEventListener('pointercancel', up)
                  el.removeEventListener('lostpointercapture', up)
                }
                function move(ev: PointerEvent) {
                  if (ev.pointerId !== id) return
                  if (ev.buttons === 0) return up(ev)
                  const box = host.current
                  if (!box) return
                  const r = box.getBoundingClientRect()
                  if (r.width < 1 || r.height < 1) return
                  setAnchor({
                    x: Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)),
                    y: Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)),
                  })
                }
                el.addEventListener('pointermove', move)
                el.addEventListener('pointerup', up)
                el.addEventListener('pointercancel', up)
                el.addEventListener('lostpointercapture', up)
              }}
            />
          )}

          {/* ⚠️ Inside the SURFACE, not the stage. Anchored to the stage they sat at the
              bottom-right of whatever the stage currently contained — which since the panel moved
              in is the panel, so they landed on top of its controls, and below the stage they
              crowded the page's own footer links. Over the picture is the only place they belong,
              and the top corner is the one no mode fills. */}
          <div className="viz-float">
            {/* Reads the EFFECTIVE state, so the arrow always matches what you can see — but
                sets the remembered one. Pressing it while the controls have ducked away brings
                them back rather than telling them to hide, which is what they already are. */}
            <button
              className="btn viz-icon"
              onClick={() => {
                setDucked(false)
                setPanel(!showPanel)
              }}
              aria-expanded={showPanel}
              /* ⚠️ A NAME AS WELL AS A TITLE. `▾` is not a word, so without this the control is
                 announced as its own glyph and explained only by a tooltip — which does not
                 exist on a phone. The shortcut stays in the title and out of the name, because
                 "(H)" read aloud on every focus is noise; `viz-controls-shut` below already
                 splits them exactly this way. Found by scripts/mobile-audit.js, which reported
                 both of these in every room the visualiser floats over. */
              aria-label={showPanel ? 'Hide the controls' : 'Show the controls'}
              title={
                (showPanel ? 'Hide the controls' : 'Show the controls') + (embedded ? '' : ' (H)')
              }
            >
              {showPanel ? '▴' : '▾'}
            </button>
            <button
              className="btn viz-icon"
              onClick={goFull}
              aria-label={full ? 'Leave fullscreen' : 'Fullscreen'}
              title={(full ? 'Leave fullscreen' : 'Fullscreen') + (embedded ? '' : ' (F)')}
            >
              {full ? '⤡' : '⛶'}
            </button>
          </div>

          {/**
           * The ways out of an empty stage — OPEN-DECISIONS §30e, 4 Dec 2026. A first visit had
           * one muted line here and every source behind the 🔊 Sound tab; see stageDoors.ts for
           * which are offered and when.
           *
           * ⚠️ GONE FROM THE PAGE WHEN SOMETHING PLAYS, not faded: the stage is a canvas that
           * answers the pointer, and a button nobody can see must not be what a press lands on.
           *
           * ⚠️ INSIDE THE SURFACE, for the reason the corner pair above is: against the stage it
           * would sit on the tray's own controls wherever the tray is under the picture.
           *
           * ⚠️ AND PRESSING ONE STOPS YOU FOLLOWING A SHARED VISUALISER, exactly as the tray does
           * (see the note on .viz-controls below): two of these choose a source, and a source
           * that springs back to somebody else's a moment later reads as a broken button.
           */}
          {doors.length > 0 && (
            <div
              className="viz-start"
              onPointerDownCapture={() => party.following && party.stopFollowing()}
              onKeyDownCapture={() => party.following && party.stopFollowing()}
            >
              <p className="viz-start-say muted">
                {stillSays}
                {errOnStage && ` ${errOnStage}`}
              </p>
              <div className="viz-start-doors">
                <button className="btn" onClick={openTrack}>
                  🎵 Open a track
                </button>
                <button className="btn" disabled={micBusy} onClick={() => pickMic(setSrc)}>
                  {micBusy ? 'Asking…' : '🎤 My mic'}
                </button>
                {/* a link, like every other door between rooms: it goes where its words say */}
                {doors.includes('instrument') && (
                  <a className="btn" href="#instrument">
                    🎹 Play the instrument
                  </a>
                )}
              </div>
            </div>
          )}

          {/* ⚠️ INSIDE THE SURFACE TOO (22 Dec 2026). Against the stage these sat on the last row of
              modes in the tray wherever the tray is under the picture, which is always beside the
              Instrument. */}
          {reduced && (
            <p className="viz-still muted">
              Paused — animations are off. Turn Reduce motion off in the ⚙ menu to watch it move.
              {stillErr && ` ${stillErr}`}
            </p>
          )}
          {!reduced && nothingOn && doors.length === 0 && (
            <p className="viz-still muted">
              {stillSays}
              {stillErr && ` ${stillErr}`}
            </p>
          )}
          {!reduced && !nothingOn && stillErr && <p className="viz-still muted">{stillErr}</p>}
        </div>

        {/* ⚠️ OUT HERE, NOT IN THE 🔊 SOUND TAB WHERE ITS BUTTON IS. The picker is opened by
            clicking this input, and the empty stage's Open a track clicks it too — with the tray
            on ◉ Modes, or put away, an input that lived in the Sound tab's row was not on the
            page to be clicked. */}
        <input
          ref={filePick}
          type="file"
          accept="audio/*"
          hidden
          onChange={(e) => {
            void openFile(e.target.files?.[0])
            // cleared so choosing the SAME file twice still fires a change event
            e.target.value = ''
          }}
        />

        {/* Floating over the picture rather than below it, so hiding the panel gives the visuals
            the whole pane instead of leaving a gap where the controls were. */}

        {/* Dropping a track anywhere on the picture loads it — the whole stage is the target,
            because aiming at a small strip is a worse experience than the feature is worth. */}
        {dragging && <div className="viz-drop">Drop a track to watch it</div>}

        {/* ⚠️ INSIDE the stage, not below it. Fullscreen shows one element and its
            descendants, so a control panel that is a SIBLING of the stage simply vanishes the
            moment you go fullscreen — which is exactly the state where you most want to change
            mode without leaving. In fullscreen the CSS floats this over the picture. */}
        {/**
         * ⚠️ Touching ANY control below stops you following a shared visualiser — one capture
         * handler on the container, rather than thirteen wrapped setters.
         *
         * Fighting an incoming update is the one behaviour nobody can work with: a slider that
         * springs back a fraction of a second after you move it reads as a broken site, not a
         * shared one. Capture phase so it lands before the control's own handler, and on the
         * container so a control added next year is covered without anyone remembering to wrap
         * it.
         */}
        {showPanel && (
          <div
            className="viz-controls"
            onPointerDownCapture={() => party.following && party.stopFollowing()}
            onKeyDownCapture={() => party.following && party.stopFollowing()}
          >
            {/**
             * ⚠️ A WAY OUT ON THE TRAY ITSELF, IN FULLSCREEN.
             *
             * The arrow that works this tray lives in the top corner, and the note beside it
             * explains why: the tray is pinned across the BOTTOM in fullscreen, so an arrow down
             * there would be underneath the thing it hides. That argument is sound, and it is
             * only about the arrow that brings the tray BACK — which genuinely cannot live on a
             * tray that is away. Dismissing it is the other half, and for that the far corner is
             * just somewhere else to look, which is how it was reported.
             *
             * So: this one only closes, and only exists while the tray is open and fullscreen.
             * The corner pair keeps its job of bringing things back, and neither control is ever
             * hidden by what it controls.
             */}
            {full && (
              <button
                className="btn viz-icon viz-controls-shut"
                onClick={() => {
                  setDucked(false)
                  setPanel(false)
                }}
                title={'Hide the controls' + (embedded ? '' : ' (H)')}
                aria-label="Hide the controls"
              >
                ⬇
              </button>
            )}
            {/**
             * ⚠️ TABS, because the panel had grown to nine rows and a sixteen-tile grid.
             *
             * On a page that cost screen space; in fullscreen it was worse than that — the
             * panel is pinned across the bottom there and nearly opaque, so a tall one blanked
             * a rectangle of the picture you had gone fullscreen to look at. One section at a
             * time keeps every control reachable in a strip instead of a wall.
             */}
            <div className="viz-tabs" role="tablist" aria-label="Controls">
              {VIZ_TABS.map(([id, icon, label], i) => (
                <button
                  key={id}
                  role="tab"
                  id={`${tabsId}-${i}`}
                  aria-selected={tab === id}
                  aria-controls={panelId}
                  /* one tab stop for the strip, and the arrow keys it promises — see
                     ui/tabStrip.ts */
                  tabIndex={tab === id ? 0 : -1}
                  className={'viz-tab' + (tab === id ? ' is-on' : '')}
                  onKeyDown={(e) => moveTab(e, i, VIZ_TABS.length, (n) => setTab(VIZ_TABS[n][0]))}
                  onClick={() => setTab(id)}
                >
                  <span aria-hidden>{icon}</span> {label}
                </button>
              ))}
            </div>
            {/**
             * ⚠️ ABOVE THE TABS' CONTENT AND OUTSIDE THEM, because a preset is the whole
             * arrangement rather than one section of it — filing it under Look or Motion would
             * be saying it belongs to that tab, and loading one changes all four.
             */}
            <div className="viz-presets" role="group" aria-label="Saved looks">
              <select
                className="viz-select"
                value={chosen}
                aria-label="Load a saved look"
                onChange={(e) => {
                  const hit = presets.find((x) => x.id === e.target.value)
                  setChosen(e.target.value)
                  if (hit) {
                    /* ⚠️ A LOOK THAT SAYS ALL LEAVES THE KEYS WATCHED. It is what a look says when
                       nobody chose a source, and what one kept beside the keys says for the
                       Instrument (readSettings), so loading one for its colours took the panel off
                       what it is here for */
                    const stay = besideKeys && src === 'instrument' && hit.s.src === ALL
                    applySettings(stay ? { ...hit.s, src } : hit.s)
                    /* so Save overwrites the one you just loaded rather than making a twin */
                    setPresetName(hit.name)
                  }
                }}
              >
                <option value="">{presets.length ? 'Load a look…' : 'No saved looks yet'}</option>
                {presets.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
              <input
                className="viz-preset-name"
                value={presetName}
                placeholder="name this look"
                maxLength={40}
                aria-label="Name for the look you are saving"
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || !presetName.trim()) return
                  e.preventDefault()
                  keepLook()
                }}
              />
              <button
                className="btn"
                disabled={!presetName.trim()}
                title="Save every setting on this panel under that name"
                onClick={keepLook}
              >
                Save
              </button>
              <button
                className="btn btn-ghost"
                disabled={!chosen}
                title="Forget the loaded look"
                aria-label="Delete this saved look"
                onClick={() => {
                  setPresets(deletePreset(chosen))
                  setChosen('')
                  setPresetName('')
                }}
              >
                ✕
              </button>
            </div>
            {lookSaid && (
              <p className="muted viz-said" role="status">
                {lookSaid}
              </p>
            )}
            {/**
             * ⚠️ ONE PANEL AROUND THE WHOLE RUN, which is the only shape this tray can take.
             * Four tabs' worth of rows are interleaved in source order rather than gathered per
             * tab — Sound's controls sit either side of Motion's and Look's — so there is no
             * contiguous element per tab to put the role on, and the ids have to be unique.
             *
             * ⚠️ AND THREE OF THE THINGS INSIDE IT BELONG TO NO TAB: the party row, which exists
             * only inside a call, and the feedback and no-microphone warnings, which are
             * deliberately unconditional because they are about what is happening right now. They
             * already drew among the tab content and they still do. Gathering each tab's rows
             * together would be the tidier answer and it moves controls on screen, which is a
             * different change from giving the strip a panel.
             */}
            <div
              className="viz-panel"
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${tabsId}-${tabAt}`}
              onChangeCapture={onEffectTouched}
              onClickCapture={(e) => {
                /* a button only: a press on a slider's label or track that moves nothing is not one */
                if (e.target instanceof Element && e.target.closest('button')) onEffectTouched(e)
              }}
            >
              {clean && (tab === 'look' || tab === 'motion') && (
                <p className="muted viz-note">
                  Clean is on, so effects are off. Change one to use it.
                </p>
              )}
              {tab === 'modes' && (
                <div className="viz-row viz-row-wide viz-clean" role="group" aria-label="Clean">
                  <span className="muted viz-tool-label">Clean</span>
                  {VISUALS.filter(([id]) => CLEAN_MODES.includes(id)).map(([id, icon, label]) => (
                    <button
                      key={id}
                      className={'btn' + (clean && mode === id ? ' is-on' : ' btn-ghost')}
                      aria-pressed={clean && mode === id}
                      onClick={() => pickClean(id)}
                      title={`${label} with every effect off. Your settings are kept`}
                    >
                      <span aria-hidden>{icon}</span> {label}
                    </button>
                  ))}
                </div>
              )}
              {tab === 'modes' && (
                <div className="viz-modes" role="group" aria-label="Visual style">
                  {VISUALS.map(([id, icon, label]) => (
                    <button
                      key={id}
                      className={'fx-style-btn' + (mode === id && !clean ? ' is-on' : '')}
                      aria-pressed={mode === id && !clean}
                      onClick={() => pickMode(id)}
                    >
                      <span aria-hidden>{icon}</span>
                      <span className="fx-style-label">{label}</span>
                    </button>
                  ))}
                </div>
              )}
              {/**
               * ⚠️ Right under the grid and only when Your art is chosen, because these settings
               * are meaningless for the other thirty modes and hiding them elsewhere would mean
               * picking a mode that draws a "pick a drawing" message with no drawing picker in
               * sight. A mode that needs an argument should ask for it where it was chosen.
               */}
              {tab === 'modes' && mode === 'art' && (
                <div className="viz-row viz-art" role="group" aria-label="Your art">
                  {art.length === 0 ? (
                    <span className="muted">
                      Nothing in your gallery yet — draw something in Paint and press Keep.
                    </span>
                  ) : (
                    <>
                      <span className="muted">Drawing</span>
                      <select
                        className="viz-art-pick"
                        value={artId}
                        onChange={(e) => setArtId(e.target.value)}
                        aria-label="Which drawing"
                      >
                        <option value="">Choose one…</option>
                        {art.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                      {ART_STYLES.map(([id, label]) => (
                        <button
                          key={id}
                          className={'btn' + (artStyle === id ? ' is-on' : '')}
                          aria-pressed={artStyle === id}
                          onClick={() => setArtStyle(id)}
                        >
                          {label}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
              {tab === 'sound' && (
                <div className="viz-row" role="group" aria-label="Sound source">
                  {/* Everything at once, and the default on the Visualiser's own page. Most of the
                    time the honest answer to "what should this watch" is "whatever is making
                    noise". Beside the keys the default is the Instrument: see SRC_KEYS_KEY. */}
                  <button
                    className={'fx-style-btn viz-src' + (src === ALL ? ' is-on' : '')}
                    aria-pressed={src === ALL}
                    onClick={() => choose(ALL)}
                    /* `playing`, as the stage asks: with liveSet this read "Mixing 1 live
                       source" under a stage saying nothing was playing, after any first click */
                    title={
                      playing.length
                        ? `Mixing ${playing.length} live source${playing.length > 1 ? 's' : ''}`
                        : 'Nothing playing yet'
                    }
                  >
                    <span className={'viz-dot' + (playing.length ? ' is-live' : '')} aria-hidden />
                    <span className="fx-style-label">
                      All{playing.length > 1 ? ` (${playing.length})` : ''}
                    </span>
                  </button>
                  {PICK_TAPS.map((t) => {
                    const mic = t.id === 'mic'
                    /* so the Ringtone's dot no longer lights for a whole visit after one click;
                       it does not light during a ring either, which the registry cannot see */
                    const on = mic ? micLive : playing.includes(t.id)
                    const chosen = mic ? isMic(src) : src === t.id
                    return (
                      <button
                        key={t.id}
                        className={'fx-style-btn viz-src' + (chosen ? ' is-on' : '')}
                        aria-pressed={chosen}
                        disabled={mic && micBusy}
                        onClick={() => (mic ? pickMic(choose) : choose(t.id))}
                        title={
                          mic
                            ? on
                              ? 'Live now'
                              : 'Turn your microphone on and watch it'
                            : on
                              ? 'Live now'
                              : 'Nothing playing'
                        }
                      >
                        <span className={'viz-dot' + (on ? ' is-live' : '')} aria-hidden />
                        <span className="fx-style-label">
                          {mic && micBusy ? 'Asking…' : t.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
              {/* Where a track comes from. Both routes end at the same tap, so every mode and every
              tool works on music with no further plumbing. */}
              {tab === 'sound' && (
                <div className="viz-row viz-row-wide">
                  {/* the input it opens is on the stage, shared with the empty stage's button */}
                  <button className="btn" onClick={openTrack}>
                    🎵 Open a track
                  </button>
                  {track && (
                    <>
                      <span className="muted viz-track" title={track}>
                        {track}
                      </span>
                      <button
                        className="btn"
                        onClick={() => {
                          stopMusic()
                          setTrack('')
                        }}
                      >
                        ⏹ Stop
                      </button>
                    </>
                  )}
                  <button
                    className="btn"
                    /* "⏹ Stop tab audio" / "🖥️ Tab audio" names it: an action, no pressed state */
                    onClick={async () => {
                      if (sharing) {
                        stopShared()
                        setSharing(false)
                        return
                      }
                      setSrcErr(null)
                      const err = await shareTabAudio()
                      if (err) {
                        setSrcErr(err)
                        return
                      }
                      if (sharedOn()) {
                        setSharing(true)
                        setSrc('shared')
                      }
                    }}
                    title="Watch what another tab is playing — Spotify, YouTube, anything"
                  >
                    {sharing ? '⏹ Stop tab audio' : '🖥️ Tab audio'}
                  </button>
                </div>
              )}
              {tab === 'sound' && srcErr && <p className="muted viz-note viz-warn">{srcErr}</p>}
              {/* ⚠️ These are OUTPUT levels and nothing else — see mixer.ts. They sit after the
              analyser branch, so turning the music down to a comfortable level does not shrink
              the picture, which is what a naive gain in the wrong place would do. */}
              {tab === 'sound' && (
                <div className="viz-row viz-row-wide">
                  <VolumeRow c="music" label="🎵 Music" />
                  {micOn && hearing && <VolumeRow c="monitor" label="🎧 Yourself" />}
                </div>
              )}
              {tab === 'motion' && (
                <div className="viz-row viz-row-wide">
                  <label className="appearance-slider">
                    <span className="muted">Sensitivity</span>
                    <input
                      type="range"
                      min={0.5}
                      max={4}
                      step={0.1}
                      value={gain}
                      onChange={(e) => setGain(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">{gain.toFixed(1)}×</span>
                  </label>
                  {/**
                   * ⚠️ Trails is the one shared tool that does not apply to every mode, so it says
                   * so rather than sitting there doing nothing.
                   *
                   * A mode that owns its own buffer (Rain scrolls its history sideways) cannot
                   * have the buffer partly erased under it — the erase IS the trail, and doing it
                   * would eat the picture. Leaving the slider live and inert is the worst version:
                   * you drag it, nothing happens, and you conclude the feature is broken instead
                   * of that it does not apply here.
                   */}
                  <label className="appearance-slider">
                    <span
                      className="muted"
                      title={
                        ownsItsBuffer(mode)
                          ? 'This mode keeps its own history, so trails do not apply to it'
                          : 'How much of each frame lingers'
                      }
                    >
                      Trails
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.97}
                      step={0.01}
                      value={trail}
                      disabled={ownsItsBuffer(mode)}
                      onChange={(e) => setTrail(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">
                      {ownsItsBuffer(mode) ? 'n/a' : `${Math.round(trail * 100)}%`}
                    </span>
                  </label>
                </div>
              )}
              {/* Sixteen modes drawing two colours look more alike than they are — the eye reads
                the hue before the shape. A ramp changes all of them at once. */}
              {tab === 'look' && (
                <div className="viz-row viz-row-wide">
                  {/* ⚠️ THE LABEL SAYS WHICH JOB THESE ARE DOING. The swatches pick your palette
                    normally and pick the tour's members while Morph is on — one control, one
                    meaning at a time — so the row has to say which, or it is a grid that silently
                    changed what it does. */}
                  <span className="muted viz-tool-label">{touring ? 'In the tour' : 'Colour'}</span>
                  <div className={'viz-palettes' + (touring ? ' is-touring' : '')} data-keeps-clean>
                    {PALETTES.map((p) => {
                      /* Theme has no colours of its own, so it cannot be blended with anything — it
                       is simply not a stop on a tour. See MORPH_LIST. */
                      const tourable = p.stops.length > 1
                      const inTour = !morphPick.length || morphPick.includes(p.id)
                      const on = touring ? tourable && inTour : palette === p.id
                      return (
                        <button
                          key={p.id}
                          className={'viz-swatch' + (on ? ' is-on' : '')}
                          aria-pressed={on}
                          disabled={touring && !tourable}
                          onClick={() =>
                            touring
                              ? setMorphPick((prev) => {
                                  /* ⚠️ an empty list means ALL, so the first removal has to write the
                                 list out in full rather than starting from nothing — otherwise
                                 turning one off would turn every other one off with it */
                                  const base = prev.length
                                    ? prev
                                    : PALETTES.filter((q) => q.stops.length > 1).map((q) => q.id)
                                  return base.includes(p.id)
                                    ? base.filter((q) => q !== p.id)
                                    : [...base, p.id]
                                })
                              : setPalette(p.id)
                          }
                          title={
                            touring
                              ? tourable
                                ? `${p.label} — ${inTour ? 'in the tour, press to drop it' : 'press to add it'}`
                                : `${p.label} borrows your own colours, so it cannot be part of a tour`
                              : p.label
                          }
                          style={
                            p.stops.length
                              ? {
                                  background: `linear-gradient(90deg, ${p.stops
                                    .map((c) => `rgb(${c[0]},${c[1]},${c[2]})`)
                                    .join(',')})`,
                                }
                              : // Theme has no colours of its own, so its swatch shows yours
                                {
                                  background:
                                    'linear-gradient(90deg, var(--accent), var(--accent-2))',
                                }
                          }
                        >
                          <span className="viz-swatch-label">{p.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
              {tab === 'motion' && (
                <div className="viz-row viz-row-wide">
                  <label className="appearance-slider" data-keeps-clean>
                    <span className="muted" title="Or spin the wheel over the picture">
                      Zoom
                    </span>
                    <input
                      type="range"
                      min={0.3}
                      max={3}
                      step={0.01}
                      value={zoom}
                      onChange={(e) => setZoom(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">{zoom.toFixed(2)}×</span>
                  </label>
                  <label className="appearance-slider">
                    <span className="muted" title="The picture is knocked sideways on the beat">
                      Shake
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={shake}
                      onChange={(e) => setShake(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">{Math.round(shake * 100)}</span>
                  </label>
                  <label className="appearance-slider">
                    <span className="muted" title="Colour fringes, as if the lens could not agree">
                      Split
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={split}
                      onChange={(e) => setSplit(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">{Math.round(split * 100)}</span>
                  </label>
                  <label className="appearance-slider">
                    <span className="muted" title="Copies of the frame receding behind it">
                      Depth
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={depth}
                      onChange={(e) => setDepth(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">{Math.round(depth * 100)}</span>
                  </label>
                  {/* ⚠️ Signed, with zero in the middle, so the off position is where a slider
                    naturally rests rather than at one end — and so it can turn either way. A
                    double-click puts it back to still, because finding exact zero by dragging a
                    continuous slider is fiddly. */}
                  <label className="appearance-slider">
                    <span
                      className="muted"
                      title="Turn the drawing as it plays. Double-click to stop."
                    >
                      Spin
                    </span>
                    <input
                      className="viz-spin"
                      type="range"
                      min={-1}
                      max={1}
                      step={0.01}
                      value={spin}
                      /**
                       * ⚠️ IT CATCHES AT THE MIDDLE. Still is the one setting on this slider you
                       * reach for deliberately and the only one you cannot see yourself hit — the
                       * picture keeps turning at 0.01 and there is no way to tell that from 0 by
                       * looking. A double-click reset was there and it is not the same thing: it
                       * asks you to know the trick, and it cannot help while you are already
                       * dragging. Anything inside a twentieth of the range snaps home, which is
                       * far too small to get in the way of choosing a slow spin.
                       */
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        /* ⚠️ 0.12, not 0.05. A twentieth of the travel is about three pixels on
                         this slider — a catch you have to already know about to find. Somebody
                         testing simply could not work out how to stop it. Six per cent a side is
                         findable by dragging and still leaves the whole slow end usable, because
                         the curve above puts the gentle spins well inside the first third. */
                        setSpin(Math.abs(v) < 0.12 ? 0 : v)
                      }}
                      onDoubleClick={() => setSpin(0)}
                    />
                    {/* ⚠️ The readout IS the stop button, rather than a new control beside it: the
                      one thing people needed was a way to stop that they could SEE, and the
                      number was already the thing their eye was on. Double-click still works and
                      the detent still catches — this is the version you do not have to be told
                      about. preventDefault so the label does not forward the click to the range
                      and nudge the value on the way past. */}
                    <button
                      type="button"
                      className="appearance-slider-val viz-spin-stop"
                      title={spin === 0 ? 'Not spinning' : 'Stop spinning'}
                      disabled={spin === 0}
                      onClick={(e) => {
                        e.preventDefault()
                        setSpin(0)
                      }}
                    >
                      {spin === 0
                        ? 'still'
                        : `${spin > 0 ? '↻' : '↺'} ${Math.round(Math.abs(spin) * 100)}`}
                    </button>
                  </label>
                </div>
              )}
              {/* The pointer driven by arithmetic instead of a hand — for watching rather than
                playing. Yours takes over the moment it is over the picture. */}
              {/**
               * ⚠️ ONE ROW rather than a toggle beside every slider. Five dials times a switch and
               * a speed each is ten more controls in a panel that already needed tabs to fit — and
               * they would nearly all be set the same. One speed, and chips saying which dials it
               * moves, is the same expressiveness in a fifth of the space.
               */}
              {tab === 'motion' && (
                <div className="viz-row viz-row-wide">
                  <label className="appearance-slider">
                    <span
                      className="muted"
                      title="Let the chosen dials drift up and down on their own"
                    >
                      Sway
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={sway}
                      onChange={(e) => setSway(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">
                      {sway === 0 ? 'off' : Math.round(sway * 100)}
                    </span>
                  </label>
                  <span className="viz-sway-keys" role="group" aria-label="Which dials sway">
                    {SWAY_DIALS.map(([id, label]) => (
                      <button
                        key={id}
                        className={'btn' + (swayOn.includes(id) ? ' is-on' : ' btn-ghost')}
                        aria-pressed={swayOn.includes(id)}
                        disabled={sway === 0}
                        title={`Let ${label} drift on its own`}
                        onClick={() =>
                          setSwayOn((prev) =>
                            prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id],
                          )
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                </div>
              )}
              {tab === 'motion' && (
                <div className="viz-row viz-row-wide">
                  <span className="muted viz-tool-label">Motion</span>
                  <select
                    className="viz-select"
                    value={path}
                    onChange={(e) => setPath(e.target.value as PathId)}
                  >
                    {PATHS.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {path !== 'off' && (
                    <label className="appearance-slider">
                      <span className="muted">Speed</span>
                      <input
                        type="range"
                        min={0.02}
                        max={1}
                        step={0.01}
                        value={pathSpeed}
                        onChange={(e) => setPathSpeed(Number(e.target.value))}
                      />
                      <span className="appearance-slider-val">{pathSpeed.toFixed(2)}</span>
                    </label>
                  )}
                  {/* ⚠️ Placed in the MIDDLE, not wherever the pointer happens to be. A pin that
                    appeared under the cursor would land on the button you just pressed, and the
                    first thing you would have to do is drag it off the controls. */}
                  {/* Pin / Unpin and Show / Hide the ring each name what pressing does, so they
                      are actions: no pressed state and no `is-on` (the rule above `.btn.is-on`
                      in index.css). "👁 Show the ring, pressed" said the ring was showing. */}
                  <button
                    className="btn"
                    onClick={() => setAnchor((a) => (a ? null : { x: 0.5, y: 0.5 }))}
                    title={
                      anchor
                        ? 'Remove the pin and let the motion take over again'
                        : 'Pin the pointer somewhere on the picture and leave it there'
                    }
                  >
                    📍 {anchor ? 'Unpin' : 'Pin'}
                  </button>
                  {/* ⚠️ Only offered while something is pinned, and it never removes the pin.
                    Hidden, the ring cannot be dragged or double-clicked — so this button is the
                    way back, which is why it lives here beside Unpin rather than on the ring it
                    is hiding. */}
                  {anchor && (
                    <button
                      className="btn"
                      onClick={() => setShowAnchor((v) => !v)}
                      title={
                        showAnchor
                          ? 'Keep the pin working but stop drawing the ring over the picture'
                          : 'Show the ring again so you can move the pin'
                      }
                    >
                      {showAnchor ? '🙈 Hide the ring' : '👁 Show the ring'}
                    </button>
                  )}
                </div>
              )}
              {/**
               * Watching it together.
               *
               * Only rendered inside a call, because that is the only place the party exists —
               * a button whose entire explanation is "start a call first" is a button that
               * should not be there yet.
               */}
              {party.available && (
                <div className="viz-row viz-row-wide viz-party">
                  <button
                    className={'btn' + (party.sharing ? ' is-on' : '')}
                    /* a switch: "◉ Sharing" said what was true rather than what pressing does,
                       so the name stays "Share this" and pressed says whether — the ◉ / ◎ is a
                       marker for the eye */
                    aria-pressed={party.sharing}
                    onClick={() => (party.sharing ? party.stopSharing() : party.share())}
                    title={
                      party.sharing
                        ? 'Stop offering your visualiser to the call'
                        : 'Let the call watch your visualiser — your settings, their audio'
                    }
                  >
                    <span aria-hidden>{party.sharing ? '◉' : '◎'}</span> Share this
                  </button>

                  {party.following ? (
                    <button
                      className="btn"
                      /* an action, so its words say what pressing does: "✓ Following Ann" said
                         what was true, with no pressed state to say it as one, and pressing it
                         stops following — Share this beside it is the switch */
                      onClick={party.stopFollowing}
                      title="Go back to your own settings"
                    >
                      Stop following {party.followingName}
                    </button>
                  ) : (
                    party.offers.map((o) => (
                      /* ghost: somebody else's offer, quieter than your own ◎ Share beside it;
                         once you join, Stop following takes its place, filled like any action */
                      <button
                        key={o.by}
                        className="btn btn-ghost"
                        onClick={() => party.follow(o.by)}
                        title={`Watch ${o.name}'s visualiser — their settings, your sound`}
                      >
                        Join {o.name}
                      </button>
                    ))
                  )}

                  {party.following && (
                    <span className="muted viz-party-note">Touch any control to take it back.</span>
                  )}
                </div>
              )}

              {/* Three tools that act on the finished frame, so all sixteen modes get them at
                once — the same reason the ramp was worth more than another mode. */}
              {tab === 'look' && (
                <div className="viz-row viz-row-wide">
                  {renderQ < 1 && (
                    <span className="muted viz-quality" role="status">
                      Drawing at {Math.round(renderQ * 100)}% resolution to hold the frame rate — it
                      goes back on its own when there is room.
                    </span>
                  )}
                  {/* ⚠️ before Bloom deliberately: this is the one that costs nothing, so it
                    should be the one you try first when the picture looks dark */}
                  <label className="appearance-slider" data-keeps-clean>
                    <span
                      className="muted"
                      title="Lifts the dark end of the palette — costs nothing, unlike Bloom"
                    >
                      Brightness
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.6}
                      step={0.01}
                      value={bright}
                      onChange={(e) => setBright(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">
                      {Math.round((bright / 0.6) * 100)}
                    </span>
                  </label>
                  <label className="appearance-slider">
                    <span
                      className="muted"
                      title="Bright areas spill light into what is around them"
                    >
                      Bloom
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={bloom}
                      onChange={(e) => setBloom(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">{Math.round(bloom * 100)}</span>
                  </label>
                  <label className="appearance-slider">
                    <span className="muted" title="The whole picture leans in on every beat">
                      Punch
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={punch}
                      onChange={(e) => setPunch(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">{Math.round(punch * 100)}</span>
                  </label>
                  <label className="appearance-slider">
                    <span
                      className="muted"
                      title="The frame drawn back into itself — tunnels and spirals"
                    >
                      Echo
                    </span>
                    {/* ⚠️ Off on modes that own their buffer, exactly as Trail is — feeding a
                      scrolling record back into itself only saturates it. See the frame loop. */}
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={echo}
                      disabled={ownsItsBuffer(mode) || noHistory}
                      title={noHistory && !ownsItsBuffer(mode) ? needsTrail : undefined}
                      onChange={(e) => setEcho(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">
                      {ownsItsBuffer(mode) ? 'n/a' : noHistory ? 'Trails' : Math.round(echo * 100)}
                    </span>
                  </label>
                  <label className="appearance-slider">
                    <span
                      className="muted"
                      title="Drift through the palettes — Ember into Ocean into Neon, from the one you picked"
                    >
                      Morph
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={morph}
                      onChange={(e) => setMorph(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">
                      {morph > 0 ? morphNow || '…' : 'off'}
                    </span>
                  </label>
                  <label className="appearance-slider">
                    <span
                      className="muted"
                      title="The frame held where it was drawn — paints over instead of drifting off"
                    >
                      Stamp
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={stamp}
                      disabled={ownsItsBuffer(mode) || noHistory}
                      title={noHistory && !ownsItsBuffer(mode) ? needsTrail : undefined}
                      onChange={(e) => setStamp(Number(e.target.value))}
                    />
                    <span className="appearance-slider-val">
                      {ownsItsBuffer(mode) ? 'n/a' : noHistory ? 'Trails' : Math.round(stamp * 100)}
                    </span>
                  </label>
                </div>
              )}

              {/* ⚠️ Mirror is a LOOK control and lives with Colour. It shared a row with the mic
                buttons purely because they were added on the same day, and the tab split
                inherited that accident — so the kaleidoscope ended up filed under Sound. */}
              {tab === 'look' && (
                <div className="viz-row viz-row-wide">
                  <span className="muted viz-tool-label">Mirror</span>
                  <div className="viz-mirrors">
                    {MIRRORS.map(([n, label]) => (
                      <button
                        key={n}
                        className={'btn' + (mirror === n ? ' is-on' : ' btn-ghost')}
                        aria-pressed={mirror === n}
                        data-active={mirror === n || undefined}
                        onClick={() => setMirror(n)}
                        title={n === 1 ? 'No symmetry' : `${n}-fold kaleidoscope`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'sound' && (
                <div className="viz-row viz-row-wide">
                  {/* ⚠️ ONLY WHILE IT IS ON. Turning the mic on is the My mic chip's job now, so
                    what is left here are the two things you can only want once it IS on — and a
                    row that is empty until then is a row nobody has to read. Stopping it stays a
                    real button rather than a second press of the chip: this page is holding your
                    microphone open, and the way to close it should not be something to discover. */}
                  {micOn && (
                    <button
                      className="btn"
                      onClick={() => {
                        stopLocalMic()
                        setHearing(false)
                        setMicDenied(false)
                      }}
                      title="Close the microphone this page opened"
                    >
                      ⏹ Stop mic
                    </button>
                  )}

                  {micOn && (
                    <button
                      className="btn"
                      /* "🔇 Stop listening" / "🎧 Hear myself": an action, no pressed state */
                      onClick={() => {
                        const next = !hearing
                        setMonitor(next)
                        setHearing(next)
                      }}
                      title={
                        hearing ? 'Stop playing your mic back' : 'Play your mic back to hear it'
                      }
                    >
                      {hearing ? '🔇 Stop listening' : '🎧 Hear myself'}
                    </button>
                  )}

                  <button
                    className="btn"
                    onClick={() => {
                      setSrc('ring')
                      playCallSound('ring')
                    }}
                  >
                    🔔 Ringtone
                  </button>
                </div>
              )}
              {micOn && hearing && (
                <p className="muted viz-note viz-warn">
                  ⚠️ Headphones — on speakers your mic will hear itself and start to howl.
                </p>
              )}
              {micDenied && (
                <p className="muted viz-note">
                  No microphone — the browser said no, or there isn’t one. Nothing was recorded
                  either way.
                </p>
              )}
              {/* ⚠️ On the Sound tab only. It is a promise about the microphone and dropped
                files, so it belongs beside those controls — and repeating it under Modes and Look
                cost every tab a couple of lines of height for a sentence that did not apply
                there. The feedback warning above stays unconditional, because that one is about
                what is happening right now. */}
              {tab === 'sound' && (
                <p className="muted viz-note">
                  Nothing is recorded or uploaded. A dropped file plays from your own disk.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
