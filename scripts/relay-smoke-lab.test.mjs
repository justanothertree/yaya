import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  closeVerdict,
  closeWaitMs,
  endedEarly,
  knockPlan,
  refusalOnTime,
  viaRender,
} from './relay-smoke-lab.mjs'

/**
 * relay-smoke's Lab verdicts, asked directly.
 *
 * ⚠️ THE EXPECTATIONS ARE THE SENTENCES, NOT THE MODULE'S SUMS. "Up to 1 s early and 4 s late of
 * a 12 s timer" is written here as 11 s and 16 s, so a wrong bound in ON_TIME turns this red
 * instead of agreeing with it (CLAUDE.md §2).
 */

const headers = (h) => new Headers(h)

describe('viaRender asks the answer, not the address', () => {
  it('is true only for the header Render puts on what its proxy forwards', () => {
    expect(viaRender(headers({ 'x-render-origin-server': 'Render' }))).toBe(true)
    expect(viaRender(headers({ 'X-Render-Origin-Server': 'render' }))).toBe(true)
  })

  it('is false for a relay with nothing in front of it, or something else in front', () => {
    expect(viaRender(headers({}))).toBe(false)
    expect(viaRender(headers({ server: 'cloudflare' }))).toBe(false)
    expect(viaRender(headers({ 'x-render-origin-server': 'nginx' }))).toBe(false)
    expect(viaRender(headers({ 'x-render-origin-server': '' }))).toBe(false)
    expect(viaRender(null)).toBe(false)
    expect(viaRender(undefined)).toBe(false)
  })
})

describe('the sentence comes on the 12 s timer, give or take', () => {
  const T = 12_000

  it('passes from 1 s early to 4 s late, both ends included', () => {
    for (const gap of [11_000, 11_500, 12_000, 12_200, 15_999, 16_000])
      expect(refusalOnTime(gap, T).ok, `${gap} ms`).toBe(true)
  })

  it('fails earlier than 1 s before the timer — that refuses a friend still signing in', () => {
    for (const gap of [0, 3_000, 10_999]) {
      const v = refusalOnTime(gap, T)
      expect(v.ok, `${gap} ms`).toBe(false)
      expect(v.why).toMatch(/before the 12\.0 s timer/)
    }
  })

  it('fails later than 4 s after it — that is not the door’s timer', () => {
    for (const gap of [16_001, 20_000, 32_200]) {
      const v = refusalOnTime(gap, T)
      expect(v.ok, `${gap} ms`).toBe(false)
      expect(v.why).toMatch(/late for the 12\.0 s timer/)
    }
  })

  it('fails when the sentence never came', () => {
    for (const gap of [NaN, undefined, Infinity]) expect(refusalOnTime(gap, T).ok).toBe(false)
  })

  it('says the gap in its own words when it passes', () => {
    expect(refusalOnTime(12_200, T).why).toBe('the door’s sentence 12.2 s after the welcome')
  })
})

describe('the close after the sentence', () => {
  const local = false
  const render = true

  it('a prompt 1008 close passes anywhere, with nothing to warn about', () => {
    for (const where of [local, render])
      for (const afterMs of [0, 40, 5_000])
        expect(closeVerdict({ code: 1008, afterMs }, where)).toEqual({
          ok: true,
          why: 'then a 1008 close',
        })
  })

  it('a late 1008 passes behind Render and says how late; with no proxy to blame it fails', () => {
    expect(closeVerdict({ code: 1008, afterMs: 20_000 }, render)).toEqual({
      ok: true,
      why: 'then a 1008 close 20.0 s later',
    })
    expect(closeVerdict({ code: 1008, afterMs: 5_100 }, render).why).toMatch(/5\.1 s later/)
    expect(closeVerdict({ code: 1008, afterMs: 5_100 }, local)).toEqual({
      ok: false,
      why: 'the 1008 close came 5.1 s after the sentence, not within 5 s',
    })
  })

  it('a local run with no close frame fails at any time, a proxy’s 20 s included', () => {
    expect(closeVerdict(null, local)).toEqual({
      ok: false,
      why: 'the door spoke and no close came within 5 s',
    })
    for (const afterMs of [0, 3_000, 15_000, 20_000, 25_000, 30_000])
      expect(closeVerdict({ code: 1006, afterMs }, local), `${afterMs} ms`).toEqual({
        ok: false,
        why: 'the socket ended 1006, with no close frame, not a 1008 close',
      })
  })

  it('behind Render a 1006 from 15 to 25 s after the sentence is a pass with no warning', () => {
    for (const [afterMs, secs] of [
      [15_000, '15.0 s'],
      [19_900, '19.9 s'],
      [20_000, '20.0 s'],
      [25_000, '25.0 s'],
    ])
      expect(closeVerdict({ code: 1006, afterMs }, render)).toEqual({
        ok: true,
        why: `then the socket ended ${secs} later with no close frame, which is how Render’s proxy ends a refused one`,
      })
  })

  it('behind Render a 1006 at any other time passes with a warning that gives both times', () => {
    for (const [afterMs, secs] of [
      [200, '0.2 s'],
      [3_000, '3.0 s'],
      [14_900, '14.9 s'],
      [25_100, '25.1 s'],
      [30_000, '30.0 s'],
    ])
      expect(closeVerdict({ code: 1006, afterMs }, render)).toEqual({
        ok: true,
        why: `then the socket ended ${secs} later with no close frame`,
        warn: `the socket ended ${secs} after the sentence with no close frame; Render’s proxy usually takes about 20 s`,
      })
    /* one millisecond outside is outside */
    for (const afterMs of [14_999, 25_001])
      expect(closeVerdict({ code: 1006, afterMs }, render).warn, `${afterMs} ms`).toBeTruthy()
  })

  it('behind Render a socket still open after 35 s passes with a warning that says so', () => {
    expect(closeVerdict(null, render)).toEqual({
      ok: true,
      why: 'then no close in 35 s',
      warn: 'the socket was still open 35 s after the sentence; Render’s proxy usually ends it after about 20 s',
    })
  })

  it('any other code fails anywhere, at any time — only a MISSING close frame is excused', () => {
    for (const code of [1000, 1001, 1005, 1011, 4029])
      for (const where of [local, render])
        for (const afterMs of [100, 20_000])
          expect(
            closeVerdict({ code, afterMs }, where),
            `${code} ${where ? 'render' : 'local'} ${afterMs} ms`,
          ).toEqual({ ok: false, why: `the socket closed ${code}, not 1008` })
  })
})

describe('a socket that ends before the sentence', () => {
  it('fails, and says with what, when, and that the door had said nothing', () => {
    expect(endedEarly({ code: 1006, afterMs: 3_100 }, 'the welcome')).toEqual({
      ok: false,
      why: 'the socket ended 1006, 3.1 s after the welcome, before the door had said anything',
    })
    expect(endedEarly({ code: 1008, afterMs: 200 }, 'the hello').why).toBe(
      'the socket ended 1008, 0.2 s after the hello, before the door had said anything',
    )
  })
})

describe('how long the smoke waits, and what it says first', () => {
  it('waits 5 s for the close here, and 35 s through Render, past the relay’s own 30', () => {
    expect(closeWaitMs(false)).toBe(5_000)
    expect(closeWaitMs(true)).toBe(35_000)
  })

  it('says about 12 s here and about 32 s through Render, and what the 32 is for', () => {
    expect(knockPlan(12_000, false)).toBe('about 12 s')
    expect(knockPlan(12_000, true)).toBe(
      'about 32 s: the door speaks at 12 s, and Render’s proxy ends the socket about 20 s after that',
    )
  })
})

describe('the smoke decides nothing of its own', () => {
  const smoke = readFileSync(fileURLToPath(new URL('./relay-smoke.mjs', import.meta.url)), 'utf8')

  it('takes every verdict and wait from this module', () => {
    expect(smoke).toMatch(/from '\.\/relay-smoke-lab\.mjs'/)
    /* whole calls, because a name alone is there however it is called */
    for (const call of [
      'viaRender(',
      'refusalOnTime(heardAt[1] - heardAt[0], LAB.vouchMs)',
      'closeVerdict(close, behindRender)',
      'afterMs: ended.at - heardAt[1]',
      'closeWaitMs(behindRender)',
      'endedEarly({ code: ended.code, afterMs: ended.at - heardAt[0] }',
      'knockPlan(LAB.vouchMs, build.behindRender)',
      'warn: closing.warn',
    ])
      expect(smoke).toContain(call)
  })

  it('shows, at the top of the file, the lines a pass through Render prints', () => {
    const header = smoke.slice(0, smoke.indexOf('*/')).replace(/\s*\n \*\s*/g, ' ')
    expect(header).toContain(`knocking without a token (${knockPlan(12_000, true)})…`)
    expect(header).toContain(
      [
        'lab table: welcome alone, not listed',
        refusalOnTime(12_000, 12_000).why,
        closeVerdict({ code: 1006, afterMs: 20_000 }, true).why,
      ].join(', '),
    )
  })

  it('has no close code or Render header of its own to drift from these', () => {
    expect(smoke).not.toMatch(/\b1008\b/)
    expect(smoke).not.toMatch(/\b1006\b/)
    expect(smoke).not.toMatch(/x-render-origin-server/i)
  })
})
