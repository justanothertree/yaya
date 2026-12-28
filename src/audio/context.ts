/**
 * One AudioContext for the whole site, and the bus that lets a call hear things.
 *
 * ⚠️ THE REASON IS NOT TIDINESS. Audio nodes in different contexts are islands: connecting one to
 * another throws InvalidAccessError, full stop. This site had eight separate `new AudioContext`
 * sites — ringtone, call sounds, the mic gate, peer output, the local mic, a music file, tab
 * capture and the synth — which meant the instrument could never be routed into a call, music
 * could never be shared with anyone, and no two of them could ever be mixed. Not because anybody
 * decided that, but because they were born in different rooms.
 *
 * ⚠️ 48kHz, pinned. RNNoise runs at 48k natively and the call asked for that rate explicitly; the
 * browser's default is 44.1k. A shared context has to satisfy the fussiest occupant, and there is
 * exactly one candidate.
 *
 * ⚠️ NOTHING MAY EVER CLOSE IT. A closed context takes every other producer down with it, and the
 * failure is baffling from the outside: hanging up a call would silence the instrument. Producers
 * disconnect their own nodes and leave the context running — it costs one idle audio thread,
 * which is what a single page is supposed to use anyway.
 */

let ctx: AudioContext | null = null
let bus: GainNode | null = null

export function sharedCtx(): AudioContext {
  if (ctx) return ctx
  const Ctor =
    window.AudioContext ??
    (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  // 48k to match the call. If the device refuses that rate, take whatever it gives rather than
  // failing outright — a visualiser at 44.1k is fine, and only the denoiser really cares.
  /**
   * ⚠️ A BIGGER BUFFER ON A PHONE, and the small one everywhere else.
   *
   * With no latencyHint the browser picks "interactive", which is the smallest buffer it can
   * manage — measured here at 481 frames, about 10ms. That is the right answer on a desktop,
   * where playing an instrument wants every millisecond and there is CPU to spare.
   *
   * It is a thin margin for a phone running this synth, a reverb per part, a canvas visualiser
   * and React at the same time. When the audio thread misses that deadline the output is not
   * quiet, it is torn — which is what crackling IS, and it comes from the machine being late
   * rather than from anything wrong with the signal. Doubling the buffer roughly doubles the
   * headroom for 10ms of extra latency, which nobody notices on a touchscreen where the finger
   * is already the slow part.
   *
   * The context is shared with the call, so this lands on voice too; 10ms is far below anything
   * audible in a conversation.
   */
  const coarse = window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false
  const opts: AudioContextOptions = { sampleRate: 48000 }
  if (coarse) opts.latencyHint = 0.02
  /**
   * ⚠️ AN OVERRIDE, BECAUSE THE NOTE ABOVE ONLY EVER APPLIED TO PHONES and the same argument may
   * hold on a desktop. A pop that survives every fix to the signal, is audible only on sustained
   * pure patches, and does not appear anywhere in a capture of the rendered output, is the shape
   * of the audio thread being late rather than of anything wrong with what it rendered — torn
   * output, exactly as described above.
   *
   * Set `localStorage.audio_latency` to seconds and reload: '0.05' is a comfortable desktop
   * buffer, '0' forces the browser's smallest. Removing the key restores the behaviour above.
   *
   * ⚠️ This is a DIAGNOSTIC, not a default. Raising it costs key-to-sound latency on every note,
   * which is the thing an instrument can least afford — so it stays opt-in until it is shown to
   * be the answer, and if it is, the right fix is to raise it only as far as it needs to go.
   */
  try {
    const want = localStorage.getItem('audio_latency')
    if (want !== null && Number.isFinite(Number(want))) opts.latencyHint = Number(want)
  } catch {
    /* private mode: keep whatever the device rule chose */
  }
  try {
    ctx = new Ctor(opts)
  } catch {
    ctx = new Ctor()
  }
  return ctx
}

/**
 * Everything that peers should be able to hear, mixed into one node.
 *
 * The instrument connects here; so does music, when you choose to share it. A call connects this
 * bus into the stream it sends out, so whatever is on the bus reaches the room — and when there
 * is no call, the bus is simply a node whose output goes nowhere, which costs nothing.
 *
 * ⚠️ A separate path from your speakers, not a replacement for one. A producer connects to BOTH:
 * the bus so the room hears it, and its own output gain so you do. Routing your local monitoring
 * through the bus instead would mean muting yourself in a call also muted your own instrument.
 */
export function broadcastBus(): GainNode {
  if (bus) return bus
  const c = sharedCtx()
  bus = c.createGain()
  bus.gain.value = 1
  return bus
}

/**
 * A gesture happened — unblock audio. Safe to call as often as you like.
 *
 * ⚠️ NOT ONLY FROM `suspended`. Safari on an iPhone has a third resting state, `interrupted`, for a
 * phone call, Siri or the screen locking, and a context left in it is just as silent. Asking for
 * `suspended` alone meant no press could bring the sound back without a reload.
 */
export function resumeAudio() {
  const c = ctx
  if (c && c.state !== 'running' && c.state !== 'closed') void c.resume().catch(() => {})
}
