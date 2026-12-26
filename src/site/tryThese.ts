/**
 * The invitation on the home page: a few things you can go and do, in plain words.
 *
 * ⚠️ IT IS A SHORTLIST, NOT AN INDEX, and that is the difference between this and
 * components/WhatsHere.tsx. That card is generated from navFor() and must name every room,
 * because an overview that quietly omits one is worse than none. This is the opposite job:
 * six invitations somebody can act on without reading, chosen rather than enumerated. Adding a
 * room does not belong here automatically, and that is on purpose.
 *
 * ⚠️ `id` is typed as Section, so the compiler refuses an invitation pointing at a room that
 * does not exist. It cannot force a NEW room to be considered here — nothing can — but the
 * failure mode that leaves is "a new room is not advertised", which is recoverable, rather than
 * "a button goes nowhere", which is embarrassing.
 *
 *
 * ⚠️ THE REGISTER IS THE WHOLE POINT, and it is the same sentence for both audiences.
 *
 * The page has to work for somebody deciding whether to interview me and for an aunt who is not
 * sure what a browser is. Those look like opposite demands and are not: "Play a piano — your
 * computer keyboard is the keys" tells her exactly what to do AND tells him I built a synth,
 * where "a digital audio workspace with reactive visuals" tells her nothing and him less than he
 * thinks. Concrete beats impressive, in both directions.
 *
 * So: verbs, second person, no nouns anybody has to decode, and nothing here that is not
 * actually finished and running.
 */
import type { Section } from '../nav/places'

export type Invite = {
  id: Section
  icon: string
  /** what you would DO, as a verb */
  title: string
  /** one sentence, said to a person rather than about a feature */
  line: string
  /**
   * The same sentence for a visitor who asked for less motion, where `line` would not be true
   * for them: the snake's says it is playing itself and the profile's that four looks are
   * cycling, and for that visitor one holds still and the other shows a single look. Any line
   * that says its picture is moving needs one (landing.snake.test.tsx reads the page for both).
   */
  lineStill?: string
  /**
   * The same sentence for somebody who is signed in, where `line` would not be true for them.
   *
   * ⚠️ TWO ROOMS ARE A SANDBOX TO A VISITOR AND THE REAL THING TO A MEMBER. "Nothing you do touches
   * ours" is the reason a stranger can press anything on the workout board, and said to a friend
   * who is signed in it is wrong in the direction that matters: what they log there is kept.
   */
  lineMember?: string
  /** signed-in only — shown to members, hidden from visitors who could not open it anyway */
  members?: boolean
  /**
   * This invitation IS the thing, rather than a description of it.
   *
   * ⚠️ Costs a visitor nothing UNTIL THEY ASK FOR SOMETHING. The ornamental ones are SVG with
   * CSS keyframes and run no script at all; the pad and the snake board have a loop because you can
   * touch them; and the visualiser reads the analyser the synth already publishes, once a note has
   * sounded somewhere on the page. It loads no synth itself: the hero's keys and the note grid
   * do, when somebody plays them. The moment one of these needs a chunk on RENDER, the front page
   * has become the reason that chunk ships, which is the trap homeSynth.ts exists to avoid.
   *
   * ⚠️ The tiles that are pictures are ORNAMENT, not a readout: bars with no numbers, a wheel with
   * no words. A real scoreboard is one press away and too heavy to fetch for a picture
   * (TileArt.tsx has the sum), and inventing one that reads as somebody's is worse than a plain
   * rectangle.
   */
  live?: 'scribble' | 'snake' | 'keys' | 'profile' | 'viz' | 'circuit' | 'ratings' | 'calls'
  /**
   * Where this one is shown.
   *
   * ⚠️ 'hero' MEANS IT IS NOT A DEMO OF ITS OWN. The visualiser sat in the grid competing
   * with the hero for the same job — both were "here is a tool, have a go" — and the hero won,
   * so it read as a second-rate repeat of the thing four inches above it. It is not a separate
   * demo at all: it is the other half of one. You press a key, the strings ring, the line plays,
   * and that is what the visualiser does with it. So it sits under the hero, and the grid below
   * is everything the hero is NOT already showing off.
   */
  slot?: 'hero'
  /**
   * Which run of the section this belongs to.
   *
   * ⚠️ EIGHT THINGS IN ONE FLAT GRID IS A LIST, NOT A PAGE. Every demo had the same weight and
   * followed the one before it for no reason a reader could see — which is what "slapped
   * together" means in practice: no argument was being made about the order. Two runs with a line
   * each gives the section a shape, and the split is the actual thesis of the site — things you
   * make on your own, then things that need somebody else.
   */
  group: 'make' | 'together'
  /**
   * The id of the project in work.ts this demo IS.
   *
   * ⚠️ THE SAME THING WAS ON THE PAGE TWICE. Snake and the Circuit each had a live demo up
   * here and a write-up down in Selected work — the same subject in two registers, several
   * screens apart, so the page read as two lists arguing about which one was the real one. The
   * demo is the thing; the write-up is what went into it; they belong together.
   */
  project?: string
  /**
   * Where it actually goes, when that is more than a room name.
   *
   * ⚠️ `id` stays required even with this set, because `id` is what the compiler checks — an
   * invitation still cannot point at a room that does not exist. This only carries the extra bit
   * after it, like the `?demo=1` that makes the profile page show THE demo profile to a stranger.
   */
  href?: string
}

/**
 * What the section is, said once at the top.
 *
 * ⚠️ NOBODY SHOULD MISTAKE THE TASTE FOR THE MEAL. These are small and they work, which is
 * exactly the risk: somebody plays the snake board for a minute, decides they have seen Snake, and
 * never opens the room with the scores and the other people in it. Every demo carries a `preview`
 * tag and a door named after the tab it opens; this is the same thing said in a sentence first.
 *
 * ⚠️ AND IT USED TO SAY THAT EVERY ONE OF THEM WAS LIVE: "a small live piece of a real room — have
 * a go". Three of the tiles under it are pictures with nothing in them to press, so somebody who
 * did as they were told pressed a drawing (found in review, 24 Dec 2026).
 */
export const DEMOS_LEAD =
  'Each one is a taste of a real room. Some you can play with right here, and every one links to the real thing.'

/** The runs, in the order the page makes them. */
export const GROUPS: ReadonlyArray<{ id: 'make' | 'together'; title: string; lead: string }> = [
  /**
   * ⚠️ NOT "MAKE SOMETHING" ANY MORE. Snake sits in this run because the board works with no
   * account, which is what the lead says — but you do not MAKE anything playing snake, so the
   * heading and the thing under it disagreed. The run was never about creating; it is about what
   * you can do here, now, by yourself.
   */
  { id: 'make', title: 'On your own', lead: 'No account, no install — these work right here.' },
  /**
   * ⚠️ "The reason the site has accounts at all" was a sentence about the SITE'S plumbing,
   * said to somebody who does not care how it is wired. These rooms are worth opening because of
   * who is in them, so the lead says who.
   */
  {
    id: 'together',
    title: 'With other people',
    lead: 'The rooms my friends and family are actually in, every day.',
  },
]

export const TRY_THESE: Invite[] = [
  /**
   * ⚠️ EVERY LINE FOLLOWS THE HERO'S CAPTION, which is the one on this page that works. As it was
   * when these were written: "Press one, or drag across them — there are no wrong notes. There is
   * a whole studio of this behind the Instrument tab." Three moves — what to DO with the thing in
   * front of you, why you cannot get it wrong, and where the full version lives. Describing a
   * feature does none of those, which is why the descriptions read as advertising however plainly
   * they were written.
   */
  /**
   * ⚠️ THEY ARE ALL THE SAME WIDTH NOW, and the per-tile setting that decided it is gone.
   * Width was a field on each invitation, so which demo sat beside which was a thing to keep in
   * step by hand — and it went wrong every time the list changed: a half with nothing to pair
   * with sat beside a visible gap, and a full-width one was a 6:1 letterbox on a wide screen.
   * Every demo is a band now, its picture beside its words, so there is no packing to get wrong
   * and adding or removing one cannot strand its neighbour.
   */
  {
    id: 'paint',
    group: 'make',
    live: 'scribble',
    icon: '🎨',
    title: 'Draw something',
    /* ⚠️ "MEMBERS ON A CALL", because this is said under "No account, no install". It offered
       "room for two people on one canvas", and in the room that is a call, and Start a call is a
       page that says calls are for members (pressed signed out in review, 25 Dec 2026). */
    line: 'Drag across it — the ink fades on its own, so there is nothing to ruin. The studio behind it has layers, frames and undo, and members on a call can draw on the same page.',
  },
  {
    id: 'visualizer',
    slot: 'hero',
    group: 'make',
    live: 'viz',
    icon: '🌈',
    title: 'Watch music move',
    /* ⚠️ It says "that" because it IS that — the picture is drawn from the analyser the keys
       above are feeding, so the sentence is checkable by pressing one. It had a play button of its
       own and that made the front page two instruments; the grid above is the source now. */
    line: 'Play something above and it draws itself — that is the sound you just made, mirrored. Put a whole song through the visualiser and it does the same to that, with depth and 3D.',
  },
  {
    /**
     * ⚠️ THE ONE ROOM A VISITOR COULD NOT OTHERWISE SEE. Profiles live behind a sign-in, so
     * the only honest way to show one is the demo: a real profile served to anybody, which only
     * ever returns the single row flagged is_demo and only its public blocks.
     */
    id: 'profile',
    group: 'together',
    live: 'profile',
    href: '#profile?demo=1',
    /* ⚠️ NOT 🪪. It is an Emoji 14 character and Segoe UI Emoji on Windows 10 has no glyph
       for it, so it rendered as an empty tofu box, blown up large by the tile art.
       Check a new icon actually draws before trusting it — glyphs.test.ts asks all of src. */
    icon: '🧑',
    title: 'See a profile page',
    /* ⚠️ ONLY WHAT THE BUTTONS AT THE TOP OF SOMEBODY'S PAGE DO. It ended "call them, or draw and
       play together": a call can be joined from there and not started, and drawing together
       begins in Paint, once you are in a call (src/sections/Profile.tsx has the row of buttons,
       src/voice/ProfileCall.tsx the call; found in review, 24 Dec 2026). */
    line: 'Four of the looks, cycling. Everyone builds a page out of blocks — a song, a drawing, scores, a guestbook — and from somebody’s page you can add them, message them, join their call or challenge them to a game.',
    /* under less motion the picture is the first look alone, and nothing cycles */
    lineStill:
      'One of the looks. Everyone builds a page out of blocks — a song, a drawing, scores, a guestbook — and from somebody’s page you can add them, message them, join their call or challenge them to a game.',
  },
  {
    id: 'games',
    /* ⚠️ STRAIGHT INTO SNAKE, not into the menu it now sits behind. `id` names the room the
       compiler can check; the tile says "Play Snake" and has to land on Snake. */
    href: '#games?play=snake',
    /**
     * ⚠️ "MAKE SOMETHING" MEANS "NO ACCOUNT NEEDED", WHICH IS EXACTLY WHAT THIS IS. It sat
     * under "With other people" because the ROOM keeps scores and lets people race each other —
     * but the other run's own lead says "No account, no install — these work right here", and the
     * board below works right here for anybody.
     *
     * ⚠️ It was also the arithmetic. Once the visualiser moved up to the hero, "Make something"
     * had ONE demo in it and this run had five — a heading, a lead and a rule introducing a single
     * tile, which is the lopsided look the runs exist to prevent. What is left over there is the
     * honest set: the things that genuinely cannot work without an account.
     */
    group: 'make',
    project: 'snake',
    live: 'snake',
    icon: '🎮',
    title: 'Play Snake',
    line: 'It is playing itself — tap anywhere and it goes where you pointed. It hands itself back when you stop. The full one keeps scores and lets people race each other.',
    /* ⚠️ "ONCE YOU HAVE TAPPED IT", because until the board has focus the arrow keys are the
       site's: left and right change rooms (App.tsx), and Home is the first room, so a visitor
       told only that "the arrow keys work too" pressed right and left the page. */
    lineStill:
      'It moves one square each time you tap, toward where you tapped. Once you have tapped it, the arrow keys work too. The full one keeps scores and lets people race each other.',
  },
  {
    id: 'circuit',
    group: 'together',
    project: 'circuit',
    live: 'circuit',
    icon: '🏆',
    title: 'Log a workout',
    /**
     * ⚠️ IT WAS MEMBERS-ONLY AND IT NEVER NEEDED TO BE, so the one project with a real
     * public sandbox was listed under "No demo for these — you would need an account".
     *
     * Signed out, connectCircuit wires a localStorage adapter seeded from publicSeed — Evan's
     * own slice of the board, generated at build time and deliberately NOT importing seed.ts, so
     * the rest of the group's data never reaches the bundle. Circuit then renders with
     * `demo={!authed}`, and nothing you do leaves your browser.
     *
     * ⚠️ AND IT OPENS ON AN EXAMPLE, NOT ON HIM. The line said "Open it and my real numbers are
     * there to mess with — log, total, drag it about". The first person on the public board is one
     * called Example (src/circuit/publicData.ts), so what a visitor met was 40 pushups that are
     * nobody's; Evan is the button beside it. And nothing on the board can be dragged on a phone
     * (both pressed in review, 25 Dec 2026).
     *
     * ⚠️ The pool next door is open for the same reason, and it starts EMPTY. This note used to
     * say publicSeed carries 101 titles and 61 reviews. It carries none now, on purpose: a film
     * title belongs to the group it was watched in, so the generator refuses to write one
     * (src/circuit/publicSeed.ts, and publicData.ts on why the live fetch has none either). A
     * visitor makes their own pool and it is kept in their browser — see the Ratings line below.
     */
    line: 'The board my friends and I have used every day for a year. It opens on an example to mess with, and my real one is beside it, under my name. Nothing you do touches ours.',
    lineMember:
      'The board my friends and I have used every day for a year. You are signed in, so this is the real one: what you log is kept, and it counts.',
  },
  {
    id: 'ratings',
    group: 'together',
    live: 'ratings',
    icon: '⭐',
    title: 'Decide what to watch',
    /* ⚠️ STRAIGHT TO THE POOL, which is what the tile is about. The room opens on Reviews, and
       for a visitor that is one line saying nothing is rated yet. */
    href: '#ratings?tab=watchlist',
    /**
     * ⚠️ IT PROMISED A LIST THAT IS NOT THERE. This said "Give it a spin — my list is already in
     * there, and what I thought of everything we have got through", which was true until the
     * films and the pool came out of the public board on 30 Oct 2026 (they are the group's, not
     * one person's). Since then a visitor who followed the door found "Nothing rated yet" and
     * "No pools yet". Looked at signed out on 24 Dec 2026: New pool, two options and Pick for us
     * all work with no account and stay in the browser. So the line says that, in the room's own
     * words ("let it choose"). And "it picks one", not "the wheel picks": the wheel is this
     * tile's picture, and the button in the room is a die.
     *
     * ⚠️ AND IT STOPS AT THE PICK. For part of that day it went on "then rate what you watched".
     * The pick does offer "Rate it", and with no account that ends at a list with the film on it
     * and no column of your own to put a score in (pressed through to the end, signed out).
     */
    line: 'When nobody can decide, everyone throws an option in and it picks one. Start a pool, add a few options and let it choose. No account needed, and your pool stays on your device.',
    /* a member's pool is kept with their account, for whoever they picked: PoolSheet.tsx asks, and
       Watchlist.tsx says it back to them in much these words */
    lineMember:
      'When nobody can decide, everyone throws an option in and it picks one. Start a pool, say who it is for, and they can add to it and vote.',
  },
  {
    id: 'chat',
    group: 'together',
    live: 'calls',
    icon: '🎧',
    title: 'Talk and share a screen',
    line: 'Somebody talking. The call stays up as you move around the site, so it is the same conversation whether you are drawing, playing or looking at the board.',
    members: true,
  },
]
