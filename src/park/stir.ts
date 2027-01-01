import type { Drawing } from '../draw/strokes'
import type { Patch } from './cast'
import { PARK_TALL, toScreen, type Aimed, type Swipe } from './strike'
import type { Mark, Spot } from './walk'

/**
 * Stamped scenery that is alive: it leans a little while nothing is happening, and it rocks
 * when your swing or your cast reaches it.
 *
 * ⚠️ IT DECIDES NOTHING, AND THAT IS THE LICENCE FOR ALL OF IT. walk.ts says of landmarks that
 * one which changed the fight "would be a fight you have to learn the map to win". So every
 * function here hands back a picture of what happened — which stamps a blow touched, how one
 * stands this frame, where a mote is — and none of them reads or writes a creature, a wave or
 * a boss. A stamp never spends a swing, never stops a bolt and is never sent to anybody.
 *
 * ⚠️ ONE UNIT PER NUMBER, AND NO across(), down() OR outBy() ANYWHERE IN THIS FILE. That
 * conversion is the one that has gone missing three times (see strike.ts), so this file has
 * nowhere to put it: Mark.size, Mark.half, Swipe.reach, Swipe.half and Patch.r are screen-heights
 * already, and a world position becomes screen-heights through toScreen and nothing else. The
 * tunables are PET-heights — a lean, a squash, how fast a mote leaves — and they stay
 * pet-heights until the canvas, which multiplies by PARK_TALL times its own height, once.
 *
 * ⚠️ PURE, SO IT CAN BE ASKED A QUESTION WITHOUT A BROWSER. A test has no 2D context, so the
 * most it can say about anything decided inside Scenery is which calls came out of it. So the
 * deciding is here, where stir.test.ts asks it in pixels, and what is left in the component is
 * the calls themselves, which ParkRoom.stir.test.tsx reads back.
 *
 * ⚠️ AND THE SCRATCH ARGUMENTS ARE WHY IT COSTS NOTHING TO LEAVE RUNNING. standOf, stampMatrix
 * and moteAt each take somewhere to write their answer. A hundred and twenty swaying stamps is
 * a hundred and twenty poses and matrices a frame for as long as somebody stands in a drawn
 * park; handed a scratch, that is no garbage at all, and without one they are ordinary
 * functions that return a fresh value, which is how the tests call them.
 */

/**
 * The idle lean.
 *
 * ⚠️ A FRACTION OF THE STAMP'S HEIGHT AND A CEILING IN CREATURES, BECAUSE ONE NUMBER CANNOT BE
 * RIGHT FOR A FLOWER AND A HOUSE. The map maker starts a stamp at six creatures across and lets
 * it go to twenty-four. A lean that reads as breathing on a flower moves the top of a
 * six-creature tree a fifth of a creature and back, and the top of the biggest stamp most of a
 * whole one — the map visibly swimming, on the layer the park's own note says must stay quiet
 * so a telegraph can be read over it. So the top never travels more than `reach`, whatever is
 * being leaned.
 */
export const SWAY = {
  /** how far the top leans, as a fraction of the stamp's own height */
  lean: 0.035,
  /** the most the top may ever travel, in pet-heights */
  reach: 0.07,
  /** seconds for one lean there and back */
  every: 3.5,
  /** about how many stamps sway at once — see swayOf for what happens to the rest */
  budget: 120,
} as const

/**
 * The rock when something lands on it.
 *
 * ⚠️ THE SAME TWO-LIMIT SHAPE AS THE SWAY, and for the same reason one size up: fourteen
 * percent off the height of a twenty-four creature stamp is more than three creatures of
 * picture vanishing beside whoever swung at it. `give` and `throw` are what keep a big stamp
 * to a ripple while a small one still bounces.
 */
export const JOLT = {
  /** seconds from the blow to standing still again */
  time: 0.38,
  /** how much of its height it loses at the moment of the blow */
  squash: 0.14,
  /** the most height it may ever lose, in pet-heights */
  give: 0.3,
  /** how far the top is thrown, as a fraction of its height */
  lean: 0.18,
  /** the furthest the top may ever be thrown, in pet-heights */
  throw: 0.4,
  /**
   * How many times it swings there and back before it is still.
   *
   * ⚠️ THE ODD QUARTER IS THE POINT. One and three quarter turns ends on a zero crossing, so
   * the last frame of a rock is the stamp upright rather than the stamp snapping upright.
   */
  swings: 1.75,
  /** how many may be rocking at once */
  live: 12,
} as const

/** The bits that come off. Lengths in pet-heights, +y down the screen. */
export const MOTE = {
  /** how many a blow knocks loose */
  each: 6,
  /** seconds before one is gone */
  life: 0.55,
  /** how fast the quickest leaves, in pet-heights a second */
  speed: 2.4,
  /** how hard they are pulled back down, in pet-heights a second, each second */
  fall: 6,
  /** radius, in pet-heights */
  size: 0.05,
  /** the most that may be in the air at once */
  most: 96,
} as const

/** One stamp, mid-rock. `age` is seconds since the blow; `push` is which way it was sent. */
export type Jolt = {
  age: number
  /** x of the unit direction the blow sent it — see Struck.way: -1 is "knocked to the left" */
  push: number
}

/**
 * How a stamp stands this frame, measured from its FOOT.
 *
 * `lean` is how far the top has gone sideways, per unit of the stamp's drawn height; `sx` and
 * `sy` scale it about the middle of its bottom edge.
 */
export type Stand = { lean: number; sx: number; sy: number }

/** The six numbers of a canvas transform, in setTransform's own order. */
export type StampMatrix = [number, number, number, number, number, number]

/**
 * A stamp a blow reached. Both directions are unit vectors; `near` is in screen-heights.
 *
 * ⚠️ WHERE IT WAS HIT AND WHICH WAY IT GOES ARE TWO DIRECTIONS, AND ONE WAS DOING BOTH JOBS.
 * `away` points from the blow to the stamp's middle, and that is the way it goes only while you
 * are outside it looking in. The map maker starts a stamp at six creatures across and you can
 * walk over it, so you are usually standing ON one — and a creature past its middle, swinging
 * outward, had the whole thing lean back over its shoulder with every bit flying out behind it.
 */
export type Struck = {
  mark: Mark
  /** from where the blow came from to the stamp's middle: with `near`, WHERE it was hit */
  away: Aimed
  /** how far the stamp's middle is from where the blow came from */
  near: number
  /** which way the blow sends it: a swing's own aim, or outward from the middle of a cast */
  way: Aimed
}

/** One loose bit. `from` is the stamp's middle in world units; the rest is pet-heights. */
export type Mote = {
  from: Spot
  ox: number
  oy: number
  /** pet-heights a second */
  vx: number
  vy: number
  age: number
  ink: string
}

const TURN = Math.PI * 2

/**
 * A repeatable 0–1 from a place.
 *
 * ⚠️ FROM THE POSITION, FOR THE REASON stampFrame GIVES: it is the only source that is the
 * same on every frame and on every machine. A random phase would have a stamp jump to a new
 * point in its lean whenever the room re-rendered, which is every frame.
 */
const unit = (at: Spot, a: number, b: number): number => {
  const n = Math.abs(Math.sin(at.x * a + at.y * b) * 43758.5453)
  return n - Math.floor(n)
}

/** The same, from one number — what makes six motes six different motes. */
const grain = (n: number): number => {
  const x = Math.abs(Math.sin(n * 12.9898) * 43758.5453)
  return x - Math.floor(x)
}

/**
 * Which stamps did that blow reach?
 *
 * ⚠️ A STAMP HAS NO FOOTPRINT, SO IT IS ASKED ABOUT ITS PICTURE. inSwipe and inPatch pad a
 * blow by a creature's footprint ellipse, which is built from how wide a pet is drawn; a stamp
 * is not a pet and has no such number. What it has is the box it is painted in: Mark.size is half
 * of it across and Mark.half is half of it down, in screen-heights, the unit a swing and a cast
 * are measured in.
 *
 * ⚠️ THE WHOLE BOX, BECAUSE THE WHOLE BOX IS THE WALL. A solid stamp stops a creature at the edge
 * of its picture, and the shortest swing a creature can have is half a pet-height, so anything
 * smaller is a thing you can lean on, swing at, and get no answer from. It was the circle inside
 * the box, as wide as the picture: near the ends of a tall tree nothing answered, and a low fence
 * rocked from well above it. The test leans a creature on every side, at the middle and near both
 * ends, rather than trusting this paragraph.
 *
 * ⚠️ THE SWING IS THE RECTANGLE SwipePatch DRAWS: from the creature out to `reach` along the
 * aim — or from `-reach` when the move comes out both ways — and `half` either side. So what
 * rocks is what the wedge on the grass is touching.
 *
 * ⚠️ A CAST COUNTS ONLY WHILE IT IS LIVE. A patch exists from the first frame of its wind-up,
 * and a tree that shook under a mark still a second from landing would be the scenery giving
 * the telegraph's answer early.
 *
 * ⚠️ AND AT MOST JOLT.live ROCK AT ONCE, THE NEAREST FIRST. A swell over a brushed meadow
 * touches a few hundred pieces; twelve is what reads as "the grass around me moved".
 *
 * ⚠️ ONE THAT IS ALREADY ROCKING IS NOT ASKED AGAIN, which is what makes a swing one rock
 * rather than one a frame. It is not "once per blow": a swell is live for almost a second and a
 * rock is over in JOLT.time, so whatever the swell is standing on is shaken again each time it
 * comes to rest. Nearly every swing is over sooner than that and rocks it once; the heaviest
 * spins are live a little longer than a rock and can rock it twice. Either way that is a thing
 * being shaken by something that has not stopped, and it needs no record of which blow a stamp
 * has already answered.
 *
 * ⚠️ A SWING SENDS IT THE WAY THE SWING IS GOING, NOT AWAY FROM YOU — see Struck. A move that
 * comes out both ways sends what is behind you backwards. A cast has no aim left by the time it
 * lands, so it sends things out from its own middle.
 */
export function struck(
  marks: readonly Mark[],
  swipe: Swipe | null,
  patches: readonly Patch[],
  busy: ReadonlyMap<Mark, Jolt>,
): Struck[] {
  const out: Struck[] = []
  const room = JOLT.live - busy.size
  if (room <= 0) return out
  for (const m of marks) {
    /* a mound with no picture is the built-in park's, and those do not move — see .park-mark */
    if (!m.art || busy.has(m)) continue
    const hw = m.size
    const hh = m.half ?? m.size
    let near = Infinity
    let ax = 0
    let ay = 0
    /* the swing's own direction, while the swing is the nearest blow */
    let aimed: Aimed | null = null
    if (swipe) {
      const { sx, sy } = toScreen(m.at.x - swipe.from.x, m.at.y - swipe.from.y)
      const { x, y } = swipe.aim
      const along = sx * x + sy * y
      const side = sy * x - sx * y
      /* ⚠️ TWO RECTANGLES, ONE OF THEM TURNED, AND THEY TOUCH UNLESS SOME LINE RUNS BETWEEN THEM.
         A line that does can always be found square to a side of one of the two, so it is four
         questions: along the swing, across it, across the screen, and down it. */
      const long = swipe.both ? swipe.reach : swipe.reach / 2
      const mid = swipe.both ? 0 : swipe.reach / 2
      const ux = Math.abs(x)
      const uy = Math.abs(y)
      if (
        Math.abs(along - mid) <= long + hw * ux + hh * uy &&
        Math.abs(side) <= swipe.half + hw * uy + hh * ux &&
        Math.abs(sx - mid * x) <= hw + long * ux + swipe.half * uy &&
        Math.abs(sy - mid * y) <= hh + long * uy + swipe.half * ux
      ) {
        near = Math.hypot(sx, sy)
        ax = sx
        ay = sy
        aimed = swipe.both && along < 0 ? { x: -swipe.aim.x, y: -swipe.aim.y } : swipe.aim
      }
    }
    for (const p of patches) {
      if (!p.live) continue
      const { sx, sy } = toScreen(m.at.x - p.at.x, m.at.y - p.at.y)
      const d = Math.hypot(sx, sy)
      /* from the middle of the cast to the nearest of the picture, which is nothing when it is on it */
      const off = Math.hypot(Math.max(0, Math.abs(sx) - hw), Math.max(0, Math.abs(sy) - hh))
      if (off <= p.r && d < near) {
        near = d
        ax = sx
        ay = sy
        aimed = null
      }
    }
    if (near === Infinity) continue
    /* a cast landing on the very middle of a stamp has no side to have come from: straight up
       the screen, which squashes it without leaning it */
    const away = near > 1e-9 ? { x: ax / near, y: ay / near } : { x: 0, y: -1 }
    out.push({ mark: m, away, near, way: aimed ?? away })
  }
  out.sort((a, b) => a.near - b.near)
  if (out.length > room) out.length = room
  return out
}

/**
 * How much of the screen's stamps may sway: 1 while there are few enough, less beyond that.
 *
 * ⚠️ BECAUSE A MAP CAN HOLD TWO THOUSAND PIECES AND A SWAYING ONE IS NOT FREE. A stamp at rest
 * is one plain drawImage. A leaning one is the same blit inside two transform calls, in a pass
 * that already runs every frame for everything on screen — and what that costs on a phone has
 * not been measured. So the extra is capped however much is on screen, and the rest are drawn
 * exactly as they always were.
 *
 * ⚠️ THE CAP IS "ABOUT", AND THE MOST IT EVER IS IS NOT THE NUMBER IN SWAY. The fade below lets
 * a few past the line: with a hundred and sixty on screen every one still moves at least a
 * little. That is the worst of it, and it falls back towards the budget as the screen fills —
 * the test counts them rather than trusting this.
 */
export const swayShare = (could: number): number => (could > SWAY.budget ? SWAY.budget / could : 1)

/**
 * How wide the fade between "sways" and "does not" is, against the square of the share.
 *
 * ⚠️ A FADE, BECAUSE A LINE POPS. The count on screen changes as you walk, so the share does,
 * and a hard cut-off would stop one stamp dead mid-lean every time another came into view. A
 * stamp past the line sways less and less instead.
 *
 * ⚠️ AND SQUARED SO THE FADE COSTS LITTLE WHERE IT MATTERS. Just over budget the fade is wide,
 * which is what keeps the step small when the hundred-and-twenty-first stamp arrives; on a
 * packed screen it has shrunk to a few stamps, so "about the budget" stays about the budget —
 * 124 of two thousand rather than the 150 a fade proportional to the share would hold for ever.
 * Half keeps every single arrival under 4 / SWAY.budget of anybody's lean with room to spare;
 * 0.4 is over by a hair, which is why the test sweeps it rather than trusting this.
 */
const SWAY_FADE = 0.5

/**
 * Where in its lean a stamp is right now: -1 to 1, or 0 for one the budget has not reached.
 *
 * ⚠️ WHO SWAYS IS A HASH OF WHERE IT STANDS, NOT "THE NEAREST HUNDRED AND TWENTY". Nearest
 * needs a selection over everything on screen every frame, and it changes its mind as you
 * walk, so the stamps at the boundary start and stop. A hash of the position picks the same
 * ones every frame and costs one sine.
 *
 * ⚠️ AND IT IS A DIFFERENT HASH FROM THE ONE THAT SETS THE PHASE. With one hash doing both,
 * the stamps chosen on a crowded screen are the ones whose number came out low — which is also
 * the ones whose phase came out low — so everything that moved would lean left together and
 * right together, a field breathing as one. That is the pulsing the park's own note rules out.
 */
export function swayOf(at: Spot, t: number, share = 1): number {
  if (!(share > 0)) return 0
  let gain = 1
  if (share < 1) {
    gain = 1 + (share - unit(at, 269.5, 183.3)) / (SWAY_FADE * share * share)
    if (!(gain > 0)) return 0
    if (gain > 1) gain = 1
  }
  return gain * Math.sin((t / SWAY.every + unit(at, 127.1, 311.7)) * TURN)
}

/**
 * How a stamp stands this frame, or null when it simply stands.
 *
 * ⚠️ NULL IS THE COMMON ANSWER AND THE CALLER MUST KEEP IT CHEAP. At rest the park draws a
 * stamp with the one plain drawImage it has always used — no transform set, none to put back —
 * so reduced motion, a stamp you are standing on and everything past the budget cost exactly
 * what they cost before this file existed.
 *
 * ⚠️ `held` IS FOR A STAMP SOMEBODY IS STANDING ON. The creature on top is drawn by something
 * else entirely and would not move with it, so a rug that squashed would leave its rider
 * hovering over where it had been.
 *
 * ⚠️ IT RINGS DOWN, AND THE ENVELOPE REACHES ZERO EXACTLY AT JOLT.time. The oscillation is the
 * rock; the envelope is what makes each swing smaller than the last and the ending invisible.
 * It starts at full squash, leaning the way the blow was going, because that is the frame the
 * eye reads as contact.
 *
 * @param tall the stamp's drawn height, in pet-heights
 * @param sway -1 to 1, from swayOf
 * @param into somewhere to write the answer, so a frame of these makes no garbage
 */
export function standOf(
  tall: number,
  jolt: Jolt | undefined,
  sway: number,
  held = false,
  into?: Stand,
): Stand | null {
  if (held || !(tall > 0)) return null
  /* a negative age or one that is not a number is not a rock: both comparisons are false */
  const u = jolt ? jolt.age / JOLT.time : -1
  const rocking = u >= 0 && u < 1
  const idle = sway > 0 || sway < 0 ? sway : 0
  if (!rocking && idle === 0) return null

  let lean = idle * Math.min(SWAY.lean, SWAY.reach / tall)
  let lost = 0
  if (rocking && jolt) {
    const ring = (1 - u) * (1 - u) * Math.cos(u * JOLT.swings * TURN)
    lost = Math.min(JOLT.squash, JOLT.give / tall) * ring
    lean +=
      Math.max(-1, Math.min(1, jolt.push || 0)) * Math.min(JOLT.lean, JOLT.throw / tall) * ring
  }
  const out = into ?? { lean: 0, sx: 1, sy: 1 }
  out.lean = lean
  out.sy = 1 - lost
  /* what it loses in height it gains in width, by half — enough to read as squashed
     rather than as shrunk */
  out.sx = 1 + lost / 2
  return out
}

/**
 * The transform that draws a stamp standing like that.
 *
 * ⚠️ A SHEAR ABOUT THE FOOT, NOT A ROTATION ABOUT ANYWHERE. Rotated, a wide stamp digs one
 * bottom corner into the ground and lifts the other off it; sheared, the whole bottom edge
 * stays on the line it was drawn on and only what is above it moves. With this set, the
 * caller draws the sprite with its bottom-middle at the origin: (-w/2, -h, w, h).
 *
 * ⚠️ THE CALLER MUST PUT THE OLD TRANSFORM BACK STRAIGHT AFTER. Everything else in the pass —
 * the next stamp's plain blit, the shadow under one you can stand on — assumes the plain
 * device-pixel transform, and one left set moves every stamp drawn after it.
 *
 * @param footX,footY the middle of the stamp's bottom edge, in CSS pixels
 */
export const stampMatrix = (
  s: Stand,
  footX: number,
  footY: number,
  dpr: number,
  into?: StampMatrix,
): StampMatrix => {
  const m = into ?? [1, 0, 0, 1, 0, 0]
  m[0] = dpr * s.sx
  m[1] = 0
  /* up the picture is negative y, so a positive lean has to push negative y to the right */
  m[2] = -dpr * s.lean
  m[3] = dpr * s.sy
  m[4] = dpr * footX
  m[5] = dpr * footY
  return m
}

/**
 * Age every rock, and forget the ones that are over.
 *
 * ⚠️ AGED BY dt, NOT STAMPED WITH A BIRTH TIME. The park's clock goes back to nought whenever
 * its loop restarts, and a rock that remembered "I began at 41.2" would then be waiting for a
 * clock reading 0.3 to pass 41.58. It would lean for ever.
 */
export function stepJolts(jolts: Map<Mark, Jolt>, dt: number): void {
  if (!jolts.size) return
  for (const [m, j] of jolts) {
    j.age += dt
    /* written this way round so an age that is not a number is over too */
    if (!(j.age < JOLT.time)) jolts.delete(m)
  }
}

/**
 * The bits a blow knocks off a stamp.
 *
 * ⚠️ NO Math.random, FOR THE REASON THE SPRAY TOOL GIVES: same input, same speckle. A puff
 * that cannot be reproduced is a puff no test can say anything about.
 *
 * ⚠️ THEY START WHERE THE BLOW MET THE PICTURE AND LEAVE THE WAY IT WAS GOING. `near` and
 * `away` together say where the blow came from, so the start is that point pulled inside the
 * picture — the near side when you are swinging from outside, level with you however tall it is,
 * and your own feet when you are standing on a rug. Then along `way` and always upward, so they
 * read as knocked loose rather than as dropped.
 *
 * ⚠️ AND NOTHING AT ALL ONCE THE AIR IS FULL. `already` is how many are flying; a stamp that
 * would take the count past MOTE.most sheds none, rather than a few — half a puff looks like a
 * different, smaller thing was hit.
 */
export function motesFrom(hit: Struck, ink: string, already = 0): Mote[] {
  const out: Mote[] = []
  if (already + MOTE.each > MOTE.most) return out
  const { mark, away, near, way } = hit
  /* screen-heights into pet-heights, the unit a mote lives in */
  const hw = mark.size / PARK_TALL
  const hh = (mark.half ?? mark.size) / PARK_TALL
  /* where the blow came from, brought in to 85% of the way out to a side if it is further than that */
  const inside = (v: number, h: number) => Math.max(-0.85 * h, Math.min(0.85 * h, v))
  const startX = inside((-away.x * near) / PARK_TALL, hw)
  const startY = inside((-away.y * near) / PARK_TALL, hh)
  /* spread ACROSS the way they are going, and small enough that none of them starts outside the
     picture, whichever way that is */
  const loose = Math.min(0.3, 0.15 * Math.min(hw, hh))
  const seed = mark.at.x * 127.1 + mark.at.y * 311.7 + away.x * 17.3 + away.y * 29.7
  for (let i = 0; i < MOTE.each; i++) {
    const fan = MOTE.each > 1 ? (i / (MOTE.each - 1)) * 2 - 1 : 0
    const go = 0.45 + 0.55 * grain(seed + i * 7.31)
    const lift = 0.6 + 0.4 * grain(seed + i * 3.17 + 1.9)
    out.push({
      from: mark.at,
      ox: startX - way.y * fan * loose,
      oy: startY + way.x * fan * loose,
      /* the fan only opens for a blow from above or below; from the side they already spread
         by speed, and a fan there would send some back the way the blow came */
      vx: MOTE.speed * (way.x * go + fan * 0.35 * (1 - Math.abs(way.x))),
      /* lift is never less than 0.6 and the push down the screen never more than 0.5 */
      vy: MOTE.speed * (way.y * go * 0.5 - lift),
      age: 0,
      ink,
    })
  }
  return out
}

/**
 * Age the motes and drop the spent ones — the SAME array, shortened.
 *
 * ⚠️ IN PLACE, BECAUSE THESE ARE THE ROOM'S OWN AND NOBODY ELSE HOLDS THEM. A fresh array of
 * fresh objects sixty times a second, for the half second after every hit, is garbage made to
 * keep a promise nothing here needs kept.
 */
export function stepMotes(motes: Mote[], dt: number): Mote[] {
  if (!motes.length) return motes
  let kept = 0
  for (const m of motes) {
    m.age += dt
    if (m.age < MOTE.life) motes[kept++] = m
  }
  motes.length = kept
  return motes
}

/**
 * What one frame of your blows does to the scenery: the stamps it reaches start rocking, and
 * each sheds its bits into the air. Writes into the two things it is handed and returns nothing.
 *
 * ⚠️ HERE RATHER THAN IN THE LOOP, SO THAT "NOT A PUFF A FRAME" CAN BE ASKED. A swing is live
 * for a dozen frames and this is called on every one of them, so what stops it shedding seventy
 * bits is that a stamp put in `jolts` by the first frame is not returned to the second — two
 * functions agreeing across frames, which neither can be asked about alone.
 */
export function stirUp(
  marks: readonly Mark[],
  swipe: Swipe | null,
  patches: readonly Patch[],
  jolts: Map<Mark, Jolt>,
  motes: Mote[],
): void {
  for (const hit of struck(marks, swipe, patches, jolts)) {
    jolts.set(hit.mark, { age: 0, push: hit.way.x })
    if (hit.mark.art) motes.push(...motesFrom(hit, inkOf(hit.mark.art), motes.length))
  }
}

/**
 * Where a mote is, in pet-heights from its stamp's middle.
 *
 * ⚠️ CLOSED FORM IN ITS AGE, NOT STEPPED. The same rule arcFrom states for a curving bolt: a
 * path that is accumulated drifts with the frame rate, so a phone at thirty frames a second
 * and a monitor at a hundred and forty-four would draw two different arcs for one puff.
 */
export const moteAt = (m: Mote, into?: { dx: number; dy: number }): { dx: number; dy: number } => {
  const out = into ?? { dx: 0, dy: 0 }
  out.dx = m.ox + m.vx * m.age
  out.dy = m.oy + m.vy * m.age + (MOTE.fall * m.age * m.age) / 2
  return out
}

/** the smallest a mote may be drawn, as a radius in CSS pixels */
const MOTE_LEAST = 1.5

/**
 * How big to draw a mote, as a radius in the canvas's own pixels.
 *
 * ⚠️ THE CANVAS IS 1280 WIDE ON EVERY SCREEN, SO ITS PIXELS ARE NOT THE SCREEN'S. On a phone it
 * is shown at about a quarter of that, so a mote sized from the creatures alone — a radius of
 * three and a half on the canvas — would be a radius of less than one on the glass. So there is
 * a floor, and it is a floor in the pixels somebody is looking at.
 *
 * @param wide,tall the canvas's own size, in its own pixels
 * @param shownWide how wide it is on the page, in CSS pixels
 */
export const moteRadius = (wide: number, tall: number, shownWide: number): number =>
  Math.max(MOTE.size * PARK_TALL * tall, (MOTE_LEAST * wide) / Math.max(1, shownWide))

/**
 * ⚠️ THE SAME PATTERN strokes.ts HOLDS A COLOUR TO, AND FOR ITS REASON: this string goes into
 * a canvas fillStyle on the machine of whoever walked into the map, and "an arbitrary string
 * from one person's data in another person's rendering call" is a sentence that should never
 * be true. It is also what leaves 'none' and 'rainbow' out without naming either.
 */
const INK = /^#[0-9a-f]{6}$/i
const BARE = '#ffffff'
const inks = new WeakMap<Drawing, string>()

/**
 * What colour the bits are: the ink the drawing used most.
 *
 * ⚠️ ITS OWN INK RATHER THAN THE SITE'S ACCENT. A canvas cannot read a CSS variable without
 * asking the page for its computed style, and motes in the picture's own colour read as bits
 * OF the thing — leaves off a tree, grit off a rock — which a theme colour never would.
 *
 * ⚠️ "MOST" IS POINTS × WIDTH × OPACITY, a stand-in for how much paper a stroke covered that
 * needs no canvas. It undercounts a bucket fill, which is stored as a point rather than as
 * the area it flooded; a tree that is an outline and a fill sheds the outline's colour.
 *
 * ⚠️ REMEMBERED PER DRAWING. It is asked on every hit, the answer cannot change — a palette
 * drawing is replaced, never edited — and the WeakMap lets go when the map does.
 */
export function inkOf(art: Drawing): string {
  const known = inks.get(art)
  if (known) return known
  const weight = new Map<string, number>()
  let best = BARE
  let most = 0
  for (const s of art.strokes) {
    /* the eraser's colour is whatever was loaded when it was picked up, and it puts none down */
    if (s.t === 'eraser' || !INK.test(s.c)) continue
    const c = s.c.toLowerCase()
    const w = (weight.get(c) ?? 0) + (s.p.length / 2) * s.w * s.a
    weight.set(c, w)
    if (w > most) {
      most = w
      best = c
    }
  }
  inks.set(art, best)
  return best
}
