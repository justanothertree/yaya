/**
 * The I key, which arms "Copy a colour", and the Escape that puts it down.
 *
 * ⚠️ WHY THIS IS NOT JUST ANOTHER LINE IN THE ROOM'S KEY LADDER. The ladder begins by dropping
 * every key pressed in an INPUT, and a slider is an INPUT: after moving Size — the commonest thing
 * done just before wanting a colour — focus is still on the slider, and a key asked for after that
 * line looks broken. So this is asked first, and asks the question it really has: would this key
 * have been a LETTER where it was pressed?
 */

export type DropperPress = {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  repeat: boolean
  defaultPrevented: boolean
}

/** inputs that are moved, ticked or pressed: a letter means nothing to them */
const NOT_WORDS = new Set([
  'range',
  'checkbox',
  'radio',
  'color',
  'file',
  'button',
  'submit',
  'reset',
  'image',
])

/** Would a letter pressed here go into words somebody is typing, or pick from a list? */
export function takesLetters(
  t: { tagName?: string; type?: string; isContentEditable?: boolean } | null,
): boolean {
  if (!t) return false
  if (t.isContentEditable) return true
  const tag = (t.tagName ?? '').toLowerCase()
  if (tag === 'input') return !NOT_WORDS.has((t.type ?? 'text').toLowerCase())
  return tag === 'textarea' || tag === 'select'
}

/**
 * What a key does to the dropper, or null where it is not the dropper's.
 *
 * - `busy`: a question is open, words are being placed, or something else has the room (the morph
 *   studio, the map maker, the field a minion is walked in). There is no picture to point at.
 * - `mine`: the key belongs to Paint and not to a room beside it. On the canvas several rooms are
 *   mounted at once and all of them listen on the window, and in the Instrument I plays a note.
 */
export function dropperKey(
  e: DropperPress,
  t: Parameters<typeof takesLetters>[0],
  room: { armed: boolean; menuOpen: boolean; busy: boolean; mine: boolean },
): 'toggle' | 'off' | null {
  if (room.busy || !room.mine || e.defaultPrevented || takesLetters(t)) return null
  /* a menu covers half the room, so it is what an Escape means to dismiss */
  if (e.key === 'Escape') return room.armed && !room.menuOpen ? 'off' : null
  /* Ctrl+I and Cmd+I are the browser's; Shift, or Caps Lock, is still the letter */
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null
  return e.key.toLowerCase() === 'i' ? 'toggle' : null
}
