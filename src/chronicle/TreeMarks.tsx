import type { Season } from './vitality'

/**
 * The small drawings beside the words in the list and the panel.
 *
 * ⚠️ NONE OF THEM IS THE ONLY WAY TO KNOW ANYTHING. Each sits beside its word, or beside one a
 * screen reader is given, so they are hidden from it here rather than said twice.
 *
 * ⚠️ A SEASON IS A SHAPE FIRST AND A COLOUR SECOND, by the picture's own rule (canopy leaves, and
 * OPEN-DECISIONS §47a: summer is whatever the theme's accent is, red included). Three leaves, one,
 * one half gone, and one that is only its outline are four things in black and white as well. The
 * colour is `currentColor`, set by treePanel.css, which is also what lets a high-contrast theme put
 * its own in.
 */
const LEAF = 'M8 14C3.6 11 3.6 5 8 1.5C12.4 5 12.4 11 8 14Z'

export function SeasonMark({ season }: { season: Season }) {
  return (
    <svg className={`tree-mark is-${season}`} viewBox="0 0 16 16" aria-hidden="true">
      {season === 'summer' ? (
        <path
          className="is-solid"
          d="M8 10.8C5.4 8.4 5.4 4 8 1C10.6 4 10.6 8.4 8 10.8ZM7.6 14.6C3.8 14.6 1.6 12 1.2 8C4.8 8.4 7.2 10.8 7.6 14.6ZM8.4 14.6C12.2 14.6 14.4 12 14.8 8C11.2 8.4 8.8 10.8 8.4 14.6Z"
        />
      ) : season === 'spring' ? (
        <path className="is-solid" d={LEAF} />
      ) : season === 'autumn' ? (
        <g transform="rotate(52 8 8)">
          <path d={LEAF} />
          <path className="is-solid" d="M8 14C3.6 11 3.6 5 8 1.5Z" />
        </g>
      ) : (
        <path d={`${LEAF}M8 13V5.5`} />
      )}
    </svg>
  )
}

/** the way a row or a section opens: down when it is open, right when it is not */
export function Caret({ open }: { open: boolean }) {
  return (
    <svg className={'tree-caret' + (open ? ' is-open' : '')} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  )
}

/** the Root Bed's line in the list, beside the branches': the pot the tree stands in */
export function PotMark() {
  return (
    <svg className="tree-mark is-pot" viewBox="0 0 16 16" aria-hidden="true">
      <path className="is-solid" d="M2 3H14V6H2ZM3.4 7.2H12.6L11.2 14H4.8Z" />
    </svg>
  )
}
