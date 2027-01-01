import { packSong, readSong } from '../audio/songFile'
import { packForAccount, readDrawing } from '../draw/strokes'
import { readPet } from '../pets/pets'

/**
 * A short name for what is IN a thing, so two copies can be asked whether they are the same one.
 *
 * ⚠️ READ AND PACKED FIRST, ON BOTH SIDES. The same picture is not the same text: the account's
 * jsonb puts keys in its own order, a row from before Dec 2026 is written another way altogether
 * (draw/dense.ts), and a field left out and one at its default are one thing. Compared as text, a
 * member's own picture would look like somebody else's, and every edit would make a second copy.
 *
 * Reading rounds, so what has been to the account and back is not letter for letter what was sent;
 * read and packed once more, both are the same text.
 *
 * ⚠️ THE NAME IS NOT IN IT. This is asked about two things under one name, and "Rex" and "rex" are
 * one name to the account.
 */
export function printOf({ kind, body }: { kind: string; body: unknown }): string {
  const read = bare(kind, body)
  /* ⚠️ what cannot be read is still something, and something this browser did not make */
  return read === null ? `?${hash(sorted(body))}` : hash(sorted(read))
}

function bare(kind: string, body: unknown): unknown {
  if (kind === 'art') {
    const art = readDrawing(body)
    return art && packForAccount({ ...art, name: '' })
  }
  if (kind === 'pet') {
    const pet = readPet(body)
    return pet && { a: packForAccount({ ...pet.art, name: '' }) }
  }
  if (kind === 'song' || kind === 'loop') {
    /* twice, because a note under the shortest there is goes at the second reading and not the first */
    const once = readSong(body)
    const song = once && readSong(packSong(once))
    return song && packSong({ ...song, name: '' })
  }
  return body
}

const sorted = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  ) ?? ''

/** The length and 53 bits (cyrb53): enough to tell apart a handful of copies under one name. */
function hash(s: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${s.length.toString(36)}-${((b >>> 0) & 0x1fffff).toString(36)}-${(a >>> 0).toString(36)}`
}
