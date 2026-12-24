# Lab matches by turns: a move goes on the tap that makes it (steps 3A and 3B)

Evan's plan, step 3: _"Single-move games: when a turn has exactly one legal move, or the move is
unambiguous, send it on tap with no separate Send button; keep Send only where a confirm really
matters."_

This file is the record of step 3A: what changed, what it was measured against, what was checked
in a browser and what only by tests, and what it left for step 3B, which §8 records. 3A was merged
into main as `082e2112` (PR #499) on 3 Dec 2026. Nothing here touches the server, the SQL,
`lab-move`, the realtime messages or what leaves the machine.

## 1. The decision

Every live call table already sent a move on the tap that completed it (`lab.act({t:'move'})` in
all 22 live toys; `CallTable.tsx` has no Send). Only a match by turns asked twice: 28 of its 40
toys proposed the move with `lm.play` and then waited for `<MatchSend>`. The other 12 (curling,
darts, Lamps and every card game) already sent on the act with `lm.commit`.

So a match move now goes the way the call's does, on the act that completes it, and a confirm stays
only where it protects something real. Each toy says which, in one required row of `games.ts`.

## 2. What was measured first (29 Nov 2026, 22:05–22:25 EST, on `aaf502cb`)

These are the design's figures. They are measured claims with a date: the scripts lived in a
scratch folder and are not in the repository, so re-measure before leaning on a number.

**How often a turn has exactly one legal move.** Seeded random play: the one-tap boards against
the toy's own `fair` computer; chess, draughts and backgammon random against random.

| Toy                                        | Turns with exactly one move           |
| ------------------------------------------ | ------------------------------------- |
| Reversi 8×8                                | 14.9% of 1,109                        |
| Draughts                                   | 18.8% of 4,475 (mostly forced takes)  |
| Mancala                                    | 8.5% of 468                           |
| Dots                                       | 1.7% of 539                           |
| Chess                                      | 0.53% of 16,717                       |
| Go                                         | 0.3% of 349                           |
| Gomoku, Hex, Four in a row, Cube, Ultimate | 0%                                    |
| Backgammon (28,356 rolls)                  | 12.8% one end position, 5.3% one play |
| Shut the box (13,708 tile picks)           | 38.4% one combination                 |

Another 4.6% of backgammon rolls have no move at all, and the server already passes those.

**Forced-move fixtures**, checked by the toys' own rules and used by the tests:

- Chess after `e2e4 f7f5 d1h5`: Black's only legal move is `g7g6`.
- Draughts after `[21,16] [9,14] [24,21] [14,17] [21,14]`: seat 1's only move is the take `[10,17]`
  (`DRAUGHTS_FORCED`: since 3B it lives in `forcedFixtures.ts`, and the toy case that plays it is
  "Draughts: the forced man is picked…"; "Draughts: a take" became a take with a choice of men, §8).
- Backgammon, seed 5 of the random play: seat 0 to play 6-4 from the bar, where the two orders
  end in the same place (`BACKGAMMON_FORCED`, H7; since 3B it lives in `forcedFixtures.ts` with the
  other three).

**Target sizes at 375** (headless Chrome, mobile emulation with touch, default boards): Gomoku
13×13 24×24 (the WCAG 2.5.8 floor), Sea battle 28, Fences squares 31, Go 36, Draughts 39, Chess 40,
Mancala pits 60, Backgammon points 24 wide, the canvas boards 325 px wide (Reversi about 40 a cell).
At 820 Gomoku is 38 and Backgammon 28 wide. Hex is about 25 px at size 9 and 20 at size 11, computed
from the canvas width rather than measured.

**Pool fires on a drag of about 3 px**: `power > 0.03` with `power = d / 0.7` on a 2.24-unit table
drawn 325 px wide, with `touch-action: none` so the drag cannot be a scroll. One shot can lose the
match (the 8 potted early, or a scratch on it). Putt fires at about 4 px (`power = d / 6 > 0.02`
on a 10-unit green), in calls and solo alike.

**Two commits in one tick sent twice**: `useLabMatch.commit` called twice in one act returned true
both times and sent `['m1',3,0]` and `['m1',3,1]`. Separate real taps were protected only because
React re-rendered between them. And while a commit was in flight the board still showed the old
position, so with send on tap a tap would have looked like it did nothing for a whole round trip.

## 3. What 3A changed

- **`games.ts`: a required `turn` row on all 40 toys** (`MatchTurn`). `npm run typecheck` refuses a
  new toy without one, and a `confirm` or `perform` without the reason for it in `why`.
  - `tap`: the one-tap boards (Reversi, Gomoku, Hex and its Swap, Go, Mancala, Four in a row, Dots,
    Cube, Ultimate) and the from-then-to boards (Chess, Breakthrough, Fox, Halma, Morris, Draughts,
    Fences), where the move goes on the tap that completes it. Fences keeps its touch
    arm-then-tap-again for a fence, which is the in-board confirm the call uses; a mouse is one
    click. The card toys and Lamps are `tap` too, and send through `commit` as before.
  - `confirm` until 3B, each saying so: Artillery, Bowling, Putt, Ten thousand, Yacht, Shut the box,
    Codebreaker, Shadow box, Rock paper scissors, and Sea battle's later shots.
  - `confirm` for good: Pool's shot, Backgammon's whole turn, Sea battle's first shot.
  - `perform`: Curling and Darts, which already send on the act and are never undone.
  - `games.ts` stays out of the `lab-move` bundle: `core.test.ts`'s `--check` is green.
- **`useLabMatch`** routes `play` by the row, and a move on its way is `flying`:
  - shown on the board (`shown`), `sending` true and `canPlay` false for the round trip;
  - held by a ref as well as state, so a second tap in the same tick is refused here rather than by
    the server;
  - a send that never reached the server (`MatchError` status 0) keeps the move with Send again,
    retried at the same `seq`, so a send that did land comes back 409 and the board reloads;
  - and since status 0 means the page heard nothing, not that the server did, the sentence saying
    it failed goes with the move: a look that brings a later board (the connection coming back),
    or Send again coming back 409, leaves nothing at the thumb, and the board says what happened;
  - a refusal (409, 403, 400) drops the move at once, says why at the thumb (`sendError`), and a 409
    reloads the board;
  - `canUndo` is false for a `perform` toy;
  - an answer for a match you have since left never lands (a generation counter).
- **`MatchBar`, `MatchSend`, `words.ts`**: the line is `'none' | 'chosen' | 'sending'`, and
  'sending' reads "Sending your move…" (3B adds `'kept'`, a performance kept after a lost send,
  §8). The corner after the board shows Send and Undo only for a chosen move or after a send that
  did not arrive, and shows a refusal itself (`is-said`, sticky at every width, said once as one
  alert). On a `tap` toy it is empty until something goes wrong.
- **Go's game-ending pass asks once**, at the call's table and in a match: straight after the other
  side's pass the button reads "Pass…", then "Yes, pass and count" or "Keep playing". Any point
  tapped meanwhile takes the question away. Every other pass goes on the press. By the keyboard,
  "Pass…" hands the focus to "Keep playing" and that hands it back (`data-focus-next`), so the
  same key pressed twice asks and then keeps playing. The question's sentence ("They passed:
  passing too ends the game…") lasts exactly as long as the question, and when the match or the
  table takes the question away under an answer or under "Pass…" itself, the focus goes to the
  status line saying what happened, unless a new game has turned "Pass…" into a plain Pass that is
  yours to press, which keeps the focus (§4b, §4c, default 6).
- **The copy**: every comment and sentence that said a flipped toy's move "waits for Send" now says
  it goes. What still says Send belongs to a `confirm` toy, where it is still true.
- **Back to top no longer covers the corner's sentence on a phone** (`lab.css`). The arrow is lifted
  to exactly the height the corner sticks at, and z-index 30 is above the corner's 2. Send and Undo
  sit on the left and never met it, but a sentence runs the full width. Measured at 375 before the
  fix, the arrow covered 291 px² of "…this is the board now." and 250 px² of a 403's sentence. After
  it, 0 at 375, 600, 700, 820 and 1440. A said corner below 820 now stops 56 px short of the right.
  (3B, 3 Dec: so does every corner, said or not, because 3B's Sea battle buttons say what they do
  and reach the arrow's column; §8, Round 3.)
- **Nor does the match's chat, which floats bottom-right from 700px up.** While it floats, a said
  corner is at most `100vw - 22rem - 6rem` wide: the chat's own width in the same fluid rem, and
  the page's gutter, the chat's and some air. (3B, 3 Dec: every corner, said or not, for the same
  reason as the arrow's; §8, Round 3.)

## 4. Checked in a browser (30 Nov 2026, 13:27–13:39 EST)

Playwright's Chromium against this branch's own dev server, with `VITE_SUPABASE_URL` pointed at a
port nothing listens on. Every request to it was answered by `page.route` in the probe, and anything
else was aborted, so nothing left the machine and production was never asked.

- **The corner in every state**, Gomoku at seq 5, at 375 (the mobile preset, with touch and a
  coarse pointer), at 820 (the coarse rules injected by hand, 5,273 characters) and at 1440:
  - none: no corner, "Your move.";
  - sending: the stone on the board, "Sending your move…", no corner, one POST at seq 5;
  - answered: "Josh's move.", no corner;
  - refused (409): the stone gone, the sentence at the thumb as one alert, nothing in the bar, one
    reload;
  - lost (aborted request): the stone kept, the sentence plus Send again and Undo (44 px tall), the
    line "Send your move, or undo it and choose again."; Send again posted the same move at the same
    seq 5;
  - Pool chosen: "Take the shot / Aim again", nothing posted until pressed;
  - Go's ending pass: "Pass…", then "Yes, pass and count" and "Keep playing", nothing posted until
    the yes.
- **`mobileAudit` made to speak first, every time**: a 16×16 button and a 600 px child in a 120 px
  box were planted in the corner (or the bar) and it named both (`tooSmall` 1 of 1 planted, `spills`
  naming the planted box). With them removed it reported 0 sideways, 0 off the edge, 0 clipped, 0
  too small, 0 spills, 0 wordless and 0 inside out, in all 18 states measured across the three
  widths. It examined 164 to 341 controls a page.
- **The sticky spot at 375**: with A13 in the middle of the window, the corner's own place in the
  page began at y 757, behind the bottom bar, and sticky held it at y 631–744, 68 px above the
  bottom of the 812 px window and clear of the bar.
- **The keyboard at 1440**: arrow then Enter, and arrow then Space, each sent one move on Reversi,
  Hex, Dots and Four in a row, and the focus stayed on the board. Enter and Space on a Gomoku point
  each sent it, and the focus stayed on the point. Enter on Mancala, Go, Cube, Ultimate, Chess
  (piece then square), Breakthrough and Morris sent one move each and left the focus on a control:
  the one pressed, or where `focusRescue.ts` moved it when the pressed control was disabled
  (Mancala: "Show where a pit ends"). Never on the body.
- **Focus when the corner goes**: Send again answered, and Undo, each left the focus on the next
  control after the board (Gomoku's "Wood"), moved there by `focusRescue.ts`. Not lost, but not back
  on the board either.
- **Call tables, through the dev call stand-in** (two tabs, `#dev-call?name=Ann` and `Bo`): Go's E5
  reached Bo on the tap, Bo's pass went on the press, Ann's next pass asked once, Keep playing took
  the question away, and the yes ended the game ("You win, black 81 to white 6.5 with 6.5 komi").
  Gomoku, Chess (e2 then e4), Reversi (keys), Mancala and Ultimate each reached Bo's page on the
  act, with no Send anywhere.
- **Solo**: Gomoku and Go each played a point and the computer answered. All 16 flipped toys opened
  alone with no page error.
- **And unchanged by construction**: for 15 of the 16 flipped toys the change is comments only, or
  nothing (Fox's file is untouched). Each changed file at the base and at this branch was compiled
  by esbuild with comments dropped and the output compared: byte-identical for all 14, and
  `GoDemo.tsx` reported as changed, which is the one that did change.

## 4a. The verifiers' three findings, fixed (30 Nov 2026, 20:22–20:45 EST)

The same Playwright set-up, on this branch's own dev server. Each finding first had a test that
failed on the unchanged code, then the fix, then each part of the fix undone once to see it fail.

- **A lost send that did land left its failure up as an alert.** Gomoku at seq 5, A13 tapped, the
  server played it and the answer was aborted. Before the fix, at 1440: the connection dropped and
  came back (`setOffline` true then false), the board brought seq 6 with A13 black and "Josh's
  move.", and the corner still said "The move could not be sent…" as an alert; Send again instead
  came back 409 and left "it is not your turn" there. After it, at 375 (mobile preset with touch),
  820 (coarse rules injected) and 1440: in both ways the line reads "Josh's move.", A13 is black,
  there is no corner and no alert on the page. The control — a send that really did not land — still
  keeps Send again and Undo after the look. Tests H12–H14 and the toy case "a lost send that did
  land"; seven mutations of the fix each turned one to three of them red.
- **Enter or Space twice on Go's "Pass…" played a point.** In a match the focus had gone to A9 and
  the second key sent it (seq 5, point 0); at a call's table it went to Stand up and the second key
  gave up the seat. After the fix, Enter twice and Space twice each land on "Keep playing" and then
  back on "Pass…", nothing sent; at the call's table (two tabs through `#dev-call`) the same, Ann
  still seated. "Yes, pass and count" by Shift+Tab and Enter still sends one pass. The toy-file
  test mounts `rescueFocus` round the toy as GpuLab does; without the hint the second press sent
  `['m1', 5, 0]`, and a hint on every pass (not only the asking one) left an ordinary pass's focus
  on a disabled button. The recheck (1 Dec) found Keep playing's own hint had the same flaw: when
  the match took the question away (the friend resigned or claimed the time, or left the call),
  Pass came back disabled and the focus sat on BODY in happy-dom and Chromium. `21cc0ac7` gave it
  `.go-pass || button`, which landed with a ring and nothing sent on ↻ Rematch, on "Against the
  computer" at a call's table, and on Pass after a new game only when Ann is Black (that commit's
  body says "the hint finds Pass" after a new game, which is untrue when she is White). Nothing
  was sent by the landing, but the next key acted every time: **superseded by §4b and §4c**.
- **The floating chat covered a lost send's sentence from 700 to 820.** Measured as the sentence's
  own text rectangles under the chat's: 2,857 px² at 700, 2,021 at 768, 1,253 at 820, and a tap
  there landed in the chat's input. After it, 0 px² of text and 0 of the corner's box under the
  chat at all ten widths (375, 600, 699, 700, 768, 820, 1024, 1180, 1280, 1440), for the lost and
  the 409 states; the gap to the chat is 34–37 px. Every corner state was swept again at 375, 820
  and 1440 with `mobileAudit` made to name a planted 16×16 button and 600 px child first: 0 of
  everything after, examining 329 to 341 controls.

## 4b. The second recheck's finding, fixed (3 Dec 2026, 3:13–3:58 AM EST)

The recheck of `332764d7` (2 Dec, 6:00 PM EST) found Go's question outliving itself, and asked
where the focus should go when the question is taken away. Playwright's Chromium against this
branch's own dev server as in §4, both tabs of a call through `#dev-call`, at 375 (the mobile
preset with touch), 820 (the coarse rules injected by hand, 5,273 characters) and 1440. Before:
the `332764d7` files on the same server, restarted between the two. These runs predate the merge
of main into this branch (`beea0044`), after which the same injection is 5,313 characters; §4c's
runs are on the merged branch.

- **The question's sentence outlived the question.** It was set into `note` by the press that
  asked, and only Keep playing, a tap or a real pass cleared it. Before, at all three widths: under
  "🏆 Josh resigned. You win." and under "Josh claimed the win." 0.9 s and 6 s after, Pass
  disabled; at a call's table under a new game's "Your turn." beside a plain, usable Pass (where
  "passing too ends the game" is false), under "Bo's turn." with Ann as White, and under "The
  call's game has stopped — carry on from here." after Bo closed his tab. After: the sentence is
  drawn from `asking`, so it is on screen exactly while the question is; gone in all of those, and
  still there when a look changes nothing (the control) and when Bo stands up (the move is still
  Ann's, so the question rightly stays: measured for both seats). _Superseded 11 Dec 2026: Bo
  standing up now takes the question away like the rest. Evan called the move it left Ann a bug —
  with the other seat empty, "Yes, pass and count" ended and counted the game against nobody — so
  an empty seat stops a versus game under way, and the focus goes to the line, "Waiting for
  somebody to take the other seat." (`2026-12-11-lab-call-table-empty-seat.md`)._ A rule's note
  from before the question ("That point is taken.") is cleared by the press that asks, so it
  cannot come back when the question goes.
- **Where the focus went when the question was taken away, and what the next key did.** Before,
  with Pass… pressed by Enter or by Space (the focus on Keep playing), at 375, 820 and 1440 alike:
  a resign or a time claim put it on ↻ Rematch, and the same key again sent
  `lab_match_challenge`, a rematch invitation; a new game with Ann as Black put it on Pass, and
  the key passed in the new game (a `move -1` or the host's `state` on the call); with Ann as
  White, on "Against the computer", and the key took her off the live table, seat and all, with a
  fresh game against the computer on her board; Bo leaving put it on "Against the computer" too,
  and the key threw away the call's board and its "Carry on against the computer" offer. After, in
  every one of those 30 runs: the focus is on the status line, MatchBar's or CallTable's, which
  reads what happened ("🏆 Josh resigned. You win.", "Josh claimed the win.", "Your turn.", "Bo's
  turn.", "The call's game has stopped — carry on from here."), ringed (`:focus-visible`, 2 px
  solid) after the keys, inside the window and on top at its centre. Chromium's accessibility tree
  exposes it as a paragraph named by that sentence; no screen reader was run. One Enter then
  sends nothing: no lab-move, no rematch, resign or claim RPC, no lab message on the call, Ann
  still seated and still at the call's table, the carry-on offer still there. One Space sends
  nothing either, and scrolls the page as Space does anywhere that is not a control (0–683 px
  measured); the focus stays on the line.
- **"Yes, pass and count" had the same hole and carries the same hint.** Focused by hand
  (Shift+Tab) when Bo started a new game, the rescue put the focus on Stand up and the next key
  gave up the seat (the toy-file test, before the fix). After a real yes by the keys, the focus
  now goes to the line ("Sending your move…") rather than to the board's first point; one pass
  was sent and the next Enter sent nothing more, at 375 and 1440. That was a match, and it holds
  for the host at a call's table; a guest's yes still left the focus on BODY until §4c.
- **The target, and why it is safe.** Both answers name `.go-pass-ends || .mc-line[tabindex]`.
  `go-pass-ends` is Pass only while it reads "Pass…", where a key asks again and sends nothing, so
  Keep playing still hands the focus back to it (Enter and Space three times each: Keep playing,
  Pass…, Keep playing, nothing sent, at 375 and 1440). A plain Pass is never named: in a new game
  it sends a pass. The status line takes the focus with `tabindex="-1"`, so it is never in the Tab
  order, and `focusRescue.ts`'s own list of controls leaves `tabindex="-1"` out, so no other toy's
  rescue lands there by itself; `mobileAudit`'s CONTROLS does not count it as a target either.
  In Go, Enter and Space on the line do nothing, because Go's keys are its board's; the arrows
  still change section, as they do from ↻ Rematch or any other button (App's own arrows, on main
  too). In a toy whose key handler sits on a wrapper round the match bar, a click on the line
  now hands that toy the keys, as a click on any of its buttons does (§4c).
- **Tests**: `matchTurns.hook.test.tsx` now sits Go at a call's table too, through a double of
  `useLabRoom` whose two rooms (Ann's tab and Bo's) are made and moved by `room.ts`'s own protocol.
  Fourteen cases failed on the unchanged code (the sentence after a resign, a time claim, a new
  game as Black and as White, Bo leaving; the focus and the next key in each, and with Keep playing
  or Yes focused by hand; Yes by the keys; a rule's note coming back) and pass after it. Undone one
  part at a time, each turned one to eight of them red: the sentence kept in `note` again (6), the
  rule's note not cleared by the press that asks (1), Keep playing naming `.go-pass || button`
  again (6), Yes naming nothing (2), the hint asking for any `.go-pass` (2), Pass… losing
  `go-pass-ends` (1, the two-press alternation), the hint naming Pass… alone (8), MatchBar's line
  not focusable (4), CallTable's (4).
- **`mobileAudit`, made to speak first**: a 16×16 button and a 600 px child in a 120 px box
  planted in the match bar (or the call's table) were named every time. Then, with them removed,
  after a resign and after a time claim at 375, 820 and 1440: 0 sideways, off the edge, clipped,
  too small, spills, wordless and inside out, examining 244 to 253 controls. At the call's table
  after a new game: 0 of all of those in the toy; the call's own dock, which this branch does not
  touch, reports its four icon buttons as wordless at every width and spills 10 px at 820, as
  `2026-11-22-lab-tour.md` already records.

## 4c. The third recheck's findings, fixed (3 Dec 2026, 5:12–6:08 AM EST)

The recheck of `a4bb4dc7` found the focus waiting on the page in two more ways §4b's runs never
reached, and Shadow box's keys going astray once its status line could hold the focus. The same
Playwright set-up as §4b, now on the merged branch (the coarse rules injected at 820 are 5,313
characters, measured in both tabs). Before: `a4bb4dc7`'s `GoDemo.tsx` and `ShadowboxDemo.tsx` on
the same server, restarted between the two.

- **Keep playing by the keys, and then the question taken away, left the focus on the page.**
  Keep playing hands the focus back to "Pass…", and "Pass…" named Keep playing alone. When the
  match or the table then took the question away, "Pass…" was disabled under the focus, Keep
  playing was gone, and the rescue waited for it with the focus on BODY. Before: after a resign and
  after a time claim in a match at 375, 820 and 1440 (six runs), and at a call's table after a new
  game with Ann as White and after Bo closed his tab (375 and 1440), the focus on BODY with no ring.
  One Enter sent nothing, and one Space scrolled the page (612 px at 375): nothing acted, but
  nothing held the focus either, so nothing was there for a screen reader to announce. After, in
  all of those and at 820 at the table too (12 runs): the focus on the status line, reading what
  happened ("🏆 Josh resigned. You win.", "Josh claimed the win.", "Bo's turn.", "The call's game
  has stopped — carry on from here."), ringed (`:focus-visible`, 2 px solid), inside the window and
  on top at its centre, exposed as a paragraph named by that sentence; one Enter and one Space sent
  nothing, Ann still seated, the carry-on offer still there after Bo left.
- **A guest's "Yes, pass and count" left the focus on the page.** At a call's table Ann's yes, when
  Bo hosts (the dev call given fixed ids so that his is the lowest), goes to him as a message, and
  her board waits for his answer. Measured from focusin and focusout: Yes went, the rescue handed
  the focus to the first name in its hint, `.go-pass-ends`, because Pass still read "Pass…" (3 ms
  later); the host's state ended the game, Pass was disabled under the focus 86 ms after Yes, and
  its hint (Keep playing) found nothing. Before, at 375, 820 and 1440: one `move -1` sent, the
  line "🏆 You win, black 81 to white 6.5 with 6.5 komi!", the focus on BODY. With Ann hosting the
  focus went straight to the line, as §4b said; §4b had measured only that. After, with Bo hosting:
  the same trace, then on to the line with its ring, inside the window, on top, a paragraph named
  "🏆 You win…"; exactly one `move -1` sent, and one Enter and one Space sent nothing more.
- **The fix for both** is one name: "Pass…" now names `.go-keep || .mc-line[tabindex]`, so when
  Keep playing is not there the focus goes on to the line. Keep playing is still tried first, so
  the Enter-twice and Space-twice alternation is unchanged: Keep playing, "Pass…", Keep playing,
  nothing sent, at 375 and 1440, and "Yes, pass and count" by Shift+Tab and Enter sends exactly one
  pass (`[5, -1]`) and puts the focus on the line ("Sending your move…"), where Enter again sends
  nothing. The rescue takes a control's hint when the control takes the focus, so a "Pass…" that a
  new game turns into a plain Pass under the focus (Ann to play) keeps it, with its ring, and one
  Enter sends one pass in the new game (the host's `state`). Before (1440), the focus then sat on
  BODY; after (375 and 1440), it goes to the line ("Bo's turn."), and one Space there sends
  nothing. One pass in a fresh game cannot end it (default 6).
- **Shadow box's keys, with the focus on its line.** `a4bb4dc7` made the status line able to hold
  the focus, so a mouse click on it focused the line rather than Shadow box's wrapper, whose key
  handler only answered the wrapper's own keys (`e.target !== e.currentTarget`). Before, at 375 and
  1440 (SwiftShader's WebGPU adapter in headless Chromium, the grid drawn at 375): a click on "Your
  move.", then 3, ArrowRight and 2. None was taken by the toy, no block was placed, and ArrowRight
  went on to App's section arrows and left the Lab (`#contact`). With the line not focusable (as
  before `a4bb4dc7`), the same click focused the wrapper and all three keys were the toy's: 5
  blocks, the cursor to column 4. After: the click focuses the line and all three keys are the
  toy's, at 375, 820 and 1440 (the grid drawn at 1440: 5 blocks, the cursor to column 4), the hash
  unchanged. The handler now ignores a key only when its target is inside a control (a button, a
  field or a link), so a control's keys are its own and every other key in the box is the box's.
- **What §4b said too broadly.** "Enter and Space on the line do nothing" holds in Go, whose keys
  are its board's. The arrows change section from the line, leaving the Lab, as they do from ↻
  Rematch or 🔗 Copy link (App's own arrows, on main too: measured from Copy link after a resign).
  And in a toy whose key handler sits on a wrapper round the match bar (Codebreaker, Twenty-one and
  Shadow box), a click on the line gives that toy its keys, as a click on one of its buttons does.
  Codebreaker at 1440, on `a4bb4dc7` (this fix does not touch it): the focus on the line, `1` and
  Enter taken by the toy, nothing sent (Enter with the guess unfinished); with the line not
  focusable, the click focused `main.container`, outside the toy, and neither key was taken. Twenty-one's h, s, d and p
  act in a match the same way, by reading only (its `onKey`). Recorded as default 7.
- **Tests**: six new cases in `matchTurns.hook.test.tsx` failed on `a4bb4dc7` (5:12 AM EST, 6 of
  59): Keep playing by the keys then a resign, then a time claim, then a new game with Ann as White,
  then Bo leaving (each `{ line: false, says: 'Pass' }`); a guest's yes by the keys (the same); and
  Shadow box with the focus on the line (`{ arrow: false, digit: false }`). Two more pass on both
  and pin what has to stay: a new game with Ann to play passes once and goes on, and each status
  line can take the focus and is never a stop on Tab. Each part of the fix undone once (5:14–5:15
  AM EST, files restored and md5-checked): "Pass…" naming Keep playing alone (5 red), its fallback
  any button (5), the line tried before Keep playing (11, the alternation among them), Shadow box
  answering only the wrapper's keys (1) or every key, a control's too (1), MatchBar's line in the
  Tab order (1), CallTable's (1).
- **`mobileAudit`, made to speak first**: the planted 16×16 button and 600 px child were named in
  the match bar and at the call's table every time. After a resign and after a time claim at 375,
  820 and 1440: 0 sideways, off the edge, clipped, too small, spills, wordless and inside out,
  examining 244 to 253 controls. At the call's table, with the focus on the line after a new game
  as White: 0 of all of those in the toy; the call's dock reports its four icon buttons as wordless
  at every width and spills 10 px at 820, as §4b and `2026-11-22-lab-tour.md` record.
- **`21cc0ac7` and `a4bb4dc7` are pushed and are not amended.** `a4bb4dc7`'s body says the answers
  hand the focus to the line and "a key there acts on nothing": the first was untrue after Keep
  playing by the keys and for a guest's yes, and the second for the arrows and for Shadow box;
  this section is the correction, as §4a is for `21cc0ac7`.

## 5. Exercised only by component and hook tests

- Two taps in one tick (H3): a real browser cannot be made to deliver two clicks inside one React
  act on purpose.
- That a resend's 409 says nothing in the bar either while the reload is on its way (H13), and
  that a first send's 409, or a resend's 403, still says why (H14).
- An answer for a match you have left (H9), a look that lands mid-flight (H10), and a chosen move
  dropped when the board moves on under it (H11).
- Backgammon's `only` (H7): no tap passes it until 3B. (3B: a forced roll's lit checker does, §8.)
- A `perform` toy's kept move with no Undo (H8): Curling and Darts send through `commit`, which
  drops a failed move, so no toy reaches this through `play` until Bowling and Putt do in 3B.
  (3B: they do, and both were driven to it in a browser, §8.)
- A 400 refusal: the browser drove 409 and 403; the hook treats every non-zero status the same way.
- From the per-toy file only: Hex's Swap press, Chess's promotion picker, Morris's mill and then the
  man taken, Draughts' take and its man-then-landing, Fox and Halma, and all three Fences cases (a
  step, a fence by touch on the second tap, a fence by mouse on one click).
- What a screen reader says. The browser saw the `aria-live` line and the `role="alert"`; no
  assistive technology was run.
- Firefox and Safari: not measured. Nothing here touches audio or canvas timing.

## 6. Left for 3B

All four were built in 3B; §8 says how, and what was measured.

- The presses: Ten thousand, Yacht (a box that scores 0 asks once in place), Shut the box, Rock
  paper scissors, Codebreaker and Shadow box (each labelled for what else the press does), and
  Artillery's Fire.
- The performances: Bowling sends on release, which closes the hole where Undo lets a ball the line
  said would stray be bowled again on a fresh needle; Putt sends on release, as its call table does.
- Forced moves: Chess and Draughts preselect the only piece, Backgammon sends a forced roll on one
  tap (`only`), and Shut the box sends a single combination on any of its tiles.
- Sea battle's later shots on the tap, the first keeping its confirm.

## 7. Risks that stay

- A mis-tap is final on a small board: Gomoku 13 at 24 px, Hex 11 at about 20 px. The live call
  tables have had exactly this risk all along.
- Enter on the wrong cursor cell is final for a keyboard player.
- A refused move appears and then goes; the sentence saying why is at the thumb.
- A resend refused 409 is quiet at the thumb whatever the reason, since it cannot tell "your move
  landed the first time" from "the board moved on without it". The reloaded board says which.

## 8. 3B, 1 Dec 2026

Step 3B is `470f1978` on `claude/lab-send-presses` (PR #504). It was built on 3A's `21cc0ac7`, and
merged with main once 3A was released (PR #499, `082e2112`, 3 Dec 2026): what that merge had to
keep from both is at the end of this section. Its commit message says what a player met before it;
in short:

- **The presses send on the press** (row `tap`): Ten thousand's "Keep and roll n" / "Keep and bank
  n", Yacht's "Roll again" and every score box, Shut the box's "Roll two" / "Roll one" and the tile
  that completes the total, a hand at Rock paper scissors or its 1/2/3 key, Codebreaker's "Guess",
  Shadow box's "✔ Play round n" and Artillery's "💥 Fire". A press that also hides something says
  so: "🔒 Hide my code and guess", "✔ Play round n and hide this box".
- **The performances go as they happen and are never undone** (row `perform`): Bowling's ball as it
  is let go, Putt's putt as it is released. A kept one after a lost send reads "Your move is kept as
  you made it: send it again." with Send again and no Undo.
- **Yacht's zero asks once, in place**: a box that would score 0 becomes "Cross out?", a second
  press on it crosses it out, and any other press only takes the question away.
- **Sea battle's first shot keeps a confirm**, through `choose`, because it also fixes the fleet:
  "Fire and keep this fleet" / "Move my ships", with the fleet held still while it waits. Every
  later shot goes on the tap.
- **Forced moves** (`src/lab/matches/forced.ts`: `onlyOne`, `onlyEnd`, `onlyCombo`, exactly one and
  never "at most one"): Chess and Draughts show the only move's piece picked and its square or path
  lit, and a tap on the piece or where it lands plays it; a Backgammon roll with one end position
  goes whole on one tap of a lit checker; Shut the box with one way to make the total shuts all of
  it on a tap on any of its tiles. Nothing is played without that tap. The Chess and Draughts
  preselect is the same code alone and at a call's table, so it shows there too.
- **Pool keeps its confirm**; Backgammon keeps "Play this turn" (the button, renamed from "Send
  move") unless the roll is forced; Curling, Darts and the card toys are unchanged.

### Tests, red first (1 Dec 2026, 17:29–17:31 EST, on 3A's head `21cc0ac7`)

3B's four test files and `forcedFixtures.ts` were copied onto 3A's code, which has no `forced.ts`:
**32 failed, 65 passed of 97**. That is 29 of the 67 cases in `matchTurns.hook.test.tsx` (every toy
case 3B added, driven by clicks, keys and pointer events with `pointerId: 1`; the other two new ones
are regressions that were already green: a draughts take with a choice of men, and a Crazy eights
card still one call), H15 and H16 for `choose` in `useLabMatch.hook.test.ts`, and the kept line in
`words.test.ts`. `forced.test.ts` could not load. Its 14 cases were each made to fail once: a
`forced.ts` answering null to everything failed 7, one answering the first of several failed 6,
and the mutation `≤ 1` for `=== 1` failed the last two (no moves, and no way to make 12 from a 1
and a 2).

### Mutations (1 Dec 2026, 17:24–17:27 EST)

Each put one mistake back, ran `matchTurns.hook.test.tsx` and `src/lab/matches` (133 tests), and
wrote the file back; afterwards `md5sum -c` passed for all 12 files touched and `git status` was
clean. **All 28 went red.**

| Mutation                                                              | Red    |
| --------------------------------------------------------------------- | ------ |
| Yacht's row flipped to `confirm`                                      | 4      |
| Bowling's row flipped to `tap`; Putt's the same                       | 1 each |
| Ten thousand, RPS, Shut, Codebreaker, Shadow box flipped to `confirm` | 2 each |
| Artillery and Sea battle flipped to `confirm`                         | 1 each |
| Chess preselect removed; Draughts preselect removed                   | 3 each |
| Draughts' forced move sent only from its last landing                 | 2      |
| Every Yacht box confirms, not only a zero                             | 2      |
| Sea battle's `play` and `choose` swapped                              | 3      |
| `onlyCombo` returns the first of two ways                             | 2      |
| `onlyOne` counts `≤ 1` instead of `=== 1`                             | 2      |
| `onlyEnd` answers a roll that cannot move                             | 1      |
| Backgammon: no forced turn; a forced tap sent without `only`          | 1 each |
| Shut: no one-combination tap                                          | 1      |
| Chess: a tap on the picked piece itself does not send                 | 1      |
| Yacht: another box scores while one asks                              | 1      |
| Sea battle: the fleet can move under a waiting first shot             | 1      |
| Codebreaker, Shadow box: the press not labelled for what it hides     | 1 each |
| MatchBar: a kept performance offers "undo it"                         | 2      |
| `choose` sends at once                                                | 3      |

### Checked in a browser (1 Dec 2026, 17:27–17:48 EST, on `5aa46e45`)

Playwright's full Chromium build against this branch's dev server, with `VITE_SUPABASE_URL` pointed
at a port nothing listens on: `lab_match_get` and `lab-move` were answered by `page.route`, and
anything else was aborted, so nothing left the machine. The full build rather than the headless
shell, because it offers a WebGPU adapter through SwiftShader and Shadow box keeps its match
controls behind a live GPU. Every match state was made by the toy's own rules and checked by them.
375 is the mobile preset with touch (`pointer: coarse` true, one touch point); 820 has the 5,273
characters of `(pointer: coarse)` rules injected by hand; 1440 is a mouse.

- **One press, one call, at all three widths**: Keep and roll, Score 12 in sixes, Roll again with a
  die held, a forced Shut tile (`{shut: 24}`, the 4 and the 5), Roll two, scissors pressed and the
  2 key, Shadow box's "✔ Play round 1 and hide this box" (rebuild and box together), Codebreaker's
  "🔒 Hide my code and guess" (guess and code together), 💥 Fire, Bowling's release, Putt's drag
  and release, a later Sea battle shot, Backgammon's forced roll on one tap of the bar (both
  checkers in, `[[-1,18],[-1,20]]`), Chess on g6 (`g7g6`) and Draughts on the forced man
  (`[10,17]`). Each made exactly one POST at seq 5, the line read "Sending your move…", and there
  was no corner. Chess from the picked piece and Draughts from its landing, answered by the toy's
  own rules, came back with the other side to move and no corner.
- **A refusal at the thumb** (409), on Yacht, Bowling and Putt: the move gone, "it is not your turn"
  as one alert in the corner with no buttons, sticky, "Your move." in the bar.
- **A send that never arrived** (aborted request): Yacht kept its box with Send again and Undo, and
  "Send your move, or undo it and choose again."; Bowling and Putt kept the throw with **Send again
  alone, no Undo**, the bowl button greyed, and "Your move is kept as you made it: send it
  again." Send again posted the same move at the same seq 5 every time, at every width.
- **Yacht's zero, in place.** Choice and Yacht are 44×32 rows. At 375 the first press on Yacht
  (0) posted nothing, the box read "Cross out?" (77×37, still covering the spot that was pressed),
  Choice did not move, and the sentence appeared under the card. A press on Choice posted nothing
  and put the 0 back; Yacht pressed twice then sent `{box: 'yacht'}`, once. At 820 and 1440 the
  same presses did the same, but only after Playwright had scrolled the box out from under the
  floating chat (below, "Found in passing"). (4 Dec: an idle floating chat now lets a press through
  to the box except under its compose row; `2026-12-04-lab-chat-taps-through.md`.)
- **Sea battle's first shot**: one shot at C3 posted nothing and showed "Fire and keep this fleet"
  (170–173×44) and "Move my ships" (123–126×44), sticky at 375, with Shuffle gone; "Fire and keep
  this fleet" then sent the shot with all five ships, once.
- **Backgammon unforced**: an opening 6-1 played step by step posted nothing and showed "Play this
  turn" and Undo; pressing it sent the turn once. Forced: the bar's label reads "bring one in: plays
  the only turn" and the line "Only one way to play it: tap a lit checker and the whole turn goes."
- **The preselect, nothing sent until the tap**, in a match, alone and at a call's table:
  - in a match: g7 "picked: the only move" with g6 lit (`is-to`), and "One move only, picked for
    you: tap the piece or its square to play it."; Draughts' f6 picked with d4 lit;
  - alone: Chess against the computer (its two replies scripted by rewriting `choose` as
    `chess.ts` was served), White's only move g3 picked after Qh4+ and played by a tap on g3;
    Draughts for two players, the fixture's five moves clicked in, the take shown and played on d4;
  - at a call's table, through the dev call stand-in (two tabs, Ann and Bo, at 375 and 1440): after
    e4 f5 Qh5+ Bo's g7 was picked and one tap on g6 put the pawn on g6 in Ann's tab too, with no
    Send bar; Draughts the same, the take landing in both tabs.
- **`mobileAudit`, made to name a planted fault first every time**: a 16×16 button and a 600 px
  child in a 120 px box, both named in all **90** audited states, then removed. After that: 0
  sideways, 0 off the edge, 0 clipped, 0 spills, 0 wordless and 0 inside out everywhere, examining
  157 to 369 controls a page; `tooSmall` was 0 everywhere except Backgammon at 375, where it names
  the 24 points (23.95–23.97 px wide). That is not 3B's: 3A's head measures the same 24 at the same
  widths, and §2 recorded the points as 24 wide.

Screenshots of every state are in the scratch folder the probes ran from, not in the repository.

### Exercised only by tests

- Two presses in one tick (H3): every press here goes through `play`, which that test guards.
- Shuffle returning after "Move my ships" takes a proposed first shot back. Where the focus goes
  then, and what the next Enter does, was measured in a browser on 3 Dec (below).
- Shut the box's tile that completes a total with a choice of tiles (the browser drove the forced
  case).
- Firefox and Safari: not measured. Bowling and Putt's release timing is pointer events and a
  canvas, which is worth a look there.

### Found in passing, and not 3B's

- **The floating match chat takes the clicks it is drawn over.** From 700 px up, an idle chat is
  transparent at 45% opacity but still a fixed 22rem panel bottom-right, and Yacht's score card sits
  under it when the page is scrolled down: `elementFromPoint` at the Yacht box's centre found
  `.lab-chat-empty`, and swept over every scroll position 8 px apart, the Yacht box was clear at 9
  of 147 at 820 and 10 of 129 at 1440. 3A's head measures the same (9 of 142, 10 of 122), so it
  predates 3B; it matters more now that a zero in that box asks in place. Not changed here. (4 Dec:
  changed since. An idle floating chat takes no taps but its compose row's, which has the Yacht box
  under it at 16–18 of the 78–94 positions it is on screen; a live, focused or pointed-at chat
  still takes them all. `2026-12-04-lab-chat-taps-through.md` has the sweep. 10 Dec: a focused one
  no longer does once you have sent a line, your own line no longer wakes it, and nothing changes
  under a press already under way; that file's §10.)
- The match line for a chosen move still said "Send your move, or undo it and choose again." where
  the buttons say "Play this turn" (Backgammon) or "Fire and keep this fleet" (Sea battle's first
  shot), as it already did for Pool's "Take the shot". Not changed on 1 Dec; it was 3B's to fix,
  since 3B made two of those three, and it is fixed below (3 Dec).

### Merged with 3A's release (3 Dec 2026, 7:08–7:31 AM EST)

3A's last two commits (`a4bb4dc7`, `96a75584`) reached main with it after this branch was built on
`21cc0ac7`. `git merge origin/main` stopped on three files, each resolved so that both sides'
behaviour survives:

- **`MatchBar.tsx`**: 3A's status line that can hold the focus (`tabIndex={-1}`, never a Tab stop,
  for Go's answers) now carries 3B's fourth state, `'kept'`.
- **`matchTurns.hook.test.tsx`**: both sides' doubles side by side (3A's call's table and its
  rematch, resign and claim calls; 3B's hidden side, the scripted chess replies and the GPU stage
  that says it is live) and every case from both, 89 in all. The only titles gone are the ones a
  side retired itself: 3A's earlier focus cases, which 3A rewrote, and "Draughts: a take" and
  "Artillery: Fire still proposes the shot until 3B", which 3B replaced.
- **This file**: §8 kept whole, and one list of defaults for Evan at the end, 3A's 1–7 and 3B's
  8–11.

`ShadowboxDemo.tsx` merged by itself, and it is where the two meet: 3A's key guard (a key is the
box's unless it is aimed inside a control) and 3B's "✔ Play round n and hide this box", which is a
control. A new case puts the focus on the match bar's line, types the whole rebuild from there
(seven keys: three arrows and a 2, three arrows and a 1, 3 blocks at par), leaves a `0` aimed at
the press to the press, and then sends the rebuild and the box on the press, once. It was made to
fail four ways first (7:14–7:15 AM EST): the guard put back as it was before `96a75584` (all seven
keys refused, nothing built), no guard at all (the `0` on the press taken by the box, the rebuild
changed), Shadow box's row flipped to `confirm` (a Send left) and the press without "and hide this
box" (no such button). In Playwright's full Chromium against this branch's dev server, with
`lab_match_get` and `lab-move` answered by `page.route` and everything else aborted, at 375 (mobile
preset, touch), 820 (5,313 characters of coarse rules injected) and 1440: a click or tap on "Your
move." put the focus on the line (`P.mc-line`, tabindex -1), the same seven keys from there built
"3 blocks · par 3 · ✓ their shadows" with the focus still on the line, the hash unchanged and
nothing posted; the press then made exactly one POST at seq 5 with that rebuild and a box, the bar
read "Sending your move…" and there was no corner. Bowling's lost send at the same widths: one
POST, "Your move is kept as you made it: send it again." on the merged line, which still takes the
focus, and Send again alone. `mobileAudit` named a planted 16×16 button and 600 px child in all six
states, then reported 0 of everything, examining 158 to 183 controls. Five of fifteen loads of
Shadow box on this branch drew no grid within the wait, at 375 and 1440, before anything was
pressed (two of them said "The GPU was taken away mid-run", SwiftShader's device lost); a fresh
page drew it each time. Main did the same on three loads running at 375, and 3B's head drew it on
both of its loads.

The 3A recheck's two notes are closed here too. "An ordinary pass hands the focus on to a control"
also passed with the focus on the status line, which has no `disabled` to fail on: with plain Pass
given the line's hint, the old assertion stayed green and the new one, a `BUTTON` and not
`.mc-line`, failed with `{ tag: 'P', line: true }`. And §3's Go bullet now names default 6's
exception.

Found in passing, and the merge's no more than 3B's: at 375, where the match chat sits in the bar,
pressing Shadow box's "✔ Play round 1" leaves the focus in the chat's "Say something…" field,
because the press goes away and `focusRescue.ts` hands its focus to the nearest usable control,
which there is the field. Measured the same on this merge, on 3B's head and on main (where the
press proposes); at 1440 all three hand it to "← Back to playing alone". Whether a phone opens its
keyboard for that focus is not something Chromium's emulation can show. Not changed here. (11 Dec:
fixed with the rest of the bullet below; Shadow box's round now leaves the focus on its own grid,
at every width, `2026-12-11-lab-focus-stays-in-match.md`.)

### The verifiers' findings, fixed (3 Dec 2026, 9:01–9:24 AM EST)

Two verifiers read the head `e08ab306`. One drove every changed toy and found nothing wrong in what
it did, but 19 of its 29 mutations stayed green: ten gaps in the tests, below. The other found two
defects that were 3B's own:

- **"Move my ships" threw the keyboard focus out of the fleet, and the next Enter left the
  match.** The button goes away with the proposal it takes back, and `focusRescue.ts` hands the
  focus to the next usable control, which was "← Back to playing alone": the fleet's dock, where
  the ships are moved, was hidden while the shot waited, so the rescue could not find it. `MatchSend`
  now takes `undoFocus`, a `data-focus-next` for its Undo, and Sea battle names the ship being
  moved, else the dock's first control. The test, written first, failed at 9:01:24 with the focus
  on "← Back to playing alone" where "Battleship · 4" was expected.
- **"Send" in sentences beside buttons that do not say it.** The bar's line for a chosen move, "Send
  your move, or undo it and choose again.", stood beside "Play this turn", "Fire and keep this
  fleet" / "Move my ships" and Pool's "Take the shot" / "Aim again". It now reads **"Your move is
  chosen and not sent yet."** and names no button, because each toy's buttons name themselves;
  Pool's half was 3A's and is fixed by the same line. Backgammon's own line said "Your turn is
  played: send it, …" beside "Play this turn". It follows the button now: "Your turn is played:
  Play this turn sends it, and the server rolls for the next.", "Your turn is on its way, …" while
  it is sent, and "Not sent yet: send it again, …" beside Send again. Six cases failed first, at
  9:02:43. Writing the forced roll's case found one more: a forced roll goes on the tap with
  nothing held, so its line came from the board showing it played, and said "Bo played 3–2. Bo to
  play." while it was on its way. Sending is asked first now; that case failed first at 9:23 AM.

The ten gaps, each closed by a case on code that was already right, so each is shown to bite by
its mutation:

- **Shut**: a tap on a tile outside the only way picks it and sends nothing, and with a tile picked
  the one-way tap is off; only that way's tiles are lit (`is-advised`).
- **Draughts**: a forced double take (`DRAUGHTS_FORCED_JUMPS`, ten moves to a position where the
  only move is 21–14–7) is sent whole from its middle landing, with both men marked as being taken;
  a tap on another man or an empty square sends nothing.
- **Yacht**: a die pressed, or Roll again, while "Cross out?" asks only takes the question away,
  and a new roll from the server clears it.
- **Chess and Backgammon**: a tap anywhere but the only move's piece, square or checker sends
  nothing.
- **Not your turn**: watching the other side's only move in Chess or Draughts preselects nothing.
- **Hints off**: Chess lights only the forced square; Backgammon lights the bar, and both points
  of a forced turn that starts on the board (`BACKGAMMON_FORCED_POINTS`, seed 50 after 21 turns and
  a 5–6: only 22→17, hitting, and 8→2).
- **Alone**: Backgammon's forced roll against the computer stays step by step, with Undo.
- **At a call's table**: Chess's g7 is picked and one tap on g6 acts `g7g6`; Draughts acts
  `[10,17]`.

Each new fixture was perturbed once (the draughts fixture's last move dropped; the dice made 4–6)
and its case failed, then put back. `matchTurns.hook.test.tsx` has 104 cases (89 before),
`forced.test.ts` 16 (14) and `words.test.ts` 15 (14): 173 with the rest of `src/lab/matches`.

**Mutations (9:11–9:16 AM EST), all 26 red.** Each put one mistake back, ran the 173, and wrote
the file back (`md5sum -c` passed for every file touched). The four on Backgammon's line were run
again on its final order, 9:27–9:28 AM, and each failed the same case:

| Mutation                                                                      | Red    |
| ----------------------------------------------------------------------------- | ------ |
| Shut: a tap on any tile sends the only way                                    | 1      |
| Shut: the only way stays on with a tile picked; nothing lit `is-advised`      | 1 each |
| Draughts: a forced take sent as its first jump only                           | 1      |
| Draughts: the jumped men not marked                                           | 2      |
| Yacht: a die, or Roll again, ignores the question; a new roll keeps it        | 1 each |
| Chess, Draughts, Backgammon: the forced move plays from a tap anywhere        | 1 each |
| Chess, Draughts: the preselect shown on the other side's turn                 | 1 each |
| Chess, Backgammon's points and bar: lit only with hints on                    | 1 each |
| Chess, Draughts: no preselect at a call's table                               | 1 each |
| Backgammon: the forced turn used alone, where nothing is sent                 | 1      |
| Sea battle: no `undoFocus`; it names the dock's first control, not the ship   | 1 each |
| The chosen line put back; Backgammon's line put back                          | 5, 1   |
| Backgammon's line not redrawn on `sending`; a lost send read as a chosen turn | 1 each |
| Backgammon: sending asked after a held move (9:23 AM)                         | 1      |

**In a browser (9:17–9:20 and 9:24 AM EST)**, the harness above against this branch's dev server,
at 375 (mobile preset, touch), 820 (5,313 characters of coarse rules injected) and 1440, every
width alike:

- **Sea battle**: one shot posted nothing; the bar read "Your move is chosen and not sent yet." and
  the toy "…fire it, or move your ships first." beside "Fire and keep this fleet" / "Move my
  ships". "Move my ships" by Enter put the focus on "Battleship · 4" in the dock (the ship picked
  before the shot), the next Enter stayed in the match (`#lab?demo=seabattle&match=m1`, the bar
  there, nothing posted), and a pointer press did the same. Fire then made one POST at seq 5, the
  shot and all five ships.
- **Backgammon**: a chosen turn read "Your turn is played: Play this turn sends it, …" beside Play
  this turn; pressing it posted once and read "Your turn is on its way, …". A lost send read "Not
  sent yet: send it again, …" beside Send again, which posted the same move. A forced roll on one
  tap of the bar posted `[[-1,18],[-1,20]]` and read "Your turn is on its way, …" where it had read
  "Josh played 3–2. Josh to play." before the last fix (9:17–9:20).
- **Pool** and a **Yacht** send that never arrived show the new chosen line beside their own
  buttons.
- **`mobileAudit`** named a planted 16×16 button and 600 px child in all 15 audited states, then
  reported 0 of everything, examining 164 to 375 controls, except Backgammon at 375, where
  `tooSmall` names the 24 points (24×134) as before.

The dated records above (§4, and §8's browser check of 1 Dec) quote the old chosen line because
that is what was on screen then.

Left, with the verifiers' evidence, because each is on main and not 3B's:

- **The floating match chat takes the clicks it is drawn over** ("Found in passing" above). Swept
  on main from 700 to 1440 px: up to 16 of Yacht's 20 controls, and Sea battle's cells, Go,
  Chess, Draughts and Backgammon's points, are covered at some scroll position. (4 Dec: fixed for
  an idle chat, all but under its compose row, which is left as the residual with a proposal;
  `2026-12-04-lab-chat-taps-through.md`. 10 Dec: the two counts are of different sets. That file
  counts Yacht's 18 enabled board controls, with the match bar's three buttons apart, and has 16
  of the 18 under the chat at 700, re-measured since; the "20" came from a sweep of 3 Dec whose
  build was lost before it said what it counted, so the 4 Dec figures are the ones to use.)
- **A press that removes or disables itself hands the focus to the chat field at 375 and to "←
  Back to playing alone" from 700 px**, where the next Enter leaves the match: measured for Ten
  thousand, Yacht, Shut, Rock paper scissors, Codebreaker, later Sea battle shots and Shadow box,
  and main does the same after its proposing press and after Send. The fix is the one above, a
  `data-focus-next` naming the next control on each such press, as Shut's already does; it is
  every self-disabling press in the Lab rather than this step's. (Sea battle's **first** shot was
  missing from this list because it is not main's: main kept the focus in the toy, and 3B lost it
  there twice. Fixed in the next section.) (11 Dec: fixed, and not by a hint on each press. The
  rescue went back up from the board into the match bar, which every match toy draws above it, and
  took its last control: Back, or at 375 the chat's field, which sits in the bar there. The bar is
  now set aside from the rescue's own choice (`data-focus-aside`) and its status line is where the
  focus rests when nothing in the toy is left to press (`data-focus-rest`): 72 of 72 presses stayed
  in the match in Chromium where main kept 0 of 72; `2026-12-11-lab-focus-stays-in-match.md`.)
- **Backgammon's points are 23.95 px wide at 375**, under the 24 px floor (§2, and above).
- **Preview fixture strings ship in the index chunk** (`preview-me`), on main's build as on this
  one; `src/dev` is untouched here.
- **Shut lets you pick a tile that cannot reach the total** (a 5 when the total is 9), which the
  player then has to unpick: the same toggle as main's.

### The recheck's finding, fixed (3 Dec 2026, 10:37–11:12 AM EST)

The recheck of `a6deda8a` passed both of the fixes above and found one more defect of 3B's own,
and measuring it found its sibling. Both are Sea battle's first shot by the keyboard, and both
are the same mechanism as "Move my ships": 3B holds the fleet still while the first shot waits
and while it flies (`arranging` is false then), so the dock and Shuffle are hidden and my sea's
squares are disabled, and their sea is disabled too because the move is no longer yours to make.
With nothing usable left in the toy, `focusRescue.ts` went on past it.

- **The shot itself.** C3 by Enter put the focus on "Chat with Josh: your line" at 375 and on "←
  Back to playing alone" at 820 and 1440, where the next Enter left the match and threw the shot
  away; a mouse click on C3 at 1440 did the same. Main kept the focus in the toy ("A1, not shot
  at", my sea). Their sea's squares now carry a `data-focus-next` while the first shot is to be
  fired: **Move my ships**, the answer a repeated key does no harm with, as Go's "Pass…" names
  Keep playing; Fire and keep this fleet is one Shift+Tab back. And when the match rather than the
  shot takes their sea away (Josh resigns with the focus on C3), the status line, which says so:
  named alone, Move my ships left the focus on the page. MatchSend's Undo carries a `match-undo`
  class for the selector.
- **Fire.** "Fire and keep this fleet" by Enter, the shot on its way, put the focus in the same
  two places, and at 820 and 1440 the next Enter left the match with the shot in flight. Main's
  "Send move" handed it to "↕ Down" in the dock, which main still showed. MatchSend takes
  `sendFocus` beside `undoFocus`, and Sea battle's first shot names the status line, which reads
  "Sending your move…" and does nothing with Enter or Space. Later shots and every other toy's
  Send keep the rescue's own choice, which is main's (below). (11 Dec: that choice is the status
  line too now, whenever nothing in the toy is left to press; `2026-12-11-lab-focus-stays-in-match.md`.)

Three cases in `matchTurns.hook.test.tsx`, run with the rescue mounted, were written first and
failed: the shot's at 10:37:06 with the focus on "← Back to playing alone" where Move my ships
was expected, the resigned match's with the focus on my sea's A1 where the line was expected
(main's behaviour, kept until the hint needed a fallback), and Fire's at 10:46:47 with the focus on
"← Back to playing alone" where "Sending your move…" was expected. `matchTurns.hook.test.tsx` has
107 cases now, 176 with the rest of `src/lab/matches`.

**Mutations (10:38–10:50 AM EST), all 12 red**, each run against the 176 and the file written back
(`md5sum -c` passed for both files touched):

| Mutation                                                                      | Red    |
| ----------------------------------------------------------------------------- | ------ |
| Their sea names nothing (the fix undone); the cells drop the attribute        | 2 each |
| The hint on later shots instead of the first                                  | 2      |
| The shot names Fire (`.match-send button`), as the recheck suggested          | 1      |
| The line fallback dropped; the fallback names the toy's own line (`.sb-said`) | 1 each |
| Undo loses `match-undo`                                                       | 1      |
| Fire names nothing (undone); MatchSend's Send drops the attribute             | 1 each |
| Fire's hint on later shots; Fire names the hidden dock; the two hints swapped | 1 each |

Naming Fire instead was rejected for the reason Go's pass gives: a second Enter, or a held key,
would fire and fix the fleet before the question had been read. The recheck's own 72 (the
builder's 28, the verifiers' 29, the first round's 7 and its 8) were run again on this code,
11:01–11:12 AM: 71 red. Its O3, re-anchored on Send's new attribute, is red now; O7, which drops
the dock's-first-control fallback that a fresh match never reaches, stays green as it did.

**In a browser (10:41–10:53 AM EST)**, the harness above against this branch's dev server and
main's (`082e2112`), at 375 (mobile preset, touch), 820 (5,313 characters of coarse rules
injected) and 1440, every width alike:

- C3 by Enter: nothing posted, the focus on Move my ships with its 2 px ring, in view and not
  drawn over at its centre, which is what was measured (its right end was not: Back to top covered
  up to 13% of it at 375, Round 3 below); the same key again put it on "Carrier · 5" in the dock
  with the shot taken back and Shuffle there, and a third stayed (`#lab?demo=seabattle&match=m1`,
  the bar there, 0 posts). C3 by tap or click put the focus on Move my ships without a ring, and
  the next Enter did the same.
- Shift+Tab to Fire and Enter: one POST, the shot at 22 with all five ships, the focus on the bar's
  "Sending your move…" with its ring, and the next Enter stayed in the match with 1 post. Answered
  by the toy's own rules, the shot landed (a hit, so "Your move." again) with the focus still on
  the line. Lost on the way: the alert, "Send again" / "Move my ships", the focus on the line;
  Enter there posted nothing, and Send again by Enter posted the same move once more.
- Josh resigning with the focus on C3: the focus on "🏆 Josh resigned. You win." with its ring;
  Enter and Space posted nothing and left the hash alone. Space scrolled the page, as it does on any
  text, so the line went out of view at 375.
- `mobileAudit` named a planted 16×16 button and 600 px child in all six audited states, then
  reported 0 of everything, examining 360 to 369 controls.

### Round 3 (3 Dec 2026, 12:09 PM–1:47 PM EST)

**Main merged in first.** Step 4, a friend's Bike trials ghost on a call (#517), reached main as
`b49ba74b` at 12:07 PM, after this branch's `217c9c5a`. The merge, `0a939551`, conflicted nowhere:
its tree is exactly the one `git merge-tree --write-tree 217c9c5a b49ba74b` writes. The one file
both sides touched is `lab.css`: main's three ghost-legend rules came in after `.trials-gas`, and
3B's `.yt-box.is-asking` stayed where it was, some 6,350 lines further down.
`git diff 082e2112 0a939551 -- src/gpu/lab.css` is exactly main's 33 lines and 3B's 8. Every other
file belonged to one side alone. Typecheck and the full suite (489 files, 7,950 passed, 6 skipped)
were green on the merge, 12:10–12:13 PM.

**Back to top drew over Move my ships.** 3A stopped a _said_ corner 56 px short of the arrow below
820 px (§3) and left a corner of buttons full width, because Send and Undo sit on the left. 3B's
Sea battle first shot puts "Fire and keep this fleet" and "Move my ships" in that corner, and the
pair ends at x 332, inside the arrow's column from 320 to 390.

Measured 1:09–1:37 PM with the harness above against two dev servers, this branch with the change
and the merge without it. `elementFromPoint` every 2 px over each button and each sentence, at
every scroll position 4 px apart from the top of the page to the bottom (the arrow counted only
past the 200 px where it appears), the worst position reported. Then the last button was tapped at
that position: at the centre of its covered points if it had any, else 6 px in from its right end,
with a capture listener on the document saying what the click reached. 320 to 430 are the mobile
preset with touch, 600 to 820 a mouse with the coarse rules injected by hand, and 1440 a mouse.

| Width         | Arrow over Move my ships, before | A tap on the covered end, before                | After                 |
| ------------- | -------------------------------- | ----------------------------------------------- | --------------------- |
| 320           | 29.3%                            | Back to top: the page went from y 2,856 to 15   | 0, the pair in 2 rows |
| 360           | 26%                              | Back to top: y 2,948 to 14                      | 0, 2 rows             |
| 375           | 13%                              | Back to top: y 2,948 to 20                      | 0, 2 rows             |
| 390           | 1.4%                             | Back to top, from the 2 px strip: y 2,928 to 14 | 0, 2 rows             |
| 414           | 0                                | on the button, which took the shot back         | 0, 2 rows             |
| 430, 600, 699 | 0                                | on the button                                   | 0, 1 row              |

Each tap that reached the arrow posted nothing and left the shot asking. The recheck's 21%, 10%
and 1% at 360, 375 and 390 came from its own sweep; these are this sweep's worst positions.

The same sweep, from y 0 where the chat is already on screen, found the floating chat doing the
same to the same button at its own edge:

| Width         | Chat over Move my ships, before | A tap on the covered end, before | After     |
| ------------- | ------------------------------- | -------------------------------- | --------- |
| 700           | 23%                             | in the chat                      | 0, 2 rows |
| 710           | 9.8%                            | in the chat                      | 0, 2 rows |
| 720           | 3.3%                            | in the chat                      | 0, 2 rows |
| 730           | 0                               | on the button                    | 0, 2 rows |
| 768, 819, 820 | 0                               | on the button                    | 0, 1 row  |
| 1440          | 0                               | on the button                    | 0, 1 row  |

Resizing one page up from 730 2 px at a time, the pair is back on one row from 766.

Every other corner read 0 under the arrow and 0 under the chat at every width and every scroll
position, before and after, and a tap on the last button of each that has buttons landed on it:
Sea battle's lost send ("Send again" / "Move my ships" under its sentence), Backgammon's chosen and
lost, Pool's "Take the shot" / "Aim again", and Yacht's lost send and its 409 sentence.

The fix, in `lab.css`: below 820 every corner, said or not, is at most `100% - 56px` wide, and a
pair of buttons that does not fit wraps. While the chat floats, every corner is at most
`100vw - 22rem - 6rem` wide, where 3A gave that only to a said one. The recheck suggested renaming
`.match-send.is-said` to `.match-send` inside the media rule. Measured on the merge with that one
change (1:27–1:31 PM), it cleared Move my ships and gave every sentence the arrow back: the said
rule above it sets `max-width: 100%` and outranks a bare class, so a lost shot's sentence was
covered 15.3% at 320 and 360, 10.6% at 375, 8.9% at 390 and 8.3% at 414, and Yacht's 409 sentence
15.2%, 10.1% and 5.7% at 360, 375 and 390, where the merge reads 0. The rule names both selectors.

After the fix, at all 16 widths and in all seven states (112), nothing read above 0 under the
arrow or the chat. Fire and keep this fleet measured 170–173×44, Move my ships 123–126×44, and
every other button at least 96×44; no button and no sentence was clipped. A tap on the last
button's right end landed on it in all 96 states with buttons. `mobileAudit` named a planted 16×16
button and a 600 px child in all 112, then reported 0 clipped, spilling, wordless and inside out
everywhere, examining 164 to 369 controls, and two things that are not this change's:

- Backgammon's 24 points, 24×134, at 320 to 375 (§2 recorded them).
- At 320, 36 px sideways and 36 to 46 controls off the edge, the nav first, in every state before
  any move and on both servers: the Lab's match page lays out 356 × 904 there and the phone shows
  320 × 812 of it, while the site's home and contact pages are 320 wide. Hiding the match chat's
  form, or its input alone, brings the page back to 320. Main (`b49ba74b`) measures the same 356
  in Sea battle, Yacht, Backgammon and Pool matches (1:32–1:33 PM). Not changed here. It is also
  why a tap at 320 is placed through `visualViewport`'s offset: placed by layout coordinates, the
  first sweep's taps at 320 went 92 px low wherever the phone had panned that far, so 320 was swept
  again with the offset, 1:26–1:29 PM, and those are the figures above.

  **Fixed 11 Dec 2026** (`claude/lab-match-page-320`, measured 7:31–7:50 AM EST on main
  `5e113733`, after the floating chat of #526 and #539). The 356 was the chat's input.
  `.lab-chat-form input` had `min-width: 0` from the start, which lets it shrink in a box with a
  width of its own, the floating panel, but leaves its narrowest at its `size` attribute's twenty
  characters, 215 px. Below 700 px the chat sits in the match bar, and the bar, the toy's wrapper
  and `.lab` are grids with auto columns, as wide as that narrowest: chat 306, bar 332, page at
  least 356 at every width under it. Where nothing panned it still ran the bar past its own room,
  20 px at 360 and 5 at 375. `width: 0`, with a 96 px floor, takes the characters out (`lab.css`
  has why). Playwright at the mobile preset's geometry with touch, against a dev server each, main
  then the fix:
  - Sea battle, Yacht, Backgammon and Pool at 320, 340, 360 and 375. Main lays out 356 at 320
    and 340: 36 and 16 px sideways, 36 to 45 and 30 to 35 off the edge in `mobileAudit` (the nav
    first), 22 to 41 and 7 to 27 controls past the phone's edge, and at the four widths the bar
    60, 40, 20 and 5 px past `.lab`. The fix: the page is the phone's width at all four, the bar
    inside its room, `mobileAudit` 0 sideways, off the edge, spilling and clipped after naming a
    planted 16×16 button and a 600 px child. The chat's box is 155, 175, 195 and 210 px wide, a
    tap focuses it, and a 23-character line typed into it is there with its end in view.
  - Every match toy at 320. Main: all 38 the harness could stage lay out at 356 or wider
    (Hearts 377, Spades 358). The fix: 34 are 320 exactly. Ultimate (332), Hearts (358) and
    Spades (358) are as wide played alone, on main as well: their own boards, not this. Poker's
    room runs 11 px past its box, inside the card, with the page at 320. Code breaker and Shadow
    box were not staged (accepting needs a secret).
    - **Fixed 16 Dec 2026** (`claude/lab-toys-320`, measured 1:19–1:52 PM EST, main `cad70ea3`
      against the fix, Playwright at the mobile preset with touch). All five, alone and in a match,
      are the phone's width at 320 with nothing past its own box. Ultimate's 332 was its board:
      nine 26 px cells with their gaps and padding are 308 at their narrowest, so below 360 the
      board tightens round 24 px cells (25 at 320). Hearts' and Spades' 358 and Gin's 8 px were one
      cause: a fanned hand is (n − 1) slices and a face, 334 px for thirteen and 280 for Gin's ten,
      and `contain: inline-size` kept that from the grid without keeping the cards in the hand. A
      hand one row cannot hold takes two now, 7 over 6 (`src/gpu/Fan.tsx`, and the comment at
      `.ht-hand`). Poker's 11 px was the felt, 16 px a side round a 249 px board; 8 below 360. Two
      more turned up on the way: Hearts' match scores ran "(computer)" 37 px out of 60 px cells
      (two rows of two at 560 and under), and Spades' table was 1 px past once its hand fitted
      ("(partner)" is 57 px; the side seats give way). At 375 the thirteen-card hands had been
      7 px over too, and take two rows there as well; at 1440, and at 820 with the coarse rules
      injected, main and the fix lay all five out identically. `mobileAudit` never named Poker,
      for the reason in the last bullet here: `.lab` holds a hidden textarea and the chat's log.
      `src/gpu/fit320.test.tsx` holds the sizes from the sheet; whether a hand takes one row or two
      needs layout, so that half is Playwright's.
  - Unchanged, main against the fix: at 700, 820 with the coarse rules injected, and 1440, the
    floating chat's box, its idle pointer-events (none but the compose row's), what a press at the
    box, Send and the log reaches, and a typed line, all identical. Sea battle's first shot at 320
    to 390: Fire and keep this fleet 170×44 over Move my ships 123×44, none of either under the
    arrow, and a tap on Move my ships' right end landed on it. The other six states were not run.
  - Mutations: the old rule put back, red at 320 and 340 in all four (8 of 8); the floor kept
    without `width: 0`, red. Without the floor, green at 320, and the box went on shrinking: 75 px
    at 240, where the floor holds it at 96. It binds only below about 261 px (115 px of box at a
    folded phone's 280).
  - Why `mobileAudit`'s `spills` never named it: the chat's log scrolls on y, and a box that
    scrolls on one axis computes `overflow-x: auto` too, so `.lab`, 60 px past its own box at 320,
    held "a sideways scroller" and was excused. Not changed here.

Sea battle's focus flows ran again on the fixed CSS at 360, 375, 390 and 820, 1:34–1:36 PM, with
round 2's script: C3 by Enter put the focus on Move my ships with its ring, in view and on top at
its centre, now on a second row at 414 and below; the key again put it on "Carrier · 5" with Shuffle
back, and a third stayed; Fire by the keys posted once (C3, five ships) with the focus on "Sending
your move…"; lost, on the line, and Send again posted the same move; answered, on "Your move."; C3
by tap put it on Move my ships without a ring; a resign under the aim, on the line saying so. Each
as round 2 read at 375 and 820, with 0 page errors. No unit test can hold any of the layout,
because happy-dom lays nothing out and the repository has no browser tests, so the before sweep is
the red run for this half.

**Two test gaps closed.** Two of the recheck's mutations stayed green:

- X4: MatchSend's Send names the status line for every toy.
- X6: every Sea battle shot carries the first shot's hint.

Four cases in `matchTurns.hook.test.tsx` close them:

- **The corner, asked directly.** When a toy names nothing, Send and Undo carry no
  `data-focus-next`, whether chosen, sending, lost, or in a toy's own words. When it names `.a`
  and `.b`, they carry those.
- **A later Sea battle shot.** Neither sea carries the attribute. C3 by the keys sends once, and
  the rescue makes its own choice: in the Tab order, not the line. (11 Dec: its own choice is the
  line now, so the case asserts the line, and only the attribute check tells a hint apart.)
- **A later shot's lost send.** Send again and Undo name nothing.
- **Backgammon's Play this turn by the keys.** It carries no attribute, sends once, and leaves the
  focus to the rescue's choice, not the line.

The file has 111 cases now, 180 with the rest of `src/lab/matches`.

**Mutations (1:05–1:07 PM EST)**, in a scratch worktree at the merge with the new test file. Each
ran against the new file with the rest of `src/lab/matches`, and against `217c9c5a`'s, which
passed 176 of 176 every time. The source was written back after each, and `git status` showed the
test file alone changed:

| Mutation                                                 | New file |
| -------------------------------------------------------- | -------- |
| X4: Send names the line when a toy names nothing         | 3 red    |
| X4b: Undo names the line when a toy names nothing        | 2 red    |
| X6: their sea names the first shot's hint on every shot  | 1 red    |
| X6b: Fire's hint (the line) on every shot's Send         | 1 red    |
| X6c: Move my ships' hint (the ship) on every shot's Undo | 1 red    |

With the attribute checks taken out of the two focus cases, their behavioural halves alone went
red under X4 and X6: the focus landed on the line (1:07 PM). (11 Dec: X6's no longer would,
because the line is where the rescue now rests a later shot's focus by itself; Backgammon's case,
whose focus goes to Walnut, still catches X4 by behaviour.)

**Gates (1:41–1:47 PM EST), on the tree committed here.** `npm run typecheck` passed
(1:41:00–1:41:47). `npm run lint` reported 0 problems (1:41:47–1:42:18). `npm run test` passed 489
files, 7,954 tests with 6 skipped: the merge's 7,950 and the four new cases (1:42:25–1:46:06).
`npm run build` passed (1:46:08–1:47:08).

## For Evan — defaults

None of these blocks, and each can be overturned in a line. 1–7 are 3A's (30 Nov, and 5–7 from its
rechecks on 3 Dec); 8–15 are 3B's (1 and 3 Dec, §8). 3B's own list restated 1 to 4, which are not listed
twice.

1. **Pool keeps its confirm**, for good: "Take the shot / Aim again".
2. **Backgammon keeps "Play this turn"** unless the roll is forced, which 3B sends on one tap.
3. **Go's ending pass asks once**: "Pass…", then "Yes, pass and count" or "Keep playing".
4. **Putt sends on release** (3B), as it already does on the call's table.
5. **When the match or the table takes Go's question away, the focus goes to the status line**
   (3 Dec): it says what happened, and Enter or Space there does nothing, where every button it
   might have gone to (Rematch, Against the computer, a plain Pass, Stand up) acted on the next
   key. "Pass…" names the line too, after Keep playing, so the focus never waits on the page.
6. **A "Pass…" that a new game turns into a plain Pass keeps the focus** (3 Dec): Keep playing
   pressed, then the friend starts a new game with you to play; the next key passes once in the
   new game, which cannot end it. Moving the focus off a control nobody took away would be the
   bigger surprise.
7. **A click on a match's status line gives the toy its keys** (3 Dec), as a click on any of its
   buttons does, because the line can hold the focus now. New for Codebreaker and Twenty-one, where
   before 3A that click put the focus outside the toy; Shadow box's wrapper took it, so it is
   unchanged there (§4c).
8. **A Yacht box that would score 0 asks once, in place** (3B, 1 Dec): it reads "Cross out?", a
   second press on it crosses it out, and any other press only takes the question away.
9. **Bowling sends on release too, and neither it nor Putt has an Undo** (3B, 1 Dec): a lost send
   keeps the throw for Send again.
10. **Sea battle's first shot keeps its confirm** (3B, 1 Dec), because it fixes the fleet: "Fire and
    keep this fleet" / "Move my ships". Every later shot goes on the tap.
11. **The forced-move preselect shows alone and at a call's table too** (3B, 1 Dec), not only in a
    match: the only move's piece picked and its square or path lit, played by the player's own tap.
12. **"Move my ships" hands the focus to the ship being moved** (3B, 3 Dec), the one picked in the
    dock, else the dock's first control, so the next key moves ships rather than leaving.
13. **A chosen move's line names no button** (3B, 3 Dec): "Your move is chosen and not sent yet.",
    because Play this turn, Fire and keep this fleet and Take the shot each say what they do.
14. **Sea battle's first shot by the keys hands the focus to Move my ships** (3B, 3 Dec), the answer
    a repeated key does no harm with, as Go's "Pass…" hands it to Keep playing; Fire is one
    Shift+Tab back, and hands the focus to the status line while the shot flies.
15. **Below 820 px every match corner stops 56 px short of its room's right edge** (3B, 3 Dec),
    and while the chat floats every corner stops short of the chat. A pair of buttons that does not
    fit wraps: Fire and keep this fleet and Move my ships take two rows from 320 to 418 and from 700
    to 764, rather than sit under Back to top or the chat.
