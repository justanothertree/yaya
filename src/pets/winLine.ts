/**
 * What the end of a fight says.
 *
 * ⚠️ A MIRROR MATCH NAMED NOBODY. "Neon Bot wins" over a fight between Neon Bot and Neon Bot does
 * not say which of you won — and a mirror match is common, because with one minion it is the only
 * fight there is. So when the two names are the same, the winner's side is named too: P1 for the
 * first seat, and P2, or CPU when the machine is playing it. Seat order is the same on both
 * machines in an online bout, so both screens say the same thing.
 *
 * Only then: with two different names the name already says it, and the screen stays short.
 */
export function winLine(names: readonly string[], over: number, cpu: boolean): string {
  if (over < 0) return 'Nobody wins'
  const name = names[over] ?? 'Nobody'
  const same = names.length === 2 && names[0].trim().toLowerCase() === names[1].trim().toLowerCase()
  if (!same) return `${name} wins`
  const tag = over === 0 ? 'P1' : cpu ? 'CPU' : 'P2'
  return `${name} (${tag}) wins`
}
