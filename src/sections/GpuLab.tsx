import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  CATEGORIES,
  FILTER_KEY,
  META,
  entries,
  inPicker,
  listed,
  readFilter,
  readFlags,
  type Category,
  type Flags,
} from '../lab/catalog'
import { flushSync } from 'react-dom'
import { rescueFocus } from '../gpu/focusRescue'
import { DEMOS } from './labDemos'
import { labApi, noLabYet } from '../lab/feedback'
import { LabFeedback, type Viewer } from '../lab/LabFeedback'
import '../lab/lab-catalog.css'
import { motionReduced, onMotionChange } from '../ui/motion'
import '../gpu/lab.css'
import { askedFor, shown } from '../lab/arrival'
import { bring } from '../lab/bring'
import { TOY_EVENT, hashParam, toyHash } from '../lab/links'
import { topRow } from '../lab/topRow'
import { useToyKeys } from '../lab/toyKeys'
import { YourGames } from '../lab/matches/YourGames'
import { useFriendsOnToys, useLabMe } from '../lab/social/where'
import { withWords } from '../lab/social/tour'
import { TourStrip } from '../lab/social/TourStrip'
import { BusLine } from '../lab/social/BusPanel'
import { follows } from '../lab/social/following'
import { hueFor } from '../party/party'

/**
 * The Lab: experiments with WebGPU, one at a time.
 *
 * Each demo owns its controls and builds on LabStage, which owns the device, the canvas and every
 * way of failing. This page only chooses which one is mounted, and says in one line what it is —
 * a demo nobody can name is a pretty picture rather than an experiment.
 */

type DemoId = string

const KEY = 'lab_demo_v1'
function storedDemo(): DemoId {
  // a link to a toy (a "beat my run", a shared show) opens on that toy, whatever was open last
  const linked = hashParam('demo')
  if (linked && DEMOS.some((d) => d.id === linked)) return linked
  try {
    const v = localStorage.getItem(KEY)
    return DEMOS.some((d) => d.id === v) ? (v as DemoId) : 'swarm'
  } catch {
    return 'swarm'
  }
}

/** What the adapter says about itself, kept for the "what your GPU reports" fold. */
type Report = {
  vendor: string
  architecture: string
  description: string
  software: boolean
  format: string
  features: string[]
  limits: [string, number][]
}

/** The limits worth showing — the ones that decide what a page like this can do. */
const SHOWN_LIMITS = [
  'maxBufferSize',
  'maxStorageBufferBindingSize',
  'maxComputeWorkgroupsPerDimension',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupStorageSize',
  'maxTextureDimension2D',
  'maxBindGroups',
] as const

const bytes = (n: number) =>
  n >= 1 << 30 ? `${n / (1 << 30)} GiB` : n >= 1 << 20 ? `${n / (1 << 20)} MiB` : `${n / 1024} KiB`
const shownLimit = (name: string, n: number) => (/Size$/.test(name) ? bytes(n) : n.toLocaleString())

function reportOf(adapter: GPUAdapter, format: string): Report {
  /* ⚠️ `info` IS CHROME 127 AND LATER, and WebGPU is 113 (121 on Android), whatever lib.dom's type
     says: read bare, an adapter without it failed every toy over this report (LabStage's start
     calls onAdapter), with "Cannot read properties of undefined (reading 'vendor')" */
  const info: Partial<GPUAdapterInfo> = adapter.info ?? {}
  return {
    vendor: info.vendor || 'not said',
    architecture: info.architecture || 'not said',
    description: info.description ?? '',
    software: info.isFallbackAdapter ?? false,
    format,
    features: [...adapter.features].sort(),
    limits: SHOWN_LIMITS.map((k) => [k, adapter.limits[k]]),
  }
}

const GUEST: Viewer = { authed: false, suspended: false, isAdmin: false }

/**
 * ⚠️ DEV ONLY: the dev call's `admin=1` (src/dev/labCall.ts) — this tab's Lab lists the toys the
 * owner hid, as an admin's does, so what a hidden toy does to a call (the leader's "can't come"
 * line, a follower's wait) can be checked between tabs with no admin session. It only lists toys:
 * the owner's tools and the catalog's calls still ask the real `viewer`, so it grants nothing.
 * Behind import.meta.env.DEV, so the build drops it, as useBus's devPace is.
 */
function devAdmin(): boolean {
  if (!import.meta.env.DEV) return false
  try {
    const cfg = JSON.parse(sessionStorage.getItem('dev_call') ?? 'null') as { admin?: unknown }
    return cfg?.admin === true
  } catch {
    return false
  }
}

/**
 * ⚠️ DEV ONLY: the dev call's `live=1` (src/dev/labCall.ts) — a probe live table under the toy on
 * screen (src/dev/LiveProbe.tsx), so a live table can be played end to end on the stub relay while
 * no toy is listed. The import is a constant at module scope that folds to null in a production
 * build, so no chunk is emitted for the probe, the table, the hook or the link; `devLive` reads
 * the dev call's key the way devAdmin does, and is false outside DEV at its first line.
 */
const LiveProbe = import.meta.env.DEV ? lazy(() => import('../dev/LiveProbe')) : null
function devLive(): boolean {
  if (!import.meta.env.DEV) return false
  try {
    const cfg = JSON.parse(sessionStorage.getItem('dev_call') ?? 'null') as { live?: unknown }
    return cfg?.live === true
  } catch {
    return false
  }
}
const KNOWN = new Set(DEMOS.map((d) => d.id))

function storedFilter(): Category | 'all' {
  try {
    return readFilter(localStorage.getItem(FILTER_KEY))
  } catch {
    return 'all'
  }
}

/** a phone's bottom nav is up: MobileNav publishes its height, and 0 wherever the bar is hidden */
const underTheBar = () =>
  parseFloat(document.documentElement.style.getPropertyValue('--mnav-h')) > 0

/** a ref that keeps a keyboard player's place in whatever region it is put on (focusRescue.ts) */
function useRescue(how?: FocusOptions) {
  const stop = useRef<(() => void) | null>(null)
  return useCallback(
    (el: HTMLDivElement | null) => {
      stop.current?.()
      stop.current = el ? rescueFocus(el, how) : null
    },
    [how],
  )
}
const STAY_PUT: FocusOptions = { preventScroll: true }

/** how long after a press in a toy a new match in the address is still that press's doing: Rematch
 *  asks the server first */
const OWN_MOVE_MS = 10_000

export function GpuLab({ viewer = GUEST }: { viewer?: Viewer }) {
  const [demo, setDemo] = useState<DemoId>(storedDemo)
  /** one watcher round whichever toy is showing */
  const toy = useRef<HTMLDivElement | null>(null)
  const keepPlace = useRescue()
  const watchToy = useCallback(
    (el: HTMLDivElement | null) => {
      toy.current = el
      keepPlace(el)
    },
    [keepPlace],
  )
  /* and one round the picker: under a filter, another kind's button is there only while a friend is
     on it or it is the toy on screen, so it can go while it has the focus. The page stays put: a
     friend leaving a toy is no reason to be taken up to the buttons from a toy you are playing */
  const watchPicker = useRescue(STAY_PUT)
  /** the arrows are the toy's rather than the site's (src/lab/toyKeys.ts) */
  const lab = useRef<HTMLDivElement>(null)
  const keys = useToyKeys(lab, toy)
  /** the friend whose toy you go to whenever it is one you can play together (TourStrip.tsx's
      Follow; useFollow waits out the rest, tour.ts's `solo`), or null — a store rather than
      state, because your `where` tells them (party.ts reads it) */
  const following = useSyncExternalStore(follows.subscribe, follows.get, follows.get)
  /* ⚠️ A FOLLOW ENDS WITH THE LAB. As this component's state it went when the Lab unmounted;
     kept in a module it would outlive the page and go on telling the leader */
  useEffect(() => () => follows.set(null), [])
  /* ⚠️ A LINK THAT NAMES A TOY BRINGS IT TO YOU. Every toy is a button above the toy, so on a
     1280×800 window the toy itself began 788 px down (25 Dec): a link to Chess, or a friend's
     challenge, opened on 133 buttons with the whole board below the fold. The page goes past them
     and does not fold them away: Back and Forward between two toys put the page back by how far down
     it was, and a page of another height would be put back somewhere else.
     For a link, and on a phone for a toy picked from the buttons too (`pick`): there it starts two
     screens below them, and stopping by hand leaves its last controls under the bottom nav. Picked on
     a wider screen it leaves you at the buttons. And never in a canvas window, where scrolling to a
     thing scrolls the canvas round the window as well, and took every window's title bar off the top
     of it for good. */
  const line = useRef<HTMLParagraphElement>(null)
  const settling = useRef<(() => boolean) | null>(null)
  /** what the focus was left on when a toy was brought, and what it was on before */
  const landed = useRef<Element | null>(null)
  const pressedFrom = useRef<Element | null>(null)
  const bringToy = useCallback((behavior: ScrollBehavior) => {
    const to = line.current
    if (!to || to.closest('.cz-body')) return
    settling.current?.()
    /* ⚠️ AND THE FOCUS GOES WHERE THE PAGE GOES. Left on the link, it is off the top of the screen,
       and the next Tab scrolls the page all the way back up to it. On the row at the top, Tab goes on
       into the toy. Only from the Lab's own controls, a link to a toy wherever it is, or the page App
       focuses when it changes section: never out of the toy, and never when nothing had it, where a
       browser may ring the row for somebody who has not touched a key. */
    const had = document.activeElement
    landed.current =
      had &&
      had !== document.body &&
      !had.closest('.lab-toy') &&
      (had.contains(to) || had.closest('.lab, a[href*="#lab"]'))
        ? had
        : null
    /* and kept there while the page is still arriving: the whole page, because the toy below the
       line is what makes it tall enough to scroll that far (src/lab/bring.ts). Which row goes to the
       top can change as it does, when a match answers with its bar, and the focus goes along for as
       long as nobody has moved it */
    settling.current = bring(
      () => {
        const row = topRow(to, toy.current)
        if (landed.current && landed.current === document.activeElement) {
          if (!row.hasAttribute('tabindex')) row.tabIndex = -1
          row.focus(STAY_PUT)
          landed.current = document.activeElement
        }
        return row
      },
      behavior,
      document.body,
    )
  }, [])
  useEffect(() => () => void settling.current?.(), [])
  /* the links followed since the Lab opened, and the one it opened on if it named a toy, or 0 for a
     place you came back to. Read while first rendering, because an effect below writes the toy into a
     plain #lab, which would then look like a link that named one */
  const [link, setLink] = useState(() => (DEMOS.some((d) => d.id === askedFor()) ? 1 : 0))
  useEffect(shown, [])
  /** when something in the toy was last pressed: the button that moved you on may have gone since */
  const inToy = useRef(-Infinity)
  // a link clicked while the Lab is already open changes only the hash
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const at = e.target as Element
      if (at.closest('.lab-toy')) return void (inToy.current = performance.now())
      inToy.current = -Infinity
      /* ⚠️ AND A LINK TO THE VERY ADDRESS YOU ARE AT CHANGES NOTHING AT ALL, so nothing says it was
         pressed: a challenge reloaded, which leaves you at the buttons, could not be gone back to
         from "Your games" just above them. It goes to its toy as any other does */
      const a = at.closest('a')
      if (!a || a.target || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      if (a.href !== location.href || !DEMOS.some((d) => d.id === hashParam('demo'))) return
      pressedFrom.current = document.activeElement
      setLink((n) => n + 1)
    }
    const on = () => {
      /* whatever this is, the last bring is over. Back does not touch the page the way a finger
         does, so within two seconds of a link the page was still being kept at that link's toy */
      settling.current?.()
      const linked = hashParam('demo')
      /* a toy named by a link, the roster's 🧪 or a typed address is a toy YOU chose: it ends a
         follow, exactly as the picker does (a follow's own moves replace the address and fire no
         hashchange) */
      if (linked) follows.set(null)
      const had = document.activeElement
      if (linked && DEMOS.some((d) => d.id === linked)) {
        setDemo(linked)
        /* Back and Forward come through here too, and the browser has just put the page where it
           was: those show the toy and leave the scroll alone (src/lab/arrival.ts). The focus goes
           back as well, or it stays on the row a screen below, and Tab takes the page there */
        if (!askedFor()) {
          setLink(0)
          if (had && had === landed.current && pressedFrom.current?.isConnected)
            (pressedFrom.current as HTMLElement).focus(STAY_PUT)
        } else if (linked !== demo || performance.now() - inToy.current > OWN_MOVE_MS) {
          pressedFrom.current = had
          setLink((n) => n + 1)
        }
        // or it is the toy's own move from one match to the next, Rematch, and you are there already
        inToy.current = -Infinity
      }
      shown()
    }
    window.addEventListener('click', onClick, true)
    window.addEventListener('hashchange', on)
    return () => {
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('hashchange', on)
    }
  }, [demo])
  /* arriving on a plain #lab, the address names the toy on screen too — otherwise a call would
     learn which toy you are on only once you picked another */
  useEffect(() => {
    if (hashParam('demo')) return
    const next = toyHash(location.hash, demo)
    if (!next) return
    history.replaceState(history.state, '', next)
    window.dispatchEvent(new Event(TOY_EVENT))
  }, [demo])
  const [report, setReport] = useState<Report | null>(null)
  /* ⚠️ STILL UNTIL ASKED, under reduced motion. Every demo here is motion, so none can simply
     paint once and stop the way the backdrop does — the picture would be all there is. Each draws
     its first frame still, and Run is somebody choosing to watch it move. */
  const [running, setRunning] = useState(() => !motionReduced())
  useEffect(() => onMotionChange(() => motionReduced() && setRunning(false)), [])

  /* ── the catalog: the owner's flags, the vote totals a member may see, this browser's favourites.
     ⚠️ NONE OF IT IS NEEDED TO PLAY. Without a backend, offline, or before the answer arrives,
     every experiment is listed exactly as it always was; the server can only take away what the
     owner hid, and add what a signed-in member may be shown. */
  const api = useMemo(() => labApi(), [])
  const [dev] = useState(devAdmin)
  const [probe] = useState(devLive)
  const listsHidden = viewer.isAdmin || dev
  const [flags, setFlags] = useState<Map<string, Flags>>(() => new Map())
  /** the ids the database's catalog lists — null until it has answered, and if it never does */
  const [inCatalog, setInCatalog] = useState<Set<string> | null>(null)
  /* ⚠️ EVERY TOY SHOWN UNDER ALL, AND A KIND SHOWS ITS OWN (Evan, 9 Nov, then 24 Dec). A dropdown and
     a separate catalog with search, Recent, New and Highly rated replaced the row of names on 8
     Nov; played with, the row was missed — seeing everything at once is the point of a lab. So
     all of them are buttons, and All is the default. Choosing a kind used to fade the rest; on a
     phone that left every one of them above the toy whichever kind was chosen, so now the rest
     go (catalog.ts's inPicker, which says the two it keeps). The choice is kept in this browser. */
  const [filter, setFilter] = useState<Category | 'all'>(storedFilter)
  const chooseFilter = (f: Category | 'all') => {
    setFilter(f)
    try {
      localStorage.setItem(FILTER_KEY, f)
    } catch {
      /* private mode: kept for this visit */
    }
  }
  /* ⚠️ THE FRONTEND CAN REACH PRODUCTION BEFORE ITS SQL DOES. Measured with every lab_* call
     answering as PostgREST does for a function that does not exist: a member was offered 👍 👎 and
     a note form, and a vote came back "Couldn't reach the server". So a catalog that is MISSING —
     not one that failed to arrive — closes feedback the way a build with no backend already does. */
  const [noFeedback, setNoFeedback] = useState(false)
  useEffect(() => {
    if (!api) return
    let live = true
    api
      .catalog()
      .then(async (raw) => {
        if (!live) return
        const ids = (r: unknown) =>
          new Set(
            Array.isArray(r)
              ? r.flatMap((x) => {
                  const id = (x as { id?: unknown })?.id
                  return typeof id === 'string' ? [id] : []
                })
              : [],
          )
        setFlags(readFlags(raw, KNOWN))
        const seen = ids(raw)
        // the owner's own Lab registers an experiment the database has not met yet
        const fresh = DEMOS.map((d) => d.id).filter((id) => !seen.has(id))
        if (viewer.isAdmin && fresh.length && (await api.register(fresh)) > 0 && live) {
          const again = await api.catalog()
          if (!live) return
          setFlags(readFlags(again, KNOWN))
          return setInCatalog(ids(again))
        }
        // only an answer that is a list says what is missing from it
        if (Array.isArray(raw)) setInCatalog(seen)
      })
      .catch((e: unknown) => {
        /* no catalog: every experiment stays listed, nothing counted — the Lab still plays */
        if (live && noLabYet(e)) setNoFeedback(true)
      })
    return () => {
      live = false
    }
  }, [api, viewer.authed, viewer.isAdmin])
  const all = useMemo(() => entries(DEMOS, flags), [flags])
  const visible = useMemo(() => all.filter((e) => listed(e, listsHidden)), [all, listsHidden])
  const shownDemos = useMemo(() => {
    const ids = new Set(visible.map((e) => e.id))
    return DEMOS.filter((d) => ids.has(d.id))
  }, [visible])

  /** show a toy: what the picker does, what a follow does when the friend it follows moves, and the
      party tour's hop (useBus), which ends no follow because taking the bus already did */
  const show = useCallback((id: DemoId) => {
    setDemo(id)
    setLink(0)
    try {
      localStorage.setItem(KEY, id)
    } catch {
      /* private mode: it applies for this visit */
    }
    /* the address names the toy, so it can be copied, reloaded, and read by a call (party.ts).
       ⚠️ REPLACED, NOT PUSHED: trying ten toys is not ten pages, and Back still leaves the Lab
       the way it always did. replaceState fires no hashchange, so nothing re-routes. */
    const next = toyHash(location.hash, id)
    if (next) {
      history.replaceState(history.state, '', next)
      window.dispatchEvent(new Event(TOY_EVENT))
    }
  }, [])
  /** a toy you chose yourself — which is also how you stop following somebody. ⚠️ THE FOLLOW
      ENDS FIRST, so the `where` the move sends names no leader (party.ts says the stop at once,
      then the move says the toy) */
  const pick = (id: DemoId) => {
    follows.set(null)
    if (!underTheBar() || !/^#lab(\?|$)/.test(location.hash)) return show(id)
    /* where Back puts the focus: the link that brought you to this page, or this button without one */
    const from = pressedFrom.current
    if (!from?.isConnected || from === document.body) pressedFrom.current = document.activeElement
    /* ⚠️ DRAWN FIRST, because the row that goes to the top can be one of the toy's own. Asked before,
       it was a row of the toy you were leaving: the focus went to it and it was gone a moment later,
       so the focus landed on the new toy's first button, where a held Enter pressed it, and Back
       threw the page down to the toy (28 Dec 2026, 33 of 135 toys at 375×812) */
    flushSync(() => show(id))
    bringToy(motionReduced() ? 'auto' : 'smooth')
  }
  const patchFlags = (id: string, patch: Partial<Flags>) =>
    setFlags((was) => {
      const next = new Map(was)
      next.set(id, {
        ...(was.get(id) ?? { featured: false, experiment: false, hidden: false }),
        ...patch,
      })
      return next
    })
  const onAdapter = (adapter: GPUAdapter, format: GPUTextureFormat) =>
    setReport(reportOf(adapter, format))
  const props = { running, setRunning, onAdapter }
  // a demo the owner hid is not offered; somebody who had it open lands on the first one listed
  const at = Math.max(
    0,
    shownDemos.findIndex((d) => d.id === demo),
  )
  const current = shownDemos[at] ?? DEMOS[0]
  /* the toy a followed link names is brought to you once it has been drawn, and a frame later, because
     App puts a section it changes to at the top of the page in its own effect, which runs after this
     one. ⚠️ BUT NOT THE TOY THAT STANDS IN FOR ONE THE OWNER HAS HIDDEN, which may only be known once
     the catalog has answered: then the page goes back to the buttons, unless somebody has taken it on
     from there, where the one pressed says which toy this is */
  const named = current.id === demo
  useEffect(() => {
    if (!link) return
    if (!named) {
      if (settling.current?.()) window.scrollTo({ top: 0, behavior: 'instant' })
      return
    }
    const f = requestAnimationFrame(() => bringToy('auto'))
    return () => cancelAnimationFrame(f)
  }, [link, named, bringToy])
  const currentFlags = flags.get(current.id)

  /* friends in your call, by the toy they are on (src/lab/social/where.ts — friends only) */
  const onToys = useFriendsOnToys()
  const friendsOn = (id: string) => onToys.filter((p) => p.sub === id)
  /* who has just arrived on a toy, so only their dot lands (lab.css, .lab-friend-in). Settled
     before paint, so a new dot is never drawn once without its landing. Nobody lands on the first
     look: a friend who was already there when you opened the Lab did not arrive. */
  const lastOn = useRef<Map<string, string | undefined> | null>(null)
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set())
  useLayoutEffect(() => {
    const was = lastOn.current
    lastOn.current = new Map(onToys.map((p) => [p.id, p.sub]))
    if (was) setArrived(new Set(onToys.filter((p) => was.get(p.id) !== p.sub).map((p) => p.id)))
  }, [onToys])
  /* you, on the board the way your friends see you: only while your toy is going out to them */
  const me = useLabMe()
  const withYou = withWords(friendsOn(current.id).map((p) => p.name))
  const kindOf = useCallback((id: string) => META[id]?.category, [])
  /* ⚠️ WHAT THE DICE MAY LAND ON IS WHAT EVERYBODY CAN OPEN. An admin's picker lists the toys the
     owner hid, and a roll is a pick the whole call is taken to: landing on a hidden one would send
     anybody following to "a toy that isn't in your Lab", and leave them behind. Toys nobody can
     play together, and Gust, are listed here and left out by the dice themselves — 🎲 Surprise us
     and the bus's both (tour.ts's routable: ways.ts, and NEVER_A_STOP's never a tour stop). */
  const rollable = useMemo(() => all.filter((e) => listed(e, false)).map((e) => e.id), [all])
  /* every toy this Lab lists, by id — the only ones the tour's Go may open */
  const toys = useMemo(() => new Map(shownDemos.map((d) => [d.id, d.name])), [shownDemos])

  const counts = useMemo(() => {
    const n = new Map<Category, number>()
    for (const d of shownDemos) {
      const c = META[d.id]?.category
      if (c) n.set(c, (n.get(c) ?? 0) + 1)
    }
    return n
  }, [shownDemos])
  return (
    <div className="lab" ref={lab} {...keys}>
      {viewer.authed && <YourGames />}
      {/* friends on your call, where each of them is on the board (src/lab/social/TourStrip.tsx) */}
      <TourStrip
        current={current.id}
        toys={toys}
        onGo={pick}
        following={following}
        onFollow={follows.set}
        onLead={show}
        filter={filter}
        kindOf={kindOf}
        rollable={rollable}
        onShow={show}
      />
      <div className="lab-filter" role="group" aria-label="Show which kind">
        <button
          className="btn btn-ghost"
          aria-pressed={filter === 'all'}
          onClick={() => chooseFilter('all')}
        >
          All {shownDemos.length}
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            className="btn btn-ghost"
            aria-pressed={filter === c.id}
            onClick={() => chooseFilter(filter === c.id ? 'all' : c.id)}
          >
            {c.label.split(' — ')[0]} {counts.get(c.id) ?? 0}
          </button>
        ))}
      </div>
      <div className="lab-picker" role="group" aria-label="Which experiment" ref={watchPicker}>
        {inPicker(shownDemos, filter, kindOf, current.id, (id) => friendsOn(id).length).map((d) => {
          const other = filter !== 'all' && META[d.id]?.category !== filter
          const friends = friendsOn(d.id)
          const mine = me && current.id === d.id ? me : null
          return (
            <button
              key={d.id}
              className={`btn btn-ghost${other ? ' lab-other' : ''}`}
              aria-pressed={current.id === d.id}
              data-toy={d.id}
              onClick={() => pick(d.id)}
            >
              {d.name}
              {(friends.length > 0 || !!mine) && (
                <>
                  {/* initials in each friend's own colour, the colour of their cursor and their
                      ring on the nav — and the names in words, for a screen reader. Your own
                      token is a hollow ring in YOUR colour, on the toy your call is being told */}
                  <span className="lab-friends" aria-hidden>
                    {mine && (
                      <span
                        className="lab-friend lab-friend-me lab-friend-in"
                        style={{ ['--h' as string]: hueFor(mine) }}
                      />
                    )}
                    {friends.slice(0, 3).map((p) => (
                      <span
                        key={p.id}
                        className={`lab-friend${arrived.has(p.id) ? ' lab-friend-in' : ''}`}
                        style={{ ['--h' as string]: hueFor(p.id) }}
                      >
                        {p.name.trim().charAt(0).toUpperCase() || '?'}
                      </span>
                    ))}
                    {friends.length > 3 && (
                      <span className="lab-friend-more">+{friends.length - 3}</span>
                    )}
                  </span>
                  {friends.length > 0 && (
                    <span className="sr-only">
                      {`, ${friends.map((p) => p.name).join(', ')} ${friends.length === 1 ? 'is' : 'are'} here`}
                    </span>
                  )}
                </>
              )}
            </button>
          )
        })}
      </div>

      {/* the party tour in one line, for somebody scrolled down to the toy: it reads its own store,
          so a countdown ticking in it never renders this page (BusPanel.tsx). Before the Lab's
          own line rather than inside it, so 🚌 is read first and ⭐ Featured after */}
      <BusLine />
      {/* focusable, so a bus button that goes away above it hands the focus here, unscrolled */}
      <p className="lab-line" tabIndex={-1} ref={line}>
        {currentFlags?.featured && <span className="lab-badge">⭐ Featured</span>}
        {currentFlags?.experiment && <span className="lab-badge">🧪 Rough edges</span>}
        {listsHidden && currentFlags?.hidden && (
          <span className="lab-badge lab-badge-off">🙈 Hidden</span>
        )}
        {withYou && <span className="lab-badge lab-with">👥 {withYou}</span>}
        {current.line}
      </p>

      {/* keyed, so a switch is a whole new device rather than one demo inheriting another's; the
          wrapper lays nothing out (display: contents) and is only there to be watched */}
      <div className="lab-toy" ref={watchToy}>
        <current.Demo key={current.id} {...props} />
      </div>
      {LiveProbe && probe && (
        <Suspense fallback={null}>
          <LiveProbe key={current.id} sub={current.id} name={current.name} />
        </Suspense>
      )}

      <LabFeedback
        api={noFeedback ? null : api}
        demo={current.id}
        name={current.name}
        flags={currentFlags}
        viewer={viewer}
        onFlags={patchFlags}
        listed={inCatalog ? inCatalog.has(current.id) : undefined}
      />

      {report && <GpuReport report={report} />}
    </div>
  )
}

/** label and value for each row of the report, in the order they read best */
function facts(report: Report): [string, ReactNode][] {
  return [
    ['Vendor', report.vendor],
    ['Architecture', report.architecture],
    ...(report.description ? [['Description', report.description] as [string, ReactNode]] : []),
    ['Canvas format', <code>{report.format}</code>],
    ...report.limits.map(([name, n]): [string, ReactNode] => [name, shownLimit(name, n)]),
  ]
}

function GpuReport({ report }: { report: Report }) {
  return (
    <details className="lab-report">
      <summary>What your GPU reports</summary>
      {report.software && (
        <p className="lab-warn">
          This is a software renderer — the browser is imitating a GPU on the processor, so expect
          it to be slow. A real graphics card is usually being withheld for a driver reason.
        </p>
      )}
      <dl className="lab-facts">
        {facts(report).map(([name, value]) => (
          <div key={name} className="lab-fact">
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="muted lab-features-head">Optional features: {report.features.length}</p>
      {report.features.length > 0 ? (
        <ul className="lab-features">
          {report.features.map((f) => (
            <li key={f}>
              <code>{f}</code>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">None beyond the core set.</p>
      )}
    </details>
  )
}
