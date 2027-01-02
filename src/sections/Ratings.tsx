// Ratings — the standalone home for shared experience ratings: Reviews (movies, food, beer,
// anything) + the Watchlist of things to try. Pulled out of the Circuit so the Circuit can be
// fitness-only; both boards stay group/circuit-scoped and synced through the same shared store.
import { useCallback, useEffect, useState, useMemo } from 'react'
import { connectCircuit } from '../circuit/connect'
import { useCircuit } from '../circuit/store'
import { Movies } from '../circuit/ui/Movies'
import { Watchlist } from '../circuit/ui/Watchlist'
import { Toast } from '../circuit/ui/Toast'
import { BoardLoad } from '../circuit/ui/BoardLoad'
import { useScrollFade } from '../hooks/useScrollFade'
import { previewMember, PREVIEW_GROUPS } from '../dev/previewMember'
import { useViewGroup } from '../circuit/useViewGroup'
import { usePersonInk } from '../circuit/usePersonInk'

type RTab = 'reviews' | 'watchlist'
const TAB_KEY = 'ratings_tab'

function initialTab(): RTab {
  const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const fromLink = q.get('tab')
  if (fromLink === 'reviews' || fromLink === 'watchlist') return fromLink
  try {
    const saved = localStorage.getItem(TAB_KEY)
    if (saved === 'reviews' || saved === 'watchlist') return saved
  } catch {
    /* ignore */
  }
  return 'reviews'
}

export function Ratings({
  authed = false,
  myName = null,
}: {
  authed?: boolean
  /** what to call you where you have no board of your own to be named on: App's, from useMe */
  myName?: string | null
}) {
  usePersonInk()
  const state = useCircuit()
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
  const tabsRef = useScrollFade<HTMLSpanElement>()

  const [tab, setTabRaw] = useState<RTab>(() => initialTab())
  /* ⚠️ MEMOISED BECAUSE THE hashchange LISTENER BELOW HOLDS IT, and a plain function here
     would freeze that listener on the FIRST render's `tab`. The scroll-to-top then compares a
     deep link's tab against whatever was open when the component mounted -- so a hash-driven
     switch away from a tab the visitor had since changed would silently not scroll, which is
     the one thing this function exists to do. Re-created on `tab`, so the effect re-registers
     the listener per tab change: two DOM calls, and the comparison is always against what is
     actually open. */
  const setTab = useCallback(
    (t: RTab) => {
      setTabRaw(t)
      // land at the top of the new tab (see the same note in Circuit)
      if (t !== tab) window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
      try {
        localStorage.setItem(TAB_KEY, t)
      } catch {
        /* ignore */
      }
    },
    [tab],
  )

  // ensure the shared store is wired even if the visitor lands here before the Circuit
  useEffect(() => {
    void connectCircuit()
  }, [])

  // a #ratings?tab=… deep link can arrive while we're already mounted — switch live
  useEffect(() => {
    const onHash = () => {
      const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
      const t = q.get('tab')
      if (t === 'reviews' || t === 'watchlist') setTab(t)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [setTab])

  // one shared circuit filter across the whole app, kept in step with the Circuit (see useViewGroup)
  const [viewGroup, pickGroup] = useViewGroup()
  // Same rule as the Circuit — both screens share the circuit_view_group key. Apply the
  // saved filter only when it names a circuit we can see, rather than erasing it, so a
  // member's choice survives a signed-out visit. Full reasoning in Circuit.tsx.
  const activeGroup = viewGroup && groups.some((g) => g.id === viewGroup) ? viewGroup : ''

  useEffect(() => {
    if (viewGroup && authed && groups.length && !groups.some((g) => g.id === viewGroup)) {
      pickGroup('')
    }
  }, [groups, viewGroup, authed, pickGroup])

  /**
   * The Circuit's picker and its "Showing …" line, under the Circuit's rule: from ONE circuit up.
   *
   * ⚠️ THIS WAITED FOR TWO AFTER THE CIRCUIT STOPPED DOING SO (OPEN-DECISIONS §30f), and the two
   * share one choice. A member with one circuit could pick it in the Circuit and then find Reviews
   * here narrowed to it, with no picker to undo it and nothing saying it was on. Width rules as in
   * Circuit.tsx: a select cannot wrap, so a long name clips in it and is read in full on the line.
   *
   * ⚠️ ON THE POOL TOO, BUT SWITCHED OFF THERE (21 Dec 2026). It used to be left out of the Pool
   * tab, because a pool has its own audience and a circuit picker there would visibly do nothing.
   * Gemini read its vanishing as a fault — the title line changes shape under your thumb as you
   * switch tabs — and Evan asked for it kept. Kept, and disabled, with the line under it saying
   * why: a control that stays and does nothing would be the bug the old note warned about.
   */
  const onPool = tab === 'watchlist'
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
      title={onPool ? undefined : 'Show just one of your circuits'}
    >
      👥
      <select
        value={activeGroup}
        onChange={(e) => pickGroup(e.target.value)}
        aria-label="Which circuit to show"
        disabled={onPool}
        aria-describedby={onPool ? 'ratings-pool-not-circuit' : undefined}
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
  // read from `activeGroup`, never the stored choice, exactly as the Circuit's line is
  const viewing = groups.find((g) => g.id === activeGroup)?.name ?? 'All circuits'

  const tabs: { id: RTab; label: string }[] = [
    { id: 'reviews', label: '📝 Reviews' },
    { id: 'watchlist', label: '🎲 Pool' },
  ]

  return (
    <div className={`cz-tab-${tab}`}>
      <div
        className="cz-head"
        style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', flexWrap: 'wrap' }}
      >
        <h2 className="section-title" style={{ margin: 0 }}>
          Ratings
        </h2>
        <span className="muted cz-subtitle" style={{ fontSize: '0.85rem' }}>
          reviews &amp; pool
        </span>
        {/* filter sits on the title line, matching the Circuit */}
        {/* ⚠️ On both tabs, switched off on the Pool — see groupPicker. The pool used to be scoped
            by this same circuit filter and is now scoped by its own audience (Watchlist.tsx). */}
        {/* no inline margin: the class pushes it right on a desktop and a phone rule packs it
            left, which an inline `marginLeft: 'auto'` here used to overrule (see .cz-head-filter) */}
        {groupPicker && (
          <span className="cz-head-filter" style={{ minWidth: 0 }}>
            {groupPicker}
          </span>
        )}
      </div>
      {/* on the Pool it says why the picker is off, where a phone can read it — not in a title */}
      {groups.length > 0 &&
        (onPool ? (
          <p className="cz-viewing muted" id="ratings-pool-not-circuit">
            Pools aren’t sorted by circuit — each one has its own people.
          </p>
        ) : (
          <p className="cz-viewing">
            <span className="muted">Showing</span> <strong>{viewing}</strong>
          </p>
        ))}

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
              onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
            >
              {t.label}
            </button>
          ))}
        </span>
      </div>

      <div className="cz-pane" key={tab}>
        {/* the reviews and the pool are the Circuit's board too, loaded in the same go. The reviews say
            themselves when it did not load, so that what is open over them stays open: see Movies */}
        {tab === 'reviews' && <Movies viewGroup={activeGroup} myName={myName} />}
        {tab === 'watchlist' && (
          <BoardLoad what="the ratings">
            <Watchlist />
          </BoardLoad>
        )}
      </div>

      <Toast />
    </div>
  )
}
