// "Move to circuit": a title you added that is in no circuit, put into one you are in.
import { useEffect, useRef, useState } from 'react'
import { circuitStore, useCircuit } from '../store'
import { everyBoardPublic, listed, loadCircuitPeople, type CircuitPeople } from '../circuitPeople'
import { NotMoved } from '../notMoved'
import { showToast } from '../toast'
import { Modal } from './Modal'
import { CouldNotLoad } from '../../ui/CouldNotLoad'
import { focusIsLoose } from '../../ui/dialogContract'
import { peekPersistedUserId } from '../../finance/auth'
import { getSupabaseClientOrNull } from '../../finance/client'
import { settled, type Read } from '../../lib/read'
import type { CircuitGroup, Movie } from '../types'

const REMOVED = 'It has been removed.'
const nameIn = (groups: CircuitGroup[], id: string) =>
  groups.find((g) => g.id === id)?.name ?? 'a circuit'

/**
 * Where a title is, always, since a title put in the wrong one of two circuits looked like any other. And
 * the button, where it can be moved.
 *
 * ⚠️ OFFERED ONLY WHERE IT CAN BE DONE. Not for a title in a circuit: moving it on would show one circuit's
 * ratings to another. Not for one somebody else has rated, which is the same thing: it was in a circuit
 * once, and an app from before this put it back out of it. Not for somebody else's: it is not yours to
 * show people. Not for one that does not say who added it, as most from before November 2026 do not:
 * nobody can say it is theirs.
 *
 * ⚠️ THE MOVE IS KEPT HERE AND NOT IN THE SHEET, which can be shut while it is out. Shutting it does not
 * call the move off, since the server may have it already. So it is not asked for twice, and what became
 * of it is said on screen wherever they have got to.
 */
export function MoveTitle({
  movie,
  gone,
  me,
  unseen,
}: {
  movie: Movie
  /** it is not on the board any more, and `movie` is how it was */
  gone: boolean
  me: string
  /** its ratings were not sent to you: see ratingsUnseen */
  unseen?: boolean
}) {
  const { groups = [], groupsLoaded } = useCircuit()
  const [sheet, setSheet] = useState(false)
  const [moving, setMoving] = useState(false)
  const [failed, setFailed] = useState<'no' | 'unsure' | null>(null)
  /** what became of it, said where the button was */
  const [after, setAfter] = useState<string | null>(null)
  /** the same as it is now, for an answer that comes later */
  const sheetUp = useRef(false)
  const line = useRef<HTMLParagraphElement>(null)
  useEffect(() => () => void (sheetUp.current = false), [])
  /* the button that had the focus has gone. Not if they have moved on to something else by then. ⚠️ IN
     SAFARI A PRESSED BUTTON NEVER HAD IT, and it is the dialog's own box that does: nothing was heard */
  useEffect(() => {
    const at = document.activeElement
    const onBox = at?.getAttribute('role') === 'dialog'
    if (after && (onBox || focusIsLoose(at, document.body, false))) line.current?.focus()
  }, [after])

  const show = (up: boolean) => {
    sheetUp.current = up
    setSheet(up)
    if (up) setFailed(null)
  }
  /* ⚠️ whoever asked may have signed out since, and a title of theirs is not for the next one to read */
  const stillYou = () => peekPersistedUserId() === me
  const move = async (to: CircuitGroup) => {
    setMoving(true)
    setFailed(null)
    try {
      await circuitStore.moveMovie(movie.id, to.id)
      if (!stillYou()) return
      if (!sheetUp.current) showToast(`“${movie.title}” is in ${to.name} now`)
      setAfter(`It’s in ${to.name} now.`)
      show(false)
    } catch (e) {
      if (!stillYou()) return
      const unsure = e instanceof NotMoved && e.unsure
      if (sheetUp.current) setFailed(unsure ? 'unsure' : 'no')
      else
        showToast(
          unsure
            ? `“${movie.title}” may not have moved. Check your connection`
            : `“${movie.title}” was not moved`,
        )
    } finally {
      setMoving(false)
    }
  }

  if (after)
    return (
      <p className="cz-move" ref={line} tabIndex={-1}>
        {gone ? REMOVED : after}
      </p>
    )
  const rated = Object.keys(movie.ratings).some((id) => id !== me)
  const justYours = !movie.groupId && !rated && movie.createdBy === me
  const can = !gone && justYours && groups.length > 0
  const inside = groups.find((g) => g.id === movie.groupId)
  return (
    <>
      {/* ⚠️ "just me" of no title that somebody else can see: they have rated it, or they added it */}
      {groupsLoaded && !gone && (
        <p className="cz-move">
          <span className="muted">
            {movie.groupId
              ? inside
                ? `In ${inside.name}.`
                : 'In a circuit you’re not in.' +
                  (unseen ? ' Its ratings can’t be seen from here.' : '')
              : justYours
                ? 'Just me: it isn’t in a circuit.'
                : 'It isn’t in a circuit.'}
          </span>
          {can && (
            <>
              {' '}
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
            </>
          )}
        </p>
      )}
      {sheet && (
        <MoveSheet
          movie={movie}
          gone={gone}
          rated={rated}
          me={me}
          groups={groups}
          moving={moving}
          failed={failed}
          onMove={(to) => void move(to)}
          onClose={() => {
            /* the button to go back to has gone meanwhile, so what it went for is said in its place */
            if (!can)
              setAfter(
                movie.groupId
                  ? `It’s in ${nameIn(groups, movie.groupId)} now.`
                  : 'It isn’t in a circuit.',
              )
            show(false)
          }}
        />
      )}
    </>
  )
}

function MoveSheet({
  movie,
  gone,
  rated,
  me,
  groups,
  moving,
  failed,
  onMove,
  onClose,
}: {
  movie: Movie
  gone: boolean
  /** somebody else has rated it */
  rated: boolean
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
  /** asked which, and it goes on being asked when that comes down to one */
  const [choose] = useState(groups.length > 1)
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

  /* What there is to say in place of who will see it, when it cannot go. Nothing while it is moving: the
     answer to that says what became of it. In a circuit already is another tab or phone of yours */
  const never = moving
    ? null
    : gone
      ? REMOVED
      : movie.groupId
        ? `It’s in ${nameIn(groups, movie.groupId)} already.`
        : rated
          ? 'Somebody else has rated it, so it can’t be moved.'
          : null
  const left =
    !moving && !!to && (!groups.some((g) => g.id === to.id) || (who?.ok === true && !who.data.you))
  const stopped =
    never ?? (left ? `You’re not in ${to.name} any more, so it can’t go there.` : null)
  const ready = !!to && who?.ok === true && !stopped
  /* ⚠️ what had the focus has gone, and not because it was pressed. Left alone, it goes to the page
     behind both dialogs, with nothing said */
  useEffect(() => {
    if (stopped && focusIsLoose(document.activeElement, document.body, false))
      words.current?.focus()
  }, [stopped])
  return (
    <Modal
      title={`Move “${movie.title}” to a circuit`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost cz-move-btn" onClick={onClose}>
            {moving || never || failed === 'unsure' ? 'Close' : 'Keep it just me'}
          </button>
          {/* there from the start, switched off, so it does not arrive under a finger on its way to the
              one beside it. And never where who will see it is not known */}
          {(moving || !(stopped || who?.ok === false)) && (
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
      {(choose || groups.length > 1) && !never && (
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
        {stopped ? (
          <p>{stopped}</p>
        ) : !to ? (
          <p>Pick a circuit to see who will see it there.</p>
        ) : !who ? (
          <p>Checking who is in {to.name}…</p>
        ) : who.ok ? (
          <Seen movie={movie} me={me} to={to} who={who.data} />
        ) : null}
      </div>
      {who?.ok === false && !stopped && (
        <CouldNotLoad
          what={`who is in ${to!.name}`}
          onRetry={() => {
            /* before the button that has the focus goes */
            words.current?.focus()
            setTries((n) => n + 1)
          }}
        />
      )}
      {failed && !never && (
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
