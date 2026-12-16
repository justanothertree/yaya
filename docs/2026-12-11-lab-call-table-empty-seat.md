# A versus game at a call's table waits while a seat is empty

_11 Dec 2026. Evan, 10 Dec: "Go at a call table allows pass-and-count with the other seat empty"._
_No SQL, no relay or server change: `src/lab/social/room.ts`, `table.ts` and Four in a row's own
table._

## What happened

`room.ts` paused a versus game for a seated player who was **not present** (`waitingFor` finds a
seat that is filled by somebody gone). Once that seat was **empty** — the friend pressed Stand up,
or the host freed it a minute after they went — nothing waited, and `canMove` still gave the one
left their own turns against nobody. In Go that includes the pass that, after the other side's
pass, ends the game and counts the board.

Measured on `e917b03d` with two `#dev-call` tabs on a local dev server (Playwright's Chromium,
1440): Ann plays E5, Bo passes, then Bo stands up — or opens another toy, or closes his tab with Cy
watching, and the host frees the seat 60.2–60.3 s later. Ann presses Pass…, then "Yes, pass and
count": the game is over and `lab_online_v1` reads `go: versus won 1`, a win kept against an empty
chair. The same with Bo hosting. Two more things on the way:

- At the free, the "Carry on against the computer" offer Ann had while Bo was missing
  **disappeared** (`leftAlone` also asked only for somebody gone), though the 13 Nov plan promised
  it "after 60 s".
- The same hole let the **Lamps race** be finished alone, and **Gomoku** placed Bo's G6 after Ann
  stood up.

## The rule, and why it is general

`waitsForSeat(rules, room)`: a versus game **under way** (begun and not finished — `idle`) with a
seat nobody is in. `canMove` refuses every move while it holds, before the 'any' turn is considered.
`canMove` is what the host's `decide()` and every toy's `myTurn` ask, so a modified client is
refused as well as the button being disabled; all 22 toys on the call room gate on `myTurn`.
`table.ts`'s `leftAlone` (CallTable, 21 toys) and Four in a row's own copy count the case too, so
the one left is offered to carry on, and the line says what it already said for a missing
opponent's seat. No new sentence.

A Go-only rule would have left the other 21 toys with the same hole (the Lamps race and Gomoku
above), and it would have had to live in a component, where the host's check cannot see it.

**What changes:** once a versus game is under way and a seat empties, no move from the one left —
for a turn-by-turn toy only on their own turns (on the empty seat's turns nobody could move
anyway), including a run of their own (Mancala's extra sowings); for the
Lamps race, no press. **What does not:** a game nobody has played yet can be opened by one seated
player; a finished game keeps its result when somebody stands up; together, a teammate left alone
takes every move; a Lamps racer who has gone (seat still held) never stops the other; a player back
within the minute carries on; two seated players end Go by two passes.

In Go the question goes with the move: Bo standing up while "Yes, pass and count" is asked takes it
away, and the focus goes to the status line, as for every other way the question is taken away
(`2026-11-30-lab-send-on-tap.md` §4b, where it was measured staying; noted there).

## Checked

- **Tests**, eleven red on `e917b03d` and green after: `room.test.ts` (stand up; the host's own
  move; a seat freed a minute on, then a watcher sitting and finishing it; two kept cases),
  `roomModes.test.ts` (the Lamps race), `table.test.ts` (`leftAlone` and the line), and
  `matchTurns.hook.test.tsx` (Go at a call's table: pass-and-count refused, carry on from the
  board, a watcher sitting and counting, the control; the question taken away by Bo standing up for
  both seats and by the keys; Four in a row's own table). Eight mutations — `canMove` not asking,
  "under way" read as "going", the mode ignored, either `leftAlone` not asking, Lamps exempted, only
  the client refusing, only the host refusing — each turned one to nine of them red.
- **The two-tab probe**, after: Pass disabled, no question, the line "Waiting for somebody to take
  the other seat.", the carry-on offered and kept through the free, nothing recorded — for Stand up
  (Ann hosting and Bo hosting), another toy, and a closed tab with Cy watching. Bo sitting again
  carries the same game on and two passes count it; carry on keeps E5 and Black; the control
  (nobody stands) and Bo back within the minute end the game as before. Gomoku: the opening move
  alone and both-seated moves the same as `e917b03d`; G6 refused after Ann stands.
- **375** (mobile preset, touch), **820** (the coarse rules injected, 5,501 characters) and
  **1440**: the carry-on is 219–222 × 36 px, nothing sideways; `mobileAudit` named a planted 16 × 16
  button and 600 px child first, then read 0 of everything in the toy. The call dock's own 10 px
  spill at 820 and its wordless "👥 2" are there with no table on screen, as §4b of the send-on-tap
  doc already records. With the question asked by the keys and Bo standing up, the focus lands on
  the line with its ring, and Enter there sends nothing (375 and 1440).

## For Evan — defaults

Each can be overturned in a line.

1. **The rule is every versus toy's**, not Go's alone (room.ts).
2. **"Under way" means begun**: one seated player may still make the opening move of a game nobody
   has played, as before. Making it "going" instead (`rules.turn(room.game) !== null` for
   `!idle(rules, room)`) would stop that move too, so a lone Lamps racer would get no press at all
   rather than one.
3. **A Lamps racer who has gone still never stops the other**; only an empty seat does.
4. **The one left is offered "Carry on against the computer"** (Lamps: "Carry on alone") once the
   other seat is empty in a game under way, and keeps it through the free — not before anything is
   played, where waiting for an opponent is not having been left.
5. **No new words**: "Waiting for somebody to take the other seat." for the one left, "Take the
   other seat to play." for anybody watching.
6. **A Lamps racer whose friend has gone races on alone for the minute the seat is held, then
   stops** once the host frees it, and is offered Carry on alone: 3 and this rule together. Found by
   the recheck (11 Dec) from the code, not measured.
7. **Before anything is played, a lone player gets the opening move, not the opening turn.** In a
   toy whose turn is several moves (Darts' throws, Bowling's two balls, Mancala's extra turn) that
   is one move and then the wait, where main let them finish that first turn. It follows from 2's
   wording; found by the recheck from the code, not measured.

Noticed, not changed: once a versus game is **finished**, somebody standing up turns the winner's
line from the result into "Waiting for somebody to take the other seat." (`tableLine` asks about
seats before it asks whether the game is over). The result itself is kept; only the line moves on.

_Fixed 16 Dec 2026 (Evan queued it on 11 Dec, OPEN-DECISIONS §32): a finished game's result is the
line until the next game, whoever stands up or sits down afterwards; a game still going keeps this
change's words exactly. Measured on `7b7b9f50` with two `#dev-call` tabs at Go, Ann black beating
Bo: Bo standing up gave Ann "Waiting for somebody to take the other seat." and Bo "Take the other
seat to play."; both standing gave both "Take a seat, then pick ⚔️ Versus or 🤝 Together (…)". In
the tests, the loser merely going did the same a minute later, when the host freed his seat. Asking
for the result first was not enough on its own, because the line named whoever sits in a seat
**now**: with only the order changed, the winner standing up read "🏆 Empty seat wins, 10 to 8!" in
the tests, and in the browser Bo, who had lost, read "🏆 You win" once he sat in the winner's seat.
So each tab keeps who sat as the game finished (`Room.playedBy` in `room.ts`, never
sent) and the line names them; a tab that opened the toy after the winner had gone has nobody to
name and says "Game over" with the toy's score words. Four in a row's own line, which asked in the
same order, does the same. Tests in `table.test.ts`, `room.test.ts` and
`matchTurns.hook.test.tsx`._
