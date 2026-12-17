// @vitest-environment happy-dom
/**
 * LiveTable, rendered from a view the test writes: what each state lays out, and the one status
 * region. useLiveTable's hook test plays whole tables over an in-memory call and relay; this file
 * asks what the TABLE does with what the hook hands it — which sentence shows, which buttons, and
 * what a screen reader is told — since the table decides nothing and only lays out liveWords.
 *
 * ⚠️ THE NAMES ARE FORTY CHARACTERS, liveWords' cut, so the band's own end is what every sentence
 * here carries (CLAUDE.md §2: sweep the band's ends, not two fixtures near the bottom).
 *
 * ⚠️ A FAILURE IS COUNTED AS THE REGION'S NODES ADDED, NOT READ AS ITS TEXT. A region whose text
 * stays the same across renders says nothing new to a screen reader, and one that says a failure
 * on every render would read the same as one that said it once; a MutationObserver counting the
 * sentence nodes inserted tells them apart.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import labCss from '../../gpu/lab.css?raw'
import { rescueFocus } from '../../gpu/focusRescue'
import { openChairs, type Chairs, type LiveRules, type Round } from './chairs'
import type { LinkState } from './link'
import {
  ADD_COMPUTER,
  CHOOSE_WHO,
  DOOR_GAVE_UP,
  END_ROUND,
  GATE_CLOSED,
  LOST,
  LOST_ROUND,
  MOVE,
  ON_YOUR_OWN,
  OPEN_LINE,
  REFUSED,
  RELOAD,
  ROUND_BROKE,
  ROUND_LOST_HERE,
  SIT,
  STAND,
  START,
  TOGETHER,
  TRY_AGAIN,
  UNREACHABLE,
  VERSUS,
  WAKING_SAID,
  WATCHING_LINE,
  captainWords,
  movedWords,
  offCallWords,
  refereeFooter,
  refereeWords,
  waitingWords,
  wakingWords,
  type Refusal,
} from './liveWords'
import { LiveTable } from './LiveTable'
import type { RelayLink } from './useRelayLink'
import type { LiveTableView } from './useLiveTable'
import { ANN, BO, CY, DEE, cards, type Opts } from './__fixtures__/liveCall'

/* forty characters each, the cut; and different in the first, middle and last */
const NAMES: Record<string, string> = {
  [BO]: 'Bartholomew Annalise Featherstonehaugh-W',
  [ANN]: 'Annabel Persephone Montgomery-Fairweathr',
  [CY]: 'Cyprian Leopold Wolfeschlegelsteinhausen',
  [DEE]: 'Delphine Marguerite Ashby-Cholmondeley-X',
}
for (const n of Object.values(NAMES)) if (n.length !== 40) throw new Error(`${n} is ${n.length}`)

const rules: LiveRules<Opts> = { ...cards, takeMidRound: false }
const LEVELS = ['Easy does it', 'Fair', 'Hard']

const linkOf = (state: LinkState, over: Partial<RelayLink> = {}): RelayLink => ({
  state,
  sock: state.k === 'in' || state.k === 'door' ? state.sock : null,
  links: state.k === 'in' ? state.links : null,
  before: new Set(),
  said: null,
  send: vi.fn(),
  onBody: () => () => {},
  onRoom: () => () => {},
  retry: vi.fn(),
  roundOver: vi.fn(),
  peek: () => ({ sock: null, links: null, before: new Set() }),
  ...over,
})
const IN: LinkState = { k: 'in', gen: 1, sock: 'p1', links: new Map(), before: new Set() }

type Seat = string | { cpu: number } | null
/** a table as `me` holds it: who sits where, who else is on the toy, and the round */
function tableOf(me: string, seats: Seat[], present: string[], round: Partial<Round> = {}) {
  const base = openChairs(rules, me).table
  const c: Chairs<Opts> = {
    ...base,
    seq: 7,
    code: 'abcdefghijklmnopqrstuv',
    present,
    chairs: seats.map((s, i) =>
      s === null
        ? { id: null, since: 0, cpu: null }
        : typeof s === 'string'
          ? { id: s, since: 10 + i, cpu: null }
          : { id: null, since: 10 + i, cpu: s.cpu },
    ),
    round: { ...base.round, n: 3, ...round },
  }
  return c
}

function viewOf(
  me: string,
  table: Chairs<Opts> | null,
  over: Partial<LiveTableView<Opts>> = {},
): LiveTableView<Opts> {
  return {
    live: true,
    gateShut: false,
    table,
    act: vi.fn(),
    names: NAMES,
    view: { me, name: (id) => NAMES[id] ?? null },
    link: linkOf(IN),
    line: null,
    linked: new Set([me, BO, ANN, CY, DEE]),
    away: new Set(),
    referee: null,
    runsHere: false,
    begun: false,
    starting: null,
    startLocked: false,
    said: null,
    offCall: [],
    stopped: null,
    send: vi.fn(),
    runStep: vi.fn(),
    endRound: vi.fn(),
    ...over,
  }
}

const mount = (t: LiveTableView<Opts>, onAlone = vi.fn()) => {
  const view = render(<LiveTable t={t} rules={rules} levelNames={LEVELS} onAlone={onAlone} />)
  return {
    ...view,
    onAlone,
    again: (next: LiveTableView<Opts>) =>
      view.rerender(<LiveTable t={next} rules={rules} levelNames={LEVELS} onAlone={onAlone} />),
  }
}
const root = () => document.querySelector<HTMLElement>('section.live-table')
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('section.live-table button')]
const button = (words: string) => buttons().find((b) => b.textContent === words) ?? null
const regions = () => [...document.querySelectorAll('[role="status"], [aria-live]')]
/** the visible words: everything but the region and the screen-reader-only text */
const shown = () => {
  const r = root()
  if (!r) return ''
  const copy = r.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.sr-only').forEach((n) => n.remove())
  return copy.textContent ?? ''
}

/** every sentence node the region gains, from now on */
function listen() {
  const said: string[] = []
  const region = regions()[0]
  const mo = new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) said.push(n.textContent ?? '')
  })
  mo.observe(region, { childList: true, subtree: true, characterData: true })
  return {
    said,
    times: (w: string) => said.filter((s) => s.includes(w)).length,
    off: () => mo.disconnect(),
  }
}
const flush = () => act(async () => {})

afterEach(() => cleanup())

describe('the table, by state', () => {
  it('open: nobody seated, the open line, a Sit on every chair, and who is watching', () => {
    mount(viewOf(ANN, tableOf(ANN, [null, null, null, null], [BO, CY])))
    expect(shown()).toContain(OPEN_LINE)
    expect(buttons().filter((b) => b.textContent === SIT)).toHaveLength(4)
    expect(shown()).toContain('3 watching')
    // nobody sits, so nobody captains: no ▶ Start, no mode
    expect(button(START)).toBeNull()
    expect(button(VERSUS)).toBeNull()
  })

  it("the captain: their line, every control, the computer's levels as buttons", () => {
    mount(viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO, CY])))
    expect(shown()).toContain(captainWords({ me: ANN, name: () => null }, ANN))
    for (const w of [VERSUS, TOGETHER, ADD_COMPUTER, MOVE, START]) expect(button(w)).not.toBeNull()
    expect(button(STAND)).not.toBeNull()
    // her own chair says You, not her name and not "a friend"
    expect(document.querySelector('.live-chair .live-chair-name')!.textContent).toBe('You')
    // sitting, Ann is offered no Sit
    expect(button(SIT)).toBeNull()
    expect(button(VERSUS)!.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button(ADD_COMPUTER)!)
    expect(button(ADD_COMPUTER)!.getAttribute('aria-expanded')).toBe('true')
    for (const l of LEVELS) expect(button(l)).not.toBeNull()
    expect(document.querySelector('section.live-table select')).toBeNull()
  })

  it('a computer level pressed sits a computer in the first empty chair', () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO]))
    mount(t)
    fireEvent.click(button(ADD_COMPUTER)!)
    fireEvent.click(button('Fair')!)
    expect(t.act).toHaveBeenCalledWith({ t: 'cpu', chair: 1, level: 1 })
  })

  it('a seated friend reads who set the table; a watcher reads the watching line', () => {
    mount(viewOf(BO, tableOf(BO, [ANN, null, BO, null], [ANN])))
    expect(shown()).toContain(`${NAMES[ANN]} set this table.`)
    expect(button(START)).toBeNull()
    cleanup()
    mount(viewOf(CY, tableOf(CY, [ANN, null, BO, null], [ANN, BO])))
    expect(shown()).toContain(WATCHING_LINE)
    expect(shown()).toContain('1 watching')
    expect(buttons().filter((b) => b.textContent === SIT)).toHaveLength(2)
  })

  it('waiting: somebody seated is not in the game server’s room yet, ◌ beside them', () => {
    mount(viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO]), { linked: new Set([ANN]) }))
    const v = { me: ANN, name: (id: string) => NAMES[id] ?? null }
    expect(shown()).toContain(waitingWords(v, BO))
    expect(button(START)).toBeNull()
    expect(shown()).toContain('◌')
  })

  it('the ● and ◌ marks are hidden from a screen reader, with their words beside them', () => {
    mount(viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO]), { linked: new Set([ANN]) }))
    const marks = [...document.querySelectorAll('.live-mark')]
    expect(marks.map((m) => m.textContent)).toEqual(['●', '◌'])
    for (const m of marks) expect(m.getAttribute('aria-hidden')).toBe('true')
    const sr = [...document.querySelectorAll('.live-chair .sr-only')].map((n) => n.textContent)
    expect(sr).toEqual(['connecting'])
  })

  it('a computer mid-round says it plays from the next round, and offers no Sit', () => {
    mount(
      viewOf(
        CY,
        tableOf(CY, [ANN, { cpu: 2 }, BO, null], [ANN, BO], {
          phase: 'on',
          starters: [ANN, null, BO, null],
        }),
      ),
    )
    expect(shown()).toContain('🤖 Computer · next round')
    expect(button(SIT)).toBeNull()
  })

  it('moving: the captain chooses who, then where, with the move named on the button', () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO]))
    mount(t)
    fireEvent.click(button(MOVE)!)
    expect(shown()).toContain(CHOOSE_WHO)
    fireEvent.click(button(NAMES[BO])!)
    const to = buttons().filter((b) => b.textContent === `Move ${NAMES[BO]} here`)
    expect(to).toHaveLength(3)
    fireEvent.click(to[0])
    expect(t.act).toHaveBeenCalledWith({ t: 'swap', a: 2, b: 0, id: BO })
  })

  it('waking at 0:07, counted on the line', () => {
    const since = performance.now() - 7400
    mount(
      viewOf(ANN, tableOf(ANN, [ANN, null, null, null], []), {
        link: linkOf({
          k: 'opening',
          gen: 1,
          since,
          until: since + 70_000,
          first: true,
          lostAt: null,
          run: null,
        }),
      }),
    )
    expect(shown()).toContain(wakingWords(7400))
    expect(shown()).toContain('0:07')
  })

  it('unreachable, with Try again and Play on your own', () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, null, null, null], []), {
      link: linkOf({ k: 'gave-up', why: 'unreachable' }),
    })
    const m = mount(t)
    expect(shown()).toContain(UNREACHABLE)
    fireEvent.click(button(TRY_AGAIN)!)
    expect(t.link.retry).toHaveBeenCalledTimes(1)
    fireEvent.click(button(ON_YOUR_OWN)!)
    expect(m.onAlone).toHaveBeenCalledTimes(1)
  })

  it('every refusal, in its words, with the button its policy names', () => {
    const want: Record<Refusal, string | null> = {
      'not-friends': ON_YOUR_OWN,
      'members-only': ON_YOUR_OWN,
      'too-many-places': TRY_AGAIN,
      'one-table': RELOAD,
      'bad-room': RELOAD,
      version: RELOAD,
      'door-unavailable': null,
      'rate-limited': null,
      'lab-busy': null,
      'too-many-rooms': null,
      'lab-full': null,
    }
    for (const code of Object.keys(REFUSED) as Refusal[]) {
      const run = { code, n: 1, start: 0 }
      mount(
        viewOf(ANN, tableOf(ANN, [ANN, null, null, null], []), {
          link: linkOf({ k: 'refused', code, at: 0, retryAt: null, run }),
        }),
      )
      expect(shown(), code).toContain(REFUSED[code])
      const offered = buttons()
        .map((b) => b.textContent)
        .filter((w) => w === TRY_AGAIN || w === ON_YOUR_OWN || w === RELOAD)
      expect(offered, code).toEqual(want[code] ? [want[code]] : [])
      cleanup()
    }
  })

  it("the minute's six holding the next socket: the cap's own line", () => {
    mount(
      viewOf(ANN, tableOf(ANN, [ANN, null, null, null], []), {
        link: linkOf({ k: 'due', at: performance.now() + 30_000, since: null }),
      }),
    )
    expect(shown()).toContain(REFUSED['rate-limited'])
  })

  it('lost, and lost for the round: Try again for every starter, End this round for the captain only', () => {
    const on = { phase: 'on' as const, starters: [ANN, null, BO, null] }
    mount(
      viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO], on), {
        link: linkOf({ k: 'lost', lostAt: 0, at: 1e12 }),
      }),
    )
    expect(shown()).toContain(LOST)
    cleanup()
    const ann = viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO], on), {
      link: linkOf({ k: 'gave-up', why: 'lost' }),
    })
    mount(ann)
    expect(shown()).toContain(LOST_ROUND)
    expect(button(TRY_AGAIN)).not.toBeNull()
    fireEvent.click(button(END_ROUND)!)
    expect(ann.endRound).toHaveBeenCalledTimes(1)
    cleanup()
    // Bo is seated and a starter, and not the captain: Try again, and no way to end it for all
    mount(
      viewOf(BO, tableOf(BO, [ANN, null, BO, null], [ANN], on), {
        link: linkOf({ k: 'gave-up', why: 'lost' }),
      }),
    )
    expect(shown()).toContain(LOST_ROUND)
    expect(button(TRY_AGAIN)).not.toBeNull()
    expect(button(END_ROUND)).toBeNull()
  })

  it('a round reported stopped says why on every tab, a watcher included: a lost one until the link is back, beside the link’s own line and buttons', () => {
    const over = (stopped: 'broke' | 'lost', link = linkOf(IN)) =>
      viewOf(CY, tableOf(CY, [ANN, null, BO, null], [ANN, BO], { phase: 'over' }), {
        stopped,
        link,
      })
    const waking = linkOf({
      k: 'opening',
      gen: 1,
      since: performance.now() - 7400,
      until: performance.now() + 60_000,
      first: true,
      lostAt: null,
      run: null,
    })
    const door = linkOf({ k: 'gave-up', why: 'door' })
    /* a broken round says so whatever the link does: the link did not break it */
    for (const link of [linkOf(IN), waking, door]) {
      mount(over('broke', link))
      expect(shown()).toContain(ROUND_BROKE)
      cleanup()
    }
    /* a lost one, while the link is not back, with the link's line and its Try again: this tab
       saw the round played (a loss from before it was there names no cause, the case below) */
    const played = () => viewOf(CY, tableOf(CY, [ANN, null, BO, null], [ANN, BO], { phase: 'on' }))
    mount(played()).again(over('lost', door))
    expect(shown()).toContain(LOST_ROUND)
    expect(shown()).toContain(DOOR_GAVE_UP)
    expect(button(TRY_AGAIN)).not.toBeNull()
    expect(button(END_ROUND)).toBeNull()
    cleanup()
    mount(played()).again(over('lost', waking))
    expect(shown()).toContain(LOST_ROUND)
    expect(shown()).toContain(wakingWords(7400))
    cleanup()
    /* and once the link is back, "the game server didn't come back" is no longer true */
    const lost = mount(played())
    lost.again(over('lost', door))
    expect(shown()).toContain(LOST_ROUND)
    lost.again(over('lost', waking))
    expect(shown()).toContain(LOST_ROUND)
    lost.again(over('lost'))
    expect(shown()).not.toContain(LOST_ROUND)
  })

  it('a round lost while this tab’s own link is in keeps its line, naming no cause: the game server did not lose it', async () => {
    /* ⚠️ THE HOOK REPORTS A LOSS WITH ITS LINK IN: the starter who presses Try again and claims
       with no snapshot, or the game moving to a tab that has heard none (useLiveTable's settle,
       after its `sock === null` guard). Hidden there for being 'in', the round read `over` and the
       screen said only who sets the table (measured by the review on dae2ccd7). Said as LOST_ROUND
       it blamed a game server that never dropped, on every tab (the review's hook probe on
       a0e17695: the tab running the game hidden before its first snapshot, every link in) */
    const at = (phase: 'on' | 'over', link = linkOf(IN), n = 3) =>
      viewOf(
        DEE,
        tableOf(DEE, [ANN, null, DEE, null], [ANN], {
          n,
          phase,
          starters: [ANN, null, DEE, null],
          ...(phase === 'over' ? { result: { stopped: 'lost' } } : {}),
        }),
        { stopped: phase === 'over' ? 'lost' : null, link },
      )
    const dee = mount(at('on'))
    const region = listen()
    expect(shown()).not.toContain(ROUND_LOST_HERE)
    dee.again(at('over'))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
    /* the line and the region agree: said once, and the game server never named */
    await flush()
    expect(region.times(ROUND_LOST_HERE)).toBe(1)
    expect(region.times(LOST_ROUND)).toBe(0)
    /* and it stays while the link stays in, as a broken round's does */
    dee.again({ ...at('over'), said: { words: 'x', n: 9 } })
    expect(shown()).toContain(ROUND_LOST_HERE)
    /* a link that goes out after the loss keeps the loss's own sentence (the game server did not
       lose this round, whatever it does next), and once it has come back the line goes */
    dee.again(at('over', linkOf({ k: 'gave-up', why: 'door' })))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
    dee.again(at('over'))
    expect(shown()).not.toContain(ROUND_LOST_HERE)
    await flush()
    expect(region.times(ROUND_LOST_HERE)).toBe(1)
    expect(region.times(LOST_ROUND)).toBe(0)
    /* the next round lost, heard in one render from the last (a tab whose renders were held):
       that round's link was never out, whatever the last one's was */
    dee.again(at('over', linkOf(IN), 4))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
    /* and a round lost while the link is out is the game server's: LOST_ROUND, shown and said */
    dee.again(at('on', linkOf(IN), 5))
    dee.again(at('over', linkOf({ k: 'gave-up', why: 'door' }), 5))
    expect(shown()).toContain(LOST_ROUND)
    expect(shown()).not.toContain(ROUND_LOST_HERE)
    await flush()
    expect(region.times(LOST_ROUND)).toBe(1)
    region.off()
  })

  it('a round lost before this tab saw it played names no cause: a tab that opens or reloads after the loss cannot know it', async () => {
    /* ⚠️ A TAB THAT WAS NOT THERE WHEN THE ROUND WAS LOST STILL HAS A LINK TO OPEN. A tab opening
       the toy, or reloading, after a round was lost with every link in first sees that round over
       with its own link 'off', 'opening' or 'door' (the review's hook probe on 9fcd64ff: a tab
       joining after every tab reached 'in' rendered `lost/off`, `lost/opening`, `lost/door`).
       Read as "out when the loss landed", it said LOST_ROUND, the game server's fault, once in the
       region and on the line until the connect and the door were done, about a loss the game
       server had nothing to do with. Its cause is not knowable there, so: the neutral words */
    const off = linkOf({ k: 'off' })
    const waking = linkOf({
      k: 'opening',
      gen: 1,
      since: performance.now() - 7400,
      until: performance.now() + 60_000,
      first: true,
      lostAt: null,
      run: null,
    })
    const door = linkOf({ k: 'gave-up', why: 'door' })
    const lost = (link: RelayLink) =>
      viewOf(
        CY,
        tableOf(CY, [ANN, null, DEE, null], [ANN, DEE], {
          phase: 'over',
          starters: [ANN, null, DEE, null],
          result: { stopped: 'lost' },
        }),
        { stopped: 'lost', link },
      )
    /* the toy opened with no table yet, and the lost round heard while the link is still off */
    const cy = mount(viewOf(CY, null, { link: off }))
    const region = listen()
    cy.again(lost(off))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
    /* the connect and the door wait do not make it the game server's either */
    cy.again(lost(waking))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
    cy.again(lost(door))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
    await flush()
    expect(region.times(ROUND_LOST_HERE)).toBe(1)
    expect(region.times(LOST_ROUND)).toBe(0)
    /* and once the link is in, the line goes */
    cy.again(lost(linkOf(IN)))
    expect(shown()).not.toContain(ROUND_LOST_HERE)
    region.off()
    cleanup()
    /* a reload straight into the lost round, mid-connect: the same */
    mount(lost(waking))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
    expect(shown()).toContain(wakingWords(7400))
    cleanup()
    /* and it is that ROUND this tab must have seen played, not any round: an earlier one seen,
       then renders held through the next (a tab hidden), whose loss it hears with its link out */
    const earlier = mount(
      viewOf(CY, tableOf(CY, [ANN, null, DEE, null], [ANN, DEE], { n: 2, phase: 'on' })),
    )
    earlier.again(lost(door))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
  })

  it('the countdown: its digits hidden from a screen reader', () => {
    mount(
      viewOf(
        ANN,
        tableOf(ANN, [ANN, null, BO, null], [BO], { phase: 'on', starters: [ANN, null, BO, null] }),
        {
          starting: { at: performance.now() - 200, ms: 3000 },
        },
      ),
    )
    const line = document.querySelector('.live-count')!
    expect(line.textContent).toBe('Starting in 3…')
    const digits = line.querySelector('[aria-hidden="true"]')
    expect(digits?.textContent).toBe('3')
  })

  it('the referee footer, from the claim this tab holds', () => {
    const v = { me: BO, name: (id: string) => NAMES[id] ?? null }
    mount(
      viewOf(
        BO,
        tableOf(BO, [ANN, null, BO, null], [ANN], { phase: 'on', starters: [ANN, null, BO, null] }),
        {
          referee: { e: 2, by: ANN },
        },
      ),
    )
    expect(shown()).toContain(refereeFooter(v, ANN))
  })

  it('somebody in the game server’s room who is not on the call is named', () => {
    const v = { me: BO, name: (id: string) => NAMES[id] ?? null }
    mount(viewOf(BO, tableOf(BO, [ANN, null, BO, null], [ANN]), { offCall: [DEE] }))
    expect(shown()).toContain(offCallWords(v, DEE))
  })

  it('the gate shut: the table closed, with Play on your own', () => {
    const m = mount(viewOf(ANN, null, { live: false, gateShut: true }))
    expect(shown()).toContain(GATE_CLOSED)
    fireEvent.click(button(ON_YOUR_OWN)!)
    expect(m.onAlone).toHaveBeenCalledTimes(1)
  })

  it('no table at all off a call', () => {
    mount(viewOf(ANN, null, { live: false }))
    expect(root()).toBeNull()
  })
})

describe('counts at zero say something', () => {
  it('nobody watching, and a countdown at 0', () => {
    mount(
      viewOf(
        ANN,
        tableOf(ANN, [ANN, BO, null, null], [BO], { phase: 'on', starters: [ANN, BO, null, null] }),
        {
          starting: { at: performance.now() - 3000, ms: 3000 },
        },
      ),
    )
    expect(shown()).toContain('Nobody watching')
    expect(document.querySelector('.live-count')!.textContent).toBe('Starting…')
  })
})

describe('▶ Start, locked after a press', () => {
  it('says Starting…, keeps its focus, is aria-disabled and never disabled, and does nothing', () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO]))
    const m = mount(t)
    const start = button(START)!
    start.focus()
    fireEvent.click(start)
    expect(t.act).toHaveBeenCalledWith({ t: 'start', n: 4 })
    const locked = { ...t, act: vi.fn(), startLocked: true }
    m.again(locked)
    const same = buttons().find((b) => b.classList.contains('live-start'))!
    expect(same).toBe(start)
    expect(same.textContent).toBe('Starting…')
    expect(same.getAttribute('aria-disabled')).toBe('true')
    expect(same.disabled).toBe(false)
    expect(document.activeElement).toBe(same)
    fireEvent.click(same)
    expect(locked.act).not.toHaveBeenCalled()
  })
})

/** press a control as a keyboard does: it takes the focus, then Enter clicks it */
const press = (b: HTMLButtonElement) => {
  b.focus()
  fireEvent.click(b)
}
const onBody = () => document.activeElement === document.body || document.activeElement === null

describe('the keyboard’s place, when the control it pressed goes away', () => {
  it('▶ Start: the round landing takes the controls away, and the focus goes to the table, never the page', () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO]))
    const m = mount(t)
    press(button(START)!)
    m.again({ ...t, startLocked: true })
    expect(document.activeElement?.textContent).toBe('Starting…')
    m.again(viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO], { phase: 'on', n: 4 })))
    expect(button(START)).toBeNull()
    expect(onBody()).toBe(false)
    expect(document.activeElement).toBe(root())
    /* a section takes the focus only with a tabindex, and -1 keeps it out of the Tab order */
    expect(root()!.getAttribute('tabindex')).toBe('-1')
  })

  it('choosing who to move, where to, and a computer’s level: the focus stays in the table', () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO]))
    mount(t)
    press(button(MOVE)!)
    press(button(NAMES[BO])!)
    expect(onBody()).toBe(false)
    expect(root()!.contains(document.activeElement)).toBe(true)
    press(buttons().filter((b) => b.textContent === `Move ${NAMES[BO]} here`)[1])
    expect(onBody()).toBe(false)
    expect(root()!.contains(document.activeElement)).toBe(true)
    press(button(ADD_COMPUTER)!)
    press(button('Fair')!)
    expect(onBody()).toBe(false)
    expect(root()!.contains(document.activeElement)).toBe(true)
  })

  it('a focus the person moved out of the table is left where they put it', async () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO]))
    const m = mount(t)
    const outside = document.body.appendChild(document.createElement('button'))
    try {
      button(START)!.focus()
      outside.focus()
      m.again(viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO], { phase: 'on', n: 4 })))
      expect(document.activeElement).toBe(outside)
      /* and when what they moved to goes away, that is not the table's to answer */
      m.again(t)
      button(START)!.focus()
      outside.focus()
      outside.remove()
      await flush()
      m.again(viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO], { phase: 'on', n: 5 })))
      expect(onBody()).toBe(true)
    } finally {
      outside.remove()
    }
    /* and one the person dropped on the page (a click on nothing) stays there */
    cleanup()
    const m2 = mount(t)
    const start = button(START)!
    start.focus()
    start.blur()
    await flush()
    m2.again(viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO], { phase: 'on', n: 4 })))
    expect(onBody()).toBe(true)
  })

  it('inside a toy, under the Lab’s focus rescue: Start locked and the round landing never leave the focus on the page or on another control', async () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO]))
    const toy = document.body.appendChild(document.createElement('div'))
    const stop = rescueFocus(toy)
    const props = { rules, levelNames: LEVELS, onAlone: vi.fn() }
    const view = render(<LiveTable t={t} {...props} />, { container: toy })
    try {
      const start = button(START)!
      press(start)
      view.rerender(<LiveTable t={{ ...t, startLocked: true }} {...props} />)
      await flush()
      /* the rescue takes an aria-disabled control as gone; Move… would open the chooser */
      expect([start, root()]).toContain(document.activeElement)
      view.rerender(
        <LiveTable
          t={viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO], { phase: 'on', n: 4 }))}
          {...props}
        />,
      )
      await flush()
      expect(document.activeElement).toBe(root())
    } finally {
      stop()
      view.unmount()
      toy.remove()
    }
  })
})

describe('nothing is explained only by a title', () => {
  it('every button in every state has words and no title', () => {
    const on = { phase: 'on' as const, starters: [ANN, null, BO, null] }
    const states = [
      viewOf(ANN, tableOf(ANN, [null, null, null, null], [BO])),
      viewOf(ANN, tableOf(ANN, [ANN, null, BO, { cpu: 0 }], [BO, CY])),
      viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO], on), {
        link: linkOf({ k: 'gave-up', why: 'lost' }),
      }),
      viewOf(ANN, tableOf(ANN, [ANN, null, null, null], []), {
        link: linkOf({ k: 'gave-up', why: 'unreachable' }),
      }),
      viewOf(ANN, null, { live: false, gateShut: true }),
    ]
    let seen = 0
    for (const s of states) {
      mount(s)
      if (button(ADD_COMPUTER)) fireEvent.click(button(ADD_COMPUTER)!)
      for (const b of buttons()) {
        expect(b.textContent?.trim(), b.outerHTML).not.toBe('')
        expect(b.hasAttribute('title'), b.outerHTML).toBe(false)
        seen++
      }
      cleanup()
    }
    expect(seen).toBeGreaterThan(15)
  })
})

describe('the one status region', () => {
  it('a round ending under my lost link says nothing about reaching the server: the link comes back by itself', async () => {
    /* measured on the stub (check 6): the round ended while my link had given up mid-loss, the
       line went from LOST_ROUND to UNREACHABLE for one render before useLiveTable's roundOver
       opened it again, and a screen reader heard "Couldn't reach the game server." and then
       "Connected to the game server." */
    const on = { phase: 'on' as const, starters: [ANN, null, BO, null] }
    const lost = linkOf({ k: 'gave-up', why: 'lost' })
    const v = mount(viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO], on), { link: lost }))
    const r = listen()
    const over = tableOf(ANN, [ANN, null, BO, null], [BO], { ...on, phase: 'over' })
    v.again(viewOf(ANN, over, { link: lost }))
    await flush()
    v.again(viewOf(ANN, over, { link: linkOf({ k: 'due', at: 1e12, since: null }) }))
    await flush()
    expect(r.times(UNREACHABLE)).toBe(0)
    expect(r.times(REFUSED['rate-limited'])).toBe(1)
    /* and a link that gave up out of a round, and stays so, is still said */
    v.again(viewOf(ANN, over, { link: linkOf({ k: 'gave-up', why: 'unreachable' }) }))
    await flush()
    expect(r.times(UNREACHABLE)).toBe(1)
    r.off()
    cleanup()
    /* and a loss given up with no round on, after one, is said: only the round's end is quiet */
    const w = mount(viewOf(ANN, over))
    const r2 = listen()
    w.again(viewOf(ANN, over, { link: lost }))
    await flush()
    expect(r2.times(UNREACHABLE)).toBe(1)
    r2.off()
  })

  it('there is exactly one, and it is polite', () => {
    mount(viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO])))
    expect(regions()).toHaveLength(1)
    expect(regions()[0].getAttribute('aria-live')).toBe('polite')
    expect(regions()[0].classList.contains('sr-only')).toBe(true)
  })

  it('each failure is said once when it begins, not again while it lasts, and again when it comes back', async () => {
    const on = { phase: 'on' as const, starters: [ANN, null, BO, null] }
    const table = tableOf(ANN, [ANN, null, BO, null], [BO], on)
    const ok = () => viewOf(ANN, table)
    const failing: [string, () => LiveTableView<Opts>][] = [
      [LOST, () => viewOf(ANN, table, { link: linkOf({ k: 'lost', lostAt: 0, at: 1e12 }) })],
      [LOST_ROUND, () => viewOf(ANN, table, { link: linkOf({ k: 'gave-up', why: 'lost' }) })],
      [
        ROUND_BROKE,
        () =>
          viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO], { ...on, phase: 'over' }), {
            stopped: 'broke',
          }),
      ],
      [
        UNREACHABLE,
        () => viewOf(ANN, table, { link: linkOf({ k: 'gave-up', why: 'unreachable' }) }),
      ],
      [DOOR_GAVE_UP, () => viewOf(ANN, table, { link: linkOf({ k: 'gave-up', why: 'door' }) })],
      [GATE_CLOSED, () => viewOf(ANN, null, { live: false, gateShut: true })],
      ...(Object.keys(REFUSED) as Refusal[]).map(
        (code) =>
          [
            REFUSED[code],
            () =>
              viewOf(ANN, table, {
                link: linkOf({
                  k: 'refused',
                  code,
                  at: 0,
                  retryAt: null,
                  run: { code, n: 1, start: 0 },
                }),
              }),
          ] as [string, () => LiveTableView<Opts>],
      ),
    ]
    for (const [words, fail] of failing) {
      const m = mount(ok())
      const l = listen()
      m.again(fail())
      await flush()
      m.again(fail())
      await flush()
      m.again(fail())
      await flush()
      expect(l.times(words), words).toBe(1)
      m.again(ok())
      await flush()
      m.again(fail())
      await flush()
      expect(l.times(words), words).toBe(2)
      l.off()
      cleanup()
    }
  })

  it('what the hook says (the countdown, CONNECTED) goes in it, once each', async () => {
    const t = viewOf(ANN, tableOf(ANN, [ANN, BO, null, null], [BO]))
    const m = mount(t)
    const l = listen()
    m.again({ ...t, said: { words: 'Starting in 3 seconds.', n: 1 } })
    await flush()
    m.again({ ...t, said: { words: 'Starting in 3 seconds.', n: 1 } })
    await flush()
    expect(l.times('Starting in 3 seconds.')).toBe(1)
  })

  it('a new referee is said; a stand-up names who now sets the table; a move is said', async () => {
    const v = { me: CY, name: (id: string) => NAMES[id] ?? null }
    const on = { phase: 'on' as const, starters: [ANN, null, BO, null] }
    const m = mount(
      viewOf(CY, tableOf(CY, [ANN, null, BO, null], [ANN, BO], on), { referee: { e: 1, by: ANN } }),
    )
    const l = listen()
    m.again(
      viewOf(CY, tableOf(CY, [ANN, null, BO, null], [ANN, BO], on), { referee: { e: 2, by: BO } }),
    )
    await flush()
    expect(l.times(refereeWords(v, BO))).toBe(1)
    cleanup()
    const m2 = mount(viewOf(CY, tableOf(CY, [ANN, null, BO, null], [ANN, BO])))
    const l2 = listen()
    m2.again(viewOf(CY, tableOf(CY, [null, null, BO, null], [ANN, BO])))
    await flush()
    expect(l2.times(`${NAMES[ANN]} stood up, so ${NAMES[BO]} sets the table now.`)).toBe(1)
    cleanup()
    const m3 = mount(viewOf(CY, tableOf(CY, [ANN, null, BO, null], [ANN, BO])))
    const l3 = listen()
    m3.again(viewOf(CY, tableOf(CY, [ANN, BO, null, null], [ANN, BO])))
    await flush()
    expect(l3.times(movedWords(v, ANN, BO, null))).toBe(1)
  })
})

describe('the one status region: the server waking, and a friend off the call', () => {
  /* the only thing that tells a screen reader the server is asleep, and the only thing that names
     somebody in the game who cannot hear the call: each said once when it begins */
  const waking = (secs: number) => {
    const since = performance.now() - secs * 1000 - 400
    return linkOf({
      k: 'opening',
      gen: 1,
      since,
      until: since + 70_000,
      first: true,
      lostAt: null,
      run: null,
    })
  }

  it('the waking count is said once when it starts, not at each second it counts, and again next time', async () => {
    const table = tableOf(ANN, [ANN, BO, null, null], [BO])
    const m = mount(viewOf(ANN, table))
    const l = listen()
    for (const secs of [8, 9, 10]) {
      m.again(viewOf(ANN, table, { link: waking(secs) }))
      await flush()
      /* the count is on the line itself, so this is the waking state every time */
      expect(shown()).toContain(`0:${secs < 10 ? '0' : ''}${secs}`)
    }
    expect(l.times(WAKING_SAID)).toBe(1)
    m.again(viewOf(ANN, table))
    await flush()
    m.again(viewOf(ANN, table, { link: waking(8) }))
    await flush()
    expect(l.times(WAKING_SAID)).toBe(2)
    l.off()
  })

  it('a friend in the game but off the call is named once when they appear, and nobody else is', async () => {
    const v = { me: ANN, name: (id: string) => NAMES[id] ?? null }
    const on = { phase: 'on' as const, starters: [ANN, BO, CY, null] }
    const table = tableOf(ANN, [ANN, BO, CY, null], [BO, CY], on)
    const m = mount(viewOf(ANN, table))
    const l = listen()
    m.again(viewOf(ANN, table, { offCall: [BO] }))
    await flush()
    m.again(viewOf(ANN, table, { offCall: [BO] }))
    await flush()
    m.again(viewOf(ANN, table, { offCall: [BO, CY] }))
    await flush()
    m.again(viewOf(ANN, table, { offCall: [BO, CY] }))
    await flush()
    expect(l.times(offCallWords(v, BO))).toBe(1)
    expect(l.times(offCallWords(v, CY))).toBe(1)
    expect(l.times(offCallWords(v, DEE))).toBe(0)
    /* back on the call, and off it again: a new time, said again */
    m.again(viewOf(ANN, table, { offCall: [CY] }))
    await flush()
    m.again(viewOf(ANN, table, { offCall: [BO, CY] }))
    await flush()
    expect(l.times(offCallWords(v, BO))).toBe(2)
    expect(l.times(offCallWords(v, CY))).toBe(1)
    l.off()
  })
})

describe('the captain changing hands', () => {
  it('an earlier captain coming back says nothing about the one in between, who never moved; one who goes is said', async () => {
    const v = { me: CY, name: (id: string) => NAMES[id] ?? null }
    const on = { phase: 'on' as const, starters: [ANN, BO, CY, null] }
    for (const round of [on, {}]) {
      const seats = [ANN, BO, CY, null]
      const m = mount(viewOf(CY, tableOf(CY, seats, [BO], round)))
      const l = listen()
      /* Ann's tab was hidden a moment, or she reloaded: she is back, and captains again */
      m.again(viewOf(CY, tableOf(CY, seats, [ANN, BO], round)))
      await flush()
      expect(l.said.filter((s) => s.includes(NAMES[BO]))).toEqual([])
      expect(shown()).toContain(captainWords(v, ANN))
      /* and Ann going for real is said, naming Bo */
      m.again(viewOf(CY, tableOf(CY, seats, [BO], round)))
      await flush()
      expect(l.times(`${NAMES[ANN]} left, so ${NAMES[BO]} sets the table now.`)).toBe(1)
      expect(l.said).toHaveLength(1)
      l.off()
      cleanup()
    }
  })
})

describe('lab.css: the table’s controls are 44 px wherever a thumb is likely', () => {
  /** the Lab's touch sizes: a width query OR a coarse pointer */
  const COARSE = '(max-width: 640px), (pointer: coarse)'
  /**
   * Every rule in lab.css in source order, with the media it sits in ('' for none): what the
   * cascade reads. ⚠️ ORDER IS THE POINT. A 44 px in the touch block lost to a 36 px written later
   * in the file at the same specificity, and the browser measured 36 at 320 and at 375 with touch
   * while a test that only asked whether the touch block held 44 px stayed green.
   */
  const rules = (() => {
    const out: { media: string; sel: string[]; body: string }[] = []
    const walk = (css: string, media: string) => {
      let i = 0
      while (i < css.length) {
        const open = css.indexOf('{', i)
        if (open < 0) break
        const head = css.slice(i, open).trim()
        let depth = 1
        let j = open + 1
        for (; j < css.length && depth > 0; j++) {
          if (css[j] === '{') depth++
          else if (css[j] === '}') depth--
        }
        const inner = css.slice(open + 1, j - 1)
        if (head.startsWith('@media')) walk(inner, head.slice('@media'.length).trim())
        else if (!head.startsWith('@'))
          out.push({ media, sel: head.split(',').map((x) => x.trim()), body: inner })
        i = j
      }
    }
    /* comments first: one may hold a brace */
    walk(labCss.replace(/\/\*[\s\S]*?\*\//g, ''), '')
    return out
  })()
  /** the last value a plain `.c` rule gives `prop`, with the touch block's media on or off */
  const effective = (c: string, prop: string, touch: boolean) => {
    let v: string | null = null
    for (const r of rules) {
      if (r.media !== '' && !(touch && r.media === COARSE)) continue
      if (!r.sel.includes(`.${c}`)) continue
      const m = new RegExp(`(?:^|;|\\s)${prop}:\\s*([^;]+)`).exec(r.body)
      if (m) v = m[1].trim()
    }
    return v
  }

  it('the walk reads the file: it finds the touch block and the table’s rules', () => {
    expect(rules.length).toBeGreaterThan(500)
    expect(rules.some((r) => r.media === COARSE)).toBe(true)
    expect(rules.some((r) => r.sel.includes('.live-chair-name'))).toBe(true)
  })

  it('every control the table draws ends up 44 px under the touch block, and 36 px without it', () => {
    const on = { phase: 'on' as const, starters: [ANN, null, BO, null] }
    let seen = 0
    for (const s of [
      viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO])),
      viewOf(ANN, tableOf(ANN, [null, null, null, null], [BO])),
      viewOf(ANN, tableOf(ANN, [ANN, null, BO, null], [BO], on), {
        link: linkOf({ k: 'gave-up', why: 'lost' }),
      }),
    ]) {
      mount(s)
      if (button(ADD_COMPUTER)) fireEvent.click(button(ADD_COMPUTER)!)
      for (const b of buttons()) {
        const live = [...b.classList].filter((c) => c.startsWith('live-'))
        expect(
          live.some((c) => effective(c, 'min-height', true) === '44px'),
          b.outerHTML,
        ).toBe(true)
        expect(
          live.some((c) => effective(c, 'min-height', false) === '36px'),
          b.outerHTML,
        ).toBe(true)
        seen++
      }
      cleanup()
    }
    expect(seen).toBeGreaterThan(10)
  })

  it('a button’s words may break anywhere, so a forty-character name fits a 144 px chair', () => {
    /* measured on the dev call at 375 with touch: "Move Bartholomew Annalise
       Featherstonehaugh-W here" ran 17 px past its chair, whose longest word it could not break */
    expect(effective('live-btn', 'overflow-wrap', false)).toBe('anywhere')
    expect(effective('live-btn', 'min-width', false)).toBe('0')
  })

  it('a chair’s name has a floor in px, so it ellipses rather than vanishes', () => {
    const rule = /\.live-chair-name\s*\{([^}]*)\}/.exec(labCss)?.[1] ?? ''
    expect(rule).toMatch(/min-width:\s*\d+px/)
    expect(rule).toMatch(/text-overflow:\s*ellipsis/)
  })
})

describe('a lost round’s words, row by row: the game server is blamed only where this tab knows its own link was out across the loss', () => {
  /* ⚠️ ONE RULE, ASKED OF EVERY WAY A TAB COMES TO SHOW A LOST ROUND (the docs' table in "Step 6,
     the generic half"). Rounds two to four each fixed one path and the next review found the one
     beside it, so these rows are the table's, not the last finding's. The table arrives over the
     call and the link over the game server, so a tab can see a round played long before its own
     link is in: the toy's link waits LINK_AFTER_MS, then connects, then the door asks. Seeing the
     round 'on' is not knowing the link was in during it */
  const SEATS = [ANN, null, DEE, null]
  const on = (me: string, link: RelayLink, n = 3) =>
    viewOf(me, tableOf(me, SEATS, [ANN, DEE], { n, phase: 'on', starters: SEATS }), { link })
  const lost = (me: string, link: RelayLink, n = 3) =>
    viewOf(
      me,
      tableOf(me, SEATS, [ANN, DEE], {
        n,
        phase: 'over',
        starters: SEATS,
        result: { stopped: 'lost' },
      }),
      { stopped: 'lost', link },
    )
  const off = () => linkOf({ k: 'off' })
  const opening = () =>
    linkOf({
      k: 'opening',
      gen: 1,
      since: performance.now() - 400,
      until: performance.now() + 60_000,
      first: true,
      lostAt: null,
      run: null,
    })
  const door = () =>
    linkOf({
      k: 'door',
      gen: 1,
      sock: 'p1',
      since: performance.now() - 900,
      until: performance.now() + 60_000,
      first: true,
      lostAt: null,
      run: null,
    })
  const doorGaveUp = () => linkOf({ k: 'gave-up', why: 'door' })
  const gaveUpLost = () => linkOf({ k: 'gave-up', why: 'lost' })
  const dropped = () => linkOf({ k: 'lost', lostAt: performance.now() - 500, at: 1e12 })

  it('opened mid-round, the link still off and then opening when the loss lands: no cause named', async () => {
    /* the review's hook probe on e6341cae: a tab opening the toy mid-round rendered `1:on/off`,
       then `1:over/lost/off`, `opening`, `door`, `in`, while every other link was in and the tab
       running the game hid before its first snapshot. It said LOST_ROUND, once, on its own */
    const cy = mount(on(CY, off()))
    const region = listen()
    cy.again(on(CY, opening()))
    cy.again(lost(CY, opening()))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
    await flush()
    expect(region.times(LOST_ROUND)).toBe(0)
    expect(region.times(ROUND_LOST_HERE)).toBe(1)
    region.off()
  })

  it('the hook probe’s own sequence: on with the link off, then lost through off, opening, the door and its giving up', async () => {
    const cy = mount(on(CY, off()))
    const region = listen()
    for (const link of [off(), opening(), door(), doorGaveUp()]) {
      cy.again(lost(CY, link))
      expect(shown()).toContain(ROUND_LOST_HERE)
      expect(shown()).not.toContain(LOST_ROUND)
    }
    await flush()
    expect(region.times(LOST_ROUND)).toBe(0)
    expect(region.times(ROUND_LOST_HERE)).toBe(1)
    region.off()
  })

  it('reloaded mid-round into a door that gives up, never in: no cause named', () => {
    const cy = mount(on(CY, opening()))
    cy.again(on(CY, doorGaveUp()))
    expect(shown()).toContain(DOOR_GAVE_UP)
    cy.again(lost(CY, doorGaveUp()))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
  })

  it('opened mid-round, got in, then dropped before the loss: the game server’s, shown and said once', async () => {
    const cy = mount(on(CY, off()))
    const region = listen()
    cy.again(on(CY, opening()))
    cy.again(on(CY, linkOf(IN)))
    cy.again(on(CY, dropped()))
    cy.again(lost(CY, dropped()))
    expect(shown()).toContain(LOST_ROUND)
    expect(shown()).not.toContain(ROUND_LOST_HERE)
    await flush()
    expect(region.times(LOST_ROUND)).toBe(1)
    expect(region.times(ROUND_LOST_HERE)).toBe(0)
    region.off()
  })

  it('opened mid-round and got in before the loss, in when it lands: no cause named', () => {
    const cy = mount(on(CY, off()))
    cy.again(on(CY, door()))
    cy.again(on(CY, linkOf(IN)))
    cy.again(lost(CY, linkOf(IN)))
    expect(shown()).toContain(ROUND_LOST_HERE)
    expect(shown()).not.toContain(LOST_ROUND)
  })

  it('the round landed under a link already dropping, which then gave up: the captain’s own LOST_ROUND line and the round’s words agree', async () => {
    /* the link was in before the round (the captain could start it only with every starter
       linked) and dropped before this tab drew the round on, so no render showed it 'on' and
       'in'. Its own line already blames the game server for this round (lineOf: a starter whose
       link gave up after a loss), with End round beside it; the round's words must not then name
       no cause, and the region must not say both */
    const ann = mount(viewOf(ANN, tableOf(ANN, SEATS, [DEE], { n: 2, phase: 'over' })))
    const region = listen()
    ann.again(on(ANN, dropped()))
    ann.again(on(ANN, gaveUpLost()))
    expect(shown()).toContain(LOST_ROUND)
    expect(button(END_ROUND)).not.toBeNull()
    ann.again(lost(ANN, gaveUpLost()))
    expect(shown()).toContain(LOST_ROUND)
    expect(shown()).not.toContain(ROUND_LOST_HERE)
    /* the round's end opens the link again (useLiveTable's roundOver): still the game server's */
    ann.again(lost(ANN, opening()))
    expect(shown()).toContain(LOST_ROUND)
    await flush()
    expect(region.times(LOST_ROUND)).toBe(1)
    expect(region.times(ROUND_LOST_HERE)).toBe(0)
    region.off()
  })

  it('the gate shutting under a lost round says the table closed, and nothing more about the round', async () => {
    const cy = mount(on(CY, linkOf(IN)))
    const region = listen()
    cy.again(on(CY, doorGaveUp()))
    cy.again(lost(CY, doorGaveUp()))
    expect(shown()).toContain(LOST_ROUND)
    cy.again({ ...lost(CY, off()), live: false, gateShut: true })
    expect(shown()).toContain(GATE_CLOSED)
    expect(shown()).not.toContain(LOST_ROUND)
    cy.again({ ...viewOf(CY, null, { link: off() }), live: false, gateShut: true })
    expect(shown()).toContain(GATE_CLOSED)
    await flush()
    expect(region.times(LOST_ROUND)).toBe(1)
    expect(region.times(ROUND_LOST_HERE)).toBe(0)
    expect(region.times(GATE_CLOSED)).toBe(1)
    region.off()
  })
})
