// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onSheet, type Sheet } from './sheet'

/**
 * A sheet is painted again when what it shows has changed, and not on every beat of a drag.
 *
 * ⚠️ COUNTED, because the picture is right either way. Painting it every time shows the same thing
 * and costs nine drawings a frame.
 */
const ctx = { setTransform: vi.fn() }
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
})
afterEach(() => vi.restoreAllMocks())

const page = [{ t: 'brush' }]
const size = { w: 300, h: 200, dpr: 2 }

describe('onSheet', () => {
  it('paints once for a hundred asks about the same thing', () => {
    const paint = vi.fn()
    let sheet: Sheet | null = null
    for (let i = 0; i < 100; i++) sheet = onSheet(sheet, { ...size }, [page, 2, NaN], paint)
    expect(paint).toHaveBeenCalledTimes(1)
    /* as sharp as the screen it goes on */
    expect([sheet!.canvas.width, sheet!.canvas.height]).toEqual([600, 400])
    expect(ctx.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
  })

  it('paints again for a new page, a different frame, or one thing more to know about', () => {
    const paint = vi.fn()
    let sheet = onSheet(null, size, [page, 2], paint)
    const first = sheet.canvas
    sheet = onSheet(sheet, size, [[...page], 2], paint)
    expect(paint).toHaveBeenCalledTimes(2)
    sheet = onSheet(sheet, size, [sheet.of[3], 3], paint)
    expect(paint).toHaveBeenCalledTimes(3)
    sheet = onSheet(sheet, size, [sheet.of[3], 3, true], paint)
    expect(paint).toHaveBeenCalledTimes(4)
    /* and one thing fewer, which is the same list as far as it goes */
    sheet = onSheet(sheet, size, [sheet.of[3], 3], paint)
    expect(paint).toHaveBeenCalledTimes(5)
    expect(sheet.canvas).toBe(first)
  })

  it('paints again after a resize, since a canvas given a new size is empty', () => {
    const paint = vi.fn()
    let sheet = onSheet(null, size, [page], paint)
    sheet = onSheet(sheet, { ...size, w: 301 }, [page], paint)
    expect([paint.mock.calls.length, sheet.canvas.width]).toEqual([2, 602])
    sheet = onSheet(sheet, { ...size, w: 301, h: 210 }, [page], paint)
    expect([paint.mock.calls.length, sheet.canvas.height]).toEqual([3, 420])
    /* dragged to a screen with half the pixels */
    sheet = onSheet(sheet, { w: 301, h: 210, dpr: 1 }, [page], paint)
    expect([paint.mock.calls.length, sheet.canvas.width]).toEqual([4, 301])
  })
})
