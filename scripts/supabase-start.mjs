#!/usr/bin/env node
/**
 * Starts the db-guards job's throwaway Supabase stack: `node scripts/supabase-start.mjs <log>`.
 *
 * It exists because `supabase start` is where this job has failed whenever it failed for a reason
 * that was never the code's, and each time the fix was a manual re-run that passed:
 *
 *   - a host port already taken: 54324 on 16 and 17 Nov (the mail catcher, since excluded) and
 *     54322 on 1 Dec at 61bcdec, where `supabase_db_yaya` could not bind
 *     `0.0.0.0:54322/tcp: address already in use`;
 *   - the image registry answering "Rate exceeded" (same run). The CLI retries that itself after
 *     4s, and that time it was enough; the pulls went through and the port failed afterwards.
 *
 * So it does three things, and the order is the point:
 *
 *   1. A CLEAN SLATE BEFORE EVERY ATTEMPT — `supabase stop --no-backup`, then any container named
 *      `supabase_*` removed. On a hosted runner there is normally nothing to clear (every job is a
 *      fresh VM, and the 1 Dec runner had started no container before this step), so before the
 *      first attempt this is a guard for a self-hosted or reused machine. Before the SECOND it is
 *      load-bearing: a failed start can leave containers and the half-built database volume behind,
 *      and a retry on top of those would not be a fresh start.
 *   2. ONE MORE ATTEMPT, AND ONLY FOR A FAILURE THAT IS THE WORLD'S. `supabase start` also loads
 *      the seed — the baseline dump, its triggers and seed.sql; migrations are off in
 *      config.toml — so a seed the code broke fails here too, and that must stay one red run.
 *      Retrying everything would turn every real failure into two identical ones and make this
 *      job twice as slow at the one thing it is for. What counts is read only after the pulls
 *      the CLI recovered from by itself: see `transient`.
 *   3. A WAIT FIRST, of BACKOFF_MS — long past the CLI's own 4s, so a rate limit has had time to
 *      clear and a port held by a passing connection has had time to be let go.
 *
 * ⚠️ THE `-x mailpit` LIVES HERE NOW, in START, and the workflow's long note on why it is
 * `mailpit` and not `inbucket` is about this value. The workflow still greps this script's log
 * for "not valid to exclude" and still lists the running containers afterwards; both checks
 * read every attempt's output, so a warning from the first is not lost by the second.
 *
 * Pure apart from `main`: the commands and the clock are passed in, so the tests in
 * supabase-start.test.mjs can ask what happens on each kind of failure without Docker.
 */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const START = ['start', '-x', 'mailpit']
export const BACKOFF_MS = 30_000

/** failures that a second attempt can fix: a registry limit, or a host port somebody else held */
const THE_WORLDS = [/rate exceeded/i, /toomanyrequests/i, /address already in use/i]

/**
 * The part of an attempt's output after the last pull the CLI retried by itself.
 *
 * ⚠️ NOT THE WHOLE OUTPUT, found in review. The registry rate-limits these runners routinely (six
 * of the eight runs before this script printed it), and the CLI answers each one with
 * `Retrying after 4s: <image>` and goes on, so "Rate exceeded" sits near the top of an ordinary
 * run's output long after the pull it was about has succeeded. Asked of the whole output, every
 * seed the code broke later in that same run read as the registry's fault: retried, and announced
 * as "a reason outside the code". Each recovered error is printed just before its own Retrying
 * line, so anything after the last one is either a limit that outlasted the CLI's retries or
 * whatever went wrong next.
 * @param {string} out
 */
const afterRecoveredPulls = (out) => {
  const last = out.lastIndexOf('Retrying after ')
  if (last < 0) return out
  const end = out.indexOf('\n', last)
  return end < 0 ? '' : out.slice(end + 1)
}

/** @param {string} out */
export const transient = (out) => {
  const tail = afterRecoveredPulls(out)
  return THE_WORLDS.some((re) => re.test(tail))
}

/**
 * @typedef {(cmd: string, args: string[]) => Promise<{ code: number, out: string }>} Run
 * @param {{ run: Run, log: (line: string) => void }} io
 */
async function clear({ run, log }) {
  /* says "not running" and exits 0 on a fresh machine; any answer is fine */
  await run('supabase', ['stop', '--no-backup'])
  const listed = await run('docker', ['ps', '-aq', '--filter', 'name=supabase_'])
  if (listed.code !== 0) {
    log('::warning::could not list containers to clear them; starting anyway')
    return
  }
  const ids = listed.out.split(/\s+/).filter(Boolean)
  if (ids.length === 0) return
  log(`removing ${ids.length} leftover supabase container(s): ${ids.join(' ')}`)
  await run('docker', ['rm', '-f', ...ids])
}

/**
 * @param {{ run: Run, sleep: (ms: number) => Promise<void>, log?: (line: string) => void }} io
 * @returns {Promise<{ ok: boolean, out: string }>} `out` is every attempt's output, in order
 */
export async function startWithOneRetry({ run, sleep, log = console.log }) {
  let out = ''
  for (let attempt = 1; ; attempt++) {
    await clear({ run, log })
    const r = await run('supabase', START)
    out += r.out
    if (r.code === 0) return { ok: true, out }
    if (attempt >= 2 || !transient(r.out)) return { ok: false, out }
    log(
      `::warning title=supabase start failed for a reason outside the code::` +
        `a registry rate limit or a port already in use. Clearing and trying once more in ${BACKOFF_MS / 1000}s.`,
    )
    await sleep(BACKOFF_MS)
  }
}

/** @type {Run} — runs a command, showing its output as it comes and keeping a copy */
const run = (cmd, args) =>
  new Promise((resolve) => {
    let out = ''
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const keep = (sink) => (chunk) => {
      out += chunk
      sink.write(chunk)
    }
    child.stdout.on('data', keep(process.stdout))
    child.stderr.on('data', keep(process.stderr))
    child.on('error', (err) => resolve({ code: 127, out: out + String(err) + '\n' }))
    child.on('close', (code) => resolve({ code: code ?? 1, out }))
  })

async function main() {
  const logPath = process.argv[2]
  if (!logPath) {
    console.error('usage: node scripts/supabase-start.mjs <log file>')
    return 2
  }
  const r = await startWithOneRetry({
    run,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  })
  writeFileSync(logPath, r.out)
  return r.ok ? 0 : 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main()
}
