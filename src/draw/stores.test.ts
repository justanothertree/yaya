import { beforeEach, describe, expect, it, vi } from 'vitest'
import { packDrawing, packForAccount, type Drawing, type Stroke } from './strokes'
import { ACCOUNT_ITEM_BYTES, bodyBytes } from '../library/kept'
import type { MapDoc } from '../park/mapDoc'
import { WALK } from './__fixtures__/walk'
import { freeName } from './shot'

/**
 * The two stores that hold what people have actually made.
 *
 * ⚠️ EVERY OTHER MODULE CAN BE WRONG AND BE FIXED; THESE CAN BE WRONG AND TAKE SOMEBODY'S WORK
 * WITH THEM. Both carry a recorded bug in their own comments: keeping under a name that already
 * exists has to REPLACE, and it used to prepend — so finishing a minion three times left one
 * creature and three copies of its drawing. "Measured: three keeps of one name gave three
 * gallery entries and one minion."
 *
 * ⚠️ AND BOTH RE-VALIDATE ON THE WAY OUT AS WELL AS IN, because localStorage is editable by
 * anything on this origin: what a trusted path wrote is not necessarily what comes back.
 *
 * ⚠️ A FRESH MODULE PER TEST, because each store caches. Once `gallery()` has read, it never
 * reads again — so a test that wrote through the back door would be talking to a stale cache.
 * vi.resetModules plus a dynamic import is the only honest way to ask these anything twice.
 */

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

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', fakeStorage)
  vi.resetModules()
})

const stroke = (over: Partial<Stroke> = {}): Stroke => ({
  t: 'brush',
  c: '#4a7c3f',
  a: 1,
  w: 0.03,
  p: [0.3, 0.3, 0.7, 0.7],
  ...over,
})

const art = (name: string): Drawing => ({
  v: 1,
  name,
  ratio: 1,
  bg: null,
  strokes: [stroke()],
})

/* ⚠️ the shape readSong actually wants — layers with a note that is ON, since songNotes
   counts those and refuses a song with none. Guessed wrong once; read songFile.ts for it. */
const aSong = (name: string) => ({
  v: 1,
  name,
  bpm: 120,
  bars: 1,
  layers: [
    {
      instrument: 'pad',
      muted: false,
      len: 2,
      fx: {},
      events: [
        { t: 0, midi: 60, on: true },
        { t: 0.5, midi: 60, on: false },
      ],
    },
  ],
})

const mapDoc = (name: string): MapDoc => ({
  v: 1,
  name,
  palette: [art('rock')],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
})

const theGallery = () => import('./gallery')
const theMaps = () => import('../park/maps')

describe('the gallery', () => {
  it('starts empty and keeps what you give it', async () => {
    const g = await theGallery()
    expect(g.gallery()).toEqual([])
    expect(g.saveArt(art('Clawbert'))).toBeTruthy()
    expect(g.gallery().map((a) => a.name)).toEqual(['Clawbert'])
  })

  /**
   * ⚠️ THE RECORDED BUG. Three keeps of one name gave three gallery entries and one minion,
   * which is the two stores disagreeing about what a name means — and it matters most exactly
   * where both are written at once, because finishing a minion saves to both.
   */
  it('and keeping the same name again replaces rather than piling up', async () => {
    const g = await theGallery()
    g.saveArt(art('Flappy'))
    g.saveArt(art('Flappy'))
    g.saveArt(art('Flappy'))
    expect(g.gallery()).toHaveLength(1)
  })

  /* ⚠️ "Flappy" and "flappy" are one picture to everybody except a string comparison */
  it('and it does not care about capitals', async () => {
    const g = await theGallery()
    g.saveArt(art('Flappy'))
    g.saveArt(art('FLAPPY'))
    g.saveArt(art('flappy'))
    expect(g.gallery()).toHaveLength(1)
  })

  /* ⚠️ through the store, because the store is what trims a name and what fills in a blank one: " 2"
     took the place of "2" here, and "" took the place of "Untitled" */
  it('and a shot with a blank name takes the place of nothing you have', async () => {
    const g = await theGallery()
    const two = g.saveArt(art('2'))!
    const untitled = g.saveArt(art(''))!
    const names = () => g.gallery().map((a) => a.name)
    g.saveArt(art(freeName('', names())))
    g.saveArt(art(freeName('', ['', ...names()])))
    expect(names()).toEqual(['Shot 2', 'Shot', 'Untitled', '2'])
    /* the same two pictures, and not new ones under their names */
    expect(g.gallery().map((a) => a.id)).toEqual(expect.arrayContaining([two.id, untitled.id]))
  })

  it('but two different names are two pictures', async () => {
    const g = await theGallery()
    g.saveArt(art('one'))
    g.saveArt(art('two'))
    expect(g.gallery()).toHaveLength(2)
  })

  it('and the newest is at the front', async () => {
    const g = await theGallery()
    g.saveArt(art('older'))
    g.saveArt(art('newer'))
    expect(g.gallery()[0].name).toBe('newer')
  })

  it('and refuses a drawing with nothing on it', async () => {
    const g = await theGallery()
    expect(g.saveArt({ ...art('empty'), strokes: [] })).toBeNull()
    expect(g.gallery()).toEqual([])
  })

  it('and taking one out leaves the others', async () => {
    const g = await theGallery()
    const keep = g.saveArt(art('keep'))!
    g.saveArt(art('bin'))
    const bin = g.gallery().find((a) => a.name === 'bin')!
    g.removeArt(bin.id)
    expect(g.gallery().map((a) => a.name)).toEqual(['keep'])
    expect(g.gallery()[0].id).toBe(keep.id)
  })

  it('and survives a reload, because it actually wrote something down', async () => {
    const g = await theGallery()
    g.saveArt(art('Persist'))
    vi.resetModules()
    const again = await theGallery()
    expect(again.gallery().map((a) => a.name)).toEqual(['Persist'])
  })

  /* ⚠️ through the module's own disk and a fresh copy of it, or this only asks the cache */
  it('and a picture comes back after a reload with its holds and its guide layers', async () => {
    const g = await theGallery()
    expect(g.saveArt(WALK)).not.toBeNull()
    vi.resetModules()
    const again = await theGallery()
    expect(again.gallery()).toHaveLength(1)
    expect(again.gallery()[0].art).toEqual(WALK)
  })

  /* ⚠️ the file is your own copy, so it keeps the sketch — and a restore onto an empty browser is
     exactly when somebody finds out what a backup left behind */
  it('and so does one put back from a backup file', async () => {
    ;(await theGallery()).saveArt(WALK)
    const file = JSON.parse(JSON.stringify((await import('../backup')).makeBackup()))
    store.clear()
    vi.resetModules()
    expect((await import('../backup')).restoreBackup(file).art).toBe(1)
    expect((await theGallery()).gallery()[0].art).toEqual(WALK)
  })

  /* ⚠️ a minion is drawn on other people's screens, in the park and on a profile */
  it('and a minion made from it has the holds and no guide layer at all', async () => {
    const m = await import('../pets/pets')
    const pet = m.savePet('Walker', WALK)!
    expect(pet.art.holds).toEqual({ '0': 3, '2': 2 })
    expect(pet.art.guide).toBeUndefined()
    for (const sent of [m.packPet(pet), m.packPetForAccount(pet)])
      expect(JSON.stringify(sent)).not.toMatch(/secret plan|sketch|horizon/)
    expect(store.get('pets_v1')).not.toMatch(/secret plan|sketch|horizon/)
  })

  /* a sketch is not a picture yet: the draft keeps it, and Keep says there is nothing to keep */
  it('and a page with only a guide layer on it is not a picture to keep', async () => {
    const g = await theGallery()
    expect(g.saveArt({ ...WALK, strokes: [] })).toBeNull()
    expect(g.keepTrouble()).toBe('empty')
  })

  /**
   * ⚠️ VALIDATED ON THE WAY OUT, which is the rule this file states and the reason it states
   * it. Anything on this origin can write to localStorage, so what comes back is not
   * necessarily what a trusted path put there.
   */
  it('and shrugs off rubbish somebody else wrote into storage', async () => {
    store.set('paint_gallery_v1', 'not json at all')
    expect((await theGallery()).gallery()).toEqual([])
    vi.resetModules()
    store.set('paint_gallery_v1', JSON.stringify({ not: 'an array' }))
    expect((await theGallery()).gallery()).toEqual([])
    vi.resetModules()
    store.set('paint_gallery_v1', JSON.stringify([1, 'two', null, { art: 'nope' }]))
    expect((await theGallery()).gallery()).toEqual([])
  })

  it('and tells whoever is listening that something changed', async () => {
    const g = await theGallery()
    let told = 0
    const stop = g.subscribeGallery(() => told++)
    g.saveArt(art('a'))
    g.saveArt(art('b'))
    expect(told).toBe(2)
    stop()
    g.saveArt(art('c'))
    expect(told).toBe(2)
  })

  /**
   * ⚠️ A FULL QUOTA NO LONGER PASSES IN SILENCE. `write` still catches — a keep that
   * threw would be worse than one that half-works — but "it stays for this visit" is only an
   * acceptable bargain if somebody is told it is the bargain they got.
   */
  it('and when storage is full it keeps going, and says the work is only in memory', async () => {
    const g = await theGallery()
    expect(g.gallerySaved()).toBe(true)
    vi.stubGlobal('localStorage', {
      ...fakeStorage,
      setItem: () => {
        throw new Error('quota')
      },
    })
    expect(() => g.saveArt(art('doomed'))).not.toThrow()
    expect(g.gallery(), 'it is there for this visit').toHaveLength(1)
    expect(store.get('paint_gallery_v1'), 'nothing was written down').toBeUndefined()
    expect(g.gallerySaved(), 'and the room can find out').toBe(false)
  })

  it('and says so again once a write does land', async () => {
    const g = await theGallery()
    vi.stubGlobal('localStorage', {
      ...fakeStorage,
      setItem: () => {
        throw new Error('quota')
      },
    })
    g.saveArt(art('doomed'))
    expect(g.gallerySaved()).toBe(false)
    vi.stubGlobal('localStorage', fakeStorage)
    g.saveArt(art('fine'))
    expect(g.gallerySaved()).toBe(true)
  })

  /**
   * ⚠️ PACKED ON DISK, WHICH IS WORTH ABOUT 1.75x. The store's only limit is a COUNT,
   * so how much room 120 drawings need is decided entirely by how they are spelled. Measured on
   * a realistic creature rather than asserted as a constant, because the ratio is a property of
   * the format rather than a number anybody chose.
   */
  it('and writes drawings packed, which is most of the room it needs', async () => {
    const g = await theGallery()
    const big: Drawing = {
      ...art('Clawbert'),
      strokes: Array.from({ length: 200 }, (_, i) =>
        stroke({
          l: i % 3,
          p: Array.from({ length: 80 }, (_, j) => +Math.abs(Math.sin(i * 7 + j)).toFixed(4)),
        }),
      ),
      layers: ['body', 'wing', 'head'],
    }
    g.saveArt(big)
    const onDisk = store.get('paint_gallery_v1')!.length
    const readable = JSON.stringify([{ id: 'x', at: 0, art: big }]).length
    expect(onDisk).toBeLessThan(readable * 0.75)
  })

  it('and still reads back everything it packed', async () => {
    const g = await theGallery()
    const d: Drawing = {
      ...art('Detailed'),
      bg: '#112233',
      layers: ['body', 'wing'],
      strokes: [stroke({ l: 0, k: 6, e: 2, a: 0.42 }), stroke({ l: 1, t: 'text', x: 'hi' })],
    }
    g.saveArt(d)
    vi.resetModules()
    const back = (await theGallery()).gallery()[0].art
    expect(back.name).toBe('Detailed')
    expect(back.bg).toBe('#112233')
    expect(back.layers).toEqual(['body', 'wing'])
    expect(back.strokes[0].k).toBe(6)
    expect(back.strokes[0].e).toBe(2)
    expect(back.strokes[0].a).toBeCloseTo(0.42, 2)
    expect(back.strokes[1].x).toBe('hi')
  })

  /**
   * ⚠️ AND A GALLERY WRITTEN THE OLD WAY STILL OPENS. readDrawing has always taken both
   * forms, which is the whole reason this was a change rather than a migration — but "whole
   * reason" is a claim, and this is the test of it.
   */
  it('and opens a gallery written the readable way, before any of this', async () => {
    const old = art('Ancient')
    store.set(
      'paint_gallery_v1',
      JSON.stringify([{ id: 'old-1', name: 'Ancient', at: 1, art: old }]),
    )
    const back = (await theGallery()).gallery()
    expect(back).toHaveLength(1)
    expect(back[0].name).toBe('Ancient')
    expect(back[0].art.strokes.length).toBeGreaterThan(0)
  })

  /**
   * ⚠️ A CACHE THAT MAKES ROOM IS A CACHE THAT DELETES, AND THIS ONE REACHED THE ACCOUNT.
   * `write` used to `slice(0, MAX_ITEMS)`, so keeping a 121st picture dropped the oldest out of
   * the list without a word. That is bad on its own; what makes it data loss is that this store
   * is SYNCED. library/cloud.ts watchLibrary compares localRows() against the previous snapshot
   * and sends `library_drop` for every slot that has gone, because while it is watching, "gone
   * from here" can only mean somebody deleted it — the one thing a cold sync cannot establish
   * and the reason sync itself never deletes. An eviction is indistinguishable from a deletion,
   * so the browser tidying up took the real copy off the account with it.
   *
   * So the test is not "the cap holds". It is that NOTHING THAT WAS THERE HAS GONE, which is
   * the precondition watchLibrary reads.
   */
  it('and a keep past the cap is refused rather than made room for', async () => {
    const g = await theGallery()
    for (let i = 0; i < g.GALLERY_LIMIT.items; i++) g.saveArt(art(`pic ${i}`))
    expect(g.gallery()).toHaveLength(g.GALLERY_LIMIT.items)

    const before = g.gallery().map((a) => a.name)
    expect(g.saveArt(art('one too many')), 'it should not have been kept').toBeNull()
    expect(g.keepTrouble()).toBe('full')
    expect(
      g.gallery().map((a) => a.name),
      'something disappeared, and a sync would drop it',
    ).toEqual(before)
    expect(before, 'the oldest is the one eviction used to take').toContain('pic 0')
  })

  it('and replacing a name you already have still works when it is full', async () => {
    const g = await theGallery()
    for (let i = 0; i < g.GALLERY_LIMIT.items; i++) g.saveArt(art(`pic ${i}`))
    const again = g.saveArt({ ...art('pic 7'), bg: '#123456' })
    expect(again, 'replacing takes no new room').not.toBeNull()
    expect(g.gallery()).toHaveLength(g.GALLERY_LIMIT.items)
    expect(g.gallery().find((a) => a.name === 'pic 7')!.art.bg).toBe('#123456')
  })

  /**
   * ⚠️ AND A BUDGET IN BYTES, because a count decides nothing about room. 120 items was
   * the only limit this store had, so how much of the origin it could take was settled entirely
   * by how the items were spelled — measured, 120 detailed creatures is 7.9MB packed against a
   * typical five-megabyte quota.
   */
  it('and one enormous picture is refused on its own', async () => {
    const g = await theGallery()
    const monster: Drawing = {
      ...art('Monster'),
      strokes: Array.from({ length: 400 }, (_, i) =>
        stroke({
          p: Array.from({ length: 400 }, (_, j) => +Math.abs(Math.sin(i * 3 + j)).toFixed(4)),
        }),
      ),
    }
    expect(g.artBytes(monster)).toBeGreaterThan(g.GALLERY_LIMIT.one)
    expect(g.saveArt(monster)).toBeNull()
    expect(g.keepTrouble()).toBe('too-big')
    expect(g.gallery(), 'and nothing was disturbed getting there').toHaveLength(0)
  })

  it('and the budget is a total, not only a per-picture ceiling', async () => {
    const g = await theGallery()
    const chunky = (n: string): Drawing => ({
      ...art(n),
      strokes: Array.from({ length: 120 }, (_, i) =>
        stroke({
          p: Array.from({ length: 200 }, (_, j) => +Math.abs(Math.sin(i * 5 + j)).toFixed(4)),
        }),
      ),
    })
    let kept = 0
    for (let i = 0; i < g.GALLERY_LIMIT.items; i++) {
      if (!g.saveArt(chunky(`big ${i}`))) break
      kept++
    }
    expect(kept, 'the item cap was reached before the byte one').toBeLessThan(g.GALLERY_LIMIT.items)
    expect(g.keepTrouble()).toBe('full')
    expect(g.galleryRoom().bytes).toBeLessThanOrEqual(g.GALLERY_LIMIT.bytes)
  })

  it('and the size it reports is the size it writes', async () => {
    const g = await theGallery()
    g.saveArt(art('One'))
    g.saveArt(art('Two'))
    expect(g.galleryRoom().bytes).toBe(store.get('paint_gallery_v1')!.length)
    expect(g.galleryRoom().items).toBe(2)
  })
})

/**
 * ⚠️ THE SAME EVICTION LIVED IN EVERY STORE THAT SYNCS, which is what turns one bug into
 * a rule. Songs, minions and saved looks all capped by slicing in `write`, all four are kinds in
 * library/cloud.ts, and watchLibrary reads all of them the same way. Fixing one and leaving three
 * would be worse than leaving all four: a data-loss path you have half-closed is one nobody looks
 * at again.
 */
describe('no synced store makes room by dropping something', () => {
  it('minions refuse the one past the cap rather than losing the first', async () => {
    const m = await import('../pets/pets')
    /* ⚠️ BOUNDED, because a while() that stops when the store refuses is a while() that
       never stops if the store goes back to evicting — which is exactly the state this test
       has to survive being run in. The probe that proves it must fail, not hang. */
    let n = 0
    while (n < 500 && m.savePet(`Minion ${n}`, art(`Minion ${n}`))) n++
    expect(n, 'it kept saving forever, so it is still making room').toBeLessThan(500)
    const before = m.pets().map((p) => p.name)
    expect(m.savePet('One too many', art('One too many'))).toBeNull()
    expect(
      m.pets().map((p) => p.name),
      'a minion disappeared, and a sync would drop it',
    ).toEqual(before)
    expect(before).toContain('Minion 0')
  })

  it('and the song library does the same', async () => {
    const l = await import('../audio/library')
    const song = aSong
    let n = 0
    while (n < 500 && l.saveToLibrary('song', song(`Song ${n}`) as never)) n++
    expect(n, 'it kept saving forever, so it is still making room').toBeLessThan(500)
    const before = l.library().map((i) => i.name)
    expect(l.saveToLibrary('song', song('One too many') as never)).toBeNull()
    expect(l.library().map((i) => i.name)).toEqual(before)
    expect(before).toContain('Song 0')
  })

  it('and so do the saved looks', async () => {
    const v = await import('../audio/vizPresets')
    let n = 0
    while (n < 500) {
      const was = v.readPresets().length
      v.savePreset(`Look ${n}`, { hue: n })
      if (v.readPresets().length === was) break
      n++
    }
    expect(n, 'it kept saving forever, so it is still making room').toBeLessThan(500)
    const before = v.readPresets().map((p) => p.name)
    v.savePreset('One too many', { hue: 999 })
    expect(v.readPresets().map((p) => p.name)).toEqual(before)
    expect(before).toContain('Look 0')
  })
})

/**
 * ⚠️ A FULL DISK USED TO BE SILENT IN FOUR STORES OUT OF FIVE. Every one of these catches
 * the quota error and carries on, which is right — a keep that throws is a button people cannot
 * trust, and the thing is still there for the visit. What was wrong is that the bargain was
 * never offered: somebody told "Kept" who then loses it on reload was misled by the message
 * rather than by the storage. The gallery grew a flag for it and the other four did not, which
 * is the half-closed path this repository has a rule about now.
 *
 * ⚠️ AND IT STARTS true. A store nobody has written to has not failed to write, and a
 * warning under every empty room would be worse than the silence it replaced.
 */
describe('every store says when a keep did not reach the disk', () => {
  const full = () =>
    vi.stubGlobal('localStorage', {
      ...fakeStorage,
      setItem: () => {
        throw new Error('quota')
      },
    })

  it('the gallery', async () => {
    const g = await theGallery()
    expect(g.gallerySaved(), 'before anybody saved anything').toBe(true)
    full()
    g.saveArt(art('One'))
    expect(g.gallerySaved()).toBe(false)
    vi.stubGlobal('localStorage', fakeStorage)
    g.saveArt(art('Two'))
    expect(g.gallerySaved()).toBe(true)
  })

  it('the minions', async () => {
    const m = await import('../pets/pets')
    expect(m.petsSaved()).toBe(true)
    full()
    expect(m.savePet('Bingo', art('Bingo')), 'it is still made, just not written').not.toBeNull()
    expect(m.petsSaved()).toBe(false)
    vi.stubGlobal('localStorage', fakeStorage)
    m.savePet('Rex', art('Rex'))
    expect(m.petsSaved()).toBe(true)
  })

  it('the song library', async () => {
    const l = await import('../audio/library')
    expect(l.librarySaved()).toBe(true)
    full()
    expect(l.saveToLibrary('song', aSong('One') as never)).not.toBeNull()
    expect(l.librarySaved()).toBe(false)
    vi.stubGlobal('localStorage', fakeStorage)
    l.saveToLibrary('song', aSong('Two') as never)
    expect(l.librarySaved()).toBe(true)
  })

  /* ⚠️ the one with no account copy, so a keep that did not land is the only copy not
     landing — maps are not a kind in library/cloud.ts */
  it('the maps, which have nowhere else to be', async () => {
    const m = await theMaps()
    expect(m.mapsSaved()).toBe(true)
    full()
    expect(m.saveMap(mapDoc('One'))).not.toBeNull()
    expect(m.mapsSaved()).toBe(false)
    vi.stubGlobal('localStorage', fakeStorage)
    m.saveMap(mapDoc('Two'))
    expect(m.mapsSaved()).toBe(true)
  })

  it('the saved looks', async () => {
    const v = await import('../audio/vizPresets')
    expect(v.presetsSaved()).toBe(true)
    full()
    v.savePreset('One', { hue: 1 })
    expect(v.presetsSaved()).toBe(false)
    vi.stubGlobal('localStorage', fakeStorage)
    v.savePreset('Two', { hue: 2 })
    expect(v.presetsSaved()).toBe(true)
  })
})

/**
 * ⚠️ AND A REFUSAL SAYS WHICH, because "there was nothing worth keeping" and "this is
 * full" want two different things done about them and used to be the same null. The instrument
 * room answered both with "Nothing to keep — record something first".
 */
describe('a refusal can be told apart from an empty one', () => {
  it('the song library', async () => {
    const l = await import('../audio/library')
    expect(l.libraryFull()).toBe(false)
    let n = 0
    while (n < 500 && l.saveToLibrary('song', aSong(`S ${n}`) as never)) n++
    expect(l.libraryFull(), 'it filled up and did not say so').toBe(true)
  })

  it('the minions', async () => {
    const m = await import('../pets/pets')
    expect(m.petsFull()).toBe(false)
    let n = 0
    while (n < 500 && m.savePet(`P ${n}`, art(`P ${n}`))) n++
    expect(m.petsFull()).toBe(true)
  })

  it('the maps', async () => {
    const m = await theMaps()
    expect(m.mapsFull()).toBe(false)
    let n = 0
    while (n < 500 && m.saveMap(mapDoc(`M ${n}`))) n++
    expect(m.mapsFull()).toBe(true)
  })
})

/**
 * ⚠️ A LOCAL CEILING ABOVE THE ACCOUNT'S IS A KEEP THAT ONLY HALF-HAPPENS. member_library
 * refuses a body over 128KB — `check (octet_length(body::text) <= 131072)` — and cloud.ts
 * discards that error on purpose, because a refusal there is not a crash and the item is still
 * exactly where it was. Which means the ONLY thing that can stop somebody being told "Kept"
 * about something the account will never hold is the local ceiling.
 *
 * Three of the four synced kinds did not have one that worked. The gallery's was 200KB, copied
 * from the maps store without checking what the account takes; minions and songs had no
 * per-item ceiling at all. Maps are deliberately exempt — they do not sync, so there is no
 * account copy to be refused by.
 *
 * ⚠️ THE TEST IS THE INVARIANT, NOT THE NUMBER: anything a synced store ACCEPTS has to fit.
 * Asserting `MAX_ONE === 131072` would pass just as happily with the measurement in the wrong
 * unit.
 */
describe('nothing a synced store keeps is bigger than the account takes', () => {
  const fat = (strokes: number, points: number): Drawing => ({
    ...art('Fat'),
    strokes: Array.from({ length: strokes }, (_, i) =>
      stroke({
        p: Array.from({ length: points }, (_, j) => +Math.abs(Math.sin(i * 3 + j)).toFixed(4)),
      }),
    ),
  })

  /* 60,000 coordinates that jump about: past the line even in the form the account is sent */
  it('the gallery refuses one the account would', async () => {
    const g = await theGallery()
    const big = fat(300, 200)
    expect(g.artBytes(big), 'the fixture is not over the line').toBeGreaterThan(ACCOUNT_ITEM_BYTES)
    expect(g.saveArt(big)).toBeNull()
    expect(g.keepTrouble()).toBe('too-big')
  })

  /**
   * ⚠️ THE PICTURE THE LIVE SITE LOST, AS A FIXTURE. 200x200 is 162KB of compact text, which the
   * database writes out as 204KB — over the account's line by half as much again. This store's
   * ceiling measured the compact text, so it said "Kept"; the account measured its own and said
   * no, on that keep and on every load after it (three pictures, found 9 Dec 2026).
   *
   * Both halves are asserted, because either alone is the old bug with a new name: the rows as
   * packDrawing writes them really are over the account's line, and the same picture in the form
   * the account is SENT really is under it — in `bodyBytes`, whose unit a real Postgres checks
   * (supabase/tests/library-body-bytes.sql).
   */
  it('and keeps the picture the account used to refuse, because what is sent now fits', async () => {
    const g = await theGallery()
    const lost = fat(200, 200)
    expect(
      bodyBytes(packDrawing(lost)),
      'the rows alone are no longer over the line',
    ).toBeGreaterThan(ACCOUNT_ITEM_BYTES)
    expect(bodyBytes(packForAccount(lost))).toBeLessThanOrEqual(ACCOUNT_ITEM_BYTES)
    expect(g.saveArt(lost)).not.toBeNull()
    expect(g.keepTrouble()).toBeNull()
  })

  /* ⚠️ the guide goes to the account with the picture, so it counts towards what the account takes:
     measured without it, the room says "Kept" and the account says no */
  it('and counts the guide layers, which go with it', async () => {
    const g = await theGallery()
    const half = { ...fat(150, 200), name: 'Traced' }
    expect(g.saveArt(half), 'the picture alone is not over the line').not.toBeNull()
    const sketch = fat(200, 200).strokes.map((k) => ({ ...k, l: 1 }))
    expect(
      g.saveArt({ ...half, guide: { layers: [1], names: ['sketch'], strokes: sketch } }),
    ).toBeNull()
    expect(g.keepTrouble()).toBe('too-big')
  })

  it('and keeps one just under it', async () => {
    const g = await theGallery()
    const ok = fat(20, 40)
    expect(g.artBytes(ok)).toBeLessThan(ACCOUNT_ITEM_BYTES)
    expect(g.saveArt(ok)).not.toBeNull()
    expect(g.keepTrouble()).toBeNull()
  })

  it('minions refuse one too', async () => {
    const m = await import('../pets/pets')
    expect(m.savePet('Chonk', fat(300, 200))).toBeNull()
    expect(m.petsTrouble()).toBe('too-big')
    expect(m.savePet('Slim', fat(20, 40)), 'and keep an ordinary one').not.toBeNull()
    expect(m.petsTrouble()).toBeNull()
  })

  it('and so does the song library', async () => {
    const l = await import('../audio/library')
    const long = {
      ...aSong('Epic'),
      layers: Array.from({ length: 8 }, () => ({
        instrument: 'pad',
        muted: false,
        len: 2,
        fx: {},
        events: Array.from({ length: 2000 }, (_, j) => ({
          t: j * 0.01,
          midi: 60 + (j % 12),
          on: j % 2 === 0,
        })),
      })),
    }
    const kept = l.saveToLibrary('song', long as never)
    if (kept) {
      /* readSong caps layers and events, so it may land UNDER the line on its own — which is
         fine and is the point: what must never happen is landing OVER it and being accepted */
      expect(l.songBytes(kept.song)).toBeLessThanOrEqual(ACCOUNT_ITEM_BYTES)
    } else {
      expect(l.libraryTrouble()).toBe('too-big')
    }
  })

  /**
   * ⚠️ AND IT COUNTS BYTES, NOT CHARACTERS. `octet_length` counts UTF-8 bytes while
   * `JSON.stringify(x).length` counts UTF-16 code units, so anything with an emoji or a
   * non-Latin name measures smaller locally than it does on the server. A ceiling set to
   * exactly the right number still leaks if it is measured in the wrong unit, which is the
   * whole reason bodyBytes exists rather than a `.length`.
   */
  it('and it measures in the unit the server counts', () => {
    const name = '🎨 こんにちは'
    expect(bodyBytes(name)).toBeGreaterThan(JSON.stringify(name).length)
    /* ascii is the one case where the two agree, which is why this was invisible */
    expect(bodyBytes('plain')).toBe(JSON.stringify('plain').length)
  })

  it('and the gallery reports its ceiling as the account one', async () => {
    const g = await theGallery()
    expect(g.GALLERY_LIMIT.one).toBe(ACCOUNT_ITEM_BYTES)
  })
})

describe('the maps store', () => {
  it('keeps one and gives it back', async () => {
    const m = await theMaps()
    expect(m.parkMaps()).toEqual([])
    expect(m.saveMap(mapDoc('Hall'))).toBeTruthy()
    expect(m.parkMaps().map((x) => x.name)).toEqual(['Hall'])
  })

  it('and one name is one map, whatever the capitals', async () => {
    const m = await theMaps()
    m.saveMap(mapDoc('Hall'))
    m.saveMap(mapDoc('HALL'))
    expect(m.parkMaps()).toHaveLength(1)
  })

  it('and deleting one leaves the rest', async () => {
    const m = await theMaps()
    m.saveMap(mapDoc('keep'))
    const bin = m.saveMap(mapDoc('bin'))!
    m.removeMap(bin.id)
    expect(m.parkMaps().map((x) => x.name)).toEqual(['keep'])
  })

  /**
   * ⚠️ A CEILING PER MAP, REASONED FROM THE WORST CASE. A single drawing can reach about
   * eighty kilobytes at the stroke limit, so a palette of twenty-four is near two megabytes —
   * one map able to fill the whole origin on its own.
   */
  it('and refuses one too big to keep, rather than failing quietly', async () => {
    const m = await theMaps()
    const huge = mapDoc('Huge')
    huge.palette = [
      {
        ...art('vast'),
        strokes: Array.from({ length: 900 }, (_, i) =>
          stroke({ p: Array.from({ length: 200 }, (_, j) => ((i * j) % 1000) / 1000) }),
        ),
      },
    ]
    expect(m.mapBytes(huge)).toBeGreaterThan(m.MAP_LIMIT.bytes)
    expect(m.saveMap(huge)).toBeNull()
    expect(m.parkMaps()).toEqual([])
  })

  /**
   * ⚠️ AND REFUSES THE ONE PAST THE CAP RATHER THAN DROPPING THE OLDEST, which matters
   * more here than anywhere: maps are not a kind in library/cloud.ts, so this store IS the copy.
   * An eviction in the gallery costs you a trip to the server; an eviction here is the end of
   * that map.
   */
  it('and refuses the one past the cap rather than losing the first', async () => {
    const m = await theMaps()
    for (let i = 0; i < m.MAP_LIMIT.items; i++) expect(m.saveMap(mapDoc(`map ${i}`))).not.toBeNull()
    const before = m.parkMaps().map((x) => x.name)
    expect(m.saveMap(mapDoc('one too many'))).toBeNull()
    expect(
      m.parkMaps().map((x) => x.name),
      'a map disappeared, and nothing has a copy',
    ).toEqual(before)
    expect(before).toContain('map 0')
  })

  it('and survives a reload with its palette intact', async () => {
    const m = await theMaps()
    m.saveMap(mapDoc('Cellar'))
    vi.resetModules()
    const again = await theMaps()
    const back = again.parkMaps()[0]
    expect(back.name).toBe('Cellar')
    expect(back.doc.palette).toHaveLength(1)
    expect(back.doc.palette[0].strokes.length).toBeGreaterThan(0)
    expect(back.doc.pieces).toHaveLength(1)
  })

  it('and shrugs off rubbish somebody else wrote into storage', async () => {
    store.set('park_maps_v1', '{{{')
    expect((await theMaps()).parkMaps()).toEqual([])
    vi.resetModules()
    store.set('park_maps_v1', JSON.stringify([{ id: 'x', doc: { palette: 'no' } }, 42]))
    expect((await theMaps()).parkMaps()).toEqual([])
  })

  it('and tells whoever is listening', async () => {
    const m = await theMaps()
    let told = 0
    const stop = m.subscribeMaps(() => told++)
    m.saveMap(mapDoc('a'))
    expect(told).toBe(1)
    stop()
    m.saveMap(mapDoc('b'))
    expect(told).toBe(1)
  })
})

describe('the two stores agree about what a name means', () => {
  /**
   * ⚠️ THIS IS THE RULE THE RECORDED BUG BROKE. The gallery and the minions disagreeing about
   * whether a name replaces is what left one creature and three copies of its drawing, and the
   * maps store was written to the same rule on purpose. If one of them ever drifts, the other
   * is where you find out.
   */
  it('so saving the same name three times leaves one of each', async () => {
    const g = await theGallery()
    const m = await theMaps()
    for (let i = 0; i < 3; i++) {
      g.saveArt(art('Same'))
      m.saveMap(mapDoc('Same'))
    }
    expect(g.gallery()).toHaveLength(1)
    expect(m.parkMaps()).toHaveLength(1)
  })
})
