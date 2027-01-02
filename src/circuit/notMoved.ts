/**
 * A title that was not moved into a circuit (see `moveMovie`). Nothing on the board has changed.
 *
 * `unsure` is when no answer came and asking how it went got none either, so it may have. Anything else
 * is a plain no, whatever the server's own words for it were: no row, a refusal, or a row that came back
 * in the circuit it was in, which is how the draft in docs/2027-01-01-a-title-moves-once.DRAFT.sql says
 * it.
 */
export class NotMoved extends Error {
  readonly unsure: boolean
  constructor(unsure = false) {
    super(unsure ? 'no answer to a move' : 'the title was not moved')
    this.name = 'NotMoved'
    this.unsure = unsure
  }
}
