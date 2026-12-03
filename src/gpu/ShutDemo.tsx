import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  EXPECT,
  LEVELS,
  LOOKS,
  ROLLS,
  SHUT_CHANCE,
  SHUT_KEY,
  chooseDice,
  chooseWay,
  newTurn,
  oneDieAllowed,
  pick,
  readSaved,
  roll,
  rollTotal,
  score,
  sum,
  tilesOf,
  ways,
  type Level,
  type Saved,
  type Turn,
} from './shut'
import { motionReduced as reduced } from '../ui/motion'
import { DieFace } from './DieFace'
import { useKept } from './kept'
import { type ShutGame } from './shutRoom'
import { useLabMatch } from '../lab/matches/useLabMatch'
import { MatchBar, MatchSend } from '../lab/matches/MatchBar'
import { onlyCombo } from '../lab/matches/forced'
import { MatchChallenge } from '../lab/matches/MatchChallenge'
import { useSignedIn } from '../lab/matches/useSignedIn'
import { otherName } from '../lab/matches/words'
import { BeatBanner, BeatShare } from '../lab/BeatShare'
import { useChallenge } from '../lab/useChallenge'
import { dealRand, newSeed, outcome, verdict, type Beat } from '../lab/beat'

type Mode = 'bot' | 'alone'
type Whose = 'you' | 'computer' | 'done'
const LEVEL_NAMES: Record<Level, string> = { easy: 'Easy', fair: 'Fair', hard: 'Hard' }
const LOOK_NAMES: Record<Saved['look'], string> = { wood: 'Wood', felt: 'Felt', brass: 'Brass' }
const TILES = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const ALONE = 'Alone: shut as many as you can. Roll.'
const and = (t: number[]) =>
  t.length > 1 ? `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}` : String(t[0] ?? '')
/** what the best player expects to be left with after rolling one die or two here */
const expectBy = (up: number, n: 1 | 2) =>
  ROLLS[n].reduce((s, { roll: r, p }) => {
    const w = ways(up, r)
    return s + p * (w.length ? Math.min(...w.map((x) => EXPECT[up & ~x])) : sum(up))
  }, 0)

/** how many tiles make a total: at most four, since 1 + 2 + 3 + 4 + 5 is past twelve */
const COUNT = ['', 'one', 'two', 'three', 'four']

export function ShutDemo() {
  const [saved, setSaved] = useKept(SHUT_KEY, readSaved)
  /** a friend's turn alone to beat, from the address: it opens on their seed */
  const [challenge, leaveChallenge] = useChallenge('shut')
  const [mode, setMode] = useState<Mode>(() => (challenge ? 'alone' : 'bot'))
  /**
   * The seed a turn alone rolls from, so any turn alone can be sent as a link: its k-th roll is
   * `dealRand(seed, k, 0)`, and one die is the first of the same two (see beat.ts `dealRand`).
   * shut.test.ts writes that call out again to pin the luck.
   */
  const [seed, setSeed] = useState(() => challenge?.seed ?? newSeed())
  const rollNo = useRef(0)
  const [level, setLevel] = useState<Level>(saved.level)
  const [whose, setWhose] = useState<Whose>('you')
  const [yours, setYours] = useState<Turn>(newTurn)
  const [theirs, setTheirs] = useState<Turn>(newTurn)
  /** the tiles the computer is about to shut, shown a moment before they go */
  const [aiming, setAiming] = useState(0)
  const [roller, setRoller] = useState(0)
  const [line, setLine] = useState(
    challenge
      ? ALONE
      : 'Roll, then shut tiles that add up to the roll. Lowest total left wins; shut them all to shut the box.',
  )
  const recorded = useRef(false)

  const t = whose === 'computer' ? theirs : yours
  const mine = whose === 'you'
  const best =
    saved.odds && mine && yours.live
      ? ways(yours.up, rollTotal(yours)).reduce(
          (b, x) => (EXPECT[yours.up & ~x] < EXPECT[yours.up & ~b] ? x : b),
          ways(yours.up, rollTotal(yours))[0] ?? 0,
        )
      : 0

  /** your turn is over: alone, the score; against the computer, its turn */
  const yoursDone = (u: Turn) => {
    const s = score(u)
    if (mode === 'alone') {
      setWhose('done')
      // a turn on a link's seed is practice: the link's dice can be learned by heart
      const result: Beat = { game: 'shut', seed, left: s }
      if (challenge && outcome(result, challenge) !== null) {
        setLine(
          `${s === 0 ? '🎉 You shut the box!' : `No way to make ${rollTotal(u)}: ${s} left.`}${verdict(result, challenge)}`,
        )
        return
      }
      const record = saved.best === null || s < saved.best
      setSaved((x) => ({
        ...x,
        turns: x.turns + 1,
        shut: x.shut + (s === 0 ? 1 : 0),
        best: x.best === null ? s : Math.min(x.best, s),
      }))
      setLine(
        s === 0
          ? '🎉 You shut the box!'
          : `No way to make ${rollTotal(u)}: ${s} left${record ? ' — your best yet!' : '.'}`,
      )
      return
    }
    setWhose('computer')
    setTheirs(newTurn())
    setLine(
      s === 0
        ? '🎉 You shut the box! The computer must do the same to draw…'
        : `No way to make ${rollTotal(u)}: you are left with ${s}. The computer’s turn…`,
    )
  }

  // the computer's turn, a step at a time: roll, the tiles it will shut, shut them, roll again
  useEffect(() => {
    if (whose !== 'computer') return
    const wait = reduced() ? 250 : 750
    const timer = window.setTimeout(() => {
      if (theirs.over) {
        setWhose('done')
        return
      }
      if (!theirs.live) {
        const n = chooseDice(theirs.up, level)
        setRoller((k) => k + 1)
        const next = roll(theirs, n, Math.random)
        setTheirs(next)
        setLine(
          next.over
            ? `The computer rolls ${rollTotal(next)} and cannot make it.`
            : `The computer rolls ${rollTotal(next)}${n === 1 ? ' on one die' : ''}…`,
        )
        return
      }
      if (!aiming) {
        setAiming(chooseWay(theirs.up, rollTotal(theirs), level, Math.random))
        return
      }
      let next = theirs
      for (const tile of tilesOf(aiming)) next = pick(next, tile)
      setLine(`The computer shuts ${and(tilesOf(aiming))}.`)
      setAiming(0)
      setTheirs(next)
    }, wait)
    return () => window.clearTimeout(timer)
  }, [whose, theirs, aiming, level])

  // the end of a game against the computer: who left less, recorded once
  useEffect(() => {
    if (whose !== 'done' || mode !== 'bot' || recorded.current) return
    recorded.current = true
    const me = score(yours)
    const it = score(theirs)
    const r = me < it ? 'won' : me > it ? 'lost' : 'drawn'
    setSaved((s) => ({
      ...s,
      record: { ...s.record, [level]: { ...s.record[level], [r]: s.record[level][r] + 1 } },
    }))
    setLine(
      r === 'won'
        ? `🏆 You left ${me}, the computer ${it} — you win!`
        : r === 'lost'
          ? `The computer left ${it}, you ${me} — it wins.`
          : `${me} each — a draw.`,
    )
    // only the end of a game records it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whose])

  /* ── a match by turns, when the address names one (src/lab/matches/useLabMatch.ts). The server
     rolls every die (shutRoom.ts): tiles are picked towards the roll it made and go on the tile
     that makes them add up; Roll two and Roll one go on the press. With only one way to make the
     total, a tap on any of its tiles sends them all (forced.ts) — never without that tap. */
  const lm = useLabMatch('shut')
  const inMatch = !!lm.id
  const signedIn = useSignedIn()
  const mg = inMatch ? (lm.shown as ShutGame | null) : null
  const [mPicked, setMPicked] = useState(0)
  const pickKey = mg ? `${mg.log.length}|${lm.hasPending}` : ''
  useEffect(() => setMPicked(0), [pickKey])
  const wasInMatch = useRef(inMatch)
  useEffect(() => {
    if (wasInMatch.current && !inMatch) fresh('bot')
    wasInMatch.current = inMatch
    // only leaving the match starts a game
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMatch])
  /* a link opened while this toy is already up starts a turn alone on its seed; and a link that
     leaves the address some other way than Leave (Back, say) takes its turn with it, so a turn on
     its seed never goes on to record as the reader's own. ⚠️ THE LINK, NOT ITS SEED: a friend's
     reply is on the same seed as the link already up, and comparing seeds left the turn under way
     under the reply's banner */
  const lastLink = useRef(challenge)
  useEffect(() => {
    const was = lastLink.current
    lastLink.current = challenge
    if (!inMatch && challenge && challenge !== was) fresh('alone', saved.level, challenge.seed)
    else if (!inMatch && !challenge && mode === 'alone' && was && seed === was.seed)
      fresh('alone', saved.level, newSeed())
    // fresh is rebuilt every render; only a new challenge should run this
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challenge])

  /** a new turn; alone, on the link's seed while one is up (a retry), or on `s`, or a new one */
  const fresh = (m: Mode = mode, lv: Level = saved.level, s?: number) => {
    recorded.current = false
    setMode(m)
    setLevel(lv)
    setSeed(s ?? challenge?.seed ?? newSeed())
    rollNo.current = 0
    setWhose('you')
    setYours(newTurn())
    setTheirs(newTurn())
    setAiming(0)
    setLine(m === 'alone' ? ALONE : 'Your turn first. Roll.')
  }
  const rollMine = (n: 1 | 2) => {
    if (!mine || yours.live || yours.over) return
    if (n === 1 && !oneDieAllowed(yours.up)) return
    setRoller((k) => k + 1)
    const next = roll(
      yours,
      n,
      mode === 'alone' ? dealRand(seed, rollNo.current++, 0) : Math.random,
    )
    setYours(next)
    if (next.over) yoursDone(next)
    else setLine(`You rolled ${rollTotal(next)}. Shut tiles that add up to it.`)
  }
  const tap = (tile: number) => {
    if (!mine || !yours.live) return
    const next = pick(yours, tile)
    if (next === yours) {
      setLine(`That would go past ${rollTotal(yours)}.`)
      return
    }
    setYours(next)
    if (next.over) yoursDone(next)
    else if (!next.live) setLine(`Shut. ${sum(next.up)} still up — roll again.`)
    else setLine(`${sum(next.picked)} of ${rollTotal(next)} picked.`)
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key.toLowerCase()
    if (/^[1-9]$/.test(e.key)) tap(Number(e.key))
    else if (k === 'r' || k === ' ') rollMine(2)
    else if (k === 'o') rollMine(1)
    else return
    e.preventDefault()
  }

  const record = saved.record[saved.level]
  const showDice = t.dice.length > 0
  if (inMatch) {
    const v = lm.view
    const together = v?.mode === 'together'
    const me: 0 | 1 = together ? 0 : v?.you === 1 ? 1 : 0
    const them: 0 | 1 = me === 0 ? 1 : 0
    const theirName = !v ? 'They' : together ? 'The computer' : otherName(v)
    const named = (side: 0 | 1) => (side === me ? (together ? 'You two' : 'You') : theirName)
    // the box on show: the one being played, or mine once both are done
    const shown = mg ? (mg.turn ?? me) : me
    const up = mg ? mg.up[shown] : 0b111111111
    const total = mg ? mg.dice.reduce((a, d) => a + d, 0) : 0
    const canShut = lm.canPlay && mg?.due === 'shut'
    /** the one set of tiles that makes the total, while nothing is picked; null for a choice */
    const only = canShut && mPicked === 0 ? onlyCombo(tilesOf(up), total) : null
    const tap = (tile: number) => {
      const bit = 1 << (tile - 1)
      if (!canShut || !(up & bit)) return
      if (only?.includes(tile)) {
        lm.play({ shut: only.reduce((a, t) => a | (1 << (t - 1)), 0) }, { only: true })
        return
      }
      const next = mPicked ^ bit
      if (sum(next) > total) return
      setMPicked(next)
      if (sum(next) === total) lm.play({ shut: next })
    }
    /** two tiles or more: "the 4 and the 5", "the 1, the 3 and the 5" */
    const listed = (ts: number[]) =>
      `${ts
        .slice(0, -1)
        .map((t) => `the ${t}`)
        .join(', ')} and the ${ts[ts.length - 1]}`
    const said = !mg
      ? ''
      : mg.turn === null
        ? (() => {
            const [a, b] = [sum(mg.up[me]), sum(mg.up[them])]
            return a < b
              ? `🏆 ${together ? 'You two leave' : 'You leave'} ${a}, ${theirName} ${b}.`
              : a > b
                ? `${theirName} ${b === 0 ? 'shut the box' : `left ${b}`}; ${together ? 'you two' : 'you'} left ${a}.`
                : `Both left ${a}: a draw.`
          })()
        : mg.turn === me
          ? lm.sending
            ? mg.due === 'dice'
              ? 'The 7, 8 and 9 are down: one die or two next.'
              : 'The server rolls next.'
            : lm.hasPending
              ? 'Not sent yet: send it again.'
              : mg.due === 'dice'
                ? 'The 7, 8 and 9 are down: roll one die or two.'
                : only && only.length > 1
                  ? `${total} to shut, and only ${listed(only)} make it: a tap on ${only.length === 2 ? 'either shuts both' : 'any of them shuts them all'}.`
                  : canShut
                    ? `${total} to shut: pick tiles that add up to it.`
                    : 'Your teammate’s pick.'
          : me === 1
            ? `${theirName} plays first; your box is next.`
            : mg.up[me] === 0
              ? `You shut the box! ${theirName} is playing theirs.`
              : `You left ${sum(mg.up[me])}. ${theirName} is playing their box.`
    return (
      <div className={`lab-keys xb-room is-${saved.look}`}>
        <MatchBar lm={lm} sides={['the first box', 'the second box']} />
        {mg && (
          <div className="dice-scores">
            {([me, them] as (0 | 1)[]).map((side) => (
              <div key={side} className={`dice-score${mg.turn === side ? ' is-up' : ''}`}>
                <span>{named(side)}</span>
                <strong>{side === them && mg.turn === me ? '—' : sum(mg.up[side])}</strong>
                <span className="muted">still up</span>
              </div>
            ))}
          </div>
        )}
        {said && (
          <p className="mc-line xb-said" aria-live="polite">
            {said}
          </p>
        )}
        {mg && (
          <div className="xb-box">
            <p className="xb-whose">{shown === me ? 'Your box' : `${theirName}’s box`}</p>
            <div className="xb-tiles" role="group" aria-label="The tiles: press one to shut it">
              {TILES.map((tile) => {
                const bit = 1 << (tile - 1)
                const isUp = (up & bit) !== 0
                const picked = (mPicked & bit) !== 0
                /** how many tiles the only way to make the total has, if this is one of them */
                const lit = only && only.length > 1 && only.includes(tile) ? only.length : 0
                return (
                  <button
                    key={tile}
                    className={[
                      'xb-tile',
                      isUp ? '' : 'is-down',
                      picked ? 'is-picked' : '',
                      lit ? 'is-advised' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    disabled={!canShut || !isUp}
                    aria-pressed={picked}
                    aria-label={`${tile}: ${isUp ? (picked ? 'picked' : 'up') : 'shut'}${lit ? `, one of the only ${COUNT[lit]} that make ${total}` : ''}`}
                    onClick={() => tap(tile)}
                  >
                    {tile}
                  </button>
                )
              })}
            </div>
            <div className="dice-row" aria-live="off">
              {mg.dice.length ? (
                mg.dice.map((d, i) => (
                  <span
                    key={i}
                    className="die is-kept"
                    role="img"
                    aria-label={`A die showing ${d}`}
                  >
                    <DieFace face={d} />
                  </span>
                ))
              ) : (
                <span className="muted xb-nodice">No dice on the table</span>
              )}
            </div>
            {lm.canPlay && mg.due === 'dice' && (
              <div className="lab-controls xb-roll">
                <button className="btn" onClick={() => lm.play({ dice: 2 })}>
                  🎲🎲 Roll two
                </button>
                <button className="btn btn-ghost" onClick={() => lm.play({ dice: 1 })}>
                  🎲 Roll one
                </button>
              </div>
            )}
          </div>
        )}
        <MatchSend lm={lm} />
      </div>
    )
  }

  /** a turn alone that is over, as it would be sent */
  const result: Beat | null =
    mode === 'alone' && whose === 'done' ? { game: 'shut', seed, left: score(yours) } : null
  return (
    <div className={`lab-keys xb-room is-${saved.look}`}>
      {challenge && mode === 'alone' && (
        <BeatBanner
          beat={challenge}
          onLeave={() => {
            leaveChallenge()
            fresh('alone', saved.level, newSeed())
          }}
        />
      )}
      <div className="lab-controls">
        <div className="lab-group" role="group" aria-label="Opponent">
          <button
            className="btn btn-ghost"
            aria-pressed={mode === 'bot'}
            onClick={() => {
              if (challenge) leaveChallenge()
              fresh('bot')
            }}
          >
            Against the computer
          </button>
          <button
            className="btn btn-ghost"
            aria-pressed={mode === 'alone'}
            onClick={() => fresh('alone')}
          >
            Alone
          </button>
        </div>
        {mode === 'bot' && (
          <div className="lab-group" role="group" aria-label="How well the computer plays">
            {LEVELS.map((l) => (
              <button
                key={l}
                className="btn btn-ghost"
                aria-pressed={saved.level === l}
                onClick={() => {
                  setSaved((s) => ({ ...s, level: l }))
                  if (whose === 'done' || (!yours.dice.length && mine)) fresh(mode, l)
                }}
              >
                {LEVEL_NAMES[l]}
              </button>
            ))}
          </div>
        )}
        <button className="btn btn-ghost" onClick={() => fresh()}>
          ↻ {mode === 'alone' ? 'New turn' : 'New game'}
        </button>
        {signedIn && mode === 'bot' && (
          <MatchChallenge demo="shut" settings={{}} levelNames={LEVEL_NAMES} />
        )}
      </div>
      <div className="dice-scores">
        <div className={`dice-score${mine ? ' is-up' : ''}`}>
          <span>You</span>
          <strong>{sum(yours.up)}</strong>
          <span className="muted">still up</span>
        </div>
        {mode === 'bot' ? (
          <div className={`dice-score${whose === 'computer' ? ' is-up' : ''}`}>
            <span>The computer · {LEVEL_NAMES[level].toLowerCase()}</span>
            <strong>{whose === 'you' ? '—' : sum(theirs.up)}</strong>
            <span className="muted">still up</span>
          </div>
        ) : (
          <div className="dice-score">
            <span>Best alone</span>
            <strong>{saved.best ?? '—'}</strong>
            <span className="muted">
              shut {saved.shut} in {saved.turns}
            </span>
          </div>
        )}
      </div>
      <p className="mc-line" aria-live="polite">
        {line}
      </p>
      {result && <BeatShare beat={result} answering={challenge} />}

      <div className="xb-box" onKeyDown={onKey}>
        <p className="xb-whose">{whose === 'computer' ? 'The computer’s box' : 'Your box'}</p>
        <div
          className="xb-tiles"
          role="group"
          aria-label="The tiles: press one, or its number, to shut it"
        >
          {TILES.map((tile) => {
            const bit = 1 << (tile - 1)
            const up = (t.up & bit) !== 0
            const picked = (t.picked & bit) !== 0 || (whose === 'computer' && (aiming & bit) !== 0)
            return (
              <button
                key={tile}
                className={[
                  'xb-tile',
                  up ? '' : 'is-down',
                  picked ? 'is-picked' : '',
                  best & bit ? 'is-advised' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={!mine || !yours.live || !up}
                aria-pressed={picked}
                aria-label={`${tile}: ${up ? (picked ? 'picked' : 'up') : 'shut'}${best & bit ? ', in the best way' : ''}`}
                onClick={() => tap(tile)}
                data-focus-next=".xb-tile:not(:disabled) || .xb-roll .btn:not(:disabled)"
              >
                {tile}
              </button>
            )
          })}
        </div>
        <div className="dice-row" aria-live="off">
          {showDice ? (
            t.dice.map((d, i) => (
              <span
                key={`${i}-${roller}`}
                className={`die is-kept${reduced() ? '' : ' xb-tumble'}`}
                role="img"
                aria-label={`A die showing ${d}`}
              >
                <DieFace face={d} />
              </span>
            ))
          ) : (
            <span className="muted xb-nodice">No dice rolled yet</span>
          )}
        </div>
        <div className="lab-controls xb-roll">
          <button
            className="btn"
            onClick={() => rollMine(2)}
            disabled={!mine || yours.live || yours.over}
            data-focus-next=".xb-tile:not(:disabled)"
          >
            🎲🎲 Roll two
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => rollMine(1)}
            disabled={!mine || yours.live || yours.over || !oneDieAllowed(yours.up)}
            data-focus-next=".xb-tile:not(:disabled)"
          >
            🎲 Roll one
          </button>
        </div>
        {saved.odds && mine && !yours.over && (
          <p className="muted xb-odds">
            {yours.live
              ? best
                ? `Best: shut ${and(tilesOf(best))} — leaves ${EXPECT[yours.up & ~best].toFixed(1)} to expect.`
                : ''
              : `Expect to be left with ${expectBy(yours.up, 2).toFixed(1)} on two dice${oneDieAllowed(yours.up) ? `, ${expectBy(yours.up, 1).toFixed(1)} on one` : ''}; a ${(SHUT_CHANCE[yours.up] * 100).toFixed(1)}% chance to shut the box from here.`}
          </p>
        )}
      </div>

      {mode === 'bot' && (
        <p className="sun-reading">
          <span className="muted">
            On {LEVEL_NAMES[saved.level]}: won {record.won}, lost {record.lost}
            {record.drawn ? `, drawn ${record.drawn}` : ''}
          </span>
        </p>
      )}
      <div className="fw-panel">
        <section aria-label="Looks and help">
          <h3 className="fw-h">Box</h3>
          <div className="lab-controls" role="group" aria-label="Look">
            {LOOKS.map((l) => (
              <button
                key={l}
                className="btn btn-ghost"
                aria-pressed={saved.look === l}
                onClick={() => setSaved((s) => ({ ...s, look: l }))}
              >
                {LOOK_NAMES[l]}
              </button>
            ))}
            <button
              className="btn btn-ghost"
              aria-pressed={saved.odds}
              onClick={() => setSaved((s) => ({ ...s, odds: !s.odds }))}
            >
              Show the odds
            </button>
          </div>
        </section>
      </div>
      <p className="muted lab-hint">
        Nine tiles, 1 to 9. Roll two dice and shut any tiles still up that add up to the roll — one
        tile or several — then roll again, until a roll cannot be made from what is left. Add up the
        tiles still up: lower is better, and none at all is shutting the box. Once the 7, 8 and 9
        are down you may roll one die instead of two. Against the computer, you each take a turn and
        the lower total wins. Easy shuts any way that adds up; Fair the fewest tiles, the biggest;
        Hard has worked out every one of the 512 ways the tiles can stand and plays the best — it
        shuts the box about one turn in ten. Show the odds marks its choice for you. Keys: R or
        Space rolls two, O rolls one, 1 to 9 pick tiles.
      </p>
    </div>
  )
}
