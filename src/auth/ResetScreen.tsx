import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { site } from '../config/site'
import { sendPasswordReset } from '../finance/auth'
import { passwordProblem } from './newPassword'
import type { Person, Phase } from './ResetGate'
import { ResetSent } from './ResetSent'

const TITLES: Record<Exclude<Phase, 'site'>, string> = {
  checking: 'Opening your link…',
  unanswered: 'Your link could not be checked',
  choose: 'Choose a new password',
  /* not "your new password": one sent twice may have been the old one all along */
  saved: 'Your password is saved',
  spent: 'This link has run out',
}

type Props = {
  phase: Exclude<Phase, 'site'>
  /** who this browser is signed in as, if anybody: on `choose`, whose password this is */
  who: Person | null
  /** the site is open underneath, and leaving here goes back to it as it was */
  open: boolean
  /** the link is being signed in with, and there is no going on without it any more */
  taken: boolean
  /** what to say about a password that was not saved, or null when that is settled */
  onSave: (password: string) => Promise<string | null>
  onRetry: () => void
  onSignOut: () => Promise<void>
  onLeave: (to: '' | '#signin') => void
}

/** The page a password-reset link opens. What each screen means is in ResetGate.tsx. */
export function ResetScreen({
  phase,
  who,
  open,
  taken,
  onSave,
  onRetry,
  onSignOut,
  onLeave,
}: Props) {
  const title = TITLES[phase]
  const email = who?.email ?? null
  const out = <WayOut in={!!who || open} onLeave={onLeave} />
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const was = document.title
    document.title = `${title} — ${site.name}`
    return () => {
      document.title = was
    }
  }, [title])
  /* ⚠️ THE HEADING, SO A SCREEN READER SAYS WHAT CHANGED. The button just pressed has gone from the
     page. The password form takes the cursor itself. */
  useEffect(() => {
    if (phase !== 'choose') heading.current?.focus()
  }, [phase])

  return (
    <main className="reset-body">
      <p className="muted reset-site">{site.domain}</p>
      <section className="card">
        {/* a new one for each screen, or moving to it moves nowhere and nothing is read out */}
        <h1 key={phase} className="section-title" id="reset-title" ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {phase === 'checking' && <IfSlow>{!taken && out}</IfSlow>}
        {phase === 'unanswered' && (
          <>
            <p>That may be your connection. Keep this page open and try again.</p>
            <button className="btn" type="button" onClick={onRetry}>
              Try again
            </button>
            {out}
          </>
        )}
        {/* a new form for each person, or what one of them had typed is saved for the other */}
        {phase === 'choose' && (
          <Choose
            key={`${who?.uid} ${who?.sid}`}
            email={email}
            onSave={onSave}
            onSignOut={onSignOut}
          />
        )}
        {phase === 'saved' && (
          <>
            <p>
              {who ? (
                <>
                  You&apos;re signed in{email && <Named email={email} />}. Use it the next time you
                  sign in.
                </>
              ) : (
                'Use it to sign in.'
              )}
            </p>
            {out}
          </>
        )}
        {phase === 'spent' && (
          <>
            <Spent email={email} />
            {out}
          </>
        )}
      </section>
    </main>
  )
}

/** To the site for anybody who has it, and to Sign in for anybody who has not. */
const WayOut = ({ in: there, onLeave }: { in: boolean; onLeave: Props['onLeave'] }) => (
  <button className="btn btn-ghost" type="button" onClick={() => onLeave(there ? '' : '#signin')}>
    {there ? 'Go to the site' : 'Sign in'}
  </button>
)

/** Nothing for five seconds, which is longer than an answer takes, and then a way on. */
function IfSlow({ children }: { children: ReactNode }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 5000)
    return () => clearTimeout(t)
  }, [])
  return (
    <>
      <p role="status">
        {slow &&
          `This is taking longer than it should.${children ? ' Keep waiting, or go on.' : ''}`}
      </p>
      {slow && children}
    </>
  )
}

const Named = ({ email }: { email: string }) => (
  <>
    {' as '}
    <strong className="reset-email">{email}</strong>
  </>
)

/** ⚠️ Drawn only when there is something to say, and new each time, so the same refusal twice is
    heard twice. */
const Refused = ({ said }: { said: { text: string; n: number } | null }) =>
  said && (
    <p key={said.n} role="alert" className="reset-refused">
      {said.text}
    </p>
  )

function useSaid() {
  const [said, setSaid] = useState<{ text: string; n: number } | null>(null)
  const tries = useRef(0)
  return [
    said,
    (text: string | null) => setSaid(text ? { text, n: ++tries.current } : null),
  ] as const
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="reset-field">
      <span className="muted">{label}</span>
      {children}
    </label>
  )
}

type Email = { email: string | null }

function Choose({ email, onSave, onSignOut }: Email & Pick<Props, 'onSave' | 'onSignOut'>) {
  const [first, setFirst] = useState('')
  const [second, setSecond] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, say] = useSaid()
  const field = useRef<HTMLInputElement>(null)
  const leaver = useRef<HTMLButtonElement>(null)
  useEffect(() => field.current?.focus(), [])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    const wrong = passwordProblem(first, second)
    say(wrong)
    if (wrong) return
    setBusy(true)
    const refused = await onSave(first)
    /* the fields were switched off, which drops the keyboard out of the form */
    flushSync(() => {
      say(refused)
      setBusy(false)
    })
    if (refused) field.current?.focus()
  }
  const out = async () => {
    setBusy(true)
    say(null)
    try {
      await onSignOut()
      setBusy(false)
    } catch {
      flushSync(() => {
        say('No answer, so you are still signed in. Try again.')
        setBusy(false)
      })
      leaver.current?.focus()
    }
  }

  return (
    <form onSubmit={(e) => void save(e)}>
      <p id="reset-whose">
        {email && (
          <>
            For <strong className="reset-email">{email}</strong>.{' '}
          </>
        )}
        Your old password works until a new one is saved.
      </p>
      {/* for a password manager, which files the new password under this */}
      <input
        type="email"
        name="username"
        autoComplete="username"
        value={email ?? ''}
        readOnly
        hidden
      />
      <Field label="New password, at least 8 characters">
        <input
          ref={field}
          type="password"
          name="new-password"
          autoComplete="new-password"
          aria-describedby="reset-whose"
          value={first}
          onChange={(e) => setFirst(e.target.value)}
          disabled={busy}
        />
      </Field>
      <Field label="The same again">
        <input
          type="password"
          name="confirm-password"
          autoComplete="new-password"
          value={second}
          onChange={(e) => setSecond(e.target.value)}
          disabled={busy}
        />
      </Field>
      <Refused said={said} />
      <button className="btn" type="submit" disabled={busy}>
        {busy ? 'One moment…' : 'Save password'}
      </button>
      <button
        ref={leaver}
        className="btn btn-ghost"
        type="button"
        onClick={() => void out()}
        disabled={busy}
      >
        Not now, sign out
      </button>
    </form>
  )
}

function Spent({ email }: Email) {
  const [to, setTo] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, say] = useSaid()
  const field = useRef<HTMLInputElement>(null)
  const line = useRef<HTMLDivElement>(null)

  /* ⚠️ The field and the button are switched off while it waits, or gone once it is sent, and that
     drops the keyboard to the top of the page. */
  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!to.trim()) return say('Enter your email address first.')
    setBusy(true)
    say(null)
    try {
      await sendPasswordReset(to.trim())
      flushSync(() => {
        setSent(true)
        setBusy(false)
      })
      line.current?.focus()
    } catch (err) {
      flushSync(() => {
        say((err as { message?: string } | null)?.message || 'That did not work. Try again.')
        setBusy(false)
      })
      field.current?.focus()
    }
  }

  return (
    <>
      <p>
        A reset link works once, and only for a short while. If you asked for more than one, only
        the newest works.
      </p>
      <div role="status" ref={line} tabIndex={-1}>
        {sent && <ResetSent />}
      </div>
      {!sent && (
        <form onSubmit={(e) => void send(e)} noValidate>
          <Field label="Email">
            <input
              ref={field}
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              disabled={busy}
            />
          </Field>
          <Refused said={said} />
          <button className="btn" type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Send a new link'}
          </button>
        </form>
      )}
      {email && (
        <p className="muted">
          You&apos;re still signed in
          <Named email={email} />.
        </p>
      )}
    </>
  )
}
