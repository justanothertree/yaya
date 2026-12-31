// @vitest-environment happy-dom
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'
import { PageLoadError, type LoadFailure } from './lazyRetry'
import { startOver } from './startOver'
import app from './App.tsx?raw'
import main from './main.tsx?raw'

/**
 * A room that a deploy has taken away: when the page may load itself again for it, and when it has
 * to say so and leave the choosing to whoever is there.
 *
 * `startOver` is a stand-in, so that nothing here reloads the tests. What it does is
 * startOver.test.ts's; `wouldAsk` is the real one, because the question it asks is asked of
 * listeners a real page has.
 */
vi.mock('./startOver', async (original) => ({
  ...(await original<typeof import('./startOver')>()),
  startOver: vi.fn(() => 'going'),
}))
const going = vi.mocked(startOver)

beforeEach(() => {
  going.mockReset().mockReturnValue('going')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const failing = (error: unknown) => lazy(() => Promise.reject(error))
const missing = (reason: LoadFailure) => failing(new PageLoadError(reason, new Error('x')))

async function open(Room: ReturnType<typeof failing>, may?: () => boolean, beside?: ReactNode) {
  const page = (key: string, room: ReactNode) => (
    <ErrorBoundary resetKey={key} scoped mayStartOver={may}>
      {beside}
      <Suspense fallback={<p>Loading…</p>}>{room}</Suspense>
    </ErrorBoundary>
  )
  const view = render(page('paint', <Room />))
  /* inside act, so React has thrown and the boundary has caught before anything is read */
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30))
  })
  return { go: (key: string, room: ReactNode) => view.rerender(page(key, room)) }
}
const card = () => screen.queryByRole('heading')?.textContent ?? null
const yes = () => true

describe('a room that is gone, for somebody who has only just arrived', () => {
  it('loads the page again by itself, and says that it is', async () => {
    await open(missing('gone'), yes)
    expect(going).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe('Getting the latest version…')
    expect(card()).toBeNull()
  })

  it('and gives the card back when the reload never comes: Stop was pressed, or the line dropped', async () => {
    vi.useFakeTimers()
    const Gone = missing('gone')
    render(
      <ErrorBoundary resetKey="paint" scoped mayStartOver={yes}>
        <Suspense fallback={null}>
          <Gone />
        </Suspense>
      </ErrorBoundary>,
    )
    await act(() => vi.advanceTimersByTimeAsync(50))
    expect(card()).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(card()).toBe('The site updated while you were here')
    expect(screen.getByRole('button', { name: 'Refresh the page' })).toBeTruthy()
    /* and it is not asked again behind the card's back */
    expect(going).toHaveBeenCalledTimes(1)
  })

  it('says something else when that has been done already', async () => {
    going.mockReturnValue('tried')
    await open(missing('gone'), yes)
    expect(card()).toBe("That page still isn't loading")
    expect(screen.getByText(/already loaded itself again once/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Refresh the page' })).toBeTruthy()
  })

  it('shows the ordinary card when it may not, whatever the reason', async () => {
    going.mockReturnValue('no')
    await open(missing('gone'), yes)
    expect(card()).toBe('The site updated while you were here')
  })
})

describe('and never takes anything away', () => {
  it('from somebody in the middle of something: the card, and their choice', async () => {
    await open(missing('gone'), () => false)
    expect(going).not.toHaveBeenCalled()
    expect(card()).toBe('The site updated while you were here')
    expect(screen.getByText('If a call or music is going, refreshing stops it.')).toBeTruthy()
  })

  it('from a boundary nobody has said that about: silence is no', async () => {
    await open(missing('gone'))
    expect(going).not.toHaveBeenCalled()
    expect(card()).toBe('The site updated while you were here')
  })

  it('from an editor with something unsaved in it, which is asked even as it is taken down', async () => {
    /* ⚠️ THE EDITOR IS INSIDE THE BOUNDARY THAT IS CATCHING, so it is on its way out. It is still
       listening at that moment only because React runs the effects' goodbyes after this. If a new
       React changes that order, this is what says so. */
    function Editor() {
      useEffect(() => {
        const ask = (e: Event) => e.preventDefault()
        window.addEventListener('beforeunload', ask)
        return () => window.removeEventListener('beforeunload', ask)
      }, [])
      return <p>half a drawing</p>
    }
    await open(missing('gone'), yes, <Editor />)
    expect(screen.queryByText('half a drawing')).toBeNull()
    expect(going).not.toHaveBeenCalled()
    expect(card()).toBe('The site updated while you were here')
  })

  it('for a dropped connection, a room that would not start, or a mistake in one', async () => {
    for (const [room, says] of [
      [missing('offline'), "Couldn't reach the site"],
      [missing('broken'), "That page wouldn't start"],
      [failing(new TypeError('x is undefined')), 'That page had a problem'],
    ] as const) {
      await open(room, yes)
      expect(card()).toBe(says)
      cleanup()
    }
    expect(going).not.toHaveBeenCalled()
  })
})

describe('moving on', () => {
  it('clears what was said about the last room', async () => {
    going.mockReturnValue('tried')
    const { go } = await open(missing('gone'), yes)
    expect(card()).toBe("That page still isn't loading")
    go('ratings', <p>the next room</p>)
    expect(screen.getByText('the next room')).toBeTruthy()
    /* and the next one to go missing is spoken of afresh */
    going.mockReturnValue('no')
    const Other = missing('gone')
    go('feed', <Other />)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30))
    })
    expect(card()).toBe('The site updated while you were here')
  })
})

describe('who is allowed to', () => {
  /* the app cannot be drawn in a test, so what it hands over is read */
  it('the rooms, when nobody has done anything yet and there is no call', () => {
    const given = /<ErrorBoundary\s+resetKey=\{active\}\s+scoped\s+mayStartOver=\{([^}]*)\}/.exec(
      app,
    )
    expect(given?.[1]).toBe('() => !voice.inCall && !voice.joining && justArrived()')
    expect(app).toContain('const justArrived = useJustArrived(active)')
    expect(app.match(/mayStartOver=/g)?.length).toBe(1)
  })

  it('and not the last resort, which is there when the whole site has gone wrong', () => {
    expect(main).toContain('<ErrorBoundary>')
    expect(main).not.toContain('mayStartOver')
  })
})
