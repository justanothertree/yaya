import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { hexToHsl, hslToHex, parseHex } from './customTheme'
import { hexBoxText, readTypedHex } from './hexText'

/**
 * The colour controls: three compact rows, and ONE shade pad shared between them.
 *
 * `<input type="color">` was everything this needs functionally, and it felt wrong: clicking it
 * throws an operating-system dialog into the corner of the screen, miles from the thing you're
 * editing, and you can't see the site change while it's open. For a control whose whole point
 * is watching the site change as you drag, that's the wrong shape.
 *
 * The first attempt gave every row its own collapsible pad, and Evan put it exactly right —
 * "something is always shifting". Opening one moved everything below it; closing it moved it
 * back. So the pad is permanent now and the rows only choose what it edits. Nothing expands,
 * nothing collapses, and the dialog is the same height however you use it.
 */

/** One selectable row: a swatch, a name, and a hex box for pasting a colour you already have. */
export function ColorRow({
  label,
  value,
  selected,
  onSelect,
  onChange,
}: {
  label: string
  value: string
  selected: boolean
  onSelect: () => void
  onChange: (hex: string) => void
}) {
  const valid = !!parseHex(value)
  return (
    <div className={'cf-row' + (selected ? ' is-on' : '')}>
      <button
        type="button"
        className="cf-swatch"
        style={{ background: valid ? value : 'transparent' }}
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Edit ${label}, currently ${value}`}
      />
      <button type="button" className="cf-name" onClick={onSelect} aria-pressed={selected}>
        {label}
      </button>
      <input
        className="cf-hex"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onSelect}
        spellCheck={false}
        aria-label={`${label} hex code`}
      />
    </div>
  )
}

/**
 * The shade pad and hue rail. Always on screen, editing whichever row is selected.
 *
 * Pointer events rather than mouse events, so a finger works the same as a cursor, and
 * `setPointerCapture` so a drag that leaves the pad keeps tracking instead of sticking.
 */
export function ShadePad({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (hex: string) => void
}) {
  const padRef = useRef<HTMLDivElement>(null)
  const hsl = hexToHsl(parseHex(value) ? value : '#000000')
  // The hue is kept as well as derived, because a fully black or white colour has no hue of its
  // own — without this, dragging into a corner would silently reset the rail to red.
  const [hue, setHue] = useState(hsl.h)
  useEffect(() => {
    if (hsl.s > 0.02 && hsl.l > 0.02 && hsl.l < 0.98) setHue(hsl.h)
  }, [hsl.h, hsl.s, hsl.l])

  const fromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const x = Math.min(1, Math.max(0, (clientX - r.left) / r.width))
      const y = Math.min(1, Math.max(0, (clientY - r.top) / r.height))
      // x is saturation, y is lightness inverted: top of the pad is white, bottom is black
      onChange(hslToHex({ h: hue, s: x, l: 1 - y }))
    },
    [hue, onChange],
  )

  return (
    <div className="cf-pop">
      <div
        ref={padRef}
        className="cf-pad"
        style={{
          // white→transparent→black over a grey→hue ramp: the standard shade square, and it
          // reads correctly against the HSL maths above
          backgroundImage: `linear-gradient(to bottom, #fff 0%, rgba(255,255,255,0) 50%, rgba(0,0,0,0) 50%, #000 100%), linear-gradient(to right, hsl(${hue} 0% 50%), hsl(${hue} 100% 50%))`,
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          fromPoint(e.clientX, e.clientY)
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) fromPoint(e.clientX, e.clientY)
        }}
        role="application"
        aria-label={`${label} shade`}
      >
        <span
          className="cf-dot"
          style={{ left: `${hsl.s * 100}%`, top: `${(1 - hsl.l) * 100}%` }}
          aria-hidden
        />
      </div>
      <input
        className="cf-hue"
        type="range"
        min={0}
        max={360}
        step={1}
        value={Math.round(hue)}
        onChange={(e) => {
          const h = parseFloat(e.target.value)
          setHue(h)
          onChange(hslToHex({ h, s: hsl.s || 0.6, l: hsl.l || 0.5 }))
        }}
        aria-label={`${label} hue`}
      />
    </div>
  )
}

/**
 * A colour's code, to read off or to type in — beside the pad, for a colour you already have.
 *
 * ⚠️ NOT ColorRow's BOX, which hands on whatever is in it at every key: right for the palette
 * editor, which can hold half a code and paint nothing for it, and wrong for a brush, which would
 * be loaded with "#ff8". This one only ever hands on a whole colour, in the one spelling the rest of
 * the site compares colours in — see readTypedHex for when that is.
 *
 * @param value the colour as `#rrggbb`, or `''` where there is no plain colour to write down
 *   (Transparent, Rainbow, no paper), which leaves the field empty with its placeholder showing
 */
export function HexField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (hex: string) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<{ text: string; of: string } | null>(null)
  const [refused, setRefused] = useState(false)
  /**
   * ⚠️ THE LINE'S PLACE IS KEPT ONCE IT HAS BEEN SAID, until the box closes. It is drawn above the
   * swatches, and pressing one of those is the natural next thing after a code is refused — but the
   * press takes the focus first, which lets go of what was refused. The line went, the swatches
   * moved up under a mouse that was still down, and the click landed on none of them.
   */
  const [said, setSaid] = useState(false)

  /** leave it as the colour is, using what was typed if it is one */
  const finish = () => {
    const read = draft && draft.of === value ? readTypedHex(draft.text) : null
    setDraft(null)
    setRefused(false)
    if (read && read.hex !== value) onChange(read.hex)
  }

  /**
   * ⚠️ AND CLOSING THE BOX IS LEAVING IT. A press on the paper folds the popover away before the
   * browser has moved the focus, so the field is taken off the page without ever being told it was
   * left — and somebody who typed `f80` and started to draw drew in the old colour. After a normal
   * leaving there is no draft, and this does nothing.
   */
  const last = useRef(finish)
  last.current = finish
  useEffect(() => () => last.current(), [])

  return (
    <>
      <span className="cf-code-row">
        <label htmlFor={id}>Code</label>
        <input
          id={id}
          className="cf-hex cf-code"
          type="text"
          value={hexBoxText(draft, value)}
          placeholder="#rrggbb"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          enterKeyHint="done"
          aria-label={label}
          aria-invalid={refused || undefined}
          aria-describedby={refused ? `${id}-help` : undefined}
          onChange={(e) => {
            const text = e.target.value
            const read = readTypedHex(text)
            setRefused(false)
            setDraft({ text, of: read?.sure ? read.hex : value })
            if (read?.sure && read.hex !== value) onChange(read.hex)
          }}
          onBlur={finish}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              /* what was typed stays, so it can be put right rather than typed again */
              if (draft && draft.of === value && !readTypedHex(draft.text)) {
                setRefused(true)
                setSaid(true)
              } else finish()
            } else if (e.key === 'Escape') {
              /* ⚠️ and goes no further: this Escape is about the field, and the room's own would
                 drop the selection the colour is being changed on */
              e.stopPropagation()
              setDraft(null)
              setRefused(false)
            }
          }}
        />
      </span>
      {said && (
        <span
          id={`${id}-help`}
          className="cf-code-help"
          role="alert"
          style={refused ? undefined : { visibility: 'hidden' }}
        >
          Six digits, like #ff8800.
        </span>
      )}
    </>
  )
}
