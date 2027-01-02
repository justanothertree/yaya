import { describe, expect, it } from 'vitest'
import type { Person } from '../types'
import { ratersOf, ratersOver } from './raters'

/**
 * Who the ratings are listed for. The pages are in sections/Ratings.newMember.test.tsx (signed in)
 * and Ratings.demo.test.tsx (signed out); these are the cases a page would be slow to ask.
 */
const person = (id: string, name: string, account?: string, ...groupIds: string[]): Person => ({
  id,
  name,
  color: '#c33333',
  exercises: [],
  colLabels: [],
  ownerUserId: account,
  groupIds,
})
const ME = { id: 'zed', name: 'Zed' }
const AL = person('p-al', 'Al', 'al', 'crew')
const BO = person('p-bo', 'Bo', 'bo', 'book club')
const PAT = person('p-pat', 'Pat', 'pat')
const PEOPLE = [PAT, BO, AL]
/** who rated it, by account */
const title = (groupId: string | null, ...who: string[]) => ({
  groupId,
  ratings: Object.fromEntries(who.map((id) => [id, { score: 70, icons: [] }])),
})
const names = (list: Person[]) => list.map((p) => p.name)

describe('ratersOf: the list for one title', () => {
  it('in no circuit it is you, and whoever has rated it', () => {
    expect(names(ratersOf(PEOPLE, title(null), ME))).toEqual(['Zed'])
    expect(names(ratersOf(PEOPLE, title(null, 'bo'), ME))).toEqual(['Zed', 'Bo'])
  })

  it('in a circuit it is you, its people, then anybody else who has rated it', () => {
    expect(names(ratersOf(PEOPLE, title('crew', 'pat'), ME))).toEqual(['Zed', 'Al', 'Pat'])
  })

  it('a rating with no name to it is a member, listed by the account that made it', () => {
    const list = ratersOf(PEOPLE, title('crew', 'gone', 'al'), ME)
    expect(list.map((p) => [p.id, p.name])).toEqual([
      ['zed', 'Zed'],
      ['al', 'Al'],
      ['gone', 'A member'],
    ])
  })

  it('you are one entry, by the name on your own row, whatever you have rated', () => {
    const zeddy = person('p-zed', 'Zeddy', 'zed', 'crew')
    expect(names(ratersOf([...PEOPLE, zeddy], title('crew', 'zed'), ME))).toEqual(['Zeddy', 'Al'])
    expect(names(ratersOf(PEOPLE, title('crew', 'zed'), ME))).toEqual(['Zed', 'Al'])
  })

  /* two rows for one account are one rater (ratersIn), and either row can be the one in the circuit */
  it('somebody with two rows is one entry, in the circuit by either of them', () => {
    const again = person('p-pat2', 'Patrick', 'pat', 'crew')
    expect(names(ratersOf([...PEOPLE, again], title('crew'), ME))).toEqual(['Zed', 'Pat', 'Al'])
  })
})

describe('ratersOver: the list for several', () => {
  it('is the people of every circuit they are in, and whoever rated them', () => {
    const board = [title('crew'), title(null, 'gone'), title('book club', 'al')]
    expect(names(ratersOver(PEOPLE, board, ME))).toEqual(['Zed', 'Bo', 'Al', 'A member'])
  })

  it('looking at one circuit, only that one’s titles say who', () => {
    const board = [title('crew'), title(null, 'gone'), title('book club', 'bo')]
    expect(names(ratersOver(PEOPLE, board, ME, 'crew'))).toEqual(['Zed', 'Al'])
  })

  it('nothing rated yet is still you', () => {
    expect(names(ratersOver(PEOPLE, [], ME))).toEqual(['Zed'])
  })
})

/* nobody on the demo board has an account or a circuit: by the rules above it would list nobody */
describe('signed out', () => {
  const DEMO = [person('1', 'Example'), person('2', 'Jo')]
  it('everybody is listed, rated or not, and nobody who is not on the board', () => {
    expect(names(ratersOf(DEMO, title(null, '2', 'gone'), null))).toEqual(['Example', 'Jo'])
    expect(names(ratersOver(DEMO, [title(null, 'gone')], null))).toEqual(['Example', 'Jo'])
  })
})
