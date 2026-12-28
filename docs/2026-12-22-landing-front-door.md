# The signed-out front door, rebuilt (22 Dec 2026)

Three branches, stacked, one pull request each (#586, #593 and #595). They were built and reviewed
as drafts, and merged in that order on 25 Dec 2026, at Evan's word:

| Part | Branch                        | What it is                                                    |
| ---- | ----------------------------- | ------------------------------------------------------------- |
| 1    | `landing/part1-front-door`    | The audit, the new layout, the page's metadata, and its tests |
| 2    | `landing/part2-live-previews` | The showcase cards become things you can play with            |
| 3    | `landing/part3-review-pass`   | An independent review, and a fix for everything it found      |

A fourth branch follows them, `landing/part4-snake-and-polish`: the fix Evan asked for on 24 Dec
(the small snake holds still under less motion) and a polish pass at three screen sizes. It is a
pull request of its own (#602) and was not one of those three. Its notes are "Part 4" below. On the
night of the 25th Evan asked for it to be merged as well, once a fault it had on phones was fixed.

Where these notes compare the page with `main`, they mean `main` as it was before any of this
(277726e5), unless they say otherwise.

The choices that are Evan's rather than mine are in `docs/OPEN-DECISIONS.md` §43, each with the
default taken and how to reverse it.

---

## Part 1 — what was wrong with the first impression

Read from the code and looked at in the Browser pane at 1440, 820, 375 and 320.

1. **The largest words on the page were a joke only some visitors could read.** The headline began
   "The internet’s number-one Claude Maxer." A grandparent does not know what Claude is; a hiring
   manager does not know it is a joke.
2. **The two best things on the site were not on its front page at all.** Nothing mentioned that
   you can draw a creature, draw it a park and walk it round with your friends, and nothing
   mentioned the Lab.
3. **The page never said what is in here.** A visitor had to scroll through nine demos to work out
   what kind of site this is.
4. **On a laptop the top of the page was half empty**, and the three buttons sat below the first
   screen at 1440×900.
5. **Everything had the same weight.** Nine demos in three runs with headings the same size as
   their captions; nothing said "start here".
6. **Nothing said where the account line is.** Some rooms need an account and some do not, and the
   page left a visitor to find out by being stopped.
7. **What a link to the site shows was out of date or missing.** Two different descriptions,
   neither mentioning minions, the park or the Lab; no large card on X; an invalid
   `<link rel="robots">`; a sitemap listing two rooms that no longer exist; and a blank page for
   anybody with JavaScript off.

## Part 1 — what changed, and why a visitor will notice

**The top of the page.** The headline is "Creating fun tools that anyone can use, together." Under
it, one line says what is here: "a workout league, film and game ratings, a paint studio, a synth,
minions you draw and a park to walk them in, and a lab full of toys." On a laptop the words and
the three buttons are on the left and the playable keys are on the right, all on the first screen.
On a phone the order is name, headline, buttons, keys. (Part 4 put the sentence back above the
buttons, on a phone tall enough for both, and turned "a synth" into "an instrument to play".)

**"Start here": draw a minion, draw it a park, walk in together.** Three numbered steps, each with
a picture and a door into the room that does it. The pictures are not screenshots:

- Step 1 shows a small creature drawn by the same code that draws every minion on the site. Its
  layers are called `tail`, `wing`, `ear` and `eye`, and beside it the page says what each of those
  names does — wags, flaps, twitches, blinks — in the rig's own words, held to the rig by a test,
  so the copy cannot drift from what a minion really does.
- Steps 2 and 3 show a small hand-drawn park, stored in the same format a real map is, with three
  minions standing in it: two small ones and a big one, the boss.
- Step 3 says the one thing a visitor needs before pressing: "Walking in needs an account. Drawing
  does not." (Part 3 made that "Walking in needs an account, and accounts are by invitation.
  Drawing is open to everyone.")

**The Lab.** "A room of small things to poke at", with what is actually in it named in ordinary
words, and a picture of soap bubbles whose colours are worked out by the Lab's own physics rather
than chosen (`src/site/bubblePaint.ts` calls `filmColour` from `src/gpu/bubbles.ts`).

**What a shared link shows.** One description everywhere, a large card on X, structured data
saying whose site this is, a sitemap with the one address the site has, and a readable page for a
visitor with JavaScript off.

**Nothing was removed.** The nine existing demos, the about section and the closing section are
all still there, under the two new features.

## Part 1 — updated 23 Dec: the pictures are fetched

`main` moved while this was open. It now keeps the minion painter out of the first download
(`docs/OPEN-DECISIONS.md` §41), and `scripts/boot-graph.test.mjs` fails if it comes back. This
page imported the painter by name, to draw its creatures and its park, so merged with `main` it
put the painter back in front of every visitor's first paint and turned that test red.

So the page is in two pieces now. Its boxes, names, words and buttons are in the first download.
What needs the painter is one file, `src/site/drawn.tsx`, fetched a moment later through the
retry every room uses, into boxes that are already the right size. The rig's answers the page
needs first (how big a creature's box is, how much room its ink needs, what each named layer
does) are written down in `src/site/sampleMinion.ts` and held to the rig by `showcase.test.ts`.
If the fetch fails, the page is the same page with empty boxes.

What a visitor downloads before the page can appear, built on one machine with one `.env.local`,
gzipped size in brackets:

| Build                                       | Script            |
| ------------------------------------------- | ----------------- |
| `main` (277726e5)                           | 309,589 (102,135) |
| This part merged with `main`, painter named | 357,598 (120,362) |
| This part, with the pictures fetched        | 322,048 (106,686) |

The pictures are five small files asked for together, 37,406 bytes in all. The largest is the
stroke painter, the same file the paint room uses.

Two tests hold it. `landing.boundary.test.ts` fails if anything under `src/pets/` or `src/draw/`
is imported by name from the page. `landing.pictures.test.tsx` is the page before its pictures
arrive, as they arrive, and when they never do. 35 deliberate faults were put in and taken back
out, and 34 turned a test red at the first asking. The other showed a real gap: nothing could see
whether a drawn creature is padded by the room that was measured for it, because the test canvas
measures nothing. There is a test for that now, and the fault turns it red.

Checked in the Browser pane on the dev server: the four creatures are drawn, the sample at 139 by
144 as before, both parks are painted, and the pictures' file is asked for once.

## Part 1 — what was verified, and how

**In the Browser pane**, with `scripts/mobile-audit.js`. The checker was made to speak first: with
two 16×16 buttons and a 600px child in a 120px box added to the page it reported `tooSmall 1`,
`spills 9`, `sideways 308`, `offEdge 13`, and went back to zero when they were removed.

| Width      | Controls examined | Sideways scroll | Off the edge | Spills | Under 24px                 |
| ---------- | ----------------- | --------------- | ------------ | ------ | -------------------------- |
| 320        | 57                | 0               | 0            | 0      | 0                          |
| 375, touch | 57                | 0               | 0            | 0      | 0                          |
| 820, mouse | 60                | 0               | 0            | 0      | 16 (see "left for Part 3") |
| 1440       | 60                | 0               | 0            | 0      | 0                          |

Three things the first run of that audit found, all fixed in this part:

- **A creature's ink hung 12px outside its own box** at 320. `PetView` draws on a canvas wider
  than the creature so a wing has room to swing, then pulls it back with negative margins. The
  wrapper is now padded by exactly that room.
- **The boss stood 3px outside the park** at 320, because it was sized in pixels. Who stands in the
  park is now sized as a share of the park's width, so the scene is the same picture at any size.
- **At 820 each step's picture was 705px wide and 441px tall** with a 124px creature in it. Between
  a phone and three columns, a step is now a row: picture on the left, words on the right. The
  feature went from roughly three screens to 813px.

On a 1440×900 laptop the hero is 604px tall and the buttons end at 532px. At 375×812 the buttons
are at 207–293px, the toy starts at 317px and its keys at 428px.

**In tests** (`npm run test`), six new files under `src/site/`:

| File                       | What it holds                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `landing.meta.test.ts`     | `index.html`, the sitemap, robots.txt and the manifest say one thing, and it is what the app says         |
| `showcase.test.ts`         | Every door opens the room it names; the sample minion is a real rig; the copy names real toys, no jargon  |
| `landing.a11y.test.tsx`    | One h1, no skipped heading level, every link and button named, no two doors alike, no members' tile shown |
| `landing.320.test.tsx`     | One column on a phone, a row on a tablet, three on a laptop; nothing in `landing.css` a phone cannot give |
| `landing.boundary.test.ts` | What the page imports: no package but React, no room, no saved work, no way to reach an account           |
| `bubblePaint.test.ts`      | The bubbles obey optics: quarter-wave films reflect hardest, a film with no thickness reflects nothing    |

Every one was made to fail once: 68 deliberate breakages across the six files, each put back from
a copy held in memory, and each turned its test red. Two more did not at first, and both were the
test's fault — a storage spy that could not see a read, and a bound on the boss's size loose
enough to pass the bug it was written for. Both tests were rewritten and then failed properly.

**Not verified here, and why:**

- **Firefox and Safari.** The pane is Chromium. The new art is plain 2D canvas and the layout is
  grid and flex, with `color-mix()` for two tints and `text-wrap: balance` on two headings (both
  degrade to an ordinary colour and an ordinary line break). Worth a look in both.
- **Reduced motion, by eye.** The pane cannot emulate it. A test counts animation frames instead:
  under reduced motion a minion on this page asks for none.
- **What a link preview really looks like.** That needs the deployed page, and the platforms cache
  what they fetched last time.
- **The Lab itself.** Its door is checked by its address and by a test. It was not opened in the
  pane, because the dev build here talks to the real backend.

## Left for Part 3, and what became of it

- The skill chips in "About me" were 23px tall with a mouse, a pixel under the 24px floor. Fixed in
  Part 3: they have a floor in pixels.
- "Skip to content" from a room other than home: still as it was, in OPEN-DECISIONS §43. It is in
  `src/App.tsx`, which this work does not touch.
- Contrast ratios, the built bundle's weight, and a second pair of eyes on all of the above: Part 3,
  below.

## Part 2 — two things on the front door you can play with

Part 1 put the minion loop and the Lab on the page as pictures. Part 2 makes two of those pictures
answer when they are pressed. Both are the real mechanic at a small size, not an animation of it.

**1. The sample minion's layers are switches.** Step one says a layer called `wing` flaps. The
four names beside the creature are buttons now: press `wing` and the wing is rubbed out, press it
again and it is drawn back, flapping. The names are the drawing's own layer names and the verb
beside each is the rig's (`PART_DOES` in `src/pets/rig.ts`), written down beside the sample and
held to the rig by a test, so the page cannot show a part the paint room would not move. A
rubbed-out layer is painted in invisible ink rather than removed:
a minion is cropped to its own ink, so removing strokes would make what is left jump and grow at
the moment of the press.

**2. The Lab's bubbles can be blown and popped.** Hold the sky and a bubble grows on your finger;
let go and it leaves the way your finger was moving; tap one and it bursts. Two buttons under the
sky do the same for a keyboard, "Blow a bubble" and "Pop one", beside a count of how many are in the
air, and each says what it did to a screen reader ("Blew a bubble. 7 in the air."). Every frame is
`stepBubbles` from `src/gpu/bubbles.ts`, the function the Lab's own toy runs, and every colour is
the Lab's thin-film sum. It is not the Lab's renderer: that one shades each pixel on the graphics
card, and a front page should not ask a visitor's browser for that before it has shown them
anything. Both toys carry the `PREVIEW` tag the page's other demos do.

What they cost, and when:

- **Nothing while nobody is looking.** The clock runs only while the sky is on screen.
- **Nothing at all under reduced motion.** No clock is started. The sky is a picture that changes
  when it is pressed: a tap sets a bubble down, a tap on a bubble takes it away, and the hint
  under it says so in words that are true for that visitor.
- **No new download.** `src/gpu/bubbles.ts` imports nothing, and the page's import walk
  (`landing.boundary.test.ts`) still finds no package but React and no room behind an account.
- **A phone can still scroll.** The sky is `touch-action: pan-y`: up and down is the page's.

The walkable park that was sketched for this part was dropped for time. Step three is still a
picture, and says walking in needs an account, which is true.

## Part 2 — what was verified, and how

**In the Browser pane** (Chromium). The pane fired no animation frames while hidden (0 in 400ms,
measured again today), so the page's clock was stood in for with a timer, as CLAUDE.md describes.

| Width      | Controls examined | Sideways scroll | Off the edge | Spills | Under 24px                      |
| ---------- | ----------------- | --------------- | ------------ | ------ | ------------------------------- |
| 320        | 64                | 0               | 0            | 0      | 0                               |
| 375, touch | 63                | 0               | 0            | 0      | 0                               |
| 820, mouse | 63                | 0               | 0            | 0      | 16 (the skill chips, as before) |
| 1440       | 63                | 0               | 0            | 0      | 0                               |

The checker was made to speak first: a 16px button and a 600px strip put into the row under the
sky gave 1 too small, 7 spills, 253px of sideways scroll and 12 things off the edge, and all four
went back to zero when they were taken out. A switch is 36px tall on a touch screen and 28px with
a mouse; the two buttons under the sky are 36px on a phone and 41px on a laptop.

- Pressing `wing`: the button says it is not pressed, the picture's label reads "A sample minion
  with no wing", the painted pixels drop from 10,620 to 9,417, and the picture's box is 139 by 144
  before and after. Pressing it again puts all of it back.
- Holding the sky at 320: the count goes from 6 to 7 while held and stays 7 once let go, and the
  lit pixels of the canvas go from 47,194 to 81,639.
- **With a real keyboard.** Enter on the focused `wing` switch rubs the wing out and leaves the
  focus where it was; Space draws it back; Tab moves on to `ear`, with a 2px green focus ring.
- **With less motion asked for**, through the site's own setting (the pane cannot emulate the
  operating system's): no animation frame was requested anywhere on the page in four seconds, the
  sky's pixels held still, and the count still went 6, 7, 6, 7, 6 as the sky was tapped, a bubble
  was tapped, and each button was pressed. The hint read "Tap the sky for a bubble."
  **Corrected 24 Dec:** that count missed the small snake among the demos. It was there before
  this work, it runs whenever it is on screen, and it does not hold still for this setting. It
  was measured on Part 3 and is parked for Evan there, as §43e of `docs/OPEN-DECISIONS.md`.
  (Evan asked for the fix on 24 Dec, and Part 4 below is it.)
- **Found by looking, and fixed.** On a wide screen the sky thinned out to three small bubbles in
  one corner: a breath was sized in pixels, the sky only refilled below three, and a resize left
  every bubble where the smaller sky had been. A breath is a share of the sky now, the sky keeps
  itself at five, and a resize carries every bubble with it. Left alone for half a minute at
  1440 it held five, spread across the sky.
- **Found by looking, and fixed.** The four switches read as the labels they used to be. They
  have a faint edge at rest now, and a dashed one when their layer is rubbed out.
- **Found by measuring, and fixed.** The verb in a switch ("wags") was 4.25:1 against its panel,
  under the 4.5 small text needs: muted text had been 4.74:1 there, and the tint that makes a
  switch look pressable took it under. It is most of the way to the text colour now, about 8:1.
  With that fixed, every piece of text on the page that is not inside a decorative mock-up was
  measured in the dark theme: 123 examined, none under what it needs, the lowest 4.74:1.
- **What a bubble costs to paint**, timed here on a desktop: 1.70ms to bake one bubble's picture
  and 0.005ms to stamp it once baked. A draining bubble is baked about four times a second.

**Tests** — 53 new, 227 in `src/site` in all:

| File                    | What it holds                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| `bubbleToy.test.ts`     | A press, a drag, a release, a breath and a pop, each passed through the Lab's own step; a hidden layer          |
| `landing.live.test.tsx` | Both toys driven as a visitor drives them: finger, keyboard, reduced motion, off screen, and the wiring         |
| `landing.320.test.tsx`  | Added: the toy row wraps, the switches stack, a switch is at least 32px on a phone, the sky leaves scroll alone |

Every one was made to fail once: 52 deliberate breakages, 43 in the two toys and 9 in the
stylesheet, each put back from a copy held in memory. 51 turned a test red at the first asking
and one did not, which is the last of the five faults all this found, every one of them in the
tests:

- The test's stand-in for `cancelAnimationFrame` cancelled nothing, so a loop the page had torn
  down kept painting the drawing it was started with. It read as a wing that never came back.
- Nothing checked that pressing a switch changes the drawing: the label and the button are words
  about the picture. A test now reads the opacity the painter is handed for every stroke.
- happy-dom cannot weigh a media query with a comma in it, and the comma is the point of
  `(max-width: 40rem), (pointer: coarse)`. That one check reads the stylesheet instead; the real
  browser measured the size itself.
- Two assertions were missing: that a dragged bubble is where the finger left it, and that the
  "Pop one" button with nothing to pop is marked unavailable without being disabled, which would
  throw a keyboard's focus off it.
- The count a button speaks could not be told from one that included a bubble still bursting,
  because the test never pressed a button while one was. It does now.

**Not verified here, and why:**

- **A real finger.** The presses were synthetic pointer events. That a swipe up over the sky
  scrolls the page is `touch-action: pan-y` doing its job, and is worth one try on a phone.
- **Firefox and Safari**, for the same reason as Part 1.
- **The operating system's own reduced-motion setting.** The site's setting was used instead; both
  go through the same function, and a test counts the animation frames under the system's.
- **The light and alt themes.** Everything above was looked at in dark, and a first visit in a
  browser set to light gets the light theme. The same measurement there says the accent-coloured
  small text is under 4.5:1 in both: the door links, which are not new, and the eyebrows over the
  two features, which are. Part 3 started there, and fixed it.
- **A slow phone.** The 1.70ms above is this desktop. A phone several times slower would spend
  several milliseconds of a 16ms frame on each bake. Part 3 made the bake forty times cheaper.

## Part 3 — an independent review, and a fix for everything real it found

Two reviewers who had not seen the work went over the front door, the page was measured in all
three themes instead of the one it was built in, and `main` moved underneath it twice. This is
what that turned up. Every fix has a test that was made to fail once.

**Found by measuring the page in the light and alt themes.** It was built in dark and only ever
looked at there, and a first visit gets the light theme whenever the visitor's system is light.

- Every small word in the accent colour was too faint: the feature labels and the "Open … →"
  doors as low as 2.6:1 in light and 2.3:1 in alt, the link in the hero's first sentence 2.95:1.
  Text that size needs 4.5:1. The page has an ink of its own now, the accent mixed toward the
  text colour until it passes. The lowest anything on the page reads is 4.52:1 in light, 5.11:1
  in alt and 4.86:1 in dark (OPEN-DECISIONS §43h).
- "drag here" on the scratch pad was muted and 55% see-through as well, 2.4:1 to 3.1:1 in every
  theme. It is solid now, 5.6:1 or better.
- The name of a part switched off on the minion was 4.0:1 over a ruled line, and the keyboard
  ring was 2.6:1 against the light theme's tinted panels where a ring needs 3:1. Both fixed.
- A skill chip was 23px tall in a tablet-width window with a mouse. It has a floor in pixels.

**Found by the reviewers.**

- The site's own "reduce motion" switch emptied two pictures: the profile preview's four looks
  and the visualiser's rings were hidden until an animation showed them, and the switch cut the
  animation short. An empty box 799 by 236. They get the still picture now.
- Printing from the dark theme was near-white words on white paper: 153 of 184 pieces of text
  under 4.5:1, the headings at 1.15:1. Paper gets the light theme's colours (§43i).
- "See my work" moved the screen and left the keyboard at the top of the page, and went on
  gliding for somebody who had asked for less motion. The heading takes the focus now, and the
  scroll asks first.
- Pressing a skill told a screen reader "pressed" and nothing else; the park with three minions
  in it was read out as four pictures; the sky went on being called soap bubbles with none left
  in it; and two buttons took their finger size from the screen's width, so a tablet in the hand
  got the mouse's. All four fixed, the last by asking it of every control on the page.
- A press on the sky that turned out to be the start of a scroll left a bubble behind. It is
  taken back now.
- Between a phone and a laptop, at about 600 and 880 wide, the four switches wrapped onto two
  lines and their sheet cut them off, 8px at the top and 8px at the bottom. The page had been
  checked at 320, 375, 820 and 1440, and the sheet is at its narrowest in between. The creature
  takes a share of its sheet now, and the sheet grows instead of cutting.
- Words: layer names are quoted, since they are words you type; a park is said to be a map before
  the door says "Make a map"; and accounts are said to be by invitation, which they are.
- The test that holds the signed-out line could be fooled. It followed what the page imports and
  checked the names, and one reviewer found 46 modules that touch storage or the network and
  could have been imported with every assertion green. It now reads each file the page imports
  for what it does: a reach to this browser's storage or to the network. The whole answer is two
  entries, the "reduce motion" switch and the retry that fetches the pictures.

**Found by timing it.**

- A bubble's picture cost 1.52ms each time one was needed, about four times a second for a
  draining bubble. It costs 0.038ms now: where a pixel is never changes, so that is worked out
  once per size and the colour comes from a table.
- Measuring a creature for the first time took about 20ms, and the page measured its creatures
  while it was being drawn. Each now waits its turn for a quiet moment, one at a time, in a box
  that is already the right size.

**Found when `main` moved.** `main` now keeps the minion painter out of the first download
(OPEN-DECISIONS §41) and has a test that fails if it comes back. The front door imported the
painter by name, to draw four creatures and a park, so merged with `main` it put the painter back
in front of every visitor's first paint and turned that test red. Now the page's boxes, names,
words and buttons are in the first download and the drawing is fetched a moment later
(`src/site/drawn.tsx`), into boxes that are already the right size. If it never arrives the page
is the same page with empty boxes (§43l).

What every visitor downloads before the page can appear, built on one machine with one
`.env.local`, gzipped size in brackets:

| Build                                  | Script            | Styles           |
| -------------------------------------- | ----------------- | ---------------- |
| `main` (277726e5)                      | 309,589 (102,135) | 268,747 (50,298) |
| All three parts, painter still by name | 365,157 (123,173) | 277,257 (52,160) |
| Part 1                                 | 322,048 (106,686) | 274,363 (51,480) |
| Part 2                                 | 327,658 (108,727) | 275,391 (51,653) |
| Part 3, which is all three             | 329,845 (109,495) | 277,257 (52,160) |

So the whole front door adds 20,256 bytes (7,360 gzipped) of script and 8,510 (1,862) of styles
to the first download, and fetching the pictures took 35,312 bytes (13,678 gzipped) back out of
it. The pictures are four small files asked for together, 37,194 bytes (15,536 gzipped) in all:
the page's own drawing code, `PetView`, the rig, and the stroke painter, which is the same file
the paint room uses. (On Part 1 alone they are five: a 159-byte piece is split out on its own.)

### Part 3 — what was verified, and how

**Tests.** `src/site/` had 14 test files and 389 tests by then. They pass together with `main`'s two
guards, on the first download and on motion, and the whole suite runs before every push. Each new
test was made to fail once, by a deliberate fault that was then put back: 41, 63, 37 and 29 in
the four commits of the review, and 97 in the fetched pictures across the three branches. Six
were not caught at the first asking:

- One showed a gap that was closed in the same commit. The reduced-motion tests sent only a
  click, and a sky that also acted on the press passed them.
- One is held by a different test file from the one that was asked.
- One is right to pass: `main`'s own guard names two files and not the rig, and the page's own
  test is what holds the rig out.
- Three were one gap, found on Part 1 and again on Part 3: nothing could see whether a drawn
  creature is padded by the room that was measured for it, because the test canvas measures
  nothing. Both branches have a test for it now, and all three faults turn it red.

One push was refused by the gate, which is the gate working: a new test called the browser's
reduced-motion query directly, which only `src/ui/motion.ts` may do. It had been checked with the
landing tests alone, and the rule lives in `scripts/`. Nothing went out, and the call is gone.

**In the Browser pane** (Chromium), on the dev server and on the real built bundle:

- At 320, 375 with touch, 600, 820, 880 and 1440, in all three themes, with
  `scripts/mobile-audit.js` made to name an injected fault before its zeros were believed. After
  the pictures were fetched, again at 320 and 375: 63 controls examined, nothing too small, off
  the edge, clipped or spilling, and no sideways scroll.
- **The pictures held back for six seconds**, on the built bundle. While they were on their way:
  four waiting creatures, each with its name and its final size, two parks with their grass and
  their names, and the four switches. When they arrived: every box, every heading and the height
  of the page exactly where they were.
- **The pictures refused**, on the built bundle. After the retries the page still had its four
  boxes and both parks at the same sizes, one heading, the same height, no error card, and `wing`
  still pressed and renamed its picture.
- A creature's box is the same to the pixel before and after it is drawn, at every size from 12
  to 400 and for all 48 pictures the switches can make: 18,672 of 18,672.

**Not verified here, and why:**

- **Firefox and Safari.** The pane is Chromium.
- **A real finger, a slow phone, a real screen reader and a real printer.**
- **The operating system's reduced-motion setting.** The site's own switch was used; both go
  through one function, and tests count the animation frames under the system's.
- **How long the pictures take on a real connection, and whether anything visibly shifts.** The
  pane was hidden while this was measured, and a hidden pane reports no paint times and no layout
  shifts at all. Positions were compared before and after instead.
- **One trap worth knowing before measuring motion in the pane again.** The first time a large
  canvas is read back, the reading differs from every later one, with nothing having moved: both
  parks and the sky "changed" once, at whatever moment they were first read. Throw the first
  reading away, and keep a picture that never moves as the control.
- **The Lab itself.** Not opened in the pane, because the dev build here talks to the real backend.

## Part 4 — the small snake holds still when asked (24 Dec 2026)

On its own branch, `landing/part4-snake-and-polish`, as a pull request of its own (#602). It was
not one of the three merged on 25 Dec.

**What was wrong.** §43e, found on Part 3 and parked there because Snake's files were not that
work's to edit. On a page set to "reduce motion" the creatures, the bubbles and the strings held
still, and the small snake among the demos went on playing itself: `src/site/HomeSnake.tsx`
started its loop whenever it was on screen and never asked. On 24 Dec Evan asked for the fix.

**What it does now.** For a visitor who asked for less motion, through the system's setting or
the site's own switch, the board has no clock at all: no animation frame, and no look once a
second either. It is a picture of a snake and an apple, and a press moves the snake one square:
an arrow key, or a tap toward where it should go. A held key counts once. It is still the game,
a square at a time, so it can be walked onto the apple, where it grows, or into the wall, where
it starts over. Flipping the switch with the page open stops the snake where it is, and flipping
it back sets it playing again from there.

Two sentences changed with it, because both said "playing itself" to somebody for whom it is
not: the board's own label, which a screen reader reads, and the line under "Play Snake". Each
has a second wording now and the visitor gets the one that is true for them.

The other way to do it was to start the loop at the first press. It was not taken: six seconds
after the last press the board takes itself back and plays on, which is the thing that visitor
asked it not to do. That choice is Evan's to overturn, so it is §43m.

### Part 4 — what was verified, and how

- **`src/site/landing.snake.test.tsx`, 22 tests when it was written.** happy-dom paints nothing, so
  the canvas there is a pen that writes down the squares it is asked to draw, and where the snake
  is, is read off the board's own drawing. 30 deliberate faults were put into the snake, the page,
  the caption and the motion module, one at a time. Every one turned a test red at the first asking,
  and each of the 22 tests failed at least once.
- **One of those tests is about the whole page.** With less motion asked for, nothing on the front
  door asks for an animation frame after its first second. Take the snake's fix out and it fails;
  its control, with motion allowed, counts frames still arriving.
- **In the pane at 1280 by 860**, on the dev server, with the site's own switch (the pane cannot
  emulate the system's setting; the tests cover that one with a stand-in). Each reading is the
  board's own pixels, 700ms apart, the first one thrown away:

  | What was done                              | What the board did                                 |
  | ------------------------------------------ | -------------------------------------------------- |
  | Motion allowed                             | 5 readings, 5 different pictures                   |
  | "Reduce motion" switched on, page open     | 5 readings, 1 picture; label and line both changed |
  | A real tap three squares above the head    | Head from (23, 4) to (23, 3), and there 1.5s later |
  | A real press of the left arrow             | (23, 3) to (22, 3), and there 1.5s later           |
  | Left, left, up                             | (22, 3) to (20, 2): three presses, three squares   |
  | Down, which is straight back               | Nothing                                            |
  | The page loaded with the switch already on | A snake and an apple, not an empty box             |
  | The board made narrower, 707 to 554 wide   | Cleared by the resize and drawn again in one go    |
  | "Reduce motion" switched off again         | 5 readings, 5 different pictures                   |

  The arrow keys never changed the room: the address stayed `#home` through all of it.

- **Two things about the pane, for whoever measures here next.** It was hidden, and a hidden pane
  renders nothing: `requestAnimationFrame` gave 0 frames in 600ms. Left like that, "the snake
  holds still" would have been true of everything on the page. So the page's own
  `requestAnimationFrame` was stood in with a timer, from a script element (the pane's console is
  a world of its own and cannot reach the page's), and the first row above is the proof that the
  reading can see movement. And `resize_window` moved the layout but the browser's own `resize`
  event and `ResizeObserver` never arrived, because both are part of rendering. The narrower
  board above was a `resize` event sent by hand.
- **Not verified.** The operating system's setting on a real machine; a finger on a real phone; a
  screen reader reading the new label; Firefox and Safari.

## Part 4 — the polish pass (24 Dec 2026)

The second half of the same branch, and the second thing Evan asked for on 24 Dec: one pass over
the page for the people who are not technical, on a desktop (1280 by 860), a tablet and a phone
(360 by 800), asking whether a first visit makes sense, what it costs to download, and whether
anything runs off the side.

Nothing runs off the side at any of the three. What the pass did find came mostly from three
places the first three parts had not looked: the toys in the **light** theme, which is what a
first visit gets on any device set to light; the page **before the app has arrived**; and the
**addresses that lead to it**.

**What a visitor will notice.** The ones with a § have a paragraph in `docs/OPEN-DECISIONS.md`,
with the old state measured and the way back.

- **The page appears sooner, and stays where it appeared.** On a slowed phone the first words come
  at 2.2 seconds, where the site took 2.35 before any of this. And everything on the page used to
  move by five or six pixels just after it appeared. "The first words, sooner" below has both.
- **On a phone, the sentence that says what this is comes before the toys.** At 360 by 800 it was
  1,062px down, under both of the things it is about. It is under the heading now. The keys are
  still on the first screen, with as much of the note grid as the phone's browser leaves room for
  (§43n).
- **The scribble pad and the small snake can be seen on a light page.** Their colours were chosen
  on the dark one: on the light, the pad's yellow was 1.02:1 against its own ground and the
  snake's head was fainter than its body (§43t).
- **A light device gets a light page from the first moment**, where it used to get a dark one that
  turned white when the app arrived (§43x).
- **Doors open what they say.** "Play now" opened a menu of games. "Decide what to watch" promised
  a list that left the public board in October, and opened an empty page (§43s).
- **"What went into Multiplayer Snake" looks like something that opens.** On a phone its triangle
  had been taken away by the rule that made it tall enough to press, and on a tablet it was not
  that tall: 24px, where a phone's is 40.
- **The wheel on that Ratings tile is a wheel at every width.** On a tablet its top and bottom
  were cut off flat and the pointer that says where it landed was outside the picture.
- **A mistyped address gets a page of this site's own**, with a way to the front page on it, where
  the host's grey one had none (§43y).
- **Two quick presses no longer end the small snake's game.** Up and then Left, while it is heading
  right, used to. The first counts now, and Left has to be pressed again a square later (§43o).

**What only some visitors will.**

- The scribble pad stops drawing for itself when "reduce motion" is switched on with the page
  open. It used to stop only for a page loaded that way: its loop went on asking the question it
  had been started with.
- The hero's twelve keys have twelve names. A screen reader was told "Play C" three times (§43u).
- The arrow keys are only promised once the board has been tapped, because until then they change
  rooms. And an arrow pressed with Alt, Ctrl or Cmd is left to the browser, where the board used
  to swallow Alt and Left, which is Back.
- The profile tile no longer says "Four of the looks, cycling" to somebody for whom it shows one.
- A synth file that fails to arrive is silence, where every press of a key raised an error; and
  the note grid no longer asks for that file before anybody has touched anything (§43v).
- In canvas mode each project's window opens on its write-up, where it held one folded line, and
  the Intro window has no button that does nothing (§43z).
- Every button on the page is in the page's own typeface. A browser gives a button one of its own
  unless it is told not to, so "See my work" was in Arial beside a "Get in touch" that was not. In
  Firefox on Windows that made the row of buttons too wide for its place at 1280, and the two icons
  dropped onto a line of their own.
- With Windows' high contrast on, which throws away every fill, "See my work" and the two buttons
  under the sky were loose words, and nothing showed which question was open or which skill was
  pressed. The buttons have an edge there now, and what is chosen is in the visitor's own colours.
- With a tune playing, choosing another of the site's themes left the bars under the keys in the old
  colour, beside strings in the new one. They change together.
- On a touch screen the first tap on the hero asks for sound again as the finger lifts, which is the
  moment a browser allows it (§43w).

### Part 4 — the first words, sooner (25 Dec 2026)

Found while measuring what this page costs. Three builds, made from the same folder and loaded in
turn, seven times each, in Chrome on a window of 360 by 800, over a slow 4G line and with the
processor slowed four times. When the first words were painted:

| Build                          | Middle of seven | All seven      |
| ------------------------------ | --------------- | -------------- |
| `main` (277726e5)              | 2,348 ms        | 2,340 to 2,356 |
| This branch, before this       | 2,648 ms        | 2,624 to 2,672 |
| This branch, drawn in two goes | 2,212 ms        | 2,200 to 2,216 |

So the rebuilt page had been making a slow phone wait 0.3 seconds longer for its first words, and
the extra script was only about 50 ms of that. The rest was one step. The sample minion
asks how wide its paper is before it is drawn, and to answer that the browser had to work out where
everything on the page goes, 0.56 of a second at that speed. It has to do that sooner or later, but
it was doing it for the whole page before it had shown any of it.

Loaded again on the finished build, after the two reviews below, the middle of seven was 2,260 ms
for `main` and 2,148 for this branch. And once more as the three parts were merged without this
branch: 2,348 for `main` before them, 2,724 for the three parts, and 2,252 for this branch. So from
that day until this branch is merged, a slow phone waits nearly 0.4 of a second longer for its first
words than it did before any of this.

The page is handed over in two goes now (`src/site/Later.tsx`): the hero and the heading after it,
and then, as soon as those are up, the rest. The second go waits for no scroll and no timer, so
somebody who never scrolls still has the whole page. Three things had to be right with it:

- **"See my work" goes to a heading by its name**, and can be pressed as soon as it can be seen, so
  that heading is in the first go. What is under it is not, and an empty space stands in for it, or
  the footer would show under the hero and then be pushed away.
- **Back has to land where it did.** At 820 and 1280 wide Firefox puts a returning visitor back
  where they were, if the room they looked into was no taller than the window (Ratings, the Games
  menu). It does it in the moment between the two goes. With one screen's height kept for the
  second, somebody at 2,600px who looked into Ratings and came back landed at 913, because the page
  ended there just then. The space is 8,000px now, longer than what fills it at any width measured
  (3,823 to 6,210px at sixteen widths from 300 to 1920), and Firefox lands at 2,600 again, as it
  does on `main`. From a taller room (Paint and the Lab at both widths, The Circuit at 1280) it goes
  to the top, and so does `main`, because the shell's own scroll to the top cuts it short. At 360 it
  goes to the top from any room, before this work and after it, and so do Chrome and Safari's engine
  at any width: that is the shell's choice.
- **The page moved just after it appeared.** `main` does it too: the page is padded by the height of
  the bar at the top, and until the bar has been measured the stylesheet guesses 54px. It is 48 on
  a phone and 59 on a 1280 desktop. The bar's height is a sum the stylesheet already holds, its
  padding, its one row and its hairline, and the front page starts from that sum. It is the bar's
  real height to within half a pixel in Chrome, Firefox and Safari's engine, read at 27 widths from
  320 to 2560, and nothing on the page moves now at 360, 820 or 1280 wide. (That was true at the
  normal text size and at no other until the second review: see below.)

`src/site/landing.boot.test.tsx` looks at the page between the two goes, and
`src/site/landing.320.test.tsx` holds that sum to the bar's own rules.

### Part 4, the polish pass — what was verified, and how

- **The three sizes and one either side, with the checker made to speak first.** `mobileAudit()`
  from `scripts/mobile-audit.js`, on the dev server, each time with a 16px button and a 600px
  strip planted in the page before the reading, to see them named, and then taken out:

  | Size                                              | Controls looked at | Sideways, off the edge, cut off, under 24px |
  | ------------------------------------------------- | ------------------ | ------------------------------------------- |
  | 320 by 568, as a touch screen                     | 63                 | 0, 0, 0, 0                                  |
  | 360 by 800, as a touch screen                     | 63                 | 0, 0, 0, 0                                  |
  | 820 by 1180, with a mouse                         | 66                 | 0, 0, 0, 0                                  |
  | 820 by 1180, with the touch rules applied by hand | 66                 | 0, 0, 0, 0                                  |
  | 1280 by 860                                       | 66                 | 0, 0, 0, 0                                  |
  | 1920 by 1080                                      | 66                 | 0, 0, 0, 0                                  |

  The pane only pretends to be a touch screen under 768px wide, which is why the tablet was read
  twice.

- **The first paint, on the built page with the app's own script held back.** "Before" is the same
  reading without the new lines in `index.html`, and it was one answer for everybody: no theme
  named, a dark ground, a dark bar.

  | The device is set to | Saved on this device   | Ground now        | The phone's bar |
  | -------------------- | ---------------------- | ----------------- | --------------- |
  | light                | nothing                | white             | white           |
  | light                | dark                   | `rgb(8, 8, 15)`   | dark            |
  | light                | alt                    | `rgb(10, 10, 18)` | dark            |
  | light                | a palette of one's own | as before         | dark            |
  | dark                 | nothing                | `rgb(8, 8, 15)`   | dark            |
  | dark                 | light                  | white             | white           |

- **The toys' colours**, read back off the canvases in the pane in the light, dark and alt themes,
  at all three sizes, with the theme changed while the page was open.
- **The "reduce motion" switch**, with real clicks on it, and the pad and the snake both watched
  stopping and starting again.
- **The text at its largest and smallest** (130% and 85%, the ends of the site's own control), at
  360 by 740 and 320 by 568. Nothing ran off the side. §43n has what 130% does to the first screen.
- **Eleven phones, with the order §43n chose.** Heights are with the page at its very top. It opens
  scrolled down by 14px (15 at 600 wide), so on arrival everything but the bar sits that much
  higher. Nothing ran off the side of any of them:

  | Screen     | Heading  | Sentence      | Buttons   | Keys      | Note grid | The app's bar starts at |
  | ---------- | -------- | ------------- | --------- | --------- | --------- | ----------------------- |
  | 320 by 568 | 89 – 182 | 1,062 – 1,135 | 206 – 293 | 428 – 490 | 497 – 653 | 502                     |
  | 360 by 640 | 89 – 182 | 1,062 – 1,110 | 206 – 293 | 428 – 490 | 497 – 653 | 574                     |
  | 375 by 667 | 89 – 182 | 1,042 – 1,091 | 206 – 293 | 428 – 490 | 497 – 653 | 601                     |
  | 320 by 740 | 89 – 182 | 192 – 265     | 279 – 366 | 501 – 563 | 570 – 726 | 674                     |
  | 360 by 740 | 89 – 182 | 192 – 241     | 254 – 341 | 477 – 539 | 546 – 702 | 674                     |
  | 360 by 800 | 89 – 182 | 192 – 241     | 254 – 341 | 477 – 539 | 546 – 702 | 734                     |
  | 375 by 812 | 89 – 182 | 192 – 241     | 254 – 341 | 477 – 539 | 546 – 702 | 746                     |
  | 390 by 844 | 89 – 182 | 192 – 241     | 255 – 342 | 477 – 539 | 546 – 702 | 778                     |
  | 412 by 915 | 89 – 184 | 195 – 243     | 257 – 340 | 476 – 538 | 545 – 701 | 849                     |
  | 430 by 932 | 89 – 186 | 196 – 245     | 259 – 342 | 478 – 540 | 547 – 703 | 866                     |
  | 600 by 960 | 92 – 206 | 217 – 266     | 279 – 319 | 455 – 517 | 524 – 680 | 894                     |

- **In three browsers.** Chrome 159, Firefox 162 and WebKit 27.2, which is Safari's engine, on this
  Windows machine, with no window and driven by a script, on the built page at 320 by 568, 360 by
  800, 820 by 1180 and 1280 by 860, in light and dark. In all three there was no sideways scroll and
  nothing to press under 24px; the words, buttons and keys were in the same places to within a
  pixel; the right theme was there before the app was; the minion's switches, the bubbles, the pad,
  the snake, the questions and the skills all answered; the snake held still when the browser said
  the system asks for less motion, and moved one square at a press; and a wrong address got the
  page of its own and the way home from it. No sound was asked of WebKit, which has none on Windows.
- **Nothing moves once it is up.** The browser's own count of things that shifted was 0 at 360, 820
  and 1280 wide, slowed and not, and since the second review at every text size tried as well.
- **Windows' high contrast**, as Chrome pretends it, looked at: the buttons, the open question and
  the pressed skill.
- **What it costs.** Built from one folder with no settings file, so these are a little under the
  sizes in Part 3's table, and counted as they come over the wire for a whole first load. A first
  visit downloads 15.1 kB more than it did: 461 kB in all where `main` was 446, on a phone, and 458
  with the three parts and not this branch. The first script is 333,510 bytes (111.3 kB compressed)
  where `main`'s was 308,977 (102.2), and the styles 278,983 (52.6) where they were 268,747 (50.3).
  The page's own HTML is 2.8 kB more, compressed, more than half of it the comments in
  `index.html`, and the pictures' file is 1.3. The first words still come about a tenth of a second
  sooner.
- **Faults put in on purpose.** 200 new ones, each to see a test go red. Two got past the tests at
  first, and the tests were tightened until they did not. The ones from the snake's half were run
  again where they still fitted the code. One of those got past as well, because the line it takes
  out had become spare, and that line is gone.
- **Not verified.** Safari on a real iPhone or a Mac. A real finger, and a phone's own browser bars,
  which none of these has. Whether the silent switch silences the page (§43w). A browser inside
  another app. A real screen reader. The system's own reduced-motion and high-contrast settings, as
  opposed to a browser pretending them. And that the host serves `404.html`, which cannot be seen
  until it is deployed: open any wrong address once it is.

### Part 4 — a second review, and what it found (25 Dec 2026)

Six reviewers who had not seen the work took the finished page a side each: the code, the layout,
the words, the tests, a visitor's eye, and whatever the other five had missed. They worked on the
built page in Chrome, Firefox and Safari's engine, and a second reader tried to knock down what each
of the first five reported before anything was changed. 58 findings came out of it. 53 of them went
to a second reader and every one stood; the five from the sixth reviewer did not go to one. Many
were on the site before any of this as well. What was fixed, and who would have met it:

- **Two hands.** Two fingers on the hero's keys rattled between two notes and played neither
  properly, and on the scratch pad they drew bars back and forth between them. Each finger has its
  own key and its own line now. A child does this first.
- **A browser with no sound.** One tap on the note grid put the "That page had a problem" card in
  place of the whole front page. It is silence now (§43v).
- **A keyboard.** Going back up the page at 1280 by 800, 13 of 56 stops were wholly behind the bar
  at the top, most of them the hero's keys. None is now, at 1280 by 800 or 640 by 400 in any of the
  three browsers, or at 360 by 800 in Chrome.
- **Another text size.** Anybody who had changed it saw the page come up at the normal size and jump
  to theirs (§43x). The browser's count of what shifted was 0.10 to 0.44, and is 0.
- **A tablet on its side.** The GitHub and LinkedIn icons dropped onto a line of their own from 992
  to 1220 wide. They stand beside the buttons.
- **The small pictures.** On "See a profile page" each name was half on a banner of its owner's
  colour, Bo's score was 1.01:1 on a light page, and the song had no waveform. The names are clear
  of the banner and every score is 5:1 or better, in all three themes. The bars on "Log a workout"
  were cut off at the sides on most phones, and for a member on a phone the one talking was cut out
  of "Talk and share a screen". Both are whole.
- **Paper.** The app's bottom bar is not printed, and the second sheet is not two thirds empty
  (§43i).
- **The doors.** "Open Lab" opens the bubbles somebody was just playing with. And a click on any
  door with Ctrl, Cmd or Shift held opens a new tab or a new window, where it used to leave the
  page.
- **A screen reader.** The five demos and Dollar-a-Day are in its list of headings, and the note
  under a skill comes straight after the row the skill is in. That is also the end of a press that
  seemed to do nothing: on a phone the note used to open below the screen.
- **The right button.** It left a key lit and silent, or the pad drawing with nothing held down, on
  a machine where the menu opens as the button goes down.
- **Less motion.** A string that was ringing as it was scrolled away stayed bent when it came back.
- **A finger that lands on the snake's board** when half of it is off the screen no longer makes the
  page jump to show the rest.
- **What the page says.** A handful more lines that were not so, and two that were not so for a
  member (§43s). And eighteen in these notes and in the comments, which are corrected where they
  stand.

How it was checked:

- **98 faults put in on purpose**, one at a time. Every one turned red the test it was meant for.
  `src/site/` had 20 test files and 792 tests by then.
- **The toys**, in Chrome with touch and a mouse, and the page with no sound in Safari's engine too:
  two fingers on the keys and on the pad, a mouse dragged in from outside, the right button, a
  string left ringing, a board half off the screen.
- **The layout**, in all three browsers: the row of buttons at 19 widths, every stop of the Tab key
  down and back up at two sizes, all 16 doors plain and with Ctrl. In Chrome: the Tab key again on a
  phone's size, fourteen cases of window and text size for anything that moves, the profile picture
  from 320 to 1920 wide in three themes, and the page printed to Letter and A4 and looked at.
- **Not verified.** Everything the list above this one says, and: a Mac, which the right button was
  imitated for; and the rooms with somebody signed in, which were read in the code.

### Part 4 — a third look, at those fixes (25 Dec 2026)

The second review's fixes were a large change themselves, so three more reviewers read those alone:
the toys, the layout and the words. All 22 of their findings went to a second reader, and 21 stood.
What was fixed:

- **A key asked for by its name, in Firefox.** A screen reader, or somebody working the page by
  voice, presses a button by asking the browser to. Firefox passed that on as a touch and a mouse
  click, and left out the pointer events, which are what the keys were listening for, so nothing
  sounded. They play now (§43u).
- **A lift the page is never told of.** The key that finger was on stayed lit and silent until the
  page was left, and the pad went on drawing behind a mouse with nothing held down. Both toys let go
  now: of a finger when the next one comes down alone, and of a mouse as soon as it moves with
  nothing pressed.
- **The top edge of a key.** A key that is pressed is drawn 2px lower, so a finger on its top edge
  pressed it, lost it and pressed it again, up to 20 times a second. A pressed key keeps the edge it
  had.
- **A key reached with Tab, then pressed with the mouse.** In Safari's engine it went dark as it was
  struck. It stays lit until it is let go.
- **A new theme, chosen in the last half second of a ringing note**, left the strings in the old
  colour for somebody who has asked for less motion.
- **The little profile page.** With the site's text at its largest the foot of it was cut off on
  anything narrower than 928px, and at 820 that went through the word SCORE. The banner gives up the
  room now. The ring round each face had never been drawn, and the middle of the wheel on "Decide
  what to watch" was black on a white page. Both asked for a colour that is really a gradient.
- **Paper.** "Say hello" had come to be alone on the last sheet of Letter. The goodbye is kept in
  one piece, and the little profile page asks to be printed with its colours.
- **Headings.** The one over the write-up read "Dollar-a-Day Building · 2026 — ongoing" to a screen
  reader. It is the name alone, and the line it stands in is the size of a paragraph again. With
  Canvas on, each project's window has a heading of the right rank.
- **What was written down.** Three sentences in these notes and in §43, and three comments in the
  code. They are corrected where they stand.
- **The tests.** Eleven lines of the toys could be taken out with every test still green, and the
  snake's tests failed on a machine that paused for a third of a second as one began. Each of those
  lines has a test now, and the snake has a clock of its own.

One was left because it belongs to the shell: the glow behind the page goes on moving when "Reduce
motion" is pressed on an open page. It is in the list at the end of §43.

How it was checked:

- **49 more faults put in on purpose**, every one of them caught. `src/site/` had 20 test files and
  820 tests by then.
- **In Chrome, Firefox and Safari's engine**, on the built page: everything in the line about three
  browsers above, again; a theme chosen at nine moments of a ringing note; a mouse held at five
  heights of one key; and anything cut off by its own box, at 130% and at 85%, at four sizes. That
  last one was made to find the profile page with its old rule put back.
- **By name.** Windows' own accessibility service was asked to press "Play E" in Chrome, and
  Firefox's own to press it in Firefox. Each struck it once. A tap on a touch screen strikes once in
  Chrome and in Safari's engine.
- **Not verified.** The same as before, and: a key asked for by name in Safari.

### Part 4 — a last look, at those fixes and at these notes (25 Dec 2026)

Two more reviewers, one for the code and one for the words, and a second reader for each. All eight
of their findings stood.

- **A pen and a hand.** Somebody drawing on the pad with a pen, whose hand then came down on it, had
  the line stop where the pen was, and a key held with a pen went out in the same way. The fix above
  for a lift the page is never told of had brought it in: a finger that is the first on the glass
  was taken for the only thing there, and a browser calls a pen and a hand each the first of its
  kind. The kind is asked now (`gone` in `src/site/press.ts`). The Paint room has the same fault,
  older and worse. It was not this work's to change, and is in the list at the end of §43.
- **What was written down.** Four sentences in these notes, one in §43u, three in the pull request
  and one comment. The one most worth putting right said that two quick presses turn the small
  snake round. They only stop ending its game.

Running the older faults again over the changed files found a line that nothing needed any more.
The hero's strings looked up the theme's colour once a second, and since the third look they are
told when it changes. The line is gone, and a test holds what it was careful about: the browser is
not asked what a style works out to every time a picture is drawn.

How it was checked:

- **16 more faults put in on purpose**, every one of them caught. `src/site/` had 20 test files and
  823 tests by then.
- **A pen and a touch, on the built page**, sent through the browser's own input. In Chrome the pen
  drew from 40 to 400 across the pad and a hand landed when it was at 200: the line stopped at 200
  before, and goes to 400 now. The second reader found the same in Firefox, before and after.
- **The strings, in Chrome, Firefox and Safari's engine:** each theme chosen while they moved, the
  nine moments of a ringing note again, and a visitor's own colours, moving and still.
- **Not verified.** A real pen, and a pen in Safari.

### Part 4 — the sound pill, and a phone's keys (25 and 26 Dec 2026)

Putting this branch beside the page that was live then, at the size a phone's browser really leaves,
found that it had made one thing worse. Half a second after a first note the app puts up a small
"You're playing" pill, and on most phones that was now over the keys: the sentence above the toys
(§43n) had moved them down to where it sits. On an iPhone 14 two of the eight still played. Evan
asked for the pill to go in the bar at the top, and for a test at phone sizes.

- **On a phone up to 432 wide the pill leaves out its words on this page**, and then it fits in the
  bar, beside the name. Where it still does not (320 wide, larger text, or a track on) it waits just
  under the bar.
- **What followed from that.** Three readers went over it, and then four more, two at a time, over
  what was put right, each with a second reader behind. The faults they found are put right. Waiting
  under the bar, it lay over the Close button of the Appearance dialog, so that a press on Close
  stopped the music. "See my work" brought its heading up behind it, under the bar and in it (on a
  tablet too, where it is an older fault), and so did going back up the page with Shift and Tab. It
  was seen under the bar for a moment before it went in. It was printed over the headline of the
  résumé. And without its words it could be dragged so near the edge of a phone that the next
  track's pause and stop were off the side.
- **What it still covers, and when,** is at the end of §43.

How it was checked:

- **Every key pressed twice, with the pill known to be up at each press**, on eleven widths from 320
  to 480, at four text sizes, with a guest's bar and a member's, in Chrome, Firefox and Safari's
  engine: 264 in all. The pill was over a key in none of them, and in 256 every press played. The
  other eight are the phone 320 wide with larger text, where the "back to top" arrow covers the last
  key, as it did before any of this.
- **With the app's own signed-in bar**, from the development server, at eight of those widths in
  Chrome and in Safari's engine: every press played.
- **89 faults put in on purpose**, every one of them caught. `src/site/` has 21 test files and 965
  tests.
- **Not verified.** A real phone, and a real finger. Anybody really signed in: in the 264 the
  member's bar was the app's own markup, put into the page by hand. A track in Safari's engine,
  which plays no sound on this machine.

## Summary — what changed, and why a visitor will notice

Written on the morning of 23 Dec 2026 and corrected on the 24th and the 25th, not at noon on the
22nd. The work was stopped several times when the session ran out of its usage allowance, and each
time it was picked up again at Evan's word. All three parts were finished and pushed as draft pull
requests, each stacked on the one before, with nothing merged and nothing deployed. On 24 Dec Evan
gave the word to merge them in order, and on the 25th they were merged one at a time, each seen
working on evancook.dev before the next.

Somebody arriving signed out will notice six things.

1. **The first screen says what this is.** The headline and the buttons sit above the toys now.
   Before, the buttons were under them, and on a phone that was two screens down. On anything
   wider than a phone the sentence under the headline and the line listing what is inside are up
   there too. A phone keeps that line under the toys, and has the sentence above them only since
   Part 4, on a screen tall enough for both (§43n).
2. **The two best things are no longer missing.** The page never mentioned that you can draw a
   creature, draw it a park and walk in with friends, or that there is a Lab full of toys. Those
   are the first two things under the hero now: three numbered steps with a real sample minion
   and a small hand-drawn park, then the Lab with its bubbles.
3. **They can play before they sign up for anything.** Press `wing` and the sample minion loses
   its wing; press it again and it flaps. Hold the sky and blow a soap bubble, flick it away, pop
   it. Both are the site's real code at a small size, which is the point for a technical reader
   and simply fun for everybody else.
4. **It is honest about the door.** Walking the park needs an account, accounts are by
   invitation, and drawing does not need one. The page says so in one line, and each door says
   which room it opens.
5. **A shared link reads properly.** The page's title, description and preview card say one plain
   thing, the same thing the page says, and a browser with scripts off gets a real front page
   instead of a blank one.
6. **It can be read in the light theme.** The small green words were too faint to read
   comfortably there, and that is the theme a first visit gets whenever the visitor's system is
   set to light. They pass now, in all three themes.

And four things they should never have to notice: it fits a 320px phone with nothing running off
the side; every new control works from a keyboard and says what it is to a screen reader; the new
toys and the creatures hold still for a visitor who has asked for less motion (the small snake
among the demos, which was there before, did not until Part 4: §43e); and the page costs a first
visit about 15 kB more than it did, gzipped, and shows its first words a little sooner, because the
part that draws is fetched after the words and, since Part 4, the top of the page is drawn first.

The choices that are Evan's rather than mine are in `docs/OPEN-DECISIONS.md` §43, each with the
default taken and how to change it: twelve from the three parts (43a to 43l), and after them the
ones the follow-up branch left (43m to 43z).
