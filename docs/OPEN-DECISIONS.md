# Open decisions

Things that are blocked on Evan rather than on code. Each one names what is already built, what
is actually being asked, and what happens if it keeps waiting.

Last reviewed: 2026-12-27: §69 to §72 record Part 4 of the Chronicle branches (the writers and the tree) and the defaults it took, the tree at its ceiling, the tree by keyboard and on a phone, and release day. They were 35 to 38 on their branches, then 43 to 46 on the release branch. §48 records the panel, the list and the outline beside the picture: what opens first, what is folded, and the calls still open, one of which (48j) needs SQL. §73 records the Tree of Life's v2 picture: the calls it took by default, what the sway costs, and what is parked; 73k, 73l and 73p are its second part (where a waiting thing would go, forced colours, and the keyboard's place after a press). Before that, 2026-12-24: §43e is answered and built (the small snake on the front door holds still under less motion), §43m records the one choice inside that fix, and the polish pass after it left §43n to §43z. Before that, 2026-12-23: §43 records twelve calls made on the signed-out front door, each with the default taken and the way back. Before that, 2026-12-18: §35 records what the 16 Dec queue left open: 35a and 35b parked by Evan, 35c decided. Before that, 2026-12-16: §34 records what the Chronicle readers must do about a private branch, two decisions of Evan's and one question. Before that, 2026-12-02: §29 records what the shared read helper finished and, from a row-by-row re-check (docs/2026-12-02-supabase-failure-status.md), what of the audit is still open, and §30 asks six design calls from a new member's walk-through. Before that, 2026-11-28 for the Lab: §26 and §27 answered by Evan that day, and built. Before that, 2026-11-27: §27 asks whether Back on a puzzle's link should keep the board counting, from batch 1's beat links. Before that, 2026-11-27: §26 names two party-tour calls the liveness bound left open. Before that, 2026-11-26: §25 parks four-player Spades by turns, on Evan's answer of that day. Before that, 2026-11-22 for Chronicle: §24 records Evan's answers of that day and what was applied. Before that, 2026-11-21: §22 brought up to date, and §23 lists everything still open there. Before that, 2026-11-09 (two ninth passes written in parallel, merged. ⚠️ **TWO SECTIONS ARE NUMBERED 14**: the Lab's votes and notes, which an applied migration cites, and Chronicle's first three calls, which Chronicle's code and docs cite as §14a–c. Each keeps its number, and Chronicle's run on to §20, all answered by 9 Nov. From the Lab's pass: the vote floor dropped on 8 Nov. From both: §11a DONE, §11b–c re-measured, §13 new; §12 untouched).

---

## 1. ~~The price feed~~ — DONE 2026-08-23

Evan put `finnhub_api_key` in Vault. Verified: `have_finnhub_key: true`, 97 of 175 symbols
refreshed within hours, the rest cycling through the nightly staggered runs. The rate-limit path
also ran for real for the first time and behaved — stopped asking, said so, still wrote crypto.

Nine symbols will never price from Finnhub — `HEXO, SNCY, RMO, ABLC, CCIV, WOLF.OLD, WBA,
LSXMK, SIRI.OLD` — delisted or renamed. `admin_set_price` carries a manual value if any of them
matter.

---

## 2. ~~Contributions have never been recorded~~ — SUPERSEDED 2026-08-23

They are derived from the trades now, not typed. `finance.account_ledger` walks each account's
allocated trades in date order: a sale becomes their cash, a purchase spends their cash before
Evan's, and only the shortfall is a fresh contribution. Nothing to remember to enter.

`finance.family_contributions` is left in place and still holds one $33 test row. It remains the
right home for money set aside but NOT yet invested, which the trades cannot know about.

⚠️ **Corrected 2026-08-25: it was NOT inert.** Admin → Fund still rendered it as a hero
ahead/behind figure, so the admin screen carried two opposite answers to the one question the
module exists for:

|                             | contributed | promised  | verdict              |
| --------------------------- | ----------- | --------- | -------------------- |
| Admin → Fund (typed)        | $33.00      | $8,514.00 | **$8,481.00 behind** |
| Investments → All (derived) | $13,825.02  | $8,514.00 | **$5,311.02 ahead**  |

$13,792 apart. The panel now reports the set-aside total and nothing else, and says in words
that the promise is worked out on Investments. Ahead-or-behind has one home again.

---

## 3. No family account is linked to a real person

All 33 `family_accounts` belong to Evan's own login and are named "Member 1".."Member 33".

**Already built.** Investments admin → edit an account → the **Member** picker, labelled "change
to hand this account over". It reassigns the account with its holdings and enables finance for
the new owner.

**Cost of waiting:** no family member can see their own page, so the whole point of the module is
not reachable yet. (Upside: the wrong numbers were never shown to anyone.)

---

## 4. Should person colours stay unreadable in light theme?

Measured on white: names at **3.99** (purple) and **2.10** (green), the per-day figure at
**2.93** — all below the 4.5:1 needed. In dark theme they pass.

These are user identity colours rendered as text, so fixing them means adjusting lightness while
keeping hue — invisible in dark mode, only biting on light. That changes how the crew's names
look, which is a design decision rather than a defect, so it has not been done.

---

## 5. ~~Should `activity_visibility` default to `members`?~~ — DONE 2026-08-23

Default is now `private`, matching `circuit_people.visibility`. New members share nothing until
they choose to.

⚠️ **Still open, deliberately:** the 7 existing members are untouched and remain on the old
`members` default, which none of them ever chose. A default governs someone who has not decided;
rewriting the people already here would silently take away sharing they may be relying on. Evan's
call whether to move them.

---

## 6. Two Snake integrity items, both deliberately left

**Identical same-day Robinhood buys collapse into one trade.** Robinhood rows carry no
transaction id and `Activity Date` has no time, so three real $20 purchases are indistinguishable
from one row listed three times. The importer now prints a loud `⚠️ COLLAPSED` block naming the
dollars it did not import, but the fix — adding an occurrence ordinal to the key — would change
the key of every Robinhood row **already imported** and make the next run insert a second copy of
the whole history. That needs a migration, not a patch.

**Multiplayer scores under a claimed handle are declined.** `finalize_round_rpc` refuses to write
to a claimed handle unless the caller vouches for the owner, and the relay does not yet send a
verified id. Restoring it is a relay + client change and a Render deploy — a convenience upgrade,
not a security fix, and that path has run eight times ever. See
`docs/2026-08-20-relay-audit.sql`.

---

## 7. Not swept, and outside what can be checked from here

- ~~**Rate limiting on the anon RPCs.**~~ — DONE 2026-08-26, with one part deliberately left.

  `submit_score` is bounded: 40 an hour per name, 200 globally as a backstop, sized against a
  measured peak of 13. It counts a new `submitted_at` column rather than `created_at`, because
  `created_at` is supplied by the caller — a limit reading it is one the flooder sets the clock
  for. The relay gained a per-address connection ceiling in the same commit. See
  `docs/2026-08-26-a-limit-the-caller-cannot-backdate.sql`.

  `get_invite_by_token` was **left alone on purpose**: tokens are `gen_random_uuid()`, so
  enumeration is not the threat, and the only ceiling worth having would be global — a shared
  fuse whose failure mode is that nobody can accept an invite. `complete_member_signup` raises
  `not authenticated` before touching anything, so it is not anon-reachable despite the grant.
  ⚠️ Whether that grant is vestigial is a real question, still open.

  ⚠️ Also found, still open: `submit_score` takes `p_created_at` from the caller, so anyone can
  **backdate a leaderboard entry by up to two years**. That is scoring integrity, not rate
  limiting, and changing it would rewrite how offline rounds sync. Evan's call.

- **Render's own env/secret handling** — outside this repo.
- **Auth settings beyond the linter.** Note that leaked-password protection is **paywalled** on
  the current plan, so the advisor will keep flagging it; that one is not actionable.

---

## 8. ~~Importing trades is too cumbersome~~ — DONE 2026-08-23

Admin → Import: pick a CSV, read the summary, press the button. No terminal, no service-role key
on a command line. Being signed in as an admin is the credential; the relay holds the key.

Verified end to end on the real Cash App export — 49 new trades, 1,328 already present, 1,485
allocations across 33 accounts, and the database agrees with the screen to the row.

Still manual: downloading the exports. Neither broker offers an API on these accounts, so this
removed the terminal, not the download.

⚠️ Two bugs found doing it, both worth remembering — see the relay notes in
`docs/2026-08-23-import-from-the-site.sql`.

---

## 9. ~~Tax-aware selling~~ — BUILT 2026-08-25

Investments → **Tax** (admin only): what is long-term, what is not, the month-by-month crossing
calendar, a wash-sale flag per holding, and — with a marginal rate typed in, kept in memory and
sent nowhere — what selling the short-term half today costs over waiting.

Two of the three open questions below turned out to be answerable rather than decidable:

- **Lot selection was never a choice.** Robinhood's default is FIFO and it offers no per-lot
  selection at sale time. Cash App's method is not publicly documented, but its two positions
  (SPCE, BTC — two-thirds of the money) have never had a sale, so no method distinguishes them.
- **Wash sales** are flagged from the data. SPCE was bought 20 times in the last 30 days, so a
  loss on it today is disallowed outright. BTC is the only family crypto and the rule does not
  currently reach digital assets; the copy says so as a statement about today's law, not a
  promise.
- **The marginal rate** stays out of the database entirely — typed per session, gone on refresh.

Found along the way: `finance.account_basis()` was destroying the cost basis of any position that
had had a reverse split — seven of them, $174.93 — see
`docs/2026-08-25-a-split-is-not-a-sale.sql`.

Still true as of 2026-08-25: **every family share is short-term.** First crossing 2026-12-11.

<details><summary>the original entry</summary>

## 9. Tax-aware selling — the motivation Evan hadn't named until now

Raised 2026-08-23. **"Since I'm the one buying and selling I'm the one paying the taxes, so
ideally I would rotate trades over time and only sell family fund positions if they've been held
long enough — unless I would make a lot of money in a short term sell that would cover any taxes
easily."**

This changes what the Investments page is FOR. It is not only a report for the family; it is a
decision tool for Evan, and the decision is _when may I sell without it costing me_.

**Where things stand today**, computed from the allocations:

|                           |                            |
| ------------------------- | -------------------------- |
| family lots held          | 316                        |
| earliest purchase         | 2025-12-10                 |
| cost basis, long-term     | **$0.00**                  |
| cost basis, short-term    | **$15,483.88 — all of it** |
| first lots turn long-term | **2026-12-11** (109 days)  |

Every family share is short-term. Selling anything today is taxed as ordinary income, not at
capital-gains rates. That is worth knowing before the next temptation — and it retroactively
justifies not selling SPCE in June at +170%, which would have been a short-term gain.

**What to build.** Per holding: how much is already long-term, how much isn't, and the date the
next tranche crosses over. A "sellable without a tax penalty" figure alongside "worth today".
Lot-level detail exists already — every allocation carries its trade's date.

**Open questions:**

- Wash sales. Selling at a loss and rebuying the same symbol within 30 days disallows the loss.
  The daily dollar-a-day buying makes this near-guaranteed on any family symbol he sells at a
  loss. Worth flagging in the UI, at minimum.
- The exception he named — a short-term gain big enough to cover its own tax — needs his marginal
  rate to compute, which is personal information the site does not have and arguably should not
  store. A rate he can type per-session, or a simple "assume X%", may be enough.
- Lot selection (FIFO vs specific-lot) changes the answer, and brokers differ in what they allow.

**Cost of waiting:** he keeps making sell decisions without the one number that decides whether
they cost him money.

</details>

---

## 10. What is waiting on Evan after 29 Oct 2026

Rewritten 29 Oct. The four drafts this section was mostly about are **applied**, so what is left is
much shorter: two things that need a browser Evan is signed into, and two engines the pane cannot
be.

### 10a. ~~Four `.DRAFT.sql` migrations, none applied~~ ✅ DONE 29 Oct

All four are live, as seven migrations — two of the drafts were prose sketches rather than runnable
SQL, and the picture one had to be split so there was never a window where uploads were broken.
`docs/2026-10-29-the-four-drafts-applied.md` has the table, the measurements and the standing
queries; each migration's own header has its own.

Two things are worth carrying forward from doing it:

**Two of the drafts broke each other, and neither file said so.** `close_insert_allocation` kept
its guard inside `insert_allocation` specifically so the admin UI would not have to change;
`family_fund_safety` §1 revokes `INSERT` on that table from `authenticated`, and
`insert_allocation` ran as the caller. Applied in either order they would have left **the admin**
unable to assign units. Measured rather than spotted by reading: the same call that inserts a unit
today returns `42501 permission denied for table allocations` with the revoke applied first. The
repair was to make that one function SECURITY DEFINER, which the new `is_admin()` gate is what
makes safe.

**The `.DRAFT.sql` files are gone, not renamed.** Their headers all began "⛔ DRAFT — NOT APPLIED",
which is exactly the kind of sentence that goes stale and misleads the next reader; the reasoning
in them is carried into the applied files, corrected where it was wrong, and git has the originals.

### 10b. One thing only a signed-in browser can exercise

**~~Keep one more picture on evancook.dev.~~ ✅ DONE 29 Oct — Evan saved a photo on a new review and
another on his circuit, and both worked.** That is the service-role path exercised end to end: the
finishing step runs as `service_role` against the 2-arg `picture_ready`, and the old 1-arg one is
revoked from `authenticated`, so there was no fallback left to quietly carry it. It was the last
thing no tool session could reach — a real member JWT and a real R2 PUT.

⚠️ He tested **v15's predecessor**; `pictures` was redeployed afterwards as v15, which differs by
one comment line and no code. Said plainly rather than left for somebody to wonder about: the test
still covers what runs, and the deployed module is byte-identical to this repository
(md5 `4f070d96d1edf024f474934d60eb2ed7`, 23,874 bytes).

The undo, if it ever regresses, is still one line and takes a second:
`grant execute on function public.picture_ready(uuid) to authenticated;`

**Open Investments → Trades and press a symbol's Family/Personal toggle.** Unchanged from 28 Oct:
it asks first and says how many allocations it is about to delete — 6,006 for SPCE. Press "Leave
it" the first time and check the sentence reads right. The positions table needs an admin session,
so the wired component is still the one unexercised piece; the wording module, the CSS and the SQL
are all checked.

Both are unverifiable here rather than unverified — the difference matters and is the reason they
are listed rather than claimed.

### 10c. Two things only another browser can answer

The Browser pane is Chromium. **Firefox and Safari are untested**, as always, and two changes this
week touch things those engines differ on:

- the investments chart now sizes itself from a `ResizeObserver` and a layout-effect measurement;
- the holdings row leans on `minmax(0, 1fr)` and `min-width: max-content` in grid and flex.

Neither is exotic. Both are worth a glance if anything looks wrong on an iPhone.

### 10d. What is left of Part C P3 and Part E

Added 29 Oct, after working through both. Everything else in them is done and pushed; these are
what is genuinely left, with why.

**Nothing is waiting on Evan here.** Two items are design decisions, two need a browser he is
signed into, and one is explicitly "later" in the review itself.

| left                                                 | why                                                                                                                                                                                                                     |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E §1.5 — weighted or subset splits ("just the kids") | the review marks it _"Later, for other families"_; today every split is even across 33 and there is no second family                                                                                                    |
| E §2.5 — the handover check                          | needs a throwaway member and a real reassignment on the live site; creating a member to test with is Evan's call, not something to do from a session                                                                    |
| E §2.4 — per-account chart series                    | the title says "All 3 accounts over time" now, which was the lie. Actually splitting `timeline.events` per account is a bigger change to `_fund_timeline` and wants deciding rather than guessing                       |
| P3.1's `trimmed` count                               | the importer reports how many rows it absorbed; the figure crosses the relay and the import panel does not display it yet                                                                                               |
| E §3.1's dust-only fold                              | asked for, deliberately not done — `accountNumbers` had already rejected it in a comment, and the two situations it would serve are opposite in meaning. A sentence above the list does the job instead; see the commit |

And one thing is reasoned rather than exercised: the **"All N accounts over time"** title lives in
the Investments room, which needs a session, and the workbench renders `PortfolioList` without the
room around it. The guardian case in `#dev-investments` shows the rows and the shared sparklines,
not the title.

### 10e. Three things named rather than closed

Not waiting on Evan — waiting on a reason. Each is a door with no path to it today, written down so
the day a path appears, the door is already known:

- **`allocations.executed_trade_id` has no foreign key.** Deleting a trade would orphan its
  allocations the way deleting a login used to orphan them (now fixed with a RESTRICT FK on the
  account side). Nothing deletes trades — checked across every function in `public` and `finance` —
  so it becomes real the day a "remove an imported trade" control is added.
- **`admin_get_portfolios` and `admin_get_timeline` do not check suspension**, where their member
  equivalents now do. The case is a suspended admin, which cannot exist: `admin_delete_member`
  refuses to touch an admin and nothing suspends one.
- **`family_accounts.start_date` is nullable and `admin_create_family_account` accepts a null one.**
  An account with no start date receives no allocations, because `>= fa.start_date` is NULL. The
  even-split fix no longer miscounts because of it, but the row would still quietly get nothing.

### 10f. One decision parked on purpose

The cash question — whether "worth today" should include cash from sales — is untouched by
everything above. The card still counts shares only and the chart's line still includes cash, both
deliberately, both documented where they are. Nothing this week moved either.

---

## 11. Three Instrument loudness calls — the first is now fixed, two still waiting

Added 6 Nov 2026, closing a run of Instrument work. Each of these is a number I can measure and
a balance I cannot judge, because judging it means listening on a real device. They are listed
together because they interact: fixing the first changes what the other two are worth.

### 11a. ~~A backing at zero volume takes 5–7dB off your hands~~ — DONE 2026-11-07

Fixed. The sum the scaler works from now carries the layer's fader, and reads it back off the bus
each time rather than copying it onto the voice. `src/audio/poly.ts` holds the arithmetic and
`poly.test.ts` asks it 20 questions; the reasoning and every figure are in
`docs/2026-11-07-the-sum-and-the-signal.md`.

Measured with `ducking()`, same backing, same key, every guard green:

|                                                 | before                      | after                     |
| ----------------------------------------------- | --------------------------- | ------------------------- |
| every fader at 0, held C4                       | **−6.62dB**                 | **−0.06dB**               |
| a held key with the faders pulled to 0 under it | 0.2198, stranded 7.7dB down | **0.4838**, within 0.71dB |

⚠️ **It is not the identity except at a fader of 1, and that is the point.** What else moved is
in §11c and §13a. Nothing has been LISTENED to.

### 11b. The preset levels, and whether they still need re-levelling

Untouched on purpose, three sessions running. The measured spread is roughly 13× between the
quietest and loudest patch at the same fader position, which is what `scripts/synth-levels.py` and
`presets.test.ts` are both about.

⚠️ **11a was the blocker and it has gone, so this is now answerable rather than merely
waiting.** The reasoning recorded here was that re-levelling presets might be fixing the symptom of
the ducking bug — "the layer volume is almost not loud enough for some of the instruments" is a
complaint about a fader that feels like it has no authority, and a fader that left a layer counting
its full patch level against everything else is exactly that. That cause is gone. Whether a spread
remains that an ear objects to is now a question about the presets alone, and the first useful move
is to listen to the same two patches that prompted it before changing any number.

### 11c. The layer fader's 2× ceiling buys less than it looks like — re-measured

The original reading was that taking every layer fader from 1 to its maximum moved the post-limiter
peak **1.061 → 1.100** and the RMS **0.248 → 0.339**, and that what it mostly bought was more
limiter.

⚠️ **That was measured over the bug and 11a has changed it.** Re-measured 7 Nov on the same
four-layer backing, playing with no key pressed:

|                            | in (at the limiter) | out        | windows past full scale |
| -------------------------- | ------------------- | ---------- | ----------------------- |
| every fader at 1, after    | 2.1913              | 1.0964     | 6 of 232                |
| every fader at max, before | 2.5308              | 1.1507     | **20 of 231**           |
| every fader at max, after  | **1.6328**          | **1.0287** | **4 of 231**            |

So a hot layer now ducks instead of leaning on the limiter, and the maximum is a quieter and
cleaner place than it was. The question is unchanged and the answer has moved: raising the cap
would buy even less volume than before, because the scaler takes back what the fader adds once the
sum is over the threshold — but it would no longer cost what it used to in limiting. Still an
ear's decision, and still **not to be changed here**. `BUS_CEILING` in `poly.ts` is the one place
that number now lives, and `setLayerGain`'s own clamp of 2 is still above it (see §13c).

### 11d. Two smaller ones, from the same run

- **`out` and `clip` on the health strip are measured before the volume fader**, because the tap
  forks there on purpose (see `mixer.ts` on why the picture must not follow the knob). So the
  strip can say CLIPPING about a mix that reaches the speakers at 0.77. Left measuring the
  limiter's output and the tooltip now says so; whether CLIPPING should instead mean _at the
  converter_ is a real question. **It does since 22 Dec 2026**, by default and not
  by your answer: see §66.
- **The take chain's echo and space sends have no headroom lean**, where the synth bus leans `dry`
  back as space comes up. A full-scale source with echo at 0.6 peaked at 1.777 through it. Real
  takes come from a microphone well below full scale, so this is a worst case rather than a daily
  one.

---

## 12. The vocal editor, after the import-and-microphone pass (2026-11-06)

Four calls that are Evan's rather than the code's. Everything else from that pass is settled and
committed; these are the ones where two answers are both defensible.

### 12a. A recording you walk away from — kept, or thrown away?

Leaving the instrument mid-recording used to hold the microphone open for ever: the room
unmounted, the Stop button went with it, and the track read `live` four seconds later with no
control anywhere on the site that could release it. That half is simply a bug and is fixed.

The other half is a decision. **What was already sung is now kept** — it appears in the list when
you come back — and the reasoning is takes.ts's own: it refuses to evict a recording at the
storage cap because "that silently deletes something somebody sang, which is the one thing a
recorder must never do", and a tap on the wrong nav link is not a decision to throw a take away.

The argument the other way is that a take nobody pressed Stop on is a take nobody asked for, and
it arrives with no message, because by then there is no panel to put one in. If a stray 0:02 row
after every mis-tap is more annoying than a lost 0:30 is painful, the fix is one line.

(Leaving while the permission prompt is still up drops it instead, and that part is not in
question — nothing was sung into it on purpose.)

### 12b. One sentence for three different refusals

`getUserMedia` can fail three ways and all three say **"No microphone, or the browser said no."**
Measured with each rejection in turn:

| rejected with      | what it means                              |
| ------------------ | ------------------------------------------ |
| `NotAllowedError`  | the person said no, or the site is blocked |
| `NotFoundError`    | there is no microphone on this machine     |
| `NotReadableError` | something else is using it                 |

The first two are covered by the sentence — allow it, or plug one in. The third is not: "another
app has the microphone" is a different thing to do about it, and on a phone it is usually a call
or a voice-memo app left open. Worth a sentence of its own, or not worth the words.

### 12c. 16MB of storage is two voice memos

Measured against a real Windows voice recording: **6 minutes 41 seconds of m4a is 9.3MB**, which
is 58% of `TAKE_CAP`. So the cap is "about eleven minutes of recorded sound in total", not the
three-quarters of an hour its own comment estimates from the 350KB-a-minute that MediaRecorder
produces — a file somebody already has is three times that rate.

Nothing is wrong: the refusal is clear and names both numbers. But the duration cap of ten
minutes can only ever be reached by a file that would also nearly fill the store, so the two
limits are closer together in practice than they look.

### 12d. The edit bar is full

Eight controls, and at 375px they wrap to three lines of buttons plus the status line — 150px of
controls under an 86px picture. Measured clean (nothing undersized, clipped, off-edge or
wordless, Undo and Redo still inseparable), and it looks fine in a screenshot. But it is full:
the next operation added to this editor wants a rethink of the bar rather than a ninth button.

---

## 13. What fixing the ducking turned up (2026-11-07)

Three things the measurement found that are loudness balance rather than defects, so they are
Evan's. They are listed in the order they would be worth acting on, and the first is the only one
with a number attached that anybody would notice.

### 13a. The shipped backing gains were chosen over the bug

✅ **CHANGED 25 Dec 2026, from the 22 Dec playtest.** A new row arrives at 0.4 (beat), 0.3 (chords),
0.35 (bass) and 0.2 (fill), from one table, `BACKING_GAIN` in `looper.ts`. The reason and the figures
are in "The Instrument's playtest fixes" below. What follows is what was measured in November.

The beat-and-chord picker drops its layers in at **0.4, 0.5, 0.55 and 0.55** — `BEAT_GAIN` is 0.55
and has its own paragraph in `looper.ts` about a beat being the thing you play over. Every one of
those numbers was picked by ear while a layer at 0.4 was counting its full patch level against the
room, which held the whole mix down by roughly the inverse of the average fader.

Measured with no key pressed, the backing alone:

|                 | in (at the limiter) | out        | windows past full scale |
| --------------- | ------------------- | ---------- | ----------------------- |
| shipped, before | 0.9848              | 0.9205     | 0 of 85                 |
| shipped, after  | **1.3251**          | **0.9970** | 0 of 60                 |

**About 2.6dB louder, and still nothing past full scale.** Nothing is broken and nothing clips;
the backing is simply where it always meant to be, and the room it sits in is now the one the
numbers describe. The call is whether the backing now sits too far forward under a hand — which
is a thing to hear, not to compute. If it does, the fix is three numbers in `looper.ts` and it
should be made once, with ears, rather than drifted towards.

### 13b. Drums are invisible to the scaler, and always have been

`hitDrum` builds noise bursts and short tones directly and registers no ring, so a drum voice
contributes nothing to the sum that decides how loud everything else is allowed to be. The beat
picker's layers are drums, so a loud kit does not make room for itself and does not take any from
your hands either.

That is defensible — a kick is percussive, the limiter handles transients, and giving a drum an
envelope this file holds the numbers for would mean inventing one. It is recorded because the sum
reads like a sum of everything and is not, and because anybody reasoning from `poly.ts` about why
a busy beat does not duck will otherwise look in the wrong place. Changing it would make the room
quieter around every beat, which is a loudness decision and belongs beside 13a.

### 13c. The nominal sum and the real peak are a factor of three apart

The scaler holds the **sum of envelope levels** at `LIMIT_AT` (0.7). What arrives at the limiter is
the sum of waveforms, whose phases add, and that was measured at **2.19** with the nominal sum
pinned at 0.7 — about 3×. So "held at the threshold" is a statement about a nominal quantity, and
the limiter is still doing real work on anything dense.

This is why `LIMIT_AT` is a calibration rather than a derivation, and it bounds what 11c can ever
buy. It also explains the one thing in `poly.ts` that looks like a loose end: `setLayerGain` clamps
a fader to 2 and the bus clamps it to 1.5, so the top quarter of the slider's travel does nothing.
Closing that gap is a one-line change in either direction and both are audible, so it is here
rather than done.

---

## 14. The Lab's votes and notes — Evan's decisions (7 Nov, and 8 Nov for the totals)

**Built as a draft, applied 9 Nov 2026:** `supabase/migrations/20261109030613_lab_catalog_and_feedback.sql`.
`docs/2026-11-07-lab-catalog-and-feedback.md` has the apply order and the rollback. Evan decided the
three policy questions on 7 Nov and settled the one conflict they left on 8 Nov (§14b); nothing in
this section is waiting on a decision any more.

### 14a. ✅ DECIDED — notes keep their audience; no standing admin access

A note is read through `can_see(author, 'members')`, the profile ladder: an adult's note reaches
members, a minor's or an unknown age's reaches their friends, and its author always. **The admin has
no branch of their own** — they read a note only where the same ladder lets any member read it.
A note the ladder keeps from them reaches them in exactly one way: somebody who can see it
**reports** it, and it then appears in the admin's report queue (`admin_lab_reports`) and nowhere
else. Moderation (`admin_lab_moderate`) acts on a reported note or one the admin can already read;
anything else answers "no such note", the same as a note that does not exist. The admin's per-kind
note counts count only the notes they can read. A removed note stays in the queue so it can be
restored. Tested both in SQL and through the real API (§14e).

### 14b. ✅ DECIDED — every member's vote counts, and members see the actual totals at once

Every member who may vote today counts — adults, minors and unknown ages alike; a suspended
member's earlier votes stop counting while they are suspended. A signed-in member sees the actual
👍 and 👎 totals for every experiment straight away, **zeros included** — a single vote shows as one.
Individual votes are shown to nobody but the voter, and no function returns a list of voters.

**How it got here.** The 7 Nov decision paired "count everybody" with "a total must not reveal
activity the site otherwise hides", and those meet at small numbers: a total of one is somebody's
vote, and a minor's Lab activity is otherwise kept to their friends. The first draft answered with a
floor — no total until three OTHER members had voted — and recorded that even a floor cannot stop
somebody watching a total move while knowing who was online.

**Evan's decision, 8 Nov: no floor.** Show the actual totals immediately, including zero. Evan
accepts that people may infer who voted from a small or moving total; preventing that is not a
requirement for Lab ratings. What stays private is the per-person record — nobody but the voter sees
which way they voted, and there is no list of voters. `lab_vote_floor()` is gone and `lab_totals`
returns `{up, down}` for every member; `src/lab/feedback.test.ts` fails if a floor comes back.

### 14c. ✅ DECIDED — guests browse and play; ratings and notes are members-only

A guest gets the catalog's flags (featured, rough edges, hidden) so retired toys stay hidden for
them too, and nothing counted — no totals and no notes. Every write needs
a session, refused by the grant and again by each function's first line. Playing never needed an
account and still does not.

### 14d. There is no member-to-member block on this site

Friendships here are `pending` / `accepted` only; nothing lets one member stop seeing another. The
Lab honours the rules that DO exist — the visibility ladder, minors' ceilings, suspension and
moderation — and does not claim to honour a block, because there is none to honour. If one is ever
built, `lab_can_read_comment` is the one place that would consult it.

### 14e. How the decisions above were checked, and what that does NOT cover

- **SQL, real Postgres 17** (Supabase's own image, started by the pinned CLI, schema from the repo's
  `sql_paths`): `supabase/tests/lab-feedback.sql`, 130 cases, each rule broken once to watch it fail
  — including a floor put back and a zero total hidden, both of which it names.
- **The real API**: `scripts/lab-feedback-api.mjs` signs accounts up through Supabase Auth and makes
  every call under test through PostgREST with the session Auth issued — guest, separate members, a
  minor, an unknown age, the admin, a suspended member. 59 cases — among them a 0-and-0 total, a
  single vote seen at once by somebody who did not cast it, and the minor's vote in the total; it
  also fails by name when the admin's old reading branch is put back.
- **Not covered:** production's own Auth settings and gateway, which differ from a local stack only
  in configuration; real devices; Firefox and Safari.

### 14f. Smaller calls, recorded so they are not mistaken for accidents

- **An author's delete takes the reports on it too** — a withdrawn note is not kept as evidence.
  The admin's own Remove keeps the note (hidden from everyone but its author) and closes its reports.
- **Limits:** a note is 2–500 characters and nine lines; five notes per ten minutes and twenty a
  day per author; ten reports an hour. Chosen for a site of a few dozen people, not measured
  against any abuse.
- **Favourites live in this browser only** — never sent anywhere, so a second device does not have
  them. The page says so where they are shown. Syncing them is a later decision, not this pass.
  **🕘 Recent** (the last twelve opened, #45) and **🆕 New to you** (which toys arrived since this
  browser first came, #57) follow the same rule and say so on the page. If favourites ever sync,
  these two are the questions to ask alongside it; neither is anybody's work, so neither has to.
- **A suspended author's notes stop reaching other members** — suspension until now only stopped
  writing; this is the first reader to also hide.
- **Hidden means retired:** no new votes or notes, even from the admin, and members cannot read its
  notes; everything already there is kept and returns with a restore.
- **A new toy needs no migration:** the admin's own visit to the Lab registers any id the database
  has not met (`admin_lab_register`). Until then a new toy plays and lists normally but cannot be
  voted on.

---

> ⚠️ **A second §14.** Chronicle's sections below were written in parallel with the Lab's §14 above, and
> both numbers are cited elsewhere — the Lab's by an applied migration — so neither moves. Here,
> §14–§20 are Chronicle's.

## 14. Three Chronicle calls, from the daily-flow pass (2026-11-07)

Added closing the pass written up in `docs/2026-11-07-chronicle-the-daily-flow.md`.

✅ **ANSWERED BY EVAN, 7 Nov 2026 — all three.** They are directions now rather than questions,
and each entry below keeps its reasoning with the answer written in, because the reasoning is
what the build has to satisfy. What is left under each is a BUILD, not a decision; the choices
the proposals then turned up are §15.

|                            | answered                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 14a weekdays               | a schedule change affects **future occurrences, not past completion history**                                                                                 |
| 14b a note with no sitting | **private by default, in the export, never automatically on anybody's timeline**                                                                              |
| 14c the workout model      | **Circuit supplies the exercise definitions; Chronicle owns the sessions and the progress** — plus "record once, see it in both places", counted exactly once |

**Nothing here has been applied to the database.** The models, permissions, isolated tests and
release plans are in `docs/2026-11-07-chronicle-the-daily-flow.md` §5a and
`docs/2026-11-07-chronicle-recorded-once.md` §2–3.

### 14a. ✅ Weekdays — answered: future occurrences only. What is left is the build

`chronicle_goals.repeat_every` is `1..52` and only **1** is honoured, deliberately — "every other
week" needs a PHASE and a repeating goal has no anchor to take one from. Selected weekdays is the
same gap wearing a different hat, and it is the one example in the brief the model genuinely
cannot express today.

**The proposal, with its DDL, isolated permission test and rollback, is §5a of that file.** The
column is the small half and can be applied inert — nullable, read as "every day", which is
today's behaviour. What needs deciding is not the column.

⚠️ **SUPERSEDED 8 Nov: A COLUMN CANNOT KEEP THE RULE BELOW.** One `days` value on the goal says
what the schedule IS, and the mark row judges thirty-one days of what it WAS — so the answer that
follows rules the column out. The replacement is a history table, one row per change, in
`docs/2026-11-08-chronicle-weekdays.DRAFT.sql`, and its client half is written and tested in
`src/chronicle/weekdays.ts`. Both unapplied and unwired; see §16b and §16c for what is left.

✅ **ANSWERED: a schedule change affects future occurrences, not past completion history.** So
`days` is read FORWARD only — the windows already behind you keep the verdict they were given
under the schedule in force at the time, and a goal that becomes Tuesdays-only today does not
retroactively un-miss last Wednesday or re-miss last Tuesday. That is the stronger of the two
readings and it rules out the cheap implementation, which is to filter every window by today's
mask: a streak is thirty-one windows of history and filtering it is exactly the rewrite this
answer forbids. The honest shape is that the mask carries the date it took effect, so a window is
judged by the mask that was in force when it closed.

⚠️ **What a Monday means to a Tuesday goal** is the other half, and getting it wrong is
destructive in the one way the brief rules out. `late()` and `pastIn()` read "the window closed unfinished";
with a mask they must read "the window closed unfinished **and it was one of yours**". The wrong
reading turns one goal into six overdue rows a week — and rewrites the streak history of
something somebody has actually been keeping, silently, the moment the column arrives. So the
client half is not a follow-on patch; it is the part that has to be right first.

**Cost of waiting:** weekday goals get written as daily ones and read as missed four days in five,
which is what the seed's own "Swim on Tuesdays · EVERY DAY" row has been demonstrating.

### 14b. ✅ A dated note with no sitting — answered: private, exported, never shared

Asked for as "writing a note must not require starting a timer". Today every journal entry hangs
off a `chronicle_entries` row, and `chronicle_note_add` checking that row's owner **is** the
security model for a deny-all table. A note with no sitting has no owner to check, so this is a
schema change however small the UI is.

The schema is the easy part (a nullable `entry` with an `owner` and a `day`, or a second table).
The decision is what a note that is not about a sitting IS, because three readers would have to
be told:

- **the day log** — does a note appear as a row in a list whose every other row is a span with a
  length? The design doc already refused this for ratings and built `chronicle_moments` instead,
  precisely so nothing fabricated could get into the totals;
- **the export** — a new top-level list, and `chronicle_import`'s add-never-replace rule applied
  to it;
- **`chronicle_friends_log`** — which carries **no note at all** today, because the profile card
  promises that. A standalone note is more personal than a sitting's note, not less, so the
  default has to be that it never crosses, and that needs saying rather than inheriting.

✅ **ANSWERED: private by default, in the export, never automatically on anybody's timeline.**
That settles all three readers — and `chronicle_notes` turns out to already carry
`owner uuid not null`, so ownership is a column rather than something derived from the entry and
the change is two `alter table`s. See §3 of `docs/2026-11-07-chronicle-recorded-once.md`, which
also says why "`chronicle_friends_log` happens to carry no note" needs a TEST rather than a
sentence. **Not applied.**

**What is left:** the build, plus §15a — a note with no sitting has no length, and the day log
draws spans.

**And the pain is smaller than it was** as of this pass: ✎ Note on the running header opens the
journal on the sitting you are in without stopping it, and the journal is drawn first inside that
dialog. "I had an idea" at a bus stop with no timer running still has nowhere to go.

### 14c. ✅ Which module owns "what I did today" — answered: Chronicle owns the session

The brief said to reuse the Circuit's exercise and session definitions for a workout flow. Having
read both: **the Circuit has the exercise definitions and no session, and Chronicle has the whole
session and no exercise library.**

|                      | Circuit                                                    | Chronicle                                                                  |
| -------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| a named thing you do | `Exercise` — name, unit, points multiplier, grid position  | `Activity` — name, category, colour, metric, per-sitting target            |
| how it is recorded   | `DayLog` → `LogEntry {eid, val}`, typed into a number grid | a sitting with a start, an end, an amount, a rating, a journal and a photo |
| a timer              | none                                                       | the whole stopwatch, surviving reload and tab close                        |
| who sees it          | shared, scored, other people's columns — 707 logs          | one person's own record, private by default                                |

So "reuse the Circuit's exercises" means deciding which of the two owns the day, which is
**decision 3 from the design doc's §2, still open**: _"should the Circuit sit on chronicle now?"_

- ~~**Chronicle keeps its own activities** and the Circuit's per-exercise breakdown stays a
  separate record of the same hour.~~ Not chosen.
- ✅ **CHOSEN: Chronicle reads Circuit exercises.** One gesture logs both, and the points grid
  gets a timer.

⚠️ **AND THE OBJECTION TO IT IS WHAT THE MODEL HAS TO ANSWER**, so it is kept here rather than
struck out: this gives two tables an opinion about the same minutes, which is the "one home for a
thing" rule in CLAUDE.md §5 pointed at data. The answer is §2a of
`docs/2026-11-07-chronicle-recorded-once.md` — a single `chronicle_sets` row is canonical for a
quantity of one exercise on one day, whichever interface typed it, with `entry` nullable so a set
from the grid and a set from the timer are the same row and not two that have to agree. A sitting
with sets has no separately writable amount, and the tally reads set rows with no sitting through
one `entry is null` predicate in one place. **The proposal is not applied.**

**What is left:** the build, in the three inert steps of §2f — and the two things it surfaced,
§15b and §15c.

---

## 15. What the Chronicle proposals turned up (2026-11-07)

Four smaller choices, each surfaced by writing the models in §14's answers down properly. None
blocks the other work; each is the kind that is cheap now and expensive once there are rows.

### 15a. A note with no sitting, in a list whose every row has a length

The day log draws spans. A standalone note has no start, no end and no duration, which is
precisely why `chronicle_moments` exists as a second list rather than as rows in the first one —
so nothing fabricated could reach the totals.

A note is the same shape of problem with a different answer available: it genuinely belongs to
the day, and a reader skimming the day wants it in the middle of what they were doing, not in a
separate panel. The two honest options are **a row in the log with a time and no length** (which
means the log's own renderer learns a third row type, after the sitting and the moment) or **a
fold of its own above the log**. Not deciding it means the schema can land and nothing can draw
it.

✅ **ANSWERED BY EVAN, 8 Nov 2026:** _"Standalone private notes may appear as moment rows in the Day
log, with a genuine timestamp and no duration. Don't invent a time where only a date is known."_
So the log learns a third row type, and it adds nothing to any total. **The second sentence is a
real constraint, not a restatement:** a day note carries the moment it was WRITTEN and the day it
is ABOUT, and those differ whenever somebody writes about yesterday, or a file puts one back. Only
a note written during the day it is about has a time on that day; any other is drawn with the
date it was written and no clock time, rather than placed at a time the record does not hold.

### 15b. An exercise is a blob, so a set pointing at one has no foreign key

`circuit_people.exercises` is a jsonb array, so `chronicle_sets.exercise_id` cannot be a
reference and nothing stops an exercise being deleted out from under its sets. Today that would
render as "something" in the feed — `chronicle_moments` already has that fallback — and the sets
would count toward their mapped goal for ever with no name on screen.

Three answers, in increasing cost: leave it and let a deleted exercise read as "something";
**capture the name on the set at write time**, which makes the feed honest and the Circuit grid
unable to show it; or lift exercises out of the blob into a table, which is a Circuit migration
and a much larger thing than the workout work itself.

✅ **ANSWERED BY EVAN, 8 Nov 2026:** _"Exercise records retain stable exercise identity plus a
snapshot of the name when recorded. Deleting an exercise definition must not destroy historical
records. Never reconnect exercises by matching names."_ That is the middle answer: `exercise_id`
stays the identity, the name is copied onto the set when it is written, and a set whose exercise
has gone reads by that copy. **The last sentence rules out a tempting repair:** an exercise deleted
and re-created with the same name is a different exercise, and its old sets stay attached to the
old id under the old name rather than being folded into the new one.

### 15c. Moving a sitting to another activity does not move its sets

`chronicle_entry_move` exists because pressing Start on the wrong thing is the likeliest mistake
a stopwatch allows. With sets, moving a Gym sitting to Drawing takes its minutes to Drawing and
leaves 12 Quad Curl where they were — which is **correct**, because the exercise is still the
exercise and the Circuit grid must not lose them.

It is also the kind of correct that looks like a bug: a goal's number moves and the Circuit's
does not. The question is whether the move dialog says so, offers to take the sets too, or
refuses to move a sitting that has them. The first is cheapest and the third is the only one that
cannot surprise anybody.

✅ **ANSWERED BY EVAN, 8 Nov 2026:** _"Moving a sitting between activities does not change which
exercises its sets represent. Explain that consequence in the move UI. Editing its start across a
date boundary must update associated set dates atomically, keeping feeds and tallies consistent
without duplicates."_ So the first option, plus the case §16e added: the move dialog says the
sets stay with their exercise, and a start edited across midnight moves the sets' day in the same
statement as the sitting — one function, one transaction, so no reader can see the two disagree,
and the set rows are updated in place rather than re-inserted, so nothing can count twice.

### 15d. Is `circuit_logs` ever retired?

The release plan in `docs/2026-11-07-chronicle-recorded-once.md` §2f deliberately stops short of
dropping it: the table holds rows for `circuit_people` that belong to no login, and those keep
working through the old path. So the end state has sets as canonical for everybody with an
account and `circuit_logs` still canonical for everybody without one.

That is a stable place to stop and it is two answers to one question, which this project usually
treats as a defect. Worth deciding now whether the unclaimed people are expected to be claimed
eventually — in which case the split is temporary and fine — or never, in which case the split is
the design and should be written down as such rather than left looking unfinished.

✅ **ANSWERED BY EVAN, 8 Nov 2026:** _"Account-linked people may use canonical sets while unclaimed
people retain circuit_logs. Develop the model locally, but keep account-claim migration separately
reviewable: verified ownership/claim permissions, idempotent operation, preservation of legacy data
and a recovery plan. Do not invent claiming access or delete legacy records. Park claim-dependent
work if those requirements remain unresolved."_ The split is the design. **Claiming is the part
that is parked unless its four requirements can be met from what exists**: who may claim a
`circuit_people` row is not something this project has decided (§3 is still open — no family
account is linked to a real person), so a claim function would be inventing that permission. The
sets model is built without it; the migration that moves a claimed person's rows is written up
separately, as its own reviewable item, and is not a step any other release depends on.

---

## 16. Chronicle, the continuous pass (2026-11-08)

Concrete recommendations, each parked on its own so the frontend work around it keeps moving.
**Nothing in this section has been applied to any database**, and none of it blocks the four
draft PRs (#33 → #36 → #37 → #38), which are frontend only.

### 16a. Real signed-in checks need one line in a workflow — may I add it?

This machine has no Docker and no Postgres, so there is no local Supabase to test against, and
the brief rules out writing fixtures into production. **But CI already has the environment:** the
`db guards` job runs `supabase start` and `supabase db reset` — a throwaway database built from
these migrations and the seed, with members in it — and then runs exactly one SQL file,
`supabase/tests/visibility-guards.sql`, through psql.

**Recommendation:** add one step to `db-guards.yml` that runs `supabase/tests/chronicle-*.sql`
the same way. That gives the start → switch → note → amount → stop flow a real run, as a
simulated member against the real functions, on every push, without a credential or a byte of
production. It is a workflow change, which the brief reserves for you; until then the evidence
for everything server-side stays "mocked".

**Cost of waiting:** none of the four drafts gains real signed-in evidence before you press the
buttons yourself — the test steps in #33's description are still the only path to it.

✅ **UPDATE 8 Nov — THE TEST EXISTS AND HAS RUN, so this is now a one-line ask.**
`supabase/tests/chronicle-daily-flow.sql` (#51, independent, based on `main`) acts as a seeded
member on the real functions: start, switch, a mis-press, a note on each sitting, a count written
twice, the read-back, a goal counting it once, stop — and a second member refused at every door.
It ran five times in the `db guards` job's throwaway database, through a scratch branch whose copy
of the one file that job runs included this one, so **no workflow file changed**: clean twice,
"holds · 0 failures"; with an additive count writer, exactly the three count checks failed; with a
writer that skipped the owner check, exactly the two security checks failed. What is left is the
step that makes it run on every push:

```sh
          psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/visibility-guards.sql
          psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/chronicle-daily-flow.sql   # the new line
```

— the second line added inside the existing "Run the visibility guards" step, because `DB_URL`
is a shell variable that step works out for itself; a separate step would not have it. And `chronicle/ci-probe-flow`
is scratch, never to be merged — yours to approve deleting.

✅ **DONE 8 Nov — approved as a narrowly scoped change.** #67, stacked on #51 because it runs the
file #51 adds: the one line inside the existing step, the step renamed to say so, and the header
line. Its own `db guards` run used the workflow at that commit and printed both verdicts in one
job — `all visibility guards hold · 0`, then `the chronicle daily flow holds · 0`. The failing
direction was shown before it existed, by the scratch runs above: the same `psql -v
ON_ERROR_STOP=1 -f` on this file failed the job when the test raised.

### 16b. A weekday schedule edited today — does it take effect today or tomorrow?

Your rule settles every CLOSED day: they keep the schedule they were judged under. Today is the
one day it does not reach, because today's window is still open.

- **Today (recommended).** "From today I swim on Tuesdays", said on a Tuesday, makes today due —
  which is what the sentence means. The cost: a goal finished this morning under "every day" and
  then changed to exclude today stops counting today, so its streak may drop by one.
- **Tomorrow.** Today keeps the old schedule whatever happens; nothing that already happened
  today can be re-judged. The cost: the Tuesday example above does nothing until next week.

The client half (`weekdays.ts`) is indifferent — it judges each day by the entry in force — so
this is decided entirely by the date the form sends. The draft writer refuses anything before
UTC's yesterday, which permits either.

### 16c. A goal CREATED as "Tuesdays" — what does it say about the days before it existed?

The mark row looks back 31 days whether or not the goal existed then; today a new daily goal
that counts an activity shows those days as missed — `streakAsks` asks about every window back to
31 regardless of when the goal was made. A Tuesday goal given its schedule from today would be judged "every day"
for the thirty days before it, and show twenty-six misses for Mondays it never asked about.

**Recommendation:** at creation only, the form writes the schedule from the earliest date there
is, so the goal's first schedule is its schedule for all of the past. That is not a rewrite of
history — there is none before the goal — but it does mean the draft writer must allow one
backdated row in exactly that case (a goal with no schedule rows yet, created today), and that
exception is the kind that wants deciding rather than discovering.

✅ **ANSWERED 8 Nov, for 16b and 16c together — and the answer differs from what I recommended in
two places, so those two are held rather than built.** Your words: _"Weekday schedule edits take
effect today for the current and future occurrences, but must not rewrite earlier history or erase
a completion already recorded today. New goals must not create missed occurrences before their
creation date."_

- **Agreed, and already how `weekdays.ts` works:** an edit takes effect today; every earlier day
  keeps the schedule it was judged under, because the schedule is a history and `maskOn` reads the
  entry in force on each day.
- **Different — today's completion.** My "today" accepted a cost: a goal finished this morning and
  then edited to exclude today "stops counting today, so its streak may drop by one", because
  `scheduledMarks` turns a met off-day into `off`. Your rule forbids exactly that. See 16f.
- **Different — before creation.** My "yes" only stopped OFF-days before creation reading as
  misses, by back-dating the first schedule row; a SCHEDULED day before creation would still have
  been a miss, as it is for every new daily goal today (the 31-day row asks about every window back
  to 31 regardless of when the goal was made). Your rule removes every miss before creation, for
  every goal, which is better — and it makes the back-dated row and the draft writer's exception for
  it unnecessary. See 16g.

### 16d. The stacked drafts only get one of the four CI checks

`lint`, `test` and `build` run on pull requests **to `main`** only; `db guards` runs on every push.
So #36, #37 and #38 — based on each other so each diff is one commit — have had `db guards` in CI
and lint, typecheck, tests and build **locally, at each exact head**. The full set runs on each as
it is retargeted to `main`. Nothing to decide unless you would rather they targeted `main` now,
which would show #33's commits again inside every one of them.

### 16e. Recommendations for §15, so they can be answered with a yes

✅ **ALL FOUR ANSWERED 8 Nov 2026** — each answer is written under its own question in §15a–d, in
Evan's words. 15a and 15b are as recommended; 15c is as recommended, with "atomically" and "without
duplicates" made explicit; 15d is as recommended, with the claim itself parked behind four
requirements.

- **15a, where a standalone note goes:** a row in the day log with a time and **no length**,
  drawn like a moment (the rating rows already are) — not a fold. A note belongs to the day,
  and the Journal half (#37) is where it would also be listed beside every other note — which
  `journalRows` will need teaching, since today it only reads notes that hang off a sitting.
- **15b, exercise identity:** keep `exercise_id` (the blob's ids are stable — `Exercise.id`) and
  **capture the name on the set when it is written**, so a deleted exercise still reads by name.
  Lifting exercises out of the blob is a Circuit migration and not worth it for this alone.
- **15c, moving a sitting:** the move dialog **says so** — "the 12 Quad Curl stay with Quad Curl"
  — rather than refusing or offering to move them. And a related case surfaced since: editing a
  sitting's START across midnight must move its sets' day in the SAME call, because the day a set
  counts for is a local date the client computes, and two writes would leave a window where the
  Circuit grid and the sitting disagree about which day the reps were. The recorded-once proposal
  stored that day as "carried rather than derived"; for a set that has a sitting it should follow
  the sitting.
- **15d, `circuit_logs`:** treat the split as **the design**, and say so in the migration: sets
  are canonical for a person with an account, `circuit_logs` stays canonical for an unclaimed one.
  Claiming a person migrates their rows at that moment, in the claim function — one path, at the
  one point the answer changes.

### 16f. A day that was met, under a schedule that now calls it off — met, or off?

Your rule says an edit must not erase a completion already recorded today. Two ways to keep that,
which differ on every OTHER day too:

- **A met day is met, whatever the schedule says (recommended).** One rule with no special day:
  today's finished goal stays finished and keeps counting toward the streak after an edit, and so
  does an extra swim on a Wednesday for a Tuesdays goal. Nothing that was done is ever drawn as
  "off". The cost: a streak can include days the schedule did not ask for.
- **A met off-day is shown as done but skipped by the streak, like an off day.** The streak stays
  strictly about the schedule. The cost: today's completion stops counting toward the streak after
  the edit, which may be what you meant by "erase".

`scheduledMarks` changes by one line either way. Nothing is built until you choose.

✅ **ANSWERED BY EVAN, 8 Nov 2026 — the first option:** _"Keep earned completions and their streak
credit when a schedule edit makes a completed day an off-day. Never erase earned history through a
scheduling change."_ So a met day is drawn met and counts toward the streak whatever the schedule
now says about it. **How it is built:** the rule is "a met day is met", with no special case for
the day of the edit — because the only day an edit can reach is today (every earlier day keeps the
schedule it was judged under), and a rule with a special case for today would be one that changes
its answer at midnight. **One consequence to know about:** the same rule means an extra swim on a
Wednesday, for a goal that has always been Tuesdays, also counts toward the streak. Nothing
was erased there, so the decision does not forbid it — but it does not ask for it either. It is
queued in the integration queue as a yes/no rather than decided here.

### 16g. A day before a goal existed that the record shows as met — met, or blank?

Removing misses before creation needs the goal's creation date in the room (`chronicle_goals_mine`
does not send `created_at` today — a reader change, the marks reader could carry it). The open half
is the days the RECORD answers for: you drew yesterday, and today you make "draw every day".

- **Blank (recommended).** The goal did not exist, so it neither met nor missed; the row starts on
  the creation day and so does the streak. It reads your "don't invent historical successes" the
  strict way.
- **Met.** It is a true fact about the record, and it is what the 31-day row shows today. The cost:
  a goal made this morning can open with a ten-day streak.

This changes what every NEW goal looks like on the 31-day row, weekdays or not, so it can ship
before weekdays do.

✅ **ANSWERED BY EVAN, 8 Nov 2026 — the first option:** _"Periods before a goal's creation are not
applicable—neither successes nor misses. Older activity records remain intact, but don't
manufacture a retroactive goal streak."_ So a window that ended before the goal's creation day is
drawn as neither met nor missed, and a streak cannot reach back past it. The window that CONTAINS
the creation day is judged normally, because the goal existed during it: a weekly goal made on a
Wednesday is asked about that whole week. **What it needs:** the goals reader has to send
`created_at`, which it does not today, so this rides in the weekday draft's reader change. Until
that is applied the room has no creation date and draws every window as it does today — the
same answer it gives now, not a new wrong one.

---

## 17. A repeating goal ticked by hand never resets — found 8 Nov 2026

**This is a live defect, not a proposal for something new**, and it is the first example in the
brief Chronicle was rebuilt from: _"Floss every day: simple check-off."_

`chronicle_goals` keeps one `done_at` and one `progress` per goal. A one-off goal has one window,
so that is right. A **repeating** goal moved by hand — a tick-box, or a count moved with − and + —
keeps the same flag and the same count in every window after the first. "Floss every day", ticked
once, reads ticked on every later day; "Stretch 20 minutes a day" starts day two at yesterday's
total. Goals the **record** answers for are unaffected, because the tally is asked per window.

**Evidence:** read from `chronicle_goal_progress` and from `finished()` in goal.ts, and shown in
the preview double, which keeps the same single flag: a new daily tick-box ticked on Today was
already ticked on Tomorrow. **Not exercised against production**, by instruction. The workaround
today is to untick and re-tick each day — which still shows the goal as done every morning.

**The fix is written and tested, and not applied:** one row per goal per window,
`docs/2026-11-08-chronicle-repeat-marks.DRAFT.sql`, with its client half in
`src/chronicle/marks.ts` (9 tests; four perturbations, one of them reproducing today's behaviour
exactly, each turned some red). It also makes a streak POSSIBLE for a repeating tick-box, which has never had the history
for one — the room does not draw that row yet.

### 17a. Approve the per-window marks table?

**Recommendation: yes, before anything else on the Chronicle list.** It is the difference between
the daily check-off working and working once. Three inert steps, each revertible on its own.

### 17b. What to do with the repeating goals that already carry a tick or a count

Nothing is deleted either way. **Recommendation:** copy a repeating goal's existing `done_at`
into a mark for the window that contains it — a true fact, it was done then — and leave its
`progress` on the row, unread, because nothing records which window a hand-moved count belonged
to and assigning one would invent a history.

### 17c. Hide "every day" on tick-box goals until 17a lands?

It would stop new goals being made that work once. **Recommendation: no** — it would hide what
the existing ones are, and it is a change to undo the day the fix ships. Better to ship 17a.

✅ **UPDATE 8 Nov — 17a approved for implementation and local testing, and done; applying it is
the next approval (17d).** Built on `chronicle/marks-wired`, draft PR #73, stacked on the frontend
tip (#43):

- **The draft is runnable**, in three steps that are each inert alone: the table, writer, reader and
  the export/import carrying `marks` (`docs/2026-11-08-chronicle-repeat-marks.DRAFT.sql`); the room
  (#73's frontend commit); and the profile reader
  (`docs/2026-11-08-chronicle-repeat-marks-profile.DRAFT.sql`), which must land after the room or
  every repeating goal on every profile would read ○.
- **The window is keyed by goal, scope and local date, and carries its two instants**, so the
  server can tell which mark is current without knowing anybody's zone, and refuses a window that
  has not begun.
- **Evidence:** `supabase/tests/chronicle-repeat-marks.sql`, as a seeded member against the real
  functions in CI's throwaway database, with the drafts applied: clean twice; seven faults put in,
  each named by its own check; and the standing visibility guards, the daily flow and the
  export/import round trip all still hold with the drafts in place. In the preview double, desktop
  and 375: Floss unticked today though its row says done, ticked for one day only, "opens tomorrow"
  on the Tomorrow tab.

**17b, done differently from the recommendation above — and the reason is your own rule.** I
proposed copying the row's `done_at` into a mark for the window containing it. The server cannot
place it honestly: the window is local, and an 8pm tick in California is the next day in UTC. So
nothing is copied. The reader hands the row's `done_at` to the room as `legacy`, and the room lights
the one local window containing it; a mark, once there is one, wins. Evidence preserved, placed
where it is true, nothing written on anybody's behalf, nothing invented. The row's `progress` is
still not read for a repeating goal. One visible consequence: a profile cannot place the old tick
either, so a goal ticked under the old room reads ○ to friends for the rest of that one window.

**17c is moot** once 17d is done.

**One behaviour to know about:** the Tomorrow tab no longer ticks a repeating goal. It shows
tomorrow's own window, which has not begun, so the box and ± are disabled and say "opens tomorrow".
Before, ticking it there ticked the one shared flag — today's too.

### 17d. Approve applying step 1 to production?

**Recommendation: yes, then deploy the room, then step 3.** In that order each step is inert alone,
and the rollback for each is written in its file. Two things to know first:

- **The substitutions into `chronicle_export` and `chronicle_import` were matched against CI's
  database**, which is built from the schema baseline, not from production. The migration raises
  if any substitution does not match exactly once, so a production function that has moved on stops
  it rather than being half-patched — but it is worth one read-only look at production's text
  (`pg_get_functiondef`) before applying, which I have not done, by instruction.
- **The room must not ship before step 1.** Until the table exists, every tick on a repeating goal
  would come back refused.

---

## 18. A note with no session — built as a draft (2026-11-08)

§14b's three rules were settled, so the build went ahead as a draft: #76, with
`docs/2026-11-08-chronicle-day-notes.DRAFT.sql` and `supabase/tests/chronicle-day-notes.sql`.
**Nothing is applied.** The room's door is the Journal: a box at the top, day notes listed beside
session notes, and ✎ Note with nothing running opening that box. The test asks "never on anybody's
timeline" two ways: as a census of every function that names the table, and as a friend reading
a member who is sharing a session. The test first insists the friend's readers did return that
session, so an empty answer cannot pass for privacy.

### 18a. Approve applying the day-notes draft?

**Recommendation: yes, after #73's step 1 or before it — the order does not matter, and both have
run.** It changes a live table: `entry` becomes nullable, and a column and a CHECK are added. Every
existing row satisfies the CHECK. The rollback is written in the file, and its last step deletes
what people wrote, so that step says to export first and ask.

### 18b. §15a is still open, and #76 does not need it

Where the **Day** log draws one of these — a row with a time and no length, or a fold of its own
— is still §15a, recommended in §16e. Until it is answered, a note with no session lives in the
Journal only, which is a complete feature on its own rather than half of one.

✅ **ANSWERED 8 Nov (§15a) and built** — #84, stacked on #76: a moment row in the Day log, with a
time only when the note was written during that day. See §19.

---

## 19. Chronicle, the evening pass of 8 Nov 2026 — what was built, and what is asked

Built under the answers recorded in §15 and §16, each as a draft PR. **Nothing is applied to any
database, merged or deployed.**

| PR  | Branch                     | On  | What                                                                         |
| --- | -------------------------- | --- | ---------------------------------------------------------------------------- |
| #83 | `chronicle/weekdays-wired` | #73 | weekdays and creation dates (§16b, §16c, §16f, §16g), with a runnable draft  |
| #84 | `chronicle/day-log-notes`  | #76 | a note with no session as a moment in the Day log (§15a), frontend only      |
| #85 | `chronicle/sets-model`     | #43 | step 1 of recorded-once (§15b, §15c, §15d), with a runnable draft            |
| —   | on #73                     | —   | daily, weekly and monthly marks asked separately, at every boundary and zone |

How they fit together, and what CI says about the combined tree, is
`docs/2026-11-08-chronicle-integration-queue.md`.

### 19a. An extra session on a day the schedule never asked about — does it count?

Your §16f answer keeps an earned completion when an edit makes its day an off day. It is built as
**"a met day is met"**, because the only day an edit can reach is today and a special case for
today would change its answer at midnight. The same rule also counts a Wednesday swim for a goal
that has always been Tuesdays.

- **Count it (recommended, as built).** One rule, and nothing done is ever drawn as off. The cost
  is that a streak can include days the schedule never asked for.
- **Do not count it.** An off day stays a short tick even when met, except a day that an edit
  turned off after it was met. The cost is a second rule that compares the schedule row's `set_at`
  with when the day was met.

### 19b. A friend's view of a weekday goal on its off day

`get_member_chronicle` counts a repeating goal as open when its current window has no mark. The
server has no zone, so it cannot tell a member's Wednesday from their Tuesday, and on a friend's
view of a profile a Tuesdays goal still reads as open on a Wednesday. The member's own room is
right.

- **Leave it (recommended for now).** The friend's count is off by one on off days, and only there.
- **Store a time zone name on each profile** so the server can work out the member's local day.
  That is a new column of personal data and a settings screen, which is your call rather than mine.

### 19c. Apply the weekday draft?

**Recommendation: yes.** Apply it in any order with the other three drafts, then deploy the room
(#83, which needs #73's room). It adds a table, a writer and two fields to the goals reader. Until
the room ships, a goal with no schedule reads exactly as today. The rollback is written in the file.
The same caveat as §17d applies: the substitutions were matched against CI's database, so a
read-only look at production's `pg_get_functiondef` first is worth one call.

### 19d. Apply the sets draft (step 1 of recorded-once)?

**Recommendation: yes, whenever convenient. Nothing reads the table yet**, so applying it changes no
number on any screen. #85's room only reads it to explain a move and to carry a moved sitting's
sets. Step 2, where the tally, the Circuit grid and the day's feed read sets, is the next build. It
changes three live readers, and each will be its own reviewable draft.

### 19e. The claim migration (§15d) is parked, and here is exactly why

§15d asks for verified ownership and claim permissions, an idempotent operation, preserved legacy
data and a recovery plan before a claimed person's `circuit_logs` move to sets. The last three can
be written. **The first does not exist:** `claim_person` lets any member of a group that contains
an unclaimed person claim that person, first come, with no check that they ARE that person. Moving
history on claim would hand somebody's whole log to whichever relative pressed the button first.

**Question: what should make a claim verified?** For example, an admin approves it, or the person
being claimed confirms it from their own account. Until that is decided, sets stay writable only
for a person `owner_user_id` already names (#85), `circuit_logs` stays canonical for everybody
else, and nothing is migrated.

✅ **ANSWERED 22 Nov (§24), and APPLIED that evening (#456, migration `circuit_claims_need_approval`).** Admin approval first. Counting the
write paths found four doors, not one: This is me, Add me with a typed name, joining with a code
when your first name matches, and an owner's own UPDATE of `owner_user_id`. The draft makes the
first three a request and refuses the fourth; only an admin's approval sets an owner. The plan,
with what CI measured and the steps to apply it, is `docs/2026-11-22-circuit-claims-plan.md`. The
claimed person confirming from their own account is a later step, and existing links are left as
they are.

### 19f. Device and signed-in checks, for whenever you are on the site

None of this can be exercised signed in from here, by instruction. Once the drafts are applied and
the room deployed:

1. Make a daily goal, tick it, then edit it to leave today out. It should stay ticked and say "not
   due today".
2. Look at the Tomorrow tab when tomorrow is an off day. The goal should not be there.
3. On yesterday's Day log, press ✎ Note and write something. Yesterday's log should then show it
   with "written <today>" and no time.
4. On a phone: the seven day toggles and the note row's ✎.
5. Link an exercise in an activity's editor; start that activity; count a few sets; Undo one. Then
   open the Circuit: the cell should say how much came from sessions, and typing a total below it
   should be refused, saying so.
6. With sets counted on a sitting, change its activity in its editor: the move sentence should say
   the sets stay with their exercises. (Until the counter could write sets this had no device check.)
7. On a sitting with counted sets, Account → ⬇ Save a copy, then ✕ one set in the sitting's editor,
   then ⬆ Put one back with that file. The set should stay out, the sitting's count should not move,
   and the toast should not claim the file added anything it did not.
8. On a Circuit cell that holds sessions, tap "change them there". Chronicle should open on that
   day's log, not today's. Then type a total into the cell and wait for "Saved ✓": the line saying
   how much came from sessions should still be there.
9. On a phone, open a past day in the Circuit log that has a workout saved. The date row should
   wrap, with "Saved ✓" whole on the second line rather than cut off at the edge.
10. On a Circuit day with a photo, type one number, then clear every number. The day and its photo
    should still be there. (Before this, the board forgot the photo after one typed save, and
    clearing then deleted the day, with its comments.)
11. Open the Circuit, follow a cell's "change them there", take a set back in Chronicle, and come
    back to the Circuit. The cell should show the new total without a reload, and typing into it
    should save the first time (§20b). Try it once with the canvas on, where the Circuit stays
    mounted, and once with it off.

The preview now has a stand-in for the signed-in Circuit board (`src/dev/circuitPreview.ts`), and
8–10 were driven there first. It shares Chronicle's preview store and runs the real adapter, so it
is evidence about the frontend; it is not a session, and the server's half is the SQL tests.

### 19g. Sets, step 2: three questions before anything reads them

Step 2 is where the numbers people see start reading sets:

- a sitting's count, and the goals that count it;
- the Circuit grid;
- the day's workout line.

Writing it down properly turned up three things the recorded-once proposal assumes without
saying. Each changes what a number on screen means, so **step 2 is parked on these and nothing
else**. Step 1 (#85) does not depend on them.

1. **Units.** A set carries its exercise's unit (reps, min, sec, mi, km, hr), and a sitting's
   count carries its activity's one metric. "12 Quad Curl + 30 sec Plank" is not a number of
   anything, so which sets add up to a sitting's count, and to a goal counting it?
   **Recommendation:** an exercise can only be linked to an activity whose metric is its own
   unit. Plank does not link to Gym, and it still counts in the Circuit, where points use `mult`.
2. **A grid cell is a day's total; sets are separate entries.** For a person with an account,
   when they type 20 into Quad Curl's cell and 12 came from a Chronicle sitting, what is written?
   **Recommendation:** one set with no sitting, holding the difference (8). A cell can never be
   set below what sittings counted on that day; lowering that part is done by editing the
   sitting. Nothing typed in the grid deletes a sitting's sets.
3. **The logs an already-linked person has.** Until those `circuit_logs` rows become sets, the
   grid would show a day's legacy total and its sets side by side for the same exercise.
   **Recommendation:** for a person `owner_user_id` already names, run step 3 of the proposal
   before the grid reads sets: one set per `{eid, val}`, and `circuit_logs.entries` frozen rather
   than dropped. It is a migration of existing records, so it would be its own reviewable draft
   with a dry-run count, and applying it would be its own approval. It is NOT the claim migration
   in §19e. Nobody becomes linked by it, and an unclaimed person's logs stay exactly where they
   are.

✅ **ANSWERED BY EVAN, 9 Nov 2026 — all three, with rules.** Evan's words, then what each means for
the build. Approved for implementation and isolated testing only; nothing here is approval to
apply anything to production.

1. _"UNITS: YES. Link exercises to activities only when their actual normalized units match.
   Don't infer compatibility from names or mix seconds with reps. Preserve unmapped legacy
   records; queue ambiguous mappings instead of guessing."_
   - One normalisation table, in SQL and in TypeScript, kept in step by a test. An exercise's unit
     and an activity's metric each map to a canonical unit or to nothing.
   - A link needs both to map and to agree. "Nothing" never matches anything: an exercise in
     `other`, or an activity counting "laps", is listed as **needs a decision** rather than linked.
   - Names never take part, and an unlinked exercise's records stay exactly where they are.
   - The check runs at write AND at read, because either side's unit can change after linking.
2. _"GRID EDITS: YES, WITH THESE RULES. If sessions contribute 12 and I enter 20, store an
   editable manual contribution of 8. Saving 20 again must still total 20—not 28. Later sessions
   add normally; don't keep adjusting the manual contribution to hold the total at 20. Reject
   totals below the session contribution with a clear explanation and a discoverable way to
   correct the underlying sessions. Don't silently clamp the number, delete sessions or overwrite
   their recorded amounts. Enforce permissions and concurrent-update correctness on the server
   too."_
   - A cell is written as a TOTAL. The server works out `manual = total − sessions` against the
     sessions as they stand, and stores the manual part.
   - A second save of the same total writes the same manual part, so the total stays 20.
   - A later session adds to the total; the manual part is untouched until the cell is typed
     into again.
   - A total below the sessions is refused, naming the session amount, with a link to that day
     in Chronicle.
   - The client sends what it SAW (sessions and manual). If either has moved, the save is refused
     and the cell shows the new figures, rather than guessing which of two meanings "20" had.
3. _"EXISTING LOGS: YES TO A SEPARATE CONVERSION DRAFT. … Preserve originals and stable source
   identifiers. Re-running conversion must not duplicate records. Reconcile amounts by person,
   exercise, day and unit. Preserve date-only records without inventing times; report records
   that cannot be converted rather than dropping them. Keep the existing reader until conversion
   is validated, then switch without missing or double-counting records. Freezing legacy writes
   belongs to that coordinated future cutover—not an independent production change now."_
   - Its own branch and its own draft.
   - Each set made from a log carries the log's id and the entry's position as its source. A
     unique key on that source makes a re-run add nothing.
   - Duplicate rows for one person and day are summed per exercise and reported.
   - `__total__` entries, exercises no longer on the person's list, and units that do not
     normalise are reported, never dropped.
   - The grid reads the legacy log until a person is marked converted, in the same transaction
     as their conversion. After that it reads sets only, so there is no window in which a day is
     read twice or not at all.
   - Nothing freezes or deletes legacy writes.

**Built on 9 Nov, as three follow-on branches from the integration boundary, none applied:**

- `chronicle/sets-links`: links (1).
  - A unit table kept identical in SQL and TypeScript.
  - Counted sets written through into their sitting's amount, so no reader of an amount changed.
  - Goals adding the grid's typed part by local day.
  - The counter's sets mode, and the activity editor's "From the Circuit" row.
- `chronicle/sets-grid`: cells (2).
  - circuit_session_sums, behind the Circuit's own see rule.
  - circuit_cell_set storing total − sessions under a lock every set writer shares, with stale and
    below-sessions saves refused.
  - The board showing totals.
  - A cell saying "12 from Chronicle sessions · change them there".
- `chronicle/sets-conversion`: the separate conversion proposal (3), and the switch every reader
  makes at its marker.

---

## 20. Chronicle — every open question, in one place (9 Nov 2026)

✅ **RELEASED 9 Nov:** 17d, 18a, 19c, 19d and 20c are applied to production and the room is deployed
(#101), following `docs/2026-11-09-chronicle-release-plan.md`, which records each step's checks.
§19f's device checks are the part only a signed-in phone can make.

✅ **ALL ANSWERED 9 Nov, as recommended.** Evan's words: "These answers are NOT approval to apply
anything to production." Applying 17d, 18a, 19c, 19d and 20c is one release, approved as one
step against `docs/2026-11-09-chronicle-release-plan.md`. Each row's own section holds the
reasoning.

| §   | Question                                                                       | Answer                                                                              |
| --- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 17d | Apply the per-window marks draft (step 1)?                                     | Yes, as part of the release plan                                                    |
| 18a | Apply the day-notes draft?                                                     | Yes, as part of the release plan                                                    |
| 19a | Does an extra session on a day the schedule never asked about count?           | Yes, as built                                                                       |
| 19b | A friend's view of a Tuesdays goal on a Wednesday: leave it, or store a zone?  | Leave it. No stored time zone                                                       |
| 19c | Apply the weekday draft?                                                       | Yes, as part of the release plan                                                    |
| 19d | Apply the sets draft (step 1)?                                                 | Yes, as part of the release plan                                                    |
| 19e | What makes claiming a Circuit person verified?                                 | An admin approves it. Applied 22 Nov (#456); the confirming step comes later        |
| 20a | A set counted in Chronicle shows in that person's Circuit column. OK?          | Yes: the number only; the session's details stay private                            |
| 20b | The board does not see Chronicle's sets until it reloads. Realtime, or reload? | Reload the board when the Circuit opens again; no realtime. Built as a draft (#100) |
| 20c | Apply the links draft, then the grid draft?                                    | Yes, after 19d, links then grid, as part of the release plan                        |
| 20d | The conversion: when, and with which freeze?                                   | No conversion until Evan picks a cutover date                                       |

✅ **20e, answered 9 Nov: keep it as built.** A restore leaves out a converted person's sets with no
sitting. The question was what to do after a converted cell is retyped: restoring an older file put
the replaced sets back beside the new manual part, and a cell converted at 10, retyped to 25 and
restored read 35. It only acts on a converted person, so like the rest of the conversion it waits
for the 20d cutover.

Device and signed-in checks are §19f, and grow with each build.

---

## 21. What the stand-in audit found on the server side (10 Nov 2026)

The overnight audit read every Chronicle writer and reader beside the function production runs.
Production's text came from CI's database: main's baseline plus the release's seven migrations. Its
26 release functions matched production's own fingerprints. The stand-in drift is fixed on its own
draft. These three are about the SERVER, so none is built: each needs production SQL or a
production read.

| §   | Question                                                                                                                                                                                                                                                                                  | Recommendation                                                                                                                                       | Blocks                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| 21a | The day's workout line rounds every number to a whole one. `chronicle_moments` prints with `to_char(v, 'FM999999990.##')`, and `.##` is not a digit pattern. Measured in CI: 12.5 prints "13" and 0.25 prints "0", so a 3.5-mile walk reads "4 mi". Fix it?                               | Yes, as a small migration printing `rtrim(to_char(v, 'FM999999990.99'), '.')`, tested in CI first. It changes no stored data                         | nothing                        |
| 21b | `chronicle_entry_amount` refuses a negative amount, which the release's floor check started doing, and the message reads "this sitting's sets count <NULL> — change those to go lower". Nothing in the room sends a negative (the editor sends none, and the counter stops at 0). Fix it? | Yes, with 21a: a negative is "no amount" again, as it was before the release, and the message names 0 rather than NULL                               | nothing                        |
| 21c | CI builds its database from the 4 Nov baseline dump and never runs the migration files (`[db.migrations]` is off on purpose). So nothing applied since, including this release, is in the database `db guards` tests. Regenerate the baseline?                                            | Yes. `supabase/baseline/README.md` has the four steps. Its first, `supabase db dump --linked`, reads production, so it is yours to run or to approve | CI testing the released schema |

The release record's line that CI "built a database from main's migrations" was wrong in the same
way. It is corrected on draft #112, and the release's conclusion stands, because its "same as
production" checks were measured against production itself.

✅ **21a AND 21b ANSWERED BY EVAN, 10 Nov 2026:** _"For 21a and 21b, write a short production fix
plan (exact SQL, checks, rollback) on a draft and stop for my approval; apply nothing."_ The plan is
`docs/2026-11-10-chronicle-21ab-fix-plan.md`, proven in CI on the dump plus the release. **Nothing is
applied** until Evan approves it. 21c is not answered.

✅ **21a AND 21b APPLIED 22 Nov 2026**, 8:01 AM EST, as `chronicle_moments_decimals` and
`chronicle_entry_amount_negative`, after Evan's yes that morning. Checks A and B matched the plan,
and a 3.5-mile walk reads "3.5 mi" on production. The record is in `supabase/migrations/`.

## 22. What the overnight layout sweep left for a decision (10 Nov 2026)

The sweep covered every Chronicle and Circuit screen it could reach through the preview stand-ins:
each half, view, fold, form and dialog, at 375 (touch), 820 (with the coarse-pointer rules applied)
and 1440 (mouse), measured with `scripts/mobile-audit.js`. That tool was first made to name a
planted 16px button and a 600px spill. Nine fixes went up as small drafts (#117, #118, #120,
#121, #122, #123, #125, #127, #128).

Three states have no stand-in, because they read Supabase directly. The pane renders them empty, so
the sweep could not reach them:

- the Circuits panel's list of circuits (only its create and join forms render, and those are clean)
- the feed's comments
- the feed's reactions

#128 was found by reading the comments code, not by measuring. Three questions are left:

| §   | Question                                                                                                                                                                                                                                                                                                                         | Recommendation                                                                                                                                                                                                                                   | Blocks  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| 22a | With a mouse, the Circuit's edit controls are under the 24px target floor (WCAG 2.5.8): an exercise's ✎ is 23×17, a column's 🗑 18×16, the Board's log-today ＋ 19×20, and the column-rename box 14px tall. They are small on purpose, so the sheet stays quiet. Touch screens are covered by #127. Raise them to 24 on desktop? | Yes, to 24 and no further: the smallest change that meets the floor, and the sheet stays compact                                                                                                                                                 | nothing |
| 22b | `.sr-only` loses to any container rule that sizes inputs, because a class plus an element beats a class alone. That is how two hidden photo pickers made a dialog scroll sideways (#117 fixes that one place). Make `.sr-only` win everywhere with `!important`?                                                                 | Yes: a visually hidden element has no business being sized by anything. It is a global utility, so it touches the Lab and the Instrument too, which is why it is asked and not done                                                              | nothing |
| 22c | Give the feed's comments and reactions, and the Circuits panel's list, a preview stand-in, the way `circuitPreview.ts` covers the board, so the pane can reach them?                                                                                                                                                             | Yes for comments and reactions: two tables, each read, added to and deleted from, plus the user id, and #128 shipped on a seeded copy only because there was none. The Circuits panel is nine server functions, so later, and only if it changes | nothing |

✅ **ANSWERED BY EVAN, 10 Nov 2026:** _"22a yes, raise them to 24px on a new draft. 22b no. 22c no,
I test live."_ 22a is built on its own draft. 22b and 22c are closed: `.sr-only` stays as it is, and
no stand-in is built for the feed's comments and reactions or the Circuits panel's list.

**Where §22 stands, 21 Nov 2026.** ⚠️ The answer above was recorded only on #137's branch, which is
waiting on 21a–b, so main still read §22 as three open questions. On 21 Nov that made 22c look
unanswered: it was built and released, and 22b was listed as parked. Corrected here when the two
records met.

- ✅ **22a DONE 10 Nov**, built the same morning as `15637e21` ("the sheet's edit controls are 24px
  with a mouse").
- **22b CLOSED 10 Nov**: `.sr-only` stays as it is.
- ⚠️ **22c was answered no, and built anyway on 21 Nov** (#444), for comments and reactions:
  `src/dev/feedSocialPreview.ts`, a double under the real `useFeedSocial`. Its first run found three
  bugs in the live feed, fixed in the same change, and those fixes do not depend on the stand-in:
  - a comment over 1000 characters **vanished**: the box had no cap and clears itself before the
    answer comes back. It is capped at the server's number now, held there by
    `scripts/comment-cap.test.mjs`.
  - one pasted link with no hyphen in it took the page **sideways**: 31px past the card at 375,
    and a 1000-character word 5,024px at 1440. Comments wrap anywhere now.
  - with a mouse at 820 the kudos chips were **23px**, under the floor. The 10 Nov sweep measured
    820 with the touch rules on, so it could not see this. They are 24 with a mouse, and 38 on
    touch as before.

  Asked on 22 Nov whether to keep it or take it out, Evan had no preference, so it stays: it is
  dev-only and the built bundle carries none of it. The Circuits panel's list has none.

- ⏸ **22d, new**, below.

### 22d. On a phone, nobody can see who gave a kudos

A kudos chip reads "🔥 2", and the names behind it ("Jordan, Samantha") live only in its `title`,
which a phone never shows (CLAUDE.md §6). Tapping the chip gives or takes back your own kudos, so
no gesture is left that shows the names. `mobileAudit` flags both chips as `wordless`; it is the
only finding left on the feed at any width.

**Recommendation:** when the comments are open, put one line above them naming who gave what:
"🔥 Jordan, Samantha · 💪 you". The 💬 button is already what a phone taps to see more, it changes
nothing a tap does today, and it costs no space while the comments are closed. **Blocks:** nothing.
It is a design call, so it is asked rather than built.

---

## 23. Chronicle — everything still open (21 Nov 2026, answered 22 Nov)

Swept against the code and `git log` rather than this file, because this file had fallen behind
(§22a above) — and, as §22 now says, against main only, which is how an answer on an unmerged
branch was missed. Everything in §14–§20 not listed here is answered and built, or answered and
released. Nothing below can move without you.

| §   | What it needs from you                                                                                                                                                                                                               | State                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| 21c | Answered yes 22 Nov. The dump needs Docker, which the machine this ran on does not have, so it stopped there as asked. It wants a machine with Docker and the linked CLI, then the README's four steps, the trigger recount included | Stopped, see §24                     |
| 19e | Answered 22 Nov: admin approval first; the claimed person confirming is a separate step, not through `claim_person`; nothing moves on an unverified claim; any production SQL is asked first                                         | Applied 22 Nov, 6:39 PM EST (#456)   |
| 20d | Answered 22 Nov: no cutover date, no conversion, no freeze. The dry-run counts are in §24                                                                                                                                            | Not converting                       |
| 19f | The signed-in device checks, which grow with each build. The PRs since carry their own phone checklists (#434, #437, #440, #441, #444, #451)                                                                                         | Only a signed-in phone can make them |

---

## 24. Evan's answers of 22 Nov 2026, and what was done with them

Every apply below followed the plan's own steps: main merged in, CI green on the exact head,
Check A on production, the guarded draft applied, Check B, the record PR released with the same
flow, and the live result asked of production as a member in a transaction that rolled back.

| What                         | Answer                                                                                                                                                                 | Done                                                                                                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 21a, 21b (#137)              | Yes, apply                                                                                                                                                             | Applied 8:01 AM EST. A 3.5-mile walk logged on 1 Oct reads "3.5 mi"; a negative amount with nothing counted is no amount again                                                                    |
| Activity refusals (#144)     | Yes, apply                                                                                                                                                             | Applied 8:30 AM EST. "an activity needs a name", "that is longer than a name — 60 characters", "that is longer than a unit — 16 characters"                                                       |
| Goal refusals (#145)         | Yes, apply                                                                                                                                                             | Applied 8:49 AM EST. Title, target, unit and note each refused in a sentence                                                                                                                      |
| Routine refusals (#146)      | Yes, apply                                                                                                                                                             | Applied 12:33 PM EST. A 99,999,999,999-minute step now saves held at 600, where it failed the save; the name is refused in words                                                                  |
| 21c, regenerate the baseline | Yes, after the applies; stop if the dump needs Docker                                                                                                                  | **Stopped.** `supabase db dump` runs `pg_dump` inside Docker, and the machine this ran on has neither the CLI nor Docker. Not worked around: a hand-rolled `pg_dump` is what lost the 24 triggers |
| 22d, who gave a kudos        | Yes, as recommended                                                                                                                                                    | Shipped in #451: a line above the open comments, and the names in each chip's accessible name                                                                                                     |
| 20d, the conversion          | **No** cutover date, no conversion, no freeze of legacy writes                                                                                                         | A read-only dry run of the draft's own rules: 9 linked people; 4 would convert cleanly, 2 would stop on 3 entries whose exercise is gone, 3 have nothing; 178 cells; 525 imported day totals kept |
| 19e, verifying a claim       | Not approval to apply. Admin approval first; the claimed person confirming is a separate step, never through `claim_person`; nobody's log moves on an unverified claim | Applied 22 Nov, 6:39 PM EST (#456): the three claim doors write a request, an owner's own UPDATE is refused, an admin's approval is the one way an owner is set. Proved in CI and live            |

---

## 25. Four-player Spades by turns — parked (26 Nov 2026)

⏸ **PARKED BY EVAN, 26 Nov 2026:** no production SQL and no `lab-move` redeploy for it. Recorded
here so it is not mistaken for forgotten, with the exact ask for the day it is wanted.

**Already built.**

- **Two friends, by turns.** Spades is a match by turns today (`src/gpu/spadesRoom.ts`, played
  through `lab-move`). In versus each friend is partnered with a computer across the table; in
  together the two friends are partners against two computers. The server keeps the hands back, so
  each friend fetches only their own.
- **Four players live, coming on the relay.** Friends on a call sitting at a live table, the relay
  dealing and playing any computers (Evan's option B, the same day), is step 6 and 6a of
  docs/2026-11-23-lab-live-tables.md. That is four friends playing together, live. It needs none of
  what is below.

**The exact ask**, if four friends should also be able to play one game across days:

- **Production SQL**, as a new migration, because `lab_matches` is two seats throughout
  (`supabase/migrations/20261115002456_lab_matches_and_results.sql`):
  - seats beyond `player_a` and `player_b` (:71–72), or a seats table;
  - `lab_matches.turn` (:79) and `lab_match_moves.by_seat` (:104) widened from `(0, 1)`;
  - a challenge to three friends, each of whom accepts, and a rule for two invitees who are not
    friends with each other;
  - results for all four: `lab_results` is a row per person already (:110), but
    `lab_match_record` writes one for `player_a` and one for `player_b` (:253);
  - the one-open-match-per-pair index, `lab_matches_one_open` (:95–97), rethought for four.
- **A `lab-move` redeploy.** `supabase/functions/lab-move/core.ts` maps a member to seat 0 or 1
  (:434), lets only seat 1 accept (:483) and hands out a hidden hand by that seat (:478). `Seat`
  (`src/lab/social/room.ts:48`, `src/lab/matches/cloud.ts:15`) and `friendTurn` (room.ts:84) would
  return 0–3. The function runs a committed bundle that `core.test.ts` checks, so this is a rebuild
  and a deploy, with the deployed source diffed against git afterwards (CLAUDE.md §2).
- **New deploy access.** Applying SQL to production and deploying an edge function both need access
  this work does not have now.

**If it keeps waiting:** nothing else is blocked. Two friends go on playing Spades by turns as they
do today, and four friends play it together on a call once step 6 lands. What waits is only four
friends playing one game over several days.

---

## 26. The party tour's liveness bound — two calls it leaves open (27 Nov 2026) — ✅ ANSWERED 28 Nov

**Already built.** No screen on a party tour waits more than 30 s (`STALL_MS`) with nobody driving
it and no Start, in any phase, between stops included: whoever decides re-sends the bus after 5 s
of quiet (`BEAT_MS`), and a page back from a reload is handed its tour by the first friend here who
holds it, the retry by the next one along. docs/2026-11-22-lab-tour.md, "The liveness bound".

### 26a. Offer Start 3.5 s after arriving instead of 1.5 s? — ✅ DECIDED: yes

**Evan, 28 Nov 2026:** "Start appears at 3.5 s." Built the same day as `START_MS` (bus.ts): a page
that has asked anybody else on the Lab for the tour is offered Start 3.5 s after it started
listening, unless a state comes first; alone on the Lab it is still 1.5 s. Measured in the verify's
random checker (600 seeds): RETURN, a returning page offered Start beside a friend holding its tour,
fell from 93 seeds to 30, and the retry's own gap from 73 to 14 (what is left has two pages ahead in
line). The question as it was put:

A rider's new page is offered Start from 1.5 s (`SYNC_MS`). When the friend first in line to hand
its tour back has crashed and not yet been swept, the retry answers it at about 3.3 s, so a press
in between starts a second, stray tour. Since the askers fix of the same day that stray press costs
a few seconds of the wrong tour on screen, until the retry or the party's sweep hands the real one
back; it no longer loses it. Measured: 11 of the verify's 300 random calls pressed in that gap.

**The ask.** Closing it means not offering Start to a page that has said hello until its retry
could have been answered: 3.5 s after arriving rather than 1.5 s, for everybody who opens the Lab
while anybody else is on it, tour or none.

**If it keeps waiting:** nothing is blocked. The gap stays, and a stray press stays recoverable.

### 26b. A host whose bus lags behind its presence gives the tour up at 30 s — ✅ DECIDED

**Evan, 28 Nov 2026:** "the 30 s limit stays but counts from the host's last tour message, not the
call clock" — asked which that meant, he chose the tour's age on the wire. Built the same day: every
state carries `age`, how long ago its sender last saw the tour's count move (nought on a publish or
a beat), and a screen taking a state up sets its clock to that moment rather than to when the state
came. So a newcomer handed a tour nobody has driven for 20 s gives it up 10 s later, where it used to
wait a fresh 30 s from the hand-back. `STALL_MS` is unchanged. An older build sends no age and is read
as before. The record as it was:

Recorded so it is not mistaken for an accident. A host whose bus states reach friends more than
about 28 s late, while its `here` keeps arriving on time, loses the tour at `STALL_MS`, where the
build before the bound tolerated about 38 s in a roll. On the call's one channel, in order, the two
cannot drift apart: presence sweeps a host that slow in 16–18 s and the next rider takes over,
measured with no Start at any delay up to 38 s. **No answer needed unless Evan wants the old
tolerance back**, which would mean a longer `STALL_MS` for everybody.

---

## 27. Back on a puzzle's beat link: does the finish still count? (27 Nov 2026) — ✅ DECIDED: yes

**Evan, 28 Nov 2026:** "Back on a beat link keeps the finish counting." That is how it was built, so
nothing changes for anybody; the rule now lives in one place, `finishCounts` (src/lab/beat.ts), which
the five puzzle toys (Pipes, Cages, Island bridges, Tents, Lamps) all ask, with a test that fails if
Back is made to keep the link. The question as it was put:

**Already built** (docs/2026-11-27-lab-beat-my-board.md, group g3). In Pipes, Cages, Island bridges
and Tents, pressing Back after opening a friend's "beat my board" link clears the challenge and
leaves the board on screen, so half a solved puzzle is not thrown away; finishing it then adds one
to that toy's boards-finished count (`solvedCount`), as any other board would. No best can be built
on it: these four keep a best only for Today's board, and a link to Today's board counts as
Today's anyway.

**The ask.** The batch's own rule is that playing a link writes none of the toy's records, and
Stackfall was changed to keep that rule after Back (its link stays with the run). Should these four
do the same — keep the link with the board after Back, so the finish counts nowhere — or keep
today's behaviour, where a finished board is a finished board?

**If it keeps waiting:** nothing breaks. The only effect is one more in a count of boards finished,
for a board the person did finish.

---

## 28. The bus's floating line, for somebody not on the bus: no way to stop it (28 Nov 2026) — ✅ DECIDED 10 Dec: float it only for riders

**Evan, 10 Dec 2026:** "my answer is keep on all of them, including §28 (the floating line floats
only for riders)." **Built in this PR** (`claude/lab-bus-line-riders`): `pins` (src/lab/social/
busWords.ts) asks first whether you are on the bus — in its riders and not hopped off — so somebody
who is not sees the line in its place above the toy and scrolls to it. Their first Take me there
boards them, and from the host's next state on it floats for them as for any rider, the rest of
that stop included (Stay here is then their way back, and belongs under the finger). Measured on
the dev call at 375 (touch), 11 Dec 2026, 3:57–3:58 AM EST: Eve, never on the bus, read "Take me
there" and "Come too" in place, off the top of the screen (its top at −76 px), through stop 1's
window and departure and stop 2's window; at stop 3, a rider, both floated under the nav. The
question as it was put:

**Already built** (docs/2026-11-22-lab-tour.md, step 6 and its review). The line above the toy
floats under the nav while it asks something with a clock — Take me there, Stay here, Come too — so
the person at the stage, on a phone two screens below the strip, can answer it. It never floats over
a game you are seated in or a match you are watching, and a rider's no ends it once the bus moves on
(a no in the window, and the departure's Come too does not chase them).

**The ask.** Somebody on the call who has never boarded has no no to give: the window offers them
only Take me there, so nothing they can press stops the floating. For every stop they get "🚌 Soaring
in 12 s [Take me there]" over their toy for the window's 15 s, and then "🚌 Leaving for Soaring [Come
too]" for the landing (measured by the step 6 review at 9:09 PM EST: Eve, never on the bus, through
both). The line has room for one button, always one the panel offers too, so a ✕ is not one of
them. Three ways it could go:

- **Keep it** (as built): the line is the invitation, and it is gone in under 20 s a stop.
- **Float it only for riders**: somebody not on the bus sees the line in its place above the toy
  and only scrolls to it; the first Take me there makes them a rider, and from the next stop on it
  floats for them too.
- **Give non-riders "Not this one" too**, which would stop it floating the same way a rider's no
  does — one more `ready` a stop on the wire from whoever presses it.

**If it keeps waiting:** nothing breaks. A non-rider at the stage has the line over the top of their
toy for about 20 s a stop while a tour is going.

---

## 29. The shared read helper — what reached zero, and what of the audit is still open (2 Dec 2026)

**What reached zero on 1 Dec is the lint rule's count**, not the audit. Every read of the shape the
rule knows — `const { data } = await x.rpc | from | invoke(…)`, or `.then(({ data }) => …)` — goes
through `read()` (`src/lib/read.ts`), so a failure there is said as one, and `no-restricted-syntax`
refuses that shape as an **error** at a count of zero; the ratchet that counted it down is gone.

⚠️ **THE AUDIT IS NOT DONE, and an earlier draft of this section said it was.** Every row of
docs/2026-11-27-supabase-failure-audit.md was re-checked against main at 765b91a, by reading the
code at each site, into **docs/2026-12-02-supabase-failure-status.md**. Of its 157 rows: **76 are
fixed, 15 are fine by design, 3 say they failed but offer no Retry, and 63 are still open** — they
take a failure as an answer in a shape the lint rule cannot see (`?? []` after a `Promise.all`,
`if (error) return []`, a dropped write, a bare `getSession`). Of the 63:

- **1 can lose data**: the park's "is this map on my account?" read (`mapsCloud.ts`). On a failure
  it says the map is not shared and offers "⇪ Share this map", which overwrites the account's copy
  with this browser's.
- **3 misreport privacy**: Chronicle's sharing panel (shows sharing off while it is on), the friend
  roster's cached empty list (every Certain chooser then says you have no friends), and the "Your
  page" card vanishing on a blip — which on main can only hide the admin's live page, since only the
  admin may publish (#514 changes this card).
- **48 misreport the result**: a failure shown as an empty or "none" answer — the notification bell
  (which also stops a friend's call ringing), the Feed, Chat's People list, Chronicle, Pictures, the
  guestbook, the Circles card — or a write that failed shown as done, like the Snake challenge's
  "told them ✓".
- **11 are cosmetic.**

The ledger file lists every one, worst first, with where it is and what a member sees.

**The ask:** may these be the next batches, data loss and privacy first (the park's map read, then
the three privacy rows), then the 48 by room, with the lint rule taught each new shape as its sites
move so the count it guards is the audit's and not one shape's?

**Released** (merge times EST; from #497 on, each with exact-head CI, a merge pinned to that SHA,
post-merge CI and the live build checked for the merge commit):

| PR   | What                                                                                           | Merged           |
| ---- | ---------------------------------------------------------------------------------------------- | ---------------- |
| #486 | Failed reads never shown as empty or saved back over real data                                 | 28 Nov, 6:40 AM  |
| #494 | The helper itself, with the privacy and data-loss sites on it first                            | 29 Nov, 11:08 PM |
| #496 | A ratchet on the bare-read count                                                               | 30 Nov, 1:00 PM  |
| #497 | Chat                                                                                           | 30 Nov, 7:43 PM  |
| #500 | Profile                                                                                        | 1 Dec, 7:32 AM   |
| #502 | Profile call                                                                                   | 1 Dec, 8:05 AM   |
| #503 | Account and Admin                                                                              | 1 Dec, 12:27 PM  |
| #505 | The last four: your profile, pool names, the fund admin check, the game leaderboard's trophies | 1 Dec, 1:32 PM   |
| #507 | The rule at error, the ratchet removed                                                         | 1 Dec, 1:41 PM   |
| #506 | The relay's six: a check that could not be made is a 503, not a refusal                        | 1 Dec, 1:50 PM   |

#506 went out under the Render rule: no WebSocket had been accepted by the running instance before
the merge, and relay-smoke saw the new build answer afterwards.

**What could not be verified from production**, and what stands in for it:

- **The relay's new answers.** `/ice` and the import now answer 503 "could not check" when Supabase
  cannot be asked, and `/ice` says how long its TURN credentials have left (`expiresIn`), so a call
  lets dead credentials go. Making production give either needs a Supabase outage or a member's
  token. `scripts/relay-fail-closed.test.mjs` and `src/voice/iceExpiry.test.ts` cover them, except
  the three lines that attach `expiresIn` to `/ice`'s answer: the harness cannot mint TURN. If those
  broke, the client falls back to trusting credentials for the half hour the relay promises.
- **Investments' failure paths for an admin**: Retry, a failed portfolio read, and signing out while
  on "All accounts". They need a signed-in admin; the Browser pane has no session, so they rest on
  `src/sections/Investments.admin.test.tsx`. On the live site: sign out while on All accounts, and
  the sample page should show no member's account.
- **`setMembers([])` in the sign-out reset.** A defensive line no screen can reveal, so no test can
  tell it is there. It is kept on purpose; 7391becf says so.

---

## 30. What a new member's first walk-through raised (1 Dec 2026)

A friend-tester account (@gemini) went through the signed-in site as a new member, made a circuit, a
song, an animation and a minion, and built a profile from them. The bugs in that report are being
fixed in their own PRs: #509, #510 and #512–#516 (#509, #510 and #515 were live, the rest still
open, when this was written).
These six are design calls, so they are asked rather than built. Each was traced in the
code; the file references are to main at cd06a2a.

### 30a. Where does a signed-in member land?

✅ **BUILT, live 11 Dec 2026 (#533).** Members land on Feed at the bare address and straight after
signing in; a typed `#home` still opens the portfolio. Evan's answers of 11 Dec on what the PR
asked are in §33. What follows is the state it was asked against.

(30 Dec 2026: signing in from a park or scrap link goes back to that link instead. See §98.)

**Already built.** An empty or unknown hash resolves to Home for everybody (`sectionOf`,
`src/nav/places.ts:297-305`), signing in sends you to Home (`src/App.tsx:1343-1345`), and the PWA's
`start_url` is `/`. Home is the public portfolio (`EvanCook`); being signed in adds exactly one tile
(Chat). There is no member home and no stored landing preference. It is that way on purpose so far:
AcceptInvite's last screen offers two doors, "Take a look around" (Home, because "Home is what this
place actually is") and "See who's here" (Chat, which its comment calls "the one screen that is
immediately full" for a newcomer, since using the invite makes the friendship)
(`AcceptInvite.tsx:203-238`). The phone bar already puts Home then Feed first for members.

**The ask.** Three ways it could go:

- **Keep it** (as built): the résumé is the front door for everybody; members reach Feed through
  the nav or the phone bar's second slot.
- **Members land on Feed**, only when there is no hash or straight after signing in; a typed `#home`
  still opens the portfolio, and visitors are unchanged. The cost: a brand-new member's first Feed
  is thin, because the only friendship a signup creates is with whoever invited them (6ec10877).
- **A member home**: a new page, or a members' band at the top of Home (what is due in Chronicle,
  unread chat, friends' recent activity) above the portfolio. The most work.

**Recommendation: members land on Feed**, and AcceptInvite keeps its two doors for the very first
visit, where Chat is the full screen. It is a small, pure change to the landing rule (a function of
hash and viewer, testable beside `sectionOf`), it matches the phone bar, and it keeps the portfolio
where a visitor and a typed link expect it. A thin early Feed is better answered by its own empty
state (who invited you, what to try) than by landing on a résumé.

**If it keeps waiting:** nothing breaks. Every member's visit starts on the résumé.

### 30b. ✅ DECIDED 4 Dec — The top nav: 13 links for a new member — group them?

✅ **ANSWERED BY EVAN, 4 Dec 2026: group it, as recommended.** Built as `group` on each place in
`src/nav/places.ts`, drawn by `src/nav/NavStrip.tsx`. A member's strip reads Home, Feed, Chat,
Trackers ▾, Play ▾, and a visitor's Home, Trackers ▾, Play ▾, Sign in. Account, Admin and Contact are
on the ⚙ menu, from the same list. A group's header rings when anybody is in one of its rooms.
`NavStrip.test.tsx` renders every viewer there can be and reaches every offered place. Measured in
the Browser pane, a member's strip is 425px with nothing hidden at 1440 and 416px with 561px to
spare at 1280. At 820px with 130% text it is 44px over, and the › arrow reaches Play as before.

**Already built.** One list, `PLACES` (`src/nav/places.ts:58-198`), drives the desktop strip, the
phone launcher and the arrow keys. A member with no finance access who is not an admin gets 13:
Home, Feed, Circuit, Ratings, Chat, Chronicle, Account, Games, Visualiser, Instrument, Paint, Lab,
Contact. Evan gets 15. The strip scrolls sideways with an edge fade and ‹ › arrows on a mouse
(7bd67f85); below 820px it is replaced by a five-item bottom bar and a ☰ launcher. Account is also
in the ⚙ menu, so it is listed twice.

**Measured** (1 Dec, Browser pane, Chromium, default text size): with a member's 13 labels in the
real strip, at **1440px it is 38px too narrow** and Contact is off the end; at **1280px it is 165px
short** and Paint, Lab and Contact are off the end. Evan's 15 are longer still. (The preview
workbench does not sign the nav in, so the four member-only labels were cloned into the live strip
from an existing link; the CSS that lays them out is the real one.)

**The ask.** You suggested about five: Feed, Chat, Trackers, Play and the account menu. Three ways:

- **Keep it** (as built): the strip scrolls and says so.
- **Thin it**: drop the duplicate Account link (the ⚙ menu has it) and move Contact to the footer
  beside GitHub and LinkedIn. 13 becomes 11 with no new concept.
- **Group it**: **Home, Feed, Chat, Trackers ▾** (Circuit, Ratings, Chronicle, and Investments for
  those who have it) **and Play ▾** (Games, Visualiser, Instrument, Paint, Lab), with Account, Admin
  and Contact in the ⚙ menu or the footer. The groups would be a field on each place in `PLACES`,
  never a second list (the header of places.ts records Paint going missing from the phone for its
  whole life because of a second list), so the launcher and the arrow keys keep one order.

**Recommendation: group it, as above.** It is your five plus Home, which stays because it is also
where visitors are. Two things to know: a hidden link also hides the party rings drawn inside it
(`App.tsx:2074-2088`), so a group header should show a ring if any room in it has somebody; and
the grouping needs its own test that every offered place is reachable in the rendered nav —
`places.test.ts` pins who is offered what and the hash routing, which a grouping cannot break, but
nothing renders a nav and asks whether a place made it into a group.

**If it keeps waiting:** nothing breaks. The strip goes on scrolling.

### 30c. ✅ DECIDED 4 Dec — "＋ Add contact & payment details" in Account

✅ **ANSWERED BY EVAN, 4 Dec 2026: reword it, as recommended.** The button reads "＋ More about you
(optional)" and the opened heading "More about you" (`AccountSettings.tsx`). The line under it and
the six fields are unchanged; a finance member still sees "Investments details".

**Already built.** Under "Your info", a member without finance who has never filled any of them sees
one button (`AccountSettings.tsx:418-429`). Behind it: Phone, Birthday, Address, Venmo, Cash App,
Zelle, under "Contact & payment details", with "Optional, and nothing on the site asks for them…"
and a line saying only you and Evan can see them. The fields were once shown to everybody, and
nine people were asked for their address and their Venmo to vote on films; one filled them in.
They were hidden, and the button came back as "one quiet button that says what it is for"
(3231e896, 5 Sep).

**The ask.** It reads corporate, and "Contact" already names the email field above it; a birthday
is neither contact nor payment. Three ways:

- **Keep it** (as built).
- **Reword it** to what is behind it, plainly: **"＋ More about you (optional)"**, with the opened
  heading "More about you" and the "nothing on the site asks for them" line unchanged. Copy only.
- **Remove the door for non-finance members**, keeping it only for anybody who already saved
  something there (so it can still be cleared). This reverses 3231e896.

**Recommendation: reword it**, as above. It keeps your 5 Sep decision and only changes words.

**If it keeps waiting:** nothing breaks.

### 30d. ✅ DECIDED 4 Dec — Chronicle, Pool, and Circles vs Circuits are not clear to a newcomer

✅ **ANSWERED BY EVAN, 4 Dec 2026: as recommended, all copy.** Chronicle's title line says "Time
what you do. Aim at what matters." (hidden on a phone, like the Circuit's). Ratings' subtitle is
"reviews & pool". Chat's is "your friends, your circuits, and everyone you can add", and its last
section is "Others". "Circle" now means only the friend lists. No route or name changed.
Found in review and fixed with it: the Circuit's own subtitle, which Chronicle's copies, still said
"fitness + movies, synced for you and friends" (signed out: "fitness + movies tracker") long after
films left the room — eb5a6334 on 27 Jul for members, 59c8162c on 12 Sep for the demo — and
"friends" for circuit co-members. It says "fitness, for you and your circuits" now, and "fitness
tracker" signed out.

**Already built.**

- **Chronicle** (🗓 in the nav) is a stopwatch for what you are doing plus goals by horizon, with a
  Friends half. Signed-out visitors get a two-line explanation; the signed-in room shows only the
  heading, because you asked for it to need no reading (`Chronicle.tsx:1215-1231`).
- **Pool** is a Ratings tab (`🎲 Pool`, id and links still `watchlist`): a shortlist friends add to
  and vote on, with 🎲 Pick for us. The Ratings subtitle still says "reviews & watchlist", which went
  stale with the 30 Jul rename. The Lab's eight-ball toy is also called Pool.
- **Circuit** means three things: the room, a group (the 👥 Circuits tab, "A circuit is your crew"),
  and your own board ("Your Circuit", "Claim your Circuit"). **Circles** are the named friend lists
  behind "Certain friends" (Account → Your circles), but the word is also used loosely for circuits
  and co-members: Ratings' subtitle "shared with your circles" (true of a review on a circuit, and
  not of one kept to yourself, nor of a pool, which since 5 Sep is just you, your friends or people
  you picked), Chat's subtitle
  "your friends, your circles, and everyone you can add" (`ChatPage.tsx`) and its section "People
  in your circles". Account shows "Your circuits & friends" directly above "Your circles".

**The ask.** Options per name:

- **Chronicle**: keep the name and give the signed-in heading one short subtitle, as the Circuit has
  (for example "Time what you do. Aim at what matters."); or rename it ("Tracker", "Day"), keeping
  `#chronicle` as an alias.
- **Pool**: keep "🎲 Pool" and fix only the stale subtitle; or rename the Ratings tab ("🎲 Pick one")
  so only the Lab toy is called Pool.
- **Circles vs Circuits**: keep "circle" for the friend lists only and replace the loose uses with
  what each one means; or rename the friend lists ("Friend lists") and leave "circles" loose.
  Never "friends" for Chat's section: it holds everyone in your directory who is neither a friend
  nor asking to be one — circuit co-members, and people you have asked who have not answered
  (`usePeople.ts`, `rel` none or out) — listed below Friends, after the group rooms.
  Separately, whether one person's board needs its own word ("your board").

**Recommendation:** Chronicle keeps its name and gains the one-line subtitle; Pool keeps its name and
the stale subtitle is fixed; "circle" is reserved for the friend lists, and each loose use says
what it means: Ratings' subtitle drops its audience ("reviews & pool"), because a review goes to a
circuit or to you alone and a pool to you, your friends or picked people, and one phrase cannot
name them all; Chat's subtitle
becomes "your friends, your circuits, and everyone you can add"; Chat's section becomes plain
"Others". All copy, no routes change. A one-word nav rename would need an alias, which
`places.test.ts` already enforces.

**If it keeps waiting:** nothing breaks; newcomers keep guessing.

### 30e. First-run guidance in four rooms

✅ **ANSWERED BY EVAN, 4 Dec 2026:** _"Yes on §30a–f as written. Keep 30e's hints small (a welcome
wizard will build on them later)."_ The four recommendations are built on `feat/first-run-hints`:
the stage's three buttons, the news under the song, the empty Chat pane's doors (without who
invited you: nothing the page holds says it, see the note in `Chat.tsx`), and the Keep hint. What
follows is the state they were asked against.

➡️ **Answered 11 Dec (§33): queue a fix for this one.** Built 21 Dec, see §33 item 3.

⚠️ **Found while building the stage's buttons: "something is playing" is asked of the
tap registry, which knows what is REGISTERED, not what is sounding.** The ringtone's tap is
registered by every visit's first click and is left out by name (`countsAsPlaying` in
`audioTap.ts`). The instrument's is not: one note played anywhere outside the Instrument room (the
home page's keys, its sequencer, the demos) registers it, and only that room unmounting takes it
away, so a Visualiser opened afterwards has no buttons, no "nothing playing" line, and controls
that duck away over silence. Leaving it out the same way would put "nothing playing" under a real
instrument. Telling the two apart needs a level reading (MusicDemo does one) or the synth's own
voices. Not decided.

**Already built.**

- **Visualiser**: with nothing live, the stage shows one muted line along its bottom edge ("Nothing
  playing on anything yet. Drop a track on this page, use your mic, or play the instrument"), with
  `pointer-events: none` and no button. Every source is on the 🔊 Sound tab; the panel opens on
  ◉ Modes on purpose.
- **Instrument**: "New in Instrument" (your 16 Nov request) shows to everybody until Got it, and sits
  between the keys and the 1-2-3 starter row, so a newcomer reads a changelog for things they have
  never used before reaching the steps. The starter row never mentions Keep.
- **Chat**: on a desktop no conversation opens by itself, and the right half says only "Pick a friend
  or a room to start reading." Phones hide that empty half.
- **Keep**: Instrument's ⬇ Keep this song is inside 📁 Songs, closed by default, by your 14 Nov call
  (f48c9fab). Paint's ⬇ Keep is visible and was already enlarged on 11 Oct (cb825e30), in a row of
  six under the paper — on every screen size, since the paper is ordered first on a phone too.

**The ask, and a recommendation for each:**

- **Visualiser**: keep it; or open on 🔊 Sound when nothing is live; or **put three buttons on the
  empty stage — 🎵 Open a track, 🎤 My mic, 🎹 Play the instrument** (recommended: an empty stage
  should offer the way out, and the buttons go as soon as anything plays).
- **Instrument news**: keep it; **or move it below the song area** (recommended: it stays under the
  keys, which its comment requires, and the starter row comes first); or show it only to returning
  visitors, which needs a "has been here" signal that does not exist.
- **Chat**: keep the sentence; or open the latest conversation (not recommended: opening one marks it
  read and changes the bell); **or fill the empty half with how to start** — who invited you, the
  Lounge, how to add a friend (recommended).
- **Keep**: keep it; or add a fourth starter step, "4. Keep it — 📁 Songs" — but the starter row
  goes away the moment the song has a layer (`SongControls.tsx:225`), so that step would vanish
  exactly when there is first something to keep; **or a one-line hint that appears after the first
  layer and points at 📁 Songs → ⬇ Keep, until the first Keep** (recommended: it is on screen at the
  moment it is needed and does not reverse your 14 Nov call); or put Keep back in the transport once
  a song has a layer. Paint: leave it as enlarged on 11 Oct.

**If it keeps waiting:** nothing breaks; first visits stay harder than they need to be.

### 30f. Circuit: "Add me" on a circuit you are already on, and which circuit you are viewing

✅ **BUILT, both halves, live 11 Dec 2026.** The second half, naming the circuit you are viewing and
offering the picker from one circuit up, in Ratings too, is #532. Evan, 11 Dec: mark it built; a pick
reaching another browser tab only after a reload is fine. What follows is the state it was asked
against.

**Already built — and the first half is a bug, found while tracing this.** A circuit's card decides
"✓ you're on this board" from the Circuit store, but creating or joining a circuit refreshes only the
circuit list and your claims (`CircuitsPanel.tsx:60-69`), never the store. For a brand-new member
that heals itself: their first circuit writes a new board to `circuit_people`, which the store does
watch, so it reloads within a moment. It does not heal for a member who **already owns a board**
(only `circuit_person_groups` is written, which the store does not watch) or one who got a **claim**
filed instead (only `circuit_person_claims`). Their card goes on offering "➕ Add me" for a circuit
they are on, or waiting on, until the room is re-entered, and the store's "You're not in a circuit
yet…" notice can stay with it.

⚠️ **And pressing it is not always harmless.** A member with no board who joins a circuit holding an
unclaimed person of the same name gets a CLAIM filed, not a board (`_circuit_add_self`, case b,
migration 20261122233938). The stale card then offers "➕ Add me" rather than "Waiting for an
admin…", and adding under any other name creates a second board beside the pending claim — the very
thing the card hides Add me to prevent.

The second half is a design call. The 👥 picker appears only from two circuits up; the heading is
always "The Circuit"; with one circuit the view is "all", which for a new member includes Evan's
public board; and no tab prints which circuit you are looking at.

**The ask.**

- **"Add me"**: may I fix it? Given the second-board case above, I would rather not wait. The
  smallest fix is to refresh the store after a create or join succeeds; the alternative is adding
  circuit membership to the store's realtime, which refetches for every member on every membership
  change (coalesced at 180ms). **Recommendation: refresh after
  create or join**, test-first, in its own PR.
- **Which circuit**: keep it; **or always name it** — the circuit's name (or "All circuits") under the
  heading, and the picker from one circuit up (recommended); or default the view to your own circuit
  once you have one, which also changes Ratings, because the two share `circuit_view_group`.

**If it keeps waiting:** nothing breaks. A new circuit's card is wrong until you leave and come back,
and a newcomer cannot tell their circuit from Evan's public board.

---

## 31. The call-multiplayer, send-on-tap and floating-chat defaults — ✅ DECIDED 10 Dec: keep

**Evan, 10 Dec 2026:** "Defaults: my answer is keep on all of them, including §28 (the floating
line floats only for riders). Record them as decided in docs/OPEN-DECISIONS.md."

Every default in the five groups below is kept as built, so nothing changes for anybody but §28's,
which is built in this PR. Each group names the record that introduced it, and each item was
checked against that record; where the wording put to Evan and what was built differ, what was
built is recorded, and the difference is said beside it. "Still open", at the end, is not decided.

### The Lab tour and the bus: the earlier four

docs/2026-11-22-lab-tour.md, "For Evan — shipped on their defaults, 28 Nov 2026".

1. **The line above the toy floats under the nav while it asks something on a clock, only for
   riders** (§28, built in this PR). Never over a game you are seated in or a match you are
   watching; after your no it floats for the rest of that phase, and stops once the bus has moved
   on.
2. **The two screen-reader sentences**, at most one each a stop, through the strip's one status
   region: "Ann picked … for the next stop." and "Your turn to roll."
3. **The leader hears "Bo is following you."** once per follow starting, and never a stop; a Stop
   and a Follow again inside six seconds (`LEAD_SETTLE_MS`) is one follow to the screen reader.
4. **When a follower learns the leader can see them**, as built: sighted, right after pressing (the
   follow row says so); with a screen reader, before (every Follow is described by it). Stop undoes
   it at once.

### Bring friends (PR #501)

docs/2026-11-22-lab-tour.md, Bring friends' "For Evan — defaults".

1. **Idle followers move by themselves**, as before; Go without asking only removes the play hold.
2. **The invite floats for 20 s** (`INVITE_PIN_MS`), then sits in its own place above the toy.
3. **One invite after a lapse**, then quiet.
4. **The invite floats again when your game ends**, for another 20 s, said once.
5. **Go without asking is off until ticked**, and kept per browser.

### Send on tap (PRs #499 and #504)

docs/2026-11-30-lab-send-on-tap.md, "For Evan — defaults"; the numbers in brackets are that list's.

- **Pool keeps its confirm**, "Take the shot / Aim again" (1).
- **Backgammon keeps "Play this turn"** unless the roll is forced, which goes on one tap (2).
- **Go's ending pass asks once**: "Pass…", then "Yes, pass and count" or "Keep playing" (3).
- **Putt and Bowling send as you let go, and neither has an Undo**; a lost send keeps the throw for
  Send again (4, 9).
- **Sea battle's first shot keeps its confirm**, because it fixes your fleet: "Fire and keep this
  fleet" / "Move my ships". Every later shot goes on the tap (10).
- **A Yacht box that would score 0 asks "Cross out?" once**, in place; a second press crosses it
  out, any other press only takes the question away (8).
- **A forced move is pre-selected and played only on your own tap**, alone and at a call's table as
  well as in a match (11).
- **Keyboard focus never lands on "← Back to playing alone"** after a press: "Move my ships" hands
  it to the ship being moved, and Sea battle's first shot by the keys to Move my ships (12, 14).
- **The match corner's buttons stay clear of Back to top and of the floating chat** (15). Put to
  Evan as "on phones"; as built, every corner stops 56 px short of its room's right edge below
  820 px, and short of the chat while the chat floats, which is from 700 px up.

### Trials ghost (PR #517)

docs/2026-12-01-lab-trials-ghosts.md, "For Evan — defaults, 1 Dec 2026".

1. **Ghosts run on your own clock**: a friend's ghost starts when you start, and waits while you
   are paused or crashed.
2. **It races each friend's best run this call**; a new call, or leaving Bike trials, starts from
   nothing.
3. **Runs over 2:30 aren't sent**, and the finish says so.
4. **Up to 11 ghosts** (`MAX_CALL_GHOSTS`), in six colours, fastest first in the legend.
5. **Trials counts as a shared toy**, so tours, 🎲 Surprise us, the bus's dice and Follow can go
   there.

### Floating chat (PRs #526 and #539)

docs/2026-12-04-lab-chat-taps-through.md, "For Evan — defaults".

1. **An idle floating chat lets taps through everywhere but its compose row.**
2. **A mouse wakes it from the compose row**, not from anywhere over it. Since #539 (11 Dec), only a
   mouse that came in through the row holds it, by its movement there rather than `:hover`.
3. **On a touch screen only a tap in the box or a line arriving wakes it, never hover**, and the
   solid look follows the same rule.
4. **A friend's line makes the whole panel solid and a target for 6 s; your own line does not** (a
   sent line rests the panel at once), and a press already under way finishes where it started.
5. **The compose row is the residual**, and a collapsed idle chat is proposed, not built.

Round 2's three (#526, 10 Dec):

- **After a send the box keeps the focus** (a touch keyboard stays up for a second line), and the
  panel rests until the next keystroke, a press in the row or a fresh focus.
- **Escape does not rest it**: it clears and leaves the box, and the panel stays awake for the rest
  of the typing's 6 s.
- **A friend's line that arrives mid-press lights the panel once the press has ended**, and its 6 s
  count from there; a press with no click is waited for 400 ms.

#539's three (11 Dec). ⚠️ Proposed on 11 Dec at 3:17 AM EST, after the answer above; they say how
default 2, which it kept, is held, and are recorded with it. Each is one line to overturn.

- **A mouse holds the panel only if it came in through the compose row.** One that moves onto the
  live log from outside, or rests where the panel appears, gets it for the friend's 6 s and no
  longer.
- **A mouse over the row that has not moved holds nothing until it moves there.**
- **A press begun in the row and dragged out keeps the panel until the press ends**, as every other
  change does (`useAfterPress`).

### Still open

**Live tables, step 5 (PR #529)** — new, and Evan's to answer; not decided by the answer above.
docs/2026-11-23-lab-live-tables.md has no For Evan list for step 5 ("Step 5" and its "Left" are the
record); these six are the PR's own "For Evan" list:

- A starter whose link comes back after the role moved to a higher id takes it back at the same
  epoch: one handover more, the same on every tab. Step 6 could wait a reply's round trip before
  claiming instead. **Built that way in step 6 (PR #552, its For Evan 28)**: the cost was not one
  handover more. A starter out of the room when the round was told came back holding no claim, so
  its claim was a first one: a second countdown, and the round restarted for everybody from a
  one-second blip. A tab now hands nothing over for 1 s after its link comes into the room.
- A claim is never answered, only a tell is: answering claims too repaired nothing in any test and
  costs frames.
- The link waits 70 s for a cold relay, retries at 1, 2, 4, 8, 15 and 15 s, and calls the round
  lost at 60 s.
- Over a toy I am playing live, nothing of my pointer goes to the call, not even the page position.
- `one-table` and `bad-room` both say "Something went wrong connecting to this table. Reload to
  play." `too-many-places` says two tables or four tabs, read from the door.
- `lab-full` still says "eight people" while the door counts sockets (one person's two tabs are two
  of the eight).

**Live tables, step 6's generic half (PR #552)** — new, and Evan's to answer. Its "For Evan —
defaults" are in docs/2026-11-23-lab-live-tables.md, "Step 6, the generic half": 31, each one line
to overturn. It ships dark (`LIVE_TOYS` is empty), so none of them reaches anybody until step 7
lists a toy. The step-5 items above stay open and are used as they are, but the first, which step
6 changed (its 28).

**The focus after a press in a match (11 Dec)** — ✅ DECIDED 11 Dec, in §32: the second overturned,
the rest kept. As it was put: his bug (a) of 10 Dec,
fixed by docs/2026-12-11-lab-focus-stays-in-match.md, whose "For Evan" list these four are. With
it, the send-on-tap line above ("Keyboard focus never lands on "← Back to playing alone" after a
press") holds for every press in a match rather than for Sea battle's two.

- When a press in a match leaves nothing in the toy to press, the focus rests on the status line,
  where Enter does nothing and Space only scrolls the page; Tab from there passes the bar's buttons
  before the board.
- It stays there when the answer gives the turn back (Ten thousand, Yacht's Roll again, Shut), as
  after Sea battle's Fire, rather than following the board as it comes back.
- Shadow box's round rests on its own grid, which is still in the toy.
- A press inside the bar still hands on inside it, and a toy's own `data-focus-next` may still name
  the bar.

**On the same records, not named in the answer above**, so not recorded as decided here; each is
shipped as built:

- Send on tap (docs/2026-11-30-lab-send-on-tap.md): 5, when the match or the table takes Go's
  question away the focus goes to the status line; 6, a "Pass…" that a new game turns into a plain
  Pass keeps the focus; 7, a click on a match's status line gives the toy its keys; 13, a chosen
  move's line names no button ("Your move is chosen and not sent yet.").
- The tour (docs/2026-11-22-lab-tour.md, "For Evan — defaults, 30 Nov 2026"): a toy whose only
  sharing is a beat-my-board link is not a stop; the games played only by turns are stops; a
  follower waits on a toy you would each play alone, with no Go in the follow row.

## 32. Evan's answers of 11 Dec 2026 — step 6a's plan, and the bug fixes of 11 Dec

**Evan, 11 Dec 2026**, after the step 6a plan (PR #547) and the six bug fixes of that day (PRs
#541–#546). Recorded here as he gave them; §31's "Still open" items not named below stay open.

### Step 6a's plan (PR #547): ✅ DECIDED, all seven defaults as written

docs/2026-12-11-lab-live-spades-dealer-plan.md §10, accepted whole: no Hard computers at a live
table in 6a; an away friend's turn waits a minute, then a Fair computer plays their seat until they
are back; after a relay restart the score comes from the first seated friend's screen that offers
it, within the minute every live toy waits; the next hand is dealt 5 s after the score line; any
seated friend let in may start, the first start for a round winning; step 6's generic half ships
first, 6a merges dark only after Spades' client half has played a whole game against it on the
stub; and the relay deploys only after CI passes. On that last one, Evan sets Render's Auto-Deploy
to "After CI Checks Pass" himself before any relay merge. **6a is not started the week of the
answer.**

### The focus after a press in a match (PR #541): ✅ DECIDED, default 2 overturned

- **Overturned (2):** when the answer gives the turn back to you (Ten thousand's Keep and roll,
  Yacht's Roll again, Shut's tiles, Twenty-one's Hit), the focus returns to the board's first usable
  control, rather than staying on the status line.
- **Kept (1, 3, 4):** otherwise the focus rests on the status line; Shadow box's round rests on its
  own grid; a press inside the bar still hands on inside it, and a toy's own `data-focus-next` may
  still name the bar.

### The call dock with many sharing (PR #546): ✅ DECIDED, overturned

- **Overturned:** with more than two people sharing, the per-person 👁 Follow buttons collapse into
  one "Follow…" menu, so the dock stays two rows. Two or fewer keep their own buttons.
- The dock's other defaults are not named in the answer, so they stand as built: two rows on
  desktop too, the audio dock one gap above the call dock in a call, and the roster rising from the
  dock like the chat and microphone panels.

### PRs #542, #543, #544 and #545: ✅ DECIDED, kept

- **#542, an empty seat at a call table:** the rule is every versus toy's; "under way" means begun;
  a Lamps racer who has gone never stops the other, and one whose friend has gone races on for the
  held minute and then stops; the one left is offered "Carry on against the computer"; no new
  sentence; before anything is played a lone player gets the opening move, not the opening turn.
- **#543, the match page at 320 px:** the chat box's floor is 96 px; the chat box is 210 px at 375;
  "Say something…" is cut at 280.
- **#544, Follow's words:** "Ann is on Hearts. You're in a game here, so you stayed."; a switch
  moves you at once; no settle on the toy the leader was on at the press.
- **#545, the Trials crash hint:** "Crashed! The clock stops while you are down. ↺ Back to the flag
  puts you on the bike at the last flag you passed, or at the start."; the clock rule is unchanged.

### Left open

PR #529's six step-5 defaults, send on tap's 5, 6, 7 and 13, and the tour's three of 30 Nov, all in
§31's "Still open", stay open.

### Queued by Evan for the week of 14 Dec: ✅ all built and released 16 Dec 2026

Each went out in its own PR, built test-first and checked by an independent recheck: the dock and
the page bottom in #553 and #557, the 320 px widths in #554, the dock's labels in #555, the stale
Follow in #556 and the winner's line in #551. The defaults each PR chose are in its "For Evan"
list and stand until overturned.

- The call dock covering the bottom of the page, and the Lab's floating said-line sitting under the
  dock in a call (`.match-send.is-said` ignores `--dock-h`).
  ✅ **Built 16 Dec 2026** (branch `claude/call-dock-page-room`). In a call the page ends the dock's
  height and one gap lower, so its last line clears the dock by what it clears the bottom bar by
  without one: scrolled to the bottom, 36 px above the dock at 1440, 33 at 820 and 18 at 375, where
  it had been 64, 64 and 78 px under it with two on the call and 102–116 with twelve. A match's
  corner (the said-line, and Send and Undo on a phone) and the snake games' chat sit one gap above
  the dock: the snake chat had the same cause, a bottom offset that left the dock out. Outside a
  call nothing moves.
  ✅ **And the rest of that class, built 16 Dec 2026** (branch `claude/call-dock-rest`), four things
  #553's builder and checker found placed without the dock. Back to top sat at a fixed 84 px over a
  phone's bottom bar, 72 px into the dock at 375 in a call of two (110 with twelve), a tap at its
  centre landing on the dock; the corner pet sat 87 px into it (124 with twelve), and a pet made
  twice its suggested size reached under it at 820 too. Both now stand one gap above the dock in a
  call, at every width. Tabbing through a Lab toy's page from the top at 375, 55 of its 144
  controls came to rest under the dock (63 with twelve), because the Lab's `scroll-padding-bottom`
  was the bottom bar alone; in a call it is the dock's top and one gap, and none does. And
  `--dock-h` went stale when only the dock's padding or border above or below changed: the dock
  was watched by its content box and measured by its border box, so 150 px more padding left the
  token at 87px under a dock 237 px tall; it watches the border box now. A match by turns' chat,
  raised clear of back to top, rises one gap more in a call so it stays clear of the button where
  that now stands: 13.7, 14.1 and 18.9 px above it at 768, 820 and 1440, where without a call they
  are 3.1, 12.6 and 18.4 apart. Outside a call nothing moves: 6,570 element boxes on seven pages
  at three widths, byte-identical with main.
- Wider than 320 px: Ultimate (332), Hearts and Spades (358) played alone; Gin's hand 8 px past its
  box; Poker's room 11 px past its box in a match.
  ✅ **Built 16 Dec 2026** (branch `claude/lab-toys-320`). All five fit a 320 px phone, alone and in
  a match: no sideways scroll, nothing past its own box, every control 24 px or more. Below 360 px
  Ultimate's cells are 24 px with tighter gaps (25 px at 320) and Poker's felt is 8 px a side. A
  hand one row cannot hold takes two, seven over six for thirteen cards, at 375 as well as 320.
  Hearts' match scores are two by two at 560 px and under, and Spades' side seats give way to the
  middle name. At 1440, and at 820 with touch, nothing moves. Layout only: no rules module changed.
- The dock's tooltip-only labels: 👥 N, and the ⚠ crowded chip's reason.
  ✅ **Built 16 Dec 2026** (branch `claude/call-dock-words`). The 👥 button is named "Who's in this
  call" whatever the call, and the roster it opens is headed "6 in this call", so a tap says what
  the number is. From seven on the call the ⚠ is that button's face, "⚠ 7 in call", where it was a
  span beside it that a thumb could not press; pressing it opens the roster with the reason as its
  first line ("⚠ Everyone sends their voice to everyone, so each person is handling 6 streams. Big
  calls can get choppy."), which had been only a tooltip. Measured with Playwright at 375 (touch),
  820 (coarse rules applied by hand) and 1440, six on the call with 0, 3 and 5 sharing and twelve
  with 0, 3 and 11: the dock is the same height as on main in all eighteen states, and one button
  where there were two gives a crowded dock's second row 45 px back at 1440 and 42 at 820.
  `mobileAudit`, made to name a planted wordless button first, no longer lists 👥.
- A sharer's 👁 Follow outliving them on the call by up to 20 s (`STALE_MS`).
  ✅ **Built 16 Dec 2026** (branch `claude/call-share-liveness`), with the other direction PR #550
  found in the same store: an idle sharer's 👁 went 20–25 s after they shared, while they were
  still sharing. Somebody the call takes off its roster (Leave, a closed tab) now takes their 👁
  and any follow of theirs with them at once, in under a second on the dev call with the click
  included, where it stayed until the sweep (up to 25 s after their last message; 16–19 s in the
  runs measured) and the follower's visualiser then read "Stop following
  Someone" for the rest of the call. A shared window is offered again every 5 s, twelve messages a
  minute a window, so an idle share stays (60 s measured) and a tab arriving late sees it within
  5 s, where it saw nothing in 15. A crashed tab still goes by the sweep, 20–25 s after its last
  word, and its follow now goes with it. Found on the way, not changed: the store's `ask` on
  arrival runs when the app loads, outside any call, so it reaches nobody, and a late joiner who
  follows an idle sharer gets their settings only at the sharer's next change.
- After a finished versus game, somebody standing up turns the winner's line into "Waiting for
  somebody to take the other seat." (`tableLine`).
  ✅ **Built 16 Dec 2026** (branch `claude/lab-winner-line-stays`). `tableLine` asked about the
  seats before it asked whether the game was over, so a result lasted only while both seats were
  full; and changing the order alone was not enough, because the result named whoever sits in a
  seat now (the winner standing up read "🏆 Empty seat wins"). Each tab now keeps who sat as the
  game finished (`Room.playedBy`, tab-local, never sent) and the line names them until the next
  game; Four in a row's own line asks in the same order. A game still going keeps #542's words.
  The note is in `docs/2026-12-11-lab-call-table-empty-seat.md`.

The two relay tests that flake under load (`scripts/relay-park-owner.test.mjs`,
`server/lib/parkHost.test.mjs`) are the Main thread's.

## 33. Evan's answers of 11 Dec 2026 to #531–#538, and what they queue

Given on 11 Dec, after #525 and #528–#537 were live. Nothing below was started that week: usage
was low until the Wednesday reset, so every build here waits for the week after.

### Queued for the week after

**First, before anything else:**

1. **`complete_member_signup` does not run for a member who joins by email confirmation.** It is
   called only in AcceptInvite's immediate-session branch, so somebody who confirms by email never
   completes signup, whatever room they land on. It predates this work; it was found while building
   §30a (#533). ✅ **BUILT 16 Dec 2026, #561**; what it left open is §35.

**Then, in no particular order:**

2. **The suspended redirect does not cover Feed, Chat or Chronicle** (§30a, item (e) of #533). It
   should. ✅ **BUILT, merged 18 Dec 2026 (#559).**
3. **The Visualiser stays connected to the Instrument after you leave it** (§30e, #537). The
   instrument's tap is registered by the first note played anywhere and stays until the Instrument
   room unmounts, so after a note on another page the Visualiser reads as playing over silence and
   offers no buttons. Queue a fix.

   🔨 **Built 21 Dec 2026** (`usePlayingTaps.ts`): the Visualiser listens to the instrument's level
   instead of asking whether it is registered. Two defaults to overturn if you disagree: **four
   seconds** of silence counts as stopped, so a bar's rest does not bring the buttons back over a
   song; and the small panel inside the Instrument room stays settled after the first note, so its
   line and controls do not come and go in every pause. A paused track still counts as playing.

4. **Snake's "Tell them" can post twice** if pressed again while the first send is out (#535). It
   predates the branch, and a failure now invites the second press. Queue a guard; the PR notes that
   testing it needs the win banner lifted out of `manager.tsx`.
5. **Snake's selected mode is drawn the same filled green as Play and Restart** (#531). Minor.
6. **"· also in this browser" should match names case-insensitively**, as the confirm question
   already does (#531). Today the mark matches exact names only.
7. **Park: repro tests for the two suspected bugs, before any fix** (#534). Both were found by
   reading, and neither has been reproduced:
   - a creature's 3rd, 8th, 15th, 24th or 35th win probably reconnects the relay mid-walk;
   - changing the boss picker while walking restarts the loop clock.
8. **Low priority: the relay deletes a room by name after an await** (#536), around
   `server/ws-server.js:3351`: `tryFinalize(...).finally(() => rooms.delete(joinedRoomId))`, unlike
   `leaveLab`'s same-room guard. A room made again under that name in the meantime could be deleted
   under its occupants. Not shown to happen.

### Decided, nothing to build

- **§30a, members land on Feed (#533).** Accepted as built: (a) a signed-in member opening
  `#signin` ends on Feed; (b) signing out while on Feed goes to the portfolio; (c) an expired stored
  session paints Feed briefly, then the portfolio. (d) §30a is marked built.
- **§30e, first-run hints (#537).** The Keep hint coming back after everything kept is deleted is
  fine: it follows the library, not a flag of its own. The empty Chat naming who invited you is
  skipped for now.
- **§30f, which circuit you are viewing (#532).** The second half is marked built.
- **The welcome sentence (#535) is approved as written:** "If you played Snake before you had an
  account, those scores didn't link to you. You can claim them in Account."
- **The ParkRoom split plan (#534, docs/2026-12-10-parkroom-split-plan.md).** Evan left the module
  names to me, and they are the plan's own suggestions as written: `keys.ts`, `lunge.ts`, `spar.ts`,
  `crowd.ts` and `said.ts`, the boss constants in `boss.ts`, and step 2's components under their
  own names. `FIELD_ASPECT` moves into `crowd.ts` as an export rather than becoming `strike.ts`'s
  `ASPECT`. The optional steps 6–8 are skipped for now. Still open from the plan: the orphaned
  comment it names in step 1.
- **The map compare-and-swap (#538)** was answered yes. `park_map_put_expecting` went to production
  on 11 Dec as migration version 20261211201305; the client that calls it is #538.

---

## 34. Chronicle branches: what the readers must do about a private branch (16 Dec 2026)

The branch schema Evan approved on 15 Dec adds `chronicle_branches`, with `private` defaulting to
true and a trigger that keeps everything under a private branch private. A private branch always
wins over an item's own sharing setting. Four SECURITY DEFINER functions are the only way another
member's Chronicle reaches anybody, so these four learn the rule before any branch can be made:

- `chronicle_friends_log`
- `feed_recent` (its own-sittings block; friends' sittings come through the first)
- `get_member_chronicle`
- `chronicle_sharing_mine` (the owner's own panel)

Nothing in this section is applied. Every migration still needs Evan's yes.

| #   | What                                                                              | State                                                                                                                                                                                       |
| --- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 34a | Does archiving a branch change its privacy?                                       | ✅ **DECIDED by Evan, 16 Dec: no.** Archiving moves a branch in the tree and nothing else. An archived private branch still hides what is in it; an archived open one is like any open one. |
| 34b | Does a goal follow the branch of the activity it is linked to?                    | ✅ **DECIDED by Evan, 16 Dec: no.** A goal is hidden only by its own `branch_id`. There is no goal helper; goal checks call `chronicle_branch_is_hidden` on the goal's own branch.          |
| 34c | The card's time totals, top five and "now" have no per-activity tier check at all | **Open, Evan's call, and not part of this change.** See below.                                                                                                                              |
| 34d | Retire the draft's `chronicle_branch_open` name                                   | **Recommended yes.** One helper, `chronicle_branch_is_hidden`, so the rule has one spelling.                                                                                                |

**34c in plain terms.** On a friend's view of a profile card, the time-by-category totals, the top
five activities and the "now" line filter only on `not a.auto` (browsing). Nothing asks about the
activity's own sharing level, so an activity set to Only me can already appear in a friend's top
five, by name and minutes, whenever the card itself is visible to them. The branch change closes
that for activities filed in a private branch, and only for those. Whether the rest should also
follow each activity's own level is a separate decision:

- **Leave it (today's behaviour).** The card's own visibility is the only gate on those three
  parts. Cost: an Only me activity is not private from the card.
- **Make those parts follow each activity's level**, with the same `can_see_item` test the goals
  already use. Cost: a friend's card can show less than it does today. It would be its own change,
  with its own before-and-after measurement.

**What this machine could not do on 16 Dec**, so it waits on Evan:

- The branch-schema draft (`chronicle-branch-schema-draft.md` and `chronicle-branches.DRAFT.sql`)
  lives in a workspace this machine cannot see. Until it is pasted, the table, trigger and columns
  are not written here, and neither are the tests that need them.
- This session has no read-only yaya connector, and the prompt rules out the read-write one even
  for reads. The readers' live text is rebuilt in CI instead, by replaying every migration after
  the schema dump in order. Each of those files is pinned to what production ran
  (`supabase/migrations/applied.md5`), so the rebuild is production's text unless something was
  changed outside a migration. Check A on apply day reads production itself.

**Where it stands, 16 Dec, late.** Evan pasted the schema draft, and Yaxa's production read of the
four readers matched the rebuilt rollback copies byte for byte. Parts 1 and 2 are built on
`chronicle/reader-branch-check` and nothing is applied:

- `docs/2026-12-16-chronicle-branches-and-readers.DRAFT.sql`: his §1–§4 as written, the one helper,
  the nine reader substitutions and the census. The branch writers wait for Part 4.
- The baseline (`supabase/tests/chronicle-readers-baseline.sql`) and the test
  (`supabase/tests/chronicle-reader-branch-check.sql`), run by db guards on a fresh database with
  every migration after the dump replayed. db guards run 49968148590 passed all of it: the readers
  rebuilt as production's text, seven readings identical before and after, the test failing on
  today's readers and passing with the draft, the census naming a reader without the gate, no new
  standing-guard finding, and the rollback back to production's text.

Two things found on the way, neither changed here:

- **The standing guards flag `my_lounge_presence_id`** (a Lounge function, not Chronicle): it writes
  without refusing a suspended member. Main's job runs the guards before that migration, so this is
  the first run that sees it. It writes only the caller's own presence row; whether a suspended
  member should still get one is a question for the Lounge.
- **Three of the draft's own functions keep EXECUTE for `authenticated`**: `chronicle_terms_ok` and
  the two trigger functions are revoked from `public, anon` only, and the schema's default ACL
  grants new functions to `authenticated`. None is SECURITY DEFINER and none can do anything when
  called, so it is left as written; adding `authenticated` to those three revokes is one word each.

✅ **APPLIED to production, 20 Dec 2026 at 1:59 AM EST**, as `chronicle_branches_and_readers`
(version 20261220065946), with Evan's yes of 17 Dec. Check A matched production's readers exactly;
Check B matched all five texts CI built, the grants, and an empty, deny-all `chronicle_branches`
with nothing filed. Production's md5 of what it ran is the record file's body. No member can make
a branch until Part 4's writers ship, so nobody sees a change yet. Next: Part 4, the branch
management RPCs, with `chronicle_branch_set_private` last and on its own.

---

## 35. The 16 Dec queue: what building it left open (16 Dec 2026)

Part 1 of the queue in §33: `complete_member_signup` for somebody who joins while email
confirmation is on. **Nobody was affected.** Measured read-only on 16 Dec: all 15 accounts were
confirmed the moment they were made, so confirmation is off in production and no account has ever
taken that path. The two accounts with no redeemed invite are the admin's and one made in June,
before invites existed. Both have their profile, and no backfill or migration is needed. The fix
makes the path work for the day confirmation is switched on: signing up leaves the invite on the
account, and the first sign-in after confirming finishes it, once (`src/auth/finishSignup.ts`).

### 35a. An invite refused at the first sign-in after confirming — ⏸ PARKED 18 Dec

If the invite lapses between signing up and following the emailed link, the redemption is refused.
The account then exists, signed in, with no profile, no role and no friend. It stays pending, so
the next sign-in after the invite is reopened finishes it. But nothing on screen says so: only the
console does.

**A second way in: a username somebody else holds.** `profiles.username` is unique, and nothing
checks it before the account is made, so a name taken before the link is followed is refused at
that first sign-in. Unlike a lapsed invite, nothing fixes it: the username is the one noted at
signup, so every later sign-in asks again with the same name. Checking the name at signup would
say whether a member exists under it, which §3 of CLAUDE.md rules out. (The immediate path has the
same refusal today, and before this change it was not retried either.)

**The ask:** leave it (neither can happen while confirmation is off); **or** a one-line notice on
sign-in that says which it was, with a way to pick another username for the second (recommended if
confirmation is ever switched on).

⏸ **PARKED BY EVAN, 18 Dec 2026:** email confirmation is off in production, so neither can happen
today. Left here for when the sign-up flow is next looked at.

### 35b. A Snake name not claimed, on the confirmation path — ⏸ PARKED 18 Dec

On the immediate path, a failed claim of a reserved Snake name is said on the welcome page. On the
confirmation path there is no welcome page, so it is only in the console.

**The ask:** leave it; **or** say it in Account the first time it is opened (recommended only
alongside 35a).

⏸ **PARKED BY EVAN, 18 Dec 2026,** with 35a and for the same reason.

### 35c. A suspended member and the two rooms a visitor may read — ✅ DECIDED 18 Dec: keep

Found while building Part 2, the suspended redirect for Feed, Chat and Chronicle. The redirect has
always sent a suspended account home from the Circuit and from Investments. Both rooms are now
also open to somebody signed out: the Circuit's public face, and Investments' demo. So a paused
member is shut out of two rooms that signing out would show them. The test in
`src/nav/places.test.ts` names both rooms as the known exceptions rather than assuming either way.

**The ask:** keep it (recommended; a paused account sees nothing that looks like membership, and
nothing is exposed either way); **or** let a suspended member see the visitor version of those two
rooms, which means each room rendering its signed-out face for them.

✅ **DECIDED BY EVAN, 18 Dec 2026: keep.** A suspended account is sent home from the Circuit and
Investments as from every other members' room. The test's note says so now, rather than calling it
open.

---

## 36. Snake: the run that said "Score saved!" over a 400 (21 Dec 2026)

Reported from a walk-through: `submit_score` answered HTTP 400, `null value in column "player_id" of
relation "score_history"`, while the game said "Score saved!" with "Your rank: 28", and Today and
My runs stayed empty. Both halves are fixed on `fix/snake-submit-score`; the database half is a
draft, not applied.

**The cause.** `player_registry.player_name` is `citext`, and citext's `=` lives in the
`extensions` schema. `submit_score` pins its search path to `public`, so it never sees that
operator and compares names as text, case-sensitively, against an index that is
case-insensitive. A name that differs from a registered one only in case is not found, its
insert is refused as a duplicate, the fallback misses it the same way, and the history insert
fails on a null player. Measured read-only in production on 21 Dec: under `search_path = public`,
`'Abc'::extensions.citext = 'abc'::extensions.citext` is false. The client then fell through to
its copy on this device and told the run as saved.

### 36a. Apply the name-in-any-case draft — ✅ applied 27 Dec 2026

`docs/applied/2026-12-21-a-name-in-any-case.DRAFT.sql` names the operator's schema in `submit_score`'s two
lookups, refuses cleanly if a run still has no player, and fixes `rename_my_handle` the same way.
**That one is worse than Snake: it casts to `citext` under `search_path = public, pg_temp`, where
the type cannot be found, so every handle rename raises `type "citext" does not exist`.** Measured
read-only: under that search path, `select 'x'::citext` is that error. db guards asks today's
functions (red), the draft (green), three wrong versions of the draft (each red for its own
reason) and the rollback (both functions back byte for byte), in its throwaway database.

The draft edits the live text and refuses if the text is not what it expects, so it cannot
half-apply over a function that has moved on. Until it was applied, the game said "Score not
saved — the board refused it." for this case instead of "Score saved!".

✅ **APPLIED to production, 27 Dec 2026 at 6:37 PM EST**, as `a_name_in_any_case` (version
20261227233733), with Evan's yes that day. Both functions came out as computed beforehand, with the
same owner, grants and search path, and no player or score moved. A name in another case now posts
to the same player, and a handle can be renamed again.

### 36b. Other functions with the same shape — none found

Swept read-only on 21 Dec: every public function whose search path does not include `extensions`
and whose body compares `username` or `player_name` with `=`, `<>`, `!=` or `in`. Three matched:
`submit_score` and `rename_my_handle` (both in the draft), and `finalize_round_rpc`, whose only
match is an assignment in an `on conflict … do update set`, not a comparison. Nothing to decide;
the query is in the PR body for whoever adds the next one.

### 36c. The chosen Mode in Snake's toolbar is tinted, not filled — default taken

§33 item 5 asked for the chosen Mode to stop looking like Play and Restart. In the toolbar a
chosen option is now the accent mixed into the control background, with an accent edge and the
page's own text; actions keep the solid fill, and an unchosen option keeps the hollow 0.7. The
side panel has no actions in it, so its options keep the fill. **The ask:** keep it, or name
another look.

### 36d. What a declined run and a saved run's rank say — default taken

Found in review of this branch. Both problems predate it, but both are the same kind of claim this
branch exists to remove.

- **A null from `submit_score` was always told as "that name belongs to a member".** The function
  answers null for every refusal it chooses itself, including the hourly caps (40 a name, 200 for
  the whole board). It now reads "Score not saved. If "Zed" is a member's name, sign in as them to
  post under it." The reason a person can act on is offered as an "if", and never asserted.
- **"Your rank: N" was asked of the tab being viewed, not the board the run was filed on.** For a
  save below your own best, it named a place for a run the board does not show. It is now asked of
  the filed board and reads "This run would place #N", with "on the race board" added when that is
  not the tab open.

**The ask:** keep these, or give the server distinct answers for the caps (a code or a raised
reason) so the words can say which one it was. That would be a function change, so it would need
its own draft.

---

## 37. Invites: an optional display name, and who each account was invited for (21 Dec 2026)

On `feat/invite-display-name`. The invite page asks for a **Display name (optional)**, with one
line under it: "Shown on your profile and in chat. Leave it blank to go by your username." A
blank is sent as null. Admin → Members shows the invite's "Who's this for?" label beside a member
whose name does not already say it, and read-only in their edit card.

**Swept before deciding a blank was safe** (every place a member's name is shown, client and SQL,
each finding checked a second time). Every member-facing name already falls back to the username
when `first_name` is null: profiles (signed in and public), the menu, chat, calls, presence and
the Circuit board a member makes for themselves. What breaks is an EMPTY STRING. Those fallbacks
are `coalesce`/`??`, which take `''` as a name and draw nothing, and `complete_member_signup`
stores whatever it is given. So the page sends null and never `''`, and a name of only spaces is
blank too.

### 37a. Admin lists show an email prefix for a member with no name — left as is

`list_members` returns `coalesce(first_name, split_part(email, '@', 1))`. For a nameless member,
Admin → Members and the Investments member picker show the login email's local part where a name
would be. It is admin-only (the function raises for anybody else) and repeats the email already
on the row, so nothing is exposed. It is still a fallback to the wrong thing. Fixing it is a
one-line `create or replace` (return the name or null, and let the client say `@username`), so
it needs its own draft and Evan's yes.

**The ask:** draft it, or leave it.

### 37b. `complete_member_signup` stores the name raw — optional hardening

`update_my_profile` stores `nullif(btrim(p_first_name), '')`, but `complete_member_signup` does
not. The page sends null for a blank now, so this only matters for a caller that is not the page.
Same shape as 37a: a small draft if wanted.

### 37c. With #561: its email-confirm path fills a blank name with the username — ✅ DONE 22 Dec 2026

`finishSignup` on `fix/signup-on-email-confirm` set `displayName: text(meta.full_name) ?? username`.
This branch sends no `full_name` for a blank, so after both merge, a member who confirms by email
would get their username stored AS their first name. That looks the same on screen, but it is a
name they did not give, and it shows as filled in their own settings. Whichever merges second
should make that `text(meta.full_name)` (null). Email confirmation is off in production, so
nobody reaches that path today.

✅ **Done in the merge of 22 Dec 2026.** #561 merged first, so this branch took it on when main was
merged in: `pendingOf` reads the name as `text(meta.full_name)` and `Pending.displayName` may be
null. The page writes `full_name` to the account only when a name was given, always beside the
invite token and username the confirm path needs, and hands `finishSignup` the same trimmed-or-null
value on the other path. `AcceptInvite.confirm.test.tsx` has the blank and spaces-only cases for
the confirm path; each new case was made to fail once (the fallback put back, the name stored
unconditionally, the raw field passed, the token left off).

---

## 38. Gemini's UI pass: four calls made on the way (21 Dec 2026)

Part 4 of the 21 Dec overnight queue, on `fix/gemini-ui-polish`. §35–§37 are on #561, #566 and
#570, which this branch does not contain. Each call below has a default already built. A word from
Evan changes it.

**38a. The minion steps aside rather than moving to a free spot.** It now asks what is under its
corner. When that is something a person can press (a button, link, field, slider or tab), it
slides off the edge until the corner is clear. This covers the five rooms Gemini named, and any
other. It also stands one gap above Back to top while that shows, because on a long desktop page
the corner is otherwise empty.

- What this costs on a phone: at 375 the page's own controls run under the corner at most scroll
  positions. The minion is out of sight in Instrument, Paint and the Circuit until you reach a
  clear stretch.
- Measured in the pane before the fix, with a 157 px Blob:
  - 1440: on Chat's Send and message box, Paint's Tools and ⛶, and the Circuit's GitHub and
    LinkedIn links.
  - 375: on Instrument's Capture, Paint's swatches and the Circuit's inputs.
- After the fix: wherever it stayed, nothing pressable was under it.
- The alternatives are a smaller minion on phones, or a tab on the edge that brings it back.
  **Default: step aside.** Say if it should shrink on phones instead.

**38b. Ratings → Pool keeps the circuit picker, switched off.** The picker was left out of the Pool
on purpose, because a pool has its own audience and the picker does nothing there. Gemini read its
vanishing as a fault, and the queue asked to keep it.

- **Default:** it stays on the title line on both tabs. On the Pool it is disabled, and the line
  under it reads "Pools aren't sorted by circuit — each one has its own people", in plain text a
  phone can read.
- The other reading, an enabled picker on the Pool that changes the circuit shared with Reviews and
  the Circuit, would be a control that visibly does nothing. That is why it was hidden.

**38c. A silent visualiser says "♪ Moves when music plays".** Evan's page opens with a Visualiser
block, members only. With nothing playing it drew nothing, which Gemini saw as an empty dark card
under the header.

- The loop is still stopped while it is silent; only a caption was added.
- The caption leaves once a sound is heard, and returns about a second after the quiet settles.
- **Default wording above.** Another option is to draw the block's own art still, when it has some.

**38d. A mirror match names the side, and only a mirror match does.** It reads "Neon Bot (P1) wins",
or "(P2)", or "(CPU)" when the machine plays. Two different names already say who won, so they stay
"Clawbert wins".

- An online bout uses seat order, which both machines share, so both screens agree.
- **Default: tag only on a tie of names.** Say if every win line should carry the tag.

---

## 39. The rest of §33's Main queue: #531, #534 and #536 (21 Dec 2026)

Items 6, 7 and 8 of §33 are built on `fix/main-backlog`. §35 to §38 are on their own branches, so
this section may land before them.

- **6, "· also in this browser" in either case (#531).** Built as decided. The mark is now the same
  case-insensitive match as the question.
- **7, the two park bugs (#534).** Both reproduced in `src/park/ParkRoom.engine.test.tsx` before
  any fix. A creature's 3rd win reconnected the relay (joins 2, leaves 1), and a boss-picker
  change restarted the frame loop (installs 2, cancels 1). Both are fixed.
- **8, the relay's delete by name (#536).** Guarded with `server/lib/forgetRoom.mjs`. On the real
  relay the gap it guards is zero wide today: the room is removed as soon as a save starts. See
  the commit.

**Open, with the default taken:**

- **39a. A slot earned mid-walk still restarts the frame loop once.** It no longer touches the
  relay, but `myMoves` and `myTraits` change with the budget and are the loop's deps. The loop
  clock restarts, so the wanderers jump once. _Default: left alone._ It is cosmetic and rare
  (five times in a creature's life). Fixing it means moving the moves, kit and casts behind refs
  as well, which fits the ParkRoom split better than this branch.
- **39b. The earned jump, glide and weight reach you where you stand, verified by reading only.**
  The effect that gives them to your current creature has no test. The frame loop never runs in
  happy-dom, and earning a slot in `#dev-park` takes a creature with more than four parts and
  three wins. Worth one look in `#dev-park`: a winged creature on its 3rd win should glide at once.

---

## 40. Paint's morph studio: what it does, and three calls taken by default (22 Dec 2026)

Wave 2, Part 1, on `feat/paint-morph`. 〰 Morph sits beside 🎬 Frames. It takes the room over the
way 🗺 Make a map does and tweens between the drawing's own animation frames (`loopFrames`, so a
frame named as a pose is left out), or between three built-in examples when there are fewer than
two. It previews with a scrubber, ▶/⏸, Loop / Ping-pong / Once, a speed (2–30 fps), the in-betweens
per pair (1–24, capped so a morph never passes 120 pictures), and ease in and out. It saves a GIF
through the same paper, painter and encoder as ⤓ Download. Lines pair by layer, then in the order
they were drawn; a line with no partner fades and draws itself in or out.

On the way it found that **every GIF the paint room and the pets room ever exported was on black**,
and every PNG lost its paper colour: the exporter laid the paper and then called a painter whose
first line clears the canvas. The paper now goes underneath after the painting
(`destination-over`, which also keeps rubbed-out paint showing the paper). Measured in the pane
before and after.

- **40a. The morph never writes into the drawing.** It is a preview and a GIF. The obvious next
  step is "make these real frames", which would let a morph be kept, published and walked as a
  creature. Not built, because the in-betweens multiply strokes (thirty strokes over sixty frames
  is 1,800 of a drawing's 4,000), would go to everybody drawing together, and need an undo story.
  _Default taken: preview and GIF only._ Say if you want "Make these frames" and it is a follow-up.
- **40b. A straight rotation shrinks in the middle.** Points move in straight lines, so a line
  turned 90° between two keys is shorter halfway. Fixing that means matching by angle as well
  as position, which is a different tween. _Default taken: straight-line motion._ Adding a key in
  the middle is the workaround, and it is the same advice any tweening tool gives.
- **40c. A "Once" GIF still loops.** Viewers and chat apps loop GIFs whatever the file asks, so
  its last key is held for 1.4 s (the hold a Replay GIF already uses) rather than trying for a
  file that plays once. _Default taken: hold, then loop._
- **40d. A morph GIF is capped by the memory it needs, not only by its count.** The encoder keeps
  two bytes a pixel per picture until it finishes, so 120 pictures at Big is 46MB on wide paper
  and 175MB on Phone 9:16. Past 96MiB (the frames GIF's own worst case, 87MB, with a little room)
  ⤓ Save GIF steps down and asks for a smaller size or fewer in-betweens. _Default taken: refuse
  and say so._ Thinning the pictures or encoding in pieces are both possible; neither is built.

---

## 41. What the first download holds, and what waits (22 Dec 2026, Wave 2 Part 2)

Every room was already fetched on demand. What was left in the entry chunk was mostly the shell
rendering nothing: a call dock with no call, a corner pet nobody had put out, and four dialogs and
a form nobody had opened. Seven of those pieces now load when they are wanted:

| Piece                                | When it loads now                                             | About how much left the entry |
| ------------------------------------ | ------------------------------------------------------------- | ----------------------------- |
| Call dock (with the call's chat)     | When a call starts. Prefetched on idle for anybody signed in. | 39 kB                         |
| Corner pet (with the stroke painter) | When a pet is put out.                                        | 38 kB                         |
| Music dock (with the synth)          | At first render, just after the entry runs instead of before. | 32 kB                         |
| Appearance dialog                    | When opened. Prefetched on idle.                              | 19 kB                         |
| Contact form                         | On the Contact page.                                          | 3.5 kB                        |
| Keyboard help, bug report            | When opened. Prefetched on idle.                              | 2.6 kB, 2.3 kB                |

The figures are attributed minified bytes from the entry's sourcemap. The built entry went from
**442,100 to 307,177 bytes** (148,245 → 101,393 gzipped). Everything that has to run before the first
render went from **843,354 to 708,431 bytes**, measured in the pane as the JS fetched before
DOMContentLoaded on a cold home visit. Total JS after the page settles is about the same:
**1,210,339 → 1,199,286 bytes, in 33 → 56 files**, because the idle prefetch still fetches most
of it, just later. `scripts/boot-graph.test.mjs` keeps all seven out of the entry.

Defaults taken, each easy to change:

- **41a. The music dock is deferred, not gated.** It only appears once something is playing, but
  what it watches (the synth's live voices) is a module store that the dock itself imports, so a
  gate would have to import it anyway. It loads straight after the first render instead.
- **41b. The call dock loads when a call starts**, and is prefetched on idle only for somebody
  signed in, because nobody else can be in a call. The volume the dock used to apply when it
  mounted is still applied at boot, by the gate.
- **41c. A shell piece that fails to load costs only itself.** Before, a chunk that failed (an old
  tab after a deploy, a dropped connection) would have reached main.tsx's last-resort boundary and
  replaced the whole site. Now the call dock, the pet and the music dock disappear quietly, and a
  dialog someone asked for shows "That didn't load" with Refresh and Close. Nothing is retried
  beyond what lazyRetry already does, because `retryLazyPages()` would remount the room you are in.
  (One piece was missed: the visualiser's floating window had nothing round it until 30 Dec 2026, see
  96.)

---

## 42. The client audit of Chat, Feed, Lounge, Circuit and Account (22 Dec 2026, Wave 2 Part 3)

Four readers went through the five areas for unsafe HTML, double submits, keyboard and
screen-reader faults, and 320px layout; a second reader then tried to refute each finding. 28
survived and all 28 are fixed on `fix/client-audit-wave2`. A reviewer then read each group of
fixes and raised twelve points; eleven are fixed here and one is left as a default (42j). A 320px
sweep in the Browser pane found three more (exercise names cut in the Log, and two names that
became buttons under the 24px touch floor), fixed the same way. Every fix has a test that was
seen failing with the fix taken out.

Defaults taken, each easy to change:

- **42a. A person's colour is checked in the client, not yet in the database.**
  `circuit_people.color` is plain text with no CHECK, and the owner of a person can store
  `url(https://…)` in it; every member who opened the Feed would then fetch that address. The
  adapter now lets only a hex colour through. A CHECK on the column (like
  `chronicle_activities_colour_check`) would close it at the source and protect any other client.
  That is a migration, so it waits for a yes. Before writing one, count the rows that would fail
  it: `select count(*) from circuit_people where color !~* '^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$'`.
  **Later on 22 Dec: the CHECK is drafted and the count is 0 of 11. See §62; it was applied on 27
  Dec, after a yes.**
- **42b. There is no Content-Security-Policy.** Neither index.html nor `public/` sets one, which
  is why a stored `url()` could reach another origin at all. An `img-src` and `style-src` policy
  would be a second lock on this whole class. It can break things that work today (picture hosts,
  inline styles are everywhere), so it is a project of its own, not part of this fix.
- **42c. One toast on the page.** Each room still mounts `<Toast/>`; only the earliest one still
  mounted draws, and it draws on `<body>`. Moving to a single mount in App was the other option;
  this one needed no change to the five rooms, two of which (Chronicle, Instrument) are outside
  this pass.
- **42d. Only the top dialog answers Escape and Tab.** Before, Escape in a rating sheet opened
  over a review closed both, and Tab could not leave the sheet's ✕. The rule lives in the shared
  `useDialogContract`, so it also applies to the Appearance dialog, the bug report, the keyboard
  help and the Instrument's panels. No file of theirs changed and none was driven in a browser
  for this; they are covered by the hook's own tests.
- **42e. Ctrl+Z belongs to the Circuit only where the hands are.** With the canvas open the
  Circuit is mounted on every page, and Ctrl+Z in Paint was also reverting the last workout
  logged. It now listens only while the Circuit is the page, and on its own canvas it leaves a
  key that comes from another room's window (or from nowhere just after a press in one).
  **Paint's side is done (23 Dec 2026, on `fix/paint-undo-ownership`).** In a canvas window
  Paint now acts on a key only when it comes from inside its own window, or from nowhere in
  particular while its window is the last one pressed or focused. That covers Paint's own keys
  (Ctrl+Z, Ctrl+Shift+Z, Escape, Delete, Backspace, Ctrl+C/X/V/A), the Try field's keys (W A S D,
  the arrows, F, G, 1 2 3) and the morph studio's Escape. As a page of its own nothing changed.
  Driven in the pane with Paint beside the Log: Ctrl+Z after a press in the Log left the stroke;
  after a press on Paint's title bar it took the stroke; after a press on the bare canvas it took
  the stroke.
  **The Instrument's side is done too (24 Dec 2026, §74).** On the canvas it takes Ctrl+Z,
  Ctrl+Shift+Z and Ctrl+Y only when the hands are in its own window. Its other keys, the letters
  and Space among them, still answer from any window.
  Defaults taken, each a small change:
  - Dragging the bare canvas does not take the keys away from Paint. After a press like that,
    Paint leaves a key another room already answered, so the two do not both undo.
  - A key pressed with the focus on a control outside every window (Tile, Fit all, a nav link)
    is not Paint's.
    **The rest is §90 (30 Dec 2026):** Paint, the Circuit and the profile editor now ask the
    Instrument's question, so a key is answered once, and a minimised Paint answers none.

  **What is left:**
  - The Try field has no typing guard: with it open, W A S D, F, G and 1 2 3 typed into a field
    inside Paint's own window, or into any field when Paint is a page of its own, do not arrive.

- **42f. Typing a number in the Log and changing day within 600ms saves it to the day it was
  typed on.** Before, it was saved to the new day, or dropped. The same save now also runs when
  you leave the Log within 600ms of typing.
- **42g. Exercise names in the phone Log take two lines instead of an ellipsis.** The row height
  does not change.
- **42h. Chat author names are 15px tall and stay that way.** The checker lists them as small
  targets; each has at least 30px clear to the next control, which WCAG 2.5.8 allows.
- **42i. Where Chat puts the focus.** Opening a conversation puts it on Back, not the message
  box, because a text box brings a phone's keyboard up. Back puts it on the row you came from.
  Leaving the Lounge puts it on the list itself, which is now a named group ("Messages").
- **42j. The "↓ N new messages" pill still drops the focus when pressed from a keyboard.** The
  pill goes away once you are at the newest message. Handing the focus to the message log would
  fix it and adds a Tab stop to every conversation, so it is left for a decision.
- **42k. The Windows menu's add/remove rows are plain buttons** named by what pressing does
  ("Add Paint", "Remove Board"), with no checked state. The other option is `role="switch"` with
  one fixed name. Focus returns to the ⊞ button on Escape and on the button itself, and not
  after a mouse press elsewhere.
- **42l. The Log's person chips now look like the site's other toggles.** Giving them
  `aria-pressed` brings the shared `.btn` ring: the chosen chip gains a 2px inner ring and the
  others a 1px edge. Colours are unchanged.
- **42m. The ＋ Kudos picker closes when the focus moves to another control.** In Chrome a click
  on another button now closes it. It ignores a blur with nowhere to go on purpose, because
  Safari does not focus a button on a click. Needs a look in Safari and Firefox.
- **42n. The password form says its own answer, inside its own card.** "Password updated." and
  "Saved." are said by a status line that is on the page before it has words, as the Toast does.
  The sign-in email form's "requested" notice still arrives with its words in it, because its
  card only exists when there is something to say.
- **42o. Review titles and rater names are 36px tall on a phone.** Both became buttons and were
  29×18 and 82×20. A one-line review row is 3px taller, a rater's row 4px. The rater COLUMNS of
  the board need a signed-in account and could not be drawn in the pane, so the header's wrap
  was measured on a copy of the cell under the real stylesheet (91px wide wrapping, 155px not).
- **42p. A circle's name keeps at least 80px.** Below that Rename and Delete move to the next
  line. At the ordinary text size nothing moves; at the 1.3 maximum on a 320px phone the name
  was 19px wide before.

---

## 43. The signed-out front door: the calls taken by default (22 to 25 Dec 2026)

The landing page was rebuilt on `landing/part1-front-door` and the two branches stacked on it
(#586, #593 and #595), and merged in that order on 25 Dec 2026 at Evan's word. Twelve of the
choices in them are Evan's to make, not mine, so each was given the safest default and is written
down here with what it costs to reverse: four from building it (43a to 43d) and eight from the
review pass (43e to 43l).
`docs/2026-12-22-landing-front-door.md` has the audit and the measurements.

**Since then (24 Dec 2026).** Evan answered 43e: the small snake is to hold still under less motion.
It is built on a follow-up branch, `landing/part4-snake-and-polish` (#602), which was not one of
those three. The fix had one choice inside it, which is 43m. A polish pass on the same branch, at a
phone's size, a tablet's and a desktop's, left thirteen more, in two tables of their own after 43m:
43n to 43s, and then 43t to 43z, which came from looking at the page in the light
theme, before the app has arrived, and from the addresses that lead to it. Three more looks at that
branch, on 25 Dec, left no new letter. What they found is fixed, apart from what 43i and the list at
the end of this section say was left. Where a fix was a choice Evan may want back, or made something
written here untrue, the paragraph it belongs to says so with that date.

| #   | What                                                   | Default taken                                                | To reverse                                                                                  |
| --- | ------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| 43a | The headline's first sentence                          | Moved out of the headline, into "How is it built?"           | One line in `src/site/homeContent.ts`, and one test                                         |
| 43b | The picture a shared link shows (`og-image.png`)       | Left exactly as it is                                        | Nothing to reverse. A new picture is a file swap, and its size is checked by a test         |
| 43c | The Lab's copy names six toys                          | Names them: bubbles, lava lamp, pond, fireworks, chess, pool | Edit `LAB` in `src/site/showcase.ts`; a test fails if a named toy leaves the Lab's own list |
| 43d | The one-sentence description search and chat apps show | New wording, in `site.description`                           | One string in `src/config/site.ts`; a test keeps the five places it appears in step         |

**43a, the headline.** It read "The internet’s number-one Claude Maxer. Creating fun tools that
anyone can use, together." The page is read by family and by hiring managers, and the largest words
on it needed three things some of them do not have: what Claude is, what maxing is, and that it is
a joke. So the headline is now the second sentence alone, and the first one opens the last
paragraph of "How is it built?", next to the sentence that explains it: "The internet’s number-one
Claude Maxer: I work with AI the whole way through, so this site is also a record of what building
that way is like." Nothing was deleted and no words were put in Evan's mouth.

To put it back, set `hero.heading` in `src/site/homeContent.ts` to the old string. Two things
follow it and both are tested: the `<noscript>` heading in `index.html` must say the same words
(`landing.meta.test.ts`), and `showcase.test.ts` has a list of words the top of the page may not
use, which includes "claude": delete it from the list if the joke goes back.

**43b, the link preview.** `public/og-image.png` is 1200×630 and its alt text is "Evan Cook — IT,
systems and web development". It was not touched: making a new one means choosing how Evan
presents himself, and it cannot be previewed properly until the design is settled. What changed
around it is that X now shows it large (`twitter:card` was missing, so it showed a thumbnail).
**Worth doing once the page is approved:** a new picture that shows the page as it now is, with the
alt text rewritten to match.

**43c, the toys named in the Lab feature.** The copy says "Blow soap bubbles, stir a lava lamp,
ripple a pond, set off fireworks" and "chess, pool and a table of card games against the
computer". All of those are in `src/sections/labDemos.tsx` today and a test keeps them there. What
no test here can see is the owner's hidden flag in the Lab's catalog: if Evan hides one of these
six from visitors, this sentence names a toy they cannot find. It deliberately never says how many
toys there are.

**43d, the description.** "Tools and toys I build for my friends and family: a workout league,
film ratings, a paint studio, a synth, minions you draw, and a lab of toys. Most of it works
without an account." The page used to carry two different ones — "One React app with a workout
board, film and game ratings, a synth, a paint studio, a visualiser, profiles and Snake…" for a
search engine and a shorter one for a shared link — and neither mentioned minions, the park or the
Lab. There is one sentence now, in the page's description, both link previews and the installed
app. It is written in Evan's voice but it is not his sentence, so it is his to reword.

**Eight more, found by the review pass (23 Dec 2026).** None of these is a fault that was left in:
each is either in a file this work was told not to touch, or a matter of taste, and each has the
default that changes least. The proposed fix is written down where there is one, so that saying
"yes" is the whole job.

| #   | What                                                                              | Default taken                                       | To change it                                                                    |
| --- | --------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| 43e | ~~The small snake among the demos plays itself under less motion~~ ✅ DONE 24 Dec | It holds still now, and a press moves it one square | Built on the follow-up branch; the choice inside it is 43m                      |
| 43f | The hero's note grid cannot be played from a keyboard                             | Left alone: it is the Instrument's small version    | A new label (one line), or a real grid (a morning), below                       |
| 43g | "Accounts are by invitation" does not say how to get one                          | Says only that, which is true                       | One sentence in `src/site/showcase.ts`                                          |
| 43h | Small coloured words are darker in the light and alt themes                       | Mixed until they pass 4.5:1, and no further         | Two percentages in `src/site/landing.css`; a test fails under 4.5:1             |
| 43i | "Résumé (PDF)" prints the whole home page                                         | Made readable on paper; still the whole page        | A print layout of its own is a design job                                       |
| 43j | Two toys come before the heading that names them                                  | Left: each has a label of its own                   | Swap two blocks in `src/sections/EvanCook.tsx` and keep the look with css order |
| 43k | "Done — back to Minions" for somebody who never was there                         | Left alone: it is Paint's sentence                  | One string in `src/sections/PaintRoom.tsx`                                      |
| 43l | A failed fetch of the pictures is silent                                          | Empty boxes with their names, and the page goes on  | A line of words in the box, below                                               |
| 43m | Under less motion, what a press on the small snake does                           | One square for each press, and no clock at all      | A few lines in `src/site/HomeSnake.tsx`, below                                  |

**43e, the snake.** ✅ DONE 24 Dec 2026, at Evan's word. `src/site/HomeSnake.tsx` asks now, and for
a visitor who asked for less motion the board has no clock: `src/site/landing.snake.test.tsx`
holds it, and `docs/2026-12-22-landing-front-door.md` has what was measured. What follows is the
finding as it was written on 23 Dec.

The page had small toys before this work: keys and a note grid in the hero,
and among the demos a snake that plays itself. The two toys added here and all four creatures hold
still for a visitor who has asked for less motion. The snake does not: `src/site/HomeSnake.tsx`
starts its loop whenever it is on screen and never asks. Measured in the pane on 23 Dec 2026 with
the site's own switch on and each picture on screen: five readings a second apart were five
different pictures for the snake, and one picture each for the bubble sky and the park. (With
motion allowed the sky gave five, which is how the reading is known to see motion.) Snake was on
the list of things not to touch, and I read that as covering its small version on the front page.
**Proposed:** read `useMotionReduced()` in that file, and when it is set paint the board once and
start the loop only after a key or a tap. The creatures do the same thing with `energy={0}`
(`src/site/drawn.tsx`), and `landing.a11y.test.tsx` has the test to copy (it counts animation
frames).

**43f, the note grid.** `src/site/HomeSequencer.tsx` is one picture (`role="img"`) that listens
for a pointer and nothing else, labelled "A short tune on a grid — tap a square to add a note". So
a keyboard cannot add a note, and a screen reader is told to tap a picture. **Proposed, small:**
change the label to say what it is, "A short tune on a grid", and leave adding notes as an extra
for a mouse or a finger. **Proposed, proper:** make it a grid of sixty buttons with one tab stop,
arrow keys to move and Space to toggle. Left alone because it is the Instrument's small version,
which this work was told not to edit.

**43g, the invitation.** Step three says "Walking in needs an account, and accounts are by
invitation. Drawing is open to everyone." That is held to the code by a test: the invite page is
the one place an account is made. It does not say "ask me for one", because that sentence invites
strangers to write to Evan, and whether he wants that is his call.

**43h, the accent colour.** In the light and alt themes the accent colour is a fill, not an ink:
small words in it measured as low as 2.6:1 in light and 2.3:1 in alt against the page, and 4.5:1 is
the line. The landing page has an ink of its own now (`--lp-ink`): the accent itself in dark, and
the accent mixed toward the text colour in light (60% accent) and alt (50%). Ten points more accent
fails in both. It is the least change that passes, and it is still a change to how the page looks in
two themes, which makes it Evan's to look at. `landing.contrast.test.tsx` fails if either mix is
weakened.

**43i, the printed page.** "Résumé (PDF)" prints this page. From the dark theme that was
near-white words on white paper, the headings at 1.15:1. Paper now gets the light theme's colours
and the two toys' buttons are not printed. It is still the home page on paper: the hero's keys,
the About questions and the skill chips all print. A résumé with a layout of its own is a design
decision, and a bigger job than a fix.

**Added 24 Dec 2026.** The button asks the browser to print, and nothing here could check what a
browser inside another app does with that: the one a link opens in from Instagram, LinkedIn or a
mail app. If one of them ignores the request, the button does nothing there. Not seen, so not
changed. A real PDF behind the button would work anywhere, and making one is the design job above.

**Added 25 Dec 2026.** Printed to a file from Chrome and looked at, a sheet at a time. Two things
were wrong and are fixed (`src/site/landing.css`, under `@media print`). The app's bottom bar was on
the paper: Home, Games, Say hi and Menu across the foot of the first sheet, and a blank band through
the words on every other one, which `main` does as well. And on US Letter paper the second sheet was
two thirds empty, because the three steps were one piece and a printer carries a piece that does not
fit over whole. The goodbye at the end is kept in one piece, or "Say hello" is alone on the last
sheet, and the little profile page asks to be printed with its colours, since it is made of them. It
is still seven sheets of Letter or six of A4. **Four things were left for whoever gives the résumé a
layout of its own:** the sheets give no address and no email; the two icons in the footer are nearly
white on white when they are printed from the dark theme; the small snake's board comes out
stretched, its round apple an oval; and a demo's name can be the last line on a sheet, with its
words at the top of the next.

**43j, the reading order.** In step one the creature and its four switches come before the step's
heading, "Draw a minion", and in the Lab feature the sky and its two buttons come before its
heading, "A room of small things to poke at". By eye that is right: picture first, words beside it.
By ear the controls arrive before the words that say what they are for. Each group has a label of
its own ("Its layers. Press one to rub it out, and again to draw it back."), so nothing is unnamed.
Swapping the order in the markup and putting the look back with css `order` would read better aloud;
it also changes the Tab order, which is why it was not done without asking.

**43k, Paint's goodbye.** The doors in steps one and two open `#paint?make=minion` and
`#paint?make=map`, the addresses the Minions room uses to send somebody to Paint on an errand.
When the errand is done Paint takes them to Minions, and the map maker's closing button reads "✓
Done — back to Minions". For a visitor from the front door that is the right room, since what
they made is in it, and the wrong word, since they have never been. Paint is not this work's to
edit. **Proposed:** "✓ Done — see it in Minions". (Since section 91, somebody a game sent to make a
minion is taken back to that game. The front door's own doors still end at Minions.)

**43l, when the pictures do not arrive.** The creatures and the park's ground are fetched on their
own now (`docs/2026-12-22-landing-front-door.md` has why and what it saves). If that fetch fails,
after the same retries every room gets, the page keeps the empty boxes with their names, the
grass, and every word and button. Nothing says "couldn't load" and nothing offers "try again":
that is what the shell does for its own fetched pieces (`ShellPiece`), and the page reads sensibly
without its pictures. The cost is that step one still says "Press a part to rub it out" over an
empty box. One console line is written for each picture that failed, seven on the full page.

**43m, what a press does to a snake that is holding still (24 Dec 2026, with the fix for 43e).**
For a visitor who asked for less motion the board has no clock. A tap or an arrow key moves the
snake one square, a held key counts once, and nothing moves on its own. A finger that lands on
the board and scrolls away is not a tap, and moves nothing. The line under "Play Snake" says so
for that visitor: "It moves one square each time you tap, toward where you tapped. Once you have
tapped it, the arrow keys work too." (Until the board has been tapped the arrow keys are the
site's, and left and right change rooms.) The other way to fix 43e was the one proposed above, to
start the loop at the first press. It was not taken because of what happens next: six seconds
after the last press the board takes itself back and plays on, in front of somebody who asked it
not to. One square a press cannot do that. The cost is a slower game than the one behind the
door. **To change it:** in `steer`, start the loop where it now takes one step, and decide what
the hand-back does under less motion. `src/site/landing.snake.test.tsx` has a test for each half
of the present answer.

**Six more, from the polish pass (24 Dec 2026).** The first two are choices inside something that
was fixed. The next three were found and left, because each is either a matter of taste or in a
file this work was told not to touch. The last is wording that was changed and that Evan may want
back. `docs/2026-12-22-landing-front-door.md` has the rest of the pass, how it was checked, and the
sizes behind 43n.

| #   | What                                                                                          | Default taken                                    | To change it                                                 |
| --- | --------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------ |
| 43n | What a phone shows first under the heading: the sentence or the toys                          | The sentence, on a screen 740px tall or more     | Delete one block in `src/site/landing.css`; its tests follow |
| 43o | A second turn inside one square of the small snake                                            | Refused, where it used to end the game           | Remember it instead: a few lines in `src/site/HomeSnake.tsx` |
| 43p | After a press, the hero moves for a visitor who asked for less motion                         | Left: the press is theirs                        | A design call, below                                         |
| 43q | The hero's note line stops if "reduce motion" changes mid-tune, and a tap does not restart it | Left alone: it is the Instrument's small version | One line in `src/site/HomeSequencer.tsx`, below              |
| 43r | Two phrases in "About me" that a newcomer may trip on                                         | Left: they are Evan's own words                  | Three strings in `src/site/homeContent.ts`                   |
| 43s | Thirteen sentences and a link that were not true                                              | Reworded, and the link repointed                 | The old wording of each is below, one string apiece          |

**43n, what a phone leads with.** Since 9 Sept 2026 a phone has put the toys before the paragraph,
because the paragraph ran to twelve lines then and pushed the keys 850px down. It is two lines now
("Tools and toys my friends and family use every day. Everything here is live — press
something."), and at 360 by 800 it sat 1,062px down, under both of the things it is about. The
first screen was a heading, some buttons and an instrument, with nothing to say what any of it
was. On a screen 740px tall or more the paragraph now goes back between the heading and the
buttons. Measured at 360 by 800 with it there and the page at its very top: the sentence at 192, the
buttons from 254, the keys from 477 to 539, and the whole note grid above the bottom bar, which
starts at 734. (The page opens scrolled down by 14px, so on arrival all of it but the bar is that
much higher.) A shorter phone keeps the order it had, because there the sentence would cost the toy
its place: at 320 by 568, with the page at its very top, the keys would start at 501, and the bar
starts at 502. "In here" stays under the toys on every phone. **What is not known** is how much of
the screen a real phone's own bars take, because the pane has none. The line is drawn with room for
them: on the shortest screen that gets the new order, 360 by 740, there is 135px between the bottom
of the keys and the bar with the page at its very top, and 149 as it opens. **To go back:** delete
the `min-device-height` block in `src/site/landing.css` and the tall-phone cases in
`src/site/landing.320.test.tsx`, and in the test there that asks how tall the SCREEN is, change the
count from one to none. Where the keys are on each phone is written down in
`src/site/landing.pill.test.tsx`, and would need measuring again.

**Added 25 Dec 2026: with a browser's own bars showing.** Those and the phone's own take about 110
to 190px of its screen. In a window of about the size that is left, the eight keys are on the first
screen on every phone tried but the first iPhone SE (320 wide), where they are under the bottom bar,
as they were before. What gives way is the note grid: two of its five rows are there on an iPhone
14, an iPhone 15 and a small Android, where the order before had three and part of a fourth. This
order also put the keys where the app's sound pill came up, which is fixed (the end of this
section).

**Added 24 Dec 2026: the largest text.** The site's own Text size control runs from 85% to 130%.
At 130% on a phone the heading and the buttons take more room. At 360 by 740 the keys are only just
on the first screen: 604 to 666 on the screen in Chrome, with the bar starting at 662. "See my work"
and "Résumé (PDF)" share a line there with 4px to spare, and on a phone where they do not fit the
keys go under the bar. At 320 by 568 the keys are not on it (610 to 672, with the bar at 490).
Nothing ran off the side and nothing was cut off at either size, and at 85% the keys were above the
bar on both. A first visit is always at 100%, so only somebody who made the text bigger themselves
meets this, which is why it was left. (Measured again on 25 Dec, when the buttons had been put in
the page's own typeface, which is narrower. The foot of the little profile page was cut off by 2px
then, at both sizes, and is not now.)

**43o, two turns inside one square.** Found while testing the snake's taps, with motion allowed.
The board checked a turn against the turn before it, not against the way the snake last moved. So
two quick presses, Up and then Left while heading right, each passed, and together they pointed
the head at its own neck: the game started over under somebody who had only turned round, which
is how anybody turns a snake round. A turn is checked against the way the head last moved now.
The second press is refused, the first stands, and Left is a fair turn a square later. The other
answer is to remember the second press and take it after the first, which is what a full game of
Snake does and feels better to somebody who plays it. Refusing was the smaller change. **To
change it:** keep the refused turn in `steer` and take it at the end of `step`.
`src/site/landing.snake.test.tsx` has the test for the present answer.

**43p, the hero after a press, for a visitor who asked for less motion.** Loaded with less motion
asked for, nothing in the hero moves by itself. Press a key or tap the grid and it does: the note
line runs until fifteen seconds after the last tap (`QUIET_AFTER` in
`src/site/HomeSequencer.tsx`, whose own note says "it must still run once somebody has tapped, or
their notes would never sound"), the strings shake, and the picture underneath draws the sound
(`src/site/HomeViz.tsx` never asks about motion). One reading is that this is right: the visitor
pressed it, and what moves is the sound they asked for. The other is the one the visualiser's own
room takes, which shows the same visitor "Paused — animations are off." That makes one sentence in
the hero untrue for them: "Put a whole song through the visualiser and it does the same to that,
with depth and 3D." The room does say why it is paused and how to change it, so nobody is left
stuck. **If the hero should hold still too:** `HomeViz` can ask `useMotionReduced()` and draw one
frame, and that invitation gets a second wording the way the snake's did (`lineStill` in
`src/site/tryThese.ts`; the hero prints `t.line` itself, in `src/sections/EvanCook.tsx`). The note
line is the Instrument's small version and was not this work's to change.

**43q, the note grid and the motion switch.** `src/site/HomeSequencer.tsx` keeps "is the line
running" in a ref, `visible`, and the effect that owns the timer is rebuilt whenever the answer
about motion changes. Its cleanup stops the timer and leaves the ref saying "running", so the
rebuilt effect finds nothing to start.

Seen on the built page on 24 Dec 2026, in both directions: tap a square, and while that tune is
still playing change "reduce motion" without pressing anywhere else on the page. The line stopped
where it was, and a further tap sounded its own note and did not start it. With less motion on, a
press somewhere else and then a tap on the grid brought it back. With motion allowed it took a
press somewhere else and then scrolling the grid off the screen and on again. A mouse or a finger
on the menu does not meet this: the press that opens the menu ends the tune first, and with no
tune playing the switch does what it should, both ways (also seen). What does meet it is the menu
worked from a keyboard, or the device's own setting changing while a tune plays.

**And on the dev server the line never starts at all**, for the same reason: development mounts
every effect twice, and the second mount finds the ref already set. Seen there the same day: six
readings in one place, and five more after a tap. It is not what a visitor gets. On the built
page the line runs from the first second, and under less motion it holds still until a tap, as it
was written to.

**Proposed:** `visible.current = false` in that cleanup. It is one line, in a file this work was
told not to touch, and it is the shape CLAUDE.md §2 describes: a ref used as a guard, and a
cleanup that leaves it set. That section's sweep of 21 Nov 2026 found none of these. Its query was
for a ref set to `true` in an effect with an empty dependency list, and this one is set to a
computed value in an effect that has two dependencies.

**43r, two phrases in "About me".** "A single HTML file", which is there twice, is how a
developer says it; "a single web page" says the same thing to a friend or a parent. And "Nothing
here started as a project" is part of the answer to "How did I get into this?". Whoever opens that
has been past Snake's own write-up, which is further up the page and begins "My first project
here". All of it is Evan's own, about his own work, so none of it was touched.

**43s, thirteen sentences and a link.** Each was untrue, or had stopped being true, and each was
changed. The old wording is here so that it can be put back.

On the page itself (`src/site/tryThese.ts`):

- **The Ratings tile** said "When nobody can decide, everyone throws an option in and the wheel
  picks. Give it a spin — my list is already in there, and what I thought of everything we have got
  through." The films and the pool left the public board on 30 Oct 2026, and since then a visitor
  who followed the door found "Nothing rated yet" and "No pools yet". It says now: "When nobody can
  decide, everyone throws an option in and it picks one. Start a pool, add a few options and let it
  choose. No account needed, and your pool stays on your device." The tile also opens the pool
  (`#ratings?tab=watchlist`) where it used to open the empty list. Tried signed out on 24 Dec: a
  new pool, two options and "Pick for us" all work with no account and are kept in the browser.
- **The line over the demos** said "Each one is a small live piece of a real room — have a go, then
  open the proper one." Some of them are pictures. It says "Each one is a taste of a real room. Some
  you can play with right here, and every one links to the real thing."
- **The profile tile** said that from somebody's page you can "add them, message them, call them, or
  draw and play together". A call can be joined from there and not started, and drawing together
  begins in Paint. It says "add them, message them, join their call or challenge them to a game".

In the write-ups (`src/sections/work.ts`):

- **"Play now"** on Snake's went to `#snake`. Pressed from the home page that landed on the Games
  menu, a list of games. It goes to `#games?play=snake`, the address the tile beside it already
  used.
- **The Circuit's, twice.** "We rate the movies we watch together in the same place", and "Reviews
  and a voting pool for picking movie night". Both live in the Ratings room now. They say "together
  too, in the Ratings room next door", and end "in Ratings".

In the skills card (`SKILL_NOTES`, the same file):

- **React** said canvas mode "pops any page into its own floating window". A few pages do not open
  in windows and a phone has no canvas mode. It says "turns most pages into floating windows".
- **TypeScript** said "Every file." The relay, the scripts and the service worker are JavaScript,
  the Lab's graphics programs are in the graphics card's own language, and the card invites the
  reader to go and look. It says "Nearly every file in the app."
- **Canvas** said "the scratch pad further up this page". In canvas mode the card is a window of its
  own, with no page above it. It says "the scratch pad on the front page".
- **Supabase** said "Accounts, database, realtime and storage." Pictures, and the recordings people
  send in a chat, are files, and files are kept in Cloudflare R2. A song somebody keeps is a row in
  the database. Nothing here uses Supabase's own file storage. It says "Accounts, database and
  realtime."
- **Realtime** said two people painting see each other's strokes "as they draw them". A stroke is
  sent when the pen lifts. It says "as they finish them".
- **ESLint** said "Runs on every commit, so a diff is never half formatting and half change." That
  is Prettier's doing. It says "Runs on every commit, and again before every push, where a single
  warning is enough to stop it."
- **Prettier** began "Same —", meaning the ESLint note, and the card shows one note at a time. It
  begins "Runs on every commit —".

And **with scripts off** the page said "or read how it is built instead:" above two links, one of
them LinkedIn. It says "or find me here instead:" (`index.html`).

**Added 25 Dec 2026: more of the same, from the second review.** The old wording is here too.

- **The Circuit tile** said "Open it and my real numbers are there to mess with — log, total, drag
  it about." It opens on a person called Example, with Evan as the button beside it, and on a phone
  nothing on that board can be dragged. It says "It opens on an example to mess with, and my real
  one is beside it, under my name."
- **The Paint tile** ended "The studio behind it has layers, frames, undo, and room for two people
  on one canvas", right under "No account, no install". Drawing together is done in a call, and
  calls are for members. It ends "layers, frames and undo, and members on a call can draw on the
  same page."
- **Two tiles were wrong for a member.** "Nothing you do touches ours" is a visitor's sentence:
  signed in, what somebody logs on the board is kept and counts. And a member's pool is kept with
  their account, not on their device. Both tiles have a line of their own for somebody signed in
  (`lineMember` in `src/site/tryThese.ts`). What those rooms do for a member was read in the code
  and not tried with an account.
- **"Try the demo"**, on Dollar-a-Day, came just above "Nothing here is a demo of something else",
  and on a phone the two are on the screen together. The button says "See it with sample numbers",
  and Evan's sentence is as it was. Somebody signed in does not get the button: for them the room
  behind it is the family's own fund, and a member who is not in it is sent straight back Home.
- **"How is it built?"** said "you can pop any of them into its own floating window". A phone has no
  windows and a few rooms never open in one. It says "on a computer you can pop most of them into a
  floating window of their own".
- **"In here"** listed "a synth", which is not a word everybody has, and no room is called that. It
  lists "an instrument to play", and so does the page with scripts off. The description a search
  engine shows still says "a synth" (43d).
- **The picture of a profile** had "add · message · call" in small type beside the sentence that had
  just stopped saying it. It has "add · message · challenge", which are its buttons.
- **The small snake** told a screen reader "click or tap it, then steer with the arrow keys". Tab
  stops at the board and the arrow keys work from there. It says "tap it or press an arrow key to
  steer it".
- **"Open Lab"**, under the bubbles, opened the Lab on whichever toy that browser had open last,
  which for somebody new is Swarm. It opens on the bubbles (`#lab?demo=bubbles`). Somebody who had
  another toy open last gets the bubbles by that door as well, and their own by any other.

**Seven more, from the same pass (24 Dec 2026).** These came from looking at the page in the
light theme, before the app has arrived, and from the addresses that lead to it. Each has a part
that was changed and a part that was left, and each paragraph says which is which.

| #   | What                                                           | Default taken                                                          | To change it                                                 |
| --- | -------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------ |
| 43t | The two drawn toys could hardly be seen on a light page        | A second set of paints for a light page; the dark page's are as before | `src/site/toyInk.ts`, below                                  |
| 43u | Twelve keys in the hero shared five names                      | "Play C", "Play high C", "Play top C"                                  | One line in `src/site/HeroPlay.tsx`                          |
| 43v | When the synth's file is fetched, and what a failed fetch does | At the first press; a failure is silence                               | `src/site/homeSynth.ts`; three things left, below            |
| 43w | A phone set to silent may play nothing                         | Not checked: there is no iPhone here                                   | A line of words, or a change in the synth, below             |
| 43x | What a visitor sees before the app has arrived                 | The right theme from the first paint; still an empty page until then   | Delete one script in `index.html`; the rest is a design call |
| 43y | A mistyped address, and two old ones                           | A page of our own for a wrong path; the old fragments open Home        | `public/404.html`; the fragments are the shell's, below      |
| 43z | Home in canvas mode                                            | Its project windows open, and no dead button; no showcase there        | Two words in `src/sections/EvanCook.tsx`; the rest is design |

**43t, the paints.** The small snake and the scribble pad are drawn on a canvas, in colours
written into their files, and those colours were chosen on the dark page. On the light theme,
which is what a first visit gets on a device set to light, the pad's yellow ink was 1.02:1 against
its own ground and its green 1.19:1 (184 of its 360 hues were under 2:1), and the snake's head was
1.62:1, fainter than its body. Each toy now asks whether the page is light and paints from one of
two sets (`src/site/toyInk.ts`), and paints again if the theme changes while it is open. On a
light page the pad's ink is `hsl(h 80% 28%)`, 3.28:1 at its faintest, and the snake's head is
`#117a3f` with a `#1f9451` body (4.62:1 and 3.31:1). The apple is the same red on both. The dark
page's paints are exactly as they were: head `#37d67a`, body `#2aa85f`, ink `hsl(h 85% 62%)`.
**Two things were left.** The dark pad's blues are under 3:1 and always were (2.70:1 at the
faintest in dark, 2.56:1 in alt). Raising them changes how the dark page has always looked, so
the test holds them where they are and says so, instead of pretending they pass. And the snake's
tail thins toward its far end on every page, by design: by hand sum the last squares of a long
tail are about 1.7:1 on the light board and 2.2:1 on the dark. **To go back:** make `snakePaint`
and `padInk` ignore what they are asked. `src/site/landing.contrast.test.tsx` then fails on the
light page, which is what it is for.

**43u, the keys' names.** The hero has twelve keys and five note letters, so a screen reader was
told "Play C" three times and "Play D" three times, and somebody who works a page by voice could
not ask for one of them. They are "Play C" to "Play A", "Play high C" to "Play high A", and "Play
top C" and "Play top D" now. What is printed on the keys has not changed. "High" and "top" are my
words for the second and third time round the five notes. `src/site/landing.a11y.test.tsx` fails
if two things to press on the page share a name. **Left:** the line under the keys begins "Press a
key", which on a desktop can be read as a key on the keyboard, and the letter keys play nothing
(each key on the page is a button: press it, or Tab to it and press Enter or Space). It is Evan's
sentence and was not touched. **Added 25 Dec 2026:** a key could be asked for by its name and still
not play. Chrome tells the page about such a press the way a mouse would, and there it did. Firefox
sends it a touch and a mouse click, and none of the pointer events the keys were listening for. They
play there now (`isByName` in `src/site/press.ts`). It was tried by having Windows' own
accessibility service press "Play E" in Chrome, and Firefox's own press it in Firefox. Safari has
not been tried.

**43v, the synth's file.** The synth is a file of its own (22 kB, 7 compressed), and the front page
asks for it when a toy is first played and not before (`src/site/homeSynth.ts`). Two things in that
were wrong and are fixed. The note grid asked for the file the moment it was on the page, by asking
to be told about "stop", before anybody had pressed anything. It waits now, and is told when a press
on this page brings the file. And when the file failed to arrive, every press of a key after it
raised an error that nothing caught. A failed fetch is silence now, and it is kept for the life of
the page, because a browser does not ask twice for a module it failed to get.
`src/site/homeSynth.test.ts` holds both. **Three things were left.** (1) After a failed fetch the
keys are silent until the page is reloaded, and nothing says so. A line of words would need a place
in the hero. (2) The note grid's own clean-up still asks for the synth when the page is left, which
fetches it if nothing else had (`src/site/HomeSequencer.tsx`, not this work's to edit). (3) All of
this keeps the synth out of the first download and no more than that. The app's sound dock is on
every page and imports the same file (`src/audio/AudioDock.tsx`, drawn by `src/App.tsx`), so the
file follows on every page once the app has started, whatever the front page does. Whether the dock
should wait for a first sound is the shell's call.

**Added 25 Dec 2026: a browser that cannot make a sound at all.** Some have no Web Audio, or have it
switched off, as Firefox can. The synth throws there at the first note. Asked for by a key that was
an error in the console. Asked for by the note grid it came up through React, and a quarter of a
second after one tap the whole front page was the "That page had a problem" card. `main` does that
too (tried in Safari's engine, which has no Web Audio on Windows, and in Chrome with it taken away).
It is silence now, the page stays, and the mistake is still written in the console.

**43w, a phone on silent.** Not checked, because there is no iPhone here. As far as I know, an
iPhone with its ring switch set to silent also mutes sound made the way this page makes it, and
the hero's first words are an invitation to press something and hear it. A visitor in that state
would get keys that light up and no sound, with nothing to say why. If that is what happens, the
two ways out are a line of words on touch screens ("No sound? Check the silent switch.") and
asking the phone for the kind of sound that ignores the switch, which is a change in `src/audio/`
and not this work's. Worth one try on a real phone before either.

**Added 25 Dec 2026: the first tap.** A browser lets a page make sound once somebody has asked for
some. On a touch screen a finger going down does not count as asking, and the finger coming up
does. The keys and the note grid play on the way down, so the first tap on a phone is played to an
engine that is still asleep. Measured in Chrome with a touch screen: not allowed at the press,
allowed at the lift, and the sound running 0.02 seconds after it. Chrome goes back and wakes the
engine by itself. Whether Safari on a phone does is not known here, so the hero now asks again on
the lift (`lift` in `src/site/HeroPlay.tsx`). One try on an iPhone answers both questions: tap a
key and listen, with the switch on and then with it off.

**43x, before the app arrives.** The stylesheet reaches a browser before the app does, and with
no theme named it paints the dark one. Measured on the built page with the app's script held
back: a device set to light got a dark page with nothing on it (rgb(8, 8, 15)), and it turned
white only once the app had started. A visitor whose device is set to light got that on every
visit, for as long as the script took to arrive. A few lines in the head of `index.html` now name
the theme first, by the rule the app itself starts with, and for the light theme the bar a phone
draws round the page follows. Measured the same way afterwards: a light device with nothing saved
gets white from the first paint, a saved dark or alt choice gets its own ground on a light
device, and a saved light choice gets white on a dark one. Somebody with a palette of their own
is left exactly as before, because the app paints that one itself. `src/site/landing.meta.test.ts`
reads the app's rule out of `src/App.tsx` and runs the two side by side, so the copy cannot drift
without a test failing. **To go back:** delete that script and its tests. **What was left** is
that the page is still empty until the app has arrived, which is about 733 kB of script in three
files (225 kB gzipped). A few words written into the page itself would show sooner, but which
words depends on who is looking: a member who opens the bare address lands on Feed, and a shared
link opens some other room, so a heading painted early would be the wrong one for both.
**Proposed:** the name, the headline and the sentence under it, written into `index.html` and
shown only when that same early script finds no saved sign-in on the device and no room in the
address. React clears them when it draws the real ones. It changes what everybody's first moment
looks like, and on a wide screen the words would move a little when the toy arrives beside them,
so it wants a look from Evan first.

**Added 25 Dec 2026: the wait is shorter.** Drawn in two goes, the top of the page and then the
rest (`src/site/Later.tsx`), the first words come at 2.2 seconds on a slowed phone. The site took
2.35 before any of this, and the three parts merged without this branch take 2.7. The notes have how
it was measured. The proposal above would still be the bigger gain, since most of what is left is
the script on its way.

**And the same script names the text size.** Somebody who had changed the site's Text size got the
page at the normal size first, and then at theirs, with everything under the heading moving: on a
phone at 130% the heading came up at 29.6px and went to 38.5. The site as it is does the same. The
size is named before the first paint now, by the app's own rule and for whichever room is opened,
and the same test runs the two side by side.

**43y, a mistyped address, and two old ones.** Every room is a `#fragment` of one page, so an
address with a path on the end is nearly always a mistake, and the host answered those itself.
Asked on 24 Dec 2026,
`evancook.dev/resume` and `evancook.dev/projects` both came back 404 with the host's own grey
"Page not found · GitHub Pages", and no way on but editing the address. `public/404.html` is ours
now: the name, "That page is not here.", and one link to the front page. It follows the device's
light or dark setting, needs no script, and asks not to be listed by a search engine. **Not
checked, and it cannot be until it is deployed:** that the host serves it. That is what the host
documents for a file of this name at the top of a site. **Left:** the old addresses `#resume` and
`#projects`, which the sitemap used to list. Both open Home at its top, because a fragment that
names no room is read as Home, and Home is where the résumé button and the projects now are.
Taking `#projects` straight to the showcase would mean scrolling there on the way in, which is the
shell's to do: an alias in `src/nav/places.ts` can only name a room, and Home is already the room
it opens. (1 Jan 2027: `/resume` is a real path now, which opens Home. See
`docs/2027-01-01-resume-path.md`.)

**43z, Home in canvas mode.** Canvas is a switch in the menu on every page, and what it makes of
Home is seven windows: Intro, About, Skills and one for each of the four projects. Two things in
them were broken and are fixed. Each project's window held one closed line, "What went into …", and
nothing else: the write-up was folded as though a demo sat above it, and in a window none does. They
open on the write-up now, which is what the fold's own rule already said to do. And the Intro
window's first button, "See my work", scrolled to a part of the page that is on no window, so it did
nothing. It is not shown there now. `src/site/landing.a11y.test.tsx` holds both. A third was
smaller: with that window open, somebody who switched on "reduce motion" went on getting moving
strings until it was closed. They stop now (`src/site/landing.hero.test.tsx`). **Left:** none of the
showcase is in canvas mode. The loop (draw a minion, draw a park, walk in), the Lab, the toys and
"Try these" are on no window. And the page's own rules for the hero are written under `.home-page`,
which a window is not inside, so the Intro window has the new words in their new order, and the old
colours and type sizes: its small green links are still the plain accent there (rgb(22, 163, 74) on
white in the light theme, which is 3.3:1 by sum; 43h is the fix it does not get). The missing
showcase and those faint links are the same on `main`, and a visitor has to turn Canvas on to meet
them. Making windows of the showcase is a design job, because each piece needs a look at how it sits
in a small box. And the button to the sample fund, which a member no longer sees on the page (43s),
is still in its window for them, because the app makes the windows without saying who is there
(`homePanes()` in `src/App.tsx`).

**Things noticed and left alone**, none blocking:

- `public/sitemap.xml` listed five addresses, four of them `#fragments` and two of those
  (`#projects`, `#resume`) rooms that no longer exist. A crawler treats `/#anything` as `/`, so it
  now lists the one address the site has.
- "Skip to content" (in `src/App.tsx`, which this work does not touch) points at `#content`. On the
  home page that works. From another room the router reads an unknown hash as "home", so the link
  may change rooms rather than skip. Not verified, not changed: it needs a look at the router, and
  App.tsx is outside this thread's scope.
- On every other page of the site the content moves by five or six pixels just after it loads. The
  page is padded by the height of the bar at the top, and `src/index.css` guesses 54px until the
  bar has been measured. It is 48 on a phone, so the content moves up, and 59 on a 1280 desktop, so
  it moves down. The front page did it too, and since 25 Dec it starts from the bar's real height
  (`html:has(.home-page)` in `src/site/landing.css`). The same sum under `:root` in
  `src/index.css` would do it for every page. That rule is the shell's, so it was left.
- The home page opens a little scrolled at its plain address: 14px on a phone, 15 on a tablet and 19
  at 1280. `main` does it as well. As the app starts it writes `#home` into its own address
  (`window.location.hash = …` in `src/App.tsx`), and a browser given a `#name` goes to the part of
  the page that has it. Opened at `/#home`, where there is nothing to write, the page starts at the
  very top. The same write is why the first press of Tab passes over "Skip to content", and why
  leaving the site takes one Back more than it should. Shown on 25 Dec 2026 by putting
  `history.replaceState` in its place on a local copy: the page opened at the very top in Chrome,
  Firefox and Safari's engine, one Back left the site, and in Chrome and Firefox the first Tab was
  "Skip to content". Whoever changes it should first read the comment above the `hashchange`
  listener in the same file, which is written for a Back that finds the bare address. (This note
  first blamed the bar at the top, for bringing its own link into view with `scrollIntoView`. With
  that taken out the page still opened at 14 and 19.)
- Somebody who presses "Reduce motion" in Settings with the page open sees the toys stop and the
  soft glow behind the page go on drifting, until they reload or change the theme.
  `src/components/AmbientBackdrop.tsx` asks about it once, as it starts. On a phone, and in a window
  under 820px wide, the glow never moves. Seen on 25 Dec 2026 in Chrome, Firefox and Safari's
  engine, and on `main` as well. It is on every room, so it was left. The fix is small: listen for
  the change with `onMotionChange` (`src/ui/motion.ts`), as `src/App.tsx` does, and let the effect
  that draws the glow start again when it comes.
- With this site's storage refused by the browser, a visitor gets the "That page had a problem" card
  in place of the whole site. `src/App.tsx` reads the saved theme as it starts, with nothing there
  to catch a refusal. Tried on the built page on 25 Dec 2026, and `main` does the same.
- A visitor with no account who makes a pool is told "Your friends can see it, add to it and vote —
  and they can see each other doing it." (`src/circuit/ui/Watchlist.tsx`, seen signed out on 25
  Dec 2026.) It is kept in their own browser, where nobody else can see it. The Ratings tile on the
  front page leads there, and says so correctly.
- **In Paint, a hand resting on the paper spoils a line drawn with a pen.** Seen on 25 Dec 2026 on
  `main`'s own build, with a pen and a touch sent through Chrome's own input. The hand comes down
  while the pen is drawing, and the line so far is gone. What is drawn instead goes from the hand to
  the pen and back, and it stops when the hand lifts, with the pen still down. With the hand there
  first, the line jumps to it as soon as it moves. `onDown` in `src/sections/PaintRoom.tsx` takes
  the first press of any kind for the only thing on the glass, and the room has one stroke that
  every pointer adds to. The front page's own pad did much the same, and on the follow-up branch it
  does not: a line for each finger in `src/site/HomeScribble.tsx`, and `gone` in
  `src/site/press.ts`. A tablet that holds a resting hand back by itself would not show it, and no
  real one was tried. The front page sends people there to draw a minion, so of all these it is the
  one most worth doing.
- Leaving somebody's profile puts this device's saved palette back without asking whether it is
  switched on (the clean-up beside `theirLook` in `src/sections/Profile.tsx`), so a palette made
  once and switched off could come back until the page is reloaded. Read in the code, not tried.
- The Lab opens under "Experiments with WebGPU — your graphics card doing the work directly, with
  nothing in between.", and on a phone the toy itself is about 2,400px down, under a button for
  every toy in the room (seen at 360 by 800 on 25 Dec 2026). The front page sends people there who
  have just been told, in ordinary words, that they can blow soap bubbles. The words and the order
  are the room's (`src/sections/GpuLab.tsx`).
- One of the twelve things on Evan's public Circuit board is "Beers Drank", in the copy of it that
  is in the code (`src/circuit/publicSeed.ts`). The front page sends strangers to that board. It is
  his own, and his call.
- The bubbles toy and the sample drawings are still in the first download (Part 2 as a whole
  added 5.6 kB of script to it). The toy could be fetched the way the pictures are. It was left
  because it answers a touch, and a sky that does nothing for a moment is worse than a few kB.
- On a touch screen about as wide as a tablet on its side, step one's picture is taller than the
  two beside it: 175px against 160px at 920 wide. The four switches are 36px tall for a finger,
  and their sheet grows to hold them instead of cutting them off, which is the lesser of the two.
  With a mouse the three are level.
- On a phone the shell's floating "↑" button, which is fixed to the bottom right corner, sits
  over whatever part of the page has scrolled under it. Seen in screenshots at 360 wide on 24 Dec
  2026 and not measured. It is the shell's button, on every room.

**Four more, from an independent look at the live site on 25 Dec 2026**, after the three parts were
merged. The old front page did the first three as well. The first is fixed in the follow-up (#602),
which had made it worse. The others are as they were found, because that work was to stop there:

- **On a phone, the site's own "You're playing" pill came up over the toy that started it. Fixed on
  the front page, 26 Dec 2026.** It is the app's audio dock (`src/audio/AudioDock.tsx`). With its
  words in it, it needs a phone about 430 wide to fit in the bar beside the name, and on a narrower
  one it sat above the bottom bar. On the page as merged that was over the note grid, 16 of its 60
  squares on an iPhone 14, and on an iPhone SE over the top edge of the keys. In the follow-up, with
  the sentence above the toys (43n), it was over the keys: six of the eight on an iPhone 14, an
  iPhone 15 and a small Android, so a visitor got a few notes and then silence from most of them.

  On this page now, on a phone up to 432 wide, the pill leaves out its words, which makes room for
  it in the bar. Where there is no room even then it waits just under the bar, behind anything
  opened over the page. That is at 320 wide, with larger text, with a track on, in a window 481 to
  about 510 wide, and when it came up in another room and is still there on the way back. The rules
  and their reasons are in `src/site/landing.css`, and `landing.pill.test.tsx` holds them.

  **In the other rooms**, a phone that narrow leaves the words out of any pill that is in the bar or
  has been dragged, because it keeps its place from one room to the next. One that is neither is as
  it was there: above the bottom bar, words and all.

  **What it still covers.** Where it waits under the bar it is over part of the heading, and with a
  track on over its first line: for about five seconds after the last note, or for as long as the
  track is on. If the page is scrolled until the keys are right under the bar it is over half of
  them or more, and over nearly all of them with a track on, for about 60 pixels of scrolling, which
  is the height of a key. And on a phone held sideways, 820 to about 900 wide, nothing has changed:
  it is at the foot of the window, over up to five of the twelve keys there are at that width, at a
  quarter to a third of the places the page can be scrolled to with all twelve showing. With larger
  text that is so at more widths, and on an iPhone SE held sideways, with the text at its largest,
  it is over up to eight of the twelve at more than half of the places. That is as it was, too
  (26 Dec 2026). One case is worse for the keys than it was: the first iPhone SE held sideways, with
  larger text. Its window is 232 tall, which is not enough for the pill and the keys both, and it is
  over eight of the twelve. It used to lie over the name there.

  One more thing lies over a key: on a phone 320 wide, with the site's text made larger, the "back
  to top" arrow is on the last one, as it was before any of this. (This note first gave smaller
  figures for the follow-up, taken in a window as tall as the phone's whole screen. A phone's
  browser leaves less than that.)

- **Somebody who came back within ten minutes, with a deploy in between, could meet an empty page
  until they reloaded. Fixed 30 Dec 2026, see 96.** The host lets a browser keep each file for ten
  minutes and counts them one by one, so the script's copy can run out before the page's. The page
  then asked for a script the deploy had taken away, and nothing said so or tried again. The
  likeliest person to meet it was whoever had just deployed and gone back to look.
- The resting picture under the keys is stiller in Firefox and in Safari's engine than in Chrome:
  its rings fade and do not grow. The sizes in `@keyframes hag-ring` and `hag-core`
  (`src/index.css`) have no unit, which only Chrome takes. With `px` on them all three agree.
- On a page the browser has translated, the number beside the bubbles stays at 6. The number and the
  words after it are two pieces of text (`src/site/HomeBubbles.tsx`), and the translator puts its
  own in place of the one React changes. Written as one piece it would move. Seen with an imitation
  of Chrome's translator, not the real one. **Fixed 30 Dec 2026 (section 95)**: it is one piece now.

**And nine that are the app's own**, the first six from the same look and the last three from fixing
the pill. They are about the app and not the front page, and they were there before the merges,
except where one of them says so:

- **"Report a bug" opens in the page's top left corner and not over it.** The page jumps to the top,
  the box pushes it down, and after Cancel it is still at the top. The box itself works. The class
  that should hold it over the page, `modal-back` in `src/components/BugReport.tsx`, has never had a
  style. (On the front page of a phone with a track on, the sound pill is over its heading. That
  part is new: the pill was at the foot of the screen there.) **The box is over the page now, 30 Dec
  2026 (section 95).**
- **Back from a room lands at the top of the front page, not at the door that was pressed.**
  `src/App.tsx` goes to the top whenever the room changes, and the page is longer than it was.
  Firefox on a wide window is the exception, from a room no taller than the window.
- **On a phone, Home in the bottom bar does nothing when the front page is already open and scrolled
  down.** The name at the top left does go to the top.
- **A link to somebody's park, or to a fight, opened an empty room for anybody with no minion.**
  There was one button, "← Minions", and not a word about why. These are the links members send
  their friends. Fixed 30 Dec 2026: it says to make a minion first (section 91).
- The first row of Settings says "Sign in" and "or claim your name", and the room it opens has no
  way to claim one.
- From the dark theme, the other rooms print near-white words on white paper.
- On anything wider than 432px, a sound pill that has been dragged to the right-hand edge puts the
  next track's stop button off the side of the screen (seen at 600, 820 and 1280 wide). The last of
  the pill's narrow rules in `src/site/landing.css`, the one with `translate`, cures it up to
  432, and did at those three as well when it was tried there.
- The sound pill measures the bar as it comes up and when the window changes size, and not when the
  text is made larger, the room changes or a track is put on (the effect in
  `src/audio/AudioDock.tsx` that ends `[spot, hands, song]`). So for a few seconds it can be over
  the end of the name, or, with a track put on within six seconds of a note, over the name and the
  cog, and off the side of a window wider than 432. On a phone narrower than about 430 that is new
  with the rules above, because the pill was never in the bar there.
- On a short phone the Appearance dialog opens with its top behind the bar, and nearly half of its
  Close button with it (320 by 454).

---

## 76. The Instrument's warnings and console errors, from Gemini's pass (21 Dec 2026)

Four things were reported. Three were ours and are fixed on `instrument/honest-warnings`:

- **"The mix is loud enough to be squashed"** was false for almost everybody. A compressor reads
  about -15 dB of reduction the moment it is made, the synth makes its own at the first note, and
  the strip kept the worst figure for the rest of the visit. One soft key was enough, and no fader
  could take it back.
- **The bare "Uncaught" at a blob: address** was the health meter's worklet being registered again
  on every return to the room.
- **"ResizeObserver loop completed with undelivered notifications"** was a part's side panel moving
  the page's padding from inside its own observer.

**Not ours, and nothing was changed: `Range.setEnd` IndexSizeError.** No file of the site calls
`Range.setEnd`. React does in one place, to put a selection back into a contenteditable element,
and the site has none. With `Range.setEnd` and `setStart` trapped, neither was called while the
room was opened, played, resized and typed in. The likely caller is whatever was driving the page:
a browser extension or the reviewer's own text highlighter. **If you see it in your own browser,
the stack trace under the error names the file, and that would settle it.**

**One default to overturn if you disagree:** the squashed sentence stays for **eight seconds** after
the last time it was true, so a song with one loud place in its loop does not blink it on and off.

---

## 64. Leaving the Instrument while it works (21 Dec 2026)

Found in an audit of the room's audio, and fixed on `instrument/leave-means-leave`:

- **Leaving during ⬇ Stems** went on playing the song, a part at a time, over the next page, and a
  loop that had been playing before was started again with nothing there to stop it. A cancelled
  ⬇ Export song did the second half of that.
- **After ⬇ Stems, ↶ muted parts**, because each solo was recorded as an edit. A reload in the middle
  opened the song with all but one part silent.
- **A take still opening** played over the next page, and two pressed close together both played.
- **Allowing the microphone after leaving** turned it on with nothing on screen to stop it.
- **The health meter's processor** never ended: one more kept running for each visit to the room.

**One default to overturn if you disagree:** leaving during ⬇ Stems throws away the parts already
recorded, as leaving during an export does. Nothing is left on screen to hand them over with. The
alternative is to finish quietly, which has to play the song out loud over wherever you went.

**Not verified:** sound coming back on an iPhone after a phone call or Siri. Safari has its own word
for a context stopped that way, and a press now wakes it from that as well; only a real iPhone can
show it.

---

## 65. The Visualiser's clean looks (22 Dec 2026)

Built on `instrument/visualiser-modes`. The Visualiser already had 35 modes, Bars and Wave among
them, so another waveform and another set of bars would have been the same two pictures twice. What
was missing was a calm one, and a way to see any of them without the effects left over from last
time:

- **Glow** is new: soft pools of light with a little dust in them. It never answers a beat.
- **Clean** is a row above the modes with Bars, Wave and Glow. It turns every effect off and keeps
  your settings, so picking any mode from the grid, or moving an effect, brings them back.

**Three defaults to overturn if you disagree:**

- Colour, brightness, sensitivity and zoom still apply in Clean. They are how you like a picture to
  look, not something on top of it.
- Glow also appears in the profile's mode pickers, because they draw the same list. A browser still
  on an older build shows Bars in its place.
- With animations off the stage stays paused, whichever look is picked, as it did before.

---

## 66. The Instrument's keys, shared notes and loudness line (22 Dec 2026)

Built on `instrument/keys-and-polyphony`. The ⌨ light under the keys is a button now, and opens a
sheet with every key drawn where it sits, the note it plays at this moment, and the other shortcuts.
The site's **?** lists them too.

What the stuck-note pass found. Losing the window, hiding the tab and a cancelled finger all let go
properly already, and the room itself is tested for each now. These did not:

- **Two chords sharing a note.** Letting go of one ended the shared note in the take and in a
  friend's browser while you could still hear it.
- **A rolled chord let go of early** put the notes that never sounded into the take, ringing to the
  end of the loop.
- **H and F belong to the Visualiser, and it sits beside the keys.** H is a note, so playing it
  folded the Visualiser's controls away; F plays nothing, and a slip onto it went fullscreen. Neither
  does anything while the Instrument is on the page.
- **Escape on a sheet** also closed the note editor under it.

What the loudness check found: the figures were right and the words were not.

- **Four keys struck together put CLIPPING over the room in red for the rest of the visit.** The
  sound leaves the limiter at 1.01 and reaches the speakers at 0.71. This is the question §11d left
  open, and it is answered as _at your speakers_: the count is unchanged, the verdict applies your
  volume.
- **The line told somebody playing alone to pull a part down.** It shows only while the song is
  playing a part.
- **It sat above the keys**, so a loud bar slid the keyboard down under your hands. It is under the
  song now, beside 🎚 Mix.

With one dense part and its fader thrown between nothing and full every 50ms, the meter and a
separate probe agreed (3.4 and 3.0 at the limiter, -11.2 and -11.0dB), and the line went once the
fader was down.

**Three defaults to overturn if you disagree:**

- Playing alone, a squashed chord says nothing, because nothing in the room would fix it.
- CLIPPING means at your speakers. The figures behind it still count at the limiter.
- H and F do nothing beside the Instrument, rather than moving to other keys.

**One call that needs your ears, and nothing was changed: notes struck together are louder than they
need to be.** The scaler makes room after a note has started, so the first few hundredths of a second
of a chord go in at full level. On Keys, 4 notes together took the limiter 1 to 5dB down and 8 took
it 6dB down; the same 8 rolled over 22ms each took it nowhere. Making room before the note would keep
a chord's attack clean and would also make it quieter.

---

## 67. The Instrument waking up, being left and exporting (22 Dec 2026)

Built on `instrument/lifecycle-hardening`. Measured in the browser before and after:

|                                                      | before               | after        |
| ---------------------------------------------------- | -------------------- | ------------ |
| audio left plugged into the speakers after 5 visits  | about 2 nodes each   | none         |
| a 15ms first tap, while audio is still waking        | 0.002, silent        | 0.375        |
| a 2-second stem with the audio stopped for 1s inside | 1.11s, no warning    | 2.05s, whole |
| an export with the audio stopped partway             | stood still, waiting | whole        |
| the play row at 320px                                | two lines            | one line     |

Two nodes a visit is development, where every effect runs twice; the live site left one.

Looked for and not found: 22 fast visits leave no listener, timer or note behind, every blob address
an export makes is let go of, and nothing at 320 or on a phone held sideways is off the edge,
clipped or under 24px.

Found on the way: beside the Instrument, the Visualiser's "Nothing playing" line lay across the last
row of modes. It is on the picture now.

**One default to overturn if you disagree:** only taps in the first half second of stopped audio are
kept. Anything played after that, while it is still stopped, stays silent, because it would all sound
at once when the audio came back.

**Not covered:** a real phone call on a real iPhone. The stop was made by suspending the audio, and
whether iOS lets a page start it again by itself afterwards can only be seen there. If it does not,
the next note you play does it, and the stem or export carries on from where it stopped.

---

## 68. Keys and the pop-out window without a mouse press that ends cleanly (22 Dec 2026)

Built on `instrument/reach-and-touch`. Two things found by driving the room with the Tab key and
with a right mouse button, both measured in the browser before and after:

|                                                               | before          | after        |
| ------------------------------------------------------------- | --------------- | ------------ |
| Enter or Space on a piano key you tabbed to                   | nothing         | a short note |
| the pop-out Visualiser after a right-click on its bar         | follows a mouse | stays put    |
| the same window, one pass of the mouse with no button pressed | moved 200 × 100 | 0            |
| the Visualiser's pin after a right-click on it                | follows a mouse | stays put    |

Every piano key is a named button a keyboard or a screen reader can land on, and pressing one that
way played nothing: the keys answered a pointer going down, and such a press has none.

**Two defaults to overturn if you disagree:**

- A key pressed that way sounds for about a quarter of a second, since nothing says when the press
  ends. With Hold on it rings, as any note does.
- The shortcuts sheet has one more line for it, "Tab then Enter".

**Not covered:** a real screen reader. The press was made with Enter, Space and a scripted click,
which is what TalkBack and VoiceOver send; neither was run. And the pop-out window still cannot be
moved or resized from the keyboard. It always stays on screen and its ✕ is a real button, so
nothing is out of reach, and a keyboard move is a design call rather than a fix.

**Seen and left alone:** a recording's picture (`TakeEditor`) starts a selection on any mouse
button too, so it has the same fault. It needs a recorded take to drive and has no component test
to hold a fix, so it is named here instead of changed blind.

---

## 74. Ctrl+Z in the Instrument, on the canvas (24 Dec 2026)

Built on `instrument/undo-ownership`. This is the Instrument's half of 42e. The Circuit's and
Paint's were on `main` first.

On the canvas the Instrument is one window among several, and it took every Ctrl+Z, Ctrl+Shift+Z
and Ctrl+Y on the page. Now it takes one only when the hands are in its own window, or in a sheet
or panel opened from it. In the browser, with Paint beside it and a part's notes open (the first and
last rows were measured before and after; the other two were read from the old code and measured
after):

|                                                      | before                            | after               |
| ---------------------------------------------------- | --------------------------------- | ------------------- |
| a stroke in Paint, then Ctrl+Z                       | the stroke and the last note go   | the stroke goes     |
| a note drawn after picking a Paint tool, then Ctrl+Z | the note and a stroke go          | the same, see **e** |
| Ctrl+Z with the Instrument minimised, no notes open  | the song's last change goes       | nothing             |
| dragging a blank part of the note panel              | slides the whole canvas behind it | the canvas is still |

Off the canvas nothing has changed: the room is the page, and the key answers from anywhere on it.

**How it decides:** the window last pressed or focused in. If that press was in no window (the empty
canvas), the window the focus is still in. The press comes first because drawing a note, dragging a
title bar and panning the canvas all leave the focus where it was.

**Defaults to overturn if you disagree:**

- **a.** With nothing focused, Ctrl+Z after pressing the empty canvas or the site's header does
  nothing in the Instrument, and nor does one pressed with the focus on Tile, Fit all or a link in
  the header. Another room may answer it: Paint if its window was the last one used, and the
  Circuit while it is the page. **So on the Circuit's canvas, a song change, then Tile, then Ctrl+Z
  takes back the last thing logged and not the song change.** Ctrl+Shift+Z puts it back. The
  Instrument stands aside because it cannot tell the empty canvas from a panel another room draws
  on the page, such as a profile block's settings, and answering there would take that room's undo.
  _The Circuit remembers the last window used since 30 Dec 2026 (§90), so there the key now does
  nothing. The rest of this is unchanged._
- **b.** The pop-out Visualiser and the Visualiser's own window do not count as the Instrument.
  Neither has anything to undo.
- **c.** While a part's panel is open beside a minimised Instrument, the Instrument still counts as
  on screen, so Ctrl+Z answers from the panel, and straight after the minimise button too.

**What is left, and where:**

- **d. Paint's half is done** (42e, on `main` since 27 Dec 2026). It no longer takes a Ctrl+Z
  pressed in the Instrument's window. What is left between the two is **e**.
- **e. Paint, the Circuit and the profile editor ask the focus first and the last press second.**
  After a press that leaves the focus behind (a note drawn while one of their buttons has the focus)
  both they and the Instrument answer, as they did before, and the profile editor's extra step back
  is saved to the page. After pressing their window's title bar with a piano key focused, neither
  does. All of it goes if they ask `src/instrument/keyOwner.ts` the same question. The profile
  editor's settings panel would need its window's id on it first, as the Instrument's panels now
  have. **Done on their side, §90.**
- **f. The Instrument's other keys still answer from any window on the canvas**: letters play
  notes, Space plays the song, and in the note editor Ctrl+C, X, V, Delete and Escape. The request
  was undo and redo. The same question would cover them. An Escape pressed in Paint still closes a
  part's panel, but no longer brings the focus, and the next Ctrl+Z, back here with it.
- **g. Ctrl+Alt+Z undoes in the note editor and not in the room.** It always has; left alone.

**Not covered:** Safari and Firefox. Safari does not focus a button on a click, which the rule
allows for, but it was not run there.

---

## 75. The Instrument's playtest fixes (25 Dec 2026)

Built on `instrument/playtest-fixes`, from three findings in Gemini's playtest of 22 Dec.

### 75a. The Visuals beside the keys start on Instrument

They opened on whichever Sound source the Visualiser's own page was last left on, which on a first
visit is All and after watching the ringtone is Ringtone. Beside the keys they start on **Instrument**
now, and a source picked there is remembered for there alone. The Visualiser's page keeps its own.

**Defaults to overturn if you disagree:**

- They start on Instrument even when a track or a call is already playing. With nothing played yet
  the stage says so: "Nothing playing on Instrument yet. Play a key."
- Only a source pressed in the Sound tab is remembered. A track dropped on the panel is watched until
  the panel closes, and ⧉ Pop out takes it along. Closing that window brings the panel back on the
  remembered source, with the track still playing.
- The microphone still goes off whenever the panel or the window closes, so popping out while watching
  it needs My mic pressed again. That press used to do nothing, and works now.
- A look saved or shared from beside the keys says All rather than Instrument, so it moves for
  somebody who is not playing. Loading a look that says All, while the keys are being watched, leaves
  them watched.
- Recorded and sung takes feed none of the sources, All included, so nothing is lost by the change
  and nothing is gained: the picture is still through a take. Older than this, and left alone.

### 75b. A Style arrives with room left in the mix

|                      | before      | now         |
| -------------------- | ----------- | ----------- |
| beat                 | 0.55        | 0.4         |
| chords               | 0.42        | 0.3         |
| bass                 | 0.5         | 0.35        |
| fill                 | 0.55        | 0.2         |
| a Style alone        | up to 2.5dB | up to 0.3dB |
| a Style and the Fill | up to 5.8dB | up to 2.2dB |

The last two rows are what the limiter took off, over all ten Styles, with nothing played on top. The
room says "squashed" from 3dB, which eight of the ten passed with the Fill on and none does now.

**The playtest's -14.3dB was mostly something else.** It is what the limiter reports in its first
second, and that is no longer counted (§76).

**Defaults to overturn if you disagree, and this one wants ears:**

- The fill came down the most. It plays the same kit as the beat, so its bar was the beat twice.
- Only a new row gets the new level. A song you have kept opens exactly as loud as it was, and
  swapping a Style keeps the volume the row has.
- A big chord on top can still reach the line. Three notes on Keys over Rock read 2.5dB and four read
  4.2. That is §66's open question, notes struck together, and is not changed here.
- A song on a profile plays every part at one level, whatever its faders say. Not changed.

### 75c. A song is named in the page

🎵 Put it on my profile used the browser's own prompt. **So did ⬇ Keep this song**, so there was no
in-page box to match. Both open the same one now, under their own button, and the song plays on while
you type. A refused save leaves the box open with the name in it, and the reason under it.

**Defaults to overturn if you disagree:**

- 🎵 offers the song's name, already selected. ⬇ opens empty, as its prompt did.
- A name you have typed stays as you typed it, even if you open another song before pressing Save. What
  is saved is the song that is open then.

**Left on the browser's own boxes, and one word from you moves them:**

- Keeping one part as a loop still asks for its name with the prompt.
- "Replace “…” on your page with this?" is still the browser's yes-or-no, like every other yes-or-no
  in the room.

**Not covered:** Safari and Firefox, and a real account. The profile half was run in the browser and
in tests against the stand-in for the server, not against the live one. The box's text is 16px on a
phone, because an iPhone zooms the page into anything smaller. That wants a look on one.

---

## 62. A person's colour, checked by the table: applied (22 to 27 Dec 2026)

This is the CHECK that 42a said was missing. **It was applied to production on 27 Dec 2026** as
`a_colour_is_a_hex_colour` (version 20261227235711). The draft is
`docs/applied/2026-12-22-a-colour-is-a-hex-colour.DRAFT.sql`; the way back is
`docs/2026-12-22-a-colour-is-a-hex-colour.ROLLBACK.sql`.

- **The rule.** `circuit_people.color` is either empty or `#` followed by 3, 4, 6 or 8 hex
  digits. That is exactly what the client's `safeColor` lets through.
- **Nothing stored today breaks it.** Counted on production on 22 Dec with a SELECT: there are
  11 people, every one has a colour, and all 11 are `#rrggbb`. It was the same on 27 Dec, just
  before the rule went on.
- **One list, two askers.** `supabase/tests/hex-colour-cases.json` holds 29 strings, each marked
  kept or refused. The `db guards` job puts every one to the table, as the owner's own update;
  vitest puts the same file to `safeColor`. If the two rules ever part, one of them goes red.
  The job also runs the test against today's table (it must fail), against four wrong rules (each
  must fail), and checks that the way back leaves the table's rules as they were.
- **The signed-out Circuit board had the same hole, and that is fixed in this PR.** #594 checked
  the colour where a member's board loads. The board a signed-out visitor sees comes from a
  different call and drew the colour unchecked. It now goes through `safeColor` as well. That
  part is client code and goes live when the PR merges; it needs no migration.

### 62a. Apply the draft — ✅ applied 27 Dec 2026 at 6:57 PM EST

One `alter table … add constraint` on a table of 11 rows, with Evan's yes that day. The two client
checks are no longer the only lock: a value that is not a hex colour is refused whoever sends it.

### 62b. Three, four, six or eight digits, not six only — default taken

`chronicle_activities_colour_check` allows six digits only. The Circuit cannot use that rule: a
person with no colour is drawn in `#888`, and the client sends that grey back as their colour on
every edit of their grid, so a six-digit rule would refuse those saves. The other way to get to
six digits is to change the client's grey to `#888888` first and tighten the CHECK afterwards.

### 62c. Two old pairs of section numbers in this file — left alone

There are two sections numbered 9 and two numbered 14, both from before November. Everything
from 35 on is in order with no repeats. Renumbering the old ones would move every later number,
and code comments and PRs cite those numbers. Say if you want the second of each pair renamed
(9b, 14b), which moves nothing else.

---

## 57. A new review or a new pool, saved by somebody who is not an admin (25 Dec 2026)

Josh could not add a review: it appeared and vanished. The database was refusing it, for everybody
except you. It happened once before, in September. That fix was undone on 3 November by a change to
the same rule for another reason, and it kept working for you, so nothing showed.

Both halves are done: the app's in #612, and the database's on 27 Dec 2026.

### 57a. The app stops asking the question that was refused — default taken

A new review is now sent as "add this" and no longer as "add this, or change it if it is there". The
database only refused the second kind. That half was enough to fix it for Josh by itself, with no
change to the database.

### 57b. The rule in the database — ✅ applied 27 Dec 2026 at 6:57 PM EST

The rule itself was still written in the way that refuses. The corrected one was tested in a
throwaway database, with a way back, and is on production as `new_reviews_and_pools_can_be_saved`
(version 20261227235735), with Evan's yes that day. Nobody sees anything they could not see before:
three people were asked about every review, before and after, in the throwaway database. It covers
anybody whose tab is still running the old version, and anything built later that saves the other
way. The draft is `docs/applied/2026-12-25-new-reviews-and-pools-can-be-saved.DRAFT.sql`.

### 57c. Pools had the same fault — default taken

You asked about reviews. Making a new pool from the same page is refused in the same way, for the
same reason, so both halves of this cover pools too. Say so if you want the pools half left out.

---

## 63. Numbers typed quickly into the Circuit log (25 Dec 2026)

On `fix/circuit-rapid-entry`. Typing one number after another into your own day could answer "Not
saved: that day changed while you were typing", with nobody else there. Each save was compared with
this device's copy of the server, and that copy was out of date for about a second after the save
before it. The same comparison, of a whole day where one number had been typed, was also behind
wrong writes in undo, in Clear and on imported days. Now a save is only the numbers typed.

**Nothing here changes the database, and nothing needs applying.** Each choice below has a default
already built.

### 63a. An imported total and typed numbers on the same day: decided 25 Dec, they add up

Some old days hold one imported total and no exercises. For somebody with an account, typing a
number on such a day used to say "Entering values below will replace it", and it never did: the
server's function has no way to take the total off. The page now says what happens: "Numbers typed
below are added to it." The total goes only when Clear leaves the day empty. Evan: keep adding to
the imported total, with no change to the database. For a person nobody has claimed, typing still
replaces it, as before.

### 63b. Clear is refused when the day holds something you were not shown: default taken

Clear deletes the day's row, and its photograph, comments and reactions go with it. It is now asked
of the server in one step: the row goes only if it holds nothing but the numbers that were on your
screen, and no photograph. Otherwise nothing is deleted, you are told the day changed, and you see
what it holds. The other choice is to clear whatever is there, which is how another device's number
could go with nothing said.

### 63c. Undo moves one cell, not the day: default taken

Undo and redo put back the cell that edit moved and leave the rest of the day alone. If somebody has
changed that same cell since, nothing is written, the page says "Not undone — that day has changed
since", and the step is dropped. The other choice is to write the old number over the new one.

### 63d. Fifteen seconds without an answer is a failed save: default taken

The day's next save waits for the one before it, so one that is never answered would hold up every
number typed after it. After 15 seconds it fails with "Not saved — check your connection" and the
next has its turn. Another day, or another person, never waits.

### 63e. Numbers for an exercise taken off the sheet are kept: default taken

Such a number has no box on the page, so nothing you type or Clear could have meant it. It used to
make every later save on that day fail, or go with a Clear. It stays on the day, unseen.

### 63f. What was not checked

- **The conditional delete has not run against the live server.** How the filters are sent comes from
  reading the client library. If the server refused them, Clear would fail with a message and delete
  nothing. The first thing to try live: type two numbers half a second apart, clear the day, undo.
- Two real devices, and an imported day, were not tried by hand. Both rest on tests with a stand-in
  server. The preview has no imported day and no second device.
- Two admins saving the same unclaimed person's day within a second of each other is still last write
  wins. Those days are saved as whole rows.
- The preview's own stand-in for the server (`pvCellSet` in `src/dev/chroniclePreview.ts`) subtracts
  decimals less exactly than the server does, so the preview can refuse a decimal the live site
  takes. That file is shared with Chronicle and was left alone.
- Firefox, Safari and a real phone.

---

## 47. Snake: Space, the board, and what the page is told (24 Dec 2026)

On `fix/snake-space-scroll`. From the 22 Dec playtest: pressing Space pushed the top of the board
off the screen. Seen again in the Browser pane in a short window (1280×620), and gone after the
fix. Not checked in Firefox, Safari, on a real phone, or in a live multiplayer round.

It was not Space scrolling the page. When the board takes the keyboard, the browser scrolls it
into view by its nearest edge and does not know the menu bar covers the top. The game decides the
scroll itself now.

The other report, "Debug refreshed" over the menu bar, was already fixed on main after the build
that was tested. A test holds it in place now.

### 47a. When the board does not fit, its bottom is cut — default taken

The score row goes right under the menu bar and the bottom of the board is off the screen. The
other choice is to shrink the board to the window. When it does fit, the page moves only as far as
it has to, or not at all.

### 47b. A click on the board can move the page once — default taken

Only on the click that gives the board the keys, and by the same rule. Clicks after that never
move the page. Before, that first click could hide the score row.

### 47c. Left as they were

- Space still scrolls the page when the board does not have the keys. That is what Space does on
  any page.
- Pressing Tab until the board is selected still uses the browser's own scroll, so in a short
  window it can still hide the score row.

---

## 44. Paint, the minion guide and the map maker, from the 22 Dec playtest (23 Dec 2026)

Part B of the 22 Dec list, on `fix/paint-minion-map`. Every item was seen in the Browser pane
at 360×800 and at 1440; none on a real phone, and none in Firefox or Safari.

What changed, in one line each:

- **Make a minion over a drawing asks first.** "There is a drawing on this page." with
  **Keep drawing** and **Start fresh**. An empty page is not asked.
- **✕ Clear keeps you in the guide**, back at "Draw the body". One Undo brings back the whole
  creature and the step you were on.
- **Only the tab you are on is pressed** in the map maker. Stamp things used to stay lit.
- **The red no-walk zone stays on the field** in Doors and Where you start, under the signs.
- **A door says where it goes** ("🚪 Yard") and the start says "Start", at 12px. A sign near an
  edge of the map leans back onto it, where it used to be cut off.
- **"3 thing s" is "3 things".**
- **The Save minion bar is only up for the minion.** It steps aside for the map maker, Walk it
  around and the morph studio.
- **On a phone the map is the second thing in the map maker, not the fifth.** It starts at y231
  where it started at y657. The tabs are two rows.
- **Found on the way and fixed here:** at 360 wide every tool row was wider than the card (297
  to 331px in a 284px card), and with a long map name the Doors tab scrolled the page sideways.

### 44a. "Start fresh" on a drawing that was never kept — default taken

It clears the page the way ✕ Clear does, and the unsaved draft goes with it. Undo brings the
drawing back until you leave Paint; after that it is gone. The line under the two buttons says
exactly that for an unsaved drawing. It does not ask "are you sure" a second time. Say if you
want a second question, or want the draft held until the new page has its first stroke.

### 44b. Two buttons called "Start fresh" can be on screen together — default taken

One is on the "Your unsaved drawing" card and one is in the minion question. Each sits in its
own named box. The other choice is to rename the question's button ("Clear and start").

### 44c. Coming from the Minions page's "Make a minion" is asked too — default taken

If Paint still has a drawing on the page, the question is asked every time, including straight
after saving a minion. The other choice is to open a clean page without asking when you came
from Minions.

### 44d. The phone order of the map maker is by eye only — default taken

Tabs, map, what the last press did, this tab's tools, then name and Keep. The markup did not
move, so a keyboard or a screen reader still meets name and Keep first. "Close the map maker"
and the kept-maps list are where they were.

### 44e. The red zone has no switch — default taken

It is always shown in No-walk zones, Doors and Where you start, and never in Stamp things or
Draw the ground. The 22 Dec note allowed either "visible" or "clearly toggled"; this is the
first.

### 44f. Left as they were

- With the guide closed, ✕ Clear still leaves a creature's moves behind, as before. Its poses go
  since 30 Dec 2026 (88d).
- While drawing together, Start fresh clears the page for everybody, as Clear does, and the
  line says so instead of promising Undo.
- A status message long enough to wrap still moves the map maker's tool rows by one line.

---

## 45. The park you can play: chips, keys, walls, waves and a phone (23 Dec 2026)

Part C of the 22 Dec list, on `fix/park-playable`. Seen in the Browser pane on `#dev-park` at
320, 340 to 343, 360, 375 and 412 wide with touch, and at 1440 with a mouse. Not on a real
phone, not in Firefox or Safari, and the production park needs an account, so the Games page's
own copy was not walked.

What changed, in one line each:

- **A mouse can press the three cast chips.** A click on "2 swell" or "3 fissure" used to go
  through the chip to the grass and throw slot one. Pressed at 1440 with a real click: each
  threw its own move.
- **WASD and the arrows walk from the first press.** The keys are heard before anything else on
  the page, a tap shorter than a frame still takes a step, and a letter typed into a box is
  left alone. Space jumps and the page stays where it is.
- **A creature that starts inside a painted no-walk zone can walk out.** It used to be stuck
  there, which read as dead keys on a drawn map.
- **Call wave with a boss out says so.** "Wave 1 called: 10 on the way. The boss is still
  here." It is also said when the wave is sent away.
- **On a phone the field is the width of the card** while you walk, the map is a 48px
  thumbnail (it was a quarter of the field) and a press makes it big, the pad is a cross for
  one thumb and five named keys for the other, and Walk brings the pad up above the nav.
- **Found on the way and fixed here:** the pad was not inside the stage, so fullscreen on a
  phone had no controls at all.

### 45a. A wave may be called while a boss is out — default taken

The list asked for a clear message "instead of failing silently". Nothing was refusing the
wave: it was called, with no word that it had been. So the wave still comes and the line says
both things. The other choice is to refuse it ("Send the boss away first") and keep the two
fights apart. Say if you want that.

### 45b. The chips are buttons for a mouse too — default taken, and it overturns a note

The stylesheet said a mouse "should not be poking at a readout". A mouse that could not press
them threw the wrong move instead, so they take a left click at every width: 24px tall for a
mouse, 44px for a thumb. A chip pressed with a mouse aims by the keys held, or the last aim,
because the cursor is on the chip.

### 45c. Walls can be walked out of, and a called boss stands beside a hedge — defaults taken

Anything inside a wall may leave it; nothing outside may enter. Every start point, boss and
friend joining is put down on open ground. A boss called beside a hedge can land on the far
side of it from you. A one-cell painted line can still be rolled through at 30 frames a second
(it holds at 60); that is the rule from before this part and it was left alone.

### 45d. Space scrolling the page could not be made to happen — not changed

Three real Space presses while walking: each was stopped and the page did not move. The cover
it already had is kept and now sits in the earliest listener. If it still scrolls for you, the
case I am missing is most likely Space pressed before Walk, with the focus on the page.

### 45e. The phone layout — defaults taken, one of them not seen for real

- **The map is 48px and opens to 132px when pressed.** It closes on a second press, not by
  itself.
- **The five action keys carry a word** (Swing, Heavy, Roll, Guard, Jump) at 10px under the
  mark. The line of text that explained the marks is hidden while you walk.
- **Walk scrolls the page** so the pad sits just above the nav. It does it once, and stops the
  moment you touch the screen.
- **Under 343px wide the pad's gaps tighten** so the keys stay 44px. At 320 it fits with a
  pixel to spare.
- **Fullscreen was only seen on a stand-in.** The pane cannot go fullscreen, so the fullscreen
  rules were put on an ordinary box at 740×360 and 360×800. There the pad lies over the bottom
  corners, and the chips move to the middle so the cross does not cover them. Worth one look
  on a real phone turned on its side.

### 45f. Left as they were

- A status line still sits at the top of the stage, not the field, in fullscreen portrait.
- The pad shows for a coarse pointer only, as before. The keys' own rule also takes
  `hover: none`; the two were not brought into line.
- A touch drag across the field leaves an aim behind that the pad's swings use.
- The aimed swings (high and low) are still keyboard only.

---

## 46. One press from a save to the next thing, and signposts on park doors (23 Dec 2026)

Part D of the 22 Dec list, on `feat/loop-handoffs`. Seen in the Browser pane at 360×800 with
touch and at 1440 with a mouse. Not on a real phone, and not in Firefox or Safari.

What changed, in one line each:

- **Save minion offers "🌳 Walk them into the park".** It opens the park's gate with that minion
  already chosen.
- **⬇ Keep offers "🗺 Stamp it on a map".** It opens the map maker holding that picture.
- **Keep the map offers "🌳 Explore it now".** It opens the park's gate with that map chosen.
  With no minions yet it reads "🐾 Make a minion to explore it" and goes to Minions.
- **A door in the park says where it goes**, on a signpost over it: "🚪 Yard", or "🚪 Yard —
  gone" in red when that map is no longer here.

### 46a. Every door stops at the gate — default taken

The minion and the map are chosen for you and Walk is still yours to press. The other choice is
to walk straight in. I stopped at the gate because the gate is where you pick what you throw.

### 46b. "Stamp it on a map" is on screen for 8 seconds — decided 24 Dec 2026

It was 4, the length of the "Kept" note before it had a button. Evan asked for 7 to 8 seconds;
it is 8. A Keep that was refused, or kept only for this visit, still shows for 9. The minion's
note is 9.

### 46c. Where the stamp button is drawn — default taken

A Keep opens the gallery menu, and on a phone that menu covers the note. So the button is at
the top of the gallery menu while it is open, and in the note when it is shut. There is only
ever one.

### 46d. A save brings its button into view — default taken

At 360×800 Keep the map is at the top of the maker and its answer is a screen below. The page
now moves just far enough to show the button, with no animation, on every Keep that lands. The
first cut did it for the first Keep only; the second was found in the pane and fixed. A refused
Keep does not move the page.

### 46e. How the park is told what was chosen — defaults taken

- The name rides in the address (`walk=` and `map=` beside `play=park`), matched without regard
  to capitals. "Salt & Pepper" arrives whole.
- A name this browser does not have is ignored, with no error line.
- `map=` finds maps from the map maker and maps drawn in Paint. Somebody else's open park is
  never chosen by an address. You still pick that yourself.
- On a new device your minions arrive a moment after the park opens. The address waits for them.
  It waits only while there are none at all: if some are here and the named one is still on its
  way, the name is ignored.
- A door is taken once. Opening the gate again later does not choose again; pressing the door
  again does.
- A door that lands while you are already walking is dropped.

### 46f. The signpost — defaults taken

- 12px at least, cut at about 26 characters' width with an ellipsis, and it takes no presses.
  In a canvas window drawn smaller than full size it keeps the same place and the same gap to
  its ring. That is checked by tests, not by eye.
- It sits over the door, under it when there is no room above, and is nudged sideways to stay
  on the field.
- Two doors close together have signs that overlap. Nothing moves them apart. In the test map
  five doors on one screen were readable but crowded.

### 46g. Left as they were

- The errand path (sent to Paint to make a minion for something else) has no new button.
- A partly kept save offers nothing: no button unless the minion or map really is in this
  browser, which is the only place the park looks.
- This branch is cut from main, so it does not have #599's or #600's phone layouts. All three
  touch Paint, the map maker, the park and the stylesheet, and the later ones will need a merge.

---

## 49. Paint's paper in a canvas window (24 Dec 2026)

On `fix/paint-paper-floor`. With Paint open as a window on the canvas, choosing any Shape other
than Free left the paper 18px wide beside the tools. Seen in the Browser pane at 1280×800 in the
default window, and gone after the fix. Not checked in Firefox or Safari.

The cause: tools beside the paper is chosen by the screen's width, and a window can be much
narrower than the screen. The paper is capped to leave the tools their column, and in a narrow
window nothing was left. The window's own width chooses now.

### 49a. Where a window switches layouts — default taken

Under 44rem inside (775px at this screen's text size) the paper takes a whole line and the tools
go under it. At 44rem and wider they sit side by side, as on the page. 44rem is where the paper
beside the tools would be narrower than the tools. Say if you want the switch earlier or later.

### 49b. Left as they were

- A tall shape (Portrait, Phone) in a narrow window is as tall as the screen allows, so the
  tools are a scroll away. The paper does not follow the window's height on a wide screen.
- Paint as a normal page is unchanged: none of the new rules can match outside a window.
- Widths between the default window and full size were set by script in the pane, not dragged.

---

## 55. Paint's Gallery menu, the bell, and the pet in the corner (25 Dec 2026)

### 55a. Which side the Gallery menu opens on — default taken

It opens above its button, as before, unless it would not fit there and there is more room below.
Once open it stays on its side while the page scrolls, until that side has less than 180 pixels left,
and it is never taller than the room it has. The other choice was to always open below the button,
which on a desktop is off the bottom of the screen.

### 55b. The bell leaves out the match you are looking at — default taken

A match that is open on screen is not counted and not listed, because its board already says whose
turn it is. When you leave it, it is counted again only after the list has been read afresh, so the
bell does not light up about a move you have just made.

What this does not cover: a match opened inside a canvas window rather than at the Lab's own address.
The bell cannot see that one, so it still counts it.

### 55c. The pet in the corner: checked again, nothing changed

It already steps aside for anything you can press. It was asked again at 1280 and 360 wide, from the
top to the bottom of Paint, Chat, Circuit and Profile (editing), and at 1280 on the Instrument: it was
never over a control. It has not been made draggable. Say if you would still like that.

---

## 58. Playtest catches: the pen, Reduce motion, Snake, Appearance, Profile (25 Dec 2026)

### 58a. A hand resting on the paper — default taken

In Paint, while a pen is on the paper every touch is taken for the hand holding it and does nothing,
until all of it has been lifted. A touch within half a second of the pen lifting is the hand as well.
So with a pen in use you cannot pinch to zoom until the pen has been off the paper for half a second.
A pen held over the paper without touching it does not count: fingers draw and pinch under it. If the
hand lands before the pen it draws until the pen lands, and then the line it was drawing is taken
back. Only a line still being drawn is: a bucket fill, a change of zoom, or a dot from a hand that
lifted again before the pen landed stays, and Undo takes the marks away. That was already so for a
pen that does not report being held over the paper. Fingers with no pen about draw and pinch as
before.

### 58b. A picture that draws itself on a profile — default taken

It starts from its first stroke, which on Evan's page was often one that cannot be seen: three of the
four pictures watched showed an empty card for 2 to 3 of their 7 seconds. The finished picture now
shows faintly underneath while it draws. The other choice was to start with the finished picture and
draw it again afterwards, which still leaves an empty card in the middle.

### 58c. The footer on a page with almost nothing on it — decided 25 Dec: every page

A profile with one sentence on it had the footer straight under the sentence, near the top of the
window, and so did Ratings with nothing in it and every room that asks you to sign in. Evan: pin it
to the bottom of the screen on short pages. It is there on every page now, and a page longer than
the window is as it was. In a call it sits just above the call's bar.

### 58d. Already right, so nothing changed

"Surprise me" and "Page" do not overlap in the profile editor (measured at 1280 and 360 wide), and
Snake's messages already sit below the nav. Both were fixed on main after the playtest.

---

## 54. Paint's minion guide: Body, Head, Arms and Legs at the top (25 Dec 2026)

On the branch `feat/minion-rig-strip`. The guide now opens with a small box showing the minion as it
stands, moving, and four buttons beside it. Each button makes its part the first time and takes you
back to it after that. The moving minion used to be further down the guide, below the parts.

It was measured in a browser at 320, 360 and 1440 wide. **Not checked:** a real phone, Firefox and
Safari.

### 54a. A faint ghost of the other parts while you draw one — default taken

The plan asked for the body to show faintly under the part you are drawing, and it was not built
because Paint already shows the body there at full strength, so a ghost would make it harder to see.
The version that would mean something is the other way round, a switch that dims every layer except
the one you are on, and that is a Paint feature of its own rather than part of this guide.

### 54b. Arms and Legs are one layer each — default taken

Both legs drawn on the Legs layer swing together, as one piece. The alternative is a layer for each
arm and each leg so they take turns, but with a head that is five parts, and a new minion may only
use four in the park. A second leg is still one press away in the row of parts below.

### 54c. Head, leg and arm are still in the row of parts as well — default taken

The new buttons take you back to a part, and the row is how you add a second one. Taking those three
words out of the row would make it shorter, and would leave no way to add a second leg from the
guide.

### 54d. The four buttons are full finger size on a phone — default taken

They are 44 pixels tall on a phone, and the strip is 92 in all. So on a small phone (360 by 800) the
four main buttons and the moving minion are in view above Save minion, and the row with wing, tail
and the rest is a short scroll further down. Before this, that row's first four buttons were the ones
in view. Smaller buttons would only win back 16 pixels, which is not enough to change it. The
alternative is to put the strip under that row again.

### 54e. The minion in the box is small, and not to scale — default taken

It is 64 pixels at every screen size, just big enough to see how it moves. The plan asked for 112 on
a computer, but the guide is no wider there than on a phone. The big moves and Walk it around,
further down, are still the ones that show its size in the park.

### 54f. Pressing Body when no layer is a body — default taken

Three ordinary things lead here: deleting the body layer to draw it again, renaming it to something
else, like "wing", or setting it to act like another part. A new body layer is then added and the
guide asks for the body again. The new layer goes on top, so it covers the parts under it until it
is moved down in the layers list. Once it is drawn, if it is in front of a part that usually goes in
front of a body, like the head, the guide says so and names the button that moves it.

Adding it at the bottom would be better and is a bigger change: every other layer would move up by
one, and what a layer has been told to act like would stay behind on the old number.

### 54g. A tick means drawn, not used in the park — default taken

A minion can have more parts than the park lets it use. The tick only says you have drawn that part,
and the line further down still says which ones are asleep. Marking sleeping parts on the buttons is
possible, and would be a third mark to learn.

### 54h. The minion stops moving when you cannot see it — default taken

It stops when the guide is scrolled past it, and starts again within half a second of coming back.
It also stands still for anybody who has asked for less motion, which this guide used to ignore. Say
if the half second is ever noticeable.

---

## 53. Stamped scenery that moves in the park (25 Dec 2026)

On a map somebody made, the stamped pictures now lean a little while nothing is happening. When your
swing or your cast reaches one, it squashes, leans and sheds a few bits of its own colour. A swing
sends it the way you swung; a cast sends it outward from where it landed. Nothing about the fight
changes. The park everybody shares looks the same as before, because its five places are not stamped
pictures.

It is on the branch `feat/park-stirred-stamps`. It was watched and measured in a browser at computer
and phone size: which way a stamp goes, that a miss does nothing, that Reduce motion stops it at
once, and that swaying adds about a third of a millisecond to each picture of a map with 2,000
stamps. **Not checked:** a real phone, Firefox, Safari, and a boss fight over swaying scenery by eye.

### 53a. Stamps sway on their own — default taken

They lean slowly from side to side, a few pixels at most, each at its own moment. On a crowded
screen only 120 to 160 or so of them move and the rest stay still. The alternative is no sway at all,
only the reaction to a hit. An older note about the shared park's places argues for that: scenery
that moves can make a boss's warnings harder to read.

### 53b. Every kind of picture sways — default taken

The park does not know a tree from a house, so a house leans like a tree does. The alternatives are
to sway only the stamps set to "Walk over it", or only the small ones.

### 53c. It keeps going during a fight — default taken

Stamps sway and react while a boss or a wave is out, the same as at any other time. The alternative
is to hold the scenery still until the fight is over.

### 53d. With reduced motion on, stamps do not sway or react — default taken

There is no sway, no squash and no bits, so a hit on a stamp shows nothing. The alternative is a
quiet sign that does not move, such as the stamp going dim for a moment. A stamp drawn with several
frames still plays them, as it did before.

### 53e. With friends, you see only your own hits — default taken

If a friend swings at a tree in a map you are both in, it moves on their screen and not on yours.
Showing their hits too is possible later and needs no change to the server.

### 53f. Stamps you can stand on stay still — default taken

They shed bits when hit but do not lean or squash, because whoever is standing on top would not move
with them. A stamp drawn with several frames does not sway either, since it already moves, but it
does rock when hit.

### 53g. How big, how many, how long — default taken

A hit lasts 0.38 seconds, up to 12 stamps rock at once, and each one sheds 6 bits, with 96 in the air
at most. Big stamps move by less than their size would suggest, so a huge one ripples and a small one
bounces. All of these are single numbers and easy to change.

~~What a blow has to reach is the circle that fits inside a stamp's square, not the square itself.~~
**Changed 1 Jan 2027, §104.** It is the whole picture, corners and all, so a short swing beside a very
big solid stamp gets its reaction.

### 53h. A long blow can shake a stamp more than once — default taken

Nearly every swing rocks a stamp once. The heaviest spins last a little longer than a rock does and
can rock it twice. The swell stays on the ground for almost a second, so what it is standing on is
shaken about three times. The alternative is once for each blow, however long it lasts.

### 53i. The map maker's own picture stays still — default taken

Stamps sway in the park and not while you are placing them, because a moving thing is harder to line
up. So a map looks slightly different when you make it and when you walk it.

### 53j. ~~The shape of a stamp in the park, left alone~~ — ✅ DONE 1 Jan 2027, §104

It was true: on a screen, a tree two and a half times as tall as it is wide was drawn square. The park
draws each stamp in its own shape now, and its wall is as tall as its picture. What this said before:

Found by reading the code, and not confirmed on a screen: the park seems to draw every stamp in a
square, while the map maker keeps the picture's real shape. A tall tree would look squashed in the
park, and the wall of a solid stamp would be shorter than its picture. Nothing was changed. It needs
a look and a fix of its own.

---

## 61. Starter doodles on Paint's empty page (25 Dec 2026)

On `feat/paint-starters`. While the page in Paint is empty, a small panel over the bottom of the
paper says "Start from a doodle" and offers six: three minions (Star Sprite, Neon Bot, Sprout Frog)
and three props (Crystal Tree, Glow Shroom, Park Lantern). One press puts one on the page as
ordinary lines to draw on. The panel goes at the first line drawn, and nothing is saved anywhere
until you press Keep or Save minion. One Undo puts the room back as it was before the press: the
page, the layer you were on, the guide, and what a cleared minion acts like, its poses and its
spells. Redo puts the doodle back the same way. Each choice below has a default already built.

### 61a. A starter has no name when you save it — default taken

Keep and Save minion ask for a name and suggest nothing. Both save over anything with the same name,
so suggesting "Star Sprite" would let your second one replace your first. The other choice is to
suggest the name, or the first free one ("Star Sprite 2").

### 61b. A starter nobody has drawn on is not unsaved work — default taken

Press one, change nothing, leave: no "Leave site?" question, and no "Your unsaved minion" next time.
The first line you draw on it makes it yours, and both come back as usual. The other choice is to
treat it like any drawing from the start.

### 61c. What a visitor is told — default taken

A visitor reads "Draw a minion. Save it. Play it in Games.", which they can do without an account. A
member reads "Draw a minion. Draw it a park. Walk in together." A paused member cannot walk in, so
they read the visitor's line. The other choice is to say the second to everybody and add that
walking in needs an account.

### 61d. No ready-made park, and no "walk one now" button — default taken

A minion starter opens the minion guide, where "▶ Walk it around" is one more press and needs no
account. A sample park would take one of the seven map places, which are the only copy of those maps,
and a visitor could not walk in it. If you want a ten-second demo, a seventh button that opens the
walking field straight away is a small addition.

### 61e. The panel is open for everybody until they hide it — default taken

Hide leaves a small "Starters" button in the corner, and that browser remembers. The other choice is
to start hidden for somebody who already has drawings or minions.

### 61f. No starters while drawing together — default taken

A starter would land on your screen and nobody else's. Making it travel to the other people is
possible and is its own piece of work.

### 61g. Both legs move as one part, and both arms — default taken

That makes three moving parts out of the four a new minion may use, so there is room for one more: a
tail or a wing is the obvious first thing to add. The other choice is legs that take turns, which
walks better and uses all four.

### 61h. Only a minion opens the guide — default taken

A prop opens nothing. If the guide is already open when you press a prop, the prop becomes the
minion's body and the guide moves on to adding parts. Undo closes a guide the starter opened, so a
prop picked after it is a prop. It never opens a guide you have closed.

### 61i. Pip as a fourth minion — open

The front page has a sample minion called Pip. Pip could join the six, but would need redrawing
first: the body is drawn with a thicker line than a saved picture may have, and Pip has more parts
than a new minion may use.

### 61j. The next line on a minion goes on its head — default taken

The head is the top layer, so a line drawn anywhere stays in front, and a hat or a face moves with
the head. The note says so: "You are drawing on its head." On the body, a line drawn over the head
or an arm would vanish behind it when you let go. The other choice is a new empty layer on top. It
costs none of the moving parts until it is named, but a hat drawn on it would not move with the head.

### 61k. On a short paper the panel gets smaller — default taken

The paper is what is measured, not the screen, because Paint in a canvas window can be short on a
tall screen. At 300px or less the line under the doodles goes. At 220px or less the panel is one row
of names with Hide at the end, and no pictures. The other choice is to start hidden on a short paper.

### 61l. After a pick from the keyboard, the focus is on the paper — default taken

The button that was pressed has gone. From the paper, Undo and one Tab is meant to be the starters
again. The other choice is the first button of the guide, which Undo closes.

### 61m. What was checked in a browser, and what was not

Seen in the Browser pane at 360×800 with touch, 800×360, 820 and 1440: the paper keeps its place and
size with the panel open, hidden or gone; all six land whole; a line drawn over a head stays on top;
Undo and Redo put the room back; Neon Bot walks with every limb attached; and on papers 320, 290, 210
and 150px tall the panel stays inside the paper with Hide in reach. After a pick from the keyboard
and an Undo, one Tab lands on Hide. Light and dark theme.

Not checked:

- Whether you like the six doodles. They are drawn to be drawn on, and any of them can be swapped.
- A doodle stamped on a map, and a real canvas window made shorter by hand. The short papers above
  were made by setting the height.
- At the largest text size on a phone the panel may cover more than half the paper. Hide is there; if
  it reads as too much, the line of text under the doodles is the part to drop.
- Firefox, Safari, a real phone and a real tablet.

---

## 59. Paint's paper stays put, and zooming needs Ctrl (25 Dec 2026)

Built on `feat/paint-steady-canvas`. The paper no longer changes size or place when you hide the
tools, open Download, or draw the first line on a blank page. Scrolling over the paper now scrolls
the page; hold Ctrl (or ⌘ on a Mac) and scroll to zoom, or use + and -, on the keyboard or beside
the Zoom slider.

**One place it is not true yet:** in a canvas window on a wide screen, the first line still makes the
paper much narrower. It did before this work too, and `fix/paint-paper-floor` is what puts it right.
Tried together in a browser, the paper there held still through every step.

**Merge it after `fix/paint-paper-floor` and `fix/paint-undo-ownership`.** The piano uses + and - as
well, for its octave. With both windows open on the canvas and the second branch missing, one press
does both jobs whichever window you are in. With it, Paint only answers in its own window, but a +
pressed in Paint still moves the piano's octave. Giving the piano the same check is a separate job,
not done here.

**Looked at in a browser on 25 Dec** at 360, 1280 and 1440 wide, in a canvas window, and in a stand-in
for fullscreen at six sizes: the paper stayed within half a pixel through every panel and tool.

**Not checked:** real fullscreen, Firefox, Safari, a real trackpad pinch, a real pen and a real phone.
On a Mac, pinching in Safari did not zoom the paper before and still does not.

### 59a. Hiding the tools does not make the paper bigger — default taken

The tools disappear and the paper stays exactly where it is. On a wide screen that leaves an empty
strip where the tools were. The alternative is what it did before: the paper grows into the space,
and changes size every time you press the button.

What that costs: fullscreen gives a bigger paper on a phone or a tablet, but not always on a wide
screen. There a blank page gets wider and no taller, and a drawing already started on a Free page
comes out the same size as before. Hiding the tools in fullscreen used to make that one bigger, and
now nothing does except zooming in. These sizes are worked out from the stylesheet, not measured.

### 59b. Download opens over the tools on a wide screen — default taken

The picture stays in full view while you choose a size, and Done or Escape brings the tools back. It
also closes by itself when the room has something to say, such as a full gallery turning Keep down,
because that line is in the tools underneath. The alternative is to open it under the paper, but on
most laptops that is below the bottom of the screen. On a phone it is under the paper, as it was. In
fullscreen it opens in the top corner.

### 59c. The line about Ctrl shows once a visit, for four seconds — default taken

Somebody who scrolls over the paper without Ctrl sees "Hold Ctrl (or ⌘) and scroll to zoom. + and -
work too." Once they have zoomed with Ctrl, or with + and - on the keyboard, that device never shows
it again. The alternative is to show it on every such scroll, which teaches faster and gets in the way
sooner.

### 59d. A blank page in fullscreen is a little shorter — default taken

By about 70 pixels on a laptop. Before, a blank page started taller and shrank when you drew the
first line; now it starts at the size it will keep. The alternative is a blank page at full height
that goes on shrinking at the first line.

### 59e. On a tablet held upright, or a phone held sideways, fullscreen scrolls — default taken

The tools and the paper share one column there, and together they can be taller than the screen. The
paper now keeps its size and the screen scrolls, so nothing is squashed and the way out can always
be reached. The alternative is a paper that shrinks to make room whenever a panel opens.

A phone held sideways gets most of its short screen as paper, about 280 of 390 pixels, and you scroll
from the edges, because a finger on the paper draws. The most it had before was about 300, with the
tools hidden.

---

## 56. Paint: colours, its own questions, and a softer Neon (25 Dec 2026)

On the branch feat/paint-colour-and-dialogs, not on the site yet.

### 56a. Neon pictures people have already made — default taken

They all get the new soft glow, everywhere they are shown. Nothing saved is changed, and pictures
already downloaded keep the old look. One thing changes besides the glow: colour poured with the
bucket beside a Neon line stops at the edge of the glow, as it did before, and that edge is fainter
now, so more of the page shows in a thin ring round the line. The other choice is to leave old ones
alone and add a second Neon brush, which means two brushes that look nearly the same.

### 56b. How strong the glow is — default taken

It is stronger close to the line and has faded out before the old edge, so a neon line looks a
little slimmer and brighter. If it looks too thin on the site, one number makes it fuller.

### 56c. Where the recent colours sit — default taken

Recent, and the colours in this drawing, are inside Any colour and Paper, so the tools take no more
room. The other choice is to show Recent all the time beside the twelve colours, which is one press
quicker and makes the panel taller.

### 56d. What counts as recent — default taken

A colour is recent once you draw something with it, not when you only try it on the shade square.
Counting every colour you touch would fill the list with near copies. The list is kept in this
browser and does not follow your account.

### 56e. Copy a colour on coloured paper — default taken

It gives you the colour you see, the paper included. Before, bare coloured paper gave you
Transparent, which rubs out. On a page with no paper colour nothing changes.

### 56f. Where the keyboard starts — default taken

When a question could lose something, the keyboard starts on the safe answer, so pressing Enter
without reading keeps your work. Starting on the other button would be one key quicker for people
who are sure.

### 56g. Asking before Clear and before deleting a layer — default taken

Both still ask first, although Undo can bring the drawing back. The other choice is not to ask, and
to show an Undo button instead.

The questions promise only what Undo does. After Clear it returns the drawing, but not its name, its
speed or the hits chosen for a minion; the open branch fix/paint-minion-map adds those. While you
are drawing with somebody neither question mentions Undo, because it does not give your friend back
what they drew. Nor does deleting a layer that has a switched-off layer above it, because Undo then
leaves the wrong layer switched off.

### 56h. The I key — default taken

I turns Copy a colour on and off, and Escape turns it off. With several rooms open on the canvas it
stays off until the undo fix is live, because the same key plays a note in Instrument. On Paint's
own page it works from the start.

### 56i. The map maker, Putt and Wallpaper — default taken

The map maker's questions change too, because it opens inside Paint. The same card asks the same
question in the Putt and Wallpaper toys, so they change with it, with the same words. Each of those
toys still asks one other question with the browser's own box, and so do Pets, Instrument, Chat,
Chronicle and the windows menu. They can move over one at a time.

### 56j. How it was checked

In a browser at 360 and 1280 wide: every question, the colour code, the recent colours, the dropper,
the I key, the glow at four sizes, and the glow in a downloaded picture and an animation. That found
two faults, both fixed here. The glow made a fat Neon line about ten times slower to draw, and a
mirrored one take a second for each frame; it now costs what the old one did. And on a phone the
colours opened beside their button instead of under it.

Not checked: whether an iPhone brings its keyboard up by itself when a name is asked for, Firefox
and Safari, a real phone, and how an old picture with the bucket used beside a Neon line looks now.

---

## 60. Paint: frames, holds, guide layers, baking and shot files (25 Dec 2026)

This is on the branch feat/paint-animation-tools and is not live. It adds + Blank frame and
Duplicate frame, a Hold for each frame, an onion skin in two colours, a guide layer, "Bake to
frames" in the morph studio, "+ Layer" in the gallery, and shot files. Each choice below has a
default already built.

### 60a. Where a new frame goes — default taken

A new frame goes straight after the one you are on, and the later frames move along by one. The
old button always put it at the end. The end is a small change if you prefer it.

### 60b. Duplicate frame does not turn on Select — default taken

Whatever you were holding stays in your hand: the brush, its size and its colour. If Select was
already on, the copy is picked up and ready to move. The old "+ frame" always turned Select on, and
"⧉ From last" still does.

### 60c. A friend drawing with you sees your guide layer — default taken

They see it as a guide, and it is left out of what they save too. The alternative is to keep it on
your screen only, and then "follow my sketch" means nothing to them.

### 60d. A backup file keeps your guide layers — default taken

A backup is your own copy, so losing the sketch when you put it back would be losing work. Pictures,
GIFs, minions, your profile and shot files never have it. The alternative is to leave it out of
backups as well.

### 60e. Baking a morph clears the holds — default taken

The baked frames then play exactly like the preview you were watching. The alternative is to keep
each hold on the frame you drew, and the result would not match the preview.

### 60f. An animation brought in with "+ Layer" starts on the frame you are on — default taken

Its first frame lands where you are and the rest follow. With Frames closed, only its first frame
comes in, and it shows on every frame. The alternative is always starting at frame 1.

### 60g. A shot file opens whole or not at all — default taken

If any part of the file is wrong or unknown, nothing opens and you are told so. The alternative is
to open what can be read, and you would have a drawing with pieces missing and no way to know which.

### 60h. Baking and "+ Layer" are off while drawing together — default taken

A friend's screen takes about twenty changes a second and drops the rest, so most of a bake would
never reach them. Both buttons say why. Allowing it needs a slower way of sending first, which is a
separate piece of work.

### 60i. A blank frame at the end is not saved — default taken

You can add one, step away and come back to it, but if you leave it empty it goes when you close
Frames. Holding the last frame for longer gives the same pause and is saved. A frame with only a guide
layer on it is saved in your own copies, along with its hold, and is not a frame of anything you
share. The alternative is to save empty frames, which needs a change to how drawings are stored.

### 60j. An old tab can drop the new parts — default taken

If the site has been open in a tab since before this ships and a picture is kept in that tab, the
holds and guide layers in that browser's gallery are dropped. The drawings are safe, and reloading
the tab ends it. The alternative is to store the new parts apart from the picture, where the two
could disagree.

### 60k. Baking is the follow-up offered in 40a — default taken

40a asked whether a morph should be able to become real frames, and "Bake to frames" is that. It
refuses past 60 frames, past 4,000 lines or past what an account can keep, and one Undo takes all of
it back. The alternative is to leave the morph as a preview and a GIF only.

### 60l. A download has the drawing's name — default taken

Pictures, GIFs and shot files saved from the Paint board are now named after the drawing once it has
a name. They were always called "drawing" before, except from the gallery. The alternative is to
name only shot files that way.

### 60m. Duplicate frame stays on while drawing together — default taken

On a frame with more than twenty lines, some of the copy can be missing on a friend's screen. The
old "+ frame" does the same on the live site now, so it was left on. The alternative is to switch it
off while drawing together, as baking is.

### 60n. Undo takes back your own changes and leaves your friend's — default taken

If a friend marks a guide layer, sets a hold, or adds, renames or moves a layer, your next Undo leaves
that as it is. If you delete a layer and undo it, it goes back in the same place on both screens. The
one thing that does not come back on their screen is their own lines on a layer you deleted, because a
page can only send its own person's lines. The alternative is for Undo to put the whole page back as
it was, which also takes back whatever they did in between.

### 60o. Your lines on a layer a friend deletes come back with your Undo — default taken

They delete a layer you had drawn on, and it goes from both screens. If you then press Undo, the layer
comes back with your lines on it and without theirs. The alternative is that a layer a friend deletes
is gone from your Undo as well.

### 60p. How heavy a shot file may be — default taken

A small file can ask for a lot of drawing: one line at twelve-fold symmetry with an echo is
twenty-four lines (twelve, and twelve more to lay its trail), or up to seventy-two where the twelve
stand apart and are drawn again for each copy, and a Comet draws eleven pieces for every point. A
trail also counts for the canvas it covers, because a picture of it is stamped for each copy. A shot is refused past 600,000 pieces or 300 fills, and it says so, both when you save one and
when you open one. An ordinary drawing is nowhere near it. About two hundred lines of a hundred points,
with symmetry and echo both at their highest, reaches it, or about eighty small ones near the edge of
the page, and so do about a dozen Comets, or about a thousand Crayon lines from corner to corner with
five echoes. It was timed on a good desktop: the
heaviest file let through paints in two to eight seconds, or about fifteen with the widest Ember, Fur
or Vine. A phone will be slower. The alternative is a higher limit, and a slower page for whoever opens
the file.

### 60q. "Make a minion" on a page that is only a sketch — default taken

It asks you to draw the body and puts you on an empty layer, or adds one called "body" if there is
none. A guide layer is never the body, because it is not in the minion. The alternative is to ask you
to make the layer yourself.

### Known limits

- The fill bucket and "Copy a colour" do not see a guide layer. A fill goes straight through a sketch,
  and copying a colour from one gives the picture under it.
- On a page that is already full (24 layers or 60 frames), an Undo while drawing together can leave a
  friend's layers in a different order from yours.

### Not checked

It has been used in a browser at phone and desktop width, and with two pages drawing together on one
machine. It has not been tried in Firefox or Safari, on a real phone, or in a real call between two
members.

---

## 50. The weekly database backup, brought up to date (24 Dec 2026)

On `chore/db-backup-weekly`, #439. It was 618 commits behind main and was merged up to it here.
**It merged on 27 Dec 2026, and it is still off:** #649 (1 Jan 2027) let it take the kind of key age
makes now, and the key, the database role, the environment and its secrets are still to be made.

One thing was added on 27 Dec, before merging it: a restored account with an email now comes back
confirmed, with its email identity and its dates, so its owner can get in once they have set a new
password. The restore test checks it. No real Supabase project has been restored into yet.

Checked this time: the workflow file parses; the dump job cannot run on a pull request; its
first step was run here with made-up inputs and stopped the eight ways it says it does (nothing
set, half set, off main, a private key where the public one goes, the wrong host, the owner's
role, a pasted space, and all five correct). The repository has no `db-backup` environment and
no backup secret today. The restore test runs in CI on the pull request, not on this machine.

### 50a. Merging it does not turn it on — yours to decide when

Merged with nothing else done, it runs every Sunday, finds no inputs, connects to nothing and
ends green with a notice. It starts backing up only when you add the key, the database role,
the environment and its five secrets. The walkthrough is in
`docs/2026-11-21-database-backup-and-restore.md`, "Turning it on".

### 50b. The database role is production SQL — needs your yes

`scripts/db-backup/backup-role.sql` creates a read-only login for the backup. It has not been
run. It is a new role and new grants, so it waits for you like any other.

### 50c. One thing to get right on the day

GitHub creates the `db-backup` environment by itself the first time the job runs, with no
branch rule. Set "selected branches: main" on it before adding any secret. The walkthrough
says so; this is the step that is easy to skip.

## 69. Chronicle branches, Part 4: the writers and the tree (21 Dec 2026)

This section and the three after it have had three sets of numbers, because `main` took the ones they
were using twice while they waited, and the branch that arrives later takes the next free ones, as
#561's did. Commit messages and pull requests are not rewritten, so:

- 35 to 38 is what #564 to #592 call them: add 34.
- 43 to 46 is what #598, #604 and #609 called them from 23 to 27 Dec 2026: add 26.

Part 4 of §34: members get to build a tree and file things in it. Built as stacked drafts, one per
part, and nothing is applied or merged. Each migration needs Evan's yes, and
`chronicle_branch_set_private` (4B) ships last and on its own.

**4A, the writers** (`docs/applied/2026-12-21-chronicle-branch-writers.DRAFT.sql`): read your tree,
create, rename and describe, keywords, move, archive, drop, and file or unfile an activity, goal,
routine or day note. Every branch stays private, so the only change anybody else can see is less:
a shared activity filed in a branch stops reaching friends. Unfiling and dropping would make it
reach them again, so both report how many things would start showing and change nothing until the
app confirms. Every writer refuses a suspended member and another member's things, and takes a
per-member lock. Without the lock, two moves at once can loop two branches into each other, and
two creates at once can pass the 100 cap. db guards proves both with two real sessions, with and
without the lock.

It also takes EXECUTE away from members on `chronicle_terms_ok` and the two trigger functions,
which closes §34's second finding.

| #   | What                                                        | State                                                                                                                                                                                                                                                                             |
| --- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 69a | Can something new go into an archived branch?               | **Default taken: no.** Nothing is filed into an archived branch, and no branch is created or moved under one or anything below one ("bring it back first"). Things already there stay, and can be taken out. Archiving still never touches privacy (§34a). Evan's call to loosen. |
| 69b | What "would start showing" counts when unfiling or dropping | **Default taken: over-count.** Every activity and goal whose own level is wider than Only me, including archived activities, finished goals and browsing activities that the readers leave out anyway. Asking once too often is safe; under-counting would not be.                |
| 69c | `narrowed` (filing something shared into a hidden branch)   | **Default taken:** it means it stops reaching people now. Moving between two private branches says nothing, because nothing changed for anybody else.                                                                                                                             |
| 69d | Archiving a branch with branches inside                     | **Default taken:** it archives that one row. The room shows everything below it as put away too, and bringing it back restores each child's own state. Nothing below is changed in the database, so nothing is lost.                                                              |
| 69e | A suspended member's own tree                               | **Default taken:** they can still read it (`chronicle_branches_mine`, `chronicle_filed_mine`), like `chronicle_activities_mine`. Every writer refuses them.                                                                                                                       |
| 69f | What opening a branch asks about                            | **Default taken:** only what is filed directly in it. The branches inside stay private, because opening a branch never opens the ones inside it, so their things cannot start showing. Closing never asks.                                                                        |
| 69g | Opening a branch under a private one                        | **Default taken:** nothing happens and nothing is asked. The answer is `{ ok: true, private: true, widens: 0 }`, so the app can explain that the branch above is private. It is not an error.                                                                                     |
| 69h | Opening or closing an archived branch                       | **Default taken: allowed, like any other branch** (§34a: archiving is not about privacy). Opening still asks first when something would start showing.                                                                                                                            |

**4B, the switch** (`docs/applied/2026-12-21-chronicle-branch-set-private.DRAFT.sql`):
`chronicle_branch_set_private`, the only way a branch becomes open, in its own migration so it can
ship after 4A is live and green. Closing is immediate and closes everything inside. Opening asks
first with the count from 69f, never touches an item's own level, never opens the branches inside,
and does nothing under a private branch (69g).

**4C, the tree's pure modules** (`src/chronicle/branches.ts`, `branchSuggest.ts`, `canopy.ts`,
`vitality.ts`, `treeLink.ts`, `branchCloud.ts`; preview double `src/dev/branchPreview.ts`). No
server change. Each rule the writers keep is copied in the writers' own words and order, and
branches.test.ts reads those sentences back out of the draft.

| #   | What                                   | State                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 69i | The four seasons, and their thresholds | **Default taken, Evan's to tune:** summer is something in the last 7 days and on 3 of the last 28; spring is nothing yet, or fresh but not yet steady; autumn is 7 to 30 days quiet; winter is longer. A branch lives if any twig on it does. Owner's eyes only, never a score. |
| 69j | Suggestions                            | **Default taken:** the approved weights, with a word scoring once per branch (not once per list it is in), archived branches never suggested, ties to the deeper branch. Runs only in the browser; nothing is filed without a tap.                                              |
| 69k | The tree's address                     | **Default taken:** `#chronicle?view=tree` and nothing else. Which branch is open lives in memory only, so no branch name reaches history, a shared screen or a pasted link. The tree records no visit of its own.                                                               |

**4D, the Tree of Life** (`src/chronicle/TreeOfLife.tsx`, `TreeCanopy.tsx`, `TreeInspector.tsx`,
`TreeComposer.tsx`, `TreeTerms.tsx`). A fifth half of the Chronicle room, `Tree`, drawn from 4C.

| #   | What                           | State                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 69l | Where the tree is offered      | **Everywhere since 30 Dec 2026 (72b).** Until then, the default taken: the development build only (`TREE_OPEN` in `treeLink.ts`), until 4A and 4B are applied. In production the half is not offered, `#chronicle?view=tree` opens the room as before, and none of the tree's components or its RPC names are in the bundle (grepped). Making it live is that one line, after the applies. |
| 69m | What the composer's pills make | **Default taken, Evan's to rename:** Note is a note on today; Day is a goal for today; Goal is a goal with no date; Routine is a routine with no steps yet. All start Only me, so planting one in a branch never asks.                                                                                                                                                                     |
| 69n | What the Root Bed holds        | **Default taken:** everything live and unfiled: day notes from the last 400 days (the most the server reads at once), open goals, routines, and activities that are not archived. Activities the site writes for time on a page are left out.                                                                                                                                              |
| 69o | The picture and the keyboard   | **Default taken:** the canopy answers a click but takes no focus; the list of branches beside it is the control, with the same facts in words. Seasons are colour only, and said in words in the list for a screen reader.                                                                                                                                                                 |

**4E, a copy carries the tree, and the Root Bed is sorted in a batch**
(`docs/applied/2026-12-22-chronicle-branches-travel.DRAFT.sql`, applied 22 Dec 2026 after 4A). ⬇ Save a copy
and ⬆ Put one back learn about branches; the Root Bed's triage is in the Tree room, which was
development-only until 30 Dec 2026 (72b).

| #   | What                                 | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 69p | What a copy holds                    | **Default taken:** every branch (name, description, the three word lists, private, place, colour, archived) and where each activity, goal, routine and day note is filed. Names are in the owner's own file, which already holds every note they wrote. The file's `version` stays 1: fields were added, none changed meaning, and today's import ignores both (db guards proves it).                                                                                                                                                                                                                                                                                                                   |
| 69q | A branch that cannot come back       | **Default taken, Evan's to change:** nothing is merged by name. If a branch is refused (its name already taken in that place, the 100 ceiling, nested over 4, a hand-edited file), what was filed in it comes back unfiled. A thing the FILE had hidden comes back Only me instead of at its own level, and the answer counts it as `held`, so a restore never starts showing something that had been hidden. The same when its branch is still here but has been opened since: opening it asked about what was filed then, not about what a restore adds later (it is still filed there, at Only me). The alternative is to file into the branch of the same name already there; say if you want that. |
| 69r | Restoring inside an archived branch  | **Default taken:** put back as it was. The writer will not grow a branch inside an archived one, but a restore is not growing anything, and a child of an archived branch reads as archived anyway.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 69s | Sorting the Root Bed                 | **Default taken:** a suggestion sits beside each thing and fills nothing in until it is tapped; "Use the suggestions" is the same tap for every row on screen, and still files nothing until File. Twenty rows at a time. Filing is one call per thing, in order, so a refusal or a dropped connection says why, keeps that thing chosen, and files the rest.                                                                                                                                                                                                                                                                                                                                           |
| 69t | A shared thing into a private branch | **Default taken:** held for a second yes. The server lets it through at once (hiding more never needs asking), but in a batch it is easy to miss that a goal on your profile stops showing. So the rest are filed first, then one question says how many and that filing hides them; Leave them puts them back to "Leave it here". Evan's to change if he would rather it went straight through, as the composer's single filing does.                                                                                                                                                                                                                                                                  |

**4F, a second pair of eyes on 4A–4E** (22 Dec 2026). An independent read of the three SQL drafts
and the Root Bed, fixed where it found something, with a test that was made to fail first.

| #   | What                                               | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 69u | A move under a private branch                      | **Fixed, in its own migration** (`docs/applied/2026-12-22-chronicle-branch-move-closes-down.DRAFT.sql`, applied 22 Dec 2026). Moving an open branch under a private one made it private and left the open branches inside it open, because Part 2's downhill trigger fires on `UPDATE OF private` and a move names only `parent_id`. Moving one of those out again then showed what was filed in it, with nobody asked. The fix is one word in that trigger: it now fires on `parent_id` too. It went on first, before 4A.             |
| 69v | The 4E census                                      | **Fixed:** it counted nothing, so losing the goals' copy of the hold, or the owner on one lookup of a branch, still passed. It now counts both holds, both tallies, both "opened since" questions and all six owner checks, and db guards shows it naming each loss.                                                                                                                                                                                                                                                                   |
| 69w | A hand-edited copy                                 | **Default taken:** only the JSON value `false` opens a branch; the word "false" is private, as the app's double already read it (the server had said open). A word list longer than 50 refuses its branch before anything is tidied, because a copy writes at most 20 and tidying a hand-made million was work the file's size never counted. An upper-case id in a hand-edited file is left as it is: the thing comes back Only me and unfiled, which is the safe side, and only the filing is lost.                                  |
| 69x | Another tab changing a level while this one counts | **Fixed (in the 4A and 4B drafts):** dropping a branch, unfiling a thing and opening a branch count what would start showing, and the level setters never take the branch lock. So another tab could make a thing friends between the count and the change: counted Only me, out at friends, nobody asked. Each now locks the rows it counts first, so that change is counted or waits. A two-session race in db guards shows each one failing without the locks. 4B's guard pins 4A's drop and file, so its two pins moved with them. |
| 69y | A yes is a yes, not a number                       | **Default taken, Evan's to change:** `p_confirm` stays a yes. If a second tab files another shared thing into a branch between the question and the yes, dropping or opening it shows both where the person agreed to one. Making the yes carry the count it answered (and refusing when it no longer matches) changes the three calls the app makes, so it is parked rather than done overnight. Both things are the person's own, at levels they set.                                                                                |

✅ **APPLIED to production, 22 Dec 2026, 5:27–5:31 AM EST**, with Evan's yes ("Apply all four"),
in this order, each from the tip of #578, each with its read-only Check A before and Check B after:

1. `chronicle_branch_move_closes_down` (20261222102728), 69u
2. `chronicle_branch_writers` (20261222102935), 4A
3. `chronicle_branch_set_private` (20261222103006), 4B
4. `chronicle_branches_travel` (20261222103111), 4E

Production's md5 of what it ran is each record file's body, byte for byte. Every function matched
the text db guards built (run 50990633420), anon executes no chronicle function, and there are still
no branches. What a member can see today: ⬇ Keep a copy now writes `branches` (empty) and a `branch`
on each thing, and nothing else changes, because the tree is not offered (`TREE_OPEN`, 69l). Still
Evan's: turning the tree on, merging the stack (#578 brings 4A–4F), and the defaults above marked
his to change. If any of it is ever rolled back, 4E's and 4B's rollbacks go before 4A's; the move
fix's stands alone.

## 70. The Tree of Life at its ceiling (Wave 2, Part 1, 22 Dec 2026)

A stress and speed pass on the tree as it is, built to the most a member can have: 100 branches
(8 archived, 69 private) four deep, 20 keywords, 20 synonyms and 20 root words on every branch,
3,250 things (1,250 filed, 2,000 in the Root Bed) and 1,500 sittings. Nothing about what a member
sees or may do changed; every faster function is checked against a frozen copy of the slower one
(`src/chronicle/treeStress.oracle.ts`), on the full tree and on 300 malformed ones.

Measured in node, before → after:

| Work                                    | Before     | After                               |
| --------------------------------------- | ---------- | ----------------------------------- |
| A Root Bed page of 20 suggestions       | 97–117 ms  | 5.5–9 ms (the tree read once, held) |
| The seasons of 100 branches             | 24–28 ms   | 2.4–3 ms                            |
| Where each of the 100 branches can move | 365–393 ms | 12–18 ms                            |
| One branch's move list (a keystroke)    | 6.6–8.6 ms | 0.1–0.2 ms                          |

And in Chrome (the Browser pane, the dev store filled to 100 branches and 507 filings, timings to
the moment React has finished): picking a branch 8–43 ms, an inspector keystroke 2 ms, opening the
Root Bed 41 ms, each Show more 25 ms, Use the suggestions 58 ms, a composer keystroke 2 ms.

| #   | What                                | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 70a | The Root Bed's pickers at 100 rows  | **Parked, a UX call.** Every row's "Where it grows" is a full `<select>` of every open branch, so 100 rows hold 9,500 options. It costs ~25 ms a page in Chrome, which is fine, but a picker with 95 names in it is long to scroll on a phone. A searchable picker is Part 2's quick filter's natural home; left alone here because it changes what the person sees.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 70b | A whole Root Bed suggested at once  | **Measured, left:** suggestions are asked only for the rows on screen. Asking all 2,000 would take ~0.5 s in node even with the held matcher, and nothing asks for that.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 70c | One filter in Chrome took 145 ms    | **Measured, left:** the type filter that redraws the most leaves. It is a single click, not typing, and under the 200 ms a press can take before it reads as slow.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 70d | How the stress tests hold their bar | **Default taken:** speed is asserted as a ratio against the frozen old code (seasons faster than ×2, every move list faster than ×4) and, for the matcher, as a count of `String.prototype.normalize` calls (20 for a page, against at least 61 per open branch for the old code). A millisecond budget fails on a busy machine; a ratio and a count do not. The milliseconds themselves are in `src/chronicle/treeStress.bench.test.ts`, run with `TREE_BENCH=1`.                                                                                                                                                                                                                                                                                                                                                                               |
| 70e | The database at 100 branches        | **Added to db guards** (`supabase/tests/chronicle-branch-stress.sql`): production's migrations replayed, the tree built through the real writers to the ceiling (100 branches, the 101st and a fifth level refused), 600 things filed, opened, archived and moved under a private branch, then every reader a friend or a stranger uses asked about it. The test is made to fail twice before it runs green: against a friends log that no longer asks the branch helper, and against the downhill trigger as it was before the move fix (69u).                                                                                                                                                                                                                                                                                                  |
| 70f | No visit, no address, no storage    | **Held at the ceiling:** browsing the whole tree (every branch picked, every filter, the Root Bed paged to the end, the suggestions used) makes no Supabase call, no fetch, writes nothing to storage and changes neither the address nor the history. Archived private branches stay hidden in every reader and are never offered as a place to file or move.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 70g | The friend's reads at the ceiling   | **Measured, not judged.** The stress file ran green in db guards on 22 Dec 2026 (run 51135974167 on chronicle/tree-stress at 08220ee8, and again in run 51135969024), after failing as it must against a friends log blind to branches and against the trigger without the move fix. With 100 branches and 600 things, on CI's runner: the friend's card 703 to 844 ms, Feed 459 to 588 ms, friends log 476 to 556 ms; the owner's tree 10 to 11 ms, filings 3 ms, a whole copy 26 ms. Those three friend reads are the slow ones and I have no reading of the same 600 things with no branches, so how much of the half second is the branch walk is not known. Next step if it matters: time the same reads before anything is filed. Making them faster would mean changing the four readers, which is a production migration and Evan's yes. |

## 71. The Tree of Life by keyboard, in words, and on a phone (Wave 2, Part 2, 22 Dec 2026)

| #   | What                        | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 71a | Keyboard through the canopy | **Default taken:** the picture still takes no focus (TreeCanopy's own note: a second list announcing coordinates). The branch list is a WAI-ARIA tree with one tab stop: arrows, Home, End, type-ahead, Right and Left to open and close, Enter or Space to open in the inspector. The canopy rings the limb the keyboard is on, and the pot for the Root Bed. Evan's to change if he wants the picture itself to be a tab stop.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 71b | The outline view            | **Default taken:** a Picture / Outline switch. The outline drops the picture and says each branch's season and what is filed in words. It starts as the picture on every visit, because no tree module may keep anything in the browser (branchPrivacy.test.ts). Remembering the choice would need a site-wide setting outside the tree.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 71c | Find a branch               | **Default taken:** offered from 8 branches. It reads the name, keywords and synonyms; accents and case don't count. It shows the matches with the branches above them and dims the rest of the picture. Enter opens the best match (a name before a keyword) and puts the keyboard on it; Escape clears. The status line says a count, never a name. Kept in memory only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 71d | Seasons moving              | **Done:** leaves fade in and season colours ease over 0.8s. Reduce motion is the site's own `:root[data-motion='reduce']` rule, which motion.ts sets from the system setting and the site switch; treeMotion.test.ts keeps tree.css from outranking it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 71e | Touch at 320px              | **Done, and checked in the Browser pane at 320, 375, 820 and 1280** (`scripts/mobile-audit.js`, made to name an injected 16px button and a 600px child first). The sweep found one real fault: a 60-letter branch name three levels down made the list 568px wide in a 272px column, so the whole tree scrolled sideways. The boxes above the name now may shrink, and where a name's floor and the count cannot share a line the count goes under the name. Every button in the room is 44px on a phone or touch screen (Plant, Grow it and File were 34px), and each list row's open/close target is 32×42. The Root Bed's File bar is pinned above the site's bottom bar; pinned at `bottom: 0` it sat behind that bar, which only the screenshot showed. Screens are in `docs/2026-12-22-tree-keyboard-and-phone/`. Not reachable here: Firefox and Safari, and a real finger. |

## 72. Release day and the way back (Wave 2, Part 3, 22 Dec 2026)

The checklist is `docs/2026-12-22-chronicle-branches-release-and-rollback.md`. Nothing was applied,
merged or deployed in writing it. Production was read (catalogue and four counts) at 11:33 AM EST on
22 Dec 2026: all four migrations on, every Check B value as recorded, 0 branches made by anybody.

| #   | What                                   | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 72a | How the six PRs merge                  | **Answered by Evan, 27 Dec 2026: all at once, through #598** (`chronicle/release-candidate`, which carries these six and Wave 2). As it was asked: #578's branch contains #564, #568, #571, #574 and #576 and merges into `main` cleanly, so merging #578 alone lands all six in one deploy and GitHub marks the rest merged. One at a time in the order #564, #568, #571, #574, #576, #578 is six deploys of the same end state. Neither changes what members see: `TREE_OPEN` keeps the tree out of the production bundle.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 72b | Turning the tree on                    | **Answered by Evan, 30 Dec 2026: yes, on.** One line (`TREE_OPEN` in `treeLink.ts`), in its own PR after everything else was merged, so that turning it off again is one revert and needs no SQL. A signed-in walk in production is Evan's: the tree needs a session.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 72c | The two rollback orders no guard keeps | **Documented and measured, not enforced.** 4A's rollback refuses while 4B's switch exists. Nothing refuses 4A's rollback while 4E is on (a restore then fails for members), and nothing refuses the move fix's rollback while the writers are on, which is the one that can show a private branch's contents: the rehearsal measures 1 branch left open inside a private one that way and 0 with the fix. A guard in each of those two ROLLBACK files would enforce it (the move fix's would refuse while `chronicle_branch_move` exists). Not added here: the four files are the ones db guards already proves byte for byte, and changing them is a decision.                                                                                                                                                                                                                                                                                                   |
| 72d | Putting a part back after a rollback   | **Default taken:** a new migration with a new timestamp carrying the same SQL, with its own line in `applied.md5`. The rollback files leave `schema_migrations` alone, so the old rows stay as the record of what ran. The rehearsal shows all four go back on over members' rows and come out byte for byte the same.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 72e | The data-changing halves               | **Never on a general yes.** 4B's PART 2 closes every open branch; 4A's PART 2 unfiles everything and deletes every branch, which widens what friends see and cannot be undone. Neither is rehearsed. Each needs its own yes with the file's counts read first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 72f | A newer copy restored after a rollback | **Known, not closed.** With 4E rolled back, a file saved while it was on restores its things unfiled at their own sharing levels. Nothing about rolling back makes it worse than before 4E, but it is the one way a rollback can show something a private branch was hiding. The checklist says to warn before a restore on a rolled-back site.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 72g | The rehearsal's first run              | **Green**, db guards run 51135969024 on chronicle/release-readiness at 0534781f (22 Dec 2026). It failed twice first, as the step requires: out of order, 4A's rollback said "roll back Part 4B (chronicle_branch_set_private) before this"; and with a rollback that closes branches, "after no4b the friend is shown something different". Then the four rollbacks and four migrations over 4 branches, with the friend shown the same seven sightings throughout and neither hidden thing at any step.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 72h | The section numbers met `main`'s       | **Settled on `chronicle/release-candidate`, twice.** These four sections were 35 to 38 on their branches. `main` reached its own 35 on 22 Dec 2026 (#561) and stood at 42 by 4:13 AM EST on 23 Dec, so every draft in the stack conflicts with it: in this file, and in `.github/workflows/db-guards.yml`, where both sides added steps in the same place. The later branch takes the next free numbers, which is what #561's did, so these became 43 to 46: 37 references in 27 files, every one a comment, and the four applied migrations changed in their header comments only (the md5 check passes). The other way round would renumber eight of `main`'s sections and whatever points at them. #564, #568, #571, #574, #576 and #578 were not touched. **Again on 27 Dec 2026:** `main` had reached 63, and the Instrument's drafts, next to merge and already level with it, hold 64 to 68. So these are 69 to 72, and nobody has to renumber after them. |

## 73. The Tree of Life's picture, v2 (24 Dec 2026)

The art direction is `VISUAL-SPEC-V2.md` in `G:\My Drive\AI Agents\Gemini\tree-of-life-v2-study\`
(the request named `tree-of-life-v2\`, which does not exist; the study folder holds the file). The
branch is `chronicle/tree-v2-art`, cut from `chronicle/release-candidate` (#598) at 1b36df48.
Nothing was applied, merged or deployed, and `main` and the six older drafts were not touched. The
tree was still development only then: `TREE_OPEN` was unchanged and a production build has 0 chunks with
the tree in it. Stills are in `docs/2026-12-24-tree-v2-art/`.

| #   | What                                                  | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 73a | Summer is the theme's accent                          | **Default taken.** Every colour in the picture is mixed from the theme's own tokens, so it follows all of them, custom ones included. That makes summer whatever the accent is: on a red theme, summer leaves are red. A season is also said by how the limb bends, how many leaves it has and their shape, so it does not rest on colour. Evan's call if summer should be green on every theme; a fixed green would need its own contrast check against each.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 73b | Three hues the themes do not have                     | **Default taken.** Wood, autumn's amber and the pot's clay start from a fixed hue and are each mixed with a theme token (`TreeCanopy.test.tsx` refuses a bare hex and a mix of two hexes). The spec's separate dark and light ambers were not used: one amber mixed with `--text` reads on both.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 73c | Picking a branch steps the rest back                  | **Default taken, the spec's figure:** everything off the picked branch's line goes to 0.34. A search dims to 0.25 and is a separate thing. One line each in `tree.css` if Evan wants them stronger or weaker.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 73d | A bud on an empty branch                              | **Default taken, and not in the spec.** A branch with nothing filed, in spring or autumn, shows one bud at its tip. A new tree is nothing but such branches and was drawn as bare wood on the day it was planted, which read as winter. Summer already has its crown there and winter its own buds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 73e | A tap picks the nearest limb                          | **Fixed here; found by a real tap at 320px.** Each limb had a 30px touch band of its own, and on a phone a young tree's limbs are about 20px long and leave one point, so the limb drawn last took every touch: a tap on the third branch of six opened the sixth. The picture now listens once and asks which bend is nearest the press, within 15 screen pixels. Checked with a tap on each of six limbs in Chrome and WebKit and a click in Firefox. Left as it is: on a 100-branch tree on a phone, twigs are closer together than a finger. The nearest still wins, and the list is the control that reaches every branch by name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 73f | The sway, and what it costs                           | **Default taken: on, in steps.** Leaves stir (never the wood, never in winter, never a branch showing only buds), and reduce motion stops it. An eased sway is a new picture every frame, and wherever something else on the page is already asking for frames the browser lays out and paints the tree for each. Measured in Chrome on this machine on 24 Dec 2026, as milliseconds of main thread per second at a 1280 window, where the site runs a per-frame loop of its own (floor about 90): 100 branches eased 621, in steps 310; twelve branches eased 391, in steps 185. At a phone's width, where nothing else forces frames: 40 to 56 against a floor of 7. Each step moves the farthest leaf under half a pixel at the widest the picture is drawn. Those figures were taken at about 175 frames a second; a 60Hz screen pays about a third. **Evan's call** whether that is acceptable for an effect nobody asked for by name. The cheaper options, none built: no sway past 24 branches; pause it while the picture is off screen; or off, with the seasons still said by shape. Not judged by a person's eye: whether the stepped sway looks as smooth as the eased one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 73g | The leaf fade-in kept a layer per leaf                | **Fixed here; it came from §71d, not from this part.** The fade filled forwards, and Chrome kept every leaf on a compositor layer of its own for as long as the page stayed open: 174 layers on 100 branches against 49 without. The fade ends where a leaf rests, so it now holds nothing. `treeMotion.test.ts` refuses a forwards fill anywhere in `tree.css`. Still there: about 25 layers the browser makes because swaying leaves overlap the limbs drawn after them. Drawing all leaves above all wood would remove them and changes the picture's order, so it is not done.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 73h | A small tree fills a third of the frame               | **Parked.** The layout is `canopy.ts`'s and this part did not change it: the keyboard ring and the stress tests rest on it. Fitting the frame to a young tree, or zooming to the picked branch, is a layout change with tests of its own. Evan's call whether it is wanted before the tree opens.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 73i | A cue for private and open branches                   | **Parked: it needs Evan's wording and a decision.** The spec rings a private branch ("Private · Kept in your tree"). Branches are private unless opened, so that ring would be on nearly every limb and mark nothing. Nothing is drawn; the list says Private in words, as before. If a cue is wanted it should mark the open ones.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 73j | Archived branches in the picture                      | **Parked, not built.** The spec's ghost bough and "Restore to canopy". An archived branch is not in the picture at all, as in v1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 73k | Planting, and the hint toward a branch                | **Part built here, the rest parked.** Built: while a thing in the Root Bed is under the pointer or has the keyboard, the picture draws a dotted line from the pot to the limb it would be filed on (the branch chosen for it, or else its suggestion), lights that limb, and shows a leaf of the thing's kind where it would land. And a branch that has just taken something is lit for a moment: 1.6 seconds, fading, or a still light for the same time under reduce motion. The dots do not move, because marching them repaints the picture every frame, which is the cost 73f is about. **Not built:** the spec's leaf flying from the list row to the limb, the flock when several are filed at once, and a leaf unfurling as it lands. The first two need the row's place and the picture's at once, and a still equivalent. The third needs every leaf wrapped in a group of its own, because a leaf's turn is its `transform` attribute and a CSS scale replaces it. **Evan's call** whether the line and the light are enough or the flying leaf is wanted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 73l | High contrast and forced colours                      | **Built, and checked in two browsers' emulation; not in Windows' own contrast themes.** A browser in this mode replaces the page's colours and leaves an SVG's as written: with it on, 19 of the picture's 24 painted parts were still the theme's greens and browns, on whatever background the person had asked for. `tree.css` now ends with one `forced-colors` block that redraws the picture in the person's own colours: wood, leaves and soil in the text colour, and whatever is picked, ringed, pointed at or just lit in the highlight colour. The washes behind the boughs, the glow and the grain are left out, being tints. The seasons still read, since none was ever said by colour alone (73a). The same block fills the picked row of the branch list, the pressed filter and the chosen kind under "Plant something": each was said by a border's colour or a tint, the mode removes both, and the picked branch looked like every other row. Checked in Chrome (Playwright's switch) and Firefox (its own "use my colours" preference), light and dark: 0 parts of the picture outside the person's colours with the block, 23 without it (counted with a line drawn, which is why it is more than 19). `TreeCanopy.test.tsx` asks the block to answer every paint in the sheet, so a shape added later with a colour of its own fails until it has an answer. **Not checked:** Windows' contrast themes themselves. In some the highlight colour is close to the text colour, which is why a picked limb is also told by a band wider than the limb. **Known, outside the tree:** the rest of the site has no `forced-colors` rule, so a pressed button anywhere else has the fault the tree's filter strip had. That is the site's to decide, not this branch's. |
| 73m | What was and was not reachable                        | **Checked in real browsers through Playwright:** installed Chrome, installed Firefox, and Playwright's WebKit build (not Safari). In each: the sway runs in steps, nothing animates under reduce motion and a leaf filed a moment ago is fully there at once, a 320px page does not scroll sideways, and a tap or click on each limb opens that branch. Firefox could not be given the system's reduce-motion setting by the harness, so it was given the site's own switch. The second part in the same three, each with and without reduce motion and Chrome again at 320px: the line appears on hover and on focus and goes when the pointer leaves, the light is on exactly the branches filed into and gone inside two seconds (a still light under reduce motion), and after every press in the Root Bed the keyboard's focus is on something. Forced colours in Chrome and Firefox only: Safari has no such mode. **Not reachable:** Safari itself, a real finger, Windows' contrast themes, and production with the tree on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 73n | The tree was hidden in a production build, not absent | **Fixed here; it came with the candidate branch.** Production had it only between #598's deploy and this one's, on 27 and 28 Dec 2026, and nothing there could open it. The room imported the tree outright and hid it behind `TREE_OPEN`. That folds the page out of a production build and keeps two things a bundler cannot drop: the picture's `memo(...)` components and `tree.css`. Every check so far had asked for the page's heading, "Your branches", which was in 0 chunks, while the Chronicle chunk held the picture's code and the Chronicle stylesheet was all of `tree.css`. The room now fetches the tree from inside the gate, so there is no path to it: the Chronicle chunk went from 131,396 to 122,129 bytes and the 6,971-byte stylesheet is gone. `treeGate.test.ts` refuses any import of a tree module from outside the tree, and the release checklist's check now asks for the page, the picture and the stylesheet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 73o | The tree's layout rules in the site's stylesheet      | **Known, left.** `index.css` holds about 5.6 kB of layout for the tree's room from Part 4D (36 class names), and `index.css` ships to everybody. Nothing uses them without the tree, and none is paint. Moving them into `tree.css` changes which sheet comes last, so it wants its own look at four widths. Evan's call whether that is worth doing before the tree opens.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 73p | Where the keyboard is after a press in the Root Bed   | **Fixed here; found by pressing File from the keyboard in a real browser. It came with the candidate branch (§71), not from this part.** Five presses in the Root Bed grey or remove the very button pressed, and the browser then puts the focus on the page itself, so a keyboard or screen-reader user was back at the top after each: File (which greys itself), "Maybe: a branch" and "Use the suggestions" (which remove themselves), and both answers to the question about a shared thing. Now "Maybe" hands the focus to its own row's list, "Use the suggestions" hands it to File, and File and both answers hand it to the panel's heading, with what is left to sort straight after it. Nobody who has already moved elsewhere while a filing was in flight is pulled back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## 48. The Tree of Life's panel, list and outline (24 and 25 Dec 2026)

The branch is `chronicle/tree-polish` (#609), merged after #598 (69 to 72) and the picture's own part
(#604, section 73). No SQL was applied, and `TREE_OPEN` is unchanged.

| #   | What                                                       | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 48a | A branch's panel opened off the screen                     | **Fixed here.** With 100 branches, a tap on one left its panel 1,292px down a 700px phone screen, and 1,400px down a 900px laptop screen (Chrome, 24 Dec 2026), and nothing on the screen changed. Now every pick, from the list, the picture, the Root Bed or the search box, brings the panel into view (`treeReveal.ts`). **On one column** (under 900px) the page goes to it and a pinned "Back to the list" or "Back to the picture" goes back to where it was opened. **Beside the picture** a list longer than about half the screen scrolls in a box of its own, so list and panel are on the screen together. **Beside the outline** the panel was already pinned, but one taller than the screen could only be read to its end by scrolling past every branch, so it scrolls by itself. The keyboard stays on the branch if the branch is still on the screen and goes to the panel's name if it is not. A press on the branch that is open lets it go only when its panel can be seen; otherwise it asks for the panel. A bottom sheet was not used: it would cover the list, trap the keyboard and put a phone's own keyboard over the panel's fields.                                                                                                                                                                                                                                       |
| 48b | Growing a branch inside another closed the panel           | **Fixed here; found while checking 48a.** The panel asked for the new branch before the tree had been read again, and the room lets go of a branch the tree does not have. The workbench never showed it, because its stand-in answers at once; with 20ms on every answer the panel closed each time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 48c | What the panel shows first, and what is folded             | **Default taken.** Everything in a branch's panel used to be open, and a phone scrolled two screens of form to get past it. Open now, in this order: the branches above it (each a way there), its name, season and what it is for, what is filed on it, what grows inside it, and who sees it. **Folded to one line each until pressed:** "Name and words", "Where it grows" and "Put it away". A fold stays as it was left from one branch to the next. Two presses more to drop a branch than before. One word each in `TreeInspector.tsx` (`Fold`) if Evan wants any of them open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 48d | The list is lines, not boxes                               | **Default taken.** A hundred bordered boxes read as a form. Now: a rule down each branch's own, a tint on the one that is open, the season drawn before the name, two lines of a long name before it is cut (one, and cut at "School and the l…", before), and 34px a line on a mouse, 44px on touch as before. Nearly every branch is Private and most hold nothing, so what is **Open** and what holds something are the words that stand out. From eight branches there is "Close all" and "Open all". **Evan's call:** whether a long tree should start closed. It starts open, as it did.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 48e | A season beside a name                                     | **Default taken.** Three leaves, one, one half gone, and an outline: four shapes, so none rests on colour (73a), and the word or its hidden twin is still there for a screen reader. The four colours are #604's recipes copied into `treePanel.css`, because its `tree.css` is on another branch. **When both are in one branch** the recipes should be said once. The kinds of thing filed stay words in the panel; #604 has a leaf shape for each, which could go beside them then.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 48f | Fields in the tree only                                    | **Default taken.** Text boxes, menus and the description box were the browser's own, the description in a typewriter face. They now have the site's type, rounded corners and an edge of at least 4.4 to 1 in light and dark, inside the tree's room only. The rest of Chronicle still has the browser's. Evan's call whether to carry it across; that is a change to live rooms and not this branch's.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 48g | Where the keyboard is after a press in the panel           | **Fixed here; the same fault as 73p, in the panel.** Nearly every press there greys or removes the button pressed, and the browser then puts the keyboard at the top of the page. Each now lands on the question it raised, the button that raised it, or the heading of its part, and a refusal is said in the part it is about instead of at the top of the panel, which is off the screen from the bottom of it. Somebody who has moved to another part of the page is left there (`treeLand.ts`, now used by the list of what is filed as well).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 48h | What 100 branches cost                                     | **Measured, left.** In the development build in Chrome at 1280, 25 Dec 2026, before and after taken in turns: picking a branch 24ms and 27ms, closing one 14ms and 18ms, clearing a search 45ms and 50ms, moving by arrow key under 1ms both. The list has half as many elements again, the drawings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 48i | What was and was not checked                               | **Checked in real browsers through Playwright:** installed Chrome at 320, 820 and 1280, installed Firefox and Playwright's WebKit build at 320 and 1280; dark, high contrast and reduce motion in Chrome only; and #604 merged with this in a throwaway copy (306 tests pass, no conflict in code, one in this file: keep both sections). **Not reachable:** Safari itself, a real finger, a real screen reader, Windows' contrast themes, and production, where the tree is off. Stills are in `docs/2026-12-25-tree-panel/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 48j | A repeating goal can be missing from a branch's number     | **Open: it needs SQL, so it needs Evan's yes. Nothing was applied and no migration was written.** Before windows had ticks of their own (10 Nov 2026), ticking a goal that repeats set `done_at` on the goal itself, and nothing clears it (`chronicle_goal_marks_for` still reads it as that night's tick, so clearing it is not the fix). Such a goal is still going, and every other part of Chronicle treats it so. `chronicle_branches_mine` counts goals where `done_at is null`, so the number beside its branch leaves it out, and the Root Bed leaves it out as well when it is not filed. The panel lists it, unmarked: in the workbench "Floss" is one, and Kids says 7 over a list of 8. **The change:** in a new migration, `create or replace` that one function with `and (g.done_at is null or g.repeat_every is not null)` in its goals count, and the same revoke and grant under it; then the page's own rule for the Root Bed (`bed` in `TreeOfLife.tsx`) and the workbench's (`live.goal` in `branchPreview.ts`) take `repeats(g)` too, in the same release. No row changes and nobody else can read it. **The other way, with no SQL:** count on the page from the lists it already reads. Not recommended: the server would go on answering a wrong number to anything else that asks. Nobody meets this until the tree opens, so it can go in with the next Chronicle migration. |
| 48k | The Root Bed's last "Show more" takes the keyboard with it | **Known, not fixed yet.** Pressing it a last time removes the button, and the keyboard goes to the top of the page. It is the one press in the Root Bed that 73p does not cover, and it was left because #604 was changing `TreeTriage.tsx` at the same time. Both are in now, so it can be fixed on its own.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 48l | A day note from more than 400 days ago                     | **Known, left.** The server hands out at most 400 days of notes at once. An older one that is filed is counted and listed, as "A day note" without its words, and can be moved or unfiled. An older one that is not filed is not in the Root Bed at all. Chronicle started in October 2026, so only a note written for a day long before then can be one. Reading further back is a second request, not SQL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 48m | A cue for a private or an open branch                      | **Still 73i, still Evan's wording.** The list now makes "Open" stand out and leaves "Private" quiet (48d). The picture draws neither.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 48n | How the three drafts were merged                           | **Done, 27 and 28 Dec 2026, on Evan's yes:** #598, then #604, then this. The numbers moved on the way: `main` had reached 63 and the Instrument's drafts hold 64 to 68, so #598's 43 to 46 are 69 to 72 and #604's 47 is 73. This one kept 48, which `main` had left free.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

---

## 77. Live tables: what the fixes for the two catches leave open (22 Dec 2026)

**What is built.** Both catches from Evan's audit of step 6 are fixed on
`claude/lab-live-catches-fix`, as the plan's subsection "Two catches from Evan's audit" (#563)
describes. Every new test of a changed behaviour was red on the unfixed code first; the others pin
what must not change, and passed before and after. The plan's step 6 defaults 33 to 37 say what
changed.

- Catch 1: before a tab starts a round, it keeps a claim to that round only from a socket of the
  claimant's own account. Claims are kept per claimant, and the winner among the starters is
  chosen at the start.
- Catch 2: a game moving between one account's tabs after the countdown, with no snapshot heard,
  loses the round instead of starting again from nothing. With nobody else's account in the room
  nothing moves, and each tab runs a copy of its own as before. A runner that hides with no other
  tab of its account able to take over goes on in place when shown again.

None of it is reachable yet: `LIVE_TOYS` is empty, and only the DEV probe mounts the hook. So
nothing below costs anybody anything until the step that turns live tables on. Each item is a
call to make before that step, or to leave as the default says.

| #   | What                                                                 | State                                                                            |
| --- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 77a | Refuse a third party's honest relay of a claim before the start?     | **Default 33: yes.** The refinement that would keep it is untested.              |
| 77b | Close the same forged frames after the start                         | **Open.** A design change: claims that can be checked.                           |
| 77c | Keep an early `go`, or carry its remaining time on the wire          | **Open.** Keeping it narrows one case; carrying it closes three (a wire change). |
| 77d | A slow tab starting under its own account's claim, with no snapshot  | **Open, measured, predates the fix.** No test: it would pin a loss.              |
| 77e | Two runners in one account after a hidden older tab is shown again   | **Open, measured, predates the fix.**                                            |
| 77f | One person alone: handing the game to a tab it cannot know is hidden | **Open, measured.** Lost now; before the fix the toy restarted from 0.           |
| 77g | A start claiming at once, its link back in and its call slow         | **Open, measured, predates the fix.** Restarts the game, with nothing said.      |

**77a. The uid rule's cost.** Before the start a tab cannot tell a forged `tell` or `back` from an
honest one, so it keeps neither. Measured in the hook test's harness: with the relay dropping
Dee's handover claim {2, Dee} to a slow Cy, the only frame that carried it to Cy was Eve's honest
`tell`. Under the fix Cy refuses it, claims {2, Cy} herself with no snapshot, and every tab
reports the round lost. Before the fix that round played on. Without Eve the round was lost
either way.

A second honest path is refused the same way, measured too, and it ends worse. Ann, the lowest
starter, has her link out of the room as Cy starts round 1, and her call is slow. Cy claims
{1, Cy} and two steps are played. Ann's link comes back before her start does, and Dee's link
blips, so Dee's labin tells the room {1, Cy}. If Ann's start lands within one beat of her link
coming back (`BEAT_MS`, 10 s), before Cy's own re-told claim reaches her, Dee's is the only frame
that carries Cy's claim to Ann before her start. Under the fix Ann refuses it. Her start then claims {1, Ann} at once, wins the equal
epoch on her lower id, and has no snapshot, so it is a first run: `onClaim(1, null)`, a second
`go` (delivered three more times), every tab follows Ann, and Cy's game is thrown away with
`stopped` null everywhere. Nothing is reported: it is the silent restart catch 2 is about. Before
the fix every tab kept {1, Cy} and Ann followed. Without Dee's tell it restarts the same way on
main and with the fix, so the hole is 77g's and predates this; the gate removes a repair that
happened to cover it.

The refinement in the plan would let a third party's relay choose whom the tab follows, but never
what it holds as its own claim, and so would keep both repairs. It is untested, it would leave a
forged tell from a watcher to a seated player blinding her until the beat, and `r.heard` would no
longer be bounded by the uid rule. **If it waits:** a round is lost when the relay drops a
handover claim to a tab whose start is still on its way and a third party's tell was its only
carrier; and a round starts again from nothing when 77g's start, landing inside its beat, would
have been repaired by a third party's tell.

**77b. After the start.** `believeRef` has to accept a third party's `tell`, because that is how
a dropped claim is repaired. So the forged tell the pre-start gate now refuses still works a moment
later: it blinds a tab until the referee's beat, and one naming the receiver before the first
snapshot ends the round as lost (measured for #563). Closing it needs claims that can be checked,
which is a design change. Honest clients send none of these frames. **If it waits:** a friend's
modified client can spoil a round. It cannot read or change anybody's data.

**77c. The `go` a tab never believed.** A tab believes a `go` only after its own start, and the
`go` crosses the relay while the start crosses the call. So a tab whose call lags misses it, and
the fix for catch 2 counts the game as begun once the tab has followed another tab of its own
account this round, whether or not that tab had started the game. Three cases, measured:

- **A sibling that missed the `go` takes over during the countdown** (2.8 s of it left). The
  round is reported lost. Before the fix it sent a second `go`, every tab counted down again, and
  the round played.
- **An older sibling whose call lags is followed before its own start, and hides in that
  window.** The newer tab reports the round lost, though no `go` was ever sent. Before the fix it
  sent the `go` and the round played.
- **A tab opened after the runner hid, with nobody able to take over.** It never saw the game
  anywhere, so it starts it again from nothing with a second `go`, the same as before the fix.

Keeping an early `go`, the way `r.heard` keeps an early claim, narrows the first. It cannot help
the second, where no `go` was ever sent and rule (b) still fires, nor the third, whose tab did not
exist when the `go` went. It also gives a friend whose call lags the countdown they miss today.
Carrying the `go`'s remaining time in `tell` and `back` closes all three, at the price of a wire
change. **If it waits:** each is a
lag or a hide landing inside a few seconds' window, and the first two are said as a lost round
rather than played wrong.

**77d. The account's own claim before the start.** The plan reasoned this one; it is now measured,
and it behaves the same on main as with both fixes. Ann has two tabs, both hidden as the round
starts, so Cy is its first referee. One of Ann's tabs has a slow call. Both are shown, and Cy
hides, so Ann claims {2, Ann}.

- **The older tab is the slow one.** The newer holds the claim and follows the older, whose
  round has not started, so nobody runs. When the older tab's start lands, it starts holding
  {2, Ann} with no snapshot (snapshots heard before a tab's start are not kept), and every tab
  reports the round lost.
- **The newer tab is the slow one.** The older resumes from Cy's last snapshot and the round
  plays on.

No test is committed for it: one would be red with no fix, or it would pin the loss. Keeping the
snapshots heard before a tab's start, the way its claims are kept, is the likely fix. **If it
waits:** a round is lost when the referee hides while the account's older tab is still waiting
for its start.

**77e. Two runners in one account.** Measured with the third case of 77c: once the late tab is
running, the first tab shown again runs as well, because nothing makes a running tab give the
round back to an older sibling that returns. Both run on main too. With the fix, the older one
goes on with its own game where it was only while no snapshot from the newer one has reached it;
once one has, which is the usual case for a toy that snapshots from its first step, it resumes
from that snapshot (a hook test pins this). The newer one goes on with the game it started again.
**If it waits:** the room hears two games from one person until one of the tabs hides or closes.

**77f. One person alone, then somebody let in.** While nobody else's account is in the room, the
relay carries nothing between one person's tabs, so a tab cannot know its sibling is hidden. Once
a watcher is let in, the newer tab stops for the older one, which is hidden, and takes the game
back a moment later with no snapshot heard. Measured: with the fix the round is reported lost;
before it, the toy started again from nothing. With a snapshot heard it resumes either way. The
likely fix, untested: keep the newer tab's own game paused when it stops, and go on with it if it
runs again before any snapshot is heard. **If it waits:** it needs one person on two tabs, the
older one hidden, and a watcher let in after the countdown, before the first snapshot.

**77g. A round's own start, claiming at once after its link came back.** Found while measuring 77a,
and identical on main and with both fixes. Ann, the lowest starter, has her link out of the room
as Cy starts round 1, and her call is slow. Cy claims {1, Cy} and the game plays. Ann's link comes
back before her start does, so her labin tells the room nothing (her own round is not on yet) and
nobody answers it with a back. When her start lands it claims {1, Ann} at once, as a round's own
start always does (the 1 s wait after a labin is for handovers only). Her lower id wins the equal
epoch and she has no snapshot, so it is a first run: a second `go`, every tab counts down again,
and Cy's game is thrown away, with nothing reported. Measured: every tab follows Ann, her toy is
handed `onClaim(1, null)`, the `go` is delivered three more times, and `stopped` is null
everywhere. The test that does not hold her call back, "the lowest starter, out of the room when
the round was told", stays green because her start lands while her link is still out. No test is
committed: it would pin a restart. The window is bounded by the referee's beat: Cy re-tells his
claim every `BEAT_MS` (10 s), and his own `tell` passes the uid gate, so a start that lands more
than one beat after Ann's link came back finds {1, Cy} already heard and follows it (measured:
green with the start held 10.5 s, red at 1.5 s). Likely fixes, untested: a start whose link came
into the room during the round waits a back's round trip, as a handover does; or a labin asks
who holds the role even when its own round is not on yet. **If it waits:** it needs the lowest
starter's link out as the round starts, and back less than one beat before her call delivers the
start, which one bad network can do to both.

---

## 78. The Morph toy: how much Melt may swell in the middle (22 Dec 2026)

**What is built.** Morph, a standalone Lab toy (`#lab?demo=morph`, `src/gpu/Morph*`), on
`claude/lab-morph`. It has two styles. Glide, the default, slides the ink from one drawing to the
other. Melt mixes the two drawings' distance fields and subtracts a bulge that peaks halfway.
Mixing two fields is a fine morph for two solid shapes and nothing at all for two thin lines: the
mix is positive everywhere between them, so with no bulge the middle frames are blank. `meltBulge`
picks, per pair, enough bulge that the way from each point of one drawing to the other's nearest
line is inked at every frame, plus a hair, capped at `BULGE_MAX` = 0.3; past the cap, drawings far
apart melt through a gap instead. A test holds that the middle between two thin lines is not empty.

**The cost, measured twice by separate paths (the stage's GPU readback, and the pure `meltFrame`
on a 256² CPU grid).** At 24 frames with Smooth easing, Melt's middle frame carries about **5.6×**
the ink of either end for Square → Star (bulge 0.182) and **4.3×** for Circle → Heart (0.134).
For **Triangle → Spiral** (0.172) the middle is a solid blob: a disc of radius 0.3 at the centre
is 10% inked at frame 1, **94% at frame 12, 100% at frames 13 to 15**, and 36% at frame 24. Neither
outline can be seen for about four frames.

| #   | What                                         | State                                                     |
| --- | -------------------------------------------- | --------------------------------------------------------- |
| 78a | Melt's middle-frame swell, worst on a spiral | **Default: keep the no-vanish guarantee as built.** Open. |

**78a.** The levers:

- **A lower `BULGE_MAX`.** It thins the middle, and gives up the guarantee for pairs that need more.
- **A small fixed bulge.** A thin line may thin out briefly mid-morph.
- **A different third preset** for Melt in place of Triangle → Spiral.

Whatever is chosen, measure the middle frame of all three presets, not only the opening one.
**If it waits:** Glide is what the toy opens on, so Melt is one press away, and only the third
preset looks like a blob rather than a morph.

---

## 79. The Morph toy v2: keyframes and tints (22 Dec 2026)

**What is built.** On `claude/lab-morph-v2`, stacked on PR 577: Morph holds two to eight drawings
(Shape A to Shape H), morphs through them in order, and gives each its own tint. The stage opens
as it did, Square → Star in one ink, until somebody presses + Add keyframe; the room around it is
new in places (the ← → ✕ row and the swatches under each pad, + Add keyframe, a fourth preset,
"Frames per step" and the Export fold). The calls below were ambiguous in the brief; each has a
default that is built, and each can be changed without touching the others.

| #   | What                                         | State                                                    |
| --- | -------------------------------------------- | -------------------------------------------------------- |
| 79a | Shape B's default tint                       | **Default: Sky, the same as A.** Open.                   |
| 79b | Swap, once there are more than two           | **Default: it becomes ⇄ Reverse.** Open.                 |
| 79c | How long "Put it back" is offered            | **Default: until it is put back.** Open.                 |
| 79d | What a preset may change                     | **Default: drawings only, and it only ever adds.** Open. |
| 79e | The colour of a step to or from an empty pad | **Default: the inked side's tint, all the way.** Open.   |
| 79f | Whether choosing a tint is undoable          | **Default: no, it is not in a pad's Undo.** Open.        |
| 79g | The melt fields on the GPU                   | **Built: one texture array sized for eight.**            |
| 79h | The filmstrip at 834 frames                  | **Built: lazy painting. Opening it still costs.** Open.  |
| 79i | The GIF's size and its frame ceiling         | **Default: 240 px, at most 240 pictures.** Open.         |
| 79j | Which frames a thinned GIF keeps             | **Default: every drawing, the rest evenly.** Open.       |
| 79k | A GIF of a morph faster than 50 fps          | **Default: it plays at 50, and says so.** Open.          |
| 79l | The sheet's cell size and frame order        | **Default: 128 px, every frame once.** Open.             |
| 79m | What the files are called                    | **Default: keys, frames, style, mode.** Open.            |
| 79n | Drawn on the CPU, not read from the stage    | **Default: the filmstrip's look, no glow.** Open.        |
| 79o | On the main thread, not in a worker          | **Built: sliced; finish() still blocks.** Open.          |
| 79p | A still stretch past 655 s in a GIF          | **Built: cut to 655 s, said after.** Open.               |
| 79q | Drawing on while an export runs              | **Default: the file is the morph at the press.** Open.   |
| 79r | When a GIF's speed is worth a sentence       | **Default: more than 5% from the stage's.** Open.        |
| 79s | Where the pads' ← → ✕ are explained          | **Default: once, in the hint, at every count.** Open.    |

**79a.** B opens in Sky so the stage opens in v1's single ink. Every new keyframe takes the swatch
after the last pad's (C Coral, D Gold, …), so the blend shows the moment there are three. The
alternative is B in Coral from the start, which shows the blend at once and changes the opening.

**79b.** ⇄ Swap at two drawings, ⇄ Reverse at more, and it is the same operation: the order turns
round, each drawing taking its tint, and each pad keeping its Undo, which takes the swap back (the
arrows under a pad differ there: they carry the drawing's Undo with it, 79s). "Swap" for eight
drawings would not say which.

**79c.** Removing a keyframe offers "Shape C removed — Put it back" after the pads, which restores
the drawing, its Undo, its tint and its place. Every keyframe removed waits, newest first ("Shape C
removed (2 waiting) — Put it back"), until it is put back or the room is left; nothing else ends
the offer. Its place is clamped to the end if the list has shrunk, ⇄ Reverse turns the waiting
places round with the pads, and the line is hidden while the morph holds eight, returning when one
is removed. A pad nobody drew in, with nothing to undo, is not kept: it has nothing to lose, and
kept, it would stand in front of a drawing waiting behind a full morph. Focus moves to Put it back
after a removal (+ Add keyframe if nothing is waiting), to the pad's ✕ after putting back, to the
same arrow after a move (the other once it hits the end), and to the new pad's ✕ when + Add
keyframe switches itself off at eight. **This replaced** an offer that ended at the next add, move,
remove or preset, on the reasoning that a place among other keyframes is a guess: the review
measured a drawing of two strokes removed and then + Add keyframe pressed, which left no way back
to it and said nothing. A drawing put back in a changed place is one arrow from where it belongs;
a drawing lost is gone. **Alternatives:** a list naming each removed drawing to choose from; or a
cap on how many wait (none is set: a removed pad is its strokes and its Undo, which is small).

**79d.** A preset sets the drawings from A on and adds keyframes when it needs more. It never
removes one and never changes a tint: a tint is the person's choice, a preset is a drawing.

**79e.** A step from an inked drawing to an empty pad keeps the inked one's tint at every frame,
because the morph fades there rather than changing shape, and a fade that also changes colour reads
as the ink becoming something nobody drew.

**79f.** A pad's Undo takes back strokes, Clear and a preset's drawing. A tint is one press to
change back, so it stays out of the history rather than mixing two kinds of step in one Undo.

**79g.** A fixed allocation for eight: an `r16float` 256² texture array of eight layers (1 MB), a
57,344-byte points buffer and a 64-byte uniform, with one bind group. Adding or removing a keyframe
makes and frees no GPU object; a layer is baked only when its drawing changed, and an empty pad is
never baked. Measured in headless Chromium: three live objects from opening, through eight drawings,
back to two; a three-shape preset baked three layers. **K separate textures** would hold 256 KB
at two drawings rather than 1 MB, but would allocate and free a texture on every add and remove and
rebuild bind groups with them. That alternative was reasoned, not measured.

**79h.** 8 drawings × 120 frames a step is 834 thumbnails. A thumbnail paints only within 640 px of
the strip's view (an IntersectionObserver rooted at the strip), with every thumbnail painted at
once where there is no observer, and after 1.5 s where the observer never answers. HomeSnake.tsx
records an embedded view where it does not, and happy-dom's `observe` is a stub that never calls
back. Measured headless (SwiftShader, so the absolute numbers are that machine's): frame pacing
while playing is the same as the default (median 16.7 ms, p95 16.8 ms). The cost is at opening: a
174 ms task building 834 buttons, then 121 ms painting the 49 near ones, against 76 ms in all for
the default's 24. **If it matters:** render only the thumbnails near the view (virtualise), which
must keep the strip's one roving tab stop and its "frame k of N" names.

**The export (79i to 79q).** An Export fold under the stage makes a PNG sheet of every frame, or a
GIF of the morph playing, drawn on the CPU by the filmstrip's own painter (`morphPaint.ts`) and
handed to the browser as a download. Nothing is uploaded or stored, and the encoder is the paint
room's GifEncoder, imported unchanged and fetched only when a GIF is asked for.

**79i.** GifEncoder keeps two bytes a pixel for every picture until `finish()`, and `finish()` is
one call nothing can interrupt. Measured at the largest morph in headless Chromium on 22 Dec 2026:
at 240 px, 239 pictures held 25.9 MB and `finish()` took 228 ms; 834 pictures held 91.7 MB and took
708 ms; at 256 px a Melt of 834 held 104 MB and took 1,038 ms. So 240 px and at most 240 pictures,
about 26 MB here. A ping-pong of the largest morph would otherwise be 1,666 pictures, about 192 MB.
**Alternatives:** a bigger GIF (320 px costs 1.8 times the memory and time a picture), a higher
ceiling, or a size the person chooses.

**79j.** When a morph has more frames than the ceiling, each step keeps the same number of frames,
spread evenly with both ends always kept, so every drawing is in the file. Each kept frame is held
until the next would show, so thinning takes nothing off the lap: the file runs as long as the
GIF's own frame time allows, which is whole hundredths of a second (79k). The room says so before
anything is made, and a sweep of every K, F and mode checks all of it. For a ping-pong the room
counts the pictures there and back, which is what the ceiling is about: 123 frames there and back
is 244 pictures. (This said "runs exactly as long as the stage at that speed" until the review
showed it is true only where 100/fps is whole, and the room's sentence called a ping-pong of 123
frames "more than a GIF here holds (240)". Both corrected 22 Dec 2026.) The
alternative, every n-th frame, misses a drawing wherever n does not divide a step: at the largest
morph the stride would be 4, and frames 0, 119, 238 … 833 are 0, 3, 2, 1, 0, 3, 2, 1 mod 4, so
only A and E would be in the file. (The commit that built this, 38bc6abb, says "every drawing but
A"; the arithmetic here is the right one.)

**79k.** A GIF's delay is whole hundredths and browsers play 0 or 1 as 10, so a GIF plays at 50 fps
at most. Above that the file is made at 50 and the room says it runs slower than the stage. Below
it the delay is rounded: 12 fps holds each frame 8 hundredths, which plays at 12.5, and only 1, 2,
4, 5, 10, 20, 25 and 50 fps are the stage's speed exactly. Where the rounding puts the GIF's lap
more than 5% from the stage's, the room says what it plays at and which way (79r). **Alternative:**
keep the stage's speed above 50 by showing fewer frames, which drops frames the person asked for.

**79l.** The sheet is 128 px cells, `ceil(sqrt(n))` columns and as many rows as that needs, every
frame once in reading order whatever Loop or Ping-pong says: a sheet is the frames, not a
performance of them. 128 because the largest morph's 834 frames make 29 × 29 cells, 3,712 px a
side, 13.8 million pixels, under the 16.7 million iOS Safari allows one canvas; 160 px would be
21.5 million. Measured at that size in headless Chromium: 3.7 to 4.8 MB, made in 1.1 to 1.7 s with
no main-thread task over 73 ms. **Alternative:** a cell that grows for a short morph.

**79m.** Names say what is in the file: `morph-<K>keys-<frames>f-<style>.gif`, with `-pingpong`
before the extension when it goes both ways, and `-sheet.png` for a sheet. The frame count is what
the file shows: the kept count for a thinned GIF, every frame for a sheet.

**79n.** Both files are drawn on the CPU as the filmstrip draws its thumbnails, so they match the
filmstrip and work with no WebGPU at all: with it removed, the GIFs came out the same bytes. They do
not carry the stage's glow, and Canvas 2D anti-aliases its own way; the panel says so.
**Alternative:** read each frame back from the stage, which would match it, but needs WebGPU and a
GPU round trip a frame, and a room without WebGPU could not export at all.

**79o.** The work runs on the main thread in 12 ms slices with a turn for the page between, and
Melt's fields are worked out eight rows at a time (one at 240² is a block of 110 to 127 ms,
measured over five pairs; commit 38bc6abb's "up to 141 ms" was the 256² figure). What cannot be
sliced is GifEncoder's `finish()`: at the ceiling it is the page's one long task, measured 271 to
332 ms in headless Chromium, and likely around a second on a phone several times slower; the room
says "finishing" first. **Alternative:** a worker with an OffscreenCanvas, which frees the page
during `finish()` at the cost of running the painter and the encoder in a second bundle.

**79p.** A GIF can hold one picture 655.35 s at most (16 bits of hundredths). A still stretch longer
than that is reachable only at the slowest speeds with several identical or empty drawings in a
row, for example one drawing and seven empty pads at 1 fps and 120 frames a step. It is cut to the
limit, and the room says after making the file how much shorter it runs, because only the pixels
say whether two pictures are the same. Before this was handled, the stretch wrapped round silently:
725 s of dark played as 69.6 s. **Alternatives:** warn before making, by predicting still
stretches from empty pads and repeated drawings (exact for those, not for a melt that stops
changing); or teach the encoder to write a long hold as two pictures, which is gif.ts's to decide.

**79q.** A file is made from the morph as it stood when the button was pressed. Drawing, changing
the speed or adding a keyframe while it is being made changes the next export, not this one. The
alternative, restarting on every change, would never finish while somebody draws.

**79r.** A frame held a whole number of hundredths plays at 100/delay fps, which is the stage's speed
only where 100/fps is whole. The room says so when the GIF's lap is more than 5% from the stage's
(`gifOff`, `GIF_OFF_MOST`): "A GIF times its frames in whole hundredths of a second, so at 40 fps it
plays at 33.3 fps and runs slower than the stage." Within the Speed slider that is 18, 22, 23, 27 to
31 and 36 to 47 fps (and above 50, where the 50 fps ceiling is the reason and says so); the default
12 fps is 4% off and says nothing. The review measured the gap unspoken at 40 fps (20% slower) and
29 (13% faster) while 51 fps, 2% off, carried a note. **Alternatives:** say it at any gap, or at 2%,
which would add 8, 12, 13, 15, 16, 19, 21, 24, 26, 32, 35 and 48 fps — the default 12 among them;
or make the GIF keep time by varying each frame's hundredths so the lap adds up, which paces the
frames unevenly.

**79s.** The ← → ✕ under each pad are glyphs with names only for a screen reader, in columns too
narrow for a word at 320 px, and the room's own hint uses ← and → for stepping a frame. So the hint
says it once, on screen. From three keyframes on, it says that the ← and → under a pad move its
drawing earlier or later and its ✕ takes it out, with Put it back to bring it back. At two it says
that ← and → move that drawing, with its tint and its Undo, to the other place, and leaves the ✕
out because it is off there. **Corrected the same night:** this first said the row "first does
something" at three and left the two-pad hint as v1's. That was wrong: the row is drawn at two, its
arrows act there, and v1 had no row at all, so the opening room showed bare arrows with no word on
screen. ⇄ Swap does the same reorder at two, but differently: it leaves each pad its own Undo,
where an arrow carries the drawing's Undo and tint with it. **Alternatives:** hide the row at two,
since ⇄ Swap already reorders two drawings and ✕ is off there, which takes the bare arrows and their
sentence out of the opening (the swatches, + Add keyframe, the fourth preset and the Export fold
would still be new); a word on each button where the pad is wide enough ("✕ Remove" at 160 px and
up); or a visible caption over the row. The last two cost room on the 38 px columns of a phone at
eight drawings.

---

## 80. The Morph toy v3: onion skin, mirror and looks (22 Dec 2026)

**What is built.** On `claude/lab-morph-v3`, stacked on PR 579: two switches above the pads,
Onion skin and Mirror, both off. Onion skin lays a faint layer under each pad showing the drawing
before it and the drawing after it. Mirror draws every stroke again, reflected across the line
down the middle of the pad. Neither reaches the stage, the filmstrip or a file; only the strokes
Mirror adds do, because they are strokes. The calls below were ambiguous in the brief; each has a
default that is built, and each can be changed without touching the others.

**And the looks (80h onward).** A row of four switches under the stage, beside Glide and Melt,
chooses how the stage draws the ink: Soft, Clean, Neon or Liquid. Only the stage changes; the
drawings, the timing and the tints are the same in every look, Soft, Clean and Neon draw the same
shape, and Liquid runs close strokes together and rounds corners (80l). The filmstrip and both
files keep the plain ink they have always had (79n). The room opens on Soft, which is the stage as
it was.

| #   | What                                         | State                                                   |
| --- | -------------------------------------------- | ------------------------------------------------------- |
| 80a | Onion skin when the room opens               | **Default: off.** Open.                                 |
| 80b | Mirror at first, and a stroke on its line    | **Default: off; a stroke on the line kept once.** Open. |
| 80c | A mirrored stroke where only one fits        | **Default: refused at the touch, said aloud.** Open.    |
| 80d | What a pad's label counts                    | **Default: both halves, as two strokes.** Open.         |
| 80e | How a ghost looks                            | **Default: before solid, after dashed, faint.** Open.   |
| 80f | Where the switches are explained             | **Default: a line of words while either is on.** Open.  |
| 80g | Turning Mirror off in the middle of a stroke | **Default: that stroke stays mirrored.** Open.          |
| 80h | Which looks, their names, the first          | **Default: four; opens on Soft, not kept.** Open.       |
| 80i | The looks where there is no stage            | **Default: shown, off, with a reason.** Open.           |
| 80j | Melt in Liquid                               | **Default: Melt's shape, lit; no merging.** Open.       |
| 80k | A drawing fading in Liquid                   | **Default: it dims; a lifting pen thins.** Open.        |
| 80l | How near strokes must be to merge            | **Default: under about 1.4 pens of gap.** Open.         |
| 80m | What Liquid may cost                         | **Default: about Soft's; 3× Clean at 1440.** Open.      |

**80a.** Onion skin opens off, so the room opens as v2 did. At two drawings each pad would ghost the
other, which on the opening Square → Star is a star under the square and a square under the star:
a busy first look at a toy whose first job is to show one shape becoming another. One switch
covers every pad. There is no ghost past either end, because the morph has no step from the last
drawing back to the first (two drawings make one step, eight make seven). **Alternatives:** open
on; a switch per pad; ghost the neighbour round the end, which would show a step the stage never
plays.

**80b.** Mirror opens off for the same reason, and reflects left to right only (x becomes −x),
across the faint cross's vertical line, which is where the stage centres the square. A stroke
whose every point lies within half the pen's resolution of that line (`onAxis`, under
`MIN_STEP / 2`) is kept once, because its reflection is the same ink. Measured before deciding,
with a Medium vertical line on the axis against three presets: in Melt the copy changes nothing
(the field differs by 0.00000 and the bulge and the middle frame are identical), while in Glide
it adds a second stroke, so the line's points travel 11 to 36 percent further to the other drawing
(spiral 140.94 to 156.16, square 143.06 to 187.29, circle 134.77 to 182.90, as morph.ts's `travel`
counts), and fading to an empty pad, every one of the copy's 127 segments lies on the original at
half ink, so the CPU-painted filmstrip and files show it twice as dark. A stroke one pen step off
the line, or crossing it, is mirrored as usual. **Alternatives:** keep the duplicate, which is
honest about what was pressed but spends a stroke of the 128 on nothing; mirror top to bottom, or
both ways (four strokes per stroke, which halves the room again).

**80c.** A pad holds 128 strokes, and a mirrored stroke is two. Where a pad has room for one, the
press is refused and the note says why ("Shape C has room for one more stroke, and a mirrored stroke
is two — turn Mirror off to draw it there, or Undo or Clear to make room."), aloud as well, because
a pad that is not full has nothing on it to explain the refusal. Refused at the touch rather than at
the lift, so no ink is painted that the drawing will not keep. A second finger whose stroke was
begun while the first was still drawing, and finds at its lift that the pad cannot hold both halves,
has both taken back from the pad and is told why aloud: the same sentence if one place is left, or
the pad's own "Shape C is full — 128 strokes is as many as a morph can follow" if the first finger
took the last two. Never half of it: a stroke kept without its reflection would look exactly like
Mirror failing. Every refusal is said aloud, the full pad's included, and said again when it happens
again: a live region speaks only when its text changes, so a second identical refusal was silent
until a repeat started carrying a zero-width space (found by a review on 22 Dec 2026, a
MutationObserver counting no change). Switching Mirror takes the note down, on screen and in the
live region, since it answered a press made the other way. The sentence says "a mirrored stroke is
two" to a press on the centre line as well, which would have been kept once (80b) and would have
fitted: `onAxis` cannot be known at the press, and the press is refused all the same, so the
sentence is left to describe the rule. **Alternatives:** draw the stroke unmirrored with a note
saying so (the brief allowed it; it keeps the press, and makes a drawing that is not symmetric while
the switch says Mirror); or refuse every mirrored stroke from 127 on with no exception for a stroke
on the line, which `onAxis` cannot know until the lift.

**80d.** The pad's label counts both halves ("Shape A, 2 strokes" after one press), because both
are strokes the morph follows, both count toward the 128, and Undo takes back both. Nothing else is
said at the lift, since the live line already says what a stroke did. **Alternatives:** "Shape A,
1 stroke, mirrored"; or count presses rather than strokes, which would make 64 presses read as a
full pad of 64.

**80e.** The drawing before is drawn as it was, at 40 percent; the drawing after is dashed, at 50
percent (a dash is less ink than a line, so it is given more to read as equal), each in its own
keyframe's tint. They were 30 and 42 until a review on 22 Dec 2026 measured the drawing before under
2:1 against the pad for Coral (1.65), Rose and Lilac, too faint to line a shape up with on a phone
in daylight; now every tint's ghost is 2.1:1 to 4.7:1 against the pad's dark, and under half its own
ink's 8.3:1 to 17.3:1, which `morphOnion.test.ts` asks of each tint. A tap after is a dashed ring
where a tap before is a disc. The difference is a shape so it survives two neighbours in the same
tint and a reader who cannot tell the tints apart. Ghosts sit UNDER the pad's own ink, which covers
them; the mirror's line sits under it too. Both are canvases or spans of their own, aria-hidden and
untouchable, and the pad canvas paints on a clear background now, with the dark on the sheet behind.
**Alternatives:** the after ghost in a lighter alpha only (colour alone, which is what the brief
ruled out); ghosts over the ink, which read better on a busy pad and hide the stroke being drawn;
the line over the ink; the first 30 and 42 percent, further from the ink and lost in daylight for
the warm tints.

**80f.** While either switch is on, a line of words under them says what each does: "Ghosts under
each pad: [a line] solid is the drawing before it, [a dashed line] dashed the drawing after." and
"Mirror draws every stroke again, reflected across the line down the middle of the pad, and one Undo
takes back both (a stroke on the line itself is kept once)." The bracket is there because the
sentence was untrue without it for a stroke on the line (80b). The hint is unchanged, because it
already runs long at 320 px and is about what a pad does, which neither switch changes. The two
samples are drawn in CSS and hidden from a screen reader, which reads "solid" and "dashed".
**Alternatives:** the hint carries it; a title on the switch, which does not exist on a phone;
nothing, since each switch's name says what it does.

**80g.** Whether a stroke is mirrored is decided at the press and kept to the lift. Turning Mirror
off while a finger is down leaves that stroke mirrored and the next one not; the reverse is the
same. Each finger decides for itself, so two fingers can draw one mirrored and one not if the
switch is pressed between them. **Alternative:** the switch acts at once, which reflects the rest
of a stroke and not its start, giving a drawing nobody drew.

**80h.** Four looks: **Soft**, **Clean**, **Neon** and **Liquid**. Soft is the stage as it was
before there was a choice, ink with a faint glow, and the room opens on it. Its branch in
`morph.wgsl` is the code the stage always ran, bracketed the same way, and the stage opens on the
same bytes: read back on 22 Dec 2026 at 1440 × 1000 and at 375 × 800 at 2×, thirty frames (the
opening, Glide and Melt at four places on the scrub, and three drawings in three tints at two
frames in each style), every one identical to the stage before the looks existed. The readback is
the proof, not the brackets: a review the same day re-bracketed Soft as (colour · shade) · ink and
66 frames at both sizes still read back identical on this machine's SwiftShader, because at the
opening the ink is exactly 1 and a last-bit difference mid-step is lost in the 8-bit canvas. The
brackets stay, as cheap insurance for a GPU that rounds differently.
`scripts/morph-looks-readback.mjs` prints Soft's opening md5s in Glide and Melt, and checks every
look against what this section says of it; run it before and after any change to the shader.
It is called Soft for what it looks like; "Default" or "Classic" says nothing to someone who has not
seen the others. Clean is the ink alone, anti-aliased, nothing past its edge, which is also how the
filmstrip and the files draw it. Neon is a core gone most of the way to white inside a halo in the
tint, twice as bright as Soft's glow at the ink's edge and reaching nearly three times as far.
Liquid adds every stroke's share into a texture and inks where the sum reaches 1, so strokes close
together run into one (80l), lit from the top left with one highlight. Four, not three, because
Clean is the one that shows the stage as the files will be. The choice is not kept: every visit
opens on Soft. **Alternatives:** three looks, Clean dropped; remember the choice in the browser;
call Soft "Glow".

**80i.** With no WebGPU, or a stage that failed or was lost, the four switches stay on screen, off,
and a sentence under the row of Easing and Filmstrip says why, worded by why there is no stage.
Where the browser has no WebGPU, no stage is coming: "The looks are for the stage, which this browser
cannot show; the filmstrip and the export draw plain ink." Where the stage failed or was lost, or the
browser handed over no GPU (since 81, whose notice for that has a Try again too), it can come back: "A
look is how the stage draws, so it waits for the stage; the filmstrip and the export draw plain ink."
Until a review
on 22 Dec 2026 the second was said in every case, so a browser without WebGPU was promised a stage
beside a notice telling it to open the page somewhere else, and "one look of their own" never said
which. Each sentence starts by naming the looks, because at 375 px the row wraps and it lands under
Filmstrip, where it read as being about the filmstrip; it stays at the row's end rather than moving,
so on a wide screen the row's controls stay together. Each switch points at that sentence
(`aria-describedby`), and none has a tooltip, which a phone never shows. Shown rather than hidden,
so someone who has read about the looks finds them and is told why they are off; the pads, onion
skin, Mirror, the filmstrip and both exports go on working, and a test and a browser run with WebGPU
removed both hold that. The Export fold's note now says the files are "plain ink, whichever look the
stage is in", since "without the stage's glow" stopped being the whole truth. **Alternatives:** hide
the row; leave the switches on, choosing a look for a stage that may come back after Try again; move
the sentence to just after the Look group on a narrow screen.

**80j.** Melt in Liquid is Melt's own shape, lit as a liquid: the light's slope is the melt field's,
read three field texels either side. One texel drew every crease of the mixed field, where its
nearest stroke changes, as a hard fold in the light; three soften the folds but do not remove them,
and in the middle of Square → Star they show as faint ridges running from each notch of the star
towards the hole. It does not merge. A field is a distance to the nearest stroke, and the nearest is
all a distance knows, so two strokes side by side stay two. **Alternative:** a pool for Melt as
well, splatting the melt's points as Glide does, which would make Melt in Liquid no longer Melt's
shape.

**80k.** A drawing fading to or from an empty pad dims, as it does in every other look; only a
stroke whose pen lifts in the other drawing fades by sharing less, so a bridge between two strokes
thins and parts as a liquid does. Measured before the change, with Shape B cleared: at the middle of
the step Soft, Clean, Neon and Melt in Liquid all showed the drawing at about half its brightness,
and Glide in Liquid showed nothing. A pool scaled by the fade sinks below 1 everywhere once the fade
is under about 0.75 (a lone line's peaks at 1.34), so it was gone from a quarter of the way. After
it, Glide in Liquid's brightest pixel at the middle is 182 against Melt in Liquid's 184.
**Alternative:** let the whole drawing dry up, which is liquid-like and leaves the stage blank for
most of a step to an empty pad.

**80l.** A stroke's share reaches three pens from its line (`LIQUID_SPREAD`), so two parallel
strokes run together when the gap between their ink is under about 1.43 pens, and stay apart at 2;
the same holds at every brush. Away from other strokes a Liquid stroke is exactly as wide as its
ink, ends a pen past its last point and a tap is a round dot of the pen's own size, all held by
`morphLook.test.ts` against a CPU copy of the pool. Nothing in vitest runs the shader itself, so
`morph.test.ts` pins its lines as text and `scripts/morph-looks-readback.mjs` reads the stage back
to ask the same of the GPU: a lone Liquid stroke as wide as Clean's and starting where it does, a
merge at a pen apart and none at two, and no lump at a loop's join. It is the check to run before
touching any of it. The pool is one 512² `r16float` texture over
±1.5 drawing units (a Bold stroke at a pad's edge carried past it by Overshoot fits), made the first
time a Glide frame is drawn in Liquid, kept for the engine's life and freed with it; a resize makes
nothing. `r16float` is renderable and blendable in core WebGPU, so no optional feature is needed and
there is no fallback for its absence: an adapter that refused it would fail the stage's setup like
any other pipeline, behind the stage's "Something went wrong". **Alternatives:** a wider reach,
which merges from further apart and rounds every corner more; a pool the stage's size, sharper on a
big screen and remade on every resize.

**80m.** Liquid is not kept within twice Clean's frame on a wide stage, and the reason is Clean
rather than Liquid. Measured on 22 Dec 2026 in this machine's SwiftShader, with eight drawings,
paused, one frame at a time with the queue drained before each (median of nine; a software GPU on a
shared machine at a load average near 30, so only the ratios mean anything): at 1440 Glide in Clean
took 37 ms, Soft 102, Liquid 111 and Neon 213; at 375, Clean 31, Soft 44, Liquid 52 and Neon 84.
Melt in Liquid took 123 ms against Melt in Clean's 116 at 1440, and 35 against 29 at 375, though
Melt's figures swing by more than the gaps between its looks (Melt in Neon read faster than Melt in
Clean). Playing, Glide in Liquid finished 11.2 frames a second at 1440 and 10.7 at 375, against the
12 a second the playback asks for. So Liquid costs about what Soft, the look the room opens on,
already costs; it is three times Clean at 1440 because Clean is the cheapest pass the stage has,
lighting only the ink's own pixels and one more, a few percent of a wide stage. Liquid has to fill
its pool with every stroke's three-pen reach and then read the pool over the pool's square, work
that follows the stage's size rather than the ink's. Two changes made it so, both read back as the
same bytes over thirty Liquid frames at two sizes: the pass over the screen is cut to the pool's
square (outside it nothing can be ink), and a pixel where the pool is 0, or a melt pixel past the
anti-aliased edge, stops after one read instead of five. In an earlier run of the same measure,
before them, Glide in Liquid was 5.8 times Clean at 1440 and Melt in Liquid 2.5 times. Neon, which
the brief did not bound, is the dearest look: its halo reaches out from every segment nearly three
times as far as Soft's, and every pixel of that is asked. **Alternatives:** cut the pass further, to
each step's own bounds worked out on the CPU per edit; a 256² pool, a quarter of the splatting and
visibly softer edges on a Fine pen.

---

## 81. The Lab's WebGPU audit (22 Dec 2026)

An audit of every toy in the Lab at `177d306c`: 133 toys, of which 68 draw on `LabStage`
(WebGPU), 26 on `CanvasStage` (2D) and 39 on neither, plus `GpuLab` that hosts them. It asked what
each toy does with a device it loses, a canvas that changes size or density, a room that is still,
a tab that is hidden, a throw, a 320 px screen, and anything it starts and does not stop. The fixes
were built on `claude/lab-gpu-audit` (PR 591). The **product calls at the end (81a–81y) each took the
conservative default** and wait for Evan.

### How it was audited

1. **A map first.** A static pass with the TypeScript compiler API (symbols resolved by the
   checker, not by name) listed every GPU object, loop, timer, listener, observer and sound in
   `src/gpu/` and `GpuLab.tsx`: 208 entries. Beside it, a written contract of `LabStage` with line
   numbers, ending in nine leads it does not handle. Both were reasoned, and treated as leads.
2. **Seven static batches**, each one auditor over 1,300–13,500 lines: the stages and host, three
   WebGPU batches of 22–23 toys and three games batches of 21–22. Every finding carried
   `file:line` evidence and a proposed fix.
3. **An adversarial verifier for every finding**, told to prove it wrong: happy-dom with the real
   components and doubles at the edges, or headless Chromium with WebGPU on SwiftShader. **50
   findings were verified: 49 confirmed, 1 refuted**, and several confirmed only in a narrower form
   than the auditor wrote (below).
4. **Three browser sweeps**, each cut off before the end: a lifecycle sweep (open, resize churn,
   every button) that reached 34 of the 68 WebGPU toys; a device-loss sweep that reached the same
   34; and a 320 px sweep that loaded all 68 WebGPU toys, drove one action in 23 of them and
   measured every score line it could reach. The 320 px sweep found **two more**, measured in the
   browser, so **51 in all**.
5. **Eight fix groups**, each in its own worktree: stage, canvas, sound, resize, motion, two games
   groups and the 320 px sweep. Each fix: the verifier's reproduction written as a test and seen
   red, the smallest change that removes the cause, green, the bug put back to watch the test go
   red again, and the file restored by md5. **47 of the 51 are fixed** (some only in the part that
   was confirmed); 4 are product calls with no code change (81a, 81s, 81u, 81v).
6. **Integration** merged the eight branches with no textual conflict and then asked what each
   branch could not: what the fixes do together (the next part).

### What the integration measured

On `957efd95`, before the recheck; what was measured after its fixes is under After the recheck.

- `npm run typecheck` (`tsc -b`) clean; `eslint --max-warnings 0` on the 82 TypeScript files the
  audit touched, clean; `prettier --check` on all 84 touched files, this one included, clean.
- Vitest on 83 files: every test the branches added or changed, every test that mounts a toy on
  either stage, `fit320`, `catalog`, `names`, and the module tests of every toy touched. **1,057
  passed, 1 skipped.** The full suite and `npm run build` were not run here.
- **Headless Chromium on the merged tree, all 68 WebGPU toys under emulated reduced motion:** each
  came up live, drew **0 frames in 2 idle seconds**, showed no fps badge and raised no page error.
  On the stage branch alone six still started moving (Fluid, Kaleido, Marble, Pond, Bubbles,
  Harmonograph); the motion and resize groups' fixes are what stopped them.
- **All 26 canvas toys** opened with a painted board (every pixel opaque on 24; Pool 95.7%, Putt
  99.8%), no page error and the page boundary never shown. 23 paint nothing at rest; Fireworks,
  Keepy and Stackfall paint every frame, about 60 a second, which no finding covered.
- **320 px, the nine toys whose score line turns into a sentence:** every longest line inside the
  room, canvas 270 px, nothing sideways. Only Strut's sequencer reaches past, and it scrolls inside
  its own box by design.

Three things only the merge could show (two more were missed here, and are under After the
recheck):

- **Level maker, Peg drop, Lander and Time trial now depend on the canvas group's rebuild.** The
  second games group taught them to skip a frame that has not changed; before that they painted
  every frame, so a lost 2D context could not leave them blank. They come back only because the
  stage builds a game again on `contextrestored`. A test of the pair was added to
  `CanvasStage.test.tsx` (`ded6f0ee`): red for all four with the listener removed, green with it.
- **A paused edit in Slime, Clay, Mirror, Loom, Black hole, Pond and Snowflake is drawn twice**,
  once by the toy itself and once on the stage's next frame. Measured on Pond with the real
  `LabStage`: 0 frames idle, then two after a floor press, both of the new floor. Both are kept:
  each draws the state on screen, the toy's effect is the house pattern, and the stage's covers
  every toy without one.
- **Topple, reasoned and not run:** a paint or erase while paused, with a finished run still on the
  table, now replays that run's bells once, because the stage's still frame reaches Topple's
  `dirty` path, which resets `rangSeen` (`ToppleDemo.tsx`, the `frame` in `make`). In a running
  room the same replay already happened at base, on the next frame.

### The fixes, one line each

| Finding                                            | What changed                                                                                                            | Commit                             |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `stage-make-overwrites-veil`                       | A fault reported while a toy is being built keeps its veil                                                              | `375983a0`                         |
| `stage-throw-from-frame-no-veil`                   | A throw from a frame, a still frame or a resize raises the failed veil; on a 2D stage it is logged and the loop goes on | `375983a0`, `8721b533`             |
| `stage-drives-demo-behind-veil`                    | Nothing more is asked of a toy behind a veil                                                                            | `375983a0`                         |
| `B2`, `webgpu-c-1`, `paused-controls-draw-nothing` | Every render of a paused toy marks it unseen and the next frame draws it once, inside `flushSync`                       | `375983a0`                         |
| `stage-resize-while-running-not-redrawn`           | A resize is drawn before the paint, running or not                                                                      | `375983a0`                         |
| `stage-dpr-only-change-ignored`                    | Both stages watch `(resolution: Ndppx)` and refit on a change                                                           | `375983a0`, `585810db`             |
| `B6`                                               | A changed `maxDpr` re-fits the canvas instead of building a second device                                               | `375983a0`                         |
| `stage-fps-badge-zero-after-hidden`                | The fps count starts again after a gap of more than a second                                                            | `375983a0`                         |
| `stage-no-adapter-dead-end-after-retry`            | The no-adapter veil has Try again                                                                                       | `375983a0`                         |
| `gpulab-adapter-info-fails-every-toy`              | An adapter with no `info` is reported as saying nothing, and the report can no longer fail a toy                        | `756b2a19`, `375983a0`             |
| `focusrescue-checkvisibility-unguarded`            | Focus rescue falls back to `getClientRects()` without `checkVisibility`                                                 | `70756a0d`                         |
| `swarm-galaxy-dot-size-uses-window-dpr`            | Swarm's and Galaxy's dots are sized by the canvas's own ratio                                                           | `50ab09be`                         |
| `veil-long-error-clipped-small-stage`              | A long error wraps and scrolls on a small stage; the ghost Try again is legible on the veil                             | `7dd0bd5e`                         |
| `games-a-1`, `canvasstage-ignores-2d-context-loss` | A 2D game is built again when its context comes back (Putt needs one more line, deferred)                               | `f62cd1c6`                         |
| `games-a-2`                                        | A 2D stage refits on a density change                                                                                   | `585810db`                         |
| `music-mic-outlives-toy`                           | A microphone yes that arrives after Music has gone is let go                                                            | `60de2785`                         |
| `webgpu-c-4`                                       | Voiceprint plays one sound per press and destroys its readback buffer on every path                                     | `5c92b4d2`                         |
| `B1`                                               | Colour sight shows the chosen picture again after Try again                                                             | `235158d0`                         |
| `orbit-key-burn-survives-blur`                     | A stage-key burn is let go when focus leaves the stage                                                                  | `87088c29`                         |
| `palette-paint-unhandled-rejection`                | A failed paint is caught and puts the menu and the stage back                                                           | `0c8eefb4`                         |
| `studio-shoot-size-after-await`                    | Save picture pins the size it copied at                                                                                 | `a29c4ee2`                         |
| `sand-resize-reloads-first-room`                   | Sand reloads the room chosen, and nothing when the grid is the same                                                     | `923b2395`                         |
| `marbles-resize-resets-game`                       | Marbles keeps its game through a resize that leaves the board as it was                                                 | `bfa42edd`                         |
| `webgpu-c-3`                                       | Glass, Slime and Mirror keep their work when the grid comes out the same; Marble carries a finished sheet               | `ea3a698c`, `45174241`             |
| `webgpu-c-2`                                       | Slime, Clay, Mirror, Loom and Black hole redraw from an effect on the state their picture reads                         | `d9526783`                         |
| `webgpu-c-5`                                       | Marble no longer starts a still room when it opens                                                                      | `9cd869ad`                         |
| `B5`                                               | Growth carries its dish to a new grid; Kaleido keeps its painting; Lightning keeps its rods                             | `60505f5f`, `8789a16b`, `b83274fc` |
| `B3`                                               | A paused Pond and Snowflake draw the setting just pressed                                                               | `19eff033`                         |
| `B4`, `make-starts-motion`                         | Pond, Kaleido, Fluid, Bubbles, Harmonograph and Lightning start nothing under reduced motion                            | `8c973731`, `b83274fc`, `847b5427` |
| `B7`                                               | Jigsaw's arming timer is kept and cleared; Skip prunes its note timers; Lightning's dead ref is gone                    | `662d8f11`                         |
| `games-c-1`                                        | A second press of Let it guess cannot start a second chain                                                              | `f5f4f4cf`                         |
| `games-c-3`                                        | A hint that fills Sudoku's last cell finishes the puzzle                                                                | `4993f6d6`                         |
| `games-c-2`                                        | Towers measures against the record kept now, under its field's day                                                      | `c5f1b06f`                         |
| `games-b-3`                                        | Curling draws the aim for whoever is to throw                                                                           | `1989ba4b`                         |
| `games-b-4`                                        | Your own curling stone slides in the same seconds at any refresh rate                                                   | `61ab96a5`                         |
| `games-b-9`                                        | Rocks keeps outlines only for the rocks on the field                                                                    | `bcc9d439`                         |
| `games-b-1`                                        | Four in a row, Dots and Light trails repaint a board that has been replaced                                             | `c7ef8721`                         |
| `games-b-2`                                        | In two players, player two sees their column                                                                            | `879c568b`                         |
| `games-b-5`                                        | Level maker, Peg drop, Lander and Time trial stop repainting a picture that has not changed                             | `a7cc98d4`                         |
| `games-a-4`                                        | A swaying bonsai builds no redraw key                                                                                   | `c0bcd60e`                         |
| `games-b-10`                                       | Light trails loses a timer it never set                                                                                 | `956f59dd`                         |
| `lab-score-sentence-widens-toy-on-phones`          | `.lab-score.lab-sentence` wraps, on the nine toys measured past the room at 320 px                                      | `0017348a`                         |
| `crossing-helm-wider-than-room-at-320`             | Crossing's helm goes two pads a row below 375 px                                                                        | `19968f11`                         |

### Found and not confirmed, or confirmed only in part

- **`games-b-8`, refuted.** The claim was that a Peg drop ball's 160 ms `noteOff` could silence a
  later ball's note on the same id. Peg drop only ever plays `bell`, a one-shot shape (`s: 0` in
  `SHAPES.bell`), and a `noteOff` without `force` returns before it touches a one-shot voice.
  Nothing to fix.
- **Narrower than written:** `focusrescue-checkvisibility-unguarded` throws only once focus has
  moved inside the toy region, not on almost every focus change. `marbles-resize-resets-game`'s
  scrollbar example usually does change the board, so a same-board guard cannot stop that reset
  (81l), and its URL-bar example is unverified. `palette-paint-unhandled-rejection` is a nit: with
  the toy still open, a lost device already raises the stage's own veil, so the cost is the
  unhandled rejection and no word for a readback that fails while the device survives.
- **Confirmed by code, consequence reasoned:** the blank frame `stage-resize-while-running` would
  paint; that a real Chrome hands back no adapter just after a GPU crash
  (`stage-no-adapter-dead-end-after-retry`); a really hidden tab for the fps badge (a main-thread
  stall stood in).
- **A tool finding worth keeping.** In this headless Chromium a DevTools device-metrics override
  that changes only the density moves `devicePixelRatio` and fires **neither** a resolution
  media-query change nor a resize. So a density-only move cannot be shown here at all: the
  verifiers' 1× to 2× reproductions tested only the observer's half, and a fixed stage reads the
  same under them. The canvas group measured its fix through zoom emulation (width and density
  together); `LabStage`'s is covered by a unit test with a stubbed `matchMedia`.

### Deferred: small, known, and not done here

- **Putt after a lost context** keeps its tiles on a detached canvas in a component ref, which also
  comes back blank: one line, `tileCache.current = null` at the top of Putt's `make`. Measured by
  serving that line through request interception: 218,886 of 218,886 pixels came back.
- **Paused edits that never render**, which the stage's fix cannot see because nothing re-renders:
  Growth's Reseed (button and R), measured stale while paused, and Ferro's C key, by reading. Each
  is one line: call the toy's redraw, or bump a state. Kaleido's and Fluid's Clear and C key were on
  this list, and are done in 84.
- **Light gathers 24 more path-trace passes on every still frame** (`room.draw(STILL_PASSES)` in
  `LightDemo`'s frame), so each render of a paused Light, a filter click in the room included, is
  24 passes of work. It is a running average, so the picture only converges: read back on this
  branch over eight filter clicks, the mean change per channel was 0.574 on the first, falling to
  0.229 by the eighth. Harmless; it costs work. The alternative is a still frame that gathers
  nothing once the room has settled.
- **`here` refs never reset under StrictMode** in Ferro, Rain and Snowflake, as Music's and
  Voiceprint's were: dev only, reasoned.
- **A `make` that resolves after Try again** is destroyed late, and in toys whose `destroy` sets
  `engine.current = null` that can clear the new build's engine. Reasoned, many toys.
- **A throwing `demo.destroy()`** skips `context.unconfigure()` and `device.destroy()`
  (pre-existing).
- **Light trails' pillars** inherit the alpha of the rider trail drawn before them: 0.85 measured,
  0.35 after that rider crashes reasoned. `globalAlpha = 1` would make them look more solid than
  anybody has seen them, so it is a design call.
- **Lightning's Clear rods** leaves the drawn rods until the next sky reset (pre-existing).
- **Lander's ghost flame** now holds still with the rest of a finished picture, a side effect of
  `games-b-5`.
- **Topple's bell on a paused edit**, above.
- **The cut-off sweeps** did not reach 34 of the 68 WebGPU toys, for the lifecycle and the
  device-loss questions both. The recheck loaded all 68 at two sizes and took the device from 10,
  which is not the same churn.

### Not verified

- **Firefox and Safari: none of it was run there; all of it needs a look.** In particular the
  `(resolution: Ndppx)` watches, `place-content: safe center` (older Safari falls back to plain
  `center`), focus rescue's fallback in Safari 17.0–17.3, Web Audio timing in Voiceprint,
  Harmonograph and Skip, WebGPU copies and readbacks on a real driver, and 2D context loss and
  restore.
- A real move between screens of different density; a real GPU, where the blank-frame flash on a
  running resize and a real `chrome://gpucrash` would show; a really hidden tab; a real phone's
  fonts at 360 and 375 for Crossing's helm; two real tabs for Curling's seats.
- Studio's resize during Save (a fake device only: SwiftShader's `mapAsync` never resolves on its
  print), Sand's and Marbles' same-grid keep, Mirror's same-shape keep, and Towers: unit tests only.
- Only the dev server was used, never the production build (`yaya-prod`), and `npm run build` and
  the full suite were not run in the integration.

### Corrections to the record

The fix branches' commits cannot be amended, so four of their messages are corrected here:

- `bfa42edd` says "the score went from 118 marbles to 49"; it is the marble count (0 of 118
  became 0 of 49).
- `879c568b` quotes "219 canvas calls", the verifier's figure; the fixer's own red run read 0
  waiting discs and 0 frames.
- `235158d0` is the sound group's `e3093020` with two colours no longer written as a hash and hex
  digits, which the commit rules forbid. It and the three commits after it were picked again onto
  `5c92b4d2`; the tree is the original branch's own (`eb0427b5`).
- `8c973731` says Fluid's opening bursts "land on Run". On its own branch they did; on the merged
  stage, which draws a still frame after every render of a paused toy, they landed one a render
  until `847b5427`.

### After the recheck

An independent agent rechecked the merged branch at `957efd95` by rerunning its claims rather than
reading them. By its own count: 36 perturbations (a fix put back and its test watched go red), all
68 WebGPU toys loaded at 1440 px and at 320 px with touch, a lost device and Try again on 10 of
them, 18 of the canvas toys, every commit message against the commit rules, and every file
against the audit's scope. It found two regressions that only the merge could make (each fix was
right for the stage it was written against; the stage group's paused redraw asked them something
they had never been asked), one wrong hash and one stale comment.

- **Fluid's opening bursts landed without Run.** The motion group (`8c973731`) queued five bursts
  without waking the room, relying on the old stage drawing one still frame at the opening; the
  stage group (`375983a0`) draws one after every render of a paused toy, and Fluid's frame took a
  queued burst on every call. Under reduced motion the pool opened with three dots, and each filter
  click or Swirl nudge added one until all five were down with the button still on Run. Fixed in
  `847b5427`: a still frame takes no queued burst but the very first; a finger's stroke still
  lands at once.
- **Strut's camera panned on unrelated renders.** Its follow camera eased about 6% on every
  frame, `dt = 0` included, so every render of a paused Strut panned it: ten presses of its own
  Sound moved the creature about 40 px left (39.7 by the recheck, 42.1 measured here). Fixed in
  `3b7caf0b`: the camera eases only as time passes, and ✏️ Body still snaps it. The paused
  opening is 5.9 px right of the base's (`177d306c`, stage and toy: joint mean x 535.1 against
  541.0), because base's one opening still frame eased the camera 6% of its lead and a still frame
  no longer does.
- **A guard for the contract**, `c00bb2cb`: `stillFrame.test.tsx` builds all 68 toys on LabStage
  with their real engines on a recording device and asks each for two still frames in a row; what
  the toy asks of its engine must be the same both times. Red with either fix taken out, green
  with both. It compares at the engine's door, not the device's, and its header says why.
- **`webgpu-c-5`** was credited to `9cb8c929`, an unrelated older merge; it is `9cd869ad`,
  corrected in the table. **LabStage's header** still called a lost device "the one case worth a
  Try again button"; no adapter, lost and failed all offer one, and only no WebGPU does not
  (`6d3e4846`).
- **Pond's own redraw** (`19eff033`'s effect on its floor and depth) no longer has a test that goes
  red alone: with it removed, `stageToys.test.tsx` stays green, 18 of 18, because LabStage's paused
  redraw draws the same press a frame later. Both are kept on purpose, as for the seven toys drawn
  twice above.
- **Measured after the fixes**, headless Chromium on the dev server, canvas read back: under
  reduced motion Fluid opens with one burst; six filter clicks and six Swirl nudges each drew a
  still frame and changed 0 pixels; Run brought the other four down and the room moving. With
  motion allowed it opens running with all five, as on `957efd95`. A paused Strut: 10 Sound presses
  and 8 filter clicks moved nothing; with motion allowed it walks 3.6 m in 3 s with the camera on
  it, and a pause holds. All 68 WebGPU toys under reduced motion, two filter clicks each: 65 drew a
  still frame per click and Fold, Printshop and Palette drew none (they draw only on a change, as
  on `957efd95`); only Light's picture changed (deferred, above), as on `957efd95`, where Fluid's
  and Strut's did too. No page errors.
- **The fixes were verified in turn**, by another agent putting each back and measuring again, and
  it found one more thing the camera fix left behind. A Strut paused after a walk, with ✏️ Body
  opened and closed and nothing changed, was drawn with the camera still on the start, where the
  editor had put it: 0 of the creature's pixels on the stage until Play (on `957efd95` the same,
  until each unrelated render panned it back 6%). From the start while paused, which this section
  had first deferred as a design call, was the same shape. Fixed together in `e456ee79`: a still
  frame whose target has moved since the frame before goes straight to it; asked again, the target
  has not moved, so the picture is the same; a running frame still eases, so a running From the
  start still pans back (a test holds that too). Measured: editor closed after a 6 s walk, 2,863
  joint pixels at mean x 446.1, unchanged after four Sound presses; From the start after a 3 s walk,
  2,894 at 446.0. It also corrected two figures here: five TypeScript files were touched, not four,
  and how far out of view From the start left the creature depended on how far it had walked.
- **Gates on this head**: `npm run typecheck` clean; `eslint --max-warnings 0` on the five
  TypeScript files touched and `prettier --check` on those and this file, clean; Vitest on the
  eight files that mount Fluid, Strut or the stage or test their modules, 97 passed. The full
  suite and `npm run build` run in the pre-push hook.

### The product calls

Each one took the default in the third column. None is urgent: every default is today's
behaviour, or a rule the code already states.

| #   | What                                                                                                         | Default taken                                                                                                                                                                                                                                             | Alternatives                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 81a | A running toy scrolled out of view                                                                           | Keeps running, as today                                                                                                                                                                                                                                   | (a) `LabStage` skips frames while offscreen and resumes with `dt = 0`, which silences frame-driven sound in Harp and Loom, so it needs an opt-out; (b) the same only for toys that declare themselves silent; (c) pause the room, which changes the Run/Pause people see |
| 81b | The no-adapter veil reached by Try again after a lost GPU                                                    | Try again added, copy unchanged                                                                                                                                                                                                                           | Its own wording there, such as "The GPU has not come back yet"                                                                                                                                                                                                           |
| 81c | A throw while running uses the failed veil, "Something went wrong setting it up"                             | Kept                                                                                                                                                                                                                                                      | A separate phase or wording for a fault mid-run, such as "Something went wrong while it ran"                                                                                                                                                                             |
| 81d | Tunnel's `maxDpr` follows the live pointer-kind query                                                        | Still follows it, by re-fitting the canvas rather than rebuilding the device                                                                                                                                                                              | Pin the cap at its first value for the life of the stage                                                                                                                                                                                                                 |
| 81e | What a 2D stage shows when a game throws                                                                     | Nothing visible: the loop goes on, one console line; a `make` that throws leaves an empty stage and the page                                                                                                                                              | (a) a veil with Try again as `LabStage` has, which would likely throw again since the state lives in the toy's refs; (b) keep the loop and add a small notice; (c) for a throwing `make`, a sentence on the empty stage                                                  |
| 81f | Voiceprint's render fails (device lost, toy left)                                                            | Quiet: nothing plays, Play stays usable                                                                                                                                                                                                                   | A note like Colour sight's "could not be played just now — try it again"                                                                                                                                                                                                 |
| 81g | Palette's and Colour sight's "try it again" note after Try again                                             | Stays until the next action, in both                                                                                                                                                                                                                      | Clear the note in `make`, or reword it                                                                                                                                                                                                                                   |
| 81h | Palette's failure sentence                                                                                   | Colour sight's: "That picture could not be painted just now — try it again."                                                                                                                                                                              | A GPU-specific sentence like Studio's "could not be read back from the GPU"                                                                                                                                                                                              |
| 81i | Orbit: a burn held with the pointer when the window loses focus                                              | Not let go: each source stops only its own                                                                                                                                                                                                                | Let every burn go on window blur, or on `pointercancel`/`lostpointercapture`                                                                                                                                                                                             |
| 81j | Marble in a still room                                                                                       | Shows the finished sheet at once (also when somebody paused rather than chose reduced motion); no Run of its own; a held drop grows a frame at a time; the hint reworded                                                                                  | Play back on an internal clock without starting the room; give Marble its own Run/Pause; make a press count as asking, as Sand, Slime and Mirror do                                                                                                                      |
| 81k | Marble's sheet carried into a new size                                                                       | A uv resample: it stretches to the new aspect, and repeated resizes soften it (contrast 4.57 → 3.75)                                                                                                                                                      | Crop or pad keeping the aspect (a `marble.wgsl` change); keep a full-resolution master and carry from that                                                                                                                                                               |
| 81l | Marbles when the board really changes (a scrollbar, 240×134 to 240×136)                                      | Resets the game, as today                                                                                                                                                                                                                                 | Tolerate a small aspect drift and keep the board; resample the kind grid on the GPU                                                                                                                                                                                      |
| 81m | Stained glass, Slime, Mirror and Sand at a really new size                                                   | Start again, as today (for Mirror and Slime that is most resizes)                                                                                                                                                                                         | Resample each: Glass's lead and colour plus a relabel; Slime's agents and grids in its WGSL; Mirror's delay map by readback or a WGSL pass. Sand cannot conserve grains under a resample                                                                                 |
| 81n | Growth's dish at a new grid                                                                                  | Carried centred and wrapped round the torus, a cell for a cell                                                                                                                                                                                            | Reseed as Life does; stretch it, which brings back the blur; pad with bare dish and crop                                                                                                                                                                                 |
| 81o | With motion allowed, opening Pond, Kaleido, Fluid, Bubbles or Harmonograph                                   | Starts the room, lifting a pause carried over from the toy before; Harmonograph plays its two notes on open                                                                                                                                               | (1) never wake the room from `make`, so a carried-over pause holds; (2) keep the wake, drop Harmonograph's notes                                                                                                                                                         |
| 81p | Under reduced motion, the opening drops, doodle, bursts and bubbles                                          | Wait, silently, for Run (Fluid's first burst shows, still, and the other four land on Run); Harmonograph's paper stays blank until the first flick, key or ratio. **Changed in 84:** Pond, Kaleidoscope and Harmonograph open on a finished still picture | Pre-step a still first frame; for Harmonograph, show the opening figure drawn out in full                                                                                                                                                                                |
| 81q | Kaleido's painting at a new size                                                                             | Carried centred at pixel scale: narrower crops the sides, wider gains a black border                                                                                                                                                                      | Rescale with a shader pass, keeping the whole picture but softening or stretching it                                                                                                                                                                                     |
| 81r | Lightning's bolt in flight on a resize                                                                       | Lost; a fresh one grows once the room moves                                                                                                                                                                                                               | Go idle after a resize until the next strike                                                                                                                                                                                                                             |
| 81s | Stackfall in a window that is visible but not focused                                                        | Keeps playing; held keys are let go on blur (measured: 0 shifts after against 13)                                                                                                                                                                         | (a) pause a live game on window blur, as Keepy does; (b) pause only on a hidden tab, which changes little since frames stop there anyway; (c) both                                                                                                                       |
| 81t | A Towers game on Today's field that runs past midnight                                                       | Kept under the field's day, as base did, while "Best here" reads the calendar day, so it can say "a new best here!" beside Best here 0                                                                                                                    | (a) leave it; (b) "Best here" reads the day of the field on screen; (c) keep it under the day it ended                                                                                                                                                                   |
| 81u | Lander has no pause                                                                                          | None: a hidden tab freezes the descent and it carries on when shown, with no jump                                                                                                                                                                         | (a) say so in the hint; (b) a paused phase on `visibilitychange`, as Time trial has; (c) also on Escape or when the landing area loses focus                                                                                                                             |
| 81v | Bridges, Cages and Pipes time a solve by the wall clock (Sudoku, Tents, Tiles and Mines are said to as well) | Kept: time on another tab counts, toward today's best and challenges too                                                                                                                                                                                  | (a) say so in each hint; (b) subtract hidden spans, which changes what a challenge time means between two people; (c) stop the clock and cover the board while hidden                                                                                                    |
| 81w | Crossing's helm breakpoint                                                                                   | Below 375 px, where four pads first hold "Starboard"; 360-wide Android phones now see two rows (+64 px)                                                                                                                                                   | (a) the usual 360, accepting about 4 px of overflow at 360–374; (b) less inline padding, so one row fits from about 340; (c) about 390, which changes 375-wide iPhones; or shorten the word, or show only the glyph                                                      |
| 81x | The helm's order below 375                                                                                   | DOM order: Port and Full ahead over Slow and Starboard, so focus order matches the screen                                                                                                                                                                 | Port and Starboard over Full ahead and Slow, which keeps each thumb on the same two pads but zigzags the tab order                                                                                                                                                       |
| 81y | Where `.lab-sentence` applies                                                                                | The nine toys measured past the room                                                                                                                                                                                                                      | Make `.lab-score` wrap everywhere, which also covers lines nobody measured but lets a figure and its unit part                                                                                                                                                           |

---

## 82. The Lenia toy (22 Dec 2026)

Evan asked for "one new interactive WebGPU creative toy for Lab (e.g. a real-time
Reaction-Diffusion / Gray-Scott coral & pattern painter with brush presets, color palettes,
pause/step/reset, and clean fallback notice) matching Lab's architecture and 320px layout", with
unit tests. The Lab already had a Gray-Scott painter, Growth, so this is Lenia: Bert Chan's
continuous Game of Life, where blobs hatch from painted noise and swim, pulse or spread. The code
is `src/gpu/lenia.ts` (the arithmetic and a CPU copy of one step), `lenia-*.wgsl`,
`leniaEngine.ts` and `LeniaDemo.tsx`. Every call below was taken by default so the work could
finish; each is Evan's to change.

| #   | What                                                          | State                                                                                                   |
| --- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 82a | Which toy: Lenia, a second Gray-Scott toy, or a better Growth | **Default kept: Lenia**, a new toy in the same spirit. Evan's call; see below.                          |
| 82b | Its name                                                      | **Default kept: "Lenia"**, the field's own word, and unique among the Lab's names.                      |
| 82c | Which four species, and no Orbium                             | **Default kept: Drifters, Cogs, Knots, Coral**, each measured. The famous single-ring rule is left out. |
| 82d | The field is fixed for the device's life                      | **Default kept: a resize stretches the cells**; leaving the toy and coming back makes a new field.      |
| 82e | Choosing a species scatters fresh seeds                       | **Default kept: yes**, and painting is lost; it says so. Pressing the one already chosen does nothing.  |
| 82f | Step only while paused                                        | **Default kept: yes**, as Life does.                                                                    |
| 82g | How hard it works a GPU                                       | **Default kept: 65,536 cells at most, 2 steps a frame**, up to 6; one frame on the GPU at a time.       |
| 82h | "133 toys" in three files outside this change                 | **Left alone here (out of scope)**; done in 84. See below.                                              |
| 82i | The fps badge, on a GPU that cannot keep up                   | **Fixed, additively**: a toy may say a frame was skipped; only Lenia does. See below.                   |

**82a.** The brief's example was a Gray-Scott coral painter, and Growth already is one: coral,
cells, worms and mazes, a feed/kill map, palettes, seed and erase dabs. A second would duplicate
it, and upgrading Growth would change a toy people already have. Lenia keeps what the brief asked
for (brushes, palettes, pause, step, reset, a clean notice with no WebGPU, 320 px) and adds
something the Lab did not have: creatures that move. The alternatives were (1) a second
Gray-Scott toy and (2) upgrading Growth with presets and Step.

**82b.** "Lenia" is what the thing is called, and searching for it finds Chan's work. A plainer
word ("Blobs", "Soft life") would explain itself better to somebody who has never heard of it. The
catalog line does the explaining: "paint noise onto a living field and watch soft creatures hatch
from it".

**82c. The species are measured, not remembered.** No published creature is copied. Every species
hatches from the Seed brush or from Scatter, and each was found by planting patches of seed noise
and counting what became of them (dead, burst into a lattice that fills the field, travelling, or
sitting). Each count is the real brush (`applyDabs`) on a 128 × 128 field over 300 steps.

The single-ring Orbium rule (R 13, T 10, mu 0.15, sigma 0.015) was tried first. From noise it is
knife-edge: of 40 patches of radius 29, 34 died, 2 burst and 4 became gliders. Smaller patches die
and larger ones burst. A visitor would mostly see nothing, or a field-filling lattice.
The four kept, all R 13, T 10:

| Species  | Rings (beta)  | mu   | sigma  | Seed radius | What a patch does (CPU, measured)                                               |
| -------- | ------------- | ---- | ------ | ----------- | ------------------------------------------------------------------------------- |
| Drifters | 0.5, 1, 0.667 | 0.13 | 0.0117 | 23          | of 80 patches: 35 travelled, 10 sat, 35 died, none burst                        |
| Cogs     | 0.5, 1, 0.667 | 0.16 | 0.018  | 24          | of 40: 20 sat and pulse, 9 rolled away, 10 died, 1 burst                        |
| Knots    | 1, 0.5        | 0.3  | 0.039  | 22          | of 60: 44 sat and slowly turned over (mass about 120), 16 died, none burst      |
| Coral    | 0.5, 1        | 0.25 | 0.046  | 28          | always spreads: 36% of an 80 × 64 field lit at 300 steps, mass steady within 2% |

`lenia.test.ts` holds each to its claim from one pinned seed over 300 steps on the CPU (mass
bounded, travelling or staying). About half of all patches die, so Scatter plants several. The
copy does not promise that every seed hatches.

**On a phone's field, three patches, not two.** Scatter plants one patch for every (4 × seed)²
cells, at least two, and keeps them far enough apart that no cell of one feels another. A 320 px
phone's 90 × 131 field holds only two Drifters patches that far apart, and a review saw one of six
Scatters there hatch nothing at all on the GPU, under a hint promising creatures. So a field that
takes fewer than three at arm's length now takes the rest closer, as near as rim to rim. Measured
on the CPU (`applyDabs` then `leniaStep`, 200 steps), the same seeded fields under each rule:

| Species  | Fields | Two at arm's length                  | Three, the third as near as rim to rim |
| -------- | ------ | ------------------------------------ | -------------------------------------- |
| Drifters | 16     | 1 empty; 11 with one creature, 4 two | none empty; 8 one, 6 two, 2 three      |
| Cogs     | 12     | 1 empty, none burst                  | none empty, 1 burst (13% of the field) |
| Knots    | 8      | not run                              | none empty, none burst                 |

The Cogs burst is the cost, and one in twelve is too few to say whether the nearer patch caused it
or it is the one patch in forty that bursts anyway. Clear or Scatter recovers it. A field of more
than about 2.5 × (4 × seed)² cells (21,000 for Drifters; a 1440 room has 65,000) already asks for
three or more at arm's length, and the nearer rule applies only if fewer than three fit.

That was before 83 shortened a phone's stage. A 320 × 640 phone's field is 90 × 108 cells now, where
the first two patches at arm's length mostly stand so that no third fits, though three rim to rim
would. So Drifters, when that happens, have all three placed again, rim to rim from the first.
Counted on the CPU over 200 steps, 400 seeded Drifters fields each way at that size (28 Dec 2026):
81 came out empty before and 41 after, against 48 of 400 on the old 90 × 131, and 1 burst before and
3 after. Not Cogs: three of theirs that close burst in 82 of 300 fields, against 8 with two, which is
worse than the few that come out empty (11 of 300). A 360 px phone still takes three as above.

On the GPU (headless Chromium, SwiftShader) the engine agreed with the CPU step to **4.8e-7 after
one step and 2.8e-6 after ten**. That was Cogs on a 183 × 156 field from a known state, with one
patch straddling the corner and a blob across the left edge. One press of Step made exactly one
grow dispatch, and nine presses of N made nine. Each species from Scatter, on the GPU, read back:

| Species  | Field     | Mass at the samples          | Lit (above 0.1) | Notes                                          |
| -------- | --------- | ---------------------------- | --------------- | ---------------------------------------------- |
| Drifters | 265 × 168 | 163, 169, 158 at 156/372/660 | 0.5–0.7%        | 2 of 5 patches hatched; both moved 17–23 cells |
| Cogs     | 90 × 131  | 98, 97 at 354/666            | 0.9–1.0%        | a 320 px phone                                 |
| Knots    | 90 × 131  | 240, 239 at 360/666          | 2.3%            | two knots, one sitting across an edge          |
| Coral    | 90 × 131  | 3923, 3916 at 348/654        | 36%             | worms and cells over the whole field           |

**Not measured:** what a Seed dab much bigger than a species' own seed radius does. The brush goes
to 36 cells and a big patch may burst into a lattice under Drifters or Cogs. Clear or Scatter
recovers it.

**82d.** The field's size comes from the canvas when the toy starts: a cell every 3 CSS px, at
most 65,536 cells. A resize (a phone turning) stretches the same cells over the new box instead
of making a new field, which would throw away every creature somebody grew. The cost is
oblong cells until the toy is reopened. Life makes a new board on resize. Growth carries its dish
across a cell for a cell (81n), which Lenia could do too: that is the alternative here.

**82e.** A field grown under one rule is only noise to another. It mostly dies within a second or
bursts, and either way it says nothing about the species just picked. So choosing a species clears
the field and plants fresh seeds sized for it. The cost is that painting is lost on a switch. The
alternative is to keep the field, which reads as "this species does nothing".

Two things a review found make the wipe less of a surprise. The live region used to announce only
the species' sentence, so somebody listening was not told their field had gone. It now says "the
field is wiped and fresh seeds scattered", and the hint says "Picking another species starts the
field afresh." And pressing the species already chosen, by its button or its number key, used to
wipe the field as well. That button looks like a toggle that is already on, so it now does
nothing. Scatter is the one way to re-seed on purpose.

**82f.** As Life: while running, Step is disabled and the hint says to pause first. The N key does
nothing while running.

**82g. How hard it works a GPU.** Every cell reads every tap (about 530 for these kernels) every step. At 65,536 cells
that is about 35 million reads a step, 70 million a frame at the default speed and 210 million at 6. The cell budget is what keeps a 1440-wide room at that size. Only SwiftShader was measured
here, so a weak integrated GPU may drop frames at full speed. The default is 2.

SwiftShader's figures are relative only: a CPU pretending to be a GPU, on a machine shared with two
other jobs. At 1440 (393 × 166 cells) it finished a frame of 2 steps in about 1.3 s. At 1000 wide
(297 × 185) a single step and its draw took 393 ms. What those numbers did show is a real hazard.
With nothing holding the loop back, two seconds of running queued more than six and a half minutes
of work. After leaving the toy, the next toy's `requestAdapter` waited behind all of it for longer
than 8 s. So the engine now keeps one frame in flight at most (`onSubmittedWorkDone`):
after two seconds the same queue drained in 1.6 s, and leaving and coming back gives a working
toy. A real browser presenting a canvas is expected to hold the loop back as well. That is
reasoned, not measured here.

That first gate held back only RUNNING frames, and a review found the paused half: every press
is a frame, and a held N repeats at about 30 a second. 90 presses in 10 s left 62 s of work queued
on SwiftShader. Paused frames now wait for the GPU too. A press while one is in flight is owed,
not dropped: when the GPU frees, one frame carries everything owed, so a held key costs one
frame per GPU frame however fast it repeats. That frame carries at most 6 steps (Speed's top),
so presses beyond that, while the GPU is behind, are not kept. Otherwise each catch-up frame
would grow with the backlog. On a GPU that keeps up, one press is still exactly one step. The
same landing also keeps a paused room drawing until its brush queue is empty. A frame takes 32
dabs, a fast swipe at a small brush can lay more, and the tail used to wait, undrawn, for some
unrelated press to draw it.

Measured after, in the same headless Chromium at 1440 (393 × 166 cells; load average near 5 rather
than the review's 18, so relative only): 90 presses of N in 9.8 s made 10 submits carrying 46
steps, and the GPU was idle 2.3 s after the last press. A 600 px swipe at brush 6, in two pointer
moves, drew to its end in 4 frames, with none of 101 samples along it left dark. The "nine presses
of N made nine" in 82c was with the GPU keeping up. Pressed faster than SwiftShader frees,
presses now share a frame, 6 at most.

**82h.** `src/lab/names.ts` said `labDemos.tsx` imports "all 133 toys". It now says "every toy",
so the next toy cannot make it wrong. Three more files called the Lab "a 133-button picker" or
"the 133-toy catalog": `src/lab/social/BusPanel.tsx`, `src/lab/social/TourStrip.tsx` and
`src/lab/social/gate.ts`. They were outside this change's scope, and 84 has taken the number out of
them. The Lab's own "All" button counts for itself and reads 135, with Morph (78) and Lenia.

**82i.** LabStage's fps badge counted how often its loop called the toy, and since 82g a running
frame is skipped while the last is still on the GPU. On a GPU that cannot keep up, the badge
therefore read high: on SwiftShader it said 28 fps while 4 frames reached the GPU in 5 s, and 19
fps at 1440 and 2x while 24 frames reached it in 30 s. That misleads anybody judging whether Speed
is set too high. A review pointed out the fix needs no other toy to change. A toy's `frame` may now
answer `false` for a frame it skipped, and the badge counts only the rest. Every other toy answers
nothing and is counted exactly as before. A temporary type that refused any answer but nothing or
`false` showed only Lenia's `frame` answering anything at all. Measured after, at 1440 on
SwiftShader: 16 frames reached the GPU in 10.4 s, 1.5 a second, and the badge read 0 to 2 fps.

---

## 83. The Lab on a phone: the filter hides, and the toy comes to you (24 Dec 2026, Part A)

From the Gemini playtest at 360×800, on `claude/lab-mobile-filter`. Its own number was 51 until it
was merged.

What was found on `main`, measured in headless Chromium:

- The filter faded the other kinds and left their buttons in place, so Sand's stage started
  2,349px down the page whichever kind was chosen. It hides them now: under Poke at nature Sand's
  stage starts at 685px.
- Sand's own controls do fit above the bottom nav (last one 730px, nav at 734px), but only with
  the toy's line exactly at the top of the screen, and nothing put it there. Scrolled by hand to
  the middle of the stage, Hourglass, Shelves and Empty box were under the nav.
- Every toy, line at the top, counting toys with all their controls clear of the nav:

  | screen  | `main`    | this branch | controls under the nav |
  | ------- | --------- | ----------- | ---------------------- |
  | 360×800 | 14 of 133 | 42 of 133   | 1,450 → 1,203          |
  | 320×640 | 3 of 133  | 6 of 133    | 2,791 → 2,596          |

  No toy got worse at either size. A 1440×900 desktop draws the same sizes as before.

A review of the first version found that it broke things `main` did not, all fixed on this branch:

- The stage's height followed the call dock, and about fifteen of the drawing and simulation toys
  start again when their stage changes size, so a friend pressing Share wiped your drawing. Now
  nothing that moves in a call resizes a stage. The window and the site's text size still do, as
  on `main`.
- Putt, the lander, darts, bowling and keepy-uppy had no smallest size, and on a phone held
  sideways Putt was 109px wide. All five have the 240px-tall floor the shared stage has.
- Reload and Back were thrown down to the toy. They leave the page where the browser puts it, as on
  `main`: only following a link moves it, so reloading one opens at the top.
- A toy chosen by keyboard left the focus on its button, off the top of the screen, and Tab threw
  the page back up. The focus goes to the row at the top of the screen now (the toy's line, or since
  85 one of its own rows), and Tab goes on into the toy. Back returns it to the link that was
  pressed.

Defaults taken, each easy to change:

- **83a. Two buttons stay under a filter that does not match them, faded.** The toy on screen,
  because its pressed button is what says which toy you are looking at; and any toy a friend in
  the call is on, because Go moves the keyboard focus to that button first. The other choice is to
  hide those too, and give Go somewhere else to put the focus.
- **83b. On a phone, choosing a toy scrolls to it, and so does opening a link that names one.** This
  was not asked for by name. It is what clears Sand's controls: hiding buttons does nothing for a
  link, or for a pick under All. It never happens when a follow or the bus moves you, nor on Back or
  a reload, and stops the moment you touch, scroll or type. A link goes to its toy on every screen
  since 85; a pick does only where the bottom nav is showing. To take the pick out, leave `pick` in
  GpuLab.tsx with its first two lines, `follows.set(null)` and `show(id)`, and delete `underTheBar`.
- **83c. All still puts every button above the toy**, 2,299px of them at 360×800. Seeing every toy
  at once was the point of All (9 Nov), so it is left. Opening the Lab on the last kind used
  already works, since the choice is remembered.
- **83d. 91 toys are still taller than a phone** (their controls, not their stage) and scroll as
  before. Fitting those means changing each toy's own controls. A cheaper general answer would be
  controls that stick above the nav, which is a design choice for all of them at once.
- **83e. A phone's stage is smaller: 496px to 425px at 360×800.** It is now 62% of the space
  between the two bars rather than of the whole window. Tablets below 820px wide change too,
  because they have the same nav.
- **83f. In a call on a phone, more of a toy's controls start under the dock**, as they do on `main`,
  and have to be scrolled to. Making the stage smaller while a call is on would clear some of
  them, but it would start about fifteen toys again each time the dock changed. The other way is
  to teach those fifteen to keep their picture through a resize, which 81 has since done for
  Marbling, Growth, Kaleidoscope and Lightning.

Needs a look on a real phone, and in Firefox and Safari: the stage is sized from `svh`, and the
scroll on arrival is corrected while the page is still loading. Only Chromium was measured. A
browser without `svh` keeps the old sizes.

---

## 84. The Lab's toy count, and quick wins from the audit (24 Dec 2026, Part B)

On `claude/lab-quick-wins`, cut from `main`. "The audit" is the Lab WebGPU audit (PR 591), whose
parked calls are the table in 81. This settles two of them. Its own number was 52 until it was
merged.

**The count.** No page said "133 toys": the only count on screen is the filter's "All" (133 then, 135
with Morph and Lenia), and it and the count beside each kind were already added up from the catalog. Five comments had the number
written in and now have none; dated measurements ("61 of 133, 13 Nov") are left as records. One
undated comment still says 133, in `src/party/whereEveryone.ts`, which is outside the Lab. A new
test adds a toy to the list and watches the number go up, and fails on a line of copy like "133
toys" or "130+ little experiments". Other wordings are not caught.

**From the audit, brought to `main`'s code:**

- Night crossing's helm goes two pads a row below 375px. On `main` "Starboard" runs 11px out of its
  pad at 320 and 4px at 360.
- Pond, Kaleidoscope, Fluid, Bubbles and Harmonograph no longer start themselves moving when
  reduced motion is on, and Harmonograph no longer plays two notes. Turning the phone no longer
  starts Lightning, or pulls up its rods, whatever the motion setting.
- New here, and further than the audit went (its 81p): three of those toys open on a finished
  still picture. Pond's rings have spread, Kaleidoscope shows a whole doodle, and Harmonograph
  shows its whole figure. Without that they would open on flat water, a black square and blank
  paper, and Harmonograph has no Run button to say there is more.
- A room that opens still has to answer when it is pressed, and a review found it did not. Clear
  shows at once in Kaleidoscope, Fluid and Harmonograph, and so do a new floor or depth in Pond,
  and Kaleidoscope's repeats and mirror. Popping a bubble, or switching Pond's rain on, starts the
  room. Turning the phone before anything is run leaves a picture in all five, and one that was
  cleared stays clear. After a run, a paused Fluid empties on a turn and Harmonograph draws its
  last figure again, cleaned or not, as on `main`.

Marbling also started itself under reduced motion, and was left to PR 591 (81j): it has no Run button
either, so it needed its finished sheet laid as well, which 591 does.

Defaults taken, each easy to change:

- **84a. The helm changes at 375px** (the audit's 81w), so a 360-wide phone gets two rows, 64px
  taller, with pads twice as wide. One row there would need smaller padding or a shorter word.
- **84b. The helm keeps its order** (81x): Port and Full ahead, then Slow and Starboard. The keyboard
  order matches the screen. Port and Starboard side by side would suit two thumbs better.
- **84c. Fluid opens on one still burst**, not all five. They land one a frame once it runs.
- **84d. With reduced motion on, Kaleidoscope's Run draws a second doodle** over the first, since a
  finished one has nothing left to move. Clear takes that away too, so it is not drawn over
  something you have drawn yourself.
- **84e. With motion allowed, these toys still lift a pause carried over from the toy before**, and
  Harmonograph still plays its two notes on opening (81o). Not changed here.

**How it was merged with PR 591.** Both changed the same toys. Pond, Kaleidoscope, Harmonograph,
Fluid and Bubbles are this branch's, which has 591's fix for each. Everything else in 591 is 591's.

Needs a look on a real phone with reduced motion on, and in Firefox and Safari.

---

## 85. The Lab's arrow keys, and links past the grid (25 Dec 2026)

Two things a Gemini playtest found, both confirmed on `main` in headless Chromium and fixed on
`claude/lab-keys-and-links`. Numbered 85: the Lab branches merged with it are 77 to 84.

**The arrows.** ← and → walk between the site's rooms unless something has answered them, and a toy
answered only while its own playing surface had the focus. On `main` an arrow pressed after opening
a toy's link left the page from all 133 toys, 80 of which play with the arrows, and from at least one
of the toy's own buttons in 128. In the lander, Launch goes away as it is pressed and the focus moved
on to "Copy a link", so the first → of the flight opened the account page. One rule for all of them
now (`src/lab/toyKeys.ts`): asked again of every toy, from nothing and from up to five of its buttons
each, no arrow left the page, and none was lost by a toy that could have used it.

**The links.** At 1280×800 the toy began 788 px down, under a button for every toy. A link to Chess,
or a challenge, opened with all 76 of the board's controls below the fold, and the lander with all
17 of its own. The page is now brought to the toy: all of the board, table or stage is on screen for
all 133 at 1280×800, 1366×768, 1920×1080, 820×1180 and 375×812. A phone held sideways is too short
for about a third of them (41 of 133 at 667×375), and those start at the board. With Morph and Lenia
merged in, all 135 at 1280×800, 1366×768 and 360×800, and 36 of them too tall at 667×375, since 83
made a phone's stage shorter (28 Dec 2026).

Defaults taken, each easy to change:

- **85a. Once a toy is yours, ← and → never leave the page**, whether or not that toy uses them.
  Somebody stirring Fluid, or waiting for a friend's move, is not asking for the next room. A toy is
  yours when you followed a link to it or pressed anything in the Lab, by hand or by key, and it still
  is after a reload or Back. You leave by the nav. It is two lines in `useToyKeys`. One exception, and
  not the Lab's: behind an open dialog the arrows walk the site, as they do in every other room. The
  place to change that is `App.tsx`. (Not behind Report a bug, since 30 Dec 2026: section 95.)
- **85b. Until then they still walk**, so going from room to room by arrow passes the Lab as before.
  If you have scrolled until the toy fills enough of the screen to play, it is offered the key first.
- **85c. ↑ and Space are taken early for the lander alone.** With nothing focused they scroll the page
  in the other action games (Rocks, Bricks, Hockey and the like) until the game has the focus, which
  one ← or → or a press on it gives it. The lander asks for them by name in `aria-keyshortcuts`, and
  another game can do the same with that one attribute.
- **85d. The page scrolls past the grid; the grid is not folded away.** Back and Forward between two
  toys put the page back by how far down it was, so a page of a different height would be put back
  somewhere else.
- **85e. On a short window a link can go past the toy's one-line description** to the row from which
  the whole board fits: 25 toys at 1280×800, the lander among them. It never passes the bar of a
  friend's challenge, with Accept and Decline in it, or the banner of a run to beat: there the bottom
  of the board is cut instead. The button that starts the toy stays too where the board still fits
  with it. Where it does not (Bricks on a laptop; Hockey and Sea battle on a phone, and Time trial on a small one) the
  board wins and the button is a flick above. The other choice is the button, and a cut board.
- **85f. A link brings the toy and starts nothing.** Opened as its own page, the focus is left alone,
  so nobody who has not touched a key gets a focus ring, and the first Tab still goes to "Skip to
  content" at the top of the site, taking the page up with it. Followed from inside the site, the
  focus goes to the row at the top of the screen, and Tab goes on into the toy.
- **85g. A toy picked from the grid leaves you at the grid, except on a phone.** The playtest was about
  links, and somebody trying toys one after another wants the buttons to stay put. On a phone the toy
  starts two screens below them, so there a picked one is brought too (83b), to the same row a link
  would go to.
- **85h. A reloaded link still opens on the grid**, because the site puts a room at its top as it
  opens. Back to one from another room is as on `main` too: where you were, on a desktop with motion
  on, and otherwise the grid. Should a reloaded challenge go to its board again? It could, but PR 605
  tried exactly that for phones and took it out: an address cannot say whether it was a link or a toy
  you picked, and Back to an older link was then taken for one. Pressing the challenge again, in "Your
  games" at the top of the Lab, does go to it.
- **85i. In canvas mode a link does not scroll, and only a key pressed with the focus somewhere in the
  Lab is the toy's.** Scrolling to a toy moved the canvas under its windows and hid their title bars, and a key pressed
  on nothing may belong to a game in another window. So there the arrows still walk with nothing
  focused, as on `main`. Doing better means asking `App.tsx` which window is in use.
- **85j. Five toys do not hear a shared link while they are already open**, as on `main`: a hole in
  Putt, a wall in Bricks, a room in Level maker, a font in Type foundry and a tree in Bonsai. The page goes to the toy, which
  still shows its own; opened from anywhere else, the same link is right. The lander had the same gap
  with its terrain and is fixed here. The others are one small listener each, not written yet.

**Not checked:** Firefox, Safari and a real phone. The same rules should hold there, but nothing here
can run them.

---

## 88. The starter doodles keep off an animation (30 Dec 2026)

On `fix/starters-empty-page-only`. The six doodles were offered whenever nothing was drawn, and a new
frame is a page with nothing drawn. Picking one there put you back on "1 / 1" with your frames, holds,
frame names and guide layers gone. They are offered now only on an empty page: no lines, one frame, no
paper colour and no guide layer. With Frames open, a first frame that is held or named as a pose hides
them too.

With Frames closed nothing on the screen shows a hold or a name, so the doodles are offered over both,
and a pick keeps both. The only holds and names a pick drops are on later frames that were blank and
have gone, and one Undo gives those back. So there is nothing of an animation for it to lose.

Picking a minion closes Frames, because its guide draws one picture. Frame 1's hold and name are still
there when Frames is opened again.

- **88a. A paper colour hides them** (asked for). Picking one never changed the paper, so this is about
  the offer: somebody who has chosen a colour has started a picture. None under Paper brings them back.
- **88b. Named layers do not hide them** — default taken. The minion guide names a layer as soon as you
  press Head or Arms, on a page that is still empty, and the doodles belong there. A pick replaces the
  names and one Undo gives them back, as before.
- **88c. After ✕ Clear with Frames open on a later frame, they wait** until you go back to frame 1 or
  close Frames. The bar still says "6 / 6" there. The other choice is for Clear to go to frame 1.
- **88d. ✕ Clear takes the names of the frames with it** — default taken. "Frame 1 is the down pose"
  used to stay behind when the minion guide was closed, and would have landed on the next doodle. A
  frame's hold already went. Undo brings both back. What a layer acts like and which cast a spell layer
  is for still stay when the guide is closed, as before.
- **88e. A friend's Clear takes your frame names too.** It is the same Clear. Frame names are not sent
  between people, so the friend's Undo does not bring yours back; your own Undo does.

---

## 89. An echo fades (30 Dec 2026)

On `fix/echo-trails-fade`. Echo was written to trail fading copies and every copy went down at full
strength, so five of them were one thick smear and echoed words could not be read. Each copy is now a
picture of the stroke laid down fainter: with three, a quarter, a half and three quarters as strong,
furthest faintest. Every tool with a trail does it, in a plain colour, Rainbow or Transparent, mirrored
or not. The bucket has no trail.

- **89a. Pictures already kept with an echo change with it** — default taken. A picture is kept as its
  strokes and drawn again each time, so a profile, a minion or a park stamp made with Echo gets the
  fade too. It is what the control says ("Fading copies trailing the way you drew"). The other choice
  is to mark new echoes and leave old ones solid for ever, which is a change to the saved format.
- **89b. An echoed eraser takes less away the further back it is.** It is the same rule. In a picture
  already kept, ink that only the eraser's trail had taken away partly shows again. What the eraser
  itself went over stays gone.
- **89c. A bucket poured on or beside a trail may land a little differently** in a picture already
  kept. A fill is poured again each time the picture is drawn and stops where the colour changes, and
  the trail beside it is fainter now. Nothing was changed in the bucket.
- **89d. Some echoed marks are slower to paint than before** — default taken. A tool that lays its marks
  over each other, and a mandala whose petals do, has its trail laid on a canvas of its own first, and
  that canvas costs the same however little is on it. It is only felt with no graphics card, where these
  were measured on 30 Dec 2026, eighty marks to a page:
  - most tools at ordinary sizes, and words, take about what they did, and long Rainbow and Comet lines
    take less than half the time;
  - fat Drip and Fur marks take up to about twice as long;
  - a sharp Marker scribble in a mandala takes two to five times as long, about seven thousandths of a
    second each at the most, and a fat Pencil line six times, about two thousandths each;
  - fat Marker taps in a mandala have the biggest change, because they cost next to nothing before: 445
    ms for eighty against 25.

  A drawing pays this when it is opened or repainted, and the mark being drawn pays its own share each
  frame. With a graphics card, short mirrored marks take up to about three times what they did, which is
  about a thousandth of a second each. The other choice is to draw every copy again. That is right for
  one plain line, which is drawn that way, and it cannot fade marks that lie over each other.

- **89e. A shot file of very many echoed marks may be refused now** (see 60p). Four thousand Crayon
  lines from corner to corner with five echoes used to open, and about a thousand is the most now. So
  did four thousand fat dabs mirrored twelve times with five echoes, and about nine hundred is the most
  now. Long mirrored lines with five echoes are the other way about: more than twice as many are let
  through.

**Not checked:** Safari itself and a real phone. The strengths were read back from Chrome, Firefox and
a WebKit build.

---

## 90. One Ctrl+Z, one window: Paint, the Circuit and the profile editor (30 Dec 2026)

Built on `fix/undo-one-owner`. This is the other half of §74 and finishes 42e.

On the canvas each room decided for itself whether a Ctrl+Z was meant for it. The Instrument went by
the window last pressed in. The other three went by where the key came from, and a press does not
always take the focus with it. So one key could be answered twice, or by nobody:

| on the canvas                                                   | before                             | now             |
| --------------------------------------------------------------- | ---------------------------------- | --------------- |
| a note drawn while a Paint button has the focus, then Ctrl+Z    | the note and a stroke go           | the note goes   |
| a piano key, then Paint's title bar, then Ctrl+Z                | nothing                            | the stroke goes |
| a song change, then Tile, then Ctrl+Z, on the Circuit's canvas  | the last thing logged goes         | nothing         |
| a note drawn while a profile editor button has the focus        | the note, and maybe a profile step | the note goes   |
| a Paint stroke, then dragging the bare canvas, on the Circuit's | the stroke or the last log entry   | the stroke goes |
| a Log button, then the Instrument's title bar, then bare canvas | the last thing logged goes         | nothing         |
| a Log button, then Paint's title bar, then bare canvas          | the last thing logged goes         | the stroke goes |

Driven in Chrome with real presses, on `main` and on this branch, with a part's notes, a stroke and
a Circuit entry all there to be taken. Every row but the profile's was seen both ways.

**How it decides now:** all three ask the Instrument's own rule (`ownsKey` in
`src/instrument/keyOwner.ts`, imported and not changed). After a press in no window, such as the
bare canvas or Tile, they also ask which window was used last. The Instrument does not do that part,
which is its own choice in §74a. The last window used comes before a focus left behind in another
one, except a focus left in the Instrument: there its own rule already answers, and two rooms would
act on one key. No Instrument file is edited. As a page of its own each room answers as it always
has.

**Defaults to overturn if you disagree:**

- **a. After a song change and then Tile, Ctrl+Z does nothing.** It does not undo the song change.
  That would mean changing the Instrument, and a press back in its window makes the key work.
- **b. The Circuit does nothing until one of its own windows is pressed, once any other window has
  been used.** Before, coming back to the Circuit's page and pressing Ctrl+Z took back the last thing
  logged straight away. That is a write to the database, so doing nothing is the safer mistake. If no
  window has been used at all, it answers as before.
- **c. A minimised Paint, profile or Circuit window answers no keys.** Before, Paint did until
  another window was pressed. The one exception is a profile whose block settings are still open
  beside it, as with the Instrument (§74c).
- **d. In a canvas window the whole profile window counts as the editor's**, title bar included, not
  only the editor's box. As a page it is still only the box.
- **e. The settings panel of a profile block counts as part of the profile's window.** Dragging a
  blank part of it should no longer slide the canvas behind it either. That part was read from the
  code and not driven.
- **f. All of Paint's keys follow the same rule**, not only Ctrl+Z: Escape, Delete, Backspace, copy,
  cut, paste, + and -, the Try field's letters and the morph studio's Escape.
- **g. The Chat window on the Circuit's canvas does not count as one of the Circuit's.** Ctrl+Z there
  no longer takes back a workout or a rating. Press the Log or another tracker first.
- **h. Paint's Ctrl+Z does nothing while the map maker is open.** It used to undo the drawing hidden
  behind the map. The map's own ↶ Undo is a button and has no key yet.
- **i. While a dialog is open, Ctrl+Z does nothing in the room behind it.** A press on a dialog's words
  left the focus on nothing, and the key took back a stroke or a logged entry that could not be seen.

**"Nothing" means the browser's own undo as well.** A key no room takes is still Chrome's, and Chrome
gives it to the last field typed in, anywhere on the page. So 55 typed in the Log, a stroke drawn, Paint
minimised and Ctrl+Z made it 5. On the map maker it took away the map's name. While the canvas is open, a
field in another window than the one the key is for now keeps what was typed in it. A field in the same
window, or one with the focus, still gets the browser's undo.

**Left as they were:** Ctrl+Z with a slider or a text box focused still belongs to that box. The
Instrument's other keys still answer from any window (§74f). The Circuit's Ctrl+Z still works only
while the Circuit is the page.

One more, by the Instrument's own choice: press a piano key, then a title bar, then drag the bare
canvas, and Ctrl+Z still takes back the note (§74a).

**Not checked:** Firefox and Safari, a touch screen, and the profile editor in a real canvas window,
which needs an account. The comment at the top of `keyOwner.ts` still says the other rooms ask the
focus first. That file is the Instrument's, so it is left for them.

---

## 91. "Make a minion first" in the park, a scrap and the playground (30 Dec 2026)

You asked for this on `fix/park-without-a-minion`. Numbered 91: 86 to 90 are other branches of the
same night.

**What was wrong.** A link to the park, a friend's park or a friend's scrap showed one button,
"← Minions", and nothing else to anybody with no minion. The playground showed an empty stage and a
list of keys with nobody to walk. The Minions page hides its game buttons until you have a minion,
so only a link reached this, and these are the links members send their friends.

**What it does now.** All of them say "Make a minion first" and what a minion is, with a "🐾 Make a
minion" button. If you are signed out there is a "Sign in" button too, and a line saying whether that
game needs an account. The button opens the minion maker in Paint, and saving brings you back to the
link you came by, with the friend's scrap code or park still in it. As soon as you have a minion the
real room opens in the same place.

On the canvas the Games window stays open beside Paint, so the minion can also be made there by hand,
or through a Paint window that was already open. The friend's scrap or park still opens, whichever
way it was made.

A member on a new device has no minions for a moment, because they come down with the account. They
see "Looking for your minions…" and then the game. If the account cannot be read it says "Couldn't
load your minions" and to reload the page. A second member signing in on the same tab is told the
same, because only the first account of a page load is read, and a reload reads theirs.

**Found on the way.** On a screen 760px tall or less, which is most phones with the browser's bars
showing, the site hides the heading of every card, because it normally only repeats the tab's name.
Here the heading is the message, so this one is kept (`.is-message` in `src/index.css`).

Defaults taken, each easy to change:

- **91a. The playground gets the message too.** You named the park and a fight link. It was the same
  dead end. The other choice is to leave its empty stage.
- **91b. "The park needs an account too" is said before anybody draws.** Accounts are by invitation,
  so the other choice is somebody making a creature for the park and only then reading "Members
  only". A scrap on your own and the playground need no account, and say nothing about one.
- **91c. The button goes straight to the minion maker**, not to the Minions page. A member with a
  drawing already kept could adopt it faster, and "← Minions" above the message leads there.
- **91d. Saving the minion goes back to the link.** The other choice is Minions, as for every other
  errand, and opening the link again by hand. It goes back only when everything was kept. If the
  picture was refused, Paint stays open with the reason, as before.
- **91e. "Make a minion" stays on the page while it says "Looking for your minions…".** With an
  expired sign-in and no network the account is never asked, and a page that only waited would wait
  for good.
- **91f. "Couldn't load your minions" has no Retry button.** The account is read once per page load,
  so a retry has to reload the page, and on the canvas that would end a call or a game in another
  window. It says to reload and leaves it to you.
- **91g. After signing in you still land on Feed** (30a), so somebody who followed a friend's link is
  told to sign in and then open it again. Should signing in go back to the link instead?
  (✅ Answered 30 Dec 2026: yes. See §98.)
- **91h. "Couldn't load your minions" has no "Make a minion" button either.** The account keeps one
  minion of each name and the newest one wins, so somebody who made a new Rex there would replace the
  Rex the page could not see. "← Minions" above it still leads to making one. Fixed 30 Dec 2026: the
  new one becomes "Rex 2" (section 97), so the button would be safe now.

**Not checked:** two real accounts meeting in a scrap or a park by this road, a real phone, and
Firefox or Safari. The signed-in half was driven with a pretend account in the browser, not a real
one.

**Left as they are:**

- **A minion made while the account could not be read replaces the account's own of the same name.**
  The message no longer asks for one, but the Minions page and Paint still let you, and nothing says
  the name is taken. The same goes for songs, pictures and looks. The site sends whatever is kept
  after sign-in by its name, including over things it never read (`watchLibrary` in
  `src/library/cloud.ts`). It is older than this work, and it is the one here that can lose
  something, so it is worth its own piece of work. **Fixed 30 Dec 2026 (section 97).**
- **The second account to sign in on one page load gets nothing from its library until a reload**
  (`startedSync` in `src/App.tsx`, which says why it is not a one-line change). These three games
  now say so. The other rooms do not.
- **A scrap link pressed while a scrap is already open does nothing.** The ring reads the code only
  as it opens (`src/pets/PetFight.tsx`), so with Chat and Games side by side on the canvas the second
  link is ignored. A park invite pressed with the park open has the same gap. The scrap half is a few
  lines. The park half needs a thought about what happens to somebody who is walking.
- **On the canvas with Paint already open, "Make a minion" only brings Paint to the front.** Its
  guide does not open, and saving leaves you in Paint, with the friend's scrap or park open in the
  Games window. The Minions page's own link has always done the same. **Fixed 1 Jan 2027 (section
  103).**
- **Keep the map, with no minion**, still offers "🐾 Make a minion to explore it" and goes to
  Minions. It could now go to the park, where the message would lead to a minion and then back to
  that map.

---

## 92. Park maps in the profile's Art block (30 Dec 2026)

You asked for park maps to be listed in the Art block's picker. On `feat/art-block-park-maps`, cut
from `main`.

**What was wrong.** The picker read one list, the Paint gallery. Maps from the map maker are kept in
another, so somebody with maps and no drawings was told "Nothing in your gallery yet". The page could
not draw a map either.

**What it does now.** The picker has a "Park maps" row under the drawings. Press a map and it goes on
the block; press it again and it comes off. Nothing in the row changes place while the panel is open,
so pressing the same spot twice always means the same map. A visitor sees it drawn as the map maker
shows it: the grass, the painted ground, and every stamp in its place and its own shape. It takes its
turn in the shuffle with drawings. Maps kept on your account but not in this browser are in the same
row, and one of those is fetched when you press it. If the account's list cannot be read, the picker
says so and offers Retry. A map with nothing on it to see is not offered from this browser, and one
from the account is turned down by name. No SQL: a block already stores the picture itself, and the
server does not look inside.

**Found on the way.** Every picture in an Art block was squeezed sideways, by about 8% on a phone and
up to a fifth in a narrow block on a desktop: the card's padding took width off it and not height. A
drawing twice as wide as it is tall showed at 1.84 to 1 on a phone and 1.55 to 1 in a third-width
block. Both are 2 to 1 now. So Art blocks already on people's pages change shape a little, to the
shape they were drawn in.

The settings panel used to keep one Art block's messages when you went to another Art block. It starts
fresh for each block now, and stays as it is when you move the block it belongs to: a map still being
fetched lands on the block you pressed it for, wherever that is by then.

A name of one long word ran over the tile beside it in the picker, and made the card wider than a
phone on the page itself. Both wrap now. The tiles share a style with the ones in Paint, the
visualiser, Appearance, the instrument and pets. The labels in the first three were measured on a phone
and a desktop, and the instrument's on a desktop, and none of them moved.

Defaults taken, each easy to change:

- **92a. A map on a page is a picture.** You cannot walk in it, and it does not link to your park,
  which needs an account and an open door. The other choice is a "Walk it" link when the park is open.
- **92b. Only what can be seen is sent.** A page can be shown to anyone, so the doors (which name your
  other maps), the places nobody can walk, the starting spot and the names of the drawings are left
  off. The map's own name is shown under it, as a drawing's is.
- **92c. Stamps stand still.** One with frames shows the first frame that has something on it. Playing
  them would cost most of a block's room and a clock on somebody else's page.
- **92d. Stamps keep their own shape**, as in the map maker, and as in the park since 1 Jan 2027 (§104).
  A stamped minion or boss shows where it was put.
- **92e. It is a copy, like a drawing.** Changing the map later does not change the page until you take
  it off and put it back.
- **92f. This browser's copy is used when the account has a map of the same name**, even if the
  account's is newer. The map maker marks that case ("also in this browser"); the picker does not.
- **92g. A map is thinned to fit the block**, like a drawing, starting a little finer. A plain map took
  4% of a block. One near the most a browser keeps (279 KB) took about 85%, and one with 2,000 stamps
  of six simple drawings about 90%. One that still will not fit is refused by name, and nothing on
  the block changes: a map of many hundreds of KB, which only the account can hold, or one with both
  2,000 stamps and a lot of painting.

**Left as they are.**

- Redo with a panel open leaves the panel on the same place in the page, which can then hold a different
  block. Undo shuts it. Redo has always done this; shutting it there too is one line.
- The home feed still says "Put a drawing on their page" for a block that holds only a map. Only the
  kind of block is recorded, so telling them apart needs SQL.
- The map maker and the picker each ask "who is signed in, then their list" in their own few lines.
  They should share one. The map maker's file was being changed elsewhere tonight.

**Not checked:** a real signed-in account, so the account half was only run against a stand-in for the
server. Firefox, Safari and a real phone. A visitor whose tab was opened before this went live sees the
block without the map until they reload; nothing is lost if they are the owner and save.

---

## 93. The map maker on a laptop: the wheel, the size of the map, and long drags (30 Dec 2026)

On `fix/map-maker-hands`. Three things were asked for: pressing a tool pushed the map below the fold,
the wheel over the map moved the Fat slider, and the Brush painted unevenly beside Line and Box. A
fourth was found while looking into them: two fingers in No-walk zones took every tree and rock off
the map.

What was wrong, and what it does now:

- **No press scrolled anything. The map itself changed size.** At 1440×900 it was 1150px wide in Stamp,
  1265 in Draw, 920 in No-walk zones and 784 in the other two, because the card was as wide as the
  longest sentence in that tab. It is 890px in all five now, with every tool, and the whole map and its
  tools fit the window at 1440×900, 1366×768 and 1280×800, at the site's ordinary text size.
- **The wheel over the map scrolls the page**, in all five tabs. Shift and the wheel changes the size.
  Ctrl or ⌘ and the wheel zooms the map.
- **Every drag after the first was being cut off by the browser.** The first one left the map selected,
  and the next was taken for picking that up. Of five brush lines drawn one after another, one reached
  its end. All five do now. It was the same for lines of stamps and for no-walk paint.
- **A long scribble stopped part way**, at 400 points. It goes on to where you let go.
- **A no-walk wall drawn quickly was a row of dots you could walk between.** It is painted the whole way.
- **A line of stamps is spaced the same down as across**, and the same drawn quickly as slowly.
- **Two fingers on the map leave the map as it was**, in every tab, and leave nothing in Undo. They also
  used to leave a door in Doors and move the start in Where you start, and there they made the whole page
  bigger and not the map.
- **One finger sliding past the map in Doors or Where you start leaves nothing behind.** It scrolled the
  page and left a door, or moved the start.
- **Fullscreen, then Make a map** put the maker in a 377px column with its end out of reach. It has the
  whole screen now, and scrolls.

Smaller things put right beside them:

- After an unkept map was offered back and answered, the wheel did nothing on the map, and after Start
  fresh the first line was blurred until you let go.
- The card lifted 2px as the mouse arrived, and the map with it.
- Zoomed in, a small circle had corners. A line takes a place more often the further in you are.
- In a window on the shared canvas, making the window wider stretched and blurred the map until the next
  edit.
- Opening another map with a finger still down on this one could put this one's things into it.

The defaults taken:

- **93a. The map is smaller on a laptop, so that it fits.** At 1440×900 it is 70% of the width it had in
  Draw. It fits once the top of the maker is at the top of the window. From the very top of the Paint
  page you still scroll a little first in Stamp and Draw, 40 to 88px at 1440×900. On a taller window the
  map is bigger: 1178px across at 1920×1080. With the text size at 130%, Stamp and Draw end 15 to 32px
  below the window at 1440×900 and 1280×800. The other choice is a wider map with its bottom under the
  fold, and that is one number, 344px, in `index.css`.
- **93b. The plain wheel belongs to the page.** This takes back the wheel changing the size, which was
  asked for on 24 Sept, for the reason Paint gave its own up. The line under the map says "Hold shift
  and scroll". One notch of zoom is Paint's 15% now, where it was 18%. With Shift, a slow
  click of a mouse always counts, however small a turn the browser says it was, and a push on a
  trackpad counts by how far it goes.
- **93c. The map can still move up or down when you change tab**, because the tabs have different
  numbers of tool rows above it: 123 to 275px of them at 1440×900. Its size and its sides stay put. The
  tools were not reordered. The other choice is to keep the tallest tab's room in every tab, which
  leaves a gap above the map in four of them.
- **93d. The pictures you can stamp show two rows and then scroll in their own box**, from 700px wide up.
  With forty pictures the other choice pushes the map off the bottom again. The picture you are holding
  may be further down that box than you can see.
- **93e. A column of stamps has fewer in it than before**, because it was the column that was too close
  together. A row is as it was.
- **93f. A very long drag is kept as several lines joined end to end**: a new one every 2000 points, or
  every 400 for Spray. One Undo takes back the whole drag. With Crayon, Marker or a see-through brush,
  a patch filled in for longer than that is a little darker from the second line on. More ink is also
  more to keep: a full line is about 16KB of the 320KB a map may be, and the maker says when a map is
  too big, as before.
- **93g. A second finger puts back what the first one did, unless the first had been at work**: down for
  more than 0.4 seconds and gone more than 24px. Then it is kept, as if you had let go, and one Undo
  takes it back, so a palm on the map does not lose a long wall. A tap still stamps the moment it lands.
  The other choice is to wait and see whether a second finger is coming, which makes every tap late.

Nothing about the layout changed below 700px wide: the map is the same size in the same place at 375.

**Left as they are:**

- A pen with the hand resting on the screen is taken for two fingers, so it draws nothing, or stops
  drawing when the hand lands. It was so before. Paint tells a pen from its hand (`penAndHand.ts`) and
  the map maker could ask the same. Tried with a made-up pen in Chrome.
- At 900×700 the map ends 21px below the window in Stamp, where the tools take more rows.
- Dragging with Take things off held still takes one thing for each move the browser reports, so a quick
  drag can miss some, and it measures up and down differently from across.
- Scatter still throws things about less downwards than sideways.
- Paint's own brush keeps the same step however far you are zoomed in, so a small circle there should
  have corners, as the map's did. Read in the code, not tried.

**Not checked:** Firefox, Safari, a real phone, a real pen, a real trackpad, a Mac and its mouse, and being
signed in. The zoom by two fingers and the scroll by one were tried with made-up touches in Chrome.

---

## 94. Ratings polish: the profile line, the pool's icon, and the pool sheet (30 Dec 2026)

Five things you noted about Ratings, on `fix/ratings-polish`.

**The profile.** The line under your own page said "no ratings yet" to everybody signed in, however
much they had rated. The number it read (`movies_rated`, from `get_member_profile`) is counted from
an old map of scores that was emptied on 3 Nov 2026, so it was 0 for every member. The page already
gets a right count from another read, for the Critic achievement, and the line goes by that now. On
the canvas your own profile, left open beside Ratings, also asks again when you save a rating. If that
does not get through, the page stays as it was.

**The pool.** The first thing typed into a new pool was kept as a movie, so a lunch pool's wheel said
🎬 Sushi, and what came after it followed. It is kept as Other now unless you press a category. A
pool that is already about something is followed, as before. Four options are written as one piece of
text rather than "4", "option" and "s", and so are the two counts on the Circuits tab.

**The pool sheet.** It belongs to the pool it was opened for. If that pool was deleted on another
device, or its owner took you out, the open sheet used to pass to the next pool in the list with the
first one's name and audience still in it, and Save wrote them there. It closes now. While a delete
is on its way it goes on naming the pool being deleted.

Save is the one filled button. Cancel is quiet, and Delete this pool is red. Once the delete is
asking, "Keep it" stands clear of it: on a phone the two used to touch. The people list says "Loading
who you can add…" and then draws everybody once, already ticked. With no connection it says only that
it couldn't load them.

Defaults taken, each easy to change:

- **94a. The neutral icon is ⭐**, the one the site already uses for Other and for a category somebody
  makes up. On the wheel it sits near "★ Rate it", so it can look like a rating. The other choice is
  a label, 🏷️: two emoji in `src/circuit/reviewKinds.ts`, and it changes on Reviews as well.
- **94b. Options already in a pool keep the icon they have.** One typed by mistake as a movie is
  stored exactly as a real film is, so nothing can tell them apart, and a pool has no button to
  change it. Take it out and type it again with another category pressed. That does not work while
  another pool or a review still has it as a movie: the box offers that one, 🎬 and all.
- **94c. A new film pool needs 🎬 pressed once**, on the first film. A pool that has been emptied
  starts at Other again, so 🎬 is pressed once more, unless you had pressed it since opening that
  pool. The RT% box comes with 🎬, and the RT% sort is there while the pool is all films. The other
  choice is to guess from the pool's name, which would guess wrong.
- **94d. The category, the filter and the wheel's answer are let go when another pool comes on
  screen**, whether you picked it or the one you were in was deleted or is no longer shared with you.
  A filter is also off while the pool has nothing of that kind, and on again if something of that kind
  is put back. RT% counts as Top in a pool that is not all films. A–Z, and words still in the box, do
  come with you. A score typed in the RT% box is only kept while that box is on the screen.
- **94e. Cancel is quiet on the rest of Ratings too**: Add a review, the rating sheet and "Put … on
  which board?". So is "Keep it" in the box that asks before a review is removed. Left loud
  elsewhere: Cancel in the bug report (`BugReport.tsx`), and Cancel and "Keep it" in the friend
  circles on Account (`CirclesCard.tsx`). In the Pool, "✕ Drop it" and the ✕ on each option are still
  the main button's colour, faded.
- **94f. The people list waits for both of its reads**, who you could add and who is in. Drawn when the
  first landed, everybody was unticked for a moment. The other choice is to fetch the list before the
  sheet is opened, which would ask the server on every visit to the Pool.
- **94g. On a friend's page the line goes by whether they have rated anything at all**, because that is
  what the page can know. So it no longer says "no ratings you can see" of somebody whose ratings are
  all on boards you are not on.
- **94h. Undoing a rating does not tell an open profile.** The line there is right the next time it is
  opened.
- **94i. A pool's settings close without a word when the pool goes.** The other choice is a line
  saying the pool was deleted, or is not shared with you now.

**Parked, because it needs SQL. ✅ Done in §101, 31 Dec 2026.** `get_member_profile` should count rows
in `circuit_ratings`. Until it does, the 🎬 Movies card ("12 movies rated in your shared circuits") is missing from every
member's page, their own included. One way, where the old count is now:

```sql
select case when v_can then count(*)::int else 0 end into v_movies
from public.circuit_ratings r
join public.circuit_movies mv on mv.id = r.movie_id
where r.user_id = v_target
  and mv.group_id in (/* the circuits you both share, as it is now */);
```

The card comes back with no change to the site. Read from the repository's own copy of the function
and its later migrations; the live one was not looked at. It should be, before this is written.

**Left as they are:**

- The same split "s" is in `src/game/manager.tsx` (two), `src/park/ParkRoom.tsx`,
  `src/profile/ProfileMusic.tsx`, `src/sections/AccountSettings.tsx`, `src/sections/AdminPanel.tsx`,
  the investments panels (`ReconcilePanel`, `TradeReview`, `ImportPanel`), and more in the Lab's toys,
  the instrument and the Piano Roll. Each is one line.
- "Leave this pool", on a pool somebody shared with you, is one press and looks like the main button.
  So does Close beside it.
- The red words on Delete are the site's own red for a delete. In the dark theme they measure 3.9 to 1
  against the button, a little under the 4.5 that small text is meant to have (5.5 in the light one).
  Making that red lighter would change every red on the site, so it was not done here.
- Who you are is read once, when the Pool opens. Sign in while it stays open, from another tab or
  beside a Ratings window on the canvas, and until it is opened again your own pools are shown as
  somebody else's with no settings, and a vote or a new pool is refused by the server and not kept.
  Going to Reviews and back is enough. It was so before. Tried from another tab, against a stand-in
  for the server; the canvas was read from the code.
- The people box still grows when the names arrive, from one line to a row each, and moves Delete down.

**Not checked:** a real account, a real phone, a screen reader, Firefox and Safari. The profile line,
the people list, a delete, and being taken out of a pool were tried in Chrome against a stand-in for
the server on this machine, and a pool deleted from a second tab was tried signed out.

---

## 95. Room changes, the Play menu, Report a bug, and two small ones (30 Dec 2026)

Five things from the site polish list, on `fix/site-polish`. Measured in Chrome at 1280×800 and
375×812 unless another size is given.

**The dark flash when you change room.** Every room arrived invisible and faded up over 0.4 seconds,
and the old room had already gone, so the page was bare first. Going back to a room, it was less than
solid for 46 to 52 frames (about 280 ms). Now a room on the screen when it arrives is simply there:
0 frames, in each of the 15 rooms tried, pressed from half way down the front page, at both sizes
and with less motion asked for. Something still below the fold keeps its fade. Nothing on the front
page uses this fade, so nothing there changed. A room whose class was written again after the page had
moved on could have been left invisible for good; no room does that today, and it is closed.

**Play opening off the screen.** Not seen as reported: at 96 sizes (820 to 1440 wide, 300 to 800
tall, text at 85, 100 and 130%, signed in and out) every room in the menu was on the screen but for
two faults. Its right edge was up to 2 px under the page's scroll bar at 72 of them. And in a
window 300 px tall with the text at 130%, the last room, Lab, was cut off with no way to scroll to
it. Now the menu is 8 px clear of the scroll bar and 11 px clear of the foot at all 96, and scrolls
inside itself when the window is short, by wheel and by keyboard.

**Report a bug.** It was at the top left of the page, it threw the page back to the top, and on the
canvas and the phone's chat page it was behind what was there. Now it is over the page, which stays
where it was, in all of those. The two buttons were stuck together on the left and are spaced on the
right. Letting go of the mouse outside the box while selecting your words does not close it.

Because it covers the page now, four older things about it were put right as well. A press beside it
while it says "Sending…" is ignored, and a report that did not go says "Not sent yet." with the
reason, the next time the box is opened if it had been closed. Closing it puts the keyboard's place
back on the ⚙, or on whatever opened What's here; it was lost, and the next Tab jumped to the top of
the page. The arrow keys and ? do nothing to the page behind it, and nor does any key pressed in the
box, or after a press on its words. And a room that changes behind it, as a phone's Back does, no longer takes the place out of it.

**"ResizeObserver loop completed with undelivered notifications".** A picture on a profile changed
its own height while its width was being reported. The error came when the column changed width and
the window did not: 29 times in 30 steps, and once when the block was opened in the editor. Now
0 for both. Dragging the window's edge gave none before either, so if that is where it was seen, this
is not that one.

**The number under the front page's bubbles** goes on counting on a page the browser has translated.
The other half of that note, how the bubbles settle when a button is pressed out of sight, was read
through and is right as it is; it has three more tests.

Defaults taken, each easy to change:

- **95a. A room has no entrance at all.** The other choice is a small rise with no fade, which would
  not flash either.
- **95b. The first visit to a room still says "Loading…"** on an almost empty card while its code
  arrives, and React keeps that up for about a third of a second even when the code is quick. It is
  the other thing that can look like a dark frame. The other choice is to fetch a room's code when
  its link is pointed at or focused. That touches how every room loads, so it is not in this.
- **95c. The box is at the top of the screen, in the middle from side to side**, like the site's own
  questions. A phone's keyboard takes the bottom half. The other choice is the centre.
- **95d. A press beside the box closes it, even with words typed.** They are still there when it is
  opened again, until the page is reloaded. The other choice is to ignore the press once there are
  words. (While it is sending the press is ignored already. Cancel and Escape still close it.)
- **95e. In a short window the Play menu scrolls.** The other choice is rows closer together, which
  are harder to press.
- **95f. A phone's Back, with the box open, changes the room behind it.** The box stays, with the
  words in it, and still names the page it was opened on. The other choice is for Back to close the
  box, as many phone apps do. Every other box on the site would want the same.

**Left as they are:**

- The sound pill is over the end of the box's heading for the six seconds after you play a key on a
  phone's front page, and touches its corner on a computer. The words and both buttons are clear. The
  pill is kept over things on purpose, so that the sound can always be stopped.
- Appearance, opened from the ⚙, still loses the keyboard's place when it is closed: the same fault,
  in a box this did not touch.
- A member on a phone has no ⚙ at the top to go back to, so there the place is still lost. Read, not
  tried.
- Other boxes still let the arrow keys change the room behind them (85a).

**Parked, in rooms this did not touch:**

- The Circuit's own tab area still fades in over 0.18 seconds as the room opens, under a heading and
  tabs that are there at once. It is the same fade as pressing one of its tabs.
- `src/instrument/LayerList.tsx` sets a width from inside its own observer (line 279). It may give
  the same console error. Suspected, not seen.
- The ⚙ menu can run a little off a very short window: at 300 px tall with text at 130%, 16 px of its
  last row at most.
- Two notes are out of date and were left: `src/lab/bring.ts` says a room slides up as it arrives, and
  `CLAUDE.md` says a room is at opacity 0 in the Browser pane. The Lab's code gives the right answer
  with no slide.

**Not checked:** Firefox, Safari, a real phone with its keyboard up, a real screen reader, Chrome's
own translator (an imitation was used), the box with a track on, and the live site.

---

## 96. A page that a deploy has left behind loads itself again, once (30 Dec 2026)

Every deploy replaces every file on the host, and a browser may keep its copy of a page for ten
minutes. Come back inside that time and the old page could ask for a file that was no longer there.

**What was wrong.** If it was the site's first script, the page stayed blank until you reloaded it. If
it was a room, a card said "The site updated while you were here" and waited for a press. On Safari's
engine that card said "That page had a problem" instead, and the room was never asked for a second
time, because Safari does not say which file failed. And popping the visualiser out of its page could
replace the whole site with an error card.

**What it does now.**

- The first script, or the styles, gone before anything has started: the page loads itself again,
  once. If that does not help it says "This page did not load." with a "Load it again" button. The
  lines are in `index.html`, because nothing else has loaded by then. It asks the host whether the
  file is really gone before it reloads (96i).
- A room gone, for somebody who has only just arrived: the same, once, with "Getting the latest
  version…" while it goes. If that does not help, a card says so. The rule is in `src/startOver.ts`.
- A room gone, for anybody who has done anything on the page: the card and its button, as before.
- Safari is asked properly now: twice more for the room, and then whether the site has a new build.
- The visualiser's window costs only itself, like every other piece of the shell (41c).

Measured on built copies, on a server with this host's ten minutes and its real 404. In Chrome with
its own cache: coming back after a deploy was a blank page before, and now comes up on the new build
in two page loads. The same with a stand-in for the cache in Chrome, Firefox 162 and Safari's engine.
A file that is gone for good stops at two loads in all three, a press on the button included, and so
does storage that forgets. An ad blocker's missing visitor counter reloads nothing. Leaving, or
pressing Stop, while the site is still on its way does not reload it either: Firefox did at first,
in place of the page that had been asked for, and that was found in review.

Defaults taken, each easy to change:

- **96a. Nobody is asked before the page loads itself again**, because nothing has started and nothing
  can be lost. The other choice is to show the words and the button straight away.
- **96b. "Once" is once for each build, once in ten minutes for any two, and never from a page that is
  itself a reload.** The first two are a mark kept in the tab. The third needs nothing kept. A browser
  that refuses storage never reloads by itself, and gets the words or the card at once.
- **96c. "Only just arrived" is strict.** It is the first room of the visit, or the first after the front
  page; opened within five seconds of the first thing pressed; nothing pressed since, with a hand or
  through a screen reader; nothing typed or pasted into any box; no call; and nothing unsaved on the
  page. It asks whether anybody has done anything, and not what a reload would cost, so something
  added to the site later is covered too. The wider choice is any time there is no call and nothing
  unsaved. That would stop the music and a jam without a word, and lose a drawing the device had
  refused to keep.
- **96d. Feed is a room, not a front page.** A member lands on Feed, so the first room they open from
  there still shows the card and its button. If that comes up a lot, let Feed count as the front page
  does: it is the line with `'home'` in it in `src/nav/useJustArrived.ts`.
- **96e. If only the styles are gone for good, the page is shown without them** after the one reload, as
  before, and nothing is said. It can still be read. The site can also come up without them while the
  host is being asked. If somebody has pressed something by then, it stays as it is.
- **96f. A reload that is stopped brings the card back after ten seconds**, so nobody is left looking at
  "Getting the latest version…" with nothing to press.
- **96g. Safari says "Couldn't reach the site" when the site has no new build.** It cannot tell a missing
  file from a dropped connection, and the second is far likelier. There is a "Try again" button.
- **96h. The card no longer says "A call or the music is still going."** It said so whether or not one
  was. It says "If a call or music is going, refreshing stops it."
- **96i. A first script that did not arrive but is still on the host is not reloaded for.** That is a
  dropped connection, or somebody who pressed Stop, and the browser reports both the same way. They
  get the words and the button. The other choice, reloading for it too, is what took people back in
  Firefox.

**Parked:**

- **The real cure is to stop deleting the last build's files.** The deploy could carry them over for a
  day, so an old page would find everything it asks for and nobody would see any of this. That is a
  change to the deploy itself (`.github/workflows/deploy.yml`; a build's files are about 6 MB), so it is
  Evan's to decide.
  ✅ **Built 30 Dec 2026, §99.** What is above still answers for a page more than a day old.
- `singer-vibe.html`, the unlisted page, can still come up blank in the same way.
- The Tree of Life (switched off in production) and the visualiser's window are fetched without a
  second try. Both are in folders this change was told to leave alone.

**Not checked:** a real iPhone, a real deploy, or anybody signed in or in a call. The call has a test
that reads the rule, and was not driven. It also helps only from the deploy after the one that brings
it, since the page somebody already has does not have these lines in it.

---

## 97. Saving never replaces something on your account that this browser has not read (30 Dec 2026)

On `fix/never-over-an-unread-copy`. This is the bug from §91: a member's saved things did not load, they
saved a minion called Rex, and the Rex on their account was gone. It was the same for songs, loops,
pictures and looks. The account keeps one thing for each name, writes over it when asked, and does not
say that it did.

Now the site reads what the account has under a name before it sends anything over it:

- Nothing there, or something that came from this browser: it is sent, as before.
- The same thing there already: nothing is sent, unless you changed the capitals in its name.
- Anything else: the account's is left alone, and the new one becomes "Rex 2", here and there. A note
  says so, over whatever room is open (or once full screen is closed), until "Got it" is pressed.
- No answer: nothing is sent. It is asked again, on the same schedule as any save that did not land.

A failed load is only the loudest way this happened. The same check covers one item that could not be
read, something still waiting from an earlier visit, a thing made or changed on another device, a
save made while the page is still loading, and members taking turns in one browser, even while the
first one's things are still being sent. It covers deletes too: deleting your Rex here does not delete a
different Rex there. Park records are one row for everything, so the two are merged and the better of
each is kept.

Four smaller losses went with it:

- A change made while the page was still loading your library was never sent: an edit stayed in this
  browser only, and a deleted thing came back. It is written down at once now.
- With two tabs open, one could wipe the list of what the other had not sent yet.
- Clearing the site's data with a tab open deleted your saved looks from your account.
- When somebody else signed in while the page was still loading, what they changed in that time was not
  sent to anybody's account.

Defaults taken, each easy to change:

- **97a. It takes a new name rather than asking.** You offered either. The answer can come a minute after
  the save, in another room, so there is often nobody in front of the question. Nothing is lost by
  keeping both.
- **97b. The account's own Rex arrives on the next load, not at once.** If it came in straight away, an
  open Visualiser with "Rex" still in its name box could be saved over it.
- **97c. An older copy no longer wins.** If a picture was changed on your phone and then changed here from
  an older copy, you get "Dawn" and "Dawn 2". Before, the last one saved replaced the other. A minion
  that becomes "Rex 2" starts with no park wins, so any extra parts it had earned are asleep. The other
  Rex keeps them. Deleting an older copy here does not delete the newer one either: it comes back here,
  and the note says it will.
- **97d. A drawing and the minion made from it are renamed together**, even if only one name was taken
  and the other was saved long before. The Minions page finds one from the other by name. They have to be
  the same picture, or to have been before one of them was changed: a drawing that only shares the name
  is left alone. The old name goes from the account only once the new one has been taken, so a full
  library never ends up with neither.
- **97e. A minion cannot be renamed to a name another one here has.** It becomes "Rex 2". Two of one name
  were one on the account, so only one of them was ever kept there.
- **97f. Every save and delete reads what has its name first.** That is one more request for each, so two
  more for Save minion. The most each thing can be is 128 kB, and a drawing is usually a few. Taking a
  new name asks two or three more, or seven when the other half of a drawing and its minion was on the
  account already. The first time you sign in on a browser full of things made signed out, that is two
  requests for each instead of one, in the background.
- **97g. The note is said once.** If the tab is closed before it is read, the new name stays and nothing
  says why.
- **97h. Something left waiting by the version before this one is treated as unknown.** Once, after this
  goes live, that can mean one extra copy, or one deleted thing coming back.

**Left as they are:**

- **There is a moment between the reading and the saving**, and another device could save in it. Only the
  account can close that, by comparing as it writes. Shared maps already do that. It needs a change to
  the database.
- **Something changed signed out, or in the first moments before the page knows who you are, stays only in
  this browser** until it is next changed. Then it goes over the account's if that is the one it was
  changed from. It goes up as "Rex 2" if not, or if this browser was full, or if somebody else has signed
  in here since. Nothing says so before that. If an earlier change to it was still waiting to be sent, it
  goes up as "Rex 2" on the next load. Something deleted then comes back.
- **Two tabs still share one list in this browser**, and the last one to save writes all of it, so a thing
  saved in the other can go from here. It is on the account by then and comes back on the next load,
  unless that tab was offline, was closed at that very moment, or was still asking for a new name. An
  older copy can come back here in the same way, and changing that one can replace the newer one, as it
  does today. Until it is loaded again, a tab gives a new name only to what it has changed itself since
  the other one saved.
- **Members who share a browser still share one list in it**, so what one of them keeps goes to the next
  one's account when they sign in. That is how it was. One picture can end up there twice, as "Rex" and
  "Rex 2".
- After the site's data is cleared in an open tab, a look saved under its old name replaces the account's.
- Two songs of one name are still one on the account. A look that is renamed is out of date in an open
  Visualiser until the page is opened again. A song that is renamed keeps its old name in the open
  Instrument, for exports and for your profile, until it is opened from the list again. All three are in
  Instrument's files.
- A scrap starts again if a minion is saved, renamed or arrives from your account while it is on. It did
  before this. A rename does not make the park start again, or end a wave on a map you drew.
- Two minions that already share a name both get new ones, and the note names only the first.
- Two older faults, found while checking this: the boss picked in the park changes if a minion is saved or
  arrives, or a drawing is renamed, while you walk, and a drawing or minion on a profile block cannot be taken off the block once
  it has been deleted or renamed here.
- "Couldn't load your minions" still has no "Make a minion" button (91h). It would be safe now.

**Not checked:** a real account whose library fails to load, and two real devices. It was driven in a
browser with a pretend account that answers the way the real one does.

---

## 98. Signing in from a park or scrap link goes back to it (30 Dec 2026)

You asked for this. It answers 91g, and it overrides 30a for those two kinds of link and no others.
Numbered 98: 97 is another branch of the same night.

**What it was.** A friend's park or scrap needs an account, and signing in always landed on Feed. So
the page told people to sign in and then open the link again, and they had to go and find it.

**What it is now.** Signing in goes back to the link, with the friend's park or the scrap's code still
in it. It does so from the top bar, the ⚙, the phone's bar, and the Sign in inside the park, a scrap
or "Make a minion first", which now says "Sign in and you'll come back here". A wrong password or a
reload of the sign-in page does not lose it. Go to another room first and it is Feed, as before.

The link rides in the sign-in page's own address, `#signin?then=…`, the way it already does on the
way to the minion maker (91d), so nothing is stored. An address can be written by anybody, so only one
that opens the park or a scrap on this site is followed. Any other is Feed.

Defaults taken, each easy to change:

- **98a. Only the park and a scrap.** Snake rooms, the playground, Lab matches and circuit invites
  still land on Feed. The other choice, for Snake and the playground, is a word each in `RETURNS` in
  `src/nav/places.ts`. The Lab and the Circuit would need more.
- **98b. A park or scrap link with nobody's name or code in it counts too**, such as the one Save
  minion gives you to the park. The other choice is a friend's link only.
- **98c. It goes by the address.** Open the park with its button in Minions and the address does not
  change, so signing in is still Feed. Leave a friend's park by "← Minions" and the address is still
  theirs, so signing in goes back to it. On the canvas the top bar's Sign in goes by the window you
  pressed last, and the one inside the Games window by the link it was opened with. The other choice
  is for those buttons to write the address, which changes what Back does in Games.
- **98d. The first Back afterwards seems to do nothing.** The link is in the history twice, once in
  place of the sign-in page. The other choice is to leave the sign-in page there, and it would send
  you forward again every time.
- **98e. Joining from an invitation and a password reset are as they were.** An invitation's last page
  offers Home and Chat. Neither page knows about the link, so the other choice means keeping it
  somewhere between them.

**Parked:**

- A bug report sent from the sign-in page names the address, so it can now hold a friend's username or
  a scrap's code. One sent from the link itself always has.
- With a park already open in the Games window on the canvas, a second friend's link is not taken up, and
  so signing in from it comes back to the park that was open (§91).
- ✅ **Fixed in §102.** A password-reset link ended on Feed, not on Account. Found while checking this,
  and older than it.
  You were signed in and nothing asked for a new password. `landReset` in `src/App.tsx` set the room,
  and a late change of the address then put Feed back. Seen here with a stand-in for the server, every
  time.

**Not checked:** a real account, a real phone, the live site, and a sign-in while a Snake room is
going in the same Games window. Signing in was tried on this machine with a made-up account and a
stand-in for the server, at 1280 and 390 wide, in Chrome, Firefox and Safari's engine. The canvas, the
⚙, the reload and the wrong password were tried in Chrome only.

---

## 99. A build's files stay up for a day after the next one replaces it (30 Dec 2026)

You asked for the last build's files to be kept for a day, so an old page finds what it asks for, and
for the size and the clearing up to be explained. It is the cure parked in §96.

**What was wrong.** A deploy replaced everything, and most files change name every time, because the
commit is written into the site's first script. Of 101 files named by one live build, the next had 42.
A page already open got a 404 for the rest.

**What it does now.** Each deploy publishes a list of its files, `build-files.json`. The next one reads
that list off the live site, copies over the files it does not have itself, and publishes both. Only
files with a hash in the name are kept, never a page or the service worker, and a file of the new build
is never written over. Each copy is checked against the list, so half a file is not published. The
step is `scripts/keep-old-files.mjs`, between the build and the upload in
`.github/workflows/deploy.yml`.

**It cannot stop a deploy.** If anything goes wrong it warns, and the site goes out without the old
files, as before. It stops asking after a minute, after ten files that do not come, or at once if
GitHub says it is being asked too much, and keeps what had arrived by then.

**How big it gets.** One build is about 6 MB. Each deploy in the last day adds about 5 MB: about 11 MB
after one, 105 MB after twenty. The old files are held to 200 MB, and past that the oldest go first.
That is about 40 deploys. The busiest 24 hours so far had 58 (22 Nov), and on a day like that the oldest
pages lose their files early and load themselves again (§96). GitHub allows a site 1 GB. Each run's own
page on GitHub says what it kept and how much it weighs.

**How it gets cleaned up.**

- The day starts when a file is replaced, not when it was built. A build that was up for a week is still
  kept for a day after the next one.
- Nothing runs on a timer. A file goes at the first deploy that comes a day or more after it was
  replaced. So after a quiet week the old ones are still there, and they all go at the next deploy.
- To clear them at once: on GitHub, Actions, "Deploy to GitHub Pages", Run workflow, and tick "Take the
  old files off the site now, not after a day". It is a whole deploy, so about eight minutes, and up to twelve.

**The first deploy with this keeps nothing**, because the live site has no list yet. It warns, and says
that is expected. The one after it is the first that helps anybody.

Defaults taken, each easy to change:

- **99a. An old page goes on running the old code for up to a day**, or longer if nothing is deployed
  after that. It used to be told "The site updated while you were here" when it opened a room that had
  gone. Now the room opens, as it was. So a fix reaches a tab that is already open later than it did,
  and a database function the old code calls has to go on answering it for that long. The other choice
  is a shorter time: `DAY` in the script.
- **99b. The live site is the only record of what to keep.** The other choices are GitHub's cache or a
  saved copy of the last run. Either can hold a build that was cancelled and never went out, or have
  expired by the time it is wanted.
- **99c. 200 MB.** 300 MB would cover a day of 58 deploys, and 100 MB would mean a quicker upload on any
  busy day. Nobody knows yet how long GitHub takes to publish a site that size, and it gives up after ten
  minutes, so this starts in the middle.
- **99d. A build that should not have gone out stays up for its day too**, for anybody who has a file's
  address. That is what the tick box is for. A key that went out with one should be changed anyway.

**Left as they are:**

- `CLAUDE.md` says the address of an old first script answers 404 after the next deploy. For a day now
  it answers with the old code. To check that a deploy landed, start from the live page, as it says.
- If the live site cannot be read on one deploy, everything kept until then goes, and those pages load
  themselves again (§96).
- Running only the deploy job of an older run again puts that older site back, and the newer build's
  files are gone with it. Run the whole workflow again instead.

**Not checked:** the workflow on GitHub itself. It was tried with four real builds against a pretend
site on this machine: inside the day every file of every older page came back the same, up to 213 in
about two seconds, and past it they were gone. GitHub keeps a copy of each file for ten minutes, but it
dropped the old ones the moment a deploy landed (watched on 30 Dec), so the list read is the last one
published. Not known: how many files GitHub hands out before it says to slow down, and how long it takes
to publish a site near 200 MB (6 MB takes 9 seconds, and the limit is ten minutes).

---

## 100. A saved file waits a minute for you (30 Dec 2026)

On `fix/download-link-stays`. A picture, GIF or shot file saved from Paint was let go of after one
second. An iPhone asks "Do you want to download…?" first and reads the file when you answer, so
anybody slower than that got nothing. It is held for a minute now, and the link is on the page while
it is pressed, which some browsers need.

- **100a. The account's backup file goes the same way** — default taken. It had the same second, and it
  is the one file nobody wants to find missing. Both use one helper now, `src/lib/saveFile.ts`.
- **100b. Up to a minute of files is kept in memory.** Pressing Save ten times on a big GIF holds ten
  of them until each one's minute is up. The other choice is a shorter hold, and a slower thumb gets
  nothing.

**The same second is in other rooms**, left for whoever owns them: Chronicle's copy
(`src/chronicle/YourCopy.tsx`), the Instrument's MIDI file (`src/instrument/ExportSong.tsx`) and the
Lab's toys (`src/gpu/*Demo.tsx`, `morphExport.ts`). Each can call `saveFile` instead.

**Not checked:** a real iPhone. What is tested is a browser that reads the file half a minute later.

---

## 101. The Movies card counts ratings again: applied (30 to 31 Dec 2026)

The 🎬 Movies card ("12 movies rated in your shared circuits") was missing from every member's page
from 3 Nov 2026, their own included. §94 parked it, because it needed SQL. **It was applied to
production on 31 Dec 2026 at 11:40 PM EST, with your yes that day,** as `movies_card_counts_ratings`
(version 20270101044038).

**What was wrong.** `get_member_profile` counted the old map of scores that each review used to carry.
The map was emptied on 3 Nov, so the answer was 0 for everybody, and the page draws no card for 0.

**What it does now.** It counts the rows in `circuit_ratings`, where ratings are kept. That is the
one statement that changes. Nobody is told of a rating they could not already open, except a suspended
member, who would see the number as they see the circuits' names today. A page whose Activity setting
keeps you out still says nothing. The card comes back with no change to the site.

The draft is `docs/applied/2026-12-30-movies-card-counts-ratings.DRAFT.sql`, and the way back is
`docs/2026-12-30-movies-card-counts-ratings.ROLLBACK.sql`. On every pull request CI asks the function
as it was, which must fail, then the migration, then nine wrong versions of it, then the way back.

**Read in production, before and after.** Before, the function was the text the draft was written from,
to the character. After, it is the text CI gets. Who may call it, its owner, the 103 row policies and
the 536 ratings are as they were. Nobody was simulated there. Counted with a SELECT just after, six
members have films to show on their own page.

Defaults taken, each easy to change:

- **101a. Movies only.** The card says movies, and the 🎬 Movies chip in Ratings counts only those, so a
  beer or a restaurant is not in the number. The query in §94 would have counted them. The other
  choice is every kind: take out the one line `and mv.kind = 'movie'`, and "movies rated" on the card
  would want another word.
- **101b. Circuits the two of you are in now.** On your own page that is every circuit you are in. A
  rating left behind in a circuit one of you has left is not counted, and nor is a pick you kept to
  yourself. The other choice is every rating the reader could open, which takes in films from
  circuits you do not share.
- **101c. The same film on two boards counts twice**, if they rated it on both. Each board has its own
  row and its own score, and only the title says they are one film. The other choice is to count
  titles, which would make one film of two that share a name.
- **101d. The public page and the demo are left alone.** They count the rows already, but every kind in
  every circuit, so somebody signed out can be shown a bigger number than a member is. The other
  choice is movies only there too, which is two more functions to change. That is drafted in §108,
  and not applied.
- **101e. A rating with only a vibe or a note counts.** It does for the Critic achievement. The Ratings
  room's own Rated numbers leave those out, so the two can differ by a few. The other choice is one
  more line in the draft, `and r.score is not null`.

**Parked:**

- With one film the card says "1 movies rated". It always has. One line in `src/sections/Profile.tsx`.
  ✅ Done in §108.
- Your own profile, left open beside Ratings on the canvas, keeps the old number on the card until it
  is opened again. A saved rating asks for the achievements again (§94), and not for this.

**Not checked:** the card on a live page, which needs somebody signed in.

---

## 102. A reset link asks for a new password, and nothing else (31 Dec 2026)

**What was wrong.** A link from a password-reset email signed you in and left you on Feed. Your old
password was still your password, and nothing asked for a new one.

**It was not 11 December.** That is what #637 and section 98 first said, and it was wrong. Measured on
builds from before and after: a working reset link has never reached the password form since it was
written on 14 Sept 2026. Before 11 December it left you on Home. The change that day only moved the
wrong landing to Feed. The cause is that the Supabase library signs you in and then empties the address,
and the browser reports that a moment later as a step somebody took. The site had already chosen the
page with the password form, and the late report put it back.

**What it does now.**

- The link opens one page: "Choose a new password", typed twice, at least 8 characters, with the
  address of the account it is for. There is no menu and no site behind it.
- "Your password is saved", and a button to the site.
- The site stays shut until that is done. A reload, a new tab, a room's own address or coming back
  tomorrow all open the same page.
- A link that is too old or was opened before says "This link has run out", why, and sends a new one.
  Somebody still signed in was told nothing at all before.
- No answer from the server is not called run out. It says the link could not be checked, keeps it, and
  offers both "Try again" and a way on, so nobody is stuck on it.
- An old link opened again does not sign out somebody who is signed in.

It is in `src/auth/`, in front of the whole site (`ResetGate.tsx`). Nothing changed in Supabase. Signing
in, magic links and sign-up links do what they did.

Defaults taken, each easy to change:

- **102a. "Not now, sign out" is there.** Somebody who remembers their old password can sign out and use
  it. It signs out this browser only. Signing in the ordinary way afterwards asks for nothing.
- **102b. A tab that already has the site open is covered, not cleared**, because it may have a drawing in
  it. It is uncovered when the password is saved.
- **102c. It is a screen and not a lock.** Whoever can open the email can already get into the account, and
  the database checks every request either way. The page makes sure the person is asked.
- **102d. A link sent from the Supabase dashboard is treated the same way**, by the word "recovery" in it.
- **102e. An expired magic link or sign-up link is as it was.** It opens the site signed out and says
  nothing. That was asked to stay the same, and could say why too. An expired reset link sent from the
  Supabase dashboard looks exactly the same as those, so it says nothing either.

Five rounds of reviewers who had not written it tried to get past it. The first found two ways: closing
the tab just after "Not now, sign out", and opening a second link with the first one unfinished. Both
left somebody signed in and never asked again. The second found that with two members' links unfinished
in one browser the page could say one name and save the other's password. The last three found
small things on very slow connections. What came from this change is fixed, with a test each. Walked in
Chrome, Firefox 162 and Safari's engine.

**Left alone:**

- The old password, sent after a try that was not answered, is called saved. The browser cannot tell
  that from a new one that was saved and never answered, and it is their password either way.
- There before: a sign-out the server answers late ends whatever sign-in the browser holds by then. So a
  link opened in another tab in those few seconds has to be sent again, and somebody who signed in again
  in them is signed out and has to do it once more. That is the library's own way of signing out.
- There before: a magic link opened by somebody already signed in ends on Home and not Feed, and the
  site's main buttons have no edge in Windows high contrast.

**Not checked:** a real email, a real iPhone, or a real screen reader.

---

## 103. "Make a minion" works when Paint is already open (1 Jan 2027)

Left over from section 91. It only ever went wrong on the canvas, where Paint and Games are windows
side by side.

**What was wrong.** With Paint already open, "🐾 Make a minion" in the Games window brought Paint to the
front and did nothing else. The guide did not open, and saving left you in Paint. On the Minions page
a second press did nothing at all, because the address bar already said where it was going. "🗺 Make a
map" had the same fault, and so did "🗺 Draw one" in the park.

**What it does now.** Every press starts, as it does when Paint is shut. Paint comes forward, out of
the taskbar too, with the guide open, or with its question if there is a drawing on the page, or at
the top of the map maker. Saving a minion goes back to where you pressed, with the friend's scrap or
park still in the link. On the canvas, going Back after a save starts nothing.

**Found on the way.** On the canvas, bringing the guide into view could scroll the canvas behind the
windows, and no button scrolls that back. Only Paint's own window moves now. The buttons that come
into view after a save ("Walk them into the park", "Explore it now") had the same fault, and have the
same fix.

Defaults taken, each easy to change:

- **103a. With the guide already open, it stays on its step.** Only the place that saving goes back to
  changes, to the newest press. The other choice is to ask about the drawing again.
- **103b. Whatever covers the guide is put away**: the map maker, Morph, Walk it around, Download and
  hidden tools. An unsaved map is kept on this device and offered the next time the map maker opens,
  without its undo steps. Morph's sliders, and a GIF not yet saved, are lost, as they are with its own
  "← Back to drawing". The other choice is to ask first.
- **103c. Nothing says that the map was put away.** "✕ Close the map maker" says nothing either. The
  other choice is one line in Paint.
- **103d. Closing the guide does not end the errand.** A minion saved later in that same Paint window
  still takes you back to the game, however much later. It was so before, but on the canvas Paint can
  stay open for hours. The other choice is for closing the guide to end it.
- **103e. "✓ Done — back to Minions" leaves the map maker open in Paint's window**, as it did. The
  button then says "✕ Close the map maker". The other choice is to close it as you leave.
- **103f. Done on a map always goes to Minions**, from "🗺 Draw one" in the park too, so a Games window
  beside Paint leaves the park it was standing in. With Paint shut it did so already. The other choice
  is for "Draw one" to go back to the park.

**Left alone:**

- **The two doors on the home page**, "Make a minion in Paint" and "Make a map in Paint". Home's windows
  on the canvas leave that part of the page out, so these doors only ever open a Paint that is shut,
  and that works. If that part ever gets a window of its own, they need `followHere` on the press, as
  the other three links have it now.
- **"✎ Edit the drawing" in Minions does nothing but bring Paint to the front** when Paint is already
  open on the canvas. Paint reads which drawing to open only as it opens, so the minion's drawing does
  not appear (tried in Chrome). It is the same kind of gap, and wants its own piece of work, because
  Paint may have another drawing on the page.
- At the size Paint's window opens at, the guide is below the paper, so bringing it into view moves the
  paper up and mostly or wholly out of sight. Paint's own button does the same.
- **Off the canvas, Back after a save still asks again**, over the minion just saved, as it did before.
- Turning the canvas on or off, or closing Paint and opening it again, while the address still says
  "make a minion" starts the guide again. It did before.

**Not checked:** Firefox or Safari, a real phone or screen reader, and "Draw one" in a real park, which
needs an account. It was walked in Chrome with Paint behind Games, off the screen and minimised.

---

## 104. Stamps in the park keep the shape they were drawn in (1 Jan 2027)

**What was wrong.** The map maker shows a stamped picture in its own shape. The park squeezed every one
into a square, so a tall tree was squashed and a long fence was blown up three times too tall. The wall
of a solid stamp was a third shape again: five eighths as tall as it was wide, whatever the picture. On a
tall tree you could walk in through the side near the top. On a fence you were stopped by the big square,
well inside the edge you could see. This is 53j, seen on a screen now.

**What it does now.** One height is worked out for each stamp, from its picture, and everything reads
it:

- the picture in the park is the shape it is in the map maker;
- a solid stamp stops you at the edge of its picture, on all four sides;
- a stamp you can stand on holds you up on its picture, and not in the air above a low wide one;
- "You are at" follows the picture, and names a solid one when you are within half a creature of it (the
  nearest, when houses stand in a row), even when it stands on a lawn that was put down first;
- a swing or a cast rocks a stamp when it reaches the picture, so leaning on a tall tree near its top and
  swinging gets an answer. It still decides nothing in a fight;
- the map maker's "something hangs over the edge" asks about the picture's own height.

The park everybody shares has no stamped pictures and is as it was. Old maps made of named layers keep their
shapes, names and standing places, but their walls can no longer be rolled through (see below).

**What changes for maps people already made.** Nothing is saved differently and no map is rewritten, but a
map can play differently the next time it is opened:

- Solid pictures narrower than 1.6 to 1 are taller walls than they were: a square one by more than half
  again, and one two and a half times as tall as it is wide by four times. Wider ones are shorter walls.
- A hedge laid downwards in stamps may have had gaps you could slip through between them. Where the
  pictures meet, there is no gap now. A way through that somebody left on purpose and only knew by walking
  it can be shut. The dashed outline in the map maker already showed the wall as it is now.
- **A starting place that is now inside a wall** still works. You begin at the nearest open ground, as you
  already did for a start inside a painted wall.
- **A door drawn on a solid picture opens when you walk into the picture**, level with the door, on any
  side it is near. The wall now keeps you out at the picture's edge, so without this a door on the front
  of a house stopped working. Near is two creatures, or a third of the picture's height from its foot or
  its top if that is more, because a drawn door is higher up a bigger house. Pictures that touch count as
  one, so a door in the middle of a hedge two stamps thick opens from the front of it. You have to be
  touching the picture or inside the door's own ring: further off, walking past does nothing. Three sorts of
  door that used to work do not now. One is deeper in than that. One is on a house whose foot is in the last
  30 pixels at the bottom of the map, where there is nowhere to stand below it. And one in a scattered hedge
  can be behind a small gap, too wide to count as touching: of 7,200 hedges tried, 16 lost their door that
  way, and about 2,500 gained one that had never opened.
- **Of two doors in reach, the nearest opens.** It was the one put down first.
- **A fast roll is stopped by every wall**, down to the smallest fence the map maker makes. It used to be
  asked about the walls only where each frame of it ended, so a low fence could be rolled through. The
  walk, the lunge and a boss are held to the same.
- A door under a painted no-walk zone stays as it was: shut, unless its own ring reaches out of the paint.

Defaults taken, each easy to change:

- **104a. A solid picture blocks all of it**, the top of a tree as well as its trunk. That is what the
  outline in the map maker shows. The other choice is that only the foot blocks and you can walk behind
  the top, which also needs the park to draw trees in front of people. It does not today.
- **104b. The part you can stand on is two thirds of the picture, both ways**, in an oval. It was two
  thirds of a circle as wide as the picture.
- **104c. How deep in a picture a door can be and still open** is two creatures from a side, and a third of
  the height from the foot or the top. The map maker does not say when one is out of reach. It could.
- **104d. The shadow under a stamp you can stand on stays flat and at its foot**, however tall the picture
  is. By its height alone, the one under a tall tree was as round as a ball.
- **104e. "At" a solid stamp is half a creature from its edge.** Nobody can stand on one, so it has to be
  from beside it.

Measured in Chrome, at computer and phone size, on one map with a tall, a square and a wide picture, solid
and raised. Each shape in the park matched the map maker. A creature walked into all four sides of each
solid one stopped within 14 pixels of the line that was drawn, about a sixth of its own height, and never
inside it.

**Left alone:**

- "Take things off" in the map maker still feels for a stamp by its width, so a press near the top of a
  tall tree misses it.
- **A very long thin picture looks different while you place it.** A kept picture is held to five times as
  long one way as the other. One drawn thinner than that is shown in its own shape in the map maker until the
  map is kept, or as a square if it is thinner than twenty to one (a single level line from a fine pen). In
  the park it is five to one. That was so before.
- People are always drawn over stamps, so a tall tree never hides somebody behind it.
- Minions and bosses stamped on a map are drawn as they were. The walls they meet are the new ones.

**Not checked:** Firefox, Safari, a real phone, or anybody's real kept map. A friend whose tab was opened
before this went live sees the old shapes and walls until they reload, so one of you can seem to stand in
a wall for the other.

---

## 105. "Draw together" fetches the drawing a friend already has (1 Jan 2027)

Three things were wrong when you joined somebody who was already drawing.

- **Paint's own button did not ask for their drawing.** With a blank page you saw only the lines they
  finished from then on. The call's "Share everything" switch did ask.
- **With either switch, a friend who kept drawing got in their own way.** The first line they finished
  while their drawing was on its way landed on your blank page. The page was not blank any more, so
  the drawing was refused: one line, and nothing else. In two browser tabs, with one of them drawing
  about seven lines a second, none of ten joins got the drawing.
- **The drawing arrived without the names of its lines, or which layers were hidden.** So when they took
  back, resized, turned or recoloured anything from before you came, your page did not change, and you
  saw the layers they had switched off. That was so from the day it was built, 13 Sept 2026.

**What it does now.** Turning drawing on asks, whichever switch did it: one rule, in `src/party/draw.ts`.
Lines your friends finish while their drawing is on its way show at once, as before, and the drawing goes
on underneath them when it lands. The same ten joins all ended with the whole drawing. Its lines arrive
with their names, and hidden layers arrive hidden. If you, or a friend other than the one who
answers, change something in that half second (a layer, the paper, a line taken back), the page asks
again, because the drawing on its way may be from before it. It asks again too if part of the drawing is
lost on the way. After three tries it takes the next drawing as it is, or keeps the lines it has if none
comes whole. The drawing brings its frames' names and speed, and its moves. If your friend has only set a
page up, with a paper, layers or a guide and no line on it yet, you get that, and the page goes on asking
in case somebody has more.

✅ **ANSWERED BY EVAN, 1 Jan 2027: every default stands, 105a to 105g.**

Defaults taken, each easy to change:

- **105a. Only a page with nothing of yours on it asks**, as the call's switch always did. A line, a guide
  sketch or a paper colour that was there when you pressed means you are bringing your own page, and
  nothing replaces it. So does a line you draw while their drawing is on its way. Take that line back
  within about ten seconds and the drawing still comes. Paper or layers you choose while you wait are not
  a page of your own yet. A friend who comes later with a blank page gets your paper. One who comes with a
  drawing brings you that, and it takes the place of what you had set up. One who comes with only a paper
  of their own keeps it, and you keep yours, until one of you picks another.
- **105b. Their drawing arriving is not a step you can undo.** Undo just after joining used to empty your
  page, and could tell your friend that their guide sketch was not a guide.
- **105c. What you drew and cleared before you joined can still be undone back**, and lands on top of their
  drawing, on both pages (up to twenty lines: see below). A guide sketch of yours comes back as a guide, on
  a layer of its own if it has to, and never on one your friend has added since. The name, speed and moves
  the old page had do not come back with it, because those belong to layers that are your friend's now. The
  other choice is for joining to empty the Undo list.
- **105d. Lines from an earlier time together count as yours.** Turn it off and on again with a friend's
  lines still on your page, and nothing is asked for. Clear the page first to get theirs.
- **105e. "Bring it back" goes away once there is nothing to bring.** After a reload the page offers your
  unsaved drawing. If you join instead, and everything in it is on your friend's page, the question closes
  and says so. The name you had given it is kept, and if you were making a minion its guide opens again.
  One line, move or guide missing, and the question stays. So it does for a layer's name, a paper, a speed or
  a hold that is not on your friend's page. The one exception is when Draw together was on the last time your
  page changed and theirs has another one in its place: that is taken for something they have picked since.
  Nothing in its place could be something they took away or something that never reached them, and it is the
  second that would lose your work. So if they took a hold off, put the speed back to 8 or removed an
  empty layer, the question stays although the pages are the same. Bring it back then takes their newer
  lines off your page.
- **105f. Make a minion asks about a friend's drawing** when it arrives, instead of taking it as the body
  and naming their layer "body" on both pages. It asks after a reload too, if none of the lines are yours.
- **105g. Your brush moves off a layer you cannot draw on.** If your friend had switched off the layer it
  would be on, or marked it as a guide, it goes to the nearest one that is neither.

**Left alone, and staying deferred (Evan, 1 Jan 2027).** The first follow-up is sending a big Undo in
parts, which is the first case here.

- **Only twenty lines a second are taken from any one person**, which keeps a broken page from flooding a
  friend's. So an Undo that puts back more than twenty at once, which undoing a Clear can, reaches your
  friend with only the first twenty. Two quick presses of Undo over ten lines or more do it too, and what
  is left behind is on your friend's page. Sending a big Undo in parts would cure it. And an Undo of a Clear
  sends the lines only: the layers' names and the paper it puts back are on your page and not on theirs.
- A very large drawing, about 900 long lines, is too big to send, and nothing says so.
- Opening a picture of your own, or bringing one back, while you are together changes your page only. A
  friend who has just joined and has not drawn yet does get it.
- **Switching a layer off, or choosing a speed, is not setting a page up.** A friend who joins gets them with
  your first line, paper or layer, if that comes within about ten seconds and before they draw. After that
  they get only what is new. And if they draw first in that time, a speed you had chosen by yourself goes
  back to 8 on both pages.
- **Turning it on while the call is still connecting.** If you had named or added layers, and in that second
  or two a friend turns theirs on with a paper or layers of their own, or draws a line, you get their page and
  your layers are gone from both. Keeping yours then meant that a line they drew in that moment never reached
  you.
- **If the connection drops for a moment just after you join**, what a friend with an empty page set up in
  that moment reaches you only if they draw within the next ten seconds or so, before you do.
- **If you have only set a page up, a friend who draws within about a second and a half of joining** keeps
  their own white paper, because that line makes the page theirs. Once yours has been on for about twenty
  seconds it is half a second. You keep yours either way. A third person who joined a moment before them can
  end with your friend's, even if they had yours by then.
- **Which pose of a minion a frame is** is not sent when you choose it, only with a whole drawing. Choose it
  while you are still waiting for a friend's drawing, and it is gone when that lands.
- **A paper or a name you chose with Draw together off, or while your friend was in another room,** was never
  said to them. If either of you then changes anything with it on, you reload, and they have one of their own
  there, the question in 105e closes and yours is gone. Your lines never are.
- **Frames you add while you wait by yourself.** If a friend then brings a shorter animation, you stay on
  the frame you were on, which is past the end of it. If they were there to hear of it, you are both on it,
  until they open another animation: that puts them on its first frame, and you go there with their next step.
- **A friend who turns theirs on about twenty seconds after you opened Make a minion** on a blank page can
  still draw the line that is taken as your body, and their layer is then called "body" on both pages.
- Only the person who has just turned it on asks. Turn it on with a blank page, and if a friend with a
  drawing turns theirs on more than about ten seconds later, you get their next lines and not the drawing.
- The two switches can still disagree: Paint's button turns off Paint alone, and the call still says it
  shares everything. Jam together is the same.
- **Dragging a line to a new place is not sent to anybody**, and never was. Nor are Paste, Cut and Delete on
  lines you have chosen. Resizing, turning and recolouring are.
- A drawing arrives on paper of your own shape. Between a computer and a phone that made it about a fifth
  narrower. How long a frame stays up does not reach somebody who joins until something is drawn on it.
- **Lines that came out of a saved drawing cannot be changed for each other.** They arrive, but if your
  friend recolours or takes back one of them, yours stays as it was. It was so before. It needs the lines
  given names when sharing starts, and wants its own piece of work.
- **Undo puts the paper back to the colour it was when you drew the line**, on your page only, even if your
  friend has changed it since. It did before.
- **Your friend deletes the layer your lines are on, you undo one of them, and then they undo the delete.**
  The two pages end up different. It was so before, and wants its own piece of work.
- **A paper colour dragged on the pad can end a shade off** on your friend's page, because of the twenty a
  second above. Picking a swatch does not.
- **A very slow connection and a big drawing.** At 30 KB a second, 300 long lines and two people joining
  within a second of each other, the second of them never got it in 3 of 50 made-up sessions. At 45 KB a
  second both always did.
- **Two people who change the page in the same instant can still end up different**, as they always could
  (one clears while the other's line is in the air). Joining does not add to it. In made-up sessions at three
  speeds of connection, 1,500 at each, joining a friend who was drawing, undoing, clearing and moving layers
  came out the same every time. When the one joining also changed layers and paper while waiting, 21, 23 and
  none of each 1,500 did not, nearly all of them in the name of a layer or the paper.
- A friend whose tab is still on the old code can send a drawing that is half a second old. A line they
  took back in that half second is on yours until you clear it. Reloading their tab cures it.

**Not checked:** two real accounts on a real call, a phone, or any browser but Chrome.

---

## 106. The relay check after a deploy no longer warns about Render's own way of hanging up (1 Jan 2027)

`scripts/relay-smoke.mjs` is the check run by hand once the relay has deployed. One step knocks on a Lab
table with no sign-in, and waits for the door to refuse it and close. Nothing in `server/` changed, so the
relay itself is the same build.

**What it said.** "no close frame (Render)", then a warning that none came within 5 seconds, then "ok,
with 1 warning", on every healthy run. Render's proxy keeps the relay's close to itself and hangs up
about 20 seconds after the door has spoken. The check stopped listening after 5.

**What it says now.** It gives the wait first, about 32 seconds through Render, and listens for the end.
A healthy run reads "then the socket ended 20.0 s later with no close frame, which is how Render's proxy
ends a refused one", and then plain "ok". The top of the script shows a whole run. Against a relay with
no proxy in front it is as strict as before: the relay's own close, within 5 seconds, or it fails.

Defaults taken, each easy to change:

- **106a. 15 to 25 seconds counts as Render's usual 20.** Any other time passes with a warning that gives
  the time. Two readings are behind the 20, both 20.0 seconds: 27 Nov 2026 and 1 Jan 2027. A healthy run
  that warns means this is too narrow.
- **106b. Still open after 35 seconds passes, with a warning.** The door's own sentence has already shown
  that the new code is running. The other choice is to fail, because a relay that forgot to close would
  look the same.
- **106c. The run through Render takes about 33 seconds, up from 18.** The other choice is not to listen
  for the end there at all, which is about 13 seconds and sees less.
- **106d. An end before the door has spoken still fails, and now says when.** In the first minute after a
  deploy that can be the old relay being switched off, and the check is worth running again.

**Checked** on the live relay on 1 Jan 2027: the sentence at 12.0 seconds, the end 20.0 seconds later, and
"ok" with no warning. Also against the real relay on one machine, and through a small stand-in for
Render's proxy that hung up after 20 seconds, after 3, and never.

**Not checked:** what Render does to a socket nobody refused. So the 20 seconds alone does not prove that
the relay closed it. The run on one machine does, and so does a test now.

---

## 107. Paint perspective shifting: an idea, nothing built (1 Jan 2027)

Paint perspective shifting (Evan, 1 Jan 2027): use Paint's in-between drawing motion to shift viewpoint,
e.g. walking round a corner or riding a train, with keyframes from two angles and parallax so near layers
move faster than far ones. Idea only; a concept mockup comes first.

---

## 108. The public Movies card counts films: a draft, not applied (1 Jan 2027)

The signed-in Movies card counts films again (`kind = 'movie'`, on circuits the two of you share).
That SQL is live as `movies_card_counts_ratings` (version 20270101044038), recorded in §101.

**What is still wrong.** `get_public_profile` and `get_demo_profile` count every `circuit_ratings`
row of every kind. Production holds 536 ratings: 505 films and 31 of other kinds. The one page a
stranger can open is `evan`, which is also the demo: 105 ratings, 83 of them films. A stranger is
shown the larger number beside the words "movies rated". And with one film the card said "1 movies
rated".

**What this does.** Two functions, one subquery each: join `circuit_movies` and keep
`kind = 'movie'`. A stranger shares no circuit, so the signed-in "shared circuits" clause is not
copied here; the signed-out card already says "movies rated" rather than "in your shared
circuits". A rating with no score still counts, and the same film on two boards still counts
twice, as for a member. The page's own words ship without the SQL: one film is "1 movie rated", and
a member who opens the demo is not told its count is "in your shared circuits".

It is `docs/2027-01-01-public-and-demo-movies-are-films.DRAFT.sql`, with its way back beside it.
It refuses to run if production's functions are not the ones it was written from (read 1 Jan
2027; the 4 Nov dump holds the same text). It adds no grant and no row policy, and run a second time
it refuses and changes nothing. **The site's numbers stay as they are until you say yes to the SQL.**

Defaults taken, each easy to change:

- **108a. Films only**, matching the signed-in card and §101a. The other choice is every kind.
- **108b. Every film that person has rated, on every board.** A stranger shares no circuit. The
  other choice is only films on boards they are still in, which would drop a film rated and then
  left; the published page currently has none of those.
- **108c. The member function is left alone.** It already counts films (§101).

**Checked here:** the grammar, on the rendered Profile page, and the live signed-out cards for
`#profile?u=evan` and `#profile?demo=1`. Production still answers 105 beside "movies rated" on
both, which is today's every-kind count. **Not checked:** those cards after this draft, which
needs the SQL applied — then a stranger should be shown 83 films.

---

## 113. Ratings for new members (1 Jan 2027)

On `feat/ratings-for-new-members`. A member in no circuit can add a title and rate it. Nothing is made for
them: no circuit, no fitness board, no chat room. The title is in no circuit, and it is on nobody else's
board ("Just me").

**Waiting for your yes.** The app works without any of these:

- **A title moves once** (113c): one rule in the database that only the app keeps today. Drafted.
- **Your own page counts every film you have rated** (113aa). Drafted.
- **"Or is an admin" comes out of the rule on who may read a title** (113h), so other people's "Just me"
  titles stop reaching your browser. Nothing drafted yet.
- **"Babes" is not offered any more** (113w). Done already, and a guess at what you meant, so check it.

**Who a title lists.** In a circuit: that circuit's people, you, and anybody else who rated it. In no
circuit: you, and anybody who rated it. "X of Y rated", the columns and the stats use the same list, so a
stranger whose board is public is in none of them. Nobody's visibility changed.

**Other people's scores wait for yours.** "Rate it" is a filled button on every title you have not rated.
Until you give a score you see who has rated it, and not their score, note or photo (113ad).

**Feed is confirmed, not widened.** What decides whether anybody else sees a new member's rating:

- **An age, or being opted in.** Feed shows a member to nobody else until you record them as an adult, or
  they are opted in. A minor stays out until they are opted in. No screen sets the opt-in yet.
- **Their own Activity setting, which starts at "Only me".** So recording an adult shows no rating to
  anybody by itself. The member has to share their Activity too.
- **Where the title is.** A title in a circuit shows its ratings to that circuit. A "Just me" title shows
  them to whoever added it. Somebody who has rated a title keeps seeing it after they leave.

So a friend who is not in the circuit does not see its ratings, in Feed or on the member's page. Being
the admin does not change that. It stays so unless you decide otherwise.

The notice in Admin now says: "Until you set one, nobody else sees their posts in Feed, ratings included.
New accounts start this way on purpose." After you record an adult it no longer says their posts are in
Feed now, because for a new account that was not so.

**Where a title goes, and moving one.** The Add dialog always says which circuit a new title goes into, or
"Just me". A title's own dialog always says where it is. A "Just me" title you added has "Move to circuit"
if you are in a circuit and nobody else has rated it. It names who will see it and asks before it moves
anything. The title's ratings, notes and photos go with it.

**The draft: a title moves once.** The database is looser than the app. Today it lets whoever added a
title put it, with its ratings, into a circuit they are not in. It lets anybody in two circuits carry one
circuit's titles into the other. And a page still running the app from before this change puts a moved
title back with its next edit.

The draft adds one rule to one function: a title goes out of "Just me", when the person who added it asks,
into a circuit they are in. Anything else keeps the circuit it has. It touches no row and nobody's access.
It is `docs/2027-01-01-a-title-moves-once.DRAFT.sql`, with its way back beside it. It refuses to run if
production's function is not the one it was written from, and refuses a second run.

**The signed-out demo** is as it was, apart from the new rating dialog, a TV show in the list, one line
about "+ Custom", and words that fit the thing rated. Nothing waits there.

Defaults taken, each easy to change:

- **113a. Friends outside a circuit do not see its ratings.** The other choice would show one circuit's
  ratings to people who were never in it.
- **113b. A new account's Activity still starts at "Only me"**, and the age rules are as they were. The
  other choice is to start it at Friends, which would show ratings and workouts as soon as an age is
  recorded.
- **113c. The SQL stays a draft** until you say yes. Until then only the app holds the rule.
- **113d. A move that is not allowed is put back without a word, and the rest of that edit is saved.** The
  other choice is to refuse it with an error, which would lose edits from pages loaded before the change:
  they send the old circuit every time.
- **113e. Never between circuits, and never back to "Just me".** A second move would show one circuit's
  ratings to another.
- **113f. You have no extra say over a move as the admin**, because moving a title shows people's ratings
  to other people. The SQL editor still moves anything.
- **113g. A title that does not say who added it cannot be moved by anybody signed in.** That is 178
  titles, all from before the database kept it (read 1 Jan 2027). None of them is in "Just me".
- **113h. Your board leaves out the "Just me" titles of other people.** The rule on who may read a title
  ends with "or is an admin", so your account is sent every title, with its name and without its rating.
  The board listed them, and so did the pool's list of things to add, where one press would have shown a
  name to friends. Now both have one only if you added it or rated it. **This is only what the page draws:
  the name still reaches your browser.** Since 30 Oct the site's rule has been "Only me means no one else,
  owner included". To hold it here, "or is an admin" has to come out of that one rule, which needs your
  yes. **Nothing has been drafted or applied.** Until then the site says such a title is in no circuit, and
  does not promise that nobody could ever see it.
- **113i. Somebody who rated a title and whose name you cannot see is listed as "A member"**, in grey. Their
  score was in the average before, with nobody beside it. The other choice is to leave both out.

Adding and moving a title:

- **113j. A built-in category's own name, typed by hand in any case, now counts as it:** "tv", "Movies",
  "beers". What is stored is not changed. Your one title filed "T.V." stays a category of its own, though
  its dialog asks TV's questions. The other choice is to fold it in.
- **113l. A new title starts on the circuit you are looking at**, else the one with the most titles, as
  before. The other choice is to start on "Just me", so nothing is shared until you pick.
- **113m. If you leave that circuit with the dialog open, the title becomes "Just me"** and the dialog says
  so. The other choice is another of your circuits, which would show it to people nobody mentioned.
- **113o. Editing a title somebody else has deleted is refused.** The other choice is the old way, where
  your edit brought it back as a new title of yours.
- **113p. A title somebody else has rated cannot be moved**, because that would show their score and note
  to people they did not choose. The other choice is to allow it and name whose rating goes too. The
  draft SQL does not hold this one. Its first check counts such titles, and there were none.
- **113q. In more than one circuit, you pick which one it moves to.** Nothing is picked for you. If the
  app cannot read who is in it, there is only Retry. Closing the dialog while a title is moving does not
  stop it, and a message says how it ended.

The rating dialog:

- **113t. The words for a score:** really bad, bad (20), okay (40), decent (60), good (70), really good
  (80), excellent (90), perfect (100). They are one short table, `src/circuit/ui/scoreWords.ts`.
- **113v. Save waits for a photo that is still going up**, with "Save without it" when there is anything
  else to save. It used to close, and the rating was saved with no photo.
- **113w. "Babes" is not offered any more**, because you asked for PG. You did not name it, so check this
  one. The two ratings that have it keep it until somebody takes it off.
- **113x. Films keep today's tags, "woke" and "gross" among them.** The other categories have short lists
  of their own, in `src/circuit/ui/rateWords.ts`. TV shows get the same three tips of the cap as films.

Small ones in the two dialogs:

- **113k.** "+ Custom" with nothing typed files the title under Other, and says so. Or hold Add back.
- **113n.** A title added somewhere you are not looking gets a short message saying where it went. So does
  any title you add when you are in two circuits or more. Or switch the board to that circuit.
- **113r.** "Add more" stays shut and says how many extras there are. Or open by itself when there are some.
- **113s.** A score lights the nearest of the ten, a half going up, so 85 lights the 9. 0 to 4 light the 1,
  because there is no tap for 0.
- **113u.** Tapping a vibe that is on takes all of it off, and the + beside it adds another. Or one at a
  time, which is five taps for a stack of five.
- **113y.** A tag you typed but did not add is saved with the rest. Or left out.
- **113z.** If you rate one title on two devices at once, the last Save wins, except for the photo.

Your own page, and a second draft:

- **113aa. Your own page will count every film you have rated, and that number tells only you.** This is
  `docs/2027-01-01-your-own-films-count-on-your-page.DRAFT.sql`. It changes one function and no access,
  and **it waits for your yes**. Until then a member in no circuit has no Movies card on their own page,
  and one in a circuit sees a number that leaves out their "Just me" films.
- **113ab. Until it is applied, your own page says "7 movies rated in your circuits"**, which is exactly
  what is counted. The change that records it must take those last three words off straight after.
- **113ac. A film rated in a circuit you have left counts on your own page too**, because you can still
  open it. The other choice is to leave those out, as today.

Scores that wait for yours:

- **113ad. You see who has rated a title, and not the score, vibes, note or photo, until you have given it
  a score.** The other choice is everybody's from the start, as before: make `HIDE_UNTIL_RATED` false in
  `src/circuit/ui/asSeen.ts`, and every line about waiting goes with it. **This is what the page draws, not
  a lock.** The scores still come to your browser. Feed and the activity on a profile still say "Rated
  Heat 82", and a circuit that is fully public still shows its board to people who are not signed in.
- **113ae. Nobody is an exception:** not you as the admin, not whoever added the title, not a circuit's
  owner. The other choice is to let one of them see everything before they rate.
- **113af. Only a score counts as having rated.** A note or a photo without one keeps the others hidden,
  and clearing your score hides them again. The other choice is that a note is enough.
- **113ag. The board says "Rated" under each person who has, and "Hidden" under Avg.** The other choice is
  a blank, which looks like nobody has rated it.
- **113ah. When you sort by score, titles you have not rated come last, in order of name.** Your own
  column, lowest first, starts with them, so that is the way to see them together. The other choice is the
  order they were added. Their order by score would give the scores away.
- **113ai. The stats and a person's page work out averages only from titles you have rated**, and say so.
  "How many they have rated" still counts everything. The other choice is averages over every title, which
  gives away the score of any that only one person has rated.
- **113aj. The heading of the board says "9 titles"**, where it said "9 rated", because you may not have
  rated most of them. The other choice is "2 of 9 rated".
- **113ak. A saved "again" answer is in the words of its category:** "Always playing it" for a game, where
  it said "Forever". The other choice is the film words for everything.
- **113al. A note or photo from somebody who gave no score is said to be there**, and waits like a score
  does. The question before a title is removed counts it. The other choice is to show it straight away.

Put right after the reviews of the whole branch:

- **113am. Undo does not take back a title somebody else has rated since**, because their rating would go
  with it. ✕ still removes it, and says what goes. The other choice is to ask the same question on Undo.
- **113an. Save in the rating dialog waits until the board has been fetched**, with "Getting the latest
  ratings…". It opens on the copy this device kept, and Save wrote that over a newer rating of yours from
  your phone. If yours had changed, the dialog takes the new one and keeps each part you have filled in
  since you opened it, and says so. After 15 seconds of waiting it offers Retry. The other choice is to
  ask which to keep.
- **113ao. With every circuit in view, "Just me" is beside the date of a title you kept to yourself.** The
  other choice is the circuit's name beside every title, which is a line more on a phone.
- **113ap. In a circuit you are not in, a title you are sent as the admin says its ratings cannot be seen
  from here**, and has no "Rate it", which the database refuses. ✕ is still there, since you may remove
  it. The other choice is to leave such titles off your board.
- **113aq. "Most prolific" needs two people who have rated something**, and the list of averages has only
  people who have given a score. "Most divisive" and "Strongest consensus" need two titles that people
  disagree on by different amounts.
- **113ar. Left and right no longer walk to the next room while a dialog is open.** One press took the
  rating dialog away, with what had been filled in. This reaches every room, not only Ratings. The other
  choice is to stop them only in the rating dialog.

**Left for later:** a "want to watch" or "watching" state, and looking up posters. The pool already is
"want to watch". "Watching" needs a new column in the database, and posters need an outside service and a
key.

**Seen on the way, and not changed:**

- **Your published page and your achievements already count "Just me" films, and tell other people.** They
  give the number and never the titles. Leaving them out is one more line in the waiting public Movies
  draft (section 108) for the first, and a draft of its own for the second.
- **Feed never tells a member that nobody else sees their posts yet**, for want of an age or because
  Activity is at "Only me". Worth a line on that page, if you want one.
- **You can add a new title straight into any circuit**, by the same kind of rule.
- **Somebody who has left a circuit still has ✕ on a title they rated there.** The database refuses it, and
  the app now says why instead of taking it off the screen. It cannot tell them from you, who may.
- **A pool somebody keeps to themselves** is sent to you by the same ending.
- **The copy of the board a device keeps can outlast signing out**, if neither Ratings nor the Circuit was
  opened on that visit. It is never shown to anybody else now, and it goes when the next person signs in
  and opens either one. Until then it is still stored on the device.
- **"Add me" can still be pressed beside a request you have just sent**, if a read fails right after you
  join. Pressing it can make you a second board. A failed refresh no longer causes it here. The room's
  first load can, and so can a failed read of your requests, as both can on the live site. It wants a fix
  of its own.
- **Deleting an account leaves its titles naming an account that is gone.** The database means to empty
  that, and the function above puts it back. Nobody gains anything by it, but restoring a backup could
  stop on it. It wants a draft of its own.

**Checked here:** three sets of database checks, the two drafts and their two ways back, 39 wrong versions
of the drafts, and ten faults planted in the functions Feed uses, each of which the checks caught. All
three sets have passed on Supabase's own database too, in db guards. The board and the dialogs were used in
Chrome at phone, tablet and desktop size, light and dark, and with the keyboard alone, against a stand-in
for the server. The rating dialog was used in Firefox and in the engine Safari uses as well. **Not
checked:** a real phone, a real screen reader, Safari itself, the live server, and the notice in the real
Admin.
