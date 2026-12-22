import { describe, expect, it } from 'vitest'
import {
  BRANCH_LIMIT,
  SAYS,
  ancestors,
  branchTree,
  cleanTerms,
  depthOf,
  descendants,
  fileTargets,
  flatten,
  heightOf,
  hiddenHere,
  moveTargets,
  privateAfterMove,
  shutHere,
  whyNotCreate,
  whyNotDrop,
  whyNotMove,
  whyNotRename,
  whyNotWords,
  type ChronicleBranch,
} from './branches'
import table from '../../supabase/migrations/20261220065946_chronicle_branches_and_readers.sql?raw'
/* ⚠️ THE WRITERS ARE A DRAFT UNTIL EVAN SAYS YES. When they are applied this file moves to
   supabase/migrations and docs/applied, and this import fails loudly, which is the point: the
   sentences must then be read from what actually ran. */
import writers from '../../docs/2026-12-21-chronicle-branch-writers.DRAFT.sql?raw'

/** A row with every field set to something other than its default, so a dropped field shows. */
const b = (
  id: string,
  parent: string | null,
  name: string,
  more: Partial<ChronicleBranch> = {},
): ChronicleBranch => ({
  id,
  parent,
  name,
  description: `about ${name}`,
  keywords: [name.toLowerCase()],
  synonyms: [],
  rootWords: [],
  private: true,
  hidden: true,
  sort: 0,
  colour: null,
  archived: false,
  filed: { activities: 0, goals: 0, routines: 0, notes: 0 },
  ...more,
})

/** Health > Fitness > Lifting > Bench, Work, and Trips > Day trips: the writers test's own tree */
const tree = (): ChronicleBranch[] => [
  b('H', null, 'Health', { sort: 2 }),
  b('F', 'H', 'Fitness'),
  b('L', 'F', 'Lifting'),
  b('B', 'L', 'Bench'),
  b('W', null, 'Work', { sort: 1 }),
  b('T', null, 'Trips', { sort: 2 }),
  b('T1', 'T', 'Day trips'),
]

describe('every number is the table or the writers', () => {
  it('reads each one out of the SQL', () => {
    expect(table).toContain(`char_length(btrim(name)) between 1 and ${BRANCH_LIMIT.name}`)
    expect(table).toContain(`char_length(description) <= ${BRANCH_LIMIT.description}`)
    expect(table).toContain(`cardinality(p) <= ${BRANCH_LIMIT.terms}`)
    expect(table).toContain(`char_length(t) between 1 and ${BRANCH_LIMIT.term}`)
    expect(table).toContain(`sort between 0 and ${BRANCH_LIMIT.sort}`)
    expect(writers).toContain(`if v_n >= ${BRANCH_LIMIT.perMember} then`)
    expect(writers).toContain(`if v_depth >= ${BRANCH_LIMIT.depth} then`)
    expect(writers).toContain(`if v_pdepth + v_height > ${BRANCH_LIMIT.depth} then`)
  })

  it('says exactly what the writers raise', () => {
    for (const [k, v] of Object.entries(SAYS)) {
      const said = typeof v === 'function' ? v('%') : v
      expect(writers, k).toContain(`raise exception '${said}'`)
    }
  })
})

describe('word lists are tidied as chronicle_terms_clean tidies them', () => {
  it('trims spaces, lower-cases, drops blanks and repeats, keeps first-seen order', () => {
    /* the writers test's own input, which the server stored as {gym,run} */
    expect(cleanTerms(['Gym', 'gym', ' Run ', '', null as unknown as string, 'RUN'])).toEqual([
      'gym',
      'run',
    ])
  })

  it('trims spaces only, as btrim does, so a tab is kept', () => {
    expect(cleanTerms(['\trun'])).toEqual(['\trun'])
  })

  it('counts after tidying: 22 words that tidy to 20 are allowed', () => {
    const words = [...Array.from({ length: 20 }, (_, i) => `w${i + 1}`), 'W1', ' w2 ']
    expect(whyNotWords({ keywords: words, creating: false })).toBeNull()
    expect(whyNotWords({ keywords: [...words, 'w21'], creating: false })).toBe(SAYS.tooManyWords)
  })

  it('counts characters, not UTF-16 units', () => {
    expect(whyNotWords({ synonyms: ['🌲'.repeat(32)], creating: false })).toBeNull()
    expect(whyNotWords({ synonyms: ['🌲'.repeat(33)], creating: false })).toBe(SAYS.wordLong)
    expect(whyNotWords({ name: '🌲'.repeat(60), creating: true })).toBeNull()
    expect(whyNotWords({ name: '🌲'.repeat(61), creating: true })).toBe(SAYS.nameLong)
  })
})

describe('the words, in the order the server checks them', () => {
  it('needs a name to create, and an empty one never', () => {
    expect(whyNotWords({ creating: true })).toBe(SAYS.noName)
    expect(whyNotWords({ name: '   ', creating: false })).toBe(SAYS.noName)
    expect(whyNotWords({ creating: false })).toBeNull()
  })

  it('a description, a colour and a place', () => {
    expect(whyNotWords({ description: 'x'.repeat(500), creating: false })).toBeNull()
    expect(whyNotWords({ description: 'x'.repeat(501), creating: false })).toBe(
      SAYS.descriptionLong,
    )
    expect(whyNotWords({ colour: '#3a7d44', creating: false })).toBeNull()
    expect(whyNotWords({ colour: '', creating: false })).toBeNull()
    expect(whyNotWords({ colour: 'green', creating: false })).toBe(SAYS.colour)
    expect(whyNotWords({ sort: 100_000, creating: false })).toBeNull()
    expect(whyNotWords({ sort: 100_001, creating: false })).toBe(SAYS.sort)
    expect(whyNotWords({ sort: -1, creating: false })).toBe(SAYS.sort)
  })

  it('names the first problem, as the server does', () => {
    expect(whyNotWords({ name: '', description: 'x'.repeat(600), creating: true })).toBe(
      SAYS.noName,
    )
    expect(
      whyNotWords({ name: 'ok', description: 'x'.repeat(600), colour: 'green', creating: true }),
    ).toBe(SAYS.descriptionLong)
  })
})

describe('the tree', () => {
  it('orders siblings by place, then name, then id', () => {
    const t = branchTree(tree())
    expect(t.map((n) => n.name)).toEqual(['Work', 'Health', 'Trips'])
  })

  it('gives each node its depth and its path of names', () => {
    const bench = flatten(branchTree(tree())).find((n) => n.id === 'B')!
    expect(bench.depth).toBe(4)
    expect(bench.path).toEqual(['Health', 'Fitness', 'Lifting', 'Bench'])
  })

  it('carries every field through, none set to its default', () => {
    const rows = tree()
    const nodes = flatten(branchTree(rows))
    for (const r of rows) {
      const n = nodes.find((x) => x.id === r.id)! as unknown as Record<string, unknown>
      expect(Object.fromEntries(Object.keys(r).map((k) => [k, n[k]]))).toEqual(r)
    }
  })

  it('marks a branch shut when it or anything above it is archived', () => {
    const rows = tree().map((r) => (r.id === 'F' ? { ...r, archived: true } : r))
    const shut = flatten(branchTree(rows))
      .filter((n) => n.shut)
      .map((n) => n.id)
    expect(shut.sort()).toEqual(['B', 'F', 'L'])
    expect(shutHere(rows, 'B')).toBe(true)
    expect(shutHere(rows, 'H')).toBe(false)
    expect(shutHere(rows, null)).toBe(false)
    expect(shutHere(rows, 'gone')).toBe(true)
  })

  it('puts a branch whose parent is missing on the trunk rather than losing it', () => {
    const rows = [...tree(), b('O', 'gone', 'Orphan')]
    const t = branchTree(rows)
    expect(t.map((n) => n.id)).toContain('O')
    expect(flatten(t)).toHaveLength(rows.length)
  })

  it('cannot loop, and drops nothing, when the rows do', () => {
    const rows = [b('A', 'B', 'A'), b('B', 'A', 'B'), b('C', 'C', 'Self')]
    const all = flatten(branchTree(rows))
    expect(all.map((n) => n.id).sort()).toEqual(['A', 'B', 'C'])
    expect(ancestors(rows, 'A').map((r) => r.id)).toEqual(['B'])
    expect(heightOf(rows, 'A')).toBeLessThanOrEqual(8)
  })

  it('answers depth, height, ancestors and descendants', () => {
    const rows = tree()
    expect(depthOf(rows, 'H')).toBe(1)
    expect(depthOf(rows, 'B')).toBe(4)
    expect(heightOf(rows, 'H')).toBe(4)
    expect(heightOf(rows, 'B')).toBe(1)
    expect(ancestors(rows, 'B').map((r) => r.id)).toEqual(['L', 'F', 'H'])
    expect([...descendants(rows, 'F')].sort()).toEqual(['B', 'L'])
    expect(descendants(rows, 'B').size).toBe(0)
  })
})

describe('creating, as chronicle_branch_save refuses it', () => {
  it('a fifth level, an archived parent, a missing parent, a sibling of the same name', () => {
    const rows = tree()
    expect(whyNotCreate(rows, 'L', 'Squat')).toBeNull()
    expect(whyNotCreate(rows, 'B', 'Too deep')).toBe(SAYS.tooDeep)
    expect(whyNotCreate(rows, 'gone', 'X')).toBe(SAYS.noParent)
    expect(whyNotCreate(rows, null, '  work ')).toBe(SAYS.sibling('work'))
    expect(whyNotCreate(rows, 'H', 'Work')).toBeNull()
    const shut = rows.map((r) => (r.id === 'F' ? { ...r, archived: true } : r))
    /* Lifting is three deep, so the only thing that can refuse is Fitness, archived above it */
    expect(whyNotCreate(shut, 'L', 'Under')).toBe(SAYS.archived)
  })

  it('the 100th is allowed and the 101st is not, archived ones counted', () => {
    const many = Array.from({ length: 99 }, (_, i) =>
      b(`x${i}`, null, `B${i}`, { archived: i % 2 === 0 }),
    )
    expect(whyNotCreate(many, null, 'One more')).toBeNull()
    expect(whyNotCreate([...many, b('y', null, 'Last')], null, 'One more')).toBe(SAYS.full)
  })

  it('checks the depth before the archive, as the server does', () => {
    const rows = tree().map((r) => (r.id === 'L' ? { ...r, archived: true } : r))
    expect(whyNotCreate(rows, 'B', 'Under')).toBe(SAYS.tooDeep)
  })
})

describe('renaming', () => {
  it('only a sibling of the same name refuses, its own name never', () => {
    const rows = tree()
    expect(whyNotRename(rows, 'W', 'WORK')).toBeNull()
    expect(whyNotRename(rows, 'W', 'trips')).toBe(SAYS.sibling('trips'))
    expect(whyNotRename(rows, 'F', 'Trips')).toBeNull()
    expect(whyNotRename(rows, 'gone', 'X')).toBe(SAYS.noSuch)
  })
})

describe('moving, as chronicle_branch_move refuses it', () => {
  it('never inside itself or anything below it', () => {
    const rows = tree()
    expect(whyNotMove(rows, 'H', 'H')).toBe(SAYS.insideItself)
    expect(whyNotMove(rows, 'H', 'L')).toBe(SAYS.insideItself)
  })

  it('counts the whole branch that moves: two tall under the third level is five', () => {
    const rows = tree()
    expect(whyNotMove(rows, 'T', 'L')).toBe(SAYS.tooDeepMove)
    expect(whyNotMove(rows, 'T', 'F')).toBeNull()
    expect(whyNotMove(rows, 'W', 'L')).toBeNull()
  })

  it('not into an archived branch, a missing one, or beside a namesake', () => {
    const rows = tree().map((r) => (r.id === 'T' ? { ...r, archived: true } : r))
    expect(whyNotMove(rows, 'W', 'T1')).toBe(SAYS.archived)
    expect(whyNotMove(rows, 'W', 'gone')).toBe(SAYS.noTarget)
    expect(whyNotMove([...rows, b('W2', 'H', 'work')], 'W', 'H')).toBe(SAYS.sibling('Work'))
  })

  it('offers only the places it allows, the trunk first', () => {
    const rows = tree()
    const to = moveTargets(rows, 'L')
    expect(to[0]).toBeNull()
    expect(to).not.toContain('L')
    expect(to).not.toContain('B')
    expect(to).not.toContain('F') /* where it already is */
    for (const t of to) expect(whyNotMove(rows, 'L', t)).toBeNull()
  })

  it('never opens anything: under a hidden parent it is private, elsewhere it keeps its own', () => {
    const rows = tree().map((r) => (r.id === 'W' ? { ...r, private: false, hidden: false } : r))
    expect(privateAfterMove(rows, 'W', 'H')).toBe(true)
    expect(privateAfterMove(rows, 'W', null)).toBe(false)
    expect(privateAfterMove(rows, 'H', null)).toBe(true)
  })
})

describe('dropping', () => {
  it('only a branch with nothing inside', () => {
    const rows = tree()
    expect(whyNotDrop(rows, 'F')).toBe(SAYS.hasChildren)
    expect(whyNotDrop(rows, 'B')).toBeNull()
    expect(whyNotDrop(rows, 'gone')).toBe(SAYS.noSuch)
  })
})

describe('privacy is the server’s answer, and the local walk fails closed', () => {
  it('hidden when this branch or one above is private; unfiled is not; missing is', () => {
    const rows = tree().map((r) => ({
      ...r,
      private: r.id !== 'W' && r.id !== 'T' && r.id !== 'T1',
    }))
    expect(hiddenHere(rows, 'W')).toBe(false)
    expect(hiddenHere(rows, 'T1')).toBe(false)
    expect(hiddenHere(rows, 'B')).toBe(true)
    expect(hiddenHere(rows, null)).toBe(false)
    expect(hiddenHere(rows, 'gone')).toBe(true)
  })
})

describe('filing', () => {
  it('offers every branch except the archived ones and those under them', () => {
    const rows = tree().map((r) => (r.id === 'F' ? { ...r, archived: true } : r))
    expect(fileTargets(rows).map((n) => n.id)).toEqual(['W', 'H', 'T', 'T1'])
  })
})
