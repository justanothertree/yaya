import { useEffect } from 'react'
import { lazyRetry } from '../lazyRetry'
import { ShellPiece } from '../components/ShellPiece'
import { useVoiceSession } from './useVoiceSession'
import { voiceSession } from './voiceSession'
import { readCallVolume } from './callVolume'

/**
 * The call dock, fetched when there is a call to dock.
 *
 * ⚠️ IT WAS ALWAYS IN THE FIRST DOWNLOAD. The dock, the roster, the mic settings, the call's chat
 * with its message log and composer, and what those import, were about 39kB of the entry chunk
 * that every visitor parsed before the first paint — and the dock renders nothing at all until a
 * call is up. App prefetches it on idle for somebody signed in, which is everybody who can be in
 * a call, so by the time one starts it is already in the cache.
 *
 * ⚠️ AND THE ONE THING IT DID WITHOUT A CALL STAYS HERE: setting the master volume from the
 * level last chosen. It ran on mount, which used to be boot; a gate that dropped it would let a
 * call start at full volume for somebody who had turned it down.
 */
const CallDock = lazyRetry(
  () => import('./CallDock'),
  (m) => m.CallDock,
)

export function CallDockGate({ isAdmin = false }: { isAdmin?: boolean }) {
  const { inCall } = useVoiceSession()
  useEffect(() => {
    voiceSession.setMaster(readCallVolume())
  }, [])
  if (!inCall) return null
  return (
    <ShellPiece>
      <CallDock isAdmin={isAdmin} />
    </ShellPiece>
  )
}
