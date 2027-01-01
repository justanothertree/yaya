import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DAY, HASHED, LIST, MOST, choose, keepOldFiles } from './keep-old-files.mjs'

/**
 * An old page finding its files for a day, asked of a pretend host: a Map of what is live, which a
 * deploy replaces whole, the way GitHub Pages does.
 *
 * ⚠️ WHAT IS ASKED IS THE PAGE'S QUESTION, "is every file my build had still there, with the bytes
 * it had", and never "is it in the list". The list is only the script's own word for it.
 */
const HOUR = DAY / 24
const T0 = Date.parse('2026-12-28T00:00:00Z')
const SITE = 'https://site.test/'
const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const hash8 = (s) => createHash('sha256').update(s).digest('base64url').slice(0, 8)

/** a build: { name: text }, with a hash of the text put in each name, and a page */
function built(files) {
  const out = { 'index.html': `page of ${Object.values(files).join()}`, CNAME: 'site.test' }
  for (const [name, text] of Object.entries(files)) {
    const [stem, kind] = name.split('.')
    out[`assets/${stem}-${hash8(text)}.${kind}`] = text
  }
  return out
}
const v = (n) => built({ 'index.js': `entry ${n}`, 'Room.js': `room ${n}`, 'react.js': 'react' })
const room = Object.keys(v(1)).find((f) => f.includes('Room'))

function onDisk(files) {
  const dist = mkdtempSync(join(tmpdir(), 'yaya-keep-'))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dist, name)), { recursive: true })
    writeFileSync(join(dist, name), text)
  }
  return dist
}

function host() {
  const h = { live: new Map(), asked: [], answer: null }
  h.fetchIt = async (url, { signal }) => {
    const file = url.slice(SITE.length)
    h.asked.push(file)
    const odd = await h.answer?.(file, signal)
    if (odd) return odd
    return h.live.has(file)
      ? new Response(h.live.get(file))
      : new Response('<!doctype html>not found', { status: 404 })
  }
  /** build it, run the step, and put it live unless told that the deploy never happened */
  h.deploy = async (files, at, { goesOut = true, ...opts } = {}) => {
    const dist = onDisk(files)
    const said = []
    const say = (line) => said.push(line)
    await keepOldFiles({ dist, site: SITE, at, fetchIt: h.fetchIt, say, rest: 0, ...opts })
    const site = new Map()
    for (const f of readdirSync(dist, { recursive: true, withFileTypes: true }))
      if (f.isFile()) {
        const full = join(f.parentPath, f.name)
        site.set(full.slice(dist.length + 1).replaceAll('\\', '/'), readFileSync(full))
      }
    rmSync(dist, { recursive: true })
    if (goesOut) h.live = site
    return said.join('\n')
  }
  return h
}

/** which of a build's files an old page of it would not get */
const missing = (h, files) =>
  Object.keys(files).filter((f) => HASHED.test(f) && String(h.live.get(f)) !== files[f])

/** a request nobody answers, given up on when the script gives up, as fetch does it */
const never = (signal) =>
  new Promise((_, no) => {
    if (signal.aborted) no(signal.reason)
    signal.addEventListener('abort', () => no(signal.reason))
  })

describe('a day', () => {
  it('starts when a build is replaced, however long it had been up', async () => {
    const h = host()
    await h.deploy(v(1), T0)
    /* a quiet week, then a deploy: this is the page most people have open */
    await h.deploy(v(2), T0 + 7 * DAY)
    await h.deploy(v(3), T0 + 8 * DAY - HOUR)
    expect(missing(h, v(1))).toEqual([])
    await h.deploy(v(4), T0 + 8 * DAY + HOUR)
    /* react.js is in every build, so it is only the other two that go */
    expect(missing(h, v(1))).toHaveLength(2)
    expect(missing(h, v(2))).toEqual([])
    expect(missing(h, v(3))).toEqual([])
  })

  it('starts again for a file that comes back and leaves again', async () => {
    const h = host()
    await h.deploy(v(1), T0)
    await h.deploy(v(2), T0 + HOUR)
    await h.deploy(v(1), T0 + 20 * HOUR)
    await h.deploy(v(3), T0 + 30 * HOUR)
    await h.deploy(v(4), T0 + 50 * HOUR)
    expect(missing(h, v(1))).toEqual([])
  })

  it('is not started by a build that never went out', async () => {
    const h = host()
    await h.deploy(v(1), T0)
    await h.deploy(v(2), T0 + 2 * DAY, { goesOut: false })
    await h.deploy(v(3), T0 + 4 * DAY)
    await h.deploy(v(4), T0 + 5 * DAY - HOUR)
    expect(missing(h, v(1))).toEqual([])
  })

  it('holds for every page of twenty deploys in one day, and clears up after them', async () => {
    const h = host()
    for (let n = 1; n <= 20; n++) await h.deploy(v(n), T0 + n * HOUR)
    for (let n = 1; n <= 20; n++) expect(missing(h, v(n)), `build ${n}`).toEqual([])
    await h.deploy(v(21), T0 + 4 * DAY)
    await h.deploy(v(22), T0 + 6 * DAY)
    /* index.html, CNAME, the list, this build's three, and the two of build 21's that changed */
    expect(h.live.size).toBe(8)
  })
})

describe('what is never carried', () => {
  it('a page, the worker, or anything outside assets, whatever the list says', async () => {
    const h = host()
    const names = [
      'index.html',
      'sw.js',
      '404.html',
      'assets/plain.js',
      'assets/index-abcd1234.html',
      'assets/../index-abcd1234.js',
      '../dist-abcd1234.js',
      'assets/a/b-abcd1234.js',
      '/etc/x-abcd1234.js',
    ]
    for (const f of names) h.live.set(f, 'stale')
    const e = { bytes: 5, sha256: sha256('stale') }
    h.live.set(LIST, JSON.stringify({ files: Object.fromEntries(names.map((f) => [f, e])) }))
    await h.deploy(v(2), T0)
    expect(h.asked).toEqual([LIST])
    expect([...h.live.keys()].sort()).toEqual([...Object.keys(v(2)), LIST].sort())
  })

  it('a file over the top of one this build has', async () => {
    const h = host()
    h.live.set(room, 'other')
    const files = { [room]: { bytes: 5, sha256: sha256('other') } }
    h.live.set(LIST, JSON.stringify({ files }))
    await h.deploy(v(1), T0)
    expect(missing(h, v(1))).toEqual([])
  })

  it('a file that comes back as something else', async () => {
    const h = host()
    await h.deploy(v(1), T0)
    /* a host that answers for a missing file with a page, and says 200 */
    h.answer = (f) => f === room && new Response('<!doctype html>')
    const said = await h.deploy(v(2), T0 + HOUR)
    expect(h.live.has(room)).toBe(false)
    expect(missing(h, v(1))).toEqual([room])
    expect(said).toContain('::warning title=Old files::Did not come back from the live site: 1.')
    /* and it is not promised to the next deploy */
    expect(String(h.live.get(LIST))).not.toContain(room)
  })

  it('more than there is room for: the oldest go, and nothing older is fitted in after', () => {
    const live = [0.1, 0.6, 0.3, 0.6].map((part, i) => ({
      file: `f${i}`,
      bytes: MOST * part,
      left: T0 + i,
    }))
    const { keep, over } = choose(live, new Map(), T0 + HOUR)
    expect(keep.map((e) => e.file)).toEqual(['f3', 'f2'])
    expect(over.map((e) => e.file)).toEqual(['f1', 'f0'])
    /* GitHub Pages allows a site 1 GB */
    expect(MOST).toBeLessThan(1e9 / 4)
  })
})

describe('the deploy goes out', () => {
  const cases = {
    'no list yet': () => new Response('gone', { status: 404 }),
    'a page where the list should be': () => new Response('<!doctype html>'),
    'half a list': () => new Response('{"build":"","files":{"assets/ind'),
    'a list of another shape': () => new Response('[1,2]'),
    'a host in trouble': () => new Response('', { status: 503 }),
    'no connection': () => Promise.reject(new TypeError('fetch failed')),
    'a host that never answers': (f, signal) => never(signal),
  }
  for (const [name, answer] of Object.entries(cases))
    it(`with ${name}`, async () => {
      const h = host()
      await h.deploy(v(1), T0)
      h.answer = answer
      const said = await h.deploy(v(2), T0 + HOUR, { until: AbortSignal.timeout(300) })
      expect(missing(h, v(2))).toEqual([])
      expect(said).toContain('::warning')
      /* and the one after it is not hurt by this one */
      h.answer = null
      await h.deploy(v(3), T0 + 2 * HOUR)
      expect(missing(h, v(2))).toEqual([])
    })

  /* the second is a real response that never ends and is never told to stop, as Node's can be */
  const stalls = {
    'when a file does not come': (signal) => never(signal),
    'when a file stops half way': () =>
      new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(1)) })),
  }
  for (const [name, stall] of Object.entries(stalls))
    it(`with what had arrived, ${name}`, async () => {
      const h = host()
      await h.deploy(v(1), T0)
      const stop = new AbortController()
      h.answer = async (f, signal) => {
        if (f !== room) return null
        /* ⚠️ counted in turns and not in time, so a slow machine cannot end it before the others */
        for (let i = 0; i < 100; i++) await new Promise((go) => setImmediate(go))
        setImmediate(() => stop.abort())
        return stall(signal)
      }
      await h.deploy(v(2), T0 + HOUR, { until: stop.signal })
      expect(missing(h, v(1))).toEqual([room])
    })

  it('with all of them, when the site stumbles over the list and is well again', async () => {
    const h = host()
    await h.deploy(v(1), T0)
    let well = false
    h.answer = () => {
      if (well) return null
      setTimeout(() => (well = true), 20)
      return new Response('', { status: 503 })
    }
    await h.deploy(v(2), T0 + HOUR, { rest: 200 })
    expect(missing(h, v(1))).toEqual([])
  })

  for (const status of [429, 503])
    it(`and stops asking a host that goes on answering ${status}`, async () => {
      const h = host()
      const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`R${i}.js`, `r${i}`]))
      await h.deploy(built(many), T0)
      h.asked = []
      h.answer = (f) => f !== LIST && new Response('', { status })
      await h.deploy(v(2), T0 + HOUR)
      expect(h.asked.length).toBeLessThan(status === 429 ? 10 : 40)
    })

  it('without the old files when that is asked for, and the next one keeps this one', async () => {
    const h = host()
    await h.deploy(v(1), T0)
    await h.deploy(v(2), T0 + HOUR, { drop: true })
    expect(missing(h, v(1))).toHaveLength(2)
    await h.deploy(v(3), T0 + 2 * HOUR)
    expect(missing(h, v(2))).toEqual([])
  })
})

describe('as the workflow runs it', () => {
  const run = (dist, env) =>
    spawnSync(process.execPath, ['scripts/keep-old-files.mjs', dist], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
    })

  it('ends well with nothing to work on, and says so', () => {
    const dist = onDisk({})
    const { status, stdout } = run(dist)
    rmSync(dist, { recursive: true })
    expect(stdout).toContain('::warning title=Old files::this step failed')
    expect(status).toBe(0)
  })

  it('the tick box asks the live site for nothing', () => {
    const dist = onDisk(v(1))
    const { stdout } = run(dist, { DROP_OLD_FILES: 'true', GITHUB_SHA: '0123456789' })
    const list = JSON.parse(readFileSync(join(dist, LIST), 'utf8'))
    rmSync(dist, { recursive: true })
    expect(stdout).toContain('::notice title=Old files::Asked to take the old files off')
    expect(list.build).toBe('0123456')
    expect(Object.keys(list.files)).toHaveLength(3)
  })

  it('after the build, before the upload, and unable to stop either', () => {
    const yml = readFileSync('.github/workflows/deploy.yml', 'utf8')
    const steps = yml.split(/^ {6}- /m)
    const at = (s) => steps.findIndex((step) => step.includes(s))
    const mine = at('run: node scripts/keep-old-files.mjs dist')
    expect(at('run: npm run build')).toBeGreaterThan(0)
    expect(mine).toBeGreaterThan(at('run: npm run build'))
    expect(at('uses: actions/upload-pages-artifact')).toBeGreaterThan(mine)
    expect(steps[mine]).toMatch(/^ +continue-on-error: true$/m)
    expect(steps[mine]).toMatch(/^ +timeout-minutes: [1-5]$/m)
    expect(steps[mine]).toContain('DROP_OLD_FILES: ${{ inputs.drop_old_files }}')
  })

  it('and the names Vite gives are the names it looks for', () => {
    /* off a real build: a hash may hold a dash or an underscore, and so may a name */
    for (const f of [
      'index-5M3W__nQ.js',
      'mixer-ojP-BLf6.js',
      'rnnoise_simd-BsE3sPy6.wasm',
      'singer-vibe-DGjtQnQQ.js',
      'GpuLab-D1H_4VbJ.css',
    ])
      expect(`assets/${f}`).toMatch(HASHED)
    /* everything Vite puts in assets has a hash; a file of ours put there would not */
    expect(existsSync('public/assets')).toBe(false)
  })
})
