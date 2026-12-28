// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handsAreElsewhere, handsAreOn, inPane, watchHands } from './keyOwner'

/**
 * The watcher that remembers which window the hands are in, held by more than one room at once.
 * What it remembers is asked the way a room asks it: with a key from nowhere.
 */
const at = (id: string) => document.querySelector<HTMLElement>(`#${id}`)!
const press = (id: string) =>
  at(id).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
/** whose a key would be, with nothing focused */
const handsIn = () => {
  let mine: string[] = []
  const hear = (e: KeyboardEvent) =>
    (mine = ['one', 'two', 'paint'].filter((id) => handsAreOn(e, id)))
  window.addEventListener('keydown', hear)
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true }))
  window.removeEventListener('keydown', hear)
  return mine[0] ?? null
}

const held: (() => void)[] = []
const watch = () => {
  const stop = watchHands()
  held.push(stop)
  return stop
}
beforeEach(() => {
  document.body.innerHTML = ['one', 'two', 'paint']
    .map((id) => `<div data-czid="${id}" id="${id}"><button id="${id}-button"></button></div>`)
    .join('')
})
afterEach(() => {
  for (const stop of held.splice(0)) stop()
  document.body.innerHTML = ''
})

describe('two rooms watching the hands', () => {
  it('the second to open does not make the first forget', () => {
    watch()
    press('one')
    watch()
    expect(handsIn()).toBe('one')
  })

  it('nor forget what had the focus when the browser was left', () => {
    watch()
    at('paint-button').focus()
    press('one')
    window.dispatchEvent(new Event('blur'))
    watch()
    /* coming back: the browser focuses again what had it */
    at('paint-button').dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    at('paint-button').blur()
    expect(handsIn()).toBe('one')
  })

  it.each([
    ['first', 0],
    ['second', 1],
  ])('the %s to close leaves the other watching, with what it knew', (_name, which) => {
    const stops = [watch(), watch()]
    press('one')
    stops[which]()
    expect(handsIn()).toBe('one')
    press('paint')
    expect(handsIn()).toBe('paint')
  })

  it('the last to close forgets, and what is pressed after it is not seen', () => {
    const stops = [watch(), watch()]
    press('one')
    for (const stop of stops) stop()
    expect(handsIn()).toBeNull()
    expect(handsAreElsewhere('two')).toBe(false)
    press('paint')
    expect(handsIn()).toBeNull()
    /* and the next room to open starts it again */
    watch()
    press('paint')
    expect(handsIn()).toBe('paint')
  })

  it('a room that lets go twice does not let go of the other’s', () => {
    const first = watch()
    watch()
    press('one')
    first()
    first()
    press('paint')
    expect(handsIn()).toBe('paint')
  })

  it('share one set of listeners, and leave none behind', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const drop = vi.spyOn(window, 'removeEventListener')
    try {
      const stops = [watch(), watch(), watch()]
      const added = add.mock.calls.map((c) => [c[0], c[1]])
      expect(added.map(([type]) => type)).toEqual(['pointerdown', 'focusin', 'blur'])
      stops[0]()
      stops[1]()
      expect(drop).not.toHaveBeenCalled()
      stops[2]()
      expect(drop.mock.calls.map((c) => [c[0], c[1]])).toEqual(added)
    } finally {
      add.mockRestore()
      drop.mockRestore()
    }
  })
})

describe('whether something is in this window', () => {
  it('counts its own, and not the next window’s or the page’s', () => {
    at('one').insertAdjacentHTML('beforeend', '<p class="open"></p>')
    expect(['one', 'two', null].map((id) => inPane(id, '.open'))).toEqual([true, false, false])
    document.body.insertAdjacentHTML('beforeend', '<p class="open"></p>')
    expect(['one', 'two', null].map((id) => inPane(id, '.open'))).toEqual([true, false, true])
  })
})
