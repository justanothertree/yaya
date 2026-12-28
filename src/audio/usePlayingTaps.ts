import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  countsAsPlaying,
  fftSize,
  lingers,
  liveTaps,
  readFloatWave,
  subscribeTaps,
} from './audioTap'
import type { TapId } from './audioTap'
import { clipScan } from './clipScan'

/**
 * Which sources are PLAYING, for a stage that has to say "nothing playing" and mean it.
 *
 * ⚠️ THE REGISTRY ANSWERS FOR EVERY SOURCE BUT THE INSTRUMENT, WHICH IS LISTENED TO. A call, a mic
 * and a track are taken out of the registry when they stop. The synth goes in at the first note
 * played anywhere and comes out only when the Instrument room unmounts, so one key pressed on the
 * home page left the Visualiser reading as playing over silence for the rest of the visit: no ways
 * out on its stage, no "nothing playing", controls ducking away over an empty picture
 * (OPEN-DECISIONS §30e, §33 item 3).
 *
 * ⚠️ A LEVEL AND NOT THE SYNTH'S VOICES. Drums register no voice and the singer is not one at all,
 * so a count of voices would put "nothing playing" under a drum loop. The analyser hears whatever
 * the picture is drawn from, and it sits ahead of the volume slider, so turning the instrument
 * down does not read as stopping it.
 */

/** Below this (-60 dBFS) the instrument is silent: past the end of any tail anybody can hear. */
export const SILENT_PEAK = 0.001
/**
 * How long a silence has to last before it means "stopped" and not "between two notes". A bar's
 * rest at 60 bpm is four seconds, and a stage that offered its buttons in every rest would be
 * offering them over somebody's song.
 */
export const REST_MS = 4000
/** 2048 samples every 50ms is most of the audio, so a short drum hit is not missed between looks. */
const LOOK_MS = 50

/** Is it still playing, given when it was last heard? Pure, so a rest can be asked about. */
export function stillPlaying(heardAt: number | null, now: number, restMs = REST_MS): boolean {
  return heardAt !== null && now - heardAt < restMs
}

/** the analyser's window, grown if a tap ever has a bigger one: a short read is refused */
let wave = new Float32Array(2048)
function sounding(id: TapId): boolean {
  const size = fftSize(id)
  if (wave.length < size) wave = new Float32Array(size)
  return readFloatWave(id, wave) && clipScan(wave).peak > SILENT_PEAK
}

const tapsKey = () => liveTaps().join(',')
const LINGERING: TapId = 'instrument'

/**
 * @param restMs how long a silence before a lingering source counts as stopped. The Instrument
 *   room's own panel passes Infinity: once you have played there the room is in use, and its line
 *   and its controls coming back in every pause would move the page under your hands.
 */
export function usePlayingTaps(restMs = REST_MS): TapId[] {
  const live = useSyncExternalStore(subscribeTaps, tapsKey, () => '')
  const ids = (live ? live.split(',') : []) as TapId[]
  const watching = ids.includes(LINGERING)
  /* read once on the way in, so a room opened over a playing song never flashes its empty stage */
  const [on, setOn] = useState(() => watching && sounding(LINGERING))

  useEffect(() => {
    if (!watching) {
      setOn(false)
      return
    }
    let heardAt: number | null = null
    const look = () => {
      const now = performance.now()
      if (sounding(LINGERING)) heardAt = now
      setOn(stillPlaying(heardAt, now, restMs))
    }
    look()
    const timer = window.setInterval(look, LOOK_MS)
    return () => window.clearInterval(timer)
  }, [watching, restMs])

  return ids.filter((id) => countsAsPlaying(id) && (!lingers(id) || on))
}
