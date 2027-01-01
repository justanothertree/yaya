import { describe, expect, it } from 'vitest'
import { arrivalAt, exploreNext } from './handoff'
import { noteRenamed } from '../library/renamed'
import { gameFromHash, MINIONS_AT, parkAsked, parkWith } from '../nav/places'

/**
 * A save's door into the park, asked without a page: what Keep the map offers, and what the
 * park's gate makes of a hash it is handed (live playtest, build 177d306, 22 Dec 2026).
 *
 * ⚠️ WHERE A DOOR LEADS IS ASKED BY WHERE IT LANDS — the game the games room would open for it,
 * and the name the gate would be handed — never by the string it holds. And what the gate chooses
 * is asked of lists written out here, in the order a person would see them in the pickers.
 */

describe('the door after Keep the map', () => {
  it('leads to the park with that map named, when there is a minion to walk in as', () => {
    for (const map of ['Meadow', 'Salt & Pepper', 'Señor 🐙']) {
      const door = exploreNext(map, 1)
      expect(door.label).toBe('🌳 Explore it now')
      for (const landed of ['', '#paint', '#paint?make=map', '#games', MINIONS_AT])
        expect([map, landed, gameFromHash(landed, door.to)]).toEqual([map, landed, 'park'])
      expect(parkAsked(door.to)).toEqual({ walk: null, map })
    }
  })

  /* ⚠️ with no minion there is no gate, only the games room saying to make one first — so the door
     says that itself rather than promising the park */
  it('leads to Minions instead, and says why, when there is nobody to walk in as', () => {
    const door = exploreNext('Meadow', 0)
    expect(door.label).toBe('🐾 Make a minion to explore it')
    for (const landed of ['', '#paint', '#paint?make=map', '#games'])
      expect([landed, gameFromHash(landed, door.to)]).toEqual([landed, 'minions'])
  })
})

describe('what the gate chooses for a door', () => {
  /* newest first, as "Who to take" lists them */
  const pets = [{ name: 'Pebble' }, { name: 'Rex' }, { name: 'Moss' }]
  const maps = [{ name: 'Hollow' }, { name: 'Meadow' }]

  /* ⚠️ Paint's door is made as the minion is saved, and the account can have another of that name */
  it('finds one the sync has given another name since the door was made', () => {
    expect(arrivalAt('#games?play=park&walk=Clover', pets, maps).pick).toBeNull()
    noteRenamed([{ kind: 'art', from: 'Clover', to: 'Pebble' }])
    expect(arrivalAt('#games?play=park&walk=Clover', pets, maps).pick).toBeNull()
    noteRenamed([{ kind: 'pet', from: 'Clover', to: 'Moss', drawingStays: true }])
    expect(arrivalAt('#games?play=park&walk=Clover', pets, maps).pick).toBe(2)
    /* a second Clover in one visit, and the door is the second one's */
    noteRenamed([{ kind: 'pet', from: 'Clover', to: 'Rex', drawingStays: true }])
    expect(arrivalAt('#games?play=park&walk=Clover', pets, maps).pick).toBe(1)
    /* one that is here by that name is the one that was meant */
    noteRenamed([{ kind: 'pet', from: 'Rex', to: 'Moss' }])
    expect(arrivalAt('#games?play=park&walk=Rex', pets, maps).pick).toBe(1)
  })

  it('finds the minion a door names, wherever it stands in the list', () => {
    expect(arrivalAt(parkWith({ walk: 'Pebble' }), pets, maps).pick).toBe(0)
    expect(arrivalAt(parkWith({ walk: 'Rex' }), pets, maps).pick).toBe(1)
    expect(arrivalAt(parkWith({ walk: 'Moss' }), pets, maps).pick).toBe(2)
  })

  /* ⚠️ a newer minion saved since the door was built moves every position down by one, which is
     why the door carries a name: the same door still finds the same creature */
  it('still finds it after a newer minion has moved it down the list', () => {
    const door = parkWith({ walk: 'Rex' })
    expect(arrivalAt(door, [{ name: 'Newest' }, ...pets], maps).pick).toBe(2)
  })

  it('hands back the map as this browser spells it, whatever capitals the door used', () => {
    expect(arrivalAt(parkWith({ map: 'Meadow' }), pets, maps).map).toBe('Meadow')
    expect(arrivalAt(parkWith({ map: 'meadow' }), pets, maps).map).toBe('Meadow')
    expect(arrivalAt(parkWith({ walk: 'REX' }), pets, maps).pick).toBe(1)
  })

  /* ⚠️ two makers, two stores: each keeps one of a name, and between them "harbour" and "Harbour"
     are two lines in the picker — so the address that spells one exactly means that one */
  it('takes the map spelt as the door spells it, when another differs only by its capitals', () => {
    const both = [{ name: 'harbour' }, { name: 'Harbour' }]
    expect(arrivalAt(parkWith({ map: 'Harbour' }), pets, both).map).toBe('Harbour')
    expect(arrivalAt(parkWith({ map: 'harbour' }), pets, both).map).toBe('harbour')
    expect(arrivalAt(parkWith({ map: 'HARBOUR' }), pets, both).map).toBe('harbour')
  })

  it('chooses both when a door names both', () => {
    expect(arrivalAt(parkWith({ walk: 'Moss', map: 'Hollow' }), pets, maps)).toEqual({
      pick: 2,
      map: 'Hollow',
    })
  })

  it('chooses nothing for a name that is not here — renamed, deleted, or another browser’s', () => {
    expect(arrivalAt(parkWith({ walk: 'Nobody', map: 'Atlantis' }), pets, maps)).toEqual({
      pick: null,
      map: null,
    })
    expect(arrivalAt(parkWith({ walk: 'Rex', map: 'Meadow' }), [], [])).toEqual({
      pick: null,
      map: null,
    })
  })

  it('chooses nothing for a hash that asks for nothing, or is not the park’s', () => {
    for (const hash of [
      '',
      '#games',
      '#games?play=park',
      '#games?play=park&park=Rex',
      '#games?play=minions&walk=Rex&map=Meadow',
      '#paint?make=map&map=Meadow',
    ])
      expect([hash, arrivalAt(hash, pets, maps)]).toEqual([hash, { pick: null, map: null }])
  })
})
