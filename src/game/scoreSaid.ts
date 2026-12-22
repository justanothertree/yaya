import type { SubmitResult } from './leaderboard'

/**
 * What the game says about a run it tried to post, and whether it may show a rank for it.
 *
 * ⚠️ "SCORE SAVED!" ONLY FOR A SAVE, AND A RANK ONLY FOR A SAVE. The rank is
 * `fetchRankForScore`, which answers where a score WOULD place: true of a run the board holds,
 * and an invented position for one it refused. Both used to be shown for anything that was not
 * `claimed`, which put "Score saved!" and "Your rank: 28" over an HTTP 400.
 */
export function scoreSaid(
  name: string,
  r: SubmitResult,
): { text: string; ms: number; rank: boolean } {
  switch (r.outcome) {
    case 'saved':
      return { text: 'Score saved!', ms: 2000, rank: true }
    case 'claimed':
      return {
        text: `"${name}" belongs to a member — sign in as them to post under it.`,
        ms: 5000,
        rank: false,
      }
    case 'refused':
      return {
        text: /suspended/i.test(r.why)
          ? 'Score not saved — your account is paused.'
          : 'Score not saved — the board refused it.',
        ms: 5000,
        rank: false,
      }
    case 'local':
      return { text: 'Score not saved to the board — kept on this device.', ms: 5000, rank: false }
  }
}
