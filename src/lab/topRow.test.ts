// @vitest-environment happy-dom
/**
 * Which row of a toy a link puts at the top (topRow.ts), asked as somebody looking at the screen
 * would: is all of what I play on there, and what I start it with? The rows are ones Chromium laid
 * out on `main` at 1280×800, each toy's line at 0 (25 Dec 2026).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { firstThatFits, topRow, type Row } from './topRow'

/** 1280×800 with the site's 59 px nav over the top of it */
const ROOM = 741
type Toy = { rows: [string, number, number][]; under: number; start?: string; first?: string }
const CHESS: Toy = {
  rows: [
    ['line', 0, 40],
    ['controls', 53, 89],
    ['board', 144, 624],
  ],
  under: 624,
}
const LANDER: Toy = {
  rows: [
    ['line', 0, 40],
    ['levels', 53, 89],
    ['scores', 102, 199],
    ['said', 212, 266],
    ['stage', 279, 807],
  ],
  // the hold buttons, and Launch
  under: 959,
}
const BRICKS: Toy = {
  start: 'controls', // Serve
  rows: [
    ['line', 0, 60],
    ['controls', 73, 109],
    ['scores', 122, 219],
    ['stage', 232, 840],
  ],
  under: 840,
}
const CURLING: Toy = {
  rows: [
    ['line', 0, 40],
    ['controls', 53, 89],
    ['scores', 102, 305],
    ['said', 318, 362],
    ['sheet', 375, 878],
  ],
  // the aim
  under: 940,
}
const toRows = (t: Toy): Row[] => t.rows.map(([, top, bottom]) => ({ top, bottom }))
const need = (t: Toy) => {
  const at = (name?: string) => (name ? t.rows.findIndex((r) => r[0] === name) : t.rows.length - 1)
  return {
    played: t.rows[t.rows.length - 1][2],
    under: t.under,
    first: at(t.first),
    start: at(t.start),
  }
}
const first = (t: Toy, room = ROOM) => t.rows[firstThatFits(toRows(t), need(t), room)][0]

describe('the row that goes to the top', () => {
  it('is the toy’s line where everything you play on fits below it', () => {
    expect(first(CHESS)).toBe('line')
    // and on a window tall enough, whichever toy it is
    for (const t of [LANDER, BRICKS, CURLING]) expect(first(t, 1300)).toBe('line')
  })
  it('is further down where it does not, by no more rows than it takes', () => {
    expect(first(LANDER)).toBe('stage')
    expect(first(CURLING)).toBe('said')
    // the line is 99 px too much, the button that starts it is not
    expect(first(BRICKS, 780)).toBe('controls')
  })
  it('gives up the button that starts it before any of the stage', () => {
    // from the controls the bottom of the stage is 26 px below the fold, and the bat is there
    expect(first(BRICKS)).toBe('scores')
  })
  it('and the controls under the stage before the button that starts it', () => {
    const t = { ...BRICKS, under: 900 }
    expect(first(t, 800)).toBe('controls')
    expect(first({ ...t, start: undefined }, 800)).toBe('scores')
  })
  it('but never a challenge, whatever is cut', () => {
    const match = { ...CHESS, first: 'controls' }
    for (const room of [741, 560, 500, 300]) expect(first(match, room)).not.toBe('board')
    expect(first(match, 300)).toBe('controls')
    expect(first(CHESS, 500)).toBe('board')
  })
  it.each(Object.entries({ CHESS, LANDER, BRICKS, CURLING }))(
    'shows all of what %s is played on, from 640 px of room up',
    (_, t) => {
      for (let room = 640; room <= 1400; room += 7) {
        const rows = toRows(t)
        const played = rows[rows.length - 1]
        const top = rows[firstThatFits(rows, need(t), room)].top
        expect(played.top).toBeGreaterThanOrEqual(top)
        expect(played.bottom - top).toBeLessThanOrEqual(room)
      }
    },
  )
  it('is the stage itself on a window too short for all of it', () => {
    expect(first(LANDER, 300)).toBe('stage')
  })
})

describe('the rows of a toy as it is drawn', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    document.documentElement.removeAttribute('style')
  })
  /** a page of rows, each where its data-at says it was laid out */
  const page = (toy: string, line = '0,40') => {
    document.body.innerHTML = `<p class="lab-line" data-at="${line}"></p><div class="lab-toy">${toy}</div>`
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const [top, bottom] = (this.getAttribute('data-at') ?? '0,0').split(',').map(Number)
      return new DOMRect(0, top, 700, bottom - top)
    })
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800)
    document.documentElement.style.scrollPaddingTop = '59px'
    return topRow(document.querySelector('.lab-line')!, document.querySelector('.lab-toy'))
      .className
  }
  const lander = (looks: string) => `<div class="room">
    <div class="levels" data-at="53,89"><button>Easy</button></div>
    <p class="said" data-at="212,266"></p>
    <div class="wrap" tabindex="0" data-at="279,807"><div class="lab-stage"></div></div>
    <div class="pad" data-at="854,910"><button>Thrust</button></div>
    <div class="go" data-at="923,959"><button>Launch</button></div>${looks}</div>`
  it('counts the buttons under the stage, and not the looks and the words after them', () => {
    const looks =
      '<div class="fw-panel" data-at="973,1083"><button>Moon</button></div><p class="lab-hint" data-at="1096,1172"></p>'
    expect(page(lander(looks))).toBe('wrap')
    /* with a control past where they could all fit, the stage alone has to: 807 is 754 below the
       levels, 13 too many, and 595 below what is said */
    expect(page(lander('<div class="more" data-at="973,1083"><button>More</button></div>'))).toBe(
      'said',
    )
  })
  it('and not what is under a stage and taller than it, as the Morph’s pads are', () => {
    expect(
      page(`<div class="room"><div class="go" data-at="53,89"><button>Play</button></div>
        <div class="lab-stage" data-at="102,486"></div>
        <div class="under" data-at="499,745"><button>Look</button></div>
        <div class="pads" data-at="801,1200"><button>Clear</button></div></div>`),
    ).toBe('lab-line')
  })
  it('finds a board that is not a stage by the square Tab stops on', () => {
    expect(
      page(`<div class="room"><div class="scores" data-at="53,300"></div>
        <div class="board" data-at="313,900"><button tabindex="0">a1</button></div></div>`),
    ).toBe('board')
  })
  it('finds one that is neither by its being the tallest row, as Yacht’s card is', () => {
    expect(
      page(`<div class="room"><div class="levels" data-at="53,89"></div>
        <div class="scores" data-at="102,199"></div><p class="said" data-at="212,240"></p>
        <div class="card" data-at="253,874"><button>Roll</button></div>
        <div class="fw-panel" data-at="923,1989"></div></div>`),
    ).toBe('said')
  })
  it('and shows the hand of cards the keys go to under the table that is taller', () => {
    expect(
      page(`<div class="room"><div class="levels" data-at="53,89"></div>
        <div class="scores" data-at="102,199"></div><p class="said" data-at="212,240"></p>
        <div class="table" data-at="253,740"></div>
        <div class="hand" data-at="753,900"><button tabindex="0">7♣</button></div></div>`),
    ).toBe('said')
  })
  it('never passes over the bar of a match, nor what a link brought', () => {
    for (const bar of ['match-bar', 'beat-banner'])
      expect(
        page(`<div class="room"><div class="levels" data-at="53,89"></div>
          <div class="${bar}" data-at="102,199"><button class="btn">Accept</button></div>
          <div class="scores" data-at="212,300"></div>
          <div class="board" data-at="313,1100"><button tabindex="0">a1</button></div></div>`),
      ).toBe(bar)
  })
  it('keeps the button that starts it where the stage still fits, and not a switch or a link', () => {
    const toy = (b: string) => `<div class="room"><div class="go" data-at="53,89">${b}</div>
      <div class="scores" data-at="102,199"></div>
      <div class="lab-stage" data-at="212,790"></div>
      <div class="pad" data-at="803,850"><button>Left</button></div></div>`
    expect(page(toy('<button class="btn">Start</button>'))).toBe('go')
    // 850 is 797 below that row and 748 below the scores: the pad fits only from the stage
    expect(page(toy('<button class="btn btn-ghost">Copy</button>'))).toBe('lab-stage')
    expect(page(toy('<button class="btn" aria-pressed="true">Fair</button>'))).toBe('lab-stage')
  })
  it('takes a toy that is only a stage as it is', () => {
    expect(page('<div class="lab-stage" data-at="53,540"></div>')).toBe('lab-line')
    // and not what is drawn inside it, where all of it does not fit with the line
    expect(
      page('<div class="lab-stage" data-at="53,840"><canvas data-at="60,100"></canvas></div>'),
    ).toBe('lab-stage')
  })
  it('goes to the line for a toy with neither, or one that has not been drawn', () => {
    expect(page('<div class="room"><button>Deal</button></div>')).toBe('lab-line')
    expect(page('')).toBe('lab-line')
  })
  /* a row that is not drawn says it is at 0, 0, which once the page has been brought down is on the
     screen, and above the toy: chosen, it would scroll nowhere */
  it('never chooses a row that is not drawn', () => {
    const toy = `<div class="room"><div class="gone" style="display: none" data-at="0,0"></div>
      <div class="scores" data-at="-168,46"></div>
      <div class="lab-stage" data-at="59,646"></div></div>`
    expect(page(toy, '-221,-181')).toBe('lab-stage')
  })
})
