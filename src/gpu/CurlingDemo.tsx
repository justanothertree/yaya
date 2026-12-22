import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { CanvasStage } from './CanvasStage'
import {
  BACK,
  CURLING_KEY,
  END_COUNTS,
  HALF_W,
  HOG,
  HOUSE_R,
  ICES,
  LEVELS,
  STEP,
  STONES_EACH,
  STONE_R,
  TEE,
  addStep,
  after,
  choose,
  count,
  deliver,
  drawTo,
  fromButton,
  hitAt,
  inHouse,
  left,
  lineOf,
  moving,
  newGame,
  readSaved,
  settle,
  step,
  throwPlan,
  toThrow,
  totals,
  winner,
  wobble,
  type Game,
  type Level,
  type Plan,
  type Saved,
  type Shot,
  type Spans,
  type Stone,
  type Team,
} from './curling'
import { motionReduced as reduced } from '../ui/motion'
import { useKept } from './kept'
import { MATCH_SPANS, curlingRules, replay, roundShot, type CurlingGame } from './curlingRoom'
import { useLabRoom } from '../lab/social/useLabRoom'
import { CallTable } from '../lab/social/CallTable'
import { tableSeats } from '../lab/social/table'
import { myTurn } from '../lab/social/room'
import { useLabMatch } from '../lab/matches/useLabMatch'
import { MatchBar } from '../lab/matches/MatchBar'
import { MatchChallenge } from '../lab/matches/MatchChallenge'
import { useSignedIn } from '../lab/matches/useSignedIn'
import { otherName } from '../lab/matches/words'

const LEVEL_NAMES: Record<Level, string> = { easy: 'Easy', fair: 'Fair', hard: 'Hard' }
const ICE: Record<
  Saved['ice'],
  { name: string; ice: string; line: string; outer: string; inner: string; pad: string }
> = {
  arena: {
    name: 'Arena',
    ice: '#eef4f8',
    line: '#9fb3c4',
    outer: '#2f6fd1',
    inner: '#d6363c',
    pad: '#ffffff',
  },
  pond: {
    name: 'Pond',
    ice: '#d7e9ef',
    line: '#86a8b5',
    outer: '#2d8a5a',
    inner: '#e0a92a',
    pad: '#eef7f9',
  },
  night: {
    name: 'Night',
    ice: '#16212d',
    line: '#3b5266',
    outer: '#22b7c9',
    inner: '#e0459b',
    pad: '#0e1620',
  },
}
const STONES = ['#f2c230', '#d6363c']
/** how much of the sheet is in view: from just short of the far hog line to past the back line */
const VIEW_L = 8.5
const AIM_LEFT = HOG - 0.3
type Weight = 'draw' | 'hit' | 'peel'
const WEIGHTS: { id: Weight; name: string; speed: number }[] = [
  { id: 'draw', name: 'Draw', speed: 0 },
  { id: 'hit', name: 'Hit', speed: 5.6 },
  { id: 'peel', name: 'Hit hard', speed: 7 },
]
const shotFor = (mark: { x: number; y: number }, spin: 1 | -1, weight: Weight): Shot =>
  weight === 'draw'
    ? drawTo(mark, spin)
    : hitAt(mark, spin, WEIGHTS.find((w) => w.id === weight)!.speed)
const clampMark = (m: { x: number; y: number }) => ({
  x: Math.max(-HALF_W + 0.25, Math.min(HALF_W - 0.25, m.x)),
  y: Math.max(HOG + 0.3, Math.min(BACK - 0.05, m.y)),
})
/** the lie in words, for the line and for a screen reader */
function lieWords(stones: readonly Stone[], names?: [string, string]): string {
  const c = count(stones)
  const near = stones.filter(inHouse).sort((a, b) => fromButton(a) - fromButton(b))[0]
  if (c.team === null) return 'Nothing in the house.'
  if (names) {
    // in a call: whoever sits on the side, by name, or "You"
    const n = names[c.team]
    return `${n} ${n === 'You' ? 'lie' : 'lies'} ${c.points} — the best stone ${fromButton(near).toFixed(1)} m from the button.`
  }
  const who = c.team === 0 ? 'You lie' : 'The computer lies'
  return `${who} ${c.points} — ${c.team === 0 ? 'your' : 'its'} best stone ${fromButton(near).toFixed(1)} m from the button.`
}
/** 'call': the room shared with friends in your call (src/lab/social/useLabRoom.ts) */
type Mode = 'bot' | 'call'
type Live = {
  stones: Stone[]
  thrown: Stone
  knocked: Set<Stone>
  by: Team
  /** a stone of yours, slid here: swept by your hand, and the steps it was swept on kept */
  mine?: boolean
  /** steps slid so far, and the swept ones, for sending a throw to the call */
  k?: number
  /** time not yet slid: less than a step, carried to the next frame */
  acc?: number
  spans?: Spans
  /** in a match, the most sweeps this throw may carry (curlingRoom.ts's MATCH_SPANS) */
  cap?: number
  shot?: Shot
  /** a slide played back from the call, and what to do when it has come to rest */
  done?: () => void
  /** the computer's stones play back a slide worked out in advance */
  frames?: Stone[][]
  t: number
  final?: Stone[]
}

export function CurlingDemo() {
  const [saved, setSaved] = useKept(CURLING_KEY, readSaved)
  const [level, setLevel] = useState<Level>(saved.level)
  // the computer has the hammer in your first game, so you throw first; after that it alternates
  const [game, setGame] = useState<Game>(() => newGame(saved.ends, 1))
  /** the stones as they lie, between throws; the ice is shown from this */
  const [lie, setLie] = useState<Stone[]>([])
  const [mark, setMark] = useState({ x: 0, y: TEE })
  const [spin, setSpin] = useState<1 | -1>(1)
  const [weight, setWeight] = useState<Weight>('draw')
  const [busy, setBusy] = useState(false)
  const [sliding, setSliding] = useState(false)
  const [sweeping, setSweeping] = useState(false)
  const [line, setLine] = useState(
    'The computer has the hammer — the last stone of each end until someone scores — so you throw first. Tap the ice where you want your stone to stop, choose which way it turns, and throw. Hold Sweep while it slides to carry it further and straighter.',
  )
  const gameRef = useRef(game)
  gameRef.current = game
  const lieRef = useRef(lie)
  lieRef.current = lie
  /** what the frame draws the aim from — set below, once whose turn it is is known */
  const aimRef = useRef({ mark, spin, weight, yourTurn: false })
  const savedRef = useRef(saved)
  savedRef.current = saved
  const live = useRef<Live | null>(null)
  const sweepRef = useRef(false)
  const cam = useRef(AIM_LEFT)
  const timers = useRef<number[]>([])
  const drag = useRef(false)
  const recorded = useRef(false)
  const firstHammer = useRef<Team>(1)
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), [])
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms))
  const setSweep = (on: boolean) => {
    sweepRef.current = on
    setSweeping(on)
  }

  /* ── a match by turns, when the address names one (src/lab/matches/useLabMatch.ts). It takes
     the ice over whatever else was showing; leaving it puts the toy back as it was.
     ⚠️ A THROW IS SENT WHEN ITS STONE COMES TO REST, with no Undo. Sweeping is done live, so the
     thrower has watched the stone stop before it is a move at all; a take-back then would let it
     be thrown again until it lay well. Throw is the choosing: the hook's `commit` sends it. */
  const lm = useLabMatch('curling', { preview: false })
  const inMatch = !!lm.id
  const signedIn = useSignedIn()
  const matchGame = inMatch ? (lm.shown as CurlingGame | null) : null

  /* ── the call's room: seat 0 yellow and first, seat 1 red with the hammer; it travels as throws */
  const [mode, setMode] = useState<Mode>('bot')
  const lab = useLabRoom('curling', curlingRules)
  const words = tableSeats(lab, curlingRules)
  const room = mode === 'call' && !inMatch ? lab.room : null
  /** shared with somebody, in a call or a match: the throws arrive and slide, the line is theirs */
  const shared = !!room || inMatch
  /** a throw of mine sent to the call, whose slide I have already watched here */
  const sent = useRef(false)
  const yourTurn = inMatch
    ? lm.canPlay && !busy && !game.over
    : room
      ? lab.live && myTurn(curlingRules, room) && !busy && !game.over
      : mode === 'bot' && !busy && !game.over && toThrow(game) === 0
  aimRef.current = { mark, spin, weight, yourTurn }
  const callName = (t: Team) =>
    inMatch && lm.view
      ? lm.view.mode === 'together'
        ? t === 1
          ? 'The computer'
          : 'You'
        : t === lm.view.you
          ? 'You'
          : otherName(lm.view)
      : !room
        ? ''
        : room.mode === 'together'
          ? t === 1
            ? 'The computer'
            : words.mySeat !== null
              ? 'You'
              : 'The team'
          : words.who(room.seats[t])
  const names = (): [string, string] | undefined =>
    shared ? [callName(0), callName(1)] : undefined
  const [youTotal, itTotal] = totals(game)
  const endNo = game.scores.length + 1

  /** a stone has come to rest: the next throw, or the end scored, or the game over */
  const rested = (stones: Stone[], by: Team) => {
    const lv = live.current
    if (shared && lv?.mine && lv.shot) {
      // the host or the server slides it again with the same sweep, and it comes back to all
      live.current = null
      setSliding(false)
      setSweep(false)
      setLie(stones)
      sent.current = true
      const t = { shot: lv.shot, sweeps: lv.spans ?? [] }
      if (!inMatch) lab.act({ t: 'move', move: t })
      else if (!lm.commit(t)) {
        // not a throw the match takes: the ice goes back to how the server has it
        sent.current = false
        if (matchGame) showGame(matchGame)
        setBusy(false)
      }
      return
    }
    live.current = null
    setSliding(false)
    setSweep(false)
    setLie(stones)
    const g = gameRef.current
    const r = after(g, stones)
    // a throw that leaves its side no more stones in play than before went out, or took its own
    const mine = (xs: readonly Stone[]) => xs.filter((x) => x.team === by).length
    const gone =
      mine(stones) <= mine(g.stones) ? `${by === 0 ? 'Your' : 'Its'} stone is out of play. ` : ''
    const said = gone + lieWords(stones)
    if (!r.ended) {
      setGame(r.game)
      if (toThrow(r.game) === 1) {
        setLine(`${said} The computer is reading the ice…`)
        computer(r.game)
      } else {
        setLine(`${said} Your stone — ${left(r.game, 0)} to come.`)
        setBusy(false)
      }
      return
    }
    const e = r.ended
    const endWords =
      e.team === null
        ? `A blank end — ${g.hammer === 0 ? 'you keep' : 'the computer keeps'} the hammer.`
        : e.team === 0
          ? `You score ${e.points} in end ${r.game.scores.length}.`
          : `The computer scores ${e.points} in end ${r.game.scores.length}.`
    if (r.game.over) {
      setGame(r.game)
      const w = winner(r.game)
      const [a, b] = totals(r.game)
      if (!recorded.current) {
        recorded.current = true
        const best = Math.max(0, ...r.game.scores.map((s) => s[0]))
        setSaved((s) => {
          const t = s.record[level]
          return {
            ...s,
            record: {
              ...s.record,
              [level]: {
                won: t.won + (w === 0 ? 1 : 0),
                lost: t.lost + (w === 1 ? 1 : 0),
                drawn: t.drawn + (w === 'draw' ? 1 : 0),
                bestEnd: Math.max(t.bestEnd, best),
              },
            },
          }
        })
      }
      setLine(
        `${endWords} ${w === 0 ? `🏆 You win ${a}–${b}!` : w === 1 ? `The computer wins ${b}–${a}.` : `Level at ${a}–${b} after the extra end: a draw.`}`,
      )
      setBusy(false)
      return
    }
    const extra = r.game.scores.length >= r.game.ends ? ' Level — one extra end.' : ''
    setLine(`${endWords}${extra} The stones come off…`)
    later(reduced() ? 1400 : 2200, () => {
      setLie([])
      setGame(r.game)
      if (toThrow(r.game) === 1) {
        setLine(`End ${r.game.scores.length + 1}: the computer throws first.`)
        computer(r.game)
      } else {
        setLine(
          `End ${r.game.scores.length + 1}: you throw first; the computer has the hammer.${extra}`,
        )
        setBusy(false)
      }
    })
  }
  const restedRef = useRef(rested)
  restedRef.current = rested

  const KIND_WORDS: Record<Plan['kind'], string> = {
    draw: 'draws into the house',
    guard: 'puts up a guard',
    hit: 'throws a hit',
  }
  const computer = (g: Game) => {
    setBusy(true)
    later(reduced() ? 300 : 800, () => {
      const last = g.thrown === STONES_EACH * 2 - 1
      const plan = choose(g.stones, 1, level, last, Math.random)
      const r = throwPlan(g.stones, plan, 1, level, Math.random, !reduced())
      setLine(`The computer ${KIND_WORDS[plan.kind]}…`)
      if (reduced()) later(300, () => restedRef.current(r.stones, 1))
      else {
        live.current = {
          stones: r.frames[0] ?? r.stones,
          thrown: r.frames[0]?.[r.frames[0].length - 1] ?? r.stones[0],
          knocked: new Set(),
          by: 1,
          frames: r.frames,
          t: 0,
          final: r.stones,
        }
      }
    })
  }

  const throwIt = () => {
    if (!yourTurn) return
    const planned = shotFor(mark, spin, weight)
    // your hand strays as much as Fair's does, and on average a touch light — about 40cm short of a
    // draw to the button — as a curler throws, so that sweeping is how a stone is brought home
    const w = wobble(planned, 'fair', Math.random)
    const thrown = { ...w, speed: w.speed * 0.985 }
    // a match keeps a throw's numbers to four places, so the stone slides here as it will there
    const shot = inMatch ? roundShot(thrown) : thrown
    const team = shared ? toThrow(game) : 0
    const stones = deliver(game.stones, shot, team)
    live.current = {
      stones,
      thrown: stones[stones.length - 1],
      knocked: new Set(),
      by: team,
      mine: true,
      k: 0,
      spans: [],
      cap: inMatch ? MATCH_SPANS : undefined,
      shot,
      t: 0,
    }
    setBusy(true)
    setSliding(true)
    setLine('Away it goes — hold Sweep to carry it further and straighter.')
  }

  const start = (lv: Level = saved.level, ends = saved.ends) => {
    timers.current.forEach((t) => window.clearTimeout(t))
    timers.current = []
    live.current = null
    recorded.current = false
    setSliding(false)
    setSweep(false)
    setLevel(lv)
    setLie([])
    setBusy(false)
    setMark({ x: 0, y: TEE })
    setWeight('draw')
    // the first end's hammer goes to each side in turn, game by game
    firstHammer.current = firstHammer.current === 1 ? 0 : 1
    const g = newGame(ends, firstHammer.current)
    setGame(g)
    if (g.hammer === 1) setLine('A new game, and the computer has the hammer: you throw first.')
    else {
      setLine('A new game. You have the hammer, so the computer throws first.')
      computer(g)
    }
  }

  /* ── the call's throws, shown as they arrive: each slid in turn, then the stones as they lie */
  const seen = useRef<number | null>(null)
  const queue = useRef<CurlingGame[]>([])
  const [said, setSaid] = useState('')
  /** what a throw did, in words: the lie it left, and the end it closed */
  const throwWords = (cg: CurlingGame) => {
    const l = cg.last!
    const n = names()
    const e = l.ended
    if (!e) return lieWords(l.stones, n)
    const end = cg.g.scores.length
    const ends =
      e.team === null
        ? 'A blank end — the hammer stays where it was.'
        : `${callName(e.team)} ${callName(e.team) === 'You' ? 'score' : 'scores'} ${e.points} in end ${end}.`
    const extra = !cg.g.over && end >= cg.g.ends ? ' Level — one extra end.' : ''
    return `${ends}${extra}`
  }
  /** the stones to show between throws: a closed end's, until the next end's first stone */
  const showGame = (cg: CurlingGame) => {
    setGame(cg.g)
    setLie(cg.last?.ended ? cg.last.stones : cg.g.stones)
  }
  const playNext = () => {
    const cg = queue.current.shift()
    if (!cg) return setBusy(false)
    const l = cg.last!
    const done = () => {
      live.current = null
      showGame(cg)
      setSaid(throwWords(cg))
      playNext()
    }
    setBusy(true)
    if (reduced() || !l.frames.length) {
      setLie(l.before)
      later(300, done)
      return
    }
    live.current = {
      stones: l.frames[0],
      thrown: l.frames[0][l.frames[0].length - 1],
      knocked: new Set(),
      by: l.by,
      frames: l.frames,
      t: 0,
      done,
    }
    setSliding(false)
  }
  const callGame = matchGame ?? room?.game
  useEffect(() => {
    if (!callGame) {
      // nothing shared yet (a match still waiting for its friend): nothing of the last one is said
      seen.current = null
      queue.current = []
      setSaid('')
      return
    }
    const n = callGame.throws.length
    if (seen.current === n) return
    const from = seen.current
    const more = from === null ? 0 : n - from
    // a match together comes back with the computer's throw — or two, across the end — after mine
    if (more >= 2 && more <= 4 && !!callGame.last) {
      seen.current = n
      // my own throw I watched slide here; theirs are replayed from the throws and slid in turn
      const mineFirst = sent.current
      sent.current = false
      for (let k = from! + (mineFirst ? 2 : 1); k < n; k++) {
        const cg = replay(callGame.throws.slice(0, k))
        if (cg?.last) queue.current.push(cg)
      }
      queue.current.push(callGame)
      if (!live.current) playNext()
      return
    }
    const next1 = more === 1 && !!callGame.last
    seen.current = n
    if (next1 && sent.current) {
      // my own throw coming back: I watched it slide here already
      sent.current = false
      showGame(callGame)
      setSaid(throwWords(callGame))
      if (!show()) setBusy(false)
      return
    }
    if (!next1) {
      // a new game, or one joined part way: the stones as they lie, nothing to slide
      queue.current = []
      live.current = null
      sent.current = false
      showGame(callGame)
      setSaid('')
      setBusy(false)
      setSliding(false)
      return
    }
    queue.current.push(callGame)
    if (!live.current) playNext()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new game state is the only cue
  }, [callGame])
  /* a throw the server would not take (somebody moved first): the ice goes back to how it is */
  useEffect(() => {
    if (!lm.error || !sent.current) return
    sent.current = false
    live.current = null
    if (matchGame) showGame(matchGame)
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the refusal is the only cue
  }, [lm.error])

  /* leaving a match, the toy starts afresh rather than playing on from somebody else's ice */
  const wasInMatch = useRef(inMatch)
  useEffect(() => {
    if (wasInMatch.current && !inMatch) {
      stopHere()
      setMode('bot')
      start()
    }
    wasInMatch.current = inMatch
    // only leaving the match starts a game
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMatch])

  /** whether a slide is being played back from the call */
  const show = () => !!live.current?.done

  const stopHere = () => {
    timers.current.forEach((t) => window.clearTimeout(t))
    timers.current = []
    live.current = null
    queue.current = []
    seen.current = null
    sent.current = false
    setSliding(false)
    setSweep(false)
    setBusy(false)
  }

  /**
   * ⚠️ A SEATED PLAYER LEFT ALONE carries on against the computer from the ice as it lies, as
   * the yellow stones, the computer red — the sides swapped round for a player who was red — or
   * starts a new game if that one was over.
   */
  const carryOn = () => {
    const r = room ?? lab.room
    const mine: Team = r?.mode === 'versus' && words.mySeat === 1 ? 1 : 0
    stopHere()
    setMode('bot')
    if (!r || r.game.g.over) return start()
    const g0 = r.game.g
    const g: Game =
      mine === 0
        ? g0
        : {
            ...g0,
            scores: g0.scores.map(([a, b]) => [b, a]),
            hammer: g0.hammer === 0 ? 1 : 0,
            stones: g0.stones.map((st) => ({ ...st, team: st.team === 0 ? 1 : 0 })),
          }
    recorded.current = false
    setGame(g)
    setLie(g.stones)
    if (toThrow(g) === 1) {
      setLine('Carrying on against the computer, which throws next…')
      computer(g)
    } else setLine(`Carrying on against the computer. Your stone — ${left(g, 0)} to come.`)
  }

  /* -------------------------------------------------------------------- the ice by hand */

  const toIce = (e: PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget
    const r = c.getBoundingClientRect()
    const s = r.width / VIEW_L
    return { y: cam.current + (e.clientX - r.left) / s, x: (e.clientY - r.top - r.height / 2) / s }
  }
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!yourTurn) return
    drag.current = true
    setMark(clampMark(toIce(e)))
  }
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (drag.current && yourTurn) setMark(clampMark(toIce(e)))
  }
  const onUp = () => {
    drag.current = false
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ' && sliding) {
      if (!e.repeat || sweepRef.current) setSweep(true)
    } else if (!yourTurn) return
    else {
      const d = e.shiftKey ? 0.02 : 0.1
      if (e.key === 'ArrowLeft') setMark((m) => clampMark({ ...m, y: m.y - d }))
      else if (e.key === 'ArrowRight') setMark((m) => clampMark({ ...m, y: m.y + d }))
      else if (e.key === 'ArrowUp') setMark((m) => clampMark({ ...m, x: m.x - d }))
      else if (e.key === 'ArrowDown') setMark((m) => clampMark({ ...m, x: m.x + d }))
      else if (e.key === 't' || e.key === 'T') setSpin((s) => (s === 1 ? -1 : 1))
      else if (e.key === 'w' || e.key === 'W')
        setWeight((w) => WEIGHTS[(WEIGHTS.findIndex((x) => x.id === w) + 1) % WEIGHTS.length].id)
      else if ((e.key === ' ' && !e.repeat) || e.key === 'Enter') throwIt()
      else return
    }
    e.preventDefault()
    e.stopPropagation()
  }
  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ') setSweep(false)
  }

  const rec = saved.record[saved.level]
  const untouched = game.thrown === 0 && game.scores.length === 0 && !busy
  const stonesLeft = (t: Team) => (game.over ? 0 : left(game, t))
  const pips = (t: Team) =>
    Array.from({ length: STONES_EACH }, (_, i) => (i < stonesLeft(t) ? '●' : '○')).join('')

  return (
    <div className={`lab-keys cu-room is-${saved.ice}`}>
      {inMatch && <MatchBar lm={lm} sides={['yellow', 'red']} />}
      {!inMatch && (
        <div className="lab-controls">
          {(lab.live || mode === 'call') && (
            <div className="lab-group" role="group" aria-label="Opponent">
              <button
                className="btn btn-ghost"
                aria-pressed={mode === 'bot'}
                onClick={() => {
                  if (mode === 'bot') return
                  stopHere()
                  setMode('bot')
                  start()
                }}
              >
                Against the computer
              </button>
              <button
                className="btn btn-ghost"
                aria-pressed={mode === 'call'}
                onClick={() => {
                  stopHere()
                  setMode('call')
                }}
              >
                👥 With the call
              </button>
            </div>
          )}
          {mode === 'bot' && (
            <>
              <div className="lab-group" role="group" aria-label="How well the computer throws">
                {LEVELS.map((l) => (
                  <button
                    key={l}
                    className="btn btn-ghost"
                    aria-pressed={saved.level === l}
                    onClick={() => {
                      setSaved((s) => ({ ...s, level: l }))
                      if (untouched || game.over) start(l)
                    }}
                  >
                    {LEVEL_NAMES[l]}
                  </button>
                ))}
              </div>
              <div className="lab-group" role="group" aria-label="How many ends">
                {END_COUNTS.map((n) => (
                  <button
                    key={n}
                    className="btn btn-ghost"
                    aria-pressed={saved.ends === n}
                    onClick={() => {
                      setSaved((s) => ({ ...s, ends: n }))
                      if (untouched || game.over) start(saved.level, n)
                    }}
                  >
                    {n} ends
                  </button>
                ))}
              </div>
              <button className="btn btn-ghost" onClick={() => start()}>
                ↻ New game
              </button>
              {signedIn && <MatchChallenge demo="curling" settings={{}} levelNames={LEVEL_NAMES} />}
            </>
          )}
        </div>
      )}
      {mode === 'call' && !inMatch && (
        <CallTable
          table={lab}
          rules={curlingRules}
          sides={['yellow', 'red']}
          ink={[STONES[0], STONES[1]]}
          levelNames={LEVEL_NAMES}
          score={(cg) => {
            const [a, b] = totals(cg.g)
            return `, ${Math.max(a, b)}–${Math.min(a, b)}`
          }}
          onCarryOn={carryOn}
        />
      )}
      <div className="dice-scores">
        {([0, 1] as Team[]).map((t) => (
          <div key={t} className={`dice-score${!game.over && toThrow(game) === t ? ' is-up' : ''}`}>
            <span>
              <span className="cu-dot" style={{ background: STONES[t] }} aria-hidden />
              {shared ? callName(t) : t === 0 ? 'You' : `The computer · ${LEVEL_NAMES[level]}`}
              {game.hammer === t && !game.over ? ' · hammer' : ''}
            </span>
            <strong>{t === 0 ? youTotal : itTotal}</strong>
            <span className="muted" aria-label={`${stonesLeft(t)} stones to come this end`}>
              {pips(t)}
            </span>
          </div>
        ))}
        <div className="dice-score">
          <span>End</span>
          <strong>
            {game.over ? '—' : endNo > game.ends ? 'Extra' : `${endNo} of ${game.ends}`}
          </strong>
          <span className="muted">
            {game.scores.map((s) => `${s[0]}–${s[1]}`).join(' · ') || 'no ends yet'}
          </span>
        </div>
      </div>
      {shared || mode === 'call' ? (
        said && (
          <p className="muted cu-said" aria-live="polite">
            {said}
          </p>
        )
      ) : (
        <p className="mc-line" aria-live="polite">
          {line}
        </p>
      )}

      <div
        className="cu-wrap"
        tabIndex={0}
        role="group"
        aria-label="The sheet, the house on the right. Tap or drag on the ice to mark where your stone should stop. Keys: arrows move the mark, T changes the turn, W the weight, Enter throws, and Space throws or, while it slides, sweeps for as long as it is held."
        onKeyDown={onKey}
        onKeyUp={onKeyUp}
        onBlur={() => setSweep(false)}
      >
        <CanvasStage
          className="cu-stage"
          label={`The house. ${lieWords(lie, names())}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          make={(ctx, c) => {
            let last = ''
            return {
              frame: (dt) => {
                const lv = live.current
                // advance whatever is sliding
                if (lv) {
                  if (lv.frames) {
                    lv.t += dt * 60
                    const i = Math.min(lv.frames.length - 1, Math.floor(lv.t))
                    lv.stones = lv.frames[i]
                    const by = lv.stones.filter((s) => s.team === lv.by)
                    lv.thrown = by[by.length - 1] ?? lv.thrown
                    if (lv.t >= lv.frames.length - 1) {
                      if (lv.done) lv.done()
                      else restedRef.current(lv.final ?? lv.stones, 1)
                    }
                  } else {
                    /* ⚠️ THE REMAINDER IS CARRIED, so a slide takes the same seconds on any screen.
                       It was `Math.round(dt / STEP)` steps a frame with the rest thrown away: 1 at
                       90 Hz (1.33 rounded), so the same throw slid for 8.33 s where 60 Hz took
                       6.25, and 1 at 144 Hz (0.83), 5.21 s. Where it stopped was the same — the
                       slide is counted in steps — but not the time there was to sweep it. */
                    lv.acc = (lv.acc ?? 0) + dt
                    for (let k = 0; k < 30 && lv.acc >= STEP && moving(lv.stones); k++) {
                      lv.acc -= STEP
                      const last = lv.spans?.[lv.spans.length - 1]
                      // in a match the sweepers are spent after MATCH_SPANS sweeps: a new one
                      // does not start, so the throw sent is the one that slid here
                      const spent =
                        lv.cap !== undefined &&
                        (lv.spans?.length ?? 0) >= lv.cap &&
                        last?.[1] !== (lv.k ?? 0)
                      const sw =
                        sweepRef.current && !spent && lv.stones.includes(lv.thrown)
                          ? lv.thrown
                          : null
                      // the steps swept are kept, so the call can slide this stone again exactly
                      if (sw && lv.spans) addStep(lv.spans, lv.k ?? 0)
                      lv.k = (lv.k ?? 0) + 1
                      lv.stones = step(lv.stones, sw, STEP, lv.knocked)
                    }
                    if (!moving(lv.stones)) {
                      for (const s of lv.stones) {
                        s.vx = 0
                        s.vy = 0
                      }
                      restedRef.current(
                        settle(lv.stones, lv.thrown, lv.knocked.has(lv.thrown)),
                        lv.by,
                      )
                    }
                  }
                }
                const now = live.current
                // the view follows a sliding stone down the sheet, unless motion is to be kept down
                const want =
                  now && !reduced() && now.stones.includes(now.thrown)
                    ? Math.max(0, Math.min(AIM_LEFT, now.thrown.y - 2.5))
                    : AIM_LEFT
                cam.current = reduced()
                  ? AIM_LEFT
                  : cam.current + (want - cam.current) * Math.min(1, dt * 7 || 1)
                if (Math.abs(cam.current - want) < 0.002) cam.current = want
                const sv = savedRef.current
                const a = aimRef.current
                const stones = now ? now.stones : lieRef.current
                // every stone's side too: carrying on from red turns them all round, moving none
                const key = `${c.width}x${c.height}|${sv.ice}|${sv.line}|${a.mark.x},${a.mark.y},${a.spin},${a.weight},${a.yourTurn}|${cam.current.toFixed(3)}|${sweepRef.current}|${stones.map((s) => `${s.team}:${s.x.toFixed(3)},${s.y.toFixed(3)}`).join(';')}`
                if (key === last) return
                last = key
                const w = c.width
                const h = c.height
                const s = w / VIEW_L
                const X = (y: number) => (y - cam.current) * s
                const Y = (x: number) => h / 2 + x * s
                const L = ICE[sv.ice]
                ctx.setTransform(1, 0, 0, 1, 0, 0)
                ctx.fillStyle = L.ice
                ctx.fillRect(0, 0, w, h)
                // the house
                for (const [r, col] of [
                  [HOUSE_R, L.outer],
                  [1.22, L.pad],
                  [0.61, L.inner],
                  [0.15, L.pad],
                ] as const) {
                  ctx.fillStyle = col
                  ctx.beginPath()
                  ctx.arc(X(TEE), Y(0), r * s, 0, Math.PI * 2)
                  ctx.fill()
                }
                // the lines: centre, tee, hog and back
                ctx.strokeStyle = L.line
                ctx.lineWidth = Math.max(1, s * 0.025)
                ctx.beginPath()
                ctx.moveTo(X(Math.max(0, cam.current)), Y(0))
                ctx.lineTo(X(BACK + 0.6), Y(0))
                for (const y of [TEE, BACK]) {
                  ctx.moveTo(X(y), 0)
                  ctx.lineTo(X(y), h)
                }
                ctx.stroke()
                ctx.strokeStyle = '#c0392b'
                ctx.lineWidth = Math.max(2, s * 0.05)
                ctx.beginPath()
                ctx.moveTo(X(HOG), 0)
                ctx.lineTo(X(HOG), h)
                ctx.stroke()
                /* where you are aiming, and where it would rest on an empty sheet — drawn when the
                   mark can be moved, which is your turn. ⚠️ NOT `toThrow(game) === 0`: that was
                   the solo toy's rule (you are always yellow there), and a match or a call keeps
                   its seats as they are, so the player in red aimed blind on every turn of theirs
                   and on yellow's saw a mark that was not theirs. */
                if (a.yourTurn) {
                  const shot = shotFor(a.mark, a.spin, a.weight)
                  if (sv.line) {
                    const pts = lineOf(shot)
                    ctx.strokeStyle = 'rgba(40, 60, 90, 0.45)'
                    if (sv.ice === 'night') ctx.strokeStyle = 'rgba(200, 230, 255, 0.45)'
                    ctx.setLineDash([s * 0.12, s * 0.12])
                    ctx.lineWidth = Math.max(1.5, s * 0.03)
                    ctx.beginPath()
                    pts.forEach((p, i) =>
                      i ? ctx.lineTo(X(p.y), Y(p.x)) : ctx.moveTo(X(p.y), Y(p.x)),
                    )
                    ctx.stroke()
                    ctx.setLineDash([])
                  }
                  // the mark: a broom head where the skip holds it
                  const mx = X(a.mark.y)
                  const my = Y(a.mark.x)
                  ctx.strokeStyle = sv.ice === 'night' ? '#fff' : '#1b2a3a'
                  ctx.lineWidth = Math.max(2, s * 0.04)
                  ctx.beginPath()
                  ctx.arc(mx, my, STONE_R * s * 1.15, 0, Math.PI * 2)
                  ctx.moveTo(mx - STONE_R * s * 1.8, my)
                  ctx.lineTo(mx + STONE_R * s * 1.8, my)
                  ctx.moveTo(mx, my - STONE_R * s * 1.8)
                  ctx.lineTo(mx, my + STONE_R * s * 1.8)
                  ctx.stroke()
                }
                // the stones
                for (const st of stones) {
                  const x = X(st.y)
                  const y = Y(st.x)
                  if (x < -s || x > w + s) continue
                  ctx.fillStyle = '#8e969e'
                  ctx.beginPath()
                  ctx.arc(x, y, STONE_R * s, 0, Math.PI * 2)
                  ctx.fill()
                  ctx.fillStyle = STONES[st.team]
                  ctx.beginPath()
                  ctx.arc(x, y, STONE_R * s * 0.66, 0, Math.PI * 2)
                  ctx.fill()
                  ctx.strokeStyle = 'rgba(0,0,0,0.35)'
                  ctx.lineWidth = Math.max(1, s * 0.012)
                  ctx.beginPath()
                  ctx.arc(x, y, STONE_R * s, 0, Math.PI * 2)
                  ctx.stroke()
                }
                // the sweepers' brooms, just ahead of your stone
                if (now && now.mine && sweepRef.current && now.stones.includes(now.thrown)) {
                  const x = X(now.thrown.y + 0.5)
                  const y = Y(now.thrown.x)
                  ctx.strokeStyle = sv.ice === 'night' ? '#fff' : '#1b2a3a'
                  ctx.lineWidth = Math.max(2, s * 0.05)
                  const wig = reduced() ? 0 : Math.sin(performance.now() / 45) * s * 0.06
                  ctx.beginPath()
                  ctx.moveTo(x + wig, y - STONE_R * s * 1.4)
                  ctx.lineTo(x + wig, y - STONE_R * s * 0.3)
                  ctx.moveTo(x - wig, y + STONE_R * s * 0.3)
                  ctx.lineTo(x - wig, y + STONE_R * s * 1.4)
                  ctx.stroke()
                  last = ''
                }
                // a stone still on its way, before the view reaches it
                if (now && now.stones.includes(now.thrown) && X(now.thrown.y) < 0) {
                  const y = Y(now.thrown.x)
                  ctx.fillStyle = STONES[now.thrown.team]
                  ctx.beginPath()
                  ctx.moveTo(4, y)
                  ctx.lineTo(4 + s * 0.3, y - s * 0.15)
                  ctx.lineTo(4 + s * 0.3, y + s * 0.15)
                  ctx.fill()
                }
              },
            }
          }}
        />
      </div>

      <div className="lab-controls cu-aim">
        <span className="cu-set" role="group" aria-label="Which way it turns">
          <button
            className="btn btn-ghost"
            aria-pressed={spin === -1}
            disabled={!yourTurn}
            onClick={() => setSpin(-1)}
          >
            ↺ Curls up
          </button>
          <button
            className="btn btn-ghost"
            aria-pressed={spin === 1}
            disabled={!yourTurn}
            onClick={() => setSpin(1)}
          >
            ↻ Curls down
          </button>
        </span>
        <span className="cu-set" role="group" aria-label="Weight">
          {WEIGHTS.map((wt) => (
            <button
              key={wt.id}
              className="btn btn-ghost"
              aria-pressed={weight === wt.id}
              disabled={!yourTurn}
              onClick={() => setWeight(wt.id)}
            >
              {wt.name}
            </button>
          ))}
        </span>
        {sliding ? (
          <button
            className={`btn cu-go${sweeping ? ' is-held' : ''}`}
            onPointerDown={(e) => {
              setSweep(true)
              try {
                e.currentTarget.setPointerCapture(e.pointerId)
              } catch {
                /* a pointer the browser no longer has: the sweep still holds until it lifts */
              }
            }}
            onPointerUp={() => setSweep(false)}
            onPointerCancel={() => setSweep(false)}
            onLostPointerCapture={() => setSweep(false)}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setSweep(true)
            }}
            onKeyUp={(e) => {
              if (e.key === 'Enter') setSweep(false)
            }}
          >
            🧹 {sweeping ? 'Sweeping!' : 'Hold to sweep'}
          </button>
        ) : (
          <button className="btn cu-go" disabled={!yourTurn} onClick={throwIt}>
            🥌 Throw
          </button>
        )}
      </div>

      {mode === 'bot' && !inMatch && (
        <p className="sun-reading">
          <span className="muted">
            {LEVEL_NAMES[saved.level]}: won {rec.won}, lost {rec.lost}
            {rec.drawn ? `, drawn ${rec.drawn}` : ''}
            {rec.bestEnd ? ` · your best end ${rec.bestEnd}` : ''}
          </span>
        </p>
      )}
      <div className="fw-panel">
        <section aria-label="Look">
          <h3 className="fw-h">Ice</h3>
          <div className="lab-controls" role="group" aria-label="Which ice">
            {ICES.map((i) => (
              <button
                key={i}
                className="btn btn-ghost"
                aria-pressed={saved.ice === i}
                onClick={() => setSaved((s) => ({ ...s, ice: i }))}
              >
                {ICE[i].name}
              </button>
            ))}
            <button
              className="btn btn-ghost"
              aria-pressed={saved.line}
              onClick={() => setSaved((s) => ({ ...s, line: !s.line }))}
            >
              Show the line
            </button>
          </div>
        </section>
      </div>
      <p className="muted lab-hint">
        Mark where you want your stone to come to rest — tap or drag on the ice — choose which way
        it turns and how hard, and throw. A turning stone curls, most as it slows. Your hand is not
        perfect: a stone can come up short, and holding Sweep while it slides carries it further and
        keeps it straighter, but nothing brings back a stone thrown too hard. A Hit is thrown at the
        mark to knock out whatever is there. A stone that stops short of the red hog line comes off,
        unless it touched another. When all eight are thrown, the side nearest the button scores one
        for each stone nearer than the other side’s best, and the other side takes the hammer — the
        last stone — next end. In a call, 👥 With the call puts a friend on the red stones, or the
        two of you on yellow taking turns against the computer; you sweep your own stones, and
        everybody sees each one slide just as it slid for whoever threw it. A game in a call is four
        ends.
      </p>
    </div>
  )
}
