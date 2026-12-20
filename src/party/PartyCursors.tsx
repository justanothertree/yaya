import { useEffect, useRef, useSyncExternalStore } from 'react'
import {
  party,
  currentRoute,
  hueFor,
  labStage,
  type PartyHere,
  type PartyPeer,
  type PartyTap,
} from './party'
import { currentToy } from '../lab/links'
import { labSocial } from '../lab/social/social'
import { liveSeats } from '../lab/live/liveSeats'
import { cursorPlace, tapShown } from './cursorPlace'
import { motionReduced } from '../ui/motion'
import { shared } from './shared'
import { cursorHot, cursorMark } from '../ui/cursorSkin'
import { hslToHex } from '../theme/customTheme'
import './party.css'

/**
 * Everyone else's pointer, drawn over the page.
 *
 * ⚠️ POSITIONED IN A rAF LOOP, NOT FROM REACT STATE. The pointers move at 15Hz each and the page
 * scrolls at 60, so every cursor would have to be repositioned on every scroll event — as React
 * state that is a re-render of the whole overlay per frame, and it lands on the same main thread
 * the visualiser and the synth are already using. React owns which cursors EXIST; this loop owns
 * where they are, which is the part that changes constantly and needs no reconciliation.
 *
 * Also why the transform is set directly rather than through style props: a transform is the one
 * property the compositor can animate without laying anything out again.
 */

/** how big a worn pointer is drawn, matching the built-in arrow's 18×22 box closely enough */
const MARK = 22

export function PartyCursors() {
  const state = useSyncExternalStore(party.subscribe, party.getState, party.getState)
  const nodes = useRef(new Map<string, HTMLDivElement>())
  const tapNodes = useRef(new Map<number, HTMLDivElement>())
  const peersRef = useRef<Record<string, PartyPeer>>({})
  peersRef.current = state.peers
  const tapsRef = useRef<PartyTap[]>([])
  tapsRef.current = state.taps
  const hereRef = useRef<Record<string, PartyHere>>({})
  hereRef.current = state.here
  /* your own Lab gate: what a friend's toy-relative pointer may show on YOUR screen (cursorPlace.ts) */
  const labOk = useSyncExternalStore(labSocial.subscribe, labSocial.allowed, labSocial.allowed)
  const labOkRef = useRef(labOk)
  labOkRef.current = labOk

  useEffect(() => party.start(), [])
  /**
   * ⚠️ Started here, next to the cursors, rather than inside any window that uses it. The
   * registry has to be listening BEFORE a window mounts, or a shared window that is already
   * being offered when you open it would not see the offer until the sharer next says it again,
   * up to five seconds on (shared.ts's REFRESH_MS).
   */
  useEffect(() => shared.start(), [])

  /**
   * Whether there is anyone to draw.
   *
   * ⚠️ THE SAME CONDITION THE RENDER BELOW ALREADY USES, lifted above the loop that needs it.
   * This component returns null when nobody is sharing and nobody is here — but hooks run before
   * that return, so the rAF loop started anyway and ran on every page of the site for every
   * visitor browsing alone, which is nearly all of them.
   *
   * ⚠️ AND IT IS A BOOLEAN RATHER THAN THE PEERS THEMSELVES, so the loop is started once when
   * the first person arrives and stopped once the last one leaves, instead of being torn down
   * and rebuilt every time somebody moves their mouse — `state.peers` is a new object on every
   * update at 15Hz per peer.
   */
  const anyone = !!state.sharing && (Object.keys(state.peers).length > 0 || state.taps.length > 0)

  useEffect(() => {
    /**
     * ⚠️ NO CURSORS MEANS NO LOOP AT ALL, not a loop that finds nothing to do. What the body
     * below does every frame is a getElementById, a getBoundingClientRect — which is a layout
     * read the browser may have to flush style for — and a scrollY, before iterating a map that
     * is empty whenever you are the only one here. Sixty times a second, on every page, forever.
     */
    if (!anyone) return
    let raf = 0
    /** where each cursor is drawn now, eased toward where it was last reported */
    const shown = new Map<string, { x: number; y: number }>()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const box = document.getElementById('content')
      if (!box) return
      const r = box.getBoundingClientRect()
      const here = currentRoute()
      const sy = window.scrollY
      /* ⚠️ A LAB POSITION IS ON THE TOY'S OWN STAGE, wherever that stage sits on this screen —
         the reason it is sent as a fraction of the stage rather than of the page. Where each
         pointer may be drawn at all is cursorPlace's answer (cursorPlace.ts), and it asks YOUR
         Lab gate, not the sender's. */
      const toy = here === 'lab' ? currentToy() : null
      const stage = toy ? labStage() : null
      const sr = stage?.getBoundingClientRect()
      const labOk = labOkRef.current
      const now = performance.now()
      const still = motionReduced()
      for (const [key, el] of tapNodes.current) {
        const t = tapsRef.current.find((x) => x.key === key)
        if (!t || !sr || !tapShown({ tap: t, myToy: toy, labOk, stage: true, age: now - t.at })) {
          el.style.visibility = 'hidden'
          continue
        }
        el.style.visibility = 'visible'
        el.style.transform = `translate3d(${(sr.left + t.tx * sr.width).toFixed(1)}px, ${(sr.top + t.ty * sr.height).toFixed(1)}px, 0)`
      }
      /* the line under the picker, measured only when somebody is known to be on another toy —
         a layout read per frame is not free, and nearly every frame has nobody to ask it for */
      let lineTop: number | null | undefined
      const lineNow = () => {
        if (lineTop === undefined) {
          const line = document.querySelector<HTMLElement>('.lab .lab-line')
          lineTop = line ? line.getBoundingClientRect().top + sy : null
        }
        return lineTop
      }
      for (const [id, el] of nodes.current) {
        const p = peersRef.current[id]
        if (!p) continue
        const knownSub = hereRef.current[id]?.sub
        const placed = cursorPlace({
          peer: p,
          knownSub,
          myRoute: here,
          myToy: toy,
          labOk,
          stage: !!sr,
          lineTop: labOk && toy && knownSub && knownSub !== toy ? lineNow() : null,
          /* read each frame, as the loop reads everything that moves: nothing to re-render */
          seatedLive: liveSeats.has(toy, id),
        })
        if (placed === 'stage' && sr && p.tx !== undefined && p.ty !== undefined) {
          const tx = sr.left + p.tx * sr.width
          const ty = sr.top + p.ty * sr.height
          /* eased toward the last report, because eight samples a second drawn as they come
             are eight jumps; snapped instead under reduced motion, or after a long way */
          const was = shown.get(id)
          const far = !was || Math.hypot(tx - was.x, ty - was.y) > 400
          const at =
            still || far
              ? { x: tx, y: ty }
              : { x: was.x + (tx - was.x) * 0.45, y: was.y + (ty - was.y) * 0.45 }
          shown.set(id, at)
          el.style.visibility = 'visible'
          el.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`
          continue
        }
        shown.delete(id)
        if (placed === 'hidden') {
          el.style.visibility = 'hidden'
          continue
        }
        const x = r.left + p.x * r.width
        const y = p.y - sy
        // off-screen by a wide margin: skip the paint rather than pile up layers at the edge
        el.style.visibility =
          y < -80 || y > window.innerHeight + 80 ? 'hidden' : ('visible' as const)
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [anyone])

  const list = Object.values(state.peers)
  /* only the taps still worth drawing; the sweep in party.ts clears the rest */
  const taps = state.taps
  /* ⚠️ the same answer as `anyone` above, and they must stay the same answer: the loop moves
     these elements, so a render that shows them without the loop running would pin every cursor
     wherever it first appeared. */
  if (!anyone) return null

  /**
   * Somebody else's pointer, drawn the way THEY are wearing it.
   *
   * ⚠️ THEIR SHAPE, THE ROOM'S COLOUR, and the split is the whole design. In the People
   * directory a pointer badge is drawn in that person's own accent, because the avatar beside it
   * is already carrying who they are. Here the colour IS who they are — hueFor gives every
   * person a stable hue so the same friend is the same colour on their cursor, their notes on
   * the keyboard and their name in the roster. Take their accent instead and a room where
   * everybody kept the default theme is a room of identical green arrows.
   *
   * ⚠️ AND THE HOTSPOT IS APPLIED, or the drawing is not where the person is. The tip of
   * an arrow is its corner and the point of a dot is its middle, so a skin has to be pulled back
   * by its own hotspot — otherwise a dot cursor floats eleven pixels down and right of where
   * its owner is actually pointing.
   *
   * ⚠️ IN TWO DIFFERENT WAYS, WHICH IS NOT AN ACCIDENT. Sideways it is a MARGIN, so the
   * name follows the picture: done with a transform the label kept a fixed distance from the
   * POINT, and a dot — whose hotspot is its middle — sat twenty pixels away from its own name
   * with nothing in between. Vertically it is a TRANSFORM, so the label does not follow: a pen
   * points from its bottom corner, and a label that tracked it would end up above the pointer
   * while every other label sat below one. Names belong in the same place for everybody.
   */
  const worn = (p: PartyPeer) => {
    const skin = state.here[p.id]?.skin
    const mark = cursorMark(skin, hslToHex({ h: hueFor(p.id), s: 0.85, l: 0.58 }))
    const hot = cursorHot(skin)
    if (!mark || !hot) return null
    return (
      <img
        className="party-cursor-mark"
        src={mark}
        alt=""
        width={MARK}
        height={MARK}
        draggable={false}
        style={{
          marginLeft: -hot.x * MARK,
          transform: `translateY(${-hot.y * MARK}px)`,
        }}
      />
    )
  }

  return (
    <div className="party-cursors" aria-hidden>
      {taps.map((t) => (
        <div
          key={t.key}
          className="party-tap"
          style={{ ['--party-hue' as string]: hueFor(t.id) }}
          ref={(el) => {
            if (el) tapNodes.current.set(t.key, el)
            else tapNodes.current.delete(t.key)
          }}
        />
      ))}
      {list.map((p) => (
        <div
          key={p.id}
          className="party-cursor"
          style={{ ['--party-hue' as string]: hueFor(p.id) }}
          ref={(el) => {
            if (el) nodes.current.set(p.id, el)
            else nodes.current.delete(p.id)
          }}
        >
          {/* the built-in arrow is what somebody wearing the system pointer has to show, which
              is most people — so it stays exactly as it was rather than becoming a skin */}
          {worn(p) ?? (
            <svg width="18" height="22" viewBox="0 0 18 22" fill="none">
              <path
                d="M2 1.5 L2 17 L6.2 13.2 L8.8 19.4 L11.6 18.2 L9 12.2 L14.6 12 Z"
                fill="hsl(var(--party-hue) 85% 58%)"
                stroke="rgba(0,0,0,.55)"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
          )}
          <span className="party-cursor-name">{p.name}</span>
        </div>
      ))}
    </div>
  )
}
