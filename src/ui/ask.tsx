import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AskBox } from './AskBox'
import { focusIsLoose } from './dialogContract'

/**
 * The site's own `confirm` and `prompt`: a question a handler can wait for.
 *
 *     const ask = useAsk()
 *     if (!(await ask.confirm({ title: 'Clear the whole picture?', yes: 'Clear it' }))) return
 *     …and `{ask.dialog}` once, anywhere in what the component returns.
 *
 * ⚠️ WHY NOT THE BROWSER'S OWN. Its buttons say OK and Cancel whatever the question is, its layout
 * and its words belong to the browser, some browsers stop showing it after the second one, and it
 * freezes the page while it is up — a friend's strokes, the call, the music.
 *
 * ⚠️ THAT LAST ONE CUTS BOTH WAYS, AND IT IS THE WHOLE RISK OF USING THIS. A native question stops
 * everything, so whatever the handler had read before it asked was still true when it was answered.
 * Here the page goes on: by the time the promise settles the drawing may have more in it, the
 * layers may have moved and the room may have changed hands. So a handler reads what it acts on
 * AFTER the await, from a ref, and checks that the question it asked is still about the same thing.
 *
 * ⚠️ EVERY QUESTION IS ANSWERED, whatever becomes of it. Escape, the second button, a press on the
 * page behind, leaving fullscreen, another question being asked and the component going away all
 * say no. A promise nobody settles is a handler that never finishes, with nothing to show for it.
 */

type Asked = {
  title: string
  /** what the button that does it says — the thing it does, not "OK" */
  yes: string
  /** what the button that leaves everything alone says */
  no?: string
  /**
   * Where the keyboard goes after a yes that deletes the very button the question was asked from:
   * a picture's ✕ goes with its row. Everywhere else focus returns to the opener by itself.
   */
  backTo?: () => HTMLElement | null
}
export type ConfirmAsk = Asked & { body?: string }
export type TextAsk = Asked & {
  /** the word over the field */
  label: string
  /** what it starts out saying, selected, so typing replaces it and Enter keeps it */
  value?: string
  hint?: string
  max?: number
  /** an empty answer is an answer: `''`, where Cancel is null */
  mayBeEmpty?: boolean
}

export type Asking = {
  id: number
  q: ConfirmAsk | TextAsk
  /** the answer: words, `''` for a plain yes, or null for no. Only the first one counts. */
  settle: (answer: string | null) => void
}

export function useAsk(): {
  confirm: (q: ConfirmAsk) => Promise<boolean>
  text: (q: TextAsk) => Promise<string | null>
  /** a question is up, for a room whose own keys have to stand down while it is */
  open: boolean
  dialog: ReactNode
} {
  const [asking, setAsking] = useState<Asking | null>(null)
  const waiting = useRef<Asking['settle'] | null>(null)
  const count = useRef(0)
  const here = useRef(true)

  const put = useCallback(
    (q: Asking['q']) =>
      new Promise<string | null>((resolve) => {
        /* a handler that outlived its room can still ask, and there is nowhere left to ask it */
        if (!here.current) return resolve(null)
        /* one at a time: a second question is a no to the first */
        waiting.current?.(null)
        const settle: Asking['settle'] = (answer) => {
          if (waiting.current !== settle) return
          waiting.current = null
          setAsking(null)
          resolve(answer)
          if (answer === null || !q.backTo) return
          /* ⚠️ A MOMENT LATER, because nothing has been deleted yet. The dialog closing hands focus
             back to its opener, then the handler waiting on this carries on and takes the opener
             off the page, and only then is the focus loose. */
          window.setTimeout(() => {
            if (focusIsLoose(document.activeElement, document.body, false)) q.backTo?.()?.focus()
          }, 0)
        }
        waiting.current = settle
        setAsking({ id: ++count.current, q, settle })
      }),
    [],
  )

  /* ⚠️ HERE AND NOT IN THE BOX. React mounts everything twice in development, and a box that said
     no as it went away would answer every question no the moment it opened. This one belongs to
     the component that asks: by the time its cleanup matters, nobody is left to answer. */
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      waiting.current?.(null)
    }
  }, [])

  const confirm = useCallback((q: ConfirmAsk) => put(q).then((a) => a !== null), [put])
  const text = useCallback((q: TextAsk) => put(q), [put])
  /* keyed, so a question asked over another one mounts fresh and takes the focus for itself */
  const dialog = asking && <AskBox key={asking.id} asking={asking} />
  return { confirm, text, open: asking !== null, dialog }
}
