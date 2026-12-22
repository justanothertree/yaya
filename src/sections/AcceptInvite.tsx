import { useEffect, useState } from 'react'
import { getSupabaseClient } from '../finance/client'
import { site } from '../config/site'
import { errText } from '../ui/errText'

/**
 * ⚠️ THE SENDER IS NAMED, not "your host".
 *
 * One person runs this site and personally sent you the link you are standing on; "ask your
 * host" is a company hedging about which department to contact, on a page whose whole job is
 * to feel like being let into somebody's house. `invite.label` is the INVITEE's name — it says
 * "Hey Sam!" at the top — so the old `label ? 'whoever sent it' : 'your host'` was choosing
 * between two vaguenesses on the strength of the wrong person's name.
 *
 * ⚠️ Revisit this if friends are ever able to invite their own friends: at that point the
 * sender genuinely varies, and the honest fix is for get_invite_by_token to return who made
 * it rather than for this copy to guess.
 */

function getTokenFromHash(): string | null {
  const qs = window.location.hash.split('?')[1] ?? ''
  return new URLSearchParams(qs).get('token')
}

type InviteInfo = { label: string | null; is_used: boolean; is_expired: boolean }

export function AcceptInvite() {
  const sb = getSupabaseClient()
  const token = getTokenFromHash()

  const [invite, setInvite] = useState<InviteInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  /** the reserved Snake name was asked for and not given — said on the welcome page */
  const [claimFailed, setClaimFailed] = useState(false)
  const [needsConfirm, setNeedsConfirm] = useState(false)

  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!token) {
      setLoading(false)
      return
    }
    void (async () => {
      try {
        const { data, error: e } = await sb.rpc('get_invite_by_token', { p_token: token })
        if (e) throw e
        const row = Array.isArray(data) ? data[0] : data
        setInvite((row as InviteInfo) ?? null)
      } catch (e: unknown) {
        setError(String((e as { message?: string })?.message ?? e))
      } finally {
        setLoading(false)
      }
    })()
    /* `sb` is a memoised singleton -- `getSupabaseClient` returns the same client every
       render -- so listing it is the dep list telling the truth rather than a re-run. */
  }, [token, sb])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      setError('Username must be 3–20 characters: letters, numbers, or underscores only.')
      return
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }

    /* ⚠️ OPTIONAL, AND BLANK IS NULL. A friend who only wants a handle leaves this empty, and
       every place a name is shown falls back to @username — but only for a missing name: `??`
       does not catch an empty string, and complete_member_signup writes what it is given. So the
       blank is sent as null, never as ''. */
    const shownAs = displayName.trim() || null

    setSubmitting(true)
    try {
      const { data: signUpData, error: signUpErr } = await sb.auth.signUp({
        email,
        password,
        options: shownAs ? { data: { full_name: shownAs } } : undefined,
      })
      if (signUpErr) throw signUpErr

      if (signUpData.session) {
        // Email confirmation disabled — signed in immediately
        const { error: rpcErr } = await sb.rpc('complete_member_signup', {
          p_token: token,
          p_username: username,
          p_display_name: shownAs,
          p_contact_email: email,
        })
        if (rpcErr) throw rpcErr
        // A leaderboard name was reserved for this member before they had an account (see
        // player_registry). Claim it now so their existing Snake scores are theirs from the
        // first sign-in, rather than sitting under a handle nobody owns. Best-effort: a
        // failure here must never block finishing signup.
        //
        // ⚠️ But it is read. A refused call RESOLVES, and so does a dropped connection, so the
        // catch this sat in saw nothing at all; and its note ("nothing reserved, or it's already
        // claimed") described two answers that are not failures: both come back as null with no
        // error. An error here is the claim not happening, and this page is never shown again —
        // so the welcome says where to claim it by hand, and the console says why.
        let claimWhy: string | null = null
        try {
          const { error: claimErr } = await sb.rpc('claim_my_reserved_snake_name')
          if (claimErr) claimWhy = errText(claimErr)
        } catch (e: unknown) {
          claimWhy = errText(e)
        }
        if (claimWhy) {
          console.warn('[invite] your Snake name was not claimed: ' + claimWhy)
          setClaimFailed(true)
        }
        setDone(true)
      } else {
        // Email confirmation is on — user must confirm before profile can be saved
        setNeedsConfirm(true)
      }
    } catch (e: unknown) {
      setError(String((e as { message?: string })?.message ?? e))
    } finally {
      setSubmitting(false)
    }
  }

  if (!token)
    return (
      <div>
        <h2 style={{ marginTop: 0 }}>Invalid invite</h2>
        <p className="muted">
          No invite token in this link. Ask {site.name} to send you a fresh one.
        </p>
      </div>
    )

  if (loading) return <p className="muted">Checking invite…</p>

  if (!invite)
    return (
      <div>
        <h2 style={{ marginTop: 0 }}>Invite not found</h2>
        <p className="muted">
          This invite link is invalid or expired. Ask {site.name} for a new one.
        </p>
      </div>
    )

  // Told here rather than at the end of signup. A lapsed invite used to look perfectly good right
  // up until the final button, which reads as the site being broken rather than the link being old.
  if (invite.is_expired && !invite.is_used)
    return (
      <div>
        <h2 style={{ marginTop: 0 }}>This invite has expired</h2>
        <p className="muted">
          Invites don’t last forever. Ask {site.name} to reopen it — the same link will start
          working again.
        </p>
      </div>
    )

  if (invite.is_used)
    return (
      <div>
        <h2 style={{ marginTop: 0 }}>Already claimed</h2>
        <p className="muted">
          This invite has already been used.{' '}
          <a
            href="#signin"
            onClick={() => {
              window.location.hash = 'signin'
            }}
          >
            Sign in
          </a>{' '}
          or ask {site.name} for a new link.
        </p>
      </div>
    )

  if (needsConfirm)
    return (
      <div style={{ maxWidth: 460 }}>
        <h2 style={{ marginTop: 0 }}>Check your email</h2>
        <p>
          We sent a confirmation link to <strong>{email}</strong>. Click it to verify your address,
          then come back here to sign in.
        </p>
        <p className="muted" style={{ fontSize: '0.85rem' }}>
          After confirming, your username and profile will be saved on first sign-in.
        </p>
        <a
          href="#signin"
          onClick={() => {
            window.location.hash = 'signin'
          }}
          className="btn"
        >
          Go to sign in
        </a>
      </div>
    )

  if (done)
    return (
      <div style={{ maxWidth: 460 }}>
        <h2 style={{ marginTop: 0 }}>
          {invite.label ? `Welcome, ${invite.label}!` : "You're in!"}
        </h2>
        <p>
          Your account is set up and you&apos;re signed in — and you and {site.name} are already
          connected, so there is nobody to add before anything works.
        </p>
        {/* "If", because a failed claim cannot say whether there was a name waiting: most people
            never played Snake before joining, and the sentence must read right to them too */}
        {claimFailed && (
          <p className="muted">
            If you played Snake before you had an account, those scores didn’t link to you. You can
            claim them in Account.
          </p>
        )}
        {/* ⚠️ NOT "Go to The Circuit", which is where this used to send everybody. The Circuit
            is a fitness board, and a brand-new member's is empty — the first thing the site
            showed someone it had just let in was a blank grid of somebody else's hobby. Home is
            what this place actually is, and People is the one screen that is immediately full
            for them, now that using the invite makes the friendship. */}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <a
            href="#home"
            onClick={() => {
              window.location.hash = 'home'
            }}
            className="btn"
            style={{
              background: 'var(--accent,#7c6af7)',
              color: 'var(--btn-text)',
              borderColor: 'transparent',
            }}
          >
            Take a look around
          </a>
          <a
            href="#chat"
            onClick={() => {
              window.location.hash = 'chat'
            }}
            className="btn"
          >
            See who&apos;s here
          </a>
        </div>
      </div>
    )

  return (
    <div style={{ maxWidth: 460 }}>
      <h2 style={{ marginTop: 0 }}>
        {invite.label ? `Hey ${invite.label}!` : 'Create your account'}
      </h2>
      <p className="muted" style={{ marginBottom: '1.25rem', fontSize: '0.88rem' }}>
        You've been invited to join. Pick a username and fill in your info — takes 30 seconds.
      </p>

      {error && (
        <p style={{ color: '#f46b6b', marginBottom: '0.75rem', fontSize: '0.9rem' }}>{error}</p>
      )}

      <form onSubmit={(e) => void submit(e)} style={{ display: 'grid', gap: '0.8rem' }}>
        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            Username{' '}
            <span style={{ opacity: 0.5 }}>
              (public · 3–20 chars · letters, numbers, underscores)
            </span>
          </span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            placeholder="pick a username"
            autoComplete="username"
          />
        </label>

        {/* the help sits outside the label, so the field's name stays "Display name (optional)"
            and the sentence is read as its description */}
        <div style={{ display: 'grid', gap: 4 }}>
          <label style={{ display: 'grid', gap: 4 }}>
            <span className="muted" style={{ fontSize: '0.82rem' }}>
              Display name <span style={{ opacity: 0.5 }}>(optional)</span>
            </span>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. your first name"
              autoComplete="nickname"
              aria-describedby="invite-display-help"
            />
          </label>
          <span id="invite-display-help" className="muted" style={{ fontSize: '0.76rem' }}>
            Shown on your profile and in chat. Leave it blank to go by your username.
          </span>
        </div>

        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            Email <span style={{ opacity: 0.5 }}>(for account recovery — not shared publicly)</span>
          </span>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
          />
        </label>

        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            Password
          </span>
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            type="password"
            autoComplete="new-password"
            placeholder="at least 8 characters"
          />
        </label>

        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: '0.82rem' }}>
            Confirm password
          </span>
          <input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            type="password"
            autoComplete="new-password"
            placeholder="repeat password"
          />
        </label>

        <button
          className="btn"
          type="submit"
          disabled={submitting || !username || !email || !password || !confirm}
          style={{
            background: 'var(--accent,#7c6af7)',
            color: 'var(--btn-text)',
            borderColor: 'transparent',
            marginTop: '0.25rem',
          }}
        >
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </div>
  )
}
