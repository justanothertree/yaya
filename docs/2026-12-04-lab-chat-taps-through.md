# The floating match chat lets taps through when it is idle (4 Dec 2026)

A Lab match by turns has a chat (`src/lab/matches/ChatHud.tsx`, styled in `src/gpu/lab.css` under
"a match's chat by turns"). From 700 px up it is portalled to `<body>` and floats fixed in the
bottom-right corner, 22rem wide, z-index 55, faded to 0.45 over a transparent background while
nothing is happening, and fully shown while `.is-live` (6 s after a line arrives or you type),
`:hover` or `:focus-within`. This file is the record of making an idle one stop taking the taps
meant for the toy under it. Nothing here touches the server, the SQL, `lab-move`, the realtime
messages or what leaves the machine. Round 1 (§1–§9) is CSS and two comments; round 2 (§10, on
Evan's answers of 10 Dec) changes `ChatHud.tsx`, adds `useAfterPress.ts` and one CSS condition.
(11 Dec, §11: a mouse no longer holds it by `:hover`, which a mouse that never moved can be given,
but by `.is-pointed`, set by a mouse moving in the compose row.)

## 1. The defect

Faded, the idle panel was still a hit target over its whole box, about 360 × 180 px. A tap or click
on the toy under it landed in the chat's log, its padding or its input, and the toy did nothing.
`docs/2026-11-30-lab-send-on-tap.md` found it in passing ("The floating match chat takes the clicks
it is drawn over"), and it matters more since a Yacht box that would score 0 asks "Cross out?" in
place: the second press has to land where the first did.

Measured on main (`44f12228`), 4 Dec, 4:19–4:22 PM and again 4:37–4:39 PM EST with identical
results: at 700 px, 16 of Yacht's 18 board controls, 49 of Sea battle's 99 open cells, 37 of Go's
86 controls, 33 of Chess's 70, 18 of Draughts' 39 and 19 of Backgammon's 34 were under the chat at
some scroll position; the box that scores a yacht was under it at 51–54 of the 78–94 positions it
is on screen at every width from 700 to 1440; and "← Back to playing alone" at 52–54 positions
from 700 to 820. A click at a covered point reached the chat in all 20 cases tried and the toy did
nothing (§4).

## 2. How it was measured

Playwright's Chromium 158 against this branch's own dev server, with `VITE_SUPABASE_URL` pointed at
127.0.0.1:59998, where nothing listens. Every request to it was answered by `page.route` and
anything else aborted, so nothing left the machine. `lab_match_get`, `lab_match_lines`,
`lab_match_say` and `lab-move` were answered by a double in the page that plays every move through
`supabase/functions/lab-move/core.ts`'s own `decide`, so each board is one the server would have
made: the friend accepts (bringing a fleet in Sea battle), the server rolls (Yacht, Backgammon), and
Sea battle is at a later shot, my first with my fleet and their reply already played. Staging is
seeded, so the before and after runs see the same boards. Three lines of chat were read at open.

- **Widths**: 700 × 900, 768 × 1024, 820 × 1180 with the `(pointer: coarse)` rules injected by hand
  (CLAUDE.md §6), 1024 × 768 and 1440 × 900, with a mouse. 375 is the mobile preset
  (`isMobile`, touch, 375 × 812). Touch behaviour at 820 used Playwright's `hasTouch`, which in
  this Chromium makes `(pointer: coarse)` true and `(hover: hover)` false on its own (measured).
- **Idle**: no line for over 6 s (waited for `.is-live` to go), the pointer at (2, 300), nothing
  focused, then 400 ms more.
- **The sweep**: every scroll position 4 px apart, and at each, `elementFromPoint` every 4 px over
  every enabled control of the toy's room (`disabled` and `aria-disabled="true"` excluded): how much
  of it is under the chat, and at how many positions. Board controls are the room's own; the match
  bar's three buttons are counted apart. Only points inside the chat's rectangle are asked; on
  Yacht at 1440 that was 50,160 calls against 589,914 for every point, with identical results per
  control.
- **The click**: for each toy and width with something covered, the board control with the most of
  it under the chat outside the compose row, at its worst position, clicked at the covered point
  nearest its centre with a real mouse; and a second click at a point under the compose row.

## 3. The change (`src/gpu/lab.css`)

While the floating chat is idle, only its compose row takes the pointer:

```css
@media (hover: hover) {
  .lab-chat.is-floating:not(.is-live, :hover, :focus-within) {
    pointer-events: none;
  }
}
@media (hover: none) {
  .lab-chat.is-floating:not(.is-live, :focus-within) {
    pointer-events: none;
  }
}
.lab-chat.is-floating .lab-chat-form {
  pointer-events: auto;
}
```

and the solid look that `:hover` gives moved into `@media (hover: hover)` beside it, so the panel
is never drawn solid without taking the tap, nor a target while faded, apart from the
quarter-second fade each way (opacity is transitioned and `pointer-events` is not: a panel woken by
a line is a target at once while still at 0.45, and one going back to sleep lets taps through at
once while still opaque).

- A mouse on the compose row makes the whole section `:hover` (hover belongs to the element hit and
  every ancestor), which keeps the log and the padding live under the pointer until it leaves.
  (11 Dec: `.is-pointed` in place of `:hover`, because Chromium gave `:hover` to a mouse that had
  not moved and it kept the panel a target with no end; §11.)
- Tab or a tap into the box makes it `:focus-within`; a line arriving makes it `.is-live` for 6 s
  (10 Dec: a friend's line only, and a line you send now rests it; §10).
  Either way the whole panel is solid and a target, as before.
- **Hover wakes it only where a pointer can hover.** A phone or tablet keeps `:hover` on what was
  tapped last, so a panel woken by hover there would stay solid and keep the taps meant for the toy
  under it until a tap somewhere else. With `:hover` forced on the panel through DevTools at 820
  with touch (Playwright's own touch drops `:hover` within 500 ms, so it cannot show this), this
  change's first version (one rule, hover counted everywhere) took two taps on a die under the log,
  both in the log, the die unchanged; this one let both through to the die.
- `ChatHud.tsx` is unchanged apart from its header comment (in round 1; round 2 changes it, §10).
  Below 700 px the chat is in the page and
  none of this applies.

## 4. Before and after

4 Dec, before on main 4:37–4:39 PM EST, after on this branch 4:39–4:42 PM. "Control-positions"
counts every (board control, scroll position) pair where the control is on screen; the last column
is how many scroll positions have any board control under the chat, and the most at once.

| Toy        | Width | Under it at some position | Control-positions covered       | Most for one control | Positions with any (most at once) |
| ---------- | ----- | ------------------------- | ------------------------------- | -------------------- | --------------------------------- |
| Yacht      | 700   | 16 → 16 of 18             | 832 → 277 of 3,264 (25 → 8%)    | 56 → 21              | 213 (6) → 172 (4) of 255          |
| Yacht      | 768   | 16 → 16 of 18             | 834 → 278 of 3,380 (25 → 8%)    | 56 → 21              | 214 (6) → 171 (4) of 257          |
| Yacht      | 820   | 15 → 15 of 18             | 794 → 269 of 3,132 (25 → 9%)    | 57 → 22              | 218 (5) → 176 (3) of 244          |
| Yacht      | 1024  | 12 → 12 of 18             | 630 → 200 of 2,980 (21 → 7%)    | 53 → 17              | 181 (5) → 145 (2) of 212          |
| Yacht      | 1440  | 12 → 12 of 18             | 648 → 204 of 3,086 (21 → 7%)    | 54 → 17              | 186 (5) → 149 (2) of 219          |
| Sea battle | 700   | 49 → 39 of 99             | 2,557 → 726 of 21,678 (12 → 3%) | 53 → 19              | 150 (25) → 116 (8) of 278         |
| Go 9×9     | 700   | 37 → 37 of 86             | 2,068 → 786 of 15,709 (13 → 5%) | 56 → 22              | 182 (20) → 146 (8) of 277         |
| Go 9×9     | 768   | 28 → 28 of 86             | 1,564 → 602 of 15,543 (10 → 4%) | 56 → 22              | 182 (15) → 145 (6) of 275         |
| Go 9×9     | 820   | 19 → 19 of 86             | 1,085 → 414 of 14,259 (8 → 3%)  | 58 → 22              | 183 (10) → 147 (4) of 260         |
| Chess      | 700   | 33 → 33 of 70             | 1,908 → 769 of 13,425 (14 → 6%) | 58 → 24              | 204 (16) → 144 (8) of 253         |
| Chess      | 768   | 25 → 25 of 70             | 1,450 → 581 of 13,408 (11 → 4%) | 59 → 24              | 205 (12) → 144 (6) of 251         |
| Chess      | 820   | 17 → 17 of 70             | 1,001 → 406 of 11,539 (9 → 4%)  | 60 → 25              | 193 (10) → 145 (4) of 224         |
| Draughts   | 700   | 18 → 18 of 39             | 1,030 → 410 of 6,913 (15 → 6%)  | 58 → 24              | 192 (8) → 143 (4) of 244          |
| Draughts   | 768   | 14 → 14 of 39             | 805 → 315 of 6,878 (12 → 5%)    | 59 → 24              | 192 (6) → 143 (3) of 243          |
| Draughts   | 820   | 9 → 9 of 39               | 527 → 212 of 6,289 (8 → 3%)     | 60 → 25              | 193 (5) → 145 (2) of 227          |
| Draughts   | 1024  | 1 → 1 of 39               | 53 → 17 of 6,073 (1 → 0.3%)     | 53 → 17              | 53 (1) → 17 (1) of 224            |
| Backgammon | 700   | 19 → 16 of 34             | 1,482 → 719 of 6,745 (22 → 11%) | 132 → 98             | 174 (16) → 126 (8) of 243         |
| Backgammon | 768   | 15 → 13 of 34             | 1,225 → 601 of 6,711 (18 → 9%)  | 133 → 97             | 164 (14) → 114 (7) of 242         |
| Backgammon | 820   | 11 → 11 of 34             | 903 → 518 of 6,180 (15 → 8%)    | 133 → 98             | 164 (10) → 116 (6) of 227         |
| Backgammon | 1024  | 3 → 1 of 34               | 293 → 98 of 5,942 (5 → 2%)      | 133 → 98             | 133 (3) → 98 (1) of 220           |

Every other row reads 0 before and after: Sea battle from 768 up (its seas sit left of the chat),
Go and Chess at 1024 and 1440, Draughts and Backgammon at 1440. Backgammon's 98 is its borne-off
tray, a tall control the row crosses for 98 positions.

- **The yacht box**: under the chat at 51 → 16 of 92 positions on screen at 700, 51 → 16 of 94 at
  768, 52 → 18 of 78 at 820, 53 → 16 of 80 at 1024 and 54 → 17 of 83 at 1440.
- **"← Back to playing alone"**: 52–54 → 17–19 of 188–290 positions at 700–820; never at 1024 or 1440. The bar's other buttons were never under it.
- **After equals before's compose row, exactly.** For all 30 toy-and-width pairs, every control's
  covered count after is the count of positions at which the compose row alone covered it before.

**The clicks.** At the worst point outside the compose row, all 20 clicks on main reached the chat
(`div.lab-chat-log` 18 times, the section's padding twice), the control was unchanged and nothing
was posted. On this branch the same 20 clicks, same scroll position and point, reached the
control: Yacht's die kept at 700, 768 and 820, its threes and ones scored at 1024 and 1440 (one
`lab-move` each, `{box:'threes'}` and `{box:'ones'}`), Sea battle's A7 fired at 700
(`{at:6}`, seq 3 → 4), a stone on Go's G9, H9 and J7 (moves 6, 7 and 26), a square picked in
Chess (f8, g6, h7) and Draughts (f8, g7, h4), Backgammon's points 5 and 21 and its borne-off tray
picked, and Draughts' "Show which pieces can move" and Backgammon's "Mint and berry" pressed. At
the compose-row point, the click focused the chat's box on main and still does on this branch, the
toy unchanged both times: that is the residual (§7). The one exception is Draughts at 1024, whose
point was on the panel's padding by the row: on main it went to the section and focused nothing,
and now it reaches "Show which pieces can move".

## 5. Mutations

- **The rule reverted alone** (the three `pointer-events` rules out, the hover split of the solid
  look left in), 4:42–4:44 PM: every one of the 30 sweeps came back identical to main, per control
  and per scroll position, and all 20 clicks went back into the chat with the toy unchanged.
- **The compose row's own rule removed**: the mouse on the box hit the page's text under it
  (`p.match-who` at 1440, `p.lab-line` at 820), the panel stayed faded and none of the 81 and 75
  steps through it woke it; a tap on the box at 820 with touch landed on Yacht's table, and Send
  could not be tapped (0 lines sent). With nothing to point at or tap, the chat could only be
  reached with Tab.
- **The hover split removed** (`(hover: hover)` widened to every device, the lead's form): with
  `:hover` forced on the panel at 820 with touch, it read opaque and a target, and two taps on a
  die under the log both landed in the log; restored, the same two taps kept and un-kept the die.

## 6. The behaviours around it (4:45–4:49 PM EST, on the final CSS)

- **The mouse path, at 1440 and 820**: idle, the pointer over the log passed through to the page
  under it and the panel stayed faded. Onto the box: `:hover`, opaque, a target. Then up through
  the log 4 px at a time, left through the log and across the panel's padding (81 steps at 1440, 75
  at 820): `:hover` and a target at every step, no flicker. Out to the toy: faded and pass-through
  at once.
- **The log scrolls once woken** (24 lines, 1440): idle, a wheel over the log scrolled the page
  (300 → 100) and left the log at 414; pointed at through the box, the wheel moved the log
  (414 → 214, then 334) and not the page.
- **Keys, at 1440 and 820**: Tab from the last stop before the chat (LinkedIn) went to the box,
  which woke it. "hello there" and then "r1" (Yacht's own keys are R and 1–5) typed there went into
  the box and posted no move. Escape cleared the box and blurred it (focus on `<body>`); the panel
  stayed solid until its 6 s were out (5,996 and 6,004 ms after Escape) and then let taps through.
  Shift+Tab, Tab came back into the box.
- **A line arriving**: idle, the yacht box under the log was the hit; the friend's line made the
  panel live, opaque and a target, and a click there reached the log with nothing posted. It
  stayed live for 6,090 ms (6,052 with touch at 820), after which the same click scored the box.
- **A line arriving mid-press**: without one, a press of 191 ms on the box scored it (a 162 ms tap
  on the die at 820 with touch kept it). With a line arriving between press and release (211 ms),
  `pointerdown` was on the box, `pointerup` on the log, `click` on `<body>`, and nothing was sent.
  With touch at 820 (184 ms) the die got `pointerdown`, `pointerup` and `touchend`, since a touch's
  events stay with where it started, but the `click` went to the log and the die did not change.
  The press is lost, never misplaced. (10 Dec: the press is no longer lost, §10. And "never
  misplaced" was untrue the other way round, which round 1 did not try: a touch begun on the live
  log at 5.78 s and let go at 6.31 s, after the 6 s ran out, sent its click to the die under it and
  kept the die. That is fixed with it.)
- **A touch tablet** (820, touch, coarse, no hover): a tap on a die under the idle log toggled it.
  A tap on the box focused it and woke the panel; a swipe on the log then scrolled it (387 → 289)
  and not the page; "Good game so far" typed and Send tapped sent one `lab_match_say`, the line
  showed, the box cleared. Escape blurred it, and once the 6 s were out two taps on the die under
  the log both reached it. (10 Dec: after a send they reach it at once, §10.) A tap on the empty,
  disabled Send gives `:hover` for under 500 ms and now neither wakes the panel nor takes the next
  tap.
- **375, the mobile preset**: the chat is in the page, `position: static`, `pointer-events: auto`,
  opacity 1, and a point on its log hits the log; identical on main.
- **`mobileAudit`** at 375 (mobile preset), 820 (coarse rules injected) and 1440, on all six toys
  (18 runs, 4:49–4:52 PM): each run first named a planted 16 × 16 button and a 600 px child in a
  120 px box, then with them removed read 0 sideways, off the edge, clipped, inside out, spilling,
  wordless and unbounded, examining 177–368 controls. The one finding is Backgammon's 24 points at
  24 × 134 at 375, which the 30 Nov file already records and this change does not touch.

## 7. The residual: the compose row

The row (about 345 × 40 px) is still a target while floating, because it is how the chat is
reached by a mouse or a tap. It covers what passes under it as the page scrolls: some Yacht
control is under it at 172 of 255 scroll positions at 700 (up to four at once) and 149 of 219 at
1440 (up to two); the yacht box at 16–18 positions; Go up to 8 points at once at 700. A tap there
focuses the chat's box (on a tablet, opening the keyboard) and moves nothing on the board (19 of
the 20 compose-row clicks in §4), so it is a lost tap and never a wrong move, and scrolling the
control out from under the row always clears it (no control was under it at every position it was
on screen).

**Proposed, not built**: idle, the floating chat collapses to a single 44 px "Chat" button in its
corner, opening to the full panel on hover, focus, a tap or a line arriving. Measured as what is
under today's Send button (68 × 40, the same corner) on the final CSS: nothing of Yacht, Sea
battle, Go or Chess at any width, nor of anything from 768 up; at 700, Draughts' "Show which pieces
can move" at 17 positions, and four of Backgammon's controls at 98 (points 24 and 1, the bar and
the borne-off tray, up to three at once). It needs `ChatHud.tsx` to know it is collapsed (a tap that
opens it must not also focus or send), with a test, so it is its own change.

## 8. The snake games' chat, looked at and not changed

`.snake-chat` (`src/game/game.css`) is the same pattern on the left: fixed bottom-left, 22rem,
z-index 55, opacity 0.4 idle and a full target. A versus lobby opened from a room link, with the
relay's socket answered by `page.routeWebSocket` (nothing connected anywhere), swept the same way
(4:52 PM): it covers clickable things at every width. At 375 the snake board at 52 of 143 scroll
positions, the panel's tabs (Players, Settings, Room, Hide panel) at 57 and the leaderboard's
filters (Survival, Race, All time, This month, Today, My runs) at 55–58; at 820 the board at 6 of
65, Players and Settings at 19 and the filters at 47–57; at 1440 the board at 78 of 107 and the
filters at 62. Nothing there was changed; the same rules would apply if Evan wants them.

## 9. Not covered

- **Firefox and Safari**: not run. `pointer-events` and `:hover` on an ancestor are old, but
  `:not()` with a list and how each browser keeps `:hover` after a tap are worth a look there.
- **A real tablet or phone**: the touch figures are Playwright's emulation. Sticky hover was forced
  through DevTools rather than produced by a tap, and iOS Safari's own rules about a first tap that
  only hovers were not exercised.
- **The live site**: a match by turns needs two signed-in friends; nothing here was tried on
  evancook.dev.
- **(10 Dec) A real touch device's click timing**: iOS Safari's own click after `touchend` was not
  exercised; the 400 ms `useAfterPress` waits is above the 300 ms a double-tap delay would add.
- **(10 Dec) A touchscreen laptop**, where `(hover: hover)` is true and a tap leaves `:hover`
  behind, so the hover half of default 2 would hold the panel for a finger too. (11 Dec: the hold
  is `.is-pointed` now, and a finger's pointer leaves the panel when it lifts — measured with touch
  at 820, where nothing is held after a tap or a slide along the box; such a device was still not
  checked, §11.)

## 10. Round 2 — Evan's answers (10 Dec)

Evan's answers on the two touch cases the round-1 recheck raised, both binding: **(a)** after you
send a line, taps go through to the game right away, instead of the chat being held active for
6 s; **(b)** a press that an arriving line interrupts must not be lost. The five defaults below are
kept as amended by those two. Measured on 10 Dec, before on the round-1 head (`7608223e`'s chat,
merged with main at `3d2a0e99`) 7:25–7:28 PM EST and after on this round's code 7:31–7:41 PM,
with the staging of §2 (my own dev server; nothing left the machine) and every event recorded at
the window in the capture phase. A "tap" at 820 is Playwright's touch with `hasTouch` and the
`(pointer: coarse)` rules injected; "820 hover" is the same width with a mouse.

### What held the chat, and what holds it now

- **(a), the 6 s after a send.** `is-live` was set by your typing and by ANY line arriving, your own
  included, so a sent line kept the panel live for 6 s from its last keystroke or from its own
  echo. And a line sent with Enter, or with a touch keyboard's own key, left the box focused, so
  `:focus-within` kept the whole panel solid and a target for as long as the focus stayed — past
  the 6 s. Tapping Send instead left the focus on `<body>` (Send disables itself as the box
  empties), so there only `is-live` held it.
- **(b), the interrupted press.** A friend's line turned the panel into a target mid-press. With a
  mouse, `pointerup` and `mouseup` were hit-tested against the woken panel and the click went to
  `<body>`; with touch, the pointer and touch events stayed with the box (a touch's own capture),
  but the compat `mousedown`, `mouseup` and the `click`, hit-tested after `touchend`, went to the
  chat.
- **And the mirror, found here:** the end of the 6 s also landed mid-press. A touch begun on the
  live log at 5,785 ms and let go at 6,307 ms had its click hit-tested after the panel had gone
  pass-through, so it reached the die under it and kept the die — a press begun on the chat acting
  on the toy. With a mouse the same press stays on the chat, because the pointer over the panel
  keeps it `:hover`. (11 Dec: it stays on the chat because nothing changes under a press; `:hover`
  no longer holds the panel, and after that press it rests, where it used to stay a target, §11.)
- **Found with it:** the wake was keyed on how many lines there were, and `useMatchChat` keeps the
  last 100 (`mergeLines`), so from a match's 101st line on, a new line changed which lines were
  held and not how many: nothing woke the panel and the log stopped following new lines down.

**The change.** `ChatHud.tsx` wakes only on a friend's line (keyed by the last friend's line,
which also mends the 100), and a sent line puts it to rest at once: `is-live` off, `is-resting` on.
In `lab.css`, `:focus-within` counts toward the solid look and toward taking the pointer only
`:not(.is-resting)`, so the focus stays in the box, and the touch keyboard stays up for a second
line, but stops holding the panel. The next keystroke, a press in the compose row, or a fresh
focus ends the rest; a friend's line still wakes it for 6 s and it rests again after (11 Dec: not
under a mouse resting on it, which `:hover` kept it a target for with no end; §11).
`useAfterPress.ts` holds every one of those changes, and the end of the 6 s, until every press
under way has ended with its click: at `pointercancel` (a scroll; no click follows), at the click
plus a tick, after 400 ms if no click comes (a drag, a long press, a right button; Chromium's
`touchend`-to-click gap measured 2–4 ms, and a browser that holds a tap for a double tap holds it
300), and when the window loses focus. A new first press forgets one whose end was never seen, so
a lost `pointerup` cannot keep the panel waiting. Then it runs every one, in the order asked (11
Dec: it ran only the last until the recheck, below, found what that dropped).

### Before and after

| Probe (Yacht)                                                                      | Before                                                                              | After                                                               |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 820 tap: box, "Good game", Send tapped; taps on a die under the log at 0.3/2/4/7 s | lost, lost, lost, reached (all to `b` in the chat line)                             | reached ×4 (die's own `span`, every event)                          |
| 820 tap: the same, sent with the keyboard's Enter (focus stays in the box)         | lost, lost, lost, reached                                                           | reached ×4, the box still focused until the tap                     |
| 820 hover: Enter, mouse off the panel, focus kept, then onto the die: 0.3/2/4 s    | lost ×3                                                                             | reached ×3                                                          |
| 1440 mouse: the same onto "Score 1 in ones" at 0.3 s                               | lost on a chat line, 0 moves                                                        | reached, one `lab-move` `{box:'ones'}`                              |
| 1440 mouse: a friend's line mid-press on "Score 1 in ones"                         | `pointerdown` box, `pointerup` chat line, `click` `<body>`, 0 moves                 | every event on the box, 1 move; live from the press's end, 6,023 ms |
| 820 tap: the same                                                                  | pointer/touch on the box, compat `mousedown`/`mouseup`/`click` on the chat, 0 moves | every event on the box, 1 move; live 6,029 ms from the end          |
| 820 tap: a press begun on the live log at 5.78 s, let go at 6.31 s                 | compat click on the die: kept (misplaced)                                           | every event on the chat, the die unchanged                          |
| 820 tap: a friend's line mid-press, then the touch scrolls (`pointercancel`)       | live at once, mid-press                                                             | live at the `pointercancel`                                         |
| 1440 mouse: a friend's line mid-press, dragged 300 px off and let go               | live at once, mid-press                                                             | live within 100 ms of the click (on the common ancestor)            |

**Kept, by default 2.** A mouse still over the panel when you send (on the box, or on Send) keeps it
awake by `:hover` (11 Dec: by `.is-pointed`, the mouse having come in through the row; §11), as
round 1's walk measured: moving from there up through the log to a die and
clicking is lost before and after, and a click after one jump from the box onto the log is too,
because the hit test at the new point meets a panel still hovered. Leaving the panel and coming
straight back now reaches the die (before, it was lost for the rest of the 6 s).

### Focus after a send: kept, and the panel rested

Decided rather than assumed. Taking the focus away (blurring the box on a send) closes a touch
keyboard and makes somebody writing several lines tap the box again for each one, and on a desktop
Enter would need a click back into the box every time. Making `:focus-within` stop making the LOG a
target, but keep the solid look, would draw a focused panel solid over a log that lets taps
through, which is the one thing every default here avoids. Resting the panel takes the look and the
target together and leaves the focus where it was: the probes above reached the die with the box
still focused, and the next keystroke brings the panel back.

### Tests and mutations

`src/lab/matches/ChatHud.test.tsx` (12 then, 14 with the recheck's two below; happy-dom, the
component mounted) was written first and failed 9 on the round-1 code, each at the assertion it is
named for: your own line woke it; after a send it was live; a friend's line mid-press woke it at
once (three cases); the 6 s ended mid-press; the 101st line did not wake it; and the rest did not
exist. `useAfterPress.hook.test.ts` (11, renderHook) pins a press's edges. Each rule was then put
back and the tests or probe watched go red, and restored (md5 checked):

- your own line waking it again: 2 tests red, and the 820 Send-tap probe lost at 0.3, 2 and 4 s;
- no rest on a send: 3 red, the same probe lost ×3;
- `:focus-within` counted while resting (CSS; no unit test can see it): the Enter probe at 820 tap
  lost its first tap, and at 820 hover every click was lost once the mouse came back over the log;
- `later` running at once: 9 red, and both mid-press probes back to 0 moves;
- a press ending at `pointerup` rather than at its click: 4 red, the 820 tap mid-press probe 0
  moves — and the 1440 one still 1, since a mouse's click target is fixed at `pointerup`, which is
  why the click is waited for at all;
- the 6 s ending under a press: 1 red, and the probe's die kept again;
- waking by count: 3 red; no rest-ending press in the row: 1; a new first press not forgetting a
  lost one: 1 (only once the test used a new touch id per touch, as Chromium does; with the same id
  it stayed green); no window blur: 1; a cancel not ending the press: 2; a click wait under 300 ms:
  1.

### Controls (after)

7:47–7:52 PM EST, on the pushed code (`45fbc064`):

- **A friend's line** still makes the panel live, opaque and a target: a click on the yacht card
  under the log went to the log with nothing sent, the panel went back to letting taps through
  6,077 ms after the line at 1440 (6,059 with touch at 820), and the same click then scored the box.
- **Typing keeps it live and Escape still clears and blurs**: Tab from the last stop before it
  reached the box, "hi r1 2" typed there moved nothing, Escape emptied the box and left the focus
  on `<body>`, and the panel stayed awake for the rest of the typing's 6 s (6,011 ms at 1440,
  6,015 at 820). Shift+Tab then Tab came back into the box.
- **The mouse path** (default 2): the walk through the log and round the padding stayed hovered
  and a target at all 341 steps at 1440 and 318 at 820 (one `pointerenter`, no leave); one move out
  and it let taps through at once; the yacht box under the log asked "Cross out?" and the second
  click sent `{box:'yacht'}`. The wheel over the idle log scrolled the page (600 → 400), and woken
  through the box it scrolled the log (618 → 418 → 538).
- **The tablet sequence** of §6, re-run: after Send was tapped, taps on the die under the log
  reached it at 323, 2,099, 3,873, 6,000 and 6,338 ms (round 1: lost at 399, 2,166 and 3,933).
  Forced `:hover` neither wakes it nor takes a tap, and a tap on the disabled Send leaves it
  letting taps through.
- **Idle, nothing moved**: the Yacht sweep at 700 reads 277 of 3,252 control-positions, 16 of 18
  controls, some control under the row at 172 of 431 positions (most 4) — every one of its 33,204
  (control, scroll position) pairs equal to round 1's sweep — and with touch at 820, 269 of 3,132.
  The residual of §7 is unchanged.
- **375**: in the match bar, static, `pointer-events: auto`, opacity 1, its log hit; as round 1.
- **mobileAudit** at 375 (mobile preset), 820 (coarse rules) and 1440 on Yacht, Chess and
  Backgammon: each of the 9 runs named a planted 16 × 16 button and a spilling child first, then
  read clean but for Backgammon's 24 points at 375, already recorded.
- **The build** keeps both new selectors as written, in `dist/`:
  `:not(.is-live,:hover,:focus-within:not(.is-resting))`.

### The recheck, and what it found (10–11 Dec)

An independent recheck of `c0e5e1a6` (11:58 PM 10 Dec to 12:08 AM 11 Dec EST) found (a) and (b)
holding, each red with the old behaviour put back, and one defect of this round's own, with a
second of the same root by reading:

- **A friend's line arriving mid-press lost its 6 s when the press spanned the end of an earlier
  line's 6 s.** `useAfterPress` ran only the last thing asked for, and ChatHud cleared the earlier
  wake's 6 s timer only when a new wake ran, not when one was asked for. So that timer fired inside
  the press, asked for a sleep after the new line's wake, and the sleep was all that ran at the
  release. Line A at 0, a press on the page margin from 5,500 to about 6,300 ms, line B in the log
  at about 5,660 ms: live for under one 25 ms sample after the release, at 1440 and with touch at
  820, where the same press at 2,000 ms gave about 6,000. Round 1 woke on every line, so this was a
  regression of round 2, and it made "For Evan"'s line about a mid-press line untrue in that window.
- **A press in the compose row lost the end of its rest the same way.** The press asks for it, a
  6 s running out under the press asked for a sleep after it, only the sleep ran, and the box you
  had pressed into stayed at rest (faded, and with touch letting taps through) until your next
  keystroke. Found by reading; measured here before the fix: sent with Enter, line A, a press on
  the box from 5,500 to about 6,300 ms left `is-resting` set, `pointer-events: none`, the log not a
  target and the box focused, at 1440 and with touch at 820; the same press at 2,000 ms ended the
  rest.

**The change.** `useAfterPress` runs everything asked for during a press, once each and in the
order asked, so of a wake and a sleep the later still has the last word and nothing else is dropped
for them. ChatHud's friend-line effect stops the running 6 s when the line arrives, before asking
for its wake, so an earlier 6 s cannot end under the press. Each closes one of the two on its own
(the mutations below).

**Tests, red first** (12:14 AM 11 Dec, on `c0e5e1a6`'s code): two new ChatHud tests, and a hook
test in place of "only the last thing asked for runs"; 3 of 25 failed at the assertion named —
live `false` at 6,301 ms where line B's wake should have run, `is-resting` still `true` after the
row press, and `['sleep']` where `['end the rest', 'wake', 'sleep']` had been asked for. One older
hook test, "waits through a press and its click, then runs once", asked twice with the same
function and counted one call, which was the last-only rule itself; it now asks with two and counts
each once. All 25 pass with the fix.

**Mutations**, each restored (md5 checked): the 6 s not stopped on a friend's line, 1 red (the
mid-press 6 s), and in the browser the straddling press lit the panel for 0 ms again at 1440 and
with touch at 820; only the last run, 3 red, and in the browser the row press left it resting at
both widths while the straddling press still had its 6 s (5,997 ms); run in reverse, 1 red; the
queue not emptied when it runs, 1 red.

**After**, 12:17–12:26 AM 11 Dec, own dev server and the staging of §2:

| Probe (Yacht)                                              | `c0e5e1a6`                            | Now                                                               |
| ---------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------- |
| Line A at 0, a press 5,500–6,300 ms, line B mid-press      | live from the release for 0 ms (both) | 6,002 ms (1440), 6,009 (820 tap); a target at 222 and 227 samples |
| The same, the press at 2,000–2,800 ms                      | 6,008 and 6,003 ms (the recheck's)    | 6,008 and 6,012 ms                                                |
| Sent with Enter, line A, a press on the box 5,500–6,300 ms | still resting, `pointer-events: none` | rest ended; the focused panel solid and a target (both)           |
| The same, the press at 2,000–2,800 ms                      | rest ended, a target (both)           | the same                                                          |

Re-run on the fix and as round 2 left them: a friend's line mid-press on "Score 1 in ones" sent
every event to the box and one move, live 5,984 ms (1440) and 5,997 (820 tap) from the release,
and with no line one move and never live; a friend's line with no press, live 74–6,052 and
62–6,049 ms; a press begun on the live log at 5.78 s and let go at about 6.35 s stayed on the
chat, nothing scored or kept, at both widths; a cancelled touch, live at `pointercancel` and 5,652
ms after the lift; a drag off the board, live from 93 to 6,060 ms after the release, 0 moves; taps
after a send, 16 of 16 reached (Send and Enter, at 0.3, 2, 4 and 7 s, on a die with touch at 820 and
on "Score 1 in ones" at 1440, a fresh match per delay there); 172 Tabs into the box, "abc" moved
nothing, Escape cleared and blurred; at 375, in the match bar, static and a target; mobileAudit
named the planted fault in all 9 runs (Yacht, Chess and Backgammon at 375 mobile, at 820 coarse
and at 1440) and then read clean but for Backgammon's 24 points at 375 (known); and the idle
Yacht sweep at 700 reads 277 of 3,252, every one of its 33,204 (control, position) pairs equal to
the recheck's sweep of `c0e5e1a6`.

**Left as it was:** Escape does not rest the panel (under "For Evan"; after Escape it stayed awake
5,663 ms at 1440 and 5,661 with touch at 820); the compose row's residual (§7); and a mouse left
over the log keeps the panel by `:hover` (default 2; 11 Dec: only a mouse that came in through the
row, by `.is-pointed`, §11). Typing during a press is not given the same
stop of the 6 s: the focus that typing needs holds the panel by `:focus-within` anyway. Firefox,
Safari and a real tablet were not checked.

## 11. A mouse parked under it (11 Dec)

PR #526's second round-2 recheck found it, the same on `7608223e` and `8d8069f9`: with a mouse
resting still on a scoring box under the idle log at 1440, a friend's line made the panel live,
Chromium then gave the panel `:hover` without the mouse moving, and once the 6 s were out `:hover`
kept it a target with no end (at +7,581 ms: live false, hover true, `pointer-events: auto`). A
press in place went to the chat, 0 moves; a 1 px move inside kept it; only moving out and back
freed it. So "it rests again after" (§10) was untrue under a mouse, and default 2's "keeps it awake
while it stays over the panel" held for a mouse that had never been near the compose row.

### What Chromium does under a mouse that does not move

Measured on main (`1331c6b6`), 11 Dec 2:20–2:35 AM EST, with the staging of §2 on my own dev
server, at 1440 and at 820 with a mouse:

- **It hit-tests again at a layout, not at a style change.** Making the idle panel a target by
  adding `is-live` to it (pointer-events, opacity, background) left `:hover` where it was, false in
  6 of 6 trials at each width; then a 1 px block appended to the end of `<body>`, far from the chat,
  put it on the panel, 6 of 6. So a parked mouse takes the panel whenever anything lays the page out
  while it is live: the friend's line itself when its insertion lands after `is-live` (a race: the
  panel was still a target after the 6 s in 22 of 28 one-line runs), a second line (every run),
  the board taking the friend's move.
- **What it dispatches then**, recorded at the window in the capture phase: `pointerout` on the box
  and `pointerover` on the chat line, `mouseout` and `mouseover`, all with movement 0,0; and
  `pointerenter`/`mouseenter` on the panel and the log only where a listener is on them (none seen
  without one); and no `pointermove`, `mousemove` or `pointerrawupdate`. A real 1 px move sends all
  three.
- Polling `getComputedStyle` every 25 ms during the line, as §10's probes sampled, does not hide it
  (4 of 4 lost with the poll, 4 of 4 without). Two early one-line runs that passed with the poll
  were the race above, which I first took for the poll.

### The change

`ChatHud.tsx` holds the panel with a class, `is-pointed`, set by `pointermove` in the compose row
and cleared on `pointerleave` of the panel, both through `useAfterPress` so the hold does not change
under a press either. `lab.css` uses it where it used `:hover`: in the solid look and in the
pass-through rule, still inside `@media (hover: hover)`. A target appearing under a still mouse
sends no `pointermove`, so it holds nothing; a mouse that moves onto the live log from outside holds
nothing, as default 2 says; and a mouse that came in through the row keeps the panel while it stays,
as before. `:hover` still happens and now decides nothing: after the fix the parked mouse reads
`:hover` true with the panel letting it through.

### Tests, red first

`ChatHud.test.tsx` gained six tests that load `lab.css`'s own rules for the chat (`?raw`) and read
the panel's `pointer-events` from them, with the browser's hover and hit test stood in for from the
measurements above (happy-dom keeps no hover: `:hover` never matches there). On main's code (2:38
AM), 3 of the 5 then written failed at the assertion named: the parked mouse, the mouse in by the
log, and a mouse over the row that never moved, each still a target after the 6 s; the default-2
control and the sheet check passed. All 20 pass with the fix, and `useAfterPress.hook.test.ts`'s 11
with it. A sixth, a press begun in the row and dragged out keeps the panel until the press ends, is
new behaviour (`:hover` let go mid-drag). Its first version of the mouse double put hover on the log
even when the panel let the mouse through, which a browser never does, and failed the default-2
control on main for that reason alone; the double hit-tests now.

**Mutations**, each restored (md5 checked), 2:45–2:48 AM: `:hover` back in the CSS, 4 red, and the
probe's parked press lost again at 1440 and 820; the hold set on the panel's `pointerover`, 3 red,
and the parked press lost at 1440; set by `pointermove` anywhere in the panel, 1 red (the mouse in
by the log), and the probe's log case kept with no end; no `pointerleave`, 2 red, and in the browser
the panel stayed a target after the mouse moved out; the hold not through `later`, 1 red.

### Before and after

The probe is `park.cjs` (Yacht, the staging of §2), which reads the panel only at checkpoints and
times the classes with a MutationObserver. Before on main 2:32–2:35 AM, after 2:39–2:45 AM.

| Probe (Yacht)                                                               | Main (`1331c6b6`)                          | Now                                      |
| --------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| Mouse parked on "Score 1 in ones" under the log, a line, a second 1 s later | 1.65 s after the 6 s: a target, press lost | lets it through, the press scores (both) |
| The same with one line                                                      | kept in 22 of 28 (25 at 1440, 3 at 820)    | scored in 6 of 6 (1440)                  |
| Mouse moved onto the live log from outside, the 6 s out, a press there      | a target, press lost (1440 and 820)        | lets it through, the press scores (both) |
| Mouse in through the box and up onto the log, a line, the 6 s out           | a target throughout; one move out frees it | the same (both)                          |

"Both" is 1440 and 820 with a mouse and the `(pointer: coarse)` rules injected.

**Controls**, 2:48–3:00 AM, each run on the fix and on main's chat code: PR #526's round-2 probes
(Send and Enter with touch at 820 and with a mouse at 820 and 1440, the walk after Send, a line
mid-press at 1440 and with touch, the press past the 6 s, a cancelled touch, a drag) and round 1's
(the mouse walk, the wheel, the keys, a line, the tablet, the phone at 375) gave the same results,
times aside, but one: a press begun on the live log at 1440 and let go past its 6 s stayed on the
chat on both, and after it main stayed a target by `:hover` while the fix let taps through. The
mouse walk through the log and round the padding stayed a target at all 341 steps at 1440 and 318 at
820; one move out let taps through at once. With touch at 820 a tap and a 30 px slide along the box
left nothing held (the pointer leaves the panel when the finger lifts). mobileAudit named the
planted fault in all 9 runs (Yacht, Chess and Backgammon at 375 mobile, 820 coarse and 1440) and
then read clean but for Backgammon's 24 points at 375, known.

**Not covered:** Firefox and Safari (whether either re-hit-tests a still mouse, and when); a
touchscreen laptop and a pen; the live site.

## For Evan — defaults

Decided by Evan, 10 Dec: keep, as amended by his answers (a) and (b) (§10).

1. **An idle floating chat lets taps through everywhere but its compose row.** Faded means "not a
   target"; the row you write in always is one, so the chat can be reached. Decided: keep.
2. **A mouse wakes it from the compose row, not from anywhere over it**, and keeps it awake while it
   stays over the panel. Decided: keep. (11 Dec: held by the mouse's movement in the row, not by
   `:hover`, which a mouse that never moved can be given; §11.)
3. **On a touch screen only a tap in the box or a line arriving wakes it, never `:hover`**, and the
   solid look follows the same rule. Decided: keep.
4. **A friend's line arriving makes the whole panel solid and a target for 6 s, but your own line
   does not, and a press already under way finishes where it started.** A sent line rests the
   panel at once, so taps go through right away. Decided: keep, amended by (a) and (b).
5. **The compose row is the residual** (§7), with a collapsed idle chat proposed and not built.
   Decided: keep.

New in round 2, each overturnable in a line:

- **After a send the box keeps the focus** (a touch keyboard stays up for a second line) and the
  panel rests until the next keystroke, a press in the row or a fresh focus (§10).
- **Escape does not rest it**: it clears and leaves the box, and the panel stays awake for the rest
  of the typing's 6 s, as before. Resting it on Escape too is one line.
- **A friend's line that arrives mid-press lights the panel once the press has ended**, and its 6 s
  count from there, even when an earlier line's 6 s runs out under the press (on 10 Dec's code it
  did not: §10, "The recheck"); a press with no click is waited for 400 ms.

New on 11 Dec (§11), each overturnable in a line:

- **A mouse holds the panel only if it came in through the compose row.** One that moves onto the
  live log from outside, or rests where the panel appears, gets it for the friend's 6 s and no
  longer.
- **A mouse over the row that has not moved holds nothing until it moves there.**
- **A press begun in the row and dragged out keeps the panel until the press ends**, as every other
  change does (`useAfterPress`); `:hover` let it go mid-drag.
