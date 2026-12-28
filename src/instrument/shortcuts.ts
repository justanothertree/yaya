/**
 * What every key does in the Instrument, in one list: the ⌨ sheet in the room draws it, and the
 * site's ? overlay prints it under its own keys while the Instrument is open (see `roomKeys`).
 *
 * ⚠️ ? IS NOT ANSWERED HERE. It opens the site's overlay on every page, and a room that opened its
 * own on the same press would race it (see WhatsHere).
 *
 * Kept beside no copy of the layout: `KEY_ROWS` is where the keys SIT, and what each one plays is
 * still only `TYPING_KEYS`'s to say. shortcuts.test.tsx holds the two together.
 */

/**
 * The four rows as they sit under your hands, the upper octave first. A `null` is a gap between two
 * keys that plays nothing, and each `between` row is drawn half a key to the right.
 */
export const KEY_ROWS: ReadonlyArray<{
  between: ReadonlyArray<string | null>
  row: ReadonlyArray<string>
}> = [
  {
    between: ['2', '3', null, '5', '6', '7', null],
    row: ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i'],
  },
  {
    between: ['s', 'd', null, 'g', 'h', 'j', null],
    row: ['z', 'x', 'c', 'v', 'b', 'n', 'm', ','],
  },
]

type Line = readonly [keys: string, what: string]

/** While playing: everything the room's own listener answers besides the notes. */
export const PLAYING_KEYS: ReadonlyArray<Line> = [
  ['− =', 'an octave down or up'],
  ['Shift', 'hold it and notes ring on after you let go'],
  ['Space', 'play or stop the song'],
  ['Tab then Enter', 'play the key you tabbed to'],
  ['Ctrl+Z', 'undo'],
  ['Ctrl+Y', 'redo'],
]

/** With a part's notes open: what the note editor's listener answers. */
export const EDITOR_KEYS: ReadonlyArray<Line> = [
  ['Delete', 'remove the note you picked'],
  ['Ctrl+C Ctrl+X Ctrl+V', 'copy, cut and paste the notes you boxed with ⬚'],
  ['Ctrl+A', 'pick every note, while ⬚ is on'],
  ['Esc', 'let go of what is picked, then close the notes'],
]

/** The site's ? overlay has no room to draw the rows, so it says them. */
export const INSTRUMENT_KEYS: ReadonlyArray<Line> = [
  ['Z X C V B N M ,', 'play notes, with S D G H J between them'],
  ['Q W E R T Y U I', 'play higher ones, with 2 3 5 6 7 between them'],
  ...PLAYING_KEYS,
]
