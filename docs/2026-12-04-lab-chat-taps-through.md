# The floating match chat lets taps through when it is idle (4 Dec 2026)

A Lab match by turns has a chat (`src/lab/matches/ChatHud.tsx`, styled in `src/gpu/lab.css` under
"a match's chat by turns"). From 700 px up it is portalled to `<body>` and floats fixed in the
bottom-right corner, 22rem wide, z-index 55, faded to 0.45 over a transparent background while
nothing is happening, and fully shown while `.is-live` (6 s after a line arrives or you type),
`:hover` or `:focus-within`. This file is the record of making an idle one stop taking the taps
meant for the toy under it. Nothing here touches the server, the SQL, `lab-move`, the realtime
messages or what leaves the machine; it is CSS and two comments.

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
is never drawn solid without taking the tap, nor a target while faded.

- A mouse on the compose row makes the whole section `:hover` (hover belongs to the element hit and
  every ancestor), which keeps the log and the padding live under the pointer until it leaves.
- Tab or a tap into the box makes it `:focus-within`; a line arriving makes it `.is-live` for 6 s.
  Either way the whole panel is solid and a target, as before.
- **Hover wakes it only where a pointer can hover.** A phone or tablet keeps `:hover` on what was
  tapped last, so a panel woken by hover there would stay solid and keep the taps meant for the toy
  under it until a tap somewhere else. With `:hover` forced on the panel through DevTools at 820
  with touch (Playwright's own touch drops `:hover` within 500 ms, so it cannot show this), this
  change's first version (one rule, hover counted everywhere) took two taps on a die under the log,
  both in the log, the die unchanged; this one let both through to the die.
- `ChatHud.tsx` is unchanged apart from its header comment. Below 700 px the chat is in the page and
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
  The press is lost, never misplaced.
- **A touch tablet** (820, touch, coarse, no hover): a tap on a die under the idle log toggled it.
  A tap on the box focused it and woke the panel; a swipe on the log then scrolled it (387 → 289)
  and not the page; "Good game so far" typed and Send tapped sent one `lab_match_say`, the line
  showed, the box cleared. Escape blurred it, and once the 6 s were out two taps on the die under
  the log both reached it. A tap on the empty, disabled Send gives `:hover` for under 500 ms and
  now neither wakes the panel nor takes the next tap.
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

## For Evan — defaults

- **An idle floating chat lets taps through everywhere but its compose row.** Faded means "not a
  target"; the row you write in always is one, so the chat can be reached.
- **A mouse wakes it from the compose row, not from anywhere over it.** On main the pointer anywhere
  over the faded panel woke it; now hovering the faded log reaches the toy under it.
- **On a touch screen only a tap in the box or a line wakes it, never `:hover`**, and the solid look
  follows the same rule, so it never looks solid while letting taps through.
- **A line arriving makes the whole panel solid and a target for 6 s**: what is drawn solid takes
  the tap, so a press under it in that window does nothing rather than acting on a toy you cannot
  see. A press a line interrupts is lost, not sent.
- **The residual is the compose row** (§7), with a collapsed idle chat proposed and not built.
