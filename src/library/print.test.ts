import { describe, expect, it } from 'vitest'
import { packSong, readSong } from '../audio/songFile'
import { packForAccount, packKept, readDrawing, type Drawing } from '../draw/strokes'
import { packPetForAccount, readPet, type Pet } from '../pets/pets'
import { printOf } from './print'

/**
 * One thing is one print however it is written, and two things are two.
 *
 * ⚠️ BOTH WAYS OF BEING WRONG COST SOMEBODY. A print that moves when a picture has only been to the
 * account and back makes their own picture look like somebody else's, and every edit is a second copy.
 * A print that is the same for two pictures is the replacing this exists to stop.
 *
 * Asked of invented things rather than of a few kind ones: every number here is one a person could
 * make by hand, and few of them are ones that survive rounding untouched.
 */

/** mulberry32: the same things every run, so a failure here is one that can be looked at */
function numbers(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const upTo = (n: number) => Math.floor(next() * n)
  return {
    next,
    upTo,
    one: <T>(of: readonly T[]): T => of[upTo(of.length)],
    maybe: () => next() < 0.5,
  }
}

/** the account's jsonb: shorter keys first, then by letter */
const jsonb = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(jsonb)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
            .map(([k, x]) => [k, jsonb(x)]),
        )
      : v
const stored = (v: unknown) => jsonb(JSON.parse(JSON.stringify(v)))

function anyDrawing(seed: number): Drawing {
  const r = numbers(seed)
  const layers = r.maybe() ? ['body', 'wing', 'tail'].slice(0, 1 + r.upTo(3)) : undefined
  const frames = r.maybe() ? 1 + r.upTo(4) : 0
  const colour = () => r.one(['#4a7c3f', '#FA0012', '#ffffff', '#010203'])
  return {
    v: 1,
    name: r.one(['Rex', 'rex ', 'Untitled', '']),
    ratio: r.one([1, 1.5, 0.4 + r.next() * 2]),
    bg: r.maybe() ? colour() : null,
    layers,
    fps: frames ? r.one([undefined, 8, 1 + r.upTo(24)]) : undefined,
    holds: frames > 1 && r.maybe() ? { [r.upTo(frames)]: 2 + r.upTo(4) } : undefined,
    hits: layers && r.maybe() ? { body: 'slash' } : undefined,
    acts: layers && r.maybe() ? { body: 'swing' } : undefined,
    strokes: Array.from({ length: 1 + r.upTo(9) }, () => ({
      t: r.one(['brush', 'eraser', 'neon', 'marker'] as const),
      c: colour(),
      a: r.next(),
      w: 0.001 + r.next() * 0.2,
      p: Array.from({ length: 2 * (1 + r.upTo(12)) }, () => r.next() * 1.2 - 0.1),
      ...(r.maybe() ? { k: r.upTo(12) } : {}),
      ...(r.maybe() ? { e: r.upTo(6) } : {}),
      ...(layers && r.maybe() ? { l: r.upTo(layers.length) } : {}),
      ...(frames ? { f: r.upTo(frames) } : {}),
    })),
  } as Drawing
}

function anySong(seed: number): unknown {
  const r = numbers(seed)
  return {
    v: 1,
    name: r.one(['Tune', 'tune']),
    bpm: 40 + r.next() * 200,
    bars: 1 + r.upTo(32),
    layers: Array.from({ length: 1 + r.upTo(4) }, () => {
      const len = 0.5 + r.next() * 16
      return {
        instrument: r.one(['keys', 'bass', 'no such thing']),
        events: Array.from({ length: 1 + r.upTo(20) }, () => {
          const midi = 30 + r.upTo(60)
          const t = r.next() * len * 0.8
          return [
            { t, midi, on: true },
            { t: t + (r.next() * (len - t)) / 2, midi, on: false },
          ]
        }).flat(),
        len,
        fx: r.maybe() ? { echo: r.next(), space: r.next(), glide: r.next() } : {},
        muted: r.maybe(),
        ...(r.maybe() ? { gain: r.next() * 2 } : {}),
        ...(r.maybe() ? { play: [true, false, true] } : {}),
        ...(r.maybe() ? { plan: [0, null, 1] } : {}),
        ...(r.maybe() ? { kind: 'chords:four' } : {}),
        ...(r.maybe() ? { lyrics: ['la la', '', 'la'], wordsGain: r.next() * 2 } : {}),
      }
    }),
  }
}

const pet = (name: string, art: Drawing): Pet => ({ id: 'x', name, at: 5, art })
const SEEDS = Array.from({ length: 400 }, (_, i) => i + 1)

describe('one thing, however it is written', () => {
  it('a drawing: as it is here, as the account has it, and as the account had it before Dec 2026', () => {
    for (const seed of SEEDS) {
      const art = anyDrawing(seed)
      const sent = packForAccount(art)
      const was = printOf({ kind: 'art', body: sent })
      const back = readDrawing(stored(sent))!
      expect(printOf({ kind: 'art', body: stored(sent) }), `${seed}: stored`).toBe(was)
      expect(printOf({ kind: 'art', body: stored(packKept(art)) }), `${seed}: older`).toBe(was)
      expect(printOf({ kind: 'art', body: packForAccount(back) }), `${seed}: back again`).toBe(was)
    }
  })

  it('a minion, whatever its drawing is called inside it', () => {
    for (const seed of SEEDS) {
      const sent = packPetForAccount(pet('Rex', anyDrawing(seed)))
      const was = printOf({ kind: 'pet', body: sent })
      const back = readPet(stored(sent))!
      expect(printOf({ kind: 'pet', body: stored(sent) }), `${seed}: stored`).toBe(was)
      expect(
        printOf({
          kind: 'pet',
          body: packPetForAccount(pet('rex 2', { ...back.art, name: 'a duck' })),
        }),
        `${seed}: back again`,
      ).toBe(was)
    }
  })

  it('a song', () => {
    for (const seed of SEEDS) {
      const song = readSong(anySong(seed))!
      const sent = packSong(song)
      const was = printOf({ kind: 'song', body: sent })
      expect(printOf({ kind: 'song', body: stored(sent) }), `${seed}: stored`).toBe(was)
      const back = readSong(stored(sent))!
      expect(printOf({ kind: 'song', body: packSong(back) }), `${seed}: back again`).toBe(was)
    }
  })

  /* the note struck again 30.8 ms later is packed as 31, read as 30, and dropped the time after that */
  it('a song with a note as short as a note can be, before and after it has been to the account', () => {
    const at = [2.8756, 2.9064, 4]
    const events = at.flatMap((t, i) => [
      { t, midi: 60, on: true },
      { t: at[i + 1] ?? 5, midi: 60, on: false },
    ])
    const tune = readSong(anySong(1))!
    const layer = { instrument: tune.layers[0].instrument, events, len: 8, fx: {}, muted: false }
    const kept = packSong({ ...tune, layers: [layer] } as typeof tune)
    const back = packSong(readSong(kept)!)
    expect(printOf({ kind: 'song', body: back })).toBe(printOf({ kind: 'song', body: kept }))
  })

  it('a look, whatever order its settings are in', () => {
    const s = { warm: 3, shape: 'bars', nested: { b: 1, a: [1, { z: 1, y: 2 }] } }
    expect(printOf({ kind: 'look', body: stored(s) })).toBe(printOf({ kind: 'look', body: s }))
  })
})

describe('two things', () => {
  it('are two prints, among hundreds', () => {
    const arts = SEEDS.map((n) => packForAccount(readDrawing(packKept(anyDrawing(n)))!))
    const songs = SEEDS.map((n) => packSong(readSong(anySong(n))!))
    expect(new Set(arts.map((body) => printOf({ kind: 'art', body }))).size).toBe(SEEDS.length)
    expect(new Set(songs.map((body) => printOf({ kind: 'song', body }))).size).toBe(SEEDS.length)
  })

  it('are two when one point, one note or one setting is different', () => {
    const art = readDrawing(packKept(anyDrawing(7)))!
    const moved = structuredClone(art)
    moved.strokes[0].p[1] += 0.01
    const of = (d: Drawing) => printOf({ kind: 'art', body: packForAccount(d) })
    expect(of(moved)).not.toBe(of(art))

    const song = readSong(anySong(7))!
    const played = structuredClone(song)
    played.layers[0].events[0].midi++
    expect(printOf({ kind: 'song', body: packSong(played) })).not.toBe(
      printOf({ kind: 'song', body: packSong(song) }),
    )
    expect(printOf({ kind: 'look', body: { warm: 1 } })).not.toBe(
      printOf({ kind: 'look', body: { warm: 2 } }),
    )
  })

  it('are two when neither can be read, and are not the same as nothing', () => {
    const later = (n: number) => printOf({ kind: 'art', body: { v: 99, n } })
    expect(later(1)).not.toBe(later(2))
    expect(later(1)).toBe(printOf({ kind: 'art', body: { n: 1, v: 99 } }))
    for (const kind of ['art', 'pet', 'song', 'look'])
      expect(printOf({ kind, body: null }), kind).toBeTruthy()
  })
})
