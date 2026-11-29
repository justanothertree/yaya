import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { PENDING, SLOT, type BusButton } from './busWords'
import { busNow, type BusModel } from './busNow'
import { Token } from './Token'

/**
 * The party tour in the strip (useBus drives it, busWords.ts says every word of it): who is on the
 * bus, what is happening now and what you can do, and the three faces of a roll.
 *
 * Wide, it is a block under the strip's header: the heading, the riders in turn order, the phase
 * line with one to three buttons, and the faces. On a phone it is one row under the summary,
 * outside the fold, like the follow row: the phase line and at most two buttons — Hop off lives in
 * the open list beside Call chat, and the riders are the chips'.
 *
 * And BusLine, the same tour in one line above the toy, for somebody scrolled down to the stage.
 */

/**
 * ⚠️ A BUS BUTTON THAT GOES HANDS THE FOCUS TO THE BUS, NEVER TO THE CONTROL BESIDE IT. The strip's
 * focus rescue (focusRescue.ts) moves a lost focus forward by default, and forward from a bus
 * button is Hop off, a Follow or a Go: a face picked left the focus on "Go to Life, where Bo is",
 * Not this one on Hop off, Go now on the count's Stay here, and a Stay here that vanished at the
 * hop on Hop off — each a second Enter away from undoing what was just done, or from leaving the
 * bus. The phase line says what changed; after Close there is none, and Start is what is left.
 */
export const FOCUS_NEXT = '.lab-bus-say || .lab-bus-start'

/** a button's words, or "Rolling…" / "Going…" while its request is in flight (at most 3 s) */
function labelOf(b: BusButton, pending: BusModel['pending']) {
  if (pending === 'roll' && SLOT[b.act] === 'roll') return PENDING.roll
  if (pending === 'go' && b.act === 'go') return PENDING.ready
  return b.label
}

export function BusPanel({
  model,
  act,
  wide,
  sayRef,
  firstFaceRef,
}: {
  model: BusModel | null
  act: (b: BusButton) => void
  wide: boolean
  sayRef: RefObject<HTMLParagraphElement | null>
  firstFaceRef: RefObject<HTMLButtonElement | null>
}) {
  const headId = useId()
  if (!model || model.closed) return null
  const { line, faces, riders, count, pending } = model
  /* the faces are cards of their own */
  const own = line.buttons.filter((b) => b.act !== 'face')
  const buttons = wide
    ? /* the way off is always on screen for a rider, wherever the line is */
      model.riding && !own.some((b) => b.act === 'off')
      ? [...own, { act: 'off' as const, label: 'Hop off' }]
      : own
    : own.filter((b) => b.act !== 'off').slice(0, 2)
  const say = (
    <p className="lab-bus-say" tabIndex={-1} ref={sayRef}>
      {wide ? line.text : model.row}
    </p>
  )
  const now = (
    <div className="lab-bus-now">
      {count !== null && (
        /* the 3-2-1 is for the eyes: the departure is said once, in words, to the status */
        <span className="lab-bus-count" key={count} aria-hidden>
          {count}
        </span>
      )}
      {say}
      {buttons.length > 0 && (
        <span className="lab-bus-acts">
          {buttons.map((b) => (
            <button
              key={SLOT[b.act]}
              className="btn btn-ghost lab-bus-btn"
              data-focus-next={FOCUS_NEXT}
              onClick={() => act(b)}
            >
              {labelOf(b, pending)}
            </button>
          ))}
        </span>
      )}
    </div>
  )
  const cards = faces && (
    <ul className="lab-bus-faces" key={faces.map((f) => f.toy).join(',')}>
      {faces.map((f, i) => (
        <li key={f.toy}>
          {f.press ? (
            <button
              className="btn btn-ghost lab-bus-face"
              ref={i === 0 ? firstFaceRef : undefined}
              data-focus-next={FOCUS_NEXT}
              onClick={() => act(f.press!)}
            >
              <b className="lab-bus-face-name">{f.press.label}</b>
              <span className="lab-bus-face-kind">{f.kind}</span>
              {f.star && <span className="lab-bus-face-kind">{f.star}</span>}
            </button>
          ) : (
            <div className="lab-bus-face">
              <b className="lab-bus-face-name">{f.name}</b>
              <span className="lab-bus-face-kind">{f.kind}</span>
              {f.star && <span className="lab-bus-face-kind">{f.star}</span>}
            </div>
          )}
        </li>
      ))}
    </ul>
  )

  if (!wide)
    return (
      <div className="lab-bus is-phone" role="group" aria-label="Party tour">
        {now}
        {cards}
      </div>
    )
  return (
    <div className="lab-bus" role="group" aria-labelledby={headId}>
      <h4 className="fw-h lab-bus-head" id={headId}>
        {model.heading}
      </h4>
      {riders.length > 0 && (
        <ol className="lab-bus-riders" aria-label="Riders, in turn order">
          {riders.map((r) => (
            <li key={r.id} className={`lab-bus-rider${r.note ? ' is-off' : ''}`}>
              <Token id={r.id} name={r.name} place={r.place} speaking={false} me={r.me} />
              <span
                className="lab-bus-rider-name"
                style={{ ['--len' as string]: (r.me ? 'You' : r.name).length }}
              >
                {r.me ? 'You' : r.name}
              </span>
              {r.stars && (
                <span className="lab-bus-stars">
                  <span aria-hidden>{r.stars}</span>
                  <span className="sr-only">, {r.starsSr}</span>
                </span>
              )}
              {r.rolls && (
                <span className="lab-bus-rolls">
                  <span aria-hidden>{r.rolls}</span>
                  <span className="sr-only">{r.rollsSr}</span>
                </span>
              )}
              {r.note && <span className="lab-bus-note">{r.note}</span>}
              {r.lead && <span aria-hidden>👑</span>}
            </li>
          ))}
        </ol>
      )}
      {now}
      {cards}
    </div>
  )
}

/**
 * The line above the toy: a direct child of the Lab, just before its `.lab-line`, at every width —
 * what the bus wants of you now, always led by 🚌 and with at most one button (busWords's
 * busLine), so somebody scrolled down to the stage, on a phone two screens below the strip, can
 * still say Take me there, Stay here or Come too, and the guide can roll.
 *
 * ⚠️ IT READS busNow AND NOTHING ELSE, SO THE LAB ROUND IT NEVER RE-RENDERS. It sits between a
 * 133-button picker and a toy that may be drawing every frame, and the bus changes on every second
 * of a countdown: handed down as a prop, or read from a store GpuLab subscribed to, each of those
 * seconds would render the whole picker. Subscribed here, a tick renders this line and no more.
 * ⚠️ NOT A LIVE REGION: what it says is said to the strip's status region, once (useBus).
 *
 * It stays in view while it asks something with a clock (busWords's pins): sticky, so it keeps its
 * place in the page and floats under the nav only once that place has scrolled above the screen —
 * the phone player at the stage, for whom the line exists. Measured on 26 Nov at 375, the line in
 * its place was 108 px above the screen with the stage filling it.
 */
export function BusLine() {
  const now = useSyncExternalStore(busNow.subscribe, busNow.get, busNow.get)
  const line = now.model?.above ?? null
  const pending = now.model?.pending ?? null
  const textId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  /* ⚠️ A BUTTON THAT GOES HANDS THE FOCUS ON, as the strip's do. Take me there turns into Stay here
     and back on the same element (SLOT), so those keep it; but the hop takes the button away, and
     the end of the landing turns Come too into Catch up — and a focus left on a removed button
     falls to the top of the page. Whether this line held it is read as the render begins, while
     the old button is still there; afterwards it goes to the line's new button, or else to the
     Lab's own line beneath, which says what the toy on screen is — never to the strip two screens
     up, and never scrolled. */
  const heldRef = useRef(false)
  heldRef.current = !!wrapRef.current?.contains(document.activeElement)
  useLayoutEffect(() => {
    if (!heldRef.current) return
    heldRef.current = false
    const f = document.activeElement
    if (f && f !== document.body) return
    const next =
      wrapRef.current?.querySelector<HTMLElement>('button') ??
      document.querySelector<HTMLElement>('.lab-line')
    next?.focus({ preventScroll: true })
  })
  /* ⚠️ WHILE IT FLOATS, THE PAGE KNOWS HOW TALL IT IS (lab.css's scroll-padding-top): a control
     the keyboard scrolls into view would otherwise come to rest under it (WCAG 2.4.11) */
  const pin = !!line?.pin
  useEffect(() => {
    const el = wrapRef.current
    if (!pin || !el) return
    const root = document.documentElement
    const ro = new ResizeObserver(() =>
      root.style.setProperty('--bus-pin-h', `${Math.round(el.getBoundingClientRect().height)}px`),
    )
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--bus-pin-h')
    }
  }, [pin])
  if (!line) return null
  const b = line.buttons[0]
  return (
    <div className={`lab-bus-line${pin ? ' is-pinned' : ''}`} ref={wrapRef}>
      <span className="lab-bus-line-say" id={textId}>
        {line.text}
      </span>
      {b && (
        /* named by its words and described by the line, so "Take me there" says where */
        <button
          key={SLOT[b.act]}
          className="btn btn-ghost lab-bus-line-btn"
          aria-describedby={textId}
          onClick={() => busNow.act(b)}
        >
          {labelOf(b, pending)}
        </button>
      )}
    </div>
  )
}
