// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Stroke } from './strokes'
import { SHARED, WALK } from './__fixtures__/walk'

/**
 * The download panel, for the one of its four files that is not a picture.
 */
const saved: Array<{ file: Blob; name: string }> = []
vi.mock('./export', async (load) => ({
  ...(await load<typeof import('./export')>()),
  save: (file: Blob, name: string) => void saved.push({ file, name }),
}))
const { SaveArt } = await import('./SaveArt')
const { readShotFile } = await import('./shot')

beforeEach(() => void (saved.length = 0))
afterEach(cleanup)

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement

describe('Shot file', () => {
  it('saves a file the room can open again, with every field in it and no guide layer', async () => {
    render(<SaveArt art={WALK} onClose={() => {}} />)
    fireEvent.click(button('Shot file'))
    fireEvent.click(button('⤓ Save the file'))
    /* its name and the day, as the pictures are */
    expect(saved.map((s) => s.name)).toEqual([expect.stringMatching(/^walk-\d{8}\.json$/)])
    expect(await readShotFile(saved[0].file)).toEqual(SHARED)
    expect(await saved[0].file.text()).not.toContain('00ffcc')

    const done = document.querySelector('.paint-save-made')!
    expect(done.textContent).toContain(`Saved ${saved[0].name} · `)
    /* the other three show what they made; there is no picture of this one, only a broken one */
    expect(done.querySelector('img')).toBeNull()
  })

  it('has no size and no speed, and gives them back to the kinds that do', () => {
    render(<SaveArt art={WALK} onClose={() => {}} />)
    const has = () => [
      document.querySelectorAll('.paint-save-sizes button').length > 0,
      screen.queryByRole('slider') !== null,
    ]
    fireEvent.click(button('🎞 Animation'))
    expect(has()).toEqual([true, true])
    fireEvent.click(button('Shot file'))
    expect(button('Shot file').getAttribute('aria-pressed')).toBe('true')
    expect(has()).toEqual([false, false])
    /* a flat picture has no animation and can still be a shot, so the choice stays where it was */
    expect(document.querySelector('.paint-save-what')?.textContent).not.toMatch(/GIF|PNG/)
  })

  it('says why in words when the drawing is too big for one, and saves nothing', () => {
    const long: Stroke = {
      t: 'brush',
      c: '#123456',
      a: 0.5,
      w: 0.01,
      p: Array.from({ length: 200 }, (_, i) => ((i * 7919) % 1000) / 1000),
    }
    render(
      <SaveArt
        art={{ ...WALK, strokes: Array.from({ length: 900 }, () => long) }}
        onClose={() => {}}
      />,
    )
    fireEvent.click(button('Shot file'))
    fireEvent.click(button('⤓ Save the file'))
    expect(saved).toEqual([])
    expect(screen.getByRole('status').textContent).toBe('This drawing is too big for a shot file.')
    /* it was about the shot, so it goes with the choice */
    fireEvent.click(screen.getByRole('button', { name: /Picture/ }))
    expect(screen.queryByRole('status')).toBeNull()
  })
})
