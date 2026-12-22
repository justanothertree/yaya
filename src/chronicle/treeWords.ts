import type { FileKind } from './branches'
import type { Season } from './vitality'

/** Something filed, as the tree lists it. */
export type Leaf = { kind: FileKind; id: string; name: string }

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
