import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  cameFromPasswordReset,
  getSessionUser,
  onAuthStateChange,
  peekPersistedUserId,
  signOut,
  updateUserEmail,
  updateUserPassword,
} from '../finance/auth'
import { previewMember, PREVIEW_ME, PREVIEW_GROUPS } from '../dev/previewMember'
import { hasFinanceSupabaseEnv } from '../finance/env'
import { getSupabaseClient } from '../finance/client'
import { read } from '../lib/read'
import type { SupabaseClient } from '@supabase/supabase-js'
import { site } from '../config/site'
import { VisibilityPicker } from '../components/VisibilityPicker'
import { CirclesCard } from '../components/CirclesCard'
import type { VisibilityTier } from '../circuit/types'
import { PICTURES_EACH, PICTURE_BYTES_ALL, picturesUsed, type Used } from '../pictures/cloud'
import { sayBytes } from '../pictures/shrink'
import { showToast } from '../circuit/toast'
import { YourCopy } from '../chronicle/YourCopy'
import { PhoneAlertsCard } from '../notify/PhoneAlertsCard'
import { Toast } from '../circuit/ui/Toast'
import { CouldNotLoad } from '../ui/CouldNotLoad'
import { loadMyCircuits, loadMyDetails } from './accountReads'
import { loadPublishing, publishingChanged } from '../profile/profileReads'
import { useRead } from '../lib/useRead'
import { followHere } from '../nav/followHere'
import { readNicknames, maySaveNicknames, type NicknamesRead } from './nicknamesRead'
import {
  backupName,
  backupSays,
  backupTotal,
  countBackup,
  makeBackup,
  myBackupCounts,
  restoreBackup,
} from '../backup'
import { notKept, notKeptLines, subscribeNotKept } from '../library/notKept'
import { slotKey } from '../library/kept'
import { localSlots } from '../library/cloud'

function normalizeError(err: unknown): string {
  if (!err) return 'Unknown error'
  if (typeof err === 'string') return err
  const msg = (err as { message?: unknown } | null)?.message
  return typeof msg === 'string' && msg ? msg : String(err)
}

// Small labeled input so the profile form stays readable.
function Field({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  autoComplete,
  disabled,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  placeholder?: string
  autoComplete?: string
  disabled?: boolean
}) {
  return (
    <label style={{ display: 'grid', gap: 5, minWidth: 0 }}>
      <span className="muted" style={{ fontSize: '0.82rem' }}>
        {label}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        disabled={disabled}
      />
    </label>
  )
}

/**
 * Your handle, and a way to change it.
 *
 * ⚠️ IT USED TO SAY "set at sign-up", which was true and was not a design decision. Renaming was
 * IMPOSSIBLE: profiles.username is a foreign key to player_registry(player_name) and it was ON
 * UPDATE NO ACTION, so updating the registry broke the reference and updating profiles first had
 * nothing to point at. The label was the shape of a database constraint showing through the UI.
 * See docs/2026-09-09-tin-is-ramtin.sql, which made the key cascade.
 *
 * ⚠️ THE SERVER DOES THE VALIDATING. The checks here exist to answer instantly, not to decide —
 * player_registry takes no client writes at all, and rename_my_handle re-checks length, charset,
 * ownership and uniqueness before touching anything. A handle is unique across everybody, so the
 * only honest arbiter is the unique index; anything this file believes is a guess about a value
 * somebody else may be taking at the same moment.
 */
function HandleRow({
  sb,
  username,
  onRenamed,
}: {
  sb: SupabaseClient
  username: string
  onRenamed: (name: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(username)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const open = () => {
    setDraft(username)
    setErr(null)
    setEditing(true)
  }

  /* the same rules the function enforces, so the common mistakes answer without a round trip */
  const trimmed = draft.trim()
  const localProblem =
    trimmed.length < 2 || trimmed.length > 16
      ? 'A handle is 2 to 16 characters.'
      : !/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(trimmed)
        ? 'Use letters, numbers, spaces, - and _, starting with a letter or number.'
        : null

  async function submit() {
    if (localProblem || trimmed === username) return setEditing(false)
    setBusy(true)
    setErr(null)
    try {
      const { data, error } = await sb.rpc('rename_my_handle', { p_new: trimmed })
      if (error) throw error
      onRenamed(typeof data === 'string' && data ? data : trimmed)
      setEditing(false)
    } catch (e: unknown) {
      const msg = normalizeError(e)
      /* ⚠️ the one error worth translating: before the migration runs, PostgREST reports the
         function as missing, and "Could not find the function" tells nobody anything. */
      setErr(
        /rename_my_handle|schema cache|does not exist/i.test(msg)
          ? 'Renaming is not switched on yet — the database migration has not been run.'
          : msg,
      )
    } finally {
      setBusy(false)
    }
  }

  if (!editing)
    return (
      <span className="muted" style={{ fontSize: '0.82rem' }}>
        @{username}{' '}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={open}
          /**
           * ⚠️ 24px IS THE FLOOR AND THIS WAS 17, measured by `scripts/mobile-audit.js` at 375 —
           * the only finding in the whole room. It reads as a word beside the handle, which is
           * why it was styled like one, but it is a button and WCAG 2.5.8 does not care what it
           * looks like. The size is in PIXELS rather than rem because the root size on this site
           * is fluid, so a rem is not a length here.
           */
          style={{
            padding: '2px 8px',
            fontSize: '0.75rem',
            minHeight: 24,
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          Change
        </button>
      </span>
    )

  return (
    <span
      style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}
    >
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        autoFocus
        maxLength={16}
        aria-label="Your handle"
        /* ⚠️ NOT a submit inside the profile form — this sits inside that <form>, so Enter here
           would otherwise save the whole profile instead of the handle. */
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void submit()
          }
          if (e.key === 'Escape') setEditing(false)
        }}
        style={{ width: '11rem', fontSize: '0.85rem' }}
      />
      <button
        type="button"
        className="btn"
        disabled={busy || !!localProblem || trimmed === username}
        onClick={() => void submit()}
        style={{ padding: '2px 10px', fontSize: '0.78rem' }}
      >
        {busy ? '…' : 'Save'}
      </button>
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => setEditing(false)}
        style={{ padding: '2px 10px', fontSize: '0.78rem' }}
      >
        Cancel
      </button>
      {(err || localProblem) && (
        /* ⚠️ SAID ALOUD, NOT ONLY DRAWN: the server's refusal arrives after Save and interrupts
           (alert); a rule broken mid-word is said when the typing pauses (status), or every
           keystroke under two characters would cut the screen reader off */
        <span
          className="muted"
          role={err ? 'alert' : 'status'}
          style={{ fontSize: '0.75rem', color: 'var(--danger, #e5484d)' }}
        >
          {err ?? localProblem}
        </span>
      )}
    </span>
  )
}

// ── Profile: all your info ─────────────────────────────────────────────────
type MyProfile = {
  username: string | null
  first_name: string | null
  middle_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  birthday: string | null
  address: string | null
  venmo: string | null
  cashapp: string | null
  zelle: string | null
}

/** exported for its test (AccountSettings.reads.test.tsx) */
export function MemberProfileCard({
  canFinance,
  onRenamed,
}: {
  canFinance: boolean
  /** the handle row saved a new handle — the page's link to your page follows it */
  onRenamed?: (name: string) => void
}) {
  const sb = useMemo(() => getSupabaseClient(), [])
  /* opened by hand this visit. Not persisted, because once anything is filled in `hasSerious`
     keeps the block open by itself — and an empty section that stays expanded forever because
     you once tapped a button is just the open fields again, slower. */
  const [opened, setOpened] = useState(false)
  const [form, setForm] = useState<MyProfile | null>(null)
  /**
   * ⚠️ A FAILED READ IS NOT "NOT A MEMBER". It used to hide this card exactly as for somebody with
   * no profile row, so a blip took your details off the page with nothing said. And it saves
   * nothing while failed: there is no form to save from until a read has answered.
   */
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [detailsTry, setDetailsTry] = useState(0)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    /* ⚠️ The one card in this file that had no preview branch, so it was the one card that
       could not be looked at without a real session — including the handle editor inside it.
       Same harness and same rule as the others: a stand-in identity, no real auth touched. */
    if (previewMember) {
      setForm({
        username: PREVIEW_ME.username,
        first_name: 'Preview',
        middle_name: null,
        last_name: 'You',
        email: PREVIEW_ME.email,
        phone: null,
        birthday: null,
        address: null,
        venmo: null,
        cashapp: null,
        zelle: null,
      })
      return
    }
    let live = true
    void loadMyDetails<MyProfile>(sb).then((r) => {
      if (!live) return
      setRetrying(false)
      setFailed(!r.ok)
      /* no profile row = not a member yet, which hides the card: that one is a real answer */
      if (r.ok && r.data) setForm(r.data)
    })
    return () => {
      live = false
    }
  }, [sb, detailsTry])

  if (!form && failed)
    return (
      <div className="card">
        <CouldNotLoad
          what="your info"
          onRetry={() => {
            setRetrying(true)
            setDetailsTry((n) => n + 1)
          }}
          retrying={retrying}
        />
      </div>
    )
  if (!form) return null

  const set = (k: keyof MyProfile, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f))
  const val = (k: keyof MyProfile) => form[k] ?? ''
  /* anything already on file keeps its field on screen, whoever you are — see the note below */
  const hasSerious = (
    ['phone', 'birthday', 'address', 'venmo', 'cashapp', 'zelle'] as (keyof MyProfile)[]
  ).some((k) => (form[k] ?? '') !== '')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      const { error } = await sb.rpc('update_my_profile', {
        p_first_name: form.first_name,
        p_middle_name: form.middle_name,
        p_last_name: form.last_name,
        p_contact_email: form.email,
        p_phone: form.phone,
        p_birthday: form.birthday,
        p_address: form.address,
        p_venmo: form.venmo,
        p_cashapp: form.cashapp,
        p_zelle: form.zelle,
      })
      if (error) throw error
      setNotice('Saved.')
    } catch (e: unknown) {
      setError(normalizeError(e))
    } finally {
      setSaving(false)
    }
  }

  const sectionLabel: React.CSSProperties = {
    fontSize: '0.72rem',
    fontWeight: 700,
    letterSpacing: '0.05em',
    textTransform: 'uppercase',
    margin: '0.3rem 0 -0.2rem',
  }

  return (
    <form
      className="card"
      onSubmit={(e) => void save(e)}
      style={{ display: 'grid', gap: '0.85rem' }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>Your info</h3>
        {form.username && (
          <HandleRow
            sb={sb}
            username={form.username}
            onRenamed={(name) => {
              setForm((f) => (f ? { ...f, username: name } : f))
              onRenamed?.(name)
            }}
          />
        )}
      </div>

      <div className="muted" style={sectionLabel}>
        Name
      </div>
      <div
        style={{
          display: 'grid',
          gap: '0.6rem',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
        }}
      >
        <Field label="First" value={val('first_name')} onChange={(v) => set('first_name', v)} />
        <Field label="Middle" value={val('middle_name')} onChange={(v) => set('middle_name', v)} />
        <Field label="Last" value={val('last_name')} onChange={(v) => set('last_name', v)} />
      </div>

      <div className="muted" style={sectionLabel}>
        Contact
      </div>
      <div
        style={{
          display: 'grid',
          gap: '0.6rem',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        }}
      >
        <Field
          label="Contact email"
          value={val('email')}
          onChange={(v) => set('email', v)}
          type="email"
          placeholder="kept private"
          autoComplete="email"
        />
      </div>

      {/* ⚠️ ONLY FOR THE ACCOUNTS THE INVESTMENTS SIDE ACTUALLY INVOLVES.
          These fields exist so a fund can identify a real person and settle up with them —
          phone, date of birth, home address, payment handles. They were shown to everybody, so
          nine people were asked for their address and their Venmo in order to vote on films.
          Exactly one ever filled them in, which is the measurement rather than the guess.

          The gate is the finance feature itself (admin, or a family invite — see my_features),
          not a new rule invented here: the fields belong to that system, so they appear for the
          people in it.

          ⚠️ `hasSerious` is the escape hatch and is not optional. Anyone who already filled
          these in before the gate existed must still be able to see and clear them — hiding
          somebody's home address from them while keeping it on file is worse than asking. */}
      {/* ⚠️ HIDDEN IS NOT REMOVED. A friend may well want to share this — settling up, or taking
          you up on the investments side — so the way in stays one tap away and says what it is
          for. What is gone is the ambush: six open boxes asking for a home address from someone
          who came to vote on films. Opting in is a decision; a form is not. */}
      {!(canFinance || hasSerious || opened) && (
        <button
          type="button"
          className="btn"
          onClick={() => setOpened(true)}
          /* ⚠️ justifySelf, not alignSelf: the card is a grid, so a stretched item fills the
             row and a quiet opt-in ends up looking like the primary action on the page */
          style={{ marginTop: '1rem', opacity: 0.75, justifySelf: 'start' }}
        >
          ＋ More about you (optional)
        </button>
      )}

      {(canFinance || hasSerious || opened) && (
        <>
          <div className="muted" style={sectionLabel}>
            {canFinance ? 'Investments details' : 'More about you'}
          </div>
          <p className="muted" style={{ margin: '0 0 0.5rem', fontSize: '0.78rem' }}>
            {/* ⚠️ "nobody else sees these" would be a lie, and it is the exact lie you must not
                tell on a box asking for somebody's home address. profiles_select is
                `user_id = auth.uid() OR is_admin()` — checked, not assumed.
                ⚠️ NAMED, not "whoever runs the site". One person runs this and everyone here
                was invited by him; the coy version reads as a company hedging about which
                department holds your address. It comes from site.name so it cannot drift. */}
            {canFinance
              ? `For the investments side — how a payout reaches you. Only you and ${site.name} can see them.`
              : `Optional, and nothing on the site asks for them. Fill them in if you have been asked to share them directly. Only you and ${site.name} can see them.`}
          </p>
          <div
            style={{
              display: 'grid',
              gap: '0.6rem',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            }}
          >
            <Field
              label="Phone"
              value={val('phone')}
              onChange={(v) => set('phone', v)}
              type="tel"
              autoComplete="tel"
            />
            <Field
              label="Birthday"
              value={val('birthday')}
              onChange={(v) => set('birthday', v)}
              type="date"
            />
            <Field label="Address" value={val('address')} onChange={(v) => set('address', v)} />
            <Field label="Venmo" value={val('venmo')} onChange={(v) => set('venmo', v)} />
            <Field label="Cash App" value={val('cashapp')} onChange={(v) => set('cashapp', v)} />
            <Field label="Zelle" value={val('zelle')} onChange={(v) => set('zelle', v)} />
          </div>
        </>
      )}

      {/* live regions, so a save's answer is heard as well as drawn. The status line is here
          before it has anything to say and the alert is not — see the password form for why */}
      <p className="muted said-line" role="status" style={{ margin: 0 }}>
        {notice || null}
      </p>
      {error && (
        <p role="alert" style={{ margin: 0, color: 'var(--accent-2)', fontSize: '0.85rem' }}>
          {error}
        </p>
      )}
      <button
        className="btn"
        type="submit"
        disabled={saving}
        style={{
          background: 'var(--accent,#7c6af7)',
          color: 'var(--btn-text)',
          borderColor: 'transparent',
        }}
      >
        {saving ? 'Saving…' : 'Save your info'}
      </button>
    </form>
  )
}

// ── Friends: the circuits you belong to ────────────────────────────────────
type CircuitRow = {
  id: string
  name: string
  role: string
  member_count: number
  is_owner: boolean
  /** how you appear inside THIS circuit; null = use your ordinary name */
  nickname: string | null
}

/**
 * Display names. Your profile name is the default; each field below overrides it for one
 * context, and clearing a field falls back again. The chain is resolved server-side by
 * display_name() / snake_display_name(), so every surface agrees.
 */

/**
 * Claim an old leaderboard handle. Scores from before you had an account sit under whatever
 * name was typed at the time, owned by nobody — this attaches them
 * to you. First claim wins, and it can't take a handle someone else already owns.
 */
/**
 * Who may learn that a Snake handle is you. The tier lives on the handle rather than on
 * each score, because score_history has no user_id at all — the link runs through
 * player_registry. Someone with several handles gets one decision for all of them, since
 * "these are me" is one fact.
 */
function SnakeVisibility() {
  const [tier, setTier] = useState<VisibilityTier | null>(null)
  const [handles, setHandles] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  /**
   * ⚠️ A FAILED READ IS NOT "NOTHING CLAIMED" (the Supabase failure audit, AccountSettings:510).
   * It hid this control outright, so a member whose old handles say who they are could not see
   * or change who may learn that — the one setting here about a privacy choice already made.
   */
  const [failed, setFailed] = useState(false)
  const [ask, setAsk] = useState(0)

  useEffect(() => {
    if (previewMember) {
      setHandles(['preview', 'preview phone'])
      setTier('friends')
      return
    }
    let live = true
    void read<{ player_name: string; visibility: VisibilityTier }[]>(
      getSupabaseClient().rpc('my_snake_handles'),
    ).then((r) => {
      if (!live) return
      setFailed(!r.ok)
      if (!r.ok) return
      setHandles(r.data.map((x) => x.player_name))
      setTier(r.data[0]?.visibility ?? 'friends')
    })
    return () => {
      live = false
    }
  }, [ask])

  if (failed)
    return (
      <CouldNotLoad
        what="your Snake handles and who can tell they are you"
        onRetry={() => setAsk((n) => n + 1)}
      />
    )
  // nothing claimed yet means nothing to decide about
  if (!tier || handles.length === 0) return null

  const change = async (t: VisibilityTier) => {
    if (previewMember) {
      setTier(t)
      return
    }
    setBusy(true)
    /**
     * ⚠️ WHAT CAME BACK, NOT WHAT WENT IN. This used to `setTier(t)` on any non-error reply,
     * and the setter clamps a tier above the account's ceiling without comment — so a member
     * capped at "anyone with an account" could press "Anyone" and watch the control settle on
     * it while the database held something narrower. The picker only offers reachable levels
     * now, so the two should agree; storing the server's answer is what makes that a measured
     * fact rather than an assumption.
     *
     * It returns the stored tier where it used to return a row count — which was a worse
     * answer than it looked, since `0` means both "no handle to set" and "refused".
     */
    const { data, error } = await getSupabaseClient().rpc('set_my_snake_visibility', { p_tier: t })
    if (!error) {
      if (typeof data === 'string') {
        setTier(data as VisibilityTier)
        showToast('Snake name visibility updated')
      } else {
        /* null means no claimed handle to set — which this card does not render for, so it can
           only mean the handle went while the page was open. Say so rather than show a level
           nothing is stored at. */
        showToast('Couldn’t find a handle to change — reload the page')
      }
    }
    setBusy(false)
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <VisibilityPicker
        value={tier}
        onChange={(t) => void change(t)}
        kind="snake"
        disabled={busy}
        /* ⚠️ `certain` IS NOT OFFERED HERE AND THE SETTER IS WHY, not the copy.
           `set_my_snake_visibility` moves EVERY handle you have claimed in one write, so there
           is no single item for a per-item list to belong to — a Certain list has to hang off
           one row. Offering the level would be a control that stores a tier reaching nobody. */
        omit={['certain']}
        label={`Who can tell ${handles.length > 1 ? 'these handles are' : 'this handle is'} you?`}
      />
      <p className="muted" style={{ margin: 0, fontSize: '0.75rem' }}>
        {handles.length > 1 ? 'Your handles: ' : 'Your handle: '}
        {handles.join(', ')}
      </p>
    </div>
  )
}

function ClaimSnakeName() {
  const sb = useMemo(() => getSupabaseClient(), [])
  const [handle, setHandle] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function claim() {
    const h = handle.trim()
    if (!h) return
    setBusy(true)
    setMsg(null)
    const { error } = await sb.rpc('claim_snake_name', { p_name: h })
    setBusy(false)
    if (error) setMsg(error.message)
    else {
      setMsg(`“${h}” is yours — its scores now count as you.`)
      setHandle('')
    }
  }

  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>Claim an old handle</span>
      <span className="muted" style={{ fontSize: '0.78rem' }}>
        Played Snake before you had an account? Claim that name to keep those scores.
      </span>
      <span style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
        <input
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void claim()}
          placeholder="The name you played under"
          maxLength={24}
          aria-label="Leaderboard handle to claim"
          style={{ flex: 1, minWidth: 160 }}
        />
        <button
          className="btn cz-tap"
          type="button"
          onClick={() => void claim()}
          disabled={busy || !handle.trim()}
        >
          {busy ? '…' : 'Claim'}
        </button>
      </span>
      {msg && (
        <span className="muted" style={{ fontSize: '0.78rem' }}>
          {msg}
        </span>
      )}
    </div>
  )
}

/** my own row's three names, or `{ ok: false }` — a throw is a failed read like any other */
async function fetchNicknames(sb: SupabaseClient): Promise<NicknamesRead> {
  try {
    const { data: auth } = await sb.auth.getSession()
    const me = auth.session?.user.id ?? null
    if (!me) return readNicknames({ data: null, error: null }, null)
    /* pinned to `me` rather than `.limit(1)`: an admin can read every row — see nicknamesRead.ts */
    return readNicknames(
      await sb
        .from('profiles')
        .select('user_id,nickname,circuit_nickname,snake_nickname')
        .eq('user_id', me)
        .maybeSingle(),
      me,
    )
  } catch (error) {
    return readNicknames({ data: null, error }, null)
  }
}

function NicknamesCard() {
  const sb = useMemo(() => getSupabaseClient(), [])
  const [nickname, setNickname] = useState('')
  const [circuitNickname, setCircuitNickname] = useState('')
  const [snakeNickname, setSnakeNickname] = useState('')
  /* ⚠️ THE BOXES ARE ONLY KNOWN AFTER A READ THAT SUCCEEDED, and Save names waits for one — it
     sends all three, and a blank is stored as "no name", so boxes left empty by a failed read
     would erase the names they failed to show. See nicknamesRead.ts. The workbench has no
     session, so it starts from three blank boxes the way it always did. */
  const [read, setRead] = useState<NicknamesRead | null>(
    previewMember
      ? { ok: true, names: { nickname: '', circuitNickname: '', snakeNickname: '' } }
      : null,
  )
  const [retrying, setRetrying] = useState(false)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [err, setErr] = useState<string | null>(null)

  /* the setters are stable, so this is too, and the effect can name it */
  const take = useCallback((r: NicknamesRead) => {
    setRead(r)
    if (!r.ok) return
    setNickname(r.names.nickname)
    setCircuitNickname(r.names.circuitNickname)
    setSnakeNickname(r.names.snakeNickname)
  }, [])

  useEffect(() => {
    if (previewMember) return
    let alive = true
    void fetchNicknames(sb).then((r) => {
      if (alive) take(r)
    })
    return () => {
      alive = false
    }
  }, [sb, take])

  async function retry() {
    setRetrying(true)
    take(await fetchNicknames(sb))
    setRetrying(false)
  }

  const canSave = maySaveNicknames(read, state === 'saving')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!canSave) return
    setState('saving')
    setErr(null)
    const { error } = await sb.rpc('set_my_nicknames', {
      p_nickname: nickname,
      p_circuit_nickname: circuitNickname,
      p_snake_nickname: snakeNickname,
    })
    if (error) {
      setErr(error.message)
      setState('error')
    } else {
      setState('saved')
      window.setTimeout(() => setState('idle'), 1800)
    }
  }

  const field = (label: string, hint: string, value: string, onChange: (v: string) => void) => (
    <label style={{ display: 'grid', gap: 3 }}>
      <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{label}</span>
      <span className="muted" style={{ fontSize: '0.78rem' }}>
        {hint}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={24}
        placeholder="Leave blank to use your name"
      />
    </label>
  )

  return (
    <form className="card" onSubmit={save} style={{ display: 'grid', gap: 12 }}>
      <h3 style={{ margin: 0 }}>What people call you</h3>
      <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
        Your name is the default everywhere. Override it per place — clear a field to go back.
      </p>
      {/* ⚠️ A POINTER, NOT A SECOND FIELD. Everything in this card is a free-text override that
          can be blank and can collide; the handle is the one globally unique name, and editing
          it lives with the identity it belongs to. But "what am I called" is the question that
          brings somebody here, so leaving them to guess is how it ends up reported as missing. */}
      <p className="muted" style={{ margin: 0, fontSize: '0.8rem', opacity: 0.75 }}>
        Looking for your @handle? It is the unique one, up under <strong>Your info</strong>.
      </p>
      {/* no boxes at all until the names are known: an empty box says "none set", which is the
          one thing a failed read must not say */}
      {read === null ? (
        <p className="muted" style={{ margin: 0 }}>
          Loading your nicknames…
        </p>
      ) : !read.ok ? (
        <CouldNotLoad what="your nicknames" onRetry={() => void retry()} retrying={retrying} />
      ) : (
        <>
          {field(
            'Nickname',
            'Used anywhere you have no more specific name.',
            nickname,
            setNickname,
          )}
          {field(
            'In the Circuit',
            'How you appear on the board, feed and charts.',
            circuitNickname,
            setCircuitNickname,
          )}
          {field(
            'On the Snake leaderboard',
            'Your arcade handle.',
            snakeNickname,
            setSnakeNickname,
          )}
        </>
      )}
      <SnakeVisibility />
      <ClaimSnakeName />
      {err && (
        <p
          className="muted"
          role="alert"
          style={{ margin: 0, color: 'var(--accent-2)', fontSize: '0.85rem' }}
        >
          {err}
        </p>
      )}
      <div>
        {/* `save` asks the same question, so it holds however the form is submitted — Enter in
            any box in this card submits it, ClaimSnakeName's included */}
        <button className="btn" type="submit" disabled={!canSave}>
          {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved ✓' : 'Save names'}
        </button>
      </div>
    </form>
  )
}

/** How you appear inside one circuit. Blank falls back to your ordinary name. */
function CircuitNickname({
  groupId,
  initial,
  onSaved,
}: {
  groupId: string
  initial: string
  onSaved: (v: string) => void
}) {
  const sb = useMemo(() => getSupabaseClient(), [])
  const [value, setValue] = useState(initial)
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const dirty = value.trim() !== initial.trim()

  async function save() {
    if (!dirty) return
    setState('saving')
    const { error } = await sb.rpc('set_my_circuit_nickname', {
      p_group: groupId,
      p_nickname: value,
    })
    if (error) {
      setState('idle')
      return
    }
    onSaved(value.trim())
    setState('saved')
    window.setTimeout(() => setState('idle'), 1500)
  }

  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}
      title="Your name inside this circuit"
    >
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void save()}
        maxLength={24}
        placeholder="Name here"
        aria-label="Your nickname in this circuit"
        style={{ width: 130, padding: '0.3rem 0.5rem', fontSize: '0.85rem' }}
      />
      {dirty ? (
        <button className="btn cz-tap" onClick={() => void save()} disabled={state === 'saving'}>
          {state === 'saving' ? '…' : 'Save'}
        </button>
      ) : (
        state === 'saved' && (
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            ✓
          </span>
        )
      )}
    </span>
  )
}

/** exported for its test (AccountSettings.reads.test.tsx) */
export function CircuitsCard() {
  const sb = useMemo(() => getSupabaseClient(), [])
  const [rows, setRows] = useState<CircuitRow[] | null>(null)
  /** ⚠️ a failed read is not "You're not in a circuit yet", which is what it used to say */
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [circuitsTry, setCircuitsTry] = useState(0)

  useEffect(() => {
    if (previewMember) {
      // stand-in circuits so the per-circuit name editor can be inspected (see previewMember)
      setRows(
        PREVIEW_GROUPS.map((g, i) => ({
          id: g.id,
          name: g.name,
          role: 'member',
          member_count: 4 - i,
          is_owner: i === 0,
          nickname: i === 0 ? 'CrewCaptain' : null,
        })),
      )
      return
    }
    let live = true
    void loadMyCircuits<CircuitRow>(sb).then((r) => {
      if (!live) return
      setRetrying(false)
      setFailed(!r.ok)
      if (r.ok) setRows(r.data)
    })
    return () => {
      live = false
    }
  }, [sb, circuitsTry])

  if (rows === null && failed)
    return (
      <article className="card" style={{ display: 'grid', gap: '0.7rem' }}>
        <h3 style={{ margin: 0 }}>Your circuits &amp; friends</h3>
        <CouldNotLoad
          what="your circuits"
          onRetry={() => {
            setRetrying(true)
            setCircuitsTry((n) => n + 1)
          }}
          retrying={retrying}
        />
      </article>
    )
  if (rows === null) return null

  return (
    <article className="card" style={{ display: 'grid', gap: '0.7rem' }}>
      <h3 style={{ margin: 0 }}>Your circuits &amp; friends</h3>
      <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
        Everyone in a circuit sees each other’s stats. Manage members and invites in The Circuit.
      </p>
      {rows.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          You’re not in a circuit yet.
        </p>
      ) : (
        <div style={{ display: 'grid', gap: '0.4rem' }}>
          {rows.map((c) => (
            <div
              key={c.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                flexWrap: 'wrap',
                padding: '0.5rem 0.7rem',
                background: 'var(--b1,rgba(127,127,127,0.06))',
                borderRadius: 8,
              }}
            >
              {/* ⚠️ A CIRCUIT'S NAME HAS NO LENGTH LIMIT AND NEEDS NO SPACE, and its owner picks it
                  for everybody in it. Unbreakable, it set the least width of this row, so of the
                  page's one `1fr` column — every card on Account ran past a phone's right edge
                  and was cut off there. `anywhere`, not `break-word`: only `anywhere` lowers the
                  least width a column is sized from. It breaks a word only when nothing else
                  fits, so an ordinary name wraps as before. */}
              <strong style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{c.name}</strong>
              <span className="muted" style={{ fontSize: '0.78rem' }}>
                {c.member_count} member{c.member_count === 1 ? '' : 's'} ·{' '}
                {c.is_owner ? 'owner' : c.role}
              </span>
              <CircuitNickname
                groupId={c.id}
                initial={c.nickname ?? ''}
                onSaved={(v) =>
                  setRows(
                    (prev) =>
                      prev?.map((r) => (r.id === c.id ? { ...r, nickname: v || null } : r)) ?? prev,
                  )
                }
              />
            </div>
          ))}
        </div>
      )}
      <a href="#circuit" className="btn" style={{ justifySelf: 'start', fontSize: '0.85rem' }}>
        Manage in The Circuit →
      </a>
    </article>
  )
}

/**
 * Songs, drawings and looks — out of this browser and back into another.
 *
 * ⚠️ BECAUSE THESE THREE LIVE NOWHERE ELSE. The song library, the paint gallery and the saved
 * looks are localStorage, which is documented in each of them as a deliberate first step — and
 * the bill came due twice in a week: songs made weeks earlier gone with no browser change and
 * nothing cleared, which is a browser evicting site data and is entirely ordinary; and a song
 * made in one browser impossible to edit from another, because the library is not there.
 *
 * ⚠️ IT IS NOT THE FIX. A library on the server is, and that is a migration against a live
 * database. This is what makes the fix something to get right rather than something to rush: work
 * you can carry to another machine and put back after a wipe is not one browser setting from gone.
 */
/**
 * YOUR PICTURES — how much room they take, and the way into the room that holds them.
 *
 * ⚠️ IT EXISTS BECAUSE `#pictures` HAS NO NAV ENTRY. `places.ts` says `nav: () => false` for it
 * deliberately — it is a room you arrive at from wherever you were attaching a photograph, not a
 * place to go and browse. But that makes the two ceilings invisible: `picture_claim` refuses at
 * 500 pictures or 50 MB with a readable sentence, and until that sentence arrives there is
 * nowhere on the site that says how close you are. This is that, beside the card that already
 * explains photographs are not in the backup file.
 *
 * ⚠️ AND IT IS THE SERVER'S FIGURE, which is the correction `pics-used` in the room itself had
 * to make: `pictures_used()` counts EVERY row — half-finished claims from failed uploads
 * included, and their thumbnails — while a count of what is on screen holds only ready pictures
 * and only their full-size bytes. Measured in the room once: 942 KB on screen against 5,724,752
 * spoken for. A figure shown against a limit has to be the figure the limit uses.
 */
function PicturesCard() {
  /**
   * ⚠️ THREE STATES, NOT TWO, AND THE MIDDLE ONE IS WHY. 'asking' and 'failed' look the
   * same if both are `null` -- so a dead network would leave this card on "Counting..." for ever,
   * which reads as a slow page rather than as a question that was asked and not answered. The
   * same shape, for the same reason, as `useMyCeiling`'s.
   */
  const [used, setUsed] = useState<Used | null | 'failed'>(null)
  useEffect(() => {
    let live = true
    void picturesUsed().then((u) => {
      if (live) setUsed(u ?? 'failed')
    })
    return () => {
      live = false
    }
  }, [])

  const have = used && used !== 'failed' ? used : null
  const pct = have ? Math.max(have.count / PICTURES_EACH, have.bytes / PICTURE_BYTES_ALL) : 0
  const half = have ? have.count - have.ready : 0

  return (
    <article className="card" style={{ display: 'grid', gap: 10 }}>
      <h3 style={{ margin: 0 }}>Your pictures</h3>
      {used === 'failed' ? (
        <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }} role="status">
          {/* ⚠️ not "0 of 500", which on a dead network reads as an empty account */}
          Couldn’t count them just now — reload the page to try again.
        </p>
      ) : used === null ? (
        <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }} aria-busy>
          Counting…
        </p>
      ) : (
        <>
          <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
            {used.count} of {PICTURES_EACH} · {sayBytes(used.bytes)} of{' '}
            {sayBytes(PICTURE_BYTES_ALL)}
          </p>
          {/* ⚠️ THE BAR SHOWS WHICHEVER CEILING IS NEARER, because either one refuses on its own.
              Five hundred tiny pictures and ten enormous ones are both full, and a bar built on
              bytes alone would sit at 4% while the next upload is turned away. */}
          <div
            className="pics-bar"
            role="img"
            aria-label={`${Math.round(pct * 100)}% of the room you have for pictures`}
          >
            <span style={{ width: `${Math.min(100, Math.round(pct * 100))}%` }} />
          </div>
          {half > 0 && (
            <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
              {half} half-finished {half === 1 ? 'upload is' : 'uploads are'} still holding room,
              and clear within the hour.
            </p>
          )}
        </>
      )}
      <p style={{ margin: 0 }}>
        <a className="btn" href="#pictures">
          Browse &amp; manage →
        </a>
      </p>
    </article>
  )
}

function BackupCard() {
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  /* what the account would not take, as the sync was told — see library/notKept.ts. ⚠️ Only what
     is still HERE: "in this browser, not on your account" about a deleted picture is false twice.
     Paint asks its gallery; this page covers every kind, so it asks every store (localSlots). */
  const off = useSyncExternalStore(subscribeNotKept, notKept, notKept)
  const here = localSlots()
  const offLines = notKeptLines(off.filter((i) => here.has(slotKey(i.kind, i.name))))
  const mine = makeBackup()
  /* ⚠️ one function answers both — see backupSays: a list of kinds typed into the JSX cannot be
     kept level with a list of kinds summed here, and for minions and park records it was not */
  const counts = myBackupCounts()
  const total = backupTotal(counts)

  const download = () => {
    const blob = new Blob([JSON.stringify(mine)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = backupName()
    a.click()
    /* the object URL holds the whole backup in memory until it is let go of */
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const load = async (f: File) => {
    setBusy(true)
    try {
      const raw: unknown = JSON.parse(await f.text())
      const has = countBackup(raw)
      if (!has) {
        showToast('That is not a backup file')
        return
      }
      const got = restoreBackup(raw)
      const added = got.songs + got.art + got.looks + got.minions + got.maps
      /* ⚠️ counted separately, because a record is merged rather than added — restoring onto a
         machine that has played since keeps whichever time was quicker, so "added 3" would be
         the wrong word for it and a silent merge would be the wrong amount of nothing. */
      const kept = got.wins ? ` Park records: ${got.wins} brought over.` : ''
      showToast(
        added
          ? `Added ${added} — ${got.songs} songs, ${got.art} drawings, ${got.looks} looks, ${got.minions} minions, ${got.maps} park maps.${kept}`
          : kept
            ? `Nothing new to add.${kept}`
            : 'Everything in that file was already here',
      )
    } catch {
      showToast('That file could not be read')
    } finally {
      setBusy(false)
      if (file.current) file.current.value = ''
    }
  }

  return (
    <article className="card" style={{ display: 'grid', gap: 10 }}>
      <h3 style={{ margin: 0 }}>Your songs, drawings, looks and minions</h3>
      <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
        {/* ⚠️ This said "kept in this browser only — not on your account", which stopped being
            true the moment the library started syncing. A settings page that describes the old
            behaviour is worse than one that says nothing: somebody reads it and backs up out of a
            fear that no longer applies, or worse, believes a copy exists where it does not. */}
        These follow your account now — sign in anywhere and they come with you. A file is the copy
        that survives losing the account.
      </p>
      {/* ⚠️ THE EXCEPTIONS TO THE SENTENCE ABOVE, by name. "These follow your account" is untrue
          of anything the account would not take, and this card is the one place that covers
          every kind — and has, two lines down, the button that makes a copy of exactly these. */}
      {offLines.map((line) => (
        <p key={line} className="muted backup-off" role="status">
          {line}
        </p>
      ))}
      {/**
       * ⚠️ WHAT THIS FILE DOES NOT HOLD, said here rather than nowhere. "The copy that survives
       * losing the account" was true of everything on the account when it was written. Chronicle
       * then arrived with its own record — sessions, goals, routines, plans — and its own ⬇ Save
       * a copy, which this file knows nothing about. A promise that has quietly narrowed is worse
       * than no promise: somebody takes one file and believes they have everything.
       */}
      {/* ⚠️ this said "it has its own copy, in the Chronicle room" — true until the chronicle's
          copy moved here, directly below. A pointer to somewhere a thing no longer is, is worse
          than no pointer: it sends somebody looking and they come back believing there is none. */}
      <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
        Your chronicle is not in this file — it has its own, below.
      </p>
      {/**
       * ⚠️ THE THIRD TIME THIS CARD'S PROMISE HAS NARROWED, and the first time it narrows to
       * nothing. "A file is the copy that survives losing the account" was true of everything on
       * the account when it was written; chronicle arrived with its own copy, which the line above
       * sends people to. Photographs arrived with NO copy — makeBackup() holds songs, art, looks,
       * minions and wins, and nothing else, so there is nowhere to point. Saying so is the only
       * honest option: somebody takes one file and believes they have everything, and the comments
       * all over this card exist because that keeps nearly happening.
       *
       * (`art` here is the drawings store, which is a different thing from a photograph — easy to
       * read this card and assume one covers the other.)
       */}
      {/* ⚠️ AND IT POINTS AT THE CARD BELOW NOW, matching the chronicle line above it. The
          sentence itself is unchanged and must stay: photographs have no file of their own, and
          the warning is the whole reason this card has three paragraphs. What changed is that
          "see what you have kept" used to send somebody to a room that has no nav entry, where
          the chronicle line sends them two inches down the page. Same wording, nearer answer. */}
      <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
        Your photographs are not in it either, and have no file of their own yet — see{' '}
        <strong>Your pictures</strong>, below.
      </p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn" type="button" onClick={download} disabled={!total}>
          ⬇ Save a copy
        </button>
        <button
          className="btn btn-ghost"
          type="button"
          onClick={() => file.current?.click()}
          disabled={busy}
        >
          {busy ? 'Adding…' : '⬆ Put one back'}
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void load(f)
          }}
        />
        <span className="muted" style={{ fontSize: '0.78rem' }}>
          {/* ⚠️ "Nothing kept in this browser yet" contradicted the paragraph four lines above
              it, which was corrected once already for saying the same thing — these follow the
              account now. Where they are kept is not what this line is about. */}
          {total ? backupSays(counts) : 'Nothing to copy yet'}
        </span>
      </div>
      {/* ⚠️ Adds, never replaces — see restoreBackup. Said out loud because the thing people
          fear about pressing "put one back" is losing what is already there. */}
      <p className="muted" style={{ margin: 0, fontSize: '0.75rem' }}>
        Putting one back adds what is missing and leaves everything you already have alone.
      </p>
    </article>
  )
}

/**
 * Publishing your page — the switch that decides whether a link to it works for strangers.
 *
 * ⚠️ IT IS THE OWNER'S OWN SWITCH, and that is the only reason this component exists rather
 * than one person running an update statement per friend. set_my_public_page takes no username;
 * there is no version of it that can be aimed at somebody else's page. Publishing somebody's
 * page for them, however well meant, is their decision made by the wrong person.
 *
 * ⚠️ IT SAYS WHAT CHANGES, in the words of the thing that changes. Not "make profile public"
 * — what actually happens is that the blocks you already marked "Anyone" stop meaning "any
 * member" and start meaning anyone at all, which is a sentence somebody can act on.
 *
 * ⚠️ AND IT IS ONLY OFFERED TO AN ACCOUNT THAT MAY USE IT. `get_public_profile` opens a page only
 * while `may_publish_a_page` admits its owner — the admin alone, today — and the switch never
 * asked, so every member could flip it, read "Your page is live" and "● Live to anyone with the
 * link", and hand out a link that showed a stranger "This page is not published". So it asks
 * `may_i_publish_a_page` beside the flag (loadPublishing). A member it does not admit is told so
 * in one line; one who already flipped it keeps the way back, because a flag left on is a page
 * that opens by itself the day publishing does. A failed read says so and offers neither, since
 * "may publish" is the one answer a read that did not arrive must never give.
 */
export function PublishCard({ username }: { username: string | null }) {
  /* ⚠️ The workbench has no session, so both reads would fail there; it is left unasked, and the
     card is only its heading and the link to your page. */
  const page = useRead(() => (previewMember ? null : loadPublishing(getSupabaseClient())), [])
  /** what the switch last answered — newer than the read, so it wins */
  const [flipped, setFlipped] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)

  const flip = async (next: boolean) => {
    setBusy(true)
    const { data, error } = await getSupabaseClient().rpc('set_my_public_page', { p_on: next })
    setBusy(false)
    if (error) {
      showToast('Could not change that — ' + error.message)
      return
    }
    setFlipped(data === true)
    /* the profile's own readers of this switch are open beside this card on the canvas */
    publishingChanged()
    showToast(data === true ? 'Your page is live' : 'Your page is members-only')
  }

  /**
   * ⚠️ THE DOOR TO THE PAGE THIS CARD IS ABOUT. The card told you to open your own page and
   * nothing on Account linked there — PublishCard only ever read WHETHER it is published, so it
   * did not know whose it was. The handle is the page's, which follows a rename made on it (see
   * AccountSettings).
   *
   * ⚠️ FOLLOWED THROUGH followHere, NOT LEFT TO THE BROWSER. On the canvas Account and your page
   * are windows side by side and the bar still names the page from the last press, so a plain
   * link to it is no navigation at all: a closed page window stayed closed and an open one off the
   * screen stayed off it. followHere tells App on every press, as a nav tab does.
   *
   * ⚠️ AND IT DOES NOT WAIT FOR THAT READ. Your page exists whether or not this card has heard
   * back about publishing it, or about whether you may, so the link stands on its own while
   * those reads are out, when they failed, and when the switch is not yours to use.
   *
   * ⚠️ WHICH IS WHY IT SITS DIRECTLY UNDER THE HEADING, IN EVERY STATE. It was last, after the
   * switch, so when a slow read answered "members only" the sentence and the switch row went in
   * between the heading and the link — the link moved down and Publish my page arrived where it
   * had been. On a wide screen that sentence is one line, and by the stylesheet's sizes the button
   * covered the lower part of the old link: a press meant for View my page could publish the page.
   * The loading card is now the start of every answered one, so a read answering adds only below
   * the link (AccountSettings.reads.test.tsx asks exactly that).
   */
  const mine = username ? '#profile?u=' + encodeURIComponent(username) : null
  const view = mine ? (
    <a
      className="btn btn-ghost"
      href={mine}
      onClick={(e) => followHere(mine, e)}
      style={{ justifySelf: 'start' }}
    >
      View my page
    </a>
  ) : null

  if (page.state === 'failed')
    return (
      <article className="card" style={{ display: 'grid', gap: 10 }}>
        <h3 style={{ margin: 0 }}>Your page</h3>
        {view}
        <CouldNotLoad
          what="who your page is open to"
          onRetry={page.retry}
          retrying={page.retrying}
        />
      </article>
    )
  if (page.state !== 'ok')
    return (
      view && (
        <article className="card" style={{ display: 'grid', gap: 10 }}>
          <h3 style={{ margin: 0 }}>Your page</h3>
          {view}
        </article>
      )
    )
  const on = flipped ?? page.data.on
  const { may } = page.data

  if (!may)
    return (
      <article className="card" style={{ display: 'grid', gap: 10 }}>
        <h3 style={{ margin: 0 }}>Your page</h3>
        {view}
        <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
          Pages can’t be opened to people without an account yet.
        </p>
        {on && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="btn" type="button" disabled={busy} onClick={() => void flip(false)}>
              {busy ? '…' : 'Make it members-only'}
            </button>
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              Yours is set to open once they can.
            </span>
          </div>
        )}
      </article>
    )

  return (
    <article className="card" style={{ display: 'grid', gap: 10 }}>
      <h3 style={{ margin: 0 }}>Your page</h3>
      {view}
      <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
        {/* ⚠️ "what you set to Anyone", not "the blocks": your activity reaches a stranger too
            when it is set to Anyone (get_public_activity), which this used to say it never did.
            ⚠️ AND NOT "ONLY" (found in review): get_public_profile also hands a stranger your
            first name, the date you joined (member_since, under the page's heading), your Snake
            best and how many films you have rated, with no setting consulted — so the sentence
            names them rather than understating who sees what. The join date was missed the first
            time (found in the second review). */}
        {on
          ? 'Anyone with the link can open your page. They see your name, when you joined, your Snake best and how many films you’ve rated, plus what you set to “Anyone”; the guestbook stays between members.'
          : 'Members only. Turn this on and “Anyone” starts meaning anyone at all.'}
      </p>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn" type="button" disabled={busy} onClick={() => void flip(!on)}>
          {busy ? '…' : on ? 'Make it members-only' : 'Publish my page'}
        </button>
        <span className="muted" style={{ fontSize: '0.78rem' }}>
          {on ? '● Live to anyone with the link' : 'Members only'}
        </span>
      </div>
      {on && (
        <p className="muted" style={{ margin: 0, fontSize: '0.75rem' }}>
          Worth a look before you share it: open your own page signed out, or in a private window.
        </p>
      )}
    </article>
  )
}

// ── Account & security: login email + password ─────────────────────────────
export function AccountSettings({
  canFinance = false,
  username,
  onRenamed,
}: {
  canFinance?: boolean
  /**
   * your handle, for the link to your own page — the one the menu's My profile uses. REQUIRED, so
   * a call site that forgets it fails the typecheck instead of silently drawing no link.
   */
  username: string | null
  /** the handle row on this page saved this handle, as the server confirmed it — the app's copy is
      out of date, and takes this one as it comes (see useMe) */
  onRenamed: (name: string) => void
}) {
  const financeEnabled = hasFinanceSupabaseEnv()

  /**
   * ⚠️ A RENAME MADE HERE, WHICH THE `username` PROP DOES NOT KNOW ABOUT YET. The app read your
   * handle at sign-in and never again, and the handle row is three cards above the link to your
   * page — so renaming and then pressing View my page went to the handle you had just given up, and
   * your own page said "No member named …". The link takes the new one at once, without waiting on
   * a read that can fail — and so does the app: `onRenamed` hands it the confirmed handle, so the
   * menu's My profile and the next visit to this page agree even when its read after that fails.
   */
  const [renamed, setRenamed] = useState<string | null>(null)
  const handle = renamed ?? username

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /**
   * What the password form last answered, drawn INSIDE that form.
   *
   * ⚠️ IT WAS THE PAGE'S SHARED NOTICE, WHICH IS DRAWN ONCE, UNDER THE SIGN-IN EMAIL FORM. That is
   * beside the password form in the ordinary layout and ten cards below it on a reset arrival,
   * where the form is moved to the top: "Passwords do not match." landed off screen with the
   * button back to Update password and nothing changed near it — in the one flow where giving up
   * leaves the forgotten password in force. Its own state, so the email form's answer is not
   * dragged to the top with it; and a live region, so it is heard as well.
   */
  const [pwSaid, setPwSaid] = useState<{ ok: boolean; text: string; n: number } | null>(null)
  /** one number per answer, so the same refusal twice is two alerts and not one unchanged line */
  const pwTries = useRef(0)

  const [currentEmail, setCurrentEmail] = useState<string>('')
  const [newEmail, setNewEmail] = useState<string>('')
  const [newPassword, setNewPassword] = useState<string>('')
  const [confirmPassword, setConfirmPassword] = useState<string>('')

  const emailChanged = useMemo(
    () => newEmail.trim().length > 0 && newEmail.trim() !== currentEmail,
    [newEmail, currentEmail],
  )
  const canSubmitPassword = useMemo(
    () => Boolean(newPassword || confirmPassword),
    [newPassword, confirmPassword],
  )

  /**
   * Arrived from a reset link, rather than having come here to change a setting.
   *
   * ⚠️ THE FORM WAS THE FIFTH CARD DOWN. The link signs you in and lands you on this page,
   * which is correct and is also exactly where somebody stops: signed in, apparently finished,
   * with the thing they actually came to do below the fold behind the profile, the nicknames,
   * the circuits and the login email. They forget, and the old password — the one they could
   * not remember — is still the password. So on this one arrival the form comes to the top,
   * says what it is for, and takes the cursor.
   */
  const resetting = cameFromPasswordReset()
  const pwForm = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!resetting || loading) return
    const el = pwForm.current
    if (!el) return
    el.scrollIntoView({ block: 'start', behavior: 'smooth' })
    el.querySelector('input')?.focus()
  }, [resetting, loading])

  useEffect(() => {
    if (!financeEnabled) {
      setLoading(false)
      return
    }
    let alive = true
    async function load() {
      setLoading(true)
      setError(null)
      try {
        // local session read — the old network requireUser() could lag or transiently
        // fail during a token refresh, flashing "Sign in required" at a signed-in user
        // DEV harness: render the signed-in account UI with a stand-in identity so these
        // cards can be inspected without a session (see previewMember). No real auth touched.
        if (previewMember) {
          setCurrentEmail(PREVIEW_ME.email)
          setNewEmail(PREVIEW_ME.email)
          setLoading(false)
          return
        }
        const user = await getSessionUser()
        if (!alive) return
        if (!user) {
          // a persisted token means a refresh is still in flight — stay on the loading
          // card and let the auth listener below resolve it, instead of flashing the
          // sign-in-required message at a signed-in user
          if (!peekPersistedUserId()) {
            setError('Not signed in')
            setLoading(false)
          }
          return
        }
        setCurrentEmail(user.email ?? '')
        setNewEmail(user.email ?? '')
        setLoading(false)
      } catch (err) {
        if (alive) {
          setError(normalizeError(err))
          setLoading(false)
        }
      }
    }
    void load()
    const { data } = onAuthStateChange((event, session) => {
      if (!alive) return
      if (session?.user) {
        setError(null)
        setLoading(false)
        setCurrentEmail(session.user.email ?? '')
        setNewEmail((cur) => cur || (session.user.email ?? ''))
      } else if (event === 'SIGNED_OUT') {
        setCurrentEmail('')
        setError('Not signed in')
        setLoading(false)
      }
    })
    return () => {
      alive = false
      data.subscription.unsubscribe()
    }
  }, [financeEnabled])

  async function handleSaveEmail(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setPwSaid(null)
    const email = newEmail.trim()
    if (!email.includes('@')) {
      setError('Please enter a valid email address.')
      return
    }
    setSaving(true)
    try {
      await updateUserEmail(email)
      setNotice('Email update requested. If confirmation is required, check your inbox.')
    } catch (err) {
      setError(normalizeError(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setPwSaid(null)
    const say = (ok: boolean, text: string) => setPwSaid({ ok, text, n: ++pwTries.current })
    const refuse = (text: string) => say(false, text)
    if (!newPassword || !confirmPassword) return refuse('Enter your new password twice.')
    if (newPassword.length < 8) return refuse('Password must be at least 8 characters.')
    if (newPassword !== confirmPassword) return refuse('Passwords do not match.')
    setSaving(true)
    try {
      await updateUserPassword(newPassword)
      setNewPassword('')
      setConfirmPassword('')
      say(true, 'Password updated.')
    } catch (err) {
      refuse(normalizeError(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleSignOut() {
    setError(null)
    setNotice(null)
    setPwSaid(null)
    setSaving(true)
    try {
      await signOut()
    } catch (err) {
      setError(normalizeError(err))
    } finally {
      setSaving(false)
    }
  }

  /* one definition, rendered at the top on a reset arrival and in its usual place otherwise */
  const passwordCard = (
    <form
      ref={pwForm}
      className="card"
      onSubmit={handleSavePassword}
      style={{ display: 'grid', gap: 10 }}
    >
      <h3 style={{ margin: 0 }}>{resetting ? 'Set a new password' : 'Password'}</h3>
      {resetting && (
        <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
          You&apos;re signed in from the link in your email. Pick a new password now — the old one
          still works until you do.
        </p>
      )}
      <Field
        label="New password"
        value={newPassword}
        onChange={setNewPassword}
        type="password"
        autoComplete="new-password"
        placeholder="••••••••"
        disabled={saving}
      />
      <Field
        label="Confirm new password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        type="password"
        autoComplete="new-password"
        placeholder="••••••••"
        disabled={saving}
      />
      {/* ⚠️ TWO ELEMENTS, AND THEY ARRIVE DIFFERENTLY ON PURPOSE. An alert is read out when it
          is added to the page, so the refusal is drawn only when there is one — and keyed on the
          try, because the checks above answer in the same event that cleared the last answer:
          the same mismatch twice was the same node with the same words, and the second press
          said nothing. A status is the other way round: a polite region that arrives already
          holding its words is often missed entirely (Toast.tsx keeps its region mounted for
          this), so this line is on the page from the start and only its words change. Empty, it
          takes no room: see .said-line in index.css. */}
      <p className="muted said-line" role="status" style={{ margin: 0 }}>
        {pwSaid?.ok === true ? pwSaid.text : null}
      </p>
      {pwSaid?.ok === false && (
        <p
          key={pwSaid.n}
          className="muted"
          role="alert"
          style={{ margin: 0, color: 'var(--accent-2)' }}
        >
          {pwSaid.text}
        </p>
      )}
      <button className="btn" type="submit" disabled={saving || !canSubmitPassword}>
        {saving ? 'Saving…' : 'Update password'}
      </button>
    </form>
  )

  if (!financeEnabled) {
    return (
      <section className="grid" style={{ gap: '1rem' }}>
        <header className="card" style={{ display: 'grid', gap: 8 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            Account
          </h2>
          <p className="muted" style={{ margin: 0 }}>
            Accounts aren’t available in this build.
          </p>
        </header>
      </section>
    )
  }

  return (
    <section className="grid" style={{ gap: '1rem' }}>
      <header className="card" style={{ display: 'grid', gap: 8 }}>
        <h2 className="section-title" style={{ margin: 0 }}>
          Account
        </h2>
        <p className="muted" style={{ margin: 0 }}>
          Your profile, sign-in, and circuits — all in one place.
        </p>
      </header>

      {loading ? (
        <article className="card" aria-busy>
          Loading account…
        </article>
      ) : error && !currentEmail ? (
        <article className="card" style={{ display: 'grid', gap: 10 }}>
          <p style={{ margin: 0 }}>
            <strong>Sign in required.</strong>
          </p>
          <p className="muted" style={{ margin: 0 }}>
            Use the Sign in page, then return here.
          </p>
        </article>
      ) : (
        <>
          {resetting && passwordCard}

          <MemberProfileCard
            canFinance={canFinance}
            onRenamed={(name) => {
              setRenamed(name)
              onRenamed(name)
            }}
          />

          <NicknamesCard />
          <CircuitsCard />
          <CirclesCard />
          <PublishCard username={handle} />
          {/* renders nothing until there is a key and a browser that can take alerts — see the
              card's own note */}
          <PhoneAlertsCard />
          <BackupCard />
          {/* ⚠️ DIRECTLY BELOW `BackupCard`, because that card's third paragraph now points at
              it by name. Two inches, not a room with no nav entry — which is what "see what you
              have kept" used to mean. */}
          <PicturesCard />
          {/* the chronicle's own copy, beside the library's — see the note on YourCopy for why
              it is here rather than at the bottom of a room people open to press Start */}
          <YourCopy />

          {/* Account & security */}
          <form className="card" onSubmit={handleSaveEmail} style={{ display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>Sign-in email</h3>
            <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
              The email you log in with (separate from your contact email above).
            </p>
            <Field
              label="Login email"
              value={newEmail}
              onChange={setNewEmail}
              type="email"
              autoComplete="email"
              disabled={saving}
            />
            <button className="btn" type="submit" disabled={saving || !emailChanged}>
              {saving ? 'Saving…' : 'Update login email'}
            </button>
          </form>

          {!resetting && passwordCard}

          {/* the sign-in email form's answer, and a failed sign-out's — the password form
              draws its own (see pwSaid) */}
          {(notice || error) && (
            <article className="card" style={{ display: 'grid', gap: 8 }}>
              {notice && (
                <p className="muted" role="status" style={{ margin: 0 }}>
                  {notice}
                </p>
              )}
              {error && (
                <p className="muted" role="alert" style={{ margin: 0, color: 'var(--accent-2)' }}>
                  {error}
                </p>
              )}
            </article>
          )}

          <article
            className="card"
            style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}
          >
            {/* ⚠️ AN EMAIL ADDRESS IS ONE UNBREAKABLE RUN: neither '.' nor '@' is a place a line
                may break. A long one set this card's least width, and so the width of the page's
                one `1fr` column — at 320px every card on Account ran past the right edge and
                was cut off there, Sign out included. `anywhere` and not `break-word`, for the
                reason on the circuit's name above. */}
            <span style={{ fontSize: '0.9rem', minWidth: 0 }}>
              Signed in as{' '}
              <strong style={{ overflowWrap: 'anywhere' }}>{currentEmail || 'Unknown'}</strong>
            </span>
            <button
              className="btn"
              onClick={() => void handleSignOut()}
              disabled={saving}
              style={{ marginLeft: 'auto' }}
            >
              {saving ? 'Working…' : 'Sign out'}
            </button>
          </article>
        </>
      )}
      {/* ⚠️ This page has called showToast since the Snake-name setting shipped and has never
          had a host for it, so that confirmation has never once been seen. */}
      <Toast />
    </section>
  )
}
