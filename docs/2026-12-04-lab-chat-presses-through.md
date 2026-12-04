# A match's floating chat lets presses through to what is drawn under it

Found in passing on 1 Dec (docs/2026-11-30-lab-send-on-tap.md, "Found in passing, and not 3B's"):
from 700 px up a match by turns' chat (`src/lab/matches/ChatHud.tsx`) floats in the bottom-right
corner, and idle it is `opacity: 0.45` over a transparent panel with a transparent border — but the
whole 22rem panel still took pointer events, so what showed through it could not be pressed. Yacht's
score card is the worst case, because since step 3B a box that would score 0 asks once in place and
the second press has to land on the same spot.

Only `src/gpu/lab.css` changes, and a sentence of ChatHud's own comment. Nothing about what the chat
sends, reads or keeps: `useMatchChat.ts`, `cloud.ts` and the server are untouched.

## 1. What was decided

**The idle panel takes no presses except on its own two controls.** `.lab-chat.is-floating` is
`pointer-events: none`; its `input` and `button` are `auto`; and the woken panel (`.is-live`,
`:hover`, `:focus-within`) is `auto` again, all of it. So:

- a press, the pointer and the wheel over the faint log or the empty line reach the board under it;
- the box (drawn as a white box, at 45%) and Send still take a press, and pointing at either wakes
  the panel, after which the pointer can move up into the log and scroll it;
- a finger reaches the log by tapping the box: the focus wakes the panel (ChatHud's `wake`, then
  `:focus-within` for as long as the box keeps the focus);
- a line arriving wakes it for six seconds, during which it is opaque and takes presses over its
  whole area, as anything drawn as a panel should.

**No padding is reserved under the page** (the other option weighed). It would only make content
scrollable clear of the panel, never make what shows through it pressable, and once the log lets
presses through what is left in the way is the chat's own box, at about 5 of the ~40 scroll positions
that show any given control, with every control clear at 32 or more of them (§2). There is nothing
for extra scroll room to buy.

The `.match-send` rule beside it (`html:has(.lab-chat.is-floating) .match-send`, 3 Dec) stays: what
that corner ran under was the chat's box, which still takes presses.

## 2. Measured (4 Dec 2026)

Playwright's full Chromium against this branch's dev server. The harness, which is not in the
repository: the dev server started with `VITE_SUPABASE_URL=https://stub.supabase.co` and any anon
key; an init script putting a session under `sb-stub-auth-token` (an unsigned JWT, `expires_at` in
2100); and `page.route` answering `rpc/lab_match_get` with a view at seq 5 whose state is one of
`src/gpu/matchTurns.hook.test.tsx`'s fixtures (Yacht's `sixes`, Sea battle's
`{ placed: [false, true], shots: [] }`, `BACKGAMMON_OPENING`), `rpc/lab_match_lines` with `[]` (or
one line from Bo, for the woken case), `auth/v1/user`, and `functions/v1/lab-move` (`op: 'mine'`
answered `{ mine: null }`, `op: 'move'` recorded and never answered), with everything else aborted.
⚠️ `lab_match_lines` has to be answered: useMatchChat shows no chat until its first read lands.

Viewports 700×900, 820×1180 with the page's `(pointer: coarse)` rules injected by hand (5,433
characters, CLAUDE.md §6), 1024×768 and 1440×900. The sweep scrolls 8 px at a time from the top to
the bottom and, at every position where a control's centre is in the window, asks
`elementFromPoint` there whether the control is the topmost thing. **It counts only the positions
that show the control**, where the 1 Dec note counted every position; that is why its "9 of 147" and
these figures differ in kind. Controls swept: every open Yacht score box (11), every cell of Sea
battle's "Their sea" (100), every Backgammon point (24).

| Width        | Toy        | Before: controls ever under the chat · worst | After: controls · worst, all of it the chat's box |
| ------------ | ---------- | -------------------------------------------- | ------------------------------------------------- |
| 700          | Yacht      | 11 of 11 · 22 positions                      | 11 · 5                                            |
| 700          | Sea battle | 40 of 100 (columns 7-10) · 22                | 40 · 5                                            |
| 700          | Backgammon | 12 of 24 (19-24 and 1-6) · 22                | 12 · 4                                            |
| 820 (coarse) | Yacht      | 11 of 11 · 23                                | 11 · 6                                            |
| 820 (coarse) | Sea battle | 0                                            | 0                                                 |
| 820 (coarse) | Backgammon | 8 of 24 (21-24 and 1-4) · 22                 | 8 · 5                                             |
| 1024         | Yacht      | 11 of 11 · 23                                | 11 · 5                                            |
| 1024, 1440   | Sea battle | 0                                            | 0                                                 |
| 1024, 1440   | Backgammon | 0                                            | 0                                                 |
| 1440         | Yacht      | 11 of 11 · 23                                | 11 · 5                                            |

Yacht's own box (`Score 0 in yacht`), clear at / shown at: 15 / 44 before and 32 after at 700;
14 / 37 and 32 at 820; 15 / 38 and 33 at 1024; 16 / 39 and 34 at 1440. After, none of the remaining
hits is on Send, at any width; every one is the box. Every other thing a sweep hit (the phone nav at
700, the site nav at the top) was the same before and after.

**Two presses on Yacht's 0, scrolled to the middle of the chat's log** (mouse at 700, 1024 and 1440,
`touchscreen.tap` at 820 with the coarse rules):

|                                    | Before                    | After                                                    |
| ---------------------------------- | ------------------------- | -------------------------------------------------------- |
| topmost at the box's centre        | `.lab-chat-log`           | `.yt-box`                                                |
| chat's opacity, pointer on box     | 1 (mouse), box hidden     | 0.45                                                     |
| after the first press              | nothing asked, focus body | "Cross out Yacht? Press again to score 0 in it", focused |
| after the second, sent to lab-move | nothing                   | once: `{ op: 'move', at: 5, move: { box: 'yacht' } }`    |

**The panel's own paths, after** (1440 by mouse, 820 by touch with the coarse rules):

- pointer on the idle log: opacity 0.45, the log's centre reaches the page; before, the panel woke
  to 1 under the pointer;
- a wheel over the idle log moved the page 200 px; before, 0 (the log took it, and its
  `overscroll-behavior: contain` kept it);
- pointer on the box: 1, the log is the chat's; moved through the 6 px gap and up into the log it
  stays hovered and woken, and a wheel there scrolls the log and moves the page 0; pointer away: 0.45
  and the log lets presses through;
- a tap on the box (40 px tall at 820) focuses it, the panel wakes and the log is the chat's; typing
  goes into it; 6.6 s later, past ChatHud's six-second wake, `:focus-within` still holds it at 1 with
  the log the chat's; Escape lets it go to 0.45;
- a line from Bo on opening: woken with the log the chat's; 6.5 s later idle and letting presses
  through.

**`mobileAudit` spoke first in all 12 states** (three toys at four widths): a planted 16×16 button
was named in `tooSmall`, and a 600 px child in a 120 px box in `spills` (at 700 as its 603 px row,
17 px over, the flex item having grown to its child). With the plant removed: 0 sideways, 0
undersized, 0 off the edge, 0 clipped, 0 inside out, 0 spills, 0 unbounded and 0 wordless
everywhere, examining 176 to 376 controls.

## 3. The test

`src/lab/matches/ChatHud.render.test.tsx` mounts the real ChatHud under happy-dom with the whole of
`lab.css` in the document (through `?raw`) and `matchMedia` answering wide or narrow, and asks what
`pointer-events` each part ends up with. happy-dom applies the sheet's rules by selector but leaves
an element with no declaration of its own empty, where a browser inherits, so the test walks up for
the first declared value; and it applies neither `:hover` nor `:focus-within`, so the woken state is
driven through the component's own `is-live` (a line arriving, the box focused, typing). Those two
pseudo-classes are §2's.

Made to fail four ways, each turning the case it is for red: the fix taken out (3 cases), the box
and Send not given back (1), waking not giving the panel back (3), and `pointer-events: none` put on
every `.lab-chat`, the phone's in-page one too (1).

## 4. Not measured, and left

- **Firefox and Safari.** `pointer-events` and `:focus-within` are old and universal, but iOS
  Safari keeps `:hover` on the last thing tapped, which on a real iPad could hold the panel woken
  after a tap on the box until something else is tapped. Worth a look on a tablet.
- **Between Yacht's two presses, a line from Bo wakes the panel for six seconds**, opaque and taking
  presses, over the box if the box is in that corner. That is a panel drawn as a panel; it is not
  what this fixes.
- **The snake games' chat (`.snake-chat`, src/game/game.css) has the same shape** in the
  bottom-left corner, at 0.4 and taking presses over its whole idle panel. Not changed here: it is a
  different surface, over a keyboard game, and nothing there has been measured.
