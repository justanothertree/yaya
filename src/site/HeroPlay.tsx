import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { InstrumentId } from '../audio/synth'
import { HomeSequencer, type SeqNote } from './HomeSequencer'
import { ifSynthHere, withSynth } from './homeSynth'
import { isByName, isOurs } from './press'
import { onThemeChange } from './toyInk'
import { useMotionReduced } from '../ui/useMotion'

/**
 * The front door's one toy: twelve keys that actually play, with strings above them that ring.
 *
 * ⚠️ THE PAGE IS THE PORTFOLIO, so the page should DO something rather than list what it can do.
 * Everything else on this site is a room you have to travel to; the complaint about the old front
 * page was that it did not draw anyone in, and a grid of cards describing playable things is not
 * a playable thing. This is the smallest honest version of the site, sitting in the hero.
 *
 * ⚠️ PENTATONIC, so there is no wrong key. Somebody mashing at random has to come away thinking
 * "that sounded nice" rather than "I broke it" — a major scale hands you a semitone clash on the
 * first accidental two-finger press, and that is the press that decides whether they keep going.
 *
 * ⚠️ THE SYNTH IS IMPORTED ON FIRST TOUCH, never on render. For a long time that bought nothing:
 * the synth was in the first download anyway, because the audio dock imported it and App pulled
 * the dock in eagerly. This note said so, and said the bytes would come back the day somebody
 * untangled the rest. That day was 22 Dec 2026: the dock is fetched now
 * (docs/OPEN-DECISIONS.md §41) and the synth is a file of its own, out of the first download.
 * Asked of the build on 23 Dec 2026: a storage key only synth.ts holds was in that file and not
 * in the entry. (This went on to say that a visitor who never presses a key never downloads it.
 * They do, a moment after the page is up: the dock still imports the synth, and the dock is on
 * every page. homeSynth.ts has it.)
 *
 * It was kept dynamic all that time for one reason, and the reason is what paid: the front page
 * must never be the REASON the synth ships. A static import here would make the home page the
 * thing pinning it to first paint. Two tests fail if it does: scripts/boot-graph.test.mjs names
 * synth.ts among the files that wait, and landing.boundary.test.ts holds what this page reaches.
 *
 * ⚠️ NO SOUND UNTIL A DELIBERATE PRESS — not merely because autoplay is blocked. A front page
 * that makes noise at you is the fastest way there is to lose somebody.
 */

/** C major pentatonic: twice up its five notes, and two notes into a third time. */
const NOTES = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86]
const NAMES = ['C', 'D', 'E', 'G', 'A', 'C', 'D', 'E', 'G', 'A', 'C', 'D']
/**
 * What each key is called out loud, which is the letter and how far up it is.
 *
 * ⚠️ THE LETTER ALONE NAMED THREE KEYS "Play C". There are five letters and twelve keys, so a
 * screen reader listing the buttons read the same five names again and again, and somebody
 * steering by voice could not ask for one of them. Looked at, the keys are told apart by where
 * they are. Heard, they had nothing. The letter stays in the name, since it is what is written
 * on the key (landing.a11y.test.tsx holds every name on the page to one thing).
 */
const HOW_HIGH = ['', 'high ', 'top ']
const said = (i: number) => `Play ${HOW_HIGH[Math.floor(i / 5)]}${NAMES[i]}`

/**
 * How many keys a phone gets.
 *
 * ⚠️ BECAUSE TWELVE OF THEM IS 23px EACH, AND THIS IS THE FIRST THING ANYBODY TOUCHES.
 * Measured at 375px: the row is 322 wide with 4px gaps, so twelve keys come out 23 across —
 * under the 24 a target needs, and the only control on the site's front page that failed it.
 * Ten would be 29 and eight is 37.
 *
 * ⚠️ EIGHT RATHER THAN TEN, even though ten is the tidier cut — two complete pentatonic
 * octaves against one and a half. The scale is exactly why that does not matter: a major
 * pentatonic has no wrong notes in it, which is the promise the line under this makes out
 * loud, so a partial octave sounds every bit as good. 37px is a finger; 29 is a fingernail.
 *
 * ⚠️ AND ON WIDTH RATHER THAN POINTER, because what runs out here is room. A narrow
 * window on a desktop has the same 23px problem and the same answer.
 */
const FEW = 8
const NARROW = '(max-width: 480px)'

/**
 * ⚠️ Marimba on purpose: soft attack, short decay, nothing to hold. The patches with a slow swell
 * are the ones still under investigation for clicking on release, and the front page is not where
 * anybody should find that out. It also forgives someone hammering one key, which they will.
 */
const INSTRUMENT: InstrumentId = 'marimba'
/** how long a key stays down when it was pressed by name, with nothing there to lift */
const TAP_MS = 250
/** its own part, so the hero never inherits whatever the instrument room was left set to */
const PART = 'home-hero'
const FX = { echo: 0.16, echoTime: 0.26, space: 0.3, vibrato: 0, glide: 0, tone: 0.5 }
const GAIN = 0.5

const ROWS = 4
const LIFE = 2.6
/** px per second a pluck travels out along its string */
const SPEED = 190
const PACKET = 46
const AMP = 9
const IDLE_AMP = 2.6
const STEP = 6

type Pluck = { x: number; row: number; t0: number }

export function HeroPlay() {
  const band = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const keys = useRef<HTMLDivElement>(null)
  const plucks = useRef<Pluck[]>([])
  const held = useRef<Set<number>>(new Set())
  /** which key each finger is on, by its pointerId; null for one that has slid off them */
  const under = useRef<Map<number, number | null>>(new Map())
  const running = useRef(false)
  const visible = useRef(true)
  /** handed out by the draw effect so a key press can wake the loop without owning it */
  const startRef = useRef<(() => void) | null>(null)

  /**
   * ⚠️ READ AT MOUNT AND THEN WATCHED, because a phone turned on its side crosses this
   * and a window gets dragged. matchMedia's own `change` is the thing to listen to rather than
   * `resize`: it fires once when the answer actually changes instead of on every pixel.
   */
  const [count, setCount] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(NARROW).matches ? FEW : NOTES.length,
  )
  useEffect(() => {
    const mq = window.matchMedia(NARROW)
    const on = () => setCount(mq.matches ? FEW : NOTES.length)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  /**
   * ⚠️ THROUGH THE HOOK, BECAUSE NOT EVERY PLACE THIS IS DRAWN IS RENDERED AGAIN. It was a plain
   * read, and on the page that worked, since App renders the page again when the answer changes.
   * In canvas mode this sits in a window whose contents are made once and kept, so somebody who
   * asked for less motion with that window open went on getting waves until it was closed (found
   * in review, 24 Dec 2026). The note grid below asks the same way and is not this file's: it is
   * drawn again with this, so it hears the answer too.
   */
  const still = useMotionReduced()

  /* ── the strings ─────────────────────────────────────────────────────────── */
  useEffect(() => {
    const el = cv.current
    const box = band.current
    if (!el || !box) return
    const ctx = el.getContext('2d')
    if (!ctx) return

    let w = 0
    let h = 0
    let stroke = '#7c6af7'
    let readAt = -1

    /**
     * ⚠️ The canvas is absolutely positioned inside the band, so its ATTRIBUTES can be whatever
     * the screen wants without ever feeding back into layout. The profile art block learned this
     * the expensive way: a canvas with no CSS size lays out at its attribute size, so measuring
     * the parent and multiplying by devicePixelRatio grew the parent, which grew the canvas.
     */
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = Math.round(box.clientWidth)
      h = Math.round(box.clientHeight)
      if (w < 1 || h < 1) return false
      const bw = Math.round(w * dpr)
      const bh = Math.round(h * dpr)
      if (el.width !== bw || el.height !== bh) {
        el.width = bw
        el.height = bh
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      return true
    }

    const draw = (tMs: number) => {
      const t = tMs / 1000
      /* ⚠️ once a second, not once a frame: getComputedStyle forces a style recalc, and the
         accent only changes when somebody changes the theme. */
      if (t - readAt > 1) {
        readAt = t
        const v = getComputedStyle(box).getPropertyValue('--accent').trim()
        if (v) stroke = v
      }
      ctx.clearRect(0, 0, w, h)
      ctx.strokeStyle = stroke
      ctx.lineCap = 'round'

      const live = plucks.current
      for (let r = 0; r < ROWS; r++) {
        const y0 = ((r + 0.5) / ROWS) * h
        let energy = 0
        /* ⚠️ thicker toward the bottom, like the bass strings of anything with strings on it.
           Four identical hairlines read as ruled notepad paper — measured by looking at it. */
        ctx.lineWidth = 1 + (ROWS - 1 - r) * 0.45
        ctx.beginPath()
        for (let x = 0; x <= w; x += STEP) {
          let d = still
            ? 0
            : IDLE_AMP *
              (Math.sin(x * 0.011 + t * 0.5 + r * 1.7) + 0.4 * Math.sin(x * 0.027 - t * 0.31 + r))
          for (const p of live) {
            if (p.row !== r) continue
            const age = t - p.t0
            const fade = 1 - age / LIFE
            if (fade <= 0) continue
            const off = Math.abs(x - p.x) - age * SPEED
            const env = Math.exp(-(off * off) / (2 * PACKET * PACKET)) * fade
            d += AMP * env * Math.sin(off * 0.055)
            if (fade > energy) energy = fade
          }
          if (x === 0) ctx.moveTo(x, y0 + d)
          else ctx.lineTo(x, y0 + d)
        }
        /* the string you plucked is the bright one */
        ctx.globalAlpha = 0.24 + 0.62 * energy
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    /**
     * Is there anything here to move? Left alone, only where motion is allowed. After a note
     * somebody played, always, until it has died away.
     *
     * ⚠️ ONE QUESTION, ASKED BY EVERYTHING THAT STARTS THE LOOP AND BY THE LOOP ITSELF. Only the
     * loop used to ask about the note. What started it again asked about motion and nothing
     * else, so under less motion a string that was ringing as the hero was scrolled away stopped
     * in the middle of its wave and was still bent when they came back, and nothing drew it
     * straight until the next press. Less motion turned on while the grid played did it to all
     * four (found in review, 25 Dec 2026, and the site as it was did the same). Asked here, the
     * loop runs the note out, draws the strings flat and stops itself.
     */
    const lively = () => !still || plucks.current.length > 0

    let raf = 0
    const frame = (t: number) => {
      const now = t / 1000
      plucks.current = plucks.current.filter((p) => now - p.t0 < LIFE)
      draw(t)
      /* ⚠️ stops dead when there is nothing moving and nothing to move it. A front page holding a
         rAF open forever is a battery cost paid by everybody who only scrolled past. */
      const wanted = visible.current && !document.hidden && lively()
      if (wanted) raf = requestAnimationFrame(frame)
      else running.current = false
    }
    const start = () => {
      if (running.current) return
      running.current = true
      raf = requestAnimationFrame(frame)
    }
    startRef.current = start

    if (size()) {
      if (lively()) start()
      else draw(performance.now())
    }

    const ro = new ResizeObserver(() => {
      if (!size()) return
      if (still || !running.current) draw(performance.now())
      if (lively()) start()
    })
    ro.observe(box)

    /* only animate while it is actually on somebody's screen */
    const io = new IntersectionObserver(
      ([e]) => {
        visible.current = e.isIntersecting
        if (e.isIntersecting && lively()) start()
      },
      { threshold: 0 },
    )
    io.observe(box)

    const wake = () => {
      if (!document.hidden && visible.current && lively()) start()
    }
    document.addEventListener('visibilitychange', wake)

    /**
     * ⚠️ STRINGS THAT ARE NOT MOVING HAVE TO BE TOLD THE COLOUR CHANGED. The accent is read as a
     * picture is drawn, and at rest there is one picture: somebody who asked for less motion and
     * then changed theme kept the old theme's strings, and somebody with colours of their own got
     * the site's green, because the app writes those a moment after this has drawn (found in
     * review, 24 Dec 2026).
     *
     * ⚠️ AND SO DO STRINGS THAT ARE. They read it for themselves once a second, and a note that is
     * dying away under less motion may not have a second left: the theme changed, the last
     * pictures were drawn in the old colour, and nothing drew another (25 Dec 2026).
     */
    const offTheme = onThemeChange(() => {
      readAt = -1
      if (size()) draw(performance.now())
    })
    return () => {
      offTheme()
      cancelAnimationFrame(raf)
      running.current = false
      startRef.current = null
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', wake)
    }
  }, [still])

  /* ── the keys ────────────────────────────────────────────────────────────── */
  const mark = (i: number, down: boolean) => {
    keys.current
      ?.querySelector<HTMLElement>(`[data-note="${i}"]`)
      ?.classList.toggle('is-down', down)
  }

  /**
   * ⚠️ A REF BESIDE THE STATE, so `play` can stay on empty deps. It is wrapped in
   * useCallback and `releaseAll` depends on it, which an effect depends on in turn — putting
   * the count in its deps would tear that chain down and rebuild it every time the window
   * crossed the breakpoint, to change one number nothing else reads.
   */
  const shown = useRef(NOTES.length)
  shown.current = count

  const play = useCallback((i: number) => {
    if (held.current.has(i)) return
    held.current.add(i)
    mark(i, true)
    withSynth((s) =>
      s.noteOn(`hero:${i}`, INSTRUMENT, NOTES[i], undefined, { key: PART, fx: FX, gain: GAIN }),
    )
    const w = band.current?.clientWidth ?? 0
    plucks.current.push({
      x: ((i + 0.5) / shown.current) * w,
      /* higher note, higher string */
      row: ROWS - 1 - Math.floor((i / shown.current) * ROWS),
      t0: performance.now() / 1000,
    })
    startRef.current?.()
  }, [])

  /**
   * The sequencer's notes ring the strings too.
   *
   * ⚠️ THEY DID NOT, AND THE TWO SIT IN THE SAME BOX. Pressing a key sent a wave down a
   * string; the line playing the very same marimba four inches below did nothing at all — so the
   * strings read as decoration attached to the keys rather than as the sound of the instrument.
   * They are one toy (see the note by <HomeSequencer/> below), and now they look like it.
   *
   * ⚠️ The sequencer hands over fractions, not rows: it has five pitches and the strings have
   * four, and the conversion belongs here, where both numbers are known.
   */
  const pluck = useCallback((n: SeqNote) => {
    const w = band.current?.clientWidth ?? 0
    plucks.current.push({
      x: n.at * w,
      /* highest pitch on the top string, which is how the keys already map */
      row: Math.round((1 - n.pitch) * (ROWS - 1)),
      t0: performance.now() / 1000,
    })
    startRef.current?.()
  }, [])

  const release = useCallback((i: number) => {
    if (!held.current.delete(i)) return
    mark(i, false)
    withSynth((s) => s.noteOff(`hero:${i}`))
  }, [])

  const releaseAll = useCallback(() => {
    under.current.clear()
    for (const i of [...held.current]) release(i)
  }, [release])

  /* ⚠️ every held note released on unmount, or navigating away leaves one sounding forever */
  useEffect(() => () => releaseAll(), [releaseAll])

  /**
   * A finger is off its key: come up, slid on to the next, or taken back by the browser.
   *
   * ⚠️ IT LETS GO OF ITS OWN KEY AND NO OTHER, and not even of that while another finger is on it.
   * There used to be one set of held keys that every finger spoke for. Two fingers down lit one
   * key, not two. The least movement of either let go of the other's and struck its own again,
   * so two fingers resting on C and A, with a pixel of wobble, were 37 strikes in a second. And
   * whichever came up first put out both (found in review, 25 Dec 2026, with two touches in
   * Chrome; the site as it was did the same). One finger that has the keys and shuts the rest
   * out would have ended the rattle too, and lost every other note of a quick run, where the
   * next finger lands before the last has left.
   */
  const lifted = (finger: number) => {
    const was = under.current.get(finger)
    under.current.delete(finger)
    if (was != null && !fingered(was)) release(was)
  }
  /** is any finger on this key? */
  const fingered = (i: number) => [...under.current.values()].includes(i)

  /**
   * ⚠️ Hit-tested from the POINTER rather than handled per key, because a touch drag captures to
   * the element it started on — so pointerenter never fires on the neighbours, and sliding a
   * finger across the keys would play exactly one note on a phone. Which is the gesture most
   * people try first.
   */
  const noteUnder = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)
    const k = el instanceof Element ? el.closest<HTMLElement>('[data-note]') : null
    const n = k ? Number(k.dataset.note) : NaN
    return Number.isInteger(n) ? n : null
  }

  const slide = (e: ReactPointerEvent) => {
    const i = noteUnder(e.clientX, e.clientY)
    if (under.current.get(e.pointerId) === i) return
    lifted(e.pointerId)
    under.current.set(e.pointerId, i)
    if (i !== null) play(i)
  }

  /**
   * ⚠️ THE LIFT WAKES THE SOUND, BECAUSE ON A PHONE THE PRESS IS NOT ALLOWED TO. A browser lets a
   * page make sound once somebody has asked for some, and a finger going down does not count as
   * asking: the finger coming up does. The note is played on the way down, so the first one on a
   * phone goes to an engine that is still asleep. Measured in Chrome with a touch screen and its
   * ordinary rule about sound (24 Dec 2026): not allowed at the first pointerdown, allowed at the
   * pointerup a moment later, and by then nothing here was asking. Chrome goes back and wakes it
   * by itself. Whether Safari on a phone does is not something this machine can say, so it is
   * asked again on the lift, where every browser allows it. An engine that is asleep has its
   * clock stopped, so that first note is late by the length of a tap, and is not lost.
   *
   * ⚠️ ROUND THE WHOLE TOY AND NOT THE KEYS ALONE, since the note grid has the same first tap.
   * And only if the synth is here: a finger lifted off the words underneath fetches nothing.
   * `partInput` is what the synth offers that wakes it without playing a note.
   */
  const lift = () => ifSynthHere((s) => void s.partInput(PART, FX, GAIN))

  return (
    <div className="hero-play" onPointerUp={lift}>
      <div className="hero-strings" ref={band} aria-hidden>
        <canvas ref={cv} />
      </div>
      <div
        className="hero-keys"
        ref={keys}
        /* ⚠️ the column count lives in the CSS and the number lives here — see .hero-keys */
        style={{ ['--keys']: count } as CSSProperties}
        role="group"
        aria-label="Play a few notes"
        onPointerDown={(e) => {
          if (!isOurs(e)) return
          /* ⚠️ THE FIRST FINGER ON THE GLASS IS THE ONLY ONE THERE, so whatever is still held is held
             by nobody: its lift was one the page was never told of. That finger comes back with a
             new number, so nothing of its own would ever let the key go, and it stayed lit and
             silent until the page was left. A mouse's press is always a first. Paint's map keeps
             the same rule (src/sections/PaintRoom.tsx, onDown). */
          if (e.isPrimary) releaseAll()
          slide(e)
          /* so that a slide off the end of the row still ends here. An enhancement: the note has
             been played, and a pointer the browser will not capture must not undo it. */
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            /* a synthetic or already-released pointer */
          }
        }}
        onPointerMove={(e) => {
          /* only a finger that came down here. A mouse dragged in from somewhere else is not held
             by this row, so its release happens somewhere else and the key it lit stays lit. */
          if (!under.current.has(e.pointerId)) return
          /* and one that is moving with nothing pressed has let go, whatever the page was told */
          if (e.buttons & 1) slide(e)
          else lifted(e.pointerId)
        }}
        onPointerUp={(e) => lifted(e.pointerId)}
        onPointerCancel={(e) => lifted(e.pointerId)}
        onLostPointerCapture={(e) => lifted(e.pointerId)}
      >
        {NOTES.slice(0, count).map((_, i) => (
          <button
            key={i}
            type="button"
            data-note={i}
            className="hero-key"
            aria-label={said(i)}
            /* a stepped silhouette, rather than twelve identical rectangles */
            style={{ height: `${62 - i * 2.2}px` }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              play(i)
            }}
            onKeyUp={(e) => {
              if (e.key === 'Enter' || e.key === ' ') release(i)
            }}
            /* the keyboard has gone somewhere else with the key still down. Not while a finger or
               the mouse is on it: Safari takes the keyboard off a button as it is pressed, and
               that put the note out as it was struck. */
            onBlur={() => {
              if (!fingered(i)) release(i)
            }}
            /* ⚠️ AND A PRESS WITH NO POINTER BEHIND IT, which is what Firefox sends for somebody who
               asks for a key by its name ("Play high C", with a screen reader or by voice). The keys
               had names to be asked for by, and there they did nothing (found in review, 25 Dec
               2026). */
            onClick={(e) => {
              if (!isByName(e)) return
              play(i)
              window.setTimeout(() => release(i), TAP_MS)
            }}
          >
            <span aria-hidden>{NAMES[i]}</span>
          </button>
        ))}
      </div>
      {/**
       * ⚠️ THE KEYS AND THE GRID ARE ONE TOY. They were at opposite ends of the page — keys in
       * the hero, a sequencer four screens down — which made them read as two separate small
       * instruments rather than as the two halves of one: press a key to hear it, put it in the
       * grid to keep it. Side by side the second answers the question the first raises.
       */}
      <HomeSequencer onNote={pluck} />
      <p className="hero-play-hint muted">
        Press a key — there are no wrong notes. Then tap the grid to put one in the line, and it
        plays as the bar comes round. The whole studio is in the{' '}
        <a href="#instrument">Instrument</a> room.
      </p>
    </div>
  )
}
