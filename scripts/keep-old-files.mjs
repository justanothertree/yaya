#!/usr/bin/env node
/**
 * Keeps a build's files on the site for a day after a newer build replaces it, so a page somebody
 * already has open still finds what it asks for. `node scripts/keep-old-files.mjs dist`, run by
 * .github/workflows/deploy.yml between the build and the upload.
 *
 * A deploy replaces the whole site, and most of it changes name each time: the commit is written
 * into the site's first script, so any commit renames that and everything that imports it. Two real
 * deploys (31 Dec 2026) shared 42 names out of 101, and the rest were a 404 from then on.
 *
 * ⚠️ THE LIVE SITE IS THE STORE. Each deploy publishes a list beside its files (`build-files.json`:
 * every hashed file, its size, its sha256, and when it stopped being current), and the next one
 * reads that and copies over what is still inside its day. A cache or a saved artifact would be a
 * second record, and it could disagree with what people were handed: written by a run that was
 * cancelled before it went out, or expired by a quiet week, which is when an old page is most
 * likely to be sitting open.
 *
 * ⚠️ THE DAY STARTS WHEN A FILE STOPS BEING CURRENT, not when it was built. A build from last week
 * is what everybody has open until the next deploy.
 *
 * ⚠️ NOTHING IN HERE MAY STOP A DEPLOY. No list, half a list, a site that will not answer: say so,
 * and go out with this build alone, which is what every deploy did before this. An old page then
 * loads itself again (docs/OPEN-DECISIONS.md §96).
 *
 * ⚠️ HASHED NAMES ONLY. index.html, sw.js and the rest keep their names from build to build, so an
 * old copy would be the page or the worker going back in time. And a file in this build is never
 * written over.
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const LIST = 'build-files.json'
export const DAY = 24 * 60 * 60 * 1000
/**
 * The most the old files may weigh, in bytes. GitHub Pages allows a site 1 GB. A deploy leaves
 * about 5 MB behind, so this holds about forty. The busiest 24 hours so far had 58 (22 Nov 2026): on
 * a day like that the oldest go early, and their pages load themselves again (§96).
 */
export const MOST = 200_000_000

/** `assets/<name>-<8 character hash>.<kind>`, in that folder and no deeper, and never a page */
export const HASHED = /^assets\/[\w.-]+-[\w-]{8}\.(?!html?$)[a-z0-9]+$/

/** the whole of the asking, however much there is: the deploy goes out with what has arrived */
const PATIENCE = 60_000
const EACH = 15_000
/** before a second try, because a site that has just stumbled is often well again by then */
const REST = 2_000
const AT_ONCE = 8
/** one file that will not come is one file; this many is a site in trouble, and visitors use it */
const MISSES = 10

const sha256 = (body) => createHash('sha256').update(body).digest('hex')
const mb = (files) => `${(files.reduce((sum, f) => sum + f.bytes, 0) / 1e6).toFixed(1)} MB`

/**
 * The live site's list, each file with the moment it left, or null for something that is not a
 * list. An entry that makes no sense is left out.
 */
export function readList(text, at) {
  let files
  try {
    files = JSON.parse(text).files
  } catch {
    /* half a list, or a page where the list should be */
  }
  if (!files) return null
  return Object.entries(files).flatMap(([file, e]) => {
    /* no time on it means it is in the live build, and this deploy is what replaces that. A clock
       ahead of this one must not buy a file more than its day */
    const left = e?.left ? Math.min(Date.parse(e.left), at) : at
    const sound = HASHED.test(file) && e?.bytes >= 0 && !Number.isNaN(left)
    return sound ? [{ file, bytes: e.bytes, sha256: e.sha256, left }] : []
  })
}

/**
 * What to carry over, newest first: when there is too much, or no time, it is the oldest that go
 * without. The first one that does not fit ends it, so what is left out is always older than what
 * is kept.
 */
export function choose(live, current, at) {
  const old = live.filter((e) => !current.has(e.file)).sort((a, b) => b.left - a.left)
  const inside = old.filter((e) => at - e.left < DAY)
  let weight = 0
  const keep = inside.filter((e) => (weight += e.bytes) <= MOST)
  return { keep, over: inside.slice(keep.length), aged: old.length - inside.length }
}

/**
 * One file off the live site: its status, and its bytes if it was there. 0 is no answer at all.
 *
 * ⚠️ IT KEEPS ITS OWN TIME, and does not leave that to fetch. Once a file has begun to arrive and then
 * stalls, fetch may never hear the signal it was given (seen in Node 22). One such file held this
 * step until the workflow ended it, with nothing kept.
 */
async function ask(fetchIt, url, until, rest) {
  let status = 0
  for (let go = 0; go < 2 && !until.aborted; go++) {
    if (go) await new Promise((ready) => setTimeout(ready, rest))
    const stop = new AbortController()
    const late = new Promise((_, no) => stop.signal.addEventListener('abort', no))
    const halt = () => stop.abort()
    const clock = setTimeout(halt, EACH)
    until.addEventListener('abort', halt)
    try {
      /* a redirect would be some other address answering for this one */
      const asked = fetchIt(url, { redirect: 'error', signal: stop.signal })
      const res = await Promise.race([asked, late])
      const body = Buffer.from(await Promise.race([res.arrayBuffer(), late]))
      status = res.status
      if (status === 200) return { status, body }
      if (status === 404 || status === 429) break
    } catch {
      status = 0
    } finally {
      clearTimeout(clock)
      until.removeEventListener('abort', halt)
    }
  }
  return { status }
}

export async function keepOldFiles({
  dist,
  site,
  at = Date.now(),
  build = '',
  drop = false,
  until = AbortSignal.timeout(PATIENCE),
  rest = REST,
  fetchIt = fetch,
  say = console.log,
}) {
  /* both of these show on the run's own page, with no need to open the log */
  const note = (text) => say(`::notice title=Old files::${text}`)
  const warn = (text) => say(`::warning title=Old files::${text}`)
  const current = new Map()
  for (const name of readdirSync(join(dist, 'assets'))) {
    const file = `assets/${name}`
    if (!HASHED.test(file)) continue
    const body = readFileSync(join(dist, file))
    current.set(file, { file, bytes: body.length, sha256: sha256(body) })
  }
  const writeList = (old) => {
    const files = {}
    for (const { file, bytes, sha256, left } of [...current.values(), ...old])
      files[file] = { bytes, sha256, left: left && new Date(left).toISOString() }
    writeFileSync(join(dist, LIST), JSON.stringify({ build, files }))
  }
  /* ⚠️ FIRST, before anything that can fail: whatever happens below, the NEXT deploy can keep this
     build's files */
  writeList([])
  if (drop) return note('Asked to take the old files off the site, so none were kept.')

  const got = await ask(fetchIt, site + LIST, until, rest)
  const live = got.body && readList(got.body.toString(), at)
  if (!live) {
    const why = got.body ? 'was not one' : got.status ? `answered ${got.status}` : 'did not answer'
    return warn(
      `asked the live site for ${LIST} and it ${why}, so nothing was kept. ` +
        `A 404 is right on the first deploy that has this step.`,
    )
  }

  const { keep, over, aged } = choose(live, current, at)
  const queue = [...keep]
  const have = []
  let misses = 0
  const worker = async () => {
    while (queue.length && misses < MISSES && !until.aborted) {
      const e = queue.shift()
      const { status, body } = await ask(fetchIt, site + e.file, until, rest)
      /* a page that says 200, or half a file, is not the file. And 429 is the site asking for a
         rest, while it is serving visitors, so that one is enough */
      if (body?.length === e.bytes && sha256(body) === e.sha256) have.push({ ...e, body })
      else misses += status === 429 ? MISSES : 1
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))

  /* `wx`: refuse, never replace. choose() has already left out every name in this build */
  for (const e of have) writeFileSync(join(dist, e.file), e.body, { flag: 'wx' })
  writeList(have)

  const builds = new Set(have.map((e) => e.left)).size
  note(
    `This build's files are ${mb([...current.values()])}. ` +
      `Kept from the last day: ${have.length}, ${mb(have)}, from older builds: ${builds}. ` +
      `Let go because their day was up: ${aged}.`,
  )
  if (over.length) warn(`Let go because there was too much: ${over.length}, ${mb(over)}.`)
  const lost = keep.length - have.length
  if (lost) warn(`Did not come back from the live site: ${lost}.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dist = process.argv[2] ?? 'dist'
  try {
    await keepOldFiles({
      dist,
      /* the address this build is about to be published at, so there is one place that says it */
      site: `https://${readFileSync(join(dist, 'CNAME'), 'utf8').trim()}/`,
      build: process.env.GITHUB_SHA?.slice(0, 7),
      drop: process.env.DROP_OLD_FILES === 'true',
    })
  } catch (err) {
    console.log(`::warning title=Old files::this step failed and the deploy goes on: ${err}`)
  }
  /* a download that stalled would keep this running after its work is done. With nothing left open it
     has ended by itself before this comes round */
  setTimeout(() => process.exit(0), 500).unref()
}
