import { MINIONS_AT, parkWith } from '../nav/places'

/**
 * What a note offers to do next, after its sentence: a place to go, or a picture to open the map
 * maker holding.
 *
 * ⚠️ A PLACE IS A HASH AND THE MAP MAKER IS NOT ONE. The park is a room with an address, so its
 * door is a link like the one in the sentence. The map maker is a state of the paint room itself
 * (`making`), mounted fresh each time it opens — so that door names the picture, by its id, and
 * the room that drew the note is what opens it.
 */
export type Next = { label: string; to: string } | { label: string; stamp: string }

/**
 * A line in the paint room's note, which may carry one link — and, after it, one thing to do next.
 *
 * ⚠️ A LINK IN THE MIDDLE OF A SENTENCE, so it is three pieces rather than a string with a
 * marker in it: the words before, the link, the words after. Read in order they are the same
 * sentence the note always said.
 *
 * ⚠️ `next` IS NOT A SECOND LINK IN THE SENTENCE. The sentence says what happened and where the
 * thing went; `next` is the one press that carries on with it, drawn as a button after the full
 * stop. Asked for after a live playtest (build 177d306, 22 Dec 2026): a minion was saved, and the
 * park was still Games, then Minions, then The park, then finding it in a list.
 */
export type Note = {
  text: string
  link?: { label: string; to: string }
  then?: string
  next?: Next
}

type Trouble = 'empty' | 'too-big' | 'full' | null

const toMinions = { label: '🐾 Minions', to: MINIONS_AT }

/**
 * The door after a clean Keep of a picture: the map maker, holding that picture to stamp.
 *
 * ⚠️ ONLY FOR A PICTURE THAT WAS KEPT AND REACHED THE DISK — the same clean test Save minion's
 * door keeps. A refused Keep has no picture to stamp, and "here for now, but this browser is out
 * of room" is a warning whose fix is in the gallery the Keep has just opened; a door beside it
 * would walk somebody away from the one sentence they need.
 */
export const stampNext = (kept: { id: string } | null, onDisk: boolean): Next | undefined =>
  kept && onDisk ? { label: '🗺 Stamp it on a map', stamp: kept.id } : undefined

/**
 * How long the note after ⬇ Keep stays up, in milliseconds.
 *
 * ⚠️ A NOTE WITH A BUTTON ON IT HAS TO LAST LONG ENOUGH TO PRESS. "Kept “Tree”" was four seconds
 * when it was only a sentence, which is long enough to read two words. With "Stamp it on a map"
 * drawn from the same note, four seconds was how long that button existed. Eight, asked for by
 * Evan on 24 Dec 2026 ("7–8s").
 *
 * A Keep that was refused, or kept only for the visit, says a sentence somebody has to read and
 * act on, and stays the nine seconds it always has.
 */
export const keptNoteMs = (next: Next | undefined): number => (next ? 8000 : 9000)

/**
 * What the paint room says once Save minion has been pressed.
 *
 * ⚠️ IT ENDS IN TWO KEEPS — see finishPet — so the outcome is the minion's and the picture's,
 * and whether either reached the disk. Lifted out of the component so the sentences can be asked
 * about without a page.
 *
 * ⚠️ "FIND THEM IN 🐾 MINIONS" IS A DOOR NOW, AND IT USED TO BE A DIRECTION. It was plain text,
 * so the room it named had to be walked to by hand — Games, then Minions — and the note had gone
 * after six seconds anyway. The one failure whose fix is in that room ("delete one") gets the same
 * door. The others are fixed in the drawing or the gallery, and a link would point the wrong way.
 *
 * ⚠️ AND THE CLEAN ONE OFFERS THE PARK, WITH THAT MINION CHOSEN (live playtest, build 177d306,
 * 22 Dec 2026). To the park's GATE, never into it: walking joins the room everybody shares and
 * needs an account, and both of those are the gate's to say. Only the clean outcome has it, for
 * the reason only the clean outcome goes back from an errand — every other one is a sentence
 * somebody has to read, and a door beside a warning is a way past it. By NAME, see parkWith.
 */
export function madeNote(r: {
  /** the minion's name if it was kept, or null */
  made: string | null
  petTrouble: Trouble
  pictureKept: boolean
  pictureTrouble: Trouble
  /** both the picture and the minion reached this browser's storage — see gallerySaved */
  onDisk: boolean
}): Note {
  if (!r.made)
    return r.petTrouble === 'full'
      ? {
          text: 'There is no room for another minion — delete one in ',
          link: toMinions,
          then: ' to make space.',
        }
      : {
          text:
            r.petTrouble === 'too-big'
              ? 'That drawing is too big to keep as a minion. Try it with fewer strokes.'
              : 'That could not be kept — is there anything on the page?',
        }
  if (!r.pictureKept)
    return {
      text: `${r.made} is yours, but the picture was not kept: ${
        r.pictureTrouble === 'too-big' ? 'it is too big' : 'your gallery is full'
      }.`,
    }
  return r.onDisk
    ? {
        text: `${r.made} is yours — find them in `,
        link: toMinions,
        then: '.',
        next: { label: '🌳 Walk them into the park', to: parkWith({ walk: r.made }) },
      }
    : {
        text: `${r.made} is yours, but this browser is out of room — delete something, or they may not be here next time.`,
      }
}
