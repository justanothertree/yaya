/**
 * A result attached to a Lab comment as a "Recorded" card: the words are the person's own, and
 * the result is what the toy kept in their browser (bests.ts reads it), never typed.
 *
 * ⚠️ IT LIVES IN THE COMMENT'S TEXT, AS ITS LAST LINE, because a comment is text and nothing else
 * (lab_comments has no other column, and this was built with no SQL — Evan, 14 Nov). The line is
 * `⟦recorded <toy>⟧ <result>`; this page draws it as a card, and anything older simply shows the
 * line. The server's own rules still hold: 500 characters, nine lines, plain text.
 *
 * ⚠️ AND THE LAB IS NOT ITS ONLY READER. The Feed quotes a Lab comment too, from the server's
 * one-line preview of it, where the card is no longer a line of its own — `previewParts` below.
 * Anything else that ever shows a Lab comment's text has to take the card off the same way, or it
 * prints the marker.
 *
 * ⚠️ "RECORDED" IS NOT "CHECKED". The card says the game recorded it on the player's device —
 * which a determined person could edit — and nothing more. A checked card (the server replaying
 * the run, docs/2026-11-13-lab-social-plan.md steps 9–11) is a different, later thing. What this
 * does guarantee is that the page's own compose box cannot be used to type one: scrub() defuses
 * the marker in anything typed, so only the Share button attaches a card.
 */
export type Card = { toy: string; line: string }

const OPEN = '⟦recorded '
const LINE_MAX = 160
const TOY = /^[a-z0-9][a-z0-9-]{0,39}$/
/** the comment's limits, as the server keeps them (feedback.ts) */
const MAX = 500
const MAX_BREAKS = 8

/** the marker made harmless in typed text: the bracket becomes an ordinary one */
export const scrub = (text: string) => text.replaceAll('⟦', '[')

/** the comment to send: the person's words, trimmed to leave room, then the card as the last line */
export function attach(text: string, card: Card | null): string {
  const words = text.replace(/\r\n?/g, '\n').trim()
  if (!card) return words
  const tail = `${OPEN}${card.toy}⟧ ${card.line.slice(0, LINE_MAX)}`
  // room for the card: characters and lines both, so the server never refuses the whole comment
  const room = MAX - tail.length - 1
  let kept = words.slice(0, Math.max(0, room)).trim()
  const lines = kept.split('\n')
  if (lines.length > MAX_BREAKS) kept = lines.slice(0, MAX_BREAKS).join('\n').trim()
  return kept ? `${kept}\n${tail}` : tail
}

/** a comment as text and, if its last line is a card for this toy, the card */
export function split(body: string, toy: string): { text: string; card: Card | null } {
  const at = body.lastIndexOf('\n')
  const last = body.slice(at + 1)
  const m = /^⟦recorded ([^⟧]{1,40})⟧ (.+)$/u.exec(last)
  if (!m || m[1] !== toy || !TOY.test(m[1]) || m[2].length > LINE_MAX || !m[2].trim())
    return { text: body, card: null }
  return { text: at < 0 ? '' : body.slice(0, at).trim(), card: { toy: m[1], line: m[2] } }
}

/**
 * The same comment as the Feed receives it — `feed_preview`'s one line of at most 80 characters —
 * as its words and, if it carried a card for this toy, the card's result.
 *
 * ⚠️ `split` CANNOT READ A PREVIEW, which is how "⟦recorded bowling⟧" reached everybody's Feed.
 * The server joins every line with a space before it cuts, so the card is no longer the last LINE
 * — it is the tail of the only one, and the cut is counted with it inside, so a long comment can
 * arrive with the marker chopped in half (`…now ⟦recorde…`) or the result cut short.
 *
 * What makes the tail findable is `scrub`: every '⟦' anybody TYPED became '[' on the way in, so
 * the first one left is where `attach` put the card. A whole card for this toy gives its result,
 * keeping the server's '…' when the cut went through it; a card the cut went through the marker of
 * is dropped, because half a marker is not a result; and anything else is words, with the marker
 * defused as `scrub` would have — the Feed never shows a '⟦'.
 */
export function previewParts(
  preview: string,
  toy: string,
): { text: string; result: string | null } {
  const at = preview.indexOf('⟦')
  if (at < 0) return { text: preview, result: null }
  const text = preview.slice(0, at).trim()
  const tail = preview.slice(at)
  const m = /^⟦recorded ([^⟧]{1,40})⟧ (.+)$/u.exec(tail)
  if (m && m[1] === toy && TOY.test(m[1]) && m[2].trim()) return { text, result: m[2] }
  /* cut inside the marker: what is left before the server's '…' is the start of this toy's own */
  const cut = tail.endsWith('…') ? tail.slice(0, -1) : null
  if (cut && `${OPEN}${toy}⟧`.startsWith(cut)) return { text, result: null }
  return { text: scrub(preview), result: null }
}
