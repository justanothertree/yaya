import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { dropWriters } from './profile/writerRegistry'
import './library/last'
import { noteAccount } from './library/notKept'
import { renamedAccount } from './library/renamed'
import { noteLibraryAccount, noteLibraryArrival } from './library/arrival'
import {
  forgetLookIntent,
  keepLookIntent,
  lookLanded,
  lookRefused,
  lookRetryIn,
  lookSending,
  lookSig,
  planLook,
  profileLookSig,
  readLookIntent,
  replayVerdict,
  type LookMemo,
} from './profile/lookPublish'
import { errText } from './ui/errText'
import { applyLook, registerLookApplier, type Look } from './ui/looks'
import { lazyRetry } from './lazyRetry'
import { VizFloat } from './audio/VizFloat'
import { vizFloat, useVizFloating } from './audio/floatingViz'
import { ErrorBoundary } from './ErrorBoundary'
import { PresenceBeacon } from './components/PresenceBeacon'
import type { ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { EvanCook, homePanes } from './sections/EvanCook'
import { useVisits } from './chronicle/useVisits'
import { site } from './config/site'
import { IconGitHub, IconLinkedIn } from './components/Icons'
import { SettingsMenu } from './components/SettingsMenu'
import { CHRONICLE_KEYS } from './chronicle/keys'
import { INSTRUMENT_KEYS } from './instrument/shortcuts'
import { MobileNav } from './components/MobileNav'
import { AmbientBackdrop } from './components/AmbientBackdrop'
import { installClickFx, setClickFxEnabled, setClickFxStyle, type FxStyle } from './ui/clickFx'
import { dialogIsOpen } from './ui/dialogContract'
import { FX_STYLES } from './ui/fxStyles'
import { applyCursorSkin, isCursorSkin, type CursorSkin } from './ui/cursorSkin'
import {
  SECTION_ALIASES,
  SECTION_TITLES,
  landingOf,
  menuFor,
  navFor,
  sectionOf,
  suspendedAway,
  type Section,
} from './nav/places'
import { NavStrip, STRIP_HERE } from './nav/NavStrip'
import { useLanding } from './nav/useLanding'
import { useJustArrived } from './nav/useJustArrived'
import { whenFollowed } from './nav/followHere'
import { isTypingTarget } from './nav/typing'
import {
  NAV_FLAGS_KEY,
  readNavFlags,
  settleNavFlag,
  storeNavFlags,
  type FlagKey,
} from './nav/flags'
import { usePartyHere } from './party/whereEveryone'
import { installMouseTrail, isTrailStyle, setTrailStyle, type TrailStyle } from './ui/mouseTrail'

import { ShareStage } from './voice/ShareStage'
import { UsagePanel } from './components/UsagePanel'
import { voiceSession } from './voice/voiceSession'
import { CallDockGate } from './voice/CallDockGate'
import { PetCompanionGate } from './pets/PetCompanionGate'
import { DidNotLoad, ShellPiece } from './components/ShellPiece'
import { RenamedNote } from './components/RenamedNote'
import { PartyCursors } from './party/PartyCursors'
import { useReveal } from './hooks/useReveal'
import { useNoPullToRefresh } from './hooks/useNoPullToRefresh'
import { useNotifications, type Notice } from './hooks/useNotifications'
import { useMe } from './hooks/useMe'
import { useVoicePresence } from './voice/useVoicePresence'
import { presenceKeyInCall, presenceNameInCall } from './circuit/callName'
import { armRingtone, playCallSound } from './voice/ringtone'
import { startIdleWatch } from './hooks/presenceStatus'
import { useVoiceSession } from './voice/useVoiceSession'
import { NotificationBell } from './components/NotificationBell'
import { hasFinanceSupabaseEnv } from './finance/env'
import {
  cameFromPasswordReset,
  forgetResetMark,
  onAuthStateChange,
  peekPersistedUserId,
  readLiveSession,
  signOut,
} from './finance/auth'
import { forgetPersistedSession, getSupabaseClient } from './finance/client'
import { finishSignup, onSignupFinished } from './auth/finishSignup'
import { previewMember, PREVIEW_VOICE_IN } from './dev/previewMember'

// Lazy-load heavier sections (declared at module scope so they don't remount on each App render)
/**
 * Snake was the site's first feature and stayed an EAGER import while every other section became
 * lazy — so a 4,000-line game manager, its Supabase leaderboard client and the `bad-words` list
 * all rode in the main bundle that every visitor downloads, including the ones who never open it.
 * Both render sites are gated on `active === 'games'`, so there was nothing keeping it there.
 *
 * It is reached through the games room now, which lazies Snake and the playground separately
 * again — opening the menu must not download both of the things you did not pick.
 */
const GamesRoom = lazyRetry(
  () => import('./sections/GamesRoom'),
  (m) => m.GamesRoom,
)
const PaintRoom = lazyRetry(
  () => import('./sections/PaintRoom'),
  (m) => m.PaintRoom,
)
/**
 * ⚠️ THE SHELL'S OWN PIECES, fetched when they are wanted rather than in the first download.
 *
 * Every room was already lazy; what was left in the entry chunk was the shell, and much of the
 * shell renders nothing until somebody asks. Measured from the entry's sourcemap on 22 Dec 2026:
 * the appearance dialog with its palette editor, the keyboard help, the bug report, the contact
 * form, the music dock with the synth it polls, the corner pet with the stroke painter, and the
 * call dock with the call's chat. See docs/OPEN-DECISIONS.md §41 for the figures, and
 * src/components/ShellPiece.tsx for why each of these has a boundary of its own.
 *
 * The dialogs and the call dock are fetched on idle by `warm` below, so opening one is no slower
 * than it was; the music dock is asked for at first render, just after the first paint rather
 * than before it. scripts/boot-graph.test.mjs keeps all of them out of the entry.
 */
const ContactForm = lazyRetry(
  () => import('./sections/ContactForm'),
  (m) => m.ContactForm,
)
const AppearanceDialog = lazyRetry(
  () => import('./components/AppearanceDialog'),
  (m) => m.AppearanceDialog,
)
const WhatsHere = lazyRetry(
  () => import('./components/WhatsHere'),
  (m) => m.WhatsHere,
)
const BugReport = lazyRetry(
  () => import('./components/BugReport'),
  (m) => m.BugReport,
)
const AudioDock = lazyRetry(
  () => import('./audio/AudioDock'),
  (m) => m.AudioDock,
)
const SignIn = lazyRetry(
  () => import('./sections/SignIn'),
  (m) => m.SignIn,
)
const Investments = lazyRetry(
  () => import('./sections/Investments'),
  (m) => m.Investments,
)
const AccountSettings = lazyRetry(
  () => import('./sections/AccountSettings'),
  (m) => m.AccountSettings,
)
const Circuit = lazyRetry(
  () => import('./sections/Circuit'),
  (m) => m.Circuit,
)
// Generic window-manager (the Circuit's "canvas"), reused for the optional site-wide
// canvas mode that turns a page into draggable/resizable/minimizable windows.
const PageCanvas = lazyRetry(
  () => import('./circuit/ui/CircuitCanvas'),
  (m) => m.CircuitCanvas,
)
import type { CanvasPane, LaunchableWindow } from './circuit/ui/CircuitCanvas'
import { applyPalette, loadPalette } from './theme/customTheme'
import {
  applyMotionAttr,
  motionPreferenceStored,
  motionReduced,
  motionReducedBySystem,
  onMotionChange,
  setMotionReduced,
} from './ui/motion'
import {
  backdropOverride,
  isBackdropId,
  onBackdropOverrideChange,
  type BackdropId,
} from './profile/backdrops'
import { SiteBackdrop } from './profile/SiteBackdrop'
const AdminPanel = lazyRetry(
  () => import('./sections/AdminPanel'),
  (m) => m.AdminPanel,
)
/**
 * DEV-only workbench. The conditional wraps the dynamic import itself, not just the render:
 * `import.meta.env.DEV` is substituted with `false` at build time, so the whole branch — and the
 * chunk it would have pulled in — is eliminated rather than shipped as an orphan nobody fetches.
 */
const ProfileLookPreview = import.meta.env.DEV
  ? lazyRetry(
      () => import('./dev/ProfileLookPreview'),
      (m) => m.ProfileLookPreview,
    )
  : null
/** ⚠️ and a crowd needs a field to stand on before anybody can judge it — see SwarmPreview. */
const SwarmPreview = import.meta.env.DEV
  ? lazyRetry(
      () => import('./dev/SwarmPreview'),
      (m) => m.SwarmPreview,
    )
  : null

/** Same bargain again — the park cannot be walked at all without an account. See ParkPreview. */
const ParkPreview = import.meta.env.DEV
  ? lazyRetry(
      () => import('./dev/ParkPreview'),
      (m) => m.ParkPreview,
    )
  : null

/** The one-account path a family member takes — see the file header for why it needs a route. */
const InvestmentsMemberPreview = import.meta.env.DEV
  ? lazyRetry(
      () => import('./dev/InvestmentsMemberPreview'),
      (m) => m.InvestmentsMemberPreview,
    )
  : null
/**
 * The trade review, which no checker could see: it lives in ImportPanel and `#dev-admin` renders
 * that with no token, so its list was always empty. Same workbench reasoning as #dev-admin and
 * #dev-park — invented trades, the real component, and nothing here writes.
 */
const TradeReviewPreview = import.meta.env.DEV
  ? lazyRetry(
      () => import('./dev/TradeReviewPreview'),
      (m) => m.TradeReviewPreview,
    )
  : null
/**
 * The unknown-age notice, for the same reason again: it is empty on production by design, and
 * `#dev-admin` has no token, so the one surface that says "a member is invisible to everybody"
 * could not be looked at at all. It joins the #dev-admin bench rather than taking a hash of its
 * own, because that is where somebody would go looking for it.
 */
const AgeNoticePreview = import.meta.env.DEV
  ? lazyRetry(
      () => import('./dev/AgeNoticePreview'),
      (m) => m.AgeNoticePreview,
    )
  : null
/** Claiming a Circuit person, both halves, on the same bench and for the same reason (§19e). */
const CircuitClaimsPreview = import.meta.env.DEV
  ? lazyRetry(
      () => import('./dev/CircuitClaimsPreview'),
      (m) => m.CircuitClaimsPreview,
    )
  : null
const AcceptInvite = lazyRetry(
  () => import('./sections/AcceptInvite'),
  (m) => m.AcceptInvite,
)
const Profile = lazyRetry(
  () => import('./sections/Profile'),
  (m) => m.Profile,
)
const Ratings = lazyRetry(
  () => import('./sections/Ratings'),
  (m) => m.Ratings,
)
const ChatPage = lazyRetry(
  () => import('./sections/ChatPage'),
  (m) => m.ChatPage,
)

/**
 * The three newest rooms, which were eagerly imported while every room around them was lazy.
 *
 * Chronicle is the big one -- a day grid, a planner, goal arithmetic and its own Supabase client
 * -- and every visitor downloaded it, including the signed-out ones who cannot open it at all.
 * The feed and the pictures room are smaller but the same argument: both render sites for each
 * are gated on the active room, so nothing was keeping them in the entry chunk except the import.
 */
const Chronicle = lazyRetry(
  () => import('./sections/Chronicle'),
  (m) => m.Chronicle,
)
const FeedRoom = lazyRetry(
  () => import('./feed/FeedRoom'),
  (m) => m.FeedRoom,
)
const Pictures = lazyRetry(
  () => import('./pictures/Pictures'),
  (m) => m.Pictures,
)
const InstrumentRoom = lazyRetry(
  () => import('./sections/InstrumentRoom'),
  (m) => m.InstrumentRoom,
)
const AudioVisualizer = lazyRetry(
  () => import('./sections/AudioVisualizer'),
  (m) => m.AudioVisualizer,
)
const GpuLab = lazyRetry(
  () => import('./sections/GpuLab'),
  (m) => m.GpuLab,
)

if (import.meta.env.DEV) {
  import('./dev/supabaseDebug')
}

/**
 * What each page is called, for the browser tab and for the page's own <h1>.
 *
 * Both were missing. The tab title came from index.html and never changed, so every history
 * entry and bookmark read identically and a screen reader announced the same title after every
 * navigation. And only the home page had an <h1> at all — every other route's top heading was an
 * <h2>, so heading-based navigation found no page title to land on.
 */

// Every routable section — the single source of truth for hash validation (initial load +
// hashchange). Keep in sync with the Section type above; a missing entry silently routes home.

// Single source of truth for left/right section order (keyboard shortcuts and the nav).
// No longer drives a swipe gesture — see the note where that was removed.
// Home is the unified Evan Cook page (portfolio + about + projects). Circuit is featured
// as a project on Home and appears in nav only for signed-in members.
// 'invite' and 'admin' are not in the arrow-key order — accessed via direct link or nav only.

// ── optimistic boot: what the browser already knows about this user ──
// The persisted Supabase session is peeked synchronously (peekPersistedUserId) so a
// returning user boots signed-in on the very first paint instead of flashing "Sign in"
// until a network round-trip confirms. Same for the gated tabs: the last confirmed
// admin/finance flags are cached per user and re-verified in the background — see nav/flags.ts,
// which is also where a check that FAILED is told apart from one that answered.

// remembers whether this visitor chose canvas mode last time
const CANVAS_PREF = 'canvas_mode_v1'
/**
 * Dev-only preview of admin surfaces, read at MODULE LOAD.
 *
 * Reading it during render was too late: the router normalises an unrecognised hash on mount,
 * so `#dev-usage` had already been cleared by the time the component looked. Module scope runs
 * before React does.
 */
const DEV_PREVIEW = typeof window === 'undefined' ? '' : window.location.hash.replace(/^#dev-/, '')

/**
 * Every workbench, in one place, so a checker can ask instead of keeping its own copy.
 *
 * ⚠️ THESE SURFACES HAD NEVER BEEN SWEPT, and not because anybody decided not to.
 * `scripts/mobile-audit.js` walks the NAV — deliberately, since CLAUDE.md's rule about lists
 * that must be maintained by hand is what got it there — and a workbench is not in the nav.
 * Swept by hand at 375 on 6 Nov 2026 they hold about **440 controls between them**:
 * #dev-investments 159, #dev-profile 89, #dev-review 88, #dev-admin 62, #dev-usage 44. The
 * nav-walk's view of the same five rooms is ONE control, which is the Investments page's
 * signed-out state.
 *
 * ⚠️ AND A HASH CHANGE CANNOT REACH THEM, which is why the sweep cannot simply append these to
 * its room list. `DEV_PREVIEW` is read at module scope — it has to be, see above — so a
 * workbench needs a real page load, and a tool that walks rooms by setting `location.hash`
 * never triggers one. Reloading per bench is the caller's job; this list only says which exist.
 *
 * ⚠️ IT CANNOT DRIFT FROM THE RENDERING, because `scripts/dev-bench-sweep.test.mjs` reads the
 * `DEV_PREVIEW === '…'` comparisons out of this file and asserts they are exactly this set. A
 * list beside the thing it describes is the kind that goes quietly wrong; one a test compares
 * against its source cannot.
 */
const DEV_BENCHES = ['usage', 'admin', 'profile', 'review', 'park', 'swarm', 'investments'] as const

if (import.meta.env.DEV) {
  ;(window as unknown as { __devBenches?: readonly string[] }).__devBenches = DEV_BENCHES
}

export default function App() {
  // boot from the persisted session + last-confirmed flags (verified in the background)
  const [boot] = useState(() => {
    const uid = hasFinanceSupabaseEnv() ? peekPersistedUserId() : null
    return { uid, flags: uid ? readNavFlags(uid) : null }
  })
  const uidRef = useRef<string | null>(boot.uid)
  // DEV member preview (previewMember): render the signed-in UI with fake data, no login
  const [isFinanceAuthed, setIsFinanceAuthed] = useState(!!boot.uid || previewMember)
  const [isAdmin, setIsAdmin] = useState(boot.flags?.admin ?? false)
  /**
   * May this viewer edit the home page — used by BOTH the normal page and the canvas window, so
   * the two can never disagree about whether the editor exists.
   *
   * ⚠️ #dev-home turns it on without an admin session, the same workbench reasoning as
   * #dev-profile and #dev-admin: an admin-gated surface is one nobody can check while signed out,
   * so it would otherwise ship unverified. DEV only — the constant folds away in a production
   * build — and the server still decides who may actually publish, so this grants nothing.
   */
  // 'finance' feature flag for this account: null = still loading (don't redirect yet).
  // A cached true paints the tab immediately; a cached false stays "loading" so a
  // deep link to #investments can't be bounced before the server weighs in. A check that
  // FAILED is not the server weighing in, so it leaves this where it was (nav/flags.ts).
  const [canFinance, setCanFinance] = useState<boolean | null>(
    previewMember ? true : boot.flags?.finance ? true : null,
  )
  const [suspended, setSuspended] = useState(boot.flags?.suspended ?? false)

  /**
   * Who is looking, as far as the navigation cares — see nav/places.ts.
   *
   * ⚠️ Assembled ONCE and passed around, rather than each nav re-deriving it from five separate
   * pieces of state. Re-deriving is how the desktop strip and the phone came to disagree about
   * Paint: the same question answered in two places will eventually be answered two ways.
   */
  const viewer = useMemo(
    () => ({
      financeOn: hasFinanceSupabaseEnv(),
      authed: isFinanceAuthed,
      suspended,
      isAdmin,
      canFinance: canFinance === true,
    }),
    [isFinanceAuthed, suspended, isAdmin, canFinance],
  )
  /**
   * The room on screen. A member opening the bare address starts on Feed and everybody else on
   * the room the hash names (landingOf, §30a); nav/useLanding.ts puts that right if the stored
   * session turns out not to be what this first paint assumed, and `land` is the same choice
   * made straight after signing in — or the way back to the park or scrap link they came from (§98).
   *
   * ⚠️ BELOW `viewer` BECAUSE IT IS DECIDED BY IT. It used to be the first state in App, read
   * from the hash alone, when who was looking made no difference to where a visit began.
   */
  const [active, setActive] = useState<Section>(() => landingOf(window.location.hash, viewer))
  const land = useLanding(viewer, active, setActive)
  /** has nobody done anything here but open this room? — what lets it load the page again (below) */
  const justArrived = useJustArrived(active)
  /**
   * ⚠️ TIME ON THE SITE, RECORDED HERE BECAUSE THIS IS WHERE THE ROOM IS KNOWN. Asked for as the
   * online time and which module, which are one thing — see chronicle/useVisits. It writes
   * finished spans a heartbeat extends, so it never touches the single open-entry slot the
   * hand-started timer owns, and it stops counting the moment the tab is not being looked at.
   *
   * ⚠️ AND ONLY FOR A SIGNED-IN MEMBER. A visitor has no account to write to and nothing here
   * leaves the browser for one — the hook returns before any call when authed is false.
   */
  useVisits(SECTION_TITLES[active] ?? null, isFinanceAuthed)
  const [theme, setTheme] = useState<'light' | 'dark' | 'alt'>(() => {
    const saved = localStorage.getItem('theme') as 'light' | 'dark' | 'alt' | null
    if (saved) return saved
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark'
  })
  // Site-wide UI scale (the "+ / −" zoom in the banner). Applies to everything,
  // modals and overlays included, via CSS zoom. Persisted across sessions.
  // Range is deliberately modest. The old 0.5x-2.5x could push the layout past the edge of
  // a phone with no way to scroll to what fell off; text stays readable and everything still
  // fits across this range. Verified on a 375px screen at each step.
  const SCALE_MIN = 0.85
  const SCALE_MAX = 1.3
  const [uiScale, setUiScale] = useState<number>(() => {
    const s = parseFloat(localStorage.getItem('ui_scale') || '1')
    return Number.isFinite(s) ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, s)) : 1
  })
  useEffect(() => {
    localStorage.setItem('ui_scale', String(uiScale))
  }, [uiScale])
  const bumpScale = (d: number) =>
    setUiScale((s) => Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round((s + d) * 100) / 100)))
  // Optional canvas mode (desktop): turn the current page into draggable/resizable windows.
  /* one panel over the page, independent of canvas mode — see audio/floatingViz.ts */
  const vizFloating = useVizFloating()
  const [desktop, setDesktop] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 820,
  )
  // Canvas is opt-in, but it REMEMBERS: someone who likes it lands in it every visit,
  // while a first-timer still meets the plain page. Only an explicit toggle writes the
  // preference — the desktop-only auto-close below must not erase it on a phone.
  const [canvasOpen, setCanvasOpen] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.innerWidth >= 820 &&
      localStorage.getItem(CANVAS_PREF) === '1',
  )
  // windows the user pinned — they ride along onto every tab's canvas. In the merged
  // single-canvas model this doubles as "the open set": everything visible on the shared
  // canvas is, definitionally, persistent across navigation, so there's no more separate
  // "this tab's own transient panes" concept to track alongside it.
  const [pinned, setPinned] = useState<CanvasPane[]>([])
  // bumps whenever nav should bring a specific pane to the front of the shared canvas
  // (see the effect below) — same shape/mechanism Circuit already uses for "Log today"
  const [focusPane, setFocusPane] = useState<{ id: string; nonce: number } | null>(null)
  /**
   * Bumped on every nav click, INCLUDING a click on the tab you're already on — and on every
   * in-site link pressed through followHere, which is the same request from inside a page, and
   * on every goHere, which is that request made without the press (Paint's errand return, and
   * signing in from a friend's link).
   *
   * On the canvas, "go to Chat" means "pan the camera to the Chat window". Once you're on
   * Chat and have panned away, clicking Chat again is the obvious way back — but `active`
   * never changes, so nothing downstream re-ran and the click did nothing at all. This is the
   * signal that a navigation was REQUESTED, as opposed to the destination having changed.
   */
  const [navPing, setNavPing] = useState(0)
  const goTo = (s: Section) => {
    setActive(s)
    setNavPing((n) => n + 1)
  }
  /**
   * The Circuit's own sub-tab windows (Board/Log/Feed/...), reported up by <Circuit> itself
   * whenever what they'd render changes. Circuit stays mounted (see its render condition below)
   * whenever the shared canvas is on, even on a different page, specifically so these stay
   * available to open from anywhere — same as the 10 single-page windows already are, just
   * sourced from a component instead of a static factory since they need Circuit's own live
   * data (which circuit filter, which log entry, etc).
   */
  const [circuitCanvasPanes, setCircuitCanvasPanes] = useState<CanvasPane[]>([])
  const [circuitToolbar, setCircuitToolbar] = useState<ReactNode | null>(null)
  /**
   * The background behind the page: one setting, one answer.
   *
   * ⚠️ The ambient glow used to be its own on/off switch beside the backdrop picker, which meant
   * "what is behind the page" had two controls that could disagree — glow on AND waves on was
   * reachable, and drew two animated layers for one slot. Glow is an option in the list now.
   *
   * Migrated from ambient_v1 so nobody's existing choice is silently thrown away: the glow was
   * on by default and stays on unless they had turned it off, in which case they get None.
   */
  const [background, setBackground] = useState<BackdropId>(() => {
    if (typeof window === 'undefined') return 'glow'
    try {
      const saved = localStorage.getItem('background_v1')
      if (isBackdropId(saved)) return saved
      return localStorage.getItem('ambient_v1') === '0' ? 'none' : 'glow'
    } catch {
      return 'glow'
    }
  })
  const chooseBackground = (b: BackdropId) => {
    setBackground(b)
    try {
      localStorage.setItem('background_v1', b)
    } catch {
      /* private mode — applies for this visit */
    }
  }
  // what is actually drawn: a profile being viewed in its owner's look takes the layer over
  const [bgOverride, setBgOverride] = useState<BackdropId | null>(() => backdropOverride())
  useEffect(() => onBackdropOverrideChange(() => setBgOverride(backdropOverride())), [])
  const shownBackground = bgOverride ?? background
  /** click flair — same shape as the ambient glow: pure taste, remembered, on by default */
  const [sparksOn, setSparksOn] = useState(
    () => typeof window === 'undefined' || localStorage.getItem('click_fx_v1') !== '0',
  )
  const [sparksStyle, setSparksStyle] = useState<FxStyle>(() => {
    if (typeof window === 'undefined') return 'sparks'
    const v = localStorage.getItem('click_fx_style_v1')
    // A stored 'ripple'/'confetti'/'fireworks' from before those styles were reworked falls
    // through to the default rather than erroring — those ids just don't exist any more.
    return (FX_STYLES as string[]).includes(v ?? '') ? (v as FxStyle) : 'sparks'
  })
  /**
   * The pointer skin.
   *
   * ⚠️ Re-applied when the THEME changes, not only when the skin does. The cursor is drawn from
   * the live accent so it follows your palette like every other flair, and a data URI cannot read
   * a CSS variable — the image has to be rebuilt when the colour underneath it moves.
   */
  const [cursor, setCursor] = useState<CursorSkin>(() => {
    if (typeof window === 'undefined') return 'system'
    const v = localStorage.getItem('cursor_skin_v1')
    return isCursorSkin(v) ? v : 'system'
  })
  useEffect(() => installClickFx(), [])
  useEffect(() => installMouseTrail(), [])
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [bugOpen, setBugOpen] = useState(false)
  /* ⚠️ MOUNTED FROM THE FIRST OPEN ON, NOT ONLY WHILE OPEN. It renders null when closed rather
     than unmounting, which is what keeps a half-written report when it is closed and opened
     again; fetching it on first open must not quietly start throwing that draft away. */
  const [bugSeen, setBugSeen] = useState(false)
  if (bugOpen && !bugSeen) setBugSeen(true)
  /* held here so the cog AND the phone's bottom bar can open the same panel — see SettingsMenu */
  const [settingsOpen, setSettingsOpen] = useState(false)

  /**
   * Mouse trail — its own setting, alongside the click flair rather than inside it.
   *
   * They answer different questions: one is what a CLICK does, the other is what MOVING does,
   * and someone can reasonably want sparks on click and nothing following their cursor. Local
   * for now and not part of the published profile look — worth seeing which of these survive
   * being lived with before giving them a column.
   */
  const [trailStyle, setTrailStyleState] = useState<TrailStyle>(() => {
    try {
      const v = localStorage.getItem('mouse_trail_v1')
      return isTrailStyle(v) ? v : 'none'
    } catch {
      return 'none'
    }
  })
  useEffect(() => setTrailStyle(trailStyle), [trailStyle])
  const chooseTrail = (t: TrailStyle) => {
    setTrailStyleState(t)
    try {
      localStorage.setItem('mouse_trail_v1', t)
    } catch {
      /* private mode — applies for this visit */
    }
  }
  // Wake the call relay early: it sleeps when idle, and the first call of the day should not
  // be the one that pays for the cold start. One request, on load, then never again.
  useEffect(() => voiceSession.pingRelay(), [])

  useEffect(() => {
    setClickFxEnabled(sparksOn)
    try {
      localStorage.setItem('click_fx_v1', sparksOn ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [sparksOn])
  const toggleSparks = () => setSparksOn((v) => !v)
  useEffect(() => {
    setClickFxStyle(sparksStyle)
    try {
      localStorage.setItem('click_fx_style_v1', sparksStyle)
    } catch {
      /* ignore */
    }
  }, [sparksStyle])

  /**
   * The user's own palette, if they made one. Kept separate from `theme` rather than being a
   * fourth value of it: the palette is a set of inline custom properties on <html>, so it
   * layers over whichever built-in theme is selected instead of replacing the concept. That
   * also means everything downstream that reads `theme` — the ambient backdrop, Snake's
   * renderer watching the attribute — keeps working untouched.
   */
  const [customPalette, setCustomPalette] = useState(
    () => typeof window !== 'undefined' && localStorage.getItem('theme.custom.on') === '1',
  )
  // bumped by PalettePicker's 'yaya:palette' event — see the publish effect below for why
  const [paletteTick, setPaletteTick] = useState(0)

  /**
   * The pointer skin.
   *
   * ⚠️ Re-applied when the THEME changes, not only when the skin does. The cursor is drawn from
   * the live accent so it follows your palette like every other flair, and a data URI cannot read
   * a CSS variable — the image has to be rebuilt when the colour underneath it moves. It sits
   * here, below the palette state, for the same reason: the accent has to exist before it can be
   * read.
   */
  useEffect(() => {
    const accent =
      getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#22c55e'
    applyCursorSkin(cursor, accent)
    try {
      localStorage.setItem('cursor_skin_v1', cursor)
    } catch {
      /* private mode — it still applies for this visit */
    }
  }, [cursor, theme, customPalette, paletteTick])
  useEffect(() => {
    const onPalette = () => setPaletteTick((n) => n + 1)
    window.addEventListener('yaya:palette', onPalette)
    return () => window.removeEventListener('yaya:palette', onPalette)
  }, [])
  /**
   * ⚠️ paletteTick, AND THAT IS THE BUG THIS FILE ALREADY DESCRIBES ONE EFFECT DOWN.
   *
   * savePalette announces itself precisely because the palette lives in localStorage and not in
   * React state — see the note on it, which spells out the failure: "apply a look that differs
   * only in its palette, on the theme you are already using, and nothing in the effect's
   * dependencies changes". That was found and fixed for the effect that PUBLISHES the look to a
   * profile, and this one, which is the one that actually paints the page, was left on
   * [customPalette] alone.
   *
   * So going from one custom-palette look to another custom-palette look wrote the new colours,
   * told the profile about them, and did not put them on the screen: customPalette was already
   * true, so nothing here re-ran. The colours then appeared the moment anything else touched the
   * palette — opening the Colour tab, most often — which is exactly how it was reported.
   */
  useEffect(() => {
    try {
      localStorage.setItem('theme.custom.on', customPalette ? '1' : '0')
    } catch {
      /* ignore */
    }
    // Applying (and clearing) lives here so it survives a reload and so turning it off from
    // anywhere puts the built-in theme straight back.
    applyPalette(customPalette ? loadPalette() : null)
  }, [customPalette, paletteTick])

  /**
   * Publish the look you actually use, so your profile can wear it.
   *
   * Deliberately NOT a settings screen. Evan's ask was that a profile carry "the theme and flair
   * that they use for the site" — which is a thing you've already chosen, so asking you to choose
   * it a second time (and keep the two in step forever) would be the wrong shape entirely. This
   * mirrors the existing choices up whenever they change.
   *
   * `paletteTick` exists because the palette itself lives in localStorage, not in React state:
   * `customPalette` only says whether it's ON, so editing the colours while it's already on
   * changes nothing this effect can see. PalettePicker bumps the tick when it writes.
   */
  /**
   * ⚠️ NEVER ON THE FIRST RUN, AND THAT IS THE WHOLE OF THIS COMMENT.
   *
   * This mirrors your local choices up so your profile can wear them — but every one of those
   * choices lives in localStorage, which is per BROWSER. Open the site on a new phone, a second
   * laptop, or a private window, and the effect fired on mount with that machine's empty defaults
   * and published them: six hundred milliseconds after signing in, the look on your profile was
   * replaced by "dark, no palette, no flair, no backdrop", silently, having chosen nothing.
   *
   * The mount run carries no intention. Somebody arriving somewhere new has not expressed a
   * preference; they have merely loaded a page. Only a CHANGE is a decision, so only a change
   * publishes — which also means a plain reload on your usual machine stops writing a row that
   * already said the same thing.
   */
  /**
   * ⚠️ AND NEVER WITHOUT A SESSION TO WRITE IT TO. `isFinanceAuthed` is not that question:
   * previewMember turns it on with no token at all, so the dev member harness fired this at the
   * production database on every page load and took a 401 back — noise in the console that sat
   * next to the Cloudflare beacon's CORS failure, which is genuinely harmless, and so nearly got
   * dismissed as more of the same. The uid is what the row would belong to, so the uid is the gate;
   * it is also cleared the moment a dead token is confirmed, which the optimistic flag is not.
   *
   * ⚠️ AND THE FIRST-RUN GUARD WAS A REF, WHICH IS NOT A FIRST-RUN GUARD. A ref survives
   * StrictMode's dev remount, so the second mount found it already set and published: measured as
   * two runs of this effect with nothing changed between them, `already: false` then `already:
   * true`, one write per load. The mount run carries no intention (above) — and neither does a
   * remount, nor a reload, so what is remembered here is the LOOK rather than the fact of having
   * run. Same uid and same look means there is nothing to say. A signed-in dev load would have
   * published this browser's defaults over a real profile, which is the bug the note above
   * describes; production builds do not double-mount, so the live site never had it.
   */
  /**
   * ⚠️ AND A PUBLISH THAT FAILED WAS LOST. The look was recorded as published before the write and
   * the write's result was ignored, so a dropped connection left the profile on the old look with
   * nothing anywhere to retry it — not this page, and not a reload. The decisions now live in
   * profile/lookPublish.ts: what the profile is known to hold is recorded only when a write LANDS,
   * a failed one is retried with a bounded backoff, and a look chosen here stays owed in
   * localStorage until it lands, so the next change or the next load finishes it.
   */
  const lookMemo = useRef<LookMemo | null>(null)
  useEffect(() => {
    /* the harness writes nothing real, the way every chronicle writer guards itself — see
       chronicle/cloud.ts, where the module that writes asks rather than each of its callers */
    if (previewMember) return
    const uid = uidRef.current
    if (!isFinanceAuthed || !uid) return
    const look = {
      p_theme: theme,
      p_palette: customPalette ? loadPalette() : null,
      p_flair: sparksOn ? sparksStyle : null,
      p_backdrop: background === 'none' ? null : background,
    }
    const sig = lookSig(look)
    const intent = readLookIntent()
    const plan = planLook(lookMemo.current, intent, uid, sig)
    lookMemo.current = plan.memo
    if (plan.forgetIntent) forgetLookIntent(uid)
    if (!plan.publish && !plan.verify) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const giveUp = (error: unknown) =>
      console.warn('[profile] your look did not reach your profile: ' + errText(error))
    const attempt = (n: number) => {
      if (!live) return
      if (lookMemo.current) lookMemo.current = lookSending(lookMemo.current, uid)
      void getSupabaseClient()
        .rpc('set_my_profile_look', look)
        .then(
          ({ error, status }) => ({ error, status }),
          (e: unknown) => ({ error: e ?? 'failed', status: 0 }),
        )
        .then(({ error, status }) => {
          /* a newer run owns the look now — it sends its own, and reads its own answer. But a
             write that LANDED is still paid: left owed, a later load would send it again */
          if (!live) {
            if (!error) forgetLookIntent(uid, sig)
            return
          }
          if (!error) {
            if (lookMemo.current) lookMemo.current = lookLanded(lookMemo.current, uid, sig)
            forgetLookIntent(uid, sig)
            return
          }
          if (lookRefused({ status })) {
            forgetLookIntent(uid, sig)
            giveUp(error)
            return
          }
          const wait = lookRetryIn(n, { status })
          /* out of tries: the look stays owed, and the next change or load sends it */
          if (wait === null) giveUp(error)
          else timer = setTimeout(() => attempt(n + 1), wait)
        })
    }
    if (plan.verify && intent) {
      /**
       * ⚠️ A LOOK OWED FROM AN EARLIER VISIT IS CHECKED BEFORE IT IS SENT. In between, a newer one
       * may have been chosen on another device; replayed blind, the older look overwrote it. So
       * the profile is read first and the newest choice wins — see replayVerdict.
       */
      void getSupabaseClient()
        .from('profiles')
        .select('look_theme, look_palette, look_flair, look_backdrop')
        .eq('user_id', uid)
        .maybeSingle()
        .then(
          ({ data, error }) => (error || !data ? undefined : profileLookSig(data)),
          () => undefined,
        )
        .then((now) => {
          if (!live) return
          const verdict = replayVerdict(intent, now)
          if (verdict === 'send') return attempt(0)
          if (verdict === 'landed') {
            if (lookMemo.current) lookMemo.current = lookLanded(lookMemo.current, uid, sig)
            forgetLookIntent(uid, sig)
          } else if (verdict === 'superseded' && now !== undefined) {
            /* the profile holds a newer look: that is what it is known to have now */
            lookMemo.current = { uid, sent: now }
            forgetLookIntent(uid, sig)
          }
          /* 'wait': the profile could not be read — still owed, for the next change or load */
        })
      return () => {
        live = false
        clearTimeout(timer)
      }
    }
    /* chosen now: remember the version it was chosen over, so a later replay can check it */
    keepLookIntent({ uid, look: sig, base: plan.memo.sent })
    // dragging a colour picker shouldn't be one write per frame
    timer = setTimeout(() => attempt(0), 600)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [isFinanceAuthed, theme, customPalette, paletteTick, sparksOn, sparksStyle, background])

  /**
   * Reduce motion, as a site setting.
   *
   * Effective = the OS asked, or you asked here. Kept in state as well as on <html> so the cog
   * can show it, and re-read on change because the OS half can flip while the tab is open —
   * someone turning the system setting on mid-visit is asking for it to stop NOW.
   */
  const [motionOff, setMotionOff] = useState(() => motionReduced())
  useEffect(() => {
    applyMotionAttr()
    return onMotionChange(() => setMotionOff(motionReduced()))
  }, [])

  /* who the cog menu greets, and the handle every "your page" link is built from — see useMe */
  const { me, failed: meFailed, retry: retryMe, renamed: meRenamed } = useMe(isFinanceAuthed)
  // ANY mounted canvas (home's or the Circuit's own) announces itself; the global zoom
  // is suspended while one is up — CSS zoom fights the fixed full-screen surface and
  // used to push a "full screen" window past the viewport (scroll to see it all).
  const [canvasMounted, setCanvasMounted] = useState(false)
  const notifications = useNotifications(isFinanceAuthed || previewMember)

  /**
   * Who is in a call, anywhere you can see — subscribed ONCE, here, for the whole site.
   *
   * It used to live inside Chat, which meant the only way to find out somebody was calling
   * you was to already be looking at the conversation. It can't simply be subscribed in both
   * places either: realtime-js dedupes channels by topic, so a second `vp:<room>` isn't a
   * second channel, and whichever consumer unmounts first tears down the other's
   * subscription. One owner, handed down to everything that needs it.
   */
  const voice = useVoiceSession()
  const livePresence = useVoicePresence(
    previewMember ? [] : notifications.rooms.map((r) => r.id),
    /* the key the call joined with — the issued id in a Lounge call, never the account id, which
       every Lounge member could read off the channel (see callName.ts) */
    presenceKeyInCall(voice, peekPersistedUserId()),
    /* the name the call joined with — the Lounge name in a Lounge call, never the full real name,
       which every Lounge member's room list and bell would show (see callName.ts) */
    presenceNameInCall(voice, me.name ?? 'Someone'),
    // the room the CALL is in, which is not necessarily the one on screen — you can browse
    // other conversations, or other pages entirely, without leaving the call
    voice.inCall ? voice.roomId : null,
  )
  const voiceIn = previewMember ? PREVIEW_VOICE_IN : livePresence
  /**
   * "Someone is in a call you can join" as a bell notice.
   *
   * Built here rather than inside useNotifications because it's live presence, not something
   * fetched: it appears and disappears on its own, so it must NOT be silenced by the bell's
   * seen-marker the way an activity notice is. A call you're already in is left out — you
   * don't need telling about the room you're sitting in.
   */
  const liveCalls = notifications.rooms.filter(
    (r) => (voiceIn[r.id]?.length ?? 0) > 0 && !(voice.inCall && voice.roomId === r.id),
  )
  /** room id -> which sound it deserves, so the ring effect never has to read the copy */
  const callKinds: Record<string, 'ring' | 'joined'> = Object.fromEntries(
    liveCalls.map((r) => ['call-' + r.id, r.kind === 'dm' ? 'ring' : 'joined']),
  )
  const callNotices: Notice[] = liveCalls.map((r) => {
    const who = voiceIn[r.id]
    return {
      id: 'call-' + r.id,
      kind: 'call' as const,
      // a DM has exactly one other person in it, so it really is them calling YOU
      text: r.kind === 'dm' ? `${who[0]} is calling you` : `${who.length} in the call in ${r.name}`,
      detail: who.join(', '),
      href: '#chat?room=' + r.id,
    }
  })
  const withCalls = {
    ...notifications,
    items: [...callNotices, ...notifications.items],
    total: notifications.total + callNotices.length,
  }

  /**
   * Make a noise when a call STARTS being joinable — the rising edge only.
   *
   * callNotices is derived every render from live presence, so reacting to its contents would
   * ring on every re-render for as long as anyone stayed in the room. Keyed on room id in a ref:
   * a room rings once when it appears and can only ring again after it has gone quiet.
   *
   * A DM gets the phone-like ring because that is someone calling YOU; a group call gets one
   * soft note, because "three people are chatting in General" is news, not a summons.
   */
  const rangFor = useRef<Set<string>>(new Set())
  useEffect(() => armRingtone(), [])
  // one idle watch for the whole app, so "away" happens on its own after a few quiet
  // minutes rather than only when somebody remembers to set it
  useEffect(() => startIdleWatch(), [])
  useEffect(() => {
    const live = new Set(callNotices.map((n) => n.id))
    for (const n of callNotices) {
      if (rangFor.current.has(n.id)) continue
      rangFor.current.add(n.id)
      playCallSound(callKinds[n.id] ?? 'joined')
    }
    // forget rooms that emptied, so the next call there rings again
    for (const id of [...rangFor.current]) if (!live.has(id)) rangFor.current.delete(id)
    // callNotices is rebuilt each render; its ids are the stable part
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callNotices.map((n) => n.id).join('|')])

  // Drives the root font-size (see index.css). Canvas mode opts out: it positions windows
  // in its own coordinate space and a scaled root fights it.
  useEffect(() => {
    document.documentElement.style.setProperty(
      '--ui-scale',
      String(canvasOpen || canvasMounted ? 1 : uiScale),
    )
  }, [uiScale, canvasOpen, canvasMounted])
  useEffect(() => {
    const onCanvas = (e: Event) => setCanvasMounted(!!(e as CustomEvent).detail)
    window.addEventListener('yaya:canvas', onCanvas)
    return () => window.removeEventListener('yaya:canvas', onCanvas)
  }, [])
  useEffect(() => {
    const onResize = () => setDesktop(window.innerWidth >= 820)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  // Canvas is desktop-only, but that's enforced where it RENDERS (canvasOpen && desktop)
  // — never by flipping the state. Auto-closing on !desktop kicked Evan out of canvas
  // when dragging the browser between monitors (the drag fires transient resizes); now a
  // narrow moment just renders the normal page and canvas is still there on the far side.
  // Prefetch every lazy section once the first page has settled — clicking a new tab
  // used to pay its chunk fetch right then (the "small load times" on each first visit).
  // Now the code is already in the browser and navigation is instant.
  useEffect(() => {
    /**
     * ⚠️ ONLY WHAT THIS VISITOR COULD ACTUALLY OPEN. It used to fetch all seven for everybody, so
     * a signed-out stranger reading the home page downloaded the admin console and the family
     * investments module — pages they cannot reach and would be refused by the server anyway.
     * Measured on a plain home-page load: 22 files and 124kB of javascript, of which AdminPanel
     * and Investments were 30kB nobody in that state can use.
     *
     * Circuit and Sign in stay unconditional on purpose: the Circuit has a public demo and is the
     * first thing the home page invites you into, and signing in is where a visitor most often
     * goes next.
     */
    const warm = () => {
      void import('./sections/SignIn')
      void import('./sections/Circuit')
      void import('./sections/Profile')
      /* the shell's dialogs, so the first one opened is as quick as it was when they were eager */
      void import('./components/AppearanceDialog')
      void import('./components/WhatsHere')
      void import('./components/BugReport')
      /* and the call dock for anybody who can be in a call, so it is cached before one starts */
      if (isFinanceAuthed) void import('./voice/CallDock')
      if (desktop) void import('./circuit/ui/CircuitCanvas')
      if (isFinanceAuthed) void import('./sections/AccountSettings')
      if (isAdmin) void import('./sections/AdminPanel')
      if (canFinance) void import('./sections/Investments')
    }
    /**
     * ⚠️ Not at all on a metered or slow connection. Prefetching spends someone else's data on a
     * guess about where they are going next, which is a fine trade on wifi and a rude one on a
     * phone plan that is nearly out.
     */
    const link = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection
    if (link?.saveData || /(^|-)2g$/.test(link?.effectiveType ?? '')) return
    if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 4000 })
    else setTimeout(warm, 1500)
  }, [desktop, isFinanceAuthed, isAdmin, canFinance])
  const liveRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  /**
   * Whether a game currently owns the keyboard.
   *
   * ⚠️ ONE BOOLEAN, SEVERAL WRITERS, AND THAT IS ONLY SAFE BECAUSE ONE OF THEM IS EVER
   * MOUNTED. The snake and the pets playground both raise this, and both of their mounts are
   * gated on `active` being their own section — so the two can never be on screen together and
   * cannot take the flag from each other. If a third game ever arrives that can be open ALONGSIDE
   * another, this stops working the moment it unmounts: its cleanup sets false and quietly takes
   * the arrow keys off whoever else was using them. Count the claims at that point rather than
   * storing the last thing anybody said.
   */
  const [gameHasControl, setGameHasControl] = useState(false)
  // True while Snake is connected to a multiplayer room. Toggling canvas re-mounts the
  // section, which drops the socket mid-round — and a round's results live only in the
  // ws-server's memory until every participant finishes, so leaving can cost the whole
  // room its scores. Canvas is a nice-to-have; a live match isn't ours to interrupt.
  const [snakeLive, setSnakeLive] = useState(false)
  // Keep banner persistent; auto-hide disabled for reliability
  const [showTop, setShowTop] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [buildInfo] = useState(() => {
    const env = (import.meta as unknown as { env?: Record<string, string> }).env
    const ver = env?.VITE_APP_VERSION || ''
    return ver ? `build ${ver}` : ''
  })

  // Finance nav gating: show Investments only when Supabase is configured AND a user is signed in.
  useEffect(() => {
    // DEV member preview: skip all real-auth resolution — stay the forced signed-in member
    if (previewMember) {
      noteLibraryArrival('here') // and no library is coming, so no room waits for one
      return
    }
    if (!hasFinanceSupabaseEnv()) {
      setIsFinanceAuthed(false)
      return
    }
    let alive = true

    // Admin = the server's source of truth (is_admin() → admin_users), so the client
    // never disagrees with the security-definer RPCs the Admin panel calls. Each check
    // also refreshes the per-user cache the next boot paints from. Feature flags: only show
    // Investments if the 'finance' feature is on for this account. Account status: an admin
    // can pause (suspend) a member's access.
    /* ⚠️ A check that FAILED changes nothing — not the state, not the stored flag — so a blip
       can neither hide Admin/Investments nor reopen a paused member's UI. It is asked again on
       the next sign-in event. See nav/flags.ts. */
    async function check(key: FlagKey, fn: string, set: (v: boolean) => void) {
      const res = await getSupabaseClient().rpc(fn)
      if (!alive) return
      const uid = uidRef.current
      const settled = settleNavFlag(uid ? readNavFlags(uid) : null, uid ?? '', key, res)
      if (!settled) return
      set(settled.value)
      if (uid) storeNavFlags(settled.flags)
    }
    const onSignedIn = () => {
      /* what one account would not take is nothing to do with a DIFFERENT one; both callers set
         uidRef first. Nothing is forgotten on sign-out — see noteAccount in library/notKept.ts */
      if (uidRef.current) {
        noteAccount(uidRef.current)
        renamedAccount(uidRef.current)
      }
      void check('admin', 'is_admin', setIsAdmin)
      void check('finance', 'my_features', setCanFinance)
      void check('suspended', 'my_account', setSuspended)
    }
    const onSignedOut = () => {
      uidRef.current = null
      setIsAdmin(false)
      setCanFinance(null)
      setSuspended(false)
      try {
        localStorage.removeItem(NAV_FLAGS_KEY)
      } catch {
        /* ignore */
      }
    }

    // The auth library emits transient null-session events while a token refresh is in
    // flight (cold loads, returning to the tab) — treating those as sign-outs is what
    // flashed "Sign in"/read-only at signed-in users. Only an EXPLICIT sign-out (or a
    // null session with no persisted token left) may flip the UI to signed-out.
    const confirmSignedOut = () => {
      if (peekPersistedUserId()) return // refresh in flight — events will settle it
      uidRef.current = null
      setIsFinanceAuthed(false)
      onSignedOut()
    }

    /**
     * Landing from a password-reset email.
     *
     * ⚠️ AFTER readLiveSession, never before and never from an auth EVENT. supabase-js takes the
     * tokens out of the URL asynchronously and finishes by doing `window.location.hash = ''` — a
     * route set before that lands is wiped by it, and the reader ends up on the home page holding
     * a working session and no idea why. readLiveSession awaits that same initialisation, so by
     * the time it answers the address bar has settled and the hash is ours to set.
     */
    const landReset = (signedIn: boolean) => {
      if (!cameFromPasswordReset()) return
      forgetResetMark()
      /* ⚠️ No session means the link was already spent — expired, or opened by the mail
         provider's link scanner before the person got to it. Sign in says so and offers a fresh
         one, which is an answer; the home page is not. */
      setActive(signedIn ? 'account-settings' : 'signin')
    }

    /**
     * The library follows the account, once there is one.
     *
     * ⚠️ AFTER the session is confirmed, not on the optimistic boot: syncing on a token that
     * turns out to be dead would push nothing, pull nothing, and log a permission error on every
     * cold load. And once per sign-in rather than on a timer — the watcher below keeps it level
     * after that, so a second sweep would only re-ask a question already answered.
     */
    let stopWatch: (() => void) | null = null
    /**
     * ⚠️ THE GUARD HAS TO BE SET BEFORE THE FIRST await, AND IT WAS SET AFTER THE LAST ONE.
     * This read `if (stopWatch) return`, and `stopWatch` is only assigned once the dynamic
     * import AND the whole sync have finished. Both callers below fire within milliseconds of
     * each other — `readLiveSession` resolving, and `onAuthStateChange` for the initial session
     * and again after a token refresh — so all of them read null, all of them passed, and the
     * library synced three times on every page load.
     *
     * ⚠️ IT WAS COSTING MEGABYTES WHEN THIS WAS WRITTEN, and the figure has since moved — which
     * is why the DECISION is recorded here rather than the number that justified it. At the time
     * `syncLibrary` called `library_list`, which returns every row's whole body: **2,187,984
     * bytes** a call on the largest account, so three calls was about 6.5 MB of Supabase egress
     * per page load. It was also why the same refusal appeared three times in the console, and
     * the likeliest reason an occasional `library_list` came back 500.
     *
     * The sync asks for an index now and fetches only missing bodies — about 6.8 kB for a
     * returning browser — so the saving here is far smaller than it was. Syncing once is still
     * right: a page load has one library, and two sweeps of it answer the same question twice.
     *
     * A boolean set synchronously is the whole fix. It is deliberately not reset on failure.
     *
     * ⚠️ AND IT IS NOT RESET ON SIGN-OUT EITHER, whatever this note used to say. It claimed "the
     * effect tears down and re-runs on sign-out", and this effect has no dependencies, so it runs
     * once per page load and `startedSync` stays true until the next one. So a member who signs
     * out and back in within one visit gets no second sync, and something kept while they were
     * out — which the watcher saw while it was nobody's to send — reaches the account on the next
     * load's sync instead (that path is the one src/draw/paintNote.test.ts models). Resetting it
     * here is not a one-line change: the watcher still running from the first sign-in takes a second
     * sync's pulls for things the person did. It reads what the account has first now, so it no
     * longer sends them back (measured 2 Dec 2026, it did), but it asks about every one.
     */
    let startedSync = false
    const startLibrarySync = () => {
      /* both callers set uidRef first; whose account this is decides whose outbox is sent */
      const uid = uidRef.current
      if (!uid) return
      /* before the guard: a second account in one visit gets no sync, and is to be told so */
      noteLibraryAccount(uid)
      if (startedSync) return
      startedSync = true
      void import('./library/cloud')
        .then(async (m) => {
          /**
           * ⚠️ THE RESULT IS READ NOW. This was a bare `await m.syncLibrary()`, and the function
           * returned null on failure, so a library that would not sync did so in total silence —
           * a 500 in the network tab with nothing anywhere saying what had not happened.
           *
           * ⚠️ AND THE CONSOLE IS NO LONGER THE ONLY PLACE. This note said a refusal had "no
           * screen it belongs on", and three pictures were refused on every load for weeks with
           * nobody told. An item the account does not have is said beside the item now — the
           * sync writes library/notKept.ts, Paint's gallery and the Account page read it — and
           * the account's own sentence is kept here for whoever is looking for the reason.
           */
          const sync = await m.syncLibrary(uid, () => uidRef.current)
          noteLibraryArrival(sync.why ? 'failed' : 'here')
          if (sync.why) console.warn('[library] nothing synced: ' + sync.why)
          else if (sync.refused.length) {
            console.warn(
              '[library] the account would not take ' + sync.refused.length + ' of your items:',
              sync.refused.map((r) => `${r.kind} "${r.name}" — ${r.why}`),
            )
          }
          if (sync.tooBig.length) {
            console.warn(
              '[library] too big for the account, so not sent — still in this browser:',
              sync.tooBig.map((r) => `${r.kind} "${r.name}"`),
            )
          }
          /* asked on every pass: sign-out does not stop the watcher, and a change is owed to
             whoever was signed in when it happened (library/outbox.ts). What the sync was
             refused waits in it, to be asked again when a delete makes room.

             ⚠️ AND IT STARTS WHETHER OR NOT THE SYNC READ ANYTHING. Not starting it would keep a
             save from ever leaving; it is safe because nothing is sent over the account's copy
             without that copy being read (library/cloud.ts sendOwed). */
          stopWatch = m.watchLibrary(() => uidRef.current, { uid, ...sync })
        })
        .catch(() => {
          /* the migration is not in yet, or the network is not there: the local stores are
             untouched either way, which is the state everything worked in before this existed */
          noteLibraryArrival('failed')
        })
    }

    // reads the stored session, refreshing it if it has expired — confirms the optimistic boot
    void readLiveSession()
      .then(({ user: u, dead }) => {
        if (!alive) return
        if (u) {
          uidRef.current = u.id
          setIsFinanceAuthed(true)
          onSignedIn()
          landReset(true)
          startLibrarySync()
        } else {
          /**
           * ⚠️ THROW THE DEAD TOKEN AWAY, or this comes back on every single load.
           *
           * getSession() has ALREADY awaited whatever refresh was in flight, so a null here is
           * not the transient kind the listener above has to tolerate — it is the refresh having
           * finished and produced nothing. But supabase-js leaves the `sb-<ref>-auth-token` blob
           * in localStorage when a refresh token is rejected, and peekPersistedUserId() counts a
           * blob with any refresh token at all as a signed-in member. So the next load booted
           * optimistically signed-in all over again, and whether you got the page or
           * "permission denied for function get_my_portfolio" came down to which resolved first:
           * this check, or the gated fetch the page had already started. A coin flip, every
           * time, with no way out of it — the UI offered no sign-in because as far as it knew
           * you already were.
           *
           * ⚠️ Only on this branch, and only when the server actually REFUSED us (`dead`). A
           * refresh that failed because the network was not there leaves the token alone, or a
           * member opening the site on a train would be logged out for good and unable to sign
           * back in. confirmSignedOut() is also reached from auth EVENTS, where a null session
           * really can be a refresh mid-flight, and clearing there is what used to flash
           * "Sign in" at signed-in members.
           */
          if (dead) forgetPersistedSession()
          confirmSignedOut()
          landReset(false)
        }
      })
      .catch(() => {
        if (!alive) return
        confirmSignedOut()
        landReset(false)
      })

    const { data } = onAuthStateChange((event, session) => {
      if (session?.user) {
        uidRef.current = session.user.id
        setIsFinanceAuthed(true)
        onSignedIn()
        startLibrarySync()
        /* joining with an invite while email confirmation is on finishes here, on the first
           sign-in after confirming; anybody with nothing pending costs nothing */
        void finishSignup(getSupabaseClient(), session.user)
      } else if (event === 'SIGNED_OUT') {
        /* the profile page's writers are per session (profile/pageWriterLive.ts) */
        dropWriters()
        uidRef.current = null
        setIsFinanceAuthed(false)
        onSignedOut()
      }
      // other null-session events (INITIAL_SESSION mid-refresh etc.) change nothing
    })
    /* ⚠️ AND THE FLAGS ARE ASKED AGAIN ONCE JOINING IS FINISHED. The sign-in above asks them at the
       moment it starts the run, before `complete_member_signup` has written the role, so a family
       invitee hears `my_features` say no finance. What used to put that right was a side effect:
       the run clears its note with `auth.updateUser`, whose USER_UPDATED is another session event.
       That call's failure is swallowed, and then nothing asked again until the next sign-in event.
       This asks on the run's own word instead, as useMe does for the profile. */
    const offSignup = onSignupFinished((id) => {
      if (id === uidRef.current) onSignedIn()
    })
    return () => {
      alive = false
      data.subscription.unsubscribe()
      offSignup()
      stopWatch?.()
    }
  }, [])
  // Keep CSS var --nav-h in sync with the actual nav height (drives content offset + anchor
  // scroll-margin). Reads on the next frame so it measures the settled layout, not a
  // mid-resize/mid-reflow height — that lag briefly left a gap/overlap under the bar.
  useEffect(() => {
    const el = navRef.current
    if (!el) return
    let raf = 0
    const apply = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const h = el.offsetHeight
        if (h > 0) document.documentElement.style.setProperty('--nav-h', h + 'px')
      })
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(el)
    window.addEventListener('resize', apply)
    // the nav grows a few px when the web font swaps in — re-measure once that lands so the
    // reserved offset matches (otherwise the bar overlaps the first line of content)
    document.fonts?.ready.then(apply).catch(() => undefined)
    // settle insurance: catch any late layout shift (font swap, slow device, async
    // viewport settle) that a single observer callback can miss
    const t1 = setTimeout(apply, 250)
    const t2 = setTimeout(apply, 900)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(t1)
      clearTimeout(t2)
      ro.disconnect()
      window.removeEventListener('resize', apply)
    }
  }, [])
  // Ensure theme applies at the root so body/background use the same tokens
  useEffect(() => {
    /**
     * `custom` on purpose, and it must match the value on the wrapper div below.
     *
     * `data-theme` lives on BOTH <html> and a div inside body, and each `[data-theme='…']`
     * block re-declares all 21 tokens. The div is the closer ancestor, so its values won for
     * the entire visible tree — which meant the custom palette, written as inline properties on
     * <html>, reached almost nothing. Measured: `--bg` was the custom colour at <html> and the
     * light theme's #ffffff two elements down.
     *
     * Naming it something no stylesheet block matches means nothing re-declares the tokens
     * below <html>, so the inline values inherit the whole way down.
     */
    document.documentElement.setAttribute('data-theme', customPalette ? 'custom' : theme)
    // Update theme-color meta to match current theme background
    const meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null
    if (meta) {
      const styles = getComputedStyle(document.documentElement)
      const bg =
        styles.getPropertyValue('--bg').trim() || (theme === 'light' ? '#ffffff' : '#0b0f19')
      meta.setAttribute('content', bg)
    }
    // `customPalette` is in here so the phone's browser chrome follows a custom background too.
    // It reads the COMPUTED --bg, which already accounts for the inline palette — the dependency
    // is only needed to re-run it, since switching palette doesn't change `theme`.
  }, [theme, customPalette])
  // Log build info for quick verification
  useEffect(() => {
    if (import.meta.env.DEV && buildInfo) console.log(`%c${buildInfo}`, 'color:#22c55e')
  }, [buildInfo])
  // Scroll to top when changing sections.
  // Deliberately scrolls the window to absolute zero rather than scrolling an element into
  // view: the old target sat below body's padding-top (nav height, plus the safe-area inset
  // on a notched phone), and a smooth animation could also land short when a lazy-loaded
  // section resolved and shifted the layout mid-scroll — either way you arrived a little
  // way down the page. Position zero can't drift, and an instant jump reads as a new page
  // rather than a scroll you didn't ask for.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [active])

  // Read hash when it changes (deep links + back/forward)
  /* ⚠️ sectionOf, NOT landingOf, and it has to be. A bare address only arrives here by Back to
     the entry a visit began on, or from supabase-js clearing a sign-in link's tokens. Back is
     somebody asking for the page they were on, not for a fresh landing; and the sign-in link is
     useLanding's to put right, once the session it carried has actually arrived. */
  useEffect(() => {
    const onHash = () => setActive(sectionOf(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  /* ⚠️ and a link that was PRESSED goes where a nav tab goes — on the canvas the address bar
     only names the last section pressed, so a link into it changes nothing `active` can see,
     and navPing is the only thing that pans to its window or reopens a closed one. See
     followHere, and goHere for the same move made without a press. goTo only calls setters, so
     the one it closed over first is as good as any. */
  useEffect(() => whenFollowed(goTo), [])

  // Announce section and sync hash when active changes
  useEffect(() => {
    // The real page name, not a capitalised route id — this is read aloud, and "Signin" and
    // "Account-settings" are not words. SECTION_TITLES already holds what each page is called
    // for the tab title and its <h1>, so all three now agree.
    if (liveRef.current) liveRef.current.textContent = `Section: ${SECTION_TITLES[active]}`
    const raw = (window.location.hash || '#').replace('#', '')
    const [base, query] = raw.split('?')
    if (base !== active) {
      /**
       * ⚠️ AN ALIAS KEEPS ITS QUERY, and this is the first time that has had to be true. The
       * old line here asked whether base and active were BOTH 'snake' inside a branch that only
       * runs when they differ — dead code, and harmlessly so, because a `#snake?room=` link
       * matched its own section and the hash was never touched. `#snake` now normalises to
       * `#games`, so this rewrite does fire on exactly those links, and dropping `?room=` here
       * would turn every challenge message ever posted into a link to the menu.
       */
      const suffix = SECTION_ALIASES[base] === active && query ? `?${query}` : ''
      window.location.hash = active + suffix
    }
  }, [active])

  // Hard-gate finance sections: if a user deep-links to them while signed out,
  // redirect to Sign in (when finance is configured).
  useEffect(() => {
    const financeConfigured = hasFinanceSupabaseEnv()

    // account-settings/admin require a login; investments falls back to a public
    // demo when signed out, so it isn't bounced to sign-in.
    if (
      financeConfigured &&
      (active === 'account-settings' || active === 'admin') &&
      !isFinanceAuthed
    ) {
      setActive('signin')
      return
    }
    // A suspended account loses access to all member areas (nav/places.ts says which).
    const away = suspendedAway(active, { suspended })
    if (away) {
      setActive(away)
      return
    }
    // Investments also requires the 'finance' feature. Only redirect once we KNOW
    // it's off (canFinance === false); while loading (null) we wait.
    if (financeConfigured && active === 'investments' && isFinanceAuthed && canFinance === false) {
      setActive('home')
      return
    }

    /* ⚠️ THE ONE "AFTER SIGNING IN" THERE IS, and it is a landing rather than a step (§30a): a
       member goes where the bare address would take them, Feed, and `#signin` is REPLACED. It
       used to push `#home`, so Back from home went to `#signin` and this sent you forward again —
       a Back button that could never get past the sign-in page. The other doors into an account
       keep their own rooms: a reset link lands on Account (landReset above), and a new member's
       invite page offers its own two. Somebody who came to sign in from a park or scrap link goes
       back to that link instead (§98), which `land` reads off the sign-in page's address. */
    if (financeConfigured && active === 'signin' && isFinanceAuthed) {
      land()
    }
  }, [active, isFinanceAuthed, canFinance, suspended, land])

  /**
   * Arrow keys move between sections.
   *
   * There were number keys too — 1-5 jumped straight to a section. Removed: the map was written
   * when there were five tabs and never grew with chat, ratings, people or profile, and it
   * renumbered itself depending on whether you were signed in and whether you had Investments,
   * so the same key went somewhere different for different people and for the same person on
   * different days. Nobody was reaching for them on purpose; the only time they fired was by
   * accident, and an accident that teleports you off the page you were reading is worse than
   * no shortcut at all.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      /* a field keeps its own keys — a <select> included, which moves its option as the arrow
         key's DEFAULT action, so `defaultPrevented` below cannot catch it (see nav/typing.ts) */
      if (isTypingTarget(e.target as HTMLElement | null) || e.altKey || e.ctrlKey || e.metaKey)
        return
      /**
       * ⚠️ AND NOT IF SOMETHING HAS ALREADY ANSWERED IT. This listener is on WINDOW, so a
       * component that handles an arrow key has to remember `stopPropagation` or the key does
       * its own job AND walks the viewer off the page — measured on the chronicle window strip,
       * where ArrowRight moved the tab and then left the room, four presses taking #chronicle →
       * #investments → #account-settings → #games. Both handlers that existed before that did
       * remember (see the pinned pointer in AudioVisualizer and the block arranger in
       * ProfileBlocks, each with a comment about it), which is the tell that this is a trap to
       * be remembered rather than one nobody can fall into. Asking here makes `preventDefault`
       * alone enough, and changes nothing for a handler that already stops the event.
       *
       * And not from behind the bug report, which covers the page. It keeps the keys pressed in
       * it; this is for one pressed after a press on its words, which leaves the focus on nothing.
       */
      if (e.defaultPrevented || bugOpen) return
      const key = e.key
      // Arrow navigation across sections — but never while a game has control.
      // The game can live anywhere now (its page, or a pinned canvas window over any
      // tab), so the guard follows the GAME, not the page.
      //
      // ⚠️ AND IT IS NO LONGER ONLY THE SNAKE, which is why this stopped being called
      // snakeHasControl. A pet being walked about a platformer wants the arrow keys for exactly
      // the same reason, and found out the hard way: a stray letter while playing navigated the
      // room out from under the creature being steered.
      const allowPageNav = !gameHasControl
      if (allowPageNav) {
        /* the same list the nav strip and the launcher draw, in their order — a group's rooms
           are next to each other in it, so the arrows walk into Trackers and out the other side,
           then on to the ⚙ menu's places at the end (§30b) */
        const order = navFor(viewer).map((p) => p.id)
        const idx = order.indexOf(active)
        if (key === 'ArrowLeft' && idx > 0) {
          setActive(order[idx - 1])
          e.preventDefault()
        }
        if (key === 'ArrowRight' && idx < order.length - 1) {
          setActive(order[idx + 1])
          e.preventDefault()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    /* ⚠️ `viewer` rather than the five flags it is made of — it is memoised on exactly those,
       so naming it once keeps this list honest and stops it drifting from what navFor reads */
  }, [active, bugOpen, gameHasControl, viewer])

  // Keep the tab in step with the route. Home keeps the full descriptive title (it is what gets
  // shared and indexed); everywhere else is prefixed so history and bookmarks are told apart.
  useEffect(() => {
    document.title = active === 'home' ? site.title : `${SECTION_TITLES[active]} · ${site.name}`
  }, [active])

  /**
   * Move focus to the new page when the route changes.
   *
   * Without this, navigating left focus on the nav link you clicked — measured: #contact and
   * #home both kept it there, #circuit dropped it to <body>. Either way a keyboard or
   * screen-reader user was never taken to the content they asked for; they had to Tab back
   * across the whole header to reach it, with no announcement that the page had changed.
   * <main> already carried tabIndex={-1} for the skip link, so it was always the right target.
   *
   * ⚠️ Skips the FIRST render. Stealing focus on load fights deep links and is startling when
   * nobody navigated. And it yields to sections that focus something themselves — Snake's
   * canvas has autoFocus — by checking first whether focus already landed inside the content.
   */
  const prevActive = useRef<Section | null>(null)
  useEffect(() => {
    const prev = prevActive.current
    prevActive.current = active
    /**
     * ⚠️ Compares the PREVIOUS route rather than tracking "have I run before".
     *
     * A boolean first-render flag looks equivalent and isn't: StrictMode double-invokes
     * effects in development, so the first run sets the flag and the second sails straight
     * past it and steals focus on arrival. Measured — a fresh load of #circuit put focus on
     * <main> before the visitor had done anything.
     *
     * Comparing values is immune to being run twice: the second invocation sees prev ===
     * active and does nothing, while a real navigation still differs.
     */
    if (prev === null || prev === active) return
    // Synchronous on purpose. React applies a child's autoFocus during commit, which is
    // BEFORE passive effects run — so by now Snake's canvas has already taken focus and the
    // check below sees it. Deferring a frame to "let autoFocus win" was solving a race that
    // does not exist, and requestAnimationFrame does not fire at all while the tab is hidden.
    const main = document.getElementById('content')
    /* ⚠️ AND NOT OUT OF A DIALOG THAT IS STILL OPEN. A phone's Back changes the room under a bug
       report, and taking the focus put the keyboard away in the middle of a word. */
    if (!main || dialogIsOpen() || main.contains(document.activeElement)) return
    main.focus({ preventScroll: true })
  }, [active])

  // Apply reveal-on-scroll to tagged elements
  // canvas exit re-mounts the page's sections without changing tabs — they need a
  // fresh reveal pass too, or they mount opacity-0 and stay invisible
  useReveal('.reveal', `${active}:${canvasOpen}`)

  /**
   * Chat is pinned to the viewport with nothing to scroll, but a touch-drag still
   * rubber-banded the whole document — which reads as "it scrolls a little when it
   * shouldn't". Measuring found no overflow anywhere (html 0, body 0, no inner scroller), so
   * it's overscroll bounce rather than content.
   *
   * Done here rather than in CSS because the bounce belongs to the document element, and
   * `data-page` lives on a div inside body — a descendant selector can't reach up to <html>.
   * Scoped to chat so the rest of the site keeps pull-to-refresh.
   *
   * ⚠️ THROUGH THE SHARED COUNT now that Paint turns it off too — see useNoPullToRefresh for why
   * two owners each restoring "the old value" leave the page in the wrong state.
   */
  useNoPullToRefresh(active === 'chat')

  /**
   * Keep the message box above the on-screen keyboard.
   *
   * The chat panel is `position: fixed`, which anchors it to the LAYOUT viewport — and the
   * keyboard doesn't shrink that. So the panel keeps its full height, the keyboard slides up
   * over the bottom of it, and the composer you were about to type into is behind the keys.
   *
   * `visualViewport` is the part actually visible, so its height plus offset against the
   * window height is the keyboard's inset. Published as a CSS var the chat rule adds to its
   * own bottom. Guarded at 80px so a URL bar hiding or a rotation doesn't count as a keyboard.
   */
  useEffect(() => {
    const vv = window.visualViewport
    if (active !== 'chat' || !vv) return
    const el = document.documentElement
    const apply = () => {
      const inset = window.innerHeight - vv.height - vv.offsetTop
      el.style.setProperty('--kb', inset > 80 ? `${Math.round(inset)}px` : '0px')
    }
    apply()
    vv.addEventListener('resize', apply)
    vv.addEventListener('scroll', apply)
    return () => {
      vv.removeEventListener('resize', apply)
      vv.removeEventListener('scroll', apply)
      el.style.removeProperty('--kb')
    }
  }, [active])

  // REMOVED: swipe-to-change-page.
  //
  // It was tuned hard against false positives — flick distance, vertical drift, duration,
  // and exemptions for canvases, charts, form fields and horizontal scrollers. None of that
  // was enough: Evan only ever triggered it by accident, and it moved the page out from
  // under whatever he was doing. The bottom bar and launcher made it redundant anyway, so
  // the gesture was pure downside.
  //
  // Note this was a WINDOW-level listener, which is why it could fire over almost anything.
  // Swipe still works where it's asked for and scoped to an element: Snake's controls, the
  // nav link strip, the sub-tab strips.

  // Keep where you are visible in the top bar on section change: the room's own link, or the ▾
  // of the group it is under. The selector lives beside the strip's markup — see STRIP_HERE for
  // what happened while it lived here. A ⚙ menu place has nothing on the strip to show.
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(STRIP_HERE)
    el?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [active])

  /* co-presence: empty unless you are sharing your own pointer, which is the whole
     reciprocity rule — you do not get to watch where people go without being seen */
  const whoIsWhere = usePartyHere()

  // Back-to-top visibility on scroll
  useEffect(() => {
    // Only touch state when the answer actually changes. This fires on every scroll
    // frame, and on a phone that's the frame budget scrolling is already competing for.
    let shown = window.scrollY > 200
    setShowTop(shown)
    const onScroll = () => {
      const next = window.scrollY > 200
      if (next !== shown) {
        shown = next
        setShowTop(next)
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  /**
   * Keyboard help overlay: open with '?' or Shift+/, close with Escape.
   *
   * ⚠️ NOT WHILE A GAME HAS THE KEYBOARD, and this was not theoretical: `/` is player two's heavy
   * attack in a scrap, so on a shared keyboard the second player's punch button opened a help
   * panel over the fight. The arrow keys had the same problem one guard further along — the
   * lesson is that `gameHasControl` has to cover EVERY global shortcut, not just the one that
   * happened to be found first.
   *
   * ⚠️ ESCAPE STILL CLOSES IT, whatever has control. A modal you can open and not close is worse
   * than the collision this is fixing.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ignore while typing in a field, a dropdown or anything contenteditable
      if (isTypingTarget(e.target as HTMLElement | null)) return
      if (e.key === 'Escape' && helpOpen) {
        setHelpOpen(false)
        return
      }
      if (gameHasControl || bugOpen) return
      if ((e.key === '?' || (e.key === '/' && e.shiftKey)) && !helpOpen) {
        setHelpOpen(true)
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bugOpen, helpOpen, gameHasControl])

  // (Auto-hide removed)

  // ── canvas on every tab ──
  // Home shows as several panes at once on the shared canvas; the Circuit still has its own
  // separate canvas for now (folding it into this one is the next step). Every other content
  // tab floats as a single window. signin / invite (auth flows) don't get canvas -- invite
  // never has.
  // NOTE: this list, canvasTitleFor and singleCanvasNode below must all gain an entry
  // together, and the section's normal render must be guarded with !sharedCanvasShowing or it
  // draws twice. chat/ratings/people/profile arrived with the mobile restructure and were
  // missed here, so the canvas button did nothing on them.
  /**
   * Pages that have nothing to show a signed-out visitor but a sign-in prompt. Kept next to
   * singleCanvasTabs because the two have to be read together — see the launcher filter below.
   */
  const MEMBER_ONLY_TABS: Section[] = ['account-settings', 'chat', 'ratings', 'profile']
  const singleCanvasTabs: Section[] = [
    'investments',
    'account-settings',
    'games',
    'visualizer',
    'instrument',
    'paint',
    'lab',
    'contact',
    'admin',
    'signin',
    'chat',
    'ratings',
    'profile',
  ]
  const canvasCapable =
    (active === 'home' || active === 'circuit' || singleCanvasTabs.includes(active)) &&
    // …except Snake while a multiplayer room is connected — see snakeLive above.
    !(active === 'games' && snakeLive)
  /**
   * True whenever the ONE shared canvas is covering the normal page for whatever `active`
   * currently is — every page except `invite`, which was never canvas-capable at all. Replaces
   * the old per-page `inGenericCanvas` now that there's a single instance instead of three:
   * Home used to get its own dedicated mount, Circuit had a wholly separate canvas of its own,
   * and every other single-window page unmounted-and-remounted a fresh one on every tab switch.
   */
  const sharedCanvasShowing =
    desktop &&
    canvasOpen &&
    (active === 'home' || active === 'circuit' || singleCanvasTabs.includes(active))
  const canvasTitleFor: Partial<Record<Section, string>> = {
    investments: '📈 Investments',
    'account-settings': '👤 Account',
    games: '🎮 Games',
    visualizer: '🌈 Visualiser',
    instrument: '🎹 Instrument',
    paint: '🎨 Paint',
    lab: '🧪 Lab',
    contact: '✉️ Contact',
    admin: '🛠️ Admin',
    signin: '🔑 Sign in',
    chat: '💬 Chat',
    ratings: '📝 Ratings',
    profile: '🧑 Profile',
  }
  /**
   * The inner content for a single-window tab (mirrors the section body).
   *
   * Takes the section rather than reading `active`, which is what lets a window be summoned
   * from anywhere. Building a workspace used to mean visiting every tab in turn and pinning
   * each one, purely because this function could only ever build the tab you were already on.
   */
  const canvasNodeFor = (sec: Section) => {
    switch (sec) {
      case 'investments':
        return isFinanceAuthed && canFinance === true ? (
          <Investments />
        ) : !isFinanceAuthed ? (
          <Investments demo />
        ) : (
          <p className="muted">Investments aren’t enabled for your account.</p>
        )
      case 'account-settings':
        return isFinanceAuthed ? (
          <AccountSettings
            canFinance={canFinance === true}
            username={me.username}
            /* a rename on that page: the handle it confirmed is yours from now — see useMe */
            onRenamed={meRenamed}
          />
        ) : (
          <p className="muted">Sign in to manage your account.</p>
        )
      case 'games':
        return (
          <GamesRoom
            onControlChange={setGameHasControl}
            onLiveChange={setSnakeLive}
            autoFocus
            authed={isFinanceAuthed}
          />
        )
      case 'visualizer':
        return <AudioVisualizer />
      case 'instrument':
        return <InstrumentRoom inCanvas username={me.username} />
      case 'paint':
        return <PaintRoom viewer={viewer} />
      case 'lab':
        return <GpuLab viewer={viewer} />
      case 'contact':
        return <ContactForm />
      case 'admin':
        return isAdmin ? <AdminPanel /> : <p className="muted">Admin access required.</p>
      case 'signin':
        return <SignIn />
      case 'chat':
        return <ChatPage authed={isFinanceAuthed || previewMember} voiceIn={voiceIn} />
      case 'ratings':
        return <Ratings authed={isFinanceAuthed || previewMember} />
      case 'pictures':
        return <Pictures authed={isFinanceAuthed || previewMember} />
      case 'feed':
        return <FeedRoom authed={isFinanceAuthed || previewMember} />
      case 'chronicle':
        /* ⚠️ previewMember like its neighbours, so the dev harness can open a members-only room —
           see dev/previewMember.ts, and the note on Circuit's own authed prop */
        return <Chronicle authed={isFinanceAuthed || previewMember} />
      case 'profile':
        return <Profile authed={isFinanceAuthed} />
      default:
        return null
    }
  }
  // one launcher for the whole site; canvas state lives here and persists across tabs
  // every explicit open/exit is a preference — the auto-close on narrow viewports isn't
  const setCanvasChoice = (open: boolean) => {
    setCanvasOpen(open)
    try {
      localStorage.setItem(CANVAS_PREF, open ? '1' : '0')
    } catch {
      /* ignore quota / private mode */
    }
  }
  const toggleCanvas = () => setCanvasChoice(!canvasOpen)
  /**
   * Whether the Circuit section is mounted at all — on its own tab, or because the canvas is
   * hosting its panes. ⚠️ NOT a test of whether the canvas overlay is up: that is
   * sharedCanvasShowing, which also requires canvasOpen. Confusing the two meant the background
   * layer was skipped on the Circuit tab with the canvas CLOSED, where nothing else draws it.
   */
  const circuitMounted = active === 'circuit' || (canvasOpen && desktop)

  // one navigator for the mobile bar/launcher — sets the hash (with an optional Circuit
  // sub-tab) and the active section, matching how the nav links move around
  const go = (section: Section, tab?: string) => {
    window.location.hash = tab ? `#${section}?tab=${tab}` : `#${section}`
    setActive(section)
  }
  /**
   * Choosing a theme, everywhere.
   *
   * ⚠️ THE THREE PLACES THAT CHANGE THE THEME USED TO EACH CARRY THIS RULE, and one of them
   * carried only half of it: the appearance dialog was handed the raw setState, so a theme picked
   * there looked right and was gone on the next reload. A rule kept in three copies is a rule that
   * will be wrong in one of them, so there is now one copy and the call sites pass it along.
   *
   * Asking for a built-in theme means you want that theme. The custom palette is inline styles on
   * <html>, so leaving it on would win and the choice would appear to do nothing.
   */
  const chooseTheme = (next: 'light' | 'dark' | 'alt') => {
    setTheme(next)
    try {
      localStorage.setItem('theme', next)
    } catch {
      /* private mode: it holds for this visit */
    }
    if (customPalette) setCustomPalette(false)
  }

  /**
   * ⚠️ How anything else applies a look. The setters live here, so the registry in ui/looks.ts is
   * handed the one function that knows how, rather than every surface being handed the fourteen
   * callbacks it would otherwise need — see registerLookApplier for the argument.
   *
   * ⚠️ REGISTERED ONCE, THROUGH A REF. These setters are rebuilt on every render, so depending on
   * them re-ran this effect — unregistering and re-registering the applier — on every render of
   * the whole app. It worked, because the last registration wins, but it is churn on every
   * keystroke anywhere, and four lint warnings saying so. The ref is reassigned each render
   * instead: the registration is stable and what it calls is always current.
   */
  const applyRef = useRef<(l: Look) => void>(() => {})
  applyRef.current = (l) =>
    applyLook(l, {
      onTheme: chooseTheme,
      onCustomPalette: setCustomPalette,
      onBackground: chooseBackground,
      sparksOn,
      onToggleSparks: toggleSparks,
      onSparksStyle: setSparksStyle,
      onTrailStyle: chooseTrail,
      setCursor,
    })
  useEffect(() => registerLookApplier((l) => applyRef.current(l)), [])

  // Pinned windows follow you across tabs. We keep the pane OBJECTS (not just ids) so a
  // window pinned on one tab can still render on another after its own page unmounted —
  // the node re-mounts and reads the same live store.
  const pinnedIds = pinned.map((p) => p.id)
  const togglePin = (pane: CanvasPane) =>
    setPinned((prev) =>
      prev.some((p) => p.id === pane.id) ? prev.filter((p) => p.id !== pane.id) : [...prev, pane],
    )
  /**
   * Page windows have their content rebuilt EVERY RENDER rather than kept from the moment they
   * were opened.
   *
   * A pane carries a React ELEMENT, so a window opened while signed out held
   * `<ChatPage authed={false} />` for good: sign in, and every one of those windows still said
   * "Sign in to…" while the header showed you already had. Home's cards and the Circuit's panes
   * are handed back fresh by the pages that own them (refreshPinned below); nothing owned these,
   * because the page they came from had unmounted. Same element type in the same position, so
   * React updates props rather than remounting — whatever is on screen keeps its state.
   */
  const livePanes = pinned.map((p) =>
    singleCanvasTabs.includes(p.id as Section) ? { ...p, node: canvasNodeFor(p.id as Section) } : p,
  )

  /** this tab's panes plus any pinned ones it doesn't already own */
  // A tab's own panes are rebuilt every render, but pinned copies are frozen at pin time —
  // so the page that owns them hands back fresh ones when what they render changes.
  const refreshPinned = (fresh: CanvasPane[]) =>
    setPinned((prev) => prev.map((p) => fresh.find((f) => f.id === p.id) ?? p))

  /**
   * Every window that can go on the canvas, for the launcher. Built from the same list and the
   * same node factory the tabs use, so a window can never appear here and fail to open.
   */
  const launchableWindows = (): LaunchableWindow[] => [
    // The Circuit's own sub-tabs, reported by <Circuit> itself (see circuitCanvasPanes above) --
    // always included now, not just while active === 'circuit'. Circuit stays mounted whenever
    // the shared canvas is on specifically so this list stays populated from anywhere.
    ...circuitCanvasPanes.map((p) => ({ id: p.id, title: p.title, group: 'The Circuit' })),
    // Home's cards are windows in their own right — they were missing from the first pass, so
    // the one page that is ALREADY several windows was the one you couldn't compose from.
    ...homePanes().map((p) => ({
      id: p.id,
      title: p.title,
      group: 'Home',
    })),
    ...singleCanvasTabs
      .filter((sec) =>
        sec === 'admin'
          ? isAdmin
          : sec === 'signin'
            ? !isFinanceAuthed
            : /**
               * Member pages are hidden from signed-out visitors, the same way the nav hides
               * them. They were all listed, so opening the canvas signed out revealed the whole
               * members area as a row of windows whose only content was "sign in to…". Nothing
               * leaked — but the launcher and the nav disagreeing about what exists is the bug,
               * and a window that can only turn you away is not worth offering.
               *
               * Investments stays: signed out it shows the sample dashboard, which is a real
               * thing to look at rather than a locked door.
               */
              MEMBER_ONLY_TABS.includes(sec)
              ? isFinanceAuthed || previewMember
              : true,
      )
      .map((sec) => ({
        id: sec,
        title: canvasTitleFor[sec] ?? sec,
        group: 'Pages',
        // Snake holds a live relay connection; floating a second copy mid-round is the one
        // case the canvas has always refused, so the launcher refuses it in the same words.
        // (No more "this tab" disabled reason: on the one shared canvas, closing the page
        // you're nominally "on" is just closing a window, same as any other.)
        disabled: sec === 'games' && snakeLive ? 'in a live round' : undefined,
      })),
  ]

  /** Toggle a window on the canvas from the launcher — the same pin the title bar toggles. */
  const toggleWindow = (id: string) => {
    const existing = pinned.find((p) => p.id === id)
    if (existing) {
      togglePin(existing)
      return
    }
    const home = id.startsWith('home:') ? homePanes().find((p) => p.id === id) : null
    if (home) {
      togglePin(home)
      return
    }
    const circuitPane = circuitCanvasPanes.find((p) => p.id === id)
    if (circuitPane) {
      togglePin(circuitPane)
      return
    }
    const sec = id as Section
    togglePin({ id, title: canvasTitleFor[sec] ?? id, node: canvasNodeFor(sec) })
  }

  /** Ensure a specific pane is open (adding it if it wasn't) and bring it to front. Nav uses
   * this for "go to this page"; Circuit uses the same function (passed down as a prop) for its
   * own "open Board" / "Log today" moments, so there's one add-and-focus behaviour, not two. */
  const openAndFocus = (pane: CanvasPane) => {
    setPinned((prev) => (prev.some((p) => p.id === pane.id) ? prev : [...prev, pane]))
    setFocusPane({ id: pane.id, nonce: Date.now() })
  }

  /**
   * Somebody's profile as a window of its own, one per person.
   *
   * ⚠️ keyed by username, NOT the single 'profile' id the nav uses. That one window
   * follows the hash, and the hash can only ever name one person — so opening a second profile
   * through it just changed the first, which is why several profiles side by side were
   * impossible. These are pinned to their person and ignore the hash entirely (see Profile's
   * `username` prop).
   *
   * Dropping the same person twice focuses the window they already have rather than stacking a
   * duplicate on it: two identical windows is a bug, not a feature.
   */
  const openProfileWindow = (username: string) => {
    const u = username.trim()
    if (!u) return
    openAndFocus({
      id: 'profile:' + u.toLowerCase(),
      title: '🧑 @' + u,
      node: <Profile authed={isFinanceAuthed} username={u} />,
    })
  }

  /**
   * Is this dragged link one of ours, pointing at a profile?
   *
   * Same-origin only. A link dragged in from another site could carry any fragment at all, and
   * "#profile?u=" in someone else's URL means nothing here — treating it as an instruction to
   * open a window would be taking direction from a stranger's page.
   */
  const profileFromUrl = (url: string): string | null => {
    try {
      const abs = new URL(url, window.location.href)
      if (abs.origin !== window.location.origin) return null
      const hash = abs.hash.replace(/^#/, '')
      if (!hash.startsWith('profile')) return null
      return new URLSearchParams(hash.split('?')[1] ?? '').get('u')
    } catch {
      return null
    }
  }

  /**
   * Nav's remaining job on the shared canvas: clicking a link (or a deep link landing) opens
   * that page's window if it isn't already there, and brings it to front either way. This is
   * what makes nav still mean something once the Windows menu can open anything from anywhere
   * — nav is the fast path for the pages people actually navigate to; the Windows menu is the
   * full catalog + search for everything else.
   *
   * Circuit is excluded — it drives its own "open Board" moment internally (see
   * onOpenCanvasPane below), since it needs its OWN pane data, which isn't ready here the first
   * frame Circuit mounts. `invite` is excluded because it was never canvas-capable at all.
   */
  useEffect(() => {
    if (!desktop || !canvasOpen) return
    if (active === 'circuit' || active === 'invite') return
    if (active === 'home') {
      const fresh = homePanes()
      setPinned((prev) => {
        const missing = fresh.filter((p) => !prev.some((x) => x.id === p.id))
        return missing.length ? [...prev, ...missing] : prev
      })
      setFocusPane({ id: 'home:hero', nonce: Date.now() })
    } else if (singleCanvasTabs.includes(active)) {
      openAndFocus({
        id: active,
        title: canvasTitleFor[active] ?? active,
        node: canvasNodeFor(active),
      })
    }
    // navPing is in here so re-clicking the tab you're already on pans back to its window;
    // homePanes/canvasNodeFor/canvasTitleFor are recreated every render and deliberately left out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, desktop, canvasOpen, navPing])

  return (
    <div data-theme={customPalette ? 'custom' : theme} data-page={active}>
      {/* the effective name, not the built-in one: this prop exists only to re-read the CSS
          vars when they change, and a palette switch changes them without changing `theme` */}
      <AmbientBackdrop
        section={active}
        theme={customPalette ? 'custom' : theme}
        enabled={shownBackground === 'glow' && !sharedCanvasShowing}
      />
      {/**
       * ⚠️ Not while the canvas is up, because the canvas draws its own copy INSIDE its surface.
       * The canvas overlay paints an opaque ground at z-index 50, so this fixed layer would be
       * invisible behind it AND still simulating — two loops for one visible result, which is
       * the thing the whole budget exists to prevent.
       */}
      {!sharedCanvasShowing && <SiteBackdrop id={shownBackground} />}
      {/* One dialog for colour, background, click and trail. Rendered at app level rather than
          inside the cog: the cog CLOSES when it opens, and a dialog owned by a component that has
          just unmounted itself is a dialog that closes with it. */}
      {/* reachable from every page, so a bug can be reported where it happened */}
      {bugSeen && (
        <ShellPiece failed={bugOpen ? <DidNotLoad onClose={() => setBugOpen(false)} /> : null}>
          <BugReport open={bugOpen} onClose={() => setBugOpen(false)} />
        </ShellPiece>
      )}
      {appearanceOpen && (
        <ShellPiece failed={<DidNotLoad onClose={() => setAppearanceOpen(false)} />}>
          <AppearanceDialog
            onClose={() => setAppearanceOpen(false)}
            controls={{
              theme,
              onTheme: chooseTheme,
              customPalette,
              onCustomPalette: setCustomPalette,
              background,
              onBackground: chooseBackground,
              sparksOn,
              onToggleSparks: toggleSparks,
              cursor,
              setCursor,
              sparksStyle,
              onSparksStyle: setSparksStyle,
              trailStyle,
              onTrailStyle: chooseTrail,
            }}
          />
        </ShellPiece>
      )}
      {/* A call outlives the screen it started on, so its controls and its audio live at app
          level — otherwise you'd navigate away and be stuck in a call you can't hear or end. */}
      {/* Being here is a property of the person, not of the page — see PresenceBeacon, and the
          call dock directly below for the same argument about a call. Renders nothing. */}
      <PresenceBeacon />
      <CallDockGate isAdmin={isAdmin} />
      {/* Over everything, drawing nothing until you turn pointer sharing on — see party.ts for
          why that toggle is off by default and why it does not persist. */}
      <PartyCursors />
      {/* ⚠️ At app level because a pet that vanished when you changed room would not be following
          you anywhere. Renders nothing at all until somebody says yes in the Minions room, which is
          the same shape as PartyCursors above and for the same reason: this one is over every
          page on the site, including other people's. */}
      <PetCompanionGate />
      <RenamedNote />
      {/* Sits with the call dock for the same reason it exists: the sound outlives the page that
          started it, so its handle has to live above the pages. */}
      <ShellPiece>
        <AudioDock onOpen={() => goTo('visualizer')} />
      </ShellPiece>
      <ShareStage />
      <a href="#content" className="skip-link">
        Skip to content
      </a>
      <a href="#games" className="skip-link">
        Skip to games
      </a>
      <nav className={'nav'} aria-label="Primary" ref={navRef}>
        <div className="container nav-inner">
          <a className="brand" href="#home" aria-label="Home">
            {site.name}
          </a>
          <div className="nav-right">
            {/**
             * ⚠️ ONE LIST, not a run of hand-written links. There were twelve of these, each
             * carrying its own copy of "who may see this" — and the phone's launcher carried a
             * thirteenth list of its own, which is how Paint ended up on the desktop and
             * nowhere else. Both navs now render whatever nav/places.ts says this viewer gets,
             * so a room cannot exist in one and not the other. The strip groups them (§30b);
             * the places it leaves out are on the ⚙ menu below, from the same list.
             */}
            <NavStrip places={navFor(viewer)} active={active} onGo={goTo} whoIsWhere={whoIsWhere} />
            {(isFinanceAuthed || previewMember) && !suspended && (
              <NotificationBell notifications={withCalls} />
            )}
            <SettingsMenu
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              theme={theme}
              onTheme={chooseTheme}
              uiScale={uiScale}
              onScale={(d) => (d === 0 ? setUiScale(1) : bumpScale(d))}
              canvasOpen={canvasOpen}
              onToggleCanvas={toggleCanvas}
              canvasCapable={canvasCapable}
              canvasReason={
                active === 'games' && snakeLive
                  ? 'Not while you’re in a multiplayer room — switching would drop you from the round'
                  : undefined
              }
              desktop={desktop}
              authed={hasFinanceSupabaseEnv() && isFinanceAuthed}
              isAdmin={isAdmin}
              motionOff={motionOff}
              motionBySystem={motionReducedBySystem()}
              onToggleMotion={() => setMotionReduced(!motionPreferenceStored())}
              customPalette={customPalette}
              name={me.name}
              email={me.email}
              onAppearance={() => setAppearanceOpen(true)}
              onReportBug={() => setBugOpen(true)}
              elsewhere={menuFor(viewer)}
              onGo={goTo}
              onProfile={
                me.username
                  ? () => {
                      window.location.hash = '#profile?u=' + encodeURIComponent(me.username!)
                      goTo('profile')
                    }
                  : undefined
              }
              profileFailed={meFailed ? { retry: retryMe } : undefined}
              onSignIn={() => goTo('signin')}
              onSignOut={() => {
                void signOut().catch(() => {
                  /* ignore */
                })
              }}
            />
          </div>
        </div>
      </nav>
      {/* canvas mode has its own per-window scaling; the global zoom fights its fixed
          full-screen surface (footer teleporting on big zoom), so suspend it while it's on */}
      <main
        id="content"
        className="container"
        tabIndex={-1}
        style={{
          // The footer below carries the clearance for the fixed bottom bar now, so main
          // only needs normal breathing room — it used to add its own 74px on top, which
          // stacked into a large dead gap between the content and the footer.
          paddingBottom: !desktop ? '1rem' : 'env(safe-area-inset-bottom)',
        }}
      >
        {/**
         * The page-level net.
         *
         * ⚠️ INSIDE the shell, not around it. A boundary wrapping the whole app means one
         * broken page ends the call and stops the music, because CallDock and AudioDock sit above
         * <main> exactly so they can outlive the page you started them on. Down here, a page that
         * throws takes only itself, and everything you had running keeps running.
         *
         * ⚠️ Keyed on `active` so navigating somewhere else clears it. React keeps a boundary
         * tripped until it is reset, so without this a single bad page would stay broken behind
         * every tab you clicked afterwards.
         *
         * ⚠️ `mayStartOver` IS THE ONE WAY A PAGE HERE RELOADS WITHOUT BEING ASKED: a room that a
         * deploy has taken away, for somebody who has only just come in. The call is asked about
         * by name as well as by hand, because it is the one thing nobody forgives losing.
         */}
        <ErrorBoundary
          resetKey={active}
          scoped
          mayStartOver={() => !voice.inCall && !voice.joining && justArrived()}
        >
          {/* The page's heading, for anyone navigating by headings. Home already renders a real
            visible <h1>, so adding one here would give that route two. Everywhere else the top
            heading is an <h2> and there was no <h1> at all. Visually hidden rather than shown:
            the visible design already names the page, and this is about the accessibility tree
            rather than the layout. */}
          {active !== 'home' && <h1 className="sr-only">{SECTION_TITLES[active]}</h1>}
          {suspended && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                padding: '0.7rem 1rem',
                marginBottom: '1rem',
                borderRadius: 12,
                background: 'rgba(244,107,107,0.1)',
                border: '1px solid rgba(244,107,107,0.4)',
                fontSize: '0.92rem',
              }}
            >
              <span style={{ fontSize: '1.1rem' }}>⏸</span>
              <span>
                <strong>Your member access is paused.</strong>{' '}
                <span className="muted">
                  You can still browse the site — reach out to Evan to restore access.
                </span>
              </span>
            </div>
          )}
          {/**
           * Dev-only preview of admin surfaces.
           *
           * Anything behind the admin gate can't be checked without signing in, so it shipped
           * unverified. `import.meta.env.DEV` means this never exists in a production build — a
           * workbench, not a back door.
           */}
          {import.meta.env.DEV && DEV_PREVIEW === 'usage' && (
            /* dev-bench: a handle for `mobileAudit(document.querySelector('.dev-bench'))`. Every
               workbench renders inside home, so a whole-page sweep buries the surface being
               checked under a room that was measured long ago. No styles — it is a scope. */
            <section className="card dev-bench">
              <p className="muted" style={{ marginTop: 0, fontSize: '0.8rem' }}>
                dev preview — #dev-usage
              </p>
              <UsagePanel />
            </section>
          )}
          {/* The whole panel, not one card: its tabs (invites / members / snake names) are the
            part that can't otherwise be seen without an admin session. The RPCs behind it still
            enforce `is_admin()` server-side, so this renders empty rather than privileged data
            unless the viewer really is an admin — it's a layout workbench, not an access grant. */}
          {import.meta.env.DEV && DEV_PREVIEW === 'admin' && (
            <section className="card dev-bench">
              <p className="muted" style={{ marginTop: 0, fontSize: '0.8rem' }}>
                dev preview — #dev-admin
              </p>
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                {AgeNoticePreview && <AgeNoticePreview />}
                {CircuitClaimsPreview && <CircuitClaimsPreview />}
                <AdminPanel />
              </Suspense>
            </section>
          )}
          {/* How a profile LOOKS can't be seen without a session (the page needs one, and the
            customiser needs it to be YOUR page on top of that). Same workbench reasoning as
            #dev-admin — invented people, real components. */}
          {ProfileLookPreview && DEV_PREVIEW === 'profile' && (
            <div className="dev-bench">
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <ProfileLookPreview />
              </Suspense>
            </div>
          )}
          {/* The family member's own card. Same workbench reasoning as #dev-profile, and the same
            privacy rule: every person in it is invented. */}
          {/* The park is members-only, so every fix to it shipped on reasoning alone — the boss's
            health bar and the knockout were checked as pure functions and never once seen on a
            field. This is the one workbench that is about a GAME rather than a layout, and it
            joins a room of its own so it can never be the real park. */}
          {/**
           * ⚠️ `.dev-bench` ON ALL THREE, WHICH FOUR BENCHES ALREADY HAD AND THESE DID NOT — and
           * the gap quietly inflated every figure anybody measured here. A bench renders INSIDE
           * `<main>`, beside whatever room the router fell back to, which is home; so
           * `mobileAudit()` with no argument counts the bench AND the home page's 44 controls.
           * That is why #dev-usage, #dev-park and #dev-swarm all reported exactly 44 of 55 — not
           * because nothing rendered, as it looks, but because what rendered added no CONTROLS:
           * usage is a panel of text, and park and swarm show their empty states until this
           * browser has a minion in it.
           *
           * Scoped to the handle the figure is about the bench, which is the question being
           * asked, and `saw.thin` can see a bench rendering nothing — it cannot while home's
           * controls are in the count masking it.
           *
           *   mobileAudit(document.querySelector('.dev-bench'))
           */}
          {TradeReviewPreview && DEV_PREVIEW === 'review' && (
            <div className="dev-bench">
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <TradeReviewPreview />
              </Suspense>
            </div>
          )}
          {ParkPreview && DEV_PREVIEW === 'park' && (
            <div className="dev-bench">
              <Suspense fallback={<div aria-busy>Finding the park…</div>}>
                <ParkPreview />
              </Suspense>
            </div>
          )}
          {SwarmPreview && DEV_PREVIEW === 'swarm' && (
            <div className="dev-bench">
              <Suspense fallback={<div aria-busy>Gathering…</div>}>
                <SwarmPreview />
              </Suspense>
            </div>
          )}
          {InvestmentsMemberPreview && DEV_PREVIEW === 'investments' && (
            <div className="dev-bench">
              {/**
               * ⚠️ `id="investments"` BECAUSE WITHOUT IT THIS BENCH HIDES THE BUGS IT EXISTS TO
               * SHOW. The real room is `<section id="investments" className="card reveal">`, and
               * a dozen rules in index.css are scoped `#investments …` — including
               * `#investments .btn-ghost { min-height: 24px }`, which outranks `.inv-info`'s 36
               * on specificity. Measured at 375 with a coarse pointer: the ⓘ is **36×24** inside
               * the wrapper and **36×36** without it. So the bench reported a healthy target for
               * a control that is 24px tall on the live page — an unfaithful double concealing a
               * fault rather than inventing one, which is the harder direction to notice.
               *
               * `reveal` is left off. It was a fade the Browser pane never advanced, so the bench
               * sat at opacity 0 there. A room on screen as it arrives has no fade now
               * (hooks/useReveal.ts), and `card` and the id are still all the cascade reads.
               */}
              <section id="investments" className="card">
                <Suspense fallback={<div aria-busy>Loading…</div>}>
                  <InvestmentsMemberPreview />
                </Suspense>
              </section>
            </div>
          )}
          {/* ONE shared canvas instance — mounted whenever desktop+canvas are on, for every page
            except Circuit (still separate, see the next step) and invite (never canvas-capable).
            No more `key={active}`: there's nothing to remount between pages any more, that was
            only ever needed because three separate mount points meant three separate instances.
            What's actually open (`pinned`) and which one is in front (`focusPane`) are both
            driven by the nav effect above, not by which page happens to be `active`. */}
          {sharedCanvasShowing && (
            <Suspense
              fallback={
                <div className="card" aria-busy>
                  Loading…
                </div>
              }
            >
              <PageCanvas
                panes={livePanes}
                pinnedIds={pinnedIds}
                onTogglePin={togglePin}
                background={shownBackground}
                focusPane={focusPane}
                toolbar={circuitToolbar}
                launchableWindows={launchableWindows()}
                launcherOpenIds={pinnedIds}
                onToggleWindow={toggleWindow}
                /* a door on the inside — canvas can be entered from What's here by someone who
                   does not yet know what it is, and the only way out was behind the cog */
                onExit={() => setCanvasChoice(false)}
                onDropLink={(url) => {
                  const u = profileFromUrl(url)
                  if (u) openProfileWindow(u)
                }}
              />
            </Suspense>
          )}
          {active === 'home' && !sharedCanvasShowing && (
            <section id="home">
              <EvanCook authed={isFinanceAuthed} />
            </section>
          )}
          {/* Circuit stays mounted whenever the shared canvas is on, even on another page --
            not to show anything (it renders its own tabbed page only when it's the active tab
            AND the canvas is off), but so its sub-tab windows keep reporting into
            circuitCanvasPanes/circuitToolbar and stay openable from anywhere, the same way
            Home's cards and the 10 single-page windows already are. The Suspense fallback only
            shows while actually viewing Circuit -- background-loading its chunk from another
            page shouldn't flash a loading card on screen. */}
          {circuitMounted && (
            <Suspense
              fallback={
                active === 'circuit' ? (
                  <div className="card" aria-busy>
                    Loading Circuit…
                  </div>
                ) : null
              }
            >
              <Circuit
                /* ⚠️ `previewMember` HERE TOO, which it was missing. ChatPage, Ratings and People all
                   take it and this did not, so the dev harness could not reach the Circuit's
                   members-only half at all — no Circuits tab, and therefore no way to look at the
                   empty state that tells a new member to make one. See dev/previewMember.ts, whose
                   whole job is making these states reachable. */
                authed={isFinanceAuthed || previewMember || !hasFinanceSupabaseEnv()}
                canvasMode={canvasOpen && desktop}
                isActiveTab={active === 'circuit'}
                // re-clicking Circuit in the nav pans back to its Board, same as every other tab
                focusPing={navPing}
                voiceIn={voiceIn}
                onCanvasPanesChange={(panes, toolbar) => {
                  setCircuitCanvasPanes(panes)
                  setCircuitToolbar(toolbar)
                  refreshPinned(panes)
                }}
                onOpenCanvasPane={openAndFocus}
              />
            </Suspense>
          )}
          {!sharedCanvasShowing && active === 'pictures' && (
            <section id="pictures" className="card reveal">
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <Pictures authed={isFinanceAuthed || previewMember} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'feed' && (
            <section id="feed" className="card reveal">
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <FeedRoom authed={isFinanceAuthed || previewMember} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'chronicle' && (
            <section id="chronicle" className="reveal">
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <Chronicle authed={isFinanceAuthed || previewMember} keysOff={gameHasControl} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'chat' && (
            <section id="chat" className="card reveal">
              <Suspense
                fallback={
                  <div className="card" aria-busy>
                    Loading Chat…
                  </div>
                }
              >
                <ChatPage authed={isFinanceAuthed || previewMember} voiceIn={voiceIn} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'ratings' && (
            <section id="ratings" className="card reveal">
              <Suspense
                fallback={
                  <div className="card" aria-busy>
                    Loading Ratings…
                  </div>
                }
              >
                <Ratings authed={isFinanceAuthed || previewMember} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'signin' && (
            <section id="signin" className="card reveal">
              <Suspense
                fallback={
                  <div className="card" aria-busy>
                    Loading sign-in…
                  </div>
                }
              >
                <SignIn />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'investments' && (
            <section id="investments" className="card reveal">
              {isFinanceAuthed && canFinance === true ? (
                <Suspense
                  fallback={
                    <div className="card" aria-busy>
                      Loading investments…
                    </div>
                  }
                >
                  <Investments />
                </Suspense>
              ) : !isFinanceAuthed ? (
                <Suspense
                  fallback={
                    <div className="card" aria-busy>
                      Loading investments…
                    </div>
                  }
                >
                  <Investments demo />
                </Suspense>
              ) : canFinance === null ? (
                /**
                 * ⚠️ null IS "STILL ASKING", AND THIS BRANCH USED TO CALL IT "NOT ENABLED". The
                 * state above is deliberately three-valued — the comment on it says a cached
                 * false stays loading so a deep link cannot be bounced before the server weighs
                 * in — and then both non-true values fell through to the same card. So a member
                 * who DOES have investments, arriving at #investments on a device with no cached
                 * flag, was told for one round trip that it was not enabled for them.
                 *
                 * Found while checking whether the new server-side guards could flash an error at
                 * somebody being redirected (they cannot: the real room only mounts on `true`).
                 * Reasoned from this gate rather than exercised — the null state needs a real
                 * session, and #dev-investments forces canFinance true.
                 */
                <div className="card" aria-busy>
                  Loading investments…
                </div>
              ) : (
                <div className="card">
                  <h2 className="section-title" style={{ marginTop: 0 }}>
                    Investments
                  </h2>
                  <p className="muted" style={{ marginBottom: 0 }}>
                    Investments aren’t enabled for your account.
                  </p>
                </div>
              )}
            </section>
          )}
          {!sharedCanvasShowing && active === 'account-settings' && (
            <section id="account-settings" className="card reveal">
              {isFinanceAuthed ? (
                <Suspense
                  fallback={
                    <div className="card" aria-busy>
                      Loading account settings…
                    </div>
                  }
                >
                  <AccountSettings
                    canFinance={canFinance === true}
                    username={me.username}
                    onRenamed={meRenamed}
                  />
                </Suspense>
              ) : (
                <div className="card">
                  <h2 className="section-title" style={{ marginTop: 0 }}>
                    Account settings
                  </h2>
                  <p className="muted" style={{ marginBottom: 0 }}>
                    Sign in to manage your account.
                  </p>
                </div>
              )}
            </section>
          )}
          {!sharedCanvasShowing && active === 'admin' && (
            <section id="admin" className="card reveal">
              {isAdmin ? (
                <Suspense
                  fallback={
                    <div className="card" aria-busy>
                      Loading…
                    </div>
                  }
                >
                  <AdminPanel />
                </Suspense>
              ) : (
                <p className="muted">Admin access required.</p>
              )}
            </section>
          )}
          {active === 'invite' && (
            <section id="invite" className="card reveal">
              <Suspense
                fallback={
                  <div className="card" aria-busy>
                    Loading…
                  </div>
                }
              >
                <AcceptInvite />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'profile' && (
            <section id="profile" className="reveal">
              <Suspense
                fallback={
                  <div className="card" aria-busy>
                    Loading…
                  </div>
                }
              >
                <Profile authed={isFinanceAuthed} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'games' && (
            <section id="games" className="card reveal">
              {/* Its own boundary, not the page-wide one: a shared fallback would blank whatever
                else is mounted while the game chunk arrives. */}
              <Suspense fallback={<div aria-busy>Loading the game…</div>}>
                <GamesRoom
                  onControlChange={setGameHasControl}
                  onLiveChange={setSnakeLive}
                  autoFocus
                  authed={isFinanceAuthed}
                />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'visualizer' && (
            <section id="visualizer" className="card reveal">
              {/**
               * ⚠️ THE HEADING SHARES ITS ROW, because everything this page is for sits below it.
               *
               * A heading, a two-line blurb, a button, and a sentence explaining the button is
               * four stacked blocks of prose in front of a picture — enough, on a laptop, to push
               * the visualiser itself under the fold, so the first thing you did on the page
               * about watching sound was scroll away from it. The button moves up beside the
               * heading and keeps its explanation in its tooltip, which is where the explanation
               * of a button belongs.
               *
               * ⚠️ IT SAYS OUT LOUD WHAT THE SITE COULD ALREADY DO. A canvas window keeps
               * rendering while you move around — livePanes hands a pinned single-canvas pane a
               * fresh node every render, and React updates props rather than remounting, so it
               * keeps whatever state it had. A visualiser that stays alive on the instrument page
               * has been possible the whole time. It just took knowing the account menu hides a
               * Canvas toggle, turning it on, and then finding this window in the launcher: three
               * steps, two of them undiscoverable — InstrumentScope's own header complained about
               * exactly this. One press does all three from the page you are already looking at.
               */}
              <div className="viz-head">
                <h2>🌈 Visualiser</h2>
                {!vizFloating && (
                  <button
                    className="btn btn-ghost no-print"
                    onClick={() => vizFloat.open()}
                    title="Float it over the page, so it keeps playing while you go and use the instrument"
                  >
                    ⧉ Pop it out
                  </button>
                )}
              </div>
              <p className="muted viz-lede">
                What the sound looks like — your mic, the ringtone, or everyone in a call. Nothing
                is recorded or sent anywhere.
              </p>
              {/**
               * ⚠️ NOT WHILE IT IS FLOATING. Two of these on one screen is two full render
               * pipelines and two copies of the same controls writing the same settings — and the
               * one you popped out is the one you asked for.
               *
               * ⚠️ Its own class, not viz-lede: the lede is the first thing dropped on a short
               * screen, and this line is the whole page while the window is out.
               */}
              {vizFloating ? (
                <p className="muted viz-floating-note">
                  It is floating over the page — close that window to bring it back here.
                </p>
              ) : (
                /* Its own boundary, like the game: a page-wide fallback would blank the rest of
                   the page while this chunk arrives. */
                <Suspense fallback={<div aria-busy>Loading…</div>}>
                  <AudioVisualizer />
                </Suspense>
              )}
            </section>
          )}
          {!sharedCanvasShowing && active === 'instrument' && (
            <section id="instrument" className="card reveal">
              <h2>🎹 Instrument</h2>
              <p className="muted">
                {/* ⚠️ NO NUMBER. This said "Twelve sounds" for as long as there were
                    twenty-eight — a count in prose is a fact with nobody responsible for it, the
                    same way the jam's hand-kept instrument list fell sixteen behind. Counting the
                    real list would fix that, but importing it here drags the whole synth module
                    out of its lazy chunk and into the main bundle: measured at 14kB, 5kB gzipped,
                    for one word. The sentence does not need the number. */}
                Play something with your keyboard or the mouse — and the visualiser can watch you do
                it.
              </p>
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <InstrumentRoom username={me.username} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'paint' && (
            <section id="paint" className="card reveal">
              <h2>🎨 Paint</h2>
              {/**
               * ⚠️ NO BLURB, because the room already says this better and further down. It read
               * "kept as the strokes you made rather than as an image"; the standing note under the
               * picture says "kept as the strokes you made, not as an image — so they redraw sharp
               * at any size, undo is free, and one fits in a profile without being hosted
               * anywhere." Same fact, with the reasons it matters attached. The rest of it named
               * four tools that are on screen in a toolbar.
               *
               * The phone rules had already hidden it and said why — three lines, 63px, read once
               * ever, and better taken from the blurb than from the canvas — so nobody on a phone
               * has ever seen it. This deletes it rather than hiding it at a second breakpoint.
               */}
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <PaintRoom viewer={viewer} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'lab' && (
            <section id="lab" className="card reveal">
              <h2>🧪 Lab</h2>
              <p className="muted">
                Experiments with WebGPU — your graphics card doing the work directly, with nothing
                in between.
              </p>
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <GpuLab viewer={viewer} />
              </Suspense>
            </section>
          )}
          {!sharedCanvasShowing && active === 'contact' && (
            <section id="contact" className="card reveal">
              <Suspense fallback={<div aria-busy>Loading…</div>}>
                <ContactForm />
              </Suspense>
            </section>
          )}
        </ErrorBoundary>
      </main>
      <div
        ref={liveRef}
        aria-live="polite"
        role="status"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clip: 'rect(1px,1px,1px,1px)',
        }}
      />
      {/* above the router so it survives every tab change — that is the whole feature.
          ⚠️ And in a boundary of its own like the rest of the shell. It fetches the visualiser when
          it is popped out, and until 30 Dec 2026 one that a deploy had taken away replaced the whole
          site with an error card. Close has to put the store right too, or the Visualiser page goes
          on saying it is floating over a page it never reached. */}
      <ShellPiece failed={vizFloating ? <DidNotLoad onClose={() => vizFloat.close()} /> : null}>
        <VizFloat />
      </ShellPiece>
      <footer
        className="container"
        style={{
          opacity: 0.9,
          paddingTop: '1rem',
          // The footer sits OUTSIDE main, so main's bottom padding never protected it: on
          // any page long enough to scroll, the fixed bottom bar covered the last ~60px —
          // the copyright line and the GitHub/LinkedIn icons. It carries its own clearance
          // now: just the bar's height plus a little, not a whole extra screenful.
          paddingBottom: !desktop ? 'calc(0.75rem + 66px + env(safe-area-inset-bottom))' : '2rem',
        }}
      >
        <div
          className="muted"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <span>
            © {new Date().getFullYear()} {site.name}
            {buildInfo && <span style={{ marginLeft: 8 }}>· {buildInfo}</span>}
            {/* ⚠️ A VISIBLE WAY IN. This card was reachable only by pressing `?`, which is no
                way in at all on a phone and not much of one on a laptop — the overview nobody
                could open was also the overview that would have told them what exists. */}
            <button className="wh-open" onClick={() => setHelpOpen(true)}>
              What&apos;s here?
            </button>
          </span>
          {/* ⚠️ its own clearance from the fixed back-to-top button — see .footer-icons */}
          <span className="footer-icons">
            <a
              href={site.socials.github}
              className="icon-link"
              aria-label="GitHub"
              target="_blank"
              rel="noreferrer"
            >
              <IconGitHub />
            </a>
            <a
              href={site.socials.linkedin}
              className="icon-link"
              aria-label="LinkedIn"
              target="_blank"
              rel="noreferrer"
            >
              <IconLinkedIn />
            </a>
          </span>
        </div>
      </footer>
      {/* The floating prev/next section arrows are gone — the top nav (desktop) and the
          bottom bar + launcher (mobile) are the navigation now; the arrows just hovered
          awkwardly over the content. Keyboard Left/Right section nav is kept (invisible). */}
      {showTop && (
        <button
          className="back-to-top"
          aria-label="Back to top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          ↑
        </button>
      )}

      {/* The phone's whole navigation: a thumb-zone bottom bar + a full-screen launcher.
          Desktop keeps the top nav; this only renders below the desktop breakpoint. */}
      {!desktop && (
        <MobileNav
          active={active}
          go={go}
          authed={hasFinanceSupabaseEnv() && isFinanceAuthed}
          hasAuth={hasFinanceSupabaseEnv()}
          viewer={viewer}
          onOpenSettings={() => setSettingsOpen(true)}
          onAppearance={() => setAppearanceOpen(true)}
          suspended={suspended}
          unreadChats={notifications.unreadChats}
          friendRequests={notifications.friendRequests}
          profileFailed={meFailed ? { retry: retryMe } : undefined}
          onProfile={
            me.username
              ? () => {
                  window.location.hash = '#profile?u=' + encodeURIComponent(me.username!)
                  goTo('profile')
                }
              : undefined
          }
        />
      )}

      {/* Keyboard help overlay */}
      {helpOpen && (
        <ShellPiece failed={<DidNotLoad onClose={() => setHelpOpen(false)} />}>
          <WhatsHere
            viewer={viewer}
            onClose={() => setHelpOpen(false)}
            onGo={(sec) => goTo(sec)}
            onAppearance={() => setAppearanceOpen(true)}
            onProfile={me.username ? () => goTo('profile') : null}
            onReportBug={() => {
              /* closed first, so the focus is back where it was before this opened: the row that
                 was pressed is gone by the time the box wants to give the focus back */
              flushSync(() => setHelpOpen(false))
              setBugOpen(true)
            }}
            onToggleCanvas={toggleCanvas}
            canvasOpen={canvasOpen}
            canvasCapable={canvasCapable}
            desktop={desktop}
            roomKeys={
              active === 'chronicle'
                ? { room: 'Chronicle', keys: CHRONICLE_KEYS }
                : active === 'instrument'
                  ? { room: 'the Instrument', keys: INSTRUMENT_KEYS }
                  : undefined
            }
          />
        </ShellPiece>
      )}
    </div>
  )
}
