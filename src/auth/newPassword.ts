/** What is wrong with a new password typed twice, or null. The server has the last word. */
export function passwordProblem(first: string, second: string): string | null {
  if (!first || !second) return 'Enter your new password twice.'
  if (first.length < 8) return 'Password must be at least 8 characters.'
  if (first !== second) return 'Passwords do not match.'
  return null
}
