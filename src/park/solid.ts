import type { Spot } from './walk'

/**
 * Things you cannot walk through.
 *
 * ⚠️ HEIGHT AND SOLIDITY ARE DIFFERENT ANSWERS TO DIFFERENT QUESTIONS, and keeping them apart
 * is most of the design. `rocks 0.5` is something you get ON TOP of — the park has had that
 * since ground.ts — and a wall is something you get STOPPED by. A place that was both would
 * have to decide what happens when you walk into it while standing higher than it, which is a
 * question nobody drawing a map wants to be asked.
 *
 * ⚠️ AND THIS IS WHAT SNEAKING WAS MISSING. notice.ts gave a boss an awareness state and the
 * note at the time said the only escapes were distance and waiting, because the park had
 * nothing to break line of sight with. A wall is the thing you hide behind, and it is the same
 * wall you cannot walk through — one shape doing both jobs, rather than a second invisible
 * layer that has to be kept in step with the visible one.
 *
 * ⚠️ A RECTANGLE, NOT A CIRCLE, AND THAT IS THE WHOLE REASON THIS FILE WAS REWRITTEN. Every
 * other place in the park is round, because every other place is a blob of scenery — but a
 * wall is long and thin by nature, and a Place carries a centre and a WIDTH. Drawn as a tall
 * narrow hedge, that became a small circle with the height thrown away: measured in the park,
 * a creature held against it for 1.4 seconds and then simply walked round the end of something
 * that looked like it reached the whole way. The box somebody drew IS the wall.
 *
 * ⚠️ IN WORLD UNITS, unlike the round places. An axis-aligned box stays axis-aligned however
 * the field is stretched, so there is no aspect to correct for here — the 16:10 conversion the
 * circles need exists because a circle in world units is an ellipse on screen, and a rectangle
 * is a rectangle either way.
 *
 * ⚠️ PURE, and the walls are handed in. It does not know about the world, which is what lets
 * the whole of it be checked with a list of boxes and no browser.
 */

/** the box somebody drew, in world units across the whole park */
export type Wall = { x0: number; y0: number; x1: number; y1: number; name: string }

/**
 * How much of a drawn place is actually solid.
 *
 * ⚠️ THE SAME TWO THIRDS groundAt STANDS ON. A place's size is how big it LOOKS, and the part
 * with substance is the middle of it — a creature stopped a full radius out from a soft-edged
 * blob is a creature stopped by nothing visible.
 */
export const SOLID = 0.66

/** the gap left between a creature and a wall, so it rests against one rather than inside it */
const SKIN = 0.0015

/**
 * Shrink a drawn box to the part that actually stops you.
 *
 * ⚠️ AND `keep` IS 1 FOR ANYTHING SOMEBODY DREW. SOLID is the right answer for the
 * park's own landmarks, which are soft-edged blobs: a creature stopped a full radius out from a
 * smudge is a creature stopped by nothing visible. A stamped drawing is not a smudge — it has
 * an outline, and the picture IS the shape — so taking a third of it away is a wall you can
 * walk around the edges of, which is exactly how it was reported. The header above already
 * claims "the box somebody drew IS the wall"; for stamps it was not, until this argument.
 */
export const wallOf = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  name: string,
  keep: number = SOLID,
): Wall => {
  const mx = (x0 + x1) / 2
  const my = (y0 + y1) / 2
  const hw = ((x1 - x0) / 2) * keep
  const hh = ((y1 - y0) / 2) * keep
  return { x0: mx - hw, y0: my - hh, x1: mx + hw, y1: my + hh, name }
}

/** Is this spot inside something solid? */
export function inWall(s: Spot, walls: Wall[]): Wall | null {
  for (const w of walls) if (s.x > w.x0 && s.x < w.x1 && s.y > w.y0 && s.y < w.y1) return w
  return null
}

/**
 * How close to an edge still counts as being on it.
 *
 * ⚠️ FAR SMALLER THAN SKIN, AND THAT IS THE ONLY THING IT HAS TO BE. A creature resting against
 * a wall stands a whole SKIN off it, so nothing that is honestly outside is ever this close.
 */
const HAIR = 1e-9

/**
 * The wall this spot cannot get out of by being pushed: the one it is inside, or one of the
 * walls it sits between.
 *
 * ⚠️ `inWall` ASKS ABOUT ONE BOX AT A TIME, AND A PAINTED ZONE IS MANY BOXES TOUCHING. Its
 * test is strict, so a spot exactly on the line where two boxes meet is inside neither of them
 * and `inWall` calls it open ground, with wall on every side of it. That is not a rare place
 * to be: zone edges fall on a grid, and 0.5 is on that grid in both directions, so a creature
 * that starts in the middle of a map and walks straight is walking along a grid line.
 *
 * It mattered twice. Coming from outside, such a line was a way IN: a creature walked through a
 * zone along the join between two of its boxes. And once slideAround lets a buried creature
 * walk, a spot it does not recognise as buried is a spot where that rule stops working
 * part-way out.
 *
 * So the four corners round the spot are asked as well. Wall on all four is wall all round.
 */
function wallAt(s: Spot, walls: Wall[]): Wall | null {
  const hit = inWall(s, walls)
  if (hit) return hit
  const near = inWall({ x: s.x - HAIR, y: s.y - HAIR }, walls)
  if (!near) return null
  if (!inWall({ x: s.x + HAIR, y: s.y - HAIR }, walls)) return null
  if (!inWall({ x: s.x - HAIR, y: s.y + HAIR }, walls)) return null
  if (!inWall({ x: s.x + HAIR, y: s.y + HAIR }, walls)) return null
  return near
}

/**
 * Where you actually end up, having tried to walk from `from` to `to`.
 *
 * ⚠️ OUT BY THE NEAREST EDGE, which is what makes it slide. Pushing out along the shortest way
 * free means walking into a wall face-on stops you dead in that axis and leaves the other one
 * untouched — so holding two keys against a wall still moves you along it, which is what a
 * hand on a keyboard expects. Refusing the move outright instead makes both keys stop working
 * the moment one of them is blocked.
 *
 * ⚠️ AND IT RESOLVES MORE THAN ONCE, because two boxes can overlap and being pushed out of one
 * can push you into the next. Three passes covers any corner somebody can draw and is bounded,
 * which matters in a function that runs every frame for every creature.
 *
 * ⚠️ SOMEBODY ALREADY INSIDE A WALL WALKS, AND THIS USED TO SAY THEY STAY PUT. The last line
 * of this function was "three pushes and still inside something: stay where you were", and the
 * reason given is still the rule: a creature that does not move is recoverable, one that
 * teleports is not. What it did not allow for is where "where you were" is. zoneWalls turns a
 * painted zone into boxes that TOUCH, so the nearest way out of one is into the next, three
 * pushes go back and forth across the join, and a creature that begins inside a zone is handed
 * back its own position every frame for ever. Asked of a real painted map (live playtest on
 * build 177d306, 22 Dec 2026): from the middle of each of its 30 boxes, 18 could not move in
 * any direction and the other 12 were stuck in one or three. Jumping and swinging still worked,
 * so it was reported as the movement keys being broken.
 *
 * So the rule is now in two halves, and the half that was kept is the one the old note argued
 * for. From OUTSIDE you are pushed out, or you stay where you were, and either way you never
 * end up in a wall. That includes the join between two boxes, which used to be a way in (see
 * wallAt). From INSIDE, the step you asked for is the step you get, so you can walk out, and
 * nothing moves you anywhere you did not ask to go. No pop to the nearest edge: that was the
 * teleport.
 *
 * ⚠️ WHICH MAKES "NEVER PUT ANYBODY IN A WALL" EVERY MOVER'S JOB, WHERE IT USED TO BE THIS
 * FUNCTION'S ALONE. A creature that is put inside a wall can now cross it, so the old rule was
 * holding up something nobody had written down: a roll and a lunging swing shift a creature
 * without asking the walls at all, and what kept them out was the next frame's walk finding the
 * creature inside and pushing it back. With the push gone, one roll at any wall, a stamped hedge
 * as much as a painted zone, went in and walked out the far side; and a spot inside a box is
 * one a boss cannot see, or see out of: a boss called out onto a stamped hedge stood in the
 * middle of it and never noticed anybody. So there are two rules now where there was one. What
 * MOVES a creature without walking it goes through `carried` below. What PUTS one down (a start
 * point, a boss stamped or called, somebody joining a fight) asks clearOf first. What is left
 * is a map that is paint from edge to edge, and a wall that arrives over somebody already
 * standing there.
 *
 * ⚠️ A STEP AT A TIME, AND NO STEP LONGER THAN HALF THE THINNEST WALL. Only where a step ends is
 * asked about, so one that is longer than that can end past the middle of a wall, whose nearest edge
 * is then the far one, or clean on the other side. A roll is up to 14 pixels a frame at sixty frames
 * a second, and a stamped fence can be 7 pixels tall: it went through on a fast machine, and through
 * one of 44 on a slow one.
 */
export function slideAround(from: Spot, to: Spot, walls: Wall[]): Spot {
  if (!walls.length) return to
  const steps = Math.ceil(Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) / STEP)
  const dx = (to.x - from.x) / steps
  const dy = (to.y - from.y) / steps
  let at = from
  let turned = false
  for (let i = 1; i < steps; i++) {
    const next = { x: at.x + dx, y: at.y + dy }
    const got = pushedOut(at, next, walls)
    if (got !== next) turned = true
    at = got
  }
  /* the last one is to where it was asked to go, and not to the sum of the steps, unless a wall has
     had a say in it */
  return pushedOut(at, turned ? { x: at.x + dx, y: at.y + dy } : to, walls)
}

/**
 * The longest step slideAround takes: 3 pixels down the map and 4.8 across. The thinnest stamp there
 * can be is 6.8 tall: half a creature wide, shrunk by the map maker's scatter, and five times as wide
 * as it is tall, which is the most readDrawing keeps. Across, the same one is 34.
 */
const STEP = 0.001

/** One step of it, which is the whole rule above for a move too short to miss a wall. */
function pushedOut(from: Spot, to: Spot, walls: Wall[]): Spot {
  let hit = wallAt(to, walls)
  if (!hit) return to
  /* already in one: let the step through, so the way out is to walk — see above */
  if (wallAt(from, walls)) return to
  let at = to
  for (let pass = 0; pass < 3 && hit; pass++) {
    /* how far it is to each way out, and take the shortest */
    const left = at.x - hit.x0
    const right = hit.x1 - at.x
    const up = at.y - hit.y0
    const down = hit.y1 - at.y
    const least = Math.min(left, right, up, down)
    if (least === left) at = { ...at, x: hit.x0 - SKIN }
    else if (least === right) at = { ...at, x: hit.x1 + SKIN }
    else if (least === up) at = { ...at, y: hit.y0 - SKIN }
    else at = { ...at, y: hit.y1 + SKIN }
    hit = wallAt(at, walls)
  }
  /* three pushes and still inside something: stay where you were rather than end up somewhere
     nobody asked for. `from` is outside every wall here, so this is still a stop and never a trap */
  return hit ? from : at
}

/**
 * A creature that was moved by something other than walking, held to the same walls.
 *
 * ⚠️ FOR THE ROLL AND FOR A SWING THAT CARRIES ITS OWNER, which are the two things in the park
 * that shift a creature without walking it. Each works out where it would like the creature to
 * be and knows nothing about walls, and neither should: stepDodge and `driven` are in strike.ts,
 * which is a fight and not a map. So the room hands the answer here, exactly as it hands a walk
 * to slideAround, and for the reason slideAround's last note gives.
 *
 * ⚠️ EVERYTHING BUT THE POSITION IS THE MOVER'S OWN, AND IS KEPT. A roll stopped by a hedge is
 * still a roll: its clock runs down, it is still the moment you cannot be hit, and it ends when
 * a roll ends. Handing back the creature from before the step would stop that clock, and a roll
 * that never ends is a creature nothing can hurt.
 *
 * ⚠️ AND NOTHING THAT DID NOT MOVE IS ASKED. This runs every frame for you and for the boss,
 * and on nearly all of them nobody is rolling or lunging.
 *
 * @param from where it was before this move, which is what decides whether a wall may stop it
 * @param to the creature as the move left it
 */
export function carried<T extends Spot>(from: Spot, to: T, walls: Wall[]): T {
  if (to.x === from.x && to.y === from.y) return to
  const at = slideAround(from, to, walls)
  return at === to ? to : { ...to, x: at.x, y: at.y }
}

/**
 * How close to a house you have to be to be leaning on it: 9.6 pixels across and 12 down.
 *
 * ⚠️ MORE THAN A SKIN AND LESS THAN A STEP BACK. A wall leaves you a SKIN off it, 7.2 pixels across and
 * 4.5 down. Any further out than this is the street: a strip a creature deep took people through a door
 * they were walking past, and a map that starts you at the foot of its house started you on the door,
 * which does not open until you have been off it.
 */
const LEAN: Spot = { x: 0.002, y: 0.004 }

/** Is this spot inside a box, or no more than this far outside it? */
const reaches = (w: Wall, s: Spot, x: number, y: number): boolean =>
  s.x > w.x0 - x && s.x < w.x1 + x && s.y > w.y0 - y && s.y < w.y1 + y

/**
 * Is it solid all the way from a door to the picture somebody is leaning on?
 *
 * ⚠️ THE ONE IN FRONT IS NOT ALWAYS THE ONE THE DOOR IS IN. A hedge is stamps in rows, and the nearest
 * row is what stops you. Pictures that touch are one thing to walk up to, and touching is a gap that
 * nobody can stand in: a wall keeps you a SKIN off it, so between two of them that is two.
 */
function oneThing(door: Spot, leant: Wall, solids: Wall[]): boolean {
  const dx = Math.min(Math.max(door.x, leant.x0), leant.x1) - door.x
  const dy = Math.min(Math.max(door.y, leant.y0), leant.y1) - door.y
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / STEP)
  for (let i = 0; i <= steps; i++) {
    const along = steps ? i / steps : 0
    const here = { x: door.x + dx * along, y: door.y + dy * along }
    if (!solids.some((w) => reaches(w, here, SKIN, SKIN))) return false
  }
  return true
}

/**
 * Which door somebody standing here is at, if they are at one: the nearest, when it is more than one.
 *
 * ⚠️ A DOOR DRAWN ON THE FRONT OF A HOUSE IS INSIDE THE HOUSE. A solid picture keeps you out at its
 * edge, so its middle is somewhere nobody can get to. That was hidden while a stamp's wall was five
 * eighths as tall as its picture was wide: you walked in over the foot of the house and up to the door.
 * So it is opened from its own ring, as any door is, and by leaning on the house level with it.
 *
 * ⚠️ ON EACH SIDE NEAR ENOUGH TO IT, rather than the nearest one: a door near the foot of a narrow tower
 * is nearer to its sides, and the foot is where anybody would try it.
 *
 * ⚠️ AND NEAR ENOUGH, FROM THE FOOT OR THE TOP, GROWS WITH THE HOUSE. The middle of a drawn door is a
 * fifth of the way up however big the house is stamped, and the biggest is twenty-four creatures wide.
 *
 * @param solids the stamped pictures you cannot walk through, and not the painted zones: a zone is many
 *   boxes touching, so the side of the one a door is in may be nowhere near the edge of the paint
 * @param near how far in from any side a door may always be and open from there, across and down
 */
export function doorAt<D extends { at: Spot; wide: number }>(
  s: Spot,
  doors: D[],
  solids: Wall[],
  near: Spot,
): D | null {
  const far = (d: D) => Math.hypot(d.at.x - s.x, d.at.y - s.y)
  const leant = solids.filter((w) => reaches(w, s, LEAN.x, LEAN.y))
  const leaning = ({ at, wide }: D): boolean =>
    leant.some((w) => {
      const deep = Math.max(near.y, (w.y1 - w.y0) / 3)
      const under = Math.abs(s.x - at.x) < wide / 2
      const level = Math.abs(s.y - at.y) < wide / 2
      const within = (depth: number, most: number) => depth >= 0 && depth <= most
      return (
        ((under && s.y <= w.y0 && within(at.y - w.y0, deep)) ||
          (under && s.y >= w.y1 && within(w.y1 - at.y, deep)) ||
          (level && s.x <= w.x0 && within(at.x - w.x0, near.x)) ||
          (level && s.x >= w.x1 && within(w.x1 - at.x, near.x))) &&
        oneThing(at, w, solids)
      )
    })
  let on: D | null = null
  for (const d of doors)
    if ((far(d) < d.wide / 2 || leaning(d)) && (!on || far(d) < far(on))) on = d
  return on
}

/** the most spots clearOf will try before it settles for the best it has found */
const CLEAR_TRIES = 20000

/**
 * The nearest spot that is clear of every wall. The same spot, when it already is.
 *
 * ⚠️ FOR PUTTING SOMEBODY DOWN, NEVER FOR MOVING THEM. slideAround will not shift a creature it
 * did not ask to move, and this does not change that: it is asked once, about a spot, before
 * anybody is standing on it. A map's start can be inside a painted zone, and the maker hides
 * the zone while the start is being placed, so it is an easy thing to do by accident. Beginning
 * beside the zone is what was meant. The same goes for a boss, which is set down at a stamp or
 * at the nearest landmark, and for somebody joining a fight: see putDown in ParkRoom.tsx.
 *
 * ⚠️ THE ANSWER IS ALWAYS ON A LINE SOMEBODY DREW. The nearest open spot to somewhere inside a
 * pile of boxes is either straight out through an edge or at a corner where two edges meet, so
 * the only places worth trying are the spots whose x is yours or an edge's and whose y is yours
 * or an edge's. Each edge is tried a SKIN outside itself, which is where slideAround would
 * have left you resting against it.
 *
 * ⚠️ NEAREST AS SEEN, WHICH IS WHAT `across` IS FOR. A wall is a box in world units and the
 * world is not square on screen: one unit across is `across` times as long, to look at, as one
 * unit down. Measured in plain world units a start would leave sideways when the top was
 * nearer. It is handed in so this file can go on not knowing the shape of the field.
 *
 * ⚠️ AND IT GIVES UP, BECAUSE A MAP IS READ FROM STORAGE. zoneWalls allows eight hundred boxes
 * and a zone can cover the whole map. After CLEAR_TRIES spots it returns the best it has, or
 * the spot it was asked about if it has found nothing. That is a creature inside a wall, which
 * slideAround lets walk.
 *
 * @param across how many times longer one unit of x is than one unit of y, on screen
 * @param room if given, the answer stays inside it
 */
export function clearOf(
  at: Spot,
  walls: Wall[],
  across = 1,
  room?: { x0: number; y0: number; x1: number; y1: number },
): Spot {
  if (!walls.length || !wallAt(at, walls)) return at
  const xs = new Set([at.x])
  const ys = new Set([at.y])
  for (const w of walls) {
    xs.add(w.x0 - SKIN).add(w.x1 + SKIN)
    ys.add(w.y0 - SKIN).add(w.y1 + SKIN)
  }
  if (room) {
    xs.add(room.x0).add(room.x1)
    ys.add(room.y0).add(room.y1)
  }
  const farX = (x: number) => Math.abs(x - at.x) * across
  const farY = (y: number) => Math.abs(y - at.y)
  /* nearest first on each axis, so both loops can stop the moment they cannot do better */
  const byX = [...xs].sort((a, b) => farX(a) - farX(b))
  const byY = [...ys].sort((a, b) => farY(a) - farY(b))
  let best = at
  let bestFar = Infinity
  let tries = 0
  for (const x of byX) {
    const dx = farX(x)
    if (dx >= bestFar) break
    if (room && (x < room.x0 || x > room.x1)) continue
    for (const y of byY) {
      const far = Math.hypot(dx, farY(y))
      if (far >= bestFar) break
      if (room && (y < room.y0 || y > room.y1)) continue
      if (++tries > CLEAR_TRIES) return best
      const s = { x, y }
      if (wallAt(s, walls)) continue
      best = s
      bestFar = far
      break
    }
  }
  return best
}

/**
 * Can something at `a` see something at `b`, or is there a wall between them?
 *
 * ⚠️ THE SLAB TEST, which is the standard way to put a segment against a box and the only one
 * that gets the ends right. A wall blocks sight when the line between two creatures passes
 * THROUGH it — not when it is merely near, and not when it is behind either of them, which is
 * why the overlap is clamped to the segment rather than taken on the infinite line.
 *
 * ⚠️ AND IT IS THE SAME BOXES THEY WALK INTO. A map where you can hide behind something you
 * can also walk through, or be seen through something you cannot, is a map that has two ideas
 * of where its walls are.
 */
export function canSee(a: Spot, b: Spot, walls: Wall[]): boolean {
  if (!walls.length) return true
  const dx = b.x - a.x
  const dy = b.y - a.y
  /* ⚠️ NOTHING CAN BE BETWEEN TWO THINGS IN THE SAME PLACE. Without this the slab test
     reads a zero-length segment as parallel to both pairs of edges and, for a point inside a
     box, concludes the box is in the way of itself. */
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return true
  for (const w of walls) {
    let near = 0
    let far = 1
    let missed = false
    for (const [p, d, lo, hi] of [
      [a.x, dx, w.x0, w.x1],
      [a.y, dy, w.y0, w.y1],
    ] as Array<[number, number, number, number]>) {
      if (Math.abs(d) < 1e-9) {
        /* parallel to this pair of edges: either it is between them or it never crosses */
        if (p <= lo || p >= hi) {
          missed = true
          break
        }
        continue
      }
      const t0 = (lo - p) / d
      const t1 = (hi - p) / d
      near = Math.max(near, Math.min(t0, t1))
      far = Math.min(far, Math.max(t0, t1))
      if (near > far) {
        missed = true
        break
      }
    }
    if (!missed && near <= far) return false
  }
  return true
}
