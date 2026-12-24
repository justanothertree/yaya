import { useEffect, useState } from 'react'
import { getSupabaseClient } from '../finance/client'
import { previewMember } from '../dev/previewMember'
import { onAuthStateChange, peekPersistedUserId } from '../finance/auth'
import type { VisibilityTier } from '../circuit/types'

/**
 * The widest level this account is allowed to choose.
 *
 * The ladder is capped per account: only Evan's can choose Anyone, every other adult stops at
 * "anyone with an account", and an account whose age band is unknown or minor stops at Friends.
 * `visibility_ceiling()` on the server is the one authority, and `clamp_visibility` applies it
 * to every write — so nothing here is a security boundary. It exists so the CONTROL agrees with
 * the outcome.
 *
 * ⚠️ WITHOUT THIS, CLAMPING SILENTLY IS A LIE RATHER THAN A SAFETY NET. Every setter narrows a
 * tier above the ceiling without comment, which is correct: refusing would make the profile
 * editor's own default value unsaveable for a brand-new member. But a picker that offers a level
 * the server will quietly narrow lets somebody choose "Anyone", get told it saved, and be wrong
 * about who can see their page. A control that only ever offers reachable levels never has to
 * narrow anything, which is the half that makes the other half honest.
 *
 * Cached for the session: the answer changes only when Evan marks an age band or grants admin,
 * neither of which happens while somebody is looking at a picker. The cache is a plain
 * module-level `let` with no call at module scope, so this file holds no side effect for rollup
 * to keep.
 */
export type Ceiling =
  /** the answer is in */
  | { tier: VisibilityTier; failed: false }
  /** asked and did not get one — NOT the same as not having asked */
  | { tier: undefined; failed: true }
  /** still asking */
  | { tier: undefined; failed: false }

let cached: VisibilityTier | undefined
let inFlight: Promise<VisibilityTier | undefined> | undefined
/**
 * ⚠️ WHOSE ANSWER THE TWO ABOVE ARE (found in review). They were kept for the TAB: on a shared
 * device the admin signs out from the nav, which does not reload, a family member signs in, and the
 * Seen-by row went on offering the admin's "Anyone"; a failed lookup said "couldn't check" to the
 * next account the same way. Whoever is signed in now is asked of the stored session, which is
 * synchronous, and a different answer from last time throws the old one away — along with any
 * answer still on its way for the old account, which the effect below refuses to keep.
 */
let cachedFor: string | null | undefined

/** still asking: one object, so a render that has nothing new hands back the same thing */
const ASKING: Ceiling = { tier: undefined, failed: false }

function forThisAccount(): void {
  const who = peekPersistedUserId()
  if (who === cachedFor) return
  cachedFor = who
  cached = undefined
  inFlight = undefined
}

async function fetchCeiling(): Promise<VisibilityTier | undefined> {
  try {
    const { data, error } = await getSupabaseClient().rpc('my_visibility_ceiling')
    if (error || typeof data !== 'string') return undefined
    return data as VisibilityTier
  } catch {
    return undefined
  }
}

/**
 * ⚠️ A FAILED LOOKUP AND AN UNFINISHED ONE MUST NOT LOOK THE SAME, which is why this returns a
 * shape rather than `VisibilityTier | undefined`. The first version returned the bare union, and
 * a lookup that never answered was indistinguishable from one still in flight — so a picker
 * holding its options disabled "briefly" would have held them disabled for ever. A dead privacy
 * control, on exactly the surface where somebody is trying to shut something off.
 *
 * ⚠️ AND A FAILURE MUST NOT FALL BACK TO OFFERING EVERYTHING. That is the tempting fix, and the
 * argument for it is true as far as it goes: `clamp_visibility` runs on every write, so an
 * over-generous picker cannot actually over-share. But the whole point of knowing the ceiling is
 * that a control should not offer a level the server will quietly narrow — falling back to the
 * full ladder reinstates precisely the lie this exists to remove, and does it on a bad network
 * where nobody is watching. So a failure says so and offers nothing new.
 *
 * ⚠️ IN THE PREVIEW HARNESS IT RESOLVES TO `public`, AND THAT IS NOT A GUESS AT A REAL CEILING.
 * `previewMember` has no session, so the RPC answers nothing; inventing a plausible ceiling there
 * would be the preview harness quietly disagreeing with the site, which is how a workbench
 * reports a feature works when it does not. Offering everything is the visibly-unreal answer.
 *
 * Cached for the session: the answer changes only when Evan marks an age band or grants admin.
 */
export function useMyCeiling(): Ceiling {
  /**
   * ⚠️ WHO IS SIGNED IN, AS LAST HEARD, so a row that STAYS ON SCREEN asks again. Whose answer the
   * cache holds was settled above, but only a mount ever looked: the Seen-by row and a visibility
   * picker can sit through a sign-out and a sign-in from the nav, and they went on offering the
   * last account's levels until something else redrew them. A session event is only the nudge —
   * the stored session stays the one authority, the same one `forThisAccount` reads, so the two
   * cannot name different accounts.
   */
  const [who, setWho] = useState<string | null>(() =>
    previewMember ? null : peekPersistedUserId(),
  )
  useEffect(() => {
    if (previewMember) return
    const { data } = onAuthStateChange(() => setWho(peekPersistedUserId()))
    return () => data.subscription.unsubscribe()
  }, [])

  /** the answer, and the account it is for: one for anybody else is not drawn */
  const [answer, setAnswer] = useState<{ who: string | null; c: Ceiling }>(() => {
    if (previewMember) return { who, c: { tier: 'public', failed: false } }
    forThisAccount()
    return { who, c: cached ? { tier: cached, failed: false } : ASKING }
  })

  useEffect(() => {
    if (previewMember) return
    forThisAccount()
    if (cached) return
    let alive = true
    /* ⚠️ WHOSE LOOKUP THIS IS, captured when it is asked (found in the second review). Throwing
       the old answer away on a new account cannot detach a callback already waiting on the old
       request — so the admin's lookup, still out across a sign-out and a sign-in, landed in the
       next account's cache and offered it "Anyone" for the rest of the tab. An answer is kept
       only under the account it was asked for. */
    const asked = cachedFor
    inFlight ??= fetchCeiling()
    void inFlight.then((t) => {
      if (t && cachedFor === asked) cached = t
      if (!alive) return
      setAnswer({ who, c: t ? { tier: t, failed: false } : { tier: undefined, failed: true } })
    })
    return () => {
      alive = false
    }
  }, [who])

  if (answer.who === who) return answer.c
  /* somebody else's answer: this account's if it is already kept, and otherwise still asking */
  return cachedFor === who && cached ? { tier: cached, failed: false } : ASKING
}
