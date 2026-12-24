// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Kept, Used } from './cloud'

/**
 * The usage line under the gallery, when the server could not count.
 *
 * ⚠️ `used` IS NULL ONLY WHEN THE COUNT FAILED: the deployed function has answered it since
 * 23 Oct. The line drew that null as "0 KB of 50.0 MB", an empty account, while the
 * ceiling went on refusing at the real figure. The function's handler test pins the JSON; this
 * pins what the room DRAWS from it, which is the half a person sees.
 */
const PIC: Kept = {
  id: 'p1',
  w: 10,
  h: 10,
  alt: null,
  bytes: 4_000_000,
  created_at: '2026-12-01T09:00:00Z',
  url: 'https://stand-in/p1',
  thumbUrl: 'https://stand-in/p1-t',
}
let answer: { pictures: Kept[]; used: Used | null } = { pictures: [PIC], used: null }
vi.mock('./cloud', async (real) => ({
  ...(await real<typeof import('./cloud')>()),
  myPictures: async () => answer,
}))
vi.mock('./AddPicture', () => ({ AddPicture: () => null }))

const { Pictures } = await import('./Pictures')
afterEach(cleanup)

describe('the usage line', () => {
  it('says it could not count, and draws no figure, when the count failed', async () => {
    answer = { pictures: [PIC], used: null }
    render(<Pictures authed />)
    expect(await screen.findByText(/Couldn’t count the space these use just now/)).toBeTruthy()
    expect(document.querySelector('.pics-used')!.textContent).not.toMatch(/KB|MB/)
  })

  it('draws the server’s figure against the ceiling when it was counted', async () => {
    answer = { pictures: [PIC], used: { count: 5, ready: 4, bytes: 5_000_000 } }
    render(<Pictures authed />)
    const line = await screen.findByText(/of 500/)
    expect(line.textContent).toMatch(/^5 of 500 · .+ of 50\.0 MB/)
    expect(line.textContent).toContain('1 half-finished upload is')
  })
})
