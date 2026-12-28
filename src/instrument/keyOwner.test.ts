import { describe, expect, it } from 'vitest'
import { ownsKey, type KeyAsk } from './keyOwner'

/** the Instrument in a window called `instrument`, on screen, with nothing pressed anywhere yet */
const ask = (more: Partial<KeyAsk>) =>
  ownsKey({ pane: 'instrument', shown: true, lastPane: null, keyPane: null, ...more })

describe('whose Ctrl+Z it is', () => {
  it('is the room’s from anywhere when the room is the page', () => {
    for (const lastPane of [null, 'paint'])
      for (const keyPane of [null, 'paint'])
        expect(ask({ pane: null, shown: false, lastPane, keyPane })).toBe(true)
  })

  it('is the last window pressed in, when the press took the focus or left nothing focused', () => {
    expect(ask({ lastPane: 'instrument', keyPane: 'instrument' })).toBe(true)
    expect(ask({ lastPane: 'instrument' })).toBe(true)
    expect(ask({ lastPane: 'paint', keyPane: 'paint' })).toBe(false)
    expect(ask({ lastPane: 'paint' })).toBe(false)
  })

  it('is the last window pressed in, even when the focus stayed behind in another', () => {
    expect(ask({ lastPane: 'instrument', keyPane: 'paint' })).toBe(true)
    expect(ask({ lastPane: 'paint', keyPane: 'instrument' })).toBe(false)
  })

  it('stays with the focus after a press in no window, and is nobody’s without one', () => {
    expect(ask({ keyPane: 'instrument' })).toBe(true)
    expect(ask({ keyPane: 'paint' })).toBe(false)
    expect(ask({})).toBe(false)
  })

  it('is not a minimised window’s, though its own minimise button was the last thing pressed', () => {
    expect(ask({ shown: false, lastPane: 'instrument' })).toBe(false)
  })
})
