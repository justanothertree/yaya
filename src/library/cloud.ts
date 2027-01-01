import { getSupabaseClient } from '../finance/client'
import { bodiesWanted, fitsAccount, slotKey } from './kept'
import { LAST, lastOnDisk, lastThere, type Prints } from './last'
import { parkMaps } from '../park/maps'
import { noteFits, noteKept, noteNotKept, whyNot } from './notKept'
import { printOf } from './print'
import { noteRenamed, nowCalled, type Renamed } from './renamed'
import { drafts } from '../drafts/device'
import {
  library,
  librarySaved,
  renameInLibrary,
  saveToLibrary,
  subscribeLibrary,
} from '../audio/library'
import { packSong, readSong } from '../audio/songFile'
import { gallery, gallerySaved, renameArt, saveArt, subscribeGallery } from '../draw/gallery'
import { renameDraft } from '../draw/paintDraft'
import { paintSession } from '../draw/session'
import { freeName } from '../draw/shot'
import { MAX_NAME, packDrawing, packForAccount, readDrawing } from '../draw/strokes'
import {
  deletePreset,
  presetsSaved,
  readPresets,
  savePreset,
  subscribePresets,
} from '../audio/vizPresets'
import {
  packPetForAccount,
  PET_NAME_MAX,
  pets,
  petsSaved,
  readPet,
  renamePet,
  savePet,
  subscribePets,
} from '../pets/pets'
import {
  mergeFought,
  mergeMissed,
  mergeWins,
  packFought,
  packWins,
  subscribeWins,
} from '../park/records'
import {
  due,
  known,
  noteChanges,
  outboxKey,
  outcomeOf,
  packOutbox,
  readOutbox,
  retryDelay,
  shouldPush,
  verdict,
  type Outbox,
  type Outcome,
  type Owed,
  type Send,
} from './outbox'

/**
 * The library, on your account instead of in one browser.
 *
 * ⚠️ THIS IS THE FIX THE BACKUP BUTTON WAS A STOPGAP FOR. Songs, drawings and saved looks were
 * localStorage and only localStorage, which is documented in each of those files as a deliberate
 * first step — and it was, until the bill came due twice in a week: songs made weeks earlier gone
 * with no browser change and nothing cleared, because browsers evict site data from sites you have
 * not visited lately; and a song made in Firefox impossible to edit from Chrome, because the
 * library is not there.
 *
 * ⚠️ LOCAL STAYS THE SOURCE THE APP READS. Every room still reads localStorage synchronously and
 * knows nothing about this file — which is what keeps the instrument and paint rooms working
 * offline, working while signed out, and working exactly as fast as they did. The server is a
 * copy that is kept level, not a thing the UI waits for.
 *
 * ⚠️ SYNC NEVER DELETES. Merging is add-only in both directions, keyed by name. "Missing on this
 * machine" is ambiguous — it means both "I deleted it" and "I have never seen it" — and without
 * tombstones to tell those apart, a tidy-looking two-way delete would quietly eat work the first
 * time somebody signed in on a fresh browser. Deletions travel only as they happen, while the app
 * is open and watching.
 *
 * ⚠️ AND A DELETION THAT HAPPENED BUT DID NOT LAND IS WRITTEN DOWN — library/outbox.ts. That is
 * the one tombstone this file keeps: made at the moment the deletion was seen, per account, and
 * gone once the account confirms it. Sync sends it and will not pull that row back meanwhile,
 * unless it is something else of that name by then. Nothing else about "missing here" changed, so
 * sync still never deletes on its own say, with one exception: what it gives another name also
 * owes a delete of the old one, sent once the new one is there (stepAside).
 *
 * ⚠️ AND SOME KINDS MERGE, WHICH IS THE SECOND CONTRACT THIS FILE HOLDS. Add-only answers "who
 * wins?" with "whoever got here first", which is right for a song or a drawing — you either have
 * one of that name or you do not. It is wrong for a park
 * record, where both copies are real and the one on the other machine might be the QUICKER one.
 * Skipping it would drop somebody's best time without a word, which is why records stayed out of
 * here when they were written. So a kind is now one of two things, and MERGED says which:
 *
 *   add-only  song, loop, art, look, pet   having it at all is the whole question
 *   merged    wins                          both copies are real; the answer is built from both
 *
 * ⚠️ AND NOTHING ON THE ACCOUNT IS REPLACED OR DELETED UNREAD — see sendOwed. `library_put` writes
 * over whatever holds the name and does not say that it did. This browser can be wrong about what
 * that is in more ways than one: the list did not load, one body did not come in, it was made on
 * another device since, or somebody else signed in on this tab.
 *
 * A merged kind is never skipped on the way in, and is pushed back out whenever the merge left
 * this machine holding something the server does not have. The rule for who wins is not here —
 * it belongs to the thing being merged, and lives in park/records.ts beside the rule a restored
 * backup file already followed.
 */

type Kind = 'song' | 'loop' | 'art' | 'look' | 'pet' | 'wins'
type Row = { kind: Kind; name: string; body: unknown }

const KINDS: Kind[] = ['song', 'loop', 'art', 'look', 'pet', 'wins']
const isKind = (v: unknown): v is Kind => typeof v === 'string' && (KINDS as string[]).includes(v)

/** Kinds where two copies can both be real, so neither side may simply skip the other. */
const MERGED: Kind[] = ['wins']
const merges = (k: Kind) => MERGED.includes(k)

/**
 * ⚠️ ONE SLOT FOR ALL OF THEM. The park's records are one document, not one row each — 200
 * records at ~90 bytes would otherwise spend half of a person's 400-item library on 18KB. Named
 * for the arena so a second one later needs no change here or on the server.
 */
const WINS_SLOT = 'park'

/** One thing kept on this machine, named — its body packed only when somebody asks for it. */
type Local = { kind: Kind; name: string; body: () => unknown }

/**
 * Everything kept on this machine, by name.
 *
 * ⚠️ THE ONE LIST OF WHAT SYNCS, and the bodies are left unpacked on purpose: the Account page
 * asks only which of these are still here (localSlots), and packing every drawing to answer a
 * question about names is the cost library_list used to pay on every load.
 */
function localItems(): Local[] {
  const out: Local[] = []
  for (const i of library()) out.push({ kind: i.kind, name: i.name, body: () => packSong(i.song) })
  /* ⚠️ THE ACCOUNT'S OWN FORM OF A DRAWING, here and for a minion below — the same picture at
     about a third of the size, because the account counts a number at five bytes and a string at
     one a character (draw/dense.ts). Only what is SENT changes: the stores, a backup file and a
     profile block still hold packDrawing's rows, and a row already on the account is left as it
     is — the name says it is there, and readDrawing reads both. */
  for (const a of gallery())
    out.push({ kind: 'art', name: a.name, body: () => packForAccount(a.art) })
  for (const p of readPresets()) out.push({ kind: 'look', name: p.name, body: () => p.s })
  /* ⚠️ A pet is a drawing with a name, so it costs the library one more kind and no new
     anything — see pets.ts. The name is the slot, which is also why savePet refuses duplicates. */
  for (const p of pets()) out.push({ kind: 'pet', name: p.name, body: () => packPetForAccount(p) })
  /* ⚠️ Only when there are any. An empty list is not a document worth a row. */
  /**
   * ⚠️ BOTH HALVES OF A FIGHT IN ONE ROW, because they are one thing: what you beat and what
   * you beat it with. Two rows would be two things that can arrive out of step, and a
   * creature whose slots and whose record disagreed would be a creature that gained a part on
   * one machine and lost it on another.
   *
   * ⚠️ AND THE OLD SHAPE IS STILL READ. The body used to be a bare array of wins; mergeWins
   * takes either, so an account written before today restores exactly as it did.
   */
  const won = packWins()
  const used = packFought()
  if (won.length || used.length)
    out.push({ kind: 'wins', name: WINS_SLOT, body: () => ({ v: 2, beat: won, fought: used }) })
  return out
}

/** Everything kept on this machine, in the shape the server stores. */
const localRows = (): Row[] =>
  localItems().map((i) => ({ kind: i.kind, name: i.name, body: i.body() }))

/* ⚠️ the shared one — the server matches with `lower(btrim(name))` and a test asserts the pair
   agree about what one thing is called. See library/kept.ts. */
const slot = slotKey

/**
 * What this browser holds now, by the slot the account keys it under — every kind that syncs.
 *
 * ⚠️ FOR THE ACCOUNT PAGE, which says what the account does not have, and must not say it about
 * something that is not here either. Paint asks its own gallery the same question; this is the
 * question asked of every kind at once, from the same list the sync sends.
 */
export const localSlots = (): Set<string> => new Set(localItems().map((i) => slot(i.kind, i.name)))

/**
 * Put a server row into the local store it belongs to.
 *
 * ⚠️ Through the same savers the rooms use, which re-validate. A row off the network is exactly
 * as trustworthy as a file off a disk: readSong and readDrawing are the security boundary and
 * this does not go around them.
 */
function adoptLocally(r: Row): boolean {
  /* ⚠️ Merged rather than adopted: what is here already is half the answer, not a reason to
     stop. mergeWins reports whether this machine actually changed, so a sync that found the
     two already level counts nothing rather than claiming a pull. */
  if (r.kind === 'wins') {
    /* ⚠️ either shape: a bare array is the pre-v2 body, an object carries both halves */
    const body = r.body as { beat?: unknown; fought?: unknown } | unknown[]
    const beat = Array.isArray(body) ? body : body?.beat
    const used = Array.isArray(body) ? [] : body?.fought
    return mergeWins(beat) + mergeFought(used) > 0
  }
  if (r.kind === 'art') {
    const d = readDrawing(r.body)
    return d ? !!saveArt(d) : false
  }
  if (r.kind === 'pet') {
    const p = readPet(r.body)
    return p ? !!savePet(p.name, p.art) : false
  }
  if (r.kind === 'look') {
    if (!r.body || typeof r.body !== 'object') return false
    /* ⚠️ asked, because savePreset answers with the list whether or not it took this one, and a
       look counted as here that is not here is one the account seems to have a match for */
    const there = slot('look', r.name)
    return savePreset(r.name, r.body as Record<string, unknown>).some(
      (p) => slot('look', p.name) === there,
    )
  }
  const s = readSong(r.body)
  return s ? !!saveToLibrary(r.kind, s) : false
}

/**
 * ⚠️ A REFUSAL IS NOT A CRASH, BUT IT IS NOT NOTHING EITHER. The server caps size and count, and
 * the honest outcome of hitting one is that this item stays local — which is exactly where it was
 * a moment ago, so nothing is lost and nothing should be thrown.
 *
 * ⚠️ WHAT WAS WRONG WAS RETURNING A BOOLEAN. `library_put` raises sentences — "that one is too
 * big to keep", "your library is full — delete something first" — and `!error` threw every one of
 * them away. A `400` in the console with no item named and no reason given is all anybody got,
 * and the item in question never syncs again on any machine, for ever, in silence. The caller
 * cannot say which picture is not on your account if this does not tell it.
 *
 * ⚠️ AND WHICH KIND OF NO IT WAS, because the two want opposite things. A refusal with a reason
 * gets the same sentence if asked again with the same body; a request that never got an answer
 * is worth asking again soon. outbox.ts decides which is which — see `outcomeOf`.
 */
type Answer = { outcome: Outcome; why: string }

async function ask(fn: string, args: Record<string, unknown>, fallback: string): Promise<Answer> {
  try {
    const { error } = await getSupabaseClient().rpc(fn, args)
    return { outcome: outcomeOf(error), why: error?.message || fallback }
  } catch (e) {
    /* supabase-js resolves its failures, so this is the one that got past it — still not sent */
    return { outcome: 'failed', why: e instanceof Error ? e.message : fallback }
  }
}

const put = (r: Row) =>
  ask(
    'library_put',
    { p_kind: r.kind, p_name: r.name, p_body: r.body },
    'the account would not take it',
  )

const drop = (kind: string, name: string) =>
  ask('library_drop', { p_kind: kind, p_name: name }, 'the account did not answer')

/**
 * One account's outbox, as this browser last wrote it down.
 *
 * ⚠️ READ AND WRITTEN EVERY TIME RATHER THAN ONCE, because a page load is when it is needed most:
 * the tab that owed something is the tab that closed. A disk that will not take it is not a crash
 * — the watcher keeps its own copy for the visit — it just means the next load cannot help.
 */
const onDisk = (uid: string) => readOutbox(localStorage.getItem(outboxKey(uid)))

/** what each outbox held when it was last level with the disk, so its own changes can be told */
const written = new WeakMap<Outbox, ReadonlyMap<string, Owed>>()

function owedTo(uid: string): Outbox {
  let box: Outbox
  try {
    box = onDisk(uid)
  } catch {
    box = new Map()
  }
  written.set(box, new Map(box))
  return box
}

/**
 * Write down what this tab has changed in an outbox, and leave the rest of what is there alone.
 *
 * ⚠️ TWO TABS SHARE WHAT IS WRITTEN. This wrote the tab's whole copy over it, so a tab that had only
 * been open, and read it empty, wiped out what a closed one still owed. An entry another tab has
 * written since is not this one's to take out either, so it stays for the next load.
 */
function keepOwed(uid: string, box: Outbox) {
  const was = written.get(box)
  const mine = [...new Set([...(was?.keys() ?? []), ...box.keys()])].filter(
    (k) => was?.get(k) !== box.get(k),
  )
  if (!mine.length) return
  try {
    const disk = onDisk(uid)
    /* ⚠️ emptied under this tab: the site's data was cleared. The stores write back all they hold, so
       this does too, or an edit would be here with nothing to say that the account has not got it. Not
       the deletes: one may be half of a rename, and what took the new name can be gone from here.
       Another tab that has sent it all leaves an empty one too, but it also writes down what it sent */
    if (!disk.size && was?.size && localStorage.getItem(LAST) === null)
      for (const [k, o] of box) if (o.op === 'put') disk.set(k, o)
    for (const k of mine) {
      const o = box.get(k)
      if (o) disk.set(k, o)
      else if (JSON.stringify(disk.get(k)) === JSON.stringify(was?.get(k))) disk.delete(k)
    }
    if (disk.size) localStorage.setItem(outboxKey(uid), packOutbox(disk))
    else localStorage.removeItem(outboxKey(uid))
    written.set(box, new Map(box))
  } catch {
    /* full or blocked: what is owed is still in memory for this visit */
  }
}

/** Did this kind's store get what it holds onto the disk, the last time it wrote? */
const landed = (kind: string): boolean =>
  kind === 'art'
    ? gallerySaved()
    : kind === 'pet'
      ? petsSaved()
      : kind === 'look'
        ? presetsSaved()
        : kind === 'wins' || librarySaved()

/** What this account last had from here. Another one's is forgotten: last.ts says why. */
function lastFor(who: string): Prints {
  if (lastThere.who !== who) {
    lastThere.who = who
    lastThere.prints = {}
  }
  return lastThere.prints
}

/** the same, as another tab may have written it since */
const lastWritten = (who: string): Prints => {
  const disk = lastOnDisk()
  return disk.who === who ? disk.prints : {}
}

/**
 * Change what the account last had from here (last.ts).
 *
 * ⚠️ NOT ON THE DISK FOR A STORE THAT DID NOT GET THERE. With this browser full, the newest Rex was on
 * the account and in this tab only, and its print was small enough to be written down. The next load
 * had the older Rex and that print, so changing the older one replaced the newer.
 */
function keepLast(who: string, change: (all: Prints) => void) {
  change(lastFor(who))
  const was = lastWritten(who)
  const all = { ...was }
  change(all)
  for (const k of Object.keys(all)) {
    if (all[k] === was[k] || landed(k.slice(0, k.indexOf(':')))) continue
    if (k in was) all[k] = was[k]
    else delete all[k]
  }
  try {
    localStorage.setItem(LAST, JSON.stringify({ who, prints: all }))
  } catch {
    /* full or blocked: such a change takes another name, and nothing is lost */
  }
}

/**
 * The prints of what the account may hold under this slot that came from here.
 *
 * ⚠️ WHAT IS OWED SAYS SO ITSELF, once it is written down: by the next load the account may have been
 * sent something by another tab, which whoever made this one never saw. ⚠️ A LOOK IS THE EXCEPTION,
 * because the looks are read from the disk every time: another tab's is the one on this screen.
 */
const oursOf = (who: string, box: Outbox, k: string): string[] => {
  const owed = box.get(k)
  const last = (k.startsWith('look:') ? lastWritten(who) : lastFor(who))[k]
  return owed ? (owed.ours ?? []) : typeof last === 'string' ? [last] : []
}

const snapshot = () => new Map(localRows().map((r) => [slot(r.kind, r.name), r]))

/** Bring one browser's idea of itself up to date for these slots, and leave the rest of it alone. */
function level(seen: Map<string, Row>, keys: Iterable<string>) {
  const asked = new Set(keys)
  for (const k of asked) seen.delete(k)
  /* only those are packed: every drawing, for each one that came in, froze a first load for seconds */
  for (const { kind, name, body } of localItems())
    if (asked.has(slot(kind, name))) seen.set(slot(kind, name), { kind, name, body: body() })
}

const canListen = () =>
  typeof window !== 'undefined' && typeof window.addEventListener === 'function'

/** Where each store keeps what syncs, by the kinds in it. The looks are read from there every time. */
const LOOKS = 'viz_presets_v1'
const STORES: Record<string, Kind[]> = {
  inst_library_v1: ['song', 'loop'],
  paint_gallery_v1: ['art'],
  pets_v1: ['pet'],
}

/**
 * The kinds another tab has written since this page read them.
 *
 * ⚠️ NOTHING OF THEM IS RENAMED HERE. A store writes all it holds in memory, so a rename nobody asked
 * for, in a tab nobody is looking at, would take away what the other tab has kept since. And that tab
 * has the same thing to rename: both of them did, and the account had it as "Rex 2" and "Rex 3".
 *
 * ⚠️ EXCEPT WHAT THIS TAB HAS CHANGED SINCE (`since`). Its list went to the disk with that in it, over the
 * other tab's, so renaming it takes nothing more away. Left alone, it was in this tab and nowhere else,
 * and the other tab's next save took it off the disk.
 */
const behind = new Set<Kind>()
const since = new Set<string>()
const leftBehind = ({ kind, name }: { kind: Kind; name: string }) =>
  behind.has(kind) && !since.has(slot(kind, name))

/**
 * Bring `seen` level with what is here now, and write down what changed as owed to `to` — or, with
 * nobody signed in, to nobody. Answers with the slots that changed.
 *
 * ⚠️ PARK RECORDS ARE NEVER DELETED FROM HERE. Nothing offers it, so records that have gone are a disk
 * that was cleared.
 *
 * ⚠️ CALLED ON EVERY CHANGE, WHATEVER ELSE IS GOING ON, by the load's sync as well as the watcher
 * after it. A change made while a send was out used to wait for it, and one made while the page was
 * still loading its library was never seen at all.
 *
 * ⚠️ AND INTO THE LIVE MAPS, IN PLACE. noteChanges answers with a new outbox; swapping it in while a
 * pass is out would leave that pass deleting from, and writing out, a stale copy.
 */
function takeDown(seen: Map<string, Row>, to: { who: string; box: Outbox } | null): string[] {
  const now = snapshot()
  const noted = noteChanges(to?.box ?? new Map(), seen, now, printOf)
  const had = new Set(seen.keys())
  seen.clear()
  for (const [k, r] of now) seen.set(k, r)

  /**
   * ⚠️ A LOOK IS DELETED ONE AT A TIME, AND ANYTHING ELSE IS THE DISK. The looks are read from it
   * every time, where every other store keeps a copy, so clearing this site's data with a tab open
   * emptied the list under the watcher, and every look was then deleted from the account. Deleting
   * one takes one out, changes no other, and leaves a list behind, if an empty one.
   */
  const looks = noted.touched.filter((k) => noted.box.get(k)!.kind === 'look')
  let deleted = looks.length === 1
  try {
    deleted &&= localStorage.getItem(LOOKS) !== null
    /* the list can be back with one look in it, saved again since: then what else this file wrote has gone */
    if (Object.keys(lastThere.prints).length) deleted &&= localStorage.getItem(LAST) !== null
  } catch {
    deleted = false
  }
  const touched = noted.touched.filter((k) => {
    const { op, kind } = noted.box.get(k)!
    return op === 'put' || (kind === 'look' ? deleted : !merges(kind as Kind))
  })

  /**
   * ⚠️ THE LINES FOLLOW THE ITEM, SIGNED IN OR NOT, because they outlive a sign-out now (see
   * notKept.ts noteAccount) and Paint still draws "too big" to somebody signed out.
   *
   * Gone from here: there is no longer an item to say anything about. Changed, and now small
   * enough: "too big" stopped being true when the change was made, not when a send lands — a
   * send that never gets an answer would have kept it through every retry. If the account then
   * refuses the new body, the pass says so with the account's own reason. A reason about the
   * ACCOUNT stays until the account is asked again; the change does not answer that.
   */
  for (const k of touched) {
    const o = noted.box.get(k)!
    if (o.op === 'drop') noteKept(o.kind, o.name)
    else if (fitsAccount(now.get(k)!.body)) noteFits(o.kind, o.name)
    since.add(k)
    if (!to) continue
    /* ⚠️ what the account last had says nothing about a new thing: it was made from nothing that was
       here, and the one of that name there has not been seen on this page */
    const made = had.has(k) ? oursOf(to.who, to.box, k) : undefined
    to.box.set(k, { ...o, ours: known(made, o.ours) })
  }
  /* ⚠️ written down BEFORE anything is sent, so a tab closed mid-send still owes it */
  if (to) keepOwed(to.who, to.box)
  return touched
}

/** What is owed now, having let go of what no longer means anything. */
function owing(box: Outbox, seen: ReadonlyMap<string, Row>, held?: ReadonlySet<string>) {
  const { send, stale } = due(box, seen, held)
  for (const k of stale) box.delete(k)
  return send
}

/**
 * Be told when anything that syncs changes, except by `quietly`: what the sync does to the stores
 * is not something the person did, and it writes down what that means itself.
 *
 * ⚠️ The park too, or a record set in this session would sit here until the next sign-in. A win only
 * ever improves the document, so a put is all that is ever owed for it (takeDown lets no delete by).
 */
function watchStores(seen: Map<string, Row>, changed: () => void) {
  let quiet = false
  const fn = () => {
    if (!quiet) changed()
  }
  /**
   * ⚠️ ANOTHER TAB'S LOOKS ARE HERE THE MOMENT IT WRITES THEM, and are its own to send. Only taken
   * note of: counted with this tab's next change, a look deleted here was one of two that had gone,
   * was taken for the disk being cleared, and came back on the next load.
   */
  const elsewhere = ({ key }: StorageEvent) => {
    for (const kind of STORES[key ?? ''] ?? []) {
      behind.add(kind)
      for (const k of since) if (k.startsWith(`${kind}:`)) since.delete(k)
    }
    if (key !== LOOKS && key !== null) return
    const were = [...seen].filter(([, r]) => r.kind === 'look').map(([k]) => k)
    level(seen, [...were, ...readPresets().map((p) => slot('look', p.name))])
  }
  if (canListen()) window.addEventListener('storage', elsewhere)
  const offs = [
    subscribeLibrary(fn),
    subscribeGallery(fn),
    subscribePresets(fn),
    subscribePets(fn),
    subscribeWins(fn),
  ]
  return {
    off() {
      offs.forEach((off) => off())
      if (canListen()) window.removeEventListener('storage', elsewhere)
    },
    quietly(change: () => void) {
      quiet = true
      try {
        change()
      } finally {
        quiet = false
      }
    },
  }
}

/**
 * What the account holds under one name — or null when it did not say.
 *
 * ⚠️ NO ANSWER IS NOT "NOTHING THERE", and everything below turns on the difference. The account
 * answers a list, and an empty one is an answer: `{}`. An error, or anything that is not a list, is
 * not one.
 *
 * ⚠️ FOUND BY KIND AND NOT BY NAME, so it is the account that decides whether it has this. It matches
 * with Postgres's lower(), and a name the two lowercase differently would look absent here.
 */
async function theirsNow(kind: Kind, name: string): Promise<{ row?: Row } | null> {
  try {
    const { data, error } = await getSupabaseClient().rpc('library_bodies', {
      p_slots: [{ kind, name }],
    })
    if (error || !Array.isArray(data)) return null
    return { row: (data as Row[]).find((r) => r.kind === kind) }
  } catch {
    return null
  }
}

/** The names of these kinds the account has, or null when it did not say. */
async function namesThere(kinds: Kind[]): Promise<string[] | null> {
  try {
    const { data, error } = await getSupabaseClient().rpc('library_index')
    if (error || !Array.isArray(data)) return null
    return (data as Row[]).filter((r) => kinds.includes(r.kind)).map((r) => r.name)
  } catch {
    return null
  }
}

/** the longest name each store keeps; the account itself takes 80 */
const longest = (kind: Kind) => (kind === 'pet' || kind === 'look' ? PET_NAME_MAX : MAX_NAME)

/**
 * Call what is here under `from` something else, in the store it belongs to. False unless it is
 * then there under the new name and not the old: a full disk, or a store that keeps names shorter.
 *
 * ⚠️ EVERY ONE OF THAT NAME. The songs keep two under one name, and leaving the other behind would
 * send it to the slot this is getting out of.
 */
function renameHere(kind: Kind, from: string, to: string): boolean {
  const named = (i: { name: string }) => slot(kind, i.name) === slot(kind, from)
  if (kind === 'art')
    gallery()
      .filter(named)
      .forEach((a) => renameArt(a.id, to))
  else if (kind === 'pet')
    pets()
      .filter(named)
      .forEach((p) => renamePet(p.id, to))
  else if (kind === 'look')
    /* ⚠️ out and in again, because the looks have no rename. Out first: with forty kept, a
       forty-first is refused. */
    readPresets()
      .filter(named)
      .forEach((p) => {
        deletePreset(p.id)
        /* ⚠️ and back again if it did not go in: savePreset answers with the list it wanted, and
           with the disk full to the last character that is not what is there */
        if (!savePreset(to, p.s).some((q) => q.name === to) || !presetsSaved())
          savePreset(p.name, p.s)
      })
  else
    library()
      .filter((i) => i.kind === kind && named(i))
      .forEach((i) => renameInLibrary(i.id, to))
  const now = localSlots()
  return now.has(slot(kind, to)) && !now.has(slot(kind, from))
}

/** the picture in a drawing or a minion, whatever either is called: as the Minions room compares them */
const picture = ({ kind, body }: Row): string | null => {
  const art = readDrawing(kind === 'pet' ? (body as { a?: unknown }).a : body)
  return art && JSON.stringify(packDrawing({ ...art, name: '' }))
}

/**
 * The drawing a minion was made from, or the minion made from a drawing: same name, same picture, or
 * the picture one of them was before it was changed.
 *
 * ⚠️ THE MINIONS ROOM FINDS ONE FROM THE OTHER BY THAT NAME. If only one of them had to step aside,
 * "Update from the drawing" on the account's minion would offer it a drawing of another creature.
 */
function otherHalf(one: Row, { who, box, seen }: Pick<Sender, 'who' | 'box' | 'seen'>): Row | null {
  if (one.kind !== 'art' && one.kind !== 'pet') return null
  const other = seen.get(slot(one.kind === 'art' ? 'pet' : 'art', one.name))
  if (!other) return null
  const drawn = picture(one)
  if (drawn !== null && picture(other) === drawn) return other
  /** was `was` the picture `is` has now, before it was changed */
  const once = (was: Row, is: Row) => {
    const art = readDrawing(is.kind === 'pet' ? (is.body as { a?: unknown }).a : is.body)
    if (!art) return false
    /* a minion never has the sketch layers, so its drawing's own go beside it, or neither has any */
    const guide = was.kind === 'art' ? readDrawing(was.body)?.guide : undefined
    const a = packForAccount({ ...art, guide })
    const body = was.kind === 'art' ? a : { a }
    return oursOf(who, box, slot(was.kind, was.name)).includes(printOf({ kind: was.kind, body }))
  }
  return once(one, other) || once(other, one) ? other : null
}

/** Who is sending, and what their side of it needs doing — the load's sync and the watcher differ. */
type Sender = {
  who: string
  box: Outbox
  /** what is here, kept level by takeDown and by what sendOwed itself changes */
  seen: Map<string, Row>
  /** is that account still the one signed in */
  still: () => boolean
  /** change the stores without it being taken down as something the person did */
  quietly: (change: () => void) => void
  /** ask no more about this until it changes or room is made */
  hold: (s: Send<Row>, why: string | null) => void
  /** something for the console, where the account's own sentence can be found */
  log: (what: string, outcome: Outcome, why: string) => void
}

type SentOwed = {
  sent: number
  failed: number
  /** a delete landed, which may be the room a refused add was waiting for */
  roomMade: boolean
  /** something is owed that was not when this began */
  more: boolean
}

/**
 * Give what is here another name, because the account has a different thing under this one.
 *
 * ⚠️ AND WHAT IT LEAVES BEHIND GOES WITH IT, when that came from here: the other half of the pair,
 * saved long ago under the name they shared. Left there it would come back on the next load beside the
 * new name. ⚠️ BUT NOT UNTIL THE NEW NAME HAS BEEN TAKEN (`after`): deleted first, a full library or a
 * closed tab left the account with neither.
 *
 * `stands` is whether the thing is still as it was when this was asked for. Answers with what happened,
 * or a reason to ask again later.
 */
async function stepAside(one: Row, by: Sender, stands: () => boolean): Promise<Renamed[] | string> {
  const { who, box, seen } = by
  /* ⚠️ a name nothing of either kind has, or a drawing would take one a minion of its own is using */
  const pair: Kind[] = ['art', 'pet']
  const kinds = pair.includes(one.kind) ? pair : [one.kind]
  const elsewhere = 'another tab has changed what is kept here since'
  if (leftBehind(one)) return elsewhere
  /** and its other half, unless that is another tab's to rename */
  const mate = () => {
    const r = otherHalf(one, by)
    return r && !leftBehind(r) ? r : null
  }
  const other = mate()
  const [names, beside] = await Promise.all([
    namesThere(kinds),
    other ? theirsNow(other.kind, other.name) : { row: undefined },
  ])
  if (!by.still() || !stands()) return []
  if (leftBehind(one)) return elsewhere
  if (!names || !beside) return 'the account did not say which names it has'

  /* ⚠️ looked for again, because the other half may have been changed while that was asked. It goes
     first, so that when one more would be too many it is the one that was on the account already */
  const half = other && mate()
  const moving = half ? [half, one] : [one]
  const here = localItems().filter((i) => kinds.includes(i.kind))
  /* and the map maker's, which the park lists by name beside the drawn ones */
  const maps = kinds === pair ? parkMaps() : []
  const to = freeName(
    one.name,
    [...names, ...[...here, ...maps].map((i) => i.name)],
    Math.min(...moving.map((m) => longest(m.kind))),
  )
  const said: Renamed[] = []
  for (const m of moving) {
    const { kind, name } = m
    const [was, now] = [slot(kind, name), slot(kind, to)]
    let done = false
    by.quietly(() => (done = renameHere(kind, name, to)))
    level(seen, [was, now])
    if (!done) return said.length ? said : 'it could not be given another name here'
    const copy = m === half ? beside.row : undefined
    const print = copy ? printOf(copy) : null
    if (print !== null && verdict(oursOf(who, box, was), print, printOf(m)) !== 'theirs')
      box.set(was, { op: 'drop', kind, name, ours: [print], after: now })
    else box.delete(was)
    /* what waited for this one to be there waits for it under its new name */
    for (const [k, o] of box) if (o.after === was) box.set(k, { ...o, after: now })
    box.set(now, { op: 'put', kind, name: to })
    noteKept(kind, name)
    /* ⚠️ a minion by itself, and a drawing of its old name still here: what Paint has open under that
       name is the drawing */
    const stays = kind === 'pet' && !half && seen.has(slot('art', name))
    said.push({ kind, from: name, to, ...(stays && { drawingStays: true }) })
  }
  return said
}

/**
 * Send what is owed, having read what it would go over.
 *
 * ⚠️ THE ACCOUNT'S COPY IS READ FIRST, EVERY TIME. A put replaces whatever has the name and a drop
 * deletes it, and the account does not say which it did. So for each one: nothing there, or
 * something that came from here, and it is sent; the same thing there already, and there is
 * nothing to do; anything else was made somewhere this browser has not seen, and stays. No answer
 * is not "nothing there" — it waits and is asked again, like any send that did not land.
 *
 * ⚠️ AND ONLY WHAT WAS OWED MAY GO OVER WHAT CAME FROM HERE: the last print written down. What is here
 * under the name can be another member's, who used this browser since, and it went over the first
 * one's on the first one's account. Or it is an older copy, back from another tab or from before the
 * disk was full. That takes another name too.
 *
 * ⚠️ WHAT WOULD HAVE GONE OVER IT TAKES ANOTHER NAME, HERE AND THERE. Asking which to keep needs
 * somebody in front of the right room, and this can run minutes after the save. Nothing is lost by
 * keeping both, and a name can be changed.
 *
 * ⚠️ THE ACCOUNT'S OWN IS NOT BROUGHT IN BESIDE IT. The next load does that, because its name is
 * free here now. Done at once, a look's name box in an open Visualiser, still saying "Rex", would save
 * over it, and by then it WOULD be this browser's to replace.
 *
 * ⚠️ BETWEEN THE READ AND THE SEND THERE IS A MOMENT, and another device can write in it. Only the
 * account can close that, by comparing as it writes (park_map_put_expecting does).
 */
async function sendOwed(send: Array<Send<Row>>, by: Sender): Promise<SentOwed> {
  const { who, box, still } = by
  const out: SentOwed = { sent: 0, failed: 0, roomMade: false, more: false }
  /**
   * ⚠️ THE ENTRY EACH SEND WAS BUILT FROM, taken now and not beside the send. This read the box
   * just before each send, which is after every earlier send in the pass has been awaited — and
   * a delete made during one of those awaits has already replaced the put with a drop. So the
   * old put went out anyway, the account answered "sent", and the check meant to spare a newer
   * entry compared the drop with itself and deleted it: the picture was on the account with
   * nothing owed against it, and the next load pulled the deleted thing back.
   *
   * ⚠️ `current` IS ASKED AFTER EVERY AWAIT. An answer about an entry that has since been replaced is
   * about a body, or an item, that is not here any more. The change that replaced it was recorded by
   * whoever is listening, and the watcher's next pass sends what is owed now.
   */
  const builtFrom = new Map(send.map((s) => [s.key, box.get(s.key)]))
  const current = (s: Send<Row>) => box.get(s.key) === builtFrom.get(s.key)
  /** the account has it as it is here, or has not got what was deleted: nothing more to do */
  const settled = (s: Send<Row>, kind: Kind, name: string, there: string | null) => {
    box.delete(s.key)
    keepLast(who, (all) => (there === null ? delete all[s.key] : (all[s.key] = there)))
    noteKept(kind, name)
    /* what was only waiting for this to be there, before it was taken away: see stepAside */
    if ([...box.values()].some((o) => o.after === s.key)) out.more = true
  }

  for (const s of send) {
    /* ⚠️ owed to THIS account: if somebody else signed in mid-pass, the rest waits for it */
    if (!still()) break
    if (!current(s)) continue
    const { kind, name } = s.op === 'drop' ? (s as { kind: Kind; name: string }) : s.item
    const missed = (why: string) => {
      out.failed++
      by.log(`${kind} "${name}"`, 'failed', why)
    }
    /* ⚠️ TOO BIG IS KNOWN WITHOUT ASKING (see SyncResult): held like a refusal, so it waits
       for the item to change, and said where the item is drawn. Nothing is sent. */
    if (s.op === 'put' && !fitsAccount(s.item.body)) {
      by.hold(s, null)
      noteNotKept(kind, name, 'too-big', who)
      continue
    }

    const answer = await theirsNow(kind, name)
    if (!still()) break
    if (!current(s)) continue
    if (!answer) {
      missed('the account did not say what it has')
      continue
    }
    const there = answer.row
    if (s.op === 'put' && kind === 'look') {
      /* ⚠️ the looks here are whatever is on the disk, and another tab may have changed this one since,
         which is its own to send. It was compared as it had been, and then renamed as it is */
      const now = by.seen.get(s.key)
      if (now) s.item = now
      else {
        box.delete(s.key)
        continue
      }
    }
    if (there && s.op === 'put' && merges(kind)) {
      /* ⚠️ BOTH COPIES ARE REAL, so there is nothing to step aside for: theirs is folded in here
         and what goes back holds the two. The whole of a park history used to be replaced by
         the one fight somebody won after a list that did not load. */
      if (printOf(there) !== printOf(s.item)) by.quietly(() => adoptLocally(there))
      level(by.seen, [s.key])
      if (mergeMissed()) {
        missed('there was no room here to bring the two together')
        continue
      }
      s.item = by.seen.get(s.key) ?? s.item
    }
    const mine = s.op === 'put' ? printOf(s.item) : null
    const theirs = there ? printOf(there) : null
    const ours = oursOf(who, box, s.key)
    const say = merges(kind)
      ? theirs === mine
        ? 'level'
        : 'send'
      : verdict(mine === null || mine === ours.at(-1) ? ours : [], theirs, mine)
    /* the same thing, and only the capitals in its name are not: prints leave names out */
    const respelt = mine !== null && there?.name.trim() !== name.trim()

    if (say === 'theirs' && s.op === 'put') {
      const said = await stepAside(s.item, by, () => current(s))
      /* ⚠️ at once, as the new name is on the disk already: a tab closed while the next thing was asked
         about left it there with nothing to say the account had not got it */
      keepOwed(who, box)
      if (typeof said === 'string') missed(said)
      else if (said.length) {
        /* and what Paint is holding, open or not, so keeping it again is an edit of the new name */
        const to = (name: string) => nowCalled(said, name)
        paintSession.rename(to)
        void drafts.edit('paint', (body) => renameDraft(body, to))
        noteRenamed(said, who)
        /* ⚠️ ONLY WHEN ONE MOVED. Asked again at once whether or not it had, a rename with nowhere
           to be written was asked about for ever, as fast as the account could answer */
        out.more = true
      }
      continue
    }
    if (say === 'theirs') {
      /* a delete of something else is not this browser's to make. That one is back here on the next
         load, so it is said. ⚠️ Not when the delete was this file's own: see stepAside */
      const tidying = box.get(s.key)!.after !== undefined
      settled(s, kind, name, null)
      if (!tidying) noteRenamed([{ kind, from: name, to: null }], who)
      continue
    }
    if (say === 'level' && !respelt) {
      /* gone already, which is what a delete whose answer was lost looks like: it made room then */
      if (s.op === 'drop') out.roomMade = true
      settled(s, kind, name, theirs)
      continue
    }
    const r = s.op === 'drop' ? await drop(kind, name) : await put(s.item)
    if (r.outcome === 'sent') {
      /* ⚠️ only the entry that was sent: one recorded while it was out is newer, and still owed */
      if (current(s)) settled(s, kind, name, mine)
      if (s.op === 'drop') out.roomMade = true
      else out.sent++
    } else if (r.outcome === 'refused') {
      /* ⚠️ a refusal landing after the picture was deleted used to leave "not on your account"
         about something in neither place */
      if (current(s)) {
        by.hold(s, r.why)
        if (s.op === 'put') noteNotKept(kind, name, whyNot(r.why), who)
      }
      by.log(`${kind} "${name}"`, 'refused', r.why)
    } else missed(r.why)
  }
  keepOwed(who, box)
  return out
}

/**
 * ⚠️ `refused` NAMES THE ITEMS, which is the half this used to drop. A count of failures tells
 * you something is wrong and not which thing.
 *
 * ⚠️ AND IT IS ONLY WHAT THE ACCOUNT SAID NO TO. It used to take every put that did not land,
 * so one load with no network listed a whole library as "the account would not take these".
 * A put that got no answer is counted in `failed` and is asked again; it was never refused.
 *
 * ⚠️ `tooBig` WAS NEVER SENT. An item over the ceiling got the same sentence on every sync for
 * ever, body and all — three pictures did, on every load, on the live site. The answer is known
 * before asking (kept.ts measures what the account measures), so it is not asked: the item
 * stays here, untouched, and library/notKept.ts is told so a room can say where it is.
 */
export type SyncResult = {
  pulled: number
  pushed: number
  failed: number
  refused: Array<{ kind: Kind; name: string; why: string }>
  tooBig: Array<{ kind: Kind; name: string }>
  /**
   * set when the list or the bodies did not come, or somebody signed out. What was owed as a delete may
   * have gone by then, and `seen` and `owed` still hold.
   */
  why?: string
  /**
   * What the watcher goes on from (watchLibrary `synced`): what is here, and what is owed.
   *
   * ⚠️ THE WATCHER LOOKED FOR ITSELF, AFTER ALL THIS, so whatever somebody saved while the page was
   * still syncing was already there and read as nothing new. A new thing waited for the next load,
   * and an edit was never sent at all.
   */
  seen: Map<string, Row>
  owed: Outbox
}

/**
 * Bring the two level, once.
 *
 * ⚠️ PULL BEFORE PUSH, so a fresh browser fills up before it offers anything — otherwise the
 * first sign-in on a new machine pushes an empty library's worth of nothing and then pulls, which
 * is the same result by a longer road but looks alarming in the logs.
 */
/**
 * ⚠️ AN INDEX FIRST, AND THEN ONLY THE BODIES THIS BROWSER IS MISSING. This used to call
 * `library_list`, which returns every row's whole body, on every page load — **2,187,984 bytes**
 * on the largest account — and then threw nearly all of it away. For five of the six kinds the
 * test is "do I already have a thing by this name", and the NAME answers that; the bodies were
 * being shipped to settle a question they are not needed for.
 *
 * Measured against the same account: the index is **6,285 bytes** and the one merged body is
 * **569**, so a returning browser moves about **6.8 kB instead of 2.19 MB**. Supabase meters
 * egress across the whole organisation and restricts the project rather than billing it when the
 * allowance goes, so this was the largest line on that meter by a wide margin.
 *
 * ⚠️ WHICH BODIES IS `bodiesWanted`, and it lives in kept.ts where a test can ask it. It has
 * the one exception in it that makes the rest safe: a merged kind is always fetched, because for
 * a park record both copies are real and "I have one of those" settles nothing.
 *
 * ⚠️ `uid` IS WHOSE OUTBOX TO SEND. What this browser still owes the account — a delete or an
 * edit that never landed — is sent here, so closing the tab does not lose it. It is owed to the
 * account that made it and is never sent for anybody else who signs in on this machine.
 *
 * ⚠️ AND `signedInAs` IS ASKED BEFORE EVERY SEND, whether that account is still the one signed in. The
 * rest of a slow first sync went to whoever signed in next, over their own things of those names. What
 * they change meanwhile is owed to them.
 */
export async function syncLibrary(
  uid: string,
  signedInAs: () => string | null = () => uid,
): Promise<SyncResult> {
  const still = () => signedInAs() === uid
  const seen = snapshot()
  const owed = owedTo(uid)
  const out: SyncResult = {
    pulled: 0,
    pushed: 0,
    failed: 0,
    refused: [],
    tooBig: [],
    seen,
    owed,
  }
  /* ⚠️ LISTENING FROM THE FIRST LINE, because all of this can take a minute on a bad connection */
  const stores = watchStores(seen, () => {
    const who = signedInAs()
    takeDown(seen, who ? { who, box: who === uid ? owed : owedTo(who) } : null)
  })
  try {
    await sync(uid, still, out, stores.quietly)
  } finally {
    stores.off()
    keepOwed(uid, owed)
  }
  return out
}

async function sync(
  uid: string,
  still: () => boolean,
  out: SyncResult,
  quietly: Sender['quietly'],
): Promise<void> {
  const supabase = getSupabaseClient()
  const { seen, owed } = out
  /* ⚠️ THE REASON TRAVELS. This returned `null`, and App.tsx did not look at the result at all,
     so a failing list was invisible from the room and from the console alike — the only trace was
     a bare 500 in the network tab with nothing saying what had not happened because of it. */
  const unread = (why = 'could not read the account library') => {
    out.why = why
  }
  /* ⚠️ AN ANSWER THAT IS NOT A LIST IS NOT AN EMPTY ONE. Read as empty, it was "the account has
     nothing", and everything here was sent over whatever it had */
  const listed = await supabase.rpc('library_index')
  if (listed.error || !Array.isArray(listed.data)) return unread(listed.error?.message)
  if (!still()) return unread('signed out before it had loaded')

  const sender: Sender = {
    who: uid,
    box: owed,
    seen,
    still,
    quietly,
    hold: (s, why) => {
      if (s.op === 'drop') return
      const { kind, name } = s.item
      if (why === null) out.tooBig.push({ kind, name })
      else {
        out.failed++
        out.refused.push({ kind, name, why })
      }
    },
    log: () => {},
  }

  /* the owed deletes first: a delete makes room, and the account refuses an add when it is full */
  const dropped = await sendOwed(
    owing(owed, seen).filter((s) => s.op === 'drop'),
    sender,
  )
  out.failed += dropped.failed

  const named = listed.data
    .map((v) => v as { kind?: unknown; name?: unknown })
    .filter((v): v is { kind: Kind; name: string } => isKind(v.kind) && typeof v.name === 'string')

  /* what is here already decides what is worth asking for */
  const want = bodiesWanted(named, new Set(seen.keys()), (k) => merges(k as Kind))

  let bodies: unknown[] = []
  if (want.length) {
    const got = await supabase.rpc('library_bodies', { p_slots: want })
    if (got.error || !Array.isArray(got.data)) return unread(got.error?.message)
    if (!still()) return unread('signed out before it had loaded')
    bodies = got.data
  }

  const remote: Row[] = bodies
    .map((v) => v as { kind?: unknown; name?: unknown; body?: unknown })
    .filter((v): v is Row => isKind(v.kind) && typeof v.name === 'string' && !!v.body)

  const came: string[] = []
  for (const r of remote) {
    const k = slot(r.kind, r.name)
    /* ⚠️ ASKED NOW AND NOT BEFORE THE BODIES WERE. They took a moment to come, and somebody may have
       saved a thing of that name while they did: theirs coming in on top of it was the new work
       gone.

       ⚠️ A merged kind is never skipped for being present. "I already have one" is the whole
       test for a song and is no answer at all for a record — theirs may be the quicker time. */
    if (!merges(r.kind) && seen.has(k)) continue
    /* ⚠️ DELETED HERE AND NOT YET GONE THERE. Pulling it back is the exact bug the outbox is for,
       whether it was deleted on an earlier visit or a moment ago, while this was being asked. Unless
       what it has is something else of that name, which was not deleted and does come in. */
    if (owed.get(k)?.op === 'drop' && oursOf(uid, owed, k).includes(printOf(r))) continue
    let took = false
    quietly(() => (took = adoptLocally(r)))
    if (took) out.pulled++
    else if (!merges(r.kind)) out.failed++
    /* a merged kind that changed nothing is neither a pull nor a failure — it was already level */
    came.push(k)
  }
  level(seen, came)
  const theirKeys = new Set(named.map((r) => slot(r.kind, r.name)))
  keepLast(uid, (all) => {
    for (const k of Object.keys(all)) if (!seen.has(k) && !theirKeys.has(k)) delete all[k]
    for (const k of came) delete all[k]
    /* ⚠️ ONLY WHERE NOTHING IS KNOWN YET, because this browser's may have been changed since the
       account had it. If it had, this is only a print that will match nothing */
    for (const [k, r] of seen)
      if (theirKeys.has(k) && !merges(r.kind) && !(k in all)) all[k] = printOf(r)
  })

  /**
   * ⚠️ THE PUSH HALF NEEDS THE NAMES, NOT THE BODIES, and that is why this is two sets. It
   * asks "does the account already have a thing in this slot" to decide whether to send ours —
   * which the index answers for everything, including rows whose bodies were never fetched. Using
   * `remote` for that would have asked the account about every item this browser already had: the
   * exact opposite of the saving.
   */
  const theirs = new Map(remote.map((r) => [slot(r.kind, r.name), r]))
  for (const [k, r] of seen) {
    const merged = merges(r.kind)
    /* an edit that never landed: the account has this NAME, and maybe an older body under it — or
       somebody else's thing */
    if (owed.has(k) && !merged) continue
    /* the merge has run, so ours is theirs-or-better; only send it if it is actually better —
       and not at all if the merge had nowhere to be written, or the half would replace the whole */
    const had = theirs.get(k)
    const same = merged && (mergeMissed() || (!!had && printOf(had) === printOf(r)))
    if (shouldPush({ theyHaveIt: theirKeys.has(k), merged, same }))
      owed.set(k, owed.get(k) ?? { op: 'put', kind: r.kind, name: r.name })
    /* already level, so nothing is owed for it any more */ else if (had && !mergeMissed())
      owed.delete(k)
  }

  /**
   * ⚠️ OWED LIKE ANYTHING ELSE, THOUGH THE ACCOUNT HAS JUST SAID IT HAS NO SUCH NAME. These went
   * straight out on the strength of that list, and there can be hundreds: by the last of them the
   * list was minutes old, and what another device had saved since was gone.
   */
  const r = await sendOwed(
    owing(owed, seen).filter((s) => s.op === 'put'),
    sender,
  )
  out.pushed += r.sent
  out.failed += r.failed
}

/**
 * Keep it level from here on.
 *
 * ⚠️ WATCHES THE STORES RATHER THAN WRAPPING THE SAVERS. saveToLibrary and saveArt are pure
 * storage and it matters that they stay that way — a network call inside them would make keeping
 * a take something that can fail, and "Keep" is a button that must not be able to. Subscribing
 * means a save is still a save, and the copy follows a moment later.
 *
 * ⚠️ A DELETE TRAVELS, because while this is running the difference between "gone from here" and
 * "never here" is known: it was in the previous snapshot. That is the same fact sync cannot
 * establish on a cold start, which is why sync never deletes and this does.
 *
 * ⚠️ AND IT IS NOT SENT UNTIL THE ACCOUNT SAYS SO. This moved its snapshot on whether or not a
 * put or a drop had landed, so a failed delete was never sent again — and the next load pulled
 * the item back — and a failed edit was never sent again either. A change is now written into
 * the outbox (outbox.ts) the moment it is seen and leaves only when the account confirms it, or
 * turns out to have something else under that name; until
 * then it is sent again after a bounded backoff, on the next change, when the network comes back,
 * and by the next load's sync.
 *
 * ⚠️ `signedInAs` IS ASKED ON EVERY PASS, because sign-out does not stop this. What is owed is
 * owed to the account that was signed in when the change happened, and while nobody is signed
 * in a change is nobody's to send — which is what happened before, minus the refused requests.
 *
 * ⚠️ `synced` IS HOW THE LOAD'S SYNC LEFT THINGS. `refused` waits here exactly as a refusal of the
 * watcher's own does: not asked again on every change, and asked again when a delete makes room.
 * `seen` and `owed` are what this goes on from, so a save made while the page was syncing is a
 * change like any other — and is sent straight away, because there may be no other.
 */
export function watchLibrary(
  signedInAs: () => string | null,
  synced?: { uid: string } & Pick<SyncResult, 'refused' | 'seen' | 'owed'>,
): () => void {
  const seen = synced?.seen ?? snapshot()
  let busy = false
  /* a change that arrived while a pass was out — it used to be dropped until the next one */
  let again = false
  let stopped = false
  let tries = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  /* this visit's copy of each account's outbox, so a disk that will not take it loses nothing
     the tab can still send */
  const boxes = new Map<string, Outbox>()
  if (synced) boxes.set(synced.uid, synced.owed)
  /* what each account refused this visit; asked again when it changes or room is made */
  const held = new Map<string, Set<string>>()
  if (synced?.refused.length)
    held.set(synced.uid, new Set(synced.refused.map((r) => slot(r.kind, r.name))))

  /** This account's outbox for the visit: ONE live map, so every pass and record share it. */
  const boxOf = (who: string): Outbox => {
    let box = boxes.get(who)
    if (!box) {
      box = owedTo(who)
      /* ⚠️ A LATER MEMBER'S IS READ LONG AFTER THIS TAB READ ITS STORES, and another tab may have written
         it. What it owes there and this tab does not hold is not this one's to send: Ann's Rex, still in
         this tab, went to Bo as the one he had drawn in the other */
      if (synced)
        for (const [k, o] of [...box]) {
          const here = seen.get(k)
          const same = here ? o.op === 'put' && printOf(here) === o.ours?.at(-1) : o.op === 'drop'
          if (!same) box.delete(k)
        }
      /* not this tab's doing, so nothing is crossed out on the disk */
      written.set(box, new Map(box))
      boxes.set(who, box)
    }
    return box
  }

  /** Take down what has changed (see takeDown). Returns who it is owed to. */
  const record = (): string | null => {
    const who = signedInAs()
    const touched = takeDown(seen, who ? { who, box: boxOf(who) } : null)
    if (!who) return null
    const refused = held.get(who) ?? new Set<string>()
    held.set(who, refused)
    for (const k of touched) refused.delete(k)
    return who
  }

  /** One look. True when something did not get an answer and is worth asking again soon. */
  const pass = async (): Promise<boolean> => {
    const who = record()
    if (!who) return false
    const box = boxOf(who)
    const refused = held.get(who)!

    const r = await sendOwed(owing(box, seen, refused), {
      who,
      box,
      seen,
      still: () => signedInAs() === who,
      quietly: stores.quietly,
      hold: (s) => refused.add(s.key),
      /* ⚠️ the watcher cannot show anything itself — it fires long after any button was pressed —
         so a refusal is said where the item is drawn (library/notKept.ts), and here */
      log: (what, outcome, why) => {
        if (outcome === 'refused') console.warn(`[library] ${what} was not kept: ${why}`)
        else if (tries === 0)
          console.warn(`[library] ${what} has not reached your account yet: ${why}`)
      },
    })
    if (r.more) again = true
    /* a delete that landed may be the room a refused add was waiting for */
    if (r.roomMade && refused.size) {
      refused.clear()
      again = true
    }
    return r.failed > 0
  }

  const settle = () => {
    if (stopped) return
    /* written down first, whatever happens next — see takeDown */
    record()
    if (busy) {
      again = true
      return
    }
    busy = true
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    void (async () => {
      let failed = false
      try {
        do {
          again = false
          failed = await pass()
        } while (again && !stopped)
      } catch {
        failed = true
      } finally {
        busy = false
      }
      if (stopped) return
      if (!failed) {
        tries = 0
        return
      }
      /* ⚠️ BOUNDED: when the schedule runs out, what is owed stays written down for the next
         change, the network coming back, or the next load — never dropped */
      const wait = retryDelay(tries)
      if (wait == null) return
      tries++
      timer = setTimeout(() => {
        timer = null
        settle()
      }, wait)
    })()
  }

  /* a person doing something, or the network coming back, starts the schedule again */
  const fresh = () => {
    tries = 0
    settle()
  }
  if (canListen()) window.addEventListener('online', fresh)

  const stores = watchStores(seen, fresh)
  if (synced) fresh()
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
    if (canListen()) window.removeEventListener('online', fresh)
    stores.off()
  }
}
