/**
 * How many Supabase reads still take `data` without looking at `error` — the count the read helper
 * exists to bring to zero (docs/2026-11-28-supabase-read-helper-proposal.md).
 *
 * The rule lives in eslint.config.js, off in the gate because `npm run lint` allows no warnings at
 * all; this turns it on and asks. When it prints 0, the rule moves into the gate at `error`.
 */
import { relative } from 'node:path'

/* before eslint.config.js is loaded, which is when it reads this */
process.env.YAYA_READ_SITES = '1'
const { ESLint } = await import('eslint')
const eslint = new ESLint()
const results = await eslint.lintFiles(['src'])
const byFile = []
for (const r of results) {
  const n = r.messages.filter((m) => m.ruleId === 'no-restricted-syntax').length
  if (n) byFile.push([n, relative(process.cwd(), r.filePath)])
}
byFile.sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1]))
for (const [n, f] of byFile) console.log(String(n).padStart(3), f)
console.log(`${byFile.reduce((t, [n]) => t + n, 0)} sites in ${byFile.length} files`)
