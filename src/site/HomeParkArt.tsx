import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ShellPiece } from '../components/ShellPiece'
import { lazyRetry } from '../lazyRetry'
import { PARK_RATIO, SAMPLE_PARK } from './samplePark'

/**
 * The small park: its box, its grass and its name now, and the drawing on it a moment later.
 *
 * ⚠️ THE GROUND IS PAINTED BY A FILE THAT IS FETCHED. `paintDrawing` is the stroke painter, which
 * is kept out of the first download (see HomeMinion.tsx for the whole story), so the pond, the
 * trees and the path are drawn by `ParkGround` in drawn.tsx once it arrives. What a visitor has
 * until then is the park's own grass colour in a box of the right shape, with the picture's name
 * on it. If the painter never arrives, that is what stays, and nothing else on the page is
 * affected.
 *
 * ⚠️ THE BACKGROUND IS CSS, AS `Drawing.bg` SAYS IT MUST BE. `paintDrawing` leaves it out on
 * purpose (an eraser stroke would cut through it otherwise), so the grass colour goes behind the
 * canvas, here, the same way every room that shows a drawing does it.
 *
 * ⚠️ WHO STANDS IN IT IS SIZED FROM THE PARK, NOT IN PIXELS. A creature 104px tall is a boss in a
 * park 410px wide and a wall in one 263px wide, which is what a 320px phone gives it — measured
 * there, the boss ran 3px out of the park. So `children` is asked with the park's width and
 * answers with creatures sized as a share of it, and the scene is the same picture at any size.
 * That width is measured here and not by the painter: the creatures need their boxes before
 * anything has been fetched.
 */
const Ground = lazyRetry(
  () => import('./drawn'),
  (m) => m.ParkGround,
)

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
    const measure = () => {
      const r = c.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return
      setWide(Math.round(r.width))
    }
    measure()
    /* a ResizeObserver where there is one; the first measurement above does not depend on it */
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    ro?.observe(c)
    return () => ro?.disconnect()
  }, [])

  return (
    <div
      className="home-park"
      style={{ aspectRatio: String(PARK_RATIO), background: SAMPLE_PARK.bg ?? undefined }}
    >
      <canvas ref={cv} className="home-park-ground" role="img" aria-label={label} />
      <ShellPiece>
        <Ground canvas={cv} />
      </ShellPiece>
      {/* nobody until the park has been measured: a creature sized from a width of 0 is no size */}
      {children && wide > 0 ? children(wide) : null}
    </div>
  )
}
