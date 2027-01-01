// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { comeIntoView, whenShown } from './comeIntoView'

/**
 * Bringing something into view from inside a canvas window. ⚠️ happy-dom lays nothing out, so the
 * browser's own scroll is stood in for by what it was seen to do (OPEN-DECISIONS §103): move every
 * box round the thing that can be moved, the canvas the windows lie on as well.
 */
const scrolls = () =>
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
    for (let e = this.parentElement; e; e = e.parentElement) {
      e.scrollTop = 209
      e.scrollLeft = 40
    }
  })
const put = (html: string) => {
  document.body.innerHTML = html
  return (id: string) => document.getElementById(id)!
}
const at = (...boxes: Element[]) => boxes.map((e) => [e.scrollTop, e.scrollLeft])

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
  for (const e of [document.body, document.documentElement]) e.scrollTop = e.scrollLeft = 0
})

describe('comeIntoView', () => {
  it('in a canvas window scrolls what is in the window, and leaves the canvas where it was', () => {
    scrolls()
    const el = put(
      `<div id="plane"><div id="body" class="cz-body"><div id="rail"><p id="it"></p></div></div></div>`,
    )
    el('plane').scrollTop = 12
    comeIntoView(el('it'))
    expect(at(el('rail'), el('body'), el('plane'), document.body)).toEqual([
      [209, 40],
      [209, 40],
      [12, 0],
      [0, 0],
    ])
  })

  it('on a page of its own leaves the page to the browser', () => {
    const asked = scrolls()
    const el = put(`<div id="card"><p id="it"></p></div>`)
    comeIntoView(el('it'))
    expect(asked.mock.calls).toEqual([[{ block: 'nearest' }]])
    expect(at(el('card'), document.body)).toEqual([
      [209, 40],
      [209, 40],
    ])
  })
})

describe('whenShown', () => {
  /** the browser, which tells an observer once the thing it watches has a size */
  function observing() {
    const all: { tell: () => void; watching: Element[] }[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private mine: (typeof all)[number]
        constructor(tell: () => void) {
          all.push((this.mine = { tell, watching: [] }))
        }
        observe(el: Element) {
          this.mine.watching.push(el)
        }
        disconnect() {
          this.mine.watching = []
        }
      },
    )
    return all
  }

  it('is now, for something that can be seen', () => {
    const all = observing()
    const el = put(`<p id="it"></p>`)
    const go = vi.fn()
    whenShown(el('it'), go)
    expect([go.mock.calls.length, all.length]).toEqual([1, 0])
  })

  it('waits for a window that is put away, and is told once', () => {
    const all = observing()
    const el = put(`<div style="display: none"><p id="it"></p></div>`)
    const go = vi.fn()
    whenShown(el('it'), go)
    expect([go.mock.calls.length, all[0].watching]).toEqual([0, [el('it')]])
    all[0].tell()
    expect([go.mock.calls.length, all[0].watching]).toEqual([1, []])
  })

  it('can be told to stop waiting', () => {
    const all = observing()
    const el = put(`<div style="display: none"><p id="it"></p></div>`)
    whenShown(el('it'), vi.fn())()
    expect(all[0].watching).toEqual([])
  })
})
