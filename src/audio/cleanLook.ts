import type { VisualId } from './visualModes'

/**
 * The clean looks: a mode with nothing on top of it.
 *
 * ⚠️ IT TURNS THE EFFECTS OFF AND KEEPS THEIR SETTINGS. A panel that has been played with carries
 * mirror, echo, spin and a dozen more into whatever mode is picked next, so Wave on its own meant
 * finding every one of them and putting it back to nothing — and then there was nothing to go
 * back to. So clean is a switch the drawing reads, never a write to the sliders.
 *
 * Colour, brightness, sensitivity and zoom are not effects: they are how you like any picture to
 * look, and a clean one obeys them.
 */
export const CLEAN_MODES: readonly VisualId[] = ['wave', 'bars', 'glow']

/** What the frame loop reads in place of the effect dials while clean is on. */
export const EFFECTS_OFF = {
  sway: 0,
  depth: 0,
  path: 'off',
  bloom: 0,
  punch: 0,
  echo: 0,
  stamp: 0,
  morph: 0,
  spin: 0,
  anchor: null,
  shake: 0,
  split: 0,
} as const

/**
 * Your own mirror and trails, put aside while clean is on; the key being there IS clean being on.
 *
 * ⚠️ THE TWO THAT NEED A HOME OF THEIR OWN. The site background draws from the visualiser's stored
 * mirror and trails (audioBackdrop.ts), so those two keys have to hold what is being SHOWN, or a
 * clean Bars would be a mirrored, smeared Bars behind every page.
 */
const KEPT_KEY = 'viz_clean_kept_v1'

export type Kept = { mirror: number; trail: number }

export function readKept(mirrors: readonly number[]): Kept | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEPT_KEY) ?? 'null') as Partial<Kept> | null
    if (!v || typeof v.mirror !== 'number' || typeof v.trail !== 'number') return null
    if (!mirrors.includes(v.mirror) || !(v.trail >= 0 && v.trail <= 0.97)) return null
    return { mirror: v.mirror, trail: v.trail }
  } catch {
    return null
  }
}

export function writeKept(kept: Kept | null): void {
  if (kept) localStorage.setItem(KEPT_KEY, JSON.stringify(kept))
  else localStorage.removeItem(KEPT_KEY)
}
