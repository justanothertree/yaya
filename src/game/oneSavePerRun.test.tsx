// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A finished run is saved once, asked of the whole game rather than of a flag.
 *
 * ⚠️ THE GAME LOOP IS AN EFFECT, AND IT RUNS AGAIN WHEN ANYTHING IT READS CHANGES. After the end that
 * still happened — a pause and a resume, a new speed, a name typed — and each time it ticked the dead
 * snake, played its death again and sent the same score again.
 *
 * The board and the renderer are stood in for: a test page has no canvas to paint on, and nothing
 * here may reach the real leaderboard.
 */
const submit = vi.fn(async (entry: { username: string; score: number }) => ({
  outcome: entry ? ('saved' as const) : ('declined' as const),
}))

vi.mock('./leaderboard', async (real) => ({
  ...(await real<typeof import('./leaderboard')>()),
  submitScore: submit,
  fetchLeaderboard: async () => [],
  fetchRankForScore: async () => null,
  fetchTrophiesFor: async () => ({}),
  getNextPlayerIdNumber: async () => null,
}))
vi.mock('./renderer', () => ({
  GameRenderer: class {
    resize() {
      return 360
    }
    draw() {}
    animateDeath() {
      return Promise.resolve()
    }
  },
}))
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => null,
  getSupabaseClientOrNull: () => null,
}))

const { GameManager } = await import('./manager')

/** a game left three steps from its end, which the room picks up where it was: the snake is curled
    round, and is about to run into its own side */
const nearlyOver = (source: 'custom' | 'auto') => {
  localStorage.setItem('snake.playerName', source === 'custom' ? 'Ada' : 'Player7')
  localStorage.setItem('snake.playerName.source', source)
  const body = '3,5 2,5 1,5 1,6 2,6 3,6 4,6 5,6 6,6 6,5 6,4 6,3 6,2 6,1'
  const snake = body.split(' ').map((c) => ({ x: +c[0], y: +c[2] }))
  localStorage.setItem(
    'snake.persist.v1',
    JSON.stringify({
      settings: { grid: 30 },
      snapshot: { snake, dir: { x: 1, y: 0 }, apples: [{ x: 20, y: 20 }], alive: true, ticks: 40 },
      applesEaten: 4,
      score: 4,
    }),
  )
}

const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))

/** play the last step, and let the end happen */
async function playToTheEnd() {
  render(<GameManager />)
  await wait(20)
  fireEvent.click(screen.getByRole('button', { name: 'Play' }))
  await wait(700)
}

beforeEach(() => {
  localStorage.clear()
  submit.mockClear()
})
afterEach(cleanup)

describe('one save for one run', () => {
  it('a name typed after the end does not save the run again, letter by letter', async () => {
    nearlyOver('custom')
    await playToTheEnd()
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({ username: 'Ada', score: 4 }))

    const name = screen.getByPlaceholderText('Your name')
    for (const typed of ['Ad', 'Adu', 'Adul']) {
      fireEvent.change(name, { target: { value: typed } })
      await wait(60)
    }
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('naming the run in the box that asks saves it once, under that name', async () => {
    nearlyOver('auto')
    /* a press that lands on a button and slides off it: the next time the board loses the keys it
       is taken for part of that press, and the game is not paused */
    render(<GameManager />)
    await wait(20)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    await wait(20)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Pause' }))
    await wait(700)
    expect(submit).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Name for the leaderboard'), {
      target: { value: 'Grace' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save it' }))
    await wait(100)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenLastCalledWith(
      expect.objectContaining({ username: 'Grace', score: 4 }),
    )
  })

  it('a new game after that one is saved in its turn', async () => {
    nearlyOver('custom')
    await playToTheEnd()
    expect(submit).toHaveBeenCalledTimes(1)
    /* leave and come back to another game nearly over */
    cleanup()
    nearlyOver('custom')
    await playToTheEnd()
    expect(submit).toHaveBeenCalledTimes(2)
  })
})
