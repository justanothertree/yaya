// @vitest-environment happy-dom
/**
 * How many toys the Lab says it has is counted, never written down: merging a toy changes the
 * number on the page with no other edit. Asked two ways — the page follows its list, and no copy
 * on the site states a number of its own.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import page from '../../index.html?raw'

const demos = vi.hoisted(() => [] as { id: string; name: string; line: string; Demo: () => null }[])
vi.mock('../sections/labDemos', () => ({ DEMOS: demos }))
vi.mock('./feedback', async (orig) => ({ ...(await orig<object>()), labApi: () => null }))
vi.mock('./LabFeedback', () => ({ LabFeedback: () => null }))
vi.mock('./matches/YourGames', () => ({ YourGames: () => null }))
vi.mock('./social/TourStrip', () => ({ TourStrip: () => null }))
vi.mock('./social/BusPanel', () => ({ BusLine: () => null }))

/** the list the Lab draws from, as a merge would leave it: these ids, whatever they are */
const has = (...ids: string[]) =>
  demos.splice(0, demos.length, ...ids.map((id) => ({ id, name: id, line: id, Demo: () => null })))

describe('the Lab’s own count', () => {
  beforeEach(() => localStorage.clear())
  afterEach(cleanup)

  /** what the filter row says: All, then each kind */
  const counts = async () => {
    const { GpuLab } = await import('../sections/GpuLab')
    render(<GpuLab />)
    const said = [...document.querySelectorAll('.lab-filter button')].map((b) =>
      Number(/(\d+)$/.exec(b.textContent!.trim())![1]),
    )
    cleanup()
    return { all: said[0], kinds: said.slice(1).reduce((a, b) => a + b, 0) }
  }
  it('is the length of its list, and goes up when a toy is added', async () => {
    has('chess', 'sand', 'fluid')
    expect(await counts()).toEqual({ all: 3, kinds: 3 })
    has('chess', 'sand', 'fluid', 'sudoku', 'harp')
    expect(await counts()).toEqual({ all: 5, kinds: 5 })
  })
})

describe('and no copy states one', () => {
  /** "133 toys", "130+ little experiments": a number of toys, said, on one line */
  const SAYS = /\b\d{2,}\+?[ -]+(?:\w+ ){0,2}(?:toys?|experiments?|demos?)\b/i
  /** source with its comments out: a dated measurement in one is a record, not a claim */
  const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')
  const files = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
    query: '?raw',
    import: 'default',
    eager: true,
  })

  it('anywhere the site is written', () => {
    expect(Object.keys(files)).toContain('../sections/GpuLab.tsx')
    const says = Object.entries({ ...files, 'index.html': page }).filter(([, s]) =>
      SAYS.test(code(s)),
    )
    expect(says.map(([f]) => f)).toEqual([])
  })
  it('and it would be caught if one did', () => {
    for (const said of ['A room of 133 toys', '130+ little experiments', 'a 134-toy Lab'])
      expect(SAYS.test(code(said)), said).toBe(true)
    expect(SAYS.test(code('// on 12 Nov this found 63 of 133 toys doing it'))).toBe(false)
  })
})
