import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { SIGN_GAP, signpostAt } from './signpost'

/**
 * The signpost on a door in the park: 🚪 and the name of where it leads.
 *
 * ⚠️ THIS IS THE NAME THE DOOR ALREADY CARRIED, MOVED AND MADE READABLE — not a second label. A
 * door has always said where it goes (see the note on doors in ParkRoom: "a door IS the thing you
 * are looking for"); it said it under the ring at 10.4px on a phone, and the field's edge cut it
 * off wherever the door stood near one (live playtest, build 177d306, 22 Dec 2026). The look is
 * `.park-door b` in index.css; where it goes is signpostAt, which can be asked without a page.
 *
 * ⚠️ IT MEASURES ITSELF, because where it may go depends on how long the name is and nothing but
 * the browser knows that: the size is a font, the font's size follows the root's (which is fluid),
 * and an emoji is as wide as the platform draws it. Measured when the words or the field change,
 * never per frame — the door slides across the field every frame somebody walks, and the sign's
 * own size does not change while it does.
 *
 * ⚠️ MEASURED IN THE FIELD'S UNIT, WHICH IS NOT ALWAYS A CSS PIXEL. The park measures its field
 * with getBoundingClientRect, so the sign asks itself the same way. On the canvas a window
 * narrower than its ideal is drawn with CSS `zoom` between 0.6 and 1 (CircuitCanvas, scaleFor),
 * and under a zoom the two ways of asking an element its size need not answer in the same pixel:
 * that box is the sign as drawn, and `offsetWidth`, in a browser that keeps the standard zoom, the
 * sign before it. Asked one way for the field and the other for the sign, a sign in a window at
 * 0.6 was placed as if it were two thirds wider than it is drawn — never off the field, the
 * error runs inwards, but moved off its door further than it needed near an edge.
 *
 * ⚠️ AND THE ANSWER GOES BACK THE OTHER WAY, BOTH HALVES OF IT. `--sign-nudge` and `--sign-gap`
 * are lengths in the stylesheet, which the zoom then scales, so each is divided by the ratio
 * between the sign's two sizes — taken from the sign itself, so where both answer alike it is 1
 * and nothing changes. The gap was handed over undivided at first: signpostAt had counted four
 * drawn pixels of air and the sign was drawn with 2.4, nearer its ring than the sum that placed it. Nothing above the park
 * zooms past 1: the site's own text size is the root font size, not a zoom (found in review,
 * 23 Dec 2026, by reading; not looked at in a pane).
 *
 * ⚠️ A DOOR WHOSE PLACE IS GONE SAYS SO IN WORDS AS WELL AS IN RED, and the words are outside the
 * part that an over-long name shortens, so "— gone" is never the bit the ellipsis takes.
 */
export function DoorSign({
  to,
  gone,
  at,
  across,
  field,
}: {
  /** the map the door leads to, by name */
  to: string
  /** that map is no longer here */
  gone: boolean
  /** the door's centre on the field, as fractions of it */
  at: { x: number; y: number }
  /** how wide the ring is, as a fraction of the field's width */
  across: number
  /** the field, in pixels — {0, 0} until the park has measured it */
  field: { w: number; h: number }
}) {
  const sign = useRef<HTMLElement>(null)
  /** the sign as drawn, in the field's unit, and how many of those one CSS pixel is here */
  const [box, setBox] = useState({ w: 0, h: 0, per: 1 })
  const place = signpostAt({
    x: at.x * field.w,
    y: at.y * field.h,
    r: (across * field.w) / 2,
    w: box.w,
    h: box.h,
    fieldW: field.w,
    fieldH: field.h,
  })
  /* ⚠️ `place.shown` IS A DEPENDENCY: a sign that was not drawn has not been measured, and the
     first frame it IS drawn is the frame its door is at the field's edge — where the width is
     exactly what decides whether it is clipped. A layout effect, so that frame is never painted
     with the unmeasured guess. */
  useLayoutEffect(() => {
    const el = sign.current
    if (!el) return
    const drawn = el.getBoundingClientRect()
    const w = drawn.width
    const h = drawn.height
    /* the sign is only ever moved, never scaled, so its two widths differ by the zoom alone */
    const per = w > 0 && el.offsetWidth > 0 ? w / el.offsetWidth : 1
    setBox((was) => (was.w === w && was.h === h && was.per === per ? was : { w, h, per }))
  }, [to, gone, field.w, field.h, place.shown])
  if (!place.shown) return null
  return (
    <b
      ref={sign}
      className={place.side === 'below' ? 'is-below' : undefined}
      style={
        {
          '--sign-gap': `${SIGN_GAP / box.per}px`,
          '--sign-nudge': `${place.nudge / box.per}px`,
        } as CSSProperties
      }
    >
      <span>🚪 {to}</span>
      {gone && ' — gone'}
    </b>
  )
}
