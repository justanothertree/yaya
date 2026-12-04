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
    const thrownAway = async (code, file = 'supabase/functions/x/__read_rule_probe__.ts') => {
      const [r] = await eslint.lintText(code, { filePath: join(cwd, file), warnIgnored: false })
      return (r?.messages ?? []).filter((m) => m.message.startsWith('Awaited and thrown away'))
    }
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
})
