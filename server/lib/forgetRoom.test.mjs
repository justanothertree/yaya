import { describe, expect, it } from 'vitest'
import { forgetRoom } from './forgetRoom.mjs'

/**
 * #536: the relay removes a room by name once its round is saved. These are the three things the
 * name can hold by the time the save answers, built the way ws-server.js builds them — a Map of
 * rooms, each with a Map of clients.
 */
const room = (...ids) => ({ clients: new Map(ids.map((id) => [id, {}])) })

describe('forgetRoom', () => {
  it('takes the room it was asked about, empty and still under its name', () => {
    const r = room()
    const rooms = new Map([['friday', r]])
    expect(forgetRoom(rooms, 'friday', r)).toBe(true)
    expect(rooms.has('friday')).toBe(false)
  })

  it('leaves it standing if somebody walked into it meanwhile', () => {
    const r = room()
    const rooms = new Map([['friday', r]])
    r.clients.set('bo', {})
    expect(forgetRoom(rooms, 'friday', r)).toBe(false)
    expect(rooms.get('friday')).toBe(r)
  })

  it('leaves a room made again under the name alone, even an empty one', () => {
    /* emptied, removed and made again: the new one is not the room the decision was about */
    const old = room()
    const again = room()
    const rooms = new Map([['friday', again]])
    expect(forgetRoom(rooms, 'friday', old)).toBe(false)
    expect(rooms.get('friday')).toBe(again)
    again.clients.set('cy', {})
    expect(forgetRoom(rooms, 'friday', old)).toBe(false)
    expect(rooms.get('friday')).toBe(again)
  })

  it('does nothing about a name nobody holds', () => {
    const rooms = new Map([['saturday', room()]])
    expect(forgetRoom(rooms, 'friday', room())).toBe(false)
    expect([...rooms.keys()]).toEqual(['saturday'])
  })
})
