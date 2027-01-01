import { beforeEach, describe, expect, it, vi } from 'vitest'
import app from '../App.tsx?raw'

/**
 * Whether the account's library has reached this browser yet — see arrival.ts.
 *
 * ⚠️ A FRESH MODULE EACH TIME, because what is asked is a fact about one visit and the module is
 * where the visit is kept.
 */
let arrival: typeof import('./arrival')
beforeEach(async () => {
  vi.resetModules()
  arrival = await import('./arrival')
})

describe('the account’s library, arriving', () => {
  it('has not come until App says so, and says how it went', () => {
    expect(arrival.libraryArrival()).toBe('waiting')
    arrival.noteLibraryArrival('here')
    expect(arrival.libraryArrival()).toBe('here')
  })

  it('tells whoever is listening, once, and nobody who has stopped', () => {
    const on = vi.fn()
    const gone = vi.fn()
    arrival.subscribeArrival(on)
    arrival.subscribeArrival(gone)()
    arrival.noteLibraryArrival('failed')
    arrival.noteLibraryArrival('failed')
    expect([on.mock.calls.length, gone.mock.calls.length]).toEqual([1, 0])
  })

  /* the watcher App starts after the sync can throw into the same catch */
  it('is not taken back by something that goes wrong afterwards', () => {
    arrival.noteLibraryArrival('here')
    arrival.noteLibraryArrival('failed')
    expect(arrival.libraryArrival()).toBe('here')
  })

  /* ⚠️ a shared computer, one page load: the sync is the first member's, and the second one's
     library is asked for by nothing until a reload */
  it('has come for the member it was asked for, and not for the next one to sign in', () => {
    const on = vi.fn()
    arrival.subscribeArrival(on)
    arrival.noteLibraryAccount('ann')
    expect(arrival.libraryArrival()).toBe('waiting')
    arrival.noteLibraryArrival('here')
    arrival.noteLibraryAccount('ann') // every token refresh says so again
    expect([arrival.libraryArrival(), on.mock.calls.length]).toEqual(['here', 1])
    arrival.noteLibraryAccount('bob')
    expect([arrival.libraryArrival(), on.mock.calls.length]).toEqual(['failed', 2])
    arrival.noteLibraryAccount('ann')
    expect([arrival.libraryArrival(), on.mock.calls.length]).toEqual(['here', 3])
  })

  it('is not the next member’s either when the first one’s arrives after they sign in', () => {
    arrival.noteLibraryAccount('ann')
    arrival.noteLibraryAccount('bob')
    arrival.noteLibraryArrival('here')
    expect(arrival.libraryArrival()).toBe('failed')
  })
})

/**
 * ⚠️ App IS TOO LARGE TO RENDER HERE, so its lines are read (nav/useLanding.test.tsx does the
 * same). Three are ways for "Looking for your minions…" to stay up for good if they go missing: a
 * sync that answered, a sync that threw, and the preview member, who never syncs at all. The last
 * is whose library it was.
 */
describe('App says how the sync went', () => {
  const lines = app.split('\n').map((l) => l.trim())
  const after = (line: string, n: number) => {
    const at = lines.findIndex((l) => l.startsWith(line))
    expect([line, at > 0]).toEqual([line, true])
    return lines.slice(at + 1, at + 1 + n).join('\n')
  }

  it('when it answers, straight away and by whether it could read the library', () => {
    expect(after('const sync = await m.syncLibrary(', 1)).toBe(
      "noteLibraryArrival(sync.why ? 'failed' : 'here')",
    )
  })

  /* ⚠️ somebody else can sign in on this tab while the first account's things are still going out */
  it('and it asks, before every send, whether that account is still the one signed in', () => {
    expect(app).toContain('m.syncLibrary(uid, () => uidRef.current)')
    expect(app).toContain('m.watchLibrary(() => uidRef.current, { uid, ...sync })')
  })

  /* ⚠️ cloud.ts comes with the first sign-in, and what it remembers has to be as old as the stores are */
  it('and has what the account last had read before any room can open', () => {
    expect(app).toMatch(/^import '.\/library\/last'$/m)
  })

  it('and a note about one account is not left for the next one to sign in', () => {
    expect(app).toContain('renamedAccount(uidRef.current)')
  })

  it('and draws the note that says what the sync gave another name', () => {
    expect(lines).toContain('<RenamedNote />')
  })

  it('when it throws', () => {
    const rest = app.slice(app.indexOf('m.syncLibrary('))
    const caught = rest.slice(rest.indexOf('.catch('), rest.indexOf('// reads the stored session'))
    expect(caught).toContain("noteLibraryArrival('failed')")
  })

  it('and for the preview member, whom no library is coming for', () => {
    expect(after('if (previewMember) {', 2)).toMatch(/^noteLibraryArrival\('here'\).*\nreturn$/)
  })

  /* ⚠️ after the guard it would only ever hear of the first account, which is the whole fault */
  it('and whose it is, for every account, before the guard that lets only one sync', () => {
    const start = app.slice(app.indexOf('const startLibrarySync = () => {'))
    const told = start.indexOf('noteLibraryAccount(uid)')
    expect(told).toBeGreaterThan(0)
    expect(told).toBeLessThan(start.indexOf('if (startedSync) return'))
    expect(start.indexOf('if (startedSync) return')).toBeLessThan(
      start.indexOf("import('./library/cloud')"),
    )
  })
})
