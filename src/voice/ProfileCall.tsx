import { useCallback, useEffect, useRef, useState } from 'react'
import { getSupabaseClient } from '../finance/client'
import { voiceSession } from './voiceSession'
import { useVoiceSession } from './useVoiceSession'
import { loadProfileRoom, loadRoomInvites, type Invitee, type ProfileRoom } from './callReads'
import { loadMyId, loadMyName } from '../circuit/chatReads'
import { heldBecause } from '../circuit/callName'
import { settled } from '../lib/read'
import { CouldNotLoad } from '../ui/CouldNotLoad'

/**
 * A voice channel that belongs to a person, on their profile page.
 *
 * ⚠️ EVERY RULE HERE IS ALSO A SERVER RULE, and the server's copy is the real one. This component
 * renders a Join button when get_profile_room() returns a room — but the button is a convenience,
 * not the gate. The realtime topic the call runs on is protected by profile_room_member() in RLS,
 * so a person who is not welcome is refused by Postgres whether or not a button was ever drawn
 * for them, and whether or not they are running our client. If this file were deleted the
 * security properties would be unchanged.
 *
 * ⚠️ And the read is silent about calls you may not join: get_profile_room returns NO ROW rather
 * than a row saying "there is a call, but not for you". "So-and-so is on a private call right
 * now" is itself the private fact, so the answer for an outsider is byte-identical to "there is
 * no call" — which is the only version of that promise that can actually be kept.
 */

type Room = ProfileRoom
/** a read as this card holds it — only `failed` says it could not ask */
type Asked<T> = { state: 'pending' } | { state: 'failed' } | { state: 'ok'; value: T }

export function ProfileCall({
  username,
  displayName,
  isMe,
  hidden,
  onOpen,
}: {
  username: string
  displayName: string
  isMe: boolean
  /**
   * Your own page previewed as somebody else: nothing is drawn. ⚠️ THE CARD IS YOURS, not theirs
   * — "Your call", Start, the guest list and Close — and nobody else is ever sent it. A stranger is
   * sent no call at all, and a member only one that is open to them, which a page previewed as a
   * level cannot know. Still mounted, so the room is still read for `onOpen`.
   */
  hidden?: boolean
  /** whether a call is open on this page, for your own page's Seen-by row to say it is left out */
  onOpen?: (open: boolean) => void
}) {
  // resolved here rather than threaded down through Profile: this is the only thing on the page
  // that needs to know who you are, and a prop chain for one component is a prop chain to keep
  // in step forever
  /**
   * ⚠️ A FAILED READ IS NOT AN ANSWER, here as anywhere. A session read that failed gave
   * `myId = null` and the card drew nothing at all — the owner could not open or close their call
   * and a visitor could not join; a profile read that failed left the name 'You', and a call
   * announced its caller to everybody as "You". Each is said now, with Retry.
   */
  const [idRead, setIdRead] = useState<Asked<string | null>>({ state: 'pending' })
  const [nameRead, setNameRead] = useState<Asked<string>>({ state: 'pending' })
  const myId = idRead.state === 'ok' ? idRead.value : null
  const myName = nameRead.state === 'ok' ? nameRead.value : null
  const [room, setRoom] = useState<Room | null>(null)
  /** ⚠️ and a failed room read is not "no call": it offered the owner Start over an open one */
  const [roomRead, setRoomRead] = useState<'loading' | 'ok' | 'failed'>('loading')
  const [invites, setInvites] = useState<Invitee[]>([])
  /** ⚠️ nor is a failed guest list "nobody is invited yet" */
  const [invitesFailed, setInvitesFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  /* each load takes a number; only the latest may land — a Retry, or the reload after an action */
  const loadAsk = useRef(0)
  const [invitee, setInvitee] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const v = useVoiceSession()

  const load = useCallback(async () => {
    if (!myId) return
    const sb = getSupabaseClient()
    const ask = ++loadAsk.current
    const r = await settled(loadProfileRoom(sb, username))
    if (ask !== loadAsk.current) return
    /* a failure keeps the room on screen as it was — stale, not false — and says so */
    if (!r.ok) return setRoomRead('failed')
    setRoom(r.data)
    setRoomRead('ok')
    if (!r.data?.is_owner) {
      setInvites([])
      setInvitesFailed(false)
      return
    }
    const g = await settled(loadRoomInvites(sb))
    if (ask !== loadAsk.current) return
    if (g.ok) setInvites(g.data)
    setInvitesFailed(!g.ok)
  }, [username, myId])

  async function askId() {
    const r = await settled(loadMyId(getSupabaseClient()))
    setIdRead(r.ok ? { state: 'ok', value: r.data } : { state: 'failed' })
  }
  async function askName() {
    const r = await settled(loadMyName(getSupabaseClient()))
    setNameRead(r.ok ? { state: 'ok', value: r.data } : { state: 'failed' })
  }

  useEffect(() => {
    void askId()
    void askName()
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const open = !!room?.open_since
  /* said on every mount as well as every change: the page keeps what it was last told, and this
     card is unmounted while a page loads, so a walk from a page with a call open would otherwise
     leave that call standing for the next one */
  useEffect(() => onOpen?.(open), [open, onOpen])

  /** every Retry on this card: asks again for whatever failed */
  async function retry() {
    setRetrying(true)
    await Promise.all([
      idRead.state === 'failed' ? askId() : null,
      nameRead.state === 'failed' ? askName() : null,
      myId && (roomRead === 'failed' || invitesFailed) ? load() : null,
    ])
    setRetrying(false)
  }

  /* a failure of your own read included: it is no part of what they are sent */
  if (hidden) return null
  /* nothing until the session has answered, and nothing for somebody signed out */
  if (idRead.state === 'pending' || (idRead.state === 'ok' && !myId)) return null
  if (idRead.state === 'failed' || (roomRead === 'failed' && !room))
    return (
      <div className="card profile-call">
        <CouldNotLoad
          what={isMe ? 'your call' : `${displayName}’s call`}
          onRetry={() => void retry()}
          retrying={retrying}
        />
      </div>
    )
  /* ⚠️ and nothing until the room has answered: an owner whose call was open saw "Start a call"
     for as long as the read took */
  if (roomRead === 'loading') return null

  const inThisCall = v.inCall && room && v.roomId === room.room_id

  /**
   * Run one RPC and show what it said.
   *
   * ⚠️ PostgREST RETURNS errors, it does not throw them: a `raise exception` in the function
   * arrives as `{ error }` on a resolved promise. A try/catch around this would look like error
   * handling and silently swallow every refusal the server made — "open your call first",
   * "no such member", "account suspended" — leaving a button that appears to do nothing.
   */
  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true)
    setErr(null)
    try {
      const { error } = await fn()
      if (error) {
        setErr(error.message)
        return
      }
      await load()
    } finally {
      setBusy(false)
    }
  }

  const sb = () => getSupabaseClient()

  // Nothing to show a visitor when there is no call they can join — and, by design, that is also
  // exactly what an excluded visitor sees when there IS one.
  if (!isMe && !open) return null

  return (
    <div className="card profile-call">
      <div className="profile-call-head">
        <strong>🎙 {isMe ? 'Your call' : `${displayName}'s call`}</strong>
        {open && (
          <span className="muted profile-call-tier">
            {room?.audience === 'private' ? 'invite only' : 'open to friends'}
          </span>
        )}
      </div>

      {isMe && !open && (
        <>
          <p className="muted profile-call-note">
            Start a call on your own page. Friends can walk in, or you can name exactly who may
            join.
          </p>
          <div className="profile-call-actions">
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                void run(() => sb().rpc('open_profile_room', { p_audience: 'friends' }))
              }
            >
              👥 Open to friends
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() =>
                void run(() => sb().rpc('open_profile_room', { p_audience: 'private' }))
              }
            >
              🔒 Invite only
            </button>
          </div>
        </>
      )}

      {open && (
        <div className="profile-call-actions">
          {inThisCall ? (
            <button className="btn" onClick={() => voiceSession.leave()}>
              📴 Leave
            </button>
          ) : (
            <button
              className="btn"
              disabled={busy || v.joining || myName === null}
              title={heldBecause('profile', myName, myId) ?? undefined}
              onClick={() => {
                if (myName === null || myId === null) return
                void voiceSession.join(
                  room!.room_id,
                  isMe ? 'Your call' : `${displayName}'s call`,
                  myId,
                  myName,
                  undefined,
                  'profile',
                )
              }}
            >
              {v.joining ? 'Connecting…' : '🎧 Join call'}
            </button>
          )}
          {isMe && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => void run(() => sb().rpc('close_profile_room'))}
            >
              ⏹ Close
            </button>
          )}
        </div>
      )}

      {open && nameRead.state === 'failed' && (
        <CouldNotLoad what="your name for calls" onRetry={() => void retry()} retrying={retrying} />
      )}

      {/* a reload that failed after the call had loaded keeps the call — its Leave and Close are
          how you get out — and says it is stale */}
      {roomRead === 'failed' && (
        <CouldNotLoad
          what={isMe ? 'your call' : `${displayName}’s call`}
          onRetry={() => void retry()}
          retrying={retrying}
        />
      )}

      {/* The guest list is the owner's alone. It is also the only place invites can be undone,
          which matters more than it looks: a list you can add to but not remove from is a
          permission that quietly outlives the reason for it. */}
      {isMe && open && (
        <div className="profile-call-guests">
          <label className="profile-call-invite">
            <span className="muted">Invite</span>
            <input
              value={invitee}
              placeholder="username"
              onChange={(e) => setInvitee(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !invitee.trim()) return
                const who = invitee.trim()
                void run(async () => {
                  const res = await sb().rpc('invite_to_profile_room', { p_username: who })
                  // cleared only on success, so a typo'd name stays in the box to be corrected
                  if (!res.error) setInvitee('')
                  return res
                })
              }}
            />
          </label>
          {invitesFailed && (
            <CouldNotLoad what="who’s invited" onRetry={() => void retry()} retrying={retrying} />
          )}
          {!invitesFailed && !!invites.length && (
            <ul className="profile-call-list">
              {invites.map((g) => (
                <li key={g.username}>
                  <span>{g.name}</span>
                  <button
                    className="btn"
                    disabled={busy}
                    title={`Remove ${g.name} from the guest list`}
                    onClick={() =>
                      void run(() =>
                        sb().rpc('uninvite_from_profile_room', { p_username: g.username }),
                      )
                    }
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {room?.audience === 'private' && !invitesFailed && !invites.length && (
            <p className="muted profile-call-note">
              Invite only, and nobody is invited yet — so right now this call is just you.
            </p>
          )}
        </div>
      )}

      {err && <p className="muted profile-call-note">{err}</p>}
    </div>
  )
}
