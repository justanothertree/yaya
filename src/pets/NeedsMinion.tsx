import { useSyncExternalStore } from 'react'
import { libraryArrival, subscribeArrival } from '../library/arrival'
import { followHere } from '../nav/followHere'
import { minionErrand, signInFrom } from '../nav/places'

/** the games that are played AS a minion, and what each one is, for somebody who has never had one */
const WHY = {
  park: 'A minion is a creature you draw. In the park, you walk around as yours.',
  fight: 'A minion is a creature you draw. In a scrap, yours does the fighting.',
  playground: 'A minion is a creature you draw. In the playground, you run and jump as yours.',
} as const

/**
 * What stands where a game would be, for somebody with no minion to play it as.
 *
 * ⚠️ THE DOORS THAT LEAD HERE ARE THE ONES PEOPLE SEND EACH OTHER. The Minions page hides its game
 * buttons until there is a minion, so no button leads here — but a park invite and a scrap link are
 * addresses, and the friend who has never been here is exactly the one with nothing drawn. They got
 * the "← Minions" button and an empty page (OPEN-DECISIONS §91), or on the playground a stage with
 * nobody on it.
 *
 * ⚠️ AND THE ACCOUNT IS SAID BEFORE THEY DRAW, NOT AFTER. The park and a scrap with a friend are
 * members-only and accounts are by invitation, so a visitor told only to make a minion would draw
 * one and then be told no. Drawing is open to everybody, which is why it is still the first button.
 *
 * ⚠️ NOT "MAKE ONE FIRST" WHILE THE ACCOUNT'S OWN ARE ON THEIR WAY. Signed in on a new device the
 * minions arrive a moment after the page (library/arrival.ts). The Make button stays through the
 * wait: with an expired session and no network no sync ever starts, and a page that could only
 * wait would wait for good.
 *
 * ⚠️ AND NO MAKE BUTTON FOR A LIBRARY THAT WAS NOT READ. The account keeps one minion of each name
 * and the newest one sent wins, so a new Rex would replace the Rex this page could not see, and
 * nobody here can say which names are taken. Reloading is what gets theirs back; "← Minions" above
 * still leads to making one.
 */
export function NeedsMinion({
  game,
  asked,
  authed,
}: {
  game: keyof typeof WHY
  /** the hash that asked for this game, with whatever code or host it carries */
  asked: string
  authed: boolean
}) {
  const library = useSyncExternalStore(subscribeArrival, libraryArrival, libraryArrival)
  const carries = new URLSearchParams(asked.split('?')[1] ?? '')
  const invited =
    (game === 'fight' && carries.has('bout')) || (game === 'park' && carries.has('park'))
  const make = minionErrand(asked)
  /* ⚠️ the link this page was opened by, not whatever the bar says: on the canvas that may be Paint */
  const signIn = signInFrom(asked)
  const unread = authed && library === 'failed'

  const [head, line] = unread
    ? ['Couldn’t load your minions', 'Reload the page to try again.']
    : authed && library === 'waiting'
      ? ['Looking for your minions…', 'They come with your account.']
      : ['Make a minion first', WHY[game]]

  return (
    <>
      <div role="status">
        {/* ⚠️ .is-message, or a short screen hides it as a title that only repeats the tab — which
            left "Reload the page to try again" with nothing above it saying what had gone wrong */}
        <h2 className="is-message" style={{ marginTop: 0 }}>
          {head}
        </h2>
        <p className="muted">{line}</p>
      </div>
      {!unread && (
        <div className="games-ways">
          <a className="btn" href={make} onClick={(e) => followHere(make, e)}>
            🐾 Make a minion
          </a>
          {/* ⚠️ followed like the one beside it: on the canvas the bar still says so after the first
              press, and a plain link to where the bar already is does nothing at all */}
          {!authed && (
            <a className="btn btn-ghost" href={signIn} onClick={(e) => followHere(signIn, e)}>
              Sign in
            </a>
          )}
        </div>
      )}
      {!authed && (
        <p className="muted">
          {game === 'park' && 'The park needs an account too. '}
          {game === 'fight' && invited && 'A scrap with a friend needs an account too. '}
          {invited
            ? 'Already have minions? Sign in and you’ll come back here.'
            : 'Already have minions? Sign in and they come with you.'}
        </p>
      )}
    </>
  )
}
