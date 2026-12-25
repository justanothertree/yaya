/**
 * The ways out of an empty visualiser stage: which of them to offer on it right now.
 *
 * Evan, 4 Dec 2026 (OPEN-DECISIONS §30e): with nothing live, the stage offers 🎵 Open a track,
 * 🎤 My mic and 🎹 Play the instrument, and they go as soon as anything plays. Until then the
 * empty stage had one muted line telling a first visit to "use your mic" while every source sat
 * behind the 🔊 Sound tab, and the panel opens on ◉ Modes on purpose.
 *
 * ⚠️ "NOTHING LIVE" IS ASKED OF EVERY SOURCE, NOT OF THE ONE BEING WATCHED. Pressing My mic
 * chooses the mic as the source before the browser has answered, so a rule that asked "is the
 * source All" would take the other ways out away the moment somebody said no to the microphone:
 * an empty stage again, with one line and nothing to press. And a source that is live elsewhere
 * (a call, a track left playing) is something to watch, so the stage is not the place to start
 * another one — the line under it already says which source is silent.
 *
 * ⚠️ THE INSTRUMENT IS ONLY A WAY OUT WHERE IT WOULD BE WATCHED. With the mic or Music chosen,
 * playing the keys draws nothing on this stage, so it is no way out of this one. (The Instrument
 * room's own visuals watch the keys whatever is chosen here: SRC_KEYS_KEY in AudioVisualizer.)
 *
 * ⚠️ NOT IN THE INSTRUMENT ROOM'S OWN PANEL (`embedded`), where the keys are an inch away and
 * "Play the instrument" is the room you are standing in. NOT WITH MOTION REDUCED either: the
 * stage is paused and says so, and starting a sound would still draw nothing.
 *
 * Pure, and here rather than in AudioVisualizer.tsx, so it can be asked without a canvas.
 */
export type StageDoor = 'track' | 'mic' | 'instrument'

export function stageDoors(now: {
  /**
   * how many live sources count as playing, on any tap (audioTap's `countsAsPlaying`). NOT
   * `liveTaps().length`: the ringtone's bus is registered from a visit's first press on, so that
   * count is never 0 after it (AudioVisualizer.start.test.tsx arms the real thing)
   */
  live: number
  /** what is being watched: 'all', or one source's id */
  src: string
  /** animations are off, so the stage is paused */
  reduced: boolean
  /** the small panel inside the Instrument room */
  embedded: boolean
}): StageDoor[] {
  if (now.live > 0 || now.reduced || now.embedded) return []
  return now.src === 'all' || now.src === 'instrument'
    ? ['track', 'mic', 'instrument']
    : ['track', 'mic']
}
