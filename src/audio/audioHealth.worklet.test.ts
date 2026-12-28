import { expect, it, vi } from 'vitest'
import { WORKLET } from './audioHealth'

/**
 * The health meter's processor, run as the browser would. What it answers from process() is the
 * whole question: true keeps it running for the life of the page, node or no node.
 */

type Port = { onmessage: (e: { data: unknown }) => void; postMessage: ReturnType<typeof vi.fn> }
type Processor = { port: Port; process: () => boolean }

function make(): Processor {
  class AudioWorkletProcessor {
    port = { onmessage: () => {}, postMessage: vi.fn() }
  }
  let made: (new () => Processor) | null = null
  const register = (_name: string, p: new () => Processor) => void (made = p)
  new Function('AudioWorkletProcessor', 'registerProcessor', 'currentTime', 'sampleRate', WORKLET)(
    AudioWorkletProcessor,
    register,
    0,
    48000,
  )
  return new made!()
}

it('counts while it is wanted, and ends when it is told to', () => {
  const p = make()
  expect([p.process(), p.process()]).toEqual([true, true])
  /* the strip asking for a reading, which it does once a second, must not end it */
  p.port.onmessage({ data: 0 })
  expect(p.port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ n: 2 }))
  expect(p.process()).toBe(true)
  p.port.onmessage({ data: 'stop' })
  expect(p.process()).toBe(false)
})
