// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

/**
 * The map maker's "On your account" list, when the list could not be read.
 *
 * A failed `park_map_mine` came back as `[]`, so the list of maps the account holds and this
 * browser does not simply was not drawn — an account holding a map perfectly well looked like it
 * had eaten it, which is the exact thing that list was added to stop (see its own note). Nothing
 * on screen said a read had failed, and nothing offered to ask again.
 */
type Answer = { data: unknown; error: unknown; status?: number }
const FAILED: Answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

/** a read that has been asked and not answered — the window between mount and the first answer */
const PENDING = (): Promise<Answer> => new Promise<Answer>(() => {})

/** what park_map_mine answers, in turn — or, as a function, the account as it stands when asked */
let mine: Array<Answer | Promise<Answer> | (() => Answer)> = []
/** what park_map_get answers, by name — the account's own copy of a map, packed */
let bodies: Record<string, unknown> = {}
const calls: Array<{ fn: string; args: unknown }> = []

/**
 * THE ACCOUNT, as park_map_put_expecting holds it: each name's row id and stamp. Every list served
 * says what the account holds at that moment, so it is taken as the truth from then on, and every
 * write the double lets through changes it — the server's rule (supabase/migrations/
 * 20261211201305_park_map_put_expecting.sql) in its own terms: a write naming no copy goes in only where the account holds
 * none, a write naming a copy only over that copy, and anything else is refused PT409 with the
 * account's stamp, or 'none', as the detail.
 */
let account = new Map<string, { id: string; at: string }>()
/** another device, keeping or deleting a name after the press read the list and before it wrote */
let elsewhere: (() => void) | null = null
/** the stamps a write is answered with: six digits after the second, and always later */
let ticks = 0
const stamp = () => `2026-12-05T10:00:00.${String(++ticks).padStart(6, '0')}+00:00`
const PHONE = '2026-12-04T18:30:00.700001+00:00'
/** the account as the next read of the list will find it */
const theAccount = (): Answer => ({
  data: [...account].map(([name, r]) => ({ id: r.id, name, bytes: 4096, updated_at: r.at })),
  error: null,
  status: 200,
})
function putExpecting(args: unknown): Answer {
  const { p_name, p_expected } = args as { p_name: string; p_expected: string | null }
  elsewhere?.()
  elsewhere = null
  const held = account.get(p_name)
  if (p_expected === null ? held : held?.at !== p_expected)
    return {
      data: null,
      error: {
        code: 'PT409',
        message: 'that map changed on your account since it was read',
        details: held?.at ?? 'none',
        hint: 'read your maps again',
      },
      status: 409,
    }
  const at = stamp()
  account.set(p_name, { id: held?.id ?? `m-new-${ticks}`, at })
  return { data: at, error: null, status: 200 }
}
/** who the auth library says is signed in now — a test signs out elsewhere by clearing it */
let session: { user: { id: string } } | null = { user: { id: 'u1' } }
/**
 * what getSession says beside it: nothing, an error (a refresh that failed on the network answers
 * `{ session: null, error }` — auth-js's __loadSession), or a throw (a full localStorage)
 */
let sessionSays: null | { name: string; message: string } | 'throws' = null
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args })
      if (fn === 'park_map_mine') {
        const next = mine.shift() ?? FAILED
        const answer = await (typeof next === 'function' ? next() : next)
        if (Array.isArray(answer.data))
          account = new Map(
            (answer.data as Array<{ id: string; name: string; updated_at: string }>).map((r) => [
              r.name,
              { id: r.id, at: r.updated_at },
            ]),
          )
        return answer
      }
      if (fn === 'park_map_put_expecting') return putExpecting(args)
      if (fn === 'park_map_get') {
        const body = bodies[(args as { p_name: string }).p_name]
        return body ? { data: body, error: null, status: 200 } : FAILED
      }
      return { data: null, error: { message: fn }, status: 500 }
    },
    auth: {
      getSession: async () => {
        if (sessionSays === 'throws') throw new Error('QuotaExceededError')
        return { data: { session }, error: sessionSays }
      },
    },
  }),
}))

/** the draft store, in memory: what a reload finds — kept between mounts the way IndexedDB is */
const draftRows = new Map<string, unknown>()
vi.mock('../drafts/device', async () => {
  const { makeDrafts, memoryBackend } = await import('../drafts/drafts')
  return { drafts: makeDrafts(memoryBackend(draftRows), () => 'u1') }
})

/**
 * The account's list. `at` is when every row in it was last written — every write stamps
 * `updated_at` afresh, so a different `at` under the same name is a different copy.
 */
const onAccount = (names: string[], at = '2026-12-01T09:00:00Z'): Answer => ({
  data: names.map((name, i) => ({ id: `m${i}`, name, bytes: 4096, updated_at: at })),
  error: null,
  status: 200,
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

async function open() {
  const { MapMaker } = await import('./MapMaker')
  render(<MapMaker />)
  await settle()
}

const fetchButton = (name: string) =>
  screen.queryByRole('button', { name: new RegExp(`⤓ ${name}`) })

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  calls.length = 0
  draftRows.clear()
  mine = []
  bodies = {}
  session = { user: { id: 'u1' } }
  sessionSays = null
  account = new Map()
  elsewhere = null
  ticks = 0
})
afterEach(() => cleanup())

describe('the maps on your account, in the map maker', () => {
  it('lists a map the account holds and this browser does not', async () => {
    /* the control: the list renders, so its absence below is about the read */
    mine = [onAccount(['Faraway'])]
    await open()
    expect(fetchButton('Faraway')).not.toBeNull()
    expect(screen.queryByText(/Couldn’t load/)).toBeNull()
  })

  it('says a failed read failed, rather than drawing an account with nothing on it', async () => {
    mine = [FAILED]
    await open()
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn’t load the maps on your account/)
  })

  it('finds the account’s maps again from Retry', async () => {
    mine = [FAILED, onAccount(['Faraway'])]
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(fetchButton('Faraway')).not.toBeNull()
  })

  /* ⚠️ COULD NOT TELL WHO YOU ARE IS A FAILED READ TOO (found in review): it stopped the mount
     there, so the list never drew and nothing said why — the same silence the alert exists for */
  it('says so when whether you are signed in could not be read, and Retry asks both again', async () => {
    session = null
    sessionSays = { name: 'AuthRetryableFetchError', message: 'Failed to fetch' }
    mine = [onAccount(['Faraway'])]
    await open()
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn’t load the maps on your account/)
    session = { user: { id: 'u1' } }
    sessionSays = null
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(fetchButton('Faraway')).not.toBeNull()
  })

  it('and says nothing of the sort to somebody signed out', async () => {
    session = null
    await open()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(reads()).toHaveLength(0)
  })
})

/**
 * ⬇ Keep, signed in, was `park_map_put` — and that REPLACES BY NAME on the account, with no check of
 * which copy it replaces. (It is park_map_put_expecting now, which names the copy; the last tests
 * here are about the two round trips only that could close.)
 *
 * The button said "Replace that map" only when THIS BROWSER held the name, so a map kept on a phone
 * — on the account, not here — was written over by a Keep on a laptop, which then said `Kept "Map".`
 * A blank name is "Map", so two unnamed maps on two devices were enough. Round 1 asked the account
 * only when its list was unknown, which left three ways through, each found in review: a list read
 * at mount is STALE by the time a long-open page is kept from, a failed check left a browser copy
 * that made the next press a Replace nobody had checked, and a Replace that came from this browser's
 * copy was taken as permission over the account's copy of the same name.
 */
const art: Drawing = {
  v: 1,
  name: 'rock',
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
}
const doc = (name: string): MapDoc => ({
  v: 1,
  name,
  palette: [art],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
})

/** the board holding a map of this browser's, opened and renamed — `local` more kept beside it */
async function onBoard(name: string, local: string[] = []) {
  const { saveMap } = await import('./maps')
  for (const n of ['Here', ...local]) saveMap(doc(n))
  await open()
  fireEvent.click(screen.getByRole('button', { name: /🗺 Here/ }))
  fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: name } })
  await settle()
}

const keepButton = () => screen.getByRole('button', { name: /^⬇/ })
async function pressKeep() {
  fireEvent.click(keepButton())
  await settle()
}
const puts = () => calls.filter((c) => c.fn === 'park_map_put_expecting')
const reads = () => calls.filter((c) => c.fn === 'park_map_mine')
const said = () => screen.getByRole('status').textContent
const inThisBrowser = async (name: string) =>
  (await import('./maps')).parkMaps().some((m) => m.name === name)

describe('⬇ Keep, signed in', () => {
  it('says Replace for a name only the account holds, blank being "Map"', async () => {
    mine = [onAccount(['Map']), onAccount(['Map'])]
    await onBoard('')
    expect(keepButton().textContent).toMatch(/Replace that map/)
    /* the button said Replace because of the ACCOUNT's list, and the press finds that same copy
       there — so the person was warned about the very map this replaces, and it writes */
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Map' })
  })

  it('says Keep for a name nobody holds, in any case', async () => {
    /* the control for the one above: Replace is about the name, not about there being a list */
    mine = [onAccount(['Map'])]
    await onBoard('Faraway')
    expect(keepButton().textContent).toMatch(/Keep the map/)
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'map ' } })
    expect(keepButton().textContent).toMatch(/Replace that map/)
  })

  it('keeps it nowhere when the account’s maps could not be checked, and says so', async () => {
    mine = [FAILED, FAILED]
    await onBoard('Faraway')
    expect(keepButton().textContent).toMatch(/Keep the map/)
    await pressKeep()
    expect(puts()).toHaveLength(0)
    /* asked at the press, not only at mount */
    expect(reads()).toHaveLength(2)
    /* ⚠️ nor a copy in this browser: it would turn the button to Replace on the strength of a
       read that failed — see the next test. The draft keeps the board across a reload. */
    expect(await inThisBrowser('Faraway')).toBe(false)
    expect(keepButton().textContent).toMatch(/Keep the map/)
    expect(said()).toMatch(/^Not kept/)
    expect(said()).toMatch(/couldn’t check the maps on your account/)
    /* renamed since it was opened, so there is unkept work — which the draft holds */
    expect(said()).toMatch(/a reload offers it back/)
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  })

  it('does not let a failed check turn the next press into a write over the account’s copy', async () => {
    /* ⚠️ the round-1 hole: the failed check kept a browser copy, the button turned to Replace on
       the strength of it, and the next press wrote over the phone's "Faraway" without asking */
    mine = [FAILED, FAILED, onAccount(['Faraway'])]
    await onBoard('Faraway')
    await pressKeep()
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(said()).toMatch(/already has a map called "Faraway"/)
  })

  it('asks again at the press, and turns to Replace rather than writing over what it finds', async () => {
    mine = [FAILED, onAccount(['Faraway']), onAccount(['Faraway'])]
    await onBoard('Faraway')
    expect(keepButton().textContent).toMatch(/Keep the map/)
    await pressKeep()
    expect(puts()).toHaveLength(0)
    /* nor here: a copy in this browser would mark the account's as this browser's too */
    expect(await inThisBrowser('Faraway')).toBe(false)
    expect(keepButton().textContent).toMatch(/Replace that map/)
    expect(said()).toMatch(/already has a map called "Faraway"/)
    expect(fetchButton('Faraway')).not.toBeNull()
    /* and now that it has said so, Replace does — after asking once more, and finding the same copy */
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Faraway' })
    /* mount, the first press, and this one — the write came straight after its own ask */
    const before = calls.slice(0, calls.indexOf(puts()[0]))
    expect(before.filter((c) => c.fn === 'park_map_mine')).toHaveLength(3)
    expect(before.at(-1)?.fn).toBe('park_map_mine')
  })

  it('asks at every press, so a map another device kept since the page loaded is not written over', async () => {
    /* ⚠️ the list ANSWERED at mount — nothing called "Map" — and a phone kept one afterwards. A
       list read once is stale for as long as the page stays open, which for an editor is hours */
    mine = [onAccount([]), onAccount(['Map'])]
    await onBoard('')
    expect(keepButton().textContent).toMatch(/Keep the map/)
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(said()).toMatch(/already has a map called "Map"/)
    expect(keepButton().textContent).toMatch(/Replace that map/)
  })

  it('takes a Replace from this browser’s copy as nothing about the account’s: it asks once, naming it', async () => {
    /* "Here" is in this browser AND on the account. The page cannot tell whether they are the
       same map — maps do not sync, and the account's may be a phone's newer one — and the list
       that shows the account's can only mark the name as being in both places */
    mine = [onAccount(['Here']), onAccount(['Here']), onAccount(['Here'])]
    await onBoard('Here')
    expect(keepButton().textContent).toMatch(/Replace that map/)
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(said()).toMatch(/Your account has a map called "Here" too/)
    expect(keepButton().textContent).toMatch(/Replace it on your account too/)
    /* one extra press, on a button that names the account, and only then */
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Here' })
  })

  it('asks again if the account’s copy changed between the warning and the press', async () => {
    mine = [
      onAccount(['Here']),
      onAccount(['Here'], '2026-12-01T09:00:00Z'),
      onAccount(['Here'], '2026-12-01T09:05:00Z'),
    ]
    await onBoard('Here')
    await pressKeep()
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(said()).toMatch(/"Here" on your account has changed/)
  })

  it('writes a Replace from this browser’s copy at once when the account has no map by that name', async () => {
    /* the control for the two above: the common flow costs no extra press unless there is
       something on the account to lose */
    mine = [onAccount([]), onAccount([])]
    await onBoard('Here')
    expect(keepButton().textContent).toMatch(/Replace that map/)
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Here' })
  })

  it('writes nothing from a button that already said Replace when the check fails', async () => {
    /* ⚠️ THIS PINNED THE OPPOSITE IN ROUND 1 ("writes as before from a button that already said
       Replace, list or no list"). Replace there was this browser's word, and the account's
       "Here" may be a different map — so a failed check is not a yes, whatever the label said */
    mine = [FAILED, FAILED]
    await onBoard('Here')
    expect(keepButton().textContent).toMatch(/Replace that map/)
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(said()).toMatch(/^Not kept/)
    /* opened and unchanged, so no draft is held and none is promised */
    expect(said()).not.toMatch(/reload/)
  })

  it('keeps a new name on the account when the second ask answers', async () => {
    /* the control for the ones above: the check holds back a write over something, not every write */
    mine = [FAILED, onAccount(['Elsewhere'])]
    await onBoard('Faraway')
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Faraway' })
    expect(said()).toBe('Kept "Faraway".')
  })

  it('replaces what this page itself put on the account without asking again', async () => {
    /* keep, carry on, keep: the account's "Faraway" is the one this page just wrote, and the
       read after that write shows the stamp the write answered with — so the second press is no
       surprise, and it names that copy */
    mine = [onAccount([]), onAccount([]), theAccount, theAccount]
    await onBoard('Faraway')
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Faraway', p_expected: null })
    expect(keepButton().textContent).toMatch(/Replace it on your account too/)
    await pressKeep()
    expect(puts()).toHaveLength(2)
    expect(puts()[1].args).toMatchObject({
      p_name: 'Faraway',
      p_expected: '2026-12-05T10:00:00.000001+00:00',
    })
    expect(said()).toBe('Kept "Faraway".')
  })

  /**
   * ⚠️ A DOUBLE PRESS IS ONE KEEP (found in review). With nothing holding the button, the second
   * press read the same list as the first, wrote expecting no copy, was refused as lost over the
   * first press's own write, and finished last: "Not kept — changed just now" about a map that was
   * on the account and in this browser both.
   */
  it('takes a second press while the first is still out as nothing, not as a lost race', async () => {
    mine = [onAccount([]), theAccount, theAccount, theAccount, theAccount]
    await onBoard('Faraway')
    fireEvent.click(keepButton())
    const downWhileOut = (keepButton() as HTMLButtonElement).disabled
    fireEvent.click(keepButton())
    await settle()
    expect([puts().length, said()]).toEqual([1, 'Kept "Faraway".'])
    expect(downWhileOut).toBe(true)
    /* and it comes back up once answered: the next press is the page's own copy, named */
    expect((keepButton() as HTMLButtonElement).disabled).toBe(false)
    await pressKeep()
    expect(puts()).toHaveLength(2)
    expect(puts()[1].args).toMatchObject({
      p_name: 'Faraway',
      p_expected: '2026-12-05T10:00:00.000001+00:00',
    })
    expect(said()).toBe('Kept "Faraway".')
  })

  it('does not write by name while the account’s list is still being read', async () => {
    /* ⚠️ "not asked yet" is not "nothing on your account" — see the same test in the park */
    mine = [PENDING(), onAccount(['Faraway'])]
    await onBoard('Faraway')
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(keepButton().textContent).toMatch(/Replace that map/)
  })

  /**
   * ⚠️ SIGNED OUT SINCE THE PAGE LOADED IS SIGNED OUT (found in review). Whether anybody was signed
   * in was asked once, at mount, so after a sign-out in another tab every Keep asked the account
   * as nobody, was refused, and said "Not kept… Press again" about a press that could never work —
   * while signed out, the browser is the only copy and there is no account list to hide anything
   * from, so the old rule is the right one.
   */
  it('keeps it in this browser after a sign-out elsewhere, rather than refusing every press', async () => {
    mine = [onAccount([]), FAILED]
    await onBoard('Faraway')
    session = null
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(await inThisBrowser('Faraway')).toBe(true)
    expect(said()).toBe('Kept "Faraway".')
  })

  /**
   * ⚠️ BUT COULD NOT ASK IS NOT SIGNED OUT (found in review, lib/read.ts's own rule). With the
   * access token expired — a laptop waking, a tab back after an hour — getSession refreshes over
   * the network, and a refresh that fails answers \`{ session: null, error }\`. Read as signed out,
   * that press saved to this browser only and said `Kept`, for a map the account never got: the
   * exact path the press-time check exists to close. It is a failed ask like any other.
   */
  it('keeps it nowhere when whether you are signed in could not be read, and says so', async () => {
    for (const fails of [
      { name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
      'throws',
    ] as const) {
      cleanup()
      localStorage.clear()
      draftRows.clear()
      calls.length = 0
      session = { user: { id: 'u1' } }
      sessionSays = null
      mine = [onAccount([])]
      await onBoard('Faraway')
      session = null
      sessionSays = fails
      await pressKeep()
      expect([fails, puts().length]).toEqual([fails, 0])
      expect([fails, await inThisBrowser('Faraway')]).toEqual([fails, false])
      expect([fails, said()]).toEqual([fails, expect.stringMatching(/^Not kept — couldn’t check/)])
    }
  })

  it('and keeps it on the account after a sign-in elsewhere', async () => {
    /* the other direction of the same stale answer: signed out at mount, signed in since */
    session = null
    mine = [onAccount([])]
    await onBoard('Faraway')
    session = { user: { id: 'u1' } }
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(reads()).toHaveLength(2)
  })

  it('knows the account holds what it has just kept there, though this browser is full', async () => {
    /* ⚠️ the list is read once, so it was stale about this page's own write: a map kept to the
       account alone (this browser full) left the button saying Keep for the name it now held */
    mine = [onAccount(['Elsewhere']), onAccount(['Elsewhere']), onAccount(['Elsewhere', 'Faraway'])]
    await onBoard('Faraway', ['A', 'B', 'C', 'D', 'E', 'F'])
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(await inThisBrowser('Faraway')).toBe(false)
    expect(said()).toMatch(/on your account\. This browser is full/)
    expect(keepButton().textContent).toMatch(/Replace that map/)
  })

  /**
   * ⚠️ A READ-BACK THAT FAILED STILL LEAVES THIS PAGE A RECORD (found in review). It cleared the
   * agreement, and with none, the list's copy of the name counted as one the press may replace —
   * so a phone's "Faraway", kept after this page's own write and shown by a Retry, was written
   * over by the next press with nothing asked.
   */
  it('asks before replacing a copy kept elsewhere after its own write could not be read back', async () => {
    mine = [
      onAccount(['Elsewhere']),
      onAccount(['Elsewhere']),
      FAILED,
      onAccount(['Elsewhere', 'Faraway'], '2026-12-02T09:00:00Z'),
      onAccount(['Elsewhere', 'Faraway'], '2026-12-02T09:00:00Z'),
    ]
    await onBoard('Faraway', ['A', 'B', 'C', 'D', 'E', 'F'])
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(await inThisBrowser('Faraway')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(1)
    /* asked, not written: this page never learned which copy it wrote, so it says the account has one */
    expect(said()).toMatch(
      /Your account already has a map called "Faraway". Press again to replace it/,
    )
  })
})

/**
 * Another device keeping the same name INSIDE a press — the two round trips no check in the page can
 * close, because each is a moment the page is not looking. park_map_put replaced by name and answered
 * with nothing; park_map_put_expecting writes only over the copy the press read, and answers with the
 * stamp it wrote.
 */
describe('⬇ Keep, while another device keeps the same name', () => {
  it('writes nothing anywhere when a phone keeps the name between the ask and the write', async () => {
    /* the press read no "Faraway", and the phone's landed before the write did */
    mine = [onAccount([]), onAccount([]), theAccount, theAccount]
    await onBoard('Faraway')
    elsewhere = () => account.set('Faraway', { id: 'm-phone', at: PHONE })
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Faraway', p_expected: null })
    /* the phone's copy is the account's, and this browser has no copy to hide it behind */
    expect(account.get('Faraway')).toEqual({ id: 'm-phone', at: PHONE })
    expect(await inThisBrowser('Faraway')).toBe(false)
    expect(said()).toBe(
      'Not kept — "Faraway" on your account changed just now. It is still on this board, and a reload offers it back. Press again to replace it.',
    )
    /* and the next press has been told: it replaces the phone's copy, naming it */
    await pressKeep()
    expect(puts()).toHaveLength(2)
    expect(puts()[1].args).toMatchObject({ p_name: 'Faraway', p_expected: PHONE })
    expect(said()).toBe('Kept "Faraway".')
    expect(await inThisBrowser('Faraway')).toBe(true)
  })

  it('says the account’s copy went, when it was deleted between the ask and the write', async () => {
    /* opened from the account, and deleted there from a phone while the press was out */
    const { packMapDoc } = await import('./maps')
    bodies = { Faraway: packMapDoc(doc('Faraway')) }
    mine = [onAccount(['Faraway'], PHONE), onAccount(['Faraway'], PHONE), theAccount, theAccount]
    await open()
    fireEvent.click(fetchButton('Faraway')!)
    await settle()
    elsewhere = () => account.delete('Faraway')
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Faraway', p_expected: PHONE })
    expect(account.has('Faraway')).toBe(false)
    expect(await inThisBrowser('Faraway')).toBe(false)
    /* opened and unchanged, so there is no draft to promise */
    expect(said()).toBe(
      'Not kept — "Faraway" was deleted from your account just now. Press again to keep it there.',
    )
    await pressKeep()
    expect(puts()).toHaveLength(2)
    expect(puts()[1].args).toMatchObject({ p_name: 'Faraway', p_expected: null })
    expect(account.has('Faraway')).toBe(true)
  })

  it('asks before the next press when a phone keeps the name between the write and the read after it', async () => {
    /* this page's write landed; the phone's landed on top before the list was read again, so the
       list shows a copy this page did not write — and it must not be taken for this page's own */
    mine = [
      onAccount([]),
      onAccount([]),
      /* a write over a row keeps its id, so only the stamp tells the phone's copy from this page's */
      () => {
        account.set('Faraway', { id: account.get('Faraway')!.id, at: PHONE })
        return theAccount()
      },
      theAccount,
    ]
    await onBoard('Faraway')
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(said()).toBe('Kept "Faraway".')
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(account.get('Faraway')).toEqual({ id: 'm-new-1', at: PHONE })
    expect(said()).toMatch(/Your account has a map called "Faraway" too, which may not be this one/)
  })
})

/**
 * A map too big for this browser, kept under a name this browser already holds.
 *
 * saveMap refuses it at the size check, BEFORE it drops the old same-name entry — so the older copy
 * stays, and the account holds the new one. It said "not stored here", which is false, and on a
 * later visit that older copy was the only "Garden" the page showed (the account's was left out of
 * "On your account" by the name — it is marked there now), so the next Replace from it went over
 * the account's newer map.
 */
describe('⬇ Keep, a map too big for this browser', () => {
  /* a ground of real strokes, not a padded field — so it is too big for the reason a person's is */
  const big = (name: string): MapDoc => ({
    ...doc(name),
    ground: {
      v: 1,
      name: 'ground',
      ratio: 1,
      bg: null,
      strokes: Array.from({ length: 80 }, (_, s) => ({
        t: 'brush' as const,
        c: '#4a7c3f',
        a: 1,
        w: 0.01,
        p: Array.from({ length: 2000 }, (_, i) => ((i * 7919 + s * 104729) % 10007) / 10007),
      })),
    },
  })

  it('says an older copy is still in this browser, and that copy is no Replace on the account', async () => {
    const { saveMap, packMapDoc, mapBytes, MAP_LIMIT } = await import('./maps')
    /* the fixture is what it says: over this browser's ceiling, and under the account's 2MB */
    expect(mapBytes(big('Big'))).toBeGreaterThan(MAP_LIMIT.bytes)
    expect(mapBytes(big('Big'))).toBeLessThan(2 * 1024 * 1024)
    saveMap(doc('Garden'))
    bodies = { Big: packMapDoc(big('Big')) }
    mine = [
      onAccount(['Big']),
      onAccount(['Big']),
      onAccount(['Big', 'Garden']),
      onAccount(['Big', 'Garden']),
    ]
    await open()
    /* the big one comes from the account, and is kept here as "Garden" */
    fireEvent.click(fetchButton('Big')!)
    await settle()
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'Garden' } })
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Garden' })
    expect(said()).toMatch(/^Kept "Garden" on your account\./)
    expect(said()).toMatch(/older copy/)
    expect(said()).not.toMatch(/not stored here/)
    /* the older copy is still here, untouched — not this branch's to delete */
    expect(await inThisBrowser('Garden')).toBe(true)
    /* ⚠️ and opening it does not make it the account's: the next press asks before replacing
       the newer "Garden" this page has just put there */
    fireEvent.click(screen.getByRole('button', { name: /🗺 Garden/ }))
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(said()).toMatch(/Your account has a map called "Garden" too/)
  })

  /**
   * ⚠️ AND NOT WHEN IT IS OPENED WHILE THE WRITE IS STILL BEING READ BACK (found in review). The
   * read after the write set its agreement after an await, about whatever board was up by then —
   * and the message it had just shown, "an older copy", is an invitation to open exactly that copy
   * inside the round trip. The agreement it earned was about the big board, so it went over the
   * account's newer map with no confirming press.
   */
  it('nor when that copy is opened while the write is still being read back', async () => {
    const { saveMap, packMapDoc } = await import('./maps')
    saveMap(doc('Garden'))
    bodies = { Big: packMapDoc(big('Big')) }
    let readBack: (a: Answer) => void = () => {}
    mine = [
      onAccount(['Big']),
      onAccount(['Big']),
      new Promise<Answer>((r) => (readBack = r)),
      onAccount(['Big', 'Garden']),
    ]
    await open()
    fireEvent.click(fetchButton('Big')!)
    await settle()
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'Garden' } })
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(said()).toMatch(/older copy/)
    /* inside the round trip: the copy the message points at */
    fireEvent.click(screen.getByRole('button', { name: /🗺 Garden/ }))
    await settle()
    readBack(onAccount(['Big', 'Garden']))
    await settle()
    expect(keepButton().textContent).not.toMatch(/Replace it on your account too/)
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(said()).toMatch(/Your account has a map called "Garden" too/)
  })

  /**
   * ⚠️ A LIST READ AGAIN IS NOT A NEW WARNING (found in review). A board fetched from the account
   * carries its own record of which copy it is. The list's copy of the name counted as one the
   * press may replace as well — meant for a name the button called Replace on the list's word
   * alone — so once the list was read again after a phone kept that name, the phone's copy WAS the
   * list's copy, and the laptop's board went over it with no confirming press.
   */
  it('asks before replacing a newer copy the list has been read again to show', async () => {
    const { packMapDoc } = await import('./maps')
    bodies = { Faraway: packMapDoc(doc('Faraway')) }
    mine = [
      onAccount(['Faraway'], '2026-12-01T09:00:00Z'),
      /* the press's ask fails, and Retry reads the list again — after a phone kept "Faraway" */
      FAILED,
      onAccount(['Faraway'], '2026-12-02T09:00:00Z'),
      onAccount(['Faraway'], '2026-12-02T09:00:00Z'),
    ]
    await open()
    fireEvent.click(fetchButton('Faraway')!)
    await settle()
    await pressKeep()
    expect(said()).toMatch(/couldn’t check the maps on your account/)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(said()).toMatch(/"Faraway" on your account has changed since this page read it/)
  })

  /**
   * ⚠️ A RECORD IS PER NAME (found in review). The page held ONE record, so keeping this board
   * under another name, or a press asking about another name, replaced the record of the copy it
   * was opened from. Renamed back, the board had no record for its own name, and the list's copy
   * — a phone's, by then — counted as one it may go over unasked.
   */
  it('still knows which copy it was opened from after keeping under another name', async () => {
    const { packMapDoc } = await import('./maps')
    bodies = { Garden: packMapDoc(doc('Garden')) }
    mine = [
      onAccount(['Garden'], '2026-12-01T09:00:00Z'),
      /* a phone keeps "Garden" before this page keeps "Pond" */
      onAccount(['Garden'], '2026-12-02T09:00:00Z'),
      onAccount(['Garden', 'Pond'], '2026-12-02T09:00:00Z'),
      onAccount(['Garden', 'Pond'], '2026-12-02T09:00:00Z'),
    ]
    await open()
    fireEvent.click(fetchButton('Garden')!)
    await settle()
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'Pond' } })
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Pond' })
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'Garden' } })
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(said()).toMatch(/"Garden" on your account has changed since this page read it/)
  })

  it('and after a press asked about another name', async () => {
    const { packMapDoc } = await import('./maps')
    bodies = { Garden: packMapDoc(doc('Garden')) }
    mine = [
      onAccount(['Garden', 'Lake'], '2026-12-01T09:00:00Z'),
      onAccount(['Garden', 'Lake'], '2026-12-02T09:00:00Z'),
      onAccount(['Garden', 'Lake'], '2026-12-02T09:00:00Z'),
    ]
    await open()
    fireEvent.click(fetchButton('Garden')!)
    await settle()
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'Lake' } })
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(0)
    fireEvent.change(screen.getByLabelText('What to call it'), { target: { value: 'Garden' } })
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(said()).toMatch(/"Garden" on your account has changed since this page read it/)
  })

  it('and replaces the copy it was opened from, read again unchanged, without asking', async () => {
    /* the control: the same path with nobody else writing — the agreement still holds */
    const { packMapDoc } = await import('./maps')
    bodies = { Faraway: packMapDoc(doc('Faraway')) }
    mine = [onAccount(['Faraway']), FAILED, onAccount(['Faraway']), onAccount(['Faraway'])]
    await open()
    fireEvent.click(fetchButton('Faraway')!)
    await settle()
    await pressKeep()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Faraway' })
  })
})

/**
 * A board brought back from a draft — after a reload, a pull-down on a phone, or leaving Paint.
 *
 * ⚠️ THE DRAFT CARRIES THE MAP, NOT WHERE IT CAME FROM (found in review). A map opened from the
 * account and edited is held by the draft until it is kept, and bringing it back went through
 * openDoc, which forgets every record — so the list read on the way in, which by then showed a
 * phone's newer copy, counted as one the press may go over, and it did, unasked.
 */
describe('⬇ Keep, a board brought back from a draft', () => {
  const draftOf = async (name: string) => {
    const { draftKey } = await import('../drafts/drafts')
    draftRows.set(draftKey('map', 'u1'), { v: 1, at: Date.now(), body: doc(name) })
  }

  it('asks once before replacing a copy of that name the account holds', async () => {
    await draftOf('Garden')
    mine = [
      onAccount(['Garden'], '2026-12-02T09:00:00Z'),
      onAccount(['Garden'], '2026-12-02T09:00:00Z'),
      onAccount(['Garden'], '2026-12-02T09:00:00Z'),
      onAccount(['Garden'], '2026-12-02T09:00:00Z'),
    ]
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Bring it back' }))
    await settle()
    expect(keepButton().textContent).toMatch(/Replace that map/)
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(said()).toMatch(
      /Your account already has a map called "Garden". Press again to replace it/,
    )
    /* once: the second press has been told what it replaces */
    await pressKeep()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].args).toMatchObject({ p_name: 'Garden' })
  })

  it('and keeps it at once under a name the account does not hold', async () => {
    /* the control: the record of an unknown copy matches nothing, and asks about nothing */
    await draftOf('Garden')
    mine = [onAccount(['Elsewhere']), onAccount(['Elsewhere']), onAccount(['Elsewhere', 'Garden'])]
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Bring it back' }))
    await settle()
    await pressKeep()
    expect(puts()).toHaveLength(1)
  })
})

/**
 * "Explore it now", the door beside the sentence a Keep says (live playtest, build 177d306,
 * 22 Dec 2026: a kept map was Games, then Minions, then The park, then a list away from being
 * walked).
 *
 * ⚠️ THE PARK LISTS A MAP OF YOUR OWN FROM THIS BROWSER'S STORE AND NOWHERE ELSE, so the door is
 * about ONE of the things a Keep can do: the browser's copy landing. "Kept on your account" with
 * this browser full is a kept map the park cannot show, and a door there would lead to a gate
 * without it. Every outcome of a press is asked, and what is asked is whether the door is on the
 * page and where it lands — never which sentence was said.
 */
describe('⬇ Keep → explore it now', () => {
  const door = () => screen.queryByRole('link', { name: '🌳 Explore it now' })
  const anyDoor = () => screen.queryByRole('link', { name: /explore/i })
  /** somebody to walk in as — without one the park draws nothing, and the door says so instead */
  const withMinion = async () => {
    const { savePet } = await import('../pets/pets')
    expect(savePet('Pebble', art)).not.toBeNull()
  }
  /** the page gone and nothing held over, so the next mount is a fresh maker — not the draft
      an unkept press leaves behind, which would be offered back instead of the board */
  const again = () => {
    cleanup()
    draftRows.clear()
  }
  const lands = async (hash: string) => {
    const { gameFromHash, parkAsked } = await import('../nav/places')
    return { game: gameFromHash('', hash), asked: parkAsked(hash) }
  }

  it('is offered when the map is kept on the account and in this browser', async () => {
    await withMinion()
    mine = [onAccount([]), onAccount([]), theAccount]
    await onBoard('Faraway')
    expect(anyDoor()).toBeNull()
    await pressKeep()
    expect([said(), await inThisBrowser('Faraway')]).toEqual(['Kept "Faraway".', true])
    expect(await lands(door()!.getAttribute('href')!)).toEqual({
      game: 'park',
      asked: { walk: null, map: 'Faraway' },
    })
  })

  it('is offered signed out, where this browser is the only copy', async () => {
    await withMinion()
    session = null
    await onBoard('Salt & Pepper')
    await pressKeep()
    expect(puts()).toHaveLength(0)
    expect(await inThisBrowser('Salt & Pepper')).toBe(true)
    expect((await lands(door()!.getAttribute('href')!)).asked.map).toBe('Salt & Pepper')
  })

  it('goes there the way the site’s own links do: the address bar, and App told', async () => {
    await withMinion()
    session = null
    await onBoard('Faraway')
    await pressKeep()
    const { whenFollowed } = await import('../nav/followHere')
    const asked: string[] = []
    const off = whenFollowed((s) => asked.push(s))
    fireEvent.click(door()!)
    off()
    expect(asked).toEqual(['games'])
    expect((await lands(window.location.hash)).asked.map).toBe('Faraway')
  })

  it('is not offered for a map only the account took, because the park cannot list it', async () => {
    await withMinion()
    mine = [onAccount(['Elsewhere']), onAccount(['Elsewhere']), onAccount(['Elsewhere', 'Faraway'])]
    await onBoard('Faraway', ['A', 'B', 'C', 'D', 'E', 'F'])
    await pressKeep()
    /* kept — and not here */
    expect(puts()).toHaveLength(1)
    expect(await inThisBrowser('Faraway')).toBe(false)
    expect(anyDoor()).toBeNull()
  })

  it('is not offered when the press could not check, lost to another device, or nowhere took it', async () => {
    await withMinion()
    /* could not check the account's maps: nothing written anywhere */
    mine = [FAILED, FAILED]
    await onBoard('Faraway')
    await pressKeep()
    expect([puts().length, await inThisBrowser('Faraway'), anyDoor()]).toEqual([0, false, null])
    again()

    /* a phone kept the name between the ask and the write: refused as lost, nothing written here */
    mine = [onAccount([]), onAccount([]), theAccount, theAccount]
    await onBoard('Faraway')
    elsewhere = () => account.set('Faraway', { id: 'm-phone', at: PHONE })
    await pressKeep()
    expect([await inThisBrowser('Faraway'), anyDoor()]).toEqual([false, null])
    again()

    /* signed out with this browser full: nowhere took it */
    session = null
    const { saveMap } = await import('./maps')
    for (const n of ['A', 'B', 'C', 'D', 'E', 'F']) saveMap(doc(n))
    await onBoard('Faraway')
    await pressKeep()
    expect([await inThisBrowser('Faraway'), anyDoor()]).toEqual([false, null])
  })

  it('leaves with the sentence it came with, whatever is said next', async () => {
    await withMinion()
    /* kept; then a press that cannot check */
    mine = [onAccount([]), onAccount([]), theAccount, FAILED]
    await onBoard('Faraway')
    await pressKeep()
    expect(door()).not.toBeNull()
    await pressKeep()
    expect(said()).toMatch(/^Not kept/)
    expect(anyDoor()).toBeNull()
    again()

    /* kept; then deleted from the list under it — a door to a map that has just gone */
    session = null
    await onBoard('Pond')
    await pressKeep()
    expect(door()).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Pond…' }))
    await settle()
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Delete “Pond”?' })).getByRole('button', {
        name: 'Delete',
      }),
    )
    await settle()
    expect([said(), anyDoor()]).toEqual(['Deleted "Pond".', null])
  })

  it('leads to Minions, and says why, when there is no minion to walk in as', async () => {
    session = null
    await onBoard('Faraway')
    await pressKeep()
    expect(await inThisBrowser('Faraway')).toBe(true)
    expect(door()).toBeNull()
    const make = screen.getByRole('link', { name: '🐾 Make a minion to explore it' })
    expect((await lands(make.getAttribute('href')!)).game).toBe('minions')
  })

  /* ⚠️ the door is still on the page when the minion it asked for is made — in the Minions window
     beside this one on the canvas — and both tests above have their answer about minions before
     the Keep, which a door that looked once, as it was drawn, passes just as well */
  it('becomes the park’s door when a first minion is made while it is showing', async () => {
    session = null
    await onBoard('Faraway')
    await pressKeep()
    expect(screen.queryByRole('link', { name: '🐾 Make a minion to explore it' })).not.toBeNull()
    await act(async () => {
      const { savePet } = await import('../pets/pets')
      expect(savePet('Pebble', art)).not.toBeNull()
    })
    expect(screen.queryByRole('link', { name: '🐾 Make a minion to explore it' })).toBeNull()
    expect(await lands(door()!.getAttribute('href')!)).toEqual({
      game: 'park',
      asked: { walk: null, map: 'Faraway' },
    })
  })

  /* ⚠️ Keep the map is in the bar at the top of the maker and its answer is drawn under the
     field — on a 360x800 phone, y142 against about y880, so the press showed nothing (found in
     review, 23 Dec 2026). happy-dom scrolls nothing; what is asked is which element the page was
     told to bring into view, and that nothing is for a press that offers no door */
  it('is brought into view when the Keep lands, and the page is not moved for a refusal', async () => {
    const asked: Element[] = []
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
    ) {
      asked.push(this)
    })
    try {
      await withMinion()
      mine = [onAccount([]), onAccount([]), theAccount, FAILED]
      await onBoard('Faraway')
      expect(asked).toEqual([])
      await pressKeep()
      expect(asked).toEqual([door()])
      /* a second press, which cannot check: a sentence and no door, so nothing is fetched */
      await pressKeep()
      expect([said(), anyDoor(), asked.length]).toEqual([
        expect.stringMatching(/^Not kept/),
        null,
        1,
      ])
    } finally {
      spy.mockRestore()
    }
  })

  /* ⚠️ THE SECOND KEEP FOUND THE DOOR ALREADY DRAWN, so what runs as a door is drawn never ran:
     seen in the pane at 360x800 on 23 Dec 2026 — Keep pressed at y120, "Kept" and the door at
     y889 from the Keep before, and the page stayed where it was. Signed out, so both presses
     land with nothing to answer in between */
  it('is brought into view again by the next Keep that lands', async () => {
    const asked: Element[] = []
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
    ) {
      asked.push(this)
    })
    try {
      await withMinion()
      session = null
      await onBoard('Faraway')
      await pressKeep()
      expect(asked).toEqual([door()])
      await pressKeep()
      expect(said()).toMatch(/^Kept/)
      expect(asked).toHaveLength(2)
      /* and it is the door on the page now that was fetched, not one that has gone */
      expect(asked[1]).toBe(door())
    } finally {
      spy.mockRestore()
    }
  })
})

/**
 * A kept map's ✕ (decided 4 Dec 2026: it asks first).
 *
 * One press deleted the map from this browser and, signed in, the account's map of that name
 * too — and neither comes back: this browser's may be the only copy there is, and the account's
 * may be a different map kept on a phone. Two maps are kept here so a delete that took the wrong
 * one, or both, would show.
 */
describe('a kept map’s ✕', () => {
  const drops = () => calls.filter((c) => c.fn === 'park_map_drop')
  const bin = (name: string) => screen.getByRole('button', { name: `Delete ${name}…` })
  const question = (name: string) => screen.queryByRole('group', { name: `Delete “${name}”?` })
  async function keptHere() {
    const { saveMap } = await import('./maps')
    saveMap(doc('Pond'))
    saveMap(doc('Lake'))
    await open()
  }

  it('asks first, saying where it goes from, and deletes nothing', async () => {
    mine = [onAccount(['Pond', 'Lake'])]
    await keptHere()
    expect(question('Pond')).toBeNull()
    fireEvent.click(bin('Pond'))
    await settle()
    expect(
      within(question('Pond')!).getByText('Delete “Pond” here and from your account?'),
    ).toBeTruthy()
    expect(bin('Pond').getAttribute('aria-expanded')).toBe('true')
    expect(drops()).toEqual([])
    expect(await inThisBrowser('Pond')).toBe(true)
  })

  it('Keep it leaves the map in both places, and hands focus back to the ✕', async () => {
    mine = [onAccount(['Pond', 'Lake'])]
    await keptHere()
    fireEvent.click(bin('Pond'))
    await settle()
    fireEvent.click(within(question('Pond')!).getByRole('button', { name: 'Keep it' }))
    await settle()
    expect(question('Pond')).toBeNull()
    expect(drops()).toEqual([])
    expect(await inThisBrowser('Pond')).toBe(true)
    expect(document.activeElement).toBe(bin('Pond'))
  })

  it('Delete takes that map, and only that one, from here and from the account', async () => {
    mine = [onAccount(['Pond', 'Lake']), onAccount(['Lake'])]
    await keptHere()
    fireEvent.click(bin('Pond'))
    await settle()
    fireEvent.click(within(question('Pond')!).getByRole('button', { name: 'Delete' }))
    await settle()
    expect(drops()).toEqual([{ fn: 'park_map_drop', args: { p_name: 'Pond' } }])
    expect(await inThisBrowser('Pond')).toBe(false)
    expect(await inThisBrowser('Lake')).toBe(true)
    expect(said()).toBe('Deleted "Pond".')
  })

  it('signed out, it says this browser — which is all the press then touches', async () => {
    session = null
    await keptHere()
    fireEvent.click(bin('Pond'))
    await settle()
    expect(within(question('Pond')!).getByText('Delete “Pond” from this browser?')).toBeTruthy()
    fireEvent.click(within(question('Pond')!).getByRole('button', { name: 'Delete' }))
    await settle()
    expect(drops()).toEqual([])
    expect(await inThisBrowser('Pond')).toBe(false)
  })
})

/**
 * "On your account" and a map this browser has by the same name (decided 4 Dec 2026: show it,
 * marked, rather than leave it out).
 *
 * Leaving it out was also what kept this browser's copy safe: opened from the account, Keep may
 * replace the board's name there without asking, and writes this browser's copy of the name as
 * well — which may be a different map. So a marked one asks before it opens.
 */
describe('a map on the account that this browser has by the same name', () => {
  async function bothPlaces() {
    const { saveMap, packMapDoc } = await import('./maps')
    saveMap(doc('Pond'))
    bodies = { Pond: packMapDoc(doc('Pond')), Faraway: packMapDoc(doc('Faraway')) }
    mine = [onAccount(['Pond', 'Faraway'])]
    await open()
  }
  const gets = () => calls.filter((c) => c.fn === 'park_map_get')
  const question = () => screen.queryByRole('group', { name: 'Open “Pond” from your account?' })

  it('is listed and marked, and one this browser lacks is not marked', async () => {
    await bothPlaces()
    expect(fetchButton('Pond')!.textContent).toMatch(/also in this browser$/)
    expect(fetchButton('Faraway')!.textContent).not.toMatch(/also in this browser/)
  })

  it('asks before it opens, saying what keeping it would replace — and Leave it opens nothing', async () => {
    await bothPlaces()
    fireEvent.click(fetchButton('Pond')!)
    await settle()
    expect(gets()).toEqual([])
    expect(
      within(question()!).getByText('Keeping it then replaces the “Pond” in this browser.'),
    ).toBeTruthy()
    fireEvent.click(within(question()!).getByRole('button', { name: 'Leave it' }))
    await settle()
    expect(question()).toBeNull()
    expect(gets()).toEqual([])
    expect(document.activeElement).toBe(fetchButton('Pond'))
  })

  it('Open it opens the account’s copy, as the list always has', async () => {
    await bothPlaces()
    fireEvent.click(fetchButton('Pond')!)
    await settle()
    fireEvent.click(within(question()!).getByRole('button', { name: 'Open it' }))
    await settle()
    expect(gets()).toEqual([{ fn: 'park_map_get', args: { p_name: 'Pond' } }])
    expect(said()).toBe('Working on "Pond".')
  })

  it('asks for a name this browser has in another case, which keeping would replace all the same', async () => {
    /* this browser keeps names in either case — so "Garden" opened from the account and kept
       goes over "garden" here, which may be the only copy */
    const { saveMap, packMapDoc } = await import('./maps')
    saveMap(doc('garden'))
    bodies = { Garden: packMapDoc(doc('Garden')) }
    mine = [onAccount(['Garden'])]
    await open()
    fireEvent.click(fetchButton('Garden')!)
    await settle()
    const asked = screen.getByRole('group', { name: 'Open “Garden” from your account?' })
    expect(
      within(asked).getByText('Keeping it then replaces the “garden” in this browser.'),
    ).toBeTruthy()
    expect(fetchButton('Garden')!.getAttribute('aria-expanded')).toBe('true')
    expect(gets()).toEqual([])
    fireEvent.click(within(asked).getByRole('button', { name: 'Open it' }))
    await settle()
    expect(gets()).toEqual([{ fn: 'park_map_get', args: { p_name: 'Garden' } }])
  })

  /* #531, decided 11 Dec: the mark asks keeping's question, so it says what the press will */
  it('marks a name this browser has in another case, as the question it asks already does', async () => {
    const { saveMap, packMapDoc } = await import('./maps')
    saveMap(doc('garden'))
    bodies = { Garden: packMapDoc(doc('Garden')), Faraway: packMapDoc(doc('Faraway')) }
    mine = [onAccount(['Garden', 'Faraway'])]
    await open()
    expect(fetchButton('Garden')!.textContent).toMatch(/also in this browser$/)
    expect(fetchButton('Faraway')!.textContent).not.toMatch(/also in this browser/)
  })

  it('and one this browser lacks opens at the first press, as before', async () => {
    /* the control: the question is about the copy here, not about the list */
    await bothPlaces()
    fireEvent.click(fetchButton('Faraway')!)
    await settle()
    expect(screen.queryByRole('group', { name: /from your account\?$/ })).toBeNull()
    expect(gets()).toEqual([{ fn: 'park_map_get', args: { p_name: 'Faraway' } }])
  })
})
