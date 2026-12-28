// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SongExport } from './songExport'

/** The addresses an export hands out, and that every one of them is let go. */

const run = vi.hoisted(() => ({
  finish: (() => {}) as (v: unknown) => void,
  signal: null as AbortSignal | null,
}))
vi.mock('./songExport', () => ({
  exportSong: (_say: unknown, signal: AbortSignal) => {
    run.signal = signal
    return new Promise((r) => {
      run.finish = r
      signal.addEventListener('abort', () => r(null))
    })
  },
}))

const { ExportSong } = await import('./ExportSong')
const { loopState } = await import('../audio/looper')

const held = new Set<string>()
const real = { make: URL.createObjectURL, drop: URL.revokeObjectURL }
let made = 0
beforeEach(() => {
  held.clear()
  made = 0
  URL.createObjectURL = () => {
    const u = `blob:${++made}`
    held.add(u)
    return u
  }
  URL.revokeObjectURL = (u) => void held.delete(u)
})
afterEach(() => {
  cleanup()
  URL.createObjectURL = real.make
  URL.revokeObjectURL = real.drop
})

const song = { ...loopState(), layers: [{ id: 'a' }] } as unknown as ReturnType<typeof loopState>
const busy = vi.fn()
const page = () => (
  <StrictMode>
    <ExportSong loop={song} busy={false} setBusy={busy} member={false} />
  </StrictMode>
)
const file = (): SongExport => ({
  wav: new Blob(['wav']),
  small: { blob: new Blob(['small']), ext: 'webm' },
  stats: { seconds: 2, peakDb: -1 } as SongExport['stats'],
})
const start = () => fireEvent.click(screen.getByRole('button', { name: /Export song/ }))
const end = (v: SongExport | null) => act(async () => run.finish(v))
const links = () => [...document.querySelectorAll('a[download]')].map((a) => a.getAttribute('href'))

it('its links work while they are on screen, and are let go for the next export and on leaving', async () => {
  const { unmount } = render(page())
  start()
  await end(file())
  expect(links()).toHaveLength(2)
  expect(links().every((u) => held.has(u!))).toBe(true)
  const first = links()

  start()
  expect(first.some((u) => held.has(u!))).toBe(false)
  await end(file())
  expect(links().every((u) => held.has(u!))).toBe(true)

  unmount()
  /* StrictMode draws twice, so one unseen pair may be made: none of what was shown is kept */
  expect(first.some((u) => held.has(u!))).toBe(false)
})

it('a stopped export makes no file and gives the buttons back', async () => {
  render(page())
  start()
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Stop' })))
  expect(run.signal!.aborted).toBe(true)
  expect(made).toBe(0)
  expect(links()).toEqual([])
  expect(busy).toHaveBeenLastCalledWith(false)
  expect(screen.getByRole('button', { name: /Export song/ })).toBeTruthy()
})

it('leaving in the middle of one stops it and keeps nothing', async () => {
  const { unmount } = render(page())
  start()
  unmount()
  expect(run.signal!.aborted).toBe(true)
  await end(file())
  expect(held.size).toBe(0)
})
