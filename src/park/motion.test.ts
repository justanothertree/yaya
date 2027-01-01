import { describe, expect, it } from 'vitest'
import {
  aloft,
  ASPECT,
  DODGE,
  driven,
  HOP,
  overHead,
  PARK_TALL,
  restingStriker,
  stepAir,
  stepDodge,
  type Striker,
} from './strike'
import { PARK, restingWalker, type Spot } from './walk'
import { POUNCE, shaped, type Attack } from '../pets/attack'
import {
  canSee,
  carried,
  clearOf,
  doorAt,
  inWall,
  slideAround,
  SOLID,
  wallOf,
  type Wall,
} from './solid'
import { blankZone, brushZone, ZONE, zoneWalls } from './zone'

/**
 * Jumping, dodging and bumping into things.
 *
 * ⚠️ THE PARK'S ANIMATION FRAME DOES NOT FIRE IN THE BROWSER PANE, which is the reason every
 * one of these functions is pure and the reason none of them was ever checked. A jump arc, a
 * dodge's reach and the shape of a wall are all answerable with arithmetic; for a long time
 * the only way anybody asked was by playing.
 */

const standing = (over: Partial<Striker> = {}): Striker => ({
  ...restingStriker(restingWalker(0.5, 0.5)),
  ...over,
})

/** run a jump to its landing and report what it did, at whatever frame length */
const jump = (dt: number, hold = false, s = standing()) => {
  let now = { ...s }
  let peak = 0
  let time = 0
  let air = stepAir(now, true, dt, hold, 0)
  now = air.s
  for (let i = 0; i < 5000; i++) {
    air = stepAir(now, false, dt, hold, 0)
    now = air.s
    time += dt
    peak = Math.max(peak, now.up)
    if (air.landed) break
  }
  return { peak, time, s: now }
}

describe('a landing is noticed however the arc lands', () => {
  /**
   * ⚠️ THE ONE THE TESTS FOUND. A jump lasts exactly HOP.time, so at 60, 120 or 240
   * frames a second the arc reaches the floor precisely on a frame boundary — and aloft()
   * stopped calling it airborne a hair BEFORE stepAir's own landing branch could report it.
   * It sat at up=0 with vz=-4.96 forever, `landed` never fired, and `dive` was never cleared,
   * which is what stops a second dive.
   */
  it.each([1 / 60, 1 / 120, 1 / 240, 1 / 90, 0.017])('at dt %s', (dt) => {
    const flight = jump(dt)
    expect(flight.time).toBeLessThan(HOP.time + 0.1)
    expect(flight.s.vz).toBe(0)
    expect(flight.s.dive).toBe(false)
    expect(aloft(flight.s)).toBe(false)
  })

  /**
   * ⚠️ THIS ONE IS THE ORDINARY PATH, AND IT SAYS SO. Two earlier versions of it
   * claimed to cover the boundary case and did not: the first jumped, and the jump path clears
   * `dive` on its own; the second fell from a height that lands through the normal branch. The
   * boundary is covered by the parameterised test above, which reds at exactly 1/60, 1/120 and
   * 1/240 without the fix. What is left here is worth keeping on its own — a dive has to clear
   * when you arrive, or diveNow refuses the next one forever — so it stays, honestly labelled.
   */
  it('and a dive clears when you land, so the next one is allowed', () => {
    const dt = 1 / 120
    let s = standing({ dive: true, vz: -HOP.drop, up: 0.62 })
    for (let i = 0; i < 2000; i++) {
      const air = stepAir(s, false, dt, false, 0)
      s = air.s
      if (air.landed) break
    }
    expect(s.dive, 'a dive flag left set refuses the next dive').toBe(false)
    expect(s.vz).toBe(0)
    expect(aloft(s)).toBe(false)
  })
})

describe('a jump is the same jump however fast the machine draws', () => {
  /**
   * ⚠️ THIS IS WHY stepAir USES THE CLOSED FORM RATHER THAN EULER. `up += vz * t` after
   * updating vz undershoots the top of the arc by an amount that depends on the frame length —
   * 0.610 against 0.620 at 240 a second, worse at 60 — which would make how high you jump
   * depend on the machine. And `clear` is a HEIGHT, so that is the difference between a swing
   * passing under you and not.
   */
  it('so its peak is HOP.up at 60, at 144 and at 240 a second', () => {
    const slow = jump(1 / 60).peak
    const mid = jump(1 / 144).peak
    const fast = jump(1 / 240).peak
    for (const [name, got] of [
      ['60', slow],
      ['144', mid],
      ['240', fast],
    ] as const) {
      expect(Math.abs(got - HOP.up), `peak at ${name}fps: ${got}`).toBeLessThan(0.01)
    }
    expect(Math.abs(slow - fast)).toBeLessThan(0.005)
  })

  it('and it takes about as long as HOP.time says', () => {
    expect(Math.abs(jump(1 / 120).time - HOP.time)).toBeLessThan(0.05)
  })

  it('and it spends most of that above the height that clears a low swing', () => {
    const dt = 1 / 240
    let now = stepAir(standing(), true, dt, false, 0).s
    let clear = 0
    for (let i = 0; i < 5000; i++) {
      const air = stepAir(now, false, dt, false, 0)
      now = air.s
      if (now.up >= HOP.clear) clear += dt
      if (air.landed) break
    }
    expect(clear).toBeGreaterThan(0.3)
    expect(clear).toBeLessThan(HOP.time)
  })

  it('and a better jumper goes higher, by the trait and not by its square', () => {
    /* traitsOf means "26% higher", so the launch speed goes up by the ROOT of the trait —
       the note on LEAP. A trait applied straight would give 1.59x here. */
    const plain = jump(1 / 240).peak
    const springy = jump(1 / 240, false, standing({ jump: 1.26 })).peak
    expect(springy / plain).toBeCloseTo(1.26, 1)
  })
})

describe('you cannot jump out of', () => {
  it.each([
    ['a swing', { swing: 0.3 }],
    ['a stun', { stun: 0.3 }],
    ['a hold', { hold: 0.3 }],
    ['a dodge', { dodge: 0.2 }],
    ['a stance', { braced: true }],
  ])('%s', (_what, over) => {
    const air = stepAir(standing(over as Partial<Striker>), true, 1 / 60, false, 0)
    expect(air.went).toBe(false)
    expect(aloft(air.s)).toBe(false)
  })

  /**
   * ⚠️ AND THE FLOOR AFTER LANDING IS SHORT ENOUGH NOT TO BE FELT. It was half a second —
   * as long as the whole jump — which is one jump a second and a refusal every time you
   * pressed again on landing. A jump is an EDGE, so holding the key has never repeated; what
   * is left for this to do is stop the landing frame producing a second jump.
   */
  /**
   * ⚠️ WAITED OUT IN REAL FRAMES, because both stepAir and stepDodge clamp dt to 0.05.
   * The first version of this handed them `HOP.rest + 0.01` in one step to fast-forward the
   * cooldown, which arrives as 0.05 and does almost nothing — a test that would have called a
   * broken cooldown broken and a working one broken too.
   */
  it('and the rest after landing is a couple of frames, not half a second', () => {
    expect(HOP.rest).toBeLessThan(0.15)
    const landed = jump(1 / 240).s
    expect(landed.hopRest).toBeGreaterThan(0)
    /* still held one frame after touching down */
    expect(stepAir(landed, true, 1 / 240, false, 0).went).toBe(false)
    /* and free again a hair after HOP.rest, counted out at a real frame length */
    let s = landed
    for (let t = 0; t < HOP.rest + 0.02; t += 1 / 240) s = stepAir(s, false, 1 / 240, false, 0).s
    expect(stepAir(s, true, 1 / 240, false, 0).went).toBe(true)
  })
})

describe('what a jump answers', () => {
  const swing = (lift: number): Attack => ({
    name: 'x',
    from: 'body',
    span: 0.5,
    live: [0.2, 0.3],
    reach: 1,
    rise: 0,
    bite: 1,
    shove: 0,
    lift,
    rest: 0,
  })

  it('a low swing passes underneath once you are clear of the floor', () => {
    const up = standing({ up: HOP.clear })
    expect(overHead(up, swing(HOP.under))).toBe(true)
  })

  it('and one drawn higher than that does not', () => {
    const up = standing({ up: HOP.clear })
    expect(overHead(up, swing(HOP.under + 0.2))).toBe(false)
  })

  it('and standing on the floor answers nothing', () => {
    expect(overHead(standing(), swing(HOP.under))).toBe(false)
  })
})

describe('a dodge', () => {
  const roll = (aim = { x: 1, y: 0 }) => {
    let s = stepDodge(standing(), true, aim, 1 / 240).s
    for (let i = 0; i < 2000 && s.dodge > 0; i++) s = stepDodge(s, false, aim, 1 / 240).s
    return s
  }

  it('covers DODGE.reach creatures, and it is 1.3 not 8', () => {
    /* the bug this replaced: pet-heights used as screen-heights put the roll 5.5x too far,
       a dodge that crossed most of the field. Measured back through the world's own shape. */
    const s = roll()
    const wentPet = ((s.x - 0.5) * 3 * 1.6) / PARK_TALL
    expect(wentPet).toBeCloseTo(DODGE.reach, 1)
    expect(wentPet).toBeLessThan(2)
  })

  it('and goes where it is aimed, not where you are facing', () => {
    expect(roll({ x: -1, y: 0 }).x).toBeLessThan(0.5)
    expect(roll({ x: 0, y: 1 }).y).toBeGreaterThan(0.5)
  })

  it('and most of the ground goes early, so it snaps out and settles', () => {
    const dt = 1 / 240
    let s = stepDodge(standing(), true, { x: 1, y: 0 }, dt).s
    const start = s.dodge
    let half = 0
    for (let i = 0; i < 2000 && s.dodge > 0; i++) {
      s = stepDodge(s, false, { x: 1, y: 0 }, dt).s
      if (half === 0 && s.dodge <= start / 2) half = s.x - 0.5
    }
    expect(half / (s.x - 0.5)).toBeGreaterThan(0.6)
  })

  /* ⚠️ a dodge that cancelled a recovery would make every attack safe, which is the one thing
     the whole fight is built on not being */
  it('and cannot be used to cancel a swing, a stun or a hold', () => {
    for (const over of [{ swing: 0.3 }, { stun: 0.3 }, { hold: 0.3 }]) {
      expect(stepDodge(standing(over), true, { x: 1, y: 0 }, 1 / 60).went).toBe(false)
    }
  })

  it('and has to be paid for before the next one', () => {
    const spent = roll()
    const aim = { x: 1, y: 0 }
    expect(spent.dodgeRest).toBeGreaterThan(0)
    expect(stepDodge(spent, true, aim, 1 / 60).went).toBe(false)
    /* counted out in frames, for the same reason as the jump above */
    let s = spent
    for (let t = 0; t < DODGE.rest + 0.02; t += 1 / 240) s = stepDodge(s, false, aim, 1 / 240).s
    expect(stepDodge(s, true, aim, 1 / 240).went).toBe(true)
  })
})

describe('a wall', () => {
  const box = { x0: 0.4, y0: 0.4, x1: 0.6, y1: 0.6 }
  const soft = wallOf(box.x0, box.y0, box.x1, box.y1, 'blob')
  const drawn = wallOf(box.x0, box.y0, box.x1, box.y1, 'stamp', 1)

  /**
   * ⚠️ THE SHRINK IS FOR BLOBS, AND A DRAWING IS NOT A BLOB. SOLID takes a third off, which is
   * right for the park's soft-edged landmarks — stopping a creature a full radius out from a
   * smudge is stopping them at nothing visible — and wrong for a stamped picture, which has an
   * outline. Reported as being able to walk round the edges of a solid.
   */
  it('made of a drawing is solid to the edge of its own box', () => {
    expect(drawn.x0).toBeCloseTo(box.x0, 10)
    expect(drawn.x1).toBeCloseTo(box.x1, 10)
  })

  it('and one of the park own blobs keeps its two thirds', () => {
    expect(soft.x1 - soft.x0).toBeCloseTo((box.x1 - box.x0) * SOLID, 10)
    expect(soft.x0).toBeGreaterThan(box.x0)
  })

  it('and both stay centred on what was drawn', () => {
    for (const w of [soft, drawn]) {
      expect((w.x0 + w.x1) / 2).toBeCloseTo((box.x0 + box.x1) / 2, 10)
      expect((w.y0 + w.y1) / 2).toBeCloseTo((box.y0 + box.y1) / 2, 10)
    }
  })

  it('is somewhere you are inside, or not', () => {
    expect(inWall({ x: 0.5, y: 0.5 }, [drawn])).toBeTruthy()
    expect(inWall({ x: 0.2, y: 0.5 }, [drawn])).toBeNull()
    expect(inWall({ x: 0.5, y: 0.5 }, [])).toBeNull()
  })
})

describe('walking into a wall', () => {
  const wall = [wallOf(0.4, 0.3, 0.6, 0.7, 'slab', 1)]

  it('stops you outside it', () => {
    const got = slideAround({ x: 0.3, y: 0.5 }, { x: 0.5, y: 0.5 }, wall)
    expect(inWall(got, wall)).toBeNull()
    expect(got.x).toBeLessThanOrEqual(0.4)
  })

  /**
   * ⚠️ ONE AXIS AT A TIME, WHICH IS THE WHOLE POINT. Walking into a wall face-on stops you
   * dead in that axis and leaves the other untouched — so holding two directions against a
   * wall still slides you along it, which is what a person expects and what a refusal to move
   * at all would not give.
   */
  it('but sliding along it still moves you', () => {
    const got = slideAround({ x: 0.3, y: 0.4 }, { x: 0.5, y: 0.5 }, wall)
    expect(got.x).toBeLessThanOrEqual(0.4)
    expect(got.y).toBeGreaterThan(0.4)
  })

  it('and with nothing in the way it changes nothing', () => {
    const to = { x: 0.8, y: 0.2 }
    expect(slideAround({ x: 0.3, y: 0.5 }, to, [])).toEqual(to)
    expect(slideAround({ x: 0.3, y: 0.2 }, to, wall)).toEqual(to)
  })

  it('and however many overlap, you end up out of all of them', () => {
    const pile = [
      wallOf(0.4, 0.3, 0.6, 0.7, 'a', 1),
      wallOf(0.45, 0.35, 0.65, 0.75, 'b', 1),
      wallOf(0.5, 0.4, 0.7, 0.8, 'c', 1),
    ]
    const got = slideAround({ x: 0.2, y: 0.2 }, { x: 0.55, y: 0.5 }, pile)
    expect(inWall(got, pile)).toBeNull()
  })
})

/**
 * A no-walk zone somebody painted, as the park is handed it.
 *
 * ⚠️ BUILT THE WAY A MAP IS, NOT FROM BOXES TYPED IN HERE. Every wall test above uses one slab
 * or three that overlap, and none of them is the shape that broke: zoneWalls turns paint into
 * boxes that TOUCH, and it was the touching that trapped a creature (live playtest on build
 * 177d306, 22 Dec 2026). So the paint goes on with the brush and the boxes come out of zoneWalls.
 */
const paintedMap = () => {
  const cells = blankZone()
  /* a pond, a second dab run into the side of it, and a hedge dragged across the corner */
  brushZone(cells, 0.5, 0.5, 0.05, true)
  brushZone(cells, 0.56, 0.54, 0.04, true)
  for (let i = 0; i <= 24; i++) brushZone(cells, 0.3 + i * 0.006, 0.32 + i * 0.003, 0.012, true)
  return { cells, walls: zoneWalls(cells) }
}

/**
 * Is there paint all round this spot?
 *
 * ⚠️ ASKED OF THE GRID, NEVER OF THE BOXES. The boxes are what slideAround and clearOf work
 * from, so asking them whether a creature got out is asking the code whether it agrees with
 * itself. The cells are what somebody painted. A spot on the line between two cells is in the
 * paint only if both are painted, which is why it looks a hair to either side.
 */
const inPaint = (cells: Uint8Array, s: Spot) => {
  const cell = (gx: number, gy: number) =>
    gx >= 0 && gx < ZONE.w && gy >= 0 && gy < ZONE.h && cells[gy * ZONE.w + gx] === 1
  const sides = (v: number) => [Math.floor(v - 1e-6), Math.floor(v + 1e-6)]
  return sides(s.x * ZONE.w).every((gx) => sides(s.y * ZONE.h).every((gy) => cell(gx, gy)))
}

/** a small step, far smaller than a cell, so nothing can be stepped over */
const STEP = 0.0006
const WAYS: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]
/** hold one direction for a while, and say where each step ended */
const hold = (
  from: Spot,
  [dx, dy]: [number, number],
  walls: Wall[],
  each?: (at: Spot, to: Spot, got: Spot) => void,
  steps = 600,
) => {
  let at = from
  for (let i = 0; i < steps; i++) {
    const to = { x: at.x + dx * STEP, y: at.y + dy * STEP }
    const got = slideAround(at, to, walls)
    each?.(at, to, got)
    at = got
  }
  return at
}

describe('a painted no-walk zone', () => {
  const { cells, walls } = paintedMap()

  /* the fixture has to be the shape that broke: many boxes, and paint under the middle of each */
  it('is many boxes that touch', () => {
    expect(walls.length).toBeGreaterThan(10)
    for (const w of walls)
      expect(inPaint(cells, { x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 })).toBe(true)
  })

  /**
   * ⚠️ THE ONE THAT WAS REPORTED AS THE MOVEMENT KEYS BEING BROKEN. A start point inside a zone
   * left a creature that could jump and swing and not walk, because the nearest way out of each
   * box was into the box beside it. Whichever box and whichever key, a few hundred steps is
   * further than the whole zone is wide, so it has to end on open ground.
   */
  it('can be walked out of, from the middle of any part of it, whichever way you go', () => {
    for (const w of walls) {
      const mid = { x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 }
      for (const way of WAYS) {
        const end = hold(mid, way, walls)
        expect(inPaint(cells, end), `${w.name} going ${way}`).toBe(false)
        expect(inWall(end, walls), `${w.name} going ${way}`).toBeNull()
      }
    }
  })

  /**
   * ⚠️ AND FROM THE CORNERS OF THE CELLS, WHICH IS WHERE THE BOXES MEET. A spot exactly on the
   * join of two boxes is strictly inside neither, so a rule that only asks "which box am I in"
   * calls it open ground and goes back to stopping it at the next box along. Zone edges fall on
   * the grid and so does 0.5, so this is where a creature in the middle of a map starts.
   */
  it('and from a spot exactly on the grid inside it', () => {
    let asked = 0
    for (let gy = 0; gy < ZONE.h; gy += 2)
      for (let gx = 0; gx < ZONE.w; gx += 2) {
        const from = { x: gx / ZONE.w, y: gy / ZONE.h }
        if (!inPaint(cells, from)) continue
        asked++
        for (const way of WAYS)
          expect(inPaint(cells, hold(from, way, walls)), `${gx},${gy} going ${way}`).toBe(false)
      }
    expect(asked).toBeGreaterThan(50)
  })

  /**
   * ⚠️ AND WALKED, NOT THROWN. The rule being kept is that nobody is moved somewhere they did
   * not ask to go, so while there is paint under you each step lands exactly where it was aimed.
   */
  it('and every step of the way out is the step that was asked for', () => {
    for (const w of walls) {
      const mid = { x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 }
      for (const way of WAYS)
        hold(mid, way, walls, (at, to, got) => {
          if (inPaint(cells, at)) expect(got).toEqual(to)
        })
    }
  })

  /**
   * ⚠️ FROM OUTSIDE IT IS STILL A WALL, ON EVERY LINE YOU CAN COME IN ON. Letting a buried
   * creature walk must not open the zone to one that is not. Both kinds of line are walked: down
   * the middle of each column and row of cells, and exactly along the lines between them. The
   * second kind is where the boxes meet, and a spot exactly on a join is inside neither box.
   */
  it('still stops you from outside, along every line across it', () => {
    let lines = 0
    let reached = 0
    const walk = (from: Spot, way: [number, number]) => {
      lines++
      let met = false
      hold(from, way, walls, (_at, to, got) => {
        expect(inPaint(cells, got), `from ${from.x},${from.y} going ${way}`).toBe(false)
        if (inPaint(cells, to)) met = true
      })
      if (met) reached++
    }
    for (const half of [0, 0.5]) {
      /* the zone lies between 0.27 and 0.62 both ways, so each walk starts on open ground */
      for (let gx = 52; gx <= 120; gx++) {
        walk({ x: (gx + half) / ZONE.w, y: 0.2603 }, [0, 1])
        walk({ x: (gx + half) / ZONE.w, y: 0.6203 }, [0, -1])
      }
      for (let gy = 34; gy <= 74; gy++) {
        walk({ x: 0.2703, y: (gy + half) / ZONE.h }, [1, 0])
        walk({ x: 0.6303, y: (gy + half) / ZONE.h }, [-1, 0])
      }
    }
    /* and most of those lines do run into paint, or this walked past the zone and proved nothing */
    expect(reached).toBeGreaterThan(lines / 2)
  })

  it('and walking at the pond ends up against it, not short of it and not in it', () => {
    /* the pond is a dab 0.05 wide at 0.5, so its near edge is at 0.45, give or take a cell */
    const end = hold({ x: 0.2703, y: 60.5 / ZONE.h }, [1, 0], walls)
    expect(end.x).toBeGreaterThan(0.45 - 2 / ZONE.w)
    expect(end.x).toBeLessThan(0.45 + 1 / ZONE.w)
  })
})

describe('putting somebody down beside a zone rather than in it', () => {
  /* one unit across the world is this many times one unit down it, as drawn — see zone.test.ts */
  const across = (PARK.across * ASPECT) / PARK.down
  /** how far apart two spots LOOK, in cells — which are square on screen, so this is a distance */
  const cellsApart = (a: Spot, b: Spot) => Math.hypot((a.x - b.x) * ZONE.w, (a.y - b.y) * ZONE.h)

  it('leaves a spot on open ground exactly where it was', () => {
    const { walls } = paintedMap()
    const open = { x: 0.2, y: 0.8 }
    expect(clearOf(open, walls, across)).toEqual(open)
    expect(clearOf(open, [], across)).toEqual(open)
  })

  it('finds open ground from the middle of any part of a painted zone', () => {
    const { cells, walls } = paintedMap()
    for (const w of walls) {
      const got = clearOf({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 }, walls, across)
      expect(inPaint(cells, got), w.name).toBe(false)
      expect(inWall(got, walls), w.name).toBeNull()
    }
  })

  /**
   * ⚠️ NEAREST IS MEASURED AGAINST WALKING, WHICH SHARES NOTHING WITH HOW IT IS FOUND. From any
   * spot in the paint, march straight out each of the four ways and count how far it is to open
   * ground. Whatever clearOf answers cannot be further than the shortest of those, apart from
   * the skin it leaves between you and the edge.
   */
  it('and no straight walk out of the paint is shorter than where it puts you', () => {
    const { cells, walls } = paintedMap()
    for (const w of walls) {
      const from = { x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 }
      let shortest = Infinity
      for (const [dx, dy] of WAYS) {
        let at = from
        while (inPaint(cells, at)) at = { x: at.x + dx * STEP, y: at.y + dy * STEP }
        shortest = Math.min(shortest, cellsApart(from, at))
      }
      const got = clearOf(from, walls, across)
      expect(cellsApart(from, got), w.name).toBeLessThan(shortest + 0.5)
    }
  })

  /**
   * ⚠️ A ROUND DAB, BECAUSE ITS EDGE IS KNOWN WITHOUT ASKING ANYTHING. The brush paints a circle
   * 9.6 cells in radius, so from a spot `off` cells from its middle open ground is that much
   * nearer in one direction, and the answer has to be about that far away: not across the dab.
   */
  it('goes out by the near side of a round dab', () => {
    const cells = blankZone()
    brushZone(cells, 0.5, 0.5, 0.05, true)
    const walls = zoneWalls(cells)
    const radius = 0.05 * ZONE.w
    for (const off of [0, 3, 6]) {
      for (let turn = 0; turn < 8; turn++) {
        const a = (turn / 8) * Math.PI * 2
        const from = {
          x: 0.5 + (Math.cos(a) * off) / ZONE.w,
          y: 0.5 + (Math.sin(a) * off) / ZONE.h,
        }
        const got = clearOf(from, walls, across)
        expect(inPaint(cells, got)).toBe(false)
        expect(cellsApart(from, got)).toBeLessThan(radius - off + 1.5)
      }
    }
  })

  /**
   * ⚠️ THE WORLD IS NOT SQUARE, SO NEAREST HAS TO BE NEAREST TO LOOK AT. A block of paint twenty
   * cells each way is square on screen. From a spot three and a half cells under its top and
   * four and a half in from its left side, the top is nearer. In plain world units it is the
   * other way round, because a unit down is a shorter distance than a unit across.
   */
  it('and by the side that is nearer to look at, not nearer in world units', () => {
    const cells = blankZone()
    for (let gy = 50; gy < 70; gy++) for (let gx = 80; gx < 100; gx++) cells[gy * ZONE.w + gx] = 1
    const walls = zoneWalls(cells)
    const from = { x: 84.5 / ZONE.w, y: 53.5 / ZONE.h }
    const got = clearOf(from, walls, across)
    expect(inPaint(cells, got)).toBe(false)
    expect(got.y).toBeLessThan(50 / ZONE.h)
    expect(got.x).toBeCloseTo(from.x, 10)
  })

  it('stays inside the room it is given, even when the near way out is past its edge', () => {
    const cells = blankZone()
    for (let gy = 40; gy <= 60; gy++) for (let gx = 8; gx <= 30; gx++) cells[gy * ZONE.w + gx] = 1
    const walls = zoneWalls(cells)
    const room = { x0: 0.06, y0: 0.06, x1: 0.94, y1: 0.94 }
    /* four and a half cells from the left edge of the paint, which is outside the room */
    const from = { x: 12.5 / ZONE.w, y: 50.5 / ZONE.h }
    const free = clearOf(from, walls, across)
    expect(free.x).toBeLessThan(room.x0)
    const got = clearOf(from, walls, across, room)
    expect(inPaint(cells, got)).toBe(false)
    expect(got.x).toBeGreaterThanOrEqual(room.x0)
    expect(got.x).toBeLessThanOrEqual(room.x1)
    expect(got.y).toBeGreaterThanOrEqual(room.y0)
    expect(got.y).toBeLessThanOrEqual(room.y1)
  })

  /* nowhere to go is an answer too: the spot comes back, and slideAround lets it walk */
  it('and gives the spot back when the whole map is paint', () => {
    const cells = blankZone().fill(1)
    const walls = zoneWalls(cells)
    const from = { x: 0.5, y: 0.5 }
    expect(clearOf(from, walls, across, { x0: 0.06, y0: 0.06, x1: 0.94, y1: 0.94 })).toEqual(from)
  })
})

/**
 * The two things that move a creature without walking it, put against a wall.
 *
 * ⚠️ BECAUSE "A WALL STOPS YOU" WAS ONLY EVER ASKED ABOUT A WALK. A roll and a swing that carries
 * its owner both shift a creature a little each frame, through nothing but the edge of the park.
 * What kept them out of a hedge was the next frame's walk pushing the creature back, and that push
 * is exactly what slideAround stopped doing so that a creature buried in a painted zone could walk
 * out. One roll at any wall then went into it and the walk carried it out of the far side.
 *
 * ⚠️ THE REAL ROLL AND THE REAL LUNGE, taken a frame at a time the way the room takes them: the
 * mover says where it would like you, `carried` says where you got. ParkRoom.play.test.tsx asks
 * the same thing of the room itself, with the keys.
 */
describe('a roll or a lunge at a wall', () => {
  /** a hedge somebody stamped: one box, its near face at FACE for anybody coming from the left */
  const FACE = 0.55
  const hedge = [wallOf(FACE, 0.3, 0.75, 0.7, 'hedge', 1)]
  const RIGHT = { x: 1, y: 0 }
  const FRAMES = [1 / 60, 1 / 120, 1 / 20]
  /* from a hair off the face, from where a walk leaves you resting, and from further back */
  const GAPS = [0.00001, 0.0015, 0.004, 0.01, 0.02]

  /** a roll, one frame at a time, and every frame of it */
  const roll = (from: Spot, walls: Wall[], aim = RIGHT, dt = 1 / 60) => {
    let s = stepDodge(standing(from), true, aim, dt).s
    const seen: Striker[] = []
    for (let i = 0; i < 400 && s.dodge > 0; i++) {
      s = carried(s, stepDodge(s, false, aim, dt).s, walls)
      seen.push(s)
    }
    return seen
  }
  const last = <T>(all: T[]) => all[all.length - 1]

  /* the control: this roll is long enough to reach the hedge from every one of those gaps */
  it('would reach the wall, with nothing in the way', () => {
    for (const dt of FRAMES)
      for (const gap of GAPS)
        expect(last(roll({ x: FACE - gap, y: 0.5 }, [], RIGHT, dt)).x).toBeGreaterThan(FACE + 0.001)
  })

  it('never ends a frame inside a hedge, or past its face', () => {
    for (const dt of FRAMES)
      for (const gap of GAPS)
        for (const s of roll({ x: FACE - gap, y: 0.5 }, hedge, RIGHT, dt)) {
          expect(inWall(s, hedge), `gap ${gap} at ${dt}`).toBeNull()
          expect(s.x, `gap ${gap} at ${dt}`).toBeLessThanOrEqual(FACE)
        }
  })

  /**
   * ⚠️ STOPPED IS NOT FROZEN. The wall takes the roll's ground away and nothing else: it lasts
   * as long as a roll lasts and then it has to be paid for, like any other. A roll that the wall
   * held open would be a creature nothing can hit for as long as it leans on a hedge.
   */
  it('and is still a roll: it lasts as long, and is over when a roll is over', () => {
    for (const dt of FRAMES) {
      const open = roll({ x: 0.2, y: 0.5 }, hedge, RIGHT, dt)
      const stopped = roll({ x: FACE - 0.0015, y: 0.5 }, hedge, RIGHT, dt)
      expect(stopped.length).toBe(open.length)
      expect(stopped.length * dt).toBeLessThan(DODGE.time + dt)
      expect(last(stopped).dodge).toBe(0)
      expect(last(stopped).dodgeRest).toBe(DODGE.rest)
    }
  })

  /* one axis at a time, the same as a walk: what the wall does not block still goes */
  it('and slides along the hedge it cannot go through', () => {
    const aim = { x: Math.SQRT1_2, y: Math.SQRT1_2 }
    const from = { x: FACE - 0.0015, y: 0.4 }
    const free = last(roll(from, [], aim))
    const held = last(roll(from, hedge, aim))
    expect(held.x).toBeLessThanOrEqual(FACE)
    expect(free.y - from.y).toBeGreaterThan(0.01)
    expect(held.y).toBeCloseTo(free.y, 10)
  })

  it('and well away from any wall it is the roll it always was', () => {
    for (const dt of FRAMES)
      expect(roll({ x: 0.2, y: 0.5 }, hedge, RIGHT, dt)).toEqual(
        roll({ x: 0.2, y: 0.5 }, [], RIGHT, dt),
      )
  })

  /**
   * ⚠️ A FENCE LOWER THAN ONE FRAME OF A ROLL. Pixels of a world 3000 tall: 6.8 and 8.8 are the thinnest
   * a stamp can be, half a creature wide with the map maker's scatter and without, 17.6 is one creature
   * wide at 5 to 1 and 44 is one and a half at 3 to 1. From every distance, because which frame meets the
   * fence is luck. Nothing is asked of the boxes: you were above it, so you still are. Up and down as
   * well as across, and at the slowest a phone goes.
   */
  it.each([6.8, 8.8, 17.6, 44])('never comes out of the far side of a fence %s tall', (tall) => {
    const top = 0.5
    const foot = top + tall / 3000
    const fence = [wallOf(0.2, top, 0.8, foot, 'fence', 1)]
    /* a post is never under 34 pixels across, which is half a creature shrunk by the scatter */
    const post = [wallOf(top, 0.2, top + Math.max(34, tall) / 4800, 0.8, 'post', 1)]
    const through: string[] = []
    let past = 0
    for (const dt of [1 / 60, 1 / 30, 1 / 20])
      for (let gap = 1; gap <= 90; gap += 1) {
        const say = `${gap} away, ${Math.round(1 / dt)} a second`
        const above = { x: 0.5, y: top - gap / 3000 }
        const below = { x: 0.5, y: foot + gap / 3000 }
        const left = { x: top - gap / 4800, y: 0.5 }
        if (last(roll(above, [], { x: 0, y: 1 }, dt)).y > foot) past++
        if (last(roll(above, fence, { x: 0, y: 1 }, dt)).y > top) through.push(`down, ${say}`)
        if (last(roll(below, fence, { x: 0, y: -1 }, dt)).y < foot) through.push(`up, ${say}`)
        if (last(roll(left, post, RIGHT, dt)).x > top) through.push(`right, ${say}`)
      }
    expect(through).toEqual([])
    /* and most of them would have been over it with no fence there */
    expect(past).toBeGreaterThan(150)
  })

  /* and a walk, which goes on being pushed: a frame of it is 5 pixels, and 15 at twenty a second */
  it.each([6.8, 8.8, 17.6])('and is not walked through either, %s tall', (tall) => {
    const top = 0.5
    const foot = top + tall / 3000
    const fence = [wallOf(0.2, top, 0.8, foot, 'fence', 1)]
    for (const step of [3, 5, 7.5, 10, 15])
      for (let gap = 1; gap <= 40; gap += 0.5) {
        let down: Spot = { x: 0.5, y: top - gap / 3000 }
        let up: Spot = { x: 0.5, y: foot + gap / 3000 }
        for (let i = 0; i < 60; i++) {
          down = slideAround(down, { x: down.x, y: down.y + step / 3000 }, fence)
          up = slideAround(up, { x: up.x, y: up.y - step / 3000 }, fence)
        }
        expect(down.y, `down, ${step} at a time from ${gap}`).toBeLessThanOrEqual(top)
        expect(up.y, `up, ${step} at a time from ${gap}`).toBeGreaterThanOrEqual(foot)
      }
  })

  /* stopped at the end of a fence and not past it: the part of a long move after the corner is free */
  it('and a long step past the end of a fence goes round it, not back to where it began', () => {
    const fence = [wallOf(0.3, 0.5, 0.5, 0.51, 'fence', 1)]
    const at = slideAround({ x: 0.49, y: 0.498 }, { x: 0.53, y: 0.538 }, fence)
    expect(at.x).toBeCloseTo(0.53, 6)
    expect(at.y).toBeGreaterThan(0.51)
    expect(at.y).toBeLessThan(0.538)
  })

  /**
   * ⚠️ AND AT PAINT, WHICH IS MANY BOXES AND NOT ONE. Along the middle of every row of cells the
   * pond lies across and along every line between two rows, from two cells short of where the
   * pond starts on that line, found by walking the cells rather than by asking the boxes.
   */
  it('never ends a frame on a painted zone', () => {
    const { cells, walls } = paintedMap()
    let rolls = 0
    let reached = 0
    for (const half of [0, 0.5])
      for (let gy = 52; gy <= 68; gy++) {
        const y = (gy + half) / ZONE.h
        let x = 0.36
        while (!inPaint(cells, { x: x + 2 / ZONE.w, y }) && x < 0.5) x += 0.25 / ZONE.w
        const from = { x, y }
        expect(inPaint(cells, from)).toBe(false)
        rolls++
        if (inPaint(cells, last(roll(from, [], RIGHT)))) reached++
        for (const s of roll(from, walls, RIGHT)) expect(inPaint(cells, s), `row ${gy}`).toBe(false)
      }
    /* and most of those rolls would have ended on the paint, or this proved nothing */
    expect(reached).toBeGreaterThan(rolls / 2)
  })

  /**
   * ⚠️ FROM INSIDE, THE ROLL IS THE ROLL THAT WAS ASKED FOR. The half of the rule that frees a
   * buried creature holds for these two as it does for a walk: nothing pops it to an edge, and
   * nothing refuses it.
   */
  it('and from inside one it goes exactly where it was aimed', () => {
    const { walls } = paintedMap()
    for (const w of walls) {
      const mid = { x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 }
      expect(roll(mid, walls), w.name).toEqual(roll(mid, [], RIGHT))
    }
  })

  /** a creature whose swing carries it, thrown to the right, and every frame of that swing */
  const lunge = (from: Spot, walls: Wall[], dt = 1 / 60) => {
    const move = shaped(POUNCE, 'lunge')
    let s = standing({ ...from, aim: RIGHT, swing: move.span })
    const seen: Striker[] = []
    for (let left = move.span; left > 0; left -= dt) {
      const now = { ...s, swing: left }
      s = carried(now, driven(now, move, dt), walls)
      seen.push(s)
    }
    return seen
  }

  it('a lunge carries you, with nothing in the way', () => {
    for (const dt of FRAMES)
      expect(last(lunge({ x: FACE - 0.0015, y: 0.5 }, [], dt)).x).toBeGreaterThan(FACE + 0.005)
  })

  it('and never into a hedge, or past its face', () => {
    for (const dt of FRAMES)
      for (const gap of [0.00001, 0.0015, 0.004])
        for (const s of lunge({ x: FACE - gap, y: 0.5 }, hedge, dt)) {
          expect(inWall(s, hedge), `gap ${gap} at ${dt}`).toBeNull()
          expect(s.x, `gap ${gap} at ${dt}`).toBeLessThanOrEqual(FACE)
        }
  })
})

describe('where a door is opened from', () => {
  /** pixels from the middle of a world 4800 by 3000, and a creature is 88 of them */
  const px = (x: number, y: number): Spot => ({ x: 0.5 + x / 4800, y: 0.5 + y / 3000 })
  const box = (x0: number, y0: number, x1: number, y1: number) => {
    const [a, b] = [px(x0, y0), px(x1, y1)]
    return wallOf(a.x, a.y, b.x, b.y, 'house', 1)
  }
  const square = (side: number) => box(-side / 2, -side / 2, side / 2, side / 2)
  /* the map maker's own size: 264 across, so its ring is 132 to either side and 82.5 up and down */
  const door = (x: number, y: number, to = 'in') => ({ at: px(x, y), wide: 0.055, to })
  /* two creatures */
  const near = { x: 176 / 4800, y: 176 / 3000 }
  const open = (s: Spot, doors = [door(0, 151)], solids = [square(528)]) =>
    doorAt(s, doors, solids, near)?.to ?? null
  /** walk straight at a house until it stops you, and say whether the door opens where you end up */
  const walkUp = (
    from: [number, number],
    by: [number, number],
    d = door(0, 151),
    w = square(528),
  ) => {
    let s = px(...from)
    for (let i = 0; i < 400; i++)
      s = slideAround(s, { x: s.x + by[0] / 4800, y: s.y + by[1] / 3000 }, [w])
    expect(inWall(s, [w])).toBeNull()
    return open(s, [d], [w])
  }

  it('is its own ring and nothing else, out on the grass', () => {
    const grass = [door(0, 700)]
    expect(open(px(0, 700), grass)).toBe('in')
    expect(open(px(130, 700), grass)).toBe('in')
    expect(open(px(134, 700), grass)).toBeNull()
    expect(open(px(0, 781), grass)).toBe('in')
    expect(open(px(0, 784), grass)).toBeNull()
    expect(open(px(0, 268), grass)).toBeNull()
  })

  /* whatever the speed: a walk is about 5 pixels a frame, and 15 on a slow phone */
  it('is wherever a house stops you, level with one drawn on its front', () => {
    for (const step of [1, 5, 15]) {
      expect(walkUp([0, 500], [0, -step]), `${step}`).toBe('in')
      expect(walkUp([125, 500], [0, -step]), `${step}`).toBe('in')
      expect(walkUp([140, 500], [0, -step]), `${step}: beside the door`).toBeNull()
      expect(walkUp([0, -500], [0, step]), `${step}: from behind`).toBeNull()
      expect(walkUp([500, 151], [-step, 0]), `${step}: from the side`).toBeNull()
    }
  })

  /**
   * ⚠️ AND NOT FROM THE STREET. Half a creature from the foot is somebody walking past, or the start of
   * a map whose house you come out of: a door you are put down on stays shut until you have been off it.
   */
  it('and not a few steps back from it', () => {
    for (const back of [20, 30, 44, 60, 88])
      for (const x of [-100, 0, 100]) expect(open(px(x, 264 + back)), `${back} back`).toBeNull()
  })

  /* 150 pixels in from two of its sides, which is further than its own ring reaches from either */
  it('and every side it is near to, near a corner', () => {
    for (const x of [-1, 1])
      for (const y of [-1, 1]) {
        const d = door(x * 114, y * 114)
        const say = `${x},${y}`
        expect(walkUp([x * 114, y * 500], [0, -5 * y], d), say).toBe('in')
        expect(walkUp([x * 500, y * 114], [-5 * x, 0], d), say).toBe('in')
        expect(walkUp([-x * 500, y * 114], [5 * x, 0], d), `${say}: the far side`).toBeNull()
        expect(walkUp([x * 114, -y * 500], [0, 5 * y], d), `${say}: the far end`).toBeNull()
        /* and only level with it, along the side as along the foot */
        expect(walkUp([x * 500, y * 200], [-5 * x, 0], d), `${say}: too far along`).toBeNull()
        expect(open(px(x * 290, y * 114), [d]), `${say}: a step back`).toBeNull()
      }
  })

  /* the middle of a drawn door is in one place in the picture, whatever size the picture is stamped */
  it('and the foot of a big house as well as a small one', () => {
    for (const creatures of [3, 6, 10, 12, 24]) {
      const side = creatures * 88
      const at = door(0, side / 2 - side * 0.215)
      expect(walkUp([0, side / 2 + 200], [0, -5], at, square(side)), `${creatures}`).toBe('in')
    }
    /* half way up is two creatures or less on a small one, and is not on a big one */
    expect(walkUp([0, 400], [0, -5], door(0, 0), square(3 * 88))).toBe('in')
    expect(walkUp([0, 1500], [0, -5], door(0, 0), square(24 * 88))).toBeNull()
  })

  it('and not the far side of a house it is deep inside', () => {
    for (const [from, by] of [
      [
        [0, 500],
        [0, -5],
      ],
      [
        [0, -500],
        [0, 5],
      ],
      [
        [500, 0],
        [-5, 0],
      ],
      [
        [-500, 0],
        [5, 0],
      ],
    ] as Array<[[number, number], [number, number]]>)
      expect(walkUp(from, by, door(0, 0))).toBeNull()
  })

  /**
   * ⚠️ A HEDGE IS OFTEN TWO STAMPS THICK, and the one in front is not the one the door is in. All of the
   * pictures that touch are one thing to walk up to, so they are one thing to lean on.
   */
  it('and the front of a hedge made of several, when the door is behind the nearest row', () => {
    /** rows of one-creature squares from the top down, each `apart` under the last */
    const rows = (many: number, apart = 88, side = 88) =>
      Array.from({ length: many * 5 }, (_, i) => {
        const [x, y] = [((i % 5) - 2.5) * side, Math.floor(i / 5) * apart]
        return box(x, y, x + side, y + side)
      })
    const from = (x: number, y: number, by: number, solids: Wall[], d: ReturnType<typeof door>) => {
      let s = px(x, y)
      for (let i = 0; i < 400; i++) s = slideAround(s, { x: s.x, y: s.y + by / 3000 }, solids)
      expect(inWall(s, solids)).toBeNull()
      return open(s, [d], solids)
    }
    /* in the middle of it, which is on the line where two rows meet, and in the row furthest away */
    for (const y of [88, 44])
      for (const x of [0, 20, 44, 120]) {
        expect(from(x, 500, -5, rows(2), door(0, y)), `${x}, a door at ${y}, from below`).toBe('in')
        expect(from(x, -300, 5, rows(2), door(0, y)), `${x}, a door at ${y}, from above`).toBe('in')
      }
    /* rows that are thinner, and more of them: still no further in than two creatures */
    expect(from(0, 500, -5, rows(4, 40, 40), door(0, 20))).toBe('in')
    expect(from(0, 700, -5, rows(4), door(0, 44))).toBeNull()
    /* laid a hair apart, as a hand lays them, there is no getting between */
    expect(from(0, 500, -5, rows(2, 96), door(0, 44))).toBe('in')
    /* ⚠️ but with a way between, the front one is somebody else's fence */
    expect(from(0, 500, -5, rows(2, 130), door(0, 44))).toBeNull()
  })

  /* two houses joined at one end, and you against the first with your back to the second */
  it('and not one behind you, across the alley', () => {
    const yard = [box(-200, -300, 400, -100), box(-200, -100, 0, 50), box(-200, 50, 400, 600)]
    expect(open(px(20, -94), [door(-20, 300)], yard)).toBeNull()
    expect(open(px(20, -94), [door(-20, -200)], yard)).toBe('in')
  })

  /* level with the door along a line, and nowhere near the house */
  it('and not from beside a house narrower than its door, on the way past', () => {
    const tower = box(-50, -264, 50, 264)
    for (let y = 400; y > -400; y -= 5)
      for (const x of [-70, 70])
        expect(open(px(x, y), [door(0, 100)], [tower]), `${x},${y}`).toBe(
          Math.hypot(x / 132, (y - 100) / 82.5) < 1 ? 'in' : null,
        )
    expect(walkUp([0, 500], [0, -5], door(0, 100), tower)).toBe('in')
  })

  it('and the nearest, when two are in reach, whichever was put down first', () => {
    const narrow = box(-100, -264, 100, 264)
    const left = door(-60, 200, 'left')
    const right = door(60, 200, 'right')
    for (const both of [
      [left, right],
      [right, left],
    ]) {
      expect(open(px(107.2, 200), both, [narrow])).toBe('right')
      expect(open(px(-107.2, 200), both, [narrow])).toBe('left')
      /* and on the grass with no house, where their rings cross */
      expect(open(px(10, 200), both, [])).toBe('right')
      expect(open(px(-10, 200), both, [])).toBe('left')
    }
  })
})

describe('seeing past a wall', () => {
  const wall = [wallOf(0.45, 0.3, 0.55, 0.7, 'screen', 1)]

  it('is blocked when it is between you', () => {
    expect(canSee({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, wall)).toBe(false)
  })

  it('and clear when it is not', () => {
    expect(canSee({ x: 0.2, y: 0.1 }, { x: 0.8, y: 0.1 }, wall)).toBe(true)
    expect(canSee({ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.5 }, wall)).toBe(true)
  })

  it('and always clear with nothing in the way', () => {
    expect(canSee({ x: 0, y: 0 }, { x: 1, y: 1 }, [])).toBe(true)
  })

  /* ⚠️ a box does not get in the way of itself — the note canSee carries */
  it('and standing inside one does not blind you to yourself', () => {
    expect(canSee({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, wall)).toBe(true)
  })
})
