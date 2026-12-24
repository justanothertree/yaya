import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/* ⚠️ IN scripts/ AND .mjs FOR THE SAME REASON AS motion-sweep.test.mjs: it walks files with
   node:fs, and src's tsconfig has no node types. */

/**
 * What the first download is allowed to contain, enforced instead of remembered.
 *
 * Every room has been lazy for a long time; on 22 Dec 2026 the entry chunk was still 442kB, and
 * most of what was left in it was the shell rendering nothing — a call dock with no call, a corner
 * pet nobody had put out, dialogs nobody had opened. They were moved behind lazy boundaries, which
 * took the entry to 307kB (docs/OPEN-DECISIONS.md §41). The way that undoes itself is one ordinary
 * line: `import { CallDock } from './voice/CallDock'` back in App.tsx compiles, renders, passes
 * every other test, and puts 39kB back in front of the first paint. So this asks the source, the
 * way a bundler does: follow every static import from main.tsx, and say what it reaches.
 *
 * ⚠️ A WALK OF THE SOURCE, NOT OF THE BUILD, because the build is not available to a unit test and
 * the question is about edges a person writes. It was checked against the build it predicts:
 * cutting these seven edges was forecast at 137kB of minified source out of the entry, and the
 * built entry came out 135kB smaller.
 */

const ROOT = resolve('src')
const EXTS = ['.ts', '.tsx', '/index.ts', '/index.tsx', '']

function resolveFrom(from, spec) {
  if (!spec.startsWith('.')) return null
  const base = resolve(dirname(from), spec)
  for (const e of EXTS) {
    const f = base + e
    if (existsSync(f) && statSync(f).isFile()) return f
  }
  return null
}

/** static imports only — `import type` is erased, and `import()` is the boundary being kept */
function staticImports(file) {
  const code = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
  const out = []
  const re = /(?:^|[\n;])\s*(?:import|export)\s+(type\s+)?(?:[\w*${}\s,]+from\s*)?['"]([^'"]+)['"]/g
  for (const m of code.matchAll(re)) {
    if (m[1]) continue
    const r = resolveFrom(file, m[2])
    if (r) out.push(r)
  }
  return out
}

function bootGraph() {
  const start = join(ROOT, 'main.tsx')
  const seen = new Set([start])
  const queue = [start]
  while (queue.length) {
    for (const g of staticImports(queue.shift())) {
      if (!seen.has(g)) {
        seen.add(g)
        queue.push(g)
      }
    }
  }
  return new Set([...seen].map((f) => relative(ROOT, f).replace(/\\/g, '/')))
}

describe('the first download', () => {
  const boot = bootGraph()

  it('is walked at all — the shell it must reach is there', () => {
    /* a walker that found nothing would pass every "is not in it" below */
    for (const f of [
      'App.tsx',
      'sections/EvanCook.tsx',
      'nav/NavStrip.tsx',
      'voice/CallDockGate.tsx',
      'pets/PetCompanionGate.tsx',
      'components/ShellPiece.tsx',
    ])
      expect(boot, f).toContain(f)
  })

  it('leaves out the shell pieces that render nothing until they are wanted', () => {
    const fetchedLater = [
      'voice/CallDock.tsx',
      'voice/CallChat.tsx',
      'pets/PetCompanion.tsx',
      'pets/PetView.tsx',
      'draw/strokes.ts',
      'components/AppearanceDialog.tsx',
      'theme/PalettePicker.tsx',
      'components/WhatsHere.tsx',
      'components/BugReport.tsx',
      'sections/ContactForm.tsx',
      'audio/AudioDock.tsx',
      'audio/synth.ts',
    ]
    expect(fetchedLater.filter((f) => boot.has(f))).toEqual([])
  })
})
