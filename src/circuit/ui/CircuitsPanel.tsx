// "Circuits" — manage the groups you own/belong to (Phase D of data ownership).
// Create a circuit, share its join code, join someone else's, and ask for your own
// person. Talks to the security-definer RPCs (create_circuit / join_circuit /
// my_circuits / leave_circuit / claim_person / my_person_claims / withdraw_person_claim).
// Members-only; the tab is hidden when signed out, so this assumes an authenticated
// Supabase session.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { getSupabaseClient } from '../../finance/client'
import { sessionOf } from '../../lib/read'
import { CouldNotLoad } from '../../ui/CouldNotLoad'
import { circuitStore, useCircuit } from '../store'
import { showToast } from '../toast'
import { VisibilityPicker } from '../../components/VisibilityPicker'
import { TIER_LABEL } from '../../components/visibilityLabels'
import type { VisibilityTier } from '../types'
import { InviteFriends } from '../../components/InviteFriends'
import { circuitInviteMessage, takeJoinCode } from '../inviteLink'
import { addMeToast, readMyClaims, waitingIn, type MyClaim } from '../claims'
import { BoardLoad } from './BoardLoad'
import { ClaimableList } from './ClaimableList'
import { personRow } from './personRow'
import { personInk } from '../personInk'
import { usePersonInk } from '../usePersonInk'

type CircuitRow = {
  id: string
  name: string
  join_code: string | null
  role: string
  member_count: number
  is_owner: boolean
}

const ADD_PALETTE = ['#7c6af7', '#f46b6b', '#fb923c', '#22c55e', '#38bdf8', '#e879f9', '#facc15']

/**
 * Changes to your circuits still being read back — ➕ Add me waits for them, see refreshAll.
 *
 * ⚠️ COUNTED OUT HERE, NOT IN THE PANEL. The room draws this panel under `key={tab}`, so a look at
 * the Board and back is a new panel. A count kept in the old one started again at nothing while
 * the join's board read was still out, and for the rest of that read the card offered Add me
 * beside the claim the join had just filed (review, 10 Dec 2026).
 */
let rereads = 0
const rereadHeard = new Set<() => void>()
const reread = (by: 1 | -1) => {
  rereads += by
  rereadHeard.forEach((heard) => heard())
}
const subscribeRereads = (heard: () => void) => {
  rereadHeard.add(heard)
  return () => void rereadHeard.delete(heard)
}
const rereadsOut = () => rereads

export function CircuitsPanel() {
  usePersonInk()
  const state = useCircuit()
  const sb = useMemo(() => getSupabaseClient(), [])
  const [rows, setRows] = useState<CircuitRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [uid, setUid] = useState<string | null>(null)
  /**
   * ⚠️ WHO YOU ARE COULD NOT BE READ — not "you own nothing" (the Supabase failure audit,
   * CircuitsPanel.tsx:66). A failed getUser left no uid, so Your Circuit and its visibility picker
   * vanished and every circuit you are on offered ➕ Add me — the action that makes a second, empty
   * board for you. Unknown now offers neither, and says so.
   */
  const [whoFailed, setWhoFailed] = useState(false)
  const [whoAsk, setWhoAsk] = useState(0)
  const [busy, setBusy] = useState(false)
  const settling = useSyncExternalStore(subscribeRereads, rereadsOut, rereadsOut)
  const [claimOpen, setClaimOpen] = useState(false)
  const [addFor, setAddFor] = useState<string | null>(null)
  const [addName, setAddName] = useState('')
  const [addColor, setAddColor] = useState(ADD_PALETTE[0])
  const [renameFor, setRenameFor] = useState<string | null>(null)
  const [renameVal, setRenameVal] = useState('')
  const [confirmDelFor, setConfirmDelFor] = useState<string | null>(null)
  /** the caller's own requests for a person, so the list can say where each one stands */
  const [mine, setMine] = useState<MyClaim[]>([])

  const refresh = useCallback(async () => {
    const [circuits, claims] = await Promise.all([
      sb.rpc('my_circuits'),
      sb.rpc('my_person_claims'),
    ])
    if (circuits.error) setErr(circuits.error.message)
    else setRows((circuits.data as CircuitRow[]) ?? [])
    // Not fatal: without it the list still offers This is me, and the server still answers it.
    setMine(claims.error ? [] : readMyClaims(claims.data))
  }, [sb])

  useEffect(() => {
    void refresh()
  }, [refresh])

  /**
   * ⚠️ A CHANGE TO WHICH CIRCUITS YOU ARE ON IS A CHANGE TO THE CIRCUIT'S BOARD, and only this
   * panel's list was being read again. Each card decides "✓ you're on this board" — and whether
   * to offer ➕ Add me — from the Circuit STORE, which watches the board's own tables and not
   * `circuit_person_groups` or `circuit_person_claims`. So somebody who already owned a board, or
   * whose Add me filed a claim, was offered Add me again for a circuit they were on or waiting on,
   * until the room was re-entered — and adding under another name beside a pending claim makes the
   * second board the card hides Add me to prevent (OPEN-DECISIONS §30f, found 1 Dec 2026).
   *
   * ⚠️ AND ➕ Add me WAITS UNTIL BOTH HAVE ANSWERED (review, 10 Dec 2026). The list is a couple of
   * calls and the board is every table it shows, so the list lands first: a circuit just joined
   * had its card while the board did not know about it yet, and for that gap the card offered
   * Add me — beside the claim the join had just filed, which is the second board again. `settling`
   * is how many re-reads are still out; a count, because an invite link's join and a press of
   * Create can overlap, and kept outside the panel (see `rereads`).
   *
   * allSettled, not all: the wait is for the BOARD's answer, and a list read that threw would end
   * it with the board still out. And `finally`, so nothing going wrong in here leaves Add me held.
   */
  const refreshAll = useCallback(async () => {
    reread(1)
    try {
      const done = await Promise.allSettled([refresh(), circuitStore.refresh()])
      for (const r of done)
        if (r.status === 'rejected') console.error('[circuits] re-read failed', r.reason)
    } finally {
      reread(-1)
    }
  }, [refresh])

  useEffect(() => {
    void sb.auth.getSession().then((res) => {
      const s = sessionOf(res)
      setWhoFailed(s.state === 'unknown')
      setUid(s.state === 'signed-in' ? s.user.id : null)
    })
  }, [sb, whoAsk])

  /**
   * Someone tapped a circuit invite in their messages and landed here.
   *
   * takeJoinCode() takes the code out of the URL FIRST and hands it back exactly once, which is
   * what makes this safe under StrictMode's double mount — the second run finds nothing rather
   * than joining twice — and stops a refresh re-running the join.
   */
  useEffect(() => {
    const code = takeJoinCode()
    if (!code) return
    void (async () => {
      const { error } = await sb.rpc('join_circuit', { p_code: code })
      // Already a member is the common "failure" here and is not worth an error: they followed
      // an invite to somewhere they already are, which from their side worked.
      showToast(error ? error.message : 'Joined circuit')
      if (!error) await refreshAll()
    })()
  }, [sb, refreshAll])

  /** `board`: the change was to which circuits you are on, so the Circuit's board is read too */
  const run = async (
    fn: () => PromiseLike<{ error: { message: string } | null }>,
    ok: string,
    board = false,
  ) => {
    setBusy(true)
    setErr(null)
    const { error } = await fn()
    setBusy(false)
    if (error) {
      setErr(error.message)
    } else {
      showToast(ok)
      await (board ? refreshAll() : refresh())
    }
  }

  const create = () =>
    run(
      async () => {
        const r = await sb.rpc('create_circuit', { p_name: newName })
        if (!r.error) setNewName('')
        return r
      },
      'Circuit created',
      true,
    )

  const join = () =>
    run(
      async () => {
        const r = await sb.rpc('join_circuit', { p_code: joinCode.trim() })
        if (!r.error) setJoinCode('')
        return r
      },
      'Joined circuit',
      true,
    )

  const leave = (id: string) =>
    run(() => sb.rpc('leave_circuit', { p_group: id }), 'Left circuit', true)

  const del = (id: string) =>
    run(
      async () => {
        const r = await sb.rpc('delete_circuit', { p_group: id })
        if (!r.error) setConfirmDelFor(null)
        return r
      },
      'Circuit deleted',
      true,
    )

  /* ⚠️ A REQUEST, NOT A CLAIM (§19e). This used to say "this is now your Circuit", which was true
     at once and was the problem: whoever pressed first got the person's whole log. An admin
     answers it now, and until then nothing about the person changes. */
  const claim = (personId: string) =>
    run(() => sb.rpc('claim_person', { p_person_id: personId }), 'Asked. An admin will confirm it')

  const withdraw = (claimId: string) =>
    run(() => sb.rpc('withdraw_person_claim', { p_claim: claimId }), 'Request withdrawn')

  // Put yourself into a circuit: creates a person you own, shared into that circuit, so a
  // joined-but-empty circuit (like one a friend invited you to) actually gets your data.
  // Not through `run()`, because what to say depends on the answer: the server ASKS for an
  // unclaimed person of the typed name rather than making a second board beside it.
  const addMe = async (groupId: string) => {
    setBusy(true)
    setErr(null)
    const { data, error } = await sb.rpc('add_self_to_circuit', {
      p_group: groupId,
      p_name: addName,
      p_color: addColor,
    })
    setBusy(false)
    if (error) {
      setErr(error.message)
      return
    }
    setAddFor(null)
    setAddName('')
    setAddColor(ADD_PALETTE[0])
    showToast(addMeToast(data, state.people))
    await refreshAll()
  }

  const rename = (groupId: string) =>
    run(
      async () => {
        const r = await sb.rpc('rename_circuit', { p_group: groupId, p_name: renameVal })
        if (!r.error) {
          setRenameFor(null)
          setRenameVal('')
        }
        return r
        /* the 👥 picker and the pool's circuit list take names from the board, and `circuit_groups`
         is not watched — so a rename re-reads it too, like every other change to your circuits */
      },
      'Circuit renamed',
      true,
    )

  /**
   * ⚠️ THE TOAST NAMED THE TIER THAT WAS ASKED FOR, WHICH IS THE ONE THING IT MUST NOT DO.
   * `set_person_visibility` clamps against the row's owner's ceiling and says nothing, so an
   * account capped at "anyone with an account" could press Anyone and be told, in words, "Now
   * visible to: anyone" about a board no stranger can load. The picker only offers reachable
   * levels now, so the two agree — but the message is built from the server's answer rather than
   * from the request, which is what makes that a fact instead of a hope.
   *
   * Not through `run()`, which forwards only `{ error }`. The refresh it does afterwards is kept
   * because the stored tier has to reach the row on screen as well as the toast.
   */
  const setVisibility = async (personId: string, tier: VisibilityTier) => {
    setBusy(true)
    setErr(null)
    const { data, error } = await sb.rpc('set_person_visibility', {
      p_person_id: personId,
      p_tier: tier,
    })
    setBusy(false)
    if (error) {
      setErr(error.message)
      return
    }
    const stored = (typeof data === 'string' ? (data as VisibilityTier) : null) ?? tier
    showToast(`Now visible to: ${TIER_LABEL[stored].toLowerCase()}`)
    await refresh()
  }

  const copyCode = (code: string) => {
    void navigator.clipboard?.writeText(code).then(
      () => showToast('Join code copied'),
      () => showToast('Copy failed — code: ' + code),
    )
  }

  const input: React.CSSProperties = { padding: '0.45rem 0.6rem', flex: 1, minWidth: 0 }
  const myPeople = state.people.filter((p) => uid && p.ownerUserId === uid)
  const claimable = state.people.filter((p) => !p.ownerUserId)
  const waiting = (groupId: string) => waitingIn(groupId, state.people, mine)
  const onBoard = (groupId: string) => myPeople.some((p) => p.groupIds?.includes(groupId))
  /**
   * Whether a circuit's card offers ➕ Add me. ⚠️ ASKED BY THE BUTTON AND BY THE FORM UNDER IT, so
   * the form cannot outlive the offer. The form used to be keyed on `addFor` alone: opened while
   * the card offered, it stayed when the card changed to "Waiting for an admin…", with Add still
   * live and its ✕ Cancel gone with the button (review, 10 Dec 2026).
   *
   * ⚠️ AND NOT ON A BOARD THAT DID NOT LOAD, for the reason `whoFailed` gives: "you are not on this
   * board" is read off the board, and a board nobody got cannot say it. <BoardLoad /> below says
   * so, and its Retry is the way back.
   *
   * ⚠️ NOR BEFORE THE BOARD HAS ANSWERED AT ALL. On a device with no kept board the list of
   * circuits lands before the first board does, and until it did every card read "nobody of yours
   * is on this" off a board with nobody on it. `groupsLoaded` is the board saying the server has
   * answered, and a kept board carries it.
   */
  const offersAddMe = (groupId: string) =>
    !whoFailed &&
    !!state.groupsLoaded &&
    !state.loadFailed?.length &&
    !onBoard(groupId) &&
    !waiting(groupId)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.4rem', maxWidth: 620 }}>
      <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
        A circuit is your crew. Everyone in it sees each other’s stats, but only you can edit your
        own. Share a join code to invite friends; nothing is public unless you choose it.
      </p>

      {/* your circuits */}
      <section>
        <div className="cz-sec" style={{ marginBottom: '0.5rem' }}>
          Your circuits
        </div>
        {rows === null ? (
          <p className="muted" style={{ margin: 0 }}>
            Loading…
          </p>
        ) : rows.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            You’re not in a circuit yet — create one below or join with a code.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {rows.map((c) => (
              <div
                key={c.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  padding: '0.6rem 0.75rem',
                  background: 'var(--b1, rgba(127,127,127,0.06))',
                  borderRadius: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <strong>{c.name}</strong>
                  <span className="muted" style={{ fontSize: '0.76rem' }}>
                    {/* one string, not three: see the count in Watchlist */}
                    {`${c.member_count} member${c.member_count === 1 ? '' : 's'}`} ·{' '}
                    {c.is_owner ? 'owner' : c.role}
                  </span>
                  <div
                    style={{ display: 'flex', gap: '0.4rem', marginLeft: 'auto', flexWrap: 'wrap' }}
                  >
                    {/* "Add me" only makes sense when your data isn't in this circuit yet.
                        Offering it when you're already on the board invited a second, empty
                        board for yourself — which is the duplicate-person bug we closed at
                        the database level. Don't offer the action that causes it. */}
                    {whoFailed ? null : onBoard(c.id) ? (
                      <span className="muted" style={{ fontSize: '0.76rem' }}>
                        ✓ you’re on this board
                      </span>
                    ) : waiting(c.id) ? (
                      /* the same reason as above: Add me beside a request makes a second board */
                      <span className="muted" style={{ fontSize: '0.76rem' }}>
                        Waiting for an admin to confirm you are {waiting(c.id)?.personName}
                      </span>
                    ) : offersAddMe(c.id) ? (
                      <button
                        className="btn btn-ghost"
                        onClick={() => {
                          setAddFor((cur) => (cur === c.id ? null : c.id))
                          setAddName('')
                          setAddColor(ADD_PALETTE[0])
                        }}
                        /* not while a change to your circuits is still being read back: the board
                           that decides this offer has not answered yet — see refreshAll */
                        disabled={settling > 0}
                        style={{ fontSize: '0.78rem' }}
                        title="Put your data into this circuit so its members can see it"
                        aria-expanded={addFor === c.id}
                      >
                        {addFor === c.id ? '✕ Cancel' : '➕ Add me'}
                      </button>
                    ) : null}
                    {c.is_owner && (
                      <button
                        className="btn btn-ghost"
                        onClick={() => {
                          setRenameFor((cur) => (cur === c.id ? null : c.id))
                          setRenameVal(c.name)
                        }}
                        style={{ fontSize: '0.78rem' }}
                        title="Rename this circuit"
                        aria-expanded={renameFor === c.id}
                      >
                        {renameFor === c.id ? '✕ Cancel' : '✏️ Rename'}
                      </button>
                    )}
                    {c.is_owner && c.join_code && (
                      <>
                        <button
                          className="btn btn-ghost"
                          onClick={() => copyCode(c.join_code!)}
                          style={{ fontSize: '0.78rem' }}
                          title="Copy the join code to invite friends"
                        >
                          🔗 Copy code ({c.join_code})
                        </button>
                        {/* The same code, but delivered — copying it still leaves you to find
                            somewhere to paste it. Same gesture as Snake's challenge, and it can
                            only reach people you could already message. */}
                        <InviteFriends
                          body={circuitInviteMessage(c.join_code, c.name)}
                          label="✉️ Invite a friend"
                          title="Send a friend an invite to this circuit"
                          verb="invite"
                          emptyHint="No friends yet — add someone in Chat and you can invite them here."
                          hint="They’ll get it in your messages, with a button that puts them straight into this circuit."
                        />
                      </>
                    )}
                    {!c.is_owner && (
                      <button
                        className="btn btn-ghost"
                        onClick={() => leave(c.id)}
                        disabled={busy}
                        style={{ fontSize: '0.78rem' }}
                      >
                        Leave
                      </button>
                    )}
                    {c.is_owner && (
                      <button
                        className="btn btn-ghost"
                        onClick={() => setConfirmDelFor((cur) => (cur === c.id ? null : c.id))}
                        style={{
                          fontSize: '0.78rem',
                          color: '#f46b6b',
                          borderColor: 'rgba(244,107,107,0.4)',
                        }}
                        title="Delete this circuit"
                        aria-expanded={confirmDelFor === c.id}
                      >
                        {confirmDelFor === c.id ? '✕ Cancel' : '🗑 Delete'}
                      </button>
                    )}
                  </div>
                </div>
                {confirmDelFor === c.id && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      flexWrap: 'wrap',
                      fontSize: '0.82rem',
                    }}
                  >
                    <span className="muted">
                      Delete <strong>{c.name}</strong> for everyone? Its shared movies, watchlist,
                      and members are removed — this can’t be undone.
                    </span>
                    <button
                      className="btn"
                      onClick={() => del(c.id)}
                      disabled={busy}
                      style={{ background: '#e5484d', color: '#fff', borderColor: 'transparent' }}
                    >
                      Yes, delete
                    </button>
                  </div>
                )}
                {renameFor === c.id && (
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <input
                      value={renameVal}
                      onChange={(e) => setRenameVal(e.target.value)}
                      placeholder="New circuit name"
                      style={{ ...input, flex: '1 1 160px' }}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && renameVal.trim() && !busy) rename(c.id)
                      }}
                    />
                    <button
                      className="btn"
                      onClick={() => rename(c.id)}
                      disabled={busy || !renameVal.trim()}
                      style={{
                        background: 'var(--accent,#7c6af7)',
                        color: 'var(--btn-text)',
                        borderColor: 'transparent',
                      }}
                    >
                      Save
                    </button>
                  </div>
                )}
                {addFor === c.id && offersAddMe(c.id) && (
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.5rem',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                    }}
                  >
                    <input
                      value={addName}
                      onChange={(e) => setAddName(e.target.value)}
                      placeholder="Your name in this circuit"
                      style={{ ...input, flex: '1 1 160px' }}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && addName.trim() && !busy && !settling) addMe(c.id)
                      }}
                    />
                    <div style={{ display: 'flex', gap: '0.3rem' }}>
                      {ADD_PALETTE.map((col) => (
                        <button
                          key={col}
                          onClick={() => setAddColor(col)}
                          aria-label={`Pick colour ${col}`}
                          style={{
                            width: 22,
                            height: 22,
                            minWidth: 'auto',
                            padding: 0,
                            borderRadius: '50%',
                            background: col,
                            border:
                              addColor === col
                                ? '2px solid var(--fg,#fff)'
                                : '2px solid transparent',
                            boxShadow: addColor === col ? '0 0 0 1px rgba(0,0,0,0.35)' : 'none',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        />
                      ))}
                    </div>
                    <button
                      className="btn"
                      onClick={() => addMe(c.id)}
                      disabled={busy || settling > 0 || !addName.trim()}
                      style={{
                        background: 'var(--accent,#7c6af7)',
                        color: 'var(--btn-text)',
                        borderColor: 'transparent',
                      }}
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* create + join */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <div>
          <div className="cz-sec" style={{ marginBottom: '0.4rem' }}>
            Start a circuit
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Circuit name (e.g. The Crew)"
              style={input}
            />
            <button
              className="btn"
              onClick={create}
              disabled={busy || !newName.trim()}
              style={{
                background: 'var(--accent,#7c6af7)',
                color: 'var(--btn-text)',
                borderColor: 'transparent',
              }}
            >
              Create
            </button>
          </div>
        </div>
        <div>
          <div className="cz-sec" style={{ marginBottom: '0.4rem' }}>
            Join with a code
          </div>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Paste a join code"
              style={input}
            />
            <button className="btn" onClick={join} disabled={busy || !joinCode.trim()}>
              Join
            </button>
          </div>
        </div>
      </section>

      {whoFailed && (
        <CouldNotLoad what="which circuits are yours" onRetry={() => setWhoAsk((n) => n + 1)} />
      )}
      {/* this tab sits outside the room's own notice, and the cards above stop offering ➕ Add me
          on a board that did not load — so it is said here, with the Retry that brings it back */}
      <BoardLoad />
      {/* your own Circuit(s): just yours, with the public-board opt-in */}
      {myPeople.length > 0 && (
        <section>
          <div className="cz-sec" style={{ marginBottom: '0.4rem' }}>
            {myPeople.length > 1 ? 'Your Circuits' : 'Your Circuit'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            {myPeople.map((p) => (
              <div
                key={p.id}
                style={{ ...personRow(p.color), flexDirection: 'column', alignItems: 'stretch' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ color: personInk(p.color) }}>{p.name}</strong>
                  <span className="muted" style={{ fontSize: '0.76rem' }}>
                    ✓ yours
                  </span>
                </div>
                <VisibilityPicker
                  value={p.visibility ?? 'private'}
                  onChange={(t) => void setVisibility(p.id, t)}
                  disabled={busy}
                  kind="circuit"
                  /* a person has a stable text id, so the chooser loads and saves its own list */
                  certainItem={{ kind: 'circuit_person', id: p.id }}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* claiming is tucked away — only unclaimed people, only if you open it */}
      {claimable.length > 0 && (
        <section>
          <button
            className="btn btn-ghost"
            onClick={() => setClaimOpen((o) => !o)}
            style={{ fontSize: '0.8rem' }}
            aria-expanded={claimOpen}
          >
            {claimOpen ? '▾' : '▸'} Claim your Circuit
            {myPeople.length === 0 && (
              <span className="muted" style={{ marginLeft: '0.4rem', fontSize: '0.74rem' }}>
                ({claimable.length} unclaimed)
              </span>
            )}
          </button>
          {claimOpen && (
            <ClaimableList
              people={claimable}
              mine={mine}
              busy={busy}
              onClaim={(id) => void claim(id)}
              onWithdraw={(id) => void withdraw(id)}
            />
          )}
        </section>
      )}

      {err && (
        <p style={{ color: '#ff5566', margin: 0, fontSize: '0.82rem' }} role="alert">
          {err}
        </p>
      )}
    </div>
  )
}
