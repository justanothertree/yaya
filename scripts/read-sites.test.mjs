import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

/* before eslint.config.js is loaded, which is when it reads this — the same order the script keeps */
process.env.YAYA_READ_SITES = '1'

const { BASELINE, compare, lowered, readBaseline, sitesIn, tally, verdict } = await import(
  './read-sites.mjs'
)

/**
 * The ratchet on the read helper's count. `npm run reads` prints how many Supabase reads still take
 * `data` without looking at `error`, and it now FAILS when that count goes up — in the pre-push
 * gate and in the Lint workflow — so a site moved to `read()` stays moved.
 *
 * ⚠️ PER FILE, NOT ONLY THE TOTAL. A total alone passes a PR that fixes one site and adds another
 * somewhere else, which is the one case a ratchet exists for. So a file that goes up fails even
 * when the total does not.
 *
 * ⚠️ AND A COUNT BELOW THE BASELINE FAILS TOO, with the command that lowers it. A baseline left
 * above the count is slack: the sites somebody fixed could be spent again by anybody, silently.
 * `--write` is the one-word way to lower it, and it refuses to raise anything — a file going up has
 * to be written by hand, where the diff shows it.
 *
 * ⚠️ THE KEYS ARE POSIX. This runs on Windows here and on Linux in CI, and ESLint reports
 * `src\\App.tsx` on one and `src/App.tsx` on the other. A baseline written on Windows with the
 * native separator would read as 13 new files and 13 vanished ones on the runner.
 */

const cwd = process.cwd()
const result = (file, ...messages) => ({
  filePath: join(cwd, ...file.split('/')),
  messages: messages.map((ruleId) => ({
    ruleId,
    message:
      ruleId === 'no-restricted-syntax'
        ? 'Takes `data` and never looks at `error`, so a failed call reads as an answer. Use read() from src/lib/read.ts.'
        : 'something else',
  })),
})

describe('tally', () => {
  /* `result` builds native paths, so on Windows this is the backslash-to-slash case */
  it('counts only the read rule, per file, with posix keys', () => {
    const now = tally(
      [
        result('src/sections/Profile.tsx', 'no-restricted-syntax', 'no-restricted-syntax'),
        result('src/App.tsx', 'no-restricted-syntax', 'react-hooks/exhaustive-deps'),
        result('src/lib/clean.ts', 'react-hooks/exhaustive-deps'),
      ],
      cwd,
    )
    expect(now).toEqual({ total: 3, files: { 'src/App.tsx': 1, 'src/sections/Profile.tsx': 2 } })
  })

  it('ignores a different no-restricted-syntax message, should one ever be added for src', () => {
    const r = result('src/App.tsx', 'no-restricted-syntax')
    r.messages[0].message = 'Do not use with.'
    expect(tally([r], cwd)).toEqual({ total: 0, files: {} })
  })
})

describe('compare and verdict', () => {
  const baseline = { total: 3, files: { 'src/A.tsx': 2, 'src/B.tsx': 1 } }

  it('passes when every file matches', () => {
    const v = verdict(compare({ total: 3, files: { 'src/A.tsx': 2, 'src/B.tsx': 1 } }, baseline))
    expect(v.code).toBe(0)
  })

  it('fails on a new site in a file that had none', () => {
    const c = compare(
      { total: 4, files: { 'src/A.tsx': 2, 'src/B.tsx': 1, 'src/C.tsx': 1 } },
      baseline,
    )
    expect(c.over).toEqual([{ file: 'src/C.tsx', was: 0, now: 1 }])
    const v = verdict(c)
    expect(v.code).toBe(1)
    expect(v.lines.join('\n')).toMatch(/src\/C\.tsx.*1.*baseline 0/)
  })

  it('fails on a swap: one fixed in A, one added in B, the total unchanged', () => {
    const c = compare({ total: 3, files: { 'src/A.tsx': 1, 'src/B.tsx': 2 } }, baseline)
    expect(c.over).toEqual([{ file: 'src/B.tsx', was: 1, now: 2 }])
    expect(c.under).toEqual([{ file: 'src/A.tsx', was: 2, now: 1 }])
    expect(verdict(c).code).toBe(1)
  })

  it('fails on a count below the baseline, and names the command that lowers it', () => {
    const c = compare({ total: 2, files: { 'src/A.tsx': 1, 'src/B.tsx': 1 } }, baseline)
    expect(c.over).toEqual([])
    expect(c.under).toEqual([{ file: 'src/A.tsx', was: 2, now: 1 }])
    const v = verdict(c)
    expect(v.code).toBe(1)
    expect(v.lines.join('\n')).toContain('npm run reads -- --write')
  })

  it('counts a file that has gone entirely as below the baseline', () => {
    const c = compare({ total: 2, files: { 'src/A.tsx': 2 } }, baseline)
    expect(c.under).toEqual([{ file: 'src/B.tsx', was: 1, now: 0 }])
  })

  it('fails when the recorded total disagrees with its own files, rather than trusting either', () => {
    const v = verdict(
      compare({ total: 3, files: { 'src/A.tsx': 2, 'src/B.tsx': 1 } }, { ...baseline, total: 4 }),
    )
    expect(v.code).toBe(1)
  })
})

describe('--write only lowers', () => {
  const baseline = { total: 3, files: { 'src/A.tsx': 2, 'src/B.tsx': 1 } }

  it('writes a lower count, dropping files that reached zero', () => {
    expect(lowered({ total: 1, files: { 'src/A.tsx': 1 } }, baseline)).toEqual({
      ok: true,
      baseline: { total: 1, files: { 'src/A.tsx': 1 } },
    })
  })

  it('refuses a file going up, even when the total goes down', () => {
    const r = lowered({ total: 2, files: { 'src/B.tsx': 2 } }, baseline)
    expect(r.ok).toBe(false)
    expect(r.why).toMatch(/src\/B\.tsx/)
  })

  it('refuses a new file', () => {
    expect(lowered({ total: 3, files: { 'src/A.tsx': 2, 'src/C.tsx': 1 } }, baseline).ok).toBe(
      false,
    )
  })
})

describe('the committed baseline', () => {
  const b = readBaseline(BASELINE)

  it('adds up, and is keyed the way the runner reports paths', () => {
    const files = Object.entries(b.files)
    expect(files.reduce((t, [, n]) => t + n, 0)).toBe(b.total)
    for (const [file, n] of files) {
      expect(file).toMatch(/^src\/[^\\]+\.tsx?$/)
      expect(Number.isInteger(n) && n > 0).toBe(true)
    }
    expect(files.map(([f]) => f)).toEqual(files.map(([f]) => f).sort())
  })

  it('is run by the pre-push gate and by the Lint workflow', () => {
    expect(readFileSync('.husky/pre-push', 'utf8')).toMatch(/^npm run reads \|\| exit 1$/m)
    expect(readFileSync('.github/workflows/lint.yml', 'utf8')).toMatch(/- run: npm run reads$/m)
  })
})

/**
 * The rule itself, asked through ESLint with the repository's own config — so a selector that
 * stops matching (a rename in the AST, a config block that no longer reaches src) shows up here as
 * a zero that should have been a one, instead of as a ratchet that holds because it sees nothing.
 */
describe('the rule the count is made of', () => {
  const count = (code, file = 'src/__ratchet_probe__.ts') => sitesIn(code, join(cwd, file))

  /**
   * ⚠️ ESLINT'S FIRST CALL LOADS THE WHOLE CONFIG, typescript-eslint's parser included, and under
   * the full suite that is not 2 seconds: measured 30 Nov 2026 in the pre-push gate, the first
   * lintText took 63s and failed the 20s limit while every assertion was fine. So the cold start is
   * paid here, under a limit that fits a loaded machine, and the cases below time only themselves.
   */
  beforeAll(() => count(''), 180_000)

  it('counts a read that takes data alone, in both shapes', async () => {
    expect(
      await count(
        "export async function f(sb){ const { data } = await sb.from('t').select('*'); return data }",
      ),
    ).toBe(1)
    expect(
      await count(
        "export async function f(sb){ const { data } = await sb.rpc('x') ; return data }",
      ),
    ).toBe(1)
    expect(
      await count("export function f(sb){ return sb.rpc('x').then(({ data }) => data) }"),
    ).toBe(1)
  })

  it('does not count a read that looks at error', async () => {
    expect(
      await count(
        "export async function f(sb){ const { data, error } = await sb.from('t').select('*'); return error ? null : data }",
      ),
    ).toBe(0)
  })

  it('leaves tests and files outside src alone', async () => {
    const bare = "export async function f(sb){ const { data } = await sb.rpc('x'); return data }"
    expect(await count(bare, 'src/__ratchet_probe__.test.ts')).toBe(0)
    expect(await count(bare, 'scripts/__ratchet_probe__.ts')).toBe(0)
  })
})
