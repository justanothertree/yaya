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

Two attributes, read by the rescue alone:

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

## For Evan — defaults

Each can be overturned in a line.

1. **When a press in a match leaves nothing in the toy to press, the focus rests on the status
   line**, which says whose turn it is and where Enter does nothing and Space only scrolls the
   page, rather than on the page. Tab from there goes on through the bar (Resign…, 🔗 Copy link,
   ← Back to playing alone, and the chat at 375) before the board.
2. **It stays there when the answer gives the turn back** (Ten thousand's Keep and roll, Yacht's
   Roll again, Shut's tiles): the line reads "Your move." and the new dice are a Tab or two away,
   as after Sea battle's Fire (3 Dec). Moving it onto the board as the board comes back would be
   a focus jumping while somebody reads.
3. **Shadow box's round rests on its own grid**, the wrapper that takes its arrow keys, because
   that is still in the toy; Enter does nothing there.
4. **A press inside the bar still hands on inside it**, and a toy's own `data-focus-next` may
   still name the bar, as Sea battle's Fire and Go's answers do.
