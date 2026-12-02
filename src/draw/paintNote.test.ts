import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from './strokes'

/**
 * The line under Paint's paper, which says where a kept drawing lives.
 *
 * ⚠️ IT SAID "Nothing here is uploaded." TO EVERYBODY, and for anybody signed in that had been
 * false since five days before it was written: ⬇ Keep saves to the gallery, and the library
 * watcher sends every gallery change to the account (library/cloud.ts). The room took no props, so
 * it could not tell a member from a visitor and said the visitor's sentence to both.
 *
 * Two halves, because a sentence about storage is a claim about the STORE:
 *
 *   · what each line says — asserted by the words that carry the claim rather than the whole
 *     string, so a copy edit stays green and a flattened ternary goes red; and
 *   · that each claim is what actually happens to a kept drawing, signed in and signed out, asked
 *     of the real gallery and the real watcher with only the network stood in. If drawings ever
 *     stop syncing, this file goes red beside the sentence that would then be lying.
 *
 * Neither half can see the ROOM, which is where the bug was: src/sections/PaintRoom.note.test.tsx
 * renders it signed in and out, and `authed` is a required prop so App cannot forget to pass it.
 */

const net = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
}))

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      net.calls.push({ fn, args })
      /* an account with nothing in it yet, which takes whatever it is sent */
      return { data: fn === 'library_index' ? [] : null, error: null }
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

const drawing = (name: string): Drawing => ({
  v: 1,
  name,
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.03, p: [0.3, 0.3, 0.7, 0.7] }],
})

/** A page load: fresh modules over whatever this browser's storage already holds. */
async function load() {
  vi.resetModules()
  const cloud = await import('../library/cloud')
  const gallery = await import('./gallery')
  const { paintNote } = await import('./paintNote')
  return { cloud, gallery, paintNote }
}

/* the sends are promise chains with no timers in them — see cloud.test.ts */
const drain = async () => {
  for (let i = 0; i < 200; i++) await Promise.resolve()
}

/** the drawings that reached the account, by name */
const artSent = () =>
  net.calls
    .filter((c) => c.fn === 'library_put' && c.args.p_kind === 'art')
    .map((c) => c.args.p_name)

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', fakeStorage)
  net.calls.length = 0
})

describe('signed in', () => {
  it('says what you keep follows your account, and never that nothing is uploaded', async () => {
    const { paintNote } = await load()
    expect(paintNote(true)).toMatch(/account/i)
    expect(paintNote(true)).not.toMatch(/upload/i)
    expect(paintNote(true)).not.toMatch(/this browser/i)
  })

  it('and a drawing kept then really does reach the account', async () => {
    const { cloud, gallery } = await load()
    const stop = cloud.watchLibrary(() => 'u1')
    gallery.saveArt(drawing('Dawn'))
    await drain()
    expect(artSent()).toEqual(['Dawn'])
    stop()
  })
})

describe('signed out', () => {
  it('says it stays in this browser, and that signing in carries it to the account', async () => {
    const { paintNote } = await load()
    expect(paintNote(false)).toMatch(/this browser/i)
    expect(paintNote(false)).toMatch(/sign in/i)
    expect(paintNote(false)).toMatch(/account/i)
  })

  /**
   * ⚠️ EACH CASE IS ONE PAGE LOAD AS App.tsx RUNS IT, and stitching two together is how this
   * used to pass where the sentence is false. It ran a signed-out watcher — which only exists once
   * somebody has signed in during the load — and then called `syncLibrary` directly, which App
   * only does on the FIRST sign-in of a load (`startedSync` in its auth effect never resets). So
   * it was green in the one state where signing in does not send the drawing at once.
   */
  it('and a drawing kept before signing in stays here, and signing in sends it', async () => {
    const { cloud, gallery } = await load()
    /* nobody has signed in this load, so nothing is watching — App starts the watcher on sign-in */
    gallery.saveArt(drawing('Dusk'))
    await drain()
    expect(artSent()).toEqual([])

    /* the sign-in, in startLibrarySync's own order: sync, then watch from what the sync left */
    await cloud.syncLibrary('u1')
    const stop = cloud.watchLibrary(() => 'u1')
    await drain()
    expect(artSent()).toEqual(['Dusk'])
    stop()
  })

  it('kept after signing out mid-visit, it reaches the account by the next load’s sign-in', async () => {
    const first = await load()
    let who: string | null = 'u1'
    /* signed in this load, so the watcher is running, and it outlives the sign-out */
    const stop = first.cloud.watchLibrary(() => who)
    who = null
    first.gallery.saveArt(drawing('Dusk'))
    await drain()
    /* while nobody is signed in, nothing is anybody's to send */
    expect(artSent()).toEqual([])
    /* ⚠️ signing back in during THIS load does not sync again (App's `startedSync`), and the
       watcher already counted Dusk as seen — so it waits for the next load, which is this: */
    stop()

    const next = await load()
    await next.cloud.syncLibrary('u1')
    expect(artSent()).toEqual(['Dusk'])
  })
})

describe('the two lines', () => {
  it('are different sentences — one line for both is the bug', async () => {
    const { paintNote } = await load()
    expect(paintNote(true)).not.toBe(paintNote(false))
  })
})
