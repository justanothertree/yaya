import { parseHex } from './customTheme'

/**
 * A colour code while somebody is typing it — see HexField in ColorField.tsx.
 */

/**
 * The colour these characters are, or null while they are not one.
 *
 * `sure` is whether it can be used as it is typed. ⚠️ SIX DIGITS ARE FINISHED AND THREE MAY NOT BE:
 * `f80` is a whole colour and it is also the start of `f8000a`, so using it at the third key would
 * turn the brush orange on the way to red. Three wait for Enter, or for the field to be left.
 *
 * ⚠️ ALWAYS LOWERCASE, `#rrggbb`. The swatches decide which of them is lit by comparing strings, so
 * `#22C55E` handed on as typed is the green swatch's own colour with the green swatch unlit.
 *
 * Eight digits are not one of these: the last two would be opacity, which has its own slider.
 */
export type TypedHex = { hex: string; sure: boolean } | null

export function readTypedHex(text: string): TypedHex {
  if (!parseHex(text)) return null
  const digits = text.trim().replace(/^#/, '').toLowerCase()
  const sure = digits.length === 6
  return { hex: '#' + (sure ? digits : digits.replace(/./g, (c) => c + c)), sure }
}

/**
 * What the field shows: the characters somebody typed, for as long as they are about the colour it
 * is showing, and otherwise the colour.
 *
 * ⚠️ THE COLOUR CAN CHANGE UNDER THE FIELD — a drag on the shade square, a swatch, the dropper —
 * and a field that went on showing `ff88` beside a blue square is describing something that is not
 * there. `of` is the colour the characters belonged to when they were typed.
 */
export function hexBoxText(draft: { text: string; of: string } | null, value: string): string {
  return draft && draft.of === value ? draft.text : value
}
