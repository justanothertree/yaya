# The signed-out front door, rebuilt (22 Dec 2026)

Three branches, stacked, none merged and none deployed:

| Part | Branch                        | What it is                                                    |
| ---- | ----------------------------- | ------------------------------------------------------------- |
| 1    | `landing/part1-front-door`    | The audit, the new layout, the page's metadata, and its tests |
| 2    | `landing/part2-live-previews` | The showcase cards become things you can play with            |
| 3    | `landing/part3-review-pass`   | An independent review, and a fix for everything it found      |

The four choices that are Evan's rather than mine are in `docs/OPEN-DECISIONS.md` §43, each with
the default taken and how to reverse it.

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
On a phone the order is name, headline, buttons, keys.

**"Start here": draw a minion, draw it a park, walk in together.** Three numbered steps, each with
a picture and a door into the room that does it. The pictures are not screenshots:

- Step 1 shows a small creature drawn by the same code that draws every minion on the site. Its
  layers are called `tail`, `wing`, `ear` and `eye`, and beside it the page says what each of those
  names does — wags, flaps, twitches, blinks — in the rig's own words, held to the rig by a test,
  so the copy cannot drift from what a minion really does.
- Steps 2 and 3 show a small hand-drawn park, stored in the same format a real map is, with three
  minions standing in it: two small ones and a big one, the boss.
- Step 3 says the one thing a visitor needs before pressing: "Walking in needs an account. Drawing
  does not."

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
are at 207–293px and the keys start at 317px.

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

## Left for Part 3

- The skill chips in "About me" are 23px tall with a mouse, a pixel under the 24px floor. They are
  not new, they pass on touch (36px), and they are the only thing the audit still names.
- "Skip to content" from a room other than home — see OPEN-DECISIONS §43.
- Contrast ratios, the built bundle's weight, and a second pair of eyes on all of the above.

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

| File                    | What it holds                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| `bubbleToy.test.ts`     | A press, a drag, a release, a breath and a pop, each passed through the Lab's own step; a hidden layer  |
| `landing.live.test.tsx` | Both toys driven as a visitor drives them: finger, keyboard, reduced motion, off screen, and the wiring |
| `landing.320.test.tsx`  | Added: the toy row wraps, the switches stack, a switch is 32px on a phone, the sky leaves scroll alone  |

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
  two features, which are. Part 3 starts there.
- **A slow phone.** The 1.70ms above is this desktop. A phone several times slower would spend
  several milliseconds of a 16ms frame on each bake. Part 3 looks at making the bake cheaper.

## Part 3 — next

An independent review of all of the above, and a fix for whatever it finds. Where it starts:

- The page in the light and alt themes, by eye and by measured contrast (above).
- What a bubble costs to paint on a slow phone (above).
- The skill chips in "About me" are 23px tall with a mouse, a pixel under the 24px floor. They are
  not new and they pass on touch (36px). It is the only thing the audit names at any width.
- "Skip to content" from a room other than home (OPEN-DECISIONS §43).
- The entry chunk's size against `main`: the cost of the new front door is not yet a number.

## Noon summary — what changed, and why a visitor will notice

Written at half past one on 22 Dec 2026, not at noon: the session was stopped for about an hour
and a half from 11:36 and picked up again at Evan's word. Parts 1 and 2 are finished, pushed, and
open as draft pull requests, each stacked on the one before. Part 3 follows this commit. Nothing
is merged and nothing is deployed: evancook.dev is exactly as it was this morning until they are.

Once they are, somebody arriving signed out will notice five things.

1. **The first screen says what this is.** The headline and the buttons sit above the toys now.
   Before, the buttons were under them, and on a phone that was two screens down. On anything
   wider than a phone the sentence under the headline and the line listing what is inside are up
   there too; a phone keeps both under the toys. (Corrected 25 Dec: this said all of it was above
   them everywhere.)
2. **The two best things are no longer missing.** The page never mentioned that you can draw a
   creature, draw it a park and walk in with friends, or that there is a Lab full of toys. Those
   are the first two things under the hero now: three numbered steps with a real sample minion
   and a small hand-drawn park, then the Lab with its bubbles.
3. **They can play before they sign up for anything.** Press `wing` and the sample minion loses
   its wing; press it again and it flaps. Hold the sky and blow a soap bubble, flick it away, pop
   it. Both are the site's real code at a small size, which is the point for a technical reader
   and simply fun for everybody else.
4. **It is honest about the door.** Walking the park needs an account and drawing does not, and
   the page says so in one line. Each door says which room it opens.
5. **A shared link reads properly.** The page's title, description and preview card say one plain
   thing, the same thing the page says, and a browser with scripts off gets a real front page
   instead of a blank one.

And three things they should never have to notice: it fits a 320px phone with nothing running off
the side, every new control works from a keyboard and says what it is to a screen reader, and the
new toys and the creatures hold still for a visitor who has asked for less motion. (Corrected 24
Dec: this said nothing on the page moves at all. The small snake among the demos, which was there
before this work, still does: §43e on Part 3.)
