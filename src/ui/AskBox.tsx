import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { createPortal } from 'react-dom'
import type { Asking } from './ask'
import { answerText, askKey, fieldMax, scrimMeansNo } from './askRules'
import { useDialogContract } from './dialogContract'

/** One question on the screen — see useAsk in ask.tsx, which is the only thing that draws it. */
export function AskBox({ asking }: { asking: Asking }) {
  const { q, settle } = asking
  const words = 'label' in q ? q : null
  const [typed, setTyped] = useState(words?.value ?? '')
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const safe = useRef<HTMLButtonElement>(null)
  const press = useRef({ down: false, up: false })
  const id = useId()
  /**
   * ⚠️ INSIDE WHATEVER IS FULLSCREEN, WHICH IS WHY THIS IS NOT `Modal`. A fullscreen element is the
   * only thing the browser paints, so a dialog on <body> is there, holds the keyboard, and cannot
   * be seen — and Paint makes its own room fullscreen. Read once, as the question opens: if it
   * changes, the question is over (below).
   */
  const [host] = useState(() => document.fullscreenElement ?? document.body)

  /* ⚠️ A LAYOUT EFFECT, AND DECLARED BEFORE THE CONTRACT. The contract leaves focus alone when the
     content has already taken it, and a phone only brings its keyboard up for a focus that is
     still part of the tap — by the next effect it no longer is. */
  useLayoutEffect(() => {
    if (field.current) {
      field.current.focus()
      field.current.select()
    } else {
      /* a question that can lose something starts on the answer that loses nothing */
      safe.current?.focus()
    }
  }, [])
  useDialogContract(box, () => settle(null))

  /* Escape in fullscreen is the browser's key for leaving it, and the page is not reliably told
     about the press — so leaving is what is listened for. Going in counts too: either way the
     question is now drawn somewhere nobody can see. */
  useEffect(() => {
    const moved = () => settle(null)
    document.addEventListener('fullscreenchange', moved)
    return () => document.removeEventListener('fullscreenchange', moved)
  }, [settle])

  const onKey = (e: KeyboardEvent) => {
    const what = askKey(e)
    if (what === 'swallow') e.preventDefault()
    if (what !== 'pass') e.stopPropagation()
  }
  const outside = (e: MouseEvent) => e.target === e.currentTarget && e.button === 0

  const answer = words ? answerText(typed, !!words.mayBeEmpty) : ''
  const about = 'body' in q && q.body ? `${id}-body` : undefined
  const no = (
    <button
      type="button"
      ref={safe}
      className={words ? 'btn btn-ghost' : 'btn'}
      onClick={() => settle(null)}
    >
      {q.no ?? 'Cancel'}
    </button>
  )

  return createPortal(
    <div
      className="ask-scrim"
      /* ⚠️ A PORTAL IS STILL A CHILD OF WHERE IT WAS ASKED, AS FAR AS REACT IS CONCERNED. Drawn on
         the body, its presses still climb to the room's own parents — and in a canvas window one of
         those takes any press that is not on a control as "drag the canvas", and cancels it. A
         cancelled press never becomes a mouse press, so the two notes below saw nothing: the page
         behind slid about and the question stayed up. Nothing outside the box hears one now, the
         same as its keys. */
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        /* ⚠️ NOT THE SECOND HALF OF A DOUBLE CLICK. This covers the page the moment the first
           click has been answered, so the second lands on it — and somebody who double-clicks
           buttons saw a question flash and go, on a button that then appeared to do nothing. */
        press.current = { down: outside(e) && e.detail < 2, up: false }
      }}
      onMouseUp={(e) => {
        press.current.up = outside(e)
      }}
      onClick={(e) => {
        const { down, up } = press.current
        press.current = { down: false, up: false }
        if (e.target === e.currentTarget && scrimMeansNo(down, up)) settle(null)
      }}
    >
      <div
        ref={box}
        className="ask-box"
        role={words ? 'dialog' : 'alertdialog'}
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={about}
        tabIndex={-1}
        onKeyDown={onKey}
      >
        <h3 id={`${id}-title`}>{q.title}</h3>
        {'body' in q && q.body && <p id={`${id}-body`}>{q.body}</p>}
        {words ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (answer !== null) settle(answer)
            }}
          >
            <label htmlFor={`${id}-field`}>{words.label}</label>
            <input
              id={`${id}-field`}
              ref={field}
              type="text"
              value={typed}
              maxLength={fieldMax(words.max, words.value ?? '')}
              autoComplete="off"
              enterKeyHint="done"
              aria-describedby={words.hint ? `${id}-hint` : undefined}
              onChange={(e) => setTyped(e.target.value)}
            />
            {words.hint && (
              <p id={`${id}-hint`} className="muted">
                {words.hint}
              </p>
            )}
            <div className="ask-do">
              {no}
              <button type="submit" className="btn" disabled={answer === null}>
                {q.yes}
              </button>
            </div>
          </form>
        ) : (
          <div className="ask-do">
            {no}
            <button type="button" className="btn btn-ghost" onClick={() => settle('')}>
              {q.yes}
            </button>
          </div>
        )}
      </div>
    </div>,
    host,
  )
}
