import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { circuitStore, useCircuit } from '../store'
import { peopleInGroup } from '../groupFilter'
import { isImportedTotal } from '../scoring'
import { daySave } from '../daySave'
import { isBare, TOTAL, totalIn, withCell, withCellAsSeen } from '../sessions'
import type { DayLog } from '../types'
import { todayISO, localISO } from '../dates'
import { getSupabaseClientOrNull } from '../../finance/client'
import { read } from '../../lib/read'
import { mayEditBoard, readWho, type Who } from '../boardAccess'

/**
 * Everything the Circuit's log holds: whose day it is and which day, the numbers being typed,
 * who may change them, the autosave, the live total and its celebration, and the sheet's
 * drag-and-edit state.
 *
 * ⚠️ A HOOK CALLED BY THE LOG, the shape useActivityEditor set: the log draws the day (Log.tsx)
 * and the sheet draws the exercises (LogSheet.tsx), and both read the same state, which lives here
 * exactly as it did inside Log.
 */
export function useLog({
  defaultPersonId,
  defaultDate,
  viewGroup,
}: {
  defaultPersonId?: string
  defaultDate?: string
  viewGroup: string
}) {
  const state = useCircuit()
  // the person picker scopes to the viewed circuit (shared filter)
  const people = useMemo(() => peopleInGroup(state.people, viewGroup), [state.people, viewGroup])
  const [selPid, setSelPid] = useState(defaultPersonId ?? '')
  const [date, setDate] = useState(defaultDate ?? todayISO())
  const [vals, setVals] = useState<Record<string, string>>({})

  // slot interaction state
  const [editId, setEditId] = useState<string | null>(null) // exercise open in the edit modal
  const [armedId, setArmedId] = useState<string | null>(null) // handle pressed → card draggable
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [colEdit, setColEdit] = useState<number | null>(null) // column header being renamed
  /**
   * The cells typed in and not yet saved: what is in the input, and the day as it was on screen when
   * that cell was first typed in.
   *
   * ⚠️ BY CELL, BECAUSE A BOARD CAN LAND BEFORE THE SAVE. One comes back about a second after every
   * save, a friend's edit brings another, and each used to refill every input and forget that
   * anything was waiting: the number just typed left its input and was saved nowhere (review,
   * 25 Dec 2026). The inputs nobody has typed in do take the board's figures, so a save is these
   * cells and no others.
   *
   * ⚠️ AND WITH THE DAY THEY WERE TYPED OVER. A board that lands meanwhile can change the figure
   * under one, and it was never on this screen: the input already had the new number in it. Sent as
   * seen, it would be written over with nothing said.
   */
  const typed = useRef(new Map<string, { val: string; over: DayLog | undefined }>())
  const due = useRef(0) // when they are saved: 600ms after the last keystroke
  const [savedPulse, setSavedPulse] = useState(0) // bumps to flash the "saved" indicator
  const [celebrate, setCelebrate] = useState(false) // brief flourish when you cross the goal
  const prevHit = useRef(false) // tracks goal-hit so the celebration fires only on the cross
  /** who is signed in, as one state — see Who in boardAccess.ts */
  const [who, setWho] = useState<Who>({ state: 'pending' })
  /* the shape the board's callers already read: undefined while not known, null when signed out */
  const uid = who.state === 'signed-in' ? who.uid : who.state === 'signed-out' ? null : undefined
  const [isAdmin, setIsAdmin] = useState(false)
  // true once BOTH uid and admin status have resolved — until then we don't render the
  // Read-only badge, so a signed-in admin doesn't flash "read-only" on a default person
  // during the beat between the session resolving and is_admin() returning.
  const [authReady, setAuthReady] = useState(false)
  /**
   * ⚠️ THE SESSION COULD NOT BE READ — which is NOT signed out (the Supabase failure audit,
   * useLog.ts:96). A refresh that failed came back as `session: null`, the board took that for the
   * signed-out sandbox, made every board editable, and autosave sent the typed numbers to somebody
   * else's board for RLS to refuse and the reload to throw away. Unknown edits nothing.
   *
   * ⚠️ AND RETRY GOES BACK TO PENDING, WHICH EDITS NOTHING EITHER. The first version cleared a
   * separate `sessionFailed` flag on Retry while `uid` was still unset, which the old rule read as
   * the sandbox — the hole reopened for as long as the refresh kept retrying — and only Retry ever
   * cleared it, so a later good read left the board locked (both found in review). Every answer
   * now sets `who`, and that is the only thing either rule reads.
   */
  const sessionFailed = who.state === 'unknown'
  const [sessionAsk, setSessionAsk] = useState(0)
  const retrySession = () => {
    setWho({ state: 'pending' })
    /* not ready again either, or "pending" would draw the Read-only card while it asks */
    setAuthReady(false)
    setSessionAsk((n) => n + 1)
  }

  const pid = selPid || people[0]?.id || ''
  const person = state.people.find((p) => p.id === pid)
  // Can the signed-in user edit this person? Signed out = local demo sandbox (always editable);
  // signed in = only your OWN Circuit, or admin. Mirrors the server RLS and surfaces it so edits
  // to someone else's board aren't silently dropped.
  const isMine = mayEditBoard({ who, isAdmin, owner: person?.ownerUserId })
  /**
   * ⚠️ AND ONLY ON A BOARD THAT LOADED. Every edit here autosaves the day as the board has it, with
   * the typed cells in — so on days that did not load, typing overwrote the row's other cells and its
   * picture, and clearing a day whose sessions did not load deleted it (the 27 Nov 2026 audit). The
   * adapter refuses those writes as well; this stops them being typed at all. `isMine` stays apart
   * because the Read-only notice is about whose day it is, which a failed load does not change.
   */
  const canEdit = isMine && !state.loadFailed?.length
  const existing = useMemo(
    () => state.logs.find((l) => l.personId === pid && l.date === date),
    [state.logs, pid, date],
  )
  const imported = isImportedTotal(existing)

  // Drag bookkeeping cleanup. A stuck "armed" handle (mouse released without a drag) would
  // leave the card draggable and fight the scrub input. And when a slot moves to a new row on
  // drop, its own dragend can get lost — leaving it stuck at the dragging opacity (grayed out).
  // Clear all drag state on any global mouseup / dragend so nothing lingers.
  useEffect(() => {
    const clearArmed = () => setArmedId(null)
    const clearDrag = () => {
      setArmedId(null)
      setDragId(null)
      setOverId(null)
    }
    window.addEventListener('mouseup', clearArmed)
    window.addEventListener('dragend', clearDrag)
    return () => {
      window.removeEventListener('mouseup', clearArmed)
      window.removeEventListener('dragend', clearDrag)
    }
  }, [])

  // Resolve who's signed in — both for edit permissions and to default to their OWN Circuit
  // (the person they own) unless we arrived targeting someone specific. Signed out there's no
  // owner, so it falls through to the first person (the demo "Example" persona).
  useEffect(() => {
    let cancelled = false
    /* a build with no Supabase env has nobody to sign in: resolve straight to the signed-out
       sandbox, which is what a session that came back empty does below */
    const sb = getSupabaseClientOrNull()
    if (!sb) {
      setWho({ state: 'signed-out' })
      setAuthReady(true)
      return
    }
    // local session first (instant, no network) so the owner default lands fast
    /* readWho, so a getSession that rejects lands on `unknown` and its Retry — see boardAccess.ts */
    void readWho(sb).then(async (w) => {
      if (cancelled) return
      setWho(w)
      const u = w.state === 'signed-in' ? w.uid : null
      if (!u) {
        setAuthReady(true)
        return
      }
      if (!defaultPersonId && !selPid) {
        const mine = state.people.find((p) => p.ownerUserId === u)
        if (mine) setSelPid(mine.id)
      }
      /* a failed ask is "not an admin", which only ever withholds — never grants — editing */
      const adm = await read<boolean>(sb.rpc('is_admin'))
      if (cancelled) return
      setIsAdmin(adm.ok && adm.data === true)
      setAuthReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [defaultPersonId, selPid, state.people, sessionAsk])

  /**
   * ⚠️ TYPED NUMBERS ARE SAVED TO THE DAY AND PERSON THEY WERE TYPED FOR. The autosave waits 600ms,
   * and its timer read the day and the person when it was SET — so pressing ‹ or another name
   * inside that window re-set it for the new day with the old numbers still on screen. With both
   * days empty that wrote today's pushups onto yesterday; with a workout on the other day, loading
   * it forgot that anything was waiting and the number was saved nowhere, under "Saves automatically as you
   * type".
   *
   * `pending` is the save the timer is holding, made on the render the numbers were typed on, so it
   * names that day whatever is on screen by the time it runs. Leaving the day, the person or the
   * log runs it then instead of waiting — in the cleanup, which React runs before the load below
   * can replace the numbers.
   */
  const pending = useRef<(() => void) | null>(null)
  const flush = useCallback(() => {
    pending.current?.()
    /* whatever is left is this day's, and the next one's inputs are not to be filled from it */
    typed.current.clear()
  }, [])
  useEffect(() => flush, [pid, date, flush])

  /** The inputs as a day has them, with what is typed and not yet saved left in place. */
  const fill = (day: DayLog | undefined) => {
    const next: Record<string, string> = {}
    /* an imported total has no input. Cells beside one do: they are saved, and used to be left out */
    for (const e of day?.entries ?? []) {
      if (e.eid !== TOTAL && e.val) next[e.eid] = String(e.val)
    }
    for (const [eid, cell] of typed.current) next[eid] = cell.val
    setVals(next)
  }
  /* ⚠️ `pid` and `date` as well as `existing`: two days with no workout are both `undefined`, which
     is no change at all, and the numbers typed for one stayed on screen as the other's */
  useEffect(() => fill(existing), [existing, pid, date])

  // Autosave: after the user edits values, persist (debounced) — no Save button.
  // Only what is in `typed` is ever sent, so a board filling the inputs saves nothing.
  useEffect(() => {
    pending.current = null
    if (!typed.current.size || !person || !canEdit) return
    const save = () => {
      pending.current = null
      const cleared = typed.current.has(TOTAL)
      const cells = [...typed.current]
        .map(([eid, { val, over }]) => ({ eid, over, val: Math.max(0, parseFloat(val) || 0) }))
        .filter(
          (c) =>
            /* an exercise taken off the sheet since has no input to say what was refused. ⚠️ And a
               cell left as it was is not one typed in, whatever a board has put in it since */
            person.exercises.some((ex) => ex.id === c.eid) && c.val !== totalIn(c.over, c.eid),
        )
      typed.current.clear()
      /**
       * ⚠️ THE DAY IS ASKED OF THE STORE AS THIS RUNS. `existing` is the day as last drawn, and this
       * can run between a board landing and React drawing it. A day without the cell that board
       * brought is a day with that cell typed away, and the server would take it.
       */
      const now = circuitStore.getState().logs.find((l) => l.personId === pid && l.date === date)
      /* nothing to save, so no day will come back to fill the inputs from, and a board can have put
         a number under one of these */
      if (!cells.length && !cleared) return fill(now)
      /**
       * ⚠️ THE DAY AS THE BOARD HAS IT, WITH THE CELLS TYPED PUT ON IT, not a day made of the
       * inputs. What has no input is on the day all the same — an exercise since taken off the
       * sheet, an imported total, the photograph, the part sittings count — and left out of a save
       * it was a number typed away.
       */
      const empty = daySave(undefined, pid, date, [])
      let day = daySave(now, pid, date, now?.entries ?? [])
      let shown = now
      for (const { eid, over, val } of cells) {
        day = withCell(day, eid, val)
        if (shown || over) shown = withCellAsSeen(shown ?? empty, eid, over)
      }
      /**
       * ⚠️ AN IMPORTED TOTAL GOES WITH CLEAR, AND OTHERWISE ONLY WHERE THE PAGE SAYS SO. For somebody
       * nobody has claimed, a number typed replaces it. A linked person's day is saved a cell at a
       * time and the server has no way to take the total off, so there it stays beside the cells
       * until the whole day is cleared.
       */
      const rest = withCell(day, TOTAL, 0)
      const number = cells.some((c) => c.val > 0)
      if (person.ownerUserId ? cleared && isBare(rest) : cleared || number) day = rest
      /**
       * ⚠️ A PHOTOGRAPH KEEPS THE DAY ALIVE. Clearing the numbers deletes the log, and the
       * picture lives ON that row — so zeroing a day you had put a photo on would have taken the
       * photo with it, silently, from an autosave nobody pressed. The same shape as the rating
       * editor's empty test. The picture itself stays in the gallery either way; what would have
       * gone is the fact that it belonged to this day.
       */
      if (!isBare(day)) void circuitStore.saveLog(day, shown)
      else if (now) void circuitStore.deleteLog(now.id, shown)
      setSavedPulse((n) => n + 1)
    }
    pending.current = save
    /* ⚠️ to when it was due, not another 600ms: a board fills the inputs again and runs this again,
       and a friend typing down their own column would put it off for as long as they went on */
    const t = setTimeout(save, Math.max(0, due.current - Date.now()))
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vals, pid, date, canEdit])

  const cols = useMemo(() => {
    if (!person) return []
    return person.colLabels.map((label, ci) => ({
      label,
      ci,
      exs: person.exercises.filter((e) => e.col === ci).sort((a, b) => a.row - b.row),
    }))
  }, [person])

  // personal best (max raw value) per exercise, for PR hints/highlights on the slots
  const bestByEx = useMemo(() => {
    const best: Record<string, number> = {}
    if (!person) return best
    for (const l of state.logs) {
      if (l.personId !== person.id) continue
      for (const e of l.entries) {
        if (e.eid === TOTAL || !(e.val > 0)) continue
        if (!best[e.eid] || e.val > best[e.eid]) best[e.eid] = e.val
      }
    }
    return best
  }, [state.logs, person])

  // Live total + goal, computed before the early return so the celebrate effect (a hook) can
  // watch the goal-hit state.
  const goal = person?.goal ?? 100
  const total = person
    ? person.exercises.reduce((s, ex) => s + (parseFloat(vals[ex.id]) || 0) * ex.mult, 0)
    : 0
  const hit = total >= goal

  // Fire a brief celebration the moment you cross the goal while logging — only on the
  // false→true edge, and only on a real edit (not when loading an already-hit day).
  useEffect(() => {
    if (hit && !prevHit.current && typed.current.size) {
      setCelebrate(true)
      const t = setTimeout(() => setCelebrate(false), 1500)
      prevHit.current = true
      return () => clearTimeout(t)
    }
    prevHit.current = hit
  }, [hit])

  /** Cells typed in, by a key or by a button. */
  const typeIn = (cells: Record<string, string>) => {
    if (!canEdit) return
    for (const [eid, val] of Object.entries(cells)) {
      const cell = typed.current.get(eid)
      if (cell) cell.val = val
      else typed.current.set(eid, { val, over: existing })
    }
    due.current = Date.now() + 600
    setVals((prev) => ({ ...prev, ...cells }))
  }
  /** every input on the sheet: a button that fills them all blanks what it has no number for */
  const everyCell = (from: Record<string, string>) =>
    Object.fromEntries((person?.exercises ?? []).map((ex) => [ex.id, from[ex.id] ?? '']))
  const setVal = (id: string, v: string) => typeIn({ [id]: v })
  const shiftDay = (d: number) => {
    const dt = new Date(date + 'T00:00:00')
    dt.setDate(dt.getDate() + d)
    setDate(localISO(dt))
  }

  const clear = () => typeIn({ ...everyCell({}), [TOTAL]: '' })
  const copyLast = () => {
    const prior = state.logs
      .filter(
        (l) =>
          l.personId === pid &&
          l.date < date &&
          (l.entries || []).some((e) => e.eid !== TOTAL && e.val > 0),
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0]
    if (!prior) return
    const next: Record<string, string> = {}
    prior.entries.forEach((e) => {
      if (e.eid !== TOTAL && e.val > 0) next[e.eid] = String(e.val)
    })
    typeIn(everyCell(next))
  }

  return {
    people,
    setSelPid,
    date,
    setDate,
    vals,
    setVals,
    editId,
    setEditId,
    armedId,
    setArmedId,
    dragId,
    setDragId,
    overId,
    setOverId,
    colEdit,
    setColEdit,
    savedPulse,
    celebrate,
    uid,
    authReady,
    sessionFailed,
    retrySession,
    pid,
    person,
    isMine,
    canEdit,
    existing,
    imported,
    cols,
    bestByEx,
    goal,
    total,
    hit,
    setVal,
    shiftDay,
    clear,
    copyLast,
  }
}

export type LogState = ReturnType<typeof useLog>
