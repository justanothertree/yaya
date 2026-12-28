// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hintsOf, nextUsable, rescueFocus } from './focusRescue'

describe('where the focus goes when its control is gone', () => {
  const still = (gone: string[]) => (x: string) => !gone.includes(x)
  it('goes forward to the next control still there', () => {
    // a hand of cards, the second played: the third takes the focus
    expect(nextUsable(['a', 'b', 'c', 'd'], 1, still(['b']))).toBe('c')
    // and past any others that went with it
    expect(nextUsable(['a', 'b', 'c', 'd'], 1, still(['b', 'c']))).toBe('d')
  })
  it('goes back when nothing after it is left', () => {
    expect(nextUsable(['a', 'b', 'c'], 2, still(['c']))).toBe('b')
    expect(nextUsable(['a', 'b', 'c'], 2, still(['b', 'c']))).toBe('a')
  })
  it('gives up when nothing is left, and copes with a control it never saw', () => {
    expect(nextUsable(['a', 'b'], 0, still(['a', 'b']))).toBeNull()
    // not in the list: from the start
    expect(nextUsable(['a', 'b'], -1, still([]))).toBe('a')
    expect(nextUsable([], 0, still([]))).toBeNull()
  })
  it('reads the hints a control gives, in the order written', () => {
    expect(hintsOf('.a:not(:disabled) || .b ||  .c ')).toEqual(['.a:not(:disabled)', '.b', '.c'])
    expect(hintsOf(null)).toEqual([])
    expect(hintsOf('  ')).toEqual([])
  })
})

/**
 * The watcher itself, on a page shaped like the Lab's: a toy alone, and a toy in a match, whose bar
 * comes first and is set aside (`data-focus-aside`) with its status line as the resting place
 * (`data-focus-rest`), as MatchBar draws them. A press is the focus on a control and then that
 * control disabled or removed, which is what a press that goes away does.
 */
describe('the watcher, alone and in a match', () => {
  let stop = () => {}
  afterEach(() => {
    stop()
    document.body.innerHTML = ''
  })
  const BAR = `<div class="match-bar" data-focus-aside>
    <p class="mc-line" tabindex="-1" data-focus-rest>Your move.</p>
    <button>Resign…</button><button>🔗 Copy link</button><button>← Back to playing alone</button>
    <input aria-label="Chat with Bo: your line">
  </div>`
  const toy = (html: string) => {
    stop()
    document.body.innerHTML = `<button>Elsewhere on the page</button><div class="lab-toy">${html}</div>`
    stop = rescueFocus(document.querySelector<HTMLElement>('.lab-toy')!)
  }
  const el = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('button, input, p')].find(
      (x) => (x.getAttribute('aria-label') ?? x.textContent) === name,
    )!
  const settle = () => new Promise((r) => setTimeout(r, 0))
  /** focus `name`, then take the listed controls away (disabled, or `removed`) as its press does */
  const pressed = async (name: string, disabled: string[], removed: string[] = []) => {
    el(name).focus()
    for (const d of disabled) (el(d) as HTMLButtonElement).disabled = true
    for (const r of removed) el(r).remove()
    await settle()
  }
  const at = () => {
    const a = document.activeElement as HTMLElement | null
    return !a || a === document.body ? 'the page' : (a.getAttribute('aria-label') ?? a.textContent)
  }

  it('alone, a press that goes away hands on forward, then back, as on 12 Nov', async () => {
    toy('<button>A</button><button>B</button><button>C</button>')
    await pressed('B', ['B'])
    expect(at()).toBe('C')
    await pressed('C', ['C'])
    expect(at()).toBe('A')
  })

  it('alone, with nothing left it waits on the page, and takes the first control that comes', async () => {
    toy('<button>Start</button><div class="later"></div>')
    await pressed('Start', [], ['Start'])
    expect(at()).toBe('the page')
    document.querySelector('.later')!.innerHTML = '<button>Again</button>'
    await settle()
    expect(at()).toBe('Again')
  })

  it('in a match, a move that leaves nothing on the board rests on the status line', async () => {
    toy(`${BAR}<button>A1</button><button>A2</button>`)
    await pressed('A2', ['A1', 'A2'])
    // not the chat's field (the bar's last control at 375), nor Back, nor the page
    expect(at()).toBe('Your move.')
  })

  it('in a match, a move that leaves something on the board goes to it, and never back into the bar', async () => {
    toy(`${BAR}<button>A1</button><button>A2</button><button>Wood</button>`)
    await pressed('A2', ['A1', 'A2'])
    expect(at()).toBe('Wood')
    // and back, past the bar: the last thing still usable before it on the board
    document.querySelector('.lab-toy')!.insertAdjacentHTML('beforeend', '<button>Shot</button>')
    ;(el('A1') as HTMLButtonElement).disabled = false
    await pressed('Shot', ['Shot', 'Wood'])
    expect(at()).toBe('A1')
  })

  it('in a match, a press in the bar still hands on in the bar, as before', async () => {
    toy(`${BAR}<button>A1</button>`)
    await pressed('Resign…', [], ['Resign…'])
    expect(at()).toBe('🔗 Copy link')
  })

  it('in a match, a hint that names nothing there rests on the line rather than the page', async () => {
    toy(`${BAR}<button data-focus-next=".gone">A1</button>`)
    await pressed('A1', ['A1'])
    expect(at()).toBe('Your move.')
  })

  it('a hint may still name anything, the bar included', async () => {
    toy(`${BAR}<button data-focus-next=".match-bar button">A1</button><button>Wood</button>`)
    await pressed('A1', ['A1'])
    expect(at()).toBe('Resign…')
  })

  /* Element.checkVisibility is Safari 17.4 and later; before it, every focus move inside a toy
     threw, and the rescue never moved anything (the Canvas and DOM toys play in those browsers) */
  it('in a browser without checkVisibility, still hands on', async () => {
    const proto = Element.prototype as { checkVisibility?: unknown }
    const had = Object.getOwnPropertyDescriptor(proto, 'checkVisibility')
    delete proto.checkVisibility
    try {
      toy('<button>A</button><button>B</button><button>C</button>')
      await pressed('B', ['B'])
      expect(at()).toBe('C')
      await pressed('C', [], ['C'])
      expect(at()).toBe('A')
    } finally {
      if (had) Object.defineProperty(proto, 'checkVisibility', had)
    }
  })

  /**
   * The turn coming back (Evan, 11 Dec): MatchBar marks its line `data-focus-back` while the board
   * is the viewer's to play. A rest the rescue made goes to the board's first usable control then;
   * one the person made, or a line with no mark, stays where it is.
   */
  describe('when the board is yours again', () => {
    const line = () => el('Your move.')
    /** the answer lands: the board usable again, and the line marked if it is your turn */
    const comesBack = async (yours = true) => {
      for (const b of ['A1', 'A2']) (el(b) as HTMLButtonElement).disabled = false
      if (yours) line().setAttribute('data-focus-back', '')
      await settle()
    }
    const rested = async () => {
      toy(`${BAR}<button>A1</button><button>A2</button>`)
      await pressed('A2', ['A1', 'A2'])
      expect(at()).toBe('Your move.')
    }

    it('a rest the rescue made goes to the first usable control on the board', async () => {
      await rested()
      await comesBack()
      // the board's first, not the bar's Resign… before it, nor A2, the control that went
      expect(at()).toBe('A1')
    })

    it('not while the line is unmarked: their turn, or a screen with no seat', async () => {
      await rested()
      await comesBack(false)
      expect(at()).toBe('Your move.')
    })

    it('never from where the person put it: the chat, the line again, or the page', async () => {
      await rested()
      el('Chat with Bo: your line').focus()
      await comesBack()
      expect(at()).toBe('Chat with Bo: your line')

      await rested()
      el('Chat with Bo: your line').focus()
      line().focus()
      await comesBack()
      expect(at()).toBe('Your move.')

      await rested()
      line().blur()
      await comesBack()
      expect(at()).toBe('the page')

      // a click on nothing puts the focus on the page with no focusin to say so; a click on the
      // line after it is the person's choice like any other
      await rested()
      line().blur()
      await settle()
      line().focus()
      await comesBack()
      expect(at()).toBe('Your move.')
    })

    it('not while the page has no focus, and then as soon as it has', async () => {
      await rested()
      // the window going away as Chromium does it (measured 11 Dec, headed): a focusout on the
      // line while it is still the active element, and the page without the focus
      const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
      line().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
      await settle()
      await comesBack()
      expect(at()).toBe('Your move.')
      away.mockRestore()
      window.dispatchEvent(new Event('focus'))
      expect(at()).toBe('A1')
    })
  })
})
