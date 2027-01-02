# RPC inventory — public schema

**There is no table in this file any more, and that is the point.**

The previous version opened by explaining that `supabase-rpcs.sql` had documented 17 functions of
which 11 no longer existed, out of a schema of 116 — 5% coverage, two thirds of it wrong — and
that a hand-maintained list of a surface this size would drift again. Then it listed 116 rows by
hand.

It drifted. Checked 2026-09-15 during a security sweep, four weeks after it was written:

- it claimed seven functions may be executed by `anon`. Two of those (`complete_member_signup`,
  `finalize_round_rpc`) had been revoked on 2026-09-04 by a migration in this same folder.
- three more had been added since (`get_demo_profile`, `get_public_profile`,
  `get_public_activity`) and were not in it.
- the schema had grown from 116 functions to 152.

So the list was wrong in both directions — naming functions anon cannot call, and missing ones it
can. A standing check that is wrong is worse than no standing check, because somebody trusts it.

**What replaces it: the questions, and how to ask them.** Every heading below is a rule that should
hold, with the query that proves it. Run them; do not trust a copy of their output, including the
dated one at the bottom of this file.

---

## Who may execute what

```sql
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as definer,
       has_function_privilege('anon', p.oid, 'execute')          as anon,
       has_function_privilege('authenticated', p.oid, 'execute') as member
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f'
order by anon desc, p.proname;
```

## Rule 1 — the anon surface is small and every entry is deliberate

```sql
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f'
  and has_function_privilege('anon', p.oid, 'execute')
order by 1;
```

Each one exists because somebody who is not signed in genuinely needs it:

| function                 | why anon                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `circuit_public`         | the public board. Filtered to `visibility = 'public'` inside the function.                                                                                               |
| `get_demo_profile`       | one profile anybody may look at. Takes no argument, so nothing can be pointed at.                                                                                        |
| `get_public_profile`     | a page its owner published. Requires `public_page` on that row.                                                                                                          |
| `get_public_activity`    | the same, for activity. Requires `public_page` **and** `activity_visibility = 'public'`.                                                                                 |
| `get_invite_by_token`    | you read an invite before you have an account. Needs the uuid already.                                                                                                   |
| `submit_score`           | a stranger finishes a game of Snake. Bounded and rate limited.                                                                                                           |
| `submit_contact_message` | a visitor uses the contact form. Validated and rate limited.                                                                                                             |
| `is_admin`               | called inside policies, so anon needs execute for `public`-tier rows to resolve. Returns **false** for a stranger — verified 2026-09-15.                                 |
| `lab_catalog`            | a signed-out visitor opening the Lab. Guests get flags only; totals and votes are for a member. A hidden toy reaches anybody but the admin as its id and `hidden: true`. |

⚠️ **The standing rule is "don't grant what cannot be used."** Four functions were revoked on
2026-09-04 that already refused anon on their own first line, precisely so this list stays short
enough to read in one go. Two more were revoked on 2026-09-15 (`set_my_public_page`,
`get_my_public_page`) for the same reason.

⚠️ **`revoke ... from public` is NOT enough in this project.** It was assumed that `anon` inherits
through `PUBLIC`; it does not — `anon` holds execute directly, so a revoke aimed at `PUBLIC` leaves
it untouched. This was found by probing the live site, not by reading the SQL, which had looked
correct. Always `revoke all ... from public, anon` and then verify with the query above.

## Rule 2 — no SECURITY DEFINER resolves names through the caller's path

Expect zero rows. A definer without a pinned `search_path` is the classic privilege-escalation
shape.

```sql
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and not exists (select 1 from unnest(coalesce(p.proconfig, array[]::text[])) c
                  where c like 'search_path=%')
order by 1;
```

## Rule 3 — nothing named for your own row takes a target

Expect zero rows. These are safe because they read `auth.uid()` and accept no target; this is the
check that notices the day one grows a parameter.

```sql
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and (p.proname like 'set_my_%' or p.proname like 'update_my_%' or p.proname like 'get_my_%')
  and pg_get_function_identity_arguments(p.oid) ilike '%user%'
order by 1;
```

## Rule 4 — no table is readable without RLS

Expect zero rows. RLS **on** with zero policies is deny-all and is the deliberate shape for tables
reached only through definer RPCs (`profile_blocks`, `profile_notes`, `member_library`). RLS
**off** with a grant is the hole.

```sql
select n.nspname, c.relname,
       has_table_privilege('anon', c.oid, 'select')          as anon,
       has_table_privilege('authenticated', c.oid, 'select') as member
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r' and n.nspname in ('public','finance')
  and not c.relrowsecurity
  and (has_table_privilege('anon', c.oid, 'select')
    or has_table_privilege('authenticated', c.oid, 'select'));
```

## Rule 6 — no local store accepts what the account will refuse

The client caps what it keeps, and the server caps what it stores. If the LOCAL cap is looser,
somebody is told "Kept" about something the account will never hold: `put` in
`src/library/cloud.ts` discards a refusal on purpose — it is not a crash, and the item is still
exactly where it was — so the local ceiling is the only thing that can prevent the lie.

This was wrong in three of the four synced kinds on 2026-09-27. The gallery allowed 200KB against
the server's 128KB; minions and songs had no per-item ceiling at all.

```sql
-- what the server actually enforces, for the constant in src/library/kept.ts to be checked against
select conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.member_library'::regclass
order by conname;

-- and the caps the RPC applies, which the table constraints do not cover
select pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'library_put';
```

What the answers have to agree with, in the client:

| what                           | server                                                | where the client's copy lives                          |
| ------------------------------ | ----------------------------------------------------- | ------------------------------------------------------ |
| bytes per item                 | `octet_length(body::text) <= 131072`                  | `ACCOUNT_ITEM_BYTES` in `src/library/kept.ts`          |
| name length                    | truncated to 80                                       | every store slices to 40 or 60, so it is never reached |
| kinds                          | six, in both the check constraint and the RPC         | `KINDS` in `src/library/cloud.ts`                      |
| a replacement is not a new row | `not (kind = p_kind and lower(name) = lower(v_name))` | every store replaces by lowercased name                |
| the whole library              | 400 items, 20MB                                       | local caps are all smaller, so they bind first         |

**Measure bytes in the server's unit.** `octet_length` counts UTF-8 bytes; `JSON.stringify(x).length`
counts UTF-16 code units. A name with an emoji measures smaller in the client than on the server,
so a ceiling set to exactly the right number still leaks if it is measured in the wrong one —
`bodyBytes` in `kept.ts` is the one that counts properly.

**And of the text the database writes, not the text the browser sent.** `body` is jsonb, and
`body::text` is jsonb's own rendering: a space after every comma and colon outside a string, and
a number like `1e-7` written out in full. A packed drawing is thousands of comma-separated
numbers, so the account counted about a quarter more than the browser's compact JSON did, and
pictures the Paint room had called kept were refused on every load (found live, 9 Dec 2026).
`bodyBytes` counts the database's text now. `supabase/tests/library-body-bytes.json` holds bodies
with the sizes a real Postgres gave them; `kept.test.ts` asks `bodyBytes` about that file and
`supabase/tests/library-body-bytes.sql` asks CI's database, so the two cannot drift apart
unnoticed.

---

## Rule 5 — one member cannot read another

The full version is `docs/2026-09-15-member-to-member-sweep.sql`, which simulates a session. The
short form: as a signed-in member, `public.profiles` returns **exactly one row — your own**.
Members never read each other's rows directly; every cross-member read goes through a definer RPC
that consults `can_see`.

---

## Notes worth carrying

- **`snake_display_name(p_user uuid)` takes a raw uuid and applies no visibility check.** Fine as
  used, but it is what turns a leaked `user_id` into a member's name — which is why
  `player_registry.user_id` is excluded from that table's SELECT grant, and why no anon payload
  contains a user id. Checked on `get_public_profile` 2026-09-15: it returns none.
- **`get_allocations` / `get_executed_trades` are called through a VARIABLE**
  (`sb.rpc(fn, { uid })`) with paging past PostgREST's 1000-row cap. A grep for
  `rpc('get_allocations')` finds nothing and they look dead. They are not.
- `insert_allocation` exists in two overloads; both are `invoker`, so RLS applies normally.
- **`admin_tax_status()`** reads `finance.holding_periods()`, which is revoked from `anon` AND
  `authenticated` — reachable only through this definer wrapper, and only after `is_admin()`.
- **`get_member_activity` no longer raises on a null session** (2026-09-15). That line was
  redundant rather than load-bearing — the GRANT is the gate, and `can_see` returns true for
  exactly one tier when nobody is signed in. It lets `get_public_activity` delegate instead of
  duplicating sixty lines of points arithmetic.

---

## Snapshot

Counts only, deliberately — a list would rot the way the last one did. ⚠️ **And counts rot too,
just slower**: taken on 2026-09-15 and read again on 2026-10-15, the first three had moved by
about fifty while every rule row was still exactly where it was put. So the table is generated
now rather than kept, and what follows is output, not a record.

```sql
with f as (
  select p.oid, p.proname, p.prosecdef, p.proconfig,
         pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'   -- ⚠️ or pg_get_functiondef raises on array_agg
)
select 'functions in public' as measure, count(*)::text as n from f
union all select 'SECURITY DEFINER', count(*)::text from f where prosecdef
union all select 'executable by authenticated', count(*)::text from f
  where has_function_privilege('authenticated', oid, 'execute')
union all select 'executable by anon', count(*)::text from f
  where has_function_privilege('anon', oid, 'execute')
union all select 'definers without a pinned search_path', count(*)::text from f
  where prosecdef and not exists (
    select 1 from unnest(coalesce(proconfig,'{}')) c where c like 'search_path=%')
union all select 'tables readable with RLS off', count(*)::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where c.relkind='r' and n.nspname in ('public','finance') and not c.relrowsecurity
   and (has_table_privilege('anon', c.oid,'select')
     or has_table_privilege('authenticated', c.oid,'select'))
-- ⚠️ the same predicate as Rule 3, not "any uuid or text argument". Asked the loose way this
-- reported 3 where the rule reports 0: set_my_display_name(p_name text) is not a target.
union all select 'set_my_* / get_my_* taking a target', count(*)::text from f
  where (proname like 'set\_my\_%' or proname like 'update\_my\_%' or proname like 'get\_my\_%')
    and args ilike '%user%';
```

Run on 2026-10-15, after eight chronicle migrations, and again on 2027-01-01:

|                                         | 15 Sep | 15 Oct  | 1 Jan 2027 |
| --------------------------------------- | ------ | ------- | ---------- |
| functions in `public`                   | 152    | **202** | **370**    |
| `SECURITY DEFINER`                      | 144    | **194** | **345**    |
| executable by `authenticated`           | 142    | **190** | **294**    |
| executable by `anon`                    | 8      | 8       | **9**      |
| definers without a pinned `search_path` | 0      | 0       | 0          |
| tables readable with RLS off            | 0      | 0       | 0          |
| `set_my_*` / `get_my_*` taking a target | 0      | 0       | 0          |

On 1 Jan 2027 the nine functions `anon` may execute are the nine named in Rule 1. The 15 Oct
snapshot says 8 because `lab_catalog` was granted after it, in November.

And the house pattern itself, which had no query here and now does — every table reached only
through definer RPCs should be RLS on, **zero** policies, **zero** grants:

```sql
select c.relname, c.relrowsecurity as rls_on,
       (select count(*) from pg_policy p where p.polrelid = c.oid) as policies,
       (select count(*) from information_schema.role_table_grants g
         where g.table_schema='public' and g.table_name=c.relname
           and g.grantee in ('anon','authenticated')) as grants
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname='public' and c.relkind='r'
  and c.relname in ('profile_blocks','profile_notes','member_library',
                    'chronicle_activities','chronicle_entries','chronicle_goals',
                    'chronicle_plans','chronicle_routines')
order by c.relname;
```

On 2026-10-15 all five chronicle tables and `member_library` read `true, 0, 0`, and
`profile_blocks` and `profile_notes` read `true, 0, 13`. On **2026-10-16 all eight read
`true, 0, 0`** — migration `profile_blocks_and_notes_deny_all_grants`, reasoning in
`docs/2026-10-16-two-tables-join-the-house-pattern.sql`. CLAUDE.md §3's sentence naming all three
as the house pattern is now true of all three.

⚠️ **The 13 were never granted by anybody — they are the schema's default ACL**, which hands
`arwdDxtm` to `anon` and `authenticated` on every table created in `public`:

```sql
select pg_get_userbyid(d.defaclrole) as granted_by, d.defaclacl::text as acl
from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace
where n.nspname = 'public' and d.defaclobjtype = 'r';
```

So this is a correction rather than a fix: the **next** table added to `public` arrives with the
same 13, and the house pattern has to be re-asserted by hand each time. Section 4b of the
member-to-member sweep is the line that notices.

⚠️ **AND THE REASON THE GRANT LOOKED HARMLESS WAS WRONG ABOUT ONE PRIVILEGE.** The argument for
leaving it — zero policies is deny-all, so the grant is inert — was tested by asking as `anon` and
reading zero rows, which is a check on SELECT. It does not hold for all seven. Measured on a
scratch table with RLS on, zero policies and three rows, granted what `anon` held here:

| privilege  | what RLS did                                          |
| ---------- | ----------------------------------------------------- |
| `INSERT`   | refused — new row violates row-level security         |
| `DELETE`   | allowed, affected **0 rows** — grant achieved nothing |
| `TRUNCATE` | **SUCCEEDED, table emptied — RLS never applied**      |

There is no TRUNCATE policy type, so a TRUNCATE grant is not neutralised by a deny-all table.
This was not exploitable — PostgREST has no verb that emits TRUNCATE, so the barrier was the
API's surface rather than a privilege check — but it is not what a reviewer would have assumed
was doing the work. **When reasoning that RLS makes a grant inert, ask it per privilege.**

The standing version of the question, which needs no list kept up to date — every row is a table
whose grant is inert only for as long as it has no policy:

```sql
select c.relname,
  (select count(*) from information_schema.role_table_grants g
    where g.table_schema='public' and g.table_name=c.relname and g.grantee='anon') as anon,
  (select count(*) from information_schema.role_table_grants g
    where g.table_schema='public' and g.table_name=c.relname and g.grantee='authenticated') as authed,
  has_table_privilege('anon', c.oid, 'truncate') as anon_truncate
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname='public' and c.relkind='r' and c.relrowsecurity
  and (select count(*) from pg_policy p where p.polrelid = c.oid) = 0
  and (select count(*) from information_schema.role_table_grants g
        where g.table_schema='public' and g.table_name=c.relname
          and g.grantee in ('anon','authenticated')) > 0
order by c.relname;
```

On 2026-10-16 that returns three rows: `invites` (authenticated only, recorded as deliberate in
`docs/2026-09-15-public-activity-and-unused-grants.sql`), and `profile_rooms` and
`profile_room_invites`, both of which still hold `anon` TRUNCATE. Named rather than changed.

## The same two questions, with MAINTAIN in the answer

`information_schema.role_table_grants`, which the counts above go through, lists seven privileges
and leaves out MAINTAIN, the eighth, which Postgres 17 added. A table that holds only that reads as
zero grants there. `aclexplode` reads the grants themselves. Both of these are read-only.

**The defaults stored for a new table, sequence or function**, whoever creates it. Look first for a
`(database-wide)` row: a revoke in one schema cannot take that back.

⚠️ **No function row does not mean a new function starts closed.** Postgres gives PUBLIC, and so
`anon`, EXECUTE on every new function in every schema. That is built in, not stored in this table, so
it is not in the answer. Only `(database-wide)` function rows that leave PUBLIC out take it away. Ask
the function itself, with the `has_function_privilege` queries above. They ask about `public`, so
change the schema for `finance`.

```sql
select pg_get_userbyid(d.defaclrole) as created_by,
       coalesce(n.nspname, '(database-wide)') as schema,
       d.defaclobjtype as kind,   -- r tables and views, S sequences, f functions
                                  -- (PUBLIC's EXECUTE on every new function is not a row here)
       case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee)::text end as who,
       string_agg(x.privilege_type, ',' order by x.privilege_type) as privileges
from pg_default_acl d
left join pg_namespace n on n.oid = d.defaclnamespace
cross join lateral aclexplode(d.defaclacl) x
where d.defaclnamespace = 0 or n.nspname in ('public','finance')
group by 1, 2, 3, 4
order by 2, 1, 3, 4;
```

On 2027-01-01 a table `postgres` creates in `public` starts with SELECT, INSERT, UPDATE, DELETE and
MAINTAIN for both `anon` and `authenticated`, and a sequence with all three of its privileges for
both. So the `arwdDxtm` above is the older answer for `postgres`: TRUNCATE, TRIGGER and REFERENCES
came out on 27 Oct 2026.

**What is still granted on a table no policy opens.** RLS on, zero policies, and a client role
holding something anyway. It takes in `finance`, which the query above this section does not.

```sql
select n.nspname as schema, c.relname,
       case when x.grantee = 0 then 'PUBLIC' else pg_get_userbyid(x.grantee)::text end as who,
       string_agg(x.privilege_type, ',' order by x.privilege_type) as privileges
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(c.relacl) x
where n.nspname in ('public','finance') and c.relkind in ('r','p') and c.relrowsecurity
  and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
  and (x.grantee = 0 or pg_get_userbyid(x.grantee) in ('anon','authenticated'))
group by 1, 2, 3
order by 1, 2, 3;
```

On 2027-01-01 that is six tables: `invites`, `profile_rooms` and `profile_room_invites` in `public`,
and `cost_basis_overrides`, `price_history` and `symbol_designations` in `finance`. Named rather
than changed.

**Before the database:** `scripts/new-tables-name-their-grants.test.mjs` reads the files. It fails
`npm run test` on a migration or a draft that creates a table or view in either schema and never
revokes the default, or leaves a table's row security off (OPEN-DECISIONS §111).
