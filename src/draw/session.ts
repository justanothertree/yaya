/**
 * The drawing you have not finished, held across a remount.
 *
 * ⚠️ TURNING CANVAS MODE ON THREW YOUR PICTURE AWAY, and nothing warned you. Paint is mounted in
 * two different places in the tree — inside a canvas window, and as a plain section — so flipping
 * that switch is not a re-render, it is React unmounting one and mounting the other. Every piece
 * of `useState` in the room went with it, including every stroke.
 *
 * paintKit.ts already keeps the tool, colour, width and symmetry across exactly this boundary, so
 * the room already believed some of its state was worth surviving. It just drew the line in a
 * strange place: your brush size came back and your drawing did not.
 *
 * ⚠️ IN MEMORY, NOT localStorage, and that is the deliberate half. A picture is unbounded — the
 * gallery has a packer for putting one on disk on purpose — and quietly writing every stroke to
 * a 5MB quota on every change is how a paint app starts silently failing to save at the exact
 * moment somebody has drawn something worth keeping. This survives navigation and the canvas
 * toggle, which is what was asked for.
 *
 * ⚠️ AND A RELOAD IS NOW drafts/drafts.ts's JOB, NOT THIS FILE'S. This used to end "surviving a
 * reload is what ⬇ Save is for", and on 27 Nov 2026 that cost somebody a whole minion: a phone's
 * pull-to-refresh is a reload nobody chose. The quota argument above still stands, which is why
 * the draft lives in IndexedDB rather than here or in localStorage.
 *
 * ⚠️ Held whole rather than diffed, because a stroke list is already the smallest form of itself:
 * points in 0–1 space, no pixels. Copying the array reference costs nothing.
 */
import { packDrawing, type Drawing, type Guide, type Stroke } from './strokes'

export type PaintSession = {
  strokes: Stroke[]
  bg: string | null
  /** which layers are hidden, and what they are called — part of the picture, not the tool */
  hidden: number[]
  layerNames: string[]
  /**
   * The paper's shape, when the picture has one.
   *
   * ⚠️ PROPORTIONS TRAVEL WITH A PICTURE OR IT IS NOT THE SAME PICTURE. Strokes are stored
   * 0–1 against the paper, so handing over the strokes alone hands over a drawing that will be
   * re-proportioned by whatever shape the room it lands in happens to be — see freeAr in
   * PaintRoom.
   */
  ratio?: number
  /**
   * What the picture is called, when it has been called something.
   *
   * ⚠️ A NAME IS HOW A PICTURE IS OVERWRITTEN. Both stores replace by name, so keeping a
   * drawing under the name it already had updates it and keeping it under any other name makes a
   * second one — which means losing the name on the way into the room quietly turns every edit
   * into a duplicate.
   */
  name?: string
  /**
   * Frames a second, when the picture is an animation.
   *
   * ⚠️ IT IS PART OF THE DRAWING, NOT OF THE ROOM. packDrawing carries fps and the gallery
   * restores it on open — but the room's own state started at a constant 8 and the handoff had
   * nowhere to put it, so leaving Paint and coming back reset the rate, and opening an animated
   * creature from the minion room and keeping it again wrote 8 over whatever it was.
   */
  fps?: number
  /**
   * What kind of hit each part throws — see Drawing.hits.
   *
   * ⚠️ PART OF THE DRAWING, LIKE fps ABOVE, and here for exactly the reason that note gives:
   * the handoff is how a creature travels between the minion room and Paint, and a field the
   * handoff cannot carry is a field that silently resets every time you cross between them.
   */
  hits?: Record<string, string>
  /** ⚠️ and what each layer ACTS like, for the same reason — see Drawing.acts */
  acts?: Record<string, string>
  /* ⚠️ which frame is a pose of what — travels with the picture for the reason the name does:
     a drawing that loses its poses on the way into the room is a different drawing */
  poses?: Record<string, string>
  /* ⚠️ and which cast each spell layer is for, for the same reason — see Drawing.spells */
  spells?: Record<string, string>
  /* ⚠️ and how long each frame stays up — see Drawing.holds */
  holds?: Record<string, number>
  /**
   * The guide layers, held apart from `strokes` exactly as a drawing holds them.
   *
   * ⚠️ THE SAME SPLIT AS Drawing.guide, NOT THE ROOM'S ONE LIST. The room keeps every stroke
   * together and a set of layer numbers beside them; a session is what a drawing becomes on the
   * way in and out of it, and the test beside this file holds the two to the same list of fields.
   * PaintRoom joins them when it opens (guides.ts).
   */
  guide?: Guide
}

/**
 * A kept creature's drawing, as the session Paint opens it from — ✎ Edit the drawing.
 *
 * ⚠️ EVERY FIELD THE DRAWING HAS, AND IT USED TO BE SEVEN OF THEM. The handoff was written out
 * by hand in the Minions room and never learned the four overrides — hits, acts, poses, spells —
 * so Paint opened a creature without them: a layer acted as a hit read as body, its budget
 * readouts counted different parts from the park's, and Save minion, which replaces by name,
 * erased all four from the minion and from the account. Lifted here so it can be asked.
 *
 * ⚠️ `kept` IS THE GALLERY'S PICTURE OF THE SAME NAME, AND ONLY ITS GUIDE IS WANTED. A minion never
 * carries a guide layer: it is drawn on other people's screens. But Save minion writes the
 * gallery's picture too, under the same name — so opening the creature without the sketch and
 * saving it again would have wiped the sketch out of the one place it was kept. It is borrowed
 * only when the two are the same drawing: a guide drawn for a different version of the picture
 * would land on layers that have moved since. (The name is left out of that question. "Rex" and
 * "rex" are one creature to both stores.)
 */
export function sessionOf(name: string, art: Drawing, kept?: Drawing): PaintSession {
  const packed = (d: Drawing) => JSON.stringify(packDrawing({ ...d, name }))
  const sketched = !art.guide && kept?.guide && packed(kept) === packed(art) ? kept : undefined
  return {
    strokes: art.strokes,
    bg: art.bg,
    hidden: [],
    layerNames: art.layers ?? [],
    /* its own proportions, or Paint re-shapes it to whatever this window is */
    ratio: art.ratio,
    /* and its own name, or keeping it again makes a second creature */
    name,
    /* and its own rate, or an animated one comes back at the default */
    fps: art.fps,
    /* and what it IS, or it opens as a different creature and is kept as one */
    hits: art.hits,
    acts: art.acts,
    poses: art.poses,
    spells: art.spells,
    /* ⚠️ THE HOLDS COME WITH THE SKETCH. One on a frame that is only sketched so far is on the
       gallery's copy and not on the minion, and the two agree about every other */
    holds: (sketched ?? art).holds,
    guide: (sketched ?? art).guide,
  }
}

let held: PaintSession | null = null
/** the content the last save or open left on the page — see contentSig in paintDraft.ts */
let base: string | null = null
let arrivedSaved = false

export const paintSession = {
  /**
   * Remember where the room got to. Called as the picture changes, never on every pointer move.
   *
   * ⚠️ `saved: true` WHEN THE PICTURE IS ALREADY KEPT SOMEWHERE — a minion handed over from the
   * Minions room to be edited. Without it the room would read a creature nobody has touched as
   * unsaved work: warn on leaving, and keep a draft of something that is not a draft.
   */
  keep(next: PaintSession, opts?: { saved?: boolean }) {
    held = next
    if (opts?.saved) arrivedSaved = true
  },
  /** Whether the picture now held arrived already saved. Read on mount; see arrivalSeen. */
  arrivedSaved(): boolean {
    return arrivedSaved
  },
  /* ⚠️ separate from the read, so a StrictMode double-run initializer cannot consume it twice */
  arrivalSeen() {
    arrivedSaved = false
  },
  /**
   * What "unsaved" is measured against, across a remount.
   *
   * ⚠️ HELD HERE BECAUSE THE PICTURE IS. Walking to Games and back keeps the strokes; if it did
   * not keep this too, a picture saved before the walk would come back reading as unsaved, and
   * one left unsaved would come back reading as saved.
   */
  baseline(): string | null {
    return base
  },
  setBaseline(sig: string) {
    base = sig
  },
  /** What the room should come back to, or null on a genuinely fresh start. */
  restore(): PaintSession | null {
    return held
  },
  /** The picture held here was given another name while Paint was closed (library/renamed.ts). */
  rename(to: (name: string) => string) {
    if (held?.name) held = { ...held, name: to(held.name) }
  },
  /**
   * Deliberately forgotten — after a clear, or after loading something from the gallery, where
   * carrying the previous picture forward would be a bug rather than a courtesy.
   */
  forget() {
    held = null
  },
}
