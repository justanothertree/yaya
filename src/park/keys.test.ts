import { describe, expect, it } from 'vitest'
import {
  frameRead,
  HITS,
  keyCameUp,
  keyName,
  KEYS,
  keyWentDown,
  letGoAt,
  noTaps,
  owedNow,
  PARK_KEYS,
  parkKey,
  type Hold,
  type KeyMeans,
} from './keys'

/**
 * The park's keyboard, asked without a park.
 *
 * ⚠️ THE EXPECTATIONS ARE THE LEGEND UNDER THE PARK, WRITTEN OUT BY HAND. "W A S D or the arrows
 * walk, F and G swing, Space jumps" is what somebody is told, so that is the list below. Reading
 * the answers back out of PARK_KEYS, HITS and KEYS would be asking the tables whether they agree
 * with themselves.
 */

const hold = (h: Hold): KeyMeans => ({ hold: h })
const cast = (n: 1 | 2 | 3): KeyMeans => ({ cast: n })

/** every key the park answered to before parkKey existed, and what it did */
const TODAY: Array<[string, KeyMeans]> = [
  ['w', hold('up')],
  ['W', hold('up')],
  ['ArrowUp', hold('up')],
  ['a', hold('left')],
  ['A', hold('left')],
  ['ArrowLeft', hold('left')],
  ['s', hold('down')],
  ['S', hold('down')],
  ['ArrowDown', hold('down')],
  ['d', hold('right')],
  ['D', hold('right')],
  ['ArrowRight', hold('right')],
  ['f', hold('quick')],
  ['F', hold('quick')],
  ['g', hold('heavy')],
  ['G', hold('heavy')],
  [' ', hold('jump')],
  ['Spacebar', hold('jump')],
  ['Shift', hold('roll')],
  ['v', hold('guard')],
  ['V', hold('guard')],
  ['c', hold('sneak')],
  ['C', hold('sneak')],
  ['e', cast(1)],
  ['E', cast(1)],
  ['1', cast(1)],
  ['q', cast(2)],
  ['Q', cast(2)],
  ['2', cast(2)],
  ['3', cast(3)],
]

describe('what a key means in the park', () => {
  it.each(TODAY)('%j is what it always was', (key, means) => {
    expect(parkKey({ key })).toEqual(means)
    expect(parkKey({ key, code: '' })).toEqual(means)
  })

  /**
   * ⚠️ THE NAME WINS OVER THE POSITION, EVERY TIME. On a French keyboard the key that types `a`
   * is where Q is on this one, and the key that types `q` is where A is. Both letters already
   * meant something here, so both go on meaning it: the position is only ever a fallback.
   */
  it.each(TODAY)('%j is not overruled by where the key happens to be', (key, means) => {
    for (const code of ['KeyQ', 'KeyA', 'KeyW', 'Space', 'Digit3', 'ShiftLeft', 'ArrowDown'])
      expect(parkKey({ key, code })).toEqual(means)
  })

  it.each([
    'x',
    'r',
    'z',
    '4',
    '0',
    'Enter',
    'Tab',
    'Escape',
    'Control',
    'Alt',
    'F5',
    'Unidentified',
    'arrowleft',
    'constructor',
    'toString',
    '__proto__',
    '12',
    '123',
  ])('%j is not one of its keys', (key) => {
    expect(parkKey({ key })).toBeNull()
    expect(parkKey({ key, code: 'KeyX' })).toBeNull()
  })

  /* ⚠️ this used to throw slot one: every string starts with the empty string. See parkKey. */
  it('a key with no name and no position is nothing, and is not a cast', () => {
    expect(parkKey({ key: '' })).toBeNull()
    expect(parkKey({ key: '', code: '' })).toBeNull()
    expect(parkKey({})).toBeNull()
    expect(parkKey({ key: null, code: null })).toBeNull()
    expect(parkKey({ key: undefined, code: undefined })).toBeNull()
  })
})

describe('a keyboard whose letters are somewhere else', () => {
  /**
   * What the legend's keys are by position, and what a keyboard that is not this one types
   * there. `z` is the French W, `ц` the Russian one, `&` and `é` and `"` are the French number
   * row without Shift, and `Unidentified` is what a browser says when it cannot name a key.
   */
  it.each<[string, string, KeyMeans]>([
    ['z', 'KeyW', hold('up')],
    ['ц', 'KeyW', hold('up')],
    ['ф', 'KeyA', hold('left')],
    ['ы', 'KeyS', hold('down')],
    ['в', 'KeyD', hold('right')],
    ['Unidentified', 'ArrowUp', hold('up')],
    ['Unidentified', 'ArrowLeft', hold('left')],
    ['Unidentified', 'ArrowDown', hold('down')],
    ['Unidentified', 'ArrowRight', hold('right')],
    ['а', 'KeyF', hold('quick')],
    ['п', 'KeyG', hold('heavy')],
    ['Unidentified', 'Space', hold('jump')],
    ['Space', 'Space', hold('jump')],
    ['Unidentified', 'ShiftLeft', hold('roll')],
    ['Unidentified', 'ShiftRight', hold('roll')],
    ['м', 'KeyV', hold('guard')],
    ['с', 'KeyC', hold('sneak')],
    ['у', 'KeyE', cast(1)],
    ['й', 'KeyQ', cast(2)],
    ['&', 'Digit1', cast(1)],
    ['é', 'Digit2', cast(2)],
    ['"', 'Digit3', cast(3)],
    ['', 'KeyW', hold('up')],
  ])('%j on %s still does it', (key, code, means) => {
    expect(parkKey({ key, code })).toEqual(means)
  })

  it('and a position the park has no use for is still nothing', () => {
    for (const code of ['KeyX', 'KeyR', 'Digit4', 'Enter', 'Tab', 'ControlLeft', 'constructor'])
      expect(parkKey({ key: 'Unidentified', code })).toBeNull()
  })
})

describe('the tables the legend is drawn from', () => {
  /**
   * ⚠️ NO KEY DOES TWO THINGS. The handler takes the first match, so a key given a second job
   * would do the first and say nothing about the second. HITS holds `f` and `F`, and KEYS holds
   * `a` and `A`, on purpose and for the same thing each, so this asks for one JOB per key and not
   * for every spelling to be different.
   */
  it('give every key exactly one job', () => {
    const jobs = new Map<string, Set<string>>()
    const give = (key: string, job: string) => {
      const k = key.toLowerCase()
      jobs.set(k, (jobs.get(k) ?? new Set()).add(job))
    }
    for (const [job, key] of Object.entries(PARK_KEYS)) give(key, job)
    for (const [key, job] of Object.entries(HITS)) give(key, job)
    for (const [key, job] of Object.entries(KEYS)) give(key, job)
    for (const n of ['1', '2', '3']) give(n, 'slot ' + n)
    for (const [key, set] of jobs) expect([...set], `the ${keyName(key)} key`).toHaveLength(1)
    /* six of its own, two swings, four arrows, four letters and three numbers */
    expect(jobs.size).toBe(19)
  })

  it('and name a key the way it is printed on one', () => {
    expect(keyName('shift')).toBe('Shift')
    expect(keyName(' ')).toBe('Space')
    expect(keyName('v')).toBe('V')
  })
})

/**
 * The park's own wiring, with nothing but a clock: a key event calls keyWentDown or keyCameUp,
 * and the loop calls frameRead after it has read the keys. `seen` is what the loop read.
 *
 * ⚠️ IT ASKS WHAT THE LOOP SAW, NOT WHAT letGoAt RETURNED. "Seen by at least one frame" is a
 * claim about frames, so the thing counted is the frames on which the key read as down.
 */
function play(
  h: Hold,
  events: Array<{ at: number; down: boolean; repeat?: boolean }>,
  frames: number[],
) {
  const t = noTaps()
  let level = false
  const seen: number[] = []
  const all = [
    ...events.map((e) => ({ ...e, frame: false })),
    ...frames.map((at) => ({ at, down: false, repeat: false, frame: true })),
    /* a key event and a frame at the same instant: the event is handled first, as it is in a
       browser, where input is dispatched before the frame's callbacks run */
  ].sort((a, b) => a.at - b.at || Number(a.frame) - Number(b.frame))
  for (const e of all) {
    if (e.frame) {
      if (level) seen.push(e.at)
      for (const go of frameRead(t, e.at)) if (go === h) level = false
    } else if (e.down) {
      keyWentDown(t, h, e.at, e.repeat)
      level = true
    } else if (keyCameUp(t, h, e.at)) level = false
  }
  return { seen, level, t }
}

/** frames a sixtieth of a second apart, the first one `phase` ms in */
const sixty = (phase: number, until = 400) => {
  const out: number[] = []
  for (let at = phase; at <= until; at += 1000 / 60) out.push(at)
  return out
}

const WALKING: Hold[] = ['left', 'right', 'up', 'down']
const REST: Hold[] = ['quick', 'heavy', 'jump', 'roll', 'guard', 'sneak']
const EVERY: Hold[] = [...WALKING, ...REST]

describe('a press shorter than a frame', () => {
  /**
   * ⚠️ THE ONE THAT DID NOTHING. Down and up a millisecond apart, wherever between two frames
   * it lands, has to be read as down by at least one of them.
   */
  it.each(EVERY)('%s is still seen by a frame', (h) => {
    for (let phase = 0.5; phase < 17; phase += 1.5) {
      const { seen, level } = play(
        h,
        [
          { at: 20, down: true },
          { at: 21, down: false },
        ],
        sixty(phase),
      )
      expect(seen.length, `frames ${phase}ms in`).toBeGreaterThanOrEqual(1)
      /* and it does come up again: a tap is not a key stuck down */
      expect(level, `frames ${phase}ms in`).toBe(false)
    }
  })

  /* one frame and no more: a guard or a creep held for longer than it was pressed is a lie */
  it.each(REST)('%s is seen by exactly one, and then let go', (h) => {
    for (let phase = 0.5; phase < 17; phase += 1.5) {
      const { seen } = play(
        h,
        [
          { at: 20, down: true },
          { at: 21, down: false },
        ],
        sixty(phase),
      )
      expect(seen, `frames ${phase}ms in`).toHaveLength(1)
    }
  })

  /**
   * ⚠️ A WALKING TAP IS A STEP, SO IT LASTS ABOUT A TENTH OF A SECOND. At sixty frames a second
   * that is five or six frames. Fewer is a twitch nobody sees; many more is a creature that keeps
   * walking after the key is up.
   */
  it.each(WALKING)('%s stays down for about a tenth of a second', (h) => {
    for (let phase = 0.5; phase < 17; phase += 1.5) {
      const { seen } = play(
        h,
        [
          { at: 20, down: true },
          { at: 21, down: false },
        ],
        sixty(phase),
      )
      const lasted = seen[seen.length - 1] - 20
      expect(lasted, `frames ${phase}ms in`).toBeGreaterThanOrEqual(90)
      expect(lasted, `frames ${phase}ms in`).toBeLessThan(90 + 1000 / 60 + 0.001)
    }
  })
})

describe('a key somebody holds', () => {
  /**
   * ⚠️ EXACTLY AS IT WAS. Before any of this a key was down from its keydown to its keyup and the
   * loop read it on every frame between the two. For a press longer than a frame, and longer
   * than TAP_MS for a walking key, that has to be the same list of frames to the millisecond.
   */
  it.each(EVERY)('%s is down for the frames between down and up, and no others', (h) => {
    for (const [down, up] of [
      [20, 140],
      [20, 333.3],
      [5.2, 250],
      [33.4, 399],
    ]) {
      for (let phase = 0.5; phase < 17; phase += 2.5) {
        const frames = sixty(phase)
        const { seen, level } = play(
          h,
          [
            { at: down, down: true },
            { at: up, down: false },
          ],
          frames,
        )
        expect(seen, `${down}→${up}, frames ${phase}ms in`).toEqual(
          frames.filter((at) => at >= down && at < up),
        )
        expect(level).toBe(false)
      }
    }
  })

  /* a held key keeps sending keydown: none of those may make the release wait */
  it.each(EVERY)('%s is let go on the keyup itself, however long it repeated', (h) => {
    const t = noTaps()
    keyWentDown(t, h, 0)
    let now = 0
    for (let i = 0; i < 40; i++) {
      now += 33
      frameRead(t, now - 20)
      frameRead(t, now - 4)
      keyWentDown(t, h, now, true)
    }
    /* up one millisecond after the last repeat, with no frame in between */
    expect(keyCameUp(t, h, now + 1)).toBe(true)
  })

  it.each(EVERY)('%s the park never saw go down is let go at once', (h) => {
    expect(letGoAt(h, undefined, 1000, 5)).toBeNull()
    expect(keyCameUp(noTaps(), h, 1000)).toBe(true)
  })
})

describe('a key pressed again before it was let go', () => {
  /**
   * ⚠️ THE STALE RELEASE MUST NOT LAND ON THE NEW PRESS. Tap, then press and HOLD inside the
   * tenth of a second the tap is owed. The key is physically down from 60ms on, and it will not
   * send another keydown, so if the first tap's release went through it would stay dead.
   */
  it.each(EVERY)('%s stays down for as long as the second press is held', (h) => {
    /* straight after the tap, before a frame can have come, and a little later than that */
    for (const again of [23, 60]) {
      for (let phase = 0.5; phase < 17; phase += 1.5) {
        const frames = sixty(phase)
        const { seen, level } = play(
          h,
          [
            { at: 20, down: true },
            { at: 21, down: false },
            { at: again, down: true },
            { at: 380, down: false },
          ],
          frames,
        )
        /* every frame from the second press until it is let go reads the key as down */
        for (const at of frames.filter((f) => f >= again && f < 380))
          expect(seen, `again at ${again}, frame at ${at.toFixed(1)}`).toContain(at)
        expect(level).toBe(false)
      }
    }
  })

  it.each(EVERY)('%s tapped twice inside one frame is still a press', (h) => {
    const { seen, level } = play(
      h,
      [
        { at: 20, down: true },
        { at: 21, down: false },
        { at: 23, down: true },
        { at: 24, down: false },
      ],
      [30, 46.7, 63.3, 80, 96.7, 113.3, 130, 146.7],
    )
    expect(seen.length).toBeGreaterThanOrEqual(1)
    expect(level).toBe(false)
  })
})

describe('when no more frames are coming', () => {
  /**
   * ⚠️ LEAVING THE PARK STOPS THE LOOP, so a release that was waiting for a frame would wait for
   * ever and the key would still be down on the way back in. owedNow hands back exactly the keys
   * that have come up, and leaves alone the ones that are still held.
   */
  it('everything that has come up is let go, and nothing that is still held', () => {
    const t = noTaps()
    keyWentDown(t, 'left', 100)
    expect(keyCameUp(t, 'left', 101)).toBe(false)
    keyWentDown(t, 'jump', 100)
    expect(keyCameUp(t, 'jump', 101)).toBe(false)
    keyWentDown(t, 'up', 100)
    expect(owedNow(t).sort()).toEqual(['jump', 'left'])
    /* and they are not handed back a second time by a frame that comes after all */
    expect(frameRead(t, 5000)).toEqual([])
    expect(owedNow(t)).toEqual([])
  })
})
