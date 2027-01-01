# Live tables: friends' real-time games over the relay

Item 2 of Evan's 22 Nov list: friends on a call playing Spades for four, Stackfall, Light trails,
Night crossing and Air hockey together, live. The call channel carries who sits where; play goes
over the relay (`server/ws-server.js`) in a friends-only room, and a seated friend's browser
referees each round. It is built in steps, each one commit and releasable alone, and each adds its
section here: the reasons, and what was measured, with the date.

## Evan's answers, 26 Nov 2026

The build plan put six questions to Evan that only he could answer. His answers, which every step
below and after follows:

| Question                                           | Answer                                                                                                                 | What it changes                                                                                                                                                                                                                     |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who holds the Spades hands at a live table?        | **B: the relay deals and plays the computers.**                                                                        | No browser ever holds another seat's cards, which keeps the written rule that hidden hands need a dealer nobody can peek at. Spades gets a relay step of its own (6a): a relay deploy, and a relay restart redeals the hand in play |
| Who is "the challenger" at a live table?           | **Whoever sat down first.** If they leave, the next person to sit takes over                                           | The challenger sets the mode and the teams and presses Start. It is derived from who sat when, never elected, so a table with anyone seated always has one                                                                          |
| When may a relay change merge?                     | **Only when Render's metrics show no live connections**                                                                | Every relay merge (steps 2, 3 and 6a) waits for that reading, because a relay deploy ends every live park, bout and table                                                                                                           |
| Does the relay have its Supabase URL and anon key? | **Evan checks it himself**, on `/relay-config` as admin, along with Supabase Realtime's public access and the 👥 meter | Nothing here reads production. If either key is missing, every table answers `door-unavailable`, and setting it on Render is his change                                                                                             |
| Gust online?                                       | **No: Gust stays out of online play**                                                                                  | It stays one keyboard, or against the computer. Its puck lives on the GPU and its fluid differs by graphics card, so two machines would each see a different game                                                                   |
| Four-player Spades by turns, across days?          | **Parked:** no production SQL and no `lab-move` redeploy                                                               | The exact ask is in docs/OPEN-DECISIONS.md §25. Four friends playing together live on a call does not wait on it                                                                                                                    |

The question about Gust also named two smaller cuts: air hockey two against two (there are only
two paddles) and the Night crossing race (it belongs with the ghost race). The answer named Gust
alone, so those two stay as the plan has them, cut. Two answers in the same message are about the
party bus, not live tables, and are not recorded here.

## Step 1: who hosts a table is a question about ids

The four-chair table of step 4 needs the same answer as a call's two-seat room to "who hosts", and
the plan's rule is that it imports that answer from `src/lab/social/room.ts` rather than copying it.
room.ts asked it twice, with a sort each time: `hostOf` as `[room.me, ...room.present].sort()[0]`,
which takes a whole room, and the host-before half of `answersHello` again, of plain values. Now
`lowest(me, present)` answers it once, from ids alone, and both read it: `hostOf` is
`lowest(room.me, room.present)` and `answersHello` asks whether I am `lowest` among everybody but the
newcomer. The refactor itself (d0546785) changes nothing that goes on the wire, and the golden and
the measurements below are how that is known rather than believed.

⚠️ **The fixes that follow it DO change what clients send** (58e46345, from review, and the two
commits after it, from two verifications). A tab now hands its host the room it holds when the host
shows it lacks it, and a host shown a move made against a board newer than its own says `hello`
again, at most once a second and not in the second after its own toy opened. Both are in room.ts, which every live call game runs on (Four in a row, Reversi, Chess, Lamps and the
rest of `src/gpu/*Room.ts`), so both reach production when this branch merges. Neither reaches the
relay or lab-move.

### The golden, recorded before the change

`src/lab/social/roomWire.test.ts` plays one Four in a row game in a call over room.test.ts's
in-memory network, with fourrow.ts's own rules on the classic board and the dev call's ids (Bo
…0001, Ann …0002, Cy …0003). Ann and Cy join and sit, and three discs drop. Bo arrives to watch and,
as the lowest id, becomes host mid-game. Three more discs drop, decided by Bo. Bo leaves and Ann
hosts again; Bo comes back; Cy leaves, and a minute later the host frees Cy's seat. Every body the
rooms hand to `sendParty('lab', …)` is captured with its step and sender, along with who each tab
believes is host at the end of each step. The capture is
`src/lab/social/__fixtures__/fourrow-wire.json`: 25 messages and 9 step headings, one to a line,
36 lines and 8,370 bytes. It was written from 8b4d87ea's room.ts, before `lowest` existed. The test
compares the file byte for byte, line by line first, so a failure names the messages that changed.

- **The fixture is in `.prettierignore`.** lint-staged runs `prettier --write` on every committed
  `.json`, and prettier re-flows the 42 numbers of each `cells` array, so the bytes compared would
  have been the formatter's rather than the wire's. Measured: without the entry `prettier --check`
  flags the file, and with it `prettier --write` leaves the file's md5 unchanged.
- **Bo comes back because his first arrival cannot tell answersHello's two halves apart.** The first
  recording, with one arrival, stayed green when the hello rule was changed to count the newcomer,
  which is the old "am I host" rule that broke games in progress. Ann was both the host before Bo
  and the publisher of the room everybody held, so she answered either way, and only room.test.ts
  went red. When Bo comes back, Ann hosts a room Bo himself published, so only the host-before half
  answers him. The recording was taken again, on the unchanged room.ts, with that step in it.
- A second test reads the recording itself, so that a fixture of a game where nothing happened
  cannot pass. It checks that six discs landed, three decided by Ann and three by Bo. It checks the
  host Ann's tab saw at each step (Ann four times, Bo twice, Ann, Bo twice) and that every tab agreed
  at the end of every step. It checks that the last state is Bo freeing Cy's seat.

`src/lab/social/roomLowest.test.ts` asks `lowest` itself, from the shape of a Supabase id rather
than from a sort. Each id is a uuid built from a BigInt, and the expected host is the smallest
BigInt, so the expectation shares no arithmetic with the string comparison in the code. The test
sweeps every group of seven ids, with each member as `me` and the others in three orders: 1,344
questions. It checks that `me` counts and that an absent id is ignored however low it is. It checks
that every member of a group works out the same host from their own seat and exactly one of them is
it. The ids differ in the first digit, the last and the middle, and use the letters.

### Measured, 26 Nov 2026

- Mutations of room.ts, each made once and put back (room.ts's md5 back to the same value each
  time), counted over `src/lab/social`:

  | Mutation                                                     | Red                                                                                                                                        |
  | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
  | `lowest` sorted descending                                   | 16: the golden (28 of its lines gone, 27 new: Cy hosts), all 4 `lowest` tests, 5 in room.test.ts, 5 in roomModes.test.ts, 1 in bus.test.ts |
  | `lowest` leaving me out                                      | 28: the golden, 3 of the 4 `lowest` tests (the absent-id case rightly passes), 15 in room.test.ts, 9 in roomModes.test.ts                  |
  | ids compared by their first group only (`parseInt(id, 16)`)  | 4: the golden, 2 `lowest` tests, 1 in bus.test.ts. room.test.ts stays green: its ids `ann`, `bo` and `cy` parse in the right order too     |
  | the hello counting the newcomer, against the first recording | room.test.ts alone, 1                                                                                                                      |
  | the hello counting the newcomer, against the recording kept  | 2: the golden (2 lines gone: Ann's answer and Bo's freeing of the seat) and room.test.ts                                                   |

- At d0546785, room.test.ts and roomModes.test.ts were unchanged (same md5 as 8b4d87ea) and green:
  35 tests. The fixes below add to room.test.ts and pass the clock to every `receive`.
- Every one of the 39 `src/gpu/*Room.ts` files and lab-move's `core.ts` imports room.ts with
  `import type` only, checked by parsing every import of it.
  `node scripts/lab-move-bundle.mjs --check` passed without a rebuild, the committed bundle's md5 is
  unchanged, and the bundle names neither `hostOf` nor `answersHello`.
- The full suite: 408 files, 6,180 tests passed, 6 skipped, with the two new files' 6 tests in it.
- **The dev call**, 12:47–12:55 EST: Playwright's headless Chromium against the dev server on :5400,
  with placeholder Supabase values, one browser with a tab each for Bo, Cy and Ann. Readings came
  from the DOM (the status line, the seat cards and the canvas's own label) and from the colour
  painted at every cell's centre on each tab. A page outside the call, listening on the dev call's
  channel, read the wire. rAF fired in every tab (17–31 frames in 500 ms across the runs), so the
  canvases were painting.
  - Bo sat first and Cy second, and they played seven discs to Bo's four across the bottom. Bo
    played by keyboard. Cy played by mouse presses, and once by a synthetic pointer with
    `pointerId: 1`. Both tabs read "🏆 You win!" and "🏆 Bo wins!", with the same painted board,
    cell for cell. Every state of the game was published by Bo.
  - Ann arrived and was handed the finished board: 7 discs, "🏆 Bo wins!", the same pixels, and Bo
    first and Cy second on her cards. Bo alone answered her hello.
  - Cy asked for a new game and Bo and Cy dropped a disc each. All of it landed on all three tabs,
    in the same colours as the first game. Every state after Ann's arrival (seq 10–12) was Bo's, so
    the host was who it had been. 21 of 21 checks, three runs.
  - The same dev call with `lowest` sorted descending passed 16 of 21. Every tab still showed the
    same board, because the host was consistently the wrong person (Cy); only the wire said so.
  - **Seen in one run of three:** when Cy's presence reaches Ann before Bo's, Ann is for a moment the
    lowest id she can see, and announces the empty room she holds, at seq 0. Every tab ignores it as
    older. The refactor left `present()` untouched, so this is how the code behaved before too; it
    costs one message, and the fixes below leave it as it was.
  - **The first run read "Cy's drops do nothing", and the probe was wrong.** At 1280 × 900 the
    canvas's centre sits under the fixed call dock, so a press there lands on the dock. The probe
    now scrolls the grid into view and refuses to press unless the canvas is what is under the point.

### What review found, 26 Nov 2026

Two faults in room.ts, both older than this step, which the refactor kept exactly as they were (the
golden says so). They are fixed here because chairs.ts imports the same hello rule, and a fix made
once in room.ts keeps the two kinds of table from drifting apart.

- **A newcomer whose hello nobody answers led from an empty board for good.** Bo hosts a game with
  Cy, and Ann, a lower id, arrives: she is host at once, and `answersHello` names Bo, the host before
  her, to hand her the room. If Bo closes the toy, or his tab hangs, before her hello reaches him,
  Cy does not answer either, because Bo was still the host before Ann when the hello landed at Cy.
  Ann's empty room was older than everybody's and ignored, every move was asked of her and refused,
  and Bo's seat was never freed. So now a tab that hears **a hello from its new host that somebody
  else is to answer** owes that host its room, and so does a tab whose host **shows it a room older
  than the one it holds**: a host carrying on from a room that missed the last state before the old
  host left. The owed room goes at the tab's next `present`, every five seconds on where.ts's roster
  and whenever somebody comes or goes, unless that room or a newer one reaches it first from
  anybody. The wait keeps an arrival at its cost, because the answer the rule names arrives within
  the same hop and pays what everybody else owed.
  - **The first draft owed on the newcomer's empty room (seq 0) as well, and a dev call caught it
    costing a room.** A newcomer announces its empty room each time its roster grows, so the second
    announcement landed at Cy after Bo's answer and set the debt again, and Cy sent the game at her
    next tick for nothing. An empty room is now never a debt; the hello it follows is.
  - A late copy of the host's own earlier room, to a tab holding a newer room the host published,
    says only that it was late, and costs nothing.
- **A seat whose player's id names one of Object.prototype's keys was held for ever.** `missing`
  was a plain object, so `'constructor'` read back `Object`, `now - Object` is NaN, and NaN is never
  past `HOLD_MS`. Only a modified client can be called that. `missing` is built with no prototype
  and read with `Object.hasOwn`, because a room handed to a newcomer before their first `present`
  still holds openRoom's plain `{}`.

Measured, 26 Nov 2026, 19:30–20:05 EST:

- Every test was red first: the newcomer test (the board stayed at seq 0, two cases: Bo closing
  the toy, and Bo's tab hanging with his presence still listed), the host-behind test (Ann and Cy
  on two boards for good), and the prototype test (the seat still held after `HOLD_MS`).
- **Mutations of room.ts, 14, each made once and put back with its md5 checked, red counted over
  `src/lab/social`.** Every one went red. Never owing on a hello, 2; never owing on an older room,
  1; never sending what is owed, 3; sending it at once rather than at the next tick, 3, the golden
  among them (the answer the rule names would cost a room every time); an equal or newer room not
  paying, 2; adopting a newer room not paying, 1; an empty room counted as a debt, 1; a late copy of
  the host's own room counted, 1; owing anybody rather than the host, 1; owing with nothing to give
  (seq 0), 4 in roomModes.test.ts; a new host keeping its debt, 1; and the three ways of getting
  `missing` wrong (a plain object read with `??`, with `hasOwn`, and no prototype read with `??`),
  1 each.
- **roomWire.test.ts's recording is byte for byte unchanged**, and room.test.ts's arrival counts
  hold: 3 sends for a higher id joining, 10 for a fresh toy filling.
- **The dev call** (Playwright's headless Chromium, the dev server on :5400 with placeholder
  Supabase values, ids Al …0001, Bo …0002, Cy …0003). Bo and Cy dropped three discs, then Al
  arrived. With Bo there: Al was handed the board by Bo alone, Cy sent nothing in the seven seconds
  after, past where.ts's tick, and Cy's next disc landed on all three tabs, published by Al. With
  Bo's `lab` messages stopped at his tab, so that he stayed present and said nothing: Al was handed
  the board by Cy, once, 10.9 s after his tab opened. With the hello's debt taken out of room.ts on
  disk, the same run left Al at "Take a seat to play" with no discs after 17 s.

### What verification found, 27 Nov 2026

An independent verification of the review's fixes confirmed two faults that 58e46345 brought in,
an older stall that its new comment said it covered, and this section's own lead saying nothing on
the wire changes. Each fault has a test that failed first.

- **A roster tick between a newcomer's hello and its answer sent a whole room nobody needed.** The
  hello leaves every tab that is not to answer it owing the new host, and the answer, a hop behind,
  pays that. Paid "at the next `present`", a tick falling inside that hop sent the room first.
  Nothing was lost and every tab ended on the same room, but it happened on every live game. What
  is owed now waits `OWE_MS` (a second) from when it was owed, so `receive` takes the clock as
  `present` does (useLabRoom passes `performance.now()` to both), and `hostBehind` is that time
  rather than a flag.
- **What was owed could reach every player but a watching host, and then the table stopped.** Al
  hosts and watches. The room Bo's move made reaches Cy and is lost on its way to Bo; Al's toy
  remounts, and Bo, the host before him, answers from the room before it. Cy owes Al hers and pays
  it once, and that is lost on its way to Al alone. Both players were then ahead of their host, and
  nobody owed anybody: Cy's room said Al published it, so the late-copy rule read him as late. A
  quiet host says nothing, so every move was refused as made against a board that had changed.
  Before 58e46345 there was no repair to lose, and the first loss alone left Bo and Al on one board,
  so the game went on from it. **What shows a host it is behind is a move made against a board newer
  than its own:** the host refuses it, as before, and says `hello` again, which everybody answers as
  they would a newcomer's. A move against an older board is the ordinary race, a mover a state
  behind, and is still refused quietly.
- **The header said that should a newcomer's answer never come, whoever holds the room hands it
  on.** That is true of an answer that never went out. An answer that went out and was lost on its
  way to the newcomer alone left Cy, who heard it, owing nothing, and Bo, who sent it, with nothing
  more to do, so the newcomer hosted an empty board and refused every move. That stall is older
  than these branches: 8b4d87ea and origin/main stall the same way. The rule above covers it too,
  from the first move made against it, and the header now says which repair covers which case.
  ⚠️ _Corrected by the third verification below: in a game played by turns, and only when somebody
  can move. Lamps, and a player waiting for somebody gone, are under Left._
- **This section's lead said nothing on the wire changes**, and so did the 35-test line and the
  `present()` line. All three were true of d0546785 alone, and now say so; Left names the change.

Measured, 27 Nov 2026, 05:34–06:01 EST:

- **Red first.** On 58e46345's room.ts, 5 tests: the tick test (Cy's tick sent the game 0, 200 and
  999 ms after the hello), the lost-repair test (seqs 4, 5 and 5 after Cy's move, for good), the
  lost-answer test (Al still at seq 0), the move test in "somebody else's message" (no hello for a
  move at a newer seq), and "a host carrying on from a room that missed the last state", which now
  also asks that a look within `OWE_MS` of the debt sends nothing (it sent at once).
- **Mutations of room.ts, each made once and put back with its md5 checked, red counted over
  `src/lab/social`.** Every one went red. What is owed going at the next look again, 2; a move
  against a newer board refused quietly again, 3; a hello for every stale move, older ones too, 1;
  what is owed never paid, 4; a hello's debt timed from 0 rather than from when it was owed, 1; an
  older room's debt timed from 0, 1.
- **roomWire.test.ts's recording is byte for byte unchanged**, and room.test.ts's arrival counts
  hold: 3 sends for a higher id joining, 10 for a fresh toy filling.
- **The verification's own timed model**, 4,000 sessions a case: each link in order with a random
  hop, every tab's 5 s tick at a random phase, and the newcomer's `where` landing up to half a
  second either side of their toy mounting. Sessions that sent one room more than three:

  | Case                                    | 58e46345 | This fix | One relay, 58e46345 | One relay, this fix |
  | --------------------------------------- | -------- | -------- | ------------------- | ------------------- |
  | Bo joins Ann and Cy, hops 100–300 ms    | 228      | 59       | 162                 | 0                   |
  | the same, hops 30–80 ms                 | 86       | 34       | 47                  | 0                   |
  | with Dee watching too, hops 100–300 ms  | 452      | 137      | 320                 | 0                   |
  | Bo, the host, remounts, hops 100–300 ms | 244      | 83       | 165                 | 0                   |

  Every session left on the fix is the answer overtaking the hello at the tab that owes, which that
  model allows because every link has its own hop. "One relay" sends everything up to one server
  and down again in that server's order, over one ordered connection a tab, which is the shape of
  the call's Supabase broadcast: there the answer can overtake the hello only between two of
  Supabase's own servers. No session diverged in any column.

- **The dev call** (Playwright's headless Chromium, the dev server on :5401 with placeholder
  Supabase values, ids Al …0001, Bo …0002, Cy …0003; Bo and Cy dropped three discs, then Al
  arrived), 05:50–05:54 EST. The two runs of 26 Nov, 8 of 8: with Bo there, Bo alone handed Al the
  board, Cy sent nothing, and Cy's next disc landed on all three, published by Al; with Bo's `lab`
  messages stopped at his tab, Cy handed Al the board once, 8.9 s after his tab opened. And a third,
  for the lost answer: Al's tab dropped Bo's answer to his hello, and 7 s later Al still showed
  "Take a seat to play" with no discs. Cy pressed a column; Al said `hello` again, Bo answered, and
  Al showed the three discs. Cy's next disc landed on all three tabs, published by Al. 5 of 5. With
  the host's second hello taken out of room.ts on disk, Al stayed at no discs through both of Cy's
  presses, 3 of 5. Put back, md5 the same.
- **Gates on this tree, 05:55–06:01 EST:** `npm run typecheck`, `npm run lint` and `npm run build`
  passed. `npm run test` passed 408 files, 6,190 tests, 6 skipped: 58e46345's 6,186 and these 4.
  `node scripts/lab-move-bundle.mjs --check` passed with no rebuild, the bundle's md5 unchanged
  (3d2b8570…), because room.ts reaches lab-move as types only. `prettier --check` passed on every
  changed file. The built GpuLab chunk holds `hostBehind`, which 8b4d87ea's room.ts does not have.

### What a third verification found, 27 Nov 2026

An independent verification of f74103d1 confirmed one fault that it brought in, reached two ways;
a bound it lacked; two costs of a call that straddles the deploy; and five stalls older than these
branches, three of which room.ts's comments or this section said were covered. The fault is fixed
with a test that failed first. The rest is written down below and under Left, because old code
cannot be changed, or because a fix would be a redesign of a file every live call game runs on.

- **The host's second hello fired with nothing lost.** A host whose toy has just opened, or
  reopened, holds an empty board until its hello is answered, and every tab knows it: the ones not
  to answer owe it the room until the answer pays. A press in that hop reached the host as a move
  made against a board newer than its own, and the host said `hello` again, so whoever answered
  sent the whole room a second time. Ann pressing as Bo, the lowest id, opened the toy cost 6
  messages where production sends 4, and three impatient presses cost 12 where it sends 6, because
  a toy does not lock after a press. Nothing on screen differed, every tab ended on the same room,
  and the press was refused in both, as it always was. In the verification's model of friends
  arriving while two others press every 0.6–1.5 s, 435 of 2,000 arrivals over one relay had a
  second hello. **A host now says hello again only `OWE_MS` or more after its last hello**,
  counting the one its toy opened with: `openRoom` takes the clock, as `receive` and `present` do,
  and the room keeps when it asked (`asked`). Within that second a move against a newer board is
  refused quietly, as production refuses it.
- **Nothing bounded the second hello.** Anybody on the call, seated or not, could send moves with
  a large `at`, and for each the host broadcast a hello and the next lowest id a whole room: 100
  forged moves in 10 s drew 100 of each. The rule above bounds it at one hello a second, whoever
  sends the moves. It was the same order as an abuse that already exists (any newer state from
  anybody replaces the room), on a channel the gate keeps to friends.

**What said more than the code does**, each corrected in room.ts or under Left:

- The header said that should a newcomer's answer never go out, whoever holds the room hands it
  on. A tab the hello reached before the newcomer's `where` saw somebody else as host, and owes
  nothing.
- owes' comment, the header and the section above said the move made against the room covers the
  lost answer, "from the first move made against it". It does in a game played by turns, when
  somebody can move. Lamps never says hello again, and a table whose only player waits for
  somebody gone has nobody who can move.
- Left said a call with everybody present never reaches the change, and that the second hello
  needs a message lost. A press in the hop around an arrival or a reload reached it with nothing
  lost. With this fix it needs a loss again, or an answer slower than `OWE_MS` — and a lost answer
  is now repaired only by a press `OWE_MS` or more after the host's hello, not by the first press
  (the window's cost, below).
- Left's first stall named a state lost on its way to every player. Lost to the next mover alone,
  it stops a game of three as surely, and nobody presses at all.

Measured, 27 Nov 2026, 16:54–17:00 EST:

- **Red first.** On f74103d1's room.ts (e0a9af85's is the same file, md5 0c056367…), 2 tests: the
  new arrival-and-reload test in "somebody with a lower id joining", which got Al's hello, his
  empty room, Cy's move and Bo's answer, then a second hello and a second answer, 6 where it asks
  for 4; and the move test in "somebody else's message", which now asks that a move against a
  newer board within `OWE_MS` of the room's own hello says nothing.
- **Mutations of room.ts, each made once and put back with its md5 checked, red counted over
  `src/lab/social`.** Every one went red. No window, 2; `openRoom` not keeping the time, 2; a
  second hello not restarting the window, 1; the window ending a millisecond late, 1; never asking
  again once the toy is open, 3: the move test and both repairs the second hello is for (the lost
  answer and the lost repair).
- **roomWire.test.ts's recording is byte for byte unchanged**, and room.test.ts's arrival counts
  hold: 3 sends for a higher id joining, 10 for a fresh toy filling.
- **The verification's own models, rebuilt against this room.ts** with the mount's clock passed to
  `openRoom`. A model that does not pass it gets f74103d1's behaviour, which is why the clock is
  not optional:
  - the adversary's arrivals, 2,000 runs a delivery order: second hellos 417, 416 and 435 to 0, 0
    and 0; states on the wire over one relay 56,444 to 56,009, which is 58e46345's figure exactly;
    no owed room sent and no run disagreeing, before or after;
  - the refutation's single-relay sweep of Cy's press: 17 of 46 press times to 0; and 4,000 random
    sessions on each of two seeds, 455 and 460 second hellos to 0, Bo's rooms 2,280 and 2,277 to
    1,825 and 1,817, which are 8b4d87ea's;
  - the forged moves: 100 hellos and 100 rooms to 9 hellos and 11 rooms, every room unchanged;
  - the mixed table under Left: unchanged, a hello and a room for each of 61 presses, because the
    presses are a second apart.
- **The dev call**, 16:59–17:00 EST, the verification's own script (Playwright's headless
  Chromium, the dev server on :5401 from this tree with placeholder Supabase values, ids Bo …01,
  Ann …02, Cy …03). Ann and Cy dropped four discs, Bo opened the toy with his `lab` messages
  leaving his tab 5 s late, and Ann pressed 262 ms later. 5 messages: Ann's move, Bo's hello,
  Ann's answer and Bo's empty room twice, production's 5, where f74103d1 sent 7 with a second hello
  at +5,084 ms and a second answer. No page errors.
- **Gates on this tree, 17:02–17:06 EST:** `npm run typecheck`, `npm run lint` and `npm run build`
  passed. `npm run test` passed 415 files, 6,493 tests, 6 skipped: e0a9af85's and this one.
  `node scripts/lab-move-bundle.mjs --check` passed with no rebuild, the bundle's md5 unchanged
  (3d2b8570…), because room.ts reaches lab-move as types only. `prettier --check` passed on every
  changed file. The built GpuLab chunk holds the window (`asked===void 0` beside the second
  hello), which e0a9af85's room.ts has no field for.

**The window's cost, measured by the recheck of this fix (27 Nov 2026), and kept on purpose.** The
fixer's figures above are all from lossless models, and the window has a price under loss. Four in
a row, Al hosting and watching, Ann and Cy seated, Al's toy reopening at 60 s with Ann's answer lost
on its way to him alone: a press 200 ms or 999 ms after the reopen now sends nothing, the next one
brings Al's hello and Ann's room and is itself refused, and only a third lands; at 1,000 ms or
3,000 ms the first press repairs. f74103d1 repaired on the first press at every gap, and production
never repairs. At scale, 10% dropped and 10% delayed over 9 games × 5 scripts × 200 seeds, every
tab agreed at quiet in 5,401 of 9,000 sessions against f74103d1's 5,472, and the host was still at
seq 0 in 978 against 903; once a person pressed at quiet, 503 against 487. Production's figures for
the same runs are 4,692 and 1,714. The chaos model, whose presses come 0.6–1.5 s apart, shows no
clear difference (563 stuck runs against 558). It is kept because the second hello it removes came
with nothing lost, in every arrival with a press in flight, and the repair it slows needs a lost
answer and two presses inside a second; the next press after the second still repairs.

### Left

- After the Pages deploy, Evan plays one move of Four in a row on a call (the plan's §8). That
  reaches the refactor and nothing the fixes change.
- ⚠️ **The fixes change what every live call game's clients send, and a call with everybody present
  never reaches the change while every answer comes within `OWE_MS`.** One check by hand comes
  close: the friend with the lowest id on the call reloads the toy mid-game, and the next move lands
  on every tab. The others owe that friend the room from their hello until somebody's answer pays
  it, and a press in that hop is refused quietly, so nothing more should be sent. The room handed
  on for a debt, and the host's second hello, need a message lost on its way to one tab, which
  nobody can arrange on a real call, or an answer slower than a second. They were checked on the
  dev calls above and in room.test.ts. Nothing in this step reaches the relay or lab-move.
- ⚠️ **While a call straddles the deploy, its tabs run two room.ts files**, until each reloads, and a
  rollback makes the same mix the other way round. Two things only a mixed table does, both found
  by the verification and both ended by the stuck tabs reloading. Neither can be fixed here: old
  code cannot be changed, and a tab cannot tell which build its host runs.
  - A host on this build, behind players on production's who alone hold the newer room, asks again
    on every press and is never handed it, because production's room.ts hands a host a room only
    when it is the one to answer. Each press costs a hello and a room, about what a press that
    lands costs, at most once a second. Production freezes the same table silently.
  - A host on production's build cannot ask. A watcher on this build hands it the room it owes,
    and if that is lost on its way to the host alone, the players move ahead of a host that never
    says hello again: all-old and all-new tables carry on from the same three losses, and this one
    stops until a sit, a stand, a new game or the host's reload. 0.12% of the verification's
    light-loss runs, about the rate at which the two builds' own runs differ.
- **Older than these branches, in production now, and not fixed here:**
  - A host's state lost on its way to the player whose move it now is leaves that player's room
    saying it is the other's move, and the other's saying it is theirs, so nobody presses and
    nothing goes on the wire: 20 of 20 seeds froze on main and on this branch, a game of three.
    Lost to every player, the one who moved last presses against an older board and is refused.
    Either mends at the next change only the host can make, or at a reload: a sit, a stand, a new
    game, or somebody arriving. Nothing tells the players to do that. A host re-announcing a
    quiet room now and then would end it, at a room a table each time, which is a decision about
    traffic rather than a fix to this rule.
  - A host whose toy reopens and is handed an older room than the one it published is read as late
    by every tab holding the room it published, because the late-copy rule cannot tell a new
    session from a late copy. A sit, stand or new game it decides on the older room says nothing
    to them. A move made against the newer room now makes it ask again, in a game played by turns
    (the lost-repair test is this case).
  - **A hello that reaches a tab before the newcomer's `where` does is owed by nobody.** owes asks
    whether the hello came from my host, and until the `where` lands my host is the one before
    them. If he hangs or closes the toy before the hello reaches him, nobody hands the room on:
    Ann hosts an empty board and Cy waits for Bo. 348 of the verification's 525 hello-first runs
    never recovered, on 58e46345 and on this tree alike, against 0 of 475 with the `where` first.
    It needs no jitter: arriving by the Lab's nav link with this game as the last toy sends the
    hello first, because the toy's room says hello before GpuLab says where. Production stalls in
    both orders. Ann sitting mends it, and so does Cy's move while Bo is still listed, when it is
    hers. Proposal: a hello from somebody not yet present is remembered, and owed once their
    `where` makes them my host.
  - **Lamps, whose turn is 'any', never tells a host it is behind.** A move there is not refused
    for its board, only because the host's empty room seats nobody, so the second hello never
    fires and the table stays split until the host leaves or reopens the toy. Production does the
    same, in every game. Proposal: ask on a move made against a newer board before the 'any'
    exemption, still deciding it as now; the verification's copy mended all five scenes it tried,
    with one hello each.
  - **The second hello needs a move, and a player waiting for somebody gone cannot make one.** Al
    hosts and watches, Cy closes the toy mid-game, and Al's toy remounts; Ann's answer to it is
    lost on its way to him. Ann waits for Cy, whose seat only Al can free, and Al holds an empty
    board: 30 roster ticks over 150 s send nothing, on production and on this tree. Ann keeps
    "Carry on against the computer" while Cy is gone. It ends when Al's toy reopens and the answer
    arrives, or Ann's does. No small change covers it.

## Step 2: a Supabase outage is not a refusal, and /health says which build is running

The relay changes coming next (a `lab:` room with a friends-only door) need three things that the
relay did not have. This step adds them. No client sends or reads anything new; the one thing a
member could notice is no longer being refused for a minute after a Supabase error.

### 1. "No" and "could not ask" are different answers

`verifyToken` cached every non-2xx from `/auth/v1/user` as a refusal for 60 s (`if (!r.ok)`). For an
expired token that is right: asking again cannot change the answer. For a 503 it is wrong: a
second of Supabase trouble refused that token for the next minute, to someone who had done nothing
wrong. A friends-only door built on that could not tell "these two are not friends" from "the
database did not answer", so one day it would tell two friends they are not friends.

`server/lib/supabaseAnswer.mjs` holds the decision by itself: `sureOf(status | error)` is `'yes'`
for a 2xx, `'no'` for a 401 or 403, and `'unsure'` for everything else (5xx, 429, any other status,
a network error, a timeout, no config). `'no'` is narrow on purpose: a 404 from an RPC is a function
that is not deployed, and a 400 is a request the relay built wrongly. Neither is a fact about the
person.

In ws-server.js, `tokenAnswer` and `standingAnswer` return that three-way answer, and
`verifyToken` and `inGoodStanding` are thin wrappers that every existing caller reads exactly as
before. The one behaviour change: **only a sure answer is cached.** Standing still caches only a 2xx,
because its cache is keyed by user and a 401 there is about the token in hand.

### 2. A deploy can be checked against the commit

Render keeps serving the previous build until a new one passes its health check, and from outside
the two look the same. `server/lib/buildStamp.mjs` hashes `ws-server.js` and every
`lib/*.mjs` that is not a test (12 hex characters of sha256, in name order). The relay computes it
once at start and `/health` now returns `{ ok: true, build }`. `scripts/relay-smoke.mjs --stamp`
computes the same thing from the working tree, or from a revision with `--ref`, through the same
functions; a test fails if the smoke or the relay ever grows its own hash.

`RELAY_URL=… node scripts/relay-smoke.mjs` waits up to 90 s (`--wait`) for `/health` to report that
stamp, saying what it sees meanwhile, then sends a park hello on a fresh `park:smoke-<random>` room
and expects `welcome, host, presence, settings` and nothing else. The stamp proves the code
answering is the merged code; the hello proves that code still boots into a working relay.

Not in the stamp: dependencies. `npm install` on Render may rewrite a lockfile in place, which would
make a correct deploy look wrong, so a dependency bump alone does not change the stamp.

`/relay-config` (admin only, as before) gains `rooms: { snake, park, bout }`: counts of open rooms,
never an id. A relay deploy ends every one of them, so this is the reading to take before merging a
relay change.

### 3. The frames of today's rooms, pinned

The next step restructures `hello` and `close`, which every Snake lobby, park and bout runs on.
`scripts/relay-frames.test.mjs` starts the real relay (no Supabase, `PORT=0`, a long heartbeat) and
records exactly what each socket hears when three people join a Snake room and a park, two join a
bout and a third is refused, and a guest and then the host leave. The recording was taken on
c37cc877. Some of it is odd and is pinned anyway (the creator hears `host` and `presence` twice; a
park is told Snake's board settings; an unvouched park socket hears `host`, `presence` and `over`):
changing any of that is a decision about live clients, not a side effect.

`scripts/relay-answers.test.mjs` runs the real relay against a loopback stand-in that answers only
the relay's three questions (`/auth/v1/user`, `is_suspended`, `is_admin`). It shows a 503 followed
by a retry letting the same token in, a 401 still kept for the minute (Supabase asked once),
`/health`'s build equal to the files' stamp, and `/relay-config` counting rooms, not sockets, and
refusing anyone who is not an admin.

`scripts/relay-harness.mjs` starts the relay for both. It passes only `PATH` through, so a shell's
`SUPABASE_URL` cannot leak in, and it ends the relay when its stdin closes, so a test runner that dies
without `afterAll` leaves nothing behind.

Also fixed: two comments said a "message limiter" counted frames per socket. There is no such
thing. There is a size cap on every frame and a window for each of chat, walk, boss, bstep and step.

### 4. A frame is refused at the size of the largest real message (added 26 Nov 2026)

The relay already gave `ws` a `maxPayload`, which refuses a frame on its declared length before
buffering it and closes that socket with 1009. It was `MAX_MSG_BYTES`, 32,768. What nobody had
asked is whether every frame a real client sends fits under it, so every sender was read: Snake
(`src/game/manager.tsx` through `src/game/net.ts`), the park (`src/park/room.ts`), a bout
(`src/pets/boutRoom.ts`), and the Lab frames of the next step (`lab {d, to}`, with `d` at most
4,096 UTF-8 bytes, so even a `d` made entirely of control characters, each escaped to six bytes, is
under 25 kB on the wire). The largest by far is Snake's `preview`, sent every tick: the whole board,
one `{x, y}` per snake cell and per apple. The apples box goes up to every free cell, so a full
board carries a point for every cell.

**At 32 KiB a real frame did not fit.** On the Huge board (48 × 48) with the apples box at its own
maximum, the first preview is over the cap, and the relay closed that player's socket with 1009 on
it. The player drops out of the room, and the most the client says is "Lobby offline — continuing
solo", which is not the reason. At the largest grid `sanitizeSettings` keeps (60), which every
honest client in a room plays once the host's settings say so, the preview is about 55 KiB.

**The cap is 64 KiB now**, in `server/lib/frameCap.mjs`, imported by the relay and by the stub,
with the derivation in its header. The length check inside `handleMessage` uses the same number and
so can never fire while `maxPayload` is set; it stays as the rule written where the message is read.
Every other kind is far smaller: a park creature or boss is held under `MAX_LOOK_BYTES` (12,000),
and a chat line under 300 characters.

**The stub's pipe is as wide as the real one.** It had no `maxPayload` (so `ws`'s 100 MiB default)
and no `error` listener on its sockets. With a cap and no listener, one oversized frame ended the
whole stub, because `ws` reports a frame past the cap as an `error` on that socket and nothing in
the stub caught it. It has both now.

**Every door that asks Supabase fails closed, and a test says so.**
`scripts/relay-fail-closed.test.mjs` runs two real relays, one against a loopback stand-in that
answers 5xx or never answers, and one with no Supabase configured. The park and bout door (token,
then standing), `/ice`'s TURN relay (token) and the admin gate (`is_admin`, as `/relay-config` asks
it) are each asked while Supabase cannot answer, three ways, and each refuses. A refused park socket
hears no roster, is told `members-only` when the window closes, and nothing it says reaches the
member who was let in. Each case also shows it asked the question it is about: a standing case
passes the token first, and a timeout case shows the stand-in heard the relay hang up. The same
stand-in lets a good token, a member in good standing and an admin through, so the refusals are not
a door that refuses everybody. `OUTBOUND_TIMEOUT_MS` and `PARK_VOUCH_MS` can be shortened by the
environment for that test and never lengthened: a shorter wait can only turn an answer into a
refusal.

`scripts/relay-frame-cap.test.mjs` builds the largest preview with the real engine at the largest
grid the relay keeps, sends it through the real relay, and then sends a frame of exactly the cap
and one byte more: the cap is read, one past it closes that socket with 1009, and the two left in
the room go on talking through a relay whose `/health` still answers.

Found, not fixed: `hostOfParkRoom` caches a failed lookup of a hosted park's owner as "no owner"
for the life of the process (`parkHosts` never expires), and its service client has no timeout. That
fails closed, since a scene from anyone but the owner is dropped, but one Supabase blip on a hosted
park's first scene leaves its real host unable to set the scene until the relay restarts. It is the
same mistake this step fixed for tokens, on a path the Lab does not use.

Measured, 26 Nov 2026:

- From the real engine with the apples box at its maximum, the first preview over five seeds was
  35,213–35,443 bytes at 48 × 48 and 55,449–55,639 at 60 × 60. A board with a point on every cell
  is 36,127 bytes at 48 and 56,743 at 60, with a 64-character name of three-byte characters. 64 KiB
  is 15% above the last.
- The stub on this tree, probed by hand: a frame of exactly the cap was forwarded; one past it
  closed that socket with 1009, the other socket stayed and a new one could open. With the new
  `error` listener taken out, the same frame ended the stub (exit 1) and dropped the other socket
  (1006).
- Mutations, each made once and put back:

  | Mutation                                                        | Red                                           |
  | --------------------------------------------------------------- | --------------------------------------------- |
  | the cap back to 32,768                                          | the largest-frame case                        |
  | `maxPayload` one byte short of the cap                          | the exact-cap case                            |
  | the handler's check as `>=`                                     | the exact-cap case                            |
  | no `maxPayload`                                                 | the one-past case                             |
  | no `error` listener on the relay's sockets                      | nothing: the process-wide backstop holds      |
  | no process-wide `uncaughtException` backstop                    | nothing: the socket's listener holds          |
  | both of the above                                               | the one-past case (the relay went down)       |
  | an unanswered token check let in as a provisional user          | 7 fail-closed cases (park, bout, /ice)        |
  | an unanswered standing check read as good standing (`!== 'no'`) | the 4 standing cases                          |
  | both of the above                                               | 13, the unconfigured park and bout among them |
  | the admin gate refusing only a definite no                      | the 3 admin cases                             |
  | the token check with no timeout                                 | the 3 token-timeout cases                     |
  | good standing never granted                                     | the whole file (the witness is never let in)  |
  | `is_admin` never true; `/ice` never giving the relay            | the admin control; the /ice control           |

### Measured, 23 Nov 2026

- A local relay on this commit's `server/` answered `curl :8080/health` with
  `{"ok":true,"build":"8c74a7df8917"}`, and `node scripts/relay-smoke.mjs --stamp` printed
  `8c74a7df8917`. The smoke against it (`RELAY_URL=ws://127.0.0.1:8080`) said ok, and the park
  hello heard `welcome, host, presence, settings`.
- The smoke failed, as it should, in three cases:
  - a newline appended to `lib/r2ops.mjs` with the relay not restarted: "build 8c74a7df8917, not
    this one yet";
  - c37cc877's relay: "an answer with no build in it";
  - nothing listening: "unreachable".
- The full suite passed: 400 files, 5,882 tests, 7 skipped. Both relay-process tests passed five
  runs in a row, and a vitest killed with SIGKILL mid-run left no relay behind.
- Mutations, each made once and put back:

  | Mutation                                               | Red                                         |
  | ------------------------------------------------------ | ------------------------------------------- |
  | an extra field on `welcome`                            | all 3 relay-frames cases                    |
  | a second `settings` frame on hello                     | all 3 relay-frames cases                    |
  | caching an `'unsure'` token answer (the old behaviour) | the 503 case                                |
  | never caching                                          | the 401 case                                |
  | parks counted as Snake                                 | the room-count case                         |
  | `/health` without `build`                              | the /health case                            |
  | the admin gate open                                    | the room-count case (200 where 403 was due) |
  | the stamp without its sort                             | the order case                              |
  | names and texts plainly concatenated                   | the name/text case                          |
  | only ws-server.js stamped                              | 4 buildStamp cases                          |
  | test files stamped                                     | the test-file case                          |
  | a copied hash in the smoke                             | the one-module check                        |
  | the smoke stamping other files                         | the smoke's run-and-compare                 |
  | a 5xx read as `'no'`                                   | the outage case                             |
  | every non-2xx read as `'no'` (the old `!r.ok`)         | 2 supabaseAnswer cases                      |

### Left

- **After merging, once Render's metrics show no live connections (Evan's rule, above):** run
  `RELAY_URL=<the relay> node scripts/relay-smoke.mjs --ref origin/main`. Nothing in this step
  touched the deployed relay.
- **Then Evan reads `/relay-config` once, as admin.** It shows whether `has.SUPABASE_URL` and
  `has.SUPABASE_ANON_KEY` are true. Its new `rooms` counts show whether anybody is mid-game before
  the next relay merge.

## Step 3: a Lab table room — friends only, opaque, and silent to anyone not let in

The relay gains one kind of room, `lab:` and 22 base64url characters: a random code that only the
people on one call are sent. Friends at a live table will send their game's messages through it.
**It ships dark.** No client opens one yet, so nothing a member does changes.

### The door, in one file

Every decision about a Lab room is in `server/lib/labDoor.mjs`, which is pure: what an id looks
like, which frames a room takes, how big and how fast they may be, what the door answers, and what
anyone hears. `ws-server.js` does the wiring, and so does the stub relay. Neither keeps a copy of
any rule.

The door asks three questions in order: is the token good, is the account in good standing, and is
the joiner friends with every account already let in. Each answer is `'yes'`, `'no'` or `'unsure'`
(step 2's `sureOf`). The verdict:

- a refused token, or a suspended account: `members-only` (never "suspended": the check exists to
  keep a suspended account out, not to announce a suspension to whoever holds the code);
- a definite `false` from `are_friends` with anybody present: `not-friends`;
- anything Supabase did not answer (a 5xx, a timeout, a NULL, a 401 on the friends call, no
  config): `door-unavailable`. The client will retry that one. It is the only way the door can
  avoid telling two friends they are not friends.

`are_friends` is asked pair by pair, as the joiner, with the joiner's own token, in parallel, for
every account let in except their own. `are_friends(me, me)` is false, so a person's second tab
would otherwise be refused from their own table. Definite answers are cached for a minute, keyed by
the pair.

### Two strangers arriving together

"A friend of everyone already in" can let in two people who are not friends with each other, if
both are checked against a room that does not yet hold the other. Two locks:

1. **A chain per room.** Admissions in one room run one at a time, so the second arrival is checked
   against a room the first is already in.
2. **The room is read when the answers arrive.** Anybody let in while the questions were on their
   way is asked about too, and the admission happens in the same turn as that last read.

Either lock alone keeps the race safe. Each has its own test that goes red without it, and the race
itself goes red only when both are removed.

### Silence

- An arrival hears `welcome {id}` and nothing else. The room hears nothing about it. A hello
  behaves the same whether or not the code is in use: it never answers `room-not-found` or
  `lab-full`, and nothing at a knock counts who is at the table (second review, below). The one
  exception is a relay already holding its 500 rooms, which answers a new code `too-many-rooms`
  and a used one `welcome` (Left, below).
- A Lab room accepts `auth` and `lab` and drops everything else before the relay's switch, every
  case of which broadcasts without asking who is listening (Snake's chat, `name`, `preview`…).
- Let in: the newcomer gets `labin {who: [{from, uid}]}` and the others get `lab-here {from, uid}`.
  Leaving: `lab-gone {from}`, to those let in, and only if the leaver had been let in. Account ids go
  only to people let in, who already see them on the call.
- A refusal is `error {code, message}` and a close. The socket is taken out of the room at once,
  not when the close completes.
- `list` never shows a Lab room. The debug log never prints one, and nothing logs an account id.
- A malformed `lab:` id is `bad-room` and becomes no room at all. Before this, it would have become
  a Snake room, listed in the lobby.

### Timers and limits

- **The silent-socket timer (12 s)** closes only a socket that never sent `auth`. A socket whose
  check is running, or queued behind somebody else's, is never closed by it: Supabase can be slow,
  and the chain means a friend can still be waiting when the timer fires.
- **One table per socket, for life.** The timer runs from a socket's one Lab hello. Any later
  hello to anywhere else is `one-table` and a close, so no hop can start the timer again (added 26
  Nov, below). **And only as its first room:** a socket that has been in a park, a bout or a Snake
  room is `one-table` at any `lab:` id, because it carries that room's timer and auth slot with it
  (second review, below).
- **The door's own deadline (40 s from the `auth` frame)** bounds such a socket instead, and ends
  in `door-unavailable`.
- **Per table:** 8 let in (`lab-full`, at the door, after the token and the standing). Nothing
  counts sockets at the hello and nothing makes way: a socket that never signs in is bounded by
  the 12 s timer, which nothing restarts, and the connection gate (second review, below).
- **Live tables:** at most 6 rooms with two different people let in. A seventh, opening or
  becoming live, gets `lab-busy`, given at the door, never at hello, so a full relay cannot be used
  to test whether a code exists. Rooms nobody was let into do not count, and nor do rooms holding
  one person, so neither strangers nor a member alone can fill the cap.
- **Per account:** 2 tables and 4 sockets at most, across the relay (`too-many-places`), counting
  every socket let in and every one still waiting at a door, from the moment it joins a room's
  chain. One past that is refused at once, never in its turn (added 26 Nov, below). A tab moving
  tables while its old link closes, and a phone beside a laptop, fit with room to spare.
- **`lab` frames:** a non-empty string of at most 4,096 UTF-8 bytes (measured in bytes, not
  `.length`). A `to` must name somebody let into this room, or the whole frame is refused rather
  than sent to everybody. Windows of 50 a second per socket, 50 per account wherever it sends
  from, 100 per room and 150 across all Lab rooms; anything over is dropped without a word. An
  account's window is kept until its last second is over, so closing and reopening does not reset
  it. A frame that would reach nobody but the sender's own tabs goes nowhere, and is dropped
  before any window is charged. `from` and `uid` are written by the relay.
- `LAB_VOUCH_MS` and `LAB_DOOR_MS` can shorten the two timers for a test, never lengthen them.

`/relay-config` (admin only) gains `rooms.lab` and `rooms.labLive`: counts, never an id.

### The stub

`scripts/park-stub-relay.mjs` gains Lab rooms that import `labDoor.mjs` and stub only Supabase's
three answers. A dev tab sends `stub-who {uid, friends}` in place of the session it has no token
for. Token and standing are then yes, and two people are friends only when each one's list names
the other. The real relay never hears `stub-who`: `kindAllowed` refuses it. `STUB_WAKE=ms` holds
every socket opened that long after start, as a free relay asleep does. `STUB_KILL_AT=ms` exits once,
as a deploy does. The stale comment about scenes is corrected: the real relay does drop a scene
from anybody but the park's owner.

`STUB_ASK=ms` makes every friends answer take that long, as a round trip to Supabase does (added 26
Nov, third review, below). At 0 every answer is ready in the turn it is asked, so a door there
never has two checks waiting: its queue cannot be seen at all, and nor can the bound on what one
account may have in it. The stub counts an account's waiting arrivals across tables the relay's way,
through the same `held`.

**A known difference: a Lab hello after a hello the relay refuses.** The first-room rule is
`helloAgain`'s third argument, "this socket is in another room". The stub passes `roomId !== null`
and the relay `!!joinedRoomId`, and each is true exactly when that server has welcomed the socket
into a room that is not a Lab table. They part because the stub welcomes every non-Lab hello, while
the relay refuses some and leaves the socket where it was: `room-not-found` without `create`,
`room-full`, `bout-full`, `too-many-rooms`. After one of those, the relay welcomes a Lab hello and
the stub says `one-table`, because by its own state the socket really is in a park. So no one-line
change to the argument is faithful; only teaching the stub the relay's refusals would be, and that
is outside the Lab door. It is older than this step: on main the stub already welcomes the hellos
the relay refuses. Measured with the confirmer's probe on b8d0f537 and on this commit's tree
(18:40–18:41 EST): a fresh socket and a socket in a room made with `create` agree; after
`room-not-found`, `room-full` and `bout-full` the relay said `welcome` and the stub `one-table`; at
`too-many-rooms` the relay refused the Lab hello as well, for its own reason.

### Tests

| File                               | Asks                                                                                                                                                                                                                                                                                                                                                                | Runs in              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `server/lib/labDoor.test.mjs`      | every rule directly; tests 2.6–2.14, the race in 8 resolution orders                                                                                                                                                                                                                                                                                                | `npm run test`       |
| `scripts/relay-frames.test.mjs`    | the real relay, no Supabase: a Lab arrival hears `welcome` alone, the room hears nothing, the timer's sentence and close; `bad-room`; `list`. The Snake, park and bout goldens are unchanged. A park's timer stays in the park when its socket moves (a relay of its own, `PARK_VOUCH_MS` 600)                                                                      | `npm run test`       |
| `scripts/relay-lab.test.mjs`       | the real relay against a loopback stand-in for Supabase: the wiring, case by case                                                                                                                                                                                                                                                                                   | `npm run test`       |
| `scripts/park-stub-relay.test.mjs` | the stub imports the door and keeps no copy; it refuses to start unasked; `STUB_WAKE`; friends meet, one-sided lists do not; silent sockets push nobody out; own tabs are no audience; a window outlives a reconnect; a park socket is `one-table` at a Lab id and its park hears `over`; with `STUB_ASK`, one account's knocks past its places are refused at once | `npm run test`       |
| `scripts/lab-door-probe.mjs`       | the real relay against a **real local Supabase**                                                                                                                                                                                                                                                                                                                    | by hand, below       |
| `scripts/relay-smoke.mjs`          | after a deploy: a token-less knock on a fresh table                                                                                                                                                                                                                                                                                                                 | by hand, after merge |

### The real door without production, 23 Nov 2026

`dockerd`, then the pinned CLI (2.122.0) on a scratch copy of `supabase/` with storage, realtime,
studio, analytics and edge_runtime disabled. GoTrue issued every session and PostgREST ran
`is_suspended` and `are_friends`. The cast: Ann–Bo and Ann–Cy friends, Bo–Cy not, Dee suspended,
Eve nobody's friend. The relay was this commit's, run with the local URL and anon key.

`scripts/lab-door-probe.mjs --then-stopped`: **28 of 28**. This commit's `server/` stamped as
`1bfe5ce9dd58` then; a local relay on it answered `/health` with that build, and `relay-smoke.mjs`
against it said ok, the Lab knock included (welcome alone, not listed, the sentence and a close at
12 s). Rebased on 26 Nov onto the frame cap (step 2's section 4), it stamps as `e880fa06a1e7`, and
the same smoke against a local relay on it said ok, the Lab knock included.

- Bo and Cy sent together against Ann alone: exactly one let in, the other `not-friends`.
- Ann and Bo met, each told of the other by account id, and each got the other's `lab`.
- Cy was refused `not-friends` while Bo was in, and Ann and Bo heard nothing.
- Second tabs for Ann and Bo, each on a second session, were let in.
- `to: Bo` reached both of Bo's sockets and neither of Ann's.
- Dee got `members-only` and never the word "suspended".
- A silent socket was closed at 12.0 s. A socket whose token and standing were each held 7 s by a
  forwarding proxy was not closed at 12 s, and was let in at 14.1 s. A friends call could not be
  held past 12 s, because the relay gives up on any fetch at 8 s. So the plan's "15 s delay on the
  friends call" became a hold on the two questions before it.
- With the stack stopped (`supabase stop`), Eve, who is not Ann's friend, joined Ann's table 1–2 s
  after her token and standing were checked, so the question that failed was the friends one. She
  was told `door-unavailable`. A session the relay had never seen got the same. Ann heard nothing.

Made red:

- With the friends check removed, 4 of 22 failed, the race letting both in ("in, in").
- With the friends call's failure read as a no, Eve was told `not-friends` with Supabase down (27 of
  28).

### Mutations, each made once and put back

| Mutation                                                            | Red                                                               |
| ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `isLabId` without anchors                                           | 1 (2.6)                                                           |
| `readLab` measuring `d.length`                                      | 1 (2.7)                                                           |
| the windows off by one (`<=`)                                       | 3 (2.8)                                                           |
| `unsure` read as a refusal of the person                            | 3 (2.10)                                                          |
| the timer closing every unvouched socket                            | 1 (2.11)                                                          |
| asking `are_friends(me, me)`                                        | 2 (2.12)                                                          |
| every Lab room counted toward the cap                               | 1 (2.13)                                                          |
| `chat` allowed                                                      | 1 (2.14)                                                          |
| no chain                                                            | 1, the chain's test                                               |
| the room read once, before the answers                              | 1, the re-read's test                                             |
| both of those                                                       | 10, the 8 race orders among them                                  |
| Lab hellos routed through today's path (the plan's mutation)        | 4 relay-frames cases                                              |
| `chat` let through to the shared switch                             | 1 relay-frames case                                               |
| relay: the timer closing a socket being checked                     | 2 relay-lab cases                                                 |
| relay: `to` ignored                                                 | 1                                                                 |
| relay: a 401 on `are_friends` read as no                            | 1                                                                 |
| relay: an unsure friends answer cached                              | 1                                                                 |
| relay: liveRoomsFull given nothing to count                         | 1                                                                 |
| relay: no 16-socket cap                                             | 1                                                                 |
| relay: no windows                                                   | 1                                                                 |
| relay: no deadline                                                  | 1                                                                 |
| relay: `pairsToAsk` keeping the joiner (asks `are_friends(me, me)`) | 4: every case with a second tab                                   |
| relay: a door (chain) per socket instead of per room                | 1, the race                                                       |
| relay: `from` taken from the frame                                  | 1                                                                 |
| relay: a socket not let in forwarding                               | 1                                                                 |
| stub: its own copy of the id rule                                   | 1                                                                 |
| stub: friends always yes / a one-sided list as friends              | 1 each                                                            |
| stub: `STUB_WAKE` ignored                                           | 1                                                                 |
| stub: no `PARK_STUB_RELAY` guard                                    | 1                                                                 |
| smoke: a relay without the Lab hello                                | exit 1, "heard welcome, host, host, presence, presence, settings" |

### The review's findings, each with a test that failed first (26 Nov 2026)

A security review of this step found three ways round the door's limits. Each was reproduced on
the step's tip (7bea327a) by a new case in `scripts/relay-lab.test.mjs`, against the real relay and
the stand-in, before anything was changed. All seven new cases were red there.

**1. A socket that never signed in could stay at a table forever.** Each hello made a new entry and
a new 12 s timer, and leaving cleared the old one. So a socket that hopped to any other id and back
inside the timer was never closed, and sixteen of them kept a table's friends out with `lab-full`.
On the tip the hopping socket was still open after three times the timer, and a friend knocking on
a table full of silent sockets was refused.

- A socket that has knocked on a Lab table goes nowhere else (`helloAgain`): the same id again is
  ignored, and anything else is `one-table` and a close. The timer belongs to the entry, and a
  socket has only one entry.
- At 16 sockets, a knock takes the place of the longest-silent socket (`crowdedOut`), so sockets
  nobody has let in can never shut out the people the table is for. A socket being checked never
  makes way: a slow Supabase must not turn into a refusal. **Withdrawn the same day:** "longest"
  is only longest among the silent, and the second review below pushed a friend out with it.

**2. One member with no friends could take the relay-wide limits.** A member alone at a table had
nobody to be checked against, so the friends question was trivially yes, and a room with anybody
let in counted as live. Six lone tables made every new table on the relay `lab-busy`. A frame was
charged to every window before the relay looked for anyone to send it to, so three lone members
sending to nobody filled the relay's 150 a second. On the tip, six lone members read as six live
tables, a third lone table was let in, and a real table's other player heard 0 of 20 moves
during the flood (1 of 20 when one account flooded from four tabs).

- A room is live only with two different people in it (`isLive`). The cap is asked when a room
  opens and again when it would become live.
- One account is let into 2 tables and 4 sockets at most (`placesFull`), asked before any friends
  question and again just before letting in, since other tables' doors do not queue behind this
  one's.
- A frame that reaches nobody is dropped before it is charged. One account has its own window of
  50 a second, a third of the relay's, wherever it sends from (`charge`). The second review below
  found both still open: a frame to the sender's own second tab reached somebody, and the window
  was forgotten with the account's last socket.

**3. A door check could finish for an entry that no longer existed.** Ann's check was running when
she hopped away and back. The check still found the same socket in the same room, so it let in her
OLD entry: the room was told `lab-here` about somebody who could neither send nor receive, the new
entry's timer was cleared, and when she left, nobody was told. Every await in the check now also
asks whether the room's entry is still the one it is answering for. The one-table rule stops the
hop as well, so either lock alone holds.

The reviewer's own scripts, re-run on the fixed relay with the production 12 s timer: 0 of 16
hopping sockets were still open after 40 s (it had been 16 of 16), and a friend at that table
heard `welcome` (it had been `lab-full`). The ghost was refused `one-table`, and the room heard
nothing. A lone member's third table was refused. During a flood the real table heard 20 of 20
moves (it had been 4 of 20), and a new table opened (it had been `lab-busy`).

Mutations, each made once and put back:

| Mutation                                           | Red                                                  |
| -------------------------------------------------- | ---------------------------------------------------- |
| a hello elsewhere allowed again                    | 1, the hop case                                      |
| no making way: a full table is `lab-full`          | 1, the silent-table case                             |
| a socket being checked may make way                | 2: the checking-table case and the pure rule         |
| the newest silent makes way, not the oldest        | 1, the pure rule                                     |
| a lone room counts as live                         | 6: the lone-tables case, the six-tables case, 4 pure |
| no per-account limit                               | 5: relay, stub, 3 pure                               |
| the table limit one too loose                      | 4: relay, stub, 2 pure                               |
| a frame to nobody charged                          | 1, the lone-flood case                               |
| no per-account window                              | 1, the one-account flood case                        |
| a refused frame charged anyway                     | 2: the one-account flood case and the pure rule      |
| no same-entry check                                | nothing: the one-table rule holds                    |
| no same-entry check, and a hello elsewhere allowed | 2: the hop case and the ghost case                   |

The real door (`dockerd`, the pinned CLI on the scratch copy, as above) gained three checks: a lone
member let in at two tables and told `too-many-places` at a third, and a socket that knocks on
another table while its token is held is told `one-table`, with its answers, when they arrive,
letting nobody in. `lab-door-probe.mjs --then-stopped`: **31 of 31**. With the one-table rule, the
same-entry check and the per-account limit all taken out, 22 of 25, the three new checks red: no
`too-many-places`, two welcomes where `one-table` was due, and Ann hearing `lab-here` twice.

### A second review's findings, each with a test that failed first (26 Nov 2026)

An independent review of the fixed step (8c97511d) made nine findings, and a verifier reproduced
each against the real relay with the production timers. They are seven holes: one report was T1
and T2 together, and SEC-5 was half of T3. Every one now has a case that
was red on 8c97511d: **16 of 99** across the pure file, `relay-lab`, the stub's and `relay-frames`.
All 99 pass after. **No new error code:** the client still words the same eight.

**1. Making way was itself the hole (SEC-1, SEC-2).** At 16 sockets a knock pushed out the socket
silent longest, and that is only longest among the silent. A stranger with the code and no account
kept a table at sixteen with sockets that never spoke. When a friend knocked, one of them was pushed
out, which told the stranger somebody had arrived. Fifteen hellos that landed before the friend's
`auth` made the friend the oldest silent socket, so he was told `lab-full` ("eight people
connected", with two there) on every attempt. The same rule counted heads: twenty knocks at a code
nobody used pushed out 4 of the stranger's own sockets, and 7 at a table with three sockets let in.

- The hello counts nothing and nothing makes way. `crowdedOut` and the 16-socket cap are gone.
  The door's eight, after the token and the standing, is the only count at a table, so only the
  door says `lab-full`. The cap bounded nothing the relay pays for: a code costs nothing to mint,
  so those sockets go to another table. A socket that never signs in is bounded by the 12 s
  timer, which nothing restarts, and by the connection gate (30 a minute per address, 240 in all).
  **That was not so** (third review, below): the cap also held a room's chain of door checks to
  about fourteen, and without it one account queued 390 at one table.
- The review suggested a floor instead: only a socket silent for 6 s may make way, and otherwise
  the knock is refused. Tried as a mutation, it turned the same four cases red, and in the burst
  case it was the friend's own knock that got no welcome. Sixteen fresh silent sockets, renewed
  every 6 s, would turn every friend away, which is the hole the first review closed.
- The cases: a friend's welcome, then fifteen knocks, then his `auth`: he is let in and nobody is
  told `lab-full`; on 8c97511d he was pushed out. Twenty fresh silent sockets and a friend: let in,
  and nobody makes way. A stranger's twenty knocks hear the same at a used code and an unused one.
  Beside sixteen sockets being checked, a seventeenth is welcomed. The stub has the silent-table
  case too.

**2. One person's own tabs were an audience (SEC-3).** A frame that reached only the sender's second
tab had reached somebody, so it was charged. Three members, each alone at a table with two tabs,
filled the relay's 150 a second between their own tabs. On 8c97511d the real table's other player
heard 2 of 20 moves (0 of 20 on the first run).

- A frame goes nowhere and costs nothing unless it reaches somebody else (`reachesAnother`). One
  that does reach somebody still goes to the sender's other tabs too.
- The case "one account cannot take the relay's window" flooded only between one account's own
  tabs, so this fix would have left it testing nothing. The verifier showed it staying green with
  the per-account window removed. It now floods to two friends at two live tables, and goes red
  without the window.
- This closes the route, not what it led to. Three accounts that each reach somebody else are
  charged, as they should be, and still fill the 150. The verification below measured it, and it
  stays open (Left).

**3. An account's window was forgotten while it was still full (SEC-4).** It went with the account's
last socket. So fifty frames, a close, a new socket (let in at once, from the caches) and fifty
more inside the same second got 100 frames to the peer. A window is now forgotten only once its
last second is over (`forgetSpent`, on a leave and on the heartbeat), and the peer hears 50.

**4. A park's state followed its socket into a Lab table (T1, T2).** Two pieces of it:

- The park's members-only timer belongs to the connection, and leaving a room never cleared it.
  A socket let in at a Lab table was told "The park is for people with an account on the site"
  12 s after its park hello, and stayed in.
- The socket's one auth slot also belongs to the connection. A Lab `auth` sent while a park `auth`
  was still on its way was dropped unasked, and the silent-socket timer closed a good token as
  `members-only`.

The fixes:

- A Lab table is now a socket's first room as well as its only one. From any other room, a
  `lab:` id is `one-table` and a close (`helloAgain`'s third argument). An honest client opens a
  link per table visit (`NetClient.connect`), so it never meets this.
- Leaving a room clears the park's timer. That half is older than the Lab: on main, a socket that
  walked from a park into a Snake room was told the park's sentence there, and one that walked
  into the next park was told it twice. No shipped client moves a socket between rooms, so nobody
  has seen it.

**5. The stub kept a park socket in its park (SEC-5, T3).** A park socket that knocked on a Lab
table kept hearing the park's `walk` and `look` at the table. A refused one was never taken out of
the park: no `over`, and every later roster still named it. The stub now has the first-room rule
through the same `helloAgain`. Its `labRefuse` forgets only a Lab room, so the close tells the park
`over` and `presence`, as the relay's does.

Mutations, each made once and put back by checksum:

| Mutation                                                      | Red (of 99)                                                |
| ------------------------------------------------------------- | ---------------------------------------------------------- |
| 8c97511d's 16-socket cap and making way, put back             | 4: fresh fill, the burst, the head count, the checked ones |
| the review's floor in its place (silent half the timer first) | the same 4, with the friend's own knock never welcomed     |
| leaving a room keeps the park's timer                         | 1, the relay-frames hop                                    |
| relay: the hello not told the socket is in another room       | 2, both relay-lab hop cases                                |
| stub: the same                                                | 1, the stub's hop                                          |
| `helloAgain` ignoring it                                      | 4: relay 2, stub 1, pure 1                                 |
| stub: `labRefuse` forgetting the park                         | 1, the stub's hop (no `over`)                              |
| relay: a frame to one's own tabs charged and sent             | 1, the lone-tabs flood                                     |
| stub: the same                                                | 1                                                          |
| `reachesAnother` true for anybody at all                      | 3: relay, stub, pure                                       |
| relay: the window forgotten with the account's last socket    | 1, the reconnect case                                      |
| stub: the same                                                | 1                                                          |
| `forgetSpent` forgetting every window                         | 3: relay, stub, pure                                       |
| relay: no per-account window                                  | 2: the one-account flood, the reconnect case               |
| stub: the 16-socket cap and making way, put back              | 1, the stub's silent table                                 |

The real door, run as above (`dockerd`, then the pinned CLI 2.122.0 on the scratch copy):
`lab-door-probe.mjs --then-stopped` gave **31 of 31** on this tree. The stack was stopped at its
prompt and its volume kept. The probe sends only Lab hellos, and none of these fixes changes what
it asks, so it shows that nothing else moved. The new cases are the stand-in's. This tree's
`server/` stamps as `84892a068aac`; 8c97511d's was `fa9497ce5d8d`.

**What the verification of this fix found (26 Nov 2026).** An independent verification of this fix
on 96a85568 (main merged into 4c7904b4; the merge left `server/` alone) confirmed one defect. It is
minor, and it is not new: it is the Left item "150 a second across the relay is three accounts'
worth". `reachesAnother` closes the own-tabs route. An account that reaches a friend let in at its
table, silent or not, is charged honestly, so three such accounts fill the window as before. The
verifier's probe, copied and run again here on 96a85568's `server/` at 17:59–18:00 EST, agrees:

| While this floods, Ann sends Bo 20 moves at another live table    | Bo heard                |
| ----------------------------------------------------------------- | ----------------------- |
| nothing                                                           | 20                      |
| one account, then two, each with a silent friend at its own table | 20, 20                  |
| three such accounts, three again, and four                        | 1, 1, 1                 |
| three accounts friends with each other, at two live tables        | 1                       |
| SEC-3's own shape: three lone accounts, two tabs each             | 20, none of theirs sent |
| three accounts with silent friends, at an honest 40 a second      | 20                      |
| four honest players at 40 a second, at two live tables            | 16                      |

Bo heard all 20 again within 1.2 s of every flood stopping. The verifier also found a Snake room's
chat untouched during a three-account flood (5 of 5), since only `labForward` charges this window,
and 8c97511d giving the same 1 of 20: the fix made nothing worse.

**No code is changed for it, because everything that closes it is a choice about cost.** Three
copies of the relay, identical but for `LAB.globalHz`, run side by side at 17:58–17:59 EST:

| Bo heard, of Ann's 20, while…                              | 150 (now) | 300 | 600 (`rooms × roomHz`) |
| ---------------------------------------------------------- | --------- | --- | ---------------------- |
| three accounts flood, each with a silent friend            | 1         | 20  | 20                     |
| four such accounts                                         | 1         | 20  | 20                     |
| three accounts friends with each other, at two tables      | 1         | 20  | 20                     |
| two tables of two friends both flooding (four accounts)    | 1         | 20  | 20                     |
| three such tables (six accounts)                           | 1         | 1   | 20                     |
| five such tables (ten accounts: with Ann's, the relay's 6) | 0         | 1   | 20                     |
| four honest players at 40 a second, at two tables          | 16        | 20  | 20                     |
| ten honest players at 40 a second, at five tables          | 4         | 13  | 20                     |

Raising it to 300 only raises how many accounts it takes. At `rooms × roomHz` it never binds
before a room's own window does, so no table's moves depend on another's (the five flooding tables
got 469 a second through, and Ann's table all of hers), and the relay may forward four times what
it may now. Sharing the same 150 out more fairly was reasoned through, not built: a relay that drops
rather than queues can keep a quiet table's moves only by holding room back for them before they
arrive, which is room a busy honest table could otherwise have had. And four accounts at the
client's own forty a second look exactly like the four honest players above. Waiting costs nobody
anything: no client opens a Lab table until step 6 (step 5 turned out pure, see Step 5), and
step 6's client is the first thing that sends at real rates, which is what the number should be
set against. The comment beside `globalHz` says this now, so the 150 is no longer unexplained.
That comment is the commit's only change to `server/`, which now stamps as `10b53e746d25` (it was
`84892a068aac`).

### A third review's finding: one account could keep a friend at the door (26 Nov 2026)

An independent review of b8d0f537 found, and a second agent reproduced with its own probe, that one
member's account could hold a friend at the door until the door gave up on him. Every socket that
sends `auth` waits its turn in the room's chain, and `placesFull` counted only sockets already let
in, so nothing bounded how many checks one account had waiting. A check costs a Supabase round trip
whenever its friends answer is unsure, and an unsure is never cached. One way to make every answer
unsure: the relay kept a token's yes for its minute whatever the token's own `exp`, so a token said
yes to in its last minute, and then expired, made every `are_friends` a 401. The 16-socket cap the
second review removed had held the chain to about fourteen checks, which is what the cap bounded
after all.

Reproduced first, with copies of both agents' probes run against the real relay (PORT=0, a
loopback stand-in for Supabase, the production 12 s and 40 s timers): b8d0f537 at 18:22–18:39 EST,
this commit's tree at 18:36–18:40 EST. 390 sockets of one account knock at Ann and Bo's table, all
at once, and then their friend Cy does; every `are_friends` takes 120 ms.

| Probe                                      | b8d0f537: Cy                    | calls | This commit: Cy                 | calls | The 390, now                                |
| ------------------------------------------ | ------------------------------- | ----- | ------------------------------- | ----- | ------------------------------------------- |
| the reporter's, a token cached, then dead  | `door-unavailable` at 40,053 ms | 647   | let in at 515 ms                | 9     | 387 `too-many-places`, 3 `door-unavailable` |
| the reporter's, a good token (control)     | let in at 1,250 ms              | 5     | let in at 883 ms                | 5     | 386 `too-many-places`, 4 `not-friends`      |
| the confirmer's, a token cached, then dead | `door-unavailable` at 40,056 ms | 642   | let in at 617 ms                | 10    | 386 `too-many-places`, 4 `door-unavailable` |
| the confirmer's, a good token (control)    | let in at 331 ms                | 4     | let in at 248 ms                | 4     | 386 `too-many-places`, 4 `not-friends`      |
| the reporter's, with a JWT whose exp ends  | `door-unavailable` at 40,059 ms | 641   | let in at 615 ms                | 3     | 390 `members-only`                          |
| 390 accounts, one socket each              | `door-unavailable` at 40,420 ms | 634   | `door-unavailable` at 40,218 ms | 634   | unchanged, and why is in Left               |

"calls" is `are_friends` calls during the attack. The JWT row is the reporter's probe copied with
the token made a JWT, since the reporter's own `tok-M~<ms>` has no `exp` that anything could read.

**1. A socket waiting at the door is one of its account's places.** `doorFor` counts an arrival as
it joins the chain, against the account's 4 sockets and 2 tables across the relay: its `held` is
the sockets let in plus every arrival queued or being checked, and `heldElsewhere` reads every
other room's. Past them the arrival is told `too-many-places` at once, never in its turn. That is
the existing code and sentence, so the client has nothing new to word, and a refusal is the same
two frames as before: the sentence, then a close.

- An arrival gives its place back in the same turn as it is let in, refused, or found gone, so no
  socket is ever counted twice. One that has gone holds nothing even before its turn comes, so a
  tab reloaded while the door is slow is not refused for the socket it replaced.
- The count starts at the chain, not at the token: the token and standing questions are asked side
  by side, and only the chain makes anybody wait for anybody else.
- Per account, not per table, because a cap on a table's queue is a count somebody else can fill,
  which is the second review's making-way hole again. An account is the one thing here that a
  stranger cannot make more of.
- An honest member never meets it: four tabs at two tables, all knocking while the door is slow,
  are all let in, and so is a tab reloaded while it waited. What changes is when an account over
  its places hears so: a non-friend's sockets past four used to hear `not-friends` in turn, and now
  hear `too-many-places` at once, which is also true.
- A knock that will fail still holds its place while its answer is out, so for the length of one
  check an account can be refused a place b8d0f537 would have given. Measured by the independent
  verify (19:23 EST, Eve's answer held 800 ms): Ann with three tabs let in at one table and a
  fourth knocking at a table where Eve is no friend had a fifth tab refused at once, where
  b8d0f537 let it in; the same with one tab let in and a knock at a second table, for a third
  table. Each time Ann was over 4 sockets or 2 tables counting the knock, and the refusal lasts
  only until that knock is answered.
- Cy's wait is now bounded by the places of the accounts ahead of him: at most five checks each,
  the four an account may hold plus one already in its round trip whose socket was closed to free
  a place (the independent verify, 19:12 EST: with 1 s answers Cy waited 5,862 ms, 5.9 round
  trips, behind one account's 5 checks). Thirty-two accounts with one socket each, as many places
  as eight members have between them, held him 4,214 ms (18:40 EST).

**2. A token's yes is kept no longer than the token lives.** `keepYes`
(`server/lib/supabaseAnswer.mjs`, pure) is the minute, or `exp` minus now if the token carries a
readable `exp` that comes sooner. A refusal is still kept the minute, and what `verifyToken` and
`tokenAnswer` return is unchanged. The `exp` is read, never believed: it can only make the relay
forget sooner. Each fix closes the dead-token route alone. Two copies of this commit's relay, each
with one fix taken out, at 18:39–18:40 EST: with only the bound, Cy was let in at 524 ms (the
reporter's token) and 530 ms (the JWT); with only the cap, at 531 ms with the JWT, and
`door-unavailable` at 40,060 ms with the reporter's token, which has no `exp` to read. A real
session is a JWT, but `are_friends` can be unsure for other reasons, so the bound is the fix and the
cap is the second lock.

**3. The stub** passes `heldElsewhere` and gains `STUB_ASK` (its section, above). The confirmed nit
about its first-room rule is recorded there as a known difference: no faithful one-line change
exists.

Fourteen new cases. Thirteen were red on b8d0f537 before any code changed: five in
`labDoor.test.mjs` (the honest member's among them only because `held` did not exist yet), four for
`keepYes` in `supabaseAnswer.test.mjs`, three in `relay-lab` and the stub's. The relay-lab three are the attack at test scale (twenty knocks, 450 ms an answer, a 2 s
door: "Cy let in, not door-unavailable"), the same across three tables, and a token outliving its
`exp`. The fourteenth, the honest member at the relay, guards against too tight a bound and passed
on b8d0f537, which had none. On this tree, 109 of 109 pass across the four Lab files and 9 of 9 in
`supabaseAnswer.test.mjs`.

Mutations, each made once and put back by checksum:

| Mutation (of 118 across the five files)                   | Red                                                     |
| --------------------------------------------------------- | ------------------------------------------------------- |
| no count at the door                                      | 5: relay's attack and across tables, the stub's, 2 pure |
| relay: no `heldElsewhere`                                 | 2: the relay's attack and across tables                 |
| stub: no `heldElsewhere`                                  | 1, the stub's                                           |
| an arrival that has gone still holds its place            | 2: the relay's reloaded tab, the pure rule              |
| the place given back a turn late, on the returned promise | 2: the pure same-turn rule, and the chain's race test   |
| relay: a yes kept the minute whatever its `exp`           | 1, the token case                                       |
| `keepYes` ignoring `exp`                                  | 3: the token case and 2 pure                            |
| relay: a yes never kept                                   | 1, the token case (its second tab asked again)          |

This commit's `server/` stamps as `95b64098f20b` (b8d0f537's was `10b53e746d25`). The tree measured
above differed from it only by a comment; the first four probes, re-run on it at 18:51 EST, let Cy
in at 555, 876, 621 and 250 ms, with the same outcomes for the 390.

### Left

- **After merging, once Render's metrics show no live connections (Evan's rule, above):** run
  `RELAY_URL=<the relay> node scripts/relay-smoke.mjs --ref origin/main`. It now also knocks on a
  fresh table without a token: it expects `welcome` alone, no listing, then at 12 s "A Lab table is
  for friends on a call, signed in on the site." and a close. That sentence is in no older relay.
  It is skipped automatically for a ref whose `server/` has no `labDoor.mjs`.
  **27 Nov:** the first live run heard the sentence on time and never the close — Render's proxy
  drops the relay's close frame (the socket ended 1006 at 32 s). Behind Render (told by the
  `x-render-origin-server` header on `/health`) a missing close is now a WARN; a local run still
  requires the 1008, and the sentence must land within 1 s early / 4 s late of the timer, measured
  from the `welcome`. The rules are in `scripts/relay-smoke-lab.mjs`, with tests.
  **1 Jan 2027:** a missing close behind Render is an ordinary pass now, when the socket ends 1006
  between 15 and 25 s after the sentence, which is what the proxy does. Only an end at another time,
  or none by 35 s, is a WARN. So the run through Render takes about 33 s, and says so first
  (`OPEN-DECISIONS.md` §106).
- **Then Evan reads `/relay-config` himself (his answer, above).** If `has.SUPABASE_URL` or
  `has.SUPABASE_ANON_KEY` is false on Render, every Lab table answers `door-unavailable`, which is
  safe and useless (P2).
- **The probe runs by hand, not in CI.** It needs Docker and the local stack. The stand-in test
  (`relay-lab.test.mjs`) is the CI copy of the wiring, and it is only as faithful as its stand-in.
- **A friendship ended inside the minute** is still believed for the rest of it (the cache), and a
  friendship ended mid-game is never re-checked, as a park's vouching is not.
- **Worded in step 5:** `too-many-places`, and `one-table`, which an honest client never meets
  because it opens a link per table visit (Step 5 has the sentences). The second review adds none:
  `one-table` now also answers a socket that has been in another room, and only the door says
  `lab-full`, at eight let in.
- **No per-address cap.** Sockets that never sign in are bounded by the connection gate (30 a
  minute per address) and a clock nothing can restart. A signed-in person is bounded by their
  account: 4 sockets, let in or waiting at a door, across the relay. Until 26 Nov only sockets let
  in were counted, and that was not a bound: one account queued 390 checks at one table and a
  friend behind them waited the door's full 40 s; counting the waiting ones, the same 390 held him
  515 ms (third review, above). An address is shared by a household, and a cap on it would refuse
  the people at one house on one call while bounding nothing the account's limits do not.
- **The bound is per account, so it is no bound on accounts.** 390 accounts with one socket each
  still hold a friend past the 40 s, on this tree (40,218 ms) as on b8d0f537 (40,420 ms). Sign-up
  is invite-only and there are about eight members; thirty-two one-socket accounts held him
  4,214 ms. Without the chain there would be no queue at all, since the re-read alone keeps the
  race safe, but the chain is one of the door's two locks and is kept on purpose. If members ever
  number in the hundreds, that is the question to reopen.
- **A second hello to the park a socket is already in leaves a second park timer running.**
  `leavePrevious` returns at once for the room the socket is in, so the timer it clears is never
  cleared, and the new hello sets another beside it. It is older than this branch: on main the
  same hello skipped the same step and no leaving cleared the timer at all. No client sends a
  second hello to a room it is in, and park behaviour is not changed here.
- **150 a second across the relay is three accounts' worth — kept at 150 for now (Evan, 27 Nov
  2026).** His answer: keep `LAB.globalHz` at 150 and revisit it with measurements once the live
  client has real game traffic (step 5, as the plan stood then; it is step 6's link, see Step 5).
  So the figures below stand as the case for that later look, not as an open ask. Any three
  accounts that each reach somebody else at a live table fill it, and so do four honest players
  near the forty a second the client's outbox stays under. A table none of them is at loses its
  moves while they do: 0 to 2 of 20 heard against three accounts, and 4 to 7 of 20 lost to four
  honest players, in every run so far. The second review's verification (above) has the
  measurements, with what 300 and 600 change, and why splitting the same 150 more fairly only moves
  the loss. The revisit belongs with step 6's client, the first thing that sends at real rates;
  nothing is at stake before then, because no client opens a Lab table.
- **At the relay's 500 rooms, a hello is an existence test.** A new code gets `too-many-rooms`
  and a used one gets `welcome` (measured with `MAX_ROOMS=3`). Getting there means holding 500
  rooms open, which locks Snake and the park out as well. This is older than the Lab and is not
  changed here.
- **The stub's park-to-park hop** still leaves a ghost in the first park, as it does on main, where
  the relay's `leavePrevious` removes it. No client moves a socket between rooms, and it is outside
  the Lab door.

## Step 4: four chairs at a call table, a captain and teams

The pure half of a live table: who sits where, who sets the table and who writes it, and every
sentence the table will say. `src/lab/live/chairs.ts` is the table and `src/lab/live/liveWords.ts`
its words, each with a test file. Nothing imports either yet, so nothing goes on the wire or on
screen: step 6 wires the table to the call's `live` party kind and lays the words out. There is
nothing to see on a dev call.

### The table, as the plan has it

`chairs.ts` is built the way room.ts is, a value that every input turns into the next value and
the messages to send, so `chairs.test.ts` can play whole tables over room.test.ts's in-memory
network with a call roster beside it.

- **Three roles, never one election.** The host writes the table and is `lowest(me, present)`,
  imported from room.ts with `newer` and `answersHello`, so a two-seat room and a four-chair table
  can never pick different hosts from the same people. The host may be watching. The captain sets
  the table and starts each round, and is derived: of the seated people here, whoever sat
  earliest. That is Evan's answer above, whoever sat down first. The referee is step 5's
  (referee.ts).
- **Requests:** `sit {chair}` and `stand` from anyone; `cpu`, `swap`, `mode`, `opts` and
  `start {n}` from the captain only; `over {n, result}` from a starter of round `n`, the first
  report counting. Mid-round nothing is taken but `over` and, where the toy says so (Spades), a
  watcher sitting in a computer's chair.
- **Host rules:** a change goes out at most once a second; a hello is answered as room.ts answers
  it; the code is minted on the first state, as a state of its own; it is re-minted between rounds
  when anybody who heard it has left the call; a chair whose person has been gone `HOLD_MS` is
  freed while no round is on.
- **The code** is 16 bytes from `crypto.getRandomValues` as 22 base64url characters, checked
  against Node's own `Buffer.toString('base64url')` on four byte patterns.

### Where it differs from the plan, and why

1. **`since` is a seq, not a clock.** The captain is whoever sat first, and the host that seated
   somebody is rarely the host that compares them later. Each tab's clock starts at its own zero,
   while the seq is the one counter every host carries on from the last.
2. **`knew` is everyone who has heard the code, not who was on the call when it was minted.** The
   plan's rule lets somebody who joins the call after the mint hear the code in the next state and
   leave holding it, with no re-mint. So the host folds its call roster into `knew` whenever a
   state carrying the code goes out. The draft of this step folded only states the host itself
   sent, which left one way through: a newcomer with the lowest id is host the moment they arrive
   and is handed the table by the host before them, so the state that told them the code was not
   the host's. They now fold it on hearing it, at once rather than after the pace, because a
   newcomer who hangs up within the second would otherwise take the code with them unrecorded.
   That costs a lower-id arrival who has just joined the call one state more than room.ts (4.9).
3. **A chair's id is not checked against the reader's roster**, which §3.1 asked for. A seated
   friend who leaves the call keeps their chair for `HOLD_MS`, or to the end of a round that is on,
   and §1.2 step 13 says the table shows it. Refusing every state that names somebody off my call
   would refuse every state in exactly that window, the round's end included. Who is listened to
   is still checked: only `from` on my roster.
4. **`swap` names who is moved.** `swap {a, b}` alone is undone by its own repeat, and moves the
   wrong person when it lands after the table has changed. It carries `id`, the person the captain
   chose ("Choose who to move"), and is refused unless that person is still in chair `a`. It is
   room.ts's `at` on a move, said about the one person the request is about.
5. **`rules.team` reads the table.** Stackfall together is its people against one computer, which
   a chair number alone cannot say. `teamOf`'s default is every chair its own in versus, 0 and 2
   against 1 and 3 together at four, and one side together at two.
6. **Only changes wait for the pace.** An arrival is two states in the plan's own count (§3.6),
   the announcement and the hello's answer, and a newcomer handed nothing cannot sit.
7. **The words use "their" and "they're"** where the plan wrote "his" and "he's" about Bo. Nobody's
   pronouns are known here.
8. **A name this browser never had is "a friend"**, not busWords' "a friend who left": at a table
   it can also be somebody whose `where` has not reached this browser yet, named in a state that
   has. "A friend" is true either way.
9. **A chair's ● or ◌ is apart from its name**, so the table can hide the mark from a screen reader
   (which reads "black circle") and say "connecting" instead. **The Move button carries both
   forms** the plan gives, "Move Bo here" on its face and "Move Bo to North" for a screen reader.

Five more, from the review and the verification below:

10. **A state names who published it, `by`.** §3.1's state body gains one field, an id. A tab that
    hands a table on sends the host's state as it was, so every tab breaks a tie between two hosts
    on the same id. Who is listened to is still the sender, checked against my roster.
11. **A state further into its rounds wins, whatever its seq.** §2.4 says the newer state wins
    and, at one seq, the lower sender's. Both still decide between two tables at the same point in
    their rounds; a table that has started a round, or ended one, beats one that has not at any
    seq. So a tab's seq can go back, when it takes a table with a lower seq that is further on.
    This was "at one seq" until the verification below.
12. **A tab that is not host sends a state when its host lacks the table it holds**, a second on.
    §3.1 has states sent by the host alone. This is bookkeeping, like a hello's answer.
13. **One publisher's two tables at one seq: the lower code wins.** Only a host whose toy reopened
    before anybody sat can make two.
14. **Whoever hands a table on counts its own call as having heard the code**, on its own tab
    (`relayed`, never sent), and folds them into `knew` when it hosts that code.

### Measured, 26 Nov 2026

- **Tests:** `chairs.test.ts` holds 151 over room.test.ts's in-memory network with a call roster;
  `liveWords.test.ts` holds 25, each of them an exact text. Expectations come from the world's
  shape, never from the code's sums: 4.6 asserts three roles held by three different people on
  every tab; 4.8's fixture has every field away from its default (seq 41, four chairs mixed, `since`
  out of chair order, `cpu` 2, together, target 500, round 3 over with a result), checked against a
  fresh table field by field before it is used; the code is checked against Node's `Buffer`.
- **Mutations of chairs.ts and liveWords.ts, 104 in all**, each made once and put back, with both
  files' md5 checked after every one, red counted over `src/lab/live`. Every one went red. The
  plan's rows, with the mutation each names:

  | Row | Mutation                                      | Red                                                |
  | --- | --------------------------------------------- | -------------------------------------------------- |
  | 4.1 | `receive` accepts an older seq                | 3: 4.1, and 4.5's two lower-newcomer tests         |
  | 4.2 | each of readChairs' 27 checks dropped in turn | each turns its own row red (1–5 tests apiece)      |
  | 4.3 | skip the captain check                        | 6: 5 in 4.3, 1 in 4.6                              |
  | 4.4 | reset `since` on a swap                       | 1: 4.4's swaps (the captain changes)               |
  | 4.5 | compare by code                               | 2: both two-host tests in 4.5                      |
  | 4.6 | captain = `lowest` of the seated              | 44, across ten of chairs.test.ts's describe blocks |
  | 4.7 | re-mint mid-round                             | 2 in 4.7                                           |
  | 4.8 | each of wireOf's 12 fields dropped in turn    | 46 each (58 for `chairs`)                          |
  | 4.8 | each of readChairs' 13 fields defaulted       | 2 to 42 each, 4.8's round trip among them          |
  | 4.9 | every tab answers every hello                 | 4: 3 in 4.9, 1 in 4.2                              |
  | 4.9 | only the host answers a hello                 | 4: 4.5's two lower-newcomer tests, 4.7's Bo, 4.9   |

  And the mutations beyond the plan's, for the rules this file adds or the plan left untested:

  | Mutation                                                    | Red                             |
  | ----------------------------------------------------------- | ------------------------------- |
  | `swap` without who is moved                                 | 3: 4.1's repeat, 4.2, 4.4       |
  | the first mint folded into the first change                 | 1: 4.5                          |
  | `knew` only those on the call at the mint (the plan's rule) | 2 in 4.7                        |
  | no fold on hearing a state                                  | 2: 4.7's Bo and 4.9             |
  | the fold on hearing waits for the pace                      | 2: 4.7's Bo and 4.9             |
  | never re-mint                                               | 5 in 4.7                        |
  | the captain counts somebody gone from the toy               | 1: 4.6                          |
  | start from anybody seated                                   | 6: 5 in 4.3, 1 in 4.6           |
  | the captain may change the table mid-round                  | 4 in 4.3                        |
  | a player stands mid-round; anybody sits mid-round           | 2 each in 4.3                   |
  | a computer's chair taken mid-round on every toy             | 1 in 4.3                        |
  | over from anybody; over while the round is not on           | 1 each in 4.3                   |
  | wireOf writes a chair's `since` as 0                        | 25, 4.8's round trip among them |
  | the request reader, field by field (15 mutations)           | 1 to 3 each, in 4.2 (and 4.6)   |
  | no pacing; a hello waits for the pace                       | 3; 5                            |
  | a chair freed at once / mid-round / never                   | 5; 1; 2                         |
  | an 8-byte code; base64 rather than base64url                | 45; 34                          |
  | teams by chair together; a toy's own teams ignored          | 2; 1                            |
  | five changes to the words                                   | 1 each, the sentence's test     |

- **Four checks survived the first passes, and each was a gap in the fixtures, not the code.**
  Each now has a row and goes red:
  - `isId` on a swap's `id`, and `n >= 1` on a start, are also refused by the host's rules, so no
    host-side test could see them go. They are what stops this tab _sending_ a malformed request
    through `act`, and now every 4.2 request row asks that too, plus a swap naming nobody (`null`)
    from an empty chair.
  - A chair's shape (`[id, since, cpu]`): a two-field chair was already refused by the `cpu`
    check, so dropping the shape check changed nothing the fixtures held. A chair that is an
    object would make the destructuring throw, and one of four fields would be read. Both are rows
    now.
  - An unknown phase was refused only because the fixture's round carries a result, and the
    result check refused it first. A row with an unknown phase and no result now fails without
    the phase check.
- **Arrivals, counted on the test's wire:** a higher id joining is 3 sends, and four people filling
  a fresh table lowest first is 10, both as room.ts. A lower id who has just joined the call is 4,
  one more than room.ts, for the fold.
- **Gates on the final tree, 26 Nov 2026, 18:20–18:26 EST:** `npm run typecheck`, `npm run lint` and
  `npm run build` passed. `npm run test` passed 410 files, 6,356 tests, 6 skipped: step 1's 408 and
  6,180, plus these 2 files and 176 tests. `node scripts/lab-move-bundle.mjs --check` passed with no
  rebuild, and the committed bundle's md5 is unchanged (3d2b8570…). `prettier --check` passed on
  every changed file.
- **The built bundle holds nothing from `src/lab/live`.** None of the 72 chunks in `dist/assets`
  contains the code's pattern (`A-Za-z0-9_-]{22}`) or any of six sentences found only in
  liveWords.ts, while two of busWords' sentences, as a control, are found. Nothing imports either
  file yet, so both tree-shake out entirely.

### What review found, 26 Nov 2026

Review confirmed fifteen findings against this step. Seven were faults in the table, five were
gaps in the tests that let a guard be removed without anything going red, and three were small
checks. Each is fixed below, and each fix has a test that failed first. The sixteenth finding was
step 1's and is fixed in that section, in room.ts, which was merged in before this.

**Faults in the table:**

- **A host could lack the table everybody else held, and nothing ever told it.** There were two
  ways in. A lowest-id newcomer is host at once, and `answersHello` names the host before them to
  answer their hello. If that host closes the toy or hangs first, nobody answers, and the newcomer
  hosts a fresh table nobody else accepts. When Bo's seq passed Cy's, Cy took his table whole and
  lost her chair, the computer and the round she was playing. The other way is a host's last state
  still on its way when the host hangs up. Every tab whose roster has already let the host go
  refuses it, because only somebody on my call is listened to. So the next host carried on from
  the table before it. Its first state tied that one's seq and lost the tie at Dee, who then
  played round 1 alone. Cy hosted no round at all, until her next change wiped Dee's out. The fix
  is room.ts's (owes): a tab owes its host the table it holds when it hears a hello from that host
  that somebody else is to answer, or when the host shows it an earlier state. Here the debt waits
  `PACE_MS` before it goes, and `dueAt` says when. room.ts pays at the next look instead. **The
  first draft paid here at the next look too**, and the review's fuzzer caught it at seed 246 of
  its realistic config. A host here holds changes for the pace, so the tab owing was a second
  behind the old host's own held change. Its stale table reached the newcomer first, the newcomer
  started a round on it, and the real answer undid the round.
- **A state handed on was recorded as its relayer's.** Bo minted a code at seq 1 and closed the
  toy, staying on the call. Cy hosted Bo's table and handed it to Ann, a lower-id newcomer, who
  recorded it as Cy's. Her own fresh table won that tie, while Cy kept Bo's, so two codes stood on
  one call until the next change. Ann never counted herself as having heard Bo's code, and when she
  hung up it was not re-minted. States now carry `by`, as above.
- **Two hosts for a moment could undo a round both of them had shown starting.** Ann's view had
  not caught up with Bo, so she still hosted. She took Cy's start and Bo took Dee's sit, both at
  one seq. By publisher alone Bo's state won, so Cy and Dee saw round 1 begin and then end without
  a move, and begin again when the start reached Bo. A start Ann held for the pace was lost
  outright. `later` puts how far the rounds have got before the publisher: a start beats the open
  table before it, and an end beats the start.
- **A start held for the pace went out on a code somebody who had just left had heard.** The held
  table already said "on", so a leaver in that second was judged mid-round. `told` is the round of
  the last state this tab sent or took off the wire. A round on in the table but past `told` has
  begun for nobody, so it re-mints like any round between rounds (betweenRounds).
- **Somebody who reached the host's roster a hop after a state could hear the code uncounted.** A
  state goes to everybody subscribed to the call, and the host counts them only once their voice
  hello arrives. Eve heard Cy's stand before Ann's roster had her, stayed silent while the table
  was quiet, and hung up; two rounds then played on the code she had heard. Somebody who reaches
  the roster within `ROSTER_LAG_MS` (3 s) of the host's last send is folded into `knew`, in a state
  of its own that goes out at once. Later than that they cost nothing.
- **A chair held by an id naming one of Object.prototype's keys was never freed**, and with it no
  round could start: `missing` is room.ts's fix again.
- **`knew` could hold the same id sixteen times**, and then a full `knew` named nobody who had
  left. readChairs refuses a repeat, so `knew` holds sixteen different people.

**Gaps in the tests, each closed with a test that goes red without its guard:** the guard against
a re-mint mid-round in `publish` (a mid-round takeover after a leaver), and the one in `present`
(a quiet table sending a state every second); seven halves of readChairs' checks that a neighbouring
check had been covering (seq 0 with every since 0, a chair that is nothing or a list-like object, a
code that is a list holding a good code, chairs, knew and starters that are list-like objects); the
host's own copy in "somebody sitting does not take a second chair", which read a watcher's copy
while the host's had Ann twice and every later state was refused; a host leaving and the next host
announcing the table it holds; the seq bump in the fold, without which the fold lost the tie to
the old host's lower id; and the no-op refusals for a mode already set, a computer at its own level
and no computer to take away. liveWords.test.ts gets names with an apostrophe, 41 characters and
what would be markup, each passed through untouched.

**Measured, 26 Nov 2026, 20:05–20:50 EST:**

- Tests: chairs.test.ts 188 (151 before), liveWords.test.ts 26 (25 before). The tests for the
  seven faults, the new checks and what the repairs cost failed on c95544b3's chairs.ts, 24 of
  them, each for the reason its name gives. The tests that close a gap passed on it, and go red
  without their guard.
- **Mutations of chairs.ts and liveWords.ts, 84, each made once and put back with both files' md5
  checked, red counted over `src/lab/live`. Every one went red:**

  | What was taken out                                                                               | Red                   |
  | ------------------------------------------------------------------------------------------------ | --------------------- |
  | owing on an unanswered hello; owing on an earlier state from the host                            | 4; 3                  |
  | the debt never paid; paid at the next look; `dueAt` not saying when                              | 6; 1; 4               |
  | paid by the same table, by a later one, by any send                                              | 2; 1; 1               |
  | a fresh table, a late copy of the host's own, anybody's but the host's, a seq-0 table owed       | 1 each                |
  | a state recorded as its relayer's; `by` the sender; `by` unchecked                               | 2; 5; 5               |
  | a tie by publisher alone; rounds compared by number alone                                        | 3; 1                  |
  | a held start counted as begun; in `present`, in `publish`; `told` not set on a send, on adopting | 1; 1; 1; 3; 1         |
  | nobody counted for reaching the roster late; a window that never closes; no window               | 1 each                |
  | a repeat in `knew` read                                                                          | 2                     |
  | `missing` a plain object read with `??`; a plain object; no prototype read with `??`             | 4; 1; 4               |
  | re-mint mid-round in `publish`; in `present`; both (the plan's 4.7 row)                          | 1; 2; 3               |
  | a second chair; no announcement from a new host; the fold keeping its seq                        | 1; 2; 3               |
  | a mode already set taken; a computer at its own level taken                                      | 1; 2                  |
  | each of readChairs' 33 checks, a half of a line at a time                                        | 1 to 4 each           |
  | the plan's rows again: 4.1, 4.3, 4.4, 4.5, 4.6, 4.9 (every tab answers; only the host)           | 15, 6, 1, 3, 50, 7, 4 |
  | never re-mint; no fold on hearing; no pacing                                                     | 10; 3; 4              |
  | the words: an apostrophe escaped, a name cut to 20 (twice), markup escaped                       | 1 each                |

- **The review's own fuzzer** (fuzz.sim.ts, kept outside the repository and not committed: seeded
  tables of two to six people with presence lag, repeats, delays and partitions, judged at every
  step and at every quiet moment), with its adoption check reading `by` and its mid-round re-mint
  check knowing a held start. The same 300 seeds per config, c95544b3's chairs.ts against this one:

  | Config (300 seeds each)                                     | Split when quiet | Round started twice | Round gone back | Code held by a leaver |
  | ----------------------------------------------------------- | ---------------- | ------------------- | --------------- | --------------------- |
  | realistic: in order, 300 ms at most, presence 300 ms behind | 6 → 0            | 3 → 0               | 0 → 0           | 1 → 0                 |
  | out of order up to 3 s, 10% repeated, presence exact        | 13 → 5           | 26 → 21             | 37 → 23         | 0 → 0                 |
  | the same, with presence up to 1.5 s behind                  | 11 → 0           | 26 → 28             | 41 → 34         | 0 → 0                 |
  | the same, with partitions and the roster up to 1 s behind   | 15 → 3           | 38 → 29             | 42 → 35         | 0 → 0                 |
  | the same, and 8% of messages dropped                        | 40 → 40          | 42 → 25             | 42 → 25         | 2 → 0                 |

  On 600 fresh seeds (301–900) the realistic config went from 8 splits, 2 rounds started twice,
  4 rounds gone back and 1 code held by a leaver, to 1, 1, 3 and 0. The drop config went from
  97 splits to 49. What is left is the window two hosts make while presence lags, which the plan
  accepts (4.5), and the cases under Left.

- Arrivals cost what they did: 3 sends for a higher id, 10 for four filling a fresh table, 4 for a
  lower id new to the call (4.9), and a settle after each sends nothing more.
- **Gates on the final tree, 20:40–20:50 EST:** `npm run typecheck`, `npm run lint` and
  `npm run build` passed. `npm run test` passed 410 files, 6,400 tests, 6 skipped: the 6,356 before
  this, step 1's 6 and these 38. `node scripts/lab-move-bundle.mjs --check` passed with no rebuild,
  the bundle's md5 unchanged (3d2b8570…). `prettier --check` passed on every changed file. None of
  the 72 chunks in `dist/assets` holds a sentence or a name only `src/lab/live` has, while a
  busWords sentence, as a control, is found; room.ts's `owes` is there, as it should be.
  ⚠️ _Corrected 27 Nov 2026: `owes` is a module-local name the minifier renames, and grepping
  for it matched only the word "lowest" in game text, the same in a build without the fix. The mark
  that can fail is `hostBehind`, which is in the GpuLab chunk and not in 8b4d87ea's build._

### What verification found, 27 Nov 2026

An independent verification of c54b15f9 confirmed five faults in the table, four sentences in this
section that said more than the code does, and two small points. Each fault is fixed with a test
that failed first on c54b15f9.

**Faults in the table:**

- **The repair for a host's last state, on its way as the host hung up, held only for a quiet
  second.** Dee held the start Ann sent as she left, and owed it a second on to Cy, who never had
  it. Anything Cy published in that second was a later seq, and Dee took it: the captain setting
  the mode, or a friend joining the call, whom Cy counts at once. Round 1, which Dee was playing,
  was gone everywhere. `later` now puts how far the rounds have got before the seq, because rounds
  only ever go forward along one table, so the table further on has seen more, whatever its seq.
  Dee keeps the round and pays the debt, and Cy takes it. What Cy changed in that second is lost,
  which costs a press.
- **`knew` could miss a lowest-id newcomer whose own count of the code was lost.** The newcomer's
  fold was the only record that they had heard the code. One lost copy of it, or a newcomer who
  hung up first, left `knew` without them, and the next round began on a code somebody gone had
  heard. The tab that answers a hello or pays a debt had them on its call as it sent, so it keeps
  that now (`relayed`, on its own tab, never sent, tied to that code), and folds them into `knew`
  when it hosts.
- **Two hosts each taking one start: the one holding it for the pace re-minted it under a round
  already being played.** `told` counted only this tab's own sends and what it took off the wire.
  A start the other host published, which this tab heard and did not take (the tie went its way),
  still read as begun by nobody, so a leaver in that second re-minted it, and the tabs playing
  round 1 had its code changed under them. Hearing a state of the round this table holds now counts
  as its having begun. What is left, when the one holding the start never hears the other's, is
  under Left. ⚠️ _Corrected by the third verification below: a state of that round on this
  table's code. One on another code had stopped a re-mint a leaver called for._
- **A host whose toy reopened before anybody sat left two codes on the call for good.** Its old
  table and its new one were both "seq 1 by" it, so neither was later than the other. The lower
  code now wins, on every tab.
- **A host whose toy reopened, its hello unanswered, was read as a late copy of itself.** Every
  state of its new session was "by" the host, as the table a guest still held was, so the late-copy
  rule owed it nothing until its new seq passed the old one: twelve changes on a table thirteen
  states old. A late copy carries the code the guest holds and a reopened toy mints a new one, so a
  late copy is now one from the publisher of my table on my code. A late copy from before a
  re-mint is then a host behind, which costs one state nobody needed, and needs out-of-order
  delivery.

**What said more than the code does,** each corrected under Left or above: the hello's retry as a
backstop, which is the only repair when a hello lands before its sender is my host; the tab ahead
after a host leaves, which keeps the departed host's table on a code the leaver holds; a remount
healed by "the next change", which takes one change more than there were late states; and the
gates' check for `owes` in the bundle, which could not fail.

**Two small points, written down rather than changed** (in Left, and in chairs.ts's comments): a
host whose roster lags can re-mint for nobody, and `by` can name one id that a full `knew` does not.

**Measured, 27 Nov 2026, 06:05–06:50 EST:**

- **Red first.** On c54b15f9's chairs.ts, the 5 new tests, each for the reason its name gives:
  round 1 gone at Cy and Dee after Cy's mode change in the second; the code not re-minted after Bo
  hung up; Dee's round 1 recoded mid-round; two codes at quiet; and no debt at Bo's first change. A
  sixth, that a friend handed a code since re-minted costs the new one nothing, passes on c54b15f9
  and pins `relayed` to its own code. The other 188 pass on both.
- **Mutations of chairs.ts, each made once and put back with its md5 checked, red counted over
  `src/lab/live`:**

  | What was taken out                                              | Red   |
  | --------------------------------------------------------------- | ----- |
  | the seq before how far the rounds have got (`later` as it was)  | 1     |
  | a relaying tab recording nobody; what it recorded never counted | 1; 1  |
  | what was relayed counted whatever its code                      | 2     |
  | a second hand-over on one code forgetting the first             | **0** |
  | `told` not credited from a round begun elsewhere                | 1     |
  | one publisher's two tables tying; the higher code winning       | 1; 1  |
  | a late copy by publisher alone (as it was); by code alone       | 1; 2  |

  The one that stays green matters only when somebody on the call at the first hand-over has left
  by the second and their own count of the code was lost too. No test reaches it. ⚠️ _Corrected by
  the third verification below: a table that keeps present's contract reaches it, and it is red._

- **The verification's own probes, run unchanged on this tree.** Gone: Z1's four timings of the
  captain's change and the friend joining (round 1 kept at both); Z2's three (B, C and D); Z4's
  story and its 600-seed sweep; Z5's case (b), healed at the new session's first change. Z3 with
  the other start heard before the due look is fixed, and unheard it still recodes (Left). Z5's
  case (a), Z6, Z7, Z8 and Z9 reproduce as their Left entries now say.
- **The review's fuzzer** (zqconv, kept outside the repository), 2,000 seeds a config (40001–42000),
  c54b15f9's chairs.ts against this one. Seeds with each finding, its two-host and other cases
  added together:

  | Finding                         | Realistic | Out of order, harsh | Wire alone | Harsh, 8% dropped |
  | ------------------------------- | --------- | ------------------- | ---------- | ----------------- |
  | round gone back                 | 4 → 0     | 134 → 0             | 149 → 0    | 158 → 0           |
  | round lost at quiet             | 1 → 0     | 70 → 13             | 98 → 25    | 79 → 24           |
  | round started twice             | 2 → 0     | 18 → 4              | 22 → 14    | 23 → 6            |
  | split when quiet                | 11 → 1    | 79 → 55             | 106 → 71   | 152 → 111         |
  | took an older table behind mine | 1 → 0     | 41 → 0              | 61 → 0     | 62 → 0            |
  | code or chair changed while on  | 0 → 0     | 20 → 11             | 10 → 22    | 11 → 10           |
  | took up a younger table         | 1 → 1     | 89 → 112            | 63 → 113   | 103 → 135         |
  | a seq gone back                 | 0 → 3     | 0 → 155             | 0 → 175    | 0 → 168           |
  | re-mint for nobody (roster lag) | 1 → 1     | 32 → 39             | 0 → 0      | 32 → 29           |
  | start on a code a leaver heard  | 1 → 1     | 16 → 16             | 7 → 4      | 16 → 19           |

  A seq gone back is the change itself. Taking up a younger table is mostly the same change seen
  from the other side: a newer table that started a round, taken over an older one that had only
  sat people down. Code or chair changed while on rose in the wire-alone config, all of it inside
  two-host windows: with fewer rounds undone, more of them meet another host's round at the same
  point. That is the window the plan accepts (4.5). ⚠️ _Corrected by the third verification below:
  true of these seeds, where outside two-host windows it went from 4 seeds to 3, and not of 4,000
  fresh ones, where code changed while on went from 2 seeds to 6 outside them and chair changed
  from 2 to 4._

- Arrivals cost what they did: 3 sends for a higher id, 10 for four filling a fresh table, 4 for a
  lower id new to the call (4.9).
- **Gates on the final tree, 06:29–06:49 EST:** `npm run typecheck`, `npm run lint` and
  `npm run build` passed. `npm run test` passed 410 files, 6,410 tests, 6 skipped: the 6,400 of
  c54b15f9, step 1's 4 and these 6. (A first run lost three workers to a SIGTERM from outside, in
  files this does not touch; those three passed alone, and the whole suite passed again.)
  `node scripts/lab-move-bundle.mjs --check` passed with no rebuild, the bundle's md5 unchanged
  (3d2b8570…). `prettier --check` passed on every changed file. None of the 72 chunks in
  `dist/assets` holds any of five sentences only liveWords.ts has, while a busWords sentence, as a
  control, is found. The GpuLab chunk holds `hostBehind`, room.ts's, which 8b4d87ea's build does
  not.

### What a third verification found, 27 Nov 2026

An independent verification of ce952359 confirmed two faults in the table, both brought in by its
fixes, and one gap in the tests: the mutation the section above left green. Each fault is fixed
with a test that failed first on ce952359's chairs.ts (e97f3db1's is the same file, md5
8e2e9554…), and the gap is closed by a test that goes red under that mutation.

- **A start heard on another code stopped a re-mint.** `told` was credited from any state of the
  round this table holds, whatever its code. Bo and Ann hosted for a moment, and Eve, who had heard
  code K, hung up; Ann's roster had it first, and she re-minted. Cy pressed Start and both hosts
  took it, Bo holding his on K for the pace. Ann's start, on her new code, reached Bo before his
  roster lost Eve and counted as round 1 begun, so Bo's start went out on K, and round 1 was played
  on a code somebody who had hung up holds. Whoever had taken Ann's start changed code to K
  mid-round. Nothing was lost, only late. A start on another code is one whoever took it leaves
  when my state reaches them, whatever I do, so it has begun nothing of mine: the credit now needs
  my code.
- **A host whose toy reopened and was handed its own code back stayed split from a tab holding
  its late start, through any number of changes.** Ann pressed Start and Bo's state for it was
  slow. Bo's toy reopened, Ann answered his hello with the table before the start, on his own code,
  and the start then landed at Ann and Cy. Every later state of Bo's was by him, on that code, and
  not as far into its rounds, so `later` never took it, and the late-copy rule read each one as a
  late copy of his own: 30 changes on, Bo was at #31 with no round, Ann and Cy at #4 with round 1
  on, and Ann's report of its end was refused, with Start blocked for her as captain. A late copy
  is now a state the host published at a seq below mine, or one it handed on from somebody else.
  The first draft asked the seq alone, which made a copy the host had relayed at my seq, before it
  took its own table, into a debt: one state nobody needed, found at seed 41461 of the drop config
  below. A test asks each case at one state.
- **The mutation left green, a second hand-over on one code forgetting the first, is reached** by
  a table that keeps present's contract (nobody on a toy who is off that tab's call). Cy hosts with
  Dee and hands Bo, the lowest id, the code, and Bo's own count of it is lost; Ann's `where` lands,
  Bo hangs up, Cy answers Ann's hello too, and Ann closes the toy. With the mutation, Cy hosts
  round 1 on the code Bo heard. The verification's own route kept Bo in Ann's toy view after he
  had left her call, which useLabRoom never does.

**What said more than the code does**, each corrected above or under Left: Left's "2 changes for
one", which was untrue of a late start; the fuzz paragraph's "all of it inside two-host windows";
the section above's "hearing a state of the round this table holds"; and Left's "needs a lost
message", where a late one is enough.

**Measured, 27 Nov 2026, 17:08–17:16 EST:**

- **Red first.** On ce952359's chairs.ts, 3 of the 4 new tests, each for the reason its name gives:
  Bo's held start out on K with Eve gone; Bo with no round and Ann with round 1 after the change;
  and the one-state test's first case, no debt for the host's own table at my seq. The fourth, the
  second hand-over, passes there and is red under the mutation. chairs.test.ts holds 198 (194
  before) and liveWords.test.ts 26.
- **Mutations of chairs.ts, each made once and put back with its md5 checked, red counted over
  `src/lab/live`.** Every one went red. The credit from a start on any code, 1; a late copy without
  its seq (as it was), 2; with `<=` rather than `<`, 2; by its seq alone (the first draft), 1; a
  second hand-over on one code forgetting the first, 1, where it was 0.
- **The verification's own probes, run unchanged on this tree.** Its first case re-mints (#7 by Bo,
  on a new code, `knew` without Eve), its second heals at the first change with round 1 kept and
  its end taken, and its third re-mints. Its timing of the late start, landing 0.5 to 6 s after
  the reopen, with step 6's hello retry and without: all 10 agree with round 1 kept, against 3 of
  10 on ce952359, which needed the retry and a landing within 2.5 s. c54b15f9 agrees in all 10 and
  loses the round in 7. A late sit still heals at the second change.
- **The review's fuzzer** (zqconv, kept outside the repository), ce952359's chairs.ts against this
  one, on the 2,000 seeds a config above (40001–42000) and on the verification's 4,000 (600001–
  604000). Seeds with each finding, its two-host and other cases added together:

  | Finding (2,000 seeds / 4,000)      | Realistic | Out of order, harsh | Wire alone          | Harsh, 8% dropped |
  | ---------------------------------- | --------- | ------------------- | ------------------- | ----------------- |
  | round lost at quiet                | 0 / 2     | 13 / 45             | 25 / 56 → 52        | 24 / 51           |
  | split when quiet                   | 1 / 4     | 55 → 54 / 147 → 146 | 71 → 69 / 172 → 170 | 111 / 268 → 266   |
  | code or chair changed while on     | 0 / 1     | 11 / 34             | 22 / 37 → 35        | 10 / 23 → 22      |
  | of those, outside two-host windows | 0 / 1     | 3 / 5               | 3 / 10 → 9          | 0 / 1             |
  | round started twice                | 0 / 0     | 4 / 19              | 14 / 24 → 23        | 6 / 19            |
  | start on a code a leaver heard     | 1 / 2     | 16 / 37             | 4 / 12              | 19 / 42 → 43      |

  An arrow is ce952359 to this tree, and a figure without one is the same on both. The rest of the
  fuzzer's findings move by a seed or two either way, which is what a run looks like once one
  message more or less goes out: the seeded network draws differently from there on (seed 41461's
  draft-only finding was that). Of the verification's three wire seeds, 600582, the 80 s split on
  one code, is gone; 602364 and 602622 are a different shape, under Left.

- Arrivals cost what they did: 3 sends for a higher id, 10 for four filling a fresh table, 4 for a
  lower id new to the call (4.9).
- **Gates on the final tree, 17:19–17:24 EST:** `npm run typecheck`, `npm run lint` and
  `npm run build` passed. `npm run test` passed 417 files, 6,717 tests, 6 skipped: step 1's 415
  files and 6,493 tests with its third verification merged in, and these two files' 224.
  `node scripts/lab-move-bundle.mjs --check` passed with no rebuild, the bundle's md5 unchanged
  (3d2b8570…). `prettier --check` passed on every changed file. None of the chunks in
  `dist/assets` holds any of three sentences only liveWords.ts has, while two of busWords', as a
  control, are found. The GpuLab chunk holds room.ts's new window (`asked===void 0`).

### Left

- Nothing to check on a call until step 6 wires the table. The plan's §8 checks for live tables
  start there.
- **Step 6 has the hello's retry at 3 s (§3.1) to decide, and should keep it.** An unanswered hello
  is paid for by whoever holds the table only when it lands after its sender is that tab's host. A
  hello that lands first, before the newcomer's presence or while an old host below them is still
  listed, is owed by nobody, and the retry is then the only repair. The newcomer's own next change
  does raise a debt, but the table handed back for it replaces the one the change was made on. A
  reopened host handed its own code back, with its last start landing late, no longer needs the
  retry: its first change is owed the round (the third verification, above).
- A debt is owed to whoever the tab sees as host when the earlier state arrives. A new host whose
  announcement lands before the receiving tab's presence has made it host is owed nothing. The tab
  ahead then keeps the departed host's last table, on a code the leaver holds and with a round on
  if that was a start, until the host's next change. What that change does turned on the
  verification: a change to the table is earlier there, so the tab owes the host the further
  table and hands it over, and a round the old host started survives. A Start pressed again starts
  the round again, on the host's code. A probe of 27 Nov: round 1 on the old code everywhere after
  a mode change, on a new code after Start. A sit the old host decided last is lost either way.
- **The captain pressing Start again in the second before a handed-on start is paid starts the
  round twice.** It is the likely press, because the captain never saw the round start (the
  verification's probe: two codes for round 1, 500 ms on). The debt waits `PACE_MS` because paying
  at once let a stale table start a round (seed 246, above).
- **Two hosts each taking one start, where the one holding it for the pace never hears the other's
  start, and somebody who heard the code leaves in that second:** the held start still goes out on
  a new code, and the tabs already playing the other's start change code mid-round. It needs a
  message lost or late as well as two hosts at once. Never re-minting a held start would bring back
  what review found, a leaver holding the round's code, which needs only one host and a leaver in
  that second. A start heard on another code now counts as unheard here, because whoever took it
  changes code when the held start reaches them either way.
- Two hosts each taking the same start from different tables, Bo's with a sit in it: round 1 is
  on everywhere, but its starters can change once, when Bo's state lands.
- A host whose toy reopens while states from its last session are still on their way can be
  handed one older than what it published, by the publisher half of `answersHello`. Each late
  state that lands after it, and is no further into its rounds, ties the host's next change at one
  seq, one publisher and one code, so the table heals one change later for every late state: 2
  changes for one, 4 for three. A late start is further on, and its tabs are owed at the host's
  first change, which keeps the round (the third verification, above). That needs out-of-order
  delivery across a remount. A reopened host whose hello nobody answers is owed its table at its
  first change too, because the new code tells its states from a late copy.
- **A start from a host's closed session, landing after the table has moved on without it, is
  taken over the living table**, because it is further into its rounds, and with it the old
  session's chairs: a code or a chair changes while a round is on. Two seeds in the verification's
  4,000 of the wire-alone config (602364 and 602622), the same on ce952359 and on this tree. It is
  the price of rounds before seq, and needs out-of-order delivery across a remount.
- **A round started while the newcomer handed the code still hosts is played on a code a friend
  who has gone heard.** `relayed` counts who heard a code from the tab that handed it on, and only
  that tab, once it hosts. Cy hosts with Dee and hands Bo, the lowest id, the code; Bo's own count
  is lost; Ann arrives, Bo hangs up, and Cy answers Ann's hello too. Ann now hosts, and her `knew`
  never had Bo, who was gone from her roster before her toy opened, so Cy's Start plays round 1 on
  the code Bo heard: the verification's probe, reproduced on this tree. It needs a lost fold and a
  second hand-over inside one arrival, and the relay's door still asks Bo to be friends with
  everybody in the room. Proposal, for step 6: a tab whose `relayed` names somebody the host's
  `knew` lacks asks the host to count them, a request of its own on the wire.
- A state the host hears, rather than sends, opens no roster-lag window: the fold on hearing counts
  the roster as it stands then.
- A debt owed to a host that stops being host before it is paid still goes: one state nobody
  needed.
- **A host whose roster lags can re-mint for nobody.** Somebody in `knew` who has not reached its
  roster yet reads as somebody who left. It costs an extra state and a fresh code, between rounds
  only, and errs the safe way for a capability. The fold on reaching the roster late made it more
  frequent: 32 harsh seeds in 2,000 on c54b15f9 against 11 on c95544b3 (the verification's count),
  and 39 on this tree. Counting an absence only once it has lasted `ROSTER_LAG_MS` would remove it,
  at the price of a leaver keeping the code that long; step 6 can weigh it.
- **`by` names a publisher who is in `knew`, unless `knew` was already full.** Past 16, a state can
  name one id that neither `knew` nor a chair does, of the kind `knew` already lists.
- **A tab's seq can go back**, when it takes a table with a lower seq that is further into its
  rounds. Nothing here reads a seq as a clock, and step 6 must not either.

## Step 5: who referees a round, when the link tries again, and a quiet pointer

The rules a live table's link to the relay keeps, and who runs a round's play, as pure modules with
tests: `src/lab/live/referee.ts` and `src/lab/live/backoff.ts`. Nothing imports either yet, so
nothing goes on the wire: step 6 opens the link and sends the claims. One thing is wired, because it
is small and its whole test is the real code: `party.ts` asks `src/lab/live/livePlay.ts` before it
sends my pointer or a tap over a toy. Nothing sets livePlay yet, so in production it is always null
and the party sends exactly what it did. Nothing under `server/` or `supabase/` changes, so the
relay's code and the database are as they were, and `src/gpu` is untouched.

It is three commits, and a fourth from review. e35c643d carried the rules over from an earlier
session's notes, and this section with them. The commit after it replaced how a round's first
referee is chosen and added the arrival's tell, because the rules as first written leave two
browsers running one round (below). The third rewrote this section from what was measured on 10
Dec 2026, and corrected the comments in referee.ts and chairs.ts that said more than the rules do.
The fourth fixed what two verifications of the third found (Round 1, below).

### The rules, and why

- **The role is claimed by the lowest id among the round's starters who is linked and not away**
  (`refereeOf`). Starters are chairs.ts's `round.starters`, the people the round began with, so a
  watcher never referees, however low their id, and a watcher who follows the bus to another toy
  changes nothing. Linked is the relay's word, not the call's: a starter whose link is down cannot
  run anything. Away is what somebody has said of themselves, because a hidden tab's timers crawl.
  Spades has no browser referee: the relay deals (Evan's answer B, above).
- **The first referee is a claim like every later one** (`startRound`). A round starts on each tab
  holding whatever claim to it that tab has heard, `UNCLAIMED` (epoch 0) if none, and the tab that
  by its own link is the one claims epoch 1. The start comes over the call and the links over the
  relay, so a tab can start before its link has heard somebody arrive or leave, and one that worked
  out the referee silently from its own link held somebody nobody else did, for the whole round.
  A claim that beats the call's start to a tab is kept, not started over.
- **A tab whose link opens tells the room what it holds, and whoever holds newer says it back**
  (`retell`, `hear`). A claim reaches the sockets in the room once, when it is made, so a tab whose
  link was down then never hears it, and a referee whose link blipped while the role moved holds its
  own old claim, by its own link still its own. So the arrival tells the room its claim, UNCLAIMED
  included, which is how it asks; every tab holding newer says theirs back to that account alone
  (the relay's `to`); and a tab that comes to hold a claim from a back tells the room in turn,
  because the room may be as far behind as it was and whoever knew may have gone. A claim is never
  answered: whoever made it was answered when its own link opened. The relay strips `to` before
  forwarding, so how a claim was said (`claim`, `tell` or `back`) travels inside the frame.
- **The role changes hands only when its holder goes, and never comes back by itself** (`handover`).
  When the holder's link closes or they go away, the lowest starter left claims the next epoch.
  When the old referee returns, nothing happens: the game is running on somebody else's screen, and
  moving it back would cost the round a second handover for nothing.
- **Two claims at once are settled the same way on every tab** (`takes`): the higher epoch, then the
  lower id. That is room.ts's `newer`, imported as chairs.ts imports `lowest`, so all three roles
  break ties on ids one way. An epoch is one more than the claim it takes over from. It is never a
  clock and never chairs.ts's seq, which can go back.
- **Linked is counted by socket** (`linksAfter`, `linkedOf`). The relay names sockets:
  `labin {who: [{from, uid}]}` on arriving, `lab-here {from, uid}`, `lab-gone {from}`. A tab that
  reloads opens a new socket, and the relay may let it in before the old one's close lands. Read by
  account, that close would make a referee who never left look gone, and hand the round over from
  under them.
- **And my own link is in the room from its `labin` until it closes, not from when it opens.**
  Until the relay says who is there, a link knows nobody in the room, and counting myself linked
  there makes me the only starter linked: the holder looks gone, and I claim the role from a
  referee who never left (Round 1). So the room is null outside those bounds, and `linkedOf` of it
  is nobody, me included.
- **A cold start is survived: the first socket may take 70 s** (`CONNECT_MS`). The relay sleeps on
  Render's free plan and takes 30–50 s to wake, by voiceSession.ts's account, and the table says
  "up to a minute" while it counts. The line says "Connecting…" for 3 s and then counts the wake
  (`linkLine`). Giving up at 30 s would tell four friends the game server cannot be reached at every
  first game of the day.
- **A lost link tries again at 1, 2, 4, 8, 15 and 15 s, and the round is lost at 60 s** (`nextTry`).
  A blip is over in a moment, so the first try is soon; a relay not back by 15 s is not coming back
  soon, and a round paused for a minute is one nobody is still waiting for. That is for a link that
  was up at least 15 s. The socket that was lost is one of the minute's six (next), so a link up
  for less waits 30 s less its time up for its sixth try, and one lost the moment it opened tries
  five times (Round 1's table).
- **And never more than six sockets in any minute, counting every socket the link opened.** The
  relay's connection gate lets one address open 30 a minute and then refuses the whole address for
  the rest of it, a household's other tabs, Snake and the park included. A link that came back and
  was lost again starts its delays at 1 s, so a cap counted only since the last loss lets a flapping
  relay drive one tab past its share. One account may hold four places (`LAB.tabs`), so every one of
  them reconnecting at once opens at most 24 of the 30. The test reads both numbers out of the
  relay's own source.
- **Nothing over a toy I am playing live** (`party.ts`, `livePlay`). At a live table the pointer is
  playing: Air hockey's paddle, Stackfall's piece. The game already shows every friend where it is,
  so the party's copy would be the same movement again, as Realtime messages each friend is metered
  for, drawn over the game on their screens. Not the toy position and not the page position either,
  which at the page rate would cost more than the toy's. It is asked before the friends-only gate,
  so a gate shut by a stranger arriving does not turn the paddle into a page pointer sent to them.
  Nor does anything go out for a press that began on that stage, wherever it is dragged until it
  ends: the stage holds the pointer, and the game reads every move (Round 1). Otherwise, off the
  stage, the page pointer goes out as it always has. Quiet is not gone: the cursor a friend already
  has of me stays where it last was until it is stale, about 6 s (party.ts's `STALE_MS`).
- **livePlay is held.ts's shape, and apart from heldSeat.** heldSeat is "a seat in an unfinished
  game", which the tour's Follow reads and a round between two starts still has. livePlay is
  "playing right now", which a watcher never is and a player stops being when the round ends. Two
  lifetimes, two stores. As with heldSeat, only the toy that set it can clear it. It tells toys
  apart, not mounts of one toy: a late clear from a toy's old mount clears its new mount's round
  (livePlay.test.ts), so step 6 clears it in the unmounting effect's own cleanup.

### Two browsers running one round, on the rules as first written (10 Dec 2026)

e35c643d had each tab work the first referee out silently, at the start, from its own link, as
`{e: 0, by: refereeOf(…)}`, and told a claim to the room only when it was made. Its own in-memory
relay started every tab at the same instant and never dropped a link across a start, so its tests
could not see what that does when links lag one another. The relay in `referee.test.ts` now starts
each tab on its own, at its own moment among the relay's frames, and drops and reopens links through
the start and the round. The same tests, with e35c643d's three rules put back in referee.ts
(the fifth builder's re-run at 11:56 EST, identical to the fourth's at 07:16 EST):

- **Cy has not heard Bo arrive when the round starts:** Cy holds Ann, and Bo, Ann and Al hold Bo,
  for the whole round. No handover ever fires, because each referee held is still linked. With the
  claim, all four hold `{1, Bo}`.
- **Bo, the referee, blips and Ann takes over:** Ann, Al and Cy hold `{1, Ann}` and Bo holds his
  own `{0, Bo}`, so two browsers run the game. With the tell and back, all four hold `{2, Ann}`.
- **Swept:** 1,312 of 2,845 judged histories over five people end with the linked tabs holding
  different referees or one who is not a linked starter, and 727 of 1,447 over eight. On the rules
  above, 0 and 0. A history is judged when somebody seated is linked at its end.

### Where it differs from the plan, and why

1. **The first referee is claimed, and an arrival is told who holds it.** The plan had `refereeOf`,
   `takes` and `handover`, and the first referee worked out by every tab. That is the split above.
   Added: `UNCLAIMED`, `startRound`, `hear`, `retell` and `Said`, with the link's roster
   (`linksAfter`, `linkedOf`) the plan left implicit. `refereeOf` takes chairs.ts's
   `round.starters` where the plan said `seated`: the people the round began with.
2. **`nextTry(tries, lostAt, now)` takes the time of every try, not an attempt number.** Only the
   times can hold six to a minute across a link that flaps: an attempt number restarts at each new
   loss, and the minute does not. The delays still count from the last loss alone, so a link back
   for a while starts again at 1 s. `linkLine` and `WAKING_MS` are the plan's counting waking line
   (graft J1-G10), which it gave the link.
3. **Every refusal the relay can send a Lab socket has words, not only the two step 3 left.**
   Kept in this step because step 3's Left handed `too-many-places` and `one-table` to it, and the
   words are pure. With them, `too-many-rooms` and `bad-room`, which the relay can also say to a
   Lab hello: a code with no words would show nothing. `liveWords.test.ts` reads labDoor.mjs's
   `SAY` and the relay's own `code:` lines, so a code added there and not worded here fails a test.
   `one-table` and `bad-room` are our own mistakes, never the person's, and both say so: "Something
   went wrong connecting to this table. Reload to play." `too-many-places` names the door's own
   numbers, two tables or four tabs, and its test reads `LAB.tables` and `LAB.tabs`.
4. **chairs.ts's header said the referee "is step 5's"** in two places, which stopped pointing
   anywhere once referee.ts existed. Comments only: they name referee.ts, and the one that says who
   the referee is now says it claims the role when it is free and keeps it, which is the rule.
5. **net.ts's header said the relay carries voice signalling** (the plan's own row). It has not
   since signalling moved to Supabase Realtime: a call reaches the relay only over HTTP, a ping to
   wake it and `/ice` for its TURN credentials. The header says so now; no code changes.

### Measured, 10 Dec 2026

- **Tests:** `referee.test.ts` 40, `backoff.test.ts` 9, `livePlay.test.ts` 5,
  `party.pointer.test.ts` 6, and `liveWords.test.ts` 28, three of them new or changed. Against
  stubs (12:03 EST): 35 of 40, 8 of 9, 4 of 5 and 4 of 6 red. The ones that stayed green are
  controls and guards a stub that does nothing also keeps: an older or repeated claim ignored, Bo
  back from away not taking the role, an away referee never claiming, the door's size read as 8,
  four places under the address's gate, the party's control run and another toy's round, and
  unsubscribing. Every one of them went red under a mutation below. `party.pointer.test.ts`
  (happy-dom) drives party.ts's real `flush` and `onTap`, with only the call and the friends-only
  gate stood in, and dispatches from the element under the point with `pointerId: 1`.
- **Sweeps:** `refereeOf` over 20,000 random tables, the expectation the smallest eligible id
  compared as a BigInt; `takes` over 5,000 rounds of 2 to 5 tabs hearing the same claims in
  shuffled orders, repeats included; the relay over 3,000 histories of five people and 1,500 of the
  door's eight, any four seated, a chair sometimes a computer. In those, re-measured on 11 Dec
  over the corrected double (Round 1): 2,845 and 1,447 judged, 2,983 and 1,500 where a tab's link
  disagreed with the relay's as the round began, 1,156 and 822 starts landing on a link let in
  before its labin was read, 2,130 and 1,056 tabs already holding a claim when their own start
  landed, 7,665 and 7,458 backs, and 927 and 268 tells a back taught. `nextTry` over
  4,000 lives of twelve losses each: 136,921 sockets, 745 tries held back by the minute's cap,
  14,912 losses given up, and no minute busier than 6, with 6 reached; and 500 lives of four places
  at once, under the address's gate. Every sweep asserts its own reach.
- **What the tells and backs cost there:** 26,217 frames for 18,753 links opened over the five, and
  20,485 for 13,450 over the eight, 1.4 and 1.5 a link; the most in one history 27 and 39, the most
  per link opened in one history 3.67 and 4.75, and never more than 5 claims in a round (11 Dec;
  10 Dec's double also counted the claims made from links at the door, and read 26,563, 20,685, 28
  and 4). In a room the door's size that agrees, an arrival costs at most 1 + 7 + 1 frames and a
  blip of a tab holding the round costs 1 (tests). With the door's eight changed to twelve, the same test still holds at
  1 + 11 + 1; only its guard that the room is eight goes red.
- **Mutations, 46, each made once and put back,** with every file's md5 checked after each, red
  counted over `src/lab/live` and `party.pointer.test.ts` (286 tests). Every one went red, and so
  did every test in `referee`, `backoff`, `livePlay` and `party.pointer` under at least one, with
  the three liveWords tests e35c643d added or changed (the door's-size guard under the twelve, by
  the name it then has, "is 12 sockets"). 41 were run by the fourth builder at 07:14–07:22 EST;
  5.7 and R1 were run again by the fifth at 11:56 EST with the same red to the test, and the last
  5 at 12:01 EST. The plan's rows, with the first test each turns red:

  | Row  | Mutation                            | Red | First red                                                         |
  | ---- | ----------------------------------- | --- | ----------------------------------------------------------------- |
  | 5.1  | a constant 1 s delay                | 2   | 5.1 "waits 1, 2, 4, 8, 15 and 15 s": `[1000 ×6]`, wanted the six  |
  | 5.2  | the connect timeout at 30 s         | 2   | 5.2 "still waiting at the slowest cold start": `'unreachable'`    |
  | 5.3  | `>=` on the epoch                   | 8   | 5.3 "an equal epoch goes to the lower id": `true`, wanted `false` |
  | 5.4  | the referee from the relay's roster | 22  | 5.4 "not even one with the lowest id": Al, wanted Bo              |
  | 5.5  | `refereeOf` asked afresh every tick | 3   | 5.5 "leaves the role with Ann": `{e: 3, …}`, wanted null          |
  | 5.6  | the next referee from the roster    | 17  | 5.5 "hands over … to the next": null, wanted `{e: 2, by: Ann}`    |
  | 5.7  | the first claim heard kept          | 8   | 5.3 "an equal epoch goes to the lower id": `false`, wanted `true` |
  | 5.8  | referee = table host                | 23  | 5.4, as 5.4, and 5.8 "Al hosts and watches, … Bo referees"        |
  | 5.9  | watchers counted as linked          | 22  | 5.4, as 5.4                                                       |
  | 5.10 | `clear` from any toy                | 2   | "a clear from another toy does nothing": null, wanted `'stack'`   |
  | 5.11 | livePlay read in `onTap` only       | 4   | 5.11 "while I play Stackfall live": 5 pointers, wanted none       |

  5.4, 5.8 and 5.9 come to one change in `refereeOf`, a set wider than the starters that lets the
  lowest-id watcher in: three names for one fault, not three faults caught. The rules the fix
  replaced, and each part of the fix taken out:

  | Mutation                                             | Red | Sweeps split (of 2,845 / 1,447)      |
  | ---------------------------------------------------- | --- | ------------------------------------ |
  | R1 e35c643d's rules: worked out silently, never told | 21  | 1,312 / 727                          |
  | R2 an earlier draft: each arrival told by every tab  | 10  | 486 / 307                            |
  | R3 a start forgets a claim heard before it           | 3   | 379 / 142                            |
  | R4 an older tell is never said back to               | 9   | 573 / 189                            |
  | R5 what a back taught is kept to itself              | 4   | 1 / 0, the eight's red on its reach  |
  | R6 a claim is answered as a tell is                  | 1   | 0 / 0: the unit test of `hear` alone |
  | R7 an arrival holding nothing says nothing           | 7   | 420 / 171                            |
  | R8 every tab tells the room on every arrival         | 6   | 0 / 0; a blip costs 7, an arrival 15 |

  R6 is the one part of the fix that is a choice rather than a repair: answering claims too splits
  nothing and costs frames. R8 splits nothing either, and is refused for what it costs: a blip of a
  tab holding the round costs 7 frames where 1 does, and an arrival 15, over the bound of 9. Under
  R5 the eight's sweep, and under R8 both, go red on their reach: they see fewer tells a back taught
  than they assert.

  And the mutations beyond the plan's, each with the count it turned red: no minute cap 3; the cap
  counted only since the loss 3; never gives up 4; the round lost at 30 s 2; delays counted from
  every try 4; the waking line from 0 s 1; `lab-gone` read by account 1; `linkedOf` without me 19;
  `labin` merged into the old room 1; `lab-gone` taking every socket 12; `lab-gone` from a socket
  never heard of emptying the room 1; `handover` ignoring an away holder 1; `refereeOf` not
  skipping the away 4; `refereeOf` by chair order 20; `takes` by id before epoch 11; a higher epoch
  never winning 21; the door letting twelve in 1; `flush` quieting only the toy position 3; `flush`
  asking the gated spot 1; `flush` quiet over every stage 4, and over any stage while any round is
  on 1; `onTap` without livePlay 2; `livePlay.set` holding nothing 8, or telling nobody 1; a
  listener never let go 1; no words for `too-many-rooms` 2; three tables in the `too-many-places`
  sentence 2. The record of each, with every red test's failure line, is the builders' scratch
  (`s5b/muts*.out.json`, `s5c/muts3.out.json`), not this file. All 46 were run again in Round 1,
  over the corrected double and its new tests, and every one is still red; the counts that moved
  are there.

- **On a dev call, 10 Dec 2026**, my own dev server (`npx vite --port 5397 --strictPort`, with
  `VITE_SUPABASE_URL` and `VITE_WS_URL` pointing at local ports where nothing listens, and every
  request off the dev server refused by the browser: 12 per run). Bo
  (`#dev-call?name=Bo&id=00000000-0000-0000-0000-000000000001`) and Ann (`…name=Ann&id=…0002`) in
  one Playwright context, both on `#lab?demo=stack`, Bo sharing. A third page listened on the dev
  call's own transport, the `dev-call` BroadcastChannel (`src/dev/labCall.ts`), and counted Bo's
  `party` envelopes while his mouse moved over five points on the Stackfall stage three times, two
  touches landed there (`pointerId: 1`), and then the mouse moved off the stage. livePlay was set
  and cleared through the app's own instance, the URL `performance.getEntriesByType('resource')`
  says the page loaded (`/src/lab/live/livePlay.ts`).

  | Run, EST          | Phase                     | `stack` ptr | page ptr | `stack` tap |
  | ----------------- | ------------------------- | ----------- | -------- | ----------- |
  | control, 12:00:45 | over the stage            | 21          | 0        | 2           |
  |                   | over the stage, again     | 21          | 0        | 2           |
  |                   | off the stage             | 1           | 11       | 0           |
  | 12:00:58          | over the stage, last      | 21          | 0        | 2           |
  | main, 12:01:11    | over the stage, unset     | 21          | 0        | 2           |
  |                   | over it, livePlay `stack` | 0           | 0        | 0           |
  |                   | off the stage, still set  | 0           | 11       | 0           |
  | 12:01:23          | over the stage, cleared   | 22          | 0        | 2           |

  The control's one toy pointer off the stage is the mouse's first step out, half way from the last
  point on the stage; with livePlay set, that step is quiet too. Both tabs were still on
  `#lab?demo=stack` at the end of each run. The fourth builder's runs at 07:20 and 07:21 EST read
  the same but for one pointer either way (22, 22, 1/11, 22 and 22, 0, 0/11, 21). The dev call
  sends a tab on to a plain `#lab` once it has read its name, and the Lab then names the toy it
  opens on, so the probe names Stackfall only after that, or the pointer goes out as Swarm's.
  A dev server started with no Supabase URL at all does not get that far: the page stops on the
  finance module's missing-env error and stays on `#lab`.

  **And at 375 with touch emulated** (`isMobile`, `hasTouch`; `(pointer: coarse)` matched,
  `maxTouchPoints` 1), the same two tabs, with real touches from Playwright's touchscreen on three
  points of the stage: 3 Stackfall taps out with livePlay unset (12:14:54 EST), 0 with it set, and
  3 again once cleared (12:14:56), and no pointer of either kind from a finger, as before step 5.
  No layout or control changes in this step, so there was no viewport sweep to run.

### Round 1: what two verifications found, each with a test that failed first (11 Dec 2026)

One verification read the rules and one drove the wiring, both against 4ff16c7e. They found three
defects of step 5's own. Each was written as a test first and run against 4ff16c7e's code
(01:29:05–01:29:07 EST: 7 red of 292, each for the reason below), then fixed in 310b5073.

1. **A link let in by the relay but not yet told who is in the room counted me as linked, and the
   role left a referee who never went.** `linkedOf(links, me)` took `me` from its caller, and the
   relay double passed it whenever the tab had a socket. So a tab whose start landed between its
   socket opening and its `labin` saw an empty room with itself in it. It was the only starter
   linked, found the holder gone, and claimed. Bo referees and never leaves; Cy's link drops and
   reopens, and the call's start lands on Cy before its `labin`. Cy claimed `{2, Cy}`, and every
   tab ended on it. The sweeps passed it, because their judge asks only that the tabs agree on a
   linked starter: 549 claims over the five and 134 over the eight were made from a link at the
   door.

   The fix is in the rule, not only in the double. `Links` is null until my own `labin` and again
   once my socket closes, `linksAfter` keeps it null until a labin comes, and `linkedOf(null, me)`
   is nobody, me included. The caller no longer chooses whether to count itself, which step 6's
   client would otherwise have had to get right. The double also refuses to send from a tab with no
   socket. Tests: the roster before a labin; a start on a reopened link, and one on a first link
   at the door; and a judge in both sweeps that no claim comes from a link at the door, with 1,156
   and 822 starts landing on one.

2. **A socket lost at the clock reading it opened counted as a try after the loss.** The count was
   `t >= lostAt`, so the first wait was 2 s and the 1 s try was lost: `nextTry([0], 0, 0)` gave
   2,000 ms. A try always opens at least a second after the loss, so a socket at the loss's own
   reading is the one that was lost: `t > lostAt`. The 4,000-life sweep never reaches a tie
   (136,921, 745 and 14,912 either way), which is why its mutation stayed green on 10 Dec.

3. **A press that began on the stage of the toy I play live, dragged off it, went out as the page
   pointer**, 10 for one drag, at the page rate. The stage's canvas captures the pointer when it is
   pressed (CanvasStage.tsx), as a finger's first target does anyway, so the game reads every move
   of the press wherever it goes. `flush` had only the point, which was off the stage. `onMove`
   now asks the target too (`onLiveStage`), and drops a page pointer still waiting for its frame.
   `flush` still asks the point, for a press that began off the stage and crosses it. With the
   target asked, the hover tests no longer needed `flush`'s check, and 10 Dec's 5.11 mutation went
   green, so that crossing has a test of its own now.

**What a lost link's tries look like, by how long it was up** (backoff.test.ts), every try refused
at once:

| Up before the loss | Waits (s), 310b5073  | On 4ff16c7e     |
| ------------------ | -------------------- | --------------- |
| 60 s or 15 s       | 1, 2, 4, 8, 15, 15   | the same        |
| 10 s               | 1, 2, 4, 8, 15, 20   | the same        |
| 0.1 s              | 1, 2, 4, 8, 15, 29.9 | the same        |
| 0, one reading     | 1, 2, 4, 8, 15       | 2, 4, 8, 15, 15 |

The sixth wait is 30 s less the time up, and never under 15 s, because the socket that was lost is
one of the minute's six. A link lost the moment it opened tries five times. That is the cap doing
its job; the sentence that promised six tries now says when.

**In a browser.** I used the wiring verification's own Playwright probes on my dev server
(`npx vite --port 5471 --strictPort`, with `VITE_SUPABASE_URL` and `VITE_WS_URL` at
`127.0.0.1:9`). Bo and Ann were on the dev call, and messages were counted on its
BroadcastChannel. livePlay was set through the URL the page loaded.

| Phase                                                   | 4ff16c7e (verifier) | 310b5073          |
| ------------------------------------------------------- | ------------------- | ----------------- |
| 1440, mouse dragged from the Air hockey stage out, set  | 10 page             | nothing           |
| 1440, the same drag, unset (control)                    | 1 hockey, 10 page   | 1 hockey, 10 page |
| 375 touch, a finger from the stage out, set             | 10 page             | nothing           |
| 375 touch, the same, unset (control)                    | 1 tap, 10 page      | 1 tap, 10 page    |
| 820, coarse rules injected (5,433 bytes), the drag, set | 10 page             | nothing           |

The runs were at 01:40:15–01:41:25 (1440), 01:41:35–01:42:02 (375, `(pointer: coarse)` true,
`maxTouchPoints` 1) and 01:42:10–01:43:07 EST (820). The canvas logged the capture each time: one
move inside, ten outside, one `gotpointercapture`. Every other phase of the three runs matched
4ff16c7e's within one message: over the stage, off it, another toy's round, a clear from the wrong
toy, `#home`, and a reload. Nothing in this round changes a layout or a control, so there was no
viewport sweep to run.

**Mutations, run again.** 55 mutations ran at 01:45:22–01:47:15 EST over `src/lab/live` and
`party.pointer.test.ts` (296 tests), with every file's md5 checked after each, and every one went
red. They are 10 Dec's 46, three of them adapted to the new signatures (`linkedOf` without me,
`labin` merged, delays counted from every try), and nine new ones:

| #   | Mutation                                               | Red | First red                                                        |
| --- | ------------------------------------------------------ | --- | ---------------------------------------------------------------- |
| N1  | `linkedOf` counts me before my labin (4ff16c7e's rule) | 6   | "is nobody, me included, before my labin": a Set of me           |
| N2  | a frame before my labin starts the room from empty     | 1   | the same test: a Map, wanted null                                |
| N3  | `t >= lostAt` (4ff16c7e's)                             | 2   | "counts the socket that was lost as the link": 2000, wanted 1000 |
| N4  | the minute's cap counting only tries since the loss    | 4   | "a link up for less than 15 s waits longer": 15, wanted 20       |
| N5  | `onMove` not asking the target (4ff16c7e's)            | 1   | "a press that began on the stage is the game": 3 page pointers   |
| N6  | `onLiveStage` over any toy's stage in any round        | 1   | "a round on another toy quiets only that toy": 0 of 5            |
| N7  | `onLiveStage` true anywhere while the toy is on screen | 3   | "off the stage the page pointer still goes out": 0 of 3          |
| N8  | `onMove`'s check keeping a page pointer waiting        | 1   | "a page pointer still waiting … is dropped": 2, wanted 1         |
| N9  | livePlay's clear never clearing                        | 6   | "both come back the moment the round is over for me": 0 of 5     |

Of 10 Dec's, these counts moved, all because of the new tests: 5.1 from 2 to 4, 5.4 22 to 24, 5.6
17 to 19, 5.8 23 to 25, 5.9 22 to 24, 5.11 4 to 1, R1 21 to 23, R2 10 to 11, R3 3 to 4, no minute
cap 3 to 4, the cap counted since the loss 3 to 4, never gives up 4 to 5, the round lost at 30 s 2
to 3, delays from every try 4 to 6, `linkedOf` without me 19 to 25, chair order 20 to 22, ids
before epochs 11 to 12, `flush` quieting only the toy position 3 to 1, `flush` quiet over every
stage 4 to 5, `livePlay.set` holding nothing 8 to 11, `lab-gone` taking every socket 12 to 13, and
a higher epoch never winning 21 to 23. Over the corrected double, the R rows split the sweeps 1,264
/ 709 (R1), 501 / 309 (R2), 381 / 141 (R3), 578 / 186 (R4) and 468 / 184 (R7). R5 splits 1 / 0
and goes red on the eight's reach, R6 splits none, and R8 goes red on the reach of both.

**Tests now:** `referee.test.ts` 43, `backoff.test.ts` 11, `livePlay.test.ts` 6,
`party.pointer.test.ts` 10, and `liveWords.test.ts` 28.

**Sentences corrected:** backoff.ts's header and the bullet above, which said six tries with no
condition. livePlay.ts and the bullets above now say that the cursor lingers about 6 s, that step
6 clears on unmount in the cleanup itself, and that the store tells toys apart, not mounts.
party.ts's `flush` comment and party.pointer.test.ts's header now cover a press that began on the
stage. referee.ts's header now says the room starts at my labin. The sweep figures above were
measured again.

**Judged, and left to step 6.** Both were measured by the wiring verification and again here.

- **The cursor a friend already has of me lingers.** After livePlay was set, Ann's
  `.party-cursor` for Bo stayed up 5.1 s at 1440 and 5.0 s at 820 while Bo kept playing, and was
  gone from 5.5 and 5.4 s: `STALE_MS` (6 s) and the sweep. Bo cannot send it away without
  withdrawing his presence until the next beat as well (`announceGone`), so it is Ann's table that
  should stop drawing it at once, for whoever is seated in a live round on that toy.
- **livePlay stays set off the toy.** After `#home` and back on Air hockey, the stage stayed quiet
  until a reload (one bus message and no pointer, at 1440 and 820). That is the store doing what it
  says, since nothing sets it in step 5. It makes step 6's clear on unmount a requirement, not a
  nicety.

**Older, on main, and left as they are:**

- `supabase/functions/lab-move/core.test.ts`, "bowling by turns … plays versus to the end", ran
  75,263 ms against its 60,000 ms limit in the verification's full-suite run of 10 Dec, and passed
  186 of 186 in 91 s on its own. It wants a longer timeout or fewer seeds. Step 5 touches nothing
  under `supabase/`.
- `src/lab/social/held.ts:18` says a toy unmounting late "cannot clear its successor's" seat. That
  holds only when the successor is a different toy: the store tells toys apart, not mounts, as
  livePlay's corrected header now says. `useLabRoom.ts` sets it and clears it in one effect's
  cleanup, which is the shape that keeps it safe, so only the sentence overstates.

### Left

Each item the earlier steps left for this one or for "the client", and where it now belongs. Step 5
is the pure link rules, the referee and the pointer; step 6 is the client that opens the link, sends
on the wire and draws the table.

- **Done here:** the words for `too-many-places` and `one-table` (step 3), with `too-many-rooms` and
  `bad-room`; the connect timeout and the waking line (graft J1-G10); the relay's per-address gate,
  kept by the minute's cap (step 3's "no per-address cap" stays the relay's decision, and the client
  now keeps inside the gate); linked counted per socket, and my own link counted only from its
  labin (Round 1); and "a seq is never a clock" (step 4): epochs are their own count and every time
  in backoff.ts is the caller's. That last one stays a rule for step 6.
- **Step 6, from steps 3 and 4, unchanged:** `LAB.globalHz`'s revisit (Evan's answer of 27 Nov),
  which needs the first thing that sends at real rates, and nothing here sends; the
  `door-unavailable` retry (step 3), which is the link's, though nextTry already counts its socket;
  the hello's retry at 3 s, which is a timer on the call's `live` messages, not on the relay, and
  nothing here keeps a timer; the captain's second Start in the second before a handed-on start is
  paid, which is the Start button's; `relayed` counting a newcomer's hand-over (step 4's proposal, a
  new request on the call's wire); counting an absence only once it has lasted `ROSTER_LAG_MS`; and
  the first checks on a call, which need the table wired. The rest of step 3's Left is the relay's
  and Evan's, and step 4's other items are chairs.ts behaviour accepted at step 4: neither is the
  client's to do.
- **Step 6, new:** setting and clearing livePlay, and heldSeat, which this step does not touch.
  livePlay is cleared when the toy unmounts, in the effect's own cleanup and never after an await
  or a timer, and set again when the toy mounts with the round still on: otherwise a round that
  ends while I am off the toy leaves it silent until a reload (Round 1). `livePlay.subscribe` has no
  reader yet. On the receiving side, a friend's table stops drawing the party cursor of whoever is
  seated in a live round on that toy, which otherwise lingers about 6 s after they go quiet. And
  whether a seated phone player's presses on a toy's own pad, inside `.lab-toy` but outside its
  stage (Stackfall's ◀), stay quiet too: today they go out as the page pointer, as on main (13 and
  12 for a finger rocking on ◀, set and unset). The link that keeps `tries` and opens the sockets,
  where every socket counts, a `door-unavailable` retry and a reload included, and that waits the
  minute after `rate-limited`. Saying when you go away. The round's play inside a try that ends it
  with `ROUND_BROKE` rather than freezing every screen, and handing the round's state to a new
  referee, which nothing here carries.
- **Step 6, new, for the link:** a socket may wait `CONNECT_MS`, 70 s, to open, and a round is lost
  `LOST_MS`, 60 s, after the loss, so a try made late in a loss can outlast the round. The link
  says which ends it, for instance by giving a try only what is left of the 60 s.
- **Step 6, new, for the claims on the wire:**
  - A claim carries its round, so a tab holds claims for the round it is in and starts the next at
    `UNCLAIMED`, keeping only a claim to that next round heard before its start (`startRound`'s
    `heard`).
  - How it was said rides inside `d`, and a back goes with `to` set to the relay-stamped `uid` of
    the tell it answers, never to anything inside `d`.
  - Believe a `claim` only from a relay-stamped `uid` equal to its `by` and among the starters. A
    `tell` or `back` carries somebody else's claim, so of those only that `by` is a starter can be
    checked: the room is friends-only, and `d` is still anybody's.
  - **A claim rides the same rate windows as the moves, and the relay drops a frame past them
    without a word.** A dropped claim reaches nobody, and nothing here repairs it: the rules assume
    a socket in the room hears everything, in order. Either the table stays under the windows with
    room to spare, or the holder tells the room its claim again now and then; `hear` answers a
    repeated tell as it answers an arrival's (older takes it, newer says it back), but that repair
    is not tested here.
  - **An arrival claims before any back can reach it.** A starter coming back to a room whose role
    moved while it was gone claims from what it last held, and with a lower id than the holder's it
    takes the role at the same epoch: one handover more, the same on every tab (5.7). Waiting a
    back's round trip before claiming would spare it, and is a timer.
  - One account's two tabs at one table are one uid: when the role is that account's, both hold
    it, and only one of them may run the game. The relay drops a frame that reaches only its
    sender's own account (`reachesAnother`), so a back between those two tabs never arrives; the
    other people's backs do.
  - The door lets eight sockets into a room however many are on the call, so a twelfth friend is
    told `lab-full`, and the link must not try that again at nextTry's pace.
- **`lab-full` says "eight people"**, and the door counts sockets: one account's two tabs are two of
  the eight. A nit in the words, left as the plan wrote them.
- **11 Dec 2026, step 6a planned, not built:** the relay as dealer and computer player for a live
  Spades table (Evan's answer B) is planned in `docs/2026-12-11-lab-live-spades-dealer-plan.md`,
  corrected the same day after an independent check, with seven questions for Evan at its end
  (all seven defaults accepted the same day, OPEN-DECISIONS §32). It
  holds 6a's merge until step 6's Spades half has played a whole game against it on the stub, and
  lets step 6's generic half ship first (its question 6). It also gives step 6 rules of its own
  (when a client sends `start` and when `sync`; saying `away` when a tab hides) and leaves it one
  open case: a single friend's link lost past `LOST_MS` while the relay still deals to the rest.
- **16 Dec 2026, step 6's generic half built, dark:** the link, the wire, the hook and the table on
  screen, with a probe on the dev call, are in "Step 6, the generic half" below. The items above
  marked step 6 are answered there or carried to its Left.

## Step 6, the generic half: the link, the wire and the live table, shipped dark

The site half of a live table: the game bodies and the rate they go at (`wire.ts`), the link to the
relay's Lab room as a pure machine and as a hook (`link.ts`, `useRelayLink.ts`), the table drawn
from the call and the relay together (`useLiveTable.ts`, with `liveSeats.ts` and `away.ts`), the
table on screen (`LiveTable.tsx` and the `.live-*` rules in `lab.css`), a probe table on the dev
call (`src/dev/LiveProbe.tsx`, behind `live=1`), and a census that holds `LIVE_TOYS` to the
sources. **It ships dark.** `LIVE_TOYS` is empty, so no toy opens a live table and no production
page imports the link, the hook or the table. Spades is not on it (6A, question 6: the generic half
ships first), and Stackfall is step 7's. Nothing under `server/` or `supabase/` changed, and neither
did `chairs.ts`, `referee.ts`, `livePlay.ts`, `party.ts` or `src/game/net.ts`. The one shipping
path touched is `cursorPlace`, which answers as it did while `liveSeats` is empty, and nothing in
production fills it. It was built to a plan written the same day, which is not in the repository;
"the plan" below is that one, and "the research plan" is the one before it.

### The rules, and why

- **The wire (`wire.ts`).** A body says its version, toy and round: `ref` (a claim as said), `away`,
  `go` (the countdown), `snap`, `in` and `out`. `readBody` refuses with one line per check, so a
  test can take each away; a later `v` reads as `'version'`, which the table says with Reload.
  `writeBody` refuses anything over the relay's 4,096 bytes **in UTF-8**, the relay's unit, so a
  body the relay would drop unsaid is never sent. `LAB_BYTES` and `ROOM_HZ` are written here, not
  imported from `labDoor.mjs`, which uses `Buffer`; the test asserts they equal the relay's.
- **Twenty frames a second a tab.** The outbox sends at most 20 a second, its control frames
  (`ref`, `away`, `go`) first and a repeated game frame collapsed to the latest. The relay's room
  window is 100 a second and one account's is 50: four players at 20 are 80, one account's two tabs
  are 40, and both leave room. The research plan's 40 a second let four players fill the room
  window and one account's two tabs fill theirs, and the relay drops a frame past a window without a
  word.
- **One gate for every socket (`link.ts`).** The first socket, a new table's code, Try again, a
  refusal's retry, the link coming back after a round and a reload all ask `capAt`, the minute's
  six, lifted out of `backoff.ts`; the times survive a reload in sessionStorage (times only, never
  the code). A visit's first socket that fails fast is still waking the relay, so it keeps the
  waking count and tries again until 70 s, never "Lost the game server" at 60. A door that says
  nothing for 50 s after `welcome` is `door-unavailable`. An `error` frame closes the socket at
  once, because Render's proxy eats the relay's close frame and a refused socket would sit there
  looking open. **One NetClient per socket, and `gen`**: NetClient's `connect` closes its old
  socket, whose `onclose` still fires later, and that late close must never mark the new one lost.
- **A loss ends when no try can land in time.** A try after a loss gets only what is left of the
  loss's minute, and the link gives up as soon as the next try the minute's six allows would land
  at or after it. So `LOST_ROUND` arrives at 60 s at the latest and earlier when the sockets are
  spent, and `UNREACHABLE` likewise by 70 s (measured below: 45 to 52 s and 60 s).
- **The table from two places (`useLiveTable.ts`).** chairs.ts runs on the call's `live` kind, as
  useLabRoom runs a call table, and referee.ts runs on the relay room. Each claim, tell, back and
  game body is believed by a rule of its own (`believeRef`). The hello goes again once, 3 s after
  it, while a newcomer holds no table. ▶ Start does nothing for 2 s after a press, with
  `aria-disabled` rather than `disabled`, so keyboard focus stays on it. The referee re-tells its
  claim, and every tab says whether it is away, every 10 s during a round and again on every
  arrival. A round held for the pace on the host's own tab is not begun: the referee waits until
  the round has been told to the call. **A tab whose link has just come into the room hands
  nothing over for 1 s** (`BACK_WAIT_MS`): what it holds may be stale, the claim made while its
  link was out never reached it, and its lower id would win an equal epoch. Its labin's tell asks,
  and a back answers within the second; one timer ends the wait and settles when the second is
  over, never asking the clock again (a timer can fire before the clock reads a second). A round's own
  start still claims at once, from a claim heard before it if one came over the relay first.
- **One account's tabs: the oldest visible one runs the round.** The relay carries nothing between
  one account's tabs, so the lowest id cannot decide between them; seniority in the room can, and
  a reload never takes the round over. A hidden runner hands it to the other, which resumes from
  the last snapshot heard. With none heard, it starts the game during the countdown it believed,
  or with a countdown of its own if it believed none and has followed no other tab of the
  account; otherwise the round is reported lost, as when another account takes over (a move
  inside one account keeps e=1, so the epoch cannot tell a start from a move; defaults 35 and
  37). A runner that hides with no other tab of the account able to take over keeps its game,
  and goes on in place when shown again (default 36). A move from the account's other tab is
  sent to the whole room, never to its own account: the relay drops a frame that reaches only its
  sender's own tabs, without a word.
- **A tab whose link gives up reports nothing.** It cannot hear the room, so it cannot know whether
  the others still can; reporting would end a round that everybody else is still playing. It ends
  the round on its own screen with `LOST_ROUND` and Try again. If every starter is down, the round
  ends when one comes back and cannot resume it, or when the captain presses **End this round for
  everyone**. A step that throws ends the round with `ROUND_BROKE`, reported by the runner, said on
  every tab.
- **Three stores.** heldSeat (Follow offers instead of moving) holds from the call's start while I
  am a starter; livePlay (my pointer goes quiet over the toy) from my tab's first believed claim;
  liveSeats (who is seated) on every tab at the table, so a friend's screen stops drawing a seated
  player's cursor from the moment the round starts, not 5 s later.
- **The table on screen (`LiveTable.tsx`).** One polite region, placed first in every return so
  React keeps the node from the table to the gate shutting; each failure said once when it begins
  and again only when it comes back. The countdown's digits are `aria-hidden` and said once in
  words. Levels are buttons in a group, not a `select`. Nothing animates. When the control the
  keyboard pressed goes away (▶ Start once the round lands, a chooser, a level), the table itself
  takes the focus (`tabIndex` -1), never the page; in a toy, Start names the table to the Lab's
  focus rescue. A stopped round's sentence is a line of its own beside the link's, and a lost
  round's shows only until the link has come back since the loss: a round lost with the tab's own
  link in keeps it until the next round. Who lost it is decided when the loss lands: `LOST_ROUND`
  ("The game server didn't come back…") while this tab's link is out, `ROUND_LOST_HERE` ("This
  round couldn't carry on…") while it is in, and a link that drops afterwards does not change
  which. `LOST_ROUND` also needs the tab to have seen that round played with its own link in, or
  its own line to have said `LOST_ROUND` about it already: one lost before the tab was there, or
  before its link got in, takes `ROUND_LOST_HERE`, since its cause cannot be known there. The
  table below has every way a tab comes to show a lost round. Every control is 44 px
  under `(max-width: 640px), (pointer: coarse)` and 36 px otherwise; a chair's name has a 64 px
  floor and ellipses, so the rigid parts of a chair never crush it to nothing.
- **The census.** `LIVE_TOYS` is exactly the toys whose source calls `useLiveTable(`; the same
  reading over every `.ts` and `.tsx` in the site, setting aside exactly the toy files it counted,
  finds the one other caller, the dev probe, so its answer is about the toys and a call in a
  helper module cannot hide; and `sendsFor` is the counting rule for every toy the registry lists.

#### Every way a tab comes to show a lost round

Four review rounds in a row each found one more path to the wrong sentence, so this is the whole
table rather than the latest path. One rule decides every row: **the game server is blamed only
where this tab itself knows its own link was out across the loss**, which means its link was in
while it saw that round `on` (or its own line had already said `LOST_ROUND` about that round), and
is out when the loss lands. Anywhere else the tab says `ROUND_LOST_HERE`, which names no cause:
less specific where the server did lose it, never false. Who declared the loss (the tab running
the game claiming with no snapshot, the toy refusing a claim, a handover to a tab that has heard
none, or the captain's End round) changes nothing, because no tab can tell which it was. A broken
round is always `ROUND_BROKE`. Each row has a test in `LiveTable.render.test.tsx`.

| How this tab came to the loss                                               | Link when the loss lands                           | Says                                                             |
| --------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------- |
| saw the round `on` with its link in                                         | in (whoever declared it, this tab's own claim too) | `ROUND_LOST_HERE`, until the next round or the link out and back |
| saw the round `on` with its link in                                         | out: `lost`, opening again, door, refused, gave up | `LOST_ROUND`, until the link is back                             |
| opened or reloaded mid-round, then got in                                   | in / out                                           | as the two rows above                                            |
| opened or reloaded mid-round, never in before the loss                      | `off`, `opening`, `door`, gave up at the door      | `ROUND_LOST_HERE`, until the link is in (round 5)                |
| opened or reloaded after the loss                                           | anything                                           | `ROUND_LOST_HERE`, until the link is in (round 4)                |
| saw an earlier round, renders held through this one                         | out                                                | `ROUND_LOST_HERE` (round 4)                                      |
| a starter whose own link gave up after a loss, round still `on`             | gave up (`lost`)                                   | its own line `LOST_ROUND`, Try again, End round if captain       |
| the same, the round then reported lost (End round, or another tab's report) | gave up, then opening again (`roundOver`)          | `LOST_ROUND`, said once, never both (round 5)                    |
| a link that goes out after a loss that landed with it in                    | in at the loss                                     | `ROUND_LOST_HERE` while out, gone once back                      |
| the next round lost in one render from the last                             | either                                             | decided afresh for that round                                    |
| the gate closing under a lost round                                         | `off`                                              | `GATE_CLOSED` only, nothing more said about the round            |

The trade-off is in the fourth row: a tab that reloads during a real outage, never gets back in,
and then hears the round ended shows the neutral words rather than `LOST_ROUND`. The line of a round
lost before the tab's link got in goes once the link is in, as round 4 decided for a late tab,
while the tabs that were in keep theirs until the next round; both are sentences that are true
and differ only in how long they stay.

### Where it differs from the plan, and why

- **20 frames a second, not 40** (the research plan's §2.6): the arithmetic above.
- **`LIVE_CALLS` is untouched.** Whether a toy at a live table also counts as ways.ts's `live` is
  step 7's question, asked when there is a toy to route; the census uses `LIVE_TABLE_CALLS`.
- **No seam for the Spades half.** It adds its own branch when it lands.
- **The stopped result, and `END_ROUND`.** A round that stopped is a result chairs.ts already
  carries (`{ stopped: 'broke' | 'lost' }`, read before the toy's own), and End this round for
  everyone is the captain's, shown only under `LOST_ROUND`.
- **The runner by seniority, not by lowest id**, for one account's tabs (above).
- **One hello retry, counted in `sendsFor`**: `LIVE_SENDS = 4 + 2 * HELLO_RETRIES = 6`.
- **`STAND`, "Stand up"**, is new: chairs.ts's `stand` is anybody's request, and nothing offered it.
- **My own chair says "You".** The first end-to-end run showed Ann's own chair as "A friend": the
  hook's names come from the call's roster, which never holds me. chairName now says You for
  `v.me` (601fa518).
- **The referee waits until the round is told** (3538550e). On the stub, the host's paced start
  sent `go` before the round itself reached the others, and Ann never saw a countdown.
- **Somebody leaving the call is not named as off it for 3 s** (`OFF_CALL_GRACE_MS`, 25cd6480). A
  closing tab sends its `bye` to the call a moment before its socket leaves the room, so every
  close was announced as "… is connected to this game but isn't on the call."
- **A round ending under a link that gave up is not said as unreachable** (664f5ce2): for one
  render the line was `UNREACHABLE` before the link came back by itself, and a screen reader heard
  "Couldn't reach the game server." and then "Connected to the game server."
- **The gate shuts in the render it shuts in** (e46af064): the hook said neither live nor shut for
  one render, the table drew nothing, and the region holding `GATE_CLOSED` was a new node, which a
  screen reader does not announce.
- **The plan's example 40-character name is 41** ("Bartholomew Annalise Featherstonehaugh-Wy");
  the render test's fixture checks its own lengths and threw. Its names are 40 exactly.
- **`LOST_ROUND` is "by 60 s", not "at 60 s"**, and `UNREACHABLE` "by 70 s": above, and measured.
- **Follow is offered and not taken, and nothing moves after the round either** (check 3). The plan
  expected a starter to be moved once the round ended; useFollow keeps the offer, with a Go button
  ("Cy went to Go 9×9. You're in a game here, so you stayed."). That is useFollow's existing design
  and was not changed.
- **Try again on one starter with every link down resumed the round** (check 6), where the plan
  expected "no snapshot, stopped": the probe keeps the referee's snapshots on every tab, so the
  starter that claimed had one. The stopped path is the hook test's.
- **The dev call unshares on a reload**, so a reloaded probe tab shares again before it sits.
- **The waking count never shows 0:00 in the table**: the line says "Connecting…" for 3 s and the
  count starts at 0:03.
- **A computer has no remove button**: anybody sitting in its chair replaces it, as chairs.ts
  has it.
- From the first two builders, recorded in the PR: an `error` frame with a code that is not one of
  the Lab's refusals (`msg-too-large`, `bad-message`) is ignored, because the relay keeps those
  sockets open; a door that times out at the end of a loss's minute gives up as lost; `believe` has
  no rule for an epoch-0 claim or back, nor a `by` of '' (none could change an outcome, so none
  could be made to fail); the relay double's `kill` no longer says `lab-gone`, which no stopping
  relay does; a referee whose own link blips, with nobody to take over, goes on where it was;
  1,024 × an emoji is not under the cap once the body's overhead is counted, so the test asks the
  boundary from the shape; and commit 3's subject could not begin with `LIVE_TOYS` (commitlint).
- **From the review round (fixer round 1), each with a test red first:**
  - **A tab just back in the room waits 1 s before it takes the round** (`BACK_WAIT_MS`). The plan
    kept §31's step-5 default, "a returning starter claims at once", costing "one handover more".
    The code showed a worse cost: a starter whose link was out when the round was told came back
    holding UNCLAIMED, claimed {1, itself} with the lowest id over the real referee's {1, higher},
    had no snapshot, and so sent a second `go`: the round restarted from nothing on every tab, from
    a one-second blip at the start press (the hook test: Dee's countdown moved 3 s on, her
    snapshots read Cy 1, 2, 3 and then Ann 1). From a referee who had gone it resumed from its own
    snapshot from before the cut and rewound the score. Waited for from any labin, not only from
    UNCLAIMED, which leaves the second case.
  - **An account's second tab sends its moves to the room**: addressed to its own account, the
    relay dropped every one (labDoor.mjs's `reachesAnother`), so a phone beside a laptop that ran
    the round moved nothing.
  - **A captain coming back says nothing about the one in between**, who never moved; it was said
    as "… left".
  - **The focus goes to the table, not the page**, when the control it was on goes away. The
    `aria-disabled` lock kept it on Start for the lock's two seconds only, and inside a toy the
    Lab's focus rescue took an `aria-disabled` Start as gone and moved the focus to Move….
  - **A stopped round's sentence is its own line**, and a lost round's only until the link is
    back: in the link's place it hid the link's own line and Try again, and LOST_ROUND stayed 61 s
    after the server was back.
  - **Tests the plan named and the build did not reach:** a referee's claim landing before the
    round's start (`partyCall.hold`), believeGame's held-round rule, the census's reach over `.ts`
    and over src/gpu files that are not registered demos (plan §3.8 set src/gpu aside; a toy's call
    in a helper hid from both readings), the region's waking and off-call sentences, and a link
    sweep whose round endings could never land where they do anything.
  - **Found and left:** a tab whose start lands after the referee's `go` shows no countdown (the
    `go` came before the round, measured: Dee's `starting` null while Cy's read 3 s); and a
    forged pre-start claim by a watcher at a higher epoch makes a tab start from UNCLAIMED and
    wait for the next re-tell. No tab claims a round it is not a starter of.
- **From the review's second round (fixer round 2), each with a test red first:**
  - **The back wait's timer ends the wait itself.** Its settle re-measured the second with
    `performance.now()`, and a timer can fire early by that clock (the review: setTimeout(1000)
    read 999.90 ms in Chromium, 999.22 ms in Node, 133 of 400 under); refused by its own gate,
    the handover then waited for whatever came next, up to the 10 s beat.
  - **A round lost while the tab's own link is in keeps its line.** Fixer round 1 hid
    `LOST_ROUND` whenever the link read 'in', taking a loss to mean the link was out; but the hook
    reports one with the link in (the starter who presses Try again and claims with no snapshot,
    the game moving to a tab that has heard none), and that tab's screen then said nothing about
    the round stopping. The line now goes only once the link has come back since the loss (For
    Evan 31).
- **From the review's third round (fixer round 3), with a test red first:**
  - **A round lost with the tab's own link in no longer blames the game server.** Round 2 kept
    that round's line in `LOST_ROUND`'s words, "The game server didn't come back", and the hook
    reports exactly that loss when the server did nothing: the review's hook probe hid the tab
    running the game before its first snapshot with the relay up, and every tab, every link in,
    said the game server had not come back. The words are now chosen when the loss lands and kept
    with the round: `LOST_ROUND` while the link is out, `ROUND_LOST_HERE` while it is in, the
    line and the region alike (For Evan 32). One consequence, measured: the starter who presses
    Try again after an outage and claims with no snapshot now reads `ROUND_LOST_HERE`, after her
    link's own line had already said `LOST_ROUND` while the round was on.
- **From the review's fourth round (fixer round 4), with a test red first:**
  - **A round lost before this tab saw it played no longer blames the game server.** Round 3
    read the cause off this tab's link the first time LiveTable saw the round lost, which means
    "when the loss landed" only for a tab that watched the round. A tab that opens the toy, or
    reloads, after a round was lost with every link in first sees it with its link `off`, then
    `opening` and `door` (the review's hook probe on 9fcd64ff), so it showed `LOST_ROUND` for as
    long as its connect took and said it once. The table now keeps the number of the round it last
    saw `on`, and a loss is the game server's only when it is that round and the link is out as it
    arrives; anything else takes `ROUND_LOST_HERE` (For Evan 32). Not new in round 3 (round 2 said
    `LOST_ROUND` for every lost round), but `LiveTable` is new on this branch.
- **From the review's fifth round (fixer round 5), with a test red first:**
  - **"Saw the round played" means with this tab's own link in.** Round 4 recorded the round on
    `on` alone, but the table arrives over the call and the link waits 1.5 s, then connects, then
    the door asks. A tab that opened the toy or reloaded mid-round saw the round `on` with its
    link never in, and a loss landing in that window (every other link in) blamed the game server
    on that tab only (the review's hook probe on e6341cae: `1:on/off`, then `over/lost` through
    `off`, `opening`, `door`, `in`). The round is now recorded only while the link is in, or
    while the tab's own line says `LOST_ROUND`. The second half is not in the review's suggested
    fix: without it, a captain whose round landed under a link already dropping, which then gave
    up, showed her own `LOST_ROUND` line with End round, and on pressing it the round's words
    turned to `ROUND_LOST_HERE`, the region saying both. Rather than a fifth single-path patch,
    the table above has every row, each with a test.

### Measured, 16 Dec 2026

All on 16 Dec 2026, times EST. The end-to-end checks ran on the dev call: Playwright tabs at
`#dev-call?…&live=1` on Fireworks, a Vite dev server on this branch with `VITE_WS_URL` pointing
at `scripts/park-stub-relay.mjs` (`STUB_LAG=60`, `STUB_ASK=200`), and every request leaving the
machine aborted. Readings come from the DOM and from each page's own WebSocket and
BroadcastChannel, wrapped before load.

**Tests.** The table's own files: `wire.test.ts` 44, `link.test.ts` 24,
`useRelayLink.hook.test.ts` 16, `labRelay.test.ts` 5, `useLiveTable.hook.test.ts` 44,
`LiveTable.render.test.tsx` 39, `liveWords.test.ts` 30, `cursorPlace.test.ts` 19 (a 2,016-case
sweep against a frozen copy of the old function), `tour.test.ts` 82 and `ways.test.ts` 10. With
`chairs.test.ts` (198), `referee.test.ts` (43), `backoff.test.ts` (11) and `livePlay.test.ts` (6),
that is 571 passed in 14 files (551 before the review round's 11 hook and 7 render tests, and 569
before the second round's one of each). The full suite's count and times are in PR #552.

**Mutations, each made once and put back with the file's md5 checked.** Commits 1 to 3: 51 named
mutations, each 1 to 11 red, plus each of `readBody`'s 25 checks deleted in turn, each red. One
stayed green: a second cap check at a retry's time, which was dead and is gone. Commit 4: 46
named mutations, each 1 to 25 red. From commit 5 on:

| Mutation                                                   | Red            |
| ---------------------------------------------------------- | -------------- |
| the countdown's digits not hidden                          | 1              |
| a second region                                            | 1              |
| End this round for everyone offered to everyone            | 1              |
| LOST left out of the said failures                         | 1              |
| a failure said on every render                             | never finishes |
| the region not first                                       | 1              |
| the locked Start's click not ignored                       | 1              |
| the locked Start as `disabled`                             | 1              |
| the 44 px in a width-only block (commit 5's CSS test)      | 1              |
| the chair name's floor at 0                                | 1              |
| the referee not waiting for `told`                         | 1              |
| no off-call grace                                          | 2              |
| a grace that never ends                                    | 1              |
| no re-render at the grace's end                            | 1              |
| `LIVE_TOYS = ['spades']`                                   | 2              |
| the census's glob narrowed to `src/gpu`                    | 1              |
| the probe calling another hook                             | 1              |
| a round's end under a lost link not excepted               | 1              |
| excepted whether or not a round just ended                 | 1              |
| gateShut from the cleanup alone                            | 1              |
| gateShut whenever not live                                 | 1              |
| the 44 px back in the touch block at the top of lab.css    | 1              |
| the touch block's 44 px before the 36 px                   | 1              |
| the 44 px under a width query alone                        | 1              |
| without `overflow-wrap: anywhere` / without `min-width: 0` | 1 each         |

The review round (16 Dec, 17:04 to 17:40 EST), each mutation's log under its fix's commit:

| Mutation                                                                             | Red      |
| ------------------------------------------------------------------------------------ | -------- |
| no back wait / the wait from UNCLAIMED only                                          | 5 / 1    |
| the wait's own settle removed / labin not stamping the time                          | 1 / 5    |
| a second tab's move to its own account / every move to room                          | 1 / 1    |
| the captain rule two ways; seated said as stood; gone unsaid                         | 1 each   |
| lost line kept once back; broke line going; in the link's place; its buttons dropped | 1 each   |
| no hand-over of the focus / Start naming no place                                    | 2 / 1    |
| a focus moved out, or dropped, not forgotten / no tabIndex                           | 1 each   |
| the start ignoring a heard claim                                                     | 2        |
| a heard claim without the starters check                                             | 1        |
| the epoch/'' line, the round window, the claim's uid line                            | 1 each   |
| the call double's hold doing nothing                                                 | 3        |
| believeGame's held-round rule deleted / every held refused                           | 1 / 20   |
| the census's set-aside emptied (and three planted helpers)                           | 1 (each) |
| WAKING_SAID never said / said every render                                           | 1 / 1    |
| the off-call name never said / said every render                                     | 1 / 1    |
| roundOver opening without the minute's six                                           | 2        |
| the sweep's round ends and server outages taken out, each                            | 1        |

The review's second round (16 Dec, 18:09 to 18:21 EST), logs under live6-notes/r2:

| Mutation                                                                    | Red    |
| --------------------------------------------------------------------------- | ------ |
| the back wait's timer not ending the wait (the old code), every timer early | 1      |
| the timer moving the wait's start instead / ending it but settling nothing  | 2 / 2  |
| the lost line hidden whenever the link is in (round 1's rule)               | 1      |
| never hidden / 'out' not remembered / the first render's link not counted   | 2 each |
| an earlier round's 'out' carried into the next                              | 1      |

The review's third round (16 Dec, 18:45 to 18:49 EST), logs under live6-notes (`r3-*`):

| Mutation                                                                      | Red |
| ----------------------------------------------------------------------------- | --- |
| a lost round always `LOST_ROUND` (round 2's words)                            | 1   |
| the cause following the link after the loss / re-read from it on every render | 1   |
| the cause never the server's / inverted when the loss lands                   | 2   |
| the region saying `LOST_ROUND` for any lost round                             | 1   |
| the last round's record carried into this one                                 | 1   |

The review's fourth round (16 Dec, 19:23 to 19:30 EST), logs under live6-notes/r4:

| Mutation                                                                  | Red |
| ------------------------------------------------------------------------- | --- |
| the cause read off the link alone, the round seen played or not (round 3) | 1   |
| the round seen played never recorded                                      | 2   |
| any round seen played, rather than this one                               | 1   |
| only the first round seen played recorded                                 | 1   |

The review's fifth round (16 Dec, 19:52 to 20:00 EST), logs under live6-notes/r5. Red first on
e6341cae: 3 of the 6 new rows (`d1-red.log`); with the review's one condition alone, 1, the
captain's row (`d1-onecond.log`). A seventh row, in at the loss after getting in mid-round, went
in afterwards; it is the first row's path, and turns red when the link at the loss is ignored
(`mut-d1c.log`, 2 red). The counts below are with all seven (`mut-d1b.log`):

| Mutation                                                     | Red |
| ------------------------------------------------------------ | --- |
| the round recorded on `on` alone (round 4)                   | 3   |
| recorded only while the link is in (the review's suggestion) | 1   |
| recorded only while the tab's own line says `LOST_ROUND`     | 4   |
| any link not `off` counted as in                             | 2   |
| any line counted as the tab's own `LOST_ROUND`               | 2   |

"A failure said on every render" loops for ever, so vitest never ends; it was killed at about
70 s.

**The production bundle, and its control.** On the final tree, over all 75
`dist/assets/*.js`: `labin`, `stub-who`, `Waking the game server`, `is running the game now`,
`Take a chair to play`, `Probe table (dev only)`, `"live-table` and `End this round for everyone`
each count 0, and the control `a toy that isn't in your Lab` counts 3. The control build put
`import { LiveTable } from './lab/live/LiveTable'` and a `window` assignment into `main.tsx`
(15:49:40 to 15:50:55): `"live-table` counted 2, `Take a chair to play` 1, `Waking the game
server` 2, `is running the game now` 1 and `End this round for everyone` 1. `labin` stayed 0,
because the table does not import the hook that reads it; the first builder's control, a
`useRelayLink` import, found it 3 times. `stub-who` stayed 0 (its DEV-only branch folds) and
`Probe table` 0 (the probe is imported only behind `import.meta.env.DEV`). `main.tsx` was put back
(md5 `dff3b944…`) and rebuilt (15:51:02 to 15:52:19): every string 0, the control 3, `git status`
clean. The `.live-*` rules do ship, in the CSS bundle, as every rule in lab.css does.

**The stub checks, the plan's twelve.**

1. **Two tabs** (15:02): Ann sat first and was captain; Bo's line read "Ann set this table.".
   Before a second chair, Ann had no ▶ Start. It was offered 24 ms after Bo sat, with both marks ●.
   "Starting in 3…" showed on both, with the digits `aria-hidden`; on Ann's tab it came 1,077 ms
   after the press, the host's pace. Tap showed on both 1,382 ms after Start. The footer read
   "Bo's browser runs this game." on Ann's tab and "Your browser…" on Bo's. The score mid-round was
   12 to 20, and "Round 1: chair 3 won." showed on both at 5.8 s. "Starting in 3 seconds." was said
   once on each. That run found my own chair reading "A friend" and Ann's tab showing no countdown
   (both fixed, above).
2. **A watcher with the lowest id** (15:05): Al's footer named Bo, and Al's tab held neither
   heldSeat nor livePlay. A watcher, Cy, held neither. Bo and Ann each held both as `fireworks`.
3. **Follow is offered, not taken** (15:05): Ann pressed Follow Cy, and Cy moved to Go mid-round.
   Ann stayed: "Cy is moving. You're in a game here, so you'll stay." After the round she read "Cy
   went to Go 9×9. You're in a game here, so you stayed.", with Go, and was not moved within 20 s.
4. **Handover** (15:06): Bo's tab, the runner's, was closed mid-round. "You're running the game
   now." came on Ann's tab 350 ms later, and "Ann is running the game now." on Cy's 294 ms later.
   The score carried on: 8, 8 and 8 before; Cy went from 8 to 13 after five taps. That run found
   the off-call sentence on every close (fixed, above).
5. **Away** (15:10 and 15:11): with Bo's tab hidden (`visibilityState` read back `hidden`), Ann's
   footer became "Your browser runs this game." 94 ms later. Bo shown again took nothing back in
   3 s. Then Ann was hidden and Cy reloaded: Cy was back at "Bo's browser…" 4.9 s after its page
   loaded, after sharing again, since the dev call unshares on a reload. Bo closed, and Cy's
   footer read "Your browser runs this game." 415 ms later. Ann, shown again, named Cy 29 ms
   later.
6. **The relay goes.**
   - **A restart inside the minute** (15:14): the stub exited at 25 s. `LOST` showed on Ann's, Bo's
     and Cy's tabs 43, 207 and 273 ms later. Restarted after 3 s, "Back on the game server." was
     said on all three at about 4.0 s. The round went on: Cy's five taps counted, and the result was
     chair 3.
   - **No restart** (15:38, after the fixes): `LOST` showed within 83 ms, and `LOST_ROUND` 45.3,
     45.3 and 46.5 s after the kill. Try again was on every tab, and End this round for everyone on
     the captain's alone. The table stayed. The sockets after the kill were 7 a tab, never more
     than six in a minute: Ann's were at 22.9, 24.9, 28.9, 36.9, 52.0 and 67.1 s, and the next at
     82.9 s, 60.0 s after the first. With the stub restarted, Ann pressed End this round for
     everyone. Every tab read the round as over within 46 ms. Bo's and Cy's links waited their turn
     ("Too many connections from here. Waiting a minute before trying again.") and came back by
     themselves. ▶ Start was offered 13.1 s after the press with all three marks ●, and a new round
     started. The stub logged 6 sockets.
   - **Try again on one starter** (15:24): `LOST_ROUND` came 45.2 to 45.9 s after the kill. Cy
     pressed Try again, waited 13.5 s for the minute's six, claimed ("You're running the game
     now."), and resumed from the snapshot the probe keeps. "Round 1: chair 1 won." showed on all
     three tabs 26.0 s after the press. This run found "Couldn't reach the game server." said for
     one render at the round's end (fixed, above). The same check after the fix said it on no tab.
7. **Cold start.**
   - **With `STUB_WAKE=40000`** (15:40, the stub started 5.2 s before the tabs): "Connecting to
     the game server…" for 3,000 and 3,103 ms, then the count from 0:03 to 0:34 and 0:33. That is
     the stub's 40 s less the 5 s it was up before the tabs. "Waking the game server. This can take
     up to a minute." and "Connected to the game server." were each said once. Each tab used one
     socket. Ann sat while the line counted, and the sit landed (her chair showed ◌ with Stand up).
   - **With no stub at all** (15:29): the count ran to 0:59. "Couldn't reach the game server."
     came 60.1 s after the first socket, when no further try could land before 70 s. "Lost the game
     server" never showed. Each tab opened 7 sockets, at most 6 in any 60 s, and both had Try again
     and Play on your own.
   - **Try again with nothing to resume from** (18:17 to 18:20, the second review round): the
     relay killed inside the countdown and kept down until Ann's and Bo's links gave up (55 s),
     then restarted. Ann, who did not run the game, pressed Try again, claimed with no snapshot,
     and the round was lost with her own link in. 12 s later, her chair ● and ▶ Start offered, her
     table showed `LOST_ROUND`; with fixer round 1's `LiveTable.tsx` swapped in it showed only
     "You set this table…", the region having said it once. Bo and Al, whose links came back after
     the loss, showed it in neither run. Run again on the third round's fix (18:54 to 18:55): Al
     and Bo said `LOST_ROUND` while their links were out and hid it once back, and Ann, whose own
     claim lost the round with her link in, showed and said `ROUND_LOST_HERE`.
   - **The game lost with every link in** (18:52 to 18:54, the third review round): the relay
     up throughout, the tab running the game hidden the moment its own footer said so, inside the
     countdown. Three runs on the second round's `LiveTable.tsx`: all three tabs, each time,
     showed and said `LOST_ROUND`. Three runs on the fix: all three tabs showed and said
     `ROUND_LOST_HERE`, and never `LOST_ROUND`.
   - **A tab that was not there** (19:26 to 19:28, the fourth review round): the same loss, then
     Cy opening the toy and Al's tab reopened, every line and region sentence recorded from the
     first paint. On the third round's `LiveTable.tsx` both showed `LOST_ROUND` for about 1.2 s
     beside "Connecting to the game server…" and said it once; on the fix both showed and said
     `ROUND_LOST_HERE` once and `LOST_ROUND` never. The reopened Al was refused at the stub's
     friends door (its friend list is sent once, at its socket's open), the stub's and not the
     table's; its line still named no cause. The outage run above, again on the fix (19:28 to
     19:30): `LOST_ROUND` said on all three tabs while out, `ROUND_LOST_HERE` on Ann after Try
     again.
   - **A tab that saw the round before its link was in** (19:57 to 19:59, the fifth review
     round): Ann and Bo seated, Cy watching with its socket held 30 s by Playwright's
     `routeWebSocket`, so its table showed the round `on` (its Sit buttons went) while its line
     still said "Connecting…"; the tab running the game hidden before its first snapshot. On the
     fourth round's `LiveTable.tsx` Cy showed and said `LOST_ROUND` once while Ann and Bo showed
     `ROUND_LOST_HERE`. On the fix, three runs: Cy showed and said `ROUND_LOST_HERE` once and
     `LOST_ROUND` never.
8. **Break** (15:31, sampled again at 15:38): `ROUND_BROKE` was said once on each tab, and the
   next round was played to a result. Sampled every 50 ms, the runner's tab showed it 122 to
   141 ms after the press and Ann's 843 to 929 ms after, the host's pace. In the first run, polled
   from outside the page, both read about 5 s; the sampled readings are the ones kept.
9. **What a move costs on the call** (15:32): Ann went to Nonogram and back while Bo hosted. In the
   5 s after she came back, her sends were one `where` at 4 ms and two `live` hellos at 71 and
   76 ms. Bo sent three `live` states: one on her arrival and one for each hello. A heartbeat
   `where` at 2.5 s is not the move's. The dev build's StrictMode doubles the hello, so in
   production this is one `where`, one hello and two states: 4, under `LIVE_SENDS` (6).
10. **Pointers and cursors** (15:32): before the round, Bo's mouse over the stage sent 3 `ptr`
    with `sub: 'fireworks'`. During his round it sent 0, with or without a `sub`. After the round
    it sent 3. On Ann's screen, Bo's `.party-cursor` went from visible to hidden 93 ms before her
    Tap appeared, at the round's start.
11. **The gate** (15:32, again at 15:36 after the fix): a `stranger=1` tab joined. On Ann's and
    Bo's tabs the table read "Toys are private in this call now, so the table has closed." with
    Play on your own, 4.5 and 5.3 s after the stranger's tab began loading. Each link closed its
    socket, and heldSeat, livePlay and liveSeats all read null. The first run found the region
    replaced, so the sentence was never announced (fixed, above). After the fix, the region node
    watched from before was the same one, and it said the sentence on both tabs.
12. **A refusal on the wire** (15:32): a node WebSocket sent `hello` with the room from Ann's own
    hello and `stub-who {uid: 'eve', friends: []}`. It heard `welcome`, then
    `{"type":"error","code":"not-friends",…}`, and was closed with 1008; the stub logged "at the
    lab door: not-friends". Ann's and Bo's table was unchanged. The stub cannot reach
    `rate-limited` or `door-unavailable`.

**Viewports.** Five tabs: a captain named with 41 characters ("Alexandrina Wilhelmina
Featherstonehaughs", which every other tab showed cut to its first 40), three named with exactly
40, and a watcher. Each was read with the table open, with the Move… chooser, in the countdown,
mid-round and in `LOST_ROUND`. The widths were 320, 375 (touch emulated: `(pointer: coarse)`
true, `maxTouchPoints` 1), 820 (the coarse rules injected by CLAUDE.md §6's snippet, 5,532
characters) and 1440. Before each reading, `scripts/mobile-audit.js`'s `mobileAudit()` was made to speak: a
planted 16×16 button was named in `tooSmall`, and a 600 px child in a 120 px box in `spills`, at
every width.

The first sweep (15:42) found two faults, both fixed in 0559f501:

- every control was 36 px at 320 and at 375 with touch;
- the chooser's "Move Bartholomew Annalise Featherstonehaugh-W here" ran 16 to 17 px past a
  145 px chair at 375.

The second sweep (15:46 to 15:47) read:

- every control 44 px at 320, 375 and 820-coarse, and 36 px at 1440;
- `sideways`, `offEdge`, `clipped`, `tooSmall`, `spills` and `wordless` all 0 in every phase;
- chairs a row: 1 at 320, 2 at 375, 4 at 820 and 4 at 1440;
- every other name ellipsed, at 110 px (375) to 279 px (1440), and my own "You" at its 64 px
  floor.

A screenshot of the table was taken in every phase at every width, before and after the fix, and
looked at before the numbers were believed (kept with the run, not in the repository).

The third review round's sentence was read the same way (18:58 to 18:59): the captain (41
characters) and a watcher, in `ROUND_LOST_HERE` at 1440, 820 with the coarse rules (5,532
characters), 320 and 375 with touch. The planted faults were named at every width; every real
figure was 0; buttons were 44 px, 36 px at 1440; and the 320 screenshot showed the sentence on
two lines inside the table.

### Two catches from Evan's audit, for the step that turns live tables on (18 Dec 2026)

Evan's audit of the merged step 6 named two. Each was checked against 32aea868, the head #552
merged, in the hook test's own harness: the real `labDoor` functions behind the relay double. One
analyst checked each catch, then an adversarial verifier tried to disprove the analyst.

**Both are real.**

- Catch 1 needs a different gate from the audit's wording.
- Catch 2's wording states a goal. Meeting it takes two rules, and the fix covers one tab as well as
  two.

Neither can be reached today: `LIVE_TOYS` is empty, and only the DEV probe mounts the hook. Nothing
was changed. The step that puts the first toy on `LIVE_TOYS` fixes both first, each with its test
red first.

`src/lab/live` is unchanged on main since that head, so the line numbers below hold at 4e674b00.

In the scenarios, Bo (…0001) hosts and watches, Ann (…0002) referees, and Cy and Dee are seated.
There are two exceptions:

- In the pace-window case, Bo hosts and sits at a table of Bo, Ann and a computer, so he is the
  first referee.
- In the case where the relay drops a handover claim, Eve is a watcher who arrives while Cy's start
  is held.

#### 1. A frame about a round not yet started is kept, whoever sent it (`useLiveTable.ts` 702–708)

The audit's wording: tighten the pre-round gate (`b.r === round.n + 1`) to require
`b.said === 'claim' && uid === b.by && b.e === 1`, so that a frame which is not a claim cannot
poison `r.heard` with a high epoch.

- **What the code does.** Before a tab has started a round, it keeps any `ref` body for that round
  that has `e >= 1` and a `by`. It does the same while its own start is held for the pace, through
  line 703's other arm, `on && b.r === round.n`.
  - Only a `claim` is checked against the relay's stamp (line 705). A `tell` or `back` from any
    account let in may name anybody at any epoch, and `takes` ranks it ahead of the real claim.
  - When the round starts (line 551), the tab holds it whenever its `by` is a starter.
  - So two sentences in step 5's Left above describe the intent, not lines 703–707: "keeping only
    a claim to that next round heard before its start", and "believe a `claim` only from a
    relay-stamped `uid` equal to its `by` and among the starters". Before the start, neither the
    starters nor the sender of a tell or back is checked until `takes` has chosen.
- **Measured at 32aea868.** Each case failed in the hook harness.
  - **A forged `tell` or `back` {e: 5, by: Ann} reaches Dee before her start.** Dee holds
    {5, Ann}, and `believeGame` refuses every frame of Ann's. Dee first believes a snapshot about
    10 s later, at Ann's beat, and by then the whole room is on e=5.
  - **A forged `tell` {e: 2, by: Ann} reaches Ann herself before her start.** She holds a claim
    she never made and sends no claim and no `go`. With e ≠ 1 and no snapshot, every tab reads
    round 1 lost.
  - **The same through the pace-window arm.** At the table of Bo, Ann and a computer, a `tell`
    {e: 2, by: Bo} reaches Bo while his own start is held, and both tabs read lost.
  - **At e=1 too.** A `tell` {e: 1, by: Dee} naming a starter who is away makes the first referee
    hand over at e+1 with no snapshot, and the round is lost. What matters is who sent the frame,
    not its epoch.
- **Not `b.e === 1`.** That clause drops a legitimate handover claim.
  - The case: Cy's call is slow. Cy hides and then Ann hides, so Dee, the one starter shown, hands
    over at e=2 from Ann's snapshot. Cy is shown again, and that claim has reached her before her
    own start lands. Today Cy keeps it and follows Dee.
  - Under the worded gate, Cy starts from {1, Ann} and finds Ann away. She claims {2, Cy}, wins
    the tie on her lower id, has no snapshot, and every tab reads lost.
  - It passes today, fails with the worded gate, and passes again with only `e === 1` removed.
- **The gate to build.** After line 703, so that it covers both arms, keep a pre-start ref frame
  only when the relay's `uid` is its `by`. That applies to any `said`, with no epoch test.
  - Emulated on every tab, it closed every forged tell and back above: to Dee, to the first
    referee, through the pace window, and naming a starter who is away. All 44 hook tests stayed
    green, and across the whole suite it refused nothing.
  - **It has a cost, measured.** It also refuses honest relays by third parties, such as an
    arrival's tell after its backs or a tell after a back. In one case the relay had already
    dropped Dee's handover claim to Cy, and an honest tell from Eve was the only thing that
    carried {2, Dee} to her. That round plays on today and was lost under the gate.
  - **An untested refinement might keep that case.** A third party's relay may decide whom this tab
    follows, but never becomes what it holds as its own claim (`by` is me), nor the base it claims
    from at its start.
    - It would still close the cases that end the round: the forged tell to the first referee, the
      pace window, and the starter who is away.
    - It would not close the forged tell or back to Dee, which would still choose whom she follows
      and blind her until the beat, as after the start.
    - And `r.heard` would no longer be bounded by the uid rule.
- **A second hole the wording misses.** `takes` chooses between claims before the tab knows the
  starters, because the starters check comes at line 552.
  - So a watcher's own claim at e=1 with a lower id (Bo below Ann) displaces Ann's, and the start
    falls back to UNCLAIMED: Dee followed nobody for 9.9 s. It passes every form of the gate.
  - The fix: keep `r.heard` per claimant (round → `by` → highest e), and choose among the starters
    with `takes` only at the start. That stays bounded at eight sockets only because the uid rule
    makes `by` a sender in the room. This fix is reasoning only, untested.
  - This widens one Found and left item in the fixer-round-1 notes above, "a forged pre-start claim
    by a watcher at a higher epoch": e=1 is enough.
  - The test "before the start, a claim by somebody the round does not seat is never taken" stays
    green through it, because it asserts only `by !== BO`. Tighten it to expect
    `{e: 1, by: ANN}`.
- **Tests, red first:** the forged tell and back to Dee, the forged tell to the first referee, the
  one through the pace window, the one naming a starter who is away, and the watcher's e=1 claim.
  - The e=2 handover reaching a slow tab before its start passes today and must keep passing.
  - The same handover, with its claim dropped and carried by Eve's tell, passes today and fails
    under the plain uid rule. The refinement is meant to keep it (untested), and if it does, the
    forged tell and back to Dee stay red.
  - Today's suite sends no pre-start tell or back that lines 703–707 would keep, and no starter's
    e≥2 claim. Its only pre-start frames are a claim for Cy and a tell naming nobody, both
    refused (hook test 1344–1345), and the watcher's own {2, Bo} claim (1357).
- **What no pre-start gate closes.** After the start, `believeRef` has to accept a third party's
  tell. So the same forged tell a moment later blinds a tab until the beat, and one naming the
  receiver before the first snapshot ends the round as lost (measured). Closing that takes claims
  that can be checked, which is a design change. Honest clients send none of these frames.

#### 2. A second tab of the same account restarts the game (`useLiveTable.ts` 622)

The audit's wording: handle a local handover between one account's two tabs, after `go` has
elapsed and before the first snapshot, without silently resetting the round's state.

- **What the code does.** A tab that becomes the runner calls the game's first run when
  `fresh = held.ep.e === 1 && r.snap === null`.
  - Another account taking over always claims e+1 (`handover`, `referee.ts` 157). It is never
    `fresh`, so with no snapshot it reports the round lost (line 634, "THE GAME MOVED HERE").
  - A takeover inside one account claims nothing, so the epoch stays at 1. `handover()` returns
    null while the account is linked and, as the sibling sees it, shown.
  - Three sentences say such a handover resumes, and each holds only once a snapshot has been
    heard:
    - the comment at lines 84–89 ("resumes from the snapshots it has been hearing");
    - the `LiveGame.onClaim` contract at lines 163–166 ("from a sibling tab of my account — with
      the latest snapshot heard");
    - and "The rules" above ("A hidden runner hands it to the other, which carries on from the last
      snapshot").
- **Measured at 32aea868.**
  - The setup: Ann's tab A runs the round, with her tab B beside it. The countdown is over, Cy's
    move reaches A, and A's game has said `out {score: 5}`, but there is no snapshot yet.
  - Ann hides A. B takes over under {1, Ann}, which is `fresh`, so it calls `onClaim(1, null)` and
    the toy starts again from its initial state.
  - There is no countdown (B kept the old `go`, which is over), no line and nothing said, no
    `over`, and `stopped` is null on every tab. The next snapshot friends hear says
    `{score: 1}`. Closing A instead of hiding it does the same.
  - `expect(ann2.g.claims).not.toContainEqual({ n: 1, snap: null })` fails with
    `expected [ { n: 1, snap: null } ] to not deep equally contain { n: 1, snap: null }`.
- **A sibling that never believed the `go` is worse.** It sends a second `go`, and every tab counts
  down again into the reset.
  - That happens when the sibling opened after the `go`, or when its call delivered the round's
    start after the relay delivered the `go`.
  - `believeGame` refuses a `go` for a round that is not yet on, and an early `go` is not kept the
    way `r.heard` keeps an early claim.
- **The fix is two rules.**
  - (a) Count an elapsed `go` as begun:
    `fresh = held.ep.e === 1 && r.snap === null && !(r.go?.n === n && performance.now() >= r.go.at + r.go.ms)`.
    The existing branch then reports the round lost, as it does for another account.
  - (b) For a tab that never believed the `go`, count the game as begun when the runner before it
    was another of my sockets.
  - (a) alone, measured: the sibling that missed the `go` still restarts the toy, sends a second
    `go` and restarts Dee's countdown, with nothing stopped. (a) and (b) together, emulated,
    kept all 44 hook tests green.
- **The cost.** A sibling that missed the `go` and takes over during the countdown reports the
  round lost, where today it counts down again.
  - Keeping an early `go`, the way `r.heard` keeps an early claim, narrows that. It also gives a
    friend whose call lags the relay the countdown that Found and left says they miss today.
  - Carrying the `go`'s remaining time in `tell` and `back` closes every path where a `go` is
    missed, at the price of a wire change.
- **One tab.** A tab that hides and comes back, with nobody able to take over, hits the same line
  today: it claims twice and its score goes back to 0.
  - Rule (a) reports that round lost while its game is still in memory. Resume it in place
    instead, as the `paused` path does after a link blip.
  - Lines 591–592 clear `paused` on hide. So this means setting it when a running tab hides, and
    clearing it when another snapshot is heard, the claim changes, or another of my sockets is
    seen running. This is reasoning only, untested.
- **The account's own claim before the start.** Reasoning only, untested: a slow second tab of the
  referee's account keeps that account's own e≥2 claim before its start. That is line 705 today,
  and the uid rule in catch 1 keeps it too. So the tab starts holding a claim it never made, and
  whether it then reports the round lost depends on which of the account's sockets is older.
- **Tests with the fix:** the failing case above; the missed-go case; the one-tab case; and a
  sibling taking over during the countdown.
  - The countdown case must stay a fresh start with no second `go`. It passes today and must keep
    passing.
  - It is the only test that catches an over-broad rule: a rule counting any believed `go` as
    begun passes all 44 hook tests and fails only this one.
- **The words.** When the round is reported lost, LiveTable's rule picks the sentence per tab.
  `LOST_ROUND` goes to a tab whose link was out when the loss landed and which had seen that round
  with its link in. `ROUND_LOST_HERE` goes to every other tab.
- **Toys.** The hook never sends a snapshot itself, so a toy should snapshot from its first step
  and regularly after that. That narrows the window to one snapshot interval.
  - LiveProbe already does this, 100 ms after its claim. So, by reading the code (not measured),
    the probe reaches the window only if those snapshots are lost: a relay drop past a rate window,
    or the sibling's link out while they are sent.
  - The hook could also ask the toy for a last snapshot when a running tab stops because it hid.
    That covers switching tabs, though not a close or a crash.

#### The scratch tests

These ran at 32aea868 and were then deleted. They use only the harness in
`useLiveTable.hook.test.ts`, and they drop in after `startLands`. Not all of them belong in the
suite as they stand:

- **Pass today and fail after a fix:** in catch 1, the tests named "measured" or "mechanism", and
  the post-start one; in catch 2, the "today it sends a SECOND go" test. Each asserts the behaviour
  as it is now. Invert them, or keep them out of the suite.
- **Demonstrations of the rejected gate:** catch 1's two Q2 tests that emulate the worded gate
  (one fails, one passes, and both for good). Keep them out of the suite.
- **Written to the fix, so it fails today:** catch 2's one-tab test. It was rewritten after the
  run, which pinned today's two claims.

<details><summary>Catch 1</summary>

```ts
/*
 * Catch 1 scratch tests (run at 32aea868, then deleted). They drop into
 * src/lab/live/useLiveTable.hook.test.ts after `startLands` (line 1314) and use only that file's
 * harness: sat, tab, run, until, play, start, raw, ref, refsTo, heardFrom, runners, claimsFrom,
 * claimBeforeStart, startLands, and the constants and fixtures it imports. The scratch file was
 * that file's lines 1-321, 645-662, 865 and 1289-1314 copied verbatim, then what follows.
 * Tests named 'measured' or 'mechanism', and the on-round one, assert the behaviour AT THIS COMMIT
 * (green now, red after a fix). Keep them out of the suite, or invert them.
 */

/** the round a tab's table reads, and its referee, for a failure message */
const where = (t: Tab) => ({ round: t.v.table?.round, referee: t.v.referee })
const gosSent = () =>
  relay.delivered.filter((x) => x.f.type === 'lab' && (x.f.d as string).includes('"go"')).length

describe('catch 1, Q1: a tell or back about the next round poisons r.heard', () => {
  for (const said of ['tell', 'back'] as const)
    it(`Q1a: a ${said} naming the real referee at e=5, to Dee alone before her start: she should follow Ann at e=1 and hear her snapshots`, async () => {
      const { bo, dee, all } = await claimBeforeStart()
      raw(bo, ref(said, 5, ANN), DEE)
      await run(100)
      expect(refsTo(dee.sock(), said).some((b) => b.t === 'ref' && b.e === 5)).toBe(true)
      startLands()
      await run(50)
      await play(all, 3)
      expect(runners(all)).toEqual(['ann'])
      expect(where(dee)).toMatchObject({ referee: { e: 1, by: ANN } })
      expect(heardFrom(dee, ANN, 'snap').length).toBe(3)
    })

  it('Q1a, measured (green at this commit): how long the poisoned tab misses the referee, and where the room ends', async () => {
    const { bo, ann, dee, all } = await claimBeforeStart()
    raw(bo, ref('tell', 5, ANN), DEE)
    await run(100)
    startLands()
    await run(50)
    const t0 = performance.now()
    expect(dee.v.referee).toEqual({ e: 5, by: ANN })
    expect(dee.v.starting).toBe(null)
    let snapsAt = -1
    for (let i = 0; i < 130 && snapsAt < 0; i++) {
      await play(all, 1)
      if (heardFrom(dee, ANN, 'snap').length > 0) snapsAt = performance.now() - t0
    }
    console.info(`Q1a measured: Dee first believed a snapshot ${snapsAt} ms after her start`) // 10000
    expect(snapsAt).toBeGreaterThan(0)
    for (const t of all) expect(t.v.referee, t.owner).toEqual({ e: 5, by: ANN })
    expect(runners(all)).toEqual(['ann'])
    expect(ann.g.claims.length).toBe(1)
  })

  it('Q1b: a tell naming the round’s first referee at e=2, reaching HER before her own start: she should claim e=1 and play, not report the round lost', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    act(() => call.hold('ann', true))
    cy.do({ t: 'start', n: 1 })
    await until(() => [bo, cy, dee].every((t) => t.v.table?.round.phase === 'on'), 3000)
    await run(100)
    expect(ann.v.table?.round.n).toBe(0)
    /* nobody claims: Ann is the lowest starter linked and shown, and her round has not begun */
    for (const t of [bo, cy, dee]) expect(t.v.referee).toEqual({ e: 0, by: '' })
    raw(bo, ref('tell', 2, ANN), ANN)
    await run(100)
    relay.as('ann', () => act(() => call.hold('ann', false)))
    await run(2500)
    for (const t of all) expect(where(t), t.owner).toMatchObject({ round: { n: 1, phase: 'on' } })
    expect(ann.v.referee).toEqual({ e: 1, by: ANN })
    expect(ann.g.claims).toEqual([{ n: 1, snap: null }])
  })
})

describe('catch 1, Q3: the other arm, `on && b.r === round.n`, in the pace window', () => {
  it('Q3: a tell naming the host-referee at e=2, reaching it while its own start is held for the pace: it should claim e=1 and count down, not report the round lost', async () => {
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    await run(1200)
    ann.do({ t: 'sit', chair: 0 })
    await run(1200)
    bo.do({ t: 'sit', chair: 2 })
    await run(LINK_AFTER_MS + 1500)
    ann.do({ t: 'cpu', chair: 1, level: 0 })
    await run(200)
    ann.do({ t: 'start', n: 1 })
    await until(() => bo.v.table?.round.phase === 'on', 500)
    /* Bo hosts: his own table reads round 1 on, not yet told (chairs.ts's told) */
    expect(bo.v.table!.told).toBe(0)
    raw(ann, ref('tell', 2, BO), BO)
    await run(60)
    expect(refsTo(bo.sock(), 'tell').some((b) => b.t === 'ref' && b.e === 2)).toBe(true)
    /* it landed inside the window, so through the other arm, not the n+1 one */
    expect(bo.v.table!.told).toBe(0)
    await run(2500)
    for (const t of [bo, ann])
      expect(where(t), t.owner).toMatchObject({
        round: { n: 1, phase: 'on' },
        referee: { e: 1, by: BO },
      })
  })
})

/**
 * Q2: what the fix AS WORDED (claim && uid === by && e === 1) drops. A pre-start ref frame does
 * nothing but write r.heard (useLiveTable.ts:702-708), so "the gate refuses it" is the same as "the
 * relay never delivers it to that tab while its round has not started". That is emulated with
 * relay.drop, decided at delivery by the receiving tab's own table, without touching a tracked file.
 */
const wordedFixRefuses = (f: { uid?: unknown; d?: unknown }) => {
  const b = JSON.parse(f.d as string) as Body
  return b.t === 'ref' && !(b.said === 'claim' && f.uid === b.by && b.e === 1)
}
async function handoverBeforeCysStart(emulateWordedFix: boolean) {
  const s = await sat()
  const { ann, cy, dee, all } = s
  act(() => call.hold('cy', true))
  if (emulateWordedFix)
    for (let i = 0; i < 50; i++)
      relay.drop(
        (to, f) =>
          to === cy.sock() &&
          f.type === 'lab' &&
          (cy.v.table?.round.n ?? 0) < 1 &&
          wordedFixRefuses(f),
      )
  cy.do({ t: 'start', n: 1 })
  await until(() => ann.v.runsHere && ann.v.referee?.e === 1, 3000)
  await run(100)
  expect(cy.v.table?.round.n).toBe(0)
  await play(all, 3)
  /* Cy's tab goes to the background, then Ann's: Dee, the one starter shown, takes the role at e=2
     from Ann's last snapshot. That is a legitimate handover claim, made while Cy's start is still
     on its way */
  cy.hide(true)
  await run(300)
  ann.hide(true)
  await run(300)
  expect(dee.v.referee).toEqual({ e: 2, by: DEE })
  expect(dee.g.claims).toEqual([{ n: 1, snap: { score: 3 } }])
  expect(runners(all)).toEqual(['dee'])
  expect(refsTo(cy.sock(), 'claim').map((b) => b.t === 'ref' && [b.e, b.by])).toEqual(
    emulateWordedFix
      ? [[1, ANN]]
      : [
          [1, ANN],
          [2, DEE],
        ],
  )
  /* Cy comes back to the screen, and her start lands */
  cy.hide(false)
  await run(300)
  relay.as('cy', () => act(() => call.hold('cy', false)))
  await run(100)
  await play(all, 3)
  await run(1500)
  return s
}

describe('catch 1, Q2: the fix as worded drops a legitimate handover claim', () => {
  for (const emulate of [false, true])
    it(`Q2 ${emulate ? '(the worded fix, emulated — red shows the regression)' : '(this commit — green)'}: a handover claim at e=2 reaching Cy before her start: she follows Dee, the round plays on`, async () => {
      const { cy, dee, all } = await handoverBeforeCysStart(emulate)
      for (const t of all) expect(where(t), t.owner).toMatchObject({ round: { n: 1, phase: 'on' } })
      expect(cy.v.referee).toEqual({ e: 2, by: DEE })
      expect(runners(all)).toEqual(['dee'])
      expect(heardFrom(cy, DEE, 'snap').length).toBeGreaterThan(0)
      void dee
    })
})

describe('catch 1, Q4: what the worded fix still lets in', () => {
  it('Q4: a watcher’s own claim at e=1 (passes claim && uid === by && e === 1), lower id than the referee: Dee should still follow Ann at her start', async () => {
    const { bo, dee, all } = await claimBeforeStart()
    raw(bo, ref('claim', 1, BO))
    await run(100)
    startLands()
    await run(50)
    await play(all, 3)
    expect(where(dee)).toMatchObject({ referee: { e: 1, by: ANN } })
    expect(heardFrom(dee, ANN, 'snap').length).toBe(3)
  })

  it('Q4, the existing test’s own fixture (`claim` e=2 by Bo): what Dee holds once it lands', async () => {
    const { bo, dee, all } = await claimBeforeStart()
    raw(bo, ref('claim', 2, BO))
    await run(100)
    startLands()
    await run(50)
    await play(all, 2)
    expect(dee.v.referee?.by).not.toBe(BO)
    expect(where(dee)).toMatchObject({ referee: { e: 1, by: ANN } })
  })
})

describe('catch 1: the mechanism behind each red, asserted as it is at this commit (green)', () => {
  it('Q1b mechanism: Ann starts holding {2, Ann} she never claimed, says no claim, calls no onClaim, and reports `lost`', async () => {
    const { bo, ann, cy, dee, all } = await sat()
    act(() => call.hold('ann', true))
    cy.do({ t: 'start', n: 1 })
    await until(() => [bo, cy, dee].every((t) => t.v.table?.round.phase === 'on'), 3000)
    await run(100)
    raw(bo, ref('tell', 2, ANN), ANN)
    await run(100)
    const before = claimsFrom(ann.sock())
    relay.as('ann', () => act(() => call.hold('ann', false)))
    await run(2500)
    expect(claimsFrom(ann.sock()) - before).toBe(0)
    expect(ann.g.claims).toEqual([])
    expect(gosSent()).toBe(0)
    for (const t of all)
      expect(t.v.table?.round, t.owner).toMatchObject({
        phase: 'over',
        result: { stopped: 'lost' },
      })
  })

  it('Q3 mechanism: Bo, host and first referee, starts holding {2, Bo} from the pace window and reports `lost`', async () => {
    const bo = tab('bo', BO)
    const ann = tab('ann', ANN)
    await run(1200)
    ann.do({ t: 'sit', chair: 0 })
    await run(1200)
    bo.do({ t: 'sit', chair: 2 })
    await run(LINK_AFTER_MS + 1500)
    ann.do({ t: 'cpu', chair: 1, level: 0 })
    await run(200)
    ann.do({ t: 'start', n: 1 })
    await until(() => bo.v.table?.round.phase === 'on', 500)
    raw(ann, ref('tell', 2, BO), BO)
    await run(2500)
    expect(claimsFrom(bo.sock())).toBe(0)
    expect(bo.g.claims).toEqual([])
    for (const t of [bo, ann])
      expect(t.v.table?.round, t.owner).toMatchObject({
        phase: 'over',
        result: { stopped: 'lost' },
      })
  })

  it('Q2 mechanism under the emulated worded fix: Cy starts from {1, Ann}, finds Ann away, claims {2, Cy}, wins the tie over Dee, has no snapshot, reports `lost`', async () => {
    const { cy, dee, all } = await handoverBeforeCysStart(true)
    const cyClaims = relay.delivered
      .filter(
        (x) =>
          x.f.type === 'lab' && x.f.from === cy.sock() && (x.f.d as string).includes('"claim"'),
      )
      .map((x) => JSON.parse(x.f.d as string) as Body)
    expect(cyClaims.map((b) => b.t === 'ref' && [b.r, b.e, b.by])).toContainEqual([1, 2, CY])
    expect(cy.g.claims).toEqual([])
    expect(dee.v.referee).toEqual({ e: 2, by: CY })
    for (const t of all)
      expect(t.v.table?.round, t.owner).toMatchObject({
        phase: 'over',
        result: { stopped: 'lost' },
      })
  })

  it('Q4 mechanism: Dee starts holding UNCLAIMED, claims nothing, and believes no snapshot until Ann’s beat', async () => {
    const { bo, dee, all } = await claimBeforeStart()
    raw(bo, ref('claim', 1, BO))
    await run(100)
    startLands()
    await run(50)
    expect(dee.v.referee).toEqual({ e: 0, by: '' })
    const t0 = performance.now()
    let at = -1
    for (let i = 0; i < 130 && at < 0; i++) {
      await play(all, 1)
      if (heardFrom(dee, ANN, 'snap').length > 0) at = performance.now() - t0
    }
    console.info(`Q4 measured: Dee first believed a snapshot ${at} ms after her start`) // 9900
    expect(at).toBeGreaterThan(0)
    expect(dee.v.referee).toEqual({ e: 1, by: ANN })
    expect(claimsFrom(dee.sock())).toBe(0)
  })
})

describe('catch 1: the on-round door, and the corrected gate emulated', () => {
  it('on-round (green at this commit): the same forged tell sent to Dee one moment AFTER her start does Q1a’s damage through believeRef + hear', async () => {
    const { bo, dee, all } = await sat()
    await start(all[2], 1)
    expect(dee.v.referee).toEqual({ e: 1, by: ANN })
    const snaps = heardFrom(dee, ANN, 'snap').length
    raw(bo, ref('tell', 5, ANN), DEE)
    await run(100)
    await play(all, 3)
    expect(dee.v.referee).toEqual({ e: 5, by: ANN })
    expect(heardFrom(dee, ANN, 'snap').length).toBe(snaps)
    expect(runners(all)).toEqual(['ann'])
  })

  it('Q2 under the CORRECTED gate emulated (drop pre-start ref frames whose relay uid is not their `by`, any `said`, any epoch): Cy follows Dee, the round plays on', async () => {
    const s = await sat()
    const { ann, cy, dee, all } = s
    act(() => call.hold('cy', true))
    let refused = 0
    for (let i = 0; i < 50; i++)
      relay.drop((to, f) => {
        if (to !== cy.sock() || f.type !== 'lab' || (cy.v.table?.round.n ?? 0) >= 1) return false
        const b = JSON.parse(f.d as string) as Body
        const no = b.t === 'ref' && f.uid !== b.by
        if (no) refused++
        return no
      })
    cy.do({ t: 'start', n: 1 })
    await until(() => ann.v.runsHere && ann.v.referee?.e === 1, 3000)
    await run(100)
    await play(all, 3)
    cy.hide(true)
    await run(300)
    ann.hide(true)
    await run(300)
    cy.hide(false)
    await run(300)
    relay.as('cy', () => act(() => call.hold('cy', false)))
    await run(100)
    await play(all, 3)
    await run(1500)
    console.info(`corrected-gate emulation refused ${refused} pre-start frames to Cy`) // 0
    for (const t of all) expect(t.v.table?.round, t.owner).toMatchObject({ n: 1, phase: 'on' })
    expect(cy.v.referee).toEqual({ e: 2, by: DEE })
    expect(runners(all)).toEqual(['dee'])
    void dee
  })
})
```

</details>

<details><summary>Catch 2</summary>

```ts
// Append to src/lab/live/useLiveTable.hook.test.ts. It reuses that file's sat, satTwice, start, run,
// until, tab, runners, nextBelow, gosDelivered, heardFrom, call and relay. Add GO_MS to the existing
// `import { … } from './useLiveTable'`.

const snapsDelivered = () =>
  relay.delivered.filter((x) => x.f.type === 'lab' && (x.f.d as string).includes('"snap"')).length
/** the running tab's game moves on without a snapshot: it takes a point and says so with `out` */
const moveOn = (t: Tab, score: number) =>
  relay.as(t.owner, () =>
    act(() =>
      t.v.runStep(() => {
        t.g.score = score
        t.v.send({ t: 'out', o: { score } })
      }),
    ),
  )

describe('a game moving inside one account after its countdown, before any snapshot', () => {
  // RED at 32aea868
  it('the sibling is never handed a first claim (snap null): like another account taking over, the round is reported lost', async () => {
    const { ann, ann2, cy, all } = await satTwice()
    await start(cy, 1)
    await run(GO_MS)
    cy.input({ tap: 1 })
    await run(100)
    moveOn(ann, 5)
    await run(300)
    expect(snapsDelivered()).toBe(0)
    ann.hide(true)
    await run(1500)
    /* fix-neutral: onClaim(n, null) is "your own first claim, start from nothing" */
    expect(ann2.g.claims).not.toContainEqual({ n: 1, snap: null })
    /* the 'lost' fix: parity with the cross-account case */
    for (const t of all) expect(t.v.stopped).toBe('lost')
  })

  // GREEN at 32aea868 and should stay green after the fix: the countdown case is not a reset
  it('during the countdown the sibling starts fresh under the same go, with no second countdown', async () => {
    const { ann, ann2, cy, dee, all } = await satTwice()
    await start(cy, 1)
    expect(ann2.v.starting!.at + ann2.v.starting!.ms - performance.now()).toBeGreaterThan(500)
    const gos = gosDelivered()
    const deeGo = dee.v.starting
    ann.hide(true)
    await run(300)
    expect(runners(all)).toEqual(['ann2'])
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    expect(gosDelivered()).toBe(gos)
    expect(dee.v.starting).toEqual(deeGo)
    for (const t of all) expect(t.v.stopped).toBe(null)
  })

  // RED at 32aea868 as written (the same defect, one tab): today it claims twice from nothing and
  // its score goes back to 0; the run that went green pinned exactly that. With the fix it must
  // claim once: resumed in place, as recommended, rather than reported lost
  it('one tab hidden and shown again after go, nobody able to take over, no snapshot: not restarted from nothing', async () => {
    const { ann, cy, dee, all } = await sat()
    await start(cy, 1)
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    cy.hide(true)
    dee.hide(true)
    await run(300)
    ann.hide(true)
    await run(300)
    ann.hide(false)
    await run(300)
    // today: ann.g.claims === [{n:1,snap:null},{n:1,snap:null}], ann.g.score === 0, stopped null
    expect(ann.g.claims.filter((c) => c.snap === null).length).toBe(1)
  })

  // GREEN at 32aea868: the residual case the go rule alone does not close
  it('a sibling that opened after the go takes over before any snapshot: today it sends a SECOND go', async () => {
    const { ann, cy, dee, bo } = await sat()
    await start(cy, 1)
    await run(GO_MS)
    moveOn(ann, 5)
    await run(300)
    nextBelow(ann.sock()!)
    const ann2 = tab('ann2', ANN)
    await until(() => ann2.v.link.state.k === 'in', LINK_AFTER_MS + 3000)
    await run(BACK_WAIT_MS + 300)
    const all = [bo, ann, cy, dee, ann2]
    expect(ann2.v.starting).toBe(null)
    const gos = gosDelivered()
    ann.hide(true)
    await run(300)
    expect(runners(all)).toEqual(['ann2'])
    expect(ann2.g.claims).toEqual([{ n: 1, snap: null }])
    expect(gosDelivered()).toBeGreaterThan(gos)
    expect(dee.v.starting!.at + dee.v.starting!.ms).toBeGreaterThan(performance.now())
  })
})
```

</details>

### Left

- **Before the first toy goes on `LIVE_TOYS`:** the two catches from Evan's audit above, a
  pre-start frame kept whoever sent it and a same-account takeover that restarts the game,
  each fixed with its test red first.
- **Step 7:** the first toy on `LIVE_TOYS` (Stackfall), its `onClaim`/`onBody`/`onOver`, and
  with real game traffic: `LAB.globalHz`'s revisit (ledger 2, D22: at 20 a second a tab one
  four-player table fits under 150 a second and two do not), `relayed` (ledger 8, D23, a chairs.ts
  wire change with its own fuzz record, before any toy is listed), and whether a seated phone
  player's presses on a toy's own pad stay quiet (ledger 30, D24). Whether a live-table toy counts
  as ways.ts's `live`.
- **The Spades half:** ledger rows 20, 24, 35's second half and the 6A list, with 6a's relay.
- **OPEN-DECISIONS §31's step-5 defaults stay as they are, but one**: a returning starter no
  longer claims at once, it waits 1 s after its labin (above, and For Evan 28); claims are never
  answered; 70 s, 1, 2, 4, 8, 15, 15 s and the 60 s round; nothing of the pointer
  over a toy played live; "Reload to play" for `one-table` and `bad-room`; `lab-full`'s "eight
  people".
- **Firefox and Safari: not reachable here.** The link uses `WebSocket`, timers and
  `visibilitychange`; it needs a look in Firefox, and is not reported as verified there.
- **Not reachable on the stub:** `rate-limited` (the stub has no connection gate) and
  `door-unavailable` (no Supabase). Their tab paths are the link and render tests.
- **Whether Render's proxy holds a sleeping relay's upgrade** as the stub does is unverified.
- **A dead socket that never closes** is not seen by the link (no ping in a Lab room); the relay
  ends it in 30 to 60 s.

### For Evan — defaults

Each one line to overturn.

1. **The outbox sends at most 20 frames a second a tab**, control frames first, repeated game
   frames collapsed to the latest.
2. **The hello goes again once, 3 s after it, while a newcomer holds no table**, and a move onto a
   live-table toy is counted as 6 call messages, not 4.
3. **The link opens 1.5 s after the toy is on screen**, with the gate open and a code, for watchers
   too, so a sleeping relay wakes while people choose chairs.
4. **`door-unavailable` is tried three times**, then "Couldn't check who's at this table." with
   Try again.
5. **`lab-busy` and `too-many-rooms` are tried every minute, five times; `lab-full`, `not-friends`
   and `members-only` not until the table's code changes.**
6. **The referee re-tells its claim every 10 s during a round.**
7. **A tab whose own link gives up ends the round on its own screen only**, with Try again; the
   captain alone has **End this round for everyone** under "The game server didn't come back…".
8. **A round that stopped says why on every tab**, ROUND_BROKE, LOST_ROUND or ROUND_LOST_HERE,
   once to a screen reader.
9. **heldSeat holds from the call's start while you are a starter; livePlay from your tab's first
   believed claim.** Both end when the round ends for you.
10. **▶ Start shows "Starting…" and does nothing for 2 s after a press**, keeping keyboard focus.
11. **A friend seated in a live round on your toy has no cursor on your screen at all**, from the
    moment their round starts.
12. **A 3-second countdown** before every round, on every tab that hears it.
13. **`ROSTER_LAG_MS` is weighed and not adopted.**
14. **One account's two tabs: the oldest visible one runs the round**, and keeps it until it closes
    or hides.
15. **The link's socket times survive a reload**, kept two minutes.
16. **Away is only a hidden tab**, said as it happens, on every arrival and every 10 s in a round.
17. **After `welcome`, "Connecting to the game server…" without a count** until the door lets you
    in.
18. **A door silent for 50 s after `welcome` is `door-unavailable`.**
19. **Every socket waits its turn in the minute's six**, with "Too many connections from here.
    Waiting a minute before trying again." while it waits.
20. **A link that gave up during a round comes back by itself once that round is over.**
21. **A visit's first socket that fails fast keeps the waking count until 70 s.**
22. **`LAB.globalHz`'s revisit is step 7's.**
23. **`relayed` is step 7's first commit.**
24. **A phone player's presses on a toy's own pad: step 7's, on Stackfall.**
25. **Somebody who leaves the call is not named as "connected to this game but isn't on the call"
    for 3 s** (`OFF_CALL_GRACE_MS`), the time a closing tab's socket takes to leave the room after
    its `bye`.
26. **"Stand up"** is offered on your own chair between rounds.
27. **Your own chair says "You"**, in the chairs and in every sentence that names it.
28. **A tab whose link has just come into the room waits 1 s before it takes the round**
    (`BACK_WAIT_MS`), for a back from whoever holds it. A round whose role is really free is
    claimed one second later than before.
29. **A move from your second tab goes to the whole room**, so it reaches your tab that runs the
    round; every other tab drops a move it does not run.
30. **When the control the keyboard pressed goes away, the table takes the focus**, and draws the
    site's focus outline around itself.
31. **A lost round's sentence shows only until the link has come back since the loss** (a round
    lost with your own link in keeps it until the next round), as its own line beside the
    link's; a broken round's until the next round.
32. **A round lost while your own link is in says "This round couldn't carry on, so it was lost.
    The table is still here."** (`ROUND_LOST_HERE`), naming no cause, and so does one lost before
    your tab saw it played with its link in; "The game server didn't come back…" is kept for a
    loss that lands while your link is out, in a round your tab saw with its link in (or whose
    loss your own line had already said).
33. **Before a tab starts a round, it keeps a claim to that round only from a socket of the
    claimant's own account**, whatever frame carried it and at any epoch. A third party's honest
    relay of the claim is refused with the forgeries: where it was the only carrier the round can
    be lost, or, for a start that claims at once, started again from nothing (OPEN-DECISIONS
    §77a, §77g).
34. **A round's start takes the winning claim among its starters' own**, chosen at the start and
    not as each arrived; a watcher's claim is never taken.
35. **A game moving between one account's tabs after the countdown, with no snapshot heard, loses
    the round**, as when another account takes over; during the countdown it starts under it. With
    nobody else's account in the room nothing moves: each tab runs a copy of its own, as before.
36. **A runner that hides with no other tab of its account able to take over keeps its game**, and
    goes on in place when shown again, as after its own link blips.
37. **A tab that believed no countdown counts the game as begun once it has followed another tab
    of its account this round**, whether or not that tab had started it: taking over then with no
    snapshot, even mid-countdown, it reports the round lost rather than counting down a second
    time (OPEN-DECISIONS §77c).
