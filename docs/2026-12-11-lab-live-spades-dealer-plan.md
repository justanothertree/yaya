# Step 6a: the relay deals Spades and plays the computers — the plan

Item 2, step 6a of docs/2026-11-23-lab-live-tables.md. Evan's instruction of 10 Dec 2026:
_"continue Item 2 (Spades step 6a onward). Step 6a touches the relay: show me the plan and stop
before any Render deploy."_ The first plan for this step was lost with a container on 3–4 Dec; only
its commit title survives, beginning `feat(relay): the game ser…`. This is a new plan, written
from the code on main at `e55e057b` (11 Dec 2026), and corrected the same day after an independent
check (the last section says what changed). Nothing here is built. Every line number is for that
commit.

The short version. The relay keeps one Spades table per Lab room: it deals with an unguessable
source, sends each friend their own thirteen and nobody else's, checks every bid and card against
the toy's own rules, plays the empty chairs at Easy or Fair, and plays a friend's chair after a
minute's wait when they have gone. The rules reach the relay as a committed bundle of
`src/gpu/spades.ts` and a new table module, built the way lab-move's are and pinned by a test.
Seats stay on the call. The table's runtime, with its one timer, is a module the relay and the stub
both import. The relay forgets the table when the room's last socket goes. It ships dark, because
no client sends it anything until step 6.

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
  relay's final table arrives, with the result in the shape §3 gives, which step 6's Spades
  `readResult` (chairs.ts:190) reads. The relay cannot send on the call;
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

**Order.** 6a is built and reviewed on its branch, and merges only after step 6's Spades half has
played a whole game against it. Neither can be checked end to end without the other, every relay
merge needs a moment with no live connections (Evan, 26 Nov), and a protocol change found while
building the client would cost a second relay deploy. The two tabs of that game meet on
`scripts/park-stub-relay.mjs`, never on a plain local relay: a relay with no Supabase lets no two
dev tabs in (CLAUDE.md §2, the co-op note). Step 6's generic half — the link (link.ts, backoff's
wiring), wire.ts, useLiveTable.ts, LiveTable.tsx for the browser-refereed toys, heldSeat, livePlay,
the census — reads none of 6a's frames and can ship first, Pages only, with Spades left off
`LIVE_TOYS`; only Spades' half imports 6a's table module (`readTable`, the frame types). So
Stackfall (step 7) need not wait for a relay deploy window (question 6).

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

**But the test guards a pull request, and a merge can still put a bundle on main that no check
has passed.** CI's test job runs on a PR and again on the push to main (test.yml:3-7); it does not
run before the merge commit lands. The bundle is built unminified (`minify: false`, as
scripts/lab-move-bundle.mjs:38 builds lab-move's), so it is hundreds of lines, and two PRs that
each rebuilt it from different edits to the rules can merge cleanly, as disjoint hunks, into a
bundle that matches neither source. Main's own run then goes red, but if Render deploys on the
commit rather than after its checks, the relay is already serving it. Which of those Render does is
a setting on the service, not in the repository, and was not read (nothing here may contact
Render). Two of Evan's settings close it: Render's auto-deploy set to wait for the commit's CI
checks, or GitHub's "require branches to be up to date before merging" on main (question 7).

**The cost of one copy:** any change that reaches the bundle is a relay deploy, with Evan's
zero-connections rule. That is `spades.ts`, the parts of `poker.ts`, `bricks.ts` and `stored.ts` it
reaches (spades.ts:12-13), `dealer.ts`, `spadesTable.ts`, and a Vite upgrade that changes what the
build emits. spades.ts has had three commits, the last on 14 Nov; comments, and code the bundle
does not reach (poker.ts's hand ranking, for one), change nothing. So that nobody meets it by
surprise, the bundle's banner and the freshness test's failure message both say "this file is under
server/: changing it is a relay deploy, which waits for Evan's zero-connections rule", where
lab-move's banner says only "Do not edit: rebuild it" (scripts/lab-move-bundle.mjs:27-28) and its
test names no deploy (core.test.ts:459-461).

**The generic part (piece 8), written over a seat-indexed interface instead.** `Rules.hidden`'s
idea is right: a public part, and each player's own. 6a keeps the idea and counts seats 0 to n-1:

- `src/lab/live/dealer.ts`: `TableRules<G, M>` (deal hand k, whose turn, read, check and apply a
  move, the computer's move, the public view, one seat's own view, the score, the end) and the
  table's life over it (pace, trick hold, between hands, away cover, resume), `due(table, now)`,
  and the frames' readers (`readDealer`, `readTable`). Pure: the clock and the random source are
  arguments. **It owns what a frame says.**
- `src/lab/live/spadesTable.ts`: Spades as a `TableRules`, over spades.ts's own functions.
- `server/lib/dealer.bundle.mjs`: both, built by `scripts/dealer-bundle.mjs`.
- `server/lib/labDealer.mjs`, hand-written: the table's **runtime**, a factory over what it is
  given — `send`, a timer and its clear, `now`, the random source, and the room's sockets as
  `{id, uid, vouched}` — so it can be asked without a running relay, as labDoor.mjs is. It holds
  the one timer, the away flags, the gates (§6), the sync window (§3) and the fan-out. **It owns
  who hears a frame.**
- ws-server.js: the wiring only — a `dealer` branch beside `auth` in the Lab dispatch, which today
  sends every frame but `auth` to `labForward` (ws-server.js:2447-2448); one runtime per Lab room,
  told of the three events (a `dealer` frame, a socket let in, a socket gone) and closed with the
  room; and `rooms.dealing` (§6).
- `scripts/park-stub-relay.mjs`: the same three calls into the same runtime. The stub hand-copies
  the relay's Lab bookkeeping today (park-stub-relay.mjs:180-262), and a dealer whose timer and
  away clocks lived in ws-server.js would be copied there too: a double that could drift, which
  CLAUDE.md §2's faithful-double note warns of.

Hearts and the rest then cost one `TableRules` each. Nothing of `Rules` or lab-move changes.

## 3. The protocol

One new frame from a client, `dealer`, and two from the relay, `table` and `cards`. `lab`, `auth`
and every relay frame of today are unchanged. `kindAllowed` (labDoor.mjs:130) admits `dealer`, so
it never reaches the shared switch (ws-server.js:2442-2453).

| Frame                                              | Sent by                                                        | Reaches                                                                                |
| -------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `dealer {op:'start', p, g, n, seats, cpu, target}` | a seated client, by §4's rule                                  | the relay only                                                                         |
| `dealer {op:'bid', p, life, hand, bid}`            | a seated client, its turn                                      | the relay only                                                                         |
| `dealer {op:'play', p, life, hand, card}`          | a seated client, its turn                                      | the relay only                                                                         |
| `dealer {op:'take', p, life, chair}`               | a watcher the call seated in a computer's chair                | the relay only                                                                         |
| `dealer {op:'end', p, life}`                       | a seated client whose call's round is over, the relay's not    | the relay only                                                                         |
| `dealer {op:'away', p, away}`                      | a seated client, when its tab hides or shows                   | the relay only                                                                         |
| `dealer {op:'sync', p, n, life?, v?, last?}`       | any client let in: at its `labin`, and after a move unanswered | the relay only                                                                         |
| `table {p, g, n, life, v, hand, phase, …}`         | the relay                                                      | every socket let in (`broadcastVouched`, ws-server.js:441-452), or a sync's sender     |
| `table {p, phase: 'none'}`                         | the relay                                                      | a sync's sender when no table is held, or the sender of a frame with another `p`       |
| `cards {p, g, n, life, v, hand, seat, cards}`      | the relay                                                      | **only the sockets let in whose account sits in that chair**: both tabs of one account |

`table` is the whole public table on every change: seats as `[uid, level, away]` (the account in
the chair or null; the computer playing it by name, `'easy'` or `'fair'`, or null while its person
plays; 1 while that person is away), dealer, bids, whose turn, who led, the trick, the last trick,
tricks won, spades broken, cards held per seat, both teams' score and bags, the target, the hand in
play, a waiting seat and its milliseconds left, `again` on a hand dealt again after a restart, the
hand's score line between hands, and the result. It is everything SpadesDemo.tsx draws but the
player's own cards. While a finished trick is held, `trick` holds its four cards and `turn` is
null; the frame that clears it names the next turn. Whole state, as chairs.ts sends: a socket that
misses a frame is right at the next one.

**Which of two frames is newer.** `life` is eight random characters from `node:crypto`, minted
whenever the relay makes a table — a start, or a resume after a restart — and `v` counts that
life's frames. A client holding a table of another life takes the new frame whole; within one life
the higher `v` wins. A count alone fails at a restart: the new relay's first frame is v=1 to a
client holding v=87, and continuing from the resumed table's `v` fails too, because another client
may hold a later frame than the one the resume was built from. A client's link has one socket at a
time, so no frame from a relay that has gone can arrive after one from its successor.

**`result`** is null while the game is on, then `{winner, teams: [[score, bags], [score, bags]],
hands}`: `winner` is 0 or 1, `'draw'` after 40 hands with the scores equal (as spadesRoom.ts:292-295
says it; `winnerTeam` returns null on a tie, spades.ts:160-164), or null for a game stopped by
`end`. That object is what a starter reports in the call's `over {n, result}`.

**`p`** is the protocol's version, 1. The relay answers a `dealer` frame whose `p` is not its own
with `table {p, phase: 'none'}` to the sender (inside the sync window below), and a client that
reads a `p` it does not know says "Reload to play" (step 6's words): a cached old tab meeting a
newer relay is told, not misread.

`cards` is the only frame that carries anybody's unplayed cards. It goes out at the deal, after
each card that seat plays (by its person, or by a computer covering them), to a socket just let
in, after a `take`, and on a sync. It is sent by one helper in labDealer.mjs that walks the room's
sockets and picks those whose relay-stamped `uid` sits in the chair, the way `labForward`'s `to`
does (ws-server.js:2150-2159).

**What the relay checks, in order, before acting on a `dealer` frame:**

1. The socket was let in (`st.vouched`), as `labForward` does (ws-server.js:2147). Silence to
   anyone else.
2. The frame fits its windows: the socket's and the account's (`LAB.socketHz` and `LAB.personHz`,
   50 a second each, labDoor.mjs:76-77), charged through `charge` (:200-204) before it is read.
   Not the room's or the relay's: those bound fan-out, and sharing `globalHz` would let a flood at
   another table silently drop a friend's card. **And a sync has a window of its own:** it is
   answered at most once a second a socket, the rest dropped, and only when it names no table or
   a `life` or `v` other than the table's. An answer is a `table` and maybe `cards`, up to about
   0.8 KB, so without that window a 74-byte request, 50 times a second, is 40 KB a second back to
   one account (derived).
3. The raw frame is at most `LAB.bytes`, 4,096 bytes (labDoor.mjs:75), and `readDealer` reads
   it, every field checked, one bad field refusing the whole of it, as `readChairs` does; then `p`.
4. The uid is the relay's (`st.uid`, written at the door, ws-server.js:2108-2109), never the
   frame's.
5. For `bid` and `play`: a game is on; `life` is the table's and `hand` the hand in play, so a late
   click, or a frame a client queued before a restart, never lands on another deal (within one
   life each hand is dealt once, so the pair names a deal); that uid sits in the chair whose turn
   it is; no finished trick is being held; a bid is a whole number 0–13 (refused, never clamped as
   `bid` does, spades.ts:62); a card is in `legal(h)`. A repeat from one account's second tab
   fails the turn.
6. For `start`, `take`, `end`, `away` and `sync`: §4 and §6.

A refusal is silence, as a dropped `lab` frame is. Every accepted action produces a `table`. So
step 6's client asks `sync` at its `labin`, and when a move of its own has had no newer `table` in
2 s — never on quiet alone, because a friend thinking for half a minute sends nothing and quiet is
then the right answer.

**Sizes, measured** with real-shaped ids (a 36-character account id) and deliberately large values
(five- and six-digit `n` and `v`, four-digit negative scores, four people seated, three cards in the
trick, a 59 s wait), by serialising each frame as this plan shapes it:

| Frame                                            | Bytes          | Against                   |
| ------------------------------------------------ | -------------- | ------------------------- |
| `cards` at the deal, 13 cards                    | 137–141        | the client reads it       |
| `table` mid-trick, four people, one away         | 582–583        | the client reads it       |
| `table` between hands, with the score line       | 609            | the client reads it       |
| `table` over, with the result                    | 660            | the client reads it       |
| `table` `none`                                   | 37             | the client reads it       |
| `dealer start`, four people                      | 266            | 4,096 (LAB.bytes), 65,536 |
| `dealer bid` / `play` / `take` / `end` / `away`  | 71/73/63/52/47 | 4,096, 65,536             |
| `dealer sync` holding a table                    | 74             | 4,096, 65,536             |
| `dealer sync` carrying a whole last `table` back | 698            | 4,096, 65,536             |

These are the largest shapes measured, not a proved bound; every one is under a fifth of
`LAB.bytes`. 65,536 is `MAX_MSG_BYTES` (frameCap.mjs:35), which `ws` enforces as `maxPayload`
(ws-server.js:1831). The mid-trick frame, worked, its values chosen for width rather than as a
position a game can reach:

<!-- prettier-ignore -->
```json
{"type": "table", "p": 1, "g": "spades", "n": 12345, "life": "g1OSYrcT", "v": 123456, "hand": 39,
 "target": 500, "phase": "play",
 "seats": [["9649b601-…", null, 0], ["8e971282-…", "fair", 1], ["38f4bee9-…", null, 0],
           ["1d582885-…", null, 0]],
 "dealer": 3, "bids": [13, 0, 12, 13], "turn": 2, "lead": 3, "trick": [[3, 5], [0, 17], [1, 41]],
 "last": [[0, 51], [1, 47], [2, 43], [3, 39]], "won": [10, 10, 10, 9], "broken": true,
 "held": [6, 6, 7, 6], "teams": [[-1230, 9], [-1180, 9]], "wait": {"seat": 1, "ms": 59000},
 "again": true, "scored": null, "result": null}
```

Ids are cut here and were measured whole. The relay's own frames are not charged to any window:
the game paces them. At most about five `table`s a second at a table of four players who all play
instantly (four cards, then the frame that ends the hold), 24 KB a second to eight sockets; a hand
is about 71 of them (a deal, four bids, 52 cards, 13 trick clears, a score line), about 330 KB at
eight sockets (derived, not measured).

## 4. Starting a hand

Seating lives on the call; the relay has never seen a chair. So when the call's host publishes
round `n` as on (chairs.ts:518-522), seated clients send
`dealer {op: 'start', p, g: 'spades', n, seats, cpu, target}` from that state: each chair's account
id or null, each computer's level **by name**, and the target (spades.ts:158). By name, because a
`Chair`'s `cpu` is an index into the toy's `LiveRules.levels` (chairs.ts:119, :180), not into
spades.ts's `LEVELS` (:168), and live Spades will list only two of the three; a name needs no two
lists to agree on an order.

**When a client sends `start`, and when `sync` instead** (step 6's rule, which the relay's leans
on):

- `start` for round `n` only from a client that saw round `n` turn on in this page's life and has
  heard no `table` for `n`: at that moment, and again at each `labin` and `lab-here` it hears while
  that holds. The relay refuses a start silently while the room is not live, and the second account
  arriving is the event that makes sending it again useful; no timer is needed;
- a client that has heard any `table` for `n` never sends `start` for `n` again. At each `labin` it
  sends `sync` with the last table it holds;
- a client that finds round `n` already on when it opens (a reload) sends `sync` without one.

So a link reopening after a restart asks to resume rather than to deal, and a reloaded tab never
deals a fresh game over a game in progress. Every seated client sends, not only the captain's, so
a captain whose link is down at that moment does not hold the table up, and honest clients all
send the same start because they read the same state. In the rare case where a round's starters
change once after it starts (two hosts at once, lab-live-tables.md Step 4's Left), the relay keeps
the first seating, and step 6 draws the relay's seating while a round is on.

**What the relay checks:** the sender was let in and its account is one of the seated ids; the ids
differ; each chair is a person or a computer at Easy or Fair; the target is one of 200, 300, 500;
the room is live, two accounts let in (`isLive`, labDoor.mjs:303); and either it holds no table, or
`n` is past its table's round. **A later round replaces the table, finished or not:** a call that
has moved on has moved on, whether its round ended with the relay's result or without it. A start
for the table's own round or an earlier one finds it dealt. With no table, a start can race a
resume (§6) only when one client's link was down for the whole of a game and the relay then
restarted; for that, a valid resume for the same round replaces a fresh table no bid has touched
yet.

**A seated person not let in when the hand is dealt is dealt in, and away** (§6): their cards wait
at the relay and go to them the moment they are let in, and the hand waits for them at their turn.
The first draft refused the start unless every seated person was let in. That is the Start
button's rule (`startable`, chairs.ts:328-339, which the table asks of who is linked), and asked
again at the relay it left a gap: a friend whose link blinked between the press and the relay meant
every client's one start was refused in silence, and a round sat on at the call that nothing would
ever deal.

A table of one person and three computers is never live, so never dealt: that is the toy played
alone, and step 6's `canStart` says so.

**What the relay cannot verify:** that the sender is the captain, that the seating is the call's,
that round `n` is on at the call, or that a friend it seats wanted to play.

**So a friend's client that lies can:** start first with a seating of its choosing — anybody, let
in or not, a watcher included (a seat nobody comes to is played by a computer after the away wait);
pick the levels and the target; stop a game with `end`; reroll its own thirteen by starting a later
round, which throws the game's score away in front of every friend (their call still says round
`n`, the relay's table `n + 1`); say it is away, which hands only its own seat to a computer; and,
after a restart, offer a made-up score (§6). **It cannot:** see any hand but its own seat's, act
for another seat or take a friend's, act out of turn or play an illegal card, act in a room it was
not let into or as another account.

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
One pace for everybody: the demo shortens both to 120 and 300 ms under reduced motion, which the
relay cannot know of one viewer among four. A client under reduced motion draws the moves without
animating them.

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

The independent check timed whole hands instead and found Hard at 93 ms a hand, Fair at 0.07–0.09
ms and Easy at 0.09–0.14 ms: the same picture.

**The relay's worst case**, simulated in one process for 30 s: `LAB.rooms` (6) live tables, each
with three computers and one person whose seat played Fair's choice the instant its turn came, at
the pace above and 5 s between hands. Measured: CPU over wall time, and how late a 10 ms timer fires
(`monitorEventLoopDelay`), which is what every other room's frames wait behind:

| Run         | CPU, one core | Timer late: p99 | Timer late: max |
| ----------- | ------------- | --------------- | --------------- |
| No tables   | 0.5%          | 1.7 ms          | 6.4 ms          |
| Fair, 6 × 3 | 0.5%          | 1.0 ms          | 3.8 ms          |
| Hard, 6 × 3 | 4.0–4.1%      | 2.4–3.0 ms      | 41–51 ms        |

Fair costs nothing measurable. Hard costs 4% of a core and stalls the relay up to 51 ms here. That
is about twice what the per-decision timing predicts (a hand at this pace lasts about 37 s, so each
table plays under one hand in 30 s); the run started cold, with no warm-up hands, and includes
garbage collection, and the two were not separated. Render's free instance is published as 0.1 CPU;
that was not measured (nothing here may contact Render), but if it holds, Hard's 4% is 40% of the
relay and its stalls about ten times longer, landing on Snake ticks and park walks. **So 6a plays
Easy and Fair, and refuses a start with Hard (question 1).** Step 6's live Spades rules then list
those two levels.

The worst case is six live tables plus any room that has just stopped being live, which finishes
the hand in play at the computers' pace — one hand, about 37 s — and deals no more (§6).

**Memory:** a table, with its hand half played, seating, scores and one timer, measured at 4.5–4.7
KB of heap (5,000 and 1,000 built, `heapUsed` after a forced gc). Six tables are 28 KB; every room
the relay allows (`MAX_ROOMS`, 500, ws-server.js:248) would be 2.3 MB, against the 512 MB Render
publishes for its free instance.

## 6. Lifecycle

**A hand.** The deal: the dealer passes each hand (`dealerOf`, spadesRoom.ts:64), so the person
in chair 0 bids and leads first. `cards` to each person, `table` to the room. Bids round the table
from left of the dealer, then 13 tricks; after each full trick the table holds 900 ms. Then the
score line (`scoreHand`), and the next hand is dealt 5 s later with no button (question 4); the
demo waits for a press (SpadesDemo.tsx:174), which at a table of four is three people waiting on
one.

**A round, to the target.** A round is chairs.ts's round `n`: a game to 200, 300 or 500. It ends
when `winnerTeam` says so, or after 40 hands as a match by turns does (`MAX_HANDS`,
spadesRoom.ts:51), the higher score winning and equal scores a draw (spadesRoom.ts:292-295). The
final `table` carries the result; each starter's client reports `over` on the call. A start for a
later round replaces a finished table, or an unfinished one (§4).

**`end`.** An honest client sends it when the call's round `n` is over and the relay's game for that
round is still on — the round lost at the call (step 5's `LOST_ROUND`), or ended by another
starter's report. The relay takes it from an account in its seating, naming the table's `life`,
while the game is on: the game stops with `result.winner` null, the final `table` goes out, the
timer is cleared, and the finished table stays until a later start replaces it or the room empties.
Without it, a table the call had given up on would play itself out at the computers' pace to
whoever is still let in: up to 40 hands of frames nobody draws.

**Two gates on the dealer's own clock** (`labDealer.mjs`), so its CPU goes only to tables people
are at: it moves (a computer's turn, an away cover) only while somebody seated is let in and not
away, and it deals a new hand only while the room is live, two accounts let in. A table whose every
person is away waits for one of them. A hand in play finishes once somebody is there, live or not. Tables are thus bounded by the door's own caps: six live rooms (`LAB.rooms`), two tables an
account (`LAB.tables`), and at most one hand more in a room that has just stopped being live.

**A friend away mid-hand.** A seat is away when no socket of its account is let in (`lab-gone`,
counted by socket as referee.ts:73 counts linked), **or when every socket of its account that is
let in has said `away`**. Step 5's rule is that "away is what somebody has said of themselves,
because a hidden tab's timers crawl" (lab-live-tables.md:1783), and step 6 owes "saying when you go
away" (Step 5's Left). Counting sockets alone misses it: a hidden desktop tab's socket goes on
answering pings, which the browser answers below the page's script, so a friend who switched tabs
would hold three people up for as long as they were gone. A client says `away` when its tab hides
and `away: false` when it shows; the relay keeps one flag a socket, so a second, visible tab keeps
its account present.

**The wait is a minute, counted from their turn.** When it is an away seat's turn, or its person
goes away on their turn, the hand waits `DEALER_AWAY_MS`, 60 s — the minute `spadesWaitWords`
already counts down ("the minute before the computer takes the chair", liveWords.ts:187-192, pinned
at 1:00 by liveWords.test.ts:229-246) — and `table` says whom it waits for and how long is left.
Then a Fair computer plays that seat, at the computers' pace, until they are back, without waiting
again at their later turns; a seat whose person comes back and goes again waits afresh at its next
turn. A socket that dies without closing is still let in until the heartbeat ends it, 30 to 60 s
(HEARTBEAT_MS, ws-server.js:3389), so the longest wait is about 120 s.

**A friend returning.** Let in again, their socket gets `labin` (ws-server.js:2117), then the
`table` and their `cards` at once, with no need to ask; or their tab shows and says so. Their seat
is theirs again from its next decision; a computer's move still waiting for the pace on their turn
is cancelled.

**The captain leaving.** chairs.ts hands the captaincy on at once (captainOf, :307-321); to the
relay the captain's seat is a seat like any other.

**A watcher taking a computer's chair**, which Spades allows mid-round (`takeMidRound`,
chairs.ts:186): once the call's host has seated them (chairs.ts:495-506), their client sends
`take`. The relay takes it while the game is on, naming the table's `life`, from an account let in
and seated nowhere, for **a chair whose account in the relay's seating is null** — a computer's
chair, from the deal or from a resume. Never a seat whose person is away and is being covered: that
seat still belongs to an account, and handing it over would send that friend's remaining cards to
somebody else. The call forbids it too: a sit needs an empty chair, and mid-round a computer's
(chairs.ts:497-499). The relay gives them the chair and sends them its cards. Only a lying client
can make the relay's seating differ from the call's, because honest clients send `take` after the
call agrees.

**Every socket leaving.** The relay forgets the room when its last socket goes
(ws-server.js:1975-1978), and the table and its timer go with it: the runtime is closed when
`room.clients.size` reaches 0, apart from and before the `rooms.get(roomId) === room` check
(:1976), so the timer goes even when that map entry is already another room. Coming back is a
restart's path.

**A relay restart** (a crash, or Render moving the instance; a deploy waits for no connections, so
it never interrupts a table). Evan's answer: it redeals the hand in play. Every link drops; each
tries again at 1, 2, 4, 8, 15 s (backoff.ts:36); the new process asks the door afresh (its caches
are empty, so one `are_friends` round trip per pair); `labin`. The new relay holds no table, so
each client that holds one sends `sync` with the last `table` it holds (§4).

The relay resumes from a `sync`'s `last` only if it reads as a table, every field checked as any
frame is; its `n` is the sync's; the sender's account sits in it; its ids differ; its computers are
Easy or Fair; its target is one of `TARGETS`; at most 40 hands are finished; and its scores and bags
are whole numbers, bags 0–9. Among the valid ones that arrive before it deals, it keeps the one
with the highest `v`. It deals once the room is live, minting a new `life`:

- `last` holds a `result`: nothing is dealt. The finished table is rebuilt and sent, so a starter
  can still report `over`.
- `last` is between hands: hand `k` was already scored, so hand `k + 1` is dealt.
- `last` is mid-hand: hand `k` is dealt again from its dealer, bids cleared, the scores as they
  were before it, and that hand's frames carry `again: true`, so the client can say "The game
  server restarted, so this hand was dealt again."

Seats whose people are not back yet are away, as at any deal. Later syncs for that round just get
the table. Taking the score from a client is a trust like §4's (question 3).

**How long a restart is survived.** A link gives up `LOST_MS`, 60 s, after its loss
(backoff.ts:38: "how long a round waits for the game server to come back before it is lost"), and
the round is then lost (`LOST_ROUND`, liveWords.ts:214). 6a changes nothing there. So Evan's "a
relay restart redeals the hand in play" holds for a relay back within the minute: a crashed process
restarting in place, or a wake inside the 30–50 s voiceSession.ts gives for a cold one (not
measured here; `WAKING_SAID` says "up to a minute", liveWords.ts:62). Past the minute the round and
its score are lost, as any live round is. And if every seated client reloaded while the relay was
down, nobody holds the last table, and the round is lost the same way. Whether Spades' link should
wait longer, its score being worth more than a round of Stackfall, is question 3's second half; it
would be step 6's change to `nextTry`, not 6a's. Step 6 also owes the case of one friend's link
lost past the minute while the relay is fine: the relay is still dealing to the others, so that
client must not end the round at the call for everybody.

**The one timer.** A table has at most one thing due at any moment: a computer's move, a full
trick cleared, the next hand dealt, or an away seat covered. So each table keeps one timer,
`next`, set from the pure `due(table, now)` after every event — an accepted frame, a socket let in
or gone, a socket saying away or back, the timer itself — and cleared when the game ends, when a
start replaces it, and when the room empties. It is `unref()`'d, as the relay's heartbeat is
(ws-server.js:3413), so it never holds a stopping process open. The away clock is a time stamp read
by `due`, never a second timer. The four durations come from the environment for tests, shortened
and never lengthened, as `LAB_VOUCH_MS` does (ws-server.js:148-149): `DEALER_PACE_MS` (480),
`DEALER_TRICK_MS` (900), `DEALER_BETWEEN_MS` (5,000), `DEALER_AWAY_MS` (60,000). `/relay-config`
gains `rooms.dealing`, tables with a game on: the reading that says whether anybody is mid-hand
before a relay merge.

## 7. Security and cost

The door decides who is in the room (labDoor.mjs:15-19), and 6a changes nothing about it. What 6a
adds, and the test that pins each:

| New surface                         | Bound                                                                                                                                                  | Pinned by                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| a hand reaching another account     | `cards` only through the one helper; `table` built by `publicOf`, which reads no hand                                                                  | the hidden-hand capture test over every path (§8); a key allowlist test    |
| a friend's seat taken while away    | `take` only of a chair with no account in the relay's seating                                                                                          | a watcher's `take` of a covered seat refused, and no `cards` reaching them |
| a move landing on another deal      | `bid` and `play` name `life` and `hand`                                                                                                                | a play from before a restart refused after the redeal                      |
| CPU from a flood of `dealer` frames | 50 a second a socket and an account, charged before reading; a refused frame costs a parse, as a refused `lab` frame does; only a legal move does work | a flood test beside a second table                                         |
| bytes from a flood of `sync`s       | one answered a second a socket, and only when it names no table, or another `life` or `v`                                                              | a sync flood answered once a second                                        |
| CPU from computers                  | Easy and Fair only; two gates (§6); six live rooms, two tables an account, one hand more in a room no longer live                                      | the worst case in §5; a gate test                                          |
| memory                              | 4.5 KB a table; a table only in a Lab room; gone with the room                                                                                         | `rooms.dealing` back to 0 after everyone leaves                            |
| a timer outliving its room          | one timer a table, cleared on every exit, `unref()`'d                                                                                                  | a pure test of every exit; `rooms.dealing`                                 |
| account ids in `table`              | only to sockets let in, the exception the Lab room already makes for `labin` (ws-server.js:140-144)                                                    | relay-dealer: a stranger's socket in a dealing room hears no `table`       |
| a guessable deal                    | `node:crypto`                                                                                                                                          | a test that the deal never calls `Math.random`                             |
| `dealer` in another kind of room    | `kindAllowed` is asked only in a Lab room; elsewhere the frame falls to the switch, whose `default` ignores it (ws-server.js:3263-3266)                | a case per room kind: no reply, no broadcast                               |

## 8. Tests, each made to fail once

Each test goes red against the mutation named beside it before the code it pins is trusted
(CLAUDE.md §2). Fixtures have every field away from its default: a hand mid-trick, spades broken,
a nil bid, bags at nine, a target of 500, an away seat, a covered seat, a level by name.

- **`src/lab/live/spadesTable.test.ts`** (pure, the rules side): deal, bids, legal cards, tricks,
  scoring, end, a tie at 40 hands as a draw; that a bid of 14 and a card not held are refused
  (mutation: no `legal` check); a whole game to 500 at every level pairing, every table along the
  way read back by `readTable`; the public view never holds a card that is not played (mutation:
  `hands` in `publicOf`); the computer's choice is the same when the other seats' cards are swapped
  for others (mutation: `chooseCard` reading a partner's hand); resume from mid-hand (hand `k`
  again), from between hands (hand `k + 1`; mutation: `between` read as mid-hand) and from a
  result (nothing dealt; mutation: a finished game restarted); a resume refused for each of its
  checks; the bundle is byte-equal to a fresh build and gives the source's answers (mutation: a
  stale bundle), and its failure message names the relay deploy.
- **`src/lab/live/dealer.test.ts`** (pure, the clock): `due` for each phase; the away wait counted
  from the turn, the cover, and the return (mutation: the cover never handed back); a covered seat
  not waiting again at its next turn; one timer, cleared on end, replace and forget (mutation: a
  replace that keeps the old one); a frame from another `life` taken whole by `readTable`'s caller.
- **`server/lib/labDealer.test.mjs`** (the runtime, with a fake clock and a fake `send`): the
  audience of each frame, both tabs of one account getting `cards` and a watcher none (mutation:
  `cards` to the room); the gates (mutation: deal while not live); a seat away when its only socket
  says so and present while a second tab does not (mutation: away read by account); `take` of a
  covered seat refused (mutation: "holds a computer" read as "is being played by one"); the sync
  window (mutation: none); `close` clearing the timer; and `kindAllowed('dealer')`, with
  labDoor.test.mjs:705's case renamed from "auth and lab, and nothing else" to say three.
- **`scripts/relay-dealer.test.mjs`** (the real relay, relay-lab.test.mjs's stand-in for Supabase
  lifted into a shared module rather than copied, timers shortened): a whole hand with two people,
  one with two tabs, a watcher and a computer; a refused play from the watcher, out of turn, with
  last hand's number, with another `life` (one mutation each); a start naming somebody not let in,
  dealt with that seat away; Hard refused; the away cover and the return, by socket and by `away`;
  a flood from one account while the other table's cards all arrive; a `p` it does not know
  answered with `none`; a stranger's socket in the dealing room hearing no `table` and no `cards`;
  `rooms.dealing` falling to 0 when everyone leaves (mutation: no clear on deletion).
- **The hidden-hand test**, in that file: every frame every socket hears is captured, and each card
  in it must be that socket's seat's or already played when it arrived. It runs across every path
  that sends cards or changes who sits where: a stranger's socket never let in; a watcher; a
  mid-hand `take`; an away cover and the friend's return; a `sync`; a second tab let in mid-hand;
  and the restart's redeal. Red against `cards` broadcast to the room, against a public view with
  hands in it, and against `take` handing over a covered seat.
- **The restart test**, in that file: relay A plays into hand 2; A is killed; relay B starts; the
  sockets come back, let in again; a seated client's `sync` brings the scores and the hands
  finished through, hand 2 is dealt again with `again: true` and a new `life`, and every seat has 13
  new cards (mutation: resume dropping the scores). Then the same from between hands 2 and 3, which
  deals hand 3 (mutation: hand 2 played twice); and a reloaded client's `sync` without a table,
  which deals nothing.
- **`scripts/relay-frames.test.mjs` unchanged**: its goldens, and a Lab socket not let in hearing
  its `welcome` and the door's answer and nothing else (:54-57). It cannot pin anything about a
  `table`: its relay runs with no Supabase (:50-59), so nobody is ever let in there and no table is
  ever dealt. That pin is relay-dealer's.
- **The stub deals too**: `scripts/park-stub-relay.mjs` imports the same bundle and the same
  labDealer runtime and makes the same three calls, with a case in its own test, so step 6 can play
  a game with two tabs, as CLAUDE.md §2's co-op note asks, against a double whose dealer is the
  server's own code, not a copy of it.

## 9. Release

1. The branch `claude/lab-live-spades-dealer`, one PR, the commit
   `feat(relay): the game server deals spades and plays the computers`, keeping the surviving
   title's opening. The record goes in lab-live-tables.md as a "Step 6a" section, with the
   measurements of the built code replacing this plan's.
2. Exact-head CI: every check on the PR's head commit green. A failure in only one of the two
   that flake under load (relay-park-owner.test.mjs, parkHost.test.mjs) is re-run by itself. The
   PR is up to date with main when it merges (question 7), so the bundle CI passed is the one that
   lands.
3. Held until step 6's Spades half has played a whole game against it on the stub (§1,
   question 6).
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
8. **After 6a, every PR that reaches the bundle is a relay deploy**: spades.ts, what it imports
   that the bundle keeps, dealer.ts, spadesTable.ts, and a Vite upgrade that changes the bundle.
   Each goes through 2, 4 and 5, whatever else it is for; the freshness test's message says so.

## 10. Questions for Evan — ✅ DECIDED 11 Dec 2026: all seven defaults, as written

**Evan, 11 Dec 2026:** "accept all seven defaults in §10 as written", and for question 7: "I'll set
Render's Auto-Deploy to 'After CI Checks Pass' myself before any relay merge." 6a is not started
the week of his answer (docs/OPEN-DECISIONS.md §32). The questions as they were put:

1. **Hard computers at a live table?** Default: **not in 6a.** Easy and Fair cost nothing
   measurable; Hard measured 4% of a core and 51 ms stalls at the worst case (§5). Revisit with a
   reading from the deployed relay.
2. **A seated friend away at their turn?** Default: **the hand waits a minute, then a Fair computer
   plays their seat until they are back.** Away is gone from the relay, or said of themselves when
   their tab hides. The minute is the one the table's words already count down. No turn clock for a
   friend who is there and not playing.
3. **The score after a relay restart?** Default: **taken from the first seated friend's screen
   that offers it**, the same trust a browser referee has, **for a relay back within the minute
   every live toy waits**; past it the round and its score are lost, as any live round is.
   Alternatives: sealed by the relay (a new secret on Render, your change); lost, the game starting
   over at 0–0; or Spades' link waiting longer than a minute (step 6's change).
4. **Between hands?** Default: **the next hand is dealt 5 s after the score line**, no button.
5. **Who may start at the relay?** Default: **any seated friend let in, the first start for a round
   winning, anybody seated and not yet let in dealt in as away** (§4). Alternative: every seated
   friend's client sends the same start first.
6. **Merge order?** Default: **step 6's generic half first (Pages only, Spades off `LIVE_TOYS`);
   6a held until Spades' client half has played a whole game against it on the stub; then 6a (a
   relay deploy, dark), then Spades' client half (Pages)**: one relay deploy, and Stackfall not
   waiting for it. Alternative: all of step 6 after 6a, as the first draft had it.
7. **The relay's deploy trigger?** Default: **Render's auto-deploy set to wait for the commit's CI
   checks**, so a bundle main's CI has not passed is never deployed (§2). Alternative: GitHub's
   "require branches to be up to date before merging" on main. Both are your settings, and neither
   is visible from the repository.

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
- **Worst case:** the same bundle, six tables on timers at the pace in §5, the person's seat
  playing Fair's choice with no wait; `process.cpuUsage()` over wall time and
  `perf_hooks.monitorEventLoopDelay({ resolution: 10 })`, its 10 ms subtracted from the delays
  above; Hard run twice, and a run with no tables as the baseline. No warm-up.
- **Frames:** re-measured after the check, each frame as this corrected plan shapes it, from a real
  deal played by the Fair computer, with `crypto.randomUUID()` ids and the large values §3 lists,
  sized by `Buffer.byteLength(JSON.stringify(frame))`, eight runs (ranges where the cards' digits
  differ).
- **Memory:** 5,000 and 1,000 tables built and kept, `node --expose-gc`, `heapUsed` after two
  forced collections before and after. **Direct import:** `node -e "import('…/spades.ts')"`, with
  and without `--experimental-strip-types`.

## Checked, 11 Dec 2026

The plan was critiqued independently the same afternoon, against `e55e057b`, in a separate
checkout: every cited line re-read, and the bundle's size, the direct import's failure, the
computers' cost and the worked frame re-measured by different paths (all agreeing; Hard at 93 ms a
hand where §5 has 108–115 ms). It found fifteen defects. Each was checked against the code here,
and all fifteen were real; the corrections:

1. The away wait was 30 s against the minute `spadesWaitWords` already says and its test pins
   (liveWords.ts:187-192, liveWords.test.ts:229-246). Now 60 s; the longest wait about 120 s (§6).
2. The restart said nothing of `LOST_MS` (backoff.ts:38). Now: the redeal holds for a relay back
   within that minute, past it the round is lost, and longer is question 3's second half (§6).
3. A start could race a restart's sync and deal 0–0 over a game. Now only a client that saw the
   round turn on and holds no table for it sends `start`; everybody else syncs (§4).
4. `v` restarted after a restart and `hand` was reused. Now `life`, an epoch, compared before `v`,
   and `bid`/`play` name `life` and `hand`. Not the suggested v = last.v + 1: another client may
   hold a later frame than the one the resume was built from.
5. The resume was underspecified. Now its checks are listed, between hands deals `k + 1`, a result
   deals nothing, the highest `v` offered wins, and it deals once the room is live (§6).
6. A refused start was silent, so a round could sit on at the call, never dealt. Fixed differently
   from both suggestions (a 2 s resend, or a waiting table): a seated person not let in is dealt in
   as away, which §6's away rule already handles, and the client resends only at `labin` and
   `lab-here` while the room is not yet live (§4).
7. "Hears nothing in two seconds asks sync" fired on every friend's thinking. Now at `labin`, and
   2 s after a move of one's own goes unanswered (§3).
8. `end` was listed and never defined, and `result` had no shape. Both defined (§3, §6).
9. "Checks the chair holds a computer" could hand an away friend's covered seat, and their cards,
   to a watcher. Now only a chair with no account in the relay's seating, with a test (§6, §7, §8).
10. A sync was an uncharged amplifier. Now it has a window of one answer a second a socket, and is
    answered only when it names no table, or another `life` or `v` (§3).
11. A stale bundle could reach main without any check passing it, and a toy PR could become a relay
    deploy unannounced. Confirmed in part: the merge hazard is real (the bundle is unminified,
    scripts/lab-move-bundle.mjs:38), but whether Render deploys before main's CI finishes is a
    setting outside the repository, unread, so it is question 7 rather than a statement. The banner,
    the test's message and §9.8 now name the relay deploy.
12. §7 said relay-frames.test.mjs pins "one not let in hears no `table`"; its relay has no
    Supabase, so nothing is ever dealt there. Moved to relay-dealer.test.mjs.
13. With the timer and fan-out in ws-server.js, the stub would have to copy them. Now the runtime
    is labDealer.mjs, a factory over injected `send`, timer and clock, which both import (§2).
14. The hidden-hand test captured two plain hands. Now it runs across every path that sends cards
    or moves a seat (§8).
15. Away was counted by socket only, against step 5's rule that away is said of oneself. Now a
    socket's `away` counts too, by socket (§6).

Also taken from the check: "upper bound" replaced by "the largest shapes measured", with the frames
re-measured as now shaped (§3); the worst case's person seat named and its gap from the
per-decision cost stated; the "one hand more" past `LAB.rooms`; the stub as the only way two dev
tabs meet, not "or a local relay"; step 6's generic half able to ship first (§1, question 6); a
protocol version `p`; levels by name; one pace whatever a viewer's motion setting; a tie at 40 hands
a draw; the explicit `dealer` branch at ws-server.js:2447-2448; the runtime closed when the room
empties, apart from the map check at :1976; the away clock counted from the turn; deal-shopping in
§4's list; labDoor.test.mjs:705's case renamed; `unref()`; and which module owns a frame's audience
(labDealer.mjs) and which its content (dealer.ts). Nothing the check raised was left out.
