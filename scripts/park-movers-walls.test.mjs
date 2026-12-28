import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Whether everything in the park that moves a creature WITHOUT walking it asks the walls.
 *
 * ⚠️ BECAUSE "A WALL STOPS YOU" IS A RULE ABOUT EVERY MOVER, AND ONLY THE WALK WAS EVER ASKED.
 * A roll (stepDodge) and a swing that carries its owner (driven) each shift a creature a little
 * every frame and know nothing about walls. What kept them out of a hedge used to be an accident:
 * the next frame's walk found the creature inside and pushed it back. slideAround stopped doing
 * that push so a creature whose map started it inside a painted zone could walk out (live
 * playtest on build 177d306, 22 Dec 2026), and from then on one roll at any wall went into it and
 * walked out of the far side. So the room hands both movers' answers to `carried` in solid.ts.
 *
 * ⚠️ THREE CALLS, AND TESTS CAN ONLY PRESS TWO OF THEM. ParkRoom.play.test.tsx rolls and lunges
 * YOU at a hedge with the keys. The third call is the boss's lunge, and nothing can make a boss
 * throw a chosen move at a chosen wall: it does not attack what it cannot see, and a wall between
 * you is what it cannot see through. So this asks the source instead, of all three, which is the
 * same question "count the write paths" asks of a table: is there a mover the rule skipped?
 *
 * It lives in scripts/ and is .mjs for the reason motion-sweep.test.mjs does: it reads a file with
 * node:fs, and src's tsconfig has no node types.
 */
const room = readFileSync(join('src', 'park', 'ParkRoom.tsx'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
)

/** the text leading up to every call of `name(` in the room */
const before = (name) =>
  [...room.matchAll(new RegExp(`(?<![\\w.])${name}\\(`, 'g'))].map((m) =>
    room.slice(Math.max(0, m.index - 120), m.index),
  )

describe('what moves a creature without walking it', () => {
  it('a swing that carries its owner goes to the walls, for you and for the boss', () => {
    const calls = before('driven')
    /* you and the boss: fewer than two means this read something other than the room */
    expect(calls.length).toBeGreaterThanOrEqual(2)
    /* each is the second thing handed to carried(…), after where the creature was */
    for (const lead of calls) expect(lead).toMatch(/(?<!\w)carried\(\s*[\w.]+\s*,\s*$/)
  })

  it('and so does a roll', () => {
    const named = [...room.matchAll(/const (\w+) = stepDodge\(/g)].map((m) => m[1])
    expect(named.length).toBeGreaterThanOrEqual(1)
    /* every roll in the room is one of those, so none is used without a name to follow */
    expect(before('stepDodge')).toHaveLength(named.length)
    for (const roll of named) {
      expect(room).toMatch(new RegExp(`(?<!\\w)carried\\(\\s*[\\w.]+\\s*,\\s*${roll}\\.s\\s*,`))
      /* and where the roll wanted you is never taken as where you are */
      expect(room).not.toMatch(new RegExp(`=\\s*${roll}\\.s\\b`))
    }
  })
})
