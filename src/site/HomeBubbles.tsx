import { useCallback, useEffect, useRef, useState } from 'react'
import { stepBubbles, type Bubble } from '../gpu/bubbles'
import { useMotionReduced } from '../ui/useMotion'
import { paintBubble } from './bubblePaint'
import {
  BIGGEST,
  breathe,
  carry,
  COMPANY,
  fitSky,
  letGo,
  popOne,
  press,
  seedSky,
  setDown,
  settle,
  SKY_BUBBLES,
  TAKEN_BACK,
  unpress,
  whole,
} from './bubbleToy'
import { isOurs } from './press'
import { useOnScreen } from './useOnScreen'

/**
 * Soap bubbles you can blow and pop, on the front door, with no account and no WebGPU.
 *
 * ⚠️ THE LAB'S OWN STEP, ON A PLAIN CANVAS. Every frame is `stepBubbles` from src/gpu/bubbles.ts —
 * the function the Lab's toy runs — and every colour is the Lab's thin-film sum (bubblePaint.ts).
 * What this is not is the Lab's renderer: that one shades each pixel on the graphics card, and a
 * front page cannot ask a visitor's browser for that before it has shown them anything.
 *
 * ⚠️ IT RUNS ONLY WHILE SOMEBODY CAN SEE IT, and not at all for a visitor who asked for less
 * motion. For them the sky is a picture that changes when they press it: a tap sets a bubble down,
 * a tap on a bubble takes it away, and nothing drifts, grows or bursts.
 *
 * ⚠️ EVERYTHING A FINGER CAN DO, A KEY CAN DO. The canvas is a picture to a screen reader and takes
 * no focus; the two buttons under it blow a bubble and pop one, so the toy is not a mouse's alone.
 *
 * ⚠️ `touch-action: pan-y` (landing.css), NOT `none`. This is a band the full width of a phone, and
 * a canvas that swallowed every touch would be a place the page cannot be scrolled from. A swipe up
 * or down scrolls; a hold or a sideways drag is the toy's.
 *
 * ⚠️ AND A SWIPE THAT SCROLLS MUST NOT ALSO PLAY. The browser cannot know a touch is a scroll
 * until the finger has moved, so the sky is told about every touch first and told to forget it a
 * moment later (`pointercancel`). A thumb landing on this band to scroll past it used to burst
 * whatever was under it, every time. So a press the browser takes back in its first moment is
 * undone (`unpress`), and with motion reduced — where a press changes the picture for good —
 * nothing happens until the tap is a tap: that half listens for `click`, which a scroll never is.
 *
 * ⚠️ ONE FINGER OWNS A PRESS. Every pointer event is checked against the pointer that started the
 * press. Without that, a second finger's bubble was carried and let go by the first finger's
 * move and lift, because "the held bubble" was the only thing either handler asked about.
 */
export function HomeBubbles({
  label,
  emptyLabel,
  tryIt,
  tryStill,
}: {
  /** what the picture is of, while there is a bubble in it */
  label: string
  /** and when there is none: "soap bubbles" beside "0 in the air" would not be true */
  emptyLabel: string
  /** how to play, and how to play when nothing may move */
  tryIt: string
  tryStill: string
}) {
  const cv = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const still = useMotionReduced()
  const seen = useOnScreen(box)
  const sky = useRef({
    list: [] as Bubble[],
    w: 0,
    h: 0,
    /** the seed of the bubble on a finger, if there is one */
    held: null as number | null,
    trail: [] as { x: number; y: number; t: number }[],
    /** the next bubble's seed: past the six the sky starts with */
    next: SKY_BUBBLES.length + 1,
    /** seconds since the sky last made a bubble of its own */
    quiet: 0,
    /** the press in progress: whose it is, the sky as it found it, what it started, and for how
        long on the sky's own clock */
    press: null as null | { pointer: number; before: Bubble[]; made: number | null; age: number },
  })
  const [count, setCount] = useState(SKY_BUBBLES.length)
  const shown = useRef(SKY_BUBBLES.length)
  /* what a button just did, for somebody who cannot see the sky. Only the buttons speak: the
     count changes by itself every few seconds, and a status that read each one out would never
     be quiet. ⚠️ NUMBERED, because a screen reader announces a CHANGE: "Nothing to pop." set
     twice is the same string, React writes nothing, and the second press is met with silence. */
  const [said, setSaid] = useState({ n: 0, text: '' })
  const say = (text: string) => setSaid((was) => ({ n: was.n + 1, text }))

  const paint = useCallback(() => {
    const c = cv.current
    const s = sky.current
    if (!c || !s.w) return
    /* capped: a 3x phone would otherwise paint nine times the pixels of a picture this soft */
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = Math.round(s.w * dpr)
    const H = Math.round(s.h * dpr)
    if (c.width !== W || c.height !== H) {
      c.width = W
      c.height = H
    }
    const g = c.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, s.w, s.h)
    for (const b of s.list) paintBubble(g, b.x, b.y, b.r, b.film, b.popping)
  }, [])

  /** the number under the sky follows the sky, and only when it changes */
  const recount = useCallback(() => {
    const n = whole(sky.current.list)
    if (n !== shown.current) {
      shown.current = n
      setCount(n)
    }
  }, [])

  /* the sky is measured, filled the first time it has a size, and painted */
  useEffect(() => {
    const c = cv.current
    if (!c) return
    const measure = () => {
      const r = c.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return
      const s = sky.current
      if (!s.w) s.list = seedSky(r.width, r.height)
      else if (r.width !== s.w || r.height !== s.h)
        s.list = fitSky(s.list, s, { w: r.width, h: r.height })
      s.w = r.width
      s.h = r.height
      paint()
    }
    measure()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    ro?.observe(c)
    return () => ro?.disconnect()
  }, [paint])

  /* the clock: only while it is on screen, and never under reduced motion */
  useEffect(() => {
    if (still || !seen) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const s = sky.current
      /* a tab left and come back to must not make one enormous step */
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000))
      last = now
      if (s.w) {
        let list = stepBubbles(s.list, dt, s.w, s.h)
        /* the Lab lets a held bubble reach 140px; this sky is shorter than that */
        const cap = s.h * BIGGEST
        if (s.held !== null) list = list.map((b) => (b.held && b.r > cap ? { ...b, r: cap } : b))
        /* a sky that has thinned out makes a bubble of its own, so it is never a blank box:
           every film drains and bursts in under a minute, and the page may be open for an hour */
        s.quiet += dt
        if (s.press) s.press.age += dt
        if (s.held === null && whole(list) < COMPANY && s.quiet > 1.4) {
          list = breathe(list, s.w, s.h, s.next++)
          s.quiet = 0
        }
        s.list = list
        paint()
        recount()
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [still, seen, paint, recount])

  /**
   * after a change with no clock running: nothing is mid-burst, and the picture is redrawn.
   *
   * ⚠️ THE CLOCK IS STOPPED OFF SCREEN AS WELL AS UNDER REDUCED MOTION, and a button keeps the
   * keyboard after the page has been scrolled away from it. A press there changed the sky and drew
   * nothing, so the picture was the one from before it until the clock next ran.
   */
  const settleNow = useCallback(() => {
    const s = sky.current
    s.list = settle(s.list)
    s.held = null
    s.press = null
    s.trail = []
    paint()
    recount()
  }, [paint, recount])

  /* less motion asked for while the page is open: the clock above has just stopped, and whatever
     was mid-burst or on a finger at that moment would stay exactly so, drawn and uncounted */
  useEffect(() => {
    if (still) settleNow()
  }, [still, settleNow])

  const where = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp }
  }

  /** with motion reduced: a tap on a bubble takes it away, a tap on sky sets one down */
  const tap = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const s = sky.current
    if (!still || !s.w) return
    const p = where(e)
    const got = press(s.list, p.x, p.y, s.next)
    s.list = got.held === null ? got.list : setDown(s.list, p.x, p.y, s.w, s.h, s.next)
    s.next++
    settleNow()
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = sky.current
    /* the main button, a finger or a pen's tip. A right-click is for the browser's menu, and
       used to burst a bubble on its way to opening it. */
    if (still || !s.w || !isOurs(e)) return
    const p = where(e)
    /* a finger the browser never said had lifted — a second touch, a capture it refused. Let
       that bubble go before starting another, or it stays on a finger nobody has. */
    if (s.held !== null) s.list = letGo(s.list, s.held, [])
    const before = s.list
    const got = press(s.list, p.x, p.y, s.next++)
    s.list = got.list
    s.held = got.held
    s.press = { pointer: e.pointerId, before, made: got.held, age: 0 }
    s.trail = [p]
    s.quiet = 0
    if (got.held !== null) {
      /* so a drag that leaves the canvas still ends here. An enhancement: the press has already
         happened, and a pointer the browser will not capture must not undo it. */
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* a synthetic or already-released pointer */
      }
    }
  }

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = sky.current
    if (s.held === null || s.press?.pointer !== e.pointerId) return
    const p = where(e)
    s.list = carry(s.list, s.held, p.x, p.y)
    s.trail = [...s.trail.slice(-5), p]
  }

  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = sky.current
    if (s.press?.pointer !== e.pointerId) return
    s.press = null
    if (s.held === null) return
    s.list = letGo(s.list, s.held, s.trail)
    s.held = null
    s.trail = []
  }

  /** the browser took the touch back, which on a phone nearly always means: to scroll with */
  const cancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = sky.current
    const mine = s.press
    if (!mine || mine.pointer !== e.pointerId) return
    /* a bubble that had been held a while was being played with: let it go, as a lift would */
    if (mine.age >= TAKEN_BACK) return up(e)
    s.list = unpress(s.list, mine.before, mine.made)
    s.press = null
    s.held = null
    s.trail = []
    recount()
  }

  const blowOne = () => {
    const s = sky.current
    if (!s.w) return
    s.list = breathe(s.list, s.w, s.h, s.next++)
    s.quiet = 0
    say(`Blew a bubble. ${whole(s.list)} in the air.`)
    if (still || !seen) settleNow()
    else recount()
  }

  const burstOne = () => {
    const s = sky.current
    const had = whole(s.list)
    s.list = popOne(s.list)
    const left = whole(s.list)
    /* or the sky, which tops itself up when it has been left alone, blows one back the very next
       frame and the count under it never shows the pop */
    s.quiet = 0
    say(left < had ? `Popped one. ${left} in the air.` : 'Nothing to pop.')
    if (still || !seen) settleNow()
    else recount()
  }

  return (
    <div className="lp-lab-side">
      <div className="lp-lab-art">
        <div className="home-lab" ref={box}>
          <canvas
            ref={cv}
            className="home-lab-sky"
            role="img"
            aria-label={count > 0 ? label : emptyLabel}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={cancel}
            onLostPointerCapture={up}
            onClick={tap}
          />
        </div>
      </div>
      <div className="lp-toy-row">
        <button type="button" className="btn lp-toy-btn" onClick={blowOne}>
          Blow a bubble
        </button>
        <button
          type="button"
          className="btn lp-toy-btn"
          onClick={burstOne}
          aria-disabled={count === 0}
        >
          Pop one
        </button>
        {/* ⚠️ ONE PIECE OF TEXT, not {count} and then the words. A browser's translator swaps each
            piece for one of its own and leaves React holding the old one, so on a translated page
            the number stayed at 6 whatever was blown. */}
        <span className="muted lp-toy-count">{`${count} in the air`}</span>
        <span className="sr-only" role="status">
          {/* a new element each time, so the same words twice are still something to announce */}
          <span key={said.n}>{said.text}</span>
        </span>
      </div>
      <p className="muted lp-try">{still ? tryStill : tryIt}</p>
    </div>
  )
}
