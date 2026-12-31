import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { Song } from '../audio/songFile'

/**
 * Nothing on the account is replaced or deleted by a browser that has not read it.
 *
 * ⚠️ WHAT HAPPENED. `library_put` writes over whatever holds the name and does not say that it did.
 * A member's list failed to load, they saved a minion called Rex, and the Rex on their account was
 * gone. The list failing is only the loudest way to get there: one body that would not come in, a
 * send still owed from an earlier visit, a thing made on the phone since this tab opened, and a
 * second member signing in on the same tab all ended the same way.
 *
 * ⚠️ SO THE ACCOUNT HERE HOLDS BODIES AND NOT NAMES, and every question is asked of it at the end:
 * is what was there still there. It answers the way the real one does: a list, empty when there is
 * nothing; whatever the capitals; and with the keys in jsonb's order, which is not this browser's.
 */

type Row = { kind: string; name: string; body: unknown }
type Reply = { data: unknown; error: unknown }
type Args = Record<string, unknown>

/** shorter keys first, then by letter — how Postgres stores an object, whatever it was sent */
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

const net = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  account: null as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Reply },
  /** an answer that is not the account's: no network, a refusal, or one the test gives by hand */
  instead: ((): undefined => undefined) as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<unknown> | unknown,
}))

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: Args = {}) => {
      net.calls.push({ fn, args: JSON.parse(JSON.stringify(args)) as Args })
      return (await net.instead(fn, args)) ?? net.account.rpc(fn, args)
    },
  }),
}))

/** the unsaved picture Paint keeps on this device */
const draftRows = vi.hoisted(() => new Map<string, unknown>())
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

const offline: Reply = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } }
const said = (message: string): Reply => ({ data: null, error: { message, code: 'P0001' } })
const full = said('your library is full — delete something first')

function accountOf(...rows: Row[]) {
  const key = (kind: unknown, name: unknown) => `${kind}:${String(name).trim().toLowerCase()}`
  const has = new Map<string, Row>()
  const put = (r: Row) =>
    has.set(key(r.kind, r.name), { ...r, body: jsonb(JSON.parse(JSON.stringify(r.body))) })
  rows.forEach(put)
  return {
    put,
    names: (kind: string) =>
      [...has.values()]
        .filter((r) => r.kind === kind)
        .map((r) => r.name)
        .sort(),
    body: (kind: string, name: string) => has.get(key(kind, name))?.body,
    rpc(fn: string, args: Args): Reply {
      if (fn === 'library_put')
        put({ kind: String(args.p_kind), name: String(args.p_name).trim(), body: args.p_body })
      else if (fn === 'library_drop') has.delete(key(args.p_kind, args.p_name))
      else if (fn === 'library_index')
        return { data: [...has.values()].map(({ kind, name }) => ({ kind, name })), error: null }
      else if (fn === 'library_bodies')
        return {
          data: (args.p_slots as Row[]).flatMap((s) => has.get(key(s.kind, s.name)) ?? []),
          error: null,
        }
      else throw new Error(`no such function: ${fn}`)
      return { data: null, error: null }
    },
  }
}

const store = new Map<string, string>()
const fakeStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size
  },
}

/** `shade` is what makes one thing of a name a different thing from another of the same name */
const drawing = (name: string, shade: number): Drawing => ({
  v: 1,
  name,
  ratio: 1.25,
  bg: '#102030',
  layers: ['body', 'wing'],
  fps: 6,
  holds: { 1: 3 },
  strokes: [
    { t: 'brush', c: '#4a7c3f', a: 0.5, w: 0.03, p: [0.3, 0.3, 0.7, 0.7], k: 2, l: 1, f: 0 },
    { t: 'brush', c: '#7c3f4a', a: 1, w: 0.02, p: [0.1, shade / 100, 0.4, 0.4], e: 1, l: 0, f: 1 },
  ],
})

const song = (name: string, shade: number): Song =>
  ({
    v: 1,
    name,
    bpm: 80 + shade,
    bars: 4,
    layers: [
      {
        instrument: 'keys',
        events: [
          { t: 0, midi: 60, on: true, vel: 1 },
          { t: 0.5, midi: 60, on: false, vel: 0 },
        ],
        len: 2,
        fx: {},
        muted: false,
        gain: 1.4,
      },
    ],
  }) as unknown as Song

/** A page load: fresh modules over whatever this browser's storage already holds. */
async function load() {
  vi.resetModules()
  const cloud = await import('./cloud')
  const off = await import('./notKept')
  const moved = await import('./renamed')
  const songs = await import('../audio/library')
  const songFile = await import('../audio/songFile')
  const looks = await import('../audio/vizPresets')
  const gallery = await import('../draw/gallery')
  const strokes = await import('../draw/strokes')
  const pets = await import('../pets/pets')
  const records = await import('../park/records')
  /* one way of asking for each kind, by the calls the rooms make */
  const ofSong = (kind: 'song' | 'loop') => ({
    save: (n: string, shade: number) => void songs.saveToLibrary(kind, song(n, shade)),
    names: () =>
      songs
        .library()
        .filter((i) => i.kind === kind)
        .map((i) => i.name),
    remove: (n: string) =>
      songs
        .library()
        .filter((i) => i.kind === kind && i.name === n)
        .forEach((i) => songs.removeFromLibrary(i.id)),
    body: (n: string, shade: number): unknown =>
      songFile.packSong(songFile.readSong(song(n, shade))!),
  })
  const kinds = {
    song: ofSong('song'),
    loop: ofSong('loop'),
    art: {
      save: (n: string, shade: number) => void gallery.saveArt(drawing(n, shade)),
      names: () => gallery.gallery().map((a) => a.name),
      remove: (n: string) =>
        gallery
          .gallery()
          .filter((a) => a.name === n)
          .forEach((a) => gallery.removeArt(a.id)),
      body: (n: string, shade: number): unknown => strokes.packForAccount(drawing(n, shade)),
    },
    pet: {
      save: (n: string, shade: number) => void pets.savePet(n, drawing(n, shade)),
      names: () => pets.pets().map((p) => p.name),
      remove: (n: string) =>
        pets
          .pets()
          .filter((p) => p.name === n)
          .forEach((p) => pets.removePet(p.id)),
      body: (n: string, shade: number): unknown => ({
        n,
        a: strokes.packForAccount(drawing(n, shade)),
      }),
    },
    look: {
      save: (n: string, shade: number) => void looks.savePreset(n, { warm: shade, shape: 'bars' }),
      names: () => looks.readPresets().map((p) => p.name),
      remove: (n: string) =>
        looks
          .readPresets()
          .filter((p) => p.name === n)
          .forEach((p) => looks.deletePreset(p.id)),
      body: (_: string, shade: number): unknown => ({ warm: shade, shape: 'bars' }),
    },
  }
  /** what App does: the sync, and then the watcher, whatever the sync said */
  const visit = async (who: () => string | null = () => 'u1') => {
    const uid = who()!
    const sync = await cloud.syncLibrary(uid, who)
    const stop = cloud.watchLibrary(who, { uid, ...sync })
    await drain()
    return { sync, stop }
  }
  return { cloud, off, moved, songs, looks, gallery, strokes, pets, records, kinds, visit }
}

const KINDS = ['song', 'loop', 'art', 'pet', 'look'] as const

const drain = async () => {
  for (let i = 0; i < 300; i++) await Promise.resolve()
}
const calls = (fn: string) => net.calls.filter((c) => c.fn === fn)
const failing =
  (...fns: string[]) =>
  (fn: string) =>
    fns.includes(fn) ? offline : undefined
const working = () => undefined

let account = accountOf()
const holds = (...rows: Row[]) => {
  account = accountOf(...rows)
  net.account = account
  return account
}

/** a send that lands, and whose answer never comes back */
const lands = (fn: string, args: Args) => {
  if (fn !== 'library_put') return undefined
  account.rpc(fn, args)
  return offline
}
/** hold back the answer to the first `fn`, until the test lets it go */
const holdBack = (fn: string) => {
  let letGo!: () => void
  const wait = new Promise<void>((r) => (letGo = r))
  let first = true
  net.instead = async (asked) => {
    if (asked !== fn || !first) return undefined
    first = false
    return void (await wait)
  }
  return letGo
}
/** a minion keeps the drawing it was made from as it was, name and all, when it is renamed */
const renamed = (kind: string, body: unknown, n: string) =>
  jsonb(kind === 'pet' ? { ...(body as object), n } : body)

beforeEach(() => {
  store.clear()
  draftRows.clear()
  vi.stubGlobal('localStorage', fakeStorage)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  net.calls.length = 0
  net.instead = working
  holds()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the account was not read, and something of the same name is saved', () => {
  for (const kind of KINDS)
    for (const [what, fails] of [
      ['the list did not load', ['library_index']],
      ['the list loaded and the things in it did not', ['library_bodies']],
    ] as const)
      it(`${kind}, ${what}: the account keeps its own, and the new one goes in beside it`, async () => {
        const page = await load()
        const it = page.kinds[kind]
        const theirs = it.body('Rex', 11)
        holds({ kind, name: 'Rex', body: theirs })
        net.instead = failing(...fails)
        const { sync, stop } = await page.visit()
        expect(sync.why).toBeTruthy()

        net.instead = working
        it.save('rex', 22)
        await drain()

        expect(account.body(kind, 'Rex')).toEqual(jsonb(theirs))
        expect(account.names(kind)).toEqual(['Rex', 'rex 2'])
        const now = kind === 'pet' ? it.body('rex', 22) : it.body('rex 2', 22)
        expect(account.body(kind, 'rex 2')).toEqual(renamed(kind, now, 'rex 2'))
        expect(it.names()).toEqual(['rex 2'])
        expect(calls('library_drop')).toEqual([])
        expect(page.moved.renamed()).toEqual([{ kind, from: 'rex', to: 'rex 2' }])
        stop()

        /* and the next load, which can read, has both here */
        const next = await load()
        const again = await next.visit()
        expect(next.kinds[kind].names().sort()).toEqual(['Rex', 'rex 2'])
        expect(account.names(kind)).toEqual(['Rex', 'rex 2'])
        expect(account.body(kind, 'Rex')).toEqual(jsonb(theirs))
        again.stop()
      })

  it('an answer that is not a list is not a list of nothing', async () => {
    const page = await load()
    const theirs = page.kinds.pet.body('Rex', 11)
    holds({ kind: 'pet', name: 'Rex', body: theirs })
    page.kinds.pet.save('Rex', 22)
    net.instead = (fn) => (fn === 'library_index' ? { data: null, error: null } : undefined)
    const { sync, stop } = await page.visit()
    expect(sync.why).toBeTruthy()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    stop()
  })

  it('one body that could not be read is not one that is not there', async () => {
    const page = await load()
    const junk = { v: 99, from: 'a later version of the site' }
    holds({ kind: 'pet', name: 'Rex', body: junk })
    const { sync, stop } = await page.visit()
    expect(sync.failed).toBe(1)
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(junk))
    expect(account.names('pet')).toEqual(['Rex', 'Rex 2'])
    stop()
  })

  it('nor is one there was no room here for', async () => {
    const page = await load()
    for (let i = 0; i < 40; i++) page.kinds.look.save(`look ${i}`, i)
    const theirs = page.kinds.look.body('Rex', 11)
    holds({ kind: 'look', name: 'Rex', body: theirs })
    const { sync, stop } = await page.visit()
    expect(page.kinds.look.names()).not.toContain('Rex')
    expect([sync.pulled, sync.failed]).toEqual([0, 1])
    page.kinds.look.remove('look 7')
    page.kinds.look.save('Rex', 22)
    await drain()
    expect(account.body('look', 'Rex')).toEqual(jsonb(theirs))
    expect(page.kinds.look.names()).toHaveLength(40)
    expect(page.kinds.look.names()).toContain('Rex 2')
    stop()
  })

  it('saved again under the old name afterwards, it steps aside again', async () => {
    const page = await load()
    const theirs = page.kinds.art.body('Rex', 11)
    holds({ kind: 'art', name: 'Rex', body: theirs })
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    for (const shade of [22, 33]) {
      page.kinds.art.save('Rex', shade)
      await drain()
    }
    expect(account.body('art', 'Rex')).toEqual(jsonb(theirs))
    expect(account.names('art')).toEqual(['Rex', 'Rex 2', 'Rex 3'])
    stop()
  })

  it('takes a name that is free on the account too, and one the store will keep whole', async () => {
    const page = await load()
    const long = 'n'.repeat(40)
    holds(
      { kind: 'pet', name: 'Rex', body: page.kinds.pet.body('Rex', 11) },
      { kind: 'pet', name: 'REX 2', body: page.kinds.pet.body('Rex 2', 12) },
      { kind: 'pet', name: long, body: page.kinds.pet.body(long, 13) },
    )
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    page.kinds.pet.save('Rex', 22)
    page.kinds.pet.save(long, 23)
    await drain()
    expect(account.names('pet')).toEqual(
      ['REX 2', 'Rex', 'Rex 3', long, `${'n'.repeat(38)} 2`].sort(),
    )
    expect(account.body('pet', long)).toEqual(jsonb(page.kinds.pet.body(long, 13)))
    stop()
  })

  it('a minion and its drawing move together, though only one of the names was taken', async () => {
    const page = await load()
    const theirs = page.kinds.pet.body('Rex', 11)
    holds({ kind: 'pet', name: 'Rex', body: theirs })
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    /* what Save minion does */
    page.kinds.art.save('Rex', 22)
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect(account.names('art')).toEqual(['Rex 2'])
    expect(account.names('pet')).toEqual(['Rex', 'Rex 2'])
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    expect(page.moved.renamedLines(page.moved.renamed())).toHaveLength(1)
    stop()
  })

  describe('and only one of the two is being sent', () => {
    /** what "Adopt a drawing" and Save minion do, one a good while after the other */
    const halves = async (first: 'art' | 'pet', shade: number) => {
      const second = first === 'art' ? 'pet' : 'art'
      const page = await load()
      const { stop } = await page.visit()
      page.kinds[first].save('Rex', 22)
      await drain()
      expect(account.names(first)).toEqual(['Rex'])
      const theirs = page.kinds[second].body('Rex', 11)
      account.put({ kind: second, name: 'Rex', body: theirs })
      page.kinds[second].save('Rex', shade)
      await drain()
      expect(account.body(second, 'Rex')).toEqual(jsonb(theirs))
      expect(account.names(second)).toEqual(['Rex', 'Rex 2'])
      stop()
      return { page, second }
    }

    for (const first of ['art', 'pet'] as const)
      it(`the ${first} it goes with is already on the account, and takes the name as well`, async () => {
        const { page } = await halves(first, 22)
        expect(page.kinds[first].names()).toEqual(['Rex 2'])
        expect(account.names(first)).toEqual(['Rex 2'])
        expect(page.moved.renamedLines(page.moved.renamed())).toEqual([
          'Your account already has a different “Rex”, so the minion and drawing you saved here are now “Rex 2”.',
        ])
      })

    it('but not one that only has the same name', async () => {
      const { page } = await halves('art', 33)
      expect(page.kinds.art.names()).toEqual(['Rex'])
      expect(account.names('art')).toEqual(['Rex'])
    })

    it('nor is the account’s copy of it taken away, if that has been changed since', async () => {
      const page = await load()
      const { stop } = await page.visit()
      page.kinds.art.save('Rex', 22)
      await drain()
      const newer = page.kinds.art.body('Rex', 44)
      account.put({ kind: 'art', name: 'Rex', body: newer })
      account.put({ kind: 'pet', name: 'Rex', body: page.kinds.pet.body('Rex', 11) })
      page.kinds.pet.save('Rex', 22)
      await drain()
      expect(account.body('art', 'Rex')).toEqual(jsonb(newer))
      expect(account.names('art')).toEqual(['Rex', 'Rex 2'])
      expect(page.moved.renamed().every((r) => r.to === 'Rex 2')).toBe(true)
      stop()
    })
  })

  it('the unsaved picture Paint kept on this device is about the renamed one', async () => {
    const { packPaintDraft } = await import('../draw/paintDraft')
    const page = await load()
    const named = (name: string) =>
      packPaintDraft(
        {
          strokes: page.strokes.readDrawing(drawing(name, 22))!.strokes,
          bg: null,
          hidden: [],
          layerNames: [],
          name,
        },
        false,
      )
    draftRows.set('paint|u1', { v: 1, at: 5, body: named('Rex') })
    draftRows.set('paint|u2', { v: 1, at: 5, body: named('Rex') })
    holds({ kind: 'art', name: 'Rex', body: page.kinds.art.body('Rex', 11) })
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    page.kinds.art.save('Rex', 22)
    await drain()
    expect(draftRows.get('paint|u1')).toEqual({ v: 1, at: 5, body: named('Rex 2') })
    expect(draftRows.get('paint|u2')).toEqual({ v: 1, at: 5, body: named('Rex') })
    stop()
  })

  it('what is open in Paint, and the minion in the corner, are the renamed ones', async () => {
    const page = await load()
    const { paintSession } = await import('../draw/session')
    const corner = await import('../pets/companion')
    holds({ kind: 'pet', name: 'Rex', body: page.kinds.pet.body('Rex', 11) })
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [], name: 'Rex' })
    page.kinds.pet.save('Rex', 22)
    corner.setCompanion({ on: true, name: 'Rex' })
    await drain()
    expect(paintSession.restore()?.name).toBe('Rex 2')
    expect(corner.companion()).toMatchObject({ on: true, name: 'Rex 2' })
    stop()
  })

  it('says nothing and sends nothing when what is there is the same thing', async () => {
    const page = await load()
    holds({ kind: 'art', name: 'Rex', body: page.kinds.art.body('Rex', 11) })
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    page.kinds.art.save('Rex', 11)
    await drain()
    expect(calls('library_put')).toEqual([])
    expect(page.kinds.art.names()).toEqual(['Rex'])
    expect(page.moved.renamed()).toEqual([])
    stop()
  })
})

describe('no answer is not "nothing there"', () => {
  for (const [what, reply] of [
    ['no network', offline],
    ['an answer that is not a list', { data: null, error: null }],
  ] as const)
    it(`${what}: nothing is sent until the account says what it has, and then it goes once`, async () => {
      vi.useFakeTimers()
      const page = await load()
      const { stop } = await page.visit()
      net.instead = (fn) => (fn === 'library_bodies' ? reply : undefined)
      page.kinds.pet.save('Rex', 22)
      await drain()
      expect(calls('library_bodies').length).toBeGreaterThan(0)
      expect(calls('library_put')).toEqual([])
      net.instead = working
      await vi.advanceTimersByTimeAsync(60_000)
      await drain()
      expect(calls('library_put')).toHaveLength(1)
      expect(account.names('pet')).toEqual(['Rex'])
      stop()
    })

  it('nor is a list of names that did not come: the save waits under its own name', async () => {
    vi.useFakeTimers()
    const page = await load()
    const theirs = page.kinds.pet.body('Rex', 11)
    holds({ kind: 'pet', name: 'Rex', body: theirs })
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect(page.kinds.pet.names()).toEqual(['Rex'])
    expect(calls('library_put')).toEqual([])
    net.instead = working
    await vi.advanceTimersByTimeAsync(60_000)
    await drain()
    expect(account.names('pet')).toEqual(['Rex', 'Rex 2'])
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    stop()
  })
})

describe('ordinary work is left alone', () => {
  for (const kind of KINDS)
    it(`${kind}: an edit and a delete of what came from the account go through`, async () => {
      const page = await load()
      const it = page.kinds[kind]
      holds({ kind, name: 'Rex', body: it.body('Rex', 11) })
      const { stop } = await page.visit()
      expect(it.names()).toEqual(['Rex'])
      if (kind === 'song' || kind === 'loop') it.remove('Rex') /* a song is kept beside, not over */
      it.save('Rex', 22)
      await drain()
      expect(account.body(kind, 'Rex')).toEqual(jsonb(it.body('Rex', 22)))
      expect(account.names(kind)).toEqual(['Rex'])
      it.remove('Rex')
      await drain()
      expect(account.names(kind)).toEqual([])
      expect(page.moved.renamed()).toEqual([])
      stop()
    })

  /* ⚠️ a row from before Dec 2026 is a different text for the same picture (draw/dense.ts) */
  it('an edit of a picture the account holds in the older form', async () => {
    const first = await load()
    first.kinds.art.save('Rex', 11)
    first.kinds.pet.save('Rex', 11)
    const old = first.strokes.packDrawing(drawing('Rex', 11))
    holds(
      { kind: 'art', name: 'Rex', body: old },
      { kind: 'pet', name: 'Rex', body: { n: 'Rex', a: old } },
    )
    const page = await load()
    const { stop } = await page.visit()
    page.kinds.art.save('Rex', 22)
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect(page.moved.renamed()).toEqual([])
    expect(account.body('art', 'Rex')).toEqual(jsonb(page.kinds.art.body('Rex', 22)))
    expect(account.body('pet', 'Rex')).toEqual(jsonb(page.kinds.pet.body('Rex', 22)))
    stop()
  })

  it('two edits with no network, then one: a single send, over its own older copy', async () => {
    vi.useFakeTimers()
    const page = await load()
    holds({ kind: 'art', name: 'Rex', body: page.kinds.art.body('Rex', 11) })
    const { stop } = await page.visit()
    net.instead = failing('library_bodies', 'library_put')
    page.kinds.art.save('Rex', 22)
    await drain()
    page.kinds.art.save('Rex', 33)
    await drain()
    net.instead = working
    await vi.advanceTimersByTimeAsync(600_000)
    await drain()
    expect(calls('library_put')).toHaveLength(1)
    expect(account.body('art', 'Rex')).toEqual(jsonb(page.kinds.art.body('Rex', 33)))
    expect(page.moved.renamed()).toEqual([])
    stop()
  })

  it('a send that landed and was never heard about, and then another edit', async () => {
    const page = await load()
    const { stop } = await page.visit()
    net.instead = (fn, args) => {
      if (fn !== 'library_put') return undefined
      account.rpc(fn, args)
      return offline
    }
    page.kinds.pet.save('Rex', 22)
    await drain()
    net.instead = working
    page.kinds.pet.save('Rex', 33)
    await drain()
    expect(account.names('pet')).toEqual(['Rex'])
    expect(account.body('pet', 'Rex')).toEqual(jsonb(page.kinds.pet.body('Rex', 33)))
    expect(page.moved.renamed()).toEqual([])
    stop()
  })

  for (const [what, before] of [
    ['a day of saves', []],
    ['put back once as it was, and a day of saves', [12, 11]],
  ] as const)
    for (const then of ['edited', 'deleted'] as const)
      it(`${what} with no network, and then it is ${then}`, async () => {
        const page = await load()
        holds(rex(page.kinds, 'pet', 11))
        const { stop } = await page.visit()
        net.instead = () => offline
        for (const shade of [...before, ...Array.from({ length: 40 }, (_, i) => 20 + i)]) {
          page.kinds.pet.save('Rex', shade)
          await drain()
        }
        net.instead = working
        if (then === 'edited') page.kinds.pet.save('Rex', 99)
        else page.kinds.pet.remove('Rex')
        await drain()
        const now = then === 'edited' ? ['Rex'] : []
        expect([account.names('pet'), page.kinds.pet.names()]).toEqual([now, now])
        stop()
      })

  it('a send that landed and was never heard about, and then it is put back as it was', async () => {
    const page = await load()
    holds(rex(page.kinds, 'pet', 11))
    const { stop } = await page.visit()
    net.instead = (fn, args) => (fn === 'library_put' ? lands(fn, args) : undefined)
    page.kinds.pet.save('Rex', 22)
    await drain()
    net.instead = working
    page.kinds.pet.save('Rex', 11)
    await drain()
    expect(page.kinds.pet.names()).toEqual(['Rex'])
    expect(calledThere(page, 'pet', 11)).toEqual(['Rex'])
    stop()
  })

  it('the same, with the tab closed in between', async () => {
    const first = await load()
    const visit = await first.visit()
    net.instead = (fn, args) => {
      if (fn !== 'library_put') return undefined
      account.rpc(fn, args)
      return offline
    }
    first.kinds.pet.save('Rex', 22)
    await drain()
    net.instead = failing('library_bodies', 'library_put')
    first.kinds.pet.save('Rex', 33)
    await drain()
    visit.stop()
    net.instead = working
    const page = await load()
    const { stop } = await page.visit()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(page.kinds.pet.body('Rex', 33)))
    expect(account.names('pet')).toEqual(['Rex'])
    stop()
  })
})

/**
 * ⚠️ WITH NO OTHER DEVICE THERE IS NOBODY ELSE'S, so any "Rex 2" here is this browser failing to know
 * its own. Each of these is a send, a delete or an edit whose moment was unlucky.
 */
describe('its own older copy is never taken for somebody else’s', () => {
  const onlyRex = async (page: Awaited<ReturnType<typeof load>>, shade: number) => {
    await drain()
    expect(page.kinds.pet.names()).toEqual(['Rex'])
    expect(account.names('pet')).toEqual(['Rex'])
    expect(account.body('pet', 'Rex')).toEqual(jsonb(page.kinds.pet.body('Rex', shade)))
    expect(page.moved.renamed()).toEqual([])
    expect(store.get('library.outbox.v1:u1')).toBeUndefined()
  }

  it('sent and never heard about, the tab closed, and edited while the next page loads', async () => {
    const first = await load()
    const before = await first.visit()
    net.instead = lands
    first.kinds.pet.save('Rex', 22)
    await drain()
    before.stop()
    const page = await load()
    const letGo = holdBack('library_index')
    const visit = page.visit()
    page.kinds.pet.save('Rex', 33)
    letGo()
    const { stop } = await visit
    await onlyRex(page, 33)
    stop()
  })

  it('deleted with no answer, the tab closed, and made again while the next page loads', async () => {
    const first = await load()
    holds({ kind: 'pet', name: 'Rex', body: first.kinds.pet.body('Rex', 11) })
    const before = await first.visit()
    net.instead = failing('library_bodies')
    first.kinds.pet.remove('Rex')
    await drain()
    before.stop()
    const page = await load()
    const letGo = holdBack('library_index')
    const visit = page.visit()
    page.kinds.pet.save('Rex', 33)
    letGo()
    const { stop } = await visit
    await onlyRex(page, 33)
    stop()
  })

  it('made signed out, sent by the sync and never heard about, and edited meanwhile', async () => {
    vi.useFakeTimers()
    const page = await load()
    page.kinds.pet.save('Rex', 22)
    let edit = () => page.kinds.pet.save('Rex', 33)
    net.instead = (fn, args) => {
      const answer = lands(fn, args)
      if (answer) {
        edit()
        edit = () => {}
        net.instead = working
      }
      return answer
    }
    const { stop } = await page.visit()
    await vi.advanceTimersByTimeAsync(60_000)
    await onlyRex(page, 33)
    stop()
  })

  it('edited while the page loads, and the tab closed before it had', async () => {
    const first = await load()
    holds({ kind: 'pet', name: 'Rex', body: first.kinds.pet.body('Rex', 11) })
    ;(await first.visit()).stop()
    const second = await load()
    holdBack('library_index')
    void second.visit()
    second.kinds.pet.save('Rex', 22)
    net.instead = working
    const page = await load()
    const { stop } = await page.visit()
    await onlyRex(page, 22)
    page.kinds.pet.save('Rex', 33)
    await onlyRex(page, 33)
    stop()
  })
})

describe('two tabs, one outbox', () => {
  const online = () => {
    const tab = new EventTarget()
    vi.stubGlobal('window', tab)
    return () => tab.dispatchEvent(new Event('online'))
  }
  afterEach(() => vi.unstubAllGlobals())

  for (const what of ['the network comes back', 'something else is saved'] as const)
    it(`what a closed tab still owed is not wiped by the other when ${what}`, async () => {
      const back = online()
      const one = await load()
      holds({ kind: 'art', name: 'Dawn', body: one.kinds.art.body('Dawn', 1) })
      const a = await one.visit()
      const two = await load()
      const b = await two.visit()
      net.instead = () => offline
      one.kinds.art.save('Dawn', 2)
      await drain()
      a.stop()
      net.instead = working
      if (what === 'the network comes back') back()
      else two.kinds.look.save('Warm', 5)
      await drain()
      b.stop()
      const page = await load()
      const { stop } = await page.visit()
      expect(account.body('art', 'Dawn')).toEqual(jsonb(page.kinds.art.body('Dawn', 2)))
      if (what === 'something else is saved') expect(account.names('look')).toEqual(['Warm'])
      expect(store.get('library.outbox.v1:u1')).toBeUndefined()
      stop()
    })

  it('nor is a newer one taken out when this tab’s own send of that thing lands', async () => {
    const one = await load()
    holds({ kind: 'art', name: 'Dawn', body: one.kinds.art.body('Dawn', 1) })
    const a = await one.visit()
    const two = await load()
    const b = await two.visit()
    const letGo = holdBack('library_put')
    two.kinds.art.save('Dawn', 2)
    await drain()
    const waits = net.instead
    net.instead = (fn, args) => (args && fn === 'library_bodies' ? offline : waits(fn, args))
    one.kinds.art.save('Dawn', 3)
    await drain()
    letGo()
    await drain()
    a.stop()
    b.stop()
    expect(store.get('library.outbox.v1:u1')).toContain('Dawn')
  })
})

describe('the site’s data is cleared with a tab open', () => {
  const signedInAgain = async (then: (page: Awaited<ReturnType<typeof load>>) => void) => {
    const page = await load()
    const { stop } = await page.visit()
    page.kinds.look.save('Warm', 1)
    page.kinds.look.save('Cold', 2)
    await drain()
    store.clear()
    then(page)
    await drain()
    stop()
    const next = await load()
    const again = await next.visit()
    again.stop()
    return next
  }

  for (const [what, then] of [
    ['a picture is saved next', (p) => p.kinds.art.save('Dawn', 3)],
    ['another look is', (p) => p.kinds.look.save('New', 3)],
    ['one of them is saved again', (p) => p.kinds.look.save('Warm', 3)],
  ] as Array<[string, (p: Awaited<ReturnType<typeof load>>) => void]>)
    it(`the looks were not deleted, so they are not deleted from the account: ${what}`, async () => {
      const next = await signedInAgain(then)
      expect(account.names('look')).toEqual(expect.arrayContaining(['Cold', 'Warm']))
      expect(next.kinds.look.names()).toEqual(expect.arrayContaining(['Cold', 'Warm']))
      expect(calls('library_drop')).toEqual([])
    })

  it('nor when one of the two there were is saved again just as it was', async () => {
    const page = await load()
    const { stop } = await page.visit()
    page.kinds.look.save('Warm', 1)
    page.kinds.look.save('Cold', 2)
    await drain()
    store.clear()
    page.kinds.look.save('Cold', 2)
    await drain()
    expect(account.names('look')).toEqual(['Cold', 'Warm'])
    stop()
  })

  /* ⚠️ what was on its way when it was cleared writes a little of it back as it lands */
  for (const [what, looks, then] of [
    ['one look, and a picture is saved', ['Warm'], (p: Page) => p.kinds.art.save('Moon', 3)],
    ['two, and another look is', ['Cold', 'Warm'], (p: Page) => p.kinds.look.save('New', 3)],
  ] as const)
    it(`nor when something was on its way as it was cleared: ${what}`, async () => {
      const page = await load()
      const { stop } = await page.visit()
      for (const n of looks) page.kinds.look.save(n, 1)
      await drain()
      const letGo = holdBack('library_put')
      page.kinds.art.save('Dawn', 1)
      await drain()
      store.clear()
      letGo()
      await drain()
      expect(store.has('library.last.v1')).toBe(true)
      then(page)
      await drain()
      stop()
      expect(account.names('look')).toEqual(expect.arrayContaining([...looks]))
      expect(calls('library_drop')).toEqual([])
    })

  it('nor is the only one there is', async () => {
    const page = await load()
    const { stop } = await page.visit()
    page.kinds.look.save('Warm', 1)
    await drain()
    store.clear()
    page.kinds.art.save('Dawn', 3)
    await drain()
    stop()
    expect(account.names('look')).toEqual(['Warm'])
    expect(store.get('library.outbox.v1:u1') ?? '').not.toContain('Warm')
  })

  it('nor are the park’s records', async () => {
    const page = await load()
    const { stop } = await page.visit()
    page.records.recordWin('Gob', 52, 3)
    await drain()
    expect(account.names('wins')).toEqual(['park'])
    store.clear()
    page.kinds.art.save('Dawn', 3)
    await drain()
    stop()
    expect(account.names('wins')).toEqual(['park'])
    expect(calls('library_drop')).toEqual([])
    const next = await load()
    ;(await next.visit()).stop()
    expect(next.records.wins()).toMatchObject([{ name: 'Gob', best: 52 }])
  })

  it('nor when it was cleared and will take no more, so there are none here at all', async () => {
    const page = await load()
    const { stop } = await page.visit()
    page.records.recordWin('Gob', 52, 3)
    await drain()
    store.clear()
    fill()
    page.records.recordWin('Newt', 60, 3)
    expect(page.records.wins()).toEqual([])
    await drain()
    stop()
    expect(account.names('wins')).toEqual(['park'])
    expect(calls('library_drop')).toEqual([])
  })

  it('and deleting the only look there is still deletes it', async () => {
    const page = await load()
    const { stop } = await page.visit()
    page.kinds.look.save('Warm', 1)
    await drain()
    page.kinds.look.remove('Warm')
    await drain()
    expect(account.names('look')).toEqual([])
    stop()
  })
})

describe('what was still owed from an earlier visit', () => {
  const owing = async (op: 'put' | 'drop') => {
    const page = await load()
    const theirs = page.kinds.pet.body('Rex', 11)
    holds({ kind: 'pet', name: 'Rex', body: theirs })
    net.instead = offlineAll
    const { stop } = await page.visit()
    page.kinds.pet.save('Rex', 22)
    await drain()
    if (op === 'drop') page.kinds.pet.remove('Rex')
    await drain()
    stop()
    net.instead = working
    return theirs
  }
  const offlineAll = () => offline

  it('a new thing the account never heard about goes once, and is not owed after', async () => {
    const first = await load()
    net.instead = offlineAll
    const { stop } = await first.visit()
    first.kinds.art.save('Dawn', 22)
    await drain()
    stop()
    net.instead = working
    net.calls.length = 0
    const page = await load()
    const next = await page.visit()
    expect(next.sync).toMatchObject({ pushed: 1, failed: 0 })
    expect(calls('library_put')).toHaveLength(1)
    expect(account.body('art', 'Dawn')).toEqual(jsonb(page.kinds.art.body('Dawn', 22)))
    expect(store.get('library.outbox.v1:u1')).toBeUndefined()
    next.stop()
  })

  for (const old of [false, true])
    it(`a save does not go over a different one${old ? ', written down the old way' : ''}`, async () => {
      const theirs = await owing('put')
      if (old)
        store.set('library.outbox.v1:u1', JSON.stringify([{ op: 'put', kind: 'pet', name: 'Rex' }]))
      const page = await load()
      const { stop } = await page.visit()
      expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
      expect(account.names('pet')).toEqual(['Rex', 'Rex 2'])
      expect(calls('library_drop')).toEqual([])
      stop()
    })

  it('a delete does not take a different one, which comes in instead', async () => {
    const theirs = await owing('drop')
    const page = await load()
    const { stop } = await page.visit()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    expect(page.kinds.pet.names()).toEqual(['Rex'])
    expect(page.moved.renamed()).toEqual([{ kind: 'pet', from: 'Rex', to: null }])
    expect(store.get('library.outbox.v1:u1')).toBeUndefined()
    stop()
  })
})

describe('the account was read, and it changed or was never the same', () => {
  it('a thing of that name on both sides, never the same one: an edit here leaves theirs', async () => {
    const first = await load()
    first.kinds.art.save('Dawn', 22)
    const theirs = first.kinds.art.body('Dawn', 11)
    holds({ kind: 'art', name: 'Dawn', body: theirs })
    const page = await load()
    const { stop } = await page.visit()
    page.kinds.art.save('Dawn', 33)
    await drain()
    expect(account.body('art', 'Dawn')).toEqual(jsonb(theirs))
    expect(account.body('art', 'Dawn 2')).toEqual(jsonb(page.kinds.art.body('Dawn 2', 33)))
    stop()
  })

  it('made on the phone since this tab opened: a save and a delete here both leave it', async () => {
    const page = await load()
    const { stop } = await page.visit()
    const theirs = page.kinds.pet.body('Rex', 11)
    account.put({ kind: 'pet', name: 'Rex', body: theirs })
    net.instead = failing('library_bodies')
    page.kinds.pet.save('Rex', 22)
    await drain()
    page.kinds.pet.remove('Rex')
    net.instead = working
    page.kinds.art.save('something else', 1)
    await drain()
    expect(calls('library_drop')).toEqual([])
    page.kinds.pet.save('Rex', 33)
    await drain()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    expect(account.names('pet')).toEqual(['Rex', 'Rex 2'])
    stop()
  })

  it('changed on the phone: the older copy here is not sent over it, or deleted from it', async () => {
    const page = await load()
    holds({ kind: 'pet', name: 'Rex', body: page.kinds.pet.body('Rex', 11) })
    const { stop } = await page.visit()
    const newer = page.kinds.pet.body('Rex', 44)
    account.put({ kind: 'pet', name: 'Rex', body: newer })
    page.kinds.pet.remove('Rex')
    await drain()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(newer))
    stop()
  })

  it('renamed to a name the account has: the old name goes, and theirs is left', async () => {
    const page = await load()
    page.kinds.pet.save('Bob', 22)
    const { stop } = await page.visit()
    const theirs = page.kinds.pet.body('Rex', 11)
    account.put({ kind: 'pet', name: 'Rex', body: theirs })
    page.pets.renamePet(page.pets.pets()[0].id, 'Rex')
    await drain()
    expect(account.names('pet')).toEqual(['Rex', 'Rex 2'])
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    stop()
  })

  /* ⚠️ two minions of one name are one row on the account, so only one of them was ever kept */
  it('renamed to a name another one here has: it is "Rex 2", and both are on the account', async () => {
    const page = await load()
    page.kinds.pet.save('Rex', 11)
    page.kinds.pet.save('Bob', 22)
    const { stop } = await page.visit()
    page.pets.renamePet(page.pets.pets().find((p) => p.name === 'Bob')!.id, 'rex')
    await drain()
    expect(page.kinds.pet.names().sort()).toEqual(['Rex', 'rex 2'])
    expect(account.names('pet')).toEqual(['Rex', 'rex 2'])
    stop()
  })

  it('somebody else signed in on this tab: nothing of theirs is replaced or deleted', async () => {
    const page = await load()
    page.kinds.pet.save('Rex', 22)
    page.kinds.pet.save('Bob', 23)
    let who = 'u1'
    const { stop } = await page.visit(() => who)
    who = 'u2'
    const rex = page.kinds.pet.body('Rex', 11)
    const bob = page.kinds.pet.body('Bob', 12)
    holds({ kind: 'pet', name: 'Rex', body: rex }, { kind: 'pet', name: 'Bob', body: bob })
    page.kinds.pet.save('Rex', 33)
    page.kinds.pet.remove('Bob')
    await drain()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(rex))
    expect(account.body('pet', 'Bob')).toEqual(jsonb(bob))
    stop()
  })
})

/**
 * ⚠️ THE FIRST SYNC OF A BROWSER FULL OF THINGS CAN TAKE A MINUTE, and it used to send every one of
 * them on the strength of a list it had read at the start.
 */
describe('while a first sync is still sending', () => {
  const NAMES = ['Ant', 'Bee', 'Cat', 'Dog', 'Rex']
  const sending = async (kind: 'art' | 'wins', at: (sent: number) => void) => {
    const page = await load()
    if (kind === 'art') for (const n of [...NAMES].reverse()) page.kinds.art.save(n, 22)
    else page.records.recordWin('Newt', 60, 3)
    const instead = net.instead
    net.instead = (fn, args) => {
      if (fn === 'library_put') at(calls('library_put').length)
      return instead(fn, args)
    }
    return page
  }

  it('somebody else signs in on this tab: they are sent nothing', async () => {
    let who: string | null = 'u1'
    const page = await sending('art', (sent) => {
      if (sent < 2) return
      who = 'u2'
      holds({ kind: 'art', name: 'Rex', body: page.kinds.art.body('Rex', 11) })
    })
    const { stop } = await page.visit(() => who)
    expect(calls('library_put')).toHaveLength(2)
    /* nor is their account asked whether it has the next one of somebody else's */
    expect(calls('library_bodies')).toHaveLength(2)
    /* the one that was already out when they did is the account's own to refuse */
    expect(account.names('art')).toEqual(expect.arrayContaining(['Rex']))
    expect(account.body('art', 'Rex')).toEqual(jsonb(page.kinds.art.body('Rex', 11)))
    stop()
  })

  for (const out of ['library_index', 'library_bodies'])
    it(`somebody else signs in while ${out} is out: the same`, async () => {
      const page = await load()
      page.kinds.art.save('Rex', 22)
      page.records.recordWin('Newt', 60, 3)
      holds({ kind: 'look', name: 'Warm', body: { warm: 1 } })
      let who: string | null = 'u1'
      const letGo = holdBack(out)
      const visit = page.visit(() => who)
      await drain()
      who = 'u2'
      const theirs = page.kinds.art.body('Rex', 11)
      holds({ kind: 'art', name: 'Rex', body: theirs })
      letGo()
      const { sync, stop } = await visit
      expect(sync.why).toBeTruthy()
      expect(calls('library_put')).toEqual([])
      expect(account.body('art', 'Rex')).toEqual(jsonb(theirs))
      stop()
    })

  it('and what they save meanwhile is not owed to the account before them', async () => {
    let who: string | null = 'u1'
    const page = await load()
    const letGo = holdBack('library_index')
    const visit = page.visit(() => who)
    who = 'u2'
    page.kinds.art.save('Rex', 33)
    letGo()
    const { stop } = await visit
    expect(store.get('library.outbox.v1:u1')).toBeUndefined()
    stop()
  })

  it('something is saved and this browser has no room to write that down: it still goes', async () => {
    const page = await load()
    page.kinds.art.save('Ant', 1)
    const letGo = holdBack('library_put')
    const visit = page.visit()
    await drain()
    fill()
    page.kinds.pet.save('Rex', 33)
    letGo()
    const { stop } = await visit
    expect(account.names('pet')).toEqual(['Rex'])
    stop()
  })

  it('another device saves one of the names before its turn: it is read, and left', async () => {
    const page = await sending('art', (sent) => {
      if (sent === 1) account.put({ kind: 'art', name: 'Rex', body: { made: 'elsewhere' } })
    })
    const { stop } = await page.visit()
    expect(account.body('art', 'Rex')).toEqual({ made: 'elsewhere' })
    expect(account.names('art')).toEqual([...NAMES, 'Rex 2'])
    stop()
  })
})

describe('a first load on a new browser', () => {
  it('is one list, one question for all of it, and nothing sent back', async () => {
    const page = await load()
    page.records.recordWin('Grub', 40, 1)
    const beat = page.records.packWins()
    store.clear()
    holds(
      ...KINDS.flatMap((kind) =>
        ['Rex', 'Dawn', 'Tune'].map((name, i) => ({
          kind,
          name,
          body: page.kinds[kind].body(name, 11 + i),
        })),
      ),
      { kind: 'wins', name: 'park', body: { v: 2, beat, fought: [] } },
    )
    const next = await load()
    const { sync, stop } = await next.visit()
    expect(sync).toMatchObject({ pulled: 16, pushed: 0, failed: 0 })
    expect(net.calls.map((c) => c.fn)).toEqual(['library_index', 'library_bodies'])
    expect(store.get('library.outbox.v1:u1')).toBeUndefined()
    stop()
  })

  it('one is made and deleted here while the account’s own of that name is on its way in', async () => {
    const page = await load()
    const theirs = page.kinds.art.body('Rex', 11)
    holds({ kind: 'art', name: 'Rex', body: theirs })
    const letGo = holdBack('library_bodies')
    const visit = page.visit()
    await drain()
    page.kinds.art.save('Rex', 22)
    page.kinds.art.remove('Rex')
    letGo()
    const { stop } = await visit
    expect(page.kinds.art.names()).toEqual(['Rex'])
    expect(account.body('art', 'Rex')).toEqual(jsonb(theirs))
    expect(calls('library_put')).toEqual([])
    expect(page.moved.renamed()).toEqual([])
    stop()
  })

  it('somebody deletes one while the rest are on their way: it does not come back', async () => {
    const page = await load()
    page.kinds.art.save('Rex', 11)
    holds({ kind: 'art', name: 'Rex', body: page.kinds.art.body('Rex', 11) })
    ;(await page.visit()).stop()
    holds(
      { kind: 'art', name: 'Rex', body: page.kinds.art.body('Rex', 11) },
      { kind: 'art', name: 'Dawn', body: page.kinds.art.body('Dawn', 12) },
    )
    const next = await load()
    const letGo = holdBack('library_bodies')
    const visit = next.visit()
    await drain()
    next.kinds.art.remove('Rex')
    letGo()
    const { stop } = await visit
    expect(next.kinds.art.names()).toEqual(['Dawn'])
    expect(account.names('art')).toEqual(['Dawn'])
    stop()
  })
})

describe('the park records, which are one row for everything', () => {
  for (const [what, reply] of [
    ['is not a list', { data: null, error: null }],
    ['leaves them out', { data: [], error: null }],
  ] as const)
    it(`are not sent over ones that were listed and not read, when the answer ${what}`, async () => {
      const before = await load()
      before.records.recordWin('Grub', 40, 1)
      const theirs = { v: 2, beat: before.records.packWins(), fought: [] }
      store.clear()
      holds({ kind: 'wins', name: 'park', body: theirs })
      const page = await load()
      page.records.recordWin('Newt', 60, 3)
      let first = true
      net.instead = (fn) => {
        if (fn !== 'library_bodies' || !first) return undefined
        first = false
        return reply
      }
      const { sync, stop } = await page.visit()
      const now = account.body('wins', 'park') as { beat: Array<{ name: string }> }
      expect(now.beat.map((w) => w.name)).toContain('Grub')
      /* and the page is not told that its library has arrived, when none of it was read */
      expect(!!sync.why).toBe(reply.data === null)
      stop()
    })

  it('a fight won after a list that did not load is added to the account, not put over it', async () => {
    const before = await load()
    before.records.recordWin('Grub', 40, 1)
    before.records.recordWin('Moth', 50, 2)
    before.records.recordFought('Rex')
    const theirs = { v: 2, beat: before.records.packWins(), fought: before.records.packFought() }
    store.clear()
    holds({ kind: 'wins', name: 'park', body: theirs })
    const page = await load()
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    page.records.recordWin('Newt', 60, 3)
    await drain()
    const now = account.body('wins', 'park') as { beat: Array<{ name: string }>; fought: unknown[] }
    expect(now.beat.map((w) => w.name).sort()).toEqual(['Grub', 'Moth', 'Newt'])
    expect(now.fought).toHaveLength(1)
    expect(page.records.wins()).toHaveLength(3)
    stop()

    /* and the next load has nothing to send: the two are level, whatever order the keys are in */
    net.calls.length = 0
    const next = await load()
    const again = await next.visit()
    expect(calls('library_put')).toEqual([])
    again.stop()
  })

  it('is not sent when there was nowhere here to write the two together', async () => {
    const before = await load()
    before.records.recordWin('Grub', 40, 1)
    const theirs = { v: 2, beat: before.records.packWins(), fought: [] }
    store.clear()
    holds({ kind: 'wins', name: 'park', body: theirs })
    const page = await load()
    page.records.recordWin('Newt', 60, 3)
    fill()
    const { stop } = await page.visit()
    expect(account.body('wins', 'park')).toEqual(jsonb(theirs))
    stop()
  })
})

/** what the account calls the thing of this shade: nothing at all, one name, or two */
const calledThere = (page: Page, kind: (typeof KINDS)[number], shade: number) => {
  const bare = (v: unknown) =>
    JSON.stringify(jsonb(v), (k, x) => (k === 'n' || k === 'name' ? undefined : x))
  const it = bare(page.kinds[kind].body('x', shade))
  return account.names(kind).filter((n) => bare(account.body(kind, n)) === it)
}

/** the disk has room for `more` characters beyond what is on it now */
const room = (more: number) => {
  const used = () => [...store].reduce((n, [k, v]) => n + k.length + v.length, 0)
  const quota = used() + more
  vi.stubGlobal('localStorage', {
    ...fakeStorage,
    setItem: (k: string, v: string) => {
      if (
        used() - (store.has(k) ? k.length + store.get(k)!.length : 0) + k.length + v.length >
        quota
      )
        throw new Error('QuotaExceededError')
      store.set(k, v)
    },
  })
}

/** the disk takes no more, from here on */
const fill = () =>
  vi.stubGlobal('localStorage', {
    ...fakeStorage,
    setItem: () => {
      throw new Error('QuotaExceededError')
    },
  })

describe('nowhere here to write it', () => {
  /* ⚠️ asked again at once, this was a request every few milliseconds for as long as the tab was open */
  it('a rename that would not go in leaves both as they were, and is not asked for ever', async () => {
    vi.useFakeTimers()
    const page = await load()
    const theirs = page.kinds.look.body('Rex', 11)
    holds({ kind: 'look', name: 'Rex', body: theirs })
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    page.kinds.look.save('Rex', 22)
    fill()
    await drain()
    await vi.advanceTimersByTimeAsync(3_600_000)
    await drain()
    expect(net.calls.length).toBeLessThan(40)
    expect(account.body('look', 'Rex')).toEqual(jsonb(theirs))
    expect(page.looks.readPresets().map((p) => [p.name, p.s])).toEqual([
      ['Rex', { warm: 22, shape: 'bars' }],
    ])
    expect(page.moved.renamed()).toEqual([])
    stop()
  })

  it('a park record read from the account with nowhere to be put is not sent without it', async () => {
    const before = await load()
    before.records.recordWin('Grub', 40, 1)
    const theirs = { v: 2, beat: before.records.packWins(), fought: [] }
    store.clear()
    holds({ kind: 'wins', name: 'park', body: theirs })
    const page = await load()
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    page.records.recordWin('Newt', 60, 3)
    fill()
    await drain()
    expect(calls('library_bodies').length).toBeGreaterThan(0)
    expect(account.body('wins', 'park')).toEqual(jsonb(theirs))
    stop()
  })
})

describe('something is saved while the page is still syncing', () => {
  for (const during of ['library_index', 'library_bodies'] as const)
    for (const kind of ['art', 'song'] as const)
      it(`${kind}, while ${during} is out: both are kept, here and there`, async () => {
        const page = await load()
        const it = page.kinds[kind]
        const theirs = it.body('Rex', 11)
        holds({ kind, name: 'Rex', body: theirs })
        let let_go!: () => void
        const wait = new Promise<void>((r) => (let_go = r))
        net.instead = async (fn) => (fn === during ? void (await wait) : undefined)
        const visit = page.visit()
        await drain()
        it.save('Rex', 22)
        net.instead = working
        let_go()
        const { stop } = await visit
        await drain()
        expect(account.body(kind, 'Rex')).toEqual(jsonb(theirs))
        expect(account.body(kind, 'Rex 2')).toEqual(jsonb(it.body('Rex 2', 22)))
        expect(it.names()).toContain('Rex 2')
        stop()
      })

  it('a new thing, and an edit of one that was already there, while the sends are out', async () => {
    const first = await load()
    first.kinds.art.save('Old', 1)
    first.kinds.art.save('New', 2)
    holds({ kind: 'art', name: 'Old', body: first.kinds.art.body('Old', 1) })
    const page = await load()
    let let_go!: () => void
    const wait = new Promise<void>((r) => (let_go = r))
    net.instead = async (fn) => (fn === 'library_put' ? void (await wait) : undefined)
    const visit = page.visit()
    await drain()
    page.kinds.art.save('Old', 5)
    page.kinds.art.save('New', 6)
    page.kinds.art.save('Newer', 7)
    net.instead = working
    let_go()
    const { stop } = await visit
    await drain()
    for (const [name, shade] of [
      ['Old', 5],
      ['New', 6],
      ['Newer', 7],
    ] as const)
      expect(account.body('art', name), name).toEqual(jsonb(page.kinds.art.body(name, shade)))
    expect(account.names('art')).toEqual(['New', 'Newer', 'Old'])
    expect(page.moved.renamed()).toEqual([])
    stop()
  })
})

describe('while the question is out', () => {
  const held = async () => {
    const page = await load()
    const theirs = page.kinds.pet.body('Rex', 11)
    holds({ kind: 'pet', name: 'Rex', body: theirs })
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    let answer!: () => void
    const wait = new Promise<void>((r) => (answer = r))
    let first = true
    net.instead = async (fn) => {
      if (fn !== 'library_bodies' || !first) return undefined
      first = false
      return void (await wait)
    }
    page.kinds.pet.save('Rex', 22)
    await drain()
    return { page, stop, theirs, answer }
  }

  it('it is edited: the answer is not used for the newer one, which is asked about itself', async () => {
    const { page, stop, theirs, answer } = await held()
    page.kinds.pet.save('Rex', 33)
    answer()
    await drain()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    expect(account.body('pet', 'Rex 2')).toEqual(
      renamed('pet', page.kinds.pet.body('Rex', 33), 'Rex 2'),
    )
    expect(account.names('pet')).toEqual(['Rex', 'Rex 2'])
    stop()
  })

  it('it is deleted: nothing is sent, and theirs is not deleted for it', async () => {
    const { page, stop, theirs, answer } = await held()
    page.kinds.pet.remove('Rex')
    answer()
    await drain()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    expect(account.names('pet')).toEqual(['Rex'])
    expect(calls('library_put')).toEqual([])
    stop()
  })
})

it('an account with no room keeps its own, and the new one stays here under its new name', async () => {
  const page = await load()
  const theirs = page.kinds.pet.body('Rex', 11)
  holds({ kind: 'pet', name: 'Rex', body: theirs })
  net.instead = failing('library_index')
  const { stop } = await page.visit()
  net.instead = (fn) => (fn === 'library_put' ? full : undefined)
  page.kinds.pet.save('Rex', 22)
  await drain()
  expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
  expect(page.kinds.pet.names()).toEqual(['Rex 2'])
  expect(page.off.notKept()).toEqual([{ kind: 'pet', name: 'Rex 2', why: 'full' }])
  stop()
})

type Page = Awaited<ReturnType<typeof load>>
/** a page whose list did not load, over an account that holds these */
const blind = async (has: (kinds: Page['kinds']) => Row[]) => {
  const page = await load()
  holds(...has(page.kinds))
  net.instead = failing('library_index')
  const { stop } = await page.visit()
  net.instead = working
  return { page, stop }
}
/** and one that did, where another device then saves these */
const changed = async (had: (kinds: Page['kinds']) => Row[], now: (k: Page['kinds']) => Row[]) => {
  const page = await load()
  holds(...had(page.kinds))
  const { stop } = await page.visit()
  now(page.kinds).forEach(account.put)
  return { page, stop }
}
const rex = (kinds: Page['kinds'], kind: (typeof KINDS)[number], shade: number): Row => ({
  kind,
  name: 'Rex',
  body: kinds[kind].body('Rex', shade),
})

it('a full library: a delete whose answer was lost still makes room for what was refused', async () => {
  vi.useFakeTimers()
  const page = await load()
  holds({ kind: 'art', name: 'Old', body: page.kinds.art.body('Old', 1) })
  const oneOnly = (fn: string) =>
    fn === 'library_put' && account.names('art').length ? full : undefined
  net.instead = oneOnly
  const { stop } = await page.visit()
  page.kinds.art.save('Rex', 22)
  await drain()
  expect(account.names('art')).toEqual(['Old'])
  let lost = false
  net.instead = (fn, args) => {
    if (fn !== 'library_drop' || lost) return oneOnly(fn)
    lost = true
    account.rpc(fn, args)
    return offline
  }
  page.kinds.art.remove('Old')
  await vi.advanceTimersByTimeAsync(3_600_000)
  expect(account.names('art')).toEqual(['Rex'])
  stop()
})

it('only the capitals of its name are changed, and nobody heard that the save had landed', async () => {
  const page = await load()
  const { stop } = await page.visit()
  net.instead = lands
  page.kinds.pet.save('Rex', 11)
  await drain()
  net.instead = working
  page.pets.renamePet(page.pets.pets()[0].id, 'REX')
  await drain()
  expect(account.names('pet')).toEqual(['REX'])
  stop()
})

it('only the capitals of its name are changed here: the account hears', async () => {
  const page = await load()
  page.kinds.pet.save('rex', 11)
  const { stop } = await page.visit()
  expect(account.names('pet')).toEqual(['rex'])
  page.pets.renamePet(page.pets.pets()[0].id, 'Rex')
  await drain()
  expect(account.names('pet')).toEqual(['Rex'])
  expect(calls('library_put')).toHaveLength(2)
  stop()
})

describe('which of a minion and its drawing move', () => {
  it('a drawing with a sketch layer, changed here and on the phone: its minion goes with it', async () => {
    const sketched = (shade: number): Drawing => ({
      ...drawing('Rex', shade),
      guide: {
        layers: [2],
        names: ['sketch'],
        strokes: [{ ...drawing('Rex', 9).strokes[0], l: 2 }],
      },
    })
    const page = await load()
    const { stop } = await page.visit()
    page.gallery.saveArt(sketched(22))
    page.pets.savePet('Rex', page.gallery.gallery()[0].art)
    await drain()
    account.put(rex(page.kinds, 'art', 11))
    page.gallery.saveArt(sketched(33))
    await drain()
    expect([page.kinds.art.names(), page.kinds.pet.names()]).toEqual([['Rex 2'], ['Rex 2']])
    stop()
  })

  it('not a drawing that only shares the name, whether or not it is being sent too', async () => {
    const { page, stop } = await changed(
      (k) => [rex(k, 'art', 33)],
      (k) => [rex(k, 'pet', 11)],
    )
    page.kinds.art.save('Rex', 44)
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect([page.kinds.art.names(), account.names('art')]).toEqual([['Rex'], ['Rex']])
    expect(page.kinds.pet.names()).toEqual(['Rex 2'])
    stop()
  })

  it('a drawing with a sketch layer does, though the minion has no sketch in it', async () => {
    const page = await load()
    const { stop } = await page.visit()
    const line = { t: 'brush', c: '#111111', a: 1, w: 0.02, p: [0.2, 0.2, 0.5, 0.5], l: 2, f: 0 }
    page.gallery.saveArt({
      ...drawing('Rex', 22),
      guide: { layers: [2], names: ['sketch'], strokes: [line] },
    } as unknown as Drawing)
    await drain()
    expect(page.gallery.gallery()[0].art.guide).toBeTruthy()
    account.put(rex(page.kinds, 'pet', 11))
    /* what "Adopt a drawing" does */
    page.pets.savePet('Rex', page.gallery.gallery()[0].art)
    await drain()
    expect([page.kinds.pet.names(), page.kinds.art.names()]).toEqual([['Rex 2'], ['Rex 2']])
    stop()
  })

  for (const redrawn of ['art', 'pet'] as const)
    it(`the ${redrawn} was changed since the two were one picture: they still go together`, async () => {
      const page = await load()
      const { stop } = await page.visit()
      page.kinds.art.save('Rex', 22)
      page.kinds.pet.save('Rex', 22)
      await drain()
      account.put(rex(page.kinds, redrawn, 11))
      page.kinds[redrawn].save('Rex', 33)
      await drain()
      expect([page.kinds.pet.names(), page.kinds.art.names()]).toEqual([['Rex 2'], ['Rex 2']])
      expect(account.names(redrawn)).toEqual(['Rex', 'Rex 2'])
      expect(account.names(redrawn === 'art' ? 'pet' : 'art')).toEqual(['Rex 2'])
      stop()
    })

  it('the older copy of a drawing does not stay behind under the old name', async () => {
    const { page, stop } = await changed(
      (k) => [rex(k, 'art', 5)],
      (k) => [rex(k, 'pet', 11)],
    )
    page.kinds.art.save('Rex', 22)
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect([account.names('art'), account.names('pet')]).toEqual([['Rex 2'], ['Rex', 'Rex 2']])
    stop()
  })

  it('a pair made signed out, and the phone takes the drawing’s name as they are sent', async () => {
    const page = await load()
    page.kinds.art.save('Rex', 22)
    page.kinds.pet.save('Rex', 22)
    /* listed as nothing, and there by the time this one's turn comes */
    net.instead = (fn) => {
      if (fn === 'library_bodies' && !account.names('art').length)
        account.put(rex(page.kinds, 'art', 11))
      return undefined
    }
    ;(await page.visit()).stop()
    expect([account.names('art'), account.names('pet')]).toEqual([['Rex', 'Rex 2'], ['Rex 2']])
  })

  it('neither takes a name something else of either kind has, here or there', async () => {
    const page = await load()
    const { stop } = await page.visit()
    page.kinds.pet.save('Rex 2', 77)
    await drain()
    account.put({ kind: 'pet', name: 'Rex 3', body: page.kinds.pet.body('Rex 3', 78) })
    account.put(rex(page.kinds, 'art', 11))
    page.kinds.art.save('Rex', 22)
    page.kinds.art.save('Rex 4', 79)
    await drain()
    expect(page.kinds.art.names().sort()).toEqual(['Rex 4', 'Rex 5'])
    expect(page.kinds.pet.names()).toEqual(['Rex 2'])
    stop()
  })

  it('nor one the map maker has, which the park lists beside the drawn ones', async () => {
    const page = await load()
    const { saveMap } = await import('../park/maps')
    const ground = drawing('g', 1)
    const map = { v: 1 as const, name: 'Rex 2', palette: [], pieces: [], ground, spawn: null }
    saveMap({ ...map, block: null, doors: [] })
    const { stop } = await page.visit()
    account.put(rex(page.kinds, 'art', 11))
    page.kinds.art.save('Rex', 22)
    await drain()
    expect(account.names('art')).toEqual(['Rex', 'Rex 3'])
    stop()
  })

  it('Paint stays with the drawing when only the minion moved', async () => {
    const page = await load()
    const { paintSession } = await import('../draw/session')
    const { stop } = await page.visit()
    page.kinds.art.save('Rex', 44)
    await drain()
    account.put(rex(page.kinds, 'pet', 11))
    paintSession.keep({ strokes: [], bg: null, hidden: [], layerNames: [], name: 'Rex' })
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect([page.kinds.art.names(), page.kinds.pet.names()]).toEqual([['Rex'], ['Rex 2']])
    expect(paintSession.restore()?.name).toBe('Rex')
    stop()
  })

  it('with a name as long as a minion’s can be, both keep the whole of the new one', async () => {
    const long = 'n'.repeat(40)
    const { page, stop } = await blind((k) => [{ ...rex(k, 'pet', 11), name: long }])
    page.kinds.art.save(long, 22)
    page.kinds.pet.save(long, 22)
    await drain()
    const short = [`${'n'.repeat(38)} 2`]
    expect([page.kinds.art.names(), page.kinds.pet.names()]).toEqual([short, short])
    stop()
  })
})

/**
 * ⚠️ DELETED FIRST, IT WAS THE ONLY COPY. The drawing was on the account as Rex, its minion's name was
 * taken, and the old Rex was deleted before "Rex 2" had been accepted. A full library then kept it off
 * the account for good.
 */
describe('the old name is given up only once the new one is there', () => {
  const cases: Array<[string, () => unknown, boolean]> = [
    ['the library is full', () => full, true],
    ['the member is suspended', () => said('your account is suspended'), true],
    ['the tab is closed first', () => new Promise(() => {}), false],
  ]
  for (const [what, no, waits] of cases)
    it(what, async () => {
      const { page, stop } = await changed(
        (k) => [rex(k, 'art', 22)],
        (k) => [rex(k, 'pet', 11)],
      )
      const has = account.body('art', 'Rex')
      net.instead = (fn) => (fn === 'library_put' ? no() : undefined)
      page.kinds.pet.save('Rex', 22)
      await drain()
      expect(page.kinds.art.names()).toEqual(['Rex 2'])
      expect([account.names('art'), account.body('art', 'Rex')]).toEqual([['Rex'], has])
      stop()
      expect(page.off.notKept().map((i) => i.name)).toEqual(waits ? ['Rex 2', 'Rex 2'] : [])

      /* and when it can be taken, the old one goes, with nothing said about it */
      net.instead = working
      const next = await load()
      const again = await next.visit()
      expect([account.names('art'), account.names('pet')]).toEqual([['Rex 2'], ['Rex', 'Rex 2']])
      expect(next.kinds.art.names()).toEqual(['Rex 2'])
      expect(next.moved.renamed()).toEqual([])
      again.stop()
    })

  it('nor is anything said if the old one was changed on the phone meanwhile, and it stays', async () => {
    const { page, stop } = await changed(
      (k) => [rex(k, 'art', 22)],
      (k) => [rex(k, 'pet', 11)],
    )
    const newer = page.kinds.art.body('Rex', 44)
    net.instead = failing('library_drop')
    page.kinds.pet.save('Rex', 22)
    await drain()
    account.put({ kind: 'art', name: 'Rex', body: newer })
    net.instead = working
    page.kinds.look.save('nudge', 1)
    await drain()
    expect(account.body('art', 'Rex')).toEqual(jsonb(newer))
    expect(page.moved.renamed().filter((r) => r.to === null)).toEqual([])
    stop()
  })
})

/**
 * ⚠️ NOBODY IS TOLD OF A CHANGE MADE SIGNED OUT, or while a session was still being confirmed. The next
 * change was told from that one, which the account had never had, so a member's own older Rex looked
 * like somebody else's: an edit made "Rex 2", and a delete was not sent.
 */
describe('changed while nobody was signed in, and again after', () => {
  for (const kind of ['art', 'pet', 'song', 'look'] as const)
    for (const then of ['edited', 'deleted'] as const)
      for (const loads of ['the same page', 'another page load'])
        it(`${kind}, ${then}, on ${loads}`, async () => {
          let who: string | null = 'u1'
          let page = await load()
          holds(rex(page.kinds, kind, 11))
          let { stop } = await page.visit(() => who)
          const save = (shade: number) => {
            if (kind === 'song') page.kinds.song.remove('Rex')
            page.kinds[kind].save('Rex', shade)
          }
          who = null
          save(22)
          await drain()
          who = 'u1'
          if (loads !== 'the same page') {
            stop()
            page = await load()
            ;({ stop } = await page.visit(() => who))
          }
          if (then === 'edited') save(33)
          else page.kinds[kind].remove('Rex')
          await drain()
          stop()
          expect(account.names(kind)).toEqual(then === 'edited' ? ['Rex'] : [])
          if (then === 'edited')
            expect(account.body(kind, 'Rex')).toEqual(jsonb(page.kinds[kind].body('Rex', 33)))
          expect(page.moved.renamed()).toEqual([])
        })

  it('made here this visit, changed signed out, and changed again', async () => {
    let who: string | null = 'u1'
    const page = await load()
    const { stop } = await page.visit(() => who)
    page.kinds.art.save('Rex', 11)
    await drain()
    who = null
    page.kinds.art.save('Rex', 22)
    await drain()
    who = 'u1'
    page.kinds.art.save('Rex', 33)
    await drain()
    expect(account.names('art')).toEqual(['Rex'])
    expect(account.body('art', 'Rex')).toEqual(jsonb(page.kinds.art.body('Rex', 33)))
    stop()
  })

  it('sent by the first sync and never heard about, then changed before the next page was ready', async () => {
    const first = await load()
    first.kinds.art.save('Rex', 11)
    let gone = false
    net.instead = (fn, args) => {
      if (gone) return offline
      gone = fn === 'library_put'
      return lands(fn, args)
    }
    const visit = await first.visit()
    await drain()
    visit.stop()
    expect(account.names('art')).toEqual(['Rex'])
    net.instead = working
    const page = await load()
    page.kinds.art.save('Rex', 22)
    const { stop } = await page.visit()
    /* whose change that was is not known, so nothing goes over what was sent */
    expect(account.names('art')).toEqual(['Rex', 'Rex 2'])
    expect(account.body('art', 'Rex')).toEqual(jsonb(page.kinds.art.body('Rex', 11)))
    expect(account.body('art', 'Rex 2')).toEqual(jsonb(page.kinds.art.body('Rex 2', 22)))
    stop()
  })

  it('let go signed out, changed on the phone, and it came back: it is the phone’s that is known', async () => {
    let who: string | null = 'u1'
    const first = await load()
    holds(rex(first.kinds, 'art', 11))
    const { stop } = await first.visit(() => who)
    who = null
    first.kinds.art.remove('Rex')
    await drain()
    stop()
    account.put(rex(first.kinds, 'art', 44))
    who = 'u1'
    const page = await load()
    const again = await page.visit(() => who)
    expect(page.kinds.art.names()).toEqual(['Rex'])
    who = null
    page.kinds.art.save('Rex', 22)
    await drain()
    who = 'u1'
    page.kinds.art.save('Rex', 33)
    await drain()
    expect(account.names('art')).toEqual(['Rex'])
    expect(account.body('art', 'Rex')).toEqual(jsonb(page.kinds.art.body('Rex', 33)))
    again.stop()
  })

  it('and it is still somebody else’s if the phone changed it in between', async () => {
    let who: string | null = 'u1'
    const page = await load()
    holds(rex(page.kinds, 'art', 11))
    const { stop } = await page.visit(() => who)
    who = null
    page.kinds.art.save('Rex', 22)
    await drain()
    const theirs = page.kinds.art.body('Rex', 44)
    account.put({ kind: 'art', name: 'Rex', body: theirs })
    who = 'u1'
    page.kinds.art.save('Rex', 33)
    await drain()
    expect(account.body('art', 'Rex')).toEqual(jsonb(theirs))
    expect(account.names('art')).toEqual(['Rex', 'Rex 2'])
    stop()
  })
})

describe('two tabs open on one library', () => {
  /** open another one. What a browser does in the others when a tab writes is `hears`. */
  const tab = async (who?: () => string | null) => {
    const own = new EventTarget()
    vi.stubGlobal('window', own)
    const page = await load()
    const { stop } = await page.visit(who)
    const hears = (key: string | null) =>
      own.dispatchEvent(Object.assign(new Event('storage'), { key }))
    return { ...page, stop, hears, online: () => own.dispatchEvent(new Event('online')) }
  }
  const LOOKS = 'viz_presets_v1'
  const STORE = { art: 'paint_gallery_v1', pet: 'pets_v1', song: 'inst_library_v1' } as const
  afterEach(() => vi.unstubAllGlobals())

  it('a look saved in one, and another then deleted in the other', async () => {
    const one = await tab()
    one.kinds.look.save('Warm', 1)
    await drain()
    const two = await tab()
    two.kinds.look.save('New', 2)
    one.hears(LOOKS)
    await drain()
    one.kinds.look.remove('Warm')
    await drain()
    expect(account.names('look')).toEqual(['New'])
    one.stop()
    two.stop()
  })

  it('a look deleted in each', async () => {
    const one = await tab()
    for (const [i, n] of ['Warm', 'Cold', 'Kept'].entries()) one.kinds.look.save(n, i)
    await drain()
    const two = await tab()
    two.kinds.look.remove('Warm')
    one.hears(LOOKS)
    await drain()
    one.kinds.look.remove('Cold')
    two.hears(LOOKS)
    await drain()
    expect(account.names('look')).toEqual(['Kept'])
    one.stop()
    two.stop()
  })

  it('one that has been left behind renames nothing, and takes nothing from the other', async () => {
    const one = await tab()
    net.instead = failing('library_bodies')
    account.put(rex(one.kinds, 'art', 11))
    one.kinds.art.save('Rex', 22)
    await drain()
    net.instead = working
    const two = await tab()
    two.kinds.art.save('Moon', 33)
    one.hears('paint_gallery_v1')
    await drain()
    one.online()
    await drain()
    one.stop()
    two.stop()
    const next = await tab()
    expect(next.kinds.art.names().sort()).toEqual(['Moon', 'Rex', 'Rex 2'])
    expect(account.names('art')).toEqual(['Moon', 'Rex', 'Rex 2'])
    next.stop()
  })

  it('both owe the same thing under a taken name: it is there once', async () => {
    const first = await tab()
    net.instead = () => offline
    first.kinds.pet.save('Rex', 22)
    await drain()
    first.stop()
    net.instead = working
    account.put(rex(first.kinds, 'pet', 11))
    vi.stubGlobal('window', new EventTarget())
    const one = await load()
    const two = await tab()
    await drain()
    const { stop } = await one.visit()
    await drain()
    expect(account.names('pet')).toEqual(['Rex', 'Rex 2'])
    stop()
    two.stop()
  })

  for (const kind of ['art', 'pet', 'song'] as const)
    it(`${kind}: changed in one, then in the other from the older copy, and the first saves something else`, async () => {
      const seed = await load()
      holds({ kind, name: 'Dawn', body: seed.kinds[kind].body('Dawn', 1) })
      const a = await tab()
      const b = await tab()
      if (kind === 'song') b.kinds.song.remove('Dawn')
      b.kinds[kind].save('Dawn', 2)
      await drain()
      a.hears(STORE[kind])
      if (kind === 'song') a.kinds.song.remove('Dawn')
      a.kinds[kind].save('Dawn', 3)
      await drain()
      b.hears(STORE[kind])
      b.kinds[kind].save('Moon', 4)
      await drain()
      a.stop()
      b.stop()
      ;(await tab()).stop()
      expect(calledThere(a, kind, 2)).toEqual(['Dawn'])
      expect(calledThere(a, kind, 3)).toEqual(['Dawn 2'])
      expect(calledThere(a, kind, 4)).toEqual(['Moon'])
    })

  it('the same thing to rename in both, and one of them is slow to ask which names there are', async () => {
    const first = await tab()
    net.instead = () => offline
    first.kinds.art.save('Rex', 22)
    await drain()
    first.stop()
    account.put(rex(first.kinds, 'art', 11))
    const a = await tab()
    const b = await tab()
    const letGo = holdBack('library_index')
    b.online()
    await drain()
    a.online()
    await drain()
    b.hears(STORE.art)
    letGo()
    await drain()
    expect(account.names('art')).toEqual(['Rex', 'Rex 2'])
    a.stop()
    b.stop()
  })

  it('a minion that has to move leaves its drawing, when the other tab has drawn since', async () => {
    const seed = await load()
    holds(rex(seed.kinds, 'art', 22))
    const a = await tab()
    const b = await tab()
    a.kinds.art.save('Moon', 4)
    await drain()
    b.hears(STORE.art)
    account.put(rex(b.kinds, 'pet', 11))
    b.kinds.pet.save('Rex', 22)
    await drain()
    expect(b.kinds.pet.names()).toEqual(['Rex 2'])
    expect(b.moved.renamed()).toMatchObject([{ kind: 'pet', drawingStays: true }])
    a.stop()
    b.stop()
    expect((await load()).kinds.art.names().sort()).toEqual(['Moon', 'Rex'])
  })

  it('renamed and sent by another tab, and the one left behind then saves something else', async () => {
    const a = await tab()
    account.put(rex(a.kinds, 'art', 11))
    net.instead = () => offline
    a.kinds.art.save('Rex', 22)
    await drain()
    net.instead = working
    const c = await tab()
    a.hears(STORE.art)
    a.kinds.art.save('Moon', 4)
    await drain()
    a.stop()
    c.stop()
    ;(await tab()).stop()
    expect(calledThere(a, 'art', 22)).toEqual(['Rex 2'])
  })

  it('a look changed twice in one, closed before the second went, and then changed in the other', async () => {
    const b = await tab()
    const a = await tab()
    a.kinds.look.save('Warm', 1)
    b.hears(LOOKS)
    await drain()
    net.instead = () => offline
    a.kinds.look.save('Warm', 2)
    b.hears(LOOKS)
    await drain()
    a.stop()
    net.instead = working
    b.kinds.look.save('Warm', 3)
    await drain()
    b.stop()
    expect(account.names('look')).toEqual(['Warm'])
    expect(calledThere(b, 'look', 3)).toEqual(['Warm'])
    expect(b.moved.renamed()).toEqual([])
  })

  for (const then of ['changed', 'deleted'] as const)
    it(`a look ${then} in one while the other is still sending what was made signed out`, async () => {
      const seed = await load()
      seed.kinds.look.save('Warm', 1)
      seed.kinds.art.save('Moon', 1)
      const own = new EventTarget()
      vi.stubGlobal('window', own)
      const one = await load()
      /* the drawing goes first, and is slow */
      const letGo = holdBack('library_put')
      const visit = one.visit()
      await drain()
      const two = await tab()
      if (then === 'changed') two.kinds.look.save('Warm', 2)
      else two.kinds.look.remove('Warm')
      own.dispatchEvent(Object.assign(new Event('storage'), { key: LOOKS }))
      await drain()
      letGo()
      ;(await visit).stop()
      two.stop()
      const now = then === 'changed' ? ['Warm'] : []
      expect([account.names('look'), two.kinds.look.names()]).toEqual([now, now])
      expect(calledThere(two, 'look', 2)).toEqual(now)
      expect(one.moved.renamed()).toEqual([])
    })

  it('one closed as its change lands, the other puts the older copy back, and a load', async () => {
    const seed = await load()
    holds({ kind: 'art', name: 'Dawn', body: seed.kinds.art.body('Dawn', 1) })
    const b = await tab()
    const a = await tab()
    net.instead = (fn, args) => (fn === 'library_put' ? lands(fn, args) : undefined)
    a.kinds.art.save('Dawn', 2)
    await drain()
    a.stop()
    b.hears(STORE.art)
    net.instead = working
    b.kinds.art.save('Moon', 4)
    await drain()
    b.stop()
    ;(await tab()).stop()
    expect(calledThere(a, 'art', 2)).toEqual(['Dawn'])
  })

  /* cloud.ts only comes once somebody is signed in, which can be long after Paint read its gallery */
  it('one open with nobody signed in, while the other signs in and changes the same picture', async () => {
    const seed = await load()
    holds({ kind: 'art', name: 'Dawn', body: seed.kinds.art.body('Dawn', 1) })
    ;(await tab()).stop()
    vi.resetModules()
    await import('./last')
    const gallery = await import('../draw/gallery')
    expect(gallery.gallery().map((x) => x.name)).toEqual(['Dawn'])
    /* what the other one leaves: its picture on the account, and a note of having sent it */
    account.put({ kind: 'art', name: 'Dawn', body: seed.kinds.art.body('Dawn', 2) })
    const { printOf } = await import('./print')
    const sent = printOf({ kind: 'art', body: seed.kinds.art.body('Dawn', 2) })
    store.set('library.last.v1', JSON.stringify({ who: 'u1', prints: { 'art:dawn': sent } }))
    const cloud = await import('./cloud')
    const sync = await cloud.syncLibrary('u1')
    const stop = cloud.watchLibrary(() => 'u1', { uid: 'u1', ...sync })
    gallery.saveArt(drawing('Dawn', 3))
    await drain()
    stop()
    expect(calledThere(seed, 'art', 2)).toEqual(['Dawn'])
    expect(calledThere(seed, 'art', 3)).toEqual(['Dawn 2'])
  })

  it('one picture changed in both, with no network: both changes are kept', async () => {
    const one = await tab()
    account.put({ kind: 'art', name: 'Dawn', body: one.kinds.art.body('Dawn', 1) })
    one.stop()
    const a = await tab()
    const b = await tab()
    net.instead = () => offline
    a.kinds.art.save('Dawn', 2)
    await drain()
    b.kinds.art.save('Dawn', 3)
    await drain()
    b.stop()
    net.instead = working
    a.online()
    await drain()
    a.stop()
    /* one load to see that they differ, and the one after it to have both */
    ;(await tab()).stop()
    const next = await tab()
    const of = (shade: number) => jsonb(next.kinds.art.body('Dawn', shade))
    expect(account.body('art', 'Dawn')).toEqual(of(2))
    expect(next.kinds.art.names().sort()).toEqual(['Dawn', 'Dawn 2'])
    expect(account.names('art')).toEqual(['Dawn', 'Dawn 2'])
    next.stop()
  })
})

describe('two members taking turns in one browser', () => {
  /* one library here for both of them, and an account each */
  const turns = (...rows: Row[]) => {
    let who: string | null = 'ann'
    const has = { ann: accountOf(...rows), bo: accountOf() }
    const now = (w: 'ann' | 'bo' | null) => {
      who = w
      if (w) net.account = account = has[w]
    }
    now('ann')
    return { now, who: () => who }
  }
  const own = async () => {
    const page = await load()
    return rex(page.kinds, 'pet', 1)
  }

  for (const then of ['edit', 'delete'] as const)
    it(`one still owes the ${then} of a Rex, and the other saves a Rex of their own`, async () => {
      const { now, who } = turns(await own())
      const one = await load()
      const a = await one.visit(who)
      net.instead = () => offline
      if (then === 'edit') one.kinds.pet.save('Rex', 2)
      else one.kinds.pet.remove('Rex')
      await drain()
      now(null)
      a.stop()
      net.instead = working
      now('bo')
      const two = await load()
      const b = await two.visit(who)
      two.kinds.pet.save('Rex', 33)
      await drain()
      expect(calledThere(one, 'pet', 33)).toEqual([two.kinds.pet.names()[0]])
      b.stop()
      now('ann')
      const back = await load()
      ;(await back.visit(who)).stop()
      expect(calledThere(one, 'pet', 1)).toEqual(['Rex'])
    })

  for (const why of ['is refused', 'gets no answer'] as const)
    for (const then of ['deletes', 'changes'] as const)
      it(`one draws over the other’s, which ${why}, and she ${then} what she then sees: hers stays`, async () => {
        const { now, who } = turns(await own())
        ;(await (await load()).visit(who)).stop()
        now('bo')
        net.instead = (fn) =>
          fn !== 'library_put' ? undefined : why === 'is refused' ? full : offline
        const his = await load()
        const b = await his.visit(who)
        his.kinds.pet.save('Rex', 2)
        await drain()
        b.stop()
        expect(account.names('pet')).toEqual([])
        net.instead = working
        now('ann')
        const hers = await load()
        const a = await hers.visit(who)
        if (then === 'deletes') hers.kinds.pet.remove('Rex')
        else hers.kinds.pet.save('Rex', 3)
        await drain()
        expect(calledThere(hers, 'pet', 1)).toEqual(['Rex'])
        a.stop()
      })

  it('and the same with no page load in between', async () => {
    const { now, who } = turns(await own())
    const page = await load()
    const { stop } = await page.visit(who)
    now('bo')
    net.instead = failing('library_put')
    page.kinds.pet.save('Rex', 2)
    await drain()
    net.instead = working
    now('ann')
    page.kinds.pet.remove('Rex')
    await drain()
    expect(calledThere(page, 'pet', 1)).toEqual(['Rex'])
    stop()
  })

  describe('with two tabs open since the first of them', () => {
    afterEach(() => vi.unstubAllGlobals())
    const start = async () => {
      const { now, who } = turns()
      const tab = async () => {
        const own = new EventTarget()
        vi.stubGlobal('window', own)
        const page = await load()
        const { stop } = await page.visit(who)
        const hears = () =>
          own.dispatchEvent(Object.assign(new Event('storage'), { key: 'paint_gallery_v1' }))
        return { ...page, stop, hears, online: () => own.dispatchEvent(new Event('online')) }
      }
      const [one, two] = [await tab(), await tab()]
      one.kinds.art.save('Rex', 1)
      two.hears()
      await drain()
      now('bo')
      return { one, two, tab }
    }

    it('what the second owes from one is not sent from the other, which still has the first’s', async () => {
      const { one, two, tab } = await start()
      net.instead = (fn, a) => (fn === 'library_put' && a.p_kind === 'art' ? full : undefined)
      two.kinds.art.save('Rex', 2)
      one.hears()
      await drain()
      two.stop()
      net.instead = working
      one.kinds.look.save('Warm', 5)
      await drain()
      one.stop()
      expect(account.names('look')).toEqual(['Warm'])
      ;(await tab()).stop()
      expect([calledThere(one, 'art', 1), calledThere(one, 'art', 2)]).toEqual([[], ['Rex']])
    })

    it('and it is still owed, for the next load to send', async () => {
      const { one, two, tab } = await start()
      two.kinds.art.save('Rex', 2)
      one.hears()
      await drain()
      expect(calledThere(one, 'art', 2)).toEqual(['Rex'])
      net.instead = () => offline
      two.kinds.art.save('Rex', 3)
      one.hears()
      await drain()
      two.stop()
      net.instead = working
      one.kinds.look.save('Warm', 5)
      await drain()
      one.stop()
      ;(await tab()).stop()
      expect(calledThere(one, 'art', 3)).toEqual(['Rex'])
    })

    it('nor does an older one, changed there, go over the newer', async () => {
      const { one, two, tab } = await start()
      two.kinds.art.save('Rex', 2)
      one.hears()
      await drain()
      net.instead = () => offline
      two.kinds.art.save('Rex', 3)
      one.hears()
      await drain()
      net.instead = working
      one.online()
      await drain()
      two.online()
      await drain()
      expect(calledThere(one, 'art', 3)).toEqual(['Rex'])
      one.kinds.art.save('Rex', 4)
      await drain()
      one.stop()
      two.stop()
      ;(await tab()).stop()
      expect(calledThere(one, 'art', 3)).toEqual(['Rex'])
    })
  })

  it('and in one visit, when the first signs out before the account has answered', async () => {
    const { now, who } = turns(await own())
    const page = await load()
    const { stop } = await page.visit(who)
    const letGo = holdBack('library_bodies')
    page.kinds.pet.save('Rex', 2)
    await drain()
    now(null)
    letGo()
    await drain()
    now('bo')
    page.kinds.pet.save('Rex', 33)
    await drain()
    now('ann')
    page.kinds.look.save('Warm', 1)
    await drain()
    stop()
    expect(calledThere(page, 'pet', 1)).toEqual(['Rex'])
  })

  it('what was said about one account is not said to the next, and is still there for the first', async () => {
    const { now, who } = turns(await own())
    const page = await load()
    net.instead = failing('library_bodies')
    const { stop } = await page.visit(who)
    page.kinds.pet.save('Rex', 22)
    await drain()
    net.instead = working
    page.kinds.look.save('Warm', 1)
    await drain()
    expect(page.moved.renamed()).toHaveLength(1)
    now(null)
    page.moved.renamedAccount('ann')
    expect(page.moved.renamed()).toHaveLength(1)
    now('bo')
    page.moved.renamedAccount('bo')
    expect(page.moved.renamed()).toEqual([])
    /* but what Paint has open is still called something else */
    expect(page.moved.nowCalledSince(0, 'Rex')).toBe('Rex 2')
    page.moved.noteRenamed([{ kind: 'look', from: 'Dusk', to: 'Dusk 2' }], 'bo')
    expect(page.moved.renamed().map((r) => r.from)).toEqual(['Dusk'])
    page.moved.putAwayRenamed()
    expect(page.moved.renamed()).toEqual([])
    page.moved.renamedAccount('ann')
    expect(page.moved.renamed().map((r) => r.from)).toEqual(['Rex'])
    stop()
  })
})

describe('what this browser remembers of the account, when the thing itself is not here', () => {
  /** the account's Rex came in on an earlier visit, and there was no room to write it down */
  const noRoom = async () => {
    const first = await load()
    holds(rex(first.kinds, 'pet', 11))
    store.set('something', 'x'.repeat(5000))
    room(200)
    ;(await first.visit()).stop()
    expect(first.pets.petsSaved()).toBe(false)
    const page = await load()
    expect(page.kinds.pet.names()).toEqual([])
    return page
  }

  it('a full disk, and a new Rex saved while the page is still loading', async () => {
    const page = await noRoom()
    const letGo = holdBack('library_bodies')
    const visit = page.visit()
    await drain()
    page.kinds.pet.save('Rex', 22)
    letGo()
    ;(await visit).stop()
    expect(calledThere(page, 'pet', 11)).toEqual(['Rex'])
  })

  it('a full disk, and the list does not load', async () => {
    const page = await noRoom()
    net.instead = failing('library_index')
    const { stop } = await page.visit()
    net.instead = working
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect(calledThere(page, 'pet', 11)).toEqual(['Rex'])
    stop()
  })

  it('let go with nobody signed in, and a new one saved after', async () => {
    let who: string | null = 'u1'
    const page = await load()
    holds(rex(page.kinds, 'pet', 11))
    const { stop } = await page.visit(() => who)
    who = null
    page.kinds.pet.remove('Rex')
    await drain()
    who = 'u1'
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect(calledThere(page, 'pet', 11)).toEqual(['Rex'])
    expect(calledThere(page, 'pet', 22)).toEqual(['Rex 2'])
    stop()
  })

  for (const then of ['edited', 'deleted'] as const)
    it(`a full disk: the newest got to the account and not to this disk, and the older one is ${then}`, async () => {
      const page = await load()
      holds(rex(page.kinds, 'pet', 11))
      const { stop } = await page.visit()
      room(20)
      const more = [1, 2, 3].flatMap((s) => drawing('Rex', s).strokes)
      page.pets.savePet('Rex', { ...drawing('Rex', 22), strokes: more })
      expect(page.pets.petsSaved()).toBe(false)
      await drain()
      stop()
      const newest = account.body('pet', 'Rex')
      expect(newest).not.toEqual(jsonb(page.kinds.pet.body('Rex', 11)))
      vi.stubGlobal('localStorage', fakeStorage)
      const next = await load()
      const again = await next.visit()
      if (then === 'edited') next.kinds.pet.save('Rex', 33)
      else next.kinds.pet.remove('Rex')
      await drain()
      expect(account.body('pet', 'Rex')).toEqual(newest)
      again.stop()
    })

  it('a full disk, and the tab closed as the newest landed: the next load has the older one', async () => {
    const page = await load()
    holds({ kind: 'art', name: 'Dawn', body: page.kinds.art.body('Dawn', 1) })
    const { stop } = await page.visit()
    vi.stubGlobal('localStorage', {
      ...fakeStorage,
      setItem: (k: string, v: string) => {
        if (k === 'paint_gallery_v1') throw new Error('QuotaExceededError')
        store.set(k, v)
      },
    })
    net.instead = lands
    page.kinds.art.save('Dawn', 2)
    await drain()
    stop()
    net.instead = working
    vi.stubGlobal('localStorage', fakeStorage)
    ;(await (await load()).visit()).stop()
    expect(calledThere(page, 'art', 2)).toEqual(['Dawn'])
  })
})

describe('a tab closed, or a name taken again, before the new name has landed', () => {
  it('the new name is written down before anything else is asked', async () => {
    const page = await load()
    const { stop } = await page.visit()
    account.put(rex(page.kinds, 'look', 11))
    net.instead = failing('library_bodies')
    page.kinds.look.save('Rex', 22)
    page.kinds.art.save('Moon', 1)
    await drain()
    /* it is back, and slow: what the account has under Moon is not known when the tab is closed */
    net.instead = (fn, args) =>
      fn === 'library_bodies' && (args.p_slots as Row[])[0].name === 'Moon'
        ? new Promise<never>(() => {})
        : undefined
    page.kinds.pet.save('Bob', 5)
    await drain()
    expect(page.kinds.look.names()).toEqual(['Rex 2'])
    stop()
    /* and the phone makes a "Rex 2" of its own */
    account.put({ kind: 'look', name: 'Rex 2', body: page.kinds.look.body('Rex 2', 3) })
    net.instead = working
    ;(await (await load()).visit()).stop()
    expect(calledThere(page, 'look', 22)).toEqual(['Rex 2 2'])
  })

  const waiting = async () => {
    const page = await load()
    holds(rex(page.kinds, 'art', 22))
    const { stop } = await page.visit()
    account.put(rex(page.kinds, 'pet', 11))
    net.instead = failing('library_put')
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect(page.kinds.art.names()).toEqual(['Rex 2'])
    return { page, stop }
  }

  it('the new name is taken too, and the library is full: the old one is still there', async () => {
    const { page, stop } = await waiting()
    account.put({ kind: 'art', name: 'Rex 2', body: page.kinds.art.body('Rex 2', 3) })
    net.instead = (fn) => (fn === 'library_put' ? full : undefined)
    page.kinds.look.save('nudge', 1)
    await drain()
    expect(calledThere(page, 'art', 22)).toEqual(['Rex'])
    net.instead = working
    page.kinds.look.remove('nudge')
    page.kinds.look.save('again', 1)
    await drain()
    stop()
    ;(await (await load()).visit()).stop()
    expect(calledThere(page, 'art', 22)).toEqual(['Rex 2 2'])
  })

  it('another is made under the old name and deleted: the first is still there', async () => {
    const { page, stop } = await waiting()
    page.kinds.art.save('Rex', 4)
    page.kinds.art.remove('Rex')
    await drain()
    expect(calledThere(page, 'art', 22)).toEqual(['Rex'])
    stop()
  })
})

describe('what is deleted, and what is not', () => {
  it('one deleted while an earlier visit’s delete is being sent does not come back', async () => {
    const first = await load()
    holds(
      { kind: 'art', name: 'Ant', body: first.kinds.art.body('Ant', 1) },
      { kind: 'art', name: 'Dawn', body: first.kinds.art.body('Dawn', 2) },
    )
    const before = await first.visit()
    net.instead = () => offline
    first.kinds.art.remove('Ant')
    await drain()
    before.stop()
    const page = await load()
    const letGo = holdBack('library_drop')
    const visit = page.visit()
    await drain()
    page.kinds.art.remove('Dawn')
    letGo()
    const { stop } = await visit
    expect([page.kinds.art.names(), account.names('art')]).toEqual([[], []])
    stop()
  })

  it('one made and deleted before the account heard is not asked for', async () => {
    const page = await load()
    const { stop } = await page.visit()
    net.instead = () => offline
    page.kinds.art.save('Rex', 22)
    await drain()
    page.kinds.art.remove('Rex')
    await drain()
    net.instead = working
    page.kinds.look.save('nudge', 1)
    await drain()
    expect(calls('library_drop')).toEqual([])
    expect(store.get('library.outbox.v1:u1')).toBeUndefined()
    stop()
  })

  it('a minion let go while its drawing is being sent is never sent', async () => {
    const page = await load()
    const { stop } = await page.visit()
    const letGo = holdBack('library_put')
    page.kinds.art.save('Rex', 22)
    page.kinds.pet.save('Rex', 22)
    await drain()
    page.kinds.pet.remove('Rex')
    letGo()
    await drain()
    expect([account.names('art'), account.names('pet')]).toEqual([['Rex'], []])
    stop()
  })

  it('the park records, when this site’s data was cleared, are not', async () => {
    const page = await load()
    const { stop } = await page.visit()
    page.records.recordWin('Grub', 40, 1)
    await drain()
    const theirs = account.body('wins', 'park')
    expect(theirs).toBeTruthy()
    store.clear()
    /* the page that opens next has none, and is told of a change before it has read the account's */
    const next = await load()
    next.records.recordWin('Newt', 60, 3)
    vi.stubGlobal('localStorage', { ...fakeStorage, getItem: () => null, setItem: () => {} })
    const again = await next.visit()
    next.kinds.art.save('Dawn', 1)
    await drain()
    expect(calls('library_drop')).toEqual([])
    expect(JSON.stringify(account.body('wins', 'park'))).toContain('Grub')
    stop()
    again.stop()
  })

  it('what is owed is written down again when the site’s data was cleared under it', async () => {
    const page = await load()
    const { stop } = await page.visit()
    net.instead = () => offline
    page.kinds.art.save('Dawn', 1)
    await drain()
    store.clear()
    page.kinds.art.save('Dusk', 2)
    await drain()
    stop()
    const owed = store.get('library.outbox.v1:u1') ?? ''
    expect([owed.includes('Dawn'), owed.includes('Dusk')]).toEqual([true, true])
  })

  it('but not a rename’s old name: what took the new one may have gone with the rest', async () => {
    const page = await load()
    holds({ kind: 'song', name: 'Tune', body: page.kinds.song.body('Tune', 1) })
    const { stop } = await page.visit()
    net.instead = () => offline
    page.songs.renameInLibrary(page.songs.library()[0].id, 'Hum')
    await drain()
    store.clear()
    page.kinds.look.save('Warm', 1)
    await drain()
    stop()
    net.instead = working
    const next = await load()
    ;(await next.visit()).stop()
    expect(account.names('song')).toEqual(['Tune'])
  })
})

describe('somebody else signs in on this tab', () => {
  it('while the question about one is out: the answer was about the other account', async () => {
    const page = await load()
    let who: string | null = 'u1'
    const { stop } = await page.visit(() => who)
    let letGo!: () => void
    const wait = new Promise<void>((r) => (letGo = r))
    let first = true
    net.instead = async (fn) => {
      if (fn !== 'library_bodies' || !first) return undefined
      first = false
      await wait
      return { data: [], error: null }
    }
    page.kinds.pet.save('Rex', 22)
    await drain()
    who = 'u2'
    const theirs = page.kinds.pet.body('Rex', 11)
    holds({ kind: 'pet', name: 'Rex', body: theirs })
    letGo()
    await drain()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(theirs))
    expect(calls('library_put')).toEqual([])
    stop()
  })

  it('between two of them: the second is not sent', async () => {
    const page = await load()
    let who: string | null = 'u1'
    const { stop } = await page.visit(() => who)
    const letGo = holdBack('library_put')
    page.kinds.look.save('One', 22)
    page.kinds.look.save('Two', 23)
    await drain()
    who = 'u2'
    holds()
    letGo()
    await drain()
    /* the one that was already on its way */
    expect(account.names('look')).toEqual(['One'])
    stop()
  })

  it('while the first one’s sync is out: what they make, change and delete is theirs', async () => {
    let who: string | null = 'u1'
    const page = await load()
    page.kinds.art.save('Old', 1)
    page.kinds.art.save('Gone', 2)
    const letGo = holdBack('library_index')
    const visit = page.visit(() => who)
    await drain()
    who = 'u2'
    holds(
      { kind: 'art', name: 'Old', body: page.kinds.art.body('Old', 1) },
      { kind: 'art', name: 'Gone', body: page.kinds.art.body('Gone', 2) },
    )
    page.kinds.art.save('Old', 5)
    page.kinds.art.remove('Gone')
    page.kinds.art.save('Mine', 33)
    letGo()
    const { stop } = await visit
    expect(account.names('art')).toEqual(['Mine', 'Old'])
    expect(account.body('art', 'Old')).toEqual(jsonb(page.kinds.art.body('Old', 5)))
    stop()
  })
})

describe('and a few that are easy to get wrong', () => {
  it('two songs of one name both take the new one, and what is there stays', async () => {
    const { page, stop } = await blind((k) => [rex(k, 'song', 11)])
    page.kinds.song.save('Rex', 22)
    page.kinds.song.save('Rex', 33)
    await drain()
    expect(page.kinds.song.names()).toEqual(['Rex 2', 'Rex 2'])
    expect(account.names('song')).toEqual(['Rex', 'Rex 2'])
    expect(account.body('song', 'Rex')).toEqual(jsonb(page.kinds.song.body('Rex', 11)))
    stop()
  })

  it('capitals do not make it a different thing', async () => {
    const { page, stop } = await blind((k) => [rex(k, 'art', 22)])
    page.kinds.art.save('rex', 22)
    await drain()
    /* one thing, called what it was called last */
    expect([account.names('art'), page.kinds.art.names()]).toEqual([['rex'], ['rex']])
    expect(calls('library_put')).toHaveLength(1)
    stop()
  })

  it('a request that throws is no answer either', async () => {
    const { page, stop } = await blind((k) => [rex(k, 'pet', 11)])
    net.instead = (fn) => {
      if (fn === 'library_bodies') throw new Error('gone')
      return undefined
    }
    page.kinds.pet.save('Rex', 22)
    await drain()
    expect(account.body('pet', 'Rex')).toEqual(jsonb(page.kinds.pet.body('Rex', 11)))
    expect(calls('library_put')).toEqual([])
    stop()
  })

  it('a look is not lost to a rename when the disk is full to the last character', async () => {
    const page = await load()
    holds(rex(page.kinds, 'look', 11))
    net.instead = failing('library_index', 'library_bodies')
    const { stop } = await page.visit()
    page.kinds.look.save('Rex', 22)
    await drain()
    net.instead = working
    room(0)
    page.gallery.saveArt(drawing('nudge', 1))
    await drain()
    expect(page.looks.readPresets().map((p) => p.s)).toEqual([page.kinds.look.body('Rex', 22)])
    expect(account.body('look', 'Rex')).toEqual(jsonb(page.kinds.look.body('Rex', 11)))
    stop()
  })

  it('what your own creatures have done is not sent without theirs, and goes once there is room', async () => {
    const before = await load()
    before.records.recordWin('Grub', 40, 1)
    for (let i = 0; i < 9; i++) before.records.recordFought('Rex')
    const theirs = { v: 2, beat: before.records.packWins(), fought: before.records.packFought() }
    store.clear()
    holds({ kind: 'wins', name: 'park', body: theirs })
    const page = await load()
    page.records.recordFought('Bob')
    vi.stubGlobal('localStorage', {
      ...fakeStorage,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    })
    const { stop } = await page.visit()
    expect(account.body('wins', 'park')).toEqual(jsonb(theirs))

    vi.stubGlobal('localStorage', fakeStorage)
    page.records.recordWin('Moth', 60, 3)
    await drain()
    const now = account.body('wins', 'park') as Record<'beat' | 'fought', Array<{ name: string }>>
    expect(now.beat.map((w) => w.name).sort()).toEqual(['Grub', 'Moth'])
    expect(now.fought.map((w) => w.name).sort()).toEqual(['Bob', 'Rex'])
    stop()
  })
})
