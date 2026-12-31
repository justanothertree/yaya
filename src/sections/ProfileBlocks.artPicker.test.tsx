// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from '../park/mapDoc'
import type { ProfileBlock } from './ProfileBlocks'

/**
 * The Art block's picker: the drawings you have kept, and the park maps — this browser's and your
 * account's. A map made on a phone is on the account and nowhere else, so a picker that listed only
 * what is here told somebody they had no maps.
 */

type Answer = { data: unknown; error: unknown; status?: number }
const FAILED: Answer = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

/** what the account answers when asked for its list, in turn; none left is an empty account */
let lists: Array<Promise<Answer> | Answer> = []
/** the account's own copy of a map by name; one held back answers when the test lets it */
let bodies: Record<string, Promise<Answer> | Answer> = {}
let session: { user: { id: string } } | null = null
const asked: string[] = []
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args?: { p_name?: string }) => {
      if (fn === 'park_map_mine') {
        asked.push(fn)
        return lists.shift() ?? { data: [], error: null, status: 200 }
      }
      if (fn === 'park_map_get') {
        asked.push(`${fn} ${args?.p_name}`)
        return bodies[args?.p_name ?? ''] ?? FAILED
      }
      return { data: [], error: null, status: 200 }
    },
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  }),
  getSupabaseClientOrNull: () => null,
}))

const drawing = (name: string, c = '#22aa44', over: Partial<Drawing> = {}): Drawing => ({
  v: 1,
  name,
  ratio: 1.5,
  bg: null,
  strokes: [{ t: 'brush', c, a: 1, w: 0.1, p: [0.1, 0.1, 0.9, 0.9] }],
  ...over,
})
const park = (name: string, over: Partial<MapDoc> = {}): MapDoc => ({
  v: 1,
  name,
  palette: [drawing('tree')],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors: [],
  ...over,
})
/** a map whose one stamp shows nothing: all it has is on a frame that is kept for a pose */
const blank = (name: string) =>
  park(name, {
    palette: [
      drawing('ghost', '#22aa44', {
        poses: { 1: 'down' },
        strokes: [{ t: 'brush', c: '#22aa44', a: 1, w: 0.1, p: [0.1, 0.1, 0.9, 0.9], f: 1 }],
      }),
    ],
  })
/** noise: every point matters, so there is no thinning it. Hundreds of kilobytes, as an account can hold */
const tooMuch = (name: string) => {
  let n = 1
  const r = () => (n = (n * 16807) % 2147483647) / 2147483647
  return park(name, {
    ground: drawing('ground', '#22aa44', {
      strokes: Array.from({ length: 200 }, () => ({
        t: 'brush' as const,
        c: '#22aa44',
        a: 1,
        w: 0.01,
        p: Array.from({ length: 400 }, r),
      })),
    }),
  })
}
const onAccount = (...names: string[]): Answer => ({
  data: names.map((name, i) => ({ id: `m${i}`, name, bytes: 4096, updated_at: '2026-12-01' })),
  error: null,
  status: 200,
})
const body = (doc: MapDoc): Answer => ({
  data: JSON.parse(JSON.stringify(doc)),
  error: null,
  status: 200,
})

const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

type Config = Record<string, unknown>
/** the picker, on a block that keeps what it is told — as the editor does */
async function open(first: Config = {}) {
  const { ArtPicker } = await import('./ProfileBlocks')
  let value = first
  const said: Config[] = []
  const draw = () => (
    <ArtPicker
      value={value}
      onChange={(next) => {
        said.push(next)
        value = next
        ui.rerender(draw())
      }}
    />
  )
  const ui = render(draw())
  await settle()
  return {
    ui,
    /** every config the picker asked for */
    said,
    /** the block as it stands */
    now: () => value,
    /** somebody changes something else on the block */
    change: (patch: Config) => {
      value = { ...value, ...patch }
      ui.rerender(draw())
    },
  }
}
const maps = () => within(screen.getByRole('group', { name: 'Park maps' }))
const mapTile = (name: string) => maps().getByRole('button', { name })
/** what each button in the row says, in the order they stand */
const row = () =>
  maps()
    .getAllByRole('button')
    .map((b) => b.querySelector('.fx-style-label')!.textContent)
const isOn = (el: HTMLElement) => el.getAttribute('aria-pressed') === 'true'
const press = async (el: HTMLElement) => {
  fireEvent.click(el)
  await settle()
}
/** what a visitor's browser would find on the block: each one's name, and whether it is a map */
const onBlock = async (config: Config) => {
  const { readMapPicture } = await import('../park/mapPicture')
  const { readDrawing } = await import('../draw/strokes')
  return ((config.art as unknown[]) ?? []).map((a) => {
    const m = readMapPicture(JSON.parse(JSON.stringify(a)))
    return m ? `map ${m.name}` : `drawing ${readDrawing(a)?.name}`
  })
}
const keepMap = async (doc: MapDoc) =>
  expect((await import('../park/maps')).saveMap(doc)).not.toBeNull()
const keepDrawing = async (d: Drawing) =>
  expect((await import('../draw/gallery')).saveArt(d)).not.toBeNull()

beforeEach(() => {
  /* both stores read this browser once and remember it */
  vi.resetModules()
  localStorage.clear()
  lists = []
  bodies = {}
  session = null
  asked.length = 0
})
afterEach(cleanup)

describe('the maps in this browser', () => {
  it('are listed, though no drawing has ever been kept', async () => {
    await keepMap(park('Garden'))
    await open()
    expect(isOn(mapTile('Garden'))).toBe(false)
    expect(screen.queryByText(/Nothing to show yet/)).toBeNull()
  })

  it('go on the block at a press and come off at the next', async () => {
    await keepMap(park('Garden'))
    const { now } = await open()
    await press(mapTile('Garden'))
    expect(await onBlock(now())).toEqual(['map Garden'])
    expect(isOn(mapTile('Garden'))).toBe(true)
    await press(mapTile('Garden'))
    expect(now().art).toEqual([])
    expect(isOn(mapTile('Garden'))).toBe(false)
  })

  it('make a block the page will save', async () => {
    const { preflight } = await import('../profile/pageStore')
    await keepMap(park('Garden'))
    const { now } = await open()
    await press(mapTile('Garden'))
    const block = { block_type: 'art', size: 'large', config: now(), visibility: 'members' }
    expect(preflight([block as ProfileBlock])).toBeNull()
  })

  it('are not mistaken for a drawing of the same name', async () => {
    await keepMap(park('Pond'))
    await keepDrawing(drawing('Pond'))
    const { now } = await open()
    const [picture, map] = screen.getAllByRole('button', { name: 'Pond' })
    expect(map).toBe(mapTile('Pond'))

    await press(map)
    expect([isOn(picture), isOn(map)]).toEqual([false, true])
    await press(picture)
    expect(await onBlock(now())).toEqual(['map Pond', 'drawing Pond'])
    await press(map)
    expect(await onBlock(now())).toEqual(['drawing Pond'])
    await press(map)
    await press(picture)
    expect(await onBlock(now())).toEqual(['map Pond'])
  })

  it('leave out one with nothing to look at', async () => {
    const { blankZone, packZone } = await import('../park/zone')
    await keepMap(park('Garden'))
    await keepMap(
      park('Only a wall', { palette: [], pieces: [], block: packZone(blankZone().fill(1)) }),
    )
    await keepMap(blank('Ghosts'))
    await open()
    expect(row()).toEqual(['Garden'])
  })
})

describe('the maps on your account', () => {
  beforeEach(() => {
    session = { user: { id: 'u1' } }
  })

  it('are listed when this browser has none, and fetched when one is pressed', async () => {
    lists = [onAccount('Faraway', 'Beach')]
    bodies = { Beach: body(park('Beach')) }
    const { now } = await open()
    expect(asked).toEqual(['park_map_mine'])
    await press(mapTile('Beach'))
    expect(asked).toEqual(['park_map_mine', 'park_map_get Beach'])
    expect(await onBlock(now())).toEqual(['map Beach'])
    expect(isOn(mapTile('Beach'))).toBe(true)
    /* and off again without asking anybody */
    await press(mapTile('Beach'))
    expect(now().art).toEqual([])
    expect(asked).toHaveLength(2)
  })

  /* ⚠️ BY PLACE, not by name. A button found by its name is found wherever it went, and it was where
     it went that put the wrong map on the page */
  it('stay where they are when one is pressed, so the next press takes it off again', async () => {
    const names = ['Faraway', 'Beach', 'Caves', 'Desert']
    lists = [onAccount(...names)]
    bodies = Object.fromEntries(names.map((n) => [n, body(park(n))]))
    const { now } = await open()
    const third = () => maps().getAllByRole('button')[2]
    await press(third())
    expect(row()).toEqual(names)
    expect(await onBlock(now())).toEqual(['map Caves'])
    await press(third())
    expect(row()).toEqual(names)
    expect(now().art).toEqual([])
  })

  it('come after the ones on the block, which do not move when the list arrives', async () => {
    const { mapForPage } = await import('../park/mapPicture')
    let arrive: (a: Answer) => void = () => {}
    lists = [new Promise<Answer>((go) => (arrive = go))]
    bodies = { Desert: body(park('Desert')) }
    const { now } = await open({ art: [mapForPage(park('Desert'), () => true)] })
    expect(row()).toEqual(['Desert'])
    /* off and on again while the list is still on its way: its button does not go anywhere */
    await press(maps().getAllByRole('button')[0])
    expect(now().art).toEqual([])
    expect(row()).toEqual(['Desert'])
    arrive(onAccount('Faraway', 'Desert'))
    await settle()
    expect(row()).toEqual(['Desert', 'Faraway'])
    await press(maps().getAllByRole('button')[0])
    expect(await onBlock(now())).toEqual(['map Desert'])
  })

  it('are listed once when this browser has the same one, and that one is used', async () => {
    await keepMap(park('Garden'))
    lists = [onAccount('Garden')]
    const { now } = await open()
    await press(mapTile('Garden'))
    expect(await onBlock(now())).toEqual(['map Garden'])
    expect(asked).toEqual(['park_map_mine'])
  })

  it('a list that could not be read is said, and Retry reads it', async () => {
    lists = [FAILED, onAccount('Faraway')]
    await open()
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn’t load the maps on your account/)
    expect(screen.queryByText(/Nothing to show yet/)).toBeNull()
    await press(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(mapTile('Faraway')).toBeTruthy()
  })

  it('one that could not be fetched is named, and nothing on the block changes', async () => {
    lists = [onAccount('Faraway')]
    const { said } = await open()
    await press(mapTile('Faraway'))
    expect(screen.getByRole('status').textContent).toMatch(/Faraway could not be loaded/)
    expect(said).toEqual([])
  })

  it('one with nothing on it to see is said, and does not go on', async () => {
    lists = [onAccount('Ghosts')]
    bodies = { Ghosts: body(blank('Ghosts')) }
    const { said } = await open()
    await press(mapTile('Ghosts'))
    expect(screen.getByRole('status').textContent).toMatch(/Ghosts has nothing drawn on it yet/)
    expect(said).toEqual([])
  })

  it('one that takes a while goes on the block as it is by then, not as it was', async () => {
    lists = [onAccount('Faraway')]
    let arrive: (a: Answer) => void = () => {}
    bodies = { Faraway: new Promise<Answer>((go) => (arrive = go)) }
    const { now, change } = await open()
    await press(mapTile('Faraway'))
    expect(screen.getByRole('status').textContent).toMatch(/Getting Faraway/)
    change({ shuffle: false })
    arrive(body(park('Faraway')))
    await settle()
    expect(await onBlock(now())).toEqual(['map Faraway'])
    expect(now().shuffle).toBe(false)
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('two on their way at once both arrive', async () => {
    lists = [onAccount('Near', 'Far')]
    const go: Array<(a: Answer) => void> = []
    bodies = {
      Near: new Promise<Answer>((r) => go.push(r)),
      Far: new Promise<Answer>((r) => go.push(r)),
    }
    /* ⚠️ a block that does not draw itself again between the two, which is what React does when
       they land together */
    const { ArtPicker } = await import('./ProfileBlocks')
    const onChange = vi.fn()
    render(<ArtPicker value={{}} onChange={onChange} />)
    await settle()
    await press(mapTile('Near'))
    await press(mapTile('Far'))
    go[0](body(park('Near')))
    go[1](body(park('Far')))
    await settle()
    expect(await onBlock(onChange.mock.lastCall![0])).toEqual(['map Near', 'map Far'])
  })

  it('one that arrives after the panel is shut changes nothing', async () => {
    lists = [onAccount('Faraway')]
    let arrive: (a: Answer) => void = () => {}
    bodies = { Faraway: new Promise<Answer>((go) => (arrive = go)) }
    const { ui, said } = await open()
    await press(mapTile('Faraway'))
    ui.unmount()
    arrive(body(park('Faraway')))
    await settle()
    expect(said).toEqual([])
  })

  it('one already on the block can be taken off, whatever the account says', async () => {
    const { mapForPage } = await import('../park/mapPicture')
    lists = [FAILED]
    const { now } = await open({ art: [mapForPage(park('Gone since'), () => true)] })
    await press(mapTile('Gone since'))
    expect(now().art).toEqual([])
  })
})

describe('in the editor', () => {
  let arrive: (a: Answer) => void = () => {}
  beforeEach(() => {
    session = { user: { id: 'u1' } }
    lists = Array.from({ length: 9 }, () => onAccount('Faraway'))
    bodies = { Faraway: new Promise<Answer>((go) => (arrive = go)) }
  })
  /** the editor, on a page of so many empty Art blocks */
  async function edit(many: number) {
    const { ProfileBlocksEditor } = await import('./ProfileBlocks')
    const { createPageWriter } = await import('../profile/pageWriter')
    const { profileServerDouble } = await import('../dev/profileServerDouble')
    const srv = profileServerDouble()
    const token = srv.member('u1', 'ada')
    const writer = createPageWriter({
      uid: 'u1',
      rpc: (fn, args, t) => srv.rpc(fn, args, t),
      session: async () => ({ uid: 'u1', token }),
      lock: (_, fn) => fn(),
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeout: (t) => window.clearTimeout(t as number),
    })
    const seed = await writer.load('ada')
    if ('failed' in seed) throw new Error('the double did not answer')
    const art = (): ProfileBlock => ({
      block_type: 'art',
      size: 'medium',
      config: {},
      visibility: 'members',
    })
    render(
      <ProfileBlocksEditor
        initial={Array.from({ length: many }, art)}
        username="ada"
        activity={[]}
        trophies={[]}
        snakeBest={null}
        writer={writer}
        seedRev={seed.rev}
        onReload={() => {}}
        page={undefined}
        onPage={() => {}}
      />,
    )
    expect(blocks()).toHaveLength(many)
  }
  const blocks = () => screen.getAllByRole('button', { name: /Edit .*Art/ })
  /** the handle a block is moved by */
  const grips = () => screen.getAllByRole('button', { name: /Move .*Art/ })
  const key = async (el: HTMLElement, k: string) => {
    fireEvent.keyDown(el, { key: k })
    await settle()
  }
  /** which places on the page hold a map, by what a visitor would be told is there */
  const withMaps = () =>
    [...document.querySelectorAll('[data-cell]')].flatMap((c, i) =>
      c.querySelector('canvas[aria-label="Faraway"]') ? [i] : [],
    )

  /* ⚠️ ONE PANEL SERVES EVERY BLOCK, so the picker of the block you were on was the picker of the
     block you went to, and what it was waiting for went with it */
  it('a map on its way to one Art block does not land on the next one you open', async () => {
    await edit(2)
    await press(blocks()[0])
    await press(mapTile('Faraway'))
    await press(blocks()[1])
    /* it is the second one's own panel, with nothing on its way */
    expect(document.querySelector('.profile-inspector [role=status]')?.textContent).toBe('')
    arrive(body(park('Faraway')))
    await settle()
    expect(isOn(mapTile('Faraway'))).toBe(false)
    expect(screen.getByText(/^0 chosen/)).toBeTruthy()
    /* the control: pressed here, it does go on this one */
    await press(mapTile('Faraway'))
    expect(screen.getByText(/^1 chosen/)).toBeTruthy()
    expect(withMaps()).toEqual([1])
  })

  it('and it does land on the block it was pressed for, wherever that has been moved to', async () => {
    await edit(3)
    await press(blocks()[1])
    await press(mapTile('Faraway'))
    /* along one with the arrow key, back to the front by lifting and placing, and then along one
       again because another is put before it */
    await key(grips()[1], 'ArrowRight')
    await press(grips()[2])
    await press(blocks()[0])
    await key(grips()[1], 'ArrowLeft')
    expect(document.querySelector('.is-selected')!.getAttribute('data-cell')).toBe('1')
    expect(document.querySelector('.profile-inspector [role=status]')?.textContent).toMatch(
      /Getting Faraway/,
    )
    arrive(body(park('Faraway')))
    await settle()
    expect(withMaps()).toEqual([1])
    /* the same picker all along: the account was asked for its list once, not at every step */
    expect(asked.filter((a) => a === 'park_map_mine')).toHaveLength(1)
  })

  it('and though a block before it has been removed', async () => {
    await edit(3)
    await press(blocks()[2])
    await press(mapTile('Faraway'))
    await key(blocks()[0], 'Delete')
    expect(blocks()).toHaveLength(2)
    arrive(body(park('Faraway')))
    await settle()
    expect(withMaps()).toEqual([1])
  })

  /* the open block is the first, and the one that was lifted is put down on it: the panel is the
     second one's now, in the very same place */
  it('but not on a block put down in its place', async () => {
    await edit(2)
    await press(grips()[1])
    await key(blocks()[1], 'ArrowLeft')
    await press(mapTile('Faraway'))
    await press(blocks()[0])
    expect(document.querySelector('.is-selected')!.getAttribute('data-cell')).toBe('0')
    expect(document.querySelector('.profile-inspector [role=status]')?.textContent).toBe('')
    arrive(body(park('Faraway')))
    await settle()
    expect(withMaps()).toEqual([])
  })
})

describe('what the picker says', () => {
  it('nothing kept anywhere: where to make one', async () => {
    session = { user: { id: 'u1' } }
    await open()
    expect(screen.getByText(/Nothing to show yet/).textContent).toMatch(/drawing or a map/)
  })

  it('and not before the account has answered', async () => {
    session = { user: { id: 'u1' } }
    const { ArtPicker } = await import('./ProfileBlocks')
    render(<ArtPicker value={{}} onChange={vi.fn()} />)
    expect(screen.queryByText(/Nothing to show yet/)).toBeNull()
    expect(screen.getByText('Loading…')).toBeTruthy()
    await settle()
    expect(screen.getByText(/Nothing to show yet/)).toBeTruthy()
  })

  it('signed out asks the account nothing', async () => {
    await keepMap(park('Garden'))
    await open()
    expect(asked).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a map with too much in it is named, and does not go on', async () => {
    session = { user: { id: 'u1' } }
    lists = [onAccount('Everything')]
    bodies = { Everything: body(tooMuch('Everything')) }
    const { said } = await open()
    await press(mapTile('Everything'))
    const line = screen.getByRole('status').textContent
    expect(line).toMatch(/Everything has too much in it/)
    /* there is nothing on the block to take out, so it is not what is suggested */
    expect(line).not.toMatch(/Take one out/)
    expect(said).toEqual([])
  })

  it('a drawing on the block from another browser is still spoken for', async () => {
    const { packDrawing } = await import('../draw/strokes')
    await keepMap(park('Garden'))
    await open({ art: [packDrawing(drawing('Sunset'))] })
    expect(screen.getByText(/Sunset — added from another browser/)).toBeTruthy()
  })
})
