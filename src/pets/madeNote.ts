import { MINIONS_AT } from '../nav/places'

/**
 * A line in the paint room's note, which may carry one link.
 *
 * ⚠️ A LINK IN THE MIDDLE OF A SENTENCE, so it is three pieces rather than a string with a
 * marker in it: the words before, the link, the words after. Read in order they are the same
 * sentence the note always said.
 */
export type Note = { text: string; link?: { label: string; to: string }; then?: string }

type Trouble = 'empty' | 'too-big' | 'full' | null

const toMinions = { label: '🐾 Minions', to: MINIONS_AT }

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
    ? { text: `${r.made} is yours — find them in `, link: toMinions, then: '.' }
    : {
        text: `${r.made} is yours, but this browser is out of room — delete something, or they may not be here next time.`,
      }
}
