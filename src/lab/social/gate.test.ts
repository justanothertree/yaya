import { describe, expect, it } from 'vitest'
import { isPeerId, isToyId, labFacts, labShareAllowed, labWhere, onToysNow } from './gate'

const friends = new Set(['ann', 'bo', 'cy'])
const call = (over: Partial<Parameters<typeof labShareAllowed>[0]> = {}) =>
  labShareAllowed({ inCall: true, roomKind: 'dm', present: ['ann'], friends, ...over })

describe('who the Lab may tell where you are (Evan, 13 Nov: everyone present is a friend)', () => {
  it('shares in a call where everyone else present is an accepted friend', () => {
    expect(call()).toEqual({ allowed: true })
    expect(call({ present: ['ann', 'bo', 'cy'], roomKind: 'profile' })).toEqual({ allowed: true })
  })
  it('stops for the whole call when anyone present is not a friend', () => {
    expect(call({ present: ['ann', 'stranger'] })).toEqual({ allowed: false, why: 'stranger' })
  })
  it('a circuit call counts only when everyone in it is also a friend', () => {
    expect(call({ roomKind: 'circuit', present: ['ann', 'bo'] }).allowed).toBe(true)
    expect(call({ roomKind: 'circuit', present: ['ann', 'cousin'] }).allowed).toBe(false)
  })
  it('never in the Lounge, even if everyone there happens to be a friend', () => {
    expect(call({ roomKind: 'lounge' })).toEqual({ allowed: false, why: 'lounge' })
  })
  it('fails closed on anything it does not know', () => {
    expect(call({ inCall: false })).toEqual({ allowed: false, why: 'no-call' })
    // a call joined by a path that did not say what kind of room it is
    expect(call({ roomKind: null })).toEqual({ allowed: false, why: 'room-unknown' })
    // friends not loaded yet, or the load failed: not "nobody is a stranger"
    expect(call({ friends: undefined })).toEqual({ allowed: false, why: 'friends-unknown' })
    // alone in the call: nobody to share with, so nothing goes out
    expect(call({ present: [] })).toEqual({ allowed: false, why: 'alone' })
  })
})

describe('a toy id off the wire', () => {
  it('takes the shape a toy id has and nothing else', () => {
    expect(isToyId('fourrow')).toBe(true)
    expect(isToyId('time-trial')).toBe(true)
    for (const bad of ['', 'Four', 'a b', '<img>', 'x'.repeat(41), 7, null, undefined, {}])
      expect(isToyId(bad)).toBe(false)
  })
})

describe('who is drawn on a toy (onToysNow)', () => {
  /* every field filled, so a filter that drops the wrong thing shows */
  const lab = [
    { id: 'ann', name: 'Ann', route: 'lab', sub: 'chess', skin: 'pen', at: 5 },
    { id: 'bo', name: 'Bo', route: 'lab', sub: 'swarm', skin: 'dot', at: 6 },
    { id: 'cy', name: 'Cy', route: 'lab', at: 7 },
  ]
  const roster = new Set(['ann', 'bo', 'cy'])
  it('draws everybody on a toy who is still in the call, while your gate allows', () => {
    expect(onToysNow(lab, roster, true).map((p) => p.id)).toEqual(['ann', 'bo'])
  })
  it('somebody the call no longer has is not drawn, however recently they said where they were', () => {
    /* Bo's tab crashed: the roster dropped him, the party still remembers his last `where` */
    expect(onToysNow(lab, new Set(['ann', 'cy']), true).map((p) => p.id)).toEqual(['ann'])
  })
  it('an id that never joined the call is never drawn', () => {
    const spoof = [...lab, { id: 'ghost', name: 'Ann', route: 'lab', sub: 'chess', at: 8 }]
    expect(onToysNow(spoof, roster, true).map((p) => p.id)).toEqual(['ann', 'bo'])
  })
  it('nobody is drawn while your own gate is shut', () => {
    expect(onToysNow(lab, roster, false)).toEqual([])
  })
  it('somebody on the Lab with no toy said is not on a toy', () => {
    expect(onToysNow(lab, roster, true).some((p) => p.id === 'cy')).toBe(false)
  })
  it('keeps what it was given', () => {
    expect(onToysNow(lab, roster, true)[0]).toBe(lab[0])
    expect(onToysNow(undefined, roster, true)).toEqual([])
  })
})

/*
 * Whom you follow, on the wire (Evan, 26 Nov 2026: "a leader can see who is following them"). A
 * `where` reaches everybody on the call's channel, so who may learn "Bo follows Ann" is decided by
 * WHEN Bo's browser says it — and the world's shape is: only while Bo's own gate is open (everyone
 * there is Bo's friend) and Ann's latest `where` names a toy (so hers was open when she said it).
 */
describe('whom you follow, as your `where` says it (labWhere)', () => {
  const routes = ['lab', 'paint']
  const leaders = [
    ['nobody heard', undefined],
    ['on another page', { route: 'paint' }],
    ['on the Lab, no toy said', { route: 'lab' }],
    ['showing a toy', { route: 'lab', sub: 'chess' }],
  ] as const
  /* the toy as main's announceHere said it, before `fol` existed: `route === 'lab' && allowed ?
     currentToy() : null`, and `sub` only when that named one */
  const mainSub = (route: string, allowed: boolean, toy: string | null) =>
    route === 'lab' && allowed ? toy : null
  const cases = routes.flatMap((route) =>
    [true, false].flatMap((allowed) =>
      ['swarm', null].flatMap((toy) =>
        ['ann', null].flatMap((following) =>
          leaders.map(([shape, leader]) => ({ route, allowed, toy, following, shape, leader })),
        ),
      ),
    ),
  )
  it('says your toy exactly as before, whatever you follow', () => {
    expect(cases).toHaveLength(64)
    for (const c of cases) {
      const said = labWhere(c)
      const sub = mainSub(c.route, c.allowed, c.toy)
      expect([c, said.sub]).toEqual([c, sub ?? undefined])
    }
  })
  it('says whom you follow only beside your toy, and only while they are showing theirs', () => {
    let told = 0
    for (const c of cases) {
      const said = labWhere(c)
      /* everyone present is my friend (my toy goes out), and the leader's own gate was open when
         they last spoke (their `where` named a toy) — and I follow somebody */
      const both = c.route === 'lab' && c.allowed && !!c.toy && c.shape === 'showing a toy'
      const fol = both && c.following ? c.following : undefined
      expect([c, said.fol]).toEqual([c, fol])
      if (fol) told++
      /* never `fol` without `sub`: a receiver drops one that comes alone, and so must the sender */
      if (said.fol) expect(said.sub).toBeTruthy()
    }
    expect(told).toBe(1)
  })
  it('a leader whose gate is shut is a leader whose `where` names no toy, so nobody hears it', () => {
    /* Ann's gate shut by Cy, a friend of Bo's and not of Ann's: Ann says the Lab and no toy */
    expect(
      labWhere({
        route: 'lab',
        allowed: true,
        toy: 'swarm',
        following: 'ann',
        leader: { route: 'lab' },
      }),
    ).toEqual({
      sub: 'swarm',
    })
  })
})

describe('whom somebody follows, as a receiver believes it (labFacts)', () => {
  const known = { sub: 'chess', fol: 'ann' }
  it('a pointer sample keeps whom somebody follows, as it keeps their toy', () => {
    expect(labFacts(known, 'bo', 'lab')).toEqual({ sub: 'chess', fol: 'ann' })
    expect(labFacts({ sub: 'chess' }, 'bo', 'lab')).toEqual({ sub: 'chess' })
    expect(labFacts(undefined, 'bo', 'lab')).toEqual({})
    /* a page that is not the Lab has neither, from a pointer or a `where` */
    expect(labFacts(known, 'bo', 'paint')).toEqual({})
    expect(labFacts(known, 'bo', 'paint', { sub: 'chess', fol: 'ann' })).toEqual({})
  })
  it('a where that names nobody ends the follow it said before', () => {
    expect(labFacts(known, 'bo', 'lab', { sub: 'chess' })).toEqual({ sub: 'chess' })
    expect(labFacts(known, 'bo', 'lab', { sub: 'swarm', fol: 'ann' })).toEqual({
      sub: 'swarm',
      fol: 'ann',
    })
    /* and one that names no toy says neither */
    expect(labFacts(known, 'bo', 'lab', {})).toEqual({})
  })
  it('fol is believed only beside a toy, on the Lab, naming somebody else', () => {
    const bad: [string, { sub?: unknown; fol?: unknown }][] = [
      ['no toy', { fol: 'ann' }],
      ['a toy of the wrong shape', { sub: 'Chess', fol: 'ann' }],
      ['themselves', { sub: 'chess', fol: 'bo' }],
      ['65 characters', { sub: 'chess', fol: 'a'.repeat(65) }],
      ['a number', { sub: 'chess', fol: 7 }],
      ['an object', { sub: 'chess', fol: { id: 'ann' } }],
      ['a space', { sub: 'chess', fol: 'a b' }],
      ['empty', { sub: 'chess', fol: '' }],
    ]
    for (const [why, said] of bad) {
      const got = labFacts(undefined, 'bo', 'lab', said)
      expect([why, got.fol]).toEqual([why, undefined])
      /* the toy is believed or not on its own terms, whatever came beside it */
      expect([why, got.sub]).toEqual([why, isToyId(said.sub) ? said.sub : undefined])
    }
    expect(labFacts(undefined, 'bo', 'home', { sub: 'chess', fol: 'ann' })).toEqual({})
  })
  it('a peer id off the wire: a member’s uuid, or the dev call’s', () => {
    for (const ok of ['00000000-0000-0000-0000-000000000002', 'dev-k3x9qa', 'a'.repeat(64)])
      expect([ok, isPeerId(ok)]).toEqual([ok, true])
    for (const bad of ['', 'a b', 'a'.repeat(65), '<b>', 'ann\n', 7, null, undefined, {}])
      expect([bad, isPeerId(bad)]).toEqual([bad, false])
  })
})
