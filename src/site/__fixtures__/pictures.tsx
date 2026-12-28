/**
 * The front door's pictures, already fetched, for a test file that is not about the fetching.
 *
 * The creatures, the park's ground and the measuring ahead of a press live in drawn.tsx, which the
 * page asks for after its first paint. React shows a fetched component's stand-in the first time
 * that component is ever rendered, even when its module is already in memory, and only the first
 * time: after that every render has the real thing in it straight away. So a file that calls
 * this once, before its first test, sees the page as a visitor has it a second after it is up —
 * in every test, and not from whichever test the import happened to land in.
 *
 * landing.pictures.test.tsx is the file about the second before, and does not call this.
 *
 * ⚠️ IT CHECKS ITS OWN WORK. A helper that quietly fetched nothing would leave every file that
 * uses it testing a page of empty boxes, and most of them would pass. So it ends by rendering the
 * creature again and asking whether it took its turn in that very render, which only the real
 * component does.
 *
 * ⚠️ AND IT LEAVES THE IDLE QUEUE EMPTY AND STOPPED. inTurn.ts keeps one list for the whole page
 * and believes it is running until a turn finds the list empty. A turn still owed here would be
 * owed to a browser the next test has replaced, and the queue would never ask that test's.
 */
import { act, cleanup, render } from '@testing-library/react'
import { HomeMinion } from '../HomeMinion'
import { HomeParkArt } from '../HomeParkArt'
import { MinionParts } from '../MinionParts'

export async function picturesFetched(): Promise<void> {
  const had = window.requestIdleCallback
  const idle: Array<() => void> = []
  window.requestIdleCallback = ((run: () => void) => idle.push(run)) as typeof had
  const drain = () => {
    for (let n = 0; idle.length && n < 200; n++) act(() => idle.shift()?.())
  }
  try {
    /* each of the three things the page fetches, rendered once so that each has been through its
       stand-in; the import is awaited inside `act` so React is still listening when it lands */
    await act(async () => {
      render(
        <>
          <MinionParts />
          <HomeParkArt label="A park" />
        </>,
      )
      await import('../drawn')
      await new Promise((done) => setTimeout(done, 0))
    })
    cleanup()
    drain()

    /* the check: a creature rendered now is the real one in its first render, so it has already
       asked for its turn before `render` returns */
    render(<HomeMinion />)
    if (idle.length !== 1)
      throw new Error('picturesFetched: the front door’s pictures are still stand-ins')
    cleanup()
    drain()
  } finally {
    if (had) window.requestIdleCallback = had
    else delete (window as { requestIdleCallback?: unknown }).requestIdleCallback
  }
}
