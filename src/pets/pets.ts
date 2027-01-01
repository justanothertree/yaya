import { bodyBytes, fitsAccount, keptAt } from '../library/kept'
import { freeName } from '../draw/shot'
import { packDrawing, packForAccount, readDrawing, type Drawing } from '../draw/strokes'
import { companion, setCompanion } from './companion'

/**
 * The pets you have, kept the way the gallery keeps pictures.
 *
 * ⚠️ A PET IS A DRAWING WITH A NAME. Not a drawing plus a rig, plus a sprite sheet, plus a state
 * file — one drawing, and everything else is read out of it (see rig.ts). That is what makes a
 * pet something you can make in four minutes in a room that already exists, and what stops this
 * module needing a format of its own that would then have to be versioned, validated, migrated
 * and kept in step with the picture it describes.
 *
 * ⚠️ RE-VALIDATED ON THE WAY OUT AS WELL AS IN, the same rule the gallery follows for the same
 * reason: localStorage is editable by anything on this origin, a pet ends up rendered on somebody
 * else's profile, and what a trusted path wrote is not necessarily what comes back.
 */

const KEY = 'pets_v1'
const MAX_PETS = 40
/** the longest name a minion keeps. ⚠️ Shorter than a picture's (60, strokes.ts), so a field asking
    for one has to say this: a longer name is cut here, and is then not the name that was typed. */
export const PET_NAME_MAX = 40

export type Pet = { id: string; name: string; at: number; art: Drawing }

/** the shape that travels — to the server, into a backup file, onto a profile block */
export type PackedPet = { n: string; a: ReturnType<typeof packDrawing> }

export const packPet = (p: Pet): PackedPet => ({ n: p.name, a: packDrawing(p.art) })

/**
 * The same minion as the ACCOUNT keeps it — see draw/dense.ts. ⚠️ Never for a profile block or a
 * backup file: those are read by browsers that may not know the account's form of a drawing.
 */
export const packPetForAccount = (p: Pet) => ({ n: p.name, a: packForAccount(p.art) })

/** A pet from anywhere, or null. Never throws, never trusts. */
export function readPet(v: unknown): { name: string; art: Drawing } | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const art = readDrawing(o.a ?? o.art)
  if (!art || !art.strokes.length) return null
  const raw = typeof o.n === 'string' ? o.n : typeof o.name === 'string' ? o.name : ''
  const name = raw.trim().slice(0, PET_NAME_MAX) || art.name || 'Minion'
  return { name, art }
}

let cache: Pet[] | null = null
const listeners = new Set<() => void>()

export function subscribePets(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function pets(): Pet[] {
  if (cache) return cache
  let raw: unknown
  try {
    raw = JSON.parse(localStorage.getItem(KEY) || '[]')
  } catch {
    raw = []
  }
  const out: Pet[] = []
  if (Array.isArray(raw)) {
    for (const v of raw.slice(0, MAX_PETS)) {
      if (!v || typeof v !== 'object') continue
      const o = v as Record<string, unknown>
      const pet = readPet(o)
      if (!pet) continue
      out.push({
        id: typeof o.id === 'string' ? o.id.slice(0, 40) : String(Math.random()),
        name: pet.name,
        at: typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : 0,
        art: pet.art,
      })
    }
  }
  out.sort((a, b) => b.at - a.at)
  cache = out
  return out
}

const disk = keptAt(KEY)

/** Did the last minion reach this browser's storage, or only this visit's memory? — see keptAt */
export const petsSaved = (): boolean => disk.landed()

function write(items: Pet[]) {
  /* ⚠️ no slice — see savePet for why a cache that makes room is a cache that deletes */
  cache = items
  disk.put(JSON.stringify(cache.map((p) => ({ id: p.id, at: p.at, ...packPet(p) }))))
  listeners.forEach((l) => l())
}

/**
 * ⚠️ BY NAME, like every other store here. Keeping two pets called Bingo is not a thing anybody
 * wants, and it is the rule the library sync depends on — its slots are keyed on a lowercased
 * name, so a store that allowed duplicates would produce a pet that vanished on the next sync.
 */
/**
 * No room for another one.
 *
 * ⚠️ SO THE ROOM CAN SAY WHICH, rather than guessing why null came back. A refusal now
 * means either "there was nothing worth keeping" or "this is full", and those want two
 * different things done about them. The rule stays here, where the cap is, so the room cannot
 * hold a second copy of it that is free to disagree.
 */
export const petsFull = (): boolean => pets().length >= MAX_PETS

/** How big this minion would be on the account — the same packing that is sent. */
export const petBytes = (p: Pet): number => bodyBytes(packPetForAccount(p))

/**
 * Why the last keep did not happen, or null when it did — the same shape the gallery uses.
 *
 * ⚠️ BECAUSE A REFUSAL NOW MEANS THREE THINGS. The room answered all of them with "is
 * there anything on the page?", which is true of one.
 */
let trouble: 'empty' | 'too-big' | 'full' | null = null

/** Which wall the last savePet hit, or null — see savePet. */
export const petsTrouble = () => trouble

export function savePet(name: string, art: Drawing): Pet | null {
  const clean = readPet({ n: name, a: packDrawing(art) })
  if (!clean) {
    trouble = 'empty'
    return null
  }
  const item: Pet = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: clean.name,
    at: Date.now(),
    art: clean.art,
  }
  /**
   * ⚠️ BIGGER THAN THE ACCOUNT WILL TAKE IS A KEEP THAT ONLY HALF-HAPPENS. member_library
   * refuses a body over 128KB and cloud.ts discards that error by design — a refusal there is
   * not a crash — so without this the minion sits in the browser, reports success, and is
   * simply absent from the account. This store had no per-item ceiling at all.
   */
  if (!fitsAccount(packPetForAccount(item))) {
    trouble = 'too-big'
    return null
  }
  const rest = pets().filter((p) => p.name.toLowerCase() !== clean.name.toLowerCase())
  /**
   * ⚠️ REFUSED RATHER THAN MADE ROOM FOR, AND THAT IS A DATA-LOSS FIX. `write` used to
   * `slice` the list to the cap, so saving one past it dropped the oldest without a word — and
   * this store is synced. watchLibrary compares localRows() against the previous snapshot and
   * sends `library_drop` for anything that has gone, because while it is running "gone from here"
   * can only mean somebody deleted it. An eviction looks exactly like a deletion, so the cache
   * making room reached the account and took the real copy with it.
   */
  if (rest.length >= MAX_PETS) {
    trouble = 'full'
    return null
  }
  trouble = null
  write([item, ...rest])
  return item
}

/**
 * Call a minion something else.
 *
 * ⚠️ NEVER A NAME ANOTHER ONE HERE HAS. Two called Rex are one row on the account, so only one of
 * them was ever kept there, and which one changed with every edit. "Rex" beside a Rex is "Rex 2".
 *
 * ⚠️ AND THE ONE IN THE CORNER IS FOUND BY NAME, so it is told, or another takes its place there.
 *
 * ⚠️ THE DRAWING INSIDE IT IS LEFT AS IT IS, the very same object, because the park joins again when that
 * changes and a boss somebody had called would go.
 */
export function renamePet(id: string, name: string) {
  const was = pets().find((p) => p.id === id)
  if (!was || !name.trim()) return
  const others = pets().filter((p) => p.id !== id)
  const to = freeName(
    name.trim(),
    others.map((p) => p.name),
    PET_NAME_MAX,
  )
  const now = { ...was, name: to, at: Date.now() }
  write(pets().map((p) => (p.id === id ? now : p)))
  if (companion().name === was.name) setCompanion({ name: to })
}

export function removePet(id: string) {
  write(pets().filter((p) => p.id !== id))
}
