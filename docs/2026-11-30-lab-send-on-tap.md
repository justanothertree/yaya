# Lab matches by turns: a move goes on the tap that makes it (step 3A)

Evan's plan, step 3: _"Single-move games: when a turn has exactly one legal move, or the move is
unambiguous, send it on tap with no separate Send button; keep Send only where a confirm really
matters."_

This file is the record of step 3A: what changed, what it was measured against, what was checked
in a browser and what only by tests, and what step 3B still has to do. Nothing here touches the
server, the SQL, `lab-move`, the realtime messages or what leaves the machine.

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
  (`matchTurns.hook.test.tsx`, "Draughts: a take").
- Backgammon, seed 5 of the random play: seat 0 to play 6-4 from the bar, where the two orders
  end in the same place (`BACKGAMMON_FORCED` in `useLabMatch.hook.test.ts`, H7).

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
  'sending' reads "Sending your move…". The corner after the board shows Send and Undo only for a
  chosen move or after a send that did not arrive, and shows a refusal itself (`is-said`, sticky at
  every width, said once as one alert). On a `tap` toy it is empty until something goes wrong.
- **Go's game-ending pass asks once**, at the call's table and in a match: straight after the other
  side's pass the button reads "Pass…", then "Yes, pass and count" or "Keep playing". Any point
  tapped meanwhile takes the question away. Every other pass goes on the press. By the keyboard,
  "Pass…" hands the focus to "Keep playing" and that hands it back (`data-focus-next`), so the
  same key pressed twice asks and then keeps playing. The question's sentence ("They passed:
  passing too ends the game…") lasts exactly as long as the question, and when the match or the
  table takes the question away under an answer or under "Pass…" itself, the focus goes to the
  status line saying what happened (§4b, §4c).
- **The copy**: every comment and sentence that said a flipped toy's move "waits for Send" now says
  it goes. What still says Send belongs to a `confirm` toy, where it is still true.
- **Back to top no longer covers the corner's sentence on a phone** (`lab.css`). The arrow is lifted
  to exactly the height the corner sticks at, and z-index 30 is above the corner's 2. Send and Undo
  sit on the left and never met it, but a sentence runs the full width. Measured at 375 before the
  fix, the arrow covered 291 px² of "…this is the board now." and 250 px² of a 403's sentence. After
  it, 0 at 375, 600, 700, 820 and 1440. A said corner below 820 now stops 56 px short of the right.
- **Nor does the match's chat, which floats bottom-right from 700px up.** While it floats, a said
  corner is at most `100vw - 22rem - 6rem` wide: the chat's own width in the same fluid rem, and
  the page's gutter, the chat's and some air.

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
  Ann's, so the question rightly stays: measured for both seats). A rule's note from before the
  question ("That point is taken.") is cleared by the press that asks, so it cannot come back when
  the question goes.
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
  went on to App's section arrows and left the Lab (`#contact`). With the line not focusable (as on
  main), the same click focused the wrapper and all three keys were the toy's: 5 blocks, the cursor
  to column 4. After: the click focuses the line and all three keys are the toy's, at 375, 820 and
  1440 (the grid drawn at 1440: 5 blocks, the cursor to column 4), the hash unchanged. The handler
  now ignores a key only when its target is inside a control (a button, a field or a link), so a
  control's keys are its own and every other key in the box is the box's.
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
- Backgammon's `only` (H7): no tap passes it until 3B.
- A `perform` toy's kept move with no Undo (H8): Curling and Darts send through `commit`, which
  drops a failed move, so no toy reaches this through `play` until Bowling and Putt do in 3B.
- A 400 refusal: the browser drove 409 and 403; the hook treats every non-zero status the same way.
- From the per-toy file only: Hex's Swap press, Chess's promotion picker, Morris's mill and then the
  man taken, Draughts' take and its man-then-landing, Fox and Halma, and all three Fences cases (a
  step, a fence by touch on the second tap, a fence by mouse on one click).
- What a screen reader says. The browser saw the `aria-live` line and the `role="alert"`; no
  assistive technology was run.
- Firefox and Safari: not measured. Nothing here touches audio or canvas timing.

## 6. Left for 3B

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

## For Evan — defaults, 30 Nov 2026

None of these blocks, and each can be overturned in a line:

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
   on main that click put the focus outside the toy; Shadow box's wrapper took it, so it is
   unchanged there (§4c).
