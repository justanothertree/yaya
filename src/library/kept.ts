/**
 * A store's one spot on this browser's disk, and whether the last write reached it.
 *
 * ⚠️ BECAUSE FIVE STORES HAD THE SAME try/catch AND ONLY ONE OF THEM TOLD ANYBODY. Every
 * store that holds something a person MADE — pictures, songs, minions, maps, saved looks —
 * ends its write by swallowing the quota error, and that is right: a keep that throws is a
 * button people cannot trust, and the thing is still there for the visit.
 * What was wrong is that the bargain was never offered. Somebody told "Kept" and then losing it
 * on reload has been misled by the message rather than by the storage.
 *
 * The gallery grew a `landed` flag for exactly this and the other four did not, which left one
 * store honest and four quiet about the same failure — the half-closed path this repository has
 * just written a rule about. One object, five users, and the next store cannot be written
 * without it.
 *
 * ⚠️ IT DOES NOT READ. Each store parses and re-validates its own shape on the way out, which
 * is the security boundary and belongs with the thing that knows the shape. This owns the one
 * question they all share and none of the ones they do not.
 */

export type Kept = {
  /** Write it down. Never throws. */
  put: (body: string) => void
  /** Did the last put reach the disk, or is it only in memory for this visit? */
  landed: () => boolean
}

/**
 * ⚠️ IT STARTS true, AND THAT IS THE HONEST DEFAULT. A store that has never been written to
 * has not failed to write, and reporting "not saved" before anybody saved anything would put a
 * warning under every empty room on the site.
 */
export function keptAt(key: string): Kept {
  let landed = true
  return {
    put(body) {
      try {
        localStorage.setItem(key, body)
        landed = true
      } catch {
        /* full, blocked, or private mode — it stays for this visit, and landed() says so */
        landed = false
      }
    },
    landed: () => landed,
  }
}

/**
 * The most one item may be before the ACCOUNT refuses it, in bytes.
 *
 * ⚠️ THE SERVER'S NUMBER, NOT A LOCAL PREFERENCE. member_library carries
 * `check (octet_length(body::text) <= 131072)` as a table constraint, and library_put checks it
 * too so the caller is told which limit it hit. A local store that allows more than this is a
 * store that says "Kept" for something the account will never take — and a refusal in cloud.ts
 * is not a crash on purpose: the item stays where it was, in this browser. For a long time it
 * was said only to the console; it is noted now (notKept.ts) and the Paint gallery and the
 * Account page say which items the account does not have. That is the net under this, not a
 * replacement for it: the place to prevent the lie is still the local ceiling, and it has to be
 * this number, measured the way the account measures (bodyBytes below).
 *
 * ⚠️ THREE OF THE FOUR SYNCED KINDS DID NOT HAVE ONE. The gallery's was 200KB — mine, copied
 * from the maps store's reasoning without checking what the account takes, which opened a
 * window between 128KB and 200KB where a keep reported success and never reached the server.
 * Minions and songs had no per-item ceiling at all. Looks had 60,000, safely under.
 *
 * ⚠️ AND MAPS ARE DELIBERATELY NOT HELD TO IT. They are not a kind in library/cloud.ts, so
 * there is no account copy to be refused by — their 200KB answers a different question, which
 * their own comment explains.
 */
export const ACCOUNT_ITEM_BYTES = 131072

/**
 * How big a body is in the unit the server counts.
 *
 * ⚠️ BYTES, NOT CHARACTERS, and the difference is not academic here. `octet_length` counts
 * UTF-8 bytes while `JSON.stringify(x).length` counts UTF-16 code units — so a drawing whose
 * name carries an emoji, or a layer named in a language that is not Latin-1, measures smaller
 * locally than it does on the server. Measuring in the wrong unit is how a ceiling set to
 * exactly the server's number still lets something through.
 *
 * ⚠️ AND OF THE TEXT THE DATABASE WRITES, NOT THE TEXT THIS BROWSER SENDS, which is the half
 * this note did not know for ten weeks. `body` is a jsonb column, and jsonb's text has a space
 * after every comma between values and after every key's colon. JSON.stringify has neither. A
 * packed drawing is thousands of comma-separated numbers, so the account counted about a
 * quarter more than this did: a picture that measured under the ceiling here arrived over it
 * and was refused, after the room had said "Kept" — on that keep and on every load after it.
 * Three pictures were found that way on the live site on 9 Dec 2026.
 *
 * So: the bytes of the compact text, plus one for each separator OUTSIDE a string (a comma in a
 * name is not spaced), plus what a number in exponent form grows by, because the database
 * writes 1e-7 out as 0.0000001. The sizes in supabase/tests/library-body-bytes.json are a real
 * Postgres's answers: kept.test.ts asks this function about each body in that file, and
 * library-body-bytes.sql puts the same file to CI's database on every run, so this is checked
 * against the database and not against its own arithmetic.
 */
export const bodyBytes = (body: unknown): number => {
  const text = JSON.stringify(body)
  if (text === undefined) return 0
  let n = new TextEncoder().encode(text).length
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (quoted) {
      if (c === 92) i++
      else if (c === 34) quoted = false
    } else if (c === 34) quoted = true
    else if (c === 44 || c === 58) n++
    else if (c === 101 && isDigit(text.charCodeAt(i - 1))) n += writtenOut(text, i)
  }
  return n
}

const isDigit = (c: number) => c >= 48 && c <= 57

/**
 * How many bytes longer a number in exponent form is once the database writes it in full.
 * `at` is its `e`. JSON.stringify only uses the form past 1e21 and under 1e-6, with one digit
 * before the point — so a positive exponent is always a whole number of `exp + 1` digits, and a
 * negative one is `0.`, the zeros, then every digit it had.
 */
const writtenOut = (text: string, at: number): number => {
  let from = at
  while (from > 0 && (isDigit(text.charCodeAt(from - 1)) || text[from - 1] === '.')) from--
  let to = at + 1
  if (text[to] === '+' || text[to] === '-') to++
  while (to < text.length && isDigit(text.charCodeAt(to))) to++
  const digits = at - from - (text.slice(from, at).includes('.') ? 1 : 0)
  const exp = Number(text.slice(at + 1, to))
  const full = exp < 0 ? 1 - exp + digits : exp + 1
  return full - (to - from)
}

/** Will the account take this? Ask before keeping, so a room can say which wall it hit. */
export const fitsAccount = (body: unknown): boolean => bodyBytes(body) <= ACCOUNT_ITEM_BYTES

/** One thing on the account, named but not yet fetched. */
export type Slot = { kind: string; name: string }

/**
 * The one name for one thing, shared by the browser and the server.
 *
 * ⚠️ TRIMMED AND LOWERCASED, and `library_bodies` matches with `lower(btrim(name))` for exactly
 * this reason. If the two disagreed about what one thing is called, a body asked for by name
 * would quietly not come back, and the sync would decide the item was missing and push a copy
 * over the top of it.
 */
export const slotKey = (kind: string, name: string): string =>
  `${kind}:${name.trim().toLowerCase()}`

/**
 * Which of the account's things this browser must actually fetch the body of.
 *
 * ⚠️ THIS IS THE WHOLE SAVING, AND IT IS A QUESTION ABOUT NAMES. `library_list` returned every
 * body on every page load — 2,187,984 bytes on the largest account — and the browser threw
 * nearly all of it away, because for five of the six kinds the test is "do I already have a thing
 * by this name", which the NAME answers. Only what is MISSING needs its contents.
 *
 * ⚠️ A MERGED KIND ALWAYS NEEDS ITS BODY, which is the exception that makes the rest safe. For a
 * park record both copies are real and the other machine's might be the quicker one, so "I have
 * one of those already" settles nothing and the two have to be compared. Add-only kinds — a song,
 * a drawing — are the opposite: having one by that name IS the answer.
 *
 * It takes `merges` rather than importing it, so the rule about which kinds those are stays in
 * library/cloud.ts next to the sync it governs, and this stays a thing a test can call.
 */
export function bodiesWanted(
  remote: readonly Slot[],
  hereKeys: ReadonlySet<string>,
  merges: (kind: string) => boolean,
): Slot[] {
  const out: Slot[] = []
  const asked = new Set<string>()
  for (const r of remote) {
    const key = slotKey(r.kind, r.name)
    /* ⚠️ deduplicated: two rows can collide on this key — the server stores a name as typed, so
       "Dawn" and "dawn" are two rows and one slot — and asking twice would fetch twice */
    if (asked.has(key)) continue
    if (merges(r.kind) || !hereKeys.has(key)) {
      asked.add(key)
      out.push({ kind: r.kind, name: r.name })
    }
  }
  return out
}
