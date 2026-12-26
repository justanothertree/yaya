import type { Drawing } from '../strokes'

/**
 * One picture with nothing in it at its default, for every trip a drawing makes: the gallery, the
 * account, a draft, a friend joining, a backup, a shot file.
 *
 * ⚠️ `Required<Drawing>`, SO A NEW FIELD HAS TO BE FILLED IN HERE BEFORE ANYTHING COMPILES. A round
 * trip is only worth the fields its fixture fills; four fields were once lost on the way to the
 * Minions room because the picture used to test it had none of them.
 *
 * ⚠️ LAYER 1 IS A GUIDE IN THE MIDDLE OF THE STACK, not on top of it, so that a reader which closed
 * the gap up would hand layer 2's part to layer 1 and be seen doing it. Frame 0 and frame 2 are
 * held, frame 1 is not, and frame 3 is a pose, so no two frames say the same thing.
 *
 * ⚠️ AND THE SKETCH RUNS ON PAST THE PICTURE. Frame 5 has only guide ink on it and is held for
 * four: a frame of your own, which is not a frame of the animation anybody else is given.
 */
export const WALK: Required<Drawing> = {
  v: 1,
  name: 'walk',
  ratio: 0.75,
  bg: '#203040',
  layers: ['body', '', 'arm', '', 'sword'],
  fps: 12,
  hits: { arm: 'slam' },
  acts: { '2': 'wing', '4': 'hit' },
  poses: { '3': 'down' },
  spells: { '4': 'bolt' },
  holds: { '0': 3, '2': 2, '5': 4 },
  guide: {
    layers: [1, 3],
    names: ['sketch', 'horizon'],
    strokes: [
      {
        t: 'pencil',
        c: '#00ffcc',
        a: 0.4,
        w: 0.004,
        k: 0,
        e: 0,
        l: 1,
        f: 1,
        p: [0.2, 0.2, 0.3, 0.7],
      },
      {
        t: 'text',
        c: '#00ffcc',
        a: 0.6,
        w: 0.011,
        k: 2,
        e: 1,
        l: 3,
        x: 'secret plan',
        p: [0.1, 0.9, 0.9, 0.9],
      },
      {
        t: 'marker',
        c: '#00ffcc',
        a: 0.5,
        w: 0.02,
        k: 0,
        e: 0,
        l: 3,
        f: 5,
        p: [0.3, 0.3, 0.8, 0.4],
      },
    ],
  },
  strokes: [
    { t: 'fill', c: '#c0ffee', a: 0.9, w: 0.02, k: 0, e: 0, l: 0, p: [0.5, 0.05] },
    { t: 'brush', c: '#ff6600', a: 0.7, w: 0.03, k: 4, e: 2, l: 2, f: 0, p: [0.1, 0.1, 0.2, 0.25] },
    { t: 'nib', c: 'rainbow', a: 0.8, w: 0.012, k: 0, e: 3, l: 2, f: 1, p: [0.3, 0.1, 0.4, 0.2] },
    { t: 'eraser', c: 'none', a: 1, w: 0.05, k: 0, e: 0, l: 4, f: 2, p: [0.6, 0.6, 0.7, 0.7] },
    {
      t: 'text',
      c: '#aa1111',
      a: 0.95,
      w: 0.02,
      k: 0,
      e: 0,
      l: 4,
      f: 3,
      x: 'ouch',
      p: [0.4, 0.8, 0.6, 0.8],
    },
    {
      t: 'line',
      c: '#ffffff',
      a: 0.5,
      w: 0.04,
      k: 6,
      e: 0,
      l: 0,
      f: 2,
      p: [0.05, 0.95, 0.95, 0.95],
    },
  ],
}

/** The same picture with its guide layers out of it, as anybody else is given it. */
export const SHARED: Drawing = { ...WALK, guide: undefined, holds: { '0': 3, '2': 2 } }
