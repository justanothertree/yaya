import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import { ArtThumb } from '../draw/ArtThumb'
import { DraftOffer } from '../drafts/DraftOffer'
import { useKeptDraft } from '../drafts/useKeptDraft'
import { spread } from '../draw/frames'
import { gallery, subscribeGallery } from '../draw/gallery'
import { wheelScale, wheelZooms } from '../draw/paperZoom'
import {
  loopFrames,
  MAX_POINTS,
  paintDrawing,
  paintStroke,
  type Drawing,
  type Stroke,
  type Tool,
} from '../draw/strokes'
import type { Read } from '../lib/read'
import { useAsk } from '../ui/ask'
import { CouldNotLoad } from '../ui/CouldNotLoad'
import { ExploreDoor } from './ExploreDoor'
import { MapGuide } from './MapGuide'
import {
  fetchMyMap,
  heldAs,
  myPublished,
  saveMapToAccount,
  signedIn,
  unpublishMap,
  type PublishedMap,
} from './mapsCloud'
import {
  cropToInk,
  MAX_PIECES,
  readMapDoc,
  worldOf,
  type Door,
  type Life,
  type MapDoc,
  type Piece,
  stampFrame,
} from './mapDoc'
import { MAP_GUIDE, type PlaceKind } from './mapOf'
import {
  MAP_LIMIT,
  mapBytes,
  biggestPart,
  mapsFull,
  parkMaps,
  removeMap,
  saveMap,
  subscribeMaps,
} from './maps'
import { signSide } from './signSide'
import { downBy, outBy } from './strike'
import { PARK, type Spot } from './walk'
import { blankZone, packZone, readZone, strokeZone, ZONE, zoneIsEmpty } from './zone'
import { emptyHistory, noteEdit, stepBack, stepOn, type History } from './edits'

/**
 * One thing you can take back, as the part of the map it belongs to.
 *
 * ⚠️ FIVE PARTS AND ONE STACK. A map is pieces, ground, a no-walk zone, a spawn and doors, and
 * Undo used to reach only the ground — so it silently did nothing after stamping a tree or
 * painting a zone, which is worse than not being there. Tagging the slice is what lets one
 * button take back the last thing you DID rather than the last line you drew.
 */
type Step =
  | { k: 'pieces'; v: Piece[] }
  | { k: 'ground'; v: Stroke[] }
  | { k: 'spawn'; v: Spot | null }
  | { k: 'doors'; v: Door[] }
  | { k: 'zone'; v: Uint8Array }

/**
 * Making a map by putting things on it, and by drawing on it.
 *
 * ⚠️ WHY THIS EXISTS BESIDE THE OTHER ONE. The first map maker read a DRAWING: one named layer
 * was one place, so a field of twenty rocks meant twenty layers against a cap of twenty-four,
 * each named by hand. Asked for instead as drawing a thing once and stamping it everywhere,
 * which is a different shape of data and therefore a different room — see mapDoc.
 *
 * ⚠️ NOTHING IS NAMED HERE. That is the whole gain. A stamp carries its kind and its height
 * from the two pickers above the field, chosen once and reused for every press, so placing the
 * fiftieth rock costs one click and no typing.
 *
 * ⚠️ AND THE PIECES POINT AT A PALETTE THIS BUILDS AS IT GOES. A drawing joins the map the
 * first time it is stamped and never again, so fifty rocks are fifty positions and one picture
 * — see mapDoc, where that is the reason a map can carry its own art at all.
 *
 * ⚠️ TWO MODES, BECAUSE STAMPING IS NOT DRAWING. Reported as the paint tools not working in
 * the map editor, which was exactly right: there was no surface to draw on. Some of a map is
 * made once and repeated — a rock, a tree — and some of it is not: a worn path, a shoreline,
 * a patch of sand. The first is a stamp and the second is ink, and a map wants both.
 */

/**
 * What a piece DOES, in the only three answers that change anything.
 *
 * ⚠️ THE OLD LIST WAS THE PARK'S VOCABULARY, NOT A MAP-MAKER'S. Rocks, trees, water, ring
 * and "just a place" are the five kinds the built-in park happens to contain, and offering them
 * asked somebody to sort their own drawing into somebody else's categories — reported as not
 * understanding what they were for, which is fair, because for a stamped map they decided almost
 * nothing: the picture is the picture whichever word is picked.
 *
 * ⚠️ WHAT ACTUALLY DIFFERS IS WHETHER YOU CAN WALK THROUGH IT AND WHETHER YOU STAND ON
 * TOP. So it asks that, and nothing else. Naming an area is a separate want and can wait for
 * somebody to have it.
 */
/**
 * ⚠️ THE LAST TWO ARE ALIVE, and they are in this list rather than in a mode of their own
 * because stamping one is the same gesture: pick a drawing, say what it is, put it down. A
 * separate "creatures" mode would be a second place to choose a picture and a second brush to
 * learn, for a difference the map format does not make either — see Piece.life, which is a
 * field on an ordinary stamp.
 *
 * The kind beside them is what the piece would have been as scenery and is never read for a
 * living one: placesOf filters them out before anything asks.
 */
const DOES: Array<[string, string, PlaceKind, number, Life?]> = [
  ['past', 'Walk over it', 'flat', 0],
  ['solid', 'Solid — blocks you', 'wall', 0],
  ['stand', 'Stand on top', 'rocks', 0.5],
  /**
   * ⚠️ A MINION STANDS ABOUT; A BOSS IS THE FIGHT. Both come from the same drawing — see
   * minionOf, which takes a boss's art and gives back something smaller and quicker — so the
   * choice here is how MUCH of a creature you get, never a different picture.
   *
   * One stands there until you come near it, keeps to where you put it, and goes home if you
   * run. The other is standing when you arrive and is the reason you came.
   */
  ['minion', '🐾 A minion — it lives here', 'flat', 0, 'minion'],
  ['boss', '💀 A boss — it fights you here', 'flat', 0, 'boss'],
]

/** whether the thing you are about to stamp is alive, and as what */
const lifeOf = (does: string): Life | undefined => DOES.find((d) => d[0] === does)?.[4]

/**
 * ⚠️ ONLY ASKED WHEN IT MATTERS. Height means nothing for scenery you walk over and
 * nothing for a wall you cannot climb, so the question only appears for something you stand on
 * — which is half of why the old three-way was confusing: it was asked of everything.
 *
 * ⚠️ IN CREATURES, because that is the only ruler on this page. "Only with wings" was the
 * park's own rule wearing a costume; this says the number and lets the reference creature in
 * the guide underneath show what it means.
 */
const HIGHS: Array<[number, string]> = [
  [0.5, 'Half a creature high'],
  [0.8, 'A creature high — needs wings'],
  [1.4, 'Twice that'],
]

/**
 * How big a stamp is, in creatures across.
 *
 * ⚠️ A RANGE RATHER THAN THREE WORDS. It was Small / Middling / Big, which is three
 * answers to a question with infinitely many — and reported as wanting to resize whatever you
 * like. The three old sizes were 3.3, 6.5 and 11 creatures wide, so this covers them and a good
 * deal either side.
 *
 * ⚠️ AND SAID IN CREATURES, like every other measurement on this page. The stored number
 * is a fraction of the world, which means nothing to anybody; outBy is the one conversion, and
 * it is the same one the fighting code measures reach with.
 */
const FAT = { min: 0.5, max: 24, step: 0.25, start: 6 }

/** how fat a line is, the same way, so both sliders read in the same unit */
const NIB = { min: 0.1, max: 10, step: 0.05, start: 1 }

/**
 * ⚠️ MULTIPLICATIVE, NOT A FIXED AMOUNT. A wheel notch that adds a quarter of a creature is a
 * crawl at the big end and a jump at the small end; a notch that multiplies feels the same
 * wherever you are, which is what every drawing program's brush size does.
 */
const WHEEL = 1.12

/**
 * One notch of a size, up or down.
 *
 * ⚠️ AND AT LEAST ONE STEP OF ITS SLIDER, or it sticks where 12% rounds to nothing: a size of 1 is
 * 1.12, which is 1 again on a slider of quarters, so the wheel took a stamp down to 1 and could
 * never bring it back.
 */
const notch = (v: number, up: boolean, k: { min: number; max: number; step: number }) => {
  const to = Math.round((v * (up ? WHEEL : 1 / WHEEL)) / k.step) * k.step
  return Math.max(k.min, Math.min(k.max, up ? Math.max(to, v + k.step) : Math.min(to, v - k.step)))
}

/**
 * How much of a notch one wheel event is worth, with its direction.
 *
 * ⚠️ A NOTCH IS A CLICK OF A MOUSE WHEEL AND NOT AN EVENT. A trackpad sends dozens of small ones for
 * one push of two fingers, and at a notch each that ran a size to the end of its slider. A click is
 * 100 or 120 px, or 3 lines in Firefox (1 is lines, 2 is pages), and all of them are past 48 —
 * except on a Mac, which makes a slow click a few px and a fast one many: see WHEEL_REST.
 */
const notches = (by: number, mode: number) => {
  const px = by * (mode === 1 ? 16 : mode === 2 ? 800 : 1)
  return Math.max(-1, Math.min(1, px / 48))
}

/**
 * How long the wheel has to have been still, in ms, for the next turn of it to be a whole notch
 * however small. One click of a Mac mouse turned slowly is about 4px, so counted by distance alone a
 * dozen clicks went by before a size moved. A push of two fingers sends its events a few ms apart, so
 * only its first is ever taken this way.
 */
const WHEEL_REST = 100

/**
 * How far in you can go, and how the + and − step.
 *
 * ⚠️ THE FIELD IS THREE SCREENS ACROSS AND THE CARD IS ONE COLUMN WIDE, which is the whole
 * reason this exists — reported as there being no way to zoom in or move around with any of the
 * map tools. At 1× a creature is about eight pixels tall on a desk and four on a phone, so
 * placing anything small was aiming at a speck. Six times in makes a creature the size it is in
 * the game, which is as far as anybody needs to go.
 */
const ZOOM = { min: 1, max: 6, step: 1.18 }

/** how big a stamp is baked before being blitted — the same argument as SPRITE in ParkRoom */
const SPRITE = 192

/**
 * How many baked animation frames the palette may hold at once, here.
 *
 * ⚠️ ITS OWN NUMBER, LIKE SPRITE ABOVE, because the bytes are its own: 192 square at four bytes
 * a pixel is 147KB a frame, against 256 and 256KB in the park. The format allows twenty-four
 * pictures of sixty frames, so baking everything would be 212MB of canvas held open in an
 * editor. A hundred and twenty frames is about 18MB and bounded whatever the map does.
 *
 * ⚠️ AND RUNNING OUT IS A STILL PICTURE rather than a failure, the same as in the park — a
 * picture that cannot be afforded is baked once and drawn as its first frame.
 */
const STAMP_FRAMES_MOST = 120

/**
 * The tools that can draw on the ground.
 *
 * ⚠️ NOT EVERY TOOL THE PAINT ROOM HAS, and the two that are missing are missing for a
 * reason rather than for time. FILL is the important one: a fill is replayed as a flood at
 * whatever size the canvas happens to be, so a shape whose outline is watertight on an
 * 800-pixel editor field can leak through a one-pixel gap when the same ground is baked three
 * thousand pixels wide for the park — and what leaks is the whole world. That is the exact
 * failure already reported once in the paint room, and it would be worse here because a map
 * is walked rather than looked at. TEXT is out because it wants a prompt and a baseline drag,
 * which is a second interaction for a thing nobody has asked to write on the grass.
 *
 * ⚠️ EVERYTHING HERE IS PURE GEOMETRY, so it scales exactly. What you draw on the field is
 * what the park bakes, at any size, with no replay that can decide differently.
 */
const INKS: Array<[Tool, string, string]> = [
  ['brush', '🖌', 'Brush'],
  ['marker', '🖍', 'Marker'],
  ['crayon', '🖤', 'Crayon'],
  ['spray', '💨', 'Spray'],
  ['pencil', '✏', 'Pencil'],
  ['line', '╱', 'Line'],
  ['rect', '▭', 'Box'],
  ['ellipse', '◯', 'Ellipse'],
  ['eraser', '🧽', 'Rub out'],
]

/** the ones that are a drag from one corner to another rather than a path */
const TWO_POINT = new Set<Tool>(['line', 'rect', 'ellipse'])

/**
 * Colours for ground.
 *
 * ⚠️ ITS OWN LIST RATHER THAN THE PAINT ROOM'S TWELVE, because the paint room's are picked to
 * be told apart on white paper and these are picked to be walked on. Grass, deep grass, water,
 * sand, dirt, path and stone are what a map is mostly made of, and getting to a believable
 * green by dragging a colour wheel is the sort of small tax that stops somebody starting.
 *
 * ⚠️ WITH FOUR BRIGHT ONES ON THE END, because it is not only terrain — a marked route or a
 * finish line is a map too, and a palette that only offers mud says otherwise.
 */
const GROUND_INK = [
  '#4a7c3f',
  '#2f5228',
  '#7aa25c',
  '#2f6f9e',
  '#5fb6d6',
  '#d8c48a',
  '#8b5a2b',
  '#6b6b6b',
  '#efefef',
  '#1b1b1b',
  '#e02020',
  '#f5a623',
]

/**
 * How fat a line is, said in creatures.
 *
 * ⚠️ DERIVED, LIKE EVERY OTHER MEASUREMENT ON THIS PAGE. A stroke's `w` is a fraction of the
 * canvas's SHORT side, and this canvas's short side is the whole world's height — so a number
 * typed here would mean nothing at all and would be wrong the day the park is resized. downBy
 * turns creature-heights into exactly that fraction, and it is the same function the fighting
 * code measures reach with.
 */
/** a size, said the way the rest of the page says sizes */
const say = (creatures: number) =>
  creatures < 1
    ? `${Math.round(creatures * 100)}% of a creature`
    : `${+creatures.toFixed(2)} creatures`

/**
 * How far apart two places on the map are AS THEY LOOK, as a fraction of its width.
 *
 * ⚠️ `x` IS A FRACTION OF THE WIDTH AND `y` OF THE HEIGHT, and the map is 1.6 times wider than it is
 * tall. Read as one unit, the same drag was 1.6 times longer going down than going across, so a
 * column of stamps came out that much closer together than a row of them.
 */
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, (a.y - b.y) / MAP_GUIDE.paper)

/** how far the pointer has to move before a path records another point — see simplifyDrawing */
const STEP = 0.0025
/** and never less than this however far in you are: a kept map stores thousandths — see rowsOf */
const FINEST = 0.001
/**
 * How many points one stroke holds before a drag that is still going starts the next.
 *
 * ⚠️ FULL USED TO MEAN THE BRUSH STOPPED, with the button still down: four hundred points, which is
 * a few seconds of filling in a lake. "Already more detail than a world-sized stroke can show" is
 * true of a line and false of a scribble.
 *
 * ⚠️ TWO NUMBERS. Spray is dots, five to a point and every one drawn again on every move, and nobody
 * can see where one stroke of it ends. The others are lines, and where a see-through one crosses the
 * stroke before it the place shows darker — so they get everything the format keeps, which makes
 * that join rare. Crayon is one of them: it looks like dots of wax and is three lines at half
 * strength, and at 400 a patch filled in with it came out in blocks, each darker than the last.
 */
const pointsIn = (t: Tool) => (t === 'spray' ? 400 : MAX_POINTS)
/**
 * ⚠️ A CEILING WITH A REASON RATHER THAN A ROUND NUMBER. A map is capped at 200KB and the
 * ground is packed alongside the palette, so the real limit is bytes and the room already
 * reports those. This is the second one: it stops a single held-down press turning into a
 * document nobody can undo their way out of, and it is far above any hand-drawn map.
 */
const MAX_GROUND = 800

/**
 * How soon after a press, in ms, or how short a way into it, in px of the screen, a second finger
 * still means the two of them together. Past both, the first finger was at work: see `down`.
 */
const PINCH_IN = 400
const PINCH_NEAR = 24

/**
 * Whether a list already has a map that keeping under this name would replace.
 *
 * The name as keeping files it — trimmed, and "Map" when blank, see `doc` — and in either case,
 * which is this browser's rule (saveMap). The account's is exact, so asking it this way says
 * Replace once or twice when it would not have, which is the side to be wrong on.
 */
const keyOf = (name: string) => (name.trim() || 'Map').toLowerCase()
const named = <T extends { name: string }>(list: readonly T[], name: string) =>
  list.filter((m) => m.name.toLowerCase() === keyOf(name))
const holds = (list: readonly { name: string }[], name: string) => named(list, name).length > 0

/**
 * Which copy the account holds under a name: its rows' ids and write times. Every write stamps
 * `updated_at` afresh, so a write from anywhere — another device, this page — is a different answer
 * here, and the same answer means nobody has written that name since.
 */
const copyOf = (rows: readonly PublishedMap[]) =>
  rows
    .map((r) => `${r.id} ${r.updated_at}`)
    .sort()
    .join(',')

/**
 * @param stamp a kept picture to open holding, by its id — Paint's "Stamp it on a map", the door
 *   a clean Keep offers. Read ONCE, as the maker mounts; after that the palette is the person's.
 */
export function MapMaker({ stamp }: { stamp?: string | null }) {
  const kept = useSyncExternalStore(subscribeGallery, gallery, gallery)
  /** the maps already kept, live — so one saved here is in this list without a reload */
  const mine = useSyncExternalStore(subscribeMaps, parkMaps, parkMaps)
  const [name, setName] = useState('')
  const [palette, setPalette] = useState<Drawing[]>([])
  const [pieces, setPieces] = useState<Piece[]>([])
  /* ⚠️ THE PICTURE `stamp` NAMES, OR THE NEWEST. By id and not "the first", though the picture
     just kept usually IS the first: one kept in another window in between is newer. It is state
     of the maker itself, so it holds through the kept-draft question below whichever way that is
     answered — Bring it back puts a map on the board and leaves the hand alone. */
  const [pick, setPick] = useState(() =>
    Math.max(
      0,
      kept.findIndex((a) => a.id === stamp),
    ),
  )
  const [does, setDoes] = useState('past')
  const [high, setHigh] = useState(0.5)
  /** how wide a stamp is, IN CREATURES — the world-unit width is outBy of this */
  const [fat, setFat] = useState(FAT.start)
  const [erasing, setErasing] = useState(false)
  const [scatter, setScatter] = useState(true)
  const [said, setLine] = useState<string | null>(null)
  /**
   * The map the last Keep put in THIS BROWSER, by the name the store holds it under — the door
   * beside "Kept …" leads to the park's gate with it chosen (see ExploreDoor, and handoff.ts).
   *
   * ⚠️ IT BELONGS TO ONE SENTENCE AND LEAVES WITH IT, which is why the two are set by one
   * function. Everything this maker says goes through setSaid — a refused Keep, a door placed, a
   * map deleted, the line clearing as the board changes — and each of those is a new sentence
   * that says nothing about the park. A door left standing beside "Deleted …" would be offering
   * the map that was just deleted. Only keep() hands a name over, and only for a Keep whose
   * browser copy landed: the park lists a map of your own from this browser's store and nowhere
   * else, so "kept on your account, too big for this browser" is a map it cannot walk.
   */
  const [keptHere, setKeptHere] = useState<string | null>(null)
  /**
   * Which Keep the door is for, counted.
   *
   * ⚠️ A SECOND KEEP IS A NEW ANSWER, AND THE DOOR WAS ALREADY THERE FOR IT. The door comes into
   * view as it is drawn (ExploreDoor), and one Keep after another leaves it drawn: seen in the
   * pane at 360x800 on 23 Dec 2026, Keep pressed at y120 with "Kept" and the door at y889 from
   * the Keep before, and the page did not move. So each Keep that lands draws its own.
   */
  const [keptTimes, setKeptTimes] = useState(0)
  const setSaid = useCallback((line: string | null, here: string | null = null) => {
    setLine(line)
    setKeptHere(here)
    if (here) setKeptTimes((n) => n + 1)
  }, [])
  /**
   * A Keep still out: the button stays down until it is answered, as the park's Share does with
   * parksBusy. ⚠️ A SECOND PRESS INSIDE THE FIRST ONE'S ROUND TRIPS READ THE SAME LIST, so it wrote
   * expecting the same copy, was refused as lost over the first press's own write, and finished
   * last — "Not kept — changed just now" about a map that was kept, and "a reload offers it back"
   * with the draft already cleared (found in review).
   */
  const [keeping, setKeeping] = useState(false)
  /**
   * What is on the account, which is not the same list as what is in this browser.
   *
   * ⚠️ THE DIFFERENCE IS THE WHOLE POINT OF THE ACCOUNT. A map made on a phone, or made here
   * before this browser ran out of room, exists and is not in localStorage — and before this it
   * was invisible, which made the account look like it had lost it.
   *
   * ⚠️ AND IT IS ASKED, NOT WATCHED — SO IT IS A HINT, NEVER THE CHECK. It is read on mount, by
   * Retry and ✕, and by every Keep. Another device changes it whenever somebody keeps a map there,
   * and nothing here hears that; so what it says can be hours old in an editor left open, and the
   * button's word is drawn from it while Keep asks again at the press before writing (see keep).
   */
  /* ⚠️ and a failed read stays one, said with Retry — it was `[]`, which drew an account that
     had eaten every map on it (the Supabase failure audit, mapsCloud.ts:132). `null` is "not
     answered yet", and neither is read as "nothing there". */
  const [shared, setShared] = useState<Read<PublishedMap[]> | null>(null)
  const [sharedRetrying, setSharedRetrying] = useState(false)
  /**
   * The account's copy of a name that a press may replace without asking: `copyOf` its rows, as
   * read. Set when this page wrote it, when it was opened from the account, or when a press has
   * just said the account holds it — and good only while the account still answers the same, so a
   * write from anywhere else since makes the next press ask again. See keep.
   *
   * ⚠️ ONE PER NAME, BY `keyOf` — a Map, so a map called "constructor" is not a record somebody
   * already holds. It was a single slot, so keeping this board as "Pond", or a press asking about
   * "Lake", overwrote the record of the "Garden" it was opened from; renamed back, the board had
   * no record for its own name and the list's copy — a phone's by then — was gone over unasked
   * (found in review). Only openDoc empties it: a different board is a different copy.
   * `''` is a record of a copy nobody knows, which matches nothing, so the next press asks once.
   */
  const [agreed, setAgreed] = useState<ReadonlyMap<string, string>>(() => new Map())
  const agree = (key: string, copy: string) => setAgreed((a) => new Map(a).set(key, copy))
  /**
   * ⚠️ WHICH BOARD AN AGREEMENT WAS EARNED FOR — bumped by every openDoc. A press sets its
   * agreement after a round trip, and a board opened inside that trip is a different copy: the
   * read after a too-big write said "an older copy is still in this browser", and opening that
   * copy before the read came back let the agreement earned by the big board replace the
   * account's newer map from the old one, with no confirming press (found in review).
   */
  const board = useRef(0)
  /** undefined until asked — "signed out" and "haven't looked" are different answers */
  const [signedInNow, setSignedInNow] = useState<boolean | undefined>(undefined)
  const [pulling, setPulling] = useState<string | null>(null)
  /**
   * The kept map whose ✕ is asking, by id. ⚠️ ONE PRESS DELETED A MAP BY NAME, from this browser
   * and — signed in — from the account too, and neither is a copy anything can put back: this
   * browser's may be the only one there is, and the account's may be a different map of that name
   * kept on a phone, which this page has never read. An undo could restore at most the half it
   * holds, so the ✕ asks instead, naming where it goes from.
   */
  const [binAsk, setBinAsk] = useState<string | null>(null)
  /* Keep it hands focus back to the ✕ that asked, rather than to the page */
  const binOpener = useRef<HTMLButtonElement>(null)
  /**
   * The account map, by name, that asks before it opens — one this browser has a map of the same
   * name as. ⚠️ THAT ROW WAS HIDDEN, and hiding was what kept this browser's copy safe: opened from
   * the account, the board is the account's copy and Keep may replace it there without asking
   * (`agree`), and keeping writes this browser's copy of the name as well. The two may be
   * different maps — one kept signed out, or before a phone kept that name — so the row is shown,
   * marked, and its press says what keeping it here would replace before it opens anything.
   *
   * ⚠️ "THE SAME NAME" HERE IS KEEPING'S, NOT THE MARK'S (found in review). The mark is exact, but
   * saveMap files a name in either case, so "Garden" opened from the account and kept goes over
   * this browser's "garden" just the same. Asked by the exact rule, that row opened at the first
   * press and the replace it exists to warn about went through unasked — so the question is
   * asked by `holds`, the rule that does the replacing.
   */
  const [twinAsk, setTwinAsk] = useState<string | null>(null)
  const twinOpener = useRef<HTMLButtonElement>(null)
  /**
   * The other question, asked at both doors a kept map comes in by, and only over an unsaved board:
   * opening one replaces what is on it, which may be the only copy.
   */
  const ask = useAsk()
  const askToReplace = (opening: string) =>
    ask.confirm({
      title: `Open "${opening}" instead of the map you have not kept?`,
      yes: 'Open it',
      no: 'Stay here',
    })
  /**
   * Who is signed in, then the account's list for them. ⚠️ "Could not tell" is a FAILED READ of
   * that list, said with Retry — it stopped here, so the list never drew and nothing said why,
   * which is the silence the alert exists for (found in review). The last answer about who you are
   * stands, as at the press.
   */
  const askAccount = useCallback(async (): Promise<Read<PublishedMap[]> | null> => {
    const yes = await signedIn()
    if (yes === null)
      return { ok: false, why: 'Couldn’t check that you’re signed in.', transient: true }
    setSignedInNow(yes)
    return yes ? myPublished() : null
  }, [])
  useEffect(() => {
    let gone = false
    void askAccount().then((r) => !gone && setShared(r))
    return () => {
      gone = true
    }
  }, [askAccount])
  const wide = outBy(fat)

  /** stamping things down, drawing the ground under them, or saying where you arrive */
  const [mode, setMode] = useState<'stamp' | 'draw' | 'spawn' | 'block' | 'door'>('stamp')
  const [doors, setDoors] = useState<Door[]>([])
  /** which kept map the next door leads to; '' until one is chosen */
  const [leadsTo, setLeadsTo] = useState('')
  /**
   * ⚠️ A REF, NOT STATE, AND A TICK BESIDE IT. The grid is 23040 cells painted at
   * pointer speed; copying it on every move to satisfy React would be twenty-three thousand
   * bytes per frame for a picture React does not draw anyway — the canvas does. So the array
   * is mutated in place and a counter says when it changed, which is the same split the ground
   * already makes between `done` and what is on screen.
   */
  const cells = useRef<Uint8Array>(blankZone())
  const [blockTick, setBlockTick] = useState(0)
  const [blocking, setBlocking] = useState(true)
  const [zfat, setZfat] = useState(2)
  const [ground, setGround] = useState<Stroke[]>([])
  const [spawn, setSpawn] = useState<Spot | null>(null)
  const [tool, setTool] = useState<Tool>('brush')
  const [ink, setInk] = useState(GROUND_INK[0])
  const [nib, setNib] = useState(NIB.start)
  const [alpha, setAlpha] = useState(1)
  /**
   * Everything you can take back, whatever you did.
   *
   * ⚠️ IT WAS THE GROUND AND ONLY THE GROUND, which is worse than nothing: a button labelled
   * Undo teaches you that mistakes are cheap, and then four of the five things you can do to a
   * map could not be taken back. Reported after a real session — "there wasn't the undo's that
   * I wanted when trying to edit things or draw the no walk zone". Stamping, the no-walk zone,
   * the spawn and the doors were all one-way.
   *
   * ⚠️ A STEP IS THE SLICE THAT IS ABOUT TO CHANGE, not the whole document — see edits.ts. And
   * it is taken at the START OF A GESTURE, so a drag that lays thirty trees or paints a long
   * stroke of no-walk comes back in one press, which is what a hand expects. A second finger puts
   * back the same slice, for the same reason — see `begun`.
   */
  const [hist, setHist] = useState<History<Step>>(() => emptyHistory<Step>())

  /** what a part of the map looks like right now, ready to be remembered */
  const grab = (k: Step['k']): Step =>
    k === 'pieces'
      ? { k, v: pieces }
      : k === 'ground'
        ? { k, v: ground }
        : k === 'spawn'
          ? { k, v: spawn }
          : k === 'doors'
            ? { k, v: doors }
            : /* ⚠️ copied, because the zone is mutated in place — a reference would be a step
                 that changes underneath itself the moment you paint again */
              { k, v: cells.current.slice() }

  /** put a remembered part back */
  const put = (step: Step) => {
    if (step.k === 'pieces') setPieces(step.v)
    else if (step.k === 'ground') setGround(step.v)
    else if (step.k === 'spawn') setSpawn(step.v)
    else if (step.k === 'doors') setDoors(step.v)
    else {
      cells.current = step.v
      setBlockTick((n) => n + 1)
    }
  }

  /**
   * ⚠️ NOT INSIDE A STATE UPDATER, which is the bug this room already shipped once. React
   * double-invokes an updater in StrictMode, so building the stack in one pushed every step
   * twice: "draw one line, undo, redo" gave two lines. Called from an event handler, against
   * the value this render already has, it happens exactly once.
   */
  const remember = (k: Step['k']) => setHist(noteEdit(hist, grab(k)))

  const field = useRef<HTMLDivElement | null>(null)
  const stage = useRef<HTMLDivElement | null>(null)
  const sheet = useRef<HTMLCanvasElement | null>(null)
  const props = useRef<HTMLCanvasElement | null>(null)
  const fence = useRef<HTMLCanvasElement | null>(null)
  /**
   * What part of the world you are looking at: the world fraction at the field's top-left, and
   * how far in.
   *
   * ⚠️ THE SAME MODEL THE PAINT ROOM USES, on purpose — `off` plus `scale`, zoom toward the
   * pointer, and an offset clamped to `1 - 1/scale` so the view can never leave the paper. It
   * is the room next door and somebody moving between them should not have to learn a second
   * set of rules.
   *
   * ⚠️ A REF, BECAUSE PANNING IS SIXTY FRAMES A SECOND. The zoom is mirrored into state for
   * the readout; the offset never is, and the things that depend on it are moved by hand in
   * `place`.
   */
  const view = useRef({ x: 0, y: 0, z: 1 })
  const [zoom, setZoom] = useState(1)
  /** a middle-button or space-held drag that moves the view instead of drawing on it */
  const shove = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const [spacing, setSpacing] = useState(false)
  /**
   * Every finger currently down, and what a two-finger gesture started from.
   *
   * ⚠️ BECAUSE A PHONE HAS NO ctrl KEY AND NO MIDDLE BUTTON, which is where the other
   * two ways in fail — and the phone is where this matters most: the field is three hundred
   * pixels wide there and holds three screenfuls of park. Without this, zooming in on a phone
   * would work and then strand you, able to see a quarter of the map and unable to reach the
   * rest.
   */
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{
    d: number
    cx: number
    cy: number
    z: number
    wx: number
    wy: number
  } | null>(null)
  /** each palette drawing rasterised once, then blitted wherever it was stamped */
  /** one STRIP per picture: a single canvas for a still drawing, one per frame for an animation */
  const sprites = useRef(new Map<Drawing, HTMLCanvasElement[]>())
  /** how much of STAMP_FRAMES_MOST the current palette has spent */
  const framesBaked = useRef(0)
  /**
   * ⚠️ TWO SURFACES, THE SAME WAY THE PAINT ROOM DOES IT. Everything committed is painted
   * once onto `done`; the stroke being dragged is drawn on a copy of it each move. Repainting
   * the whole ground on every pointermove would get slower with every line already there,
   * which is the one thing a drawing surface must not do.
   */
  const done = useRef<HTMLCanvasElement | null>(null)
  const live = useRef<Stroke | null>(null)
  /** the strokes this same drag has already filled — see `pointsIn`, and `up`, which keeps them */
  const laid = useRef<Stroke[]>([])
  /**
   * where the last stamp of a drag went, so the next one keeps its distance — see `sow` — or the
   * last place the no-walk brush was seen, so the next dab joins up with it
   */
  const sown = useRef<Spot | null>(null)
  /** whether a stamping drag is in progress — the drawing modes use `live` for the same job */
  const held = useRef(false)
  /**
   * What the press now down is about to change, and the history as it was before it — what a second
   * finger puts back. Null when no press is down, or when it changed nothing. With when it landed and
   * how far it has gone since, along its own way, which is how work is told from the start of a pinch.
   */
  const begun = useRef<{ step: Step; hist: History<Step>; at: number; gone: number } | null>(null)
  /** ⚠️ read inside a non-passive wheel listener, which is wired once and cannot re-close */
  const now = useRef(mode)
  now.current = mode

  /**
   * ⚠️ CROPPED ONCE, HERE, AND MEMOISED. A stamp is the thing somebody drew, not the sheet
   * it was drawn on — see cropToInk. Doing it in a memo also keeps each cropped drawing's
   * identity stable, which is what lets `palette.indexOf` go on recognising a repeat stamp as
   * the same picture instead of adding a second copy of it.
   */
  const stamps = useMemo(
    () => kept.map((a) => ({ id: a.id, name: a.name, art: cropToInk(a.art) })),
    [kept],
  )
  const chosen = stamps[pick]?.art ?? null

  /**
   * The ground as a drawing.
   *
   * ⚠️ ITS PAPER IS THE WORLD, which is the one thing that has to be said here and nowhere
   * else. `ratio` is what every reader uses to know the shape of the page a drawing was made
   * on, and this page is the park — so a circle drawn on the field is a circle in the park,
   * and a stroke width that is a fraction of the short side is a fraction of the world's
   * height wherever it is later baked.
   */
  const inkDoc: Drawing | null = useMemo(
    () =>
      ground.length
        ? { v: 1, name: 'ground', ratio: MAP_GUIDE.paper, bg: null, strokes: ground }
        : null,
    [ground],
  )

  /* ⚠️ packed only when it actually changed, not on every render: see blockTick */
  const block = useMemo(
    () => (zoneIsEmpty(cells.current) ? null : packZone(cells.current)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blockTick],
  )

  const doc: MapDoc | null = useMemo(
    () =>
      (palette.length && pieces.length) || inkDoc || block
        ? {
            v: 1,
            name: name.trim() || 'Map',
            palette,
            pieces,
            ground: inkDoc,
            spawn,
            block,
            doors,
          }
        : null,
    [name, palette, pieces, inkDoc, spawn, block, doors],
  )

  /** nothing is being drawn, laid or painted any more. What a press has already put down stays. */
  const letGo = () => {
    live.current = null
    laid.current = []
    begun.current = null
    held.current = false
    sown.current = null
  }

  /** Put a whole map on the board to work on — a kept one, or an unsaved one brought back. */
  const openDoc = (d: MapDoc) => {
    /* ⚠️ a finger may still be down on the last map, and what it had begun was the last map's: its
       line, its stamps, and the pieces a second finger would put back */
    letGo()
    setName(d.name)
    setPalette(d.palette)
    setPieces(d.pieces)
    setGround(d.ground?.strokes ?? [])
    setSpawn(d.spawn)
    cells.current = readZone(d.block) ?? blankZone()
    setBlockTick((n) => n + 1)
    setDoors(d.doors)
    /* ⚠️ a different map is a different history. Keeping it would let Undo put a piece of the
       last map into this one, which is the worst thing an undo can do: quietly mix two
       documents. */
    setHist(emptyHistory<Step>())
    setErasing(false)
    board.current++
    /* ⚠️ and a different map is a different copy: whatever a press had agreed to replace on the
       account was agreed about the last board. A copy from this browser is never the account's
       on its own say-so — see keep — so only the account's own door sets it again. */
    setAgreed(new Map())
  }

  /**
   * ⚠️ THE MAP BEING MADE OUTLIVES A RELOAD AND ✕ CLOSE (drafts/useKeptDraft). It was React state
   * here and nothing else until ⬇ Keep, so closing the maker, leaving Paint, a reload or a
   * pull-down on a phone threw a map away — the way a whole minion was lost in this same room on
   * 27 Nov 2026. It goes through readMapDoc on the way back, the reader a stranger's map comes
   * through, and is offered rather than put back because it replaces the board.
   */
  const wip = useKeptDraft<MapDoc | null>({
    kind: 'map',
    value: doc,
    isEmpty: (d) => !d,
    parse: readMapDoc,
    restore: (d) => {
      if (!d) return
      openDoc(d)
      /* ⚠️ A COPY NOBODY KNOWS, not no record (found in review). The draft holds the map and not
         where it came from — one opened from the account and edited is exactly what it carries
         across a reload — and with no record, the list read on the way in, showing a phone's
         newer copy by then, counted as one the press may go over. So the first press asks. */
      agree(keyOf(d.name), '')
      setSaid(`Brought back "${d.name}", not kept yet.`)
    },
    offer: true,
  })
  /**
   * ⚠️ THE PARK IS THE SIZE IT IS, AND THIS SAID OTHERWISE. It read out worldOf — how
   * big a world would hold everything placed — as though that were the size you get, so
   * stamping something big against the right edge made it announce "4×3 screens" while the park
   * has been a fixed three by three throughout. A readout that promises room nobody can walk in
   * is worse than no readout.
   *
   * So it says the park's own size, and uses worldOf for the thing worldOf is actually good
   * for: noticing that a piece hangs over the edge of the world. Which is worth knowing — the
   * walker is held inside 0..1, so the far half of that piece is somewhere nobody can stand.
   */
  const needs = doc ? worldOf(doc) : null
  const overEdge = !!needs && (needs.across > PARK.across || needs.down > PARK.down)
  const bytes = doc ? mapBytes(doc) : 0

  /**
   * Everything already committed, onto the off-screen copy — only when it actually changes.
   *
   * ⚠️ THE CANVAS IS THE FIELD, AND THE VIEW IS A TRANSFORM ON IT. The obvious way to zoom is
   * to make the canvas as big as the zoomed world and let CSS scale it, and it is wrong twice:
   * at six times in it would be a fifty-megapixel buffer, and it would be a six-times
   * magnification of pixels drawn for one — soft edges on work somebody zoomed in to do
   * precisely. Drawing through a transform means every zoom level is rendered at the screen's
   * own resolution and the buffer never changes size.
   *
   * ⚠️ AND paintDrawing's WIDTH IS THE ZOOMED WORLD, not the field, which is what makes a
   * stroke's width scale with the zoom — `w` is a fraction of the short side, so handing it the
   * field's size would draw hairlines at 6× on a picture whose lines are a creature thick.
   */
  const settle = useCallback(() => {
    const c = sheet.current
    if (!c) return
    const r = c.getBoundingClientRect()
    if (r.width < 2) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pw = Math.round(r.width * dpr)
    const ph = Math.round(r.height * dpr)
    if (c.width !== pw || c.height !== ph) {
      c.width = pw
      c.height = ph
    }
    let back = done.current
    if (!back) {
      back = document.createElement('canvas')
      done.current = back
    }
    if (back.width !== pw || back.height !== ph) {
      back.width = pw
      back.height = ph
    }
    const bc = back.getContext('2d')
    if (!bc) return
    bc.setTransform(1, 0, 0, 1, 0, 0)
    bc.clearRect(0, 0, pw, ph)
    const { x, y, z } = view.current
    bc.translate(-x * z * pw, -y * z * ph)
    if (inkDoc) paintDrawing(bc, inkDoc, pw * z, ph * z)
    /* and what a drag still going has finished with, or zooming in the middle of one hides it */
    for (const k of laid.current) paintStroke(bc, k, pw * z, ph * z)
  }, [inkDoc])

  /** a full stroke of a drag that has not ended: onto the committed copy, so no move draws it again */
  const lay = useCallback((k: Stroke) => {
    laid.current.push(k)
    const back = done.current
    const bc = back?.getContext('2d')
    if (!back || !bc) return
    const { x, y, z } = view.current
    bc.setTransform(1, 0, 0, 1, 0, 0)
    bc.translate(-x * z * back.width, -y * z * back.height)
    paintStroke(bc, k, back.width * z, back.height * z)
  }, [])

  /**
   * Every stamped piece, on one canvas.
   *
   * ⚠️ THE SAME ARGUMENT Scenery MAKES IN THE PARK, and it became true here the moment the
   * piece limit went from four hundred to two thousand: each one was an element carrying its own
   * ArtThumb canvas, which is two thousand canvases in a card, rebuilt by React whenever the
   * view moved. A palette holds at most twenty-four pictures however many pieces there are, so
   * this is twenty-four bakes and however many drawImage calls survive the cull.
   */
  const stand = useCallback(() => {
    const c = props.current
    if (!c) return
    const r = c.getBoundingClientRect()
    if (r.width < 2) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pw = Math.round(r.width * dpr)
    const ph = Math.round(r.height * dpr)
    if (c.width !== pw || c.height !== ph) {
      c.width = pw
      c.height = ph
    }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, pw, ph)
    const { x, y, z } = view.current
    if (sprites.current.size > 48) {
      sprites.current.clear()
      framesBaked.current = 0
    }
    /* ⚠️ read once for the whole pass, so everything sharing a phase stays in step with itself */
    const now = performance.now() / 1000
    for (const p of pieces) {
      const art = palette[p.art]
      if (!art) continue
      const ar = art.ratio > 0.05 && art.ratio < 20 ? art.ratio : 1
      /* a width in world-x is that fraction of the zoomed world; the height follows the
         picture's own proportions, which is right because the field is the world's shape */
      const mw = p.wide * z * pw
      const mh = mw / ar
      const cx = (p.at.x - x) * z * pw
      const cy = (p.at.y - y) * z * ph
      if (cx + mw / 2 < 0 || cx - mw / 2 > pw || cy + mh / 2 < 0 || cy - mh / 2 > ph) continue
      let strip = sprites.current.get(art)
      if (!strip) {
        /**
         * ⚠️ ONE CANVAS PER FRAME, AND THE SAME BARGAIN THE PARK MAKES. A palette holds at most
         * twenty-four pictures however many pieces there are, so this is more BAKES and exactly
         * the same number of drawImage calls — see Scenery, which pays for animation the same
         * way and for the same reason.
         *
         * ⚠️ AND A BUDGET FOR THE SAME REASON, against this file's own sprite size — see
         * STAMP_FRAMES_MOST, which does the arithmetic in 192s rather than borrowing the park's
         * 256s. Running out draws the first frame, which is what a stamp looked like before any
         * of this.
         */
        const loop = loopFrames(art)
        const afford = loop.length > 1 && framesBaked.current + loop.length <= STAMP_FRAMES_MOST
        const one = (frame?: number) => {
          const c2 = document.createElement('canvas')
          c2.width = SPRITE
          c2.height = Math.max(1, Math.round(SPRITE / ar))
          const sc = c2.getContext('2d')
          if (sc)
            paintDrawing(sc, art, c2.width, c2.height, frame === undefined ? undefined : { frame })
          return c2
        }
        const cells = afford ? loop.map((f) => one(f)) : [one()]
        /* ⚠️ the budget is CANVASES, not ticks: a held frame is the same canvas over again */
        framesBaked.current += cells.length
        strip = afford ? spread(cells, loop, art.holds) : cells
        sprites.current.set(art, strip)
      }
      const sp = strip[stampFrame(strip.length, art.fps, p.at, now)] ?? strip[0]
      ctx.drawImage(sp, cx - mw / 2, cy - mh / 2, mw, mh)
      if (p.kind === 'wall') {
        ctx.save()
        ctx.strokeStyle = 'rgba(200,180,120,.55)'
        ctx.setLineDash([4, 4])
        ctx.strokeRect(cx - mw / 2, cy - mh / 2, mw, mh)
        ctx.restore()
      }
    }
  }, [pieces, palette])

  /**
   * Whether anything on the sheet actually has frames to play.
   *
   * ⚠️ MEMOISED TO A BOOLEAN ON PURPOSE. The effect below owns an animation loop, and this
   * project's own rule is that "an effect whose dependency is rebuilt every render tears down and
   * rebuilds whatever it owns" — `pieces` is a new array on most renders, so depending on it
   * directly would stop and restart the loop constantly. A boolean only changes when the answer
   * does: the first framed stamp placed, and the last one removed.
   */
  const moving = useMemo(
    () =>
      pieces.some((pc) => {
        const a = palette[pc.art]
        return !!a && loopFrames(a).length > 1
      }),
    [pieces, palette],
  )

  /**
   * The editor's stamps animate, so what you place is what you walked.
   *
   * ⚠️ IT NEEDS A CLOCK AND THE PARK DOES NOT, which is the one real difference between the two
   * renderers. Scenery's draw effect carries the note "no dependency array on purpose: the camera
   * moves every frame, and this IS the frame" — the park is already repainting. Here `stand` is
   * called when the view moves and not otherwise, so a stamp would sit on frame 0 until you
   * panned.
   *
   * ⚠️ AND NOTHING TICKS FOR A MAP WITH NO ANIMATION IN IT. Every map made until now is a still
   * map, and none of them should start spending a frame budget because this feature exists.
   */
  useEffect(() => {
    if (!moving) return
    let on = true
    let h = requestAnimationFrame(function tick() {
      if (!on) return
      stand()
      h = requestAnimationFrame(tick)
    })
    return () => {
      on = false
      cancelAnimationFrame(h)
    }
  }, [moving, stand])

  /** what you can see: everything committed, plus the one being dragged right now */
  const show = useCallback(() => {
    const c = sheet.current
    const back = done.current
    if (!c || !back) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.drawImage(back, 0, 0)
    if (live.current) {
      /* the same transform `settle` painted the committed strokes with, or the one under your
         hand would land somewhere else entirely the moment you zoomed in */
      const { x, y, z } = view.current
      ctx.translate(-x * z * c.width, -y * z * c.height)
      paintStroke(ctx, live.current, c.width * z, c.height * z)
    }
  }, [])

  /** put the world layer where the view says, without asking React to redraw two thousand things */
  const place = useCallback(() => {
    const w = stage.current
    if (!w) return
    const { x, y, z } = view.current
    w.style.width = `${z * 100}%`
    w.style.height = `${z * 100}%`
    w.style.left = `${-x * z * 100}%`
    w.style.top = `${-y * z * 100}%`
  }, [])

  const redraw = useCallback(() => {
    place()
    settle()
    show()
    stand()
  }, [place, settle, show, stand])

  /** the view can never leave the paper: at 1x it IS the paper, further in it can roam */
  const rein = (z: number) => {
    const span = 1 - 1 / z
    view.current.x = Math.max(0, Math.min(span, view.current.x))
    view.current.y = Math.max(0, Math.min(span, view.current.y))
  }

  /**
   * ⚠️ TOWARD THE POINTER, NOT THE MIDDLE. Zooming about the centre slides the thing you were
   * looking at off to one side and you spend the whole time chasing it — the same note the paint
   * room's wheel carries, and the same arithmetic.
   */
  const closer = (to: number, fx = 0.5, fy = 0.5) => {
    const now = view.current
    /* going all the way out has only one answer for where the view sits, and it is the corner */
    if (to <= ZOOM.min) {
      now.x = 0
      now.y = 0
      now.z = 1
      setZoom(1)
      redraw()
      return
    }
    const next = Math.max(ZOOM.min, Math.min(ZOOM.max, to))
    const wx = now.x + fx / now.z
    const wy = now.y + fy / now.z
    now.x = wx - fx / next
    now.y = wy - fy / next
    now.z = next
    rein(next)
    setZoom(next)
    redraw()
  }
  /**
   * ⚠️ REACHED THROUGH A REF BY THE WHEEL LISTENER, which is wired once. Called
   * directly it would be the `closer` from the first render forever, holding the first `stand`
   * — so zooming would repaint the pieces you had when the field mounted, which is none.
   */
  const zoomer = useRef(closer)
  zoomer.current = closer

  /** while a kept draft is being offered there is no field on the page, and the next one is a new one */
  const asking = !!wip.offered

  useEffect(() => {
    redraw()
    window.addEventListener('resize', redraw)
    return () => window.removeEventListener('resize', redraw)
    /* ⚠️ `asking` because Start fresh changes nothing else, and its field has canvases of its own
       that nothing had sized or painted yet */
  }, [redraw, asking])

  /**
   * ⚠️ AND WHEN ONLY THE FIELD CHANGES SIZE, which the window never says. In a window on the shared
   * canvas somebody drags the edge out, and the map went from 372px across to 672 on canvases still
   * painted for 372: everything on it stretched and blurred until the next edit. Text size is
   * another way.
   *
   * Wired once a field and asked through a ref, because an observer reports the moment it starts
   * watching: on `redraw` itself, every stamp would paint the map twice.
   */
  const redrawer = useRef(redraw)
  redrawer.current = redraw
  useEffect(() => {
    if (!field.current) return
    const seen = new ResizeObserver(() => redrawer.current())
    seen.observe(field.current)
    return () => seen.disconnect()
  }, [asking])

  /**
   * ⚠️ SPACE IS HELD, NOT PRESSED, which is why this is a key listener and not a button.
   * Every mode already spends a drag on something — stamping, drawing, painting a zone — so
   * the pan gesture has to be one that cannot be confused with any of them. Space-drag and the
   * middle button are what every drawing program uses for exactly this reason.
   */
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return
      const t = e.target as HTMLElement | null
      /* not while somebody is typing the map's name */
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      setSpacing(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacing(false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  /**
   * The wheel over the map: plain is the page's, Shift sizes what you are about to put down, and
   * Ctrl or ⌘ zooms.
   *
   * ⚠️ THE BARE WHEEL SIZED THINGS UNTIL 30 Dec 2026, and that had been asked for (24 Sept). It was
   * taken back for the reason Paint gave its own up (90c7264b): the map is the biggest thing on the
   * page, so with the wheel taken there was no scrolling past it, and somebody trying to moved the
   * Fat slider without knowing. The sizing is still here, one key away.
   *
   * ⚠️ addEventListener WITH passive:false, NOT onWheel. React attaches wheel handlers
   * passively, and a passive listener may not call preventDefault — so through JSX the size
   * would change AND the page would scroll out from under the field at the same time. This is
   * the one thing here that cannot be written as a prop.
   *
   * ⚠️ AND IT ASKS THE ROOM THROUGH REFS AND UPDATERS. Wired once a field, so a listener closing
   * over `fat` would go on adding to whatever `fat` was when the field mounted.
   */
  useEffect(() => {
    const el = field.current
    if (!el) return
    /* what is left of a notch between one small event and the next, and when the last one came */
    let owed = 0
    let turnedAt = -Infinity
    const turn = (e: WheelEvent) => {
      const zooms = wheelZooms(e)
      const m = now.current
      /* the page's, and so is Shift on the two tabs that have nothing to size */
      if (!zooms && (!e.shiftKey || m === 'spawn' || m === 'door')) return
      /* ⚠️ Shift turns a wheel sideways in most browsers, so the turn arrives as deltaX */
      const by = e.deltaY || (zooms ? 0 : e.deltaX)
      if (!by) return
      e.preventDefault()
      /* the shared canvas zooms on a wheel of its own (CircuitCanvas): one turn must not do both */
      e.stopPropagation()
      if (zooms) {
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height) return
        zoomer.current(
          wheelScale(view.current.z, e),
          (e.clientX - r.left) / r.width,
          (e.clientY - r.top) / r.height,
        )
        return
      }
      const rested = e.timeStamp - turnedAt > WHEEL_REST
      turnedAt = e.timeStamp
      const turned = rested ? Math.sign(by) : notches(by, e.deltaMode)
      /* turning back starts again rather than paying off the other way first */
      owed = rested || owed * turned < 0 ? turned : owed + turned
      if (Math.abs(owed) < 1) return
      owed = 0
      const up = by < 0
      if (m === 'stamp') setFat((v) => notch(v, up, FAT))
      else if (m === 'block') setZfat((v) => notch(v, up, FAT))
      else setNib((v) => notch(v, up, NIB))
    }
    el.addEventListener('wheel', turn, { passive: false })
    return () => el.removeEventListener('wheel', turn)
    /* ⚠️ `asking`, or the field that arrives once a kept draft is answered never hears a wheel and
       Ctrl zooms the whole site instead of the map */
  }, [asking])

  /**
   * The painted zone, drawn over the scenery.
   *
   * ⚠️ OVER, NOT UNDER. It is a RULE rather than scenery — nothing in the park will ever draw
   * it — so on the field it has to be visible through whatever it covers, which is the one job a
   * translucent wash over the top does and a layer underneath cannot.
   *
   * ⚠️ SHOWN WHILE YOU PAINT IT, AND WHILE YOU PLACE A DOOR OR THE START — see `fenced`. This
   * said "only while you are painting it", and the reason it gave is still the reason it is
   * hidden for Stamp and Draw: a red film over the whole map is not what you want to look at
   * while placing a tree. But a door and the place you arrive are RULES too, and they have to
   * agree with this one. With the zone hidden, the start went down inside it without anybody
   * seeing, and a creature that starts in a no-walk zone cannot walk out — asked of zoneWalls and
   * slideAround themselves, it is stuck in every direction from most of the boxes a painted zone
   * becomes — which in the park reads as the movement keys being broken (live playtest on build
   * 177d306, 22 Dec 2026).
   *
   * `mode` is a dependency because the canvas is not in the DOM in the other two modes: coming
   * back to one that shows it mounts a blank canvas, and this is what paints it.
   */
  useEffect(() => {
    const c = fence.current
    if (!c) return
    const r = c.getBoundingClientRect()
    if (r.width < 2) return
    if (c.width !== ZONE.w || c.height !== ZONE.h) {
      c.width = ZONE.w
      c.height = ZONE.h
    }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, ZONE.w, ZONE.h)
    /* ⚠️ one cell is one PIXEL of this canvas and CSS stretches it to the field. Drawing
       rectangles at field resolution would be 23040 fillRects a frame; this is one image the
       size of the grid, and image-rendering:pixelated keeps the edges honest. */
    const img = ctx.createImageData(ZONE.w, ZONE.h)
    const g = cells.current
    for (let i = 0; i < g.length; i++) {
      if (!g[i]) continue
      const o = i * 4
      img.data[o] = 220
      img.data[o + 1] = 60
      img.data[o + 2] = 60
      img.data[o + 3] = 150
    }
    ctx.putImageData(img, 0, 0)
  }, [blockTick, mode])

  /**
   * Where a press landed IN THE WORLD, not on the screen.
   *
   * ⚠️ THROUGH THE VIEW, or everything would land where the cursor is rather than where
   * it is pointing the moment you zoom in — the inverse of what `place` and the canvases do to
   * put the world on screen. The paint room's `at` is the same three lines for the same reason.
   */
  const spotOf = (e: React.PointerEvent | React.MouseEvent) => {
    const r = field.current?.getBoundingClientRect()
    if (!r || r.width < 2) return null
    const { x, y, z } = view.current
    return {
      x: Math.max(0, Math.min(1, x + (e.clientX - r.left) / r.width / z)),
      y: Math.max(0, Math.min(1, y + (e.clientY - r.top) / r.height / z)),
    }
  }

  /**
   * ⚠️ THE PRESS IS SPENT ON ONE THING. Stamping and removing are a MODE rather than two
   * buttons on the same press, because a click that both places a rock and might delete the one
   * underneath is a click nobody can predict — the lesson the paint room's text tool already
   * learned about a control that swallowed the next drag.
   */

  /**
   * Put one down.
   *
   * ⚠️ AND A DRAG PUTS DOWN MANY, which is what a brush made out of a drawing IS. Asked for as
   * making brushes from the things you draw, and the honest reading of it is not a new kind of
   * ink: it is the stamp you already have, repeated along the gesture. That means a forest of
   * fifty trees is fifty positions and ONE picture in the palette, every one of them a real
   * place you can walk into — which a painted forest could never be.
   *
   * ⚠️ SPACED BY ITS OWN WIDTH, so the gap looks the same whatever size you are stamping.
   * A fixed spacing lays big trees far apart and small ones in a solid smear.
   *
   * ⚠️ AND SEVERAL AT ONCE, because one move of a quick hand can pass the places of four. They go
   * down together, in one update — see `furrow`.
   */
  const sow = (spots: Spot[]) => {
    if (!chosen || !spots.length) return
    if (pieces.length >= MAX_PIECES) {
      setSaid('That is as many things as one map holds.')
      return
    }
    /* ⚠️ the drawing joins the palette once, on its first stamp, and every later copy is an index */
    let at = palette.indexOf(chosen)
    if (at < 0) {
      at = palette.length
      setPalette((was) => (was.includes(chosen) ? was : [...was, chosen]))
    }
    const row = DOES.find((d) => d[0] === does) ?? DOES[0]
    /**
     * ⚠️ SCATTER IS A CHOICE, because both answers are right for different things. Dragging
     * a hedge wants them in a line and evenly sized; dragging a wood wants them not to look
     * planted. Off by default would make the first drag of a forest look like fence posts.
     */
    /* ⚠️ NEVER SCATTERED WHEN IT IS ALIVE. Scatter exists so a dragged wood does not look
       planted; a boss is one thing you put in one place, and nudging it off the spot you
       pressed — or rolling it 22% bigger — is the editor disagreeing with you about the one
       stamp where exactness is the entire point. */
    const alive = !!row[4]
    const off = scatter && !alive ? wide * 0.22 : 0
    sown.current = spots[spots.length - 1]
    const more = spots.map((s): Piece => {
      const jig = scatter && !alive ? 1 + (Math.random() - 0.5) * 0.45 : 1
      return {
        art: at,
        at: {
          x: Math.max(0, Math.min(1, s.x + (Math.random() - 0.5) * off)),
          y: Math.max(0, Math.min(1, s.y + (Math.random() - 0.5) * off)),
        },
        wide: wide * jig,
        kind: row[2],
        top: row[0] === 'stand' ? high : 0,
        ...(row[4] ? { life: row[4] } : {}),
      }
    })
    setPieces((was) => [...was, ...more].slice(0, Math.max(was.length, MAX_PIECES)))
    setSaid(null)
  }

  /** the places for stamps between the last one and here, each a stamp's own gap from the one before */
  const furrow = (from: Spot, to: Spot): Spot[] => {
    const gap = wide * (scatter ? 0.72 : 0.92)
    const far = apart(from, to)
    return Array.from({ length: Math.floor(far / gap) }, (_, i) => {
      const t = ((i + 1) * gap) / far
      return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
    })
  }

  /** take off whatever the press is over — and keep taking them off while the press moves */
  const rub = (s: Spot) => {
    setPieces((was) => {
      /* the nearest piece to the press, within its own half-width — so a miss removes nothing */
      let best = -1
      let near = Infinity
      was.forEach((p, i) => {
        const d = Math.hypot(p.at.x - s.x, p.at.y - s.y)
        if (d < p.wide / 2 && d < near) {
          near = d
          best = i
        }
      })
      return best < 0 ? was : was.filter((_, i) => i !== best)
    })
  }

  /** a press is about to change this part: remember it, for ↶ Undo and for a second finger */
  const begin = (k: Step['k'], at: number) => {
    const step = grab(k)
    begun.current = { step, hist, at, gone: 0 }
    /* ⚠️ once for the whole drag, so a line of thirty trees, a long stroke of no-walk paint or a
       scribble that filled five strokes is one press to take back */
    setHist(noteEdit(hist, step))
  }

  /** the no-walk brush, from the last place it was seen to here */
  const dab = (s: Spot) => {
    strokeZone(cells.current, sown.current ?? s, s, outBy(zfat) / 2, blocking)
    sown.current = s
    setBlockTick((n) => n + 1)
  }

  /** carry the line on to here — into a new stroke, begun where this one ends, if this one is full */
  const run = (s: Spot) => {
    const k = live.current
    if (!k) return
    const n = k.p.length
    if (n / 2 < pointsIn(k.t)) k.p.push(s.x, s.y)
    else {
      lay(k)
      live.current = { ...k, p: [k.p[n - 2], k.p[n - 1], s.x, s.y] }
    }
  }

  /** the press is over and what it did is kept, with its one step of Undo */
  const finish = () => {
    const k = live.current
    const before = laid.current
    letGo()
    if (!k) return
    /**
     * ⚠️ A TAP IS A DOT, NOT NOTHING. A two-point tool dragged nowhere would be a zero-sized
     * box, and a path of one point has no direction to be drawn along — so both get a second
     * point a hair away, which is what every freehand tool here already draws for a tap.
     */
    if (k.p.length < 4) k.p = [k.p[0], k.p[1], k.p[0] + 0.0004, k.p[1] + 0.0004]
    setGround((g) => [...g, ...before, k])
    /* ⚠️ the branch was already ended when this stroke STARTED — begin() does it, the same
       way it does for a stamp or a zone. Clearing it again here would be a second rule saying
       the same thing, free to disagree the day one of them moves. */
    setSaid(null)
  }

  /**
   * The press was never meant for the map: the part it changed as it was before, whichever of the
   * five it was. The history goes back with it, or Undo has a step in it that undoes nothing.
   */
  const takeBack = () => {
    const was = begun.current
    letGo()
    if (!was) return
    put(was.step)
    setHist(was.hist)
    setSaid(null)
  }

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    /**
     * ⚠️ A SECOND FINGER CANCELS THE FIRST ONE'S WORK. Putting two fingers on a drawing
     * surface means "move the paper", never "draw two lines" — and the stroke already begun is
     * thrown away rather than committed, because it was the beginning of a gesture that turned
     * out to be a pinch. Committing it would leave a stray mark every time somebody zoomed.
     *
     * ⚠️ BY PUTTING BACK WHAT THE PRESS REMEMBERED, whatever the press was. This cut `pieces` to a
     * count that only a stamping press took, while the no-walk brush held the same flag — so on a
     * phone, opening a kept map and pinching it in No-walk zones cut the pieces to nothing: every
     * tree and rock gone, and Undo put back the zone. One rule for the five parts has no count to be
     * wrong, and it takes back the dab of no-walk paint, the door and the start as well, each of
     * which a pinch used to leave behind.
     *
     * ⚠️ UNLESS THE FIRST ONE HAS BEEN AT WORK. A palm or a second finger that brushes the map at the
     * end of a long wall is not the start of a pinch, and taking that back lost all of it, with
     * nothing in Undo or Redo to bring it home. So a press that has gone on for a while AND gone
     * some way is finished instead, as if it had been let go, and one Undo still takes it back.
     */
    if (fingers.current.size === 2) {
      const [a, b] = [...fingers.current.values()]
      const r = field.current?.getBoundingClientRect()
      const was = begun.current
      if (was && was.gone > PINCH_NEAR && e.timeStamp - was.at > PINCH_IN) finish()
      else takeBack()
      shove.current = null
      if (r && r.width > 1) {
        const cx = (a.x + b.x) / 2
        const cy = (a.y + b.y) / 2
        const { x, y, z } = view.current
        pinch.current = {
          d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          cx,
          cy,
          z,
          /* the world point between the fingers, which is the one that must not move */
          wx: x + (cx - r.left) / r.width / z,
          wy: y + (cy - r.top) / r.height / z,
        }
      }
      redraw()
      return
    }
    if (fingers.current.size > 2) return
    /**
     * ⚠️ THE MIDDLE BUTTON, OR SPACE HELD, AND NOTHING ELSE. Every mode already spends
     * its drag: left-drag stamps a line, or draws, or paints a zone. A pan that shared any of
     * those would be a gesture you could not predict — the lesson the erase MODE already
     * learned about a press meaning two things.
     */
    if (e.button === 1 || (spacing && e.button === 0)) {
      /* the browser's autoscroll steals the middle button unless this is stopped */
      e.preventDefault()
      shove.current = { x: e.clientX, y: e.clientY, ox: view.current.x, oy: view.current.y }
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* the drag still works while the pointer stays inside */
      }
      return
    }
    if (e.button !== 0) return
    const s = spotOf(e)
    if (!s) return
    /* ⚠️ capture on every mode, not only drawing. A drag that lays a line of trees has exactly
       the same reason to keep receiving moves after the pointer leaves the field. */
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* it still works; it just stops at the edge */
    }
    if (mode === 'spawn') {
      begin('spawn', e.timeStamp)
      setSpawn(s)
      setSaid('That is where you will arrive.')
      return
    }
    if (mode === 'door') {
      if (!leadsTo) {
        setSaid('Choose which map it leads to first.')
        return
      }
      if (doors.length >= 8) {
        setSaid('Eight doors is as many as one map holds.')
        return
      }
      begin('doors', e.timeStamp)
      setDoors((was) => [...was, { at: s, wide: outBy(3), to: leadsTo }])
      setSaid(`A door to "${leadsTo}".`)
      return
    }
    if (mode === 'stamp') {
      held.current = true
      begin('pieces', e.timeStamp)
      if (erasing) rub(s)
      else sow([s])
      return
    }
    if (mode === 'block') {
      held.current = true
      begin('zone', e.timeStamp)
      dab(s)
      return
    }
    if (ground.length >= MAX_GROUND) {
      setSaid(
        'That is as much ink as one map holds. Rub some out, or keep this one and start another.',
      )
      return
    }
    /* ⚠️ at the start, like the stamping and the no-walk paint, so all five parts of a map
       are remembered the same way rather than this one being special */
    begin('ground', e.timeStamp)
    laid.current = []
    live.current = { t: tool, c: ink, a: alpha, w: downBy(nib), p: [s.x, s.y] }
    show()
  }

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const from = fingers.current.get(e.pointerId)
    if (from) {
      if (begun.current) begun.current.gone += Math.hypot(e.clientX - from.x, e.clientY - from.y)
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    const grip = pinch.current
    if (grip) {
      if (fingers.current.size < 2) return
      const [a, b] = [...fingers.current.values()]
      const r = field.current?.getBoundingClientRect()
      if (!r || r.width < 2) return
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const cx = (a.x + b.x) / 2
      const cy = (a.y + b.y) / 2
      const z = Math.max(ZOOM.min, Math.min(ZOOM.max, (grip.z * d) / grip.d))
      /* keep the world point that was between the fingers between the fingers */
      view.current.z = z
      view.current.x = grip.wx - (cx - r.left) / r.width / z
      view.current.y = grip.wy - (cy - r.top) / r.height / z
      rein(z)
      setZoom(z)
      redraw()
      return
    }
    const push = shove.current
    if (push) {
      const r = field.current?.getBoundingClientRect()
      if (!r || r.width < 2) return
      const { z } = view.current
      view.current.x = push.ox - (e.clientX - push.x) / r.width / z
      view.current.y = push.oy - (e.clientY - push.y) / r.height / z
      rein(z)
      redraw()
      return
    }
    if (held.current) {
      const s = spotOf(e)
      if (!s) return
      if (mode === 'block') return dab(s)
      if (erasing) return rub(s)
      /**
       * ⚠️ ONE PER PRESS WHEN IT IS ALIVE. A drag lays one every stamp's width, which is what
       * makes a forest and what would make forty bosses out of one careless drag — against a
       * piece limit of 2000 and a fight nobody could win. A creature is a thing you place,
       * not a texture you paint.
       */
      if (lifeOf(does)) return
      sow(sown.current ? furrow(sown.current, s) : [s])
      return
    }
    const k = live.current
    if (!k) return
    const s = spotOf(e)
    if (!s) return
    if (TWO_POINT.has(k.t)) {
      /* a box is where you started and where you are; there is never a third point */
      k.p = [k.p[0], k.p[1], s.x, s.y]
    } else {
      const last = { x: k.p[k.p.length - 2], y: k.p[k.p.length - 1] }
      /* ⚠️ a step of the HAND, so a shorter one the further in you are. The same distance on the map
         at any zoom made a small circle at 6× a shape with nine corners. */
      if (apart(s, last) < Math.max(FINEST, STEP / view.current.z)) return
      run(s)
    }
    show()
  }

  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    fingers.current.delete(e.pointerId)
    if (pinch.current) {
      /* ⚠️ lifting ONE of two fingers ends the gesture rather than handing the drag to the
         other one — otherwise letting go of a pinch draws a line to wherever the remaining
         thumb happens to be resting */
      if (fingers.current.size < 2) pinch.current = null
      return
    }
    /**
     * ⚠️ TAKEN BY THE BROWSER IS NOT LET GO. A door and the start go down the moment a finger lands,
     * and in those two tabs one finger may still scroll the page (see .map-field.is-placing): the
     * browser says nothing until it has moved a little, and then takes it with a pointercancel. So
     * scrolling past the map left a door on it every time.
     */
    const what = begun.current?.step.k
    if (e.type === 'pointercancel' && (what === 'doors' || what === 'spawn')) return takeBack()
    /* ⚠️ a path ends where the hand let go, not at the last point it was long enough to record.
       Not on a cancel, whose coordinates are nothing. */
    if (e.type === 'pointerup' && live.current && !TWO_POINT.has(live.current.t)) {
      const s = spotOf(e)
      const p = live.current.p
      if (s && apart(s, { x: p[p.length - 2], y: p[p.length - 1] }) > 0) run(s)
    }
    shove.current = null
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* nothing to release */
    }
    finish()
  }

  /**
   * Keeping a map.
   *
   * ⚠️ THE ACCOUNT FIRST, THE BROWSER SECOND, AND THE BROWSER IS NEVER THE REASON THIS FAILS.
   * Reported as hitting "Too big to keep — 264KB of 200KB" on a first serious map. That ceiling
   * was never about maps: localStorage is five megabytes for the whole origin, shared with the
   * gallery, the songs and the minions, so what it really said was "the smallest place this is
   * kept has decided how big it may be". Signed in, the account holds it — two megabytes a map
   * — and the browser keeps a copy if it fits.
   *
   * ⚠️ SIGNED OUT IT IS THE OLD RULE EXACTLY, because then the browser IS the only copy and a
   * refusal is the honest answer. Nothing silently loses a map either way.
   *
   * ⚠️ AND SIGNED IN IT NEVER WRITES BY NAME ON THE STRENGTH OF A FAILED, MISSING OR STALE READ.
   * park_map_put replaced by name and checked nothing about which copy it replaced, so a map kept
   * on a phone was overwritten from a laptop by a press that said Keep and a sentence that said
   * `Kept "Map".` So EVERY signed-in press asks park_map_mine first — one round trip — because the
   * list on screen is only as new as the last time this page asked, and another device keeps maps
   * whenever it likes:
   *   - it fails: nothing is written ANYWHERE, and it says so. Not even a copy here: one made on a
   *     check that never happened turned the button to Replace for a reason nobody checked, and
   *     would mark an account map of that name "also in this browser" about what may be a
   *     different map. The board is not lost — the draft (useKeptDraft) holds unkept work until
   *     something is kept, through a reload too.
   *   - it lists the name, and this press was not already agreed to replace THAT copy: nothing is
   *     written anywhere (a copy here would mark the account's as this browser's too), the
   *     answer is stored so the button turns to Replace, and it says what the account holds.
   *   - otherwise it writes, both copies.
   *
   * ⚠️ AND A REPLACE THIS BROWSER'S COPY EARNED IS NOT A REPLACE ON THE ACCOUNT. Maps do not sync,
   * so "Garden" here and "Garden" there may be two different maps — a phone's newer one, or the
   * one this browser was too small to hold — and the list that shows the account's can say only
   * that the name is in both places, never that they are one map. A press may replace the
   * account's copy without asking only when the page knows that copy: it wrote it, it opened it
   * from the account, or the button said Replace because of the account's list alone and the
   * account still answers the same. Otherwise the first press says so and the button reads
   * "Replace it on your account too";
   * the second press writes, if nobody else has written that name in between.
   * Why a press and not a cleverer check: the only way to know two copies are the same map is to
   * fetch the account's — up to 2MB — on every Keep, and the cost of being wrong is somebody's
   * map. So opening your own map, editing and keeping costs one extra press, once per opening, and
   * only when the account holds that name too; keeping again after that costs nothing.
   *
   * ⚠️ AND THE TWO ROUND TRIPS EITHER SIDE OF THE WRITE ARE CLOSED BY THE SERVER, the only place
   * they can be. Between the ask and the write, a phone's Keep of the same name was gone over at
   * once; between the write and the read after it, a phone's Keep was what that read saw, recorded
   * as this page's own copy, and gone over at the next press instead (found in review). park_map_put
   * kept the row id and answered with nothing, so nothing here could tell the two copies apart.
   * The write now names the copy the press read (heldAs: the list's own stamp for exactly this
   * name, or none), and park_map_put_expecting refuses it over any other as LOST: nothing is
   * written anywhere, and the press says the account's copy changed, as the ask does. It answers
   * with the stamp it wrote, so the read after it counts as this page's copy only when it shows
   * that stamp; otherwise the next press asks once.
   */
  /**
   * What the button says. It is drawn from the lists as last read, so it is a forecast: the press
   * is what checks.
   */
  const label = (n: string) => {
    const here = holds(mine, n)
    const there = shared?.ok ? named(shared.data, n) : []
    if (!here && !there.length) return '⬇ Keep the map'
    if (here && there.length && agreed.get(keyOf(n)) === copyOf(there))
      return '⬇ Replace it on your account too'
    return '⬇ Replace that map'
  }
  const keep = () => {
    if (keeping) return
    if (!doc) return setSaid('Put something on it first.')
    /* ⚠️ THE MAP AS IT WAS WHEN KEEP WAS PRESSED, which is what both copies store. The account
       answers after a round trip, and anything placed meanwhile is NOT in either copy — so that,
       not the board when the answer comes, is what markSaved is told (found in review). */
    const saving = doc
    const unkept = wip.unsaved
    const key = keyOf(saving.name)
    const here = holds(mine, saving.name)
    /* the account's copies this press may replace: one already agreed, and the one the button
       said Replace for when only the account's list held the name — which the person was shown,
       listed below under "On your account" */
    const listed = shared?.ok ? named(shared.data, saving.name) : []
    /* the board this press is about — an agreement it earns is set only while it is still up */
    const asOf = board.current
    /* ⚠️ THE LIST'S COPY ONLY WHERE THE PAGE HAS NO RECORD OF ITS OWN for that name. A board
       fetched or kept from here knows which copy it is; read again after a phone kept the name,
       the list's copy was the phone's, and counting it let the press go over it unasked (found
       in review). With an agreement, a different copy is "changed since", which asks. */
    const mayReplace = [
      agreed.get(key) ?? null,
      !here && listed.length && !agreed.has(key) ? copyOf(listed) : null,
    ]
    setKeeping(true)
    void (async () => {
      /**
       * ⚠️ ASKED AT EVERY PRESS, NOT TAKEN FROM MOUNT. The mount's answer is a round trip late in
       * the first moment after the page loads — read as "not signed in", that quietly saved to the
       * browser only, the exact failure this whole change exists to remove — and it is stale for
       * the rest of the page's life: a sign-out in another tab left every press asking the
       * account as nobody and saying "Not kept… Press again" about a press that could never work,
       * and a sign-in elsewhere left every press saving to the browser only (found in review).
       *
       * ⚠️ AND "COULD NOT TELL" IS A FAILED ASK, NOT A SIGN-OUT. It is mostly a local read, but
       * with the token expired it is a network refresh, and one that fails answers no session —
       * read as signed out, that saved to this browser only and said Kept (found in review). So it
       * writes nothing anywhere, like a failed park_map_mine below, and the last answer stands.
       */
      const yes = await signedIn()
      if (yes === null)
        return setSaid(
          `Not kept — couldn’t check that you’re signed in.${unkept ? ' It is still on this board, and a reload offers it back.' : ''} Press again to try.`,
        )
      setSignedInNow(yes)
      /* the account's stamp for exactly this name as the press read it, or none: the one copy the
         write below may replace, and the server refuses it over any other */
      let replacing: string | null = null
      /* the account, asked at the press — every press, see the note above */
      if (yes) {
        const now = await myPublished()
        setShared(now)
        /* ⚠️ "a reload offers it back" only while the board holds unkept work: the draft is
           dropped once the board is what was last kept or opened, and then nothing is at risk */
        if (!now.ok)
          return setSaid(
            `Not kept — couldn’t check the maps on your account.${unkept ? ' It is still on this board, and a reload offers it back.' : ''} Press again to try.`,
          )
        const there = named(now.data, saving.name)
        const copy = copyOf(there)
        if (there.length && !mayReplace.includes(copy)) {
          /* nothing written anywhere; the next press may replace this copy, and only this one —
             if this is still the board it was asked about */
          if (board.current === asOf) agree(key, copy)
          return setSaid(
            mayReplace.some(Boolean)
              ? `"${saving.name}" on your account has changed since this page read it. Press again to replace it.`
              : here
                ? `Your account has a map called "${saving.name}" too, which may not be this one. Press again to replace it there as well.`
                : `Your account already has a map called "${saving.name}". Press again to replace it, or rename this one.`,
          )
        }
        replacing = heldAs(now.data, saving.name)
      }
      /* ⚠️ THE ACCOUNT FIRST, THEN THIS BROWSER, because a write the account refuses as lost writes
         nothing here either: a copy here would hide the account's newer one from the list that
         fetches it, the rule the ask above keeps, met one round trip later. The board is not lost —
         the draft holds unkept work, through a reload too. */
      const cloud = yes ? await saveMapToAccount(saving, replacing) : null
      if (cloud && !cloud.ok && cloud.lost) {
        const after = await myPublished()
        setShared(after)
        /* the copy just read is the one the next press may replace, as after the ask above */
        if (board.current === asOf)
          agree(key, after.ok ? copyOf(named(after.data, saving.name)) : '')
        const offered = unkept ? ' It is still on this board, and a reload offers it back.' : ''
        return setSaid(
          cloud.held === null
            ? `Not kept — "${saving.name}" was deleted from your account just now.${offered} Press again to keep it there.`
            : `Not kept — "${saving.name}" on your account changed just now.${offered} Press again to replace it.`,
        )
      }
      const local = saveMap(saving)
      if (cloud?.ok || local) wip.markSaved(saving)
      if (cloud?.ok) {
        /* ⚠️ it is safe at this point whatever the browser did, so the sentence says the thing
           that is true rather than the thing that happened most recently. And when this browser
           refused it for its size, an older copy of that name may still be here — it is not
           this page's to delete, but "not stored here" would be false about it */
        const notHere = holds(parkMaps(), saving.name)
          ? 'It is too big for this browser, which still has an older copy.'
          : bytes > MAP_LIMIT.bytes
            ? 'It is too big for this browser, so it is not stored here.'
            : 'This browser is full, so it is not stored here.'
        /* the door goes with the browser's copy, by the name the store kept it under — and so
           not with "on your account" alone, a map the park cannot list (see keptHere) */
        setSaid(
          local ? `Kept "${saving.name}".` : `Kept "${saving.name}" on your account. ${notHere}`,
          local?.name,
        )
        /* ⚠️ AND THE LIST IS TOLD, because it was read before this write and would otherwise
           say Keep for a name the account now holds — the browser-full case, where `mine` does
           not have it either. The copy it now names is taken as this page's own — so the next
           press may replace it without asking — only when it carries the stamp this write
           answered with. Another device's Keep inside this round trip carries its own, and is
           asked about. A failed re-read is said, and the next press asks. */
        const after = await myPublished()
        setShared(after)
        /* ⚠️ A FAILED READ-BACK STILL LEAVES A RECORD, of a copy nobody knows (''). Cleared, the
           list's copy of the name counted for the next press — and a Retry after a phone kept
           that name made the phone's copy the list's, which was then written over unasked
           (found in review). An unknown copy matches nothing, so the next press asks once. */
        if (board.current === asOf)
          agree(
            key,
            after.ok && heldAs(after.data, saving.name) === cloud.at
              ? copyOf(named(after.data, saving.name))
              : '',
          )
        return
      }
      if (local) {
        setSaid(
          cloud ? `Kept "${saving.name}" here — ${cloud.why}` : `Kept "${saving.name}".`,
          local.name,
        )
        return
      }
      /* nowhere took it: say which wall was hit, and which part is heavy — see biggestPart */
      if (bytes > MAP_LIMIT.bytes) {
        const worst = biggestPart(saving)
        const over = `Too big for this browser — ${Math.round(bytes / 1024)}KB of ${Math.round(MAP_LIMIT.bytes / 1024)}KB.`
        const why = cloud ? ` ${cloud.why}` : ' Sign in and it will be kept on your account.'
        return setSaid(
          worst
            ? `${over} Most of it is ${worst.what} (${Math.round(worst.bytes / 1024)}KB).${why}`
            : `${over}${why}`,
        )
      }
      if (mapsFull()) return setSaid('No room for another map in this browser — delete one.')
      setSaid(cloud ? cloud.why : 'That could not be kept.')
    })().finally(() => setKeeping(false))
  }

  const drawing = mode === 'draw'
  /** Whether the no-walk zone is drawn on the field — see the effect that paints it. */
  const fenced = mode === 'block' || mode === 'door' || mode === 'spawn'

  /**
   * ⚠️ ONLY THE QUESTION UNTIL IT IS ANSWERED. While a draft is offered nothing new is kept — or
   * the empty board would write over the thing being offered — so a maker left usable under the
   * card let somebody build a map no reload would bring back, and then Bring it back replaced it
   * without asking (found in review). One press either way, and the maker is back.
   */
  if (wip.offered)
    return (
      <section className="card map-maker">
        <DraftOffer
          draft={wip.offered}
          what="map"
          onBringBack={wip.bringBack}
          onStartFresh={wip.startFresh}
        />
      </section>
    )

  return (
    <section className="card map-maker">
      <div className="map-bar">
        <label className="sr-only" htmlFor="map-name">
          What to call it
        </label>
        <input
          id="map-name"
          className="map-name"
          value={name}
          placeholder="Name this place"
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
        />
        {/* ⚠️ IT SAYS WHICH IT IS. Keeping under a name already taken REPLACES it — the rule
            the gallery and the minions share — and a button that said "keep" either way would
            be the only warning somebody got that their other map had gone.
            ⚠️ TAKEN ON THE ACCOUNT COUNTS, because keeping there replaces by name too. This
            asked only this browser, so a map kept on another device — listed further down, under
            "On your account" — was replaced by a press that said Keep. The lists it is drawn
            from can be old or unanswered, so it is a forecast and keep asks at every press; and
            "on your account too" is said only once the page knows which copy that is — see keep. */}
        <button className="btn" onClick={keep} disabled={!doc || keeping}>
          {label(name)}
        </button>
        {/* ⚠️ ALWAYS THERE, IN EVERY MODE, and next to the field rather than inside a
            tool row. Zoom is not a property of the brush you are holding; it is where you are
            standing, and it has to work while you are placing a door as much as while you are
            drawing. The buttons exist because ctrl-wheel is a thing you have to be told and a
            plus sign is not — see the note under the field. */}
        <span className="map-zoom" role="group" aria-label="How close">
          <button
            className="btn"
            aria-label="Further out"
            disabled={zoom <= ZOOM.min}
            onClick={() => closer(zoom / ZOOM.step)}
          >
            −
          </button>
          <button
            className="btn"
            onClick={() => closer(1)}
            disabled={zoom === 1 && view.current.x === 0 && view.current.y === 0}
            title="Show the whole map"
          >
            {zoom === 1 ? 'All of it' : `${zoom.toFixed(1)}×`}
          </button>
          <button
            className="btn"
            aria-label="Closer in"
            disabled={zoom >= ZOOM.max}
            onClick={() => closer(zoom * ZOOM.step)}
          >
            +
          </button>
        </span>
        {/**
         * ⚠️ OUT HERE, BECAUSE THEY LIVED INSIDE THE GROUND'S OWN PANEL. The tool strip is a
         * ternary on the mode, so Undo and Redo only EXISTED while you were drawing the ground
         * — stamp a tree or paint a no-walk zone and the buttons were not on the page at all.
         * Reported from a real session as the undos "I wanted when trying to edit things or
         * draw the no walk zone", and THAT was the reason rather than the stack: there was
         * nothing to press. They belong beside the zoom and the count, which are the other two
         * things true in every mode.
         */}
        <span className="map-undo">
          <button
            className="btn"
            disabled={!hist.past.length}
            /**
             * ⚠️ ONE STACK FOR THE WHOLE MAP, so this takes back the last thing you DID rather
             * than the last line you drew. Pieces, ground, the no-walk zone, the spawn and the
             * doors all go through it — see edits.ts.
             *
             * ⚠️ AND BOTH STACKS MOVE FROM OUT HERE, not from inside an updater. Written as
             * `setGround(g => { setRedo(...); return g.slice(0,-1) })` it is a state updater
             * with a side effect in it, and React calls updaters TWICE in development to catch
             * exactly that — so one Undo pushed the stroke onto the redo stack twice and one
             * Redo put two copies back. Measured: draw one line, undo, redo, and the room said
             * two lines. A click is a discrete event, so the values closed over here are the
             * current ones and no updater is needed.
             */
            onClick={() => {
              const top = hist.past[hist.past.length - 1]
              if (!top) return
              const step = stepBack(hist, grab(top.k))
              if (!step) return
              setHist(step.h)
              put(step.to)
            }}
          >
            ↶ Undo
          </button>
          <button
            className="btn"
            disabled={!hist.future.length}
            onClick={() => {
              const top = hist.future[hist.future.length - 1]
              if (!top) return
              const step = stepOn(hist, grab(top.k))
              if (!step) return
              setHist(step.h)
              put(step.to)
            }}
          >
            ↷ Redo
          </button>
        </span>
        {/* one string for the count, as Paint's stroke count is: written as three children it
            was three text nodes, and a node-by-node reader got "3 thing s" */}
        <span className="muted map-count">
          {`${pieces.length} thing${pieces.length === 1 ? '' : 's'}`}
          {ground.length ? ` · ${ground.length} line${ground.length === 1 ? '' : 's'}` : ''}
          {doc ? ` · ${PARK.across}×${PARK.down} screens` : ''}
          {overEdge ? ' · something hangs over the edge' : ''}
        </span>
      </div>

      {/* ⚠️ THE TWO JOBS ARE THE FIRST THING ON THE PAGE, because they decide what every
          control under them means. Tabs rather than a toggle: a toggle says "on or off" about
          one thing, and these are two different things you can be doing.
          ⚠️ FIVE JOBS NOW, AND EACH TAB ASKS FOR ITS OWN. Stamp said "not drawing", which meant
          stamping while there were two — so with No-walk zones, Doors and Where you start added
          as three more values of the same `mode`, it stayed filled beside whichever of them was
          really on: two pressed tabs in three of the five modes, to the eye and to a screen
          reader alike (live playtest on build 177d306, 22 Dec 2026). */}
      <div className="map-modes" role="group" aria-label="What you are doing">
        <button
          className={'btn' + (mode === 'stamp' ? ' is-on' : '')}
          aria-pressed={mode === 'stamp'}
          onClick={() => setMode('stamp')}
        >
          🧷 Stamp things
        </button>
        <button
          className={'btn' + (drawing ? ' is-on' : '')}
          aria-pressed={drawing}
          onClick={() => {
            setMode('draw')
            setErasing(false)
          }}
        >
          🖌 Draw the ground
        </button>
        {/* ⚠️ ITS OWN TAB, though it is one press, because it is a different KIND of press
            — it puts nothing on the map, it answers a question about the map. Folded in beside
            the eraser it would be a third thing the same click could mean. */}
        {/* ⚠️ ITS OWN TAB, AND NOT A KIND OF STAMP. Where you may walk is a fact about
            the MAP; a solid stamp is a property of one thing standing on it. Reported as a
            solid you could get round the edges of, which is what a box round a picture always
            is — a tree blocks its empty corners and two trees leave a gap between them. */}
        <button
          className={'btn' + (mode === 'block' ? ' is-on' : '')}
          aria-pressed={mode === 'block'}
          onClick={() => {
            setMode('block')
            setErasing(false)
          }}
        >
          🚧 No-walk zones
        </button>
        <button
          className={'btn' + (mode === 'door' ? ' is-on' : '')}
          aria-pressed={mode === 'door'}
          onClick={() => {
            setMode('door')
            setErasing(false)
          }}
        >
          🚪 Doors
        </button>
        <button
          className={'btn' + (mode === 'spawn' ? ' is-on' : '')}
          aria-pressed={mode === 'spawn'}
          onClick={() => {
            setMode('spawn')
            setErasing(false)
          }}
        >
          ◎ Where you start
        </button>
      </div>

      {mode === 'door' ? (
        <div className="map-row" role="group" aria-label="Doors">
          {mine.length === 0 ? (
            <p className="muted">
              Keep another map first — a door has to lead somewhere that exists.
            </p>
          ) : (
            <>
              <label className="map-size">
                <span className="muted">Leads to</span>
                <select value={leadsTo} onChange={(e) => setLeadsTo(e.target.value)}>
                  <option value="">Choose a map…</option>
                  {mine
                    /* ⚠️ not this one. A door back to the map you are standing on would drop
                       you at its own spawn, which reads as the door doing nothing. */
                    .filter((m) => m.name.toLowerCase() !== (name.trim() || 'Map').toLowerCase())
                    .map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="btn"
                disabled={!doors.length}
                onClick={() => {
                  remember('doors')
                  setDoors((was) => was.slice(0, -1))
                }}
              >
                ↶ Take the last one out
              </button>
              <span className="muted map-count">{doors.length} of 8</span>
            </>
          )}
        </div>
      ) : mode === 'block' ? (
        <div className="map-row" role="group" aria-label="Painting where you cannot walk">
          <button
            className={'btn' + (blocking ? ' is-on' : '')}
            aria-pressed={blocking}
            onClick={() => setBlocking(true)}
          >
            🚧 Block
          </button>
          <button
            className={'btn' + (!blocking ? ' is-on' : '')}
            aria-pressed={!blocking}
            onClick={() => setBlocking(false)}
          >
            🧽 Open it back up
          </button>
          <label className="map-size">
            <span className="muted">Fat</span>
            <input
              type="range"
              min={FAT.min}
              max={FAT.max}
              step={FAT.step}
              value={zfat}
              onChange={(e) => setZfat(Number(e.target.value))}
            />
            <span className="muted map-size-say">{say(zfat)}</span>
          </label>
          <button
            /* ghost: an action in a row whose other two buttons are a choice, where a solid fill
               now means "the one chosen" — solid, it would read as a third option, switched on */
            className="btn btn-ghost"
            disabled={!block}
            onClick={() => {
              /* ⚠️ it was one-way too, like everything here that is not a ground stroke */
              remember('zone')
              cells.current = blankZone()
              setBlockTick((n) => n + 1)
              setSaid('Every zone is gone — Undo puts them back.')
            }}
          >
            Clear the zones
          </button>
        </div>
      ) : mode === 'spawn' ? null : drawing ? (
        <>
          <div className="map-row" role="group" aria-label="What to draw with">
            {INKS.map(([t, icon, label]) => (
              <button
                key={t}
                className={'map-tool' + (t === tool ? ' is-on' : '')}
                aria-pressed={t === tool}
                aria-label={label}
                title={label}
                onClick={() => setTool(t)}
              >
                {icon}
              </button>
            ))}
            <label className="map-size">
              <span className="muted">Fat</span>
              <input
                type="range"
                min={NIB.min}
                max={NIB.max}
                step={NIB.step}
                value={nib}
                onChange={(e) => setNib(Number(e.target.value))}
              />
              <span className="muted map-size-say">{say(nib)}</span>
            </label>
            <label className="map-size">
              <span className="muted">Solid</span>
              <input
                type="range"
                min={0.08}
                max={1}
                step={0.02}
                value={alpha}
                onChange={(e) => setAlpha(Number(e.target.value))}
              />
              <span className="muted map-size-say">{Math.round(alpha * 100)}%</span>
            </label>
            <button
              className="btn"
              disabled={!ground.length}
              onClick={() => {
                remember('ground')
                setGround([])
                setSaid('The ground is bare again — Undo puts it back.')
              }}
            >
              Clear the ground
            </button>
          </div>
          {/* ⚠️ THE ERASER DOES NOT USE A COLOUR, so the swatches go when it is picked rather
              than sitting there implying one of them is about to be rubbed out.
              ⚠️ BUT THEIR ROOM STAYS, from 700px up, where this row is above the map: taken out of
              the page it pulled the whole map up under the pointer as Rub out was pressed, and
              pushed it down again at the next brush. `is-idle` hides them from the eye, the
              keyboard and a screen reader alike — see index.css. */}
          <div
            className={'map-row' + (tool === 'eraser' ? ' is-idle' : '')}
            role="group"
            aria-label="What colour"
          >
            {GROUND_INK.map((c) => (
              <button
                key={c}
                className={'map-ink-pick' + (c === ink ? ' is-on' : '')}
                style={{ background: c }}
                aria-pressed={c === ink}
                aria-label={c}
                title={c}
                onClick={() => setInk(c)}
              />
            ))}
            <label className="map-ink-any" title="Any colour">
              <span className="sr-only">Any colour</span>
              <input type="color" value={ink} onChange={(e) => setInk(e.target.value)} />
            </label>
          </div>
        </>
      ) : (
        <>
          {/* ⚠️ THE PICTURES, NOT THEIR NAMES — the same reason the gallery menu shows thumbnails:
              a list of "rock" and "rock1" is a list you have to open twice to tell apart. */}
          {kept.length === 0 ? (
            /* `map-hint` is only a name for the stylesheet: on a phone the tool rows are moved
               under the field, and this line stands where the stamps would */
            <p className="muted map-hint">
              Nothing drawn yet — make something in Paint and it turns up here. You can still draw
              the ground.
            </p>
          ) : (
            <div className="map-palette" role="group" aria-label="What to stamp">
              {stamps.map((a, i) => (
                <button
                  key={a.id}
                  className={'map-stamp' + (i === pick ? ' is-on' : '')}
                  aria-pressed={i === pick}
                  title={a.name}
                  onClick={() => {
                    setPick(i)
                    setErasing(false)
                  }}
                >
                  <ArtThumb art={a.art} w={44} h={34} />
                </button>
              ))}
            </div>
          )}

          <div className="map-row">
            <label>
              <span className="sr-only">What it does</span>
              <select value={does} onChange={(e) => setDoes(e.target.value)}>
                {DOES.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {does === 'stand' && (
              <label>
                <span className="sr-only">How high</span>
                <select value={high} onChange={(e) => setHigh(Number(e.target.value))}>
                  {HIGHS.map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="map-size">
              <span className="muted">Size</span>
              <input
                type="range"
                min={FAT.min}
                max={FAT.max}
                step={FAT.step}
                value={fat}
                onChange={(e) => setFat(Number(e.target.value))}
              />
              <span className="muted map-size-say">{say(fat)}</span>
            </label>
            {/* the difference between a hedge and a wood, and both are things people want */}
            <button
              className={'btn' + (scatter ? ' is-on' : '')}
              aria-pressed={scatter}
              title="Vary the size and spacing as you drag"
              onClick={() => setScatter((v) => !v)}
            >
              ✧ Scatter
            </button>
            {/* a switch for the mode you turn on: "✕ Taking things off" named the mode you were
                in, a state rather than what pressing does, so the name stays put and pressed
                says whether. Hollow is placing, filled is taking off. */}
            <button
              className={'btn' + (erasing ? ' is-on' : '')}
              aria-pressed={erasing}
              onClick={() => setErasing((v) => !v)}
            >
              ✕ Take things off
            </button>
          </div>
        </>
      )}

      {/* ⚠️ THE FIELD IS THE MAP, one press one thing. It is the world's own shape rather than
          whatever the card is wide, so where you put something is where it is — the one promise
          the first map maker made and kept, and the only part of it worth carrying over. */}
      <div
        ref={field}
        className={
          'map-field' +
          (erasing && mode === 'stamp' ? ' is-erasing' : '') +
          /* one finger may scroll the page past the map here — see `up`, and .is-placing */
          (mode === 'spawn' || mode === 'door' ? ' is-placing' : '') +
          /* ⚠️ a STAMPING drag is a drag too, so touch-action has to be none for it as well —
             see .map-field.is-drawing, which is why this is not just `drawing` any more */
          (mode !== 'spawn' && mode !== 'door' ? ' is-drawing' : '')
        }
        /* ⚠️ THE WORLD'S SHAPE, NOT A SQUARE. Three screens by three is square in screenfuls
           and 16:10 in pixels — see MAP_GUIDE.paper, which is where that sum lives. Said twice,
           because the stylesheet works out the width that fits a window's height from it. */
        style={
          {
            aspectRatio: String(MAP_GUIDE.paper),
            '--map-ar': String(MAP_GUIDE.paper),
          } as CSSProperties
        }
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="presentation"
      >
        {/* ⚠️ UNDER EVERYTHING, because it is the ground. It takes no pointer events either:
            the press belongs to the field, which is the only thing that knows which mode it
            is in. */}
        <canvas ref={sheet} className="map-ink" aria-hidden />
        {/* ⚠️ AND EVERY STAMP ON ONE CANVAS ABOVE IT — see `stand`. These used to be an
            element each, which was fine at a cap of four hundred and is two thousand canvases
            now. */}
        <canvas ref={props} className="map-things" aria-hidden />
        {/**
          ⚠️ THE WORLD LAYER, AND ONLY THE FEW THINGS THAT HAVE TO BE ELEMENTS ARE IN IT.
          The canvases above draw through the view themselves, at the screen's own resolution;
          everything in here is moved and scaled by `place` instead, which is one style write
          rather than a React pass. A door carries text, the guide is lines with a creature in
          them, and the spawn is one ring — nine elements at the very most.
        */}
        <div ref={stage} className="map-stage">
          {/* ⚠️ HOW BIG A SCREEN IS, DRAWN ON THE FIELD. This field is the WHOLE world, which
              is three screenfuls across — so two stamps at opposite ends are nowhere near each
              other and nothing said so. That is the same mistake the old paint-room guide was
              built to stop ("every test map came out bigger than any landmark the real park
              has"), which is why this is that guide rather than a second one: same lines, same
              creature-inside-a-place reference, derived from the same PARK numbers. */}
          <MapGuide />
          {/* ⚠️ WHILE PAINTING IT, AND WHILE PLACING WHAT MUST STAY OUT OF IT — see the effect
              that draws this. On top of everything while it is the thing being painted; UNDER the
              door signs and the start ring while those are (`is-under`), because there it is the
              background to a decision and the thing being placed has to stay readable over it. */}
          {fenced && (
            <canvas
              ref={fence}
              className={'map-fence' + (mode === 'block' ? '' : ' is-under')}
              aria-hidden
            />
          )}
          {doors.map((d, i) => (
            <span
              key={i}
              className={'map-door' + signSide(d.at)}
              style={{
                left: `${d.at.x * 100}%`,
                top: `${d.at.y * 100}%`,
                width: `${d.wide * 100}%`,
              }}
              title={`To ${d.to}`}
            >
              {/* ⚠️ A SIGN, NOT A CAPTION. The name was always here, as a 36x15 pill at 10.4px
                  under a 16px ring (measured at 360 wide), which read as a plain green dot. The
                  door glyph says what the ring IS before the name says where it goes. One string,
                  so a reader that walks text nodes gets the sign and not its halves. */}
              <b>{`🚪 ${d.to}`}</b>
            </span>
          ))}
          {/* ⚠️ ON TOP, because it is the one thing on this field that is not scenery — it
              answers "where do I come in", and a tree drawn over it would hide the answer. Not
              in the DOM at all until it has been set, so an unset map says so by showing
              nothing rather than by parking a marker in the middle. */}
          {/* ⚠️ AND IT SAYS WHAT IT IS, in the doors' own words-under-a-ring. It was the one mark
              on this field with no label at all: a ring and a dot, the same green as a door, which
              is how "where you start" came to be read as one more door. Not aria-hidden any more,
              for the reason a door never was: it carries a word now. */}
          {spawn && (
            <span
              className={'map-spawn' + signSide(spawn)}
              style={{ left: `${spawn.x * 100}%`, top: `${spawn.y * 100}%` }}
            >
              <b>Start</b>
            </span>
          )}
        </div>
      </div>

      {/* ⚠️ ALWAYS ON THE PAGE, EMPTY UNTIL THERE IS SOMETHING TO SAY, and it used to be put in
          and taken out with the message. That cost nothing while everything a press could land
          on was above it. On a phone the tool rows and the bar now come AFTER it (see "ON A PHONE
          THE FIELD COMES SECOND" in index.css), so "Clear the zones" put its own answer in above
          itself and was pushed down by a line and both of that line's margins, and the next
          stamp on the field, which takes the line away, pulled every row back up. The stylesheet
          holds one line of room for it there, and above 700px hides it while it is empty, so
          the wide layout is what it was. */}
      <p className="muted" role="status">
        {said}
      </p>
      {/* ⚠️ BESIDE THE SENTENCE, NOT INSIDE IT. The line is a status, read out whole when it
          changes, and it says what happened to the map; the door is what to do next. */}
      {keptHere && <ExploreDoor key={keptTimes} map={keptHere} />}
      {/**
        ⚠️ THE ONES ALREADY KEPT, WITH A WAY OUT OF THEM. The store holds twelve and had no
        way to delete one or to fix one after keeping it — a cap with no door, and a typo in a
        name meaning start again. Pressing one loads it back in to work on; the ✕ puts it out.
      */}
      {mine.length > 0 && (
        <div className="map-kept">
          <span className="muted map-count">
            {mine.length} of {MAP_LIMIT.items} kept
          </span>
          {mine.map((m) => (
            <Fragment key={m.id}>
              <span className="map-kept-one">
                <button
                  className="map-kept-open"
                  title={`Work on ${m.name}`}
                  onClick={async () => {
                    /* ⚠️ it replaces the board, and what is on it may be the only copy */
                    if (wip.unsaved && !(await askToReplace(m.name))) return
                    openDoc(m.doc)
                    /* a kept map, so not unsaved until it is changed */
                    wip.markSaved()
                    setSaid(`Working on "${m.doc.name}".`)
                  }}
                >
                  🗺 {m.name}
                  <span className="muted"> · {m.doc.pieces.length}</span>
                </button>
                {/* ⚠️ THE SHARE TOGGLE IS GONE, because every map is on the account the moment it
                    is kept — see the note on keep. It used to mean "put a copy where others can
                    reach it", which was storage and sharing rolled into one press; sharing is
                    opening a park on it, which lives in the park. A button whose state nothing
                    reads is a button that teaches the wrong model. */}
                {/* the ✕ asks rather than deletes — see `binAsk` — and the question is the row
                    under this one, so it is the next thing the keyboard reaches */}
                <button
                  ref={binAsk === m.id ? binOpener : undefined}
                  className="map-kept-bin"
                  aria-label={`Delete ${m.name}…`}
                  title={`Delete ${m.name}`}
                  aria-expanded={binAsk === m.id}
                  onClick={() => setBinAsk((on) => (on === m.id ? null : m.id))}
                >
                  ✕
                </button>
              </span>
              {binAsk === m.id && (
                <span className="map-kept-ask" role="group" aria-label={`Delete “${m.name}”?`}>
                  {/* where it goes from is what the press below does: the account only while
                      this page knows somebody is signed in */}
                  <span>
                    <strong>
                      {signedInNow
                        ? `Delete “${m.name}” here and from your account?`
                        : `Delete “${m.name}” from this browser?`}
                    </strong>{' '}
                    <span className="muted">There is no undo.</span>
                  </span>
                  <button
                    className="btn btn-ghost is-danger"
                    onClick={() => {
                      setBinAsk(null)
                      /* ⚠️ BOTH COPIES, because there are two now. Deleting only the local one
                         would leave it on the account to reappear the next time this browser
                         syncs, which reads as a delete button that does not work. */
                      removeMap(m.id)
                      setSaid(`Deleted "${m.name}".`)
                      if (signedInNow)
                        void unpublishMap(m.name).then(async () => setShared(await myPublished()))
                    }}
                  >
                    Delete
                  </button>
                  <button
                    className="btn btn-ghost"
                    onClick={() => {
                      setBinAsk(null)
                      binOpener.current?.focus()
                    }}
                  >
                    Keep it
                  </button>
                </span>
              )}
            </Fragment>
          ))}
        </div>
      )}
      {/* ⚠️ ON YOUR ACCOUNT BUT NOT IN THIS BROWSER. Listing only what localStorage holds made
          the other copies invisible, so an account that was holding a map perfectly well looked
          like it had eaten it. Pressing one fetches it and opens it for editing. */}
      {shared?.ok === false && (
        <CouldNotLoad
          what="the maps on your account"
          retrying={sharedRetrying}
          onRetry={() => {
            setSharedRetrying(true)
            void askAccount().then((r) => {
              setShared(r)
              setSharedRetrying(false)
            })
          }}
        />
      )}
      {/* ⚠️ EVERY MAP ON THE ACCOUNT, and one this browser has by the same name MARKED rather
          than left out (decided 4 Dec 2026). Left out, a map kept on a phone under a name this
          browser also used could not be seen from here at all, which read as the account not
          having it. ⚠️ The MARK is keeping's "same name", in either case, as the question a
          press asks first already was (#531, decided 11 Dec): it was this list's own exact match,
          so "pond" here and "Pond" there asked "Open it from your account?" about a map that was
          not marked as being here at all. One rule for the mark and the question — see `twinAsk`. */}
      {shared?.ok && shared.data.length > 0 && (
        <div className="map-kept">
          <span className="muted map-count">On your account</span>
          {shared.data.map((r) => {
            /* this browser's map that keeping this one would replace — saveMap's rule, so in
               either case, and named as this browser has it */
            const ours = named(mine, r.name).at(0)
            const twin = ours !== undefined
            /* the existing door, unchanged: fetch it and put it on the board */
            const open = async () => {
              /* the same door as a kept map: it replaces the board, so it asks first */
              if (wip.unsaved && !(await askToReplace(r.name))) return
              setPulling(r.name)
              /* the copy this list said the account held: what the board now IS, so Keep may
                 replace it without asking — unless the account answers differently by then */
              const copy = copyOf(named(shared.data, r.name))
              void fetchMyMap(r.name).then((d) => {
                setPulling(null)
                if (!d) return setSaid(`Could not fetch "${r.name}".`)
                openDoc(d)
                agree(keyOf(r.name), copy)
                /* a kept map, so not unsaved until it is changed */
                wip.markSaved()
                setSaid(`Working on "${d.name}".`)
              })
            }
            return (
              <Fragment key={r.id}>
                <button
                  ref={twinAsk === r.name ? twinOpener : undefined}
                  className="map-kept-open"
                  disabled={pulling === r.name}
                  title={`Fetch "${r.name}" and work on it`}
                  aria-expanded={ours ? twinAsk === r.name : undefined}
                  onClick={() =>
                    ours ? setTwinAsk((on) => (on === r.name ? null : r.name)) : open()
                  }
                >
                  ⤓ {r.name}
                  <span className="muted"> · {Math.round(r.bytes / 1024)}KB</span>
                  {twin && <span className="muted"> · also in this browser</span>}
                </button>
                {ours && twinAsk === r.name && (
                  <span
                    className="map-kept-ask"
                    role="group"
                    aria-label={`Open “${r.name}” from your account?`}
                  >
                    <span>
                      <strong>Open “{r.name}” from your account?</strong>{' '}
                      <span className="muted">
                        Keeping it then replaces the “{ours.name}” in this browser.
                      </span>
                    </span>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        setTwinAsk(null)
                        /* this button is about to go, and a question asked next hands the keyboard
                           back to whatever had it — so the row has it first */
                        twinOpener.current?.focus()
                        void open()
                      }}
                    >
                      Open it
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        setTwinAsk(null)
                        twinOpener.current?.focus()
                      }}
                    >
                      Leave it
                    </button>
                  </span>
                )}
              </Fragment>
            )
          })}
        </div>
      )}
      <p className="muted map-note">
        {
          'Hold ctrl (or ⌘) and scroll to zoom; drag with the middle button, or hold space, to move about. '
        }
      </p>
      <p className="muted map-note">
        {mode === 'door'
          ? 'Choose a map, then press the field to put a door there. Walk into it in the park and you come out where that map starts.'
          : mode === 'block'
            ? 'Paint where nobody may walk. It is never drawn in the park — it is the rule, and the scenery is the picture, so put something there people can see. Hold shift and scroll to change how fat the brush is.'
            : mode === 'spawn'
              ? 'Press the field to say where you arrive. Without one you start in the middle of everything you placed.'
              : mode === 'draw'
                ? 'Drag on the field to draw. The whole field is the park, so a line across it is a walk of three screens. Hold shift and scroll to change how fat the line is.'
                : 'Pick a picture, then press to put it down — or DRAG to lay a line of them. The same picture can go down as many times as you like, and is only kept once. Hold shift and scroll to change the size.'}
      </p>
      {ask.dialog}
    </section>
  )
}
