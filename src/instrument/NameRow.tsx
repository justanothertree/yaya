import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { MAX_NAME } from '../audio/songFile'
import { nameCap } from '../circuit/chatSongs'
import { InCanvasWindow } from '../circuit/ui/canvasContext'
import { handsAreElsewhere } from './keyOwner'

/** a key that belongs to a word half picked in an IME. Safari ends the word before it sends the key
    that ended it, so there only the old keyCode still says so (documented, not run here) */
const composing = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229

/**
 * A button that asks for a name in the page, under its own row, before it does its work: ⬇ Keep
 * this song and 🎵 Put it on my profile.
 *
 * ⚠️ IT WAS window.prompt FOR BOTH, and that was the browser's own grey box over the room. It stops
 * the page's clock, so every note had to be let go of first and the song's parts fell silent until
 * it was answered (Gemini's playtest, 22 Dec 2026, asked for the profile's to match Keep's; both
 * were the same prompt). Nothing stops here, and the song plays on while you type.
 *
 * ⚠️ AND SO THE SONG CAN CHANGE WHILE IT IS OPEN. What is saved is the song at Save, not the one
 * there when the box opened. A name that is only offered follows the song; one that has been typed
 * is left alone, whatever changes behind it. Only 🎵 offers one: ⬇ opens empty, as it always has.
 *
 * ⚠️ NOTHING IN THE BOX GOES `disabled` WHILE IT SAVES, only aria-disabled. A disabled button drops
 * the focus on the page, so a save that was refused had to go and fetch it, from whatever the hands
 * had moved on to: the notes being played on the computer keyboard went into the name.
 */
export function NameRow({
  children,
  className = 'btn btn-ghost',
  title,
  label,
  offered = '',
  disabled,
  busy = false,
  busyWords = '',
  onOpen,
  onSave,
  beside,
  about = '',
}: {
  /** what the button that opens it says */
  children: ReactNode
  className?: string
  title: string
  /** the box's own name, said in full: two of these can be on screen at once */
  label: string
  /** the name it opens with, already selected so typing replaces it */
  offered?: string
  /** there is nothing to save yet */
  disabled: boolean
  busy?: boolean
  /** what Save says while it is busy */
  busyWords?: string
  onOpen?: () => void
  /** save it under this name. The box closes on true, and stays with the name in it on anything
      else; a sentence is why it was refused, and is said under the box */
  onSave: (name: string) => boolean | string | Promise<boolean | string>
  /** what else is in the button's row */
  beside?: ReactNode
  /** what a refusal is about, in any words. The sentence under the box goes when this changes: told
      the library is full, somebody makes room, and it must not go on telling them to */
  about?: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [why, setWhy] = useState('')
  const { paneId } = useContext(InCanvasWindow)
  const id = useId()
  const opener = useRef<HTMLButtonElement | null>(null)
  const form = useRef<HTMLDivElement | null>(null)
  const field = useRef<HTMLInputElement | null>(null)

  /* compared with what they were rather than counted, so a remount cannot run either twice */
  const [was, setWas] = useState({ offered, about })
  if (was.offered !== offered || was.about !== about) {
    setWas({ offered, about })
    if (draft === nameCap(was.offered)) setDraft(nameCap(offered))
    if (was.about !== about) setWhy('')
  }

  /** the focus was in the box as it closed, so it goes back to the button and not to nowhere */
  const back = useRef(false)
  /** a key held from before the box had the focus, still repeating into it */
  const heldOver = useRef(false)
  const close = () => {
    back.current = !!form.current?.contains(document.activeElement)
    setOpen(false)
  }
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open === wasOpen.current) return
    wasOpen.current = open
    if (open) {
      heldOver.current = true
      field.current?.focus()
      field.current?.select()
      return
    }
    /* ⚠️ AND NOT IF THE HANDS ARE IN ANOTHER WINDOW ON THE CANVAS, the rule a panel closing keeps
       (Panel.tsx). A stroke in Paint leaves the focus here, and taking it back as a save lands
       would give this room the next Ctrl+Z, which is meant for the stroke */
    if (back.current && !handsAreElsewhere(paneId ?? null))
      opener.current?.focus({ preventScroll: true })
    back.current = false
  }, [open, paneId])

  const cannot = !draft.trim() || disabled || busy
  const save = async () => {
    if (cannot) return
    setWhy('')
    const answer = await onSave(draft.trim())
    if (answer === true) return close()
    if (answer) setWhy(answer)
  }

  return (
    <>
      <div className="inst-row">
        <button
          ref={opener}
          className={open ? 'btn is-on' : className}
          /* never while it is open, or the one way to close it would have stopped working */
          disabled={(disabled && !open) || busy}
          aria-expanded={open}
          aria-controls={id}
          title={title}
          /* the key that closed the box, held a little long, is still down when the focus comes back
             here: an Enter would open it again, and an Escape close the panel behind it */
          onKeyDown={(e) => {
            if (!e.repeat) return
            if (e.key === 'Enter') e.preventDefault()
            if (e.key === 'Escape') e.stopPropagation()
          }}
          onClick={() => {
            if (open) return close()
            setDraft(nameCap(offered))
            setWhy('')
            setOpen(true)
            onOpen?.()
          }}
        >
          {children}
        </button>
        {beside}
      </div>
      <div className="inst-send-pick" id={id} hidden={!open}>
        {open && (
          <div
            className="inst-send-form"
            ref={form}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              /* ⚠️ THIS KEY STOPS HERE AND NO OTHER DOES, from Save and Cancel as well as the name.
                 A part's side panel closes on an Escape that reaches the window (Panel.tsx), and
                 would go with the box; every other key has to reach the room, which watches them
                 all for a lost keyup */
              e.stopPropagation()
              /* the Escape that drops a word half picked in an IME is that word's, not the box's */
              if (!busy && !composing(e)) close()
            }}
          >
            <label className="inst-pick inst-send-name">
              Name
              <input
                ref={field}
                aria-label={label}
                value={draft}
                maxLength={MAX_NAME}
                placeholder="Name this song"
                readOnly={busy}
                autoComplete="off"
                enterKeyHint="done"
                onChange={(e) => setDraft(nameCap(e.target.value))}
                onKeyDown={(e) => {
                  /* a note held on the computer keyboard as the box was opened goes on repeating,
                     and would type itself over the name. An Enter still down from the press that
                     opened it is the same key, and is no Save */
                  if (!e.repeat) heldOver.current = false
                  else if (heldOver.current) return e.preventDefault()
                  if (e.key === 'Enter' && !e.repeat && !composing(e)) {
                    e.preventDefault()
                    void save()
                  }
                }}
              />
            </label>
            <button
              className="btn"
              disabled={!busy && cannot}
              aria-disabled={busy}
              onClick={() => void save()}
            >
              {busy ? busyWords : 'Save'}
            </button>
            <button
              className="btn btn-ghost"
              aria-disabled={busy}
              onClick={() => {
                if (!busy) close()
              }}
            >
              Cancel
            </button>
          </div>
        )}
        {/* always mounted, so a reader hears it change */}
        <p className="muted inst-send-say" role="status">
          {open && why}
        </p>
      </div>
    </>
  )
}
