/**
 * The one address the Tree of Life has: `#chronicle?view=tree`.
 *
 * ⚠️ IT NAMES NO BRANCH, AND NOTHING CAN MAKE IT. A hash is kept in history, synced across a
 * person's devices, shown in a shared screen's address bar and pasted into messages, so a branch's
 * name in it ("#chronicle?branch=Divorce") would be a private life area written somewhere its
 * owner never chose to put it. Which branch is open is held in the room's memory only, and
 * `treeAsked` reads nothing from the hash but whether the tree was asked for, so a link carrying a
 * name opens the tree and the name goes nowhere.
 *
 * ⚠️ AND OPENING THE TREE RECORDS NO VISIT OF ITS OWN. Time on the site is recorded per room by
 * useVisits, and the tree is part of the Chronicle room, so a visit says "Chronicle" and never
 * which branch was looked at. branchPrivacy.test.ts checks the source of every branch module for
 * both promises.
 */
export const TREE_HREF = '#chronicle?view=tree'

/** Whether the hash asks for the tree. Reads nothing else from it. */
export function treeAsked(hash: string): boolean {
  const raw = (hash || '').replace(/^#/, '')
  const [base, query] = raw.split('?')
  return base === 'chronicle' && new URLSearchParams(query ?? '').get('view') === 'tree'
}

/**
 * Whether the tree is in the room at all. This one line is the switch.
 *
 * On for everybody since 30 Dec 2026 (Evan's yes, OPEN-DECISIONS §72b). It had been the development
 * build only, while the functions it calls were not in production; they have been since 22 Dec.
 *
 * ⚠️ OFF IS `false`, AND NEEDS NO SQL. The Tree half is then not offered, `#chronicle?view=tree`
 * opens the room as it does without it, and none of the tree is in the bundle, because the room
 * fetches it from inside this gate's true branch (sections/Chronicle.tsx). Branches and what is
 * filed on them stay in the database, and what a private branch hides from friends stays hidden:
 * the server decides that, not this. Reverting the commit that turned it on puts the tests and the
 * release checklist back as well.
 */
export const TREE_OPEN: boolean = true
