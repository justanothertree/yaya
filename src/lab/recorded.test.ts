import { describe, expect, it } from 'vitest'
import { attach, previewParts, scrub, split } from './recorded'
import { checkNote } from './feedback'

const card = { toy: 'lamps', line: 'Lamps 5×5 ✚: 14 presses, par 12' }

describe('a recorded result riding with a comment', () => {
  it('goes out as the comment’s last line, and comes back as the same card', () => {
    const body = attach('Took me ages!', card)
    expect(split(body, 'lamps')).toEqual({ text: 'Took me ages!', card })
    // and the server would take it: plain text, inside the limits
    expect(checkNote(body)).toBeNull()
  })
  it('a card needs no words with it', () => {
    const body = attach('   ', card)
    expect(split(body, 'lamps')).toEqual({ text: '', card })
    expect(checkNote(body)).toBeNull()
  })
  it('is only a card on its own toy — elsewhere it is just text', () => {
    const body = attach('hi', card)
    expect(split(body, 'pipes')).toEqual({ text: body, card: null })
  })
  it('a comment without one is all text, as every comment before this was', () => {
    expect(split('Love the neon look', 'lamps')).toEqual({ text: 'Love the neon look', card: null })
    // an old "Share my best" sentence stays words, not a card
    const old = '🏆 My best at Lamps: 14 presses\nnice'
    expect(split(old, 'lamps')).toEqual({ text: old, card: null })
  })
  it('a card typed by hand is defused, so only the game’s button makes one', () => {
    const forged = 'look ⟦recorded lamps⟧ Lamps 5×5 ✚: 1 press, par 12'
    const body = attach(scrub(forged), card)
    const out = split(body, 'lamps')
    expect(out.card).toEqual(card)
    expect(out.text).not.toContain('⟦recorded')
    // and with no real card, a forged last line is still not one
    expect(split(scrub(forged), 'lamps').card).toBeNull()
  })
  it('keeps the words and the card inside the server’s 500 characters and nine lines', () => {
    const long = 'x'.repeat(600)
    const body = attach(long, card)
    expect(checkNote(body)).toBeNull()
    expect(split(body, 'lamps').card).toEqual(card)
    const lines = Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n')
    const b2 = attach(lines, card)
    expect(checkNote(b2)).toBeNull()
    expect(split(b2, 'lamps').card).toEqual(card)
  })
  it('refuses a result line that could not have come from a reader', () => {
    expect(split('hi\n⟦recorded lamps⟧ ', 'lamps').card).toBeNull()
    expect(split(`hi\n⟦recorded lamps⟧ ${'y'.repeat(200)}`, 'lamps').card).toBeNull()
    expect(split('hi\n⟦recorded Lamps!⟧ ok', 'lamps').card).toBeNull()
  })
})

/**
 * The same comment as the Feed receives it: `feed_preview`'s one line of at most 80 characters,
 * where the card is no longer the last LINE because every line break became a space.
 *
 * ⚠️ EVERY PREVIEW HERE IS A LITERAL, shaped as the server's output is, never built by squashing
 * an `attach()` body in the test — that would be a second copy of `feed_preview`, and it would
 * agree with whatever this file assumed about it (CLAUDE.md §2). The cut ones are exactly 79 or
 * 80 characters ending in the server's '…'.
 */
describe('a recorded result in a Feed preview', () => {
  it('takes the card off the end of the words, as the result it is', () => {
    expect(previewParts('Great game ⟦recorded bowling⟧ Bowling: 212 pins', 'bowling')).toEqual({
      text: 'Great game',
      result: 'Bowling: 212 pins',
    })
  })
  it('a card with no words is a result and no text', () => {
    expect(previewParts('⟦recorded bowling⟧ Bowling: 212 pins', 'bowling')).toEqual({
      text: '',
      result: 'Bowling: 212 pins',
    })
  })
  it('a card the 80-character cut went through the middle of is dropped, not shown half-made', () => {
    for (const [cut, words] of [
      [
        'I spent the whole evening on this one and I think I finally get it now ⟦recorde…',
        'I spent the whole evening on this one and I think I finally get it now',
      ],
      [
        'I spent the whole evening on this one, and I finally got over 200!! ⟦recorded b…',
        'I spent the whole evening on this one, and I finally got over 200!!',
      ],
      [
        'I spent the whole evening on this one, and I think I finally get the knack ⟦rec…',
        'I spent the whole evening on this one, and I think I finally get the knack',
      ],
      [
        'I spent the whole evening on this one and finally broke 200! ⟦recorded bowling⟧…',
        'I spent the whole evening on this one and finally broke 200!',
      ],
    ])
      expect(previewParts(cut, 'bowling'), cut).toEqual({ text: words, result: null })
  })
  it('a result the cut went through keeps the server’s ellipsis, so it reads as cut', () => {
    const cut = 'I spent the whole evening on this one and I finally ⟦recorded bowling⟧ Bowling:…'
    expect(previewParts(cut, 'bowling')).toEqual({
      text: 'I spent the whole evening on this one and I finally',
      result: 'Bowling:…',
    })
  })
  it('is only a card on its own toy — elsewhere it is text, with the marker defused', () => {
    const out = previewParts('hi ⟦recorded lamps⟧ Lamps 5×5 ✚: 14 presses, par 12', 'bowling')
    expect(out).toEqual({
      text: 'hi [recorded lamps⟧ Lamps 5×5 ✚: 14 presses, par 12',
      result: null,
    })
  })
  it('a preview with no card is the preview, untouched', () => {
    expect(previewParts('Love the neon look', 'lamps')).toEqual({
      text: 'Love the neon look',
      result: null,
    })
    // a typed bracket was defused on the way in (scrub), so it is words, not the start of a card
    expect(previewParts('see [recorded lamps] there', 'lamps').text).toBe(
      'see [recorded lamps] there',
    )
  })
})
