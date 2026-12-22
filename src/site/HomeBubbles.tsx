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
  whole,
} from './bubbleToy'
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
 */
export function HomeBubbles({
  label,
  tryIt,
  tryStill,
}: {
  label: string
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
  })
  const [count, setCount] = useState(SKY_BUBBLES.length)
  const shown = useRef(SKY_BUBBLES.length)
  /* what a button just did, for somebody who cannot see the sky. Only the buttons speak: the
     count changes by itself every few seconds, and a status that read each one out would never
     be quiet. */
  const [said, setSaid] = useState('')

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

  /** after a change with no clock running: nothing is mid-burst, and the picture is redrawn */
  const settleNow = () => {
    sky.current.list = settle(sky.current.list)
    sky.current.held = null
    paint()
    recount()
  }

  const where = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp }
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = sky.current
    if (!s.w) return
    const p = where(e)
    if (still) {
      /* no growing and no bursting: a tap on a bubble takes it away, a tap on sky sets one down */
      const got = press(s.list, p.x, p.y, s.next)
      s.list = got.held === null ? got.list : setDown(s.list, p.x, p.y, s.w, s.h, s.next)
      s.next++
      settleNow()
      return
    }
    /* a finger the browser never said had lifted — a second touch, a capture it refused. Let
       that bubble go before starting another, or it stays on a finger nobody has. */
    if (s.held !== null) s.list = letGo(s.list, s.held, [])
    const got = press(s.list, p.x, p.y, s.next++)
    s.list = got.list
    s.held = got.held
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
    if (s.held === null) return
    const p = where(e)
    s.list = carry(s.list, s.held, p.x, p.y)
    s.trail = [...s.trail.slice(-5), p]
  }

  const up = () => {
    const s = sky.current
    if (s.held === null) return
    s.list = letGo(s.list, s.held, s.trail)
    s.held = null
    s.trail = []
  }

  const blowOne = () => {
    const s = sky.current
    if (!s.w) return
    s.list = breathe(s.list, s.w, s.h, s.next++)
    s.quiet = 0
    setSaid(`Blew a bubble. ${whole(s.list)} in the air.`)
    if (still) settleNow()
    else recount()
  }

  const burstOne = () => {
    const s = sky.current
    const had = whole(s.list)
    s.list = popOne(s.list)
    const left = whole(s.list)
    setSaid(left < had ? `Popped one. ${left} in the air.` : 'Nothing to pop.')
    if (still) settleNow()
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
            aria-label={label}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onLostPointerCapture={up}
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
        <span className="muted lp-toy-count">{count} in the air</span>
        <span className="sr-only" role="status">
          {said}
        </span>
      </div>
      <p className="muted lp-try">{still ? tryStill : tryIt}</p>
    </div>
  )
}
