/**
 * When the front page asks for the synth, and what happens when the file does not come.
 *
 * ⚠️ TWO THINGS homeSynth.ts SAID IT DID AND DID NOT, both read out of the code on 24 Dec 2026.
 *
 * It said subscribing to "stop" waits for a load somebody else starts. It started one: the note
 * grid subscribes as it mounts, so the page asked for the synth as it rendered, which is the one
 * thing that file exists to prevent. Nobody could have seen it from use, because the app's own
 * audio dock imports the synth as well and is fetched on every page (src/audio/AudioDock.tsx,
 * src/App.tsx), so the file was on its way regardless.
 *
 * And it kept a load that had failed. Every key pressed after that hung another callback on the
 * same rejected promise, each one an error nobody handled, and the note grid plays a column
 * every 150ms. The synth is not asked for a second time, here or there: src/lazyRetry.tsx
 * measured that a browser holds a failed module against its address for the life of the page,
 * and a different address would be a second synth. So a failed file is silence until a reload,
 * and what is asked below is that it is a QUIET silence.
 *
 * ⚠️ THE COUNT OF ASKS IS ONLY GOOD ON A FAILURE. vitest runs the stand-in's factory once per
 * `import()` while it throws, and keeps the result once it has one, so `asked()` after a load
 * that worked says 1 however many imports there were. It is read at 0 and after failures only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { unheardIn } from './__fixtures__/unheard'

/** let a load that is on its way arrive, and anything nobody handled be reported */
const settle = async () => {
  for (let turn = 0; turn < 3; turn++) await new Promise((done) => setTimeout(done, 0))
}

/** one visit: a page that has not asked for the synth yet, and a file that comes or does not */
async function visit(file: 'comes' | 'never comes' = 'comes') {
  vi.resetModules()
  let asked = 0
  /** who the synth has been told to tell about "stop", and the way each was given to leave */
  const listening: Array<() => void> = []
  const left: Array<ReturnType<typeof vi.fn>> = []
  vi.doMock('../audio/synth', () => {
    asked++
    if (file === 'never comes') throw new TypeError('Failed to fetch dynamically imported module')
    return {
      onStopAll: (fn: () => void) => {
        listening.push(fn)
        const leave = vi.fn()
        left.push(leave)
        return leave
      },
    }
  })
  const page = await import('./homeSynth')
  return { page, asked: () => asked, listening, left }
}

afterEach(() => {
  vi.doUnmock('../audio/synth')
  vi.resetModules()
})

describe('subscribing to "stop"', () => {
  it('does not ask for the synth: a page nobody has touched is not why it downloads', async () => {
    const { page, asked, listening } = await visit()
    page.onStopAll(() => {})
    page.onStopAll(() => {})
    await settle()
    expect(asked()).toBe(0)
    expect(listening).toEqual([])
  })

  it('is in place when the synth arrives, before the note that brought it', async () => {
    const { page, listening } = await visit()
    const hush = () => {}
    page.onStopAll(hush)
    const heard: string[] = []
    page.withSynth(() => heard.push(`a note, with ${listening.length} listening`))
    await settle()
    expect(heard).toEqual(['a note, with 1 listening'])
    expect(listening).toEqual([hush])
  })

  it('takes its place in the queue when the synth is on its way: what was said before is not for it', async () => {
    /* ⚠️ THE NOTE GRID, LEFT AND COME BACK TO, WITH THE FILE STILL ON ITS WAY. The old grid says
       goodbye ("everything off") as it goes, and that is a stop. For part of 24 Dec 2026 everyone
       waiting was told together as the file landed, ahead of what had been asked before them, so
       the new grid heard the old one's goodbye and went quiet over its own notes until it was
       tapped again (found in review: twelve notes in three seconds before, and none after). */
    const { page, listening } = await visit()
    const heard: string[] = []
    page.withSynth(() => heard.push(`goodbye, with ${listening.length} listening`))
    page.onStopAll(() => {})
    page.withSynth(() => heard.push(`a note, with ${listening.length} listening`))
    await settle()
    expect(heard).toEqual(['goodbye, with 0 listening', 'a note, with 1 listening'])
  })

  it('is not made for a toy that took its place in the queue and left before its turn', async () => {
    const { page, listening } = await visit()
    page.withSynth(() => {})
    const leave = page.onStopAll(() => {})
    leave()
    await settle()
    expect(listening).toEqual([])
  })

  it('is never made for a toy that left before the synth came', async () => {
    const { page, listening } = await visit()
    const leave = page.onStopAll(() => {})
    leave()
    page.withSynth(() => {})
    await settle()
    expect(listening).toEqual([])
  })

  it('is taken off again when the toy leaves afterwards, once', async () => {
    const { page, left } = await visit()
    const leave = page.onStopAll(() => {})
    page.withSynth(() => {})
    await settle()
    expect(left.length).toBe(1)
    expect(left[0]).not.toHaveBeenCalled()
    leave()
    expect(left[0]).toHaveBeenCalledTimes(1)
  })

  it('is made on the spot once the synth is here', async () => {
    const { page, listening, left } = await visit()
    page.withSynth(() => {})
    await settle()
    const hush = () => {}
    const leave = page.onStopAll(hush)
    /* no waiting for a turn: the next line already sees it */
    expect(listening).toEqual([hush])
    leave()
    expect(left[0]).toHaveBeenCalledTimes(1)
  })
})

describe('a key pressed', () => {
  it('plays when the synth arrives if it was pressed first, in the order pressed', async () => {
    const { page } = await visit()
    const heard: string[] = []
    page.withSynth(() => heard.push('C'))
    page.withSynth(() => heard.push('E'))
    page.withSynth(() => heard.push('G'))
    expect(heard).toEqual([])
    await settle()
    expect(heard).toEqual(['C', 'E', 'G'])
  })

  it('goes straight through once it is here: a note that waits a turn feels late', async () => {
    const { page } = await visit()
    page.withSynth(() => {})
    await settle()
    let played = false
    page.withSynth(() => {
      played = true
    })
    expect(played).toBe(true)
  })
})

describe('something only worth saying to a synth that is here', () => {
  it('is said there and then if it is, and never makes the page ask for one', async () => {
    const { page, asked } = await visit()
    const said = vi.fn()
    page.ifSynthHere(said)
    await settle()
    expect(asked()).toBe(0)
    /* a note brings the synth, and what was said before it is not kept to be said late */
    page.withSynth(() => {})
    await settle()
    expect(said).not.toHaveBeenCalled()
    page.ifSynthHere(said)
    expect(said).toHaveBeenCalledTimes(1)
  })
})

describe('a synth file that does not come', () => {
  it('is silence and nothing else: no error for each key pressed', async () => {
    const played = vi.fn()
    const unheard = await unheardIn(async () => {
      const { page } = await visit('never comes')
      page.withSynth(played)
      page.withSynth(played)
      await settle()
      /* and the ones pressed after it has failed, which is every one from then on */
      page.withSynth(played)
      page.withSynth(played)
    })
    expect(played).not.toHaveBeenCalled()
    expect(unheard).toEqual([])
  })

  it('is asked for once: the same address cannot work twice, and the grid would ask all day', async () => {
    const { page, asked } = await visit('never comes')
    page.withSynth(() => {})
    page.withSynth(() => {})
    await settle()
    expect(asked()).toBe(1)
    for (let press = 0; press < 20; press++) page.withSynth(() => {})
    await settle()
    expect(asked()).toBe(1)
  })

  it('leaves a toy that subscribed able to leave, and never told of a stop', async () => {
    const hush = vi.fn()
    const unheard = await unheardIn(async () => {
      const { page, listening } = await visit('never comes')
      const leave = page.onStopAll(hush)
      page.withSynth(() => {})
      await settle()
      expect(listening).toEqual([])
      expect(() => leave()).not.toThrow()
    })
    expect(hush).not.toHaveBeenCalled()
    expect(unheard).toEqual([])
  })

  it('still lets a mistake in the note itself be heard, which is not this file’s to hide', async () => {
    const unheard = await unheardIn(async () => {
      const { page } = await visit()
      page.withSynth(() => {
        throw new Error('a note that went wrong')
      })
    })
    expect(unheard).toEqual(['a note that went wrong'])
  })
})

describe('a synth that is here and cannot play', () => {
  /* ⚠️ IT TOOK THE PAGE WITH IT. The synth throws in a browser with no Web Audio, or with it
     switched off. The first note was asked for on a promise and could hurt nobody. Every one after
     it was handed straight through, and the note grid asks from inside a React state update, so a
     quarter of a second after one tap the front page was gone and the error card was in its place
     (Safari's engine on Windows, and Firefox with the setting off, 25 Dec 2026). */
  const broken = () => {
    throw new Error('no Web Audio in this browser')
  }

  it('never throws at whoever pressed, and the mistake is still heard, once each', async () => {
    let pressed = 0
    const unheard = await unheardIn(async () => {
      const { page } = await visit()
      page.withSynth(() => {})
      await settle()
      expect(() => page.withSynth(broken)).not.toThrow()
      pressed++
      expect(() => page.ifSynthHere(broken)).not.toThrow()
      pressed++
    })
    expect(pressed).toBe(2)
    expect(unheard).toEqual(['no Web Audio in this browser', 'no Web Audio in this browser'])
  })

  it('and the note after a broken one is played as if nothing had happened', async () => {
    const heard: string[] = []
    await unheardIn(async () => {
      const { page } = await visit()
      page.withSynth(() => {})
      await settle()
      page.withSynth(broken)
      page.withSynth(() => heard.push('the next one'))
    })
    expect(heard).toEqual(['the next one'])
  })
})
