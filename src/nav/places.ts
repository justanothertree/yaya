/**
 * Every place on this site, declared once.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE PAINT WAS MISSING FROM THE PHONE FOR ITS ENTIRE LIFE. It was in
 * the desktop nav, in the routing table, in the arrow-key order and in the titles map — and
 * absent from the one list nobody thought to update, so the only way to reach it on a phone was
 * to type the URL. Nothing was broken; a fact was simply written down in six places and one copy
 * was wrong.
 *
 * The six were: the Section union, SECTION_TITLES, ALL_SECTIONS for hash validation, navOrder
 * for the arrow keys, a hand-written run of <a> tags in the desktop nav, and MobileNav's own
 * array. Adding a room meant remembering all six, and forgetting one produced a page that half
 * exists — which is worse than one that does not, because it looks finished from wherever you
 * happened to check.
 *
 * Now a room is added here and appears everywhere, or is not added and appears nowhere.
 *
 * ⚠️ `nav` is a QUESTION ABOUT THE VIEWER, not a boolean, because who may see a place is part of
 * what the place IS. Keeping the rule beside the label is what stops the desktop and the phone
 * disagreeing about who gets a link, which is the same bug as Paint wearing a different hat.
 * Routable-but-not-listed pages — an invite you were sent, somebody's profile — answer false.
 */

/** What we know about whoever is looking, as far as the navigation cares. */
export type Viewer = {
  /** the finance/Supabase environment exists at all; without it the members' side is off */
  financeOn: boolean
  /** signed in to the members' side */
  authed: boolean
  suspended: boolean
  isAdmin: boolean
  canFinance: boolean
}

/**
 * The desktop strip's shelves (OPEN-DECISIONS §30b, decided 4 Dec 2026).
 *
 * ⚠️ THIRTEEN LINKS DID NOT FIT. A member was offered thirteen places, and at 1440px the strip was
 * 38px short with Contact off the end; at 1280px it was 165px short with Paint, Lab and Contact
 * gone. It scrolled and said so, which is a way of admitting the list is too long. So the rooms
 * that are each one activity seen in depth sit under two words, and the strip reads Home, Feed,
 * Chat, Trackers ▾, Play ▾.
 *
 * ⚠️ A GROUP IS A FIELD ON A PLACE, NEVER A SECOND LIST, for the reason this file exists at all.
 * The phone launcher, the arrow keys and "What's here" go on reading PLACES in its one order, and
 * that order keeps a group's rooms together, so the launcher reads the way the strip does.
 */
export const NAV_GROUPS = [
  { id: 'trackers', label: 'Trackers' },
  { id: 'play', label: 'Play' },
] as const

/**
 * Where a place sits in the desktop strip:
 * - `null`: its own link.
 * - A group: under that group's ▾.
 * - `'menu'`: not on the strip at all. It is reached from the ⚙ menu instead. Account is already
 *   on that menu, so listing it on the strip too named it twice. Admin is one person's tool.
 *   Contact has the home page's own buttons as well.
 *
 * Places nobody is offered (`nav` false for everyone) answer `null`; they are never drawn.
 */
export type NavGroup = (typeof NAV_GROUPS)[number]['id'] | 'menu' | null

/** the shape each entry must have; the exported `Place` below is the narrowed real thing */
type PlaceShape = {
  id: string
  /** the nav link, and the launcher tile */
  label: string
  /** the launcher tile's glyph */
  icon: string
  /** the browser tab and the page's own heading, where it differs from the nav label */
  title: string
  /** whether this place is offered to this viewer */
  nav: (v: Viewer) => boolean
  /** where the desktop strip puts it — see NavGroup */
  group: NavGroup
}

/** signed in, in good standing, on a build that has the members' side at all */
const member = (v: Viewer) => v.financeOn && v.authed && !v.suspended

/**
 * ⚠️ THE ORDER HERE IS THE ORDER EVERYWHERE — the desktop strip, the launcher grid, and the
 * left/right arrow keys. It reads outward: home, then the rooms built for the group, then the
 * things anybody can play with on their own, then how to reach me. (The group rooms are not all
 * members-only any more — see the Circuit — but they are still the ones that are ABOUT a group,
 * which is what the grouping was ever for.)
 *
 * ⚠️ AND A GROUP'S PLACES ARE NEXT TO EACH OTHER, which places.test.ts holds. The strip draws a
 * group where its first room falls, so a room separated from the rest of its group would be
 * visited out of turn by the arrow keys and listed out of turn by the launcher. That is why Chat
 * moved up beside Feed when the Trackers grew round the Circuit (§30b).
 */
export const PLACES = [
  { id: 'home', label: 'Home', icon: '🏠', title: 'Home', nav: () => true, group: null },
  /**
   * ⚠️ FIRST AMONG THE GROUP ROOMS, because it is the only one that is ABOUT all of them. Every
   * other members' room is one activity seen in depth — a workout board, a planner, a ratings
   * list — and each of them was also, quietly, the only place its own events could be seen. The
   * site had a feed before this (`#circuit?tab=feed`) and it could show exactly one of the five
   * kinds of thing people do here, which meant somebody who rated films and kept a chronicle had
   * most of their life on this site happening where nobody looks.
   *
   * ⚠️ MEMBERS ONLY AND NO DEMO, for the same reason Chronicle has none: a fabricated feed is a
   * page of invented people doing invented things, which teaches a visitor nothing true. Home is
   * what a visitor gets, and it is the better page for them anyway.
   */
  { id: 'feed', label: 'Feed', icon: '📡', title: 'Feed', nav: member, group: null },
  /**
   * ⚠️ `people` WAS A PLACE BESIDE THIS ONE AND IS AN ALIAS NOW — see SECTION_ALIASES below. It
   * listed everybody and its Message button navigated here; this listed conversations and could
   * not start one. Asked for as "your friends list with each person's conversation right there",
   * so the directory became this room's left-hand side: a friend is a row, the row is the
   * thread, and the thread is where you call or challenge them. The id stays `chat` because
   * `#chat?room=…` is in the bell, in the call anchor and in every Message button on the site.
   */
  {
    id: 'chat',
    label: 'Chat',
    icon: '💬',
    title: 'Friends & chat',
    nav: member,
    group: null,
  },
  /**
   * ⚠️ OPEN TO EVERYBODY, because they always were — the nav was the only thing pretending
   * otherwise. Both rooms already rendered for a signed-out visitor who typed the hash: Circuit
   * wires a localStorage sandbox seeded from publicSeed and passes `demo={!authed}`, Ratings
   * reads the same store, and DemoBanner has been sitting there the whole time explaining that
   * edits live only in this browser. Hiding the LINK did not hide anything; it only meant the one
   * part of the site with a proper public demo was the part nobody could find.
   *
   * ⚠️ Nothing about what leaves the database changes here. The public board comes from
   * circuit_public, which is already one of the handful of anon-callable functions and returns
   * only what a member has chosen to make public. People and Chat stay members-only, because
   * those are other people's names and other people's messages.
   */
  {
    id: 'circuit',
    label: 'Circuit',
    icon: '🏆',
    title: 'The Circuit',
    nav: () => true,
    group: 'trackers',
  },
  {
    id: 'ratings',
    label: 'Ratings',
    icon: '⭐',
    title: 'Ratings',
    nav: () => true,
    group: 'trackers',
  },
  /**
   * ⚠️ MEMBERS ONLY, AND WITH NO DEMO, which is the difference between this and Circuit or
   * Investments. Those two have something honest to show a visitor — a public board, a sample
   * portfolio — because what they display is either already public or invented. A planner has
   * neither: it is one person's own list of what they are trying to do, and a fabricated one
   * would be a page of pretend goals teaching nobody anything. Signed out it says what the room
   * is for and stops, which is the whole reason it does not take a `demo` prop.
   */
  /**
   * ⚠️ `now` WAS A PLACE HERE AND IS AN ALIAS NOW — see SECTION_ALIASES below. It was built
   * beside Chronicle because Chronicle was "two halves and eight folds, right for sitting down
   * with, wrong for standing on a platform with one hand", and both halves of that reasoning
   * have since stopped being true. The switch row it was built to replace is no longer wrapped
   * in `!running`, so switching while running works where it is; and Chronicle's Day half is
   * now 38 controls rather than 73, which is the phone problem it was answering.
   */
  {
    id: 'chronicle',
    label: 'Chronicle',
    icon: '🗓️',
    title: 'Chronicle',
    nav: member,
    group: 'trackers',
  },
  /**
   * ⚠️ ROUTABLE AND UNLISTED, WHICH IS WHAT "NOT ITS OWN MODULE" MEANS HERE. The room shipped as
   * a proof that the pipe worked — browser encode, presigned PUT, R2 — and the reading of it
   * afterwards was the right one: "i dont want pictures as its own module but more so just a
   * function to be used with other things like ratings, a circuit workout, maybe eventually a
   * profile picture". That function now exists as `AddPicture` and is used from the rating
   * editor, the workout form and a chronicle sitting.
   *
   * What is left is worth keeping and is not a module: somewhere to see everything you have kept
   * and to delete one. That belongs with the other "your things" in Account, which is where the
   * door now is.
   *
   * ⚠️ IT IS NOT DELETED, AND THAT IS DELIBERATE. `nav` answering false is exactly the
   * "routable-but-not-listed" case this file's header describes, so #pictures keeps working for
   * anybody who bookmarked it — a label must be a door, and taking the label away must not take
   * the door with it.
   */
  {
    id: 'pictures',
    label: 'Pictures',
    icon: '🖼️',
    title: 'Pictures',
    nav: () => false,
    group: null,
  },
  {
    id: 'investments',
    label: 'Investments',
    icon: '📈',
    title: 'Investments',
    /**
     * ⚠️ SIGNED OUT SEES THE SAMPLE; SIGNED IN YOU NEED IT SWITCHED ON.
     *
     * Not `() => true`, and the difference matters. A member without canFinance has nothing
     * behind this tab — the route already bounces them and the canvas pane says "Investments
     * aren't enabled for your account" — so offering it to them is a door onto a wall. A visitor
     * DOES have something behind it: Investments renders `demo`, which returns before any query
     * runs and fills the page from DEMO_PORTFOLIO. Fabricated accounts, a "Sample data" banner,
     * and not one network call — checked, because this is the room about family money and the
     * cost of being wrong here is not a layout bug.
     *
     * ⚠️ It sits with the other rooms that are ABOUT people rather than after Sign in, which
     * is an action rather than a place. Signed out the strip now reads Home, Trackers ▾ (Circuit,
     * Ratings, Investments), Play ▾, Sign in — rooms first, then what to do about them.
     */
    nav: (v) => (v.authed ? member(v) && v.canFinance : true),
    group: 'trackers',
  },
  /* ⚠️ Snake is one of the things in here now, not the whole of it — see GamesRoom, and see
     SECTION_ALIASES below for why `#snake` did not stop meaning anything when this was renamed. */
  { id: 'games', label: 'Games', icon: '🎮', title: 'Games', nav: () => true, group: 'play' },
  /* not the level slider: Windows 10 draws that as a grey box at this size */
  {
    id: 'visualizer',
    label: 'Visualiser',
    icon: '🌈',
    title: 'Visualiser',
    nav: () => true,
    group: 'play',
  },
  {
    id: 'instrument',
    label: 'Instrument',
    icon: '🎹',
    title: 'Instrument',
    nav: () => true,
    group: 'play',
  },
  { id: 'paint', label: 'Paint', icon: '🎨', title: 'Paint', nav: () => true, group: 'play' },
  /**
   * ⚠️ A ROOM FOR EXPERIMENTS, NOT FOR ONE. It is WebGPU work — compute and render straight on the
   * graphics card — and it opens on a particle swarm because that is the thing a CPU plainly
   * cannot do at this size. Anything else built on the same device belongs here beside it rather
   * than as a room of its own. Open to everybody: it reads nothing and keeps nothing.
   */
  { id: 'lab', label: 'Lab', icon: '🧪', title: 'Lab', nav: () => true, group: 'play' },
  /* an action rather than a place, so after the rooms — see Investments above */
  {
    id: 'signin',
    label: 'Sign in',
    icon: '🔑',
    title: 'Sign in',
    nav: (v) => v.financeOn && !v.authed,
    group: null,
  },
  {
    id: 'account-settings',
    label: 'Account',
    icon: '👤',
    title: 'Account settings',
    nav: member,
    group: 'menu',
  },
  {
    id: 'admin',
    label: 'Admin',
    icon: '🛠️',
    title: 'Admin',
    nav: (v) => v.isAdmin,
    group: 'menu',
  },
  /* ⚠️ MINIONS IS NOT A PLACE ANY MORE — it is the room inside Games, and `#minions` is aliased
     below. Making one creature and playing it used to touch three tabs: Paint to draw it and to
     reach the map maker, Minions to see it, Games to play it — and the map you had just drawn was
     the hardest thing in the site to get back to. Said plainly: "having to go between all three
     tabs and then navigate into a map that you made is not easy". Everything about a creature now
     hangs off one door. */
  {
    id: 'contact',
    label: 'Contact',
    icon: '✉️',
    title: 'Contact',
    nav: () => true,
    group: 'menu',
  },

  /**
   * ⚠️ Routable, never listed. You arrive at these from a link somebody sent you or from a name
   * you tapped, so a nav entry would be a door to a room that is empty until you are invited to
   * it. They are HERE rather than in a separate list because hash validation must know them, and
   * a second list of sections is exactly what this file exists to prevent.
   */
  {
    id: 'invite',
    label: 'Accept invite',
    icon: '📨',
    title: 'Accept invite',
    nav: () => false,
    group: null,
  },
  /* not the identification card: Windows 10 draws it as a box (tryThese.ts, src/site/glyphs.test.ts) */
  {
    id: 'profile',
    label: 'Profile',
    icon: '🧑',
    title: 'Profile',
    nav: () => false,
    group: null,
  },
] as const satisfies readonly PlaceShape[]

/**
 * ⚠️ Derived FROM the list rather than declared above it, so `id` keeps its literal type. With a
 * hand-written `id: string` the whole point is lost: every consumer would take a plain string
 * and the compiler would stop objecting to a section that does not exist.
 */
export type Place = (typeof PLACES)[number]

/** Every routable section, derived rather than restated — see the note on `invite` above. */
export type Section = (typeof PLACES)[number]['id']

export const ALL_SECTIONS: Section[] = PLACES.map((p) => p.id)

export const SECTION_TITLES: Record<Section, string> = Object.fromEntries(
  PLACES.map((p) => [p.id, p.title]),
) as Record<Section, string>

/** The places this viewer is offered, in order. Drives both navs and the arrow keys. */
export const navFor = (v: Viewer): readonly Place[] => PLACES.filter((p) => p.nav(v))

/** The places the desktop strip leaves to the ⚙ menu, for this viewer — see NavGroup. */
export const menuFor = (v: Viewer): readonly Place[] => navFor(v).filter((p) => p.group === 'menu')

export type GroupId = (typeof NAV_GROUPS)[number]['id']

/** One thing on the desktop strip: a link, or a group's ▾ with the rooms under it. */
export type StripItem =
  | { kind: 'place'; place: Place }
  | { kind: 'group'; id: GroupId; label: string; places: readonly Place[] }

/**
 * The desktop strip, from the places a viewer is offered: a link for each place of its own, one
 * ▾ per group where the group's first room falls, and nothing for the ⚙ menu's places.
 *
 * ⚠️ A GROUP NOBODY IS OFFERED A ROOM IN IS NOT DRAWN, because it is built from what is offered
 * rather than from NAV_GROUPS. An empty ▾ would be a door onto nothing.
 */
export function stripOf(offered: readonly Place[]): StripItem[] {
  const out: StripItem[] = []
  const groups = new Map<GroupId, Place[]>()
  for (const place of offered) {
    if (place.group === 'menu') continue
    if (place.group === null) {
      out.push({ kind: 'place', place })
      continue
    }
    const into = groups.get(place.group)
    if (into) {
      into.push(place)
      continue
    }
    const rooms = [place]
    groups.set(place.group, rooms)
    const g = NAV_GROUPS.find((x) => x.id === place.group)!
    out.push({ kind: 'group', id: g.id, label: g.label, places: rooms })
  }
  return out
}

/**
 * Routes that are no longer places, and what they mean now.
 *
 * ⚠️ A ROUTE SOMEBODY WAS SENT IS PERMANENT. `#snake?room=…` links were built by
 * `challengeLink` and posted into chat, so they are sitting in the database inside messages that
 * were written months ago and cannot be rewritten. Renaming the Snake tab to Games renames a
 * PLACE, which is free; renaming a LINK is only free when nobody kept one, and here eight people
 * did. So `#snake` keeps working, keeps its query, and lands on the games room with Snake
 * already open — which is exactly what it always did.
 */
/**
 * ⚠️ AND `#minions` JOINED THEM when the room moved inside Games. It was a tab for months, it is
 * linked from the games menu's own locked tile, and people have it open — so it keeps working and
 * lands where the room went, which is the same promise `#snake` got. `#pets` points at Games now
 * rather than at `minions`, because an alias that resolves to another alias is a chain nobody
 * wrote and nothing tests.
 */
export const SECTION_ALIASES: Record<string, Section> = {
  snake: 'games',
  /**
   * ⚠️ IT WAS A TAB IN THE NAV FOR WEEKS, which is the whole argument for this line. Asked for
   * as "the now page to not be on its own but in chronicle" — so the room went, and the word
   * cannot, because it is in people's history and it is a word somebody would type from memory.
   * It lands on Chronicle, whose Day half is what it was.
   */
  now: 'chronicle',
  pets: 'games',
  minions: 'games',
  /**
   * ⚠️ THE SPELLING THE SITE ACTUALLY SHOWS. The room's id is `visualizer` with a z, and its
   * label and title are "Visualiser" with an s — so the only spelling anybody ever READS is the
   * one the URL did not accept, and `#visualiser` landed silently on home. Clicking the nav was
   * always fine, because that uses the id; typing it from memory, or sharing the spelling you can
   * see, was not. Found in the production build, by walking the rooms as a signed-out visitor.
   *
   * The id stays as it is: it is in people's history and in any link already sent.
   */
  visualiser: 'visualizer',
  /**
   * ⚠️ AND THE SAME MISS AGAIN, found by the test rather than by the eye. The nav says
   * "Account"; the id is `account-settings`, because the title is "Account settings". So `#account`
   * went to home — and I walked into it myself while working on that very page, and assumed I had
   * mistyped. A dead end that reads as your own mistake is the kind nobody reports.
   */
  account: 'account-settings',
  /**
   * ⚠️ A WHOLE ROOM UNTIL IT MERGED INTO CHAT, so the word is in people's history, in the
   * accept-an-invite page's "find your people" link, and in the bell's "wants to be friends"
   * notice on any tab left open across the deploy. It lands on the room the directory moved
   * into, where a waiting request is the first thing in the list.
   */
  people: 'chat',
}

/**
 * The hash the page was OPENED with, before anything normalised it.
 *
 * ⚠️ AN ALIAS LOSES THE WORD THAT WAS TYPED, and a room that wants to know which door you came
 * through has to be told before it is gone. `#minions` resolves to `games` and the address bar is
 * rewritten to say so — so by the time the games room mounts and asks what was wanted, the only
 * thing left is `#games` and it opens its menu. `#snake` survived that for years by accident: the
 * challenge links all carry `?room=`, and a query is preserved where a base is not.
 *
 * ⚠️ READ AT MODULE SCOPE, which is the whole mechanism — this file is imported by App before any
 * effect runs, so the value is the one the browser arrived with. The same reason DEV_PREVIEW is
 * read where it is, and the same reason it needs a full load rather than a hash change.
 */
export const LANDED_AT = typeof window === 'undefined' ? '' : window.location.hash

/**
 * The section a hash names. One answer, for the first load and for every hashchange after it —
 * whoever is reading. Where a visit STARTS is landingOf's question, and for every hash that names
 * anything it asks this one.
 *
 * ⚠️ THIS WAS TWO FUNCTIONS AND THEY DISAGREED. Only the hashchange parser knew that
 * `#circuit?tab=chat` means Chat (chat used to be a Circuit tab), so the rule applied when you
 * navigated to such a link from inside the site and not when you ARRIVED on one — which is the
 * case an old link in somebody's messages is actually going to hit. Two copies of a routing rule
 * is the same failure this file was written to stop; it had simply grown a second home.
 */
export function sectionOf(hash: string): Section {
  const raw = (hash || '#home').replace(/^#/, '')
  const [base, query] = raw.split('?')
  const id = base || 'home'
  if (id === 'circuit' && new URLSearchParams(query ?? '').get('tab') === 'chat') return 'chat'
  const alias = SECTION_ALIASES[id]
  if (alias) return alias
  return (ALL_SECTIONS as string[]).includes(id) ? (id as Section) : 'home'
}

/** An address with nothing after the `/`: the bare domain, the PWA's start_url, a fresh tab. */
export const isBareHash = (hash: string) => hash === '' || hash === '#'

/**
 * Where a visit starts, from the address it opened on and who is looking (OPEN-DECISIONS §30a,
 * decided 4 Dec 2026: "Members land on Feed, only when there is no hash or straight after signing
 * in; a typed #home still opens the portfolio, and visitors are unchanged").
 *
 * ⚠️ ONLY A BARE ADDRESS IS ANSWERED BY WHO YOU ARE. Home is the portfolio, which a member has
 * read; what they come back for is what everybody has been up to. But any hash at all, `#home`
 * included, is somebody asking for a room — a link that was sent, a bookmark, a name typed from
 * memory — and who is reading it must not change which room that is. So everything but a bare
 * address goes to sectionOf, for members exactly as for visitors.
 *
 * ⚠️ "STRAIGHT AFTER SIGNING IN" HAS ONE EXCEPTION, and it is not made here: somebody who came to
 * sign in from a park or scrap link goes back to that link (§98). See signInFrom, and `land` in
 * nav/useLanding.ts.
 *
 * ⚠️ FEED IS ASKED ITS OWN QUESTION — whether it is offered to this viewer — rather than this
 * restating "signed in". A suspended member and a build with no members' side are not offered
 * Feed, so they land where a visitor does instead of on a room that has nothing for them.
 */
export function landingOf(hash: string, viewer: Viewer): Section {
  if (isBareHash(hash) && navFor(viewer).some((p) => p.id === 'feed')) return 'feed'
  return sectionOf(hash)
}

/**
 * The rooms a suspended account is sent home from, whatever brought it there: a link, a bookmark,
 * a hash typed from memory, or the room it was in when the suspension was read.
 *
 * ⚠️ FEED, CHAT AND CHRONICLE WERE NOT ON IT (OPEN-DECISIONS §30a, item (e) of #533; queued by
 * Evan on 11 Dec 2026). The redirect named the Circuit and the finance rooms and nothing else,
 * so a suspended member who opened `#feed`, `#chat` or `#chronicle` was shown a room whose every
 * call the server then refused. The nav already withheld all three — `member` asks `!suspended` —
 * so the door was only shut on the menu, never on the address.
 */
export const SUSPENDED_SENT_HOME: ReadonlySet<Section> = new Set<Section>([
  'circuit',
  'investments',
  'account-settings',
  'admin',
  'feed',
  'chat',
  'chronicle',
])

/** Where a suspended account goes instead of `active`, or null to stay. */
export function suspendedAway(active: Section, viewer: Pick<Viewer, 'suspended'>): Section | null {
  return viewer.suspended && SUSPENDED_SENT_HOME.has(active) ? 'home' : null
}

/** The games inside the Games room — see GamesRoom. */
export type GameId = 'snake' | 'playground' | 'fight' | 'park' | 'minions'

/**
 * The way into the Minions room, for anything that wants to send somebody there.
 *
 * ⚠️ NOT `#minions`, though that works when TYPED. It is an alias, so App rewrites the address
 * bar to a bare `#games` — query and the word that said "minions" both gone — and a games room
 * that was not already open mounts after that and has only the landing hash to go on: the menu,
 * in most tabs. A hash whose base IS its section is left alone, so `play=` survives to be read.
 */
export const MINIONS_AT = '#games?play=minions'

/** the bases that mean something IN the games room, so a `?room=` on `#chat` is never Snake's */
const GAME_BASES = /^(snake|minions|pets|games)$/

/** The game one hash names, or null when it names none. */
function gameIn(hash: string): GameId | null {
  const [base, query] = hash.replace(/^#/, '').split('?')
  if (!GAME_BASES.test(base ?? '')) return null
  const q = new URLSearchParams(query ?? '')
  // A room to join or a score to beat is a Snake link on any games base — and `#snake` is the
  // alias every challenge message ever posted was built from.
  if (base === 'snake' || q.has('room') || q.has('beat')) return 'snake'
  /* ⚠️ a park to walk into is a park link on any games base — the same rule the line above
     makes for a snake room, so an invite opened from the menu or from a game lands in the park.
     Invites are built as `#games?play=park&park=…` (see mapsCloud), so a games base is all
     they ever carry. */
  if (q.has('park')) return 'park'
  /* ⚠️ `#minions` and `#pets` were tabs and are links people hold — see SECTION_ALIASES. They
     land on the room the tab became, which is Games, open at the creatures. */
  if (base === 'minions' || base === 'pets') return 'minions'
  const play = q.get('play')
  return play === 'snake' ||
    play === 'playground' ||
    play === 'fight' ||
    play === 'park' ||
    play === 'minions'
    ? play
    : null
}

/**
 * Which game the games room should open: the one the address bar names NOW, or else the one the
 * tab arrived for.
 *
 * ⚠️ THE CURRENT HASH WINS WHEN IT NAMES A GAME, AND THAT IS A CORRECTION. The landing hash used
 * to win whenever it was a games hash at all, so a tab opened on `#games` — or refreshed on the
 * Minions room, whose address bar says `#games` — answered the menu to every later link,
 * `#games?play=minions` included, and a tab opened from a Snake challenge reopened Snake for a
 * link that named another game. The landing hash is still needed, but only for what it was kept
 * for: an alias like `#minions` has been rewritten to a bare `#games` by the time the room mounts,
 * and that names nothing — and only for the room's FIRST opening, which gamesEntrance decides.
 *
 * ⚠️ AND ONLY A GAMES BASE NAMES A GAME. `?room=` is Chat's word too (`#chat?room=` opens a
 * thread), so reading the query whatever the base said took a chat link for a Snake room.
 */
export const gameFromHash = (landedAt: string, nowAt: string): GameId | null =>
  gameIn(nowAt) ?? gameIn(landedAt)

/**
 * The way to the park's GATE with something already chosen there: who to take, which park, or
 * both. A save's door is built from this — Save minion, and Keep the map (see pets/madeNote.ts
 * and park/handoff.ts).
 *
 * ⚠️ BY NAME, NEVER BY POSITION. The park's "Who to take" is an index into a list that is newest
 * first, so the same number is a different creature the moment another one is saved; a name is
 * what both stores keep one of. `walk` and `map` are this file's words and nobody else's: `park`
 * is already a HOST's username (an invite, see gameIn) and cannot also mean a map of your own.
 *
 * ⚠️ THROUGH URLSearchParams, BOTH WAYS. A name is anything forty characters long — a space, an
 * `&`, a `#`, an emoji — and written into the hash raw, "Salt & Pepper" is a creature called
 * "Salt " and a key called " Pepper". The base stays `games`, its own section, so App leaves the
 * query alone (see MINIONS_AT).
 */
export function parkWith(chosen: { walk?: string; map?: string }): `#${string}` {
  const q = new URLSearchParams({ play: 'park' })
  if (chosen.walk) q.set('walk', chosen.walk)
  if (chosen.map) q.set('map', chosen.map)
  return `#games?${q.toString()}`
}

/**
 * What a hash asks the park's gate to have chosen — parkWith, read back. Nothing for a hash that
 * is not the park's, so a `?map=` some other room grows later is never taken for this one.
 */
export function parkAsked(hash: string): { walk: string | null; map: string | null } {
  if (gameIn(hash) !== 'park') return { walk: null, map: null }
  const q = new URLSearchParams(hash.replace(/^#/, '').split('?')[1] ?? '')
  return { walk: q.get('walk')?.trim() || null, map: q.get('map')?.trim() || null }
}

/**
 * Paint's minion maker, for somebody a game has just told to make a minion first — with the link
 * they were following riding along, so the errand can end where they were going.
 *
 * ⚠️ THE WHOLE HASH, NOT THE GAME'S NAME. What a friend sent is the scrap's code (`bout=`) or the
 * host of a park (`park=`), and coming back to "a scrap" without it is coming back to a different
 * scrap. Written through URLSearchParams, so its own `?`, `&` and `=` are escaped and nothing that
 * reads a hash for a code or a host can find one in Paint's.
 *
 * ⚠️ A HASH THAT NAMES NO GAME RIDES NOWHERE, and Minions is not worth carrying: it is where an
 * errand ends anyway.
 */
export function minionErrand(from: string): `#${string}` {
  const q = new URLSearchParams({ make: 'minion' })
  const game = gameIn(from)
  if (game && game !== 'minions') q.set('then', from.replace(/^#/, ''))
  return `#paint?${q.toString()}`
}

/**
 * The link an address carries in its `then=`, and the game it opens — or null when it opens none.
 *
 * ⚠️ ONLY A HASH THAT NAMES A GAME IS EVER HANDED BACK. An address can be typed by anybody and sent
 * to anybody, so `then=` is a stranger's word for where Save minion, or signing in, goes. It is
 * always read as a hash on this page, never as an address.
 *
 * ⚠️ AND NEVER ONE HOLDING A TAB OR A NEW LINE. The address bar drops those, so what was asked about
 * here would not be what is gone to: `ro⏎om=` is nothing, and in the bar it is a Snake room.
 */
function thenIn(hash: string): { link: `#${string}`; game: GameId } | null {
  const then = new URLSearchParams(hash.replace(/^#/, '').split('?')[1] ?? '').get('then')
  const game = then && !/[\t\n\r]/.test(then) ? gameIn('#' + then) : null
  return game ? { link: `#${then}`, game } : null
}

/**
 * Where the errand in a hash ends: the game minionErrand was written for, or Minions, which is
 * where one that carries no game ends like any other.
 */
export function errandEnds(hash: string): `#${string}` {
  return thenIn(hash)?.link ?? MINIONS_AT
}

/** the two games signing in goes back to, and no others (OPEN-DECISIONS §98) */
const RETURNS: ReadonlySet<GameId | null> = new Set<GameId | null>(['park', 'fight'])

/**
 * The sign-in page, for somebody who is at `from`: with their link riding along when it is the
 * park's or a scrap's, and plain `#signin` from anywhere else (OPEN-DECISIONS §98).
 *
 * ⚠️ IN THE ADDRESS, NOT KEPT ASIDE. In the address it survives a reload and belongs to one tab.
 * It is gone the moment they walk to another room, so a link opened an hour ago cannot take
 * somebody who signs in from the Circuit. A copy in storage would need a rule for each of those.
 *
 * ⚠️ FROM THE SIGN-IN PAGE ITSELF IT KEEPS WHAT IS ALREADY THERE, so pressing Sign in a second time
 * does not lose the link.
 */
export function signInFrom(from: string): `#${string}` {
  const link = RETURNS.has(gameIn(from)) ? from : signInEnds(from)
  return link ? `#signin?${new URLSearchParams({ then: link.replace(/^#/, '') })}` : '#signin'
}

/**
 * The link signing in goes back to, read off the sign-in page's own address — or null, which is
 * wherever a bare address takes them. Only the park and a scrap are ever followed: any other `then=`
 * is a stranger's, or a mistake.
 */
export function signInEnds(hash: string): `#${string}` | null {
  if (sectionOf(hash) !== 'signin') return null
  const on = thenIn(hash)
  return on && RETURNS.has(on.game) ? on.link : null
}

/** The games room's way in, for one visit — see gamesEntrance. */
export type GamesEntrance = {
  /** the game a mount opens with, given the hash now */
  onMount: (nowAt: string) => GameId | null
  /** a mount has been committed, so the landing hash has done its job */
  opened: () => void
  /** the game a hashchange asks for, or null to leave the room as it is */
  onHash: (nowAt: string) => GameId | null
}

/**
 * The games room's way in: the landing hash for the first opening of the visit, and after that
 * only the hash as it is.
 *
 * ⚠️ ONCE, BECAUSE IT IS A FACT ABOUT HOW THE TAB ARRIVED, NOT ABOUT WHERE IT IS. It was asked on
 * every mount and every hashchange for the life of the tab, so a tab that landed on a Snake
 * challenge reopened Snake every time Games was pressed in the nav — the nav's link is a bare
 * `#games`, which names nothing, so the landing hash answered — and a tab that landed on
 * `#minions` always opened Minions. A pinned games window did the same on any walk to a page that
 * names no game, `#paint` or `#chat`, jumping back to the landing game from the corner of the
 * screen.
 *
 * ⚠️ SPENT BY A COMMITTED MOUNT, never by a render: React renders a mount twice in development
 * and may discard one, so `onMount` only reads and `opened` is what the room calls from an effect.
 */
export function gamesEntrance(landedAt: string): GamesEntrance {
  let landing = landedAt
  return {
    onMount: (nowAt) => gameFromHash(landing, nowAt),
    opened: () => {
      landing = ''
    },
    onHash: (nowAt) => gameIn(nowAt),
  }
}
