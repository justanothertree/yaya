import { sharedCtx, resumeAudio } from './context'
import { takeBus } from './takeBus'
import { makeVoiceChain, PLAIN_VOICE, readVoiceFx, type VoiceChain, type VoiceFx } from './takeFx'
import { chopEnvelope, stutterAt, NO_CHOP, type Chop } from './chop'
import { fxSnapshot, noteOff, noteOn, SAFE_START, type Fx, type InstrumentId } from './synth'
import { detectTempo, lastPlayedAt, playedBetween } from './capture'
import { toEvents, toNotes } from './noteEdit'
import { getTake, keepOnTake } from './takes'
import { decodeTake } from './recordTake'
import { followLastBar, growPlan, partAt, partsIn } from './arrange'
import { tidyLyrics } from './lyricLines'
import { logNow, readLog } from './takeEdit'
import { editedBuffer } from './takeAudio'

/**
 * A loop you play into, and then play over.
 *
 * Record a pass, and it repeats; record again and the new pass stacks on top. That is the whole
 * instrument — a drum part, then a bassline over it, then a melody — and it is why this exists
 * rather than a step grid: you play a loop the way you play anything else, in time, with your
 * hands, instead of drawing it in.
 *
 * ⚠️ IT STORES NOTES, NOT AUDIO. Each layer is a list of "midi 60 down at 1.42s into the loop",
 * so a take is a few hundred bytes, can be replayed on any instrument, survives a tempo change
 * without pitch-shifting, and is exactly the payload that would travel to a friend's browser when
 * the shared room arrives. Recording the sound instead would give up all four.
 *
 * ⚠️ AND IT SCHEDULES AHEAD, which is the part that makes it usable at all. A setTimeout per note
 * lands wherever the browser's timer queue feels like — tens of milliseconds of jitter, which on
 * a hi-hat is the difference between a groove and a stumble. Instead a coarse timer wakes up
 * often and hands the audio clock every note due in the next fraction of a second; the clock,
 * which is sample-accurate, decides exactly when they sound. This is the standard Web Audio
 * scheduling pattern and there is no accurate alternative.
 */

export type LoopEvent = { t: number; midi: number; on: boolean }
export type Layer = {
  id: string
  instrument: InstrumentId
  events: LoopEvent[]
  muted: boolean
  /**
   * How long this take is, in seconds.
   *
   * ⚠️ The take's OWN length, which is not the same as the loop's. Record two bars and then
   * ask for four and the take does not suddenly become four bars of music with two bars of
   * silence after it — it repeats, twice, which is what "make the loop longer" means to anyone
   * who has used a looper pedal. Shrink back to two and the second pass simply stops being
   * played; nothing is destroyed, and growing again brings it back.
   *
   * Kept in seconds and rescaled with the tempo (see setBpm) rather than stored as a bar count,
   * because the events beside it are in seconds too and the two must not be able to disagree.
   */
  len: number
  /**
   * The arrangement as an ORDER, not just a mask: for each bar of the song, which bar of this
   * take plays there, or null for silence.
   *
   * ⚠️ `play` says WHETHER a bar sounds. `plan` says WHICH bar sounds. That is the whole
   * difference between muting bar three and moving bar three to the end, and it is what lets a
   * row of bars be dragged into an order rather than only switched off.
   *
   * UNDEFINED MEANS THE OLD BEHAVIOUR, exactly as it does for `play`: the take repeats to fill
   * the loop, by its own length. That matters because a take is not always a whole number of
   * bars — it is whatever you played — and a plan reads it in bars. Rather than reinterpret every
   * existing take, a plan is only consulted once somebody makes one, and until then nothing about
   * the scheduling changes.
   */
  /**
   * How loud this layer is against the others, 0 to 2, 1 being as recorded.
   *
   * ⚠️ IT WAS 1.5 AND THAT WAS NOT ENOUGH TO CLOSE THE GAP. Held notes across the presets run
   * about 3x from quietest to loudest (see scripts/synth-levels.py), so a quiet layer under a
   * loud one could be pushed to the end of its travel and still sit under it — a fader that
   * cannot reach is a broken control whatever the presets do. The presets were evened up in
   * the same pass; this is the headroom for the part of the spread that is deliberate, like a
   * bass patch that is meant to sit below a bell.
   *
   * ⚠️ Undefined means 1, so nothing that already exists changes. It rides on the part's own bus
   * rather than scaling the notes, which means it applies to the tail of a note already sounding
   * when you move the slider — scaling at note-on would leave whatever is ringing at its old
   * level and only take effect on the next one.
   */
  gain?: number
  plan?: (number | null)[]
  /**
   * Which bars of the song this layer plays in — the arrangement.
   *
   * ⚠️ UNDEFINED MEANS EVERYWHERE, and that is what makes this additive rather than a rewrite.
   * Every take recorded before arrangement existed, and every one recorded without touching the
   * grid, has no mask and plays in every bar exactly as it always did. Structure is something you
   * opt into by turning a bar off, not something you have to set up before you can hear anything.
   *
   * One entry per bar of the SONG, not of the take. A one-bar drum loop in a sixteen-bar song has
   * sixteen entries, because the question the arrangement answers is "is the drum part playing
   * during bar 12", and the tiling underneath already knows how to repeat a short take to get
   * there.
   */
  play?: boolean[]
  /**
   * Who recorded it, when the room is sharing layers — absent means you did.
   *
   * ⚠️ PROVENANCE, NOT OWNERSHIP. It is here so a part can be labelled with a name, and so
   * that when somebody drops out of the call their bassline goes with them instead of looping
   * forever with nobody able to explain where it came from. It does not gate editing: the whole
   * point of sharing the arrangement is that it is one arrangement.
   *
   * ⚠️ NOT SAVED. packSong lists the fields it writes, so this does not reach a file — which
   * is right: a song you kept from a jam is yours, and re-opening it should not leave parts
   * belonging to somebody who is not in the room.
   */
  from?: string
  /**
   * True once every machine in the room has this layer and is playing it from its own clock.
   *
   * ⚠️ WHICH IS EXACTLY WHEN IT MUST STOP BEING BROADCAST. A jam streams your loops to the
   * room as notes (see setScheduleListener) because nobody else has the take. Once they do, doing
   * both means every note arrives twice — once played locally on time, once over the wire a
   * tenth of a second later, which is not a doubled note but a flam. So this is the flag the
   * scheduler checks, and it is the one place the two mechanisms are kept from overlapping.
   *
   * Also not saved, for the same reason as `from`: a layer loaded from a file is yours alone
   * again, and yours alone is exactly the state where broadcasting is correct.
   */
  shared?: boolean
  /**
   * The effect settings this take was played with.
   *
   * ⚠️ STORED ON THE LAYER, not read from the knobs at playback. The knobs are live, so a part
   * recorded with a long echo and a big room lost both the moment you turned them down to record
   * something dry over the top — the events never changed, but every layer in the stack was
   * played through whatever the sliders said at that instant. You could not build an arrangement,
   * because the last thing you touched rewrote everything under it.
   *
   * Captured at COMMIT rather than at the first note, so a sound you were still dialling in while
   * the count-in ran is stored as you finally left it rather than as you first tried it.
   */
  fx: Fx
  /**
   * The words this part sings: one line per bar of the SONG, `''` for a bar with none — see
   * songLyrics.ts. Absent on every part nobody has written on, which is nearly all of them.
   *
   * ⚠️ ON THE PART RATHER THAN BESIDE THE LAYERS, so the room's undo, the bench a reload puts
   * back, a kept song and the jam all carry it without learning anything new: each of them
   * already copies a part's fields. A field one of them forgot would be a delete — see the
   * round trip in songFile.test.ts, which fills this in.
   */
  lyrics?: string[]
  /**
   * How loud the words are sung, 0 to 2, 1 being as the voice comes — the lyrics row's own fader
   * (Evan, 21 Nov 2026: "easy volume for every part … the lyrics track"). Absent means 1.
   *
   * ⚠️ ON THE PART, BESIDE ITS WORDS, for the same reason the words are: the undo, the bench, a
   * kept song and the jam already copy a part's fields, so it travels without any of them learning
   * a thing. It moves with the words (moveLyrics), because it is how loud THEY are.
   */
  wordsGain?: number
}

type State = {
  playing: boolean
  recording: boolean
  /** true once armed but before the loop comes round to the top */
  waiting: boolean
  bpm: number
  bars: number
  metronome: boolean
  /** 0 = off, else the subdivision notes snap to: 4 = quarters, 8 = eighths, 16 = sixteenths */
  quantize: number
  layers: Layer[]
  /** 0–1 through the current loop, for a playhead */
  position: number
  /** beats left before a take begins, so the UI can count you in. 0 when not arming. */
  countIn: number
  /** the layer a take will REPLACE, if you armed onto one */
  replacing: string | null
  /**
   * The layer a capture or a finished take just produced.
   *
   * ⚠️ IT EXISTS SO THE ROOM CAN SHOW YOU THE NOTES. Reported from somebody else's first try:
   * they played something, recorded it, and could not get from "it is in there" to "I can change
   * it" — so they pressed ✎ New part, which is the one control that opens the editor, and it
   * opens it on an EMPTY layer. The thing they had just played was two inches away and the only
   * door to it was the layer's own name in the list below.
   *
   * A take finishes on the audio clock rather than on a click — `commitTake` runs from the
   * scheduler tick when the loop comes round — so there is nothing for a button handler to
   * return. This is the signal instead: it changes when a layer is made, and the room decides
   * what to do about it.
   */
  made: string | null
  /**
   * Recordings placed on the loop — see takes.ts.
   *
   * ⚠️ BESIDE THE LAYERS, NOT AMONG THEM, and that separation is the whole design. A Layer
   * is note events, and everything in this file that walks `layers` — quantise, transpose,
   * replay on another instrument, rescale on a tempo change — is meaningful only for notes. A
   * take is a sound; none of those operations mean anything to it, and putting it in the same
   * list would mean every one of them growing a branch that does nothing.
   */
  takes: SongTake[]
}

/**
 * A recording, placed.
 *
 * ⚠️ THE ID IS THE ONE IN IndexedDB and there is deliberately no audio here. The state
 * this module keeps is what goes in a song file; the bytes are somewhere a song file cannot
 * reach. See takes.ts for why, and for what that costs.
 */
export type SongTake = {
  id: string
  /** seconds into the loop where it starts */
  at: number
  muted?: boolean
  /** 0 to 2, 1 being as recorded — the same scale a layer's gain uses */
  gain?: number
  /**
   * What it is put through — see takeFx.
   *
   * ⚠️ PER TAKE, NOT PER BUS. Two recordings in one song are usually two different things
   * — a lead and a harmony, a voice and a room — and a single chain for all of them would
   * mean the harmony gets whatever the lead needed. The cost is a handful of native nodes each,
   * and the expensive two of those are unplugged unless they are turned up.
   */
  fx?: VoiceFx
  /** how it is cut up against the bar — see chop.ts */
  chop?: Chop
}

const BEATS_PER_BAR = 4
/**
 * How long a song may be.
 *
 * ⚠️ Raised from eight, because eight bars is a loop and a track is not. The scheduler already
 * tiles a short take across a long loop, so a one-bar drum pattern fills thirty-two bars without
 * anyone re-recording it — which means the only thing standing between a loop and an arrangement
 * was the ceiling and a way to say "not in this bar".
 */
const MAX_BARS = 32
/**
 * How far ahead notes are handed to the audio clock.
 *
 * ⚠️ Raised while jamming (see setLookahead). Alone at the keyboard, short is better: it is
 * how quickly muting a layer or moving a slider takes effect. In a jam every scheduled note is
 * also a message to everyone else, and a message that leaves 140ms before the note is due arrives
 * after it — the lookahead has to cover the trip or the far end is always late.
 */
let lookahead = 0.14
const LOOKAHEAD_SOLO = 0.14

/** Give the network room while jamming; back to snappy when alone. */
export function setLookahead(seconds: number) {
  lookahead = Math.max(LOOKAHEAD_SOLO, Math.min(1, seconds))
}
const TICK_MS = 25

/**
 * The tempo and length a song starts at, here and when ✚ New song starts one (instrument/newSong.ts).
 * Named, so the two can never disagree about what "a new song" is.
 */
export const FRESH_BPM = 96
export const FRESH_BARS = 2

let state: State = {
  playing: false,
  recording: false,
  made: null,
  waiting: false,
  bpm: FRESH_BPM,
  bars: FRESH_BARS,
  metronome: true,
  /**
   * ⚠️ OFF, AND IT USED TO BE EIGHTHS. The old default was argued for on the grounds that
   * nobody playing into a loop for fun wants their first take to expose how far off the beat they
   * were — which is true, and still the wrong default, because it moved every note somebody
   * played without them having asked or been told. A take that comes back subtly different from
   * what you played reads as the recorder being broken, not as a setting being on.
   *
   * Snapping is now something you turn on, and since it can also be applied to notes you have
   * ALREADY played (see SnapPicker's applyTo) nothing is lost by starting off: tidying a part
   * afterwards is a button, rather than a decision that had to be made before you played it.
   */
  quantize: 0,
  layers: [],
  position: 0,
  countIn: 0,
  replacing: null,
  takes: [],
}

/**
 * The decoded audio for each placed take, and the sources currently sounding.
 *
 * ⚠️ DECODED ONCE, HELD BY ID. decodeAudioData on a minute of opus is tens of
 * milliseconds; doing it per loop pass would be a stall every bar. The buffer is the only
 * thing in this module that is not part of the song, which is why it lives beside the state
 * rather than in it.
 *
 * ⚠️ AND EVERY SOURCE IS TRACKED, because a buffer that has been start()ed is out of
 * reach otherwise. A note has a note-off; a sample has only the node you kept, so stopping the
 * loop with an untracked source playing means a voice singing over a silent room until it
 * finishes. See hushTakes.
 */
const heard = new Map<string, AudioBuffer>()
/* one voice chain per placed take, living as long as the take is on the loop — see takeFx */
const chains = new Map<string, VoiceChain>()
/**
 * Each placed take's volume, as a node in front of its chain that lives as long as the chain does.
 *
 * ⚠️ A NODE THAT STAYS, NOT THE GAIN EACH PASS IS SCHEDULED WITH. A take is scheduled once a pass,
 * so a volume read when it is scheduled is heard from the next time round — a fader that answers
 * a pass late, which for a long take is no fader at all. This one is ramped where it stands, so
 * the take already singing gets quieter under your finger, the way a part's does.
 */
const levels = new Map<string, GainNode>()
/* named apart from `sounding`, which is the note voices — two different things being kept alive */
const playing = new Set<AudioBufferSourceNode>()
/* which take a sounding source belongs to, so one recording can be stopped without the rest */
const takeOfSource = new WeakMap<AudioBufferSourceNode, string>()

const listeners = new Set<() => void>()
let snapshot = state

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  snapshot = state
  for (const fn of listeners) fn()
}

/**
 * Changes nobody here made: a partner's edit arriving, the jam's own bookkeeping, a bench put back
 * on load.
 *
 * ⚠️ THE ROOM'S UNDO HISTORY LEAVES THESE OUT, and that is the whole of "own changes only in a
 * jam" (Evan, 9 Nov 2026). A history that recorded every change to the layer list would hand
 * Ctrl+Z somebody else's mute to take back, or the restore that put last night's work on the
 * bench — so anything that is not a person at this keyboard runs inside this, and history.ts
 * asks `changingFromElsewhere()` before writing a step.
 */
let elsewhere = 0
export function fromElsewhere<T>(fn: () => T): T {
  elsewhere++
  try {
    return fn()
  } finally {
    elsewhere--
  }
}
export const changingFromElsewhere = () => elsewhere > 0

export function subscribeLoop(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function loopState(): State {
  return snapshot
}

export const loopLength = () => (state.bars * BEATS_PER_BAR * 60) / state.bpm

let timer = 0
/** Where the current loop began, on the audio clock. */
let loopStart = 0
/** How far ahead we have already scheduled, as an absolute audio time. */
let scheduledTo = 0
/** nothing is scheduled from here on, when a recording asked for one pass — see endPassAt */
let lastAt: number | null = null
/**
 * The exact audio time a waiting take will begin at.
 *
 * ⚠️ THIS IS WHY ARMING USED TO DO NOTHING. The old check was `now >= loopStart`, and
 * loopStart is advanced to the current loop before that line runs — so it was always true and
 * recording began on the next 25ms tick rather than at the top of the loop. Arm halfway through
 * a bar and your take started halfway through a bar, every time, which is most of why the thing
 * was hard to play with. Remembering the boundary makes the wait real.
 */
let armAt: number | null = null

/** Events captured during the pass being recorded now. */
let takeEvents: LoopEvent[] = []
let takeInstrument: InstrumentId = 'keys'
/** Notes held in this pass and when each one sounds, on the audio clock, so an unmatched note-off
 *  cannot hang a layer forever and a note let go of before it sounded can be told apart. */
const heldInTake = new Map<number, number>()

/**
 * Voice ids the loop has started and not yet released, per layer.
 *
 * ⚠️ THIS IS WHAT FIXES NOTES THAT RANG FOREVER. A note-off only ever happened because the
 * scheduler came round to the event that carried it — so anything that stopped the scheduler
 * reaching it left the note sounding with nothing left in the world able to stop it. Every one of
 * these was reachable from the UI:
 *
 *   Stop            — the timer died mid-note; the note-off was still in the future.
 *   Mute a layer    — `if (layer.muted) continue` skips its note-OFFS as eagerly as its note-ons.
 *   Delete a layer  — the events holding the note-off went with it.
 *   Clear / Undo    — same, in bulk.
 *   Tempo or bars   — the grid moves under the scheduled note, and its note-off lands somewhere
 *                     the window never looks.
 *
 * Panic was the only cure, which is why it existed. Tracking the ids means each of those can
 * release exactly the notes it is responsible for instead — muting one layer must not cut off
 * another, which a global panic cannot help doing.
 */
const sounding = new Map<string, Set<string>>()

/**
 * Somebody who wants to know about every note the loop schedules, and when.
 *
 * Exists so the jam can send your loops to the room as NOTES rather than as audio down the call
 * — with the time they are due, so the far end schedules them rather than playing them on
 * arrival. The looper stays unaware of any of that: it announces, and something else decides
 * whether anyone is listening.
 */
export type ScheduledNote = {
  midi: number
  on: boolean
  inst: InstrumentId
  /** when it is due, on our audio clock */
  at: number
  /** which layer it belongs to, so the far end can keep the parts apart */
  part: string
  /**
   * ⚠️ The LAYER's effects, not the live knobs. Sending a snapshot of the sliders would
   * undo the whole point of storing effects on a take: everyone else would hear your bassline
   * through whatever you happened to be dialling in for the take you are playing now.
   */
  fx: Fx
}

let onSchedule: ((n: ScheduledNote) => void) | null = null

export function setScheduleListener(fn: ((n: ScheduledNote) => void) | null) {
  onSchedule = fn
}

function noteStarted(layerId: string, voice: string) {
  let set = sounding.get(layerId)
  if (!set) sounding.set(layerId, (set = new Set()))
  set.add(voice)
}

/**
 * Silence one layer now.
 *
 * Immediate rather than at the note's scheduled end: the caller is stopping, muting or deleting,
 * and every one of those means "now". A voice whose oscillator has not started yet is still worth
 * releasing — stopping it early is how it ends up making no sound at all rather than starting
 * after the layer it belongs to has gone.
 */
export function releaseLayer(layerId: string) {
  const set = sounding.get(layerId)
  if (!set) return
  for (const v of set) noteOff(v)
  sounding.delete(layerId)
}

/** Silence every layer, without touching whatever you are playing by hand. */
function releaseAllLayers() {
  for (const id of [...sounding.keys()]) releaseLayer(id)
}

/**
 * Let go of every note the loop is sounding, for a caller about to stop the clock answering.
 *
 * ⚠️ A SIXTH WAY TO STRAND A NOTE-OFF, AND IT BELONGS ON THE LIST ABOVE. Note-offs are scheduled
 * on the audio clock, but only for the notes inside the current look-ahead window — anything
 * whose off falls past `to` is left for the next tick. `tick` is a setInterval, so a blocking
 * modal stops it dead while the audio clock runs on, and every note waiting for its off in the
 * next window simply drones. Reported as "when saving a song the currently played notes hang",
 * from when Keep asked for the name with window.prompt. A song is named in the page now (NameRow).
 * Keeping one part as a loop and the room's yes-or-no questions still stop the thread.
 *
 * ⚠️ RELEASE RATHER THAN PAUSE, because the loop is not stopping. The next tick after the dialog
 * closes schedules the window it has landed in and the arrangement carries on; what this costs is
 * the tail of whatever was sounding, which is a clipped note against a note that never ends.
 */
export function hushScheduled() {
  releaseAllLayers()
}

/** A click that is heard but never seen or sent. */
function click(at: number, accent: boolean, countIn = false) {
  const c = sharedCtx()
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = 'square'
  // the count-in sits above the metronome so the two are never confused for each other
  o.frequency.value = countIn ? (accent ? 2300 : 1850) : accent ? 1600 : 1050
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(accent ? 0.16 : 0.09, at + 0.004)
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.045)
  /**
   * ⚠️ Straight to the speakers: NOT through the synth's chain, NOT to the analyser, and NOT to
   * the broadcast bus. A click is a tool for the person playing — reverbed, drawn as a flash on
   * the visualiser every beat, or piped to everyone in the call, it would be three kinds of
   * wrong. Your metronome is nobody else's business.
   */
  o.connect(g).connect(c.destination)
  o.start(at)
  o.stop(at + 0.06)
}

/** Schedule everything falling between two absolute times. */
function scheduleWindow(from: number, to: number) {
  const len = loopLength()
  const beat = 60 / state.bpm

  // walk each loop repetition that overlaps the window
  const firstRep = Math.floor((from - loopStart) / len)
  const lastRep = Math.floor((to - loopStart) / len)
  for (let rep = firstRep; rep <= lastRep; rep++) {
    // ⚠️ Nothing before the first pass. Starting with a count-in puts loopStart a bar in the
    // future, which makes rep -1 a real repetition as far as the arithmetic is concerned — and
    // its notes land inside the count-in. You would hear the loop during the bar that exists to
    // tell you the loop has not started.
    if (rep < 0) continue
    const base = loopStart + rep * len
    if (base + len < from) continue

    if (state.metronome) {
      for (let b = 0; b < state.bars * BEATS_PER_BAR; b++) {
        const at = base + b * beat
        if (at >= from && at < to) click(at, b % BEATS_PER_BAR === 0)
      }
    }

    /* one bar, used by both the takes below and the planned layers under them */
    const barLen = (60 / state.bpm) * BEATS_PER_BAR

    /**
     * ⚠️ A TAKE IS PLACED, NOT REPEATED. A note layer shorter than the loop repeats to
     * fill it, because that is what a looper pedal does with a part you played. A recording of
     * a voice is not a part in that sense — it is a thing that happens at a moment, and a
     * sung line looping four times inside one pass is not "make it longer", it is a stutter
     * nobody asked for. So it sounds once per pass, at `at`, and that is all.
     *
     * ⚠️ AND IT IS CUT AT THE BOUNDARY, the same rule a long note layer follows. A take
     * that runs past the end of the loop would otherwise still be singing underneath the next
     * pass of itself.
     */
    for (const take of state.takes) {
      if (take.muted) continue
      const buf = heard.get(take.id)
      if (!buf) continue
      const at = base + Math.max(0, take.at)
      if (at < from || at >= to) continue
      const ctx = sharedCtx()
      const src = ctx.createBufferSource()
      src.buffer = buf
      /* ⚠️ the takes' own bus, NOT makeGain — see takeBus for what that costs */
      /* this pass's own gain carries the chop's shape and nothing else: the take's volume is its
         level node, which outlives the pass (see `levels`) */
      const g = ctx.createGain()
      g.gain.value = 1
      src.connect(g)
      /* ⚠️ through its level and its own chain if it has them, and straight to the bus if not.
         Both outlive the source: they are per TAKE, and a new source is made every pass. */
      g.connect(levels.get(take.id) ?? chains.get(take.id)?.in ?? takeBus())
      /**
       * ⚠️ THE GAIN OUTLIVES THE SOURCE THAT MADE IT, and this cost an hour. `g` used to be
       * disconnected when the main source ended — which is correct right up until a stutter,
       * because a stutter DELIBERATELY cuts the main source early and then plays its repeats
       * through the same node. The node was therefore torn down at the exact moment the fill
       * began, and every repeat played perfectly into nothing. Measured: sound stopped at 1.98s
       * and never came back, while the repeats were scheduled and started on time.
       *
       * The same shape as the makeGain bug in takeBus, and just as quiet: everything downstream
       * of "is it connected" looks like working code.
       */
      let live = 1
      const done = () => {
        if (--live > 0) return
        try {
          g.disconnect()
        } catch {
          /* the context went away under it */
        }
      }
      src.onended = () => {
        playing.delete(src)
        done()
      }
      playing.add(src)
      takeOfSource.set(src, take.id)
      const room = base + len - at
      const ends = at + Math.min(buf.duration, room)

      /**
       * ⚠️ THE CHOP IS LOCKED TO THE BAR, NOT TO THE TAKE. That is the whole character of
       * the effect — a gate that lands on the eighth sounds deliberate, and the same gate
       * running from wherever the take happened to start is a wobble. So the envelope is laid
       * out from each BAR line and the take is simply what happens to be underneath it. See
       * chop.ts.
       */
      const chop = take.chop
      const stut = chop ? stutterAt(chop, barLen) : []
      let cutAt = ends
      if (chop && chop.shape !== 'off' && chop.amount > 0) {
        const pts = chopEnvelope(chop, barLen)
        if (pts.length) {
          /* ⚠️ an anchor first, or the first linearRamp has nothing to ramp FROM and the
             browser is entitled to start it at whatever the value happened to be */
          g.gain.setValueAtTime(1, at)
          for (let b = 0; b < state.bars; b++) {
            const barAt = base + b * barLen
            if (barAt + barLen < at || barAt > ends) continue
            for (const pt of pts) {
              const when = barAt + pt.t
              if (when < at + 1e-6 || when > ends) continue
              const v = pt.v
              if (pt.snap) g.gain.setValueAtTime(v, when)
              else g.gain.linearRampToValueAtTime(v, when)
            }
          }
        }
      }

      /**
       * ⚠️ A STUTTER IS EXTRA SOURCES, and the main one has to get out of the way. Playing
       * the repeats over the top of the take still running would be the fill AND the thing it
       * is supposed to be replacing, which is just a mess — so the take is cut where the fill
       * begins and the repeats carry the bar to its end.
       */
      for (let b = 0; chop && stut.length && b < state.bars; b++) {
        const barAt = base + b * barLen
        for (const rep of stut) {
          const when = barAt + rep.at
          const into = barAt + rep.from - at
          if (when < at || when >= ends || into < 0 || into >= buf.duration) continue
          if (when < cutAt) cutAt = when
          const echo = ctx.createBufferSource()
          echo.buffer = buf
          echo.connect(g)
          live++
          echo.onended = () => {
            playing.delete(echo)
            done()
          }
          playing.add(echo)
          takeOfSource.set(echo, take.id)
          echo.start(when, into, Math.min(rep.len, buf.duration - into))
        }
      }

      src.start(at)
      if (cutAt < ends) src.stop(cutAt)
      else if (buf.duration > room) src.stop(base + len)
    }

    for (const layer of state.layers) {
      if (layer.muted) continue
      /**
       * A take shorter than the loop REPEATS to fill it.
       *
       * Two bars laid down and then four asked for gives you the two bars twice, not two bars
       * and a silence — the thing a looper pedal does, and the thing "make it longer" means.
       * A take LONGER than the loop is cut short at the boundary: the events are still there, so
       * shrinking is a view rather than an edit and growing again brings the rest back.
       *
       * ⚠️ WHOLE REPETITIONS ONLY, and this was a note-that-rang-forever.
       *
       * The condition used to be `k * own < len`, which admits a final repetition that STARTS
       * inside the loop without finishing inside it — and the guard below then skipped everything
       * past the boundary, note-OFFS included. So a take of 1.2s in a 5s loop scheduled a fifth
       * pass at 4.8s, its note-ons at 4.9s were played, and their note-offs at 5.15s were dropped
       * on the floor. The note had nothing left in the world to end it, and every lap started
       * another copy on top. That is the sticking-and-layering that survived the quantise fix,
       * because it was never the same bug.
       *
       * Whole repetitions leave a sliver of silence when the loop is not an exact multiple of the
       * take, which is the correct answer: a partial pass is not something anybody asked to hear.
       */
      const own = Math.max(0.05, layer.len)
      const reps = Math.max(1, Math.floor(len / own + 1e-6))
      const end = base + len

      /**
       * ⚠️ A PLANNED LAYER IS SCHEDULED BY BAR, an unplanned one by repetition, and the two
       * are deliberately separate paths.
       *
       * Repetition tiling repeats a take by its OWN length, which is whatever was played and need
       * not be a whole number of bars. A plan is a list of bars. Making the planned case a
       * special case of the tiled one would mean reinterpreting every take that predates plans as
       * a whole number of bars, quietly changing music nobody edited. Two paths, and a take only
       * moves to the second one when somebody arranges it.
       */
      if (layer.plan) {
        /* ⚠️ the SAME call the track view draws from — see arrange.ts. These two numbers used to
           be worked out separately, and when they disagreed the picture showed a bar playing
           that the scheduler was skipping. */
        const takeBars = partsIn(own, state.bpm, BEATS_PER_BAR)
        /**
         * ⚠️ WHICH BAR AN EVENT BELONGS TO IS THE BAR ITS NOTE STARTED IN, not the bar the
         * event itself falls in — and getting that wrong is why arranged takes held notes for
         * ever.
         *
         * The filter here used to be `eBar !== src` for every event alike. Any note sustaining
         * across a bar line had its note-ON placed (it is in the bar) and its note-OFF silently
         * dropped (it is in the next one), so the voice started and nothing ever ended it. It
         * showed up worst on the cello, which is exactly the patch you play long notes on — the
         * bug was not in the patch, it just needed slow music to become obvious.
         *
         * The tiled path immediately below already knew this: "Note-offs are exempt: a note that
         * legitimately started must always be allowed to end... Silencing the release rather than
         * the attack is how a note rings forever." The planned path never learned it.
         *
         * Walked once per layer rather than once per bar, and the offset is measured from the
         * OWNER's bar, so a note keeps the length it was played at instead of being folded back
         * to the start of the slot.
         */
        const ownerBar: number[] = new Array(layer.events.length)
        const openAt = new Map<number, number>()
        for (let i = 0; i < layer.events.length; i++) {
          const e = layer.events[i]
          const eBar = Math.floor(e.t / barLen + 1e-6)
          if (e.on) {
            openAt.set(e.midi, eBar)
            ownerBar[i] = eBar
          } else {
            /* an off with no on before it is malformed data, not a sustained note — treat it as
               belonging where it sits so it is still placed rather than dropped */
            ownerBar[i] = openAt.get(e.midi) ?? eBar
            openAt.delete(e.midi)
          }
        }
        for (let b = 0; b < state.bars; b++) {
          const src = partAt(layer.plan, b, takeBars)
          if (src == null) continue
          const slot = base + b * barLen
          if (slot > to || slot + barLen < from) continue
          for (let i = 0; i < layer.events.length; i++) {
            const e = layer.events[i]
            if (ownerBar[i] !== src) continue
            let at = slot + (e.t - ownerBar[i] * barLen)
            /* same asymmetry as the tiled path: a note-on past the end simply does not play, but
               a note-off must always be allowed to land or its voice rings for ever */
            if (at >= end) {
              if (e.on) continue
              at = Math.max(from, end - 0.005)
            }
            if (at < from || at >= to) continue
            const id = `L${layer.id}:${Math.round(slot * 1000)}:${e.midi}`
            if (e.on) {
              noteOn(id, layer.instrument, e.midi, at, {
                key: `L${layer.id}`,
                fx: layer.fx,
                gain: layer.gain,
              })
              noteStarted(layer.id, id)
            } else {
              noteOff(id, at)
              sounding.get(layer.id)?.delete(id)
            }
            // ⚠️ not once the room has the take itself — see Layer.shared
            if (!layer.shared)
              onSchedule?.({
                midi: e.midi,
                on: e.on,
                inst: layer.instrument,
                at,
                part: `L${layer.id}`,
                fx: layer.fx,
              })
          }
        }
        continue
      }
      for (let k = 0; k < reps; k++) {
        const sub = base + k * own
        /**
         * ⚠️ Skip a whole repetition that cannot touch this window.
         *
         * Cheap before, load-bearing now. A one-bar take in a thirty-two bar song is thirty-two
         * repetitions, and the window only ever covers a fraction of a second of them — without
         * this, every layer walked every note of every repetition forty times a second to
         * discard almost all of it. One comparison per repetition instead.
         */
        if (sub > to || sub + own < from) continue
        for (const e of layer.events) {
          let at = sub + e.t
          /**
           * The arrangement: silence in a bar this layer is not part of.
           *
           * ⚠️ Checked on the NOTE's bar rather than the repetition's, so a note that starts
           * near the end of one bar belongs to the bar it starts in. Deciding per repetition
           * would let a take that straddles a boundary sound in a bar you had switched off.
           *
           * Note-offs are exempt: a note that legitimately started must always be allowed to
           * end, even if it runs into a bar the layer is muted for. Silencing the release rather
           * than the attack is how a note rings forever.
           */
          if (e.on && layer.play) {
            const bar = Math.floor((at - base) / barLen)
            if (bar >= 0 && bar < layer.play.length && !layer.play[bar]) continue
          }
          /**
           * ⚠️ A note-off past the boundary is CLAMPED, never skipped.
           *
           * Skipping a note-on is fine — a note that cannot start inside the loop simply does not
           * play. Skipping a note-OFF is not symmetrical at all: its note-on may already have
           * been scheduled, and dropping the only thing that would have ended it is precisely how
           * a voice ends up ringing until Panic. This can still be reached with a take longer
           * than the loop, where k=0 alone runs past the end. Ending it at the boundary is both
           * safe and what the truncation already implies.
           */
          if (at >= end) {
            if (e.on) continue
            at = Math.max(from, end - 0.005)
          }
          if (at < from || at >= to) continue
          /**
           * ⚠️ IDENTIFIED BY THE REPETITION'S ABSOLUTE START TIME, never by its index.
           *
           * The id has to distinguish one pass through a take from the next — without that, a
           * note still sounding when the loop comes round is silenced by its own next note-on,
           * and a tiled take's second pass silences the first's held notes. It used to do that
           * with `rep` and `k`, which are counted from loopStart.
           *
           * But tick() advances loopStart by a whole loop every time a pass completes, and the
           * numbering moves with it. So a note-on scheduled just before a boundary as rep=1 had
           * its note-off computed after loopStart had moved, as rep=0 — a DIFFERENT id. noteOff
           * looked up an id nothing was stored under, found nothing, and returned. The voice was
           * never stopped and never removed: it rang until Panic, while the note-on and note-off
           * counts stayed perfectly balanced, which is what made it look like a scheduling
           * problem rather than a naming one.
           *
           * It bit notes at the START of a take because that is exactly where a note-on falls in
           * the lookahead of the pass before the boundary and its note-off falls after it.
           *
           * `sub` is an absolute time on the audio clock. Renumbering cannot move it: when
           * loopStart gains a loop and rep loses one, base is arithmetically identical. Rounded to
           * the millisecond, which is coarser than any float drift and finer than any two
           * repetitions.
           */
          const id = `L${layer.id}:${Math.round(sub * 1000)}:${e.midi}`
          // the layer is its own part, so its echo and reverb are its own too — see Layer.fx
          if (e.on) {
            noteOn(id, layer.instrument, e.midi, at, {
              key: `L${layer.id}`,
              fx: layer.fx,
              gain: layer.gain,
            })
            noteStarted(layer.id, id)
          } else {
            noteOff(id, at)
            sounding.get(layer.id)?.delete(id)
          }
          // ⚠️ not once the room has the take itself — see Layer.shared
          if (!layer.shared)
            onSchedule?.({
              midi: e.midi,
              on: e.on,
              inst: layer.instrument,
              at,
              part: `L${layer.id}`,
              fx: layer.fx,
            })
        }
      }
    }
  }

  /**
   * The count-in: the bar leading into a take, clicked whether or not the metronome is on.
   *
   * ⚠️ Independent of the metronome switch on purpose. Somebody who plays with the click off
   * still needs to know when recording starts, and "it began somewhere in the last two seconds"
   * is not something you can play to. This is the one case where the site makes a noise you did
   * not ask for, and it earns it.
   *
   * ⚠️ Outside the repetition loop, because the count-in happens ONCE at a known absolute
   * time — scheduling it per repetition would stack four identical clicks on the same instant
   * whenever the window spanned a loop boundary.
   */
  if (armAt != null) {
    for (let b = 1; b <= BEATS_PER_BAR; b++) {
      const at = armAt - b * beat
      if (at >= from && at < to) click(at, b === BEATS_PER_BAR, true)
    }
  }
}

function tick() {
  const c = sharedCtx()
  const now = c.currentTime
  const len = loopLength()

  // a pass just completed while armed: commit it and keep going
  if (state.recording && now - loopStart >= len) {
    commitTake()
  }
  while (now - loopStart >= len) loopStart += len

  if (state.waiting && armAt != null) {
    if (now >= armAt) {
      armAt = null
      set({ waiting: false, recording: true, countIn: 0 })
      takeEvents = []
      heldInTake.clear()
    } else {
      // how many beats are left before it starts, for the countdown on screen
      const beat = 60 / state.bpm
      const left = Math.max(1, Math.ceil((armAt - now) / beat))
      if (left !== state.countIn) set({ countIn: left })
    }
  }

  const target = Math.min(now + lookahead, lastAt ?? Infinity)
  if (scheduledTo < now) scheduledTo = now
  if (target > scheduledTo) {
    scheduleWindow(scheduledTo, target)
    scheduledTo = target
  }
  // clamped at 0: during a count-in `now` is before the loop's first beat, and a playhead
  // running backwards off the left of the bar is not a useful picture of "about to start"
  set({ position: Math.max(0, (now - loopStart) / len) })
}

/**
 * Start the transport.
 *
 * `leadIn` pushes the first bar into the future without delaying the scheduler, which is what
 * makes a count-in possible: the clicks live BEFORE the loop's first beat, so there has to be
 * room before it for them to happen in.
 */
export function startLoop(leadIn = 0) {
  if (state.playing) return
  lastAt = null
  resumeAudio()
  const c = sharedCtx()
  loopStart = c.currentTime + 0.08 + Math.max(0, leadIn)
  // ⚠️ from NOW, not from loopStart. The count-in sits in the gap between the two, and a
  // scheduler that only looked forward from the loop's first beat would never see it.
  scheduledTo = c.currentTime
  set({ playing: true })
  timer = window.setInterval(tick, TICK_MS)
}

/**
 * Jump the playhead to a point in the loop.
 *
 * ⚠️ MOVES THE ORIGIN, it does not move a cursor. The loop has no playhead variable to set — the
 * position is derived from `currentTime - loopStart` — so "go to 1.5s in" is "pretend the pass
 * began 1.5s ago". That sounds like a trick and is actually the honest description: the origin IS
 * where the bar line is, which is why this is the same operation the shared metronome sends.
 *
 * ⚠️ Held notes are released FIRST. Skipping over a note-off leaves the voice that its note-on
 * started with nothing to stop it, and it rings until Panic — the classic stuck note, arrived at
 * by the one gesture guaranteed to skip events.
 *
 * scheduledTo is wound back to now, or the scheduler would believe it had already covered the
 * stretch you just jumped into and would play nothing until it caught up.
 *
 * Nothing here knows about the network. transport.ts already broadcasts on any origin change
 * while playing, so a seek reaches the room the same way a tempo change does, under the same
 * last-change-wins rule — which is what you want, because a loop with two different origins is
 * not one loop.
 */
/**
 * Make the pass that is playing the last: nothing is scheduled from `t` on, for a recording of the
 * song (⬇ Stems, ⬇ Export song). Cleared by stopLoop and startLoop.
 *
 * ⚠️ STOPPING AT THE END IS TOO LATE (found 16 Nov 2026, measured). The scheduler works 140ms
 * ahead, so by the song's last beat the next pass's first is already on the audio clock, and a
 * drum hit once scheduled plays whatever is released: an export's ring-out opened on a full-level
 * kick, and every stem ended on the first 40ms of the next pass. Not scheduling it is the only
 * cut that leaves the song's own ending alone.
 */
export function endPassAt(t: number | null) {
  lastAt = t
}

export function seekTo(t: number) {
  if (!state.playing) return
  const c = sharedCtx()
  const len = loopLength()
  if (!(len > 0)) return
  const into = ((t % len) + len) % len
  releaseAllLayers()
  loopStart = c.currentTime - into
  scheduledTo = c.currentTime
  // let anything watching the transport see that the origin moved
  set({})
}

export function stopLoop() {
  if (timer) clearInterval(timer)
  timer = 0
  lastAt = null
  // ⚠️ before commitTake, not after: a take being committed can add a layer, and releasing
  // afterwards would then chase notes that were never started
  releaseAllLayers()
  hushTakes()
  if (state.recording) commitTake()
  armAt = null
  set({
    playing: false,
    recording: false,
    waiting: false,
    position: 0,
    countIn: 0,
    replacing: null,
  })
}

/**
 * Arm recording. The take begins at the TOP of the loop, not the instant you press the button.
 *
 * Anything else is unusable: you would have to hit record exactly on the downbeat while also
 * playing, and every take would start a fraction late. Arming and waiting is what every looper
 * does, and it is why the button says "armed" until the loop comes round.
 */
/**
 * Keep the thing you just played, without having been recording.
 *
 * ⚠️ There is no recording step. Every note has been going into a ring buffer since the page
 * loaded (see capture.ts), so this reads history rather than capturing anything — which is the
 * entire point. A record button asks you to decide before you play, and deciding is what stops
 * people playing well; this asks afterwards, when you already know whether it was any good.
 *
 * Two cases, and they want different things:
 *
 * RUNNING — there is already a grid, so the last loop's worth of playing is folded onto it by
 * the same modulo the live recorder uses. A phrase played across the loop boundary lands where it
 * belongs in the cycle rather than being cut in half, because the cycle is what it was played
 * against.
 *
 * STOPPED — there is no grid, so one is inferred from the playing itself and the phrase starts at
 * bar one. ⚠️ The tempo is only ADOPTED WHEN THERE ARE NO LAYERS YET. Detection is good but not
 * certain, and quietly re-timing an arrangement somebody has already built on the strength of a
 * guess is not a trade worth making — with layers present, capture uses the tempo you set and
 * leaves the guess alone.
 */
export function captureLast(): {
  ok: boolean
  notes: number
  bpm: number
  tempoSet: boolean
  /** the layer it made, so the room can open its notes — see State.made */
  id?: string
} {
  const c = sharedCtx()
  const now = c.currentTime
  const last = lastPlayedAt()
  const fail = { ok: false, notes: 0, bpm: state.bpm, tempoSet: false }
  // nothing played, or nothing played recently enough that "the last bit" means anything
  if (last == null || now - last > 30) return fail

  let bpm = state.bpm
  let tempoSet = false
  let len: number
  let from: number
  let to: number
  let phase: number

  if (state.playing) {
    /**
     * ⚠️ A BAR ENDING AT THE LAST NOTE, not at the moment you pressed the button.
     *
     * A rolling window loses the downbeat, every single time, and reported exactly that way:
     * "capture always misses the first note of the bar". Play a phrase from the top of a bar, let
     * it come round, reach for the button — by the time you press it the window [now - len, now]
     * has already slid past where the phrase started, so the first note falls out of the back of
     * it while everything after survives. The gap is your reaction time, which is never zero, so
     * the note is never there.
     *
     * So the bar is measured back from the LAST NOTE rather than from the button. Same length,
     * same loop alignment — `phase` is still loopStart, so everything lands where it was played
     * against the grid — but the gap between finishing and pressing no longer eats the front of
     * the phrase. Reaching for the button slowly costs nothing now, which is the point: you press
     * it because you liked what you heard, and that decision is always made afterwards.
     *
     * ⚠️ `to` stays at NOW rather than at the last note, or every note still held when you
     * stopped would be cut to zero length and filtered out as a stray. Nothing is double-counted
     * by reaching forward: `last` is the last note-ON, so everything after it is a release.
     */
    len = loopLength()
    from = last - len
    to = now
    phase = loopStart
  } else {
    const onsets = playedBetween(last - 25, now)
      .filter((e) => e.on)
      .map((e) => e.t)
    const guess = state.layers.length ? null : detectTempo(onsets)
    if (guess) {
      bpm = guess
      tempoSet = true
    }
    len = (state.bars * BEATS_PER_BAR * 60) / bpm
    // start the take at the first note of the phrase, not at an arbitrary moment `len` ago —
    // otherwise a four-bar capture of a two-bar idea begins with two bars of silence
    const winStart = last - len
    const inWindow = onsets.filter((t) => t >= winStart)
    phase = inWindow.length ? inWindow[0] : winStart
    from = phase
    to = phase + len
  }

  /**
   * Pair the note-ons with their note-offs in ABSOLUTE time, before any wrapping.
   *
   * ⚠️ Order matters here and getting it wrong is how you make a note that never stops. Wrap
   * first and a note held across the loop boundary becomes an off at 0.1 and an on at 0.9 — sorted
   * by time, the off comes first, the on has nothing after it, and the note rings forever. Pairing
   * while the times are still absolute keeps each note whole; the wrap then moves a note rather
   * than splitting one.
   */
  const played = playedBetween(from - 0.001, to + 0.001)
  const open = new Map<number, number>()
  const notes: Array<{ midi: number; t: number; dur: number }> = []
  let inst: InstrumentId = 'keys'
  for (const e of played) {
    inst = e.inst
    const prev = open.get(e.midi)
    if (prev !== undefined) notes.push({ midi: e.midi, t: prev, dur: e.t - prev })
    if (e.on) open.set(e.midi, e.t)
    else open.delete(e.midi)
  }
  // still held when the window closes: end them at the window's end, as commitTake does
  for (const [midi, t] of open) notes.push({ midi, t, dur: to - t })

  const wrap = (t: number) => (state.playing ? (((t - phase) % len) + len) % len : t - phase)
  const placed = notes
    .filter((n) => n.dur > 0.02)
    .map((n) => ({ midi: n.midi, t: wrap(n.t), dur: n.dur }))
    .filter((n) => n.t >= 0 && n.t < len)

  // toEvents does the boundary trimming and the same-pitch overlap rule — the same code the note
  // editor writes through, so a captured take cannot be shaped differently from an edited one
  const events = quantise(toEvents(placed, len), len, state.quantize)
  if (!events.some((e) => e.on)) return fail

  const layer: Layer = {
    id: String(Date.now()),
    instrument: inst,
    events,
    muted: false,
    fx: fxSnapshot(),
    len,
  }
  if (tempoSet || bpm !== state.bpm) set({ bpm })
  set({ layers: [...state.layers, layer], made: layer.id })
  if (!state.playing) startLoop()
  return { ok: true, notes: placed.length, bpm, tempoSet, id: layer.id }
}

export function armRecord(replaceId?: string) {
  /**
   * ⚠️ Pressing record from STOPPED counts you in first.
   *
   * It used to start the loop 80ms away and arm onto that, so every count-in click — they sit at
   * armAt minus one, two, three, four beats — was already in the past by the time it was
   * scheduled, and none of them was ever heard. Recording simply began, instantly, from silence,
   * with nothing to play to. A bar of lead-in puts those four clicks back in the future where
   * they can be sounded, which is the entire point of a count-in.
   *
   * When the loop is ALREADY running there is no lead-in: the next boundary is coming anyway and
   * the clicks before it are already scheduled.
   */
  const beat = 60 / state.bpm
  if (!state.playing) startLoop(BEATS_PER_BAR * beat)
  const c = sharedCtx()
  const len = loopLength()
  // the next top: the start itself when it has not happened yet, otherwise one boundary on
  armAt = c.currentTime < loopStart ? loopStart : loopStart + len
  set({ waiting: true, replacing: replaceId ?? null })
}

export function cancelRecord() {
  armAt = null
  set({ waiting: false, recording: false, countIn: 0, replacing: null })
  takeEvents = []
  heldInTake.clear()
}

/** Called by the keyboard for every note played, recorded or not. */
/**
 * @param when the audio-clock time the note actually sounds at, when that is not now.
 *
 * ⚠️ ADDED FOR THE STRUM, AND IT IS THE DIFFERENCE BETWEEN A FEATURE AND AN ILLUSION. A rolled
 * chord hands each note its own `when` to `noteOn`, so the notes genuinely arrive 22ms apart —
 * but this function stamped every one of them with `currentTime`, which is the instant the KEY
 * went down. The roll would have been audible live and recorded as a block chord, so playing a
 * take back would quietly undo it and the setting would look broken in exactly the place
 * somebody went to hear it again.
 *
 * Optional, and every existing caller passes three arguments and behaves as it always did.
 */
export function capture(midi: number, on: boolean, instrument: InstrumentId, when?: number) {
  if (!state.recording) return
  const c = sharedCtx()
  const len = loopLength()
  let t = ((when ?? c.currentTime) - loopStart) % len
  if (t < 0) t += len
  takeInstrument = instrument
  const sounds = when ?? c.currentTime
  if (on) {
    heldInTake.set(midi, sounds)
  } else {
    /**
     * ⚠️ A NOTE LET GO OF BEFORE ITS TURN CAME WAS NEVER HEARD, SO IT IS NOT IN THE TAKE. A rolled
     * chord's later notes are due up to a third of a second after the press, and a quick tap is
     * over sooner than that. The synth keeps such a note silent, but its end was written down
     * ahead of its beginning, so the take read a beginning with no end and rang it to the last bar
     * (22 Dec 2026).
     */
    const due = heldInTake.get(midi)
    heldInTake.delete(midi)
    if (due !== undefined && sounds <= due) {
      let i = takeEvents.length - 1
      while (i >= 0 && !(takeEvents[i].midi === midi && takeEvents[i].on)) i--
      if (i >= 0) takeEvents.splice(i, 1)
      return
    }
  }
  takeEvents.push({ t, midi, on })
}

/**
 * Snap a take to the grid.
 *
 * ⚠️ Note-ONS are snapped and their matching note-off is moved BY THE SAME AMOUNT, rather
 * than snapping both independently. Snapping each end separately quietly rewrites how long every
 * note is — short notes collapse to zero length and vanish, long ones grow — so a quantised take
 * would not just be tidier than what you played, it would be a different part. Moving the pair
 * together fixes the timing and leaves the performance alone.
 */
function quantise(events: LoopEvent[], len: number, q: number): LoopEvent[] {
  /**
   * ⚠️ SNAP OFF STILL NORMALISES. It used to return the take untouched, and that was a stuck
   * note nobody could see coming.
   *
   * commitTake closes anything still held at `len - 0.02`. Strike a note in the last fraction of
   * a pass and capture() records the note-on at, say, 1.999 — so the closer's note-off at 1.980
   * sorts BEFORE the note-on it belongs to. The scheduler then starts that note every lap with
   * nothing left to end it. With snapping on the take went through the converter and the problem
   * could not survive; with snapping off it went straight into the layer.
   *
   * So the early return keeps only the SNAP, and hands the events through the converter either
   * way. Turning a musical preference off should not change whether the data is well formed.
   */
  if (!q) return toEvents(toNotes(events, len), len)
  const grid = (60 / state.bpm) * (4 / q)
  /**
   * ⚠️ DONE IN NOTES, NOT IN EVENTS — and the event version had a bug that made notes ring
   * forever, stacking another copy on every repetition until Panic.
   *
   * It snapped each note-on with `(Math.round(t / grid) * grid) % len`. For a note near the end of
   * the take that rounds UP to len, and the modulo then wraps it to ZERO — the note-on jumps to
   * the top of the loop while its note-off, moved by the same (now hugely negative) delta, gets
   * clamped to 0 as well. A note-on and a note-off at the same instant sort unstably, so half the
   * time the off came first, the on had nothing after it, and the voice was never released. Every
   * lap added another.
   *
   * Snapping the note's START and carrying its LENGTH along cannot express that state at all: a
   * note is a start and a duration, so there is no way to produce an on without an off. toEvents
   * then applies the boundary rule and the same-pitch overlap rule — the same code the editor
   * writes through, so a quantised take and an edited one are shaped by one set of rules.
   *
   * Clamped rather than wrapped, too. A note at the very end belongs at the end; wrapping it to
   * the start moves it somewhere the player did not play it.
   */
  const notes = toNotes(events, len).map((n) => ({
    ...n,
    t: Math.max(0, Math.min(len, Math.round(n.t / grid) * grid)),
  }))
  return toEvents(notes, len)
}

function commitTake() {
  const len = loopLength()
  /**
   * ⚠️ Close anything still held.
   *
   * A note held across the end of the pass has a note-on and no note-off, and a layer like that
   * plays a note that never stops — on every repetition, forever, until Panic. Ending it a hair
   * before the loop boundary is both correct and what the player actually did: they were still
   * holding it when the loop came round.
   */
  for (const [midi] of heldInTake) {
    takeEvents.push({ t: Math.max(0, len - 0.02), midi, on: false })
  }
  heldInTake.clear()
  const events = quantise(
    takeEvents.sort((a, b) => a.t - b.t),
    len,
    state.quantize,
  )
  takeEvents = []
  const target = state.replacing
  if (!events.some((e) => e.on)) {
    // an empty pass is not a layer — it is somebody who armed by accident. Note that this also
    // means re-recording and playing nothing LEAVES the old take alone rather than wiping it.
    set({ recording: false, replacing: null })
    return
  }
  if (target) {
    // replace in place, keeping the layer's position in the stack so the list does not reorder
    // under the hand that just recorded it
    set({
      recording: false,
      replacing: null,
      layers: state.layers.map((l) =>
        l.id === target
          ? { ...l, instrument: takeInstrument, events, muted: false, fx: fxSnapshot(), len }
          : l,
      ),
    })
    return
  }
  const id = String(Date.now())
  set({
    recording: false,
    replacing: null,
    /* ⚠️ so the room can offer you the notes you just played — see State.made */
    made: id,
    layers: [
      ...state.layers,
      {
        id,
        instrument: takeInstrument,
        events,
        muted: false,
        fx: fxSnapshot(),
        len,
      },
    ],
  })
}

export function toggleMute(id: string) {
  // muting has to cut what that layer is holding; the scheduler will never reach those note-offs
  releaseLayer(id)
  set({ layers: state.layers.map((l) => (l.id === id ? { ...l, muted: !l.muted } : l)) })
}

export function removeLayer(id: string) {
  releaseLayer(id)
  set({ layers: state.layers.filter((l) => l.id !== id) })
}

export function clearLayers() {
  releaseAllLayers()
  set({ layers: [] })
}

/**
 * Move the whole arrangement to a new tempo.
 *
 * ⚠️ Event times are scaled with it. They are stored in seconds, so leaving them alone would
 * mean a take recorded at 90bpm keeps its old spacing while the bar lines move — the part drifts
 * off the grid and then gets cut off by the end of a loop that is now shorter than it is. Scaling
 * both the events and each take's own length by the same ratio keeps every note exactly where it
 * was musically, which is the only reading of a tempo change that makes sense.
 */
export function setBpm(bpm: number) {
  const next = Math.max(40, Math.min(200, Math.round(bpm)))
  if (next === state.bpm) return
  const ratio = state.bpm / next
  restart()
  set({
    bpm: next,
    layers: state.layers.map((l) => ({
      ...l,
      len: l.len * ratio,
      events: l.events.map((e) => ({ ...e, t: e.t * ratio })),
    })),
  })
}

export function setBars(bars: number) {
  const next = Math.max(1, Math.min(MAX_BARS, Math.round(bars)))
  if (next === state.bars) return
  /**
   * Layers are NOT touched: a take keeps its own length and the scheduler tiles it into whatever
   * the loop is now. That is what makes going 2 -> 4 fill the new bars and 4 -> 2 reversible.
   *
   * ⚠️ EXCEPT FOR AN ARRANGED LAYER, WHICH THIS USED TO CLAIM WITHOUT THE EXCEPTION. "Fill the
   * new bars" is true down the tiling path and down the `play` mask — an absent mask entry
   * PLAYS, which is the rule `pb` exists to preserve in songFile.ts. It is false down `plan`: an
   * absent plan entry is SILENCE, because a mask is a set of exceptions and an order is not.
   * Measured in the room, a two-bar progression arranged and then grown reads "Bar 3: silent"
   * onwards while an untouched layer tiles across the lot.
   *
   * ⚠️ SO GROWING CARRIES THE ARRANGEMENT INTO THE NEW BARS — Evan's call, 9 Nov 2026, after this
   * sat documented as a question. The new bars repeat what the song played, the way tiling does;
   * nothing already in a plan is rewritten, so shrinking and growing back still gives the same
   * song. See `growPlan`. A legacy `play` mask needs nothing: its absent entries already play.
   *
   * ⚠️ AND A FILL STILL ON THE LAST BAR MOVES RATHER THAN REPEATS. Its button is named for where
   * it plays — "On the last bar" — so it follows the last bar, shrinking included (`followLastBar`,
   * asked first). A fill dragged elsewhere is an arrangement like any other and repeats with it.
   *
   * ⚠️ IN A JAM THIS REACHES A PARTNER'S LAYERS TOO, the way the fill's move always has: every
   * layer here is grown, a borrowed one included, and an edit to a borrowed layer goes home to its
   * author. `setTransport` deliberately grows nothing — the bars come from somebody whose own
   * `setBars` has already carried the plans, and growing them a second time on arrival would be
   * two machines editing one layer.
   */
  const from = state.bars
  restart()
  set({
    bars: next,
    layers: state.layers.map((l) => {
      const plan =
        (fillPatternOf(l) !== null ? followLastBar(l.plan, next) : null) ??
        growPlan(l.plan, from, next)
      return plan ? { ...l, plan } : l
    }),
  })
}

/**
 * Take the loop back to the top after a structural change.
 *
 * Changing the tempo or the bar count moves every bar line, so notes already scheduled against
 * the old grid land in places the new one never looks — which is one of the ways a note used to
 * get stuck. Releasing and restarting from the top is both the safe answer and the legible one:
 * you changed the shape of the loop, so the loop starts again.
 */
/**
 * Stop every take that is sounding or scheduled.
 *
 * ⚠️ SCHEDULED COUNTS. A source start()ed for a moment in the future is already committed
 * to the audio clock — stopping the transport does not un-schedule it, so without this a take
 * scheduled a fraction of a second ahead sings once into a room that has been stopped.
 */
function hushTakes() {
  for (const src of playing) {
    try {
      src.stop()
    } catch {
      /* already finished, or never started */
    }
  }
  playing.clear()
}

/** Stop one take where it is sounding or scheduled, and leave the others singing. */
function hushTake(id: string) {
  for (const src of playing) {
    if (takeOfSource.get(src) !== id) continue
    try {
      src.stop()
    } catch {
      /* already finished, or never started */
    }
    playing.delete(src)
  }
}

function restart() {
  releaseAllLayers()
  hushTakes()
  if (!state.playing) return
  const c = sharedCtx()
  loopStart = c.currentTime
  scheduledTo = c.currentTime
}

/**
 * Where the current loop began, on the audio clock.
 *
 * Exposed so a jam can share it. The metronome is a click at loopStart + n beats and nothing
 * else, so two people agreeing on this number and on the tempo is the whole of "our metronomes
 * are together" — there is nothing else to synchronise.
 */
export function loopOrigin(): number {
  return loopStart
}

/**
 * Adopt somebody else's transport.
 *
 * ⚠️ `origin` is in OUR audio clock already — the caller has converted it (see party/clock).
 * Doing the conversion here would put a network concern inside the sequencer, and the sequencer
 * has no idea other machines exist.
 *
 * Layers are left alone. Following someone's tempo must not rewrite the takes you have recorded,
 * which is exactly what setBpm does and why this is not simply setBpm plus a nudge.
 */
export function setTransport(t: { bpm: number; bars: number; playing: boolean; origin: number }) {
  /* somebody else's transport — see fromElsewhere */
  fromElsewhere(() => adoptTransport(t))
}
function adoptTransport(t: { bpm: number; bars: number; playing: boolean; origin: number }) {
  const bpm = Math.max(40, Math.min(200, Math.round(t.bpm)))
  /* ⚠️ MAX_BARS, NOT 8 — the same ceiling setBars has. This was the last 8 left from before
     MAX_BARS went to 32, and it was a jam-only one: a partner's 16-bar loop played as 8 here, and
     the next tempo change made on THIS machine sent `bars: 8` home and halved theirs. Found
     checking the jam's full range (Evan's call, 9 Nov 2026); setTransport.test.ts pins it. */
  const bars = Math.max(1, Math.min(MAX_BARS, Math.round(t.bars)))
  if (!t.playing) {
    if (state.playing) stopLoop()
    if (bpm !== state.bpm || bars !== state.bars) set({ bpm, bars })
    return
  }
  releaseAllLayers()
  loopStart = t.origin
  const c = sharedCtx()
  scheduledTo = Math.max(c.currentTime, t.origin)
  // wind an origin that is already in the past forward to the pass we are actually in, so the
  // playhead and the metronome describe now rather than a bar that finished minutes ago
  const len = (bars * BEATS_PER_BAR * 60) / bpm
  while (c.currentTime - loopStart >= len) loopStart += len
  if (!state.playing) {
    if (timer) clearInterval(timer)
    timer = window.setInterval(tick, TICK_MS)
  }
  set({ bpm, bars, playing: true })
}

export function setMetronome(on: boolean) {
  set({ metronome: on })
}

export function setQuantize(q: number) {
  set({ quantize: q })
}

/**
 * Re-voice a take without replaying it.
 *
 * The cheapest fix of all: the notes are right, the sound is not. Storing notes rather than audio
 * is what makes this a one-line change instead of a re-recording.
 */
/**
 * Give a layer the sound the knobs are currently making.
 *
 * The escape hatch for the rule above: settings stick to the take, which is right almost always
 * and wrong the moment you decide the bassline wants more room after all. Re-recording it just to
 * change the reverb would mean playing it again, which is a silly price for turning a dial.
 */
/**
 * Turn one bar of one layer on or off.
 *
 * ⚠️ Releases the layer first, for the same reason editing its notes does: the bar you just
 * switched off may be sounding right now, and the note-off that would have ended it is about to
 * stop being scheduled.
 *
 * The mask is grown to the song's length on demand and filled with `true`, so switching one bar
 * off never silently mutes the bars nobody has touched.
 */
/**
 * A layer with nothing in it, to draw notes into.
 *
 * ⚠️ The note editor could only ever be reached through a recording, so starting a loop meant
 * playing something first even when what you wanted was to place four notes by hand. A take is
 * stored as notes, so there is no reason an empty one cannot exist — the only thing standing in
 * the way was that every path to a layer went through the recorder.
 *
 * commitTake still refuses an empty PASS, and should: an empty pass is somebody who armed by
 * accident, and turning that into a layer would litter the stack. This is the deliberate version
 * of the same thing, which is a different intention entirely.
 */
/**
 * ⚠️ TWELVE LAYERS, AND A FULL STACK SAYS SO RATHER THAN SWALLOWING THE PRESS.
 *
 * Every one of these used to append and then `.slice(0, 12)`, which at eleven layers works and at
 * twelve does nothing at all — no layer, no error, a button that has simply stopped responding.
 * That is the worst shape a limit can take: the one person who hits it is the one who has built
 * the most, and what they learn is that the room broke.
 *
 * They return an empty id now, so a caller can say so.
 */
export const MAX_LAYERS = 12
export const layersFull = () => state.layers.length >= MAX_LAYERS

export function addEmptyLayer(instrument: InstrumentId): string {
  if (layersFull()) return ''
  const id = `${Date.now()}-blank`
  set({
    layers: [
      ...state.layers,
      { id, instrument, events: [], muted: false, fx: fxSnapshot(), len: loopLength() },
    ],
  })
  return id
}

/**
 * An empty part shaped like another — its sound, its length, its volume and its arrangement — for
 * "copy all its notes to a new part" (PartPanel). The notes arrive through the new part's own
 * editor, so its ↶ takes them back.
 *
 * ⚠️ NO PICKER'S MARK ON THE ID, so a copy of the chords is not a second "chords" for the beats
 * panel to swap — see patternMark.ts.
 */
export function addPartLike(id: string): string {
  const l = state.layers.find((x) => x.id === id)
  if (!l || layersFull()) return ''
  const nid = `${Date.now()}-copy`
  const copy: Layer = {
    id: nid,
    instrument: l.instrument,
    events: [],
    muted: false,
    fx: { ...l.fx },
    len: l.len,
    ...(l.gain !== undefined ? { gain: l.gain } : {}),
    ...(l.plan ? { plan: [...l.plan] } : {}),
    ...(l.play ? { play: [...l.play] } : {}),
  }
  set({ layers: [...state.layers, copy] })
  return nid
}

/**
 * How many bars of its own a take holds — the blocks there are to arrange.
 */
export function takeBars(l: Layer): number {
  return partsIn(l.len, state.bpm, BEATS_PER_BAR)
}

/**
 * The plan a layer is currently playing, made explicit.
 *
 * ⚠️ Derived rather than stored until somebody edits it, so a take that has never been
 * arranged still schedules down the untouched tiling path. This is what the track view draws, and
 * the first drag is what turns it into a real plan.
 */
export function layerPlan(l: Layer): (number | null)[] {
  const n = state.bars
  const tb = takeBars(l)
  if (l.plan) return Array.from({ length: n }, (_, i) => l.plan?.[i] ?? null)
  return Array.from({ length: n }, (_, i) => (l.play?.[i] === false ? null : i % tb))
}

/**
 * The same row, as it will actually SOUND.
 *
 * ⚠️ TWO FUNCTIONS BECAUSE THE BOUND MUST NOT REACH THE EDITORS. `layerPlan` is the arrangement
 * somebody wrote, and `moveLayerBar` and `toggleLayerSlot` both build the next plan from it — so
 * applying the bound there would COMMIT a silence, and the first drag after a tempo change would
 * permanently delete every slot whose part had gone out of range. A display fix that eats data is
 * worse than the display bug.
 *
 * So the stored plan keeps its indices and this answers what comes out of the speakers, through
 * the same `partAt` the scheduler uses. Draw from this; edit from `layerPlan`.
 */
export function layerHeard(l: Layer): (number | null)[] {
  const tb = takeBars(l)
  const plan = layerPlan(l)
  return plan.map((_, i) => partAt(plan, i, tb))
}

/**
 * Which slots are holding a part this take no longer has.
 *
 * ⚠️ So the row can say "this bar's part is gone" rather than drawing it as an ordinary empty
 * slot. The two silences look identical and are not: one is a bar somebody switched off, the
 * other is a bar holding a part this take does not have — which a song file can carry, since
 * `readPlan` has no tempo to bound an index against. Told apart, the arrangement can be got back;
 * drawn the same, it is quietly lost. (Not the tempo and not ⏺ — see arrange.ts, where I wrote
 * both of those down before checking and the room contradicted them.)
 */
export function layerLost(l: Layer): boolean[] {
  const tb = takeBars(l)
  const plan = layerPlan(l)
  return plan.map((src) => src != null && src >= tb)
}

/** Put a layer's bars in a given order. Releases first: moving a bar must not leave it sounding. */
export function setLayerPlan(id: string, plan: (number | null)[]) {
  releaseLayer(id)
  set({ layers: state.layers.map((l) => (l.id === id ? { ...l, plan, play: undefined } : l)) })
}

/**
 * Move one bar of a layer to another slot.
 *
 * ⚠️ It SWAPS rather than shifting everything along. A row of bars is a set of slots on a
 * timeline, not a list — dragging bar 4 onto bar 1 should not push everything else sideways and
 * silently re-time the whole part. Swapping keeps every other slot exactly where it was, which is
 * what the picture shows.
 */
export function moveLayerBar(id: string, from: number, to: number) {
  const l = state.layers.find((x) => x.id === id)
  if (!l || from === to) return
  const plan = layerPlan(l)
  if (from < 0 || to < 0 || from >= plan.length || to >= plan.length) return
  const next = [...plan]
  const tmp = next[to]
  next[to] = next[from]
  next[from] = tmp
  setLayerPlan(id, next)
}

/** Silence one slot, or give it back the bar it would naturally have played. */
export function toggleLayerSlot(id: string, bar: number) {
  const l = state.layers.find((x) => x.id === id)
  if (!l) return
  const plan = layerPlan(l)
  if (bar < 0 || bar >= plan.length) return
  const next = [...plan]
  next[bar] = next[bar] == null ? bar % takeBars(l) : null
  setLayerPlan(id, next)
}

export function clearLayerBars(id: string) {
  releaseLayer(id)
  set({
    layers: state.layers.map((l) => (l.id === id ? { ...l, play: undefined, plan: undefined } : l)),
  })
}

/** How loud one layer is. Takes effect on whatever is already ringing, not just the next note. */
export function setLayerGain(id: string, gain: number) {
  const v = Math.max(0, Math.min(2, gain))
  set({ layers: state.layers.map((l) => (l.id === id ? { ...l, gain: v } : l)) })
}

export function setLayerFx(id: string) {
  set({ layers: state.layers.map((l) => (l.id === id ? { ...l, fx: fxSnapshot() } : l)) })
}

/**
 * One of a part's own effects, from its menu — the echo of the bassline without touching the
 * knobs your hands are playing through (Evan, 15 Nov 2026: a part's "extra sound settings" in
 * the menu its notes open in). Heard from the part's next note, as a re-stamp is.
 */
export function setLayerFxValue(id: string, k: keyof Fx, v: number) {
  const x = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0
  set({
    layers: state.layers.map((l) => (l.id === id ? { ...l, fx: { ...l.fx, [k]: x } } : l)),
  })
}

/**
 * A part's lyrics, or none. Nothing is released: the notes are the same notes.
 *
 * ⚠️ TIDIED ON THE WAY IN (tidyLyrics), so what the room holds is what a file would hold, and a
 * part whose last word was deleted carries no field at all rather than a list of empty lines.
 */
export function setLayerLyrics(id: string, lines: readonly string[] | undefined) {
  const lyrics = tidyLyrics(lines, MAX_BARS)
  set({
    layers: state.layers.map((l) => {
      if (l.id !== id) return l
      const next = { ...l, lyrics }
      if (!lyrics) delete next.lyrics
      return next
    }),
  })
}

/**
 * The words onto a different part's notes — one change, so one undo takes the move back whole.
 * Whatever the other part had is replaced: a song is sung on one part at a time from the box.
 */
export function moveLyrics(from: string, to: string) {
  const was = state.layers.find((l) => l.id === from)
  const words = was?.lyrics
  if (from === to || !words || !state.layers.some((l) => l.id === to)) return
  /* how loud they are sung goes with them, and the part they leave keeps no level for words it
     no longer has */
  const level = was.wordsGain
  set({
    layers: state.layers.map((l) => {
      if (l.id === to) {
        const next = { ...l, lyrics: words }
        if (level === undefined) delete next.wordsGain
        else next.wordsGain = level
        return next
      }
      if (l.id !== from) return l
      const next = { ...l }
      delete next.lyrics
      delete next.wordsGain
      return next
    }),
  })
}

/** How loud a part's words are sung, 0 to 2 — see Layer.wordsGain. */
export function setLayerWordsGain(id: string, gain: number) {
  if (!Number.isFinite(gain)) return
  const v = Math.max(0, Math.min(2, gain))
  set({ layers: state.layers.map((l) => (l.id === id ? { ...l, wordsGain: v } : l)) })
}

/**
 * Replace a layer's notes, from the editor.
 *
 * ⚠️ Releases the layer first. Editing while the loop runs is the normal case — you nudge a
 * note and listen to what it did — and the events holding the note-offs for whatever is sounding
 * right now are the ones being replaced. Without this, editing a layer mid-note strands it,
 * exactly like muting used to.
 */
/**
 * Replace everything with a saved song.
 *
 * ⚠️ Stops and releases first. Loading over a running loop would leave every currently sounding
 * note owned by a layer that no longer exists, and nothing left to release it — the same
 * stranding that mute and delete had to be taught about.
 */
/**
 * Put the layers — and, when it changed, the transport — back to an earlier state: undo and redo.
 *
 * ⚠️ RELEASES WHAT IT REPLACES, like every other edit here. A layer swapped for its earlier
 * version owns whatever it is sounding right now, and the earlier version has no record of those
 * notes; leaving them would be the stranding mute and delete were taught about. A change of
 * tempo or length restarts the loop for the reason `restart` gives.
 */
export function restoreArrangement(layers: Layer[], transport?: { bpm: number; bars: number }) {
  for (const l of state.layers) if (!layers.includes(l)) releaseLayer(l.id)
  if (transport && (transport.bpm !== state.bpm || transport.bars !== state.bars)) {
    restart()
    set({ layers, bpm: transport.bpm, bars: transport.bars })
    return
  }
  set({ layers })
}

export function loadSong(bpm: number, bars: number, layers: Layer[]) {
  stopLoop()
  releaseAllLayers()
  set({
    bpm: Math.max(40, Math.min(200, Math.round(bpm))),
    bars: Math.max(1, Math.min(MAX_BARS, Math.round(bars))),
    layers,
    position: 0,
  })
}

/**
 * Drop one saved part into what you already have — a drum loop you made last week under a new
 * bassline.
 *
 * ⚠️ The layer keeps its OWN length rather than being stretched to this song's loop. That is what
 * makes reuse work at all: a one-bar drum pattern tiles into a four-bar arrangement (see the
 * scheduler), so borrowing a part does not require the two songs to have been the same shape. The
 * tempo is not touched either — the borrowed part plays at the tempo you are working at now,
 * which is the only reading that lets you build something new out of it.
 */
export function addLayers(layers: Layer[]) {
  if (!layers.length) return
  set({ layers: [...state.layers, ...layers].slice(0, 12) })
}

export function setLayerEvents(id: string, events: LoopEvent[]) {
  releaseLayer(id)
  set({
    layers: state.layers.map((l) =>
      l.id === id ? { ...l, events: [...events].sort((a, b) => a.t - b.t) } : l,
    ),
  })
}

export function setLayerInstrument(id: string, instrument: InstrumentId) {
  set({ layers: state.layers.map((l) => (l.id === id ? { ...l, instrument } : l)) })
}

/**
 * ── the room's arrangement ──────────────────────────────────────────────────
 *
 * These three exist for jam.ts and nothing else. They are here rather than there because the
 * layer list lives here, and a second module reaching in to splice it would be a second place
 * that has to know about releaseLayer, the twelve-layer cap and what `set` notifies.
 */

/**
 * Put a take into the arrangement, or replace the one already there.
 *
 * ⚠️ USED FOR YOUR OWN LAYERS TOO, which is what "the room shares one arrangement" means.
 * It started out as somewhere to put a PEER's take, and then anyone at the desk being able to
 * mute and mix any part made that distinction wrong: an edit somebody else made to your layer
 * arrives here exactly like a layer of theirs does, and the only difference is the id it lands
 * under. The caller decides that; this replaces whatever is there.
 *
 * ⚠️ REPLACED IN PLACE, keeping its position in the stack. A peer muting their own layer sends
 * the layer again, and a version that removed and re-appended would make the list jump every
 * time anybody touched anything — which in a four-person jam is constantly.
 *
 * ⚠️ THE ID IS ALREADY NAMESPACED by the caller (see jam.ts), so two people who both recorded
 * their first take cannot collide on it. Nothing here makes that true; it is asserted there, on
 * the id the transport stamped, which is the only value a message cannot lie about.
 */
export function putSharedLayer(layer: Layer): boolean {
  return fromElsewhere(() => putShared(layer))
}
function putShared(layer: Layer): boolean {
  const at = state.layers.findIndex((l) => l.id === layer.id)
  if (at === -1) {
    /* ⚠️ REPORTED, not just refused. A take that does not fit is a part of the song that
       simply is not there — silently, on one machine, while the person who recorded it hears it
       fine on theirs. That is the exact shape of failure this whole module exists to avoid, so
       the caller is told and says so out loud. */
    if (layersFull()) return false
    set({ layers: [...state.layers, layer] })
    return true
  }
  // whatever is sounding belongs to the version being replaced
  releaseLayer(layer.id)
  set({ layers: state.layers.map((l, i) => (i === at ? layer : l)) })
  return true
}

/**
 * Everything that came from one person, gone.
 *
 * ⚠️ CALLED WHEN THEY LEAVE, and it is the difference between a jam ending and a jam leaving a
 * bassline looping in an empty room with nobody who can stop it — the controls for a part belong
 * to the arrangement, but the part stops being anybody's the moment its author is gone.
 */
export function dropLayersFrom(peer: string) {
  const going = state.layers.filter((l) => l.from === peer)
  if (!going.length) return
  for (const l of going) releaseLayer(l.id)
  fromElsewhere(() => set({ layers: state.layers.filter((l) => l.from !== peer) }))
}

/**
 * Every take that came from somebody else, gone — for walking out of the jam yourself.
 *
 * ⚠️ NOT dropLayersFrom PER PEER, because the peer list is not a reliable list of whose
 * work you are holding. Somebody who recorded a bassline and then sat quietly is not in it (it is
 * filled in by live notes), and somebody whose departure was already processed has been taken out
 * of it — so leaving used to walk off with exactly the takes it should have released. `from` is
 * set on arrival and never on a layer of our own, so it answers the question directly.
 */
export function dropBorrowedLayers() {
  const going = state.layers.filter((l) => l.from)
  if (!going.length) return
  for (const l of going) releaseLayer(l.id)
  fromElsewhere(() => set({ layers: state.layers.filter((l) => !l.from) }))
}

/**
 * Mark which of my layers the room now has a copy of, so the scheduler stops broadcasting them.
 *
 * ⚠️ ALL OF THEM AT ONCE, rather than one call per layer, because the answer is always "every
 * layer I have, yes or no": sharing is a room-wide mode, not a per-part choice. Turning it off
 * has to put every layer back to broadcasting, or a jam that stopped sharing would go silent for
 * everyone except its author.
 */
export function setLayersShared(on: boolean) {
  if (!state.layers.some((l) => !!l.shared !== on && !l.from)) return
  /* bookkeeping, not an edit — see fromElsewhere */
  fromElsewhere(() =>
    set({ layers: state.layers.map((l) => (l.from ? l : { ...l, shared: on || undefined })) }),
  )
}

/**
 * Drop a ready-made beat in as a layer of its own.
 *
 * ⚠️ AN ORDINARY LAYER, deliberately — not a pattern player. It gets an id, an instrument, events
 * and fx exactly as a recorded take does, so mute, volume, the bar grid, re-voicing and the note
 * editor all work on it the moment it lands. A beat you cannot take apart is a toy; a beat that
 * is simply a take you did not have to play is somewhere to start.
 *
 * ⚠️ fxSnapshot(), the same as a take gets, so it picks up whatever the knobs say right now and
 * can then be changed like any other layer. Dry-by-default would be a second rule about effects
 * that only applies to beats.
 */
/**
 * Is this layer one the beat picker put here? The id says so, and nothing else has to.
 *
 * ⚠️ DERIVED FROM THE ID rather than stored on the layer, because "came from the picker" must
 * NOT survive the layer being saved, sent to a peer, or reopened from a file. A take that came
 * back from a song is yours; only the one sitting in the picker's slot right now is the one the
 * picker is allowed to replace.
 */
const BEAT_MARK = '-beat:'
/**
 * ⚠️ A SECOND MARK, NOT A SECOND MECHANISM. Chord progressions want the same "picking one swaps
 * it rather than adding a second" behaviour the beat picker has, and for the same reason — the
 * gesture is "what should the chords be", not "add another piano". Two marks means the two
 * pickers each own one slot and cannot replace each other's layer: a beat and a progression
 * live side by side, and auditioning either leaves the other alone.
 */
const CHORD_MARK = '-chords:'
const BASS_MARK = '-bass:'
/* a one-bar fill, arranged onto the last bar — see DRUM_FILL */
const FILL_MARK = '-fill:'
type BackingMark = typeof BEAT_MARK | typeof CHORD_MARK | typeof BASS_MARK | typeof FILL_MARK

/**
 * How loud a new row of the backing arrives.
 *
 * ⚠️ ONE TABLE, BECAUSE WHAT MATTERS IS THE SUM. A Style lays the beat, the chords and the bass in
 * one press, and in most of them the kick, the root and the chord strike together. Each used to
 * have its own number where it was laid (0.55, 0.42 and 0.5), and the Fill had none and took the
 * beat's, so its bar was the same kit twice at the same level.
 *
 * Measured 25 Dec 2026, every Style with the Fill on, nothing played over it, at the limiter:
 *
 *   before    0.82 to 1.58 going in, and up to 5.8dB taken off; eight of the ten past the 3dB
 *             where the room tells you to pull a part down
 *   after     0.54 to 0.88, and up to 2.2dB. Three notes struck over it on Keys: up to 2.8
 *
 * Without the Fill it was 2.5dB at worst and is 0.3. The three rows came down by the same 3dB or
 * so, which leaves the balance between them as it was chosen by ear.
 *
 * It is also the right shape musically: a backing is the thing you play OVER, so it sits under
 * whatever comes next. And because it is Layer.gain, the row's fader is right there if you
 * disagree.
 *
 * ⚠️ ON THE FADER'S OWN STEPS OF 0.05, or a row would show one level and jump to another the first
 * time its fader is touched.
 *
 * ⚠️ FOR A NEW ROW AND NO OTHER. A swap keeps the row's own level (addPatternLayer), and a song
 * kept at the old levels opens at them: it is somebody's mix by then.
 */
export const BACKING_GAIN: Record<BackingMark, number> = {
  [BEAT_MARK]: 0.4,
  [CHORD_MARK]: 0.3,
  [BASS_MARK]: 0.35,
  [FILL_MARK]: 0.2,
}

const markedWith = (l: Layer, mark: string): string | null => {
  const at = l.id.indexOf(mark)
  return at === -1 ? null : l.id.slice(at + mark.length)
}
export const beatPatternOf = (l: Layer): string | null => markedWith(l, BEAT_MARK)
/**
 * ⚠️ A CHORD OR BASS TAG MAY CARRY A STYLE AFTER A DASH — `four-stabs`, `four-walk` — so the
 * progression is what comes before it. Chord and bass pattern ids never contain a dash (beat ids
 * do, which is why only these two split). A layer laid before styles existed has no dash and reads
 * as the style it always was; a build that predates this reads `four-stabs` as an unknown
 * progression, which leaves its picker unpressed and the notes playing — the safe way to be old.
 */
const before = (tag: string | null) => (tag === null ? null : tag.split('-')[0])
const after = (tag: string | null) => (tag === null ? null : (tag.split('-')[1] ?? null))
export const chordPatternOf = (l: Layer): string | null => before(markedWith(l, CHORD_MARK))
export const bassPatternOf = (l: Layer): string | null => before(markedWith(l, BASS_MARK))
/** the style a chord or bass layer was laid in, as tagged — null for the original one */
export const chordStyleTagOf = (l: Layer): string | null => after(markedWith(l, CHORD_MARK))
export const bassStyleTagOf = (l: Layer): string | null => after(markedWith(l, BASS_MARK))
export const fillPatternOf = (l: Layer): string | null => markedWith(l, FILL_MARK)

/**
 * ⚠️ PICKING A BEAT SWAPS THE BEAT, it does not add one.
 *
 * The picker used to append, so choosing Funk to hear what it sounded like left Rock playing
 * underneath it — two kits at once, which is both a mess and the thing that made two patterns
 * clip. Reported as "it is easy to stack them, which I don't think anyone wants", and that is
 * exactly right: the gesture is "what should the beat be", not "add another drummer".
 *
 * ⚠️ IT KEEPS ITS PLACE IN THE STACK, so the list does not jump while you audition four of
 * them in a row — and it keeps the volume you set, because having to rebalance after every
 * audition is how you stop auditioning.
 *
 * ⚠️ AND ITS MUTE, since 9 Nov 2026 — Evan's call. A swap used to set `muted: false`, so changing
 * how the chords are played brought a muted bass back with them (`layChords` re-lays the bass),
 * and picking a new beat un-muted a kit somebody had silenced on purpose. A mute is a choice
 * about the ROW, like its fader, and the row is what a swap keeps. The panel says so beside a
 * pressed button, so a pick that makes no sound is not a mystery.
 */
export function addPatternLayer(
  events: LoopEvent[],
  len: number,
  pattern = '',
  /* ⚠️ DEFAULTED TO THE DRUM KIT so every existing call behaves exactly as it did — the beat
     picker passes three arguments and gets the same layer it always got. */
  opts: { mark?: BackingMark; instrument?: InstrumentId } = {},
): string {
  const mark = opts.mark ?? BEAT_MARK
  const at = state.layers.findIndex((l) => markedWith(l, mark) !== null)
  const id = `${Date.now()}${mark}${pattern}`
  if (at !== -1) {
    const old = state.layers[at]
    releaseLayer(old.id)
    set({
      layers: state.layers.map((l, i) => (i === at ? { ...l, id, events, len } : l)),
    })
    return id
  }
  if (layersFull()) return ''
  set({
    layers: [
      ...state.layers,
      {
        id,
        instrument: opts.instrument ?? ('drums' as InstrumentId),
        events,
        muted: false,
        fx: fxSnapshot(),
        len,
        gain: BACKING_GAIN[mark],
      },
    ],
  })
  return id
}

/**
 * Turn one drum take into one layer per piece.
 *
 * ⚠️ THE ANSWER TO "THEY ALL SHARE THE SAME ECHO", and it is deliberately not a new mechanism.
 * A layer already owns its effects and its volume, and the kit is only stuck sharing them because
 * a kit is usually played onto ONE layer. Splitting hands each piece the thing that already
 * exists — its own bus, its own fx, its own fader, its own row in the arrangement — instead of
 * inventing per-piece effects inside a layer, which would mean a second kind of effects, a second
 * place in the file format, and a mixer nested inside a mixer.
 *
 * "Without getting out of hand" is the constraint you named, and this is where it bites: the cost
 * is layer slots, and it is a cost you can SEE. A four-piece beat becomes four rows. Refused
 * rather than truncated if they would not fit, because a split that silently dropped the hats
 * would be worse than one that did not happen.
 *
 * ⚠️ EVERY PIECE KEEPS WHAT THE TAKE HAD — fx, gain, arrangement, length — so the moment after
 * splitting sounds identical to the moment before. A split that changed the sound would be an
 * edit pretending to be a reorganisation, and you would have to rebuild the mix to get back to
 * where you already were.
 */
export function splitDrumLayer(id: string): number {
  const at = state.layers.findIndex((l) => l.id === id)
  if (at === -1) return 0
  const l = state.layers[at]
  if (l.instrument !== 'drums') return 0
  const pieces = [...new Set(l.events.map((e) => ((e.midi % 12) + 12) % 12))].sort((a, b) => a - b)
  if (pieces.length < 2) return 0
  if (state.layers.length - 1 + pieces.length > MAX_LAYERS) return 0
  releaseLayer(id)
  const made: Layer[] = pieces.map((p, i) => ({
    ...l,
    id: `${id}-${p}-${i}`,
    events: l.events.filter((e) => ((e.midi % 12) + 12) % 12 === p),
  }))
  set({ layers: [...state.layers.slice(0, at), ...made, ...state.layers.slice(at + 1)] })
  return made.length
}

/**
 * Which drum piece a layer is, once it holds only one — for a row that can then say "Kick"
 * instead of "3.".
 *
 * ⚠️ DERIVED, so it is right without being stored. It is true of a split layer, and equally true
 * of a take where you only ever hit the snare, which is the same thing arrived at by playing
 * rather than by pressing a button.
 */
export function soleDrumPiece(l: Layer): number | null {
  if (l.instrument !== 'drums' || !l.events.length) return null
  const first = ((l.events[0].midi % 12) + 12) % 12
  return l.events.every((e) => ((e.midi % 12) + 12) % 12 === first) ? first : null
}

/**
 * Put a recording on the loop, or take it off again.
 *
 * ⚠️ THE AUDIO IS FETCHED AND DECODED HERE, ONCE, and the loop simply will not play a take
 * whose buffer is missing — see the `if (!buf) continue` in scheduleWindow. That is the right
 * failure: a song that refers to a recording this browser does not have is a song with a silent
 * take, not a song that refuses to play. It is also exactly what happens to a song file carried
 * to another machine, which is the cost takes.ts documents.
 */
export async function placeTake(id: string, at = 0): Promise<boolean> {
  /* a place that is not a number of seconds into the song is the top, never a scheduler that throws */
  if (!Number.isFinite(at) || at < 0) at = 0
  const row = await getTake(id)
  if (!heard.has(id)) {
    if (!row) return false
    const buf = await decodeTake(row.blob)
    if (!buf) return false
    /**
     * ⚠️ THE TRIM IS APPLIED ONCE, HERE, AND NOWHERE ELSE. A take's trim is two numbers beside
     * the blob (see takes.ts) and this is the only place the loop turns a blob into sound — so
     * cutting the buffer as it arrives means every reader downstream is already looking at the
     * kept part: the scheduler's `buf.duration`, the boundary cut, the chop's bar maths, the
     * stem bouncer. Teaching each of those about a trim instead would be six places that have
     * to agree, which is the bug shape this file keeps finding.
     *
     * ⚠️ AND IT MUST BE REDONE WHEN THE TRIM CHANGES, which is what `retrimTake` is for. The
     * buffer is cached in `heard` precisely so a take is decoded once; the cost of that is
     * that a cached buffer is a snapshot of a decision, and the panel has to say when the
     * decision moved. Without it the editor would show one span and the loop would play
     * another — a control derived from the take beside a control derived from the setting.
     */
    heard.set(id, cutTo(buf, row))
  }
  /**
   * ⚠️ IT ARRIVES SOUNDING THE WAY THE RECORDING DOES — its own `voice`, kept on the row — where
   * every placement used to start flat. That is what lets a sound be set before a take is in
   * the loop, and what stops lifting it out and putting it back from throwing the sound away.
   * A take already placed keeps the sound it has; this only names a NEW placement's.
   */
  const fx: VoiceFx = { ...PLAIN_VOICE, ...readVoiceFx(row?.voice) }
  if (!chains.has(id)) {
    const chain = makeVoiceChain(sharedCtx(), takeBus())
    chain.set(fx)
    chains.set(id, chain)
  }
  const had = state.takes.find((t) => t.id === id)
  /* a new placement comes back as loud as the recording was last left (setTakeGain keeps it on the
     row); one already placed keeps the volume it has */
  const kept = typeof row?.gain === 'number' && Number.isFinite(row.gain) ? row.gain : 1
  const gain = had ? (had.gain ?? 1) : Math.max(0, Math.min(2, kept))
  if (!levels.has(id)) {
    const level = sharedCtx().createGain()
    level.gain.value = gain
    level.connect(chains.get(id)!.in)
    levels.set(id, level)
  }
  set({
    takes: had
      ? state.takes.map((t) => (t.id === id ? { ...t, at } : t))
      : [...state.takes, { id, at, fx, ...(gain !== 1 ? { gain } : {}) }],
  })
  return true
}

/**
 * The take as its edit says it should sound.
 *
 * ⚠️ IT DELEGATES, and it used to do the arithmetic itself. When an edit was one span this
 * held its own copy loop; a cut in the middle makes it two spans with a fade at the join, and
 * a second implementation of that is a second thing that can disagree with the editor and the
 * export. `editedBuffer` is the one all three ask — see takeAudio.ts.
 */
function cutTo(buf: AudioBuffer, row: { log?: unknown; trim?: unknown }): AudioBuffer {
  return editedBuffer(buf, logNow(readLog(row.log, row.trim, buf.duration)))
}

/**
 * The edit moved — build this take's audio again so the loop plays the new version.
 *
 * ⚠️ THE ONE PLACE THE LOOP'S CACHED AUDIO IS INVALIDATED. `heard` exists so a take is decoded
 * once, and the cost of that is that the cached buffer is a snapshot of a decision. Every
 * edit, undo and redo has to say so here, or the editor shows one thing and the transport
 * plays another — which is precisely the disagreement this pass was asked to make impossible.
 *
 * Returns false when the take is not on the loop, so a caller can skip the work.
 */
export async function refreshTakeAudio(id: string): Promise<boolean> {
  if (!heard.has(id)) return false
  heard.delete(id)
  hushTakes()
  const row = await getTake(id)
  if (!row) return false
  const buf = await decodeTake(row.blob)
  if (!buf) return false
  heard.set(id, cutTo(buf, row))
  /* ⚠️ the loop is told, or the takes list redraws and the transport does not — the two would
     then disagree about a take that is on screen in both */
  set({})
  return true
}

/** Change what a take is put through. */
export function takeFx(id: string, fx: Partial<VoiceFx>) {
  const was = state.takes.find((t) => t.id === id)
  if (!was) return
  const next = { ...PLAIN_VOICE, ...was.fx, ...fx }
  chains.get(id)?.set(next)
  set({ takes: state.takes.map((t) => (t.id === id ? { ...t, fx: next } : t)) })
}

export function liftTake(id: string) {
  hushTakes()
  heard.delete(id)
  /* ⚠️ the chain goes with it. A convolver left connected keeps being processed every
     render quantum whether or not anything feeds it — see the note in takeFx. */
  chains.get(id)?.dispose()
  chains.delete(id)
  levels.get(id)?.disconnect()
  levels.delete(id)
  set({ takes: state.takes.filter((t) => t.id !== id) })
}

/**
 * How loud a placed take is, 0 to 2, 1 being as recorded — the same scale and the same travel as
 * a part's fader, so the two sit side by side on the timeline and mean the same thing.
 */
export function setTakeGain(id: string, gain: number) {
  if (!Number.isFinite(gain) || !state.takes.some((t) => t.id === id)) return
  const v = Math.max(0, Math.min(2, gain))
  const level = levels.get(id)
  /* ⚠️ ramped, never set outright: a step in a gain that is sounding is a click. And from
     SAFE_START ahead, the house rule (synth.ts): currentTime is behind the render head, so a ramp
     stamped there begins in the past and lands half its distance in one sample */
  if (level) level.gain.setTargetAtTime(v, sharedCtx().currentTime + SAFE_START, 0.015)
  set({ takes: state.takes.map((t) => (t.id === id ? { ...t, gain: v } : t)) })
  owe(id, { gain: v })
}

/**
 * What a placed take's recording is owed: where it was moved and how loud it was set, written onto
 * the recording once the moving stops (keepOnTake), so taking it off the song and putting it back
 * brings it back as it was left — as its sound already comes back.
 *
 * ⚠️ NOT ON EVERY MOVE: a write rewrites the whole stored row, recording included, and a slider
 * dragged across its travel or an arrow key held down is dozens of changes. The loop has every
 * value at once; this is only the memory for after it.
 *
 * ⚠️ AND SETTLED BEFORE ANYTHING READS IT BACK, the rule keepSound in useTakes already keeps.
 * Putting a take back reads its recording, so `settleTake` is awaited there first; and the page
 * going away settles them all (`settleTakes`, from the bench's pagehide). Otherwise a take put
 * back within the wait came back where it was before, and the late write then made the recording
 * disagree with the loop.
 */
const owed = new Map<
  string,
  { timer: ReturnType<typeof setTimeout>; songAt?: number; gain?: number }
>()
function owe(id: string, patch: { songAt?: number; gain?: number }) {
  const was = owed.get(id)
  if (was) clearTimeout(was.timer)
  owed.set(id, { ...was, ...patch, timer: setTimeout(() => void settleTake(id), 400) })
}

/** Write what a take's recording is owed now, rather than when the moving stops. */
export async function settleTake(id: string): Promise<void> {
  const o = owed.get(id)
  if (!o) return
  owed.delete(id)
  clearTimeout(o.timer)
  await keepOnTake(id, { songAt: o.songAt, gain: o.gain })
}

/** Every take's owed write, now — the page is going away. */
export function settleTakes() {
  for (const id of [...owed.keys()]) void settleTake(id)
}

export function muteTake(id: string) {
  hushTakes()
  set({ takes: state.takes.map((t) => (t.id === id ? { ...t, muted: !t.muted } : t)) })
}

/**
 * Move a recording on the song — the timeline's drag (timeline.ts works out where to).
 *
 * ⚠️ WHAT IS SOUNDING OF IT STOPS, AND ONLY IT. A take is scheduled a moment ahead, so one dragged
 * while it plays would otherwise go on singing from where it used to be, over the top of itself
 * arriving at the new place. The other recordings are left alone: muting does hush them all, but
 * a drag is made while listening to everything else, which is the point of making it there.
 */
export function moveTake(id: string, at: number) {
  if (!Number.isFinite(at) || at < 0) return
  const was = state.takes.find((t) => t.id === id)
  if (!was || was.at === at) return
  hushTake(id)
  set({ takes: state.takes.map((t) => (t.id === id ? { ...t, at } : t)) })
  /* and where it went is kept on the recording, so off the song and back on returns it here */
  owe(id, { songAt: at })
}

/** The sound a placed take plays, as the loop holds it — for drawing it on the timeline. */
export const takeSound = (id: string): AudioBuffer | undefined => heard.get(id)

/** Which takes are on the loop, for a song file and for the panel. */
export const placedTakes = (): SongTake[] => state.takes

/** Each placed take's place and the length of what it plays, for working out what a new take is sung over. */
export const placedSpans = () =>
  state.takes.map((t) => ({
    id: t.id,
    at: t.at,
    muted: t.muted,
    dur: heard.get(t.id)?.duration ?? 0,
  }))

/** Change how a take is cut up — see chop.ts. */
export function takeChop(id: string, chop: Partial<Chop>) {
  const was = state.takes.find((t) => t.id === id)
  if (!was) return
  /* ⚠️ what is already scheduled keeps its old shape, so the change is heard from the next
     pass rather than halfway through this one — which is what a bar-locked effect should do */
  set({
    takes: state.takes.map((t) =>
      t.id === id ? { ...t, chop: { ...NO_CHOP, ...was.chop, ...chop } } : t,
    ),
  })
}
