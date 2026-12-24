import type { Note } from './madeNote'
import { followHere } from '../nav/followHere'

/**
 * The paint room's note: a sentence, and at most one link inside it.
 *
 * ⚠️ ITS OWN COMPONENT SO THE LINK CAN BE PRESSED IN A TEST without mounting the whole paint
 * room, and the link is the part that was broken. (The room can be mounted in happy-dom —
 * PaintRoom.errand.test.tsx does — but it is the slow way to ask about one sentence.)
 */
export function PaintNote({ note }: { note: Note }) {
  const link = note.link
  return (
    <p className="muted paint-note" role="status">
      {note.text}
      {/* ⚠️ A LINK IN A SENTENCE, so it is the sentence's size rather than a button's — the
          prose exclusion the audit makes. It is the room the sentence names, and the
          sentence was already telling people to walk there by hand.

          ⚠️ AND IT BRINGS THE GAMES WINDOW FORWARD WHEREVER THE ADDRESS BAR STANDS — on the
          canvas the bar often names Games already, and a link there changed nothing the canvas
          could see. A modified press is the browser's: a new tab, a new window. See followHere. */}
      {link && (
        <a href={link.to} onClick={(e) => followHere(link.to, e)}>
          {link.label}
        </a>
      )}
      {note.then}
    </p>
  )
}
