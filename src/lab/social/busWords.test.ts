import { describe, expect, it } from 'vitest'
import { KNOBS, decide, hopMs, hopPlan, listen, type Bus, type Rider } from './bus'
import {
  ABOUT_TO_LEAVE,
  ALL_OFF,
  GATE_SHUT,
  HOPPED_OFF,
  JUST_FOR_FUN,
  NO_STAR_NOT_ON_BUS,
  PENDING,
  SHARING_OFF,
  STALLED,
  arrivedWords,
  busLine,
  capReachedWords,
  diceChoseWords,
  faceCard,
  finaleWords,
  followEndedWords,
  followOffWords,
  missedWords,
  gameWords,
  guideGoneWords,
  heading,
  leavingSaid,
  hopWords,
  leavingWords,
  catchUpToy,
  lineWith,
  offerWords,
  phaseLine,
  podiumWords,
  riderWords,
  saidOf,
  skippedWords,
  startedRow,
  startedWords,
  starLineWords,
  stopLogWords,
  startedAtOnceWords,
  SLOT,
  pins,
  turnSaid,
  answerOf,
  type BusButton,
  type Declined,
  type Line,
  type View,
} from './busWords'
import {
  GHOSTS_IN_CODE,
  LIVE_IN_CODE,
  SHARED_IN_CODE,
  TURNS_IN_CODE,
} from './__fixtures__/sharedInCode'

/*
 * The plan's cast: Ann, Bo, Cy and Dee. Ids sort Bo < Ann < Cy < Dee, and Ann starts the tour, so
 * boarding order (Ann, Bo, Cy) is not id order and no sentence can pass by sorting.
 */
const BO = 'u1'
const ANN = 'u2'
const CY = 'u3'
const DEE = 'u4'
const NAMES: Record<string, string> = { [BO]: 'Bo', [ANN]: 'Ann', [CY]: 'Cy', [DEE]: 'Dee' }
const LAB: Record<string, string> = {
  fourrow: 'Four in a row',
  swarm: 'Swarm',
  paint: 'Paint',
  lamps: 'Lamps',
  chess: 'Chess',
  hex: 'Hex',
  hearts: 'Hearts',
  backgammon: 'Backgammon',
  trials: 'Bike trials',
}
const NOW = 1_000_000
const rider = (id: string, over: Partial<Rider> = {}): Rider => ({
  id,
  on: true,
  stars: 0,
  played: 0,
  ...over,
})
const stop = (toy: string, over: Partial<Bus['stops'][number]> = {}) => ({
  toy,
  cap: 2 as const,
  games: [] as [number, number, number][],
  won: [] as number[],
  ...over,
})

/** a bus as `me` holds it: Ann's tour, three riders, nothing happened yet, its last state just in */
function busFor(me: string, over: Partial<Bus> = {}): Bus {
  return {
    ...listen(me, 0),
    seq: 9,
    from: BO,
    tour: 'tour0001',
    len: 5,
    riders: [rider(ANN), rider(BO), rider(CY)],
    guide: 0,
    phase: 'pick',
    openAt: NOW,
    freeAt: NOW + KNOBS.IDLE_MS,
    due: NOW + KNOBS.TOUR_IDLE_MS,
    heard: true,
    stateAt: NOW,
    ...over,
  }
}
function view(me: string, over: Partial<Bus> = {}, v: Partial<View> = {}): View {
  return {
    bus: busFor(me, over),
    now: NOW,
    k: KNOBS,
    name: (id) => NAMES[id] ?? null,
    toy: (id) => LAB[id] ?? null,
    title: (id) => LAB[id] ?? (id === 'secret' ? 'Secret Garden' : null),
    roster: new Set([ANN, BO, CY, DEE]),
    present: new Set([ANN, BO, CY, DEE]),
    subOf: () => 'fourrow',
    myToy: 'swarm',
    seated: false,
    inMatch: false,
    consent: null,
    hopAt: null,
    people: 4,
    ...v,
  }
}
const text = (v: View) => phaseLine(v)?.text
const labels = (v: View) => phaseLine(v)?.buttons.map((b) => b.label)

describe('the tour starts (§1.2, 1–2)', () => {
  it('says who started it, to them and to everybody else', () => {
    expect(startedWords(view(ANN))).toBe(
      'You started a party tour: 5 stops, and everybody takes a turn to roll. You roll first.',
    )
    expect(startedWords(view(BO))).toBe(
      'Ann started a party tour: 5 stops, and everybody takes a turn to roll. Ann rolls first. When the bus picks a stop, press Take me there to come along.',
    )
    expect(startedWords(view(BO, {}, { stars: true }))).toBe(
      'Ann started a party tour: 5 stops, everybody takes a turn to roll, and a star for each game won at a stop. Ann rolls first. When the bus picks a stop, press Take me there to come along.',
    )
    expect(startedRow(view(BO))).toBe("🚌 Ann's party tour · Ann rolls first.")
    expect(heading(view(BO))).toBe('🚌 Party tour · 5 stops')
    expect(labels(view(ANN))).toEqual(['🎲 Roll', 'Hop off'])
    expect(labels(view(BO))).toEqual([])
  })
  it('a tour that lost to another started at the same moment', () => {
    const mine = busFor(ANN, { tour: 'tour0002', riders: [rider(ANN)] })
    const v = view(ANN, { riders: [rider(BO)] })
    expect(saidOf(mine, v)).toBe(startedAtOnceWords(v, BO))
    expect(startedAtOnceWords(v, BO)).toBe(
      "More than one tour started at once; this one is Bo's. Press Take me there at the first stop to ride.",
    )
  })
  it('however many tours started at once, nothing said to a starter counts them wrong', () => {
    const NUMBER: Record<string, number> = { two: 2, three: 3, four: 4, five: 5 }
    const counted = (s: string) => {
      const m = /\b(two|three|four|five)\s+tours?\b/i.exec(s)
      return m ? NUMBER[m[1].toLowerCase()] : null
    }
    /* every order the other tours can reach a starter in */
    const orders = (xs: string[]): string[][] =>
      xs.length <= 1
        ? [xs]
        : xs.flatMap((x, i) => orders(xs.filter((_, j) => j !== i)).map((o) => [x, ...o]))
    for (const n of [2, 3, 4]) {
      const starters = [BO, ANN, CY, DEE].slice(0, n)
      /* each starter's own fresh tour; the lower starter's wins (bus.ts's beats) */
      const tourOf = (starter: string): Partial<Bus> => ({
        tour: `tour000${starters.indexOf(starter) + 1}`,
        from: starter,
        seq: 1,
        riders: [rider(starter)],
      })
      for (const me of starters) {
        const said: string[] = []
        for (const order of orders(starters.filter((s) => s !== me))) {
          let held = me
          for (const s of order) {
            if (s > held) continue
            const v = view(me, tourOf(s))
            const words = saidOf(busFor(me, tourOf(held)), v)
            if (words) said.push(words)
            held = s
          }
        }
        if (me !== BO) expect(said.length).toBeGreaterThan(0)
        for (const s of said) expect([n, me, s, counted(s)]).toEqual([n, me, s, counted(s) && n])
      }
    }
  })
})

describe('the roll (§1.2, 3)', () => {
  const faces = ['fourrow', 'swarm', 'paint'] as [string, string, string]
  /* the guide's own roll, as the state that carried it showed (bus.ts's guideRolled) */
  const rolled = { phase: 'choose' as const, faces, guideRolled: true }
  it('the guide picks from three cards; everybody else is told what was rolled', () => {
    const ann = view(ANN, rolled)
    expect(text(ann)).toBe('You rolled. Pick the next stop:')
    expect(labels(ann)).toEqual(['Go to Four in a row', 'Go to Swarm', 'Go to Paint'])
    expect(faceCard(ann, 'fourrow').kind).toBe('a game for two at a table')
    expect(faceCard(ann, 'swarm').kind).toBe('a toy to look at')
    expect(faceCard(view(ANN, {}, { stars: true }), 'fourrow').star).toBe(
      '⭐ win a game here for a star',
    )
    expect(faceCard(view(ANN, {}, { stars: true }), 'paint').star).toBe('no star here')
    expect(text(view(BO, rolled))).toBe(
      'Ann rolled Four in a row, Swarm and Paint and is choosing…',
    )
    expect(text(view(BO, { ...rolled, faces: ['secret', 'swarm', 'paint'] }))).toBe(
      "Ann rolled a toy that isn't in your Lab, Swarm and Paint and is choosing…",
    )
    expect(saidOf(busFor(ANN), view(ANN, rolled))).toBe('You rolled. Pick the next stop:')
  })
  it('a face for a game played by turns says so, and is worth no star (30 Nov 2026)', () => {
    /* the dice show only toys friends can play together (tour.ts's routable), and Hearts is one:
       by turns, with no table to sit at — not "a toy to look at" */
    const ann = view(ANN, { phase: 'choose', faces: ['fourrow', 'hearts', 'backgammon'] })
    expect(faceCard(ann, 'hearts').kind).toBe('a game to play by turns')
    expect(faceCard(ann, 'backgammon').kind).toBe('a game to play by turns')
    expect(faceCard(view(ANN, {}, { stars: true }), 'hearts').star).toBe('no star here')
  })
  it("a face for Bike trials is a race against each other's ghosts, worth no star (3 Dec 2026)", () => {
    /* friends' best runs this call ride on everybody else's screen there (useCallGhosts): not a
       table, not a game by turns, and not "a toy to look at" */
    const ann = view(ANN, { phase: 'choose', faces: ['fourrow', 'trials', 'hearts'] })
    expect(faceCard(ann, 'trials').kind).toBe("a race against each other's ghosts")
    expect(faceCard(view(ANN, {}, { stars: true }), 'trials').star).toBe('no star here')
  })
  it('every toy friends can play together has words of its own on its face', () => {
    /* read from the code, not from ways.ts: a toy that gains a way — a ghost, step 4 — must gain
       its words in the same change, or its face calls it "a toy to look at" */
    const ann = view(ANN)
    const bare: string[] = []
    for (const toy of SHARED_IN_CODE)
      if (faceCard(ann, toy).kind === 'a toy to look at') bare.push(toy)
    expect(bare).toEqual([])
    for (const toy of LIVE_IN_CODE)
      expect([toy, faceCard(ann, toy).kind]).toEqual([toy, 'a game for two at a table'])
    for (const toy of TURNS_IN_CODE)
      if (!LIVE_IN_CODE.has(toy))
        expect([toy, faceCard(ann, toy).kind]).toEqual([toy, 'a game to play by turns'])
    expect(GHOSTS_IN_CODE.size).toBeGreaterThan(0)
    for (const toy of GHOSTS_IN_CODE)
      if (!LIVE_IN_CODE.has(toy) && !TURNS_IN_CODE.has(toy))
        expect([toy, faceCard(ann, toy).kind]).toEqual([toy, "a race against each other's ghosts"])
  })
  it('a roll somebody made for an idle guide is never said to be the guide’s own', () => {
    /* Bo idled past freeAt; the roll came after it, so anybody on the bus may have made it */
    const late = { ...rolled, guide: 1, guideRolled: false }
    expect(text(view(BO, late))).toBe('Somebody rolled for you. Pick the next stop:')
    expect(saidOf(busFor(BO, { guide: 1 }), view(BO, late))).toBe(
      'Somebody rolled for you. Pick the next stop:',
    )
    expect(text(view(ANN, late, { rolled: true }))).toBe(
      'You rolled Four in a row, Swarm and Paint for Bo, and Bo is choosing…',
    )
    expect(text(view(DEE, late))).toBe(
      'Somebody rolled Four in a row, Swarm and Paint for Bo, and Bo is choosing…',
    )
    /* Bo's own roll after idling is still his, said so by his own browser */
    expect(text(view(BO, late, { rolled: true }))).toBe('You rolled. Pick the next stop:')
    /* known to be the guide's own: the plan's sentences */
    const own = { ...rolled, guide: 1 }
    expect(text(view(BO, own))).toBe('You rolled. Pick the next stop:')
    expect(text(view(DEE, own))).toBe('Bo rolled Four in a row, Swarm and Paint and is choosing…')
  })
  it('the dice choose for a guide who does not', () => {
    const v = view(BO, { phase: 'ready', toy: 'fourrow', ready: [] })
    expect(saidOf(busFor(BO, { phase: 'choose', faces }), v)).toBe(
      "Ann didn't choose, so the dice chose Four in a row.",
    )
    expect(diceChoseWords(v, ANN, 'fourrow')).toBe(
      "Ann didn't choose, so the dice chose Four in a row.",
    )
  })
})

describe('the ready check (§1.2, 4–5)', () => {
  /* stop 2 is boarding: Ann picked Four in a row three seconds ago */
  const ready = (over: Partial<Bus> = {}) => ({
    phase: 'ready' as const,
    toy: 'fourrow',
    ready: [0],
    readyAt: NOW - 3000,
    due: NOW + 12_000,
    stops: [stop('lamps')],
    ...over,
  })
  const yes = (n = 2) => ({ tour: 'tour0001', n, toy: 'fourrow', leaves: null })
  it('the guide, whose pick was their yes, gets Go now from five seconds', () => {
    const at0 = view(ANN, ready({ readyAt: NOW, due: NOW + 15_000 }), { consent: yes() })
    expect(text(at0)).toBe("You're going to Four in a row. 1 going so far. The bus leaves in 15 s.")
    expect(labels(at0)).toEqual(['Stay here'])
    const at5 = view(ANN, ready({ readyAt: NOW - 5000, due: NOW + 10_000 }), { consent: yes() })
    expect(labels(at5)).toEqual(['Go now', 'Stay here'])
  })
  it('a rider asked, a non-rider invited, and the yes saying what it costs', () => {
    const bo = view(BO, ready())
    expect(text(bo)).toBe('Next stop: Four in a row. Going? The bus leaves in 12 s.')
    expect(labels(bo)).toEqual(['🚌 Take me there', 'Not this one'])
    const dee = view(DEE, ready())
    expect(text(dee)).toBe(
      'Next stop: Four in a row. The bus leaves in 12 s. Press Take me there to come along.',
    )
    expect(labels(dee)).toEqual(['🚌 Take me there'])
    expect(labels(view(DEE, ready(), { seated: true }))).toEqual(['🚌 Leave my game and go'])
    /* and the line asks for the press by the button's own words */
    expect(text(view(DEE, ready(), { seated: true }))).toBe(
      'Next stop: Four in a row. The bus leaves in 12 s. Press Leave my game and go to come along.',
    )
    expect(labels(view(DEE, ready(), { inMatch: true }))).toEqual(['🚌 Leave this match and go'])
  })
  it('nothing to press where there is nothing to do', () => {
    const here = view(DEE, ready(), { myToy: 'fourrow' })
    expect(text(here)).toBe("Next stop: Four in a row. You're already here.")
    expect(labels(here)).toEqual([])
    const lacking = view(DEE, ready({ toy: 'secret' }))
    expect(text(lacking)).toBe(
      "Next stop: a toy that isn't in your Lab, so you'll sit this one out.",
    )
    expect(labels(lacking)).toEqual([])
    const sixteen = Array.from({ length: 16 }, (_, i) => rider(`z${i}`))
    const full = view(DEE, ready({ riders: sixteen }))
    expect(text(full)).toBe('Next stop: Four in a row. The bus is full.')
    expect(labels(full)).toEqual([])
  })
  it('after a yes, and after a no — counts, never names', () => {
    const bo = view(BO, ready({ ready: [0, 1, 2], due: NOW + 9000 }), { consent: yes() })
    expect(text(bo)).toBe("You're going to Four in a row. 3 going so far. The bus leaves in 9 s.")
    expect(labels(bo)).toEqual(['Stay here'])
    /* this browser's own yes counts the moment it is pressed, before the host has heard it */
    const early = view(BO, ready({ ready: [0] }), { consent: yes() })
    expect(text(early)).toContain('2 going so far')
    const cy = view(CY, ready({ ready: [0, 1], no: [2] }))
    expect(text(cy)).toBe("You're staying here this stop. 2 going.")
    expect(labels(cy)).toEqual(['🚌 Take me there after all'])
    /* ⚠️ A NO KEEPS THE WAY BACK WHERE THE FINGER WAS. This said the line above the toy went quiet
       after a no ("a no is an answer: the line stops asking") — and wired, that took the button
       from under the finger that had just pressed Stay here in it. It says you are staying, and
       offers the way back on the same element (SLOT: take and stay are one slot) */
    expect(busLine(cy)).toEqual({
      text: '🚌 Staying here: Four in a row in 12 s',
      buttons: [{ act: 'take', label: 'Take me there after all', n: 2, toy: 'fourrow' }],
    })
    expect(SLOT.take).toBe(SLOT.stay)
    /* nobody going says so: the count does not vanish at zero */
    expect(text(view(CY, ready({ ready: [], no: [2] })))).toBe(
      "You're staying here this stop. 0 going.",
    )
  })
  it('above the toy, for somebody scrolled down to it', () => {
    /* each answer carries the departure and the toy it was drawn for: stop 2, Four in a row */
    expect(busLine(view(BO, ready()))).toEqual({
      text: '🚌 Four in a row in 12 s',
      buttons: [{ act: 'take', label: 'Take me there', n: 2, toy: 'fourrow' }],
    })
    const going = view(BO, ready({ due: NOW + 6000 }), { consent: yes() })
    expect(busLine(going)).toEqual({
      text: "🚌 You're going to Four in a row in 6 s",
      buttons: [{ act: 'stay', label: 'Stay here', n: 2, toy: 'fourrow' }],
    })
  })
  it('a yes for another toy at the same departure is not a yes to this one', () => {
    /* Bo said yes to Four in a row for stop 2, and that window was skipped; now it is Hex */
    const stale = { consent: yes() }
    const bo = view(BO, ready({ toy: 'hex' }), stale)
    expect(text(bo)).toBe('Next stop: Hex. Going? The bus leaves in 12 s.')
    expect(labels(bo)).toEqual(['🚌 Take me there', 'Not this one'])
    expect(busLine(bo)).toEqual({
      text: '🚌 Hex in 12 s',
      buttons: [{ act: 'take', label: 'Take me there', n: 2, toy: 'hex' }],
    })
    /* and nobody is counted going who is not: Bo's stale yes is not one of the two */
    const going = view(BO, ready({ toy: 'hex', ready: [0, 2], no: [1] }), stale)
    expect(text(going)).toBe("You're staying here this stop. 2 going.")
  })
  it('a press the bus moved past says so', () => {
    expect(missedWords(view(BO), 'hex')).toBe(
      "Too late for Hex: the bus had moved on, so you're staying here.",
    )
    expect(missedWords(view(BO), 'secret')).toBe(
      "Too late for a toy that isn't in your Lab: the bus had moved on, so you're staying here.",
    )
  })
  it('following somebody ends when you take the bus, and the bus when you follow', () => {
    expect(followEndedWords('Cy')).toBe("You're on the bus, so you've stopped following Cy.")
    expect(followOffWords('Bo')).toBe('You hopped off the party tour to follow Bo.')
  })
})

describe('the bus leaves (§1.2, 6–7)', () => {
  /* stop 1 just left with Ann, Bo and Cy; the count ends in one second */
  const left = (over: Partial<Bus> = {}) => ({
    stops: [stop('fourrow')],
    went: [0, 1, 2],
    guide: 1,
    leaveAt: NOW + 1000,
    openAt: NOW + 1000 + 2 * 250 + KNOBS.DWELL_MS,
    freeAt: NOW + 1000 + 2 * 250 + KNOBS.DWELL_MS + KNOBS.IDLE_MS,
    ...over,
  })
  it('riders count down to their own hop', () => {
    const consent = { tour: 'tour0001', n: 1, toy: 'fourrow', leaves: null }
    const ann = view(ANN, left(), { consent, hopAt: NOW + 3000 })
    expect(text(ann)).toBe('Off to Four in a row in 3')
    expect(labels(ann)).toEqual(['Stay here'])
    const prev = busFor(ANN, { phase: 'ready', toy: 'fourrow', ready: [0, 1, 2] })
    expect(saidOf(prev, view(ANN, left({ leaveAt: NOW + 3000 }), { consent }))).toBe(
      'Leaving for Four in a row in 3 seconds.',
    )
    expect(leavingWords(ann, 'fourrow', 3000)).toBe('Leaving for Four in a row in 3 seconds.')
    /* a departure heard after its count ran out is not "leaving in 0 seconds" (seen on the dev
       call): it has gone, and what is said is what the line shows */
    expect(saidOf(prev, view(ANN, left({ leaveAt: NOW }), { consent }))).toBe(
      'The bus already left for Four in a row.',
    )
    expect(hopWords(ann, 'fourrow')).toBe('🚌 Off to Four in a row!')
    expect(arrivedWords(ann, 'fourrow', ['Ann', 'Bo'])).toBe(
      "You're at Four in a row, with Ann and Bo.",
    )
    expect(arrivedWords(ann, 'fourrow', [])).toBe("You're at Four in a row.")
  })
  it('somebody who did not press sees it go, and may come too until the last rider lands', () => {
    const dee = view(DEE, left())
    expect(text(dee)).toBe('The bus is leaving for Four in a row with 3 riders.')
    expect(labels(dee)).toEqual(['Come too'])
    const landing = NOW + 1000 + 3 * hopMs(4, 'fourrow')
    const after = view(DEE, left(), { ...{}, now: landing })
    expect(text(after)).toBe('The bus left for Four in a row with 3 riders.')
    expect(labels(after)).toEqual(['Catch up'])
    expect(text(view(DEE, left({ went: [0] })))).toBe(
      'The bus is leaving for Four in a row with 1 rider.',
    )
    /* Come too carries the stop it was drawn for: stop 1, Four in a row */
    expect(phaseLine(dee)?.buttons).toEqual([
      { act: 'come', label: 'Come too', n: 1, toy: 'fourrow' },
    ])
  })
  it('a yes kept from a window that was skipped is not a yes to the stop the bus went to', () => {
    /* Dee said yes to Four in a row for stop 1; that window was skipped, and the bus went to Hex */
    const stale = { consent: { tour: 'tour0001', n: 1, toy: 'fourrow', leaves: null } }
    const dee = view(DEE, left({ stops: [stop('hex')] }), stale)
    expect(text(dee)).toBe('The bus is leaving for Hex with 3 riders.')
    expect(labels(dee)).toEqual(['Come too'])
    const counting = view(DEE, left({ stops: [stop('hex')] }), { ...stale, hopAt: NOW + 900 })
    expect(text(counting)).toBe('The bus is leaving for Hex with 3 riders.')
  })
  it('Catch up goes to the stop the bus is at, never to the one an old offer was about', () => {
    /* Cy stayed in her game at stop 1 (Four in a row) and was offered; nothing clears that offer when
       the bus moves on. At stop 2 the bus has landed on Hex, and the line Cy is shown is the phase
       line's "left for Hex" with Catch up under it, the only Catch up on screen */
    const stale = { key: 'tour0001:1', toy: 'fourrow', why: 'seat' as const }
    const atHex = left({
      stops: [stop('fourrow'), stop('hex')],
      went: [0, 1],
      leaveAt: NOW - 60_000,
      openAt: NOW + 5000,
      freeAt: NOW + 5000 + KNOBS.IDLE_MS,
    })
    const cy = view(CY, atHex)
    const line = lineWith(cy, stale)
    expect(line?.text).toBe('The bus left for Hex with 2 riders.')
    expect(line?.buttons.map((x) => x.act)).toEqual(['catchUp'])
    expect(catchUpToy(cy.bus, stale)).toBe('hex')
    /* an offer from another tour at the same count is not about this stop either */
    expect(catchUpToy(cy.bus, { ...stale, key: 'tour0002:2' })).toBe('hex')
    /* and while the offer IS about the stop the bus is at, its line names that stop, and so does
       the press */
    const atFour = view(
      CY,
      left({ leaveAt: NOW - 9000, openAt: NOW - 1, freeAt: NOW + KNOBS.IDLE_MS }),
    )
    expect(lineWith(atFour, stale)?.text).toBe(
      "The bus went to Four in a row. You're in a game here, so you stayed.",
    )
    expect(catchUpToy(atFour.bus, stale)).toBe('fourrow')
    /* with no offer at all, the stop the bus is at */
    expect(catchUpToy(cy.bus, null)).toBe('hex')
  })
  it('an offer stands until the next stop, and gives way to a turn', () => {
    /* Bo stayed in his game at stop 1 and was offered; the turn then passed to him */
    const offer = { key: 'tour0001:1', toy: 'fourrow', why: 'seat' as const }
    const stayed = left({ leaveAt: NOW - 9000, openAt: NOW - 1, freeAt: NOW + KNOBS.IDLE_MS })
    expect(lineWith(view(CY, stayed), offer)?.text).toBe(
      "The bus went to Four in a row. You're in a game here, so you stayed.",
    )
    const bo = view(BO, stayed)
    expect(lineWith(bo, offer)?.text).toBe('Your turn to roll.')
    expect(lineWith(bo, offer)?.buttons.map((x) => x.label)).toEqual(['🎲 Roll'])
    /* about another stop, or already there: the phase line */
    expect(lineWith(view(CY, stayed), { ...offer, key: 'tour0001:2' })?.text).toBe(
      text(view(CY, stayed)),
    )
    expect(lineWith(view(CY, stayed, { myToy: 'fourrow' }), offer)?.text).toBe(
      text(view(CY, stayed, { myToy: 'fourrow' })),
    )
    /* past the stop's own phase the offer is done: the next roll, the next window, the end */
    const choosing = view(CY, {
      ...stayed,
      phase: 'choose',
      faces: ['hex', 'swarm', 'paint'],
      guideRolled: true,
    })
    expect(lineWith(choosing, offer)?.text).toBe('Bo rolled Hex, Swarm and Paint and is choosing…')
    const unlisted = view(CY, { ...stayed, phase: 'ready', toy: 'secret', due: NOW + 9000 })
    expect(lineWith(unlisted, offer)?.text).toBe(
      "Next stop: a toy that isn't in your Lab, so you'll sit this one out.",
    )
    const ended = view(CY, { ...stayed, phase: 'end' })
    expect(lineWith(ended, offer)?.text).toBe(text(ended))
  })
  it('offered, never moved', () => {
    const v = view(BO)
    expect(offerWords(v, 'fourrow', 'seat').text).toBe(
      "The bus went to Four in a row. You're in a game here, so you stayed.",
    )
    expect(offerWords(v, 'fourrow', 'match').text).toBe(
      "The bus went to Four in a row. You're watching a match here, so you stayed.",
    )
    expect(offerWords(v, 'fourrow', 'away').text).toBe(
      'The bus went to Four in a row while you were away.',
    )
    expect(offerWords(v, 'fourrow', 'late').text).toBe('The bus already left for Four in a row.')
    expect(offerWords(v, 'fourrow', 'late').buttons.map((b) => b.label)).toEqual(['Catch up'])
    expect(offerWords(v, 'secret', 'unopenable')).toEqual({
      text: "The bus went to Secret Garden, which isn't in your Lab.",
      buttons: [],
    })
    expect(offerWords(v, 'newer-toy', 'unopenable').text).toBe(
      "The bus went to a toy that isn't in your Lab.",
    )
  })
})

describe('at the stop (§1.2, 8–9)', () => {
  /* everybody landed at Four in a row; Bo rolls next */
  const at = (over: Partial<Bus> = {}) => ({
    stops: [stop('fourrow')],
    went: [0, 1, 2],
    guide: 1,
    leaveAt: NOW - 30_000,
    openAt: NOW + 5000,
    holdUntil: NOW + 5000 + KNOBS.HOLD_MAX_MS,
    freeAt: NOW + 5000 + KNOBS.IDLE_MS,
    ...over,
  })
  const onIt = { myToy: 'fourrow' }
  it('the stop, for everybody there; the next guide is told it is nearly their turn', () => {
    expect(heading(view(CY, at(), onIt))).toBe('🚌 Party tour · stop 1 of 5: Four in a row')
    expect(text(view(CY, at(), onIt))).toBe(
      'Stop 1 of 5: Four in a row. Sit down and play. Bo rolls next.',
    )
    expect(text(view(CY, at({ stops: [stop('lamps'), stop('swarm')] }), { myToy: 'swarm' }))).toBe(
      'Stop 2 of 5: Swarm. Have a look around.',
    )
    /* a game played by turns, with no table: what there is to do there is MatchChallenge's
       button, "🎲 Challenge a friend" (30 Nov 2026) */
    expect(
      text(view(CY, at({ stops: [stop('lamps'), stop('backgammon')] }), { myToy: 'backgammon' })),
    ).toBe('Stop 2 of 5: Backgammon. Challenge a friend to play it by turns.')
    expect(text(view(CY, at({ stops: [stop('hearts')] }), { myToy: 'hearts' }))).toBe(
      'Stop 1 of 5: Hearts. Challenge a friend to play it by turns.',
    )
    /* a race against ghosts (3 Dec 2026): each friend's best run there rides on everybody else's
       screen, so a finish is the thing to do */
    expect(
      text(view(CY, at({ stops: [stop('lamps'), stop('trials')] }), { myToy: 'trials' })),
    ).toBe(
      "Stop 2 of 5: Bike trials. Race each other's ghosts: your best run rides on everyone's screen.",
    )
    const bo = view(BO, at(), onIt)
    expect(text(bo)).toBe("Your turn to roll next, once everyone's had a moment at Four in a row.")
    expect(busLine(bo)?.text).toBe('🚌 Your turn to roll soon')
    const open = view(BO, at({ openAt: NOW - 1 }), onIt)
    expect(text(open)).toBe('Your turn to roll.')
    expect(labels(open)).toEqual(['🎲 Roll'])
    expect(PENDING.roll).toBe('Rolling…')
    expect(PENDING.ready).toBe('Going…')
  })
  it('no stop at a toy friends can play together says "Have a look around."', () => {
    const said: string[] = []
    for (const toy of SHARED_IN_CODE)
      for (const stars of [false, true]) {
        const t = text(view(CY, at({ stops: [stop(toy)] }), { myToy: toy, stars })) ?? ''
        if (!t.startsWith('Stop 1 of 5: ') || t.includes('Have a look around.')) said.push(t)
      }
    expect(said).toEqual([])
  })
  it('with stars: who is up next at the table, fewest games first', () => {
    const riders = [rider(ANN, { played: 2 }), rider(BO, { played: 1 }), rider(CY, { played: 0 })]
    expect(text(view(DEE, at({ riders }), { ...onIt, stars: true }))).toBe(
      'Stop 1 of 5: Four in a row. Win a game here for a star. Up next at the table: Cy and Bo.',
    )
    expect(text(view(CY, at({ riders }), { ...onIt, stars: true }))).toBe(
      "Stop 1 of 5: Four in a row. Win a game here for a star. You're up next with Bo: take a seat below.",
    )
  })
  it('the hold: the guide may roll anyway, the players are told to take their time', () => {
    const hold = at({ openAt: NOW - 1, holdUntil: NOW - 1 + KNOBS.HOLD_MAX_MS, busy: [2, 0] })
    const bo = view(BO, hold, onIt)
    expect(text(bo)).toBe(
      'Ann and Cy are still playing Four in a row. The bus waits for their game, up to 5 more minutes.',
    )
    expect(labels(bo)).toEqual(['🎲 Roll anyway'])
    expect(text(view(DEE, hold, onIt))).toBe(
      'The bus waits while Ann and Cy finish their game. Bo rolls next.',
    )
    const ann = view(ANN, hold, onIt)
    expect(text(ann)).toBe('The bus is waiting for your game. Take your time.')
    expect(busLine(ann)?.text).toBe('🚌 The bus waits for your game')
    expect(text(view(BO, { ...hold, holdUntil: NOW + 30_000 }, onIt))).toContain(
      'up to 1 more minute.',
    )
  })
  it('an idle guide: any rider here may roll for them', () => {
    const v = view(CY, at({ openAt: NOW - 50_000, freeAt: NOW - 1 }), onIt)
    expect(labels(v)).toEqual(['🎲 Roll for Bo'])
    expect(labels(view(DEE, at({ openAt: NOW - 50_000, freeAt: NOW - 1 }), onIt))).toEqual([])
  })
  it('the first window skipped: the turn has passed before any stop, and every line says whose', () => {
    const passed = { guide: 1 }
    expect(text(view(BO, passed))).toBe('Your turn to roll.')
    expect(labels(view(BO, passed))).toEqual(['🎲 Roll'])
    /* Ann started it, and is told whose turn it is now rather than that she rolls first */
    expect(text(view(ANN, passed))).toBe("The party tour hasn't made a stop yet. Bo rolls next.")
    expect(text(view(DEE, passed))).toBe("The party tour hasn't made a stop yet. Bo rolls next.")
  })
  it('the turn passing, and nobody taking the bus', () => {
    const v = view(DEE, at({ guide: 2 }))
    expect(saidOf(busFor(DEE, at()), v)).toBe("Bo isn't here, so it's Cy's turn to roll.")
    expect(guideGoneWords(v, BO, CY)).toBe("Bo isn't here, so it's Cy's turn to roll.")
    const prev = busFor(DEE, { phase: 'ready', toy: 'lamps', stops: [stop('fourrow')] })
    expect(saidOf(prev, view(DEE, at({ guide: 2 })))).toBe(
      "Nobody took the bus to Lamps, so it's Cy's turn.",
    )
    expect(skippedWords(v, 'lamps', CY)).toBe("Nobody took the bus to Lamps, so it's Cy's turn.")
  })
})

describe('a game ends (§1.2, 10)', () => {
  const v = view(DEE)
  it('says who won, once, and what a star it was', () => {
    expect(gameWords(v, 'fourrow', 'win', [ANN], true)).toBe('⭐ Ann won Four in a row!')
    expect(gameWords(view(ANN), 'fourrow', 'win', [ANN], true)).toBe('⭐ You won Four in a row!')
    expect(gameWords(v, 'fourrow', 'win', [ANN, CY], true)).toBe(
      '⭐ Ann and Cy beat the computer at Four in a row: a star each!',
    )
    expect(gameWords(view(ANN), 'fourrow', 'win', [CY, ANN], true)).toBe(
      '⭐ You and Cy beat the computer at Four in a row: a star each!',
    )
    expect(gameWords(v, 'fourrow', 'draw', [], true)).toBe('Four in a row was a draw: no star.')
    expect(gameWords(v, 'fourrow', 'cpu', [], true)).toBe(
      'The computer won Four in a row: no star.',
    )
    expect(NO_STAR_NOT_ON_BUS).toBe("No star for that game: the winner isn't on the bus.")
    expect(capReachedWords(view(DEE, { guide: 1 }), 'fourrow')).toBe(
      "That's all the stars at Four in a row. Bo rolls next.",
    )
    expect(JUST_FOR_FUN).toBe("That game was after this stop's stars, so it was just for fun.")
    expect(starLineWords(v, ANN, 'fourrow')).toBe('🚌 Ann won Four in a row: ⭐ +1 on the tour')
  })
})

describe('the end (§1.2, 12–13)', () => {
  const five = ['fourrow', 'swarm', 'lamps', 'chess', 'hex'].map((t) => stop(t))
  const last = { stops: five, guide: 1, openAt: NOW - 1, holdUntil: NOW + KNOBS.HOLD_MAX_MS }
  it('the last stop: the next guide opens the finale, and it waits for a game too', () => {
    const bo = view(BO, last, { myToy: 'hex' })
    expect(text(bo)).toBe('That was the last stop.')
    expect(labels(bo)).toEqual(['🏁 Finale'])
    /* busy in the order the sits reached the host; said in turn order (found on the dev call) */
    const held = view(BO, { ...last, busy: [2, 0] }, { myToy: 'hex' })
    expect(text(held)).toBe(
      'Ann and Cy are still playing Hex. The finale waits for their game, up to 5 more minutes.',
    )
    expect(labels(held)).toEqual(['🏁 Finale anyway'])
    expect(text(view(CY, last, { myToy: 'hex' }))).toBe('Bo opens the finale.')
    expect(labels(view(CY, last, { myToy: 'hex' }))).toEqual([])
    expect(labels(view(CY, { ...last, freeAt: NOW - 1 }, { myToy: 'hex' }))).toEqual(['🏁 Finale'])
  })
  it('the last stop during its dwell: no Finale yet, because the host would refuse it', () => {
    /* found on the dev call: the guide pressed 🏁 Finale the moment they landed and nothing
       happened — the host refuses `fin` until the dwell is over, as it does a roll */
    const dwell = view(BO, { ...last, openAt: NOW + 1000 }, { myToy: 'hex' })
    expect(text(dwell)).toBe(
      "That was the last stop. You open the finale once everyone's had a moment at Hex.",
    )
    expect(labels(dwell)).toEqual([])
    expect(text(view(CY, { ...last, openAt: NOW + 1000 }, { myToy: 'hex' }))).toBe(
      'Bo opens the finale.',
    )
  })
  it('the finale: one winner, a tie, and no stars at all — never nothing', () => {
    const won = [
      rider(ANN, { stars: 1 }),
      rider(BO, { stars: 3 }),
      rider(CY, { stars: 1 }),
      rider(DEE, { stars: 0 }),
    ]
    const end = { phase: 'end' as const, stops: five, riders: won }
    expect(heading(view(DEE, end))).toBe('🏁 Party tour over')
    expect(finaleWords(view(DEE, end, { stars: true }))).toBe(
      '🏆 Bo wins the party tour with 3 ⭐!',
    )
    expect(finaleWords(view(BO, end, { stars: true }))).toBe('🏆 You win the party tour with 3 ⭐!')
    expect(podiumWords(view(DEE, end, { stars: true }))).toEqual([
      '🥇 Bo: 3 stars',
      '🥈 Ann and Cy: 1 star each',
      'Also riding: Dee',
    ])
    const tie = [rider(ANN, { stars: 2 }), rider(BO, { stars: 2 }), rider(CY)]
    expect(finaleWords(view(DEE, { ...end, riders: tie }, { stars: true }))).toBe(
      '🏆 Ann and Bo share the win with 2 ⭐ each!',
    )
    const none = [rider(ANN), rider(BO, { stars: null }), rider(CY)]
    expect(finaleWords(view(DEE, { ...end, riders: none }, { stars: true }))).toBe(
      'No stars this time: every stop was just for fun. Thanks for the tour!',
    )
    expect(finaleWords(view(DEE, end))).toBe(
      'That was the tour: Four in a row, Swarm, Lamps, Chess and Hex.',
    )
    expect(finaleWords(view(DEE, { ...end, stops: [] }))).toBe(
      'The tour ended before its first stop.',
    )
    expect(labels(view(DEE, end))).toEqual(['🚌 Another tour', 'Close'])
  })
  it('the stops, with winners where this browser knows them', () => {
    const stops = [
      stop('fourrow', { games: [[3, 0, 1]], won: [0] }),
      stop('swarm'),
      stop('lamps', { games: [[5, 0, 2]], won: [0, 2] }),
      stop('chess', { games: [[8, 1, 2]] }),
    ]
    expect(stopLogWords(view(DEE, { stops }))).toBe(
      'Four in a row: Ann ⭐ · Swarm · Lamps: Ann and Cy ⭐ · Chess: no star',
    )
  })
})

describe('leaving and pausing', () => {
  it('says what happened, and what you can still do', () => {
    expect(HOPPED_OFF).toBe(
      "You've hopped off the party tour. Press Take me there at any stop to hop back on.",
    )
    expect(ALL_OFF).toBe('Everyone got off the bus, so the tour is over.')
    const off = busFor(DEE, { riders: [rider(ANN, { on: false })], phase: 'end' })
    expect(saidOf(busFor(DEE), view(DEE, { riders: off.riders, phase: 'end' }))).toBe(ALL_OFF)
    expect(GATE_SHUT).toBe(
      'Toys are private in this call now, so the party tour is hidden. Your place on the bus is kept.',
    )
    expect(SHARING_OFF).toBe(
      'You stopped sharing, so the party tour is hidden. Your place on the bus is kept.',
    )
    /* nobody on the bus here: Dee alone on the Lab, as tick has it whenever quietSince runs */
    const alone = { present: new Set([DEE]) }
    const quiet = { quietSince: NOW - 5000 }
    expect(text(view(DEE, quiet, alone))).toBe('The bus is waiting for Ann.')
    const gone = view(DEE, { quietSince: NOW - KNOBS.ABANDON_MS }, alone)
    expect(text(gone)).toBe('Nobody on the bus is here right now.')
    expect(labels(gone)).toEqual(['🚌 Start a party tour'])
    expect(busLine(gone)).toBeNull()
  })
  it('a tour nobody is driving says so, with Start, in every phase (bus.ts’s liveness bound)', () => {
    expect(STALLED).toBe('The bus has stalled: nobody is driving it.')
    /* given up while nobody was here, and Ann back on a page that holds nothing: she is here, so
       "Nobody on the bus is here" would be untrue */
    const back = view(DEE, { quietSince: NOW - KNOBS.ABANDON_MS })
    expect(text(back)).toBe(STALLED)
    expect(labels(back)).toEqual(['🚌 Start a party tour'])
    /* no state that moved it on, heard here for STALL_MS, Ann here — whatever its own deadline
       says: ten minutes off between stops, a few seconds off in a roll or a window, or long gone */
    const phases: [string, Partial<Bus>][] = [
      ['between stops', { stops: [stop('lamps')], due: NOW + KNOBS.TOUR_IDLE_MS }],
      ['a roll', { phase: 'choose', faces: ['fourrow', 'hex', 'chess'], due: NOW + 4000 }],
      ['a window', { phase: 'ready', toy: 'fourrow', ready: [0], due: NOW + 4000 }],
      ['a window long out', { phase: 'ready', toy: 'fourrow', ready: [0], due: NOW - 60_000 }],
    ]
    const quiet = (over: Partial<Bus>, ms: number) =>
      view(DEE, { readyAt: (over.due ?? NOW) - KNOBS.READY_MS, ...over, stateAt: NOW - ms })
    for (const [what, over] of phases) {
      const dead = quiet(over, KNOBS.STALL_MS)
      expect([what, text(dead)]).toEqual([what, STALLED])
      expect([what, labels(dead)]).toEqual([what, ['🚌 Start a party tour']])
      expect([what, busLine(dead)]).toEqual([what, null])
      /* a moment before, the tour as it was: no Start, and not the stalled line */
      const nearly = quiet(over, KNOBS.STALL_MS - 1)
      expect([what, text(nearly) === STALLED]).toEqual([what, false])
      expect([what, labels(nearly)?.includes('🚌 Start a party tour')]).toEqual([what, false])
    }
    /* a window long out with a state heard a second ago is the bus as somebody drives it: not by due */
    expect(text(quiet(phases[3][1], 1000))).toBe(
      'Next stop: Four in a row. The bus is about to leave… Press Take me there to come along.',
    )
    /* nobody on the bus here either: the plainer sentence, which is true */
    expect(
      text(view(DEE, quiet(phases[0][1], KNOBS.STALL_MS).bus, { present: new Set([DEE]) })),
    ).toBe('Nobody on the bus is here right now.')
  })
})

describe('the scoreboard', () => {
  it('a name, stars, the die, and whether they are still with us', () => {
    const riders = [
      rider(ANN, { stars: 2 }),
      rider(BO, { stars: 1, on: false }),
      rider(CY),
      rider('gone'),
    ]
    const v = view(DEE, { riders, guide: 2 }, { stars: true, roster: new Set([ANN, BO, DEE]) })
    expect(riderWords(v, 0)).toMatchObject({ name: 'Ann', stars: '⭐2', starsSr: '2 stars' })
    expect(riderWords(v, 0).lead).toBe(true)
    expect(riderWords(v, 1)).toMatchObject({
      stars: '⭐1',
      starsSr: '1 star',
      note: '(off the bus)',
    })
    expect(riderWords(v, 2)).toMatchObject({
      rolls: '🎲',
      rollsSr: ', rolls next',
      note: '(left the call)',
    })
    expect(riderWords(v, 3).name).toBe('a friend who left')
    /* nobody crowned at nought */
    const zero = view(DEE, {}, { stars: true })
    expect([0, 1, 2].map((i) => riderWords(zero, i).lead)).toEqual([false, false, false])
  })
})

describe('every phase, every role, has words', () => {
  it('nothing on screen is ever an empty line', () => {
    const roles: [string, Partial<View>][] = [
      [ANN, {}],
      [BO, {}],
      [CY, { myToy: 'fourrow' }],
      [DEE, {}],
      [DEE, { seated: true }],
      [BO, { consent: { tour: 'tour0001', n: 2, toy: 'fourrow', leaves: null } }],
      [BO, { consent: { tour: 'tour0001', n: 1, toy: 'fourrow', leaves: null }, hopAt: NOW + 900 }],
    ]
    const phases: Partial<Bus>[] = [
      {},
      { phase: 'choose', faces: ['fourrow', 'swarm', 'paint'] },
      { phase: 'ready', toy: 'fourrow', ready: [0], readyAt: NOW, due: NOW + 15_000 },
      { phase: 'ready', toy: 'secret', ready: [], readyAt: NOW, due: NOW + 15_000 },
      { phase: 'ready', toy: 'fourrow', ready: [], no: [1, 2], readyAt: NOW, due: NOW + 15_000 },
      { stops: [stop('fourrow')], went: [0, 1, 2], leaveAt: NOW + 500, openAt: NOW + 30_000 },
      { stops: [stop('fourrow')], went: [0, 1, 2], leaveAt: NOW - 9000, openAt: NOW + 9000 },
      { stops: [stop('fourrow')], guide: 1, openAt: NOW - 1, freeAt: NOW + 9 },
      { stops: [stop('fourrow')], guide: 1, openAt: NOW - 1, freeAt: NOW - 1 },
      {
        stops: [stop('fourrow')],
        guide: 1,
        openAt: NOW - 1,
        busy: [0],
        holdUntil: NOW + 99_000,
      },
      { stops: ['a', 'b', 'c', 'd', 'fourrow'].map((t) => stop(t)), guide: 1, openAt: NOW - 1 },
      { phase: 'end', stops: [stop('fourrow')] },
      { phase: 'end' },
      { quietSince: NOW - 1 },
      { quietSince: NOW - KNOBS.ABANDON_MS },
      /* stalled: nothing heard of it for STALL_MS (bus.ts's liveness bound) */
      {
        phase: 'ready',
        toy: 'fourrow',
        ready: [],
        readyAt: NOW - 60_000,
        due: NOW - 30_000,
        stateAt: NOW - KNOBS.STALL_MS,
      },
      { stops: [stop('fourrow')], stateAt: NOW - KNOBS.STALL_MS },
    ]
    let seen = 0
    for (const p of phases)
      for (const [me, over] of roles)
        for (const stars of [false, true]) {
          const v = view(me, p, { ...over, stars })
          const line = phaseLine(v)!
          expect([me, p, line.text.trim().length > 0]).toEqual([me, p, true])
          for (const b of line.buttons) expect(b.label.trim()).not.toBe('')
          expect(heading(v)).not.toBe('')
          const above = busLine(v)
          if (above) expect(above.text.startsWith('🚌')).toBe(true)
          seen++
        }
    expect(seen).toBe(phases.length * roles.length * 2)
    /* and no tour is no line at all: the strip's own Start is the whole of it */
    expect(phaseLine(view(DEE, { tour: '' }))).toBeNull()
  })
})

describe('a count that has run out with no departure heard', () => {
  /*
   * A host gone silent mid-window stays on the Lab until the party's sweep, so for 10–15 s nothing
   * arrives: the window's time is up on every screen and the bus has not left. Swept through the
   * whole window and past it, for every viewer the window has, the line never says the bus leaves
   * in a time that has already passed — and once it is out, it says one thing and holds it, so a
   * screen reader reading it hears it once, not a new sentence every second.
   */
  const yes = { tour: 'tour0001', n: 2, toy: 'fourrow', leaves: null }
  const viewers: [string, string, Partial<View>, Partial<Bus>][] = [
    ['the guide, going', ANN, { consent: yes }, {}],
    ['a rider asked', BO, {}, {}],
    ['a non-rider invited', DEE, {}, {}],
    ['a rider going, with the host gone quiet', BO, { consent: yes }, { ready: [0, 1] }],
  ]
  it('never "0 s", and one sentence from the moment it is out until the bus moves', () => {
    for (const [who, me, v, over] of viewers) {
      const due = NOW + 3000
      const at = (now: number) =>
        view(
          me,
          {
            phase: 'ready',
            toy: 'fourrow',
            ready: [0],
            readyAt: due - KNOBS.READY_MS,
            due,
            stops: [stop('lamps')],
            ...over,
          },
          { ...v, now },
        )
      const out = new Set<string>()
      const above = new Set<string>()
      for (let now = due - 2750; now <= due + 15_000; now += 250) {
        const line = phaseLine(at(now))!.text
        const top = busLine(at(now))!.text
        const left = Math.ceil((due - now) / 1000)
        if (now < due) {
          /* the count, as it was: a whole second, and never less than one */
          expect([who, now - due, line]).toEqual([
            who,
            now - due,
            expect.stringContaining(`The bus leaves in ${left} s.`),
          ])
          expect([who, now - due, top]).toEqual([
            who,
            now - due,
            expect.stringContaining(` ${left} s`),
          ])
        } else {
          expect([who, now - due, line]).toEqual([
            who,
            now - due,
            expect.stringContaining(ABOUT_TO_LEAVE),
          ])
          out.add(line)
          above.add(top)
        }
        expect([who, now - due, line]).toEqual([
          who,
          now - due,
          expect.not.stringMatching(/\b0 s\b/),
        ])
        expect([who, now - due, top]).toEqual([
          who,
          now - due,
          expect.not.stringMatching(/\b0 s\b/),
        ])
      }
      expect([who, [...out]]).toEqual([who, [expect.any(String)]])
      expect([who, [...above]]).toEqual([who, [expect.stringMatching(/^🚌 .*about to leave…$/)]])
    }
  })
  it('in the words of the plan, a sentence each', () => {
    expect(ABOUT_TO_LEAVE).toBe('The bus is about to leave…')
    const late = (me: string, v: Partial<View> = {}, over: Partial<Bus> = {}) =>
      view(
        me,
        {
          phase: 'ready',
          toy: 'fourrow',
          ready: [0],
          readyAt: NOW - 20_000,
          due: NOW - 5000,
          stops: [stop('lamps')],
          ...over,
        },
        v,
      )
    expect(text(late(ANN, { consent: yes }))).toBe(
      "You're going to Four in a row. 1 going so far. The bus is about to leave…",
    )
    expect(text(late(BO))).toBe('Next stop: Four in a row. Going? The bus is about to leave…')
    expect(text(late(DEE))).toBe(
      'Next stop: Four in a row. The bus is about to leave… Press Take me there to come along.',
    )
    expect(busLine(late(DEE))?.text).toBe('🚌 Four in a row: about to leave…')
    expect(busLine(late(BO, { consent: yes }))?.text).toBe(
      "🚌 You're going to Four in a row: about to leave…",
    )
  })
})

describe('"about to leave", said to a screen reader once (Evan, 27 Nov 2026)', () => {
  /*
   * "Yes, screen readers announce 'About to leave…' once." The window swept at 250 ms well past its
   * end, each moment asked twice (a render that changes nothing), with what the hook keeps handed
   * back each time: the sentences the status region would be given are what is counted.
   *
   * ⚠️ NOT AT THE ZERO ITSELF. Every viewer but the host reaches the zero before the departure does:
   * the state saying the bus left can wait a STATE_GAP_MS in the host's Outbox and then crosses the
   * wire (bus.test.ts's property runs it at up to 150 ms a link). Said at the zero it would be heard
   * at nearly every stop, about a bus that is leaving — so it waits until no departure from a host
   * still sending could be on its way.
   */
  const due = NOW + 3000
  const yes = { tour: 'tour0001', n: 2, toy: 'fourrow', leaves: null }
  const at =
    (me: string, v: Partial<View> = {}, over: Partial<Bus> = {}) =>
    (now: number) =>
      view(
        me,
        {
          phase: 'ready',
          toy: 'fourrow',
          ready: [0],
          readyAt: due - KNOBS.READY_MS,
          due,
          stops: [stop('lamps')],
          ...over,
        },
        { ...v, now },
      )
  /** every sentence said and when, relative to the zero, from just before the window ends to `to` */
  const sweep = (views: (now: number) => View, to = due + 15_000) => {
    let told: string | null = null
    const said: [number, string][] = []
    for (let now = due - 2750; now <= to; now += 250)
      for (let again = 0; again < 2; again++) {
        const r = leavingSaid(told, views(now))
        told = r.told
        if (r.text) said.push([now - due, r.text])
      }
    return said
  }
  const LATEST_DEPARTURE = KNOBS.STATE_GAP_MS + 150
  it('once, to everybody whose line says it, once no departure could still be arriving', () => {
    const viewers: [string, (now: number) => View][] = [
      ['the guide, going', at(ANN, { consent: yes })],
      ['a rider asked', at(BO)],
      ['a non-rider invited', at(DEE)],
      ['a rider going, with the host gone quiet', at(BO, { consent: yes }, { ready: [0, 1] })],
    ]
    for (const [who, views] of viewers) {
      const said = sweep(views)
      expect([who, said.map(([, t]) => t)]).toEqual([who, [ABOUT_TO_LEAVE]])
      /* after a departure held its whole gap and sent over the slowest wire, and soon after that */
      expect([who, said[0][0] > LATEST_DEPARTURE]).toEqual([who, true])
      expect([who, said[0][0] <= 2 * KNOBS.STATE_GAP_MS + 250]).toEqual([who, true])
      /* and the line said the same words when it was: the status never says what the screen does not */
      expect([who, text(views(due + said[0][0]))]).toEqual([
        who,
        expect.stringContaining(said[0][1]),
      ])
    }
  })
  it('never to a viewer whose line does not say it', () => {
    const full = Array.from({ length: KNOBS.MAX_RIDERS }, (_, i) => rider(`r${i}`))
    for (const [who, views] of [
      ['staying here this stop', at(BO, {}, { no: [1] })],
      ['already there', at(DEE, { myToy: 'fourrow' })],
      ['a toy not in your Lab', at(DEE, {}, { toy: 'secret' })],
      ['the bus full', at(DEE, {}, { riders: full })],
    ] as const)
      expect([who, sweep(views)]).toEqual([who, []])
  })
  it('not at all for a window that leaves before its zero, or whose departure arrives in time', () => {
    const left = (when: number) => (now: number) =>
      now < due + when
        ? at(DEE)(now)
        : view(DEE, { phase: 'pick', stops: [stop('lamps'), stop('fourrow')], went: [0] }, { now })
    /* Go now, or everybody answered: gone a second before the zero */
    expect(sweep(left(-1000))).toEqual([])
    /* the departure held its whole gap in the host's Outbox, then the slowest wire */
    expect(sweep(left(LATEST_DEPARTURE))).toEqual([])
  })
  it('a state of the same window heard after the zero does not say it again', () => {
    /* a re-sent state has nought left: `due` and `readyAt` move to when it arrived, the window does not */
    const resent = (now: number) =>
      now < due + 4000
        ? at(DEE)(now)
        : at(DEE, {}, { due: due + 4000, readyAt: due + 4000 - KNOBS.READY_MS, seq: 10 })(now)
    expect(sweep(resent).map(([, t]) => t)).toEqual([ABOUT_TO_LEAVE])
  })
  it('a window of its own each time: the same toy rolled again at the same departure, after a skip', () => {
    /* the skip, the roll and the pick are separate states — the guide's two requests are a second
       apart at the least (ASK_GAP_MS) — so a screen sees the phase leave ready between the two */
    const second = due + 30_000
    /* each a state heard as it began, as the decider's beat would have it (bus.ts's stalled) */
    const views = (now: number) =>
      now < due + 6000
        ? at(DEE)(now)
        : now < second - KNOBS.READY_MS
          ? view(
              DEE,
              {
                phase: 'choose',
                faces: ['fourrow', 'hex', 'chess'],
                stops: [stop('lamps')],
                stateAt: due + 6000,
              },
              { now },
            )
          : at(
              DEE,
              {},
              { due: second, readyAt: second - KNOBS.READY_MS, stateAt: second - KNOBS.READY_MS },
            )(now)
    const said = sweep(views, second + 8000)
    expect(said.map(([, t]) => t)).toEqual([ABOUT_TO_LEAVE, ABOUT_TO_LEAVE])
    expect(said[1][0]).toBeGreaterThan(second - due)
  })
})

/* ── step 6: the line above the toy, and Come too (and the five defects the design pass found) ── */

describe('step 6: every yes, every Catch up and the line above the toy, across the tour', () => {
  const EVE = 'u5'
  const sixteen = [
    rider(ANN),
    rider(BO),
    rider(CY),
    ...Array.from({ length: 13 }, (_, i) => rider(`z${i}`)),
  ]
  /* everybody here has sent the window its three answers (bus.ts's READY_SENDS): the host takes no
     more for that departure, Come too included — the same key (decide) */
  const spent = Object.fromEntries(
    [ANN, BO, CY, DEE].map((id) => [`${id}:2:fourrow`, KNOBS.READY_SENDS]),
  )
  const landingAt = (over: Partial<Bus> = {}): Partial<Bus> => ({
    stops: [stop('lamps'), stop('fourrow')],
    went: [0, 1, 2],
    guide: 1,
    leaveAt: NOW + 1000,
    openAt: NOW + 1000 + 3 * hopMs(4, 'fourrow') + KNOBS.DWELL_MS,
    freeAt: NOW + 60_000,
    ...over,
  })
  const phases: [string, Partial<Bus>][] = [
    ['started', {}],
    ['choosing', { phase: 'choose', faces: ['fourrow', 'swarm', 'paint'] }],
    [
      'window',
      {
        phase: 'ready',
        toy: 'fourrow',
        ready: [0],
        readyAt: NOW - 3000,
        due: NOW + 12_000,
        stops: [stop('lamps')],
      },
    ],
    [
      'window, out',
      {
        phase: 'ready',
        toy: 'fourrow',
        ready: [0],
        readyAt: NOW - 20_000,
        due: NOW - 500,
        stops: [stop('lamps')],
      },
    ],
    [
      'window, Bo and Cy said no',
      {
        phase: 'ready',
        toy: 'fourrow',
        ready: [0],
        no: [1, 2],
        readyAt: NOW - 3000,
        due: NOW + 12_000,
        stops: [stop('lamps')],
      },
    ],
    [
      'window, not in the Lab',
      {
        phase: 'ready',
        toy: 'secret',
        ready: [0],
        readyAt: NOW - 3000,
        due: NOW + 12_000,
        stops: [stop('lamps')],
      },
    ],
    [
      'window, a full bus',
      {
        phase: 'ready',
        toy: 'fourrow',
        ready: [0],
        readyAt: NOW - 3000,
        due: NOW + 12_000,
        stops: [stop('lamps')],
        riders: sixteen,
      },
    ],
    ['the count', landingAt()],
    ['the count, three answers spent', landingAt({ presses: spent })],
    ['landing', landingAt({ leaveAt: NOW - 300 })],
    ['landing, three answers spent', landingAt({ leaveAt: NOW - 300, presses: spent })],
    ['landing, a full bus', landingAt({ leaveAt: NOW - 300, riders: sixteen })],
    ['landed', landingAt({ leaveAt: NOW - 9000, openAt: NOW + 9000 })],
    ['the turn', landingAt({ leaveAt: NOW - 30_000, openAt: NOW - 1 })],
    [
      'anybody may roll',
      landingAt({ leaveAt: NOW - 90_000, openAt: NOW - 60_000, freeAt: NOW - 1 }),
    ],
    [
      'held',
      landingAt({ leaveAt: NOW - 30_000, openAt: NOW - 1, busy: [0, 1], holdUntil: NOW + 99_000 }),
    ],
    [
      'last stop, dwell',
      landingAt({ stops: ['a', 'b', 'c', 'lamps', 'fourrow'].map((t) => stop(t)) }),
    ],
    [
      'last stop',
      landingAt({
        stops: ['a', 'b', 'c', 'lamps', 'fourrow'].map((t) => stop(t)),
        leaveAt: NOW - 30_000,
        openAt: NOW - 1,
      }),
    ],
    [
      'last stop, held',
      landingAt({
        stops: ['a', 'b', 'c', 'lamps', 'fourrow'].map((t) => stop(t)),
        leaveAt: NOW - 30_000,
        openAt: NOW - 1,
        busy: [1],
        holdUntil: NOW + 99_000,
      }),
    ],
    ['stalled', landingAt({ stateAt: NOW - KNOBS.STALL_MS })],
    ['over', { phase: 'end', stops: [stop('fourrow')] }],
  ]
  const windowYes = { tour: 'tour0001', n: 2, toy: 'fourrow', leaves: null }
  const roles: [string, Partial<View>][] = [
    ['Ann', {}],
    ['Bo', {}],
    ['Cy, at the stop', { myToy: 'fourrow' }],
    ['Dee', {}],
    ['Dee, seated', { seated: true }],
    ['Dee, in a match', { inMatch: true }],
    ['Bo, seated', { seated: true }],
    ['Bo, in a match', { inMatch: true }],
    ['Bo, going', { consent: windowYes }],
    ['Bo, counting', { consent: windowYes, hopAt: NOW + 900 }],
    ['Dee, coming too', { consent: { ...windowYes, come: true }, hopAt: NOW + 2000 }],
  ]
  const ids: Record<string, string> = { Ann: ANN, Bo: BO, Cy: CY, Dee: DEE }
  const offers = (b: Bus) => {
    const n = b.stops.length
    const toy = b.stops[n - 1]?.toy ?? 'fourrow'
    return [
      null,
      ...(['seat', 'match', 'away', 'late', 'unopenable'] as const).map((why) => ({
        key: `${b.tour}:${n}`,
        toy,
        why,
      })),
      /* an offer from the stop before, which nothing clears when the bus moves on */
      { key: `${b.tour}:1`, toy: 'lamps', why: 'seat' as const },
    ]
  }
  /** every line anybody can be shown, with the view and offer it was drawn from */
  const all = () => {
    const out: {
      at: string
      v: View
      offer: ReturnType<typeof offers>[number]
      where: string
      line: ReturnType<typeof phaseLine>
    }[] = []
    for (const [phase, p] of phases)
      for (const [role, over] of roles) {
        const v = view(ids[role.split(',')[0]], p, over)
        for (const offer of offers(v.bus)) {
          const at = `${phase} / ${role} / ${offer ? `${offer.why}@${offer.key}` : 'no offer'}`
          out.push({ at, v, offer, where: 'panel', line: lineWith(v, offer) })
          out.push({ at, v, offer, where: 'above the toy', line: busLine(v, offer) })
        }
        out.push({ at: `${phase} / ${role}`, v, offer: null, where: 'phase', line: phaseLine(v) })
      }
    return out
  }

  it('Catch up names the toy it goes to, in the panel and in an offer (defect e)', () => {
    let seen = 0
    for (const { at, v, offer, where, line } of all())
      for (const b of line?.buttons ?? []) {
        if (b.act !== 'catchUp') continue
        seen++
        /* it goes where the bus is (catchUpToy), and the words above it name that toy */
        expect([at, where, b.toy]).toEqual([at, where, catchUpToy(v.bus, offer)])
        expect([at, where, line!.text.includes(v.toy(b.toy!) ?? '∅')]).toEqual([at, where, true])
      }
    expect(seen).toBeGreaterThan(20)
    for (const why of ['seat', 'match', 'away', 'late'] as const)
      expect(offerWords(view(BO), 'hex', why).buttons).toEqual([
        { act: 'catchUp', label: 'Catch up', toy: 'hex' },
      ])
    /* the fixture the defect was: an offer held from stop 1 while stop 2 lands — the line drawn is
       the phase line's, and its Catch up goes to stop 2 */
    const cy = view(
      CY,
      landingAt({ stops: [stop('fourrow'), stop('hex')], leaveAt: NOW - 9000, openAt: NOW + 9000 }),
    )
    const stale = { key: 'tour0001:1', toy: 'fourrow', why: 'seat' as const }
    expect(lineWith(cy, stale)?.buttons).toEqual([
      { act: 'catchUp', label: 'Catch up', toy: 'hex' },
    ])
    expect(busLine(cy, stale)).toEqual({
      text: '🚌 The bus left for Hex',
      buttons: [{ act: 'catchUp', label: 'Catch up', toy: 'hex' }],
    })
  })

  it('a yes leaves what its label says and nothing else (defect b)', () => {
    let seen = 0
    const said = new Set<string>()
    for (const { at, v, where, line } of all())
      for (const b of line?.buttons ?? []) {
        if (b.act !== 'take' && b.act !== 'come') continue
        seen++
        said.add(`${b.act}:${b.leaves ?? '-'}`)
        expect([at, where, b.label, b.leaves === 'seat']).toEqual([
          at,
          where,
          b.label,
          /Leave my game/.test(b.label),
        ])
        expect([at, where, b.label, b.leaves === 'match']).toEqual([
          at,
          where,
          b.label,
          /Leave this match/.test(b.label),
        ])
        expect([at, where, b.label, b.leaves === undefined]).toEqual([
          at,
          where,
          b.label,
          !/^(🚌 )?Leave /.test(b.label),
        ])
        /* and pressed — by somebody who has sat down at the toy on screen since it was drawn — it
           asks for what it said and leaves only that (answerOf, useBus's press) */
        const a = answerOf(v.bus, b, 'swarm', 'swarm')!
        expect([at, where, b.label, a.press]).toEqual([
          at,
          where,
          b.label,
          { t: 'ready', on: true, n: b.n, toy: b.toy },
        ])
        expect([at, where, b.label, a.leaves]).toEqual([
          at,
          where,
          b.label,
          /Leave my game/.test(b.label)
            ? { seat: 'swarm' }
            : /Leave this match/.test(b.label)
              ? { match: true }
              : null,
        ])
        expect([at, where, a.declined]).toEqual([at, where, null])
      }
    expect(seen).toBeGreaterThan(50)
    /* every shape was asked: plain, a game and a match, for Take me there and for Come too */
    expect([...said].sort()).toEqual([
      'come:-',
      'come:match',
      'come:seat',
      'take:-',
      'take:match',
      'take:seat',
    ])
  })

  it('nobody new boards a full bus from any button (defect a)', () => {
    /* the world's answer, from the host's own rule: would it take this yes? */
    const ctx = {
      now: NOW,
      present: new Set([ANN, BO, CY, DEE]),
      roster: new Set([ANN, BO, CY, DEE]),
      meLive: true,
      subOf: () => null,
      people: 4,
      k: KNOBS,
    }
    const takes = (v: View, b: BusButton) => {
      const host = { ...v.bus, me: BO, from: BO }
      const s = decide(host, ctx, v.bus.me, {
        v: 1,
        t: 'ready',
        tour: host.tour,
        n: b.n!,
        toy: b.toy!,
        on: true,
      })
      const j = s.bus.riders.findIndex((r) => r.id === v.bus.me)
      return (
        j >= 0 &&
        s.bus.riders[j].on &&
        (s.bus.phase === 'ready' ? s.bus.ready : s.bus.went).includes(j)
      )
    }
    let seen = 0
    for (const { at, v, where, line } of all())
      for (const b of line?.buttons ?? []) {
        if (b.act !== 'take' && b.act !== 'come') continue
        seen++
        expect([at, where, b.act, takes(v, b)]).toEqual([at, where, b.act, true])
      }
    expect(seen).toBeGreaterThan(50)
    /* and the full bus is a real refusal, not a fixture the check cannot see */
    const full = view(DEE, phases.find(([p]) => p === 'window, a full bus')![1])
    expect(takes(full, { act: 'take', label: '', n: 2, toy: 'fourrow' })).toBe(false)
    const fullLanding = view(DEE, phases.find(([p]) => p === 'landing, a full bus')![1])
    expect(takes(fullLanding, { act: 'come', label: '', n: 2, toy: 'fourrow' })).toBe(false)
    expect(text(fullLanding)).toBe(
      'The bus is leaving for Four in a row with 3 riders. The bus is full.',
    )
    expect(busLine(fullLanding)).toBeNull()
    /* and three answers spent is a real refusal too: no Come too, and the words say you stay */
    const spentLanding = view(DEE, phases.find(([p]) => p === 'landing, three answers spent')![1])
    expect(takes(spentLanding, { act: 'come', label: '', n: 2, toy: 'fourrow' })).toBe(false)
    expect(text(spentLanding)).toBe(
      "The bus is leaving for Four in a row with 3 riders. You're staying here this stop.",
    )
    expect(busLine(spentLanding)).toBeNull()
    /* one answer short of it, Come too is offered and taken */
    const one = view(DEE, landingAt({ leaveAt: NOW - 300, presses: { [`${DEE}:2:fourrow`]: 2 } }))
    const come = phaseLine(one)!.buttons.find((b) => b.act === 'come')!
    expect(takes(one, come)).toBe(true)
    expect(busLine(one)?.buttons).toEqual([come])
  })

  it('the line above the toy never offers what the panel does not', () => {
    const same = (a: BusButton, b: BusButton) =>
      a.act === b.act && a.n === b.n && a.toy === b.toy && a.leaves === b.leaves
    let seen = 0
    for (const [phase, p] of phases)
      for (const [role, over] of roles) {
        const v = view(ids[role.split(',')[0]], p, over)
        for (const offer of offers(v.bus)) {
          const above = busLine(v, offer)
          const panel = lineWith(v, offer)
          for (const b of above?.buttons ?? []) {
            seen++
            const at = [phase, role, offer?.why ?? null, b.act]
            expect([at, panel?.buttons.some((x) => same(x, b))]).toEqual([at, true])
          }
        }
      }
    expect(seen).toBeGreaterThan(80)
  })

  it('a no keeps the way back where the finger was (defect c)', () => {
    const win = phases.find(([p]) => p === 'window, Bo and Cy said no')![1]
    for (const over of [{}, { seated: true }, { inMatch: true }]) {
      const cy = view(CY, win, over)
      const above = busLine(cy)!
      /* the way back is there, on the element the no was pressed on */
      expect(above.buttons.map((b) => SLOT[b.act])).toEqual([SLOT.stay])
      expect(above.buttons[0]).toEqual(
        expect.objectContaining({ act: 'take', n: 2, toy: 'fourrow' }),
      )
      expect(above.text).toBe('🚌 Staying here: Four in a row in 12 s')
    }
    expect(busLine(view(CY, win, { seated: true }))!.buttons[0].label).toBe('Leave my game and go')
    /* and once the count is out, what is true then */
    expect(busLine(view(CY, { ...win, due: NOW - 1 }))!.text).toBe(
      '🚌 Staying here: Four in a row is about to leave…',
    )
  })

  it('the guide’s line never goes blank on the turn (defect d)', () => {
    const turns = new Set<string>()
    for (const last of [false, true])
      for (const held of [false, true])
        for (let now = NOW - 2000; now <= NOW + 70_000; now += 250) {
          const stops = (last ? ['a', 'b', 'c', 'lamps', 'fourrow'] : ['lamps', 'fourrow']).map(
            (t) => stop(t),
          )
          const v = view(
            BO,
            {
              stops,
              went: [0, 1, 2],
              guide: 1,
              leaveAt: NOW - 30_000,
              openAt: NOW,
              freeAt: NOW + 45_000,
              ...(held ? { busy: [0], holdUntil: NOW + 30_000 } : {}),
            },
            { now, myToy: 'fourrow' },
          )
          const phase = phaseLine(v)!
          const turn = phase.buttons.find((b) =>
            ['roll', 'rollAnyway', 'fin', 'finAnyway'].includes(b.act),
          )
          const above = busLine(v)
          const at = [last, held, now - NOW]
          if (turn) {
            turns.add(turn.act)
            expect([at, above?.text]).toEqual([at, expect.stringContaining('Your turn')])
            const own = phase.buttons.find((b) => b.act === 'roll' || b.act === 'fin')
            expect([at, above?.buttons]).toEqual([at, own ? [own] : []])
          }
          if (now < NOW)
            expect([at, above?.text]).toEqual([
              at,
              last ? '🚌 Your turn to open the finale soon' : '🚌 Your turn to roll soon',
            ])
        }
    expect([...turns].sort()).toEqual(['fin', 'finAnyway', 'roll', 'rollAnyway'])
    const v = view(BO, {
      stops: [stop('lamps'), stop('fourrow')],
      guide: 1,
      openAt: NOW - 1,
      busy: [0],
      holdUntil: NOW + 9000,
    })
    expect(busLine(v)?.text).toBe('🚌 Your turn to roll when the game at Four in a row ends')
    expect(
      busLine(view(BO, { phase: 'choose', faces: ['fourrow', 'swarm', 'paint'], guide: 1 }))?.text,
    ).toBe('🚌 Your turn to pick the next stop, in the party tour above')
    expect(
      busLine(view(ANN, { phase: 'choose', faces: ['fourrow', 'swarm', 'paint'], guide: 1 })),
    ).toBeNull()
  })

  it('every line above the toy leads with 🚌, has one button at most, and names only this stop', () => {
    const names = Object.values(LAB)
    let seen = 0
    for (const { at, v, where, line } of all()) {
      if (where !== 'above the toy' || !line) continue
      seen++
      expect([at, line.text.startsWith('🚌 ')]).toEqual([at, true])
      expect([at, line.buttons.length <= 1]).toEqual([at, true])
      const b = v.bus
      const allowed = [b.toy, b.stops[b.stops.length - 1]?.toy].map((t) => (t ? v.toy(t) : null))
      for (const name of names)
        if (line.text.includes(name))
          expect([at, name, allowed.includes(name)]).toEqual([at, name, true])
    }
    expect(seen).toBeGreaterThan(100)
  })

  it('Come too is offered above the toy exactly while the riders are still landing, and lands after every one of them', () => {
    /* Ann, Bo and Cy went; Eve said yes too and her request never reached the host, so she lands
       after them (bus.ts's hopPlan); Dee pressed nothing. Five on the call. */
    const people = 5
    const gap = hopMs(people, 'fourrow')
    const leaveAt = NOW + 3000
    const bus = (me: string) =>
      busFor(me, {
        riders: [rider(ANN), rider(BO), rider(CY), rider(EVE)],
        stops: [stop('lamps'), stop('fourrow')],
        went: [0, 1, 2],
        guide: 1,
        leaveAt,
        openAt: leaveAt + 4 * gap + KNOBS.DWELL_MS,
        freeAt: leaveAt + 4 * gap + KNOBS.DWELL_MS + KNOBS.IDLE_MS,
      })
    const yes2 = { tour: 'tour0001', n: 2, toy: 'fourrow', leaves: null }
    /* when each who said yes lands, from their own browser's plan: the departure heard 3 s early */
    const hops = [ANN, BO, CY, EVE].map((id) =>
      hopPlan(bus(id), leaveAt - 3000, yes2, people, new Set()),
    )
    const lastLanding = Math.max(...hops.map((h) => (h?.do === 'hop' ? h.at : -1)))
    expect(hops.map((h) => h?.do)).toEqual(['hop', 'hop', 'hop', 'hop'])
    const present = new Set([ANN, BO, CY, DEE, EVE])
    let offered = 0
    for (let now = leaveAt - 3000; now <= bus(DEE).openAt; now += 50) {
      const dee = view(DEE, bus(DEE), { now, people, present, roster: present })
      const above = busLine(dee)
      const come = above?.buttons.find((b) => b.act === 'come')
      /* the world: while somebody who said yes is still to land */
      expect([now - leaveAt, !!come]).toEqual([now - leaveAt, now < lastLanding])
      /* and the host agrees */
      const host = { ...bus(BO), me: BO }
      const ctx = {
        now,
        present,
        roster: present,
        meLive: true,
        subOf: () => null,
        people,
        k: KNOBS,
      }
      const s = decide(host, ctx, DEE, {
        v: 1,
        t: 'ready',
        tour: 'tour0001',
        n: 2,
        toy: 'fourrow',
        on: true,
      })
      const took = s.bus.went.some((i) => s.bus.riders[i].id === DEE)
      expect([now - leaveAt, took]).toEqual([now - leaveAt, !!come])
      if (!come) continue
      offered++
      /* pressed now, Dee's own plan puts her after every rider, by rank × gap */
      const mine = hopPlan(dee.bus, now, { ...yes2, come: true }, people, new Set())
      expect([now - leaveAt, mine?.do === 'hop' && mine.at > lastLanding]).toEqual([
        now - leaveAt,
        true,
      ])
    }
    expect(offered).toBeGreaterThan(10)
  })
})

describe('step 6: two sentences for a screen reader', () => {
  const choosing = (me: string, over: Partial<Bus> = {}) =>
    busFor(me, {
      phase: 'choose',
      faces: ['fourrow', 'swarm', 'secret'],
      guide: 0,
      stops: [stop('lamps')],
      ...over,
    })
  const picked = (toy = 'fourrow', over: Partial<Bus> = {}): Partial<Bus> => ({
    phase: 'ready',
    toy,
    ready: [0],
    readyAt: NOW,
    due: NOW + 15_000,
    stops: [stop('lamps')],
    ...over,
  })
  it('a window the guide picked is said once, to everybody but the guide', () => {
    expect(saidOf(choosing(BO), view(BO, picked()))).toBe(
      'Ann picked Four in a row for the next stop. Press Take me there to come along.',
    )
    expect(saidOf(choosing(BO), view(BO, picked(), { seated: true }))).toBe(
      'Ann picked Four in a row for the next stop. Press Leave my game and go to come along.',
    )
    expect(saidOf(choosing(DEE), view(DEE, picked('secret')))).toBe(
      "Ann picked a toy that isn't in your Lab for the next stop, so you'll sit this one out.",
    )
    expect(saidOf(choosing(CY), view(CY, picked(), { myToy: 'fourrow' }))).toBe(
      "Ann picked Four in a row for the next stop. You're already here.",
    )
    const sixteen = [rider(ANN), ...Array.from({ length: 15 }, (_, i) => rider(`z${i}`))]
    expect(
      saidOf(choosing(DEE, { riders: sixteen }), view(DEE, picked('fourrow', { riders: sixteen }))),
    ).toBe('Ann picked Four in a row for the next stop. The bus is full.')
    /* the guide picked it, and is told nothing */
    expect(saidOf(choosing(ANN), view(ANN, picked()))).toBeNull()
    /* a second state of the same window says nothing */
    expect(saidOf(busFor(BO, picked()), view(BO, picked('fourrow', { ready: [0, 2] })))).toBeNull()
    /* the dice choosing is still said as the dice */
    expect(saidOf(choosing(BO), view(BO, picked('fourrow', { ready: [] })))).toBe(
      "Ann didn't choose, so the dice chose Four in a row.",
    )
  })
  it('a pick the host folded into one state with its roll is said all the same', () => {
    /* ⚠️ THE CHOOSE IS NOT ALWAYS HEARD: the host's Outbox sends the latest of what it holds once a
       STATE_GAP_MS, so a guide who rolls and picks inside a second sends pick → ready, and the
       window opened in silence (measured on the dev call, 28 Nov 2026: phases pick, ready, pick on
       the wire, and nothing said between "Ann started…" and the next stop) */
    const before = busFor(BO, { phase: 'pick', stops: [stop('lamps')], guide: 0 })
    expect(saidOf(before, view(BO, picked()))).toBe(
      'Ann picked Four in a row for the next stop. Press Take me there to come along.',
    )
    expect(saidOf(busFor(ANN, before), view(ANN, picked()))).toBeNull()
    /* and a skipped window, the next roll and its pick folded into one: the new window is said */
    const skipped = busFor(CY, { ...picked('hex'), ready: [], guide: 0 })
    expect(saidOf(skipped, view(CY, picked('fourrow', { guide: 1, ready: [1] })))).toBe(
      'Bo picked Four in a row for the next stop. Press Take me there to come along.',
    )
    /* while a later state of one window, however it changed, is not a new one */
    expect(saidOf(busFor(BO, picked()), view(BO, picked('fourrow', { ready: [] })))).toBeNull()
  })
  it('your turn to roll is said once a stop, when it opens', () => {
    /* Bo is the guide at stop 2: the hook's run() asks at every moment, twice, as a render would */
    const at = (now: number, over: Partial<Bus> = {}) =>
      view(
        BO,
        {
          stops: [stop('lamps'), stop('fourrow')],
          guide: 1,
          openAt: NOW,
          freeAt: NOW + 45_000,
          ...over,
        },
        { now },
      )
    let told: string | null = null
    const said: [number, string][] = []
    const ask = (v: View) => {
      for (let i = 0; i < 2; i++) {
        const r = turnSaid(told, v)
        told = r.told
        if (r.text) said.push([v.now - NOW, r.text])
      }
    }
    for (let now = NOW - 5000; now <= NOW + 5000; now += 250) ask(at(now))
    expect(said).toEqual([[0, 'Your turn to roll.']])
    /* the next stop says it again, at its own openAt; the finale says its own */
    for (let now = NOW + 30_000; now <= NOW + 40_000; now += 250)
      ask(
        at(now, {
          stops: [stop('lamps'), stop('fourrow'), stop('hex')],
          openAt: NOW + 35_000,
          stateAt: NOW + 30_000,
        }),
      )
    const fin = ['a', 'b', 'c', 'd', 'e'].map((t) => stop(t))
    for (let now = NOW + 60_000; now <= NOW + 70_000; now += 250)
      ask(at(now, { stops: fin, openAt: NOW + 65_000, stateAt: NOW + 60_000 }))
    expect(said).toEqual([
      [0, 'Your turn to roll.'],
      [35_000, 'Your turn to roll.'],
      [65_000, 'Your turn to open the finale.'],
    ])
    /* never at stop 0, nor to anybody who is not the guide */
    expect(turnSaid(null, view(ANN, { guide: 0 })).text).toBeNull()
    expect(
      turnSaid(null, view(ANN, { stops: [stop('lamps')], guide: 1, openAt: NOW - 1 })).text,
    ).toBeNull()
  })
  it('a turn passed in words is not said again when it opens', () => {
    /* nobody took the bus to Hex, so it's Bo's turn — the skip is said (saidOf), and the hook counts
       that as the turn told: what useBus's apply does is told = turnSaid(told, view).told */
    const prev = busFor(BO, {
      phase: 'ready',
      toy: 'hex',
      ready: [],
      stops: [stop('lamps')],
      guide: 0,
    })
    const next = view(BO, {
      stops: [stop('lamps')],
      guide: 1,
      openAt: NOW - 60_000,
      freeAt: NOW + 45_000,
    })
    expect(saidOf(prev, next)).toBe("Nobody took the bus to Hex, so it's your turn.")
    const told = turnSaid(null, next).told
    expect(turnSaid(told, next).text).toBeNull()
    expect(turnSaid(told, { ...next, now: NOW + 1000 }).text).toBeNull()
  })
})

describe('the line floats only to ask something with a clock (pins)', () => {
  /* Dee boarded at stop 1 and has said nothing to this departure: a rider with nothing pressed,
     the person the floating line is for. Somebody not on the bus never sees it float (§28, below) */
  const riders = [rider(ANN), rider(BO), rider(CY), rider(DEE)]
  const win = {
    phase: 'ready' as const,
    toy: 'fourrow',
    ready: [0],
    readyAt: NOW - 3000,
    due: NOW + 12_000,
    stops: [stop('lamps')],
    riders,
  }
  const count = {
    stops: [stop('lamps'), stop('fourrow')],
    went: [0, 1, 2],
    guide: 1,
    leaveAt: NOW + 1000,
    openAt: NOW + 30_000,
    riders,
  }
  const thisWindow = 'tour0001:2:fourrow'
  /** the line as drawn for `me`, and whether it floats */
  const at = (me: string, p: Partial<Bus>, v: Partial<View>, declined: Declined) => {
    const view_ = view(me, p, v)
    const line = busLine(view_)!
    return { line, pin: pins(view_, line, declined) }
  }
  it('take, stay and come float; never seated, in a match, or after a no to this departure', () => {
    const yes = { consent: { tour: 'tour0001', n: 2, toy: 'fourrow', leaves: null } }
    const asks: [string, string, Partial<Bus>, Partial<View>][] = [
      ['take', DEE, win, {}],
      ['stay', BO, win, yes],
      ['stay, counting', BO, count, { ...yes, hopAt: NOW + 900 }],
      ['come', DEE, count, {}],
    ]
    /* a no to this departure said in the window, one said during the count, one to another stop */
    const nos: Declined[] = [
      null,
      { key: thisWindow, phase: 'ready' },
      { key: thisWindow, phase: 'pick' },
      { key: 'tour0001:1:lamps', phase: 'ready' },
    ]
    for (const [what, me, p, v] of asks)
      for (const seated of [false, true])
        for (const inMatch of [false, true])
          for (const declined of nos) {
            const { line, pin } = at(me, p, { ...v, seated, inMatch }, declined)
            const c = [what, seated, inMatch, declined]
            expect([c, line.buttons.length]).toEqual([c, 1])
            /* the world: something to answer, against a clock, not over your own game — and not a
               departure you said no to before it moved on (its phase has changed since) */
            const phase = p.phase ?? 'pick'
            const moved = declined?.key === thisWindow && declined.phase !== phase
            expect([c, pin]).toEqual([c, !seated && !inMatch && !moved])
          }
  })
  it('a no keeps the way back under the finger: pressed in the floating line, it still floats', () => {
    /* Dee, scrolled down to the stage, answers the window in the floating line and changes her
       mind: each press lands on the button the last one left, and that button stays in view (the
       26 Nov sketch measured the line's slot 108 px above the screen, so a line that stops floating
       takes its button off the screen with the focus still on it — measured on the dev call at 375,
       28 Nov 2026: the way back at top −99) */
    let consent: View['consent'] = null
    let declined: Declined = null
    const press = (v: View, line: Line) => {
      const a = answerOf(v.bus, line.buttons[0], null, null)!
      declined = a.declined
      consent = a.press.on
        ? { tour: v.bus.tour, n: a.press.n, toy: a.press.toy, leaves: null }
        : null
    }
    const seen: [string, string, boolean][] = []
    const look = (p: Partial<Bus>, v: Partial<View> = {}) => {
      const view_ = view(DEE, p, { consent, ...v })
      const line = busLine(view_)!
      const pin = pins(view_, line, declined)
      seen.push([line.buttons[0].act, SLOT[line.buttons[0].act], pin])
      return { view_, line }
    }
    for (let i = 0; i < 3; i++) {
      const { view_, line } = look(win)
      press(view_, line)
    }
    look(win) // the answer the third press left
    expect(seen).toEqual([
      ['take', 'yes', true],
      ['stay', 'yes', true],
      ['take', 'yes', true],
      ['stay', 'yes', true],
    ])
    /* Stay here, then the bus leaves without her: Come too is not a way back from a press she made
       in that line, and does not chase her through the landing */
    const yes = look(win)
    press(yes.view_, yes.line)
    seen.length = 0
    look(count)
    expect(seen).toEqual([['come', 'yes', false]])
    /* Bo, counting down to his own hop, presses Stay here in the floating line: Come too, on the same
       element, is the way back, and floats while the riders land */
    const bo = view(BO, count, {
      consent: { tour: 'tour0001', n: 2, toy: 'fourrow', leaves: null },
      hopAt: NOW + 900,
    })
    const stay = busLine(bo)!
    expect(stay.buttons.map((b) => b.act)).toEqual(['stay'])
    const a = answerOf(bo.bus, stay.buttons[0], null, null)!
    const after = view(BO, count, { consent: null })
    const come = busLine(after)!
    expect(come.buttons.map((b) => SLOT[b.act])).toEqual([SLOT.stay])
    expect(pins(after, come, a.declined)).toBe(true)
  })
  it('a no in the window is a no through the count and the landing: Come too there does not float', () => {
    /* Cy said Not this one to stop 2's window; the bus left without her, and the line offers Come too */
    const { line, pin } = at(CY, count, {}, { key: thisWindow, phase: 'ready' })
    expect(line.buttons.map((b) => b.act)).toEqual(['come'])
    expect(pin).toBe(false)
  })
  it('nothing without a clock floats: Catch up, an offer, the guide’s rows, waiting for your game', () => {
    const rows: [string, string, Partial<Bus>, Partial<View>][] = [
      ['catch up', DEE, { ...count, leaveAt: NOW - 9000, openAt: NOW + 9000 }, {}],
      [
        'the guide, soon',
        BO,
        { ...count, leaveAt: NOW - 9000, openAt: NOW + 9000 },
        { myToy: 'fourrow' },
      ],
      [
        'the guide, the turn',
        BO,
        { ...count, leaveAt: NOW - 30_000, openAt: NOW - 1 },
        { myToy: 'fourrow' },
      ],
      [
        'the guide picking',
        BO,
        { phase: 'choose', faces: ['hex', 'swarm', 'paint'], guide: 1 },
        {},
      ],
      [
        'your game',
        ANN,
        { ...count, leaveAt: NOW - 30_000, openAt: NOW - 1, busy: [0], holdUntil: NOW + 9000 },
        { myToy: 'fourrow' },
      ],
    ]
    for (const [what, me, p, v] of rows) {
      const { line, pin } = at(me, p, v, null)
      expect([what, !!line, pin]).toEqual([what, true, false])
    }
  })

  /*
   * docs/OPEN-DECISIONS.md §28: Evan chose "Float it only for riders", 10 Dec 2026. Somebody on
   * the call who has never boarded has no no to give — the window offers them Take me there and
   * nothing else, the departure Come too and nothing else — so a line floating over their toy for
   * every stop was one nothing they could press would stop. They see it in its place above the toy
   * and scroll to it; their first yes boards them, and from then on it floats for them as for
   * anybody.
   */
  describe('§28: it floats only for somebody on the bus', () => {
    /** Eve: on the call and on the Lab, never boarded */
    const EVE = 'u5'
    const call = {
      roster: new Set([ANN, BO, CY, DEE, EVE]),
      present: new Set([ANN, BO, CY, DEE, EVE]),
    }
    const hopped = riders.map((r) => (r.id === DEE ? { ...r, on: false } : r))
    /* who, and the riders as the bus holds them: the oracle is the world's — are they on it */
    const people: [string, string, Rider[], boolean][] = [
      ['Dee, a rider', DEE, riders, true],
      ['Eve, never on the bus', EVE, riders, false],
      ['Dee, hopped off', DEE, hopped, false],
    ]
    it('the window and the landing ask a non-rider in place, a rider floating', () => {
      for (const [who, me, rs, aboard] of people)
        for (const [what, p, act] of [
          ['the window', win, 'take'],
          ['the landing', count, 'come'],
        ] as const) {
          const v = view(me, { ...p, riders: rs }, call)
          const line = busLine(v)!
          const c = [who, what]
          /* the same one yes is drawn for each: what differs is whether it chases them */
          expect([c, line.buttons.map((b) => b.act)]).toEqual([c, [act]])
          expect([c, pins(v, line, null)]).toEqual([c, aboard])
          /* and the reason, from the panel: a rider has a no to give there, nobody else does */
          const nos = (phaseLine(v)?.buttons ?? []).filter((b) => b.act === 'no').length
          if (what === 'the window') expect([c, nos]).toEqual([c, aboard ? 1 : 0])
        }
    })
    it('through a whole stop, Eve pressing nothing: in place at every moment, Dee floating', () => {
      /* the window's 15 s, the bus leaving, and Come too until the last rider lands */
      const times: [Partial<Bus>, number][] = []
      for (let t = 0; t < 15_000; t += 1000) times.push([win, NOW + t])
      const landed = NOW + 1000 + 3 * hopMs(5, 'fourrow')
      for (let t = NOW; t < landed; t += 250) times.push([count, t])
      let asked = 0
      for (const [p, now] of times)
        for (const [who, me, aboard] of [
          ['Eve', EVE, false],
          ['Dee', DEE, true],
        ] as const) {
          const v = view(me, p, { ...call, now, people: 5 })
          const line = busLine(v)
          if (!line?.buttons.length) continue
          asked++
          expect([who, now - NOW, pins(v, line, null)]).toEqual([who, now - NOW, aboard])
        }
      /* the sweep asked something at every moment it visited, for both */
      expect(asked).toBe(times.length * 2)
    })
    it('the first Take me there makes Eve a rider: from then on it floats for her', () => {
      /* stop 2's window, in place: she scrolls up to it and presses Take me there */
      const before = view(EVE, win, call)
      const take = busLine(before)!
      expect(pins(before, take, null)).toBe(false)
      const a = answerOf(before.bus, take.buttons[0], null, null)!
      const consent = { tour: 'tour0001', n: a.press.n, toy: a.press.toy, leaves: null }
      /* the host's next state boards her (bus.ts's decide: pressing yes is boarding) */
      const onIt = [...riders, rider(EVE)]
      const going = view(EVE, { ...win, riders: onIt, ready: [0, 4] }, { ...call, consent })
      const stay = busLine(going)!
      expect(stay.buttons.map((b) => b.act)).toEqual(['stay'])
      expect(pins(going, stay, a.declined)).toBe(true)
      /* stop 3's window, as any rider sees it */
      const next = view(
        EVE,
        { ...win, toy: 'hex', ready: [1], stops: [stop('lamps'), stop('fourrow')], riders: onIt },
        { ...call, myToy: 'fourrow' },
      )
      const line = busLine(next)!
      expect(line.buttons.map((b) => b.act)).toEqual(['take'])
      expect(pins(next, line, null)).toBe(true)
    })
  })
})
