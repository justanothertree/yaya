import { layerCount, type Drawing } from '../draw/strokes'
import { kindOf, type PartKind } from './rig'

/**
 * The four parts nearly every creature has, as four places to stand: Body, Head, Arms, Legs.
 *
 * ⚠️ THE GUIDE COULD MAKE A LAYER AND COULD NOT TAKE YOU BACK TO ONE. Its fourteen part buttons
 * each ADD a layer, every press, so going back to the head to fix an eye meant leaving the guide
 * for the layers rail and finding the row by name — and pressing `head` again instead made a
 * second head. A slot is the same word with a memory: it makes the layer the first time and
 * returns to it after that.
 *
 * ⚠️ PURE, AND IT KNOWS NOTHING ABOUT THE GUIDE'S STEPS. The room's step type lives inside the
 * component, so this answers in its own words — add a layer called this, or go to that one, and
 * whether it has ink — and the room turns the answer into a step. That is also what lets it be
 * asked without a page: which layer a press lands on is the whole feature, and it is arithmetic.
 *
 * ⚠️ IT READS A LAYER THE WAY THE RIG DOES, through kindOf, never by comparing names. A layer
 * called "left leg" is a leg, one called `sword` that has been told to act like an arm is an
 * arm, and one with no name is a body. Anything else would tick a slot for a part the creature
 * is not moving, or leave one empty beside a part it plainly is.
 */

export type SlotKind = 'body' | 'head' | 'arm' | 'leg'

/**
 * `label` is what the button says and `word` is what the layer gets called — the same word the
 * guide's own row uses, so a layer made here is indistinguishable from one made there.
 */
export const SLOTS: readonly { kind: SlotKind; label: string; word: string }[] = [
  { kind: 'body', label: 'Body', word: 'body' },
  { kind: 'head', label: 'Head', word: 'head' },
  { kind: 'arm', label: 'Arms', word: 'arm' },
  { kind: 'leg', label: 'Legs', word: 'leg' },
]

export type RigSlot = {
  kind: SlotKind
  label: string
  word: string
  /** the layers of this kind with something drawn on them, lowest first */
  inked: number[]
  /** the layers of this kind with nothing on them yet, lowest first */
  empty: number[]
  /** the layer being drawn on is one of these */
  here: boolean
}

/**
 * Every layer's kind, and which of them hold a stroke — one walk each, shared by both readers.
 *
 * ⚠️ A GUIDE LAYER IS NO KIND AT ALL. Its place in the names is left empty (see splitGuides), and a
 * layer with no name is a body, so the sketch you are tracing would be a second Body: pressing the
 * slot again would put your hand on it and the guide would wait for a body there.
 */
function read(d: Drawing): { kinds: (PartKind | null)[]; inked: Set<number> } {
  /* ⚠️ `l ?? 0`: a stroke with no layer is on the bottom one, and that is every stroke drawn
     before layers existed. Compared directly, a whole creature reads as an empty page. */
  const inked = new Set(d.strokes.map((s) => s.l ?? 0))
  const traced = new Set(d.guide?.layers)
  const kinds = Array.from({ length: layerCount(d) }, (_, i) =>
    traced.has(i) ? null : kindOf(d, i),
  )
  return { kinds, inked }
}

/** The four slots as the drawing stands — always four, always in SLOTS order. */
export function rigSlots(d: Drawing, layer: number): RigSlot[] {
  const { kinds, inked } = read(d)
  return SLOTS.map((slot) => {
    const mine = kinds.flatMap((k, i) => (k === slot.kind ? [i] : []))
    return {
      ...slot,
      inked: mine.filter((i) => inked.has(i)),
      empty: mine.filter((i) => !inked.has(i)),
      /* ⚠️ off the list just read, never kindOf(d, layer), which calls a layer that is not there a
         body, and a guide layer too */
      here: kinds[layer] === slot.kind,
    }
  })
}

/**
 * What a press on a slot should do: make a layer called `add`, or go to layer `go`.
 *
 * `inked` says whether there is already something drawn there, which is what decides the step
 * the guide shows next; `name` is what that layer is called, or the slot's word if it has none.
 */
export type SlotMove = { add: string } | { go: number; inked: boolean; name: string }

/**
 * Where a press on a slot lands.
 *
 * ⚠️ IT NEVER MAKES A SECOND LAYER WHILE ONE OF THAT KIND EXISTS, drawn on or not. An empty one
 * is what "Skip this one" leaves behind, and pressing the same slot again has to pick that layer
 * back up — adding instead would leave a blank `head` in the stack for every change of mind, and
 * a drawing holds twenty-four layers. A second leg is still one press away, in the row below.
 *
 * ⚠️ FROM SOMEWHERE ELSE IT GOES TO THE DRAWN ONE FIRST, because that is the one somebody means
 * by "the legs". Already standing on one of several, it steps to the next and round again, drawn
 * or not, so every layer of the kind is reachable from the one button.
 */
export function slotTarget(d: Drawing, kind: SlotKind, layer: number): SlotMove {
  const { kinds, inked } = read(d)
  const mine = kinds.flatMap((k, i) => (k === kind ? [i] : []))
  const word = SLOTS.find((s) => s.kind === kind)?.word ?? kind
  if (!mine.length) return { add: word }
  const at = mine.indexOf(layer)
  const go = at >= 0 ? mine[(at + 1) % mine.length] : (mine.find((i) => inked.has(i)) ?? mine[0])
  return { go, inked: inked.has(go), name: (d.layers?.[go] ?? '').trim() || word }
}

/** the mark beside a slot's word: nothing drawn, one layer drawn, or how many */
export const slotMark = (drawn: number): string =>
  drawn <= 0 ? '○' : drawn === 1 ? '✓' : `✓ ${drawn}`

/**
 * The same thing in words, for whoever cannot see the mark.
 *
 * ⚠️ A CIRCLE AND A TICK ARE READ OUT AS "white circle" AND "check mark", or not at all, so the
 * button is NAMED with this after its word and the mark is only for looking at: "Head, not drawn".
 */
export const slotSays = (drawn: number): string =>
  drawn <= 0 ? ', not drawn' : drawn === 1 ? ', drawn' : `, ${drawn} drawn`
