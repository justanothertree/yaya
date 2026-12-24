import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { CopyLink } from '../lab/CopyLink'
import { DraftOffer } from '../drafts/DraftOffer'
import { useKeptDraft } from '../drafts/useKeptDraft'
import { hashParam, here } from '../lab/links'
import { CanvasStage } from './CanvasStage'
import {
  BALL,
  COURSE,
  CUP,
  H,
  LEVELS,
  MAX_HOLES,
  PICK_UP,
  PUTT_KEY,
  THEMES,
  W,
  pack,
  playHole,
  readHole,
  readHoleDraft,
  readSaved,
  roll,
  writeHole,
  type Hole,
  type HoleDraft,
  type Level,
  type Pt,
  type Saved,
} from './putt'
import { motionReduced as reduced } from '../ui/motion'
import { useKept, writeKept } from './kept'
import { puttRules, replay, totals, type PuttGame } from './puttRoom'
import { useLabRoom } from '../lab/social/useLabRoom'
import { CallTable } from '../lab/social/CallTable'
import { tableSeats } from '../lab/social/table'
import { myTurn } from '../lab/social/room'
import { useLabMatch } from '../lab/matches/useLabMatch'
import { MatchBar, MatchSend } from '../lab/matches/MatchBar'
import { MatchChallenge } from '../lab/matches/MatchChallenge'
import { useSignedIn } from '../lab/matches/useSignedIn'
import { otherName } from '../lab/matches/words'

const LEVEL_NAMES: Record<Level, string> = { easy: 'Easy', fair: 'Fair', hard: 'Hard' }
type Theme = Saved['theme']
const LOOK: Record<
  Theme,
  {
    name: string
    grass: [string, string]
    wall: string
    edge: string
    sand: string
    water: string
    you: string
    cpu: string
    flag: string
  }
> = {
  links: {
    name: 'Links',
    grass: ['#5fb04a', '#57a643'],
    wall: '#7a4a24',
    edge: '#4a2a12',
    sand: '#e8d29a',
    water: '#3d8fd1',
    you: '#ffffff',
    cpu: '#ffcf33',
    flag: '#e5484d',
  },
  night: {
    name: 'Night',
    grass: ['#1d3b4f', '#1a3546'],
    wall: '#0b1622',
    edge: '#33e1ff',
    sand: '#5d5a7a',
    water: '#6b3bd6',
    you: '#f6ff7a',
    cpu: '#ff6ad5',
    flag: '#33e1ff',
  },
  candy: {
    name: 'Candy',
    grass: ['#9fe3c6', '#93dbbd'],
    wall: '#f28bb5',
    edge: '#c2457a',
    sand: '#fff1b3',
    water: '#8cc7ff',
    you: '#ffffff',
    cpu: '#7b4fd6',
    flag: '#ff5a8a',
  },
}
type Tool = 'g' | 'x' | 's' | 'w' | 't' | 'o'
const TOOLS: { t: Tool; name: string; key: string }[] = [
  { t: 'g', name: 'Grass', key: '1' },
  { t: 'x', name: 'Wall', key: '2' },
  { t: 's', name: 'Sand', key: '3' },
  { t: 'w', name: 'Water', key: '4' },
  { t: 't', name: 'Tee', key: '5' },
  { t: 'o', name: 'Cup', key: '6' },
]
/** an open box of grass with the tee near the bottom and the cup near the top */
const BLANK = Array.from({ length: W * H }, (_, i) => {
  const x = i % W
  const y = Math.floor(i / W)
  if (x === 0 || y === 0 || x === W - 1 || y === H - 1) return 'x'
  if (x === 5 && y === 12) return 't'
  if (x === 4 && y === 2) return 'o'
  return 'g'
}).join('')

type Course = { kind: 'course' | 'mine' | 'sent' | 'try'; holes: Hole[] }
type Card = { you: number | null; cpu: number | null }[]
type Phase = 'aim' | 'rolling' | 'cpu' | 'between' | 'done'
type Show = { frames: number[]; t: number; who: 0 | 1; after: () => void }
/** 'call': the round shared with friends in your call (src/lab/social/useLabRoom.ts) */
type Opponent = 'bot' | 'call'
const CALL_COURSE: Course = { kind: 'course', holes: COURSE }

type View = { s: number; ox: number; oy: number }
const fitView = (w: number, h: number): View => {
  const s = Math.min(w / W, h / H)
  return { s, ox: (w - W * s) / 2, oy: (h - H * s) / 2 }
}

/** the first stretch of a putt, up to where it first turns — a bounce: what the guide shows */
function firstLeg(h: Hole, from: Pt, angle: number, power: number): Pt[] {
  const f = roll(h, from, angle, power, true).frames
  const out: Pt[] = [{ x: f[0], y: f[1] }]
  for (let i = 2; i + 1 < f.length; i += 2) {
    const q = out[out.length - 1]
    const dx = f[i] - q.x
    const dy = f[i + 1] - q.y
    if (Math.hypot(dx, dy) > 1e-6) {
      const d = Math.atan2(dy, dx) - angle
      if (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > 0.3) break
    }
    out.push({ x: f[i], y: f[i + 1] })
  }
  return out
}

export function PuttDemo() {
  const [saved, setSaved] = useKept(PUTT_KEY, readSaved)
  const sentHole = useMemo(() => {
    const t = hashParam('hole')
    return t ? readHole(t, 'A sent hole') : null
  }, [])
  const [mode, setMode] = useState<'play' | 'build'>('play')
  const [course, setCourse] = useState<Course>(() =>
    sentHole ? { kind: 'sent', holes: [sentHole] } : { kind: 'course', holes: COURSE },
  )
  const [level, setLevel] = useState<Level>(saved.level)
  const [idx, setIdx] = useState(0)
  const [ball, setBall] = useState<Pt>(() => ({ ...course.holes[0].tee }))
  const [cpuBall, setCpuBall] = useState<Pt | null>(null)
  const [strokes, setStrokes] = useState(0)
  const [card, setCard] = useState<Card>(() => course.holes.map(() => ({ you: null, cpu: null })))
  const [phase, setPhase] = useState<Phase>('aim')
  const [line, setLine] = useState(
    sentHole
      ? 'Somebody sent you a hole. Drag back from anywhere and let go to putt.'
      : 'Hole 1. Drag back from anywhere on the green — like a slingshot — and let go.',
  )
  // the builder
  const [draft, setDraft] = useState(BLANK)
  const [tool, setTool] = useState<Tool>('x')
  const [editing, setEditing] = useState<number | null>(null)
  const [cursor, setCursor] = useState(5 * W + 5)
  const [removing, setRemoving] = useState<number | null>(null)
  /* the kept hole's text when an edit of it began — see HoleDraft.was */
  const [was, setWas] = useState<string | null>(null)
  /* a Keep the browser refused, said under the builder — see keep() */
  const [keepNote, setKeepNote] = useState<string | null>(null)

  /* ── a match by turns, when the address names one (src/lab/matches/useLabMatch.ts), on the
     toy's own course. It takes the green over whatever else was showing; leaving it puts the toy
     back as it was. ⚠️ NO PREVIEW, AND NO TAKE-BACK: a putt shown rolling before the server rolled
     it could be watched and taken back until it dropped, so letting go sends it at once (games.ts,
     `perform`), as the call's table does; the server rolls it and the ball moves when the card
     comes back, as a call's putts do. */
  const lm = useLabMatch('putt', { preview: false })
  const inMatch = !!lm.id
  const signedIn = useSignedIn()
  const matchGame = inMatch ? (lm.shown as PuttGame | null) : null

  /**
   * ⚠️ THE HOLE BEING BUILT OUTLIVES A RELOAD (drafts/useKeptDraft). It lived in this state and
   * nowhere else until ★ Keep, so a refresh, a tap on another toy or a pull-down on a phone threw it
   * away — the way a whole minion was lost in Paint on 27 Nov 2026. It is offered back rather than
   * put back, because bringing it back replaces the hole on the board.
   */
  const building = useMemo<HoleDraft>(() => ({ draft, editing, was }), [draft, editing, was])
  const kept = useKeptDraft<HoleDraft>({
    kind: 'putt',
    value: building,
    isEmpty: (v) => v.draft === BLANK,
    parse: readHoleDraft,
    restore: (v) => {
      /* ⚠️ still an edit of that hole only if that hole is still there, unchanged */
      const same = v.editing !== null && saved.holes[v.editing] === v.was
      setDraft(v.draft)
      setEditing(same ? v.editing : null)
      setWas(same ? v.was : null)
      setMode('build')
    },
    offer: true,
    /* a match takes the green over, and nothing is built in one */
    on: !inMatch,
  })
  /** ask before something replaces a hole that is not kept: its draft goes with it */
  const mayReplace = () =>
    !kept.unsaved || window.confirm('Replace the hole you have not kept? It will be gone.')

  /* ── the call's round: the course, seat 0 putting each hole out first; it travels as putts */
  const [opp, setOpp] = useState<Opponent>('bot')
  const lab = useLabRoom('putt', puttRules)
  const words = tableSeats(lab, puttRules)
  const room = opp === 'call' && mode === 'play' && !inMatch ? lab.room : null
  /** shared with somebody, in a call or a match: the putts arrive and roll, the line is theirs */
  const shared = !!room || inMatch
  /** my seat in a match or a call, null when I only watch */
  const mySeat = inMatch ? (lm.view?.you ?? null) : words.mySeat
  const sharedMode = inMatch ? lm.view?.mode : room?.mode
  /** the call's round as it is on screen: behind the room's while a putt rolls */
  const [shown, setShown] = useState<PuttGame | null>(null)
  const [busy, setBusy] = useState(false)
  /** this player's ball: their seat's, or the team's together */
  const myBall: 0 | 1 = sharedMode === 'versus' && mySeat === 1 ? 1 : 0
  const cv = shared && shown ? shown : null
  const vCourse = cv ? CALL_COURSE : course
  const vIdx = cv ? Math.min(cv.hole, COURSE.length - 1) : idx
  const myGo = inMatch ? lm.canPlay : !!room && lab.live && myTurn(puttRules, room)
  const vPhase: Phase = cv ? (cv.up === null ? 'done' : myGo && !busy ? 'aim' : 'cpu') : phase
  const vBall = cv ? (cv.up === myBall ? cv.at : COURSE[vIdx].tee) : ball
  const vCpu = cv ? (cv.up !== null && cv.up !== myBall ? cv.at : null) : cpuBall
  const refs = useRef({
    saved,
    course: vCourse,
    idx: vIdx,
    ball: vBall,
    cpuBall: vCpu,
    phase: vPhase,
    mode,
    draft,
    cursor,
  })
  refs.current = {
    saved,
    course: vCourse,
    idx: vIdx,
    ball: vBall,
    cpuBall: vCpu,
    phase: vPhase,
    mode,
    draft,
    cursor,
  }
  const aim = useRef({ angle: -Math.PI / 2, power: 0, dragging: false, from: { x: 0, y: 0 } })
  const show = useRef<Show | null>(null)
  const view = useRef<View | null>(null)
  const painting = useRef(false)
  const timers = useRef<number[]>([])
  const [, redraw] = useState(0)
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), [])
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms))

  const hole = vCourse.holes[vIdx]
  const total = (k: 'you' | 'cpu') => card.reduce((s, c) => s + (c[k] ?? 0), 0)

  const start = (c: Course, lv: Level = saved.level) => {
    timers.current.forEach((t) => window.clearTimeout(t))
    timers.current = []
    show.current = null
    setCourse(c)
    setLevel(lv)
    setIdx(0)
    setBall({ ...c.holes[0].tee })
    setCpuBall(null)
    setStrokes(0)
    setCard(c.holes.map(() => ({ you: null, cpu: null })))
    setPhase('aim')
    aim.current.power = 0
    setLine(
      c.kind === 'try'
        ? 'Trying your hole. Putt it out, then the computer has a go.'
        : `Hole 1 of ${c.holes.length}: ${c.holes[0].name}. Drag back and let go to putt.`,
    )
  }

  /** run a putt's frames on the canvas, or jump to its end under reduced motion */
  const animate = (frames: number[], who: 0 | 1, after: () => void) => {
    if (reduced()) {
      show.current = { frames: frames.slice(-2), t: 0, who, after: () => {} }
      later(220, () => {
        show.current = null
        after()
      })
    } else
      show.current = {
        frames,
        t: 0,
        who,
        after: () => {
          show.current = null
          after()
        },
      }
  }

  const finishRound = (final: Card) => {
    const you = final.reduce((s, c) => s + (c.you ?? 0), 0)
    const cpu = final.reduce((s, c) => s + (c.cpu ?? 0), 0)
    setPhase('done')
    if (course.kind === 'try') {
      setLine(`You took ${final[0].you}, the computer ${final[0].cpu} on ${LEVEL_NAMES[level]}.`)
      return
    }
    const r = you < cpu ? 'won' : you > cpu ? 'lost' : 'tied'
    const full = course.kind === 'course'
    const prev = saved.record[level].best
    const best = full && (!prev || you < prev)
    setSaved((s) => {
      const t = s.record[level]
      return {
        ...s,
        record: {
          ...s.record,
          [level]: { ...t, [r]: t[r] + 1, best: best ? you : t.best },
        },
      }
    })
    setLine(
      `${r === 'won' ? '🏆 You win' : r === 'lost' ? 'The computer wins' : 'A tie'}, ${you} to ${cpu}.${best ? ' Your best round on ' + LEVEL_NAMES[level] + '.' : ''}`,
    )
  }

  /** a ball the computer takes over part way through a hole, carried on from a call */
  const resume = useRef<{ hole: number; at: Pt; strokes: number } | null>(null)
  const computerPlays = (c: Card) => {
    setPhase('cpu')
    const r0 = resume.current?.hole === idx ? resume.current : null
    resume.current = null
    const res = r0 ? playHole(hole, level, Math.random, r0.at, r0.strokes) : playHole(hole, level)
    let k = 0
    const next = () => {
      if (k >= res.putts.length) {
        const done = c.map((x, i) => (i === idx ? { ...x, cpu: res.strokes } : x))
        setCard(done)
        setCpuBall(null)
        if (idx === course.holes.length - 1) finishRound(done)
        else {
          setPhase('between')
          setLine(
            `The computer takes ${res.strokes}${res.strokes === 1 ? ' — a hole in one' : ''}. ${
              (done[idx].you ?? 0) < res.strokes
                ? 'You win the hole.'
                : (done[idx].you ?? 0) > res.strokes
                  ? 'It wins the hole.'
                  : 'Halved.'
            }`,
          )
        }
        return
      }
      const p = res.putts[k++]
      setCpuBall(p.from)
      later(reduced() ? 120 : 380, () =>
        animate(p.roll.frames.length ? p.roll.frames : [p.from.x, p.from.y], 1, () => {
          setCpuBall(p.roll.sunk ? null : p.roll.end)
          later(reduced() ? 60 : 250, next)
        }),
      )
    }
    // replay each of the computer's putts with its path, for the page to show
    res.putts.forEach((p) => {
      p.roll = roll(hole, p.from, p.angle, p.power, true)
    })
    setLine(`The computer plays hole ${idx + 1}…`)
    later(500, next)
  }

  const putt = (angle: number, power: number) => {
    if (inMatch) {
      // sent on the release, never taken back: the server rolls it and the ball moves for everybody
      aim.current.power = 0
      lm.play({ angle, power })
      return
    }
    if (room) {
      // in the call the host rolls it, and the putt comes back to everybody
      aim.current.power = 0
      setBusy(true)
      lab.act({ t: 'move', move: { angle, power } })
      return
    }
    const from = refs.current.ball
    const r = roll(hole, from, angle, power, true)
    setPhase('rolling')
    aim.current.power = 0
    animate(r.frames, 0, () => {
      const n = strokes + (r.wet ? 2 : 1)
      setStrokes(n)
      if (r.sunk || n >= PICK_UP) {
        const c = card.map((x, i) => (i === idx ? { ...x, you: Math.min(n, PICK_UP) } : x))
        setCard(c)
        setBall({ ...hole.cup })
        setLine(
          r.sunk
            ? n === 1
              ? '⛳ A hole in one!'
              : `In, in ${n}.`
            : `That is ${PICK_UP}: picked up.`,
        )
        later(700, () => computerPlays(c))
        return
      }
      setBall(r.end)
      setPhase('aim')
      setLine(
        r.wet
          ? `Splash — a stroke added, and back to where you played from. ${n} so far.`
          : `${n} stroke${n === 1 ? '' : 's'}. Again.`,
      )
    })
  }

  const nextHole = () => {
    const i = idx + 1
    setIdx(i)
    setBall({ ...course.holes[i].tee })
    setStrokes(0)
    setPhase('aim')
    aim.current.power = 0
    setLine(`Hole ${i + 1} of ${course.holes.length}: ${course.holes[i].name}.`)
  }

  /* ── the call's putts, shown as they arrive: each one rolled in turn, then the card it left */
  const seen = useRef<number | null>(null)
  const queue = useRef<PuttGame[]>([])
  const [said, setSaid] = useState('')
  const callName = (w: 0 | 1) =>
    inMatch && lm.view
      ? lm.view.mode === 'together'
        ? w === 1
          ? 'Computer'
          : 'You'
        : w === lm.view.you
          ? 'You'
          : otherName(lm.view)
      : !room
        ? ''
        : room.mode === 'together'
          ? w === 1
            ? 'Computer'
            : words.mySeat !== null
              ? 'You'
              : 'The team'
          : words.who(room.seats[w])
  const puttWords = (g: PuttGame) => {
    const l = g.last!
    const who = callName(l.by)
    const r = l.roll
    const what = r.sunk
      ? l.strokes === 1
        ? '⛳ a hole in one!'
        : `in, in ${l.strokes}.`
      : l.out
        ? `that is ${PICK_UP}: picked up.`
        : r.wet
          ? `splash — a stroke added, back to where it was played from. ${l.strokes} so far.`
          : `${l.strokes} stroke${l.strokes === 1 ? '' : 's'}.`
    const next =
      g.up !== null && g.hole !== l.hole ? ` On to hole ${g.hole + 1}: ${COURSE[g.hole].name}.` : ''
    return `${who}: ${what}${next}`
  }
  const playNext = () => {
    const g = queue.current.shift()
    if (!g) return setBusy(false)
    const l = g.last!
    const ours = shared && (sharedMode === 'together' ? l.by === 0 : l.by === mySeat)
    setBusy(true)
    animate(l.roll.frames.length ? l.roll.frames : [l.from.x, l.from.y], ours ? 0 : 1, () => {
      setShown(g)
      setSaid(puttWords(g))
      playNext()
    })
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
    const n = callGame.putts.length
    if (seen.current === n) return
    // a match can come back several putts on — the computer's whole hole after yours, or a
    // friend's hole putted while you were away — and each is replayed and rolled in turn
    const from = seen.current
    const more = from === null ? 0 : n - from
    const next1 = more >= 1 && more <= 2 * PICK_UP + 1 && !!callGame.last
    seen.current = n
    if (!next1) {
      // a new round, or one joined part way: the card as it stands, nothing to roll
      queue.current = []
      show.current = null
      setShown(callGame)
      setSaid('')
      setBusy(false)
      return
    }
    for (let k = from! + 1; k < n; k++) {
      const g = replay(callGame.putts.slice(0, k).map((q) => [q.angle, q.power]))
      if (g?.last) queue.current.push(g)
    }
    queue.current.push(callGame)
    if (!show.current) playNext()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new game state is the only cue
  }, [callGame])

  /* a match is played on the green, never in the builder; leaving it starts the toy afresh */
  const wasInMatch = useRef(inMatch)
  useEffect(() => {
    if (inMatch) setMode('play')
    if (wasInMatch.current && !inMatch) {
      stopHere()
      setOpp('bot')
      start(course)
    }
    wasInMatch.current = inMatch
    // only entering or leaving the match changes anything here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMatch])

  const stopHere = () => {
    timers.current.forEach((t) => window.clearTimeout(t))
    timers.current = []
    show.current = null
    queue.current = []
    seen.current = null
    setBusy(false)
  }
  const computerRef = useRef(computerPlays)
  computerRef.current = computerPlays

  /**
   * ⚠️ A SEATED PLAYER LEFT ALONE carries on against the computer from the round as it stands,
   * their own ball the toy's, on the top row — or starts a new round if that one was over. The
   * computer takes up the other ball where it lies, with the strokes it had taken; if you had not
   * played this hole yet, you play it first, as the toy always has you do.
   */
  const carryOn = () => {
    const r = room ?? lab.room
    const me: 0 | 1 = r?.mode === 'versus' && words.mySeat === 1 ? 1 : 0
    const them: 0 | 1 = me === 0 ? 1 : 0
    stopHere()
    setOpp('bot')
    if (!r || r.game.up === null) return start(CALL_COURSE)
    const g = r.game
    const c: Card = g.card.map((x) => ({ you: x[me], cpu: x[them] }))
    setCourse(CALL_COURSE)
    setCard(c)
    setIdx(g.hole)
    setCpuBall(null)
    aim.current.power = 0
    const h = COURSE[g.hole]
    if (g.up === me) {
      setBall({ ...g.at })
      setStrokes(g.strokes)
      setPhase('aim')
      setLine(`Carrying on against the computer: your ball, ${g.strokes} so far on this hole.`)
    } else if (c[g.hole].you !== null) {
      // you are in: the computer plays its ball out from where it lies
      setBall({ ...h.cup })
      setStrokes(c[g.hole].you!)
      resume.current = { hole: g.hole, at: g.at, strokes: g.strokes }
      setLine('Carrying on against the computer, which plays its ball out…')
      later(500, () => computerRef.current(c))
    } else {
      // you have not played this hole: you first, and then the computer takes up its ball
      setBall({ ...h.tee })
      setStrokes(0)
      setPhase('aim')
      resume.current = { hole: g.hole, at: g.at, strokes: g.strokes }
      setLine(`Carrying on against the computer. Hole ${g.hole + 1}: you play it first.`)
    }
  }

  /* -------------------------------------------------------------------- pointer and keys */

  const toHole = (e: PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget
    const v = view.current
    if (!v) return null
    const r = c.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * c.width
    const py = ((e.clientY - r.top) / r.height) * c.height
    return { x: (px - v.ox) / v.s, y: (py - v.oy) / v.s }
  }
  const paintAt = (i: number) => {
    const d = refs.current.draft
    if (i < 0 || i >= W * H) return
    if ((d[i] === 't' || d[i] === 'o') && tool !== d[i]) return
    let next = d
    if (tool === 't' || tool === 'o') next = next.replace(tool, 'g')
    next = next.slice(0, i) + tool + next.slice(i + 1)
    if (next !== d) setDraft(next)
  }
  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = toHole(e)
    if (!p) return
    if (refs.current.mode === 'build') {
      painting.current = true
      const i = Math.floor(p.y) * W + Math.floor(p.x)
      if (p.x >= 0 && p.y >= 0 && p.x < W && p.y < H) {
        setCursor(i)
        paintAt(i)
      }
      return
    }
    if (refs.current.phase !== 'aim') return
    aim.current = { ...aim.current, dragging: true, from: p, power: 0 }
  }
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = toHole(e)
    if (!p) return
    if (refs.current.mode === 'build') {
      if (painting.current && p.x >= 0 && p.y >= 0 && p.x < W && p.y < H)
        paintAt(Math.floor(p.y) * W + Math.floor(p.x))
      return
    }
    if (!aim.current.dragging) return
    const dx = aim.current.from.x - p.x
    const dy = aim.current.from.y - p.y
    const d = Math.hypot(dx, dy)
    if (d > 0.05) aim.current.angle = Math.atan2(dy, dx)
    aim.current.power = Math.min(1, d / 6)
  }
  const onUp = () => {
    painting.current = false
    if (!aim.current.dragging) return
    aim.current.dragging = false
    if (aim.current.power > 0.02 && refs.current.phase === 'aim')
      putt(aim.current.angle, aim.current.power)
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
    if (mode === 'build') {
      const t = TOOLS.find((x) => x.key === e.key)
      if (t) setTool(t.t)
      else if (arrows.includes(e.key)) {
        const x = cursor % W
        const y = Math.floor(cursor / W)
        const nx = Math.max(
          0,
          Math.min(W - 1, x + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0)),
        )
        const ny = Math.max(
          0,
          Math.min(H - 1, y + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0)),
        )
        setCursor(ny * W + nx)
      } else if (e.key === 'Enter' || e.key === ' ') paintAt(cursor)
      else return
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (vPhase !== 'aim') return
    const fine = e.shiftKey ? 0.2 : 1
    if (arrows.includes(e.key)) {
      if (e.key === 'ArrowLeft') aim.current.angle -= 0.04 * fine
      if (e.key === 'ArrowRight') aim.current.angle += 0.04 * fine
      if (e.key === 'ArrowUp') aim.current.power = Math.min(1, aim.current.power + 0.04 * fine)
      if (e.key === 'ArrowDown') aim.current.power = Math.max(0, aim.current.power - 0.04 * fine)
      redraw((n) => n + 1)
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (aim.current.power > 0.02) putt(aim.current.angle, aim.current.power)
      else setLine('Set some strength first: the up arrow.')
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  /* -------------------------------------------------------------------- the builder */

  const draftHole = readHole(draft, 'Your hole')
  const keep = () => {
    if (!draftHole) return
    const holes = [...saved.holes]
    const at = editing !== null && editing < holes.length ? editing : holes.length
    holes[at] = draft
    const next: Saved = { ...saved, holes: holes.slice(0, MAX_HOLES) }
    /* ⚠️ WRITTEN HERE, BEFORE ANYTHING SAYS KEPT, because a keep now also clears the draft. The
       store's own write comes later and swallows a full browser, which would have cleared the only
       copy of a hole the list showed as kept (found in review; Wallpaper's keep is the same). */
    try {
      writeKept(PUTT_KEY, JSON.stringify(next))
    } catch {
      return setKeepNote('Not kept: this browser is out of room. Remove a hole, or copy its link.')
    }
    setKeepNote(null)
    setSaved(next)
    setEditing(at)
    setWas(draft)
    kept.markSaved({ draft, editing: at, was: draft })
  }
  const full = editing === null && saved.holes.length >= MAX_HOLES
  const mine = saved.holes
    .map((h, i) => readHole(h, `Your hole ${i + 1}`))
    .filter((h): h is Hole => h !== null)

  /* -------------------------------------------------------------------- drawing */

  const tileCache = useRef<{ key: string; img: HTMLCanvasElement } | null>(null)
  const paintTiles = (ctx: CanvasRenderingContext2D, flat: string, theme: Theme, v: View) => {
    const key = `${flat}|${theme}|${v.s}`
    if (tileCache.current?.key !== key) {
      const img = document.createElement('canvas')
      img.width = Math.ceil(W * v.s)
      img.height = Math.ceil(H * v.s)
      const g = img.getContext('2d')!
      const L = LOOK[theme]
      for (let i = 0; i < W * H; i++) {
        const x = (i % W) * v.s
        const y = Math.floor(i / W) * v.s
        const c = flat[i]
        const t = c === 't' || c === 'o' ? 'g' : c
        g.fillStyle =
          t === 'g'
            ? L.grass[((i % W) + Math.floor(i / W)) % 2]
            : t === 's'
              ? L.sand
              : t === 'w'
                ? L.water
                : L.wall
        // whole pixels at both edges, so neighbouring tiles of one colour show no seam
        const x1 = Math.round(x + v.s)
        const y1 = Math.round(y + v.s)
        g.fillRect(Math.round(x), Math.round(y), x1 - Math.round(x), y1 - Math.round(y))
        if (t === 's') {
          g.fillStyle = 'rgba(0,0,0,0.12)'
          for (let k = 0; k < 5; k++)
            g.fillRect(
              x + ((k * 37) % 10) * v.s * 0.09 + v.s * 0.1,
              y + ((k * 53) % 10) * v.s * 0.09 + v.s * 0.1,
              2,
              2,
            )
        }
        if (t === 'w') {
          g.strokeStyle = 'rgba(255,255,255,0.35)'
          g.lineWidth = Math.max(1, v.s * 0.04)
          g.beginPath()
          g.moveTo(x + v.s * 0.2, y + v.s * 0.55)
          g.quadraticCurveTo(x + v.s * 0.35, y + v.s * 0.4, x + v.s * 0.5, y + v.s * 0.55)
          g.quadraticCurveTo(x + v.s * 0.65, y + v.s * 0.7, x + v.s * 0.8, y + v.s * 0.55)
          g.stroke()
        }
        if (t === 'x') {
          // a wall's face where it meets something you can roll on
          g.fillStyle = L.edge
          const open = (dx: number, dy: number) => {
            const nx = (i % W) + dx
            const ny = Math.floor(i / W) + dy
            return nx >= 0 && ny >= 0 && nx < W && ny < H && flat[ny * W + nx] !== 'x'
          }
          const e = Math.max(2, v.s * 0.1)
          if (open(0, 1)) g.fillRect(x, y + v.s - e, v.s, e)
          if (open(0, -1)) g.fillRect(x, y, v.s, e)
          if (open(1, 0)) g.fillRect(x + v.s - e, y, e, v.s)
          if (open(-1, 0)) g.fillRect(x, y, e, v.s)
        }
      }
      tileCache.current = { key, img }
    }
    ctx.drawImage(tileCache.current.img, v.ox, v.oy)
  }
  const drawBall = (ctx: CanvasRenderingContext2D, v: View, p: Pt, colour: string) => {
    const x = v.ox + p.x * v.s
    const y = v.oy + p.y * v.s
    const r = BALL * v.s
    ctx.fillStyle = 'rgba(0,0,0,0.25)'
    ctx.beginPath()
    ctx.arc(x + r * 0.25, y + r * 0.35, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = colour
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'
    ctx.lineWidth = 1
    ctx.stroke()
  }
  const drawCupAndTee = (
    ctx: CanvasRenderingContext2D,
    v: View,
    cup: Pt,
    tee: Pt,
    theme: Theme,
  ) => {
    const L = LOOK[theme]
    ctx.fillStyle = 'rgba(255,255,255,0.28)'
    ctx.fillRect(v.ox + (tee.x - 0.4) * v.s, v.oy + (tee.y - 0.4) * v.s, 0.8 * v.s, 0.8 * v.s)
    const cx = v.ox + cup.x * v.s
    const cy = v.oy + cup.y * v.s
    ctx.fillStyle = '#0b0b0b'
    ctx.beginPath()
    ctx.arc(cx, cy, CUP * v.s, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#ddd'
    ctx.lineWidth = Math.max(1.5, v.s * 0.04)
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx, cy - v.s * 0.9)
    ctx.stroke()
    ctx.fillStyle = L.flag
    ctx.beginPath()
    ctx.moveTo(cx, cy - v.s * 0.9)
    ctx.lineTo(cx + v.s * 0.5, cy - v.s * 0.75)
    ctx.lineTo(cx, cy - v.s * 0.6)
    ctx.fill()
  }

  const r = saved.record[saved.level]
  const canPutt = mode === 'play' && vPhase === 'aim'

  /**
   * ⚠️ ONLY THE QUESTION UNTIL IT IS ANSWERED. While a draft is offered nothing new is kept — or
   * the empty builder would write over the thing being offered — so a builder left usable under
   * the card let somebody build a hole that no reload would bring back, and then Bring it back
   * replaced it without asking (found in review). One press either way, and the toy is back.
   */
  if (kept.offered)
    return (
      <div className={`lab-keys pt-room is-${saved.theme}`}>
        <DraftOffer
          draft={kept.offered}
          what="hole"
          onBringBack={kept.bringBack}
          onStartFresh={kept.startFresh}
        />
      </div>
    )

  return (
    <div className={`lab-keys pt-room is-${saved.theme}`}>
      {inMatch && <MatchBar lm={lm} sides={['the first ball', 'the second ball']} />}
      {!inMatch && (
        <div className="lab-controls">
          <div className="lab-group" role="group" aria-label="Play or build">
            <button
              className="btn btn-ghost"
              aria-pressed={mode === 'play'}
              onClick={() => setMode('play')}
            >
              ⛳ Play
            </button>
            <button
              className="btn btn-ghost"
              aria-pressed={mode === 'build'}
              onClick={() => setMode('build')}
            >
              ✎ Build a hole
            </button>
          </div>
          {mode === 'play' && (lab.live || opp === 'call') && (
            <div className="lab-group" role="group" aria-label="Opponent">
              <button
                className="btn btn-ghost"
                aria-pressed={opp === 'bot'}
                onClick={() => {
                  if (opp === 'bot') return
                  stopHere()
                  setOpp('bot')
                  start(course)
                }}
              >
                Against the computer
              </button>
              <button
                className="btn btn-ghost"
                aria-pressed={opp === 'call'}
                onClick={() => {
                  stopHere()
                  setOpp('call')
                }}
              >
                👥 With the call
              </button>
            </div>
          )}
          {mode === 'play' && opp === 'bot' && (
            <div className="lab-group" role="group" aria-label="How well the computer putts">
              {LEVELS.map((l) => (
                <button
                  key={l}
                  className="btn btn-ghost"
                  aria-pressed={saved.level === l}
                  onClick={() => {
                    setSaved((s) => ({ ...s, level: l }))
                    if (phase === 'done' || (idx === 0 && strokes === 0)) start(course, l)
                  }}
                >
                  {LEVEL_NAMES[l]}
                </button>
              ))}
            </div>
          )}
          {signedIn && mode === 'play' && opp === 'bot' && (
            <MatchChallenge demo="putt" settings={{}} levelNames={LEVEL_NAMES} />
          )}
        </div>
      )}

      {room && (
        <CallTable
          table={lab}
          rules={puttRules}
          sides={['the first ball', 'the second ball']}
          levelNames={LEVEL_NAMES}
          score={(g) => {
            // fewest strokes first: "Bo wins, 18 to 23"
            const t = totals(g)
            return `, ${Math.min(t[0], t[1])} to ${Math.max(t[0], t[1])}`
          }}
          onCarryOn={carryOn}
        />
      )}
      {mode === 'play' && (
        <>
          {!shared && (
            <div className="lab-controls" role="group" aria-label="Which holes">
              <button
                className="btn btn-ghost"
                aria-pressed={course.kind === 'course'}
                onClick={() => start({ kind: 'course', holes: COURSE })}
              >
                The course · {COURSE.length} holes
              </button>
              <button
                className="btn btn-ghost"
                aria-pressed={course.kind === 'mine'}
                disabled={!mine.length}
                onClick={() => start({ kind: 'mine', holes: mine })}
              >
                Your holes · {mine.length}
              </button>
              {sentHole && (
                <button
                  className="btn btn-ghost"
                  aria-pressed={course.kind === 'sent'}
                  onClick={() => start({ kind: 'sent', holes: [sentHole] })}
                >
                  The sent hole
                </button>
              )}
            </div>
          )}
          <div className="pt-card-wrap">
            <table className="pt-card">
              <caption className="sr-only">Scorecard</caption>
              <thead>
                <tr>
                  <th scope="row">Hole</th>
                  {vCourse.holes.map((_, i) => (
                    <th key={i} scope="col" className={i === vIdx ? 'is-now' : ''}>
                      {i + 1}
                    </th>
                  ))}
                  <th scope="col">Total</th>
                </tr>
              </thead>
              <tbody>
                {cv ? (
                  ([0, 1] as const).map((w) => (
                    <tr key={w}>
                      <th scope="row">{callName(w)}</th>
                      {cv.card.map((c, i) => (
                        <td key={i} className={i === vIdx ? 'is-now' : ''}>
                          {c[w] ??
                            (i === cv.hole && cv.up === w && cv.strokes ? `(${cv.strokes})` : '·')}
                        </td>
                      ))}
                      <td>{cv.card.reduce((a, c) => a + (c[w] ?? 0), 0)}</td>
                    </tr>
                  ))
                ) : (
                  <>
                    <tr>
                      <th scope="row">You</th>
                      {card.map((c, i) => (
                        <td key={i} className={i === idx ? 'is-now' : ''}>
                          {c.you ?? (i === idx && strokes ? `(${strokes})` : '·')}
                        </td>
                      ))}
                      <td>{total('you')}</td>
                    </tr>
                    <tr>
                      <th scope="row">{LEVEL_NAMES[level]}</th>
                      {card.map((c, i) => (
                        <td key={i} className={i === idx ? 'is-now' : ''}>
                          {c.cpu ?? '·'}
                        </td>
                      ))}
                      <td>{total('cpu')}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
          {shared ? (
            said && (
              <p className="muted pt-said" aria-live="polite">
                {said}
              </p>
            )
          ) : (
            <p className="mc-line" aria-live="polite">
              {line}
            </p>
          )}
        </>
      )}

      {mode === 'build' && (
        <div className="lab-controls" role="group" aria-label="Paint with">
          {TOOLS.map((t) => (
            <button
              key={t.t}
              className={`btn btn-ghost pt-tool is-${t.t}`}
              aria-pressed={tool === t.t}
              onClick={() => setTool(t.t)}
            >
              <span aria-hidden className="pt-swatch" />
              {t.name}
            </button>
          ))}
        </div>
      )}

      <div
        className={`pt-wrap${canPutt ? ' is-aiming' : ''}${mode === 'build' ? ' is-building' : ''}`}
        tabIndex={0}
        role="group"
        aria-label={
          mode === 'build'
            ? 'The hole you are building. Arrow keys move the square, keys 1 to 6 pick grass, wall, sand, water, tee or cup, and Enter paints.'
            : 'The green. Drag back from anywhere and let go to putt; with the keys, left and right aim, up and down set the strength, Space putts.'
        }
        onKeyDown={onKey}
      >
        <CanvasStage
          className="pt-stage"
          label={
            mode === 'build'
              ? `A hole being built: ${draftHole ? 'it can be played' : 'the cup cannot be reached from the tee yet'}.`
              : `Hole ${vIdx + 1}, ${hole.name}. ${shared ? said : line}`
          }
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          make={(ctx, c) => {
            let last = ''
            let leg: { key: string; pts: Pt[] } | null = null
            return {
              frame: (dt) => {
                const st = refs.current
                const sh = show.current
                let moving: Pt | null = null
                if (sh) {
                  sh.t += dt * 60
                  const k = Math.min(sh.frames.length / 2 - 1, Math.floor(sh.t))
                  moving = { x: sh.frames[k * 2], y: sh.frames[k * 2 + 1] }
                  if (sh.t >= sh.frames.length / 2 - 1) sh.after()
                }
                const a = aim.current
                const building = st.mode === 'build'
                const flat = building ? st.draft : writeHole(st.course.holes[st.idx])
                const key = `${c.width}x${c.height}|${flat}|${st.saved.theme}|${st.saved.guide}|${moving ? `${moving.x.toFixed(3)},${moving.y.toFixed(3)}` : ''}|${sh?.who}|${st.ball.x.toFixed(3)},${st.ball.y.toFixed(3)}|${st.cpuBall ? `${st.cpuBall.x},${st.cpuBall.y}` : ''}|${a.angle.toFixed(3)}|${a.power.toFixed(3)}|${a.dragging}|${st.phase}|${building ? st.cursor : ''}`
                if (key === last) return
                last = key
                const v = fitView(c.width, c.height)
                view.current = v
                ctx.setTransform(1, 0, 0, 1, 0, 0)
                ctx.clearRect(0, 0, c.width, c.height)
                paintTiles(ctx, flat, st.saved.theme, v)
                const L = LOOK[st.saved.theme]
                const centre = (ch: string) => {
                  const i = flat.indexOf(ch)
                  return { x: (i % W) + 0.5, y: Math.floor(i / W) + 0.5 }
                }
                drawCupAndTee(ctx, v, centre('o'), centre('t'), st.saved.theme)
                if (building) {
                  const x = st.cursor % W
                  const y = Math.floor(st.cursor / W)
                  ctx.strokeStyle = '#ffb000'
                  ctx.lineWidth = 3
                  ctx.strokeRect(v.ox + x * v.s + 1.5, v.oy + y * v.s + 1.5, v.s - 3, v.s - 3)
                  return
                }
                const h = st.course.holes[st.idx]
                const aiming = st.phase === 'aim' && !sh
                if (aiming && (a.power > 0 || a.dragging)) {
                  if (st.saved.guide && a.power > 0) {
                    const lk = `${st.idx}|${st.ball.x},${st.ball.y}|${a.angle.toFixed(3)}|${a.power.toFixed(3)}`
                    if (leg?.key !== lk)
                      leg = { key: lk, pts: firstLeg(h, st.ball, a.angle, a.power) }
                    ctx.strokeStyle = 'rgba(255,255,255,0.75)'
                    ctx.setLineDash([5, 6])
                    ctx.lineWidth = Math.max(1.5, v.s * 0.05)
                    ctx.beginPath()
                    leg.pts.forEach((p, i) =>
                      i
                        ? ctx.lineTo(v.ox + p.x * v.s, v.oy + p.y * v.s)
                        : ctx.moveTo(v.ox + p.x * v.s, v.oy + p.y * v.s),
                    )
                    ctx.stroke()
                    ctx.setLineDash([])
                  }
                  // the putter, pulled back the further the harder
                  const bx = v.ox + st.ball.x * v.s
                  const by = v.oy + st.ball.y * v.s
                  const back = (0.35 + a.power * 1.6) * v.s
                  ctx.strokeStyle = '#cfd6dd'
                  ctx.lineCap = 'round'
                  ctx.lineWidth = Math.max(3, v.s * 0.12)
                  ctx.beginPath()
                  ctx.moveTo(bx - Math.cos(a.angle) * back, by - Math.sin(a.angle) * back)
                  ctx.lineTo(
                    bx - Math.cos(a.angle) * (back + v.s * 0.15),
                    by - Math.sin(a.angle) * (back + v.s * 0.15),
                  )
                  ctx.stroke()
                  ctx.lineCap = 'butt'
                  // the strength, as a bar along the foot of the hole
                  ctx.fillStyle = 'rgba(0,0,0,0.45)'
                  ctx.fillRect(v.ox + v.s * 0.5, v.oy + (H - 0.55) * v.s, (W - 1) * v.s, v.s * 0.3)
                  ctx.fillStyle = a.power > 0.8 ? '#ff6b4a' : '#ffd34d'
                  ctx.fillRect(
                    v.ox + v.s * 0.5,
                    v.oy + (H - 0.55) * v.s,
                    (W - 1) * a.power * v.s,
                    v.s * 0.3,
                  )
                }
                const yourBall =
                  sh?.who === 0
                    ? moving
                    : st.phase === 'cpu' || st.phase === 'between' || st.phase === 'done'
                      ? null
                      : st.ball
                if (yourBall) drawBall(ctx, v, yourBall, L.you)
                const theirs = sh?.who === 1 ? moving : st.cpuBall
                if (theirs) drawBall(ctx, v, theirs, L.cpu)
              },
            }
          }}
        />
      </div>

      {inMatch && <MatchSend lm={lm} />}
      {mode === 'play' && !shared && (
        <div className="lab-controls">
          {phase === 'between' && (
            <button className="btn" onClick={nextHole}>
              ▶ Hole {idx + 2}
            </button>
          )}
          {phase === 'done' && course.kind !== 'try' && (
            <button className="btn" onClick={() => start(course)}>
              ↻ Play again
            </button>
          )}
          {course.kind === 'try' && (phase === 'done' || phase === 'between') && (
            <button className="btn" onClick={() => setMode('build')}>
              ✎ Back to building
            </button>
          )}
          {phase !== 'done' && !(idx === 0 && strokes === 0 && phase === 'aim') && (
            <button className="btn btn-ghost" onClick={() => start(course)}>
              ↻ Start the round again
            </button>
          )}
        </div>
      )}

      {mode === 'build' && (
        <>
          <p className="mc-line" aria-live="polite">
            {keepNote ??
              (draftHole
                ? 'This hole can be played. Try it, keep it, or send it.'
                : 'The cup cannot be reached from the tee yet: open a way through.')}
          </p>
          <div className="lab-controls">
            <button
              className="btn"
              disabled={!draftHole}
              onClick={() => {
                setMode('play')
                start({ kind: 'try', holes: [draftHole!] })
              }}
            >
              ⛳ Try it
            </button>
            <button className="btn btn-ghost" disabled={!draftHole || full} onClick={keep}>
              {editing !== null
                ? `★ Keep as your hole ${editing + 1}`
                : full
                  ? `All ${MAX_HOLES} kept`
                  : '★ Keep it'}
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => {
                if (!mayReplace()) return
                setDraft(BLANK)
                setEditing(null)
                setWas(null)
              }}
            >
              ＋ New blank hole
            </button>
            <label className="pt-from">
              <span>Start from</span>
              <select
                value=""
                onChange={(e) => {
                  const h = COURSE[Number(e.target.value)]
                  if (h && mayReplace()) {
                    setDraft(writeHole(h))
                    setEditing(null)
                    setWas(null)
                  }
                }}
              >
                <option value="">a hole on the course…</option>
                {COURSE.map((h, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {h.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {draftHole && (
            <CopyLink
              text={`Try my mini golf hole:\n${here()}#lab?demo=putt&hole=${pack(draft)}`}
              label="Copy a link to this hole"
            />
          )}
          {saved.holes.length > 0 && (
            <section className="fw-panel" aria-label="Your holes">
              <h3 className="fw-h">Your holes</h3>
              <ol className="pt-mine">
                {saved.holes.map((hText, i) => (
                  <li key={i} className={editing === i ? 'is-editing' : ''}>
                    <span>Hole {i + 1}</span>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        if (!mayReplace()) return
                        setDraft(hText)
                        setEditing(i)
                        setWas(hText)
                        setRemoving(null)
                        /* a kept hole, so not unsaved until it is changed */
                        kept.markSaved()
                      }}
                    >
                      ✎ Edit
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        if (removing !== i) return setRemoving(i)
                        /* moving the index of a kept hole is not an edit of it */
                        const clean = !kept.unsaved
                        setSaved((s) => ({ ...s, holes: s.holes.filter((_, k) => k !== i) }))
                        setRemoving(null)
                        if (editing === i) {
                          /* what is on the board is no longer a copy of anything kept */
                          setEditing(null)
                          setWas(null)
                        } else if (editing !== null && editing > i) {
                          setEditing(editing - 1)
                          if (clean) kept.markSaved()
                        }
                      }}
                    >
                      {removing === i ? 'Really remove?' : '✕ Remove'}
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}

      {!shared && (
        <p className="sun-reading">
          <span className="muted">
            Against {LEVEL_NAMES[saved.level]}: won {r.won}, lost {r.lost}
            {r.tied ? `, tied ${r.tied}` : ''}
            {r.best ? ` · best round on the course ${r.best}` : ''}
          </span>
        </p>
      )}
      {!shared && mode === 'play' && level !== saved.level && phase !== 'done' && (
        <p className="muted mc-note">The new level starts with the next round.</p>
      )}
      <div className="fw-panel">
        <section aria-label="Looks">
          <h3 className="fw-h">Look</h3>
          <div className="lab-controls" role="group" aria-label="Look">
            {THEMES.map((t) => (
              <button
                key={t}
                className="btn btn-ghost"
                aria-pressed={saved.theme === t}
                onClick={() => setSaved((s) => ({ ...s, theme: t }))}
              >
                {LOOK[t].name}
              </button>
            ))}
            <button
              className="btn btn-ghost"
              aria-pressed={saved.guide}
              onClick={() => setSaved((s) => ({ ...s, guide: !s.guide }))}
            >
              Show the line to the first bounce
            </button>
          </div>
        </section>
      </div>
      <p className="muted lab-hint">
        Mini golf against the computer. Drag back from anywhere on the hole and let go: the ball
        goes the other way, harder the further you pull. Grass rolls, sand drags, walls bounce, and
        water costs a stroke and puts you back where you played from. A ball arriving too fast runs
        over the cup. Play each hole out — after {PICK_UP} strokes it is picked up — and then the
        computer plays it; fewest strokes over the round wins. Easy, Fair and Hard all plan their
        putts the same way, and differ in how many they consider and how steady their hand is. Build
        your own holes too: paint grass, walls, sand and water, put down the tee and the cup, try
        it, keep up to {MAX_HOLES}, and send one to someone by link. In a call, 👥 With the call
        plays the course against a friend — each of you putting each hole out in turn — or the two
        of you on one ball against the computer’s.
      </p>
    </div>
  )
}
