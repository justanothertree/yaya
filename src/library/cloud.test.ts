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
  /** what the account holds: what a test says it does, and what has landed since */
  held: new Map<string, { kind: string; name: string; body: unknown }>(),
  answer: (async () => ({ data: null, error: null })) as (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: unknown }>,
}))

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      net.calls.push({ fn, args })
      const r = await net.answer(fn, args)
      if (r.error) return r
      const [kind, name] = [String(args.p_kind), String(args.p_name)]
      if (fn === 'library_put') net.held.set(`${kind}:${name}`, { kind, name, body: args.p_body })
      if (fn === 'library_drop') net.held.delete(`${kind}:${name}`)
      if (fn !== 'library_bodies' && fn !== 'library_index') return r
      /* the account answers these two with a list — an empty one when there is nothing — and
         with only the things it was asked for */
      const rows = (r.data ?? (fn === 'library_bodies' ? [...net.held.values()] : [])) as Array<{
        kind: string
        name: string
      }>
      const slots = args.p_slots as typeof rows | undefined
      return {
        data: slots
          ? rows.filter((row) => slots.some((s) => s.kind === row.kind && s.name === row.name))
          : rows,
        error: null,
      }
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
const full = {
  data: null,
  error: {
    message: 'your library is full — delete something first',
    details: null,
    hint: null,
    code: 'P0001',
  },
}

type Reply = { data: unknown; error: unknown }
/** an answer the test gives by hand, so a send can be held out while something else happens */
const later = () => {
  let give!: (r: Reply) => void
  const reply = new Promise<Reply>((r) => (give = r))
  return { reply, give }
}

/**
 * The account as what it HOLDS: a put that lands adds the name, a drop that lands takes it away.
 * Asking it is how a test says "the account kept a deleted picture" without reading the code's
 * own bookkeeping — the outbox could be wrong in exactly the way the account ends up wrong.
 */
const holding = (...names: string[]) => {
  const has = new Set(names)
  const keep = (fn: string, args: Record<string, unknown>, r: Reply) => {
    if (!r.error && fn === 'library_put') has.add(String(args.p_name))
    if (!r.error && fn === 'library_drop') has.delete(String(args.p_name))
    return r
  }
  return { names: () => [...has].sort(), keep }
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

/** the account has these pictures already */
const onAccount = async (...items: Array<{ name: string; art: Drawing }>) => {
  const { packForAccount } = await import('../draw/strokes')
  for (const { name, art } of items)
    net.held.set(`art:${name}`, { kind: 'art', name, body: packForAccount(art) })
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
  net.held.clear()
  answer(() => ok)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('a delete that did not reach the account', () => {
  it('is sent again on the next change', async () => {
    const { cloud, gallery } = await load()
    const dawn = gallery.saveArt(drawing('Dawn'))!
    await onAccount(dawn)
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
    await onAccount(dawn)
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
    await onAccount(dawn)
    const stop = first.cloud.watchLibrary(() => 'u1')
    answer((fn) => (fn === 'library_drop' ? offline : ok))
    first.gallery.removeArt(dawn.id)
    await drain()
    stop()

    /* the tab closed with the delete still owed; the account still has the row */
    net.calls.length = 0
    answer((fn) =>
      fn === 'library_index' ? { data: [{ kind: 'art', name: 'Dawn', at: 1 }], error: null } : ok,
    )
    const next = await load()
    await next.cloud.syncLibrary('u1')
    expect(next.gallery.gallery().map((a) => a.name)).not.toContain('Dawn')
    expect(sent('library_drop')).toEqual(['Dawn'])
  })

  it('is owed to the account that made it, not to whoever signs in next', async () => {
    const first = await load()
    const dawn = first.gallery.saveArt(drawing('Dawn'))!
    await onAccount(dawn)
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
    await onAccount(dawn)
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
    await onAccount(dawn)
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
    await onAccount(dawn, dusk)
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
        : ok,
    )
    const next = await load()
    await next.cloud.syncLibrary('u1')
    /* neither comes back: Dawn's delete was owed from before the slow send, Dusk's from during it */
    expect(next.gallery.gallery().map((a) => a.name)).toEqual([])
    expect(sent('library_drop').sort()).toEqual(['Dawn', 'Dusk'])
  })

  /**
   * ⚠️ A PUT BUILT BEFORE THE DELETE WAS SENT AFTER IT, AND ITS "sent" ERASED THE DELETE. One pass
   * had Dawn's put and Dusk's put to send; Dusk was deleted while Dawn's was out. The loop then
   * sent Dusk's old body anyway, the account took it, and the check meant to spare a newer entry
   * read the box AFTER the delete had replaced the put — so it compared the drop with itself and
   * deleted it. The account held a picture deleted here, with nothing owed to take it away.
   */
  it('a put for something deleted while an earlier send was out is not sent, and its delete is', async () => {
    const { cloud, gallery } = await load()
    gallery.saveArt(drawing('Dawn', '#111111'))
    const dusk = gallery.saveArt(drawing('Dusk', '#222222'))!
    await onAccount(dusk)
    /* both are edits from an earlier visit that never landed: the account has older copies */
    store.set(
      'library.outbox.v1:u1',
      JSON.stringify([
        { op: 'put', kind: 'art', name: 'Dawn' },
        { op: 'put', kind: 'art', name: 'Dusk' },
      ]),
    )
    const account = holding('Dawn', 'Dusk')
    const dawnPut = later()
    net.answer = async (fn, args) =>
      account.keep(
        fn,
        args,
        fn === 'library_put' && args.p_name === 'Dawn' ? await dawnPut.reply : ok,
      )
    const stop = cloud.watchLibrary(() => 'u1')

    /* any change starts a pass, and that pass owes both edits: Dawn's goes out and waits */
    gallery.saveArt(drawing('Noon'))
    await drain()
    expect(sent('library_put')).toEqual(['Dawn'])
    gallery.removeArt(dusk.id)
    await drain()
    dawnPut.give(ok)
    await drain()

    expect(sent('library_put')).not.toContain('Dusk')
    expect(sent('library_drop')).toEqual(['Dusk'])
    expect(account.names()).toEqual(['Dawn', 'Noon'])
    /* and nothing is left owed that would put it back */
    expect(store.get('library.outbox.v1:u1')).toBeUndefined()
    stop()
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

  /**
   * ⚠️ THE SAME STALE PUT, ON THE BRANCH THAT SENDS NOTHING. Found too big from a body that had
   * been deleted while an earlier send was out, the key went into the watcher's held set — and the
   * held set is what due() skips, so the delete owed for it was never sent for the rest of the
   * visit, under a line calling a deleted picture too big.
   */
  it('deleted while an earlier send was out, it is neither held nor said, and its delete goes', async () => {
    const { cloud, gallery, off } = await alreadyHere(drawing('Dawn'), fat('Mural', 300, 200))
    store.set(
      'library.outbox.v1:u1',
      JSON.stringify([
        { op: 'put', kind: 'art', name: 'Dawn' },
        { op: 'put', kind: 'art', name: 'Mural' },
      ]),
    )
    /* Mural fitted once, under the old measure, so the account has a copy of it */
    await onAccount(...gallery.gallery())
    const account = holding('Dawn', 'Mural')
    const dawnPut = later()
    net.answer = async (fn, args) =>
      account.keep(
        fn,
        args,
        fn === 'library_put' && args.p_name === 'Dawn' ? await dawnPut.reply : ok,
      )
    const stop = cloud.watchLibrary(() => 'u1')
    gallery.saveArt(drawing('Noon'))
    await drain()
    gallery.removeArt(gallery.gallery().find((a) => a.name === 'Mural')!.id)
    await drain()
    dawnPut.give(ok)
    await drain()

    expect(sent('library_drop')).toEqual(['Mural'])
    expect(account.names()).toEqual(['Dawn', 'Noon'])
    expect(off.notKept()).toEqual([])
    stop()
  })

  /**
   * ⚠️ "TOO BIG" STAYED UNTIL A SEND LANDED. Somebody does what the line asks and makes the picture
   * smaller; with no network the send never answers, and through all eight retries the gallery went
   * on calling a picture that now fits too big. It stops being true when the change is made.
   */
  it('edited down to fit, it is not called too big from then on — answered or not', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { cloud, gallery, off } = await alreadyHere(fat('Mural', 300, 200))
    await cloud.syncLibrary('u1')
    expect(off.notKept()).toEqual([{ kind: 'art', name: 'Mural', why: 'too-big' }])
    const stop = cloud.watchLibrary(() => 'u1')

    answer((fn) => (fn === 'library_put' ? offline : ok))
    gallery.saveArt(drawing('Mural', '#111111'))
    await drain()
    /* it was asked about, and got no answer — which is not a reason, so none is given */
    expect(sent('library_put')).toEqual(['Mural'])
    expect(off.notKept()).toEqual([])

    /* and when the account does answer no, it is the account's reason that is said */
    answer((fn) => (fn === 'library_put' ? full : ok))
    gallery.saveArt(drawing('Mural', '#222222'))
    await drain()
    expect(off.notKept()).toEqual([{ kind: 'art', name: 'Mural', why: 'full' }])
    stop()
    quiet.mockRestore()
  })

  /**
   * ⚠️ THE LINES OUTLIVE A SIGN-OUT NOW (notKept.ts noteAccount), so the watcher keeps them true
   * while nobody is signed in — Paint still says "too big" to somebody signed out. It sends
   * nothing then; it only takes back what is no longer so.
   */
  it('signed out, a line still follows its item: gone or small enough, it is not said', async () => {
    const { cloud, gallery, off } = await alreadyHere(fat('Mural', 300, 200), fat('Vast', 300, 200))
    await cloud.syncLibrary('u1')
    expect(off.notKept().map((i) => i.name)).toEqual(['Mural', 'Vast'])
    let who: string | null = 'u1'
    const stop = cloud.watchLibrary(() => who)
    net.calls.length = 0

    who = null
    gallery.removeArt(gallery.gallery().find((a) => a.name === 'Vast')!.id)
    gallery.saveArt(drawing('Mural'))
    await drain()
    expect(off.notKept()).toEqual([])
    expect(net.calls).toEqual([])
    stop()
  })
})

describe('what the account would not take is said, by name', () => {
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

  /**
   * ⚠️ A REFUSAL THAT LANDED AFTER THE DELETE WAS SAID ANYWAY. The put was out, the picture was
   * deleted, and then "your library is full" came back for it — and was noted, and its key held,
   * which kept the delete from being sent at all. The Account page then said "In this browser,
   * not on your account" about a picture that was in neither place.
   */
  it('a refusal that lands after the item was deleted says nothing, and nothing is left owed', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { cloud, gallery } = await load()
    const off = await import('./notKept')
    const stop = cloud.watchLibrary(() => 'u1')
    const putOut = later()
    net.answer = (fn) => (fn === 'library_put' ? putOut.reply : Promise.resolve(ok))

    const dawn = gallery.saveArt(drawing('Dawn'))!
    await drain()
    gallery.removeArt(dawn.id)
    await drain()
    putOut.give(full)
    await drain()
    expect(off.notKept()).toEqual([])
    /* the account never had it, so there is nothing to delete, and it was asked before deciding that */
    expect(sent('library_drop')).toEqual([])
    expect(store.get('library.outbox.v1:u1')).toBeUndefined()
    stop()
    quiet.mockRestore()
  })

  /* ⚠️ and a delete that lands takes back whatever is still said about the thing, however it got
     there — the line is about an item, and the account has just confirmed there is none */
  it('a delete that lands takes back anything still said about it', async () => {
    const { cloud, gallery } = await load()
    const off = await import('./notKept')
    const dawn = gallery.saveArt(drawing('Dawn'))!
    await onAccount(dawn)
    const stop = cloud.watchLibrary(() => 'u1')
    const dropOut = later()
    net.answer = (fn) => (fn === 'library_drop' ? dropOut.reply : Promise.resolve(ok))

    gallery.removeArt(dawn.id)
    await drain()
    /* a line arriving while the delete is out — standing in for any answer that came late */
    off.noteNotKept('art', 'Dawn', 'full', 'u1')
    dropOut.give(ok)
    await drain()
    expect(off.notKept()).toEqual([])
    stop()
  })

  /**
   * ⚠️ "DELETE SOMETHING FIRST", AND DOING SO CHANGED NOTHING. A NEW item the load's sync was
   * refused was in no outbox, so the watcher had nothing to send when the delete landed and made
   * room: the picture stayed off the account until the next load, under a line still saying the
   * account was full. It is owed and held now, the way the watcher's own refusals are.
   */
  it('one the account was full for at load is asked again when a delete makes room — not before', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { cloud, gallery } = await load()
    const off = await import('./notKept')
    gallery.saveArt(drawing('Dawn', '#111111'))
    const mural = gallery.saveArt(drawing('Mural', '#222222'))!
    await onAccount(mural)
    /* the account has Mural already, and no room for Dawn */
    answer((fn) =>
      fn === 'library_index'
        ? { data: [{ kind: 'art', name: 'Mural', at: 1 }], error: null }
        : fn === 'library_put'
          ? full
          : ok,
    )
    const sync = await cloud.syncLibrary('u1')
    expect(sync.refused.map((r) => r.name)).toEqual(['Dawn'])
    expect(off.notKept()).toEqual([{ kind: 'art', name: 'Dawn', why: 'full' }])
    const stop = cloud.watchLibrary(() => 'u1', { uid: 'u1', ...sync })

    /* asked again on any change, it would only hear the same sentence: it waits */
    net.calls.length = 0
    gallery.saveArt(drawing('Dusk'))
    await drain()
    expect(sent('library_put')).toEqual(['Dusk'])

    /* the sentence said to delete something; somebody does, and the account has room */
    answer(() => ok)
    gallery.removeArt(mural.id)
    await drain()
    expect(sent('library_drop')).toEqual(['Mural'])
    expect(sent('library_put').sort()).toEqual(['Dawn', 'Dusk', 'Dusk'])
    expect(off.notKept()).toEqual([])
    stop()
    quiet.mockRestore()
  })
})
