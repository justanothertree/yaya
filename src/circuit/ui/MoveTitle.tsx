// "Move to circuit": a title you added that is in no circuit, put into one you are in.
import { useEffect, useRef, useState } from 'react'
import { circuitStore, useCircuit } from '../store'
import { everyBoardPublic, listed, loadCircuitPeople, type CircuitPeople } from '../circuitPeople'
import { NotMoved } from '../notMoved'
import { showToast } from '../toast'
import { Modal } from './Modal'
import { CouldNotLoad } from '../../ui/CouldNotLoad'
import { focusIsLoose } from '../../ui/dialogContract'
import { getSupabaseClientOrNull } from '../../finance/client'
import { settled, type Read } from '../../lib/read'
import type { CircuitGroup, Movie } from '../types'

/**
 * ⚠️ OFFERED ONLY WHERE IT CAN BE DONE, and nothing is said anywhere else. Not for a title in a circuit:
 * moving it on would show one circuit's ratings to another. Not for somebody else's: it is not yours to
 * show people. Not for one that does not say who added it, as most from before November 2026 do not:
 * nobody can say it is theirs.
 *
 * ⚠️ THE MOVE IS KEPT HERE AND NOT IN THE SHEET, which can be shut while it is out. Shutting it does not
 * call the move off, since the server may have it already. So it is not asked for twice, and what became
 * of it is said on screen wherever they have got to.
 */
export function MoveTitle({ movie, me }: { movie: Movie; me: string }) {
  const { groups = [] } = useCircuit()
  const [sheet, setSheet] = useState(false)
  const [moving, setMoving] = useState(false)
  const [failed, setFailed] = useState<'no' | 'unsure' | null>(null)
  const [movedTo, setMovedTo] = useState<string | null>(null)
  /** the same two as they are now, for an answer that comes later */
  const sheetUp = useRef(false)
  const out = useRef(false)
  const line = useRef<HTMLParagraphElement>(null)
  useEffect(() => () => void (sheetUp.current = false), [])
  /* the button that had the focus has gone. Not if they have moved on to something else by then */
  useEffect(() => {
    if (movedTo && focusIsLoose(document.activeElement, document.body, false)) line.current?.focus()
  }, [movedTo])

  const show = (up: boolean) => {
    sheetUp.current = up
    setSheet(up)
    if (up) setFailed(null)
  }
  const move = async (to: CircuitGroup) => {
    if (out.current) return
    out.current = true
    setMoving(true)
    setFailed(null)
    try {
      await circuitStore.moveMovie(movie.id, to.id)
      if (!sheetUp.current) showToast(`“${movie.title}” is in ${to.name} now`)
      setMovedTo(to.name)
      show(false)
    } catch (e) {
      const unsure = e instanceof NotMoved && e.unsure
      if (sheetUp.current) setFailed(unsure ? 'unsure' : 'no')
      else
        showToast(
          unsure
            ? `“${movie.title}” may not have moved. Check your connection`
            : `“${movie.title}” was not moved`,
        )
    } finally {
      out.current = false
      setMoving(false)
    }
  }

  if (movedTo)
    return (
      <p className="cz-move" ref={line} tabIndex={-1}>
        It’s in {movedTo} now.
      </p>
    )
  const can = !movie.groupId && movie.createdBy === me && groups.length > 0
  return (
    <>
      {can && (
        <p className="cz-move">
          <span className="muted">Just me: it isn’t in a circuit.</span>{' '}
          <button
            type="button"
            className="btn btn-ghost"
            aria-disabled={moving}
            onClick={() => {
              if (!moving) show(true)
            }}
          >
            {moving ? 'Moving…' : 'Move to circuit'}
          </button>
        </p>
      )}
      {sheet && (
        <MoveSheet
          movie={movie}
          me={me}
          groups={groups}
          moving={moving}
          failed={failed}
          onMove={(to) => void move(to)}
          onClose={() => {
            /* moved by another of your tabs meanwhile: the button to go back to has gone */
            const now = groups.find((g) => g.id === movie.groupId)
            if (now) setMovedTo(now.name)
            show(false)
          }}
        />
      )}
    </>
  )
}

function MoveSheet({
  movie,
  me,
  groups,
  moving,
  failed,
  onMove,
  onClose,
}: {
  movie: Movie
  me: string
  groups: CircuitGroup[]
  moving: boolean
  failed: 'no' | 'unsure' | null
  onMove: (to: CircuitGroup) => void
  onClose: () => void
}) {
  /** the circuit it would go to, and its name for when it is not one of yours any more. Chosen when
      there is a choice: a circuit already picked is one agreed to without being read */
  const [to, setTo] = useState<CircuitGroup | null>(groups.length === 1 ? groups[0] : null)
  const [tries, setTries] = useState(0)
  /* ⚠️ KEPT WITH WHAT IT IS THE ANSWER TO. The names of the last circuit, shown for a moment under the
     one just picked, is a press of Move it for people nobody mentioned */
  const asked = to ? `${to.id} ${tries}` : ''
  const [answer, setAnswer] = useState<{ to: string; read: Read<CircuitPeople> } | null>(null)
  const who = answer?.to === asked ? answer.read : null
  const words = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!to) return
    let live = true
    const sb = getSupabaseClientOrNull()
    const reading: Promise<Read<CircuitPeople>> = sb
      ? loadCircuitPeople(sb, to.id, me)
      : Promise.resolve({ ok: false, why: 'no client', transient: false })
    void settled(reading).then((read) => {
      if (live) setAnswer({ to: asked, read })
    })
    return () => {
      live = false
    }
  }, [to, me, asked])

  /* somebody else of yours, a tab or a phone, has moved it. Our own move says so itself */
  const already = !moving && movie.groupId
  const left = !!to && (!groups.some((g) => g.id === to.id) || (who?.ok === true && !who.data.you))
  const ready = !!to && who?.ok === true && !left && !already
  const notNow = !!already || left || who?.ok === false
  return (
    <Modal
      title={`Move “${movie.title}” to a circuit`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost cz-move-btn" onClick={onClose}>
            {moving || already || failed === 'unsure' ? 'Close' : 'Keep it just me'}
          </button>
          {/* there from the start, switched off, so it does not arrive under a finger on its way to the
              one beside it. And never where who will see it is not known */}
          {(moving || !notNow) && (
            <button
              type="button"
              className="btn cz-move-btn"
              disabled={!moving && !ready}
              aria-disabled={moving}
              onClick={() => {
                if (to && !moving) onMove(to)
              }}
            >
              {moving ? 'Moving…' : 'Move it'}
            </button>
          )}
        </>
      }
    >
      {groups.length > 1 && !already && (
        <label className="cz-move-which">
          Which circuit
          <select
            value={to?.id ?? ''}
            disabled={moving}
            onChange={(e) => setTo(groups.find((g) => g.id === e.target.value) ?? null)}
          >
            <option value="">Pick one</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {/* always here, so a reader hears it change */}
      <div className="cz-move-who" role="status" ref={words} tabIndex={-1}>
        {already ? (
          <p>It’s in {groups.find((g) => g.id === movie.groupId)?.name ?? 'a circuit'} already.</p>
        ) : !to ? (
          <p>Pick a circuit to see who will see it there.</p>
        ) : left ? (
          <p>You’re not in {to.name} any more, so it can’t go there.</p>
        ) : !who ? (
          <p>Checking who is in {to.name}…</p>
        ) : who.ok ? (
          <Seen movie={movie} me={me} to={to} who={who.data} />
        ) : null}
      </div>
      {who?.ok === false && !left && !already && (
        <CouldNotLoad
          what={`who is in ${to!.name}`}
          onRetry={() => {
            /* before the button that has the focus goes */
            words.current?.focus()
            setTries((n) => n + 1)
          }}
        />
      )}
      {failed && !already && (
        <p className="cz-move-failed" role="alert">
          {failed === 'unsure'
            ? 'No answer came back, so it may have moved. Check your connection, then try again.'
            : 'It was not moved.'}
        </p>
      )}
    </Modal>
  )
}

/** Who will see it there, what goes with it, and what that lets them do. */
function Seen({
  movie,
  me,
  to,
  who,
}: {
  movie: Movie
  me: string
  to: CircuitGroup
  who: CircuitPeople
}) {
  const { people } = useCircuit()
  const mine = movie.ratings[me]
  const parts = mine && [
    'rating',
    ...(mine.review?.note ? ['note'] : []),
    ...(mine.picture ? ['photo'] : []),
  ]
  const others = who.names.length + who.unnamed
  return (
    <>
      {others ? (
        <p>
          <strong>{listed(who.names, who.unnamed)}</strong> will see it. So will anyone who joins
          later.
        </p>
      ) : (
        <p>Nobody else is in {to.name} yet. Anyone who joins later will see it.</p>
      )}
      {everyBoardPublic(people, to.id) && (
        <p>Every board in {to.name} is public, so people who aren’t signed in can see it too.</p>
      )}
      <p>
        {parts
          ? `Your ${listed(parts)} ${parts.length > 1 ? 'go' : 'goes'} with it.`
          : 'If you rate it, your rating shows there too.'}
      </p>
      <p>Anyone in {to.name} can edit or remove it. It can’t be moved again.</p>
    </>
  )
}
