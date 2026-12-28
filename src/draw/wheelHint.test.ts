// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { learnWheel, wheelLearned } from './wheelHint'

/**
 * Whether a device knows the wheel changed. It runs inside the wheel handler, so what it must
 * never do is throw.
 */
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('the wheel, learned', () => {
  it('survives a reload', async () => {
    expect(wheelLearned()).toBe(false)
    learnWheel()
    /* a reload: the module starts again and the only thing carried over is the storage */
    vi.resetModules()
    const again = await import('./wheelHint')
    expect(again.wheelLearned()).toBe(true)
  })

  it('a browser that refuses storage neither throws nor claims it was learned', () => {
    const refuse = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse })
    expect(() => learnWheel()).not.toThrow()
    expect(wheelLearned()).toBe(false)
  })

  it('is written once however many events a pinch sends', () => {
    const kept = new Map<string, string>()
    let writes = 0
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => {
        writes++
        kept.set(k, v)
      },
    })
    for (let i = 0; i < 20; i++) learnWheel()
    expect(writes).toBe(1)
    expect(wheelLearned()).toBe(true)
  })
})
