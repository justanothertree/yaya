/**
 * How many Supabase reads still take `data` without looking at `error` — the count the read helper
 * exists to bring to zero (docs/2026-11-28-supabase-read-helper-proposal.md) — and a RATCHET on it.
 *
 * The rule lives in eslint.config.js, off in `npm run lint` because that allows no warnings at all;
 * this turns it on, counts, and compares the count against `scripts/read-sites.baseline.json`. It
 * runs in the pre-push gate and in the Lint workflow, so a site moved to `read()` stays moved.
 *
 *   npm run reads              prints the sites and fails if they differ from the baseline
 *   npm run reads -- --write   lowers the baseline to the count, and refuses to raise anything
 *
 * ⚠️ IT FAILS IN BOTH DIRECTIONS, AND PER FILE.
 *   - A file ABOVE its baseline is a new bare read, even when the total held: a PR that fixes one
 *     site and adds another elsewhere is exactly the case a total alone lets through.
 *   - A file BELOW its baseline fails with the command that lowers it. A baseline left above the
 *     count is slack, and slack is what a new bare read would quietly spend.
 * `--write` only ever lowers. A site that genuinely MOVED (a function lifted into another module)
 * shows as one file down and one up, and is written by hand, where the diff says which file grew.
 *
 * ⚠️ KEYS ARE POSIX PATHS. This runs on Windows here and on Linux in CI, and ESLint reports the
 * native separator on each.
 *
 * When the count reaches 0 the rule moves into eslint.config.js at `error`, and this goes.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const BASELINE = join(HERE, 'read-sites.baseline.json')
const ROOT = join(HERE, '..')

/* the rule's own words, so another `no-restricted-syntax` added for src is not counted as a read */
const OURS = 'Use read() from src/lib/read.ts'

/** `{ total, files }` from ESLint results — only the read rule, keyed by posix path from `cwd`. */
export function tally(results, cwd) {
  const files = {}
  let total = 0
  for (const r of results) {
    const n = r.messages.filter(
      (m) => m.ruleId === 'no-restricted-syntax' && m.message.includes(OURS),
    ).length
    if (!n) continue
    const key = relative(cwd, r.filePath).split(sep).join('/')
    files[key] = (files[key] ?? 0) + n
    total += n
  }
  return { total, files: sorted(files) }
}

const sorted = (files) =>
  Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

export function readBaseline(path = BASELINE) {
  const b = JSON.parse(readFileSync(path, 'utf8'))
  return { total: b.total, files: b.files ?? {} }
}

/** Every file whose count differs from the baseline, in each direction. */
export function compare(now, baseline) {
  const over = []
  const under = []
  const names = [...new Set([...Object.keys(now.files), ...Object.keys(baseline.files)])].sort()
  for (const file of names) {
    const was = baseline.files[file] ?? 0
    const is = now.files[file] ?? 0
    if (is > was) over.push({ file, was, now: is })
    if (is < was) under.push({ file, was, now: is })
  }
  const recorded = Object.values(baseline.files).reduce((t, n) => t + n, 0)
  return {
    over,
    under,
    total: now.total,
    was: baseline.total,
    inconsistent: recorded !== baseline.total,
  }
}

/** The gate's answer: an exit code and what to print. */
export function verdict(c) {
  const lines = []
  if (c.inconsistent) {
    lines.push(
      `✗ ${rel(BASELINE)} says ${c.was} in total and its files add up to something else — fix the file.`,
    )
  }
  for (const o of c.over) {
    lines.push(
      `✗ ${o.file}: ${o.now} (baseline ${o.was}) — a new bare read. Use read() from src/lib/read.ts.`,
    )
  }
  if (c.under.length) {
    for (const u of c.under) lines.push(`✗ ${u.file}: ${u.now} (baseline ${u.was})`)
    lines.push(
      c.over.length
        ? '  The count fell somewhere and rose somewhere else. If a site moved, edit the baseline by hand.'
        : '  Below the baseline — run `npm run reads -- --write` and commit the lowered baseline.',
    )
  }
  const code = c.inconsistent || c.over.length || c.under.length ? 1 : 0
  if (!code) lines.push(`✓ matches the baseline (${c.was}).`)
  return { code, lines }
}

/** The baseline `--write` would commit — or why it will not: it never raises a file. */
export function lowered(now, baseline) {
  const c = compare(now, baseline)
  if (c.over.length) {
    return {
      ok: false,
      why: `--write only lowers, and ${c.over.map((o) => `${o.file} went ${o.was} → ${o.now}`).join(', ')}.`,
    }
  }
  return { ok: true, baseline: { total: now.total, files: sorted(now.files) } }
}

const rel = (p) => relative(ROOT, p).split(sep).join('/')

let eslint
async function linter() {
  /* the env var is read when eslint.config.js loads, so it is set before the first ESLint exists */
  process.env.YAYA_READ_SITES = '1'
  if (!eslint) {
    const { ESLint } = await import('eslint')
    eslint = new ESLint({ cwd: ROOT })
  }
  return eslint
}

/** How many sites the rule finds in `code` as if it lived at `filePath` — for the tests. */
export async function sitesIn(code, filePath) {
  const results = await (await linter()).lintText(code, { filePath, warnIgnored: false })
  return tally(results, ROOT).total
}

export async function main(argv) {
  const results = await (await linter()).lintFiles(['src'])
  const now = tally(results, ROOT)
  const width = Math.max(3, ...Object.values(now.files).map((n) => String(n).length))
  for (const [f, n] of Object.entries(now.files).sort(
    (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
  ))
    console.log(String(n).padStart(width), f)
  console.log(`${now.total} sites in ${Object.keys(now.files).length} files`)

  const baseline = readBaseline()
  if (argv.includes('--write')) {
    const w = lowered(now, baseline)
    if (!w.ok) {
      console.error(
        `✗ ${w.why} Use read() there, or edit ${rel(BASELINE)} by hand if a site moved.`,
      )
      return 1
    }
    writeFileSync(BASELINE, `${JSON.stringify(w.baseline, null, 2)}\n`)
    console.log(`✓ wrote ${rel(BASELINE)}: ${baseline.total} → ${now.total}`)
    return 0
  }
  const v = verdict(compare(now, baseline))
  for (const line of v.lines) (v.code ? console.error : console.log)(line)
  return v.code
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main(process.argv.slice(2)))
}
