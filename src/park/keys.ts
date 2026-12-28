import type { Way } from './walk'

/**
 * The park's keyboard: which key is which thing, and when a key that has been let go may
 * actually be let go.
 *
 * ⚠️ MOVED OUT OF ParkRoom.tsx, AS docs/2026-12-10-parkroom-split-plan.md PLANNED, and for the
 * reason that plan gives for every move: a rule written where nothing can call it is a rule
 * nobody checks. The tables were already pure. What they could not be, inside a component that
 * opens a socket, was asked a question: "what does this key mean here" was an if-chain in an
 * effect, and "may this key be let go yet" did not exist at all.
 *
 * ⚠️ PURE, AND IT IMPORTS ONE TYPE. Nothing here knows about React, the frame loop or the DOM.
 * A key event is handed in as the two strings that matter, so the whole of it is checked with
 * no browser. The wiring stays in ParkRoom.
 */

/**
 * The keys that are not already in a table, in one place.
 *
 * ⚠️ BECAUSE THE HANDLER AND THE HELP BOTH HAVE TO NAME THEM. Walking and swinging were
 * already tables and so could never disagree with a list; rolling, guarding, jumping and
 * casting were four string literals in the key handler and four more in a paragraph of prose,
 * which is exactly the hand-maintained list this repository has learned not to keep. Now the
 * reference below the park is rendered FROM the thing the handler tests.
 */
/**
 * ⚠️ C FOR CREEPING, because it is the one key near the walking hand that nothing else
 * here wants — WASD walks, F and G swing, V guards, Shift rolls, Space jumps and E Q 1 2 3 cast.
 */
/**
 * ⚠️ Q AND E ARE BOTH ABILITIES NOW, and the guard moved off Q to make room. Asked for
 * exactly that way — block stayed where it was liked, on the right mouse button, and the two
 * keys under the fingers that were already on WASD became the two things you throw. It is the
 * arrangement every game with abilities on a keyboard has settled on, and the reason is the
 * same one: those are the keys your hand is already touching.
 *
 * ⚠️ E STILL THROWS THE FIRST, which is the promise the old note made and this keeps.
 * Q takes the second, and 1 2 3 go on meaning what they meant — nothing anybody learned has
 * stopped working, and the number row is still the full list.
 *
 * ⚠️ AND THE GUARD KEEPS A KEY, on V. Right-click is the one to reach for and the one
 * the legend leads with, but taking the only keyboard guard away would leave a trackpad with
 * no block at all — a control that exists on one input device and not the other.
 */
export const PARK_KEYS = {
  roll: 'shift',
  guard: 'v',
  jump: ' ',
  cast: 'e',
  cast2: 'q',
  sneak: 'c',
} as const

/**
 * What a key is called on screen.
 *
 * ⚠️ THE TABLE HOLDS WHAT e.key.toLowerCase() PRODUCES, so 'shift' comes out of it in lower
 * case and went on screen that way — the cost of deriving the reference from the thing the
 * handler tests is that the thing the handler tests is not spelt for reading. A space has to
 * be named outright for the same reason.
 */
export const keyName = (k: string): string =>
  k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)

/**
 * ⚠️ THE SAME BUTTONS AS A SCRAP, on purpose. Somebody who has learned that F is quick and G is
 * heavy in the ring should not have to learn a second pair for the park — and the moves behind
 * them are the same six read from the same drawing, so a different key would be a different name
 * for exactly the same thing.
 */
export const HITS: Record<string, 'quick' | 'heavy'> = {
  f: 'quick',
  F: 'quick',
  g: 'heavy',
  G: 'heavy',
}

export const KEYS: Record<string, Way> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  a: 'left',
  A: 'left',
  d: 'right',
  D: 'right',
  w: 'up',
  W: 'up',
  s: 'down',
  S: 'down',
}

/**
 * Something that is down for exactly as long as its key is.
 *
 * ⚠️ THESE ARE THE ONES THE FRAME LOOP READS AS A LEVEL. Walking, the two swings, the jump, the
 * roll, the guard and the creep are each a "is it down right now" asked once a frame. The loop
 * turns the jump and the roll into a press by taking the rising edge itself, but what it is
 * handed is still a level.
 */
export type Hold = Way | 'quick' | 'heavy' | 'jump' | 'roll' | 'guard' | 'sneak'

/**
 * What a key means in the park: something held, or one of the three big moves.
 *
 * ⚠️ THE CASTS ARE KEPT APART because they already had their own answer to a short press.
 * wantCast in ParkRoom holds a release back until the loop has seen the press, and a bolt is
 * thrown ON the release, so a cast is a slot number and not a level.
 */
export type KeyMeans = { hold: Hold } | { cast: 1 | 2 | 3 }

/** What the key's own name means, in the order the handler has always asked. */
function named(key: string): KeyMeans | null {
  const low = key.toLowerCase()
  if (low === PARK_KEYS.sneak) return { hold: 'sneak' }
  if (low === PARK_KEYS.roll) return { hold: 'roll' }
  /* ⚠️ 'Spacebar' is what old Edge and old Firefox called it */
  if (low === PARK_KEYS.jump || key === 'Spacebar') return { hold: 'jump' }
  if (low === PARK_KEYS.guard) return { hold: 'guard' }
  /**
   * ⚠️ 1, 2 AND 3 PICK ONE, AND E IS STILL THE FIRST. The number row is where everybody
   * already looks for a list of abilities, and keeping E means nothing anybody learned
   * yesterday stopped working — it throws slot one, which is the one the drawing is best
   * suited to and the one E always threw.
   */
  if (low === PARK_KEYS.cast) return { cast: 1 }
  if (low === PARK_KEYS.cast2) return { cast: 2 }
  if (key === '1') return { cast: 1 }
  if (key === '2') return { cast: 2 }
  if (key === '3') return { cast: 3 }
  /* ⚠️ own keys only: a table is an object, and 'constructor' is on every object */
  if (Object.hasOwn(HITS, key)) return { hold: HITS[key] }
  if (Object.hasOwn(KEYS, key)) return { hold: KEYS[key] }
  return null
}

/**
 * The same controls by WHERE the key is, for a keyboard whose letters are somewhere else.
 *
 * ⚠️ `code` IS THE PHYSICAL KEY AND `key` IS WHAT IT TYPES. Every table above is matched on
 * what the key types, so a layout that types something else on those keys had no way to walk:
 * the key under the middle finger types `z` on a French keyboard and a Cyrillic letter on a
 * Russian one, and neither is in KEYS. A tool that drives the page can also report a key by a
 * name of its own. These are the positions the legend under the park describes.
 */
const CODES: Record<string, KeyMeans> = {
  Space: { hold: 'jump' },
  KeyW: { hold: 'up' },
  KeyA: { hold: 'left' },
  KeyS: { hold: 'down' },
  KeyD: { hold: 'right' },
  ArrowUp: { hold: 'up' },
  ArrowLeft: { hold: 'left' },
  ArrowDown: { hold: 'down' },
  ArrowRight: { hold: 'right' },
  KeyF: { hold: 'quick' },
  KeyG: { hold: 'heavy' },
  KeyE: { cast: 1 },
  KeyQ: { cast: 2 },
  KeyC: { hold: 'sneak' },
  KeyV: { hold: 'guard' },
  ShiftLeft: { hold: 'roll' },
  ShiftRight: { hold: 'roll' },
  Digit1: { cast: 1 },
  Digit2: { cast: 2 },
  Digit3: { cast: 3 },
}

/**
 * What a key event means for the park, or null when it is not one of the park's.
 *
 * ⚠️ THE NAME FIRST, AND THE POSITION ONLY WHEN THE NAME MEANS NOTHING. Every key that walked,
 * swung or cast before this function existed gets exactly the answer it got then, because the
 * name is asked first and in the handler's old order. The position is a fallback and never an
 * override: a keyboard that types `a` on the key beside Tab goes on walking left with it, as it
 * always has, and gains the key that types `z` for walking up.
 *
 * ⚠️ ONE ANSWER CHANGED, ON PURPOSE. The handler used to find a slot with
 * `'123'.indexOf(e.key) + 1`, and every string starts with the empty string, so a key event
 * with no name at all threw slot one. No keyboard sends that. A script that builds an event
 * and forgets the name does, and so does a browser's autofill. A key with no name now means
 * whatever its position means, which is nothing if it has no position either.
 */
export function parkKey(e: { key?: string | null; code?: string | null }): KeyMeans | null {
  const key = typeof e.key === 'string' ? e.key : ''
  const code = typeof e.code === 'string' ? e.code : ''
  return named(key) ?? (Object.hasOwn(CODES, code) ? CODES[code] : null)
}

/**
 * The least a walking key stays down, in milliseconds.
 *
 * ⚠️ ONE FRAME IS ENOUGH TO BE SEEN AND NOT ENOUGH TO BE NOTICED. A creature has weight, so a
 * single frame of a direction is a fraction of a pixel. About a tenth of a second is the
 * shortest press that reads as a step. Only walking has this: a swing, a jump and a roll each
 * finish by themselves once they have started, and a guard or a creep held longer than it was
 * asked for is a control doing something nobody asked.
 */
export const TAP_MS = 90

const WALKS: ReadonlySet<Hold> = new Set<Hold>(['left', 'right', 'up', 'down'])

/** When a key went down: the clock, and how many frames the loop had run. */
export type Press = { at: number; frame: number }

/**
 * A key has come up. May it be let go now, or when?
 *
 * ⚠️ EVERY ONE OF THESE IS READ ONCE A FRAME, SO A PRESS SHORTER THAN A FRAME WAS NEVER READ.
 * Down and up between two frames left the level exactly as it found it, and the walk, the jump,
 * the roll, the guard, the creep and both swings did nothing at all. Measured in the park on a
 * drawn map (live playtest on build 177d306, 22 Dec 2026): holding D for 600ms moved the world
 * 9%, and a press with its keyup a millisecond later moved nothing. Only the casts survived,
 * because wantCast already held their release back. A person's press is longer than a frame
 * nearly always, and "nearly always" is a key that sometimes ignores you.
 *
 * So the release waits for two things, and the loop is what gives it:
 *   - a frame has read the key since it went down, and
 *   - if it is a walking key, TAP_MS has passed since it went down.
 *
 * ⚠️ NULL MEANS NOW, AND THAT IS THE ANSWER FOR EVERY KEY ANYBODY HOLDS. A key held for longer
 * than a frame, and a walking key held for longer than TAP_MS, is let go on the keyup exactly
 * as it always was. Nothing is added to a real hold.
 *
 * ⚠️ OTHERWISE IT IS A TIME, NOT A TIMER. The answer is the clock reading after which the loop
 * may let go, and the loop does it at the END of a frame, after it has read the keys. A timer
 * cannot promise a frame ran first: a frame that takes 110ms because a creature was being
 * baked would let a 90ms timer fire before anything had read the press.
 *
 * @param press when it went down, or undefined if this handler never saw it go down
 * @param now the same clock `press.at` was read from
 * @param frame how many frames the loop has run by now
 * @returns null to let go now, or the time after which the next frame may
 */
export function letGoAt(
  hold: Hold,
  press: Press | undefined,
  now: number,
  frame: number,
): number | null {
  /* a keyup with no keydown behind it has nothing to protect: it went down before the park
     was listening, and holding THAT back could strand a key that is no longer down */
  if (!press) return null
  const until = press.at + (WALKS.has(hold) ? TAP_MS : 0)
  return frame > press.frame && now >= until ? null : until
}

/**
 * What the keyboard is in the middle of: which keys went down and when, which have come up
 * and are waiting to be let go, and how many frames have read them.
 *
 * ⚠️ A PLAIN RECORD THE CALLER OWNS, AND THE THREE FUNCTIONS BELOW WRITE TO IT. ParkRoom keeps
 * one in a ref. They are kept here, and not written out in the key handler and the frame loop,
 * for one reason: "a key pressed again must not be let go by the release it had coming" is two
 * lines in two different effects, and the only way to check a thing like that inside the
 * component is to play the park.
 */
export type Taps = {
  frame: number
  down: Partial<Record<Hold, Press>>
  owed: Partial<Record<Hold, number>>
}

export const noTaps = (): Taps => ({ frame: 0, down: {}, owed: {} })

/**
 * A key went down.
 *
 * ⚠️ PRESSING AGAIN TAKES BACK A RELEASE THAT WAS WAITING. Tap, tap: the first tap's release is
 * still owed when the second press lands, and letting it go through would drop a key that is
 * physically down. It never sends a second keydown, so that is a dead key until it is pressed
 * a third time, which is the symptom the long note on `drop` in ParkRoom is about.
 *
 * ⚠️ AND A KEY THAT IS REPEATING IS NOT A NEW PRESS. Holding a key sends keydown again and
 * again. Stamping each one would make every hold look as if it had just begun, and then every
 * release of a walking key would be held back by TAP_MS.
 *
 * @param repeat the event's own `repeat`: true for the keydowns a held key keeps sending
 */
export function keyWentDown(t: Taps, hold: Hold, now: number, repeat = false): void {
  if (!repeat || !t.down[hold] || t.owed[hold] !== undefined)
    t.down[hold] = { at: now, frame: t.frame }
  delete t.owed[hold]
}

/**
 * A key came up. True means let go of it now; false means the next frame that may will.
 *
 * See letGoAt, which decides. This only remembers the answer.
 */
export function keyCameUp(t: Taps, hold: Hold, now: number): boolean {
  const until = letGoAt(hold, t.down[hold], now, t.frame)
  if (until === null) {
    delete t.down[hold]
    delete t.owed[hold]
    return true
  }
  t.owed[hold] = until
  return false
}

/**
 * A frame has just read the keys. Which of the releases that were waiting may go now?
 *
 * ⚠️ CALLED AFTER THE LAST READ IN THE FRAME AND NEVER BEFORE IT. That order is the whole of
 * "a frame has seen it": a release applied before the read is the bug this exists to fix.
 */
export function frameRead(t: Taps, now: number): Hold[] {
  t.frame += 1
  const go: Hold[] = []
  for (const hold of Object.keys(t.owed) as Hold[]) {
    const until = t.owed[hold]
    if (until === undefined || now < until) continue
    delete t.owed[hold]
    delete t.down[hold]
    go.push(hold)
  }
  return go
}

/**
 * Every release still waiting, all at once: for when nothing will read another frame.
 *
 * ⚠️ THESE ARE KEYS THAT HAVE ALREADY COME UP. Walking out of the park stops the loop, so a
 * release left waiting would never be given, and the key would still be down when you walked
 * back in. This lets go of what was let go and nothing else: a key that is still held is not
 * in `owed` and is not touched.
 */
export function owedNow(t: Taps): Hold[] {
  const go = Object.keys(t.owed) as Hold[]
  for (const hold of go) {
    delete t.owed[hold]
    delete t.down[hold]
  }
  return go
}
