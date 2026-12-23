// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Msg } from '../chatRooms'

/**
 * The "↓ N new messages" pill, as somebody who cannot see it meets it — rendered, and asked for by
 * role the way assistive tech asks.
 *
 * It was `<button role="status">`, mounted together with its words. The role replaced button, so
 * nothing said it could be pressed; and a live region that arrives already holding its text is
 * often not announced, so the first message — the one the pill exists for — could pass in silence.
 * The claims here are the two halves of the repair: the pill is a button by that name, and the
 * line that says it aloud was in the page before there was anything to say.
 */

vi.mock('./ChatSongPlayer', () => ({ ChatSongPlayer: () => <div /> }))

const { MessageLog } = await import('./MessageLog')

const msg = (id: string, mine = false): Msg => ({
  id,
  room_id: 'r1',
  author_user_id: mine ? 'me-1' : 'u-bo',
  author_name: mine ? 'Ada' : 'Bo',
  author_username: mine ? 'ada1' : 'bo',
  mine,
  body: `message ${id}`,
  created_at: '2026-11-30T12:00:00Z',
})

/** the log's own box, given a size: happy-dom lays nothing out, so every one of these reads 0 */
function logOf({ tall, box }: { tall: number; box: number }) {
  const log = document.querySelector<HTMLElement>('.cz-chat-log')!
  Object.defineProperty(log, 'scrollHeight', { configurable: true, value: tall })
  Object.defineProperty(log, 'clientHeight', { configurable: true, value: box })
  Object.defineProperty(log, 'scrollTop', { configurable: true, writable: true, value: 0 })
  return log
}

/** a reader who has scrolled up to the top of a log five boxes tall */
function readingBack() {
  const log = logOf({ tall: 1000, box: 200 })
  fireEvent.scroll(log)
  return log
}

afterEach(cleanup)

describe('the new messages pill', () => {
  it('a message that arrives while you read back is said aloud, by a line that was already there', () => {
    const a = msg('a')
    const { rerender } = render(<MessageLog msgs={[a]} />)
    /* before anything has arrived: the region exists, and is silent */
    const line = screen.getByRole('status')
    expect(line.textContent).toBe('')

    readingBack()
    rerender(<MessageLog msgs={[a, msg('b')]} />)
    /* the same element, with new words — which is the change a screen reader is listening for */
    expect(screen.getByRole('status')).toBe(line)
    expect(line.textContent).toBe('1 new message')

    rerender(<MessageLog msgs={[a, msg('b'), msg('c')]} />)
    expect(line.textContent).toBe('2 new messages')
  })

  it('the pill is a button by its own words, and pressing it goes to the newest message', () => {
    const a = msg('a')
    const { rerender } = render(<MessageLog msgs={[a]} />)
    const log = readingBack()
    rerender(<MessageLog msgs={[a, msg('b')]} />)

    fireEvent.click(screen.getByRole('button', { name: '↓ 1 new message' }))
    expect(log.scrollTop).toBe(1000)

    /* at the bottom they have been read: no pill, and nothing left to say */
    fireEvent.scroll(log)
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('your own message is not news: no pill, and nothing said', () => {
    const a = msg('a')
    const { rerender } = render(<MessageLog msgs={[a]} />)
    readingBack()
    rerender(<MessageLog msgs={[a, msg('b', true)]} />)
    expect(screen.queryByRole('button', { name: /new message/ })).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('')
  })
})
