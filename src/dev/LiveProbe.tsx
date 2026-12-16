import { useEffect, useMemo, useRef, useState } from 'react'
import type { Chairs, LiveRules } from '../lab/live/chairs'
import { LiveTable } from '../lab/live/LiveTable'
import { needsTwoWords } from '../lab/live/liveWords'
import { useLiveTable, type LiveGame } from '../lab/live/useLiveTable'
import type { Body } from '../lab/live/wire'

/**
 * ⚠️ DEV ONLY: a probe table on the dev call (`#dev-call?…&live=1`, src/dev/labCall.ts), mounted
 * by GpuLab under whatever toy is on screen, so a live table can be played end to end on
 * scripts/park-stub-relay.mjs while no toy is listed in LIVE_TOYS (docs/2026-11-23-lab-live-tables
 * .md, step 6). Its `sub` is the toy on screen, so the party's `where`, presence, livePlay's stage
 * check and the cursors all behave as they will for a real toy.
 *
 * The game is the least that exercises a referee: four chairs, versus, one computer level that
 * scores a point every 700 ms; each starter presses Tap, which is an `in` to the referee; the
 * referee counts, sends `snap {scores, left}` at most ten times a second, and ends the round at
 * 30 points or after 20 s. Break makes the referee's next step throw (ROUND_BROKE). A referee that
 * takes the round over resumes from the last snapshot, so a handover keeps the score.
 *
 * GpuLab reaches this file only through `import.meta.env.DEV ? lazy(() => import(…)) : null` at
 * module scope, which folds to null in a production build: no chunk is emitted for it, the table,
 * the hook or the link. `Probe table (dev only)` is the string the bundle greps look for.
 */

const ROUND_MS = 20_000
const TO_WIN = 30
const CPU_EVERY_MS = 700
const SNAP_EVERY_MS = 100
const LEVELS = ['steady'] as const
const LEVEL_NAMES = ['Steady']

type Opts = Record<string, never>
type Result = { winner: number }
type Snap = { scores: number[]; left: number }

const readSnap = (x: unknown): Snap | null => {
  const s = x as Partial<Snap> | null
  return s &&
    typeof s === 'object' &&
    Array.isArray(s.scores) &&
    s.scores.length === 4 &&
    s.scores.every((n) => Number.isInteger(n) && n >= 0) &&
    typeof s.left === 'number'
    ? { scores: [...s.scores], left: s.left }
    : null
}

function rulesFor(sub: string, name: string): LiveRules<Opts> {
  return {
    sub,
    n: 4,
    modes: ['versus'],
    levels: LEVELS,
    readOpts: (x) => (x && typeof x === 'object' && !Array.isArray(x) ? {} : null),
    fresh: {},
    canStart: (c: Chairs<Opts>) =>
      c.chairs.filter((ch) => ch.id !== null || ch.cpu !== null).length >= 2
        ? null
        : needsTwoWords(name),
    takeMidRound: false,
    readResult: (x) => {
      const r = x as Partial<Result> | null
      return r && typeof r === 'object' && Number.isInteger(r.winner) && r.winner! >= 0
        ? { winner: r.winner! }
        : null
    },
  }
}

/** the referee's own copy of the round, on the tab that runs it */
type Game = {
  n: number
  scores: number[]
  start: number
  cpuAt: number
  sentAt: number
  over: boolean
}

export default function LiveProbe({ sub, name }: { sub: string; name: string }) {
  const [alone, setAlone] = useState(false)
  if (alone) return null
  return <ProbeTable sub={sub} name={name} onAlone={() => setAlone(true)} />
}

function ProbeTable({ sub, name, onAlone }: { sub: string; name: string; onAlone: () => void }) {
  const rules = useMemo(() => rulesFor(sub, name), [sub, name])
  const game = useRef<Game | null>(null)
  const lastK = useRef(new Map<string, number>())
  const breakNext = useRef(false)
  /* who plays which chair, and which chairs are computers, for the referee's step and its inputs */
  const starters = useRef<(string | null)[]>([])
  const cpus = useRef<number[]>([])
  const [shown, setShown] = useState<Snap | null>(null)

  const hooks = useMemo<LiveGame>(
    () => ({
      onClaim: (n, snap) => {
        const s = readSnap(snap)
        const now = performance.now()
        game.current = {
          n,
          scores: s?.scores ?? [0, 0, 0, 0],
          start: now - (s ? ROUND_MS - s.left : 0),
          cpuAt: now,
          sentAt: 0,
          over: false,
        }
        lastK.current.clear()
        setShown(s ?? { scores: [0, 0, 0, 0], left: ROUND_MS })
        return true
      },
      onBody: (b: Body, from: string, uid: string) => {
        if (b.t === 'snap') {
          const s = readSnap(b.s)
          if (s) setShown(s)
          return
        }
        if (b.t !== 'in') return
        const g = game.current
        if (!g || g.n !== b.r || g.over) return
        /* a repeat by the relay's socket and its count is dropped */
        if ((lastK.current.get(from) ?? -1) >= b.k) return
        lastK.current.set(from, b.k)
        const chair = starters.current.indexOf(uid)
        if (chair >= 0) g.scores[chair]++
      },
    }),
    [],
  )
  const t = useLiveTable(rules, hooks)
  const table = t.table
  const on = table?.round.phase === 'on'
  const n = table?.round.n ?? 0
  starters.current = table?.round.starters ?? []
  cpus.current = table
    ? table.chairs.flatMap((ch, i) =>
        ch.cpu !== null && table.round.starters[i] === null ? [i] : [],
      )
    : []

  // the referee's step, ten times a second, on the tab that runs the round
  const runs = t.runsHere && on
  const { runStep, send, act } = t
  useEffect(() => {
    if (!runs) return
    const i = setInterval(() => {
      runStep(() => {
        const g = game.current
        if (!g || g.n !== n || g.over) return
        if (breakNext.current) {
          breakNext.current = false
          throw new Error('the probe table broke on purpose')
        }
        const now = performance.now()
        while (now - g.cpuAt >= CPU_EVERY_MS) {
          g.cpuAt += CPU_EVERY_MS
          for (const c of cpus.current) g.scores[c]++
        }
        const left = Math.max(0, ROUND_MS - (now - g.start))
        const best = Math.max(...g.scores)
        if (best >= TO_WIN || left === 0) {
          g.over = true
          act({ t: 'over', n, result: { winner: g.scores.indexOf(best) } })
          return
        }
        if (now - g.sentAt >= SNAP_EVERY_MS) {
          g.sentAt = now
          const s = { scores: [...g.scores], left: Math.round(left) }
          send({ t: 'snap', s })
          setShown(s)
        }
      })
    }, SNAP_EVERY_MS)
    return () => clearInterval(i)
  }, [runs, n, runStep, send, act])

  const me = t.view.me
  const mine = table ? table.round.starters.indexOf(me) : -1
  const tap = () => {
    const g = game.current
    if (t.runsHere && g && g.n === n && !g.over) {
      g.scores[mine]++
      return
    }
    send({ t: 'in', i: 1 })
  }
  const result = table?.round.phase === 'over' ? (table.round.result as Partial<Result>) : null

  return (
    <div className="live-probe">
      <LiveTable t={t} rules={rules} levelNames={LEVEL_NAMES} onAlone={onAlone} />
      {t.live && table && (
        <section className="live-table" aria-label="Probe table (dev only)">
          <h3 className="live-head">Probe table (dev only)</h3>
          {on && shown && (
            <p className="live-line live-probe-score">
              {table.round.starters
                .map(
                  (id, i) =>
                    `${id === me ? 'You' : id ? (t.view.name(id) ?? 'a friend') : 'Computer'} ${shown.scores[i]}`,
                )
                .join(' · ')}{' '}
              · {Math.ceil(shown.left / 1000)} s left
            </p>
          )}
          {result && typeof result.winner === 'number' && (
            <p className="live-line live-probe-result">
              Round {n}: chair {result.winner + 1} won.
            </p>
          )}
          {on && (
            <div className="live-controls">
              {mine >= 0 && t.begun && (
                <button type="button" className="btn live-btn live-probe-tap" onClick={tap}>
                  Tap
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost live-btn live-probe-break"
                onClick={() => (breakNext.current = true)}
              >
                Break
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
