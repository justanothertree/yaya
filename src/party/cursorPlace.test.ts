import { afterEach, describe, expect, it } from 'vitest'
import { liveSeats } from '../lab/live/liveSeats'
import { cursorPlace, tapShown, TAP_MS } from './cursorPlace'

type Asked = Parameters<typeof cursorPlace>[0]
/* every field set to something other than its default, so dropping one shows */
const onSwarm = { route: 'lab', y: 900, sub: 'swarm', tx: 0.25, ty: 0.75 }
const base = {
  peer: onSwarm as Asked['peer'],
  knownSub: 'swarm' as string | undefined,
  myRoute: 'lab',
  myToy: 'swarm' as string | null,
  labOk: true,
  stage: true,
  lineTop: 400 as number | null,
  seatedLive: false,
}
const place = (over: Partial<typeof base> = {}) => cursorPlace({ ...base, ...over })

describe('a friend on your toy, with your gate open', () => {
  it('is drawn on the stage, at the spot on the toy they are pointing at', () => {
    expect(place()).toBe('stage')
  })
  it('a toy with no stage to measure against falls back to the page position', () => {
    expect(place({ stage: false })).toBe('page')
  })
})

describe('your own gate decides what is drawn, whatever the sender sent (receive side)', () => {
  it('a toy-relative sample is never placed on your stage while your gate is shut', () => {
    expect(place({ labOk: false })).toBe('page')
  })
  it('and a sample for a different toy is not hidden on the strength of a toy you may not use', () => {
    /* with the gate shut, the page position is all that counts — the same as any other page */
    expect(place({ labOk: false, peer: { ...onSwarm, sub: 'chess' } })).toBe('page')
  })
  it('the below-the-line rule needs the gate too', () => {
    const domToy = { route: 'lab', y: 900 }
    expect(place({ labOk: false, peer: domToy, knownSub: 'chess', stage: false })).toBe('page')
  })
})

describe('a friend on a different toy', () => {
  it('is hidden when their pointer is over that other toy', () => {
    expect(place({ peer: { ...onSwarm, sub: 'chess' } })).toBe('hidden')
  })
  it('on a toy built from the page, is hidden below your line and shown above it', () => {
    /* no sub/tx/ty: their toy has no stage, so the sample is a page position only */
    const below = { route: 'lab', y: 401 }
    const above = { route: 'lab', y: 399 }
    expect(place({ peer: below, knownSub: 'chess' })).toBe('hidden')
    expect(place({ peer: above, knownSub: 'chess' })).toBe('page')
  })
  it('the line is not asked about when they are on the same toy', () => {
    expect(place({ peer: { route: 'lab', y: 2000 }, knownSub: 'swarm' })).toBe('page')
  })
  it('without a line to measure, nothing is hidden by it', () => {
    expect(place({ peer: { route: 'lab', y: 2000 }, knownSub: 'chess', lineTop: null })).toBe(
      'page',
    )
  })
  it('a toy their `where` never named is not treated as different', () => {
    expect(place({ peer: { route: 'lab', y: 2000 }, knownSub: undefined })).toBe('page')
  })
})

describe('pages', () => {
  it('somebody on another page is not drawn', () => {
    expect(place({ peer: { route: 'home', y: 10 }, knownSub: undefined })).toBe('hidden')
  })
  it('off the Lab, a stale toy sample is just a page position', () => {
    expect(place({ myRoute: 'lab', myToy: null })).toBe('page')
    expect(place({ myRoute: 'home', myToy: null, peer: { ...onSwarm, route: 'home' } })).toBe(
      'page',
    )
  })
})

describe('a friend seated in a live round on your toy (step 6)', () => {
  afterEach(() => liveSeats.clear('swarm'))
  it('is hidden at once, on the stage and on the page alike', () => {
    expect(place({ seatedLive: true })).toBe('hidden')
    expect(place({ seatedLive: true, stage: false })).toBe('hidden')
    /* a pointer over a toy built from the page carries no toy-relative spot */
    expect(place({ seatedLive: true, peer: { route: 'lab', y: 120 } })).toBe('hidden')
  })
  it('on another toy, or with no toy of yours on screen, is drawn as before', () => {
    expect(place({ seatedLive: true, knownSub: 'chess', peer: { route: 'lab', y: 120 } })).toBe(
      'page',
    )
    expect(place({ seatedLive: true, myToy: null })).toBe('page')
  })
  it('reads liveSeats for the toy it is seated on, by id', () => {
    liveSeats.set('swarm', ['bo', 'cy'])
    expect(liveSeats.has('swarm', 'bo')).toBe(true)
    expect(liveSeats.has('swarm', 'ann')).toBe(false)
    expect(liveSeats.has('chess', 'bo')).toBe(false)
    expect(liveSeats.has(null, 'bo')).toBe(false)
    /* another toy's clear does not clear this one's */
    liveSeats.clear('chess')
    expect(liveSeats.has('swarm', 'cy')).toBe(true)
    liveSeats.clear('swarm')
    expect(liveSeats.get()).toBe(null)
  })
})

/**
 * cursorPlace as it was before `seatedLive`, copied here and never edited: with liveSeats empty,
 * which is every page in production while no toy is listed live, the new function must give the
 * old one's answer for every input (the plan's §5.3: cursorPlace is on every page with a call).
 */
function frozen(a: Omit<Asked, 'seatedLive'>): 'stage' | 'page' | 'hidden' {
  const { peer, knownSub, myRoute, myToy, labOk, stage, lineTop } = a
  if (labOk && myToy && peer.sub !== undefined && peer.tx !== undefined && peer.ty !== undefined) {
    if (peer.sub !== myToy) return 'hidden'
    if (stage) return 'stage'
  }
  if (peer.route !== myRoute) return 'hidden'
  if (labOk && myRoute === 'lab' && myToy && knownSub && knownSub !== myToy && lineTop !== null)
    if (peer.y > lineTop) return 'hidden'
  return 'page'
}

describe('with liveSeats empty, every answer is the old one', () => {
  it('a sweep over every field, each away from its default, against the frozen copy', () => {
    const toys = [null, 'swarm', 'chess']
    const routes = ['lab', 'home']
    const peers: Asked['peer'][] = [
      onSwarm,
      { ...onSwarm, sub: 'chess' },
      { ...onSwarm, route: 'home' },
      { route: 'lab', y: 120 },
      { route: 'lab', y: 900 },
      { route: 'home', y: 900 },
      { route: 'lab', y: 900, sub: 'swarm' },
    ]
    let asked = 0
    let hidden = 0
    for (const peer of peers)
      for (const knownSub of [undefined, 'swarm', 'chess'])
        for (const myRoute of routes)
          for (const myToy of toys)
            for (const labOk of [true, false])
              for (const stage of [true, false])
                for (const lineTop of [null, 400]) {
                  const a = { peer, knownSub, myRoute, myToy, labOk, stage, lineTop }
                  for (const id of ['bo', 'cy']) {
                    const seatedLive = liveSeats.has(myToy, id)
                    expect(cursorPlace({ ...a, seatedLive })).toBe(frozen(a))
                    asked++
                    if (frozen(a) === 'hidden') hidden++
                  }
                }
    /* the sweep asks every answer the function has, not one of them a thousand times */
    expect(asked).toBe(7 * 3 * 2 * 3 * 2 * 2 * 2 * 2)
    expect(hidden).toBeGreaterThan(0)
    expect(asked - hidden).toBeGreaterThan(0)
  })
})

describe('tap rings', () => {
  const tap = { tap: { sub: 'swarm' }, myToy: 'swarm' as string | null, labOk: true, stage: true }
  it('are drawn on your stage while fresh', () => {
    expect(tapShown({ ...tap, age: 0 })).toBe(true)
    expect(tapShown({ ...tap, age: TAP_MS })).toBe(true)
    expect(tapShown({ ...tap, age: TAP_MS + 1 })).toBe(false)
  })
  it('are never drawn while your own gate is shut', () => {
    expect(tapShown({ ...tap, labOk: false, age: 10 })).toBe(false)
  })
  it('only on the same toy, and only with a stage', () => {
    expect(tapShown({ ...tap, tap: { sub: 'chess' }, age: 10 })).toBe(false)
    expect(tapShown({ ...tap, stage: false, age: 10 })).toBe(false)
    expect(tapShown({ ...tap, myToy: null, age: 10 })).toBe(false)
  })
})
