import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { PartyHere } from '../party/party'
import { occupancy } from '../party/whereEveryone'
import { stripOf, type GroupId, type Place, type Section } from './places'

/**
 * What on the strip says where you are: the current place's own link, or the ▾ of the group
 * holding it. App scrolls it into view when the room changes.
 *
 * ⚠️ KEPT BESIDE THE MARKUP IT DESCRIBES, BECAUSE IN APP IT WENT STALE WITHOUT A SOUND. It was
 * `.nav-links a[aria-current="page"]`, written when every room had a link of its own. A grouped
 * room's link exists only while its panel is open, so for every room under a ▾ it matched
 * nothing and the effect did nothing: where the strip overflows — a narrow desktop window at a
 * large text size — the lit ▾ stayed under the edge fade. NavStrip.test.tsx asks this of every
 * place on the strip.
 *
 * `>` keeps an open panel's own aria-current link out of it — that link is inside `.nav-links`
 * too, and it is the ▾ that has to be on screen. A ⚙ menu place has nothing on the strip, and
 * matches nothing.
 */
export const STRIP_HERE =
  '.nav-links > a[aria-current="page"], .nav-links .nav-group-btn.is-current'

/**
 * The desktop strip: a link per place of its own, and a ▾ per group (OPEN-DECISIONS §30b).
 *
 * ⚠️ IT DRAWS WHAT IT IS GIVEN. `places` is `navFor(viewer)`, the list the phone launcher and the
 * arrow keys read, and `stripOf` decides the shape — so a room cannot be on the phone and missing
 * here. NavStrip.test.tsx renders this and asks that every offered place can be reached from it
 * or from the ⚙ menu.
 *
 * ⚠️ A GROUP'S ROOMS OPEN BELOW THE STRIP, NOT INSIDE IT. The links scroll sideways, and
 * `overflow-x: auto` clips anything positioned inside the scroller. So the panel is positioned
 * against `.nav-scroll`, which is outside the clip, and placed under its button by measuring.
 * It stays next to its button in the DOM, so Tab goes from Trackers into its rooms and on to
 * Play. The edge fade is a mask on the links, and a mask clips everything painted inside them,
 * positioned or not — so the fade is dropped while a group is open.
 */
export function NavStrip({
  places,
  active,
  onGo,
  whoIsWhere,
}: {
  /** what this viewer is offered, in order: `navFor(viewer)` */
  places: readonly Place[]
  active: Section
  onGo: (s: Section) => void
  /** who from your call is standing in which room: `usePartyHere()` */
  whoIsWhere: Record<string, PartyHere[]>
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const linksRef = useRef<HTMLDivElement>(null)
  /** the open group, and where its panel's left edge sits within `.nav-scroll` */
  const [open, setOpen] = useState<{ id: GroupId; left: number } | null>(null)

  /* Which way there is more strip to see. Drives the edge fade AND the arrows: a phone can swipe
     the strip, but on a mouse nothing said links existed off the edge, let alone reached them.
     Directional on purpose: fading the left edge while scrolled hard left dims a link that is not
     cut off. */
  const [more, setMore] = useState({ l: false, r: false })
  useEffect(() => {
    const el = linksRef.current
    if (!el) return
    const check = () => {
      const l = el.scrollLeft > 2
      const r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
      setMore((p) => (p.l === l && p.r === r ? p : { l, r }))
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    // the link set itself changes on sign-in / admin, not just on resize
    const mo = new MutationObserver(check)
    mo.observe(el, { childList: true, subtree: true })
    el.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => {
      ro.disconnect()
      mo.disconnect()
      el.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
    }
  }, [])
  const nudge = (dir: 1 | -1) =>
    linksRef.current?.scrollBy({
      left: dir * linksRef.current.clientWidth * 0.75,
      behavior: 'smooth',
    })

  /* a panel is placed once, under its button, so anything that moves the button closes it:
     the strip scrolling, the window resizing, and of course going somewhere */
  useEffect(() => setOpen(null), [active])
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(null)
    const links = linksRef.current
    /** the open group: its ▾ and its panel */
    const group = () => scrollRef.current?.querySelector('.nav-group.is-open')
    const inGroup = (at: EventTarget | null) => !!at && !!group()?.contains(at as Node)
    /**
     * ⚠️ CAPTURED, LIKE `escape` BELOW AND FOR THE SAME REASON. A room is allowed to keep a press
     * to itself — the piano roll stops the pointerdown on a note it is about to drag, a canvas
     * window stops the one on its resize handle — and React stops it at its root, so heard on the
     * way back up this never ran. Those presses move no focus either, so nothing else closed the
     * panel: it stayed open over the room being edited, and the next Escape was spent on it.
     */
    const outside = (e: PointerEvent) => {
      if (!inGroup(e.target)) close()
    }
    /**
     * ⚠️ FOCUS LANDING SOMEWHERE ELSE CLOSES IT; FOCUS GOING NOWHERE DOES NOT. This was an onBlur
     * on the group that closed whenever focus left for anything outside it, and nothing at all
     * counted as outside. Safari does not focus a link or a button on a mouse press, it takes
     * focus away — so with focus in a group by keyboard, pressing one of its rooms closed the
     * panel on mousedown, before the click, and nothing navigated; and pressing the ▾ to close
     * it closed it and then opened it again. Chrome did the same for a press in the panel's own
     * padding. A press anywhere else is `outside`'s already.
     *
     * ⚠️ ASKED OF THE DOCUMENT, NOT OF THE GROUP, because a blur needs focus to have been inside
     * to begin with — and after a mouse press on the ▾ in Safari it never was. Tab walking out
     * past the panel lands on something, and so does a dialog opened by a key (? for What's
     * here), which takes focus as it mounts. That second one is what `escape` below relies on.
     */
    const elsewhere = (e: FocusEvent) => {
      if (!inGroup(e.target)) close()
    }
    /**
     * ⚠️ ESCAPE IS HEARD AT THE DOCUMENT, WHEREVER FOCUS IS. It was an onKeyDown on the ▾ and on
     * the panel, which hear a key only while focus is inside them — and Safari leaves focus on
     * <body> after a mouse press, so there Escape did nothing at all.
     *
     * ⚠️ AND IT IS SPENT HERE. The rooms listen for Escape on `window` and do not ask whether it
     * was used: the piano roll closes its editor, Paint drops the selection. `preventDefault`
     * alone closed the panel AND did that. Stopped at the document, the key never reaches a
     * bubble listener on window.
     *
     * ⚠️ IN THE CAPTURE PHASE, because the panel is what is on top of the screen and the press is
     * meant for it: capturing takes the key before anything under React's root can act on it, or
     * stop it short of here. And on `document` rather than `window`, so the photo viewer — which
     * captures on window, and sits over everything — is still asked first, by where it listens
     * rather than by who happened to mount first.
     *
     * ⚠️ WHICH WOULD ROB A DIALOG, IF A GROUP COULD BE OPEN UNDER ONE. Modal and What's here
     * close on Escape from window's bubble phase, after this in either phase. A group cannot be
     * open there: the press that opens a dialog is a press outside the group, and a dialog takes
     * focus as it mounts, which is `elsewhere`.
     *
     * (`globalThis.KeyboardEvent`: this file imports React's type under that name, and this one
     * is the browser's.)
     */
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      const button = group()?.querySelector<HTMLElement>('.nav-group-btn')
      close()
      button?.focus()
    }
    links?.addEventListener('scroll', close, { passive: true })
    window.addEventListener('resize', close)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', elsewhere)
    document.addEventListener('keydown', escape, true)
    return () => {
      links?.removeEventListener('scroll', close)
      window.removeEventListener('resize', close)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', elsewhere)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  const toggle = (id: GroupId, button: HTMLElement) => {
    if (open?.id === id) return setOpen(null)
    const frame = scrollRef.current?.getBoundingClientRect()
    setOpen({ id, left: button.getBoundingClientRect().left - (frame?.left ?? 0) })
  }

  return (
    <div
      ref={scrollRef}
      /* no fade and no arrows while a group is open — see the header: the fade is a mask, and
         an arrow would scroll the button out from under its own panel */
      className={
        'nav-scroll' + (more.l && !open ? ' can-l' : '') + (more.r && !open ? ' can-r' : '')
      }
      /* ⚠️ EVERY PLACE IT WAS GIVEN, SAID WHERE A SCRIPT CAN READ IT. scripts/mobile-audit.js
         walks the rooms the nav offers, and it used to find them as links in here. A grouped
         room is a link only while its panel is open and a ⚙ menu place is never one, so the
         sweep visited two or three rooms and called the site clean. This is the list itself —
         the one the phone launcher and the ⚙ menu also draw from — so it cannot be short of a
         room either of them shows. */
      data-places={places.map((p) => p.id).join(' ')}
    >
      {/* the arrows are a pointer affordance: touch already swipes this strip, and the keyboard
          reaches the links by tabbing (which scrolls them into view), so they stay out of the
          tab order rather than adding two dead stops to it */}
      <button
        className="nav-arrow nav-arrow-l"
        onClick={() => nudge(-1)}
        tabIndex={-1}
        aria-hidden
        title="More"
      >
        ‹
      </button>
      <div className="nav-links" ref={linksRef}>
        {stripOf(places).map((item) =>
          item.kind === 'place' ? (
            <PlaceLink
              key={item.place.id}
              place={item.place}
              active={active}
              onGo={onGo}
              people={whoIsWhere[item.place.id]}
            />
          ) : (
            <Group
              key={item.id}
              id={item.id}
              label={item.label}
              rooms={item.places}
              active={active}
              onGo={onGo}
              whoIsWhere={whoIsWhere}
              left={open?.id === item.id ? open.left : null}
              onToggle={toggle}
              onClose={() => setOpen(null)}
            />
          ),
        )}
      </div>
      <button
        className="nav-arrow nav-arrow-r"
        onClick={() => nudge(1)}
        tabIndex={-1}
        aria-hidden
        title="More"
      >
        ›
      </button>
    </div>
  )
}

/** One place's link, with the ring of whoever from your call is standing in it. */
function PlaceLink({
  place,
  active,
  onGo,
  people,
}: {
  place: Place
  active: Section
  onGo: (s: Section) => void
  people: PartyHere[] | undefined
}) {
  /* drawn inside the link because the strip clips anything that leaves it */
  const mark = occupancy(people)
  return (
    <a
      href={`#${place.id}`}
      onClick={() => onGo(place.id)}
      aria-current={active === place.id ? 'page' : undefined}
      style={mark?.style}
      title={mark?.title}
    >
      {place.label}
      {mark && <span className="sr-only"> — {mark.label}</span>}
    </a>
  )
}

/**
 * A group's ▾ and, while open, its rooms.
 *
 * ⚠️ A DISCLOSURE, NOT A MENU. These are links to pages, so they stay links. `role="menu"` would
 * make a screen reader expect arrow keys alone and take Tab away. Up and Down move between the
 * rooms as a convenience, and Escape closes the panel and returns focus to the button. Escape
 * and "focus went somewhere else" are NavStrip's, asked of the document while a group is open —
 * neither can be heard from in here when focus is not in here, which is where Safari leaves it.
 */
function Group({
  id,
  label,
  rooms,
  active,
  onGo,
  whoIsWhere,
  left,
  onToggle,
  onClose,
}: {
  id: GroupId
  label: string
  rooms: readonly Place[]
  active: Section
  onGo: (s: Section) => void
  whoIsWhere: Record<string, PartyHere[]>
  /** where the panel sits, or null while closed */
  left: number | null
  onToggle: (id: GroupId, button: HTMLElement) => void
  onClose: () => void
}) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const open = left !== null
  const panelId = `nav-group-${id}`
  const here = rooms.some((r) => r.id === active)
  /** the first Down on a closed button opens it AND lands on a room, which takes a render */
  const focusFirst = useRef(false)

  /**
   * ⚠️ A GROUP HEADER SHOWS A RING IF ANYBODY IS IN ANY OF ITS ROOMS. Each room's link draws its
   * own ring, and a closed group hides those links — so without this, grouping would have
   * hidden the one sign that a friend had walked into Paint.
   */
  const occupied = rooms.filter((r) => (whoIsWhere[r.id] ?? []).length > 0)
  const mark = occupancy(occupied.flatMap((r) => whoIsWhere[r.id] ?? []))
  const where = occupied
    .map((r) => {
      const names = (whoIsWhere[r.id] ?? []).map((p) => p.name)
      const who =
        names.length === 1
          ? names[0]
          : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
      return `${who} in ${r.label}`
    })
    .join(' · ')

  /* keep the panel on screen: it opens under its button's left edge, and Play sits near the
     cog, so it would run off the right of the window.
     ⚠️ THE PAGE'S WIDTH, NOT `innerWidth`, which counts the scroll bar this site always has. The
     bar is wider than the 8px left here, so the panel's right edge was drawn under it.
     (Its foot is index.css's: .nav-drop.) */
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel || left === null) return
    const over = panel.getBoundingClientRect().right - (document.documentElement.clientWidth - 8)
    panel.style.left = `${over > 0 ? left - over : left}px`
    if (focusFirst.current) {
      focusFirst.current = false
      panel.querySelector('a')?.focus()
    }
  }, [left])

  const links = () => [...(panelRef.current?.querySelectorAll('a') ?? [])]
  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (open) return links()[0]?.focus()
      focusFirst.current = true
      onToggle(id, e.currentTarget)
    }
  }
  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = links()
    const at = all.indexOf(document.activeElement as HTMLAnchorElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      all[(at + step + all.length) % all.length]?.focus()
    }
  }

  return (
    <span className={'nav-group' + (open ? ' is-open' : '')}>
      <button
        ref={buttonRef}
        type="button"
        className={'nav-group-btn' + (here ? ' is-current' : '')}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={(e) => onToggle(id, e.currentTarget)}
        onKeyDown={onButtonKey}
        style={mark?.style}
        title={mark ? where : undefined}
      >
        {label}
        <span className="nav-group-caret" aria-hidden>
          ▾
        </span>
        {here && (
          <span className="sr-only"> — you are in {rooms.find((r) => r.id === active)?.label}</span>
        )}
        {mark && <span className="sr-only"> — {where}</span>}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          className="nav-drop"
          style={{ left }}
          onKeyDown={onPanelKey}
        >
          {rooms.map((place) => {
            const ring = occupancy(whoIsWhere[place.id])
            return (
              <a
                key={place.id}
                href={`#${place.id}`}
                onClick={() => {
                  onGo(place.id)
                  onClose()
                  /* ⚠️ THE ROOM YOU ARE ALREADY IN GOES NOWHERE, so nothing else takes focus.
                     Closing unmounts this link and focus fell to <body> with it — and on the
                     canvas, pressing the room you are in is how you pan back to its window, so
                     it is a press people make. A real change of room is App's to handle: it
                     moves focus to <main>, and this must not fight it. */
                  if (place.id === active) buttonRef.current?.focus()
                }}
                aria-current={active === place.id ? 'page' : undefined}
                style={ring?.style}
                title={ring?.title}
              >
                <span className="nav-drop-ic" aria-hidden>
                  {place.icon}
                </span>
                {place.label}
                {ring && <span className="sr-only"> — {ring.label}</span>}
              </a>
            )
          })}
        </div>
      )}
    </span>
  )
}
