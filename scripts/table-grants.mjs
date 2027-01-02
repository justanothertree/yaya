/**
 * Does a SQL file that creates a table or view in `public` or `finance` say who may use it?
 *
 * A new table there starts with grants nobody wrote: the schema's default ACL hands them to
 * `anon` and `authenticated` in public, and to `authenticated` in finance. So "nobody" has to be
 * written down, and a file that forgot looks exactly like one that meant it. A view is worse,
 * because it can read past row security as its owner.
 *
 * So after the create, the same file must `revoke all on <name>` from both roles, and for a table
 * turn row security on and leave it on. Any `grant` beside that is then a choice somebody wrote.
 * Three choices in that:
 *   - PUBLIC is not asked for. Postgres gives it nothing on a new table.
 *   - `anon` is asked for in finance on purpose, though the default there gives it nothing. One
 *     line is then right in both schemas, and stays right if that default ever widens.
 *   - `create or replace view` is asked too, though a view that was already there keeps its grants.
 *     The file cannot show that it was there, and a new one starts open.
 *
 * Text in, faults out: no files and no database. new-tables-name-their-grants.test.mjs asks it
 * about every migration and draft.
 *
 * ⚠️ IT READS SQL, IT DOES NOT RUN IT. A table made by `execute '…'`, by `select … into` or by
 * `alter table … set schema` is not seen, and nor is a new sequence. A revoke made by `execute` is
 * not seen either, nor row security turned on by it, so a file that does it that way still needs the
 * plain line. docs/rpc-inventory.md asks the database itself: Rule 4 for a table with row security
 * off, and the queries at its end for the grants. None of them lists a view.
 */

const SCHEMAS = ['public', 'finance']
const CLIENT_ROLES = ['anon', 'authenticated']

const PART = '(?:"[^"]+"|[a-z_][\\w$]*)'
const NAME = `${PART}(?:\\.${PART})?`
const KINDS = 'or\\s+replace|global|local|temp|temporary|unlogged|recursive|materialized|foreign'

const CREATE = new RegExp(
  `\\bcreate\\s+((?:(?:${KINDS})\\s+)*)(table|view)\\s+(?:if\\s+not\\s+exists\\s+)?(${NAME})`,
  'gi',
)
const REVOKE = /\brevoke\s+all(?:\s+privileges)?\s+on\s+(?:table\s+)?([^;]+?)\s+from\s+([^;]+)/gi
const ROW_SECURITY = new RegExp(
  `\\balter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?(${NAME})\\s[^;]*?\\b(enable|disable)\\s+row\\s+level\\s+security\\b`,
  'gi',
)

/* comments, strings and dollar-quoted bodies; and quoted names, which are matched only so that a
   `--` or a `'` inside one does not start something */
const QUIET =
  /--[^\n]*|\/\*[\s\S]*?\*\/|\be'(?:[^'\\]|\\[\s\S])*'|'[^']*'|"[^"]*"|\$([a-z_]\w*)?\$([\s\S]*?)\$\1\$/gi

/* read off what is left once the comments and strings are gone, so `do language 'plpgsql'` has
   nothing after `language` */
const DO = /\bdo\s*(?:language\s+(?:"?\w+"?\s*)?)?$/i

/**
 * The SQL that runs when the file does. A revoke in a comment, a string or a function body
 * revokes nothing, and a create in one creates nothing. A DO block stays: its body runs there.
 */
function whatRuns(sql) {
  let runs = ''
  let from = 0
  for (const m of sql.matchAll(QUIET)) {
    const [hit, , body] = m
    runs += sql.slice(from, m.index)
    from = m.index + hit.length
    if (hit[0] === '"') runs += hit
    else runs += hit[0] === '$' && DO.test(runs) ? ` ${whatRuns(body)} ` : ' '
  }
  return runs + sql.slice(from)
}

/** each item's first word, so a trailing `cascade` is not part of a name */
const words = (list) => list.split(',').map((item) => item.trim().split(/\s/)[0])

/** `foo` and `public.Foo` are both public.foo, which is how Postgres reads them here */
function fullName(word) {
  const parts = (word.match(/"[^"]*"|[^."]+/g) ?? []).map((p) =>
    p[0] === '"' ? p.slice(1, -1) : p.toLowerCase(),
  )
  return parts.length === 1 ? `public.${parts[0]}` : parts.join('.')
}

const creates = (text) =>
  [...text.matchAll(CREATE)]
    .map((m) => ({
      name: fullName(m[3]),
      temp: /\btemp/i.test(m[1]),
      hasRowSecurity: /^table$/i.test(m[2]) && !/\bforeign\b/i.test(m[1]),
      at: m.index,
    }))
    .filter((r) => !r.temp && SCHEMAS.includes(r.name.split('.')[0]))

/** every lasting table and view this file creates in the two schemas, by full name */
export const newRelations = (sql) => creates(whatRuns(sql)).map((r) => r.name)

/** What the file leaves unsaid, one sentence each. Empty is a pass. */
export function grantFaults(sql) {
  const text = whatRuns(sql)
  const revokes = [...text.matchAll(REVOKE)].map((m) => ({
    at: m.index,
    on: words(m[1]).map(fullName),
    from: words(m[2]).map((r) => r.replaceAll('"', '').toLowerCase()),
  }))
  const switches = [...text.matchAll(ROW_SECURITY)].map((m) => ({
    at: m.index,
    name: fullName(m[1]),
    on: /^enable$/i.test(m[2]),
  }))

  const faults = []
  for (const r of creates(text)) {
    /* only what comes after: a line before the create was about the table this one replaces */
    const taken = revokes.filter((v) => v.at > r.at && v.on.includes(r.name)).flatMap((v) => v.from)
    const kept = CLIENT_ROLES.filter((role) => !taken.includes(role))
    if (kept.length)
      faults.push(
        `${r.name} never says what ${kept.join(' and ')} may do: add "revoke all on ${r.name} ` +
          `from public, anon, authenticated;" after it, then grant what it needs`,
      )
    /* and the last of them is the one that holds */
    if (r.hasRowSecurity && !switches.findLast((s) => s.at > r.at && s.name === r.name)?.on)
      faults.push(
        `${r.name} has row security off: add "alter table ${r.name} enable row level security;" ` +
          `after it`,
      )
  }
  return faults
}
