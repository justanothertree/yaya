/**
 * One job at a time, each when the browser has a moment.
 *
 * ⚠️ WHY THE FRONT DOOR NEEDS A QUEUE. A minion has to be measured before it can be drawn — the
 * painter walks every stance of a creature it has not seen to find how far a pose can reach
 * (`poseRoom`, src/pets/paint.ts), and that is the most expensive thing on this page: 15 to 23ms
 * a creature on a fast desktop, measured in the pane, and several times that on a phone. The page
 * shows three creatures and a fourth with parts that switch off, and it used to measure the
 * first of them inside the first render, before a visitor had seen anything, and the rest one
 * frame later — for a picture that is below the fold on every screen.
 *
 * So nothing here is measured while the page is being drawn. Each creature asks for a turn, and a
 * turn is one job in one idle moment: the page paints first, and no single frame is asked to
 * carry more than one measurement.
 *
 * ⚠️ `requestIdleCallback` WHERE THERE IS ONE, AND A SHORT WAIT WHERE THERE IS NOT. Safari has
 * never shipped it. A timeout is not "when idle", but it is "not now, and not all at once", which
 * is the part that matters: each job still gets a task of its own with a paint between them.
 */

const jobs: Array<() => void> = []
let going = false

function later(run: () => void) {
  /* asked for each time rather than once at import, so a browser that gains or loses it — or a
     test that stands in for it — is believed */
  if (typeof window.requestIdleCallback === 'function')
    window.requestIdleCallback(run, { timeout: 600 })
  else window.setTimeout(run, 32)
}

function next() {
  const job = jobs.shift()
  if (!job) {
    going = false
    return
  }
  try {
    job()
  } finally {
    /* whatever that one did, the rest still get their turn */
    later(next)
  }
}

/** Do `job` when its turn comes. Returns how to take it back off the list. */
export function inTurn(job: () => void): () => void {
  jobs.push(job)
  if (!going) {
    going = true
    later(next)
  }
  return () => {
    const at = jobs.indexOf(job)
    if (at >= 0) jobs.splice(at, 1)
  }
}
