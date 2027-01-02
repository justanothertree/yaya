import {
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { part } from '../rateSheet'
import { NO_SCORE, litTap, sayScore, scoreInk, scoreWord, tapScore, wholeScore } from './scoreWords'

const TAPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
/** where the slider's handle and the row's Tab stop wait while there is no score */
const MIDDLE = 50
/** half of the 44px a finger covers: a press this near the handle's middle was meant for it */
const REACH = 22
/** on the waiting handle, with a finger, a pen or a mouse's main button */
const onHandle = (e: PointerEvent<HTMLInputElement>): boolean => {
  const line = e.currentTarget.getBoundingClientRect()
  return e.button === 0 && Math.abs(e.clientX - (line.left + line.width / 2)) <= REACH
}

/**
 * The score: ten taps, a slider and a box for the exact number, and the number in words.
 *
 * ⚠️ NO SCORE IS NOT 0, AND A SLIDER ALWAYS HAS A VALUE. It sat at its left end, in 0's place, and a
 * screen reader was told "0". Unset, its handle is hollow and waits in the middle, so an arrow key
 * moves from there, and `aria-valuetext` says there is no score. Nothing is coloured until there is one.
 *
 * ⚠️ THE ROW IS A RADIO GROUP: one Tab stop, and the arrows move and choose. Ten buttons would be ten
 * presses of Tab between the title and the slider. It is a real one in every way but one: it stops at
 * each end, where a radio group goes round. A 10 that turned into a 1 is the worst slip there is here.
 */
export function RateScore({
  score,
  saved,
  onScore: tell,
}: {
  score: number | null
  /** the one this was filled from, which can change under a press */
  saved: number | null
  onScore: (score: number | null) => void
}) {
  const wordsId = useId()
  const row = useRef<HTMLDivElement | null>(null)
  /** a press that began on the waiting handle, and has not left the slider since */
  const held = useRef(false)
  /** a press is on the slider, and the score from before it, once it has changed that */
  const pressed = useRef(false)
  const before = useRef<{ score: number | null; saved: number | null } | null>(null)
  const letGo = () => {
    held.current = false
    pressed.current = false
    before.current = null
  }
  /* ⚠️ A NUMBER PUT IN UNDER THE CARET IS SELECTED, SO THE NEXT ONE TYPED REPLACES IT. The saved score can
     arrive while somebody who has just emptied the box is about to type: 72 went on the end of an 80,
     and that is 100. One they have typed themselves is left as it is. */
  const box = useRef<HTMLInputElement | null>(null)
  const given = useRef(score)
  const onScore = (to: number | null) => {
    given.current = to
    tell(to)
  }
  useLayoutEffect(() => {
    if (score !== given.current && document.activeElement === box.current) box.current?.select()
    given.current = score
  }, [score])
  const lit = litTap(score)
  const stop = lit ?? MIDDLE / 10
  const focusTap = (n: number) => (row.current?.children[n - 1] as HTMLElement | undefined)?.focus()

  const onKey = (e: KeyboardEvent, at: number) => {
    const to =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? Math.min(10, at + 1)
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? Math.max(1, at - 1)
          : e.key === 'Home'
            ? 1
            : e.key === 'End'
              ? 10
              : null
    if (to == null || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    onScore(tapScore(to))
    focusTap(to)
  }

  const ink = score == null ? null : scoreInk(score)
  const paint = (
    ink ? { '--rate-fill': ink.fill, '--rate-ink': ink.ink, '--rate-n': score! / 100 } : undefined
  ) as CSSProperties | undefined
  return (
    <div className="rate-score" style={paint}>
      <div
        ref={row}
        className="rate-row"
        role="radiogroup"
        aria-label="Score out of 10"
        aria-describedby={wordsId}
      >
        {TAPS.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            className="rate-tap"
            aria-checked={n === lit}
            aria-label={`${n} out of 10`}
            tabIndex={n === stop ? 0 : -1}
            onClick={() => onScore(tapScore(n))}
            onKeyDown={(e) => onKey(e, n)}
          >
            {n}
          </button>
        ))}
      </div>
      <input
        type="range"
        className={'rate-slide' + (score == null ? ' is-unset' : '')}
        min={0}
        max={100}
        value={score ?? MIDDLE}
        aria-label="Score out of 100"
        aria-valuetext={sayScore(score)}
        onChange={(e) => {
          if (pressed.current) before.current ??= { score, saved }
          onScore(Number(e.target.value))
        }}
        /* a press on the waiting handle moves nothing, so the browser reports no change. The pointer
           and not a click: Chrome sends no click for a finger on a slider.
           ⚠️ A WHOLE PRESS, AND ON THE HANDLE. Any pointer let go over the slider was taken for one: a
           right-click, words selected and let go here, a tap on a number slid off to cancel it. Each
           gave a 50 nobody chose, and Save wrote it. */
        onPointerDown={(e) => {
          letGo()
          pressed.current = true
          held.current = onHandle(e)
        }}
        /* ⚠️ "CANCEL" IS THE BROWSER TAKING THE PRESS FOR A SCROLL. It moves the handle to where a thumb
           lands before it knows, so scrolling the sheet from on top of the slider gave a score nobody
           chose, out of sight by then, and Save wrote it. What goes back is what the form would say by now
           with no press at all: another score can have landed under it. */
        onPointerCancel={() => {
          const was = before.current
          if (was) onScore(part(was.saved, was.score, saved))
          letGo()
        }}
        onPointerLeave={letGo}
        onPointerUp={(e) => {
          if (held.current && score == null) onScore(Number(e.currentTarget.value))
          letGo()
        }}
      />
      <div className="rate-said">
        <input
          ref={box}
          type="number"
          className="rate-box"
          min={0}
          max={100}
          value={score ?? ''}
          placeholder="–"
          aria-label="Score out of 100"
          aria-describedby={wordsId}
          onChange={(e) =>
            onScore(e.target.value === '' ? null : wholeScore(Number(e.target.value)))
          }
        />
        {/* ⚠️ RIGHT UNDER A ROW THAT GOES TO 10, and an 8 typed here is 8 out of 100, "really bad". The
            box's own name says it to a screen reader */}
        <span className="rate-of" aria-hidden>
          / 100
        </span>
        <span id={wordsId} className={'rate-word' + (score == null ? ' is-unset' : '')}>
          {score == null ? NO_SCORE : scoreWord(score)}
        </span>
        {score != null && (
          <button
            type="button"
            className="btn btn-ghost rate-clear"
            /* ⚠️ one short word on it: with two, "really good" put it on a second line on a phone, and
               the sheet moved under the finger on the slider */
            aria-label="Clear score"
            onClick={() => {
              onScore(null)
              /* this button is about to go, and would take the focus with it */
              focusTap(MIDDLE / 10)
            }}
          >
            Clear
          </button>
        )}
      </div>
    </div>
  )
}
