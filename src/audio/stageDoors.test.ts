import { describe, expect, it } from 'vitest'
import { stageDoors } from './stageDoors'

/**
 * OPEN-DECISIONS §30e, the Visualiser: an empty stage offers the way out, and the buttons go as
 * soon as anything plays. Written from what somebody sees on the stage, state by state.
 */
describe('the ways out of an empty visualiser stage', () => {
  /* a first visit: the source is All, nothing has played, the page of its own, motion on */
  const firstVisit = { live: 0, src: 'all', reduced: false, embedded: false }

  it('a first visit is offered a track, the mic and the instrument, in that order', () => {
    expect(stageDoors(firstVisit)).toEqual(['track', 'mic', 'instrument'])
  })

  it('offers nothing once anything is live — one source is enough, on any tap', () => {
    expect(stageDoors({ ...firstVisit, live: 1 })).toEqual([])
    expect(stageDoors({ ...firstVisit, live: 3 })).toEqual([])
    /* live somewhere else than the source being watched is still something playing */
    expect(stageDoors({ ...firstVisit, src: 'music', live: 1 })).toEqual([])
  })

  it('keeps the other ways out after the microphone was refused', () => {
    /* pressing My mic chooses the mic before the browser answers: refused, nothing is live and
       the source is no longer All — the state that used to leave one line and no button */
    expect(stageDoors({ ...firstVisit, src: 'mic' })).toEqual(['track', 'mic'])
    expect(stageDoors({ ...firstVisit, src: 'local' })).toEqual(['track', 'mic'])
  })

  it('offers the instrument only where playing it would be watched', () => {
    expect(stageDoors({ ...firstVisit, src: 'instrument' })).toContain('instrument')
    for (const src of ['mic', 'local', 'music', 'ring', 'peers', 'shared'])
      expect(stageDoors({ ...firstVisit, src }), src).not.toContain('instrument')
  })

  it('offers nothing in the Instrument room’s own panel, where the keys already are', () => {
    expect(stageDoors({ ...firstVisit, embedded: true })).toEqual([])
  })

  it('offers nothing while animations are off: the stage is paused and says so', () => {
    expect(stageDoors({ ...firstVisit, reduced: true })).toEqual([])
  })
})
