// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The empty stage's ways out, rendered (OPEN-DECISIONS §30e, 4 Dec 2026). stageDoors.test.ts asks
 * WHICH are offered; this asks what pressing one does, and the claim is that each is the 🔊 Sound
 * tab's own control and not a second one: the same hidden file input, the same microphone ask
 * with its "Asking…" and its refusal. The sources are stand-ins; the tap registry is the real one,
 * so "something is playing" is said the way a producer says it.
 */

/** what the microphone ask answers, released by the test */
let micAnswer: (ok: boolean) => void = () => {}
const startLocalMic = vi.fn(() => new Promise<boolean>((r) => (micAnswer = r)))
const playFile = vi.fn<(file: File) => Promise<string | null>>(async () => null)
let reducedMotion = false
/** following somebody else's shared visualiser, and the call that lets go of it */
let following = false
const stopFollowing = vi.fn()

vi.mock('../audio/localMic', () => ({
  localMicOn: () => false,
  monitorOn: () => false,
  setMonitor: () => {},
  startLocalMic: () => startLocalMic(),
  stopLocalMic: () => {},
}))
vi.mock('../audio/musicSource', () => ({
  musicName: () => 'tune.mp3',
  playFile: (f: File) => playFile(f),
  sharedOn: () => false,
  shareTabAudio: async () => null,
  stopMusic: () => {},
  stopShared: () => {},
}))
vi.mock('../audio/mixer', () => ({
  onMixerChange: () => () => {},
  setVolume: () => {},
  volume: () => 1,
}))
vi.mock('../voice/ringtone', () => ({ playCallSound: () => {} }))
vi.mock('../profile/audioBackdrop', () => ({ announceVizPrefs: () => {} }))
vi.mock('../ui/motion', () => ({
  motionReduced: () => reducedMotion,
  onMotionChange: () => () => {},
}))
vi.mock('../party/useSharedWindow', () => ({
  useSharedWindow: () => ({
    available: following,
    sharing: false,
    following,
    followingName: following ? 'Robin' : '',
    offers: [],
    push: () => {},
    share: () => {},
    stopSharing: () => {},
    follow: () => {},
    stopFollowing: () => stopFollowing(),
  }),
}))

const { hasTap, registerTap } = await import('../audio/audioTap')
const { AudioVisualizer } = await import('./AudioVisualizer')

/** the buttons drawn over the picture, by the words on them */
const stage = () => document.querySelector<HTMLElement>('.viz-start')
const onStage = () =>
  [...(stage()?.querySelectorAll<HTMLElement>('button, a') ?? [])].map((el) => el.textContent)
const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')!
/** the synth's analyser, at whatever level the test says the instrument is making right now */
function instrument(level: number) {
  const at = { level }
  const node = {
    fftSize: 2048,
    frequencyBinCount: 1024,
    getByteFrequencyData: () => {},
    getByteTimeDomainData: () => {},
    getFloatTimeDomainData: (into: Float32Array) => into.fill(at.level),
  } as unknown as AnalyserNode
  return { at, node }
}
const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })

/** every press of a file input opens the browser's picker: which input, in order */
let opened: HTMLInputElement[] = []
const realClick = HTMLInputElement.prototype.click

beforeEach(() => {
  localStorage.clear()
  reducedMotion = false
  following = false
  stopFollowing.mockClear()
  startLocalMic.mockClear()
  playFile.mockClear()
  opened = []
  HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
    if (this.type === 'file') opened.push(this)
    else realClick.call(this)
  }
})
afterEach(() => {
  cleanup()
  HTMLInputElement.prototype.click = realClick
  act(() => {
    registerTap('music', null)
    registerTap('peers', null)
    registerTap('ring', null)
    registerTap('instrument', null)
  })
})

describe('an empty stage', () => {
  it('a first visit is offered a track, the mic and the instrument, with the tray on Modes', () => {
    render(<AudioVisualizer />)
    expect(onStage()).toEqual(['🎵 Open a track', '🎤 My mic', '🎹 Play the instrument'])
    /* the tray opens on ◉ Modes, so none of these is on screen anywhere else */
    expect(screen.getByRole('tab', { name: /Modes/ }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getAllByRole('button', { name: '🎵 Open a track' })).toHaveLength(1)
    /* one short line above them: the three buttons are the rest of the old sentence */
    expect(document.querySelector('.viz-start-say')!.textContent).toBe(
      'Nothing playing on anything yet.',
    )
  })

  it('pressing one lets go of a shared visualiser, as touching the tray does', () => {
    following = true
    render(<AudioVisualizer />)
    expect(stopFollowing).not.toHaveBeenCalled()
    fireEvent.pointerDown(within(stage()!).getByRole('button', { name: '🎵 Open a track' }))
    expect(stopFollowing).toHaveBeenCalledTimes(1)
    /* and from the keyboard, which never sends a pointer event */
    fireEvent.keyDown(within(stage()!).getByRole('link', { name: '🎹 Play the instrument' }), {
      key: 'Enter',
    })
    expect(stopFollowing).toHaveBeenCalledTimes(2)
  })

  it('the instrument is a door to the Instrument room', () => {
    render(<AudioVisualizer />)
    const door = within(stage()!).getByRole('link', { name: '🎹 Play the instrument' })
    expect(door.getAttribute('href')).toBe('#instrument')
  })

  it('Open a track opens the picker the Sound tab opens, and a chosen file is played', async () => {
    render(<AudioVisualizer />)
    fireEvent.click(within(stage()!).getByRole('button', { name: '🎵 Open a track' }))
    expect(opened).toEqual([picker()])
    expect(picker().accept).toBe('audio/*')

    /* the Sound tab's own button, pressed next, opens that very input — one picker, not two */
    fireEvent.click(screen.getByRole('tab', { name: /Sound/ }))
    const inTray = screen
      .getAllByRole('button', { name: '🎵 Open a track' })
      .find((b) => !stage()!.contains(b))!
    fireEvent.click(inTray)
    expect(opened).toEqual([picker(), picker()])
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(1)

    const file = new File(['x'], 'tune.mp3', { type: 'audio/mpeg' })
    Object.defineProperty(picker(), 'files', { configurable: true, value: [file] })
    fireEvent.change(picker())
    await settle()
    expect(playFile).toHaveBeenCalledTimes(1)
    expect(playFile.mock.calls[0][0]).toBe(file)
  })

  it('a track the browser refuses says so on the stage, and once with the Sound tab open', async () => {
    playFile.mockResolvedValueOnce('That file would not play.')
    render(<AudioVisualizer />)
    fireEvent.click(within(stage()!).getByRole('button', { name: '🎵 Open a track' }))
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' })
    Object.defineProperty(picker(), 'files', { configurable: true, value: [file] })
    fireEvent.change(picker())
    await settle()
    /* the tray is on ◉ Modes, so the stage is the only place left to say it */
    expect(stage()!.textContent).toContain('That file would not play.')
    expect(onStage()).toEqual(['🎵 Open a track', '🎤 My mic', '🎹 Play the instrument'])
    /* the Sound tab's own note says it there, and the stage stops repeating it */
    fireEvent.click(screen.getByRole('tab', { name: /Sound/ }))
    expect(document.body.textContent!.match(/That file would not play\./g)).toHaveLength(1)
    expect(stage()!.textContent).not.toContain('That file would not play.')
  })

  it('My mic asks the browser once, says Asking…, and a refusal keeps the other ways out', async () => {
    render(<AudioVisualizer />)
    fireEvent.click(within(stage()!).getByRole('button', { name: '🎤 My mic' }))
    expect(startLocalMic).toHaveBeenCalledTimes(1)
    const asking = within(stage()!).getByRole('button', { name: 'Asking…' })
    expect((asking as HTMLButtonElement).disabled).toBe(true)

    await act(async () => {
      micAnswer(false)
      await Promise.resolve()
    })
    /* refused: nothing is live and the source is the mic now — still a stage with buttons on it */
    expect(onStage()).toEqual(['🎵 Open a track', '🎤 My mic'])
    expect(stage()!.textContent).toContain('The browser said no to the microphone.')
    /* and it is the Sound tab's own choice that was made: its My mic chip is the pressed one */
    fireEvent.click(screen.getByRole('tab', { name: /Sound/ }))
    expect(screen.getByRole('button', { name: 'My mic' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('the buttons go as soon as anything plays, and are not left on the page to be pressed', () => {
    render(<AudioVisualizer />)
    expect(stage()).not.toBeNull()
    act(() => registerTap('music', {} as AnalyserNode))
    expect(stage()).toBeNull()
    expect(screen.queryByRole('button', { name: '🎵 Open a track' })).toBeNull()
    expect(screen.queryByRole('link', { name: '🎹 Play the instrument' })).toBeNull()
    /* and they come back when it stops, since the stage is empty again */
    act(() => registerTap('music', null))
    expect(onStage()).toEqual(['🎵 Open a track', '🎤 My mic', '🎹 Play the instrument'])
  })

  it('a source live somewhere else is something playing: the line stays, the buttons do not', () => {
    localStorage.setItem('viz_src_v1', 'music')
    act(() => registerTap('peers', {} as AnalyserNode))
    render(<AudioVisualizer />)
    expect(stage()).toBeNull()
    expect(document.querySelector('.viz-still')?.textContent).toBe(
      'Nothing playing on Music yet. Drop a track anywhere on this page.',
    )
  })

  it('says it once: the line along the bottom is not drawn under the buttons as well', () => {
    render(<AudioVisualizer />)
    expect(document.querySelector('.viz-still')).toBeNull()
    expect(document.body.textContent!.match(/Nothing playing/g)).toHaveLength(1)
  })

  it('the line is on the picture, not over the tray under it', () => {
    render(<AudioVisualizer embedded />)
    const line = document.querySelector('.viz-still')!
    expect(document.querySelector('.viz-controls')).not.toBeNull()
    expect(line.closest('.viz-surface')).not.toBeNull()
  })

  it('the Instrument room’s own panel keeps its one line and gets no buttons', () => {
    render(<AudioVisualizer embedded />)
    expect(stage()).toBeNull()
    expect(document.querySelector('.viz-still')?.textContent).toBe(
      'Nothing playing on Instrument yet. Play a key.',
    )
  })

  it('with animations off the stage says it is paused, and offers nothing to start', () => {
    reducedMotion = true
    render(<AudioVisualizer />)
    expect(stage()).toBeNull()
    expect(document.querySelector('.viz-still')?.textContent).toMatch(/^Paused/)
  })

  /* With no buttons on the stage there is nothing to put the sentence beside, and these three
     drop a file all the same: the Instrument room's panel, animations off, and a stage some
     other source counts as playing on. Each must still say the press was heard. */
  it.each([
    ['the Instrument room’s own panel', () => render(<AudioVisualizer embedded />)],
    [
      'animations off',
      () => {
        reducedMotion = true
        render(<AudioVisualizer />)
      },
    ],
    [
      'the instrument counted as playing',
      () => {
        act(() => registerTap('instrument', instrument(0.3).node))
        render(<AudioVisualizer />)
      },
    ],
  ])('a track the browser refuses says so with no buttons offered: %s', async (_, open) => {
    playFile.mockResolvedValueOnce('That file would not play.')
    open()
    expect(stage()).toBeNull()
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' })
    fireEvent.drop(document.querySelector('.viz-stage')!, { dataTransfer: { files: [file] } })
    await settle()
    expect(playFile).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.viz-still')?.textContent).toContain('That file would not play.')
    expect(document.body.textContent!.match(/That file would not play\./g)).toHaveLength(1)
  })
})

/**
 * ⚠️ EVERY VISIT ARMS THE RINGTONE AT ITS FIRST PRESS, AND THE RING'S TAP NEVER GOES. App runs
 * `armRingtone()` for everybody; its window listener on pointerdown and keydown builds the ring's
 * bus and registers it as 'ring' (ringtone.ts `audio()`), and nothing takes it away. The block
 * above mocks the ringtone whole, so that tap was never there — while on the site it is there
 * from the first click on, and the stage counted it as something playing: no ways out after a
 * click in the nav, and on a cold load the first press took its own button away before the click.
 */
describe('with the ringtone armed, as every visit has it after one press', () => {
  /** enough of an analyser for the registry and the draw loop; it never sounds */
  const silentBus = () =>
    ({
      fftSize: 1024,
      frequencyBinCount: 512,
      connect: () => {},
      getByteFrequencyData: () => {},
      getByteTimeDomainData: () => {},
    }) as unknown as AnalyserNode
  const allThree = ['🎵 Open a track', '🎤 My mic', '🎹 Play the instrument']
  const ringSays = 'Nothing playing on Ringtone yet. Try the ringtone below.'
  const say = () => document.querySelector('.viz-start-say')?.textContent

  /**
   * The real ringtone module over a stand-in AudioContext, armed as App arms it, so the
   * registration is the module's own and arrives where it does on the site: in the window's
   * pointerdown or keydown, mid-press.
   *
   * ⚠️ A FRESH COPY EACH TIME. The module builds its bus once and keeps it, so a second
   * armRingtone from one copy never registers again after afterEach has taken the tap away, and
   * every test but the first would be about nothing. The query copies ringtone.ts alone; what it
   * imports carries no query, so it registers in the very registry the room reads.
   */
  let copies = 0
  async function armForReal(): Promise<() => void> {
    const had = Object.getOwnPropertyDescriptor(window, 'AudioContext')
    class SuspendedContext {
      state = 'suspended'
      destination = {}
      createAnalyser = silentBus
      resume() {
        this.state = 'running'
        return Promise.resolve()
      }
    }
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: SuspendedContext })
    const { armRingtone } = await vi.importActual<typeof import('../voice/ringtone')>(
      `../voice/ringtone?copy=${++copies}`,
    )
    const disarm = armRingtone()
    return () => {
      disarm()
      if (had) Object.defineProperty(window, 'AudioContext', had)
      else delete (window as { AudioContext?: unknown }).AudioContext
    }
  }

  it('on a cold load, the press that arms it still lands: Open a track opens the picker', async () => {
    const restore = await armForReal()
    try {
      render(<AudioVisualizer />)
      expect(hasTap('ring')).toBe(false)
      const open = within(stage()!).getByRole('button', { name: '🎵 Open a track' })
      fireEvent.pointerDown(open)
      /* the press armed it, the way it does on the site — or this test is about nothing */
      expect(hasTap('ring')).toBe(true)
      expect(open.isConnected).toBe(true)
      fireEvent.click(open)
      expect(opened).toEqual([picker()])
      expect(onStage()).toEqual(allThree)
    } finally {
      restore()
    }
  })

  it('on a cold load from the keyboard, the Tab that arms it leaves the ways out to land on', async () => {
    const restore = await armForReal()
    try {
      render(<AudioVisualizer />)
      expect(hasTap('ring')).toBe(false)
      const open = within(stage()!).getByRole('button', { name: '🎵 Open a track' })
      /* Tab onto them is a keydown first, on the page itself on a cold load */
      fireEvent.keyDown(document.body, { key: 'Tab' })
      expect(hasTap('ring')).toBe(true)
      expect(open.isConnected).toBe(true)
      expect(onStage()).toEqual(allThree)
      expect(say()).toBe('Nothing playing on anything yet.')
    } finally {
      restore()
    }
  })

  it('chosen as the source on a cold load, its ways out survive the press that arms it', async () => {
    localStorage.setItem('viz_src_v1', 'ring')
    const restore = await armForReal()
    try {
      render(<AudioVisualizer />)
      expect(hasTap('ring')).toBe(false)
      expect(onStage()).toEqual(['🎵 Open a track', '🎤 My mic'])
      expect(say()).toBe(ringSays)
      const open = within(stage()!).getByRole('button', { name: '🎵 Open a track' })
      fireEvent.pointerDown(open)
      expect(hasTap('ring')).toBe(true)
      expect(open.isConnected).toBe(true)
      fireEvent.click(open)
      expect(opened).toEqual([picker()])
      expect(say()).toBe(ringSays)
    } finally {
      restore()
    }
  })

  it('armed before the room opens, the ways out are still offered and still work', () => {
    /* a click in the nav on the way here: registered as the module above leaves it */
    act(() => registerTap('ring', silentBus()))
    render(<AudioVisualizer />)
    expect(onStage()).toEqual(allThree)
    expect(say()).toBe('Nothing playing on anything yet.')
    fireEvent.click(within(stage()!).getByRole('button', { name: '🎵 Open a track' }))
    expect(opened).toEqual([picker()])
    /* and the tray agrees with the stage: All is not lit, and says nothing is playing */
    fireEvent.click(screen.getByRole('tab', { name: /Sound/ }))
    const all = screen.getByRole('button', { name: /^All/ })
    expect(all.getAttribute('title')).toBe('Nothing playing yet')
    expect(document.querySelectorAll('[aria-label="Sound source"] .viz-dot.is-live')).toHaveLength(
      0,
    )
  })

  it('the empty stage still says so: the Instrument room’s line, and a tray that stays put', () => {
    act(() => registerTap('ring', silentBus()))
    render(<AudioVisualizer embedded />)
    expect(document.querySelector('.viz-still')?.textContent).toBe(
      'Nothing playing on Instrument yet. Play a key.',
    )
    cleanup()
    /* the controls duck away only over something worth watching (IDLE_MS is 2.6s) */
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      render(<AudioVisualizer />)
      act(() => vi.advanceTimersByTime(4000))
      expect(document.querySelector('.viz-wrap')!.classList.contains('is-bare')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  /**
   * Its tap is there all visit, sounding or not, so the registry cannot say whether it rings: the
   * stage says what its chip in the tray says, and that is "nothing playing". Answering from the
   * registry instead is what took the ways out away mid-press in the cold-load test above.
   */
  it('chosen as the source and armed, the ringtone reads silent on the stage as on its chip', () => {
    localStorage.setItem('viz_src_v1', 'ring')
    act(() => registerTap('ring', silentBus()))
    render(<AudioVisualizer />)
    expect(onStage()).toEqual(['🎵 Open a track', '🎤 My mic'])
    expect(say()).toBe(ringSays)
    fireEvent.click(screen.getByRole('tab', { name: /Sound/ }))
    const chip = within(screen.getByRole('group', { name: 'Sound source' })).getByRole('button', {
      name: 'Ringtone',
    })
    expect(chip.getAttribute('title')).toBe('Nothing playing')
    cleanup()
    /* nor do the controls duck away over it */
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      render(<AudioVisualizer />)
      act(() => vi.advanceTimersByTime(4000))
      expect(document.querySelector('.viz-wrap')!.classList.contains('is-bare')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

/**
 * ⚠️ THE INSTRUMENT'S TAP OUTLIVES ITS SOUND. The synth registers at the first note played
 * anywhere (the home page's keys, its sequencer) and is taken away only when the Instrument room
 * unmounts, so one note on the home page left this stage playing over silence for the rest of the
 * visit (OPEN-DECISIONS §33 item 3).
 */
describe('after a note played on another page', () => {
  const allThree = ['🎵 Open a track', '🎤 My mic', '🎹 Play the instrument']
  const bare = () => document.querySelector('.viz-wrap')!.classList.contains('is-bare')

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'],
    })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('a silent instrument is an empty stage: the ways out are offered and the tray stays', () => {
    act(() => registerTap('instrument', instrument(0).node))
    render(<AudioVisualizer />)
    expect(onStage()).toEqual(allThree)
    act(() => vi.advanceTimersByTime(10_000))
    expect(onStage()).toEqual(allThree)
    expect(bare()).toBe(false)
    fireEvent.click(screen.getByRole('tab', { name: /Sound/ }))
    const chip = within(screen.getByRole('group', { name: 'Sound source' })).getByRole('button', {
      name: 'Instrument',
    })
    expect(chip.getAttribute('title')).toBe('Nothing playing')
  })

  it('one that is sounding is something playing, from the first paint', () => {
    act(() => registerTap('instrument', instrument(0.2).node))
    render(<AudioVisualizer />)
    expect(stage()).toBeNull()
    /* and a quiet one is still playing: a held pad fading out is not silence */
    cleanup()
    act(() => registerTap('instrument', instrument(0.004).node))
    render(<AudioVisualizer />)
    expect(stage()).toBeNull()
  })

  it('a rest does not empty the stage, and stopping does', () => {
    const synth = instrument(0.2)
    act(() => registerTap('instrument', synth.node))
    render(<AudioVisualizer />)
    act(() => vi.advanceTimersByTime(1000))
    synth.at.level = 0
    /* a bar's rest at 80 bpm */
    act(() => vi.advanceTimersByTime(3000))
    expect(stage()).toBeNull()
    synth.at.level = 0.2
    act(() => vi.advanceTimersByTime(200))
    synth.at.level = 0
    act(() => vi.advanceTimersByTime(3000))
    expect(stage()).toBeNull()
    act(() => vi.advanceTimersByTime(3000))
    expect(onStage()).toEqual(allThree)
    /* and the next note fills it again */
    synth.at.level = 0.2
    act(() => vi.advanceTimersByTime(100))
    expect(stage()).toBeNull()
  })

  it('the Instrument room’s own panel is settled by its first note, not by every rest', () => {
    const line = () => document.querySelector('.viz-still')
    const synth = instrument(0)
    act(() => registerTap('instrument', synth.node))
    render(<AudioVisualizer embedded />)
    expect(line()?.textContent).toBe('Nothing playing on Instrument yet. Play a key.')
    synth.at.level = 0.2
    act(() => vi.advanceTimersByTime(100))
    expect(line()).toBeNull()
    synth.at.level = 0
    act(() => vi.advanceTimersByTime(60_000))
    expect(line()).toBeNull()
  })

  it('stops listening when the tap goes and when the room does', () => {
    render(<AudioVisualizer />)
    const before = vi.getTimerCount()
    act(() => registerTap('instrument', instrument(0).node))
    expect(vi.getTimerCount()).toBe(before + 1)
    act(() => registerTap('instrument', null))
    expect(vi.getTimerCount()).toBe(before)
    expect(onStage()).toEqual(allThree)
  })
})

/**
 * What is watched beside the keys: the Instrument, until somebody picks something else there. The
 * page's own choice is another one, kept apart (Gemini's playtest, 22 Dec 2026: the room opened on
 * Ringtone, because Ringtone had once been pressed on the Visualiser's page).
 */
describe('beside the keys', () => {
  const PAGE = 'viz_src_v1'
  const KEYS = 'viz_src_inst_v1'
  /** the one source lit in 🔊 Sound */
  const lit = () => {
    fireEvent.click(screen.getByRole('tab', { name: /Sound/ }))
    const row = within(screen.getByRole('group', { name: 'Sound source' }))
    const on = row.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')
    expect(on).toHaveLength(1)
    return on[0].textContent
  }
  const pick = (name: RegExp) => {
    fireEvent.click(screen.getByRole('tab', { name: /Sound/ }))
    const row = within(screen.getByRole('group', { name: 'Sound source' }))
    fireEvent.click(row.getByRole('button', { name }))
  }
  /** the room's panel, and the window popped out of it */
  const both = [
    ['the panel', <AudioVisualizer embedded />],
    ['the window popped out of it', <AudioVisualizer besideKeys />],
  ] as const

  it.each(both)('%s opens on the Instrument whatever the page was left on', (_name, el) => {
    for (const left of ['ring', 'all', 'mic', null]) {
      if (left) localStorage.setItem(PAGE, left)
      else localStorage.removeItem(PAGE)
      render(el)
      expect(lit()).toMatch(/Instrument/)
      cleanup()
      /* opening it is not a choice, on either side */
      expect(localStorage.getItem(PAGE)).toBe(left)
      expect(localStorage.getItem(KEYS)).toBeNull()
    }
  })

  it.each(both)('%s remembers a source picked in it, and the page keeps its own', (_name, el) => {
    localStorage.setItem(PAGE, 'music')
    for (const [name, id] of [
      [/^All/, 'all'],
      [/Ringtone/, 'ring'],
      [/My mic/, 'mic'],
      [/Instrument/, 'instrument'],
    ] as const) {
      render(el)
      pick(name)
      cleanup()
      expect([localStorage.getItem(KEYS), localStorage.getItem(PAGE)]).toEqual([id, 'music'])
      render(el)
      expect(lit()).toMatch(name)
      cleanup()
    }
    render(<AudioVisualizer />)
    expect(lit()).toMatch(/Music/)
  })

  it('a pick on the page is not the panel’s', () => {
    render(<AudioVisualizer />)
    pick(/Ringtone/)
    cleanup()
    expect(localStorage.getItem(PAGE)).toBe('ring')
    render(<AudioVisualizer embedded />)
    expect(lit()).toMatch(/Instrument/)
  })

  it('a track opened there is watched, and is gone from the panel when it is next opened', async () => {
    render(<AudioVisualizer embedded />)
    const file = new File(['x'], 'tune.mp3', { type: 'audio/mpeg' })
    fireEvent.drop(document.querySelector('.viz-stage')!, { dataTransfer: { files: [file] } })
    await settle()
    expect(lit()).toMatch(/Music/)
    cleanup()
    expect(localStorage.getItem(KEYS)).toBeNull()
    render(<AudioVisualizer embedded />)
    expect(lit()).toMatch(/Instrument/)
  })

  it('a stored name no source has any more opens on the Instrument', () => {
    localStorage.setItem(KEYS, 'gramophone')
    render(<AudioVisualizer embedded />)
    expect(lit()).toMatch(/Instrument/)
  })

  it('the popped-out window says where to play, since it follows you off the page', () => {
    render(<AudioVisualizer besideKeys />)
    expect(document.body.textContent).toContain('Nothing playing on Instrument yet.')
    expect(document.body.textContent).not.toContain('Open the Instrument page')
  })
})
