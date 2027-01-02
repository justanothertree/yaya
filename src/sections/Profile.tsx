import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { getSupabaseClient, getSupabaseClientOrNull } from '../finance/client'
import { tierSees, avatarStyle } from '../profile/look'
import type { ProfileData } from '../profile/profileData'
import { previewMember, PREVIEW_ME, PREVIEW_PROFILES, previewMyBlocks } from '../dev/previewMember'
import { applyPalette, derivePalette, loadPalette } from '../theme/customTheme'
import { isFxStyle, previewClickFx, setClickFxScope } from '../ui/clickFx'
import { beatLink } from '../game/challenge'
import { isBackdropId, setBackdropOverride, type BackdropId } from '../profile/backdrops'
import { SiteBackdrop } from '../profile/SiteBackdrop'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { setPaneLook } from '../circuit/ui/paneLook'
import { ProfileCall } from '../voice/ProfileCall'
import { doorFor, type BlocksRead } from '../profile/seedGate'
import { writerFor } from '../profile/pageWriterLive'
import {
  ProfileBlocksEditor,
  ProfileBlocksView,
  type ProfileTrophy,
  type ProfileBlock,
  type Tier,
  type Achievement,
  type Unread,
} from './ProfileBlocks'
import {
  loadAchievements,
  loadActivity,
  loadDirectory,
  loadMemberProfile,
  loadPublicActivity,
  loadPublishing,
  loadTrophies,
  loadWriterUid,
  onPublishingChanged,
  onRatingsChanged,
  type Person,
} from '../profile/profileReads'
import type { ActivityItem } from './activityLine'
import { TIER_SHORT as TIER_LABEL, openness } from '../components/visibilityLabels'
import { useMyCeiling } from '../components/useMyCeiling'
import { VisibilityPicker } from '../components/VisibilityPicker'
import { sessionOf, type Read } from '../lib/read'
import { useRead } from '../lib/useRead'
import { CouldNotLoad } from '../ui/CouldNotLoad'
import { useFriendRoster } from '../components/friendRoster'
import { ProfileChallenge, ProfileChallengeButton } from '../lab/matches/ProfileChallenge'
import { isBlockEmpty } from '../profile/blockEmpty'
import { sectionOf } from '../nav/places'

/**
 * A member's profile — the page behind every name on the site.
 *
 * v1 shows the viewer ONLY what they could already see elsewhere: the circuits you're
 * both in, movie ratings inside those circuits, and the snake best they already posted
 * under their own name on the public leaderboard. No new exposure — the server RPC
 * (get_member_profile) enforces that, not this component. The owner-controlled
 * visibility tiers (public / friends / members / private) layer on top of this later.
 */

const userFromHash = () =>
  new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('u') ?? ''

/**
 * `#profile?u=me&edit=look` opens straight into the look editor.
 *
 * The backdrop and flair pickers live behind "Customize page" on your own profile, which is the
 * right home for them — they change that page and you watch it change. It is not, however, where
 * anyone looks for a setting: the cog is. So the cog links here rather than growing a duplicate
 * copy of the controls, and this is what makes that link land somewhere useful instead of on a
 * page with a button you still have to find.
 */
/**
 * `#profile?demo=1` shows THE demo profile, to anybody, signed in or not.
 *
 * ⚠️ A flag rather than a name. The server function takes no argument at all (see
 * docs/2026-09-11-demo-profile.sql) precisely so an anonymous caller cannot walk the members
 * table by guessing usernames, and this side matches it: there is nothing here to point at
 * somebody else either.
 */
const demoFromHash = () =>
  new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('demo') === '1'

const editFromHash = () =>
  new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('edit') === 'look'

/**
 * Your own page opens ready to edit.
 *
 * ⚠️ IT USED TO OPEN READ-ONLY, and that put three steps in front of changing one word: press
 * "Customize page", pick the block, then find its field in the inspector at the side. Changing
 * your status — a sentence — meant knowing all three. There is exactly one person who can edit
 * this page and they are the person looking at it, so asking them to declare an intention first
 * is a door with nobody on the other side of it.
 *
 * ⚠️ Remembered, not forced. "Done editing" still shows what everyone else sees, and choosing
 * that sticks — you get your page as a visitor sees it until you ask for the editor again. The
 * default is edit; the preference is yours.
 */
const EDIT_PREF = 'profile_open_in_edit_v1'

/** why an editor's last changes did not save on its way out (profile/pageWriter.ts, orphan) */
const ORPHAN_SAYS: Record<string, string> = {
  stale: 'your page changed in another window first',
  changed: 'your page changed somewhere else first',
  'not-yours': 'the page is no longer under your name',
  'not-you': 'you were signed in as someone else',
  'signed-out': 'you were signed out',
  unverified: 'the page couldn’t be reached to check it',
  unacknowledged: 'the server never answered',
  collided: 'it was saved from two places at once',
  error: 'the server refused it',
}
const opensInEdit = (): boolean => {
  try {
    return localStorage.getItem(EDIT_PREF) !== 'view'
  } catch {
    return true
  }
}
const rememberEditPref = (editing: boolean) => {
  try {
    localStorage.setItem(EDIT_PREF, editing ? 'edit' : 'view')
  } catch {
    /* private mode: it holds for this visit */
  }
}

/** viewer's choice: do other people's themes apply on their pages */
const LOOK_KEY = 'profile_wear_their_look_v1'

/**
 * The levels your own page can be previewed as — "Me", and each audience this account can reach.
 *
 * ⚠️ ONLY THE ONES IT CAN REACH. This was a fixed list of all five, so every member could preview
 * as Anyone and be told "Nothing on your page is set to Anyone … Set a block's audience to Anyone"
 * — an instruction their own audience picker cannot carry out, because only the admin's ceiling
 * reaches it. A preview of a level nobody can choose is a promise, not a preview.
 *
 * ⚠️ AND NOTHING PAST "Me" UNTIL THE CEILING IS KNOWN, for the reason VisibilityPicker holds still:
 * not knowing is not "no limit". A read that failed says so rather than falling back to the whole
 * ladder, which would reinstate exactly the levels this exists to stop offering.
 *
 * Its own component so the ceiling is asked only where the row is drawn — on your own page —
 * rather than on every visit to anybody's.
 */
function SeenAsLevels({
  seenAs,
  onPick,
}: {
  seenAs: Tier | null
  onPick: (t: Tier | null) => void
}) {
  const { tier: ceiling, failed } = useMyCeiling()
  const levels: ReadonlyArray<Tier | null> = (
    [null, 'certain', 'friends', 'members', 'public'] as const
  ).filter((t) => t === null || (ceiling !== undefined && openness(t) <= openness(ceiling)))
  /**
   * ⚠️ AND A LEVEL IT DOES NOT OFFER IS NOT KEPT AS THE PREVIEW (found in the second review). The
   * buttons were filtered and the choice was not, so a level carried in from somewhere else went
   * on drawing the page as that audience with no button pressed and none to undo it — the same
   * promise as offering it. Not knowing the ceiling offers nothing past "Me", so it drops that too.
   */
  const offered = levels.includes(seenAs)
  useEffect(() => {
    if (!offered) onPick(null)
  }, [offered, onPick])
  return (
    <>
      {levels.map((t) => (
        <button
          key={t ?? 'me'}
          className={'btn' + (seenAs === t ? ' is-on' : '')}
          aria-pressed={seenAs === t}
          onClick={() => onPick(t)}
          title={
            t === null
              ? 'Everything, including what only you can see'
              : t === 'certain'
                ? 'One friend in particular — pick who, and see the page as them'
                : `Only what ${TIER_LABEL[t].toLowerCase()} are sent`
          }
        >
          {t === null ? 'Me' : TIER_LABEL[t]}
        </button>
      ))}
      {failed && (
        <span className="muted profile-seenas-note">
          Couldn’t check which levels this account can use. Reload the page to try again.
        </span>
      )}
    </>
  )
}

/** a friend the Certain preview looks through the eyes of, with the name the sentences use */
type Chosen = { username: string; name: string }

/**
 * Which friend "Seen by → Certain friends" looks through the eyes of.
 *
 * ⚠️ ITS OWN COMPONENT SO THE PAGE READS YOUR FRIENDS ONLY WHILE THIS IS DRAWN, the way
 * SeenAsLevels asks the ceiling only on your own page. Everything that reads the roster is a
 * listener, and a listener makes every return to the tab read it again (friendRoster's
 * watchReturn) — the page used to be one on every profile it drew, a member's own, anybody
 * else's, a window pinned to somebody, where nothing showed a friend at all.
 *
 * ⚠️ AND THE FRIEND CHOSEN STAYS AN OPTION when the list is not there to offer them (found in
 * review). A read again that fails is published as a failure, and `forget` publishes loading —
 * so their option went, the controlled select showed its first one, "a friend on no list", and the
 * page under it went on drawing what that friend gets. Choosing the option it appeared to show
 * did nothing, because it was not the value. The name is kept with the choice for the same reason:
 * the sentences below say whose page this is, with or without a list to look them up in.
 *
 * ⚠️ ONLY WHILE THE LIST IS NOT THERE, THOUGH. A list that answered without them is the list
 * saying they are no longer a friend, and a friend-of-nobody gets none of what a Certain friend
 * does — so the choice goes back to "a friend on no list", the way SeenAsLevels lets go of a
 * level it no longer offers (found in review).
 *
 * The same accepted-friend list the Certain chooser uses, so the two cannot disagree.
 */
function SeenAsWho({
  chosen,
  onPick,
}: {
  chosen: Chosen | null
  onPick: (who: Chosen | null) => void
}) {
  const roster = useFriendRoster()
  const friends = roster.state === 'ok' ? roster.data.friends : []
  const listed =
    !!chosen && friends.some((f) => f.username.toLowerCase() === chosen.username.toLowerCase())
  /* kept only while there is no list to say otherwise; an answered list without them lets go */
  const kept = chosen && roster.state !== 'ok' ? chosen : null
  const gone = !!chosen && roster.state === 'ok' && !listed
  useEffect(() => {
    if (gone) onPick(null)
  }, [gone, onPick])
  return (
    <>
      <label className="profile-seenas-who">
        <span className="muted">as</span>
        <select
          className="btn"
          value={chosen?.username ?? ''}
          onChange={(e) => {
            const u = e.target.value
            onPick(u ? (friends.find((f) => f.username === u) ?? kept) : null)
          }}
        >
          <option value="">a friend on no list</option>
          {kept && <option value={kept.username}>{kept.name}</option>}
          {friends.map((f) => (
            <option key={f.username} value={f.username}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      {/* ⚠️ SAID, because the select alone would offer only "a friend on no list" and read as an
          account with no friends. That one option needs no list, so it stays. */}
      {roster.state === 'failed' && (
        <div className="profile-seenas-note">
          <CouldNotLoad what="your friends" onRetry={roster.retry} retrying={roster.retrying} />
        </div>
      )}
    </>
  )
}

/**
 * What the Seen-by row says about a stranger, which depends on a switch the row does not own.
 *
 * ⚠️ IT SAID "A stranger with your link" WHETHER OR NOT A STRANGER COULD OPEN THE PAGE (found in
 * the second review). get_public_profile serves a page only while it is published and
 * may_publish_a_page admits its owner, and the ceiling that lets the row offer Anyone covers
 * neither — so the admin could make his page members-only and go on reading that a stranger with
 * the link gets this. It asks loadPublishing, the pair the editor and the Account card read, and
 * an answer that has not arrived claims neither.
 *
 * Its own component so that read is asked only while somebody is looking at the Anyone preview.
 * The workbench has no session, so it is left unasked there, as PublishCard leaves it.
 *
 * ⚠️ AND ASKED AGAIN WHEN THE SWITCH MOVES (found in the third review): the Account window can be
 * open beside this one, and publishing there left this saying a stranger gets no page while one
 * was being served — see publishingChanged.
 */
function StrangerNote({ empty, feedAsYouSee }: { empty: boolean; feedAsYouSee: boolean }) {
  const page = useRead(() => (previewMember ? null : loadPublishing(getSupabaseClient())), [])
  const { retry: askAgain } = page
  useEffect(() => onPublishingChanged(askAgain), [askAgain])
  const open = page.state === 'ok' ? page.data.on && page.data.may : undefined
  const closed = 'isn’t published, so a stranger with your link gets no page'
  return (
    <span className="muted profile-seenas-note">
      {empty ? (
        open === false ? (
          <>
            <strong>Nothing on your page is set to Anyone</strong>, and it {closed}.
          </>
        ) : (
          <>
            <strong>Nothing on your page is set to Anyone</strong>
            {open ? ' — so this is what they get' : ''}. Set a block&apos;s audience to Anyone to
            put something here.
          </>
        )
      ) : open === false ? (
        `Your page ${closed}. Once it is, they get this; the guestbook stays between members.`
      ) : open ? (
        'A stranger with your link. The guestbook stays between members.'
      ) : (
        'What a stranger would get. The guestbook stays between members.'
      )}
      {/* ⚠️ the parts of a stranger's view this page cannot draw — see `feedAsYouSee` */}
      {feedAsYouSee && ' Activity shows here as you see it; a stranger may be sent less.'}
      {/* get_public_profile counts every rating a stranger's Movies card shows, and this page
          has only get_member_profile's count, so the card is left out and said — see `leftOut` */}
      {' Movies isn’t shown here; for a stranger it counts every film you’ve rated.'}
      {page.state === 'failed' && (
        <>
          {' '}
          Couldn’t check whether your page is published.{' '}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={page.retry}
            disabled={page.retrying}
          >
            {page.retrying ? 'Retrying…' : 'Retry'}
          </button>
        </>
      )}
    </span>
  )
}

/**
 * `username` PINS this instance to one person, instead of following the hash.
 *
 * ⚠️ That distinction is what lets several profiles be open at once on the canvas. The hash can
 * only ever name one person, so a second window reading it would show the same profile as the
 * first and both would change subject together — which is exactly the behaviour that made
 * "another profile window" impossible. A pinned window ignores the hash entirely; the page and
 * the nav's own Profile window leave it off and keep following it as before.
 *
 * `myName` is the reader's own handle (App reads it), for an address that names nobody: a typed
 * /profile (public/profile.html), or a `#profile` with nothing after it. `myNameReading` and
 * `myNameFailed` say how that read is going, for while there is no handle to show a page for.
 */
export function Profile({
  authed,
  username,
  myName,
  myNameReading = false,
  myNameFailed,
}: {
  authed: boolean
  username?: string
  myName?: string | null
  myNameReading?: boolean
  myNameFailed?: { retry: () => void; retrying: boolean }
}) {
  const pinned = username != null
  /** who this page was asked for: '' when the address names nobody */
  const [asked, setAsked] = useState(() => username ?? userFromHash())
  /**
   * ⚠️ FOLLOWS THE HASH, exactly like `u` does, and for the same reason: a hash change does not
   * remount this component. Fixed at mount it stuck — walking from the demo to a real profile
   * kept showing the demo, or its empty state, for whoever you clicked next.
   *
   * It was fixed at mount on a safety argument that does not survive contact: the flag only
   * chooses WHICH function to call, and the demo one takes no argument, so the server decides
   * what the demo is no matter what this says. The boundary is over there, not here.
   */
  const [demo, setDemo] = useState(demoFromHash)
  /**
   * Whose page this is. ⚠️ A MEMBER AT A PLAIN `#profile` GETS THEIR OWN: it said "No one to show"
   * to somebody who had typed the address of their own page (1 Jan 2027). Signed out there is no
   * such page, so `myName` is not looked at and the sign-in line stays; and the demo is somebody
   * else's. The address is left as it was typed, so there is no old name in it after a rename.
   */
  const u = asked || (authed && !demo && myName) || ''
  const [people, setPeople] = useState<Person[]>([])
  /** ⚠️ the directory's read — a failure used to leave the People card out with nothing said */
  const [peopleRead, setPeopleRead] = useState<'loading' | 'ok' | 'failed'>('loading')
  const [peopleTry, setPeopleTry] = useState(0)
  /**
   * ⚠️ THE LIST BELONGS TO THE SESSION THAT READ IT (3 Dec 2026). This page is mounted without a
   * key and signing out does not navigate, so it outlives the session — and the list was only
   * ever replaced by a read that SUCCEEDED. Signed out on a published page, a visitor was shown
   * the last member's People card, friends starred; signed back in as somebody else whose read
   * failed, they got "Couldn't load the people list" and the last member's list together.
   *
   * Dropped in render, by comparing with the last render's `authed` rather than in an effect, so
   * no frame is ever drawn with the old list under the new session. Not on a Retry: the failure
   * stays said until its answer lands.
   *
   * ⚠️ `authed` IS ALL THIS PAGE IS TOLD ABOUT THE SESSION. A different member signing in without
   * this page ever rendering signed out in between would not be seen here — nor by any other read
   * on the page, which all key on `authed` too.
   */
  const [peopleAuthed, setPeopleAuthed] = useState(authed)
  if (peopleAuthed !== authed) {
    setPeopleAuthed(authed)
    setPeople([])
    setPeopleRead('loading')
  }
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'missing' }
    | { kind: 'error'; msg: string }
    | { kind: 'ok'; p: ProfileData }
  >({ kind: 'loading' })
  // blocks + activity load ALONGSIDE the profile, not gated behind it, so the read view never waits
  // on the profile. ⚠️ But an empty array here means "nothing yet" as well as "no blocks", which is
  // why the EDITOR does not start from it: see `seed` below.
  const [blocks, setBlocks] = useState<ProfileBlock[]>([])
  /**
   * The page the editor starts from, and the version of it (`rev`) — from the page writer's `load`,
   * which reads the page, proves it is yours, and waits behind any save of yours still in flight.
   * Null while that is on its way. And whose page could not be opened, and why.
   *
   * ⚠️ ITS OWN COPY, NOT `blocks`. `blocks` is what the read view shows, and other things write it:
   * the demo view puts the demo page there, and the writer's own events keep it up to date. The
   * editor starting from `blocks` would start from those.
   *
   * ⚠️ AND FROM THE WRITER (22 Nov 2026), not from the blocks read the gate below first used. The
   * writer is the one thing that writes this page (profile/pageWriter.ts), so the version the
   * editor starts from has to be one the writer knows — that is how a copy is later checked against
   * everything written since: another tab, the Instrument's 🎵 Put it on my profile, the chronicle.
   *
   * ⚠️ THE EDITOR WAITS FOR THIS (22 Nov 2026), AND ON main IT DID NOT. Your own page opens
   * straight into the editor when the profile answers, the blocks are a separate request that
   * starts as `[]`, and the editor copies `initial` once, when it mounts. So whenever the profile
   * answered first, or the blocks read failed, the editor opened on an empty page with the starters
   * showing, and the first thing added saved a page of only that: `save_my_profile_blocks`
   * replaces the whole page. See profile/seedGate.ts.
   */
  const [seed, setSeed] = useState<{ for: string; page: ProfileBlock[]; rev: number } | null>(null)
  /* the page shown now, for an answer that arrives after it changed */
  const shownU = useRef(u)
  useEffect(() => {
    shownU.current = u
  }, [u])
  const [refused, setRefused] = useState<{
    for: string
    why: 'failed' | 'not-yours' | 'not-you'
  } | null>(null)
  /** what an editor could not save on its way out, for the page to offer back (pageWriter, orphan) */
  const [orphan, setOrphan] = useState<{ blocks: ProfileBlock[]; why: string } | null>(null)
  /** whose session this is: the page writer is per member (the preview's own id in the harness) */
  const [writerUid, setWriterUid] = useState<string | null>(null)
  /** no session could be read (a token refresh failing offline): the door offers Try again */
  const [noSession, setNoSession] = useState(false)
  const [sessionTry, setSessionTry] = useState(0)
  useEffect(() => {
    setNoSession(false)
    if (!authed) return setWriterUid(null)
    if (import.meta.env.DEV && previewMember) return setWriterUid(PREVIEW_ME.id)
    let live = true
    /* ⚠️ a read that THREW used to be caught by nothing, and the page sat at "Opening your page…"
       for ever; a failure or a real "nobody" both offer the door's Try again */
    void loadWriterUid(getSupabaseClient()).then((r) => {
      if (!live) return
      const uid = r.ok ? r.data : null
      setWriterUid(uid)
      setNoSession(!uid)
    })
    return () => {
      live = false
    }
  }, [authed, sessionTry])
  const writer = writerUid ? writerFor(writerUid) : null
  /* for an effect that only wants the writer when it runs, not to run again when it arrives */
  const writerRef = useRef(writer)
  writerRef.current = writer
  const [activity, setActivity] = useState<ActivityItem[]>([])
  const [trophies, setTrophies] = useState<ProfileTrophy[]>([])
  /* every module's achievements, earned and locked, derived server-side — see
     docs/2026-09-06-achievements-are-derived.sql */
  const [achievements, setAchievements] = useState<Achievement[]>([])
  /**
   * Which of activity, trophies and achievements this page could NOT read — see Unread in
   * ProfileBlocks. They used to arrive as [] on any failure, so a blip drew "Nothing to show yet"
   * and "0 trophies" about a member as if it were true.
   */
  const [unreadFlags, setUnreadFlags] = useState<Omit<Unread, 'retry' | 'retrying'>>({})
  const [extrasTry, setExtrasTry] = useState(0)
  const [extrasRetrying, setExtrasRetrying] = useState(false)
  /** how many times the three have been asked for, and which asking each one on screen is from */
  const extrasAsk = useRef(0)
  const extrasFrom = useRef({ activity: 0, trophies: 0, achievements: 0 })
  /** the read view's blocks could not be read — never drawn as an empty page */
  const [blocksFailed, setBlocksFailed] = useState(false)
  const [blocksTry, setBlocksTry] = useState(0)
  const [blocksRetrying, setBlocksRetrying] = useState(false)
  /**
   * The pages a friend action is out for: their buttons wait for it, so a second tap is not
   * refused as a stranger. ⚠️ PAGES, NOT A FLAG AND NOT ONE SLOT — a flag held the NEXT page's
   * buttons while the last one's action was out, and one slot forgot Bo's action the moment one
   * started on Cy, so walking back to Bo re-opened the double tap (both found in review).
   */
  const [actingOn, setActingOn] = useState<ReadonlySet<string>>(() => new Set())
  const acting = actingOn.has(u)
  /** a friend action the server refused, and a refresh after one that did not answer */
  const [actErr, setActErr] = useState<string | null>(null)
  /**
   * Whether "Remove friend…" is asking first. ⚠️ ONE TAP ENDED A FRIENDSHIP: the button acted
   * the moment it was pressed, on a phone where it sits under the thumb beside 💬 Message, and
   * putting somebody back takes a request and their yes. So it opens a question under the head
   * naming who, and only the Remove inside it acts. Cleared on every walk — see the walk effect.
   */
  const [unfriending, setUnfriending] = useState(false)
  /* Stay friends hands focus back to the button that asked, rather than to the page */
  const unfriendOpener = useRef<HTMLButtonElement>(null)
  const [standingFailed, setStandingFailed] = useState(false)
  const [standingRetrying, setStandingRetrying] = useState(false)
  /**
   * Which VISIT this is, for an answer that lands after you have walked elsewhere. ⚠️ A VISIT, NOT
   * THE PAGE: the page was the check at first, and walking Bo → Cy → Bo let a refresh from the
   * first visit fail late over the second visit's good read (found in review). Every walk is a
   * new visit — see the walk effect.
   */
  const visit = useRef(0)
  /* whether THIS render is signed in, for an answer that lands after a sign-out — see act */
  const authedNow = useRef(authed)
  authedNow.current = authed
  /* each standing refresh takes a number; on one visit only the latest asked may land — a Retry
     and an action's refresh can both be out (found in review) */
  const standingAsk = useRef(0)
  /* each public-activity ask takes a number; only the latest may land */
  const publicAsk = useRef(0)
  /**
   * ⚠️ "👁 View as others see it" DID NOT DO THAT. It left edit mode and showed you your own
   * page — every private block, the guestbook's contents, the activity feed — because the server
   * sends an owner all of their own blocks and nothing downstream filtered them again. The label
   * promised the one thing the button could not deliver, on the page whose whole point is
   * deciding who sees what.
   *
   * Null means "as me". A tier means: show only what somebody with that reach was sent.
   */
  const [seenAs, setSeenAs] = useState<Tier | null>(null)
  /**
   * Which friend to look through the eyes of, when `seenAs` is `certain`.
   *
   * ⚠️ `certain` IS THE ONE LEVEL WHERE "a viewer at this tier" IS NOT A THING. The other four
   * are a rule about a relationship, so one preview per tier covers everybody who holds it. A
   * Certain list is per item, so two friends looking at the same page see different pages — and
   * a preview that picked one of them silently, or averaged them, would be the most confident
   * possible wrong answer about who can see what. So it asks which friend. Evan's decision, 3
   * Nov: let him pick one and see the page as them, on the list versus not on it.
   */
  const [seenAsWho, setSeenAsWho] = useState<Chosen | null>(null)
  const seenAsFriend = seenAsWho?.username ?? null
  /**
   * The signed-in account's own id, for the one Certain list whose item IS its owner.
   *
   * `owns_item('profile_activity', id, owner)` is `id = owner`, so the activity stream's list is
   * keyed on the uid rather than on a row. Read from the session rather than plumbed through,
   * the way CircuitsPanel does it; null until it arrives, and the chooser waits rather than
   * rendering a control with nothing to save to.
   *
   * ⚠️ AND A FAILED READ SAYS SO (the Supabase failure audit, Profile.tsx:689). `data.user?.id ??
   * null` made a failed /auth/v1/user the same as waiting, so with Activity at Certain friends the
   * chooser of who those friends are simply was not there, with nothing to say why. It is the
   * session, read locally, and a failure is `unknown` — never "nobody to key a list on".
   */
  const me = useRead<string>(
    () =>
      authed
        ? getSupabaseClient()
            .auth.getSession()
            .then((res) => {
              const s = sessionOf(res)
              return s.state === 'signed-in'
                ? { ok: true as const, data: s.user.id }
                : { ok: false as const, why: s.state, transient: s.state === 'unknown' }
            })
        : null,
    [authed],
  )
  const myUid = me.state === 'ok' ? me.data : null
  /**
   * ⚠️ A PREVIEW BELONGS TO THE ACCOUNT THAT CHOSE IT (found in the second review). Signing out
   * from the nav does not navigate, so this page stays mounted while somebody else signs in — and
   * their own page drew as the admin's "Anyone", or as a Certain preview through the admin's
   * friend, with no button pressed. Keyed on the session's id: it outlives a sign-out (useRead keeps
   * its last answer) and changes when a different account arrives.
   */
  useEffect(() => {
    setSeenAs(null)
    setSeenAsWho(null)
  }, [myUid])
  /** whether a call is open on the page drawn, as the call card read it — see `callNote` */
  const [callOpen, setCallOpen] = useState(false)
  /**
   * The reach the previewed viewer actually has.
   *
   * ⚠️ `certain` IS NOT A REACH, which is why it maps to `friends` here rather than to itself.
   * Somebody on a list is a friend — the list only adds the blocks that name them, it does not
   * take away the friends-tier ones. Previewing `certain` as `certain` would hide every ordinary
   * friends block from a chosen friend, which is the opposite of what the level does.
   */
  const seenAsTier: Tier | null = seenAs === null ? null : seenAs === 'certain' ? 'friends' : seenAs
  /**
   * Whether the previewed friend is on this block's own list.
   *
   * `b.certain` is sent only to a block's owner, which is exactly when this row renders — a
   * visitor gets `null` there, because who else is on a list is the owner's decision about other
   * people. Case-insensitive, because the server matches usernames on `lower()`.
   *
   * ⚠️ ONLY AT CERTAIN (found beside the fourth review). The chosen friend is kept when another
   * level is pressed, so going back finds them still chosen — and this went on asking about them
   * there, where ProfileBlocksView does not: a page whose only block was on Cy's list said "Blocks
   * set to Members or wider." over a preview that drew nothing.
   */
  const onCertainList = (b: ProfileBlock) =>
    seenAs === 'certain' &&
    !!seenAsFriend &&
    (b.certain ?? []).some((n) => n.toLowerCase() === seenAsFriend.toLowerCase())
  /** the previewed friend's own name, kept with the choice — the sentence wants a person */
  const seenAsName = seenAsWho?.name ?? seenAsFriend
  /**
   * ⚠️ HELD SEPARATELY FROM `p`, because it is the one part of the payload the owner edits in
   * place. Writing it back into the profile object would mean either refetching the whole profile
   * after every press or reaching into a state shape that belongs to the loader.
   */
  const [pageStyle, setPageStyle] = useState<unknown>(undefined)
  const [editing, setEditing] = useState(editFromHash)
  /** the 🎲 Challenge panel under the head, on a friend's page */
  const [challenging, setChallenging] = useState(false)
  useEffect(() => setChallenging(false), [u])
  /**
   * Stop arranging, and remember that you did.
   *
   * ⚠️ ONE FUNCTION, BECAUSE THERE ARE TWO DOORS NOW. The head button and the editor's own
   * footer both end editing, and both have to clear the pretend-audience preview and record the
   * preference — a second copy is a second place to forget rememberEditPref, which is what makes
   * the page open the way you left it.
   */
  const stopEditing = useCallback(() => {
    setSeenAs(null)
    setEditing(false)
    rememberEditPref(false)
  }, [])
  const toggleEditing = useCallback(() => {
    setSeenAs(null)
    setEditing((v) => {
      rememberEditPref(!v)
      return !v
    })
  }, [])
  /**
   * Open your own page in the editor, once the server has confirmed it IS your own page.
   *
   * ⚠️ It cannot be decided at mount: `is_me` arrives with the profile, so the initial state is
   * the hash and nothing else. Keyed on the username so switching between profiles re-applies
   * it, and applied once per arrival so it never overrules the toggle while you are working.
   *
   * ⚠️ `edit=look` IS ASKED HERE TOO, NOT ONLY LEFT ALONE. Arriving on a page clears `editing` (see
   * the effect that empties the blocks), so an address that asked for the editor was given the
   * read view, and the same address without it was given the editor.
   *
   * ⚠️ AND THE SAME EFFECT FORGETS WHO THIS WAS. It went on holding your name while you were on
   * somebody else's page, so coming back to yours gave the read view, whatever the address or your
   * own choice said.
   */
  const openedFor = useRef<string | null>(null)
  useEffect(() => {
    if (state.kind !== 'ok' || !state.p.is_me) return
    const who = state.p.username ?? ''
    if (openedFor.current === who) return
    openedFor.current = who
    setEditing(editFromHash() || opensInEdit())
  }, [state])
  /**
   * Whether to wear other people's looks at all.
   *
   * Someone else's palette and flair are the point of a profile, but they're also a stranger's
   * taste landing on your screen unasked — and not everyone wants that, especially anyone who
   * picked a high-contrast or quiet theme deliberately. Off means their page renders in YOUR
   * theme; their avatar colour stays either way, since that's how you recognise whose page
   * you're on rather than a style choice.
   */
  const [wearTheirLook, setWearTheirLook] = useState(() => {
    try {
      return localStorage.getItem(LOOK_KEY) !== '0'
    } catch {
      return true
    }
  })
  /**
   * On/off for THE PAGE YOU ARE ON, not a site-wide mode.
   *
   * It used to write LOOK_KEY and govern every profile at once, which is why the button had to
   * be labelled "Their theme / My theme" — it was describing a mode rather than a switch. Turning
   * someone's colours off is nearly always about THAT person's colours, so the switch belongs to
   * their page and resets when you leave it.
   *
   * LOOK_KEY still supplies the DEFAULT, so anyone who previously turned looks off stays opted
   * out; it is no longer rewritten from here. A permanent "never wear anyone's look" belongs in
   * settings rather than on one person's page, if it is ever wanted.
   */
  const setWear = (on: boolean) => setWearTheirLook(on)
  // a fresh profile is a fresh page: back to the default rather than carrying the last
  // person's decision onto someone who had nothing to do with it
  useEffect(() => {
    try {
      setWearTheirLook(localStorage.getItem(LOOK_KEY) !== '0')
    } catch {
      setWearTheirLook(true)
    }
  }, [u])

  // a pinned window follows its prop instead of the hash — and the prop can change if the same
  // window is reused for a different person
  useEffect(() => {
    if (username != null) setAsked(username)
  }, [username])

  // moving between profiles changes only the ?u= — the section stays 'profile', so App
  // won't remount us; track the hash ourselves. Pinned windows sit this out, or every open
  // profile would jump to whoever you clicked last.
  // ⚠️ And an address for ANOTHER room says nothing about this one. On the canvas this window
  // stays open while you press Chat, and `#chat` names nobody, which now means your own page:
  // without the check, every press elsewhere would swap the page you left open for yours.
  useEffect(() => {
    if (pinned) return
    const onHash = () => {
      if (sectionOf(window.location.hash) !== 'profile') return
      setAsked(userFromHash())
      setDemo(demoFromHash())
      if (editFromHash()) setEditing(true)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [pinned])

  /**
   * Activity, trophies and achievements, alongside the main profile fetch below — and the place
   * the blocks are cleared on a navigation; they are READ in their own effect below, so "Try again"
   * can read them alone.
   *
   * ⚠️ CLEARED FIRST, ON EVERY NAVIGATION — and this comment used to CLAIM that while the code
   * did not do it. What actually happened: these arrays kept the PREVIOUS profile's contents
   * while the new fetch was in flight, so walking from somebody else's page back to your own
   * showed you THEIR blocks on YOUR profile. Reported exactly that way.
   *
   * It was not only cosmetic, which is why this is a reset and not a loading flag. The editor
   * below was seeded `initial={blocks}` and autosaves — so opening edit mode while somebody
   * else's blocks were still on screen would have written their blocks onto your profile. (It is
   * seeded from `seed` now, which a read of THIS page sets; see there.)
   *
   * ⚠️ And every setter now CLEARS on a null or non-array reply instead of leaving the old
   * value. `if (data)` was the other half of the same bug: a profile with nothing to show, or a
   * call that failed, left the last profile's data on screen indefinitely rather than briefly.
   */
  useEffect(() => {
    if (!authed || !u) return
    setEditing(false)
    openedFor.current = null
    setBlocks([])
    setActivity([])
    setTrophies([])
    setAchievements([])
    setUnreadFlags({})
  }, [u, authed])
  /**
   * ⚠️ WHAT FAILED ON ONE PAGE BELONGS TO THAT PAGE. These were cleared beside the arrays above,
   * which return early with no member in the address — and the demo has none, so walking back to
   * it drew the last page's failure over it, with a Retry that asked about nobody (found in
   * review). Unconditional, on every walk.
   */
  useEffect(() => {
    visit.current++
    setBlocksFailed(false)
    setBlocksRetrying(false)
    /* a Retry still out belongs to the page it was pressed on (found in review) */
    setExtrasRetrying(false)
    setStandingRetrying(false)
    setActErr(null)
    setStandingFailed(false)
    /* a question asked on Bo's page is not one Cy's page has asked */
    setUnfriending(false)
  }, [u, demo, authed])
  /**
   * The reads themselves, again on Retry. ⚠️ A FAILURE IS SAID, NOT DRAWN AS NONE — see Unread.
   * Trophies are separate from the activity feed on purpose: that one is time-ordered and capped
   * at 20, so trophies older than a member's last twenty events silently vanished from their
   * profile. Achievements are no longer read behind the trophies: they never depended on them.
   */
  const readExtras = useCallback(async (who: string, wanted: () => boolean, quiet: boolean) => {
    const sb = getSupabaseClient()
    const ask = ++extrasAsk.current
    const land = <T,>(
      what: keyof typeof extrasFrom.current,
      r: Read<T[]>,
      put: (v: T[]) => void,
    ) => {
      /* ⚠️ a quiet read that fails says nothing: what is on screen is still the last thing known.
         And an answer asked for earlier does not land over one asked for later. */
      if (!wanted() || ask < extrasFrom.current[what] || (quiet && !r.ok)) return
      extrasFrom.current[what] = ask
      put(r.ok ? r.data : [])
      setUnreadFlags((f) => ({ ...f, [what]: !r.ok }))
    }
    await Promise.all([
      loadActivity(sb, who).then((r) => land('activity', r, setActivity)),
      loadTrophies(sb, who).then((r) => land('trophies', r, setTrophies)),
      loadAchievements(sb, who).then((r) => land('achievements', r, setAchievements)),
    ])
  }, [])
  useEffect(() => {
    if (!authed || !u) return
    let live = true
    void readExtras(u, () => live, false).then(() => {
      if (live) setExtrasRetrying(false)
    })
    return () => {
      live = false
    }
  }, [u, authed, extrasTry, readExtras])

  /**
   * The page's blocks, for the read view. The editor does not start from these — see `seed`.
   */
  useEffect(() => {
    if (!authed || !u) return
    let live = true
    setSeed(null)
    setRefused(null)
    const preview = previewMember && !!PREVIEW_PROFILES[u]?.is_me
    /* ⚠️ NOT cleared here: a Retry keeps saying it could not load until the answer lands —
       cleared first, the page drew as empty while the read was out, and the Seen-by row said the
       very thing this flag exists to stop it saying (found in review). A walk clears it above. */
    const take = (read: BlocksRead) => {
      if (!live) return
      setBlocksRetrying(false)
      /* ⚠️ a failure is not an empty page: drawn as one, the read view showed nothing and the
         owner's "Seen by" row said nothing on the page was set to the level they picked */
      const ok = !read.error && Array.isArray(read.data)
      setBlocks(ok ? (read.data as ProfileBlock[]) : [])
      setBlocksFailed(!ok)
    }
    /* ⚠️ A STAND-IN FOR YOUR OWN PAGE, because without one the "Seen by" row filters an
       empty list and reports success at every level. `previewMember` has no session, so this RPC
       answers nothing here -- which is CLAUDE.md's "a room with nothing in it passes every
       check" in the one place whose whole job is showing what somebody else was sent. Only your
       own page: a visitor's blocks come from the server and are not the thing being previewed. */
    if (preview) {
      const held = writerRef.current?.known()
      take({ data: held?.name === u ? held.page : previewMyBlocks(), error: null })
      return () => {
        live = false
      }
    }
    void Promise.resolve(getSupabaseClient().rpc('get_profile_blocks', { p_username: u })).then(
      ({ data, error }) => take({ data, error }),
      (e: unknown) => take({ data: null, error: e }),
    )
    return () => {
      live = false
    }
  }, [u, authed, blocksTry])

  /**
   * The editor's starting page, from the writer: read, proved yours (an empty page by asking whose
   * it is after it was read), and queued behind any save of yours still in flight — so Done then
   * Edit starts from what that save wrote. Only while editing your own page.
   */
  const mine = state.kind === 'ok' && state.p.is_me
  useEffect(() => {
    if (!mine || !editing || !writer || !u) return
    if (seed?.for === u || refused?.for === u) return
    let live = true
    void writer.load(u).then((r) => {
      if (!live) return
      if ('failed' in r)
        setRefused({
          for: u,
          why:
            r.failed === 'not-yours' ? 'not-yours' : r.failed === 'not-you' ? 'not-you' : 'failed',
        })
      else setSeed({ for: u, page: r.page, rev: r.rev })
    })
    return () => {
      live = false
    }
  }, [mine, editing, writer, u, seed, refused])
  /* done editing: the next Edit loads the page afresh */
  useEffect(() => {
    if (editing) return
    setSeed(null)
    setRefused(null)
  }, [editing])

  /**
   * A rating you save in another window of the canvas is a new answer to all three, on your own page
   * and nobody else's.
   *
   * ⚠️ ASKED QUIETLY, because nobody pressed anything here. A save with no connection announces
   * itself like any other (`circuitStore.saveRating` never rejects), and this went through the Retry
   * above, which clears what it cannot read: a rating that did not save blanked the feed, the
   * trophies and the achievements of every profile open.
   */
  useEffect(() => {
    if (!authed || !u || !mine) return
    let live = true
    const off = onRatingsChanged(() => void readExtras(u, () => live, true))
    return () => {
      live = false
      off()
    }
  }, [authed, u, mine, readExtras])

  /**
   * The read view follows what the writer wrote or read — a song put on from the Instrument room,
   * an editor's last save, another tab's — so it is never a version behind what is stored.
   */
  /**
   * ⚠️ AN ORPHAN IS COLLECTED, NOT ONLY HEARD. The exit save of an editor runs after the page that
   * held it has gone — leaving for another room unmounts both at once — so its "didn't save" event
   * reaches no listener. The writer keeps it; your own page picks it up when it next opens, and it
   * is taken from the writer only when you decide (Open them again, Let them go). And a different
   * account never sees the last one's.
   */
  useEffect(() => {
    setOrphan(null)
  }, [writer])
  useEffect(() => {
    if (!writer || !mine) return
    const held = writer.peekOrphan()
    if (held) setOrphan(held)
  }, [writer, mine])
  useEffect(() => {
    if (!writer) return
    return writer.subscribe((e) => {
      if (e.type === 'orphan') {
        if (shownU.current.toLowerCase() === (writer.known()?.name ?? '').toLowerCase())
          setOrphan({ blocks: e.blocks, why: e.why })
      } else if (
        (e.type === 'written' || e.type === 'advanced') &&
        shownU.current.toLowerCase() === e.name.toLowerCase()
      ) {
        setBlocks(e.page)
        /* the page arrived another way, so the read's failure is no longer true of it */
        setBlocksFailed(false)
      }
    })
  }, [writer])

  useEffect(() => {
    if (!authed || !u) return
    let live = true
    setState({ kind: 'loading' })
    if (previewMember) {
      const hit = PREVIEW_PROFILES[u]
      setState(hit ? { kind: 'ok', p: hit } : { kind: 'missing' })
      return
    }
    getSupabaseClient()
      .rpc('get_member_profile', { p_username: u })
      .then(({ data, error }) => {
        if (!live) return
        if (error) setState({ kind: 'error', msg: error.message })
        else if (!data) setState({ kind: 'missing' })
        else {
          setState({ kind: 'ok', p: data as ProfileData })
          setPageStyle((data as { page?: unknown }).page)
        }
      })
    return () => {
      live = false
    }
  }, [u, authed])

  /**
   * Wear their click flair while their page is open, and put yours back on the way out.
   *
   * The flair is part of how the site feels to them, so showing their colours without it is half
   * a picture. Restoring reads the viewer's own choice from the same key App persists it to,
   * which keeps this self-contained — Profile never needs to be handed the visitor's settings.
   */
  /**
   * ⚠️ SOMEONE ELSE'S LOOK ONLY. Your own page used to be included here, on the reasoning that it
   * should render in your own colours — but your colours are already on <html>, so it inherits
   * them for free. What including yourself actually did was pin the page to the copy the SERVER
   * sent at load: the wrapper wore a stale palette and the flair scope a stale style, so changing
   * either while your profile was open did nothing until a refetch. In a canvas window, where the
   * page never reloads on navigation, that meant a full refresh.
   *
   * Nothing to apply on your own page, and nothing to go stale.
   */
  /**
   * ⚠️ CHECKED, exactly as the backdrop below it is. set_my_profile_look validates a flair
   * by SHAPE — a lowercase word of 40 characters or fewer — and not against any list, so what
   * comes back is a string somebody else chose, not necessarily an effect that exists. It used to
   * be cast straight to FxStyle, which made every click on their page throw for a visitor whose
   * build did not have it.
   */
  const wornFlair =
    state.kind === 'ok' && !state.p.is_me && wearTheirLook ? (state.p.look?.flair ?? null) : null
  const theirFlair = isFxStyle(wornFlair) ? wornFlair : null
  // derived up here beside the flair, and for the same reason: it drives a hook, and a hook
  // cannot sit below the loading / missing / error returns further down
  const theirLook =
    state.kind === 'ok' && !state.p.is_me && wearTheirLook ? (state.p.look ?? null) : null
  /**
   * A profile is either the whole page or one window on the canvas, and their look belongs to
   * whichever of those it is. As a page it repaints the page; as a window it repaints the
   * window and leaves the rest of the canvas alone.
   */
  const { inWindow: inCanvasWindow, paneId } = useContext(InCanvasWindow)
  const lookRef = useRef<HTMLDivElement | null>(null)

  /**
   * Their flair plays on their page. Yours still plays everywhere else.
   *
   * ⚠️ This used to swap the SITE-WIDE style and put yours back on the way out, so their sparks
   * fired on the nav and every other window while their page happened to be open. Scoping it by
   * suppressing outside clicks then traded that for no flair at all out there. An override does
   * what was actually wanted: inside their page it is theirs, outside it is yours, and the
   * site-wide setting is never touched — so there is nothing to restore and no way to leave a
   * visitor wearing a stranger's flair.
   */
  useEffect(() => {
    if (!theirFlair) return
    setClickFxScope(lookRef.current, theirFlair)
    return () => setClickFxScope(null, null)
  }, [theirFlair])

  /**
   * Their background, on the one site-wide layer.
   *
   * ⚠️ Not a second canvas scoped to the profile. Running one behind the page and another inside
   * it means two simulations painting at once for a single visible result — the thing the whole
   * budget exists to avoid. The layer already exists and is already the right size; this only
   * changes what it draws, and puts it back when you leave. Same shape as the click flair's
   * override, for the same reason.
   */
  /**
   * ⚠️ IN A WINDOW, THEIR BACKGROUND BELONGS TO THE WINDOW.
   *
   * As a full page, their profile IS the page, so taking over the one site-wide layer is right.
   * In canvas mode it is one window among several — repainting the whole canvas because you
   * opened someone's profile changes the background behind every OTHER window too, which is the
   * same takeover the look scoping was written to prevent, arriving by a different route.
   *
   * So: override the site layer on a page, and draw a scoped one inside the window otherwise.
   * That is a second canvas, and it is the one case worth paying for — it is window-sized, the
   * particle count scales with area, and the alternative is being wrong.
   */
  const theirBackdrop: BackdropId =
    theirLook && isBackdropId(theirLook.backdrop) ? theirLook.backdrop : 'none'
  useEffect(() => {
    if (!theirLook || inCanvasWindow) return
    setBackdropOverride(theirBackdrop)
    return () => setBackdropOverride(null)
  }, [theirLook, inCanvasWindow, theirBackdrop])

  /**
   * Hand the look up to the window, so the WHOLE window wears it.
   *
   * ⚠️ Setting it on this element can only ever reach this element's descendants — the title bar,
   * the border and the shell are ancestors, so they kept the viewer's colours and the result read
   * as a half-painted window rather than a theme. The shell subscribes and applies what is
   * published here; cleared on the way out so the window goes back to yours.
   */
  useEffect(() => {
    if (!inCanvasWindow || !paneId) return
    if (!theirLook) {
      setPaneLook(paneId, null)
      return
    }
    setPaneLook(paneId, {
      vars: theirLook.palette ? (derivePalette(theirLook.palette) as Record<string, string>) : {},
      theme: theirLook.palette ? null : (theirLook.theme ?? null),
    })
    return () => setPaneLook(paneId, null)
  }, [inCanvasWindow, paneId, theirLook])

  /**
   * ⚠️ PAGE MODE ONLY. Standing on its own, a profile IS the page, so their palette goes where
   * the site's own does: applyPalette writes inline custom properties on <html>, the same call
   * the theme picker uses, and data-theme='custom' is deliberately a name no stylesheet block
   * matches so the values inherit the whole way down. Nothing else can repaint the page from
   * inside it — `.card` fills with `--surface`, a near-transparent overlay, so a wrapper that
   * carries the tokens without drawing them leaves the page showing through underneath.
   *
   * In a canvas window this must NOT run: repainting <html> would put their colours on the nav,
   * the launcher and every other open window, which is a takeover rather than a profile. There
   * the wrapper paints the window instead.
   *
   * Put back on the way out, always — someone else's palette must not follow you off their page.
   */
  useEffect(() => {
    if (!theirLook || inCanvasWindow) return
    const root = document.documentElement
    const prevTheme = root.getAttribute('data-theme')
    if (theirLook.palette) {
      applyPalette(theirLook.palette)
      root.setAttribute('data-theme', 'custom')
    } else if (theirLook.theme) {
      root.setAttribute('data-theme', theirLook.theme)
    }
    return () => {
      applyPalette(loadPalette())
      if (prevTheme) root.setAttribute('data-theme', prevTheme)
      else root.removeAttribute('data-theme')
    }
  }, [theirLook, inCanvasWindow])

  // the People list — how you find everyone else's page
  useEffect(() => {
    if (!authed) return
    let live = true
    void loadDirectory(getSupabaseClient()).then((r) => {
      if (!live) return
      if (r.ok) setPeople(r.data)
      setPeopleRead(r.ok ? 'ok' : 'failed')
    })
    return () => {
      live = false
    }
  }, [authed, peopleTry])

  /**
   * The demo profile, for anybody at all.
   *
   * ⚠️ Its own fetch rather than a branch inside the others, because they are all gated on
   * being signed in and the whole point of this one is that it is not. One call returns the
   * profile and its public blocks together; there is no activity, no trophies and no
   * achievements, and that is deliberate rather than unfinished — a stranger is being shown a
   * page, not given a feed.
   */
  /**
   * Somebody's page, opened by a stranger following a link.
   *
   * ⚠️ A SECOND ANONYMOUS DOOR, and a narrower one than it looks. get_public_profile answers
   * only for a profile whose owner set public_page on itself, returns only public-tier blocks,
   * and gives a name nobody has and a member who has not opted in the same null through the same
   * path — so it cannot be used to ask who is on the site. See
   * docs/2026-09-15-a-page-you-can-link.sql, which argues with the demo migration rather than
   * quietly widening it.
   *
   * ⚠️ Tried BEFORE giving up, not instead of signing in. A stranger who lands on a page
   * nobody published still gets the sign-in prompt, which is what every profile did until now.
   */
  const [publicTried, setPublicTried] = useState(false)
  useEffect(() => {
    if (authed || demo || !u) return
    let live = true
    setPublicTried(false)
    setState({ kind: 'loading' })
    const sb = getSupabaseClientOrNull()
    if (!sb) {
      setPublicTried(true)
      setState({ kind: 'missing' })
      return
    }
    void sb.rpc('get_public_profile', { p_username: u }).then(({ data, error }) => {
      if (!live) return
      setPublicTried(true)
      if (error || !data) {
        /* not published, not a member, or the function is not deployed yet — all the same
           answer to a stranger, deliberately */
        setState({ kind: 'missing' })
        return
      }
      const row = data as ProfileData & { blocks?: ProfileBlock[] }
      setState({ kind: 'ok', p: row })
      setPageStyle((row as { page?: unknown }).page)
      setBlocks(Array.isArray(row.blocks) ? row.blocks : [])
      setTrophies([])
      setAchievements([])
      setUnreadFlags({})
      setEditing(false)
      /**
       * ⚠️ A SECOND CALL, because activity is a second decision.
       *
       * get_public_profile deliberately carries none: publishing a page and publishing what you
       * have been doing are separate switches, and folding the feed into the page payload would
       * have made one imply the other. This asks for it separately and takes [] for an answer,
       * which is what it gets unless both switches are on.
       */
      void askPublicActivity(u)
    })
    return () => {
      live = false
      /* a counter, not a node, and bumping it here is the point: an answer for this page must
         not land on the next one */
      // eslint-disable-next-line react-hooks/exhaustive-deps
      publicAsk.current++
    }
  }, [authed, demo, u])

  /** a stranger's view of a published page's feed — said as a failure when it is one */
  async function askPublicActivity(who: string) {
    const sb = getSupabaseClientOrNull()
    if (!sb) return
    const ask = ++publicAsk.current
    const r = await loadPublicActivity(sb, who)
    if (ask !== publicAsk.current) return
    setActivity(r.ok ? r.data : [])
    setUnreadFlags((f) => ({ ...f, activity: !r.ok }))
    setExtrasRetrying(false)
  }

  function retryExtras() {
    setExtrasRetrying(true)
    if (authed) setExtrasTry((n) => n + 1)
    else if (u) void askPublicActivity(u)
  }

  const unread: Unread | undefined =
    unreadFlags.activity || unreadFlags.trophies || unreadFlags.achievements
      ? { ...unreadFlags, retry: retryExtras, retrying: extrasRetrying }
      : undefined

  useEffect(() => {
    if (!demo) return
    let live = true
    setState({ kind: 'loading' })
    const sb = getSupabaseClientOrNull()
    if (!sb) {
      setState({ kind: 'missing' })
      return
    }
    void sb.rpc('get_demo_profile').then(({ data, error }) => {
      if (!live) return
      if (error || !data) {
        /* not switched on yet, or nobody has volunteered: say so plainly rather than looking broken */
        setState({ kind: 'missing' })
        return
      }
      const row = data as ProfileData & { blocks?: ProfileBlock[] }
      setState({ kind: 'ok', p: row })
      setPageStyle((row as { page?: unknown }).page)
      setBlocks(Array.isArray(row.blocks) ? row.blocks : [])
      setActivity([])
      setTrophies([])
      setAchievements([])
      setUnreadFlags({})
      setEditing(false)
    })
    return () => {
      live = false
    }
  }, [demo])

  /* ⚠️ Only once the public attempt has ANSWERED. Turning a stranger away while the call is
     still in flight shows the sign-in wall for a moment on every published page, which is the
     one visitor this feature exists for. */
  if (!authed && !demo && (!u || (publicTried && state.kind !== 'ok')))
    return (
      <div>
        <h2 className="section-title">Profile</h2>
        <p className="muted">
          {u ? 'This page is not published — ' : 'Profiles are for members — '}
          <a href="#signin">sign in</a> to see who&apos;s who.
        </p>
      </div>
    )
  if (!authed && !demo && !publicTried)
    return (
      <div className="card" aria-busy>
        Loading profile…
      </div>
    )
  /* ⚠️ A plain `#profile`, signed in, needs your own handle first. While it is being read this is
     loading, and a read that failed says so: "No one to show" is for an account with no handle. */
  const noName = !u && !demo
  if (noName && !myNameReading)
    return (
      <div>
        <h2 className="section-title">Profile</h2>
        {myNameFailed ? (
          <CouldNotLoad
            what="your profile"
            onRetry={myNameFailed.retry}
            retrying={myNameFailed.retrying}
          />
        ) : (
          <p className="muted">No one to show — open a profile from a member&apos;s name.</p>
        )}
      </div>
    )

  if (noName || state.kind === 'loading')
    return (
      <div className="card" aria-busy>
        Loading profile…
      </div>
    )
  if (state.kind === 'missing')
    return (
      <div>
        <h2 className="section-title">Profile</h2>
        {/* ⚠️ the demo has no username to be missing, so saying one is not there reads as a
            broken link rather than a feature nobody has switched on yet */}
        <p className="muted">
          {demo ? 'There is no demo page at the moment.' : `No member named “${u}”.`}
        </p>
      </div>
    )
  if (state.kind === 'error')
    return (
      <div>
        <h2 className="section-title">Profile</h2>
        <p className="muted">Couldn&apos;t load this profile: {state.msg}</p>
      </div>
    )

  const p = state.p
  /**
   * ⚠️ WHAT A STRANGER IS SENT OF YOUR ACTIVITY, in the preview as Anyone (found in the second
   * review). `activity` is get_member_activity asked as you, every item, and the block drew it as
   * what a stranger gets. A stranger is sent get_public_activity, which is [] unless Activity itself
   * is set to Anyone — and even then only part of your feed, which this page cannot pick out of it
   * (circuit people not set to Anyone, films), so StrangerNote says so rather than guessing.
   */
  const asStranger = p.is_me && seenAs === 'public'
  /**
   * ⚠️ AND WHETHER ANY PREVIEWED AUDIENCE IS SENT IT AT ALL (found in the third review). Activity's
   * own setting gates four reads, not one: get_member_activity, get_member_trophies,
   * list_achievements and the Snake best in get_member_profile each answer [] or null to a viewer
   * it does not admit (can_see_item on 'profile_activity'). Only Anyone asked, so the preview as
   * Members drew the feed, the whole shelf and the Snake best under an Activity set to Friends —
   * and as Anyone, your own failed feed read where a stranger is sent nothing. At Anyone it is
   * whether Activity is set to anything short of Anyone.
   *
   * ⚠️ CERTAIN IS ANSWERED ONLY FOR A FRIEND ON NO LIST. Whether a NAMED friend is on Activity's
   * own list is a read this page does not make (visibility_certain_get on 'profile_activity'), so
   * for them it is drawn as you see it rather than guessed — and said, see `unaskedNote`.
   */
  const activityUnasked =
    p.is_me && seenAs === 'certain' && !!seenAsFriend && p.activity_visibility === 'certain'
  const activityWithheld =
    p.is_me &&
    seenAsTier !== null &&
    !activityUnasked &&
    !tierSees(seenAsTier, p.activity_visibility)
  /**
   * The same, for a MEMBER: a stranger is sent the Snake best by get_public_profile whatever
   * Activity says, and is told "sign in" where a member is told nothing.
   *
   * ⚠️ ONE ANSWER FOR BOTH PLACES THE SNAKE BEST IS DRAWN (found in the fourth review). The Stats
   * block was handed what each audience is sent and the Snake card under the blocks was not, so
   * the preview as Members read "No Snake score yet" above "990 personal best" on one screen.
   */
  const memberWithheld = activityWithheld && !asStranger
  /**
   * Your own page, looked at as somebody else — the cards under the blocks ask this as well, and
   * so does the call card above them.
   *
   * ⚠️ AND ONLY IN THE READ VIEW. The address opens the editor (`edit=look`) without pressing Edit
   * page, which is what clears a level, so one chosen before outlives it — and under the editor,
   * with no Seen-by row to say why, the cards would be drawn as that audience.
   */
  const previewing = p.is_me && !editing && seenAs !== null
  /**
   * ⚠️ THE FEED AS YOU SEE IT IS SAID AT EVERY LEVEL (found in the fourth review). Where Activity
   * admits the audience, the block draws get_member_activity asked as you, while their copy is
   * filtered item by item (circuit people, films, players) and an ActivityItem carries nothing to
   * repeat that with here. Only the preview as Anyone said so; Members, Friends and Certain drew
   * the whole feed under "Blocks set to Members or wider." and no more.
   */
  const feedAsYouSee =
    previewing &&
    seenAsTier !== null &&
    !activityWithheld &&
    activity.length > 0 &&
    blocks.some(
      (b) => b.block_type === 'activity' && tierSees(seenAsTier, b.visibility, onCertainList(b)),
    )
  /**
   * ⚠️ WHAT IS DRAWN UNASKED IS SAID WHEREVER IT IS DRAWN (found in the fifth review). For a named
   * friend with Activity at Certain friends, the feed, the shelf, the Stats block and the Snake
   * card are all drawn as you see them (see `activityUnasked`), and the only sentence owning up to
   * it was the FEED's — said only while a feed block with items was on the page. So a page of Stats
   * and Trophies read "What Cy gets: …" and nothing more over your 990 and your medals, where Cy,
   * off Activity's list, is sent no Snake best, no trophies and no achievements. The test's shared
   * fixture always had a feed, which is how it stayed green. Asked of everything Activity gates
   * that this preview draws, not of the feed.
   */
  const unaskedNote =
    previewing &&
    activityUnasked &&
    seenAsTier !== null &&
    (!!p.snake_best ||
      blocks.some(
        (b) =>
          (b.block_type === 'activity' ||
            b.block_type === 'stats' ||
            b.block_type === 'trophies') &&
          tierSees(seenAsTier, b.visibility, onCertainList(b)),
      ))
      ? ` Your Activity list isn’t checked here; ${seenAsName} gets your activity, trophies and Snake best only if they’re on it.`
      : ''
  /**
   * ⚠️ CIRCUITS TOGETHER AND MOVIES ARE LEFT OUT OF EVERY PREVIEW (found in the fourth review), and
   * the row names them where that audience would see them. Both are per viewer and this page reads
   * them only as you: your copy lists every circuit you are in and the names you log as, where a
   * member is sent only the circuits the two of you share (and none where Activity keeps them out,
   * the same v_can as the Snake best). A stranger is sent no circuits and a count of every film
   * you have rated, which get_member_profile does not count — see StrangerNote.
   */
  const leftOut = activityWithheld
    ? []
    : [p.shared_circuits.length > 0 && 'Circuits together', p.movies_rated > 0 && 'Movies'].filter(
        (x): x is string => typeof x === 'string',
      )
  /**
   * ⚠️ AND SO IS PEOPLE, AT EVERY LEVEL (found in the sixth review). It is the READER's list, read
   * with their own sign-in: a member who opens your page is drawn their own friends and
   * circuit-mates, starred by their own friendships, and none of yours. Only Anyone left it out, so
   * the previews as Members, Friends and Certain drew your friends with a star on each. Named at
   * every member level whatever your own list holds, because theirs does not depend on it — this
   * note is said only in the member-level rows — and a stranger is drawn none, so StrangerNote says
   * nothing about it.
   */
  const leftOutNote =
    (leftOut.length
      ? ` ${leftOut.join(' and ')} ${leftOut.length > 1 ? 'aren’t' : 'isn’t'} shown here; each person sees only what is in circuits you share.`
      : '') + ' People isn’t shown here; each person sees their own list.'
  /**
   * ⚠️ AND SO IS YOUR CALL (found in the seventh review). The card sat between this row and the
   * blocks and asked nothing about the preview, so every level drew YOUR card: "🎙 Your call", the
   * buttons that start one, and with one open the guest list and Close. A stranger is sent no call
   * and a member only one that is open to them — get_profile_room answers no row to anybody else,
   * because "a private call right now" is itself the private fact — and which members those are is
   * the call's audience and invites, not this level. So no preview draws it, and a member-level row
   * says so while one is open. A stranger is never sent one, so StrangerNote says nothing.
   */
  const callNote =
    previewing && callOpen ? ' Your call isn’t shown here; the people it’s open to see it.' : ''
  async function act(
    kind: 'request_friend' | 'remove_friend' | 'respond_accept' | 'respond_decline',
  ) {
    const sb = getSupabaseClient()
    const who = u
    const here = visit.current
    setActingOn((on) => new Set(on).add(who))
    try {
      const { error } =
        kind === 'respond_accept' || kind === 'respond_decline'
          ? await sb.rpc('respond_friend', { p_username: who, p_accept: kind === 'respond_accept' })
          : await sb.rpc(kind, { p_username: who })
      /* an answer about a visit you have since left is not said on the one you are on — but if
         this is a LATER visit to the same page, its standing was read before the action landed,
         so it is read again rather than left as it was (found in review) */
      if (visit.current !== here) {
        /* ⚠️ and only while still signed in: a sign-out is a new visit to the same page, and a
           re-read asked as nobody could only fail — a member's notice shown to a stranger,
           with a Retry that could never work (found in review) */
        if (shownU.current === who && authedNow.current) await refreshStanding()
        return
      }
      /* ⚠️ a refusal used to be dropped, so the button looked like it did nothing */
      if (error) return setActErr(error.message)
      setActErr(null)
      await refreshStanding()
    } finally {
      setActingOn((on) => {
        const next = new Set(on)
        next.delete(who)
        return next
      })
    }
  }
  /**
   * The page again, so the head shows the standing the action left. ⚠️ A FAILED REFRESH IS SAID:
   * it used to keep the old standing with no word — "➕ Add friend" still offered after the
   * request had gone. And an answer for a page you have since left is dropped.
   */
  async function refreshStanding() {
    const who = u
    const here = visit.current
    const ask = ++standingAsk.current
    setStandingRetrying(true)
    const r = await loadMemberProfile(getSupabaseClient(), who)
    /* whose answer it is first: a visit you have left must not clear this one's Retrying… — the
       walk already cleared the flag for the visit that was left — and an older ask on this visit
       must not overwrite a newer one (both found in review) */
    if (visit.current !== here || ask !== standingAsk.current) return
    setStandingRetrying(false)
    setStandingFailed(!r.ok)
    if (!r.ok) return
    setState({ kind: 'ok', p: r.data })
    setPageStyle((r.data as { page?: unknown }).page)
  }
  async function message() {
    const sb = getSupabaseClient()
    const { data, error } = await sb.rpc('open_dm', { p_username: u })
    if (!error && data) window.location.hash = '#chat?room=' + data
  }
  const display = p.first_name || p.username
  const initial = display[0]?.toUpperCase() ?? '★'

  /**
   * Their look, applied to THIS PAGE ONLY.
   *
   * Scoped rather than global on purpose: browsing to someone's profile should show you their
   * taste, not silently repaint the site around you and leave you wondering what you changed.
   * A custom palette becomes inline tokens (derivePalette is pure, so it works on any element,
   * not just <html>); a built-in theme becomes a nested data-theme, which works because those
   * are plain attribute selectors — dark needed an explicit block added for the same reason.
   */
  const look = p.look ?? null
  // your own page always renders in your own look, so the toggle can't make it look wrong to you
  const wearing = theirLook
  const lookVars = wearing?.palette
    ? (derivePalette(wearing.palette) as React.CSSProperties)
    : undefined

  /**
   * ⚠️ `movies_rated` IS NOT EVERY RATING. It is films, on the boards of circuits you both share, so
   * somebody who has only rated beers has 0 there. (From 3 Nov to 31 Dec 2026 it was 0 for every
   * member: it counted an old map that had been emptied. §94, §101.) list_achievements counts every
   * rating, behind the same visibility check, and this page already reads it.
   */
  const hasRated =
    p.movies_rated > 0 || achievements.some((a) => a.code === 'first_rating' && a.have > 0)
  /** said only once that read has answered. Signed out and on the demo, movies_rated is every rating */
  const ratingsKnown = !authed || demo || unreadFlags.achievements === false
  /** what this profile has nothing of, in the words each case deserves */
  const nothingYet = [
    p.shared_circuits.length === 0 && (p.is_me ? 'no circuits yet' : 'no circuits together'),
    ratingsKnown && !hasRated && (p.is_me ? 'no ratings yet' : 'no ratings you can see'),
    !p.snake_best && (p.is_me ? 'no Snake score — go set one' : 'no Snake score'),
  ].filter((x): x is string => typeof x === 'string')
  /**
   * ⚠️ WHETHER THE PAGE ABOVE DRAWS ANYTHING, which the line below used to take for granted it
   * did not. It said "Nothing on your page yet — no circuits yet, no ratings yet, no Snake score"
   * under a page full of blocks: it counts three cards and nothing else, so a page of songs and
   * drawings read as empty. The same question ProfileBlocksView asks before it draws a grid.
   */
  const pageDraws = blocks.some((b) => !isBlockEmpty(b))

  return (
    /**
     * Their look lives on THIS ELEMENT and stops here.
     *
     * ⚠️ It has to PAINT, not merely hold the tokens. `.card` fills with `--surface`, a
     * near-transparent overlay, so cards show whatever is behind them — and if this element
     * draws nothing, that is the page, which is still the viewer's. Their `--bg` was set,
     * inherited correctly, and never drawn, so only the accent and the cursor changed.
     *
     * Applying it to <html> instead would fix that by repainting the whole site around you,
     * which is worse: you would be reading someone else's colours on the nav, the launcher and
     * every other window on the canvas. Scoped and painted is the version that means "their
     * page" rather than "your site, briefly theirs".
     */
    <div
      ref={lookRef}
      data-theme={wearing?.palette ? undefined : (wearing?.theme ?? undefined)}
      /* In a window it PAINTS — the window is the page here, so it fills the body edge to edge
         with no border or extra padding, which is also why toggling cannot shift the layout.
         As a standalone page the effect above has already repainted <html>, so it must not draw
         a second panel on top of it. */
      className={
        [
          wearing && inCanvasWindow ? 'profile-look-window' : '',
          wearing && inCanvasWindow && theirBackdrop !== 'none' ? 'profile-has-backdrop' : '',
        ]
          .filter(Boolean)
          .join(' ') || undefined
      }
      style={{ display: 'grid', gap: 'var(--sp-3, 1rem)', ...lookVars }}
    >
      {/* their background, inside their window — see the note over theirBackdrop */}
      {wearing && inCanvasWindow && theirBackdrop !== 'none' && (
        <SiteBackdrop id={theirBackdrop} inline />
      )}
      {/* identity header */}
      <div className="card profile-head">
        {/* Their colour, not the site's. This used to be var(--accent) for everyone, so all
            thirty-odd profiles opened looking like the same page with a different letter. */}
        <span
          aria-hidden
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '3.4rem',
            height: '3.4rem',
            borderRadius: '50%',
            fontSize: '1.5rem',
            fontWeight: 700,
            flexShrink: 0,
            ...avatarStyle(p.username),
          }}
        >
          {initial}
        </span>
        <div className="profile-head-who">
          <h2 className="section-title" style={{ margin: 0 }}>
            {display}{' '}
            {p.is_me && (
              <span className="muted" style={{ fontSize: '0.8rem' }}>
                (you)
              </span>
            )}
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            @{p.username} · member since {p.member_since}
          </p>
          {/* Says whose taste you're looking at, so their colours read as theirs rather than as
              the site behaving oddly. The button fires their effect on demand — otherwise the
              flair is invisible until you happen to click something. */}
          {look && (look.theme || look.palette || look.flair) && (
            <p className="muted" style={{ margin: '0.15rem 0 0', fontSize: '0.75rem' }}>
              {p.is_me ? 'Your look' : `${display}'s look`}
              {/* Lives here rather than in the cog: this is where you notice the page looks
                  different, so it's where the way out belongs. */}
              {!p.is_me && (
                <>
                  {' · '}
                  <button
                    className="btn"
                    style={{ padding: '0 0.4rem', fontSize: '0.72rem' }}
                    /* ⚠️ A SWITCH UNDER ONE NAME. "on" / "off" say what is true now, not what
                       pressing does — with no pressed state "Their theme off, button" read as the
                       command it undoes. The name is "Their theme", pressed says whether, and the
                       "on" / "off" stays on screen as a marker for the eye. */
                    aria-pressed={wearTheirLook}
                    onClick={() => setWear(!wearTheirLook)}
                    /* this page only: `setWear` writes nothing, and the next profile starts from
                       LOOK_KEY's default again (above) — "Remembered for every profile" was not so */
                    title={
                      wearTheirLook
                        ? 'Turn off — show this page in your own theme instead'
                        : 'Turn on — show this page in their theme'
                    }
                  >
                    {/* On/off for THIS window, not a mode swap. "Their theme / My theme" read as
                        a picker between two options, so it was never obvious which one you were
                        currently looking at — the label named the choice rather than the state. */}
                    🎨 Their theme<span aria-hidden>{wearTheirLook ? ' on' : ' off'}</span>
                  </button>
                </>
              )}
              {/* theirFlair, not wearing.flair: the same value once it is known to name an
                  effect this build has. An unchecked one both threw when pressed and put a
                  stranger's arbitrary 40-character string on the page as a button label. */}
              {theirFlair && (
                <>
                  {' · '}
                  <button
                    className="btn"
                    style={{ padding: '0 0.4rem', fontSize: '0.72rem' }}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect()
                      previewClickFx(theirFlair, r.left + r.width / 2, r.top + r.height / 2)
                    }}
                  >
                    ✨ {theirFlair}
                  </button>
                </>
              )}
            </p>
          )}
        </div>
        {p.is_me && (
          <span className="profile-head-actions">
            {/**
             * ⚠️ A FOLD RATHER THAN A DROPDOWN, AND IT IS THE CEILING THAT FORCED IT. The old
             * control was a `<select>` built from `Object.keys(TIER_SHORT)`, which offered all
             * four levels to everybody — and `clamp_visibility` narrows anything above the
             * account's ceiling without comment, so a member capped at "anyone with an account"
             * could choose Anyone, be told nothing, and go on reading the wider word. The picker
             * knows the ceiling and offers nothing it cannot deliver; it also has to ask WHICH
             * friends once Certain is chosen, which is three more controls than a header row can
             * hold. So the summary keeps the one-line reading this row has always had, and the
             * decision happens in a panel.
             */}
            <details className="profile-activity-fold">
              <summary
                className="btn"
                title="Who can see your circuits, ratings, snake results and activity"
              >
                Activity: {TIER_LABEL[p.activity_visibility]}
              </summary>
              <div className="profile-activity-panel">
                <VisibilityPicker
                  kind="activity"
                  label="Who can see your activity?"
                  value={p.activity_visibility}
                  onChange={async (tier) => {
                    const { data, error } = await getSupabaseClient().rpc(
                      'set_my_activity_visibility',
                      { p_tier: tier },
                    )
                    /* ⚠️ the tier the SERVER stored. It used to store `tier` on any non-error
                       reply, which is the clamp's silence being repeated back as fact. */
                    if (!error) {
                      const stored = (typeof data === 'string' ? (data as Tier) : null) ?? tier
                      /* ⚠️ onto the page it was changed on, and only if that is still the page
                         shown: written back blind after you had moved on, it put YOUR profile
                         (`is_me`) on another member's page, with Edit page under it */
                      setState((was) =>
                        was.kind === 'ok' && was.p.username === p.username
                          ? { kind: 'ok', p: { ...was.p, activity_visibility: stored } }
                          : was,
                      )
                    }
                  }}
                  /* the "item" for an activity stream IS its owner, which is what
                     owns_item('profile_activity', id, owner) checks: `id = owner`. Without the
                     uid in hand there is nothing to key a list on, so the chooser stays away
                     rather than appearing and saving nowhere. */
                  {...(myUid ? { certainItem: { kind: 'profile_activity', id: myUid } } : {})}
                />
                {p.activity_visibility === 'certain' && me.state === 'failed' && (
                  <CouldNotLoad
                    what="who your certain friends are"
                    onRetry={me.retry}
                    retrying={me.retrying}
                  />
                )}
              </div>
            </details>
            <button
              className="btn"
              onClick={toggleEditing}
              title={
                editing ? 'Stop arranging and look at the page' : 'Back to arranging your page'
              }
            >
              {editing ? '✓ Done editing' : '🎨 Edit page'}
            </button>
          </span>
        )}
        {/**
         * ⚠️ THAT THE PAGE IS EDITABLE AT ALL, AND THAT SAVING IS NOT A THING YOU DO. Looking at
         * your own profile not in edit mode, nothing says the arrangement is yours to change —
         * the only sign is a button whose label reads like a navigation item. And the first
         * question anybody has once they are in there is where the save button went, because
         * there isn't one. Asked for in those words: make it clear you have to enable that
         * switch to edit, and then save.
         *
         * ⚠️ ONLY WHEN IT IS YOURS AND YOU ARE NOT ALREADY IN THERE. While editing, the footer
         * says "Changes save themselves" at the bottom of the editor, which is the same sentence
         * in the place it is needed — so saying it twice would be a notice rather than an answer.
         */}
        {p.is_me && !editing && (
          <p className="muted profile-head-hint">
            This is the page as others see it. <strong>🎨 Edit page</strong> to arrange it — changes
            save themselves as you go.
          </p>
        )}
        {/**
         * ⚠️ THE FEEDBACK LOOP FOR FOUR VISIBILITY TIERS, which until now had none. Every block
         * carries an audience and there was no way to find out what any of them looked like from
         * the other side — so "I think that one is private" was a belief, on a page that can now
         * be handed to the open internet as a link.
         *
         * ⚠️ IT FILTERS WHAT YOU WERE ALREADY SENT, and cannot do otherwise: this is a preview,
         * not a security boundary. The server decides what anybody actually receives; see
         * tierSees, which says the same thing where somebody might be tempted to rely on it.
         */}
        {p.is_me && !editing && (
          <div className="profile-seenas" role="group" aria-label="Preview this page as">
            <span className="muted">Seen by</span>
            <SeenAsLevels seenAs={seenAs} onPick={setSeenAs} />
            {/**
             * ⚠️ IT ASKS WHICH FRIEND, because at this level there is no such person as "a
             * viewer at this tier". A Certain list belongs to one block, so two friends looking
             * at the same page are sent different pages — the preview has to name one of them or
             * it is guessing. Until per-item lists existed this row honestly could not preview
             * the level at all; now it can, by looking through one person's eyes.
             */}
            {seenAs === 'certain' && <SeenAsWho chosen={seenAsWho} onPick={setSeenAsWho} />}
            {/* a stranger's note asks whether the page opens at all — see StrangerNote */}
            {seenAs === 'public' && !blocksFailed && (
              <StrangerNote
                empty={!blocks.some((b) => tierSees('public', b.visibility))}
                feedAsYouSee={feedAsYouSee}
              />
            )}
            {seenAsTier &&
              seenAs !== 'public' &&
              !blocksFailed &&
              !blocks.some((b) => tierSees(seenAsTier, b.visibility, onCertainList(b))) && (
                <span className="muted profile-seenas-note">
                  {/* ⚠️ An empty page is the one answer that needs saying out loud. Without this the
                    preview renders nothing at all, which reads as broken rather than as the
                    correct and possibly unwanted answer to what a stranger receives. */}
                  {seenAs === 'certain' && seenAsFriend ? (
                    <>
                      <strong>Nothing on your page reaches {seenAsName}</strong> — they are not on
                      any block&apos;s list, and nothing is set to Friends or wider.
                    </>
                  ) : (
                    <>
                      {/* `seenAsTier` rather than `seenAs`: outside the `certain` branch they are
                        the same value, and this one is what the guard above narrowed. */}
                      <strong>Nothing on your page is set to {TIER_LABEL[seenAsTier]}</strong> — so
                      this is what they get. Set a block&apos;s audience to {TIER_LABEL[seenAsTier]}{' '}
                      to put something here.
                    </>
                  )}
                  {/* the cards under the blocks are drawn with no block above them */}
                  {unaskedNote}
                  {callNote}
                  {leftOutNote}
                </span>
              )}
            {seenAsTier &&
              seenAs !== 'public' &&
              blocks.some((b) => tierSees(seenAsTier, b.visibility, onCertainList(b))) && (
                <span className="muted profile-seenas-note">
                  {/* ⚠️ Said out loud, because a page that looks emptier than you remember is
                    alarming until you know why — and knowing why is the entire point of this row. */}
                  {seenAs === 'certain'
                    ? seenAsFriend
                      ? `What ${seenAsName} gets: blocks set to Friends or wider, plus the ones whose list names them.`
                      : 'A friend who is on no list: blocks set to Friends or wider, and nothing set to Certain friends.'
                    : `Blocks set to ${TIER_LABEL[seenAsTier]} or wider.`}
                  {unaskedNote}
                  {feedAsYouSee && ' Activity shows here as you see it; they may be sent less.'}
                  {callNote}
                  {leftOutNote}
                </span>
              )}
          </div>
        )}

        {/* ⚠️ AND SIGNED IN. Every button in here posts something as you — add friend, message,
          accept — so to a signed-out visitor on the demo page they were four controls that could
          only fail. The home page now sends first-time visitors straight here, and a dead
          "Add friend" is the first thing they would have pressed. */}
        {/* ⚠️ only when the address names somebody: on the demo it names nobody (`u` is ''), and
            get_demo_profile says "no friendship" whatever is true, so an action could only fail —
            and say "no such member" about a real one. Asked of `u`, not of the demo flag, which a
            pinned window reads from the hash when it opens (found in review). */}
        {!p.is_me && authed && !!u && (
          <span className="profile-head-actions">
            {p.friend_status === 'friends' && (
              <>
                <button className="btn" onClick={() => void message()}>
                  💬 Message
                </button>
                <ProfileChallengeButton
                  open={challenging}
                  onToggle={() => setChallenging((c) => !c)}
                />
                {/* ⚠️ THE PRESS, NOT THE STATE: this read "✓ Friends", looked like a badge, and one
                    tap ended the friendship — "Remove friend" was a title a phone never shows.
                    ⚠️ AND IT ASKS FIRST: it opens the question under the head (`unfriending`),
                    which says who and holds the Remove that acts. The "…" is the site's word for
                    a press that asks before it does anything, as a chat song's "Remove…" is. */}
                <button
                  ref={unfriendOpener}
                  className="btn"
                  onClick={() => setUnfriending((open) => !open)}
                  aria-expanded={unfriending}
                  aria-controls="profile-unfriend"
                  disabled={acting}
                  style={acting ? undefined : { opacity: 0.7 }}
                >
                  Remove friend…
                </button>
              </>
            )}
            {p.friend_status === 'pending_out' && (
              <button className="btn" onClick={() => void act('remove_friend')} disabled={acting}>
                Cancel request
              </button>
            )}
            {p.friend_status === 'pending_in' && (
              <>
                <button
                  className="btn"
                  disabled={acting}
                  onClick={() => void act('respond_accept')}
                >
                  Accept friend
                </button>
                <button
                  className="btn"
                  style={acting ? undefined : { opacity: 0.7 }}
                  onClick={() => void act('respond_decline')}
                  disabled={acting}
                >
                  Decline
                </button>
              </>
            )}
            {!p.friend_status && (
              <button className="btn" disabled={acting} onClick={() => void act('request_friend')}>
                ➕ Add friend
              </button>
            )}
          </span>
        )}
      </div>
      {/* the question "Remove friend…" opens, UNDER the head and not in it — the head's buttons
          are one row that does not wrap (see ProfileChallenge). Gated as that button is, so a
          standing that changes underneath it takes the question away with the button. */}
      {unfriending && !p.is_me && authed && !!u && p.friend_status === 'friends' && (
        <div
          id="profile-unfriend"
          className="profile-unfriend"
          role="group"
          aria-label={`Remove ${display} as a friend?`}
        >
          <span>
            <strong>Remove {display} as a friend?</strong>{' '}
            <span className="muted">Becoming friends again takes a new request.</span>
          </span>
          <button
            className="btn btn-ghost is-danger"
            disabled={acting}
            onClick={() => {
              setUnfriending(false)
              void act('remove_friend')
            }}
          >
            Remove
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => {
              setUnfriending(false)
              unfriendOpener.current?.focus()
            }}
          >
            Stay friends
          </button>
        </div>
      )}
      {!p.is_me && actErr && (
        <p className="muted" role="alert">
          {actErr}
        </p>
      )}
      {!p.is_me && standingFailed && (
        <CouldNotLoad
          what={`where you stand with ${display}`}
          onRetry={() => void refreshStanding()}
          retrying={standingRetrying}
        />
      )}

      {challenging && !p.is_me && p.friend_status === 'friends' && (
        <ProfileChallenge username={p.username} name={display} />
      )}

      {/* A call that lives on this page. Renders nothing at all for a visitor with no call to
          join — which is also, deliberately, what somebody excluded from a private one sees. And
          nothing in a preview, which it would draw as yours — see `callNote`. */}
      <ProfileCall
        username={p.username}
        displayName={display}
        isMe={p.is_me}
        hidden={previewing}
        onOpen={setCallOpen}
      />

      {/* Optional customization -- only exists on the page at all once there's something to
          show. The editor and the read view are never both mounted: editing shows the working
          copy being arranged, done-editing shows what was actually saved. */}
      {/* ⚠️ WHAT AN EDITOR COULD NOT SAVE ON ITS WAY OUT, offered back rather than lost with it */}
      {p.is_me && orphan && (
        /* ⚠️ role=alert, and not muted: this is the one line on the page about something lost */
        <p className="profile-door profile-orphan" role="alert">
          Your last changes didn’t save: {ORPHAN_SAYS[orphan.why] ?? 'something went wrong'}.{' '}
          <button
            className="btn btn-ghost"
            onClick={() => {
              /* the copy, in an editor that can be read and copied from; its version is not the
                 page's, so it will not save over what is there — it says so, with Reload it */
              setSeed({ for: u, page: orphan.blocks, rev: -1 })
              writer?.takeOrphan()
              setOrphan(null)
              setEditing(true)
            }}
          >
            Open them again
          </button>{' '}
          <button
            className="btn btn-ghost"
            onClick={() => {
              writer?.takeOrphan()
              setOrphan(null)
            }}
          >
            Let them go
          </button>
        </p>
      )}
      {p.is_me && editing && !writer && noSession ? (
        <p className="muted profile-door" role="status">
          Your session couldn’t be read, so your page can’t be edited yet.{' '}
          <button className="btn btn-ghost" onClick={() => setSessionTry((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : p.is_me && editing && doorFor(u, seed?.for ?? null, refused) !== 'editor' ? (
        /* ⚠️ NOT THE EDITOR UNTIL ITS PAGE HAS ARRIVED — see `seed` */
        <p className="muted profile-door" role="status">
          {doorFor(u, seed?.for ?? null, refused) === 'opening' ? (
            'Opening your page…'
          ) : doorFor(u, seed?.for ?? null, refused) === 'not-yours' ? (
            'Your page isn’t under this name any more. Reload the site to open it.'
          ) : doorFor(u, seed?.for ?? null, refused) === 'not-you' ? (
            'You’re signed in as someone else now.'
          ) : (
            <>
              Your page didn’t open.{' '}
              <button className="btn btn-ghost" onClick={() => setRefused(null)}>
                Try again
              </button>
            </>
          )}
        </p>
      ) : p.is_me && editing && seed && writer ? (
        <>
          {unread && (
            /* the editor's previews say what failed but cannot hold a button — see Unloaded */
            <CouldNotLoad
              what={[
                unread.activity && 'activity',
                unread.trophies && 'trophies',
                unread.achievements && 'achievements',
              ]
                .filter(Boolean)
                .join(', ')}
              onRetry={unread.retry}
              retrying={unread.retrying}
            />
          )}
          <ProfileBlocksEditor
            /* a new starting point is a new editor */
            key={`${u}:${seed.rev}`}
            writer={writer}
            seedRev={seed.rev}
            onReload={() => setSeed(null)}
            page={pageStyle}
            onPage={(next) => {
              /* ⚠️ Shown immediately, saved in the background. The page redrawing a beat after you
               pressed a width would make choosing one feel like waiting for the server to agree. */
              setPageStyle(next)
              void getSupabaseClient()
                .rpc('set_my_page_style', { p_style: next })
                .then(({ data, error }) => {
                  if (!error) setPageStyle(data)
                })
            }}
            initial={seed.page}
            username={p.username}
            activity={activity}
            trophies={trophies}
            achievements={achievements}
            unread={unread}
            snakeBest={p.snake_best}
            /* ⚠️ THE SAME ACTION THE HEAD BUTTON TAKES, through one function, because two copies
             of "stop editing" is two places to forget rememberEditPref — see stopEditing. */
            onDone={stopEditing}
          />
        </>
      ) : authed && blocksFailed ? (
        /* ⚠️ never drawn as an empty page — see blocksFailed */
        <CouldNotLoad
          what={p.is_me ? 'your page' : `${display}’s page`}
          onRetry={() => {
            setBlocksRetrying(true)
            setBlocksTry((n) => n + 1)
          }}
          retrying={blocksRetrying}
        />
      ) : (
        /* ⚠️ `guest` is anyone signed OUT, not just the demo — and your own preview as Anyone. A
           friend's published page has the same locked contents the demo has: the guestbook is
           members' business on every page, however the visitor arrived at it, and so is the
           activity feed unless its owner set it to Anyone (see asStranger). And a preview at any
           level draws none of what Activity's setting keeps from it (see activityWithheld). */
        <ProfileBlocksView
          blocks={blocks}
          activity={activityWithheld ? [] : activity}
          trophies={activityWithheld ? [] : trophies}
          achievements={activityWithheld ? [] : achievements}
          /* a read of yours that failed is not part of a view that is sent none of it */
          unread={activityWithheld ? undefined : unread}
          /* ⚠️ except to a stranger: get_public_profile sends the Snake best with no setting asked */
          snakeBest={memberWithheld ? null : p.snake_best}
          /* and a list held back says so rather than reading as empty */
          withheld={memberWithheld}
          username={p.username}
          isMe={p.is_me}
          /* ⚠️ A PREVIEW IS OF YOUR OWN PAGE ONLY (found in review). `seenAs` outlived a move to
             somebody else's page, which has no Seen-by row to undo it, so previewing yourself as
             Anyone made a friend's page say "Sign in". */
          guest={!authed || asStranger}
          asTier={p.is_me ? (seenAsTier ?? undefined) : undefined}
          /* only meaningful at `certain`: at every other level the question "is this person on
             the list" has no bearing, and passing a name would invite one */
          asFriend={p.is_me && seenAs === 'certain' ? (seenAsFriend ?? undefined) : undefined}
          page={pageStyle}
        />
      )}

      <div
        style={{
          display: 'grid',
          gap: 'var(--sp-3, 1rem)',
          // min() is load-bearing: the root font is fluid, so 15rem measured 356.9px inside a
          // 343px column on a phone — and minmax's first argument is a hard floor, so the
          // track ran off the right edge where overflow-x: hidden clipped it. See
          // .profile-blocks-grid in index.css, which had exactly the same bug.
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(15rem, 100%), 1fr))',
        }}
      >
        {/* circuits you share — never in a preview, which has only your copy (see `leftOut`) */}
        {!previewing && p.shared_circuits.length > 0 && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>🏆 Circuits together</h3>
            <ul style={{ margin: 0, paddingLeft: '1.1rem' }}>
              {p.shared_circuits.map((g) => (
                <li key={g.name}>
                  <strong>{g.name}</strong>
                  {g.people.length > 0 && (
                    <span className="muted"> — as {g.people.join(', ')}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* movies — likewise */}
        {!previewing && p.movies_rated > 0 && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>🎬 Movies</h3>
            <p style={{ margin: 0 }}>
              <strong style={{ fontSize: '1.6rem' }}>{p.movies_rated}</strong>{' '}
              {/* ⚠️ "your" needs a you. Signed out there is no shared circuit to be counted
                against, and the demo answers a member the same way, so there the number is simply
                how many they have rated: of every kind, until §108's SQL is applied. */}
              <span className="muted">
                {p.movies_rated === 1 ? 'movie' : 'movies'} rated
                {authed && !demo && ' in your shared circuits'}
              </span>
            </p>
          </div>
        )}

        {/* everyone else — the door to their pages. It is the reader's own list, read with their
            sign-in, so no preview draws yours: a member is drawn their own and a stranger none
            (see `leftOutNote`) */}
        {authed && !previewing && peopleRead === 'failed' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>🧑‍🤝‍🧑 People</h3>
            <CouldNotLoad what="the people list" onRetry={() => setPeopleTry((n) => n + 1)} />
          </div>
        )}
        {/* a members-only list, so never drawn signed out, whatever is still in state */}
        {authed && people.length > 0 && !previewing && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>🧑‍🤝‍🧑 People</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {people
                .filter((m) => m.username.toLowerCase() !== p.username.toLowerCase())
                .map((m) => (
                  <a
                    key={m.username}
                    className="cz-chip profile-person-chip"
                    href={'#profile?u=' + encodeURIComponent(m.username)}
                    style={{ textDecoration: 'none' }}
                    title={m.is_friend ? 'Friend' : 'View profile'}
                  >
                    {/* the same colour their page opens in, so the list is recognisable at a
                        glance rather than a wall of identical chips */}
                    <span
                      className="profile-person-dot"
                      style={avatarStyle(m.username)}
                      aria-hidden
                    >
                      {(m.name[0] ?? '★').toUpperCase()}
                    </span>
                    {m.name}
                    {m.is_friend && <span aria-label="Friend"> ⭐</span>}
                  </a>
                ))}
            </div>
          </div>
        )}

        {/* snake — as each audience is sent it, the same answer as the Stats block (memberWithheld) */}
        {p.snake_best && !(previewing && memberWithheld) && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>🐍 Snake</h3>
            <>
              <p style={{ margin: 0 }}>
                <strong style={{ fontSize: '1.6rem' }}>{p.snake_best.score}</strong>{' '}
                <span className="muted">
                  personal best{p.snake_best.game_mode ? ` · ${p.snake_best.game_mode}` : ''} ·{' '}
                  {p.snake_best.achieved}
                </span>
              </p>
              {/* The challenge a PROFILE can make. Inviting someone to a room needs you both
                  online at once; a score is sitting here either way, so this works whether
                  they're around or not — and it turns a number you were only reading into
                  something you can answer. Not on your own page: you can't race yourself. */}
              {/* You vs them, stated plainly. Only when you HAVE a score — telling someone who
                  has never played that they're behind by 310 is discouraging, not competitive,
                  and the Beat button below already invites them in. */}
              {!p.is_me && p.viewer_snake_best && (
                <p className="profile-h2h" style={{ margin: '0.5rem 0 0' }}>
                  {p.viewer_snake_best.score > p.snake_best.score ? (
                    <>
                      <strong>You lead</strong>{' '}
                      <span className="muted">
                        {p.viewer_snake_best.score} to {p.snake_best.score}
                      </span>
                    </>
                  ) : p.viewer_snake_best.score === p.snake_best.score ? (
                    <>
                      <strong>Dead even</strong>{' '}
                      <span className="muted">at {p.snake_best.score}</span>
                    </>
                  ) : (
                    <>
                      <strong>They lead</strong>{' '}
                      <span className="muted">
                        {p.snake_best.score} to {p.viewer_snake_best.score} — you need{' '}
                        {p.snake_best.score - p.viewer_snake_best.score + 1} more
                      </span>
                    </>
                  )}
                </p>
              )}
              {!p.is_me && (
                <a
                  className="btn"
                  href={beatLink(p.snake_best.score, display)}
                  style={{ marginTop: '0.6rem', display: 'inline-block' }}
                  title={`Play Snake trying to beat ${p.snake_best.score}`}
                >
                  ⚔️ Beat {p.snake_best.score}
                </a>
              )}
            </>
          </div>
        )}
      </div>

      {/**
       * The nothings, as one line.
       *
       * Circuits, Movies and Snake used to render as three headed cards whatever the answer, so
       * a profile with nothing shared was 309px of a 524px page spent saying "no", "no" and
       * "no" in three separate boxes. A card is for something worth looking at; an absence is a
       * sentence. Cards that DO have something are untouched above.
       *
       * ⚠️ Not in a preview: it is said to you about your own page ("go set one"), and it counts
       * your circuits, ratings and Snake best — the cards a preview draws per audience or leaves
       * out above.
       */}
      {!previewing && nothingYet.length > 0 && (
        <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
          {p.is_me
            ? pageDraws
              ? 'Not on your page yet — '
              : 'Nothing on your page yet — '
            : authed
              ? 'Nothing in common yet — '
              : /* ⚠️ in common WITH WHOM? Signed out the reader is not one of the two being
                   compared, so it just reads as a fault. */
                pageDraws
                ? 'Not here yet — '
                : 'Nothing here yet — '}
          {nothingYet.join(', ')}.
        </p>
      )}
    </div>
  )
}
