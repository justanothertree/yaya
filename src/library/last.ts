/**
 * What the account last had from here under each name, by its print (print.ts).
 *
 * ⚠️ BECAUSE A CHANGE CAN BE MADE WITH NOBODY WATCHING: signed out, a session that ran out while
 * somebody was drawing, or the second before a page knows who is signed in. Nothing is owed for it,
 * and the next change was then told from the one before it, which the account had never had. So a
 * member's own older Rex looked like somebody else's: an edit became "Rex 2", and a delete was not sent.
 *
 * ⚠️ ABOUT ONE ACCOUNT, and forgotten when another member signs in here (cloud.ts lastFor). Two of them
 * share what is in this browser. Kept past that, Ann's Rex was still one that came from here after Bo had
 * drawn over it, so when she deleted what she saw, which was his, hers was deleted from her account.
 *
 * ⚠️ READ ONCE, WITH THE PAGE, as the stores are. What another tab has sent since is not in this one: a
 * Rex drawn there, and one drawn here by somebody who could not see it, are two pictures. So App
 * imports this file itself. cloud.ts only comes once somebody is signed in, which can be hours after
 * a store was read.
 */
export const LAST = 'library.last.v1'

export type Prints = Record<string, unknown>
export type Last = { who: string; prints: Prints }

export const lastOnDisk = (): Last => {
  try {
    const v = JSON.parse(localStorage.getItem(LAST) ?? 'null') as Partial<Last> | null
    if (typeof v?.who === 'string' && v.prints && typeof v.prints === 'object')
      return { who: v.who, prints: v.prints }
  } catch {
    /* nothing is remembered */
  }
  return { who: '', prints: {} }
}

/** as it was when the page loaded, and as this page has changed it since */
export const lastThere: Last = lastOnDisk()
