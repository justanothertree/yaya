import { describe, expect, it } from 'vitest'
import { boutFromHash } from '../pets/boutInvite'
import {
  ALL_SECTIONS,
  errandEnds,
  gameFromHash,
  gamesEntrance,
  landingOf,
  MINIONS_AT,
  menuFor,
  minionErrand,
  NAV_GROUPS,
  navFor,
  parkAsked,
  parkWith,
  PLACES,
  SECTION_ALIASES,
  SECTION_TITLES,
  sectionOf,
  signInEnds,
  signInFrom,
  stripOf,
  suspendedAway,
  type Section,
  type StripItem,
  type Viewer,
} from './places'

/**
 * The file this tests exists because Paint was missing from the phone for its entire life — a
 * fact written down in six places with one copy wrong. It had no test, which left the thing that
 * prevents the sixth list resting on nobody forgetting.
 *
 * ⚠️ WHAT THIS DELIBERATELY DOES NOT DO IS RESTATE THE LIST. A test that holds its own array of
 * room ids is the seventh copy, and it rots the same way the other six did. So every assertion
 * below is either a RULE quantified over PLACES, or a claim about one named room and why it is
 * where it is.
 */

const viewer = (over: Partial<Viewer> = {}): Viewer => ({
  financeOn: true,
  authed: false,
  suspended: false,
  isAdmin: false,
  canFinance: false,
  ...over,
})

/** nobody signed in — the state a first-time visitor is in */
const visitor = viewer()
/** signed in, in good standing, nothing special granted */
const memberV = viewer({ authed: true })
const suspendedV = viewer({ authed: true, suspended: true })
/** a build with no members' side at all */
const noFinanceV = viewer({ authed: true, financeOn: false })

const offered = (v: Viewer) => navFor(v).map((p) => p.id)

/** the rooms a plain member is offered and a visitor is not — derived, never typed out */
const membersOnly = PLACES.filter((p) => p.nav(memberV) && !p.nav(visitor)).map((p) => p.id)

describe('chronicle has a place', () => {
  it('is offered to a member', () => {
    expect(offered(memberV)).toContain('chronicle')
  })

  /**
   * Signed out it renders an explainer and a Sign in button rather than bouncing, which is right
   * for a member who opens a link while logged out — but it is not advertised to a visitor, the
   * same as Chat and People. The "What's here" index is built from navFor, so this is also what
   * keeps that dialog honest in both directions.
   */
  it('is not offered to a visitor, a suspended member, or a build with no members side', () => {
    expect(offered(visitor)).not.toContain('chronicle')
    expect(offered(suspendedV)).not.toContain('chronicle')
    expect(offered(noFinanceV)).not.toContain('chronicle')
  })

  it('is routable, titled and spelled the one way', () => {
    expect(ALL_SECTIONS).toContain('chronicle')
    expect(sectionOf('#chronicle')).toBe('chronicle')
    expect(SECTION_TITLES.chronicle).toBeTruthy()
  })
})

/**
 * Pictures is the one room deliberately taken OFF the nav while staying reachable, so both
 * halves are worth pinning: re-listing it would undo a decision, and dropping the route would
 * break a bookmark. "i dont want pictures as its own module but more so just a function to be
 * used with other things" — the function is AddPicture; what is left is a gallery, and its door
 * is in Account.
 */
describe('pictures is routable and unlisted', () => {
  it('is offered to nobody, not even an admin', () => {
    for (const v of [
      visitor,
      memberV,
      suspendedV,
      noFinanceV,
      viewer({ authed: true, isAdmin: true }),
    ])
      expect(offered(v)).not.toContain('pictures')
  })

  it('still answers to its own link', () => {
    expect(ALL_SECTIONS).toContain('pictures')
    expect(sectionOf('#pictures')).toBe('pictures')
    expect(SECTION_TITLES.pictures).toBeTruthy()
  })
})

describe('who is offered what', () => {
  /**
   * The rule, not a list: whatever is behind the members' door stays behind it when the door is
   * shut. Suspension and a build without the members' side are the two ways it shuts, and a room
   * that answered only one of them would be the Paint bug wearing a different hat.
   */
  it('withholds every members-only room from a suspended member', () => {
    expect(membersOnly.length).toBeGreaterThan(0)
    for (const id of membersOnly) expect(offered(suspendedV)).not.toContain(id)
  })

  it('withholds every members-only room where there is no members side', () => {
    for (const id of membersOnly) expect(offered(noFinanceV)).not.toContain(id)
  })

  /** an invite you were sent and somebody's profile are routable and never advertised */
  it('never offers a place that answers false to everyone', () => {
    const everyone = [
      visitor,
      memberV,
      suspendedV,
      noFinanceV,
      viewer({ authed: true, isAdmin: true }),
    ]
    const unlisted = PLACES.filter((p) => everyone.every((v) => !p.nav(v))).map((p) => p.id)
    expect(unlisted).toContain('invite')
    expect(unlisted).toContain('profile')
    for (const v of everyone) for (const id of unlisted) expect(offered(v)).not.toContain(id)
  })

  it('keeps Admin to admins', () => {
    expect(offered(memberV)).not.toContain('admin')
    expect(offered(viewer({ authed: true, isAdmin: true }))).toContain('admin')
  })
})

describe('the list itself', () => {
  it('names each place once', () => {
    expect(new Set(ALL_SECTIONS).size).toBe(ALL_SECTIONS.length)
  })

  it('gives every place a word, a glyph and a title', () => {
    for (const p of PLACES) {
      expect(p.label.trim(), p.id).not.toBe('')
      expect(p.icon.trim(), p.id).not.toBe('')
      expect(p.title.trim(), p.id).not.toBe('')
    }
  })
})

describe('old links still land', () => {
  /**
   * ⚠️ THE CHAIN THE FILE'S OWN COMMENT SAYS NOTHING TESTS. `#pets` was pointed at `games`
   * rather than at `minions` precisely so that no alias resolves through another one, and until
   * now that was a decision kept by hand.
   */
  it('resolves every alias to a real section, and never to another alias', () => {
    for (const [from, to] of Object.entries(SECTION_ALIASES)) {
      expect(ALL_SECTIONS, from).toContain(to)
      expect(Object.keys(SECTION_ALIASES), from).not.toContain(to)
      expect(sectionOf('#' + from)).toBe(to)
    }
  })

  /**
   * ⚠️ NAMED, THOUGH THE LOOP ABOVE ALREADY WALKS IT, and the difference is the regression that
   * matters. The loop checks that every alias which EXISTS resolves; delete the `now:` line and
   * it passes, because there is nothing left to walk. Now was a tab in the nav for weeks before
   * it folded into Chronicle's Day half, so the word is in people's history and in any link
   * already sent — and a word that quietly stops being a door is the failure this file was
   * written after.
   */
  it('still lands #now on Chronicle, which is where the room went', () => {
    expect(sectionOf('#now')).toBe('chronicle')
    expect(ALL_SECTIONS).not.toContain('now')
  })

  /**
   * ⚠️ NAMED FOR THE SAME REASON #now IS. People was a room of its own until it became Chat's
   * left-hand side; the word is in the accept-an-invite page, in the bell's friend-request
   * notice on any tab open across the deploy, and in what somebody would type.
   */
  it('still lands #people on Chat, which is where the directory went', () => {
    expect(sectionOf('#people')).toBe('chat')
    expect(ALL_SECTIONS).not.toContain('people')
  })

  it('keeps the query a challenge link carries', () => {
    expect(sectionOf('#snake?room=abc')).toBe('games')
  })

  it('reads a Circuit link that means Chat', () => {
    expect(sectionOf('#circuit?tab=chat')).toBe('chat')
    expect(sectionOf('#circuit')).toBe('circuit')
  })

  it('falls back to home rather than nowhere', () => {
    expect(sectionOf('')).toBe('home')
    expect(sectionOf('#')).toBe('home')
    expect(sectionOf('#nothing-by-this-name')).toBe('home')
  })

  it('routes every section it lists', () => {
    for (const id of ALL_SECTIONS) expect(sectionOf('#' + id), id).toBe(id as Section)
  })
})

/**
 * Where a visit starts (OPEN-DECISIONS §30a): "Members land on Feed, only when there is no hash or
 * straight after signing in; a typed #home still opens the portfolio, and visitors are unchanged."
 *
 * ⚠️ "NOT KNOWN YET" IS NOT A VIEWER App EVER HANDS THIS. App boots from the session stored in the
 * browser, so the first paint always has an answer, right or wrong; correcting a wrong one is
 * useLanding's job and is tested there. The one visit that truly starts unknown — a sign-in link,
 * its session still in the address — starts at an address that is not bare, so it is in the
 * table below as a hash, read as a visitor.
 */
describe('where a visit starts', () => {
  const adminV = viewer({ authed: true, isAdmin: true, canFinance: true })
  /** everybody who has a Feed of their own, and everybody who does not */
  const withFeed = { member: memberV, 'an admin with Investments': adminV }
  const withoutFeed = {
    visitor,
    'a suspended member': suspendedV,
    'a member on a build with no members side': noFinanceV,
  }
  const everybody = { ...withFeed, ...withoutFeed }

  it('takes a member who opens the bare address to Feed', () => {
    for (const [who, v] of Object.entries(withFeed)) {
      expect(landingOf('', v), who).toBe('feed')
      expect(landingOf('#', v), who).toBe('feed')
    }
  })

  /** a visitor exactly as before, and nobody is landed on a Feed that has nothing for them */
  it('leaves everybody without a Feed on the portfolio at the bare address', () => {
    for (const [who, v] of Object.entries(withoutFeed)) {
      expect(landingOf('', v), who).toBe('home')
      expect(landingOf('#', v), who).toBe('home')
    }
  })

  it('opens a typed #home on the portfolio, for a member too', () => {
    for (const [who, v] of Object.entries(everybody))
      expect(landingOf('#home', v), who).toBe('home')
  })

  /**
   * ⚠️ ANY HASH IS SOMEBODY ASKING FOR A ROOM, and who is reading must not change which. Asked of
   * every routable id, every old word, and the links that only work by their query, for everybody.
   */
  it('opens the room any hash names, whoever is reading', () => {
    for (const [who, v] of Object.entries(everybody)) {
      for (const id of ALL_SECTIONS) expect(landingOf('#' + id, v), `${who} #${id}`).toBe(id)
      for (const [word, room] of Object.entries(SECTION_ALIASES))
        expect(landingOf('#' + word, v), `${who} #${word}`).toBe(room)
      expect(landingOf('#circuit?tab=chat', v), who).toBe('chat')
      expect(landingOf('#snake?room=abc', v), who).toBe('games')
      expect(landingOf('#invite?token=abc', v), who).toBe('invite')
      expect(landingOf('#nothing-by-this-name', v), who).toBe('home')
      /* a sign-in link before supabase-js has read it: not bare, so not answered by who you are */
      expect(landingOf('#access_token=a&refresh_token=b&type=signup', v), who).toBe('home')
    }
  })
})

/**
 * ⚠️ THE SPELLING ON SCREEN MUST BE A DOOR, which is the general form of a real miss: the
 * visualiser's id is `visualizer` and every word the site shows for it is "Visualiser", so the one
 * spelling anybody could read was the one the URL refused — it landed on home, silently, which is
 * indistinguishable from a typo on the reader's part.
 *
 * Asked of every room with a ONE-WORD label rather than of that room by name, so the next rename
 * that changes a label without changing an id is caught by the same line. Multi-word labels are
 * excluded deliberately: nobody types `#acceptinvite`.
 */
describe('a room can be reached by the name it shows', () => {
  it('resolves every one-word label as a hash', () => {
    const missed: string[] = []
    for (const p of PLACES) {
      const word = p.label.trim()
      if (/\s/.test(word)) continue
      if (sectionOf('#' + word.toLowerCase()) !== p.id) missed.push(`${word} → ${p.id}`)
    }
    expect(missed).toEqual([])
  })

  /** the one that was wrong, named, so the reason this test exists stays legible */
  it('takes the visualiser by its British spelling and its American id', () => {
    expect(sectionOf('#visualiser')).toBe('visualizer')
    expect(sectionOf('#visualizer')).toBe('visualizer')
  })

  /** an alias must point at a real room, never at another alias */
  it('resolves every alias in one hop', () => {
    for (const [from, to] of Object.entries(SECTION_ALIASES)) {
      expect(ALL_SECTIONS).toContain(to)
      expect(SECTION_ALIASES[to]).toBeUndefined()
      expect(sectionOf('#' + from)).toBe(to)
    }
  })
})

/**
 * Which game the games room opens, given the hash the tab arrived with and the hash it has now.
 *
 * ⚠️ THE ONE IT ARRIVED WITH USED TO WIN WHENEVER IT WAS A GAMES HASH, so a tab opened on
 * `#games` — or refreshed while on the Minions room, whose address bar says `#games` — opened
 * the menu for every later link, including `#games?play=minions`. Paint's "find them in 🐾
 * Minions" could not be a link that worked in exactly the tabs most likely to follow it.
 */
describe('the game a hash names', () => {
  it('follows a link that names a game, whatever the tab landed on', () => {
    for (const landed of ['', '#home', '#games', '#paint', '#minions', '#snake?room=abc'])
      expect([landed, gameFromHash(landed, '#games?play=minions')]).toEqual([landed, 'minions'])
  })

  /* ⚠️ the alias case the landing hash exists for: App rewrites `#minions` to `#games` first */
  it('still opens the room a tab arrived for, once the address bar has been rewritten', () => {
    expect(gameFromHash('#minions', '#games')).toBe('minions')
    expect(gameFromHash('#pets', '#games')).toBe('minions')
    expect(gameFromHash('#snake?room=abc', '#games?room=abc')).toBe('snake')
  })

  it('opens the menu when neither hash names a game', () => {
    expect(gameFromHash('#paint', '#games')).toBeNull()
    expect(gameFromHash('#home', '#games')).toBeNull()
    expect(gameFromHash('', '#games')).toBeNull()
  })

  /* ⚠️ `?room=` is Chat's too — see App's room links — so only a games base may name Snake */
  it('does not take a chat thread for a snake room', () => {
    expect(gameFromHash('#home', '#chat?room=abc')).toBeNull()
    expect(gameFromHash('#games', '#chat?room=abc')).toBeNull()
  })

  it('takes a park invite and a play= from the current hash over an older landing', () => {
    expect(gameFromHash('#snake?room=abc', '#games?play=park&park=host')).toBe('park')
    expect(gameFromHash('#minions', '#games?play=snake')).toBe('snake')
  })
})

/**
 * The games room's way in, over a whole visit.
 *
 * ⚠️ THE LANDING HASH IS GOOD FOR ONE OPENING. It is kept because App rewrites an alias like
 * `#minions` to a bare `#games` before the room mounts — but it was asked on EVERY mount and every
 * hashchange for the life of the tab, so a tab opened from a Snake challenge reopened Snake each
 * time Games was pressed in the nav, and a pinned games window jumped back to the landing game
 * whenever somebody walked to `#paint`.
 */
describe('the games room, over a visit', () => {
  it('opens a Snake challenge on the first mount, and the menu when Games is pressed later', () => {
    const e = gamesEntrance('#snake?room=abc')
    /* App keeps the query when it rewrites the alias, so either hash the mount sees is Snake */
    expect(e.onMount('#snake?room=abc')).toBe('snake')
    expect(e.onMount('#games?room=abc')).toBe('snake')
    e.opened()
    /* walked to #paint, the room unmounted; the nav's Games link is a bare #games */
    expect(e.onMount('#games')).toBeNull()
    /* or pressed from the room's own menu, which never writes the hash back */
    expect(e.onHash('#games')).toBeNull()
  })

  it('opens the Minions room a tab landed on, once', () => {
    for (const landed of ['#minions', '#pets']) {
      const e = gamesEntrance(landed)
      /* before App's rewrite and after it */
      expect([landed, e.onMount(landed), e.onMount('#games')]).toEqual([
        landed,
        'minions',
        'minions',
      ])
      e.opened()
      expect([landed, e.onMount('#games')]).toEqual([landed, null])
    }
  })

  /* ⚠️ "Navigating to #paint names no game, so this leaves the room on whatever it was showing" */
  it('leaves a pinned games window alone when somebody walks to a page that names no game', () => {
    for (const landed of ['#snake?room=abc', '#minions', '#pets', '#games?play=park&park=host']) {
      const e = gamesEntrance(landed)
      e.onMount(landed)
      e.opened()
      for (const to of ['#paint', '#chat', '#chat?room=abc', '#home', '#games'])
        expect([landed, to, e.onHash(to)]).toEqual([landed, to, null])
    }
  })

  it('still follows a later link that names a game, on a hashchange or a mount', () => {
    const e = gamesEntrance('#minions')
    e.opened()
    expect(e.onHash('#games?room=xyz')).toBe('snake')
    expect(e.onHash(MINIONS_AT)).toBe('minions')
    expect(e.onMount('#games?play=park&park=host')).toBe('park')
  })

  /* ⚠️ React renders a mount twice in development and may throw a render away; only a COMMITTED
     mount spends the landing hash, or StrictMode alone would open the menu for #minions */
  it('keeps the landing hash for every render until a mount is committed', () => {
    const e = gamesEntrance('#minions')
    for (let i = 0; i < 3; i++) expect(e.onMount('#games')).toBe('minions')
  })

  it('opens the menu for a tab that landed on no game, from the first mount', () => {
    for (const landed of ['', '#home', '#paint', '#games', '#chat?room=abc']) {
      const e = gamesEntrance(landed)
      expect([landed, e.onMount('#games')]).toEqual([landed, null])
    }
  })
})

describe('the way into the Minions room', () => {
  /**
   * ⚠️ NOT `#minions`. That is an alias, so App rewrites it to a bare `#games` before a room that
   * was not already open can read it, and the games room then has only the landing hash to go on
   * — which is the menu in most tabs. A hash whose base IS its section is left alone, query and
   * all.
   */
  it('is a hash App leaves alone, so its query survives', () => {
    const base = MINIONS_AT.replace(/^#/, '').split('?')[0]
    expect(sectionOf(MINIONS_AT)).toBe('games')
    expect(base).toBe(sectionOf(MINIONS_AT))
  })

  it('opens the Minions room from any tab', () => {
    for (const landed of ['', '#home', '#games', '#paint?make=minion', '#snake?room=abc'])
      expect([landed, gameFromHash(landed, MINIONS_AT)]).toEqual([landed, 'minions'])
  })
})

/**
 * The way to the park's gate with a minion or a map already chosen — what a save's door is built
 * from (Save minion, Keep the map).
 *
 * ⚠️ A NAME IS WHATEVER SOMEBODY TYPED, forty characters of it, and it travels in a hash that
 * three readers split on `?`, `&` and `=`. So what is asked is the round trip: the name that went
 * in is the name that comes out, and the hash is still the park's to every one of those readers.
 */
describe('the way to the park’s gate, with something chosen', () => {
  /* a space, the three characters a query is cut on, the one a hash starts with, a percent sign
     that is not an escape, a plus that is not a space, and letters outside ASCII */
  const NAMES = ['Rex', 'Salt & Pepper', 'a=b?c', '#1 dog', '50% wolf', 'one+one', 'Señor 🐙']

  it('opens the park from any tab, whatever it carries', () => {
    for (const name of NAMES)
      for (const to of [parkWith({ walk: name }), parkWith({ map: name }), parkWith({})])
        for (const landed of ['', '#home', '#paint', '#games', MINIONS_AT, '#snake?room=abc'])
          expect([name, landed, gameFromHash(landed, to)]).toEqual([name, landed, 'park'])
  })

  it('is a hash App leaves alone, so what it carries survives', () => {
    for (const name of NAMES) {
      const to = parkWith({ walk: name, map: name })
      expect([name, to.replace(/^#/, '').split('?')[0]]).toEqual([name, sectionOf(to)])
    }
  })

  it('hands back the names it was given, exactly', () => {
    for (const name of NAMES) {
      expect(parkAsked(parkWith({ walk: name }))).toEqual({ walk: name, map: null })
      expect(parkAsked(parkWith({ map: name }))).toEqual({ walk: null, map: name })
    }
    expect(parkAsked(parkWith({ walk: 'Rex', map: 'Meadow' }))).toEqual({
      walk: 'Rex',
      map: 'Meadow',
    })
  })

  /* ⚠️ `park=` is a HOST's username — an invite, read off the raw hash by mapsCloud — so a name
     must never be able to spell one, and an invite must never be read as a choice of your own */
  it('is never an invite to somebody else’s park, and an invite is never a choice', () => {
    const sly = parkWith({ walk: 'x&park=mallory', map: 'park=mallory' })
    expect(sly).not.toMatch(/[?&]park=/)
    expect(parkAsked(sly)).toEqual({ walk: 'x&park=mallory', map: 'park=mallory' })
    expect(parkAsked('#games?play=park&park=host')).toEqual({ walk: null, map: null })
  })

  it('asks for nothing from a hash that is not the park’s', () => {
    for (const hash of [
      '',
      '#games',
      '#games?play=park',
      '#games?play=minions&walk=Rex&map=Meadow',
      '#chat?play=park&walk=Rex',
      '#paint?make=map&map=Meadow',
    ])
      expect([hash, parkAsked(hash)]).toEqual([hash, { walk: null, map: null }])
  })
})

/**
 * The way to Paint and back for somebody a game told to make a minion first (OPEN-DECISIONS §91).
 *
 * ⚠️ WHAT IS ASKED IS THE ROUND TRIP, since the link in the middle belongs to a friend: a scrap's
 * code, or the name of whoever's park it is. Coming back to a scrap without its code is coming back
 * to the wrong one.
 */
describe('Paint, on the way to a game', () => {
  const HOSTS = ['somebody', 'Salt & Pepper', 'a=b?c', '#1 dog', '50% wolf', 'one+one', 'Señor 🐙']
  const LINKS = [
    '#games?play=park',
    '#games?play=playground',
    '#games?play=fight&bout=bcdfgh',
    parkWith({ walk: 'Salt & Pepper', map: 'a=b?c' }),
    ...HOSTS.map((h) => `#games?play=park&park=${encodeURIComponent(h)}`),
  ]

  it('ends at the link it began from, exactly', () => {
    for (const link of LINKS) expect(errandEnds(minionErrand(link))).toBe(link)
  })

  it('is Paint’s minion maker to every reader on the way, and nobody’s scrap or park', () => {
    for (const link of LINKS) {
      const to = minionErrand(link)
      expect([link, sectionOf(to), to.split('?')[0]]).toEqual([link, 'paint', '#paint'])
      expect(new URLSearchParams(to.split('?')[1]).get('make')).toBe('minion')
      expect([link, boutFromHash(to), gameFromHash('', to)]).toEqual([link, null, null])
      expect(to).not.toMatch(/[?&](park|bout|play)=/)
    }
  })

  it('ends at Minions for an errand that no game sent', () => {
    for (const from of ['', '#games', '#paint', '#chat?room=abc', MINIONS_AT])
      expect([from, minionErrand(from), errandEnds(minionErrand(from))]).toEqual([
        from,
        '#paint?make=minion',
        MINIONS_AT,
      ])
  })

  /* ⚠️ an address can be written by anybody, so `then=` may not choose anywhere but a game */
  it('follows nothing that is not a game', () => {
    for (const then of [
      '',
      'chat?room=x',
      'signin',
      'https://example.com',
      '//example.com/#games?play=park',
      'javascript:alert(1)',
      '#games?play=park',
      'games',
    ])
      expect([then, errandEnds('#paint?make=minion&then=' + encodeURIComponent(then))]).toEqual([
        then,
        MINIONS_AT,
      ])
  })
})

/**
 * The sign-in page, on the way back to a friend's link (OPEN-DECISIONS §98): signing in from a park
 * or scrap link returns to it, and from anywhere else it is Feed, as §30a says.
 *
 * ⚠️ THE TWO GAMES ARE THE WHOLE LIST, both ways. What may ride out is asked, and what may be
 * followed back is asked separately, because the second is an address anybody can write.
 */
describe('signing in, on the way to the park or a scrap', () => {
  const HOSTS = ['somebody', 'Salt & Pepper', 'a=b?c', '#1 dog', '50% wolf', 'one+one', 'Señor 🐙']
  const LINKS = [
    '#games?play=park',
    '#games?play=fight',
    '#games?play=fight&bout=bcdfgh',
    parkWith({ walk: 'Salt & Pepper', map: 'a=b?c' }),
    '#minions?park=somebody',
    ...HOSTS.map((h) => `#games?play=park&park=${encodeURIComponent(h)}`),
  ]
  const at = (then: string) => '#signin?' + new URLSearchParams({ then })

  it('ends at the link it began from, exactly', () => {
    for (const link of LINKS) expect(signInEnds(signInFrom(link))).toBe(link)
  })

  /* ⚠️ Snake reads a raw `room=` out of any hash, and the ring and the park a `bout=` and a `park=`,
     all while the sign-in page is the one up */
  it('is the sign-in page to every reader on the way, and nobody’s room, scrap or park', () => {
    for (const link of LINKS) {
      const to = signInFrom(link)
      expect([link, sectionOf(to), to.split('?')[0]]).toEqual([link, 'signin', '#signin'])
      expect([link, boutFromHash(to), gameFromHash('', to)]).toEqual([link, null, null])
      expect(to).not.toMatch(/[?&](park|bout|play|room)=/)
    }
  })

  it('keeps the link when it is asked for again from the sign-in page', () => {
    for (const link of LINKS) expect(signInFrom(signInFrom(link))).toBe(signInFrom(link))
  })

  it('is plain from anywhere else, the other games included', () => {
    for (const from of [
      '',
      '#',
      '#home',
      '#signin',
      '#games',
      MINIONS_AT,
      '#games?play=playground',
      '#games?play=snake',
      '#snake?room=abc',
      '#games?play=park&room=abc',
      '#paint',
      '#chat?room=abc',
      '#circuit?join=abc',
      minionErrand('#games?play=park&park=somebody'),
    ])
      expect([from, signInFrom(from)]).toEqual([from, '#signin'])
  })

  /* ⚠️ an address can be written by anybody, so `then=` may not choose anywhere but those two */
  it('goes back to nothing that is not the park or a scrap', () => {
    for (const then of [
      '',
      'signin',
      'signin?then=games%3Fplay%3Dpark',
      'chat?room=x',
      'games',
      'games?play=minions',
      'games?play=playground',
      'snake?room=abc',
      'https://example.com',
      'https://example.com/#games?play=park',
      '//example.com/#games?play=park',
      'javascript:alert(1)',
      '#games?play=park',
      /* the address bar drops these three, and what is left is a Snake room */
      'games?play=park&ro\nom=abc',
      'games?play=park&ro\tom=abc',
      'games?play=park&ro\rom=abc',
    ])
      expect([then, signInEnds(at(then))]).toEqual([then, null])
    expect(signInEnds('#signin')).toBeNull()
  })

  it('reads the sign-in page’s address and no other page’s', () => {
    for (const hash of [
      minionErrand('#games?play=park&park=somebody'),
      '#home?then=games%3Fplay%3Dpark',
      '#games?play=park&then=games%3Fplay%3Dpark',
      '',
    ])
      expect([hash, signInEnds(hash)]).toEqual([hash, null])
  })
})

/**
 * The desktop strip's groups (OPEN-DECISIONS §30b). Thirteen links did not fit at 1440px, so the
 * rooms that are one activity each sit under Trackers ▾ and Play ▾, and Account, Admin and Contact
 * moved to the ⚙ menu. Every assertion is over every viewer there can be, because a group is a
 * field on a place and a mistake in one would show for somebody, not for everybody.
 */
describe('the desktop strip', () => {
  const FLAGS = ['financeOn', 'authed', 'suspended', 'isAdmin', 'canFinance'] as const
  const everyViewer: Viewer[] = Array.from(
    { length: 1 << FLAGS.length },
    (_, n) => Object.fromEntries(FLAGS.map((k, i) => [k, (n & (1 << i)) !== 0])) as Viewer,
  )
  const drawn = (items: StripItem[]) =>
    items.flatMap((i) => (i.kind === 'place' ? [i.place.id] : i.places.map((p) => p.id)))

  it('draws every offered place exactly once, on the strip or on the ⚙ menu', () => {
    for (const v of everyViewer) {
      const reached = [...drawn(stripOf(navFor(v))), ...menuFor(v).map((p) => p.id)]
      expect([...reached].sort(), JSON.stringify(v)).toEqual(offered(v).sort())
      expect(new Set(reached).size).toBe(reached.length)
    }
  })

  /* the strip draws a group where its first room falls, so a room parted from the rest of its
     group would be visited out of turn by the arrow keys and listed out of turn by the launcher */
  it("keeps a group's rooms next to each other in the one order", () => {
    for (const v of everyViewer) {
      const order = navFor(v)
      for (const g of NAV_GROUPS) {
        const at = order.flatMap((p, i) => (p.group === g.id ? [i] : []))
        if (at.length) expect(at[at.length - 1] - at[0], g.id).toBe(at.length - 1)
      }
      expect(drawn(stripOf(order))).toEqual(
        order.filter((p) => p.group !== 'menu').map((p) => p.id),
      )
    }
  })

  it('never draws a group with nothing in it', () => {
    for (const v of everyViewer)
      for (const item of stripOf(navFor(v)))
        if (item.kind === 'group') expect(item.places.length).toBeGreaterThan(0)
  })

  /* the whole point: a member's strip is five words, not thirteen */
  it('reads Home, Feed, Chat, Trackers, Play for a member', () => {
    const words = stripOf(navFor(memberV)).map((i) =>
      i.kind === 'place' ? i.place.label : i.label,
    )
    expect(words).toEqual(['Home', 'Feed', 'Chat', 'Trackers', 'Play'])
  })

  /* a visitor still has a way in and a way to the rooms, and Sign in stays an action after them */
  it('reads Home, Trackers, Play, Sign in for a visitor', () => {
    const words = stripOf(navFor(visitor)).map((i) =>
      i.kind === 'place' ? i.place.label : i.label,
    )
    expect(words).toEqual(['Home', 'Trackers', 'Play', 'Sign in'])
  })

  /* Account was on the strip AND on the ⚙ menu; Admin is one person's tool; Contact has the home
     page's own two buttons as well — none of them needed a slot on a bar that ran out of room */
  it('puts Account, Admin and Contact on the ⚙ menu, for whoever is offered them', () => {
    const admin = viewer({ authed: true, isAdmin: true })
    expect(menuFor(admin).map((p) => p.id)).toEqual(['account-settings', 'admin', 'contact'])
    expect(menuFor(visitor).map((p) => p.id)).toEqual(['contact'])
  })
})

/**
 * A suspended account opening a members' room by its address (OPEN-DECISIONS §30a (e), queued
 * 11 Dec 2026). The nav already withheld Feed, Chat and Chronicle; the redirect did not, so the
 * address opened a room the server then refused at every call. One claim per room, as the
 * account that was paused, beside the same account in good standing.
 */
describe('a suspended account is sent home from the members rooms', () => {
  const asked = (hash: string, v: Viewer) => suspendedAway(sectionOf(hash), v)

  it('is sent home from Feed', () => {
    expect(asked('#feed', suspendedV)).toBe('home')
    expect(asked('#feed', memberV)).toBeNull()
  })

  /* Chat has two addresses: its own, and the Circuit's chat tab that was its home before */
  it('is sent home from Chat, by either address', () => {
    expect(asked('#chat', suspendedV)).toBe('home')
    expect(asked('#circuit?tab=chat', suspendedV)).toBe('home')
    expect(asked('#chat', memberV)).toBeNull()
  })

  it('is sent home from Chronicle, and its old name', () => {
    expect(asked('#chronicle', suspendedV)).toBe('home')
    expect(asked('#now', suspendedV)).toBe('home')
    expect(asked('#chronicle', memberV)).toBeNull()
  })

  /**
   * The rule the three were missing from, so a fourth members' room cannot be: whatever the nav
   * withholds from a suspended member as members-only, the address does too.
   */
  it('covers every room the nav withholds as members-only', () => {
    expect(membersOnly.length).toBeGreaterThan(0)
    for (const id of membersOnly) expect([id, suspendedAway(id, suspendedV)]).toEqual([id, 'home'])
  })

  /**
   * ⚠️ EXCEPT THE CIRCUIT AND INVESTMENTS, which a visitor may read (the Circuit's public face,
   * Investments' demo) and a suspended member may not. Both redirects are older than the public
   * versions, and Evan decided on 18 Dec 2026 to keep them (OPEN-DECISIONS §35c): a paused account
   * sees nothing that looks like membership. Named here so that changing it is a decision too.
   */
  it('leaves the public rooms open to it, but for the two older ones', () => {
    const open = PLACES.filter((p) => p.nav(visitor)).map((p) => p.id)
    const shut = open.filter((id) => suspendedAway(id, suspendedV) === 'home')
    expect(open).toContain('home')
    expect(shut.sort()).toEqual(['circuit', 'investments'])
  })
})
