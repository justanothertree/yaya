import { useCallback, useEffect, useRef } from 'react'
import { useMotionReduced } from '../ui/useMotion'
import { isOurs } from './press'
import { snakePaint, watchPage } from './toyInk'

/**
 * A snake playing itself on the front page, which you can take over.
 *
 * ⚠️ IT PLAYS ITSELF FIRST. A dead board waiting to be pressed is indistinguishable from a
 * picture, and the point of a live tile is that a visitor sees movement and understands without
 * being told. So it runs on its own, and the moment you steer it, it is yours.
 *
 * ⚠️ UNLESS THE VISITOR ASKED FOR LESS MOTION, AND THEN IT HAS NO CLOCK AT ALL. This tile never
 * asked. It started its loop whenever it was on screen, so on a page set to "reduce motion",
 * where the creatures, the bubbles and the strings all held still, the one thing left moving was
 * a snake nobody was playing (docs/OPEN-DECISIONS.md §43e). For that visitor the board is a
 * picture of a snake and an apple, and a press moves it ONE SQUARE: the visitor is the clock.
 * It is the answer the bubbles give (HomeBubbles: a tap sets one down), and it leaves the game a
 * game, since a square at a time it can still be walked onto the apple or into the wall.
 *
 * Starting the loop on the first press was the other choice, and it was not taken. Six seconds
 * after the last press the autopilot takes the board back, and from then on it is moving on its
 * own again, for somebody who asked it not to.
 *
 * ⚠️ THE AUTOPILOT IS DELIBERATELY MEDIOCRE — greedy toward the apple, and it only refuses a
 * move that kills it on the very next step. A perfect solver fills the board and then has
 * nowhere to go, which looks like a hang; a bad one dies in four seconds and looks broken. What
 * is wanted is a snake that keeps eating, occasionally dies, and starts again without ceremony —
 * exactly what somebody glancing at it expects a snake to do.
 *
 * ⚠️ IT STOPS WHEN IT IS NOT ON SCREEN. A front-page loop that keeps ticking while the reader is
 * three sections down is a battery cost for nothing, and this page now has enough on it that
 * "nobody will notice one more" stops being true.
 *
 * ⚠️ BUT NOT VIA IntersectionObserver, which was the first attempt and froze the board solid.
 * In an embedded view the observer reported nothing at all — not false, NOTHING — so the loop
 * paused on mount and had no event that could ever start it again. A pause whose only resume
 * signal is an observer that may never speak is not a pause, it is a hang, and it looks exactly
 * like a broken tile. A rect against the viewport is one layout read, answers the same question,
 * and cannot fail to answer it; the interval below then guarantees a recovery even if every
 * event were missed.
 *
 * ⚠️ ARROW KEYS ARE NOT BOUND TO THE WINDOW. They page between sections of this site — the
 * visualiser's pin and the profile editor's grip have both been bitten by it — so steering only
 * takes the keys while the board itself has focus, and it swallows them when it does.
 */

/**
 * ⚠️ THE COLUMNS ARE MEASURED, NOT DECLARED. A fixed 26x11 grid is a 2.4:1 board sitting in a
 * 6:1 tile, so it was letterboxed into the middle third with dead space either side — a game of
 * snake apologising for the space it was given. Rows are fixed (they set the cell size at this
 * height) and columns are however many of those cells fit across.
 */
const ROWS = 9
const MIN_COLS = 12
const MAX_COLS = 48
/** ms per step. Slow enough to read as a game rather than a screensaver. */
const STEP = 120
/** how long a taken-over game sits idle before the autopilot takes it back */
const HANDBACK_MS = 6000

type P = { x: number; y: number }
const DIRS: Record<string, P> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
}

export function HomeSnake() {
  /** asked for less motion, by the system or by the site's own switch: no clock, see the top */
  const still = useMotionReduced()
  const ref = useRef<HTMLCanvasElement | null>(null)
  const raf = useRef(0)
  const lastStep = useRef(0)
  const snake = useRef<P[]>([])
  const dir = useRef<P>({ x: 1, y: 0 })
  /** the way the head last MOVED, which is what a turn is measured against: see `steer` */
  const went = useRef<P>({ x: 1, y: 0 })
  const apple = useRef<P>({ x: 0, y: 0 })
  const cols = useRef(26)
  /** when a person last steered; 0 means the autopilot has it */
  const humanAt = useRef(0)
  const visible = useRef(true)
  /** what it is painted with: a dark page's paints until the page says it is a light one */
  const paint = useRef(snakePaint(false))

  const place = useCallback(() => {
    const taken = new Set(snake.current.map((s) => `${s.x},${s.y}`))
    for (let i = 0; i < 200; i++) {
      const p = { x: Math.floor(Math.random() * cols.current), y: Math.floor(Math.random() * ROWS) }
      /* ⚠️ the same bug this repo already fixed in the real game: an apple placed without
         checking the body spawns INSIDE the snake and is eaten instantly, or never. */
      if (!taken.has(`${p.x},${p.y}`)) return (apple.current = p)
    }
    return (apple.current = { x: 0, y: 0 })
  }, [])

  const reset = useCallback(() => {
    snake.current = [
      { x: 4, y: 5 },
      { x: 3, y: 5 },
      { x: 2, y: 5 },
    ]
    dir.current = { x: 1, y: 0 }
    went.current = { x: 1, y: 0 }
    /**
     * ⚠️ THE AUTOPILOT GETS IT BACK ON A DEATH, rather than the person keeping it for the rest
     * of HANDBACK_MS. Tap once and wander off and the snake held your last direction, drove into
     * the wall, restarted, drove into the same wall again — three or four times over six seconds.
     * A board restarting on a loop looks broken; one playing itself looks alive. Tapping again
     * takes it straight back.
     */
    humanAt.current = 0
    place()
  }, [place])

  /** would this move kill us on the very next step? */
  /* ⚠️ MEMOISED, AND SO IS `autopilot` BELOW, BECAUSE `step` NAMES THEM AND THE LOOP NAMES
     `step`. Both read refs only -- the snake, the apple, the column count -- so an empty dep
     list is the truth rather than a shortcut. Left as plain functions they would be a new
     identity every render, `step` with them, and the rAF loop that depends on `step` would be
     torn down and rebuilt every render: CLAUDE.md §7's own example. */
  const fatal = useCallback((d: P) => {
    const h = snake.current[0]
    const n = { x: h.x + d.x, y: h.y + d.y }
    if (n.x < 0 || n.y < 0 || n.x >= cols.current || n.y >= ROWS) return true
    // the tail vacates as we move, so the last cell is not an obstacle
    return snake.current.slice(0, -1).some((s) => s.x === n.x && s.y === n.y)
  }, [])

  const autopilot = useCallback(() => {
    const h = snake.current[0]
    const a = apple.current
    const want: P[] = []
    if (a.x !== h.x) want.push({ x: Math.sign(a.x - h.x), y: 0 })
    if (a.y !== h.y) want.push({ x: 0, y: Math.sign(a.y - h.y) })
    // then anything at all that is not suicide, preferring to carry on straight
    want.push(dir.current, { x: 0, y: -1 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 1, y: 0 })
    for (const d of want) if (!fatal(d)) return d
    return dir.current
  }, [fatal])

  const step = useCallback(() => {
    const auto = !humanAt.current || performance.now() - humanAt.current > HANDBACK_MS
    if (auto) {
      humanAt.current = 0
      dir.current = autopilot()
    } else if (fatal(dir.current)) {
      /* a person drove into a wall: that is a real death, and starting over immediately is
         friendlier on a tile than a "you died" that nobody asked to read */
      reset()
      return
    }
    const h = snake.current[0]
    const n = { x: h.x + dir.current.x, y: h.y + dir.current.y }
    if (n.x < 0 || n.y < 0 || n.x >= cols.current || n.y >= ROWS) return reset()
    if (snake.current.slice(0, -1).some((s) => s.x === n.x && s.y === n.y)) return reset()
    snake.current.unshift(n)
    went.current = dir.current
    if (n.x === apple.current.x && n.y === apple.current.y) place()
    else snake.current.pop()
  }, [place, reset, autopilot, fatal])

  const draw = useCallback(() => {
    const c = ref.current
    const g = c?.getContext('2d')
    if (!c || !g) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = c.width / dpr
    const h = c.height / dpr
    const cell = h / ROWS
    const ox = (w - cell * cols.current) / 2
    const oy = 0
    g.clearRect(0, 0, w, h)

    const a = apple.current
    g.fillStyle = paint.current.apple
    g.beginPath()
    g.arc(ox + (a.x + 0.5) * cell, oy + (a.y + 0.5) * cell, cell * 0.32, 0, Math.PI * 2)
    g.fill()

    const body = snake.current
    for (let i = 0; i < body.length; i++) {
      const s = body[i]
      /* the head is solid and the tail thins out, so which way it is going is readable at a
         glance on a board this small */
      g.globalAlpha = 1 - (i / Math.max(body.length, 1)) * 0.55
      g.fillStyle = i === 0 ? paint.current.head : paint.current.body
      g.fillRect(ox + s.x * cell + 1, oy + s.y * cell + 1, cell - 2, cell - 2)
    }
    g.globalAlpha = 1
  }, [])

  const fit = useCallback(() => {
    const c = ref.current
    if (!c) return
    const r = c.getBoundingClientRect()
    if (!r.width || !r.height) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.round(r.width * dpr)
    const h = Math.round(r.height * dpr)
    if (c.width === w && c.height === h) return
    c.width = w
    c.height = h
    c.getContext('2d')?.setTransform(dpr, 0, 0, dpr, 0, 0)
    const next = Math.max(MIN_COLS, Math.min(MAX_COLS, Math.floor(r.width / (r.height / ROWS))))
    if (next !== cols.current) {
      cols.current = next
      /* ⚠️ a narrower board can leave the snake or the apple outside it, and a body hanging off
         the edge never collides with anything again — so a real change of width starts over. */
      onCols.current?.()
    }
  }, [])
  /** set below: fit() runs before reset exists, so the callback is handed over rather than closed on */
  const onCols = useRef<null | (() => void)>(null)

  const loop = useCallback(
    (now: number) => {
      if (now - lastStep.current >= STEP) {
        lastStep.current = now
        step()
      }
      draw()
      raf.current = visible.current ? requestAnimationFrame(loop) : 0
    },
    [step, draw],
  )

  /* the board and its first picture, which every visitor gets */
  useEffect(() => {
    onCols.current = reset
    fit()
    reset()
    /**
     * Its paints, which are the page's: a light page gets the darker set (toyInk.ts has why).
     *
     * ⚠️ THIS IS ALSO WHAT DRAWS THE FIRST PICTURE: `watchPage` answers once straight away, and
     * the board is fitted and has a game on it by then. For a while there were two first
     * pictures, one drawn here in the dark page's paints and one a moment later in the page's
     * own, from an effect further down. Nobody saw the first, and taking either away went
     * unnoticed by every test, which is how it was found.
     *
     * ⚠️ AND A NEW THEME IS A NEW PICTURE. With the clock running the next frame would repaint
     * it anyway. With no clock nothing would, and the board would keep the last theme's colours
     * until somebody pressed it.
     */
    const unwatch = watchPage(ref.current, (light) => {
      paint.current = snakePaint(light)
      draw()
    })
    /**
     * ⚠️ A RESIZED CANVAS IS A CLEARED ONE, so a new size is followed by a new picture. With the
     * loop running nobody would see the difference: the next frame repaints it. With no clock
     * nothing would, and the board would sit empty until somebody pressed it.
     */
    const refit = () => {
      fit()
      draw()
    }
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refit)
    if (ro && ref.current) ro.observe(ref.current)
    window.addEventListener('resize', refit)
    return () => {
      unwatch()
      ro?.disconnect()
      window.removeEventListener('resize', refit)
    }
  }, [reset, fit, draw])

  /**
   * The clock, which a visitor who asked for less motion does not get.
   *
   * ⚠️ ITS OWN EFFECT, so that asking for less motion with the page open stops the snake where
   * it is. In one effect with the board above, the switch would also start the game over.
   */
  useEffect(() => {
    if (still) return
    const start = () => {
      if (!raf.current && visible.current) {
        lastStep.current = performance.now()
        raf.current = requestAnimationFrame(loop)
      }
    }
    /** on screen at all? one rect read, no observer to go quiet on us */
    const onScreen = () => {
      const c = ref.current
      if (!c) return false
      if (document.hidden) return false
      const r = c.getBoundingClientRect()
      return r.bottom > 0 && r.top < (window.innerHeight || 0) && r.width > 0
    }
    const check = () => {
      visible.current = onScreen()
      if (visible.current) start()
    }
    check()
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    document.addEventListener('visibilitychange', check)
    /* the belt to the braces: even with every event missed, this picks it up within a second, and
       an idle 1Hz rect read is nothing next to a 60Hz game loop */
    const poll = window.setInterval(check, 1000)
    return () => {
      window.clearInterval(poll)
      window.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
      document.removeEventListener('visibilitychange', check)
      cancelAnimationFrame(raf.current)
      raf.current = 0
    }
  }, [loop, still])

  /** Takes the turn, or says it could not — see the tap handler for why the answer matters. */
  const steer = (d: P) => {
    // no reversing into yourself — the one input that turns a game into an instant death
    /* ⚠️ MEASURED AGAINST THE WAY IT LAST MOVED, NOT THE TURN IT WAS LAST GIVEN. `dir` changes at
       the press and the head moves at the next step, so two presses inside one square (heading
       right: Up, then Left) were each a fair turn from the one before, and together pointed the
       head at its own neck. That is how anybody turns a snake round, and the board started over
       under them for it (found 24 Dec 2026). The second press is refused now and the first
       stands: it goes up, and Left is a fair turn a square later. */
    if (d.x === -went.current.x && d.y === -went.current.y) return false
    dir.current = d
    humanAt.current = performance.now()
    /* with no clock the press is the tick: one square, and the picture of it */
    if (still) {
      step()
      draw()
    }
    return true
  }

  /**
   * Steers toward a point on the board, given in the page's own coordinates.
   *
   * ⚠️ Tap-to-steer relative to the HEAD, not swipe. A swipe on a board this short fights the page
   * scroll, and the board deliberately does not take touch-action away from the page the way the
   * scribble pad has to. Tap where you want it to go.
   */
  const point = (c: HTMLCanvasElement, clientX: number, clientY: number) => {
    const r = c.getBoundingClientRect()
    const cell = r.height / ROWS
    const ox = (r.width - cell * cols.current) / 2
    const oy = 0
    const gx = (clientX - r.left - ox) / cell
    const gy = (clientY - r.top - oy) / cell
    const h = snake.current[0]
    const dx = gx - (h.x + 0.5)
    const dy = gy - (h.y + 0.5)
    const across: P = { x: Math.sign(dx) || 1, y: 0 }
    const down: P = { x: 0, y: Math.sign(dy) || 1 }
    /**
     * ⚠️ TRY THE OTHER AXIS WHEN THE FIRST IS A REVERSE.
     *
     * Taking only the dominant axis made the whole half of the board BEHIND the head a dead
     * zone: moving right, every tap to the left resolved to "go left", which is the one turn
     * that is refused, so the tap did nothing whatsoever. Including taps like left-and-up,
     * where "up" is plainly what was meant. A tile that ignores you reads as broken, not as
     * strict. Only one axis can ever be the reverse, so the fallback always lands.
     */
    if (!steer(Math.abs(dx) > Math.abs(dy) ? across : down)) {
      steer(Math.abs(dx) > Math.abs(dy) ? down : across)
    }
  }

  return (
    <canvas
      ref={ref}
      className="hag-art hag-board"
      tabIndex={0}
      role="application"
      aria-label={
        still
          ? 'A snake holding still — tap it or press an arrow key to move it one square'
          : 'A snake playing itself — tap it or press an arrow key to steer it'
      }
      onKeyDown={(e) => {
        const d = DIRS[e.key]
        /* ⚠️ AN ARROW WITH Alt, Ctrl OR Cmd IS THE BROWSER'S, NOT THE BOARD'S. Alt+Left is Back,
           Cmd+Up is the top of the page. Swallowing those left a focused board holding the
           browser's own shortcuts, and under less motion it turned each into a square. The
           site's arrow listener steps aside for the same three (App.tsx). */
        if (!d || e.altKey || e.ctrlKey || e.metaKey) return
        e.preventDefault()
        e.stopPropagation()
        /* ⚠️ A HELD KEY REPEATS, and with no clock every repeat would be a square: the snake
           would run for somebody who asked for less motion, and faster than its own loop steps
           it for anybody else. One press, one square. The key is still swallowed. */
        if (still && e.repeat) return
        steer(d)
      }}
      onPointerDown={(e) => {
        /* ⚠️ ONLY WHILE IT IS MOVING. A finger landing on the board is a pointerdown whether it
           is a tap or the start of a scroll: the browser says so before it knows which. With the
           snake already moving that costs nothing, a turn. With no clock it would be a square
           for every scroll that began here, on a band a thumb crosses the whole way down the
           page. So under less motion the board waits for the click below. */
        if (still || !isOurs(e)) return
        /* ⚠️ AND THE PAGE STAYS WHERE IT IS. Focus on its own brings the whole board into view, so
           a finger that came down on a board half off the screen, which is how a good many
           scrolls start, had the page jump under it before it had moved (found in review,
           25 Dec 2026; the site as it was did the same). Whoever pressed it can see it. */
        e.currentTarget.focus({ preventScroll: true })
        point(e.currentTarget, e.clientX, e.clientY)
      }}
      onClick={(e) => {
        /* ⚠️ UNDER LESS MOTION A PRESS CHANGES THE PICTURE FOR GOOD, SO IT WAITS UNTIL THE TAP IS
           A TAP. A scroll, a pinch and the right button are never a click. It is the rule the
           bubbles keep (HomeBubbles: "nothing happens until the tap is a tap"). */
        if (!still) return
        e.currentTarget.focus({ preventScroll: true })
        point(e.currentTarget, e.clientX, e.clientY)
      }}
    />
  )
}
