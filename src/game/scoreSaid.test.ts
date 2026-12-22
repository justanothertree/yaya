import { describe, expect, it } from 'vitest'
import { scoreSaid } from './scoreSaid'

/**
 * What the game says over a run. ⚠️ "Score saved!" and a rank were shown for anything that was not
 * a claimed name, which put both over an HTTP 400 the board never held (src/game/leaderboard.ts).
 */
describe('scoreSaid', () => {
  const all = [
    { outcome: 'saved' },
    { outcome: 'claimed' },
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
      expect([r, /saved!/i.test(said.text) && !saved]).toEqual([r, false])
    }
  })

  it('names the reason a person can act on, and leaves the rest on screen longer', () => {
    expect(scoreSaid('gemini', all[3]).text).toBe('Score not saved — your account is paused.')
    expect(scoreSaid('gemini', all[2]).text).toBe('Score not saved — the board refused it.')
    expect(scoreSaid('gemini', all[1]).text).toContain('"gemini" belongs to a member')
    expect(scoreSaid('gemini', all[4]).text).toContain('kept on this device')
    for (const r of all)
      expect([r, scoreSaid('x', r).ms]).toEqual([r, r.outcome === 'saved' ? 2000 : 5000])
  })
})
