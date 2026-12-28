import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { PetView } from './PetView'
import { companion, cornerSize, setCompanion, subscribeCompanion } from './companion'
import { pets, subscribePets } from './pets'
import { useMotionReduced } from '../ui/useMotion'
import { pressableUnder } from './cornerClear'

/**
 * One of your pets, hanging about in the corner.
 *
 * ⚠️ IT DOES NOT WALK ACROSS THE PAGE. "Hang out in a corner" is what was asked for and it is
 * also the only version that is not hostile: a creature wandering over a page is a thing that
 * covers the words you are reading, lands on the button you are aiming at, and has to be given
 * rules about where it may not go. It sits still and is alive where it sits, which is what the
 * rig already does for free.
 *
 * ⚠️ IT CANNOT SWALLOW A CLICK. The corner it sits in is pointer-events: none, and only the pet
 * itself and its ✕ take presses back. Otherwise it would be an invisible square over whatever is
 * underneath it, which on a phone is most of the bottom of the screen.
 *
 * ⚠️ IT SITS ABOVE WHATEVER ELSE IS PINNED DOWN THERE, using --bottom-guard the way the call dock
 * does — that is 0 on a desktop and the phone's nav bar height on a phone, so it needs no
 * breakpoint and cannot end up underneath the navigation. The guard does not include the call's
 * dock, so in a call it stands one gap above the dock's measured height instead (index.css): from
 * the guard alone it sat 87 px into the dock at 375 in a call of two (16 Dec 2026).
 *
 * ⚠️ IT WATCHES YOU ACROSS THE WHOLE PAGE, which is what makes a creature in a corner read
 * as company rather than as a sticker. The rig has moved the head and the eyes since the stances
 * landed, and the Minions room advertises it — but the room's pet is one you are leaning over, so
 * `'hover'` was enough there, and this one was left with no watching at all. Your cursor is almost
 * never on top of a thing pinned in a corner: for this pet, following the pointer anywhere on the
 * screen is not a richer mode, it is the only one that would ever fire.
 *
 * ⚠️ AND A POKE MAKES IT ALERT rather than only faster. `alert` is the stance the rig
 * describes as the pose before it does something, which is exactly what being prodded is. It uses
 * the timer that was already here and keeps no state about the pet — there is deliberately
 * nothing in this corner that can be neglected.
 *
 * ⚠️ ITS SIZE COMES FROM THE SCREEN, NOT FROM A NUMBER. It was a fixed 104 pixels, which is a
 * reasonable ornament on a laptop, a third of the width of a phone, and a speck on a big monitor
 * — reported as "very tiny compared to my screen", which it was, on the screen it was being
 * looked at on. A fraction of the SHORT side tracks all three, and the floor and ceiling stop a
 * phone getting a creature it has to look around and a wall display getting a poster.
 */

/** the short side of the window, live, because a pet should not need a reload to fit */
function useShortSide(): number {
  const [n, setN] = useState(() => Math.min(window.innerWidth, window.innerHeight))
  useEffect(() => {
    const on = () => setN(Math.min(window.innerWidth, window.innerHeight))
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return n
}

const REST = 0.45

/**
 * True while something a person can press is under the pet's corner — see cornerClear.ts.
 *
 * ⚠️ ASKED WHEN THE PAGE SETTLES, NOT AS IT MOVES. A scroll, a resize, a room change or the page's
 * own content changing (a conversation opening, Back to top appearing) asks again a moment after
 * it stops, so the pet does not flicker across every button a scroll passes over.
 *
 * ⚠️ AND ASKED OF WHERE IT STANDS, NOT WHERE IT HAS GONE. Stepping aside moves the pet's BODY
 * with a transform; the frame it is measured by keeps its place, so the answer cannot change just
 * because the pet moved — which is what would make it come back, find the button again, and go,
 * for ever.
 */
function useStepAside(
  frame: RefObject<HTMLDivElement | null>,
  shown: boolean,
  /** the pet's size in pixels: a bigger pet covers more, so it asks again */
  size: number,
): boolean {
  const [aside, setAside] = useState(false)
  useEffect(() => {
    if (!shown) return
    let t = 0
    const check = () => {
      const el = frame.current
      if (!el) return
      const hit = pressableUnder(
        el.getBoundingClientRect(),
        (x, y) => document.elementsFromPoint(x, y),
        (n) => el.contains(n),
      )
      setAside(hit != null)
    }
    const run = () => {
      t = 0
      check()
    }
    /* a scroll is waited out: asked once it has stopped */
    const soon = (ms: number) => {
      window.clearTimeout(t)
      t = window.setTimeout(run, ms)
    }
    /**
     * ⚠️ BUT A CHANGING PAGE IS NOT WAITED OUT, only rationed. A room that redraws its own markup
     * every few frames never stops changing, and a wait that restarts on each change would never
     * ask at all — the pet would keep whatever answer it had when the room opened.
     */
    const atMost = (ms: number) => {
      if (!t) t = window.setTimeout(run, ms)
    }
    const settled = () => soon(200)
    soon(60)
    /* capture, so a room that scrolls inside itself (a chat's message list) is heard too */
    window.addEventListener('scroll', settled, { passive: true, capture: true })
    window.addEventListener('resize', settled)
    window.addEventListener('hashchange', settled)
    const mo = new MutationObserver(() => atMost(250))
    mo.observe(document.body, { childList: true, subtree: true })
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('scroll', settled, { capture: true })
      window.removeEventListener('resize', settled)
      window.removeEventListener('hashchange', settled)
      mo.disconnect()
    }
  }, [frame, shown, size])
  return shown && aside
}

export function PetCompanion() {
  const want = useSyncExternalStore(subscribeCompanion, companion, companion)
  const mine = useSyncExternalStore(subscribePets, pets, pets)
  const shortSide = useShortSide()

  const still = useMotionReduced()
  const frame = useRef<HTMLDivElement>(null)
  /* the same pet as the render below picks, asked before any early return (rules of hooks) */
  const shown = want.on && mine.length > 0
  const size = Math.round(cornerSize(shortSide) * want.size)
  const aside = useStepAside(frame, shown, size)

  const [awake, setAwake] = useState(false)
  useEffect(() => {
    if (!awake) return
    const t = window.setTimeout(() => setAwake(false), 2600)
    return () => window.clearTimeout(t)
  }, [awake])

  if (!want.on) return null
  /* the one you chose, or the one you have — a name that no longer matches anything is somebody
     having let that pet go, not a reason to show nothing */
  const pet = mine.find((p) => p.name === want.name) ?? mine[0]
  if (!pet) return null

  return (
    <div ref={frame} className={'pet-corner' + (aside ? ' is-aside' : '')}>
      {/* ⚠️ inert while aside: off the edge and out of the tab order, so a keyboard cannot land
          on a pet nobody can see */}
      <div className="pet-corner-body" inert={aside}>
        <button
          className="pet-corner-poke"
          onClick={() => setAwake(true)}
          title={still ? pet.name : `Say hello to ${pet.name}`}
        >
          <PetView
            art={pet.art}
            size={size}
            energy={still ? 0 : awake ? 1 : REST}
            stance={awake ? 'alert' : 'idle'}
            watch="page"
            label={`${pet.name}, in the corner`}
          />
        </button>
        {/* ⚠️ ON THE PET, not in a settings page. See the note in companion.ts — the way to stop
          looking at an overlay must be where you are already looking. */}
        <button
          className="pet-corner-away"
          onClick={() => setCompanion({ on: false })}
          title={`Put ${pet.name} away — the Minions room brings them back`}
          aria-label={`Put ${pet.name} away`}
        >
          ✕
        </button>
      </div>
    </div>
  )
}
