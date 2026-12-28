import type { FileKind } from './branches'
import type { Season } from './vitality'

/** Something filed, as the tree lists it. */
export type Leaf = { kind: FileKind; id: string; name: string }
/**
 * A thing in the Root Bed, as the triage needs it: `text` is what a suggestion reads (a note's whole
 * body, where `name` is shortened), and `wide` is whether its own level reaches anybody, which is
 * what makes filing it in a private branch worth asking about.
 */
export type BedLeaf = Leaf & { text: string; wide: boolean }

/** A season, in words: the owner's picture of a branch, never a score. */
export const SEASON_SAYS: Record<Season, string> = {
  spring: 'Spring: new, or just getting going',
  summer: 'Summer: busy lately',
  autumn: 'Autumn: quiet for a week or more',
  winter: 'Winter: quiet for over a month',
}

export const KIND_SAYS: Record<FileKind, string> = {
  activity: 'Activity',
  goal: 'Goal',
  routine: 'Routine',
  note: 'Note',
}

/** more than one of a kind, in a sentence: "No goals here" */
export const KIND_MANY: Record<FileKind, string> = {
  activity: 'activities',
  goal: 'goals',
  routine: 'routines',
  note: 'notes',
}

/**
 * What a filed thing is called when nothing named it. A day note older than the window the room
 * reads (400 days) is only ever this; the others are here when their own list did not load.
 */
export const UNREAD_SAYS: Record<FileKind, string> = {
  activity: 'An activity',
  goal: 'A goal',
  routine: 'A routine',
  note: 'A day note',
}
