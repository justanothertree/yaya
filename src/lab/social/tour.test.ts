import { describe, expect, it } from 'vitest'
import {
  cantComeSaid,
  followersOf,
  followersWords,
  followStep,
  INVITE_PIN_MS,
  inviteOf,
  lapsedInviteOf,
  LEAD_SETTLE_MS,
  leadSaid,
  leadWords,
  leaderSees,
  GHOST_TOYS,
  HELLO_RETRIES,
  LIVE_SENDS,
  LIVE_TOYS,
  ROOM_TOYS,
  sendsFor,
  sendsForIn,
  peopleWords,
  placeWords,
  PLAY_HOLD_MS,
  settleMs,
  summaryOf,
  surprise,
  tourOf,
  whyWords,
  withWords,
  type FollowStep,
  type LeadHeard,
  type Shadow,
} from './tour'
import { labFacts, labWhere, type Refusal } from './gate'
import { rollFaces } from './bus'
import {
  GHOST_CALLS,
  GHOSTS_IN_CODE,
  LAB_IDS,
  LIVE_IN_CODE,
  SHARED_IN_CODE,
  callersOf,
} from './__fixtures__/sharedInCode'
import { CATEGORIES, META, entries, listed as listedFor } from '../catalog'
import { matchToy } from '../matches/games'

describe('who is on your toy, in words (withWords)', () => {
  it('says nothing about nobody', () => {
    expect(withWords([])).toBe('')
  })
  it('names one, two and three people in full', () => {
    expect(withWords(['Ann'])).toBe('with Ann')
    expect(withWords(['Ann', 'Bo'])).toBe('with Ann and Bo')
    expect(withWords(['Ann', 'Bo', 'Cy'])).toBe('with Ann, Bo and Cy')
  })
  it('past three, names two and counts the rest — and the count is the rest, not the total', () => {
    expect(withWords(['Ann', 'Bo', 'Cy', 'Dee'])).toBe('with Ann, Bo and 2 more')
    const twelve = Array.from({ length: 11 }, (_, i) => `P${i}`)
    expect(withWords(twelve)).toBe('with P0, P1 and 9 more')
    /* every name the sentence says plus the number it gives is everybody on the toy */
    for (let n = 4; n <= 11; n++) {
      const names = Array.from({ length: n }, (_, i) => `P${i}`)
      const said = withWords(names)
      const more = Number(/and (\d+) more$/.exec(said)?.[1])
      expect(2 + more).toBe(n)
    }
  })
})

/* every field something other than its default: a skin, somebody speaking, a toy, a page */
const roster = [
  { id: 'ann', name: 'Ann', speaking: true },
  { id: 'bo', name: 'Bo', speaking: false },
  { id: 'cy', name: 'Cy', speaking: false },
  { id: 'dee', name: 'Dee', speaking: false },
  { id: 'eve', name: 'Eve', speaking: false },
  { id: 'fay', name: 'Fay', speaking: false },
]
const here = {
  ann: { route: 'lab', sub: 'chess', skin: 'pen' as const },
  bo: { route: 'lab', sub: 'swarm' },
  cy: { route: 'lab', sub: 'secret-toy' },
  dee: { route: 'lab' },
  eve: { route: 'paint', skin: 'star' as const },
  /* fay says nothing */
  ghost: { route: 'lab', sub: 'chess' },
}
const listed = new Set(['chess', 'swarm', 'fourrow'])
const asked = {
  inCall: true,
  onLabPage: true,
  sharing: true,
  verdict: { allowed: true } as const,
  me: 'me',
  roster,
  here,
  myToy: 'swarm',
  openable: (t: string) => listed.has(t),
}
const touring = (over: Partial<Parameters<typeof tourOf>[0]> = {}) => {
  const t = tourOf({ ...asked, ...over })
  if (!t || t.why !== null) throw new Error(`not touring: ${JSON.stringify(t)}`)
  return t
}

describe('the tour (tourOf)', () => {
  it('draws everybody on the call in the call’s order, each in their place', () => {
    const t = touring()
    expect(t.me).toBe('me')
    expect(t.people.map((p) => [p.id, p.place])).toEqual([
      ['ann', { at: 'toy', toy: 'chess' }],
      ['bo', { at: 'with' }],
      ['cy', { at: 'other-toy' }],
      ['dee', { at: 'lab' }],
      ['eve', { at: 'away' }],
      ['fay', { at: 'quiet' }],
    ])
  })
  it('carries each person’s skin and whether they are talking', () => {
    const t = touring()
    expect(t.people[0]).toEqual({
      id: 'ann',
      name: 'Ann',
      skin: 'pen',
      speaking: true,
      place: { at: 'toy', toy: 'chess' },
      followsMe: false,
    })
    expect(t.people[4].skin).toBe('star')
    expect(t.people[1].skin).toBeUndefined()
  })
  it('never draws somebody the call does not have, however recently they said where they were', () => {
    expect(touring().people.some((p) => p.id === 'ghost')).toBe(false)
  })
  it('the order is the roster’s whatever the places are', () => {
    const moved = { ...here, ann: { route: 'paint' }, bo: { route: 'lab', sub: 'chess' } }
    expect(touring({ here: moved }).people.map((p) => p.id)).toEqual(roster.map((p) => p.id))
  })
  it('a toy your Lab does not list is never offered as a place to go', () => {
    expect(touring({ openable: () => false }).people[0].place).toEqual({ at: 'other-toy' })
  })
  it('does not draw you twice when the call lists your own id (two tabs of one account)', () => {
    const t = touring({ roster: [...roster, { id: 'me', name: 'Me', speaking: false }] })
    expect(t.people.some((p) => p.id === 'me')).toBe(false)
  })
  it('a name is cut to 40 characters', () => {
    const long = '🦊'.repeat(10) + 'x'.repeat(50)
    const t = touring({ roster: [{ id: 'ann', name: long, speaking: false }] })
    expect(t.people[0].name).toBe(long.slice(0, 40))
  })
})

describe('when the tour may not show places', () => {
  it('nothing at all off the Lab page or out of a call', () => {
    expect(tourOf({ ...asked, onLabPage: false })).toBeNull()
    expect(tourOf({ ...asked, inCall: false })).toBeNull()
    expect(tourOf({ ...asked, verdict: { allowed: false, why: 'no-call' } })).toBeNull()
  })
  it('a shut gate gives its reason and the call’s names, and no places', () => {
    const t = tourOf({ ...asked, verdict: { allowed: false, why: 'stranger' } })
    expect(t).toEqual({ why: 'stranger', names: ['Ann', 'Bo', 'Cy', 'Dee', 'Eve', 'Fay'] })
  })
  it('the gate comes before sharing: sharing would not open a shut gate', () => {
    const t = tourOf({ ...asked, sharing: false, verdict: { allowed: false, why: 'lounge' } })
    expect(t?.why).toBe('lounge')
  })
  it('not sharing gives names and no places, even with a stale place in hand', () => {
    const t = tourOf({ ...asked, sharing: false })
    expect(t).toEqual({ why: 'not-sharing', names: ['Ann', 'Bo', 'Cy', 'Dee', 'Eve', 'Fay'] })
  })
})

describe('the sentences', () => {
  const refusals: Refusal[] = ['lounge', 'stranger', 'room-unknown', 'friends-unknown', 'alone']
  it('every refusal has its own sentence', () => {
    const said = refusals.map((r) => whyWords(r, ['Ann', 'Bo']))
    for (const s of said) expect(s.length).toBeGreaterThan(10)
    expect(new Set(said).size).toBe(refusals.length)
  })
  it('the stranger sentence names nobody', () => {
    const s = whyWords('stranger', ['Ann', 'Bo', 'Zed'])
    for (const n of ['Ann', 'Bo', 'Zed']) expect(s).not.toContain(n)
  })
  it('not sharing names who is waiting and what pressing the switch shares', () => {
    expect(whyWords('not-sharing', ['Ann'])).toMatch(/^Ann is in the call\. Press 🫱/)
    const s = whyWords('not-sharing', ['Ann', 'Bo'])
    expect(s).toMatch(/^Ann and Bo are in the call\./)
    expect(s).toContain("your pointer, the page you're on and anything you open")
    expect(s).toContain('until the call ends')
  })
  it('names the whole call as the audience, not just the friends here now', () => {
    /* the switch is the call's: the pointer and page go to everyone on it, and to anyone who
       joins later — "share with them" about the people named would describe a smaller audience */
    const s = whyWords('not-sharing', ['Ann', 'Bo'])
    expect(s).toContain('everyone on the call, including anyone who joins later')
    expect(s).not.toMatch(/share with them/)
    /* and the toy only while everyone present is a friend (gate.ts) */
    expect(s).toContain('while everyone here is your friend')
  })
  it('a long call is two names and a count, and the count is the rest', () => {
    expect(peopleWords(['A', 'B', 'C', 'D'])).toBe('A, B, C and D')
    expect(peopleWords(['A', 'B', 'C', 'D', 'E'])).toBe('A, B and 3 others')
  })
  it('each place has its words, and only a listed toy is named', () => {
    const name = (t: string) => (t === 'chess' ? 'Chess' : t)
    expect(touring().people.map((p) => placeWords(p.place, name))).toEqual([
      'on Chess',
      'with you',
      "on a toy that isn't in your Lab",
      'in the Lab',
      'elsewhere on the site',
      'not showing where they are',
    ])
  })
})

describe('the phone’s one line (summaryOf)', () => {
  const name = (t: string) => (t === 'chess' ? 'Chess' : t)
  it('says where everybody who is saying anything is, in the roster’s order', () => {
    expect(summaryOf(touring().people, name)).toBe(
      'Ann on Chess · Bo with you · Cy on another toy · Dee in the Lab · Eve elsewhere',
    )
  })
  it('says that nobody is sharing rather than going blank', () => {
    const quiet: Shadow[] = [
      { id: 'a', name: 'Ann', speaking: false, place: { at: 'quiet' }, followsMe: false },
    ]
    expect(summaryOf(quiet, name)).toBe('Nobody else is showing where they are')
    expect(summaryOf([], name)).toBe('')
  })
})

describe('following somebody (followStep)', () => {
  /* every field away from its default: a call of four, a leader who moved 5 s ago to a toy you
     can open, you on another, nothing held, played long ago */
  const listedToys = new Set(['yacht', 'swarm', 'hearts'])
  const base = {
    onRoster: true,
    gateOpen: true,
    sharing: true,
    leader: { route: 'lab', sub: 'yacht' } as { route: string; sub?: string } | undefined,
    myToy: 'swarm' as string | null,
    openable: (t: string) => listedToys.has(t),
    hidden: false,
    seated: false,
    inMatch: false,
    first: false,
    since: 10_000,
    now: 15_000,
    people: 4,
    lastPlay: -1_000_000,
    offered: null as string | null,
  }
  const step = (over: Partial<typeof base> & { atPress?: string } = {}) =>
    followStep({ ...base, ...over })

  it('goes where the leader is once their toy has settled', () => {
    expect(step()).toEqual({ do: 'go', toy: 'yacht' })
  })
  it('stops when the leader leaves the call, your gate shuts, or you stop sharing', () => {
    expect(step({ onRoster: false })).toEqual({ do: 'stop', why: 'left' })
    expect(step({ gateOpen: false })).toEqual({ do: 'stop', why: 'gate' })
    expect(step({ sharing: false })).toEqual({ do: 'stop', why: 'sharing' })
  })
  it('a leader who goes quiet is waited for, not let go: a hidden tab sends `gone`', () => {
    expect(step({ leader: undefined })).toEqual({ do: 'wait', why: 'quiet' })
  })
  it('waits while there is nowhere to go', () => {
    expect(step({ leader: { route: 'paint' } })).toEqual({ do: 'wait', why: 'away' })
    expect(step({ leader: { route: 'lab' } })).toEqual({ do: 'wait', why: 'unsaid' })
    expect(step({ myToy: 'yacht' })).toEqual({ do: 'wait', why: 'with' })
    expect(step({ leader: { route: 'lab', sub: 'hidden-toy' } })).toEqual({
      do: 'wait',
      why: 'unopenable',
    })
    expect(step({ hidden: true })).toEqual({ do: 'wait', why: 'hidden' })
  })
  it('never moves you out of a seat or a match, even on the press itself', () => {
    expect(step({ seated: true })).toEqual({ do: 'offer', toy: 'yacht', why: 'seat' })
    expect(step({ seated: true, first: true })).toEqual({ do: 'offer', toy: 'yacht', why: 'seat' })
    expect(step({ inMatch: true, first: true })).toEqual({
      do: 'offer',
      toy: 'yacht',
      why: 'match',
    })
  })
  it('a call-table toy settles four times as long: a move there costs four sends', () => {
    const room = { route: 'lab', sub: 'fourrow' }
    const openAll = () => true
    const settle = settleMs(4, 4)
    expect(settle).toBe(6400)
    expect(step({ leader: room, openable: openAll, now: base.since + settle - 1 })).toEqual({
      do: 'wait',
      why: 'settling',
      at: base.since + settle,
    })
    expect(step({ leader: room, openable: openAll, now: base.since + settle })).toEqual({
      do: 'go',
      toy: 'fourrow',
    })
  })
  it('waits for the leader’s toy to settle, and the press itself does not', () => {
    const settle = settleMs(4)
    expect(step({ now: base.since + settle - 1 })).toEqual({
      do: 'wait',
      why: 'settling',
      at: base.since + settle,
    })
    expect(step({ now: base.since + settle })).toEqual({ do: 'go', toy: 'yacht' })
    expect(step({ now: base.since + 1, first: true })).toEqual({ do: 'go', toy: 'yacht' })
  })
  it('somebody who was just playing gets an offer, not a jump; the press itself is a choice', () => {
    expect(step({ lastPlay: base.now - (PLAY_HOLD_MS - 100) })).toEqual({
      do: 'offer',
      toy: 'yacht',
      why: 'playing',
    })
    expect(step({ lastPlay: base.now - (PLAY_HOLD_MS + 100) })).toEqual({ do: 'go', toy: 'yacht' })
    expect(step({ lastPlay: base.now - 10, first: true })).toEqual({ do: 'go', toy: 'yacht' })
  })
  it('an offer is made once per leader move: that toy is never moved to later, and its Go stays', () => {
    /* the seat frees, or the 15 s pass: still an offer, never a move, and still a choice */
    expect(step({ offered: 'yacht' })).toEqual({ do: 'offer', toy: 'yacht', why: 'offered' })
    /* the leader's next move is judged afresh */
    expect(step({ offered: 'hearts' })).toEqual({ do: 'go', toy: 'yacht' })
  })
  it('an offer on the toy the leader was on at the press is about where they are, on every ask', () => {
    /* Evan, 10 Dec 2026: "Follow says 'Amy went to Yacht' when Amy never moved." `atPress` is the
       toy the leader was on when you pressed Follow, for as long as they name no other: an offer
       there is about where they ARE, and says so (`already`) — however many times it is asked,
       because a seat, a play or an earlier offer can hold you on a later ask too */
    const there = { atPress: 'yacht' }
    const already = (why: string) => ({ do: 'offer', toy: 'yacht', why, already: true })
    expect(step({ ...there, seated: true, first: true })).toEqual(already('seat'))
    expect(step({ ...there, seated: true })).toEqual(already('seat'))
    expect(step({ ...there, inMatch: true, first: true })).toEqual(already('match'))
    expect(step({ ...there, inMatch: true })).toEqual(already('match'))
    expect(step({ ...there, offered: 'yacht' })).toEqual(already('offered'))
    expect(step({ ...there, lastPlay: base.now - 100 })).toEqual(already('playing'))
    /* once the leader has named another toy the hook drops `atPress`: a move, as it always was */
    expect(step({ seated: true })).toEqual({ do: 'offer', toy: 'yacht', why: 'seat' })
    expect(step({ lastPlay: base.now - 100 })).toEqual({
      do: 'offer',
      toy: 'yacht',
      why: 'playing',
    })
    /* a go is a go — and nothing settles on a toy nobody moved to, as the press does not: the
       row would say "Amy is moving" about somebody standing still. The play rule still holds */
    expect(step(there)).toEqual({ do: 'go', toy: 'yacht' })
    expect(step({ ...there, now: base.since + 1 })).toEqual({ do: 'go', toy: 'yacht' })
    expect(step({ ...there, now: base.since + 1, seated: true })).toEqual(already('seat'))
    expect(step({ now: base.since + 1 })).toMatchObject({ do: 'wait', why: 'settling' })
  })
  it('a leader hopping through five toys moves a follower once, to the last', () => {
    const hops = ['hearts', 'yacht', 'hearts', 'swarm', 'yacht']
    let mine = 'swarm'
    const moves: string[] = []
    let since = 0
    for (let t = 0; t <= 4000; t += 50) {
      const at = Math.floor(t / 200)
      const sub = hops[Math.min(at, hops.length - 1)]
      if (t % 200 === 0 && at < hops.length) since = t
      const s = followStep({ ...base, leader: { route: 'lab', sub }, myToy: mine, since, now: t })
      if (s.do === 'go') {
        moves.push(s.toy)
        mine = s.toy
      }
    }
    expect(moves).toEqual(['yacht'])
  })
})

describe('what Follow costs (settleMs)', () => {
  /**
   * Written from the counting rule, not the formula: a follow move onto a toy costs sendsFor(toy)
   * sends — one `where`, and on a call-table toy the room's handshake too — and Realtime meters each
   * as one message per person on the call. A leader hopping on eleven periods from 1 ms to 10 s, for
   * a minute, between plain toys, between call-table toys, and between one of each, against every
   * call size up to the cap of twelve: no follower may cost more than 2.5 messages a second.
   */
  /** the most any follower costs, messages a second, with a leader hopping between `pairs` */
  const worstOf = (pairs: string[][]) => {
    let worst = 0
    for (const toys of pairs) {
      for (let people = 2; people <= 12; people++) {
        for (const period of [1, 50, 400, 999, 1000, 1001, 1200, 2000, 2401, 4801, 10_000]) {
          let mine = 'z'
          let sent = 0
          let since = 0
          let sub = toys[0]
          for (let t = 0; t <= 60_000; t += 1) {
            if (t > 0 && t % period === 0) {
              sub = sub === toys[0] ? toys[1] : toys[0]
              since = t
            }
            const s = followStep({
              onRoster: true,
              gateOpen: true,
              sharing: true,
              leader: { route: 'lab', sub },
              myToy: mine,
              openable: () => true,
              hidden: false,
              seated: false,
              inMatch: false,
              first: false,
              since,
              now: t,
              people,
              lastPlay: -Infinity,
              offered: null,
            })
            if (s.do === 'go') {
              sent += sendsFor(s.toy)
              mine = s.toy
            }
          }
          worst = Math.max(worst, (sent * people) / 60)
        }
      }
    }
    return worst
  }
  it('no follower costs more than 2.5 messages a second, whatever the call, the toy or the leader', () => {
    const worst = worstOf([
      ['yacht', 'hearts'],
      ['fourrow', 'chess'],
      ['yacht', 'fourrow'],
    ])
    expect(worst).toBeLessThanOrEqual(2.5)
    /* and the sweep reached the expensive case, rather than a period nothing could follow */
    expect(worst).toBeGreaterThan(2)
  })
  /* a toy with ghosts costs two sends a move (sendsFor): each pair its own case, so no case comes
     near the suite's testTimeout on a loaded machine (vite.config.ts) */
  for (const pair of [
    ['trials', 'yacht'],
    ['trials', 'fourrow'],
  ])
    it(`…and onto a race against ghosts: ${pair.join(' and ')}`, () => {
      const worst = worstOf([pair])
      expect(worst).toBeLessThanOrEqual(2.5)
      /* and a follower really was moved, again and again: 1.8 a second for both pairs, measured
         on 1 Dec 2026, against nothing at all if the sweep never reached a move */
      expect(worst).toBeGreaterThan(1)
    })
  it('a call-table toy costs four sends a move, a toy with ghosts two, and a plain one one', () => {
    expect(sendsFor('fourrow')).toBe(4)
    /* the `where`, and the one ask useCallGhosts sends on arriving (counted on the dev call, 1 Dec
       2026: docs/2026-12-01-lab-trials-ghosts.md) */
    expect(sendsFor('trials')).toBe(2)
    expect(sendsFor('swarm')).toBe(1)
    expect(sendsFor(undefined)).toBe(1)
    /* and the toys with ghosts are the ones whose source mounts them, read from the code */
    expect([...GHOST_TOYS].sort()).toEqual(callersOf(GHOST_CALLS).ids)
    expect([...GHOST_TOYS]).toEqual(['trials'])
  })
  /**
   * A live table (step 6): LIVE_TOYS is empty in this build, so the branch is asked through the
   * pure inside with a set of its own. Written from the counting rule, never from LIVE_SENDS: the
   * `where`, the chairs' `hello`, the host's state on seeing me arrive and its state answering the
   * hello, and then for each retry of a hello nobody answered, the retry and the state answering it.
   */
  it('a move onto a live table costs at most six sends, counted from what it puts on the call', () => {
    const counted = ['where', 'hello', 'state', 'state']
    for (let n = 0; n < HELLO_RETRIES; n++) counted.push('hello again', 'state')
    expect(HELLO_RETRIES).toBe(1)
    expect(counted.length).toBe(6)
    const live = new Set(['a-live-one'])
    const sets = { live, room: ROOM_TOYS, ghost: GHOST_TOYS }
    expect(sendsForIn('a-live-one', sets)).toBe(counted.length)
    expect(LIVE_SENDS).toBe(counted.length)
    /* the live branch is asked first: a toy that also opened a call table pays the live bill */
    const both = { live: new Set(['fourrow']), room: ROOM_TOYS, ghost: GHOST_TOYS }
    expect(sendsForIn('fourrow', both)).toBe(counted.length)
    expect(sendsForIn('trials', both)).toBe(2)
    expect(sendsForIn(undefined, both)).toBe(1)
  })
  it('…and with no toy listed, every toy costs what it cost before the live table existed', () => {
    expect([...LIVE_TOYS]).toEqual([])
    /* main's sendsFor, written out, for every toy the catalogue registers */
    const before = (toy: string) => (ROOM_TOYS.has(toy) ? 4 : GHOST_TOYS.has(toy) ? 2 : 1)
    expect(LAB_IDS.length).toBeGreaterThan(30)
    for (const id of LAB_IDS) expect([id, sendsFor(id)]).toEqual([id, before(id)])
  })
})

describe('two people following each other (a crossing)', () => {
  /**
   * Ann and Bo press Follow on each other at the same moment. Without the tie-break each moves to
   * the other's toy, sees the other on the toy they just left, and moves back — for ever, at the
   * settle's pace. With it, only the one whose id sorts first goes, and they meet.
   */
  it('meets on one toy within a few settles, rather than swapping for ever', () => {
    /* each sees the other's toy as it was LAG ms ago: the call's latency, which is what lets two
       presses cross in the first place */
    const LAG = 150
    const run = (tieBreak: boolean) => {
      const moves: Record<string, { t: number; toy: string }[]> = {
        ann: [{ t: -Infinity, toy: 'yacht' }],
        bo: [{ t: -Infinity, toy: 'hearts' }],
      }
      const at = (who: string, t: number) => moves[who].filter((m) => m.t <= t).pop()!.toy
      const left: Record<string, { toy: string; at: number } | null> = { ann: null, bo: null }
      const since: Record<string, number> = { ann: 0, bo: 0 }
      const seen: Record<string, string> = { ann: 'hearts', bo: 'yacht' }
      const first: Record<string, boolean> = { ann: true, bo: true }
      let swaps = 0
      for (let t = 0; t <= 30_000; t += 10) {
        for (const [who, other] of [
          ['ann', 'bo'],
          ['bo', 'ann'],
        ]) {
          const leaderSub = at(other, t - LAG)
          if (leaderSub !== seen[who]) {
            seen[who] = leaderSub
            since[who] = t
          }
          const mine = at(who, t)
          const s = followStep({
            onRoster: true,
            gateOpen: true,
            sharing: true,
            leader: { route: 'lab', sub: leaderSub },
            myToy: mine,
            openable: () => true,
            hidden: false,
            seated: false,
            inMatch: false,
            first: first[who],
            since: since[who],
            now: t,
            people: 2,
            lastPlay: -Infinity,
            offered: null,
            ...(tieBreak ? { left: left[who], goesFirst: who === 'ann' } : {}),
          })
          first[who] = false
          if (s.do === 'go') {
            left[who] = { toy: mine, at: t }
            moves[who].push({ t, toy: s.toy })
            swaps++
          }
        }
      }
      return { met: at('ann', 30_000) === at('bo', 30_000), swaps }
    }
    const fixed = run(true)
    expect(fixed.met).toBe(true)
    expect(fixed.swaps).toBeLessThanOrEqual(3)
    /* and without it they swap the whole time: the test is about the tie-break, not about luck */
    const broken = run(false)
    expect(broken.swaps).toBeGreaterThan(10)
  })
})

describe('🎲 Surprise us (surprise)', () => {
  const ids = ['chess', 'reversi', 'pool', 'putt', 'lamps']
  const kind: Record<string, string> = {
    chess: 'board',
    reversi: 'board',
    pool: 'arcade',
    putt: 'arcade',
    lamps: 'puzzles',
  }
  const kindOf = (id: string) => kind[id]
  /* a seeded generator, so a thousand rolls are the same thousand every run */
  const seeded = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
    return seed / 2_147_483_648
  }
  it('never lands on the toy you are on', () => {
    const r = seeded(7)
    for (let i = 0; i < 1000; i++)
      expect(surprise(ids, 'chess', kindOf, 'all', r)).not.toBe('chess')
  })
  it('reaches every other toy', () => {
    const r = seeded(11)
    const seen = new Set<string | null>()
    for (let i = 0; i < 1000; i++) seen.add(surprise(ids, 'chess', kindOf, 'all', r))
    expect([...seen].sort()).toEqual(['lamps', 'pool', 'putt', 'reversi'])
  })
  it('keeps to the kind brought forward', () => {
    const r = seeded(3)
    for (let i = 0; i < 200; i++)
      expect(['pool', 'putt']).toContain(surprise(ids, 'lamps', kindOf, 'arcade', r))
    /* on a toy of that kind, the other one of it */
    for (let i = 0; i < 50; i++) expect(surprise(ids, 'pool', kindOf, 'arcade', r)).toBe('putt')
  })
  it('falls back to every toy when the kind has nothing else', () => {
    const r = seeded(5)
    for (let i = 0; i < 100; i++) {
      const got = surprise(ids, 'lamps', kindOf, 'puzzles', r)
      expect(got).not.toBe('lamps')
      expect(ids).toContain(got)
    }
  })
  it('nowhere else to go is nothing, and a roll of exactly 1 stays in the list', () => {
    expect(surprise(['chess'], 'chess', kindOf, 'all', Math.random)).toBeNull()
    expect(surprise(ids, 'chess', kindOf, 'all', () => 1)).toBe('lamps')
    expect(surprise(ids, 'chess', kindOf, 'all', () => 0)).toBe('reversi')
  })
})

describe('what the dice may land on', () => {
  it('never a toy the owner hid, even when an admin rolls', () => {
    const demos = ['chess', 'reversi', 'hex', 'fourrow'].map((id) => ({ id, name: id, line: '' }))
    const flags = new Map([['hex', { featured: false, experiment: false, hidden: true }]])
    const all = entries(demos, flags)
    /* the admin's picker lists it; the dice must not */
    const adminList = all.filter((e) => listedFor(e, true)).map((e) => e.id)
    const rollable = all.filter((e) => listedFor(e, false)).map((e) => e.id)
    expect(adminList).toContain('hex')
    let seed = 1
    const r = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      return seed / 2_147_483_648
    }
    const rolled = new Set<string | null>()
    for (let i = 0; i < 1000; i++) rolled.add(surprise(rollable, 'chess', () => 'board', 'all', r))
    expect(rolled.has('hex')).toBe(false)
    expect([...rolled].sort()).toEqual(['fourrow', 'reversi'])
    /* and rolling from the admin's list, which is what the strip did, can land there */
    const fromAdmin = new Set<string | null>()
    for (let i = 0; i < 1000; i++)
      fromAdmin.add(surprise(adminList, 'chess', () => 'board', 'all', r))
    expect(fromAdmin.has('hex')).toBe(true)
  })
})

/*
 * Every draw 🎲 Surprise us and the bus's dice can make from the Lab as it is: every toy the
 * registry lists (catalog.test.ts holds META to it), each of its own kind, every kind the picker
 * can bring forward. A rand that answers u for the draw it is aimed at lands on every index of any
 * list no longer than the Lab, because u steps by one over the Lab's length; so a "never" asked of
 * these is a sweep, not a sample. Computed once, and asked by the two describes below.
 */
const kindOf = (id: string) => META[id]?.category
const filters = ['all', ...CATEGORIES.map((c) => c.id)]
const grid = Array.from({ length: LAB_IDS.length }, (_, j) => (j + 0.5) / LAB_IDS.length)
let surpriseSeen: Set<string> | null = null
/** everywhere 🎲 Surprise us lands, from every toy and every kind brought forward */
function surpriseReach(): ReadonlySet<string> {
  if (surpriseSeen) return surpriseSeen
  const reached = new Set<string>()
  for (const filter of filters)
    for (const current of LAB_IDS)
      for (const u of grid) {
        const got = surprise(LAB_IDS, current, kindOf, filter, () => u)
        if (got) reached.add(got)
      }
  return (surpriseSeen = reached)
}
let diceSeen: Set<string>[] | null = null
/**
 * Everything each of the dice's three faces shows: each kind brought forward with no stop yet, and
 * with every table of that kind already a stop (at most eight, a tour's longest), from a page on no
 * toy, on a toy nobody shares, on one shared by turns and on a table.
 */
function diceReach(): readonly ReadonlySet<string>[] {
  if (diceSeen) return diceSeen
  const stop = (toy: string) => ({ toy, cap: 1 as const, games: [], won: [] })
  const tables = LAB_IDS.filter((id) => LIVE_IN_CODE.has(id))
  const reached = [new Set<string>(), new Set<string>(), new Set<string>()]
  for (const filter of filters)
    for (const gone of [[], tables.filter((t) => filter === 'all' || kindOf(t) === filter)])
      for (const current of [null, 'swarm', 'hearts', 'chess'])
        for (let aim = 0; aim < 3; aim++)
          for (const u of grid) {
            let n = 0
            const rand = () => (n++ === aim ? u : 0.5)
            const bus = { stops: gone.slice(0, 8).map(stop) }
            rollFaces(LAB_IDS, bus, current, kindOf, filter, rand)?.forEach((x, i) =>
              reached[i].add(x),
            )
          }
  return (diceSeen = reached)
}

describe('Gust is never a tour stop (Evan, 27 Nov 2026)', () => {
  /* "Gust is not a tour stop; keep it out of online play." */
  it('is in the Lab, listed to everybody, and a kind the picker brings forward', () => {
    expect(LAB_IDS).toContain('gust')
    const [gust] = entries([{ id: 'gust', name: 'Gust', line: '' }], new Map())
    expect(listedFor(gust, false)).toBe(true)
    expect(kindOf('gust')).toBe('arcade')
  })

  it('🎲 Surprise us goes anywhere friends can play together, from any toy and kind — never Gust', () => {
    const reached = surpriseReach()
    expect(reached.has('gust')).toBe(false)
    /* the sweep reaches every toy friends can play together, so its no about Gust is about Gust */
    expect([...SHARED_IN_CODE].filter((id) => !reached.has(id))).toEqual([])
  })

  it("the bus's dice never show Gust, so neither the guide nor the dice can choose it", () => {
    const reached = diceReach()
    for (const r of reached) expect(r.has('gust')).toBe(false)
    expect([...SHARED_IN_CODE].filter((id) => !reached[1].has(id))).toEqual([])
  })

  it('and it is in no online play: no call table, no match by turns', () => {
    /* ROOM_TOYS is held to the toys whose source opens a room (ways.test.ts); GustDemo opens none */
    expect(ROOM_TOYS.has('gust')).toBe(false)
    expect(matchToy('gust')).toBeNull()
  })
})

/*
 * Evan, 29 Nov 2026: "Tours and following on a call skip toys with nothing shared." Asked of the
 * Lab as it is, and with "shared" read from the CODE — a toy whose source opens a call table, or
 * one a match by turns can be played on (__fixtures__/sharedInCode.ts) — never from ways.ts, the
 * registry these routes consult: a sweep that took its answer from the registry would agree with
 * whatever the registry said.
 */
describe('on a call, a tour and a follow go only where friends can play together', () => {
  const none = LAB_IDS.filter((id) => !SHARED_IN_CODE.has(id))
  it('the Lab has both: toys shared in some way, and toys you would each play alone', () => {
    expect(SHARED_IN_CODE.size).toBeGreaterThan(LIVE_IN_CODE.size)
    expect(none).toContain('swarm')
    expect(none.length).toBeGreaterThan(0)
    /* every way is in the sweeps below: a table, a game by turns, and since 3 Dec 2026 a race
       against friends' ghosts — Bike trials, shared by nothing else */
    expect([...GHOSTS_IN_CODE]).toEqual(['trials'])
    expect(LIVE_IN_CODE.has('trials')).toBe(false)
  })

  it('🎲 Surprise us never lands on a toy with nothing shared, and lands on every one with', () => {
    const reached = surpriseReach()
    expect([...reached].filter((t) => !SHARED_IN_CODE.has(t)).sort()).toEqual([])
    expect([...SHARED_IN_CODE].filter((t) => !reached.has(t)).sort()).toEqual([])
    expect(reached.has('trials')).toBe(true)
  })

  it("the bus's dice: no face is a toy with nothing shared, face 1 is a table every time", () => {
    const reached = diceReach()
    for (const r of reached) expect([...r].filter((t) => !SHARED_IN_CODE.has(t)).sort()).toEqual([])
    /* the sweep is wide: face 2 reaches every shared toy, the race against ghosts among them */
    expect([...SHARED_IN_CODE].filter((t) => !reached[1].has(t)).sort()).toEqual([])
    expect(reached[1].has('trials')).toBe(true)
    /* with every table but the eight a tour can have stopped at still left, face 1 — the one the
       dice choose when the guide does not — is always a game for two at a table */
    expect([...reached[0]].filter((t) => !LIVE_IN_CODE.has(t)).sort()).toEqual([])
  })

  /* every field away from its default: a call of three, a leader who moved 1 s ago, you on another
     toy, nothing held, played long ago, nothing offered */
  const base = {
    onRoster: true,
    gateOpen: true,
    sharing: true,
    leader: { route: 'lab', sub: 'swarm' } as { route: string; sub?: string },
    myToy: 'chess' as string | null,
    openable: (t: string) => t !== 'secret',
    hidden: false,
    seated: false,
    inMatch: false,
    first: false,
    since: 99_000,
    now: 100_000,
    people: 3,
    lastPlay: -1e9,
    offered: null as string | null,
  }

  it('Follow, pressed on a leader on each of the Lab’s toys, goes exactly to the shared ones', () => {
    const wrong: string[] = []
    for (const toy of LAB_IDS) {
      const s = followStep({
        ...base,
        leader: { route: 'lab', sub: toy },
        myToy: toy === 'reversi' ? 'chess' : 'reversi',
        first: true,
      })
      const want = SHARED_IN_CODE.has(toy) ? 'go' : 'wait:solo'
      const got = s.do === 'go' ? 'go' : `${s.do}:${s.why}`
      if (got !== want) wrong.push(`${toy}: ${got}`)
    }
    expect(wrong).toEqual([])
  })

  it('a leader on Swarm: the follower waits there in every state, naming it — never an offer', () => {
    const solo = { do: 'wait', why: 'solo', toy: 'swarm' }
    for (const [state, over] of [
      ['the press', { first: true }],
      ['settling', {}],
      ['settled', { since: 0 }],
      ['seated', { seated: true }],
      ['seated, on the press', { seated: true, first: true }],
      ['in a match', { inMatch: true, first: true }],
      ['just played', { since: 0, lastPlay: 99_990 }],
      ['offered it already', { since: 0, offered: 'swarm' }],
      ['crossing', { since: 0, left: { toy: 'swarm', at: 99_900 }, goesFirst: false }],
      ['your tab hidden', { hidden: true }],
    ] as const)
      expect([state, followStep({ ...base, ...over })]).toEqual([state, solo])
  })

  it('a toy shared by turns alone is followed at the plain settle; a table at four sends', () => {
    const at = (sub: string, now: number) =>
      followStep({ ...base, leader: { route: 'lab', sub }, since: 0, now })
    expect(at('hearts', settleMs(3) - 1)).toEqual({ do: 'wait', why: 'settling', at: settleMs(3) })
    expect(at('hearts', settleMs(3))).toEqual({ do: 'go', toy: 'hearts' })
    expect(at('fourrow', settleMs(3, 4) - 1)).toMatchObject({ do: 'wait', why: 'settling' })
    expect(at('fourrow', settleMs(3, 4))).toEqual({ do: 'go', toy: 'fourrow' })
  })
})

/*
 * A leader sees who is following them (Evan, 26 Nov 2026), and nobody else does. The whole path
 * is pure — Bo's browser says it (gate.ts's labWhere), each receiver believes it or not (labFacts),
 * and each receiver's strip draws it or not (tourOf) — so it is walked end to end here, with the
 * expectation written from who may know what, never from any of the three functions' sums.
 */
describe('who follows you, and who can tell (followsMe)', () => {
  const BO = 'bo'
  const ANN = 'ann'
  const CY = 'cy'
  /* every field away from its default: skins, somebody talking, toys said, Dee following Cy, and
     an id the call never had saying it follows whoever is looking */
  const roster = [
    { id: BO, name: 'Bo', speaking: true },
    { id: ANN, name: 'Ann', speaking: false },
    { id: CY, name: 'Cy', speaking: false },
    { id: 'dee', name: 'Dee', speaking: false },
  ]
  const listed = new Set(['chess', 'swarm', 'paint', 'lamps'])
  /** what a receiver's party holds after Bo's `where` — and everybody else's, fixed */
  type Held = Parameters<typeof tourOf>[0]['here']
  const heldAt = (me: string, bo: { route?: string; sub?: string; fol?: string } | null): Held => ({
    ...(bo ? { [BO]: { route: 'lab', skin: 'pen' as const, ...bo } } : {}),
    ...(me !== ANN ? { [ANN]: { route: 'lab', sub: 'chess' } } : {}),
    ...(me !== CY ? { [CY]: { route: 'lab', sub: 'lamps', skin: 'star' as const } } : {}),
    dee: { route: 'lab', sub: 'paint', fol: CY },
    ghost: { route: 'lab', sub: 'swarm', fol: me },
  })
  const tourAt = (me: string, here: Held, over: Partial<Parameters<typeof tourOf>[0]> = {}) =>
    tourOf({
      inCall: true,
      onLabPage: true,
      sharing: true,
      verdict: { allowed: true },
      me,
      roster: roster.filter((p) => p.id !== me),
      here,
      myToy: me === ANN ? 'chess' : 'lamps',
      openable: (t) => listed.has(t),
      ...over,
    })
  const leaderShapes = [
    ['quiet', undefined],
    ['on another page', { route: 'paint' }],
    ['on the Lab, no toy', { route: 'lab' }],
    ['showing a toy', { route: 'lab', sub: 'chess' }],
  ] as const

  it('Bo pressing Follow on Ann shows on Ann’s strip and nowhere else', () => {
    let drawn = 0
    let cases = 0
    for (const boGate of [true, false])
      for (const boRoute of ['lab', 'paint'])
        for (const target of [ANN, CY, null])
          for (const [shape, leader] of leaderShapes)
            for (const receiver of [ANN, CY])
              for (const recvGate of [true, false])
                for (const recvSharing of [true, false]) {
                  cases++
                  /* Bo's browser: what his `where` says, from his own state */
                  const body = {
                    route: boRoute,
                    ...labWhere({
                      route: boRoute,
                      allowed: boGate,
                      toy: 'swarm',
                      following: target,
                      leader: target ? leader : undefined,
                    }),
                  }
                  /* the receiver's party: reciprocity first — not sharing holds nothing at all */
                  const facts = labFacts(undefined, BO, body.route, body)
                  const here = recvSharing ? heldAt(receiver, { route: body.route, ...facts }) : {}
                  const t = tourAt(receiver, here, {
                    verdict: recvGate ? { allowed: true } : { allowed: false, why: 'stranger' },
                    sharing: recvSharing,
                  })
                  const bo = t && t.why === null ? t.people.find((p) => p.id === BO) : undefined
                  /* the world's shape: Bo's gate open, Bo on the Lab, Bo follows THIS receiver,
                     the receiver is showing a toy as far as Bo knows, and the receiver may see
                     places at all — their gate open and them sharing */
                  const want =
                    boGate &&
                    boRoute === 'lab' &&
                    target === receiver &&
                    shape === 'showing a toy' &&
                    recvGate &&
                    recvSharing
                  const c = { boGate, boRoute, target, shape, receiver, recvGate, recvSharing }
                  expect([c, bo?.followsMe ?? false]).toEqual([c, want])
                  if (want) drawn++
                }
    expect(cases).toBe(2 * 2 * 3 * 4 * 2 * 2 * 2)
    /* once to Ann and once to Cy: whoever Bo follows, while they show a toy */
    expect(drawn).toBe(2)
  })
  it('the rest of the strip is unchanged by it, and only the one followed is told', () => {
    const facts = labFacts(
      undefined,
      BO,
      'lab',
      labWhere({
        route: 'lab',
        allowed: true,
        toy: 'swarm',
        following: ANN,
        leader: { route: 'lab', sub: 'chess' },
      }),
    )
    const ann = tourAt(ANN, heldAt(ANN, facts))!
    const cy = tourAt(CY, heldAt(CY, facts))!
    if (ann.why !== null || cy.why !== null) throw new Error('not touring')
    expect(ann.people.find((p) => p.id === BO)).toEqual({
      id: BO,
      name: 'Bo',
      skin: 'pen',
      speaking: true,
      place: { at: 'toy', toy: 'swarm' },
      followsMe: true,
    })
    /* Cy holds the same `where` and is not drawn it */
    expect(cy.people.find((p) => p.id === BO)?.followsMe).toBe(false)
    /* Dee follows Cy: Cy is told, Ann is not */
    expect(ann.people.find((p) => p.id === 'dee')?.followsMe).toBe(false)
    expect(cy.people.find((p) => p.id === 'dee')?.followsMe).toBe(true)
    /* an id the call never had is never drawn, whatever it claims */
    expect(ann.people.some((p) => p.id === 'ghost')).toBe(false)
    /* and a `fol` held without a toy beside it, or off the Lab, is not a follow: only a client
       that has been rewritten sends one, and labFacts drops it — this is the strip's own half */
    for (const dee of [
      { route: 'lab', fol: ANN },
      { route: 'paint', fol: ANN },
    ]) {
      const t = tourAt(ANN, { ...heldAt(ANN, facts), dee })!
      if (t.why !== null) throw new Error('not touring')
      expect([dee, t.people.find((p) => p.id === 'dee')?.followsMe]).toEqual([dee, false])
    }
    expect(followersOf(ann.people).map((p) => p.id)).toEqual([BO])
    expect(followersOf(cy.people).map((p) => p.id)).toEqual(['dee'])
  })

  it('the follower is told the leader can see it exactly when it is said on the wire', () => {
    /* every followStep outcome, for every shape of leader, with Bo on the Lab, visible unless the
       step is about his own hidden tab, sharing, his gate open and a toy on screen */
    const seen = new Set<string>()
    const base = {
      onRoster: true,
      gateOpen: true,
      sharing: true,
      myToy: 'swarm' as string | null,
      openable: (t: string) => t !== 'secret',
      hidden: false,
      seated: false,
      inMatch: false,
      first: false,
      since: 0,
      now: 100_000,
      people: 3,
      lastPlay: -1e9,
      offered: null as string | null,
    }
    const leaders = [
      undefined,
      { route: 'paint' },
      { route: 'lab' },
      { route: 'lab', sub: 'chess' },
      { route: 'lab', sub: 'swarm' },
      { route: 'lab', sub: 'life' },
      { route: 'lab', sub: 'secret' },
    ]
    for (const leader of leaders)
      for (const over of [
        {},
        { hidden: true },
        { seated: true },
        { inMatch: true },
        { since: 99_000 },
        { offered: 'chess' },
        { lastPlay: 99_000 },
        { left: { toy: 'chess', at: 99_900 }, goesFirst: false },
        { onRoster: false },
        { gateOpen: false },
        { sharing: false },
      ]) {
        const s: FollowStep = followStep({ ...base, leader, ...over })
        seen.add(s.do === 'go' ? 'go' : `${s.do}:${s.why}`)
        const st = { ...base, ...over }
        /* what Bo's browser actually sends: a hidden tab sends no `where`, and a stop is no follow */
        const wire = st.hidden
          ? undefined
          : labWhere({
              route: 'lab',
              allowed: st.gateOpen,
              toy: st.myToy,
              following: s.do === 'stop' ? null : ANN,
              leader,
            }).fol
        const c = { leader, over, s }
        expect([c, leaderSees(s, st.hidden)]).toEqual([c, wire !== undefined])
      }
    /* every outcome was asked */
    expect([...seen].sort()).toEqual(
      [
        'go',
        'offer:match',
        'offer:offered',
        'offer:playing',
        'offer:seat',
        'stop:gate',
        'stop:left',
        'stop:sharing',
        'wait:away',
        'wait:crossed',
        'wait:hidden',
        'wait:quiet',
        'wait:settling',
        'wait:solo',
        'wait:unopenable',
        'wait:unsaid',
        'wait:with',
      ].sort(),
    )
    expect(leaderSees({ do: 'wait', why: 'hidden' })).toBe(false)
  })

  it('followersWords names everybody, and the count is the rest', () => {
    expect(followersWords([])).toBe('')
    expect(followersWords(['Bo'])).toBe('Bo is following you.')
    expect(followersWords(['Bo', 'Cy'])).toBe('Bo and Cy are following you.')
    expect(followersWords(['Bo', 'Cy', 'Dee'])).toBe('Bo, Cy and Dee are following you.')
    expect(followersWords(['Bo', 'Cy', 'Dee', 'Eve'])).toBe(
      'Bo, Cy, Dee and Eve are following you.',
    )
    for (let n = 5; n <= 12; n++) {
      const names = Array.from({ length: n }, (_, i) => `P${i}`)
      const said = followersWords(names)
      const m = /^(.*) and (\d+) others are following you\.$/.exec(said)
      expect(m).not.toBeNull()
      const named = m![1].split(', ')
      /* every name said, plus the number given, is everybody following: never the total again */
      expect(named.length + Number(m![2])).toBe(n)
      for (const x of named) expect(names).toContain(x)
    }
  })

  /** Ann's tour after a sequence of what Bo's `where` said (null: Bo quiet) */
  const people = (bo: 'follows' | 'not' | 'quiet', cy: 'follows' | 'not' = 'not') => {
    const here: Record<string, { route: string; sub?: string; fol?: string }> = {}
    if (bo !== 'quiet')
      here[BO] = { route: 'lab', sub: 'swarm', ...(bo === 'follows' ? { fol: ANN } : {}) }
    here[CY] = { route: 'lab', sub: 'lamps', ...(cy === 'follows' ? { fol: ANN } : {}) }
    const t = tourAt(ANN, here)!
    if (t.why !== null) throw new Error('not touring')
    return t.people
  }
  it('said once when somebody starts following you', () => {
    const said: (string | null)[] = []
    let heard: LeadHeard = new Map()
    let t = 0
    const ask = (p: Shadow[] | null, after: number) => {
      t += after
      /* each moment asked twice, as a render that changes nothing would */
      for (let i = 0; i < 2; i++) {
        const r = leadSaid(heard, p, t)
        heard = r.heard
        said.push(r.text)
      }
    }
    ask(people('not'), 0)
    ask(people('follows'), 1000) // Bo presses Follow
    ask(people('follows'), 5000) // his heartbeat
    ask(people('quiet'), 2000) // he hides his tab
    ask(people('follows'), 10_000) // and comes back
    ask(null, 1000) // Ann's gate shuts for a moment
    ask(people('follows'), 1000)
    ask(people('not'), 1000) // Stop
    ask(people('follows'), LEAD_SETTLE_MS) // Follow again, the stop having lasted
    ask(people('follows', 'follows'), 1000) // and Cy too
    ask(
      people('follows', 'follows').filter((p) => p.id !== BO),
      1000,
    ) // Bo leaves the call
    ask(people('follows', 'follows'), 1000) // and rejoins, still following
    expect(said.filter(Boolean)).toEqual([
      'Bo is following you.',
      'Bo is following you.',
      'Cy is following you.',
      'Bo is following you.',
    ])
    /* and in order: the press, the second Follow, Cy, the rejoin — never a heartbeat, a return, a
       stop or a repeat */
    expect(said.map((x, i) => (x ? i : -1)).filter((i) => i >= 0)).toEqual([2, 16, 18, 22])
    /* nothing changed is the same Map back */
    const r = leadSaid(heard, people('follows', 'follows'), t + 1000)
    expect(r.heard).toBe(heard)
    expect(leadSaid(heard, null, t + 2000).heard).toBe(heard)
  })
  it('the leader coming back, or their gate opening again, is not a new follow', () => {
    /* Bo follows Ann the whole time. Ann's own tab hides, and her gate shuts for a moment: each time
       Bo's `where` drops `fol` (he follows only somebody showing a toy, gate.ts's labWhere) until he
       has heard her again — so on her return his last word is a `where` without it, for a beat */
    const said: (string | null)[] = []
    let heard: LeadHeard = new Map()
    const ask = (p: Shadow[] | null, at: number) => {
      for (let i = 0; i < 2; i++) {
        const r = leadSaid(heard, p, at)
        heard = r.heard
        said.push(r.text)
      }
    }
    ask(people('follows'), 0) // Bo presses Follow
    ask(null, 1000) // Ann hides her tab: nobody is reading it (TourStrip asks nothing)
    ask(people('not'), 41_000) // back: Bo's heartbeat from while she was gone, without `fol`
    ask(people('follows'), 46_000) // his next heartbeat, five seconds on
    ask(people('follows'), 51_000)
    ask(null, 52_000) // Ann's gate shuts for a moment
    ask(people('not'), 60_000) // open again, and Bo has not heard her toy yet
    ask(people('follows'), 65_500) // his next heartbeat, and a wire's half second
    ask(people('not'), 70_000) // and now a real Stop
    ask(people('follows'), 70_000 + LEAD_SETTLE_MS) // and Follow again
    expect(said.map((x, i) => (x ? `${i}:${x}` : '')).filter(Boolean)).toEqual([
      '0:Bo is following you.',
      '18:Bo is following you.',
    ])
  })
  it('one person in the call twice is one follow, whichever of their tabs spoke last', () => {
    /* Bo is on the call from two tabs (one account, one id: party.ts keys `here` by sender). One
       follows Ann; the other sits on Swarm. Each says its `where` every HERE_MS, so what Ann holds
       of Bo is whichever spoke last — following, then not, then following — for as long as both
       are open. Measured on the dev call, 28 Nov 2026: "Bo is following you." said every five
       seconds. Asked at every offset between the two tabs' heartbeats, with jitter. */
    const HERE_MS = 5000
    for (let offset = 200; offset < HERE_MS; offset += 400) {
      const beats: [number, 'follows' | 'not'][] = []
      for (let k = 0; k < 24; k++) {
        const j = ((k * 7919) % 300) - 150
        beats.push([k * HERE_MS + j + 1000, 'follows'], [k * HERE_MS + offset - j, 'not'])
      }
      beats.sort((a, b) => a[0] - b[0])
      let heard: LeadHeard = new Map()
      const said: number[] = []
      for (const [at, bo] of beats) {
        const r = leadSaid(heard, people(bo), at)
        heard = r.heard
        if (r.text) said.push(at)
      }
      expect([offset, said.length]).toEqual([offset, 1])
    }
    /* and Ann looking away while the tab on Swarm spoke last is not his stop either: back half a
       minute later, his following tab speaks within a heartbeat */
    let heard: LeadHeard = new Map()
    const said: number[] = []
    const at = (t: number, bo: 'follows' | 'not' | null) => {
      const r = leadSaid(heard, bo ? people(bo) : null, t)
      heard = r.heard
      if (r.text) said.push(t)
    }
    at(0, 'follows')
    at(2500, 'not')
    at(3000, null) // Ann hides her tab
    at(33_000, 'not') // back: the Swarm tab's word is the last Ann holds
    at(36_000, 'follows')
    expect(said).toEqual([0])
  })
  it('a stop is a stop once it has lasted: Follow again after that is said again', () => {
    /* one tab, the same Bo: Follow, Stop for longer than a follower's heartbeat and a second, Follow */
    let heard: LeadHeard = new Map()
    const said: number[] = []
    const at = (t: number, bo: 'follows' | 'not') => {
      const r = leadSaid(heard, people(bo), t)
      heard = r.heard
      if (r.text) said.push(t)
    }
    at(0, 'follows')
    at(5000, 'follows')
    at(8000, 'not') // Stop: his `where` at once, then a heartbeat every five seconds
    at(13_000, 'not')
    at(18_000, 'not')
    at(20_000, 'follows')
    expect(said).toEqual([0, 20_000])
    /* a stop that had lasted before the leader looked away is still a stop when she is back */
    heard = new Map()
    said.length = 0
    at(0, 'follows')
    at(3000, 'not') // Stop
    heard = leadSaid(heard, null, 11_000).heard // Ann hides her tab, eight seconds on
    at(40_000, 'not') // back
    at(42_000, 'follows')
    expect(said).toEqual([0, 42_000])
    /* ⚠️ AND A STOP SHORTER THAN THAT IS NOT TOLD FROM A SECOND TAB: Stop and Follow again three
       seconds apart is one follow to the leader's screen reader, while the line shows both */
    heard = new Map()
    said.length = 0
    at(0, 'follows')
    at(3000, 'not')
    at(6000, 'follows')
    expect(said).toEqual([0])
  })
  it('two starting together are said together', () => {
    expect(leadSaid(new Map(), people('follows', 'follows'), 0).text).toBe(
      'Bo and Cy are following you.',
    )
  })
  it('every figure about who follows you comes from one list', () => {
    for (const bo of ['follows', 'not', 'quiet'] as const)
      for (const cy of ['follows', 'not'] as const) {
        const p = people(bo, cy)
        const names = followersOf(p).map((x) => x.name)
        expect(leadWords(p)).toBe(followersWords(names))
        /* the first thing said to a leader arriving is exactly what the line then shows */
        expect(leadSaid(new Map(), p, 0).text ?? '').toBe(leadWords(p))
      }
  })
})

/*
 * Bring friends, 30 Nov 2026 (docs/2026-11-22-lab-tour.md): Evan, 29 Nov — "Josh was following me
 * and I couldn't take him to a particular toy." Every expectation here is written from what the
 * person on the screen is told and can press, never from the functions' own sums.
 */
describe('the invite above the toy (inviteOf)', () => {
  const NAMES: Record<string, string> = { chess: 'Chess', hearts: 'Hearts', swarm: 'Swarm' }
  /* every field away from its default: a name, a clock that is not zero, an invite made a while
     ago, nothing held */
  const a = {
    name: 'Evan',
    toyName: (t: string) => NAMES[t] ?? t,
    seated: false,
    inMatch: false,
    madeAt: 41_000,
    now: 47_500,
  }
  const playing = { do: 'offer', toy: 'chess', why: 'playing' } as const

  it('an offer is a one-tap Join naming the leader and the toy, floating, said once in words', () => {
    expect(inviteOf(playing, a)).toEqual({
      toy: 'chess',
      text: '👣 Evan went to Chess',
      label: 'Join Evan in Chess',
      pin: true,
      said: 'Evan went to Chess. You stayed: Join Evan in Chess is above the toy.',
    })
    /* the latched offer and the seat offer once the seat is free read the same */
    expect(inviteOf({ do: 'offer', toy: 'chess', why: 'offered' }, a)).toEqual(inviteOf(playing, a))
  })
  it('in a game or a match its words say what it leaves, and it never floats over either', () => {
    expect(inviteOf({ do: 'offer', toy: 'chess', why: 'seat' }, { ...a, seated: true })).toEqual({
      toy: 'chess',
      text: '👣 Evan went to Chess',
      label: 'Leave my game and join Evan',
      leaves: 'seat',
      pin: false,
      said: "Evan went to Chess. You're in a game here, so you stayed: Leave my game and join Evan is above the toy.",
    })
    expect(inviteOf({ do: 'offer', toy: 'chess', why: 'match' }, { ...a, inMatch: true })).toEqual({
      toy: 'chess',
      text: '👣 Evan went to Chess',
      label: 'Leave this match and join Evan',
      leaves: 'match',
      pin: false,
      said: "Evan went to Chess. You're watching a match here, so you stayed: Leave this match and join Evan is above the toy.",
    })
    /* ⚠️ THE LABEL IS ABOUT NOW, NOT ABOUT THE OFFER: one made while playing, asked again once
       you have sat down, says it leaves your game */
    expect(inviteOf(playing, { ...a, seated: true })).toMatchObject({
      label: 'Leave my game and join Evan',
      leaves: 'seat',
      pin: false,
    })
  })
  it('an offer about where the leader already is says where they are, not that they went', () => {
    /* bug d (Evan, 10 Dec 2026): followStep's `already`, an offer on the toy the leader was on
       when you pressed Follow. The label and what it leaves are the same press as any offer's */
    expect(
      inviteOf({ do: 'offer', toy: 'chess', why: 'seat', already: true }, { ...a, seated: true }),
    ).toEqual({
      toy: 'chess',
      text: '👣 Evan is on Chess',
      label: 'Leave my game and join Evan',
      leaves: 'seat',
      pin: false,
      said: "Evan is on Chess. You're in a game here, so you stayed: Leave my game and join Evan is above the toy.",
    })
    expect(inviteOf({ ...playing, already: true }, a)).toEqual({
      toy: 'chess',
      text: '👣 Evan is on Chess',
      label: 'Join Evan in Chess',
      pin: true,
      said: 'Evan is on Chess. You stayed: Join Evan in Chess is above the toy.',
    })
  })
  it('floats for INVITE_PIN_MS from when it was made: a millisecond before floats, the edge does not', () => {
    expect(INVITE_PIN_MS).toBe(20_000)
    expect(inviteOf(playing, { ...a, now: a.madeAt })?.pin).toBe(true)
    expect(inviteOf(playing, { ...a, now: a.madeAt + INVITE_PIN_MS - 1 })?.pin).toBe(true)
    expect(inviteOf(playing, { ...a, now: a.madeAt + INVITE_PIN_MS })?.pin).toBe(false)
    /* and still drawn, in its own place, for as long as the offer stands */
    expect(inviteOf(playing, { ...a, now: a.madeAt + 600_000 })?.label).toBe('Join Evan in Chess')
  })
  it('never for a move, a wait, a stop, nothing — or a toy you would each play alone', () => {
    for (const s of [
      null,
      { do: 'go', toy: 'chess' },
      { do: 'wait', why: 'settling', at: 5 },
      { do: 'wait', why: 'unopenable' },
      { do: 'wait', why: 'quiet' },
      { do: 'wait', why: 'solo', toy: 'swarm' },
      { do: 'stop', why: 'left' },
    ] as const)
      expect([s, inviteOf(s, a)]).toEqual([s, null])
    /* an offer for one can only come from an older followStep, but the invite asks itself (c) */
    expect(inviteOf({ do: 'offer', toy: 'swarm', why: 'playing' }, a)).toBeNull()
    expect(inviteOf({ do: 'offer', toy: 'gust', why: 'playing' }, a)).toBeNull()
  })
})

describe('Follow, with Bring friends (followStep)', () => {
  /* every field away from its default, as above: a call of four, a leader who moved 5 s ago */
  const base = {
    onRoster: true,
    gateOpen: true,
    sharing: true,
    leader: { route: 'lab', sub: 'hearts' } as { route: string; sub?: string } | undefined,
    myToy: 'yacht' as string | null,
    openable: (t: string) => t !== 'secret',
    hidden: false,
    seated: false,
    inMatch: false,
    first: false,
    since: 10_000,
    now: 15_000,
    people: 4,
    lastPlay: -1_000_000,
    offered: null as string | null,
  }
  const step = (o: Partial<typeof base> & { auto?: boolean } = {}) => followStep({ ...base, ...o })
  const settle = settleMs(4)

  it('a seat or a match is offered once the leader has settled, never mid-hop (T2)', () => {
    /* a leader clicking through four toys made four offers and four sentences; now one. The
       settle says what will hold you after it (`stays`), so the row never promises a follow
       to somebody a seat or a match will keep — the seat first when there are both */
    expect(step({ seated: true, now: base.since + settle - 1 })).toEqual({
      do: 'wait',
      why: 'settling',
      at: base.since + settle,
      stays: 'seat',
    })
    expect(step({ inMatch: true, now: base.since + 1 })).toMatchObject({
      do: 'wait',
      why: 'settling',
      stays: 'match',
    })
    expect(step({ seated: true, inMatch: true, now: base.since + 1 })).toMatchObject({
      do: 'wait',
      why: 'settling',
      stays: 'seat',
    })
    /* nothing holding you: a plain settle, with nothing in it but when to ask again */
    expect(step({ now: base.since + 1 })).toEqual({
      do: 'wait',
      why: 'settling',
      at: base.since + settle,
    })
    expect(step({ seated: true, now: base.since + settle })).toEqual({
      do: 'offer',
      toy: 'hearts',
      why: 'seat',
    })
    expect(step({ inMatch: true, now: base.since + settle })).toEqual({
      do: 'offer',
      toy: 'hearts',
      why: 'match',
    })
    /* the press itself still offers at once, and never moves you out of a seat */
    expect(step({ seated: true, first: true, now: base.since + 1 })).toEqual({
      do: 'offer',
      toy: 'hearts',
      why: 'seat',
    })
  })
  it('auto goes where the play rule and an earlier offer held you, never out of a seat or match (T3)', () => {
    const playing = { lastPlay: base.now - 100 }
    expect(step(playing)).toEqual({ do: 'offer', toy: 'hearts', why: 'playing' })
    expect(step({ ...playing, auto: true })).toEqual({ do: 'go', toy: 'hearts' })
    /* the latch: an offer made once is kept without auto, and gone with it */
    expect(step({ offered: 'hearts' })).toEqual({ do: 'offer', toy: 'hearts', why: 'offered' })
    expect(step({ offered: 'hearts', auto: true })).toEqual({ do: 'go', toy: 'hearts' })
    expect(step({ ...playing, auto: true, seated: true })).toEqual({
      do: 'offer',
      toy: 'hearts',
      why: 'seat',
    })
    expect(step({ ...playing, auto: true, inMatch: true, offered: 'hearts' })).toEqual({
      do: 'offer',
      toy: 'hearts',
      why: 'match',
    })
    /* and it does not skip the settle: a leader hopping through still moves you once */
    expect(step({ auto: true, now: base.since + 1 })).toMatchObject({ do: 'wait', why: 'settling' })
  })
  it('with auto on, no follower costs more than 2.5 messages a second either (the bound holds)', () => {
    /* an hour of a follower who is always playing, with auto on: every offer is now a move, so the
       move count is the whole bill. Each move costs sendsFor(toy) sends, metered once per person
       on the call (tour.ts's settleMs). Three leaders, because a random one never comes near the
       bound (measured 0.31 to 0.64 a second) and a test that cannot reach the bound cannot see it
       broken: one hopping at random every 50 ms to 20 s; one hopping onto a fresh toy every 50 ms,
       who moves nobody, since the settle never runs out; and the worst there is, who hops again
       50 ms after each settle runs out, which is the bound itself (measured 2.24 to 2.48) */
    const toys = ['hearts', 'yacht', 'gin', 'fourrow', 'chess', 'spades']
    const perSecond = (people: number, leader: 'random' | 'every 50 ms' | 'past each settle') => {
      let seed = 7
      const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
      let t = 0
      let since = 0
      let lead = 'hearts'
      let mine: string | null = 'yacht'
      let metered = 0
      let next = 0
      let i = 0
      while (t < 3_600_000) {
        if (t >= next) {
          if (leader === 'random') {
            const to = toys[Math.floor(rand() * toys.length)]
            if (to !== lead) {
              lead = to
              since = t
            }
            next = t + 50 + Math.floor(rand() * 20_000)
          } else {
            /* round the list to a toy neither theirs nor yours: tables and plain toys in turn */
            let to = toys[i++ % toys.length]
            while (to === lead || to === mine) to = toys[i++ % toys.length]
            lead = to
            since = t
            next = t + 50 + (leader === 'every 50 ms' ? 0 : settleMs(people, sendsFor(to)))
          }
        }
        const s = followStep({
          ...base,
          leader: { route: 'lab', sub: lead },
          myToy: mine,
          since,
          now: t,
          people,
          lastPlay: t,
          auto: true,
        })
        if (s.do === 'go') {
          metered += sendsFor(s.toy) * people
          mine = s.toy
        }
        t += 50
      }
      return metered / 3600
    }
    for (const people of [2, 4, 12]) {
      expect([people, perSecond(people, 'random') <= 2.5]).toEqual([people, true])
      expect([people, perSecond(people, 'every 50 ms')]).toEqual([people, 0])
      const worst = perSecond(people, 'past each settle')
      expect([people, worst > 2 && worst <= 2.5]).toEqual([people, true])
    }
  })
})

describe('one invite after a follow you ended yourself (lapsedInviteOf)', () => {
  /* Josh picked a toy himself while following Evan on Chess: the follow lapsed, Chess declined.
     Every field away from its default: Evan on Hearts since 5 s ago, a call of three */
  const base = {
    onRoster: true,
    gateOpen: true,
    sharing: true,
    leader: { route: 'lab', sub: 'hearts' } as { route: string; sub?: string } | undefined,
    myToy: 'yacht' as string | null,
    openable: (t: string) => t !== 'secret',
    hidden: false,
    declined: 'chess' as string | undefined,
    invited: null as string | null,
    since: 10_000,
    now: 15_000,
    people: 3,
  }
  const lapse = (o: Partial<typeof base> = {}) => lapsedInviteOf({ ...base, ...o })

  it('invites to the next shared toy the leader settles on', () => {
    expect(lapse()).toEqual({ do: 'invite', toy: 'hearts' })
    /* a table settles at four sends (tour.ts's settleMs): the same settle a follow waits */
    expect(
      lapse({ leader: { route: 'lab', sub: 'fourrow' }, now: 10_000 + settleMs(3, 4) - 1 }),
    ).toEqual({
      do: 'wait',
      at: 10_000 + settleMs(3, 4),
    })
    expect(
      lapse({ leader: { route: 'lab', sub: 'fourrow' }, now: 10_000 + settleMs(3, 4) }),
    ).toEqual({
      do: 'invite',
      toy: 'fourrow',
    })
  })
  it('each guard on its own: nothing for the toy you left, your own, one you cannot open or share', () => {
    expect(lapse({ leader: { route: 'lab', sub: 'chess' } })).toEqual({ do: 'wait' })
    expect(lapse({ myToy: 'hearts' })).toEqual({ do: 'wait' })
    expect(lapse({ leader: { route: 'lab', sub: 'secret' } })).toEqual({ do: 'wait' })
    expect(lapse({ leader: { route: 'lab', sub: 'swarm' } })).toEqual({ do: 'wait' })
    expect(lapse({ leader: { route: 'lab', sub: 'gust' } })).toEqual({ do: 'wait' })
    expect(lapse({ hidden: true })).toEqual({ do: 'wait' })
    expect(lapse({ leader: undefined })).toEqual({ do: 'wait' })
    expect(lapse({ leader: { route: 'paint' } })).toEqual({ do: 'wait' })
    expect(lapse({ leader: { route: 'lab' } })).toEqual({ do: 'wait' })
  })
  it('a toy you could play together but your Lab does not list waits, as one nobody shares does', () => {
    /* 'secret' above is neither listed nor shared, so it could not tell those two guards apart */
    expect(lapse({ openable: (t) => t !== 'hearts' })).toEqual({ do: 'wait' })
  })
  it('an invite made is asked again: withdrawn while your Lab stops listing its toy', () => {
    /* the catalog answering after mount takes a toy away; the invite stood on it, asked once */
    const unlisted = (t: string) => t !== 'hearts'
    expect(lapse({ invited: 'hearts', openable: unlisted })).toEqual({ do: 'wait' })
    expect(lapse({ invited: 'hearts', hidden: true })).toEqual({ do: 'wait' })
    /* still the one invite: listed again it stands, and the leader moving on still forgets it */
    expect(lapse({ invited: 'hearts' })).toEqual({ do: 'invite', toy: 'hearts' })
    expect(
      lapse({ invited: 'hearts', openable: unlisted, leader: { route: 'lab', sub: 'gin' } }),
    ).toEqual({ do: 'forget' })
  })
  it('forgotten when the leader leaves, the gate shuts or you stop sharing', () => {
    expect(lapse({ onRoster: false })).toEqual({ do: 'forget' })
    expect(lapse({ gateOpen: false })).toEqual({ do: 'forget' })
    expect(lapse({ sharing: false })).toEqual({ do: 'forget' })
  })
  it('one invite: it stands while the leader stays, and is forgotten once they move on', () => {
    expect(lapse({ invited: 'hearts', since: 14_999 })).toEqual({ do: 'invite', toy: 'hearts' })
    expect(lapse({ invited: 'hearts', leader: { route: 'lab', sub: 'gin' } })).toEqual({
      do: 'forget',
    })
    expect(lapse({ invited: 'hearts', leader: { route: 'lab', sub: 'chess' } })).toEqual({
      do: 'forget',
    })
    /* quiet or away is not a move: it waits, as a declined toy does in a follow */
    expect(lapse({ invited: 'hearts', leader: undefined })).toEqual({ do: 'wait' })
    /* gone to it yourself: nothing to invite you to */
    expect(lapse({ invited: 'hearts', myToy: 'hearts' })).toEqual({ do: 'wait' })
  })
})

describe('a leader on a toy the owner hid (leadWords, cantComeSaid)', () => {
  const shadow = (id: string, name: string, at: Shadow['place'], followsMe = true): Shadow => ({
    id,
    name,
    speaking: false,
    place: at,
    followsMe,
  })
  const josh = shadow('josh', 'Josh', { at: 'toy', toy: 'hearts' })
  const bo = shadow('bo', 'Bo', { at: 'toy', toy: 'yacht' })
  const cy = shadow('cy', 'Cy', { at: 'with' })
  const dee = shadow('dee', 'Dee', { at: 'toy', toy: 'gin' }, false)
  const HIDDEN = "this toy is hidden, so it isn't in your friends' Labs."

  it('says who cannot come, and nothing at nought', () => {
    expect(leadWords([josh, dee], true)).toBe(`Josh is following you, but can't come: ${HIDDEN}`)
    expect(leadWords([josh, bo], true)).toBe(
      `Josh and Bo are following you, but can't come: ${HIDDEN}`,
    )
    /* somebody with you came (an admin can open it): they are only following */
    expect(leadWords([cy, josh], true)).toBe(
      `Cy is following you. Josh is following you, but can't come: ${HIDDEN}`,
    )
    expect(leadWords([cy], true)).toBe('Cy is following you.')
    expect(leadWords([], true)).toBe('')
    expect(leadWords([dee], true)).toBe('')
    /* on a toy everybody can open, the line is as it was */
    expect(leadWords([josh, bo], false)).toBe('Josh and Bo are following you.')
  })
  it('the screen reader hears it once per arrival, and once more for a follower who starts there', () => {
    const said: (string | null)[] = []
    let heard = null as Parameters<typeof cantComeSaid>[0]
    const ask = (toy: string, hidden: boolean, people: Shadow[] | null) => {
      for (let i = 0; i < 2; i++) {
        const r = cantComeSaid(heard, toy, hidden, people)
        heard = r.heard
        said.push(r.text)
      }
    }
    ask('secret', true, [josh, dee])
    ask('secret', true, [josh, dee]) // a heartbeat
    ask('secret', true, [josh, bo]) // Bo starts following, there
    ask('chess', false, [josh, bo]) // the leader moves to a toy everybody can open
    ask('secret', true, [josh, bo]) // and back: a new arrival
    ask('secret', true, null) // the strip stops showing places a moment
    ask('secret', true, [josh, bo]) // and shows them again: not an arrival
    ask('other-secret', true, [cy]) // a follower with you can come
    expect(said.filter(Boolean)).toEqual([
      `Josh can't follow you here: ${HIDDEN}`,
      `Bo can't follow you here: ${HIDDEN}`,
      `Josh and Bo can't follow you here: ${HIDDEN}`,
    ])
  })
})
