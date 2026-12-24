# A press that goes away keeps the focus in the match (11 Dec 2026)

**Evan, 10 Dec 2026:** "(a) a self-disabling button (Yacht, Ten thousand, etc.) moves focus to
chat or "Back to playing alone" so the next Enter leaves the match".

Recorded on 3 Dec in `docs/2026-11-30-lab-send-on-tap.md` ("Left, with the verifiers' evidence"),
measured there for Ten thousand, Yacht, Shut, Rock paper scissors, Codebreaker, later Sea battle
shots and Shadow box, and after Send. This file is the record of the fix. It changes the Lab's
focus rescue and the match bar, and nothing on the server, in the SQL, in `lab-move`, in the
realtime messages or in what leaves the machine.

## 1. Why the rescue reached the bar

`src/gpu/focusRescue.ts` watches the whole toy (`GpuLab` mounts it on `.lab-toy`). When the
control holding the focus is removed or disabled, it moves the focus to the control the lost one
names in `data-focus-next`, else to the next usable control, forward then back, else to the first
control in the toy, else it waits.

A match toy draws `<MatchBar>` above its board, and `<MatchSend>` below it. Once a move has gone
the board is no longer yours to press, so forward found nothing and back went up past the board
into the bar and took its last usable control:

- **from 700 px, "← Back to playing alone"**, because the chat floats there, portalled to
  `<body>`, outside the toy. The next Enter left the match.
- **at 375, the chat's field**, because below 700 px (`ChatHud`'s `(min-width: 700px)`) the chat
  sits in the bar's own flow, after Back. The next key was typed into the chat.

So it was never seven toys' bug and Send's: it was every press in a match that leaves nothing in
the toy to press, which is most moves. A `data-focus-next` on each such press, as the 3 Dec bullet
proposed, would have been one per press in each of the 40 match toys (`MATCH_TOYS`, and the 40
toy files that draw `<MatchBar>`), and the next new toy would have had the bug again (CLAUDE.md
§9).

## 2. The rule

Two attributes, read by the rescue alone (a third, `data-focus-back`, came the same afternoon: §7):

- **`data-focus-aside`**: a part of the toy the rescue never carries the focus into by its own
  choice. The match bar has it. A press inside the bar still hands on inside it (Resign… taken
  away hands on to 🔗 Copy link, as before), and a `data-focus-next` may still name anything,
  the bar included (Sea battle's Fire and Go's answers name the status line).
- **`data-focus-rest`**: where the focus rests when nothing else in the toy is left to take,
  instead of waiting on the page. The bar's status line has it: it says whose turn it is, Enter
  does nothing there and Space only scrolls the page, and it is already focusable and out of the
  Tab order (`tabIndex -1`, since 3 Dec). In a match the wait is the other player's, for as long
  as they like, so waiting with the focus on the page would have left the next Tab to start from
  the top of the site.

A toy alone has neither attribute, so the rescue takes the same path it took before for all 133
toys: `mayTake` is `usable` when nothing is set aside, and `resting()` is null.

The part a lost control was in is read when the focus arrives, while the control is still on the
page; read when the check runs, a removed control has no ancestors (mutation M7 below).

## 3. Tests, red first

`src/gpu/matchTurns.hook.test.tsx` gains "a press that goes away under the focus leaves it in the
match": fourteen presses, each mounted with the rescue round a `.lab-toy` exactly as `GpuLab`
mounts it, the chat ready, at 1440 (the chat floating) and at 375 (happy-dom's viewport set, the
chat in the bar): Ten thousand's Keep and bank and Keep and roll, Yacht's box and Roll again, Shut's
tile that makes the total and Roll two, Rock paper scissors' hand, Codebreaker's hiding guess and a
later one, a later Sea battle shot, Shadow box's round with a box and a round alone, Backgammon's
Play this turn, and Send again after a lost send. Each asserts one send, the pressed control gone
or disabled, where the focus is, and that pressing the focused element again leaves the hash and
the bar alone and sends nothing more.

Run against main's rescue and bar (`e917b03d`), 11 Dec 4:50:35–4:50:46 AM EST: **27 red** of the
file's 140 (the 26 new cases that are not Backgammon's, and the later Sea battle shot's case,
updated below). At 1440 the focus was on "the bar: ← Back to playing alone" and the next press
took the hash to `#lab?demo=dice` with the bar gone; at 375 on "the chat: Chat with Bo: your
line". Backgammon's Play this turn passed on both, because Walnut, its dice toggle, is left in the
toy. All green on this branch: the focus on "Sending your move…", or for Shadow box on its own grid
("Shadow box", a `tabIndex 0` wrapper that ignores Enter), or for Backgammon on Walnut.

The existing "a later shot names nowhere for the focus" case asserted the rescue's own choice was
"in the Tab order, not the line"; that choice is the line now, so it asserts the line, and tells a
hint apart from the rescue's choice by the attribute check alone.

`src/gpu/focusRescue.test.ts` asks the watcher itself, with no toy: seven cases, alone (forward
then back; waits on the page, then takes the first control that comes) and in a match with a bar
(a move that leaves nothing rests on the line; one that leaves something takes it, never the bar;
a press in the bar hands on in the bar; a hint naming nothing rests on the line; a hint may name
the bar). Against main's rescue (5:25 AM EST) two fail: the move that leaves nothing, on "Chat with
Bo: your line", and the hint that names nothing, left waiting on the disabled A1. The other nine
pass on both, five of the new ones among them, pinning what must not change.

**Mutations (4:54–4:55 AM EST)**, each run against both files (151 cases) and the source written
back and md5-checked:

| Mutation                                                    | Red |
| ----------------------------------------------------------- | --- |
| M1: nothing set aside (the filter gone)                     | 28  |
| M2: no resting place                                        | 25  |
| M3: set aside even from a press inside that part            | 1   |
| M4: rest only when the lost control named nothing           | 1   |
| M5: MatchBar loses `data-focus-aside`                       | 27  |
| M6: the status line loses `data-focus-rest`                 | 23  |
| M7: the part read when the check runs, not when focus comes | 1   |

## 4. In a browser (5:04–5:16 AM EST)

Playwright's Chromium 158, two dev servers (main `e917b03d` and this branch), each with
`VITE_SUPABASE_URL` pointed at 127.0.0.1:59993, where nothing listens. `lab_match_get`,
`lab_match_lines`, `lab_match_say` and `lab-move` were answered by a double in the page playing
every move through `supabase/functions/lab-move/core.ts`'s own `decide`; anything else was aborted,
so nothing left the machine. Staging is seeded, so both sides saw the same boards. Eight presses —
Ten thousand's Keep and bank, Yacht's box, Shut's tile, Rock paper scissors' scissors, Codebreaker's
hiding guess, a later Sea battle shot, Shadow box's round and Yacht's Send again after a lost send
— each by Enter, by Space and by a click or tap, at 375 (mobile preset, touch), 820 (5,501
characters of `(pointer: coarse)` rules injected) and 1440. After the press, Enter again and the
key `2`.

- **Main: 0 of 72 stayed.** 48 on "← Back to playing alone" (every 820 and 1440 run), and the next
  Enter left the match in all 48. 24 on "Chat with Friend: your line" (every 375 run), with the `2`
  typed into the chat in all 24.
- **This branch: 72 of 72 stayed.** 63 on the status line (54 "Friend's move · since just now.",
  9 "Your move." for Shut, whose roll keeps the turn), 9 on Shadow box's grid. One POST each, the
  hash still the match's, the bar there, nothing typed into the chat. The ring showed for Enter
  and Space (48) and not for a click or tap (24).

Shadow box's grid needs WebGPU (`--enable-unsafe-webgpu`, SwiftShader) and failed to draw on some
loads on both sides; those loads were retried until all nine of each side's cases ran.

**Every match toy (5:35–5:47 AM EST).** The same harness staged each of the 40 match toys with the
move mine, then pressed every control the toy lists, bar and chat apart, by Enter in page order (up
to 30 a toy), and recorded where the focus went whenever the pressed control went away. That reaches
the presses that are buttons; a board played by arrow keys is reached only where its squares are
buttons. 29 moves posted on each side at each width.

| Where the focus went    | main 1440 | here 1440 | main 375 | here 375 |
| ----------------------- | --------- | --------- | -------- | -------- |
| In the toy              | 8         | 8         | 8        | 9        |
| ← Back to playing alone | 13        | 0         | 0        | 0        |
| Resign… (the bar)       | 1         | 0         | 0        | 0        |
| The chat's field        | 0         | 0         | 13       | 0        |
| The status line         | 0         | 13        | 0        | 13       |

Eleven toys lost it on main, seven of them not in the record: Cribbage's crib, Dominoes, Crazy
eights, Spades' bid, Liar's dice, Poker's Fold and Twenty-one's Hit, Stand and Double. The others
were Yacht, Rock paper scissors and a later Sea battle shot, and at 1440 Shadow box's WebGPU
fallback, whose Try again handed the focus to Resign…. Here nothing went to the bar or the chat at either width, and
each press that left nothing in the toy rests on the line. Every toy here carried the two
attributes in a match (80 on 40 toys), and no toy alone did (§5).

## 5. Controls

- **Alone.** No toy alone carries either attribute: `[data-focus-aside], [data-focus-rest]` inside
  `.lab-toy` counted 0 on each of the 133 toys at `#lab?demo=<id>`, and the attributes appear in
  the source in `MatchBar.tsx` alone. The same keyboard sweep as 12 Nov (every control pressed by
  Enter in page order, up to 12 per toy, and where the focus went when the press went away) ran on
  every toy on both servers at 1440 (main 5:19–5:28, this branch 5:28–5:36 AM EST, 1,299 and 1,331
  presses). Every press that went away left the focus in the toy on both, but two: 🃏 Sit down in
  Poker and the WebGPU fallback's Try again in Vision left it waiting on the page, on main and here
  alike, which is the wait the rescue has always had alone. 25 of the 34 toys with such a press,
  GPU fallbacks aside, gave the same presses and destinations on both; the other nine differ by a
  random deal or a GPU fallback on one load, and stayed in the toy on both.
- **What stays as it was**: Sea battle's first shot names Move my ships, Fire names the status
  line, Move my ships names the ship being moved, Go's Pass… names Keep playing then the line,
  Yacht's own `data-focus-next`, MatchSend's `undoFocus` and `sendFocus`, and the send-on-tap
  default (12): `matchTurns.hook.test.tsx`'s earlier cases and `src/lab/matches` pass, the one
  case updated (§3) apart. Without Sea battle's two hints, the rescue alone now puts Move my
  ships' focus on 🎲 Shuffle my fleet (in the toy, not the bar), and Fire's on the line, measured
  by taking them out.
- **`mobileAudit`** (05:23–05:24 AM EST), on this branch after the press, with the focus on the
  line, for Yacht, Ten thousand, Rock paper scissors, Sea battle and Codebreaker at 375, 820 (coarse
  rules injected) and 1440: a planted 16×16 button and a 600 px child in a 120 px box in the bar
  gave `tooSmall` 1 and `spills` 1 in all fifteen, each named by size; removed, 0 of everything,
  examining 160 to 360 controls. The change adds no element and no style, so this says the state
  the focus now rests in is the same page.

## 6. Left

- **At a call's table** (`src/lab/social/CallTable.tsx`), the seat buttons, Stand up and ↻ New
  game sit beside the board, and Go's comment records its "Pass…" handing the focus to Stand up
  there before it named Keep playing. Not a match, not measured here, and not changed: the same
  two attributes would answer it, once somebody has measured where its focus goes.
- **Firefox and Safari** were not checked; Chromium only.

## 7. When the turn comes back (11 Dec 2026, afternoon)

**Evan, 11 Dec:** "#541: overturn default 2. When the turn comes back to you, focus returns to the
board's first usable control; otherwise keep the status-line rest."

Measured on main (`e55e057b`, §7.4): press Yacht's 🎲 Roll again by Enter, the dice come back and
the line says "Your move.", and the focus is still on the line, where the next Enter does nothing.
A tap at 375 leaves it in the same place. A friend's move handing the turn back left it there too
(§7.3).

### 7.1 What "comes back" means

- **MatchBar marks its line `data-focus-back` while `lm.canPlay` is true**: the match is active,
  the turn is the viewer's (`view.turn === view.you`), the toy's rules give their side the move,
  and no move is on its way or waiting on Send. It is the flag the match toys read to make their
  boards pressable (Yacht's `canDecide`), so the mark and a usable board arrive in one render. The
  other player's turn, a finished match, a move in flight and a move waiting on Send never carry
  it. A screen with no seat never carries it either: in a match every viewer has one
  (`lab_match_get` answers its two players alone), and a call's table (`CallTable.tsx`) has no
  `data-focus-rest`, so nothing there changes.
- **The rescue moves the focus only from a rest it made itself**: its own choice, or a toy's
  `data-focus-next` that names the line (Sea battle's Fire, Go's answers). It does so only while
  the focus is still on that line, and only while the page has the focus (`document.hasFocus()`).
  Any focus that goes anywhere else ends the rest: the chat, a Tab into the bar, a click on
  nothing, which puts the focus on the page and is not taken back either, and so a click on the
  line from any of those (§7.6).
- **A turn that comes back while the page has no focus** moves it when the window gets the focus
  back (a `focus` listener on `window`), rather than at whatever changes in the toy next. The
  window going away is not the focus going elsewhere: Chromium keeps the line the active element
  (§7.6). Checked in happy-dom with that replayed; the whole return not driven in a browser.
- **Where to**: the first usable control in the toy outside any part set aside, in page order.
  That is the rescue's own notion (`usable`, its selector), with the bar left out. For Yacht that
  is Die 1, after the answer to Roll again and after a friend's move alike, since the server rolls
  at the start of a turn. The pressed control's `data-focus-next` is not followed here
  (For Evan, below).

### 7.2 What a screen reader hears

The line is `aria-live="polite"` as before, so its change to "Your move." is still announced, and
the focus moving to the die exposes the die: its name ("Die 1 showing 3") and a toggle button,
pressed or not (`aria-pressed`). A polite region waits for speech in progress and a focus change
is spoken at once, so which comes first is the screen reader's to decide. Not measured with a
screen reader: Chromium only, no assistive technology here.

### 7.3 Tests, red first

`src/gpu/matchTurns.hook.test.tsx` gains "when the turn comes back", at 1440 (the chat floating)
and at 375 (the chat in the bar). lab-move's double holds its answer until the case lets it land,
and the answer is made as the server makes it: the move applied, then `rules.roll` for whoever is
next. Four cases each:

- the answer to Roll again gives the turn back: the focus on "Die 1 showing 6, kept", and the next
  press keeps it no longer ("Die 1 showing 6"), with nothing more sent;
- a box scored gives Bo the turn, and the focus stays on "Bo's move" (the other player's turn);
  Bo's move, arriving by a look, gives it back, and the focus is on the first die;
- the person moved the focus to the chat while the move was on its way: it stays there;
- the person moved it to the chat and then back onto the line: it stays on the line.

Against main's rescue and bar (3:26:04 PM EST): **4 red** of the 8, the first two at both widths,
each on "the line: Your move." where the die was expected. The two controls pass on both.

`src/gpu/focusRescue.test.ts` asks the watcher, with no toy: a rest the rescue made goes to A1, the
board's first control, rather than Resign… before it in the bar or A2, the control that went; not
while the line is unmarked; never from the chat, from the line the person went back to, or from
the page after a blur; and not while the page has no focus, then as soon as the window has it.
Against main's rescue (3:25:18 PM EST): **2 red** of the 4 new, the first and the last, on
"Your move.". All green here: both files, 171 cases (3:26:40 PM EST).

**Mutations (3:27:03–3:28:14 PM EST)**, each run against both files and the source written back
and md5-checked:

| Mutation                                                 | Red |
| -------------------------------------------------------- | --- |
| M1: the mark not asked (moves on any turn)               | 1   |
| M2: the focus not asked to be still on the rest          | 1   |
| M3: a focus elsewhere does not end the rest              | 3   |
| M4: the page's focus not asked                           | 1   |
| M5: no look when the window gets the focus back          | 1   |
| M6: MatchBar never marks the line                        | 4   |
| M7: the rescue never records the rest it made            | 6   |
| M8: back to the first control anywhere, the bar included | 6   |

M1 goes red in the watcher's own test only: in Yacht nothing in the toy becomes usable on Bo's
turn, so in the hook test the mark and the board agree. The mark is what keeps that true of any toy
that enables something on the other player's turn.

### 7.4 In a browser (3:31:09–3:31:46 PM EST)

The harness of §4, two dev servers (main `e55e057b` and this branch), a Yacht match staged through
`core.ts`'s own `decide`, nothing leaving the machine. Roll again was pressed by Enter at 1440 and
at 820 (5,501 characters of `(pointer: coarse)` rules injected), and by a tap at 375 (mobile preset,
touch). The double answers at once with the dice rolled again and the turn still yours; then Enter.

- **Main, 1440 and 375**: the focus on "Your move.", and the next Enter changed nothing: the same
  five dice, no second post.
- **Here, 1440, 820 and 375**: the focus on "Die 1 showing N" (the ring after a key, none after a
  tap), and the next Enter kept the die ("Die 1 showing N, kept"). One post in each, the hash still
  the match's, and the line marked `data-focus-back`.
- **`mobileAudit`** in that state: a planted 16×16 button and a 600 px child in a 120 px box beside
  Roll again gave `tooSmall` 1, named by size, and `spills` 3 to 5, the chain ending in the planted
  box, at every width; removed, 0 of everything, examining 164 to 166 controls in the room. The
  change adds an attribute and no element or style.

The friend's move and the window coming back were not driven in a browser here; the hook test and
the watcher's test are the proof of those. §7.6 drives the friend's move.

### 7.5 For Evan

1. **The focus goes to the board's first usable control, not to where the pressed control's
   `data-focus-next` points.** Yacht's Roll again names the open boxes, which is right after the
   last roll alone. Followed when the turn comes back, it would put the focus on a box with rolls
   still left, and the next Enter would score it, a move that goes on the press and cannot be
   taken back. Die 1, where it goes now, Enter only keeps. Following the hint is one line.
2. **A turn that comes back while the window has no focus moves the focus when the window gets it
   back**, not before and not never. Never would keep the old rest for anybody who switched to
   another window to wait.
3. **On a phone the move scrolls the page to the board.** `focus()` brings what it focuses into
   view, so at 375, scrolled to the top while the friend played, the page jumped from `scrollY` 0
   to 2467 to show Die 1 when the turn came back (§7.6), and stayed at 0 on main (the recheck's
   run). After a tap there is no focus ring, so to a touch player it is a jump nobody asked for,
   and it is what default 2 was written against. Kept because it is where the next press goes.
   The alternatives are one argument, `{ preventScroll: true }`, or a move that follows only a
   press made by the keys.

### 7.6 A click on nothing, then on the line (11 Dec 2026, recheck)

The independent recheck found a rest the person chose being taken back to the board. The rest
ended only at a focusin somewhere else, and a click on nothing (Chromium: a real click at (3, 120),
a gutter with no focusable ancestor) puts the focus on the page with no focusin at all. So a click
on the line after it was a focusin on the very line the rescue had rested on, the rest still
stood, and when the friend's move gave the turn back the focus went to "Die 1 showing 5" and the
next Enter kept the die. A click on the bar's names does not do it: that focuses `main#content`
(tabindex -1), which ends the rest.

**The fix**: a focusout from the rest ends it, once the focus has settled (a microtask), unless
the rest is still the active element. That is what the window going away looks like, measured in
headed Chromium under Xvfb (focus emulation off, a second window brought to the front): a
focusout on the line, the line still `document.activeElement` both then and in the microtask,
`document.hasFocus()` false, then on return `focus` on the window and a focusin on the line again.
So the window going away keeps the rest, and the return in §7.1 still moves the focus.

**Red first (3:57:34–3:57:42 PM EST)**: in `focusRescue.test.ts` a blur to the page, a task, the
line focused, the turn back: `A1` where "Your move." was expected (1 red of 15). In
`matchTurns.hook.test.tsx` the same with Yacht's Roll again: "the toy: Die 1 showing 6, kept" where
"the line: Your move." was expected, at 1440 and 375 (2 red of 10). With the fix both files are
green, 173 cases (3:57:50 PM EST). The watcher's window case now replays Chromium's sequence (the
focusout with the line still active), and the guard mutated to end the rest at any focusout turns
it red, "Your move." where `A1` was expected (3:58:11 PM EST); source restored and md5-checked.

**In a browser (3:58:32–3:59:06 PM EST)**, §7.4's harness on this branch, a box scored, Friend
scoring through lab-move's own `decide`:

- 1440 by keys, gutter then line: the focus on the page, then on the line; when the turn came back
  it stayed on "Your move.", and Enter sent nothing and changed no die. The recheck's run of the
  same on `70d2fba2` had it on "Die 1 showing 5".
- 820 by keys, 5,501 characters of `(pointer: coarse)` rules injected: the same.
- 1440 by keys, no click: the focus on "Die 1 showing 4", Enter kept it. The friend's move still
  gives the board back.
- 375 by tap (mobile preset, touch): the room has no point free of a focusable ancestor at that
  width, so the click on nothing could not be made; the focus never left the line and went to the
  die (the jump of §7.5.3). `mobileAudit` there named a planted 16×16 button and a 600 px child in
  a 120 px box (`tooSmall` 1, "16x16"; `spills` 4); removed, 0 of everything over 165 controls in
  the room. The fix adds no element or style.

## For Evan — defaults

Each can be overturned in a line.

1. **When a press in a match leaves nothing in the toy to press, the focus rests on the status
   line**, which says whose turn it is and where Enter does nothing and Space only scrolls the
   page, rather than on the page. Tab from there goes on through the bar (Resign…, 🔗 Copy link,
   ← Back to playing alone, and the chat at 375) before the board.
2. ~~**It stays there when the answer gives the turn back** (Ten thousand's Keep and roll, Yacht's
   Roll again, Shut's tiles): the line reads "Your move." and the new dice are a Tab or two away,
   as after Sea battle's Fire (3 Dec). Moving it onto the board as the board comes back would be
   a focus jumping while somebody reads.~~ **Overturned by Evan, 11 Dec: §7.**
3. **Shadow box's round rests on its own grid**, the wrapper that takes its arrow keys, because
   that is still in the toy; Enter does nothing there.
4. **A press inside the bar still hands on inside it**, and a toy's own `data-focus-next` may
   still name the bar, as Sea battle's Fire and Go's answers do.
