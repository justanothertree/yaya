# Step 6a: the relay deals Spades and plays the computers — the plan

Item 2, step 6a of docs/2026-11-23-lab-live-tables.md. Evan's instruction of 10 Dec 2026:
_"continue Item 2 (Spades step 6a onward). Step 6a touches the relay: show me the plan and stop
before any Render deploy."_ The first plan for this step was lost with a container on 3–4 Dec; only
its commit title survives, beginning `feat(relay): the game ser…`. This is a new plan, written
from the code on main at `e55e057b` (11 Dec 2026). Nothing here is built. Every line number is
for that commit.

The short version. The relay keeps one Spades table per Lab room: it deals with an unguessable
source, sends each friend their own thirteen and nobody else's, checks every bid and card against
the toy's own rules, and plays the empty chairs at Easy or Fair. The rules reach the relay as a
committed bundle of `src/gpu/spades.ts` and a new table module, built the way lab-move's are and
pinned by a test. Seats stay on the call. The relay keeps one timer per table, and forgets the
table when its last socket goes. It ships dark, because no client sends it anything until step 6.

---

## 1. What 6a is, and what it is not

**It is** the relay as dealer and computer player for a live Spades table: Evan's answer B of
26 Nov ("the relay deals and plays the computers", lab-live-tables.md:16). Step 5 already says
"Spades has no browser referee: the relay deals" (lab-live-tables.md:1784).

What moves to the relay, for the length of a round:

- the deal, every bid and every card, each checked against `legal` (spades.ts:69-81);
- the computers' bids and cards, and a computer covering a friend who has gone;
- tricks, the score after each hand (`scoreHand`, spades.ts:129-157), and the end of the game
  (`winnerTeam`, spades.ts:160-164);
- who plays each chair while a round is on: the seating the round started with, plus anybody who
  takes a computer's chair mid-round. During a round, that is the relay's word.

What stays on the call channel, exactly as chairs.ts has it:

- who sits where between rounds, the captain (`captainOf`, chairs.ts:307-321), mode, options
  and computers' levels, and ▶ Start as a request to the host (chairs.ts:518-522);
- teams: Spades' partnerships are fixed by chair, 0 and 2 against 1 and 3 (`teamOf`, spades.ts:16),
  so the relay reads a team from the chair and never from the mode;
- the round's end: a starter reports `over {n, result}` on the call (chairs.ts:511-515) when the
  relay's final table arrives. The relay cannot send on the call;
- the table's code, and who has heard it.

**It is not:**

- any client code. Step 6 (wire.ts, link.ts, useLiveTable.ts, LiveTable.tsx, heldSeat, livePlay,
  LIVE_TOYS, sendsFor, the census, the CSS) is not built, and nothing on main opens a Lab table: no
  `lab:` hello exists anywhere in `src/`, and the only import of `src/lab/live/` from outside it is
  party.ts's `livePlay` (step 5). So 6a can deploy dark;
- any change to `lab` forwarding, the door, its limits, or any other room. Snake, the park and
  bouts must hear exactly what they hear today (`scripts/relay-frames.test.mjs` pins it);
- Supabase or lab-move. Four-player Spades by turns stays parked (OPEN-DECISIONS §25);
- Hearts or any other hidden-hand toy. 6a writes the dealer so the next one is one module (§2), and
  builds only Spades.

**Order: build 6a first, merge it only after step 6's client has played a game against it.**
Neither half can be checked end to end without the other, every relay merge needs a moment with
no live connections (Evan, 26 Nov), and a protocol change found while building step 6 would cost a
second one. So 6a is built and reviewed on its branch, step 6 is built against it locally (two
tabs on the stub, or a local relay), and after a whole game 6a merges (a relay deploy, dark), then
step 6 (Pages only). Nothing of step 6 lands first: the frames both read live in 6a's table
module, which step 6 imports. Step 7 (Stackfall) does not depend on 6a.

## 2. How the rules reach the relay

The relay is plain JavaScript run by Node 22 (server/package.json:7-10). The rules are TypeScript
in `src/gpu/`, and import each other without file extensions. Four ways to get them there:

| Option                                                                                                                                                              | Measured or read                                                                                                                                                                                                                                                                                                                                              | Verdict                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| **(a) A committed bundle**, `server/lib/dealer.bundle.mjs`, built from the table module and `spades.ts` by Vite, as `scripts/lab-move-bundle.mjs` builds lab-move's | spades.ts and what it reaches: **11,749 bytes**, 343 lines, one chunk, no imports. Deterministic: two builds, one md5. Comment-only edits to spades.ts and bricks.ts left it byte-identical; a one-token code change did not. With the table module, about 20 KB is an estimate: the nearest built thing, spadesRoom.ts with spades.ts, measured 18,267 bytes | **Recommended**                  |
| (b) A JavaScript port in `server/lib/`                                                                                                                              | a second copy of 416 lines of rules, kept equal by a differential test at best                                                                                                                                                                                                                                                                                | No: two copies drift             |
| (c) A generic dealer over `Rules.hidden` (play-together piece 8, as written)                                                                                        | `Rules.hidden.mine(g, side, seat?)` answers for two sides (room.ts:101-115), `Seat` is `0 \| 1` (room.ts:58), and spadesRules seats its humans at 0 and 2 or 0 and 1 (spadesRoom.ts:65-66) and plays the rest inside `roll` (:196-205). Four friends do not fit without widening `Seat`, which is the lab-move change §25 parks                               | No, but its idea is kept (below) |
| (d) Import the `.ts` files directly                                                                                                                                 | Node 22.23.5 strips types without a flag, and still failed: `ERR_MODULE_NOT_FOUND` for `./poker`, the extensionless import. `engines` allows 22.12, which needs a flag, and Render's root directory is `server/` (server/README.md:51-53)                                                                                                                     | No                               |

**What Render does with server/ only.** It runs `npm install` and `npm start` in `server/`
(server/README.md:51-53), whose dependencies are `@supabase/supabase-js` and `ws` and nothing else
(server/package.json:14-17). Nothing can be built there, so the bundle is committed, as lab-move's
is (scripts/lab-move-bundle.mjs:12-15). Its build filter (`^server`, a Render setting, not in the
repository) means a change to `src/gpu/spades.ts` alone deploys nothing; the relay changes when the
bundle under `server/` does.

**Freshness is a test.** `src/lab/live/spadesTable.test.ts` compares the committed bundle with a
fresh build, byte for byte, and asks both the same questions, exactly as core.test.ts:459-481 does
for lab-move. It runs in `npm run test`, so in the pre-push hook and in CI's test job. The bundle
joins core.bundle.js in eslint's `globalIgnores` (eslint.config.js:103-111) and in
`.prettierignore` (:3), or lint-staged would reformat it and fail its own test. Because it is a
`lib/*.mjs`, the build stamp covers it (buildStamp.mjs:27-28): `/health` changes exactly when the
relay's rules do.

**The cost of one copy:** any change to spades.ts that reaches the bundle is a relay deploy, with
Evan's zero-connections rule. spades.ts has had three commits, the last on 14 Nov; comments, and
code the bundle does not reach (poker.ts's hand ranking, for one), change nothing.

**The generic part (piece 8), written over a seat-indexed interface instead.** `Rules.hidden`'s
idea is right: a public part, and each player's own. 6a keeps the idea and counts seats 0 to n-1:

- `src/lab/live/dealer.ts`: `TableRules<G, M>` (deal hand k, whose turn, read, check and apply a
  move, the computer's move, the public view, one seat's own view, the score, the end) and the
  table's life over it (pace, trick hold, between hands, away cover, the frames). Pure: the clock
  and the random source are arguments.
- `src/lab/live/spadesTable.ts`: Spades as a `TableRules`, over spades.ts's own functions.
- `server/lib/dealer.bundle.mjs`: both, built by `scripts/dealer-bundle.mjs`.
- `server/lib/labDealer.mjs`, hand-written and pure: who hears which frame, and the gates (§3,
  §6), so they can be asked without a running relay, as labDoor.mjs is.
- ws-server.js: the wiring only.

Hearts and the rest then cost one `TableRules` each. Nothing of `Rules` or lab-move changes.

## 3. The protocol

One new frame from a client, `dealer`, and two from the relay, `table` and `cards`. `lab`, `auth`
and every relay frame of today are unchanged. `kindAllowed` (labDoor.mjs:130) admits `dealer`, so
it never reaches the shared switch (ws-server.js:2442-2453).

| Frame                                            | Sent by                   | Reaches                                                                                 |
| ------------------------------------------------ | ------------------------- | --------------------------------------------------------------------------------------- |
| `dealer {op: 'start', g, n, seats, cpu, target}` | each seated client        | the relay only                                                                          |
| `dealer {op: 'bid', n, hand, bid}`               | a seated client, its turn | the relay only                                                                          |
| `dealer {op: 'play', n, hand, card}`             | a seated client, its turn | the relay only                                                                          |
| `dealer {op: 'take', n, chair}`                  | a watcher the call seated | the relay only                                                                          |
| `dealer {op: 'end', n}`                          | a seated client           | the relay only                                                                          |
| `dealer {op: 'sync', n, last?}`                  | any client let in         | the relay only                                                                          |
| `table {g, n, v, hand, phase, seats, …}`         | the relay                 | every socket let in (`broadcastVouched`, ws-server.js:441-452), or one socket on a sync |
| `cards {g, n, v, hand, seat, cards}`             | the relay                 | **only the sockets let in whose account sits in that chair**: both tabs of one account  |

`table` is the whole public table on every change: seats as `[uid, level, away]`, dealer, bids,
whose turn, who led, the trick, the last trick, tricks won, spades broken, cards held per seat,
both teams' score and bags, the target, hands finished, a waiting seat and its seconds left,
the hand's score line between hands, and the result. It is everything SpadesDemo.tsx draws but
the player's own cards. Whole state, as chairs.ts sends: a socket that misses a frame is right at
the next one, and a frame is half a kilobyte. `v` counts the table's frames, so a client can tell
which of two it holds is newer.

`cards` is the only frame that carries anybody's unplayed cards. It goes out at the deal, after
each card that seat plays (by its person, or by a computer covering them), to a socket just let
in, and on a sync. It is sent by one helper that walks the room's sockets and picks those whose
relay-stamped `uid` sits in the chair, the way `labForward`'s `to` does (ws-server.js:2150-2159).

**What the relay checks, in order, before acting on a `dealer` frame:**

1. The socket was let in (`st.vouched`), as `labForward` does (ws-server.js:2147). Silence to
   anyone else.
2. The frame fits its windows: the socket's and the account's (`LAB.socketHz` and `LAB.personHz`,
   50 a second each, labDoor.mjs:76-77), charged through `charge` (:200-204) before it is read.
   Not the room's or the relay's: those bound fan-out, a dealer frame fans out nothing, and
   sharing `globalHz` would let a flood at another table silently drop a friend's card.
3. The raw frame is at most `LAB.bytes`, 4,096 bytes (labDoor.mjs:75), and `readDealer` reads
   it, every field checked, one bad field refusing the whole of it, as `readChairs` does.
4. The uid is the relay's (`st.uid`, written at the door, ws-server.js:2108-2109), never the
   frame's.
5. For `bid` and `play`: a game is on; `n` is its round and `hand` the hand in play, so a late
   click never lands on the next hand; that uid sits in the chair whose turn it is; no finished
   trick is being held; a bid is a whole number 0–13 (refused, never clamped as `bid` does,
   spades.ts:62); a card is in `legal(h)`. A repeat from one account's second tab fails the turn.
6. For `start`, `take`, `end` and `sync`: §4 and §6.

A refusal is silence, as a dropped `lab` frame is. Every accepted action produces a `table`, so
a client that hears nothing in two seconds asks `sync` (step 6's to do).

**Sizes, measured** with real-shaped ids (a 36-character account id, ws-server.js:1924's
12-character socket id) by serialising each frame as the plan has it:

| Frame                                                    | Bytes   | Against                   |
| -------------------------------------------------------- | ------- | ------------------------- |
| `cards` at the deal, 13 cards (the largest it is)        | 105–107 | the client reads it       |
| `table` mid-trick, three seats people, one away          | 476     | the client reads it       |
| `table` between hands, with the score line (the largest) | 526     | the client reads it       |
| `dealer start`, four chairs                              | 220     | 4,096 (LAB.bytes), 65,536 |
| `dealer bid` / `dealer play`                             | 54/56   | 4,096, 65,536             |
| `dealer sync` carrying a whole last `table` back         | 505     | 4,096, 65,536             |

65,536 is `MAX_MSG_BYTES` (frameCap.mjs:35), which `ws` enforces as `maxPayload`
(ws-server.js:1831). The largest, worked, with every field filled at once, so an upper bound:

<!-- prettier-ignore -->
```json
{"type": "table", "g": "spades", "n": 1, "v": 87, "hand": 0, "target": 500, "phase": "between",
 "seats": [["e9322bbd-…", null, 0], [null, 1, 0], ["b32f0c14-…", null, 1],
           ["882f7cdb-…", null, 0]],
 "dealer": 3, "bids": [5, 2, 2, 2], "turn": 2, "lead": 1, "trick": [],
 "last": [[0, 51], [1, 47], [2, 43], [3, 39]], "won": [3, 1, 0, 2], "broken": true,
 "held": [7, 6, 6, 6], "teams": [[-230, 9], [-180, 9]], "wait": {"seat": 2, "ms": 29000},
 "result": null, "scored": {"bids": [3, 4, 0, 5], "won": [4, 3, 1, 5], "by": [[31, 1], [-150, 0]]}}
```

Ids are cut here and were measured whole; a computer's level is its index in `LEVELS`
(spades.ts:168), as a `Chair` keeps it (chairs.ts:119). The relay's own frames are not charged to
any window: the game paces them.
At most about five `table`s a second at a table of four players who all play instantly (four
cards, then a 0.9 s hold), 22 KB a second to eight sockets; a hand is 58 of them (a deal, four
bids, 52 cards, a score line), about 232 KB at eight sockets (derived, not measured).

## 4. Starting a hand

Seating lives on the call; the relay has never seen a chair. So when the call's host publishes
round `n` as on (chairs.ts:518-522), every seated client sends
`dealer {op: 'start', g: 'spades', n, seats, cpu, target}` from that state: each chair's account
id or null, each computer's level, and the target (spades.ts:158). The first valid start for a
round deals; the rest find it dealt. Every seated client sends it, not only the captain's, so a
captain whose link is down at that moment does not hold the table up, and honest clients all
send the same start because they read the same state. In the rare case where a round's starters
change once after it starts (two hosts at once, lab-live-tables.md Step 4's Left), the relay
keeps the first seating, and step 6 draws the relay's seating while a round is on.

**What the relay can verify:** the sender was let in and is one of the seated ids; every seated id
is let in now (`labVouched`, ws-server.js:380-387), which is chairs.ts's own rule asked of who is
linked (`startable`, chairs.ts:323-339); the ids differ; each chair is
a person or a computer at a level the relay plays; the target is one of 200, 300, 500; the room is
live, two accounts let in (`isLive`, labDoor.mjs:303); no game is on, and `n` is past the last
round this table played.

**What it cannot:** that the sender is the captain, that the seating is the call's, that round `n`
is on at the call, or that a friend it seats wanted to play.

**So a friend's client that lies can:** start first with a seating of its choosing among the
people let in, a watcher included (who is dealt in, and covered by a computer after the away wait
if they do not play); pick the levels and the target; end a game with `end`; and, after a restart,
offer a made-up score (§6). **It cannot:** see any hand but its own seat's, act for another seat,
act out of turn or play an illegal card, act in a room it was not let into or as another account.

**Acceptable for friends-only rooms, and no more is recommended.** Everybody let in is a friend of
everybody let in (labDoor.mjs:15-19), and every other live toy already trusts a seated friend's
browser with its whole round (step 5's referee). What answer B exists for, that nobody can peek at
a hand, holds whatever a client says. The stricter version, a deal only once every seated person's
client has sent the same start, costs a wait and a disagreement rule; it is question 5.

## 5. The computers

**The toy's own computer**: `chooseBid` (spades.ts:209-224) and `chooseCard` (:312-361) at each
computer chair's level, and Fair for a friend who has gone (§6). It reads only its own seat's
cards and what is public — its own hand, the cards played, the trick, the voids shown and how many
each seat holds (:323-344) — so a computer on a relay that holds every hand plays exactly as fair
as one in a browser. A test pins that (§8).

**Pace:** a computer's bid or card goes 480 ms after the move before it, and a finished trick
stays 900 ms: the toy's own numbers (SpadesDemo.tsx:111, :198), so the table moves as friends know.

**The deal's randomness comes from `node:crypto`, not `Math.random`.** V8's `Math.random` is a
xorshift128+, whose state can be recovered from its outputs; the deal is the one thing here an
outsider must not predict. The computers may use `Math.random`: what they choose is played face up.
And `sort(() => rand() - 0.5)` (spades.ts:241, :333, :346) is safe here, since one engine runs it.

**Cost per decision, measured** on the Node bundle, 60 hands of four computers at each level,
twice (this container: 4 × Xeon 2.1 GHz; `hrtime` around each call):

| Level | Bid: mean, max | Card: mean, p99, max             | One hand, four computers |
| ----- | -------------- | -------------------------------- | ------------------------ |
| Easy  | 0.003, 0.23 ms | 0.002, 0.011, 0.77 ms            | 0.1 ms                   |
| Fair  | 0.004, 0.20 ms | 0.002, 0.007, 0.55 ms            | 0.1 ms                   |
| Hard  | 2.6, 6.2 ms    | 1.9–2.0, 10.3–10.8, 14.9–16.7 ms | 108–115 ms               |

**The relay's worst case**, simulated in one process for 30 s: `LAB.rooms` (6) live tables, each
with three computers and one person who plays the instant it is their turn, at the pace above and
5 s between hands. Measured: CPU over wall time, and how late a 10 ms timer fires
(`monitorEventLoopDelay`), which is what every other room's frames wait behind:

| Run         | CPU, one core | Timer late: p99 | Timer late: max |
| ----------- | ------------- | --------------- | --------------- |
| No tables   | 0.5%          | 1.7 ms          | 6.4 ms          |
| Fair, 6 × 3 | 0.5%          | 1.0 ms          | 3.8 ms          |
| Hard, 6 × 3 | 4.0–4.1%      | 2.4–3.0 ms      | 41–51 ms        |

Fair costs nothing measurable. Hard costs 4% of a core and stalls the relay up to 51 ms here.
Render's free instance is published as 0.1 CPU; that was not measured (nothing here may contact
Render), but if it holds, Hard's 4% is 40% of the relay and its stalls about ten times longer,
landing on Snake ticks and park walks. **So 6a plays Easy and Fair, and refuses a start with Hard
(question 1).** Step 6's live Spades rules then list those two levels.

**Memory:** a table, with its hand half played, seating, scores and one timer, measured at 4.5–4.7
KB of heap (5,000 and 1,000 built, `heapUsed` after a forced gc). Six tables are 28 KB; every room
the relay allows (`MAX_ROOMS`, 500, ws-server.js:248) would be 2.3 MB, against the 512 MB Render
publishes for its free instance.

## 6. Lifecycle

**A hand.** The deal: the dealer passes each hand (`dealerOf`, spadesRoom.ts:64), so the person
in chair 0 leads the first. `cards` to each person, `table` to the room. Bids round the table from
left of the dealer, then 13 tricks; after each full trick the table holds 900 ms. Then the score
line (`scoreHand`), and the next hand is dealt 5 s later with no button (question 4); the demo
waits for a press (SpadesDemo.tsx:174), which at a table of four is three people waiting on one.

**A round, to the target.** A round is chairs.ts's round `n`: a game to 200, 300 or 500. It ends
when `winnerTeam` says so, or after 40 hands as a match by turns does (`MAX_HANDS`,
spadesRoom.ts:51), the higher score winning. The final `table` carries the result; each starter's
client reports `over` on the call. A new start for round `n + 1` replaces a finished table.

**Two gates on the dealer's own clock** (`labDealer.mjs`), so its CPU goes only to tables people
are at: it moves (a computer's turn, an away cover) only while somebody seated is let in, and it
deals a new hand only while the room is live, two accounts let in. A hand in play finishes either
way. Tables are thus bounded by the door's own caps: six live rooms (`LAB.rooms`), two tables an
account (`LAB.tables`).

**A friend leaving mid-hand.** Their seat is away when no socket of their account is let in
(`lab-gone`, counted by socket as referee.ts:73 counts linked). The hand waits for them at their
turn for 30 s (question 2), and `table` says whom it waits for and how long is left; then a Fair
computer plays their seat, at the computers' pace, until they are back. A socket that dies without
closing is still let in until the heartbeat ends it, 30 to 60 s (HEARTBEAT_MS, ws-server.js:3389),
so the longest wait is about 90 s.

**A friend returning.** Let in again, their socket gets `labin` (ws-server.js:2117), then the
`table` and their `cards` at once, with no need to ask. Their seat is theirs again from its next
decision; a computer's move still waiting for the pace on their turn is cancelled.

**The captain leaving.** chairs.ts hands the captaincy on at once (captainOf, :307-321); to the
relay the captain's seat is a seat like any other.

**A watcher taking a computer's chair**, which Spades allows mid-round (`takeMidRound`,
chairs.ts:186): once the call's host has seated them (chairs.ts:495-506), their client sends
`take`; the relay checks the chair holds a computer and the sender sits nowhere, gives them the
chair, and sends them its cards. Only a lying client can make the relay's seating differ from the
call's, because honest clients send `take` after the call agrees.

**Every socket leaving.** The relay forgets the room when its last socket goes
(ws-server.js:1975-1978), and the table and its timer go with it; coming back is a restart's path.

**A relay restart** (a crash, or Render moving the instance; a deploy waits for no connections, so
it never interrupts a table). Evan's answer: it redeals the hand in play. Every link drops; each
tries again at 1, 2, 4, 8, 15 s (backoff.ts:36); the new process asks the door afresh (its caches
are empty, so one `are_friends` round trip per pair); `labin`. The new relay holds no table, so a
seated client sends `sync` with the last `table` it holds. From the first valid one it rebuilds the
seating, the target, the scores and the hands finished, and deals hand `k` again from its dealer,
bids cleared. That frame carries `again: true` so the client can say "The game server restarted,
so this hand was dealt again." Later syncs for that round just get the table. Taking the score
from a client is a trust like §4's (question 3).

**The one timer.** A table has at most one thing due at any moment: a computer's move, a full
trick cleared, the next hand dealt, or an away seat covered. So each table keeps one timer,
`next`, set from the pure `due(table, now)` after every event — an accepted frame, a socket let in
or gone, the timer itself — and cleared when the table ends, when a start replaces it, and when
the room is deleted. The away clock is a time stamp read by `due`, never a second timer. The four
durations come from the environment for tests, shortened and never lengthened, as `LAB_VOUCH_MS`
does (ws-server.js:148-149): `DEALER_PACE_MS`, `DEALER_TRICK_MS`, `DEALER_BETWEEN_MS`,
`DEALER_AWAY_MS`. `/relay-config` gains `rooms.dealing`, tables with a game on: the reading that
says whether anybody is mid-hand before a relay merge.

## 7. Security and cost

The door decides who is in the room (labDoor.mjs:15-19), and 6a changes nothing about it. What 6a
adds, and the test that pins each:

| New surface                         | Bound                                                                                                                                                  | Pinned by                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| a hand reaching another account     | `cards` only through the one helper; `table` built by `publicOf`, which reads no hand                                                                  | the hidden-hand capture test; a key allowlist test |
| CPU from a flood of `dealer` frames | 50 a second a socket and an account, charged before reading; a refused frame costs a parse, as a refused `lab` frame does; only a legal move does work | a flood test beside a second table                 |
| CPU from computers                  | Easy and Fair only; two gates (§6); bounded by `LAB.rooms` and `LAB.tables`                                                                            | the worst case in §5; a gate test                  |
| memory                              | 4.5 KB a table; a table only in a Lab room; gone with the room                                                                                         | `rooms.dealing` back to 0 after everyone leaves    |
| a timer outliving its room          | one timer a table, cleared on every exit                                                                                                               | a pure test of every exit; `rooms.dealing`         |
| account ids in `table`              | only to sockets let in, the exception the Lab room already makes for `labin` (ws-server.js:140-144)                                                    | relay-frames: one not let in hears no `table`      |
| a guessable deal                    | `node:crypto`                                                                                                                                          | a test that the deal never calls `Math.random`     |
| `dealer` in another kind of room    | `kindAllowed` is asked only in a Lab room; elsewhere the frame falls to the switch, whose `default` ignores it (ws-server.js:3263-3266)                | a case per room kind: no reply, no broadcast       |

## 8. Tests, each made to fail once

Each test goes red against the mutation named beside it before the code it pins is trusted
(CLAUDE.md §2). Fixtures have every field away from its default: a hand mid-trick, spades broken,
a nil bid, bags at nine, a target of 500, an away seat, a covered seat.

- **`src/lab/live/spadesTable.test.ts`** (pure, the rules side): deal, bids, legal cards, tricks,
  scoring, end, resume; that a bid of 14 and a card not held are refused (mutation: no `legal`
  check); a whole game to 500 at every level pairing, every table along the way read back by
  `readTable`; the public view never holds a card that is not played (mutation: `hands` in
  `publicOf`); the computer's choice is the same when the other seats' cards are swapped for
  others (mutation: `chooseCard` reading a partner's hand); the bundle is byte-equal to a fresh
  build and gives the source's answers (mutation: a stale bundle).
- **`src/lab/live/dealer.test.ts`** (pure, the clock): `due` for each phase; the away wait, cover
  and return (mutation: the cover never handed back); one timer, cleared on end, replace and
  forget (mutation: a replace that keeps the old one).
- **`server/lib/labDealer.test.mjs`** (pure, the room): the audience of each frame, both tabs of
  one account getting `cards` and a watcher none (mutation: `cards` to the room); the gates
  (mutation: deal while not live); `kindAllowed('dealer')`, and labDoor.test.mjs:704's old cases.
- **`scripts/relay-dealer.test.mjs`** (the real relay, relay-lab.test.mjs's stand-in for Supabase
  lifted into a shared module rather than copied, timers shortened): a whole hand with two people,
  one with two tabs, a watcher and a computer; a refused play from the watcher, out of turn, with
  last hand's id (one mutation each); a start naming somebody not let in; Hard refused; the away
  cover and the return; a flood from one account while the other table's cards all arrive;
  `rooms.dealing` falling to 0 when everyone leaves (mutation: no clear on deletion).
- **The hidden-hand test**, in that file: every frame every socket hears over two whole hands is
  captured, and each card in it must be that socket's seat's or already played when it arrived.
  Red against `cards` broadcast to the room, and against a public view with hands in it.
- **The restart test**, in that file: relay A plays into hand 2; A is killed; relay B starts; the
  sockets come back, let in again; a seated client's `sync` brings the scores and the hands
  finished through, hand 2 is dealt again with `again: true`, and every seat has 13 new cards
  (mutation: resume dropping the scores).
- **`scripts/relay-frames.test.mjs` unchanged**: its goldens, and a Lab socket not let in hearing
  its `welcome` and the door's answer and nothing else (:54-57).
- **The stub deals too** (`scripts/park-stub-relay.mjs` importing the same bundle and labDealer),
  with a case in its own test, so step 6 can play a game with two tabs, as CLAUDE.md §2's co-op
  note asks, against a double that keeps the server's rules in the server's own words.

## 9. Release

1. The branch `claude/lab-live-spades-dealer`, one PR, the commit
   `feat(relay): the game server deals spades and plays the computers`, keeping the surviving
   title's opening. The record goes in lab-live-tables.md as a "Step 6a" section, with the
   measurements of the built code replacing this plan's.
2. Exact-head CI: every check on the PR's head commit green. A failure in only one of the two
   that flake under load (relay-park-owner.test.mjs, parkHost.test.mjs) is re-run by itself.
3. Held until step 6's client has played a whole game against it locally (§1, question 6).
4. **The Render check, before asking:** `get_metrics` on the relay's service showing no live
   connections, and `/relay-config` (Evan, as admin) showing every room count at 0.
5. **Evan's explicit go**, in his own words, because the merge deploys the relay and a relay
   deploy ends every live park, bout and table.
6. Merge. Then `RELAY_URL=<the relay> node scripts/relay-smoke.mjs --ref origin/main` waits for
   `/health`'s build to equal the merged `server/`'s stamp (scripts/relay-smoke.mjs:7-9), the
   bundle included, and sends its park hello and its Lab knock. That proves the new build is
   serving and still boots into a working relay. The dealer itself cannot be reached without a
   friend's token, and nothing sends to it until step 6.
7. **Rollback:** `git revert -m 1` of the merge, through a PR and CI as in steps 2 to 5 (unless the
   relay is down, when there is nothing left to protect), merged; Render redeploys the old
   `server/`, and the same smoke shows the old stamp.

## 10. Questions for Evan

Each has a default to accept in a word.

1. **Hard computers at a live table?** Default: **not in 6a.** Easy and Fair cost nothing
   measurable; Hard measured 4% of a core and 51 ms stalls at the worst case (§5). Revisit with a
   reading from the deployed relay.
2. **A seated friend gone at their turn?** Default: **the hand waits 30 s, then a Fair computer
   plays their seat until they are back.** No turn clock for a friend who is there and not playing.
3. **The score after a relay restart?** Default: **taken from the first seated friend's screen
   that offers it**, the same trust a browser referee has. Alternatives: sealed by the relay (a new
   secret on Render, your change), or lost, the game starting over at 0–0.
4. **Between hands?** Default: **the next hand is dealt 5 s after the score line**, no button.
5. **Who may start at the relay?** Default: **any seated friend let in, the first start for a round
   winning** (§4). Alternative: every seated friend's client sends the same start first.
6. **Merge order?** Default: **6a held until step 6's client has played a whole game against it
   locally, then 6a (a relay deploy, dark) and then step 6**: one relay deploy rather than two.

## How the numbers were measured

Throwaway probes on 11 Dec 2026 from 11:20 EST, in a scratch directory and never committed,
against this commit's tree:

- **Bundle:** Vite's library build, as scripts/lab-move-bundle.mjs:31-48 calls it, with
  spades.ts and spadesRoom.ts as entries; bytes by `Buffer.byteLength`; md5 of two builds; then a
  copy of spades.ts, poker.ts, bricks.ts and stored.ts edited three ways (a line comment, an
  inline comment, a comment line in bricks.ts) and once in code (`return n` to `return n + 0`).
- **Cost per decision:** the bundle imported by Node 22.23.5; 5 warm-up hands, then 60 hands of
  four computers per level, `process.hrtime.bigint()` around every `chooseBid` and `chooseCard`;
  run twice, both runs given where they differ.
- **Worst case:** the same bundle, six tables on timers at the pace in §5; `process.cpuUsage()`
  over wall time and `perf_hooks.monitorEventLoopDelay({ resolution: 10 })`, its 10 ms subtracted
  from the delays above; Hard run twice, and a run with no tables as the baseline.
- **Frames:** each frame as this plan shapes it, from a real deal played by the Fair computer, with
  `crypto.randomUUID()` ids, sized by `Buffer.byteLength(JSON.stringify(frame))`.
- **Memory:** 5,000 and 1,000 tables built and kept, `node --expose-gc`, `heapUsed` after two
  forced collections before and after. **Direct import:** `node -e "import('…/spades.ts')"`, with
  and without `--experimental-strip-types`.
