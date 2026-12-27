/**
 * Telling a pen from the hand that is holding it.
 *
 * ⚠️ A TABLET REPORTS BOTH, and Paint treated them alike. The side of a resting hand is a touch, and
 * a touch is "primary" for its own kind, so it arrived looking like the start of a new gesture: it
 * replaced the line the pen was half way through. A hand already down when the pen landed was worse
 * in a quieter way: its movements were added to the pen's line, and lifting it ended that line.
 *
 * The rule: while there is a pen on the paper, touches are the hand, and a hand stays a hand until
 * the whole of it has been lifted. A touch that lands within a moment of the pen lifting is the hand
 * too, because it shifts between lines.
 *
 * ⚠️ A PEN HELD OVER THE PAPER IS NOT ON IT. Some tablets report a pen from the moment it comes
 * near, and that used to count as the pen being here: held in the air, it shut the fingers out for as
 * long as it was held, so nobody could pinch without putting it away. So a hand put down before the
 * pen lands is taken for a finger, and gives the paper up when the pen does land ('takeover').
 *
 * Fingers with no pen about are untouched by any of this: they draw, and two of them move the paper.
 */

/** how long after the pen was last on the paper a touch is still taken for the hand holding it, in ms */
export const HAND_NEAR = 500

/** 'draw' it is a press like any other · 'ignore' it is the hand · 'takeover' the pen has arrived
 *  while touches were drawing or moving the paper, and what they started is to be put back */
export type Landing = 'draw' | 'ignore' | 'takeover'

export function penAndHand() {
  let pen: number | null = null
  let seen = -Infinity
  /** the touches that are down and are somebody's fingers, as far as anyone can tell */
  const fingers = new Set<number>()
  /** the touches that are down and are the hand */
  const hand = new Set<number>()

  return {
    down(id: number, type: string, t: number): Landing {
      if (type === 'pen') {
        pen = id
        seen = t
        const was = fingers.size
        for (const f of fingers) hand.add(f)
        fingers.clear()
        return was ? 'takeover' : 'draw'
      }
      if (type !== 'touch') return 'draw'
      if (pen !== null || hand.size || t - seen < HAND_NEAR) {
        hand.add(id)
        return 'ignore'
      }
      fingers.add(id)
      return 'draw'
    },

    /**
     * a movement; true when nothing is to follow it. That is the hand's, and a pen's while it is only
     * in the air over somebody's finger: the room has one line that every pointer adds to, so the
     * finger's went to the pen and back.
     */
    move(id: number, type: string, t: number): boolean {
      /* touching, not passing over: see the header */
      if (type === 'pen' && pen !== null) seen = t
      return hand.has(id) || (type === 'pen' && id !== pen && fingers.size > 0)
    },

    /** lifted, or taken away by the browser; true when it was the hand's and ends nothing */
    up(id: number, t: number): boolean {
      if (id === pen) {
        pen = null
        seen = t
      }
      fingers.delete(id)
      return hand.delete(id)
    },

    /** ⚠️ for a pen that left without a word, so the fingers are not shut out for good */
    lost(t: number) {
      if (pen === null) return
      pen = null
      seen = t
    },

    get pen() {
      return pen
    },
  }
}
