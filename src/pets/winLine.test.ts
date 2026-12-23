import { describe, expect, it } from 'vitest'
import { winLine } from './winLine'

describe('the line at the end of a fight', () => {
  it('names the side in a mirror match', () => {
    expect(winLine(['Neon Bot', 'Neon Bot'], 0, true)).toBe('Neon Bot (P1) wins')
    expect(winLine(['Neon Bot', 'Neon Bot'], 1, true)).toBe('Neon Bot (CPU) wins')
    expect(winLine(['Neon Bot', 'Neon Bot'], 1, false)).toBe('Neon Bot (P2) wins')
  })

  it('a name that differs only in case or spacing is still the same name to a reader', () => {
    expect(winLine(['Blob', ' blob'], 1, false)).toBe(' blob (P2) wins')
  })

  it('two different names say it already', () => {
    expect(winLine(['Neon Bot', 'Clawbert'], 1, true)).toBe('Clawbert wins')
  })

  it('a draw is nobody', () => {
    expect(winLine(['Neon Bot', 'Neon Bot'], -1, true)).toBe('Nobody wins')
  })
})
