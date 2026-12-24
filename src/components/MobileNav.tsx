import { useEffect, useRef, useState } from 'react'
import { navFor, type Section, type Viewer } from '../nav/places'
import { occupancy, usePartyHere } from '../party/whereEveryone'
import { CouldNotLoad } from '../ui/CouldNotLoad'

/**
 * The phone's navigation. A cramped horizontal scroll strip is the wrong shape for a
 * thumb — this replaces it with two native-feeling pieces:
 *
 *  1. A bottom bar of the daily destinations (thumb zone), with the primary action raised
 *     and accented — Log for members, Sign in / Snake for guests.
 *  2. A full-screen launcher (☰) with a roomy tile for every place you can go, so nothing
 *     is ever hidden past a scroll edge. This is the spacious "dial" — the whole site at a
 *     glance, one tap away.
 *
 * Desktop keeps the top nav untouched; this renders only below the desktop breakpoint.
 */

/**
 * ⚠️ THIS WAS A HAND-WRITTEN COPY OF `Section` AND IT HAD ALREADY DRIFTED. It listed fifteen
 * places and the site has more: `chronicle`, `pictures` and `invite` were all missing, and
 * nothing complained because the launcher cast every place to this type on its way in
 * (`place.id as MobileSection`). A cast is how a second list of the same fact stays quiet —
 * it does not reconcile the two, it just stops asking.
 *
 * This is the exact failure nav/places.ts was written to end, in the exact file whose header
 * tells the story of Paint being missing from the phone for its whole life. So it is an alias
 * now: one list, and adding a room can no longer half-arrive here.
 */
export type MobileSection = Section

type Dest = {
  key: string
  label: string
  icon: string
  section: MobileSection
  tab?: string
  primary?: boolean
}

export function MobileNav({
  active,
  go,
  authed,
  hasAuth,
  viewer,
  onOpenSettings,
  onAppearance,
  suspended,
  onProfile,
  profileFailed,
  unreadChats = 0,
  friendRequests = 0,
}: {
  active: string
  go: (section: MobileSection, tab?: string) => void
  authed: boolean
  hasAuth: boolean
  /** ⚠️ the whole viewer, not loose flags: the shared list asks the questions, not this file */
  viewer: Viewer
  /** raise the settings sheet — it belongs on the bar, not at the top of the screen */
  onOpenSettings: () => void
  /** ⚠️ its own door: theming is the most-used setting here, not a thing to dig for */
  onAppearance: () => void
  suspended: boolean
  onProfile?: () => void
  /** your profile could not be read: said where "My profile" would be, with Retry — see App */
  profileFailed?: { retry: () => void }
  /** what's waiting, so the bar can pip it without opening anything */
  unreadChats?: number
  friendRequests?: number
}) {
  const [open, setOpen] = useState(false)
  const member = authed && !suspended

  // close the launcher on Escape, and whenever the section changes under it
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  useEffect(() => setOpen(false), [active])

  const nav = (d: Dest) => {
    setOpen(false)
    go(d.section, d.tab)
  }
  const isOn = (d: Dest) => active === d.section && !d.tab
  /* the same rings the desktop nav draws — a room cannot show who is in it on one nav and not
     the other, which is the mistake this file's own header comment is about */
  const whoIsWhere = usePartyHere()
  const ring = (d: Dest) => (d.tab ? null : occupancy(whoIsWhere[d.section]))

  /**
   * ⚠️ THE BAR IS HAND-PICKED AND SHOULD STAY THAT WAY — it is the thumb zone, not the site map,
   * and the launcher below already draws every place from nav/places.ts. The list this file's
   * header warns about is the LAUNCHER's, which used to be written out by hand and is why Paint
   * was missing from the phone for its whole life. Four daily destinations is a choice; a second
   * copy of the site map would be the bug.
   *
   * ⚠️ FEED IS ADDED, AND NOTHING WAS DROPPED TO MAKE ROOM — because the bar was measured rather
   * than guessed at. The first version of this line dropped Ratings on the reasoning that five
   * destinations plus the menu would squeeze every target under the tap floor. Measured in the
   * pane at 375: five items are **71×48** and six are **59×48**, with `scrollWidth - clientWidth`
   * of **0**. 59×48 clears WCAG 2.5.8's 24px by a factor of two, so the squeeze was imaginary and
   * a room would have left the thumb zone for nothing.
   *
   * That number went into this comment as a justification BEFORE it was measured, which is the
   * failure CLAUDE.md §2 names exactly: a count used as a justification is a measured number, and
   * a wrong one arguing for a change you were going to make anyway is the kind nothing falsifies.
   */
  const bar: Dest[] = member
    ? [
        { key: 'home', label: 'Home', icon: '🏠', section: 'home' },
        { key: 'feed', label: 'Feed', icon: '📡', section: 'feed' },
        { key: 'circuit', label: 'Circuit', icon: '🏆', section: 'circuit' },
        { key: 'ratings', label: 'Ratings', icon: '⭐', section: 'ratings' },
        { key: 'chat', label: 'Chat', icon: '💬', section: 'chat' },
      ]
    : [
        { key: 'home', label: 'Home', icon: '🏠', section: 'home' },
        { key: 'games', label: 'Games', icon: '🎮', section: 'games', primary: !hasAuth },
        ...(hasAuth
          ? [
              {
                key: 'signin',
                label: 'Sign in',
                icon: '🔑',
                section: 'signin',
                primary: true,
              } as Dest,
            ]
          : []),
        { key: 'contact', label: 'Say hi', icon: '✉️', section: 'contact' },
      ]

  /**
   * Everything you can reach — the launcher grid.
   *
   * ⚠️ THE PLACES COME FROM nav/places.ts, the same list the desktop strip draws from. This
   * array used to be written out by hand and that is exactly how Paint came to be missing here
   * while existing everywhere else: two lists of the same thing, one of them forgotten.
   *
   * The tab shortcuts below are the launcher's OWN, and rightly so — "Quick log" and "Circuits"
   * are two doors into the Circuit rather than two places, and a phone has room to offer them
   * where a desktop strip does not. They are extra doors to a room the shared list already
   * knows about, which is a different thing from a room only this file knows about.
   */
  const shared = navFor(viewer)
  /* ⚠️ BOTH AFTER THE CIRCUIT, since Chat moved up beside Feed (§30b). "Circuits" used to follow
     Chat, which put it straight before 🏆 Circuit once the order changed, reading as the same tile
     twice. Both are doors into the Circuit, so they sit behind it. */
  const extras: Record<string, Dest[]> = {
    circuit: member
      ? [
          { key: 'log', label: 'Quick log', icon: '✏️', section: 'circuit', tab: 'log' },
          { key: 'circuits', label: 'Circuits', icon: '👥', section: 'circuit', tab: 'circuits' },
        ]
      : [],
  }
  const all: Dest[] = shared.flatMap((place) => [
    {
      key: place.id,
      label: place.label,
      icon: place.icon,
      section: place.id,
    },
    ...(extras[place.id] ?? []),
  ])

  /**
   * Publish the bar's real height as `--mnav-h` so anything else pinned to the bottom of the
   * screen can clear it without hardcoding a copy of this number. Same approach as `--nav-h`
   * for the top bar, and for the same reason: the height comes from content and padding, so a
   * label change or a font swap moves it.
   *
   * Below the breakpoint the bar is `display: none`, which measures as 0 — so the token is
   * self-zeroing on desktop and no media query is needed anywhere downstream.
   */
  const barRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = barRef.current
    if (!el) return
    const publish = () => {
      const h = el.getBoundingClientRect().height
      document.documentElement.style.setProperty('--mnav-h', `${Math.round(h)}px`)
    }
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    // ResizeObserver is NOT enough on its own: it doesn't notify for an element that has no
    // box, so crossing the desktop breakpoint — where the bar becomes `display: none` —
    // left the token stuck at its last visible height. The dock then floated 60px too high on
    // desktop. Measured, not theorised: the token read 60px while the bar measured 0.
    const onResize = () => publish()
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    // a font swap grows the labels after mount, which ResizeObserver alone can also miss
    void document.fonts?.ready.then(publish).catch(() => {})
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
      document.documentElement.style.removeProperty('--mnav-h')
    }
  }, [])

  return (
    <>
      <nav className="mnav" aria-label="Primary (mobile)" ref={barRef}>
        {bar.map((d) => (
          <button
            key={d.key}
            className={'mnav-item' + (d.primary ? ' is-primary' : '') + (isOn(d) ? ' is-on' : '')}
            aria-current={isOn(d) ? 'page' : undefined}
            style={ring(d)?.style}
            title={ring(d)?.title}
            onClick={() => nav(d)}
          >
            <span className="mnav-ic" aria-hidden>
              {d.icon}
            </span>
            <span className="mnav-lbl">{d.label}</span>
            {/* ⚠️ Requests count here too. They used to pip the Menu button, because People was
                a tile inside it; the directory is this room's list now, so a request waiting
                on you is waiting HERE, and a pip on Menu would point at a tile that is gone. */}
            {d.key === 'chat' && unreadChats + friendRequests > 0 && (
              <span className="mnav-pip">
                {unreadChats + friendRequests > 9 ? '9+' : unreadChats + friendRequests}
              </span>
            )}
          </button>
        ))}
        <button
          className={'mnav-item' + (open ? ' is-on' : '')}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="mnav-ic" aria-hidden>
            ☰
          </span>
          <span className="mnav-lbl">Menu</span>
        </button>
      </nav>

      {open && (
        <div className="mlaunch" role="dialog" aria-modal="true" aria-label="Go anywhere">
          <button
            className="mlaunch-scrim"
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />
          <div className="mlaunch-sheet">
            <div className="mlaunch-grab" aria-hidden />
            <div className="mlaunch-grid">
              {all.map((d, i) => (
                <button
                  key={d.key}
                  className={'mtile' + (isOn(d) ? ' is-on' : '')}
                  aria-current={isOn(d) ? 'page' : undefined}
                  style={{
                    animationDelay: `${Math.min(i, 8) * 28}ms`,
                    ...ring(d)?.style,
                  }}
                  title={ring(d)?.title}
                  onClick={() => nav(d)}
                >
                  <span className="mtile-ic" aria-hidden>
                    {d.icon}
                  </span>
                  <span className="mtile-lbl">{d.label}</span>
                  {d.key === 'chat' && unreadChats + friendRequests > 0 && (
                    <span className="mnav-pip">{unreadChats + friendRequests}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="mlaunch-foot">
              {/**
               * ⚠️ ONE MENU BUTTON ON THE BAR, not two.
               *
               * Settings had its own button beside this one, so the bar carried two ways into
               * two different panels and you had to know which was which. Settings is a thing
               * you go INTO from "everything you can reach", not a peer of it — so it lives
               * here, and the bar is back to one ☰ with Ratings in the slot it borrowed.
               *
               * It closes the launcher on the way, because two sheets stacked on a phone screen
               * is worse than either of them.
               */}
              {member && (
                <button
                  className="mlaunch-foot-btn"
                  onClick={() => {
                    setOpen(false)
                    onOpenSettings()
                  }}
                >
                  ⚙ Settings
                </button>
              )}
              {/**
               * ⚠️ APPEARANCE GETS ITS OWN DOOR, because folding it into Settings buried it.
               *
               * Reaching it went ☰ → Settings → the Theme row → the paint icon: two menus and
               * four taps for the thing this site is most about changing. It is not a setting
               * you set once like a call sound; it is the reason people come back. One tap from
               * the launcher, straight into the dialog.
               */}
              <button
                className="mlaunch-foot-btn"
                onClick={() => {
                  setOpen(false)
                  onAppearance()
                }}
              >
                🎨 Appearance
              </button>
              {!onProfile && member && profileFailed && (
                <CouldNotLoad what="your profile" onRetry={profileFailed.retry} />
              )}
              {onProfile && member && (
                <button
                  className="mlaunch-foot-btn"
                  onClick={() => {
                    setOpen(false)
                    onProfile()
                  }}
                >
                  🧑 My profile
                </button>
              )}
              {/**
               * ⚠️ NO THEME BUTTON HERE. There was one, and it was the worse of two.
               *
               * The cog in the header carries a theme PICKER — light, dark, alt and the full
               * appearance dialog — and it stays tappable while this launcher is open, because
               * the header sits above the overlay. This one was a blind CYCLE: same word, same
               * corner of the screen, different behaviour, and no way to tell which you were
               * about to get. Two doors to one setting is a nuisance; two doors that do
               * different things is a trap.
               *
               * Profile and Sign out below are duplicated too, but harmlessly — they do exactly
               * what the cog's versions do, and a launcher is a reasonable place to find them.
               */}
              {/**
               * ⚠️ SIGN OUT IS NOT DOWN HERE ANY MORE, and Close is.
               *
               * This sheet opens from ☰ at the bottom of the screen, so its last row is whatever
               * your thumb is already resting on — and that row was Sign out. Measured the same
               * hazard in the settings sheet: the trigger at y=759, Sign out at y=758. Signing
               * out now lives with the rest of your account inside Settings, one deliberate tap
               * further, and the thing under your thumb is the way out.
               *
               * A scrim behind the sheet already closed it. Nothing said so.
               */}
              <button className="mlaunch-foot-btn is-close" onClick={() => setOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
