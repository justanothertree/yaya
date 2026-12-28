/**
 * What the two drawn toys paint with: the scratch pad's ink and the small snake's squares.
 *
 * ⚠️ A CANVAS IS PAINTED IN COLOURS NO THEME REACHES, AND A FIRST VISIT FROM A BROWSER SET TO
 * LIGHT GETS THE LIGHT THEME. Both toys were drawn for the dark page: a bright ink on a dark
 * ground. On the light page the pad is a pale grey and the board paler still, and the same
 * paints nearly vanished into them. Worked out from the light theme's own colours on 24 Dec
 * 2026: the pad's yellow was 1.02:1 against its ground and its green 1.19:1, where a drawn mark
 * is asked for 3, and 184 of the 360 hues were under 2:1, so about every second line the pad
 * drew for itself could hardly be seen. The snake's head, the one square that says which way it
 * is going, was 1.62:1 and fainter than its own body. The page's words had been measured in all
 * three themes, and nothing could ask about a colour typed into a component.
 *
 * So the paints live here, one set for a dark page and one for a light, and
 * landing.contrast.test.tsx works each of them out against the pad and the board in every
 * theme (it keeps the old fault as a control). The dark set is the one the toys always had,
 * value for value.
 *
 * ⚠️ WHICH PAGE IT IS, IS ASKED OF THE THEME'S OWN BACKGROUND AND NOT OF ITS NAME. A palette
 * somebody made for themselves has no name to go by, and its background can be either. The line
 * is the one src/theme/customTheme.ts draws when it tells the browser which way round such a
 * palette is: WCAG's relative luminance, over 0.45.
 */

/** the small snake's three paints */
export type SnakePaint = { head: string; body: string; apple: string }

/** as the board was always painted: the head the brightest square on a dark board */
export const SNAKE_ON_DARK: SnakePaint = { head: '#37d67a', body: '#2aa85f', apple: '#e5484d' }
/** and on a light board the head is the darkest, which is what standing out means there */
export const SNAKE_ON_LIGHT: SnakePaint = { head: '#117a3f', body: '#1f9451', apple: '#e5484d' }

export const snakePaint = (light: boolean): SnakePaint => (light ? SNAKE_ON_LIGHT : SNAKE_ON_DARK)

/**
 * The scratch pad's ink for a stroke of this hue.
 *
 * ⚠️ ONE LIGHTNESS FOR EVERY HUE, SET BY THE WORST OF THEM. Yellow is the brightest colour there
 * is at any given lightness, so it is the one that fades into a light pad first: 28% is where it
 * still reads there with room to spare, and every other hue reads better than it does.
 */
export const padInk = (hue: number, light: boolean): string =>
  light ? `hsl(${hue} 80% 28%)` : `hsl(${hue} 85% 62%)`

/** whether a background written as #rgb or #rrggbb is a light one; anything else is not */
export function isLight(background: string): boolean {
  const hex = background.trim().replace(/^#/, '')
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex
  if (!/^[0-9a-f]{6}$/i.test(full)) return false
  const channel = (at: number) => {
    const s = parseInt(full.slice(at, at + 2), 16) / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4) > 0.45
}

/**
 * Whether the page this element is on is a light one, by the theme's own `--bg`.
 *
 * ⚠️ THE ONE THAT REACHES THE ELEMENT, AND <html>'S IF NONE DOES. In a browser one always does:
 * a custom property is handed down, and the toy has the theme's from the first frame, before
 * the app has written the theme's name on <html> at all. happy-dom hands a descendant nothing
 * (asked on 24 Dec 2026: '' on a canvas two levels under an <html> that had one), so without
 * the second question every test would be about a dark page.
 */
export function onLightPage(el: Element): boolean {
  const reached = getComputedStyle(el).getPropertyValue('--bg').trim()
  return isLight(reached || getComputedStyle(document.documentElement).getPropertyValue('--bg'))
}

/**
 * Run `fn` when the theme's colours may have changed. Returns the way to stop.
 *
 * ⚠️ WATCHED ON <html>, WHERE A CHANGE ALWAYS SHOWS. The app writes the theme's name on <html>
 * and on a div round the page, and a palette somebody made as inline properties on <html> (the
 * note in src/App.tsx by `data-theme` has why there are two). "May", because other things are
 * written there as well, the height of the bar at the top among them: whoever is told asks for
 * the colour they paint with, and decides for themselves whether it is a new one.
 */
export function onThemeChange(fn: () => void): () => void {
  if (typeof MutationObserver === 'undefined') return () => {}
  const seen = new MutationObserver(() => fn())
  seen.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'style'],
  })
  return () => seen.disconnect()
}

/**
 * Tell `fn` which page this element is on: once now, and again whenever the answer changes.
 * Returns the way to stop.
 *
 * ⚠️ WATCHED ON <html>, ASKED OF THE ELEMENT: the colour is whatever reaches the toy, which is
 * the one it is drawn on.
 */
export function watchPage(el: Element | null, fn: (light: boolean) => void): () => void {
  if (!el) return () => {}
  let was = onLightPage(el)
  fn(was)
  return onThemeChange(() => {
    const now = onLightPage(el)
    if (now === was) return
    was = now
    fn(now)
  })
}
