import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BACKOFF_MS, START, startWithOneRetry, transient } from './supabase-start.mjs'

/**
 * The db-guards job's `supabase start`, which is the step that has failed this job every time it
 * has failed for a reason that was not the code: a host port already taken (54324 on 16 and
 * 17 Nov; 54322 on at least four runs by 2 Dec — see the script's header) and the image registry answering
 * "Rate exceeded". Each was a manual re-run, and each re-run passed.
 *
 * What these tests hold it to is the SHAPE of a resilient start, not the script's own sums:
 * a clean slate before every attempt, exactly one more attempt and only for a failure that is
 * known to be the world's rather than the code's, a wait before it, and the same exclusion on
 * both attempts. A broken seed fails `supabase start` too (it loads the baseline dump, its
 * triggers and seed.sql; migrations are off in config.toml), and that must stay a single red
 * run, never a second identical one.
 *
 * ⚠️ AND THE FIXTURES CARRY THE CLI'S OWN NOISE, because the first review found the classifier
 * reading it. The registry rate-limits these runners routinely — six of the eight db-guards runs
 * before this one printed `error from registry: Rate exceeded` — and the CLI retries the pull
 * itself and goes on. A fixture with no pull noise in front of its seed error passed a classifier
 * that would have retried, and blamed the registry for, every broken seed in an ordinary run.
 */

const ok = { code: 0, out: 'Started supabase local development setup.\n' }
/**
 * ⚠️ THE CLI'S OWN TERMINAL ERRORS, shaped as v2.122.0 prints them (found in the second review). Its
 * pre-pull tries three registries per image — public.ecr.aws, then ghcr.io, then docker.io — three
 * attempts each, and the LAST attempt on a registry prints docker's error with no "Retrying after"
 * line before moving on to the next registry, where it may well succeed. So a rate limit can sit
 * anywhere in a healthy run's output; only the error the CLI gives up with says what failed.
 */
const rateLimited = {
  code: 1,
  out:
    'error from registry: Rate exceeded\nRetrying after 4s: public.ecr.aws/supabase/logflare:1.50.15\n' +
    'failed to pull docker image from all registries: public.ecr.aws/supabase/logflare:1.50.15 attempt 3: ' +
    'error from registry: Rate exceeded; ghcr.io/supabase/logflare:1.50.15 attempt 3: error from registry: Rate exceeded\n',
}
/* the 1 Dec failure, verbatim apart from the endpoint id */
const portTaken = {
  code: 1,
  out:
    'Starting database...\nStopping containers...\nfailed to start docker container "supabase_db_yaya": Error response from daemon: ' +
    'failed to set up container networking: driver failed programming external connectivity on endpoint supabase_db_yaya (b5e4): ' +
    'failed to bind host port 0.0.0.0:54322/tcp: address already in use\n',
}
/* a seed the code broke: the code's fault, so it must not be retried */
const seedBroke = {
  code: 1,
  out:
    'Starting database...\nInitialising schema...\nSeeding data from supabase/seed.sql...\n' +
    'ERROR: relation "public.nope" does not exist (SQLSTATE 42P01)\n' +
    'Try rerunning the command with --debug to troubleshoot the error.\n',
}
/* what an ordinary run prints while pulling: a limit the CLI recovered from on its own */
const recoveredPull =
  'error from registry: Rate exceeded\nRetrying after 4s: public.ecr.aws/supabase/logflare:1.50.15\n' +
  'Status: Downloaded newer image for public.ecr.aws/supabase/logflare:1.50.15\n'
/* the CLI giving up on a pull at docker.io, in Docker Hub's own words for a limit */
const pullExhausted = {
  code: 1,
  out:
    'error from registry: Rate exceeded\nRetrying after 4s: public.ecr.aws/supabase/storage-api:v1.84.19\n' +
    'error from registry: Rate exceeded\nRetrying after 8s: public.ecr.aws/supabase/storage-api:v1.84.19\n' +
    'error from registry: Rate exceeded\n' +
    'failed to pull docker image from all registries: supabase/storage-api:v1.84.19 attempt 3: ' +
    'toomanyrequests: You have reached your pull rate limit.\n',
}
/* ECR refusing one image three times — the third with no Retrying line — and ghcr.io serving it */
const recoveredByFallback =
  'error from registry: Rate exceeded\nRetrying after 4s: public.ecr.aws/supabase/storage-api:v1.84.19\n' +
  'error from registry: Rate exceeded\nRetrying after 8s: public.ecr.aws/supabase/storage-api:v1.84.19\n' +
  'error from registry: Rate exceeded\n' +
  'Status: Downloaded newer image for ghcr.io/supabase/storage-api:v1.84.19\n'

/**
 * A stand-in for the commands, recording every call in order. `starts` is what each
 * `supabase start` answers in turn; `leftovers` is what `docker ps -a` lists before the first
 * start. ⚠️ A FAILED START LEAVES ITS OWN CONTAINERS, and `docker ps -a` lists them until they are
 * removed — so a clear that only ran before the first attempt is caught, where a world whose list
 * simply went empty after one look hid it (found in review).
 */
function world({ starts, leftovers = '' }) {
  const calls = []
  const slept = []
  let standing = leftovers.split(/\s+/).filter(Boolean)
  let failures = 0
  const run = async (cmd, args) => {
    calls.push(`${cmd} ${args.join(' ')}`)
    if (cmd === 'supabase' && args[0] === 'start') {
      const next = starts.shift()
      if (!next) throw new Error('started more times than the test allows')
      if (next.code !== 0) standing.push(`failed${++failures}`)
      return next
    }
    if (cmd === 'docker' && args[0] === 'ps') return { code: 0, out: standing.join('\n') }
    if (cmd === 'docker' && args[0] === 'rm') standing = standing.filter((id) => !args.includes(id))
    return { code: 0, out: '' }
  }
  const sleep = async (ms) => {
    slept.push(ms)
    calls.push(`sleep ${ms}`)
  }
  return { run, sleep, calls, slept, log: () => {} }
}

const startsIn = (calls) => calls.filter((c) => c.startsWith('supabase start'))
/** the index of every start, and of every stop, so "a clean slate before each start" can be asked */
const at = (calls, prefix) => calls.flatMap((c, i) => (c.startsWith(prefix) ? [i] : []))

describe('what counts as the world failing rather than the code', () => {
  it('a registry rate limit, in either of the forms registries give it', () => {
    expect(transient(rateLimited.out)).toBe(true)
    expect(transient(pullExhausted.out)).toBe(true)
  })
  it('a host port somebody else holds', () => {
    expect(transient(portTaken.out)).toBe(true)
  })
  it('a pull the CLI gave up on', () => {
    expect(transient(pullExhausted.out)).toBe(true)
  })
  it('and NOT a seed that does not apply, or anything else', () => {
    expect(transient(seedBroke.out)).toBe(false)
    expect(transient('')).toBe(false)
  })
  it('nor a broken seed that follows a rate limit the CLI already recovered from', () => {
    expect(transient(recoveredPull + seedBroke.out)).toBe(false)
  })
  /* found in the third review: every give-up fixture had a limit in it, so reading the whole
     output again, or counting any give-up as the world's, stayed green */
  it('nor a pull the CLI gave up on for a reason of its own, after a limit it got round', () => {
    const noSuchTag =
      'failed to pull docker image from all registries: public.ecr.aws/supabase/x:v1 attempt 1: ' +
      'manifest unknown; ghcr.io/supabase/x:v1 attempt 3: manifest unknown; supabase/x:v1 attempt 3: ' +
      'manifest unknown\n'
    expect(transient(recoveredPull + noSuchTag)).toBe(false)
  })
  /* found in the fourth review: an attempt carries docker pull's own output, so the limit sits
     lines below the phrase, as it did for logflare and storage-api on 1 Dec. Every fixture above
     put them on one line, and reading only the phrase's line passed them all. */
  it('reads a give-up whose limit is lines below the phrase, as docker prints it', () => {
    const asPrinted =
      'failed to pull docker image from all registries: public.ecr.aws/supabase/logflare:1.50.15 ' +
      'attempt 1: 1.50.15: Pulling from supabase/logflare\n' +
      'c0cb7126d877: Pulling fs layer\n71eb50013731: Pulling fs layer\n' +
      'error from registry: Rate exceeded; ghcr.io/supabase/logflare:1.50.15 attempt 3: ' +
      'error from registry: Rate exceeded\n'
    expect(transient(asPrinted)).toBe(true)
  })
  /* the CLI waits for every image and gives up once, one entry per image that failed */
  it('reads every image the CLI gave up on, not only the last', () => {
    const twoGaveUp =
      'failed to pull docker image from all registries: public.ecr.aws/supabase/storage-api:v1.84.19 ' +
      'attempt 3: error from registry: Rate exceeded\n' +
      'failed to pull docker image from all registries: public.ecr.aws/supabase/edge-runtime:v1 ' +
      'attempt 3: unexpected EOF\n'
    expect(transient(twoGaveUp)).toBe(true)
    /* found in the fifth review: the entries are in the CLI's image order, not the order they
       failed, so the limit can be any one of them — a reader of the first entry alone would have
       passed the fixture above, which put the limit first */
    const limitInTheMiddle =
      'failed to pull docker image from all registries: public.ecr.aws/supabase/postgres:17 ' +
      'attempt 3: unexpected EOF\n' +
      'failed to pull docker image from all registries: public.ecr.aws/supabase/storage-api:v1.84.19 ' +
      'attempt 3: error from registry: Rate exceeded\n' +
      'failed to pull docker image from all registries: public.ecr.aws/supabase/edge-runtime:v1 ' +
      'attempt 3: manifest unknown\n'
    expect(transient(limitInTheMiddle)).toBe(true)
  })
  it('nor one after a limit the CLI got round by pulling from the next registry', () => {
    expect(transient(recoveredByFallback + seedBroke.out)).toBe(false)
  })
  it('nor the words of a limit anywhere but in the error the CLI gave up with', () => {
    expect(transient('toomanyrequests: You have reached your pull rate limit.\n')).toBe(false)
  })
  it('nor a port that a seed failed to bind: only a container losing its host port counts', () => {
    const seedSocket = seedBroke.out.replace(
      'ERROR: relation "public.nope" does not exist (SQLSTATE 42P01)',
      'ERROR: could not bind IPv4 address "127.0.0.1": address already in use',
    )
    expect(seedSocket).toContain('address already in use')
    expect(transient(seedSocket)).toBe(false)
  })
  it('while a port lost after a recovered pull is still the world’s', () => {
    expect(transient(recoveredPull + portTaken.out)).toBe(true)
  })
})

describe('starting the throwaway database', () => {
  it('starts once when the first start works, with nothing to wait for', async () => {
    const w = world({ starts: [ok] })
    const r = await startWithOneRetry(w)
    expect(r.ok).toBe(true)
    expect(startsIn(w.calls)).toHaveLength(1)
    expect(w.slept).toEqual([])
  })

  it('clears what an earlier run left behind before the first start', async () => {
    const w = world({ starts: [ok], leftovers: 'aaa111\nbbb222\n' })
    await startWithOneRetry(w)
    const [start] = at(w.calls, 'supabase start')
    const stops = at(w.calls, 'supabase stop').filter((i) => i < start)
    const removed = w.calls.findIndex((c) => c === 'docker rm -f aaa111 bbb222')
    expect(stops.length).toBeGreaterThan(0)
    /* --no-backup is the part that throws away a half-built database volume */
    expect(w.calls[stops[0]]).toBe('supabase stop --no-backup')
    expect(removed).toBeGreaterThan(-1)
    expect(removed).toBeLessThan(start)
  })

  it('and only removes supabase containers, by name', async () => {
    const w = world({ starts: [ok] })
    await startWithOneRetry(w)
    const list = w.calls.find((c) => c.startsWith('docker ps'))
    expect(list).toMatch(/-a/)
    expect(list).toMatch(/--filter name=supabase_/)
  })

  for (const [name, failure] of [
    ['a rate limit', rateLimited],
    ['a port already in use', portTaken],
  ]) {
    it(`tries once more after ${name}, waiting first and starting from a clean slate`, async () => {
      const w = world({ starts: [failure, ok] })
      const r = await startWithOneRetry(w)
      expect(r.ok).toBe(true)
      const starts = at(w.calls, 'supabase start')
      expect(starts).toHaveLength(2)
      expect(w.slept).toEqual([BACKOFF_MS])
      /* the wait, and a stop, both sit between the two starts */
      const sleptAt = w.calls.indexOf(`sleep ${BACKOFF_MS}`)
      expect(sleptAt).toBeGreaterThan(starts[0])
      expect(sleptAt).toBeLessThan(starts[1])
      /* --no-backup here above all: this is the stop that throws away a half-built volume */
      const between = at(w.calls, 'supabase stop').filter((i) => i > starts[0] && i < starts[1])
      expect(between.map((i) => w.calls[i])).toEqual(['supabase stop --no-backup'])
      /* and what the failed attempt left standing is removed before the second */
      const removed = w.calls.indexOf('docker rm -f failed1')
      expect(removed).toBeGreaterThan(starts[0])
      expect(removed).toBeLessThan(starts[1])
    })
  }

  it('gives up after the second failure rather than trying a third time', async () => {
    const w = world({ starts: [portTaken, rateLimited] })
    const r = await startWithOneRetry(w)
    expect(r.ok).toBe(false)
    expect(startsIn(w.calls)).toHaveLength(2)
  })

  it('does not retry a failure that is the code’s: a broken seed is one red run', async () => {
    /* with the pull noise an ordinary run carries in front of it */
    const w = world({ starts: [{ ...seedBroke, out: recoveredPull + seedBroke.out }, ok] })
    const r = await startWithOneRetry(w)
    expect(r.ok).toBe(false)
    expect(startsIn(w.calls)).toHaveLength(1)
    expect(w.slept).toEqual([])
  })

  it('keeps the mail catcher excluded on every attempt', async () => {
    const w = world({ starts: [rateLimited, ok] })
    await startWithOneRetry(w)
    for (const s of startsIn(w.calls)) expect(s).toBe(`supabase ${START.join(' ')}`)
    expect(START).toEqual(['start', '-x', 'mailpit'])
  })

  it('hands back every attempt’s output, so the exclusion checks read all of it', async () => {
    const w = world({ starts: [rateLimited, ok] })
    const r = await startWithOneRetry(w)
    expect(r.out).toContain('Rate exceeded')
    expect(r.out).toContain('Started supabase local development setup.')
  })

  it('waits long enough to be a backoff, not a stutter', () => {
    /* the CLI already retries a rate limit after 4s on its own; one more try only helps if it
       waits well past that */
    expect(BACKOFF_MS).toBeGreaterThanOrEqual(20_000)
  })
})

describe('the workflow uses it', () => {
  const yml = readFileSync(new URL('../.github/workflows/db-guards.yml', import.meta.url), 'utf8')
  it('starts the database through this script and still checks the exclusion afterwards', () => {
    expect(yml).toMatch(/node scripts\/supabase-start\.mjs \/tmp\/supabase-start\.log/)
    expect(yml).not.toMatch(/^\s*supabase start -x mailpit/m)
    expect(yml).toContain("grep -q 'not valid to exclude' /tmp/supabase-start.log")
    expect(yml).toMatch(/grep -qE 'inbucket\|mailpit'/)
  })
})
