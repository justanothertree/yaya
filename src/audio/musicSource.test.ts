import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** Opening a second track while the first is still starting. */

vi.mock('./audioTap', () => ({ registerTap: () => {} }))
vi.mock('./mixer', () => ({
  makeGain: () => ({ connect: () => {}, disconnect: () => {} }),
  releaseGain: () => {},
}))
vi.mock('./context', () => ({
  sharedCtx: () => ({
    resume: async () => {},
    createMediaElementSource: () => ({ connect: () => {} }),
    createAnalyser: () => ({}),
  }),
}))

/** an audio element whose play() waits to be let go, and is refused by a pause, as a browser's is */
class Player {
  static all: Player[] = []
  src = ''
  playing = false
  begin = () => {}
  private refuse = () => {}
  constructor() {
    Player.all.push(this)
  }
  play() {
    return new Promise<void>((yes, no) => {
      this.begin = () => {
        this.playing = true
        yes()
      }
      this.refuse = () => no(new DOMException('interrupted', 'AbortError'))
    })
  }
  pause() {
    this.playing = false
    this.refuse()
  }
}

const file = (name: string) => ({ name }) as File
const turn = () => new Promise((r) => setTimeout(r, 0))
let music: typeof import('./musicSource')

beforeEach(async () => {
  Player.all = []
  vi.stubGlobal('Audio', Player)
  vi.stubGlobal('window', new EventTarget())
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
  vi.resetModules()
  music = await import('./musicSource')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('keeps the second track, and says nothing went wrong with the first', async () => {
  const first = music.playFile(file('one.mp3'))
  await turn()
  const second = music.playFile(file('two.mp3'))
  await turn()
  Player.all[1].begin()
  expect(await first).toBeNull()
  expect(await second).toBeNull()
  expect(music.musicName()).toBe('two.mp3')
  expect(Player.all[1].playing).toBe(true)
})

it('still says so when a track will not play', async () => {
  const only = music.playFile(file('bad.mp3'))
  await turn()
  /* the browser's own refusal, with nobody having stopped it */
  ;(Player.all[0] as unknown as { refuse: () => void }).refuse()
  expect(await only).toBe('That file would not play.')
  expect(music.musicEl()).toBeNull()
})
