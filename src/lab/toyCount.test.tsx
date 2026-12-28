// @vitest-environment happy-dom
/**
 * How many toys the Lab says it has is counted, never written down: merging a toy changes the
 * number on the page with no other edit. Asked two ways — the page follows its list, and no line
 * of the site's source, outside a comment, says one the way it would most likely be said. A count
 * broken over two lines, or worded another way ("Toys: 133"), is not caught.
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

describe('and no line of the source says "133 toys"', () => {
  /** "133 toys", "130+ little experiments": a number of toys, all on one line */
  const SAYS = /\b\d{2,}\+?[ -]+(?:\w+ ){0,2}(?:toys?|experiments?|demos?)\b/i
  /** source with its comments out: a dated measurement in one is a record, not a claim. ⚠️ A block
   *  comment starts only where code puts one, after a space, a line's start or one of `{ ( , ;` —
   *  the slash and star of accept="image/*" are not one, and took the page's text after them */
  const code = (s: string) =>
    s.replace(/(^|[\s{(,;])\/\*[\s\S]*?\*\//gm, '$1').replace(/(^|\s)\/\/.*$/gm, '')
  const files = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
    query: '?raw',
    import: 'default',
    eager: true,
  })

  it('in any source file, or index.html', () => {
    expect(Object.keys(files)).toContain('../sections/GpuLab.tsx')
    const says = Object.entries({ ...files, 'index.html': page }).filter(([, s]) =>
      SAYS.test(code(s)),
    )
    expect(says.map(([f]) => f)).toEqual([])
  })
  it('and a line that did would be caught', () => {
    for (const said of ['A room of 133 toys', '130+ little experiments', 'a 134-toy Lab'])
      expect(SAYS.test(code(said)), said).toBe(true)
    for (const noted of [
      '// 63 of 133 toys did it',
      '/* 63 of 133 toys did it */',
      '{/* 133 toys */}',
    ])
      expect(SAYS.test(code(noted)), noted).toBe(false)
  })
  it('even after an accept="image/*", which starts no comment', () => {
    const picker = '<input accept="image/*" />\n<p>133 toys</p>\n{/* a comment */}'
    expect(code(picker)).toContain('133 toys')
    expect(SAYS.test(code(picker))).toBe(true)
  })
})
