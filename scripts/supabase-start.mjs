#!/usr/bin/env node
/**
 * Starts the db-guards job's throwaway Supabase stack: `node scripts/supabase-start.mjs <log>`.
 *
 * It exists because `supabase start` is where this job has failed whenever it failed for a reason
 * that was never the code's, and each time the fix was a manual re-run that passed:
 *
 *   - a host port already taken: 54324 on 16 and 17 Nov (the mail catcher, since excluded), and
 *     54322 on at least four runs by 2 Dec (43818691474 on 16 Nov, 44032429852 and 44173594054
 *     on 17 Nov, 61bcdec on 1 Dec), where `supabase_db_yaya` could not bind
 *     `0.0.0.0:54322/tcp: address already in use`. Two of them printed no rate limit at all, so
 *     the port is not a side effect of the registry. A list like this goes stale; the Actions
 *     history is the record;
 *   - the image registry answering "Rate exceeded" (1 Dec). The CLI retries that itself after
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
 *      job twice as slow at the one thing it is for. What counts is read only from the error
 *      the CLI gives up with, never from limits it got round by itself: see `transient`.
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

/**
 * Whether an attempt failed for a reason a second attempt can fix: the CLI giving up on a pull
 * because a registry rate-limited it, or a container losing its host port.
 *
 * ⚠️ ONLY THE CLI'S OWN TERMINAL ERRORS ARE READ, and it took two reviews to get here. The registry
 * rate-limits these runners routinely (six of the eight runs before this script printed it), and
 * the pinned CLI (2.122.0) deals with it itself: three registries per image — public.ecr.aws, then
 * ghcr.io, then docker.io — three attempts each, with `Retrying after Ns` between attempts but NOT
 * after a registry's last one, where it simply moves on to the next registry and usually succeeds.
 * So "Rate exceeded" can sit anywhere in a healthy run's output. Asked of the whole output, every
 * seed the code broke read as the registry's fault; asked of what followed the last Retrying line,
 * the same happened whenever the CLI got round a limit by switching registry. Either way a broken
 * seed was retried and announced as "a reason outside the code".
 *
 * What says the run failed is the error the CLI gives up with: `failed to pull docker image from all
 * registries: …` (each attempt's docker error inside it), or `failed to start docker container
 * "…": … address already in use`, which is how the 1 Dec failure printed.
 * @param {string} out
 */
export const transient = (out) => {
  /* the FIRST give-up, and everything after it: the CLI waits for every image and fails once,
     one ENTRY per image, so the last entry alone is one image's reason (found in the third review).
     ⚠️ AN ENTRY IS NOT A LINE (found in the fourth): each attempt carries docker's own output, so
     "Pulling from …" and layer lines usually sit between the phrase and the limit. Reading only
     the line that holds the phrase would miss every real one. Nothing in a start prints this
     phrase except as that fatal error. */
  const gaveUp = out.indexOf('failed to pull docker image from all registries')
  if (gaveUp >= 0 && /rate exceeded|toomanyrequests/i.test(out.slice(gaveUp))) return true
  return /failed to start docker container[^\n]*address already in use/i.test(out)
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
