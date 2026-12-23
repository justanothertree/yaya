/**
 * The call's volume, as the person last left it.
 *
 * ⚠️ ITS OWN MODULE so the shell can apply it at boot without shipping the call dock. The dock is
 * fetched only when a call starts (CallDockGate), but it always used to be mounted, and its first
 * effect set the session's master volume from here before any call existed — so a call joined
 * later started at the level chosen last time. The gate keeps doing that at boot; this is what
 * both of them read.
 */
export const VOL_KEY = 'voice.volume.v1'

export function readCallVolume(): number {
  try {
    const v = parseFloat(localStorage.getItem(VOL_KEY) ?? '1')
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1
  } catch {
    return 1
  }
}
