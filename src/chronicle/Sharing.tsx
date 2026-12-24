import { useCallback, useEffect, useRef, useState } from 'react'
import { getSupabaseClient } from '../finance/client'
import { previewMember } from '../dev/previewMember'
import { VisibilityPicker } from '../components/VisibilityPicker'
import { TIER_SHORT } from '../components/visibilityLabels'
import { timelineSays, goalsSays, type Reach } from './sharingCopy'
import { inkOf } from './record'
import type { VisibilityTier } from '../circuit/types'
import { read } from '../lib/read'
import { CouldNotLoad } from '../ui/CouldNotLoad'

/**
 * Who can see a chronicle, in the room where the chronicle is: the timeline switch and what it
 * governs, and then the goals, which answer to a different switch entirely.
 *
 * ⚠️ IT EXISTS BECAUSE THE FEATURE WAS UNREACHABLE, AND THE NUMBERS SAID SO RATHER THAN A HUNCH.
 * Measured across all 14 members: 1 had a Chronicle card on their profile, 0 had ticked "Show my
 * timeline", 0 had ticked "Friends can see this" on any activity. So the friends list returned an
 * empty array to everybody, every day, since it shipped — not because people declined, but
 * because the switches live on the profile page, in a different room from the data they are
 * about. And the one screen that was empty BECAUSE of them described all three in prose with not
 * a single link in it.
 *
 * ⚠️ THIS NOTE USED TO ADD "which has no nav entry", AND THAT HALF HAS GONE STALE. The profile
 * room is reachable now, as "My profile" in the settings menu and in the mobile nav — which is
 * why the goals copy below names it by that label rather than by a route. The rest of the
 * reasoning stands: being reachable is not the same as being where the question is asked.
 *
 * ⚠️ THE DEFAULT IS STILL OFF AND NOTHING HERE WIDENS ANYTHING. A timeline is friends-only
 * wherever it is turned on. What changed is the number of rooms you must visit to turn it on,
 * which was two, and the number of them that are in the nav, which was zero.
 *
 * ⚠️ THE PER-ACTIVITY TICKS STAY. "Gym" and "Therapy" are not one decision — Timer.tsx argues
 * this already, beside the tick it owns — so the switch does not sweep them on. It brings them
 * here, next to the thing they are about, instead of leaving them behind a row whose button
 * reads as "rename this".
 */

/**
 * What a row in either list needs, which is the same three facts twice. Activities and goals are
 * different tables with different setters and the identical question above them.
 */
type Row = {
  id: string
  /** the ladder level, which is what the picker edits. `shared` is the old boolean beside it. */
  visibility: VisibilityTier
  shared: boolean
  /**
   * Whether this one actually reaches anybody — `item_reaches_anyone` on the server.
   *
   * ⚠️ NOT THE SAME QUESTION AS `visibility !== 'private'`, and that is the whole reason it is
   * sent. An item at `certain` with nobody on its list is SET to a sharing level and reaches no
   * one, so a count built on the tier would overstate and a row built on it would read as
   * shared. It is the same predicate the readers use on the same rows, so the number here and
   * the contents there cannot disagree.
   */
  reaches: boolean
}

type Act = Row & { name: string; cat: string; colour: string | null }
type Goal = Row & { title: string; done: boolean }

/**
 * The five booleans are `Reach`, in sharingCopy.ts beside the two sentences built from them —
 * one of which was wrong for as long as this panel has existed, and is the reason they are pure
 * and tested rather than ternaries in this file.
 *
 * ⚠️ TWO SWITCHES, NOT ONE. `timeline` is `config.timeline` on the Chronicle card; goals reach a
 * profile through `config.goals`, a different key that the page editor calls "Show the goals I've
 * picked". Two independent answers, which is why the goals section is not nested inside the
 * timeline's.
 */
type Sharing = Reach & { activities: Act[]; goals: Goal[] }

/**
 * The dev harness has no session, so the switch would otherwise render its signed-out self.
 *
 * ⚠️ IT HOLDS A STATE THE SERVER COULD ACTUALLY PRODUCE, which takes two implications. The server
 * computes `wantsGoals` and `goalsReach` from the same blocks as `hasCard`, so `goalsReach` ⇒
 * `wantsGoals` ⇒ `hasCard`, and a fixture breaking that chain would put the panel in a state no
 * account can reach — which is how a double invents a bug or hides one. Both switches are on and
 * the card reaches somebody, because the workbench is here to show the rows; the off branches of
 * the timeline copy are reachable by pressing the switch, which moves optimistically in preview.
 * The `wantsGoals` branches are not reachable here — that switch lives on the profile editor.
 */
function previewSharing(): Sharing {
  return {
    timeline: true,
    hasCard: true,
    wantsGoals: true,
    timelineReaches: true,
    goalsReach: true,
    goals: [
      {
        id: 'pv-g-1',
        title: 'Finish the website',
        done: false,
        shared: true,
        visibility: 'friends',
        reaches: true,
      },
      {
        id: 'pv-g-2',
        title: 'Run three times a week',
        done: false,
        shared: false,
        visibility: 'certain',
        reaches: true,
      },
      /* the state only `certain` can produce, for goals as for activities: a sharing level that
         reaches nobody, because the list behind it is empty */
      {
        id: 'pv-g-3',
        title: 'Read twelve books',
        done: false,
        shared: false,
        visibility: 'certain',
        reaches: false,
      },
      /* done, and private: the row has to be tellable from a live one of the same name */
      {
        id: 'pv-g-4',
        title: 'Learn to solder',
        done: true,
        shared: false,
        visibility: 'private',
        reaches: false,
      },
    ],
    activities: [
      {
        id: 'pv-a-1',
        name: 'Guitar',
        cat: 'free',
        colour: '#7c6af7',
        shared: false,
        visibility: 'private',
        reaches: false,
      },
      {
        id: 'pv-a-2',
        name: 'Reading',
        cat: 'free',
        colour: '#46b17b',
        shared: true,
        visibility: 'friends',
        reaches: true,
      },
      /* the state that only `certain` can produce: a sharing level that reaches nobody. The
         double must be able to show it, or the workbench cannot see the row that says so. */
      {
        id: 'pv-a-3',
        name: 'Work',
        cat: 'locked',
        colour: null,
        shared: false,
        visibility: 'certain',
        reaches: false,
      },
    ],
  }
}

/**
 * What a failed save says. ⚠️ "MAY NOT", because an error does not prove nothing was written: a
 * connection dropped after the server committed answers one too. The panel reads itself again
 * after every save, so what it shows next is the server's answer either way.
 */
const MAY_NOT_HAVE_SAVED = 'That may not have saved.'

/**
 * One row for both lists, because they are the same control over the same ladder.
 *
 * ⚠️ A FOLD PER ROW, NOT A PICKER PER ROW. Three levels, a hint and a list of friends is four
 * controls; twenty activities of that is a wall, and the one thing somebody scanning this list
 * wants is the level each is at. Closed, every row is one line that says the level in words —
 * which is more than the checkbox it replaced ever said.
 *
 * The two lists differ in their table, their setter and one optional word in the summary. A second
 * copy of this would be a second place for the "reaches nobody" line to go stale.
 */

function ShareRow({
  name,
  colour,
  done,
  item,
  visibility,
  reaches,
  busy,
  onChange,
  onListSaved,
}: {
  name: string
  colour?: string | null
  /** marks a finished goal, so two rows of the same name are not one row twice */
  done?: boolean
  item: { kind: 'chronicle_activity' | 'chronicle_goal'; id: string }
  visibility: VisibilityTier
  reaches: boolean
  busy: boolean
  onChange: (t: VisibilityTier) => void
  /** a save of the row's Certain list was sent: `reaches`, and the summary above, are from before it */
  onListSaved: (failed: boolean) => void
}) {
  return (
    <li>
      <details className="chron-sharing-fold">
        <summary>
          {colour ? (
            <span className="chron-dot" style={{ background: colour }} aria-hidden />
          ) : null}
          <span className="chron-sharing-act">{name}</span>
          {done ? <span className="muted chron-sharing-done">done</span> : null}
          {/* ⚠️ THE ROW SAYS WHEN IT REACHES NOBODY, because that is the one state a level alone
              cannot tell you about. "Certain friends" with an empty list is Only me, and an owner
              would otherwise find that out from a friend. */}
          <span className="muted chron-sharing-tier">
            {visibility === 'certain' && !reaches
              ? 'Certain friends — nobody picked yet'
              : TIER_SHORT[visibility]}
          </span>
        </summary>
        <VisibilityPicker
          /* ⚠️ DERIVED FROM `item`, NEVER PASSED SEPARATELY, so the wording and the row it is
             about cannot disagree. A goal is not a sitting: the chronicle hints say "in the feed",
             and `get_member_chronicle` is the only reader of `chronicle_goals` that consults
             `can_see` — a goal reaches a profile card and nowhere else. */
          kind={item.kind === 'chronicle_goal' ? 'goal' : 'chronicle'}
          label={`Who can see ${name}?`}
          value={visibility}
          /* Chronicle is capped at friends by `chronicle_activities_tier_capped` and its goals
             twin: a day-by-day record of somebody's time, or what they are trying to change about
             themselves, is not a members-tier thing. Omitted rather than offered and clamped. */
          omit={['members', 'public']}
          disabled={busy}
          onChange={onChange}
          certainItem={item}
          onCertainSaved={onListSaved}
        />
      </details>
    </li>
  )
}

export function Sharing({
  authed,
  ask = 0,
}: {
  authed: boolean
  /**
   * Bumped by the room to open the settings — a goal shared with chosen friends sends you here,
   * to the one control that can show that list, and a fold it lands on closed would hide it.
   */
  ask?: number
}) {
  const [state, setState] = useState<Sharing | null>(null)
  /**
   * Whether the settings are open (#298).
   *
   * ⚠️ FOLDED, BECAUSE THE FEED IS WHAT THIS TAB IS FOR. The switch, the activity list and the goals
   * list all came before a friend's first entry, which began **1,010px** down a phone. One row says
   * whether sharing is on and how much of yours it reaches; the lists are behind it.
   */
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (ask) setOpen(true)
  }, [ask])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /**
   * The last read failed.
   *
   * ⚠️ NEVER AN EMPTY PANEL. A failure used to become every switch off and no goals, so a member
   * whose Chronicle IS shared with friends was told it was not — by the one control that can
   * change it, which would then have turned it on from a state nobody had read (Supabase failure
   * audit, Sharing.tsx:274). The reloads after the switch and after a level change are reads like
   * any other, so a failure there drops what was drawn rather than leave a guess on screen.
   */
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  /**
   * Which reload is the newest.
   *
   * ⚠️ NEWEST WINS, THE RULE `useRead`'s `live` AND THE ROSTER'S `generation` KEEP. `busy` names one
   * row, so a second row's level can be set while the first row's reload is still out — and that
   * reload was answered before the second write committed. Landing last, it used to clear a newer
   * failure or overwrite a newer answer, drawing the second row at "Only me" while friends can see
   * it. Only the most recent question's answer is drawn.
   */
  const asked = useRef(0)

  const load = useCallback(async () => {
    const mine = ++asked.current
    if (!authed) return
    if (previewMember) {
      setState(previewSharing())
      return
    }
    const r = await read(getSupabaseClient().rpc('chronicle_sharing_mine'))
    if (mine !== asked.current) return
    setFailed(!r.ok)
    if (!r.ok) {
      setState(null)
      return
    }
    const d = r.data as Record<string, unknown>
    setState({
      timeline: d.timeline === true,
      hasCard: d.hasCard === true,
      wantsGoals: d.wantsGoals === true,
      timelineReaches: d.timelineReaches === true,
      goalsReach: d.goalsReach === true,
      activities: Array.isArray(d.activities) ? (d.activities as Act[]) : [],
      goals: Array.isArray(d.goals) ? (d.goals as Goal[]) : [],
    })
  }, [authed])

  useEffect(() => {
    void load()
  }, [load])

  if (!authed) return null

  if (failed)
    return (
      <section className="chron-sharing">
        <CouldNotLoad
          what="who can see your Chronicle"
          retrying={retrying}
          onRetry={() => {
            setRetrying(true)
            void load().finally(() => setRetrying(false))
          }}
        />
        {/* a save that failed before the reload did is still worth saying */}
        {error && <p className="chron-sharing-err">{error}</p>}
      </section>
    )

  if (state === null) return null

  const setTimeline = async (on: boolean) => {
    setBusy('timeline')
    setError(null)
    /* optimistic -- a switch that waits a round trip before moving reads as not having been
       pressed, which is how you get pressed twice. Never put back by hand: see below. */
    setState((s) => (s ? { ...s, timeline: on } : s))
    if (previewMember) {
      setBusy(null)
      return
    }
    const { error: e } = await getSupabaseClient().rpc('chronicle_share_timeline', { p_on: on })
    /* ⚠️ READ AGAIN EITHER WAY, as setTier does. A failed reply is not a refusal: a connection
       dropped after the server committed answers `error` as well, and putting the switch back
       said "Off. Nobody can see your sittings" about a timeline friends could see (found in
       review). The reload ends at the server's answer or at the panel's "couldn't load". */
    if (e) setError(MAY_NOT_HAVE_SAVED)
    await load()
    setBusy(null)
  }

  /** a row's Certain list was sent — see CertainForItem's `onSaved` */
  const listSaved = async (failed: boolean) => {
    /* ⚠️ SAID BY THE PANEL: a failed reload takes the chooser and its own error line off the
       screen, and the dropped connection that failed the save usually fails the reload too */
    setError(failed ? MAY_NOT_HAVE_SAVED : null)
    await load()
  }

  /**
   * ⚠️ A TIER, NOT A TICK, AND THE OLD BOOLEAN COULD NOT HAVE EXPRESSED THIS ONE. `shared` is
   * pinned by a CHECK to `visibility in ('friends','members','public')`, so an activity set to
   * `certain` has `shared = false` — a checkbox built on it would show an unticked box above a
   * row three friends can see, and ticking it would widen the thing to all friends and drop the
   * list on the way. `chronicle_activity_set_visibility` and `chronicle_goal_set_visibility` take
   * the level and return the one they stored, which is doubly clamped: by the account's ceiling
   * and by Chronicle's own cap at friends.
   *
   * ⚠️ ONE FUNCTION FOR BOTH TABLES, because they differ in a name and nothing else. The two
   * setters take the same arguments, clamp the same way and answer the same question, so a second
   * copy of this would be a second place for the optimistic guess and the reload to drift apart.
   */
  const setTier = async (which: 'activity' | 'goal', id: string, tier: VisibilityTier) => {
    setBusy(id)
    setError(null)
    /* optimistic for the same reason the switch above is: a privacy control that waits a round
       trip before moving reads as not having been pressed. `reaches` is guessed here and
       corrected by the reload — a `certain` row's real answer depends on its list. */
    const moved = <T extends Row>(xs: T[]): T[] =>
      xs.map((x) =>
        x.id === id
          ? { ...x, visibility: tier, shared: tier === 'friends', reaches: tier !== 'private' }
          : x,
      )
    setState((s) =>
      s === null
        ? s
        : which === 'activity'
          ? { ...s, activities: moved(s.activities) }
          : { ...s, goals: moved(s.goals) },
    )
    if (previewMember) {
      setBusy(null)
      return
    }
    const { error: e } = await getSupabaseClient().rpc(
      which === 'activity' ? 'chronicle_activity_set_visibility' : 'chronicle_goal_set_visibility',
      { p_id: id, p_tier: tier },
    )
    if (e) setError(MAY_NOT_HAVE_SAVED)
    /* reload either way, rather than trust the returned tier on its own: the row's `reaches`
       depends on a list this call did not touch, and the panel's count is built from it */
    await load()
    setBusy(null)
  }

  /**
   * ⚠️ COUNTED FROM `reaches`, NOT FROM THE TIER. This number goes into a sentence that tells
   * somebody who can see their days, and an activity at `certain` with an empty list is set to a
   * sharing level and reaches nobody. Counting the tier would say "friends can see 3" where the
   * truth is 2 — a wrong number in the one place that must not have one.
   */
  const ticked = state.activities.filter((a) => a.reaches).length

  const goalsShown = state.goals.filter((g) => g.reaches).length
  const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`
  const settings = (
    <>
      {state.timeline && (
        <>
          <p className="muted chron-sharing-lede">
            Which ones, and who. Anything left at <strong>Only me</strong> stays invisible, even
            while the switch is on.
          </p>
          <ul className="chron-sharing-acts">
            {state.activities.map((a) => (
              <ShareRow
                key={a.id}
                name={a.name}
                colour={inkOf(a)}
                item={{ kind: 'chronicle_activity', id: a.id }}
                visibility={a.visibility}
                reaches={a.reaches}
                busy={busy === a.id}
                onChange={(t) => void setTier('activity', a.id, t)}
                onListSaved={(failed) => void listSaved(failed)}
              />
            ))}
          </ul>
          {state.activities.length === 0 && (
            <p className="muted">
              No activities yet — start something on the Day tab and it will appear here.
            </p>
          )}
        </>
      )}

      {/**
       * ⚠️ OUTSIDE THE TIMELINE'S GATE, AND THAT IS THE WHOLE REASON THIS IS A SECTION RATHER
       * THAN A SECOND LIST. The switch above is `config.timeline`; a goal reaches a profile
       * through `config.goals`, a different key on the same card. Nesting this inside
       * `state.timeline` would hide the goals control from somebody whose card shows goals and no
       * timeline — the exact person it is for.
       *
       * ⚠️ AND IT IS THE ONLY PLACE A GOAL CAN BE SET TO CERTAIN FRIENDS. The profile line in a goal's
       * ⋯ on Aims narrows and widens between private and friends, which is all three glyphs can
       * say; the level worked in the database, the export carried its list, and nothing on screen
       * could choose it.
       */}
      <div className="chron-sharing-goals">
        <h3 className="chron-sharing-head">Goals on your profile</h3>
        <p className="muted chron-sharing-lede">{goalsSays(state)}</p>
        <ul className="chron-sharing-acts">
          {state.goals.map((g) => (
            <ShareRow
              key={g.id}
              name={g.title}
              done={g.done}
              item={{ kind: 'chronicle_goal', id: g.id }}
              visibility={g.visibility}
              reaches={g.reaches}
              busy={busy === g.id}
              onChange={(t) => void setTier('goal', g.id, t)}
              onListSaved={(failed) => void listSaved(failed)}
            />
          ))}
        </ul>
        {state.goals.length === 0 && (
          <p className="muted">No goals yet — add one on the Aims tab and it will appear here.</p>
        )}
      </div>
    </>
  )

  /**
   * ⚠️ WHEN SHARING IS OFF, THE SWITCH STAYS ON SCREEN. This tab is empty because sharing is off,
   * so it is the screen that must be able to turn it on — the old empty state named three switches
   * in prose and linked to none of them. Only the goals, which reach a profile by a different
   * switch, fold. When it is on, everything does, behind a row that says how far it reaches.
   */
  if (!state.timeline)
    return (
      <section className="chron-sharing">
        <label className="chron-sharing-switch">
          <input
            type="checkbox"
            checked={state.timeline}
            disabled={busy === 'timeline'}
            onChange={(e) => void setTimeline(e.target.checked)}
          />
          <span>
            <strong>Share my Chronicle with friends</strong>
            {/**
             * ⚠️ THE LINE UNDER IT IS DRAWN FROM THE STATE, never written once. The profile
             * editor's own promise went stale the day a second switch was added to it, and the
             * note there says so — a privacy promise that has to be remembered separately from the
             * feature it describes is a promise that will be wrong.
             */}
            <span className="muted chron-sharing-says">{timelineSays(state, ticked)}</span>
          </span>
        </label>
        <details
          className="chron-fold chron-sharing-fold-all"
          open={open}
          onToggle={(e) => setOpen(e.currentTarget.open)}
        >
          <summary>
            <span className="chron-fold-name">
              Goals on your profile
              <small>
                {goalsShown ? `${many(goalsShown, 'goal', 'goals')} showing` : 'none showing'}
              </small>
            </span>
          </summary>
          {settings}
        </details>
        {error && <p className="chron-sharing-err">{error}</p>}
      </section>
    )

  return (
    <section className="chron-sharing">
      <details
        className="chron-fold chron-sharing-fold-all"
        open={open}
        onToggle={(e) => setOpen(e.currentTarget.open)}
      >
        <summary>
          <span className="chron-fold-name">
            Sharing is on
            <small>
              {many(ticked, 'activity', 'activities')} and {many(goalsShown, 'goal', 'goals')} · who
              sees what
            </small>
          </span>
        </summary>
        <label className="chron-sharing-switch">
          <input
            type="checkbox"
            checked={state.timeline}
            disabled={busy === 'timeline'}
            onChange={(e) => void setTimeline(e.target.checked)}
          />
          <span>
            <strong>Share my Chronicle with friends</strong>
            {/**
             * ⚠️ THE LINE UNDER IT IS DRAWN FROM THE STATE, never written once. The profile
             * editor's own promise went stale the day a second switch was added to it, and the
             * note there says so — a privacy promise that has to be remembered separately from the
             * feature it describes is a promise that will be wrong.
             */}
            <span className="muted chron-sharing-says">{timelineSays(state, ticked)}</span>
          </span>
        </label>
        {settings}
      </details>
      {error && <p className="chron-sharing-err">{error}</p>}
    </section>
  )
}
