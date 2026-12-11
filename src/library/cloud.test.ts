import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'

/**
 * The library's account copy, asked what happens when the account does not answer.
 *
 * ⚠️ supabase-js DOES NOT THROW WHEN A REQUEST FAILS. A dropped connection resolves
 * `{ data: null, error }` exactly like a refusal does, so the only way to know a delete or an edit
 * reached the account is to read `error` — and watchLibrary used to move on whether or not it
 * had. A failed delete was never sent again and the next load pulled the item back; a failed
 * edit was never sent again and the account kept the old one.
 *
 * Only the network is a stand-in here. The gallery is the real store on a fake localStorage, so
 * a delete is `removeArt` and an edit is `saveArt` under a name that is already kept — the same
 * calls the paint room makes.
 */

const net = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  answer: (async () => ({ data: null, error: null })) as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: unknown }>,
}))

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      net.calls.push({ fn, args })
      return await net.answer(fn, args)
    },
  }),
}))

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

const ok = { data: null, error: null }
/* what postgrest-js resolves with when fetch itself failed */
const offline = {
  data: null,
  error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' },
}
/* what a raised sentence in library_put comes back as */
const tooBig = {
  data: null,
  error: { message: 'that one is too big to keep', details: null, hint: null, code: 'P0001' },
}

const answer = (fn: (name: string) => { data: unknown; error: unknown }) => {
  net.answer = async (name) => fn(name)
}

const drawing = (name: string, c = '#4a7c3f'): Drawing => ({
  v: 1,
  name,
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c, a: 1, w: 0.03, p: [0.3, 0.3, 0.7, 0.7] }],
})

/** A page load: fresh modules over whatever this browser's storage already holds. */
async function load() {
  vi.resetModules()
  const cloud = await import('./cloud')
  const gallery = await import('../draw/gallery')
  const strokes = await import('../draw/strokes')
  const pets = await import('../pets/pets')
  return { cloud, gallery, strokes, pets }
}

/* every send is a promise chain with no timers in it, so a long enough run of microtasks
   lets a pass finish without guessing at a delay */
const drain = async () => {
  for (let i = 0; i < 200; i++) await Promise.resolve()
}

const sent = (fn: string) => net.calls.filter((c) => c.fn === fn).map((c) => c.args.p_name)

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', fakeStorage)
  net.calls.length = 0
  answer(() => ok)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('a delete that did not reach the account', () => {
  it('is sent again on the next change', async () => {
    const { cloud, gallery } = await load()
    const dawn = gallery.saveArt(drawing('Dawn'))!
    const stop = cloud.watchLibrary(() => 'u1')

    answer((fn) => (fn === 'library_drop' ? offline : ok))
    gallery.removeArt(dawn.id)
    await drain()
    expect(sent('library_drop')).toEqual(['Dawn'])

    answer(() => ok)
    gallery.saveArt(drawing('Dusk'))
    await drain()
    expect(sent('library_drop')).toEqual(['Dawn', 'Dawn'])
    stop()
  })

  it('is sent again on its own, a little later, with nothing else changing', async () => {
    vi.useFakeTimers()
    const { cloud, gallery } = await load()
    const dawn = gallery.saveArt(drawing('Dawn'))!
    const stop = cloud.watchLibrary(() => 'u1')

    answer((fn) => (fn === 'library_drop' ? offline : ok))
    gallery.removeArt(dawn.id)
    await drain()
    expect(sent('library_drop')).toEqual(['Dawn'])

    answer(() => ok)
    await vi.advanceTimersByTimeAsync(60_000)
    await drain()
    expect(sent('library_drop')).toEqual(['Dawn', 'Dawn'])
    stop()
  })

  it('does not come back on the next load', async () => {
    const first = await load()
    const dawn = first.gallery.saveArt(drawing('Dawn'))!
    const body = first.strokes.packDrawing(dawn.art)
    const stop = first.cloud.watchLibrary(() => 'u1')
    answer((fn) => (fn === 'library_drop' ? offline : ok))
    first.gallery.removeArt(dawn.id)
    await drain()
    stop()

    /* the tab closed with the delete still owed; the account still has the row */
    net.calls.length = 0
    answer((fn) =>
      fn === 'library_index'
        ? { data: [{ kind: 'art', name: 'Dawn', at: 1 }], error: null }
        : fn === 'library_bodies'
          ? { data: [{ kind: 'art', name: 'Dawn', body }], error: null }
          : ok,
    )
    const next = await load()
    await next.cloud.syncLibrary('u1')
    expect(next.gallery.gallery().map((a) => a.name)).not.toContain('Dawn')
    expect(sent('library_drop')).toEqual(['Dawn'])
  })

  it('is owed to the account that made it, not to whoever signs in next', async () => {
    const first = await load()
    const dawn = first.gallery.saveArt(drawing('Dawn'))!
    const stop = first.cloud.watchLibrary(() => 'u1')
    answer((fn) => (fn === 'library_drop' ? offline : ok))
    first.gallery.removeArt(dawn.id)
    await drain()
    stop()

    net.calls.length = 0
    answer((fn) => (fn === 'library_index' ? { data: [], error: null } : ok))
    const next = await load()
    await next.cloud.syncLibrary('u2')
    expect(sent('library_drop')).toEqual([])
  })

  it('is not sent again once it has landed', async () => {
    const { cloud, gallery } = await load()
    const dawn = gallery.saveArt(drawing('Dawn'))!
    const stop = cloud.watchLibrary(() => 'u1')
    gallery.removeArt(dawn.id)
    await drain()
    gallery.saveArt(drawing('Dusk'))
    await drain()
    expect(sent('library_drop')).toEqual(['Dawn'])
    stop()

    net.calls.length = 0
    answer((fn) => (fn === 'library_index' ? { data: [], error: null } : ok))
    const next = await load()
    await next.cloud.syncLibrary('u1')
    expect(sent('library_drop')).toEqual([])
  })

  it('stops being retried on its own after a while, and the next change tries again', async () => {
    vi.useFakeTimers()
    const { cloud, gallery } = await load()
    const dawn = gallery.saveArt(drawing('Dawn'))!
    const stop = cloud.watchLibrary(() => 'u1')
    answer((fn) => (fn === 'library_drop' ? offline : ok))
    gallery.removeArt(dawn.id)
    await drain()

    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000)
    const afterADay = sent('library_drop').length
    expect(afterADay).toBeGreaterThan(1)
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000)
    expect(sent('library_drop').length).toBe(afterADay)

    gallery.saveArt(drawing('Dusk'))
    await drain()
    expect(sent('library_drop').length).toBe(afterADay + 1)
    stop()
  })
})

describe('an edit that did not reach the account', () => {
  it('is sent again on the next change, and what goes is the edit', async () => {
    const { cloud, gallery, strokes } = await load()
    gallery.saveArt(drawing('Dawn', '#111111'))
    const stop = cloud.watchLibrary(() => 'u1')

    answer((fn) => (fn === 'library_put' ? offline : ok))
    gallery.saveArt(drawing('Dawn', '#222222'))
    await drain()
    expect(sent('library_put')).toEqual(['Dawn'])

    answer(() => ok)
    gallery.saveArt(drawing('Dusk'))
    await drain()
    const dawnPuts = net.calls.filter((c) => c.fn === 'library_put' && c.args.p_name === 'Dawn')
    expect(dawnPuts).toHaveLength(2)
    const edited = gallery.gallery().find((a) => a.name === 'Dawn')!
    /* in the form the account is sent — draw/dense.ts */
    expect(dawnPuts[1].args.p_body).toEqual(strokes.packForAccount(edited.art))
    stop()
  })

  it('reaches the account on the next load, even though the account has that name', async () => {
    const first = await load()
    first.gallery.saveArt(drawing('Dawn', '#111111'))
    const stop = first.cloud.watchLibrary(() => 'u1')
    answer((fn) => (fn === 'library_put' ? offline : ok))
    first.gallery.saveArt(drawing('Dawn', '#222222'))
    await drain()
    stop()

    net.calls.length = 0
    answer((fn) =>
      fn === 'library_index' ? { data: [{ kind: 'art', name: 'Dawn', at: 1 }], error: null } : ok,
    )
    const next = await load()
    const res = await next.cloud.syncLibrary('u1')
    expect(sent('library_put')).toEqual(['Dawn'])
    expect(res.pushed).toBe(1)

    /* and once it has landed it is not owed any more */
    net.calls.length = 0
    const again = await load()
    await again.cloud.syncLibrary('u1')
    expect(sent('library_put')).toEqual([])
  })

  it('is not sent over and over when the account refused it with a reason', async () => {
    const { cloud, gallery } = await load()
    gallery.saveArt(drawing('Dawn', '#111111'))
    const stop = cloud.watchLibrary(() => 'u1')
    answer((fn) => (fn === 'library_put' ? tooBig : ok))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    gallery.saveArt(drawing('Dawn', '#222222'))
    await drain()
    gallery.saveArt(drawing('Dusk'))
    await drain()
    gallery.saveArt(drawing('Dusk', '#333333'))
    await drain()
    expect(sent('library_put').filter((n) => n === 'Dawn')).toHaveLength(1)
    warn.mockRestore()
    stop()
  })
})

describe('a change made while a send is still out', () => {
  it('is sent too, rather than lost', async () => {
    const { cloud, gallery } = await load()
    const stop = cloud.watchLibrary(() => 'u1')
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    net.answer = async (fn) => {
      if (fn === 'library_put') await gate
      return ok
    }
    gallery.saveArt(drawing('Dawn'))
    await drain()
    gallery.saveArt(drawing('Dusk'))
    await drain()
    release()
    await drain()
    expect(sent('library_put')).toContain('Dusk')
    stop()
  })

  /**
   * ⚠️ AND IT IS ON DISK BEFORE THAT SEND ANSWERS. A change made while a pass was out was only
   * noted at the start of the NEXT pass — after the slow send — so a tab closed in between lost it
   * from the outbox, and the next load pulled the deleted item back (found in review, 28 Nov 2026).
   */
  it('is written down at once, so a tab closed before the send answers still owes it', async () => {
    const first = await load()
    const dawn = first.gallery.saveArt(drawing('Dawn'))!
    const dusk = first.gallery.saveArt(drawing('Dusk', '#7c3f4a'))!
    const bodies = {
      Dawn: first.strokes.packDrawing(dawn.art),
      Dusk: first.strokes.packDrawing(dusk.art),
    }
    const stop = first.cloud.watchLibrary(() => 'u1')
    await drain()
    /* every delete from here on goes out and never answers */
    net.answer = async (fn) => {
      if (fn === 'library_drop') await new Promise(() => {})
      return ok
    }
    first.gallery.removeArt(dawn.id)
    await drain()
    /* Dusk is deleted while Dawn's delete is still out — and then the tab closes */
    first.gallery.removeArt(dusk.id)
    await drain()
    stop()

    net.calls.length = 0
    answer((fn) =>
      fn === 'library_index'
        ? {
            data: [
              { kind: 'art', name: 'Dawn', at: 1 },
              { kind: 'art', name: 'Dusk', at: 1 },
            ],
            error: null,
          }
        : fn === 'library_bodies'
          ? {
              data: [
                { kind: 'art', name: 'Dawn', body: bodies.Dawn },
                { kind: 'art', name: 'Dusk', body: bodies.Dusk },
              ],
              error: null,
            }
          : ok,
    )
    const next = await load()
    await next.cloud.syncLibrary('u1')
    /* neither comes back: Dawn's delete was owed from before the slow send, Dusk's from during it */
    expect(next.gallery.gallery().map((a) => a.name)).toEqual([])
    expect(sent('library_drop').sort()).toEqual(['Dawn', 'Dusk'])
  })
})

/**
 * ⚠️ SAVING A MINION SENDS TWO library_put CALLS, AND THEY ARE TWO THINGS. Seen in the network
 * tab it looks like one save sent twice, and it is not: Paint's finishPet keeps the drawing in the
 * gallery AND the creature in the minions ("THIS ENDS IN TWO KEEPS"), and a pet holds its own copy
 * of the drawing on purpose (PetsRoom) — the gallery copy is what "↻ Update from the drawing"
 * compares against. So the pair is a picture row and a pet row, and removing either one breaks
 * something that works.
 *
 * What would be a bug is the same row twice, and that is what this pins: one put per slot, in
 * the order finishPet makes them, and nothing at all when the same minion is saved again unchanged.
 */
describe('saving a minion', () => {
  it('puts the picture and the pet once each, and nothing more for an unchanged save', async () => {
    const { cloud, gallery, pets } = await load()
    const stop = cloud.watchLibrary(() => 'u1')
    const puts = () =>
      net.calls.filter((c) => c.fn === 'library_put').map((c) => [c.args.p_kind, c.args.p_name])

    /* what finishPet does, in its order */
    gallery.saveArt(drawing('Rex'))
    pets.savePet('Rex', drawing('Rex'))
    await drain()
    expect(puts()).toEqual([
      ['art', 'Rex'],
      ['pet', 'Rex'],
    ])

    /* Save minion pressed again with nothing changed */
    gallery.saveArt(drawing('Rex'))
    pets.savePet('Rex', drawing('Rex'))
    await drain()
    expect(puts()).toEqual([
      ['art', 'Rex'],
      ['pet', 'Rex'],
    ])
    stop()
  })
})

/**
 * ⚠️ THE BUG FOUND LIVE ON 9 DEC 2026, AS IT WAS: three pictures, three `library_put` 400s on
 * every load, "too big to keep" in the console and nothing on any screen. The pictures were in
 * the browser's gallery already — kept under a ceiling that measured the wrong text — so these
 * tests put one there the same way, straight onto the disk, rather than through a `saveArt`
 * that would now refuse it.
 */
describe('a picture this browser holds that is bigger than the account takes', () => {
  /* coordinates that jump about, so nothing packs them small: strokes × points of them */
  const fat = (name: string, strokes: number, points: number): Drawing => ({
    v: 1,
    name,
    ratio: 1,
    bg: null,
    strokes: Array.from({ length: strokes }, (_, i) => ({
      t: 'brush' as const,
      c: '#4a7c3f',
      a: 1,
      w: 0.03,
      p: Array.from({ length: points }, (_, j) => +Math.abs(Math.sin(i * 3 + j)).toFixed(4)),
    })),
  })

  /** onto the disk as the gallery writes it, and then a fresh page that finds it there */
  const alreadyHere = async (...arts: Drawing[]) => {
    const { strokes } = await load()
    store.set(
      'paint_gallery_v1',
      JSON.stringify(arts.map((a, i) => ({ id: `old-${i}`, at: 1, art: strokes.packDrawing(a) }))),
    )
    const page = await load()
    const kept = await import('./kept')
    const off = await import('./notKept')
    return { ...page, kept, off }
  }

  it('is not sent — on this load or the next — and stays exactly where it was', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const visit of [1, 2]) {
      net.calls.length = 0
      const { cloud, gallery, strokes, kept, off } = await alreadyHere(fat('Mural', 300, 200))
      expect(
        kept.bodyBytes(strokes.packForAccount(gallery.gallery()[0].art)),
        'the fixture is not over the line',
      ).toBeGreaterThan(kept.ACCOUNT_ITEM_BYTES)

      const res = await cloud.syncLibrary('u1')
      expect(sent('library_put'), `visit ${visit}`).toEqual([])
      expect(res.tooBig).toEqual([{ kind: 'art', name: 'Mural' }])
      expect(off.notKept()).toEqual([{ kind: 'art', name: 'Mural', why: 'too-big' }])
      /* the only copy there is: still here, and nothing asked the account to delete anything */
      expect(gallery.gallery().map((a) => a.name)).toEqual(['Mural'])
      expect(gallery.gallery()[0].art.strokes).toHaveLength(300)
      expect(sent('library_drop')).toEqual([])
    }
    quiet.mockRestore()
  })

  it('does not hold back the ones beside it', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { cloud } = await alreadyHere(fat('Mural', 300, 200), drawing('Dawn'))
    const res = await cloud.syncLibrary('u1')
    expect(sent('library_put')).toEqual(['Dawn'])
    expect(res.pushed).toBe(1)
    quiet.mockRestore()
  })

  /**
   * ⚠️ AND THE ONE THE ACCOUNT USED TO REFUSE GOES UP. 200x200 is 162KB of compact text and 204KB
   * as the database writes those rows — the size of picture that was being refused. In the form
   * the account is sent it fits, so the fix for "too big" is mostly that it no longer is.
   */
  it('sends one the account used to refuse, in a form that fits and reads back the same', async () => {
    const { cloud, gallery, strokes, kept, off } = await alreadyHere(fat('Skrible', 200, 200))
    const here = gallery.gallery()[0].art
    expect(kept.bodyBytes(strokes.packDrawing(here))).toBeGreaterThan(kept.ACCOUNT_ITEM_BYTES)

    await cloud.syncLibrary('u1')
    const put = net.calls.find((c) => c.fn === 'library_put')!
    expect(put.args.p_name).toBe('Skrible')
    expect(kept.bodyBytes(put.args.p_body)).toBeLessThanOrEqual(kept.ACCOUNT_ITEM_BYTES)
    expect(strokes.readDrawing(put.args.p_body)).toEqual(
      strokes.readDrawing(strokes.packDrawing(here)),
    )
    expect(off.notKept()).toEqual([])
  })

  it('is not sent by the watcher either, and is said once it is seen', async () => {
    const { cloud, gallery, off } = await alreadyHere(fat('Mural', 300, 200))
    /* an edit made on an earlier visit that never landed: the outbox still owes it */
    store.set('library.outbox.v1:u1', JSON.stringify([{ op: 'put', kind: 'art', name: 'Mural' }]))
    const stop = cloud.watchLibrary(() => 'u1')
    gallery.saveArt(drawing('Dusk'))
    await drain()
    expect(sent('library_put')).toEqual(['Dusk'])
    expect(off.notKept()).toEqual([{ kind: 'art', name: 'Mural', why: 'too-big' }])
    stop()
  })
})

describe('what the account would not take is said, by name', () => {
  const full = {
    data: null,
    error: {
      message: 'your library is full — delete something first',
      details: null,
      hint: null,
      code: 'P0001',
    },
  }

  it('names a refusal and its reason; a put that got no answer was never refused', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const first = await load()
    first.gallery.saveArt(drawing('Dawn'))
    const off = await import('./notKept')

    answer((fn) => (fn === 'library_put' ? offline : ok))
    const none = await first.cloud.syncLibrary('u1')
    expect(none.failed).toBe(1)
    expect(none.refused).toEqual([])
    expect(off.notKept()).toEqual([])

    answer((fn) => (fn === 'library_put' ? full : ok))
    const no = await first.cloud.syncLibrary('u1')
    expect(no.refused).toEqual([{ kind: 'art', name: 'Dawn', why: full.error.message }])
    expect(off.notKept()).toEqual([{ kind: 'art', name: 'Dawn', why: 'full' }])

    /* room was made somewhere else: the next ask lands, and there is nothing left to say */
    answer(() => ok)
    await first.cloud.syncLibrary('u1')
    expect(off.notKept()).toEqual([])
    quiet.mockRestore()
  })

  it('the watcher says a refusal too, and takes it back when the item lands or goes', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { cloud, gallery } = await load()
    const off = await import('./notKept')
    const stop = cloud.watchLibrary(() => 'u1')

    answer((fn) => (fn === 'library_put' ? full : ok))
    gallery.saveArt(drawing('Dawn', '#111111'))
    const dusk = gallery.saveArt(drawing('Dusk'))!
    await drain()
    expect(
      off
        .notKept()
        .map((i) => `${i.name}:${i.why}`)
        .sort(),
    ).toEqual(['Dawn:full', 'Dusk:full'])

    /* one is changed and now lands; the other is deleted here, so there is no item to speak of */
    answer(() => ok)
    gallery.saveArt(drawing('Dawn', '#222222'))
    gallery.removeArt(dusk.id)
    await drain()
    expect(off.notKept()).toEqual([])
    stop()
    quiet.mockRestore()
  })
})
