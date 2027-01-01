/**
 * How long a file is held for the browser to come and get it.
 *
 * ⚠️ A SECOND WAS TOO SHORT ON AN IPHONE. Safari there asks "Do you want to download…?" first and
 * reads the file only once somebody answers, so anybody who took longer than a second to tap
 * Download got nothing. A minute is longer than anybody looks at that question, and short enough
 * that a page left open is not holding every file it ever made.
 */
export const HELD_MS = 60_000

/**
 * Hand a file to the browser, to go wherever this person's downloads go.
 *
 * ⚠️ THE LINK IS ON THE PAGE WHEN IT IS PRESSED, because some browsers ignore a press on a link
 * that is in no page. It is gone again before anybody could see it or tab to it, and the press is
 * its own: nothing above it hears a click that nobody made.
 *
 * ⚠️ AND THE FILE IS LET GO ON A TIMER, NOT AT ONCE. The address holds all of it in memory, and
 * letting go in the same tick can beat the download starting.
 */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.hidden = true
  a.addEventListener('click', (e) => e.stopPropagation())
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), HELD_MS)
}
