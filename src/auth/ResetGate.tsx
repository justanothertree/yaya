import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ErrorBoundary } from '../ErrorBoundary'
import {
  onAuthStateChange,
  openResetLink,
  peekPersistedSession,
  signOut,
  updateUserPassword,
} from '../finance/auth'
import { forgetPersistedSession, wasNotAnswered } from '../finance/client'
import { hasFinanceSupabaseEnv } from '../finance/env'
import { lazyRetry } from '../lazyRetry'
import { ARRIVED, owe, owed, owes } from './reset'
import { whoIn, type Who } from './resetLink'

const ResetScreen = lazyRetry(
  () => import('./ResetScreen'),
  (m) => m.ResetScreen,
)

/**
 * - `site`     nothing owed, and the site is there
 * - `checking` a link has been opened and the server is being asked about it
 * - `unanswered` and did not say
 * - `choose`   signed in by the link, with no new password yet
 * - `saved`    and now there is one
 * - `spent`    the link was too old, had been opened before, or ran out while it was open
 */
export type Phase = 'site' | 'checking' | 'unanswered' | 'choose' | 'saved' | 'spent'

/** What the server says when there is nobody signed in any more, whatever the browser thinks. */
const GONE = new Set([
  'session_not_found',
  'session_expired',
  'bad_jwt',
  'no_authorization',
  'refresh_token_not_found',
  'refresh_token_already_used',
  'user_not_found',
  'reauthentication_needed',
])
const isGone = (e: unknown) => {
  const { name, code } = (e ?? {}) as { name?: string; code?: string }
  return name === 'AuthSessionMissingError' || (!!code && GONE.has(code))
}

/**
 * The whole window, in front of whatever is in it.
 *
 * ⚠️ A REAL DIALOG, because the browser then keeps the keyboard, a press and a screen reader out of
 * everything behind it, in a tab where the site is open. Escape and a phone's Back close a dialog
 * (Chrome will not be told no twice), so one that is closed opens again.
 */
function Cover({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = box.current
    if (!d) return
    const show = () => {
      if (d.open) return
      if (d.showModal) d.showModal()
      else d.setAttribute('open', '')
    }
    show()
    d.addEventListener('close', show)
    return () => {
      d.removeEventListener('close', show)
      if (d.close) d.close()
    }
  }, [])
  return (
    <dialog
      ref={box}
      className="reset-page"
      aria-labelledby="reset-title"
      onCancel={(e) => e.preventDefault()}
      /* the open site listens on the window, and these keys are not for it */
      onKeyDown={(e) => e.stopPropagation()}
    >
      {children}
    </dialog>
  )
}

/**
 * Everything a password-reset link does, in front of the whole site.
 *
 * ⚠️ IN FRONT OF App, NOT A ROOM IN IT, AND THAT IS THE FIX. The link used to be one more thing App
 * did as it started, racing where a visit lands, what the address says and who is signed in, and it
 * lost: people were signed in and left on Home, and from 11 Dec 2026 on Feed, with the old password
 * still the password and nothing asking. While one is owed here there is no App at all, so there is
 * no room to end up in and nothing to race.
 *
 * ⚠️ A TAB WITH THE SITE ALREADY OPEN IS COVERED, NOT CLEARED. It is the same sign-in, so it owes the
 * same password, but there may be a drawing in it. What is open stays open underneath.
 */
export function ResetGate({ children }: { children: ReactNode }) {
  /** who is signed in, for a browser that keeps nothing and so cannot be asked */
  const heard = useRef<(Who & { email: string | null }) | null>(null)
  const now = useCallback(() => peekPersistedSession() ?? heard.current, [])

  const [phase, setPhase] = useState<Phase>(() => {
    if (!hasFinanceSupabaseEnv()) return 'site'
    if (ARRIVED?.link) return 'checking'
    if (owes(peekPersistedSession())) return 'choose'
    return ARRIVED ? 'spent' : 'site'
  })
  const [opened, setOpened] = useState(phase === 'site')
  if (phase === 'site' && !opened) setOpened(true)

  /** set while this page is the one ending the session, so its own news is not news */
  const ending = useRef(false)

  const check = useCallback(async () => {
    const link = ARRIVED?.link
    if (!link) return
    setPhase('checking')
    /* ⚠️ OWED BEFORE IT IS SIGNED IN. The other way round, a page closed between the two is signed in
       and owes nothing. If the link is no good, whatever was owed before is owed still. */
    const before = owed()
    owe({ uid: link.uid, sid: link.sid })
    const how = await openResetLink(link)
    if (how !== 'in') owe(before)
    /* the session is out of the address, and the next reload is an ordinary one */
    if (how === 'in')
      window.history.replaceState(window.history.state, '', window.location.pathname)
    if (how === 'in' || owes(now())) setPhase('choose')
    else setPhase(how)
  }, [now])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void check()
  }, [check])

  /* the same browser, somewhere else: a link opened in another tab, a password saved or a sign-out
     there, and a page the browser had put away and brought back as it was */
  useEffect(() => {
    if (!hasFinanceSupabaseEnv()) return
    const look = (signedOut = false) => {
      if (ending.current) return
      const due = owes(now())
      const mark = owed()
      setPhase((was) => {
        if (was === 'checking' || was === 'unanswered') return was
        if (due && !signedOut) return 'choose'
        if (was !== 'choose') return was
        /* paid or let go of in another tab, or somebody else is signed in here now */
        if (!mark || (now() && !signedOut)) return 'site'
        return 'spent'
      })
    }
    const { data } = onAuthStateChange((event, session) => {
      if (session)
        heard.current = {
          ...(whoIn(session.access_token) ?? { uid: session.user.id, sid: null }),
          email: session.user.email ?? null,
        }
      else if (event === 'SIGNED_OUT') heard.current = null
      look(event === 'SIGNED_OUT')
    })
    const again = () => look()
    window.addEventListener('storage', again)
    window.addEventListener('pageshow', again)
    return () => {
      data.subscription.unsubscribe()
      window.removeEventListener('storage', again)
      window.removeEventListener('pageshow', again)
    }
  }, [now])

  /** Out of here, to the room named. A tab with the site already open stays where it was. */
  const leave = (to: '' | '#signin') => {
    if (!opened)
      window.history.replaceState(window.history.state, '', window.location.pathname + to)
    setPhase('site')
  }

  /** the password sent when nobody answered: it may have been saved all the same */
  const unheard = useRef<string | null>(null)

  /** What to say about a password that was not saved, or null when that is settled. */
  const save = async (password: string): Promise<string | null> => {
    if (!owes(now())) {
      setPhase('site')
      return null
    }
    try {
      await updateUserPassword(password)
    } catch (e) {
      const code = (e as { code?: string } | null)?.code
      if (isGone(e)) {
        await end().catch(() => {
          forgetPersistedSession()
          owe(null)
        })
        setPhase('spent')
        return null
      }
      if (code !== 'same_password' || unheard.current !== password) {
        if (wasNotAnswered(e)) {
          unheard.current = password
          return 'No answer, so it may not have been saved. Try again.'
        }
        if (code === 'same_password')
          return 'That is your password already. Choose a different one, or sign out and sign in with it.'
        return (e as { message?: string } | null)?.message || 'That did not work. Try again.'
      }
    }
    owe(null)
    setPhase('saved')
    return null
  }

  /** Ends this sign-in, here only, and with it what it owes. */
  const end = async () => {
    const who = owed()
    ending.current = true
    try {
      /* first, so another tab hears of it as let go and not as run out */
      owe(null)
      await signOut('local')
      heard.current = null
    } catch (e) {
      owe(who)
      throw e
    } finally {
      ending.current = false
    }
  }

  return (
    <>
      {opened && children}
      {phase !== 'site' && (
        <Cover>
          {/* its own, so a screen that will not load does not take an open site down with it */}
          <ErrorBoundary>
            <Suspense fallback={null}>
              <ResetScreen
                phase={phase}
                email={now()?.email ?? null}
                onSave={save}
                onRetry={() => void check()}
                onSignOut={async () => {
                  await end()
                  leave('#signin')
                }}
                onLeave={leave}
              />
            </Suspense>
          </ErrorBoundary>
        </Cover>
      )}
    </>
  )
}
