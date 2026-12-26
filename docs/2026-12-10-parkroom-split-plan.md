# Splitting `src/park/ParkRoom.tsx`: a plan, written before any of it is done

Asked for in these words: _"read-only, propose a behaviour-preserving split plan for
src/park/ParkRoom.tsx (~6.3k lines). Plan only, no split yet."_

Nothing here has been built. Every line number below is for `b5aafad8` (main, 10 Dec 2026). The
first PR that moves anything makes every range after it wrong, which is fine for a plan and
fatal for a reference. After step 1 lands, look the file up again instead of reading line numbers
from here.

⚠️ **One piece has been built since, and it has already moved the ranges:** the key tables of
step 1 went to `src/park/keys.ts` on 23 Dec 2026. See the note under that bullet in step 1.

The one-sentence version is this. About 2,500 lines can leave safely, in ten PRs, smallest first.
The frame loop, the join effect, and the ~50 refs they share with the toolbar's fight buttons
should move as one unit or not move at all. Every seam drawn between those three crosses 15 to 30
values, and one fresh object in an effect's deps restarts the game clock or reconnects the relay
on every render.

---

## 1. The file, measured

| measure                            | 10 Dec 2026, `b5aafad8`                                                                                    | ask it again                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| lines                              | **6,331**                                                                                                  | `wc -l src/park/ParkRoom.tsx`                                          |
| md5                                | `a7633b95ad791a82f820e52c8dde1b28`                                                                         | `md5sum src/park/ParkRoom.tsx`                                         |
| hooks inside `ParkRoom` (982–6331) | 47 `useState`, 69 `useRef`, 16 `useMemo`, 5 `useCallback`, 5 `useSyncExternalStore`, **13 `useEffect`**    | `sed -n '982,6331p' … \| grep -cE '\buseRef(<\|\()'`                   |
| other components in the file       | 5, all at module scope: `BossFigure`, `Scenery` (one effect of its own), `HopShade`, `GuardArc`, `MiniMap` |                                                                        |
| controls                           | 17 `<button`, 5 `<select`                                                                                  | `grep -c '<button'`                                                    |
| lint, the file alone               | 0 problems                                                                                                 | `npx eslint src/park/ParkRoom.tsx`                                     |
| the frame loop                     | **one effect, 2588–4297: 1,710 lines**, reading **58** distinct refs and calling **23** distinct setters   | `sed -n '2588,4297p' … \| grep -o '\b[a-zA-Z]*\.current\b' \| sort -u` |
| importers of `ParkRoom`            | `GamesRoom.tsx` (lazy, its own chunk) and `src/dev/ParkPreview.tsx` (dev only)                             | `grep -rln ParkRoom src`                                               |

### 1.1 Module scope, 1–980

| lines   | what                                                                             | note                                                                  |
| ------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1–160   | imports from 37 modules                                                          | counted as distinct `from '…'` paths in 1–160                         |
| 162–175 | file header and `ParkPet`                                                        | the header states the rule this plan keeps: the loop owns positions   |
| 177–251 | `PARK_KEYS`, `keyName`, `HITS`, `KEYS`: the input tables                         | pure                                                                  |
| 253–274 | `BOSS_LINGER`, `echoLunge`                                                       | pure                                                                  |
| 276–395 | `BossFigure`                                                                     | component, props only                                                 |
| 397–445 | `aimWord`, `SPAR`, `SPAR_BEAT`, `SPAR_LOW_EVERY`, `FIELD_ASPECT`                 | pure; `FIELD_ASPECT` equals `ASPECT` in strike.ts (both `16 / 10`)    |
| 447–489 | `MOB_LINGER`, `BITE_CREEP`, `HURT_CREEP`, `SWARM_WIDE`, `toHeights`, `toWorld`   | pure; the crowd's unit conversion                                     |
| 491–572 | `SPRITE`, `EMPTY_DOORS`, `bake`, `STAMP_FRAMES_MOST`, `groundWide`, `bakeGround` | canvas helpers for `Scenery`; `EMPTY_DOORS` is ParkRoom's own         |
| 574–725 | `Scenery`                                                                        | component, with an effect that has **no dependency array on purpose** |
| 727–766 | `said`, `PARRY_OPENS`, `GUARD_SHOW`                                              | pure                                                                  |
| 768–867 | `HopShade`, `GuardArc`                                                           | components, props only                                                |
| 869–903 | `lungePush`, `PARK_ROOM`, `namesOf`                                              | pure; `lungePush` is used by `BossFigure` **and** the creature list   |
| 905–980 | `MiniMap`                                                                        | component; subscribes to the world store itself, on purpose           |

### 1.2 Inside `ParkRoom`, 982–6331, by concern

**State and refs.** They are not grouped by concern today. Each sits beside the note that explains
it, so a concern's state is spread across the file:

| concern                         | lines                                                                                                                                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| props                           | 982–1030                                                                                                                                                             |
| field size and fullscreen       | 1031–1039 (`field`, `stage`, `full`, `size`, `sizeRef`)                                                                                                              |
| lobby (account, host, visit)    | 1055–1149 (`mapPick` 1055, `visiting` 1067, `parks` 1070, `followed`/`sceneAt`/`sceneDone` 1072–1076, `parksBusy` … `doorWidth` 1077–1149), `loadGuests` 1150–1152   |
| maps you can walk               | 1239–1331 (`mine`, `layerMaps`, `stamped`, `walkable`, `walkingMap`, `walkingRoom`), 1389–1414 (`mapsRef`, `doors`, `doorsRef`, `doorArmed`, `dashedAloft`)          |
| your creature, derived          | 1415–1476, 1521, 1595–1621, 2100–2101, 1789–1790 (`myArt` … `mySpell`, `myWide`, `myKit`, `myTraits`, `myWords`, `myLoad`, `myCasts`, `myShape`)                     |
| the boss you would call         | 1477–1520 (`boss`, `bossShown`, `bossPick`, `bossDoneAt`, `fightFrom`, `fightDowns`, `result`, `echoKit`), 1626–1641 (`bossable`, `bossArt`, `bossKit`), 1791–1792   |
| the wave and the wild ones      | 1662–1767 (`mobs`, `mobKit`, `wildKits`, `wilds`, `wavesWon`, `mobsLeft`, `mobsLeftRef`, `waveDone`, `dropWave`, `swarmCv`, `waveSeed`, `swingNo`, `castNo`)         |
| wanderers                       | 1769–1775, 2184–2192 (`strollPets`, `wides`, `nudges`)                                                                                                               |
| the socket                      | 1794–1802 (`state`, `park`), 1235–1237 (`walking`, `roster`)                                                                                                         |
| doors and scene arbitration     | 1803–1898 (`throughDoor`, `throughDoorRef`, `askedDone`)                                                                                                             |
| you, the dummy, sparring, casts | 1905–2155 (`you`, `downFor`, `knocked`, `spar`, `dummy`, `tell`, `debug`, `myCast`, `winding`, `myCastRest`, `wound`, edges for dodge/safe/sneak, `patches` …)       |
| input                           | 2036–2092 (`castWanted`, `mouseCast`, `dropMouseCast`, `castLetGo`, `wantCast`, `castHeld`), 2106–2115, 2133–2134, 2156–2167 (`held`, `hitting`, `point`, `swingAt`) |
| what is drawn each frame        | 2193–2208 (`shownYou`, `cam`, `camAt`, `clockAt`, `clockRef`, `still`, `stillRef`)                                                                                   |

**The thirteen effects, in declaration order.** React runs them in this order on every commit, and
section 2.2 explains which parts of that order matter:

| #   | line | deps                                                                  | does                                                                      |
| --- | ---- | --------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | 1156 | `[]`                                                                  | `myPublished()` and `myPark()`: restores the host's room and audience     |
| 2   | 1215 | `authed, visitPark`                                                   | follows a `park=<host>` link, once                                        |
| 3   | 1345 | `walking, hostRoom, hostMap, walkingRoom, roster`                     | host sends the scene (reads `park.current`)                               |
| 4   | 1366 | `roster, walkingRoom, hostRoom, visiting`                             | guest follows the scene: fetch, then move (reads `state.current.scene`)   |
| 5   | 1890 | `roster, walking, hostRoom, walkingRoom, hostMap`                     | host answers a guest's door ask (reads `state.current.asked`)             |
| 6   | 1900 | `doorSaid`                                                            | clears a door's sentence after 5s                                         |
| 7   | 2210 | `[]`                                                                  | measures `.park-field` once and on window resize                          |
| 8   | 2226 | `[]`                                                                  | follows `fullscreenchange`                                                |
| 9   | 2237 | `walking, myArt, myName, room, myTraits, mapPick, dropWave`           | **the join**: world, spawn, wild ones, stamped boss, socket, and teardown |
| 10  | 2450 | `strollPets`                                                          | one nudge per wanderer                                                    |
| 11  | 2454 | `walking, onControlChange`                                            | tells the games room the arrow keys are ours                              |
| 12  | 2460 | `walking`                                                             | the keyboard, and the focus-guarded blur                                  |
| 13  | 2588 | `walking, myMoves, myWide, bossKit, myKit, myCasts, myTraits, aimNow` | **the frame loop**                                                        |

**The frame loop, 2588–4297, inside one `tick`.** It is ordered, and its comments say so at each
step:

| lines     | stage                                                                                                                      |
| --------- | -------------------------------------------------------------------------------------------------------------------------- |
| 2594–2711 | your cast: per-kind waits, the bolt's wind-up, and the sub-frame release latch, applied **last**                           |
| 2713–2768 | jump and air (**before** the guard), then the guard (**before** the swing)                                                 |
| 2770–2826 | swing, walk, walls, doors, the creep edge                                                                                  |
| 2827–2891 | dodge and air dash (**after** the walk), parry, `driven`, swing edges                                                      |
| 2893–2900 | `area0` / `mv0`: what your swing reaches this frame, read by everything below                                              |
| 2902–3156 | **the wave**: flock, cut, zap, flinch, bite, lean-in, fall, "last one fell"                                                |
| 3158–3246 | **the wild ones**                                                                                                          |
| 3247–3308 | wanderer nudges, the dummy, your cast on the boss and the dummy                                                            |
| 3310–3362 | the sparring partner                                                                                                       |
| 3364–3725 | **your boss**: yields to theirs, watch, think, cast/charge/leap, turn, strike, walk, climb, hits both ways, result, linger |
| 3727–3761 | peers' swings, on your boss and on you                                                                                     |
| 3763–3907 | **their boss**, echoed: eased, recorded, and dangerous                                                                     |
| 3909–3951 | peers' casts on your boss, nudge decay, `setDummyShown`                                                                    |
| 3953–4096 | read-only tail: patches published, the tell, the debug boxes                                                               |
| 4098–4129 | knocked down, `setShownYou`, the cast bars (throttled on the percentage drawn), clock, camera                              |
| 4131–4240 | the crowd canvas: wave then wild ones, culled, bite rings, fades                                                           |
| 4242–4290 | peers eased, and the 15Hz send of you and your boss                                                                        |

**Render-time derivations, 4299–4472:** `petSize`, `strolling` (reads `nudges.current`, keyed on
`clockAt`), `foeMoves` (**the render writes this ref and the loop reads it**), `others`,
`theirBoss`, `myReach` (calls `aimNow`, reads `hitting.current`), `myWins`, `whereIAm`, `bossSays`,
`theirMove`, `crowd`. Then `if (!pets.length) return null` at 4472, after every hook.

**The JSX, 4474–6329:**

| lines     | what                                                                                                                                                                                                                                                                         |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4476–4559 | Walk / Leave, creature picker, loadout, map picker                                                                                                                                                                                                                           |
| 4561–4853 | **the visit and host panel**: Friends' parks, Share, Open/Close, the door select, invites, guests                                                                                                                                                                            |
| 4854–5136 | fight controls: wave, "Waves need a map", boss, dummy, spar, hitboxes, join the fight, boss picker, count, fullscreen                                                                                                                                                        |
| 5139–5247 | traits line, `bossSays`, the result line, wave cleared, the phone sentence                                                                                                                                                                                                   |
| 5248–6044 | the stage: live lines 5265–5299, field and pointer handlers 5335–5383, swarm canvas and ground, belt 5411–5473, reach, Scenery, doors, built-in marks, guard and shadows, **creatures 5592–5790**, patches, tell, dummy, debug, boss figures 5916–6011, empty field, MiniMap |
| 6046–6137 | the phone pad                                                                                                                                                                                                                                                                |
| 6139–6215 | wins list, the boss's cast warning, trouble lines                                                                                                                                                                                                                            |
| 6217–6328 | the key reference and the four "about" lines                                                                                                                                                                                                                                 |

### 1.3 Comments that have drifted away from what they describe

⚠️ **A split that goes by line range will move the wrong comment with the wrong code.** This
file's comments are its record of why each thing is the way it is, and several of them no longer
sit beside the code they explain. Each one below has to travel with the thing it names. None of
them should be deleted on the way, because that is a decision for the owner, not a side effect of
moving code:

- 177–182 describes `HITS` (231), not `PARK_KEYS`, and sits on top of `PARK_KEYS`'s stack of notes.
- 447–461 describes `toHeights`/`toWorld` (484–489) and sits above `MOB_LINGER`.
- 727–745 is an **orphan**. The single shared cast wait it describes no longer exists; each kind
  has its own wait in `CAST[k].wait` now.
- 768–776 and 777–784 are two doc blocks on `HopShade` that say the same thing.
- 1223–1234 is a near-copy of 1333–1343 and sits above `walking`, which it does not describe.
- 1522–1528 describes `myKit` (1595) and sits above `aimNow`.
- 1950–1956 describes the debug overlay and sits above `tell`. 1966 describes `debugRef` (2151).
- 2168–2183 describes the `boss` ref (1477) and sits above `nudges`.
- 4400–4406 describes `bossSays` (4417) and sits above `myWins`.
- 5237–5241 describes the "You are at" line (5294) and sits above the phone sentence.
- 5791–5802 describes the dummy, the boxes and the tell (5852–5915) and sits above `myPatches`.

---

## 2. What depends on what

### 2.1 Who owns what, and who reaches into it

| concern                               | owns                                                                                                            | reads                                                                                     | writes into somebody else's                                                                                                                                   |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lobby                                 | `visiting` … `doorWidth`, `followed`                                                                            | `authed`                                                                                  | **`setMapPick`**, which re-runs the join                                                                                                                      |
| maps you can walk                     | `mapPick`, `walkable`, `walkingMap`, `walkingRoom`, `mapsRef`, `doorsRef`                                       | lobby's `hosting`, `hostRoom`, `visiting`; the maps store                                 | none                                                                                                                                                          |
| scene and doors (#3–5, `throughDoor`) | `sceneAt`, `sceneDone`, `askedDone`                                                                             | `walking`, `roster`, lobby state, `state.current.scene/asked`, `park.current`, `doorsRef` | `park.current.setScene/askDoor`, `setMapPick`, `setWalking(false)`, lobby setters, `openPark`                                                                 |
| your creature, derived                | the memos                                                                                                       | props, the wins and loadout stores                                                        | none. **Its identities are the join's and the loop's deps**                                                                                                   |
| the join (#9)                         | `state`, `park`, `roster`, the world (module state in world.ts)                                                 | `mapsRef`, `myArt`, `myName`, `myTraits`, `room`                                          | `you`, `cam`, `boss`, `bossDoneAt`, `wilds`, `wildKits`, `doorArmed`, `setCamAt`, `setResult`, `setBossShown`, `dropWave`                                     |
| input (#12 and handlers)              | `held`, `hitting`, `rolling`, `bracing`, `hopping`, `creeping`, `castWanted`, `castLetGo`, `mouseCast`, `point` | `castHeld`, **which the loop writes every frame**: the release latch is a handshake       | none                                                                                                                                                          |
| the loop (#13)                        | everything else: 58 refs and 23 setters                                                                         | all of the above, plus `foeMoves` (written in render), `throughDoorRef`                   | calls `throughDoorRef.current`, which writes lobby state and `mapPick`                                                                                        |
| toolbar fight buttons                 | nothing                                                                                                         | `state.current.boss`, `echoKit`, `you`                                                    | `boss`, `bossDoneAt`, `mobs`, `mobKit`, `waveSeed`, `mobsLeftRef`, `dummy`, `spar`, `sparHit`, `you`, `cam`, `state.current.trouble`, `park.current.callBoss` |

Measured: the JSX's handlers touch **25** refs, and 16 of them belong to the loop or the
session.

### 2.2 Effect order, and which of it is load-bearing

- **The join (#9) is one effect, and it has to stay one.** Its own note (2248–2253) explains
  why: the world and the socket are the same decision, and if they were split across two effects
  they could disagree for a frame. One frame is enough to tell the relay where you are standing in
  a park nobody else has.
- **#3, #4 and #5 run before the join, and they rely on that.** On the commit where `walking`
  turns true, #3 runs first, finds `park.current` still null and returns. The join then sets
  `park.current` and calls `bump()`, and the roster change re-runs #3 on the next render, which
  sends the scene. That is one message. If #3 ran **after** the join, it would send once in the
  same commit and again on the roster bump: two scene messages, with `sceneAt` advanced twice.
  Guests de-duplicate it, so nobody would see a difference, but the wire would, and a
  behaviour-preserving split should not change what goes over the wire.
- **The loop (#13) after the join (#9) does not matter, judging by the code.** `tick` first runs
  on the next frame, after both effects, and nothing in the effect body reads what the join
  writes. Keep the order anyway, because it costs nothing.
- **#6, #7, #8, #10, #11 and #12 are independent.** Each one only adds a listener or a timer, and
  none of them reads, in the same commit, anything another effect writes.
- ⚠️ **A child's effects run before its parent's.** If any of the thirteen moved into a child
  component during a "presentational" split, its order would flip relative to all the others.
  `Scenery`'s effect is already in a child and has to be, because it is the per-frame draw.

### 2.3 Closures that capture refs the loop mutates

- **`aimNow` (1546)** reads `point`, `sizeRef`, `held`, `you` and `cam`, all of them refs, which is
  why it can be `useCallback([])`. The loop calls it several times a frame and so does `myReach`
  during render. The note at 1036–1038 explains that reading `size` state instead would put `size`
  in the loop's deps and restart the clock on every resize.
- **`restOf` (2010) and `wantCast` (2082)** are rebuilt on every render. The loop calls `restOf`
  and the keyboard effect calls `wantCast`, and each effect keeps whichever version existed when it
  was installed. That is harmless **only because both read nothing but refs**, and it is also why
  lint does not ask for them (2.4). `dropMouseCast` (2055) reads a ref and calls `wantCast`, so lint
  would not count it as stable. That does not matter while only the field's pointer handlers call
  it (5348, 5368, 5375). Keep all of this true through any move.
- **`throughDoor`** reaches the loop through `throughDoorRef` (1873), for the same reason as
  `mapsRef`: the loop is installed once per join.
- **`foeMoves` is written during render (4351–4352) and read in the loop.** It survives
  StrictMode's double render because the write is idempotent.
- **The toolbar's fight buttons** are closures rebuilt on every render that write directly into the
  loop's refs (see 2.1). They are part of the engine in all but location.
- **`strolling` (4328)** reads `nudges.current` inside a `useMemo` keyed on `clockAt`, so it is
  only fresh because `clockAt` changes every frame.

### 2.4 Four facts every step depends on, measured 10 Dec 2026

- **`ParkRoom` re-renders every frame.** `setCamAt` gets a new object from `stepCam` on every
  tick, and `setClockAt` gets a new number. Children re-render with it. ⚠️ **So no extracted
  component may be wrapped in `React.memo`.** The wave button's label reads
  `mobs.current.length`, the trouble line reads `state.current.trouble`, and the peers come from
  `state.current.here`. All of these are fresh only because the parent renders every frame.
  Adding a memo would be a behaviour change, and the symptom would be a button that stops
  counting.
- **`exhaustive-deps` (eslint-plugin-react-hooks 5.2.0) counts a value as stable only when it can
  see where the value came from.** Two functions in the plugin decide this
  (`cjs/eslint-plugin-react-hooks.development.js`). `isStableKnownHookValue` (line 991) accepts a
  name declared in the same component or hook from `useRef(…)`, the setter half of `useState` or
  `useReducer`, or a `const` primitive literal, and nothing else. `isFunctionWithoutCapturedValues`
  (line 1153) accepts a function declared in the component's own scope, but only while everything
  it captures from render passes the first test. It does not look inside a function it calls. That
  second rule is the whole reason `restOf` (in the loop) and `wantCast` (in the keyboard effect) are
  not reported today: each captures only refs this component made with `useRef`. Being called from
  a closure nested inside an effect has nothing to do with it. I checked the parameter case through
  `npx eslint --stdin` against this repository's config. A function that takes
  `r: { current: number }` and writes `r.current` inside `useEffect(…, [w])` got _"missing
  dependency: 'r'"_, and `npm run lint` is `--max-warnings 0`.
  **The consequence runs in both directions.** A hook that **receives** a ref as a parameter has to
  list it. A component that gets a ref **back** from a custom hook, as in
  `const { held } = useParkInput()`, has to list it as well, because the plugin cannot see the
  `useRef` inside the hook. Listing a ref is harmless, because its identity never changes. But a **fresh object** or a
  per-render function listed beside it restarts the effect on every render. And a component
  function that captures a returned ref stops counting as stable itself, so an effect that calls it
  will be asked to list it. Move such a function with the refs, or memoise it.
- **`react-refresh/only-export-components` is an error, not a warning.** The same stdin probe
  showed it: a `.tsx` that exports a component and a function fails lint. `PARK_ROOM` passes only
  because the Vite preset allows constant exports. So a hook goes in a `.ts` file of its own, and
  a component file exports nothing but its components.
- **Temporal dead zone.** Effects #3 and #4 use `park` and `state`, which are declared at
  1794–1802, and `aimNow` uses `point`, `held`, `you` and `cam`, declared at 1905–2199. Today that
  works because a closure runs after the whole render. ⚠️ **If one of those becomes an argument to
  a hook called at its current position, it is a `ReferenceError` on the first render.** The refs
  have to be moved to the top first.

---

## 3. The proposed split, in order

The brief asked for this order: pure helpers first, then hooks, then presentational components.
**I've departed from it in one place, and the reason is what's in the file.** The five components
in step 2 are already components, with their props already settled. Moving them is a file move
with no new seam, so it carries less risk than any hook. Components that would have to be **cut
out of** the JSX still come after the hooks.

Each step is a PR on its own (5b–5d share one), leaves the tree buildable, and is proven the same
four ways. A new test is written first and made to fail once (CLAUDE.md §2). The tests that
already exist must stay green. The #dev-park routine in Appendix A is run. The bundle check in
Appendix B is run.

### Step 0: two guard tests, before anything moves

**Why first:** every hook step can quietly restart the loop or reconnect the relay, and nothing in
the repository would notice. The loop is not covered by any test today. Only
`ParkRoom.door.test.tsx` stubs `requestAnimationFrame`, to do nothing (131).
`ParkRoom.share.test.tsx` neither stubs it nor mocks `./room`, and it never presses Walk, so the
loop never starts there.

- **New file:** `src/park/ParkRoom.engine.test.tsx`, using the same harness as
  `ParkRoom.door.test.tsx`: `vi.mock('../finance/client')`, plus `vi.mock('./room')` with a
  `joinPark` stand-in that counts calls and hands back `bump`, and a `requestAnimationFrame` stub
  that counts calls and returns 0.
- **Every test walks a drawn map.** Save one with `saveMap` and pick it in "Which park" before
  pressing Walk, the way `door.test`'s `reload()` does, and render ParkRoom without `extras`.
- **"The frame loop is installed once per walk, however often the room renders."** Click Walk,
  then cause re-renders that are **not** legitimate dep changes: `bump()` five times, and toggle
  "▦ Show hitboxes" twice (`debug` reaches the loop through `debugRef`). Expect exactly one rAF
  install. **Make it fail** in a scratch copy in two ways, and see each go red. First, add
  `walkingMap` to the loop's deps. Second, add an inline `{}` to them, which is fresh on every
  render whatever map is walked.
  ⚠️ **The first perturbation only bites on a drawn map.** On the shared park `mapPick` is `''`, so
  `walkingMap` is `null` on every render (1322). Adding it changes nothing, and the test stays green
  with the fault in place: the fixture would be holding still the very thing under test (CLAUDE.md
  §2). On a drawn map it is fresh on every render in this harness. `extras` defaults to a new `[]`,
  which rebuilds `layerMaps` and then `walkable`, so `find` hands back a new object (the note at
  1323–1330).
- **"The relay is joined once per walk"**, under the same re-renders. Make it fail the same two
  ways in the join's deps.
  ⚠️ **Here a fresh dep does not go red, it hangs.** The join calls `bump()` on every run (2394 on
  the null path, 2420 on the socket path), so a dep that is new on every render re-runs the join,
  which re-renders, which re-runs the join. React only warns about a passive-effect loop, and
  `act()` keeps draining a queue that grows as fast as it empties, so vitest's own timeout never
  gets the thread back. **Have the `joinPark` stand-in throw once it has been called more than
  five times**, so a join that runs on every render fails as an error rather than a run that never
  ends. The loop's perturbations do not need this: its body sets no state, so they fail as a count.
- **"Leaving puts the world back."** Walk a map drawn in this browser, press Leave, then check that
  `worldIsDrawn()` is false. Make it fail by deleting `setWorld(null)` from whichever teardown the
  test actually takes: 2416 when `joinPark` answers null (a counting spy that calls through to the
  real one refuses a drawn map with no room), or 2441 when the stand-in hands back a socket.
  ⚠️ Import `world` after `vi.resetModules()`, the same way the component is imported, or the test
  reads a different instance of the module than the one the room set.
- ⚠️ **What these prove and what they don't.** They count installs and joins. The tick never runs
  in them, so behaviour inside a frame is what the #dev-park routine is for.
- ⚠️ Pick re-render triggers that are not deps. `bossPick` looks harmless and is not: it changes
  `bossKit`, which **is** a loop dep (see section 4).

### Step 1: pure helpers and constants (no React)

**Moves:**

- **First, before anything else moves: 445 `FIELD_ASPECT` gets one home that is not
  ParkRoom.tsx.** `SWARM_WIDE` reads it at module scope and goes to crowd.ts below. Step 2 takes
  `Scenery` (678), `HopShade` (807) and `GuardArc` (854), which all read it too. Either it becomes
  strike.ts's `ASPECT`, which is the same `16 / 10` (the owner's call, section 5). Or, if the owner
  says no, it moves to crowd.ts as an export, and ParkRoom, `Scenery.tsx` and `GroundMarks.tsx`
  import it from there. ⚠️ **Never `import { FIELD_ASPECT } from './ParkRoom'`.** ParkRoom loads
  crowd.ts, so crowd.ts would evaluate `SWARM_WIDE` while ParkRoom's `const` is still
  uninitialised. The page would fail to load with a temporal-dead-zone `ReferenceError`. Do this
  as its own commit. More copies exist outside this file: `CastShow.tsx:58` and `TryField.tsx:46`
  (each named `FIELD_ASPECT`), a private `ASPECT` in `walk.ts:105`, and `(16 / 10)` written inline
  in `ground.ts:65`, `ground.ts:76` and `world.ts:206`. Name them separately rather than widening
  the PR.
- 211–251 `PARK_KEYS`, `keyName`, `HITS`, `KEYS`, and 404–405 `aimWord` go to **`src/park/keys.ts`**,
  together with their notes (177–227 and 397–403; see 1.3 on which note belongs to which).
  ✅ **Done on 23 Dec 2026, ahead of the rest of this step, except `aimWord`.** The four tables and
  their notes are in `src/park/keys.ts`. They were moved by the fixes for the live playtest on
  build `177d306` (22 Dec 2026) rather than by a step-1 PR, because those fixes needed the tables
  where a test could call them. Two things this plan did not foresee live there too: `parkKey`,
  which says what a key event means and falls back to `e.code` when `e.key` means nothing, and
  the bookkeeping that lets a press shorter than a frame still be seen (`letGoAt` and what it is
  called by). `aimWord` is still in `ParkRoom.tsx`, on purpose: that change named four things to
  move and `aimWord` was not one of them, and it reads the swing flags rather than a key. It
  still wants a home when the rest of this step is done. ⚠️ So 177–251 above is now a short
  pointer comment and an import, and every range after it has moved, as the top of this file
  says it would.
- 262–274 `echoLunge` and 869–896 `lungePush` go to **`src/park/lunge.ts`**. `lungePush` serves
  `BossFigure` and the creature list, so it cannot live inside a component file (2.4).
- 407–442 `SPAR`, `SPAR_BEAT` and `SPAR_LOW_EVERY` go to **`src/park/spar.ts`**.
- 462–489 `MOB_LINGER`, `BITE_CREEP`, `HURT_CREEP`, `SWARM_WIDE`, `toHeights` and `toWorld` go to
  **`src/park/crowd.ts`**. ⚠️ They should **not** go in `src/park/swarm.ts`. The Creatures room's
  `TryField` imports that module too (and `src/dev/SwarmPreview.tsx`), and its own note says it is
  the crowd's model and holds no ParkRoom policy. There is also a **different** `src/gpu/swarm.ts`,
  imported by eight GPU files. Mind which `./swarm` an import resolves to before believing a grep
  of importers: the first count taken for this plan mixed the two up.
- 253–260 `BOSS_LINGER` and 751–758 `PARRY_OPENS` go to **`boss.ts`**. ParkRoom is its only
  importer, so no chunk moves.
- 747–749 `said` goes to **`src/park/said.ts`**. ⚠️ It should not go in `records.ts`, which
  `library/cloud.ts` imports. Putting it there would load park code with every signed-in
  session's library sync.
- 902–903 `namesOf` goes to `mapsCloud.ts`, beside `onAccount`, which answers the other half of
  the same question.

**Pure functions lifted out of the component body.** They close over nothing except their
arguments:

- The body of `walkable` (1260–1320) becomes `walkableMaps({ stamped, visiting, layerMaps,
hosting, hostRoom })` in **`src/park/walkable.ts`**. The `useMemo` stays, with the same five
  deps, so its identity behaves exactly as it does now.
- The arrival spot (2284–2302) becomes `arrivalOf(drawn, places)`. The random spread stays in the
  effect, because `Math.random` is the one impure part.
- The relay room name (2384) becomes `relayRoomFor(drawnRoom, room)`.
- The three sums for **your** cast's wound (2970–2971, 3219–3220, 3278–3280) become
  `castWound(myMoves, charge)`. ⚠️ **Four sums look alike and only three are the same.** The
  boss's cast on you (3630–3631) divides by `Math.max(1, length)` and has no charge term, and a
  peer's cast (3925) falls back to 6. Those are different rules, and they stay where they are.
  2967–2969 records what happened last time two of these copies drifted apart.

**Seam:** imports only, and in one direction. ParkRoom imports everything back by name. ⚠️ **No
new module imports from ParkRoom.tsx**, in this step or any later one. ParkRoom imports every one
of them, so an import back into it is a cycle, and a module-scope read across that cycle is a
`ReferenceError` on load.

**Tests to write first, each made to fail once:**

- `keys.test.ts`: **"no key does two things."** Lowercase every key in `PARK_KEYS`, `HITS`, `KEYS`
  and `1 2 3`, group them by that, and expect exactly one action per key. `HITS` holds both `f`
  and `F`, and `KEYS` holds both `a` and `A`, on purpose and for the same action, so a test that
  asks for every lowercased key to be distinct is red on today's code. The handler is an if-chain
  and the first match wins, so a key with two actions would shadow a control silently. Red: set
  `sneak: 'f'`, which gives `f` both the creep and the quick swing. Also
  `keyName('shift') === 'Shift'` and `keyName(' ') === 'Space'`.
- `crowd.test.ts`: **"a screen is ASPECT heights across and one height down."**
  `toHeights({ x: VIEW.w, y: VIEW.h })` should give `{ x: ASPECT, y: 1 }`, and the round trip
  should be exact. That expectation comes from the shape of the world, not from the code's own
  sum. Red: drop the aspect from `SWARM_WIDE`.
- `lunge.test.ts`: **"a diagonal lunge leans along its aim."** The angle of `lungePush` should
  equal the aim's angle, and its length should equal `petBox(art, size).w * lunge` for a unit aim.
  This is the 3.9° bug described at 877–881. Red: scale the y component by the canvas aspect.
- `walkable.test.ts`: **"a map of mine has a room only while I host it"** (1281–1287), and
  **"a stamped map wins a name over a layer map"** (1257–1258). Red: drop `hosting === m.name`.
- `relayRoomFor`: **"a hosted map's relay room is spelled the way the relay reads a park"**
  (2370–2383, the `pmap-` bug that went around the picture door). ⚠️ This test would be a second
  copy of the rule. The relay's `isPark` lives in `server/ws-server.js`, which opens a socket when
  imported, so no test can ask it directly. Say so in the test. Moving `isPark` into `server/lib/`
  the way `settings.mjs` was moved would let one test ask both ends, but that belongs in a
  different PR.
- `castWound`: build it from the world's shape, not from the formula. Holding the bolt to full
  bites harder than a tap, and a creature drawn with heavier moves throws a heavier cast.
- `said.test.ts`: pin today's output, `59 → '59 seconds'` and `125 → '2m 5s'`.

**#dev-park:** routine A, B and C. **Bundle:** the ParkRoom chunk within about 0.5 kB, and the
same chunk count.

### Step 2: the five components that already exist, moved to their own files

**Moves:**

- 276–395 `BossFigure` goes to **`src/park/BossFigure.tsx`**.
- 491–725 `Scenery`, together with `SPRITE`, `bake`, `STAMP_FRAMES_MOST`, `groundWide` and
  `bakeGround`, unexported, goes to **`src/park/Scenery.tsx`**. `EMPTY_DOORS` (501–502) belongs to
  ParkRoom and stays there.
- 760–867 `GUARD_SHOW`, `HopShade` and `GuardArc` go to **`src/park/GroundMarks.tsx`**. Both are
  drawn on the ground, and both comments say so.
- `Scenery` and the two ground marks take `FIELD_ASPECT` from wherever step 1 put it, never from
  ParkRoom.tsx.
- 905–980 `MiniMap` goes to **`src/park/MiniMap.tsx`**.

**Seam:** their props, unchanged. **Stays:** the call sites at 5508–5521, 5581–5591, 5916–6011 and
6034–6042.

- ⚠️ `Scenery`'s effect has **no dependency array on purpose** (620): it **is** the per-frame draw.
  It must not gain deps or a memo.
- ⚠️ `MiniMap` keeps its own `useSyncExternalStore(subscribeWorld, …)`. The note at 931–933
  explains that the map must never disagree with the field.
- ⚠️ **Fix what this makes untrue.** `MapMaker.tsx:181` says _"the same argument as SPRITE in
  ParkRoom"_, and that has to name `Scenery.tsx` now. Grep for `ParkRoom` in comments across
  `src/` before merging, CSS included. Today it appears in `cast.test.ts`, `room.test.ts`,
  `strike.test.ts`, `strike.ts`, `room.ts`, `ParkPreview.tsx`, `ParkRoom.door.test.tsx:19`, and
  three places in `src/index.css`. 10236 explains the missing wave button, and it moves with the
  fight controls in step 7. 11152 is the wave's canvas, and it moves with `drawCrowd` in step 3a.
  16883 is wrong already: the `making` it points at is in `PaintRoom.tsx` (5171), not ParkRoom.

**Tests to write first:** `GroundMarks.test.tsx` (happy-dom).

- **"a shadow shrinks as the creature rises."** Render `HopShade` at three heights and read the
  inline width: it should fall as height rises, and the component should render null at 0. Red:
  drop `shrink`.
- **"a spent guard is drawn only when there is none left"** (831–836). Red: test
  `me.guard < 1` instead of `GUARD.least`.

**#dev-park:** routine D (boss), E (drawn map). Then measure one specific thing: a boss standing
on the rocks and a boss mid-leap both stay inside `.park-field`'s rectangle. That check catches
the 383px-leap-on-a-476px-field bug in `BossFigure`'s `/ scale` (359–365), using a rectangle that
shares no arithmetic with the code. **Bundle:** no new chunk, because these are imported only by
ParkRoom.

### Step 3a: the read-only tail of the loop, as pure functions

**Moves:**

- 3959–4021 become `castPatches(…)`, which returns `{ mine, incoming, bossCasting }`.
- 4028–4054 become `tellNow(…)`.
- 4061–4095 become `boxesNow(…)`.

All three go in **`src/park/tells.ts`**. The crowd draw (4141–4240) becomes `drawCrowd(g, w, h,
{ mobs, kit, wilds, wildKits, cam, clock })` in `crowd.ts`.

**Seam:** plain values in, values out. The setters stay in `tick`, at the same points and in the
same order. ⚠️ Pass the `.current` **values** read at that moment, not the ref objects. A function
that held a ref and read it later would be reading a different frame.

⚠️ `src/index.css:11152` says the wave is drawn on one canvas, "see ParkRoom". Once `drawCrowd`
moves, it should name `crowd.ts`.

**Tests to write first:**

- **"a friend's cast is drawn as yours, and the sparring fissure as incoming."** 3995–4001 records
  that this was once the wrong way round. Red: put `sparLow` into `mine`.
- **"one tell at a time, and the boss's tell wins."**
- **"the hitbox overlay lists every minion."** 4069–4076 says that an overlay that leaves
  something out is worse than none. Red: drop the mob loop.
- `drawCrowd` needs a real canvas (`blitBaked`), so no unit test. It is checked in the pane, as
  §2 says anything needing a DOM should be.

**#dev-park:** routine B (the sparring fissure has no `is-mine`) and C (with the wave out,
hitboxes on shows one `.park-box.is-foot` per minion plus yours, and the bite rings show in a
screenshot).

### Step 3b: the wave and the wild ones, as pure steps

**Moves:**

- 2913–3156 become `stepWave({ mobs, kit, you, dt, area, mv, swingNo, cast, castNo, myMoves,
myWide, myShape, wereAlive })`, which returns `{ mobs, you, alive, cleared }`, in `crowd.ts`.
- 3170–3246 become `stepWildFrame(…)` in `wild.ts` (ParkRoom is its only importer).

**Seam:** `tick` assigns `mobs.current` and `you.current`, compares `alive` with `mobsLeftRef`, and
calls `setMobsLeft`, `setWaveDone` and `setWavesWon`, all at the point where it does today.

⚠️ **The two units travel exactly as they are.** The wave thinks in screen-heights (`toHeights`).
The wild ones think in pet-heights: `pressedTo(…) / PARK_TALL` for distances and
`TUNE.speed / outBy(1)` for speed. 3189–3197 records that one of three conversions was once wrong
and stayed hidden because the other two were right. Move the tune construction with the step,
unchanged, and do not "harmonise" the units in the same PR.

**Tests to write first,** each one built from the world's shape:

- **"a wave counts as cleared on the frame the last one falls."** 3142–3146 records that the result
  line never appeared and the run never advanced. Red: compute `wereAlive` from the crowd after
  damage.
- **"one bite lands per frame, however many minions are biting"** (3042–3044).
- **"a minion that has pressed up to you is inside your quickest swing."** Step with you standing
  still, then ask `inSwipe` against a real `strikeSwipe` at mid-live. That measures through the
  swing rather than through `pressedTo`; the first wave stood 75% outside every swing. Red:
  multiply `reach` by 1.6.
- Wild ones: **"hitting one wakes its friends"** (3211–3213).
- ⚠️ **Do not let a fixture sit on spawn values.** At least one minion should have `hp`, `cut`,
  `zapped`, `bit`, `fed`, `gone` and `hurt` all set to something other than what it spawns with,
  or a step that drops a field will still pass (§2, fixtures).

**#dev-park:** routine C, all of it.

### Step 4a: `useParkLobby`, the hook with the most coverage

**Moves:**

- the lobby state 1067–1149 (but **not** `mapPick`, which the join keys on)
- `loadGuests` 1150–1152
- the mount effect (#1), `visitPark` 1186–1212, the link effect (#2), and the door-sentence timer
  (#6)

All of it goes to **`src/park/useParkLobby.ts`**.

**Seam:** `useParkLobby({ authed, setMapPick })` returns the state, the setters, `loadGuests` and
`visitPark`. It is called where 1067 is today, before `walkable`, which needs `hosting`, `hostRoom`
and `visiting`. Moving #6 earlier does not matter (see 2.2).

**Stays:** `sceneAt`, `sceneDone`, `askedDone`, effects #3, #4 and #5, and `throughDoor`. These
straddle the lobby and the socket, because they read `park`, `state`, `roster` and `walking`. They
move with the engine in step 6, or they stay where they are.

- ⚠️ The hook returns a **fresh object every render**. Destructure it, and never put the object, or
  anything rebuilt from it, in an effect's deps.

**Existing coverage:** this is the best-tested part of the file. `ParkRoom.door.test.tsx`
(7 tests) and `ParkRoom.share.test.tsx` (9 tests) render ParkRoom and drive this exact state
through the panel. Both mock `'../finance/client'` by module, and door.test mocks `'./room'` as
well. `vi.mock` applies to every importer, so a new file that imports those modules still gets the
mocks.

**Test to write first:** **"a link is fetched first and moved to second"** (1059–1062). Set
`location.hash` to a `park=<host>` link so that effect #2 calls `visitPark`. Answer
`get_park_room` with a room, and hold `get_park_room_map` open. Press Walk while it is held, then
release it with a map. Expect the `joinPark` stand-in's last room to be `park:<room_id>`, and
`worldIsDrawn()` to be true (import `world` after `vi.resetModules()`, as in step 0). Red: call
`setMapPick` before the fetch. Then `mapPick` already names a map nobody holds yet, so the join
runs once on the shared park. It never runs again, because `mapPick` does not change when the
fetch lands.

- ⚠️ **Not through the map picker.** Checking that the picker still says the park while the fetch
  is held cannot go red. With the bug, `mapPick` names an option that does not exist yet, and
  React's `updateOptions` then selects the first enabled option, which is "🌳 the park". The select
  reads `''` with the bug and without it. With no map saved in this browser, the picker is not
  rendered at all (`maps.length > 0 && !walking`).

**#dev-park:** it can only show the failure states. The panel's RPCs need a session and
`previewMember` has none, so expect "Couldn't load", and no Share button offered on a failed read.
Hosting, inviting and the door can only be exercised on evancook.dev with a second account. Say so
in the PR.

### Step 4b: `useParkInput`, and the cast latch as a pure function

**Moves:** the refs that handlers write (`held`, `hitting`, `rolling`, `bracing`, `hopping`,
`creeping`, `castWanted`, `castLetGo`, `mouseCast`, `point`, and `castHeld` as the handshake),
`wantCast`, `dropMouseCast`, the keyboard effect (#12, 2460–2586), and the field's pointer handlers
(5338–5382). These go to **`src/park/useParkInput.ts`**, which returns the refs, `wantCast`,
`dropMouseCast` and `fieldHandlers`. The latch's two halves are `wantCast`'s deferred release
(2087–2089) and its application, which comes last in the cast block (2692–2695). Those become pure
functions in **`src/park/latch.ts`**.

**Stays:** `hopped` and `rolled`, which only the loop writes.

**Order:** the hook is called before `aimNow`, which reads `held` and `point`, so #12 moves to the
top. 2.2 explains why that does not matter.

⚠️ **The hook creates its refs itself, so its own keyboard effect does not have to list them.
ParkRoom does have to**, once they come back from `useParkInput()`, because lint can no longer
see that they are refs (2.4). The loop's deps (#13) gain the nine it reads: `held`, `hitting`,
`rolling`, `bracing`, `hopping`, `creeping`, `castWanted`, `castLetGo` and `castHeld`. `aimNow`'s
`useCallback([])` gains `point` and `held`. That is safe, because their identities never change:
the clock does not restart, and `aimNow` stays one function. Any function left in ParkRoom that
captures a returned ref stops counting as stable. So it moves into the hook, as `wantCast` and
`dropMouseCast` do, or it is memoised with the refs listed, as `aimNow` is. Do not expect the
loop's dep list to stay as it is in this PR.

**Tests to write first:**

- `latch.test.ts`: **"a press and a release inside one frame still throw once."** Red: clear
  `castWanted` before `pick` is read. That is the first version's bug, recorded at 2683–2690.
- **"Space does not scroll the page"** (2481–2483). Fire a keydown from inside the page, not on
  `window` (see CLAUDE.md on `window.dispatchEvent`), and expect `defaultPrevented`.

**#dev-park:** routine A, all keys and all three mouse buttons. ⚠️ A `computer` click is about 1ms
long (CLAUDE.md), which is exactly the sub-frame press the latch exists for, so a left click on the
field has to throw. A synthetic pointer must use `pointerId: 1`.

### Step 4c: `useMyCreature` and `useBossKit`

**Moves:**

- `mine`, `myArt`, `myPetName`, `tooBig`, `foughtWith`, `myBudget`, `myMoves`, `myStages`,
  `mySpell`, `myWide`, `myKit`, `myTraits`, `myWords`, `myLoad`, `myCasts` and `myShape` go to
  `src/park/useMyCreature.ts`.
- `bossable`, `bossArt`, `bossKit` and `bossShape` go to `useBossKit`.

**Seam:** values. Every `useMemo` keeps exactly the deps it has now.

⚠️ **This step's mistakes are the loudest in effect and the least visible on screen.** `myMoves`,
`myWide`, `myKit`, `myCasts` and `myTraits` are the loop's deps, and `myArt` and `myTraits` are
the join's. A memo whose deps change shape restarts the clock or reconnects the relay. The step 0
tests exist for this step.

⚠️ `myPetName` (1426), `myShape` (1789) and `bossShape` (1791) are refs, and the loop reads all
three. Once they come back from the hooks, the loop's deps (#13) gain them, for the reason in 4b.
They are stable, so the clock does not restart.

**#dev-park:** the traits line, the loadout selects swapping, and the "too many strokes" line on
the shared park but not on a drawn map.

### Step 5: presentational components, cut out of the JSX

- **5a: `ParkVisit.tsx`** (4561–4853) takes the lobby hook's return plus `mapPick` and `stamped`.
  ⚠️ **`scripts/pressed-markup.test.mjs:1172` looks up the Close-this-park button by file**, as
  `inFile('src/park/ParkRoom.tsx')`, and expects exactly one. It goes red the moment the button
  moves. Change the path and the test's name in the same PR.
- **5b: `ParkKeys.tsx`** (6217–6328): the reference and the about lines, with `strolling.length` as
  a prop.
- **5c: `ParkPad.tsx`** (6046–6137) takes the input refs as props. **`CastBelt.tsx`** (5411–5473)
  takes `myCasts`, `castLeft`, `casting`, `wound` and `wantCast`.
- **5d: `WinsList.tsx`** (6148–6168) subscribes to the wins store itself. `myWins` (4412) is read
  nowhere else.

**Rules for all of these:**

- ⚠️ No `React.memo` (2.4).
- ⚠️ No effects inside them: a child's effects run before the parent's (2.2).
- ⚠️ `.park-field` stays rendered on every render. Effect #7 measures it once on mount with `[]`
  deps, and if the field were rendered conditionally the size would stay 0 until a window resize.
  The creatures would sit at the 14px floor and `Scenery` would draw nothing.
- Run `pressed-markup`, `pressed-state`, `glyphs` and `motion-sweep`. They walk all of `src`, so the
  moved buttons are still scanned. Only pressed-markup's per-file pin needs changing.

**Tests to write first:**

- `ParkKeys`: **"every key the handler tests is named in the reference."** This is the rule
  `PARK_KEYS` exists for (186–190). Red: delete the creep row.
- `CastBelt`: **"only the bolt says that holding it does something"** (5424–5430). Red: give every
  chip the bolt's label.

**#dev-park:** routine F at 375px.

### Step 6, optional: the engine, as one hook

`useParkEngine` takes everything that is left:

- the boss, wave, dummy, spar, you, cast, camera and clock refs
- `state` and `park`
- `dropWave` and `aimNow`
- effects #3, #4, #5, #9, #10 and #13, in that order
- `throughDoor`
- **the actions the toolbar calls**: call or dismiss the boss (4952–5001), call or send away the
  wave (4866–4914), the dummy (5024–5042), sparring (5061–5066), and joining the fight (5087–5100)

It returns the state to draw and those actions. All refs are declared at the top of the hook (2.4,
temporal dead zone).

**Seam:** inputs are `walking`, `room`, `myName`, `mapPick`, `mapsRef`, `doorsRef`, what the lobby
provides, what the creature provides, the boss kit, the input refs, `strollPets` and `still`.
Outputs are the drawn state and the actions. ⚠️ Every input used inside an effect has to be listed
(2.4). Refs and memoised values are safe to list. A fresh object is the one thing that must not
get in, and the step 0 tests catch it.

**Proof:** the step 0 tests, all of Appendix A, and the co-op run against the stub relay.

**Why it is optional:** it moves about 2,300 lines in one PR, and what it gains is a file boundary,
not a seam. The hook would still be the same closure. Do it only if the owner wants ParkRoom
itself small.

### Step 7, optional: `FightBar` and `ParkField`, after step 6

The fight controls (4854–5136) and the field's contents (5384–6042) can then take the engine's
return. They have the same rules as step 5. `src/index.css:10236` points at ParkRoom for why
there is no wave button, and it should name `FightBar.tsx` then.

### Step 8, optional: the boss's step as a pure function

`stepMyBoss` would come from 3384–3725 and `stepTheirBoss` from 3804–3907. **boss.ts has no test
file today**, so tests come first:

- "a leap lands on you only inside `LEAP.spot`", measured with `toScreen`
- "one cast is one hit"
- "yours yields the moment theirs arrives" (3776–3803)

`recordWin` and `recordFought` write to localStorage. Have the function return them as events and
let `tick` do the writing.

---

## 4. Risks, and what not to split

- ⚠️ **Do not give the tick a second clock.** Do not split it into two loops or two effects.
  2905–2907 and 3161–3163 say why: a crowd stepped on its own timer would be hit by a swing that had
  already ended on this one.
- ⚠️ **Do not separate the world from the socket.** That is one effect, by design (2.2).
- ⚠️ **Do not move the refs into a store or context.** The file header says the loop owns positions
  and React owns the roster. A subscription would turn a per-frame ref write into a per-frame
  render for every subscriber.
- ⚠️ **Do not merge the hit tests that look the same.** Your boss, their boss and a peer look
  alike and differ in who decides. Yours is `wounded` locally. Theirs is "felt here and counted
  there" (3895–3906). A peer `shove`s you and cannot hurt you. Merging them would move authority
  silently.
- ⚠️ **Do not "simplify" the throttles.** `woundShown`, `barsShown` and the dodge, safe and sneak
  edges are each keyed on what is drawn. 4111–4115 records a bar frozen at 2.28% by a throttle
  keyed on the wrong thing.
- ⚠️ **Hook order is effect order, and a child component reverses it.** See 2.2.
- ⚠️ **Do not reorder anything inside `tick` while moving it.** Jump comes before guard, guard
  before swing, walk before dodge, the latch is applied last, flinch comes before bite, the
  previous frame's alive count is used, and the boss yields before it steps. Each of these has a
  note, and most of the notes record a bug.
- ⚠️ **In the pane, the dev server can hold a stale import stamp.** Moving an export out of
  ParkRoom.tsx while `npm run dev` is running can leave the page failing with _"does not provide an
  export named"_ while typecheck and build are both green (CLAUDE.md). Restart the server before
  diagnosing anything.
- ⚠️ **Read the page, not module state.** `world.ts` is module state, and after a hot update the
  plain import path is a different instance (CLAUDE.md, HMR traps). Never put `?fresh=` on the
  module that owns the state. Read from the DOM, or import the `?t=` URL the browser actually
  loaded.

**Found while mapping, and not fixed by any split.** I found these by reading the code. None has
been reproduced in the pane.

- **The 3rd, 8th, 15th, 24th and 35th win with a creature probably reconnect you mid-walk.**
  `recordFought` notifies the wins store. `foughtWith` then crosses a `SLOT_AT` threshold, `myBudget`
  changes, and `myTraits` and `myMoves` become new objects. `myTraits` is in the join's deps (2446),
  so the room leaves the relay, puts the world back, drops the wave, brings the wild ones back and
  respawns you. In the shared park the respawn point is random. The loop restarts too, and the
  wanderers' clock goes back to 0. Fixing it is a behaviour change, so it needs its own PR. A test
  that fails today would be step 0's "joined once" test with three `recordFought` calls added.
- **Changing the boss picker while walking restarts the loop.** `bossKit` is a loop dep, and the
  picker is on screen when no boss is out. The comment at 4295–4296 explains why `myCasts` can't
  restart a fight, but it does not cover `bossKit`. That costs a clock reset, not a fight. Small.
- **Several comments sit away from the code they explain** (1.3).

---

## 5. How many PRs, and where to start

**Ten PRs are recommended.** About 2,500 lines leave, by the ranges above, and ParkRoom ends near
3,800 lines, about 1,100 of them the loop:

1. Step 0: guard tests (**start here**: about 80 lines of tests, which every later step runs
   against)
2. Step 1: pure helpers
3. Step 2: the five existing components
4. Step 3a: the read-only tail of the loop
5. Step 3b: the wave and the wild ones
6. Step 4a: the lobby hook
7. Step 4b: the input hook and the latch
8. Step 4c: the creature hook
9. Step 5a: `ParkVisit`, alone, because of the pressed-markup pin
10. Steps 5b–5d: the other presentational components, together

**Three more are optional:** steps 6, 7 and 8. They would take ParkRoom to about 1,300 lines,
nearly all JSX, at the price of the one PR in the whole plan that is genuinely large.

**Decisions left to the owner:** the module names (all of them suggestions), whether `FIELD_ASPECT`
becomes `ASPECT` or moves to crowd.ts (step 1 needs the answer before anything moves), whether
steps 6–8 are worth it, the third-win reconnect as a fix of its own,
and what happens to the orphaned comment at 727–745.

✅ **Answered 11 Dec 2026** (docs/OPEN-DECISIONS.md §33): the names above stand as written;
`FIELD_ASPECT` moves to crowd.ts as an export; steps 6–8 are skipped for now; the third-win reconnect
and the boss picker restarting the loop clock each get a repro test before any fix. The orphaned
comment is still open.

---

## Appendix A: the #dev-park routine every step reuses

`#dev-park` joins `park-dev`, never `park`. Load it with a **full reload**, because `DEV_PREVIEW`
is read at module scope. First ask whether rAF is firing: count frames for 500ms. On 5 Nov it did
not fire while the pane was hidden. If it is not, patch
`window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 16)`
**after** the load, then press Walk. The loop looks up the global each time it schedules a frame,
so a walk started after the patch uses the patched version. Check for `.park-one.is-me` or the
Leave button, because `.park-field` is always rendered.

- **A. Moving:** WASD, Space jumps and the page does not scroll, Shift rolls, V and right-click
  guard, C creeps, F and G swing, middle-click swings heavy, E, Q and 1–3 cast, left-click throws
  slot 1, and holding the bolt fills its chip.
- **B. Dummy:** the hit count rises and the reach wedge turns `is-on`. With "Let it hit back" on,
  the high swing tells, and the low fissure is drawn **without** `is-mine`.
- **C. A map drawn in this browser:** call wave 1, fell them all, and "Wave 1 cleared" appears on
  the frame the last one falls. Bodies lie for about a second and fade. Flinches show. Hitboxes show
  one foot per minion. Stamp wild ones: hit one, and its friends wake with an orange ring. Walk out
  and back in, and the corner is back.
- **D. Boss:** call it. Check the name tag and bar, the leap's shadow, and that it stays inside the
  field on the rocks and mid-leap. Check the cast telegraph and the warning line, a parry opening
  it up, the result line, and that it puts itself away after `BOSS_LINGER`.
- **E. Drawn map:** stamps animate, the painted ground scrolls with the camera, a door names where
  it goes, and walking onto it swaps the map.
- **F. 375px (`mobile` preset):** the pad and belt are present. Run `mobileAudit()` while walking,
  after making it fail once with a 16×16 control injected into the page (CLAUDE.md: a checker that
  hasn't been made to fail this session proves nothing with a zero).
- **Co-op, for steps 6–8:** `PARK_STUB_RELAY=yes node scripts/park-stub-relay.mjs`, with
  `VITE_WS_URL=ws://localhost:8080` and two tabs on `#dev-park`. Peers should glide, a friend's
  swing should shove you, your boss should take their hits, their boss's swings and casts should
  hurt you, and their cast should be drawn on your channel.

## Appendix B: the bundle check

ParkRoom has no `import.meta.env.DEV` branch, so the risk here is not dev code leaking into the
bundle. The risk is **where a moved module lands**. A module that some other lazy route also
imports is pulled into a shared chunk, which is the code-splitting trap CLAUDE.md describes for
`previewMember`. `:4173` cannot walk the park at all, since there is no `#dev-park` and no account,
so these are the checks:

```sh
npm run build
ls -l dist/assets/ParkRoom-*.js; gzip -c dist/assets/ParkRoom-*.js | wc -c   # bytes, and what a phone downloads
ls dist/assets/*.js | wc -l                                                  # chunk count: must not change
grep -l "Walk into the park" dist/assets/*.js                                # exactly one file, and not index-*.js
grep -l "<a string literal only the new module holds>" dist/assets/*.js      # the same one file
```

Take the "before" figures on a fresh build of the parent commit. Chunk **names** change with every
build and prove nothing; compare sizes and counts. Each new module may hold only literals,
arithmetic and functions at module scope, and nothing may import from `src/dev/`. At `:4173`
signed out, the park page should still show a disabled Walk button and the "Members only" line.
