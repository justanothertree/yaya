import { useEffect, useRef, useState, type ReactNode } from 'react'
import { paintDrawing } from '../draw/strokes'
import { PARK_RATIO, SAMPLE_PARK } from './samplePark'

/**
 * The small park, painted once, with whatever stands in it laid over the top.
 *
 * ⚠️ ONE PAINT, NOT A LOOP. The ground does not move, so it is drawn when the box is measured and
 * again only if the box changes size. Anything alive in the park is a `PetView` placed over it —
 * those own their own frames, and stop them when nobody is looking.
 *
 * ⚠️ THE BACKGROUND IS CSS, AS `Drawing.bg` SAYS IT MUST BE. `paintDrawing` leaves it out on
 * purpose (an eraser stroke would cut through it otherwise), so the grass colour goes behind the
 * canvas, here, the same way every room that shows a drawing does it.
 *
 * ⚠️ WHO STANDS IN IT IS SIZED FROM THE PARK, NOT IN PIXELS. A creature 104px tall is a boss in a
 * park 410px wide and a wall in one 263px wide, which is what a 320px phone gives it — measured
 * there, the boss ran 3px out of the park. So `children` is asked with the park's width and
 * answers with creatures sized as a share of it, and the scene is the same picture at any size.
 */
export function HomeParkArt({
  label,
  children,
}: {
  label: string
  /** what stands in the park, given how many css pixels wide the park is */
  children?: (parkWidth: number) => ReactNode
}) {
  const cv = useRef<HTMLCanvasElement>(null)
  const [wide, setWide] = useState(0)

  useEffect(() => {
    const c = cv.current
    if (!c) return
    const paint = () => {
      const r = c.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return
      setWide(Math.round(r.width))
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
  }, [])

  return (
    <div
      className="home-park"
      style={{ aspectRatio: String(PARK_RATIO), background: SAMPLE_PARK.bg ?? undefined }}
    >
      <canvas ref={cv} className="home-park-ground" role="img" aria-label={label} />
      {/* nobody until the park has been measured: a creature sized from a width of 0 is no size */}
      {children && wide > 0 ? children(wide) : null}
    </div>
  )
}
