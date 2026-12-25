import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * What the front door brings in with it, read from the source.
 *
 * The landing page is in the first bundle: App.tsx imports it by name, so every module it imports
 * by name, and everything those import, arrives before a visitor has seen anything. Two things
 * ride on that list, and neither shows on screen:
 *
 *   - WEIGHT. One careless `import { DEMOS } from './labDemos'` would pull every toy in the Lab
 *     into the cold boot, and the page would look exactly the same. So would one
 *     `import { PetView }`: the stroke painter, the rig and `PetView` are what draw a minion, and
 *     the page fetches them on their own, through one file (drawn.tsx). The app keeps them out
 *     of the first download (scripts/boot-graph.test.mjs holds two of them by name, from
 *     main.tsx); this holds all of them, from the page.
 *   - THE SIGNED-OUT LINE. Nothing here may be able to reach the account: no Supabase client, no
 *     saved library, no members' room. A module that is not in the bundle cannot ask.
 *
 * So this walks the imports from EvanCook.tsx with TypeScript's own parser, the way a bundler
 * does, and holds the result to a short list of rules. It is a claim about SOURCE; the built
 * chunks are checked by hand after `npm run build` (docs/2026-12-22-landing-front-door.md).
 *
 * ⚠️ STATIC AND DYNAMIC ARE DIFFERENT ANSWERS. `import x from` is in the first bundle; `import()`
 * is fetched when somebody asks. Both are followed and reported apart: a lazy import is allowed
 * to be heavy, and is still not allowed to reach the account.
 */

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
})

type Found = { now: string[]; later: string[] }

/** the module specifiers a file imports for their value: by name (`now`) and on demand (`later`) */
function importsOf(path: string, text: string): Found {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const now: string[] = []
  const later: string[] = []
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
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    )
      later.push(node.arguments[0].text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { now, later }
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
  /** every file imported on demand, and who asked for it */
  later: Map<string, string>
  /** anything that is neither a package nor a source file we can read (css, json, an asset) */
  other: Set<string>
}

async function closureOf(entry: string): Promise<Closure> {
  const out: Closure = { files: new Set(), packages: new Map(), later: new Map(), other: new Set() }
  const queue = [entry]
  while (queue.length) {
    const path = queue.pop()!
    if (out.files.has(path)) continue
    out.files.add(path)
    const found = importsOf(path, await sources[path]())
    for (const spec of found.now) {
      if (!spec.startsWith('.')) out.packages.set(spec, path)
      else {
        const to = resolve(path, spec)
        if (to) queue.push(to)
        else out.other.add(spec.replace(/^.*\//, ''))
      }
    }
    for (const spec of found.later) {
      const to = spec.startsWith('.') ? resolve(path, spec) : spec
      if (to) out.later.set(to, path)
    }
  }
  return out
}

const ENTRY = '/src/sections/EvanCook.tsx'

/**
 * Rooms and stores that belong to somebody with an account, or that are a room's worth of code.
 * A pattern each, because the rule is about a kind of module and not about today's file names.
 */
const NOT_ON_THE_FRONT_DOOR: Array<[RegExp, string]> = [
  [/^\/src\/(chronicle|circuit|finance|library|lab|voice|profile\/cloud)\//, 'a members’ room'],
  [/^\/src\/lib\/(supabase|read|auth)/, 'the account'],
  [/^\/src\/dev\//, 'a workbench'],
  [/^\/src\/park\/(ParkRoom|MapMaker|room|mapsCloud|maps|mapDoc)\b/, 'the park itself'],
  [/^\/src\/pets\/(pets|PetCompanion|PetMaker)\b/, 'somebody’s saved minions'],
  [/^\/src\/draw\/(gallery|PaintRoom|studio)/, 'the paint room, or its saved pictures'],
  [/^\/src\/sections\/(GpuLab|labDemos|PaintRoom|Games|Lounge|Chat|Feed|Profile)/, 'a whole room'],
  [/^\/src\/gpu\/.*(Demo|Stage|Table)\.tsx$/, 'a Lab toy'],
]

describe('the walker itself, before anything it says is believed', () => {
  it('reads an import that breaks across lines, and one that only has side effects', () => {
    const got = importsOf(
      '/x.tsx',
      "import {\n  a,\n  b,\n} from './many'\nimport './style.css'\nexport { c } from './again'\n",
    )
    expect(got.now).toEqual(['./many', './style.css', './again'])
  })

  it('skips what is erased, and keeps what only looks erased', () => {
    const got = importsOf(
      '/x.ts',
      "import type { A } from './gone'\nexport type { B } from './gone-too'\nimport { type C } from './stays'\n",
    )
    expect(got.now).toEqual(['./stays'])
  })

  it('tells an import on demand from an import by name', () => {
    const got = importsOf('/x.ts', "const go = () => import('./lazy')\nimport './eager'\n")
    expect(got).toEqual({ now: ['./eager'], later: ['./lazy'] })
  })

  it('finds a module from the folder beside it, with or without its ending', () => {
    expect(resolve('/src/site/HomeMinion.tsx', '../pets/PetView')).toBe('/src/pets/PetView.tsx')
    expect(resolve('/src/site/HomeMinion.tsx', './sampleMinion')).toBe('/src/site/sampleMinion.ts')
    expect(resolve('/src/site/HomeMinion.tsx', './not-a-file')).toBeNull()
  })

  it('would catch a room if one were imported — the rules are not all asleep', () => {
    const hit = (path: string) => NOT_ON_THE_FRONT_DOOR.some(([re]) => re.test(path))
    for (const path of [
      '/src/sections/labDemos.tsx',
      '/src/sections/GpuLab.tsx',
      '/src/gpu/BubblesDemo.tsx',
      '/src/park/ParkRoom.tsx',
      '/src/library/cloud.ts',
      '/src/chronicle/cloud.ts',
      '/src/pets/pets.ts',
      '/src/draw/gallery.ts',
    ]) {
      expect(path in sources, `${path} is a real file`).toBe(true)
      expect(hit(path), path).toBe(true)
    }
    /* and it lets through the small pure modules the page is built from */
    for (const path of ['/src/gpu/bubbles.ts', '/src/pets/rig.ts', '/src/park/walk.ts']) {
      expect(path in sources, `${path} is a real file`).toBe(true)
      expect(hit(path), path).toBe(false)
    }
  })
})

describe('what the front door brings in by name', () => {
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
    for (const path of files)
      for (const [re, what] of NOT_ON_THE_FRONT_DOOR)
        expect(re.test(path), `${path} is ${what}`).toBe(false)
  })

  it('stays small: a page’s worth of modules, not a site’s', async () => {
    const { files } = await closureOf(ENTRY)
    /* 32 on 23 Dec 2026, with the painter fetched and not counted. The bound is not that number:
       it is "an order of magnitude under the whole site", so a few new pieces pass and a room's
       worth does not. */
    expect(files.size).toBeLessThan(70)
    expect(Object.keys(sources).length).toBeGreaterThan(10 * files.size)
  })
})

describe('what the front door fetches only when somebody asks', () => {
  it('is a short list, and every entry is on it on purpose', async () => {
    const { later } = await closureOf(ENTRY)
    expect([...later.keys()].sort()).toEqual([
      /* the synth, when a key is pressed: homeSynth.ts says why it waits */
      '/src/audio/synth.ts',
      /* the pictures: the creatures and the park's ground. One file, so the page asks once:
         drawn.tsx says why it is not in the first download */
      '/src/site/drawn.tsx',
    ])
  })

  it('and the pictures have two doors, each a file that draws a box for them first', async () => {
    /* who asks for drawn.tsx. Each of the two holds the picture's place — a box, a name, the
       grass — until it arrives, and has a boundary round the fetch. A third would be a file
       that shows nothing while it waits, or everything it has if the fetch fails. */
    const asks: string[] = []
    for (const path of (await closureOf(ENTRY)).files)
      if (importsOf(path, await sources[path]()).later.includes('./drawn')) asks.push(path)
    expect(asks.sort()).toEqual(['/src/site/HomeMinion.tsx', '/src/site/HomeParkArt.tsx'])
    for (const path of asks) {
      const text = await sources[path]()
      expect(text, `${path} fetches with the retry every room has`).toMatch(/lazyRetry\(/)
      expect(text, `${path} keeps a failed fetch to itself`).toMatch(/<ShellPiece[ >]/)
    }
  })

  it('cannot reach an account either, however late it loads', async () => {
    const { later } = await closureOf(ENTRY)
    for (const lazy of later.keys()) {
      const { files, packages } = await closureOf(lazy)
      expect([...packages.keys()].filter((p) => /supabase/i.test(p))).toEqual([])
      for (const path of files)
        for (const [re, what] of NOT_ON_THE_FRONT_DOOR)
          expect(re.test(path), `${lazy} reaches ${path}, which is ${what}`).toBe(false)
    }
  })
})
