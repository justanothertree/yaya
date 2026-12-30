// @vitest-environment happy-dom
import { Suspense } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'
import { isChunkError, lazyRetry } from './lazyRetry'

/**
 * A room that would not come, as each browser says it.
 *
 * ⚠️ THE SENTENCES ARE THE BROWSERS' OWN, read off Chrome, Firefox and Safari's engine on
 * 30 Dec 2026 against a server that answered 404. Two of them name the file and Safari does not,
 * and that one difference used to decide whether anything was tried at all.
 */
/* an address that can never be anybody's: the retry really does ask for it */
const FILE = 'https://site.invalid/assets/PaintRoom-aaaaaaaa.js'
const CHROME = () => new TypeError(`Failed to fetch dynamically imported module: ${FILE}`)
const FIREFOX = () => new TypeError(`error loading dynamically imported module: ${FILE}`)
const SAFARI = () => new TypeError('Importing a module script failed.')

const MINE = '/assets/index-aaaaaaaa.js'
/* the page's own first script. happy-dom would fetch and run a real one, so only the question
   that is asked about it is answered. */
const real = document.querySelector.bind(document)
let asked: Array<[string, RequestInit | undefined]>
let answer: (url: string) => Response | Promise<Response>

beforeEach(() => {
  asked = []
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(document, 'querySelector').mockImplementation((q: string) =>
    q.startsWith('script[type="module"]')
      ? ({ getAttribute: () => MINE } as unknown as Element)
      : real(q),
  )
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    asked.push([url, init])
    return Promise.resolve().then(() => answer(url))
  })
  answer = () => new Response('', { status: 404 })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const Paint = () => <p>the paint room</p>
const page = (script: string) =>
  new Response(`<!doctype html><script type="module" src="${script}"></script>`)

type Load = () => Promise<{ Paint: typeof Paint }>
/** a room whose file is asked for by `load`, as the shell draws one */
function draw(load: Load) {
  const Room = lazyRetry(load, (m) => m.Paint)
  render(
    <ErrorBoundary resetKey="paint" scoped>
      <Suspense fallback={<p>Loading…</p>}>
        <Room />
      </Suspense>
    </ErrorBoundary>,
  )
}
/** and what it came to, once everything it tries has been tried */
async function open(load: Load) {
  draw(load)
  await act(() => vi.advanceTimersByTimeAsync(5000))
}
const card = () => screen.queryByRole('heading')?.textContent ?? null

describe('on an iPhone, where the browser does not say which file it was', () => {
  it('asks for the room again, and shows it if it comes', async () => {
    const load = vi.fn(() => Promise.resolve({ Paint })).mockRejectedValueOnce(SAFARI())
    await open(load)
    expect(screen.getByText('the paint room')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
    expect(asked).toEqual([])
  })

  it('says the site has updated, when the page it serves now starts with another script', async () => {
    answer = () => page('/assets/index-bbbbbbbb.js')
    const load = vi.fn(() => Promise.reject(SAFARI()))
    await open(load)
    expect(load).toHaveBeenCalledTimes(3)
    expect(card()).toBe('The site updated while you were here')
    /* one question, asked past the browser's own copy, with nothing sent */
    expect(asked).toEqual([[location.pathname, { cache: 'no-store' }]])
  })

  it('and does not say so when the site is still the one this tab is running', async () => {
    answer = () => page(MINE)
    await open(() => Promise.reject(SAFARI()))
    expect(card()).toBe("Couldn't reach the site")
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('or when the site cannot be reached, or answers with an error of its own', async () => {
    answer = () => Promise.reject(new TypeError('Load failed'))
    await open(() => Promise.reject(SAFARI()))
    expect(card()).toBe("Couldn't reach the site")
    cleanup()
    answer = () => new Response('busy', { status: 503 })
    await open(() => Promise.reject(SAFARI()))
    expect(card()).toBe("Couldn't reach the site")
  })
})

describe('where the browser names the file', () => {
  it('asks the server about that file and no other', async () => {
    /* in real time: the retry is a real import, and a clock moved by hand does not wait for one */
    vi.useRealTimers()
    for (const said of [CHROME, FIREFOX]) {
      asked = []
      draw(() => Promise.reject(said()))
      const title = await screen.findByRole('heading', {}, { timeout: 10_000 })
      expect(title.textContent, said().message).toBe('The site updated while you were here')
      expect(asked, said().message).toEqual([[FILE, { method: 'HEAD', cache: 'no-store' }]])
      cleanup()
    }
  })
})

describe('a room with a mistake in it', () => {
  it('is not taken for one that is missing: nothing is asked for again', async () => {
    const load = vi.fn(() => Promise.reject(new TypeError("undefined is not an object ('a.b')")))
    await open(load)
    expect(card()).toBe('That page had a problem')
    expect(load).toHaveBeenCalledTimes(1)
    expect(asked).toEqual([])
  })
})

describe('knowing one from the other', () => {
  it('goes by the browsers’ own words', () => {
    for (const e of [CHROME(), FIREFOX(), SAFARI()]) expect(isChunkError(e), e.message).toBe(true)
    /* Safari again, on a host that answers a missing file with a page (vite preview does) */
    expect(
      isChunkError(
        new TypeError(
          `'text/html' is not a valid JavaScript MIME type for module script '${FILE}'.`,
        ),
      ),
    ).toBe(true)
    expect(isChunkError(new Error('Unable to preload CSS for /assets/PaintRoom-a.css'))).toBe(true)
    expect(isChunkError(new TypeError('Cannot read properties of undefined'))).toBe(false)
  })
})

/* last in the file: a stylesheet that failed is remembered, and asked for again by whatever loads
   next (`pendingCss`) */
describe('a room whose own styles did not arrive', () => {
  const STYLES = '/assets/PaintRoom-aaaaaaaa.css'
  const load = () => Promise.reject(new Error(`Unable to preload CSS for ${STYLES}`))

  it('is not said to be gone while they are still there: that would load the page again', async () => {
    /* the line drops for both tries and is back for the question */
    answer = () =>
      asked.length < 3
        ? Promise.reject(new TypeError('Failed to fetch'))
        : new Response('', { headers: { 'content-type': 'text/css; charset=utf-8' } })
    await open(load)
    expect(asked.at(-1)).toEqual([STYLES, { method: 'HEAD', cache: 'no-store' }])
    expect(card()).toBe("That page wouldn't start")
  })

  it('and is, when a deploy has taken them, or a page is sent in their place', async () => {
    await open(load)
    expect(card()).toBe('The site updated while you were here')
    cleanup()
    answer = () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    await open(load)
    expect(card()).toBe('The site updated while you were here')
  })
})
