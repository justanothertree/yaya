# Working on Yaya

Evan's standard for this repository, with the project-specific facts that make each rule
actionable. Every change is production work on a public portfolio project serving real friends and
family — not a disposable prototype.

---

## 1 · Work end to end

Inspect → plan → implement → integrate → test → review → fix → verify. Across frontend, database,
realtime and configuration as the change requires. Do not stop at a proposal when the task can
reasonably be finished, and leave the repository buildable.

Then say what changed, **what was verified**, and what risk or decision is left.

## 2 · Verify the result, never the intention

> Do not claim something works because the code looks correct.

**Before the push, not after it.** Evan deploys to test — he tries things on evancook.dev rather
than locally — so the honest division is: verify everything checkable here, push, and then say
plainly what is left that only he can exercise. A bug found on the live site that a dev-server
click would have caught is a bug that was shipped, whatever happens next.

**Check what your own change made untrue.** Shipping a cause and its consequence in one sitting is
normal here, and the consequence is usually a sentence somewhere: the Account card still said the
library lives "in this browser only" an hour after the library started syncing, and a section's tab
still rendered after its only block became one that draws nothing. After a change lands, look for
what it just made stale — copy, empty states, the thing a neighbouring feature assumed.

**A MEASURED NUMBER IN A COMMENT IS A CLAIM WITH A DATE ON IT, and what falsifies it usually lands
in a different file.** `load()` in Chronicle.tsx explained, at length and with figures, that the
streaks are not awaited because `chronicle_tally` "answers each by scanning the record separately"
and takes **2.75 seconds** — ending "the evidence is in that file for whoever finishes it". It had
been finished two days later: `chronicle_tally_one_pass` made it one pass and the same call takes
**617ms**. The comment was not wrong when written and nothing in that file changed; the thing it
described lived in the database. It nearly cost a whole tick re-doing the rewrite, which is exactly
the waste §12 warns about from the other direction. **When a change makes a measured claim untrue,
grep for the number** — and prefer writing down the decision and its reason over the figure that
justified it once.

**And it is often a NUMBER rather than a sentence, because every figure describing a list is a
claim about what that list holds.** Teaching the goals strip to count the late ones left `weight`
— the line inches below it — counting the old thing: Today's badge said 2, the line said "1 left",
and two unfinished rows sat underneath. **The dangerous half is that a derived figure can fail by
VANISHING.** That line hides itself at zero, deliberately, because "0 left" under a heading only
states the obvious — so on This week it did not show a wrong number, it disappeared, and a tab with
work in it said nothing about that work. A wrong number gets noticed; an absent line does not. So
after widening what a view shows, **find every figure derived from the same list and check the ones
that render nothing at zero first**.

- **`npm run typecheck` is the only real typecheck.** The root `tsconfig.json` has `files: []` plus
  references, so `tsc --noEmit` checks **zero files** and passes on anything. `npm run typecheck`
  runs `tsc -b`.
- `npm run lint`, then `npm run build`. The pre-push hook runs the build, so a broken tree cannot
  reach the remote — but finding out at push time is finding out late.
- **⚠️ AND UNTIL 28 Oct 2026 `npm run lint` LOOKED AT TYPESCRIPT AND NOTHING ELSE.** The config
  had one block, `files: ['**/*.{ts,tsx}']`, and a file matching no block has no rules to break —
  so every `.js` and `.mjs` in the repository passed by saying nothing. Measured:
  `npx eslint server scripts` printed nothing and exited 0, and went on printing nothing after
  `undefinedFunctionCall()` and an unused const were appended to `server/ws-server.js`. That file
  is the relay the park's realtime runs on; `scripts/mobile-audit.js` is what this project's whole
  viewport doctrine is measured with. It is the same blind spot as the worktrees note above and
  vitest's `exclude`, in the opposite direction: there the set was too big, here it was too small,
  which is the direction nothing ever contradicts. Node globals cover `server/` and
  `scripts/*.mjs`; `mobile-audit.js` gets BROWSER globals, because it is pasted into the pane and
  talks to `document`.
- **AND A TOOL THAT WALKS THE PROJECT ROOT WALKS THE WORKTREES TOO — ALL OF THEM.** vite.config.ts
  has a long note about vitest running seven copies of the suite because the desktop app puts a
  background task's checkout in `.claude/worktrees/<name>/`, which is gitignored and very much
  still on disk. **eslint had the identical blind spot and nobody had told it**: `npm run lint` is
  `eslint .` from the root. Measured on 22 Oct with six worktrees open — `npm run lint` said
  **86 problems**, `npx eslint src` said **13**. Seventy-three belonged to other checkouts, so the
  "0 errors, 85 warnings" quoted on commit after commit was a figure about seven repositories.
  Fixed by `globalIgnores(['dist', '.claude'])`. **The warning COUNT was the harmless half** — the
  real risk is that an error in somebody else's half-finished worktree fails the gate here, about a
  file this checkout does not contain. When a new tool is added that scans from the root, ask it
  the same question before trusting a number it prints.
- **`npm run test` is vitest over the PURE modules, and it exists because the code was already
  shaped for it.** strike.ts, cast.ts, walk.ts, play.ts, zone.ts, mapDoc.ts and solid.ts all say
  in their own comments that they are pure so they can be asked a question without a browser —
  and for a long time nothing asked. It runs on pre-push and in CI.
  What belongs in it is anything with a UNIT or an INVARIANT in it: the pet-height conversions,
  a jump arc, a dodge's reach, a cast's radius, the gap between a fissure's steps, a round trip
  through a saved format. What does not is anything needing a real browser — layout, paint,
  focus, a frame — and that is what the Browser pane is for. A hook's wiring is the exception
  in the next bullet.
- **A HOOK IS TESTED WITH `renderHook`, UNDER happy-dom, AND IT OPTS IN ONE FILE AT A TIME.**
  The step 6 review found three fixes living in useBus's wiring — the Start wake, a yes reading
  the page at the press, Catch up reading an older offer — and undoing any of them turned nothing
  red, because vitest had no DOM and so nothing could mount the hook. `@testing-library/react`'s
  `renderHook` mounts the real hook; `vi.mock` fakes only the transport (voiceSession's party
  channel), the friends on the call are pages of the real bus.ts, and fake timers drive the
  hook's own clock (`src/lab/social/useBus.hook.test.ts`, `useFollow.hook.test.ts`). Every new
  hook keeps that coverage, each case made to fail once. ⚠️ **A harness has defaults too**, and
  this one's first version sat on them: friends arriving in Bo's own instant, a tab always
  visible, a gate never shut, a wire carrying only well-formed messages — and 12 of 37 mutations
  of the wiring stayed green behind those until each was varied. **Per file, by
  `// @vitest-environment happy-dom` on its first line, never in vite.config.ts**: the pure
  suites stay in node exactly as they were, and the DOM is not free — measured 30 Nov 2026, the
  40 smallest pure files took 8.4 s under happy-dom against 3.6 s in node, about 0.12 s a file,
  which across the whole suite would be most of a minute spent building DOMs nothing reads.
  **And a listener count wants React's own listener paid for first**: the first root in a
  document adds a `selectionchange` listener to it that is never removed, so an unmount case read
  it as a leak whenever it was the first to mount (`-t` alone, or 3 of 10 shuffled seeds) and
  passed in file order only because an earlier case had paid. Mount and unmount an empty hook in
  `beforeAll`; a leaked `visibilitychange` still goes red with it there.
- **IT IS NOT ONLY `src/` ANY MORE, AND THE RULE THAT GOT IT THERE IS WORTH KEEPING.** It picks up
  `server/lib/*.test.mjs` and `supabase/functions/**/*.test.ts` as well, because the same sentence
  kept being true somewhere new: a rule written where nothing can call it is a rule nobody checks.
  `sanitizeSettings` was the relay's only check on client-supplied room settings, inside a
  2,713-line module that opens a socket at import. The picture size check needed a deployed
  runtime, a member's JWT and R2 credentials. `parseTrades` is 514 lines deciding what counts as a
  buy, with a fixtures README spelling out seven exact expected results that **nothing ever read**.
  When something important is unreachable, move the decision out rather than concluding it cannot
  be tested — that is what `server/lib/settings.mjs`, `supabase/functions/pictures/verdict.ts` and
  `src/finance/designation.ts` all are.
  `scripts/*.test.mjs` joined them on 4 Nov, and it is the clearest case yet of the same
  sentence: "never edit an applied migration" was a rule in prose, and prose cannot be run.
  `scripts/migration-md5.test.mjs` asks the directory instead, which is why it found eleven
  files out of step rather than the one that was written down.
- **Write the expectation from the world's SHAPE, never from the code's sum.** This is the same
  rule as the note below about `across(PARK_TALL)`, and it is the difference between a test and
  a second copy of the bug: `outBy(n) * PARK.across * ASPECT === n * PARK_TALL` says "a creature
  is this tall on screen", while comparing against `across(n * PARK_TALL)` says nothing at all.
  A new test earns its place by being made to FAIL once — reintroduce the bug it is for and
  watch it go red, then put the code back.
- Exercise the **actual user flow** in the Browser pane where the change is observable.
  `.claude/launch.json` defines the dev server; `#dev-profile`, `#dev-admin`, `#dev-usage`,
  `#dev-investments` and `#dev-park` are workbenches for surfaces that need a session. `DEV_PREVIEW`
  is read at module scope, so those need a full reload, not a hash change.
- **`#dev-call?name=Ann` is the workbench for anything that rides a CALL** — the party, the Lab's
  presence, cursors, call-table games and the tour — as a call between tabs of one browser
  (`src/dev/labCall.ts`). Open one tab per person; `kind=` (dm, circuit, profile, lounge),
  `stranger=1`, `unfriend=Cy` (one side is enough: the list travels with the tab, so the
  friendship is broken both ways), `meter=1`, `admin=1` (that tab's Lab lists the toys the owner
  hid, as an admin's does — the listing and nothing else), `id=` and `pace=` (the party tour's
  timers, 0 < pace ≤ 1, the same on every tab) are in its header. No audio and no
  Supabase: it carries exactly the `party` envelopes a real call does, so `speaking` is always
  false and real Realtime latency is not in it. ⚠️ ITS ROSTER MUST CHANGE THE WAY A REAL CALL'S
  DOES — on a `bye` and never on silence, because a crashed peer stays on a real roster for the
  rest of the call. It used to expire silent tabs after 4 s, and that made a crash look eleven
  seconds shorter than production can make it, in a commit message, as a measurement.
- **`#dev-park` is the only workbench for a GAME, and it earns the difference.** The park is
  members-only, so its whole boss fight shipped on reasoning alone until it existed; the first
  fight run in it found a boss that walked off the map and never came back. It joins `park-dev`,
  never `park`, so a test creature never appears on somebody's screen — and it grants nothing,
  because ParkRoom's `authed` is a courtesy rather than a lock (the relay socket is
  unauthenticated regardless). Walking the park used to need the `requestAnimationFrame`
  stand-in above, and needs it again: rAF fired in the pane on 28 Oct 2026 (~89fps) and did
  NOT on 5 Nov (a 500ms frame count never settled, pane hidden) — so ask it before believing
  either, and a park that does not move may be a park nothing is driving.
- **A test built from the same sum as the code confirms the mistake.** The park's `across()` and
  `down()` take SCREEN-heights while nearly everything is written in PET-heights, so the correct
  call is `across(v * PARK_TALL)` — and the factor went missing three times: a dodge that crossed
  most of the field, and a boss's mark and wave landing past the edge of the world so two of its
  three big attacks could never hit anybody. The wave was "verified" landing in the right place,
  because the check divided by `across(PARK_TALL)` and cancelled the error out exactly. **Measure
  through a path that shares no arithmetic with the thing being measured** — the field's own
  width, a pixel rectangle, a readback of painted pixels. And when a conversion goes wrong twice,
  the fix is not a third careful call site: it is `outBy(petHeights)`, which has nowhere to put a
  wrong factor.
- **And it is not only about factors: a test that asks the same QUESTION as the code gets the
  same answer, including when that answer is wrong.** The fissure's test asked `gap > r + r` —
  do the circles overlap — which is the sum `patchesOf` was making, so it agreed with it and
  reported floor between the steps. The real question has a third term: `inPatch` expands every
  patch by the TARGET's own footprint, so "there is a gap" and "somebody fits through it" are
  different claims. Swept with `inPatch` itself, there was nowhere to stand from scale 1.0 up —
  a plain player's own fissure was a wall, not only a boss's. The same shape twice in one
  sitting: the gallery's cap was "120 items", which is the store's own limit, and the question
  underneath it was how many BYTES that is and what happens to the one that does not fit.
  **Measure a gap against the thing that has to occupy it, not against zero.**
- **A FIXTURE CAN NEUTRALISE THE THING UNDER TEST AND STILL LOOK THOROUGH, which is worse than a
  thin test because it reads as a wide one.** `chronicle_tally` was rewritten to bound its candidate
  entries by the span of each goal's own windows, and the check was a differential sweep against the
  live function over eight rounds of random data — random sittings, boundary-exact ones, a 400-day
  one, an open entry, every goal shape. It agreed exactly. Perturbed with the new bound asking
  where an entry STARTED rather than whether it had ENDED, it still agreed exactly, on all eight
  rounds: the sweep hung a life-scope window on every goal, which drags `min(from)` back to 1970 and
  makes any lower bound a no-op. The data was generous and the one dimension being tested was
  pinned flat. **Perturb before believing a sweep, and when it stays green ask what in the fixture
  is holding the thing still** — here, one window per goal was setting the very bound under test.
  With the life window given a goal of its own, the mistake was 3,068–4,106 minutes across ~22 keys.
  **And the commonest version of this is a fixture sitting on DEFAULTS.** It happened twice more
  within two days, both in round trips — save a copy, lose everything, put it back, compare. Those
  are only worth the fields the fixture fills: deleting every rating from the import left all 34
  tests green, because nothing in the fixture had a rating, and an unsorted list passed because the
  fixture inserted it in order already. A round trip, a serialiser, a copy constructor or a
  migration must be fed a row where **every field is something other than its default**, and then
  each field dropped in turn to watch it go red — nine of them here, all caught only after the
  fixture was rebuilt.
- **A UNIT IN A COMMENT IS NOT A UNIT, and a bound typed in beside a table that owns the answer
  will agree with the bug.** Two of the three things the park's first wave got wrong were a
  number disagreeing with the sentence above it. The flock's standoff was `PARK_TALL * scale *
1.6` — a sensible-looking body and a half, and 75% outside the reach of every swing in the
  game, so the whole wave could neither be hit nor hit back. A minion's life band read `[8, 26]`
  under a note promising "two or three swings", which against the softest move is up to five
  each and fifty to clear a wave. Worse, its TEST read `expect(m.life / 5).toBeLessThan(6)`
  under a name saying two or three: the 5 was typed in beside a move table that owns it and the
  6 came from the band rather than from the claim, so the test stayed green about the thing it
  was named after. Write the pool in SWINGS and the standoff in FOOTPRINTS — ask the table, and
  assert the number in the sentence. **And sweep the band's own ends, not two fixtures**: both
  fixtures here sat near the bottom and the creature that exposed it rolled near the top.
- **A feature can be blocked by a NEIGHBOURING mechanic, and it looks exactly like itself being
  broken.** With the wave finally reaching the player, swings still felled nothing — because
  `canBeHurt` was `stun <= 0`, so the safety window and the no-control window were one number.
  That is enough against one attacker, whose wind-up leaves a gap; a crowd in contact has none,
  so the frame the stagger ends the next one lands. Measured: a held attack key produced ZERO
  live swings in 2.4s while surrounded, against seventeen with the field empty. Every honest
  reading of the symptom pointed at the hit test, which was fine both times. **When a thing does
  not happen, check that the room is letting you ask** — the same shape as `.park-field` always
  being rendered, one layer up.
- **A dynamic `import()` in the pane is served from the BROWSER's module cache, and HMR does
  not clear it.** Pure functions are the one thing that copy is safe to ask — but only if it is
  the version on disk. A probe comparing a creature with and without a `spell` layer reported
  them identical AFTER the fix that separates them, because the module it imported was the one
  loaded before the edit; the honest-looking conclusion was "the fix does not work", and the fix
  was fine. Add `?fresh=${Date.now()}` to every dynamic import in a probe. It costs nothing and
  the failure mode is a wrong diagnosis, not an error.
- **A timed-out browser call keeps running, and its keypresses land in your next trial.** The
  pane gives up on the promise; the page does not. A three-trial fight harness that ran over
  the limit was still holding the guard key during the _next_ call's control run, which duly
  reported a defence that was up for 0.4s and broke twice while nothing was pressing it — a
  number that looks like a bug in the feature and is a bug in the harness. Keep a call under
  the limit, split long runs across calls, and have every loop capture a generation counter and
  return when it changes.
- **The dev server is not the thing you ship, and `yaya-prod` exists for that.** Thirty-odd
  changes were verified against `npm run dev` and none against the built bundle, which is a
  different program: `import.meta.env.DEV` strips whole branches, chunks split, and the
  workbenches go. `preview_start` with `yaya-prod` serves the real build on :4173. Two things
  are different there and both matter — **`#dev-park` does not exist**, so the park's
  production path is one I cannot reach at all without an account; and **:4173 is its own
  origin**, so what it remembers is separate from the dev server's.
  That second one is how the Games page turned out to be telling somebody with no creatures
  about two games when there were three.
  **⚠️ BUT "ITS OWN ORIGIN" IS NOT "EMPTY", AND THIS NOTE SAID IT WAS.** The separate origin
  starts blank and then STAYS, across every later `preview_start` — and the app seeds it on
  the way in. Measured on 16 Oct: `localStorage` at :4173 held **40 keys** before anything was
  touched, and clearing it and loading one page put **six** straight back (`ui_scale`,
  `cursor_skin_v1`, `theme.custom.on`, `click_fx_style_v1`, `click_fx_v1`,
  `voice.volume.v1`). One of the forty was `dev_preview_member`, set there by some earlier
  session and still sitting in the port nobody thinks of as stateful.
  So the first-visit property belongs to the FIRST VISIT, and that visit spends it. To see an
  empty state, clear localStorage deliberately and reload — do not assume the port gives it to
  you. (`import.meta.env.DEV` is false in that bundle regardless, so a stale
  `dev_preview_member` there changes nothing; a stale THEME or scale very much does.)
  **And a third, which bounds what any of it proves: `:4173` is the real build with YOUR
  `.env.local` inlined.** Vite bakes `VITE_*` in at build time, so the bundle you serve there
  carries your own values and the deployed one carries the repo's — `.github/workflows/deploy.yml`
  passes `VITE_WS_URL: ${{ secrets.VITE_WS_URL }}`, while `.env.local` here says
  `ws://localhost:8080`. Measured: five built chunks contain `localhost:8080`, and the pane logs a
  refused connection to it on every load. That is this machine's config, not something shipping —
  but it looks exactly like a dev URL leaking into production, and the grep that finds it in
  `dist/` cannot tell the two apart. **So a `:4173` check is sound about code and says nothing
  about anything env-dependent**, and `grep dist/` for a suspicious constant wants the deploy
  workflow read before it is believed.
- **A CHANGED CHUNK NAME PROVES ONLY THAT SOME DEPLOY HAPPENED, NEVER THAT IT CARRIED YOUR
  CHANGE.** `vite.config.ts` defines `import.meta.env.VITE_APP_VERSION` as
  `GITHUB_SHA?.slice(0, 7)`, so the commit is IN the bundle — every deploy from a new commit
  rewrites whichever chunk holds it, that hash cascades through `__vite__mapDeps`, and the entry
  chunk and most others are renamed. Measured 17 Nov 2026 on a CI-only commit that touched no
  `src/` file at all: the live entry chunk came back byte-for-byte the same SIZE, 385,060, with
  **547 differing bytes, every one of them a chunk-filename reference**. "The chunk name changed"
  had been quoted that day as evidence for two releases and is worth nothing; its companion claim,
  that a non-code change must not change the bundle, is simply false here.
  **The bundle states its own commit, so the check is one grep**: `VITE_APP_VERSION:"<7 chars>"`
  must equal `git rev-parse origin/main | cut -c1-7`. That answers _did it deploy_. For _did it
  carry my change_, grep the chunk for a string only the change introduces, **with a control
  string that must go to 0** — three new sentences arriving while a false one leaves is a reading
  no broken grep can fake, and it is what made that day's two releases provable anyway.
  ⚠️ **And re-discover the asset URL from `index.html` every time.** An entry-chunk URL captured
  ten minutes earlier 404s after the next deploy, and grepping a 404 BODY answers 0 for every
  string — which reads exactly like the change having been reverted. Same day, same hour: three
  sentences read 0 and the honest-looking conclusion was a regression that had not happened.
- **AN EDGE-FUNCTION DEPLOY SENDS THE WHOLE FILE AS ONE ARGUMENT, AND THERE IS NO DIFF TO
  LOOK AT.** Every other way code reaches production here goes through `git`, where a wrong
  file announces itself as a diff and the pre-push hook builds it. `deploy_edge_function`
  takes the file's entire contents inline, applies it instantly, and shows nothing — so on
  26 Oct the `pictures` function went live as version 10 with the literal string
  `PLACEHOLDER` as its whole body, from a template value left in the call. 87.9 seconds, and
  it would have broken every upload, view and delete in that window. **Read the file and pass
  what you read**, and afterwards prove the deployed module is the one you meant.
  ⚠️ **AND THE PLATFORM'S 401 PROVES NOTHING**, which is what made the first check worthless:
  with `verify_jwt` on, the gateway answers an unauthenticated POST before any code runs, so
  `{"code":"UNAUTHORIZED_NO_AUTH_HEADER"}` comes back identically from a working function and
  from a syntax error. A function with no body cannot be told from a healthy one that way. The
  check that works is to make the deployed code say something only it would say — here, a
  preflight carrying `Access-Control-Request-Headers: x-yaya-echo-probe-9f3a`, which came back
  with that exact string echoed, because echoing is what this file's `corsFor` does and no
  gateway invents it. **Ask the deployment for a sentence that is in your source and nowhere
  else.**
  ⚠️ **AND THAT PROBE ANSWERS "DOES IT RUN", NOT "IS IT THE RIGHT FILE" — which is the question
  the PLACEHOLDER incident was actually about.** Any healthy version of this function echoes that
  header, so v13 and v14 are indistinguishable by it; a file that is wrong but still compiles
  passes. The check that settles it is a real diff, and `get_edge_function` makes one possible:
  it returns the deployed source, so write that back out and compare it to disk. Done twice on
  29 Oct, and the second time is the one that shows why it is worth the trouble: v15 differs from
  v14 by a single COMMENT line, which no probe could ever distinguish. Two different questions,
  two checks: **the probe proves it boots, the diff proves it is yours.** The transcription risk
  is real and unavoidable, because the tool takes the file's text inline and there is no CLI here
  — so the diff is the only thing standing between a dropped character and production.
  ⚠️ **AND A RECORDED HASH IS A MEASURED CLAIM WITH A DATE ON IT, §2's own rule applied to this
  very bullet.** This said "Deployed `pictures` is md5 4f070d96d1edf024f474934d60eb2ed7, 23,874
  bytes" as a standing fact, and it stopped being one the next time the function was deployed —
  which is a thing this file tells you to expect and had not done about itself. The current
  figures belong beside the version, so: **v16, 3 Nov 2026** — `index.ts` 28,463 bytes, md5
  `f5594457d9fc86b8a7adf7df3b8c2457`; `verdict.ts` 4,556 bytes, md5
  `4aa1b9bb902e6d25e329e8593fc4217c`; both byte for byte the repository's copies. Do not trust
  these; `get_edge_function` answers in one call and `md5` of the file on disk answers in another.
  ⚠️ **AND A THIRD CHECK IS WORTH MORE THAN BOTH WHEN THE DEPLOY IS FOR A GATE: ask the deployed
  function to REFUSE you.** v16's whole point was closing `op: 'check'` to the publishable key,
  and the two 401s are distinguishable, which is what makes the probe meaningful — the function's
  own body is `{"error":"not authenticated"}` while the gateway's is
  `{"code":"UNAUTHORIZED_NO_AUTH_HEADER",...}`. Getting the FUNCTION's sentence back from a call
  carrying the anon key proves the code ran and refused, which a diff cannot show and a boot
  probe cannot either.
- **THE REAL SUPABASE STACK RUNS HERE — START THE DAEMON FIRST.** `dockerd` is INSTALLED in the
  cloud sessions and simply not running, and "no Docker, so the database tests could not run" was
  written down for a pass before anybody tried `dockerd &`. It starts, pulls through the proxy and
  runs containers. Two catches, both measured on 7 Nov 2026: `supabase start` PRE-PULLS every
  service's image even with `-x`, and storage-api's layers come from CDN hosts this proxy refuses
  (403) while Docker Hub rate-limits (429) — so start the CLI (the version CI pins, run from a
  scratch dir, never added to package.json) against a scratch COPY of `supabase/` with storage,
  realtime, studio, analytics and edge_runtime disabled, leaving the repo's config alone. What
  comes up is the real thing: Supabase's Postgres 17, GoTrue issuing sessions and PostgREST
  verifying them. `docs/2026-11-07-lab-catalog-and-feedback.md` has the commands.
  `supabase/tests/plain-postgres/build.sh` is the fallback when even that is unavailable: the same
  `sql_paths` files on the installed plain Postgres 16 behind `00-platform.sql`, a stand-in for the
  API roles and `auth.uid()`/`auth.jwt()` only — good for SQL assertions, never for "the API works".
  It drops the dump's MAINTAIN grants on a pre-17 server and puts Supabase's PERMISSIVE default ACL
  back before loading a draft, so a draft that forgets its revokes is caught; Postgres refuses to
  run as root and cannot reach the scratchpad, so its cluster lives under `/var/lib/postgresql`.
- **Co-op IS testable, with two tabs and a doorless relay.** "Only a second machine can check
  this" was written on seventeen commits and was not true. The real relay refuses to show one
  person to another until Supabase has verified their token server-side, and a local relay has
  no Supabase config — so two dev tabs never meet. That door is correct and must not be
  weakened; `scripts/park-stub-relay.mjs` stands in for the pipe behind it instead. Start it
  with `PARK_STUB_RELAY=yes` (it refuses otherwise), point `VITE_WS_URL` at it, open two tabs
  on `#dev-park` and walk both in. The first minute of the first run found a friend's cast
  landing for nothing on the host's boss — a flag shared with their swing, dead for weeks.
  ⚠️ **ITS `lab:` ROOMS ARE NOT DOORLESS, AND MUST NEVER GROW A DOOR OF THEIR OWN.** A Lab
  table on the stub makes every decision through `server/lib/labDoor.mjs`, the file the relay
  imports, and stubs only Supabase's three answers: a dev tab sends `stub-who {uid, friends}` in
  place of the session it has no token for, and two people are friends only when each one's
  list names the other. So `stranger=1` and `unfriend=` are refused by the relay's own rule, and
  `scripts/park-stub-relay.test.mjs` reads the stub's source to keep it that way.
  `STUB_WAKE=ms` holds every socket opened in that first stretch, as a free relay asleep does;
  `STUB_KILL_AT=ms` exits once, as a deploy does. The door against a real Supabase is
  `scripts/lab-door-probe.mjs`, on the local stack above.
- **A faithful double is the hard part, and an unfaithful one looks exactly like a product
  bug.** Three of the four "bugs" that first run turned up were mine: the roster keyed peers by
  `id` where `readSomeone` reads `from`, it did not carry the room's boss the way the relay's
  `outNow` does, and it sent `presence` on a disconnect where the client only removes somebody
  on `over`. Read the server before believing the client is wrong.
- **AND AN UNFAITHFUL DOUBLE HIDES BUGS AS WELL AS INVENTING THEM, which is the worse direction
  because nothing looks wrong.** `pvStart` checked that an activity existed where
  `chronicle_start` also checks `archived_at is null`. So the Routines list offered a ▶ on a step
  whose activity had been archived, the pane started it happily, and the live site would have
  answered "no such activity" about an activity named on the button's own face. The bug was found
  by reading the server, not by driving the room — the room said it was fine. The other direction
  cost time the same day: `pvSaveGoal` rebuilt a goal from `NewGoal`, which has no `shared` field,
  so every edit unticked a goal from the profile while the real `chronicle_goal_save` never names
  that column. One invented a loss, one concealed one. **When a guard exists on the server, copy
  it to the double in the server's own words** — and when the double and the room agree that
  something works, that is one source, not two.
- **COUNT THE WRITE PATHS BEFORE CLAIMING A RULE HOLDS, and ask which of them ASSERT a value and
  which MEASURE one.** "A sitting cannot start in the future" went into `chronicle_entry_add` and
  `chronicle_entry_edit` with a note saying a rule only one path keeps is one you get around.
  There were four more: `chronicle_import` kept neither span rule, and `chronicle_visit` — the
  writer nobody presses — grew a single row for as long as a tab stayed visible, crossing a day
  in one beat. Ten functions write to that table; the query is three lines and finds them all:
  ```sql
  select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'   -- ⚠️ or pg_get_functiondef raises on array_agg
    and pg_get_functiondef(p.oid) ~* '(insert into|update|delete from)\s+public\.chronicle_entries';
  ```
  ⚠️ **AND THE BOUND BELONGS ONLY TO THE ASSERTED ONES.** `chronicle_start` and `chronicle_stop`
  close a timer with `ended_at = clock_timestamp()`, so a timer left running thirty hours IS a
  thirty-hour sitting — measured, not claimed. Refusing it would throw away what somebody did,
  and a CHECK constraint spelling the rule onto the table would make closing that timer fail —
  which, since `chronicle_start` closes the old sitting before opening a new one, would stop them
  starting anything at all. A tidy-looking constraint that locks the room. This was written down
  three times as "every other way into this table refuses a span longer than a day" before the
  enumeration showed two that cannot. **The schema already says this**: `chronicle_plans` carries
  the day rule as a CHECK and `chronicle_entries` does not, because a plan is always typed and an
  entry can be timed. That gap is right, and reads exactly like one to close.
- **The useful form of the question is per TABLE and about CONSTRAINTS, not about files.** Asked
  of all four chronicle tables — _which rules live in a function rather than in a constraint, and
  does the second path keep them?_ — two paid. `chronicle_entries` keeps its span rules in
  functions, so ⬆ Put one back restored sittings nobody sat. `chronicle_goals` has
  `counts = 'minutes' OR activity IS NOT NULL` as a CHECK, which is HALF the rule: the other half,
  that the activity must name a metric, is a fact about a different row and cannot be a CHECK at
  all, so a file restored goals that read 0 for ever. The tables whose rules are all constraints —
  plans, and most of activities — were covered on every path without anybody doing anything.
- **`.park-field` is always rendered, so it does not mean you are in the park.** The field is
  the frame; only its contents are gated on `walking`. Two long measuring runs this session
  produced nothing because they were driving a park nobody had walked into. Check for
  `.park-one.is-me`, or for the Leave button.
- **`previewMember` MAKES NO SESSION, so a room whose data only comes from Supabase renders
  empty in the pane — and an audit of it passes.** The harness flips client-side gates and feeds
  components mock data; it has no token, so every RPC quietly answers nothing. Chat, People,
  Profile and Ratings have stand-ins in `src/dev/previewMember.ts` and are fine. Chronicle keeps
  **no local copy** by design, so for six features it rendered its empty state and only its empty
  state: a streak chip was called verified because the module exported the function that makes it,
  and a 375px sweep reported `0 undersized, 0 off-edge, 0 clipped` against a paragraph and two
  buttons. The first load of a seeded room found a live bug — every repeating derived goal on the
  site read `0 / 30` with the minutes in the totals two inches above it. **A room with nothing in
  it passes every check there is**, so count what the sweep examined before believing it, and give
  a members-only surface a stand-in the way `src/dev/chroniclePreview.ts` does.
  The signed-in Circuit board has one since 9 Nov: `src/dev/circuitPreview.ts` runs the REAL
  adapter over a double that shares Chronicle's preview store, so a set counted in one room shows
  in the other's cell. Its first run found two autosave bugs that unit tests and SQL could not see:
  a cell's sessions line vanished after every save, and a day's photo was forgotten, so clearing
  the numbers deleted the day.
- **A DEV-only harness is a claim about the BUNDLE, and the bundle is greppable.** `previewMember`
  folds to `false` in production, which kills the branches and not necessarily the module: a
  statement-level call at module scope — `let S = seed()` — is a side effect rollup cannot prove
  pure, so it keeps the whole file. 2.78 kB of invented fixture shipped to real users on a module
  whose header said it tree-shook out. Neither the `import.meta.env.DEV` guard nor switching a
  namespace import to named ones changed it, both measured as an identical bundle hash; building
  the store behind a function fixed it. `grep` the built `dist/assets/*.js` for a string only the
  harness contains, and keep its data in plain literals on exports nobody reaches.
- **⚠️ AND THE SECOND CAUSE IS CODE SPLITTING, WHICH NO GUARD AND NO FUNCTION WRAPPER FIXES.**
  The note above is right that a module-scope call keeps a file, and acting on it only got half
  of `previewMember.ts` out. Measured on 26 Oct: `index-*.js` carried
  `{id:"preview-me",name:"Preview You",…}` plus a run of discarded `t(180), t(174), …`.
  Making the message fixtures lazy removed the calls — the half with a real cost, about a dozen
  `Date` constructions per page load — and `preview-me` was **still there**. The next question
  is the one that settles it: **is the binding referenced, or merely defined?** Counting its
  occurrences in the chunk gave three, and the telling one was in the chunk's own EXPORT LIST
  (`Vv as ad`). previewMember.ts lands in the shared entry chunk while Chat and Account are
  split out, so the binding is re-exported ACROSS a chunk boundary; every importer's
  `previewMember ? … : …` folds correctly at its own site and the export survives anyway.
  So `import.meta.env.DEV` folding is a claim about BRANCHES, never about the module, and an
  `export const` reachable from a lazily-loaded chunk ships whatever it holds. Grep `dist/` for
  a string only the harness contains, and when it is still there after the obvious fix, ask
  whether the minified binding appears more than once rather than guessing at another cause.
- **A dynamic `import()` in the pane is a SECOND COPY of the module, and the app is bound to
  the other one.** Reaching into a module store from the console to drive a room —
  `setWorld(...)`, and the like — can update that store, fire a listener you registered on it,
  and move nothing on screen, because the component imported its own instance. It is worse than
  a technique that never works: it worked earlier in the same session and failed later, decided
  by load order, so a passing run proves nothing about the next one. Anything that survives a
  reload can cross the gap — write to localStorage, reload, and drive the app's own controls
  like a person would. Module state cannot.
- **`?fresh=` COPIES THE MODULE YOU NAME AND SHARES EVERYTHING IT IMPORTS, and both halves of that
  will mislead you.** The two notes above are each true and each incomplete. Measured in the pane:
  a fresh `import('/src/dev/chroniclePreview.ts?fresh=…')` came back with an EMPTY store, so the
  module you name really is a second copy — but a write made through a fresh
  `import('/src/chronicle/cloud.ts?fresh=…')` landed in the APP's store, because that module's own
  `import '../dev/chroniclePreview'` carries no query and resolves to the instance already loaded.
  So a probe can reach the running app's state, as long as the state lives in a DEPENDENCY of the
  module it freshly imports — and putting `?fresh=` on the module that owns the state is how you
  get a blank answer and conclude the feature is broken.
- **AND HMR HAS ALREADY PUT A QUERY ON THE APP'S COPY, so the plain path is the wrong instance
  too.** The sharpest version of the trap, because it needs no `?fresh=` to spring and it arrives
  halfway through a session that was working. After any hot update the app is bound to
  `/src/dev/chroniclePreview.ts?t=1791958465904`; a probe's `import('/src/dev/chroniclePreview.ts')`
  resolves to the unqueried URL, which is a THIRD store with its own state — and
  `import('/src/dev/chroniclePreview')` without the extension is a fourth. Measured: the planner's
  own form reported saving, the store read back four plans unchanged, the save function returned
  `{ id: 'pv-p-new-9' }` for a store whose counter was at 1, and the app's real instance had all
  three plans in it the whole time. An hour of "the planner silently does nothing" about a planner
  that was never broken. **The counter is the tell** — two instances mint `…-new-1` independently,
  so a freshly-minted id that disagrees with the ids already in the store means you are holding the
  wrong copy. To reach the app's own instance, import the URL the browser actually loaded:
  ```js
  const url = [...new Set(performance.getEntriesByType('resource').map((e) => e.name))]
    .filter((n) => /myModule\.ts\?t=/.test(n))
    .sort()
    .pop()
  const app = await import(url)
  ```
  And prefer a reading the PAGE gives you over any module read: the plan list on screen had been
  right from the first submission.
- **⚠️ CORRECTED 28 Oct 2026: the pane reports `document.visibilityState` as `visible`, hidden or
  not.** This used to say the opposite, and the stand-in below was written because of it —
  `useVisits` treats hidden as "not viewing" by design, so its beat never fired and the feature
  read as dead. Measured with the pane not displayed, `visibilityState` is `visible`, so nothing
  gated on being seen is suppressed any more and the stand-in is dead weight:
  `Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })`
  It is kept here because it is harmless and still works if the pane ever goes back — but a
  feature that looks dead in the pane is no longer explained by this, so look for a real cause.
- **`if (rule.cssRules)` is not how you tell a group rule from a style rule, and believing it
  cost two wrong diagnoses in one sitting.** Chrome's `CSSStyleRule` implements
  `CSSGroupingRule` now, for CSS nesting — so every plain rule HAS a `cssRules`, an empty list,
  which is truthy. A walker that branches on it recurses into nothing, never examines the rule,
  and reports that NO rule sets the property while the computed value plainly says one does.
  Both times the honest-looking conclusion was "it must be an inline style" and both times it
  was a stylesheet rule four lines from the one I was reading. Check `.length`, or use
  `whoSets()` in `scripts/mobile-audit.js`, which does.
- **THE SITE'S OWN NAV HAS `‹` AND `›`, so finding a stepper by its glyph finds the wrong button
  and clicks it silently.** `[...document.querySelectorAll('button')].find(b => b.textContent
.trim() === '‹')` matches `nav-arrow-l` long before it reaches the chronicle day stepper — the
  click lands, nothing throws, and the day does not move. Twice in one session that produced a
  reading taken against a day that had never changed, and the second time it looked like a real
  finding: a sidebar "stuck" on today across three days, which was two nav clicks and a component
  that is pinned to today on purpose. **Scope the query** — `document.querySelector('.chron-day
button[aria-label="The day before"]')` — and before believing a stepped reading, assert the
  label moved. Anything with an `aria-label` or a `title` should be found by that, never by its
  glyph.
- **`read_page` PRINTS A NAME FROM `title` OR `aria-label` AND NOT FROM TEXT, so a blank there is
  not a nameless control.** Two false reports in one sitting: four plan-row buttons showed as
  `button [ref_39]` with no name, and the goal tick-boxes showed as `checkbox "on"`. Both were
  fine. The buttons carry `<span class="sr-only">Change this plan</span>` — `.sr-only` here is the
  clip technique, `display: block`, and contributes the name normally — and the checkboxes are
  wrapped in a `<label>` holding the goal's title, which is where their name comes from; "on" is
  the `value` attribute showing through. **Ask the DOM before believing the tree**: read
  `innerHTML`, `title`, `aria-label`, and whether an input sits inside a label. The tree is a
  rendering, and this one is lossy in exactly the direction that invents accessibility bugs.
- **A CLAMP IS NOT A FIX, AND IT HIDES THE BUG IT LOOKS LIKE IT SOLVES.** "% of the day recorded"
  was the SUM of a day's sessions capped at 100, and the cap was deliberate — the comment beside it
  said "103% of your day reads as a bug while 100% reads as a full day", which is right about the
  symptom and wrong about the cause. Sessions may overlap, so the sum double-counts every shared
  minute: an ordinary day of 9-to-5 work with a call inside it and music over the whole lot read
  **70.8%** of a day holding **33.3%**, and the month grid turned that into **1,020 minutes
  recorded** of a day that held 480. Capping it did not make it less wrong, it made it
  unfalsifiable — four overlapping morning sittings reported **100% of the day** and a full
  **1,440 minutes** with the entire afternoon blank, which is the most confident possible wrong
  answer and the one shape nothing on screen can give away. **When a figure needs clamping, the
  clamp is the evidence: ask what question it is answering.** Here, "how much of this is
  accounted for" is a UNION and "how much did I do" is a SUM, and one line of code was being asked
  both. The fix had nothing to clamp afterwards, because a union cannot exceed its window — which
  is the tell that the right question had been found.
- **And a unit RECONSTRUCTED from a percentage is a round trip that stops closing.** The same grid
  got its "2h 19m recorded" label by multiplying its own percentage back out over `24 * 60`, which
  is exact only while the denominator is also 1440. It is not: `dayBounds` is correctly **1380**
  minutes on a spring-forward day and **1500** on a fall-back one, which is also why a constant
  denominator was wrong twice a year on its own. Carry the number in the unit the label speaks.
- **AN ERROR RESPONSE CARRIES NO CORS HEADERS, SO THE BROWSER REPORTS CORS INSTEAD OF THE STATUS.**
  The worst disguise met so far, and it cost a day. A picture upload failed with "No
  'Access-Control-Allow-Origin' header is present on the requested resource", which names a
  configuration nobody had got wrong: the bucket's CORS policy was fine. R2 had answered the PUT
  **400**, and a 400 from S3-compatible storage does not carry the CORS headers its 200 would — so
  the browser, unable to show a cross-origin response it was not permitted to read, reported the
  missing header rather than the status underneath. **The CORS message was about the RESPONSE TO
  the real error.** The real error was that `R2_ACCESS_KEY_ID` had a trailing newline from a
  copy-paste, visible only as `%0A` inside `X-Amz-Credential` in the signed URL, so every
  signature was built from a malformed credential.
  **So when a browser says CORS, read the STATUS first** — the Network tab has it even when the
  console does not — and when a credential is involved, look at what was actually signed with.
  Secrets are trimmed on the way in now, because no credential has meaningful surrounding
  whitespace and nothing anywhere displays the character that was there.
  **And the same shape has a sibling worth naming: a diagnosis that is right about the symptom and
  wrong about the cause survives, because the fix is never attempted.** The reachability check
  added to find this reported "could not reach R2 at all" — true, and about nothing.
- **A PREFLIGHT THAT DOES NOT CARRY `Access-Control-Request-Headers` TESTS HALF OF CORS, and the
  half it skips is the half that breaks.** The `pictures` edge function was checked with
  `curl -X OPTIONS -H 'Origin: https://evancook.dev' -H 'Access-Control-Request-Method: POST'`,
  came back **204** with the right origin echoed, and that was written down as "CORS works despite
  verify_jwt being on". It proved the ORIGIN was allowed. The server answers that part
  unconditionally, so the question that mattered was never put to it: the function returned a FIXED
  `Access-Control-Allow-Headers: authorization, content-type`, and `supabase.functions.invoke`
  also sends `apikey` and `x-client-info`. A browser requires EVERY requested header to appear in
  that list, so the preflight failed and the POST was never sent — surfacing as **"Failed to send a
  request to the Edge Function"**, which names no header, no origin and no status, and reads like
  the function is down. Send the headers the real client sends, and prefer ECHOING
  `Access-Control-Request-Headers` over listing them: a list cannot be right for a client library
  that adds one later, and a header-name allow list was never the security boundary anyway — the
  origin list is the gate and the JWT is the lock.
- **`getBoundingClientRect()` IS NOT A VISIBILITY TEST, AND A CLOSED `<details>` IS THE PROOF.**
  Counting what is on a screen looks like `querySelectorAll('button, input, …').length`, and in a
  room with folds that is a count of the DOM. Worse, the obvious repair does not work: a control
  inside a collapsed fold reports `display: block`, `visibility: visible`, an `offsetParent`, and
  a **39×44** box. Chrome hides it on the UA's `::details-content` pseudo-element, which
  `getComputedStyle` of any real ancestor cannot see, so there is no property to read.
  `checkVisibility({ contentVisibilityAuto: true, … })` is the only one that knows. Measured in
  chronicle: **66 in the DOM, 38 on screen**, the gap being three folds. `scripts/mobile-audit.js`
  had the identical blind spot — its `shown()` asked those same four questions and admitted **27
  controls inside closed folds, 0 of them visible** — so every figure it ever printed about a room
  with a fold was about more than the room. It cuts both ways, as these always do: it flagged tap
  targets nobody can reach, and it measured a collapsed box and called it fine, so a control that
  is correct closed and broken open read as correct. Fixed there; ask it of any new sweep.
- **⚠️ BUT `checkVisibility()` TAKES NO OPTIONS HERE, AND THE RULE ABOVE SHIPPED WITH THREE.**
  The correction arrived one commit later and is sharper than the original. Passing
  `contentVisibilityAuto`, `opacityProperty` and `visibilityProperty` looks like being stricter,
  and two of them are strict about things this app does on purpose — above all that **every room
  is wrapped in `.reveal`, whose computed `opacity` is 0 in the Browser pane**, because the
  entrance animation never advances there. So `opacityProperty: true` answers false for every
  control on the site. `shown()` admitted nothing and `mobileAudit` reported **a flawless zero of
  everything, for three rooms running**, against a screenshot that plainly showed the controls —
  the most confident possible wrong answer, in the checker whose whole doctrine is that a clean
  number is not a clean room. Plain `checkVisibility()` is what is wanted: `display: none` and
  `content-visibility: hidden`, which is the closed-fold case, and nothing else. Measured on one
  button: plain `true`, `{opacityProperty:true}` **false**, `{visibilityProperty:true}` true.
- **SO MAKE A CHECKER SPEAK BEFORE BELIEVING A ZERO FROM IT.** Both of the above were caught by
  the same move, and it costs one call: inject the fault the sweep is for and watch it name it.
  A 16×16 control in a row and a 600px child in a 120px box, appended to the live room, give
  `tooSmall: 3` and `spills: 4` with each named by size — and both return to `0` when removed.
  A sweep that has not been made to fail this session is a sweep reporting that it ran.
- **AND A CHECK WHOSE ONLY OUTPUT IS SILENCE CANNOT BE TOLD FROM A CHECK THAT NEVER RAN —
  `if cmd | grep -q …` is the shape that does it.** The bullet above wants the fault injected,
  which is the right move when the checker is in the pane; in CI you often cannot, so the checker
  has to speak on SUCCESS instead. Written the obvious way, a missing `cmd` fails the pipeline,
  leaves the `if` false, skips the error branch and takes the step **green having asserted
  nothing** — `bash -e` never fires, because the failure is inside an `if` condition. Measured
  17 Nov 2026 while adding exactly such a guard to `db-guards.yml`: **two of its three test cases
  "passed"** because the stub `docker` was not on PATH, a `C:/…` PATH entry splitting on its own
  colon. Two lines fix it — capture the output once and make a failure to capture it fatal, then
  PRINT what was examined, so the proof is readable afterwards instead of inferred from nothing
  having been said. That job now logs the eleven containers it found and which one is absent.
  ⚠️ **And when the thing asserted is a tool's FLAG VALUE, the valid names are version-specific
  and a wrong one may only WARN.** `supabase start -x` takes `mailpit`, while the container it
  stops is `supabase_inbucket_yaya` and the published docs say `mail` — those docs describe a
  later CLI, and against the pinned 2.122.0 seven of their nine names are wrong (`storage` is
  `storage-api`, `rest` is `postgrest`, `auth` is `gotrue`). An unrecognised value prints
  `WARNING: … not valid to exclude` to stderr and the command **proceeds**, so the obvious guess
  would have left the job green and fixed nothing. Read the list out of the pinned source
  (`apps/cli/src/command-internal/service-catalog.ts` at the tag), and have the step fail on that
  warning rather than trusting the name.
- **A `useRef` IS NOT A FIRST-RUN GUARD, BECAUSE A REF SURVIVES THE REMOUNT THE GUARD IS FOR.**
  `<StrictMode>` is on in `src/main.tsx`, so in development every effect mounts, cleans up and
  mounts again. A `useRef(false)` that gates an effect's body reads as "do this once" and is
  really "do this once per PAGE": the second mount finds the ref already set, skips the body, and
  anything the first mount's cleanup tore down is never rebuilt. Nothing contradicts it — the
  cleanup ran, the guard is doing what it says, and the only evidence is a feature that is
  silently dead after a remount.
  App.tsx already carries the two halves of this, both found the expensive way: a ref guard that
  let a dev load publish this browser's defaults over a real profile (`already: false` then
  `already: true`, one write per load), and a first-render flag that let a fresh `#circuit` steal
  focus on arrival, fixed by **comparing the previous value instead of remembering that it ran**.
  That is the general repair: a comparison is immune to being run twice, where a flag is not.
  **The guard is not always wrong, and the distinction is the cleanup.** A guard whose effect has
  no teardown is usually deliberate and correct — `EightsDemo` and `SpadesDemo` both use one so
  the opening hand is dealt once rather than twice, which is StrictMode being defended against
  properly. A guard whose cleanup RESETS the ref is also right: that is a "is it running" flag,
  as in `HeroPlay`'s rAF loop. The broken shape is specifically **a guard + a cleanup that leaves
  the ref set**.
  Swept 21 Nov 2026 and the answer was **zero**, which is worth writing down so the next person
  does not re-do it: 96 `useRef(false)` in `src/`, four matching guard-and-set inside an effect,
  and of those three have no teardown and one resets. The query that answers it, rather than a
  list that rots — a ref assigned `true` inside a `useEffect` with `[]` deps and a cleanup that
  never assigns it `false`. ⚠️ **Written the obvious way the sweep is useless**: the first pass
  flagged only "has a cleanup" and reported `HeroPlay` as broken, which it is not, and said
  nothing about the three that were fine for a different reason. Three false positives out of
  four is a sweep nobody runs twice.
- **AND A COUNT USED AS A JUSTIFICATION IS A MEASURED NUMBER — §2 applies to it before it is
  written down, not after.** The figure above went into two comments and a commit message as the
  reason for a restructure while it was still the DOM count. Nothing downstream would have
  contradicted it; a wrong number that argues for a change you were going to make anyway is the
  one nothing falsifies.
- **THE VITE DEV SERVER CAN HOLD A STALE IMPORT STAMP, AND NEITHER A RELOAD NOR A CACHE-BUSTING
  QUERY CLEARS IT.** Distinct from the HMR traps below, which are about the BROWSER's module
  cache: here the served source of `App.tsx` itself still contained
  `/src/dev/chroniclePreview.ts?t=1792776071408`, so the page died on `does not provide an export
named 'pvActivities'` — an export plainly present on disk, with `npm run typecheck`, `npm run
test` and `npm run build` all green. A reload fetched the same stale source, and so did
  `?r=1`. Only stopping and restarting the dev server fixed it. **A pane error that contradicts a
  green build is a question about the server, not about the code** — restart it before spending
  any time on the diagnosis it is suggesting.
- **`grep -c $'
'` ANSWERS "EVERY LINE" IN THIS BASH TOOL, whatever the file holds.** The
  escape does not survive the way the command is passed, so the pattern arrives empty and
  matches everything — and the count it prints is the file's line count, which looks exactly
  like "every line ends CRLF". Measured 5 Nov 2026 on the schema baseline: `grep -c $'
'` said
  **14,471 of 14,471** while `tr -cd '
' | wc -c` said **0 bytes**, and `od -c` agreed with
  `tr`. That matters here because `.gitattributes` pins every `.sql` to LF for the md5 protocol,
  so "does this file carry CR" is a question somebody asks on purpose. Count the BYTES:
  `tr -cd '
' < f | wc -c`.
- **Measurement lies more often than code does.** `.card` transitions `box-shadow`, so
  `getComputedStyle` reports interpolated values — inject `*{transition:none!important}` before
  measuring. `performance.now()` cannot see canvas work. The Browser pane collapses to 0×0 between
  calls, so resize immediately before measuring.
- **⚠️ THREE OF THE FOUR THINGS THAT "NEVER HAPPEN IN THE BROWSER PANE" NOW HAPPEN, AND THE PANE
  IS WHERE THAT CHANGED RATHER THAN THIS REPOSITORY.** This bullet is the exact shape §2 warns
  about — measured claims with a date on them, falsified by something in a different program —
  and it had been load-bearing for months. Re-measured **28 Oct 2026**, pane hidden:
  - `requestAnimationFrame` **fires**: 45 frames in 505ms, **89fps**, median gap 11.4ms. It ran
    with the pane not even displayed. So an animation loop DOES run, and the corollary that made
    this dangerous is gone with it — a blank canvas after a hot reload is now evidence of a
    broken renderer rather than evidence of nothing. The `setTimeout` stand-in is no longer
    needed; where it is still wired in it is harmless and no longer proves anything by itself.

    ⚠️ **AND THAT ONE WENT BACK THE OTHER WAY ON 5 Nov 2026 — rAF DOES NOT FIRE WHILE THE PANE IS
    HIDDEN.** Measured: a probe that counted frames for 500ms and then resolved **never settled
    at all**, killed by the tool's own 45-second limit, with `document.hidden` false the whole
    time. Which is the lesson this bullet was written to teach, now demonstrated twice in nine
    days and in both directions: **a limitation of a tool is a measured claim, it is re-measured
    by somebody else without telling you, and it can come BACK.** The cost today was nearly a
    wrong diagnosis — the home page's snake sat motionless and the obvious reading was that the
    change under test had broken its loop. The stand-in works and is needed again:
    `window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 16)`
    — patch it, then remount the component (a hash change is enough, a reload wipes the patch),
    and the loop runs. With it, the snake's painted pixels moved while its length stayed put,
    which is what "it is playing itself" looks like as a number.

  - `ResizeObserver` **fires**, both the initial callback on `observe()` and an element-only
    resize with no window involved (probed directly: a div taken 100px → 300px, two callbacks,
    widths `[100, 300]`). The investments chart's sizing is built on this and was verified
    through it — its viewBox followed the card from 299 → 683 → 577 as the room changed columns,
    with no reload.
  - `resize_window` **does fire a `window` resize event** — one listener call per call to it. The
    manual `dispatchEvent(new Event('resize'))` is no longer required.
  - `document.visibilityState` reads **`visible`** while the pane is hidden, where this file says
    it reads `hidden`. Whatever `useVisits` needed that stand-in for, it needs re-checking rather
    than re-applying.

  Two of the four are unchanged and still bite: `prefers-reduced-motion` cannot be emulated, and
  `window.confirm` is auto-dismissed and returns `false` — so a confirmed action appears to do
  nothing and the feature appears broken (this cost an hour on the paint room's Clear button,
  which was fine). `window.prompt` still throws outright; see its own note below.

  **The rule this leaves behind is bigger than any of the four.** A limitation of a TOOL is a
  measured claim like any other, and the tool is updated by somebody else without telling you —
  so it rots silently and in the dangerous direction, because a workaround for a limitation that
  no longer exists keeps working and keeps hiding what it was hiding. Re-probing all four cost
  one tool call. **Before building a stand-in for something the pane "cannot do", spend that call
  asking it.**

- **`window.dispatchEvent` MAKES `window` THE TARGET, WHICH COLLAPSES CAPTURE AND BUBBLE INTO
  REGISTRATION ORDER — so it cannot test a capture-phase `stopPropagation` at all.** The second
  unfaithful-synthetic-event trap in two days, and it produced a confident false failure. The new
  photo viewer listens on `window` in the CAPTURE phase and stops propagation, so one Escape
  closes the photo and leaves the dialog behind it standing; Modal listens on `window` in the
  bubble phase. Probed with `window.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))`,
  **both closed** — because when you dispatch ON window, window is the target, and at the target
  node every listener fires in the order it was registered regardless of phase. Modal mounted
  first, so Modal went first. Nothing was wrong with the code. Dispatched from an element inside
  the page instead — `viewerImg.dispatchEvent(…, {bubbles: true})` — the event captures down
  through window first and the behaviour is correct. **Dispatch a synthetic event from where a
  real one would originate**, never from the node whose listeners you are trying to order. And
  note what this means for the product: `stopPropagation` separates listeners on DIFFERENT nodes
  and `stopImmediatePropagation` is what separates listeners on the SAME node.
- **`setPointerCapture` THROWS FOR EVERY SYNTHETIC `pointerId` EXCEPT 1, AND A HANDLER THAT
  CAPTURES BEFORE IT ACTS READS AS COMPLETELY DEAD.** Measured on 27 Oct, asking the browser
  directly rather than guessing: `pointerId: 1` is **accepted** — Chrome treats it as the active
  mouse pointer — while `2` and `99` raise **NotFoundError**. So a probe that dispatches
  `pointerdown` with an invented id takes down whatever ran after the capture call. It cost a
  wrong diagnosis on the new hold-to-ramp button: holding moved nine minutes and a tap moved
  **zero**, which looks exactly like a broken control and was a broken probe — the hold happened
  to use id 1 and the tap used id 2. **Dispatch pointer events with `pointerId: 1`**, and when
  one synthetic press works and another does not, suspect the id before the component.
  It is worth fixing in the product too, for a different reason: capture is an enhancement (it
  stops a repeat running away when a thumb slides off a small button) and the step is the point,
  so the step goes first and the capture is allowed to fail. A real finger always has a live
  pointer, so this would never have shown up from use — only from being asked.
- **A `computer` click in the pane is about 1ms long, which is shorter than a frame.** Measured:
  pointerdown and pointerup one millisecond apart. Anything that samples a LEVEL once a frame —
  a held key, a held button, a cast slot — never sees it, so the feature reads as broken and is
  not. Use `left_click_drag` when you need the button held, and take a control reading before
  believing a click did nothing. It is also worth fixing in the product when the control is one
  people tap: a person's click is 60-120ms and nearly always survives, and "nearly always" is a
  control that occasionally ignores you. Two of today's readings were this, and a third was a
  four-second cooldown still running from the previous trial — wait for the ready state, do not
  count seconds.
- **`window.prompt` is worse than `confirm`: it THROWS.** `prompt() is not supported` comes
  straight back out of the call, so it does not return null quietly — it aborts whatever handler
  asked, halfway through. Every naming flow in the app goes through it: ⬇ Keep, Make a minion,
  and renaming a layer. Untouched, those look like crashes rather than a pane limitation. Stand
  it in the same way as rAF, with a queue, before driving any of them:
  `window.__answers = ['Clawbert']; window.prompt = (q, d) => { const a = window.__answers.shift(); return a === undefined ? d : a }`
- **So put the logic where it can be asked a question, and leave the wiring in the component.**
  The pets module's physics is pure functions in `src/pets/play.ts` for exactly this reason: with
  no rAF, a loop that owns its own maths is a loop nobody can check. Called directly, `stepBody`
  answers "what happens if you hold right for half a second" with no browser involved — which is
  how the platformer's jump arcs, its one-way ledges, its coyote window and the reachability of
  every treat were verified. It is also why `effortFor` was lifted out of the JSX: reduced motion
  is unobservable in the pane, and a single frame at t=0 looks identical either way.

## 3 · Security is part of every change

Assume real users and sensitive data, because there are and it is.

- **The house pattern for member data**: table with RLS **on**, **zero policies**, **no grants** —
  deny-all — reached only through `SECURITY DEFINER` RPCs that check `auth.uid()` and consult
  `can_see()`. `profile_blocks`, `profile_notes` and `member_library` all work this way. It means
  "what may be read" is one question answered in one place, rather than a policy and a grant that
  have to agree.
- **`revoke … from public` does NOT cover `anon` in this project.** `anon` holds execute directly,
  so a revoke aimed at `PUBLIC` leaves it untouched. Always `revoke all … from public, anon`, then
  prove it:
  ```sql
  select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute');
  ```
- **Don't grant what cannot be used.** A function that refuses `anon` on its own first line but is
  still callable by `anon` is an entry somebody must reason about at every review.
- **"RLS makes that grant inert" IS A PER-PRIVILEGE CLAIM, and one privilege is not covered.**
  `profile_blocks` and `profile_notes` sat at RLS-on / zero-policies / **13 grants** for a month
  under the reasoning that deny-all makes the grant harmless — which was verified by asking as
  `anon` and reading zero rows, a check on `SELECT`. Measured on a scratch table with RLS on and
  zero policies: `INSERT` refused, `DELETE` allowed but **0 rows**, and **`TRUNCATE` succeeded and
  emptied the table**. There is no TRUNCATE policy type, so RLS never applies to it; what stood
  between `anon` and an empty table was PostgREST having no verb that emits one — the API's
  surface, not a privilege check. **Enumerate the privileges and ask it of each.**
- **And nobody granted those 13 — the schema's default ACL did.** `pg_default_acl` on `public`
  hands `arwdDxtm` to `anon` and `authenticated` on **every new table**, so deny-all is something
  each table has to be given, never something it starts with. A revoke is a correction, not a fix:
  ask the standing query in `docs/rpc-inventory.md` rather than trusting a table's age.
- **Two different tiers are not one decision.** A block's visibility tier and a page being
  published are separate switches; so are a page and its activity feed. "Anyone" honestly meant
  "any member" for as long as only members could load a profile, and everybody who ever chose it
  chose it under that meaning.
- **Never leak whether a member exists.** A name nobody has and a member who has not opted in must
  return the same answer through the same path — the property `get_public_profile` and
  `sendPasswordReset` are both built around.
- The service-role key must never gain a `VITE_` prefix; Vite inlines `VITE_*` into the public
  bundle. `.env.local` is gitignored.
- `docs/rpc-inventory.md` holds the standing checks as **queries, not a table** — the table version
  drifted in four weeks and was wrong in both directions. `docs/2026-09-15-member-to-member-sweep.sql`
  simulates a session to ask what one member can see of another.

## 4 · Supabase is a production backend

- Read the existing tables, functions, policies and RPCs before changing any of them.
- **`profile_blocks.block_type` has no check constraint.** Every block type is enforced by
  `save_my_profile_blocks` and nowhere else — adding one is a `create or replace` of that function,
  not an `alter table`.
- Use `apply_migration` for DDL and record the reasoning in `docs/YYYY-MM-DD-*.sql`, marked
  ✅ APPLIED with the migration name. Those files are the project's memory of _why_.
- **NEVER EDIT A MIGRATION PRODUCTION HAS ALREADY APPLIED.** Put the fix in a new timestamped
  migration. A migration file is not source code that can be corrected; it is the record of an
  event, and the database it describes has already moved on — `schema_migrations.statements[1]`
  keeps the text that ran whatever the file later says.
  `scripts/migration-md5.mjs` checks this on every `npm run test`, against
  `supabase/migrations/applied.md5`; that file's header has the body rule and the regenerating
  query. **It is a pin, not an exemption**: a divergence records the exact text allowed, so a
  second edit to a diverging file fails like a first edit to any other. **Every file needs a
  line**, and one with none fails as well — a migration applied without its hash recorded is the
  same gap from the other side. The schema baseline is the only exception, named in the script
  rather than inferred, because it is a `db dump` and not a statement anybody ran.
  ⚠️ **The rule had been broken three times before anything could say so**, and only one of the
  three said so in its own header. All three were the same well-meant edit — adding
  `drop … if exists` so the file could replay — which is exactly the kind that looks like
  tidying. The safe annotation is the HEADER: the body rule strips the contiguous `--` lines at
  the top, so a note can always be added above an applied migration without moving its md5.
- **Before replacing a live function, take a behavioural baseline** — `md5()` of its output in a
  simulated session — and compare afterwards. Replacing `get_member_activity` was provably a no-op
  for members because of this.
- **Ask the owner before anything irreversible**: dropping tables or columns, deleting or
  rewriting rows, anything touching another member's data. A `create or replace` is recoverable; a
  `delete` is not.
- **A local cap that is looser than the server's is a silent half-save.** `member_library`
  carries `check (octet_length(body::text) <= 131072)`, and a refusal from `put` in
  `library/cloud.ts` is not a crash — the item is still exactly where it was, owed in the outbox
  and asked about again (since 28 Nov 2026; before that it was simply dropped). A refusal for SIZE
  will be refused every time it is asked, though. So the only thing that can stop somebody being
  told "Kept" about something the account will never hold is the LOCAL ceiling, and three of the four synced kinds did not have one that
  worked: the gallery's was 200KB (copied from the maps store, which does not sync and answers a
  different question), and minions and songs had none at all. They share `ACCOUNT_ITEM_BYTES`
  now. **And measure it in the server's unit**: `octet_length` counts UTF-8 bytes while
  `JSON.stringify(x).length` counts UTF-16 code units, so a name with an emoji in it measures
  smaller here than it does there — a ceiling set to exactly the right number still leaks if it
  is measured in the wrong one.
  ⚠️ **AND THAT PARAGRAPH WAS STILL MEASURING THE WRONG TEXT, for ten weeks after it was
  written.** `body` is jsonb, and `body::text` is the database's own rendering of it, not the JSON
  the browser sent: a space after every comma and every colon outside a string, and `1e-7` written
  out as `0.0000001`. A packed drawing is thousands of comma-separated numbers, so the account
  counted about a quarter more than the fixed, byte-correct `bodyBytes` did, and three pictures
  the Paint room had called "Kept" were refused on every load (found in Evan's console, 9 Dec
  2026). **A client-side copy of a server-side measure is a claim about the server, and only the
  server can check it**: `supabase/tests/library-body-bytes.json` is bodies with the sizes a real
  Postgres gave them, asked of `bodyBytes` by vitest and of CI's database by
  `supabase/tests/library-body-bytes.sql`, with the line itself put to the real `library_put` one
  byte either side. When a limit lives on the server, find the expression that enforces it
  (`pg_get_functiondef`, `pg_get_constraintdef`) and test the client against what THAT returns.
- Do not make unrelated changes to working Supabase functionality.

## 5 · Cost and third-party services

**32 MB of Supabase's 500 MB free tier** on 15 Oct 2026 — and that figure is here as an order of
magnitude, not a fact to maintain. It said 26 MB until this was checked, which is the same rot §11
describes; ask instead:

```sql
select pg_size_pretty(pg_database_size(current_database()));
```

The part that does NOT go stale is the reasoning: `member_library` caps a person at 400 items /
20 MB, which is right for eight people and roughly 9× too generous at two hundred — revisit around
fifty active libraries.

- Prefer an existing capability over a new service.
- Reason about the **worst case**, not the normal one.
- One home per thing. Splitting storage across providers doubles the places a thing can live, which
  is the bug class behind "the song plays but the editor says it's empty".
- Cloudflare R2 earns its place when real media arrives (rendered audio, video, images) — not for
  note-events and stroke lists, which are tiny and belong beside the rest of the data.

## 6 · UI across every viewport

The grid collapses to a single column below **700px**; the appearance tray has its own breakpoint
at **56rem**. Check phone (375), tablet (~820) and desktop (1440) — and prefer `resize_window`
over assuming.

Watch for: touch targets, text overflow, horizontal scroll, keyboard interaction, modals, dynamic
content, and a control that is only explained by a `title` attribute — a tooltip does not exist on
a phone.

**Root font-size is fluid**, so `rem` is not a reliable unit for anything measured in pixels.

**`scripts/mobile-audit.js` answers this rather than a checklist does.** Paste it into the
Browser pane at 375 (the `mobile` preset also emulates touch, so `(pointer: coarse)` rules
apply) and call `auditRooms()`. It reports sideways scroll, anything past the right edge,
clipped text, targets under **24×24** — WCAG 2.5.8, an outside bar rather than a preference —
and controls carrying no word that are explained only by a `title`.

The exclusions are the whole value of it, and the first version had none: a naive sweep flagged
fourteen things on home and twenty-seven in the instrument, and nearly all were correct by
design. `sr-only` text is MEANT to be clipped to a pixel, a piano keyboard is MEANT to scroll
sideways with adjacent keys, a palette is MEANT to be a tight grid, and a link in a sentence
cannot be 24px tall without changing the line it sits in. **A checker that cries wolf about a
room's whole toolbar is one nobody runs twice** — so each exclusion is a rule, never a skip
list of names. What survived it was three things, and all three were real.

**`mobileAudit` NOW ASKS THE CONTAINER TOO, because asking it by hand was a step I kept skipping.**
`sideways` and `offEdge` are measured against the viewport, and an ancestor that manages its own
scrolling swallows everything inside it: the goal row sat **32px wider than the list holding it**
through every clean report. That used to be a manual `el.scrollWidth - el.clientWidth` on the list,
the card and the container — and on 14 Oct the same blind spot produced **three** faults in one day
(a day log's buttons orphaned on their own line, a goal row's ✕ the same, and a 66-character title
taking a card 223px past its own edge), each found by eye and none by the sweep. So `spills` is a
rule now: content past its own box with `overflow-x: visible`, excluding anything that declares the
axis itself or contains something that does — the piano keyboard and the day strip stay silent.
Measured across nine rooms, a healthy site reports one finding at six pixels; with the bug put back
it names the whole chain down to the culprit while `sideways`, `offEdge`, `clipped` and `insideOut`
all still read zero. **One fault arrives as a chain and the LAST entry is the one to fix.** **And a clean number is not a clean room.** Fixing that overflow with
`flex-wrap` plus `min-width: 0` took every figure to zero — `listOver`, `cardOver`, `mainOver`,
`sideways`, nothing undersized or clipped — while a screenshot showed every title crushed to a
3px column reading ":". The numbers were zero BECAUSE the titles had been destroyed. `min-width:
0` without a floor is not "let it shrink", it is "let it vanish": whatever in the row is rigid
wins and the one flexible thing pays the entire bill. Give the text a floor in **pixels** (the
root size is fluid, so `rem` is not a length here), and take a screenshot before believing a
layout fix.

**`flex: 1` DOES NOT SHRINK AN INPUT, and the reason is worth knowing rather than re-deriving.** A
flex child defaults to `min-width: auto`, and for an `<input>` that resolves to its `size`
attribute's worth of characters — twenty by default, about **202px**. So `flex: 1` gives it room to
grow and no permission to shrink, and a compose box in a narrow card simply runs off the end: the
guestbook block was **144px past its own card** at a third width and 63px at a half, for as long as
that block has had a small size. `minWidth: 0` is the whole fix, and it changes nothing where there
is already room.

The same `min-width: auto` default is why a **grid** row will not let its contents ellipse — a
66-character goal title measured 437px inside a ~300px card — and the same floor rule applies to
the repair: give the text a pixel floor one level down, or `min-width: 0` is "let it vanish".

Two more instances are in the tree and **neither is demonstrated**: the chat compose input
(`circuit/ui/Chat.tsx`) and the custom-tag box (`circuit/ui/MovieRate.tsx`). Both are `flex: 1` with
no floor; both looked fine at 375 because their containers are full-width there, and I could not
reach a narrow enough state to make either fail. Worth a look if those surfaces ever go into a
column.

**A new control counts as a UI change.** It is easy to remember the viewport pass for a layout and
skip it for "just a button" — but buttons are what crowd a tile, overflow a toolbar and end up
under a thumb. The block toolbar carries six of them on a cell that is 61px tall.

**⚠️ AND A TABLET CHECK IN THE PANE IS A MOUSE CHECK.** Only the `mobile` preset emulates touch.
Measured: at the `tablet` preset (768) and at a custom 820, `matchMedia('(pointer: coarse)')` is
**false** and `maxTouchPoints` is **0** — so "check tablet (~820)" above tests a small laptop
window, and every `(pointer: coarse)` rule the site has is silently absent. That cuts both ways:
it invents failures that a real tablet would not have, and it hides the ones it would.

To see what a tablet sees, collect those rules and apply them unconditionally:

```js
let css = ''
for (const sheet of document.styleSheets) {
  let rules
  try {
    rules = sheet.cssRules
  } catch {
    continue
  }
  /* a media rule, told by its own media list — a plain style rule has an empty cssRules */
  for (const r of rules ?? [])
    if (r.media?.mediaText && /pointer:\s*coarse/.test(r.media.mediaText))
      for (const inner of r.cssRules) css += inner.cssText
}
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }))
```

27 blocks, 4 kB of declarations. ⚠️ **AND IT FOUND SOMETHING THE 375 SWEEP STRUCTURALLY COULD
NOT**: every `input`, `select` and `textarea` on the site took its touch size from
`@media (max-width: 640px)` alone, with no `(pointer: coarse)` alternative — so a control that was
40px on a phone was **21px on a tablet held in the hand**, under the 24px floor. The 375 sweep
passes it because the width query matches there. A width query is not a pointer.

✅ **FIXED the same day — `76eb155`, 16 Oct 2026**, "a width query is not a pointer, so no tablet
had a touch-sized field". The gate is `@media (max-width: 640px), (pointer: coarse)` now and
`src/index.css` carries 31 of those; the block's own comment has the measurement, including why
that one rule had to leave the Circuit's phone-layout block rather than widen with it. Said here
because the paragraph above reads as an open bug and is a RECORD of what the technique found —
§12's "the notes are a log, not a backlog" applied to this file, which had not applied it to
itself. The technique is still the point: a width query is not a pointer, and the snippet above is
how you ask.

**Browsers this cannot reach.** The Browser pane is Chromium, so responsive behaviour and touch
emulation are testable and **Firefox and Safari are not**. This project has already been bitten by
a Firefox-specific audio trap — `667366c`, automation dated in the past — so anything touching Web
Audio, canvas timing, or recent CSS syntax should be handed over as _"needs a look in Firefox"_
rather than reported as verified. Say which it is; do not let the two blur.

## 7 · Performance

Identify obvious problems; do not optimise prematurely. Known shapes here: per-frame canvas work
belongs behind a dirty-rect or a bake, realtime messages should carry changes rather than state,
and an effect whose dependency is rebuilt every render tears down and rebuilds whatever it owns —
memoise anything derived that an effect depends on.

## 8 · Preserve what works

Identify what a change could affect before making it. Protect database contracts, authentication,
realtime, existing user data, public routes, mobile behaviour and deployment config. If a contract
must break, say so explicitly and handle the migration deliberately.

**A cache that evicts is a DELETE, once the store syncs.** Five stores here ended `write` with
`slice(0, MAX)`, which reads as tidy housekeeping and was written when each of them was the only
copy. `library/cloud.ts` then made four of them a cache: `watchLibrary` diffs `localRows()`
against the previous snapshot and sends `library_drop` for anything that has gone, because while
it is watching, "gone from here" can only mean somebody deleted it — the one thing a cold sync
cannot establish, and the reason sync itself never deletes. An eviction is indistinguishable from
a deletion, so keeping a 121st picture deleted your first off your account. **Nothing local may
quietly drop an item that something else mirrors**: refuse the new one and say so. The fifth
store, maps, does not sync and so holds the ONLY copy — where an eviction is worse still.

**A SAVE THAT WRITES EVERY COLUMN IS A DELETE FOR THE ONES THE CALLER FORGOT.** The sibling of the
rule above, found three times in two days in chronicle. The shape is always the same: an optional
field, a caller that does not mention it, and a function that reads that silence as erasure.
`editEntry` passed `null` for the note on every edit and `chronicle_entry_edit` said
`note = nullif(btrim(coalesce(p_note,'')),'')` — so opening a session's editor and pressing Save,
changing nothing, destroyed what you had written. `saveActivity` passes null for `colour` because
there is no colour picker; `saveGoal` omits a goal's `note` entirely. Each half looks unremarkable
on its own and together they are a delete.

**Two things make it hard to see.** The field is usually one nothing on screen DRAWS — a session's
note was written at Stop and rendered nowhere, so there was no surface on which the loss could
show. And it is often harmless for a long time: erasing a column that is always already null is a
no-op, so the bug sits dormant until something else gives the column a value. Here that something
was `chronicle_import`, which I had shipped two ticks earlier — a restored file became the one way
an activity could have a colour, and the next rename deleted it.

So: **null means "I am not talking about this", never "throw it away"**, and clearing is asked for
with `''`. Prefer that to fixing the caller, because it also repairs the bundle somebody already
has open rather than waiting for them to reload. And when adding a column, ask immediately which
save paths will now overwrite it and what on screen would ever reveal that they had.

**Read the comments before overturning a decision.** This codebase explains _why_ in the places it
matters, and several of those notes were written after the obvious-looking change had already been
tried and had failed.

## 9 · Code quality

Efficient without sacrificing maintainability; clean, type-safe, consistent with what is already
here; free of duplication, dead code and temporary hacks. Impressive because the engineering is
good, not because it is complicated. Prefer the simple solution when it gives the same result, and
do not add an abstraction, dependency or service without a concrete reason.

## 10 · Scope discipline

Solve the requested problem completely, including improvements directly relevant to it. An
unrelated issue gets fixed only if it is small, clearly safe and adjacent; otherwise name it
separately rather than expanding scope.

## 11 · How this repository remembers

Three places, each with a job, and keeping them separate is what stops any of them rotting:

- **`CLAUDE.md`** — the standard. Rules that outlive any one change.
- **`docs/YYYY-MM-DD-*.sql` and `*.md`** — why a specific change was made, marked ✅ APPLIED with
  its migration name once it is live. These are the project's memory of reasoning.
- **Commit messages** — long, and deliberately so. They explain the failure a change fixes, not
  just the change. Conventional Commits, and commitlint rejects a capitalised subject.

`.husky/pre-push` runs `npm run lint`, `npm run test` and `npm run build`, so the remote cannot
receive a broken tree, and CI runs each of them again.

The one thing that does **not** belong in any of them is a list that has to be maintained by hand
to stay true. `docs/rpc-inventory.md` used to be a table of 116 functions; it drifted in four weeks
and was wrong in both directions. It is now the queries that answer the questions, which cannot go
stale.

## 12 · A note on the owner's notes

Evan's testing notes are a **log, not a backlog** — most items are already fixed by the time they
are written down. Check against `git log -S` and the code before building anything from them. This
has caused wasted work more than once.

---

_Sections 1–10 are Evan's standard, written 2026-09-15. The project-specific detail under each is
what this repository has learned, and should grow as it learns more._
