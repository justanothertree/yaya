import { slotKey } from './kept'

/**
 * What this browser has asked the account to do and not yet heard back about.
 *
 * ⚠️ BECAUSE A SEND THAT FAILED WAS COUNTED AS SENT. supabase-js does not throw when a request
 * fails — a dropped connection resolves `{ data: null, error }` — and watchLibrary moved its
 * snapshot on whether or not the account had answered. So a delete that failed was never sent
 * again, and the next load's sync found the row still on the account and pulled it back as if
 * it had never been deleted. An edit that failed was never sent again either, and sync skips any
 * name the account already holds, so the account kept the old version for good.
 *
 * ⚠️ SO AN OP LEAVES HERE ONLY WHEN THE ACCOUNT SAYS IT LANDED, or that it holds something else under
 * the name, which is not this browser's to replace (`verdict`). Until then it waits: sent again
 * after a bounded backoff, on the next change, and on the next load's sync — which is why it is
 * written down rather than held in memory, since closing the tab is the commonest way a retry
 * never happens.
 *
 * ⚠️ AND IT IS A TOMBSTONE, WHICH IS WHAT SYNC NEVER HAD. Sync never deletes because "missing
 * here" means both "I deleted it" and "I have never seen it" (cloud.ts). A drop written here is
 * the first of those, recorded at the moment it was known — so sync can send it, and must not
 * pull that row back while it is owed. It is kept per account, because a delete is owed to the
 * account that made it and to nobody who signs in after them. ⚠️ One is not the person's: what the
 * sync gives another name owes a delete of its old one (`after`).
 *
 * Nothing here talks to the network or to storage, so a test can ask it anything.
 */

export type Op = 'put' | 'drop'
/**
 * One thing owed.
 *
 * ⚠️ `ours` IS WHAT THE ACCOUNT MAY BE HOLDING THAT CAME FROM HERE: a print (library/print.ts) of
 * each body this browser has had under the name since the account last confirmed it, and of each it
 * has sent. It is how a send tells an older copy of its own from something this browser has never
 * seen — see `verdict`. Nothing in it means nothing is known, which is what an entry written before
 * 30 Dec 2026 has.
 *
 * ⚠️ `after` IS A DELETE THAT WAITS: the slot of the put that has to land first. It is the copy left
 * behind by something that took another name, and until the account has the new one it has only this.
 */
export type Owed = { op: Op; kind: string; name: string; ours?: string[]; after?: string }
/** keyed by slotKey, so one thing has one entry however its name is cased */
export type Outbox = Map<string, Owed>
/** what the watcher compares: one thing on this machine */
export type Item = { kind: string; name: string; body: unknown }

/**
 * Two lists of prints as one, or nothing when there are none.
 *
 * ⚠️ THE FIRST AND THE LATEST, WHEN THERE ARE TOO MANY. With no network every save adds one. The
 * account can only hold what was here before any of them, or one sent since and never heard about.
 *
 * ⚠️ AND THE LAST ONE IS WHAT IS OWED NOW, so one that comes round again goes to the end. The first stays
 * first all the same, or an Undo back to it and a day of saves would lose what the account has.
 */
const PRINTS = 24
export function known(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): string[] | undefined {
  const both = [...new Set([...(a ?? []), ...(b ?? [])])]
  const latest = b?.at(-1) ?? both.at(-1)
  if (latest === undefined) return undefined
  const all = both.at(-1) === latest ? both : [...both.filter((p, i) => !i || p !== latest), latest]
  return all.length > PRINTS ? [all[0], ...all.slice(1 - PRINTS)] : all
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Write down what changed here since the last look. The latest intent for a slot wins: a thing
 * deleted and made again is owed as a put, and a thing edited and then deleted as a drop.
 *
 * `touched` names every slot that changed, so a refusal held back for the old body can be asked
 * about again now that there is a new one.
 *
 * ⚠️ WHAT WAS HERE BEFORE THE CHANGE IS WRITTEN DOWN WITH IT, as a print, because afterwards nothing
 * else in this browser remembers it. And what is here now, which is about to be sent, and is what
 * tells this tab's entry from another's.
 */
export function noteChanges(
  box: ReadonlyMap<string, Owed>,
  before: ReadonlyMap<string, Item>,
  now: ReadonlyMap<string, Item>,
  print: (i: Item) => string,
): { box: Outbox; touched: string[] } {
  const out: Outbox = new Map(box)
  const touched: string[] = []
  const owe = (op: Op, k: string, r: Item, was: Item = r) => {
    const ours = known(out.get(k)?.ours, [print(was), print(r)])
    /* what it waited for it still waits for, or a delete would go before the new name is there */
    const after = out.get(k)?.after
    out.set(k, { op, kind: r.kind, name: r.name, ours, ...(after && { after }) })
    touched.push(k)
  }
  for (const [k, r] of now) {
    const was = before.get(k)
    if (was && same(was.body, r.body)) continue
    owe('put', k, r, was)
  }
  for (const [k, r] of before) if (!now.has(k)) owe('drop', k, r)
  return { box: out, touched }
}

/**
 * May this be sent over what the account holds under its name?
 *
 * ⚠️ BECAUSE `library_put` REPLACES AND `library_drop` DELETES, WHOEVER'S IT WAS. A member's list
 * failed to load, they saved a minion called Rex, and the account's own Rex was gone — with nobody
 * asked, because as far as this browser knew there had never been one. So the account's copy is
 * read before anything is sent over it (cloud.ts), and this says what it means:
 *
 *   send    there is nothing there to go over, or what is there came from here
 *   level   it is there already, the same thing — or it was to be deleted, and there is nothing there
 *   theirs  it was made or changed somewhere else, and is not this browser's to replace or delete
 *
 * `theirs` and `mine` are prints; null is nothing there, and a delete has no `mine`. ⚠️ A delete of
 * nothing is not sent, because all it can do is take what another device saves meanwhile.
 */
export function verdict(
  ours: readonly string[] | undefined,
  theirs: string | null,
  mine: string | null,
): 'send' | 'level' | 'theirs' {
  if (theirs === mine) return 'level'
  if (theirs === null) return 'send'
  return ours?.includes(theirs) ? 'send' : 'theirs'
}

export type Send<T extends Item = Item> =
  | { key: string; op: 'drop'; kind: string; name: string }
  | { key: string; op: 'put'; item: T }

/**
 * What to send now, and which entries no longer mean anything.
 *
 * ⚠️ A DROP FOR SOMETHING THIS MACHINE STILL HOLDS IS NEVER SENT. The thing was made again, or came
 * back by some other road, and deleting from the account what this browser has would be the
 * eviction-is-a-delete bug from the other side (CLAUDE.md §8). It is answered as a put: the copy here
 * is what the account is brought level with, and `ours` still says what was deleted.
 *
 * ⚠️ A PUT FOR SOMETHING NO LONGER HERE IS LET GO TOO. If it had been deleted while this was
 * watching it would be a drop already; gone without that means it went while nobody was
 * watching, and deletions do not travel that way.
 *
 * ⚠️ A DROP THAT WAITS FOR A PUT WAITS FOR AS LONG AS THAT IS OWED (`after`), and is let go with it:
 * if the new copy went while nobody was watching, the old one is all there is.
 *
 * Drops go first, because a delete makes room and the account refuses an add when it is full.
 * `held` is what the account refused this visit; it waits for its next change or the next load.
 */
export function due<T extends Item>(
  box: ReadonlyMap<string, Owed>,
  now: ReadonlyMap<string, T>,
  held: ReadonlySet<string> = new Set(),
): { send: Send<T>[]; stale: string[] } {
  const drops: Send<T>[] = []
  const puts: Send<T>[] = []
  const stale: string[] = []
  for (const [k, o] of box) {
    if (held.has(k)) continue
    const here = now.get(k)
    if (!here && o.after && box.get(o.after)?.op === 'put') {
      if (!now.has(o.after)) stale.push(k)
      continue
    }
    if (here) puts.push({ key: k, op: 'put', item: here })
    else if (o.op === 'drop') drops.push({ key: k, op: 'drop', kind: o.kind, name: o.name })
    else stale.push(k)
  }
  return { send: [...drops, ...puts], stale }
}

/**
 * How a send went.
 *
 *   sent     the account answered with no error
 *   refused  the account answered with a reason about the THING — too big, library full,
 *            suspended. Asking again with the same body gets the same sentence, so it waits for
 *            the body to change, for room to be made, or for the next load.
 *   failed   anything else: no answer, a 5xx, a token mid-refresh. Worth asking again soon.
 *
 * ⚠️ 'not authenticated' IS A FAILURE, NOT A REFUSAL, though it is raised the same way. The
 * watcher only sends while somebody is signed in, so hearing it means a token in the middle of a
 * refresh — which the next try gets past.
 */
export type Outcome = 'sent' | 'refused' | 'failed'

export function outcomeOf(error: unknown): Outcome {
  if (!error) return 'sent'
  const e = error as { code?: unknown; message?: unknown }
  /* P0001 is plpgsql's `raise exception`: library_put says no in a sentence */
  if (e.code === 'P0001' && e.message !== 'not authenticated') return 'refused'
  return 'failed'
}

/**
 * How long to wait before sending again after the `tries`th pass in a row that failed, or null
 * to stop asking on a timer. Doubling from five seconds, never more than five minutes apart, and
 * done after eight — about a quarter of an hour. What is still owed then stays written down for
 * the next change, the network coming back, or the next load.
 */
const FIRST_RETRY_MS = 5_000
const LONGEST_RETRY_MS = 5 * 60_000
export const RETRIES = 8

export function retryDelay(tries: number): number | null {
  if (!Number.isInteger(tries) || tries < 0 || tries >= RETRIES) return null
  return Math.min(FIRST_RETRY_MS * 2 ** tries, LONGEST_RETRY_MS)
}

/**
 * Whether sync should owe the account this machine's copy of a thing nobody has just changed.
 *
 * ⚠️ NOT IF THE ACCOUNT HAS THE NAME, because having it is the whole question for a song or a
 * drawing. An edit that never landed is the exception, and it is in the outbox already. `same` is
 * only asked of a merged kind, whose body sync fetches.
 */
export const shouldPush = (p: { theyHaveIt: boolean; merged: boolean; same: boolean }): boolean =>
  !p.theyHaveIt || (p.merged && !p.same)

/** Where one account's outbox is written down on this machine. */
export const outboxKey = (uid: string) => `library.outbox.v1:${uid}`

/**
 * Read a written-down outbox.
 *
 * ⚠️ RE-VALIDATED, because localStorage is editable by anything on this origin. Every entry is
 * re-keyed from its own kind and name rather than trusting the key it was stored under, and
 * anything that is not an op on a named thing is left out.
 */
export function readOutbox(raw: string | null): Outbox {
  const out: Outbox = new Map()
  let v: unknown
  try {
    v = JSON.parse(raw || '[]')
  } catch {
    return out
  }
  if (!Array.isArray(v)) return out
  for (const e of v) {
    if (!e || typeof e !== 'object') continue
    const o = e as Record<string, unknown>
    if (o.op !== 'put' && o.op !== 'drop') continue
    if (typeof o.kind !== 'string' || !o.kind) continue
    if (typeof o.name !== 'string' || !o.name.trim()) continue
    const ours = Array.isArray(o.ours) ? o.ours.filter((p) => typeof p === 'string') : []
    out.set(slotKey(o.kind, o.name), {
      op: o.op,
      kind: o.kind,
      name: o.name,
      ...(ours.length && { ours }),
      ...(typeof o.after === 'string' && { after: o.after }),
    })
  }
  return out
}

export const packOutbox = (box: ReadonlyMap<string, Owed>): string =>
  JSON.stringify(
    [...box.values()].map((o) => ({
      op: o.op,
      kind: o.kind,
      name: o.name,
      ...(o.ours && { ours: o.ours }),
      ...(o.after && { after: o.after }),
    })),
  )
