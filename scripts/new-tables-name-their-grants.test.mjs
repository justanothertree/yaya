import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DUMPS, MIGRATIONS, migrationFiles } from './migration-md5.mjs'
import { grantFaults, newRelations } from './table-grants.mjs'

/**
 * Every migration and every SQL draft in docs/ that creates a table or view says who may use it.
 * The rule and its reasons are in table-grants.mjs. This runs with `npm run test`, so a forgotten
 * revoke is refused before the push, on a machine with no database. supabase/tests is not read: a
 * table made there is a probe, and is rolled back with the test.
 *
 * ⚠️ DOCS ARE ASKED FROM 15 Sep 2026, when "RLS on, no grants" was written down as the pattern for
 * member data. Four files older than that fail it, and rightly: the 4 Nov dump still shows what they
 * left behind, `anon` holding five verbs on `circuit_ratings` and the pools tables among it. They
 * ran long ago, and editing them now would change nothing. A file with no date in its path is the
 * archive from before that (docs/supabase-rpcs.sql), and is not asked. Every migration is.
 */

const DOCS = join(MIGRATIONS, '..', '..', 'docs')
const ASKED_FROM = '2026-09-15'

const TABLE = 'create table public.t (id int);'
const RLS = 'alter table public.t enable row level security;'
const RLS_OFF = 'alter table public.t disable row level security;'
const REVOKE = 'revoke all on table public.t from public, anon, authenticated;'
const sql = (...lines) => lines.join('\n')

describe('a file that says who may use its table', () => {
  it('passes in the shape the migrations use', () => {
    expect(grantFaults(sql(TABLE, RLS, REVOKE))).toEqual([])
  })

  it('passes with a grant after the revoke, which is how a table is opened on purpose', () => {
    expect(grantFaults(sql(TABLE, RLS, REVOKE, 'grant select on public.t to anon;'))).toEqual([])
  })

  it('passes without naming PUBLIC, which holds nothing on a new table', () => {
    expect(
      grantFaults(sql(TABLE, RLS, 'revoke all on public.t from anon, authenticated;')),
    ).toEqual([])
  })

  it('passes when one revoke covers several tables, or two share one table', () => {
    const two = sql(TABLE, 'create table public.u (id int);', RLS, RLS.replace('.t ', '.u '))
    expect(
      grantFaults(sql(two, 'revoke all on table public.t,\n  public.u from anon, authenticated;')),
    ).toEqual([])
    expect(
      grantFaults(
        sql(TABLE, RLS, 'revoke all on public.t from anon;', 'revoke all on t from authenticated;'),
      ),
    ).toEqual([])
  })

  it('passes when row security went off and came back on', () => {
    expect(grantFaults(sql(TABLE, RLS, RLS_OFF, REVOKE, RLS))).toEqual([])
  })

  it('reads the spellings of one name as one name', () => {
    const text = sql(
      'CREATE UNLOGGED TABLE IF NOT EXISTS t (id int);',
      'ALTER TABLE ONLY "public"."t" ENABLE ROW LEVEL SECURITY;',
      'REVOKE ALL PRIVILEGES ON Public.T FROM "anon", "authenticated" CASCADE;',
    )
    expect(newRelations(text)).toEqual(['public.t'])
    expect(grantFaults(text)).toEqual([])
  })
})

describe('a file that leaves it unsaid', () => {
  /* each says which role is left holding the default, so the message names the gap */
  const BOTH = [expect.stringMatching(/^public\.t never says what anon and authenticated may do/)]
  const OTHER = sql(TABLE, RLS, REVOKE).replaceAll('public.t', 'public.u')

  it.each([
    ['says nothing at all', ''],
    ['only grants, which takes nothing away', 'grant select on public.t to authenticated;'],
    ['revokes from PUBLIC alone', 'revoke all on public.t from public;'],
    [
      'lists the verbs, which is how MAINTAIN was left behind',
      'revoke select, insert, update, delete on public.t from anon, authenticated;',
    ],
    ['has the revoke in a line comment', `-- ${REVOKE}`],
    ['has it in a block comment', `/* so:\n${REVOKE} */`],
    ['has it in a string', `comment on table public.t is 'it''s shut: ${REVOKE}';`],
    [
      'has it in a function body, which does not run here',
      `create function public.f() returns void language sql as $f$ ${REVOKE} $f$;`,
    ],
    [
      'revokes something else',
      'revoke all on sequence public.t_id_seq from anon, authenticated; revoke all on public.t2 from anon, authenticated;',
    ],
    [
      'revokes by execute, which is not read, so the plain line is still needed',
      `do $$ begin execute '${REVOKE}'; end $$;`,
    ],
  ])('is named when it %s', (_what, line) => {
    expect(grantFaults(sql(TABLE, RLS, line))).toEqual(BOTH)
  })

  it('is named when the revoke came before the create', () => {
    expect(grantFaults(sql(REVOKE, 'drop table public.t;', TABLE, RLS))).toEqual(BOTH)
  })

  it('is named with the one role it forgot', () => {
    expect(grantFaults(sql(TABLE, RLS, REVOKE.replace(', authenticated', '')))).toEqual([
      expect.stringMatching(/^public\.t never says what authenticated may do/),
    ])
    expect(grantFaults(sql(TABLE, RLS, REVOKE.replace(' anon,', '')))).toEqual([
      expect.stringMatching(/^public\.t never says what anon may do/),
    ])
  })

  it.each([
    ['was never turned on', sql(TABLE, REVOKE)],
    ['is on only in a comment', sql(TABLE, REVOKE, `-- ${RLS}`)],
    ['was turned on for the table this one replaces', sql(RLS, 'drop table t;', TABLE, REVOKE)],
    ['was turned on for the other table in the file', sql(`${TABLE} ${REVOKE}`, OTHER)],
    ['was only ever turned off', sql(TABLE, REVOKE, RLS_OFF)],
    ['was turned off again', sql(TABLE, RLS, REVOKE, RLS_OFF)],
  ])('is named when row security %s', (_what, text) => {
    expect(grantFaults(text)).toEqual([expect.stringMatching(/^public\.t has row security off/)])
  })

  it('is named in finance too, and for anon there as well, on purpose', () => {
    expect(grantFaults('create table finance.t (id int);')).toHaveLength(2)
    const members = [TABLE, RLS, 'revoke all on public.t from authenticated;']
    expect(grantFaults(sql(...members).replaceAll('public.t', 'finance.t'))).toEqual([
      expect.stringMatching(/^finance\.t never says what anon may do/),
    ])
  })

  it.each([
    ['do $go$\nbegin\n  ', '\nend\n$go$;'],
    ['do language plpgsql $$ begin ', ' end $$;'],
    ["do language 'plpgsql' $$ begin ", ' end $$;'],
    ['do language "plpgsql" $$ begin ', ' end $$;'],
    [
      'do -- why it has to run once, at the length a comment here tends to be\n/* and */ $$ begin ',
      ' end $$;',
    ],
  ])('is named inside a DO block, which does run: %j', (open, close) => {
    expect(grantFaults(open + TABLE + close)).toHaveLength(2)
  })

  it('is not hidden by a quote that closes nothing', () => {
    expect(grantFaults(sql("select E'it\\'s';", TABLE, "select 'x';"))).toHaveLength(2)
    expect(grantFaults(sql('select 1 as "it\'s";', TABLE, "select 'x';"))).toHaveLength(2)
  })
})

describe('views and foreign tables', () => {
  const VIEW = 'create or replace view public.v as select 1 as one;'

  it('are asked for the revoke, and not for row security, which they do not have', () => {
    const one = [expect.stringMatching(/^public\.v never says/)]
    /* `or replace` is no excuse: nothing in the file shows the view was there to keep its grants */
    expect(grantFaults(VIEW)).toEqual(one)
    expect(grantFaults('create view public.v as select 1;')).toEqual(one)
    expect(grantFaults('create materialized view public.v as select 1;')).toEqual(one)
    expect(grantFaults('create foreign table public.v (id int) server s;')).toEqual(one)
    expect(grantFaults(sql(VIEW, 'revoke all on public.v from anon, authenticated;'))).toEqual([])
  })
})

describe('what is not a new table', () => {
  it.each([
    ['a temp table', 'create temp table t (id int); create temporary table u (id int);'],
    ['another schema', 'create table yaya_backup.t (id int);'],
    ['a create in a comment', `-- ${TABLE}\n/* ${TABLE} */`],
    ['a create in a string', `select '${TABLE}';`],
    [
      'a create in a function body',
      `create function public.f() returns void as $$ ${TABLE} $$ language sql;`,
    ],
    [
      'a create in a function body, under a comment that ends in "do"',
      `create function public.f() returns void language sql as -- what to do\n$$ ${TABLE} $$;`,
    ],
  ])('%s', (_what, text) => {
    expect(newRelations(text)).toEqual([])
    expect(grantFaults(text)).toEqual([])
  })
})

describe('every migration and draft', () => {
  const read = (dir) => (name) => ({ name, text: readFileSync(join(dir, name), 'utf8') })
  /* not the schema dump, which was never a migration */
  const migrations = migrationFiles()
    .filter((f) => !DUMPS.has(f.slice(0, 14)))
    .map(read(MIGRATIONS))
  const docs = readdirSync(DOCS, { recursive: true })
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.sql'))
    .sort()
  const dateOf = (path) => /20\d\d-\d\d-\d\d/.exec(path)?.[0]
  const asked = docs.filter((f) => dateOf(f) >= ASKED_FROM).map(read(DOCS))

  it('says who may use each table it creates', () => {
    const faults = [...migrations, ...asked].flatMap(({ name, text }) =>
      grantFaults(text).map((why) => `${name}: ${why}`),
    )
    expect(faults).toEqual([])
  })

  /* the pass above is a zero. These are what it was a zero of, and each half is counted, so neither
     can stop being read without saying so. */
  it.each([
    ['the migrations', migrations, 26],
    ['the SQL in docs', asked, 19],
  ])('read the tables in %s, and would have named each one', (_half, files, atLeast) => {
    const created = files.filter((f) => newRelations(f.text).length)
    expect(created.flatMap((f) => newRelations(f.text)).length).toBeGreaterThanOrEqual(atLeast)
    for (const { name, text } of created)
      expect([name, grantFaults(text.replace(/revoke\s+all/gi, 'select')).length]).toEqual([
        name,
        newRelations(text).length,
      ])
  })

  /* no date, or last year's typed by habit in January, would pass a draft over without a word */
  it('asks every draft, whatever its date says', () => {
    const drafts = docs.filter((f) => f.endsWith('.DRAFT.sql'))
    expect(drafts.length).toBeGreaterThan(0)
    expect(drafts.filter((f) => !(dateOf(f) >= ASKED_FROM))).toEqual([])
  })
})
