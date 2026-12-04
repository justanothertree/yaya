import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { PartyHere } from '../party/party'
import { occupancy } from '../party/whereEveryone'
import { stripOf, type GroupId, type Place, type Section } from './places'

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
    const outside = (e: PointerEvent) => {
      const at = e.target as Node | null
      if (at && scrollRef.current?.querySelector('.nav-group.is-open')?.contains(at)) return
      close()
    }
    links?.addEventListener('scroll', close, { passive: true })
    window.addEventListener('resize', close)
    document.addEventListener('pointerdown', outside)
    return () => {
      links?.removeEventListener('scroll', close)
      window.removeEventListener('resize', close)
      document.removeEventListener('pointerdown', outside)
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
 * rooms as a convenience, and Escape closes the panel and returns focus to the button.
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
     cog, so at a large text size it could run off the right of the window */
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel || left === null) return
    const over = panel.getBoundingClientRect().right - (window.innerWidth - 8)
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
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      onClose()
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
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      buttonRef.current?.focus()
    }
  }

  return (
    <span
      className={'nav-group' + (open ? ' is-open' : '')}
      /* focus leaving the group closes it, so Tab never walks out past an open panel */
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) onClose()
      }}
    >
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
