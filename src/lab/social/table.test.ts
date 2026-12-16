import { describe, expect, it } from 'vitest'
import {
  HOLD_MS,
  act,
  openRoom,
  playComputer,
  present,
  receive,
  type Action,
  type Room,
  type Rules,
  type Wire,
} from './room'
import { rematchOf, tableLine, tableSeats, type Table } from './table'

/*
 * Every line a table can show, asked of the pure function the toys draw it from. The race to 10
 * from room.test.ts, with a computer on side 1 and a result, and a pile anybody adds to.
 */
type G = { total: number; turn: 0 | 1 }
const race: Rules<G, number> = {
  fresh: () => ({ total: 0, turn: 0 }),
  turn: (g) => (g.total >= 10 ? null : g.turn),
  legal: (g, m) => g.total < 10 && (m === 1 || m === 2),
  apply: (g, m) => ({ total: g.total + m, turn: g.turn === 0 ? 1 : 0 }),
  encode: (g) => g,
  decode: (x) => x as G,
  readMove: (x) => (x === 1 || x === 2 ? x : null),
  modes: ['versus', 'together'],
  computer: { side: 1, levels: ['easy'], choose: () => 1 },
  // whoever moved last reached 10: the side that is NOT on turn
  result: (g) => (g.total === 11 ? 'draw' : g.total >= 10 ? (g.turn === 0 ? 1 : 0) : null),
}
const versusOnly: Rules<G, number> = { ...race, modes: undefined, computer: undefined }
type P = { n: number }
const pile: Rules<P, number> = {
  fresh: () => ({ n: 0 }),
  turn: (g) => (g.n >= 3 ? null : 'any'),
  legal: () => true,
  apply: (g) => ({ n: g.n + 1 }),
  encode: (g) => g,
  decode: (x) => x as P,
  readMove: () => 1,
  modes: ['versus', 'together'],
  result: (g) => (g.n >= 3 ? 0 : null),
}

function table<T>(room: Partial<Room<T>> & { game: T }, live = true): Table<T, number> {
  return {
    live,
    room: {
      sub: 'x',
      me: 'ann',
      seq: 3,
      from: 'ann',
      seats: ['ann', 'bo'],
      mode: 'versus',
      level: 0,
      next: 0,
      present: ['bo', 'cy'],
      missing: {},
      ...room,
    },
    act: () => {},
    names: { bo: 'Bo', cy: 'Cy' },
  }
}
const at = (total: number, turn: 0 | 1 = 0): G => ({ total, turn })

describe('the line under a table', () => {
  it('before there is a room, and once the call has gone', () => {
    expect(tableLine({ live: false, room: null, act: () => {}, names: {} }, race)).toBe(
      'Joining the call’s game…',
    )
    // seated and mid-game: offered to carry on; watching: told only
    expect(tableLine(table({ game: at(4) }, false), race)).toBe(
      'The call’s game has stopped — carry on from here.',
    )
    expect(tableLine(table({ game: at(4), seats: ['bo', 'cy'] }, false), race)).toBe(
      'The call’s game has stopped.',
    )
  })
  it('somebody seated has gone', () => {
    expect(tableLine(table({ game: at(4), present: ['cy'] }), race)).toBe('Waiting for Bo…')
  })
  it('nobody seated, and one seat of two', () => {
    expect(tableLine(table({ game: at(0), seats: [null, null] }), race)).toBe(
      'Take a seat, then pick ⚔️ Versus or 🤝 Together (together against the computer). Anyone else watches.',
    )
    expect(
      tableLine(table({ game: at(0), seats: [null, null] }), race, { together: 'one board' }),
    ).toContain('(one board)')
    expect(tableLine(table({ game: at(0), seats: [null, null] }), versusOnly)).toBe(
      'Take a seat to play; anyone else in the call watches.',
    )
    expect(tableLine(table({ game: at(0), seats: ['ann', null] }), race)).toBe(
      'Waiting for somebody to take the other seat.',
    )
    expect(tableLine(table({ game: at(0), seats: [null, 'bo'] }), race)).toBe(
      'Take the other seat to play.',
    )
  })
  it('whose move it is, in versus and together, and the computer’s', () => {
    expect(tableLine(table({ game: at(4, 0) }), race)).toBe('Your turn.')
    expect(tableLine(table({ game: at(4, 1) }), race)).toBe('Bo’s turn.')
    expect(tableLine(table({ game: at(4, 0), mode: 'together', next: 0 }), race)).toBe(
      'Your move for the team.',
    )
    expect(tableLine(table({ game: at(4, 0), mode: 'together', next: 1 }), race)).toBe('Bo’s turn.')
    expect(tableLine(table({ game: at(4, 1), mode: 'together' }), race)).toBe(
      'The computer is thinking…',
    )
  })
  it('a game anybody may move in, in the toy’s words or the table’s', () => {
    expect(tableLine(table({ game: { n: 1 }, mode: 'together' }), pile)).toBe(
      'Play whenever you like.',
    )
    expect(
      tableLine(table({ game: { n: 1 }, mode: 'together' }), pile, { anyTime: 'Any lamp.' }),
    ).toBe('Any lamp.')
  })
  it('a finished game: who won, from each side of it, with the toy’s own score words', () => {
    const score = () => ', 10 to 8'
    expect(tableLine(table({ game: at(10, 1) }), race, { score })).toBe('🏆 You win, 10 to 8!')
    expect(tableLine(table({ game: at(10, 0) }), race, { score })).toBe('🏆 Bo wins, 10 to 8!')
    expect(tableLine(table({ game: at(10, 1), me: 'cy', present: ['ann', 'bo'] }), race)).toBe(
      '🏆 A friend wins!',
    )
    // the loser leaving afterwards does not take the result away: nobody is waited for after the end
    expect(tableLine(table({ game: at(10, 1), present: ['cy'] }), race, { score })).toBe(
      '🏆 You win, 10 to 8!',
    )
    expect(tableLine(table({ game: at(11, 0) }), race, { score })).toBe('A draw, 10 to 8.')
  })
  it('a finished game together: beaten or not, as a player and as a watcher', () => {
    const won = at(10, 1) // the team (side 0) moved last
    const lost = at(10, 0)
    expect(tableLine(table({ game: won, mode: 'together' }), race)).toBe(
      '🏆 You beat the computer together!',
    )
    expect(
      tableLine(table({ game: won, mode: 'together', me: 'cy', present: ['ann', 'bo'] }), race),
    ).toBe('🏆 A friend and Bo beat the computer together!')
    expect(tableLine(table({ game: lost, mode: 'together' }), race)).toBe('The computer wins.')
    expect(tableLine(table({ game: { n: 3 }, mode: 'together' }), pile)).toBe(
      '🏆 You did it together!',
    )
  })
})

/**
 * A call's table played through room.ts's own protocol — openRoom, present, act, receive, and the
 * host's playComputer — between tabs that each hold their own room, as useLabRoom hands it to the
 * toy. Each tab's line is read from the room that tab holds, so nothing here says how a tab knows
 * who played: only what each person at the table reads.
 */
function call(ids: string[]) {
  const rooms: Record<string, Room<G>> = {}
  const wire: { from: string; body: Wire }[] = []
  let now = 0
  /** tabs whose copies of what goes on the wire are lost */
  let deaf: string[] = []
  const send = (from: string, out: Wire[]) => wire.push(...out.map((body) => ({ from, body })))
  const flush = () => {
    for (let k = 0; wire.length && k < 1000; k++) {
      const { from, body } = wire.shift()!
      for (const id of Object.keys(rooms)) {
        if (id === from || deaf.includes(id)) continue
        const s = receive(race, rooms[id], from, body, now)
        rooms[id] = s.room
        send(id, s.out)
      }
    }
  }
  /** the host plays the computer whenever it is its move, as useLabRoom does after its pause */
  const settle = () => {
    flush()
    for (let k = 0; k < 20; k++) {
      const moved = Object.keys(rooms).some((id) => {
        const s = playComputer(race, rooms[id])
        if (s.room === rooms[id]) return false
        rooms[id] = s.room
        send(id, s.out)
        return true
      })
      if (!moved) return
      flush()
    }
  }
  const t = {
    /** a tab opens the toy and says hello; everybody here sees everybody else */
    open(id: string) {
      const s = openRoom(race, 'x', id, now)
      rooms[id] = s.room
      send(id, s.out)
      t.see()
    },
    /** who is on the toy now, at the clock's time: a tab not listed has closed */
    see(here = Object.keys(rooms)) {
      for (const id of Object.keys(rooms)) if (!here.includes(id)) delete rooms[id]
      for (const id of here) {
        const s = present(race, rooms[id], here, now)
        rooms[id] = s.room
        send(id, s.out)
      }
      settle()
    },
    by(id: string, a: Action<number>) {
      const s = act(race, rooms[id], a)
      rooms[id] = s.room
      send(id, s.out)
      settle()
    },
    /** the seated player whose move it is takes `n`; together, the computer answers */
    move(n: number) {
      const any = Object.values(rooms)[0]
      const seat = any.mode === 'together' ? any.next : any.game.turn
      t.by(any.seats[seat]!, { t: 'move', move: n })
    },
    at: (ms: number) => (now = ms),
    deaf: (ids: string[]) => (deaf = ids),
    room: (id: string) => rooms[id],
    line: (id: string) =>
      tableLine({ live: true, room: rooms[id], act: () => {}, names: { ...NAMES } }, race, {
        score: () => ', 10 to 8',
      }),
    /** every open tab's line, by tab */
    lines: () => Object.fromEntries(Object.keys(rooms).map((id) => [id, t.line(id)])),
  }
  for (const id of ids) t.open(id)
  return t
}
const NAMES = { ann: 'Ann', bo: 'Bo', cy: 'Cy', dee: 'Dee' }
/** Ann black, Bo white, Cy watching: 2 each in turn, and Ann's third 2 reaches 10 */
function annBeatsBo() {
  const t = call(['ann', 'bo', 'cy'])
  t.by('ann', { t: 'sit', seat: 0 })
  t.by('bo', { t: 'sit', seat: 1 })
  for (let k = 0; k < 5; k++) t.move(2)
  return t
}
const ANN_WON = {
  ann: '🏆 You win, 10 to 8!',
  bo: '🏆 Ann wins, 10 to 8!',
  cy: '🏆 Ann wins, 10 to 8!',
}

/*
 * ⚠️ A FINISHED GAME'S RESULT IS THE LINE UNTIL THE NEXT GAME (Evan, queued 11 Dec 2026: "After a
 * finished versus game, somebody standing up turns the winner's line into 'Waiting for somebody to
 * take the other seat.'"), whoever stands up or sits down afterwards. A game still going keeps
 * the empty seat's words of 10 Dec exactly.
 */
describe('a finished game’s result, whoever stands up or sits down afterwards', () => {
  it('the control: as the game finishes, every tab reads who won', () => {
    const t = annBeatsBo()
    expect(t.room('cy').game.total).toBe(10)
    expect(t.lines()).toEqual(ANN_WON)
  })
  it('the loser stands up: the winner and anybody watching still read the result', () => {
    const t = annBeatsBo()
    t.by('bo', { t: 'stand' })
    expect(t.room('cy').seats).toEqual(['ann', null])
    expect(t.lines()).toEqual(ANN_WON)
  })
  it('the loser goes, and the host frees the seat a minute on: the result stays', () => {
    const t = annBeatsBo()
    t.at(1000)
    t.see(['ann', 'cy'])
    t.at(1000 + HOLD_MS)
    t.see(['ann', 'cy'])
    expect(t.room('ann').seats).toEqual(['ann', null])
    expect(t.lines()).toEqual({ ann: ANN_WON.ann, cy: ANN_WON.cy })
  })
  it('the winner stands up: still the winner’s result, never the empty seat’s', () => {
    const t = annBeatsBo()
    t.by('ann', { t: 'stand' })
    expect(t.room('bo').seats).toEqual([null, 'bo'])
    expect(t.lines()).toEqual(ANN_WON)
  })
  it('both stand up, and somebody watching sits in the winner’s seat: still Ann’s win', () => {
    const t = annBeatsBo()
    t.by('bo', { t: 'stand' })
    t.by('ann', { t: 'stand' })
    expect(t.lines()).toEqual(ANN_WON)
    t.by('cy', { t: 'sit', seat: 0 })
    expect(t.room('ann').seats).toEqual(['cy', null])
    expect(t.lines()).toEqual(ANN_WON)
  })
  it('until the next game: a new game’s line, and its own result named after its own players', () => {
    const t = annBeatsBo()
    t.by('bo', { t: 'stand' })
    t.by('cy', { t: 'sit', seat: 1 })
    t.by('cy', { t: 'new' })
    expect(t.lines()).toEqual({ ann: 'Your turn.', bo: 'Ann’s turn.', cy: 'Ann’s turn.' })
    // Ann 1, Cy 2, Ann 2, Cy 2, Ann 1, and Cy's 2 reaches 10
    for (const n of [1, 2, 2, 2, 1, 2]) t.move(n)
    expect(t.room('ann').game.total).toBe(10)
    expect(t.lines()).toEqual({
      ann: '🏆 Cy wins, 10 to 8!',
      bo: '🏆 Cy wins, 10 to 8!',
      cy: '🏆 You win, 10 to 8!',
    })
  })
  it('a tab that lost every message of a whole new game does not name the last one’s players', () => {
    const t = call(['ann', 'bo', 'cy', 'dee'])
    t.by('ann', { t: 'sit', seat: 0 })
    t.by('bo', { t: 'sit', seat: 1 })
    for (let k = 0; k < 5; k++) t.move(2)
    t.by('bo', { t: 'stand' })
    t.by('dee', { t: 'sit', seat: 1 })
    expect(t.line('cy')).toBe('🏆 Ann wins, 10 to 8!')
    // Cy's copies are lost from the new game to its finish, which Dee wins
    t.deaf(['cy'])
    t.by('ann', { t: 'new' })
    for (const n of [1, 2, 2, 2, 1, 2]) t.move(n)
    expect(t.line('ann')).toBe('🏆 Dee wins, 10 to 8!')
    t.deaf([])
    // the next state after it is the first Cy hears of that game: Dee's win, with Ann still seated
    t.by('ann', { t: 'stand' })
    expect(t.room('cy').game.total).toBe(10)
    expect(t.line('cy')).toBe('🏆 Dee wins, 10 to 8!')
    expect(t.line('dee')).toBe('🏆 You win, 10 to 8!')
  })
  it('a tab opening the toy afterwards: the winner still seated is named, and one gone is not', () => {
    const t = annBeatsBo()
    t.by('bo', { t: 'stand' })
    t.open('dee')
    expect(t.line('dee')).toBe('🏆 Ann wins, 10 to 8!')
    const u = annBeatsBo()
    u.by('ann', { t: 'stand' })
    u.open('dee')
    // nobody this tab can name won it: never "🏆 Empty seat wins", nor whoever sits there later
    expect(u.line('dee')).toBe('Game over, 10 to 8.')
    u.by('dee', { t: 'sit', seat: 0 })
    expect(u.lines()).toEqual({ ...ANN_WON, dee: 'Game over, 10 to 8.' })
  })
  it('the control: a game still going keeps the empty seat’s words of 10 Dec', () => {
    const t = call(['ann', 'bo', 'cy'])
    t.by('ann', { t: 'sit', seat: 0 })
    t.by('bo', { t: 'sit', seat: 1 })
    t.move(2)
    t.move(2)
    t.by('bo', { t: 'stand' })
    expect(t.lines()).toEqual({
      ann: 'Waiting for somebody to take the other seat.',
      bo: 'Take the other seat to play.',
      cy: 'Take the other seat to play.',
    })
  })
  it('together: the team that won is both of them, whoever stands up afterwards', () => {
    const t = call(['ann', 'bo', 'cy'])
    t.by('ann', { t: 'sit', seat: 0 })
    t.by('bo', { t: 'sit', seat: 1 })
    t.by('ann', { t: 'mode', mode: 'together', level: 0 })
    // the computer answers each with 1: 2, 3, 5, 6, 8, 9, and the team's 1 reaches 10
    for (const n of [2, 2, 2, 1]) t.move(n)
    expect(t.room('cy').game.total).toBe(10)
    const won = {
      ann: '🏆 You beat the computer together, 10 to 8!',
      bo: '🏆 You beat the computer together, 10 to 8!',
      cy: '🏆 Ann and Bo beat the computer together, 10 to 8!',
    }
    expect(t.lines()).toEqual(won)
    t.by('bo', { t: 'stand' })
    expect(t.lines()).toEqual(won)
    t.by('ann', { t: 'stand' })
    expect(t.lines()).toEqual(won)
    // a tab opening the toy now never saw either of them seated: nobody to name
    t.open('dee')
    expect(t.lines()).toEqual({ ...won, dee: 'Game over, 10 to 8.' })
  })
})

describe('who is who at a table', () => {
  it('names, my seat, and who is waited for', () => {
    const s = tableSeats(table({ game: at(4), present: ['cy'] }), race)
    expect([s.who('ann'), s.who('bo'), s.who('zed'), s.who(null)]).toEqual([
      'You',
      'Bo',
      'A friend',
      'Empty seat',
    ])
    expect(s.mySeat).toBe(0)
    expect(s.waiting).toBe('bo')
    expect(s.leftAlone).toBe(true)
  })
  it('a watcher is never left alone, and a finished game has nobody to carry on', () => {
    expect(tableSeats(table({ game: at(4), me: 'cy' }, false), race).leftAlone).toBe(false)
    expect(tableSeats(table({ game: at(10, 1) }, false), race).leftAlone).toBe(false)
  })
  /* Evan, 10 Dec 2026: the friend stood up, or the host freed their seat a minute after they went.
     The game waits for somebody to sit, so the one left is offered what anybody left is offered */
  it('left alone by an empty seat in a versus game under way, waiting for somebody to sit', () => {
    const alone = table({ game: at(4), seats: ['ann', null] })
    expect([tableSeats(alone, race).waiting, tableSeats(alone, race).leftAlone]).toEqual([
      null,
      true,
    ])
    expect(tableLine(alone, race)).toBe('Waiting for somebody to take the other seat.')
    expect(tableSeats(table({ game: at(4), seats: [null, 'ann'] }), race).leftAlone).toBe(true)
    // a game nobody has played yet: waiting for an opponent is not having been left
    expect(tableSeats(table({ game: at(0), seats: ['ann', null] }), race).leftAlone).toBe(false)
    // together, a teammate left alone takes every move of the side, so has nothing to carry on
    const team = table({ game: at(4), seats: ['ann', null], mode: 'together' })
    expect(tableSeats(team, race).leftAlone).toBe(false)
    // a watcher, and a game that is over
    const watching = table({ game: at(4), seats: [null, 'bo'], me: 'cy', present: ['ann', 'bo'] })
    expect(tableSeats(watching, race).leftAlone).toBe(false)
    expect(tableLine(watching, race)).toBe('Take the other seat to play.')
    expect(tableSeats(table({ game: at(10, 1), seats: ['ann', null] }), race).leftAlone).toBe(false)
  })
})

describe('a rematch by turns, from a finished call game', () => {
  const byTurns = (sub: string) => sub === 'x'
  it('challenges the other seat to the same toy, from either seat, once the game is over', () => {
    expect(rematchOf(table({ game: at(10) }), race, byTurns)).toEqual({
      friend: 'bo',
      mode: 'versus',
      level: null,
    })
    expect(rematchOf(table({ game: at(10), me: 'bo' }), race, byTurns)).toEqual({
      friend: 'ann',
      mode: 'versus',
      level: null,
    })
    // a draw is over too
    expect(rematchOf(table({ game: at(11) }), race, byTurns)?.friend).toBe('bo')
    // and the call having gone since does not take it away
    expect(rematchOf(table({ game: at(10) }, false), race, byTurns)?.friend).toBe('bo')
  })
  it('together, the same two against the computer at the level they were playing', () => {
    expect(rematchOf(table({ game: at(10), mode: 'together' }), race, byTurns)).toEqual({
      friend: 'bo',
      mode: 'together',
      level: 'easy',
    })
    expect(rematchOf(table({ game: at(10), mode: 'together', level: 3 }), race, byTurns)).toBeNull()
  })
  it('nothing while the game goes on, for a watcher, alone at the table, or on a toy with no matches', () => {
    expect(rematchOf(table({ game: at(4) }), race, byTurns)).toBeNull()
    expect(rematchOf(table({ game: at(10), seats: ['bo', 'cy'] }), race, byTurns)).toBeNull()
    expect(rematchOf(table({ game: at(10), seats: ['ann', null] }), race, byTurns)).toBeNull()
    expect(rematchOf(table({ game: at(10), sub: 'y' }), race, byTurns)).toBeNull()
    expect(
      rematchOf({ live: false, room: null, act: () => {}, names: {} }, race, byTurns),
    ).toBeNull()
    // a toy whose matches have no Together is not offered one from a together game
    expect(rematchOf(table({ game: at(10), mode: 'together' }), versusOnly, byTurns)).toBeNull()
    // and a toy with a computer but no Together by turns is not offered one either
    const computerButVersus: Rules<G, number> = { ...race, modes: ['versus'] }
    expect(
      rematchOf(table({ game: at(10), mode: 'together' }), computerButVersus, byTurns),
    ).toBeNull()
  })
})
