// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

/** what the synth was asked for: the sound a note makes as it is drawn */
const asked = vi.hoisted(() => [] as { instrument: string; part: object }[])
vi.mock('../audio/synth', async (real) => ({
  ...(await real<typeof import('../audio/synth')>()),
  noteOn: (_id: string, instrument: string, _midi: number, _when: unknown, part: object) =>
    asked.push({ instrument, part }),
  noteOff: () => {},
}))

const { PianoRoll } = await import('./PianoRoll')
const { loadSong, loopState, setLayerGain } = await import('../audio/looper')

afterEach(cleanup)

it('a note is heard as its part plays it: its sound, its effects and its volume', () => {
  const fx = { echo: 0.4, echoTime: 0.31, space: 0.6, vibrato: 0.2, glide: 0.1, tone: 0.3 }
  loadSong(120, 2, [
    { id: 'p1', instrument: 'organ', events: [], muted: false, fx, len: 4, gain: 0.3 },
  ])
  const roll = () => {
    const layer = loopState().layers[0]
    return (
      <PianoRoll
        layer={layer}
        bpm={120}
        quantize={0}
        held={[]}
        position={0}
        loopLen={4}
        onClose={() => {}}
        inPanel
      />
    )
  }
  const { rerender } = render(roll())
  const draw = () => {
    fireEvent.pointerDown(document.querySelector('.roll-grid')!, { pointerId: 1, button: 0 })
    return asked[asked.length - 1]
  }
  expect(draw()).toEqual({ instrument: 'organ', part: { key: 'Lp1', fx, gain: 0.3 } })
  /* and at the volume it has now, not the one it had when the notes were opened */
  act(() => setLayerGain('p1', 0.8))
  rerender(roll())
  expect(draw().part).toMatchObject({ gain: 0.8 })
})
