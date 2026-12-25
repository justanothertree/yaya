import { useEffect, useRef } from 'react'
import { paintBubble } from './bubblePaint'

/**
 * Soap bubbles, held still.
 *
 * ⚠️ A PICTURE OF THE LAB'S PHYSICS RATHER THAN OF THE LAB. Each bubble's colour comes out of the
 * same thin-film sum the Lab's own bubbles use (see bubblePaint.ts), at a different film
 * thickness — which is why no two are the same colour and none of them was chosen. It is painted
 * once and again only when its box changes size.
 */

/** x and y as fractions of the box, r as a fraction of its height, film in nanometres */
const STILL_BUBBLES: ReadonlyArray<{ x: number; y: number; r: number; film: number }> = [
  { x: 0.2, y: 0.58, r: 0.3, film: 520 },
  { x: 0.47, y: 0.36, r: 0.2, film: 380 },
  { x: 0.7, y: 0.62, r: 0.26, film: 690 },
  { x: 0.88, y: 0.27, r: 0.13, film: 300 },
  { x: 0.36, y: 0.82, r: 0.1, film: 840 },
  { x: 0.58, y: 0.14, r: 0.075, film: 450 },
]

export function HomeLabArt({ label }: { label: string }) {
  const cv = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const c = cv.current
    if (!c) return
    const paint = () => {
      const box = c.getBoundingClientRect()
      if (box.width < 2 || box.height < 2) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.round(box.width * dpr)
      const h = Math.round(box.height * dpr)
      if (c.width !== w || c.height !== h) {
        c.width = w
        c.height = h
      }
      const g = c.getContext('2d')
      if (!g) return
      g.clearRect(0, 0, w, h)
      for (const b of STILL_BUBBLES) paintBubble(g, b.x * w, b.y * h, b.r * h, b.film)
    }
    paint()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(paint) : null
    ro?.observe(c)
    return () => ro?.disconnect()
  }, [])

  return (
    <div className="home-lab">
      <canvas ref={cv} className="home-lab-sky" role="img" aria-label={label} />
    </div>
  )
}
