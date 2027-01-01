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
import { ARRIVED, owe, owed, settle } from './reset'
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

/** how long a press waits for an answer before it says there was none */
const LONG_ENOUGH = 20_000

/** An answer, or an error that counts as none. What was asked may still be done later on. */
function answered<T>(asked: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, give) => {
    timer = setTimeout(() => give(new Error('nobody answered')), LONG_ENOUGH)
  })
  return Promise.race([asked, late]).finally(() => clearTimeout(timer))
}

/** the same page and the same step in the history, with this after its path */
const setAddress = (rest: string) =>
  window.history.replaceState(window.history.state, '', window.location.pathname + rest)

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
    if (owed(peekPersistedSession())) return 'choose'
    return ARRIVED ? 'spent' : 'site'
  })
  const [opened, setOpened] = useState(phase === 'site')
  if (phase === 'site' && !opened) setOpened(true)

  /** whose password this page is asking for */
  const asking = useRef<Who | null>(null)
  useEffect(() => {
    if (phase !== 'choose') return
    asking.current = now()
    /* ⚠️ THE ADDRESS HAS SAID WHAT IT HAD TO. Left there, a reload after the password is saved reads
       it again and says the link has run out. It is the session too, which is not for the history. */
    if (ARRIVED && !opened) setAddress('')
  }, [phase, opened, now])

  /** set while this page is the one ending the session, so its own news is not news */
  const ending = useRef(false)
  /** they went on to the site without waiting for the answer */
  const left = useRef(false)

  const check = useCallback(async () => {
    const link = ARRIVED?.link
    if (!link || !hasFinanceSupabaseEnv()) return
    setPhase('checking')
    /* ⚠️ OWED BEFORE IT IS SIGNED IN. The other way round, a page closed between the two is signed in
       and owes nothing. */
    owe(link)
    const how = await openResetLink(link)
    if (how === 'in' || owed(now())) return setPhase('choose')
    if (left.current) return
    /* not to be asked about again, and still enough for a reload to say what this one does */
    if (how === 'spent') setAddress('?reset=1')
    setPhase(how)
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
      const who = signedOut ? null : now()
      const due = !!owed(who)
      if (due) asking.current = who
      const mark = owed(asking.current)
      setPhase((was) => {
        if (was === 'checking' || was === 'unanswered') return was
        if (due) return 'choose'
        if (was !== 'choose') return was
        /* paid or let go of in another tab, or somebody else is signed in here now */
        return !mark || mark.leaving || who ? 'site' : 'spent'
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

  /**
   * Out of here, to the site or to Sign in. A tab with the site already open stays where it was, and
   * so does one that was opened at a room and asked there.
   */
  const leave = (to: '' | '#signin') => {
    /* the way out of a link that is not answering is no way out of a password that is owed */
    if (owed(now())) return setPhase('choose')
    left.current = true
    if (!opened && (to || ARRIVED)) setAddress(to)
    setPhase('site')
  }

  /** the password sent when nobody answered: it may have been saved all the same */
  const unheard = useRef<string | null>(null)

  /** What to say about a password that was not saved, or null when that is settled. */
  const save = async (password: string): Promise<string | null> => {
    const who = now()
    /* ⚠️ NEVER SENT FOR ANYBODY BUT THE ONE WHO OWES IT. Somebody else may be signed in here by now,
       and it would be their password that changed. */
    if (!owed(who)) {
      if (owed(asking.current)) return 'That was not saved. Reload this page and try again.'
      setPhase('site')
      return null
    }
    try {
      await answered(updateUserPassword(password))
    } catch (e) {
      const code = (e as { code?: string } | null)?.code
      if (isGone(e)) {
        await end().catch(() => {
          forgetPersistedSession()
          settle(who)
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
    unheard.current = null
    settle(who)
    setPhase('saved')
    return null
  }

  /** Ends this sign-in, here only, and with it what it owes. */
  const end = async () => {
    const who = now()
    ending.current = true
    try {
      /* ⚠️ SAID, AND NOT LET GO OF, UNTIL IT IS DONE. Let go of first, closing the tab in between was
         a way in: signed in, nothing owed, and never asked again. */
      if (owed(who)) owe(who!, true)
      await answered(signOut('local'))
    } catch (e) {
      /* there was nothing left to sign out of */
      if (!isGone(e)) throw e
    } finally {
      ending.current = false
    }
    settle(who)
    heard.current = null
    unheard.current = null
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
                open={opened}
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
