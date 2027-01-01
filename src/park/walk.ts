import type { Drawing } from '../draw/strokes'
import { PET_TALL } from '../pets/play'

/**
 * Walking about a park, seen from above.
 *
 * ⚠️ A SIBLING OF play.ts, NOT A REUSE OF IT. The platformer's step is the right shape for a
 * side-on world and the wrong one for this: there is no gravity here, no jump, no ledge and no
 * floor, and "up" is a direction you walk rather than one you fall from. Sharing stepBody would
 * have meant a gravity of zero, a jump nobody presses and a ledge list that is always empty —
 * a function pretending to be two functions. What they DO share is the unit and the feel: 0–1
 * across and down, speeds in world-widths per second, the same acceleration-and-drag shape, so
 * a creature walking here moves like the same creature walking there.
 *
 * ⚠️ PURE, LIKE ITS SIBLINGS, because requestAnimationFrame never fires in the browser pane —
 * and because this one has a second reason: everything here also has to run against positions
 * that arrived over a network, from a person on another machine at an unknown moment. Being
 * able to ask "where is this peer, 140ms after their last packet" without a browser is what
 * makes that testable at all.
 */

export type Spot = { x: number; y: number }

export type Walker = {
  x: number
  y: number
  vx: number
  vy: number
  /** -1 left, 1 right — the last way it actually moved, so a still creature keeps facing */
  facing: number
  /** true while it is actually going somewhere, for the run cycle */
  moving: boolean
}

/** the four directions, as distinct from the bookkeeping a Steer also carries */
export type Way = 'left' | 'right' | 'up' | 'down'

export type Steer = {
  left: boolean
  right: boolean
  up: boolean
  down: boolean
  /**
   * Which way you pressed MOST RECENTLY on each axis, when both are held.
   *
   * ⚠️ BECAUSE "BOTH HELD" USED TO MEAN "STAND STILL", AND THAT IS HOW A STUCK KEY HIDES. The
   * wish was (right ? 1 : 0) - (left ? 1 : 0), so anything that leaves one key latched true —
   * a keyup lost to a focus change, a pad button stranded by a pointer that never came back, a
   * browser that reports a letter in a different case than it pressed it — makes the OPPOSITE
   * direction silently stop working, with no other symptom to go on. Reported exactly that way:
   * "a movement direction will stop working... cant recreate easily".
   *
   * ⚠️ AND LAST PRESS WINS IS WHAT ACTION GAMES DO ANYWAY. Rolling your fingers from one
   * direction into the other should turn you round, not stop you dead, which matters more the
   * closer this gets to the game it is trying to be. So this is not only a guard against a bug
   * nobody could reproduce: it is how the controls should have read in the first place, and it
   * happens to make the whole class of latched-key faults impossible to feel.
   */
  lastX?: 'left' | 'right'
  lastY?: 'up' | 'down'
}

export const STILL: Steer = { left: false, right: false, up: false, down: false }

/**
 * Which way a steer is actually asking to go, with opposites resolved.
 *
 * ⚠️ ONE FUNCTION, BECAUSE THE WALK AND THE AIM BOTH ASKED. Each wrote the subtraction out for
 * itself, so resolving it in one of them would have meant walking left while aiming right — and
 * the aim is the thing every swing and every cast is thrown along.
 *
 * ⚠️ WITH NO HISTORY IT IS EXACTLY WHAT IT WAS, so a caller that never records a press — the
 * dummy, a peer, anything built from STILL — stands still with both held, as before.
 */
export const wishOf = (s: Steer): { wx: number; wy: number } => ({
  wx:
    s.left && s.right
      ? s.lastX === 'right'
        ? 1
        : s.lastX === 'left'
          ? -1
          : 0
      : (s.right ? 1 : 0) - (s.left ? 1 : 0),
  wy:
    s.up && s.down
      ? s.lastY === 'down'
        ? 1
        : s.lastY === 'up'
          ? -1
          : 0
      : (s.down ? 1 : 0) - (s.up ? 1 : 0),
})

/**
 * ⚠️ THE CORRECTION WAS THE WRONG WAY ROUND, and it was reported as walking through quicksand
 * going up and down. The field is 16:10, so one unit of y is a SHORTER distance on screen than
 * one unit of x — which means the same number moves you visibly SLOWER up the screen, not faster.
 * The old note here reasoned that out backwards and then slowed y by a further 0.62 on top, so
 * north ended up about two and a half times slower than east to look at.
 *
 * So the number is built rather than picked. `aspect` undoes the shape of the box; the 0.82 is
 * the part that is a choice — a little slower up and down still reads as a field you are looking
 * down at rather than a flat grid, and it is gentle enough not to feel like being held back.
 */
const ASPECT = 16 / 10

/**
 * How big the park is, and what one screenful of it is.
 *
 * ⚠️ A POSITION IS STILL 0–1, AND THAT IS THE WHOLE REASON THIS NEEDED NO NEW PROTOCOL. Growing
 * the world could have meant zone ids on the wire and a relay that knows about them; instead
 * 0–1 simply stops meaning "across the screen" and starts meaning "across the park". Every
 * message, every clamp and every validator is untouched, and an old client and a new one
 * disagree about the size of the world rather than about how to talk.
 *
 * ⚠️ AND ONE WORLD RATHER THAN ROOMS YOU STEP BETWEEN. Screen-to-screen zones are the easier
 * thing to build and the wrong thing for a park: the point of the place is seeing who is about,
 * and zones hide everybody who is not in yours. A camera keeps them on the map even when they are
 * off the edge of your window.
 */
export const PARK = {
  /** how many screenfuls the world is, across and down */
  across: 3,
  down: 3,
  /** a creature stands this tall on screen; the park's bounds keep its feet on the grass */
  tall: PET_TALL,
}

/** One screenful, in world units. */
export const VIEW = { w: 1 / PARK.across, h: 1 / PARK.down }

/**
 * Places in the park, so that nine screens of grass are somewhere rather than anywhere.
 *
 * ⚠️ A WORLD WITH NO LANDMARKS IS A WORLD WITH NO REASON TO GO ANYWHERE. The park has been
 * three screens by three since it grew, and every one of them looks exactly like the others —
 * so "the park is big" has only ever meant "the walk is long". You cannot arrange to meet
 * anybody, you cannot say where you found something, and the little map is nine identical
 * squares with dots on it. This is the first half of the thing asked for as map making and an
 * exploration game: before anywhere can be interesting, somewhere has to be distinguishable.
 *
 * ⚠️ A FIXED TABLE, NOT A SEED, because everybody has to be standing in the same park. A
 * generated layout would need the seed on the wire and agreement about the generator; a list
 * in the code is the same park on every machine for nothing, and it can be edited by hand the
 * day somebody wants to move the pond.
 *
 * ⚠️ AND THEY DECIDE NOTHING. No collision, no bonus, no spawn rule — a landmark that changed
 * the fight would be a fight you have to learn the map to win, and the map is supposed to be
 * the friendly part. They are here to be pointed at.
 */
export type Mark = {
  /** where it sits, in world units across the whole park */
  at: Spot
  /**
   * How big it is: a RADIUS, in screen-heights — for a stamp, half the WIDTH of its picture
   * (see placesOf in mapDoc.ts, the one place a saved width becomes this).
   *
   * ⚠️ NOT ONLY A PICTURE'S SIZE, WHICH IS WHAT THIS USED TO SAY. The drawing reads it, and so
   * does markAt in world.ts, which is how the park knows which place you are standing at, and
   * so does stir.ts, where it is how near a swing or a cast has to land to rock a stamp. None
   * of those is the fight — a landmark still decides nothing.
   */
  size: number
  /**
   * Half its HEIGHT, in the same screen-heights, when that is not the same as half its width.
   *
   * ⚠️ ONLY A STAMP CARRIES ONE, AND LEFT OFF MEANS ROUND. A picture has a shape of its own; the
   * park's five mounds and an old map's named layers do not, and are as tall as they are wide.
   */
  half?: number
  /**
   * ⚠️ `flat` IS FOR DRAWN MAPS. The built-in park has four kinds and uses all of them;
   * a map somebody drew can name a layer anything, and a place whose name matches none of the
   * words is still a place — it has a position, a size and a name you can say. Drawing it as
   * a clearing instead would quietly tell somebody their `courtyard` was a ring.
   */
  kind: 'pond' | 'grove' | 'ring' | 'rocks' | 'wall' | 'flat'
  name: string
  /**
   * The picture to draw instead of a coloured mound, when there is one.
   *
   * ⚠️ OPTIONAL, BECAUSE THE BUILT-IN PARK HAS NONE. Its five landmarks are CSS gradients
   * and should stay that way — they are the same five on everybody's screen and a shared park
   * that shipped five canvases per frame to draw scenery nobody chose would be paying for a
   * choice it does not offer. A stamped map is the opposite: the picture IS the choice, and a
   * rock somebody drew showing up as a generic mound is the feature not happening.
   */
  art?: Drawing
}

export const MARKS: Mark[] = [
  { at: { x: 0.22, y: 0.26 }, size: 0.34, kind: 'pond', name: 'the pond' },
  { at: { x: 0.76, y: 0.2 }, size: 0.3, kind: 'grove', name: 'the little wood' },
  { at: { x: 0.5, y: 0.52 }, size: 0.26, kind: 'ring', name: 'the ring' },
  { at: { x: 0.18, y: 0.78 }, size: 0.24, kind: 'rocks', name: 'the rocks' },
  { at: { x: 0.82, y: 0.74 }, size: 0.28, kind: 'grove', name: 'the far trees' },
]

/**
 * ⚠️ "WHICH PLACE AM I AT" AND "WHICH IS NEAREST" LIVE IN world.ts, NOT HERE, and they
 * used to live in both. They read a list of places, and the park you are standing in may be a
 * drawing rather than MARKS — so a copy beside the built-in table is a copy that answers about
 * the built-in park forever. The move was made and the originals were left behind for three
 * commits, unimported, which is exactly the drift world.ts's own note warns about.
 */

/**
 * ⚠️ BUILT FROM THE SHAPE OF THE WORLD, not picked. Equal speed on SCREEN needs the vertical to
 * be multiplied by (across/down) × the screen's own aspect — and the 0.82 is the only part that
 * is a choice: a little slower up and down still reads as a field you are looking down at.
 */
export const SQUASH = (PARK.across / PARK.down) * ASPECT * 0.82

/**
 * ⚠️ IN SCREENFULS A SECOND, NOT WORLD UNITS. Written in world units these numbers would mean
 * something different every time the park changed size — a walk across one screen would take three
 * times as long the moment the world became three screens wide, which is the version of "bigger"
 * that just means "slower". Everything here is converted at the point of use.
 */
export const TUNE = {
  /**
   * ⚠️ 0.212, DOWN FROM 0.38, BECAUSE THE CREATURE GOT SMALLER — twice, in step with it. This is screenfuls a second and
   * PARK_TALL is what a creature stands in a screen, so the two together decide the only pace
   * a hand can feel: body-lengths a second. Zooming out from 0.8 to 0.52 without touching this
   * would have left the same creature crossing its own length half again as fast as before —
   * a smaller, twitchier thing rather than a wider view of the same one.
   */
  speed: 0.212,
  /**
   * ⚠️ THERE WAS NO WEIGHT AND THAT IS MOST OF WHAT "IT DOES NOT FEEL SMOOTH" MEANT. At 3.4
   * and 6.5 a creature reached top speed in 0.104s and stopped dead in 0.058s, sliding 0.09 of
   * its own body length — which is not movement with mass, it is a sprite being teleported
   * about by the keys. Evan, comparing it to SUPERVIVE: "there is some weight and solid
   * movement to the player".
   *
   * ⚠️ MEASURED IN BODY-LENGTHS, not in the numbers themselves, because the numbers are in
   * screenfuls a second and mean nothing to a hand. At 1.9 and 2.6 it takes 0.188s to get going
   * and 0.146s to stop, sliding a quarter of its own length — enough to feel the thing you are
   * steering, short of the ice that makes a fight unfair. scripts/park-feel.py prints the row.
   *
   * ⚠️ AND THEY SCALE WITH `speed`, WHICH IS EASY TO MISS. Time to top is speed/accel, so
   * zooming the park out and dropping the speed from 0.38 to 0.25 quietly shortened the ramp
   * from 0.188s to 0.125s and handed back a third of the weight that had just been added.
   * These two came down by the same fraction to hold the TIMES, because a time is what a hand
   * feels — the raw numbers are screenfuls a second squared and feel like nothing at all.
   */
  accel: 1.06,
  drag: 1.45,
  /** below this it is standing still, not creeping */
  quiet: 0.012,
}

export const restingWalker = (x = 0.5, y = 0.6): Walker => ({
  x,
  y,
  vx: 0,
  vy: 0,
  facing: 1,
  moving: false,
})

/**
 * Keep a creature inside the park.
 *
 * ⚠️ MARGINS ARE A FRACTION OF A SCREEN, converted — an inset in world units would be three
 * times as generous in a three-screen park as it was in a one-screen one.
 *
 * ⚠️ EXPORTED because walking is no longer the only thing that moves a creature: an attack
 * can carry its owner forward now (see Attack.drive), and a second way to move with its own idea
 * of where the edges are is a second way to end up outside them.
 */
export const holdInPark = (x: number, y: number): Spot => {
  const padX = 0.03 * VIEW.w
  return {
    x: Math.max(padX, Math.min(1 - padX, x)),
    y: Math.max(PARK.tall * 0.6 * VIEW.h, Math.min(1 - 0.03 * VIEW.h, y)),
  }
}

/**
 * One step.
 *
 * ⚠️ EIGHT WAYS, AND A DIAGONAL IS NOT FASTER — WHICH TOOK TWO GOES. Pressing two keys adds
 * two full-speed vectors, and that is how every naive top-down game ends up with a diagonal 41%
 * quicker than any straight line: the one bug in this genre everybody ships once. Normalising
 * the wish is the standard answer to it and it is only HALF the answer, which is the part this
 * shipped without for a long time. The normalised wish reached the ACCELERATION and the speed
 * CAP stayed the full `top` on each axis — so both axes ramped up more gently and then arrived
 * at full speed anyway. Measured before the fix: 0.4387 screen-heights a second diagonally
 * against 0.3392 straight, 1.29x. A diagonal was slower to get going and then faster, which is
 * not a shape anybody designs.
 *
 * ⚠️ SO THE CAP IS THE WISH TOO, and what that lands on is the ellipse SQUASH already
 * describes rather than a circle. Across is 1.0, up and down is 0.82 because that is the choice
 * SQUASH records, and a diagonal is hypot(0.707, 0.82 × 0.707) = 0.914 — between the two, and
 * quicker than no single key can manage in that direction. The alternative reading, "every
 * direction is the same speed on screen", is one line from here and was not taken: it would make
 * walking north 22% FASTER than it is today, retiring a deliberate choice with its own note
 * above, to fix a bug about diagonals.
 *
 * ⚠️ AND IT BLEEDS INTO THE CAP RATHER THAN SNAPPING TO IT. Turning a full-speed run into
 * a diagonal drops that axis's cap by 29% in one frame, and a hard clamp would take the speed
 * off instantly — a hitch you feel every time you add a second key, which is most of the time.
 * `pull` walks it down at the drag rate instead, which takes about 43ms.
 *
 * @param dt seconds, clamped for the same reason play.ts clamps it: a backgrounded tab hands
 * you several seconds at once, and a creature that teleports is worse than one that stutters.
 */
export function stepWalker(w: Walker, steer: Steer, dt: number, speed = 1): Walker {
  const t = Math.max(0, Math.min(0.05, dt))
  /* ⚠️ opposites resolved in one place, so the walk and the aim cannot disagree — see wishOf */
  let { wx, wy } = wishOf(steer)
  const len = Math.hypot(wx, wy)
  if (len > 1) {
    wx /= len
    wy /= len
  }

  /* screenfuls a second into world units a second — see the note on TUNE */
  const per = VIEW.w
  const top = TUNE.speed * speed * per
  const pull = (v: number, want: number, cap: number, accel: number, drag: number) => {
    if (want !== 0) {
      const next = v + want * accel * t
      if (Math.abs(next) <= cap) return next
      /* over the cap this direction allows: walk down to it at the drag rate rather than
         clamping, or adding a second key takes a chunk off the first one in a single frame */
      const eased = Math.max(cap, Math.abs(v) - drag * t)
      return Math.sign(next) * Math.min(Math.abs(next), eased)
    }
    /* towards zero rather than multiplied, so it arrives — see the same note in play.ts */
    const drop = drag * t
    return Math.abs(v) <= drop ? 0 : v - Math.sign(v) * drop
  }

  /* ⚠️ the ramp is scaled with the top speed, or a smaller top speed is simply reached sooner
     and a bigger park feels twitchier than a small one for no reason anybody asked for */
  const ax = TUNE.accel * per
  const dx = TUNE.drag * per
  /* ⚠️ the cap is scaled by the WISH, not left at the axis maximum — see the note above */
  const vx = pull(w.vx, wx, top * Math.abs(wx), ax, dx)
  const vy = pull(w.vy, wy, top * SQUASH * Math.abs(wy), ax * SQUASH, dx * SQUASH)

  const { x, y } = holdInPark(w.x + vx * t, w.y + vy * t)

  const quiet = TUNE.quiet * per
  return {
    x,
    y,
    vx,
    vy,
    /**
     * ⚠️ WHICH WAY YOU MEANT TO GO, NOT WHICH WAY YOU ARE TRAVELLING. These are the same
     * thing whenever you are walking, and they come apart exactly when something has thrown you:
     * a boss's shove sets a velocity pointing away from it while you are steering nothing, so
     * reading the velocity spun the creature round to face away mid-fight. Reported as "when he
     * hits me my guy turns around". A wish is 0 or ±something, so it needs no quiet threshold
     * either — coasting to a stop holds the last facing, same as before.
     */
    facing: wx > 0 ? 1 : wx < 0 ? -1 : w.facing,
    moving: Math.hypot(vx, vy) > quiet,
  }
}

/**
 * Where the window onto the world wants to be: you, in the middle of it.
 *
 * ⚠️ CLAMPED TO THE WORLD, so the edges of the park sit against the edges of the frame rather
 * than scrolling on into nothing — the same rule the platformer's camera follows, and the reason
 * walking into a corner feels like a corner.
 */
export const camWant = (me: Spot): Spot => ({
  x: Math.max(0, Math.min(1 - VIEW.w, me.x - VIEW.w / 2)),
  y: Math.max(0, Math.min(1 - VIEW.h, me.y - VIEW.h / 2)),
})

/**
 * How far in front of you the frame looks, in seconds of travel.
 *
 * ⚠️ THE CAMERA WAS BEHIND, WHICH IS THE WRONG WAY ROUND. An eased follow settles at v/k behind
 * whatever it is chasing, so at the old rate of 7 a creature at top speed sat 5.4% of a screen
 * BACK from the middle — drifting towards the edge it was walking at, showing least of the
 * direction it was going. That is the opposite of what a top-down game wants, and it is most
 * of why this felt worse to play than it should: you were always looking at where you had
 * been. Aiming the frame a fifth of a second ahead of the velocity puts the same drift in
 * front of you instead.
 *
 * ⚠️ OFF THE VELOCITY, NOT THE KEYS, so it settles rather than snapping the moment a key goes
 * down — the velocity already ramps, so the look-ahead ramps with it for free.
 */
export const CAM = { lead: 0.22, rate: 12 }

/**
 * One step of the frame following you.
 *
 * ⚠️ FRAMERATE-INDEPENDENT: 1 - e^(-k·t), not a fraction per frame, or the camera moves at a
 * different speed on a different machine. `still` is reduced motion, where it simply arrives.
 */
export function stepCam(cam: Spot, me: Walker, dt: number, still: boolean): Spot {
  const want = camWant({ x: me.x + me.vx * CAM.lead, y: me.y + me.vy * CAM.lead })
  if (still) return want
  const k = 1 - Math.exp(-CAM.rate * Math.max(0, Math.min(0.05, dt)))
  return { x: cam.x + (want.x - cam.x) * k, y: cam.y + (want.y - cam.y) * k }
}

/** Where something in the world sits in the frame, as a fraction of the frame. */
export const onScreen = (at: Spot, cam: Spot): Spot => ({
  x: (at.x - cam.x) / VIEW.w,
  y: (at.y - cam.y) / VIEW.h,
})

/**
 * How fast the creature's own clock runs, so its legs match the ground.
 *
 * ⚠️ MOTION YOU CAUSED IS NOT MOTION THAT HAPPENS AT YOU, the same split the playground makes:
 * a creature standing still stands still when somebody has asked for less movement, and walking
 * is untouched, because walking is the thing you came to do.
 */
export const walkEffort = (w: Walker, still: boolean): number => {
  /* in screenfuls a second, so the legs match the ground whatever size the park is */
  const speed = Math.hypot(w.vx, w.vy) / VIEW.w
  if (still && speed < TUNE.quiet) return 0
  return 0.35 + (speed / TUNE.speed) * 1.3
}

/**
 * Where a peer is right now, given where they last said they were.
 *
 * ⚠️ NOBODY ELSE'S POSITION ARRIVES SIXTY TIMES A SECOND. Fifteen packets a second against
 * sixty frames means three frames in four have no news, and drawing the last packet on all of
 * them is a peer that jerks forward and stops, forward and stops — the single thing that makes
 * a networked game look broken when nothing is wrong with it. Easing towards the last known
 * position spreads that gap over the frames that have nothing to say.
 *
 * ⚠️ IT EASES, IT DOES NOT PREDICT. Extrapolating along their last velocity looks smoother right
 * up to the moment somebody stops or turns, and then it walks them through a wall and snaps them
 * back. Being a fraction of a second behind the truth is the cheaper lie.
 *
 * ⚠️ AND IT IS FRAMERATE-INDEPENDENT: 1 - e^(-k·t), not a fixed fraction per frame, or peers
 * glide at different speeds on different machines. Same shape as the playground's camera.
 */
export function easeTo(shown: Spot, target: Spot, dt: number, rate = 14): Spot {
  const k = 1 - Math.exp(-rate * Math.max(0, Math.min(0.05, dt)))
  return { x: shown.x + (target.x - shown.x) * k, y: shown.y + (target.y - shown.y) * k }
}

/**
 * A long way from where we thought: stop easing and just be there.
 *
 * ⚠️ A RECONNECT, A TAB WAKING UP, OR SOMEBODY ARRIVING is not a walk, and easing across the
 * whole park at walking pace shows a creature sliding through everything in between for a
 * second and a half. Beyond a third of the park it is not a journey anybody made.
 */
export const TELEPORT = 0.33 * VIEW.w

export const farFrom = (a: Spot, b: Spot): boolean => Math.hypot(a.x - b.x, a.y - b.y) > TELEPORT

/**
 * Who is in front of whom.
 *
 * ⚠️ FEET, NOT MIDDLES. In a top-down world the thing lower on the screen is nearer the camera,
 * and a creature's y is where it stands — so sorting by y is the whole of the depth problem, and
 * sorting by anything else puts a creature standing behind a bench in front of it.
 */
export const depthOf = (w: Spot): number => Math.round(w.y * 10000)
