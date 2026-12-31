// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { saveFile } from './saveFile'

/**
 * A browser that asks before it saves, as an iPhone does: it notes the link when it is pressed and
 * reads the file when the person answers.
 */
let live: Map<string, Blob>
let pressed: { href: string; name: string; onPage: boolean }[]
const answer = (n: number) => live.get(pressed[n].href) ?? null

beforeEach(() => {
  vi.useFakeTimers()
  live = new Map()
  pressed = []
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    const url = `blob:${live.size}-${Math.random()}`
    live.set(url, b as Blob)
    return url
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => void live.delete(u))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    pressed.push({ href: this.href, name: this.download, onPage: this.isConnected })
    this.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('a file is still there for somebody who takes half a minute to answer the question', () => {
  const pond = new Blob(['pond'])
  saveFile(pond, 'pond.png')
  vi.advanceTimersByTime(30_000)
  expect(answer(0)).toBe(pond)
  expect(pressed[0].name).toBe('pond.png')
})

it('and is let go of after about a minute, each on its own time', () => {
  const [one, two] = [new Blob(['1']), new Blob(['2'])]
  saveFile(one, 'one.gif')
  vi.advanceTimersByTime(40_000)
  saveFile(two, 'two.gif')
  vi.advanceTimersByTime(25_000)
  expect(answer(0)).toBeNull()
  expect(answer(1)).toBe(two)
  vi.advanceTimersByTime(60_000)
  expect(live.size).toBe(0)
})

it('the link is on the page when it is pressed, and not a moment longer', () => {
  const heard = vi.fn()
  document.body.addEventListener('click', heard)
  saveFile(new Blob(['x']), 'x.json')
  document.body.removeEventListener('click', heard)
  expect(pressed).toHaveLength(1)
  expect(pressed[0].onPage).toBe(true)
  expect(document.querySelector('a')).toBeNull()
  /* a click nobody made is nobody else's to answer */
  expect(heard).not.toHaveBeenCalled()
})
