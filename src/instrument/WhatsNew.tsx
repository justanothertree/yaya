/**
 * A short note on what is new in the room, under the song until it is closed.
 *
 * Evan, 16 Nov 2026: "A short 'what's new in Instrument' note in the room (dismissible, shown
 * once) listing lyrics, the part menu, copy/paste of notes, and recordings in the parts list."
 *
 * ⚠️ "ONCE" IS UNTIL IT IS CLOSED, NOT ONE VISIT. A note that marks itself read the moment it
 * appears is gone before somebody who came in to play has looked up from the keys. Closing it is
 * the once, and it stays closed.
 *
 * ⚠️ THE STORED VALUE IS THE EDITION, so the next note only has to change `EDITION` and the list:
 * having closed this one does not hide that one. When storage throws (Safari's private mode, a
 * full quota) it shows, and a close lasts for the visit.
 *
 * ⚠️ EACH LINE SAYS WHERE THE THING IS, in the words on its button. "Lyrics are here" with no way
 * to them was the complaint that started this (the words could not be found on a built song).
 *
 * ⚠️ UNDER THE SONG, NOT ABOVE IT (OPEN-DECISIONS §30e, Evan, 4 Dec 2026). It sat between the
 * play bar and the song, so a first visit read a list of changes to things it had never used
 * before it reached the 1-2-3 steps that are there for it. Still under the keys.
 */
import { useRef, useState } from 'react'

const KEY = 'inst_news_v1'
const EDITION = '2026-11-16'
/** what a keyboard can land on, for the hand-off when the note closes */
const FOCUSABLE = 'button:not(:disabled), a[href], input, select, textarea'

/**
 * The first control after the note in the room's reading order, or null.
 *
 * ⚠️ NOT THE NEXT SIBLING'S FIRST CONTROL. That was right while the note sat over the song, whose
 * first child holds ▶ Play. Under it, the next sibling is the room's help sentence, which has no
 * control in it, so Got it from the keyboard dropped focus onto the page and the next Tab started
 * again from the top. So it walks on until something can take focus — skipping what is hidden,
 * as the theatre's Show button is while the visuals float.
 */
function nextAfter(el: Element | null): HTMLElement | null {
  for (let at = el?.nextElementSibling; at; at = at.nextElementSibling) {
    const all = [at, ...at.querySelectorAll(FOCUSABLE)]
    const hit = all.find(
      (c): c is HTMLElement =>
        c instanceof HTMLElement && c.matches(FOCUSABLE) && !c.closest('[hidden]'),
    )
    if (hit) return hit
  }
  return null
}

export function WhatsNew() {
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem(KEY) !== EDITION
    } catch {
      return true
    }
  })
  const box = useRef<HTMLElement>(null)
  if (!shown) return null
  const close = () => {
    /* the button goes with the note, so a keyboard would be left on the page itself: hand it to
       the next thing in the room instead (see nextAfter). Only when it was here — Safari does not
       focus a clicked button, and moving focus somebody did not have would scroll them about */
    const here = box.current?.contains(document.activeElement)
    const next = nextAfter(box.current)
    setShown(false)
    if (here) next?.focus({ preventScroll: true })
    try {
      localStorage.setItem(KEY, EDITION)
    } catch {
      /* private mode: closed for this visit */
    }
  }
  return (
    <aside ref={box} className="inst-news" aria-labelledby="inst-news-title">
      <h3 id="inst-news-title" className="inst-news-title">
        New in Instrument
      </h3>
      <ul className="inst-news-list">
        <li>
          <strong>Words to sing.</strong> A line for each bar, then ▶&nbsp;Sing the song.
          🎤&nbsp;Add words is in each part&rsquo;s menu.
        </li>
        <li>
          <strong>A menu for each part.</strong> Tap its name for volume, sound and notes.
        </li>
        <li>
          <strong>Copy and paste notes.</strong> ⬚&nbsp;Select in a part&rsquo;s notes, then ⧉ and
          📋, into any part.
        </li>
        <li>
          <strong>Voice recordings</strong> have a row each in the parts list, with a mute.
        </li>
      </ul>
      <button className="btn btn-ghost inst-news-close" onClick={close}>
        Got it
      </button>
    </aside>
  )
}
