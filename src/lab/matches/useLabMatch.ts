import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { peekPersistedUserId } from '../../finance/auth'
import { TOY_EVENT, hashParam } from '../links'
import { SIGN_IN_TO_SEE } from './errors'
import {
  MatchError,
  acceptMatch,
  challenge,
  claimMatch,
  declineMatch,
  getMatch,
  resignMatch,
  sendMove,
  type MatchView,
  type Seat,
} from './cloud'
import { matchToy } from './games'
import { useNudge } from './nudge'
import { useMatchChat } from './useMatchChat'
import { matchHash } from './words'

/**
 * The match the address names, for one toy: `#lab?demo=chess&match=<id>`.
 *
 * ⚠️ THE ADDRESS IS THE ONLY WAY IN, ON PURPOSE. Your games, the bell, a bookmark and a pasted link
 * all arrive here the same way, so they can never open different things. The link is not a key:
 * `lab_match_get` answers only the match's two players, still friends, and gives anybody else the
 * answer a match that never existed gets.
 *
 * ⚠️ A MOVE GOES BY THE ACT THAT MAKES IT, as it does on a call's table. `play` reads the toy's row
 * in games.ts (`MatchTurn`): on a `tap` toy the tap that completes the move sends it — the point,
 * the pit, the landing that finishes a path, the press that names it — and on a `perform` toy the
 * moment the performance is a move does (a ball let go, a putt released); only a `confirm` toy
 * proposes it and waits for Send, with Undo beside it (Pool's shot and Backgammon's whole turn;
 * every row says why). `choose` proposes on any toy, for the one move whose confirm belongs to
 * the move rather than the toy: Sea battle's first shot, which also fixes the fleet for the game.
 * Whatever goes, `lab-move` plays it by the toy's own rules against the board at `seq` and refuses
 * it if somebody moved first. Nothing is ever sent without the player's own act, and a forced
 * move is never played for them (forced.ts): `only` says the turn had one move, and the caller
 * passes it only from the player's tap on that move.
 *
 * ⚠️ A MOVE ON ITS WAY IS SHOWN, AND IS THE ONLY ONE. For the round trip it is `flying`: on the
 * board (`shown`), `sending` true, `canPlay` false — a tap that looked as if it did nothing would be
 * tapped again. And it is held by a ref, not by state, because two taps inside one tick see the
 * same render: measured before this, two commits in one act both returned true and sent seq 3
 * twice. The second is refused here instead of by the server.
 *
 * ⚠️ HOW IT CAN FAIL DECIDES WHAT IS KEPT. A send that never reached the server (MatchError status
 * 0: no network, or an answer this page could not read) keeps the move, on the board, with Send
 * again — retried at the same `seq`, so a send that did land comes back 409 and the board reloads
 * with it. A refusal (409, 403, 400…) drops the move at once, so the board is the server's again,
 * and says why at the thumb (`sendError`), where the bar's own line may be scrolled away; a 409
 * also reloads, since the board moved on. Undo is offered only where the move was chosen, never
 * for a performance (`canUndo`).
 *
 * ⚠️ AND A LOST SEND MAY HAVE LANDED, so what said it failed goes with the move. Two things find
 * that out: a look that brings a later board (the connection coming back is one), and Send again
 * coming back 409. Measured before this, both left "The move could not be sent" or "it is not your
 * turn" up as an alert, under a board showing the move played and the friend to move. The look's
 * board is the answer to both, so neither says anything at the thumb.
 *
 * `commit` is the older way to send on the act, for toys that show no Send bar at all (curling,
 * darts, lamps and the card games): it takes the same guard and the same flight, and a failure of
 * either kind drops the move with its sentence in the bar, as it always has, because a kept move
 * there would have no Send again to press.
 */
export type LabMatch = ReturnType<typeof useLabMatch>

/**
 * a move as it is sent: what it is, and the board (`seq`) it was made on; `lost` once a send of it
 * heard nothing back, which says the page never got an answer, not that the server never got it
 */
type Move = { m: unknown; at: number; lost?: true }

/** the match id in the address, if the address is about this toy */
const idFor = (demo: string) =>
  /^#lab(\?|$)/.test(location.hash) && hashParam('demo') === demo ? hashParam('match') : null

/** how often an open match looks again while it waits on the other player */
const WATCH_MS = 20000

/**
 * `preview: false` for a toy where seeing the move played would give it away — a pool shot, whose
 * outcome IS the physics. Its chosen move is shown as itself (the aim), never applied, and only
 * the server's answer moves anything.
 */
export function useLabMatch(
  demo: string,
  {
    preview = true,
    bring,
  }: {
    preview?: boolean
    /** what accepting brings, for a toy that keeps the friend's side hidden: their fleet */
    bring?: () => unknown
  } = {},
) {
  const [id, setId] = useState<string | null>(() => idFor(demo))
  const [view, setView] = useState<MatchView | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** the match is closed to whoever is looking because they are not signed in */
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [busy, setBusy] = useState(false)
  /** a move waiting on Send: chosen on a confirm toy, or kept after a send that never arrived */
  const [chosen, setChosen] = useState<Move | null>(null)
  /** the move on its way to `lab-move`, shown on the board until the answer lands */
  const [flying, setFlying] = useState<Move | null>(null)
  /** why the last send did not land, said at the thumb until the next move, or until a look shows
   *  the board past a move kept after a lost send (see the returned `sendError`) */
  const [sendError, setSendError] = useState<string | null>(null)
  /* ⚠️ A REF, so a second tap in the same tick sees the first: state would not have rendered yet */
  const inFlight = useRef(false)
  /* ⚠️ A GENERATION, so an answer for a match you have already left never lands on the next one */
  const gen = useRef(0)

  useEffect(() => {
    const on = () => setId(idFor(demo))
    window.addEventListener('hashchange', on)
    window.addEventListener(TOY_EVENT, on)
    return () => {
      window.removeEventListener('hashchange', on)
      window.removeEventListener(TOY_EVENT, on)
    }
  }, [demo])

  const load = useCallback(async () => {
    if (!id) return
    const g = gen.current
    /* signed out, nothing to ask: every match function is closed to anon, and the answer would be
       Postgres's own "permission denied", so say what would open it instead */
    if (!peekPersistedUserId()) {
      setView(null)
      setError(SIGN_IN_TO_SEE)
      setNeedsSignIn(true)
      return
    }
    try {
      const v = await getMatch(id)
      if (g !== gen.current) return
      if (v.demo !== demo) {
        setView(null)
        setError('This link is for a different toy.')
        return
      }
      setView(v)
      setError(null)
      setNeedsSignIn(false)
    } catch (e) {
      if (g !== gen.current) return
      setError(e instanceof Error ? e.message : 'The match could not be loaded.')
      const status = e instanceof MatchError ? e.status : 0
      setNeedsSignIn(status === 401)
      if (status === 404 || status === 401) setView(null)
    }
  }, [id, demo])

  useEffect(() => {
    gen.current++
    /* whatever the last match had on its way is that match's: its answer will not land here, and
       neither may its busy, or the next match opens with every button greyed out */
    inFlight.current = false
    setBusy(false)
    setView(null)
    setError(null)
    setNeedsSignIn(false)
    setChosen(null)
    setFlying(null)
    setSendError(null)
    void load()
  }, [load])

  /* ── looking again: on the way back to the tab, and every so often while it waits on them */
  const waiting =
    !!view &&
    ((view.status === 'active' && view.turn !== view.you) ||
      (view.status === 'invited' && view.you === 0))
  useEffect(() => {
    if (!id) return
    const look = () => {
      if (document.visibilityState === 'visible') void load()
    }
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    window.addEventListener('online', look)
    const t = waiting ? window.setInterval(look, WATCH_MS) : 0
    return () => {
      window.removeEventListener('focus', look)
      document.removeEventListener('visibilitychange', look)
      window.removeEventListener('online', look)
      window.clearInterval(t)
    }
  }, [id, load, waiting])

  /* ── the nudge: the other player's page looks again the moment this one acts, while both have
     the match open (nudge.ts); the looks above stay, since a nudge is never relied on */
  const chatReload = useRef<() => void>(() => {})
  const nudge = useNudge(
    id,
    !!view,
    () => void load(),
    () => chatReload.current(),
  )
  const tell = nudge.moved
  /* ── the match's chat: kept with the match, only its two players (useMatchChat.ts) */
  const chat = useMatchChat(id, !!view, nudge.said)
  chatReload.current = () => void chat.reload()

  /* ── the game, by the toy's own rules */
  const rules = useMemo(
    () => (view ? (matchToy(view.demo)?.rulesFor(view.settings) ?? null) : null),
    [view],
  )
  const game = useMemo(
    () => (rules && view && view.state !== undefined ? rules.decode(view.state) : null),
    [rules, view],
  )
  /** the side the viewer moves for: their own seat in versus, the team's (0) together */
  const side: Seat = view?.mode === 'together' ? 0 : (view?.you ?? 0)
  /* ⚠️ A MOVE BELONGS TO THE BOARD IT WAS MADE ON. A look that lands while one waits (the friend
     resigned, or a send whose answer was lost did land after all) has moved past it, so it is
     gone rather than shown on, or sent against, a board it was never made for. */
  const held = chosen && view?.seq === chosen.at ? chosen : null
  const ahead = flying && view?.seq === flying.at ? flying : held
  /** what the board shows: the move on its way, else the one waiting on Send, on the server's game */
  const shown = useMemo(
    () => (preview && rules && game && ahead ? rules.apply(game, ahead.m, side) : game),
    [preview, rules, game, ahead, side],
  )
  const sending = flying !== null
  const myTurn = !!view && view.status === 'active' && view.turn === view.you
  const canPlay =
    myTurn && !held && !sending && !busy && !!rules && !!game && rules.turn(game) === side
  const turn = matchToy(demo)?.turn
  /** whether a move waiting on Send may be taken back: never a performance */
  const canUndo = !!held && turn?.sends !== 'perform'

  /** everything but a move: accept, decline, resign, claim, rematch */
  const run = async (fn: () => Promise<MatchView>, after?: (v: MatchView) => void) => {
    const g = gen.current
    setBusy(true)
    setError(null)
    try {
      const v = await fn()
      if (g !== gen.current) return
      setView(v)
      // this match changed: tell the other player's open page (a rematch is a different match)
      if (v.id === id) tell(v.seq)
      after?.(v)
    } catch (e) {
      if (g !== gen.current) return
      setError(e instanceof Error ? e.message : 'That did not work.')
      // the match changed under us: show it as it really is
      if (e instanceof MatchError && e.status === 409) void load()
    } finally {
      if (g === gen.current) setBusy(false)
    }
  }

  /** a move may go now: legal, the player's turn, and nothing already on its way */
  const ready = (m: unknown) =>
    !inFlight.current && canPlay && !!rules && !!game && rules.legal(game, m, side)

  /**
   * The move goes: shown at once, and the answer is the new board. `keep` is what happens when it
   * never reached the server: kept for Send again (a move made by `play`), or dropped (`commit`).
   */
  const fly = (move: Move, keep: boolean) => {
    if (!id || inFlight.current) return
    const g = gen.current
    inFlight.current = true
    setFlying(move)
    setSendError(null)
    setError(null)
    setBusy(true)
    void (async () => {
      try {
        const v = await sendMove(id, move.at, move.m)
        if (g !== gen.current) return
        setView(v)
        setChosen(null)
        // this match changed: tell the other player's open page
        tell(v.seq)
      } catch (e) {
        if (g !== gen.current) return
        const said = e instanceof Error ? e.message : 'The move could not be sent.'
        const status = e instanceof MatchError ? e.status : 0
        /* a resend of a lost move refused because the board moved on: most likely by this very
           move, the first time. The reload says what happened, and a refusal sentence would not */
        const landed = !!move.lost && status === 409
        if (!landed) setError(said)
        if (status === 0 && keep) {
          setChosen({ ...move, lost: true })
          setSendError(said)
        } else {
          // refused: the board goes back to the server's, and a 409 means it has moved on
          setChosen(null)
          if (keep && !landed) setSendError(said)
          if (status === 409) void load()
        }
      } finally {
        if (g === gen.current) {
          inFlight.current = false
          setFlying(null)
          setBusy(false)
        }
      }
    })()
  }

  /**
   * A move from the board, by the toy's row: sent at once, or (a `confirm` toy) proposed for Send.
   * `only` says the turn had exactly one move, from the player's own tap on it, so even a confirm
   * toy sends it. True if it is a move.
   */
  const play = (m: unknown, { only = false }: { only?: boolean } = {}) => {
    if (!view || !ready(m)) return false
    const move = { m, at: view.seq }
    setSendError(null)
    if (turn?.sends === 'confirm' && !only) setChosen(move)
    else fly(move, true)
    return true
  }
  /**
   * Propose a move for Send, whatever the toy's row says: the one move of a toy whose confirm
   * protects something the rest of its moves do not (Sea battle's first shot fixes the fleet).
   * True if it is a move.
   */
  const choose = (m: unknown) => {
    if (!view || !ready(m)) return false
    setSendError(null)
    setChosen({ m, at: view.seq })
    return true
  }
  const undo = () => {
    if (!canUndo) return
    setChosen(null)
    setSendError(null)
  }
  /** send the move waiting on Send: the chosen one, or the one a lost connection kept */
  const send = () => {
    if (held) fly(held, true)
  }
  /**
   * Play and send in one, for a toy with no Send bar (see the note above): its own press or throw
   * was the choosing, so nothing is sent behind the player's back. A failure says why in the bar.
   */
  const commit = (m: unknown) => {
    if (!view || !ready(m)) return false
    fly({ m, at: view.seq }, false)
    return true
  }
  /** go to a match by its address: pushed, so Back returns to where you were */
  const open = (matchId: string) => {
    location.hash = matchHash(demo, matchId)
  }
  /** leave the match for the toy itself; the match carries on without you watching */
  const leave = () => {
    history.replaceState(history.state, '', `#lab?${new URLSearchParams({ demo })}`)
    window.dispatchEvent(new Event(TOY_EVENT))
  }

  return {
    id,
    view,
    error,
    chat,
    needsSignIn,
    busy,
    rules,
    game,
    shown,
    side,
    myTurn,
    canPlay,
    hasPending: held !== null,
    sending,
    canUndo,
    /* a lost send's sentence belongs to the move it kept, and a look past that move's board
       (`held` gone, `chosen` not) has answered it: maybe it landed, maybe the board moved on */
    sendError: chosen?.lost && !held ? null : sendError,
    play,
    choose,
    undo,
    send,
    commit,
    open,
    leave,
    reload: load,
    accept: () => id && run(() => acceptMatch(id, bring?.())),
    decline: () => id && run(() => declineMatch(id)),
    resign: () => id && run(() => resignMatch(id)),
    claim: () => id && run(() => claimMatch(id)),
    rematch: () => {
      if (!view) return
      const other = view.seats[view.you === 0 ? 1 : 0].id
      // the asker is the new challenger; a toy with sides says which they take now
      const settings = matchToy(view.demo)?.rematch?.(view) ?? view.settings
      return run(
        () => challenge(other, view.demo, view.mode, settings, view.id),
        (v) => open(v.id),
      )
    },
  }
}
