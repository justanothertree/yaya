import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { paintDrawing } from '../draw/strokes'
import { PetView } from '../pets/PetView'
import { poseRoom } from '../pets/paint'
import { petBox } from '../pets/rig'
import { useMotionReduced } from '../ui/useMotion'
import { MinionWaiting, type MinionProps } from './HomeMinion'
import { inTurn } from './inTurn'
import { hideLayers, paddingFor, SAMPLE_MINION, SAMPLE_ROOM } from './sampleMinion'
import { SAMPLE_PARK } from './samplePark'
import { useOnScreen } from './useOnScreen'

/**
 * Everything on the front door that needs the painter, in one file so the page asks once.
 *
 * ⚠️ THIS FILE IS FETCHED, NOT SHIPPED. The stroke painter, the rig and `PetView` are what draw
 * every minion on the site, and since 22 Dec 2026 they are kept out of the first download: the
 * corner pet that used to bring them is fetched only for somebody who has one out
 * (docs/OPEN-DECISIONS.md §41), and scripts/boot-graph.test.mjs fails if `PetView` or the painter
 * is reachable from main.tsx again. The front door draws four creatures and a park with them, all
 * of it at or below the fold — so the page's words, boxes and buttons go in the first download
 * and this arrives a moment later, into boxes that are already the right size.
 *
 * ⚠️ "A MOMENT LATER" IS NOT "LATER ON". The page asks for this while it is first rendering, and
 * is painted without waiting for the answer. Nothing holds the request back until the page is
 * idle: the pictures are part of the page, and the sooner they are asked for the less time there
 * is to look at an empty box. What the build makes of the one ask is a handful of small files,
 * this one and the ones it shares with the paint room and the corner pet
 * (docs/2026-12-22-landing-front-door.md has their sizes).
 *
 * Nothing here is imported by name from anywhere but a test. HomeMinion.tsx, HomeParkArt.tsx and
 * MinionParts.tsx each ask for it with `import('./drawn')`, and landing.boundary.test.ts holds
 * that those three are the only way in.
 */

/**
 * A minion on the front door, drawn by the same code that draws every other one.
 *
 * ⚠️ IT WAITS TWICE, AND LOOKS THE SAME BOTH TIMES. Until this file arrives, HomeMinion.tsx shows
 * an empty box of the creature's size with the creature's name. Once it is here the box is still
 * empty, because mounting a `PetView` measures its creature (see inTurn.ts for the numbers) and
 * that is not something to do in the middle of drawing a page: the creature is drawn into the box
 * when its turn comes. A screen reader is told one thing the whole way through.
 *
 * ⚠️ STILL WHEN IT SHOULD BE. `PetView` paints one frame and lets go of its loop at zero energy,
 * so that is what reduced motion gets, and what a creature three sections off the screen gets:
 * a front page with four of these breathing out of sight is a battery cost for nothing.
 *
 * ⚠️ AND ITS BOX IS AS BIG AS ITS BITMAP. `PetView` draws on a canvas wider than the creature, so
 * a wing has somewhere to swing, and then pulls that canvas back with negative margins to the
 * size the layout asked for — which is right for a creature walking a park and means that here
 * its ink hangs a few pixels outside its own box. Measured at 320px: 12px past this wrapper, and
 * scripts/mobile-audit.js reported it as a spill. The wrapper is padded by exactly that room, so
 * what is drawn and what is laid out are the same rectangle and nothing beside it can be
 * overlapped by a wingtip.
 *
 * ⚠️ AND THE BOX IS HELD AT THE CREATURE'S SIZE, WHATEVER IS IN IT. `PetView` gives its canvas a
 * size in its first frame, and until then a canvas is 300 by 150, which is a browser's own idea
 * of one. In step one's picture the four switches stand beside the creature, and for that one
 * frame they were pushed out of the picture and squeezed to no width at all. Measured on the
 * built page (24 Dec 2026): a few milliseconds here, and an eighth of a second on a page slowed
 * to a phone's speed, which is long enough to see. The blank canvas hangs out of a box that
 * stays where it is now, and nothing beside it moves.
 */
export function DrawnMinion({
  art = SAMPLE_MINION,
  size = 132,
  facing = 1,
  label,
  watch = true,
  className,
}: MinionProps) {
  const still = useMotionReduced()
  const box = useRef<HTMLSpanElement>(null)
  const seen = useOnScreen(box)
  /* drawn yet? Not on the first render: see the note above, and inTurn.ts */
  const [awake, setAwake] = useState(false)
  useEffect(() => inTurn(() => setAwake(true)), [])
  const size2d = useMemo(() => petBox(art, size), [art, size])
  /* the same sum PetView makes for its own margin: the room a pose needs, on this creature at
     this size. `poseRoom` remembers its answer per drawing, so this is a lookup once PetView has
     asked — and it is not asked at all until then. */
  const room = awake ? poseRoom(art) : SAMPLE_ROOM
  const name = label ?? `${art.name}, a sample minion`
  return (
    <span
      ref={box}
      className={'home-minion' + (className ? ' ' + className : '')}
      style={{
        boxSizing: 'content-box',
        width: size2d.w,
        height: size2d.h,
        padding: paddingFor(size2d, room),
      }}
    >
      {awake ? (
        <PetView
          art={art}
          size={size}
          facing={facing}
          energy={still || !seen ? 0 : 1}
          watch={watch && !still ? 'hover' : undefined}
          label={name}
        />
      ) : (
        <MinionWaiting w={size2d.w} h={size2d.h} name={name} />
      )}
    </span>
  )
}

/**
 * The park's ground, painted into the canvas its frame already holds. Draws nothing of its own.
 *
 * ⚠️ ONE PAINT, NOT A LOOP. The ground does not move, so it is drawn when this arrives and again
 * only if the box changes size. Anything alive in the park is a creature placed over it — those
 * own their own frames, and stop them when nobody is looking.
 *
 * ⚠️ THE BITMAP IS THIS FILE'S AND THE BOX IS THE FRAME'S. Setting a canvas's width clears it, so
 * only the thing that can paint it again may do that. HomeParkArt.tsx measures the box, for the
 * creatures' sake, and never touches the bitmap.
 */
export function ParkGround({ canvas }: { canvas: RefObject<HTMLCanvasElement | null> }) {
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const paint = () => {
      const r = c.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return
      /* capped: a 3x phone would otherwise paint nine times the pixels of a picture this soft */
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.round(r.width * dpr)
      const h = Math.round(r.height * dpr)
      if (c.width !== w || c.height !== h) {
        c.width = w
        c.height = h
      }
      const g = c.getContext('2d')
      if (g) paintDrawing(g, SAMPLE_PARK, w, h)
    }
    paint()
    /* a ResizeObserver where there is one; the first paint above does not depend on it */
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(paint) : null
    ro?.observe(c)
    return () => ro?.disconnect()
  }, [canvas])
  return null
}

/**
 * The sample with each of `next` rubbed out, measured before anybody asks to see it. Draws
 * nothing.
 *
 * ⚠️ THE NEXT PICTURE IS MEASURED BEFORE IT IS ASKED FOR. Every combination of parts is a drawing
 * the painter has not seen, and measuring one is the 15 to 23ms described in inTurn.ts — paid,
 * without this, between a press and anything on screen changing. So the pictures one press away
 * from the one showing take their turns in the background while it is being looked at, and only
 * then: a toy nobody scrolls to costs nothing.
 */
export function MeasureAhead({
  next,
  seen,
}: {
  /** for each picture one press away, the layers rubbed out in it */
  next: readonly (readonly string[])[]
  /** whether the sheet is on screen, which is the only time a press can be coming */
  seen: boolean
}) {
  useEffect(() => {
    if (!seen) return
    const undo = next.map((off) => inTurn(() => void poseRoom(hideLayers(SAMPLE_MINION, off))))
    return () => undo.forEach((take) => take())
  }, [next, seen])
  return null
}
