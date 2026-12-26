import { useId } from 'react'

/**
 * Recent, and In this drawing: colours to press, under the pad in both of Paint's colour popovers.
 *
 * ⚠️ EACH GROUP SAYS WHAT IT IS, AND AN EMPTY ONE IS NOT THERE. Two unlabelled rows of squares under
 * a third are twenty colours nobody can tell apart, and a heading with nothing under it is a
 * promise the page is not keeping. A colour can be in both, and in the fixed row outside as well:
 * leaving it out of one of them would make that list untrue.
 */
export function PaintPicks({
  recent,
  drawing,
  value,
  onPick,
}: {
  recent: readonly string[]
  drawing: readonly string[]
  /** the colour in use, so its swatch can say so; null where there is no plain colour */
  value: string | null
  onPick: (colour: string) => void
}) {
  return (
    <>
      <Picks name="Recent" colours={recent} value={value} onPick={onPick} />
      <Picks name="In this drawing" colours={drawing} value={value} onPick={onPick} />
    </>
  )
}

function Picks({
  name,
  colours,
  value,
  onPick,
}: {
  name: string
  colours: readonly string[]
  value: string | null
  onPick: (colour: string) => void
}) {
  const id = useId()
  if (!colours.length) return null
  return (
    <span className="paint-picks" role="group" aria-labelledby={id}>
      <span className="muted" id={id}>
        {name}
      </span>
      {colours.map((c) => {
        /* both lists are lowercase; a brush restored from an old visit may not be */
        const on = value?.toLowerCase() === c
        return (
          <button
            key={c}
            type="button"
            className={'paint-swatch' + (on ? ' is-on' : '')}
            style={{ background: c }}
            aria-label={c}
            aria-pressed={on}
            onClick={() => onPick(c)}
          />
        )
      })}
    </span>
  )
}
