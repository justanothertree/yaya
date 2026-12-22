import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The tree is offered in the development build only, until 4A and 4B are applied (OPEN-DECISIONS
 * §35l). This is the gate's half that a unit can ask; the other half, that a production bundle
 * carries none of the tree's components, is a grep of `dist/` (see the 4D pull request).
 */
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('the tree’s gate', () => {
  it('is shut in a production build', async () => {
    vi.stubEnv('DEV', false)
    vi.resetModules()
    expect((await import('./treeLink')).TREE_OPEN).toBe(false)
  })

  it('is open in the development build', async () => {
    vi.stubEnv('DEV', true)
    vi.resetModules()
    expect((await import('./treeLink')).TREE_OPEN).toBe(true)
  })

  it('the room filters the Tree half by it, and asks it before reading the address', async () => {
    const room = (await import('../sections/Chronicle.tsx?raw')).default as string
    expect(room).toMatch(
      /const SHOWN = TREE_OPEN \? HALVES : HALVES\.filter\(\(\[id\]\) => id !== 'tree'\)/,
    )
    expect(room).toMatch(/\{TREE_OPEN && half === 'tree' && <TreeOfLife \/>\}/)
    expect(room).toMatch(/TREE_OPEN && treeAsked\(window\.location\.hash\)/)
    expect(room).toMatch(/\{SHOWN\.map\(/)
  })
})
