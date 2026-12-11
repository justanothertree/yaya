import { slotKey } from './kept'

/**
 * What this browser holds that the ACCOUNT does not, and why — so a room can say it.
 *
 * ⚠️ THIS IS THE SCREEN THE SYNC NEVER HAD. library/cloud.ts has known which items the account
 * refused, by name and with the account's own sentence, since the day `put` stopped returning a
 * boolean — and it told the console. Its note said "there is no screen it belongs on", which was
 * true of the moment (a sync runs long after any button was pressed) and wrong about the fact:
 * "this picture is not on your account" belongs beside the picture, for as long as it is so.
 * Three drawings sat that way on the live site, refused on every load, with "What you keep
 * follows your account" printed above them (found 9 Dec 2026).
 *
 * ⚠️ PURE, AND APART FROM cloud.ts ON PURPOSE. The rooms read this and must not pull the
 * Supabase client into their chunk to do it; cloud.ts is loaded only once somebody is signed in,
 * and writes here. Nothing is stored: it is what THIS visit's sync and watcher were told, and a
 * load that sends nothing still says it, because a body too big for the account is measured
 * here rather than asked about (kept.ts fitsAccount).
 *
 * ⚠️ AND IT NEVER TOUCHES THE ITEM. Being listed here changes nothing about the local copy —
 * that is the only copy there is.
 */
export type WhyNot = 'too-big' | 'full' | 'paused' | 'other'
export type NotKept = { kind: string; name: string; why: WhyNot }

/**
 * The account's own sentences, as `library_put` raises them. ⚠️ Matched exactly, because they
 * all arrive as the same error code and the words are the only thing that tells them apart —
 * notKept.test.ts reads the SQL to check these are still the words.
 */
export const SAID = {
  tooBig: 'that one is too big to keep',
  full: 'your library is full — delete something first',
  paused: 'your account is suspended',
} as const

/** which wall the account's sentence names; anything unrecognised is said plainly as a refusal */
export const whyNot = (said: string): WhyNot =>
  said === SAID.tooBig
    ? 'too-big'
    : said === SAID.full
      ? 'full'
      : said === SAID.paused
        ? 'paused'
        : 'other'

const held = new Map<string, NotKept>()
let list: NotKept[] = []
const listeners = new Set<() => void>()

const tell = () => {
  list = [...held.values()]
  listeners.forEach((l) => l())
}

/** Everything the account does not have. The same array until something changes. */
export const notKept = (): NotKept[] => list

export const subscribeNotKept = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** The account would not take this one. */
export function noteNotKept(kind: string, name: string, why: WhyNot) {
  const k = slotKey(kind, name)
  if (held.get(k)?.why === why) return
  held.set(k, { kind, name, why })
  tell()
}

/** It is on the account now, or it is gone from here: either way there is nothing left to say. */
export function noteKept(kind: string, name: string) {
  if (held.delete(slotKey(kind, name))) tell()
}

/** Nobody is signed in: what one account would not take is nothing to do with the next. */
export function forgetNotKept() {
  if (!held.size) return
  held.clear()
  tell()
}

const REASON: Record<WhyNot, string> = {
  'too-big': 'too big',
  full: 'your account is full',
  paused: 'your account is paused',
  other: '',
}

/** the names, and no more of them than a line can carry */
const named = (names: string[], most: number): string => {
  const more = names.length - most
  return names.slice(0, most).join(', ') + (more > 0 ? ` and ${more} more` : '')
}

/**
 * The line over a list in a room: which of ITS items the account does not have, by name — a
 * count alone leaves somebody hunting through a hundred pictures for the three it means.
 * Null when there are none, so a room draws nothing rather than "0 of these".
 */
export function notKeptLine(items: NotKept[]): string | null {
  if (!items.length) return null
  const n = items.length
  const one = items.every((i) => i.why === items[0].why) ? REASON[items[0].why] : ''
  return `${n} of these ${n === 1 ? 'is' : 'are'} in this browser, not on your account${one ? ` — ${one}` : ''}: ${named(
    items.map((i) => i.name),
    6,
  )}.`
}

const KIND: Record<string, string> = {
  song: 'song',
  loop: 'loop',
  art: 'drawing',
  look: 'look',
  pet: 'minion',
  wins: 'park records',
}

/**
 * The lines for the Account page, which is the one place that covers every kind: one a reason,
 * each naming its items, because "3 items" is not something anybody can act on.
 */
export function notKeptLines(items: NotKept[]): string[] {
  const out: string[] = []
  for (const why of ['too-big', 'full', 'paused', 'other'] as WhyNot[]) {
    const these = items.filter((i) => i.why === why)
    if (!these.length) continue
    const reason = REASON[why]
    out.push(
      `In this browser, not on your account${reason ? ` — ${reason}` : ''}: ${named(
        these.map((i) => `${KIND[i.kind] ?? i.kind} “${i.name}”`),
        8,
      )}.`,
    )
  }
  return out
}
