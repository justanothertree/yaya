/**
 * A 2D canvas for the export's tests, which happy-dom does not have (`getContext('2d')` is null).
 * Test-only: nothing in the app imports it.
 *
 * ⚠️ IT KEEPS REAL PIXELS AND DRAWS PLAINLY: a fill of the whole canvas, each stroked segment as a
 * one-pixel line in its colour, an image put or drawn whole. It is not Canvas 2D — no
 * anti-aliasing, no line width, no caps — and does not need to be: what the export's tests ask is
 * where frames went and what an encoder made of them, and for that a frame only has to be a
 * picture that differs where the morph moved and agrees where it did not. What the morph LOOKS
 * like in a file is a browser's question, and is asked in one.
 */

type Rgb = [number, number, number]

/** '#05050d' or 'rgb(140 217 255)' — the two ways the morph's painters spell a colour */
function parse(colour: string): Rgb {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour)
  if (hex) return [1, 2, 3].map((i) => parseInt(hex[i], 16)) as Rgb
  const rgb = /^rgb\((\d+)[ ,]+(\d+)[ ,]+(\d+)\)$/.exec(colour)
  if (rgb) return [1, 2, 3].map((i) => Number(rgb[i])) as Rgb
  throw new Error(`a colour the test canvas cannot read: ${colour}`)
}

export type TestCanvas = HTMLCanvasElement & {
  /** what toBlob was asked to encode as, each time */
  encoded: string[]
}

export function testCanvas(width: number, height: number): TestCanvas {
  const px = new Uint8ClampedArray(width * height * 4)
  const plot = (x: number, y: number, c: Rgb) => {
    const i = Math.round(x)
    const j = Math.round(y)
    if (i < 0 || j < 0 || i >= width || j >= height) return
    const o = (j * width + i) * 4
    px[o] = c[0]
    px[o + 1] = c[1]
    px[o + 2] = c[2]
    px[o + 3] = 255
  }
  let path: [number, number][][] = []
  const ctx = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) {
      const c = parse(ctx.fillStyle)
      for (let j = Math.max(0, y); j < Math.min(height, y + h); j++)
        for (let i = Math.max(0, x); i < Math.min(width, x + w); i++) plot(i, j, c)
    },
    beginPath() {
      path = []
    },
    moveTo(x: number, y: number) {
      path.push([[x, y]])
    },
    lineTo(x: number, y: number) {
      path.at(-1)?.push([x, y])
    },
    /* a segment at half ink or more is drawn, fainter is not: enough for a fade to show */
    stroke() {
      if (ctx.globalAlpha < 0.5) return
      const c = parse(ctx.strokeStyle)
      for (const run of path)
        for (let k = 1; k < run.length; k++) {
          const [x0, y0] = run[k - 1]
          const [x1, y1] = run[k]
          const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
          for (let s = 0; s <= steps; s++)
            plot(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, c)
        }
    },
    createImageData: (w: number, h: number) =>
      ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) as ImageData,
    putImageData(img: ImageData, x: number, y: number) {
      for (let j = 0; j < img.height; j++)
        for (let i = 0; i < img.width; i++) {
          const o = (j * img.width + i) * 4
          plot(x + i, y + j, [img.data[o], img.data[o + 1], img.data[o + 2]])
        }
    },
    getImageData(x: number, y: number, w: number, h: number) {
      const out = new Uint8ClampedArray(w * h * 4)
      for (let j = 0; j < h; j++)
        out.set(px.subarray(((y + j) * width + x) * 4, ((y + j) * width + x + w) * 4), j * w * 4)
      return { width: w, height: h, data: out } as ImageData
    },
    drawImage(from: TestCanvas, x: number, y: number) {
      const f = from.getContext('2d') as unknown as typeof ctx
      ctx.putImageData(f.getImageData(0, 0, from.width, from.height), x, y)
    },
  }
  const canvas = {
    width,
    height,
    encoded: [] as string[],
    getContext: (kind: string) => (kind === '2d' ? ctx : null),
    /* ⚠️ NOT A PNG: the raw pixels under the type asked for. The encoding is the browser's, and
       the export's real files are opened in one (Chromium, through the page) */
    toBlob(done: (b: Blob | null) => void, type = 'image/png') {
      canvas.encoded.push(type)
      setTimeout(() => done(new Blob([px.slice()], { type })), 0)
    },
  }
  return canvas as unknown as TestCanvas
}

/** the pixels of a test canvas, for a test to look at */
export const pixelsOf = (c: HTMLCanvasElement) =>
  (c.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, c.width, c.height).data
