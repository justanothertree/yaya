import { readHolds } from './frames'
import { joinGuides } from './guides'
import type { PaintSession } from './session'
import { heldFrames, MAX_LAYERS, readDrawing, type Drawing, type Stroke } from './strokes'

/**
 * Paint's unsaved work, as a draft on this device — what goes in, what comes back, and how the
 * room tells "unsaved" from "saved".
 *
 * ⚠️ IT GOES IN AS A DRAWING AND COMES BACK THROUGH readDrawing, so a draft is held to exactly the
 * bounds a gallery file is: known tools, hex colours, clamped numbers, capped counts. A draft that
 * passes is a picture the gallery could keep; one that fails is refused here rather than rendered.
 *
 * ⚠️ AND IT CARRIES WHAT A DRAWING DOES NOT: which layers are switched off, and whether the minion
 * guide was open. The second is the point of the whole feature — what was lost was a MINION, and
 * bringing back the picture without the guide would leave somebody holding a drawing and looking
 * for the button that turned it into a creature, which is how they lost it the first time.
 */
export type PaintDraft = {
  session: PaintSession
  /** the minion guide was open */
  minion: boolean
  /** it was kept while Draw together was on, so a friend may have been told of it: see allHere */
  shared: boolean
}

/** What is stored: a plain-form drawing, plus the three things a drawing does not hold. */
export function packPaintDraft(session: PaintSession, minion: boolean, shared = false): unknown {
  const drawing: Drawing = {
    v: 1,
    name: session.name ?? '',
    ratio: session.ratio ?? 1.5,
    bg: session.bg,
    layers: session.layerNames.length ? session.layerNames : undefined,
    fps: session.fps,
    hits: session.hits,
    acts: session.acts,
    poses: session.poses,
    spells: session.spells,
    holds: session.holds,
    guide: session.guide,
    strokes: session.strokes,
  }
  return { drawing, hidden: session.hidden, ratio: session.ratio ?? null, minion, shared }
}

/** The same draft, about a picture that has been given another name (library/renamed.ts). */
export function renameDraft(raw: unknown, to: (name: string) => string): unknown {
  const o = raw as { drawing?: { name?: unknown } } | null
  const was = o?.drawing?.name
  if (typeof was !== 'string' || !was || to(was) === was) return raw
  return { ...o, drawing: { ...o?.drawing, name: to(was) } }
}

/**
 * A stored draft back, validated, or null. Null too for a draft with nothing drawn in it: an
 * empty page is not work anybody could lose, and offering to restore one is noise.
 *
 * ⚠️ A SKETCH ON A GUIDE LAYER IS SOMETHING DRAWN. The gallery will not keep a page with nothing
 * else on it, because there is no picture there yet — which makes this the only copy there is.
 */
export function readPaintDraft(raw: unknown): PaintDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const d = readDrawing(o.drawing)
  if (!d || !(d.strokes.length || d.guide?.strokes.length)) return null
  const hidden = Array.isArray(o.hidden)
    ? [
        ...new Set(
          o.hidden.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < MAX_LAYERS),
        ),
      ]
    : []
  /* ⚠️ THE RATIO ONLY WHEN THE ROOM HAD ONE. readDrawing defaults a missing ratio to 1.5, and a
     page still on Free has none — restoring 1.5 onto it would pin a shape nobody chose. */
  const ratio = typeof o.ratio === 'number' && o.ratio > 0.05 && o.ratio < 20 ? d.ratio : undefined
  /* "Untitled" is readDrawing's word for no name; a draft with no name had none */
  const name =
    d.name === 'Untitled' && !(o.drawing as { name?: unknown })?.name ? undefined : d.name
  return {
    session: {
      strokes: d.strokes,
      bg: d.bg,
      hidden,
      layerNames: d.layers ?? [],
      ratio,
      name,
      fps: d.fps,
      hits: d.hits,
      acts: d.acts,
      poses: d.poses,
      spells: d.spells,
      holds: d.holds,
      guide: d.guide,
    },
    minion: o.minion === true,
    shared: o.shared === true,
  }
}

/** one line of it, as contentSig compares them */
const inkOf = (k: Stroke) => [
  k.t,
  k.c,
  k.a,
  k.w,
  k.k ?? 0,
  k.e ?? 0,
  k.l ?? 0,
  k.f ?? null,
  k.x ?? '',
  k.p,
]

/**
 * The picture's content, as one comparable string: what "unsaved" is measured against.
 *
 * ⚠️ WHAT IS MADE, NOT HOW IT IS LOOKED AT. Hidden layers, the name and the paper's shape are
 * left out on purpose. Switching a layer off to see behind it is not an edit; the name is given
 * in the same breath as the save, so counting it would mark every fresh save as unsaved; and the
 * shape is pinned by the first stroke rather than chosen. A layer's NAME is in, because a name is
 * what makes a minion's wing flap.
 *
 * ⚠️ EMPTY MAPS AND MISSING ONES ARE THE SAME, and so are a default 8 fps and none, because the
 * room spells both ways depending on which door the picture came in by — and a picture opened
 * from the gallery must compare equal to itself or it reads as unsaved the moment it opens.
 *
 * ⚠️ THE GUIDE LAYERS ARE IN IT, AND SO ARE THE HOLDS THAT COULD BE SAVED. Both are kept with the
 * picture, so changing one is work somebody could lose. A hold on a frame with nothing on it yet
 * is not: that frame does not exist until it is drawn on, and no save would write it down.
 */
export function contentSig(
  s: Pick<
    PaintSession,
    | 'strokes'
    | 'bg'
    | 'layerNames'
    | 'fps'
    | 'hits'
    | 'acts'
    | 'poses'
    | 'spells'
    | 'holds'
    | 'guide'
  >,
): string {
  const map = (m: Record<string, string> | undefined) =>
    m && Object.keys(m).length
      ? Object.fromEntries(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1)))
      : null
  const names = [...s.layerNames]
  while (names.length && !names[names.length - 1]) names.pop()
  /**
   * ⚠️ FIELD BY FIELD, IN A FIXED ORDER, and never the stroke object itself. JSON follows key
   * order, and readStroke builds its strokes in a different order from the room's own — so the
   * same picture serialised as an object read as two pictures, and a restored draft or an
   * opened file could never be "saved". Found by the round-trip test. The defaults are the
   * room's own readings: no symmetry and no echo are 0, no layer is layer 0, and no frame stays
   * distinct from frame 0 because it means EVERY frame. The id is left out: it names a stroke
   * for a call, it is not part of the picture.
   */
  const ink = (list: Stroke[]) => list.map(inkOf)
  const guide = s.guide?.layers.length ? s.guide : null
  return JSON.stringify([
    ink(s.strokes),
    s.bg ?? null,
    names,
    s.fps ?? 8,
    map(s.hits),
    map(s.acts),
    map(s.poses),
    map(s.spells),
    readHolds(s.holds, heldFrames(s)) ?? null,
    guide && [guide.layers, guide.names, ink(guide.strokes)],
  ])
}

/**
 * Whether a stored draft should be offered back, against the page as it stands.
 *
 * ⚠️ ONLY WHEN IT IS NOT ALREADY THERE. Walking to Games and back brings the picture back from
 * memory, and its draft is the same work — offering it would ask somebody whether they want what
 * they are looking at. Anything else is offered, and that includes a page that is NOT empty: a
 * minion opened from the Minions room to edit is a saved creature, and a draft sitting under it is
 * unsaved work that nothing else will ever bring back.
 */
export function offerFor(draft: PaintDraft | null, pageSig: string): boolean {
  return !!draft && contentSig(draft.session) !== pageSig
}

/**
 * Whether everything in an unsaved drawing is on this page already, whatever else is.
 *
 * Yours is, when you come back to a drawing you were making with a friend: their page kept your lines
 * and sent them back. Not what you did to it with Draw together off: a part's name, a paper, a guide. So
 * everything contentSig counts is compared, one way round. Its name, which layers are switched off and
 * whether the guide was open are not: the room keeps the first and the last, and the other is not
 * something anybody made.
 *
 * ⚠️ WITH IT ON, ANOTHER PAPER IN THE PLACE OF YOURS IS WHAT A FRIEND HAS PICKED SINCE, and so is another
 * name, speed or hold. The question stayed up for it, and Bring it back took the lines they had drawn off
 * your page and no other.
 *
 * ⚠️ BUT NOT NOTHING IN ITS PLACE, because on is not the same as heard. Your friend may have been in another
 * room, and what comes back with Undo after a Clear, or with Bring it back, is not said. The question
 * closed then, and the names and the paper were on no page. A minion's moves are never said at all.
 */
export function allHere(
  { session: s, shared }: PaintDraft,
  page: Omit<PaintSession, 'hidden' | 'guide'> & { guides: number[] },
): boolean {
  const has = (of: 'hits' | 'acts' | 'poses' | 'spells') =>
    Object.entries(s[of] ?? {}).every(([k, v]) => page[of]?.[k] === v)
  if (!has('hits') || !has('acts') || !has('poses') || !has('spells')) return false
  const own = joinGuides({ strokes: s.strokes, layers: s.layerNames, guide: s.guide })
  const kept = <T>(mine: T, theirs: T | null | undefined) => mine === theirs || (shared && !!theirs)
  if (!Object.entries(s.holds ?? {}).every(([f, n]) => kept(n, page.holds?.[f]))) return false
  if (own.names.some((name, l) => name && !kept(name, page.layerNames[l]))) return false
  if (own.guides.some((l) => !page.guides.includes(l))) return false
  if (s.bg && !kept(s.bg, page.bg)) return false
  /* 8 is what a page has that was never told */
  if (s.fps && s.fps !== 8 && !kept(s.fps, page.fps === 8 ? null : page.fps)) return false
  /* ⚠️ to the thousandth, which is what a picture is sent at. A draft is kept finer than that, and
     compared as it is, no line you drew by hand was ever the same as the one that came back */
  const thou = (n: number) => Math.round(n * 1000)
  const same = (k: Stroke) =>
    JSON.stringify(inkOf({ ...k, a: Math.round(k.a * 100), w: thou(k.w), p: k.p.map(thou) }))
  const there = new Set(page.strokes.map(same))
  return own.strokes.every((k) => there.has(same(k)))
}

/** The empty page's signature — the baseline before anything is saved or opened. */
export const EMPTY_SIG = contentSig({ strokes: [], bg: null, layerNames: [] })
