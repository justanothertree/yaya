import { describe, expect, it } from 'vitest'
import { invitedAs, labelAddsSomething, labelFor } from './invitedAs'

describe('who each account was invited as', () => {
  const invites = [
    { label: 'Sam from work', accepted_username: 'PixelFox' },
    { label: '  Grandma  ', accepted_username: 'nana_j' },
    { label: 'unused link', accepted_username: null },
    { label: null, accepted_username: 'no_label' },
    { label: '   ', accepted_username: 'blank_label' },
  ]
  const labels = invitedAs(invites)

  it('finds a member by the username that redeemed the link, however it is cased', () => {
    expect(labelFor(labels, 'pixelfox')).toBe('Sam from work')
    expect(labelFor(labels, 'PIXELFOX')).toBe('Sam from work')
    expect(labelFor(labels, 'nana_j')).toBe('Grandma')
  })

  it('has nothing for a member with no invite, no label, or no username', () => {
    expect(labelFor(labels, 'evan')).toBeNull()
    expect(labelFor(labels, 'no_label')).toBeNull()
    expect(labelFor(labels, 'blank_label')).toBeNull()
    expect(labelFor(labels, null)).toBeNull()
    expect(labels.size).toBe(2)
  })

  it('keeps the first answer when a username appears twice', () => {
    /* list_invites is newest first; one account redeems one link, so a repeat is not expected —
       but if it ever happens the newest label is the one shown, not whichever came last */
    const twice = invitedAs([
      { label: 'newest', accepted_username: 'sam' },
      { label: 'older', accepted_username: 'SAM' },
    ])
    expect(labelFor(twice, 'sam')).toBe('newest')
  })

  it('repeats the label beside a name only when it says something the name does not', () => {
    expect(labelAddsSomething('Sam from work', 'Sam')).toBe(true)
    expect(labelAddsSomething('Sam from work', null)).toBe(true)
    expect(labelAddsSomething('sam', ' Sam ')).toBe(false)
    expect(labelAddsSomething(null, 'Sam')).toBe(false)
  })
})
