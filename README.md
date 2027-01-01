# evancook.dev

[![Deploy](https://github.com/justanothertree/yaya/actions/workflows/deploy.yml/badge.svg)](https://github.com/justanothertree/yaya/actions/workflows/deploy.yml)
[![Build](https://github.com/justanothertree/yaya/actions/workflows/build.yml/badge.svg)](https://github.com/justanothertree/yaya/actions/workflows/build.yml)
[![Lint](https://github.com/justanothertree/yaya/actions/workflows/lint.yml/badge.svg)](https://github.com/justanothertree/yaya/actions/workflows/lint.yml)
[![Test](https://github.com/justanothertree/yaya/actions/workflows/test.yml/badge.svg)](https://github.com/justanothertree/yaya/actions/workflows/test.yml)

> A personal web platform where every section is a live, working product — not a screenshot. Built in collaboration with AI assistants (GitHub Copilot, ChatGPT, Gemini, and Claude).

Live at **[evancook.dev](https://evancook.dev)**.

## What this is

A single React + TypeScript app that doubles as a portfolio and a real, multi-module
platform. Instead of describing past work, each nav section is something you can actually use:

- **Home** — the front page: things to try, the work behind them, and a bit about me. On a wide
  screen the rooms can open as windows on a draggable canvas.
- **Feed** — everything happening here in one list and one round trip: sittings, workouts, ratings,
  snake scores, trophies, comments, things people made and finished Lab matches. Defaults to you
  and your friends, with an All members tab. Members only.
- **Chat** — friends and conversations in one room: last-message previews, unread badges, and
  the thread where you call or challenge someone. One rooms model covers circuit rooms, a
  members-wide lounge, and friend DMs.
- **The Circuit** — a fitness tracker for me and my friends: daily workout logging, a standings
  board, charts, and a feed of everybody's days with kudos and comments. Data syncs in real time
  across devices, is **owned per user**, and is scoped to private "circuits" (groups). Signed-out
  visitors get a live public demo board plus a sandbox to play in.
- **Ratings** — group reviews of anything, not just movies: each review carries a category tag
  (movie, food, beer, restaurant, game…), so a circle can rate and compare whatever it likes,
  alongside a shared watchlist of things to try.
- **Chronicle** — a time journal: activities you start and stop, a day grid, planned sittings,
  routines, and goals with windows (this week, this month, a life-long one). It keeps no local
  copy by design — the database is the record — and a whole chronicle exports to a file and
  restores from one. Members only.
- **Investments** — a family "dollar-a-day" fund: each member sees their own allocated
  holdings, what's been promised vs invested, and whether the plan is ahead of schedule.
  Trades import from broker CSV exports and are split across the family's accounts; an
  admin ledger tracks what's allocated vs still unassigned. Feature-flagged per account,
  with a sample-data demo for signed-out visitors.
- **Games** — Snake (single-player, an online leaderboard, and room-based multiplayer over
  WebSockets), a playground, and minions you draw in Paint and walk through a park you built.
  The park is members-only and co-op over the same relay as Snake.
- **Visualiser** — dozens of drawing modes over whatever is making sound: your microphone, the
  instrument, a dropped track, or everyone in a call. Colour ramps, mirrors, trails, spin, bloom
  and feedback, and a whole room can watch one person's settings.
- **Instrument** — a synthesiser you play with the keyboard, a mouse or a phone: dozens of voices
  and a twelve-piece drum kit, a bar-based looper, a piano-roll editor, and songs you can save
  and put on your profile. What you play is kept as notes, not audio, and you can record your own
  voice over it.
- **Paint** — a drawing space that keeps the strokes you made rather than a picture of them, so a
  drawing stays sharp at any size, reaches a call in a few hundred bytes, and fits on a profile.
  Layers, frames, minions and the map maker live here.
- **Lab** — a room of toys: particles, nature, board and card games, puzzles, and things to poke
  at. About half run on WebGPU and need a recent browser. Open to everybody.
- **Calls** — voice and screen sharing between members, and the co-presence that rides along with
  it: seeing each other's pointers, playing the instrument together, sharing a window, drawing on
  the same page.
- **Pictures** — member photographs, stored in Cloudflare R2 and reached through signed URLs that
  an edge function mints; Postgres holds the row, the keys and the per-member caps. The gallery
  lives with the rest of your things in Account.
- **Accounts** — invite-based signup, member profiles built from blocks, and an admin console,
  all enforced by Supabase Auth + row-level security.

It's an evolving prototype. Two goals guide it: a codebase clean enough to be read as part of
the showcase, and a UI that explains itself to non-technical friends and family.

## Tech stack

- **Frontend:** React 19 + TypeScript, Vite 7, hash-routed SPA, three themes + global zoom,
  CSS design tokens.
- **Backend:** Supabase — Postgres, Auth, row-level security, and realtime — reached through a
  thin typed client, with security-definer RPCs for privileged actions.
- **State & sync:** a small external store (`useSyncExternalStore`) behind an adapter interface —
  localStorage when signed out, Supabase + realtime when signed in — with 30-step undo/redo.
- **Realtime play:** a Node.js `ws` relay (`server/`) for multiplayer Snake, the park, and the Lab's
  live tables.
- **Hosting:** GitHub Pages (custom domain) via GitHub Actions; the WebSocket server runs on any
  Node host.
- **Tooling:** ESLint, Vitest, Husky + commitlint (Conventional Commits), GitHub Actions for
  lint, typecheck, test, build, database guards, and deploy.

## Architecture highlights

- **Module per section** — each feature in `src/sections/` is self-contained; heavy modules are
  lazy-loaded.
- **One UI, two backends** — `src/circuit/` swaps a localStorage adapter for a Supabase + realtime
  adapter behind a single interface, so the interface is identical signed in or out.
- **Ownership enforced in the database** — Circuit rows carry an owner and group; who can see and
  edit what is enforced by RLS, not the client.
- **Resilient public board** — signed out, the board renders instantly from a bundled snapshot,
  then refreshes from a live anon RPC and self-heals stale caches.
- **Send what it MEANS, not what it looks like** — the rule the newer modules are built on and
  the reason they are small. A recorded loop is notes, not audio; a drawing is strokes, not
  pixels; a shared visualiser sends its dials, not video. So everyone renders it themselves at
  their own resolution, it stays sharp and editable afterwards, it survives being saved, and a
  drawing or a song reaches a profile in a few hundred bytes instead of needing to be hosted.
- **Mobile-first, not mobile-adapted** — phones get their own navigation (a thumb-zone bottom bar
  plus a full-screen launcher) and their own layouts, rather than a shrunk desktop: chat becomes a
  full-height messaging screen, and the log collapses each exercise to a single line so the first
  input stays above the fold.

## Security

This runs for real friends and family, so access is enforced in the database rather than the UI:

- **Row-level security on every table**, with deny-by-default for anything lacking a policy.
  The client is never the authority on who may read or write a row.
- **One visibility ladder** — Only me, Certain friends, Friends, Anyone with an account, Anyone —
  shared by profile blocks, chronicle activities and goals, circuit people, snake handles and the
  activity feed. Each account has a _ceiling_ it cannot choose above (only the owner's account can
  publish to the open web; an account whose age band is unknown stops at Friends), and that
  ceiling is applied on the **write** by `clamp_visibility` and again on every **read**, so a tier
  stored before a rule existed cannot outlive it. `Certain friends` is a list held per item in
  `visibility_certain`. Item readers ask `can_see_item`, which honours that list. The older
  two-argument `can_see()` still fails closed on `certain`, which is correct for callers that
  have no item id. An empty list reaches nobody but the owner.
- **Checked rather than asserted** — `supabase/tests/` holds a standing guard suite that asks the
  schema, not a list: which functions write a tier without clamping it, which tier columns a
  member can write with no trigger guarding them, and whether any stored tier sits above its
  owner's ceiling. It raises rather than reporting, and every rule in it has been made to fail
  once on purpose.
- **Privileged actions go through `SECURITY DEFINER` RPCs** that check membership internally
  (for example, sending a chat message resolves the author's name server-side, so it can't be
  spoofed), and are granted to `authenticated` rather than `anon` unless a signed-out visitor
  genuinely needs them.
- **Only the publishable anon key ever reaches the browser.** The service-role key exists solely
  in server-side scripts, the WebSocket relay, and edge functions, read from the environment —
  it is never bundled, and secrets are gitignored, not committed.
- **Invite-only membership** — accounts are created from invite tokens, and an admin console can
  suspend access. Per-user data ownership and private circuits scope what each member can see.

## Repository structure

```text
src/
  App.tsx            # SPA shell: nav, hash routing, theming, zoom, canvas toggle
  main.tsx           # entry point
  index.css          # global styles + design tokens
  nav/               # the one list of places, their groups, and the old addresses that still work
  sections/          # one module per room (EvanCook, Circuit, Ratings, ChatPage, Chronicle,
                     #   Investments, GamesRoom, SnakeGame, AudioVisualizer, InstrumentRoom,
                     #   PaintRoom, GpuLab, Profile, SignIn, AccountSettings, AdminPanel,
                     #   AcceptInvite, ContactForm)
  components/        # shared shell pieces (MobileNav, SettingsMenu, AmbientBackdrop, Icons,
                     #   NotificationBell, UsagePanel, FundPanel, VisibilityPicker)
  circuit/           # The Circuit: store, adapters, scoring, social, seeds, and ui/
  chronicle/         # time journal: activities, day grid, plans, routines, goals
  feed/              # the members' activity list
  finance/           # Supabase client, auth, and the investments data layer (RPC-backed)
  game/              # Snake engine, renderer, net client, leaderboard
  park/              # the members-only park: creatures, maps, co-op
  pets/              # drawn minions and how they move
  audio/             # synth voices and FX buses, the looper, note editing, song files,
                     #   the visualiser's modes and its colour ramps
  instrument/        # the instrument room's own pieces
  draw/              # the paint format: strokes, packing, flood fill, and the local gallery
  gpu/               # Lab toys, WebGPU engines, and their shaders
  lab/               # Lab catalog, feedback, matches, and call-table social
  pictures/          # member photographs: upload, signed URLs, gallery
  library/           # account sync for drawings, minions, songs, loops, and looks
  voice/             # WebRTC calls and screen sharing: session, presence, RNNoise, ringtone
  party/             # what rides along with a call: pointers, jamming, a shared transport
                     #   and clock, shared windows, drawing together
  site/              # the home page: its text as data, and the small live demos on it
  theme/             # the three built-in themes plus the custom-palette system
  profile/           # per-member look: derived identity colour and banner styles
  hooks/             # cross-cutting hooks (notifications, reveal-on-scroll, scroll fade)
  ui/                # click flair and other small UI behaviours
  dev/               # DEV-only preview harness; tree-shaken out of production
  types/             # shared type declarations
  config/site.ts     # site metadata
scripts/             # maintenance CLIs (broker CSV trade import, public-seed generator)
  fixtures/          #   invented-data broker exports for exercising the importer
server/              # Node.js WebSocket relay for multiplayer Snake, the park, and Lab tables
supabase/            # migrations, edge functions, and the database guard tests
docs/                # Supabase contract, RPC inventory, and a dated note per schema change
public/              # static assets, CNAME, web manifest, sitemap
.github/workflows/   # lint, typecheck, test, build, database guards, and GitHub Pages deploy
```

## Local development

Prerequisites: Node `>=22.12` and npm. `.nvmrc` pins 22.

```bash
npm install
npm run dev        # Vite dev server (http://localhost:5173)
npm run test       # Vitest: logic, components, and the relay
npm run lint       # ESLint
npm run typecheck  # tsc -b (plain `tsc --noEmit` checks nothing here)
npm run build      # type-check + production build to dist/
npm run preview    # preview the production build
```

The app runs fully **without** a backend: signed out, the Circuit uses a local sandbox and Snake
uses a local leaderboard. Configure Supabase to enable accounts, cloud sync, and online scores.

## Environment variables

Frontend (e.g. `.env.local`, never committed):

- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` — enable Supabase auth, sync, and the online
  leaderboard. The anon key is safe in the browser; all access is gated by RLS.
- `VITE_WS_URL` — WebSocket endpoint for multiplayer Snake (falls back to local play).

Without Supabase configured, the app degrades gracefully to local-only behavior.

WebSocket server (`server/`): `PORT`, plus optional `SUPABASE_URL` / `SUPABASE_ANON_KEY` to check
who is signed in, and `SUPABASE_SERVICE_ROLE_KEY` (server only, never in the browser) to save
multiplayer rounds. See [`server/README.md`](server/README.md).

## Deployment

- `.github/workflows/deploy.yml` builds and deploys to GitHub Pages on every push to `main`; the
  custom domain is set in `public/CNAME`.
- Deploy the `server/` WebSocket relay to any Node host (Render, Railway, Fly.io) and point
  `VITE_WS_URL` at its `wss://` URL.

## Built with AI

This site is, in part, a showcase of building software in collaboration with AI assistants —
GitHub Copilot, ChatGPT, Gemini, and Claude. The code is kept clean and reviewable precisely
because it is meant to be read.

## License

MIT — see [LICENSE](LICENSE).
