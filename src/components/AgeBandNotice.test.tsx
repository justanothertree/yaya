// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgeBandNotice } from './AgeBandNotice'

/**
 * What the admin is told about somebody with no age recorded. The rules are the database's and are
 * asked there (supabase/tests/feed-and-new-members.sql): Feed shows them to nobody else until they
 * are recorded as an adult or opted in, and even then only what they share. These hold the words to
 * that.
 */
afterEach(cleanup)

const show = (handles: string[], onSet = vi.fn(async () => {})) => {
  const shown = render(<AgeBandNotice handles={handles} onSet={onSet} />)
  return { onSet, text: () => shown.container.textContent ?? '' }
}
const record = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole('button', { name })))

describe('the unknown-age notice', () => {
  it('says what is hidden, that ratings are part of it, and that new accounts are meant to start so', () => {
    const { text } = show(['mo'])
    expect(text()).toContain('No age recorded for 1 member')
    expect(text()).toContain('nobody else sees their posts in Feed, ratings included')
    expect(text()).toContain('New accounts start this way on purpose')
  })

  it('does not say that nobody can see them anywhere: their circuit and their page are not Feed', () => {
    expect(show(['mo']).text()).not.toMatch(/nobody else can see their posts/i)
  })

  it('an adult may show in Feed, and is not said to be there: Activity starts at Only me', async () => {
    const { onSet, text } = show(['mo'])
    await record('Record @mo as an adult')
    expect(onSet).toHaveBeenCalledWith('mo', 'adult')
    expect(text()).toContain('@mo is an adult')
    expect(text()).toContain('can show in Feed now')
    expect(text()).toContain('their Activity setting, which starts at Only me')
    expect(text()).not.toContain('appear in both feed tabs now')
  })

  it('a minor stays out until a guardian opts in', async () => {
    const { text } = show(['mo', 'granny'])
    await record('Record @mo as a minor')
    expect(text()).toContain('@mo is a minor')
    expect(text()).toContain('stay out of Feed until a guardian opts in')
    expect(text()).toContain('No age recorded for 1 member')
  })

  it('draws nothing when every age is recorded', () => {
    expect(show([]).text()).toBe('')
  })
})
