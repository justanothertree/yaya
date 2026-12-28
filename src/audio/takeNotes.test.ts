import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/**
 * What a recorded pass holds, over the real looper: the notes that were heard, for as long as they
 * were heard. Only the clock and the synth are stood in.
 */

const ctx = vi.hoisted(() => {
  const param = { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }
  /* only the count-in's clicks are made here, and nobody listens to them */
  const node = () => ({
    frequency: param,
    gain: param,
    connect: (to: unknown) => to,
    disconnect() {},
    start() {},
    stop() {},
  })
  return {
    currentTime: 10,
    state: 'running',
    sampleRate: 48000,
    destination: {},
    createOscillator: node,
    createGain: node,
  }
})
vi.mock('./context', () => ({ sharedCtx: () => ctx, resumeAudio: () => {} }))
vi.mock('./synth', async (real) => ({
  ...(await real<typeof import('./synth')>()),
  wakeSynth: () => {},
  noteOn: () => {},
  noteOff: () => {},
}))

let loop: typeof import('./looper')
let toNotes: typeof import('./noteEdit').toNotes
const pass = async (seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 100); i++) {
    ctx.currentTime += 0.01
    await vi.advanceTimersByTimeAsync(10)
  }
}
/** arm, wait out the count-in, play, and run to the end of the pass */
async function record(play: () => Promise<void>) {
  loop.armRecord()
  while (!loop.loopState().recording) await pass(0.01)
  await play()
  while (loop.loopState().recording) await pass(0.05)
  const l = loop.loopState().layers.at(-1)
  return l ? toNotes(l.events, l.len) : []
}

beforeEach(async () => {
  vi.useFakeTimers()
  ctx.currentTime = 10
  vi.stubGlobal('window', { setTimeout, clearTimeout, setInterval, clearInterval })
  vi.resetModules()
  loop = await import('./looper')
  toNotes = (await import('./noteEdit')).toNotes
  loop.setMetronome(false)
  loop.setQuantize(0)
  loop.setBpm(120)
  loop.setBars(1)
})
afterEach(() => {
  loop.stopLoop()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('a rolled chord let go of early keeps the notes that sounded, and only those', async () => {
  /* a slow roll: the notes are due 0, 75, 150 and 225ms after the press, and the key is up at 140 */
  const notes = await record(async () => {
    await pass(0.5)
    const now = ctx.currentTime
    ;[60, 64, 67, 72].forEach((m, i) => loop.capture(m, true, 'pad', now + i * 0.075))
    await pass(0.14)
    for (const m of [60, 64, 67, 72]) loop.capture(m, false, 'pad')
  })
  expect(notes.map((n) => n.midi)).toEqual([60, 64])
  /* the first for the moment it was held, not to the end of the bar */
  expect(notes[0].dur).toBeGreaterThan(0.12)
  expect(notes[0].dur).toBeLessThan(0.17)
  expect(notes[1].dur).toBeLessThan(0.1)
})

it('the same roll held through keeps every note', async () => {
  const notes = await record(async () => {
    await pass(0.5)
    const now = ctx.currentTime
    ;[60, 64, 67, 72].forEach((m, i) => loop.capture(m, true, 'pad', now + i * 0.075))
    await pass(0.5)
    for (const m of [60, 64, 67, 72]) loop.capture(m, false, 'pad')
  })
  expect(notes.map((n) => n.midi)).toEqual([60, 64, 67, 72])
})

it('a tap that ends before its turn does not take an earlier one with it', async () => {
  const notes = await record(async () => {
    await pass(0.3)
    loop.capture(67, true, 'pad')
    await pass(0.3)
    loop.capture(67, false, 'pad')
    await pass(0.2)
    /* the same note again as the third of a roll, let go of before it is due */
    loop.capture(67, true, 'pad', ctx.currentTime + 0.15)
    await pass(0.05)
    loop.capture(67, false, 'pad')
  })
  expect(notes).toHaveLength(1)
  expect(notes[0].dur).toBeCloseTo(0.3, 1)
})
