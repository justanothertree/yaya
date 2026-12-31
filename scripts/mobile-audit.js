/**
 * What a phone cannot do with this page, measured rather than eyeballed.
 *
 * Paste the whole file into the Browser pane's console (or devtools) on any room, then call
 * `mobileAudit()`. Set the viewport to 375 first — `resize_window` with preset "mobile", which
 * also emulates a touch device so `(pointer: coarse)` rules apply.
 *
 * ⚠️ IT EXISTS BECAUSE THE FIRST VERSION OF IT REPORTED MOSTLY NONSENSE. A naive sweep for
 * "small or overflowing" flagged 14 things on the home page and 27 in the instrument, and
 * almost all of them were correct by design: sr-only text is MEANT to be clipped to a pixel, a
 * piano keyboard is MEANT to scroll sideways and have adjacent keys, a palette is MEANT to be a
 * tight grid of swatches. A checker that cries wolf about a room's whole toolbar is one nobody
 * runs twice, so every exclusion below is one of those, and each is a rule rather than a
 * name-by-name skip list.
 *
 * ⚠️ IT SEES A ROOM'S OPENING STATE AND NOTHING ELSE, WHICH IS THE EXPENSIVE THING TO FORGET.
 * `auditRooms` opens each room and measures what is on screen — so every control that appears
 * only after you do something is invisible to it, and the report says "clean" about them anyway.
 *
 * It has cost real work twice. Half the instrument — the bar ruler, the layer list, the
 * arrangement cells, the library panel — does not exist until a song is loaded, and a sweep of a
 * fresh room reporting `tooSmall: []` was taken as evidence that a known defect had been fixed.
 * It had not: the ruler cells were 12x14 against a row of 30px cells they were supposed to line
 * up with, and loading a song showed five failures where the sweep had shown none. The map maker
 * has five modes and the sweep sees one. The games room keeps the park, the scrap and the
 * playground behind buttons.
 *
 * ⚠️ SO AN EMPTY REPORT IS EVIDENCE ABOUT WHAT WAS ON SCREEN, AND NOTHING MORE. Put the room into
 * the state you care about first — load a song, place a stamp, walk into the park — and call
 * `mobileAudit()` directly, which measures the page as it stands. `auditRooms` is the sweep for
 * the opening states; it is not an answer about the site.
 *
 * ⚠️ AND IT FOLLOWS THE VIEWER, so signing in is worth doing before a sweep. The navigation it
 * reads offers a stranger only the rooms open to everybody; the members' rooms, and the admin's,
 * appear once there is somebody to show them to, and get measured without this file knowing
 * their names. How many that is belongs to `navFor` in src/nav/places.ts and is not written
 * here, where it would be a count of somebody else's list. `auditRooms` says the number before
 * it starts, so read that line and ask whether it is the site you meant.
 *
 * ⚠️ AND THE BAR IS AN OUTSIDE ONE. 24×24 CSS pixels is WCAG 2.5.8 (AA), not a preference —
 * which matters because "that button looks small" is an argument and "that button is 21px tall
 * on every room of the site" is not. 44 is the comfortable size most platforms name, and it is
 * reported separately as `snug` so it never gets confused with a failure.
 *
 * ⚠️ BUT 2.5.8 HAS A SPACING EXCEPTION AND `tooSmall` DOES NOT MODEL IT. An undersized target
 * still conforms if a 24px circle centred on it touches no other target's circle — so a LONE
 * small control passes the criterion while appearing in this list. The investments ⓘ is the
 * worked example: 34×20 with a mouse, and 384px from the nearest other control, so raising it
 * was a comfort decision and calling it a failure would have been wrong.
 *
 * It is not modelled because the alternative is worse in the direction that matters. A dense row
 * of small buttons — a toolbar, a sort row, a picker strip — fails on spacing as well as size,
 * which is every real finding this script has produced; adding the exception would buy a few
 * fewer lines of report in exchange for the chance of hiding a 20px control nobody can hit. So
 * read `tooSmall` as "measure the spacing before claiming a violation", not as a verdict.
 */

const SPACING = 24
const COMFY = 44

/** What counts as a control. Named once because groupSays has to ask the same question. */
const CONTROLS = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button]'

/**
 * ⚠️ AND `checkVisibility()` TAKES NO OPTIONS HERE, WHICH COST A COMMIT TO LEARN. The first
 * version of this fix passed all three — `contentVisibilityAuto`, `opacityProperty`,
 * `visibilityProperty` — on the reasoning that more checks are stricter. They are, and two of
 * them are strict about something this app does on purpose: **every room is wrapped in
 * `.reveal`, whose computed `opacity` was 0 in the Browser pane**, because the entrance animation
 * never advanced there. (A room on screen as it arrives has no entrance since 30 Dec 2026; one
 * waiting below the fold is still at 0.) So `opacityProperty: true` answered false for every
 * control on the site, `shown()` admitted nothing, and the sweep reported a flawless **zero of
 * everything** for three rooms in a row. The most confident possible wrong answer, and the exact
 * failure this file exists to prevent — measured against a screenshot that plainly showed the
 * controls.
 *
 * Plain `checkVisibility()` is what is wanted and it was all along: it accounts for `display:
 * none` and `content-visibility: hidden` — which is the closed-fold case below — and nothing
 * else. `display` and `visibility` are already asked above by hand, and `opacity` deliberately
 * is not, because a thing at `opacity: 0` still occupies its box and can still be tapped.
 *
 * ⚠️ A RECT IS NOT A VISIBILITY TEST, AND A CLOSED `<details>` IS THE PROOF. This asked four
 * questions — `display`, `visibility`, `offsetParent`, and a non-zero box — and a control inside
 * a collapsed fold answers all four the way a visible one does. Measured in chronicle, which has
 * three folds: **27 controls admitted, 0 of them on screen.** Each reported `offsetParent` set, a
 * 39×44 box, and `content-visibility: visible` on its own parent, because the hiding happens on
 * the UA's `::details-content` pseudo-element and `getComputedStyle(el.parentElement)` cannot
 * see a pseudo-element. There is no property on any real ancestor to read.
 *
 * `checkVisibility()` knows about it, so that is the question now. It cuts both ways, as these
 * always do: the sweep was flagging tap targets nobody can reach, and it was also measuring a
 * collapsed box and calling it fine, so a control that is correct closed and broken open read as
 * correct. Nothing is lost by the fix — open the fold and they are measured properly, which is
 * the only state in which the measurement means anything.
 */
const shown = (el) => {
  const cs = getComputedStyle(el)
  if (cs.display === 'none' || cs.visibility === 'hidden') return false
  if (!el.offsetParent && cs.position !== 'fixed') return false
  /* deliberately clipped for screen readers — not a layout fault */
  if (el.closest('.sr-only, .skip-link')) return false
  /* ⚠️ NO OPTIONS, AND EVERY ONE OF THEM IS A TRAP HERE — see the note above. */
  if (!el.checkVisibility()) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/**
 * An ancestor that manages its own horizontal overflow means going past the edge is the design.
 *
 * ⚠️ `hidden` COUNTS, AND LEAVING IT OUT CRIED WOLF ON A WHOLE GAME. This asked only about
 * `auto` and `scroll` — a thing you can scroll to — and missed the other way a container owns its
 * own width: a camera. The playground's stage clips a world that is wider than the screen, so its
 * ledges and treats sit hundreds of pixels past the right edge ON PURPOSE and cannot be seen,
 * scrolled to, or made to overflow the page. Flagged, they are two findings on a main room at
 * every run, and this file's whole doctrine is that a checker nobody runs twice is no checker.
 *
 * ⚠️ AND IT COSTS NOTHING, because `sideways` is the backstop and does not go through here: if
 * anything ever DOES push the document wider than the window, that number says so whatever is
 * clipping what. This rule only decides whether to blame an individual element for it.
 */
const scrollsX = (el) => {
  /* ⚠️ IT STOPS BEFORE <html>, AND NOT STOPPING KILLED TWO OF THIS FILE'S SIX FIGURES
     OUTRIGHT. This site sets `html { overflow-x: hidden }` on purpose -- there is a long note
     beside it in index.css explaining that the clamp must live on html rather than body, because
     on body it makes body a scroll container and silently breaks every `position: sticky`. The
     walk below used to include the root, find that `hidden`, and answer TRUE for every element
     on every page. `offEdge` and `clipped` are both gated on `!scrollsX(el)`, so both were
     structurally empty, always, in every room.

     Measured on 3 Nov 2026 before the fix, at 375 on the profile: a div placed 100px past the
     right edge of the viewport and a sentence clipped inside a 40px box gave
     `offEdge: [], clipped: []`. Afterwards both are named. That is also the likeliest
     explanation for three faults CLAUDE.md records as "found by eye and none by the sweep",
     one of which was a title taking a card 223px past its own edge.

     A page-level clamp against sideways dragging is not "a container that manages its own
     horizontal axis", which is what this question is for -- and the document is covered anyway
     by `sideways`, which does not come through here. */
  for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
    const o = getComputedStyle(p).overflowX
    if (o === 'auto' || o === 'scroll' || o === 'hidden') return true
  }
  return false
}

/**
 * A PANEL THAT SCROLLS SIDEWAYS INSIDE ITSELF — which every rule above is built to miss.
 *
 * ⚠️ THIS IS THE BUG THAT WAS REPORTED AND THE REASON IT COULD NOT BE FOUND. The block settings
 * panel was `width: min(20rem, 32vw)` with `overflow-y: auto`, and a block's options were
 * reported as "3 page scroll to the right". Every probe written to find it answered zero:
 *
 *   - `sideways` is `documentElement.scrollWidth - W`, the DOCUMENT's own overflow. A panel that
 *     is `position: fixed` and portalled to the body never widens the document however far its
 *     contents run, so the backstop that catches everything else cannot see this at all.
 *   - `offEdge` and `clipped` both ask `scrollsX`, which answers "does an ancestor manage
 *     horizontal overflow" and treats yes as proof that going past the edge is the design.
 *     Inside a panel like this that is true of EVERY descendant, so the panel quietly exempts
 *     its entire contents from the two rules that would have named them.
 *
 * ⚠️ AND NOBODY ASKED FOR THAT SCROLLBAR, which is what makes this a check rather than a matter
 * of taste. Per the overflow spec, when one axis is not `visible` the other computes to `auto` —
 * so `overflow-y: auto` on its own silently makes an element scrollable SIDEWAYS as well. That
 * is never what anyone means by it, and there is nothing in the source to notice.
 *
 * So: the element is its own horizontal scroll container, it really is scrolling, and no rule
 * anywhere sets `overflow-x` on it. Something deliberately sideways — the piano keyboard, a chip
 * carousel — declares `overflow-x` or `overflow` and is silent here. That exclusion is the whole
 * value of the rule: without it this flags the instrument's keyboard on every run, which is how
 * a checker stops being a checker.
 *
 * ⚠️ `whoSets` IS THE EXPENSIVE PART, so it is only asked about the few elements that have
 * already passed both cheap tests. Walking every rule in the stylesheet once per element on the
 * page is not a check anybody waits around for.
 */
const scrollsXUnasked = (el, cs) => {
  if (cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') return false
  if (el.scrollWidth <= el.clientWidth + 2) return false
  /* something narrower than this is a chip or an icon, where a stray pixel is not a finding */
  if (el.clientWidth < 40) return false
  if (el.style.getPropertyValue('overflow-x') || el.style.getPropertyValue('overflow')) return false
  /* a shorthand `overflow:` expands in the CSSOM, so this sees `overflow: auto` as well as
     `overflow-x: auto` — and does NOT see a lone `overflow-y`, which is exactly the distinction */
  return !whoSets(el, 'overflow-x').rules.length
}

/**
 * CONTENT THAT OVERFLOWS ITS OWN BOX WITH NOBODY MANAGING IT — the class that got past every
 * other rule in this file three times in one day.
 *
 * ⚠️ WHY THE EXISTING RULES CANNOT SEE IT. `sideways` is the DOCUMENT's overflow, and an
 * ancestor that clips absorbs the spill long before it reaches the page. `offEdge` and `clipped`
 * both consult `scrollsX`, which treats "an ancestor manages horizontal overflow" as proof that
 * going past the edge is the design — so everything inside such an ancestor is exempt. And
 * `scrollsXUnasked` requires the element to BE a scroll container, which this is not: with
 * `overflow-x: visible` nothing scrolls, the content simply sticks out.
 *
 * What it caught, each found by eye and only afterwards explained: a goal row whose ✕ wrapped
 * onto a line of its own; a day log doing the same; and a 66-character goal title measuring 437px
 * inside a ~300px card and taking the card 223px past its own edge. All three reported
 * `sideways: 0, offEdge: [], clipped: []` — correctly, because none of those is what was wrong.
 *
 * ⚠️ THE EXCLUSIONS ARE AGAIN THE WHOLE VALUE. Something deliberately sideways declares it:
 *   · the element itself manages the axis (`auto`/`scroll`) — the day strip, the piano keyboard;
 *   · or it CONTAINS something that does, and that is what is sticking out — a tab strip that
 *     bleeds a few pixels past its toolbar for scroll affordance is a design, not a fault.
 * Measured across nine rooms with both exclusions in place: the healthy site reports one thing, a
 * button over by six pixels. Without them it reports the instrument's keyboard at 695px on every
 * run, which is how a checker stops being a checker.
 *
 * ⚠️ ONE FAULT ARRIVES AS A CHAIN, AND THE LAST ENTRY IS THE ONE TO FIX. Everything between the
 * culprit and the page spills too, so the list runs outermost-first — `MAIN.container` by 190,
 * then down through the card, to `UL.profile-chron-goals` by 238. The deepest row, which is the
 * narrowest and usually the largest `by`, is where the thing that cannot shrink actually lives.
 * Reported whole rather than filtered to the innermost, because the chain is also the blast
 * radius and a reader deciding how urgent this is wants to see how far it reached.
 */
const spillsUnmanaged = (el, cs) => {
  if (cs.overflowX !== 'visible') return false
  if (el.scrollWidth - el.clientWidth <= 2) return false
  /* a chip or an icon, where a stray pixel is not a finding */
  if (el.clientWidth < 40) return false
  /* something inside it scrolls sideways on purpose, and that is what is over the edge */
  for (const kid of el.querySelectorAll('*')) {
    const k = getComputedStyle(kid)
    if (k.overflowX === 'auto' || k.overflowX === 'scroll') return false
  }
  return true
}

/**
 * TEXT THAT IS CLIPPED ON PURPOSE, AND WIDE ENOUGH TO STILL SAY SOMETHING.
 *
 * ⚠️ `clipped` HAD BEEN CRYING WOLF AT EVERY PROFILE SWEEP AND NOBODY HAD NOTICED, because
 * nobody sweeps `#dev-profile` — the nav-walk only reaches rooms in the nav. The element is
 * `.profile-chron-goal-title` holding the 66-character goal CLAUDE.md already tells the story
 * of: "Finish the back fence, including the gate and the post by the shed", 450px of text in a
 * 200px box. That one is FIXED and the fix is the point — `overflow: hidden`,
 * `text-overflow: ellipsis`, `white-space: nowrap` and a `min-width: 56px` floor, with
 * `spills` and `sideways` both reporting zero. The card holds. The title ellipses. That is
 * the design, and a checker calling it a fault is the failure this file worries about most.
 *
 * ⚠️ BUT ELLIPSIS ALONE IS NOT A CLEAN BILL, which is why this is a floor rather than a skip.
 * The other half of that same CLAUDE.md story is a layout fix whose numbers all read zero while
 * every title had been crushed to "a 3px column reading :". An ellipsis at 200px shows most of a
 * sentence; an ellipsis at 12px shows nothing at all and is still, technically, deliberate.
 *
 * So: declared ellipsis excuses the clipping only above a readable width, measured in the
 * element's OWN font size rather than in pixels — the root size here is fluid, so a pixel
 * constant would mean different things at different widths. Six characters' worth is the line:
 * enough that the reader gets a word and the ellipsis is doing its job.
 */
const ellipsedOnPurpose = (el, cs) => {
  if (cs.textOverflow !== 'ellipsis') return false
  if (cs.overflow !== 'hidden' && cs.overflowX !== 'hidden') return false
  const em = parseFloat(cs.fontSize) || 16
  return el.clientWidth >= em * 6
}

/**
 * A HORIZONTAL SCROLL CONTAINER THAT IS ITSELF WIDER THAN THE SCREEN — a box that says it will
 * keep its content in and then does not, because nothing ever bounded the box.
 *
 * ⚠️ THE ONE SHAPE EVERY RULE ABOVE IS BLIND TO, AND `spillsUnmanaged` IS BLIND TO IT BY
 * DESIGN. That rule exempts anything declaring its own axis, correctly — the piano keyboard and
 * the day strip are meant to go sideways and a checker that cries wolf about them is one nobody
 * runs twice. But "declares the axis" was being read as "therefore it is fine", and those are
 * different claims: `overflow-x: auto` only does something once the element has a width to
 * overflow. Give it a parent that grows to fit it and the property is inert decoration.
 *
 * What it catches, found by eye on 5 Nov 2026 and only afterwards explained: at 375 with the
 * loop at 32 bars, `.inst-arrange` declared `overflow-x: auto`, measured 1064px wide, reported
 * `scrollWidth - clientWidth` of ZERO, and dragged the whole document 733px sideways. Its
 * `li` is a grid item whose automatic minimum is its min-content size, so the row simply took
 * the width it wanted. `spills` reported 0 throughout. `sideways` and `offEdge` both fired —
 * and named seventeen things, none of which was the cause, because everything from the nav
 * down is past the edge once the page is wider than the screen.
 *
 * ⚠️ SO ITS VALUE IS NAMING THE CULPRIT, not noticing the damage. `sideways` already says the
 * page is broken; this says which element broke it, which is the half that took a manual walk
 * up the ancestor chain comparing `scrollWidth` to `clientWidth` at every step.
 *
 * ⚠️ THE TEST IS AGAINST THE VIEWPORT, not against the parent, and that is deliberate — at the
 * time of the bug the parent had grown too (1083px), so a parent comparison reports nothing
 * until four levels up. A scroller exists to keep content inside a box; a box wider than the
 * window has failed whatever its parent is doing. Measured against the healthy site: the piano
 * keyboard, the bar ruler and the day strip all sit at 327 inside a 375 page and stay silent.
 */
const overgrownScroller = (el, cs, W) => {
  if (cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') return false
  /* two pixels of slack, like every other rule here — a rounded border is not a finding */
  return el.getBoundingClientRect().width > W + 2
}

/**
 * ⚠️ WCAG exempts a target whose size is set by the text around it — a link in a sentence
 * cannot be made 24px tall without changing the line it sits in.
 */
const inProse = (el) => !!el.closest('p, li') && getComputedStyle(el).display.startsWith('inline')

/**
 * What you actually have to hit.
 *
 * ⚠️ A CHECKBOX WRAPPED IN A `<label>` IS NOT THE TARGET — THE LABEL IS. Clicking anywhere in
 * the label toggles the box, which is the browser's own behaviour and not a nicety. Measured on
 * the block settings panel: a 13×13 box inside a 240×19 label, and tapping the label really does
 * toggle it. Reported as "INPUT 13x13", which names the wrong element and suggests the wrong fix
 * — nobody should be making the tick bigger. The row was the thing that was too short.
 *
 * ⚠️ IT STILL REPORTS, and that is the point of measuring rather than excusing. 240×19 misses
 * the 24px floor on its short side, so the finding survives with the right element and the right
 * number on it. A rule that had simply skipped wrapped checkboxes would have hidden a real one.
 */
/**
 * The word on the GROUP, when the control itself has none.
 *
 * ⚠️ WITHOUT THIS THE WORDLESS CHECK CRIED WOLF ABOUT NINETEEN CONTROLS AND SEVENTEEN OF THEM
 * WERE FINE. Measured at 375: two in Paint, ten in the instrument, seven in the visualiser — and
 * the kaleidoscope folds read "Mirror · Off 2 3 4 6 8" on screen and the quantise buttons read
 * "Snap · Off 1/4 1/8 1/16". A phone user sees the label; it is only the individual buttons that
 * are bare, and a row of numeric options under a word is how you write that control. Flagging
 * them is the exact failure the header of this file is about.
 *
 * ⚠️ TWO PLACES, AND NOT ONE MORE. A word loose inside the row (Snap, which sits beside its own
 * buttons) or a label element immediately before it (Mirror, which is the row's previous
 * sibling). Walking further up would excuse everything: the snap buttons' grandparent is the
 * whole transport row, whose text begins "▶ Play 1. How fast? Slow Steady Upbeat Fast" — a
 * heading somewhere above a toolbar does not explain a button in it.
 *
 * ⚠️ AND sr-only TEXT DOES NOT COUNT, which is the point of asking `shown`. This check is about
 * what a sighted person holding a phone can read, so a label clipped to a pixel for a screen
 * reader leaves the control just as unexplained as a tooltip does.
 *
 * ⚠️ AND IT ONLY LOOKS AT CONTROLS THAT HAVE A title, WHICH LEAVES A GAP ON PURPOSE. A control
 * explained NOWHERE — no word, no title, no aria-label — is strictly worse than one explained by
 * a tooltip, and nothing here reports it. Swept for deliberately before leaving it that way:
 * zero instances across all five rooms AND the park mid-walk, where every pad button turned out
 * to carry a real aria-label ("Walk left", "Quick swing", "Roll", "Jump"). A first sweep seemed
 * to find twenty-three, and all twenty-three were range sliders wrapped in a label — it had read
 * textContent on the input instead of asking hitBox, which is the whole reason hitBox exists.
 * So the gap is theoretical today, and a check for it would have to go through hitBox or it
 * would report every slider on the site.
 *
 * ⚠️ WHAT SURVIVES IS STILL A JUDGEMENT, AND THIS CHECK CANNOT MAKE IT. Nineteen hits became
 * five across three controls — a layer eye, and the floating collapse and fullscreen pair over
 * the canvas, which appears in two rooms. All three are wordless by every rule here and all
 * three were left alone, because each is a near-universal icon whose effect is immediate and
 * reversible, and no DOM rule can tell a convention from an obscurity. Unlike the 24px bar,
 * which is WCAG and settles itself, this list is for a person to read and dismiss. A SHORT list
 * is the goal; an empty one would mean the rules above had been widened until they said nothing.
 */
const looseWords = (node) => {
  let got = ''
  for (const n of node.childNodes) {
    if (n.nodeType === 3) {
      got += ' ' + n.textContent
      continue
    }
    if (n.nodeType !== 1) continue
    if (n.matches(CONTROLS) || n.querySelector(CONTROLS)) continue
    if (!shown(n)) continue
    got += ' ' + n.textContent
  }
  return got.trim()
}

/**
 * Is this control one a person cannot read?
 *
 * No word of its own, nothing but a tooltip to explain it, no `aria-label`, and no group label
 * standing in for it. Lifted out of the sweep so it can be asked directly: it is four conditions
 * and every one of them is a judgement, which is the shape that quietly goes wrong inside a loop
 * nobody can call.
 *
 * ⚠️ `aria-hidden` IS NOT A MISSING NAME. It is a control deliberately kept OUT of the
 * accessibility tree, so there is nothing for a name to be announced by, and the thing it
 * duplicates has to be reachable another way or the mistake is somewhere else entirely. The
 * nav's `‹` and `›` are exactly that pair — both `aria-hidden` with `tabIndex={-1}`, because
 * touch swipes the strip and the keyboard reaches the links by tabbing, which scrolls them into
 * view. They were reported in every room until this line, one false positive per room in the one
 * list whose whole value is being short enough for a person to read.
 */
export const needsAName = (el) => {
  const label = (el.textContent || '').trim()
  const meaning = el.getAttribute('title') || ''
  return (
    !/[a-z]{2}/i.test(label) &&
    meaning.length > 3 &&
    !el.getAttribute('aria-label') &&
    !el.closest('[aria-hidden="true"]') &&
    !groupSays(el)
  )
}

const groupSays = (el) => {
  const row = el.parentElement
  if (!row) return ''
  const own = looseWords(row)
  if (/[a-z]{2}/i.test(own)) return own
  /* ⚠️ ONE LABEL GOVERNING ONE GROUP, or it is a heading over a list. Measured: the mirror
     folds sit in a parent with exactly two children — the word "Mirror" and the row of folds —
     while a paint layer row sits in a parent of three, beside the heading "Layers" AND a
     + layer button. Without the count, "Layers" excused six different actions in every layer
     row, which is the same crying wolf as before with the sign flipped. */
  const before = row.previousElementSibling
  const par = row.parentElement
  const alone = !!par && par.children.length === 2
  if (
    alone &&
    before &&
    shown(before) &&
    !before.matches(CONTROLS) &&
    !before.querySelector(CONTROLS)
  ) {
    const said = (before.textContent || '').trim()
    if (/[a-z]{2}/i.test(said)) return said
  }
  return ''
}

const hitBox = (el) => {
  if (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')) {
    const lab = el.closest('label')
    if (lab) return lab
  }
  return el
}

/**
 * Measure the page, or one part of it.
 *
 * ⚠️ `root` IS HOW THE SIGNED-IN SURFACES GET MEASURED AT ALL. Half the site needs a session and
 * the workbenches at `#dev-profile`, `#dev-admin`, `#dev-usage` and `#dev-investments` are the
 * only way to see them — but each one renders INSIDE the home page, so a whole-document sweep of
 * `#dev-investments` reports home's skill chips and navigation mixed in with the member card, and
 * the signal is lost in a room that was already measured and is already correct.
 *
 * Pass the bench and the report is about the bench:
 *   mobileAudit(document.querySelector('.dev-bench'))
 *
 * ⚠️ AND A WORKBENCH NEEDS A FULL RELOAD, not a hash change. `DEV_PREVIEW` in App.tsx is read at
 * module scope, so arriving at `#dev-investments` by changing the hash renders plain home —
 * `location.hash = '#dev-investments'; location.reload()`. The app then normalises the hash back
 * to `#home`, which is why `room` below reports the scope rather than trusting the URL.
 */
/**
 * What the sweep looked at, and whether that was enough to mean anything.
 *
 * ⚠️ `saw` ALONE STILL READS AS A CLEAN ROOM, which is the half this was missing. Reporting
 * `inRoom: 3` beside five zeros is honest and completely skimmable — a run of fifteen rooms all
 * saying zero looks like fifteen clean rooms, and nobody reads the scope column. The number had
 * to turn into a sentence.
 *
 * ⚠️ AND THE TEST CALIBRATES ITSELF RATHER THAN PICKING A NUMBER. Every room is swept with the
 * same furniture around it — the nav, the notification bell, the skip links — so the honest
 * question is whether the ROOM contributed more than its surroundings did. If it did not, what
 * was examined is mostly chrome that is identical everywhere and has already been swept
 * fourteen times.
 *
 * Measured at 375 on 5 Nov 2026, controls in `<main>` against the furniture:
 *   #chat 3 of 11 · #ratings 4 of 15 · #feed 5 of 16   → thin, all three
 *   #people 15 of 28 · #chronicle 25 of 36             → not thin
 *   #home 44 of 55 · #paint 51 of 62 · #instrument 113 of 126
 * The three thin ones are members-only rooms rendering their empty state, because
 * `previewMember` has no session — exactly the trap CLAUDE.md records as having got six
 * chronicle features called verified off a sweep of a paragraph and two buttons.
 *
 * A magic threshold would have had to be re-tuned the first time a room grew a toolbar. This
 * cannot drift, because both halves of it move together.
 */
function thinness(targets, root) {
  const inRoom = targets.filter((el) => el.closest('main')).length
  const text = ((root === document ? document.querySelector('main') : root)?.innerText ?? '').trim()
    .length
  const saw = { controls: targets.length, inRoom, text }
  /**
   * ⚠️ NOTHING AT ALL IS THE EMPTIEST CASE AND THE RULE BELOW CANNOT SEE IT: `inRoom * 2 <
   * targets.length` is `0 < 0` when a sweep finds no controls, which is false, so a completely
   * empty sweep came back unflagged. Found by scoping to `.dev-bench` on #dev-park, where the
   * bench shows "No minions in this browser yet" — 0 controls, 156 characters — and reported
   * clean with no comment.
   */
  if (!targets.length) {
    saw.thin =
      'no controls at all, so there is nothing here a sweep could fail on. Either this scope is ' +
      'empty or what it holds needs something to render first — a clean result means neither.'
    return saw
  }
  /* the room gave less than the furniture around it — see above */
  if (inRoom * 2 < targets.length) {
    saw.thin =
      'only ' +
      inRoom +
      ' of ' +
      targets.length +
      ' controls are inside <main>, so this sweep is mostly the nav. A clean result here is a ' +
      'clean nav, not a clean room — give the room something to render before believing it.'
  }
  return saw
}

export function mobileAudit(root = document) {
  /* ⚠️ THE LAYOUT VIEWPORT, NOT `innerWidth`, AND THE BROWSER PANE IS WHY. The pane
     emulates a viewport by scaling the page: at the `mobile` preset the page lays out at 375 CSS
     pixels while `window.innerWidth` reports the PANE's own width -- measured 676 on 3 Nov 2026.
     So every rule that compares a box to the right edge of the screen was comparing it to an
     edge nearly twice as far away as the one being emulated, and a div placed 100px past the
     real edge sat comfortably "inside".

     The evidence was on screen the whole time and got read past: `sideways` is
     `documentElement.scrollWidth - W`, which printed **-10** at a custom 820. A negative page
     overflow is not a thing; it was the subtraction saying the two numbers came from different
     viewports. `documentElement.clientWidth` is the width the page was laid out at, which is
     what "off the edge" means, and it is right in a real browser too -- it excludes a classic
     scrollbar, which `innerWidth` includes and which content genuinely cannot use.

     This and the `scrollsX` root bug above were masking each other: with every element exempted
     there was nothing left to measure against the wrong number. */
  const W = document.documentElement.clientWidth

  /**
   * ⚠️ A ZERO-WIDTH VIEWPORT IS NOT A NARROW SCREEN, IT IS A BROKEN MEASUREMENT — and this file
   * printed confident numbers against one until it cost three probes in a row on 5 Nov 2026.
   *
   * CLAUDE.md already says "the Browser pane collapses to 0×0 between calls, so resize
   * immediately before measuring". What it does not say, because nobody had watched it happen,
   * is what the collapse LOOKS like coming out of here: `sideways` is `scrollWidth - W`, so with
   * `W` at zero it becomes the page's own width and every room reports a sideways scroll it does
   * not have. Measured minutes apart on the same unchanged build — #home `sideways: 147`,
   * #chronicle `302`, #instrument `263`, every room "broken" — and then `0` across the board the
   * moment a resize was batched immediately before the sweep. Nothing had changed but the pane.
   *
   * That is the worst failure this checker can have: not a miss, but a page of plausible faults
   * in rooms that are fine, each one worth an hour. `offEdge` goes the same way, since every box
   * on the page is past an edge at x=0.
   *
   * So it refuses. The shape is unchanged for anything reading the arrays, `sideways` is null
   * rather than a lie, and `unmeasurable` says what to do about it.
   */
  if (!(W > 0)) {
    const why =
      'the layout viewport is ' +
      W +
      'px wide — nothing can be measured against it. The Browser pane collapses to 0×0 between ' +
      'calls; batch a resize immediately before the sweep and run them in one round trip.'
    console.warn('mobileAudit: ' + why)
    return {
      room: root === document ? location.hash || '#home' : 'scoped',
      width: W,
      unmeasurable: why,
      saw: null,
      sideways: null,
      tooSmall: [],
      snug: [],
      offEdge: [],
      clipped: [],
      insideOut: [],
      spills: [],
      unbounded: [],
      wordless: [],
    }
  }

  const targets = [...root.querySelectorAll(CONTROLS)].filter(shown)
  const out = {
    room:
      root === document
        ? location.hash || '#home'
        : (root.className && typeof root.className === 'string'
            ? '.' + root.className.split(' ')[0]
            : root.tagName) + ' (scoped)',
    width: W,
    /**
     * WHAT THIS SWEEP ACTUALLY LOOKED AT — the field that lets a zero be read.
     *
     * ⚠️ CLAUDE.md SAYS "COUNT WHAT THE SWEEP EXAMINED BEFORE BELIEVING THE NUMBER" AND THIS FILE
     * COULD NOT ANSWER IT. A room reporting nothing wrong and a room with nothing in it printed
     * character for character the same thing, and the project has already paid for that once:
     * six chronicle features were called verified off a 375 sweep that said
     * `0 undersized, 0 off-edge, 0 clipped` about a paragraph and two buttons, because
     * `previewMember` has no session and the room rendered its empty state.
     *
     * ⚠️ `inRoom` IS THE ONE THAT MATTERS, because `controls` is mostly furniture. Measured at 375
     * on 5 Nov 2026: #chat examined 13 visible controls of which **3** were inside `<main>`, #
     * ratings 4, #feed 5 — the other ten in each case are the nav and the notification bell,
     * identical in every room and swept fifteen times over. A clean `#chat` was a clean nav.
     *
     * `text` is the cheap corroboration: 133 characters in #chat against 3,991 on #home is an
     * empty state saying so in one number, without this file needing to know what a room is.
     */
    saw: thinness(targets, root),
    sideways: document.documentElement.scrollWidth - W,
    tooSmall: [],
    snug: [],
    offEdge: [],
    clipped: [],
    insideOut: [],
    /* content past its own box with nothing managing it — see spillsUnmanaged */
    spills: [],
    /* a scroll container wider than the screen, so it never scrolls — see overgrownScroller */
    unbounded: [],
    wordless: [],
  }
  const once = new Set()
  const id = (el) =>
    el.tagName +
    '.' +
    (typeof el.className === 'string' ? el.className.split(' ').slice(0, 2).join('.') : '')
  const keep = (list, el, extra) => {
    const k = list === out.tooSmall ? 't' : list === out.snug ? 's' : 'w'
    const key = k + id(el) + (extra.name || '')
    if (once.has(key)) return
    once.add(key)
    list.push({ el: id(el), ...extra })
  }

  for (const el of targets) {
    /* the thing a finger has to land on, which for a wrapped tickbox is its label — see hitBox */
    const hit = hitBox(el)
    const r = hit.getBoundingClientRect()
    const name = (
      (hit.textContent || '').trim() ||
      hit.getAttribute('aria-label') ||
      hit.getAttribute('title') ||
      '(none)'
    ).slice(0, 22)
    const size = Math.round(r.width) + 'x' + Math.round(r.height)
    if ((r.width < SPACING || r.height < SPACING) && !inProse(hit))
      keep(out.tooSmall, hit, { name, size })
    else if (r.width < COMFY || r.height < COMFY) keep(out.snug, hit, { name, size })
    /* a control carrying no word, explained only by a tooltip nobody on a phone can open */
    if (needsAName(el)) {
      const label = (el.textContent || '').trim()
      keep(out.wordless, el, {
        name: label || '(nothing)',
        means: (el.getAttribute('title') || '').slice(0, 44),
      })
    }
  }

  /* the element itself counts when it is a scope — a bench whose own box runs off the edge is
     exactly the kind of thing this is for */
  const inside =
    root === document
      ? [...document.querySelectorAll('body *')]
      : [root, ...root.querySelectorAll('*')]
  for (const el of inside) {
    if (!shown(el)) continue
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    /* ⚠️ BOTH EDGES. This asked `r.right > W` only, and the asymmetry hid a real fault on
       3 Nov: the profile's activity panel is absolutely positioned and anchored by its RIGHT
       edge, so a wrong containing block put it at left: -149 on a 375 screen -- 149px of a
       privacy control off the side of the phone. Every figure here read zero, correctly by its
       own rules: nothing was past the right edge, and content off the LEFT creates no document
       scroll either, so `sideways` could not see it. It was found by measuring the box by hand,
       which is the step a sweep exists to remove.

       The same `width < W * 3` guard applies, for the same reason: a deliberately huge canvas or
       a horizontally scrolled strip is not a fault, and `scrollsX` excludes anything whose
       ancestor manages the axis. A negative `left` on something inside such a strip is how it
       works rather than how it breaks. */
    if (r.right > W + 1 && r.width < W * 3 && !scrollsX(el) && !once.has('o' + id(el))) {
      once.add('o' + id(el))
      out.offEdge.push({ el: id(el), right: Math.round(r.right) })
    }
    if (r.left < -1 && r.width < W * 3 && !scrollsX(el) && !once.has('l' + id(el))) {
      once.add('l' + id(el))
      out.offEdge.push({ el: id(el), left: Math.round(r.left) })
    }
    if (
      el.children.length === 0 &&
      el.clientWidth > 4 &&
      el.scrollWidth > el.clientWidth + 2 &&
      !scrollsX(el) &&
      cs.overflowX !== 'auto' &&
      cs.overflowX !== 'scroll' &&
      !ellipsedOnPurpose(el, cs) &&
      !once.has('c' + id(el))
    ) {
      once.add('c' + id(el))
      out.clipped.push({ el: id(el), text: (el.textContent || '').trim().slice(0, 30) })
    }
    if (!once.has('i' + id(el)) && scrollsXUnasked(el, cs)) {
      once.add('i' + id(el))
      out.insideOut.push({
        el: id(el),
        wide: el.clientWidth,
        by: el.scrollWidth - el.clientWidth,
      })
    }
    if (!once.has('u' + id(el)) && overgrownScroller(el, cs, W)) {
      once.add('u' + id(el))
      out.unbounded.push({
        el: id(el),
        wide: Math.round(el.getBoundingClientRect().width),
        screen: W,
        /* zero means the property is doing nothing at all — the box never got a width to
           overflow, which is the shape worth recognising at a glance */
        scrolls: el.scrollWidth - el.clientWidth,
      })
    }
    if (!once.has('p' + id(el)) && spillsUnmanaged(el, cs)) {
      once.add('p' + id(el))
      /* the widest child is what to go and look at — naming the container alone sends the reader
         hunting through its subtree for whichever thing could not shrink */
      let worst = null
      for (const kid of el.children) {
        const kr = kid.getBoundingClientRect().right
        if (!worst || kr > worst.right) worst = { right: kr, el: id(kid) }
      }
      out.spills.push({
        el: id(el),
        wide: el.clientWidth,
        by: el.scrollWidth - el.clientWidth,
        widest: worst ? worst.el : null,
      })
    }
  }
  return out
}

/**
 * Which rooms there are, asked of the page rather than written down here.
 *
 * ⚠️ THE LIST USED TO BE FIVE NAMES IN THIS FILE WHEN THE SITE HAD TEN ROOMS. Circuit, Ratings,
 * Investments, Sign in and Contact were never swept by anything, and nothing said so — a sweep
 * that reports "all clean" while skipping half the site is worse than no sweep, because it is
 * believed. Investments turned out to be holding seven controls two pixels under the bar, found
 * only because something else sent me into that room by accident.
 *
 * ⚠️ SO IT READS THE NAV, which is the same rule the rest of this project follows about lists:
 * CLAUDE.md says the one thing that does not belong anywhere is "a list that has to be maintained
 * by hand to stay true", and names an inventory that drifted in four weeks as the reason. A list
 * taken from the navigation cannot drift from the navigation. It also follows the VIEWER — sign
 * in and the admin and usage rooms appear, and get swept too, without this file knowing they
 * exist.
 *
 * ⚠️ AND IT READS WHAT THE NAV SAYS IT OFFERS, NOT THE LINKS IT HAPPENS TO DRAW. This walked
 * `nav a[href^="#"]`, which was every room for as long as every room had a link on the strip.
 * Then the strip grew groups (OPEN-DECISIONS §30b): a room under a ▾ is a link only while that
 * panel is open, and the ⚙ menu's places and the phone launcher's tiles are buttons. The same
 * call found two or three rooms, swept them, and reported the site clean — the first paragraph
 * of this note, a second time, with nothing in this file having changed. The strip now carries
 * the whole list as `data-places`, from the one list every nav draws from, so it is right at 375
 * where the strip itself is hidden; src/nav/NavStrip.test.tsx holds it to `navFor` for every
 * viewer there can be, and scripts/mobile-audit.test.mjs holds this to reading it.
 *
 * ⚠️ `#content` IS A SKIP LINK, NOT A ROOM. It is the first anchor on the page and it points at
 * the main element, so a naive sweep opens it first and audits whatever was already on screen.
 */
export const navRooms = (doc = document) => {
  const said = doc.querySelector('nav [data-places]')
  if (said) {
    const out = []
    for (const id of (said.getAttribute('data-places') || '').split(/\s+/))
      if (id && !out.includes('#' + id)) out.push('#' + id)
    if (out.length) return out
  }
  /* a build from before the strip said what it offers. The links are all there is to go on, and
     on a grouped strip that is a fraction of the rooms — so it is said, not passed off as the
     whole list */
  console.warn(
    'navRooms: the nav does not say what it offers (no data-places), so these are only the ' +
      'rooms it draws as links. On a strip with groups that leaves out every room under a ▾ ' +
      'and every place on the ⚙ menu.',
  )
  const out = []
  for (const a of doc.querySelectorAll('nav a[href^="#"]')) {
    const h = (a.getAttribute('href') || '').trim()
    if (!h || h === '#content' || h.startsWith('#content?') || out.includes(h)) continue
    out.push(h)
  }
  return out.length ? out : ['#home']
}

/** Walk the rooms and report each. Hash navigation, so the page never reloads out from under it. */
export async function auditRooms(rooms = navRooms()) {
  /* ⚠️ SAID BEFORE IT STARTS, AS A NUMBER. A sweep of three rooms and a sweep of thirteen both
     come back as a list of clean results, and nobody counts a list — which is how a sweep that
     had quietly shrunk to the strip's own links went on being believed. Read this line first. */
  console.log(
    'auditRooms: ' +
      rooms.length +
      (rooms.length === 1 ? ' room' : ' rooms') +
      ' to sweep — ' +
      rooms.join(' '),
  )
  const all = []
  for (const r of rooms) {
    location.hash = r
    /* ⚠️ LONG ENOUGH FOR THE LAYOUT TO STOP MOVING, and 1500 was not. Swept at 375 the home page
       reported five piano keys at 23px wide; opening that page on its own and measuring it gave
       36.72. Nothing was wrong with the page — the row had not finished laying out when the
       reading was taken, and a false positive from this file costs exactly what the header says:
       a checker that cries wolf is one nobody runs twice. */
    await new Promise((go) => setTimeout(go, 2400))
    all.push(mobileAudit())
  }
  return all
}

/**
 * The dev workbenches, and why they are not in the sweep above.
 *
 * ⚠️ THE NAV-WALK STRUCTURALLY CANNOT REACH THEM, for two separate reasons and both are worth
 * knowing. They are not in the nav, which is where `navRooms` gets its list — and more
 * awkwardly, `DEV_PREVIEW` in App.tsx is read at MODULE SCOPE, because the router normalises an
 * unrecognised hash before React mounts. So setting `location.hash` to a workbench does not
 * open one; it briefly shows the hash and then the router sends you home. A bench needs a real
 * page load, which ends whatever script asked for it.
 *
 * ⚠️ WHICH MATTERS BECAUSE THAT IS WHERE MOST OF THE CONTROLS LIVE. Swept by hand at 375 on
 * 6 Nov 2026: #dev-investments 159 controls, #dev-profile 89, #dev-review 88, #dev-admin 62,
 * #dev-usage 44 — about 440 between them. The nav-walk sees ONE control across those same five
 * rooms, the Investments page signed out, which is why `saw.thin` flags it.
 *
 * The list comes from App.tsx rather than from here, and scripts/dev-bench-sweep.test.mjs
 * asserts it matches the DEV_PREVIEW comparisons, so adding a workbench cannot quietly leave
 * it unswept.
 */
export function benchRooms() {
  const names = window.__devBenches
  if (!Array.isArray(names)) return []
  return names.map((n) => '#dev-' + n)
}

/**
 * ⚠️ SAYS WHAT TO DO RATHER THAN DOING IT, because the doing ends this script. Anything that
 * reloads the page cannot also report on what loaded, so the honest shape is a caller that takes
 * one bench at a time — the alternative is a helper that looks automatic, navigates, and returns
 * nothing.
 */
export function nextBench(done = []) {
  const left = benchRooms().filter((r) => !done.includes(r))
  if (!left.length) return null
  return {
    room: left[0],
    left: left.length,
    load: 'location.hash = "' + left[0] + '"; setTimeout(() => location.reload(), 50)',
    then: "wait for the load, then call mobileAudit(document.querySelector('.dev-bench'))",
    /* ⚠️ SCOPED, because a bench renders beside the room the router fell back to — home — and
       an unscoped call counts its 44 controls too. That is what made #dev-usage, #dev-park
       and #dev-swarm all report exactly 44 of 55 and look as though they had not rendered. */
  }
}

/**
 * Where a thumb cannot scroll the page.
 *
 * ⚠️ REPORTED AS "SCROLLING PAST A DEMO IS TRICKY — YOU HAVE TO SWIPE FROM ABOVE OR BELOW".
 * Anything with `touch-action: none` swallows a vertical swipe, which is right for a surface you
 * came to draw on and wrong for everything else. The home page had five such bands, each 86-94%
 * of the screen and ~168px tall, because a rule reasoning about the scribble pad also listed
 * `.hag-art` — the shared class on EVERY tile picture, including decoration with no handler.
 *
 * ⚠️ SO THE TEST IS NOT "IS IT none", IT IS "IS IT none SOMEWHERE NOBODY MEANT". Judge each hit
 * by whether the thing under your thumb is the thing you came to touch: the paint canvas, the
 * piano and the scribble pad all report here and all should.
 */
export function deadBands() {
  const out = []
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const ta = cs.touchAction
    if (ta === 'auto' || ta === 'manipulation' || ta.startsWith('pan-y')) continue
    const r = el.getBoundingClientRect()
    /* only wide, tall things on a page that actually scrolls can strand somebody.
       `clientWidth` rather than `innerWidth` for the reason written up in mobileAudit above: in
       the Browser pane the two disagree by the emulation's scale factor, and a "half the screen"
       threshold measured against the wrong screen lets through exactly the big panels this is
       looking for. */
    const vw = document.documentElement.clientWidth
    if (r.width < vw * 0.5 || r.height < 40) continue
    out.push({
      el: el.tagName + '.' + (typeof el.className === 'string' ? el.className.split(' ')[0] : ''),
      size: Math.round(r.width) + 'x' + Math.round(r.height),
      shareOfWidth: Math.round((r.width / vw) * 100) + '%',
      touchAction: ta,
    })
  }
  const once = new Set()
  return {
    scrolls: document.documentElement.scrollHeight > innerHeight + 40,
    bands: out.filter((x) => (once.has(x.el) ? false : (once.add(x.el), true))),
  }
}

/**
 * Which CSS rule actually sets a property on an element.
 *
 * ⚠️ `if (rule.cssRules)` IS NOT HOW YOU TELL A GROUP FROM A STYLE RULE, and believing it cost
 * two wrong diagnoses in one sitting. Chrome's CSSStyleRule implements CSSGroupingRule now, for
 * CSS nesting — so every plain rule HAS a `cssRules`, an empty list, which is truthy. A walker
 * branching on it recurses into nothing and never looks at the rule itself, then reports that
 * no rule sets the property while the computed value plainly says one does. Check `.length`.
 */
export function whoSets(el, prop) {
  const found = []
  const walk = (list, cond) => {
    for (const r of list) {
      if (r.selectorText && r.style && r.style.getPropertyValue(prop)) {
        for (const sel of r.selectorText.split(',')) {
          try {
            if (el.matches(sel.trim()))
              found.push({ sel: sel.trim(), cond, value: r.style.getPropertyValue(prop) })
          } catch {
            /* a selector this browser cannot parse cannot be the one that matched */
          }
        }
      }
      if (r.cssRules && r.cssRules.length) walk(r.cssRules, r.conditionText || cond)
    }
  }
  for (const sheet of document.styleSheets) {
    let rules
    try {
      rules = sheet.cssRules
    } catch {
      continue /* another origin's stylesheet is not readable, and is not ours */
    }
    walk(rules, '')
  }
  return {
    computed: getComputedStyle(el)[prop] ?? getComputedStyle(el).getPropertyValue(prop),
    inline: el.style.getPropertyValue(prop) || null,
    rules: found,
  }
}
