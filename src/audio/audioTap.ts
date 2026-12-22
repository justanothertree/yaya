/**
 * One place to ask "what does the audio look like right now".
 *
 * ⚠️ A REGISTRY, NOT A SECOND AUDIO GRAPH. The call already builds analysers — one on the mic for
 * the speaking indicator, one per peer — and the ringtone has its own context. A visualiser that
 * opened its own AudioContext and re-tapped those streams would be a second graph running beside
 * the first, and on Safari a second context is a real cost rather than a bookkeeping detail.
 * Producers publish the node they already have; consumers read it. Nothing here creates audio.
 *
 * ⚠️ And nothing here KEEPS a source alive. The registry holds a reference to a node the producer
 * owns, and the producer removes it on teardown. If a consumer outlives a call it simply finds
 * nothing under that id, which is the correct answer rather than a stale buffer.
 *
 * Reads are pull-based, from whatever animation frame the consumer is already running. A
 * push-based tap would mean this module owning a loop that runs whether or not anyone is looking,
 * which is the thing every other effect on this site is careful not to do.
 */

export type TapId = 'mic' | 'peers' | 'ring' | 'local' | 'music' | 'shared' | 'instrument'

export type TapInfo = {
  id: TapId
  label: string
  /**
   * In the registry for the rest of the visit once it exists, sounding or not — so for this one
   * "live" cannot answer "is anything playing". See `countsAsPlaying`.
   */
  standing?: true
  /**
   * In the registry long after it has gone quiet, so "live" does not mean "playing" for this one
   * either — but it really does play, so it is listened to. See `usePlayingTaps`.
   */
  lingers?: true
}

/** Every source a consumer could offer, whether or not it is live right now. */
export const TAPS: TapInfo[] = [
  { id: 'mic', label: 'Your mic' },
  { id: 'peers', label: 'Everyone else' },
  // Standing: ringtone.ts `audio()` registers this bus at the visit's first pointerdown or keydown
  // (App arms it for everybody) and never takes it away, because it is the ring's only way out.
  { id: 'ring', label: 'Ringtone', standing: true },
  // Separate from 'mic' on purpose: that one is the call's own analyser and disappears when the
  // call ends. This is a mic opened by whoever wanted to watch it, and it must not be torn down
  // by somebody else hanging up.
  { id: 'local', label: 'This mic' },
  // A file you picked, played here. Never uploaded — see musicSource.ts.
  { id: 'music', label: 'Music' },
  // Whatever another tab or window is playing, via screen share with audio ticked.
  { id: 'shared', label: 'Tab audio' },
  // The instrument room's synth — registers itself the moment a note is played, in that room or
  // any other, and goes only when the Instrument room unmounts (see `lingers`).
  { id: 'instrument', label: 'Instrument', lingers: true },
]

const sources = new Map<TapId, AnalyserNode>()
const listeners = new Set<() => void>()

function publish() {
  for (const fn of listeners) fn()
}

/** Producers call this with a node they already own. Passing null removes it. */
export function registerTap(id: TapId, node: AnalyserNode | null) {
  if (node) sources.set(id, node)
  else sources.delete(id)
  publish()
}

export function hasTap(id: TapId): boolean {
  return sources.has(id)
}

/** Which sources are live, so a picker can say so rather than offering a dead option. */
export function liveTaps(): TapId[] {
  return TAPS.map((t) => t.id).filter((id) => sources.has(id))
}

/**
 * Whether a source being registered is taken to mean something is PLAYING: false for a standing
 * tap, true for the rest.
 *
 * ⚠️ REGISTERED IS NOT PLAYING FOR THE RINGTONE. The ring's bus is registered by the first click
 * or key press of every visit and stays. Counted as something playing, it made every visualiser
 * stage after that first press a stage with something on it: no ways out, no "nothing playing"
 * line, controls ducking away over an empty picture. On a cold load the press on Open a track
 * took its own button away before the click arrived. A picker may still list it, because it can
 * be chosen and read, but "is anything on" must not count it.
 *
 * ⚠️ AND "TRUE" IS ONLY AS GOOD AS THE PRODUCER'S UNREGISTER. A call, a mic and a track are taken
 * away when they are stopped (a PAUSED track is not, the same question in miniature). The
 * instrument is not, which is what `lingers` says; ask `usePlayingTaps` rather than this alone.
 */
export function countsAsPlaying(id: string): boolean {
  return !TAPS.some((t) => t.id === id && t.standing)
}

/**
 * Whether a source stays registered after it has gone quiet, so it has to be listened to.
 *
 * The synth registers at its first note anywhere — the home page's keys, its sequencer, the demos
 * — and only `closeSynth`, when the Instrument room unmounts, takes it away. It is not `standing`,
 * because it may really be sounding while somebody watches.
 */
export function lingers(id: string): boolean {
  return TAPS.some((t) => t.id === id && t.lingers)
}

export function subscribeTaps(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/**
 * Frequency bins, 0–255, or null when that source is not live.
 *
 * ⚠️ The caller passes its own array and we fill it. Allocating a Uint8Array per frame is the
 * classic way a visualiser becomes a garbage-collection stutter — 60 allocations a second of a
 * few hundred bytes each is not free, and the pauses land exactly when something is moving.
 */
export function readSpectrum(id: TapId, into: Uint8Array): boolean {
  const node = sources.get(id)
  if (!node) return false
  // an analyser's bin count can change if fftSize is retuned under us; a short read is better
  // than an exception, and the consumer redraws next frame anyway
  if (into.length < node.frequencyBinCount) return false
  node.getByteFrequencyData(into as Uint8Array<ArrayBuffer>)
  return true
}

/**
 * How a tap is actually sampled, for anyone who needs to turn a bin index into a frequency.
 *
 * ⚠️ Bins are NOT abstract. A 2048-point FFT at 48kHz is a bin every 23.4Hz. Measured against
 * the semitone at each octave: 3.9Hz at C2, 7.8Hz at C3, 15.6Hz at C4 — all narrower than one
 * bin — and 31.1Hz at C5, the first that a bin can actually separate. So notes are unresolvable
 * across most of a keyboard, and a display labelling low bins with note names is inventing
 * precision that is not in the data. Exposing the numbers is what lets a caller be honest.
 *
 * ⚠️ Do not "fix" that by raising fftSize on a shared analyser. The visualiser reads this same
 * tap into a fixed 2048-length array, and readSpectrum refuses a short read — so a bigger FFT
 * would not look better, it would make the instrument silently vanish from the visualiser.
 */
export function tapFormat(id: TapId): { bins: number; fftSize: number; rate: number } | null {
  const node = sources.get(id)
  if (!node) return null
  return { bins: node.frequencyBinCount, fftSize: node.fftSize, rate: node.context.sampleRate }
}

/** The waveform itself, 0–255 centred on 128, for anything drawing a scope rather than bars. */
export function readWaveform(id: TapId, into: Uint8Array): boolean {
  const node = sources.get(id)
  if (!node) return false
  if (into.length < node.fftSize) return false
  node.getByteTimeDomainData(into as Uint8Array<ArrayBuffer>)
  return true
}

/**
 * The same waveform in FLOATS, which is the only way to see past full scale.
 *
 * ⚠️ `getByteTimeDomainData` CANNOT REPORT A PEAK ABOVE 1, and that is not a resolution
 * quibble — it is a ceiling. The byte mapping is `128 + 128x` clamped into 0..255, so every
 * sample from 0.992 upwards comes back as 255 and reads as 0.992 however far past the ceiling
 * it actually went. A meter built on it can tell you the tops are flat; it cannot tell you a
 * clean loud signal from one 10% through the roof, which are the two cases worth separating.
 *
 * Measured on 6 Nov 2026 on the instrument's own tap, playing a four-layer backing with every
 * layer fader at maximum: float sampling found a peak of **1.100** with 0.004% of samples past
 * full scale, while the byte path in audioHealth reported `clip ~0` and `out ~0.898` across the
 * same run. Both halves of that miss are real — bytes could not have shown 1.100 at all, and
 * one read a second sees 4.3% of the audio.
 *
 * ⚠️ AND THE 1.100 IS A MEASURED CLAIM WITH A DATE ON IT, falsified a day later by a change in
 * a different file. The ducking fix of 7 Nov put the layer faders into the polyphony sum, so a
 * hot layer now ducks instead of leaning on the limiter: the identical four-layers-at-maximum run
 * reads **1.0287** with 4 windows past full scale where it read 1.1507 with 20 the same morning.
 * What the paragraph above is ABOUT is unaffected — bytes still cannot report a peak over 1, and
 * that is why this reads floats — but do not expect 1.100 back from that configuration. See
 * docs/2026-11-07-the-sum-and-the-signal.md.
 *
 * Bytes stay the default for DRAWING: a scope wants 0..255 and a clamp is what a scope hitting
 * its edge should look like. This is for measuring.
 */
export function readFloatWave(id: TapId, into: Float32Array): boolean {
  const node = sources.get(id)
  if (!node) return false
  if (into.length < node.fftSize) return false
  node.getFloatTimeDomainData(into as Float32Array<ArrayBuffer>)
  return true
}

/**
 * Every live source at once.
 *
 * ⚠️ The PEAK per bin, not the sum. Summing dB-scaled bytes is not physically meaningful —
 * two sources at 200 do not make 400, they make something closer to 206 — and it saturates to a
 * flat white wall the moment more than one thing plays. Taking the loudest source in each bin
 * keeps every source visible without any of them washing the others out, which is what somebody
 * watching a jam actually wants to see.
 *
 * Returns false when nothing at all is live, so the caller can say so rather than draw silence.
 */
export function readSpectrumAll(into: Uint8Array, scratch: Uint8Array): boolean {
  let any = false
  into.fill(0)
  for (const [, node] of sources) {
    if (scratch.length < node.frequencyBinCount) continue
    node.getByteFrequencyData(scratch as Uint8Array<ArrayBuffer>)
    const n = Math.min(into.length, node.frequencyBinCount)
    for (let i = 0; i < n; i++) if (scratch[i] > into[i]) into[i] = scratch[i]
    any = true
  }
  return any
}

/**
 * The combined waveform — summed, unlike the spectrum, because that IS what mixing does.
 *
 * Deviations from the 128 centre add and are clamped at the ends, which is exactly what a mixer
 * hitting its ceiling sounds like. Summing here is correct where summing the spectrum was not.
 */
export function readWaveformAll(into: Uint8Array, scratch: Uint8Array): boolean {
  let any = false
  into.fill(128)
  for (const [, node] of sources) {
    if (scratch.length < node.fftSize) continue
    node.getByteTimeDomainData(scratch as Uint8Array<ArrayBuffer>)
    const n = Math.min(into.length, node.fftSize)
    for (let i = 0; i < n; i++) {
      into[i] = Math.max(0, Math.min(255, into[i] + (scratch[i] - 128)))
    }
    any = true
  }
  return any
}

/** The widest bin count among live sources, so a consumer can size its buffers for the mix. */
export function binCountAll(): number {
  let n = 0
  for (const [, node] of sources) n = Math.max(n, node.frequencyBinCount)
  return n
}

export function fftSizeAll(): number {
  let n = 0
  for (const [, node] of sources) n = Math.max(n, node.fftSize)
  return n
}

/** How many bins a source produces, so a consumer can size its buffer once. */
export function binCount(id: TapId): number {
  return sources.get(id)?.frequencyBinCount ?? 0
}

export function fftSize(id: TapId): number {
  return sources.get(id)?.fftSize ?? 0
}

/**
 * A single 0–1 loudness figure, for anything that wants one number rather than a spectrum.
 *
 * Root-mean-square over the waveform rather than an average of the frequency bins: RMS tracks
 * perceived loudness, while a bin average is dominated by whichever band happens to be busy and
 * reads as jittery on speech.
 */
export function readLevel(id: TapId, scratch: Uint8Array): number {
  if (!readWaveform(id, scratch)) return 0
  const n = Math.min(scratch.length, fftSize(id))
  let sum = 0
  for (let i = 0; i < n; i++) {
    const v = (scratch[i] - 128) / 128
    sum += v * v
  }
  return Math.min(1, Math.sqrt(sum / Math.max(1, n)) * 2.5)
}
