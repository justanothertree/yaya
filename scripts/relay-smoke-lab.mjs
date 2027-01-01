/**
 * What relay-smoke's knock on a Lab table has to see, decided where a test can ask it.
 *
 * relay-smoke.mjs runs at import — it reads the environment, waits on a live relay and exits —
 * so nothing could put a question to its verdicts. They live here instead, pure, and
 * relay-smoke-lab.test.mjs asks them (CLAUDE.md §2: move the decision out rather than conclude it
 * cannot be tested).
 *
 * ⚠️ THE REFUSAL IS THE PROOF, AND ITS CLOSE IS ONLY PROOF WHERE NOTHING SITS IN BETWEEN. The
 * relay says `members-only` and then `ws.close(1008)` in one breath (refuseLab in ws-server.js).
 * Run against a relay on this machine, both must arrive: a 1008 close frame, promptly. Through
 * Render they do not. Measured on 27 Nov 2026 against the live relay: the door's sentence came
 * 12.2 s into the knock, on its timer, and then no close frame at all — the socket ended 1006 at
 * 32.2 s, with no frame and no reason, which is Render's proxy (connGate.test.mjs has the same
 * proxy swallowing a refused socket's close). The same knock on the same code on this machine
 * closes 1008 in the same tenth of a second as the sentence, 12.0 s after the welcome.
 *
 * So behind Render the end to expect is a 1006 about 20 s after the sentence, as it was both times it
 * was timed (20.0 s on 27 Nov 2026 and on 1 Jan 2027), and that is an ordinary pass. The 20 s is
 * taken to be the proxy's: nothing in the relay is set to it, and `ws` gives up on an unanswered
 * close at 30. An end at another time, or none by 35 s, still passes, because the door's sentence has
 * already proved the deploy, but it is a WARNING, because something has changed. (Nobody has timed
 * what Render does to a socket that was not refused, so the proof that the relay really closes is
 * the local run.)
 *
 * Nothing else is excused: the sentence must be the door's own, word for word, and it must come
 * when the timer says. A close that does arrive must still be 1008 — a frame with another code is
 * somebody saying something else, which the quirk does not cover.
 *
 * ⚠️ "BEHIND RENDER" IS ASKED OF THE ANSWER, NOT GUESSED FROM THE ADDRESS. Render stamps
 * `x-render-origin-server: Render` on what its proxy forwards (seen on /health, 27 Nov), and the
 * proxy is the thing that drops the frame — so a custom domain in front of Render counts, and a
 * relay on 127.0.0.1 never does.
 */

/**
 * How far either side of the door's timer the sentence may land, measured from the `welcome`.
 * The relay sends `welcome` and starts the timer in the same tick (helloLab in ws-server.js), and
 * both frames travel the same socket, so the gap between their arrivals IS the timer — no network
 * latency in it, only whatever delays one frame more than the other. 1 s early covers a welcome
 * held back on a cold socket; 4 s late covers a busy free instance's event loop. Earlier than that
 * would refuse a friend whose token was still on its way; later is a timer that is not the door's.
 */
export const ON_TIME = Object.freeze({ earlyMs: 1000, lateMs: 4000 })

/**
 * How long after the sentence a close frame has to arrive when nothing sits in between. The relay
 * sends both in one breath.
 */
const CLOSE_GRACE_MS = 5000

/** When Render's proxy ends a socket the relay has refused, measured from the sentence. */
const PROXY_ENDS = Object.freeze({ fromMs: 15_000, usualMs: 20_000, toMs: 25_000 })

/** How long to wait for that: past `ws`'s own 30 s as well, so "still open" means neither did it. */
const PROXY_WAIT_MS = 35_000

/** How long after the sentence the smoke listens for the end of the socket. */
export const closeWaitMs = (behindRender) => (behindRender ? PROXY_WAIT_MS : CLOSE_GRACE_MS)

const secs = (ms) => `${(ms / 1000).toFixed(1)} s`
const whole = (ms) => `${ms / 1000} s`

/** How long the knock takes, said before it goes quiet, and through Render what the quiet is. */
export const knockPlan = (vouchMs, behindRender) =>
  behindRender
    ? `about ${whole(vouchMs + PROXY_ENDS.usualMs)}: the door speaks at ${whole(vouchMs)}, and ` +
      `Render’s proxy ends the socket about ${whole(PROXY_ENDS.usualMs)} after that`
    : `about ${whole(vouchMs)}`

/** Did this answer come through Render's proxy? Takes a fetch `Headers` (or anything with get). */
export const viaRender = (headers) =>
  /^render$/i.test(String(headers?.get?.('x-render-origin-server') ?? '').trim())

/** The sentence's arrival, `gapMs` after the welcome's, against a timer of `vouchMs`. */
export function refusalOnTime(gapMs, vouchMs) {
  if (!Number.isFinite(gapMs)) return { ok: false, why: 'the sentence never arrived' }
  if (gapMs < vouchMs - ON_TIME.earlyMs)
    return {
      ok: false,
      why: `the sentence came ${secs(gapMs)} after the welcome, before the ${secs(vouchMs)} timer`,
    }
  if (gapMs > vouchMs + ON_TIME.lateMs)
    return {
      ok: false,
      why: `the sentence came ${secs(gapMs)} after the welcome, late for the ${secs(vouchMs)} timer`,
    }
  return { ok: true, why: `the door’s sentence ${secs(gapMs)} after the welcome` }
}

/**
 * The socket ended before the door spoke, `afterMs` after `since` ('the welcome', say): a failure
 * anywhere. The time is the clue — a relay being replaced in the first minute of a deploy ends its
 * sockets too, and that one is worth running again.
 */
export const endedEarly = ({ code, afterMs }, since) => ({
  ok: false,
  why: `the socket ended ${code}, ${secs(afterMs)} after ${since}, before the door had said anything`,
})

/**
 * The close that should follow the sentence. `close` is null when none arrived within
 * closeWaitMs(), or `{ code, afterMs }`: the code as `ws` reported it — 1006 being ws's own word
 * for "the connection ended with no close frame" — and how long after the sentence.
 *
 * Returns `{ ok, why }`, plus `warn` when it passed but not in the way Render's proxy usually does.
 */
export function closeVerdict(close, behindRender) {
  const grace = whole(CLOSE_GRACE_MS)
  const usual = `about ${whole(PROXY_ENDS.usualMs)}`
  if (close === null) {
    if (!behindRender) return { ok: false, why: `the door spoke and no close came within ${grace}` }
    const wait = whole(PROXY_WAIT_MS)
    return {
      ok: true,
      why: `then no close in ${wait}`,
      warn: `the socket was still open ${wait} after the sentence; Render’s proxy usually ends it after ${usual}`,
    }
  }
  const { code, afterMs } = close
  if (code === 1008) {
    if (afterMs <= CLOSE_GRACE_MS) return { ok: true, why: 'then a 1008 close' }
    if (behindRender) return { ok: true, why: `then a 1008 close ${secs(afterMs)} later` }
    return {
      ok: false,
      why: `the 1008 close came ${secs(afterMs)} after the sentence, not within ${grace}`,
    }
  }
  if (code !== 1006) return { ok: false, why: `the socket closed ${code}, not 1008` }
  if (!behindRender)
    return { ok: false, why: 'the socket ended 1006, with no close frame, not a 1008 close' }
  const why = `then the socket ended ${secs(afterMs)} later with no close frame`
  if (afterMs >= PROXY_ENDS.fromMs && afterMs <= PROXY_ENDS.toMs)
    return { ok: true, why: `${why}, which is how Render’s proxy ends a refused one` }
  return {
    ok: true,
    why,
    warn: `the socket ended ${secs(afterMs)} after the sentence with no close frame; Render’s proxy usually takes ${usual}`,
  }
}
