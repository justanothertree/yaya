import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { myPeerId, onParty, sendParty, voiceSession } from '../../voice/voiceSession'
import { party } from '../../party/party'
import { labSocial } from './social'
import { rosterNow, sharingNow } from './where'
import {
  GHOST_KIND,
  answerAsk,
  answerDue,
  askWire,
  fastestFirst,
  newBook,
  offerMine,
  prune,
  readGhostWire,
  receiveRun,
  runWire,
  type Book,
  type CallGhost,
  type GhostCodec,
} from './ghosts'

export type CallGhosts<T> = {
  /** whether the toy's ghosts are on the call now: your gate open, you sharing, the toy running */
  live: boolean
  /** each friend's best run this call, fastest first; none while not live */
  ghosts: readonly CallGhost<T>[]
  /**
   * A finished run of yours, packed: sent to the call when it is your best this call and the Lab
   * may share. Whether it went out.
   */
  offer(frames: number, run: string): boolean
}

/**
 * A toy's ghosts on the call (ghosts.ts holds the rules of it): friends' best runs this call to ride
 * beside yours, and yours sent to them. Bike trials mounts it with its codec (gpu/trialsGhost.ts).
 *
 * ⚠️ LIVE UNDER THE SAME CONDITIONS AS A CALL TABLE (useLabRoom): the Lab's gate open — in a call,
 * the room's kind known and not the Lounge, everyone else present your friend — you sharing, and
 * the toy running (`enabled`: no WebGPU, no ride, so nothing to send and nothing to draw). While it
 * is not live nothing is sent, nothing arriving is read, and no ghost is shown. When it becomes
 * live it asks the call once, so a friend's run finished before you came is answered.
 *
 * ⚠️ THE CALL'S ROSTER IS WHO MAY RIDE HERE. A run or an ask is read only from somebody the call
 * itself lists, and a friend who leaves the call takes their ghost with them at their `bye`. A
 * friend who only leaves the toy stays: their run is still their best this call.
 *
 * ⚠️ THE BOOK ENDS WITH THE CALL. Your best and theirs are this call's; a new call starts empty, so
 * your first finish in it is sent whatever it is. Leaving the toy ends it too — it lives here, not
 * in a module — which costs a friend's ghost on coming back until they finish again or answer the
 * ask your return sends.
 */
export function useCallGhosts<T>(
  toy: string,
  codec: GhostCodec<T>,
  enabled: boolean,
): CallGhosts<T> {
  const verdict = useSyncExternalStore(labSocial.subscribe, labSocial.get, labSocial.get)
  const sharing = useSyncExternalStore(party.subscribe, sharingNow, sharingNow)
  const roster = useSyncExternalStore(voiceSession.subscribe, rosterNow, rosterNow)
  const me = myPeerId()
  const live = enabled && verdict.allowed && sharing && !!me

  const codecRef = useRef(codec)
  codecRef.current = codec
  const liveRef = useRef(live)
  liveRef.current = live
  const bookRef = useRef<Book<T>>(newBook())
  const [book, setBook] = useState(bookRef.current)
  const commit = useCallback((next: Book<T>) => {
    if (next === bookRef.current) return
    bookRef.current = next
    setBook(next)
  }, [])

  const timer = useRef<number | null>(null)
  const disarm = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }, [])
  const sendMine = useCallback(() => {
    const mine = bookRef.current.mine
    if (mine) sendParty(GHOST_KIND, runWire(toy, codecRef.current, mine))
  }, [toy])

  /* the call ends: every best in it ends with it, yours and theirs */
  useEffect(() => {
    const off = voiceSession.subscribe(() => {
      if (voiceSession.getState().inCall) return
      disarm()
      const b = bookRef.current
      if (b.mine || b.theirs.length || b.sentAt !== null || b.due !== null) commit(newBook())
    })
    return () => void off()
  }, [commit, disarm])

  /* somebody leaves the call: their ghost goes, and their colour is free again */
  useEffect(() => {
    commit(prune(bookRef.current, new Set(roster.split(','))))
  }, [roster, commit])

  // ask when it becomes live, listen while it is
  useEffect(() => {
    if (!live) return
    const arm = (at: number) => {
      disarm()
      timer.current = window.setTimeout(
        () => {
          timer.current = null
          const r = answerDue(bookRef.current, performance.now())
          commit(r.book)
          if (r.send) sendMine()
        },
        Math.max(0, at - performance.now()),
      )
    }
    sendParty(GHOST_KIND, askWire(toy))
    const off = onParty((m) => {
      if (m.kind !== GHOST_KIND) return
      const w = readGhostWire(m.body)
      if (!w || w.toy !== toy) return
      const peer = voiceSession.getState().peers.find((p) => p.id === m.from)
      if (!peer) return
      if (w.act === 'ask') {
        const r = answerAsk(bookRef.current, performance.now())
        commit(r.book)
        if (r.send) sendMine()
        if (r.wake !== null && timer.current === null) arm(r.wake)
        return
      }
      commit(receiveRun(bookRef.current, m.from, peer.name, w, toy, codecRef.current))
    })
    return () => {
      off()
      disarm()
      /* a trailing answer is owed only while live; the next ask after the gate opens is answered */
      if (bookRef.current.due !== null) commit({ ...bookRef.current, due: null })
    }
  }, [live, toy, commit, disarm, sendMine])

  const offer = useCallback(
    (frames: number, run: string) => {
      if (!liveRef.current) return false
      const r = offerMine(bookRef.current, frames, run, performance.now())
      commit(r.book)
      if (!r.send) return false
      disarm()
      sendMine()
      return true
    },
    [commit, disarm, sendMine],
  )

  const ghosts = useMemo(() => (live ? fastestFirst(book.theirs) : []), [live, book])
  return { live, ghosts, offer }
}
