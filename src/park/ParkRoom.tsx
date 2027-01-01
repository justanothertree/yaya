import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { spread } from '../draw/frames'
import { paintDrawing, type Drawing, loopFrames } from '../draw/strokes'
import { InviteFriends } from '../components/InviteFriends'
import { CouldNotLoad } from '../ui/CouldNotLoad'
import type { Read } from '../lib/read'
import { PetView } from '../pets/PetView'
import { livesOf, placesOf, ratioOf, type Door, type MapDoc, stampFrame } from './mapDoc'
import {
  browseParks,
  closePark,
  fetchParkMap,
  findPark,
  inviteToPark,
  isParkAudience,
  myPark,
  myPublished,
  onAccount,
  parkFromHash,
  parkLink,
  saveMapToAccount,
  openPark,
  parkInvites,
  uninviteFromPark,
  type Invitee,
  type Opened,
  type OpenPark,
  type ParkAudience,
  type PublishedMap,
} from './mapsCloud'
import {
  rouse,
  stepWilds,
  struck as rousedBy,
  wantsIt,
  wildAt,
  type Felled,
  type Wild,
} from './wild'
import { readZone, zoneWalls } from './zone'
import { parkMaps, subscribeMaps } from './maps'
import { nowCalledSince, renamesSoFar, subscribeRenamed } from '../library/renamed'
import { useParkArrival } from './handoff'
import { DoorSign } from './DoorSign'
import { petCanvas, rigOf } from '../pets/rig'
import { PLAIN, traitsOf, traitWords } from '../pets/play'
import { poseOf } from './pose'
import { NOTICE, hunted, stepWatch, wary } from './notice'
import type { Stance } from '../pets/rig'
import { PART_BASE, inPlay, partsAllowed } from '../pets/budget'
import { groundAt } from './ground'
import { canSee, carried, clearOf, doorAt, slideAround } from './solid'
import { mapOf } from './mapOf'
import {
  markAt,
  nearestMark,
  setWorld,
  subscribeWorld,
  worldMarks,
  worldPlanes,
  worldSolids,
  worldWalls,
} from './world'
import {
  camWant,
  stepCam,
  depthOf,
  easeTo,
  farFrom,
  onScreen,
  PARK,
  restingWalker,
  stepWalker,
  STILL,
  TUNE,
  VIEW,
  walkEffort,
  type Mark,
  type Spot,
  type Steer,
} from './walk'
import { useMotionReduced } from '../ui/useMotion'
import {
  doorMeans,
  joinPark,
  lookFits,
  SEND_HZ,
  type BossEcho,
  type Park,
  type ParkState,
  type Someone,
} from './room'
import { MAX_WANDERERS, wanderAt } from './wander'
import {
  busy,
  canBeHurt,
  driven,
  aimFromKeys,
  aimFromPoint,
  aimOf,
  inSwipe,
  type Swipe,
  mauled,
  PLAYER_LIFE,
  restingStriker,
  shoved,
  stepDodge,
  stepGuard,
  stepAir,
  airFrac,
  aloft,
  diveNow,
  GUARD,
  HOP,
  stepDown,
  stepStrike,
  footSpan,
  downBy,
  outBy,
  pressedTo,
  octantOf,
  overHead,
  PARK_TALL,
  toScreen,
  strikeSwipe,
  swipeTell,
  type Aimed,
  type StrikeInput,
  type Striker,
} from './strike'
import {
  movesOf,
  slotFor,
  petWide,
  posedAt,
  stagesOf,
  NO_STAGES,
  type Attack,
} from '../pets/attack'
import { footRoom, petBox } from '../pets/rig'
import { BOLT_UP, CAST, castSlot, inPatch, patchesOf, type CastKind, type Patch } from './cast'
import { ALL_CASTS, castsFor, loadout, setLoadout } from './loadout'
import { shapeOf, type CastShape } from './castShape'
import { SwipePatch } from './SwipePatch'
import {
  MOTE,
  moteAt,
  moteRadius,
  stampMatrix,
  standOf,
  stepJolts,
  stepMotes,
  stirUp,
  swayOf,
  swayShare,
  type Jolt,
  type Mote,
  type StampMatrix,
  type Stand,
} from './stir'
import { biteOf, biteSpan, biting, flinchOf, minionOf, type Minion } from './minion'
import { FLOCK, ringOf, stepSwarm, waveSize, type Mob } from './swarm'
import { bakePose, bakeSpell, bakeWalk, blitBaked, type Baked } from '../pets/bake'
import { recordFought, recordWin, subscribeWins, winFor, wins, winsWith } from './records'
import { lungeOf } from '../pets/fight'
import {
  beaten,
  cornered,
  BOSS,
  bossMoves,
  CHARGE,
  LEAP,
  bossThink,
  bossWide,
  makeBoss,
  ringSpot,
  stepTurn,
  wounded,
  type Boss,
} from './boss'
import { saysOf, temperOf, type Temper } from './temper'
import { followHere } from '../nav/followHere'
import { signInFrom } from '../nav/places'
import { isTypingTarget } from '../nav/typing'
import {
  frameRead,
  keyCameUp,
  keyName,
  keyWentDown,
  noTaps,
  owedNow,
  PARK_KEYS,
  parkKey,
  type Hold,
  type Taps,
} from './keys'

/**
 * A park you walk into and find people in.
 *
 * ⚠️ NO TILES, NO PROPS, NO HATS, NO SNACKS, on purpose. The riskiest unknown in the whole idea
 * is several hand-drawn creatures moving around one persistent space over a network — not the
 * art, and not the editors, which are the parts already known to work. A bare field proves or
 * disproves the hard half in an afternoon; everything else is additive and each piece is small.
 *
 * ⚠️ THE LOOP OWNS POSITIONS AND REACT OWNS THE ROSTER. Who is here is state; where they are is
 * a ref the animation frame reads and writes directly. Fifteen packets a second per person, each
 * one causing a render, is the same mistake PartyCursors already documents not making.
 */

export type ParkPet = { name: string; art: Drawing }

/**
 * ⚠️ THE KEY TABLES ARE IN keys.ts NOW — PARK_KEYS, HITS, KEYS and keyName, with the notes that
 * explain each of them. They moved so the question the handler asks ("what does this key mean
 * here") could be asked without a park; see that file's header.
 */

/**
 * How long a beaten boss stays standing before its owner puts it away.
 *
 * ⚠️ IT HAS TO GO BY ITSELF, because a park has ONE boss and whoever called it is not
 * necessarily still looking at the screen. A boss left dead in a field nobody can replace is a
 * park with the fight switched off, ended by somebody wandering away from their keyboard.
 */
const BOSS_LINGER = 3.5

/**
 * The lunge of a swing known only as a slot and a clock.
 *
 * ⚠️ A PEER'S ATTACK HAS TO READ AS AN ATTACK. What arrives is which move is out and, kept
 * here, how long it has been out — which is exactly what phaseOf needs, so somebody else's swing
 * winds up, lunges and recovers on your screen for the same fractions of it as on theirs.
 */
const echoLunge = (a: Attack | undefined, gone: number): number =>
  a
    ? lungeOf({ swing: Math.max(0.0001, a.span - gone), move: 0, spent: false, stun: 0, hold: 0 }, [
        a,
      ])
    : 0

/**
 * A boss standing in the field.
 *
 * ⚠️ ONE COMPONENT FOR YOURS AND FOR SOMEBODY ELSE'S, because the difference between them is
 * entirely a question of which machine is doing the arithmetic. Yours is stepped here; theirs
 * arrives as a place, a facing, a slot and a fraction — and once either has been reduced to those
 * four things there is nothing left to tell them apart, which is the whole point of the echo.
 */
function BossFigure({
  name,
  art,
  at,
  cam,
  facing,
  size,
  lunge,
  show,
  hp,
  hit,
  moving,
  turning,
  aim,
  up = 0,
  scale = 1,
  pose = 'idle',
}: {
  name: string
  art: Drawing
  at: Spot
  cam: Spot
  facing: number
  size: number
  lunge: number
  show: number | undefined
  /** what is LEFT of it, 0..1 */
  hp: number
  hit: boolean
  moving: boolean
  /** mid-pivot, so the window it is giving you can be seen — see stepTurn */
  turning: boolean
  /** which way its swing points, so the body leans that way too — see lungePush */
  aim: { x: number; y: number }
  /** how high off the field it is standing, in pet-heights — see ground.ts */
  up?: number
  /** how many times a creature's height it stands, so an altitude can be un-scaled */
  scale?: number
  /**
   * How it stands — see poseOf.
   *
   * ⚠️ THE BOSS HAD NO POSE AT ALL, which is the largest of the animation gaps and the
   * one on the thing you spend a fight looking at. It leant into a swing and its clock sped
   * up when it walked, and beyond that a boss casting, charging, leaping, stunned and beaten
   * were the same idling body. Everything needed was already on the Boss.
   */
  pose?: Stance
}) {
  const on = onScreen(at, cam)
  const done = hp <= 0
  return (
    <span
      className={
        'park-one is-boss' +
        (hit ? ' is-hit' : '') +
        (done ? ' is-beaten' : '') +
        /* ⚠️ A DIFFICULTY CHANGE NOBODY CAN SEE IS A DIFFICULTY SPIKE. The last third throws
           its big moves nearly twice as often, so the creature has to visibly change when it
           crosses — otherwise the fight just gets harder for no reason you could point at. */
        (!done && cornered(hp) ? ' is-cornered' : '') +
        /* ⚠️ A WINDOW NOBODY CAN SEE IS NOT A WINDOW. Turning costs the boss its swing for
           450ms, which is the reward for getting round it — and without a tell that is just a
           boss that sometimes does not attack for no visible reason. */
        (turning ? ' is-turning' : '')
      }
      style={{
        left: `${on.x * 100}%`,
        top: `${on.y * 100}%`,
        zIndex: depthOf(at),
        transform: (() => {
          const p = lungePush(lunge, aim, art, size)
          /**
           * ⚠️ AGAINST THE DRAWN BODY, NOT THE CANVAS — petBox, the same measure the player's
           * own height uses. The box is about three and a half times the ink.
           *
           * ⚠️ AND DIVIDED BY THE SCALE, WHICH IS THE WHOLE TRAP. `up` is in PET-heights — the
           * unit the rocks, the jump and every cast are written in — but this drawing is
           * rendered at `scale` times a creature, so multiplying by its own body height
           * multiplies the altitude by the scale as well. Caught it leaping 383px on a 476px
           * field, which is a boss flying off the top of the screen, and the same error would
           * have put it two and a half body-lengths up merely for standing on the rocks.
           */
          const lift = (up * petBox(art, size).h) / scale
          return `translate(calc(-50% + ${p.x.toFixed(1)}px), calc(-100% + ${(
            footRoom(art) * 100
          ).toFixed(1)}% + ${(p.y - lift).toFixed(1)}px))`
        })(),
      }}
    >
      <PetView
        art={art}
        size={size}
        facing={facing}
        energy={done ? 0 : moving ? 1.3 : 0.5}
        stance={pose}
        show={show}
        label={`${name}, the boss`}
      />
      {/* ⚠️ what is LEFT of it, not what it has taken. A boss has a pool rather than the three
          lives a scrap gives you, and a bar is the only honest way to say how much of a thing that
          big is still coming — and with two people hitting it, the only way to agree on it. */}
      {/* ⚠️ OUT OF THE PICTURE'S OWN HEIGHT — see .park-tag. A boss floated furthest of
          anything on the field, because its name tag is the biggest one here. */}
      <span className="park-tag">
        <span className="park-life" aria-label={`${Math.round(hp * 100)}% left`}>
          <i style={{ width: `${hp * 100}%` }} />
        </span>
        <span className="park-name">{done ? `${name} — beaten` : name}</span>
      </span>
    </span>
  )
}

/**
 * Which way a swing is aimed, as the word slotFor wants.
 *
 * ⚠️ OFF THE SAME TWO FLAGS stepStrike READS, so the move drawn is the move thrown. Up wins
 * over down and nothing held is neutral, which is stepStrike's own rule copied nowhere — this
 * takes the very input object it is given.
 */
const aimWord = (k: { up: boolean; down: boolean }): 'up' | 'down' | 'neutral' =>
  k.up ? 'up' : k.down ? 'down' : 'neutral'

/**
 * What a sparring dummy throws.
 *
 * ⚠️ THREE VERBS ARRIVED WITH NOWHERE TO LEARN THEM. A dodge has to be timed inside a 400ms
 * telegraph, a guard only covers the way you are facing, and a jump only clears the things
 * drawn low — and the only thing in the park that attacks is a boss, so all three were learnt
 * while being killed by something that also circles, backs off and changes its mind. The still
 * dummy solved exactly the mirror of this for your own swings: against something that moves,
 * "did that land" and "was it still there" are one question.
 *
 * ⚠️ IT SHOVES AND CANNOT HURT, which is not a special case — it is the split the module was
 * built around. shoved() and mauled() are separate functions precisely so that a thing can push
 * you about without being allowed near your health, and a sparring partner is the honest use of
 * that. Nothing here can put you on the floor.
 *
 * ⚠️ SLOWER AND PLAINER THAN ANY REAL MOVE, on purpose. A wind-up you can comfortably read is
 * the point of a practice target; the fight is where it gets hard. And the lift is above
 * HOP.under, so the swing must be dodged or met and CANNOT be jumped — the jump gets its own
 * thing to answer.
 */
const SPAR: Attack = {
  name: 'spar',
  from: 'body',
  span: 0.95,
  live: [0.46, 0.7],
  reach: 1.7,
  rise: 0.5,
  bite: 6,
  shove: 1,
  lift: 0.55,
  rest: 0,
}

/** how often it throws, and how often that throw is the low one instead */
const SPAR_BEAT = 2.9
const SPAR_LOW_EVERY = 3

/** The field is 16:10, and a screen-height is its height — see SwipePatch. */
const FIELD_ASPECT = 16 / 10

/** how far in from the edge of any house its door can be and still open by leaning on it: two creatures */
const DOOR_NEAR: Spot = { x: outBy(2), y: downBy(2) }

/**
 * Open ground for a creature that is being PUT somewhere, rather than walking there.
 *
 * ⚠️ EVERYWHERE THE ROOM SETS SOMEBODY DOWN ASKS THIS, AND AT FIRST ONLY YOUR OWN START DID.
 * Four things put a creature on the map without it walking there: your start point, a boss
 * somebody stamped, a boss you call out (it stands at the nearest landmark, and a hedge is a
 * landmark), and Join the fight. A wall used to tidy up after all four by pushing out whoever it
 * found inside it. It no longer does, so that a creature a map starts inside a painted zone can
 * walk out (see slideAround), and that left the other three where they were put. Measured on
 * this tree before this existed: Call a boss beside a stamped hedge stood the boss in the middle
 * of the hedge, where it stayed for as long as anybody cared to wait. A spot inside a wall
 * cannot see out of it (see canSee), so it never noticed you.
 *
 * ⚠️ THE SAME SPOT WHENEVER THAT SPOT IS OPEN, which is every map with no wall there and the
 * whole of the shared park, which has no walls at all.
 *
 * @param edge how far in from the edge of the world the answer has to stay, if it has to
 */
const putDown = (at: Spot, edge?: number): Spot =>
  clearOf(
    at,
    worldWalls(),
    /* one unit across the world is this many times one unit down it, to look at */
    (PARK.across / PARK.down) * FIELD_ASPECT,
    edge === undefined ? undefined : { x0: edge, y0: edge, x1: 1 - edge, y1: 1 - edge },
  )

/**
 * World units out of screen-heights and back.
 *
 * ⚠️ THE CROWD THINKS IN SCREEN-HEIGHTS, which are isotropic, and the park stores positions in
 * world units, which are not — one world unit across is PARK.across screenfuls and one down is
 * PARK.down, and a screenful is FIELD_ASPECT heights wide against one tall. A flock stepped in
 * world units would keep its neighbours further apart sideways than forwards and settle into an
 * oval nobody asked for. This file has a long note about what mixing those two has cost; the
 * conversion happens here and nowhere else.
 *
 * ⚠️ AT MODULE SCOPE, because they depend on nothing but constants. Declared inside the component
 * they were a new pair of functions every render, which the frame loop then closed over — and an
 * effect whose dependency is rebuilt every render tears down and rebuilds whatever it owns, which
 * here is the animation frame itself.
 */
/**
 * How long a felled minion lies there before it is swept up, in seconds.
 *
 * ⚠️ LONG ENOUGH TO SEE AND SHORT ENOUGH NOT TO CROWD THE FLOOR. A wave of forty leaves forty
 * bodies, and they are drawn and stepped like everything else — so this is a beat that says
 * "that one died" rather than a graveyard the next wave has to walk through.
 */
const MOB_LINGER = 1.1

/** how much of its step a minion keeps while it is winding up a bite — see the lean-in note */
const BITE_CREEP = 0.35
/**
 * How much of its step a FLINCHING minion keeps — more than a biting one, deliberately.
 *
 * ⚠️ THE BITE'S HOLD IS A TELL AND THIS ONE IS NOT. A committed minion nearly stops because
 * stopping is how you read what it is about to do; a rocked one is just rocked, and taking its
 * movement away would mean a swing does the player's dodging for them. The direction to err in
 * was settled by a report on the bite's own first version — freezing them made the wave "a
 * little easy to dodge" — so a flinch keeps most of the step and shows in the picture instead.
 */
const HURT_CREEP = 0.6

const SWARM_WIDE = PARK.across * FIELD_ASPECT
const toHeights = (s: Spot) => ({ x: s.x * SWARM_WIDE, y: s.y * PARK.down })
const toWorld = (p: { x: number; y: number }): Spot => ({
  x: p.x / SWARM_WIDE,
  y: p.y / PARK.down,
})

/**
 * How big a baked stamp is, in pixels across.
 *
 * ⚠️ ONE SIZE FOR EVERY DISTANCE, because a stamp is scenery rather than the subject: it
 * is drawn somewhere between a tenth and two thirds of a screen wide, and 256 is comfortably
 * above the top of that on a phone and acceptable on a desk. Baking per on-screen size would
 * mean re-baking on every resize for a difference nobody can see at this scale.
 */
const SPRITE = 256

/** ⚠️ one frozen array, so a map with no doors does not hand the effects a new one each render */
const EMPTY_DOORS: Door[] = []

/** A map as it was picked: its name, and how many renames there had been by then (library/renamed.ts). */
type MapPicked = { name: string; since: number }

/**
 * The map picked, whatever it is called by now. The sync gives a drawing another name when the account
 * has a different one of that name, and it can do that while somebody is walking it.
 *
 * ⚠️ FOLLOWED FROM THE NAME THAT WAS PICKED, which is not changed. The park is joined again when that
 * is, and a wave being fought was gone. ⚠️ AND ONLY FROM WHEN IT WAS PICKED: a second Island drawn in
 * one visit was taken for the first, which is "Island 2" by then. The map maker's are never renamed.
 */
function mapCalled<M extends { name: string; drawn: boolean }>(
  maps: readonly M[],
  { name, since }: MapPicked,
): M | null {
  if (!name) return null
  const made = maps.find((m) => !m.drawn && m.name === name)
  const now = nowCalledSince(since, name)
  return made ?? maps.find((m) => m.drawn && m.name === now) ?? null
}

/** A drawing, rasterised once, ready to be blitted wherever it was stamped. */
const bake = (art: Drawing, frame?: number): HTMLCanvasElement => {
  const c = document.createElement('canvas')
  c.width = SPRITE
  c.height = Math.max(1, Math.round(SPRITE / ratioOf(art)))
  const ctx = c.getContext('2d')
  /* ⚠️ undefined is NOT frame 0 — paintDrawing shows everything for a flat drawing and frame 0
     for an animation, which is exactly the two behaviours wanted, so it is passed through. */
  if (ctx) paintDrawing(ctx, art, c.width, c.height, frame === undefined ? undefined : { frame })
  return c
}

/**
 * How many baked animation frames the whole palette may hold at once.
 *
 * ⚠️ A BUDGET RATHER THAN A PER-PICTURE GUESS, because the worst case is the thing that decides
 * this and it is not close. A sprite is SPRITE square at four bytes a pixel — 256KB — and the
 * limits already in the format are 24 palette pictures and 60 frames each, so baking every frame
 * of everything is 1,440 sprites and about 377MB of canvas held while somebody walks about. One
 * number spent across the palette is bounded whatever the map does: 120 frames is roughly 31MB,
 * about the size of the painted ground this file already allows itself.
 *
 * ⚠️ AND RUNNING OUT IS A STILL PICTURE, NOT A FAILURE. A picture that cannot be afforded is
 * baked once and drawn as its first frame, which is what it looked like before any of this. The
 * map still works; some of it just does not play. (It sways, as any still picture here does.)
 */
const STAMP_FRAMES_MOST = 120

/**
 * How wide the whole painted ground is baked, in pixels.
 *
 * ⚠️ IT IS THE WORLD, NOT A SCREEN, so a third of it is what you can see at once. Baking at
 * the field's own resolution would therefore mean three times the field across — about 5400
 * device pixels on a desktop, which is a 42MB canvas held for as long as somebody is walking
 * around. This asks for the field's resolution and then refuses to go past 3072, which is
 * 1024 per screenful: sharp on a phone, slightly soft under a big monitor, and about 24MB at
 * the very top.
 *
 * ⚠️ AND IT IS BUCKETED, because the alternative is re-baking a three-thousand-pixel canvas
 * on every step of a window drag. Rounded to the nearest 512, so a resize re-bakes at most a
 * handful of times and usually not at all.
 */
const groundWide = (w: number) => {
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const want = Math.round(w * dpr) * PARK.across
  const capped = Math.max(1024, Math.min(3072, want))
  return Math.round(capped / 512) * 512
}

/**
 * The ground somebody painted, baked once across the whole world.
 *
 * ⚠️ BAKED RATHER THAN REPLAYED, for the reason every other per-frame canvas job in this
 * project ends up baked: the strokes are a fixed picture and the camera is the only thing
 * moving, so replaying them sixty times a second would be paying for the drawing again on
 * every frame to get the identical pixels. Once baked, a frame is one drawImage of the
 * rectangle you can currently see.
 */
const bakeGround = (art: Drawing, wide: number): HTMLCanvasElement => {
  const c = document.createElement('canvas')
  c.width = wide
  /* the paper IS the world — see MapMaker, where ratio is set from MAP_GUIDE.paper */
  const ar = art.ratio > 0.05 && art.ratio < 20 ? art.ratio : 1
  c.height = Math.max(1, Math.round(wide / ar))
  const ctx = c.getContext('2d')
  if (ctx) paintDrawing(ctx, art, c.width, c.height)
  return c
}

/**
 * Every stamped place, on ONE canvas.
 *
 * ⚠️ BECAUSE A MAP IS NOT FIVE LANDMARKS ANY MORE. The built-in park has five places and
 * drawing them as five elements is free; a stamped map is however many somebody put down.
 * Measured with 250 of them: 231 survived the cull, each an element carrying its own canvas,
 * 969 elements inside the field — and every one had its position rewritten by React on every
 * frame the camera moved. Reported as the game going laggy while walking about, which is
 * exactly what that is. It is not a slow function anywhere; it is the count.
 *
 * ⚠️ SO THE DRAWING IS BAKED ONCE AND BLITTED MANY TIMES. A palette holds at most
 * twenty-four pictures however many pieces there are, so fifty rocks are one bake and fifty
 * drawImage calls — which is the shape this project already reaches for when per-frame canvas
 * work turns up: bake it, then move it.
 *
 * ⚠️ AND THE BUILT-IN FIVE ARE LEFT ALONE. They carry no art and their mounds are CSS
 * gradients with a rim that grows out of `--top`; moving them here would mean rewriting that in
 * canvas for no gain, on the one park everybody shares. Marks with a picture come here, marks
 * without stay as they were.
 *
 * ⚠️ AND THESE MOVE, ALTHOUGH `.park-mark` SAYS A LANDMARK NEVER DOES. That note is about the
 * five mounds above, and its reason — a field of pulsing ponds is one nobody can read a
 * telegraph in — is kept here as a limit rather than broken: how far a stamp may lean and how
 * many may do it at once are both capped (SWAY in stir.ts), they are out of step with each
 * other, and reduced motion draws the park exactly as it was drawn before. What a stamp does
 * when your swing or cast reaches it is stir.ts's to decide; this only draws the answer.
 */
function Scenery({
  marks,
  ground,
  cam,
  w,
  h,
  raised,
  jolts,
  still,
}: {
  marks: Mark[]
  ground: Drawing | null
  cam: Spot
  w: number
  h: number
  raised: Map<string, number>
  /** the stamps that are rocking right now — the room's own, read here and never written */
  jolts: ReadonlyMap<Mark, Jolt>
  /** reduced motion: nothing sways and nothing rocks */
  still: boolean
}) {
  const cv = useRef<HTMLCanvasElement | null>(null)
  /**
   * One STRIP per picture: a single canvas for a still drawing, one per looping frame for an
   * animation. The blit count per frame is unchanged — this is the same drawImage, choosing
   * between canvases that were baked once.
   */
  const sprites = useRef(new Map<Drawing, HTMLCanvasElement[]>())
  /** how much of STAMP_FRAMES_MOST the current palette has spent */
  const framesBaked = useRef(0)
  const sod = useRef<{ art: Drawing; wide: number; pic: HTMLCanvasElement } | null>(null)
  /**
   * How many stamps on screen COULD sway, as of the last frame — what the budget is shared
   * between. A frame late on purpose: counting them first would be a second walk over
   * everything on the map before the one that draws it, to be right one frame sooner.
   */
  const swayers = useRef(0)
  /* ⚠️ ONE OF EACH, WRITTEN OVER FOR EVERY STAMP, so a field of leaning stamps is not a
     hundred and twenty objects a frame for the collector — see stir.ts on its scratch arguments */
  const pose = useRef<Stand>({ lean: 0, sx: 1, sy: 1 })
  const posed = useRef<StampMatrix>([1, 0, 0, 1, 0, 0])

  /* ⚠️ no dependency array on purpose: the camera moves every frame, and this IS the frame */
  useEffect(() => {
    const c = cv.current
    if (!c || w < 2 || h < 2) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pw = Math.round(w * dpr)
    const ph = Math.round(h * dpr)
    if (c.width !== pw || c.height !== ph) {
      c.width = pw
      c.height = ph
    }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    /**
     * ⚠️ THE GROUND FIRST, because it is the ground. Everything below draws on top of it,
     * which is the same order the editor puts them in — and the reason the ink canvas there
     * sits under the stamps rather than over them.
     *
     * ⚠️ ONE drawImage OF THE BIT YOU CAN SEE. `cam` is the top-left of the view in world
     * units and VIEW is one screenful of it, so the source rectangle is the camera written in
     * the baked picture's pixels. No culling to do and no per-stroke work at all.
     */
    if (ground) {
      const wide = groundWide(w)
      if (!sod.current || sod.current.art !== ground || sod.current.wide !== wide) {
        sod.current = { art: ground, wide, pic: bakeGround(ground, wide) }
      }
      const pic = sod.current.pic
      ctx.drawImage(
        pic,
        cam.x * pic.width,
        cam.y * pic.height,
        VIEW.w * pic.width,
        VIEW.h * pic.height,
        0,
        0,
        w,
        h,
      )
    } else if (sod.current) {
      /* walked out of a painted map — do not hold a 24MB canvas for a park with no ground */
      sod.current = null
    }

    /* a walked map can only hold 24 pictures, so this is a ceiling for switching maps, not a cache */
    if (sprites.current.size > 64) {
      sprites.current.clear()
      framesBaked.current = 0
    }
    /* ⚠️ ONE CLOCK FOR THE WHOLE FIELD, read once rather than per stamp, so everything that
       shares a phase stays in step with itself across a frame. */
    const now = performance.now() / 1000
    const share = swayShare(swayers.current)
    let could = 0
    for (const m of marks) {
      if (!m.art) continue
      const p = onScreen(m.at, cam)
      const mw = ((m.size * 2) / FIELD_ASPECT) * w
      /* ⚠️ as tall as its own picture, as in the map maker — and as its wall, see placesOf */
      const mh = (m.half ?? m.size) * 2 * h
      const px = p.x * w
      const py = p.y * h
      /* ⚠️ culled against its own box rather than a fixed margin, so a big stamp is kept
         while its edge is still on screen and a small one goes as soon as it leaves */
      if (px + mw / 2 < 0 || px - mw / 2 > w || py + mh / 2 < 0 || py - mh / 2 > h) continue
      let strip = sprites.current.get(m.art)
      if (!strip) {
        /**
         * ⚠️ THE UNNAMED FRAMES ARE THE ANIMATION, which is not this file's rule to invent —
         * loopFrames owns it, and pets/paint.ts says why: "a frame given to a state is a pose
         * rather than a moment of a walk, so playing it in sequence would put a death pose in
         * the middle of the stride." A stamp plays exactly what a creature plays.
         */
        /* ⚠️ captured, because the narrowing from the guard at the top of this loop does not
           survive into a closure — m.art is a property and map() takes a function */
        const art = m.art
        const loop = loopFrames(art)
        const afford = loop.length > 1 && framesBaked.current + loop.length <= STAMP_FRAMES_MOST
        const cells = afford ? loop.map((f) => bake(art, f)) : [bake(art)]
        /* ⚠️ the budget is CANVASES, and a frame held for ten ticks is one canvas ten times over */
        framesBaked.current += cells.length
        strip = afford ? spread(cells, loop, art.holds) : cells
        sprites.current.set(m.art, strip)
      }
      /* ⚠️ THE SAME CLAMP THE CREATURES USE — see pets/paint.ts, which reads art.fps the same
         way. A drawing that did not say gets eight, and nothing gets to ask for 400. */
      /* ⚠️ the frame is mapDoc's to decide, not this canvas's — see stampFrame, which the map
         maker calls too so a piece animates the same while you place it as when you walk it */
      const sp = strip[stampFrame(strip.length, m.art.fps, m.at, now)] ?? strip[0]
      /* ⚠️ something you can stand ON still says so. The CSS rim cannot come with it — it
         is a ring around a circle and a stamp is whatever shape it was drawn — so the cue is a
         shadow under it instead, which is the same thing a raised object does in the world. */
      const up = raised.get(m.name) ?? 0
      if (up > 0) {
        ctx.save()
        ctx.globalAlpha = Math.min(0.42, 0.16 + up * 0.2)
        ctx.fillStyle = '#000'
        ctx.beginPath()
        /* flat, and at its foot, however tall the picture is: by its height alone, the one under a
           tall tree was as round as a ball, and its middle a sixth of the way up the trunk */
        const flat = Math.min(mw, mh)
        ctx.ellipse(px, py + mh / 2 - flat * 0.16, mw * 0.36, flat * 0.12, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
      /**
       * ⚠️ HELD STILL UNDER REDUCED MOTION, AND UNDER ANYBODY'S FEET. The creature standing on
       * a stamp is drawn by something else and would not move with it, so one you can stand on
       * neither leans nor rocks. One with frames of its own already moves and is left to.
       */
      const held = still || up > 0
      const idle = !held && strip.length === 1
      if (idle) could++
      /* ⚠️ from the height it is DRAWN, not from m.size, which is only its width */
      const st = standOf(
        mh / (PARK_TALL * h),
        jolts.get(m),
        idle ? swayOf(m.at, now, share) : 0,
        held,
        pose.current,
      )
      if (st) {
        const t = stampMatrix(st, px, py + mh / 2, dpr, posed.current)
        ctx.setTransform(t[0], t[1], t[2], t[3], t[4], t[5])
        ctx.drawImage(sp, -mw / 2, -mh, mw, mh)
        /* ⚠️ PUT BACK AT ONCE. The next stamp's shadow and its plain blit both assume this
           transform, and one left leaning moves everything drawn after it. */
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      } else ctx.drawImage(sp, px - mw / 2, py - mh / 2, mw, mh)
    }
    swayers.current = could
  })

  return <canvas ref={cv} className="park-scenery" aria-hidden />
}

/**
 * How long after one big move before the next.
 *
 * ⚠️ IT USED TO BE ONE WAIT FOR ALL THREE, AND THAT NOTE WAS RIGHT ABOUT WHAT CHANGING IT
 * WOULD COST. It read: "what keeps three casts from being three times the casting... Three
 * separate cooldowns would have been a different feature — chain all three, then wait — and a
 * much harder one to balance against a boss." It is now that different feature, on purpose,
 * because the three stopped being handed to you and became a kit you choose — and one wait
 * spent three ways is a resource you ration, where a chosen kit wants to be a rotation.
 *
 * ⚠️ SO THE THING THAT NOTE WARNED ABOUT IS REAL AND IS ANSWERED BY LOCK, not by wishing.
 * Each move has its own wait AND there is a floor between any two of them, so an opening burst
 * takes seconds a boss can act inside rather than three frames. The balance question it raises
 * is still open: an opening burst followed by a dry spell is the shape this is aiming at, and
 * whether the boss fight survives it is a thing to play rather than to reason about.
 *
 * ⚠️ AND IT IS A CONSTANT BECAUSE THE BAR DRAWS IT. A 4 in the loop and a 4 in the readout
 * is a readout that quietly starts lying the first time somebody tunes one of them.
 */

/** ⚠️ ONE PLACE, because three lines say a duration now and they must say it the same way. */
const said = (secs: number): string =>
  secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs} seconds`

/**
 * How long a parried boss is left standing there.
 *
 * ⚠️ LONG ENOUGH FOR THE HEAVY, which is what makes the risk worth taking. The slowest thing
 * a creature can throw commits for about 0.6s, so half a second of a boss doing nothing is one
 * real punish and not two — the reward for reading an attack is a hit, not a combo.
 */
const PARRY_OPENS = 0.55

/**
 * How big the guard's arc is drawn, in screen-heights.
 *
 * ⚠️ JUST OUTSIDE THE CREATURE, not around it. A ring the creature sits inside reads as an
 * aura it has; a ring at arm's length reads as something held up, which is the verb.
 */
const GUARD_SHOW = PARK_TALL * 0.82

/**
 * Where a creature in the air actually is.
 *
 * ⚠️ WITHOUT THIS A JUMP IS INVISIBLE, and not slightly — in a world seen from above, moving
 * a picture up the screen and moving it north are the same pixels. The only thing that tells
 * the two apart is something left behind on the ground, so the shadow is not decoration here,
 * it is the entire readout. It shrinks as the creature rises, which is the second half of it:
 * a shadow the same size at every height says "somebody walked away", not "somebody jumped".
 */
/**
 * ⚠️ THE SHADOW IS THE ONLY THING THAT SAYS SOMETHING IS IN THE AIR. A creature drawn higher
 * up the screen is, in a top-down world, indistinguishable from a creature standing further
 * away — the whole leap read as the boss sliding about until it had one. Reported as "i cant
 * notice any leap".
 *
 * @param size how many times a creature's height the thing is, so a boss casts a boss's shadow
 */
function HopShade({
  at,
  cam,
  height,
  size = 1,
}: {
  at: Spot
  cam: Spot
  height: number
  size?: number
}) {
  if (height <= 0.001) return null
  const p = onScreen(at, cam)
  const shrink = 1 - 0.45 * Math.min(1, height / HOP.up)
  const wide = PARK_TALL * 0.5 * shrink * size
  return (
    <span
      className="park-shade"
      aria-hidden
      style={{
        left: `${p.x * 100}%`,
        top: `${p.y * 100}%`,
        width: `${(wide / FIELD_ASPECT) * 100}%`,
        height: `${wide * 0.42 * 100}%`,
        zIndex: depthOf(at) - 2,
        opacity: 0.42 * shrink,
      }}
    />
  )
}

/**
 * The guard, drawn on the ground.
 *
 * ⚠️ AN ARC AND NOT A CIRCLE, because the guard is not one. The gap in the drawing IS the gap
 * in the defence — a full ring would promise cover behind you that mauled does not give, and
 * the player would learn the wrong rule from the only picture of it they get.
 *
 * ⚠️ AND ON THE GROUND RATHER THAN ON THE CREATURE, for the reason the telegraphs are there:
 * the thing that matters about a guard is which way it points, and PetView mirrors rather than
 * rotates, so nothing drawn on the picture itself could say "this side". Placed and sized the
 * same way a swipe is — screen-heights, which are isotropic in pixels, so the rotation is
 * honest at all eight angles rather than only the four it was built on.
 */
function GuardArc({ me, cam }: { me: Striker; cam: Spot }) {
  /**
   * ⚠️ SPENT MEANS "YOU HAVE NONE", NOT "YOU HAVE LITTLE", and the difference is the whole
   * value of the class. Drawn on a guard that was merely low, the broken styling said the
   * stance had failed while it was still up and still stopping things — the one reading a
   * player would act on immediately and wrongly. Held up, how much is left is the arc's own
   * weight; down here, red and dashed is the gap you cannot close yet.
   */
  const spent = !me.braced && me.guard < GUARD.least
  if (!me.braced && !spent) return null
  const at = onScreen(me, cam)
  const deg = (Math.atan2(me.aim.y, me.aim.x) * 180) / Math.PI
  /* it shrinks a little as it goes, so a guard about to break looks like one */
  const r = GUARD_SHOW * (0.82 + 0.18 * me.guard)
  return (
    <span
      className={
        'park-guard' +
        (me.parried > 0 ? ' is-parry' : me.guardLit > 0 ? ' is-met' : '') +
        (spent ? ' is-spent' : '')
      }
      aria-hidden
      style={{
        left: `${at.x * 100}%`,
        top: `${at.y * 100}%`,
        width: `${((r * 2) / FIELD_ASPECT) * 100}%`,
        height: `${r * 2 * 100}%`,
        zIndex: depthOf(me) - 1,
        transform: `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`,
        opacity: spent ? 1 : 0.4 + 0.6 * me.guard,
      }}
    >
      {/* an arc of 200°, centred on +x, so the whole span rotates to the aim */}
      <svg viewBox="-50 -50 100 100" preserveAspectRatio="none">
        <path d="M -6.95 -39.39 A 40 40 0 1 1 -6.95 39.39" />
      </svg>
    </span>
  )
}

/**
 * A lunge, pushed along the way the swing is aimed.
 *
 * ⚠️ THE LUNGE WAS ALWAYS HORIZONTAL, because until now a creature could only attack left or
 * right. With eight directions the geometry and the telegraph turned and the BODY did not, so an
 * up-right attack had the right hitbox and a picture that still leaned sideways — the half of
 * the move that a player actually looks at.
 *
 * ⚠️ IN PIXELS, AND THAT IS THE SECOND VERSION. A CSS translate in percent is a percent of
 * the element's OWN width for x and its OWN height for y — and the element here is the WRAPPER,
 * which is the canvas plus a name tag underneath it, so its aspect is not the creature's. The
 * first version corrected by the canvas's aspect and every diagonal came out 3.9 degrees off,
 * identically on all four, which is what a systematic factor looks like rather than noise.
 *
 * Pixels have no basis to be wrong about. The lunge is a fraction of the creature's own width,
 * so one multiplication gives a displacement that is the same distance in both axes and the
 * wrapper's shape stops mattering at all.
 */
function lungePush(
  lunge: number,
  aim: { x: number; y: number },
  art: Drawing,
  size: number,
): { x: number; y: number } {
  if (!lunge) return { x: 0, y: 0 }
  const reach = petBox(art, size).w * lunge
  return { x: aim.x * reach, y: aim.y * reach }
}

/** The one park, until there is a reason for a second. */
export const PARK_ROOM = 'park'

/** a read of the maps on my account, as the names the park asks about — a failure stays one */
const namesOf = (r: Read<PublishedMap[]>): Read<string[]> =>
  r.ok ? { ok: true, data: r.data.map((m) => m.name) } : r

/** Everybody on one little map, so a park bigger than a screen is not a park you get lost in. */
function MiniMap({
  cam,
  me,
  others,
  strolling,
  boss,
  big = false,
}: {
  /** the whole map rather than the thumbnail a phone starts with — see .park-map-tap */
  big?: boolean
  cam: Spot
  me: Spot
  others: Array<Spot & { id: string }>
  /**
   * ⚠️ AND SO DOES THE BOSS, for the same reason the wanderers are on here: a fight you cannot
   * find is a fight you are not in. The Join button is the fast way over; this is the one that
   * shows you it is happening at all, and which way to walk if you would rather arrive on foot.
   */
  boss: Spot | null
  /**
   * ⚠️ THE WANDERERS GO ON THE MAP OR THEY MIGHT AS WELL NOT EXIST. The park is nine screens and
   * they roam all of it, so the odds of one being in your window at any moment are small — which
   * made a field that was supposed to feel inhabited feel empty, and made the creatures in it
   * something you met by luck rather than went to find. On the map they are somewhere to walk to,
   * which is the thing an open park most needs and the cheapest possible version of it.
   */
  strolling: Array<{ at: Spot }>
}) {
  /* ⚠️ its own subscription rather than a prop, because the little map is the one thing
     that must never disagree with the field about where the places are — see setWorld */
  const shownMarks = useSyncExternalStore(subscribeWorld, worldMarks, worldMarks)
  return (
    <div className={'park-map' + (big ? ' is-big' : '')} aria-hidden>
      {/* ⚠️ THE PLACES FIRST, so the window and the dots sit on top of them rather than
          under — the map is for finding people, and a landmark is the thing you find them BY. */}
      {shownMarks.map((m) => (
        <span
          key={m.name}
          className={'park-map-mark is-' + m.kind}
          style={{ left: `${m.at.x * 100}%`, top: `${m.at.y * 100}%` }}
        />
      ))}
      <span
        className="park-map-view"
        style={{
          left: `${cam.x * 100}%`,
          top: `${cam.y * 100}%`,
          width: `${VIEW.w * 100}%`,
          height: `${VIEW.h * 100}%`,
        }}
      />
      {boss && (
        <span
          className="park-map-dot is-boss"
          style={{ left: `${boss.x * 100}%`, top: `${boss.y * 100}%` }}
        />
      )}
      {strolling.map((w, i) => (
        <span
          key={'s' + i}
          className="park-map-dot is-stroll"
          style={{ left: `${w.at.x * 100}%`, top: `${w.at.y * 100}%` }}
        />
      ))}
      {others.map((o) => (
        <span
          key={o.id}
          className="park-map-dot"
          style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%` }}
        />
      ))}
      <span
        className="park-map-dot is-me"
        style={{ left: `${me.x * 100}%`, top: `${me.y * 100}%` }}
      />
    </div>
  )
}

export function ParkRoom({
  pets,
  extras = [],
  myName,
  authed,
  asked = '',
  onControlChange,
  room = PARK_ROOM,
}: {
  pets: ParkPet[]
  /**
   * Other drawings of yours that can be stood up as a boss, but are not you.
   *
   * ⚠️ EVERY DOODLE IS ALREADY A CREATURE AND NOTHING ASKED THEM. temperOf, movesOf and
   * makeBoss take a Drawing and read whatever is there — and since a plain drawing now gets
   * six distinct moves rather than two, a picture with no named parts at all makes a perfectly
   * good opponent. Meanwhile the park offered your adopted minions and nothing else, so a
   * gallery with ten things in it and three adopted was a gallery with seven unused opponents
   * sitting in it.
   *
   * ⚠️ BOSSES ONLY, NEVER YOU. Who you walk in as is a thing you adopted on purpose; what you
   * stand up to fight is just a picture, and keeping the two lists apart is what stops "fight
   * that thing" from quietly becoming "be that thing".
   */
  extras?: ParkPet[]
  myName: string
  /** the link this room was opened by, for when the address bar has moved on since — see GamesRoom */
  asked?: string
  /**
   * Which park this is.
   *
   * ⚠️ A PROP SO THE WORKBENCH CANNOT WALK INTO THE REAL ONE. There is one park and there is
   * meant to be one — see PARK_ROOM — but #dev-park exists to let a signed-out developer stand
   * on the grass, and standing on the grass in the room the family is using is not a workbench,
   * it is an uninvited stranger with a test creature. Defaulted, so every real caller is
   * unchanged and nothing has to remember to pass it.
   */
  room?: string
  /**
   * ⚠️ RAISED ONLY WHILE WALKING, which is what makes this a prop rather than a line in the
   * games room. Everywhere else in that tab, being on the page IS playing; here you stand at the
   * gate first, and the arrow keys should still move between sections until you go in.
   */
  onControlChange?: (on: boolean) => void
  /**
   * ⚠️ A COURTESY, NOT THE RULE. The relay is what actually keeps a park members-only — its
   * socket is unauthenticated and accepts any origin, so a button this page declines to draw is
   * a button somebody can skip. This exists so a signed-out visitor is told why, rather than
   * walking into a field and waiting twelve seconds to be told no.
   */
  authed: boolean
}) {
  const field = useRef<HTMLDivElement>(null)
  /** the whole room, toolbar and all: how the key handler tells its own pickers from a text
      box somewhere else on the page */
  const rootEl = useRef<HTMLDivElement>(null)
  /** what goes fullscreen — the field and its map, not the whole page */
  const stage = useRef<HTMLDivElement>(null)
  const padEl = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)
  const [size, setSize] = useState({ w: 0, h: 0 })
  /* ⚠️ the same measurement as a ref, so aimNow can be a stable callback. Reading the state
     would put `size` in its deps, which would put aimNow in the animation loop's deps, which
     would restart the loop's clock on every resize — see the note on the loop. */
  const sizeRef = useRef({ w: 0, h: 0 })
  const [pick, setPick] = useState(0)
  /**
   * Which of your own drawings you are walking, or '' for the park everybody shares.
   *
   * ⚠️ THIS IS WHAT THE MAP MAKER WAS MISSING, and without it the two halves already
   * shipped were unusable by anybody but me. mapOf reads a drawing as a park and MapGuide
   * helps you draw one to scale — and the only thing that could ever WALK the result was
   * #dev-park, which does not exist in a production build. A tool whose output nobody can
   * reach is not finished.
   *
   * ⚠️ AND CHOOSING ONE PUTS YOU ON YOUR OWN, which is the honest answer rather than a
   * limitation to apologise for. A drawn map is not on the wire, so two people in one room
   * with different maps would stand on rocks the other cannot see — see joinPark, which
   * refuses the socket outright while the park is a drawing.
   */
  const [mapPicked, setMapPicked] = useState<MapPicked>({ name: '', since: 0 })
  const mapPick = mapPicked.name
  /* the same one again is no change, or the park would be joined again for it */
  const setMapPick = useCallback(
    (name: string) =>
      setMapPicked((was) =>
        nowCalledSince(was.since, was.name) === name ? was : { name, since: renamesSoFar() },
      ),
    [],
  )
  /**
   * Somebody else's park, fetched and ready to stand in.
   *
   * ⚠️ FETCHED BEFORE ENTERING, NEVER WHILE. The relay room is named after the hosted room, so
   * being in one is being on one map — but only if the map is in hand first. Joining and then
   * asking would put somebody on the field for however long the request takes, standing on the
   * last world they had, which is the exact disagreement the old blanket refusal existed to stop.
   *
   * ⚠️ AND IT IS KEPT, so leaving and coming back does not re-ask. The list is small, it is
   * yours, and a visit that cost a round trip every time would be a visit nobody makes twice.
   */
  const [visiting, setVisiting] = useState<
    Array<{ roomId: string; host: string; mapName: string; doc: MapDoc }>
  >([])
  const [parks, setParks] = useState<OpenPark[] | null>(null)
  /** a link is followed once, not again on every render of this room */
  const followed = useRef(false)
  /** my own scene counter — see Scene, where the reason it is not a clock is written down */
  const sceneAt = useRef(0)
  /** the newest scene I have acted on, so one change is one move */
  const sceneDone = useRef(0)
  const [parksBusy, setParksBusy] = useState(false)
  const [parkSaid, setParkSaid] = useState<string | null>(null)
  /**
   * What the last door did, said on the field rather than in the panel.
   *
   * ⚠️ IT IS SEPARATE FROM parkSaid BECAUSE IT IS READ SOMEWHERE ELSE. parkSaid lives in the
   * visit panel, which is only on screen while you are NOT walking — so a door's answer put
   * there would be a sentence nobody could ever be looking at when it arrived.
   *
   * ⚠️ AND IT CLEARS ITSELF. A door that could not be opened has to say so, and a refusal
   * still on screen two maps later is a refusal about nothing.
   */
  const [doorSaid, setDoorSaid] = useState<string | null>(null)
  /**
   * Which of my own maps is open to people right now, and the room it is open as.
   *
   * ⚠️ THE ROOM ID IS THE HALF THAT WAS MISSING, AND WITHOUT IT THE HOST NEVER JOINS THEIR OWN
   * PARK. A map of mine comes out of the local store, which carries no room — so joinPark refused
   * the socket for the host while every guest joined `pmap-<id>`, and the one person who could
   * not meet anybody was the one who opened the door. The map is the same map; what was missing
   * was the client knowing it had a room behind it.
   *
   * ⚠️ AND IT IS LOADED ON MOUNT, not only set by the button. A park stays open across a reload —
   * it is a row, not a session — so a client that only learnt about it by opening it would show
   * "open this park" over a park that was already open, and hide the guest list for it.
   */
  const [hosting, setHosting] = useState<string | null>(null)
  const [hostRoom, setHostRoom] = useState<string | null>(null)
  /**
   * Which map my room points at, open or shut.
   *
   * ⚠️ THERE IS ONE ROOM PER PERSON, so "invite somebody" always means "to whichever map my room
   * currently hosts" — never to the one I happen to have selected. Without this the guest list
   * appeared beside any shared map and quietly invited people to a different one.
   */
  const [hostMap, setHostMap] = useState<string | null>(null)
  /** my own handle, taken from the room itself — so a link to my park never guesses at it */
  const [hostName, setHostName] = useState<string | null>(null)
  /**
   * The names of the maps on my account — `null` until asked.
   *
   * ⚠️ A FAILED READ IS SAID, NEVER `[]`, because `[]` here was an offer to overwrite. It made every
   * map in this browser "not on your account", so '⇪ Share this map' appeared beside a map the
   * account held a newer copy of, and park_map_put replaced by name. Ask it with `onAccount`, which
   * has a third answer for "nobody knows" that neither Share nor Open acts on.
   */
  const [mineShared, setMineShared] = useState<Read<string[]> | null>(null)
  const [mineRetrying, setMineRetrying] = useState(false)
  /**
   * Who may come to mine, and how wide the door is.
   *
   * ⚠️ THE GUEST LIST IS ALSO THE ONLY PLACE AN INVITE CAN BE UNDONE, which matters more than it
   * looks — the profile call's own note puts it best: a list you can add to but not remove from
   * is a permission that quietly outlives the reason for it.
   *
   * ⚠️ AND AN INVITE WORKS WHATEVER THE AUDIENCE SAYS, which is what makes "only who I invite"
   * useful rather than a dead end: a private park is invite-only, not shut. park_room_member
   * treats an invite as an explicit grant — verified, a guest holding one walks into a private
   * room while the same guest without one sees nothing at all.
   */
  /** who the host has let in — `null` until asked, and a failed read is said, never `[]` */
  const [guests, setGuests] = useState<Read<Invitee[]> | null>(null)
  const [guestsRetrying, setGuestsRetrying] = useState(false)
  /**
   * How wide my room's door is — 'friends' only until my_park_room says what it really is.
   *
   * ⚠️ RESTORED ON MOUNT, BECAUSE EVERY open_park_room WRITES IT. That call upserts
   * `audience = excluded.audience`, so Open, the select and the host's door all send this as the
   * room's audience. It used to start as 'friends' on every page load and stay there: a park
   * opened as "only who I invite" showed 'friends' after a reload, and the next door the host
   * walked through opened it to every friend.
   */
  const [doorWidth, setDoorWidth] = useState<ParkAudience>('friends')
  const loadGuests = useCallback(async () => {
    setGuests(await parkInvites())
  }, [])

  /* ⚠️ one call, on mount, so the Host button can say whether this map CAN be hosted rather than
     finding out by being pressed — see park_map_mine, which only ever returns your own */
  useEffect(() => {
    let gone = false
    void myPublished().then((r) => {
      if (!gone) setMineShared(namesOf(r))
    })
    /* ⚠️ what is ALREADY open, so the button and the guest list describe the world rather than
       only what this page has done to it — see hostRoom */
    void myPark().then((r) => {
      if (gone || !r) return
      setHostRoom(r.room_id)
      setHostMap(r.map_name)
      setHostName((r as { host?: string }).host ?? null)
      if (r.open_since) setHosting(r.map_name)
      /* the room's own audience, open or shut, so the next open_park_room keeps it — see doorWidth */
      if (isParkAudience(r.audience)) setDoorWidth(r.audience)
    })
    return () => {
      gone = true
    }
  }, [])

  /**
   * ⚠️ WALKED INTO FROM A LINK, which is what makes an invite one press instead of three.
   * Snake has done this since challengeLink existed; a park invite that said "go and look in
   * Friends' parks" was asking somebody to follow instructions rather than follow a link.
   *
   * ⚠️ ONCE, AND ONLY WHEN SIGNED IN. The fetch needs a session, and a signed-out visitor
   * arriving on the link should see the room as it is rather than an error about a park. Signing
   * in brings them back to the link (OPEN-DECISIONS §98), and it is followed then. A second link into a
   * park already open is not (§91).
   */
  const visitPark = useCallback(
    async (host: string) => {
      setParksBusy(true)
      setParkSaid(null)
      const found = await findPark(host)
      if (!found) {
        setParksBusy(false)
        /* ⚠️ ONE SENTENCE FOR EVERY REASON, because the server deliberately gives one answer for
         "no such park", "not open" and "not for you" — see get_park_room, which must not leak
         that a room exists to somebody who may not enter it. */
        setParkSaid('No park of theirs is open to you.')
        return
      }
      const doc = await fetchParkMap(found.room_id)
      if (!doc) {
        setParksBusy(false)
        setParkSaid('That park could not be read.')
        return
      }
      const name = host + '’s ' + found.map_name
      setVisiting((was) => [
        ...was.filter((v) => v.roomId !== found.room_id),
        { roomId: found.room_id, host, mapName: found.map_name, doc },
      ])
      setMapPick(name)
      setParksBusy(false)
      setParkSaid(null)
    },
    [setMapPick],
  )

  /* follow a #games?play=park&park=<host> link, once — see visitPark. ⚠️ Through a ref, so a link
     pressed later cannot set this off under somebody who is walking. */
  const link = useRef(asked)
  useEffect(() => {
    if (followed.current || !authed) return
    const host = parkFromHash(window.location.hash) ?? parkFromHash(link.current)
    if (!host) return
    followed.current = true
    void visitPark(host)
  }, [authed, visitPark])

  /**
   * The host, saying which map the room is in.
   *
   * ⚠️ ONLY WHEN I AM ACTUALLY THE HOST OF THE MAP I AM STANDING IN. `hostRoom` is the room my
   * account owns and `walkingMap.room` is the room I am walking — they differ whenever I am a
   * guest somewhere, and sending a scene then would be one guest telling everybody else where
   * they are standing. The relay has to enforce that too (it is the only place it cannot be
   * lied about); this is the client not even trying.
   *
   * ⚠️ AND IT GOES OUT ON EVERY CHANGE, not once on arrival. Somebody who joins later is told
   * by the roster — see the relay's replay — so this only has to cover the people already here.
   */
  const [walking, setWalking] = useState(false)
  /* the little map, pressed big on a phone — see .park-map-tap */
  const [bigMap, setBigMap] = useState(false)
  /** bumped whenever the roster changes, so the render follows without owning the positions */
  const [roster, setRoster] = useState(0)

  const mine = pets[pick] ?? pets[0]
  /**
   * ⚠️ OUT OF THE PICTURES ALREADY HERE, not a new prop and not a second store. `extras`
   * is every kept drawing that is not one of your creatures, which is exactly the set a map
   * can come from — and mapOf already refuses anything that does not name a place, which is
   * the check that stopped every creature in the gallery reading as a four-place map.
   */
  const layerMaps = useMemo(() => extras.filter((a) => mapOf(a.art).length > 0), [extras])
  /** the ones made by stamping things onto a field — see MapMaker */
  const stamped = useSyncExternalStore(subscribeMaps, parkMaps, parkMaps)
  /** what an address may name: your own maps from both makers, the newer maker first, as below */
  const ownMaps = useMemo(() => [...stamped, ...layerMaps], [stamped, layerMaps])
  /* a save's door lands at the gate with its minion or its map already chosen, and never while
     somebody is walking — see handoff.ts */
  useParkArrival({ walking, pets, maps: ownMaps, setPick, setMapPick })
  /**
   * Every map you can walk, whichever maker made it.
   *
   * ⚠️ ONE LIST, BECAUSE THE PICKER IS ONE QUESTION. "Which park" is the thing being
   * asked; how a map was built is this file's problem and not the reader's, so each entry
   * carries the function that turns it into places and nothing here branches on which kind it
   * is again.
   *
   * ⚠️ STAMPED ONES FIRST, so a name held by both resolves to the newer maker. The old
   * reader is on its way out and a collision should not favour the thing being replaced.
   */
  const walkable = useMemo(
    () => [
      /* ⚠️ the ground is a plain value rather than a function, because unlike `places` it is
         already a drawing — there is nothing to convert and nothing to recompute */
      ...stamped.map((m) => ({
        name: m.name,
        drawn: false,
        places: () => placesOf(m.doc),
        /* ⚠️ a function, like `places`, because unpacking the grid and merging it into boxes
           is real work and this list is rebuilt whenever the gallery changes — doing it here
           would do it for every map you are NOT walking, several times a session */
        blocks: () => {
          const cells = readZone(m.doc.block)
          return cells ? zoneWalls(cells) : []
        },
        ground: m.doc.ground,
        spawn: m.doc.spawn,
        doors: m.doc.doors,
        /* ⚠️ a function like `places`, for the same reason: this list is rebuilt whenever the
           gallery changes, and reading every map's creatures to walk one of them is work done
           for every map you are NOT in */
        lives: () => livesOf(m.doc),
        /**
         * ⚠️ A MAP OF YOUR OWN IS YOURS ALONE *UNLESS YOU ARE HOSTING IT*. Without this the host
         * is the one person who cannot meet anybody in their own park: joinPark refuses a drawn
         * world with no room, and the local copy had none even while the same map was open to
         * friends. Hosting is what gives it one, and it is the SAME room id the guests fetched —
         * so the relay room name matches theirs by construction, which is the whole guarantee.
         */
        room: (hosting === m.name ? hostRoom : null) as string | null,
      })),
      /* ⚠️ somebody else's, and the ONLY entries with a room on them — which is what lets
         joinPark open a socket for them while a map of your own still refuses */
      ...visiting.map((v) => ({
        name: v.host + '’s ' + v.mapName,
        drawn: false,
        places: () => placesOf(v.doc),
        blocks: () => {
          const cells = readZone(v.doc.block)
          return cells ? zoneWalls(cells) : []
        },
        ground: v.doc.ground,
        spawn: v.doc.spawn,
        doors: v.doc.doors,
        lives: () => livesOf(v.doc),
        room: v.roomId as string | null,
      })),
      /* a layer-named map has no ground, no spawn and no zones, and never will; that reader is
         on its way out */
      ...layerMaps.map((a) => ({
        name: a.name,
        drawn: true,
        places: () => mapOf(a.art),
        blocks: () => [],
        ground: null,
        spawn: null,
        doors: [],
        /* a layer-named map cannot carry creatures and never will — that reader is on its way out */
        lives: () => [],
        room: null as string | null,
      })),
    ],
    [stamped, layerMaps, visiting, hosting, hostRoom],
  )
  const maps = walkable
  useSyncExternalStore(subscribeRenamed, renamesSoFar, renamesSoFar)
  const walkingMap = mapCalled(maps, mapPicked)
  /**
   * ⚠️ THE ROOM AS A STRING, BECAUSE `walkingMap` IS A FRESH OBJECT EVERY RENDER. `maps` is
   * rebuilt whenever the gallery changes and `find` hands back a new object each time — the
   * trap this file already documents one screen up, where it says a chosen map "is a fresh
   * object every time, so keeping a picture in another tab would have reconnected the park
   * underneath somebody standing in it". As an effect dependency it fires on every render,
   * which for the host's scene would be a message to everybody in the room per frame of React.
   */
  const walkingRoom = walkingMap?.room ?? null

  /**
   * The host, saying which map the room is in.
   *
   * ⚠️ ONLY WHEN I AM THE HOST OF THE MAP I AM STANDING IN. `hostRoom` is the room my account
   * owns; `walkingMap.room` is the room I am walking. They differ whenever I am a guest
   * somewhere, and sending a scene then would be one guest telling everybody else where they
   * are standing. The relay has to refuse that too — it is the only place it cannot be lied
   * about — but the client should not even try.
   *
   * ⚠️ ON EVERY CHANGE, NOT ONCE ON ARRIVAL. Whoever joins later is told by the roster (see the
   * relay's replay), so this only has to reach the people already here.
   */
  useEffect(() => {
    const p = park.current
    if (!p || !walking) return
    if (!hostRoom || !hostMap || walkingRoom !== hostRoom) return
    sceneAt.current += 1
    p.setScene({ map: hostMap, at: sceneAt.current })
  }, [walking, hostRoom, hostMap, walkingRoom, roster])

  /**
   * The guest, following it.
   *
   * ⚠️ FETCH, THEN MOVE — NEVER THE OTHER WAY ROUND. Swapping the world first leaves somebody
   * standing on the previous map for the length of a request, which is the exact disagreement
   * joinPark's old blanket refusal existed to prevent. If the fetch fails there is nothing safe
   * to stand on, so the honest answer is to leave rather than to stay somewhere nobody else is.
   *
   * ⚠️ MOVING MEANS CHANGING `mapPick`, which re-runs the join effect — world and socket
   * together, which is the invariant that effect's own note is about. It costs a leave and a
   * rejoin of the same relay room, and that is the right price: a map change IS a re-entry, and
   * the alternative is setting the world outside the one effect that owns it.
   */
  useEffect(() => {
    const sc = state.current.scene
    if (!sc || sc.at <= sceneDone.current) return
    if (!walkingRoom) return
    /* my own park: the scene is mine and I am already standing in what it says */
    if (hostRoom && hostRoom === walkingRoom) return
    const mine = visiting.find((v) => v.roomId === walkingRoom)
    if (!mine || !sc.map || sc.map === mine.mapName) return
    sceneDone.current = sc.at
    const want = sc.map
    void fetchParkMap(walkingRoom).then((doc) => {
      if (!doc) {
        setWalking(false)
        setParkSaid('The host moved somewhere this browser could not fetch.')
        return
      }
      setVisiting((was) =>
        was.map((v) => (v.roomId === walkingRoom ? { ...v, mapName: want, doc } : v)),
      )
      setMapPick(mine.host + '’s ' + want)
    })
  }, [roster, walkingRoom, hostRoom, visiting, setMapPick])

  /**
   * ⚠️ THE NAME IS WHAT THE SOCKET DEPENDS ON, NOT THE DRAWING, and this is the same
   * trap myArt was already written around one note below. `maps` is rebuilt whenever `extras`
   * is, `extras` is rebuilt whenever the gallery changes, and a chosen map read straight out
   * of it is a fresh object every time — so keeping a picture in another tab would have
   * reconnected the park underneath somebody standing in it. A string cannot do that.
   */
  const mapsRef = useRef(maps)
  mapsRef.current = maps
  const doors = walkingMap?.doors ?? EMPTY_DOORS
  /**
   * ⚠️ READ BY THE FRAME LOOP, WHICH IS WHY IT IS A REF. The loop is started once per join
   * and closes over what it can see then; a door added to the list afterwards would never be
   * walked into. Same reason `mapsRef` exists three lines up.
   */
  const doorsRef = useRef(doors)
  doorsRef.current = doors
  /**
   * ⚠️ YOU ARRIVE STANDING ON SOMETHING, AND THAT MUST NOT COUNT. A door drops you at the
   * far map's starting point, which can itself be on a door — and two doors pointing at each
   * other would then bounce you between maps every frame forever. So a door only fires once
   * you have been clear of every door since you arrived.
   */
  const doorArmed = useRef(false)
  /** whether the one air dash has been spent since leaving the ground — see the roll below */
  const dashedAloft = useRef(false)
  /**
   * ⚠️ THE DRAWING, NOT THE WRAPPER AROUND IT, is what the socket depends on. The effect below
   * owns the connection and uses only the art and the name — so depending on the object that
   * holds them makes the park reconnect every time somebody upstream rebuilds that object, which
   * is a bug this has already had once. GamesRoom memoises its side; this is the other half, and
   * it is the half that cannot be broken from outside.
   */
  const myArt = mine?.art
  /* ⚠️ a ref, because the animation loop needs it and depending on it there would rebuild the
     loop whenever the picker changed. The name of the creature you are PLAYING, which is what
     a win pays for — see budget.ts. */
  const myPetName = useRef('')
  myPetName.current = mine?.name ?? ''
  /**
   * Whether your creature is too detailed to go down the wire.
   *
   * ⚠️ WHICH IS ONLY A QUESTION WHERE THERE IS A WIRE, and both places that read it have
   * to say so. lookFits asks what the relay will accept; a map you drew opens no socket at
   * all — joinPark refuses it outright — so nothing about you is sent to anybody and there
   * is nothing for the limit to protect. Read bare, it disabled the Walk button on a drawn
   * map and explained the block as "too many strokes to send to everybody in the park",
   * which shut the map maker's output off from exactly the people most likely to have drawn
   * a detailed creature, for the sake of an audience that mode guarantees there is none of.
   *
   * The account gate is a different question and is not paired with this one: the park is
   * members-only on your own map too.
   */
  const tooBig = useMemo(() => (myArt ? !lookFits(myArt) : false), [myArt])

  /* ⚠️ read once per creature, never per frame — rigOf walks every stroke */
  /**
   * How many of its named parts this creature has earned the right to use.
   *
   * ⚠️ THE PARK IS WHERE A BUDGET MEANS ANYTHING, because the park is where a part becomes an
   * ability. The paint room draws every layer and always will — over-budget parts are asleep,
   * not deleted, and a sleeping part still breathes with the rest of the body. See inPlay.
   *
   * ⚠️ BUT ITS FIGHT READOUTS ASK THE SAME BUDGET, the same way this does — wins by name, through
   * the store — because they are a prediction of this room. They did not, for a long time, and
   * Paint showed `✓ hit` on a minion that walked in here with no hit.
   */
  /* ⚠️ READ THROUGH THE STORE, not called during render. winsWith reads localStorage, which
     React cannot see changing — subscribing means a slot earned this session takes effect
     without a reload, and it keeps the dependency honest rather than passing a tick the lint
     rule can only call unnecessary. */
  const foughtWith = useSyncExternalStore(
    subscribeWins,
    () => winsWith(mine?.name ?? ''),
    () => 0,
  )
  const myBudget = mine ? partsAllowed(foughtWith) : PART_BASE

  const myMoves = useMemo<Attack[]>(
    () => (myArt ? movesOf(myArt, myBudget) : []),
    [myArt, myBudget],
  )
  /* ⚠️ the pose your creature winds up in, memoised beside the moves it belongs to — stagesOf
     walks every stroke and this room renders every frame. See posedAt. */
  const myStages = useMemo(() => (myArt ? stagesOf(myArt) : NO_STAGES), [myArt])
  /* ⚠️ THE SPELL YOU DREW, BAKED ONCE — see bakeSpell. null when nobody drew one, which is what
     lets a patch keep the colour it has always had rather than branch on every frame. */
  const mySpell = useMemo(() => (myArt ? bakeSpell(myArt) : null), [myArt])
  const boss = useRef<Boss | null>(null)
  const [bossShown, setBossShown] = useState<Boss | null>(null)
  const [bossPick, setBossPick] = useState(0)
  /** when your boss was beaten, so it can take itself away — see BOSS_LINGER */
  const bossDoneAt = useRef(0)
  /**
   * What the fight cost, so beating something is an event rather than a thing that stops.
   *
   * ⚠️ ASKED DIRECTLY AND NOT ANSWERED FOR A LONG TIME: "i hit it and it disappeared and this
   * popped up ... now what". A boss went grey, lingered and vanished, and the only thing on the
   * screen afterwards was the same description it had before the fight. How long it took and
   * what it cost you are the two facts that make a win a result, and both were already being
   * counted for other reasons.
   */
  const fightFrom = useRef(0)
  const fightDowns = useRef(0)
  const [result, setResult] = useState<{
    name: string
    secs: number
    downs: number
    best: boolean
    win: { beaten: number; best: number }
  } | null>(null)
  /**
   * What somebody else's boss can throw, worked out once from the drawing they sent.
   *
   * ⚠️ THE SAME BARGAIN AS A PEER'S MOVE TABLE. Its drawing arrived when it was called out, so
   * its reach, timing and bite are already knowable here — and rigOf walks every stroke, which is
   * not a thing to do sixty times a second for a creature that has not changed.
   */
  const echoKit = useRef<{
    by: string
    moves: Attack[]
    wide: number
    /**
     * ⚠️ WORKED OUT HERE, NOT SENT. A boss's size, health, pace and nerve are a pure function
     * of its drawing — which arrived when it was called out — so both ends reach the same answer
     * from the same picture with nothing about it on the wire. What matters is that this end uses
     * the SAME scale the host does: reach is multiplied by it, so a remote boss sized at a
     * constant would have a hitbox that disagreed with the one hitting you.
     */
    temper: Temper
    stages: ReturnType<typeof stagesOf>
  } | null>(null)
  const myWide = useMemo(() => (myArt ? petWide(myArt) : 0.2), [myArt])
  /**
   * What your own creature is like, read the same way a boss's is.
   *
   * ⚠️ THE SAME temperOf A BOSS GETS. Its casts list is what you throw with E, so the big
   * thing your creature does is the big thing it would do if somebody else were fighting it —
   * one reading of a drawing, used from both ends.
   */
  /**
   * Which way you are aiming.
   *
   * ⚠️ THE POINTER IF YOU HAVE ONE, THE KEYS IF YOU DO NOT, and the keyboard scheme is
   * untouched — asked for as "i want the mouse to be used for aim and activity along side wasd
   * q e 1234". A mouse gives a direction a keyboard cannot: eight octants is what W/S+F/G can
   * express, and a cursor is continuous, which is the difference between pointing an attack
   * and picking one of eight.
   *
   * ⚠️ IT AIMS FROM THE FEET, because that is where every attack is measured from — stepFrom
   * takes the creature's spot, so aiming from anywhere else would point the cursor at one
   * place and the swing at another.
   *
   * ⚠️ AND W/S STILL PICK WHICH OF THE SIX. The cursor says WHERE, the modifiers say high, low
   * or neither — two separate questions that were only ever answered by one control because a
   * keyboard had nothing else to answer them with.
   */
  const aimNow = useCallback((fallback: Aimed): Aimed => {
    const p = point.current
    const box = sizeRef.current
    if (!p || box.w < 2) return aimFromKeys(held.current, fallback)
    const me = onScreen(you.current, cam.current)
    return aimFromPoint((p.fx - me.x) * box.w, (p.fy - me.y) * box.h, fallback)
  }, [])

  /* which landmarks are ground you can stand on, and how high — see ground.ts */
  /**
   * ⚠️ THE PARK ITSELF CAN CHANGE NOW — see setWorld. Read through the store rather than
   * called, for the reason the budget memo already documents: worldMarks reads a module
   * variable React cannot see changing, so subscribing is both what makes the room redraw and
   * what keeps the dependency honest instead of a tick the lint rule can only call unnecessary.
   * Both return the same array identity until the park actually changes.
   */
  const shownMarks = useSyncExternalStore(subscribeWorld, worldMarks, worldMarks)
  const shownPlanes = useSyncExternalStore(subscribeWorld, worldPlanes, worldPlanes)
  const raised = useMemo(() => new Map(shownPlanes.map((g) => [g.name, g.top])), [shownPlanes])

  /**
   * Which pose a creature of yours is in.
   *
   * ⚠️ THE PARK USED NONE OF THEM. Six stances have existed in rig.ts since the pets room did,
   * and this room passed exactly zero — so walking, guarding, swinging, jumping, gliding and
   * being thrown at the floor were all `idle` with the clock sped up or slowed down. That is
   * the animation gap, and closing it needed no drawing at all: a stance is seven numbers.
   *
   * ⚠️ ORDER IS THE WHOLE LOGIC. The most committed thing a creature is doing wins, because
   * that is the one a player needs to read — a dive while also technically moving is a dive.
   */
  const poseOfMine = (w: Striker, down: boolean, cast: boolean, sneak: boolean): Stance =>
    poseOf({
      down,
      dive: w.dive,
      roll: w.dodge > 0,
      swing: w.swing > 0,
      aloft: aloft(w),
      gliding: w.vz < 0 && w.float > 0 && w.glide < 1,
      /* ⚠️ STUN AND HOLD, THE SAME POSE. One is being knocked about and the other is the
         freeze on contact; both are a creature that has just been hit and could not steer. */
      hurt: w.stun > 0 || w.hold > 0,
      cast,
      /* ⚠️ creeping IS a crouch, and it borrows the guard's pose rather than inventing a
         second one — the two never read as the same thing because a guard draws an arc */
      braced: w.braced || sneak,
      moving: w.moving,
    })

  const myKit = useMemo(() => (myArt ? temperOf(myArt) : null), [myArt])
  /**
   * How your creature moves, off the same drawing everything else here comes from.
   *
   * ⚠️ traitsOf, NOT A SECOND IDEA OF WHAT LEGS DO. The platformer has read legs, wings and
   * floats into speed, jump, gravity and glide since the pets room existed, and the park was
   * the one room where a drawing's body made no difference to how it got about — every
   * creature walked at one speed and jumped one height. Asked for as "jump + minion ability
   * movement": the abilities were already derived, they just were not plugged in here.
   */
  const myTraits = useMemo(
    () => (myArt ? traitsOf(inPlay(rigOf(myArt), myBudget)) : PLAIN),
    [myArt, myBudget],
  )

  /**
   * The same four traits, in words, for the line under the bar.
   *
   * ⚠️ traitWords, WHICH PetPlay AND PetFight ALREADY SAY. Three rooms reading the same
   * drawing should not have three vocabularies for it — "glides" has to mean the same thing
   * in the maker and in the fight or the maker is lying.
   *
   * ⚠️ AND IT IS THE CAPPED RIG, because myTraits is. A creature whose wing is asleep for
   * want of a slot does not say it glides here, which is the point: the line describes what
   * the thing will actually do when you press the key, not what it was drawn with.
   */
  const myWords = useMemo(() => traitWords(myTraits), [myTraits])
  /**
   * ⚠️ FOR THE JOIN, WHICH READS THE TRAITS ONCE, TO PUT YOU DOWN. They were in its deps, and they
   * change mid-walk: a creature's 3rd, 8th, 15th, 24th and 35th win earns a part slot, which moves
   * myBudget and rebuilds this. So winning a fight left the relay, put the world back, dropped the
   * wave and respawned you — in the shared park, somewhere random (#534, ParkRoom.engine.test).
   * The join reads them here; an effect below hands a new set to the creature you already are.
   */
  const traitsRef = useRef(myTraits)
  traitsRef.current = myTraits

  /* ⚠️ the drawing again, not the wrapper — this one feeds the animation loop's deps, and a
     loop rebuilt every render is a loop whose clock starts again every render */
  /** what can be stood up: your minions first, then the rest of your drawings */
  const bossable = useMemo(() => [...pets, ...extras], [pets, extras])
  const bossArt = (bossable[bossPick] ?? bossable[0])?.art
  const bossKit = useMemo(
    () =>
      bossArt
        ? {
            moves: bossMoves(bossArt),
            wide: bossWide(bossArt),
            temper: temperOf(bossArt),
            /* ⚠️ with the moves, because it is part of how they LOOK and the two must not be read
               from different drawings — see posedAt */
            stages: stagesOf(bossArt),
          }
        : null,
    [bossArt],
  )
  /**
   * ⚠️ FOR THE FRAME LOOP, WHICH ASKS IT EVERY FRAME. It was in the loop's deps, and the boss
   * picker is on screen while you walk, so choosing a different drawing to fight restarted the loop
   * — and the loop's clock with it, which is what the wanderers are a function of (#534,
   * ParkRoom.engine.test). Read fresh each frame, the loop sees a new pick without starting over.
   */
  const bossKitRef = useRef(bossKit)
  bossKitRef.current = bossKit

  /**
   * A wave of the chosen creature, at the size there are a lot of.
   *
   * ⚠️ THE SAME DRAWING THE BOSS WOULD BE, because a role is how much of a creature you get and
   * not a different creature — see minionOf. Picking the boss picks the wave, which means one
   * control decides both and the thing you are about to fight is the thing the picker named.
   *
   * ⚠️ ON A DRAWN MAP ONLY, AND THAT IS A DELIBERATE CEILING RATHER THAN A FIRST STEP. The shared
   * field has a relay, and forty creatures cannot each be a message — cast.ts holds the line that
   * nothing new goes over the wire and holds it for a boss's whole repertoire. A wave that spawns
   * from a seed everyone has and steers by positions everyone already receives would keep that
   * bargain, but derived motion drifts and nothing here corrects it yet. A map you drew refuses
   * the socket outright (see joinPark), so there is no second screen to disagree with: the one
   * mode where this is honest today is the one it is in.
   *
   * ⚠️ AND IT IS CALLED OUT, LIKE A BOSS. A map is also somewhere to walk about, and waves that
   * arrived on their own would take that away from everyone who wanted the other thing.
   */
  /** `cut` and `zapped` are which swing and which cast last hit this one — see the `cut` note */
  const mobs = useRef<
    Array<
      Mob & {
        hp: number
        cut: number
        zapped: number
        bit: number
        fed: boolean
        gone: number
        /** seconds into a flinch, or -1 for one that is not being rocked — see flinchOf */
        hurt: number
      }
    >
  >([])
  /**
   * ⚠️ THE WAVE'S OWN NUMBER AND SIZE LIVE HERE, not read off `waveNo` inside the loop. The loop
   * closes over what it was built with, and a count it reads from state is a count that is right
   * until the next wave and then quietly one behind. The kit is already the per-wave record.
   */
  const mobKit = useRef<{
    kind: Minion
    baked: Baked | null
    down: Baked | null
    /** the `hurt` pose, or null when nobody drew one — see bakePose */
    hurt: Baked | null
    wide: number
    no: number
    were: number
  } | null>(null)
  /**
   * The creatures that LIVE on the map you are in — see wild.ts.
   *
   * ⚠️ A SECOND ARRAY RATHER THAN THE WAVE'S, and deliberately so. The crowd bakes ONE sprite
   * shared by every mob in it, which is right for forty copies of one thing and cannot express
   * a map with three different creatures stamped on it. Teaching that block to carry a list of
   * kits would be refactoring two hundred lines of working fight to add a feature beside it; a
   * second array costs a blit pass and leaves the wave exactly as it was.
   *
   * ⚠️ ONE BAKE PER DRAWING, NOT PER CREATURE. Ten of one thing is ten positions and one
   * stamp — the same economy the map's palette makes, for the same reason.
   */
  const wildKits = useRef<Array<{ kind: Minion; baked: Baked | null; wide: number }>>([])
  const wilds = useRef<Array<Wild & Felled>>([])
  /**
   * How many waves you have CLEARED here, which is not how many have been called.
   *
   * ⚠️ IT COUNTED SPAWNS, AND THAT MADE EVERY OTHER QUESTION AWKWARD. Leaving the park reset it,
   * so walking out to look at something started the escalation over; sending a wave away reset it
   * too, so giving up on wave four put you back to ten. Counting what you BEAT answers all three
   * without a rule each: the next wave is always `wavesWon + 1`, so abandoning one means facing
   * the same one again, leaving and coming back resumes, and clearing is the only thing that
   * moves you on. Which is also the only one of the three that should.
   */
  const [wavesWon, setWavesWon] = useState(0)
  const [mobsLeft, setMobsLeft] = useState(0)
  /* ⚠️ MIRRORED IN A REF, because the loop compares the new count against the old one every
     frame and state read inside the loop is the value it closed over rather than the one on
     screen — the same trap dodgeShown and safeShown avoid beside their own setters. */
  const mobsLeftRef = useRef(0)
  /**
   * The wave you just cleared, until you call the next one.
   *
   * ⚠️ BECAUSE A CLEARED WAVE SAID NOTHING AT ALL — the button flipped back to "Call a wave" and
   * that was the whole announcement. It is the same gap the boss's result line has a shouting
   * note about one screen up: "the end of a fight looked exactly like a fight that had stopped."
   * Shipping the fight and not the full stop is shipping half of it.
   *
   * ⚠️ AND IT SAYS HOW BIG THE NEXT ONE IS, which is the only thing here nobody could work out
   * by looking. The count grows by six a wave and that was invisible: pressing the button again
   * was the only way to find out, by which point you are in it.
   */
  const [waveDone, setWaveDone] = useState<{ no: number; were: number } | null>(null)
  /**
   * What the wave button just did, said on the field.
   *
   * ⚠️ BECAUSE CALLING ONE LOOKED EXACTLY LIKE NOTHING HAPPENING. The wave is real the moment
   * the button is pressed, but it arrives as a ring more than a screen away, so for a couple of
   * seconds the only thing that has changed anywhere is the button's own label, in a toolbar
   * that on a phone is above the field. With a boss out that was reported as the button failing
   * silently (live playtest on build 177d306, 22 Dec 2026): the eye is on the boss, nothing new
   * is on screen, and a second press to "make it work" sends the wave away again.
   *
   * ⚠️ THE SAME LINE A DOOR GETS, for the same reason doorSaid gives: said over the field, where
   * you are looking, and gone by itself after five seconds. And it says the boss is still there
   * when one is, because "did calling a wave replace my boss" is the question that press raises.
   */
  const [waveSaid, setWaveSaid] = useState<string | null>(null)

  /**
   * Put the wave away, wherever it is being put away from.
   *
   * ⚠️ IT EXISTS BECAUSE A WAVE OUTLIVED ITS ROOM, which is the bug the note beside
   * `boss.current = null` in the join effect already describes — and then the wave arrived and
   * walked straight into it. A wave is called on a map you drew, the map path hands back only
   * the world, so calling one and then walking into the SHARED park left ten of your minions
   * chasing you in it: measured at 401 painted samples where there should be none, with no
   * button to get rid of them, because the button is gated on being on a map and the loop is
   * not. The shared park is the one place a derived crowd must never be — it has a relay, and
   * forty creatures nobody sent exist on your screen alone.
   *
   * ⚠️ ONE FUNCTION FOR BOTH EXITS, for the reason canBeHurt's note gives about five call sites
   * that have to agree: a wave is four pieces of state and clearing three of them somewhere is
   * how it comes back.
   *
   * ⚠️ AND IT DOES NOT TOUCH wavesWon, which is the point of counting wins rather than spawns.
   * The crowd must not outlive the room; your place in the run is not the crowd, and walking out
   * of the park to look at something should not be the same thing as giving up.
   */
  const dropWave = useCallback(() => {
    mobs.current = []
    mobKit.current = null
    setMobsLeft(0)
    /* ⚠️ the mirror too, or the loop's "has the count changed" compares against a stale number
       and the first wave after this one never updates the button — see mobsLeftRef */
    mobsLeftRef.current = 0
    setWaveDone(null)
    /* what was said about calling it goes with it. The button that sends a wave away says so
       itself, after this — see waveSaid */
    setWaveSaid(null)
  }, [])
  const swarmCv = useRef<HTMLCanvasElement>(null)
  const waveSeed = useRef(1)
  const swingNo = useRef(0)
  const castNo = useRef(0)

  /** the wandering creatures, in the order wanderAt indexes them */
  const strollPets = useMemo(
    () => pets.filter((_, i) => i !== pick).slice(0, MAX_WANDERERS),
    [pets, pick],
  )
  const wides = useRef<number[]>([])
  wides.current = strollPets.map((p) => petWide(p.art))

  /**
   * Where your casts land, and where your boss's do — both off their own drawings.
   *
   * ⚠️ REFS RATHER THAN DEPS, which is the pattern `wides` above already follows. The loop reads
   * these, so naming them as dependencies would tear the whole thing down and rebuild it —
   * harmless for the creature, which can only change before you walk in, and not for the boss,
   * whose picker is on screen during a fight. Restarting the loop mid-fight to change a
   * multiplier is not a trade worth making.
   *
   * ⚠️ AND shapeOf IS CACHED PER DRAWING, so assigning these every render costs a WeakMap
   * lookup rather than a walk through every stroke.
   */
  const myShape = useRef<CastShape | null>(null)
  myShape.current = shapeOf(myArt)
  const bossShape = useRef<CastShape | null>(null)
  bossShape.current = shapeOf(bossArt)

  const state = useRef<ParkState>({
    me: null,
    here: new Map(),
    boss: null,
    trouble: null,
    scene: null,
    asked: null,
  })
  const park = useRef<Park | null>(null)
  /**
   * Walking through a door, which is three different things depending on whose room you are in.
   *
   * ⚠️ A DOOR IS A LOCAL SWAP ALONE AND AN ASK IN COMPANY, and before this it was always the
   * first — which in a hosted room meant one of two wrong things. Either nothing happened,
   * because the name on a door belongs to the HOST's collection and a guest's own maps have
   * never heard of it; or, for the one name that happened to collide, the guest silently left
   * the party and stood in a map of their own while everybody else carried on without them.
   *
   * ⚠️ THE HOST'S BRANCH MOVES THE ROOM, NOT THE HOST. open_park_room upserts on (owner) and
   * returns the row's id, so pointing the room at another map KEEPS THE ROOM ID — which is the
   * whole reason this works: everybody stays in the same relay room and the scene they are
   * already following tells them where it went. A door that reopened on a new id would scatter
   * the party and leave the host alone in the destination.
   *
   * ⚠️ IT GOES THROUGH openPark RATHER THAN SETTING STATE, because the room's map_id is what a
   * late joiner fetches. Moving the room locally and telling the party would leave the next
   * person through the door fetching the map everybody had already left.
   */
  const throughDoor = useCallback(
    (to: string) => {
      const means = doorMeans({ room: walkingRoom, mine: hostRoom })
      /* alone: my own maps, my own world, nobody to disagree with */
      if (means === 'swap') {
        /* ⚠️ a door to a map that is gone does nothing, and has ALREADY said so: it is drawn
           with "— gone" on it from the moment you can see it, which is a better place to learn
           that than after walking across the map to it. See Door, where dangling is deliberate. */
        if (mapsRef.current.some((m) => m.name === to)) setMapPick(to)
        return
      }
      /* the host: the room's map IS the door, so point the room at it and everybody follows */
      if (means === 'host') {
        if (!mapsRef.current.some((m) => m.name === to)) return
        /* ⚠️ ON THE ACCOUNT, NOT JUST ON THIS MACHINE. open_park_room resolves a name against
           park_maps and refuses otherwise — so a door to a map you have drawn and not kept is
           a door the room cannot go through, and saying which is the difference between a dead
           door and a broken one.
           ⚠️ ONLY WHEN THE ACCOUNT HAS ANSWERED "NO". A list still loading, or one that failed,
           used to say this about a map that may well be there; not knowing asks open_park_room,
           which keeps the rule this sentence describes and refuses in its own words. That call
           writes no map, but it does write the room's audience — which is why doorWidth is the
           room's own, restored on mount, rather than a default. */
        if (onAccount(mineShared, to) === false) {
          setDoorSaid('That map is not on your account yet, so the park cannot go there.')
          return
        }
        void openPark(to, doorWidth).then((r) => {
          if (!r.ok) {
            setDoorSaid(r.why)
            return
          }
          setDoorSaid(null)
          /* ⚠️ ALL THREE, OR THE HOST LEAVES THEIR OWN PARK. walkable only puts a room on a map
             of mine while hosting names it — so moving mapPick without hosting would hand
             joinPark a drawn world with no room, which it refuses outright. */
          setHosting(to)
          setHostMap(to)
          setMapPick(to)
        })
        return
      }
      /* a guest: ask, and do not move. The scene is what moves you — see Asked */
      park.current?.askDoor(to)
      setDoorSaid('Asked the host to open that door.')
    },
    [walkingRoom, hostRoom, mineShared, doorWidth, setMapPick],
  )
  /* ⚠️ A REF FOR THE SAME REASON mapsRef IS ONE: the frame loop is started once per join and
     closes over what it can see then, so a callback rebuilt by a later render would never be
     the one a door calls. */
  const throughDoorRef = useRef(throughDoor)
  throughDoorRef.current = throughDoor
  /** the newest ask I have answered, so one ask is one answer — see Asked */
  const askedDone = useRef(0)
  /**
   * The host, answering an ask.
   *
   * ⚠️ AGAINST THE DOORS OF THE MAP WE ARE IN, AND THIS IS THE CHECK THE RELAY CANNOT DO. The
   * name arrives off the wire, so it is a name a guest chose: honoured as given, one guest could
   * walk the whole room to any map on my account by naming it. A door that is actually in the
   * map everybody is standing in is the only thing anybody can ask for.
   *
   * ⚠️ AND NOT THE MAP WE ARE ALREADY IN. open_park_room on the same map is harmless in the
   * database and not on screen — it changes hostMap, which republishes the scene, which bounces
   * everybody through a leave and a rejoin for no reason. Asked for repeatedly it would be a
   * way to keep a park unusable.
   */
  useEffect(() => {
    const a = state.current.asked
    if (!a || a.n <= askedDone.current) return
    askedDone.current = a.n
    if (!walking || doorMeans({ room: walkingRoom, mine: hostRoom }) !== 'host') return
    if (a.to === hostMap) return
    if (!doorsRef.current.some((d: Door) => d.to === a.to)) return
    throughDoorRef.current(a.to)
  }, [roster, walking, hostRoom, walkingRoom, hostMap])
  /* a door's answer is about the door, so it goes when the moment does */
  useEffect(() => {
    if (!doorSaid) return
    const t = setTimeout(() => setDoorSaid(null), 5000)
    return () => clearTimeout(t)
  }, [doorSaid])
  /* and so does the wave's: by the time five seconds have gone the wave itself is on screen */
  useEffect(() => {
    if (!waveSaid) return
    const t = setTimeout(() => setWaveSaid(null), 5000)
    return () => clearTimeout(t)
  }, [waveSaid])
  const you = useRef<Striker>(restingStriker(restingWalker()))
  /**
   * Seconds left of being knocked out, 0 when you are on your feet.
   *
   * ⚠️ A REF DRIVEN PER FRAME, A STATE FLIPPED TWICE. The countdown belongs with everything
   * else the loop owns; only going down and getting up are worth a render, which is what
   * `knocked` is for.
   */
  const downFor = useRef(0)
  const [knocked, setKnocked] = useState(false)
  /**
   * A thing to hit that hits nothing back.
   *
   * ⚠️ BECAUSE YOU CANNOT TUNE A SWING AGAINST SOMETHING THAT MOVES. A boss circles, backs
   * off and swings back, so "did that land" and "was it even still there" are the same question
   * — which is most of why the reach of a move is hard to feel. A dummy stands exactly still and
   * counts, so the only variable left is the swing.
   *
   * ⚠️ A REF FOR THE POSITION, A STATE FOR WHAT IS DRAWN, the same split everything else in
   * this loop uses: the hit test runs sixty times a second and a render does not.
   */
  /**
   * ⚠️ THE RHYTHM LIVES BESIDE THE DUMMY RATHER THAN INSIDE IT, so that turning sparring off
   * leaves the still target exactly as it was — its whole value is being the one thing in the
   * park with no variables in it, and a half-cleared attack clock is a variable.
   */
  const spar = useRef<{ on: boolean; t: number; turn: number; aim: Aimed; low: boolean }>({
    on: false,
    t: 0,
    turn: 0,
    aim: { x: 1, y: 0 },
    low: false,
  })
  const [sparring, setSparring] = useState(false)
  const sparHit = useRef(false)
  const dummy = useRef<{ x: number; y: number; hurt: number; hits: number; lit: number } | null>(
    null,
  )
  const [dummyShown, setDummyShown] = useState<{
    x: number
    y: number
    hurt: number
    hits: number
    lit: number
  } | null>(null)
  /**
   * ⚠️ DRAWN FROM THE SAME CALLS THE HIT TEST MAKES, which is the whole point of it. A debug
   * overlay that draws its own idea of a hitbox is a second implementation, and a second
   * implementation is the thing that was wrong in the first place — the maker's preview and the
   * park disagreed by 43% on a tail sweep and nobody could see it. These boxes come out of
   * strikeArea and footOf, so if they are wrong the game is wrong in exactly the same way.
   */
  /**
   * Where the boss is about to hit, and how close that is — see strikeTell.
   *
   * ⚠️ A STATE RATHER THAN A REF, because unlike the debug boxes this is always on and has
   * to redraw. It is one small object a frame, set beside setShownYou which already runs every
   * frame, so it costs a render that was happening anyway.
   */
  const [tell, setTell] = useState<{ swipe: Swipe; ready: number } | null>(null)
  const [debug, setDebug] = useState(false)
  /* the loop is installed once; a ref is how a toggle reaches inside it without rebuilding it */
  /* ⚠️ one cast is one hit on you, however many patches it is made of — see the wave */
  const castSpent = useRef(false)
  /** the same one-cast-one-hit rule, for a boss somebody else is running */
  const theirCastSpent = useRef(false)
  /**
   * Your own big committed thing, and how long before another.
   *
   * ⚠️ THE BOSS HAD THREE OF THESE AND YOU HAD NONE, which is the asymmetry that had been
   * growing all session: every addition was on its side of the fight. The machinery was already
   * here — patchesOf, inPatch, the ground telegraph — and the only thing missing was a way for a
   * player to reach it.
   *
   * ⚠️ AND IT IS YOUR CREATURE'S FAVOURITE, not a fourth thing to learn. temperOf already
   * works out which of the three a drawing leans towards; that lean is now something you get to
   * throw rather than only something thrown at you.
   */
  const myCast = useRef<{ kind: CastKind; t: number; charge: number } | null>(null)
  /**
   * Seconds the throw key has been held, before it becomes a bolt.
   *
   * ⚠️ A REF AND NOT PART OF myCast, because it is the state BEFORE there is a cast. The
   * bolt does not exist yet while you are winding up — nothing is in the air, nothing can hurt
   * anybody, and releasing is what makes it a thing.
   */
  const winding = useRef(0)
  /**
   * How long until each big move comes back, and the floor between any two of them.
   *
   * ⚠️ ONE WAIT PER KIND, WHICH OVERTURNS A DECISION MADE ON PURPOSE. The note this replaces
   * argued for a single shared wait: "what keeps three casts from being three times the
   * casting... Three separate cooldowns would have been a different feature — chain all three,
   * then wait — and a much harder one to balance against a boss." That reading is right, and
   * the feature is now the other one, deliberately: you choose your three, so they have to be a
   * rotation rather than one wait spent three ways.
   *
   * ⚠️ AND NOTHING SPACES THEM BUT THE CASTS THEMSELVES, which is enough and was the surprise.
   * A cast holds you for its own time — 1.2s to 1.9s — and no other can start while one runs,
   * so the full kit back to back already costs about four and a half seconds of standing there.
   * A second, invisible lockout on top of that was written here and taken out: see loadout.ts.
   */
  const myCastRest = useRef<Partial<Record<CastKind, number>>>({})
  /** the last wait the belt was told about, so an unchanged frame is not a render */
  const barsShown = useRef('')
  const restOf = (k: CastKind) => myCastRest.current[k] ?? 0
  const [casting, setCasting] = useState<CastKind | null>(null)
  /**
   * How far a bolt has been wound up, 0 to 1, for the chip to fill.
   *
   * ⚠️ A CHARGE NOBODY CAN SEE IS A KEY THAT APPEARS TO DO NOTHING. Holding the throw
   * did exactly that: no bolt, no sound, no change, and then a bigger one arrived on the
   * release. Anybody would let go early and conclude the key was broken. The mechanic is only
   * worth having if the winding is the visible part — see BOLT_UP.
   *
   * ⚠️ AND IT IS STEPPED RATHER THAN CONTINUOUS. It only reaches state when it has moved
   * a twentieth, because this runs on every frame of the loop and a fill nobody can see
   * changing is not worth a render.
   */
  const [wound, setWound] = useState(0)
  const woundShown = useRef(0)
  /**
   * ⚠️ WHICH ONE, NOT WHETHER. A creature has always had three big moves — temper.ts scores
   * all three off the drawing and sorts them best-first — and the boss has always rotated
   * through the lot while the player only ever got casts[0]. Two thirds of that table was
   * worked out every frame and thrown away, which is the sort of thing that reads as a missing
   * feature to whoever drew the creature and as dead code to whoever reads the file.
   *
   * 0 is nothing and 1..3 are the slots, so the rising edge can tell "pressed 2 while holding
   * 1" from "still holding 1" — which a boolean cannot.
   */
  const castWanted = useRef(0)
  /**
   * Which cast the MOUSE is holding down, or 0.
   *
   * ⚠️ KEPT APART FROM castWanted SO LEAVING THE FIELD CANNOT CANCEL A KEY. The pointer
   * handlers have to let go of what they are holding — a button released outside the window
   * never arrives — but castWanted does not know who pressed it, so clearing it on
   * pointerleave would also cancel a bolt somebody was winding up on E. That is the same shape
   * as the bug where every mouse release emptied `held` and killed the direction you were
   * walking, which cost a fortnight of "the diagonal attack loses a movement output".
   */
  const mouseCast = useRef(0)
  /**
   * Let go of whatever the mouse was holding, and only that.
   *
   * ⚠️ IT CHECKS THE SLOT MATCHES, so a release arriving after something else has taken
   * the slot does not cancel that instead. All three of pointerup, pointerleave and
   * pointercancel can fire for one press, and all three call this.
   */
  const dropMouseCast = () => {
    if (!mouseCast.current) return
    wantCast(mouseCast.current, false)
    mouseCast.current = 0
  }
  /**
   * Which cast a press on one of the CHIPS is holding down, or 0.
   *
   * ⚠️ A THIRD HOLDER, FOR THE SAME REASON mouseCast IS A SECOND ONE. A mouse has no implicit
   * capture, so a chip pressed and slid off never hears the release and has to let go when the
   * pointer leaves it. But pointerleave also fires for a mouse that was merely passing over, and
   * for one that pressed the FIELD and was dragged across a chip. Either would cancel a bolt
   * somebody else is winding: the keyboard's on 1, or the field's own. So the chip remembers
   * what IT pressed, and leaving lets go of that and nothing else.
   */
  const beltCast = useRef(0)
  const dropBeltCast = (slot: number) => {
    if (beltCast.current !== slot) return
    wantCast(slot, false)
    beltCast.current = 0
  }
  /**
   * A slot let go of before the loop ever saw it pressed.
   *
   * ⚠️ BECAUSE A CLICK CAN BE SHORTER THAN A FRAME, and the primary ability now lives
   * on one. The loop reads castWanted once a frame and takes a press as an EDGE against what
   * it read last time — so a press and a release that both land between two frames cancel out
   * and the cast simply never happens. Measured in the pane: a synthetic click did nothing at
   * all, while the same click held over one frame threw the mark. A person's click is 60-120ms
   * and would nearly always survive, but "nearly always" is a control that occasionally ignores
   * you, which is worse than one that is slow.
   *
   * A key has the same edge and never showed it, because nobody taps a key for under 16ms. One
   * rule for both is cheaper than two, and it is the keyboard's latent bug as well.
   */
  const castLetGo = useRef(0)
  /**
   * Press or release a cast slot, however it was asked for.
   *
   * ⚠️ THE RELEASE WAITS FOR THE LOOP TO HAVE SEEN THE PRESS. castHeld is what the loop
   * read last frame, so castHeld === slot is exactly "the press has landed" — and until it
   * has, letting go is deferred rather than done.
   */
  const wantCast = (slot: number, on: boolean) => {
    if (on) {
      castWanted.current = slot
      return
    }
    if (castWanted.current !== slot) return
    if (castHeld.current === slot) castWanted.current = 0
    else castLetGo.current = slot
  }
  /** which slot was wanted last frame, so a press is an edge rather than a hold — see below */
  const castHeld = useRef(0)
  /**
   * The three you are taking in, and what each has left.
   *
   * ⚠️ YOUR CHOICE IN FRONT OF THE DRAWING'S, for one creature only — the one you steer. A
   * boss's three still come straight out of temperOf, which is what gives it character; see
   * loadout.ts for why that suits a boss and not a player.
   */
  const [myLoad, setMyLoad] = useState<CastKind[] | null>(() => loadout())
  const myCasts = useMemo(() => castsFor(myKit?.casts, myLoad), [myKit, myLoad])
  /** seconds until each one comes back, in state because the readout draws the wait */
  const [castLeft, setCastLeft] = useState<Partial<Record<CastKind, number>>>({})
  /** so one cast is one hit on each thing, however many patches it is made of */
  const myCastHit = useRef<Set<string>>(new Set())
  /** Q, held — unlike the dodge this one is a hold all the way through, so no edge is taken */
  const bracing = useRef(false)
  /** one punish per parry, not one per frame it is still flashing */
  const parryShown = useRef(false)
  /** Space, and a press like the dodge, so holding it does not bounce you across the park */
  const hopping = useRef(false)
  const hopped = useRef(false)
  /** Shift, held — a dodge is a press, so the loop takes the rising edge itself */
  const rolling = useRef(false)
  const rolled = useRef(false)
  const [dodging, setDodging] = useState(false)
  const dodgeShown = useRef(false)
  /**
   * Whether you are inside the moment of safety a hit buys — see GRACE.
   *
   * ⚠️ BECAUSE BEING HIT HAD NO PICTURE AT ALL. Your own creature has never flashed: a blow
   * showed as the stagger and a shorter bar, and the grace that follows it showed as nothing,
   * which is the "a derived ability nobody is told about is indistinguishable from no ability"
   * rule applied to the thing that stops a crowd locking you out. One treatment for both halves
   * rather than a second language for the second one — being struck and being briefly
   * untouchable are the same moment, and the dodge already says "untouchable" this way.
   *
   * ⚠️ AN EDGE, NOT A FRAME COUNT, exactly like dodgeShown beside it: this changes twice a hit
   * rather than sixty times a second, so it can be state without the loop paying for it.
   */
  const [spared, setSpared] = useState(false)
  const safeShown = useRef(false)
  /* ⚠️ held, so it is a ref like the guard rather than an edge like the roll — see PARK_KEYS */
  const creeping = useRef(false)
  const [sneaking, setSneaking] = useState(false)
  const sneakShown = useRef(false)
  /** the patches on the ground right now, drawn for everybody — see patchesOf */
  const [patches, setPatches] = useState<Patch[]>([])
  /** yours, drawn apart from the boss's so you can tell whose ground is about to go */
  const [myPatches, setMyPatches] = useState<Patch[]>([])
  /**
   * What the boss is winding up, in words, while it winds it up.
   *
   * ⚠️ THE GROUND SAYS WHERE AND THIS SAYS WHAT. A telegraph tells you to leave a patch; it
   * cannot tell you that a bloom will follow you outward, or that a wave is five in a row and
   * the second one is where people die. Three casts that all light the floor orange are three
   * things you learn by dying to each of them — and the sentences already existed, written for
   * the maker and never shown anywhere.
   */
  const [bossCasting, setBossCasting] = useState<CastKind | null>(null)
  const debugRef = useRef(false)
  debugRef.current = debug
  const boxesOn = useRef(false)
  const [feet, setFeet] = useState<Array<{ k: string; at: Spot; wide: number; scale: number }>>([])
  const [swings, setSwings] = useState<Array<{ k: string; swipe: Swipe }>>([])
  const held = useRef<Steer>({ ...STILL })
  const hitting = useRef<StrikeInput>({ quick: false, heavy: false, up: false, down: false })
  /**
   * Put one of the held things down, or let it go: the one place a key becomes a level.
   *
   * ⚠️ OUT HERE AND NOT INSIDE THE KEY HANDLER, BECAUSE THE LOOP LETS GO OF KEYS TOO NOW. A
   * press shorter than a frame has its release held back until a frame has read it (see `taps`
   * and letGoAt in keys.ts), and the frame is what gives that release. Two effects writing the
   * same seven refs from two copies of this switch is how one of them ends up forgetting the
   * aim.
   *
   * It only ever touches refs, so the copy an effect closed over is as good as this render's.
   */
  const setHold = (what: Hold, on: boolean) => {
    switch (what) {
      /**
       * ⚠️ HELD, LIKE THE GUARD AND UNLIKE THE ROLL. Creeping is a way of going somewhere
       * rather than a thing you do once, so it is a state for as long as you hold it — and it
       * is the one movement key with no cooldown, because the cost is already that it is slow.
       */
      case 'sneak':
        creeping.current = on
        return
      /* ⚠️ Shift, because it is the one key near the movement hand that nothing else here
         wants — F and G are the swings and WASD is the walk */
      case 'roll':
        rolling.current = on
        return
      case 'jump':
        hopping.current = on
        return
      /* ⚠️ V, HELD, AND NOT A SECOND JOB FOR SHIFT. Smash puts the roll on the shield button
         and a direction, which works there because a shield is the default thing your thumb is
         doing; here you are holding a direction almost the whole fight, so the same mapping
         would mean you could never raise a guard while circling — the one moment you want one. */
      case 'guard':
        bracing.current = on
        return
      case 'quick':
      case 'heavy':
        hitting.current[what] = on
        return
      default:
        held.current[what] = on
        /* ⚠️ WHICH WAY YOU ASKED FOR LAST, so holding both does not mean standing still — see
           Steer.lastX. It is only ever set on the way DOWN: a release says nothing about which
           of the two you meant, and clearing it on the way up would hand the axis back to
           whichever key happens to still be latched, which is the fault this exists to absorb. */
        if (on) {
          if (what === 'left' || what === 'right') held.current.lastX = what
          else held.current.lastY = what
        }
        /* the aim is the same two keys you already hold — see the scrap's note on the same rule */
        if (what === 'up' || what === 'down') hitting.current[what] = on
    }
  }
  /**
   * What the keyboard is in the middle of — see Taps in keys.ts.
   *
   * ⚠️ A REF BOTH THE KEY HANDLER AND THE LOOP WRITE, like castLetGo above and for the same
   * job. Those two are different effects with different lifetimes, so what passes between them
   * has to outlive either.
   */
  const taps = useRef<Taps>(noTaps())
  /**
   * Where the pointer is in the field, as a fraction of it, or null while there is none to aim
   * with: until one is used here, and for as long as it is on one of the chips (see the field's
   * onPointerMove).
   *
   * ⚠️ A FRACTION, NOT PIXELS, so the rect is read once per move rather than five times per
   * frame — every aim below asks this, and a getBoundingClientRect in the animation loop is a
   * forced layout on a room that already has enough to do.
   */
  const point = useRef<{ fx: number; fy: number } | null>(null)
  /** bumped when a swing starts or ends, so the render follows without owning the loop */
  const [swingAt, setSwingAt] = useState(0)
  /**
   * The boss, if one has been called out.
   *
   * ⚠️ A ROLE, NOT A KIND. It is one of your own minions — the same drawing, the same rig, the
   * same moves read from the same layer names — stood up bigger with a pool of health and
   * something that actually plays behind it. See boss.ts for why that is the design rather than
   * the shortcut.
   *
   * ⚠️ AND IT IS SHARED, WITH ITS CALLER OWNING IT. This note used to say the opposite —
   * "yours alone for now, nothing about it crosses the wire" — and named sharing as the next
   * piece, needing somebody to own its state. That piece was built: callBoss stands it up for
   * the room, stepBoss sends its position and health from the one screen that decides them, and
   * readBoss is what everybody else draws and swings at. The note outlived the problem it
   * described, which is the more expensive kind of stale: a true warning becomes a false map of
   * what is left to do.
   */
  /**
   * How far each wanderer has been knocked from its path, and how fast it is drifting back.
   *
   * ⚠️ THE PATH STAYS PURE AND THE SHOVE SITS ON TOP. A wanderer is a function of the clock —
   * that is what makes it free — so being hit cannot change where it is; it changes where it is
   * DRAWN, by an offset that decays back to nothing. Nothing accumulates, nothing drifts, and a
   * wanderer that is left alone for a second is exactly where the clock says it should be.
   */
  const nudges = useRef<Array<{ x: number; y: number; till: number }>>([])
  /**
   * The stamps that are rocking, and the bits in the air — see stir.ts.
   *
   * ⚠️ YOURS ALONE, LIKE THE NUDGES ABOVE. Nothing here is sent and nothing here is read by
   * the fight: it is what YOUR swing and YOUR cast did to the scenery on YOUR screen. In a
   * hosted map a friend sees the stamps their own blows reach, and not yours.
   *
   * ⚠️ REFS, NOT STATE. The loop writes them and the canvases read them every frame as it is;
   * as state they would be one more thing the loop's effect could be restarted by.
   */
  const jolts = useRef(new Map<Mark, Jolt>())
  const motes = useRef<Mote[]>([])
  const moteSpot = useRef({ dx: 0, dy: 0 })
  /**
   * ⚠️ AND NOT LEFT PAINTED WHEN YOU WALK OUT. The loop is what clears that canvas and the
   * canvas is there whether or not anybody is walking, so whatever the last frame drew — a bit
   * in mid-air, or one of a wave — would hang over the empty field until somebody walked in.
   */
  useEffect(() => {
    if (!walking) return
    const cv = swarmCv.current
    return () => cv?.getContext('2d')?.clearRect(0, 0, cv.width, cv.height)
  }, [walking])
  const [shownYou, setShownYou] = useState<Striker>(() => restingStriker(restingWalker()))
  /**
   * ⚠️ THE WINDOW EASES RATHER THAN SNAPPING, the same as the platformer's. Locked to you exactly,
   * the whole park slides under a creature that is standing still while it accelerates, and every
   * small correction is a shove to the entire picture.
   */
  const cam = useRef<Spot>({ x: 0, y: 0 })
  const [camAt, setCamAt] = useState<Spot>({ x: 0, y: 0 })
  /* the clock the wanderers are a function of — see wander.ts */
  const [clockAt, setClockAt] = useState(0)
  /* the same clock, where the loop can reach it without depending on a render */
  const clockRef = useRef(0)

  const still = useMotionReduced()
  const stillRef = useRef(still)
  stillRef.current = still

  useEffect(() => {
    const fit = () => {
      const r = field.current?.getBoundingClientRect()
      if (r && r.width > 1) {
        const next = { w: Math.round(r.width), h: Math.round(r.height) }
        sizeRef.current = next
        setSize(next)
      }
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  /**
   * ⚠️ WALKING IN ON A PHONE ENDS WITH THE PAD ON THE SCREEN. Measured at 360x800 on 22 Dec 2026:
   * after Walk, the field's top was at y467 and the pad started at y740, which is under the nav —
   * so the first thing somebody saw of the game they had just started was half a field and no
   * controls, and every session began with a scroll. The pad is the LAST thing the game needs on
   * screen, so bringing its end into view brings the field in above it; the stylesheet gives it
   * a scroll margin that stops it above the nav.
   *
   * ⚠️ ONLY WHERE THERE IS A PAD. It is display: none for a mouse, where the field is already in
   * view under the bar and a page that moved by itself on Walk would be a page that jumped.
   *
   * ⚠️ AND AGAIN WHILE THE ROOM IS STILL ARRIVING, which is what one call on its own got wrong.
   * Measured in the pane on 23 Dec 2026: the first Walk after a load scrolled 28px where 92 were
   * needed and left the pad under the nav, because the lines above the field (what your creature
   * does, what it is as a boss) arrive a render after `walking` does and push everything down by
   * 64px AFTER the page has been put in place. So the room is watched for a little over a second
   * and the pad brought back each time it changes size — and the watching stops the moment a
   * finger or a wheel touches the page, because from then on where the page sits is theirs.
   */
  useEffect(() => {
    if (!walking) return
    const pad = padEl.current
    const room = rootEl.current
    if (!pad || !room || getComputedStyle(pad).display === 'none') return
    const bring = () => pad.scrollIntoView?.({ block: 'end' })
    bring()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(bring)
    watch.observe(room)
    const stop = () => {
      watch.disconnect()
      window.clearTimeout(timer)
      window.removeEventListener('pointerdown', stop, true)
      window.removeEventListener('wheel', stop)
    }
    const timer = window.setTimeout(stop, 1200)
    window.addEventListener('pointerdown', stop, true)
    window.addEventListener('wheel', stop, { passive: true })
    return stop
  }, [walking])

  /* fullscreen can also be left with Escape, which fires no click of ours — so follow the
     browser rather than assuming our own button is the only way out (same as the visualiser) */
  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === stage.current)
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  /**
   * ⚠️ JOINING IS A THING YOU DO, not something a page does to you. Opening a tab should not put
   * you in a room with other people and tell them your name — that is the same rule the corner
   * companion follows, and it matters more here because arriving is visible to everybody else.
   */
  useEffect(() => {
    if (!walking || !myArt) return
    state.current = {
      me: null,
      here: new Map(),
      boss: null,
      trouble: null,
      scene: null,
      asked: null,
    }
    /**
     * ⚠️ THE PARK AND THE SOCKET ARE DECIDED IN ONE PLACE, ON PURPOSE. Which world you
     * are in and whether you are connected to anybody are the same decision — split across
     * two effects they can disagree for a frame, and a frame is all it takes to tell the relay
     * where you are standing in a park nobody else has. So the world is set here, immediately
     * before the join, and put back in the same teardown.
     */
    const drawn = mapCalled(mapsRef.current, mapPicked)
    /* ⚠️ the entry knows how to read itself — see `walkable`, which is why this line does
       not ask which kind of map it was handed */
    const places = drawn ? drawn.places() : null
    /* ⚠️ null means the built-in park, and an OBJECT means "this is a drawn world" however
       little is in it — see setWorld, where that distinction is the whole signature */
    /* ⚠️ the room travels with the world, because joinPark asks the world and not this file —
       see worldRoom, which is what lets the lock lift for a map everybody fetched */
    setWorld(drawn ? { places, blocks: drawn.blocks(), room: drawn.room ?? null } : null)
    /* you have just been put down somewhere, possibly on a door — see doorArmed */
    doorArmed.current = false
    /* ⚠️ and the last map's scenery is not this one's. A mote is drawn at a place in the world,
       so one left over from a blow thrown a moment before a door would hang in the air at the
       same coordinates of the map behind it — and a rock belonging to a stamp that is no longer
       here would still be holding one of the few places there are for them. */
    jolts.current.clear()
    motes.current.length = 0
    /**
     * ⚠️ IN THE MIDDLE OF WHAT YOU DREW, when you drew it.
     *
     * The random spread below exists so two people arriving in the SHARED park do not land on
     * top of each other. A map you drew has nobody else in it, so the spread buys nothing there
     * and costs the whole thing: the world is three screenfuls across, a mark is dropped once it
     * is more than 0.8 of a screen from the camera, and the editor's field is the WHOLE world —
     * so a stamp near its edge is a screen and a half from a spawn near the middle. Reported as
     * placing things and then not being able to find anything on the map.
     *
     * The average of the pieces is not the cleverest possible answer — a map of two far-apart
     * clusters still starts between them — but it is the one that cannot strand you, because
     * every piece pulls the start towards itself.
     */
    /**
     * ⚠️ WHAT THE MAP SAYS, BEFORE WHAT THE MAP IMPLIES. A spawn point is somebody's answer
     * to "where does this begin"; the average below is a guess that only promises not to
     * strand you. A guess must never beat an answer.
     */
    const heart =
      drawn?.spawn ??
      (places?.length
        ? places.reduce(
            (a, pl) => ({ x: a.x + pl.at.x / places.length, y: a.y + pl.at.y / places.length }),
            { x: 0, y: 0 },
          )
        : null)
    const wanted = heart
      ? { x: Math.max(0.06, Math.min(0.94, heart.x)), y: Math.max(0.06, Math.min(0.94, heart.y)) }
      : { x: 0.3 + Math.random() * 0.4, y: 0.35 + Math.random() * 0.4 }
    /**
     * ⚠️ BESIDE A NO-WALK ZONE, NEVER IN ONE. A start point can be put down inside a painted
     * zone: nothing in the maker refuses it, and the maker hides the zone while the start is
     * being placed. The average of the pieces can land in one as well. A creature that began
     * there could jump and swing and not take a step, which was reported as the movement keys
     * being broken (live playtest on build 177d306, 22 Dec 2026).
     *
     * slideAround lets a creature in that state walk out now, so this is not what frees it. It
     * is what stops the walk beginning with a wall drawn over you. The answer is the nearest
     * open ground to look at, inside the same margins the start was already kept to, and the
     * very same spot whenever that spot was open, which is every map with no zone under its
     * start and the whole of the shared park, which has no walls at all.
     */
    const start = putDown(wanted, 0.06)
    you.current = restingStriker(
      restingWalker(start.x, start.y),
      traitsRef.current.jump,
      traitsRef.current.glide,
      traitsRef.current.gravity,
    )
    cam.current = camWant(you.current)
    setCamAt(cam.current)
    /**
     * ⚠️ A BOSS SOMEBODY STAMPED IS STANDING WHEN YOU ARRIVE, which is the whole of "if I stamp
     * a boss on the map it spawns there". Asked for, and the one thing the room already had the
     * shape for: there is exactly one boss, and a map saying where it is answers the question
     * the Call button otherwise answers from where YOU are standing.
     *
     * ⚠️ THE FIRST ONE, AND A MAP WITH TWO IS NOT AN ERROR. The room holds one boss — one name,
     * one health bar, one result line — so a second stamp has nowhere to go. Refusing to load
     * the map would be punishing somebody for experimenting in their own editor; taking the
     * first is the only answer that always works, and the editor can say so later if it ever
     * matters.
     *
     * ⚠️ AND NO SOCKET IS INVOLVED. A drawn map refuses the relay by design (see joinPark), so
     * this boss is yours alone — exactly like one called with the button on the same map, and
     * cleared by the same teardown below.
     */
    /**
     * ⚠️ BUILT ON ARRIVAL AND THROWN AWAY ON LEAVING, like the boss beside it. These are a
     * property of the map you are standing in, not of the session — walking out and back in is
     * how you get the corner you cleared back, which is the whole of "farm".
     */
    wildKits.current = []
    wilds.current = []
    const byArt = new Map<unknown, number>()
    for (const l of drawn?.lives() ?? []) {
      if (l.as !== 'minion') continue
      let k = byArt.get(l.art)
      if (k === undefined) {
        k = wildKits.current.length
        const kind = minionOf(l.art)
        wildKits.current.push({
          kind,
          /* ⚠️ baked here rather than on the first frame it is seen: a detailed creature takes
             110ms, and paying that as somebody walks into the map is a stutter on arrival — the
             same reasoning the wave's kit note gives */
          baked: bakeWalk(l.art, Math.max(2, 54 * kind.scale)),
          wide: petWide(l.art) * kind.scale,
        })
        byArt.set(l.art, k)
      }
      const kind = wildKits.current[k].kind
      wilds.current.push({
        ...wildAt(k, l.at, kind.life, wilds.current.length, kind.pace),
        cut: -1,
        zapped: -1,
        gone: -1,
      })
    }
    const stamped0 = drawn?.lives().find((l) => l.as === 'boss')
    if (stamped0) {
      /* ⚠️ beside a wall and never in one, like you a few lines up — see putDown. A boss
         stamped on a painted zone has never been able to take a step, for the reason you could
         not, and one in a wall cannot see you to come and find you. */
      boss.current = makeBoss(
        stamped0.art.name,
        stamped0.art,
        putDown(
          {
            x: Math.max(0.05, Math.min(0.95, stamped0.at.x)),
            y: Math.max(0.05, Math.min(0.95, stamped0.at.y)),
          },
          0.05,
        ),
      )
      bossDoneAt.current = 0
      setResult(null)
      setBossShown(boss.current)
    }
    const bump = () => setRoster((n) => n + 1)
    /**
     * ⚠️ ONE RELAY ROOM PER HOSTED MAP, NAMED AFTER IT. This is the whole of the guarantee that
     * replaced the old blanket refusal: a client that fetched a different map fetched it from a
     * different hosted room, which is a different name here, which is not this conversation. Two
     * people who meet are two people on one map, structurally rather than by anybody checking.
     */
    /**
     * ⚠️ `park:` IS NOT DECORATION — IT IS THE DOOR. The relay decides what a room is from its
     * NAME: `isPark` is `=== 'park'` or `startsWith('park:')`, and `carriesArt` is built on
     * isPark. carriesArt is what makes the relay ask Supabase to vouch for a socket before
     * anybody sees the drawing it is carrying.
     *
     * This read `pmap-<id>`, which matches neither — so a hosted map would have carried
     * everybody's creature through the one path that does NOT have the picture door on it. The
     * relay's own note says why that door exists: "there is no filter for a picture — so the
     * door is on the thing being carried rather than on the game being played."
     *
     * A room name is a routing decision at the relay, so it has to be spelled the way the relay
     * reads it.
     */
    const wire = drawn?.room ? 'park:' + drawn.room : room
    const p = joinPark(wire, { name: myName, art: myArt }, state.current, bump)
    if (!p) {
      /* ⚠️ ON YOUR OWN ON PURPOSE IS NOT A PROBLEM, and this line used to say it was.
         A drawn map refuses the socket by design — see joinPark — so reporting "the park is
         not switched on" for it would be the room telling somebody their own choice had
         broken something. The sentence below the field says what is actually true instead. */
      if (!drawn) {
        state.current.trouble = 'The park is not switched on in this build'
      }
      bump()
      /* ⚠️ AND LEAVING STILL CLEARS THE FIGHT, SOCKET OR NO SOCKET. This path used to hand
         back only the world, so a boss called on a map you drew was still standing when you
         walked into the shared park a moment later — yours alone and invisible to everybody
         in it, because the map it was called on had no wire to send it down. The connected
         path below has cleared the boss since the day it was written; a park with no relay
         looked like the one place the clearing did not matter, and is the one place a boss
         can outlive the room it belongs to. */
      return () => {
        boss.current = null
        setBossShown(null)
        /* ⚠️ AND THE WAVE, for the same reason and on the same path — see dropWave. This is the
           path a wave is always called on, so leaving it out here is leaving it out entirely. */
        dropWave()
        state.current = {
          me: null,
          here: new Map(),
          boss: null,
          trouble: null,
          scene: null,
          asked: null,
        }
        setWorld(null)
      }
    }
    park.current = p
    bump()
    return () => {
      p.leave()
      park.current = null
      state.current = {
        me: null,
        here: new Map(),
        boss: null,
        trouble: null,
        scene: null,
        asked: null,
      }
      /* the relay drops your boss when your socket goes; this is the same thing on this side */
      boss.current = null
      setBossShown(null)
      /* ⚠️ AND HERE TOO, though a wave cannot be called on this path: "cannot today" is the
         reasoning that lets a thing survive the one change that makes it possible. */
      dropWave()
      /* ⚠️ AND THE WORLD GOES BACK. It is a module-level thing, so leaving it pointed at
         a drawing would mean the next room somebody opened was somebody's sketch — the same
         rule the dev workbench already follows. */
      setWorld(null)
    }
    /* ⚠️ dropWave IS A useCallback WITH NO DEPS, so naming it here costs nothing. That matters
       more than usual on this effect: it owns the socket, and an effect whose dependency is
       rebuilt every render tears down and rebuilds whatever it owns. */
    /* ⚠️ NOT myTraits — see traitsRef. A slot earned mid-walk is not somewhere else to be. */
  }, [walking, myArt, myName, room, mapPicked, dropWave])

  /**
   * A slot earned mid-walk, taken up where you stand: the new jump, glide and weight on the
   * creature you already are, rather than a new one put down somewhere else. Speed needs nothing
   * here — the loop reads it from myTraits every frame.
   */
  useEffect(() => {
    if (!walking) return
    you.current = {
      ...you.current,
      jump: myTraits.jump,
      glide: myTraits.glide,
      weight: myTraits.gravity,
    }
  }, [walking, myTraits])

  /* ⚠️ one per wanderer, rebuilt when the roster of them changes — an index into this must
     always mean the same creature as the same index into strollPets */
  useEffect(() => {
    nudges.current = strollPets.map(() => ({ x: 0, y: 0, till: 0 }))
  }, [strollPets])

  useEffect(() => {
    if (!walking) return
    onControlChange?.(true)
    return () => onControlChange?.(false)
  }, [walking, onControlChange])

  useEffect(() => {
    if (!walking) return
    const set = (e: KeyboardEvent, on: boolean) => {
      /**
       * ⚠️ SOMEBODY TYPING IS NOT WALKING. This listener is on the window, so until it asked,
       * walking took w, a, s, d, e, q, c, v, f, g, 1, 2, 3 and the space bar out of every text
       * box on the page: a chat pinned beside the park could not have those letters typed into
       * it. The same question App's own key listeners ask, of the same helper.
       *
       * ⚠️ BUT NOT THE PARK'S OWN PICKERS, which is why it also asks where the field is. The one
       * field the park draws while you walk is the dropdown for which drawing to fight. Picking
       * from it with the mouse leaves it focused, and if it then kept its keys the next W would
       * go to the dropdown and the creature would stand still, which is exactly how "the
       * movement keys are broken" was reported in the first place. So inside the park the keys
       * stay the park's, as they always were.
       */
      const typing =
        isTypingTarget(e.target as HTMLElement | null) &&
        !rootEl.current?.contains(e.target as Node)
      if (typing && on) return
      const means = parkKey(e)
      if (!means) return
      /**
       * ⚠️ A KEY THAT COMES UP IN A TEXT BOX IS STILL LET GO, IF IT WENT DOWN OUT HERE. Hold D,
       * click into a box, release: that keyup is the only one D will ever send, and refusing it
       * is a direction stuck down until it is pressed again. The other way round is refused: a
       * letter typed in the box from start to finish was never the park's, so its keyup lets go
       * of nothing.
       */
      if (typing && 'hold' in means && !taps.current.down[means.hold]) return
      /* ⚠️ SPACE IS THE ONE KEY EVERYBODY ALREADY GUESSES, AND IT ALSO SCROLLS THE PAGE. So
         this is not tidiness — without it every jump scrolls the park out from under the
         person jumping. On the way up as well as the way down. */
      if (!typing) e.preventDefault()
      if ('cast' in means) {
        wantCast(means.cast, on)
        return
      }
      /**
       * ⚠️ A RELEASE WAITS UNTIL A FRAME HAS READ THE PRESS — see letGoAt in keys.ts. Everything
       * setHold writes is read once a frame, so a key that went down and came up between two
       * frames used to do nothing at all. A key held for longer than a frame is let go right
       * here, exactly as before.
       */
      const now = performance.now()
      if (on) {
        keyWentDown(taps.current, means.hold, now, e.repeat)
        setHold(means.hold, true)
      } else if (keyCameUp(taps.current, means.hold, now)) setHold(means.hold, false)
    }
    const down = (e: KeyboardEvent) => set(e, true)
    const up = (e: KeyboardEvent) => set(e, false)
    /**
     * A key held when the window loses focus never sends its keyup — see PetPlay.
     *
     * ⚠️ ON blur AND NOTHING ELSE, AND THAT IS THE FIX. This was also wired to `pointerup`
     * and `pointercancel` on the WINDOW, which meant every mouse release anywhere emptied
     * `held` — and the left mouse button is the quick swing, so every attack you threw with
     * the mouse silently let go of the direction you were walking. Measured: holding D moved
     * 0.044 of the world in 600ms, one pointerup arrived with the key still physically down,
     * and the next 600ms moved 0.0000.
     *
     * Reported as a DIAGONAL attack losing "one of the directional movement outputs", which is
     * the same bug seen from the hand: both keys are dropped, you notice the one you happen to
     * re-press, and the other stays dead because a key that is already down never sends a
     * second keydown.
     *
     * The pointer controls do not need this. Every pad button releases on pointerup, on
     * pointercancel AND on pointerleave, and the field clears its own swings the same three
     * ways — so nothing was relying on the window sweeping up after them.
     */
    const drop = () => {
      /**
       * ⚠️ ONLY WHEN THE DOCUMENT REALLY LOST FOCUS, which is the narrowest this can be made
       * without being able to ask the browser which keys are down. Dropping every key is the
       * right answer to "the window went away and the keyups will never arrive" and a disaster
       * in response to anything else: a key that is already physically down never sends a second
       * keydown, so one spurious drop kills a direction until the person lets go and presses it
       * again. That symptom has now been reported twice — "some movement directions can get
       * stuck until i press it again" — and the pointerup cause this note used to describe was
       * only one way of getting here.
       *
       * ⚠️ IT IS A GUARD RATHER THAN A FIX, AND SAYING SO IS THE POINT. Driving the park with
       * synthetic keys and a synthetic left-click, movement did not stall either way, so the
       * trigger is still unknown — what is known is that this function is the only thing that
       * empties `held`, and that it has no business running while the page still has focus.
       */
      if (typeof document !== 'undefined' && document.hasFocus()) return
      held.current = { ...STILL }
      hitting.current = { quick: false, heavy: false, up: false, down: false }
      rolling.current = false
      creeping.current = false
      castWanted.current = 0
      bracing.current = false
      hopping.current = false
      /* ⚠️ and the park stops waiting for those keys to come up. `held` is empty, so a keyup
         it still expected would be let go of something ELSE that is holding the direction: the
         pad, or the same letter typed into a text box, which is only let through when the park
         saw it go down. This empties nothing a frame reads. */
      taps.current = noTaps()
    }
    /**
     * ⚠️ IN THE CAPTURE PHASE, SO THE PARK HEARS A KEY BEFORE ANYTHING ELSE ON THE PAGE DOES.
     * Two things depended on luck while these were ordinary listeners.
     *
     * App walks between sections on the arrow keys from a window listener of its own, and it
     * steps aside when a key is already `defaultPrevented`. Two listeners on the same node run
     * in the order they were added, and App's was added first, so it asked before the park had
     * answered. On the workbench, which passes no onControlChange, ArrowRight walked the
     * creature AND left the room (live playtest on build 177d306, 22 Dec 2026). The games room
     * does raise onControlChange, so there it only worked because of a second mechanism.
     *
     * And anything between the window and the key's target that stops a key from bubbling
     * took it away from the park without either side knowing.
     *
     * Capture runs window-first on the way DOWN to the target, before any of that.
     */
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', drop)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', drop)
      /* ⚠️ the loop stops with these listeners, so a release that was waiting for a frame is
         given now. Only keys that have already come up: see owedNow. */
      for (const what of owedNow(taps.current)) setHold(what, false)
    }
  }, [walking])

  useEffect(() => {
    if (!walking) return
    let raf = 0
    let last = performance.now()
    const started = last
    let sent = 0
    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      /* the drawing the picker names, as of this frame — see bossKitRef */
      const bossKit = bossKitRef.current
      /**
       * ⚠️ SWING FIRST, THEN WALK, and the walk is thrown away while the swing is out. A creature
       * mid-attack is committed — the same rule the scrap follows — so it keeps whatever speed it
       * had and gains none, which is what makes a long recovery cost something.
       */
      /**
       * ⚠️ A CAST OWNS YOU WHILE IT RUNS, exactly as it owns the boss — no walking, no
       * swinging, no rolling out of it. It reaches where your swings cannot and it costs you a
       * second and a half of being a target, which is the trade that stops it being the only
       * button anybody presses.
       */
      if (myCast.current) {
        const ct = myCast.current.t + dt
        if (ct >= CAST[myCast.current.kind].time) {
          /* ⚠️ a charged bolt costs longer before the next, or holding it would be free */
          myCastRest.current[myCast.current.kind] =
            CAST[myCast.current.kind].wait * (1 + BOLT_UP.wait * myCast.current.charge)
          myCast.current = null
          myCastHit.current.clear()
          /* ⚠️ bumped WITH the set that does the same job for named things — a crowd has no
             names to put in a Set, so it carries the id instead. See the `cut` note. */
          castNo.current += 1
          setCasting(null)
        } else {
          myCast.current = { ...myCast.current, t: ct }
        }
      } else {
        for (const k of ALL_CASTS) {
          const left = myCastRest.current[k]
          if (left) myCastRest.current[k] = Math.max(0, left - dt)
        }
        /* ⚠️ a DIFFERENT slot counts as a press even with the old key still down, which is
           what a boolean edge could not say — see castWanted */
        const press = castWanted.current !== 0 && castWanted.current !== castHeld.current
        const heldBefore = castHeld.current
        castHeld.current = castWanted.current
        const pick = myCasts[castWanted.current - 1]
        /**
         * ⚠️ TWO CONDITIONS, NOT ONE, BECAUSE THE BOLT IS THROWN ON A FRAME WITH NO PICK.
         * `able` is about you — not mid-swing, not in the air — and holds whether or not a slot
         * is wanted. `ready` adds "and the move you are asking for has come back", which needs
         * a move to ask about.
         *
         * Folding the per-kind wait into one `ready` looked right and silently deleted the
         * bolt: it is released when the slot stops being wanted, so on that frame `pick` is
         * undefined, `ready` was false, and the wind-up was binned instead of thrown. The old
         * shared wait never noticed because it did not need to know WHICH move to ask about.
         */
        const able = !busy(you.current) && !aloft(you.current)
        const ready = able && !!pick && restOf(pick) <= 0

        /**
         * ⚠️ A BOLT IS THROWN ON THE RELEASE, EVERYTHING ELSE ON THE PRESS. Asked for as
         * "charge and shoot the bolt — rapid shoot bolt (clicking)", which is both halves of
         * one control: a tap is the quick bolt that already shipped, and holding it is the
         * same throw wound up. The other three are the ground being torn open and have
         * nothing to hold.
         *
         * ⚠️ THE WIND-UP IS NOT A CAST. Nothing is in the air while you hold, so nothing
         * can hurt anybody and the cooldown has not started — see winding.
         */
        const windingBolt = winding.current > 0
        if (pick === 'bolt' && ready) {
          winding.current += dt
        } else if (press && pick && ready) {
          myCast.current = { kind: pick, t: 0, charge: 0 }
          you.current = { ...you.current, aim: aimNow(you.current.aim) }
          setCasting(pick)
        }
        /* let go, or lost the right to throw: the wind-up becomes the bolt */
        if (windingBolt && (castWanted.current === 0 || !ready || pick !== 'bolt')) {
          const held = winding.current
          winding.current = 0
          /* ⚠️ `able`, not `ready` — see above. The bolt's own wait was clear when the wind-up
             started and nothing has spent it since, so what matters here is only whether you
             are still in a state to throw. */
          if (able && heldBefore !== 0) {
            myCast.current = {
              kind: 'bolt',
              t: 0,
              charge: Math.max(0, Math.min(1, held / BOLT_UP.full)),
            }
            you.current = { ...you.current, aim: aimNow(you.current.aim) }
            setCasting('bolt')
          }
        }
        /**
         * ⚠️ A RELEASE HELD BACK BECAUSE IT BEAT THIS FRAME NOW APPLIES, and it has to be
         * the LAST thing in here. Everything above reads castWanted — `pick` is the slot it
         * names, and the bolt's release is "the slot is no longer wanted" — so clearing it any
         * earlier makes the press this latch exists to save arrive with nothing behind it.
         * Which is exactly what it did: the first version cleared it before `pick`, so a
         * sub-frame click reached the cast with slot 0 and threw nothing, in the same silence
         * as the bug it was fixing. See castLetGo.
         */
        if (castLetGo.current !== 0) {
          if (castWanted.current === castLetGo.current) castWanted.current = 0
          castLetGo.current = 0
        }
      }
      /**
       * ⚠️ OUTSIDE THE BRANCH ABOVE, which is where it was and where it was wrong. That
       * block only runs while NO cast is in flight — so the moment the bolt launched, the
       * charge stopped being published and the chip stayed full for the whole 1.2 seconds the
       * bolt was in the air. Out here it is read every frame, and a cast in flight means
       * winding is zero, which empties it.
       */
      const nowWound = Math.max(0, Math.min(1, winding.current / BOLT_UP.full))
      if (
        Math.abs(nowWound - woundShown.current) > 0.05 ||
        (nowWound === 0) !== (woundShown.current === 0)
      ) {
        woundShown.current = nowWound
        setWound(nowWound)
      }

      /* ⚠️ CASTING IS NOT THE SAME AS BEING HELD BY ONE any more. A bolt runs its timeline
         while you keep walking and swinging; the two earth-movers still own you outright. */
      const iAmCasting = !!myCast.current && CAST[myCast.current.kind].holds

      /**
       * ⚠️ THE RISING EDGE, like the dodge and unlike the guard: holding space would otherwise
       * be a way of getting about rather than an answer to something.
       *
       * ⚠️ AND BEFORE THE GUARD, so the two cannot both start on the same frame. stepAir
       * refuses to leave the ground out of a stance and stepGuard refuses to raise one off it;
       * putting the jump first is what makes that pair of refusals decide the same way every
       * time rather than depending on which key the loop happened to read.
       */
      const wantHop = hopping.current && !hopped.current && !iAmCasting
      hopped.current = hopping.current
      /* ⚠️ the EDGE starts a jump and the HELD state caps how fast it comes down — see
         stepAir. A creature with no wings has no float budget, so holding does nothing. The
         floor is whatever it is standing over, which is how the rocks become somewhere to
         land and somewhere to walk off. */
      /**
       * ⚠️ AN ATTACK IN THE AIR IS A DIVE, and it is read here rather than in stepStrike
       * because it is a change of where you are, not of what you are swinging. Pressing
       * either swing while off the ground commits you downwards; what lands is decided when
       * you arrive, which is the whole of "attack ability on ground hit".
       */
      if (aloft(you.current) && (hitting.current.quick || hitting.current.heavy))
        you.current = diveNow(you.current)

      const air = stepAir(
        you.current,
        wantHop,
        dt,
        hopping.current && !iAmCasting,
        groundAt(you.current),
      )
      const diveLanded = air.landed && you.current.dive
      you.current = air.s
      const inAir = aloft(you.current)

      /**
       * ⚠️ BEFORE THE SWING, because busy() now includes being braced and everything below
       * this line asks busy() what it is allowed to do. Raising the guard after the swing step
       * would give you one frame of swinging out of a stance every time you pressed both.
       *
       * ⚠️ AND THE AIM COMES FROM THE KEYS EVERY FRAME, which is the opposite of the rule a
       * swing follows. A swing's aim is frozen because a live hitbox that follows you is
       * unfair; a guard is the other way round — it is the defender's own commitment, and
       * turning it is the thing you are doing while you hold it. What it costs is that you
       * cannot walk at the same time.
       */
      you.current = stepGuard(
        you.current,
        bracing.current && !iAmCasting && !inAir,
        aimNow(you.current.aim),
        dt,
      )

      const wasSwinging = you.current.swing > 0
      const struck = stepStrike(
        you.current,
        iAmCasting || you.current.braced || inAir
          ? { quick: false, heavy: false, up: false, down: false }
          : hitting.current,
        myMoves,
        dt,
      )
      /**
       * ⚠️ THE AIM IS TAKEN ON THE FRAME THE SWING STARTS and not touched again. Reading the
       * keys every frame would let you steer a live hitbox round somebody after committing to
       * it, which is the same unfairness the frozen position and locked facing already refuse.
       */
      if (!wasSwinging && struck.swing > 0) struck.aim = aimNow({ x: you.current.facing, y: 0 })
      const steer = busy(struck) || iAmCasting ? STILL : held.current
      /* ⚠️ ONLY ON THE GROUND. There is nothing to creep on in mid-air, and a jump that
         went half as far because a key was held would read as the jump being broken. */
      const crept = creeping.current && !inAir && !busy(struck)
      const walked = stepWalker(
        struck,
        steer,
        struck.hold > 0 ? 0 : dt,
        myTraits.speed * (crept ? NOTICE.crept : 1),
      )
      /**
       * ⚠️ AFTER THE WALK AND NOT INSIDE IT. stepWalker lives in walk.ts and the walls live
       * in world.ts, which reads walk.ts — putting the check inside the walker would be a
       * cycle. Applying it to the result is also the honest shape: the walk says where you
       * meant to go and this says where you got.
       *
       * ⚠️ THE VELOCITY IS LEFT ALONE, so holding a direction against a wall keeps you
       * pressed against it and sliding rather than stopping dead and having to re-accelerate
       * every frame. See slideAround, which pushes out rather than refusing.
       */
      const past = slideAround(struck, walked, worldWalls())
      you.current = { ...struck, ...walked, x: past.x, y: past.y }
      /**
       * ⚠️ A DOOR IS A PLACE YOU STAND, NOT A THING YOU PRESS. It is checked after the walk
       * resolves, against where you actually ENDED UP — checking the wanted position would
       * take you through a door you were stopped short of by a wall. One drawn ON a solid thing is
       * opened by leaning on that thing, level with the door — see doorAt.
       */
      const here = doorsRef.current
      if (here.length) {
        const on = doorAt(past, here, worldSolids(), DOOR_NEAR)
        if (!on) doorArmed.current = true
        else if (doorArmed.current) {
          doorArmed.current = false
          /* ⚠️ WHAT A DOOR MEANS DEPENDS ON WHOSE ROOM YOU ARE IN, and it is not this loop's
             question — see throughDoor, which is the one place that decides. */
          throughDoorRef.current(on.to)
        }
      }
      if (crept !== sneakShown.current) {
        sneakShown.current = crept
        setSneaking(crept)
      }
      /**
       * ⚠️ AFTER THE WALK, so a dodge overrides where walking put you rather than adding to
       * it — otherwise holding a direction would make the roll longer than it is meant to be,
       * which is the difference between an answer and an escape.
       *
       * ⚠️ THE RISING EDGE, taken here rather than in the key handler: a dodge is a press,
       * and reading "is Shift down" every frame would roll continuously while it is held.
       */
      /**
       * ⚠️ IN THE AIR AS WELL, ONCE. It was refused off the ground outright, and asked for
       * directly — an air dash is most of what makes a jump a decision rather than a pause.
       * stepDodge only moves you along the floor plane, so this needs no new physics: you
       * keep falling at the rate you were, and you arrive somewhere else.
       *
       * ⚠️ AND ONLY ONCE BEFORE TOUCHING DOWN, or it is a flight. The cooldown stepDodge
       * already carries would let you chain them for as long as you had air to spend, which
       * would cross the whole park without ever being on the ground to be hit on.
       *
       * ⚠️ NOT OUT OF A DIVE, the same rule diveNow states for itself: you spent a jump to get
       * up there and the point of the move is that you cannot change your mind on the way down.
       */
      if (!inAir) dashedAloft.current = false
      const canDash = !inAir || (!dashedAloft.current && !you.current.dive)
      const wantRoll = rolling.current && !rolled.current && !iAmCasting && canDash
      rolled.current = rolling.current
      /**
       * ⚠️ AFTER THE LAST KEY THIS FRAME READS, AND NOWHERE EARLIER. The walk, the jump, the
       * guard, the swings, the creep and the roll above are each asked once a frame, so a key
       * that came up before this frame was held down until here: now it has been seen, it may
       * go. A walking key also waits out TAP_MS, so a tap is a step you can see. Moving this
       * above any of those reads brings back the press that does nothing — see letGoAt.
       */
      for (const what of frameRead(taps.current, performance.now())) setHold(what, false)
      const roll = stepDodge(you.current, wantRoll, aimNow({ x: you.current.facing, y: 0 }), dt)
      if (roll.went && inAir) dashedAloft.current = true
      /**
       * ⚠️ A ROLL IS ASKED OF THE WALLS TOO, AND IT NEVER USED TO BE. stepDodge moves you and
       * knows nothing about them. What kept a roll out of a hedge was the walk above, a frame
       * later, finding you inside it and pushing you back. slideAround no longer pushes out
       * somebody who is already inside (that is what frees a creature whose map started it in
       * a painted zone), so without this one press of Shift at any wall put you in it and the
       * walk carried you out of the far side. See `carried`.
       *
       * ⚠️ FROM WHERE THE WALK LEFT YOU, which is outside every wall, so it stops a roll the
       * way it stops a step: against the wall, and still free to slide along it.
       */
      you.current = carried(you.current, roll.s, worldWalls())
      if (you.current.dodge > 0 !== dodgeShown.current) {
        dodgeShown.current = you.current.dodge > 0
        setDodging(dodgeShown.current)
      }
      /* ⚠️ the same edge, for the safety you did not buy on purpose — see `spared` */
      if (you.current.safe > 0 !== safeShown.current) {
        safeShown.current = you.current.safe > 0
        setSpared(safeShown.current)
      }
      /**
       * ⚠️ A PARRY HAS TO OPEN THE THING THAT THREW IT, or it is a guard that happens to cost
       * nothing and the timing buys you only what waiting would have. strike.ts cannot reach
       * the boss — it is handed one creature and a point a blow came from — so the flag comes
       * back on the defender and the punishment is applied here, which is also the only place
       * that knows whose boss it is.
       *
       * ⚠️ AND ONLY TO A BOSS YOU ARE RUNNING. Somebody else's is staggered on THEIR machine
       * by THEIR reading, the same rule every other hit on a shared boss follows — a peer
       * cannot be told to flinch by somebody else's frame.
       */
      if (you.current.parried > 0 && !parryShown.current) {
        parryShown.current = true
        const b = boss.current
        if (b && !beaten(b)) {
          boss.current = { ...b, stun: Math.max(b.stun, PARRY_OPENS), swing: 0, cast: null }
          setBossShown(boss.current)
        }
      }
      if (you.current.parried <= 0) parryShown.current = false

      /* ⚠️ and the move carries you, if it is one that does — see Attack.drive. As far as a
         wall and no further, for the reason the roll above gives: a lunge is the other thing
         that moves you without walking. */
      you.current = carried(
        you.current,
        driven(you.current, myMoves[you.current.move], struck.hold > 0 ? 0 : dt),
        worldWalls(),
      )
      if (wasSwinging !== you.current.swing > 0) setSwingAt((n) => n + 1)
      /* ⚠️ THE RISING EDGE ONLY, and a ref rather than the swingAt counter beside it: that one
         is state, so it bumps a frame late and on both edges, and "which swing is this" has to
         be answerable inside the frame that asks. See the crowd's `cut` stamp. */
      if (!wasSwinging && you.current.swing > 0) swingNo.current += 1

      /* what my swing is hurting right now, if anything */
      const mv0 = myMoves[you.current.move]
      const area0 =
        you.current.swing > 0 && !you.current.spent && mv0
          ? strikeSwipe(you.current, you.current.aim, mv0, mv0.span - you.current.swing)
          : null
      const area = area0
      const mv = mv0

      /**
       * The wave: it comes for you, it can be cut down, and it can put you down.
       *
       * ⚠️ IN THIS LOOP RATHER THAN ONE OF ITS OWN, because it shares a clock with everything it
       * touches. A crowd stepped on a second timer would be hit by a swing that had already
       * ended on this one, and "did that land" would depend on which loop ran first.
       *
       * ⚠️ AND THE SAME inSwipe AND inPatch EVERYTHING ELSE ASKS. A crowd that died to its own
       * idea of a hit would be a second opinion about what a swing reaches, which is the
       * disagreement this module keeps paying for.
       */
      const kit = mobKit.current
      if (kit && mobs.current.length) {
        const tune = {
          ...FLOCK,
          /* TUNE.speed is your own top speed in screenfuls a second, so a minion's pace is
             honestly a multiple of yours rather than a number picked to feel right */
          speed: TUNE.speed * kit.kind.pace,
          /* ⚠️ BOTH DERIVED, NEVER PICKED — see pressedTo, which exists because the picked
             version put the whole wave outside the reach of every swing in the game. */
          apart: pressedTo(kit.wide, kit.wide),
          /**
           * ⚠️ ALONG y, WHICH IS THE CLOSEST TOUCHING EVER GETS — see pressedTo. It is the ring
           * this one number draws that decides whether the fight has an answer at all, so it
           * has to be inside contact from EVERY direction rather than on average: measured
           * sideways, a minion arriving from above would stop with a visible gap and chip
           * nothing, because a footprint is shallower than it is wide.
           *
           * ⚠️ AND THE RING YOU ACTUALLY SEE IS WIDER THAN THIS, which is the point. `apart` is
           * twice as far, so ten of them cannot all stand here: the front few press against you
           * and the rest queue behind. The radius is emergent and the pressure is the fight —
           * asking for less than is reachable and letting separation argue is a better crowd
           * than asking for a polite distance and hoping a swing can cross it.
           */
          reach: pressedTo(myWide, kit.wide, 0, 1),
        }
        /* ⚠️ kept so a minion committed to a bite can be put back where it was — see below.
           stepSwarm maps one to one, so the index is the same creature on both sides. */
        const steppedFrom = mobs.current
        let crowd = stepSwarm(mobs.current, toHeights(you.current), dt, tune)

        /**
         * Your swing cuts down everything in its arc, once each.
         *
         * ⚠️ A STAMP PER MINION RATHER THAN THE SWING'S OWN `spent` FLAG, which is the rule the
         * cast's note states a few lines down: one patch is one hit per thing. `spent` is a
         * single flag, so against a crowd it would mean a swing fells ONE of forty — and
         * without any flag at all the map runs every frame a swipe is live, which is six frames
         * of full damage and a wave that vanishes the instant you press F. Neither is a fight.
         */
        if (area && mv) {
          const id = swingNo.current
          crowd = crowd.map((m) =>
            m.cut !== id && inSwipe(toWorld(m), kit.wide, area)
              ? /* ⚠️ the flinch starts where the DAMAGE does, not where contact does. Both of
                   these maps already answer "did this blow reach this one", and asking that
                   question a second time somewhere else is how a creature comes to be rocked by
                   a swing that missed it. */
                { ...m, hp: m.hp - mv.bite, cut: id, hurt: 0 }
              : m,
          )
        }
        /* and so does a cast, on its own spend-once flag, exactly as it does to a boss */
        const mineNow = myCast.current
        if (mineNow && myMoves.length) {
          /* ⚠️ THE SAME WOUND THE BOSS TAKES, charge bonus included — this read `weight * 1.1`
             while the boss a few lines down read `weight * 1.1 * (1 + BOLT_UP.bite * charge)`,
             so holding a bolt made it hit a boss harder and a crowd not at all. */
          const weight = myMoves.reduce((n, a) => n + a.bite, 0) / myMoves.length
          const wound = weight * 1.1 * (1 + BOLT_UP.bite * mineNow.charge)
          const id = castNo.current
          for (const patch of patchesOf(
            mineNow.kind,
            you.current,
            you.current.aim,
            mineNow.t,
            1,
            mineNow.charge,
            myShape.current,
          )) {
            if (!patch.live) continue
            crowd = crowd.map((m) =>
              m.zapped !== id && inPatch(toWorld(m), kit.wide, patch)
                ? { ...m, hp: m.hp - wound, zapped: id, hurt: 0 }
                : m,
            )
          }
        }

        /**
         * The flinch clock, run before the bite so a blow landed this frame is already showing.
         *
         * ⚠️ ITS OWN PASS RATHER THAN A LINE INSIDE THE BITE, because the bite's map returns
         * early for a felled minion and a flinch has to keep running on one that is dying — the
         * body is lying down a tenth of a second later and the two pictures would fight over
         * which of them it is wearing.
         */
        const flinch = flinchOf(kit.kind)
        crowd = crowd.map((m) =>
          m.hurt < 0 ? m : m.hurt + dt >= flinch ? { ...m, hurt: -1 } : { ...m, hurt: m.hurt + dt },
        )

        /**
         * A minion's bite, which is a MOVE now rather than a fact about being near one.
         *
         * ⚠️ TOUCHING YOU USED TO BE THE DAMAGE. Anything whose footprint met yours landed a
         * blow on that frame — no wind-up, no commitment, nothing to read — and that is the hole
         * the grace window was dug to cover. With three stages the same contact becomes something
         * you can see coming, step out of, or swing first against; `safe` goes back to being a
         * safety net rather than the only thing between you and an unanswerable crowd.
         *
         * ⚠️ TOUCHING IS WHAT STARTS IT, NOT WHAT LANDS IT. The reach test is unchanged — see
         * the footprint note below — but now it only opens the wind-up, and the blow is checked
         * again when the bite actually lands. Walking away during the wind-up means it misses,
         * which is the entire point of giving it one.
         */
        const bite = biteOf(kit.kind)
        /* ⚠️ A TOUCH IS A CIRCLE, AND inPatch IS THE PARK'S OWN TEST FOR STANDING IN ONE — it
           expands the region by the TARGET's footprint, which is the difference between "our
           middles are close" and "we are touching" that the fissure's note is about. */
        const onYou = (m: { x: number; y: number }) => {
          const at = toWorld(m)
          /**
           * ⚠️ THE MINION'S OWN FOOTPRINT ALONG THE LINE BETWEEN US, not a circle a fraction
           * of its height wide. inPatch already expands the region by MY footprint in the
           * direction of the patch; handing it a radius measured the same way makes the whole
           * test "do our two ellipses meet", which is the only statement of touching that is
           * the same from every angle. A circle picked as a fraction of PARK_TALL is a third
           * opinion about how big a creature is, and the park has paid for two already.
           */
          const { sx, sy } = toScreen(you.current.x - at.x, you.current.y - at.y)
          const len = Math.hypot(sx, sy) || 1
          return inPatch(you.current, myWide, {
            at,
            r: footSpan(kit.wide, 1, sx / len, sy / len),
            ready: 1,
            live: true,
          })
        }

        /* ⚠️ ONE BLOW A FRAME, WHICH IS THE SAME RULE `canBeHurt` ALREADY ENFORCES. Forty
           minions can all be mid-bite; the first one whose window is open and whose jaws still
           reach you is the one that lands, and the grace it buys covers the rest. */
        let landed = false
        crowd = crowd.map((m) => {
          if (m.hp <= 0) return m
          const near = onYou(m)
          /* idle: contact opens a wind-up, and nothing else does */
          if (m.bit < 0) return near ? { ...m, bit: 0 } : m
          const bit = m.bit + dt
          if (bit >= biteSpan(bite)) return { ...m, bit: -1, fed: false }
          /* ⚠️ CHECKED AGAIN WHEN IT LANDS, NOT WHEN IT STARTED — a bite aimed at where you were
             is a bite you walked out of, and that is the whole reward for reading the wind-up. */
          if (!m.fed && biting(bite, bit) && near && canBeHurt(you.current) && myMoves.length) {
            if (!landed) {
              landed = true
              you.current = mauled(you.current, toWorld(m), {
                ...myMoves[0],
                bite: kit.kind.bite,
                lift: 0.1,
              })
            }
            return { ...m, bit, fed: true }
          }
          return { ...m, bit }
        })

        /**
         * ⚠️ A COMMITTED MINION HOLDS STILL, which is what makes the wind-up readable at all.
         * A thing that walks into you while winding up has told you nothing you did not already
         * know; a thing that stops is the tell. Taken from the positions BEFORE the flock stepped
         * rather than by teaching swarm.ts about biting — that module is a crowd, not a creature,
         * and its own note says it holds one unit and no behaviour.
         */
        crowd = crowd.map((m, i) => {
          const was = steppedFrom[i]
          if (!was) return m
          /* ⚠️ A FELLED ONE STOPS DEAD, for a plainer reason: a body that keeps flocking is a
             body sliding across the grass toward you, which reads as a bug rather than a death. */
          if (m.gone >= 0) return { ...m, x: was.x, y: was.y, vx: 0, vy: 0 }
          /**
           * ⚠️ A FLINCH DOES NOT INTERRUPT A BITE, which is the one rule that keeps this from
           * being a stun. A minion already winding up stays committed and still lands it — the
           * reward for swinging first is that you can KILL it before the jaws close, not that
           * hitting it switches the move off. The boss's own states say the same thing about
           * being in the air: "the air is not a place it can change its mind from".
           */
          if (m.bit < 0)
            return m.hurt < 0
              ? m
              : {
                  ...m,
                  x: was.x + (m.x - was.x) * HURT_CREEP,
                  y: was.y + (m.y - was.y) * HURT_CREEP,
                }
          /**
           * ⚠️ IT LEANS IN RATHER THAN STOPPING DEAD, AND THAT IS A CORRECTION. Freezing a
           * minion for the whole wind-up made the tell perfectly readable and the bite free to
           * avoid: anything that stops moving can be walked away from by walking, and reported
           * as exactly that — "the minions right now feel a little easy to dodge". Keeping a
           * third of the step means backing off slowly is no longer an answer while stepping
           * properly out still is, which is the difference between a tell you read and a tell
           * you ignore.
           */
          return {
            ...m,
            x: was.x + (m.x - was.x) * BITE_CREEP,
            y: was.y + (m.y - was.y) * BITE_CREEP,
          }
        })

        /**
         * ⚠️ THEY USED TO VANISH MID-STRIDE, which is the gap `down` exists to fill. A minion at
         * zero health was simply filtered out of the array on the frame it got there, so the
         * only thing that told you a swing had killed anything was a number on a button. A beat
         * on the floor is what makes a kill a thing that happened.
         *
         * ⚠️ DEAD IS A STATE, NOT A DELETION, and it has to be one for the pose to have anywhere
         * to live. A felled minion keeps its place in the list while `gone` counts up: it does
         * not move, does not bite, and cannot be hit again — the tests above its own bite read
         * `hp <= 0` first for exactly this reason.
         */
        const felled = crowd.map((m) => (m.hp <= 0 && m.gone < 0 ? { ...m, gone: 0 } : m))
        const lying = felled.map((m) => (m.gone >= 0 ? { ...m, gone: m.gone + dt } : m))
        const standing = lying.filter((m) => m.hp > 0 || m.gone < MOB_LINGER)
        /* ⚠️ TAKEN BEFORE IT IS OVERWRITTEN, because "the last one just fell" is a question about
           the PREVIOUS frame and the only record of it is this mirror — see the clear below. */
        const wereAlive = mobsLeftRef.current
        const alive = standing.filter((m) => m.hp > 0).length
        if (alive !== wereAlive) {
          mobsLeftRef.current = alive
          setMobsLeft(alive)
        }
        /**
         * ⚠️ THE LAST ONE TO FALL, NOT THE LAST ONE TO BE SWEPT UP. This read "the list is empty
         * now and was not before", which was the same question while a dead minion vanished on
         * the frame it died — and stopped being it the moment they started lying there. Waiting
         * for the bodies to clear would hold the result line back a second and a half and make
         * clearing a wave feel like it took longer than it did.
         *
         * ⚠️ AND IT ASKS THE PREVIOUS FRAME, WHICH THE FIRST VERSION OF THIS DID NOT. It read
         * `crowd.some(alive)` — but `crowd` is the array the damage was just applied INTO, so on
         * the frame the last one dies it already holds nobody alive, and the whole condition was
         * false exactly when it needed to be true. Measured: the wave cleared, the result line
         * never appeared, and the run never advanced past wave one.
         */
        if (!alive && wereAlive > 0) {
          setWaveDone({ no: kit.no, were: kit.were })
          /* ⚠️ SET, NOT INCREMENTED. The wave knows its own number, so this says where you have
             got to rather than adding one to whatever the counter happened to hold — which is
             the difference between a run and a tally that drifts if this ever fires twice. */
          setWavesWon(kit.no)
        }
        mobs.current = standing
      }

      /**
       * The creatures that live here, which is a different thing from a wave — see wild.ts.
       *
       * ⚠️ IN THE SAME LOOP AND ON THE SAME CLOCK as everything it touches, for the reason the
       * crowd's note gives: a thing stepped on its own timer would be hit by a swing that had
       * already ended on this one.
       *
       * ⚠️ AND THE SAME inSwipe AND inPatch, never a second opinion about what a swing reaches.
       * That rule is about hit tests, and it is kept; the WALKING is this module's own, which is
       * the decision in docs/2026-10-07-ambient-creatures.md — one unit end to end beats a
       * conversion sandwich between pet-heights and the swarm's screen-heights.
       */
      if (wilds.current.length) {
        const here = you.current
        /* who has just looked up, and who it shouted to */
        let live = rouse(wilds.current, here) as Array<Wild & Felled>
        live = live.map((m) => wantsIt(m, here, dt) as Wild & Felled)

        /**
         * ⚠️ ONE TUNE FOR ALL OF THEM, WITH PACE CARRIED PER CREATURE. The only thing that
         * differs between two drawings here is how quick each is, and that rides on the Wild
         * itself — so the footprint numbers below are read from the widest kit, which is the
         * conservative answer and keeps a small creature from standing inside a big one.
         */
        const fattest = wildKits.current.reduce((n, k) => Math.max(n, k.wide), myWide)
        live = stepWilds(live, here, clockRef.current, dt, {
          /* ⚠️ the player's own top speed, in creatures a second — so a pace is honestly a
             multiple of yours rather than a number picked to feel right */
          speed: TUNE.speed / outBy(1),
          grip: 9,
          /**
           * ⚠️ pressedTo RETURNS SCREEN-HEIGHTS, SO IT DIVIDES BY PARK_TALL — NOT BY outBy(1).
           * This was outBy(1) first, which is world-per-pet-height, and the standoff came out so
           * wide that eight swings into a huddle felled nothing: the creatures stood outside the
           * reach of every swing in the game, which is the SAME failure the first wave shipped
           * with and the reason the note on pressedTo shouts about it. Two conversions out of
           * three in this tune were right, which is exactly how this one hides.
           *
           * speed below is the other direction and is fine: TUNE.speed is world a second, so
           * dividing by outBy(1) gives creatures a second.
           */
          apart: pressedTo(fattest, fattest) / PARK_TALL,
          reach: pressedTo(myWide, fattest, 0, 1) / PARK_TALL,
        })

        /* your swing fells them, once each — the same stamp rule the crowd uses */
        if (area && mv) {
          const id = swingNo.current
          for (let i = 0; i < live.length; i++) {
            const m = live[i]
            if (m.life <= 0 || m.cut === id) continue
            if (!inSwipe(m, wildKits.current[m.kit]?.wide ?? 0.1, area)) continue
            live[i] = { ...m, life: m.life - mv.bite, cut: id }
            /* ⚠️ AND ITS FRIENDS LOOK UP. Hitting one thing in a group and having only that one
               react is the exploit: stand outside notice range and pick them off forever. */
            live = rousedBy(live, i) as Array<Wild & Felled>
          }
        }
        /* and so does a cast, on its own spend-once flag */
        const wildCast = myCast.current
        if (wildCast && myMoves.length) {
          const weight = myMoves.reduce((n, a) => n + a.bite, 0) / myMoves.length
          const wound = weight * 1.1 * (1 + BOLT_UP.bite * wildCast.charge)
          const id = castNo.current
          for (const patch of patchesOf(
            wildCast.kind,
            you.current,
            you.current.aim,
            wildCast.t,
            1,
            wildCast.charge,
            myShape.current,
          )) {
            if (!patch.live) continue
            for (let i = 0; i < live.length; i++) {
              const m = live[i]
              if (m.life <= 0 || m.zapped === id) continue
              if (!inPatch(m, wildKits.current[m.kit]?.wide ?? 0.1, patch)) continue
              live[i] = { ...m, life: m.life - wound, zapped: id }
              live = rousedBy(live, i) as Array<Wild & Felled>
            }
          }
        }

        /* a body lies there for a beat and then goes, exactly as a wave's does */
        wilds.current = live
          .map((m) => (m.life <= 0 ? { ...m, gone: m.gone < 0 ? 0 : m.gone + dt } : m))
          .filter((m) => m.life > 0 || m.gone < MOB_LINGER)
      }
      if (area && mv) {
        nudges.current.forEach((n, i) => {
          const w = wanderAt(i, clockRef.current)
          if (!inSwipe(w.at, wides.current[i] ?? 0.2, area)) return
          const dx = w.at.x - you.current.x
          const dy = w.at.y - you.current.y
          const len = Math.hypot(dx, dy) || 1
          const power = mv.shove * 0.06
          n.x += (dx / len) * power
          n.y += (dy / len) * power * 0.6
          n.till = clockRef.current + 0.5
          you.current = { ...you.current, spent: true, hold: 0.05 + mv.bite * 0.004 }
        })
        /* ⚠️ the other people in the park are shoved by their OWN reading of my swing, never by
           mine — see the note on hits below. Nothing here reaches across the wire. */

        /* ⚠️ the dummy is hit by the SAME inArea the boss is, with the same footprint sum, so
           landing one on it means the same thing as landing one on anything else */
        const d = dummy.current
        if (d && !you.current.spent && inSwipe(d, myWide, area)) {
          dummy.current = { ...d, hurt: d.hurt + mv.bite, hits: d.hits + 1, lit: 0.18 }
          you.current = { ...you.current, spent: true, hold: 0.05 + mv.bite * 0.004 }
        }
      }
      /**
       * ⚠️ ONE PATCH IS ONE HIT PER THING, tracked by name rather than by a single flag — a
       * wave rolling over the boss AND the dummy should hit both once, which a shared "spent"
       * would have made one or the other.
       */
      const mine = myCast.current
      if (mine && myMoves.length) {
        const weight = myMoves.reduce((n, m) => n + m.bite, 0) / myMoves.length
        /* ⚠️ the same charge that made the patch fat makes it bite — see BOLT_UP */
        const wound = weight * 1.1 * (1 + BOLT_UP.bite * mine.charge)
        for (const patch of patchesOf(
          mine.kind,
          you.current,
          you.current.aim,
          mine.t,
          1,
          mine.charge,
          myShape.current,
        )) {
          if (!patch.live) continue
          const b = boss.current
          if (b && bossKit && !beaten(b) && !myCastHit.current.has('boss')) {
            if (inPatch(b, bossKit.wide, patch, b.scale)) {
              boss.current = wounded(b, { ...myMoves[0], bite: wound })
              setBossShown(boss.current)
              myCastHit.current.add('boss')
            }
          }
          const d = dummy.current
          if (d && !myCastHit.current.has('dummy') && inPatch(d, myWide, patch)) {
            dummy.current = { ...d, hurt: d.hurt + wound, hits: d.hits + 1, lit: 0.18 }
            myCastHit.current.add('dummy')
          }
        }
      }

      /**
       * The scenery feels it too — see stir.ts.
       *
       * ⚠️ AFTER EVERYTHING THAT CAN BE HURT, AND IT TOUCHES NONE OF IT. `area` was worked out
       * before any of the tests above ran, so a swing that landed on the dummy this frame still
       * rocks the tree behind it — and a stamp never sets `spent`, never adds hit-stop and never
       * stands between a blow and anything. Nothing below writes you, the boss, the wave or the
       * relay.
       *
       * ⚠️ AND NOT AT ALL UNDER REDUCED MOTION, so `jolts` and `motes` stay empty and both
       * canvases draw exactly what they drew before this existed. Emptied rather than only not
       * filled, because the switch can be thrown while something is in the air.
       */
      if (stillRef.current) {
        jolts.current.clear()
        motes.current.length = 0
      } else if (area || mine) {
        /* every patch, live or not: which of them count is stir.ts's rule, not a filter here */
        const thrown = mine
          ? patchesOf(
              mine.kind,
              you.current,
              you.current.aim,
              mine.t,
              1,
              mine.charge,
              myShape.current,
            )
          : []
        stirUp(worldMarks(), area, thrown, jolts.current, motes.current)
      }
      stepJolts(jolts.current, dt)
      stepMotes(motes.current, dt)

      if (dummy.current && dummy.current.lit > 0)
        dummy.current = { ...dummy.current, lit: Math.max(0, dummy.current.lit - dt) }

      /**
       * The sparring partner's own clock.
       *
       * ⚠️ A FIXED BEAT AND NOTHING ELSE. A boss decides when to attack out of its temper, its
       * distance and a roll; a practice target must be the opposite of that, or you are learning
       * its mind instead of your own timing. It throws every SPAR_BEAT seconds, always, and the
       * only thing that varies is which of the two things it throws.
       *
       * ⚠️ AND IT AIMS AT YOU, so the guard's facing is the thing being practised rather than
       * a thing you can stand out of. Where you put yourself is the exercise.
       *
       * ⚠️ shoved, NEVER mauled, so this cannot take a point of health from anybody. That is
       * the whole licence for a thing that hits back living in a park people walk through.
       */
      if (spar.current.on && dummy.current) {
        const d = dummy.current
        const was = spar.current.t
        let t = was + dt
        if (t >= SPAR_BEAT) {
          t -= SPAR_BEAT
          const turn = spar.current.turn + 1
          spar.current = {
            on: true,
            t,
            turn,
            aim: aimOf(you.current.x - d.x, you.current.y - d.y, { x: 1, y: 0 }),
            low: turn % SPAR_LOW_EVERY === 0,
          }
          sparHit.current = false
        } else {
          spar.current = { ...spar.current, t }
        }
        const { aim, low } = spar.current
        const gone = spar.current.t
        if (!sparHit.current && canBeHurt(you.current)) {
          if (low) {
            /* ⚠️ THE LOW ONE IS A REAL FISSURE, out of patchesOf, so what you practise jumping
               is the same shape and the same clock as the thing a boss throws at you. */
            for (const patch of patchesOf('wave', d, aim, gone)) {
              if (!patch.live || !inPatch(you.current, myWide, patch)) continue
              you.current = shoved(you.current, patch.at, { ...SPAR, lift: CAST.wave.lift })
              sparHit.current = true
              break
            }
          } else {
            const area = strikeSwipe(d, aim, SPAR, gone)
            if (area && inSwipe(you.current, myWide, area)) {
              you.current = shoved(you.current, d, SPAR)
              sparHit.current = true
            }
          }
        }
      }

      /**
       * The boss takes its turn: it thinks, it walks, it swings, and it is hit.
       *
       * ⚠️ THROUGH THE SAME stepStrike AND stepWalker A PERSON IS, so it cannot do anything you
       * could not — no extra speed, no attack from nowhere, no turning mid-swing. What it has
       * over you is reach and health, both of which you can see.
       */
      /**
       * ⚠️ THE RELAY SAYS WHOSE BOSS IT IS, AND IT SAYS SO AFTER THE FACT. Pressing the button
       * stands one up on this screen immediately, because waiting a round trip for permission
       * would put the network in front of every boss anybody ever calls. If somebody else won
       * that race the relay hands us theirs — and this is where ours steps aside, which is the
       * whole of the arbitration on this side.
       */
      if (boss.current && state.current.boss) {
        boss.current = null
        setBossShown(null)
        bossDoneAt.current = 0
      }

      const bs = boss.current
      if (bs && bossKit) {
        /* ⚠️ a local, not the ref: everything below reads what the line above it produced, and a
           ref that might have been set to null cannot be narrowed by a compiler reading in order */
        let cur: Boss = { ...bs, think: bs.think + dt }
        /**
         * ⚠️ IT FIGHTS WHOEVER IS NEAREST, NOT WHOEVER CALLED IT. A boss that only ever chased
         * its owner walks away from the friend who just joined and swings at somebody a screen
         * behind them — which turns a fight two people are in into two people taking turns being
         * ignored. Everybody's position is already here to draw them with; picking the closest is
         * the whole cost of making the boss agree that this is one fight.
         */
        let target: Spot = you.current
        let near = (you.current.x - cur.x) ** 2 + (you.current.y - cur.y) ** 2
        for (const o of state.current.here.values()) {
          const d = (o.shown.x - cur.x) ** 2 + (o.shown.y - cur.y) ** 2
          if (d < near) {
            near = d
            target = o.shown
          }
        }
        /* ⚠️ how high the thing it is hunting is standing, so it can tell the difference
           between somebody beside it and somebody it cannot reach — see the leap. The nearest
           peer's altitude is not on the wire as a number, but where they are IS, and ground.ts
           turns one into the other. */
        const targetUp = target === (you.current as Spot) ? you.current.up : groundAt(target)

        /**
         * ⚠️ WHETHER IT HAS NOTICED, BEFORE IT DECIDES ANYTHING. bossThink reads the watch
         * on its first line, so this has to run first — and it runs against the same `target`
         * the fight uses, so the thing it is hunting and the thing it is looking for cannot
         * come apart. See notice.ts.
         *
         * ⚠️ DISTANCE IN PET-HEIGHTS, THROUGH toScreen. x is a fraction of the world's
         * width and y of its height, so hypot on the raw delta is not a distance — the same
         * trap outBy exists for, taken the other way round.
         */
        const seenFrom = toScreen(target.x - cur.x, target.y - cur.y)
        const flat = Math.hypot(seenFrom.sx, seenFrom.sy)
        const mine = target === (you.current as Spot)
        cur = {
          ...cur,
          watch: stepWatch(
            cur.watch,
            {
              /**
               * ⚠️ OUT OF SIGHT IS OUT OF RANGE, which is how a wall becomes somewhere to
               * hide. notice.ts already treats anything past NOTICE.far as unnoticeable and
               * starts the clock running down — so a blocked line reuses exactly that, rather
               * than inventing a second way of not being seen that would cool off differently.
               * This is the piece the sneaking commit said was missing: "the only escapes are
               * distance and waiting, because there is nothing to break line of sight with".
               */
              off: canSee(cur, target, worldWalls()) ? flat / PARK_TALL : NOTICE.far,
              /* it faces left or right and nothing else, so this is the honest cone */
              ahead: flat < 1e-6 ? 1 : (seenFrom.sx / flat) * cur.facing,
              moving: mine ? you.current.moving : true,
              /* ⚠️ only your own creeping is known here. A peer does not send it, so a
                 friend is never treated as quieter than they are — the safe way round. */
              sneaking: mine && sneakShown.current,
              /* ⚠️ being hit, or hitting it, is not something creeping hides */
              loud: cur.hold > 0 || cur.stun > 0 || (mine && you.current.swing > 0),
            },
            target,
            dt,
          ),
        }

        const plan = bossThink(cur, target, bossKit.moves, targetUp)
        /**
         * ⚠️ A CAST OWNS THE BOSS WHILE IT RUNS. It cannot walk, turn or swing through one —
         * which is the price that makes it worth dodging rather than ignoring, and the window
         * that pays a player for reading it. Started here, before stepStrike, for the same
         * reason the turn is: the swing input has to be suppressed on the way in.
         */
        if (cur.cast) {
          const ct = cur.cast.t + dt
          cur =
            ct >= CAST[cur.cast.kind].time
              ? { ...cur, cast: null }
              : { ...cur, cast: { ...cur.cast, t: ct } }
        } else if (plan.cast) {
          cur = { ...cur, cast: { kind: plan.cast, t: 0 } }
        }
        /**
         * ⚠️ THE RUN IS OWNED HERE FOR THE SAME REASON THE CAST IS: bossThink is asked what to
         * do, it does not keep anything. A charge that lived inside it would be a second place
         * the boss's state exists, and the two would disagree the first time a fight was reset.
         */
        if (cur.charge) {
          const rt = cur.charge.t + dt
          cur =
            rt >= CHARGE.warn + CHARGE.run
              ? { ...cur, charge: null }
              : { ...cur, charge: { ...cur.charge, t: rt } }
        } else if (plan.charge) {
          cur = { ...cur, charge: { ...plan.charge, t: 0 } }
        }

        /**
         * ⚠️ THE LEAP IS FLOWN HERE RATHER THAN BY stepAir, and that is the one place the
         * boss is allowed to differ from a person. stepAir is ballistics: you choose a launch
         * speed and the arc decides where you come down. A leap is the other way round — the
         * spot is chosen first and the arc has to arrive at it — so it is driven off its own
         * clock, up through LEAP.rise, held, and down onto the ground that is actually there.
         *
         * ⚠️ AND IT LANDS ON WHATEVER IS UNDER THE SPOT. Leaping at somebody on the rocks puts
         * it on the rocks; the terrain is not something the move has to know about.
         */
        cur = { ...cur, leapRest: Math.max(0, cur.leapRest - dt) }
        if (cur.leap) {
          const lt = cur.leap.t + dt
          const whole = LEAP.warn + LEAP.rise + LEAP.fall
          if (lt >= whole) {
            const floor = groundAt(cur.leap)
            /**
             * ⚠️ IT LANDS ON YOU, OR IT LANDS. The slam is the whole reason for the move and
             * it is a place rather than a swing — no aim, no facing, no arc to read; you are
             * either where it came down or you are not. Built from the boss's hardest move so
             * that what it is made of still decides what it hits for, the same rule every
             * other thing it throws follows.
             */
            const hardest = bossKit.moves.reduce(
              (m, x) => (x.bite > m.bite ? x : m),
              bossKit.moves[0],
            )
            const near =
              Math.hypot(
                ((you.current.x - cur.leap.x) / VIEW.w) * FIELD_ASPECT,
                (you.current.y - cur.leap.y) / VIEW.h,
              ) <
              PARK_TALL * cur.scale * LEAP.spot
            if (hardest && near && canBeHurt(you.current)) {
              you.current = mauled(
                you.current,
                cur.leap,
                { ...hardest, bite: Math.round(hardest.bite * LEAP.bite), lift: 0.9 },
                floor,
              )
            }
            cur = { ...cur, leap: null, up: floor, ground: floor, vz: 0, leapRest: LEAP.rest }
          } else {
            const from = { x: cur.x, y: cur.y }
            const p = Math.max(0, (lt - LEAP.warn) / (LEAP.rise + LEAP.fall))
            const arc = Math.sin(Math.min(1, p) * Math.PI)
            const floor = groundAt(cur.leap)
            cur = {
              ...cur,
              leap: { ...cur.leap, t: lt },
              /* it does not move at all while it winds up — the tell a charge has too */
              x: lt < LEAP.warn ? from.x : from.x + (cur.leap.x - from.x) * Math.min(1, p * 1.15),
              y: lt < LEAP.warn ? from.y : from.y + (cur.leap.y - from.y) * Math.min(1, p * 1.15),
              up: floor + arc * LEAP.high,
              ground: floor,
              vz: 0,
            }
          }
        } else if (plan.leap) {
          cur = { ...cur, leap: { ...plan.leap, t: 0 } }
        }
        const casting = !!cur.cast
        /**
         * ⚠️ COMING ABOUT COSTS IT THE SWING, which is the whole point of it costing anything
         * — see stepTurn. A turn it could attack through would be a turn you cannot punish, and
         * then getting behind it buys position without buying time, which is what it did before.
         *
         * ⚠️ WORKED OUT BEFORE stepStrike RUNS, because the input has to be suppressed on the
         * way in. Cancelling a swing after the fact would let it start one on the frame it began
         * turning, and a swing that comes out backwards is worse than no swing at all.
         */
        const spun = stepTurn(cur, target.x, busy(cur) || casting, dt)
        const bHit =
          spun.turning || casting
            ? { quick: false, heavy: false, up: false, down: false }
            : plan.hit
        const wasSwing = cur.swing > 0
        const struckBoss = stepStrike(cur, bHit, bossKit.moves, dt)
        /**
         * ⚠️ IT AIMS AT YOU, NOT ALONG ITSELF. A boss can still only FACE two ways, because a
         * drawing mirrors and does not rotate — but WHERE it swings is a separate question, and
         * tying the two together is what made every fight a line. Snapped to the same eight a
         * player gets, and fixed on the frame the swing starts, like theirs.
         */
        if (!wasSwing && struckBoss.swing > 0)
          struckBoss.aim = aimOf(target.x - cur.x, target.y - cur.y, { x: cur.facing, y: 0 })
        const bSteer = busy(struckBoss) || casting ? STILL : { ...STILL, ...plan.steer }
        const walked = stepWalker(
          struckBoss,
          bSteer,
          struckBoss.hold > 0 ? 0 : dt,
          /* its own pace, and half again when it is running at somebody — see bossThink */
          plan.speed,
        )
        /* ⚠️ mid-swing it keeps the way it was looking, because a creature that only faced the
           way it walked would back away and then swing at nothing — stepTurn owns the rest */
        const facing = struckBoss.swing > 0 ? cur.facing : spun.facing
        /* ⚠️ A WALL STOPS THE BOSS TOO, which is not a courtesy — a chase you can break by
           putting something between you only works if the thing is between you for both of
           you. A boss that walked through a hedge would make hiding behind one pointless. */
        const bPast = slideAround(struckBoss, walked, worldWalls())
        /* ⚠️ cur first: stepStrike and stepWalker each return only the part they own, so
           spreading them alone would quietly drop the name, the art and the health */
        cur = { ...cur, ...struckBoss, ...walked, x: bPast.x, y: bPast.y, facing, turn: spun.turn }
        /* the same rule a player travels by — see driven. ⚠️ AND THE SAME WALLS: a boss whose
           lunge took it into a hedge would walk out of the far side of it, which is the hedge
           not being between you after all. See `carried`. */
        cur = {
          ...cur,
          ...carried(
            cur,
            driven(cur, bossKit.moves[cur.move], struckBoss.hold > 0 ? 0 : dt),
            worldWalls(),
          ),
        }

        /**
         * ⚠️ IT CLIMBS, THROUGH THE SAME stepAir A PERSON DOES. A boss that walked through the
         * rocks while everybody else stood on them would make the terrain a thing only one
         * side of the fight lives in — and this room's oldest rule about the boss is that it
         * cannot do anything you could not. It never presses the key, so it never jumps; the
         * ground simply carries it up and drops it off, and the leap it DOES have is its own
         * move rather than a hop.
         */
        /* ⚠️ NOT WHILE IT IS LEAPING, or two things own its altitude and gravity quietly
           drags the arc down out from under the slam. The leap flies itself; the ground only
           carries it when it is walking. */
        if (!cur.leap) cur = { ...cur, ...stepAir(cur, false, dt, false, groundAt(cur)).s }

        /**
         * ⚠️ THE CAST HURTS THROUGH THE SAME GUARD A SWING DOES — stun above zero means you
         * cannot be hit, so being knocked about by one thing does not feed you into another.
         * One patch landing spends the cast, so a wave rolling over you is one hit and not five.
         */
        const cs = cur.cast
        if (cs && !castSpent.current) {
          for (const patch of patchesOf(
            cs.kind,
            cur,
            cur.aim,
            cs.t,
            cur.scale,
            0,
            bossShape.current,
          )) {
            if (!patch.live) continue
            if (!canBeHurt(you.current)) break
            if (!inPatch(you.current, myWide, patch)) continue
            /**
             * ⚠️ ITS OWN WEIGHT, NOT A CONSTANT. This took the first move in the table and
             * added 15%, which meant a cast hit for whatever the CHEAPEST thing the creature had
             * hit for — the table is sorted by commitment, so entry zero is always the quickest
             * jab. A boss made of one heavy tail threw exactly as feeble a bloom as a boss made
             * of a flick. Averaged across everything it can throw, a cast is as heavy as the
             * creature that cast it.
             */
            const weight =
              bossKit.moves.reduce((n, m) => n + m.bite, 0) / Math.max(1, bossKit.moves.length)
            you.current = mauled(you.current, patch.at, {
              ...bossKit.moves[0],
              bite: weight * 1.1,
              /* ⚠️ THE CAST'S OWN HEIGHT, not whatever moves[0] happened to be drawn at. The
                 borrowed move is only here for its shove and its feel; how high the thing is
                 decides whether jumping answers it, and that is a property of the cast. */
              lift: CAST[cs.kind].lift,
            })
            castSpent.current = true
            break
          }
        }
        if (!cs) castSpent.current = false

        /* its swing against me */
        const bm = bossKit.moves[cur.move]
        if (cur.swing > 0 && !cur.spent && bm) {
          const area = strikeSwipe(cur, cur.aim, bm, bm.span - cur.swing, cur.scale)
          if (area && canBeHurt(you.current) && inSwipe(you.current, myWide, area)) {
            /* ⚠️ mauled, not shoved — a boss is the one thing allowed to take health off */
            you.current = mauled(you.current, cur, bm, cur.up)
            cur = { ...cur, spent: true }
          }
        }

        /* and mine against it — one swing is one hit, so a swipe that already caught a
           wanderer does not also land on the boss */
        /**
         * ⚠️ A DIVE LANDS AS A PLACE, NOT A SWING — the same shape as the boss's slam, and
         * deliberately so: the two moves are each other's answer and reading one should teach
         * you the other. No aim, no facing, no arc; it hit the ground and you were on it or
         * you were not. Built from your own heaviest swing, so what you drew still decides
         * what it costs.
         */
        if (diveLanded && mv0 && !beaten(cur)) {
          const heaviest = myMoves.reduce((m, x) => (x.bite > m.bite ? x : m), myMoves[0])
          const near =
            Math.hypot(
              ((cur.x - you.current.x) / VIEW.w) * FIELD_ASPECT,
              (cur.y - you.current.y) / VIEW.h,
            ) <
            PARK_TALL * (1 + cur.scale) * HOP.spot
          if (heaviest && near) {
            cur = wounded(cur, { ...heaviest, bite: Math.round(heaviest.bite * HOP.diveBite) })
            you.current = { ...you.current, hold: 0.08 + heaviest.bite * 0.004 }
          }
        }

        /**
         * ⚠️ AND HEIGHT CUTS BOTH WAYS, which is the whole reason overHead takes two sides. A
         * boss up in the trees is over a ground swing exactly as a jumping player is over its
         * sweep — if only one direction counted, climbing would be a thing the boss could do
         * TO you and not a thing you could answer. Asked of the boss as a striker, with your
         * own feet as the height it is being swung at from.
         */
        if (
          area0 &&
          mv0 &&
          !you.current.spent &&
          !beaten(cur) &&
          !overHead(cur, mv0, you.current.up) &&
          inSwipe(cur, bossKit.wide, area0, cur.scale)
        ) {
          cur = wounded(cur, mv0)
          you.current = { ...you.current, spent: true, hold: 0.06 + mv0.bite * 0.004 }
        }

        /* ⚠️ A BEATEN BOSS TAKES ITSELF AWAY. One park has one boss, and whoever called it is
           not necessarily still at the keyboard — see BOSS_LINGER. */
        if (!fightFrom.current) {
          fightFrom.current = now / 1000
          fightDowns.current = 0
        }
        if (beaten(cur) && !bossDoneAt.current) {
          bossDoneAt.current = now / 1000
          const secs = Math.max(1, Math.round(now / 1000 - fightFrom.current))
          /* ⚠️ written before the line is shown, so the line can say whether it was your best */
          const rec = recordWin(cur.name, secs, fightDowns.current)
          /* ⚠️ AND WHO WON IT. A Win says what went down; this says what put it down, which
             is the only thing that can pay for a part — see budget.ts. */
          recordFought(myPetName.current)
          setResult({ name: cur.name, secs, downs: fightDowns.current, ...rec })
        }
        if (bossDoneAt.current && now / 1000 - bossDoneAt.current > BOSS_LINGER) {
          boss.current = null
          setBossShown(null)
          bossDoneAt.current = 0
          fightFrom.current = 0
          park.current?.callBoss('', null)
        } else {
          boss.current = cur
          setBossShown(cur)
        }
      }

      /**
       * ⚠️ I DECIDE WHEN I AM HIT, NOT THEM. Everybody sees a slightly different park — positions
       * arrive fifteen times a second and are eased on the way in — so two people will never quite
       * agree on whether a swing connected. Letting the swinger decide would mean being shoved by
       * somebody else's picture of where you were standing; deciding it here means the worst case
       * is that a blow you saw miss shoved them anyway, on their screen, which nobody minds.
       */
      for (const o of state.current.here.values()) {
        if (o.swing <= 0) continue
        o.swingFor += dt
        if (o.spent) continue
        const list = foeMoves.current.get(o.id)
        const theirs = list?.[o.swing - 1]
        if (!theirs) continue
        const area = strikeSwipe(o.shown, { x: o.facing, y: 0 }, theirs, o.swingFor)
        if (!area) continue
        /**
         * ⚠️ AND WHOEVER CALLED THE BOSS DECIDES WHAT IT TAKES. Everybody's swing is tested
         * against the boss on the one machine running it, using the attacker's OWN drawing — so
         * a friend's hit is worth exactly what their creature's move is worth, and no damage
         * number ever crosses the wire for anybody to make up. It costs them the lag before the
         * bar moves, and buys one health bar that both of you believe.
         */
        const b = boss.current
        if (b && bossKit && !beaten(b) && inSwipe(b, bossKit.wide, area, b.scale)) {
          boss.current = wounded(b, theirs)
          setBossShown(boss.current)
          o.spent = true
          continue
        }
        if (!canBeHurt(you.current)) continue
        if (!inSwipe(you.current, myWide, area)) continue
        you.current = shoved(you.current, o.shown, theirs)
        o.spent = true
      }

      /**
       * Somebody else's boss: eased into place, and dangerous.
       *
       * ⚠️ IT HITS ME HERE, THE SAME WAY EVERYBODY ELSE DOES. The machine running the boss does
       * not get to decide when it has hit you, for exactly the reason a peer does not. What
       * arrives is where it is and which move is out; whether that reached you is answered on
       * your own screen, against your own position, out of its own drawing's reach.
       */
      const tb = state.current.boss
      if (!tb && !boss.current && fightFrom.current) {
        fightFrom.current = 0
        bossDoneAt.current = 0
      }
      /**
       * ⚠️ TWO BOSSES COULD BE OUT AT ONCE, AND THAT IS WHAT WAS SEEN. Reported from a real
       * fight: "my remove boss button and spawn wave button was separate from his and were also
       * not synced." The relay has always refused a second boss — `room.boss.by !== id` sends
       * back an error AND the one that is already out, and its comment says why: "the loser of
       * the race has already stood a boss up on their own screen … sending the real one here is
       * what lets them back their own out and join this fight instead, with nothing to plumb."
       *
       * Nothing was ever plumbed. The client's `case 'error'` only copies the message into
       * `trouble`, so the loser kept its own boss AND drew the winner's — two bosses, two
       * buttons, each person's reflecting their own.
       *
       * ⚠️ AND IT YIELDS ON THE `boss` MESSAGE RATHER THAN THE ERROR CODE, which is the half
       * that needs no new wire field. `state.boss` is only ever SOMEBODY ELSE'S — room.ts says
       * so, and the relay never echoes a boss to its caller — so learning of one while holding
       * my own means the server kept theirs and refused mine. That is the whole test.
       *
       * ⚠️ NO RETRACTION IS SENT, because there is nothing out there to retract: the relay never
       * accepted mine, and its put-away branch only fires for `room.boss.by === id`. A null from
       * here would be a message that means nothing. Nor is a fight recorded — losing a race is
       * not beating anything.
       */
      if (tb && boss.current) {
        boss.current = null
        setBossShown(null)
        bossDoneAt.current = 0
        fightFrom.current = 0
      }
      if (tb) {
        if (echoKit.current?.by !== tb.by)
          echoKit.current = {
            by: tb.by,
            moves: bossMoves(tb.art),
            wide: bossWide(tb.art),
            temper: temperOf(tb.art),
            /* ⚠️ derived here like everything else about a remote boss, so both ends wind up in
               the same pose from the same picture with nothing about it on the wire */
            stages: stagesOf(tb.art),
          }
        const kit = echoKit.current
        tb.shown = farFrom(tb.shown, tb.at)
          ? tb.at
          : easeTo(tb.shown, tb.at, dt, stillRef.current ? 60 : 14)
        /* ⚠️ a viewer counts how long their cast has been going rather than being told —
           see BossEcho.castFor. Its patches then come out identical to the host's. */
        if (tb.cast) tb.castFor += dt
        /**
         * ⚠️ AND A FRIEND'S BOSS FALLING IS YOUR RESULT TOO. Most of the bosses in a shared
         * park are somebody else's, so a win line that only fired for the host would be a win
         * line most people never see. The clock is your own — it starts when the thing appeared
         * on YOUR screen — which is honest for somebody who walked over halfway through.
         */
        if (!fightFrom.current) {
          fightFrom.current = now / 1000
          fightDowns.current = 0
        }
        if (tb.hp <= 0 && !bossDoneAt.current) {
          bossDoneAt.current = now / 1000
          const secs = Math.max(1, Math.round(now / 1000 - fightFrom.current))
          /* ⚠️ a friend's boss counts too. You were there and it went down; whose socket was
             running it is an implementation detail of the fight, not of the evening. */
          const rec = recordWin(tb.name, secs, fightDowns.current)
          /* ⚠️ a friend's boss counts for your creature too, the same reason the win does:
             you were there and it went down, and whose socket ran it is an implementation
             detail of the fight rather than of the evening. */
          recordFought(myPetName.current)
          setResult({ name: tb.name, secs, downs: fightDowns.current, ...rec })
        }
        const theirMove = tb.swing > 0 ? kit.moves[tb.swing - 1] : undefined
        if (theirMove) {
          tb.swingFor += dt
          if (!tb.spent) {
            const area = strikeSwipe(tb.shown, tb.aim, theirMove, tb.swingFor, kit.temper.scale)
            if (area && canBeHurt(you.current) && inSwipe(you.current, myWide, area)) {
              /* somebody else's boss is still a boss — see mauled */
              you.current = mauled(you.current, tb.shown, theirMove)
              tb.spent = true
            }
          }
        }
        /**
         * ⚠️ AND ITS CASTS REACH YOU TOO, WHICH THEY DID NOT. A viewer already re-derived a
         * remote boss's patches in order to DRAW them, in exactly the right places — nothing
         * ever asked whether you were standing in one. So a friend's boss swung at you and its
         * three big attacks were scenery, which is the half of a shared fight that only happens
         * when the boss is somebody else's. Same weight rule and same one-hit rule as your own.
         *
         * ⚠️ AND THE SAME ARGUMENTS AS THE DRAWING BELOW, deliberately written to match it:
         * patches you can see and patches that can hurt you must come out of one call shape, or
         * the fight is decided somewhere the picture is not.
         */
        if (tb.cast && !theirCastSpent.current) {
          const weight = kit.moves.reduce((n, m) => n + m.bite, 0) / Math.max(1, kit.moves.length)
          /* ⚠️ the same footprint the host works out, from the same drawing that arrived
             when it was called out — see the note on echoKit. A remote boss shaped by a default
             would have a hitbox that disagreed with the one hitting the person running it. */
          for (const patch of patchesOf(
            tb.cast.kind,
            tb.shown,
            tb.aim,
            tb.castFor,
            kit.temper.scale,
            tb.cast.charge,
            shapeOf(tb.art),
          )) {
            if (!patch.live) continue
            if (!canBeHurt(you.current)) break
            if (!inPatch(you.current, myWide, patch)) continue
            you.current = mauled(you.current, patch.at, {
              ...kit.moves[0],
              bite: weight * 1.1,
              lift: CAST[tb.cast.kind].lift,
            })
            theirCastSpent.current = true
            break
          }
        }
        if (!tb.cast) theirCastSpent.current = false

        /* ⚠️ MY HIT ON IT IS FELT HERE AND COUNTED THERE. The freeze lands on this frame so the
           swing has weight; the bar moves when the machine running the boss says so, a fraction of
           a second later. Taking the health off locally as well would be showing a number that is
           about to be contradicted by the only one that counts. */
        if (
          area0 &&
          mv0 &&
          !you.current.spent &&
          tb.hp > 0 &&
          inSwipe(tb.shown, kit.wide, area0, kit.temper.scale)
        )
          you.current = { ...you.current, spent: true, hold: 0.06 + mv0.bite * 0.004 }
      }

      /**
       * ⚠️ A PEER'S CAST, LANDING ON MY BOSS. Damage to a shared boss is always worked out by
       * the machine running it — see the note on their swing above — so this is the only place a
       * friend's cast can take anything off it. It does NOT touch the player: a neighbour cannot
       * hurt you here, which is the same rule their swing follows.
       */
      for (const o of state.current.here.values()) {
        if (!o.cast) continue
        o.castFor += dt
        const b = boss.current
        if (!b || !bossKit || beaten(b)) continue
        /* ⚠️ THEIR CAST'S OWN FLAG, NOT THEIR SWING'S — see Someone.castSpent. Sharing
           `spent` meant a friend's cast never landed at all. */
        if (o.castSpent) continue
        /* their own move table, already here because their drawing arrived with them */
        const kit = foeMoves.current.get(o.id)
        const weight = kit?.length ? kit.reduce((n, m) => n + m.bite, 0) / kit.length : 6
        for (const patch of patchesOf(
          o.cast.kind,
          o.shown,
          o.aim,
          o.castFor,
          1,
          o.cast.charge,
          shapeOf(o.art),
        )) {
          if (!patch.live) continue
          if (!inPatch(b, bossKit.wide, patch, b.scale)) continue
          boss.current = wounded(b, { ...bossKit.moves[0], bite: weight * 1.1 })
          setBossShown(boss.current)
          o.castSpent = true
          break
        }
      }

      /* a nudge decays back to nothing, so the path stays the truth */
      for (const n of nudges.current) {
        const ease = Math.exp(-3.2 * Math.min(0.05, dt))
        n.x *= ease
        n.y *= ease
      }

      setDummyShown(dummy.current)

      /**
       * ⚠️ DERIVED, NOT STORED, and the same on every machine. A cast is a pure function of
       * where the boss is, which way it is aimed and how long it has been going — all of which
       * are already on the wire — so a viewer works out the identical patches without a single
       * new message. See the note at the top of cast.ts.
       */
      {
        const b = boss.current
        const tb = state.current.boss
        const mineNow = myCast.current
        setBossCasting(b?.cast?.kind ?? tb?.cast?.kind ?? null)
        /* ⚠️ A FRIEND'S CAST IS DRAWN LIKE YOURS, because it is a thing happening on the same
           ground and standing in it is the same mistake. Theirs cannot hurt YOU — see the note
           where a peer's cast lands — but not seeing it at all would make a shared boss fight
           look like one person doing something inexplicable. */
        const others: Patch[] = []
        if (mineNow)
          others.push(
            ...patchesOf(
              mineNow.kind,
              you.current,
              you.current.aim,
              mineNow.t,
              1,
              mineNow.charge,
              myShape.current,
            ),
          )
        for (const o of state.current.here.values())
          if (o.cast)
            others.push(
              ...patchesOf(
                o.cast.kind,
                o.shown,
                o.aim,
                o.castFor,
                1,
                o.cast.charge,
                shapeOf(o.art),
              ),
            )
        setMyPatches(others)
        /**
         * ⚠️ THE INCOMING CHANNEL, NOT THE MINE ONE. Patches come in two colours here and the
         * colour is the whole meaning: `is-mine` says "you did this and it cannot hurt you".
         * The sparring fissure went out on that channel first and read as your own — an
         * incoming attack painted in the colour of a harmless one, on the practice target
         * whose entire job is teaching you to read incoming attacks.
         */
        const sparLow =
          spar.current.on && spar.current.low && dummy.current
            ? patchesOf('wave', dummy.current, spar.current.aim, spar.current.t)
            : null
        setPatches(
          b?.cast
            ? patchesOf(b.cast.kind, b, b.aim, b.cast.t, b.scale, 0, bossShape.current)
            : tb?.cast
              ? patchesOf(
                  tb.cast.kind,
                  tb.shown,
                  tb.aim,
                  tb.castFor,
                  echoKit.current?.temper.scale ?? BOSS.scale,
                  0,
                  shapeOf(tb.art),
                )
              : (sparLow ?? []),
        )
      }

      /**
       * ⚠️ THE TELEGRAPH IS PART OF THE GAME, NOT OF THE DEBUG VIEW. Reported after playing:
       * the boxes were "currently required to win". The wind-up was already 320ms; what was
       * missing was anything on screen saying what those 320ms were FOR.
       */
      {
        const b = boss.current
        const bm = b && bossKit ? bossKit.moves[b.move] : null
        const t =
          b && bm && b.swing > 0 ? swipeTell(b, b.aim, bm, bm.span - b.swing, b.scale) : null
        const tb = state.current.boss
        const tm = tb && echoKit.current ? echoKit.current.moves[tb.swing - 1] : null
        const t2 =
          !t && tb && tm
            ? swipeTell(
                tb.shown,
                tb.aim,
                tm,
                tb.swingFor,
                echoKit.current?.temper.scale ?? BOSS.scale,
              )
            : null
        /* ⚠️ THE SAME CHANNEL THE BOSS USES, deliberately: what you practise reading has to
           look exactly like what you will be reading. One tell at a time is right too — a
           sparring dummy is for when you are not already being attacked. */
        const sd = spar.current.on ? dummy.current : null
        const t3 =
          !t && !t2 && sd && !spar.current.low
            ? swipeTell(sd, spar.current.aim, SPAR, spar.current.t)
            : null
        setTell(t ?? t2 ?? t3)
      }

      /**
       * ⚠️ BUILT ONLY WHILE IT IS ON, and out of the very calls the hit test just made. Every
       * box here is a strikeArea or a footOf, so there is no second opinion to drift — what is
       * drawn is what you are hit by, by construction rather than by agreement.
       */
      if (debugRef.current) {
        const f: Array<{ k: string; at: Spot; wide: number; scale: number }> = [
          { k: 'me', at: you.current, wide: myWide, scale: 1 },
        ]
        const sw: Array<{ k: string; swipe: Swipe }> = []
        if (area0) sw.push({ k: 'my-swing', swipe: area0 })
        const d = dummy.current
        if (d) f.push({ k: 'dummy', at: d, wide: myWide, scale: 1 })
        /**
         * ⚠️ THE WAVE TOO, BECAUSE AN OVERLAY THAT LEAVES SOMETHING OUT IS WORSE THAN NO
         * OVERLAY. Turning the boxes on during the wave's first run showed exactly one
         * ellipse — the player's — which reads as "the park does not know they are there" and
         * is a sentence about this list rather than about the crowd. Thirty-odd minions is
         * thirty-odd spans in the same list the boss is in; they go through footSpan the same
         * way, so there is still no second opinion anywhere.
         */
        const mk = mobKit.current
        if (mk)
          for (let i = 0; i < mobs.current.length; i++)
            f.push({ k: `mob${i}`, at: toWorld(mobs.current[i]), wide: mk.wide, scale: 1 })
        const b = boss.current
        if (b && bossKit) {
          f.push({ k: 'boss', at: b, wide: bossKit.wide, scale: b.scale })
          const bm = bossKit.moves[b.move]
          if (b.swing > 0 && bm) {
            const ba = strikeSwipe(b, b.aim, bm, bm.span - b.swing, b.scale)
            if (ba) sw.push({ k: 'boss-swing', swipe: ba })
          }
        }
        setFeet(f)
        setSwings(sw)
      } else if (boxesOn.current) {
        setFeet([])
        setSwings([])
      }
      boxesOn.current = debugRef.current

      /* ⚠️ only a boss can fill the pool that this reads — see mauled and stepDown */
      const fall = stepDown(downFor.current, you.current, dt)
      downFor.current = fall.down
      you.current = fall.s
      if (fall.went) setKnocked(fall.went === 'down')
      if (fall.went === 'down') fightDowns.current++

      setShownYou(you.current)
      /**
       * ⚠️ ONLY WHEN A BAR WOULD MOVE. An object a frame is a re-render a frame even when
       * nothing is on cooldown, which the old single number quietly avoided by being a
       * primitive React could compare.
       *
       * ⚠️ AND THE KEY IS THE PERCENTAGE THAT GETS DRAWN, not the seconds behind it. Keyed on
       * `Math.round(seconds * 20)` this froze: once a wait fell under 0.025s the key read 0 and
       * stopped changing, so the frame where it actually reached zero never published and the
       * bar sat at 2.28% for ever — an ability that looked permanently spent and was ready.
       * A throttle has to be keyed on what it is throttling.
       */
      const bars = myCasts
        .map((k) => Math.round(Math.min(1, restOf(k) / CAST[k].wait) * 100))
        .join(',')
      if (bars !== barsShown.current) {
        barsShown.current = bars
        setCastLeft(Object.fromEntries(myCasts.map((k) => [k, restOf(k)])))
      }

      clockRef.current = (now - started) / 1000
      setClockAt(clockRef.current)

      cam.current = stepCam(cam.current, you.current, dt, stillRef.current)
      setCamAt(cam.current)

      /**
       * ⚠️ DRAWN HERE, AFTER THE CAMERA, AND ONTO ONE CANVAS. Forty creatures as forty .park-one
       * elements would be forty live rigs painted every frame, which the spike measured at 42ms
       * for TEN of a detailed drawing — see docs/2026-09-30-swarm-spike.md. Baked and blitted they
       * are 800 for under a millisecond, and the cost stops caring how complicated the drawing is.
       *
       * ⚠️ AND CULLED AGAINST THE SCREEN, not the world: thinking about one off camera is free and
       * drawing it is not. A minion that stopped STEERING out there would arrive in a clump the
       * moment it came back, having spent the whole time not walking.
       */
      const cv = swarmCv.current
      if (cv) {
        const w = cv.width
        const h = cv.height
        const g = cv.getContext('2d')
        if (g) {
          g.clearRect(0, 0, w, h)
          const baked = mobKit.current?.baked
          const kind = mobKit.current?.kind
          const bite = kind ? biteOf(kind) : null
          if (baked)
            for (const m of mobs.current) {
              const p = onScreen(toWorld(m), cam.current)
              if (p.x < -0.1 || p.x > 1.1 || p.y < -0.1 || p.y > 1.1) continue
              /**
               * ⚠️ A WIND-UP YOU CANNOT SEE IS A WIND-UP THAT MIGHT AS WELL NOT EXIST, which is
               * the same sentence the dodge's note makes about its own invulnerability. Holding
               * still is the honest half of the tell and it is not enough on its own — in a
               * crowd of forty, one creature standing still is not a signal anybody can pick
               * out. A mark closing on the ground under it is the park's existing language for
               * "this is about to land", the one the boss's telegraph already speaks.
               *
               * ⚠️ IT CLOSES RATHER THAN GROWS, so the moment it meets the creature is the
               * moment the bite does — the ring IS the clock, rather than a decoration timed to
               * look like one. Same reading as strikeTell's `ready`.
               */
              if (bite && m.bit >= 0 && m.bit < bite.wind) {
                const ready = Math.max(0, Math.min(1, m.bit / Math.max(1e-6, bite.wind)))
                const rx = footSpan(mobKit.current!.wide, 1, 1, 0) * h * (2.6 - 1.6 * ready)
                const ry = footSpan(mobKit.current!.wide, 1, 0, 1) * h * (2.6 - 1.6 * ready)
                g.save()
                g.strokeStyle = `rgba(255,120,90,${0.25 + 0.5 * ready})`
                g.lineWidth = Math.max(1, h * 0.003)
                g.beginPath()
                g.ellipse(p.x * w, p.y * h, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2)
                g.stroke()
                g.restore()
              }
              /**
               * ⚠️ THE POSE IF THERE IS ONE, THE WALK IF NOT, and a fade either way. A creature
               * whose owner drew a `down` frame lies in it; one whose owner did not keeps its
               * last stride and simply goes, which is still better than winking out mid-step
               * because something now takes a moment about it.
               */
              const dead = m.gone >= 0
              /* ⚠️ DEAD BEATS HURT, because the last blow sets both and a body wearing its
                 flinch is a creature that died mid-stagger — see the flinch clock, which keeps
                 running on a felled minion precisely so this choice is the one being made. */
              const stamp = dead
                ? (mobKit.current?.down ?? baked)
                : m.hurt >= 0
                  ? (mobKit.current?.hurt ?? baked)
                  : baked
              if (dead) {
                g.save()
                g.globalAlpha = Math.max(0, 1 - m.gone / MOB_LINGER)
              }
              blitBaked(g, stamp, p.x * w, p.y * h, clockRef.current + m.x * 0.6, m.vx < 0 ? -1 : 1)
              if (dead) g.restore()
            }

          /**
           * The ones that live here, onto the same canvas and after the wave.
           *
           * ⚠️ ITS OWN KIT PER CREATURE, which is the whole reason these are a second array:
           * `m.kit` indexes the bakes made when the map was entered, so three different drawings
           * stamped on one map are three different creatures on screen. The crowd above shares
           * one stamp between all of them, which is right for forty copies of one thing and
           * cannot express this.
           *
           * ⚠️ AND AWAKE ONES ARE MARKED. A creature that has noticed you looks exactly like one
           * that has not until it is already on you, and "which of these did I wake" is the only
           * question worth asking while you back out of a corner. The ring is the park's existing
           * language for a creature that is your problem — the same one the bite's tell speaks.
           */
          for (const m of wilds.current) {
            const k = wildKits.current[m.kit]
            if (!k?.baked) continue
            const q = onScreen(m, cam.current)
            if (q.x < -0.1 || q.x > 1.1 || q.y < -0.1 || q.y > 1.1) continue
            const down = m.life <= 0
            if (down) {
              g.save()
              g.globalAlpha = Math.max(0, 1 - m.gone / MOB_LINGER)
            } else if (m.awake) {
              const rx = footSpan(k.wide, 1, 1, 0) * h * 1.5
              const ry = footSpan(k.wide, 1, 0, 1) * h * 1.5
              g.save()
              g.strokeStyle = 'rgba(255,170,90,0.5)'
              g.lineWidth = Math.max(1, h * 0.0025)
              g.beginPath()
              g.ellipse(q.x * w, q.y * h, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2)
              g.stroke()
              g.restore()
            }
            blitBaked(g, k.baked, q.x * w, q.y * h, clockRef.current + m.x * 0.6, m.vx < 0 ? -1 : 1)
            if (down) g.restore()
          }

          /**
           * The bits a blow knocked off the scenery — see stir.ts. Last, so they are over the
           * crowd on this canvas; and this canvas is the first thing in the field, so every
           * telegraph and every creature that is an element still draws over them.
           *
           * ⚠️ BOTH AXES ARE SCALED BY THE CANVAS'S HEIGHT. A mote's offset is in pet-heights,
           * which are the same distance across as down, and one screen-height is `h` of this
           * canvas's own pixels whichever way it is laid — the 16:10 is already in `w`.
           *
           * ⚠️ AND DROPPED BY WHERE THE BIT IS, NOT WHERE ITS STAMP IS. A big stamp can be many
           * screens tall, so the middle of the rug you are standing on can be well off the
           * screen while what you just knocked off it is at your feet.
           */
          if (motes.current.length) {
            const pet = PARK_TALL * h
            const r = moteRadius(w, h, sizeRef.current.w)
            for (const mo of motes.current) {
              const q = onScreen(mo.from, cam.current)
              const off = moteAt(mo, moteSpot.current)
              const mx = q.x * w + off.dx * pet
              const my = q.y * h + off.dy * pet
              if (mx < -r || mx > w + r || my < -r || my > h + r) continue
              g.globalAlpha = Math.max(0, 1 - mo.age / MOTE.life)
              g.fillStyle = mo.ink
              g.beginPath()
              g.arc(mx, my, r, 0, Math.PI * 2)
              g.fill()
            }
            g.globalAlpha = 1
          }
        }
      }

      /**
       * ⚠️ EVERY PEER MOVES ON EVERY FRAME, not only on the frames a packet arrived. Fifteen a
       * second against sixty is three frames in four with no news, and drawing the last packet
       * on all of them is the jerk that makes a working network look broken.
       */
      for (const one of state.current.here.values()) {
        one.shown = farFrom(one.shown, one.at)
          ? one.at
          : easeTo(one.shown, one.at, dt, stillRef.current ? 60 : 14)
      }

      /* ⚠️ on a clock of its own, not once per frame: sixty positions a second is four times
         what anybody can see and four times what the relay has to forward */
      if (now - sent > 1000 / SEND_HZ) {
        sent = now
        /* ⚠️ a cast rides above the six slots, the same way a boss's does — without it a
           friend's machine never learns you cast, and your cast does nothing to their boss */
        const myOut = myCast.current
        const mySlot = myOut
          ? castSlot(myOut.kind)
          : you.current.swing > 0
            ? you.current.move + 1
            : 0
        park.current?.send(
          you.current,
          mySlot,
          octantOf(you.current.aim),
          airFrac(you.current),
          downFor.current > 0,
          /* ⚠️ so a friend's screen throws the bolt you actually threw — see BOLT_UP */
          myOut?.charge ?? 0,
        )
        /* ⚠️ THE BOSS GOES OUT AT THE SAME RATE AS A WALK AND NO FASTER — it is one more
           creature moving in the park, and fifteen a second is what everything else in here
           costs. What is left of it rides along as a fraction, so the relay never learns how
           much health a boss has. */
        const mineOut = boss.current
        /* ⚠️ seven and above is a cast — see castSlot, which is the only place that decides */
        const bossSlot = mineOut?.cast ? castSlot(mineOut.cast.kind) : null
        if (mineOut)
          park.current?.stepBoss(
            mineOut,
            mineOut.facing,
            bossSlot ?? (mineOut.swing > 0 ? mineOut.move + 1 : 0),
            mineOut.lifeMax > 0 ? mineOut.life / mineOut.lifeMax : 0,
            mineOut.turn > 0,
            octantOf(mineOut.aim),
          )
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    /* ⚠️ myCasts is in here because the loop reads it. It can only change while you are
     OUT of the park — the picker is hidden once walking — so this never restarts a fight.
     ⚠️ bossKit is NOT, though the loop reads it: the boss picker IS on screen while walking, so
     it is read through bossKitRef each frame — see there. */
  }, [walking, myMoves, myWide, myKit, myCasts, myTraits, aimNow])

  /* the same sizing as everywhere else — PetView's size is the LONG side, not the height */
  /* ⚠️ the CREATURE is this tall, not its canvas — see petCanvas */
  /**
   * ⚠️ PARK_TALL, not a second copy of the factor. These two have to agree or the hitbox is
   * not where the creature is, which is the thing PARK_TALL's own note has always warned about
   * — and they were nevertheless two numbers until the park was zoomed out.
   *
   * ⚠️ AND THE FLOOR MOVES WITH THE ZOOM, WHICH IS THE PART THAT KEEPS CATCHING PEOPLE OUT.
   * The floor stops a creature becoming a speck, and it is the one place the picture and the
   * hitbox are allowed to disagree: below it the drawing stops shrinking and PARK_TALL does
   * not. At the original zoom it bit under a 137px field, which is not a park anybody plays
   * in. Each zoom out raises that — 0.104 would have made it 212px, and a phone's field
   * measures 205. At 0.088, 14 puts it back under 159px, clear of a phone again.
   *
   * ⚠️ A PHONE IS AT THE EDGE OF THIS ZOOM. 205px of field puts a creature at 18px, which is
   * small. The zoom cannot be made responsive — see PARK_TALL, the park is shared — so if it
   * is ever to be comfortable on a phone that will be by giving the field more of the page
   * there, not by drawing a bigger creature in the same field.
   */
  const petSize = (art: Drawing) => petCanvas(art, Math.max(14, size.h * PARK_TALL))

  /**
   * Your other creatures, out for a walk of their own.
   *
   * ⚠️ WORKED OUT FROM THE CLOCK ON EVERY RENDER, which is cheap because there is nothing to
   * work out — a wanderer's position is a function of the time and its index, with no state to
   * keep and nothing to step. See wander.ts for why they are your minions rather than invented
   * people, and why nobody else can see them.
   */
  const strolling = useMemo(
    () =>
      strollPets.map((p, i) => {
        const w = wanderAt(i, clockAt)
        const n = nudges.current[i]
        /* the shove is drawn on top of the path, never written into it — see nudges */
        return { pet: p, ...w, at: { x: w.at.x + (n?.x ?? 0), y: w.at.y + (n?.y ?? 0) } }
      }),
    [strollPets, clockAt],
  )

  /**
   * What everybody else can throw, worked out from the drawing they sent.
   *
   * ⚠️ THE WIRE CARRIES A SLOT NUMBER AND NOTHING ELSE. Their creature arrived with their look,
   * so their moves are already knowable here — sending the attack itself would be sending a thing
   * this end can work out, fifteen times a second, for as long as they stand there.
   */
  const foeMoves = useRef<Map<string, Attack[]>>(new Map())

  /* read so that a swing starting or ending re-renders — see the loop */
  void swingAt
  const others: Someone[] = [...state.current.here.values()]
  for (const o of others)
    if (!foeMoves.current.has(o.id)) foeMoves.current.set(o.id, movesOf(o.art))
  /* roster is read so this recomputes when somebody joins or leaves — see the note on the loop */
  void roster
  /* somebody else's boss, which this screen echoes rather than runs — see BossEcho */
  const theirBoss: BossEcho | null = state.current.boss

  /**
   * Where your next swing would land, and whether anything is standing in it.
   *
   * ⚠️ DERIVED FROM THE SAME CALLS THE HIT TEST MAKES — slotFor to choose the move,
   * strikeSwipe to shape it, inSwipe to ask. A second idea of "your reach" living beside the
   * real one is the bug this module keeps paying for, so there is not one: if the picture is
   * wrong then the hit is wrong in the same way, which is a thing a test can catch.
   *
   * ⚠️ ASKED AT THE MIDDLE OF THE LIVE WINDOW, which is the only time it answers at all.
   * strikeSwipe returns null outside a.live — the area does not grow, it simply does not exist
   * until the move is out — so the obvious call with gone = span returns nothing and the
   * indicator never appears. Watched exactly that. The midpoint is the same frame MoveShow
   * parks on when motion is turned off, for the same reason: it is the frame the move IS.
   */
  const myReach = (() => {
    if (!bossShown && !theirBoss && !dummyShown) return null
    if (!myMoves.length || knocked) return null
    const aim = aimNow(shownYou.aim)
    const mv = myMoves[Math.min(myMoves.length - 1, slotFor(false, aimWord(hitting.current)))]
    if (!mv) return null
    const swipe = strikeSwipe(shownYou, aim, mv, mv.span * ((mv.live[0] + mv.live[1]) / 2))
    if (!swipe) return null
    const kit = echoKit.current
    const onTarget =
      /* ⚠️ THE CACHED WIDTH, NOT A FRESH READING. bossWide walks every stroke and every point
         of the drawing, and this runs on every render of a room that renders every frame — so
         the reach indicator quietly re-measured the boss sixty times a second. Measured before
         changing it: 0.049ms on the biggest drawing the park will accept, which is 3ms of every
         second and 0.3% of a frame. Waste rather than a problem, and bossKit has held the same
         number since the boss was called, so there was never a reason to ask twice. */
      (!!bossShown &&
        !beaten(bossShown) &&
        !!bossKit &&
        inSwipe(bossShown, bossKit.wide, swipe, bossShown.scale)) ||
      (!!theirBoss &&
        theirBoss.hp > 0 &&
        !!kit &&
        inSwipe(theirBoss.shown, kit.wide, swipe, kit.temper.scale)) ||
      (!!dummyShown && inSwipe(dummyShown, myWide, swipe))
    return { swipe, onTarget }
  })()

  /**
   * What the picture will fight like, or what the one in the field is fighting like.
   *
   * ⚠️ THE TEMPER THAT IS ACTUALLY IN USE, never a fresh reading. bossShown carries the temper
   * it was built with and the echo's kit carries the one its hitboxes use — reading the drawing
   * again here would be a second answer free to drift from the one doing the hitting.
   */
  /**
   * ⚠️ SUBSCRIBED RATHER THAN READ ONCE, so a win appears in the list the moment it is
   * written rather than the next time something else happens to re-render the page. The store
   * already tells its watchers; this is the two lines that listen.
   */
  const myWins = useSyncExternalStore(subscribeWins, wins, wins)

  /* ⚠️ off shownYou, which already re-renders every frame — no new clock for a five-item scan */
  const whereIAm = walking ? markAt(shownYou) : null

  const bossSays = (() => {
    /* ⚠️ WHERE IT IS, out of the same table the map draws from — see nearestMark. The one
       thing a friend needs in order to come and help is which way to walk. */
    if (bossShown)
      /**
       * ⚠️ WHETHER IT HAS SEEN YOU, FIRST, because it is the only part of this sentence
       * that changes while you read it. Everything else here is a reading of the drawing and
       * is true all fight; this is the state you are acting on right now, and a stealth
       * mechanic whose one bit of state is invisible is a stealth mechanic nobody can play.
       * The pose says it too — see the alert stance — but a pose is a thing you have to know
       * to read and a sentence is not.
       */
      return `${bossShown.name}, at ${nearestMark(bossShown).name} — ${
        hunted(bossShown.watch)
          ? 'it has you'
          : wary(bossShown.watch)
            ? 'it heard something'
            : 'it has not noticed you'
      }. ${saysOf(bossShown.temper)}`
    if (theirBoss) {
      const t = echoKit.current?.by === theirBoss.by ? echoKit.current.temper : null
      if (!t) return null
      /**
       * ⚠️ WHOSE IT IS, WHICH THE PARK KNEW AND NEVER SAID. The help has always promised a
       * boss is "run by whoever called it", and that mattered — it goes when they go, and its
       * health is decided on their machine — but the only thing on screen was the creature's
       * own name. Somebody walks into a park, finds a boss, and has no idea which of the
       * people standing there stood it up.
       *
       * ⚠️ AND IT COSTS NOTHING TO SEND, because it was already here. The echo carries the id
       * of the client running it and the roster carries that client's name, so this is two
       * things already on this machine being put next to each other.
       */
      const caller = state.current.here.get(theirBoss.by)?.name
      const place = nearestMark(theirBoss.shown).name
      return caller
        ? `${theirBoss.name}, stood up by ${caller} at ${place} — ${saysOf(t)}`
        : `${theirBoss.name}, at ${place} — ${saysOf(t)}`
    }
    if (!bossKit || !bossArt) return null
    const who = (bossable[bossPick] ?? bossable[0])?.name ?? 'It'
    /* ⚠️ BEFORE YOU CALL IT, which is when it is a reason to pick this one rather than a
       souvenir of picking it. Silent for a creature you have never beaten. */
    const had = winFor(who)
    const done = had
      ? ` Beaten ${had.beaten === 1 ? 'once' : `${had.beaten} times`}, quickest ${said(had.best)}.`
      : ''
    return `${who} as a boss: ${saysOf(bossKit.temper)} ${bossKit.temper.life} health.${done}`
  })()
  const theirMove =
    theirBoss && echoKit.current?.by === theirBoss.by && theirBoss.swing > 0
      ? echoKit.current.moves[theirBoss.swing - 1]
      : undefined
  const crowd = others.length + (walking ? 1 : 0)

  if (!pets.length) return null

  return (
    <div className={'park' + (walking ? ' is-walking' : '')} ref={rootEl}>
      <div className="park-bar">
        {!walking ? (
          <button
            className="btn"
            disabled={(tooBig && !walkingMap) || !authed}
            onClick={() => setWalking(true)}
          >
            🌳 Walk into the park
          </button>
        ) : (
          <button className="btn" onClick={() => setWalking(false)}>
            ← Leave
          </button>
        )}
        {pets.length > 1 && !walking && (
          <label className="park-seat">
            <span className="sr-only">Who to take</span>
            <select value={pick} onChange={(e) => setPick(Number(e.target.value))}>
              {pets.map((p, i) => (
                <option key={i} value={i}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {/**
          ⚠️ WHAT YOU ARE TAKING IN, AND IT IS A CHOICE NOW. The three used to come off
          your drawing through the same temperOf a boss uses — which forks the ranged slot on
          pace, so a slow creature had a mark and NO WAY TO THROW A BOLT, or to find out that a
          bolt exists. Reported exactly that way. A boss keeps the derived three, because there
          the drawing deciding IS the character; see loadout.ts.

          ⚠️ BEFORE YOU WALK IN, NOT DURING. A loadout is a thing you set and then play
          with; a menu inside the fight is a menu you open mid-fight. It sits with the creature
          and the map because those are the other two answers to "what am I taking in".

          ⚠️ AND PICKING ONE YOU ALREADY HOLD SWAPS THEM, rather than refusing. Two of
          the same is a slot spent on nothing, and a select that silently does not take is worse
          than one that does something sensible.
        */}
        {!walking && myCasts.length > 0 && (
          <span className="park-kit">
            {(['Left-click', 'Q', 'E'] as const).map((how, slot) => (
              <label className="park-seat" key={how}>
                <span className="sr-only">{`What ${how} throws`}</span>
                <select
                  value={myCasts[slot]}
                  onChange={(e) => {
                    const want = e.target.value as CastKind
                    const next = [...myCasts]
                    const already = next.indexOf(want)
                    if (already >= 0) next[already] = next[slot]
                    next[slot] = want
                    setMyLoad(setLoadout(next))
                  }}
                >
                  {ALL_CASTS.map((k) => (
                    <option key={k} value={k}>
                      {`${how} · ${CAST[k].short}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </span>
        )}
        {/* ⚠️ ONLY WHEN YOU HAVE ONE, like the creature picker beside it. A control
            offering a choice of one thing is a control explaining a feature, and this room has
            enough to read already — the words that teach you to make a map belong in Paint,
            where you would be when you needed them. */}
        {maps.length > 0 && !walking && (
          <label className="park-seat">
            <span className="sr-only">Which park</span>
            <select
              value={walkingMap?.name ?? mapPick}
              onChange={(e) => setMapPick(e.target.value)}
            >
              <option value="">🌳 the park</option>
              {maps.map((m) => (
                <option key={m.name} value={m.name}>
                  🗺 {m.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {/**
         * Other people's parks, and opening yours.
         *
         * ⚠️ NOT WHILE WALKING. Swapping the world under somebody standing in it is the one
         * thing this room must never do — the join effect owns both the world and the socket so
         * they cannot disagree for a frame, and a second control reaching in would be that frame.
         * Leave first, which is one press and already there.
         */}
        {!walking && authed && (
          <span className="park-visit">
            <button
              className="btn"
              disabled={parksBusy}
              onClick={() => {
                if (parks) return setParks(null)
                setParksBusy(true)
                setParkSaid(null)
                void browseParks().then((rows) => {
                  setParks(rows)
                  setParksBusy(false)
                  if (!rows.length) setParkSaid('Nobody has a park open right now.')
                })
              }}
            >
              👥 Friends&rsquo; parks
            </button>

            {/**
             * ⚠️ SHARING IS THE PREREQUISITE AND IT WAS INVISIBLE. Opening a park needs the map
             * to be published, and until it is, the Open button simply did not render — so a
             * map of your own offered nothing at all, with no hint that one press in a
             * different room was the missing step. Reported from the other end: a friend could
             * not see the park, because there was no park, because there was no map.
             *
             * ⚠️ SO IT SHARES FROM HERE RATHER THAN SENDING YOU TO THE MAP MAKER. The map is
             * already selected and the editor already holds its document — walking to another
             * room to press one button is the journey this codebase keeps removing. (The map
             * maker's ⬇ Keep puts a map on the account too; this is the door from here.)
             *
             * ⚠️ AND IT IS OFFERED ONLY ON THE ACCOUNT'S OWN "NO", because pressing it writes.
             * It used to be park_map_put, which replaced by name and put this browser's copy over
             * whatever the account held. A list that failed to load is said as a failure with
             * Retry, and offers nothing — a blip used to read as "not on your account" and put
             * this button beside a map the account held a newer copy of.
             *
             * ⚠️ AND THAT "NO" IS ASKED AGAIN AT THE PRESS. It was read at mount, and a phone that
             * keeps a map of this name afterwards changes the answer without this page hearing
             * it — so the offer is a forecast, and the write waits for a fresh "no". A "yes"
             * writes nothing and turns the offer into Open; a failure writes nothing and is said.
             * And the write itself expects no copy, so a phone's Keep landing between that ask and
             * the write is refused by the server rather than gone over, and answered as the "yes".
             */}
            {mapPick &&
              onAccount(mineShared, mapPick) === false &&
              stamped.some((m) => m.name === mapPick) && (
                <button
                  className="btn"
                  disabled={parksBusy}
                  title={`Put "${mapPick}" on your account so friends can walk into it`}
                  onClick={() => {
                    const mine = stamped.find((m) => m.name === mapPick)
                    if (!mine) return
                    setParksBusy(true)
                    void (async () => {
                      /* the account, asked at the press — see the note above */
                      const now = namesOf(await myPublished())
                      if (!now.ok || onAccount(now, mine.name)) {
                        setParksBusy(false)
                        setMineShared(now)
                        return setParkSaid(
                          now.ok
                            ? `"${mine.name}" is already on your account.`
                            : 'Not shared — couldn’t check which maps are on your account.',
                        )
                      }
                      const r = await saveMapToAccount(mine.doc, null)
                      setParksBusy(false)
                      /* lost: the account holds this name now, which is the "yes" above */
                      if (!r.ok && !r.lost) return setParkSaid(r.why)
                      /* ⚠️ THE WRITE IS AN ANSWER EVEN WHEN THE RE-READ FAILS. Reading that failure
                         as `[]` would offer Share again beside every other map on the account;
                         what the press read, plus the map now there, is still true. */
                      const after = namesOf(await myPublished())
                      setMineShared(after.ok ? after : { ok: true, data: [...now.data, mine.name] })
                      setParkSaid(
                        r.ok
                          ? 'Shared — now open it to let people in.'
                          : `"${mine.name}" is already on your account.`,
                      )
                    })()
                  }}
                >
                  ⇪ Share this map
                </button>
              )}
            {mapPick && mineShared?.ok === false && stamped.some((m) => m.name === mapPick) && (
              <CouldNotLoad
                what="which maps are on your account"
                retrying={mineRetrying}
                onRetry={() => {
                  setMineRetrying(true)
                  void myPublished().then((r) => {
                    setMineShared(namesOf(r))
                    setMineRetrying(false)
                  })
                }}
              />
            )}

            {/* ⚠️ OR MY ROOM'S PARK, OPEN OR SHUT, whatever the list says: my_park_room answered with
                it, and a room's map is on the account by construction (park_rooms.map_id cascades
                from park_maps). Gated on the list alone, a park_map_mine blip left an open park
                that could be neither closed nor narrowed until the list answered — and a shut one
                offered Invite beside no way to open it (found in review). */}
            {mapPick &&
              (onAccount(mineShared, mapPick) === true ||
                hosting === mapPick ||
                hostMap === mapPick) && (
                <button
                  className="btn"
                  /* an action, so no pressed state and no `is-on` (the rule above `.btn.is-on` in
                     index.css) — and so its words say what pressing DOES. ⚠️ It said "🌍 Open" while
                     the park was open: a state that reads as a command, and the opposite one, since
                     pressing it closes the park for every guest. */
                  disabled={parksBusy}
                  onClick={() => {
                    setParksBusy(true)
                    /* ⚠️ annotated, because closing answers without a room and opening answers with one —
                     the two branches are one expression and the wider of the two is the truth */
                    const go: Promise<Opened> =
                      hosting === mapPick ? closePark() : openPark(mapPick, doorWidth)
                    void go.then((r) => {
                      setParksBusy(false)
                      if (!r.ok) return setParkSaid(r.why)
                      const nowOpen = hosting !== mapPick
                      setHosting(nowOpen ? mapPick : null)
                      /**
                       * ⚠️ THE ROOM IS KEPT WHEN IT CLOSES, not cleared. Closing sets `open_at` to
                       * null on a row that stays — the guest list survives it and so does the room
                       * — so throwing the id away here would mean reopening could not put the host
                       * back into their own park until a reload. What makes a map shared is
                       * `hosting`, which IS cleared; the id is only where it lives.
                       */
                      if (nowOpen && r.room) setHostRoom(r.room)
                      if (nowOpen) setHostMap(mapPick)
                      setParkSaid(
                        !nowOpen
                          ? 'Your park is closed.'
                          : doorWidth === 'private'
                            ? 'Your park is open to the people you invite.'
                            : doorWidth === 'members'
                              ? 'Your park is open to any member.'
                              : 'Your park is open — friends can walk in.',
                      )
                      if (nowOpen) void loadGuests()
                      else setGuests(null)
                    })
                  }}
                >
                  {hosting === mapPick ? '🌍 Close this park' : '⇪ Open this park'}
                </button>
              )}

            {/**
             * ⚠️ THE DOOR AND THE GUEST LIST WERE MUTUALLY EXCLUSIVE, which made invite-only
             * unreachable. The door showed only BEFORE opening and the invite box only AFTER, so
             * opening with the default — friends — left no way to narrow it without closing
             * first, and nothing on screen said so. Reported as simply not finding an invite
             * option, which is what an unreachable control looks like from outside.
             *
             * ⚠️ AND CHANGING IT WHILE OPEN NOW APPLIES AT ONCE. The old note said it must not,
             * because a change that does not reach the people already standing there is a lie —
             * but open_park_room upserts the audience on conflict, so re-opening IS the change
             * reaching them. Saying the setting cannot move was the easy answer to a question
             * that already had a real one.
             */}
            {mapPick &&
              (onAccount(mineShared, mapPick) === true ||
                hosting === mapPick ||
                hostMap === mapPick) && (
                <label className="park-visit-door">
                  <span className="sr-only">Who may come</span>
                  <select
                    value={doorWidth}
                    onChange={(e) => {
                      const next = e.target.value as ParkAudience
                      setDoorWidth(next)
                      /* already open? then this IS the change, not a setting for next time */
                      if (hosting !== mapPick) return
                      setParksBusy(true)
                      void openPark(mapPick, next).then((r) => {
                        setParksBusy(false)
                        setParkSaid(r.ok ? 'Your park’s door changed.' : r.why)
                      })
                    }}
                  >
                    <option value="friends">friends</option>
                    <option value="members">any member</option>
                    <option value="private">only who I invite</option>
                  </select>
                </label>
              )}

            {/* ⚠️ THE GUEST LIST NEEDS A ROOM, NOT AN OPEN ONE. An invite to a park that is shut
                is perfectly good — they walk in when you open it — and gating this on "open"
                was half of what made inviting unreachable. A room exists from the first time
                you ever opened this park; before that there is nothing to invite anybody to,
                and it says so rather than offering a box that would be refused. */}
            {mapPick && onAccount(mineShared, mapPick) === true && hostMap !== mapPick && (
              <span className="muted">Open it once, then you can invite people to it.</span>
            )}
            {mapPick && hostMap === mapPick && (
              <span className="park-guests">
                {/**
                 * ⚠️ PICK A FRIEND, NEVER TYPE A NAME. This was a username box, which asks
                 * somebody to know and spell a handle in order to use a feature — and the site
                 * already answered that question twice: Snake's "challenge a friend" and the
                 * Circuit's "invite to this circuit" are both InviteFriends, which lists your
                 * accepted friends and posts into the DM you already have with them. A third
                 * shape for one gesture is a third thing to learn and keep in step.
                 *
                 * ⚠️ AND IT GRANTS AS WELL AS TELLS, through onSend. Telling somebody about a
                 * park they may not enter is an invitation to a locked door; letting them in
                 * without telling them is a door nobody knows is open. The grant runs first, so
                 * a failure never sends a message promising access that was not given.
                 */}
                <InviteFriends
                  label="👥 Invite a friend"
                  title="Let a friend into this park"
                  verb="invite"
                  emptyHint="No friends yet — add someone in Chat and you can invite them here."
                  hint="They can walk in from 👥 Friends’ parks whenever your park is open."
                  /* ⚠️ the link on its own line, exactly as challengeMessage does it: if this
                     ever renders as raw text — an old client, a notification preview, a paste
                     into a text message — it still reads as an invitation and is still tappable */
                  body={
                    hostName
                      ? `🗺 Come to my park${hostMap ? ' — “' + hostMap + '”' : ''}:
${parkLink(hostName)}`
                      : `🗺 Come to my park${hostMap ? ' — “' + hostMap + '”' : ''}. Open Games → park → 👥 Friends’ parks.`
                  }
                  onSend={async (who) => {
                    const r = await inviteToPark(who)
                    if (!r.ok) return r.why
                    await loadGuests()
                    return null
                  }}
                />
                {guests?.ok === false && (
                  <CouldNotLoad
                    what="who can come in"
                    retrying={guestsRetrying}
                    onRetry={() => {
                      setGuestsRetrying(true)
                      void loadGuests().then(() => setGuestsRetrying(false))
                    }}
                  />
                )}
                {(guests?.ok ? guests.data : []).map((g) => (
                  <button
                    key={g.username}
                    className="btn"
                    disabled={parksBusy}
                    title={`Stop ${g.name} coming in`}
                    onClick={() => {
                      setParksBusy(true)
                      void uninviteFromPark(g.username).then(async (r) => {
                        setParksBusy(false)
                        if (!r.ok) return setParkSaid(r.why)
                        await loadGuests()
                      })
                    }}
                  >
                    {g.name} ✕
                  </button>
                ))}
                {guests?.ok && !guests.data.length && doorWidth === 'private' && (
                  <span className="muted">Nobody yet — only you can get in.</span>
                )}
              </span>
            )}

            {parks && parks.length > 0 && (
              <span className="park-visit-list">
                {parks.map((r) => (
                  <button
                    key={r.host + r.map_name}
                    className="btn"
                    disabled={parksBusy}
                    title={`Walk into ${r.host}'s ${r.map_name}`}
                    onClick={() => void visitPark(r.host)}
                  >
                    🗺 {r.host} · {r.map_name}
                  </button>
                ))}
              </span>
            )}
            {parkSaid && <span className="muted">{parkSaid}</span>}
          </span>
        )}
        {/**
          ⚠️ A WAVE IS CALLED OUT, EXACTLY LIKE A BOSS, and for the same reason: a map you drew is
          also somewhere to walk about, and creatures that arrived on their own would take that
          away from anybody who wanted the other thing.

          ⚠️ AND ONLY ON A DRAWN MAP. The shared field has a relay and forty creatures cannot each
          be a message — see the note on `mobs`. A map refuses the socket outright, so there is no
          second screen for a derived crowd to disagree with.
        */}
        {walking && walkingMap && bossable.length > 0 && (
          <button
            className="btn"
            onClick={() => {
              if (mobs.current.length) {
                /* ⚠️ ABANDONING, NOT CLEARING — so no line saying you cleared it, and wavesWon
                   is left alone, which means the next one you call is the same one again. */
                dropWave()
                /* ⚠️ after dropWave, which clears the line: this press is the one time a wave
                   being put away has something to say */
                setWaveSaid('Wave sent away.')
                return
              }
              const art = (bossable[bossPick] ?? bossable[0])?.art
              if (!art) return
              const kind = minionOf(art)
              const no = wavesWon + 1
              const n = waveSize(no)
              mobKit.current = {
                kind,
                /* ⚠️ baked BEFORE the wave, never per spawn: a detailed creature takes 110ms and
                   that would land exactly as the wave arrived — see bake.ts */
                baked: bakeWalk(art, Math.max(2, 54 * kind.scale)),
                /* ⚠️ null when nobody drew a down pose, which is what lets the draw loop fall
                   back rather than branch — see bakePose */
                down: bakePose(art, Math.max(2, 54 * kind.scale), 'down'),
                /* ⚠️ baked beside `down` and for the same reason: a pose looked up on the frame
                   a swing lands is 110ms of bake arriving exactly as the blow does */
                hurt: bakePose(art, Math.max(2, 54 * kind.scale), 'hurt'),
                wide: petWide(art) * kind.scale,
                no,
                were: n,
              }
              setWaveDone(null)
              waveSeed.current += 1
              const here = toHeights(you.current)
              /* ⚠️ -1, NOT 0: the stamps say "which swing/cast last hit this one", and a swing
                 that is live the moment a wave lands is swing 0 on a fresh page. Starting at 0
                 would mean every minion spawns already counted as hit by it. */
              mobs.current = ringOf(n, waveSeed.current, here, 1.3).map((m) => ({
                ...m,
                hp: kind.life,
                cut: -1,
                zapped: -1,
                /* ⚠️ -1 is "not biting", so a wave does not arrive mid-swing — see biteOf */
                bit: -1,
                fed: false,
                /* ⚠️ and -1 is "alive", so nothing spawns already lying down — see MOB_LINGER */
                gone: -1,
                /* ⚠️ -1 is "not hurt", so a wave does not arrive flinching — see flinchOf */
                hurt: -1,
              }))
              setMobsLeft(n)
              mobsLeftRef.current = n
              /* ⚠️ a boss that is beaten and only lingering is not one you are still fighting,
                 and somebody else's counts as much as your own — see waveSaid */
              const bossOut =
                (!!boss.current && !beaten(boss.current)) || (!!theirBoss && theirBoss.hp > 0)
              setWaveSaid(
                `Wave ${no} called: ${n} on the way.` + (bossOut ? ' The boss is still here.' : ''),
              )
            }}
          >
            {/* ⚠️ IT NAMES WHAT IT WILL CALL, because the escalation was only ever visible AFTER
                a clear — the line that says "the next is 16" appears once you have won, and the
                button you press to walk into sixteen of them said "a wave". A control that will
                not tell you what it does until you have done it is a control you press once. */}
            {mobs.current.length
              ? `✕ Send them away · ${mobsLeft} left`
              : `⚔ Call wave ${wavesWon + 1} · ${waveSize(wavesWon + 1)} of them`}
          </button>
        )}
        {/**
         * ⚠️ A CONTROL THAT IS SIMPLY ABSENT TEACHES NOBODY WHY. Waves are map-only for a real
         * reason — the shared field has a relay and forty derived creatures have no second screen
         * to agree with — but on the shared park that showed as the button not being there, which
         * is indistinguishable from the feature not existing. Somebody who has heard there are
         * waves walks in, finds a boss button and no wave button, and concludes it is broken.
         *
         * ⚠️ AND IT SAYS WHERE TO GO, because "you need a map" with no way to make one is half a
         * sentence. The same deep link the minions room uses, so this is one press rather than a
         * route to remember — and through followHere, as it is there.
         */}
        {walking && !walkingMap && bossable.length > 0 && (
          <span className="muted park-needs-map">
            Waves need a map you drew.
            {/* ⚠️ A BUTTON, NOT A LINK IN THE SENTENCE, because it lands in a row of buttons and
                a thumb has to be able to hit it — measured at 53×16, under the 24px bar the
                audit holds this site to. The link-in-a-sentence exclusion is about prose, and
                this is a toolbar. */}
            <a
              className="btn btn-ghost"
              href="#paint?make=map"
              onClick={(e) => followHere('#paint?make=map', e)}
            >
              🗺 Draw one
            </a>
          </span>
        )}
        {walking && bossable.length > 0 && !theirBoss && (
          <button
            className="btn"
            onClick={() => {
              if (boss.current) {
                boss.current = null
                setBossShown(null)
                bossDoneAt.current = 0
                park.current?.callBoss('', null)
                return
              }
              const art = bossable[bossPick] ?? bossable[0]
              /**
               * ⚠️ AT THE NEAREST PLACE, NOT AT YOUR FEET. A boss used to stand up a fixed
               * step east of wherever you happened to be, which meant a fight could happen
               * anywhere and therefore happened nowhere — the one thing the park had no word
               * for. Now it goes to the nearest landmark, so every fight is AT somewhere: you
               * can tell a friend where it is, they can see it on the map, and the ring is
               * finally named after what it is for.
               *
               * ⚠️ AND IT IS STILL A STEP AWAY RATHER THAN ON YOUR HEAD, which is what the
               * old offset was for. If you are already standing at the middle of the place,
               * it takes the same step east from there.
               */
              const spot = nearestMark(you.current).at
              const onTop =
                Math.hypot(
                  ((spot.x - you.current.x) / VIEW.w) * 1.6,
                  (spot.y - you.current.y) / VIEW.h,
                ) < 0.14
              /* ⚠️ AND BESIDE THE PLACE WHEN THE PLACE IS A WALL. The nearest landmark can
                 be a hedge somebody stamped, and its middle is the one spot on the map a boss
                 cannot fight from — see putDown. */
              boss.current = makeBoss(
                art.name,
                art.art,
                putDown(
                  { x: Math.max(0.05, Math.min(0.95, onTop ? spot.x + 0.1 : spot.x)), y: spot.y },
                  0.05,
                ),
              )
              bossDoneAt.current = 0
              /* last fight's line goes when the next one starts, or it reads as this one's */
              setResult(null)
              setBossShown(boss.current)
              /* ⚠️ AND EVERYBODY ELSE IS TOLD AT ONCE — WHEN THERE IS AN EVERYBODY. A boss too
                 detailed to send is refused by the relay, which answers with the reason — the
                 same door a look goes through.

                 ⚠️ SO THE REFUSAL BELONGS TO THE SOCKET, NOT TO THE BOSS. park.current is null
                 exactly when there is no relay to refuse anything: a map you drew (joinPark
                 returns null while worldIsDrawn) or a build with no VITE_WS_URL. The boss above
                 is already standing and already fightable in both — the stroke limit is the
                 wire's rule and there is no wire. Warning anyway told somebody their minion was
                 too detailed to be seen while it stood in the field in front of them: a failure
                 message laid over a success. */
              if (park.current) {
                if (lookFits(art.art)) park.current.callBoss(art.name, art.art)
                else
                  state.current.trouble = `${art.name} is too detailed to stand up where everybody can see — something with fewer strokes will.`
              }
            }}
            /* ⚠️ AND WHO IT STANDS UP FOR DEPENDS ON WHICH PARK, the same split the three
               sentences below the field already make. A map you drew opens no socket, so there
               is nobody else there to fight it. */
            title={
              bossShown
                ? 'Send it away'
                : walkingMap
                  ? 'Stand one of your minions up in your map to fight'
                  : 'Stand one of your minions up for everybody in the park to fight'
            }
          >
            {bossShown ? '✕ Boss away' : '☠ Call a boss'}
          </button>
        )}
        {/* ⚠️ A THING TO HIT THAT DOES NOT MOVE. See the note on `dummy`: against anything
            that circles, "did that land" and "was it still there" are one question. */}
        {walking && (
          <button
            className="btn"
            /* this row's toggles each say what pressing does ("✕ Dummy away", "✕ Stop sparring",
               "✕ Hide hitboxes", "⤡ Out"), so they are actions: no pressed state, no `is-on` */
            onClick={() => {
              if (dummy.current) {
                dummy.current = null
                setDummyShown(null)
                spar.current = { on: false, t: 0, turn: 0, aim: { x: 1, y: 0 }, low: false }
                setSparring(false)
                return
              }
              /* just inside a comfortable swing, so the first press lands without walking */
              const at = {
                x: Math.min(1 - 0.04 * VIEW.w, you.current.x + 0.06 * VIEW.w),
                y: you.current.y,
                hurt: 0,
                hits: 0,
                lit: 0,
              }
              dummy.current = at
              setDummyShown(at)
            }}
            title="Stand a target in front of you that never moves and never hits back"
          >
            {dummyShown ? '✕ Dummy away' : '🎯 Hit dummy'}
          </button>
        )}
        {/*
          ⚠️ ONLY WHEN THERE IS A DUMMY, so the toolbar does not grow a button that does
          nothing most of the time — it already carries enough, and a control that is only
          meaningful in one state should only exist in that state.

          ⚠️ AND A SEPARATE SWITCH RATHER THAN A THIRD STATE OF THE FIRST. The still dummy's
          whole value is being the one thing in the park with no variables in it, which is what
          makes a swing's reach measurable; folding an attack clock into the same button would
          mean you could not have that any more.
        */}
        {walking && dummyShown && (
          <button
            className="btn"
            onClick={() => {
              const on = !spar.current.on
              spar.current = { on, t: 0, turn: 0, aim: { x: 1, y: 0 }, low: false }
              sparHit.current = false
              setSparring(on)
            }}
            title="Let the target attack you on a slow, steady beat. It pushes you about and can never take any health."
          >
            {sparring ? '✕ Stop sparring' : '🥊 Let it hit back'}
          </button>
        )}
        {walking && (
          <button
            className="btn"
            onClick={() => setDebug((v) => !v)}
            title="Draw the boxes the hit test actually uses"
          >
            {/* "✕ Boxes off" while they were on read as the state it was not */}
            {debug ? '✕ Hide hitboxes' : '▦ Show hitboxes'}
          </button>
        )}
        {/* ⚠️ JOINING IS A BUTTON, NOT A WALK. The park is nine screens; a boss is in one of
            them, and a fight you have to find is a fight you mostly miss — see ringSpot. */}
        {walking && theirBoss && (
          <button
            className="btn"
            onClick={() => {
              const b = state.current.boss
              if (!b) return
              /* ⚠️ on open ground: a hosted map can have a hedge beside the boss, and the
                 ring is worked out from the boss alone — see putDown */
              const spot = putDown(
                ringSpot(
                  b.shown,
                  others.length,
                  (echoKit.current?.by === b.by ? echoKit.current.moves[0]?.reach : 0) || 1,
                  echoKit.current?.by === b.by ? echoKit.current.temper.scale : undefined,
                ),
                0.02,
              )
              you.current = { ...you.current, x: spot.x, y: spot.y, vx: 0, vy: 0 }
              setShownYou(you.current)
              cam.current = camWant(you.current)
              setCamAt(cam.current)
            }}
            title={`Stand next to ${theirBoss.name}`}
          >
            ⚔ Join the fight
          </button>
        )}
        {walking && bossable.length > 1 && !bossShown && !theirBoss && (
          <label className="park-seat">
            <span className="sr-only">Which drawing to fight</span>
            <select value={bossPick} onChange={(e) => setBossPick(Number(e.target.value))}>
              {bossable.map((p, i) => (
                <option key={i} value={i}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {walking && (
          <span className="muted park-count">
            {crowd === 1 ? 'Nobody else here yet' : `${crowd} here`}
          </span>
        )}
        {walking && (
          <button
            className="btn btn-ghost"
            title={full ? 'Leave fullscreen' : 'Fill the screen'}
            onClick={() => {
              const el = stage.current
              if (!el) return
              if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
              else void el.requestFullscreen?.().catch(() => {})
            }}
          >
            {full ? '⤡ Out' : '⛶ Fullscreen'}
          </button>
        )}
      </div>

      {/*
        ⚠️ WHAT THE DRAWING TURNED INTO, SAID OUT LOUD BEFORE YOU CALL IT. A boss's size, health,
        pace, nerve and preferred range all come out of the picture — and a reading nobody is shown
        is a reading nobody can act on. This is the same job the maker's move list does for a
        creature: the rig was invisible until the preview existed.

        ⚠️ AND IT DESCRIBES THE ONE THAT IS OUT once there is one, including somebody else's,
        because the answer to "why is this thing so fast" should be on the screen it is fast on.
      */}
      {/*
        ⚠️ AND WHAT YOURS TURNED INTO, above the boss's, because it is true before there is
        a boss and it is the half you chose. traitsOf has steered the park since jumping did,
        and until now the only way to find out that your four legs made you quicker was to
        have walked something slower first — a derived ability nobody is told about is
        indistinguishable from no ability.

        ⚠️ NOT IN park-live. That overlay is for what is HAPPENING and it fades; this is a
        fact about your creature that holds all session, and it belongs where the boss's
        reading is so the two can be compared. It appears once, when you walk in, which is not
        the flicker the overlay was built to stop.

        ⚠️ AND NOTHING AT ALL FOR A PLAIN CREATURE, the same choice PetPlay makes. An empty
        list means every multiplier is 1, and "nothing special" is a sentence nobody needs to
        read about the thing they drew.
      */}
      {walking && mine && myWords.length > 0 && (
        <p className="muted park-says">
          {/* ⚠️ A DASH, NOT A VERB. traitWords mixes the two — "glides" and "jumps higher"
              read as things it does, "light" and "fast" as things it is — so "Kitted glides,
              light" is not a sentence. A label and a list is, and it is the form PetPlay
              already prints the same words in. */}
          <strong>{mine.name}</strong> — {myWords.join(', ')}.
        </p>
      )}
      {walking && bossSays && (
        <p className="muted park-says" role="status">
          {bossSays}
        </p>
      )}
      {/*
        ⚠️ THE ANSWER TO "NOW WHAT". A boss went grey, lingered and vanished, and the only thing
        left on the screen was the same description it had before the fight — so the end of a
        fight looked exactly like a fight that had stopped. Two facts make it a result instead,
        and both were already being counted: how long it took, and how many times it put you on
        the floor. No score, no table, nothing stored — just the thing that happened, said.
      */}
      {/*
        ⚠️ GOING DOWN NEVER EXPLAINED ITSELF, and it is the one moment in the loop that most
        needs to. The creature tips over, the name tag says "down", and the two things that
        actually make it survivable are both invisible: nothing can touch you while you are
        there, and you come back with a full pool. stepDown's own note calls it "a setback, not
        a punishment" — that was true in the code and nowhere on the screen, so the first time
        it happens it reads as losing.

        ⚠️ AND IT IS THE ONE PIECE OF COPY HERE AIMED SQUARELY AT SOMEBODY'S FIRST FIGHT, which
        is who this site is for.
      */}
      {walking && result && (
        <p className="park-result" role="status">
          <strong>{result.name} is down.</strong> {said(result.secs)}
          {result.downs === 0
            ? ', and it never put you on the floor.'
            : result.downs === 1
              ? ', and it put you on the floor once.'
              : `, and it put you on the floor ${result.downs} times.`}{' '}
          {/*
            ⚠️ THE FIGHT HAD NO MEMORY AND THAT WAS THE LAST THING MISSING. "Now what" had no
            answer but "draw another one"; a boss you had already beaten looked exactly like
            one you had not, and a four-minute win looked exactly like a ninety-second one.
            Your own times only — the park is where a family go to hit a drawing together, so
            the thing worth keeping is "we did that, and faster than last time".
          */}
          {result.best && result.win.beaten > 1 ? (
            <em>Your quickest yet.</em>
          ) : result.win.beaten > 1 ? (
            <em>
              That is {result.win.beaten} times now; your quickest is {said(result.win.best)}.
            </em>
          ) : (
            <em>First time.</em>
          )}
        </p>
      )}
      {/*
        ⚠️ THE SAME FULL STOP THE BOSS GETS, for the same reason its note gives. A cleared wave
        flipped the button back to "Call a wave" and said nothing else, so clearing one looked
        exactly like changing your mind about one.

        ⚠️ AND IT NAMES THE NEXT SIZE, because that is the one fact nobody could get at. The
        count grows by six a wave; the only way to learn that was to press the button and be
        standing in sixteen of them.
      */}
      {walking && waveDone && (
        <p className="park-result" role="status">
          <strong>Wave {waveDone.no} cleared.</strong> All {waveDone.were} of them. The next is{' '}
          {waveSize(waveDone.no + 1)}.
        </p>
      )}
      {/*
        ⚠️ A PLACE IS ONLY A PLACE ONCE SOMETHING NAMES IT. The landmarks give the map
        something to look at; this is what makes them usable — you can tell somebody where you
        are, and where you found them. Without it they are wallpaper with a shape.
      */}
      {/* ⚠️ THE KEY LIST IS A KEY LIST, so the phone gets its own sentence rather than a
          column of blanks next to keys it does not have. */}
      <p className="muted park-touch">
        On a phone: the pad below walks and does the five — swing, heavy, roll, guard, jump. The
        chips throw your big moves.
      </p>
      <div className={'park-stage' + (full ? ' is-full' : '')} ref={stage}>
        {/*
          ⚠️ OVER THE FIELD, NOT ABOVE IT, BECAUSE THESE TWO COME AND GO WHILE YOU PLAY. "You
          are at the pond" appears the moment you reach one and vanishes when you leave, and
          being knocked down lasts a second and a half — and every one of those, sitting in the
          flow above the stage, shoved the field and the little map down and back up again.
          Reported exactly that way: "shifts the map down as the messages show and hide as
          youre playing". A game's live text belongs on the game, where appearing costs nothing.

          ⚠️ THE ORDERING NOTE STILL HOLDS. "What is happening sits above the field" was about
          reading order, and the top of the field is still above the field — what it cannot be
          is a thing that moves the field when it arrives.

          ⚠️ AND IT CANNOT BE CLICKED THROUGH. pointer-events stays off: the field under it
          takes the pointer for aiming now, and a status line that swallowed a swing would be
          a status line that cost you a fight.
        */}
        <div className="park-live" aria-live="polite">
          {/*
            ⚠️ IT NAMES WHAT PUT YOU DOWN, and it had to once a wave could. This read "The boss
            keeps what you took off it" unconditionally — so being overrun by a crowd with no
            boss anywhere told you about a boss, which is the one sentence on screen at the one
            moment somebody is most confused about what just happened.

            ⚠️ AND THE CLAIM IS TRUE EITHER WAY, which is why the fact is worth printing: a
            minion's health is its own and nothing resets it, exactly as a boss's is not reset.
          */}
          {walking && knocked && (
            <p className="park-down" role="status">
              <strong>Down.</strong> Nothing can touch you, and you get back up whole.{' '}
              {bossShown
                ? 'The boss keeps what you took off it.'
                : mobsLeft > 0
                  ? 'They keep what you took off them.'
                  : ''}
            </p>
          )}
          {/* ⚠️ A DOOR IS THE ONE CONTROL WITH NO BUTTON, so it is the one that most needs to
               say what it did. Walking into one in somebody's park sends an ask and moves
               nothing until the host answers — silence there is indistinguishable from a door
               that does not work. See throughDoor. */}
          {walking && doorSaid && (
            <p className="park-where" role="status">
              {doorSaid}
            </p>
          )}
          {/* ⚠️ THE WAVE BUTTON'S ANSWER, where the door's is and for the door's reason: the
               ring it calls starts off screen, so without this a press changed nothing you
               could see. See waveSaid. */}
          {walking && waveSaid && (
            <p className="park-where" role="status">
              {waveSaid}
            </p>
          )}
          {walking && whereIAm && (
            <p className="park-where" role="status">
              You are at <strong>{whereIAm.name}</strong>.
            </p>
          )}
        </div>
        {/*
          ⚠️ THE FIELD TAKES THE POINTER, not the window, so a cursor over the reference table
          below does not aim your creature. Only while walking: outside a fight these are the
          controls of a page, and a right-click that will not open a menu on a page you are
          merely reading is a page that feels broken.

          ⚠️ RIGHT IS THE GUARD, AND THE HEAVY SWING MOVED TO THE MIDDLE. Right used to be
          the heavy swing, paired with left as quick because F and G are that pair on the
          keyboard. Asked for as "block on right click", which is the mapping every game with a
          shield in it already has, and the reason it is worth overturning a tidy pairing: a
          guard is the thing a hand reaches for WITHOUT LOOKING, and it is held, which is what
          a button under a finger is good at and what a letter across the keyboard is not.

          ⚠️ AND LEFT IS YOUR FIRST BIG MOVE, NOT THE QUICK SWING. Asked for as "melee is
          currently bad and everything should be a projectile or spell on mouse". The button the
          hand rests on is the one that should throw the thing you came to throw, and a cast is
          already aimed at the cursor — aimNow prefers the pointer over the keys — so the mouse
          was already doing the aiming for a move it could not start. It is the same slot E
          throws, set through the same ref, so there is one place a cast begins.

          ⚠️ HOLDING IT WINDS A BOLT UP, for free, because the charge reads how long the
          slot has been wanted rather than which key wanted it. "charge and shoot the bolt —
          rapid shoot bolt (clicking)" is what that was asked for, and clicking is now literally
          what it is.

          ⚠️ THE SWINGS ARE NOT DROPPED, only moved off the button. F and G still throw
          them and the middle button still throws the heavy one, so a mouse can still fight
          close up — what has changed is which of the two the resting finger reaches.

          They set the same refs the keys set rather than a second path, so there is one place
          a swing or a guard starts however it was asked for.

          ⚠️ AND THE MENU IS SUPPRESSED ONLY WHILE WALKING, for the same reason: a heavy swing
          that also opens a context menu is not a control.
        */}
        <div
          className="park-field"
          ref={field}
          onPointerMove={(e) => {
            if (!walking) return
            /**
             * ⚠️ A POINTER ON A CHIP IS NOT AN AIM. The chips are children of the field, so
             * their moves arrive here too, and aimNow prefers the pointer to the keys. To press
             * a chip with a mouse the cursor has to be on it, in the bottom-left corner, so
             * every move thrown from a chip ran down and to the left: the right move, sent
             * away from whatever it was for, and a bolt let go on its chip the same. Over a
             * chip there is no pointer to aim with, and the keys or the way you face decide,
             * which is what a thumb on the same chip has always had. The pointer has the aim
             * back the moment it is over the grass again.
             */
            if ((e.target as Element).closest('.park-belt, .park-map-tap')) {
              point.current = null
              return
            }
            const r = e.currentTarget.getBoundingClientRect()
            if (r.width < 2) return
            point.current = {
              fx: (e.clientX - r.left) / r.width,
              fy: (e.clientY - r.top) / r.height,
            }
          }}
          onPointerLeave={() => {
            dropMouseCast()
            hitting.current.quick = false
            hitting.current.heavy = false
            /* ⚠️ THE GUARD LETS GO TOO. It is HELD, so a button released somewhere the field
               never hears about would leave it up for the rest of the fight — a defence nothing
               is paying for, which is worse than one that does not work. */
            bracing.current = false
          }}
          onPointerDown={(e) => {
            if (!walking || e.pointerType === 'touch') return
            /* ⚠️ the middle button scrolls a page by default, and a heavy swing that also
               starts an autoscroll is not a control — the same reason the menu is suppressed */
            if (e.button === 1) e.preventDefault()
            if (e.button === 0) {
              wantCast(1, true)
              mouseCast.current = 1
            } else if (e.button === 1) hitting.current.heavy = true
            else if (e.button === 2) bracing.current = true
          }}
          onPointerUp={(e) => {
            if (e.button === 0) dropMouseCast()
            else if (e.button === 1) hitting.current.heavy = false
            else if (e.button === 2) bracing.current = false
          }}
          /* ⚠️ pointerup is not promised: a button let go outside the window never arrives,
             and a guard is held, so it needs the cancel as well as the release. */
          onPointerCancel={() => {
            dropMouseCast()
            hitting.current.quick = false
            hitting.current.heavy = false
            bracing.current = false
          }}
          onContextMenu={(e) => {
            if (walking) e.preventDefault()
          }}
        >
          {/* ⚠️ THE GROUND MOVES, NOT THE CREATURES. Everything in the park is placed by the same
              onScreen() the walkers are, so the grass, the path and the people can never disagree
              about where the middle of the world is. */}
          {/* ⚠️ ONE CANVAS FOR THE WHOLE WAVE, under the creatures and over the ground — see the
              draw in the loop. Sized in device pixels once rather than per frame. */}
          <canvas ref={swarmCv} className="park-swarm" width={1280} height={800} aria-hidden />
          <span
            className="park-ground"
            style={{
              left: `${-camAt.x * PARK.across * 100}%`,
              top: `${-camAt.y * PARK.down * 100}%`,
              width: `${PARK.across * 100}%`,
              height: `${PARK.down * 100}%`,
            }}
            aria-hidden
          />
          {/*
            ⚠️ THREE THINGS ON THREE WAITS IS UNREADABLE WITHOUT THIS. One cast needed no
            readout: you pressed it, it either went off or it did not, and a second later it
            worked again. Three of them, each coming back at its own rate, is a rotation — and a
            rotation you cannot see the state of is a guess about which of yours is ready. The
            strip is the feature's other half rather than decoration on it, and it matters more
            now than it did when one bar answered for all three.

            ⚠️ IN THE FIELD, BOTTOM LEFT, because that is where your eyes are during a fight
            and the paragraph under the park is not. The map already holds the other corner.
          */}
          {walking && myCasts.length > 0 && (
            <div className="park-belt" role="status" aria-label="your big moves">
              {myCasts.map((k, i) => (
                /**
                 * ⚠️ THE CHIPS ARE BUTTONS NOW, WHICH THEIR OWN NOTE SAID TO WAIT FOR. It read
                 * "a chip you can press on a phone would promise a control the rest of the
                 * fight does not have… pointer-events stays off until that is untrue". The pad
                 * below makes it untrue, so these are the three keys a phone has no room for.
                 *
                 * ⚠️ AND A MOUSE CAN PRESS THEM TOO, WHICH THIS NOTE USED TO REFUSE. It ended
                 * "they stay unpressable with a mouse — a keyboard has the number row", and the
                 * stylesheet kept pointer-events off for a fine pointer to match. What that did
                 * was not nothing: a click aimed at a chip went through it to the field, and the
                 * field throws slot one on a left click. So pressing "2 swell" or "3 fissure"
                 * threw the bolt, every time (live playtest on build 177d306, 22 Dec 2026). A
                 * thing drawn as three buttons that does the first one's job whichever you press
                 * is worse than either a readout or a control. They are controls.
                 */
                <button
                  key={k}
                  type="button"
                  /* ⚠️ the bolt says what holding it does, and only the bolt — the other two
                     are the ground being torn up and have nothing to hold. See BOLT_UP. */
                  aria-label={
                    k === 'bolt'
                      ? 'Throw your bolt — hold to throw it harder'
                      : `Throw your ${CAST[k].short}`
                  }
                  title={k === 'bolt' ? 'Hold to throw it harder' : undefined}
                  className={
                    'park-belt-one' +
                    ((castLeft[k] ?? 0) > 0 ? ' is-waiting' : ' is-ready') +
                    (casting === k ? ' is-out' : '') +
                    (k === 'bolt' && wound > 0 ? ' is-winding' : '')
                  }
                  /* ⚠️ through wantCast like every other way of starting one, so a tap
                     shorter than a frame is not dropped here while it survives on the mouse */
                  onPointerDown={(e) => {
                    /* ⚠️ the left button only. Right is the guard and the middle is the heavy
                       swing anywhere on the field, and a chip is on the field: those two carry
                       on to it, so a guard raised with the cursor here is still a guard. */
                    if (e.pointerType === 'mouse' && e.button !== 0) return
                    e.preventDefault()
                    /* ⚠️ and it stops here, or the field underneath throws slot one as well */
                    e.stopPropagation()
                    /* ⚠️ and the press itself is not an aim either — see the field's own
                       onPointerMove. A finger goes down with no move before it, so without
                       this the move would go wherever a pointer was last seen on the grass. */
                    point.current = null
                    wantCast(i + 1, true)
                    beltCast.current = i + 1
                  }}
                  /* ⚠️ all three let go of what THIS chip pressed and nothing else — see
                     beltCast. The leave is the one a mouse needs: it has no capture, so a
                     button released off the chip is a release the chip never hears, and a bolt
                     held that way would wind for ever. */
                  onPointerUp={() => dropBeltCast(i + 1)}
                  onPointerCancel={() => dropBeltCast(i + 1)}
                  onPointerLeave={() => dropBeltCast(i + 1)}
                >
                  <b>{i + 1}</b>
                  {CAST[k].short}
                  {/**
                   * ⚠️ A REAL ELEMENT, THE SAME WAY THE WAIT BAR BESIDE IT IS ONE. This was
                   * a ::after first, and it never showed: the height stayed put whatever the
                   * charge was, and it stayed put for a literal `height: 12px` too, so it was
                   * not the calc and not the custom property. The chip had already solved
                   * "draw a bar inside me" with an <i>, and a second mechanism that has to be
                   * measured through getComputedStyle on a pseudo is one nobody can check.
                   */}
                  {k === 'bolt' && wound > 0 && (
                    <i className="park-belt-wind" style={{ height: `${wound * 100}%` }} />
                  )}
                  {/* the wait, drained rather than counted — a bar is read without being read */}
                  <i
                    /* ⚠️ against ITS OWN wait, not a shared one. The bolt comes back in half
                       a second and the earth-movers in four; one denominator would draw the
                       bolt's chip as full the instant it fired and empty the next frame. */
                    style={{
                      width: `${Math.max(0, Math.min(1, (castLeft[k] ?? 0) / CAST[k].wait)) * 100}%`,
                    }}
                  />
                </button>
              ))}
            </div>
          )}
          {/*
        ⚠️ REACH IS THE WHOLE FIGHT AND NOTHING SAID WHAT YOURS WAS. Measured rather than
        guessed: a scripted player that walks at the boss lands 70% of its swings and one that
        does not lands 33%, for identical timing and identical moves — spacing is worth more
        than twice everything else put together. And it was already known in the room, said
        plainly: "i would only ever play with the hitboxes turned on because thats currently
        required to win". The debug overlay was carrying a job the game should do itself.

        ⚠️ SO IT IS THE REAL SWIPE, NOT A RING. A ring at reach distance would promise cover
        behind you that a swing does not give — the area drawn here is strikeSwipe of the move
        F would actually throw given the keys you are holding right now, which is the same call
        the hit test makes. Change your aim and it turns; hold nothing and it points where you
        are facing.

        ⚠️ AND IT ONLY EXISTS WHEN THERE IS SOMETHING TO HIT. A permanent wedge under your feet
        while you are walking about a park with friends is furniture; it appears when a boss or
        the dummy is out, which is exactly when knowing your reach is the thing you need.
      */}
          {walking && myReach && (
            <SwipePatch
              swipe={myReach.swipe}
              at={onScreen(myReach.swipe.from, camAt)}
              aspect={FIELD_ASPECT}
              className={'park-reach' + (myReach.onTarget ? ' is-on' : '')}
            />
          )}
          {/*
            ⚠️ DRAWN IN WORLD UNITS LIKE EVERYTHING ELSE, so the pond stays where the pond is
            while the ground slides past it — the same onScreen every creature uses. Sized in
            screenfuls and corrected for the field's 16:10, or a round pond would be an oval.

            ⚠️ AND BEHIND EVERYBODY. z-index below the lowest creature: this is scenery, and a
            landmark that covered a boss would be a landmark somebody had to walk around twice.
          */}
          {walking && (
            <Scenery
              marks={shownMarks}
              /* ⚠️ THE PICTURE, NOT THE ENTRY IT CAME OUT OF. `walkable` is a fresh array on
                 every render of this room, so `walkingMap` is a fresh object — but the drawing
                 inside it comes from the maps store's cache and only changes when a map is
                 actually saved, which is what the bake below is keyed on. */
              ground={walkingMap?.ground ?? null}
              cam={camAt}
              w={size.w}
              h={size.h}
              raised={raised}
              /* ⚠️ the Map itself, which the loop writes in place — this element is drawn
                 every frame anyway, so there is no render to miss a change in */
              jolts={jolts.current}
              still={still}
            />
          )}
          {/**
            ⚠️ DOORS ARE DOM, NOT CANVAS, AND THEY ARE THE EXCEPTION THAT PROVES Scenery.
            Every stamped place went onto one canvas because a map can hold two thousand of
            them; a map holds at most EIGHT doors, and each one carries the NAME of where it
            goes — text, which canvas draws badly, cannot wrap, and cannot be read by anything
            but an eye. Eight elements is not the problem that two hundred and thirty was.

            ⚠️ AND UNLIKE A NO-WALK ZONE, A DOOR MUST BE VISIBLE. A zone is the rule and the
            scenery is the picture; a door IS the thing you are looking for.
          */}
          {walking &&
            doors.map((d, i) => {
              const p = onScreen(d.at, camAt)
              if (p.x < -0.5 || p.x > 1.5 || p.y < -0.5 || p.y > 1.5) return null
              const gone = !maps.some((m) => m.name === d.to)
              return (
                <span
                  key={i}
                  className={'park-door' + (gone ? ' is-gone' : '')}
                  style={{
                    left: `${p.x * 100}%`,
                    top: `${p.y * 100}%`,
                    /* the same width-to-height correction every round thing in the field makes */
                    width: `${d.wide * PARK.across * 100}%`,
                    height: `${d.wide * PARK.across * FIELD_ASPECT * 100}%`,
                  }}
                >
                  {/* the name it always carried, as a signpost that stays on the field — see
                      DoorSign */}
                  <DoorSign
                    to={d.to}
                    gone={gone}
                    at={p}
                    across={d.wide * PARK.across}
                    field={size}
                  />
                </span>
              )
            })}
          {walking &&
            shownMarks.map((m) => {
              /* ⚠️ only the ones with no picture — the rest are on the canvas above, see
                 Scenery. The built-in park's five come through here exactly as before. */
              if (m.art) return null
              const p = onScreen(m.at, camAt)
              if (p.x < -0.8 || p.x > 1.8 || p.y < -0.8 || p.y > 1.8) return null
              return (
                <span
                  key={m.name}
                  /* ⚠️ THE RAISED ONES SAY SO, or a place you can stand on looks exactly like
                     a place you cannot and the first anybody knows about the rocks is landing
                     on them. `--top` is how high in pet-heights, so the rim can grow with it
                     rather than every plateau looking the same height. */
                  className={'park-mark is-' + m.kind + (raised.has(m.name) ? ' is-raised' : '')}
                  aria-hidden
                  style={
                    {
                      left: `${p.x * 100}%`,
                      top: `${p.y * 100}%`,
                      width: `${((m.size * 2) / FIELD_ASPECT) * 100}%`,
                      height: `${m.size * 2 * 100}%`,
                      '--top': raised.get(m.name) ?? 0,
                    } as React.CSSProperties
                  }
                />
              )
            })}
          {walking && <GuardArc me={shownYou} cam={camAt} />}
          {walking && <HopShade at={shownYou} cam={camAt} height={shownYou.up} />}
          {/* ⚠️ the boss gets one too, and it is the difference between a leap and a slide.
              Its own scale, or a thing three times the size casts a creature's shadow. */}
          {walking && bossShown && (
            <HopShade at={bossShown} cam={camAt} height={bossShown.up} size={bossShown.scale} />
          )}
          {walking &&
            [...state.current.here.values()].map((o) => (
              <HopShade key={'shade-' + o.id} at={o.shown} cam={camAt} height={o.hop} />
            ))}
          {walking &&
            [
              /* ⚠️ IN THE SAME SORT AS EVERYBODY ELSE, so a wanderer that is nearer the camera
                 is drawn in front of you rather than always behind — they are in the park, not
                 painted on the back of it. */
              ...strolling.map((w, i) => ({
                key: 'stroll-' + i,
                name: w.pet.name,
                art: w.pet.art,
                at: w.at,
                facing: w.facing,
                moving: w.moving,
                mine: false,
                stroll: true,
                down: false,
                /* a wanderer keeps its feet on the grass */
                up: 0,
                pose: (w.moving ? 'run' : 'idle') as Stance,
                lunge: 0,
                /* a wanderer never swings, so this is only here to keep the list one shape */
                aim: { x: w.facing, y: 0 },
                show: undefined as number | undefined,
              })),
              ...others.map((o) => ({
                key: o.id,
                name: o.name,
                art: o.art,
                at: o.shown,
                facing: o.facing,
                moving: o.moving,
                mine: false,
                stroll: false,
                /* ⚠️ THEIRS IS DRAWN FROM WHAT THEY SENT AND DECIDES NOTHING. A peer's height
                   is a picture; what can hit YOU is worked out from YOUR height on this
                   machine, the same split every other thing a neighbour does already makes. */
                up: o.hop,
                /* ⚠️ theirs comes off the wire where mine comes off my own loop — see
                   Someone.down. It is a picture either way and decides nothing. */
                down: o.down,
                /* ⚠️ THE SAME LADDER YOURS GOES THROUGH, and it costs the wire nothing: a
                   peer already sends a slot, a height and whether they are down, and a slot
                   above six already means a cast because that is how their cast reaches your
                   boss. Reading three fields instead of two turned a neighbour who only ever
                   ran or flew into one you can watch wind up. See Someone. */
                pose: poseOf({
                  down: o.down,
                  swing: o.swing > 0,
                  aloft: o.hop > 0.02,
                  cast: !!o.cast,
                  moving: o.moving,
                }),
                /* their swing, animated from the slot they sent and the drawing they sent */
                lunge: lungeOf(
                  { swing: o.swing > 0 ? 1 : 0, move: 0, spent: false, stun: 0, hold: 0 },
                  [],
                ),
                /* ⚠️ a peer's aim is not on the wire, only their facing — so their lunge is
                   straight ahead, exactly as it was before any of this. It costs nothing: a
                   neighbour's swing shoves and cannot hurt you, so there is no reading to get
                   wrong. The boss, which CAN hurt you, does send its aim. */
                aim: { x: o.facing, y: 0 },
                show: (foeMoves.current.get(o.id) ?? [])[o.swing - 1]?.layer,
              })),
              {
                key: 'me',
                name: myName,
                art: mine.art,
                at: shownYou as Spot,
                facing: shownYou.facing,
                moving: shownYou.moving,
                mine: true,
                stroll: false,
                down: knocked,
                up: shownYou.up,
                pose: poseOfMine(shownYou, knocked, !!casting, sneaking),
                lunge: lungeOf(shownYou, myMoves),
                /**
                 * ⚠️ A DIVE LEANS DOWN, NOT AT THE CURSOR. lungePush shoves the drawing along
                 * its aim, and a dive's aim is wherever you were pointing — so the creature
                 * threw a sideways swing while plummeting, which is the ground animation
                 * played in the air. Reported as "i can attack in the air but it triggers the
                 * animation which appears to be a ground attack". The move IS downward; the
                 * pose should say the same thing the physics does.
                 */
                aim: shownYou.dive ? { x: 0, y: 1 } : shownYou.aim,
                /* ⚠️ `swing` counts DOWN, so how far in you are is the span less what is left —
                   posedAt wants the elapsed time, the same way strikeSwipe does two screens up */
                show: (() => {
                  const mv = myMoves[shownYou.move]
                  return shownYou.swing > 0 && mv
                    ? posedAt(mv, mv.span - shownYou.swing, myStages)
                    : undefined
                })(),
              },
            ]
              /* ⚠️ lower on the screen is nearer the camera, which in a top-down world is the
                 whole of depth — see depthOf */
              .sort((a, b) => depthOf(a.at) - depthOf(b.at))
              .map((one) => {
                const at = onScreen(one.at, camAt)
                /* ⚠️ anybody further than a screen away is simply not drawn. They are still there,
                   still moving, and still a dot on the map — but a creature at -240% is a DOM node
                   the browser lays out every frame to show nobody anything. */
                if (at.x < -0.2 || at.x > 1.2 || at.y < -0.2 || at.y > 1.2) return null
                return (
                  <span
                    key={one.key}
                    className={
                      'park-one' +
                      (one.mine ? ' is-me' : '') +
                      (one.stroll ? ' is-stroll' : '') +
                      (one.down ? ' is-down' : '') +
                      /* ⚠️ A DODGE YOU CANNOT SEE IS A DODGE YOU CANNOT LEARN TO TIME. The
                         0.26s of safety is the whole feature, so the creature has to look
                         untouchable for exactly as long as it is. */
                      /* ⚠️ BEFORE is-rolling, and the stylesheet keeps that order too: both say
                         "untouchable", a roll says it louder because you spent something for
                         it, and when both are true the louder one has to win. */
                      (one.mine && spared ? ' is-spared' : '') +
                      (one.mine && dodging ? ' is-rolling' : '') +
                      /* committed, and visibly so — the same reason the boss squashes to turn */
                      (one.mine && casting ? ' is-casting' : '')
                    }
                    style={{
                      left: `${at.x * 100}%`,
                      top: `${at.y * 100}%`,
                      zIndex: depthOf(one.at),
                      /* the swing moves the picture, never the creature — see the scrap's note */
                      transform: (() => {
                        const size = petSize(one.art)
                        const p = lungePush(one.lunge, one.aim, one.art, size)
                        /* ⚠️ THE PICTURE GOES UP AND THE POSITION DOES NOT, which is the whole
                           of the height axis. one.at is still where the creature stands, so its
                           depth, its hitboxes and its shadow all stay on the ground it left.
                           ⚠️ AND AGAINST THE DRAWN BODY, not petSize. The height is in
                           pet-heights and petSize is the box the drawing is fitted INTO, which
                           for these creatures is three and a half times taller than the ink —
                           so 0.62 of a creature came out at 106px over a body 49px tall. Same
                           trap lungePush hit from the other side; petBox is the answer both
                           times, because it is the only thing here that knows how big the
                           creature actually is. */
                        const lift = one.up * petBox(one.art, size).h
                        return `translate(calc(-50% + ${p.x.toFixed(1)}px), calc(-100% + ${(
                          footRoom(one.art) * 100
                        ).toFixed(1)}% + ${(p.y - lift).toFixed(1)}px))`
                      })(),
                    }}
                  >
                    <PetView
                      art={one.art}
                      size={petSize(one.art)}
                      facing={one.facing}
                      show={one.show}
                      /* ⚠️ a peer's pose is read from what their message already says: they
                         are moving or they are not, and they are off the ground or not. The
                         wire gains nothing — see Someone. */
                      stance={one.pose}
                      energy={
                        one.mine
                          ? walkEffort(shownYou, stillRef.current)
                          : one.moving
                            ? 1.2
                            : stillRef.current
                              ? 0
                              : 0.4
                      }
                      label={
                        one.stroll
                          ? `${one.name}, one of yours, having a wander`
                          : `${one.name}, in the park`
                      }
                    />
                    {/* ⚠️ ONLY ONCE SOMETHING HAS HIT YOU, and only a boss can. A bar over
                        everybody at all times is four bars on a field where three of the
                        creatures are out for a walk — this appears on the blow that makes it
                        mean something, and goes again when you get back up. */}
                    {/* ⚠️ OUT OF THE PICTURE'S OWN HEIGHT — see .park-tag. The creature is
                        stood on the floor by putting the bottom of this element there, so
                        anything in flow underneath the canvas lifts it off its own feet. */}
                    <span className="park-tag">
                      {one.mine && shownYou.hurt > 0 && (
                        <span
                          className="park-life is-mine"
                          aria-label={`${Math.max(0, Math.round((1 - shownYou.hurt / PLAYER_LIFE) * 100))}% left`}
                        >
                          <i
                            style={{
                              width: `${Math.max(0, Math.min(1, 1 - shownYou.hurt / PLAYER_LIFE)) * 100}%`,
                            }}
                          />
                        </span>
                      )}
                      <span className="park-name">
                        {one.down ? `${one.name} — down` : one.name}
                      </span>
                    </span>
                  </span>
                )
              })}
          {/**
           * The dummy, and the boxes.
           *
           * ⚠️ DRAWN LAST so they sit over everything — an overlay you have to look behind is
           * not an overlay. Both are positioned through the same onScreen the creatures are, so
           * a box lines up with the thing it belongs to at every camera position.
           */}
          {/**
           * ⚠️ UNDER EVERYTHING, because it is the ground lighting up rather than a thing in
           * the air — drawn before the creatures so they stand on it. The debug boxes go over
           * the top; this goes beneath, which is most of what tells them apart at a glance.
           */}
          {/**
           * ⚠️ THE GROUND AGAIN, on the same layer as the swing telegraph and for the same
           * reason — what is about to hurt you belongs underfoot, where it is in the world
           * rather than floating over it. A patch that is live is drawn hard; one still winding
           * up grows into place, which is the whole of how a cast is read.
           */}
          {walking &&
            myPatches.map((p, i) => {
              const at = onScreen(p.at, camAt)
              return (
                <span
                  key={'mine' + i}
                  className={
                    'park-patch is-mine' + (p.live ? ' is-live' : '') + (mySpell ? ' is-drawn' : '')
                  }
                  aria-hidden
                  style={{
                    left: `${at.x * 100}%`,
                    top: `${at.y * 100}%`,
                    width: `${((p.r * 2) / FIELD_ASPECT) * 100}%`,
                    height: `${p.r * 2 * 100}%`,
                    transform: `translate(-50%, -50%) scale(${(0.5 + p.ready * 0.5).toFixed(3)})`,
                    opacity: p.live ? 0.9 : 0.2 + p.ready * 0.5,
                    /* ⚠️ THE INK YOU DREW, WHERE THE CAST ALREADY IS. The circle, its size and
                       its timing are untouched — only the picture in it is yours. See bakeSpell. */
                    ...(mySpell ? { backgroundImage: `url(${mySpell})` } : null),
                  }}
                />
              )
            })}
          {walking &&
            patches.map((p, i) => {
              const at = onScreen(p.at, camAt)
              return (
                <span
                  key={i}
                  className={'park-patch' + (p.live ? ' is-live' : '')}
                  aria-hidden
                  style={{
                    left: `${at.x * 100}%`,
                    top: `${at.y * 100}%`,
                    width: `${((p.r * 2) / FIELD_ASPECT) * 100}%`,
                    height: `${p.r * 2 * 100}%`,
                    transform: `translate(-50%, -50%) scale(${(0.5 + p.ready * 0.5).toFixed(3)})`,
                    opacity: p.live ? 0.9 : 0.2 + p.ready * 0.5,
                  }}
                />
              )
            })}
          {walking && tell && (
            <SwipePatch
              swipe={tell.swipe}
              at={onScreen(tell.swipe.from, camAt)}
              aspect={FIELD_ASPECT}
              className="park-tell"
              style={{ opacity: 0.25 + tell.ready * 0.6 }}
            />
          )}
          {walking && dummyShown && (
            <span
              className={'park-dummy' + (dummyShown.lit > 0 ? ' is-hit' : '')}
              style={{
                left: `${onScreen(dummyShown, camAt).x * 100}%`,
                top: `${onScreen(dummyShown, camAt).y * 100}%`,
                zIndex: depthOf(dummyShown),
              }}
            >
              <span className="park-dummy-post" aria-hidden />
              <span className="park-name">
                {dummyShown.hits} hit{dummyShown.hits === 1 ? '' : 's'} ·{' '}
                {Math.round(dummyShown.hurt)}
              </span>
            </span>
          )}
          {/* ⚠️ the feet are ELLIPSES here because that is what inSwipe tests against — see
              footSpan. Drawing the box they used to be would be drawing a shape nothing uses. */}
          {walking &&
            debug &&
            feet.map((f) => {
              const at = onScreen(f.at, camAt)
              /* ⚠️ ASKED, NOT REPEATED. This drew the ellipse out of its own copy of footSpan's
                 arithmetic, so when that sum turned out to be holding two units the picture
                 agreed with the bug exactly — a debug view whose whole job is to show what the
                 hit test does, confirming it. One sum, asked along each axis. */
              const rx = footSpan(f.wide, f.scale, 1, 0)
              const ry = footSpan(f.wide, f.scale, 0, 1)
              return (
                <span
                  key={f.k}
                  className="park-box is-foot"
                  aria-hidden
                  style={{
                    left: `${at.x * 100}%`,
                    top: `${at.y * 100}%`,
                    width: `${((rx * 2) / FIELD_ASPECT) * 100}%`,
                    height: `${ry * 2 * 100}%`,
                    transform: 'translate(-50%, -50%)',
                    borderRadius: '50%',
                  }}
                />
              )
            })}
          {walking &&
            debug &&
            swings.map((w) => (
              <SwipePatch
                key={w.k}
                swipe={w.swipe}
                at={onScreen(w.swipe.from, camAt)}
                aspect={FIELD_ASPECT}
                className="park-box is-hit"
              />
            ))}
          {walking && bossShown && (
            <BossFigure
              name={bossShown.name}
              art={bossShown.art}
              at={bossShown}
              cam={camAt}
              facing={bossShown.facing}
              size={petSize(bossShown.art) * bossShown.scale}
              lunge={lungeOf(bossShown, bossKit?.moves ?? [])}
              /* ⚠️ THE ONE THAT MATTERS MOST. A boss's wind-up is the thing you are supposed to
                 read, and until now the only readable part of it was the engine's own rectangle
                 — see the telegraph note in strike.ts and the one on the `tell` kind. */
              show={(() => {
                const bm = (bossKit?.moves ?? [])[bossShown.move]
                return bossShown.swing > 0 && bm
                  ? posedAt(bm, bm.span - bossShown.swing, bossKit?.stages ?? NO_STAGES)
                  : undefined
              })()}
              turning={bossShown.turn > 0}
              aim={bossShown.aim}
              hp={bossShown.lifeMax > 0 ? bossShown.life / bossShown.lifeMax : 0}
              hit={bossShown.hold > 0}
              moving={bossShown.moving}
              up={bossShown.up}
              scale={bossShown.scale}
              /**
               * ⚠️ ITS OWN STATE, THROUGH THE LADDER EVERYBODY ELSE USES. Every question
               * here was already being answered somewhere in the loop; none of it reached the
               * drawing. The two wind-ups are the ones worth the trip — a charge and a leap
               * both open with a beat of standing perfectly still, which is the window you
               * are meant to read, and standing still in the idle pose is indistinguishable
               * from a boss that has not decided yet.
               */
              pose={poseOf({
                down: bossShown.life <= 0,
                swing: bossShown.swing > 0,
                /* mid-leap once it is past the crouch — the leap is flown off its own clock
                   rather than by stepAir, so `up` alone would miss the rise */
                aloft: !!bossShown.leap && bossShown.leap.t >= LEAP.warn,
                hurt: bossShown.stun > 0 || bossShown.hold > 0,
                cast: !!bossShown.cast,
                /* ⚠️ AND WHILE IT IS ONLY WONDERING, which is the pose alert was made for:
                   a boss walking to where it thought it saw something is telegraphing exactly
                   as much as one winding up a charge. See notice.ts. */
                warning:
                  wary(bossShown.watch) ||
                  (!!bossShown.charge && bossShown.charge.t < CHARGE.warn) ||
                  (!!bossShown.leap && bossShown.leap.t < LEAP.warn),
                moving: bossShown.moving,
              })}
            />
          )}
          {walking && theirBoss && (
            <BossFigure
              name={theirBoss.name}
              art={theirBoss.art}
              at={theirBoss.shown}
              cam={camAt}
              facing={theirBoss.facing}
              turning={theirBoss.turning}
              aim={theirBoss.aim}
              size={petSize(theirBoss.art) * (echoKit.current?.temper.scale ?? 2.6)}
              lunge={echoLunge(theirMove, theirBoss.swingFor)}
              show={
                theirMove
                  ? posedAt(
                      theirMove,
                      theirMove.span - theirBoss.swingFor,
                      echoKit.current?.stages ?? NO_STAGES,
                    )
                  : undefined
              }
              hp={theirBoss.hp}
              hit={false}
              /* it is walking if where it says it is has got ahead of where it is drawn */
              moving={
                Math.abs(theirBoss.at.x - theirBoss.shown.x) +
                  Math.abs(theirBoss.at.y - theirBoss.shown.y) >
                0.0006
              }
              /* ⚠️ LESS THAN THE HOST KNOWS, ON PURPOSE. A charge and a leap are not on the
                 wire — nothing new goes over it, which is cast.ts's rule and the reason none
                 of this needs a relay change. What does arrive is the slot and the health, so
                 a friend's boss swings, casts and goes down in pose; its wind-ups read as the
                 walk they already read as. */
              pose={poseOf({
                down: theirBoss.hp <= 0,
                swing: theirBoss.swingFor > 0 && !!theirMove,
                cast: !!theirBoss.cast,
                moving:
                  Math.abs(theirBoss.at.x - theirBoss.shown.x) +
                    Math.abs(theirBoss.at.y - theirBoss.shown.y) >
                  0.0006,
              })}
            />
          )}
          {!walking && (
            <div className="park-empty">
              {/* ⚠️ SAYS WHAT TO DO, because the reference below already says what the place
                  is. This used to open with "a field three screens across" and the fact list
                  now says that too — one statement each.

                  ⚠️ AND THE SECOND HALF DEPENDS ON WHICH PARK. "Everybody sees them" is the
                  point of the shared field and is simply false on a map you drew, which opens
                  no socket at all. Three sentences on this page carried that claim and a drawn
                  map made all three wrong at once — this one, the members-only line, and the
                  one the picker adds. Copy that explains a feature goes stale the moment the
                  feature grows a second mode. */}
              <p className="muted">
                {walkingMap
                  ? `Take a minion for a walk around ${walkingMap.name}.`
                  : 'Take a minion for a walk. Everybody in the park sees them.'}
              </p>
            </div>
          )}
          {/* ⚠️ INSIDE THE FIELD, NOT BESIDE IT. It pins to the top-right of whatever box it sits
              in, and the field is no longer always as wide as the stage — so out here it drifted
              off the corner of the world it is a map of, and did so in fullscreen already. */}
          {walking && (
            <MiniMap
              cam={camAt}
              me={shownYou}
              others={others.map((o) => ({ id: o.id, x: o.shown.x, y: o.shown.y }))}
              strolling={strolling}
              boss={bossShown ?? theirBoss?.shown ?? null}
              big={bigMap}
            />
          )}
          {/**
            ⚠️ THE MAP IS SMALL ON A PHONE, AND A PRESS MAKES IT BIG. At 132px it was a quarter of a
            phone's field, over the corner the boss walks in from; at 48 it is a thumbnail that
            says where the fight is and not much more. So it is a button there, and only there
            (the stylesheet shows this below 640px): one press for the whole map, one to put it
            away. Its own element, over the map, because the map itself is a picture and stays
            hidden from a screen reader, which has "You are at the pond" instead.

            ⚠️ AND THE PRESS STOPS HERE. The field under it casts on a mouse button, and aims at
            wherever the pointer last was; a press on the map is neither.
          */}
          {walking && (
            <button
              type="button"
              className="park-map-tap"
              aria-pressed={bigMap}
              aria-label={bigMap ? 'Make the map small' : 'Make the map bigger'}
              onPointerDown={(e) => {
                e.stopPropagation()
                point.current = null
              }}
              onClick={() => setBigMap((b) => !b)}
            />
          )}
        </div>
        {/*
          ⚠️ ON A PHONE YOU COULD WALK INTO THE PARK AND DO NOTHING ELSE. Four arrows and no way
          to swing, roll, guard, jump or throw anything — every one of the eleven controls added
          over the last month was a keyboard key, and "the park's existing line" was the excuse
          each time. It is the wrong line for a site whose whole audience is somebody's family
          opening it on a phone: they could watch a boss hit them and had no answer to it.

          ⚠️ FIVE, NOT ELEVEN. A phone cannot hold the keyboard's whole hand, so this is the set
          that makes the fight playable rather than complete: the quick swing you throw without
          thinking, the heavy you mean, and the three answers. The aimed swings are the deliberate
          omission — they need a direction held at the same time, which is a second thumb nobody
          has, and the neutral pair covers the fight. The casts get the belt instead, which was
          already on screen naming them.

          ⚠️ AND GUARD IS A HOLD, like its key. The others fire on the way down; this one is down
          for as long as your thumb is, which is the whole of what makes a parry a parry.
        */}
        {walking && (
          <div className="park-pad" ref={padEl}>
            <div className="park-pad-walk">
              {(['left', 'up', 'down', 'right'] as const).map((k) => (
                <button
                  key={k}
                  className="pet-play-key"
                  aria-label={`Walk ${k}`}
                  onPointerDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    held.current[k] = true
                    /* ⚠️ a thumb can strand a pad button too — same resolution, same reason */
                    if (k === 'left' || k === 'right') held.current.lastX = k
                    else held.current.lastY = k
                  }}
                  onPointerUp={() => (held.current[k] = false)}
                  onPointerCancel={() => (held.current[k] = false)}
                  onPointerLeave={() => (held.current[k] = false)}
                >
                  {k === 'left' ? '◀' : k === 'right' ? '▶' : k === 'up' ? '▲' : '▼'}
                </button>
              ))}
            </div>
            <div className="park-pad-do">
              {(
                [
                  ['quick', '✦', 'Quick swing', 'Swing'],
                  ['heavy', '✸', 'Heavy swing', 'Heavy'],
                  ['roll', '↻', 'Roll', 'Roll'],
                  ['guard', '🛡', 'Guard — hold it', 'Guard'],
                  ['jump', '⤒', 'Jump', 'Jump'],
                ] as const
              ).map(([k, glyph, label, word]) => (
                <button
                  key={k}
                  className={'pet-play-key is-' + k}
                  aria-label={label}
                  onPointerDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (k === 'quick') hitting.current.quick = true
                    else if (k === 'heavy') hitting.current.heavy = true
                    else if (k === 'roll') rolling.current = true
                    else if (k === 'guard') bracing.current = true
                    else hopping.current = true
                  }}
                  onPointerUp={() => {
                    if (k === 'quick') hitting.current.quick = false
                    else if (k === 'heavy') hitting.current.heavy = false
                    else if (k === 'roll') rolling.current = false
                    else if (k === 'guard') bracing.current = false
                    else hopping.current = false
                  }}
                  onPointerCancel={() => {
                    if (k === 'quick') hitting.current.quick = false
                    else if (k === 'heavy') hitting.current.heavy = false
                    else if (k === 'roll') rolling.current = false
                    else if (k === 'guard') bracing.current = false
                    else hopping.current = false
                  }}
                  onPointerLeave={() => {
                    if (k === 'quick') hitting.current.quick = false
                    else if (k === 'heavy') hitting.current.heavy = false
                    else if (k === 'roll') rolling.current = false
                    else if (k === 'guard') bracing.current = false
                    else hopping.current = false
                  }}
                >
                  {/* ⚠️ A WORD UNDER THE MARK, because five glyphs nobody has been taught are five
                      buttons to try in the middle of a fight. The label above is still the name. */}
                  <span aria-hidden>{glyph}</span>
                  <span className="park-key-word" aria-hidden>
                    {word}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/*
        ⚠️ A RECORD YOU CANNOT LOOK AT IS A RECORD THAT ONLY EXISTS WHEN YOU HAPPEN TO PICK
        THE SAME CREATURE AGAIN. The line before a fight tells you about THAT one; this is the
        "look what we have done" that is the actual reason to keep any of it, and on a site
        for somebody's family that is most of the point.

        ⚠️ AND IT IS NOT THERE UNTIL THERE IS SOMETHING IN IT, so a first visit is not a table
        of noughts explaining a feature nobody has used yet.
      */}
      {myWins.length > 0 && (
        <details className="park-won">
          <summary>
            Beaten: <strong>{myWins.length}</strong>{' '}
            {myWins.length === 1 ? 'creature' : 'creatures'}
          </summary>
          <ul>
            {[...myWins]
              .sort((a, b) => b.at - a.at)
              .map((w) => (
                <li key={w.name}>
                  <strong>{w.name}</strong>
                  <span>
                    {w.beaten === 1 ? 'once' : `${w.beaten} times`} · quickest {said(w.best)}
                    {w.fell === 0 ? ' without going down' : ''}
                  </span>
                </li>
              ))}
          </ul>
        </details>
      )}
      {/* ⚠️ role=alert, not status: this is the one line on the page that is about something
          happening RIGHT NOW, and it is gone in a second and a half. */}
      {walking && bossCasting && (
        <p className="park-warning" role="alert">
          {CAST[bossCasting].says}
        </p>
      )}

      {/* ⚠️ SAID BEFORE YOU GO IN AND WHILE YOU ARE IN, because it is the answer to two
          different questions — "what will happen if I pick this" and "why is nobody here".
          The second one is the whole reason this line exists: an empty park that looks exactly
          like a broken one is the failure the trouble line below was written for. */}
      {walkingMap && (
        <p className="muted park-trouble" role="status">
          {walking
            ? `You are walking ${walkingMap.name}, on your own — a map you drew is not sent to anybody else.`
            : `${walkingMap.name} is a map you drew, so you will walk it on your own. Pick the park to be with everybody.`}
        </p>
      )}
      {/* ⚠️ A PROBLEM IS SAID OUT LOUD. A room that silently fails to connect is a room that
          looks like an empty park, and somebody waits in it for a friend who cannot arrive. */}
      {state.current.trouble && (
        <p className="muted park-trouble" role="status">
          {state.current.trouble}
        </p>
      )}
      {/* ⚠️ THE REASON, NOT THE ESSAY. This ran to three sentences explaining why a picture
          cannot be filtered and that Snake is open to everybody. The fact is the reason. */}
      {!authed && !walking && (
        <p className="muted park-trouble" role="status">
          {/* ⚠️ THE REASON HAS TO STILL BE TRUE, and for a drawn map it stopped being. This
              line explains the gate by what happens in the shared park — your creature on
              everybody else's screen — and a map you drew opens no socket at all, so the page
              was saying "on your own" and "drawn on everybody's screen" one line apart. The
              gate itself is unchanged; only the sentence that was lying about it. */}
          {walkingMap
            ? 'Members only — the park needs an account, even on your own map. '
            : "Members only — in here your creature is drawn on everybody else's screen. "}
          <a href={signInFrom(asked)} onClick={(e) => followHere(signInFrom(asked), e)}>
            Sign in
          </a>
          .
        </p>
      )}
      {/* ⚠️ only where there is something to send — see tooBig, and the Walk button */}
      {tooBig && !walkingMap && !walking && (
        <p className="muted park-trouble" role="status">
          {mine?.name} has too many strokes to send to everybody in the park. Take a simpler one.
        </p>
      )}

      {/*
        ⚠️ WHAT IS HAPPENING SITS ABOVE THE FIELD AND WHAT YOU CAN DO SITS BELOW IT, which is
        the ordering this page kept losing. "You are at the ring" is a live line and had ended
        up underneath two hundred pixels of key reference, because every addition went at the
        bottom and nobody read the page top to bottom afterwards. Three groups now: what is
        happening now, above; what you have done, here; what the controls are, below.
      */}
      {/*
        ⚠️ A REFERENCE, NOT AN ESSAY, AND THAT IS A REPAIR RATHER THAN A PREFERENCE. This was
        one paragraph of 468 words describing fourteen keys, and it got that way honestly —
        every new control appended a sentence or two and nobody ever read the whole thing back.
        Four hundred and sixty-eight words of prose is not how anybody finds out what Q does,
        least of all the people this site is actually for.

        ⚠️ AND IT IS RENDERED FROM WHAT THE HANDLER TESTS. Walking and swinging were already
        tables; rolling, guarding, jumping and casting are PARK_KEYS now, so the letters on
        screen cannot drift from the letters that work. The descriptions still have to be
        written by hand — but a wrong description is a thing you notice, and a wrong key is not.
      */}
      <dl className="park-keys">
        <div>
          <dt>
            <kbd>WASD</kbd> <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd>
          </dt>
          <dd>Walk</dd>
        </div>
        <div>
          <dt>
            <kbd>F</kbd> <kbd>G</kbd>
          </dt>
          <dd>Swing — quick, and heavy</dd>
        </div>
        <div>
          <dt>
            <kbd>W</kbd>/<kbd>S</kbd> + <kbd>F</kbd>/<kbd>G</kbd>
          </dt>
          <dd>Aim it high or low — six moves in all</dd>
        </div>
        <div>
          <dt>
            <kbd>{keyName(PARK_KEYS.cast2)}</kbd> <kbd>{keyName(PARK_KEYS.cast)}</kbd> <kbd>1</kbd>{' '}
            <kbd>2</kbd> <kbd>3</kbd>
          </dt>
          <dd>
            The three big moves you chose, each with its own wait. Left-click or{' '}
            <kbd>{keyName(PARK_KEYS.cast)}</kbd> throws the first and{' '}
            <kbd>{keyName(PARK_KEYS.cast2)}</kbd> the second; the numbers reach all three. Pick
            which is which before you walk in. If one of them is a <strong>bolt</strong>, holding it
            winds it up and letting go throws it harder
          </dd>
        </div>
        <div>
          <dt>
            <kbd>{keyName(PARK_KEYS.roll)}</kbd>
          </dt>
          <dd>Roll — a quarter-second where nothing can touch you</dd>
        </div>
        <div>
          <dt>
            <kbd>{keyName(PARK_KEYS.sneak)}</kbd>
          </dt>
          {/* ⚠️ WHAT IT BUYS, NOT WHAT IT DOES. "Move slowly" is a description of the
              downside; the reason to press it is the other half of the sentence. */}
          <dd>Creep — slower, and much harder to notice. A boss looks where it last saw you</dd>
        </div>
        <div>
          <dt>
            Right-click <span className="muted">or</span> <kbd>{keyName(PARK_KEYS.guard)}</kbd>
          </dt>
          <dd>
            Guard, held — front only, and a quarter gets through. Time it to the blow to parry: no
            damage, attacker wide open.
          </dd>
        </div>
        <div>
          <dt>
            <kbd>{keyName(PARK_KEYS.jump)}</kbd>
          </dt>
          <dd>
            Jump — clears anything drawn low, never an overhead. Wings glide if you hold it. Swing
            in the air to dive.
          </dd>
        </div>
      </dl>
      {/*
        ⚠️ ONLY WHAT LOOKING CANNOT TELL YOU. This was a 140-word tour, then a shorter one that
        still described the map, the landmarks and the size of the field — all of which are on
        the screen already. Evan: "this website is me to my friends and family, i wouldn't
        explain all of that." So the test for a line here is whether somebody would still be
        wondering after walking around for a minute: who the see-through ones are (nobody else
        sees them, so they cannot ask), and whose boss it is and when it leaves. Everything else
        the park shows them.
      */}
      {strolling.length > 0 && (
        <p className="muted park-about">Faded minions are your own. Only you see them.</p>
      )}
      <p className="muted park-about">
        A boss is one of your minions, big — <em>everybody</em> can hit it, and it goes when you do.
        The dummy hits back and cannot hurt you.
      </p>
      {/* ⚠️ Only the part a mouse changes. The key table above already says what the six moves
          and the three casts are; repeating them for a second input would be the tour this
          room had cut out of it. */}
      <p className="muted park-about">
        With a mouse: it aims, left throws your first big move, right holds your guard up, middle
        swings heavy.
      </p>
      {/* ⚠️ A rule you cannot see: the trees are above a plain jump. That the ring and the
          rocks are raised at all is visible the moment you walk onto one, so it is not said. */}
      <p className="muted park-about">
        The ring and the rocks can be stood on. The far trees need wings.
      </p>
    </div>
  )
}
