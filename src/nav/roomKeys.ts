import { isTypingTarget } from './typing'

/**
 * Whether an arrow key pressed here may walk to the room beside this one. App.tsx has the rest of the
 * answer: a game being played, and the bug report.
 *
 * A field keeps its own keys, a <select> included, which moves its option as the key's DEFAULT action, so
 * `defaultPrevented` cannot catch it (see typing.ts).
 *
 * ⚠️ AND NOT FROM BEHIND A DIALOG. It covers the room, and going to another one takes it away with what
 * was filled in: a rating was lost to one ArrowRight from ✕, where the focus starts, or after dragging
 * the slider in Safari, which does not focus a slider that is pressed (review, 2 Jan 2027). Asked of the
 * page and not of `dialogIsOpen`, which does not know of a photo at full size or the phone's menu.
 */
export const mayWalkRooms = (e: KeyboardEvent): boolean =>
  !isTypingTarget(e.target as HTMLElement | null) &&
  !(e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) &&
  !document.querySelector('[aria-modal="true"]')
