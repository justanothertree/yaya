// Portfolio data for the unified "Evan Cook" page. Real projects, written from the
// actual codebase.
//
// ⚠️ NO SCREENSHOT FIELD, deliberately. There used to be one, with a generated gradient
// "poster" standing in until a real image was supplied — and no real image ever was, so every
// card shipped a coloured rectangle with a word on it. A placeholder that never gets replaced is
// not a placeholder, it is the design. If real captures are ever taken, add the field back and
// render them; until then the live demos further up the page are the pictures.
export interface Project {
  id: string
  title: string
  tagline: string
  period?: string
  status: 'live' | 'building' | 'planned'
  tags: string[]
  /** Informational write-up, one entry per paragraph. */
  blurb: string[]
  highlights: string[]
  links: {
    href: string
    label: string
    external?: boolean
    primary?: boolean
    /** a door that is only what it says it is for somebody signed out */
    visitors?: boolean
  }[]
  accent: string
}

export const projects: Project[] = [
  {
    id: 'circuit',
    title: 'The Circuit',
    tagline: 'A workout and movie-night tracker my friends use every day.',
    period: '2026 — ongoing',
    status: 'live',
    tags: ['React', 'TypeScript', 'Supabase', 'Realtime', 'PWA'],
    accent: '#7c6af7',
    /* ⚠️ THE FILMS ARE IN A ROOM OF THEIR OWN NOW. Reviews and the pool were tabs of the Circuit
       until they moved to Ratings (src/sections/Ratings.tsx), and two sentences here went on
       putting them in the same place. Somebody who read those and pressed "Open the app" found
       a board, a log, a feed and some charts, and no film anywhere (24 Dec 2026). */
    blurb: [
      'Reps, miles and minutes turn into points, so a run and a set of pushups can sit on the same leaderboard. We rate the movies we watch together too, in the Ratings room next door. Everyone owns their own board and it syncs across our phones as we log.',
    ],
    highlights: [
      'Standings, streaks and one-tap logging',
      'Reviews and a voting pool for picking movie night, in Ratings',
      'Pop any panel into a draggable window, like a small desktop',
    ],
    links: [{ href: '#circuit', label: 'Open the app', primary: true }],
  },
  {
    id: 'platform',
    title: 'evancook.dev',
    tagline: 'This site — one app, and every project inside it is live.',
    period: '2025 — ongoing',
    status: 'live',
    tags: ['React 19', 'Vite', 'TypeScript', 'Supabase', 'GitHub Actions'],
    accent: '#22c55e',
    blurb: [
      'Nothing here is a screenshot of something that ran once. It’s one React and Supabase app with real accounts, so the outside is a portfolio and the inside is the set of tools my friends and family actually sign in to use.',
    ],
    highlights: [
      'One codebase: the board, reviews, Snake, calls, a synth, a paint studio, a visualiser, profiles',
      'Built to be used together — draw, play and watch the same thing at the same time',
      'Invite links to join, and per-person permissions on every row',
      'Lints, builds and deploys itself on every push',
    ],
    links: [
      { href: 'https://github.com/justanothertree/yaya', label: 'View the repo', external: true },
    ],
  },
  {
    id: 'snake',
    title: 'Multiplayer Snake',
    tagline: 'The classic, rebuilt from scratch — then made multiplayer.',
    period: '2025',
    status: 'live',
    tags: ['Canvas', 'WebSockets', 'React', 'TypeScript'],
    accent: '#2ec4b6',
    blurb: [
      'My first project here, picked because it was small enough to actually finish. Then I added multiplayer rooms anyway. Built from scratch on a canvas — arrow keys on a desktop, swipe on a phone.',
    ],
    highlights: [
      'Keyboard and swipe controls',
      'Share a link and play together',
      'A leaderboard anyone can post to, no account needed',
    ],
    /* ⚠️ `#games?play=snake`, NOT `#snake`. Pressed from this page the old alias landed on the
       Games menu, so a button reading "Play now" opened a list of games (pressed in the page on
       24 Dec 2026). An alias has been rewritten to a bare `#games` by the time the room mounts,
       and that names no game: the note on gameFromHash in src/nav/places.ts has it. This is the
       address the Snake tile's own door uses, for the same reason (src/site/tryThese.ts). */
    links: [{ href: '#games?play=snake', label: 'Play now', primary: true }],
  },
  {
    id: 'finance',
    title: 'Dollar-a-Day',
    tagline: 'A dollar a day, invested for everyone in my family.',
    period: '2026 — ongoing',
    status: 'building',
    tags: ['Supabase', 'Postgres', 'RLS', 'React'],
    accent: '#f5c060',
    blurb: [
      'I put a dollar a day aside for each person in my family. Real buying is lumpy — markets close, and I buy when it makes sense — so one purchase gets split across every account. Each person signs in and sees their own share, and whether it’s ahead of or behind the dollar a day they were promised.',
    ],
    highlights: [
      'One purchase splits across every account',
      'Everyone sees only their own share',
      'Tracks how far ahead or behind schedule each account is',
    ],
    /* ⚠️ NOT "TRY THE DEMO". The very next thing on the page is "Nothing here is a demo of something
       else; every one of them is a thing somebody actually uses", and on a phone the two are on the
       screen together. That sentence is right and so was the button; it was one word for two
       things (found in review, 25 Dec 2026).

       ⚠️ AND FOR VISITORS ONLY. Signed in, the room behind it is the family's own fund, and a
       member who is not in it is sent straight back Home: a button that does nothing. */
    links: [
      { href: '#investments', label: 'See it with sample numbers', primary: true, visitors: true },
    ],
  },
]

export const skills: { group: string; items: string[] }[] = [
  { group: 'Frontend', items: ['React 19', 'TypeScript', 'Vite', 'HTML/CSS', 'Canvas', 'PWA'] },
  {
    group: 'Backend & Data',
    items: ['Supabase', 'PostgreSQL', 'Auth & RLS', 'Realtime', 'WebSockets'],
  },
  { group: 'Tooling', items: ['Git', 'GitHub Actions', 'ESLint', 'Prettier', 'CI/CD'] },
]

/**
 * What each skill actually did on this site.
 *
 * ⚠️ A CHIP IS A CLAIM WITH NO EVIDENCE. "React 19" in a rounded rectangle tells a reader
 * nothing they could not have guessed from the page being a website, and every portfolio has the
 * same row of them. What is worth saying is where the thing is USED and what it was needed for —
 * which is checkable, since the repository is public and the reader can go and look.
 *
 * ⚠️ So every line here names something specific in this codebase. None of it is a definition
 * of the technology; if a line would be true of any site that lists the same chip, it is not
 * worth having.
 */
export const SKILL_NOTES: Record<string, string> = {
  /* "most pages": the feed, the planner and the pictures do not open in windows, and a phone has
     no canvas mode at all (the switch is greyed out where it cannot) */
  'React 19':
    'The whole site is one app. The parts leaning hardest on it are the profile editor — blocks picked up, dropped and saved as you arrange them — and the canvas mode that turns most pages into floating windows.',
  /* "nearly" and "in the app", because the note above says the reader can go and look. The Lab's
     graphics programs under src/gpu are in the graphics card's own language, and the relay
     under server/, the scripts and the service worker are JavaScript. */
  TypeScript:
    'Nearly every file in the app. It catches the class of mistake that actually happens here: an invitation pointing at a room that does not exist will not compile.',
  Vite: 'The dev server and the build. Every room is its own lazy chunk, so somebody who came to play Snake never downloads the paint studio.',
  'HTML/CSS':
    'No UI framework and no CSS library — every control on this site is hand-built. That is why the whole thing can change colour, or theme, from one set of variables.',
  /* not "further up this page": in canvas mode these notes are a window of their own, with no page
     above them and no scratch pad in sight */
  Canvas:
    'Snake, the paint studio, the audio visualiser and the scratch pad on the front page are all 2D canvas, drawn frame by frame.',
  PWA: 'Installable to a phone home screen, which is how the Circuit is actually used — as an app at the gym rather than a tab.',
  /* not "and storage": pictures, and the recordings people send in a chat, are files, and files are
     kept in Cloudflare R2. Nothing here calls Supabase Storage
     (docs/2026-10-22-pictures-r2-and-postgres.md has why) */
  Supabase:
    'Accounts, database and realtime. The one thing sitting behind every room that has to remember something.',
  PostgreSQL:
    'A real schema rather than a wrapper. Scores, ratings, profiles and blocks are tables with constraints, and the awkward parts — who may claim a handle, what a demo profile may expose — are SQL functions rather than trust placed in the browser.',
  'Auth & RLS':
    'Who can see what is decided by the database, not by the page asking nicely. This repository is public, so the rules have to hold up when anybody can read exactly how they work.',
  /* "as they finish them": a stroke is sent when the pen lifts (src/party/draw.ts says why) */
  Realtime:
    'The Circuit syncs between our phones as we log, and two people in the paint studio see each other’s strokes as they finish them.',
  WebSockets:
    'Multiplayer Snake runs over its own relay, which is what keeps a race in step between players rather than each browser guessing.',
  Git: 'Every change, with the reasoning in the commit message. A lot of this codebase’s comments exist because the reason for something was worth more than the diff.',
  'GitHub Actions': 'Every push builds, typechecks and lints before it is allowed to deploy.',
  /* it said "so a diff is never half formatting and half change", which is Prettier's doing: not
     one of the rules ESLint runs here is about formatting */
  ESLint:
    'Runs on every commit, and again before every push, where a single warning is enough to stop it.',
  /* it said "Same —", and then "too", each of them pointing at the ESLint note, and the card shows
     one note at a time: pressed on its own there was nothing for it to be the same as */
  Prettier:
    'Runs on every commit — formatting is not a thing anybody here has an opinion about twice.',
  'CI/CD':
    'Pushing to main is the publish step. The site you are reading deployed itself, and the version in the footer is the commit it came from.',
}
