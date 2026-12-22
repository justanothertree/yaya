import { TYPING_KEYS } from '../audio/hands'
import { EDITOR_KEYS, KEY_ROWS, PLAYING_KEYS } from './shortcuts'
import { Sheet } from './Sheet'

/**
 * Every key the Instrument answers, drawn where it sits under your hands with the note it plays now.
 *
 * ⚠️ THE NOTES ARE ASKED FOR, NOT PRINTED. What Z plays depends on the octave, the scale and the
 * key, and on the drum kit it is a drum, so a printed card would be right for one setting in a
 * hundred. `says` and `lit` are the room's own answers, so the card changes with the pickers and
 * lights the key you press: the keys still play under a sheet (see Sheet).
 */
export function KeysHelp({
  says,
  lit,
  onClose,
}: {
  /** what the nth key of the layout plays, in words */
  says: (offset: number) => string
  /** whether that note is sounding under a hand */
  lit: (offset: number) => boolean
  onClose: () => void
}) {
  const cell = (k: string, at: number, between: boolean) => (
    <li
      key={k}
      className={
        'inst-help-key' + (between ? ' is-between' : '') + (lit(TYPING_KEYS[k]) ? ' is-lit' : '')
      }
      style={{ gridColumn: `${at} / span 2` }}
    >
      <kbd>{k.toUpperCase()}</kbd>
      <span className="inst-help-note">{says(TYPING_KEYS[k])}</span>
    </li>
  )
  const lines = (list: typeof PLAYING_KEYS) => (
    <ul className="inst-help-lines">
      {list.map(([keys, what]) => (
        <li key={keys}>
          <span className="inst-help-keys">
            {keys.split(' ').map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </span>
          <span>{what}</span>
        </li>
      ))}
    </ul>
  )
  return (
    <Sheet title="⌨ Keyboard shortcuts" onClose={onClose}>
      <div className="inst-help">
        <p className="muted">The keys play while this is open, so you can try them.</p>
        <div className="inst-help-board">
          {KEY_ROWS.map(({ between, row }, i) => (
            <ul key={row[0]} aria-label={i === 0 ? 'Higher notes' : 'Lower notes'}>
              {between.map((k, x) => (k ? cell(k, x * 2 + 2, true) : null))}
              {row.map((k, x) => cell(k, x * 2 + 1, false))}
            </ul>
          ))}
        </div>
        {lines(PLAYING_KEYS)}
        <h4>With a part’s notes open</h4>
        {lines(EDITOR_KEYS)}
        <p className="muted">
          On a Mac, use ⌘ for Ctrl. With a mouse or a finger, press the keys on screen and drag
          across them to slide.
        </p>
      </div>
    </Sheet>
  )
}
