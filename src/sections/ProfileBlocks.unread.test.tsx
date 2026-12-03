// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProfileBlock } from './ProfileBlocks'

/**
 * The blocks that draw what a page READ — activity, trophies, the stats line — when that read
 * failed. Each used to draw its empty answer: "Nothing to show yet", "None yet", "0 trophies", which
 * tell a member something false about somebody as if it were true (Supabase failure audit,
 * Profile.tsx:395-403). Rendered, not reasoned about.
 */

vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({ rpc: () => Promise.resolve({ data: [], error: null }) }),
  getSupabaseClientOrNull: () => null,
}))

const { ProfileBlocksView } = await import('./ProfileBlocks')

const block = (block_type: ProfileBlock['block_type']): ProfileBlock =>
  ({
    id: block_type,
    block_type,
    size: 'half',
    config: {},
    visibility: 'friends',
  }) as unknown as ProfileBlock

const TROPHY = { trophy_name: 'gold', at: '2026-11-01T00:00:00Z', handle: null, game_mode: null }
const ACT = { code: 'a1', module: 'snake', label: 'First run', note: '', have: 1, goal: 1 }

function page(unread?: Parameters<typeof ProfileBlocksView>[0]['unread'], over = {}) {
  return render(
    <ProfileBlocksView
      blocks={[block('activity'), block('stats'), block('trophies')]}
      activity={[]}
      trophies={[]}
      achievements={[]}
      snakeBest={null}
      username="ada"
      unread={unread}
      {...over}
    />,
  )
}

afterEach(cleanup)

describe('a page whose reads all answered', () => {
  it('still says plainly that there is nothing yet', () => {
    page()
    expect(screen.getByText('Nothing to show yet.')).toBeTruthy()
    expect(screen.getByText('None yet.')).toBeTruthy()
    expect(screen.getByText('0 trophies')).toBeTruthy()
    expect(screen.queryByText(/Couldn.t load/)).toBeNull()
  })
})

describe('a page whose reads failed', () => {
  const retry = vi.fn()

  it('a failed activity read is said, never "Nothing to show yet"', () => {
    page({ activity: true, retry })
    expect(screen.queryByText('Nothing to show yet.')).toBeNull()
    expect(screen.getByText(/Couldn.t load activity/)).toBeTruthy()
  })

  it('a failed trophies read is said in both places that count them', () => {
    page({ trophies: true, retry })
    expect(screen.queryByText('0 trophies')).toBeNull()
    expect(screen.queryByText('None yet.')).toBeNull()
    expect(screen.getAllByText(/Couldn.t load trophies/)).toHaveLength(2)
  })

  it('a failed achievements read keeps the trophies that did load, and says what is missing', () => {
    page({ achievements: true, retry }, { trophies: [TROPHY] })
    expect(screen.getByText(/Gold/)).toBeTruthy()
    /* said by the card and by the stats line, which counts achievements too — see below */
    expect(screen.getAllByText(/Couldn.t load achievements/).length).toBeGreaterThan(0)
  })

  it('earned achievements are still drawn when they loaded', () => {
    page(undefined, { achievements: [ACT] })
    expect(screen.getByText(/First run/)).toBeTruthy()
  })

  it('Retry asks again', () => {
    retry.mockClear()
    page({ activity: true, retry })
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('a guest is still told to sign in, not that something failed', () => {
    page({ activity: false, trophies: false, retry }, { guest: true })
    expect(screen.getByText('Sign in to see trophies')).toBeTruthy()
  })

  /* ⚠️ the card's empty line used to answer the Snake medals alone, so a failed achievements
     read said "None yet" about a list nobody had read */
  it('a failed achievements read never says "None yet"', () => {
    page({ achievements: true, retry })
    expect(screen.queryByText('None yet.')).toBeNull()
  })
})

/**
 * One card, two lists: the Snake medals and the achievements earned in every module. "No trophies
 * yet" was the medal list's empty answer alone, so it sat under a row of earned achievements.
 */
describe('the Trophies card', () => {
  /** the trophies card itself, by its heading */
  const trophyCard = () =>
    screen.getByText('🏆 Trophies', { selector: 'h3' }).closest('.card') as HTMLElement

  it('an earned achievement is a trophy: your own page does not say you have none', () => {
    page(undefined, { achievements: [ACT], isMe: true })
    expect(screen.getByText(/First run/)).toBeTruthy()
    expect(screen.queryByText(/No trophies yet/)).toBeNull()
  })

  it('nor does somebody else’s', () => {
    page(undefined, { achievements: [ACT] })
    expect(screen.queryByText('None yet.')).toBeNull()
  })

  it('an achievement still being worked towards is not one — nothing earned is still none', () => {
    page(undefined, { achievements: [{ ...ACT, have: 0 }] })
    expect(screen.getByText('None yet.')).toBeTruthy()
  })

  /**
   * ⚠️ THE STATS LINE COUNTS WHAT THE CARD SHOWS, measured off the card rather than off the lists:
   * one gold medal and one earned achievement are two things drawn under "Trophies", and a locked
   * achievement beside them is drawn as locked rather than won.
   */
  it('the stats line counts what the card shows as won', () => {
    page(undefined, {
      trophies: [TROPHY],
      achievements: [ACT, { ...ACT, code: 'a2', label: 'Tenth run', have: 3, goal: 10 }],
    })
    const card = trophyCard()
    const won =
      card.querySelectorAll('.profile-trophy').length +
      card.querySelectorAll('.profile-act:not(.is-locked)').length
    expect(won).toBe(2)
    expect(screen.getByText('2 trophies')).toBeTruthy()
  })

  it('one is one trophy', () => {
    page(undefined, { achievements: [ACT] })
    expect(screen.getByText('1 trophy')).toBeTruthy()
  })

  /* found in review: "Seen by → Anyone" draws the owner's page as a guest, but with the owner's
     own lists — and a stranger is handed neither. Gating the empty line on what was earned then
     took away "Sign in to see these.", the one line that matched what a stranger really gets. */
  it('a guest gets what a stranger gets: no medals, no achievements, and the sign-in line', () => {
    page(undefined, { guest: true, trophies: [TROPHY], achievements: [ACT] })
    const card = trophyCard()
    expect(card.querySelectorAll('.profile-trophy, .profile-act')).toHaveLength(0)
    expect(screen.getByText('Sign in to see these.')).toBeTruthy()
    expect(screen.getByText('Sign in to see trophies')).toBeTruthy()
  })

  it('a count that cannot include the achievements is not given', () => {
    page({ achievements: true, retry: vi.fn() }, { trophies: [TROPHY] })
    expect(screen.queryByText(/\d+ troph/)).toBeNull()
    expect(screen.getAllByText(/Couldn.t load achievements/)).toHaveLength(2)
  })
})
