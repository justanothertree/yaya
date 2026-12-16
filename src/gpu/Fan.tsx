import { Children, type HTMLAttributes } from 'react'

/**
 * A hand of cards laid out as a fan (Hearts, Spades and Gin), with what lab.css needs to lay it
 * out in one row or in two.
 *
 * Whether one row holds the hand depends on how many cards it has as much as on its width: one row
 * of n takes n − 1 slices and a whole face. So the hand carries its count as `--fan-n`, counted
 * from the cards it is given, and a `.fan-break` after the first half, rounded up, where a second
 * row would start. lab.css keeps the break at no width at all while one row holds every card (see
 * `.fan-break` there).
 *
 * ⚠️ ONE ARRAY, so that a card keeps its key wherever the break falls. Two arrays either side of
 * the break are two places to React, and a card crossing from one to the other as the hand
 * shrinks would be a new button, taking the focus of somebody playing by the keys with it.
 */
export function Fan({ children, style, ...div }: HTMLAttributes<HTMLDivElement>) {
  const cards = Children.toArray(children)
  const half = Math.ceil(cards.length / 2)
  const brk = <i key="fan-break" className="fan-break" aria-hidden="true" />
  return (
    <div {...div} style={{ ...style, ['--fan-n' as string]: cards.length }}>
      {half < cards.length ? [...cards.slice(0, half), brk, ...cards.slice(half)] : cards}
    </div>
  )
}
