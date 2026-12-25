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
 * Whether the tree is in the room at all.
 *
 * ⚠️ THE DEVELOPMENT BUILD ONLY, UNTIL 4A AND 4B ARE APPLIED (OPEN-DECISIONS §43l). Every write the
 * tree makes goes to a function that production does not have yet, so a live tree would draw the
 * branches and refuse every change with "could not find the function". In a production build this
 * folds to false, the Tree half is not offered, `#chronicle?view=tree` opens the room as it always
 * did, and none of the tree is in the bundle: the room fetches it from inside this gate's true
 * branch (sections/Chronicle.tsx), so a production build has no path to its page, its picture or
 * its stylesheet. Checked by grepping `dist/` for a string from each of the three, since the
 * page's heading alone answered 0 while the other two shipped. Making it live is this one line.
 */
export const TREE_OPEN: boolean = import.meta.env.DEV
