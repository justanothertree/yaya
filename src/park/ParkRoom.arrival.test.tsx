// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Drawing } from '../draw/strokes'
import type { MapDoc } from './mapDoc'

/**
 * Arriving at the park's gate through a save's door — Save minion's "Walk them into the park" and
 * Keep the map's "Explore it now" (live playtest, build 177d306, 22 Dec 2026).
 *
 * The door is a hash, `#games?play=park` with the minion or the map NAMED beside it, and the gate
 * is asked what a person standing at it would see: who "Who to take" shows, which park "Which
 * park" shows, and whether they are still at the gate. Three things it must never do are asked as
 * hard as the one it must: walk somebody in, change anything under somebody already walking, and
 * make a fuss about a name that is not here — the hash outlives the minion and the map it names.
 *
 * The relay is stood in for as ParkRoom.door.test.tsx does it, so walking in opens no socket.
 */
vi.mock('../finance/client', () => ({
  getSupabaseClient: () => ({
    rpc: async () => ({ data: [], error: null, status: 200 }),
    auth: { getSession: async () => ({ data: { session: null }, error: null }) },
  }),
}))

let joins = 0
vi.mock('./room', async (real) => ({
  ...(await real<typeof import('./room')>()),
  joinPark: () => {
    joins++
    return {
      send: () => {},
      callBoss: () => {},
      setScene: () => {},
      askDoor: () => {},
      stepBoss: () => {},
      leave: () => {},
    }
  },
}))

const art: Drawing = {
  v: 1,
  name: 'rock',
  ratio: 1,
  bg: null,
  strokes: [{ t: 'brush', c: '#4a7c3f', a: 1, w: 0.02, p: [0.1, 0.1, 0.9, 0.9] }],
}
const doc = (name: string, doors: MapDoc['doors'] = []): MapDoc => ({
  v: 1,
  name,
  palette: [art],
  pieces: [{ art: 0, at: { x: 0.5, y: 0.5 }, wide: 0.1, kind: 'flat', top: 0 }],
  ground: null,
  spawn: null,
  block: null,
  doors,
})

/** newest first, as the games room hands them over — so Rex is not the one a bare gate shows */
const PETS = ['Pebble', 'Rex', 'Moss'].map((name) => ({ name, art }))

/** a real task, so a hashchange — which happy-dom, like a browser, sends on a later one — lands */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)))

/** go somewhere the way a followed link does: the address bar, and its hashchange */
async function goTo(hash: string) {
  window.location.hash = hash
  await settle()
}

/** the gate, for a tab whose address bar says `hash`, with two maps kept in this browser */
async function atGate(hash: string, authed = true) {
  await goTo(hash)
  const { saveMap } = await import('./maps')
  saveMap(doc('Meadow'))
  saveMap(doc('Hollow'))
  const { ParkRoom } = await import('./ParkRoom')
  render(<ParkRoom pets={PETS} myName="me" authed={authed} />)
  await settle()
}

/**
 * The park left and opened again from inside the games room — back to Minions on the games bar,
 * then The park. ⚠️ A MOUNT AND NO NAVIGATION: the games room never writes the hash, so the
 * address bar is exactly as the door left it, and the room that reads it is a new one.
 */
async function leftAndCameBack() {
  cleanup()
  const { ParkRoom } = await import('./ParkRoom')
  render(<ParkRoom pets={PETS} myName="me" authed />)
  await settle()
}

/** choose by hand, the way somebody at the gate does */
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

/**
 * What the picker shows — the words in it, which is what a person reads.
 *
 * ⚠️ BY `selectedIndex`, NOT `selectedOptions`: happy-dom hands back the collection it built the
 * first time it was asked, so a second reading after the choice changed still named the first.
 * Measured here — the select's value was "Hollow" while `selectedOptions[0]` read "the park".
 */
const shows = (label: string) => {
  const select = screen.getByLabelText(label) as HTMLSelectElement
  return select.options[select.selectedIndex]?.textContent ?? null
}
const taking = () => shows('Who to take')
const park = () => shows('Which park')
const walkIn = () => screen.getByRole('button', { name: /Walk into the park/ }) as HTMLButtonElement
/* ⚠️ `.park-field` is always drawn, so it says nothing about walking — the creature and the way
   out are what only somebody on the grass has (CLAUDE.md §2) */
const walking = () =>
  !!document.querySelector('.park-one.is-me') || !!screen.queryByRole('button', { name: /Leave/ })

const door = async (chosen: { walk?: string; map?: string }) =>
  (await import('../nav/places')).parkWith(chosen)

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  joins = 0
  /* the frame loop is not what is under test, and a canvas loop in happy-dom only adds noise */
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  await goTo('')
})

describe('the park’s gate, arrived at through a save’s door', () => {
  it('shows the newest minion and the shared park to somebody who simply walked here', async () => {
    /* the control: what the gate shows with nothing asked of it */
    await atGate('#games?play=park')
    expect([taking(), park()]).toEqual(['Pebble', '🌳 the park'])
  })

  it('has the minion the door names chosen in "Who to take"', async () => {
    await atGate(await door({ walk: 'Rex' }))
    expect([taking(), park()]).toEqual(['Rex', '🌳 the park'])
  })

  it('has the map the door names chosen in "Which park"', async () => {
    await atGate(await door({ map: 'Hollow' }))
    expect([taking(), park()]).toEqual(['Pebble', '🗺 Hollow'])
  })

  it('takes both at once, and a name whatever its capitals', async () => {
    await atGate(await door({ walk: 'moss', map: 'MEADOW' }))
    expect([taking(), park()]).toEqual(['Moss', '🗺 Meadow'])
  })

  it('leaves the gate as it was for a name that is not here, and says nothing about it', async () => {
    await atGate(await door({ walk: 'Nobody', map: 'Atlantis' }))
    expect([taking(), park()]).toEqual(['Pebble', '🌳 the park'])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Nobody|Atlantis/)
  })

  /* ⚠️ "ignored" is asked by what happens NEXT, because a picker holding a name it has no option
     for looks exactly like one holding nothing: a map of that name kept a minute later, in the
     maker in another window, must arrive as one more park in the list and not as the chosen one */
  it('is not left waiting for a map of that name to turn up', async () => {
    await atGate(await door({ map: 'Atlantis' }))
    const { saveMap } = await import('./maps')
    act(() => void saveMap(doc('Atlantis')))
    await settle()
    const listed = [...(screen.getByLabelText('Which park') as HTMLSelectElement).options]
    expect(listed.map((o) => o.textContent)).toContain('🗺 Atlantis')
    expect(park()).toBe('🌳 the park')
  })

  it('stops at the gate: nobody is walked in, and no room is joined', async () => {
    await atGate(await door({ walk: 'Rex', map: 'Hollow' }))
    expect([walking(), joins]).toEqual([false, 0])
    /* the last press is the park's own, and it is there to be pressed */
    expect(walkIn().disabled).toBe(false)
  })

  it('leaves a visitor at the gate’s own members-only line, with the choice made', async () => {
    await atGate(await door({ walk: 'Rex' }), false)
    expect([taking(), walking()]).toEqual(['Rex', false])
    expect(walkIn().disabled).toBe(true)
    expect(document.body.textContent).toMatch(/Members only/)
  })

  /* ⚠️ on the canvas the Games window is already open beside Paint, so nothing mounts: the door
     is a hashchange and nothing else */
  it('hears a door pressed while the gate is already open', async () => {
    await atGate('#games?play=park')
    await goTo(await door({ walk: 'Moss' }))
    expect([taking(), park()]).toEqual(['Moss', '🌳 the park'])
    await goTo(await door({ map: 'Hollow' }))
    expect([taking(), park()]).toEqual(['Moss', '🗺 Hollow'])
  })

  it('does nothing while somebody is walking, and nothing later on that door’s account', async () => {
    await atGate('#games?play=park')
    fireEvent.click(walkIn())
    await settle()
    expect(walking()).toBe(true)
    await goTo(await door({ walk: 'Rex', map: 'Hollow' }))
    expect(walking()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /Leave/ }))
    await settle()
    /* back at the gate they left: the door they did not see applied is not waiting for them */
    expect([walking(), taking(), park()]).toEqual([false, 'Pebble', '🌳 the park'])
    /* ⚠️ nor at the next opening: the bar still names Rex and Hollow, and nobody pressed anything */
    await leftAndCameBack()
    expect([taking(), park()]).toEqual(['Pebble', '🌳 the park'])
  })
})

/**
 * ⚠️ A DOOR IS TAKEN ONCE (found in review, 23 Dec 2026). The hash a door leaves stays in the
 * address bar — nothing in the games room writes one back — and the park is mounted afresh by
 * presses that navigate nowhere. A gate that read the bar on every mount put the door's choice
 * back over whatever had been chosen by hand since: arrive with your own map, switch to the
 * shared park to meet somebody, step out to Minions and back, and walking in put you alone on
 * your map again. Asked by what the gate SHOWS at each opening, which is all a person has.
 */
describe('a door, once the gate has taken it', () => {
  it('is not taken again by a gate opened with nothing pressed in between', async () => {
    await atGate(await door({ walk: 'Rex', map: 'Hollow' }))
    expect([taking(), park()]).toEqual(['Rex', '🗺 Hollow'])
    /* a change of mind at the gate: the shared park, and somebody else to take */
    choose('Which park', '')
    choose('Who to take', '2')
    expect([taking(), park()]).toEqual(['Moss', '🌳 the park'])

    await leftAndCameBack()
    /* a gate as anybody walking up to it finds it — not the door's choice put back */
    expect([taking(), park()]).toEqual(['Pebble', '🌳 the park'])
  })

  /* ⚠️ the same door pressed twice changes nothing in the address bar, so the second press is a
     hashchange sent by hand (followHere) — and off the canvas it arrives while the park is
     closed, with no gate open to hear it */
  it('is taken again when the same door is pressed again, though the address bar is unchanged', async () => {
    const hollow = await door({ map: 'Hollow' })
    await atGate(hollow)
    choose('Which park', '')
    cleanup()
    const { goHere } = await import('../nav/followHere')
    goHere(hollow)
    await settle()
    expect(window.location.hash).toBe(hollow)

    await leftAndCameBack()
    expect(park()).toBe('🗺 Hollow')
  })

  it('takes a different door after the first, with the park closed in between', async () => {
    await atGate(await door({ map: 'Hollow' }))
    cleanup()
    await goTo('#paint')
    await goTo(await door({ walk: 'Moss', map: 'Meadow' }))
    await leftAndCameBack()
    expect([taking(), park()]).toEqual(['Moss', '🗺 Meadow'])
  })
})

/**
 * ⚠️ BOTH MAKERS' MAPS, BECAUSE BOTH ARE IN THE PICKER. "Which park" lists the map maker's maps and
 * the ones drawn in Paint as named layers; an address that could only choose the first kind left
 * somebody at the shared park with the map they had asked for one line further down.
 */
describe('a map drawn in Paint, named by an address', () => {
  const drawn = (name: string) => ({
    name,
    art: { ...art, name, layers: ['wall'], strokes: art.strokes.map((s) => ({ ...s, l: 0 })) },
  })
  async function atGateWith(hash: string, extras: { name: string; art: Drawing }[]) {
    await goTo(hash)
    const { saveMap } = await import('./maps')
    saveMap(doc('Meadow'))
    const { ParkRoom } = await import('./ParkRoom')
    render(<ParkRoom pets={PETS} extras={extras} myName="me" authed />)
    await settle()
  }
  const listed = () =>
    [...(screen.getByLabelText('Which park') as HTMLSelectElement).options].map(
      (o) => o.textContent,
    )

  it('is chosen, with the minion named beside it', async () => {
    await atGateWith(await door({ walk: 'Rex', map: 'harbour' }), [drawn('Harbour')])
    expect(listed()).toEqual(['🌳 the park', '🗺 Meadow', '🗺 Harbour'])
    expect([taking(), park()]).toEqual(['Rex', '🗺 Harbour'])
  })

  /* the control: a picture that names no place is not a map, whatever the address calls it */
  it('is not chosen when the picture of that name is not a map', async () => {
    await atGateWith(await door({ map: 'Portrait' }), [{ name: 'Portrait', art }])
    expect(listed()).toEqual(['🌳 the park', '🗺 Meadow'])
    expect(park()).toBe('🌳 the park')
  })
})

/**
 * ⚠️ ON A NEW DEVICE THE MINIONS ARRIVE AFTER THE ROOM. The account's library is brought down once
 * the sign-in is confirmed, and the park can be asked for by then with nobody to walk in as. The
 * games room stands a message in the park's place until they come (NeedsMinion), and a park mounted
 * with nobody anyway draws nothing: a door taken by that empty room chose nobody, and the gate that
 * appeared a moment later was the bare one.
 */
describe('a door that lands before this browser has any minions', () => {
  type Pets = { name: string; art: Drawing }[]
  async function emptyRoom(hash: string) {
    await goTo(hash)
    const { saveMap } = await import('./maps')
    saveMap(doc('Hollow'))
    const { ParkRoom } = await import('./ParkRoom')
    const room = (pets: Pets) => <ParkRoom pets={pets} myName="me" authed />
    const { rerender } = render(room([]))
    await settle()
    expect(screen.queryByLabelText('Who to take')).toBeNull()
    return async (pets: Pets) => {
      rerender(room(pets))
      await settle()
    }
  }

  it('is taken by the gate that opens when they come', async () => {
    const arrive = await emptyRoom(await door({ walk: 'Rex', map: 'Hollow' }))
    await arrive(PETS)
    expect([taking(), park()]).toEqual(['Rex', '🗺 Hollow'])
  })

  it('is the last one pressed, when another was pressed while the room was empty', async () => {
    const arrive = await emptyRoom(await door({ walk: 'Rex', map: 'Hollow' }))
    await goTo(await door({ walk: 'Moss' }))
    await arrive(PETS)
    expect([taking(), park()]).toEqual(['Moss', '🌳 the park'])
  })

  /* ⚠️ once: the gate that opened took it, and a change of mind there outlives the list emptying
     and filling again — the last minion deleted, and another made */
  it('is taken once, however often the list empties after that', async () => {
    const arrive = await emptyRoom(await door({ walk: 'Rex', map: 'Hollow' }))
    await arrive(PETS)
    choose('Which park', '')
    choose('Who to take', '2')
    await arrive([])
    await arrive(PETS)
    expect([taking(), park()]).toEqual(['Moss', '🌳 the park'])
  })
})

/**
 * What a door in the park says, with the room mounted: the name it has always carried, once, as
 * its signpost. Where the sign sits is signpost.test.ts's, and the sign alone is
 * DoorSign.test.tsx's; this is only that the park draws it, and draws one.
 */
describe('a door in the park', () => {
  async function standingBy(doors: MapDoc['doors']) {
    await goTo('#games?play=park')
    const { saveMap } = await import('./maps')
    saveMap(doc('Meadow', doors))
    saveMap(doc('Hollow'))
    const { ParkRoom } = await import('./ParkRoom')
    render(<ParkRoom pets={PETS} myName="me" authed />)
    await settle()
    fireEvent.change(screen.getByLabelText('Which park'), { target: { value: 'Meadow' } })
    await settle()
    fireEvent.click(walkIn())
    await settle()
  }
  const signs = () =>
    [...document.querySelectorAll('.park-door')].map((d) => ({
      says: d.textContent,
      gone: d.classList.contains('is-gone'),
      labels: d.querySelectorAll('b').length,
    }))

  it('says where it leads on one signpost, and says so when that place is gone', async () => {
    await standingBy([
      { at: { x: 0.5, y: 0.5 }, wide: 0.02, to: 'Hollow' },
      { at: { x: 0.52, y: 0.5 }, wide: 0.02, to: 'Atlantis' },
    ])
    expect(signs()).toEqual([
      { says: '🚪 Hollow', gone: false, labels: 1 },
      { says: '🚪 Atlantis — gone', gone: true, labels: 1 },
    ])
  })
})

/* ⚠️ twice, because on the canvas the second press is at an address the bar already holds, which a
   plain link takes for no press at all; and Paint, open beside this, starts the errand only from a
   press it is told of (OPEN-DECISIONS §103) */
describe('🗺 Draw one, in the shared park', () => {
  it('is a press the site hears, wherever the bar already is', async () => {
    await atGate('#games?play=park')
    fireEvent.click(walkIn())
    await settle()
    const { whenFollowed } = await import('../nav/followHere')
    const went: string[] = []
    const stop = whenFollowed((s) => went.push(s + ' at ' + window.location.hash))
    for (let i = 0; i < 2; i++) {
      fireEvent.click(screen.getByRole('link', { name: '🗺 Draw one' }))
      await settle()
    }
    stop()
    expect(went).toEqual(['paint at #paint?make=map', 'paint at #paint?make=map'])
  })
})
