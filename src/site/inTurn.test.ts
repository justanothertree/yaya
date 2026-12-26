import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The front door's queue, asked the things it promises: nothing runs at the call, one job runs
 * in each idle moment, a job taken back never runs, and one bad job does not strand the rest.
 *
 * ⚠️ NO BROWSER IS BUILT FOR THIS, because the queue asks one for exactly two things — an idle
 * moment, or failing that a timer — and both are handed to it here as lists this file runs by
 * hand. So "an idle moment passes" is one call, and nothing below waits on a real clock.
 *
 * ⚠️ AND EVERY TEST GETS A QUEUE OF ITS OWN. The list lives at module scope, which is the point
 * of it — every creature on the page shares one — so a test that left a job on it would hand that
 * job to the next test. `fresh()` loads the module again each time.
 */

type Run = () => void
let idle: Run[] = []
/** what the browser was told about each idle moment asked for: how long it may put it off */
let deadlines: (number | undefined)[] = []
let timers: { run: Run; ms: number }[] = []

/** a browser with `requestIdleCallback`, or (`false`) one that has never shipped it */
function browser(hasIdle = true) {
  idle = []
  deadlines = []
  timers = []
  vi.stubGlobal('window', {
    ...(hasIdle
      ? {
          requestIdleCallback: (run: Run, how?: { timeout?: number }) => {
            idle.push(run)
            deadlines.push(how?.timeout)
          },
        }
      : {}),
    setTimeout: (run: Run, ms: number) => void timers.push({ run, ms }),
  })
}

/** the queue as a page that has just loaded finds it: with nothing on it */
async function fresh() {
  vi.resetModules()
  return (await import('./inTurn')).inTurn
}

/** one idle moment passes */
const moment = () => idle.shift()?.()

afterEach(() => vi.unstubAllGlobals())

describe('a job asked for in turn', () => {
  it('does not run at the call: it waits for an idle moment', async () => {
    browser()
    const inTurn = await fresh()
    const ran: string[] = []
    inTurn(() => ran.push('a'))
    /* this is the whole reason the queue exists: the page is still being drawn */
    expect(ran).toEqual([])
    expect(idle.length).toBe(1)
    moment()
    expect(ran).toEqual(['a'])
  })

  it('runs one in each idle moment, in the order they were asked for', async () => {
    browser()
    const inTurn = await fresh()
    const ran: string[] = []
    for (const name of ['a', 'b', 'c']) inTurn(() => ran.push(name))
    /* three jobs, one moment asked for: no frame is handed all three */
    expect(idle.length).toBe(1)
    moment()
    expect(ran).toEqual(['a'])
    expect(idle.length).toBe(1)
    moment()
    expect(ran).toEqual(['a', 'b'])
    moment()
    expect(ran).toEqual(['a', 'b', 'c'])
    /* and with nothing left it stops asking the browser for moments */
    moment()
    expect(idle.length).toBe(0)
  })

  it('gives a job asked for BY a job a moment of its own', async () => {
    browser()
    const inTurn = await fresh()
    const ran: string[] = []
    inTurn(() => {
      ran.push('a')
      inTurn(() => ran.push('b'))
    })
    moment()
    expect(ran).toEqual(['a'])
    moment()
    expect(ran).toEqual(['a', 'b'])
  })

  it('gives every moment it asks for a deadline, so a busy page still gets its creatures', async () => {
    browser()
    const inTurn = await fresh()
    inTurn(() => {})
    inTurn(() => {})
    moment()
    /* a page that is never idle is never given an idle moment unless one is owed by a time:
       with no deadline a creature could wait for as long as something else was animating */
    expect(deadlines.length).toBe(2)
    for (const ms of deadlines) {
      expect(ms).toBeGreaterThan(0)
      expect(ms).toBeLessThanOrEqual(1000)
    }
  })

  it('starts again for a job that arrives after the list had emptied', async () => {
    browser()
    const inTurn = await fresh()
    const ran: string[] = []
    inTurn(() => ran.push('a'))
    moment()
    moment()
    expect(idle.length).toBe(0)
    /* a creature mounted a minute later must not wait on a queue that thinks it is still going */
    inTurn(() => ran.push('b'))
    expect(idle.length).toBe(1)
    moment()
    expect(ran).toEqual(['a', 'b'])
  })
})

describe('a job that is taken back', () => {
  it('never runs, and the ones behind it still do', async () => {
    browser()
    const inTurn = await fresh()
    const ran: string[] = []
    const take = inTurn(() => ran.push('a'))
    inTurn(() => ran.push('b'))
    take()
    moment()
    expect(ran).toEqual(['b'])
    moment()
    expect(ran).toEqual(['b'])
  })

  it('can be taken back twice, or after it ran, and takes nothing else with it', async () => {
    browser()
    const inTurn = await fresh()
    const ran: string[] = []
    const take = inTurn(() => ran.push('a'))
    inTurn(() => ran.push('b'))
    inTurn(() => ran.push('c'))
    moment()
    /* `a` has run: taking it back now must not remove whichever job is first in line instead */
    take()
    take()
    moment()
    moment()
    expect(ran).toEqual(['a', 'b', 'c'])
  })
})

describe('a job that throws', () => {
  it('does not strand the ones behind it', async () => {
    browser()
    const inTurn = await fresh()
    const ran: string[] = []
    inTurn(() => {
      throw new Error('one bad job')
    })
    inTurn(() => ran.push('b'))
    expect(moment).toThrow('one bad job')
    /* the next moment was asked for before the error left */
    expect(idle.length).toBe(1)
    moment()
    expect(ran).toEqual(['b'])
  })
})

describe('a browser with no idle callback', () => {
  it('is given a short timer instead, and still one job at a time', async () => {
    browser(false)
    const inTurn = await fresh()
    const ran: string[] = []
    inTurn(() => ran.push('a'))
    inTurn(() => ran.push('b'))
    expect(ran).toEqual([])
    expect(timers.length).toBe(1)
    /* later, not now: a timer of no time at all is still inside the first paint's task queue */
    expect(timers[0].ms).toBeGreaterThan(0)
    timers.shift()!.run()
    expect(ran).toEqual(['a'])
    expect(timers.length).toBe(1)
    timers.shift()!.run()
    expect(ran).toEqual(['a', 'b'])
  })

  it('is asked each time, so a queue loaded before the browser is known still works', async () => {
    browser(false)
    const inTurn = await fresh()
    const ran: string[] = []
    inTurn(() => ran.push('a'))
    expect(timers.length).toBe(1)
    /* the same module, and now there is an idle callback to use */
    const waiting = timers
    browser()
    waiting.shift()!.run()
    expect(ran).toEqual(['a'])
    inTurn(() => ran.push('b'))
    /* the chain that was running asks for its next moment the new way */
    expect(idle.length).toBe(1)
    expect(timers.length).toBe(0)
    moment()
    expect(ran).toEqual(['a', 'b'])
  })
})
