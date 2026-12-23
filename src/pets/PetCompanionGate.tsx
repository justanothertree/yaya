import { useSyncExternalStore } from 'react'
import { lazyRetry } from '../lazyRetry'
import { ShellPiece } from '../components/ShellPiece'
import { companion, subscribeCompanion } from './companion'

/**
 * The corner pet, fetched only for somebody who has one out.
 *
 * ⚠️ IT SHIPPED TO EVERYBODY. PetCompanion renders nothing unless a companion is switched on, and
 * it brought the pet renderer, the rig and the whole stroke painter with it — about 38kB of the
 * entry chunk, parsed before the first paint by every visitor, nearly none of whom has a pet in the
 * corner. The switch is a small store in companion.ts; asking it costs nothing.
 */
const PetCompanion = lazyRetry(
  () => import('./PetCompanion'),
  (m) => m.PetCompanion,
)

export function PetCompanionGate() {
  const want = useSyncExternalStore(subscribeCompanion, companion, companion)
  if (!want.on) return null
  return (
    <ShellPiece>
      <PetCompanion />
    </ShellPiece>
  )
}
