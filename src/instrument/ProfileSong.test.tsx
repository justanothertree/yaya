// @vitest-environment happy-dom
import { StrictMode, useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { profileServerDouble } from '../dev/profileServerDouble'

/**
 * 🎵 Put it on my profile, from its button to the page it lands on: the real name box, the real
 * page writer, and the faithful double of the server in place of the client.
 */
type Session = { user: { id: string }; access_token: string } | null
const sb = vi.hoisted(() => ({
  session: null as Session,
  rpc: null as unknown as (fn: string, args: object, token: string) => Promise<unknown>,
}))
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: sb.session } }) },
    rpc: (fn: string, args: object) => ({
      setHeader: (_: string, bearer: string) => {
        const answer = sb.rpc(fn, args, bearer.replace('Bearer ', ''))
        return Object.assign(answer, { abortSignal: () => answer })
      },
    }),
  }),
}))

const { ProfileSong } = await import('./ProfileSong')
const { setSongName, songName } = await import('./songName')
const { addPatternLayer, loadSong, loopState, subscribeLoop } = await import('../audio/looper')
const { dropWriters } = await import('../profile/writerRegistry')

let srv: ReturnType<typeof profileServerDouble>
const as = (uid: string) => (sb.session = { user: { id: uid }, access_token: `tok-${uid}` })
const confirmIt = vi.fn<(question: string) => boolean>()

function Room({ username = 'ann' as string | null }) {
  const loop = useSyncExternalStore(subscribeLoop, loopState)
  return (
    <StrictMode>
      <ProfileSong loop={loop} username={username} confirmIt={confirmIt} />
    </StrictMode>
  )
}

const play = () =>
  act(() => {
    addPatternLayer(
      [
        { t: 0, on: true, midi: 60 },
        { t: 0.4, on: false, midi: 60 },
      ],
      2,
      'four',
    )
  })

/** a second part, so the song is not the one it was */
const playLow = () =>
  act(() => {
    addPatternLayer([{ t: 0, on: true, midi: 48 }], 2, 'low', { mark: '-bass:' })
  })

beforeEach(() => {
  srv = profileServerDouble()
  srv.member('u-ann', 'ann')
  srv.member('u-bo', 'bo')
  sb.rpc = (fn, args, token) => srv.rpc(fn, args as Record<string, unknown>, token)
  as('u-ann')
  localStorage.clear()
  confirmIt.mockClear().mockReturnValue(true)
  loadSong(120, 2, [])
  setSongName(null)
  play()
})
afterEach(() => {
  cleanup()
  dropWriters()
})

const opener = () => screen.getByRole('button', { name: /Put it on my profile/ })
const box = () => screen.queryByRole('textbox', { name: 'Name on your page' }) as HTMLInputElement
const status = () => document.querySelector('.inst-profile-said')!.textContent
const open = async () => {
  await act(async () => {
    fireEvent.click(opener())
  })
}
const save = async (name?: string) => {
  if (name !== undefined) fireEvent.change(box(), { target: { value: name } })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  })
}
/** the names in the song block of somebody's page */
const songsOf = (uid: string) =>
  srv
    .pageOf(uid)
    .filter((b) => b.block_type === 'song')
    .flatMap((b) => (b.config.songs as { name: string }[]).map((s) => s.name))

it('asks for the name in the page, and the song is on the profile under it', async () => {
  const native = vi.fn()
  vi.stubGlobal('prompt', native)
  setSongName('Funk sketch')
  render(<Room />)
  await open()
  expect(box().value).toBe('Funk sketch')
  expect(srv.log, 'opening the box writes nothing').toEqual([])
  await save('Funk, finished')
  await vi.waitFor(() => expect(songsOf('u-ann')).toEqual(['Funk, finished']))
  expect(status()).toMatch(/^Added “Funk, finished”/)
  expect(box()).toBeNull()
  /* the song in the room goes by the name it was put up under */
  expect(songName()).toBe('Funk, finished')
  expect(native).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

it('a no to replacing keeps the page as it is, and the box with the name in it', async () => {
  render(<Room />)
  await open()
  await save('One')
  await vi.waitFor(() => expect(status()).toMatch(/^Added/))
  const page = JSON.stringify(srv.pageOf('u-ann'))
  playLow()
  confirmIt.mockReturnValue(false)
  await open()
  await save()
  await vi.waitFor(() => expect(status()).toBe('Your page is as it was.'))
  expect(confirmIt).toHaveBeenCalledWith('Replace “One” on your page with this?')
  expect(JSON.stringify(srv.pageOf('u-ann'))).toBe(page)
  expect(box().value).toBe('One')
  /* and a yes the second time goes through from the same box */
  confirmIt.mockReturnValue(true)
  await save()
  await vi.waitFor(() => expect(status()).toMatch(/^Updated “One”/))
  expect(JSON.stringify(srv.pageOf('u-ann'))).not.toBe(page)
  expect(songsOf('u-ann')).toEqual(['One'])
  expect(box()).toBeNull()
})

it('signed in as somebody else by the time it is saved: nobody’s page is written', async () => {
  render(<Room />)
  await open()
  as('u-bo')
  await save('Mine')
  await vi.waitFor(() =>
    expect(status()).toBe('You’re signed in as someone else now. Nothing was saved.'),
  )
  expect(srv.calls('save_my_profile_blocks')).toEqual([])
  expect([songsOf('u-ann'), songsOf('u-bo')]).toEqual([[], []])
  expect(box().value).toBe('Mine')
})

it('this tab hearing it is somebody else takes the box and what was said with it', async () => {
  const { rerender } = render(<Room />)
  await open()
  await save('Sunday')
  await vi.waitFor(() => expect(status()).toMatch(/^Added “Sunday”/))
  await open()
  /* one of Ann's still on its way as Bo arrives */
  let answer!: () => void
  const held = new Promise<void>((r) => (answer = r))
  const rpc = sb.rpc
  sb.rpc = async (...a) => (await held, rpc(...a))
  await save('Monday')
  expect(screen.getByText('Putting it on your page…')).toBeTruthy()
  as('u-bo')
  /* nobody, for a moment: see useMe */
  rerender(<Room username={null} />)
  rerender(<Room username="bo" />)
  expect([box(), status()]).toEqual([null, ''])
  sb.rpc = rpc
  await act(async () => {
    answer()
    await new Promise((r) => setTimeout(r, 20))
  })
  /* already sent, so it is on the page it was sent to, and Bo is told nothing about it */
  expect([songsOf('u-ann'), songsOf('u-bo')]).toEqual([['Sunday', 'Monday'], []])
  expect(status()).toBe('')
  await open()
  await save('Bo’s')
  await vi.waitFor(() => expect(songsOf('u-bo')).toEqual(['Bo’s']))
  expect(songsOf('u-ann')).toEqual(['Sunday', 'Monday'])
})

it('your own handle changing leaves the box and the name in it', async () => {
  const { rerender } = render(<Room />)
  await open()
  fireEvent.change(box(), { target: { value: 'Half typ' } })
  rerender(<Room username="ann2" />)
  expect(box().value).toBe('Half typ')
})

it('a session that has run out is said at the press, before a name is typed', async () => {
  sb.session = null
  render(<Room />)
  await open()
  expect(status()).toBe('Sign in again to put it on your page.')
  await save('Mine')
  expect(status()).toBe('Sign in again to put it on your page.')
  expect(srv.log).toEqual([])
  expect(box().value).toBe('Mine')
  /* signed in again, or the network back: the box is still there with the name in it */
  as('u-ann')
  await save()
  await vi.waitFor(() => expect(songsOf('u-ann')).toEqual(['Mine']))
})

it('a press that found nobody does not put a song on the page of whoever signs in next', async () => {
  sb.session = null
  render(<Room />)
  await open()
  /* in another tab, and this one has not heard yet: it still says it is Ann's */
  as('u-bo')
  await save('Mine')
  await vi.waitFor(() => expect(status()).toMatch(/^Your page isn’t under that name any more/))
  expect(srv.calls('save_my_profile_blocks')).toEqual([])
})

it('what is put up is the song at Save, not the one there when the box opened', async () => {
  render(<Room />)
  await open()
  playLow()
  await save('Both')
  await vi.waitFor(() => expect(songsOf('u-ann')).toEqual(['Both']))
  const [block] = srv.pageOf('u-ann')
  expect(JSON.stringify(block.config)).toContain('48')
})

it('offers nothing to press with no notes, and nothing at all with no profile', () => {
  act(() => loadSong(120, 2, []))
  const { rerender } = render(<Room />)
  expect((opener() as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText('Play or draw some notes first.')).toBeTruthy()
  rerender(<Room username={null} />)
  expect(screen.queryByRole('button')).toBeNull()
})
