import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * What the front door can reach, read from the source.
 *
 * ⚠️ WHAT THIS WALKS, AND WHAT IT DOES NOT. It starts at the landing page, EvanCook.tsx, and
 * follows what that file imports, and what those import, the way a bundler does. It does NOT walk
 * the first bundle. The site is one app: App.tsx imports this page by name and imports the
 * account's client, the members' stores and a good deal else beside it, so all of that is in the
 * same download whatever this page does. An earlier version of this note said "a module that is
 * not in the bundle cannot ask", which was a sentence about a bundle it never walked.
 *
 * What a walk from the page CAN hold is narrower and still worth holding:
 *
 *   - THE PAGE ITSELF CANNOT ASK. Nothing it imports is a members' room, a saved-work store or
 *     the account's client — by path, for the modules that are named for what they are — and
 *     nothing it imports touches this browser's storage or the network at all, except the two
 *     files and the two reasons written down below. That second rule is about what a module DOES
 *     and not what it is called: `localStorage.getItem('pets_v1')` typed straight into a file on
 *     this page passed every rule this file used to have.
 *   - NOTHING IS HANDED IN. The page takes one prop, a yes or no, and reads no context.
 *   - WHAT IT ADDS IS SMALL. The files that are in the first download because of this page,
 *     wherever they are filed, are held to a size, in code rather than in comments.
 *   - AND THE PAINTER WAITS. Nothing that draws a minion is imported by name: the stroke painter,
 *     the rig and `PetView` are fetched on their own, through one file (drawn.tsx). The app
 *     keeps them out of the first download (scripts/boot-graph.test.mjs holds two of them by
 *     name, from main.tsx); this holds all of them, from the page.
 *
 * ⚠️ AND WHAT IT CANNOT SEE. A value another module leaves on `window`, anything the app's shell
 * draws round the page (the navigation, the minion in the corner), and what the built bundle
 * weighs: that last is a measurement with a date on it and docs/2026-12-22-landing-front-door.md
 * has it. landing.a11y.test.tsx is the other half, asked of the page while it runs.
 *
 * ⚠️ STATIC AND DYNAMIC ARE DIFFERENT ANSWERS. `import x from` arrives with the page; `import()`
 * is fetched when somebody asks. Both are followed, all the way down, and reported apart: what
 * loads later is allowed to be heavy, and is still not allowed to reach the account.
 */

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
})

/** the ways a page reaches something kept in this browser, or something over the network */
const STORES = ['localStorage', 'sessionStorage', 'indexedDB', 'caches']
const WIRES = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'BroadcastChannel',
  'RTCPeerConnection',
]
/** and the ones that are only ever a property of something: `navigator.sendBeacon`, `document.cookie` */
const REACHED_THROUGH = ['sendBeacon', 'cookie', 'serviceWorker']
/** what a global is a property of, when it is written the long way: `window.localStorage` */
const GLOBAL_OBJECTS = /^(window|globalThis|self)$/

type Found = {
  /** imported by name: it arrives with the file */
  now: string[]
  /** imported on demand, by a name the walk can follow */
  later: string[]
  /** code or data brought in some way the walk cannot follow */
  odd: string[]
  /** storage and network globals the file uses */
  reach: string[]
}

/** is this identifier written where a type goes, and so erased? */
function inAType(node: ts.Node): boolean {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isTypeNode(n)) return true
    if (ts.isStatement(n)) return false
  }
  return false
}

/** what a file imports, and what it reaches for, read with TypeScript's own parser */
function read(path: string, text: string): Found {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const now: string[] = []
  const later: string[] = []
  const odd: string[] = []
  const reach = new Set<string>()
  for (const st of file.statements) {
    /* `import type` and `export type … from` are erased, and bring nothing in. `import { type A }`
       is NOT skipped: under verbatimModuleSyntax it still leaves `import {} from` behind. */
    if (ts.isImportDeclaration(st) && !st.importClause?.isTypeOnly) {
      if (ts.isStringLiteral(st.moduleSpecifier)) now.push(st.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(st) && !st.isTypeOnly && st.moduleSpecifier) {
      if (ts.isStringLiteral(st.moduleSpecifier)) now.push(st.moduleSpecifier.text)
    }
  }
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [what] = node.arguments
      if (what && ts.isStringLiteralLike(what)) later.push(what.text)
      else odd.push(`import(${what?.getText() ?? ''})`)
    }
    /* `import.meta.glob(…)` is a whole folder by a pattern; `import.meta.url` is how a worker or
       an asset is named. Neither is a specifier this walk can follow. */
    if (ts.isMetaProperty(node) && ts.isPropertyAccessExpression(node.parent)) {
      const name = node.parent.name.text
      if (name.startsWith('glob') || name === 'url') odd.push(`import.meta.${name}`)
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression))
      if (/^(Shared)?Worker$/.test(node.expression.text)) odd.push(`new ${node.expression.text}`)
    if (ts.isIdentifier(node) && !inAType(node)) {
      const parent = node.parent
      /* the `b` of `a.b` */
      const isMember = ts.isPropertyAccessExpression(parent) && parent.name === node
      /* the `b` of `{ b: 1 }`, or of a class or an interface: a name being given, not used */
      const isLabel =
        (ts.isPropertyAssignment(parent) ||
          ts.isPropertySignature(parent) ||
          ts.isMethodDeclaration(parent) ||
          ts.isPropertyDeclaration(parent)) &&
        parent.name === node
      if (STORES.includes(node.text) || WIRES.includes(node.text)) {
        /* ⚠️ `thing.fetch()` IS SOMEBODY ELSE'S METHOD AND `window.fetch()` IS THE NETWORK. A
           member only counts when what it hangs off is the global object. A bare name always
           counts — including a local that merely shares the name, which fails safe: rename it. */
        if (isMember ? GLOBAL_OBJECTS.test(parent.expression.getText()) : !isLabel)
          reach.add(node.text)
      }
      if (isMember && REACHED_THROUGH.includes(node.text)) reach.add(`.${node.text}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { now, later, odd, reach: [...reach].sort() }
}

/** `./x` seen from `/src/a/b.ts`, as the path of a file that exists */
function resolve(from: string, spec: string): string | null {
  const parts = from.split('/').slice(0, -1)
  for (const seg of spec.replace(/\?.*$/, '').split('/')) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  const base = parts.join('/')
  for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx'])
    if (base + ext in sources) return base + ext
  return null
}

type Closure = {
  /** every source file reached by name */
  files: Set<string>
  /** every package imported by name, and who asked for it */
  packages: Map<string, string>
  /** every source file imported on demand, and who asked for it */
  later: Map<string, string>
  /** every package imported on demand, and who asked for it */
  laterPackages: Map<string, string>
  /** anything that is neither a package nor a source file we can read (css, json, an asset) */
  other: Set<string>
  /** every import the walk could not follow, with the file it is in */
  odd: string[]
  /** every file that reaches for storage or the network, and what it reaches for */
  reach: Map<string, string[]>
}

/** each entry is walked once: a dozen tests ask about the same two walks */
const walked = new Map<string, Promise<Closure>>()
function closureOf(entry: string): Promise<Closure> {
  let walk = walked.get(entry)
  if (!walk) walked.set(entry, (walk = walkFrom(entry)))
  return walk
}

/** `without` is one file the walk does not enter, as though nothing imported it */
async function walkFrom(entry: string, without?: string): Promise<Closure> {
  const out: Closure = {
    files: new Set(),
    packages: new Map(),
    later: new Map(),
    laterPackages: new Map(),
    other: new Set(),
    odd: [],
    reach: new Map(),
  }
  const queue = [entry]
  while (queue.length) {
    const path = queue.pop()!
    if (out.files.has(path) || path === without) continue
    out.files.add(path)
    const found = read(path, await sources[path]())
    if (found.reach.length) out.reach.set(path, found.reach)
    for (const o of found.odd) out.odd.push(`${path}: ${o}`)
    for (const spec of found.now) {
      if (!spec.startsWith('.')) out.packages.set(spec, path)
      else {
        const to = resolve(path, spec)
        if (to) queue.push(to)
        else out.other.add(spec.replace(/^.*\//, ''))
      }
    }
    for (const spec of found.later) {
      if (!spec.startsWith('.')) out.laterPackages.set(spec, path)
      else {
        const to = resolve(path, spec)
        if (to) out.later.set(to, path)
        else out.other.add(spec.replace(/^.*\//, ''))
      }
    }
  }
  return out
}

/**
 * Everything fetched on demand, ALL THE WAY DOWN: what the page asks for later, what those ask
 * for later, and so on. One level was all this used to follow, so a room two `import()`s away
 * was a room this file had never heard of.
 */
async function laterOf(entry: string): Promise<Map<string, Closure>> {
  const out = new Map<string, Closure>()
  const queue = [...(await closureOf(entry)).later.keys()]
  while (queue.length) {
    const path = queue.pop()!
    if (out.has(path)) continue
    const closure = await closureOf(path)
    out.set(path, closure)
    queue.push(...closure.later.keys())
  }
  return out
}

const ENTRY = '/src/sections/EvanCook.tsx'
/** where the app starts: what this reaches by name is the first download */
const APP = '/src/main.tsx'

/** the first download as it would be with the front door left out of it */
let shell: Promise<Closure> | undefined
const withoutThePage = () => (shell ??= walkFrom(APP, ENTRY))

/**
 * Rooms and stores that belong to somebody with an account, or that are a room's worth of code.
 *
 * ⚠️ ONE THING EACH, AND EACH ONE HAS TO NAME A FILE THAT EXISTS. These used to be alternations
 * — `sections/(GpuLab|…|Lounge|Feed)` — and six of the alternatives matched nothing at all: a
 * folder that was renamed, a room that never had that name. A rule that can match nothing is a
 * rule that passes for ever, so the first test below asks every one of them to find something.
 */
const NOT_ON_THE_FRONT_DOOR: Array<[RegExp, string]> = [
  [/^\/src\/sections\/(?!EvanCook\.tsx$|work\.ts$)/, 'another room'],
  [/^\/src\/chronicle\//, 'Chronicle'],
  [/^\/src\/circuit\//, 'the Circuit'],
  [/^\/src\/finance\//, 'Investments, and the client every call to the account goes through'],
  [/^\/src\/library\//, 'the saved library'],
  [/^\/src\/lab\//, 'the Lab'],
  [/^\/src\/voice\//, 'calls'],
  [/^\/src\/party\//, 'what rides on a call'],
  [/^\/src\/feed\//, 'the feed'],
  [/^\/src\/pictures\//, 'members’ pictures'],
  [/^\/src\/auth\//, 'joining'],
  [/^\/src\/notify\//, 'somebody’s phone alerts'],
  [/^\/src\/drafts\//, 'drafts kept on this device'],
  [/^\/src\/instrument\//, 'the Instrument'],
  [/^\/src\/lib\//, 'reads from the account'],
  [/^\/src\/dev\//, 'a workbench'],
  [/^\/src\/backup\.ts$/, 'a copy of everything saved on this device'],
  [/^\/src\/hooks\/useMe\.ts$/, 'who is signed in'],
  [/^\/src\/hooks\/usePresence\.ts$/, 'who is online'],
  [/^\/src\/hooks\/useNotifications\.ts$/, 'somebody’s notifications'],
  [/^\/src\/park\/ParkRoom\.tsx$/, 'the park itself'],
  [/^\/src\/park\/MapMaker\.tsx$/, 'the map maker'],
  [/^\/src\/park\/room\.ts$/, 'the park’s connection'],
  [/^\/src\/park\/maps\.ts$/, 'somebody’s saved maps'],
  [/^\/src\/park\/mapsCloud\.ts$/, 'maps on the account'],
  [/^\/src\/park\/records\.ts$/, 'somebody’s wins in the park'],
  [/^\/src\/pets\/pets\.ts$/, 'somebody’s saved minions'],
  [/^\/src\/pets\/companion\.ts$/, 'the minion somebody keeps beside them'],
  [/^\/src\/pets\/PetCompanion\.tsx$/, 'the minion in the corner of every room'],
  [/^\/src\/pets\/PetsRoom\.tsx$/, 'the minions room'],
  [/^\/src\/draw\/gallery\.ts$/, 'somebody’s saved pictures'],
  [/^\/src\/draw\/paintDraft\.ts$/, 'a picture somebody has not finished'],
  [/^\/src\/audio\/library\.ts$/, 'somebody’s saved songs'],
  [/^\/src\/audio\/takes\.ts$/, 'somebody’s recordings'],
  [/^\/src\/ui\/savedKits\.ts$/, 'somebody’s saved kits'],
  [/^\/src\/game\/leaderboard\.ts$/, 'the leaderboard, which asks the server'],
  [/^\/src\/game\/handle\.ts$/, 'the name somebody typed for Snake'],
  [/^\/src\/gpu\/[A-Za-z]+Demo\.tsx$/, 'a Lab toy'],
  [/^\/src\/gpu\/[A-Za-z]+Stage\.tsx$/, 'the stage a Lab toy is drawn on'],
]

/** what a path is, if it is something the front door may not bring in */
const forbidden = (path: string) => NOT_ON_THE_FRONT_DOOR.find(([re]) => re.test(path))?.[1]

/** the bytes of a file's code: comments out, runs of space down to one */
const printer = ts.createPrinter({ removeComments: true })
function codeBytes(path: string, text: string): number {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  return new TextEncoder().encode(printer.printFile(file).replace(/\s+/g, ' ')).length
}

/** every source file's text: asked for once, and all at once */
let everything: Promise<Array<[string, string]>> | undefined
const wholeSite = () =>
  (everything ??= Promise.all(
    Object.keys(sources)
      .sort()
      .map(async (path): Promise<[string, string]> => [path, await sources[path]()]),
  ))

/** every file in which something is called by one of these names: `x.signUp(…)` */
async function callers(names: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {}
  for (const [path, text] of await wholeSite()) {
    /* the cheap test first: parsing a thousand files for five words is most of a second */
    if (!names.some((n) => text.includes(n))) continue
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const name = node.expression.name.text
        if (names.includes(name) && !(out[name] ??= []).includes(path)) out[name].push(path)
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return out
}

describe('the walker itself, before anything it says is believed', () => {
  it('reads an import that breaks across lines, and one that only has side effects', () => {
    const got = read(
      '/x.tsx',
      "import {\n  a,\n  b,\n} from './many'\nimport './style.css'\nexport { c } from './again'\n",
    )
    expect(got.now).toEqual(['./many', './style.css', './again'])
  })

  it('skips what is erased, and keeps what only looks erased', () => {
    const got = read(
      '/x.ts',
      "import type { A } from './gone'\nexport type { B } from './gone-too'\nimport { type C } from './stays'\n",
    )
    expect(got.now).toEqual(['./stays'])
  })

  it('tells an import on demand from an import by name', () => {
    const got = read('/x.ts', "const go = () => import('./lazy')\nimport './eager'\n")
    expect(got.now).toEqual(['./eager'])
    expect(got.later).toEqual(['./lazy'])
    expect(got.odd).toEqual([])
  })

  it('says so when something is brought in a way it cannot follow', () => {
    const got = read(
      '/x.ts',
      [
        'const a = (name: string) => import(name)',
        "const b = import.meta.glob('./rooms/*.tsx')",
        "const c = new Worker(new URL('./w.ts', import.meta.url))",
        "const d = import('./followed')",
      ].join('\n'),
    )
    expect(got.odd).toEqual(['import(name)', 'import.meta.glob', 'new Worker', 'import.meta.url'])
    expect(got.later).toEqual(['./followed'])
  })

  it('finds a module from the folder beside it, with or without its ending', () => {
    expect(resolve('/src/site/HomeMinion.tsx', '../pets/PetView')).toBe('/src/pets/PetView.tsx')
    expect(resolve('/src/site/HomeMinion.tsx', './sampleMinion')).toBe('/src/site/sampleMinion.ts')
    expect(resolve('/src/site/HomeMinion.tsx', './not-a-file')).toBeNull()
  })

  it('sees a reach for this browser’s storage, however it is written', () => {
    const reach = (text: string) => read('/x.ts', text).reach
    expect(reach("const a = localStorage.getItem('pets_v1')")).toEqual(['localStorage'])
    expect(reach("const a = window.localStorage.getItem('pets_v1')")).toEqual(['localStorage'])
    expect(reach('const s = sessionStorage')).toEqual(['sessionStorage'])
    expect(reach("const db = indexedDB.open('drafts')")).toEqual(['indexedDB'])
    expect(reach('const c = document.cookie')).toEqual(['.cookie'])
    /* handed on rather than used: it is still a reach */
    expect(reach('keep({ localStorage })')).toEqual(['localStorage'])
  })

  it('sees a reach for the network, however it is written', () => {
    const reach = (text: string) => read('/x.ts', text).reach
    expect(reach("const r = await fetch('/api')")).toEqual(['fetch'])
    expect(reach("const r = await globalThis.fetch('/api')")).toEqual(['fetch'])
    expect(reach("const w = new WebSocket('wss://x')")).toEqual(['WebSocket'])
    expect(reach("navigator.sendBeacon('/log', 'x')")).toEqual(['.sendBeacon'])
    expect(reach('const x = new XMLHttpRequest()')).toEqual(['XMLHttpRequest'])
  })

  it('and does not mistake a mention for one', () => {
    const reach = (text: string) => read('/x.ts', text).reach
    /* a comment, a string, a type, somebody else's method and a label are none of them a reach */
    expect(reach('/* reads localStorage, and would fetch() if it could */ const a = 1')).toEqual([])
    expect(reach("const a = 'localStorage'")).toEqual([])
    expect(reach('let s: typeof localStorage | null = null')).toEqual([])
    expect(reach("const a = sprites.fetch('bubble')")).toEqual([])
    expect(reach('const a = { fetch: 1, caches: 2 }')).toEqual([])
  })

  it('has no rule that is asleep: each one names something that exists', () => {
    const all = Object.keys(sources)
    for (const [re, what] of NOT_ON_THE_FRONT_DOOR)
      expect(
        all.filter((p) => re.test(p)).length,
        `${re} (${what}) matches no file`,
      ).toBeGreaterThan(0)
  })

  it('and lets through the small pure modules the page is built from', () => {
    for (const path of [
      '/src/gpu/bubbles.ts',
      '/src/pets/rig.ts',
      '/src/pets/paint.ts',
      '/src/park/walk.ts',
      '/src/draw/strokes.ts',
      '/src/sections/work.ts',
    ]) {
      expect(path in sources, `${path} is a real file`).toBe(true)
      expect(forbidden(path), path).toBeUndefined()
    }
    /* and the control: a room is named for what it is */
    expect(forbidden('/src/sections/GpuLab.tsx')).toBe('another room')
    expect(forbidden('/src/finance/client.ts')).toMatch(/the account/)
    expect(forbidden('/src/gpu/BubblesDemo.tsx')).toBe('a Lab toy')
  })
})

describe('what the front door brings in by name', () => {
  it('is in the first download itself: the app imports this page by name', async () => {
    /* the premise of everything below. If the page were ever fetched on demand instead, its own
       weight would stop being a cold-boot cost and this file's notes would want rewriting. */
    const app = read('/src/App.tsx', await sources['/src/App.tsx']())
    expect(app.now.map((spec) => resolve('/src/App.tsx', spec))).toContain(ENTRY)
  })

  it('reaches the page’s own pieces, so the walk is a walk', async () => {
    const { files } = await closureOf(ENTRY)
    for (const path of [
      '/src/site/showcase.ts',
      '/src/site/HomeMinion.tsx',
      '/src/site/HomeParkArt.tsx',
      '/src/site/MinionParts.tsx',
      '/src/site/sampleMinion.ts',
      '/src/gpu/bubbles.ts',
      '/src/nav/places.ts',
    ])
      expect(files.has(path), path).toBe(true)
    expect(files.size).toBeGreaterThan(25)
  })

  it('leaves everything that draws a minion to be fetched: no painter, no rig, by name', async () => {
    /* ⚠️ A FOLDER EACH, NOT A LIST OF FILES. The painter is `src/draw/`, the rig and `PetView`
       are `src/pets/`, and a list of the files in them today would say nothing about the one
       added tomorrow. Types are erased and do not count: the walker skips `import type`.

       One `import { petBox } from '../pets/rig'` in a file on this page puts the rig back in
       front of the first paint, compiles, and passes every other test here. */
    const { files } = await closureOf(ENTRY)
    expect([...files].filter((p) => /^\/src\/(pets|draw)\//.test(p))).toEqual([])
    /* the control: they are real folders, and the page does get them — later, through one door */
    const drawn = await closureOf('/src/site/drawn.tsx')
    for (const path of [
      '/src/pets/PetView.tsx',
      '/src/pets/paint.ts',
      '/src/pets/rig.ts',
      '/src/draw/strokes.ts',
    ])
      expect(drawn.files.has(path), path).toBe(true)
  })

  it('needs no package but React', async () => {
    const { packages } = await closureOf(ENTRY)
    /* no Supabase client, no chart library, no audio engine: whoever wants one asks for it later */
    expect([...packages.keys()].sort()).toEqual(['react'])
  })

  it('brings in no room, no saved work and no way to reach an account', async () => {
    const { files } = await closureOf(ENTRY)
    for (const path of files) expect(forbidden(path), path).toBeUndefined()
  })

  it('touches this browser’s storage in one file and the network in one, each for one reason', async () => {
    const { reach } = await closureOf(ENTRY)
    /* ⚠️ THE WHOLE LIST, HELD EQUAL. Anything new here is a file on the front door that can read
       what somebody saved on this machine, or send something away from it — which wants a
       reason written beside it, not a longer list. The two there are:

       motion.ts, the site's own "reduce motion" switch, which every room reads;
       landing.a11y.test.tsx holds it to the one key.

       lazyRetry.tsx, which is how the page's pictures are fetched, and what asks again when
       one of the site's own files failed to arrive. The next test holds exactly what it asks
       for.

       (What remembers that a page was reloaded for a missing room is src/startOver.ts, and that
       does touch storage. It is reached from the app's error card and never from here.) */
    expect(Object.fromEntries(reach)).toEqual({
      '/src/lazyRetry.tsx': ['fetch'],
      '/src/ui/motion.ts': ['localStorage'],
    })
  })

  it('and what it asks the network for is this site’s own, when a piece of it did not arrive', async () => {
    /* ⚠️ THE CALLS THEMSELVES, WORD FOR WORD, because "uses fetch" is a kind and a kind is not a
       promise. Two ask for an address the browser itself reported as failing — a piece of
       this site — with nothing sent: one to put a stylesheet back, one to find out whether the
       file is gone or the connection is. The third asks for this page again, by its own
       address and with nothing sent either, where the browser would not say which file it was
       (Safari): what comes back is only looked at for the name of this build. A fourth call, a
       body, or an address built from anything else fails here, and whoever added it decides whether the front door's line
       still holds. (landing.a11y.test.tsx is the other half: the page as it runs asks for
       nothing at all while everything arrives.) */
    const path = '/src/lazyRetry.tsx'
    const file = ts.createSourceFile(
      path,
      await sources[path](),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    )
    const calls: string[] = []
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && node.expression.getText() === 'fetch')
        calls.push(node.getText().replace(/\s+/g, ' '))
      ts.forEachChild(node, visit)
    }
    visit(file)
    expect(calls).toEqual([
      "fetch(href, { cache: 'no-store' })",
      "fetch(url, { method: 'HEAD', cache: 'no-store' })",
      "fetch(location.pathname, { cache: 'no-store' })",
    ])
  })

  it('brings in one thing the walk cannot follow, and nothing that is not code but its own styles', async () => {
    const { odd, other } = await closureOf(ENTRY)
    /* the one: a piece that failed to arrive, asked for again under an address the browser has
       no failure recorded against. It is the same file, by the name the browser gave it, and
       lazyRetry.tsx has the measurement that says nothing else works. */
    expect(odd).toEqual(['/src/lazyRetry.tsx: import(bustedUrl(asset, tag))'])
    expect([...other].sort()).toEqual(['landing.css'])
  })

  it('stays small: a page’s worth of modules, not a site’s', async () => {
    const { files } = await closureOf(ENTRY)
    /* 32 on 23 Dec 2026 (38 the day before, when the painter was still imported by name). The
       bound is not that number: it is "an order of magnitude under the whole site", so a few
       new pieces pass and a room's worth does not. */
    expect(files.size).toBeLessThan(70)
    expect(Object.keys(sources).length).toBeGreaterThan(10 * files.size)
  })

  it('and what it adds to the first download stays small in code, which a count of files cannot see', async () => {
    /* ⚠️ WHAT THE PAGE ADDS IS WHAT WOULD LEAVE IF THE PAGE DID. The first download is
       everything main.tsx reaches by name. Walk it again with this page left out, and whatever
       is on the page's own walk and not on that one is in the first download because of the
       front door, wherever it is filed. The rest of what the page imports by name is the app's,
       and arrives whether this page uses it or not (the navigation's list of rooms, the icons,
       the retry).

       ⚠️ IT USED TO BE COUNTED BY FOLDER: `src/site/` and the page itself. Four files the page
       is the only reason for are filed somewhere else (its write-ups in work.ts, the bubbles'
       rules, the tab strip, the motion hook), so the budget had never seen them, and one more
       added outside that folder would have gone uncounted the same way (found 24 Dec 2026).

       ⚠️ IN CODE, NOT IN BYTES ON DISK. Comments are stripped by the build and this codebase
       explains itself at length: more than half of these files, on disk, is explanation. A
       budget on that number would be a budget on explaining.

       98,731 bytes over 27 files on 25 Dec 2026, read out of this test by making its upper
       bound impossible once. Counted by folder the same tree is 87,836 over 23: the four it
       missed are 10,895. The backdrop behind every page asks the motion hook now, so that one
       arrives with the app and is one of the controls below: 98,946 over 26 (26 Dec 2026, read
       the same way). The bound leaves about a sixth to grow into, so a new toy passes and a
       room's worth of code does not: five of the Lab's larger modules imported here by name take
       it past 115,000 (tried once). */
    const { files } = await closureOf(ENTRY)
    const rest = (await withoutThePage()).files
    /* the walk from the app is a walk, the page is on it, and it was left out of the second */
    expect((await closureOf(APP)).files.has(ENTRY)).toBe(true)
    expect(rest.has(ENTRY)).toBe(false)
    expect(rest.size).toBeGreaterThan(50)
    const added = [...files].filter((p) => !rest.has(p))
    /* the page, a piece from its own folder, and three a count by folder missed */
    expect(added).toEqual(
      expect.arrayContaining([
        ENTRY,
        '/src/site/HomeSnake.tsx',
        '/src/sections/work.ts',
        '/src/gpu/bubbles.ts',
        '/src/ui/tabStrip.ts',
      ]),
    )
    /* and the control: what the app reaches anyway is on the page's walk and is not counted */
    for (const path of [
      '/src/nav/places.ts',
      '/src/ui/motion.ts',
      '/src/ui/useMotion.ts',
      '/src/lazyRetry.tsx',
    ]) {
      expect(files.has(path), path).toBe(true)
      expect(added, path).not.toContain(path)
    }
    let bytes = 0
    for (const path of added) bytes += codeBytes(path, await sources[path]())
    expect(bytes).toBeGreaterThan(45_000)
    expect(bytes).toBeLessThan(115_000)
  })
})

describe('what the front door is handed', () => {
  it('takes one thing from the app: whether somebody is signed in', async () => {
    /* a prop is the other way data gets onto a page, and no import walk can see one. So the
       page's own signature is held: one optional yes or no. A profile, a list of minions or a
       session handed in here would have to be added to this test on purpose. */
    const file = ts.createSourceFile(
      ENTRY,
      await sources[ENTRY](),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    )
    const page = file.statements.find(
      (st): st is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(st) && st.name?.text === 'EvanCook',
    )
    expect(page, 'EvanCook is a function declared in its own file').toBeDefined()
    expect(page!.parameters.length).toBe(1)
    const type = page!.parameters[0].type
    expect(type && ts.isTypeLiteralNode(type)).toBe(true)
    const props = (type as ts.TypeLiteralNode).members.map((m) => m.getText())
    expect(props).toEqual(['authed?: boolean'])
  })

  it('and reads no context: nothing reaches it from above without being passed', async () => {
    /* ⚠️ THE APP HAS NO CONTEXT AT ALL TODAY (asked of every file on 22 Dec 2026), so this is
       for the day it gains one: a context is the third way onto a page, after an import and a
       prop, and the one a reader of the page's own file would never see. */
    const CONTEXT = /\b(useContext|createContext)\b/
    const { files } = await closureOf(ENTRY)
    const asks: string[] = []
    for (const path of files) if (CONTEXT.test(await sources[path]())) asks.push(path)
    expect(asks).toEqual([])
    /* the control: it is what a file that read one would look like */
    expect(CONTEXT.test('const me = useContext(Me)')).toBe(true)
    expect(CONTEXT.test('export const Me = createContext<Member | null>(null)')).toBe(true)
  })
})

describe('what the front door fetches only when somebody asks', () => {
  it('is a short list, and every entry is on it on purpose', async () => {
    const { later, laterPackages } = await closureOf(ENTRY)
    expect([...later.keys()].sort()).toEqual([
      /* the synth, asked for when a toy is first played: homeSynth.ts says what that does and
         does not keep, since the app's own dock asks for the same file on every page */
      '/src/audio/synth.ts',
      /* the pictures: the creatures, the park's ground, and the measuring ahead of a press.
         One file, so the page asks once: drawn.tsx says why it is not in the first download */
      '/src/site/drawn.tsx',
    ])
    expect([...laterPackages.keys()]).toEqual([])
  })

  it('and the pictures have three doors, each a file that draws a box for them first', async () => {
    /* who asks for drawn.tsx. Each of the three holds the picture's place — a box, a name, the
       grass — until it arrives, and has a boundary round the fetch. A fourth would be a file
       that shows nothing while it waits, or everything it has if the fetch fails. */
    const asks: string[] = []
    for (const path of (await closureOf(ENTRY)).files)
      if (read(path, await sources[path]()).later.includes('./drawn')) asks.push(path)
    expect(asks.sort()).toEqual([
      '/src/site/HomeMinion.tsx',
      '/src/site/HomeParkArt.tsx',
      '/src/site/MinionParts.tsx',
    ])
    for (const path of asks) {
      const text = await sources[path]()
      expect(text, `${path} fetches with the retry every room has`).toMatch(/lazyRetry\(/)
      expect(text, `${path} keeps a failed fetch to itself`).toMatch(/<ShellPiece[ >]/)
    }
  })

  it('and that is the whole of it, followed all the way down', async () => {
    const all = await laterOf(ENTRY)
    const first = (await closureOf(ENTRY)).files
    /* what loads later asks for nothing later still (the pictures' own file is reached again
       from itself, through the boxes that wait for it, and that is the same file). If either
       ever does, the new module is walked like the rest and has to be named here. */
    expect([...all.keys()].sort()).toEqual(['/src/audio/synth.ts', '/src/site/drawn.tsx'])
    for (const [lazy, closure] of all) {
      /* asked of what each one ADDS: a file already in the first download is held above */
      expect(
        closure.odd.filter((o) => !first.has(o.slice(0, o.indexOf(': ')))),
        lazy,
      ).toEqual([])
      expect([...closure.laterPackages.keys()], lazy).toEqual([])
    }
  })

  it('cannot reach an account either, however late it loads', async () => {
    for (const [lazy, { files, packages }] of await laterOf(ENTRY)) {
      expect([...packages.keys()].filter((p) => /supabase/i.test(p))).toEqual([])
      for (const path of files) expect(forbidden(path), `${lazy} reaches ${path}`).toBeUndefined()
    }
  })

  it('may remember its own settings on this device, and may not use the network', async () => {
    /* ⚠️ A KIND, NOT A LIST OF FILES, because this half is the Instrument's and not the front
       door's: the synth keeps its volume and its knobs in localStorage, and which of its files
       does the keeping is its own business. What is held is that it is only ever that — no
       other store, and nothing sent or fetched.

       Asked of what each one ADDS to the first download: the files already in it are held, by
       name, in the tests above. */
    const first = (await closureOf(ENTRY)).files
    let remembered = 0
    for (const [lazy, { reach }] of await laterOf(ENTRY))
      for (const [path, what] of reach) {
        if (first.has(path)) continue
        expect(what, `${lazy} reaches ${path}`).toEqual(['localStorage'])
        remembered++
      }
    /* the control: it does remember something, so the loop above was asked about real files */
    expect(remembered).toBeGreaterThan(0)
  })

  it('and the pictures remember nothing and ask for nothing: they only draw', async () => {
    /* stricter than the synth's rule, because this one is the front door's own. Nine files on
       23 Dec 2026: the painter and what it is made of, the rig, `PetView`, and the page's two. */
    const first = (await closureOf(ENTRY)).files
    const drawn = await closureOf('/src/site/drawn.tsx')
    const adds = [...drawn.files].filter((p) => !first.has(p))
    expect(adds.length).toBeGreaterThan(5)
    expect(adds.filter((p) => drawn.reach.has(p))).toEqual([])
    expect([...drawn.packages.keys()].sort()).toEqual(['react'])
  })
})

describe('what the front door says about accounts is true of the code', () => {
  it('"accounts are by invitation": the one place an account is made is the invite page', async () => {
    /* ⚠️ A SENTENCE ON THE PAGE, HELD TO THE CODE (showcase.ts, step three). Each of these makes
       an account for whoever calls it, so each is a way in. If this fails, somebody has added
       one: either it belongs behind an invitation as well, or the front door's sentence has
       stopped being true and wants changing in the same commit. */
    const found = await callers([
      'signUp',
      'signInWithOtp',
      'signInWithOAuth',
      'signInWithIdToken',
      'signInWithSSO',
      'signInAnonymously',
    ])
    expect(found).toEqual({ signUp: ['/src/sections/AcceptInvite.tsx'] })
    /* every file on the site is read for this one, so it is given longer than the rest */
  }, 60_000)

  it('and the search can find one: signing in is called from somewhere', async () => {
    /* the control. The same question about a call the app does make, so an empty answer above
       is a finding and not a search that cannot see */
    const found = await callers(['signInWithPassword'])
    expect((found.signInWithPassword ?? []).length).toBeGreaterThan(0)
  })
})
