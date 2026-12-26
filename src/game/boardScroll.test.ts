import { describe, expect, it } from 'vitest'
import { boardScrollTarget, NAV_GAP, PREVIEWS_PEEK, pxOr, type BoardView } from './boardScroll'
import managerSrc from './manager.tsx?raw'

/**
 * Where the page ends up when the board takes the keyboard.
 *
 * ⚠️ ASKED OF THE WINDOW AFTERWARDS, NEVER OF THE SUM. Nothing here works out what the answer
 * should be. Each case moves the page to whatever the function said and then looks at where
 * things are: is the status row below the nav, is the board's bottom above the window's. The
 * only arithmetic shared with the code is what scrolling is — everything on the page moves up by
 * as far as the page went down — and the first test holds that against a measurement.
 */

/** the window once the page is at `to` */
function look(v: BoardView, to: number) {
  const moved = to - v.scrollY
  const after: BoardView = {
    ...v,
    scrollY: to,
    statusTop: v.statusTop - moved,
    boardTop: v.boardTop - moved,
    previewsTop: v.previewsTop == null ? v.previewsTop : v.previewsTop - moved,
  }
  return {
    moved,
    after,
    statusTop: after.statusTop,
    boardTop: after.boardTop,
    boardBottom: after.boardTop + after.boardH,
    previewsTop: after.previewsTop ?? null,
    /** the lowest line anything may reach: the window's bottom, less a phone's bar */
    floor: v.viewportH - (v.bottomH ?? 0),
  }
}
/** the window once the page has gone where the function sent it, or stayed */
function settle(v: BoardView) {
  const to = boardScrollTarget(v)
  return { to, ...look(v, to ?? v.scrollY) }
}

/** a rect's worth of rounding */
const EPS = 1e-6

/**
 * Measured on main in the Browser pane, 24 Dec 2026, 1280×620: nav 59, status row at 209, board
 * at 257 and 608 high, page at the top. Space on the toolbar's Play took the page to 245, the
 * row to −36 and the board's top to 12.
 */
const SHORT: BoardView = {
  scrollY: 0,
  viewportH: 620,
  navH: 59,
  statusTop: 209,
  boardTop: 257,
  boardH: 608,
}

describe('the short window that was reported', () => {
  it('leaves the status row and the top of the board below the nav, where 245 did not', () => {
    /* the look, taken at the old answer, sees what the pane saw */
    const old = look(SHORT, 245)
    expect(old.statusTop).toBe(-36)
    expect(old.boardTop).toBe(12)

    const s = settle(SHORT)
    expect(s.to).not.toBe(245)
    expect(s.statusTop).toBeGreaterThanOrEqual(SHORT.navH)
    expect(s.boardTop).toBeGreaterThanOrEqual(SHORT.navH)
  })

  it('cuts the bottom instead, and by no more than the window is short', () => {
    const s = settle(SHORT)
    /* 656 of row and board, 561 of window under the nav */
    const short = SHORT.boardTop + SHORT.boardH - SHORT.statusTop - (SHORT.viewportH - SHORT.navH)
    expect(short).toBe(95)
    expect(s.boardBottom - s.floor).toBeCloseTo(short, 6)
  })

  it('the same page in a window tall enough shows all of it, and goes no further', () => {
    const s = settle({ ...SHORT, viewportH: 800 })
    expect(s.to).not.toBe(null)
    expect(s.statusTop).toBeGreaterThanOrEqual(SHORT.navH)
    expect(s.boardBottom).toBeCloseTo(800, 6)
  })

  it('and where it is all on screen already, the page stays put', () => {
    expect(boardScrollTarget({ ...SHORT, viewportH: 900 })).toBe(null)
    /* and from a little way down, where there is somewhere to be pulled back to */
    const down100 = { ...SHORT, viewportH: 900, scrollY: 100, statusTop: 109, boardTop: 157 }
    expect(boardScrollTarget(down100)).toBe(null)
  })
})

/**
 * Every window from 480 to 1200 high, four boards, three places the game can sit on the page, a
 * desktop (nav 59, nothing at the bottom) and a phone (nav 54, a 64px bar), from the top of the
 * page to well past the board.
 *
 * Built from where things are on the PAGE, so the same layout is seen from every scroll
 * position, the way a person would find it.
 */
const ROW_TO_BOARD = 48 // 257 − 209, from the measurement above
type Scene = BoardView & { rowOnPage: number }
function* scenes(): Generator<Scene> {
  for (const [navH, bottomH] of [
    [59, 0],
    [54, 64],
  ])
    for (const boardH of [320, 448, 608, 720])
      for (const rowOnPage of [120, 209, 420])
        for (let viewportH = 480; viewportH <= 1200; viewportH += 20)
          for (let scrollY = 0; scrollY <= rowOnPage + boardH + 300; scrollY += 37)
            yield {
              rowOnPage,
              scrollY,
              viewportH,
              navH,
              bottomH,
              statusTop: rowOnPage - scrollY,
              boardTop: rowOnPage + ROW_TO_BOARD - scrollY,
              boardH,
            }
}
const name = (v: Scene) =>
  `nav ${v.navH} bar ${v.bottomH} board ${v.boardH} row@${v.rowOnPage} window ${v.viewportH} scrolled ${v.scrollY}`
/** the row and the board, top to bottom */
const tall = (v: BoardView) => v.boardTop + v.boardH - v.statusTop
/** the window between the nav and the floor */
const room = (v: BoardView) => v.viewportH - (v.bottomH ?? 0) - v.navH
const fits = (v: BoardView) => tall(v) <= room(v)

/**
 * The scenes a rule does not hold for, by name, and how many it was asked of. `rule` answers
 * null for a scene it has nothing to say about.
 */
function sweep(rule: (v: Scene, s: ReturnType<typeof settle>) => boolean | null) {
  const broken: string[] = []
  let asked = 0
  for (const v of scenes()) {
    const ok = rule(v, settle(v))
    if (ok === null) continue
    asked++
    if (!ok) broken.push(name(v))
  }
  return { asked, broken: broken.slice(0, 5), brokenCount: broken.length }
}

describe('at every window height, board size and scroll position', () => {
  it('the status row is never left under the nav', () => {
    const r = sweep((v, s) => s.statusTop >= v.navH - EPS)
    expect(r.asked).toBeGreaterThan(20000)
    expect(r.broken).toEqual([])
  })

  it('when the row and the board fit, both end up on screen', () => {
    const r = sweep((v, s) =>
      fits(v) ? s.statusTop >= v.navH - EPS && s.boardBottom <= s.floor + EPS : null,
    )
    expect(r.asked).toBeGreaterThan(5000)
    expect(r.broken).toEqual([])
  })

  it('when they do not fit, the row sits right under the nav: the top wins', () => {
    /* right under it, so the bottom is cut by the least it can be */
    const r = sweep((v, s) => (fits(v) ? null : Math.abs(s.statusTop - v.navH) < EPS))
    expect(r.asked).toBeGreaterThan(5000)
    expect(r.broken).toEqual([])
  })

  it('a page already showing both does not move', () => {
    const r = sweep((v, s) => {
      const shown = v.statusTop >= v.navH && v.boardTop + v.boardH <= s.floor
      return shown ? s.to === null : null
    })
    expect(r.asked).toBeGreaterThan(1000)
    expect(r.broken).toEqual([])
  })

  it('going down for the bottom of the board, it stops as soon as that is on screen', () => {
    const r = sweep((v, s) => {
      if (!(s.moved > 0)) return null
      /* the bottom was cut, and now it is just on; or the row reached the nav first */
      const wasCut = v.boardTop + v.boardH > s.floor
      const bottomJustOn = Math.abs(s.boardBottom - s.floor) < EPS
      const rowAtNav = s.boardBottom > s.floor && s.statusTop - v.navH <= NAV_GAP + EPS
      return wasCut && (bottomJustOn || rowAtNav)
    })
    expect(r.asked).toBeGreaterThan(1000)
    expect(r.broken).toEqual([])
  })

  it('coming back up for the row, it stops just clear of the nav', () => {
    const r = sweep((v, s) => {
      if (!(s.moved < 0)) return null
      const wasHidden = v.statusTop < v.navH
      return wasHidden && s.statusTop - v.navH <= NAV_GAP + EPS
    })
    expect(r.asked).toBeGreaterThan(5000)
    expect(r.broken).toEqual([])
  })

  it('asked again where it stopped, it stays', () => {
    const r = sweep((_v, s) => boardScrollTarget(s.after) === null)
    expect(r.asked).toBeGreaterThan(20000)
    expect(r.broken).toEqual([])
  })

  it('a bar over the bottom of the window is the bottom', () => {
    const r = sweep((v, s) => {
      if (!v.bottomH || !fits(v) || v.statusTop < v.navH) return null
      /* only the scenes where the board's bottom is behind the bar and nowhere else */
      const bottom = v.boardTop + v.boardH
      if (!(bottom > v.viewportH - v.bottomH && bottom <= v.viewportH)) return null
      return s.to !== null && s.boardBottom <= v.viewportH - v.bottomH + EPS
    })
    expect(r.asked).toBeGreaterThan(50)
    expect(r.broken).toEqual([])
  })
})

describe('the versus previews card', () => {
  /**
   * A tall window with the row and the board on screen, and the card somewhere on the page.
   * Part-way down the page, so a pull back up would show as one.
   */
  const base: BoardView = {
    scrollY: 300,
    viewportH: 900,
    navH: 59,
    statusTop: 209,
    boardTop: 257,
    boardH: 448,
  }

  it('is brought onto the screen when the row can spare the room', () => {
    const s = settle({ ...base, previewsTop: 880 })
    expect(s.to).not.toBe(null)
    /* a good part of the card above the bottom edge, and nothing lost for it */
    expect(s.floor - (s.previewsTop as number)).toBeGreaterThanOrEqual(PREVIEWS_PEEK - EPS)
    expect(s.statusTop).toBeGreaterThanOrEqual(base.navH)
    expect(s.boardBottom).toBeLessThanOrEqual(s.floor)
  })

  it('asks for nothing when it is already showing, beside the board or under it', () => {
    expect(boardScrollTarget({ ...base, previewsTop: 209 })).toBe(null)
    expect(boardScrollTarget({ ...base, previewsTop: 900 - PREVIEWS_PEEK })).toBe(null)
  })

  it('never costs the status row or the board, however far down the card is', () => {
    const broken: string[] = []
    let short = 0
    for (let viewportH = 480; viewportH <= 1200; viewportH += 40)
      for (let scrollY = 0; scrollY <= 900; scrollY += 75)
        for (const cardOnPage of [300, 700, 1100, 2000, 5000]) {
          const v: BoardView = {
            ...base,
            viewportH,
            scrollY,
            statusTop: base.statusTop - scrollY,
            boardTop: base.boardTop - scrollY,
            previewsTop: cardOnPage - scrollY,
          }
          const s = settle(v)
          const rowClear = s.statusTop >= v.navH - EPS
          const boardOn = !fits(v) || s.boardBottom <= s.floor + EPS
          /* and if the card did not make it, that is because the row is as high as it goes */
          const cardShort = s.floor - (s.previewsTop as number) < PREVIEWS_PEEK - EPS
          if (cardShort) short++
          const rowAtNav = s.statusTop - v.navH <= NAV_GAP + EPS
          const stays = boardScrollTarget(s.after) === null
          if (!(rowClear && boardOn && (!cardShort || rowAtNav) && stays))
            broken.push(`window ${viewportH} scrolled ${scrollY} card@${cardOnPage}`)
        }
    /* some of these cards really are out of reach, or the "if" above was never asked */
    expect(short).toBeGreaterThan(20)
    expect(broken.slice(0, 5)).toEqual([])
  })
})

describe('the top of the page', () => {
  /* a row the nav covers with the page as far up as it goes: there is nowhere to take it */
  const stuck: BoardView = {
    scrollY: 0,
    viewportH: 900,
    navH: 59,
    statusTop: 40,
    boardTop: 88,
    boardH: 448,
  }

  it('is as far up as it asks to go', () => {
    expect(boardScrollTarget(stuck)).toBe(null)
    /* the same page five pixels down: back to the top, not past it */
    expect(boardScrollTarget({ ...stuck, scrollY: 5, statusTop: 35, boardTop: 83 })).toBe(0)
  })
})

describe('a board that is not on the page', () => {
  it('moves nothing: hidden, it measures as zero at the corner', () => {
    expect(
      boardScrollTarget({
        scrollY: 400,
        viewportH: 620,
        navH: 59,
        statusTop: -191,
        boardTop: 0,
        boardH: 0,
        previewsTop: 900,
      }),
    ).toBe(null)
  })
})

describe('every place the game takes focus for itself', () => {
  /* ⚠️ READ, NOT RUN: nothing can render manager.tsx. A bare `focus()` on the board anywhere in
     it hands the scroll back to the browser, which is the bug whatever the rule above says. */
  const calls = [
    ...managerSrc.matchAll(/\bcanvas(?:Ref\.current)?\??\.focus(?:\?\.)?\([^)]*\)/g),
  ].map((m) => m[0])

  it('tells the browser not to scroll', () => {
    /* the one that then asks the rule, the one on arrival, and the one as a round starts */
    expect(calls.length).toBeGreaterThanOrEqual(3)
    expect(calls.filter((c) => !/\{\s*preventScroll:\s*true\s*\}/.test(c))).toEqual([])
  })
})

describe('pxOr', () => {
  it('reads a length the way a custom property hands it over', () => {
    expect(pxOr('59px', 54)).toBe(59)
    expect(pxOr(' 59px', 54)).toBe(59)
    expect(pxOr('58.5px', 54)).toBe(58.5)
  })

  it('takes 0px as nothing there, not as missing', () => {
    expect(pxOr('0px', 64)).toBe(0)
  })

  it('falls back when it is not a length', () => {
    expect(pxOr('', 54)).toBe(54)
    expect(pxOr(null, 54)).toBe(54)
    expect(pxOr(undefined, 54)).toBe(54)
    expect(pxOr('calc(54px + 1px)', 54)).toBe(54)
  })

  it('or is not one a bar can be', () => {
    expect(pxOr('-3px', 54)).toBe(54)
    expect(pxOr('Infinity', 54)).toBe(54)
  })
})
