# The four Chronicle readers, as they are before private branches

The rollback copy for the branch-aware reader patches (OPEN-DECISIONS §34). Each `.sql` file here
is `pg_get_functiondef` of one reader, byte for byte, so its md5 is the md5 of the function:

| Reader                   | md5                                | bytes  |
| ------------------------ | ---------------------------------- | ------ |
| `chronicle_friends_log`  | `7276a266d1bcf7cb6ccccdbc9b10c139` | 1,943  |
| `feed_recent`            | `2b4cfe33a631366d31700c80969d5492` | 12,895 |
| `get_member_chronicle`   | `3a8bb9d910481e5775ece8a4d06c8188` | 7,058  |
| `chronicle_sharing_mine` | `58f5b3931aaceccdfa0c2c0acd78558f` | 3,662  |

## How they were made, and what that does and does not prove

Not read from production. This machine has no read-only connector, and the read-write one is
ruled out even for reads, so the text was rebuilt instead. db guards run 49952714213, on the
never-merged branch `chronicle/ci-probe-readers` at `3eedf055`, built the schema from the 4 Nov
dump and then replayed every migration after it, in version order: 70 applied, none failed.

Every one of those 70 files is pinned to the statement production ran, by
`supabase/migrations/applied.md5` and `scripts/migration-md5.mjs`. So these four texts are
production's unless something changed a reader outside a migration. That is a claim, not a
measurement.

✅ **Confirmed against production on 16 Dec.** Yaxa read the four readers from production with the
read-only connector, and every md5 above is production's `md5(pg_get_functiondef)` exactly. The
`prosrc` md5s it read are pinned beside them in the `db guards` step that proves the draft:
`chronicle_friends_log` 377de6b6…, `chronicle_sharing_mine` 702f1932…, `feed_recent` 5fe92f63…,
`get_member_chronicle` ae31965d…. So these files are production's text, measured.

**On apply day, Check A reads them from production again** before anything is applied, because a
day is long enough for something to change. If any differs, stop: the patch anchors and this
rollback were taken from something else.

The same run also measured:

- every patch anchor in the prompt at its expected count: the friends log 1, the feed's
  own-sittings block 1, the card's time / top-five / "now" 3, the goals strip 1, the goal counts 1;
- the card calls `can_see_item` only for goals, never for an activity (OPEN-DECISIONS §34c);
- exactly these four public functions read `chronicle_activities` or `chronicle_goals` through
  `can_see_item` or `item_reaches_anyone`;
- every `chronicle_*` table has RLS on, no policy, and no grant to `anon` or `authenticated`.

## To roll back

Run each file as it is (`create or replace function`, no trailing semicolon needed through
`execute`), then drop `chronicle_branch_is_hidden` once nothing calls it.
