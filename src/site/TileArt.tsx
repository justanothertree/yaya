import { BANNER_STYLES, hueFor } from '../profile/look'

/**
 * The small living picture on each "Have a go" invitation.
 *
 * ⚠️ SVG AND CSS KEYFRAMES, NOT SCRIPT. Eight tiles each running their own
 * requestAnimationFrame loop would be eight loops on the one page that has to load fast for
 * somebody skimming for ninety seconds, and it would still be eight loops while scrolled past.
 * Declarative animation runs on the compositor, costs no main thread, stops when the tab
 * backgrounds without anybody writing that code, and goes still on its own for a reader who has
 * asked for less motion. Only the two tiles you can actually TOUCH — the scribble pad and the
 * snake board — earn a script.
 *
 * ⚠️ NOTHING HERE IS A FAKE READOUT. These are plainly ornamental — bars with no numbers, a
 * wheel with no words, levels with no names — because a home page that invents a scoreboard and
 * presents it as somebody's is worse than a home page with a plain rectangle on it.
 *
 * ⚠️ THE REASON IS NO LONGER "a visitor cannot be shown real data". The Circuit is open to
 * everybody now and is full of Evan's real numbers (the pool is open too, and starts empty: the
 * films in the real one are the group's). It is a BUNDLE reason: that data is publicSeed, nearly
 * three thousand lines of it, reached through the circuit chunk. Reading it here would
 * drag the lot onto the front page to draw two dozen little bars, which is the trap this whole
 * file exists to avoid. Ornament costs nothing; the real thing is one press away.
 * (Only the call is genuinely unshowable — those are other people's faces and voices.)
 *
 * ⚠️ The profile one is NOT ornamental and deliberately so: it is built from the real
 * BANNER_STYLES and the real hueFor(), so the thing cycling there is exactly what a page looks
 * like. That is the tile whose whole claim is "everyone's looks different".
 */

export type TileArtKind = 'profile' | 'viz' | 'circuit' | 'ratings' | 'calls'

/** the four looks the profile card cycles — picked to be different in KIND, not four gradients */
const CYCLE = ['aurora', 'bands', 'rings', 'ember'] as const

/**
 * How each picture that shares the wide frame is put into its band.
 *
 * ⚠️ ONLY THE RINGS ARE CUT TO FILL IT. All three were until 25 Dec 2026. The workout's bars stand
 * on a floor and there are seven of them, and on a phone the first and the last were outside the
 * picture, while on a tablet the floor was, so they ran off its bottom edge. They are stretched
 * now: a bar is a bar at any width, and all seven stand on their floor in every shape of band.
 * The one talking is at the left end of its picture, and on a phone 360 wide a quarter of it was
 * left, under words beginning "Somebody talking". It is round, so it is fitted, as the wheel is.
 */
const HOW_IT_FITS = {
  viz: 'xMidYMid slice',
  circuit: 'none',
  calls: 'xMidYMid meet',
} as const

export function TileArt({ kind }: { kind: TileArtKind }) {
  if (kind === 'profile') return <ProfileArt />
  /* ⚠️ THE WHEEL HAS A FRAME OF ITS OWN, BECAUSE IT IS ROUND AND HAS AN EDGE. The frame the others
     share is 320 by 104, and it used to be cut to fill the band for every one of them, whatever
     shape the band is. Rings breathing out of the middle can run off the top and bottom and still
     be rings. A wheel cannot be a wheel. In a band wider than three and a half to one the pointer
     that says where it landed was outside the picture, and past four to one, which is most
     tablets, its top and bottom were sliced off flat as well (10.6px off each end in a band 757
     by 168, measured at 820 wide on 24 Dec 2026). So it gets a square frame that is fitted, not
     cut, and is whole in all of them. On a phone and a desktop it is the size it was; between
     three to one and three and a half it was whole already and is a little smaller now.
     landing.art.test.tsx works the sum for every shape of band. */
  if (kind === 'ratings')
    return (
      <svg
        className="hag-art"
        viewBox="0 0 104 104"
        aria-hidden
        preserveAspectRatio="xMidYMid meet"
      >
        <Wheel />
      </svg>
    )
  return (
    <svg
      className="hag-art"
      viewBox="0 0 320 104"
      aria-hidden
      preserveAspectRatio={HOW_IT_FITS[kind]}
    >
      {kind === 'viz' && <Viz />}
      {kind === 'circuit' && <Bars />}
      {kind === 'calls' && <Levels />}
    </svg>
  )
}

/** Rings breathing out of the middle — the kaleidoscope, at a glance. */
function Viz() {
  const rings = [0, 1, 2, 3, 4]
  return (
    <g transform="translate(160 52)">
      {rings.map((i) => (
        <circle
          key={i}
          className="hag-art-ring"
          /* ⚠️ A REAL RADIUS EACH, not all 14 with the animation doing the spreading. With motion
             off the animation never runs, and five identical circles at opacity 0 is an empty
             tile — the one reader who asked for calm got a blank rectangle. Spread statically,
             this is concentric rings whether or not anything moves. */
          r={8 + i * 9.5}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          style={{ animationDelay: `${i * 0.5}s` }}
        />
      ))}
      <circle className="hag-art-core" r="6" fill="currentColor" />
    </g>
  )
}

/** Bars filling and settling. No scale, no numbers — see the note at the top. */
function Bars() {
  const bars = [58, 34, 72, 46, 88, 62, 40]
  return (
    <g>
      {bars.map((h, i) => (
        <rect
          key={i}
          className="hag-art-bar"
          x={14 + i * 43}
          width={26}
          rx={4}
          y={96 - h}
          height={h}
          style={{ animationDelay: `${i * 0.12}s`, transformOrigin: `0 96px` }}
        />
      ))}
    </g>
  )
}

/** A wheel that spins and lands. Six blank wedges — it is the gesture, not a real pool. */
function Wheel() {
  const wedges = Array.from({ length: 6 }, (_, i) => i)
  return (
    /* the middle of its own square frame: see TileArt for why the wheel has one */
    <g transform="translate(52 52)">
      <g className="hag-art-wheel">
        {wedges.map((i) => {
          const a0 = (i * Math.PI) / 3
          const a1 = ((i + 1) * Math.PI) / 3
          const R = 40
          return (
            <path
              key={i}
              d={`M0 0 L ${R * Math.cos(a0)} ${R * Math.sin(a0)} A ${R} ${R} 0 0 1 ${R * Math.cos(a1)} ${R * Math.sin(a1)} Z`}
              fill="currentColor"
              opacity={i % 2 ? 0.55 : 0.28}
            />
          )
        })}
      </g>
      {/* --panel: --surface is a gradient, and a shape filled with one is painted black */}
      <circle r="7" fill="var(--panel, #111)" stroke="currentColor" strokeWidth="2" />
      <path d="M0 -46 L 6 -36 L -6 -36 Z" fill="currentColor" />
    </g>
  )
}

/** Somebody talking: a level meter, and rings off the one making the noise. */
function Levels() {
  const bars = Array.from({ length: 14 }, (_, i) => i)
  return (
    <g>
      <g transform="translate(46 52)">
        {[0, 1].map((i) => (
          <circle
            key={i}
            className="hag-art-ping"
            /* a real radius each — see the note on the rings above */
            r={22 + i * 11}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            style={{ animationDelay: `${i * 0.9}s` }}
          />
        ))}
        <circle r="15" fill="currentColor" opacity="0.85" />
      </g>
      {bars.map((i) => (
        <rect
          key={i}
          className="hag-art-level"
          x={92 + i * 16}
          width={8}
          rx={4}
          y={36}
          height={32}
          style={{ animationDelay: `${(i % 5) * 0.17}s`, transformOrigin: `0 52px` }}
        />
      ))}
    </g>
  )
}

/**
 * A whole page at small size, wearing four different looks in turn.
 *
 * ⚠️ IT WAS A BANNER AND A COUPLE OF BARS, in a third of a row, which showed that pages have
 * colours and nothing else — not that a page is BUILT, out of blocks somebody chose and
 * arranged. So it is a banner, a name, and three blocks under it, in a wide slot.
 *
 * ⚠️ Built from the REAL banner CSS and the REAL derived hue, so this is not an impression of
 * a profile — it is one. If the banner set changes, this changes with it.
 */
/**
 * Four people's pages, cycling.
 *
 * ⚠️ IT HAD TO SAY WHAT IT WAS. This was a gradient, a dot, a grey pill where a name goes and
 * three abstract shapes — which reads as "some coloured rectangles", not "a page somebody built".
 * A visitor who cannot tell what they are looking at learns nothing from it cycling four times.
 *
 * ⚠️ So there are WORDS in it now: a real name under the banner, what you can do from somebody's
 * page, and a label on each block saying what kind of block it is. Text is the only thing at this
 * size that cannot be misread, and the blocks are the whole idea of the room — a page is built
 * out of them, and everybody's is different.
 *
 * ⚠️ Still the real BANNER_STYLES and the real hueFor, so the looks cycling here are exactly
 * what a page looks like rather than four gradients somebody picked for a picture.
 */
const FOLK = ['Ada', 'Bo', 'Cleo', 'Dmitri']

/**
 * Somebody's own colour, for a mark that has to be read off the block it is on.
 *
 * ⚠️ MOST OF IT IS THE THEME'S TEXT COLOUR. These were the bare hue at a lightness picked on the
 * dark page, and on the light one Bo's score was lime on grey: 1.01:1, which is not there (measured
 * in review, 25 Dec 2026). A third of the hue is enough to say whose it is, and the rest makes it
 * read whatever the page is, a palette somebody mixed for themselves included.
 */
const inked = (hue: number) => `color-mix(in srgb, hsl(${hue} 80% 66%) 35%, var(--text))`

function ProfileArt() {
  const hues = ['ada', 'bo', 'cleo', 'dmitri'].map(hueFor)
  return (
    <div className="hag-art hag-art-profile" aria-hidden>
      {CYCLE.map((style, i) => (
        <span key={style} className="hag-mini" style={{ animationDelay: `${i * 2.4}s` }}>
          <span
            className="hag-mini-banner"
            style={{ background: BANNER_STYLES[style].css(hues[i]) }}
          >
            <span className="hag-mini-face" style={{ background: `hsl(${hues[i]} 72% 52%)` }} />
            <span className="hag-mini-who">
              <span className="hag-mini-name">{FOLK[i]}</span>
              {/* what the buttons at the top of a real one say: src/sections/Profile.tsx */}
              <span className="hag-mini-sub">add · message · challenge</span>
            </span>
          </span>
          <span className="hag-mini-blocks">
            {/* the kinds of block a page actually carries, named so they are not just shapes */}
            <span className="hag-mini-block">
              <span className="hag-mini-row">
                <span className="hag-mini-play" style={{ borderLeftColor: inked(hues[i]) }} />
                <span className="hag-mini-wave" />
              </span>
              <span className="hag-mini-tag">song</span>
            </span>
            <span className="hag-mini-block">
              <span className="hag-mini-row">
                <span
                  className="hag-mini-daub"
                  style={{ background: `hsl(${(hues[i] + 70) % 360} 75% 58%)` }}
                />
                <span
                  className="hag-mini-daub is-two"
                  style={{ background: `hsl(${(hues[i] + 160) % 360} 75% 58%)` }}
                />
              </span>
              <span className="hag-mini-tag">drawing</span>
            </span>
            <span className="hag-mini-block">
              <span className="hag-mini-row is-num" style={{ color: inked(hues[i]) }}>
                225
              </span>
              <span className="hag-mini-tag">score</span>
            </span>
          </span>
        </span>
      ))}
    </div>
  )
}
