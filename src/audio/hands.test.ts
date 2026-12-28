import { describe, expect, it } from 'vitest'
import { makeHands, TYPING_KEYS, type HandsLive } from './hands'
import { pedalBook } from './pedal'
import { soundingBook } from './sounding'

/**
 * "Some notes keep ringing instead of stopping" — Evan, from a real session on 29 Nov 2026.
 *
 * The claim every test here makes is the world's, not the code's: ONCE EVERY HAND IS OFF THE
 * KEYS, NOTHING IS SOUNDING, and every note-on told to the take and the jam has had its note-off.
 * The synth stand-in keeps voices by id the way `synth.ts` does — a second `noteOn` under the same
 * id replaces the first, `stopLive` reaches only `k:` and `p:` — so a voice left in it is a voice
 * that would still be ringing.
 */

function rig(over: Partial<HandsLive> = {}, chord?: (midi: number) => number[]) {
  const live: HandsLive = {
    inst: 'pad',
    strum: 'off',
    arp: 'off',
    bpm: 120,
    hold: false,
    swing: false,
    ...over,
  }
  const sounding = new Map<string, number>()
  /* midi → note-ons told minus note-offs told; anything but 0 at the end is a note the take and
     the jam both think is still down */
  const told = new Map<number, number>()
  let t = 0
  const hands = makeHands({
    book: soundingBook(),
    pedal: pedalBook(),
    arping: { update() {}, stop: () => [] },
    synth: {
      noteOn: (id, _inst, midi) => void sounding.set(id, midi),
      noteOff: (id) => void sounding.delete(id),
      stopLive() {
        for (const id of [...sounding.keys()])
          if (id.startsWith('k:') || id.startsWith('p:')) sounding.delete(id)
      },
      allNotesOff: () => sounding.clear(),
      now: () => (t += 0.01),
    },
    report: (midi, on) => void told.set(midi, (told.get(midi) ?? 0) + (on ? 1 : -1)),
    live: () => live,
    gridNow: () => null,
    notesFor: chord ?? ((midi) => [midi]),
    typedNotes: (key) => (TYPING_KEYS[key] === undefined ? null : [60 + TYPING_KEYS[key]]),
    show() {},
    setHold: (on) => void (live.hold = on),
  })
  const win = new EventTarget()
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  hands.listen(win, doc)
  const open = () => [...sounding.keys()]
  const unbalanced = () => [...told].filter(([, n]) => n !== 0)
  const sorted = (notes: Iterable<number>) => [...new Set(notes)].sort((a, b) => a - b)
  /** the notes you can hear, and the notes the take and the jam have been told are down */
  const heard = () => sorted(sounding.values())
  const known = () => sorted([...told].filter(([, n]) => n > 0).map(([midi]) => midi))
  const pe = (type: string, pointerId: number, buttons = 0) =>
    win.dispatchEvent(Object.assign(new Event(type), { pointerId, buttons }))
  return { hands, live, open, unbalanced, heard, known, win, doc, pe }
}

/* what a US keyboard's keydown and keyup actually carry for each key in the layout */
const SHIFTED: Record<string, string> = {
  '2': '@',
  '3': '#',
  '5': '%',
  '6': '^',
  '7': '&',
  ',': '<',
}
const codeOf = (k: string) =>
  /[a-z]/.test(k) ? 'Key' + k.toUpperCase() : /\d/.test(k) ? 'Digit' + k : 'Comma'
const typed = (k: string, shiftKey = false) => ({
  key: shiftKey ? (SHIFTED[k] ?? k.toUpperCase()) : k,
  code: codeOf(k),
  shiftKey,
})

describe('every note that starts is let go of exactly once', () => {
  it('a key let go while Shift is down stops, for every key in the layout', () => {
    /* Shift is the pedal, so leaning on it mid-note is how it is meant to be used — and it turns
       the number row and the comma into @ # % ^ & <, which the keyup carries instead */
    const stuck: string[] = []
    for (const k of Object.keys(TYPING_KEYS)) {
      const r = rig()
      r.hands.keyDown(typed(k))
      r.hands.shift(true)
      r.hands.keyUp(typed(k, true))
      r.hands.shift(false)
      if (r.open().length || r.unbalanced().length) stuck.push(k)
    }
    expect(stuck).toEqual([])
  })

  it('a key pressed while Shift is down plays, and stops', () => {
    const silent: string[] = []
    const stuck: string[] = []
    for (const k of Object.keys(TYPING_KEYS)) {
      const r = rig()
      r.hands.shift(true)
      if (!r.hands.keyDown(typed(k, true)) || !r.open().length) silent.push(k)
      r.hands.keyUp(typed(k, true))
      r.hands.shift(false)
      if (r.open().length || r.unbalanced().length) stuck.push(k)
    }
    expect({ silent, stuck }).toEqual({ silent: [], stuck: [] })
  })

  it('a key is let go of by the physical key that pressed it, whatever its keyup says', () => {
    /* AZERTY: the number row types é " ' ( - with no modifier and 2 3 4 5 6 under Shift, so a
       2 pressed under Shift comes up as é once Shift has gone — a name the layout never had */
    const r = rig()
    r.hands.shift(true)
    r.hands.keyDown({ key: '2', code: 'Digit2', shiftKey: true })
    r.hands.shift(false)
    r.hands.keyUp({ key: 'é', code: 'Digit2', shiftKey: false })
    expect(r.open()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('losing the window with Shift down does not leave the pedal latched', () => {
    const r = rig()
    r.hands.shift(true)
    r.win.dispatchEvent(new Event('blur')) // the Shift keyup goes to whatever took focus
    /* asked BEFORE any key, because the next key's own shiftKey would also notice — and a test
       that one fix can rescue for another cannot tell either of them is there */
    expect(r.live.hold).toBe(false)
    r.hands.keyDown(typed('z'))
    r.hands.keyUp(typed('z'))
    expect(r.open()).toEqual([])
  })

  it('a Shift keyup that never arrived is noticed on the next key', () => {
    const r = rig()
    r.hands.shift(true)
    r.hands.keyDown(typed('z')) // shiftKey false: Shift is not down any more
    r.hands.keyUp(typed('z'))
    expect(r.open()).toEqual([])
  })

  it('hiding the tab mid-hold lets go', () => {
    const r = rig()
    r.hands.keyDown(typed('z'))
    r.hands.pointer(7, 64)
    r.doc.visibilityState = 'hidden'
    r.doc.dispatchEvent(new Event('visibilitychange'))
    expect(r.open()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('leaving the page mid-hold lets go', () => {
    const r = rig()
    r.hands.keyDown(typed('z'))
    r.win.dispatchEvent(new Event('pagehide'))
    expect(r.open()).toEqual([])
  })

  it('a mouse let go of outside the window is let go of on its next move', () => {
    const r = rig()
    r.hands.pointer(1, 60)
    r.pe('pointermove', 1, 0) // no button down, so the pointerup went somewhere else
    expect(r.open()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('a finger still down is not let go of by its own moves', () => {
    const r = rig()
    r.hands.pointer(2, 60)
    r.pe('pointermove', 2, 1)
    expect(r.open()).toEqual(['p:2'])
  })

  it('Cmd swallows the keyups behind it, so pressing it lets go of the typing keys', () => {
    /* macOS delivers no keyup for a key released while Cmd is down */
    const r = rig()
    r.hands.keyDown(typed('z'))
    r.hands.keyDown({ key: 'Meta', code: 'MetaLeft' })
    r.hands.keyUp({ key: 'Meta', code: 'MetaLeft' })
    expect(r.open()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('a pedalled note re-struck under the same pointer is said to have ended', () => {
    /* a mouse is always pointer 1, so the second key replaces the first voice under one id — the
       synth silences it, and the take and the jam must hear that it stopped */
    const r = rig({ hold: true })
    r.hands.pointer(1, 60)
    r.hands.pointer(1, null)
    r.hands.pointer(1, 62)
    r.hands.pointer(1, null)
    r.hands.pedalUp()
    expect(r.open()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('leaving the room lets go and says so', () => {
    const r = rig()
    r.hands.keyDown(typed('z'))
    r.hands.pointer(3, 64)
    r.hands.dispose()
    expect(r.open()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('two fingers let go at once both stop', () => {
    const r = rig()
    r.hands.pointer(5, 60)
    r.hands.pointer(6, 64)
    r.pe('pointerup', 5)
    r.pe('pointerup', 6)
    expect(r.open()).toEqual([])
  })

  it('a pointercancel lets go', () => {
    const r = rig()
    r.hands.pointer(5, 60)
    r.pe('pointercancel', 5)
    expect(r.open()).toEqual([])
  })

  it('a note two chords share goes on until both have let go of it', () => {
    /* C major under one finger and E minor under another have an E and a G in common */
    const r = rig({}, (midi) => (midi === 60 ? [60, 64, 67] : [64, 67, 71]))
    r.hands.pointer(1, 60)
    r.hands.pointer(2, 64)
    r.pe('pointerup', 2)
    expect(r.heard()).toEqual([60, 64, 67])
    expect(r.known()).toEqual([60, 64, 67])
    r.pe('pointerup', 1)
    expect(r.heard()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('and so does one note on two keys: , and Q are the same C', () => {
    const r = rig()
    r.hands.keyDown(typed(','))
    r.hands.keyDown(typed('q'))
    r.hands.keyUp(typed('q'))
    expect(r.known()).toEqual([72])
    r.hands.keyUp(typed(','))
    expect(r.known()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('a key struck twice before its keyup is let go of by the one keyup', () => {
    const r = rig()
    r.hands.keyDown(typed('z'))
    r.hands.keyDown(typed('z'))
    r.hands.keyUp(typed('z'))
    expect(r.open()).toEqual([])
    expect(r.unbalanced()).toEqual([])
  })

  it('a long random session ends with nothing sounding, whatever order things came in', () => {
    /* A person, modelled by what is physically down: keys, Shift, fingers, the Hold button. Each
       step is something a real browser can send; at the end every hand comes up the way it would,
       and the instrument must be silent and the ledger square. Seeded, so a failure repeats.

       ⚠️ mulberry32, NOT A TEXTBOOK LCG. The first version of this used `seed * 1103515245 +
       12345 mod 2³¹` and `seed % n`, and passed against the broken code: an LCG's low bits cycle
       with a tiny period, so `rand(8)` walked the same eight steps in every run and never once
       released a number-row key under Shift. A sweep that cannot fail is a sweep reporting that
       it ran. */
    let seed = 20261129
    const rand = (n: number) => {
      seed = (seed + 0x6d2b79f5) | 0
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
      return ((x ^ (x >>> 14)) >>> 0) % n
    }
    const keys = Object.keys(TYPING_KEYS)
    const failures: number[] = []
    /* and at every moment on the way there, what was told is what is sounding */
    const disagreed: string[] = []
    for (let run = 0; run < 400; run++) {
      const r = rig({ strum: rand(2) ? 'off' : 'up' })
      const down = new Set<string>()
      const fingers = new Map<number, number>()
      let shift = false
      for (let step = 0; step < 40; step++) {
        const k = keys[rand(keys.length)]
        switch (rand(8)) {
          case 0:
            if (!down.has(k)) {
              down.add(k)
              r.hands.keyDown(typed(k, shift))
            }
            break
          case 1: {
            const held = [...down]
            if (held.length) {
              const u = held[rand(held.length)]
              down.delete(u)
              r.hands.keyUp(typed(u, shift))
            }
            break
          }
          case 2:
            shift = !shift
            r.hands.shift(shift)
            break
          case 3: {
            const id = 2 + rand(3)
            const midi = 60 + rand(12)
            fingers.set(id, midi)
            r.hands.pointer(id, midi) // a press, or sliding onto another key
            break
          }
          case 4: {
            const id = [...fingers.keys()][0]
            if (id !== undefined) {
              fingers.delete(id)
              r.pe(rand(4) ? 'pointerup' : 'pointercancel', id)
            }
            break
          }
          case 5:
            /* the Hold button, which lets go of what it held when it goes off */
            if (r.live.hold) r.hands.pedalUp()
            r.live.hold = !r.live.hold
            break
          case 6:
            r.hands.pointer(1, rand(2) ? 60 + rand(12) : null) // a mouse: down, slide, or up
            if (rand(2)) r.pe('pointerup', 1)
            break
          default:
            if (!rand(6)) {
              /* the window goes: nothing that was down will report coming up */
              r.win.dispatchEvent(new Event('blur'))
              down.clear()
              fingers.clear()
              shift = false
            }
        }
        if (String(r.heard()) !== String(r.known())) disagreed.push(`run ${run} step ${step}`)
      }
      for (const u of down) r.hands.keyUp(typed(u, shift))
      if (shift) r.hands.shift(false)
      for (const id of fingers.keys()) r.pe('pointerup', id)
      r.pe('pointerup', 1)
      if (r.live.hold) r.hands.pedalUp()
      if (r.open().length || r.unbalanced().length) failures.push(run)
    }
    expect(failures).toEqual([])
    expect(disagreed).toEqual([])
  })
})
