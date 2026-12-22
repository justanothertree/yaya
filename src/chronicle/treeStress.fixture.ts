import { BRANCH_LIMIT, type ChronicleBranch, type FileKind, type Filing } from './branches'

/**
 * The biggest tree a member can have, for the stress tests: every limit at its ceiling at once.
 *
 *   100 branches (BRANCH_LIMIT.perMember, archived ones counted), nested the full 4 deep
 *   20 keywords, 20 synonyms and 20 root words on every branch (BRANCH_LIMIT.terms), each up to 32
 *     characters (BRANCH_LIMIT.term), phrases and accents among them
 *   names up to 60 characters and descriptions of 500
 *   1,000+ things filed across the four kinds, and a Root Bed of 2,000 more
 *   60 days of sittings at 25 a day, which is what the room reads for the seasons
 *
 * ⚠️ NOTHING HERE SITS ON A DEFAULT (CLAUDE.md §2). Every branch has a description, a colour, a
 * place in the list and all three word lists full; some are archived and some open; privacy is
 * mixed the way the server allows it (a branch under a private one is private, because closing a
 * branch closes everything inside it). Things are filed in archived branches too, since archiving
 * never takes anything out.
 *
 * ⚠️ AND IT IS THE SAME TREE EVERY RUN. A seeded generator, so a stress test that fails names a
 * tree somebody can rebuild, and a measurement before a change is a measurement of the same thing
 * as the one after it.
 */

/** mulberry32: small, fast, and the same sequence for the same seed */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const STEMS = [
  'family',
  'kids',
  'school',
  'work',
  'meetings',
  'garden',
  'health',
  'gym',
  'running',
  'reading',
  'music',
  'guitar',
  'piano',
  'cooking',
  'baking',
  'travel',
  'money',
  'taxes',
  'house',
  'repairs',
  'friends',
  'writing',
  'poetry',
  'café',
  'sleep',
  'doctor',
  'dentist',
  'paperwork',
  'painting',
  'climbing',
  'swimming',
  'cycling',
  'study',
  'spanish',
  'français',
  'chess',
  'volunteering',
  'church',
  'dog',
  'cat',
  'car',
  'bills',
  'shopping',
  'laundry',
  'birthday',
  'holiday',
  'project',
  'startup',
  'blog',
  'photos',
  'journal',
  'therapy',
  'meditation',
  'yoga',
  'hiking',
  'camping',
] as const

/** how the 100 branches nest: 6 on the trunk, 18 below those, 36 below those, 40 at the bottom */
const SHAPE = [6, 18, 36, 40] as const

export type StressThing = { kind: FileKind; id: string; name: string; text: string; wide: boolean }

export type StressTree = {
  rows: ChronicleBranch[]
  filings: Filing[]
  /** everything that can be filed, filed or not, with the words a suggestion reads */
  things: StressThing[]
  /** sittings: which activity, and when it started */
  entries: { id: string; activity: string; start: string }[]
  /** day notes, by day */
  notes: { id: string; on: string; body: string }[]
  today: string
}

const pad = (n: number, w = 3) => String(n).padStart(w, '0')
/** a v4-shaped id, lower-case as the server writes it, unique per kind and index */
const uuid = (tag: number, i: number) => `${pad(tag, 8)}-0000-4000-8000-${pad(i, 12)}`

const day = (today: string, back: number) => {
  const [y, m, d] = today.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d - back))
  return t.toISOString().slice(0, 10)
}

export function stressTree(seed = 20261222, today = '2026-12-22'): StressTree {
  const rnd = seeded(seed)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]
  const term = (i: number, j: number, kind: string) => {
    const a = pick(STEMS)
    /* every fourth is a phrase, every seventh runs to the 32-character ceiling */
    const t =
      j % 7 === 0
        ? `${a} ${kind}${i}${j} `.padEnd(BRANCH_LIMIT.term, 'x').slice(0, BRANCH_LIMIT.term)
        : j % 4 === 0
          ? `${a} ${pick(STEMS)}`
          : `${a}${j}`
    return t.slice(0, BRANCH_LIMIT.term)
  }
  const list = (i: number, kind: string) =>
    Array.from({ length: BRANCH_LIMIT.terms }, (_, j) => term(i, j, kind))

  const rows: ChronicleBranch[] = []
  let parents: ChronicleBranch[] = []
  SHAPE.forEach((count, level) => {
    const made: ChronicleBranch[] = []
    for (let k = 0; k < count; k++) {
      const i = rows.length
      const parent = level === 0 ? null : parents[k % parents.length]
      const stem = STEMS[i % STEMS.length]
      /* every ninth name runs to the 60-character ceiling */
      const name =
        i % 9 === 0
          ? /* the server trims a name, so one on the ceiling never ends in a space */
            `${stem[0].toUpperCase()}${stem.slice(1)} ${'and more '.repeat(8)}`
              .slice(0, BRANCH_LIMIT.name)
              .replace(/ $/, '.')
          : `${stem[0].toUpperCase()}${stem.slice(1)} ${i}`
      /* a branch under a private one is private: closing a branch closes everything inside it */
      const isPrivate = parent?.private ? true : rnd() < 0.45
      const r: ChronicleBranch = {
        id: uuid(1, i),
        parent: parent?.id ?? null,
        name,
        description: `${name}. `.repeat(80).slice(0, BRANCH_LIMIT.description),
        keywords: list(i, 'k'),
        synonyms: list(i, 's'),
        rootWords: list(i, 'r').map((w) => w.replace(/[^a-zç]/g, '').slice(0, 8) || 'roo'),
        private: isPrivate,
        hidden: isPrivate || !!parent?.hidden,
        sort: Math.floor(rnd() * 5) * 10,
        colour: `#${pad(i * 7919, 6).slice(-6)}`,
        /* one trunk branch, two in the middle and a handful of twigs are put away */
        archived: i === 3 || i === 10 || i === 30 || (i >= 60 && i % 8 === 0),
        filed: { activities: 0, goals: 0, routines: 0, notes: 0 },
      }
      rows.push(r)
      made.push(r)
    }
    parents = made
  })

  /* 350 activities, 350 goals, 150 routines and 400 day notes filed; 2,000 more in the Root Bed */
  const things: StressThing[] = []
  const filings: Filing[] = []
  const notes: StressTree['notes'] = []
  const kinds: Array<[FileKind, number, number]> = [
    ['activity', 350, 150],
    ['goal', 350, 300],
    ['routine', 150, 50],
    ['note', 400, 1500],
  ]
  kinds.forEach(([kind, filedCount, bedCount], tag) => {
    for (let i = 0; i < filedCount + bedCount; i++) {
      const id = uuid(10 + tag, i)
      const words = Array.from({ length: 3 + Math.floor(rnd() * 12) }, () => pick(STEMS))
      const text = words.join(' ')
      const name = kind === 'note' ? text.slice(0, 70) : `${words[0]} ${i}`
      const wide = (kind === 'activity' || kind === 'goal') && rnd() < 0.4
      things.push({ kind, id, name, text, wide })
      if (kind === 'note') notes.push({ id, on: day(today, Math.floor(rnd() * 400)), body: text })
      if (i < filedCount) {
        const b = rows[Math.floor(rnd() * rows.length)]
        filings.push({ kind, id, branch: b.id })
        const key = (
          { activity: 'activities', goal: 'goals', routine: 'routines', note: 'notes' } as const
        )[kind]
        b.filed[key] += 1
      }
    }
  })

  const acts = things.filter((t) => t.kind === 'activity')
  const entries = Array.from({ length: 60 * 25 }, (_, i) => ({
    id: uuid(20, i),
    activity: acts[Math.floor(rnd() * acts.length)].id,
    start: `${day(today, Math.floor(i / 25))}T${pad(6 + (i % 16), 2)}:15:00.000Z`,
  }))

  return { rows, filings, things, entries, notes, today }
}
