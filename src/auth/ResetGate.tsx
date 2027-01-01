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
  saveOwedPassword,
  signOut,
} from '../finance/auth'
import { forgetPersistedSession, wasNotAnswered } from '../finance/client'
import { hasFinanceSupabaseEnv } from '../finance/env'
import { lazyRetry } from '../lazyRetry'
import { answered } from './answered'
import { ARRIVED, owe, owed, settle } from './reset'
import { sameWho, whoIn, type Who } from './resetLink'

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

export type Person = Who & { email: string | null }
type At = { phase: Phase; who: Person | null }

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

const NOT_SAVED = 'That was not saved. Reload this page and try again.'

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
  const heard = useRef<Person | null>(null)
  const now = useCallback((): Person | null => peekPersistedSession() ?? heard.current, [])

  /**
   * The screen, and who this browser was signed in as when it was drawn.
   *
   * ⚠️ TOGETHER, AND EVERY PRESS GOES BY THIS `who` RATHER THAN ASKING AGAIN. The page says whose
   * password it is. Asked again at the press, it once said Ann and saved for Bo, whose link had been
   * opened in another tab meanwhile.
   */
  const [{ phase, who }, setAt] = useState<At>(() => {
    const who = peekPersistedSession()
    if (!hasFinanceSupabaseEnv()) return { phase: 'site', who }
    if (ARRIVED?.link) return { phase: 'checking', who }
    if (owed(who)) return { phase: 'choose', who }
    return { phase: ARRIVED ? 'spent' : 'site', who }
  })
  const go = useCallback((phase: Phase) => setAt({ phase, who: now() }), [now])
  /** the same, for news that comes long after it was drawn */
  const drawn = useRef<At>({ phase, who })
  useEffect(() => {
    drawn.current = { phase, who }
  }, [phase, who])
  const [opened, setOpened] = useState(phase === 'site')
  if (phase === 'site' && !opened) setOpened(true)

  useEffect(() => {
    /* ⚠️ THE ADDRESS HAS SAID WHAT IT HAD TO. Left there, a reload after the password is saved reads
       it again and says the link has run out. It is the session too, which is not for the history. */
    if (phase === 'choose' && ARRIVED && !opened) setAddress('')
  }, [phase, opened])

  /** set while this page is signing out: what to call when nobody is signed in any more */
  const ending = useRef<(() => void) | null>(null)
  /** who pressed sign out here and was told there was no answer. It may still be done. */
  const askedOut = useRef<Person | null>(null)
  /** whose password is on its way */
  const saving = useRef<Person | null>(null)
  /** they went on without waiting for the link, so it is not to sign anybody in any more */
  const left = useRef(false)
  /** ⚠️ and from here on it is being signed in with, so there is no going on without it */
  const [taken, setTaken] = useState(false)

  const check = useCallback(async () => {
    const link = ARRIVED?.link
    if (!link || !hasFinanceSupabaseEnv()) return
    go('checking')
    const how = await openResetLink(link, () => {
      if (left.current) return false
      /* ⚠️ OWED BEFORE IT IS SIGNED IN. The other way round, a page closed between the two is signed
         in and owes nothing. And where a sign-in can be kept and this cannot, which is a storage
         full to the last few letters, the link is not taken: a reload would owe nothing either. */
      const take = owe(link) || !peekPersistedSession()
      setTaken(take)
      return take
    })
    setTaken(false)
    if (how === 'in') return go('choose')
    if (left.current) return
    if (owed(now())) return go('choose')
    /* not to be asked about again, and still enough for a reload to say what this one does */
    if (how === 'spent') setAddress('?reset=1')
    go(how)
  }, [go, now])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void check()
  }, [check])

  /**
   * Out of here, to the site or to Sign in. A tab with the site already open stays where it was, and
   * so does one that was opened at a room and asked there.
   */
  const leave = useCallback(
    (to: '' | '#signin') => {
      left.current = true
      /* the way out of a link that is not answering is no way out of a password that is owed */
      if (owed(now())) return go('choose')
      if (!opened && (to || ARRIVED)) setAddress(to)
      go('site')
    },
    [go, now, opened],
  )

  /**
   * What has happened since this was drawn: a link opened in another tab, a password saved or a
   * sign-out there, a sign-in the server would not renew.
   */
  const look = useCallback(() => {
    const who = now()
    if (ending.current) {
      if (!who) ending.current()
      return
    }
    const at = drawn.current
    /* the answer to their password, which is on its way, says more than this would */
    if (!who && saving.current && sameWho(saving.current, at.who)) return
    /* ⚠️ THE SIGN-OUT THEY PRESSED, answered late or done in another tab. Not a link that ran out */
    if (!who && at.phase === 'choose' && sameWho(askedOut.current, at.who)) {
      settle(at.who)
      return leave('#signin')
    }
    setAt((was) => {
      const to = (phase: Phase): At =>
        phase === was.phase && (who ? sameWho(who, was.who) : !was.who) ? was : { phase, who }
      if (was.phase === 'checking') return to('checking')
      /* and a link that was given up on, and signed them in after all */
      if (owed(who)) return to('choose')
      /* somebody has signed in since, and it is not their password this page saved */
      if (was.phase === 'saved' && who && who.uid !== was.who?.uid) return to('site')
      if (was.phase !== 'choose') return to(was.phase)
      /* paid or let go of in another tab, or somebody else is signed in here now */
      const mark = owed(was.who)
      return to(!mark || mark.leaving || who ? 'site' : 'spent')
    })
  }, [leave, now])
  useEffect(() => {
    if (!hasFinanceSupabaseEnv()) return
    const { data } = onAuthStateChange((event, session) => {
      if (session)
        /* and nothing to remember for one that kept it, or this outlives a sign-out in another tab */
        heard.current = peekPersistedSession()
          ? null
          : {
              ...(whoIn(session.access_token) ?? { uid: session.user.id, sid: null }),
              email: session.user.email ?? null,
            }
      else if (event === 'SIGNED_OUT') heard.current = null
      /* ⚠️ ASKED AGAIN, AND NOT TAKEN FROM THE EVENT. Another tab's can be here before its sign-in has
         gone from what this one reads, and the site opened on that took them for a member. */
      look()
    })
    const again = () => look()
    window.addEventListener('storage', again)
    /* a page the browser had put away, and brought back as it was */
    window.addEventListener('pageshow', again)
    return () => {
      data.subscription.unsubscribe()
      window.removeEventListener('storage', again)
      window.removeEventListener('pageshow', again)
    }
  }, [look])

  /** the password on its way, which a second one or a sign-out gives up on */
  const sending = useRef<AbortController | null>(null)

  /** What to say about a password that was not saved, or null when that is settled. */
  const save = async (password: string): Promise<string | null> => {
    /* settled in another tab, or let go of, and this one has not heard */
    if (!who || !owed(who)) return NOT_SAVED
    sending.current?.abort()
    const request = (sending.current = new AbortController())
    /* ⚠️ DOWN AS SENT BEFORE IT IS, and no longer once the server has said no. Until then it may have
       been saved, so from here on "that is your password already" is an answer and not a refusal. It
       is written down because a reload, or the page being closed, is what people try first. */
    const unheard = !!owed(who)?.sent
    owe(who, { ...owed(who), sent: true })
    const refused = (said: string) => {
      const mark = owed(who)
      if (mark && !unheard) owe(mark, { ...mark, sent: undefined })
      return said
    }
    const sent = saveOwedPassword(who, password, request.signal)
    const done = () => {
      settle(who)
      setAt((was) =>
        was.phase === 'choose' && sameWho(was.who, who)
          ? /* they may have been signed out while it was on its way */
            { phase: 'saved', who: sameWho(now(), who) ? who : null }
          : was,
      )
    }
    try {
      if (!(await answered(sent))) return refused(NOT_SAVED)
    } catch (e) {
      const code = (e as { code?: string } | null)?.code
      if (isGone(e)) {
        const ended = await end().catch(() => {
          forgetPersistedSession()
          heard.current = null
          settle(who)
          return true
        })
        if (ended) go('spent')
        return null
      }
      if (wasNotAnswered(e)) {
        /* written again, in case a refusal in another tab took it away */
        const mark = owed(who)
        if (mark) owe(mark, { ...mark, sent: true })
        /* and the answer may still come */
        void sent.then(
          (ok) => ok && !request.signal.aborted && done(),
          () => {},
        )
        return 'No answer, so it may not have been saved. Try again.'
      }
      if (code !== 'same_password')
        return refused(
          (e as { message?: string } | null)?.message || 'That did not work. Try again.',
        )
      if (!unheard)
        return refused(
          'That is your password already. Choose a different one, or sign out and sign in with it.',
        )
    }
    done()
    return null
  }

  /**
   * Ends this sign-in, here only, and with it what it owes. False when somebody else is signed in
   * here by now: nothing on this page was about them, and it is drawn again instead.
   */
  const end = async (): Promise<boolean> => {
    sending.current?.abort()
    const here = now()
    if (here && !sameWho(here, who)) {
      look()
      return false
    }
    const gone = new Promise<void>((yes) => (ending.current = yes))
    /* ⚠️ SAID, AND NOT LET GO OF, UNTIL IT IS DONE. Let go of first, closing the tab in between was a
       way in: signed in, nothing owed, and never asked again. */
    if (who && owed(who)) owe(who, { ...owed(who), leaving: true })
    const out = signOut('local')
    try {
      await answered(Promise.race([out, gone]))
    } catch (e) {
      const mark = owed(who)
      if (mark) owe(mark, mark.sent && { sent: true })
      ending.current = null
      askedOut.current = who
      void out.then(
        () => settle(who),
        () => {},
      )
      /* and whatever happened while this waited */
      look()
      throw e
    }
    ending.current = null
    settle(who)
    heard.current = null
    return true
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
                who={who}
                open={opened}
                taken={taken}
                onSave={async (password) => {
                  saving.current = who
                  const said = await save(password)
                  if (saving.current === who) saving.current = null
                  /* the news look() left until there was an answer */
                  if (said && !now()) look()
                  return said
                }}
                onRetry={() => void check()}
                onSignOut={async () => {
                  if (await end()) leave('#signin')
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
