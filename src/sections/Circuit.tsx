// The Circuit — in-site module shell. Sub-tabs mirror the standalone app.
// Backed by the shared store (localStorage now → Supabase realtime later, no UI change).
import { useCallback, useEffect, useRef, useState, useMemo } from 'react'
import type { ReactNode } from 'react'
import { connectCircuit } from '../circuit/connect'
import { circuitStore, useCircuit, useCircuitHistory } from '../circuit/store'
import { showToast } from '../circuit/toast'
import { Board } from '../circuit/ui/Board'
import { Log } from '../circuit/ui/Log'
import { Feed } from '../circuit/ui/Feed'
import { Charts } from '../circuit/ui/Charts'
import { Toast } from '../circuit/ui/Toast'
import { BoardLoad } from '../circuit/ui/BoardLoad'
import type { CanvasPane } from '../circuit/ui/CircuitCanvas'
import { CircuitsPanel } from '../circuit/ui/CircuitsPanel'
import { Chat } from '../circuit/ui/Chat'
import { onLogIntent, requestLog, requestLogToday, takePendingLog } from '../circuit/logIntent'
import { useScrollFade } from '../hooks/useScrollFade'
import { previewMember, PREVIEW_GROUPS } from '../dev/previewMember'
import { hasJoinCodeInUrl, hasPendingJoinCode, parkJoinCode } from '../circuit/inviteLink'
import { useViewGroup } from '../circuit/useViewGroup'
import { onScreen, watchCanvasHands, windowOfKey } from '../circuit/ui/canvasHands'
import { dialogIsOpen } from '../ui/dialogContract'
import { usePersonInk } from '../circuit/usePersonInk'

type Tab = 'board' | 'log' | 'feed' | 'charts' | 'chat' | 'circuits'

const isDesktop = () => typeof window !== 'undefined' && window.innerWidth >= 820

// A phone bookmark/shortcut to `#circuit?tab=log` opens straight to logging — the on-the-fly
// convenience friends had with the spreadsheet. Otherwise the Circuit reopens on whatever
// sub-tab you were on last (navigating away unmounts this component, so it's persisted).
const TAB_KEY = 'circuit_tab'
function initialTab(authed: boolean): Tab {
  /**
   * ⚠️ THE SAME CIRCUIT FOR EVERYBODY NOW. Reviews and the Pool moved to Ratings for members
   * and the signed-out demo kept a copy of them, on the stated grounds that "a visitor can try
   * everything in one place" — which was true only because Ratings was hidden from the nav. It
   * is not hidden any more, so keeping them here is the same two tabs in two rooms, and a visitor
   * learning the site would meet the Pool twice and have no way to tell which one was the real one.
   */
  const valid: Tab[] = [
    'board',
    'log',
    'feed',
    'charts',
    ...(authed ? (['circuits'] as Tab[]) : []),
  ]
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const fromLink = q.get('tab') as Tab | null
  if (fromLink && valid.includes(fromLink)) return fromLink
  // Followed a circuit invite from a DM: open where the join actually happens and is reported,
  // rather than dropping them on the Log with a circuit they can't tell they joined.
  //
  // ⚠️ PENDING, NOT IN-THE-URL. A signed-out tap parks the code out of the hash and promises
  // "Sign in and you'll join that circuit" -- and then nothing spent it, because this line asked
  // the URL, which by then no longer had it. Coming back signed in opened the Log, CircuitsPanel
  // never mounted, and the stash sat there until the tab closed. Asking "is there a code" instead
  // is what makes the toast true; see hasPendingJoinCode.
  //
  // Not handled on purpose: signing in while this room is still MOUNTED. It needs an effect, and
  // an effect that redirects has to depend on the setter, which is memoised on `tab` -- so it
  // would re-snap the tab on every switch for as long as a code is unspent. The realistic path is
  // a fresh mount (signing in lives in another section, which unmounts this one), and that is the
  // path this line is on.
  if (authed && hasPendingJoinCode()) return 'circuits'
  // Members land on the Log: logging is the daily reason to open the Circuit, and now that
  // the bottom bar carries Ratings instead of a Log shortcut, this IS the quick-log path.
  // (The signed-out demo still opens on the Board — a visitor wants the story, not a form.)
  if (authed) return 'log'
  try {
    const saved = localStorage.getItem(TAB_KEY) as Tab | null
    if (saved && valid.includes(saved)) return saved
  } catch {
    /* ignore */
  }
  return 'board'
}

export function Circuit({
  authed = false,
  canvasMode = false,
  isActiveTab = true,
  focusPing = 0,
  voiceIn,
  onCanvasPanesChange,
  onOpenCanvasPane,
}: {
  authed?: boolean
  // App owns canvas state now (one shared canvas, persists across every page); Circuit reflects
  // it and, when it's on, reports its own sub-tab windows up rather than rendering a canvas of
  // its own.
  canvasMode?: boolean
  /** whether Circuit is the page nav/the URL is actually pointing at right now, as opposed to
   * just staying mounted in the background (see App.tsx's render condition) so its windows
   * keep reporting into the shared canvas's catalog while you're elsewhere */
  isActiveTab?: boolean
  /** bumped on every nav click, including one on the tab you're already on — see App's navPing.
   *  Without it, clicking Circuit while already on Circuit couldn't pan the camera back. */
  focusPing?: number
  /** who is in each room's call — subscribed once in App, see useVoicePresence */
  voiceIn?: Record<string, string[]>
  /** hand the shared canvas fresh copies of every sub-tab pane, and the circuit-filter picker
   * to show in its toolbar, whenever what they'd render changes */
  onCanvasPanesChange?: (panes: CanvasPane[], toolbar: ReactNode | null) => void
  /** ensure a specific pane (Board, on becoming the active tab; Log, on "Log today") is open on
   * the shared canvas and bring it to front */
  onOpenCanvasPane?: (pane: CanvasPane) => void
} = {}) {
  const [tab, setTabRaw] = useState<Tab>(() => initialTab(authed))
  usePersonInk()
  /* ⚠️ MEMOISED BECAUSE THE hashchange LISTENER BELOW HOLDS IT, and a plain function here
     would freeze that listener on the FIRST render's `tab`. The scroll-to-top then compares a
     deep link's tab against whatever was open when the component mounted -- so a hash-driven
     switch away from a tab the visitor had since changed would silently not scroll, which is
     the one thing this function exists to do. Re-created on `tab`, so the effect re-registers
     the listener per tab change: two DOM calls, and the comparison is always against what is
     actually open. */
  const setTab = useCallback(
    (t: Tab) => {
      setTabRaw(t)
      // Switching sub-tabs is a page-level change, but it doesn't change the section, so
      // App's scroll-to-top never covered it — you'd land on a new tab still scrolled part
      // way down the previous one. Done here rather than in an effect on `tab` so it fires
      // on the actual navigation, including hash-driven ones (which route through here too).
      if (t !== tab) window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      try {
        localStorage.setItem(TAB_KEY, t)
      } catch {
        /* ignore */
      }
    },
    [tab],
  )
  /**
   * A circuit invite tapped while signed out.
   *
   * The invite arrives by DM, but the device it gets opened on may not have a session. Parking
   * the code now — out of the URL, into the session — means signing in and coming back still
   * joins, instead of the invite quietly expiring on the sign-in screen. When they ARE signed
   * in, CircuitsPanel spends it instead; this branch deliberately does nothing then.
   */
  useEffect(() => {
    if (authed || !hasJoinCodeInUrl()) return
    parkJoinCode()
    showToast('Sign in and you’ll join that circuit.')
  }, [authed])

  // A #circuit?tab=… deep link (the mobile quick-action buttons) can arrive while the
  // Circuit is already mounted — switch the sub-tab live instead of only reading on mount.
  useEffect(() => {
    const onHash = () => {
      const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
      const t = q.get('tab') as Tab | null
      const valid: Tab[] = [
        'board',
        'log',
        'feed',
        'charts',
        ...(authed ? (['circuits'] as Tab[]) : []),
      ]
      if (t && valid.includes(t)) setTab(t)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [authed, setTab])
  const tabsRef = useScrollFade<HTMLSpanElement>()

  const [logTarget, setLogTarget] = useState<{ personId: string; date: string } | null>(null)
  const [desktop, setDesktop] = useState(isDesktop())
  const { canUndo, canRedo } = useCircuitHistory()
  const canvas = canvasMode && desktop
  // Which circuit is being viewed — one shared filter for EVERY tab (was Board-only).
  // '' = all circuits you can see. Persisted so it sticks across visits.
  const state = useCircuit()
  // the DEV harness supplies stand-in circuits so the filter can be exercised
  /**
   * Memoised so the fallback isn't a fresh [] on every render.
   *
   * The effect below depends on `groups`, and an array literal is a new reference each time —
   * so for anyone without circuits (every signed-out visitor, and members until their groups
   * load) that effect re-ran on EVERY render. Harmless in what it does, needless in how often
   * it did it.
   */
  const groups = useMemo(
    () => (state.groups?.length ? state.groups : previewMember ? PREVIEW_GROUPS : []),
    [state.groups],
  )
  // shared with Ratings, and kept in step with it while both are mounted (see useViewGroup)
  const [viewGroup, pickGroup] = useViewGroup()
  /**
   * ⚠️ Apply the saved filter only when it names a circuit we can actually see.
   *
   * A filter saved while signed in used to keep applying after signing out, where there
   * are no circuits at all: it matched nobody, so the demo board rendered "No one's in
   * this circuit yet" with no picker on screen to undo it — and a hard refresh doesn't
   * clear localStorage, so it stayed broken. That's why the demo looked fine in one
   * browser and empty in another.
   *
   * Resolving it per-render rather than clearing the stored value avoids a race: `groups`
   * is briefly empty while signed in before the adapter loads, and `authed` can be false
   * for a beat during boot, so *erasing* on either signal throws away a real choice.
   * This way the member's pick survives a signed-out visit and simply doesn't apply
   * while it can't be honoured.
   */
  const activeGroup = viewGroup && groups.some((g) => g.id === viewGroup) ? viewGroup : ''

  // Tidy storage only in the unambiguous case: signed in, groups loaded, group gone for good.
  useEffect(() => {
    if (viewGroup && authed && groups.length && !groups.some((g) => g.id === viewGroup)) {
      pickGroup('')
    }
  }, [groups, viewGroup, authed, pickGroup])

  const doUndo = () => {
    if (!circuitStore.getHistoryState().canUndo) return
    /* said first: the store may answer at once that it was not, and the last message is the one shown */
    showToast('Undone')
    void circuitStore.undo()
  }
  const doRedo = () => {
    if (!circuitStore.getHistoryState().canRedo) return
    showToast('Redone')
    void circuitStore.redo()
  }

  useEffect(() => {
    void connectCircuit()
  }, [])
  /**
   * ⚠️ AND OPENING IT AGAIN WITHOUT A REMOUNT. With the canvas open on a desktop the Circuit stays
   * mounted on every page, so coming back to its tab never calls connectCircuit — this is the same
   * fresh fetch for that case (OPEN-DECISIONS §20b). Only on the way back in, never on mount, where
   * connectCircuit already loads.
   */
  const wasActive = useRef(isActiveTab)
  useEffect(() => {
    if (isActiveTab && !wasActive.current) void circuitStore.refresh()
    wasActive.current = isActiveTab
  }, [isActiveTab])

  // Undo/redo keyboard shortcuts (skip while typing in a field). Works in the
  // signed-out sandbox too, since edits there are local-only.
  /**
   * ⚠️ ONLY WHILE THE CIRCUIT IS THE PAGE YOU ARE ON, and never a key somebody else has taken.
   * With the canvas open on a desktop this component stays mounted on every page, and the listener
   * is on `window` — so Ctrl+Z in Paint or the Instrument undid the stroke or the note AND the last
   * thing logged here, which is a write to the database, with a toast saying only "Undone". On
   * Chronicle, which has no undo of its own, it took back a workout on a page showing none of the
   * Circuit. Listening only while active is what stops that; `defaultPrevented` is for a room
   * that answered the key first.
   *
   * ⚠️ AND ON THE CIRCUIT'S OWN PAGE THE CANVAS CAN STILL HOLD SOMEBODY ELSE'S WINDOW. The
   * Instrument pinned beside the Log is two Ctrl+Z listeners on one window again, and
   * `defaultPrevented` cannot settle it: which of us runs first is only which was bound last. So
   * the key is judged by the window the hands are in, and canvasHands.ts is where that is asked,
   * for this room, Paint and the profile editor alike. A key that belongs to another room's window
   * is left exactly as it was pressed.
   *
   * ⚠️ A PRESS IN NO WINDOW IS NOT A PRESS IN HERE. It was read as one, so a song changed in the
   * Instrument, then Tile, then Ctrl+Z took back the last thing logged, with only "Undone" to say
   * so. The last WINDOW used keeps the key now, even with the focus still on a button in here. Only
   * while none has been used at all is it the Circuit's for being the page, and then it defers to a
   * room that answered first.
   *
   * ⚠️ NOR IS A PRESS IN CHAT, or on the button that puts a window away. Nothing said in Chat is in
   * this history, so the key took back a workout logged earlier; and a minimised window answers
   * nothing, which is the Instrument's rule too.
   *
   * The canvas draws no undo buttons, so in the Circuit's own windows this is the only undo there
   * is. Off the canvas there are no windows and none of this is asked.
   */
  const ownPanes = useRef<string[]>([])
  /* for as long as the canvas is open, whichever page you are on: this stays mounted for all of it,
     so a window used on another page is still the last one used when you come back to this one */
  useEffect(() => (canvas ? watchCanvasHands() : undefined), [canvas])
  useEffect(() => {
    if (!isActiveTab) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      const t = e.target as HTMLElement | null
      const tag = t?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || t?.isContentEditable) return
      /* nor from behind a dialog: the last thing logged is not on the screen to be seen going */
      if (dialogIsOpen()) return
      const { pane, sure } = canvas ? windowOfKey(e) : { pane: null, sure: false }
      if (pane !== null && !(ownPanes.current.includes(pane) && onScreen(pane))) return
      if (!sure && e.defaultPrevented) return
      e.preventDefault()
      if (e.shiftKey) doRedo()
      else doUndo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isActiveTab, canvas])

  useEffect(() => {
    const onResize = () => setDesktop(isDesktop())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  function handleLog(personId: string, date: string) {
    setLogTarget({ personId, date })
    if (canvas) {
      // `canvasPanes` is declared further down in this same function body -- fine, since
      // handleLog is only ever CALLED later (from the intent listener below), by which point
      // this render's canvasPanes has already been assigned.
      const log = canvasPanes.find((p) => p.id === 'log')
      if (log) onOpenCanvasPane?.(log)
    } else {
      /* ⚠️ THE BUTTON THAT ASKED GOES WITH ITS PANE. The pane is keyed on the tab, so a name
         pressed in the Feed or a day pressed on the Board is unmounted by this very call, and
         the focus it held falls to <body> — the next Tab starts from the top of the page. It is
         handed to the Log's own tab, which is drawn already and says where you now are. Only a
         focus that was inside the pane: the request made on mount, and a press on a card's
         body, moved nobody and move nobody here. */
      const at = document.activeElement
      const fromPane = at instanceof HTMLElement && !!at.closest('#circuit .cz-pane')
      setTab('log')
      if (fromPane)
        document.querySelector<HTMLElement>('#circuit .cz-tab[data-cz-tab="log"]')?.focus()
    }
  }

  // Panes hand out `requestLog` (a module function) rather than this closure, so a pinned
  // Board floating over another tab still works — its button used to call into an unmounted
  // Circuit and silently do nothing. Here we just answer the requests.
  useEffect(() => {
    return onLogIntent((i) => handleLog(i.personId, i.date))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas])
  // a request raised while we weren't mounted (that's what brought us here)
  useEffect(() => {
    const p = takePendingLog()
    if (p) handleLog(p.personId, p.date)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const logNode = (
    <Log
      key={logTarget ? `${logTarget.personId}-${logTarget.date}` : 'default'}
      defaultPersonId={logTarget?.personId}
      defaultDate={logTarget?.date}
      viewGroup={activeGroup}
    />
  )

  const allTabs: { id: Tab; label: string }[] = [
    { id: 'board', label: '🏆 Board' },
    { id: 'log', label: '✏️ Log' },
    { id: 'feed', label: '📋 Feed' },
    { id: 'charts', label: '📊 Charts' },
    // Reviews and the Pool live under Ratings, for everybody — see initialTab.
    // Chat and circuit management are members-only.
    ...(authed ? [{ id: 'circuits' as Tab, label: '👥 Circuits' }] : []),
  ]
  // On a phone six chips can't fit, and two of them don't belong in a daily strip anyway:
  // Chat is a bottom-bar destination and Circuits is management (it lives in the ☰ launcher).
  // Dropping them leaves four that nearly fit, so the strip reads as a row rather than a
  // squeezed scroller. Both stay routable — only their chips are hidden — and whichever tab
  // is open always keeps a chip so the active state is never orphaned.
  const dailyTabs: Tab[] = ['board', 'log', 'feed', 'charts']
  // Once you've opened a non-daily tab (Circuits, from the launcher), its chip STAYS for the
  // rest of the visit. Showing it only while active meant it vanished the moment you tapped
  // another tab, stranding you with no way back except the launcher.
  const [visitedExtra, setVisitedExtra] = useState<Tab[]>([])
  useEffect(() => {
    if (!dailyTabs.includes(tab)) setVisitedExtra((v) => (v.includes(tab) ? v : [...v, tab]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])
  const tabs =
    desktop || !authed
      ? allTabs
      : allTabs.filter(
          (t) => dailyTabs.includes(t.id) || t.id === tab || visitedExtra.includes(t.id),
        )

  /* ⚠️ each board pane carries its own BoardLoad: on the canvas they are separate windows and this
     section draws nothing, so a notice up here would be in none of them */
  const canvasPanes: CanvasPane[] = [
    {
      id: 'board',
      title: '🏆 Board',
      node: (
        <BoardLoad>
          <Board
            onLogToday={requestLogToday}
            onLogDate={requestLog}
            viewGroup={activeGroup}
            demo={!authed}
          />
        </BoardLoad>
      ),
    },
    { id: 'log', title: '✏️ Log', node: <BoardLoad>{logNode}</BoardLoad> },
    {
      id: 'feed',
      title: '📋 Feed',
      node: (
        <BoardLoad>
          <Feed onOpenLog={requestLog} authed={authed} viewGroup={activeGroup} />
        </BoardLoad>
      ),
    },
    {
      id: 'charts',
      title: '📊 Charts',
      node: (
        <BoardLoad>
          <Charts onDayClick={requestLog} viewGroup={activeGroup} />
        </BoardLoad>
      ),
    },
    ...(authed ? [{ id: 'chat', title: '💬 Chat', node: <Chat authed voiceIn={voiceIn} /> }] : []),
  ]
  /* which canvas windows are this room's, for the Ctrl+Z listener above to ask. Not Chat's: it has
     nothing in the history that key steps through */
  useEffect(() => {
    ownPanes.current = canvasPanes.map((p) => p.id).filter((id) => id !== 'chat')
  })

  /**
   * Shared circuit picker — on the title line, and in the canvas's toolbar — from ONE circuit up.
   *
   * ⚠️ IT USED TO WAIT FOR TWO (OPEN-DECISIONS §30f). With one circuit the view is still "All
   * circuits", which for a new member includes Evan's public board beside their own, and with no
   * picker there was no way to narrow it to theirs and nothing on screen saying which it was. The
   * default is deliberately unchanged: Ratings shares this choice through `circuit_view_group`,
   * and defaulting to your own circuit was the option not taken.
   *
   * The width rules are for a long name. A select is as wide as its longest option and cannot
   * wrap, so a long-named circuit would push the picker past the card at 375; `minWidth: 0` here
   * and on the span holding it are so it shrinks to the card and clips instead. The full name is
   * in `viewing` under the heading, which wraps.
   */
  const groupPicker = groups.length > 0 && (
    <label
      className="muted"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        fontSize: '0.8rem',
        maxWidth: '100%',
      }}
      title="Show just one of your circuits, across every tab"
    >
      👥
      <select
        value={activeGroup}
        onChange={(e) => pickGroup(e.target.value)}
        aria-label="Which circuit to show"
        style={{ padding: '0.25rem 0.4rem', minWidth: 0 }}
      >
        <option value="">All circuits</option>
        {groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
    </label>
  )
  /**
   * Which circuit is on screen, said in words under the heading on every tab (OPEN-DECISIONS
   * §30f). The heading is always "The Circuit", so before this nothing said whether the board
   * below was your circuit or everybody's.
   *
   * Read from `activeGroup` — what the picker shows and every pane is handed — and never from the
   * stored choice, which can name a circuit you have since left; the panes then show everything,
   * and so must this.
   *
   * ⚠️ NOTHING WITH NO CIRCUITS, on purpose, and that is the same condition as the picker. Signed
   * out, the demo banner already says whose board this is; signed in with none, "You're not in a
   * circuit yet…" says it is somebody else's and read-only. "All circuits" would be the wrong name
   * for both, from somebody who is in none.
   */
  const viewing = groups.find((g) => g.id === activeGroup)?.name ?? 'All circuits'

  /**
   * Hand the shared canvas fresh copies of every sub-tab pane, and the toolbar to show
   * alongside them, whenever what they'd render changes.
   *
   * This is the ONE thing that makes these windows exist for the shared canvas at all now --
   * there's no separate "registered windows" store any more (that used to be a second,
   * parallel way of tracking "does this window exist" alongside pinning; folding it into the
   * same reporting channel App already used for refreshing pinned panes removed the second
   * system rather than keeping both in sync). App decides what to actually DO with the full
   * list (refresh whichever are already open, offer the rest in the Windows menu) -- this
   * effect's only job is keeping App's copy current.
   *
   * Runs whenever what the panes would render changes, same inputs the old refresh-only
   * version used -- not on every render, so App's setState here can't bounce into another
   * publish.
   *
   * ⚠️ AND WHENEVER THE CIRCUITS DO, because the toolbar is drawn from them. Without it the
   * picker handed over on mount was the one for a board that had not loaded yet — none — and
   * nothing re-sent it when the circuits arrived unless the view changed with them, which with
   * "All circuits" it never does. Keyed on ids and names rather than on `groups` itself, since
   * every refresh of the board makes a new array of the same circuits.
   */
  const circuitsKey = groups.map((g) => `${g.id}:${g.name}`).join('\n')
  useEffect(() => {
    onCanvasPanesChange?.(canvasPanes, groupPicker || null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroup, authed, logTarget, circuitsKey])

  // Becoming the active tab while the shared canvas is on is Circuit's version of nav's
  // open-or-focus effect in App.tsx -- App can't do this one itself, because it needs Circuit's
  // OWN pane data, which isn't there yet on the very first frame Circuit mounts.
  useEffect(() => {
    if (!canvas || !isActiveTab) return
    /**
     * ⚠️ EVERY pane, not just the Board.
     *
     * This opened Board alone, which made Circuit the odd one out: clicking Home lays out its
     * whole set of windows, and clicking Circuit produced a single window with the rest hidden
     * behind the Windows menu. Nothing about Circuit justified the difference — it was simply
     * the one line written before Home's version existed.
     *
     * In list order, so the mosaic lays them out the way the tabs are ordered rather than the
     * order they happened to be opened in. Board is re-asserted afterwards to leave it focused:
     * onOpenCanvasPane is idempotent on the pinned list (it skips a pane that is already there)
     * and only ever re-focuses, so the second call moves focus without moving the window.
     */
    for (const pane of canvasPanes) onOpenCanvasPane?.(pane)
    const board = canvasPanes.find((p) => p.id === 'board')
    if (board) onOpenCanvasPane?.(board)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, isActiveTab, focusPing])

  // The shared canvas itself is owned and rendered by App now — Circuit doesn't render one of
  // its own any more. While `canvas` is on, Circuit renders NOTHING visible at all (not even
  // this section wrapper): its whole job at that point is staying mounted so the effects above
  // keep reporting fresh panes, not showing anything itself. `<Toast/>` is the one exception,
  // kept outside this condition since a toast (e.g. "Logged") can fire from a Board window
  // that's open while you're looking at a completely different page.
  return (
    <>
      {!canvas && (
        <section id="circuit" className="card reveal" data-tab={tab}>
          {/* ⚠️ the sub-tab above goes on a data attribute, NOT into className. React rewrites
              the whole class attribute whenever the className string changes, which silently
              wiped the `reveal-in` added by useReveal — so every tab click faded this section
              to opacity 0 and left it there. */}
          <div
            className="cz-head"
            style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', flexWrap: 'wrap' }}
          >
            <h2 className="section-title" style={{ margin: 0 }}>
              The Circuit
            </h2>
            <span className="muted cz-subtitle" style={{ fontSize: '0.85rem' }}>
              {authed ? 'fitness, for you and your circuits' : 'fitness tracker'}
            </span>
            {/* the circuit filter rides up here on the title line rather than taking a row of
                its own below the tabs — and because it lives in the header it now shows on
                every tab, including the Log, instead of appearing and vanishing */}
            {/* minWidth 0 so the span can be narrower than a long-named select (see groupPicker) */}
            {groupPicker && (
              <span className="cz-head-filter" style={{ minWidth: 0 }}>
                {groupPicker}
              </span>
            )}
          </div>
          {/* its own line rather than the subtitle's, which a phone hides — and the Log hides the
              title too, and this has to be on every tab */}
          {groups.length > 0 && (
            <p className="cz-viewing">
              <span className="muted">Showing</span> <strong>{viewing}</strong>
            </p>
          )}

          {!authed && <DemoBanner />}

          <div
            className="cz-toolbar"
            style={{
              display: 'flex',
              gap: '0.5rem',
              margin: '0.9rem 0 1.1rem',
              flexWrap: 'wrap',
              alignItems: 'center',
            }}
          >
            <span className="cz-tabs" ref={tabsRef}>
              {tabs.map((t) => (
                <button
                  key={t.id}
                  className={`cz-tab${tab === t.id ? ' cz-on' : ''}`}
                  data-cz-tab={t.id}
                  onClick={() => setTab(t.id)}
                  aria-pressed={tab === t.id}
                >
                  {t.label}
                </button>
              ))}
            </span>
            <span
              className="cz-tool-end"
              style={{
                display: 'inline-flex',
                gap: '0.5rem',
                alignItems: 'center',
              }}
            >
              {/* the circuit filter moved up to the header line (see cz-head above) */}
              <button
                className="btn btn-ghost"
                onClick={doUndo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                ↶
              </button>
              <button
                className="btn btn-ghost"
                onClick={doRedo}
                disabled={!canRedo}
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo"
              >
                ↷
              </button>
              {/* the ⛶ Canvas launcher lives in the top nav now (one launcher for every
                  tab); it toggles this canvas via the yaya:toggle-canvas event above */}
            </span>
          </div>

          {/**
           * You are not in a circuit yet, said where you land rather than where the fix lives.
           *
           * ⚠️ REPORTED EXACTLY THIS WAY: "when you arent in a circuit you only see my read only
           * stuff and the make a circuit is hidden in the second circuits tab". Both halves were
           * true. A member lands on the Log — `initialTab` returns 'log' for anybody signed in,
           * because logging is the daily reason to open the room — and with no circuits of their
           * own the filter resolves to '' , which is "every circuit you can see", which for a new
           * member is Evan's public board and nothing they can write to. The sentence telling
           * them what to do about it lived inside CircuitsPanel, which is the fifth tab, which on
           * a phone is not even a chip: it is in the ☰ launcher.
           *
           * ⚠️ A SIGNPOST RATHER THAN A REDIRECT, and that is deliberate. Sending them to the
           * Circuits tab instead would need `initialTab` to know about groups, which it cannot —
           * it runs once in a `useState` initialiser, before the adapter has loaded, where every
           * member looks like a member with no circuits. A notice can wait for the answer; a
           * one-shot redirect would have to guess, and would guess wrong for everybody who has a
           * circuit already.
           *
           * ⚠️ AND IT SHOWS ON EVERY TAB, not just the Board. The complaint is about not finding
           * the door, so the door is visible from wherever you are standing — including the Log,
           * which is where a member actually arrives.
           */}
          {authed &&
            (state.groupsLoaded || previewMember) &&
            !groups.length &&
            tab !== 'circuits' && (
              <p className="cz-no-circuit">
                <span>
                  You’re not in a circuit yet, so everything here is somebody else’s and read-only.
                </span>
                <button className="btn" type="button" onClick={() => setTab('circuits')}>
                  👥 Make or join one
                </button>
              </p>
            )}

          <div className="cz-pane" key={tab}>
            {/* the chat and the circuits list are not the board: each loads its own, and neither
                waits for it */}
            {tab === 'chat' ? (
              <Chat authed={authed} voiceIn={voiceIn} />
            ) : tab === 'circuits' ? (
              <CircuitsPanel />
            ) : (
              <BoardLoad>
                {tab === 'board' && (
                  <Board
                    onLogToday={requestLogToday}
                    onLogDate={requestLog}
                    viewGroup={activeGroup}
                  />
                )}
                {tab === 'log' && logNode}
                {tab === 'feed' && (
                  <Feed onOpenLog={requestLog} authed={authed} viewGroup={activeGroup} />
                )}
                {tab === 'charts' && <Charts onDayClick={requestLog} viewGroup={activeGroup} />}
              </BoardLoad>
            )}
          </div>
        </section>
      )}

      <Toast />
    </>
  )
}

// Shown to signed-out visitors: this is Evan's public demo. They can try every feature;
// edits live only in their browser. Sign in to save and start their own group.
function DemoBanner() {
  const reset = () => {
    try {
      localStorage.removeItem('circuit_state_v1')
    } catch {
      /* ignore */
    }
    window.location.reload()
  }
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        flexWrap: 'wrap',
        padding: '0.6rem 0.9rem',
        margin: '0.9rem 0',
        background: 'rgba(124,106,247,0.08)',
        borderRadius: 10,
        border: '1px solid rgba(124,106,247,0.25)',
      }}
    >
      <span style={{ fontSize: '1.1rem' }}>👋</span>
      <span style={{ flex: 1, minWidth: 220, fontSize: '0.9rem' }}>
        <strong>You’re exploring Evan’s Circuit.</strong>{' '}
        <span className="muted">
          Try everything with my real data — nothing you change touches mine. Sign in to start your
          own.
        </span>
      </span>
      <span style={{ display: 'inline-flex', gap: '0.4rem' }}>
        <button
          className="btn btn-ghost"
          onClick={reset}
          title="Restore the demo to Evan’s data"
          style={{ fontSize: '0.85rem' }}
        >
          Reset demo
        </button>
        <a
          href="#signin"
          className="btn"
          style={{
            background: 'var(--accent, #7c6af7)',
            color: 'var(--btn-text)',
            fontSize: '0.85rem',
          }}
        >
          Sign in
        </a>
      </span>
    </div>
  )
}
