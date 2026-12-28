// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import siteCss from '../index.css?raw'

/**
 * The pet's corner and Back to top, asked of the stylesheet's own rules.
 *
 * ⚠️ THEY SHARE A CORNER. Back to top appears on every page scrolled far enough, at the bottom
 * right, and the pet sat on it (Gemini, on #profile). The pet stands one gap above it while it is
 * there — and only then, because the rest of the time that corner is the pet's.
 *
 * ⚠️ HAPPY-DOM LAYS NOTHING OUT, so the edges are read from the computed `bottom` and `height`
 * each element's OWN rules give it and summed here — the pet's offset is never compared with a
 * number copied from its rule, which would agree with whatever the rule says.
 */
type HappyWindow = { happyDOM: { setViewport: (v: { width: number; height: number }) => void } }
const at = (width: number) =>
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 900 })

/** a computed length happy-dom left as an expression: px, rem at 16, + and -, calc/max/min */
function px(v: string): number {
  const s = v
    .replace(/env\([^()]*\)/g, '0px')
    .replace(/\s+/g, ' ')
    .trim()
  let i = 0
  const ws = () => {
    while (s[i] === ' ') i++
  }
  const term = (): number => {
    ws()
    const fn = /^(calc|max|min)?\(/.exec(s.slice(i))
    if (fn) {
      i += fn[0].length
      const args = [sum()]
      while (s[i] === ',') {
        i++
        args.push(sum())
      }
      ws()
      if (s[i++] !== ')') throw new Error(`unclosed in ${v}`)
      return fn[1] === 'max' ? Math.max(...args) : fn[1] === 'min' ? Math.min(...args) : args[0]
    }
    const n = /^(-?[\d.]+)(px|rem)?/.exec(s.slice(i))
    if (!n) throw new Error(`cannot read "${s.slice(i)}" in ${v}`)
    i += n[0].length
    return Number(n[1]) * (n[2] === 'rem' ? 16 : 1)
  }
  const sum = (): number => {
    let total = term()
    for (;;) {
      ws()
      if (s[i] !== '+' && s[i] !== '-') return total
      const op = s[i++]
      total += op === '+' ? term() : -term()
    }
  }
  return sum()
}

/* ⚠️ on one line: happy-dom drops a declaration whose value breaks across lines, which is how
   Prettier writes a long calc() — see CallDock.rows.test.ts */
const sheet = Object.assign(document.createElement('style'), {
  textContent: siteCss.replace(/\s+/g, ' '),
})
document.head.appendChild(sheet)
/* ⚠️ the root size is fluid, and happy-dom resolves its clamp to NaN: pinned to 16px so a rem is
   a number. Which number does not matter here — both corners are asked in the same units. */
document.documentElement.style.fontSize = '16px'
afterEach(() => {
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-in-call')
  document.documentElement.style.removeProperty('--dock-h')
})

/** a fresh corner at this width — happy-dom keeps an element's computed style once asked */
function corner(width: number, withTop: boolean) {
  at(width)
  document.body.innerHTML = ''
  const pet = document.createElement('div')
  pet.className = 'pet-corner'
  document.body.appendChild(pet)
  const top = withTop ? document.createElement('button') : null
  if (top) {
    top.className = 'back-to-top'
    document.body.appendChild(top)
  }
  const petBottom = px(getComputedStyle(pet).bottom)
  const topEdge = top ? px(getComputedStyle(top).bottom) + px(getComputedStyle(top).height) : null
  return { petBottom, topEdge }
}

describe('the pet and Back to top', () => {
  for (const width of [1440, 820, 375])
    it(`at ${width}, the pet stands clear above Back to top while it shows`, () => {
      const { petBottom, topEdge } = corner(width, true)
      expect(topEdge).not.toBeNull()
      /* a real gap, not a touch: the pin gap is 12px */
      expect(petBottom - topEdge!).toBeGreaterThanOrEqual(8)
    })

  /* in a call Back to top stands above the dock, so the pet has to stand above that */
  for (const width of [1440, 375])
    it(`at ${width}, in a call, the pet stands clear above Back to top over the dock`, () => {
      document.documentElement.setAttribute('data-in-call', '1')
      document.documentElement.style.setProperty('--dock-h', '120px')
      const { petBottom, topEdge } = corner(width, true)
      expect(topEdge!).toBeGreaterThan(120)
      expect(petBottom - topEdge!).toBeGreaterThanOrEqual(8)
    })

  for (const width of [1440, 375])
    it(`at ${width}, the corner is the pet's again when Back to top is gone`, () => {
      const alone = corner(width, false).petBottom
      const { topEdge } = corner(width, true)
      expect(alone).toBeLessThan(topEdge!)
    })
})
