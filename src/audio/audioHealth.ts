import { sharedCtx } from './context'
import { readFloatWave } from './audioTap'
import { clipScan, coverage } from './clipScan'
import { volume } from './mixer'
import { limiterReduction, liveVoices, noteCounts, preLimitPeak, resetNoteCounts } from './synth'

/**
 * Is the sound actually broken, and in which of the two ways?
 *
 * ⚠️ THIS EXISTS BECAUSE CRACKLING CANNOT BE DEBUGGED BY DESCRIPTION. "Crackling" and "popping"
 * name a symptom with two completely different causes, and the fix for one does nothing for the
 * other:
 *
 *   CLIPPING   the signal goes past what the output can represent and the peaks are flattened.
 *              Shows up as `clipped` climbing while `peak` sits at 1. A mixing problem.
 *   DROPOUTS   the audio thread misses its deadline and the buffer it was filling goes out
 *              half-written. Shows up as `dropped` climbing, with peak nowhere near 1. A
 *              machine-is-too-busy problem, and no amount of envelope work will touch it.
 *
 * Both were measured to zero on the development machine while the fault was plainly audible on a
 * phone — which is the whole reason this is in the page rather than in a test. The device that has
 * the problem has to be the device that does the measuring.
 *
 * ON BY DEFAULT, and turned off with ?audio_debug=0. It earned that: four separate audio faults
 * this week were each found by a number rather than by reasoning, and the one that took longest
 * was the one nobody could measure on the device that had it.
 */

export type AudioHealth = {
  /** how far ahead the hardware buffer runs, in ms — the headroom the audio thread has */
  bufferMs: number
  bufferFrames: number
  sampleRate: number
  /** render quanta the audio thread failed to deliver on time since the last read */
  dropped: number
  /** times the gap between quanta was more than a quantum and a half */
  gaps: number
  /**
   * Loudest sample seen since the last read. Can exceed 1.
   *
   * ⚠️ IT WAS A 4.3% SAMPLE OF 8-BIT DATA, AND BOTH HALVES OF THAT HID A REAL MISS. It used to
   * be read once per call from the tap's 2048 BYTES — 43ms out of every second at 48kHz, and a
   * byte mapping that saturates at 255. Measured on ONE unchanging drum loop across six
   * consecutive reads: 0.117, 0.625, 0.055, 0.531, 0.109, 0.828, while preMax sat still at 0.819
   * the whole time.
   *
   * ⚠️ AND ON 6 Nov 2026 IT MISSED CLIPPING OUTRIGHT. Four backing layers with every fader at
   * maximum: dense float sampling found a peak of **1.100** with 0.004% of samples past full
   * scale, while this strip read `clip ~0 · out ~0.898` through the same run. Bytes could not
   * have shown 1.100 at any sampling rate — see readFloatWave in audioTap.
   *
   * ⚠️ AND THE 1.100 IS A MEASURED CLAIM WITH A DATE ON IT, falsified a day later by a change in
   * a different file. The ducking fix of 7 Nov put the layer faders into the polyphony sum, so a
   * hot layer now ducks instead of leaning on the limiter: the identical four-layers-at-maximum run
   * reads **1.0287** with 4 windows past full scale where it read 1.1507 with 20 the same morning.
   * What the paragraph above is ABOUT is unaffected — bytes still cannot report a peak over 1, and
   * that is why this reads floats — but do not expect 1.100 back from that configuration. See
   * docs/2026-11-07-the-sum-and-the-signal.md.
   *
   * Both are fixed here rather than in a worklet, which is what the note that used to sit below
   * proposed: the 20Hz sampler that already latches `preMax` scans this too, taking coverage
   * from 4.3% to about 85%, and it reads floats. What is left is the 15% between windows, which
   * is why peakMax is still the figure to trust after the fact.
   */
  peak: number
  /**
   * Samples past full scale — genuinely clipped, not merely loud.
   *
   * ⚠️ THE OLD TEST WAS `>= 0.985` AND IT WAS A PROXY, not a definition: bytes saturate, so a
   * sample at 1.0 and one at 1.5 arrived identical and the only askable question was "is the top
   * flat". That is wrong in both directions — a clean sine peaking at 0.99 was counted, and a mix
   * 10% through the roof read as 0.992. With floats the real question is askable, so clipScan.ts
   * asks it and a test pins the answer.
   *
   * ⚠️ MEASURED WHERE THE LIMITER LEAVES IT, WHICH IS BEFORE YOUR VOLUME. The tap forks off ahead
   * of the instrument fader on purpose (see mixer.ts on why the picture must not follow the
   * knob), so this says the mix came out of the limiter past full scale — not that your speakers
   * got it. At the default volume of 0.7 a peak of 1.10 reaches the converter at 0.77 and nothing
   * clips. Left that way deliberately: a limiter overshooting is a fact about the signal chain
   * and worth seeing, while a figure that moved when you touched the volume slider would be a
   * latched total nobody could reason about.
   *
   * ⚠️ AND THE VERDICT IS NOT THIS NUMBER ANY MORE (22 Dec 2026). Four notes struck together on
   * Keys leave the limiter at 1.01, so one ordinary chord put CLIPPING over the room in red for the
   * rest of the visit, about a sound that reached the speakers at 0.71. This still counts what it
   * always counted; `worst` says CLIPPING for `clippedHeard`.
   */
  clipped: number
  /** notes actually started and stopped at the synth since the last read */
  on: number
  off: number
  /** voices sounding right now — holding one key should read 1 */
  voices: number
  /** ⚠️ LATCHED TOTALS. A dropout lasts a few milliseconds and the per-second figures are back to
   *  zero long before anybody looks up from the keyboard, which is exactly what "I can't tell for
   *  sure" means. These only ever climb, so a glance after the fact still tells the story. */
  droppedTotal: number
  clippedTotal: number
  /** the ones still past full scale once your volume has been applied, as it stood at the time */
  clippedHeard: number
  peakMax: number
  /** ms the audio clock has fallen behind the wall clock since the strip started — real dropouts */
  driftMs: number
  /** loudest sample ARRIVING at the limiter — can exceed 1, and the only honest level here */
  preMax: number
  /** dB the limiter is pulling off right now — 0 is idle, negative is working */
  reduction: number
  /** the most it has pulled off since the strip started */
  reductionWorst: number
  /** the worst thing seen since the strip started, not just in the last second */
  worst: 'clean' | 'DROPOUTS' | 'CLIPPING' | 'LIMITING'
  /** the limiter is leaning on the mix as it is NOW, or was a few seconds ago — see SQUASH_FOR_MS */
  squashed: boolean
}

/** this much reduction is being leant on; -1dB is nothing and happens on any loud chord */
export const SQUASH_DB = -3
/**
 * How long one squash is worth mentioning.
 *
 * ⚠️ THE ADVICE IS TO PULL A PART DOWN, SO PULLING ONE DOWN HAS TO END IT. The sentence was shown
 * from `worst`, which only ever climbs, so it stayed for the rest of the visit whatever the faders
 * did, and came back with the room when nothing was playing at all. Long enough that a song with
 * one loud place in its loop does not blink it on and off.
 */
export const SQUASH_FOR_MS = 8000

export function stillSquashed(at: number | null, now: number): boolean {
  return at !== null && now - at < SQUASH_FOR_MS
}

let reductionWorst = 0
/** when the limiter last pulled SQUASH_DB or more, or null if it has not */
let squashedAt: number | null = null
/**
 * ⚠️ SAMPLED FAST, NOT ONCE A SECOND. readHealth is polled at 1Hz, so it saw the limiter at one
 * instant per second and missed everything between — and limiting on a note lasts tens of
 * milliseconds. That is why the strip read "squash 0dB" on patches that were audibly crackling.
 */
let fastTimer = 0
let preMax = 0

/**
 * The audio clock against the wall clock — the only pair that diverges when the thread stalls.
 *
 * ⚠️ THE WORKLET'S OWN DROPOUT COUNTER COULD NEVER FIRE. It measured `elapsed` as
 * `currentTime - t0`, but currentTime inside a worklet advances one quantum BECAUSE process()
 * ran, so expected always equalled counted. Its `gaps` test had the same defect. That is why the
 * strip read "late 0" through audible trouble.
 *
 * ⚠️ AND MY FIRST REPLACEMENT WAS ALSO WRONG — it climbed on a silent page with nothing playing.
 * It summed every sample's excess into a running total, so two things accumulated that are not
 * dropouts: timer jitter above the floor, and genuine CLOCK SKEW. A sound card's crystal is not
 * the system clock's; a hundred parts per million is ordinary, and that alone is six milliseconds
 * a minute climbing for ever. "It goes up and up without touching a key" is exactly that shape.
 *
 * So this measures divergence WITHIN A SHORT WINDOW and keeps the worst one, rather than adding
 * windows together. Skew over two seconds is a fifth of a millisecond and invisible; a stall of
 * any real size lands inside one window and shows in full. Jitter cancels instead of banking,
 * because both clocks are read at the same instant and the window restarts from scratch.
 */
let baseWall = 0
let baseAudio = 0
let driftWorst = 0
/** How long a window runs before it restarts — short enough that clock skew cannot build up. */
const DRIFT_WINDOW_MS = 2000
/**
 * Below this is jitter and quantisation on currentTime, not lost audio.
 *
 * ⚠️ AND THAT IS A REAL LIMIT, NOT A TUNING CHOICE. A dropout big enough to click is five to ten
 * milliseconds, which is BELOW what this method can resolve — so "late 0" does not mean "no
 * dropouts", it means "none longer than about 15ms". Tried at 6ms over 500ms windows and it
 * reported 16.5ms on a completely healthy idle context: `ctx.currentTime` is only refreshed to
 * the main thread per render quantum and goes stale by several milliseconds whenever that thread
 * is busy, while performance.now() does not, and the difference looks exactly like lost audio.
 *
 * Kept honest at 15ms rather than made sensitive and wrong. To rule out short dropouts, change
 * the buffer instead — see the audio_latency override in context.ts — because a meter that
 * cannot see them cannot clear them either.
 */
const DRIFT_FLOOR_MS = 15
/**
 * How the post-limiter scan is sampled, as two constants rather than two literals and a
 * sentence — `scanCoverage()` below turns them into the figure the strip shows, so the claim on
 * screen cannot drift from the cadence that produces it.
 *
 * 2048 is the analyser's own fftSize and not a choice; 50ms is the sampler that already exists
 * for the limiter.
 */
const SCAN_WINDOW = 2048
const SCAN_EVERY_MS = 50

/** What fraction of the audio the scan actually looks at, 0..1, at this context's rate. */
export function scanCoverage(rate: number): number {
  return coverage(SCAN_WINDOW, SCAN_EVERY_MS, rate)
}

let node: AudioWorkletNode | null = null
/** what plugs it into the speakers, silently: see startHealth */
let mute: GainNode | null = null
let expectedFrom = 0
let counted = 0
let gapCount = 0
let peak = 0
let clipped = 0
let scratch: Float32Array | null = null
let droppedTotal = 0
let clippedTotal = 0
let clippedHeard = 0
let peakMax = 0

/**
 * ⚠️ Counts its OWN calls rather than timing them from the main thread. process() runs once per
 * 128 frames on the audio thread; comparing how many actually happened against how many the clock
 * says should have is the only honest measure of a missed deadline, and it cannot be faked by a
 * main thread that is itself stuttering.
 */
/* ⚠️ AND IT HAS TO BE TOLD TO STOP (21 Dec 2026). A processor whose process() answers true is kept
   running by the browser whether or not anything still holds or hears its node, so disconnecting it
   was not enough: after five mounts of the room, five of these were still counting every block on
   the home page. Answering false is the only way one ends. */
export const WORKLET = `
class H extends AudioWorkletProcessor {
  constructor () { super(); this.n = 0; this.t0 = currentTime; this.gaps = 0; this.last = currentTime
    this.on = true
    this.port.onmessage = (e) => {
      if (e.data === 'stop') { this.on = false; return }
      this.port.postMessage({ n: this.n, elapsed: currentTime - this.t0, gaps: this.gaps })
      this.n = 0; this.gaps = 0; this.t0 = currentTime
    } }
  process () {
    const dt = currentTime - this.last; this.last = currentTime
    if (this.n > 0 && dt > (128 / sampleRate) * 1.5) this.gaps++
    this.n++; return this.on
  }
}
registerProcessor('audio-health', H)
`

/**
 * ⚠️ TURNED ON FROM THE URL as well as from storage, because the device that has the problem is a
 * phone and a phone has no console. `?audio_debug=1` sticks it in storage so it survives the
 * navigation, and `?audio_debug=0` clears it again; asking somebody to open devtools on a handset
 * is asking them not to bother.
 */
/**
 * The investigation tools — the bare test tones, the tick catcher, the buffer selector and the
 * console handle on the synth.
 *
 * ⚠️ SEPARATE FROM THE STRIP, and off unless asked for. The strip is a status line that earned
 * being on by default: it is one row of numbers and it has found real faults. What got added
 * during the crackle hunt is different — half a dozen buttons that play bare sine waves, reload
 * the page to change the audio buffer, and hang noteOn/noteOff on `window`. That is a workbench,
 * and a workbench does not belong in a room Evan's friends walk into.
 *
 * `localStorage.audio_lab = '1'` brings it back, and everything in it still works.
 */
export function labOn(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('audio_lab')
    if (q === '1') localStorage.setItem('audio_lab', '1')
    if (q === '0') localStorage.removeItem('audio_lab')
    return localStorage.getItem('audio_lab') === '1'
  } catch {
    return false
  }
}

export function healthOn(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('audio_debug')
    if (q === '1') localStorage.setItem('audio_debug', '1')
    if (q === '0') localStorage.setItem('audio_debug', '0')
    // ⚠️ ON unless explicitly turned off. What it costs is one counter incremented per 128-frame
    // quantum on the audio thread, and one scan of 2048 bytes a second on the main one — far
    // below anything either thread will notice. What it buys is that the next time something
    // sounds wrong the answer is already on screen instead of a week of guessing.
    return localStorage.getItem('audio_debug') !== '0'
  } catch {
    return false
  }
}

/** the start in flight, so a second caller waits on it rather than starting another */
let starting: Promise<boolean> | null = null
/** somebody has the strip open; a start that finishes after they left must not build anything */
let wanted = false
/**
 * The context the worklet has been loaded into.
 *
 * ⚠️ ONCE PER CONTEXT, NOT ONCE PER VISIT. The context is the whole site's and outlives the room
 * (context.ts), and a name can be registered in it once. Every visit after the first loaded the
 * module again from a new blob, its `registerProcessor` threw inside the worklet, and the console
 * got a bare "Uncaught" pointing at a blob: address.
 */
let loadedInto: AudioContext | null = null

/**
 * Start measuring. Safe to call twice, at once as well as one after the other; does nothing
 * unless the flag is on.
 *
 * ⚠️ "SAFE TO CALL TWICE" WAS ONLY TRUE IN TURN (15 Nov 2026). `node` is set after the worklet
 * module has loaded, so a second call made while the first was still loading it got past the
 * guard and loaded it again, and the worklet's second `registerProcessor('audio-health')` threw.
 * Firefox reports that as a page error on every visit to the room; a mount that runs its effect
 * twice is enough to cause it. A second caller now waits on the first.
 */
export function startHealth(): Promise<boolean> {
  if (!healthOn()) return Promise.resolve(!!node)
  wanted = true
  if (node) return Promise.resolve(true)
  starting ??= begin().finally(() => {
    starting = null
  })
  /* a start that was stopped as soon as it had built is no meter for whoever asked after that */
  return starting.then((ok) => (ok && wanted && !node ? startHealth() : !!node))
}

async function begin(): Promise<boolean> {
  try {
    /* inside the try: where there is no Web Audio, building the context is what throws */
    const ctx = sharedCtx()
    if (loadedInto !== ctx) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
      try {
        await ctx.audioWorklet.addModule(url)
      } finally {
        URL.revokeObjectURL(url)
      }
      loadedInto = ctx
    }
    /* left while it was loading: a meter built now would run its timer for the rest of the visit */
    if (!wanted) return false
    /* the totals are "since the strip started", and this is it starting */
    resetHealth()
    node = new AudioWorkletNode(ctx, 'audio-health')
    /**
     * ⚠️ Connected to the destination through a SILENT gain, because a node whose output reaches
     * nothing is never pulled and its process() is never called — the first version of this
     * measured a flat zero for exactly that reason and looked like perfect health.
     */
    mute = ctx.createGain()
    mute.gain.value = 0
    node.connect(mute).connect(ctx.destination)
    /* 20Hz: often enough to catch a note's worth of limiting, far too cheap to notice */
    /**
     * ⚠️ NOTHING IS LATCHED FOR THE FIRST SECOND. `reduction` is a relaxing envelope, not an
     * instantaneous fact — it reads about -13dB the moment a compressor is created and needs
     * roughly 800ms of quiet to unwind. Latching during that window produced readings like
     * "squash -16.5dB" beside "in 0.341", which cannot both be true: the threshold is 0.708, so
     * an input peaking at 0.341 causes no reduction at all. The number was the compressor waking
     * up, and it made a working meter look broken and a broken one look meaningful.
     *
     * ⚠️ AND THIS SECOND IS THE STRIP'S, NOT THE COMPRESSOR'S, so it never covered the case it was
     * written for: the synth makes its limiter at the first note, which is later than that. The
     * limiter's own first second is left out where the figure is read, in `limiterReduction`.
     */
    const armedAt = performance.now() + 1000
    fastTimer = window.setInterval(() => {
      const p = preLimitPeak()
      if (p > preMax) preMax = p
      /**
       * ⚠️ THE POST-LIMITER SCAN RIDES THIS TIMER TOO, and that is the whole repair. It used to
       * happen once per readHealth — 1Hz — which is 2048 samples out of 48,000 and therefore a
       * meter that could honestly only say "none seen". At 50ms the same window covers 85% of
       * the audio, for one more array scan twenty times a second.
       *
       * ⚠️ AND IT IS SCANNED EVEN DURING THE ARMING SECOND, unlike the limiter reduction below.
       * The guard there exists because `reduction` is a relaxing envelope that reads -13dB on a
       * compressor that has only just been built; a PEAK has no such warm-up — it is whatever
       * arrived — so skipping the first second would only lose real samples.
       */
      if (!scratch) scratch = new Float32Array(SCAN_WINDOW)
      if (readFloatWave('instrument', scratch)) {
        const s = clipScan(scratch, peak)
        peak = s.peak
        clipped += s.over
        if (s.over) clippedHeard += clipScan(scratch, 0, 1 / volume('instrument')).over
      }
      if (performance.now() < armedAt) return
      const r = limiterReduction()
      if (p > 0.02 && r < reductionWorst) reductionWorst = r
      if (p > 0.02 && r <= SQUASH_DB) squashedAt = performance.now()
    }, SCAN_EVERY_MS)
    node.port.onmessage = (e: MessageEvent) => {
      const d = e.data as { n: number; elapsed: number; gaps: number }
      const should = Math.round((d.elapsed * ctx.sampleRate) / 128)
      counted = d.n
      expectedFrom = should
      gapCount = d.gaps
    }
    return true
  } catch {
    node = null
    return false
  }
}

/** Clear the latched totals, for measuring one thing at a time. */
export function resetHealth() {
  droppedTotal = 0
  clippedTotal = 0
  clippedHeard = 0
  peakMax = 0
  reductionWorst = 0
  squashedAt = null
  driftWorst = 0
  preMax = 0
  baseWall = 0
  resetNoteCounts()
}

export function stopHealth() {
  wanted = false
  if (fastTimer) {
    window.clearInterval(fastTimer)
    fastTimer = 0
  }
  try {
    node?.port.postMessage('stop')
    node?.disconnect()
    /* ⚠️ THE SILENT GAIN TOO: it is the one plugged into the speakers, and the context is the site's
       own and never closes, so each visit to the room left another for the browser to keep pulling */
    mute?.disconnect()
  } catch {
    /* already gone */
  }
  node = null
  mute = null
}

/**
 * Take a reading. Ask about once a second — each call resets the worklet's counters, so a faster
 * poll measures a shorter window and a slower one a longer.
 *
 * ⚠️ NULL WHERE THERE IS NO WEB AUDIO TO READ, and that is the whole answer there: nothing plays,
 * so there is no health to report. Some browsers have none at all (WebKit builds without it,
 * locked-down webviews), and the strip is on by default and asks once a second, so building the
 * context here used to throw `new Ctor()` into the page every second the room was open.
 */
export function readHealth(): AudioHealth | null {
  let ctx: AudioContext
  try {
    ctx = sharedCtx()
  } catch {
    return null
  }
  /* ⚠️ NO SCAN HERE ANY MORE. It used to read the tap once per call, which is where the 4.3%
     came from; the 20Hz sampler in startHealth does it now and this only reports what it
     latched. One consequence worth knowing: with the strip stopped, `peak` and `clipped` stay
     at zero rather than giving a one-window answer — which is the honest reading, because
     nothing was watching. */
  const dropped = Math.max(0, expectedFrom - counted)
  droppedTotal += dropped
  clippedTotal += clipped
  if (peak > peakMax) peakMax = peak
  /**
   * ⚠️ sampled once per read, so this is the limiter's state at THIS instant rather than the
   * worst of the last second — a fast stab can slip between two reads. The latched worst is what
   * to trust after the fact, exactly like clippedTotal.
   *
   * ⚠️ ONLY LATCHED WHILE SOMETHING IS AUDIBLE, and that guard is load-bearing. `reduction` is a
   * relaxing envelope, not an instantaneous fact: measured, it reads -13.5dB the moment a
   * compressor is created and takes about 800ms of silence to unwind toward zero. Latching it
   * unguarded would light up LIMITING on a silent page before a note was played — the same
   * "meter that always says something" failure as the clip counter that could never fire.
   */
  /* the 20Hz sampler above does the latching; this is only for the "now" line */
  const reduction = limiterReduction()

  /* both clocks read at the same instant, so lateness cancels and only lost audio remains */
  const wall = performance.now()
  const audio = ctx.currentTime
  if (ctx.state !== 'running') {
    baseWall = 0
  } else if (!baseWall) {
    baseWall = wall
    baseAudio = audio
  } else {
    const behind = wall - baseWall - (audio - baseAudio) * 1000
    /* ⚠️ a window left open for longer than a window says nothing: a sleeping laptop stops one
       clock and not the other, a hidden tab reads once a minute, and both came back as DROPOUTS */
    const stale = wall - baseWall > DRIFT_WINDOW_MS * 3
    if (!stale && behind > DRIFT_FLOOR_MS && behind > driftWorst) driftWorst = behind
    if (wall - baseWall > DRIFT_WINDOW_MS) {
      baseWall = wall
      baseAudio = audio
    }
  }
  const out: AudioHealth = {
    bufferMs: +(ctx.baseLatency * 1000).toFixed(1),
    bufferFrames: Math.round(ctx.baseLatency * ctx.sampleRate),
    sampleRate: ctx.sampleRate,
    dropped,
    gaps: gapCount,
    peak: +peak.toFixed(3),
    clipped,
    on: noteCounts.on,
    off: noteCounts.off,
    voices: liveVoices(),
    droppedTotal,
    clippedTotal,
    clippedHeard,
    peakMax: +peakMax.toFixed(3),
    driftMs: Math.round(driftWorst),
    preMax: +preMax.toFixed(3),
    reduction: +reduction.toFixed(1),
    reductionWorst: +reductionWorst.toFixed(1),
    /* ⚠️ LIMITING ranks below the other two but above clean, because it is the one that was
       invisible. A dropout or a genuine clip is a worse fault; a limiter leaning on the mix is
       the one that produced a year of "it crackles" with a strip that said everything was fine.
       -1dB is nothing and happens on any loud chord; -3 is being leant on. */
    worst:
      clippedHeard > 0
        ? 'CLIPPING'
        : /* ⚠️ droppedTotal is NOT consulted, deliberately. It comes from the worklet counter
             that compares currentTime against itself and is therefore always zero — but it was
             still in this condition after the display moved to the drift figure, so the strip
             could read "DROPOUTS · late 0ms": a verdict from a dead counter next to a number
             that disagreed with it. Only the measure that can actually fire decides. */
          /* ⚠️ the VERDICT needs more than the floor. Reported repeatedly as
             "DROPOUTS · late 18ms" on a machine that was not dropping anything — 18ms is barely
             over a 15ms floor that exists to absorb currentTime's own staleness, and this method
             cannot resolve the 5-10ms dropouts that actually click anyway. Showing the number is
             honest; shouting DROPOUTS at it is not. */
          driftWorst > 40
          ? 'DROPOUTS'
          : reductionWorst <= SQUASH_DB
            ? 'LIMITING'
            : 'clean',
    squashed: stillSquashed(squashedAt, wall),
  }
  node?.port.postMessage('read')
  peak = 0
  clipped = 0
  resetNoteCounts()
  return out
}
