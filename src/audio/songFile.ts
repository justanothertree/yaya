import { INSTRUMENTS, type Fx, type InstrumentId } from './synth'
import { toEvents, toNotes, type Note } from './noteEdit'
import type { Layer, LoopEvent } from './looper'
import { markOf, readMark, uniqueMarks } from './patternMark'
import { tidyLyrics } from './lyricLines'

/**
 * A song, as data you can keep.
 *
 * ⚠️ THE WHOLE THING IS NOTES, WHICH IS WHY ANY OF THIS IS CHEAP. A four-layer arrangement is a
 * couple of kilobytes of JSON — no audio file, no upload, no transcoding, no storage bill, and no
 * bandwidth when somebody plays it. A visitor's own browser synthesises it from the events, so
 * putting a song on your profile costs about what a paragraph of text costs.
 *
 * That is also why a saved loop can be lifted into a different song later: a drum part is a list
 * of times and pitches, not a recording of a drum part, so pasting it into another arrangement is
 * an array operation rather than an audio edit.
 *
 *
 * ⚠️ LOADING IS THE DANGEROUS DIRECTION
 *
 * A song read from anywhere — a file, another person's profile, localStorage that something else
 * wrote — becomes OSCILLATORS on the machine that opens it. That makes this parser a security
 * boundary, not a convenience, and it is written to assume the input is hostile:
 *
 *   · every count is capped, so no song can ask a browser for ten thousand voices
 *   · every number is finite and clamped into the range its control offers
 *   · every instrument name is checked against the real list, never trusted into the synth
 *   · every string is length-limited before it can be stored or rendered
 *
 * And the load path ends by pushing every layer through toNotes → toEvents, the same normaliser
 * the note editor writes through. That is worth more than all the checks above put together: it
 * means a malformed take cannot exist after parsing. A note-on with no note-off — the shape that
 * makes a voice ring until Panic — is not something this function can return, because the
 * converter has no way to express it.
 */

const MAX_LAYERS = 12
const MAX_EVENTS_PER_LAYER = 2000
const MAX_EVENTS_TOTAL = 6000
export const MAX_NAME = 60
/**
 * As long a song as the looper will play, and as loud as its fader will go.
 *
 * ⚠️ BOTH WERE RAISED IN looper.ts AND NOT HERE, SO BOTH SILENTLY SHRANK A SAVED SONG. `bars`
 * read `num(o.bars, 1, 8, 2)` while `setBars` has clamped to MAX_BARS = 32 since eight bars was
 * judged "a loop and a track is not". `gain` read `0..1.5` while the layer fader offers 0..2
 * and `setLayerGain` clamps to 2 — the Layer type's own note says the 1.5 ceiling "WAS NOT
 * ENOUGH TO CLOSE THE GAP" and names the measurement that raised it. Measured 7 Nov 2026, verbose
 * and packed: 1.8 → 1.5, 16 bars → 8.
 *
 * ⚠️ AND THE LOSS HAPPENED AT KEEP, NOT AT REOPEN, which this note first said the other way
 * round. `saveToLibrary` runs the song through readSong BEFORE it stores it, so a sixteen-bar
 * arrangement went onto the disk as eight and a layer pushed to 1.8 went on at 1.5 — see
 * library.test.ts, which reads the store back through a fresh module. That makes the fix safe
 * for everything already kept: what is stored is already inside the old ceilings, so no saved
 * song changes its level or its length. What changes is the next keep, and anything read off
 * the wire — which, since 9 Nov, includes the jam; see below.
 *
 * Neither was a decision; both are a ceiling that moved in one file. These match what the
 * looper ALREADY offers and change nothing about it: MAX_BARS in looper.ts and the fader's
 * 0..2 are untouched, and so is every preset level. Named here rather than
 * typed in at each site so the next one moves in one place, and declared beside MAX_LAYERS,
 * which is the same duplication deliberately kept out of a runtime import of looper.ts — this
 * parser is reached from the profile renderer and must not drag the audio engine in with it.
 */
const MAX_BARS = 32
const MAX_GAIN = 2

/**
 * ⚠️ ONE READER FOR EVERY CALLER, THE JAM INCLUDED — Evan's call, 9 Nov 2026.
 *
 * From 7 to 9 Nov the jam read a partner at the old ceilings (eight bars, gain 1.5) while the
 * Library read at these, so correcting what is kept could not quietly change a live room's
 * sound. That held three behaviours in place that read like bugs: a partner's layer above 1.5
 * played at 1.5 here; an edit you made to it went home read at 1.5 and turned their own layer
 * down at the source; and an offered song longer than eight bars loaded as eight. The decision
 * was that a jam gets the room's full range, so the separate ceiling went and with it the
 * argument that carried it — a parameter with one value left is a question nobody asks.
 *
 * ⚠️ A PARTNER STILL ON AN OLDER BUNDLE READS AT ITS OWN CEILINGS. Every build before this one
 * clamps at eight bars and 1.5 whatever it is sent, so for as long as somebody has a tab open
 * from before a deploy, what they hear — and what their edits send back — is still the old
 * range. That ends at their next load; nothing stored is involved. jam.test.ts pins the new
 * behaviour through two real rooms.
 */
/** Current format. Bumped only for a change old readers could not survive. */
const VERSION = 1

const INSTRUMENT_IDS = new Set<string>(INSTRUMENTS.map(([id]) => id))

export type SongLayer = {
  instrument: InstrumentId
  events: LoopEvent[]
  len: number
  fx: Fx
  muted: boolean
  /** how loud this layer is, 0..MAX_GAIN; absent means 1 */
  gain?: number
  /** which bars of the song this layer plays in; absent means all of them */
  play?: boolean[]
  /**
   * The arrangement as an order: for each song bar, which bar of the take sounds there, or null
   * for silence.
   *
   * ⚠️ Saved ALONGSIDE `play` rather than replacing it, so a song written now still opens in a
   * build that only knows about `play` — it just plays the bars in their original order. A
   * newer reader prefers `plan` when it is there, which is the same additive rule the fx array
   * follows.
   */
  plan?: (number | null)[]
  /**
   * Which picker put this layer here — `-chords:four`, `-beat:straight`, `-bass:four`.
   *
   * ⚠️ IT IS IN THE ID WHILE THE SONG IS LIVE AND NOWHERE WHEN IT IS WRITTEN DOWN, which is why
   * a kept song came back with its pickers blank and its Bass button disabled — see
   * patternMark.ts. Saved alongside everything else rather than reconstructed, because nothing
   * in the notes says which progression made them: Four chords and Fifties are the same four
   * triads in a different order, and a reader guessing between them would be wrong half the
   * time about a thing the writer knew exactly.
   *
   * Absent in every song saved before this, which is the common case and costs nothing — those
   * open exactly as they do today.
   */
  kind?: string
  /**
   * The words this part sings, one line per bar of the song — see songLyrics.ts.
   *
   * ⚠️ ADDITIVE, like `plan` and `kind`: absent on every part nobody wrote on, and an older
   * bundle reading a newer file simply does not see it. Read through `tidyLyrics`, which is the
   * same bound the room holds itself to, because a file is a stranger's text.
   */
  lyrics?: string[]
  /** how loud the words are sung, 0..MAX_GAIN; absent means 1 — see Layer.wordsGain. Additive. */
  wordsGain?: number
}

export type Song = {
  v: number
  name: string
  bpm: number
  bars: number
  layers: SongLayer[]
}

/** What the instrument room hands over — its own state, in the shape above. */
export function toSong(
  name: string,
  bpm: number,
  bars: number,
  layers: Layer[],
  only?: string,
): Song {
  const picked = only ? layers.filter((l) => l.id === only) : layers
  return {
    v: VERSION,
    name: name.slice(0, MAX_NAME),
    bpm,
    bars,
    layers: picked.slice(0, MAX_LAYERS).map((l) => ({
      instrument: l.instrument,
      events: l.events,
      len: l.len,
      fx: l.fx,
      muted: l.muted,
      gain: l.gain,
      play: l.play,
      plan: l.plan,
      kind: markOf(l.id) ?? undefined,
      lyrics: l.lyrics,
      wordsGain: l.wordsGain,
    })),
  }
}

/**
 * ⚠️ Every entry checked: anything that is not a non-negative whole number becomes silence.
 *
 * ⚠️ CORRECTED — THIS DOES NOT BOUND THE INDEX AGAINST THE TAKE, AND USED TO CLAIM IT DID. The
 * note here read "anything unrecognised becomes silence rather than a bar index the take does not
 * have", and `plan: [0, 900, 7]` was measured coming back out of both forms as `[0, 900, 7]`. It
 * could not do otherwise: how many parts a take holds depends on the ROOM'S TEMPO, which a file
 * does not carry and this module has no business knowing. A plan saved at 120bpm is a different
 * number of parts at 60.
 *
 * So the bound lives where the tempo does — `partAt` in arrange.ts, asked by the scheduler and by
 * the track view, which is the fix for the half of this that WAS a bug: the picture drew every
 * stored index as a filled cell and titled itself "plays part 2 of 1" while the scheduler played
 * silence.
 */
function readPlan(v: unknown): (number | null)[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v
    .slice(0, MAX_BARS)
    .map((x) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.round(x) : null))
}

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback

function readFx(v: unknown): Fx {
  const o = (v ?? {}) as Record<string, unknown>
  return {
    echo: num(o.echo, 0, 1, 0),
    echoTime: num(o.echoTime, 0, 1, 0.26),
    space: num(o.space, 0, 1, 0),
    vibrato: num(o.vibrato, 0, 1, 0),
    tone: num(o.tone, 0, 1, 0.5),
    glide: num(o.glide, 0, 1, 0),
  }
}

/**
 * An arrangement mask off the wire.
 *
 * ⚠️ Bounded at MAX_BARS like everything else here. It is an array a stranger's file supplies
 * and it becomes a loop bound in the scheduler, so a million-entry mask is a million comparisons
 * per repetition. Absent or unusable means "plays everywhere", which is the safe reading: a song
 * that loses its arrangement is still a song, where one that silently mutes itself is a bug
 * nobody can diagnose.
 */
function readPlay(v: unknown): boolean[] | undefined {
  if (!Array.isArray(v) || !v.length) return undefined
  return v.slice(0, MAX_BARS).map((x) => x !== false)
}

function readLayer(v: unknown, budget: number): SongLayer | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const inst =
    typeof o.instrument === 'string' && INSTRUMENT_IDS.has(o.instrument)
      ? (o.instrument as InstrumentId)
      : 'keys'
  const len = num(o.len, 0.1, 60, 2)
  if (!Array.isArray(o.events)) return null

  const raw: LoopEvent[] = []
  for (const e of o.events.slice(0, Math.min(MAX_EVENTS_PER_LAYER, budget))) {
    if (!e || typeof e !== 'object') continue
    const r = e as Record<string, unknown>
    if (typeof r.midi !== 'number' || !Number.isInteger(r.midi) || r.midi < 0 || r.midi > 127)
      continue
    if (typeof r.t !== 'number' || !Number.isFinite(r.t) || r.t < 0 || r.t > len) continue
    raw.push({ t: r.t, midi: r.midi, on: r.on === true })
  }
  if (!raw.some((e) => e.on)) return null

  /**
   * ⚠️ Normalised, not merely validated.
   *
   * Passing the events through the converter is what guarantees the result is playable: every
   * note-on gets a note-off, nothing lands on the loop boundary, and two notes of one pitch
   * cannot overlap. Checking the numbers alone would let a file through that is individually
   * valid and collectively a stuck note.
   */
  const events = toEvents(toNotes(raw, len), len)
  if (!events.some((e) => e.on)) return null

  return {
    instrument: inst,
    events,
    len,
    fx: readFx(o.fx),
    muted: o.muted === true,
    gain: typeof o.gain === 'number' ? num(o.gain, 0, MAX_GAIN, 1) : undefined,
    play: readPlay(o.play),
    plan: readPlan(o.plan),
    kind: readMark(o.kind) ?? undefined,
    lyrics: tidyLyrics(o.lyrics, MAX_BARS),
    wordsGain: typeof o.wordsGain === 'number' ? num(o.wordsGain, 0, MAX_GAIN, 1) : undefined,
  }
}

/** Read a song from anywhere. Returns null rather than throwing — a bad file is not a crash. */
export function readSong(v: unknown): Song | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  // ⚠️ Both forms, forever. Songs kept before the compact encoding existed are still in
  // people's libraries, and a reader that dropped them would quietly delete work.
  if (o.v === 2 || Array.isArray(o.l)) return readPacked(o)
  if (!Array.isArray(o.layers)) return null

  const layers: SongLayer[] = []
  let budget = MAX_EVENTS_TOTAL
  for (const raw of o.layers.slice(0, MAX_LAYERS)) {
    if (budget <= 0) break
    const l = readLayer(raw, budget)
    if (!l) continue
    budget -= l.events.length
    layers.push(l)
  }
  if (!layers.length) return null

  return {
    v: VERSION,
    name: typeof o.name === 'string' ? o.name.slice(0, MAX_NAME).trim() || 'Untitled' : 'Untitled',
    bpm: Math.round(num(o.bpm, 40, 200, 96)),
    bars: Math.round(num(o.bars, 1, MAX_BARS, 2)),
    layers,
  }
}

/**
 * The same song, small enough to live in a profile block.
 *
 * ⚠️ STORED AS NOTES, NOT EVENTS, and as flat numbers rather than objects. Measured on real
 * material, the readable form costs about 67 characters per note — `{"t":0.5,"midi":60,"on":true}`
 * twice over, once for the press and once for the release. A four-layer song of 192 notes came to
 * 12,800 characters, and the profile block limit is 4,000: a two-layer sketch of 64 notes already
 * did not fit.
 *
 * A note is a start, a pitch and a length, so three integers say everything: milliseconds, midi,
 * milliseconds. That is about 14 characters per note instead of 67, and it halves the count on
 * top of that by storing one note where there were two events.
 *
 *     4 layers, 192 notes    12,800 chars  →  ~2,700
 *
 * Integers rather than seconds-with-decimals for the same reason: "0.4833333333333333" is
 * eighteen characters of false precision for a moment nobody can hear the difference in.
 *
 * ⚠️ It goes back out through toEvents like every other path, so a compact song is subject to
 * exactly the same guarantees as a verbose one — pairing, the boundary rule, no overlaps. This is
 * a smaller way of writing the same thing down, not a second format with its own semantics.
 */
export type PackedSong = {
  v: 2
  name: string
  bpm: number
  bars: number
  /** layers: instrument, own length in ms, fx as five numbers, muted, notes as flat triples */
  l: Array<{
    i: string
    /** arrangement bitmask, one bit per bar (bar 32 is the sign bit); -1 means "every bar" */
    p: number
    /** how many bars that mask covers — see packSong; absent in files written before it */
    pb?: number
    /**
     * ⚠️ DECLARED LATE: packSong has always written these two and this type did not say so,
     * so reading it was a way to conclude that a layer's fader and its bar order are not saved.
     * They are — `v` is the gain in hundredths and `q` the plan with -1 for silence — and both
     * are read back by readPacked. Nothing changed but the sentence.
     */
    v?: number
    q?: number[]
    d: number
    /**
     * ⚠️ [echo, echoTime, space, vibrato, glide, tone] — and any future one goes on the END. A reader
     * takes these by position, so appending is invisible to an old file and inserting would
     * re-label every value after it.
     */
    f: [number, number, number, number, number, number]
    m: 0 | 1
    /** which picker owns it, as the live id's tag — see patternMark.ts */
    k?: string
    /** the words it sings, one line per song bar — see SongLayer.lyrics; absent when none */
    w?: string[]
    /** how loud they are sung, in hundredths like `v` — absent at 1, the common case */
    wv?: number
    n: number[]
  }>
}

export function packSong(song: Song): PackedSong {
  return {
    v: 2,
    name: song.name,
    bpm: song.bpm,
    bars: song.bars,
    l: song.layers.map((layer) => {
      const notes = toNotes(layer.events, layer.len)
      const n: number[] = []
      for (const note of notes) {
        n.push(Math.round(note.t * 1000), note.midi, Math.round(note.dur * 1000))
      }
      // ⚠️ the mask packs to ONE NUMBER — a bit per bar. Thirty-two booleans as JSON is
      // "[true,false,...]" at ~6 characters each; as an integer it is at most ten.
      let mask = 0
      if (layer.play)
        for (let i = 0; i < layer.play.length && i < MAX_BARS; i++)
          if (layer.play[i]) mask |= 1 << i
      return {
        i: layer.instrument,
        p: layer.play ? mask : -1,
        /**
         * ⚠️ HOW LONG THE MASK IS, because the bits alone cannot say. A trailing `false` and an
         * absent entry are the same bit, and they do NOT mean the same thing: the scheduler
         * checks `bar < play.length` before consulting it, so a bar past the end PLAYS. That is
         * deliberate and setBars depends on it — "going 2 -> 4 fill the new bars" is exactly a
         * mask shorter than the loop.
         *
         * Without this, every saved mask came back 32 long and every bar past its real end came
         * back silent. So a two-bar arrangement grown to four sounded right until you saved it,
         * and lost bars three and four on the way back in — a song quietly shorter than the one
         * you kept.
         *
         * ⚠️ AN ABSENT KEY STILL READS, which is what makes it safe to add. A client that has
         * not seen this field ignores it and gets what it got before; a file written before it
         * existed falls back to the song's own bar count, which is the length the mask was built
         * with unless somebody has since changed it.
         */
        pb: layer.play ? layer.play.length : undefined,
        /* ⚠️ as hundredths, and only when it differs from 1 — an absent key is the common case */
        v: layer.gain !== undefined ? Math.round(layer.gain * 100) : undefined,
        /* ⚠️ -1 for silence, so the whole arrangement is one array of small integers. Absent
           when nobody has arranged this layer, which is the common case and costs nothing. */
        q: layer.plan ? layer.plan.map((x) => (x == null ? -1 : x)) : undefined,
        d: Math.round(layer.len * 1000),
        /* ⚠️ glide is APPENDED, never inserted. This array is positional, so a fifth entry is
           invisible to an older reader and a missing one simply defaults — where putting it in
           the middle would silently turn every saved song's reverb into its vibrato. */
        f: [
          layer.fx.echo,
          layer.fx.echoTime,
          layer.fx.space,
          layer.fx.vibrato,
          layer.fx.glide,
          /* ⚠️ APPENDED, like glide before it. Positional, so a sixth entry is invisible to an
             older reader and its absence simply defaults — where inserting it would silently
             relabel every value after it. */
          layer.fx.tone,
        ].map((x) => Math.round(x * 100) / 100) as [number, number, number, number, number, number],
        m: layer.muted ? 1 : 0,
        k: layer.kind,
        w: tidyLyrics(layer.lyrics, MAX_BARS),
        wv: layer.wordsGain !== undefined ? Math.round(layer.wordsGain * 100) : undefined,
        n,
      }
    }),
  }
}

/** Read the compact form. Same caps and the same normaliser as the verbose one. */
function readPacked(v: Record<string, unknown>): Song | null {
  if (!Array.isArray(v.l)) return null
  const layers: SongLayer[] = []
  let budget = MAX_EVENTS_TOTAL
  for (const raw of v.l.slice(0, MAX_LAYERS)) {
    if (budget <= 0) break
    if (!raw || typeof raw !== 'object') continue
    const o = raw as Record<string, unknown>
    if (!Array.isArray(o.n)) continue
    const len = num(o.d, 100, 60000, 2000) / 1000
    const inst = typeof o.i === 'string' && INSTRUMENT_IDS.has(o.i) ? (o.i as InstrumentId) : 'keys'
    const fxArr = Array.isArray(o.f) ? o.f : []
    const fx: Fx = {
      echo: num(fxArr[0], 0, 1, 0),
      echoTime: num(fxArr[1], 0, 1, 0.26),
      space: num(fxArr[2], 0, 1, 0),
      vibrato: num(fxArr[3], 0, 1, 0),
      /* absent in songs saved before glide existed, which is exactly what the default is for */
      glide: num(fxArr[4], 0, 1, 0),
      /* a file written before Tone existed has five entries; undefined defaults to neutral */
      tone: num(fxArr[5], 0, 1, 0.5),
    }
    // ⚠️ budget is in EVENTS and each note becomes two, so the triple count is halved against it
    const notes: Note[] = []
    const cap = Math.min(MAX_EVENTS_PER_LAYER, budget) / 2
    for (let i = 0; i + 2 < o.n.length && notes.length < cap; i += 3) {
      const t = o.n[i]
      const midi = o.n[i + 1]
      const dur = o.n[i + 2]
      if (typeof t !== 'number' || typeof midi !== 'number' || typeof dur !== 'number') continue
      if (!Number.isFinite(t) || !Number.isFinite(midi) || !Number.isFinite(dur)) continue
      if (!Number.isInteger(midi) || midi < 0 || midi > 127) continue
      if (t < 0 || t > 60000 || dur <= 0) continue
      notes.push({ midi, t: t / 1000, dur: dur / 1000 })
    }
    if (!notes.length) continue
    const events = toEvents(notes, len)
    if (!events.some((e) => e.on)) continue
    budget -= events.length
    const bits = typeof o.p === 'number' && Number.isInteger(o.p) ? o.p : -1
    /* ⚠️ its own length when the file carries one, and the song's bars when it does not — see
       the note on `pb`. 32 was the old fallback and is what silenced the bars past the mask. */
    const span =
      typeof o.pb === 'number' && Number.isInteger(o.pb) && o.pb > 0
        ? Math.min(MAX_BARS, o.pb)
        : Math.round(num(v.bars, 1, MAX_BARS, 2))
    const play =
      /* ⚠️ ONLY -1 IS "EVERY BAR". Bar 32 is the sign bit — `1 << 31` is negative — so a mask
         with bar 32 playing has always been stored as a negative number, and reading every
         negative as "no mask" brought its silent bars back playing. Any other negative is a
         mask with its top bit set, and `&` reads it as one; this also repairs every song already
         saved that way. All 32 bits set is -1 too, and "every bar" is what that means anyway. */
      bits === -1 ? undefined : Array.from({ length: span }, (_, i) => (bits & (1 << i)) !== 0)
    // ⚠️ -1 back to null, and every entry re-checked: this is a file, not our own memory
    const plan = Array.isArray(o.q)
      ? o.q
          .slice(0, MAX_BARS)
          .map((x) =>
            typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.round(x) : null,
          )
      : undefined
    const gain =
      typeof o.v === 'number' && Number.isFinite(o.v) ? num(o.v / 100, 0, MAX_GAIN, 1) : undefined
    const wordsGain =
      typeof o.wv === 'number' && Number.isFinite(o.wv)
        ? num(o.wv / 100, 0, MAX_GAIN, 1)
        : undefined
    layers.push({
      instrument: inst,
      events,
      len,
      fx,
      muted: o.m === 1,
      gain,
      play,
      plan,
      kind: readMark(o.k) ?? undefined,
      lyrics: tidyLyrics(o.w, MAX_BARS),
      wordsGain,
    })
  }
  if (!layers.length) return null
  return {
    v: VERSION,
    name: typeof v.name === 'string' ? v.name.slice(0, MAX_NAME).trim() || 'Untitled' : 'Untitled',
    bpm: Math.round(num(v.bpm, 40, 200, 96)),
    bars: Math.round(num(v.bars, 1, MAX_BARS, 2)),
    layers,
  }
}

/** How many notes are in it — for a UI that wants to say "3 layers · 48 notes". */
export function songNotes(s: Song): number {
  return s.layers.reduce((n, l) => n + l.events.filter((e) => e.on).length, 0)
}

/**
 * Give a song's layers the ids the sequencer wants.
 *
 * ⚠️ Fresh ids every time, rather than ids stored in the file. A layer id is a key in the live
 * `sounding` map and in every scheduled voice id; loading the same song twice, or dropping one
 * loop into a song that already came from the same file, would otherwise produce two layers
 * claiming the same identity — and releasing one would silence the other.
 */
/**
 * A song back into layers the looper can hold.
 *
 * ⚠️ EVERY FIELD THE FORMAT CARRIES, and two of them were being dropped here. `gain` and
 * `plan` are written by toSong, survive packSong, and are read back by readSong — and then this,
 * the last step before the layers reach the looper, quietly left them behind. So opening a saved
 * song lost every layer's volume and the order its bars were arranged in: the file was right the
 * whole time, and the loss happened on the way in.
 *
 * It reads as the save having failed, which is the worst version of this bug — you go back and
 * re-do the mix rather than suspecting the loader.
 */
export function songToLayers(s: Song): Layer[] {
  const stamp = Date.now()
  /**
   * ⚠️ THE TAG GOES BACK ONTO THE ID, WHICH IS THE ONLY PLACE THE PICKERS LOOK. Fresh ids are
   * still minted for the reason above — two copies of one song must not claim the same identity
   * — and the tag rides along so the room knows which layer is the chords, the beat and the
   * bass. Without it, a kept song opened with its pickers blank, its Bass button disabled, and
   * the next progression pick ADDING a second pad instead of swapping the first.
   *
   * `uniqueMarks` hands each mark out at most once: a file can carry two layers both claiming
   * `-chords:`, which nothing the app writes can produce and which would put two pads on
   * different progressions underneath each other. The second keeps its notes and loses its tag.
   */
  const tags = uniqueMarks(s.layers.map((l) => l.kind))
  return s.layers.map((l, i) => ({
    id: `${stamp}-${i}${tags[i] ?? ''}`,
    instrument: l.instrument,
    events: l.events,
    muted: l.muted,
    fx: l.fx,
    len: l.len,
    gain: l.gain,
    play: l.play,
    plan: l.plan,
    /* ⚠️ the words too — the last step before the looper is where `gain` and `plan` were once
       lost, and a lyric left behind here would be a song that opens without its words */
    ...(l.lyrics ? { lyrics: l.lyrics } : {}),
    ...(l.wordsGain !== undefined ? { wordsGain: l.wordsGain } : {}),
  }))
}
