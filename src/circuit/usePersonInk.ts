import { useSyncExternalStore } from 'react'
import { onThemeChange } from '../site/toyInk'
import { lightGrounds } from './personInk'

/**
 * Redraw this component when the page's colours change, so that `personInk` is asked again.
 *
 * ⚠️ IN EVERY VIEW THAT PAINTS WITH IT, AND NOT ONCE IN THE ROOM. On the canvas the Circuit draws
 * nothing itself: Board, Log, Feed and Charts are elements it handed to App, and App keeps them. So
 * a redraw of the Circuit reaches none of them, and light to dark left the darkened names on a dark
 * window, 2.5 to 2.8 to 1, until the window was drawn for some other reason. What a view draws for
 * itself, a sheet over it included, is redrawn along with it.
 *
 * The name of a built-in theme and a palette somebody made are both written on <html>, and so are
 * other things, such as the height of the bar at the top. What is compared is the surfaces
 * themselves, so those do not redraw a board.
 */
export function usePersonInk(): void {
  useSyncExternalStore(onThemeChange, lightGrounds)
}
