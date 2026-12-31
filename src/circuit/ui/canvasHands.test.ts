// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { keyIsFor, watchCanvasHands, windowOfKey } from './canvasHands'
import { watchHands, handsAreOn } from '../../instrument/keyOwner'
import { useDialogContract } from '../../ui/dialogContract'
import { renderHook } from '@testing-library/react'

/**
 * Whose key it is, asked for every room on the canvas at once.
 *
 * The question that matters is how MANY rooms answer. Each room's own tests ask whether it takes a
 * key, and every one of them passed while one Ctrl+Z was being answered twice, because each room
 * was right by its own rule. So here the same press and the same key are put to all of them, the
 * Instrument by its own real functions, and the answers are counted.
 *
 * ⚠️ PRESSES AND KEYS ARE SENT FROM ELEMENTS IN THE PAGE, never from `window`: see CLAUDE.md §2.
 */

const ROOMS = ['instrument', 'paint', 'profile', 'log'] as const
type Room = (typeof ROOMS)[number]
/** the Circuit is several windows and one room */
const CIRCUIT = ['log', 'board']

let stops: Array<() => void> = []
beforeEach(() => {
  document.body.innerHTML =
    [...ROOMS, 'board']
      .map((id) => `<div data-czid="${id}"><i>title bar</i><button>in it</button></div>`)
      .join('') + '<button id="tile">Tile</button><div id="bare"></div>'
  /* the Instrument's own watcher beside ours, as on the real canvas */
  stops = [watchHands(), watchCanvasHands()]
})
afterEach(() => {
  stops.forEach((stop) => stop())
  document.body.innerHTML = ''
})

const inside = (id: string) => document.querySelector(`[data-czid="${id}"] button`) as HTMLElement
const bar = (id: string) => document.querySelector(`[data-czid="${id}"] i`) as HTMLElement
const tile = () => document.getElementById('tile') as HTMLElement
const bare = () => document.getElementById('bare') as HTMLElement

/** a press that leaves the focus where it was: a title bar, a note, the bare canvas */
const pressOnly = (el: Element) => el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
/** the focus arriving somewhere, by a press on a button or by Tab */
const focus = (el: Element) => el.dispatchEvent(new Event('focusin', { bubbles: true }))

const press = (from: Element, prevented = false) => {
  let key!: KeyboardEvent
  const hear = (e: Event) => {
    key = e as KeyboardEvent
  }
  from.addEventListener('keydown', hear, { once: true })
  const e = new KeyboardEvent('keydown', {
    key: 'z',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  if (prevented) e.preventDefault()
  from.dispatchEvent(e)
  return key
}
/** every room that would act on this key, asked the way each of them asks */
const answers = (e: KeyboardEvent): string[] => {
  const got: string[] = []
  if (handsAreOn(e, 'instrument')) got.push('instrument')
  if (keyIsFor(e, 'paint')) got.push('paint')
  if (keyIsFor(e, 'profile')) got.push('profile')
  const { pane } = windowOfKey(e)
  if (pane !== null && CIRCUIT.includes(pane)) got.push('circuit')
  return got
}
const nameOf = (id: Room) => (id === 'log' ? 'circuit' : id)

describe('one key, one window', () => {
  it('goes to the window last pressed in, wherever the focus was left', () => {
    for (const hands of ROOMS)
      for (const left of [...ROOMS, null]) {
        if (left) focus(inside(left))
        pressOnly(bar(hands))
        const from = left ? inside(left) : document.body
        expect([hands, left, answers(press(from))]).toEqual([hands, left, [nameOf(hands)]])
      }
  })

  it('and is never answered twice, whatever was used last and wherever the key comes from', () => {
    let asked = 0
    let answered = 0
    for (const used of ROOMS)
      for (const then of [tile(), bare()])
        for (const from of [...ROOMS.map(inside), tile(), document.body]) {
          pressOnly(bar(used))
          pressOnly(then)
          const got = answers(press(from))
          asked++
          answered += got.length
          expect([used, then.id, from.outerHTML.slice(0, 20), got.length <= 1]).toEqual([
            used,
            then.id,
            from.outerHTML.slice(0, 20),
            true,
          ])
        }
    /* most of them are answered by somebody, or "never twice" would be true of rooms that never
       answer at all */
    expect(answered).toBeGreaterThan(asked / 2)
  })
})

describe('after a press that was in no window', () => {
  it('stays with the last window used, and with nobody after the Instrument', () => {
    const after = (used: Room) => {
      pressOnly(bar(used))
      pressOnly(bare())
      return answers(press(document.body))
    }
    expect(after('paint')).toEqual(['paint'])
    expect(after('profile')).toEqual(['profile'])
    expect(after('log')).toEqual(['circuit'])
    /* the Instrument lets go there, which is its own choice, and nobody else picks it up */
    expect(after('instrument')).toEqual([])
  })

  /**
   * ⚠️ WHO, AND NOT ONLY HOW MANY. A button pressed in the Log, a note drawn, the canvas dragged:
   * "never answered twice" held all through that, and the one answer was the Circuit's, taking back
   * a workout for somebody who had just drawn a note.
   */
  it('with the focus left on a button in some other window, is still the last window used', () => {
    const after = (used: Room, left: Room) => {
      focus(inside(left))
      pressOnly(bar(used))
      pressOnly(bare())
      return answers(press(inside(left)))
    }
    for (const left of ['paint', 'profile', 'log'] as const)
      for (const used of ROOMS)
        expect([used, left, after(used, left)]).toEqual([
          used,
          left,
          /* the Instrument has let go by its own rule, and nobody picks up its note */
          used === 'instrument' ? [] : [nameOf(used)],
        ])
    /* the focus on a piano key is the Instrument's by its own rule, so the others stand aside */
    for (const used of ROOMS)
      expect([used, after(used, 'instrument')]).toEqual([used, ['instrument']])
  })

  it('and Paint and the profile leave a key from Tile itself, which is somewhere', () => {
    pressOnly(bar('paint'))
    pressOnly(tile())
    focus(tile())
    expect(answers(press(tile()))).toEqual([])
  })

  it('leaves one that somebody has answered already', () => {
    pressOnly(bar('paint'))
    pressOnly(bare())
    expect(keyIsFor(press(document.body, true), 'paint')).toBe(false)
    /* with the hands plainly in Paint it is Paint's whatever another room did */
    pressOnly(bar('paint'))
    expect(keyIsFor(press(document.body, true), 'paint')).toBe(true)
  })

  it('has no window to name before one has been used', () => {
    pressOnly(bare())
    expect(windowOfKey(press(document.body))).toEqual({ pane: null, sure: false })
  })
})

describe('what a window next door keeps', () => {
  it('is what is typed in its fields', () => {
    const box = document.createElement('input')
    inside('log').after(box)
    focus(box)
    pressOnly(bar('paint'))
    expect(keyIsFor(press(box), 'paint')).toBe(false)
    /* the control: the same press, and the key from a button there */
    expect(keyIsFor(press(inside('log')), 'paint')).toBe(true)
  })

  it('and a key one of its controls has used', () => {
    focus(inside('log'))
    pressOnly(bar('paint'))
    expect(keyIsFor(press(inside('log'), true), 'paint')).toBe(false)
  })
})

it('gives a minimised window nothing, and its keys back when it is up again', () => {
  const paint = document.querySelector('[data-czid="paint"]') as HTMLElement
  pressOnly(bar('paint'))
  paint.style.display = 'none'
  expect(keyIsFor(press(document.body), 'paint')).toBe(false)
  pressOnly(bare())
  expect(keyIsFor(press(document.body), 'paint')).toBe(false)
  paint.style.display = ''
  expect(keyIsFor(press(document.body), 'paint')).toBe(true)
})

it('asks nothing of a room that is the page', () => {
  pressOnly(bar('log'))
  expect(keyIsFor(press(inside('log'), true), null)).toBe(true)
})

/**
 * ⚠️ CHROME'S OWN UNDO. A key nobody prevents goes to the last field typed in, wherever it is, and it
 * says so first with a beforeinput sent to that field.
 */
describe('the browser’s own undo', () => {
  const fieldIn = (id: string) => {
    const box = document.createElement('input')
    inside(id).after(box)
    return box
  }
  /** true = the browser may take back what was typed in it */
  const undoes = (box: Element, inputType = 'historyUndo') =>
    box.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }))

  it('leaves a field in a window other than the one the key is for', () => {
    const typed = fieldIn('log')
    pressOnly(bar('paint'))
    expect(undoes(typed)).toBe(false)
    expect(undoes(typed, 'historyRedo')).toBe(false)
    pressOnly(tile())
    expect(undoes(typed)).toBe(false)
    /* the Instrument lets go on the bare canvas, and its key is still not the Log's */
    pressOnly(bar('instrument'))
    pressOnly(bare())
    expect(undoes(typed)).toBe(false)
  })

  it('and still takes back what was typed in the window the key is for', () => {
    const typed = fieldIn('log')
    pressOnly(bar('paint'))
    pressOnly(bar('log'))
    expect(undoes(typed)).toBe(true)
    pressOnly(bare())
    expect(undoes(typed)).toBe(true)
  })

  it('or in the field that has the focus, whatever was pressed since', () => {
    const typed = fieldIn('log')
    typed.focus()
    pressOnly(bar('paint'))
    expect(undoes(typed)).toBe(true)
  })

  it('and never stops anybody typing', () => {
    const typed = fieldIn('log')
    pressOnly(bar('paint'))
    expect(undoes(typed, 'insertText')).toBe(true)
  })

  it('and is left alone once no room is watching', () => {
    const typed = fieldIn('log')
    pressOnly(bar('paint'))
    stops.pop()!()
    expect(undoes(typed)).toBe(true)
  })
})

it('gives no key to a room with a dialog over it, and gives them back after', () => {
  const box = document.body.appendChild(document.createElement('div'))
  pressOnly(bar('paint'))
  const dialog = renderHook(() => useDialogContract({ current: box }, () => {}))
  expect(keyIsFor(press(document.body), 'paint')).toBe(false)
  expect(keyIsFor(press(document.body), null)).toBe(false)
  dialog.unmount()
  expect(keyIsFor(press(document.body), 'paint')).toBe(true)
  expect(keyIsFor(press(document.body), null)).toBe(true)
})

describe('leaving the browser and coming back', () => {
  /* the browser focuses again whatever had the focus when it was left. Two rooms are watching, and
     two sets of listeners would each have read that focus: the second as the hands moving */
  it('is not the hands moving, with two rooms watching', () => {
    stops.push(watchCanvasHands())
    inside('log').focus()
    pressOnly(bar('paint'))
    window.dispatchEvent(new Event('blur'))
    focus(inside('log'))
    expect(answers(press(inside('log')))).toEqual(['paint'])
    /* and only that one: focusing it again is a person going there */
    focus(inside('log'))
    expect(answers(press(inside('log')))).toEqual(['circuit'])
  })
})

describe('rooms opening and closing', () => {
  it('one that opens does not make the others forget, nor one that closes', () => {
    pressOnly(bar('paint'))
    const second = watchCanvasHands()
    expect(answers(press(document.body))).toEqual(['paint'])
    second()
    /* letting go twice is one letting go */
    second()
    expect(answers(press(document.body))).toEqual(['paint'])
    pressOnly(bar('profile'))
    expect(answers(press(document.body))).toEqual(['profile'])
  })

  it('and the last to close forgets, so the canvas starts from nothing next time', () => {
    pressOnly(bar('paint'))
    stops.pop()!()
    expect(windowOfKey(press(document.body)).pane).toBeNull()
    /* and nobody is listening */
    pressOnly(bar('paint'))
    expect(windowOfKey(press(document.body)).pane).toBeNull()
  })
})
