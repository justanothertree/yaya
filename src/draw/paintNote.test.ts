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
 *   · that each claim is what actually happens to a kept drawing — signed in, signed out, and
 *     signed in with the account paused — asked of the real gallery and the real watcher with only
 *     the network stood in. If drawings ever stop syncing, this file goes red beside the sentence
 *     that would then be lying.
 *
 * Neither half can see the ROOM, which is where the bug was: src/sections/PaintRoom.note.test.tsx
 * renders it for each kind of visitor, and `viewer` is a required prop so App cannot forget it.
 *
 * ⚠️ THREE LINES, NOT TWO: a member whose account is PAUSED is signed in and still cannot keep
 * anything there — library_put refuses them — so the member's line was false for exactly them, and
 * this file's double never said so, because it took whatever it was sent.
 *
 * ⚠️ AND FOUR, NOT THREE: a build with no Supabase environment has no members' side at all — the
 * README's "runs fully without a backend" — so there is no Sign in in the nav and no account for a
 * drawing to follow. The visitor's line told that build to sign in, because `!financeOn` was
 * folded into the visitor's case, and every fixture here had `financeOn: true`, so nothing asked.
 */

const net = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  /** what library_put refused, by name — asked, and answered no */
  refused: [] as unknown[],
  /** the caller's account is suspended, as `is_suspended(auth.uid())` would answer */
  paused: false,
}))

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      /* ⚠️ THE SERVER'S GUARD, IN THE SERVER'S WORDS. library_put has refused a suspended caller
         since 20261103173426_a_suspended_member_stops_writing: `raise exception 'your account is
         suspended'`, which arrives as P0001. Without it this double accepted the one write the
         real function refuses, and hid the one state the member's line is false in. */
      if (fn === 'library_put' && net.paused) {
        net.refused.push(args.p_name)
        return { data: null, error: { code: 'P0001', message: 'your account is suspended' } }
      }
      net.calls.push({ fn, args })
      /* an account with nothing in it yet, which says so with an empty list, and takes whatever
         else it is sent */
      const asked = fn === 'library_index' || fn === 'library_bodies'
      return { data: asked ? [] : null, error: null }
    },
  }),
}))

/** who is looking, as App's `viewer` says it */
const MEMBER = { financeOn: true, authed: true, suspended: false }
const PAUSED = { financeOn: true, authed: true, suspended: true }
const VISITOR = { financeOn: true, authed: false, suspended: false }
/** a build with no Supabase environment, where App forces `authed` false — see its auth effect */
const NO_BACKEND = { financeOn: false, authed: false, suspended: false }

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

/** the drawings that reached the account, by name — a refused one never did */
const artSent = () =>
  net.calls
    .filter((c) => c.fn === 'library_put' && c.args.p_kind === 'art')
    .map((c) => c.args.p_name)

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', fakeStorage)
  net.calls.length = 0
  net.refused.length = 0
  net.paused = false
})

describe('signed in', () => {
  it('says what you keep follows your account, and never that nothing is uploaded', async () => {
    const { paintNote } = await load()
    expect(paintNote(MEMBER)).toMatch(/account/i)
    expect(paintNote(MEMBER)).not.toMatch(/upload/i)
    expect(paintNote(MEMBER)).not.toMatch(/this browser/i)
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
    expect(paintNote(VISITOR)).toMatch(/this browser/i)
    expect(paintNote(VISITOR)).toMatch(/sign in/i)
    expect(paintNote(VISITOR)).toMatch(/account/i)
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

describe('signed in, with the account paused', () => {
  it('says it stays in this browser while the account is paused, and never to sign in', async () => {
    const { paintNote } = await load()
    expect(paintNote(PAUSED)).toMatch(/this browser/i)
    expect(paintNote(PAUSED)).toMatch(/paused/i)
    /* they ARE signed in; and their keeps do not follow the account, which refuses them */
    expect(paintNote(PAUSED)).not.toMatch(/sign in/i)
    expect(paintNote(PAUSED)).not.toMatch(/follows/i)
  })

  it('and a drawing kept then is refused by the account, stays here, and follows once the pause lifts', async () => {
    net.paused = true
    const first = await load()
    const stop = first.cloud.watchLibrary(() => 'u1')
    first.gallery.saveArt(drawing('Dusk'))
    await drain()
    /* it WAS sent — this is the account saying no, not the watcher never asking */
    expect(net.refused).toEqual(['Dusk'])
    expect(artSent()).toEqual([])
    stop()

    /* the pause is lifted; a refused keep stays owed on disk, so the next load sends it */
    net.paused = false
    const next = await load()
    /* still in this browser, as the line says */
    expect(next.gallery.gallery().map((a) => a.name)).toEqual(['Dusk'])
    await next.cloud.syncLibrary('u1')
    expect(artSent()).toEqual(['Dusk'])
  })
})

describe('a build with no backend', () => {
  it('says it stays in this browser, and never to sign in or that an account is involved', async () => {
    const { paintNote } = await load()
    expect(paintNote(NO_BACKEND)).toMatch(/this browser/i)
    /* there is no Sign in on this build (places.ts gates it on financeOn) and no account */
    expect(paintNote(NO_BACKEND)).not.toMatch(/sign in/i)
    expect(paintNote(NO_BACKEND)).not.toMatch(/account/i)
  })

  it('and a drawing kept there is never sent, and is still here on the next load', async () => {
    /* nobody can sign in, so App never starts a sync or a watcher — nothing runs but the keep */
    const first = await load()
    first.gallery.saveArt(drawing('Noon'))
    await drain()
    expect(net.calls).toEqual([])

    const next = await load()
    expect(next.gallery.gallery().map((a) => a.name)).toEqual(['Noon'])
  })
})

describe('the four lines', () => {
  it('are different sentences — one line for two of them is the bug', async () => {
    const { paintNote } = await load()
    const lines = [MEMBER, PAUSED, VISITOR, NO_BACKEND].map(paintNote)
    expect(new Set(lines).size).toBe(4)
  })
})
