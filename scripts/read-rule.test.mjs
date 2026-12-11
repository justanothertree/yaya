import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

/**
 * The read helper's rule, at the strength it has once the count is zero: `npm run lint` fails on a
 * Supabase read that takes `data` and never looks at `error` (docs/2026-11-28-supabase-read-helper-
 * proposal.md). Until 1 Dec 2026 it was off in the gate and counted by a ratchet
 * (scripts/read-sites.mjs, removed with this); at zero the ratchet has nothing left to count and
 * the rule itself is the gate.
 *
 * Asked through ESLint with the repository's own config and NO environment switch — the thing
 * `npm run lint` runs — so a selector that stops matching, or a config block that stops reaching
 * src, shows up here as a missing error rather than as a gate that passes because it sees nothing.
 *
 * The same list carries the call nobody reads at all (`discarded` in eslint.config.js): awaited and
 * thrown away, or never awaited. Each spelling of it is asked here in src and in an edge function,
 * beside the shapes that look like it and are sound.
 */
const cwd = process.cwd()
let eslint
beforeAll(async () => {
  const { ESLint } = await import('eslint')
  eslint = new ESLint({ cwd })
  /* ESLint's first call loads the whole config, typescript-eslint's parser included: paid here,
     under a limit that fits a loaded gate (63s measured once against a 20s default) */
  await eslint.lintText('', { filePath: join(cwd, 'src/__read_rule_probe__.ts') })
}, 180_000)

const errorsIn = async (code, file = 'src/__read_rule_probe__.ts') => {
  const [r] = await eslint.lintText(code, { filePath: join(cwd, file), warnIgnored: false })
  return (r?.messages ?? []).filter(
    (m) =>
      m.ruleId === 'no-restricted-syntax' &&
      m.message.startsWith('Takes `data` and never looks at `error`'),
  )
}

const SRC = 'src/__read_rule_probe__.ts'
const EDGE = 'supabase/functions/x/__read_rule_probe__.ts'

/* a call nobody reads, by which of the rule's two sentences it was given */
const unread = (starts) => async (code, file) => {
  const [r] = await eslint.lintText(code, { filePath: join(cwd, file), warnIgnored: false })
  return (r?.messages ?? []).filter(
    (m) => m.ruleId === 'no-restricted-syntax' && m.message.startsWith(starts),
  )
}
const thrownAway = (code, file = EDGE) => unread('Awaited and thrown away')(code, file)
const neverRead = unread('Neither awaited nor read')
/* either sentence: what "the rule says nothing about this" has to mean */
const discards = async (code, file) => [
  ...(await thrownAway(code, file)),
  ...(await neverRead(code, file)),
]
const inFn = (body) => `export async function f(sb, row, must, changed){ ${body} }`

describe('the read rule, in the gate', () => {
  it('is an ERROR for a read that takes data alone, in both shapes', async () => {
    const shapes = [
      "export async function f(sb){ const { data } = await sb.from('t').select('*'); return data }",
      "export async function f(sb){ const { data } = await sb.rpc('x'); return data }",
      "export function f(sb){ return sb.rpc('x').then(({ data }) => data) }",
    ]
    for (const code of shapes) {
      const found = await errorsIn(code)
      expect(found).toHaveLength(1)
      expect(found[0].severity).toBe(2)
    }
  })

  it('says nothing about a read that looks at error', async () => {
    const code =
      "export async function f(sb){ const { data, error } = await sb.rpc('x'); return error ? null : data }"
    expect(await errorsIn(code)).toHaveLength(0)
  })

  it('leaves tests and scripts alone', async () => {
    const bare = "export async function f(sb){ const { data } = await sb.rpc('x'); return data }"
    expect(await errorsIn(bare, 'src/__read_rule_probe__.test.ts')).toHaveLength(0)
    expect(await errorsIn(bare, 'scripts/__read_rule_probe__.ts')).toHaveLength(0)
    expect(await errorsIn(bare, 'supabase/functions/x/__read_rule_probe__.test.ts')).toHaveLength(0)
  })

  /* ⚠️ the edge functions, where the bare read that started this was a gate: is_suspended asked
     with `data` alone, so a timeout read as "not suspended" (4 Dec 2026) */
  it('is an ERROR in an edge function too, renamed or not, saying what to do there', async () => {
    const shapes = [
      "export async function f(sb, id){ const { data: suspended } = await sb.rpc('is_suspended', { p_user_id: id }); return suspended === true }",
      "export function f(sb){ return sb.rpc('x').then(({ data }) => data) }",
    ]
    for (const code of shapes) {
      const found = await errorsIn(code, 'supabase/functions/x/__read_rule_probe__.ts')
      expect(found).toHaveLength(1)
      expect(found[0].severity).toBe(2)
      expect(found[0].message).toMatch(/refuse when the answer is a gate/)
    }
  })

  /* ⚠️ a call awaited for nothing has no `data` to destructure, so the two selectors above never see
     it — and a refused one resolves, so the try/catch it sat in could not either (review, 4 Dec) */
  it('is an ERROR in an edge function for an rpc awaited and thrown away', async () => {
    const found = await thrownAway(
      "export async function f(sb){ try { await sb.rpc('x', { p: 1 }) } catch (e) { console.error(e) } }",
    )
    expect(found).toHaveLength(1)
    expect(found[0].severity).toBe(2)
    expect(
      await thrownAway(
        "export async function f(sb){ const { error } = await sb.rpc('x'); if (error) console.error(error.message) }",
      ),
    ).toHaveLength(0)
    expect(
      await thrownAway(
        "export async function f(sb){ await sb.rpc('x') }",
        'supabase/functions/x/__read_rule_probe__.test.ts',
      ),
    ).toHaveLength(0)
  })

  /* ⚠️ and in src, where it found "told them ✓" drawn after a send the server may have refused, and
     a signup's best-effort claim in a try/catch that could not see a refusal (10 Dec 2026) */
  it('is an ERROR in src too for an rpc or an invoke awaited and thrown away', async () => {
    const shapes = [
      "try { await sb.rpc('claim_my_reserved_snake_name') } catch { /* best effort */ }",
      "await sb.rpc('send_chat_message', { p_room: row.id, p_body: 'hi' })",
      "await sb.functions.invoke('pictures', { body: { op: 'ready', id: row.id } })",
    ]
    for (const body of shapes) {
      const found = await thrownAway(inFn(body), SRC)
      expect(found).toHaveLength(1)
      expect(found[0].severity).toBe(2)
    }
    expect(
      await discards(
        inFn("const { error } = await sb.rpc('x'); if (error) console.warn(error.message)"),
        SRC,
      ),
    ).toHaveLength(0)
    expect(
      await discards(inFn("await sb.rpc('x')"), 'src/__read_rule_probe__.test.ts'),
    ).toHaveLength(0)
  })

  /* ⚠️ flat config does not merge a rule's options — the last block matching a file sets them
     whole. So a second `no-restricted-syntax` for src would have switched the first one off, and
     each place has to be asked for BOTH errors out of one file */
  it('keeps the bare-read rule and this one together, in each place', async () => {
    const code = inFn("const { data } = await sb.rpc('x'); await sb.rpc('y', { p: data })")
    for (const file of [SRC, EDGE]) {
      expect(await errorsIn(code, file)).toHaveLength(1)
      expect(await thrownAway(code, file)).toHaveLength(1)
    }
  })

  /* ⚠️ `sb?.rpc(…)` puts a ChainExpression between the await and the call, so the first selector —
     which asked for the call as the await's own child — said nothing (PR 521's review) */
  it('sees one through an optional chain', async () => {
    for (const file of [SRC, EDGE]) {
      for (const body of [
        "await sb?.rpc('x', { p: 1 })",
        "await sb?.functions.invoke('f', { body: {} })",
      ]) {
        expect(await thrownAway(inFn(body), file)).toHaveLength(1)
      }
      for (const body of ["sb?.rpc('x')", "void sb?.rpc('x')"]) {
        expect(await neverRead(inFn(body), file)).toHaveLength(1)
      }
    }
  })

  /* ⚠️ an rpc is a builder and the request leaves in its `.then`, so these are not "fire and
     forget": nothing is fired. The sentence is a different one because the fix is */
  it('sees one that is never awaited, as a statement or behind void', async () => {
    for (const file of [SRC, EDGE]) {
      for (const body of [
        "sb.rpc('mark_room_read', { p_room: row.id })",
        "void sb.rpc('mark_room_read', { p_room: row.id })",
        "void sb.functions.invoke('push', { body: { to: row.id } })",
        /* not a statement at all — `void` throws the answer away wherever it stands */
        "return () => void sb.rpc('x')",
      ]) {
        const found = await neverRead(inFn(body), file)
        expect(found).toHaveLength(1)
        expect(found[0].severity).toBe(2)
        expect(await thrownAway(inFn(body), file)).toHaveLength(0)
      }
    }
  })

  it('sees a table write thrown away, at the end of its filters too', async () => {
    for (const file of [SRC, EDGE]) {
      for (const body of [
        "await sb.from('t').insert(row)",
        "await sb.from('t').update({ seen: true }).eq('id', row.id)",
        "await sb.from('t').delete().eq('item_id', row.item).eq('user_id', row.user)",
        "await sb.from('t').upsert(row, { onConflict: 'id' }).select().single()",
      ]) {
        const found = await thrownAway(inFn(body), file)
        expect(found).toHaveLength(1)
        expect(found[0].severity).toBe(2)
      }
      expect(await neverRead(inFn("void sb.from('t').insert(row)"), file)).toHaveLength(1)
    }
  })

  /* ⚠️ the write is found ALONG the chain and never as a descendant, because a descendant is also
     an argument. Every write in src/circuit/supabaseAdapter.ts is `await must(…)`, which reads the
     answer and throws — and the descendant form called each of them a discard */
  it('says nothing about a call handed to something that reads it', async () => {
    for (const file of [SRC, EDGE]) {
      for (const body of [
        "await must(sb.from('t').upsert(row))",
        "await must(sb.from('t').delete().eq('id', row.id))",
        "await must(sb.rpc('x'))",
        "const { error } = await sb.from('t').insert(row); if (error) throw error",
        "return sb.rpc('x')",
        /* a delete or an update with no `.from(` under it is somebody else's */
        "await row.cache.delete('k')",
        'await row.store.update(row)',
      ]) {
        expect(await discards(inFn(body), file)).toHaveLength(0)
      }
    }
  })

  /* ⚠️ a chain with `.then(…)` along it hands the answer to somebody, and it SENDS — which is how
     a call that is fire-and-forget on purpose is written here (the `mark_room_read` calls in chat) */
  it('says nothing about a chain with .then along it', async () => {
    for (const file of [SRC, EDGE]) {
      for (const body of [
        "await sb.rpc('x').then(({ error }) => { if (error) console.warn(error.message) })",
        "void sb.rpc('mark_room_read', { p_room: row.id }).then(() => changed())",
        "sb.rpc('x').then(({ error }) => changed(error))",
        "await sb.from('t').delete().eq('id', row.id).then(({ error }) => changed(error))",
        "void sb.functions.invoke('push', { body: {} }).then(({ error }) => changed(error)).catch(() => {})",
      ]) {
        expect(await discards(inFn(body), file)).toHaveLength(0)
      }
    }
  })

  /* ⚠️ .catch and .finally look like handling it and are not: neither is given what the call
     resolved with, and a failure resolves, so there is never anything for the catch to see. Only
     an invoke can carry them — an rpc or a table write is PromiseLike, with `then` and nothing
     else */
  it('sees one whose chain ends in .catch or .finally with no .then before it', async () => {
    for (const file of [SRC, EDGE]) {
      for (const body of [
        "void sb.functions.invoke('push', { body: { to: row.id } }).catch(() => {})",
        "sb.functions.invoke('push', { body: { to: row.id } }).finally(() => changed())",
      ]) {
        expect(await neverRead(inFn(body), file)).toHaveLength(1)
      }
      for (const body of [
        "await sb.functions.invoke('pictures', { body: { op: 'ready' } }).catch(() => null)",
        "await sb.functions.invoke('pictures', { body: { op: 'ready' } }).finally(() => changed())",
      ]) {
        expect(await thrownAway(inFn(body), file)).toHaveLength(1)
      }
    }
  })
})
