/**
 * The front door's pictures, already fetched, for a test file that is not about the fetching.
 *
 * The creatures and the park's ground live in drawn.tsx, which the page asks for on its own and
 * does not wait for. React shows a fetched component's stand-in the first time that component is
 * ever rendered, even when its module is already in memory, and only the first time: after that
 * every render has the real thing in it straight away. So a file that calls this once, before
 * its first test, sees the page as a visitor has it a second after it is up — in every test, and
 * not from whichever test the import happened to land in.
 *
 * landing.pictures.test.tsx is the file about the second before, and does not call this.
 *
 * ⚠️ IT CHECKS ITS OWN WORK. A helper that quietly fetched nothing would leave every file that
 * uses it testing a page of empty boxes, and most of them would pass. So it ends by rendering the
 * creature again and asking whether what came out is the drawn one, in that very render.
 */
import { act, cleanup, render } from '@testing-library/react'
import { HomeMinion } from '../HomeMinion'
import { HomeParkArt } from '../HomeParkArt'

export async function picturesFetched(): Promise<void> {
  /* each of the two things the page fetches, rendered once so that each has been through its
     stand-in; the import is awaited inside `act` so React is still listening when it lands */
  await act(async () => {
    render(
      <>
        <HomeMinion />
        <HomeParkArt label="A park" />
      </>,
    )
    await import('../drawn')
    await new Promise((done) => setTimeout(done, 0))
  })
  cleanup()

  /* the check: a creature rendered now is the real one in its first render */
  const { container } = render(<HomeMinion />)
  const drawn = container.querySelector('.home-minion canvas:not(.home-minion-wait)')
  cleanup()
  if (!drawn) throw new Error('picturesFetched: the front door’s pictures are still stand-ins')
}
