import { rigOf, type Part, type PartKind } from './rig'
import type { Drawing } from '../draw/strokes'

/**
 * How many parts a creature is allowed, and how it earns more.
 *
 * ⚠️ THIS IS THE ANSWER TO A TENSION EVAN NAMED RATHER THAN A FEATURE ANYBODY ASKED FOR
 * DIRECTLY: "on one hand i want a balanced fighting system with uniformity but on the other
 * hand i want unique minions having unique but equal in strategy parts". A budget is what
 * makes asymmetry fair. Parts stay un-normalised — a wing does what a wing does and a horn
 * does what a horn does, and nobody has to pretend they are worth the same — because what is
 * equal between two creatures is how MANY they get, not what each one is worth.
 *
 * ⚠️ AND WITHOUT ONE, PARTS ONLY EVER STACK. traitsOf caps legs at four and wings at two, but
 * nothing stops a drawing having every part at once and every trait at once, which is the
 * strictly-better creature the tension was worried about. A budget turns that from an exploit
 * into a choice.
 */

/**
 * ⚠️ FOUR, BECAUSE THAT IS WHAT IS ALREADY DRAWN. The creatures on this machine use 0, 1, 3,
 * 4 and 4 named parts — so four is the smallest base that makes every existing creature legal
 * on the day this ships. A budget that retroactively made somebody's minion illegal would be
 * a rule applied to people who could not have known it, which is not a rule, it is a loss.
 */
export const PART_BASE = 4

/**
 * ⚠️ IT GETS HARDER, WHICH IS THE WHOLE SHAPE OF IT. One win buys nothing — a slot has to be
 * worth having — and then they come at 3, 8, 15, 24, 35: the gaps grow so that a veteran
 * creature is meaningfully further along than a new one without ever running away with it.
 * Five is the ceiling, so the widest a creature can get is nine parts against a newcomer's
 * four, and "more parts" never becomes the only thing that decides a fight.
 */
export const SLOT_AT = [3, 8, 15, 24, 35]

/** How many extra parts this many wins has earned. */
export const slotsFor = (wins: number): number => SLOT_AT.filter((n) => wins >= n).length

/** How many wins until the next one, or null once they are all earned. */
export const nextSlotAt = (wins: number): number | null => SLOT_AT.find((n) => wins < n) ?? null

/**
 * How many parts a drawing actually spends.
 *
 * ⚠️ THE BODY IS FREE. Every creature has one and nothing is a choice you can make about it —
 * partOf returns 'body' for anything unnamed, so charging for it would charge a one-layer
 * drawing for existing. What costs is what you NAMED, which is exactly the set of things that
 * do something.
 */
export const partsUsed = (art: Drawing): number =>
  rigOf(art).filter((p) => p.kind !== 'body').length

/** What a creature may spend, given how often it has won. */
export const partsAllowed = (wins: number): number => PART_BASE + slotsFor(wins)

/**
 * The parts that actually do something, given what a creature has earned.
 *
 * ⚠️ OVER-BUDGET PARTS DO NOT DISAPPEAR, THEY FALL ASLEEP. Evan, asked whether the maker
 * should refuse: "not count until earned". So a layer beyond the budget is demoted to `body`
 * — which is what an UNNAMED layer already is, so it still draws, still breathes with the
 * rest of the creature, and simply grants nothing. Nobody is ever stopped from drawing, and
 * nothing anybody has drawn is ever deleted or refused; the wing is there, it is just not
 * doing anything yet.
 *
 * ⚠️ AND IT IS LAYER ORDER, WHICH IS A THING YOU CAN SEE AND CHANGE. The first parts you named
 * are the ones that count, so which of them is asleep is decided by the layer stack in the
 * paint room rather than by a rule nobody can inspect — and reordering layers is already a
 * button. The alternative, picking by ink or by whichever is "best", would be the game making
 * a choice on your behalf and not telling you where.
 *
 * ⚠️ AND A BUDGET OF -1 MEANS "NO BUDGET", not "nothing counts". Everywhere that only wants to
 * DRAW a creature — the paint room's canvas and its moving preview, the pets room's picture —
 * has no business asking how many fights it has won, and a default that quietly disabled parts
 * in those places would be the worst kind of bug: correct-looking code with a creature that
 * breathes wrong.
 *
 * ⚠️ BUT A ROOM THAT SAYS WHAT A CREATURE CAN DO IN THE PARK HAS TO ASK. The paint room's fight
 * readouts — the ✓ row, the six moves, a hit's reach, a tell's wind-up, Walk it around — passed
 * nothing for a long time, because this note said the paint room never should, and so they
 * promised a hit the park would not give: a new minion drawn as wing, head, leg, tail, tell, hit
 * showed `✓ hit` in Paint and had no hit in the park. Drawing is unbudgeted; predicting is not.
 */
export function inPlay(parts: Part[], allowed = -1): Part[] {
  if (allowed < 0) return parts
  let spent = 0
  return parts.map((p) => {
    if (p.kind === 'body') return p
    spent += 1
    return spent <= allowed ? p : { ...p, kind: 'body' as const }
  })
}

/**
 * Whether the park turns this kind of part off when it is past the allowance.
 *
 * ⚠️ EVERY KIND BUT A SPELL. inPlay charges a spell a slot like any named part, and the park's
 * moves and traits are built from inPlay — so a spell early in the layers can put a later hit to
 * sleep, and a spell past the allowance has its ink measured as body for the swings' reach. But
 * the park never budgets the CAST: shapeOf reads every spell layer through castShapeOf, and
 * bakeSpell paints the patch from every layer castLayers names, so a spell past the allowance
 * still sets the reach, spread, bend and beats of every cast and is still drawn on it. A room
 * that predicts the park says that, not what inPlay's list says.
 */
export const sleepsInPark = (k: PartKind): boolean => k !== 'spell'

/** What a part is called on screen: the word somebody typed, or its kind when they typed none. */
export const wordOf = (p: Part): string =>
  p.name === 'unnamed' ? p.kind : p.name.toLowerCase().slice(0, 18)

/**
 * Where a creature stands against its budget — everything the sentences below read.
 *
 * ⚠️ ONE ANSWER FOR TWO ROOMS. The minions room built its sentence inline, and the paint room —
 * the one place you can still change which parts count, by reordering layers — said nothing at
 * all. Two rooms each doing the sum is how they come to disagree, which is the bug this replaces.
 */
export type Budget = {
  /** the parts it has named — see partsUsed */
  named: number
  /** what it may use — see partsAllowed */
  allowed: number
  /** the wins it was read at */
  wins: number
  /** slots won by fighting */
  earned: number
  /**
   * the named parts past the allowance, in the order inPlay puts them to sleep — a spell among
   * them included, which the park still casts with: see sleeping
   */
  asleep: Part[]
  /** wins until the next slot, or null once every one is earned */
  toNext: number | null
}

export function budgetFrom(parts: Part[], wins: number): Budget {
  const allowed = partsAllowed(wins)
  const live = inPlay(parts, allowed)
  const next = nextSlotAt(wins)
  return {
    named: parts.filter((p) => p.kind !== 'body').length,
    allowed,
    wins,
    earned: slotsFor(wins),
    asleep: parts.filter((p, i) => live[i].kind !== p.kind),
    toNext: next === null ? null : next - wins,
  }
}

export const budgetOf = (art: Drawing, wins: number): Budget => budgetFrom(rigOf(art), wins)

/** the parts past the allowance that the park actually turns off — see sleepsInPark */
export const sleeping = (b: Budget): Part[] => b.asleep.filter((p) => sleepsInPark(p.kind))

const moreWins = (n: number) => `${n} more win${n === 1 ? '' : 's'}`

/**
 * The minions room's line: what a creature uses, what it has earned, and what is left.
 *
 * ⚠️ IT OFFERS RATHER THAN SUGGESTS — "i dont want to suggest parts but i want to offer them".
 * It says how much room there is; it never names a part you should draw.
 */
export function budgetLine(b: Budget): string {
  /* ⚠️ AWAKE, NOT NAMED. A budget is a cap rather than a bill, so a creature drawn with more
     parts than it has slots is over the line rather than in debt — and the old sum said "9 of 4
     parts", which is not a sentence. */
  const awake = Math.min(b.named, b.allowed)
  const room = b.allowed - b.named
  const head =
    `${awake} of ${b.allowed} parts` +
    (b.earned > 0 ? ` — ${b.earned} slot${b.earned === 1 ? '' : 's'} earned fighting` : '') +
    '. '
  const n = b.asleep.length
  return (
    head +
    (n > 0
      ? b.toNext !== null
        ? `${n} asleep. ${moreWins(b.toNext)} wakes one.`
        : `${n} asleep, and nothing left to earn.`
      : room > 0
        ? `Room for ${room} more.`
        : b.toNext !== null
          ? `Full. ${moreWins(b.toNext)} makes room.`
          : 'Full, and nothing left to earn.')
  )
}

/** "a", "a and b", "a, b and c" */
const listed = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`

/**
 * The paint room's line, and only when something is asleep: which parts, and what wakes one.
 *
 * ⚠️ SAID WHILE YOU DRAW, because that is when it can still be acted on. Paint lets a creature
 * have as many parts as it has layers, and that is the owner's rule and stays — "not count until
 * earned", never refused — but nothing in the room said a new minion uses four, so the fifth and
 * sixth were drawn, seen ticked, and found asleep in the minions room afterwards.
 *
 * ⚠️ "THE FIRST", because it is layer order and layer order is a button: the line is the only
 * place that says reordering layers is how somebody chooses which parts sleep.
 *
 * ⚠️ A REPEATED WORD IS COUNTED, NOT REPEATED. Two asleep legs read "leg ×2", the shape the
 * minions room's own list uses.
 *
 * ⚠️ AND A SPELL IS NEVER LISTED, because the park casts with it wherever it sits — see
 * sleepsInPark. It still takes its slot, so a spell past the allowance is why "and every spell"
 * is said, and a spell ahead of a sleeping part is why the wins are counted to THAT part rather
 * than to the next slot: the next slot would wake the spell, which was casting already.
 */
export function asleepLine(b: Budget): string | null {
  const off = sleeping(b)
  const n = off.length
  if (!n) return null
  const counts = new Map<string, number>()
  for (const p of off) counts.set(wordOf(p), (counts.get(wordOf(p)) ?? 0) + 1)
  const words = [...counts].map(([w, k]) => (k > 1 ? `${w} ×${k}` : w))
  const spells = b.asleep.some((p) => !sleepsInPark(p.kind))
  const head = `The park uses the first ${b.allowed} parts${spells ? ' and every spell' : ''} — ${listed(words)} ${n === 1 ? 'sleeps' : 'sleep'}.`
  /* the k-th part past the allowance needs k more slots, so the first one listed wakes with this */
  const at = SLOT_AT[b.earned + b.asleep.indexOf(off[0])]
  return at !== undefined
    ? `${head} ${moreWins(at - b.wins)} wakes one.`
    : b.toNext === null
      ? `${head} Nothing left to earn.`
      : `${head} No number of wins wakes one.`
}

/** a kind of part a creature may have: not drawn, drawn and awake, or drawn and asleep */
export type Woke = 'awake' | 'asleep' | 'none'

/**
 * The paint room's fight row — tell, hit, after, spell — as the park will see them.
 *
 * ⚠️ THREE STATES, NOT TWO, AND THE THIRD IS THE BUG. The row asked only whether a kind was
 * drawn, so an asleep hit was `✓ hit`. Dropping it from the row would be the other way to be
 * wrong: "○ hit" tells somebody to draw one, and they already have. Asleep is its own answer.
 *
 * ⚠️ AWAKE IF ANY OF IT IS. Two hit layers with one past the allowance still swing.
 *
 * ⚠️ AND A SPELL IS AWAKE WHENEVER IT IS DRAWN, because the park casts with every spell layer
 * whatever the allowance — see sleepsInPark. Calling it asleep was this row's first version, and
 * it was wrong in the other direction: a part that works, reported as off.
 */
export function fightRow(parts: Part[], allowed: number): Array<{ word: PartKind; state: Woke }> {
  const drawn = new Set(parts.map((p) => p.kind))
  const live = new Set(inPlay(parts, allowed).map((p) => p.kind))
  return (['tell', 'hit', 'after', 'spell'] as const).map((k) => ({
    word: k,
    state: !drawn.has(k) ? 'none' : live.has(k) || !sleepsInPark(k) ? 'awake' : 'asleep',
  }))
}
