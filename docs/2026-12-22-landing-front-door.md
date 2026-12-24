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
