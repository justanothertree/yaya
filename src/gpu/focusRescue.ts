/**
 * Keeping a keyboard player's place when the control they pressed goes away.
 *
 * ⚠️ A BUTTON THAT REMOVES OR DISABLES ITSELF DROPS THE FOCUS ON THE PAGE, and the next key goes
 * nowhere — Tab starts again from the top of the site. In the Lab that is most presses that
 * matter: a card played leaves the hand, a pit sown is disabled, Start and Launch become something
 * else, a third roll disables Roll, and the WebGPU fallback's Try again is replaced while the GPU
 * is asked again. Measured on 12 Nov 2026 by pressing every control of every toy by keyboard: 63
 * of 133 toys dropped the focus at least once. Yacht and Shut the box had each been fixed with an
 * effect of their own; fixing the rest that way would have been sixty more.
 *
 * So one watcher, round the whole toy (GpuLab mounts it). It remembers the control that last took
 * the focus and the controls round it at that moment; when that control is removed or disabled
 * while it holds the focus, the focus moves on:
 *
 * - to the control the lost one names in `data-focus-next` — selectors tried in turn, separated by
 *   `||` — for a toy that knows where the next move is (Yacht's open boxes after the last roll);
 * - else to the next control still usable, forward first so a played card hands on to the next
 *   card, then back;
 * - else to the first control in the toy;
 * - else to the toy's resting place, `data-focus-rest`, if it has one (a match's status line).
 *
 * And if there is nothing to move to yet — the computer is taking its turn, or the GPU is being
 * asked again — it waits, and moves the focus the moment something usable appears, unless the
 * player has put the focus somewhere themselves by then.
 *
 * ⚠️ BY ITS OWN CHOICE IT NEVER CARRIES THE FOCUS INTO A PART SET ASIDE (`data-focus-aside`): a
 * match's bar. Every match toy draws MatchBar above its board, and once a move has gone the board
 * is no longer yours to press, so "forward, then back" went back up into the bar and took its last
 * control — "← Back to playing alone" from 700 px, and at 375, where the chat sits in the bar, the
 * chat's field. The next Enter left the match, or a move's key was typed into the chat (Evan,
 * 10 Dec; docs/2026-11-30-lab-send-on-tap.md has it measured for seven toys and Send). So the
 * rescue takes only what is outside the bar, and with nothing there it rests on the bar's status
 * line, which says whose turn it is and where Enter does nothing and Space only scrolls the page,
 * rather than waiting with the focus on the page: in a match the wait is the other player's, for
 * as long as they like. A press inside the bar still hands on inside it, and a hint may still name
 * anything.
 *
 * ⚠️ AND A REST IT MADE IS A WAIT, NOT A PLACE (Evan, 11 Dec 2026). The answer to Yacht's Roll
 * again gives the turn straight back, a friend's move gives it back later, and the focus stayed on
 * the line, where the next Enter did nothing. So while the resting place is marked
 * `data-focus-back` (MatchBar's line, while the board is yours to play) the focus goes on to the
 * first usable control outside the bar — but only from a rest the rescue made itself, only while
 * the focus is still there, and only while the page has the focus (else as soon as it has it
 * again). A focus the person moved anywhere, the line included, is theirs.
 */

/** The first usable thing after `i` in a list taken earlier, else the last usable one before it */
export function nextUsable<T>(old: readonly T[], i: number, usable: (x: T) => boolean): T | null {
  for (let k = Math.max(0, i + 1); k < old.length; k++) if (usable(old[k])) return old[k]
  for (let k = Math.min(old.length, i) - 1; k >= 0; k--) if (usable(old[k])) return old[k]
  return null
}
/** the selectors in a `data-focus-next`, in the order they are to be tried */
export const hintsOf = (hint: string | null) =>
  (hint ?? '')
    .split('||')
    .map((s) => s.trim())
    .filter(Boolean)

const SELECTOR = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
const ASIDE = '[data-focus-aside]'
const REST = '[data-focus-rest]'
/** on a resting place: the toy is the viewer's to press again (a match's line, on their turn) */
const BACK = 'data-focus-back'
/* ⚠️ checkVisibility IS SAFARI 17.4 AND LATER. Called bare, every focus move inside a toy threw on
   17.0–17.3, and the rescue never moved anything there; without it, a box that draws nothing is
   the same question asked the older way (display: none, and a closed fold's insides, have none) */
const seen = (el: HTMLElement) =>
  typeof el.checkVisibility === 'function' ? el.checkVisibility() : el.getClientRects().length > 0
const usable = (el: HTMLElement) =>
  el.isConnected &&
  !(el as HTMLButtonElement).disabled &&
  el.getAttribute('aria-disabled') !== 'true' &&
  seen(el)

/**
 * Watch a region; returns the function that stops watching. `how` is for a region that may be off
 * the screen when a control in it goes, where moving the focus must not move the page with it.
 */
export function rescueFocus(region: HTMLElement, how?: FocusOptions): () => void {
  let last: HTMLElement | null = null
  let around: HTMLElement[] = []
  let hints: string[] = []
  /** the part set aside that the last control is in, taken while it is still on the page */
  let aside: Element | null = null
  /** the focus was lost and there was nowhere to put it yet */
  let waiting = false
  /** the resting place the rescue itself put the focus on, until the focus goes anywhere else */
  let rested: HTMLElement | null = null
  /** usable, and not in a part set aside unless the lost control was in that very part */
  const mayTake = (el: HTMLElement, from = aside) => {
    const part = el.closest(ASIDE)
    return usable(el) && (!part || part === from)
  }
  const controls = (from = aside) =>
    [...region.querySelectorAll<HTMLElement>(SELECTOR)].filter((el) => mayTake(el, from))
  const hinted = () => {
    for (const h of hints) {
      const el = [...region.querySelectorAll<HTMLElement>(h)].find(usable)
      if (el) return el
    }
    return null
  }
  const resting = () => [...region.querySelectorAll<HTMLElement>(REST)].find(usable) ?? null
  const put = (next: HTMLElement) => {
    next.focus(how)
    if (next.matches(REST)) rested = next
  }

  const onIn = (e: FocusEvent) => {
    const t = e.target as HTMLElement
    waiting = false
    if (t !== rested) rested = null
    if (!region.contains(t)) {
      last = null
      return
    }
    last = t
    aside = t.closest(ASIDE)
    around = controls()
    hints = hintsOf(t.getAttribute('data-focus-next'))
  }
  // the focus taken away on purpose — a click on the page, or Tab out of the window — is not lost
  const onOut = (e: FocusEvent) => {
    // and a rest left for the page ends like one left for anything else: a click on nothing gives
    // no focusin, so a click on the line after it would read as the rest still standing. The
    // window going away keeps the line the active element (Chromium, measured), so that does not
    if (e.target === rested)
      queueMicrotask(() => {
        if (document.activeElement !== rested) rested = null
      })
    if (e.target !== last) return
    queueMicrotask(() => {
      if (last && usable(last) && document.activeElement !== last) last = null
    })
  }
  const check = () => {
    const active = document.activeElement
    const onPage = !active || active === document.body
    // the toy is yours again while the focus still rests where the rescue put it: back to the board
    if (rested && active === rested && rested.hasAttribute(BACK) && document.hasFocus()) {
      const back = controls(null)[0]
      if (back) back.focus(how)
      return
    }
    if (waiting) {
      if (!onPage) {
        waiting = false
        return
      }
      const next = hints.length ? hinted() : controls()[0]
      if (next) {
        waiting = false
        put(next)
      }
      return
    }
    if (!last || usable(last)) return
    if (!onPage && active !== last) return
    const from = last
    last = null
    const next =
      hinted() ??
      (hints.length
        ? null
        : (nextUsable(around, around.indexOf(from), mayTake) ?? controls()[0])) ??
      resting()
    if (next) put(next)
    else waiting = true
  }
  const watcher = new MutationObserver(check)
  watcher.observe(region, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['disabled', 'aria-disabled', 'hidden', 'class', 'style', BACK],
  })
  document.addEventListener('focusin', onIn)
  document.addEventListener('focusout', onOut)
  // a turn that came back while the page was away is taken up when the page has the focus again
  window.addEventListener('focus', check)
  return () => {
    watcher.disconnect()
    document.removeEventListener('focusin', onIn)
    document.removeEventListener('focusout', onOut)
    window.removeEventListener('focus', check)
  }
}
