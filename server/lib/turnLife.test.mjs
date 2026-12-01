import { describe, expect, it } from 'vitest'
import { turnSecondsLeft } from './turnLife.mjs'

/* the relay re-mints at half its TTL, so what it hands out has between half and all of it left */
const TTL = 3600
const AT = Date.parse('2026-12-01T12:00:00Z')
const MIN = 60_000

describe('turnSecondsLeft', () => {
  it('is the whole TTL, in seconds, when just minted', () => {
    expect(turnSecondsLeft(AT, TTL, AT)).toBe(3600)
  })

  it('counts the minutes since minting off it', () => {
    expect(turnSecondsLeft(AT, TTL, AT + 29 * MIN)).toBe(31 * 60)
    expect(turnSecondsLeft(AT, TTL, AT + 90_500)).toBe(3509)
  })

  it('is zero once they have expired, never negative', () => {
    expect(turnSecondsLeft(AT, TTL, AT + 60 * MIN)).toBe(0)
    expect(turnSecondsLeft(AT, TTL, AT + 600 * MIN)).toBe(0)
  })
})
