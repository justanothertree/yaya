# Open decisions

Things that are blocked on Evan rather than on code. Each one names what is already built, what
is actually being asked, and what happens if it keeps waiting.

Last reviewed: 2026-12-24: §47 records the Tree of Life's v2 picture: the calls it took by default, what the sway costs, and what is parked; 47k, 47l and 47p are its second part (where a waiting thing would go, forced colours, and the keyboard's place after a press). Before that, 2026-12-23: §43 to §46 record Part 4 of the Chronicle branches (the writers and the tree) and the defaults it took, the tree at its ceiling, the tree by keyboard and on a phone, and release day. They were 35 to 38 until they met `main`'s own 35 to 42. Before that, 2026-12-18: §35 records what the 16 Dec queue left open: 35a and 35b parked by Evan, 35c decided. Before that, 2026-12-16: §34 records what the Chronicle readers must do about a private branch, two decisions of Evan's and one question. Before that, 2026-12-02: §29 records what the shared read helper finished and, from a row-by-row re-check (docs/2026-12-02-supabase-failure-status.md), what of the audit is still open, and §30 asks six design calls from a new member's walk-through. Before that, 2026-11-28 for the Lab: §26 and §27 answered by Evan that day, and built. Before that, 2026-11-27: §27 asks whether Back on a puzzle's link should keep the board counting, from batch 1's beat links. Before that, 2026-11-27: §26 names two party-tour calls the liveness bound left open. Before that, 2026-11-26: §25 parks four-player Spades by turns, on Evan's answer of that day. Before that, 2026-11-22 for Chronicle: §24 records Evan's answers of that day and what was applied. Before that, 2026-11-21: §22 brought up to date, and §23 lists everything still open there. Before that, 2026-11-09 (two ninth passes written in parallel, merged. ⚠️ **TWO SECTIONS ARE NUMBERED 14**: the Lab's votes and notes, which an applied migration cites, and Chronicle's first three calls, which Chronicle's code and docs cite as §14a–c. Each keeps its number, and Chronicle's run on to §20, all answered by 9 Nov. From the Lab's pass: the vote floor dropped on 8 Nov. From both: §11a DONE, §11b–c re-measured, §13 new; §12 untouched).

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
  converter_ is a real question.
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

➡️ **Answered 11 Dec (§33): queue a fix for this one.**

⚠️ **Still open, found while building the stage's buttons: "something is playing" is asked of the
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

### 36a. Apply the name-in-any-case draft — ⏸ needs Evan's yes

`docs/2026-12-21-a-name-in-any-case.DRAFT.sql` names the operator's schema in `submit_score`'s two
lookups, refuses cleanly if a run still has no player, and fixes `rename_my_handle` the same way.
**That one is worse than Snake: it casts to `citext` under `search_path = public, pg_temp`, where
the type cannot be found, so every handle rename raises `type "citext" does not exist`.** Measured
read-only: under that search path, `select 'x'::citext` is that error. db guards asks today's
functions (red), the draft (green), three wrong versions of the draft (each red for its own
reason) and the rollback (both functions back byte for byte), in its throwaway database.

The draft edits the live text and refuses if the text is not what it expects, so it cannot
half-apply over a function that has moved on. Until it is applied, the game now says "Score not
saved — the board refused it." for this case instead of "Score saved!".

**The ask:** apply it (recommended).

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
  **What is left:** Paint and the Instrument still take every Ctrl+Z they hear. After a press
  inside a Circuit window with Paint pinned beside it, the Circuit undoes and Paint may undo a
  stroke as well. Closing that needs their listeners to ask the same question; Paint's is one
  small change and the Instrument was out of scope.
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

## 43. Chronicle branches, Part 4: the writers and the tree (21 Dec 2026)

Numbered 35 on its branch until 23 Dec 2026, and §44, §45 and §46 below were 36, 37 and 38. `main`
took 35 to 42 for its own sections while these waited, and the branch that arrives later takes the
next free numbers, as #561's did. Commit messages and pull requests written before then (#564 to
#592) use the old numbers: add 8.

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
| 43a | Can something new go into an archived branch?               | **Default taken: no.** Nothing is filed into an archived branch, and no branch is created or moved under one or anything below one ("bring it back first"). Things already there stay, and can be taken out. Archiving still never touches privacy (§34a). Evan's call to loosen. |
| 43b | What "would start showing" counts when unfiling or dropping | **Default taken: over-count.** Every activity and goal whose own level is wider than Only me, including archived activities, finished goals and browsing activities that the readers leave out anyway. Asking once too often is safe; under-counting would not be.                |
| 43c | `narrowed` (filing something shared into a hidden branch)   | **Default taken:** it means it stops reaching people now. Moving between two private branches says nothing, because nothing changed for anybody else.                                                                                                                             |
| 43d | Archiving a branch with branches inside                     | **Default taken:** it archives that one row. The room shows everything below it as put away too, and bringing it back restores each child's own state. Nothing below is changed in the database, so nothing is lost.                                                              |
| 43e | A suspended member's own tree                               | **Default taken:** they can still read it (`chronicle_branches_mine`, `chronicle_filed_mine`), like `chronicle_activities_mine`. Every writer refuses them.                                                                                                                       |
| 43f | What opening a branch asks about                            | **Default taken:** only what is filed directly in it. The branches inside stay private, because opening a branch never opens the ones inside it, so their things cannot start showing. Closing never asks.                                                                        |
| 43g | Opening a branch under a private one                        | **Default taken:** nothing happens and nothing is asked. The answer is `{ ok: true, private: true, widens: 0 }`, so the app can explain that the branch above is private. It is not an error.                                                                                     |
| 43h | Opening or closing an archived branch                       | **Default taken: allowed, like any other branch** (§34a: archiving is not about privacy). Opening still asks first when something would start showing.                                                                                                                            |

**4B, the switch** (`docs/applied/2026-12-21-chronicle-branch-set-private.DRAFT.sql`):
`chronicle_branch_set_private`, the only way a branch becomes open, in its own migration so it can
ship after 4A is live and green. Closing is immediate and closes everything inside. Opening asks
first with the count from 43f, never touches an item's own level, never opens the branches inside,
and does nothing under a private branch (43g).

**4C, the tree's pure modules** (`src/chronicle/branches.ts`, `branchSuggest.ts`, `canopy.ts`,
`vitality.ts`, `treeLink.ts`, `branchCloud.ts`; preview double `src/dev/branchPreview.ts`). No
server change. Each rule the writers keep is copied in the writers' own words and order, and
branches.test.ts reads those sentences back out of the draft.

| #   | What                                   | State                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 43i | The four seasons, and their thresholds | **Default taken, Evan's to tune:** summer is something in the last 7 days and on 3 of the last 28; spring is nothing yet, or fresh but not yet steady; autumn is 7 to 30 days quiet; winter is longer. A branch lives if any twig on it does. Owner's eyes only, never a score. |
| 43j | Suggestions                            | **Default taken:** the approved weights, with a word scoring once per branch (not once per list it is in), archived branches never suggested, ties to the deeper branch. Runs only in the browser; nothing is filed without a tap.                                              |
| 43k | The tree's address                     | **Default taken:** `#chronicle?view=tree` and nothing else. Which branch is open lives in memory only, so no branch name reaches history, a shared screen or a pasted link. The tree records no visit of its own.                                                               |

**4D, the Tree of Life** (`src/chronicle/TreeOfLife.tsx`, `TreeCanopy.tsx`, `TreeInspector.tsx`,
`TreeComposer.tsx`, `TreeTerms.tsx`). A fifth half of the Chronicle room, `Tree`, drawn from 4C.

| #   | What                           | State                                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 43l | Where the tree is offered      | **Default taken:** the development build only (`TREE_OPEN` in `treeLink.ts`), until 4A and 4B are applied. In production the half is not offered, `#chronicle?view=tree` opens the room as before, and none of the tree's components or its RPC names are in the bundle (grepped). Making it live is that one line, after the applies. |
| 43m | What the composer's pills make | **Default taken, Evan's to rename:** Note is a note on today; Day is a goal for today; Goal is a goal with no date; Routine is a routine with no steps yet. All start Only me, so planting one in a branch never asks.                                                                                                                 |
| 43n | What the Root Bed holds        | **Default taken:** everything live and unfiled: day notes from the last 400 days (the most the server reads at once), open goals, routines, and activities that are not archived. Activities the site writes for time on a page are left out.                                                                                          |
| 43o | The picture and the keyboard   | **Default taken:** the canopy answers a click but takes no focus; the list of branches beside it is the control, with the same facts in words. Seasons are colour only, and said in words in the list for a screen reader.                                                                                                             |

**4E, a copy carries the tree, and the Root Bed is sorted in a batch**
(`docs/applied/2026-12-22-chronicle-branches-travel.DRAFT.sql`, applied 22 Dec 2026 after 4A). ⬇ Save a copy
and ⬆ Put one back learn about branches; the Root Bed's triage is in the Tree room, which is still
development-only.

| #   | What                                 | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 43p | What a copy holds                    | **Default taken:** every branch (name, description, the three word lists, private, place, colour, archived) and where each activity, goal, routine and day note is filed. Names are in the owner's own file, which already holds every note they wrote. The file's `version` stays 1: fields were added, none changed meaning, and today's import ignores both (db guards proves it).                                                                                                                                                                                                                                                                                                                   |
| 43q | A branch that cannot come back       | **Default taken, Evan's to change:** nothing is merged by name. If a branch is refused (its name already taken in that place, the 100 ceiling, nested over 4, a hand-edited file), what was filed in it comes back unfiled. A thing the FILE had hidden comes back Only me instead of at its own level, and the answer counts it as `held`, so a restore never starts showing something that had been hidden. The same when its branch is still here but has been opened since: opening it asked about what was filed then, not about what a restore adds later (it is still filed there, at Only me). The alternative is to file into the branch of the same name already there; say if you want that. |
| 43r | Restoring inside an archived branch  | **Default taken:** put back as it was. The writer will not grow a branch inside an archived one, but a restore is not growing anything, and a child of an archived branch reads as archived anyway.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 43s | Sorting the Root Bed                 | **Default taken:** a suggestion sits beside each thing and fills nothing in until it is tapped; "Use the suggestions" is the same tap for every row on screen, and still files nothing until File. Twenty rows at a time. Filing is one call per thing, in order, so a refusal or a dropped connection says why, keeps that thing chosen, and files the rest.                                                                                                                                                                                                                                                                                                                                           |
| 43t | A shared thing into a private branch | **Default taken:** held for a second yes. The server lets it through at once (hiding more never needs asking), but in a batch it is easy to miss that a goal on your profile stops showing. So the rest are filed first, then one question says how many and that filing hides them; Leave them puts them back to "Leave it here". Evan's to change if he would rather it went straight through, as the composer's single filing does.                                                                                                                                                                                                                                                                  |

**4F, a second pair of eyes on 4A–4E** (22 Dec 2026). An independent read of the three SQL drafts
and the Root Bed, fixed where it found something, with a test that was made to fail first.

| #   | What                                               | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 43u | A move under a private branch                      | **Fixed, in its own migration** (`docs/applied/2026-12-22-chronicle-branch-move-closes-down.DRAFT.sql`, applied 22 Dec 2026). Moving an open branch under a private one made it private and left the open branches inside it open, because Part 2's downhill trigger fires on `UPDATE OF private` and a move names only `parent_id`. Moving one of those out again then showed what was filed in it, with nobody asked. The fix is one word in that trigger: it now fires on `parent_id` too. It went on first, before 4A.             |
| 43v | The 4E census                                      | **Fixed:** it counted nothing, so losing the goals' copy of the hold, or the owner on one lookup of a branch, still passed. It now counts both holds, both tallies, both "opened since" questions and all six owner checks, and db guards shows it naming each loss.                                                                                                                                                                                                                                                                   |
| 43w | A hand-edited copy                                 | **Default taken:** only the JSON value `false` opens a branch; the word "false" is private, as the app's double already read it (the server had said open). A word list longer than 50 refuses its branch before anything is tidied, because a copy writes at most 20 and tidying a hand-made million was work the file's size never counted. An upper-case id in a hand-edited file is left as it is: the thing comes back Only me and unfiled, which is the safe side, and only the filing is lost.                                  |
| 43x | Another tab changing a level while this one counts | **Fixed (in the 4A and 4B drafts):** dropping a branch, unfiling a thing and opening a branch count what would start showing, and the level setters never take the branch lock. So another tab could make a thing friends between the count and the change: counted Only me, out at friends, nobody asked. Each now locks the rows it counts first, so that change is counted or waits. A two-session race in db guards shows each one failing without the locks. 4B's guard pins 4A's drop and file, so its two pins moved with them. |
| 43y | A yes is a yes, not a number                       | **Default taken, Evan's to change:** `p_confirm` stays a yes. If a second tab files another shared thing into a branch between the question and the yes, dropping or opening it shows both where the person agreed to one. Making the yes carry the count it answered (and refusing when it no longer matches) changes the three calls the app makes, so it is parked rather than done overnight. Both things are the person's own, at levels they set.                                                                                |

✅ **APPLIED to production, 22 Dec 2026, 5:27–5:31 AM EST**, with Evan's yes ("Apply all four"),
in this order, each from the tip of #578, each with its read-only Check A before and Check B after:

1. `chronicle_branch_move_closes_down` (20261222102728), 43u
2. `chronicle_branch_writers` (20261222102935), 4A
3. `chronicle_branch_set_private` (20261222103006), 4B
4. `chronicle_branches_travel` (20261222103111), 4E

Production's md5 of what it ran is each record file's body, byte for byte. Every function matched
the text db guards built (run 50990633420), anon executes no chronicle function, and there are still
no branches. What a member can see today: ⬇ Keep a copy now writes `branches` (empty) and a `branch`
on each thing, and nothing else changes, because the tree is not offered (`TREE_OPEN`, 43l). Still
Evan's: turning the tree on, merging the stack (#578 brings 4A–4F), and the defaults above marked
his to change. If any of it is ever rolled back, 4E's and 4B's rollbacks go before 4A's; the move
fix's stands alone.

## 44. The Tree of Life at its ceiling (Wave 2, Part 1, 22 Dec 2026)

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
| 44a | The Root Bed's pickers at 100 rows  | **Parked, a UX call.** Every row's "Where it grows" is a full `<select>` of every open branch, so 100 rows hold 9,500 options. It costs ~25 ms a page in Chrome, which is fine, but a picker with 95 names in it is long to scroll on a phone. A searchable picker is Part 2's quick filter's natural home; left alone here because it changes what the person sees.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 44b | A whole Root Bed suggested at once  | **Measured, left:** suggestions are asked only for the rows on screen. Asking all 2,000 would take ~0.5 s in node even with the held matcher, and nothing asks for that.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 44c | One filter in Chrome took 145 ms    | **Measured, left:** the type filter that redraws the most leaves. It is a single click, not typing, and under the 200 ms a press can take before it reads as slow.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 44d | How the stress tests hold their bar | **Default taken:** speed is asserted as a ratio against the frozen old code (seasons faster than ×2, every move list faster than ×4) and, for the matcher, as a count of `String.prototype.normalize` calls (20 for a page, against at least 61 per open branch for the old code). A millisecond budget fails on a busy machine; a ratio and a count do not. The milliseconds themselves are in `src/chronicle/treeStress.bench.test.ts`, run with `TREE_BENCH=1`.                                                                                                                                                                                                                                                                                                                                                                               |
| 44e | The database at 100 branches        | **Added to db guards** (`supabase/tests/chronicle-branch-stress.sql`): production's migrations replayed, the tree built through the real writers to the ceiling (100 branches, the 101st and a fifth level refused), 600 things filed, opened, archived and moved under a private branch, then every reader a friend or a stranger uses asked about it. The test is made to fail twice before it runs green: against a friends log that no longer asks the branch helper, and against the downhill trigger as it was before the move fix (43u).                                                                                                                                                                                                                                                                                                  |
| 44f | No visit, no address, no storage    | **Held at the ceiling:** browsing the whole tree (every branch picked, every filter, the Root Bed paged to the end, the suggestions used) makes no Supabase call, no fetch, writes nothing to storage and changes neither the address nor the history. Archived private branches stay hidden in every reader and are never offered as a place to file or move.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 44g | The friend's reads at the ceiling   | **Measured, not judged.** The stress file ran green in db guards on 22 Dec 2026 (run 51135974167 on chronicle/tree-stress at 08220ee8, and again in run 51135969024), after failing as it must against a friends log blind to branches and against the trigger without the move fix. With 100 branches and 600 things, on CI's runner: the friend's card 703 to 844 ms, Feed 459 to 588 ms, friends log 476 to 556 ms; the owner's tree 10 to 11 ms, filings 3 ms, a whole copy 26 ms. Those three friend reads are the slow ones and I have no reading of the same 600 things with no branches, so how much of the half second is the branch walk is not known. Next step if it matters: time the same reads before anything is filed. Making them faster would mean changing the four readers, which is a production migration and Evan's yes. |

## 45. The Tree of Life by keyboard, in words, and on a phone (Wave 2, Part 2, 22 Dec 2026)

| #   | What                        | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 45a | Keyboard through the canopy | **Default taken:** the picture still takes no focus (TreeCanopy's own note: a second list announcing coordinates). The branch list is a WAI-ARIA tree with one tab stop: arrows, Home, End, type-ahead, Right and Left to open and close, Enter or Space to open in the inspector. The canopy rings the limb the keyboard is on, and the pot for the Root Bed. Evan's to change if he wants the picture itself to be a tab stop.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 45b | The outline view            | **Default taken:** a Picture / Outline switch. The outline drops the picture and says each branch's season and what is filed in words. It starts as the picture on every visit, because no tree module may keep anything in the browser (branchPrivacy.test.ts). Remembering the choice would need a site-wide setting outside the tree.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 45c | Find a branch               | **Default taken:** offered from 8 branches. It reads the name, keywords and synonyms; accents and case don't count. It shows the matches with the branches above them and dims the rest of the picture. Enter opens the best match (a name before a keyword) and puts the keyboard on it; Escape clears. The status line says a count, never a name. Kept in memory only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 45d | Seasons moving              | **Done:** leaves fade in and season colours ease over 0.8s. Reduce motion is the site's own `:root[data-motion='reduce']` rule, which motion.ts sets from the system setting and the site switch; treeMotion.test.ts keeps tree.css from outranking it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 45e | Touch at 320px              | **Done, and checked in the Browser pane at 320, 375, 820 and 1280** (`scripts/mobile-audit.js`, made to name an injected 16px button and a 600px child first). The sweep found one real fault: a 60-letter branch name three levels down made the list 568px wide in a 272px column, so the whole tree scrolled sideways. The boxes above the name now may shrink, and where a name's floor and the count cannot share a line the count goes under the name. Every button in the room is 44px on a phone or touch screen (Plant, Grow it and File were 34px), and each list row's open/close target is 32×42. The Root Bed's File bar is pinned above the site's bottom bar; pinned at `bottom: 0` it sat behind that bar, which only the screenshot showed. Screens are in `docs/2026-12-22-tree-keyboard-and-phone/`. Not reachable here: Firefox and Safari, and a real finger. |

## 46. Release day and the way back (Wave 2, Part 3, 22 Dec 2026)

The checklist is `docs/2026-12-22-chronicle-branches-release-and-rollback.md`. Nothing was applied,
merged or deployed in writing it. Production was read (catalogue and four counts) at 11:33 AM EST on
22 Dec 2026: all four migrations on, every Check B value as recorded, 0 branches made by anybody.

| #   | What                                   | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 46a | How the six PRs merge                  | **Evan's call.** #578's branch contains #564, #568, #571, #574 and #576 and merges into `main` cleanly, so merging #578 alone lands all six in one deploy and GitHub marks the rest merged. One at a time in the order #564, #568, #571, #574, #576, #578 is six deploys of the same end state. Neither changes what members see: `TREE_OPEN` keeps the tree out of the production bundle.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 46b | Turning the tree on                    | **Parked, its own yes.** One line (`TREE_OPEN` in `treeLink.ts`), in its own PR after everything else is merged, so that turning it off again is one revert and needs no SQL. A signed-in walk in production is Evan's: the tree needs a session.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 46c | The two rollback orders no guard keeps | **Documented and measured, not enforced.** 4A's rollback refuses while 4B's switch exists. Nothing refuses 4A's rollback while 4E is on (a restore then fails for members), and nothing refuses the move fix's rollback while the writers are on, which is the one that can show a private branch's contents: the rehearsal measures 1 branch left open inside a private one that way and 0 with the fix. A guard in each of those two ROLLBACK files would enforce it (the move fix's would refuse while `chronicle_branch_move` exists). Not added here: the four files are the ones db guards already proves byte for byte, and changing them is a decision.                                                                                                                                                 |
| 46d | Putting a part back after a rollback   | **Default taken:** a new migration with a new timestamp carrying the same SQL, with its own line in `applied.md5`. The rollback files leave `schema_migrations` alone, so the old rows stay as the record of what ran. The rehearsal shows all four go back on over members' rows and come out byte for byte the same.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 46e | The data-changing halves               | **Never on a general yes.** 4B's PART 2 closes every open branch; 4A's PART 2 unfiles everything and deletes every branch, which widens what friends see and cannot be undone. Neither is rehearsed. Each needs its own yes with the file's counts read first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 46f | A newer copy restored after a rollback | **Known, not closed.** With 4E rolled back, a file saved while it was on restores its things unfiled at their own sharing levels. Nothing about rolling back makes it worse than before 4E, but it is the one way a rollback can show something a private branch was hiding. The checklist says to warn before a restore on a rolled-back site.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 46g | The rehearsal's first run              | **Green**, db guards run 51135969024 on chronicle/release-readiness at 0534781f (22 Dec 2026). It failed twice first, as the step requires: out of order, 4A's rollback said "roll back Part 4B (chronicle_branch_set_private) before this"; and with a rollback that closes branches, "after no4b the friend is shown something different". Then the four rollbacks and four migrations over 4 branches, with the friend shown the same seven sightings throughout and neither hidden thing at any step.                                                                                                                                                                                                                                                                                                       |
| 46h | The section numbers met `main`'s       | **Settled on `chronicle/release-candidate`; pushing the same to the six drafts waits for Evan's yes.** These four sections were 35 to 38 on their branches. `main` reached its own 35 on 22 Dec 2026 (#561) and stood at 42 by 4:13 AM EST on 23 Dec, so every draft in the stack conflicts with it: in this file, and in `.github/workflows/db-guards.yml`, where both sides added steps in the same place. The later branch takes the next free numbers, which is what #561's did, so these became 43 to 46: 37 references in 27 files, every one a comment, and the four applied migrations changed in their header comments only (the md5 check passes). The other way round would renumber eight of `main`'s sections and whatever points at them. #564, #568, #571, #574, #576 and #578 were not touched. |

## 47. The Tree of Life's picture, v2 (24 Dec 2026)

The art direction is `VISUAL-SPEC-V2.md` in `G:\My Drive\AI Agents\Gemini\tree-of-life-v2-study\`
(the request named `tree-of-life-v2\`, which does not exist; the study folder holds the file). The
branch is `chronicle/tree-v2-art`, cut from `chronicle/release-candidate` (#598) at 1b36df48.
Nothing was applied, merged or deployed, and `main` and the six older drafts were not touched. The
tree is still development only: `TREE_OPEN` is unchanged and a production build has 0 chunks with
the tree in it. Stills are in `docs/2026-12-24-tree-v2-art/`.

| #   | What                                                  | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 47a | Summer is the theme's accent                          | **Default taken.** Every colour in the picture is mixed from the theme's own tokens, so it follows all of them, custom ones included. That makes summer whatever the accent is: on a red theme, summer leaves are red. A season is also said by how the limb bends, how many leaves it has and their shape, so it does not rest on colour. Evan's call if summer should be green on every theme; a fixed green would need its own contrast check against each.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 47b | Three hues the themes do not have                     | **Default taken.** Wood, autumn's amber and the pot's clay start from a fixed hue and are each mixed with a theme token (`TreeCanopy.test.tsx` refuses a bare hex and a mix of two hexes). The spec's separate dark and light ambers were not used: one amber mixed with `--text` reads on both.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 47c | Picking a branch steps the rest back                  | **Default taken, the spec's figure:** everything off the picked branch's line goes to 0.34. A search dims to 0.25 and is a separate thing. One line each in `tree.css` if Evan wants them stronger or weaker.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 47d | A bud on an empty branch                              | **Default taken, and not in the spec.** A branch with nothing filed, in spring or autumn, shows one bud at its tip. A new tree is nothing but such branches and was drawn as bare wood on the day it was planted, which read as winter. Summer already has its crown there and winter its own buds.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 47e | A tap picks the nearest limb                          | **Fixed here; found by a real tap at 320px.** Each limb had a 30px touch band of its own, and on a phone a young tree's limbs are about 20px long and leave one point, so the limb drawn last took every touch: a tap on the third branch of six opened the sixth. The picture now listens once and asks which bend is nearest the press, within 15 screen pixels. Checked with a tap on each of six limbs in Chrome and WebKit and a click in Firefox. Left as it is: on a 100-branch tree on a phone, twigs are closer together than a finger. The nearest still wins, and the list is the control that reaches every branch by name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 47f | The sway, and what it costs                           | **Default taken: on, in steps.** Leaves stir (never the wood, never in winter, never a branch showing only buds), and reduce motion stops it. An eased sway is a new picture every frame, and wherever something else on the page is already asking for frames the browser lays out and paints the tree for each. Measured in Chrome on this machine on 24 Dec 2026, as milliseconds of main thread per second at a 1280 window, where the site runs a per-frame loop of its own (floor about 90): 100 branches eased 621, in steps 310; twelve branches eased 391, in steps 185. At a phone's width, where nothing else forces frames: 40 to 56 against a floor of 7. Each step moves the farthest leaf under half a pixel at the widest the picture is drawn. Those figures were taken at about 175 frames a second; a 60Hz screen pays about a third. **Evan's call** whether that is acceptable for an effect nobody asked for by name. The cheaper options, none built: no sway past 24 branches; pause it while the picture is off screen; or off, with the seasons still said by shape. Not judged by a person's eye: whether the stepped sway looks as smooth as the eased one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 47g | The leaf fade-in kept a layer per leaf                | **Fixed here; it came from §45d, not from this part.** The fade filled forwards, and Chrome kept every leaf on a compositor layer of its own for as long as the page stayed open: 174 layers on 100 branches against 49 without. The fade ends where a leaf rests, so it now holds nothing. `treeMotion.test.ts` refuses a forwards fill anywhere in `tree.css`. Still there: about 25 layers the browser makes because swaying leaves overlap the limbs drawn after them. Drawing all leaves above all wood would remove them and changes the picture's order, so it is not done.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 47h | A small tree fills a third of the frame               | **Parked.** The layout is `canopy.ts`'s and this part did not change it: the keyboard ring and the stress tests rest on it. Fitting the frame to a young tree, or zooming to the picked branch, is a layout change with tests of its own. Evan's call whether it is wanted before the tree opens.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 47i | A cue for private and open branches                   | **Parked: it needs Evan's wording and a decision.** The spec rings a private branch ("Private · Kept in your tree"). Branches are private unless opened, so that ring would be on nearly every limb and mark nothing. Nothing is drawn; the list says Private in words, as before. If a cue is wanted it should mark the open ones.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 47j | Archived branches in the picture                      | **Parked, not built.** The spec's ghost bough and "Restore to canopy". An archived branch is not in the picture at all, as in v1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 47k | Planting, and the hint toward a branch                | **Part built here, the rest parked.** Built: while a thing in the Root Bed is under the pointer or has the keyboard, the picture draws a dotted line from the pot to the limb it would be filed on (the branch chosen for it, or else its suggestion), lights that limb, and shows a leaf of the thing's kind where it would land. And a branch that has just taken something is lit for a moment: 1.6 seconds, fading, or a still light for the same time under reduce motion. The dots do not move, because marching them repaints the picture every frame, which is the cost 47f is about. **Not built:** the spec's leaf flying from the list row to the limb, the flock when several are filed at once, and a leaf unfurling as it lands. The first two need the row's place and the picture's at once, and a still equivalent. The third needs every leaf wrapped in a group of its own, because a leaf's turn is its `transform` attribute and a CSS scale replaces it. **Evan's call** whether the line and the light are enough or the flying leaf is wanted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 47l | High contrast and forced colours                      | **Built, and checked in two browsers' emulation; not in Windows' own contrast themes.** A browser in this mode replaces the page's colours and leaves an SVG's as written: with it on, 19 of the picture's 24 painted parts were still the theme's greens and browns, on whatever background the person had asked for. `tree.css` now ends with one `forced-colors` block that redraws the picture in the person's own colours: wood, leaves and soil in the text colour, and whatever is picked, ringed, pointed at or just lit in the highlight colour. The washes behind the boughs, the glow and the grain are left out, being tints. The seasons still read, since none was ever said by colour alone (47a). The same block fills the picked row of the branch list, the pressed filter and the chosen kind under "Plant something": each was said by a border's colour or a tint, the mode removes both, and the picked branch looked like every other row. Checked in Chrome (Playwright's switch) and Firefox (its own "use my colours" preference), light and dark: 0 parts of the picture outside the person's colours with the block, 23 without it (counted with a line drawn, which is why it is more than 19). `TreeCanopy.test.tsx` asks the block to answer every paint in the sheet, so a shape added later with a colour of its own fails until it has an answer. **Not checked:** Windows' contrast themes themselves. In some the highlight colour is close to the text colour, which is why a picked limb is also told by a band wider than the limb. **Known, outside the tree:** the rest of the site has no `forced-colors` rule, so a pressed button anywhere else has the fault the tree's filter strip had. That is the site's to decide, not this branch's. |
| 47m | What was and was not reachable                        | **Checked in real browsers through Playwright:** installed Chrome, installed Firefox, and Playwright's WebKit build (not Safari). In each: the sway runs in steps, nothing animates under reduce motion and a leaf filed a moment ago is fully there at once, a 320px page does not scroll sideways, and a tap or click on each limb opens that branch. Firefox could not be given the system's reduce-motion setting by the harness, so it was given the site's own switch. The second part in the same three, each with and without reduce motion and Chrome again at 320px: the line appears on hover and on focus and goes when the pointer leaves, the light is on exactly the branches filed into and gone inside two seconds (a still light under reduce motion), and after every press in the Root Bed the keyboard's focus is on something. Forced colours in Chrome and Firefox only: Safari has no such mode. **Not reachable:** Safari itself, a real finger, Windows' contrast themes, and production with the tree on.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 47n | The tree was hidden in a production build, not absent | **Fixed here; it came with the candidate branch, and production never had it.** The room imported the tree outright and hid it behind `TREE_OPEN`. That folds the page out of a production build and keeps two things a bundler cannot drop: the picture's `memo(...)` components and `tree.css`. Every check so far had asked for the page's heading, "Your branches", which was in 0 chunks, while the Chronicle chunk held the picture's code and the Chronicle stylesheet was all of `tree.css`. The room now fetches the tree from inside the gate, so there is no path to it: the Chronicle chunk went from 131,396 to 122,129 bytes and the 6,971-byte stylesheet is gone. `treeGate.test.ts` refuses any import of a tree module from outside the tree, and the release checklist's check now asks for the page, the picture and the stylesheet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 47o | The tree's layout rules in the site's stylesheet      | **Known, left.** `index.css` holds about 5.6 kB of layout for the tree's room from Part 4D (36 class names), and `index.css` ships to everybody. Nothing uses them without the tree, and none is paint. Moving them into `tree.css` changes which sheet comes last, so it wants its own look at four widths. Evan's call whether that is worth doing before the tree opens.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 47p | Where the keyboard is after a press in the Root Bed   | **Fixed here; found by pressing File from the keyboard in a real browser. It came with the candidate branch (§45), not from this part.** Five presses in the Root Bed grey or remove the very button pressed, and the browser then puts the focus on the page itself, so a keyboard or screen-reader user was back at the top after each: File (which greys itself), "Maybe: a branch" and "Use the suggestions" (which remove themselves), and both answers to the question about a shared thing. Now "Maybe" hands the focus to its own row's list, "Use the suggestions" hands it to File, and File and both answers hand it to the panel's heading, with what is left to sort straight after it. Nobody who has already moved elsewhere while a filing was in flight is pulled back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
