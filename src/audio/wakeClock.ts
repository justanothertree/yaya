import { resumeAudio } from './context'

/** how long a stopped clock is left alone between two asks */
export const ASK_EVERY = 1000

/**
 * For a loop that waits on the audio clock: asks for it back while it is stopped, at once and then
 * no more than once a second. Make one per wait and call it every time round.
 *
 * ⚠️ NOT EVERY TIME ROUND, WHICH IS WHAT IT REPLACES (28 Dec 2026). A phone call stops the clock for
 * as long as the call lasts, and the browser refuses every ask until it is over. The export's loop
 * goes round every 10ms, so it was asking a hundred times a second for minutes. What it costs is
 * that the song can stand still for about a second after the call ends: a second, and however long
 * the caller takes to come round again.
 *
 * ⚠️ THE PAGE'S CLOCK, NOT THE AUDIO'S: the audio's is the one that has stopped.
 */
export function clockWaker(): (c: BaseAudioContext) => void {
  let asked = -Infinity
  return (c) => {
    if (c.state === 'running' || performance.now() - asked < ASK_EVERY) return
    asked = performance.now()
    resumeAudio()
  }
}
