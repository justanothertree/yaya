import { describe, expect, it } from 'vitest'
import { hexBoxText, readTypedHex } from './hexText'

describe('a colour code as it is typed', () => {
  it('is a colour at the sixth digit, however it is spelt', () => {
    const orange = { hex: '#ff8800', sure: true }
    expect(readTypedHex('#ff8800')).toEqual(orange)
    expect(readTypedHex('ff8800')).toEqual(orange)
    /* pasted, with what came along; and lowercase, because the swatches compare strings */
    expect(readTypedHex('  #FF8800 ')).toEqual(orange)
  })

  it('may be finished at three, and may be half of six', () => {
    expect(readTypedHex('f80')).toEqual({ hex: '#ff8800', sure: false })
    expect(readTypedHex('#A3C')).toEqual({ hex: '#aa33cc', sure: false })
  })

  it('is nothing yet at any other length', () => {
    for (const t of ['', '#', '#f', 'ff', 'ff88', '#ff880', 'ff88001']) {
      expect(readTypedHex(t)).toBeNull()
    }
  })

  it('is nothing when it is not one', () => {
    /* eight digits carry an opacity, which has its own slider */
    for (const t of ['red', 'zzz', '#gg0000', '##ff8800', '#ff8800cc']) {
      expect(readTypedHex(t)).toBeNull()
    }
  })
})

describe('what the box shows', () => {
  it('is the colour, until somebody types', () => {
    expect(hexBoxText(null, '#4422aa')).toBe('#4422aa')
    /* Transparent, Rainbow and no paper have no code to show */
    expect(hexBoxText(null, '')).toBe('')
  })

  it('is what they typed, while the colour is the one they started from', () => {
    expect(hexBoxText({ text: 'ff88', of: '#4422aa' }, '#4422aa')).toBe('ff88')
    expect(hexBoxText({ text: '', of: '#4422aa' }, '#4422aa')).toBe('')
  })

  it('follows the pad when the colour changes under it', () => {
    expect(hexBoxText({ text: 'ff88', of: '#4422aa' }, '#4423ab')).toBe('#4423ab')
  })
})
