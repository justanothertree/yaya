import type { Note } from './madeNote'
import { followHere } from '../nav/followHere'

/**
 * The paint room's note: a sentence, and at most one link inside it.
 *
 * ⚠️ ITS OWN COMPONENT SO THE LINK CAN BE PRESSED IN A TEST — the paint room cannot be mounted
 * outside a browser, and the link is the part that was broken.
 */
export function PaintNote({ note }: { note: Note }) {
  const link = note.link
  return (
    <p className="muted paint-note" role="status">
      {note.text}
      {/* ⚠️ A LINK IN A SENTENCE, so it is the sentence's size rather than a button's — the
          prose exclusion the audit makes. It is the room the sentence names, and the
          sentence was already telling people to walk there by hand.

          ⚠️ AND IT STILL WORKS WHEN THE ADDRESS BAR ALREADY SAYS IT — on the canvas, from the
          second minion on. See followHere. */}
      {link && (
        <a href={link.to} onClick={(e) => followHere(link.to, e)}>
          {link.label}
        </a>
      )}
      {note.then}
    </p>
  )
}
