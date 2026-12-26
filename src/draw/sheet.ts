/**
 * A canvas that lies over or under the page in the paint room, and what it is a picture of.
 *
 * ⚠️ PAINTED AGAIN ONLY WHEN WHAT IT SHOWS HAS CHANGED. The room repaints its page on every move of
 * an eraser and every move of a handle, sixty times a second. Up to eight ghosts are up to eight more
 * drawings, so painting them on the same beat made rubbing something out with the onion skin on cost
 * nine pictures a frame. The list says what it was painted from, and the same list means the same
 * picture.
 *
 * ⚠️ THE SIZE IS PART OF THAT LIST. Giving a canvas a new width empties it, so a sheet that kept its
 * old answer through a resize would be blank until something else changed.
 */
export type Sheet = { canvas: HTMLCanvasElement; of: readonly unknown[] }

export function onSheet(
  sheet: Sheet | null,
  size: { w: number; h: number; dpr: number },
  of: readonly unknown[],
  paint: (ctx: CanvasRenderingContext2D) => void,
): Sheet {
  const all = [size.w, size.h, size.dpr, ...of]
  if (sheet && sheet.of.length === all.length && all.every((v, i) => Object.is(v, sheet.of[i])))
    return sheet
  const canvas = sheet?.canvas ?? document.createElement('canvas')
  const width = Math.round(size.w * size.dpr)
  const height = Math.round(size.h * size.dpr)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0)
    paint(ctx)
  }
  return { canvas, of: all }
}
