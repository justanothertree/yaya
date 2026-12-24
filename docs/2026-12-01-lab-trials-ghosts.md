# Bike trials on a call: each friend's best run rides with you as a ghost (step 4)

Evan, 29 Nov 2026: _"Bike trials ghost: Josh's ghost never shows for me on the same call. Reproduce
it with a failing test, then fix it."_ His direction behind the whole plan: on a call the Lab should
just be seamless live multiplayer, and the new pieces are covered with `renderHook` tests on the
hooks.

This file is the record of step 4: the reproduction, the decisions, what was measured and how, what
was checked in a browser and what only by tests, and what only Evan can exercise. Nothing here
touches Supabase, the relay, an edge function or the server: a ghost travels on the call's party
channel like every other party message, and `git diff origin/main --stat -- supabase server` is
empty.

## 1. The bug, as a test

`dc82d01b` is the reproduction, committed alone before any of the fix:
`src/lab/social/useCallGhosts.hook.test.ts`. Two members on one friends call, each a page of its own
(`vi.resetModules`, then each page's own `voiceSession` mocked), so each tab loads the party, the
Lab's gate and the hook for itself; only the transport is faked, a message crossing as JSON to every
other page in the room. Josh rides the Quarry with the scripted rider, records and packs the run as
TrialsDemo does, and offers it. Evan's page must then hold Josh's ghost at 1126 frames, and at every
frame of Evan's clock the ghost's body must be within 15 cm, and each wheel within 20 cm, of a
SEPARATE replay of the same ride through `trials.ts`, never of the samples it was packed from.

Red on `61bcdecf` (1 Dec 2026, 7:30 AM EST), and again on `082e2112`, main as this branch was
finished (3 Dec 2026, 7:20 AM EST, in a worktree of main with the test and its rider fixture copied
in):

```
 FAIL  src/lab/social/useCallGhosts.hook.test.ts [ src/lab/social/useCallGhosts.hook.test.ts ]
Error: Failed to resolve import "../../gpu/trialsGhost" from
"src/lab/social/useCallGhosts.hook.test.ts". Does the file exist?
 Test Files  1 failed (1)
      Tests  no tests
```

That is what the bug is: nothing on main recorded a ride, packed one, sent a ghost or received one.
TrialsDemo imported nothing from `voiceSession`, the party or `lab/social`; no party kind carried a
ghost; and the only ghost in the Lab was Time trial's own best lap in localStorage. Josh's ghost
never showed because nothing ever sent it.

## 2. What it does now, and why each choice

- **Poses, not inputs** (`src/gpu/trialsGhost.ts`). An input log is about a fifth of the size, but
  it replays through the RECEIVER's `trials.ts`: a tab hours old on another build would ride
  somebody's inputs through different physics, and replaying costs 67–91 µs a tick (§3), a
  millisecond a frame for eleven ghosts here and several on a phone. Poses are what happened, and
  looking one up is a binary search. An input log still belongs to checked times (a race room the
  host replays, #43 in the play-together list), not to a ghost.
- **Sampled on the run's clock.** The clock stops while the bike lies crashed and a retry puts it
  back at the last flag with the clock kept, so on the clock a crash takes no time: the ghost holds
  where the bike was at the last frame the clock moved, then jumps (a CUT, never slid along) to the
  flag. A sample every 3 frames, the pose before each retry, each retry, and the finish.
- **On your clock.** A friend's ghost starts when you start, waits while you are paused or crashed,
  and starts again with you on Start again. It is a race against their run, not a broadcast of it.
- **Each friend's best this call, not every run.** Your finish goes out only when it beats your
  best this call (`offerMine`); a receiver keeps each friend's fastest (`receiveRun`). A new call
  starts empty, and so does leaving the toy (the book lives in the hook).
- **Live under the call table's conditions** (`useCallGhosts`): the Lab's gate open (in a call, a
  room kind known and not the Lounge, everyone else your friend), you sharing, and the toy running
  (no WebGPU, no ride). While not live nothing is sent, nothing arriving is read and no ghost is
  shown; on becoming live it asks the call once, and each holder answers at most once every 2 s
  with one trailing answer, so a crowd arriving is not a storm.
- **The call's roster decides who may ride.** A run or an ask is read only from somebody the call
  lists; a friend who leaves the call takes their ghost at their `bye`, and their colour is free for
  the next friend. A friend who only leaves the toy stays: theirs is still their best this call.
- **Bounds.** A run over 2:30 on the clock is not sent and the finish line says so; nothing over
  24,000 characters is sent or read; the decoder believes only what it could have written (a length
  from a second to an hour, every pose across the Quarry's field and from its top down to ten metres
  under the course's deepest edge — not the baked field's own bottom, because the gap has no floor —
  every wheel within 2 m of its fork, a cut only where a cut may be). Your own run is held to those
  same bounds as it is recorded, so a finished run is never one the call refuses (§9). At most 11
  ghosts, tinted from six colours, drawn under your own bike at about half strength.
- **Words.** The legend after the controls reads "Ghosts: ● Josh 0:18.77 …", fastest first, each dot
  the shader's tint ringed in the legend's own text colour (§9); a screen reader is told each
  friend's run once, and again only when that friend beats it, and the sentence is taken back when
  a friend it names is no longer drawn (`ghostNews`); the hint says "On this call, each friend's best run rides with you as a ghost, starting when you
  start."
- **A shared toy now.** `ways.ts` marks trials `['ghosts']`, so tours, 🎲 Surprise us, the bus's
  dice and Follow may go there: 41 toys shared and 92 not (arcade 7 of 30, with Bike trials), read
  from `ways.ts` and `catalog.ts` on 3 Dec 2026. A face reads "a race against each other's ghosts",
  worth no star, and a stop "Race each other's ghosts: your best run rides on everyone's screen."
  `GHOST_CALLS` in `__fixtures__/sharedInCode.ts` is `['useCallGhosts(']`, so `ways.test.ts` holds
  the registry to the code in both directions.
- **An older build on the same call** has no listener for the `ghost` kind (each of main's party
  listeners branches on its own kinds), so it neither draws a ghost nor sends one, and is otherwise
  unaffected.

## 3. Measured (3 Dec 2026, 7:00–8:20 AM EST)

Measured claims with a date, from scratch scripts outside the repository over ten logged rides of
the Quarry: the scripted rider's clean run (`log-cont`), a hand-shaped one (`log-human`) and eight
rough rides with crashes and retries (`log-chaos-1…8`, two of which are `roughRide(2)` and
`roughRide(6)` in `src/gpu/__fixtures__/riders.ts`, compared input for input). The sources were a
snapshot of this branch whose `trials.ts` and `trialsGhost.ts` md5s matched the tree.

**Cross-engine drift**, node 22.23.4 (V8) against bun 1.4.4 (JavaScriptCore), Linux, each log
replayed tick by tick through `trials.ts`:

| ride        | ticks | first tick x, y or angle differs | worst distance apart | finish frame, both |
| ----------- | ----: | -------------------------------: | -------------------: | -----------------: |
| log-cont    |  1126 |                               12 |              1.01e-9 |               1126 |
| log-human   |  1124 |                              101 |             2.16e-10 |               1124 |
| log-chaos-1 |  4852 |                              101 |             2.69e-10 |               4208 |
| log-chaos-2 |  1576 |                              109 |             2.04e-10 |               1438 |
| log-chaos-3 |  5350 |                              101 |              6.17e-9 |               4476 |
| log-chaos-4 |  2626 |                               98 |             5.29e-11 |               2350 |
| log-chaos-5 |  3119 |                              110 |             2.68e-10 |               2843 |
| log-chaos-6 |  5805 |                               96 |              1.06e-9 |               4885 |
| log-chaos-7 |  5020 |                               95 |          **3.11e-7** |               4284 |
| log-chaos-8 |  4357 |                              110 |              2.34e-8 |               3759 |

The two engines disagree bit for bit within two seconds of every ride and never by more than a
third of a micrometre; the clock agreed at every tick of all ten and every finish landed on the same
frame. The physics is damped rather than chaotic. For a ghost it does not matter (poses are sent,
and the codec is integers); it is the first real number for #43's checked-times room, which would
replay inputs. SpiderMonkey (Firefox) was not measured.

**Fidelity**: the built recorder and codec over every ride, at every frame of the clock, against a
separate replay (`fidelity.ts`):

| ride        | frames | retries | worst body | worst wheel | each retry's x | characters |
| ----------- | -----: | ------: | ---------: | ----------: | -------------: | ---------: |
| log-cont    |   1126 |       0 |     2.3 cm |      7.2 cm |              — |      2,814 |
| log-human   |   1124 |       0 |     2.5 cm |      7.0 cm |              — |      2,808 |
| log-chaos-1 |   4208 |      14 |     5.8 cm |     22.6 cm |         0 (14) |     10,354 |
| log-chaos-2 |   1438 |       3 |     2.4 cm |      8.5 cm |          0 (3) |      3,578 |
| log-chaos-3 |   4476 |      19 |     4.5 cm |     14.8 cm |         0 (19) |     11,207 |
| log-chaos-4 |   2350 |       6 |     2.1 cm |     10.3 cm |          0 (6) |      5,782 |
| log-chaos-5 |   2843 |       6 |     4.4 cm |     17.5 cm |          0 (6) |      7,231 |
| log-chaos-6 |   4885 |      20 |     5.7 cm |     17.6 cm |         0 (20) |     12,053 |
| log-chaos-7 |   4284 |      16 |     4.8 cm |     13.5 cm |         0 (16) |     10,526 |
| log-chaos-8 |   3759 |      13 |     2.4 cm |     13.0 cm |         0 (13) |      9,322 |

Every finish read back on its own frame. The wheels' worst is in the frames just before a crash,
when a wheel is slammed along its fork between two samples: 22.6 cm in log-chaos-1 at frame 1900,
two frames before the crash, and only 9 frames in all ten rides are over 15 cm. The bike itself is
never more than 5.8 cm out. A wheel's travel along its fork reached 33 cm on the clean run and 74 cm
in a rough ride's crashes, which is why the decoder refuses past 2 m rather than at the fork's
length.

**Size**: 147.4–152.6 characters a second of riding (the header's "about 150"), 2,808–12,053 a run
here. The densest, 152.6 a second, would be 22,890 at 2:30, under the 24,000 cap with room; the
party already sends 48 k `art` chunks (`party/draw.ts`). A message is the run plus about 170
characters of envelope with a real member id.

**Cost**, per rider:

- **Sending** is one message per finish that beats your best this call, so it is bounded by riding:
  a run is about 150 characters for each second it took, and only runs of 2:30 or less go. The worst
  possible hour is somebody who rides nothing but full runs and beats their best every single time,
  about 540,000 characters (192 runs at the fastest measured, 18.7 s). A real hour is a handful of
  runs: five bests of 20–60 s are 15–45 k.
- **Arriving** costs one `ask` from you (92 characters on the dev call, about 120 with a real
  member id), and from each friend holding a run at most two answers in any 2 s, however many
  arrive (`answerAsk`/`answerDue`, tested at three asks in a second giving two answers).
- **For comparison**, every member already sends a `where` heartbeat every 5 s, 720 messages an
  hour; ghosts add a few messages an hour and are the larger in characters only while somebody is
  setting new bests.
- **Drawing** a ghost is one `ghostAt` a frame (a binary search over at most 3,000 samples) and a
  bike in the shader; reading one is one decode when it arrives.
- **Replaying** an input log instead, the option not taken: 67–70 µs a tick in V8 and 87–91 µs in
  JavaScriptCore (`cost.ts`, log-chaos-6, five replays after two warm-ups, run twice in each).

## 4. Tests, and what each asserts

`src/gpu/trialsGhost.test.ts` (the codec, pure):

- each of three rides, the scripted rider's and two rough ones: within 15 cm (body) and 20 cm
  (wheels) of a separate replay at every frame of the clock, finishing on its own frame, and back
  at the flag on every retry;
- the rough rides are rough: retries, and a clock that stops while the bike lies crashed;
- the wire is the format its header describes, written out again in the test from the header alone,
  and reads back exactly what was written from a fixture in which every field takes values other
  than its default; taking any one field back to its default changes what is sent;
- it fits every measured ride at about 150 characters a second;
- nothing over 2:30 is sent, and never more than the cap;
- it refuses anything it could not have written: a character outside the alphabet, a wire cut
  short, a gap of 0 without a cut, a length that is not the run's or is under a second, another
  `every`, a pose off the Quarry, a wheel off its fork;
- a cut after a gap is jumped to and never slid along (only another build's wire can carry one);
- a wire over the cap is refused when nothing else is wrong with it (3,999 samples read, 4,001 not);
- a first sample off frame 0 is refused when nothing else is wrong;
- the recorder never hands the wire a pose the far end would refuse;
- (§9) a ride that drops into the gap and waits 2 s, or 4 s, to press R is sent, its ghost where
  the bike was wherever the course reaches and under the course wherever the bike was;
- (§9) a pose a kilometre past any edge, or a wheel five metres off its fork, is held at the edge
  and the run still sent;
- (§9) a character from outside the alphabet anywhere, a clock running backwards that comes back
  to the right length, a run one frame over an hour, and flags of 12 or −1 are each refused by
  something wrong in exactly that one way, beside a sound wire that is read;
- (§9) a pose is drawn in its friend's colour at every frame, and its wheels turn once for each
  circumference they roll.

`src/lab/social/ghosts.test.ts` (the book, pure): the two message shapes this build sends and
nothing else; eleven friends at most while one already held may still get faster; only this toy's
runs on this course, whatever the caller checked; nothing the codec refuses, and a name cut to 40;
no answer without a run; `ghostNews` telling each friend's run once and again only when beaten, and
two arriving at once as one announcement naming both. After review (§9): a friend keeps their colour
while others come and go and a newcomer takes the lowest free; a finish that goes out answers
whoever was waiting; and `ghostNews` takes back a sentence naming a friend no longer drawn, says
nothing when they come back, and keeps a sentence that names only who stayed.

`src/lab/social/useCallGhosts.hook.test.ts` (the hook, `renderHook` under happy-dom, two pages on
one call): the reproduction; nothing sent or shown for a stranger, a Lounge call or sharing off;
only a run that beats your best this call goes out; an ask on arriving, and three asks in a second
answered twice (at once and once at the end), never by advancing the fake clock past the decision
in one step; a friend's ghost going with them at `bye` and their colour freed; a ghost already held
hidden while your gate is shut (sharing off, then a stranger joining) and back when it opens; the
call ending ending every best; another toy's or course's run ignored; a sender the call does not
list never drawn; no ask and no answer with the toy not running; unmounting leaving no party
listener, no call subscription and no answer owed; a slower run never replacing a faster one, and a
colour holding when another friend arrives; and (§9) an ask for another toy never answered with a
Bike trials run, at once or later.

Elsewhere: `trials.test.ts` (the CPU and the shader agree about a ghost's layout, never more than
eleven, and the legend's dot is the shader's tint), `wgslLayout.test.ts` (`wgslLayout` throws on a
member it cannot read rather than laying out the rest as if it were not there), `ways.test.ts`,
`tour.test.ts`, `bus.test.ts`, `busLive.test.ts` and `busWords.test.ts` (trials is a ghosts toy
everywhere the code reads one; a ghosts toy costs two sends; its face and stop words).

## 5. Each test made red once (3 Dec 2026, 7:24–7:31 AM EST)

62 mutations, each applied alone to a source file and run against the ghost suites (49 tests, 54
after the five below) or, for the registry and the words, against all of `src/lab/social` (692);
every file was restored and its md5 checked against the one taken before. Tests red, each:

- **`useCallGhosts.ts`**: the `ghost` kind ignored 7; the roster check dropped 1; live without the
  gate 2, without `enabled` 1, without sharing 1; no prune 1; the best kept across calls 1; sending
  with the gate shut 2; no ask 3; no trailing timer 2; the timer surviving unmount 1; ghosts shown
  while not live 0, then **1**; arrival order instead of fastest first 1.
- **`ghosts.ts`**: every finish sent 1; `>=` made `>` 1; every ask answered 3; no trailing answer
  2; the latest kept, not the fastest 1; colour by sorted id 2; no cap of eleven 1; course unchecked
  1; toy unchecked 0, then **1**; name not cut 1; `v` ignored 2; prune keeping everyone 1;
  `ghostNews` keyed by friend alone 1, telling everyone again 1.
- **`trialsGhost.ts`**: each field dropped from the wire, x 6, y 5, angle 6, lean 1, rear 5, front
  5, the cut flag 4, the odd gap 11; sliding across a cut 0, then **1**; sampling on ticks 3; the
  finish dropped 4; the pose before a retry dropped 1; the packer with no cap 1, no 2:30 1,
  off-course 1; the decoder with no cap 0, then **1**, off-course 1, a first sample off frame 0
  accepted 0, then **1**, a gap of 0 without a cut 1, the last frame unchecked 2, under a second 1,
  `every` unchecked 2, cuts ignored 4; wheels measured across the fork 4.
- **The GPU side**: a 32-byte stride 1; the count unclamped 1; the colour not wrapped 1; ghosts read
  at offset 152 3; a shader tint changed 1; `wgslLayout`'s old silent skip 3.
- **The registry and the words**: trials losing `ghosts` 15; trials marked `live` 8; `sendsFor` 1
  for a ghosts toy 1; the face's words 2; the stop's words 2.

The five that first stayed green were five tests that could not see them, and two of those were
fixtures neutralising the thing under test: the cap test fed `'A'` × 24,001, which the decoder
already refuses for its first sample, and the frame-0 test also broke the gap-0 rule. Each now has a
test that is wrong in exactly one way. Toy-unchecked could only be seen by asking the book directly,
because the hook filters the toy first; the slide across a cut, only from another build's wire,
because this recorder always writes a cut on the frame before it; and the shown-while-shut, only by
holding a ghost and then shutting the gate.

`src/lab/social` as a whole: 694 tests green on this branch against 672 on main (`082e2112`); four
renamed by the registry change they describe, 26 new, and `useBus.hook` (18), `useFollow.hook` (45)
and `useAboveLine` (5) the same tests, green.

## 6. Checked in a browser (3 Dec 2026, 8:18–8:45 AM EST)

Playwright driving Chromium against this worktree's own dev server, the dev call
(`src/dev/labCall.ts`, `#dev-call?name=…`) standing in for the real one. Each member had a browser
of their own, with the dev call's one BroadcastChannel relayed between the two by the harness, and
nothing else changed; the dev server ran with a dummy Supabase URL on a refused local port, so
nothing reached production. Scripts and images are scratch files, not in the repository.

⚠️ **WebGPU drew nothing at first, and said nothing about it.** Without
`--use-vulkan=swiftshader`, `requestAdapter` and `requestDevice` both succeed, LabStage reports
running, and every frame is blank: a page screenshot shows an empty canvas, a paused one never
completes, and `mapAsync` refuses on every device with "A valid external Instance reference no
longer exists". Measured on a bare page that clears a canvas to red: with
`--enable-unsafe-webgpu --enable-features=Vulkan --use-vulkan=swiftshader --use-angle=swiftshader --use-webgpu-adapter=swiftshader`
it reads back `255,0,0,255`, in the full Chromium and in Playwright's default headless shell alike
(Chromium 153.0.8010.12; this said "only the full Chromium" until the review re-measured the shell
with all five flags, and §9's runs are on the shell); without the Vulkan flag the shell reads
`0,0,0,0`. Everything below ran on the full Chromium, at 2–21 frames a second; it is SwiftShader,
the CPU drawing for a GPU.

- **Josh's run arrives.** Josh's tab packed the scripted rider's Quarry run with the app's own
  recorder and codec and sent it through the app's own `voiceSession` instance (found by the URL
  the browser loaded, not a second import): 1,126 frames, 2,814 characters. Evan's legend read
  "Ghosts: ● Josh 0:18.77" and his status region "Josh's best run this call, 0:18.77, rides with
  you as a ghost." Before it, no legend, and the hint carried the call sentence.
- **Arriving asks once.** Evan moving to Bike trials from another toy sent `where`, `bus`, `where`
  and one `ghost` ask (92 characters on the dev call), under React's StrictMode.
- **Drawn where it should be, on Evan's clock, tinted.** The canvas's own pixels were read back in
  the task that drew them, with the ghost and with Evan's sharing off (no ghost), at the same
  paused frame. Evan pressed N and let his clock run to frame 41 with no keys: 4,597 pixels
  changed, centred 4.9 px from where `trialsGhost.ts` and the camera put Josh's bike at frame 41
  (world x 4.93 m, Evan's own bike at 3.00 m), and 99.6% of them moved toward the first tint
  (mean RGB 136,153,167 without, 103,153,173 with). Then Evan rode with the keys (Space, ↑ held,
  P): his clock 41 → 86 and his bike to 5.48 m; the ghost moved 6.31 m to 11.24 m, 4,954 pixels
  changed, centred 2.9 px from the expected point, every one toward the tint. Paused, no frame
  was drawn in a second, and the ghost turned off and on again drew identically (0 pixels apart),
  both times. Images: `1440-a-with.png`, `1440-a-without.png`, `1440-b-with.png`,
  `1440-b-without.png`; it rides under Evan's bike at about half strength.
- **Evan's finish reaches Josh, through TrialsDemo.** A keys-only rider in Evan's tab (← → ↑ by
  reading his own bike, R after a crash) finished the Quarry in 0:18.55 (1,113 frames, no retries)
  in 31 s; Josh's legend read "Ghosts: ● Evan 0:18.55" and his status region said it once. This is
  the one path no test mounts: the recorder in the frame loop, `finish`, `packTrialsGhost` and
  `offer` in the finish effect. Evan's own line read "Finished in 0:18.55 — a new best!. Start
  again to beat it.": the full stop after the exclamation mark has been there since Bike trials
  was first written (`d65870ea`), and the finish line now puts its own stop only where a sentence
  needs one, which the next ride below shows.
- **A run over 2:30 is not sent, and the finish says so.** The same rider waited before the finish
  until the clock passed 2:30 and finished in 2:33.52 (9,211 frames): "Finished in 2:33.52 — a new
  best! Start again to beat it. Runs over 2:30 aren't sent to the call as ghosts." Josh's tab had
  no legend and nothing said, 10 s later.
- **Said once.** At each width the status region's text was recorded on every change: one sentence,
  through the run's arrival, the same run arriving again, and Evan's sharing turned off and on.
- **Viewports, with a 40-character name** (Bartholomew Montgomery-Fitzwilliam Smyth):
  - 375, touch emulated (`pointer: coarse` true, one touch point): the legend wraps inside the toy,
    327 px wide, "Ghosts:" over the dot, the name and "0:18.77"; nothing sideways.
  - 820, a mouse in the browser, so all 41 `(pointer: coarse)` blocks (5,313 bytes) were applied
    by hand as §6 of CLAUDE.md says: one line, 398 px of a 720 px toy; the pads show.
  - 1440: one line, 430 px.
  - `mobileAudit` was made to name a planted 16×16 button and a 600 px child in a 120 px box
    first, at each width: `tooSmall` 1, the button by size, and `spills` naming the chain down to
    the 120 px box (5, 2 and 1 entries). With them removed: sideways, tooSmall, offEdge, clipped,
    insideOut 0 at all three; spills 0 at 375 and 1440 and 1 at 820, the call dock by 10 px, as
    recorded on main on 30 Nov; wordless 4, the call dock's emoji buttons, as before.
  - Images: `vp-375-legend.png`, `vp-820-toy.png`, `vp-1440-toy.png`.
- **And one harness fault, not a product one.** The first keys-only ride left the Lab halfway: a
  synthetic `KeyboardEvent` is not `cancelable` unless asked, so TrialsDemo's `preventDefault` did
  nothing, and App's page arrows (which stand down for `defaultPrevented`) took ← to the previous
  page. A real key is cancelable; with `cancelable: true` the ride stayed put.
- **No console errors** in either tab but the dummy Supabase URL's refusals.

## 7. What only Evan can exercise on evancook.dev

- **Josh's real ride on a real call.** Every run here crossed the dev call (`src/dev/labCall.ts`):
  two tabs of one browser on one machine, the party channel standing in for Supabase Realtime. A run
  of 3–12 k characters through the real channel between two machines, a real roster's `bye`, and a
  real friend's real ride are only on the live site.
- **Safari and Firefox.** Chromium only here, and WebGPU through SwiftShader. Whether a ghost draws
  on Safari's and Firefox's WebGPU, and how the legend and the hint wrap there, is unseen. The
  physics was compared in V8 and JavaScriptCore; SpiderMonkey was not, which matters to a future
  replayed race and not to a ghost.
- **A real GPU and a phone.** The tint and alpha were read from SwiftShader's pixels; a phone's GPU
  drawing eleven ghosts was not measured.
- **A screen reader speaking.** The sentence is in a `role="status"` region and was read from the
  DOM, not heard.

## 8. Risks that stay

- **A ghost is a claim.** A patched client can send any pose inside the field, as it can send any
  pointer; a ghost is drawn, never recorded, ranked or shared, so nothing is believed from it.
- **Leaving the toy forgets the call's ghosts** until a friend finishes again or answers the ask
  your return sends: the book lives in the hook, by design, so a call's runs do not outlive the
  page showing them.
- **Up to 24 k characters in one party message** is half of an `art` chunk, but it is the first
  message of that size a friend's Lab sends unasked on finishing.

## 9. After review (3 Dec 2026, 10:00–11:00 AM EST)

Two reviews of `77256a28` found three defects, seven mutants no test could see and three minor
ones. Each defect below had a test (or, for the CSS, a pixel reading) that was red or wrong on
`77256a28` first, and each fix was undone once to watch it go red again.

- **A run that fell into the gap finished and could not be sent.** The gap has no floor and the
  clock runs while you fall, so the decoder's floor — ten metres under the course's deepest edge,
  −40 m — is reached by waiting. `roughRide(53)` drops into the gap; ridden on as it falls (left
  alone, the bike turns over and lands on its head against a wall, which stops the clock), it is
  12 m down after 1 s, 36 m after 2, 74 m after 3 and 126 m after 4. With R pressed after 4 s and
  the scripted rider taking it home, the run finished in 0:41.97 (2,518 frames, 6 retries) and
  `packTrialsGhost` gave null, which TrialsDemo's finish turns into "This run can't be sent to the
  call as a ghost."
  `sampleOf` now holds the recorder's x, y and each wheel's travel to the decoder's own bounds, and
  the decoder is exactly as strict as it was. Red on `77256a28`: `expected null not to be null` for
  the 4 s ride, and `[ 'a kilometre right', false ]` for a pose put past an edge for one recorded
  frame. After: the 4 s run is 6,326 characters, its lowest sample −40.00 m. Undoing each clamp
  alone turned red: y 2 tests, x 1, either wheel 1, the clamp's upper side 1, its lower side 2.
- **The legend's dots could not be seen on the light theme.** The tints are chosen for the dark
  course, not the page. Read back from screenshots of the legend with eleven ghosts, the bare dot
  against the legend's background was 1.01–2.63 to 1 on the light theme at 1440 and at 375 (the
  white tint, every fifth friend, 1.01: a name with no dot), and 7.25 or more on the dark and alt
  themes. Each dot is now a small disc of the tint with a 1.5 px border in `currentColor`, the
  legend's own text colour: the most visible pixel of every dot is 17.4–17.9 to 1 on light at 375
  and 1440, 16.6–17.0 at 820, 16.8 and up on dark and 15.9 and up on alt (the recheck's reading;
  Chromium 153 draws the 1.5 px border as 1 px at device scale 1 and 2). The border is inside the dot's box (a box-shadow was
  drawn past the toy's edge for a dot starting a line). Layout with eleven friends and two
  40-character names: 375 with touch, six lines in the 327 px toy; 820 with the 41
  `(pointer: coarse)` blocks (5,313 bytes) applied by hand, four lines; 1440, two lines; nothing
  past the toy, nothing overflowing, no sideways scroll. `mobileAudit` named a planted 16×16 button
  and a 600 px child in a 120 px box at each width first, then read 0 for sideways, tooSmall,
  offEdge, clipped, insideOut, unbounded and wordless at all three, spills 0 at 375 and one at 820
  and 1440: the call dock, by 97 px and 91 px with twelve on the call, a spill the review measured
  identically on main.
- **The status region kept saying a ghost rode with you after it no longer did.** On `77256a28`,
  with Josh's run told, each of a stranger joining, Evan turning sharing off, Josh leaving and Evan
  pressing Leave hid the legend and left "Josh's best run this call, 0:18.77, rides with you as a
  ghost." in the `role="status"` region, where a screen reader's cursor finds it. `ghostNews` now
  carries whom its sentence names and returns `''` when one of them is no longer drawn; it keeps
  everything it has told, so the same run drawn again (the gate opening) is not said twice. Red on
  the old behaviour: `expected null to be ''`, twice. In the browser, each of the four ways on its
  own fresh page: before, the sentence; after, an empty region, two changes in all (the sentence,
  then empty). And in one run through all four with Josh coming back with the same run: one
  announcement and one emptying, and nothing more.
- **Mutants no test could see**, each now red against a new test (the count is tests red of
  the 127 related to `trialsGhost.ts`, the 118 related to `ghosts.ts` or the 107 related to
  `useCallGhosts.ts`): the decoder reading round a character outside the alphabet 1; a negative gap
  accepted 1; no hour limit 1; flags past 11 accepted 1, below 0 accepted 1; every pose drawn in
  colour 0 1; a friend's colour taken from the list's length 1, and given fresh when their run is
  replaced 1; a finish that leaves an owed answer owed 1; an ask for another toy answered 1; and,
  cosmetic, ghost wheels that never turn 1. One more was looked at and is equivalent: the hook
  keeping `due` when it stops being live changes nothing, because the next ask computes the same
  `due` from the same `sentAt`, and the timer is disarmed either way.
- **Sentences put right:** the bounds in §2 (the field's bottom is not the floor), §6's "only the
  full Chromium", the "since 1 Dec" in `ways.ts`, `__fixtures__/sharedInCode.ts`, `busWords.ts`
  and `tour.test.ts` (3 Dec, when it was built), and the play-together audit's row #119, which
  still said it needed #43's input log and a pose in the `Trial` struct.
- **Not changed, and older than this step:** the crash hint says "the clock keeps going" while the
  clock stops when you go down (`d65870ea`), which a waiting ghost now makes visible; the call dock
  spills its box with twelve on the call; `mobile-audit.js`'s `id()` gives two planted elements one
  id at 375; "Preview You" in `dist`.
  - **11 Dec 2026, the crash hint is fixed** (#545). It now reads "Crashed! The clock stops while
    you are down. ↺ Back to the flag puts you on the bike at the last flag you passed, or at the
    start." and lives in `trialsHint.ts`, where `trials.test.ts` holds it against a crash ridden in
    the engine: the clock stops in the 60th the head touches, stands for five seconds of lying there
    while the bike slides on, and goes on from the same reading after ↺, nothing added. "Or at the
    start" is new too: before the first flag, ↺ puts the bike at the start, where no flag stands.
    The other three items here are untouched.
  - **11 Dec 2026, the call dock no longer spills its box** (#546). Only a phone's dock wrapped;
    from 641 px up it was one row of seven buttons and a volume, which fill its 26rem alone, so the
    call's name was 0 px wide at 1440 and 820 and anything more ran out: the 91 px and 97 px above,
    and 832 px with eleven of the twelve sharing, Leave off the screen. It wraps at every width
    now: 87 px tall at 1440 with two or twelve on the call, 164 px with eleven sharing, nothing
    past it at 1440, 820 or 375. The roster and the audio dock were placed for a one-row dock and
    already sat in a phone's (67 px with eleven sharing, 35 px over the call's name); both now sit
    above its real height. `CallDock.rows.test.ts` holds the cascade. The other two items, `id()`
    and "Preview You", are untouched.
  - **11 Dec 2026, three or more sharing is one "👁 Follow" on the dock** (Evan's call, §32 of
    OPEN-DECISIONS.md). Each sharer's 👁 now sits in a panel behind it, with their windows counted
    in words; two or fewer keep their own. Eleven sharing is 125 px at 1440, 123 at 820 and 122 at
    375, the height of one sharer in that call, where it was 164, 161 and 197. Three or five
    sharing is two rows at 1440 and 820 (87, 85 px); a phone's is three, as it is with one sharer,
    since the dock's seven controls fill its second row to 302 of 324 px. `CallDock.follow.test.tsx`
    holds the menu.

The gap-fall fix was checked through the recorder TrialsDemo records with, in vitest, and not by
riding into the gap in a browser.

## For Evan — defaults, 1 Dec 2026

Each is one line to change; each is a guess at what you would want, not a measurement.

1. **Ghosts run on your own clock**: a friend's ghost starts when you start and waits while you are
   paused or crashed. The alternative is their run replayed in real time from when it arrived.
2. **Each friend's best run this call, not every run.** A new call starts from nothing, and so does
   leaving Bike trials and coming back.
3. **Runs over 2:30 are not sent, and the finish says so** ("Runs over 2:30 aren't sent to the call
   as ghosts."). `GHOST_MAX_FRAMES` in `trialsGhost.ts`; a 2:30 run is about 23 k characters.
4. **Up to 11 ghosts**, in six colours, fastest first in the legend. `MAX_CALL_GHOSTS` in
   `ghosts.ts`.
5. **Trials now counts as a shared toy**, so tours, 🎲 Surprise us, the bus's dice and Follow can go
   there: 41 shared and 92 not. One line in `ways.ts` to take it out of the tours again.
