import { describe, expect, it } from 'vitest'
import { SUGGEST, suggestBranches, words } from './branchSuggest'
import type { ChronicleBranch } from './branches'

const b = (
  id: string,
  parent: string | null,
  name: string,
  more: Partial<ChronicleBranch> = {},
): ChronicleBranch => ({
  id,
  parent,
  name,
  description: '',
  keywords: [],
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

const rows = (): ChronicleBranch[] => [
  b('health', null, 'Health', { keywords: ['doctor'], synonyms: ['wellbeing'] }),
  b('fit', 'health', 'Fitness', {
    keywords: ['gym', 'leg day'],
    synonyms: ['workout'],
    rootWords: ['run', 'lift'],
  }),
  b('family', null, 'Family', { keywords: ['mum', 'dad'], synonyms: ['relatives'] }),
  b('kids', 'family', 'Kids', { keywords: ['school run'], rootWords: ['nap'] }),
  b('music', null, 'Music', { keywords: ['piano', 'guitar'], rootWords: ['practis'] }),
]

describe('words', () => {
  it('lower-cases, drops accents and punctuation', () => {
    expect(words('Café RUN! — leg-day')).toEqual(['cafe', 'run', 'leg', 'day'])
    expect(words('')).toEqual([])
  })
})

describe('what scores, and how much', () => {
  it('a name word 3, a keyword 3, a synonym 2, a root word 1', () => {
    expect(suggestBranches('fitness', rows())).toEqual([
      { branch: 'fit', score: SUGGEST.name, matched: ['fitness'] },
    ])
    expect(suggestBranches('gym', rows())).toEqual([
      { branch: 'fit', score: SUGGEST.keyword, matched: ['gym'] },
    ])
    /* a synonym alone is 2, under the bar */
    expect(suggestBranches('workout', rows())).toEqual([])
    expect(suggestBranches('workout running', rows())).toEqual([
      { branch: 'fit', score: SUGGEST.synonym + SUGGEST.rootWord, matched: ['workout', 'run'] },
    ])
  })

  it('needs 3, so a root word alone never suggests', () => {
    expect(suggestBranches('lifting', rows())).toEqual([])
    expect(suggestBranches('lifting running', rows())).toEqual([])
    expect(suggestBranches('lifting running workout', rows())[0]).toMatchObject({
      branch: 'fit',
      score: 4,
    })
  })

  it('a phrase matches as a phrase, not as its words', () => {
    expect(suggestBranches('it was leg day', rows())[0]).toMatchObject({
      branch: 'fit',
      matched: ['leg day'],
    })
    expect(suggestBranches('my leg hurt all day', rows())).toEqual([])
    expect(suggestBranches('the school run was late', rows())[0]).toMatchObject({ branch: 'kids' })
  })

  it('counts a word once, at its best weight', () => {
    const r = [b('gym', null, 'Gym', { keywords: ['gym'], synonyms: ['gym'] })]
    expect(suggestBranches('gym', r)).toEqual([{ branch: 'gym', score: 3, matched: ['gym'] }])
  })

  it('a root word needs three letters, and matches the start of a word only', () => {
    const r = [b('x', null, 'X', { keywords: ['zzz'], rootWords: ['go', 'ran'] })]
    expect(suggestBranches('zzz going', r)[0].score).toBe(3)
    expect(suggestBranches('zzz grand', r)[0].score).toBe(3)
    expect(suggestBranches('zzz ranch', r)[0].score).toBe(4)
  })

  it('reads keywords as typed: case and accents do not matter', () => {
    const r = [b('x', null, 'X', { keywords: ['Café'] })]
    expect(suggestBranches('a CAFE visit', r)).toHaveLength(1)
  })
})

describe('the ranking', () => {
  it('best first, at most two', () => {
    const got = suggestBranches('practising piano after gym with dad and mum', rows())
    expect(got).toHaveLength(SUGGEST.most)
    expect(got.map((s) => s.branch)).toEqual(['family', 'music'])
    expect(got[0].score).toBeGreaterThanOrEqual(got[1].score)
  })

  it('a tie goes to the deeper, more specific branch', () => {
    const r = [
      b('a', null, 'Outdoors', { keywords: ['hike'] }),
      b('b', 'a', 'Trails', { keywords: ['hike'] }),
    ]
    expect(suggestBranches('hike', r).map((s) => s.branch)).toEqual(['b', 'a'])
  })

  it('a tie at the same depth keeps the tree order', () => {
    const r = [
      b('z', null, 'Zed', { keywords: ['walk'], sort: 1 }),
      b('y', null, 'Why', { keywords: ['walk'], sort: 2 }),
    ]
    expect(suggestBranches('walk', r).map((s) => s.branch)).toEqual(['z', 'y'])
  })
})

describe('what is never suggested', () => {
  it('an archived branch, or one under it', () => {
    const r = rows().map((x) => (x.id === 'family' ? { ...x, archived: true } : x))
    expect(suggestBranches('school run with mum', r)).toEqual([])
  })

  it('the branch the thing is already in', () => {
    expect(suggestBranches('gym', rows(), 'fit')).toEqual([])
  })

  it('anything for empty text or no branches', () => {
    expect(suggestBranches('   ', rows())).toEqual([])
    expect(suggestBranches('gym', [])).toEqual([])
  })
})

describe('it only answers', () => {
  it('returns plain data and changes nothing it was given', () => {
    const r = rows()
    const before = JSON.stringify(r)
    suggestBranches('gym piano dad', r)
    expect(JSON.stringify(r)).toBe(before)
  })
})
