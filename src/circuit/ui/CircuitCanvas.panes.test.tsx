// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { useContext } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CircuitCanvas } from './CircuitCanvas'
import { InCanvasWindow } from './canvasContext'

/**
 * A room in a canvas window is told which window it is in, and the window says the same.
 *
 * Two things carry a window's id: the `[data-czid]` box the canvas draws round a room, and the
 * `paneId` InCanvasWindow hands the room inside it. Rooms decide whose a key is by comparing the
 * two — canvasHands.ts asks whether the window last pressed in is the one with the asking room's id
 * on it — and that comparison fails shut: if the two ever stopped being the same string, every
 * shortcut Paint has on the canvas would stop, Ctrl+Z straight after a stroke included, and nothing
 * would throw.
 *
 * ⚠️ THE REAL CANVAS, NOT A STAND-IN FOR IT. PaintRoom.undo.test.tsx draws its own window and
 * writes 'paint' on both sides by hand, which is a copy of the claim and not a check of it. This
 * asks the canvas itself.
 */

/** a room that only says what it was told */
function Room({ name }: { name: string }) {
  const { inWindow, paneId } = useContext(InCanvasWindow)
  return <span data-room={name} data-in-window={String(inWindow)} data-told={paneId ?? ''} />
}

/** what the room called `name` was told, beside what is written on the window round it */
const roomCalled = (name: string) => {
  const room = document.querySelector(`[data-room="${name}"]`) as HTMLElement
  return {
    inWindow: room.dataset.inWindow,
    told: room.dataset.told,
    writtenOnItsWindow: room.closest('[data-czid]')?.getAttribute('data-czid'),
  }
}

/* happy-dom lays nothing out, and a canvas with no size tiles its windows at NaN */
const sized = { clientWidth: 1200, clientHeight: 800 } as const
const real: Partial<Record<keyof typeof sized, PropertyDescriptor | undefined>> = {}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  for (const key of Object.keys(sized) as Array<keyof typeof sized>) {
    real[key] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)
    Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => sized[key] })
  }
})
afterEach(() => {
  cleanup()
  for (const key of Object.keys(sized) as Array<keyof typeof sized>) {
    const was = real[key]
    if (was) Object.defineProperty(HTMLElement.prototype, key, was)
    else Reflect.deleteProperty(HTMLElement.prototype, key)
  }
})

describe('a room in a canvas window', () => {
  it('is told the id that is written on the window drawn round it', () => {
    render(
      <CircuitCanvas
        panes={[
          { id: 'paint', title: 'Paint', node: <Room name="the paint room" /> },
          { id: 'log', title: 'Log', node: <Room name="the log" /> },
        ]}
      />,
    )

    expect(roomCalled('the paint room')).toEqual({
      inWindow: 'true',
      told: 'paint',
      writtenOnItsWindow: 'paint',
    })
    expect(roomCalled('the log')).toEqual({
      inWindow: 'true',
      told: 'log',
      writtenOnItsWindow: 'log',
    })
  })
})
