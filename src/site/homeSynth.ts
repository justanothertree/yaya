/**
 * The one way the front page is allowed to touch the synth.
 *
 * ⚠️ THE FRONT PAGE MUST NEVER BE THE REASON THE SYNTH SHIPS. A static import from any of the
 * home toys would make this page an importer of audio/synth.ts and pin it to the first download.
 * So everything here asks for it with a dynamic import, when a toy is first played.
 *
 * ⚠️ WHICH IS NOT THE SAME AS "A VISITOR WHO NEVER PRESSES A KEY NEVER DOWNLOADS IT", and for two
 * days in Dec 2026 HeroPlay.tsx said it was. The app's audio dock imports the synth itself
 * (src/audio/AudioDock.tsx) and the app fetches the dock on every page, as soon as the page is up
 * (src/App.tsx), so the file is on its way whatever anybody does here. What this file keeps is
 * narrower and still worth keeping: the synth is not in the first download, and the front page is
 * not what asks for it. One thing here still asks without a touch: the note grid says goodbye
 * through `withSynth` when the page is left (HomeSequencer.tsx's cleanup), which is a load if
 * there has not been one. It is parked in docs/OPEN-DECISIONS.md §43, with the rest of this.
 *
 * ⚠️ AND ONE LOAD, NOT THREE. The hero keys, the sequencer and the visualiser each carried a
 * private copy of this — three `let pending` module-level promises, so three toys on one page
 * each started their own import and each held their own reference to the result. Identical code
 * in three files is also three places to fix when the loading rule changes, and the comment
 * explaining WHY it is dynamic only survived in two of them.
 */
type SynthMod = typeof import('../audio/synth')

let mod: SynthMod | null = null
let pending: Promise<SynthMod> | null = null
/** the toys that want to hear "stop" from a synth nobody has asked for yet */
const waiting = new Set<(s: SynthMod) => void>()

/**
 * The one load.
 *
 * ⚠️ WHAT WAS ASKED FIRST IS SAID FIRST, WHOEVER ASKED. Everything meant for a synth that is on
 * its way hangs on the one promise, in the order it was asked, and whoever was already waiting
 * to hear "stop" is hung there before the note that starts the load. For part of 24 Dec 2026
 * they were all told together as the file landed, ahead of what had been asked before them: a
 * note grid that had only just come back heard the last one's goodbye ("everything off"), took
 * it for a stop, and swept over its own notes in silence until it was tapped again.
 *
 * ⚠️ A LOAD THAT FAILED IS KEPT, AND NOT ASKED FOR AGAIN. A browser holds a failed module against
 * its address for the life of the page (src/lazyRetry.tsx measured it), so the same import can
 * only fail again, and the note grid would ask at every column it plays. A different address
 * would work and would be a second synth beside the app's own. So a synth file that does not
 * come is silence until the page is loaded again; homeSynth.test.ts holds it to a quiet one.
 */
function load(): Promise<SynthMod> {
  if (!pending) {
    pending = import('../audio/synth').then((m) => (mod = m))
    for (const hear of waiting) void pending.then(hear, () => {})
    waiting.clear()
  }
  return pending
}

/**
 * Say something to a synth that is here, and let whatever goes wrong be an error and no more.
 *
 * ⚠️ IT USED TO BE THE END OF THE PAGE. The synth throws in a browser that has no Web Audio, or
 * has it switched off, as Firefox can. The note grid plays its notes from inside a React state
 * update (HomeSequencer.tsx's `tick`), so what was thrown came up through React and the whole
 * front page was replaced by the error card: one tap on the grid, a quarter of a second later
 * (found in review, 25 Dec 2026, in Safari's engine and in Firefox with the setting off, and the
 * site as it was did the same).
 *
 * ⚠️ PASSED ON AS A REJECTED PROMISE, NOT SWALLOWED. That is how the same mistake already leaves
 * when the note is what brought the synth (`load().then`, below), so it is reported alike either
 * way, and it is out of the caller's hands.
 */
function say(s: SynthMod, fn: (s: SynthMod) => void) {
  try {
    fn(s)
  } catch (why) {
    void Promise.reject(why)
  }
}

/**
 * Run something against the synth, loading it if this is the first touch.
 *
 * ⚠️ Called straight through once loaded, so no key press after the first has an async hop in
 * it — a note that waits for a microtask is a note that feels late.
 *
 * ⚠️ AND A LOAD THAT FAILED IS HEARD HERE, ONCE PER CALL, AND DROPPED. This used to hang each
 * call on the kept promise with nothing to hear its failure, so every key pressed after a failed
 * load was one more error nobody handled. Only the load's failure is dropped: something thrown
 * by `fn` itself is still an error in the console, and never in the hands of whoever called.
 */
export function withSynth(fn: (s: SynthMod) => void) {
  if (mod) return say(mod, fn)
  void load().then(fn, () => {})
}

/** The same, for something only worth saying to a synth that is here. This never asks for it. */
export function ifSynthHere(fn: (s: SynthMod) => void) {
  if (mod) say(mod, fn)
}

/**
 * Subscribe to the stop broadcast — the dock's stop button, and anything else that means "quiet".
 *
 * ⚠️ Subscribing needs the module, so this waits for whatever load a touch starts rather than
 * starting one. Before a single tap there is no synth here and nothing of this page's to stop,
 * so there is nothing to miss — and the front page still does not pull the synth in on render.
 * It used to say that and start the load anyway, through `withSynth`, as the note grid mounted.
 */
export function onStopAll(fn: () => void): () => void {
  if (mod) return mod.onStopAll(fn)
  let off: (() => void) | null = null
  let left = false
  const hear = (s: SynthMod) => {
    if (!left) off = s.onStopAll(fn)
  }
  /* in its place in the queue if a load is on its way, and otherwise ahead of whoever starts one */
  if (pending) void pending.then(hear, () => {})
  else waiting.add(hear)
  return () => {
    left = true
    waiting.delete(hear)
    off?.()
  }
}
