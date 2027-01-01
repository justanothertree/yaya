# Chronicle branches: release and rollback checklist

Written 22 Dec 2026 (Wave 2, Part 3). One page for the day the tree goes live, and for the day it
has to come back off. Every step that changes production or `main` needs Evan's yes, each on its
own. Nothing here was applied, merged or deployed in writing it.

**27 Dec 2026: Evan said yes to step 2, the candidate alone (#598)**, then to the tree's new picture
(#604) and its panel (#609) after it. "Where things stand" below is the record of 22 and 23 Dec, from
before that.

**30 Dec 2026: Evan said yes to step 5, the tree on in production.** What is left on this page for
that day is the deploy check, and the first resort under Rollback if it has to come off again.

## Where things stand

Read from production on 22 Dec 2026 at 11:33 AM EST (the catalogue and four counts, nothing else).
These are figures with a date on them: run Check B below rather than trusting this paragraph.

- **The database is done.** All four migrations are applied, in this order, on 22 Dec 2026 between
  5:27 and 5:31 AM EST, and every Check B value still matches.
- **No member has made a branch**: 0 branches, 0 open, 0 things filed. Production offers no tree
  yet, so nobody can.
- **Nothing is merged, and `main` has moved a long way since this was written.** #564, #568, #571,
  #574, #576 and #578 are open drafts, and #578's branch contains the other five. At 11:33 AM on
  22 Dec `main` and the live site were at `177d306` and #578 merged cleanly. By 4:13 AM EST on
  23 Dec both were at `277726e`, 38 commits on, and **every draft conflicts with it, in two files**:
  `docs/OPEN-DECISIONS.md`, where `main` took sections 35 to 42 while this stack was using 35 to 38,
  and `.github/workflows/db-guards.yml`, where both added steps in the same place. No source,
  migration or test file conflicts.
- **`chronicle/release-candidate` is this whole stack with `main` already brought in** (§72h): the
  six drafts and Wave 2, the stack's sections renumbered (69 to 72 now), both sides' workflow steps kept.
  It is a branch of its own. None of the six drafts was changed to make it. `main` will move again,
  so ask before merging anything:
  `git fetch origin main && git merge-tree --write-tree --name-only FETCH_HEAD origin/chronicle/release-candidate`
  prints the conflicting files, or nothing but a tree id when there are none.
- **The tree is off in production even after the merges.** `TREE_OPEN` in
  `src/chronicle/treeLink.ts` is `import.meta.env.DEV`, so a production build drops the tree. (Until
  30 Dec 2026, when it became `true`.)

| Migration                                          | Part     | PR   | Checks and rollback (in `docs/`)                 |
| -------------------------------------------------- | -------- | ---- | ------------------------------------------------ |
| `20261222102728_chronicle_branch_move_closes_down` | move fix | #578 | `2026-12-22-chronicle-branch-move-closes-down.*` |
| `20261222102935_chronicle_branch_writers`          | 4A       | #564 | `2026-12-21-chronicle-branch-writers.*`          |
| `20261222103006_chronicle_branch_set_private`      | 4B       | #568 | `2026-12-21-chronicle-branch-set-private.*`      |
| `20261222103111_chronicle_branches_travel`         | 4E       | #576 | `2026-12-22-chronicle-branches-travel.*`         |

Each has a `.checks.sql` (its own Check A and Check B) and a `.ROLLBACK.sql`. The two queries below
are those four pairs put together, so one read answers for the whole sequence.

## Check B: the post-flight, and the pre-flight for every merge

Read-only. Run it before the first merge, after the last, and before any rollback.

```sql
select jsonb_pretty(jsonb_build_object(
  'migrations', (select jsonb_agg(version || ' ' || name order by version)
      from supabase_migrations.schema_migrations where version >= '20261220'),
  'functions', (select jsonb_object_agg(p.proname, md5(pg_get_functiondef(p.oid))
        || ' anon=' || has_function_privilege('anon', p.oid, 'execute')
        || ' member=' || has_function_privilege('authenticated', p.oid, 'execute'))
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and p.proname in ('chronicle_branches_mine', 'chronicle_filed_mine', 'chronicle_terms_clean',
         'chronicle_branch_is_archived', 'chronicle_branch_save', 'chronicle_branch_move',
         'chronicle_branch_archive', 'chronicle_branch_drop', 'chronicle_file', 'chronicle_terms_ok',
         'chronicle_branch_private_sync', 'chronicle_branch_private_down',
         'chronicle_branch_is_hidden', 'chronicle_friends_log', 'chronicle_sharing_mine',
         'feed_recent', 'get_member_chronicle', 'chronicle_branch_set_private',
         'chronicle_export', 'chronicle_import')),
  'trigger_cols', (select jsonb_object_agg(t.tgname, array(select a.attname::text
        from unnest(t.tgattr::int2[]) k
        join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = k order by a.attname))
      from pg_trigger t
     where t.tgrelid = 'public.chronicle_branches'::regclass and not t.tgisinternal),
  'rls_on', (select relrowsecurity from pg_class where oid = 'public.chronicle_branches'::regclass),
  'policies', (select count(*) from pg_policy where polrelid = 'public.chronicle_branches'::regclass),
  'stray_grants', (select string_agg(r || ':' || pr, ',')
      from unnest(array['anon', 'authenticated']) r,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) pr
     where has_table_privilege(r, 'public.chronicle_branches', pr)),
  'branches', (select count(*) from public.chronicle_branches),
  'open_branches', (select count(*) from public.chronicle_branches where not private),
  'open_under_private', (select count(*) from public.chronicle_branches c
      join public.chronicle_branches p on p.id = c.parent_id
     where not c.private and public.chronicle_branch_is_hidden(p.id)),
  'filed', (select count(*) from public.chronicle_activities where branch_id is not null)
         + (select count(*) from public.chronicle_goals where branch_id is not null)
         + (select count(*) from public.chronicle_routines where branch_id is not null)
         + (select count(*) from public.chronicle_notes where branch_id is not null)
)) as check_b;
```

**Expect**, and stop if anything differs:

- `migrations`: `20261220065946 chronicle_branches_and_readers`, then the four in the table above.
  Since 27 Dec 2026 three more come after them (`20261227233733`, `20261227235711`,
  `20261227235735`: Snake names, colours, new reviews). None of them touches a branch.
- `functions`, md5 then who may call it. `anon=false` on all twenty.

  | Function                        | md5                                | member |
  | ------------------------------- | ---------------------------------- | ------ |
  | `chronicle_branch_archive`      | `7f5f1f95150a8809900f2099d6f369c8` | true   |
  | `chronicle_branch_drop`         | `777e1f6bf741f6c994adaf7c88687488` | true   |
  | `chronicle_branch_is_archived`  | `7d18c6b0ad00b599fd18e054ef3e30c4` | false  |
  | `chronicle_branch_is_hidden`    | `ab824061ccc56bad2cfee7a524c4bc80` | false  |
  | `chronicle_branch_move`         | `532a17fcd586bfd5f8d7c36218ef9bd7` | true   |
  | `chronicle_branch_private_down` | `593366600ec66a5a95c8c0d2e3af40bf` | false  |
  | `chronicle_branch_private_sync` | `322017e1ca98737140b96df97c41f747` | false  |
  | `chronicle_branch_save`         | `9fedbd1ef1a46343ddf50fe3aebe2372` | true   |
  | `chronicle_branch_set_private`  | `0ad74cd8c424e2956b6b8c959e5ec628` | true   |
  | `chronicle_branches_mine`       | `6202843b08d6d4689fe595db7e7c5c42` | true   |
  | `chronicle_export`              | `8c80155eaf8cd196cacf0be9bb0a33f4` | true   |
  | `chronicle_file`                | `24d09bbaafc1f03670dd387b85d11203` | true   |
  | `chronicle_filed_mine`          | `62bb08359fc18115c65e692cfbb2fbe5` | true   |
  | `chronicle_friends_log`         | `2b19f7c6f90260b119c640f318447255` | true   |
  | `chronicle_import`              | `05f104133f6ccd622662701c35ebf3a4` | true   |
  | `chronicle_sharing_mine`        | `d933d0c64d6aecdb80884d7008acfedb` | true   |
  | `chronicle_terms_clean`         | `2e17e1c1e72d367cdbef1ac58e3fb51e` | false  |
  | `chronicle_terms_ok`            | `e8574b2ec55f60e15fb87aef05b3ed13` | false  |
  | `feed_recent`                   | `cfa59aaed478322ec2b983f583fe341c` | true   |
  | `get_member_chronicle`          | `6639e3616423d2bc152e689f69f10631` | true   |

- `trigger_cols`: `{parent_id,private}` for both `chronicle_branches_private_down` and
  `chronicle_branches_private_sync`.
- `rls_on` true, `policies` 0, `stray_grants` null.
- `open_under_private` **0, now and always**. Anything else means a branch is open inside a private
  one: stop, and do not repair it without a yes (the repair writes to members' rows).
- `branches`, `open_branches`, `filed`: 0 until the tree is on. Afterwards they are members' own
  numbers and only `open_under_private` is a check.

## Check A: only before applying to a database that does not have them

Production already has all four, so this is for after a rollback, or a restored or branch database.
Read-only.

```sql
select jsonb_pretty(jsonb_build_object(
  'before_md5', (select jsonb_object_agg(p.proname, md5(pg_get_functiondef(p.oid)))
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and p.proname in ('chronicle_branch_is_hidden', 'chronicle_friends_log', 'chronicle_sharing_mine',
                         'feed_recent', 'get_member_chronicle', 'chronicle_export', 'chronicle_import')),
  'already_there', (select coalesce(jsonb_agg(p.proname order by p.proname), '[]'::jsonb)
      from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in ('chronicle_branches_mine', 'chronicle_filed_mine', 'chronicle_terms_clean',
                         'chronicle_branch_is_archived', 'chronicle_branch_save', 'chronicle_branch_move',
                         'chronicle_branch_archive', 'chronicle_branch_drop', 'chronicle_file',
                         'chronicle_branch_set_private')),
  'downhill_trigger_fires_on', (select array(select a.attname::text from unnest(t.tgattr::int2[]) k
        join pg_attribute a on a.attrelid = t.tgrelid and a.attnum = k order by a.attname)
      from pg_trigger t where t.tgrelid = 'public.chronicle_branches'::regclass
       and t.tgname = 'chronicle_branches_private_down'),
  'open_under_private', (select count(*) from public.chronicle_branches c
      join public.chronicle_branches p on p.id = c.parent_id
     where not c.private and public.chronicle_branch_is_hidden(p.id)),
  'branches', (select count(*) from public.chronicle_branches),
  'open_branches', (select count(*) from public.chronicle_branches where not private),
  'filed', (select count(*) from public.chronicle_activities where branch_id is not null)
         + (select count(*) from public.chronicle_goals where branch_id is not null)
         + (select count(*) from public.chronicle_routines where branch_id is not null)
         + (select count(*) from public.chronicle_notes where branch_id is not null)
)) as check_a;
```

**Expect:**

- `before_md5`: the five readers as in the Check B table (`chronicle_branch_is_hidden`,
  `chronicle_friends_log`, `chronicle_sharing_mine`, `feed_recent`, `get_member_chronicle`), with
  `chronicle_export` `9bb2b52fbccc5879ead3e617f101f627` and `chronicle_import`
  `e8b9c4d5cf0c62f9a45a3a584f2de66a`.
- `already_there`: `[]`.
- `downhill_trigger_fires_on`: `{private}`.
- `open_under_private`: 0. The move fix refuses to apply otherwise.
- `branches`, `open_branches`, `filed`: 0 on a first apply. **After a rollback they may be anything**:
  the rollbacks keep members' rows, and the rehearsal below applies all four again over them.

Apply order: move fix, 4A, 4B, 4E. Each migration's own guard refuses if its part of Check A does
not hold, and each has its own Check B in its `.checks.sql` for reading between steps.

On production today Check A answers `already_there` with all ten names and `{parent_id,private}`,
which is how it says "these are applied".

## Release day

Each numbered step is one yes.

1. **Pre-flight.** Run Check B. Run the deploy check (below) so the starting commit is written down.
2. **Merge.** Three ways, and each needs `main` brought in first, because every draft conflicts
   with it now (above):
   - **The candidate alone**, `chronicle/release-candidate`. It lands the six drafts and Wave 2 in
     one deploy, and GitHub then marks every PR whose head it contains as merged. Its conflicts are
     settled as of `c10871c`; its PR's checks say whether that still holds.
   - **#578 alone**, which lands the six without Wave 2 because its branch contains the other
     five. Bring `main` into it the way the candidate did (§72h) and run the gates and `db guards`
     on the result.
   - **One at a time** in the order #564, #568, #571, #574, #576, #578, each its own deploy and
     each needing `main` brought in.

   Merging runs no SQL: no workflow applies migrations, and the migration files are records of
   what already ran. `server/` and `supabase/functions/` are untouched, so neither the relay nor an
   edge function redeploys.

3. **After each deploy, the deploy check.** Until step 5, what members see does not change: the tree
   is not in the production bundle.
4. **Wave 2** (#584, #587 and #592), in that order, the same way. Nothing to do here if the
   candidate was what merged: it carries them.
5. **Turn the tree on.** ✅ Yes, 30 Dec 2026. Its own PR and its own yes: `TREE_OPEN` becomes `true` in
   `src/chronicle/treeLink.ts`. Before it: Check B again, and the open calls in OPEN-DECISIONS
   §69 to §72 read. After its deploy: the deploy check with the tree expected, then Check B once a
   member has made a branch (`open_under_private` must still be 0).
6. **What only Evan can check.** The tree in production needs a signed-in member: make a branch,
   file one thing, open the branch, and look from a friend's account. Firefox and Safari have not
   been tried (the Browser pane is Chromium).

### The deploy check

Did it deploy: the bundle names its commit.

```bash
git fetch -q origin main; want=$(git rev-parse origin/main | cut -c1-7)
live=$(for a in $(curl -s https://evancook.dev/ | grep -o '/assets/[^"]*\.js' | sort -u); do
  curl -s "https://evancook.dev$a"; done | grep -o 'VITE_APP_VERSION:"[0-9a-f]*"' | sort -u)
echo "main $want, live $live"
```

The two must name the same seven characters. Read the asset list from `index.html` every time: an
address kept from before the deploy answers 404, and a 404 reads as 0 for every string.

Is the tree in it, and is it still fetched only when it is opened: a string from each of its three
parts (the page, the picture, the stylesheet), beside one Chronicle always has. Scripts and
stylesheets both, each named by the file it is in.

```bash
S=https://evancook.dev; T=$(mktemp -d); curl -s $S/ -o $T/index.html
new=$(grep -o 'assets/[^"]*\.\(js\|css\)' $T/index.html | sort -u); first="$new"
while [ -n "$new" ]; do
  for a in $new; do curl -s "$S/$a" -o "$T/${a#assets/}"; done
  new=$(cat $T/*.js | grep -o 'assets/[A-Za-z0-9_.-]*\.\(js\|css\)' | sort -u | while read -r a; do
    [ -e "$T/${a#assets/}" ] || echo "$a"; done)
done
cd $T; for s in 'Your branches' 'tol-leaf' 'tree-sway' 'what you are doing'; do
  echo "$s: $(grep -lF "$s" *.js *.css | tr '\n' ' ')"; done
echo "files: $(ls *.js *.css | wc -l); the page opens with: $(echo "$first" | sed 's/assets.//' | tr '\n' ' ')"
```

With the tree on, the first three each name a `TreeOfLife-…` file and nothing else, and the fourth
names `Chronicle-…`. A tree string in the Chronicle file, or in one the page opens with, means
everybody downloads the tree whether they open it or not. With the tree off the first three name
nothing at all. The fourth must name a file both times, or the read itself is broken.

⚠️ It follows every file to the end, and has to. The tree's files are named only inside the
Chronicle file, which is itself fetched later, so the first version of this, which looked one step
out from `index.html`, would have answered 0 for a tree that was there.

One string is not enough, and for two days this asked for one. It looked for the page's heading in
the scripts, and a build that hides the tree instead of leaving it out answers 0 to that while the
picture's code and all of `tree.css` ship: which is what every build of the candidate branch did
until 24 Dec 2026 (OPEN-DECISIONS §73n). Production had it only between #598's deploy and #604's,
on 27 and 28 Dec 2026, and nothing there could open it. The same three strings against a local
`npm run build` are the check before merging.

## Rollback

Take the smallest step that stops the harm.

### First resort: turn the tree off (no SQL)

Revert the merge commit of step 5's pull request and deploy. The tree leaves the bundle; every branch and filing stays in the
database, and whatever is filed under a private branch stays hidden, because the readers that hide
it are not part of the tree's code. This undoes nothing a member made and can be redone at will.

### Second resort: the SQL, part by part

Each needs its own yes, and the tree must be off first: with the tree on and a writer gone, every
change in it answers "could not find the function".

Run only **PART 1** of each file, in one transaction, in this order, with Check B before the first.

| Step | File (`docs/`)                                              | What goes                         | What stays                                           |
| ---- | ----------------------------------------------------------- | --------------------------------- | ---------------------------------------------------- |
| 1    | `2026-12-22-chronicle-branches-travel.ROLLBACK.sql`         | branches in a copy and a restore  | every row. A file saved meanwhile still restores     |
| 2    | `2026-12-21-chronicle-branch-set-private.ROLLBACK.sql`      | the open/private switch           | every row. **An opened branch stays open**           |
| 3    | `2026-12-21-chronicle-branch-writers.ROLLBACK.sql`          | making, moving, filing, archiving | every branch and filing, and all four readers        |
| 4    | `2026-12-22-chronicle-branch-move-closes-down.ROLLBACK.sql` | the move fix                      | everything. Only worth doing after step 3, if at all |

After step 4, Check A's expectations hold again (apart from the three row counts).

**The order, and which parts of it are enforced:**

- **4B before 4A: enforced.** 4A's rollback refuses while the switch exists ("roll back Part 4B
  (chronicle_branch_set_private) before this").
- **4E before 4A: not enforced.** 4E's import calls a 4A function. Roll 4A back first and a restore
  fails when a member tries one.
- **The move fix after 4A, or not at all: not enforced, and it is the one that matters.** Rolled
  back alone with the writers on, moving an open branch that has an open branch inside it under a
  private one leaves the inner branch open: a member's private branch showing its contents to
  friends. The rehearsal measures exactly that (1 branch open inside a private one without the
  fix, 0 with it). The move fix then refuses to go back on until that row is repaired.

**What a rollback does not undo, and the two parts that are never run on a general yes:**

- A copy saved while 4E was on carries its branches. Restored after 4E is rolled back, the things
  in it come back **unfiled, at their own sharing levels**: what a private branch was hiding can
  show to friends. Say so before anybody restores a newer file onto a rolled-back site.
- 4B's **PART 2** closes every open branch (things stop showing; members' own choices change).
- 4A's **PART 2** unfiles everything and deletes every branch. It cannot be undone, and unfiling
  widens: anything shared at its own level that a branch was hiding starts showing again. The file
  has the two counts to read first.
- The rollback files leave `supabase_migrations.schema_migrations` alone, so the four rows stay.
  Putting a part back on later is a new migration with a new timestamp and its own line in
  `supabase/migrations/applied.md5`, never an edit to an applied file (OPEN-DECISIONS §72).

### What has been rehearsed

`supabase/tests/chronicle-branch-rollback-rehearsal.sql`, run by the `db guards` step "Run the
Chronicle branch rollback rehearsal" on a throwaway database built from the same migrations. Green
in run 51135969024 (chronicle/release-readiness at 0534781f, 22 Dec 2026):

- a member builds a tree through the real writers: two branches opened, two private, five things
  filed or left loose, a friend looking on;
- the four PART 1s run in the order above, then the four migrations go on again in their applied
  order, over the member's rows;
- after every step the member's branches and filings are the same rows, and the friend is shown the
  same things in the friends log, the Feed and the card;
- each rollback changes only what the table above says, the catalogue with all four off is what
  `20261220065946` left, and put on again every function and trigger is byte for byte what it was;
- it is made to fail twice first: with 4B's rollback left out (4A's refuses), and with a rollback
  that closes the branches a member opened (the rows and the friend's view both say so).

Not rehearsed: either PART 2, a rollback on production itself, and a rollback while a member is
mid-change (each rollback is one transaction, so a member's call lands before it or fails after).
