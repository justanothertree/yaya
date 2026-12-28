import { describe, expect, it } from 'vitest'
import { afterRun, scoreSaid } from './scoreSaid'
import type { BoardMode } from './leaderboard'

/**
 * What the game says over a run. ⚠️ "Score saved!" and a rank were shown for anything that was not
 * a claimed name, which put both over an HTTP 400 the board never held (src/game/leaderboard.ts).
 */
describe('scoreSaid', () => {
  const all = [
    { outcome: 'saved' },
    { outcome: 'declined' },
    { outcome: 'refused', why: 'null value in column "player_id"' },
    { outcome: 'refused', why: 'your account is suspended' },
    { outcome: 'local' },
  ] as const

  it('says saved, and shows a rank, for a save and nothing else', () => {
    for (const r of all) {
      const said = scoreSaid('gemini', r)
      const saved = r.outcome === 'saved'
      expect([r, said.text === 'Score saved!']).toEqual([r, saved])
      expect([r, said.rank]).toEqual([r, saved])
    }
  })

  it('names the reason a person can act on, and leaves the rest on screen longer', () => {
    expect(scoreSaid('gemini', all[3]).text).toBe('Score not saved — your account is paused.')
    expect(scoreSaid('gemini', all[2]).text).toBe('Score not saved — the board refused it.')
    /* null is every refusal submit_score chooses — a member's name, the hourly caps — so the
       member's-name reason is offered as an "if", never asserted */
    expect(scoreSaid('gemini', all[1]).text).toBe(
      'Score not saved. If "gemini" is a member\'s name, sign in as them to post under it.',
    )
    expect(scoreSaid('gemini', all[1]).text).not.toMatch(/belongs to/)
    expect(scoreSaid('gemini', all[4]).text).toContain('kept on this device')
    for (const r of all)
      expect([r, scoreSaid('x', r).ms]).toEqual([r, r.outcome === 'saved' ? 2000 : 5000])
  })
})

describe('afterRun', () => {
  const all = [
    { outcome: 'saved' },
    { outcome: 'declined' },
    { outcome: 'refused', why: 'null value in column "player_id"' },
    { outcome: 'local' },
  ] as const

  it('asks for a place only for a save, and only of the board the run was filed on', async () => {
    for (const r of all) {
      const asked: BoardMode[] = []
      const told = await afterRun('gemini', r, 'race', async (b) => {
        asked.push(b)
        return 28
      })
      if (r.outcome === 'saved') {
        expect(asked).toEqual(['race'])
        expect(told.placed).toEqual({ n: 28, board: 'race' })
      } else {
        expect([r, asked]).toEqual([r, []])
        expect([r, told.placed]).toEqual([r, null])
      }
      expect(told.text).toBe(scoreSaid('gemini', r).text)
    }
  })

  it('has no place when the board could not say', async () => {
    const told = await afterRun('gemini', { outcome: 'saved' }, 'survival', async () => null)
    expect(told).toEqual({ text: 'Score saved!', ms: 2000, placed: null })
  })
})
