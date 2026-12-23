import type { BoardMode, SubmitResult } from './leaderboard'

/**
 * What the game says about a run it tried to post, and whether it may show a rank for it.
 *
 * ⚠️ "SCORE SAVED!" ONLY FOR A SAVE, AND A RANK ONLY FOR A SAVE. The rank is
 * `fetchRankForScore`, which answers where a score WOULD place among the board's best runs — so
 * the line under the board says "would place", which is true of every save, including one below
 * your own best that the board does not show. Both used to be shown for anything that was not a
 * refusal by name, which put "Score saved!" and "Your rank: 28" over an HTTP 400.
 *
 * ⚠️ AND A DECLINED RUN DOES NOT SAY WHY. submit_score answers null for a member's name, for the
 * hourly caps and for a score it does not believe, and nothing tells them apart from outside — so
 * the words offer the one reason a person can act on, as an "if", rather than asserting it.
 */
export function scoreSaid(
  name: string,
  r: SubmitResult,
): { text: string; ms: number; rank: boolean } {
  switch (r.outcome) {
    case 'saved':
      return { text: 'Score saved!', ms: 2000, rank: true }
    case 'declined':
      return {
        text: `Score not saved. If "${name}" is a member's name, sign in as them to post under it.`,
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

/** where a saved run would place, and on which board */
export type Placed = { n: number; board: BoardMode }

/**
 * Everything the game shows after posting a run: the toast, and a place only for a save.
 *
 * ⚠️ THE PLACE IS ASKED OF THE BOARD THE RUN WAS FILED ON, not the tab being looked at. The rank
 * used to be fetched for whichever tab was open, so a race run finished while looking at Survival
 * was ranked against survival scores it was never filed with. And it is not asked at all for
 * anything but a save, which is the half `scoreSaid` cannot enforce on its own: a caller that
 * fetched the rank regardless would put it back on screen.
 */
export async function afterRun(
  name: string,
  outcome: SubmitResult,
  filed: BoardMode,
  rankOn: (board: BoardMode) => Promise<number | null>,
): Promise<{ text: string; ms: number; placed: Placed | null }> {
  const said = scoreSaid(name, outcome)
  const n = said.rank ? await rankOn(filed) : null
  return { text: said.text, ms: said.ms, placed: n == null ? null : { n, board: filed } }
}
