import { describe, expect, it } from 'vitest'
/* the Lab's own list, read as text: importing the module would pull every toy in with it */
import lab from '../sections/labDemos.tsx?raw'
import { site } from '../config/site'
import { navFor, PLACES, sectionOf, type Viewer } from '../nav/places'
import { PART_DOES, partOf, petBox, petRatio, poseOf, rigOf } from '../pets/rig'
import { HOME } from './homeContent'
import {
  hideLayers,
  SAMPLE_BOSS,
  SAMPLE_DOES,
  SAMPLE_FRIEND,
  SAMPLE_LAYERS,
  SAMPLE_MINION,
  SAMPLE_RATIO,
  sampleBox,
  withLayers,
} from './sampleMinion'
import { PARK_SOLIDS, SAMPLE_PARK } from './samplePark'
import { LAB, LOOP, type Door } from './showcase'
import { TRY_THESE } from './tryThese'

/**
 * The front door's two features, held to the rooms they describe.
 *
 * ⚠️ THE EXPECTATIONS COME FROM THE ROOMS, NOT FROM showcase.ts. A test that read the copy back
 * out of the file it came from would pass for any copy at all. So a door is checked by handing its
 * address to the router, a sentence about a wing by asking the rig what a layer called `wing`
 * does to the sample drawing, and a toy's name by looking for it in the Lab's own list.
 */

/** somebody who has never signed in — the only visitor this page is written for */
const STRANGER: Viewer = {
  financeOn: true,
  authed: false,
  suspended: false,
  isAdmin: false,
  canFinance: false,
}

const doors: Door[] = [...LOOP.steps.map((s) => s.door), LAB.door]
const labelOf = (room: string) => PLACES.find((p) => p.id === room)?.label

describe('the doors out of the showcase', () => {
  it.each(doors.map((d) => [d.href, d] as const))('%s opens the room it names', (_href, door) => {
    /* the router's own reading of the address, alias and query and all */
    expect(sectionOf(door.href)).toBe(door.room)
  })

  it('only lead to rooms a signed-out visitor is offered', () => {
    const offered = navFor(STRANGER).map((p) => p.id)
    for (const d of doors) expect(offered).toContain(d.room)
  })

  it('every link on the page has a name no other link shares', () => {
    /* what a screen reader's links list would hold: these doors, and one per demo below them */
    const mine = doors.map((d) => `${d.say} ${labelOf(d.room)}`)
    const demos = TRY_THESE.filter((t) => !t.members).map((t) => `Open ${labelOf(t.id) ?? t.title}`)
    const all = [...mine, ...demos]
    expect(new Set(all).size).toBe(all.length)
  })

  it('land on the making screens, not just the room', () => {
    const at = Object.fromEntries(LOOP.steps.map((s) => [s.id, s.door.href]))
    expect(at.minion).toBe('#paint?make=minion')
    expect(at.park).toBe('#paint?make=map')
    expect(at.together).toBe('#games?play=minions')
  })
})

describe('the sample minion is what the page says a minion is', () => {
  const parts = rigOf(SAMPLE_MINION)
  const kinds = parts.map((p) => p.kind)

  it('has a part for every layer, read from the layer’s name', () => {
    expect(parts.map((p) => p.name)).toEqual([...SAMPLE_LAYERS])
    expect(kinds).toEqual(['tail', 'leg', 'leg', 'body', 'wing', 'head', 'ear', 'eye'])
  })

  it('does the things the first step says a named layer does', () => {
    /* the sentence on the page, rebuilt from the rig's table rather than read back */
    for (const word of ['wing', 'tail', 'eye'] as const) {
      expect(kinds).toContain(partOf(word))
      /* ⚠️ THE NAME IS MARKED AS A NAME. Unmarked, the sentence began "A layer called wing
         flaps", and the first reading of that is a layer named "wing flaps". */
      expect(LOOP.steps[0].line).toContain(`“${word}” ${PART_DOES[partOf(word)]}`)
      expect(LOOP.steps[0].line).not.toContain(`${word} ${PART_DOES[partOf(word)]}`)
    }
  })

  it('moves each of the parts the page says will move', () => {
    for (const kind of ['wing', 'tail', 'ear', 'eye', 'leg'] as const) {
      const part = parts.find((p) => p.kind === kind)!
      /* sampled across four seconds: a blink and a twitch are brief, so two instants could miss */
      const poses = new Set<string>()
      for (let t = 0; t < 4.5; t += 0.05) poses.add(JSON.stringify(poseOf(part, t, 1)))
      expect(poses.size, `${kind} should move`).toBeGreaterThan(1)
    }
    /* ⚠️ NOT "and holds still at zero energy": `poseOf` still blinks an eye there. What makes a
       creature still is PetView asking for no frames at all — landing.a11y.test.tsx counts them. */
  })

  it('mirrors nothing it should not: the two legs take turns', () => {
    const [back, front] = parts.filter((p) => p.kind === 'leg')
    expect(back.phase).not.toBe(front.phase)
  })

  it('is drawn without a flood fill, which would not follow a moving part', () => {
    for (const d of [SAMPLE_MINION, SAMPLE_FRIEND, SAMPLE_BOSS])
      expect(d.strokes.every((s) => s.t === 'brush')).toBe(true)
  })

  it('has friends that are the same creature in other colours', () => {
    for (const d of [SAMPLE_FRIEND, SAMPLE_BOSS]) {
      expect(d.layers).toEqual(SAMPLE_MINION.layers)
      expect(d.strokes.map((s) => s.p)).toEqual(SAMPLE_MINION.strokes.map((s) => s.p))
      expect(d.strokes.some((s, i) => s.c !== SAMPLE_MINION.strokes[i].c)).toBe(true)
    }
  })

  it('can be drawn a part at a time', () => {
    const bare = withLayers(SAMPLE_MINION, ['body', 'head'])
    expect(rigOf(bare).map((p) => p.name)).toEqual(['body', 'head'])
    /* nothing is renamed or renumbered: the layers are still where they were */
    expect(bare.layers).toEqual(SAMPLE_MINION.layers)
    expect(withLayers(SAMPLE_MINION, SAMPLE_LAYERS).strokes).toEqual(SAMPLE_MINION.strokes)
  })
})

describe('what the front door wrote down about the sample is what the rig says', () => {
  /* ⚠️ WHY ANYTHING IS WRITTEN DOWN AT ALL. The rig is fetched on its own, with the painter
     (HomeMinion.tsx), and the page needs these answers before it arrives: the words on four
     buttons, and the size of a box. So sampleMinion.ts holds a copy of each, and this is what
     stops a copy being a second opinion: the rig is asked again, here, where it costs nothing. */

  /** every picture three coats and four switches can make; the page shows eighteen of them */
  const switches = Object.keys(SAMPLE_DOES)
  const everyPicture = [SAMPLE_MINION, SAMPLE_FRIEND, SAMPLE_BOSS].flatMap((coat) =>
    Array.from({ length: 1 << switches.length }, (_, bits) =>
      hideLayers(
        coat,
        switches.filter((_name, i) => bits & (1 << i)),
      ),
    ),
  )

  it('the four layers with a switch, and the verb beside each, are the rig’s own', () => {
    /* the rule the switches were first built by, asked of the rig: the layers of this drawing
       the rig reads as one of the four parts whose motion can be seen at a thumbnail's size */
    const seen = ['wing', 'tail', 'ear', 'eye']
    const fromTheRig = Object.fromEntries(
      SAMPLE_LAYERS.filter((name) => seen.includes(partOf(name))).map((name) => [
        name,
        PART_DOES[partOf(name)],
      ]),
    )
    expect(SAMPLE_DOES).toEqual(fromTheRig)
    expect(Object.keys(fromTheRig).length).toBe(4)
  })

  it('it is one shape: the same width for its height in any coat, with any part rubbed out', () => {
    expect(everyPicture.length).toBe(48)
    expect(new Set(everyPicture).size).toBe(48)
    for (const d of everyPicture) expect(petRatio(d)).toBe(SAMPLE_RATIO)
    /* the control: the number is about this drawing, and a different one has a different one */
    expect(petRatio(withLayers(SAMPLE_MINION, ['body', 'head']))).not.toBe(SAMPLE_RATIO)
  })

  it('and it waits in the box the rig will draw it in, to the pixel, at any size', () => {
    /* ⚠️ THE RIG'S OWN `petBox`, NOT THE SUM IN sampleMinion.ts DONE AGAIN. If the two ever
       round differently, a creature's box changes size the moment it is drawn, which is the one
       thing the waiting box is there to prevent. Every whole size a creature could be given,
       and the sizes in between that a share of a sheet's width can come to. */
    let asked = 0
    for (const d of [SAMPLE_MINION, SAMPLE_BOSS, hideLayers(SAMPLE_FRIEND, ['tail', 'eye'])]) {
      for (let size = 12; size <= 400; size++) {
        expect(sampleBox(size), `at ${size}`).toEqual(petBox(d, size))
        asked++
      }
      for (let size = 60; size < 140; size += 0.37) {
        expect(sampleBox(size), `at ${size}`).toEqual(petBox(d, size))
        asked++
      }
    }
    expect(asked).toBeGreaterThan(1500)
    /* the control: the box is narrower than it is tall, so it was not simply `size` twice */
    expect(sampleBox(132).w).toBeLessThan(sampleBox(132).h)
  })
})

describe('the sample park', () => {
  it('is a drawing the Paint room could open', () => {
    expect(SAMPLE_PARK.v).toBe(1)
    expect(SAMPLE_PARK.ratio).toBeGreaterThan(1)
    for (const s of SAMPLE_PARK.strokes) {
      expect(s.p.length % 2).toBe(0)
      expect(Math.min(...s.p)).toBeGreaterThanOrEqual(0)
      expect(Math.max(...s.p)).toBeLessThanOrEqual(1)
      expect(SAMPLE_PARK.layers?.[s.l ?? 0]).toBeTruthy()
    }
  })

  it('has every solid thing inside the park', () => {
    for (const s of PARK_SOLIDS) {
      expect(s.x).toBeGreaterThan(0)
      expect(s.x).toBeLessThan(1)
      expect(s.y).toBeGreaterThan(0)
      expect(s.y).toBeLessThan(1)
    }
  })
})

describe('the Lab feature names toys the Lab has', () => {
  it.each(LAB.named)('%s is still in the Lab’s list', (id) => {
    expect(lab).toMatch(new RegExp(`\\bid: '${id}',`))
  })

  it('names in its copy every toy it lists, and lists every toy it names', () => {
    const copy = `${LAB.lead} ${LAB.line}`.toLowerCase()
    const words: Record<string, string> = {
      bubbles: 'bubbles',
      lava: 'lava lamp',
      pond: 'pond',
      fireworks: 'fireworks',
      chess: 'chess',
      pool: 'pool',
    }
    expect(Object.keys(words).sort()).toEqual([...LAB.named].sort())
    for (const id of LAB.named) expect(copy).toContain(words[id])
  })
})

describe('the words at the top of the page are plain ones', () => {
  /**
   * Everything a visitor reads before they have chosen to read about how the site is built: the
   * hero, the two features, and the sentence a search result shows. "How is it built?" further
   * down is allowed its React and its Supabase — somebody asked.
   */
  const top = [
    HOME.hero.heading,
    HOME.hero.blurb,
    HOME.hero.inside,
    site.description,
    LOOP.eyebrow,
    LOOP.title,
    LOOP.lead,
    ...LOOP.steps.flatMap((s) => [s.title, s.line, s.note ?? '', s.door.say]),
    LAB.eyebrow,
    LAB.title,
    LAB.lead,
    LAB.line,
    LAB.note,
    LAB.door.say,
  ].join('\n')

  /* the names of tools, and the words a brochure uses when it has nothing to say */
  const JARGON = [
    'webgpu',
    'gpu',
    'react',
    'supabase',
    'typescript',
    'api',
    'sdk',
    'backend',
    'frontend',
    'full-stack',
    'realtime',
    'websocket',
    'shader',
    'claude',
    'llm',
    'leverage',
    'seamless',
    'robust',
    'scalable',
    'cutting-edge',
    'innovative',
    'passionate',
    'world-class',
    'next-gen',
    'revolutionary',
    'synergy',
    'blazing',
  ]

  it.each(JARGON)('does not say "%s"', (word) => {
    expect(top.toLowerCase()).not.toMatch(new RegExp(`(^|[^a-z])${word}([^a-z]|$)`))
  })

  it('never sends a visitor through a door named after something its step did not mention', () => {
    /* step two is "Draw it a park" and its door says "Make a map". Until the step said a park
       IS a map, that door was to somewhere the visitor had not been told about. */
    for (const s of LOOP.steps) {
      const thing = /(\w+) in$/.exec(s.door.say)?.[1].toLowerCase().replace(/s$/, '')
      expect(thing, s.door.say).toBeTruthy()
      expect(`${s.title} ${s.line}`.toLowerCase(), `${s.id}: “${s.door.say}”`).toContain(thing)
    }
  })

  it('says, once and plainly, what needs an account', () => {
    const together = LOOP.steps.find((s) => s.id === 'together')!
    expect(together.note).toMatch(/needs an account/)
    /* and how one is had, or "needs an account" sends a stranger to a sign-in page with no way
       to join on it. landing.boundary.test.ts holds this true of the code. */
    expect(together.note).toMatch(/by invitation/)
    /* and does not promise a stranger the park: it is members who walk in */
    expect(together.line).toMatch(/^Members /)
    for (const s of LOOP.steps.filter((x) => x.id !== 'together')) expect(s.note).toBeUndefined()
  })
})
