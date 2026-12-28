/**
 * Whether the pet's corner is clear of anything a person can press.
 *
 * ⚠️ THE CORNER IS NOT THE PET'S. It sat over Chat's Send button, Paint's Tools button, Back to
 * top, the footer's links and, on a phone, whatever control the page had scrolled under it — and
 * its own button took the tap there, so a pet can stop somebody sending a message. Every room
 * puts something different in that corner, so asking each room to keep out of the way would be
 * five fixes that the sixth room forgets. The pet asks what is under it instead, and steps aside
 * when the answer is a control.
 *
 * ⚠️ CONTROLS, NOT TEXT. On a phone the page's own words run under the corner at every scroll
 * position, and a pet that hid from text would never be seen there. A control is the thing it
 * must never sit on, because covering one takes away something a person came to do.
 *
 * Pure apart from what `at` reports, so the decision can be asked without a browser.
 */

/** what counts as something a person can press, pick or type into */
export const PRESSABLE = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="slider"]',
  '[role="checkbox"]',
  '[contenteditable=""]',
  '[contenteditable="true"]',
].join(', ')

export type Box = { left: number; top: number; right: number; bottom: number }

/**
 * Points across a box, never further apart than `step` in either direction, inset so a control
 * that only touches the box's edge is not counted. ⚠️ THE STEP IS A PROMISE ABOUT SIZE: with 16,
 * any control at least 16 pixels wide and tall that overlaps the box by that much has a point on
 * it — WCAG's floor for a target is 24, so nothing a person is meant to press slips between two.
 */
export function samplePoints(b: Box, step = 16, inset = 3): Array<[number, number]> {
  const l = b.left + inset
  const r = b.right - inset
  const t = b.top + inset
  const btm = b.bottom - inset
  if (r < l || btm < t) return []
  const cols = Math.max(1, Math.ceil((r - l) / step))
  const rows = Math.max(1, Math.ceil((btm - t) / step))
  const out: Array<[number, number]> = []
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) out.push([l + ((r - l) * j) / cols, t + ((btm - t) * i) / rows])
  return out
}

/**
 * The first control found under the box that is not the pet's own, or null when the corner is
 * clear. `at` is `document.elementsFromPoint`: everything stacked at a point, top first.
 */
export function pressableUnder(
  b: Box,
  at: (x: number, y: number) => readonly Element[],
  mine: (el: Element) => boolean,
  step = 16,
): Element | null {
  for (const [x, y] of samplePoints(b, step)) {
    for (const el of at(x, y)) {
      if (mine(el)) continue
      if (el.matches(PRESSABLE)) return el
    }
  }
  return null
}
