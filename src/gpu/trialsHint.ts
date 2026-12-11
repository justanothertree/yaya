/**
 * What Bike trials says under the stage while the bike lies crashed. It is on its own so a test can
 * hold the words against trials.ts's clock, which decides what is true about it: the clock stops in
 * the 60th the rider's head touches, stands while the bike lies there, and ↺ Back to the flag goes
 * on from that reading with nothing added. Before the first flag there is no flag to go back to,
 * and `retry` puts the bike at the start, so the sentence says so.
 */
export const CRASHED_HINT =
  'Crashed! The clock stops while you are down. ↺ Back to the flag puts you on the bike at the last flag you passed, or at the start.'
