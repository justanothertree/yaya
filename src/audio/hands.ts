import type { ArpId, ArpRunner } from './arp'
import type { PedalBook } from './pedal'
import type { SoundingBook } from './sounding'
import { strumDelays, type StrumId } from './strum'
import type { InstrumentId } from './synth'

/**
 * Every way a hand reaches the instrument room's keys, and the one rule they share: A NOTE THAT
 * STARTS IS LET GO OF EXACTLY ONCE — in the synth, and in what the take and the jam are told.
 *
 * "Some notes keep ringing instead of stopping" — Evan, 29 Nov 2026, from a real session. These
 * paths lived in InstrumentRoom.tsx, where no test could reach them, and every one of them was
 * correct for the event it was written for. What rang on were the events nobody had sent them:
 *
 *   · a number-row key or `,` let go of while SHIFT IS DOWN. Shift is the pedal, so leaning on it
 *     mid-note is the intended use — and it turns `2 3 5 6 7 ,` into `@ # % ^ & <`, which is what
 *     the keyup carries. The release asked the layout about `@`, was told it is not a key, and
 *     returned. The note rang until that key was pressed again. Pressed under Shift, the same six
 *     played nothing at all. Six of the layout's twenty-five keys — "some notes".
 *   · the window lost WITH SHIFT DOWN. The blur let go of everything, but the Shift keyup went to
 *     whatever took focus, so the pedal stayed latched and every note after it rang on.
 *   · a tab hidden, or a page left, without a blur — a phone switching apps does exactly that.
 *   · a mouse let go of outside the window, which with capture released sends its pointerup to
 *     nobody; and Cmd on a Mac, which swallows the keyup of every key released under it.
 *   · the pedal re-striking a voice id with a DIFFERENT note — a mouse is always pointer 1 — which
 *     silenced the old note here and never told the take or the jam it had ended.
 *   · leaving the room, which silenced the synth and told nobody.
 *
 * So the release is decided by what started the note — a physical key's `code`, a pointer's id —
 * and never by what the ending event happens to say; and anything that means "the hands are gone"
 * lets go of everything. `hands.test.ts` asks it of every key in the layout and of 400 random
 * sessions, which is where it can be asked at all.
 */

/**
 * The FL Studio typing layout — four rows, two octaves.
 *
 * Two piano keyboards stacked: ZXCVBNM is the lower octave's white keys with SDGHJ as its black
 * ones, and QWERTYU sits an octave above with 234567 above that. Anyone who has used FL, Ableton
 * or a tracker already has this in their fingers, which is worth more than a layout I invent.
 *
 * ⚠️ LETTERS AND DIGITS ONLY, and nothing needing a modifier. Browsers own the modifier
 * combinations — ctrl+W closes the tab and no preventDefault can stop it — so a layout using any
 * of them would be a trap rather than a shortcut. The handler already bails on ctrl, meta and
 * alt. Deliberately no slash or apostrophe either: both open quick-find in Firefox.
 */
export const TYPING_KEYS: Record<string, number> = {
  // lower octave — white keys on the bottom row, black keys on the home row
  z: 0,
  s: 1,
  x: 2,
  d: 3,
  c: 4,
  v: 5,
  g: 6,
  b: 7,
  h: 8,
  n: 9,
  j: 10,
  m: 11,
  ',': 12,
  // upper octave — white keys on the QWERTY row, black keys on the number row
  q: 12,
  '2': 13,
  w: 14,
  '3': 15,
  e: 16,
  r: 17,
  '5': 18,
  t: 19,
  '6': 20,
  y: 21,
  '7': 22,
  u: 23,
  i: 24,
}

/** What the room is set to at this instant — read through a getter, see `live` in the room. */
export type HandsLive = {
  inst: InstrumentId
  strum: StrumId
  arp: ArpId
  bpm: number
  hold: boolean
  swing: boolean
}

export type HandsDeps = {
  book: SoundingBook
  pedal: PedalBook
  arping: Pick<ArpRunner, 'update' | 'stop'>
  synth: {
    noteOn(id: string, inst: InstrumentId, midi: number, at: number): void
    noteOff(id: string): void
    stopLive(): void
    allNotesOff(): void
    now(): number
  }
  /** a note starting or stopping, told to everything that is not the synth */
  report(midi: number, on: boolean, at?: number): void
  live(): HandsLive
  /** the pulse to be in time with, or null — see `gridNow` in the room */
  gridNow(): number | null
  /** what a key under a pointer plays */
  notesFor(midi: number): number[]
  /** what a typing key plays, or null when it is not one of the instrument's keys */
  typedNotes(key: string): number[] | null
  /** draw what the book holds */
  show(): void
  setHold(on: boolean): void
}

/** The parts of a KeyboardEvent this file reads, so a test can hand it a plain object. */
export type KeyLike = { key: string; code?: string; shiftKey?: boolean }

/**
 * The character a physical key types with no modifier, from its `code`: `Digit2` → `2`,
 * `Comma` → `,`, `KeyZ` → `z`. Null for anything else.
 */
const bareKey = (code: string | undefined): string | null => {
  if (!code) return null
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^Digit\d$/.test(code)) return code.slice(5)
  return code === 'Comma' ? ',' : null
}

export type Hands = ReturnType<typeof makeHands>

export function makeHands(d: HandsDeps) {
  const { book, pedal, arping, synth } = d

  /** how many of this room's voices are sounding each note */
  const sounding = new Map<number, number>()
  /**
   * What a note starting or stopping is told as.
   *
   * ⚠️ A NOTE IS OVER WHEN THE LAST HAND OFF IT IS, NOT THE FIRST (22 Dec 2026). The synth keeps a
   * voice for each press, so two holding one note are two voices and letting one go leaves the
   * other ringing. The take and the jam know a note only by its pitch, so the first release ended
   * it for both. Holding a C chord and tapping an E minor over it left you hearing the E and G you
   * were still holding while the take had them cut short and a friend's browser had gone quiet.
   *
   * So a second start is told as the end of the first and a new beginning, which is what a listener
   * hears, and only the last release is told as an end. One off for every on, either way.
   */
  function report(midi: number, on: boolean, at?: number) {
    const n = sounding.get(midi) ?? 0
    if (on) {
      if (n > 0) d.report(midi, false, at)
      sounding.set(midi, n + 1)
      d.report(midi, true, at)
      return
    }
    if (n > 1) {
      sounding.set(midi, n - 1)
      return
    }
    sounding.delete(midi)
    d.report(midi, false, at)
  }

  /** Shift's pedal, when Shift is what put it down — see `shift` */
  let shiftLatched = false
  /**
   * Whether a release should ring on. ⚠️ THE LATCH IS ASKED DIRECTLY as well as `live().hold`,
   * because `hold` reaches `live` only on the next render — a key let go of in the same instant
   * Shift went down used to stop dead.
   */
  const pedalDown = () => d.live().hold || shiftLatched

  const arpUpdate = () => {
    const l = d.live()
    arping.update(book.notes(), l.arp, l.bpm, d.gridNow(), l.swing ? 1 : 0)
  }

  /** A press: several notes, because one key is not always one note. */
  function press(id: string, notes: number[]) {
    const { stop, play } = book.start(id, notes)
    /* a retrigger on a live id — the book hands back what it was holding so none is left open */
    for (const v of stop) {
      synth.noteOff(v.voice)
      report(v.midi, false)
    }
    /**
     * ⚠️ THE PEDAL FORGETS WHAT IS BEING STRUCK AGAIN, and this is the subtle half of the
     * whole feature. `noteOn` retriggers by id, so pressing a key whose last note is still
     * pedalled replaces that voice under the same name. Leaving the stale entry in the pedal
     * means lifting the pedal later sends a note-off to the NEW note — cutting off a key the
     * person is still holding down, from a control they have just released.
     *
     * ⚠️ AND WHAT IT FORGETS HAS ENDED, SO IT IS SAID TO HAVE ENDED. The synth silences the old
     * voice when the new one takes its id, but the take and the jam were promised its note-off
     * at pedal-up, and pedal-up no longer knows about it.
     */
    for (const v of pedal.forget(play.map((p) => p.voice))) report(v.midi, false)
    /**
     * ⚠️ DELAYS, NOT A TIMER. Every note is started by this one call with its own `when`, so
     * a rolled chord has no process behind it: nothing to tear down, nothing still firing
     * after you let go, and the book holds every voice from the moment you press — which is
     * what lets `lift` release a chord that has not finished arriving.
     *
     * ⚠️ WITH AN ARPEGGIO RUNNING, NOTHING IS SOUNDED HERE. The book still records what is
     * HELD — which is what the lit keys and `lift` need — but the notes are handed to the
     * runner, which plays them one at a time. Hence the two branches rather than a flag: a
     * held chord and an arpeggiated one are different things happening, and pretending
     * otherwise is how `press` ends up sounding a chord the runner is also playing.
     */
    if (d.live().arp !== 'off') {
      arpUpdate()
      d.show()
      return
    }
    const now = synth.now()
    const delays = strumDelays(d.live().strum, play.length)
    play.forEach((v, i) => {
      const at = now + delays[i]
      synth.noteOn(v.voice, d.live().inst, v.midi, at)
      report(v.midi, true, at)
    })
    d.show()
  }

  /**
   * A release. ⚠️ IT TAKES NO PITCH, AND THAT IS THE FIX that `sounding.ts` describes: the book
   * says what this id was sounding, so changing the octave mid-hold simply keeps sounding.
   */
  function lift(id: string) {
    const gone = book.end(id)
    if (pedalDown() && d.live().arp === 'off') {
      /* ⚠️ THE NOTE-OFF IS NOT REPORTED EITHER. The note has not stopped, so telling the
         recorder and the jam that it has would write a short note into a take that sounds
         long — the take and the room would disagree about the thing you just played. It is
         reported when the pedal comes up, which is when it actually ends. */
      pedal.hold(gone)
    } else {
      for (const v of gone) {
        /* ⚠️ a no-op while arpeggiating, because these voices were never started — `noteOff`
           returns early for an id the synth does not know. That is what lets one `lift` serve
           both branches instead of growing a mode of its own. */
        synth.noteOff(v.voice)
        report(v.midi, false)
      }
    }
    if (d.live().arp !== 'off') arpUpdate()
    d.show()
  }

  /** The pedal comes up: everything it was holding stops, and is said to have stopped. */
  function pedalUp() {
    for (const v of pedal.release()) {
      synth.noteOff(v.voice)
      report(v.midi, false)
    }
  }

  /**
   * Let go of everything — the panic paths, where no keyup is ever coming.
   *
   * ⚠️ IT REPORTS THE NOTE-OFFS, which the seven `stopLive(); setHeld([])` pairs it replaced did
   * not. The book knows exactly what was sounding, so saying so costs one loop. Panic has to
   * reach the pedal too, or "make it stop" does not; and `stopLive()` only kills `k:` and `p:`
   * voices, so the arpeggio's are handed over by the runner and stopped by name.
   */
  function hush(mode: 'live' | 'all' = 'live') {
    for (const v of book.clear()) report(v.midi, false)
    pedalUp()
    for (const n of arping.stop()) {
      synth.noteOff(n.voice)
      /* the runner tells its own notes on their way in, so its count is not in the one above */
      d.report(n.midi, false)
    }
    if (mode === 'all') synth.allNotesOff()
    else synth.stopLive()
    d.show()
  }

  /**
   * pointerId → the key it is on.
   *
   * ⚠️ A POINTER OWNS EXACTLY ONE NOTE, and re-entering the key it already owns does nothing. A
   * fingertip resting on a phone wobbles a pixel or two, and near a key edge the browser sends
   * leave/enter/leave/enter for as long as you hold; restarting the voice on every enter was
   * heard as crackling. Keyed by pointerId rather than by midi, so two fingers on the same key
   * are two voices and neither steals the other's.
   */
  const owned = new Map<number, number>()

  /** A pointer is now on `midi`, or on nothing. */
  function pointer(pointerId: number, midi: number | null) {
    const now = owned.get(pointerId)
    if (now === midi) return // the jitter case: same finger, same key, nothing to do
    if (now !== undefined) lift('p:' + pointerId)
    if (midi == null) owned.delete(pointerId)
    else {
      owned.set(pointerId, midi)
      press('p:' + pointerId, d.notesFor(midi))
    }
  }

  /**
   * ⚠️ SHIFT IS A MOMENTARY PEDAL, AND IT MUST NOT UNLATCH THE BUTTON. Hold is a latch you can
   * leave on; Shift is a pedal you lean on — a real instrument has both and they do not fight. So
   * Shift only turns Hold on when it was off, and only turns it off again if Shift is what turned
   * it on. Without that, tapping Shift once while the button was latched would switch it off.
   */
  function shift(down: boolean) {
    if (down) {
      if (!pedalDown()) {
        shiftLatched = true
        d.setHold(true)
      }
      return
    }
    if (!shiftLatched) return
    shiftLatched = false
    d.setHold(false)
    pedalUp()
  }

  /**
   * physical key (`code`) → the press id it started. ⚠️ THE KEYUP IS MATCHED BY WHAT WENT DOWN,
   * never by what it says itself: under Shift the `2` key comes up as `@`, and a release that
   * looks `@` up in the layout finds nothing and ends nothing.
   */
  const typed = new Map<string, string>()

  /** Which layout key this event is, if any. Under Shift, the key's bare character. */
  function typingKey(e: KeyLike): string | null {
    const key = e.key.toLowerCase()
    if (TYPING_KEYS[key] !== undefined) return key
    /* only under Shift, which is the pedal: on a layout where the number row types é or & with
       no modifier, those keys were never in the layout and are not added to it here */
    const bare = e.shiftKey ? bareKey(e.code) : null
    return bare && TYPING_KEYS[bare] !== undefined ? bare : null
  }

  /** Let go of every typing key — Cmd is down, and their keyups will not come. */
  function letGoTyped() {
    const ids = [...typed.values()]
    typed.clear()
    for (const id of ids) lift(id)
  }

  /**
   * What any key or pointer event says about the hands, whatever else happens to it — called
   * before the room's own early returns, which would otherwise throw these away.
   *
   *   · ⚠️ CMD: a Mac delivers no keyup for a key released while Cmd is down, so the typing keys
   *     are let go of now rather than never.
   *   · ⚠️ A SHIFT THAT IS NOT DOWN ANY MORE. Every key and pointer event carries `shiftKey`, so
   *     a Shift keyup lost to another window is noticed the next time anything happens here.
   */
  function sense(e: { key?: string; shiftKey?: boolean }) {
    if (e.key === 'Meta') letGoTyped()
    if (shiftLatched && e.key !== 'Shift' && e.shiftKey === false) shift(false)
  }

  /** A typing key went down. Answers whether it was one of the instrument's. */
  function keyDown(e: KeyLike): boolean {
    sense(e)
    const key = typingKey(e)
    if (!key) return false
    const notes = d.typedNotes(key)
    if (!notes) return false
    const id = 'k:' + key
    const at = e.code || key
    const was = typed.get(at)
    if (was && was !== id) lift(was)
    typed.set(at, id)
    press(id, notes)
    return true
  }

  /** A typing key came up. Answers whether it was one of the instrument's. */
  function keyUp(e: KeyLike): boolean {
    sense(e)
    const key = typingKey(e)
    const at = e.code || key
    /* no record: a key that went down before this room was listening, or before a letGoAll —
       ended by name, which is a no-op for an id the book does not hold */
    const id = (at ? typed.get(at) : undefined) ?? (key ? 'k:' + key : null)
    if (!id) return false
    if (at) typed.delete(at)
    lift(id)
    return true
  }

  /**
   * The hands are gone — the window, the tab or the page — so nothing that is down now will ever
   * say it came up. Everything is let go of, and Shift's latch with it: its keyup went wherever
   * the focus did.
   */
  function letGoAll() {
    typed.clear()
    owned.clear()
    if (shiftLatched) {
      shiftLatched = false
      d.setHold(false)
    }
    hush()
  }

  /**
   * The listeners that end a press whatever happens to the element that started it. Returns the
   * unsubscribe.
   *
   * ⚠️ ON WINDOW, AND IN THE CAPTURE PHASE. Capture is deliberately released so a press can slide
   * between keys, which also means the pointerup lands on whatever is under the finger — the gap
   * below the keyboard, or a control whose own handler stops propagation. React stops it at the
   * root, before a bubbling listener on window is ever asked; a capturing one is asked first.
   */
  function listen(win: EventTarget, doc: EventTarget & { visibilityState: string }): () => void {
    const end = (e: Event) => pointer((e as PointerEvent).pointerId, null)
    /* ⚠️ A MOVE WITH NO BUTTON DOWN, from a pointer that owns a note, is a release that went
       somewhere else — a mouse let go of outside the window, or a pen lifted mid-gesture. A
       finger in contact always reports a button, so this never cuts a held touch. */
    const moved = (e: Event) => {
      const p = e as PointerEvent
      if (p.buttons === 0 && owned.has(p.pointerId)) pointer(p.pointerId, null)
    }
    const gone = () => letGoAll()
    const hidden = () => {
      if (doc.visibilityState === 'hidden') letGoAll()
    }
    const opts = { capture: true }
    win.addEventListener('pointerup', end, opts)
    win.addEventListener('pointercancel', end, opts)
    win.addEventListener('pointermove', moved, opts)
    win.addEventListener('blur', gone)
    win.addEventListener('pagehide', gone)
    doc.addEventListener('visibilitychange', hidden)
    return () => {
      win.removeEventListener('pointerup', end, opts)
      win.removeEventListener('pointercancel', end, opts)
      win.removeEventListener('pointermove', moved, opts)
      win.removeEventListener('blur', gone)
      win.removeEventListener('pagehide', gone)
      doc.removeEventListener('visibilitychange', hidden)
    }
  }

  /**
   * The room is going away. ⚠️ THE RUNNER IS STOPPED HERE, inside `hush`, and it is the only thing
   * with a timer in it — `closeSynth` silences the audio, which is not the same as stopping a
   * `setInterval` that would go on committing notes to a context that has gone. And every
   * note-off is told, which leaving the room used to skip.
   */
  function dispose() {
    letGoAll()
  }

  return { press, lift, hush, pedalUp, pointer, shift, sense, keyDown, keyUp, listen, dispose }
}
