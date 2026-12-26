// The unified "Evan Cook" page — portfolio-first public face that merges the old
// Home, Projects, and Resume sections. What can be shown running is shown running, with
// its write-up folded up under it; what cannot is a write-up on its own. Résumé content
// folds in as About / Skills, and the Résumé button prints the page.
import { useId, useState, type ReactNode } from 'react'
import { site } from '../config/site'
import { DEMOS_LEAD, GROUPS, TRY_THESE, type Invite } from '../site/tryThese'
import { PLACES } from '../nav/places'
import { HomeScribble } from '../site/HomeScribble'
import { HomeSnake } from '../site/HomeSnake'
import { HomeSequencer } from '../site/HomeSequencer'
import { HomeViz } from '../site/HomeViz'
import { TileArt } from '../site/TileArt'
import { IconGitHub, IconLinkedIn } from '../components/Icons'
import { moveTab } from '../ui/tabStrip'
import { motionReduced } from '../ui/motion'
import { useMotionReduced } from '../ui/useMotion'
import { projects, skills, SKILL_NOTES, type Project } from './work'
import { HOME } from '../site/homeContent'
import { HeroPlay } from '../site/HeroPlay'
import { LAB, LOOP, type Door, type LoopStep } from '../site/showcase'
import { HomeMinion } from '../site/HomeMinion'
import { HomeParkArt } from '../site/HomeParkArt'
import { HomeBubbles } from '../site/HomeBubbles'
import { MinionParts } from '../site/MinionParts'
import { Later } from '../site/Later'
import { SAMPLE_BOSS, SAMPLE_FRIEND, SAMPLE_MINION } from '../site/sampleMinion'
import '../site/landing.css'

/** the invitations that belong to the hero rather than to the grid — see the note in Hero() */
const HERO_SLOT = TRY_THESE.filter((t) => t.slot === 'hero')

const STATUS_LABEL: Record<Project['status'], string> = {
  live: 'Live',
  building: 'Building',
  planned: 'Planned',
}

/**
 * ⚠️ THE POSTERS ARE GONE, and nothing pretends to be a screenshot in their place.
 *
 * Each project card opened with a slideshow of generated gradient tiles — a purple rectangle
 * with the word "Board" on it standing in for the Circuit — because real screenshots had never
 * been taken. The code said so out loud: "a themed poster used as a slide when no real
 * screenshot is supplied." On the half of the page an employer actually reads, three coloured
 * rectangles with one word each is worse than no picture at all: it looks like a template
 * somebody did not finish.
 *
 * ⚠️ And the page does not need them. Every one of these projects is running LIVE in Have a
 * go, a few hundred pixels up — you can draw in the paint studio and play the snake board
 * before you reach this section. A picture of a thing you have already used is not evidence of
 * anything. So the two halves stop competing, which is the "fighting balance" this fixes: up
 * there the work SHOWS itself, down here it explains itself.
 *
 * What replaces the poster is the project's own accent as a rule down the edge of the card —
 * decoration that is honest about being decoration.
 */
function Hero({ windowed = false }: { windowed?: boolean }) {
  /* ⚠️ `useId`, for the reason AboutMe gives: this hero is also a pane in the banner's canvas
     mode, so a written-in id is one that can be on the page twice. */
  const headingId = useId()
  return (
    <section className="home-hero" aria-labelledby={headingId}>
      <p className="home-eyebrow">{site.name}</p>
      <h1 className="home-h1" id={headingId}>
        {HOME.hero.heading}
      </h1>
      <p className="home-lede muted">{HOME.hero.blurb}</p>
      {/**
       * ⚠️ WHAT IS ACTUALLY IN HERE, IN ONE LINE. The heading says what the site is for and the
       * lede says it is live, and neither named a single thing a visitor would find — somebody
       * could read the whole first screen and not know whether this was a blog. Plain words, and
       * deliberately not links: the doors are the showcase below, and a row of links here would
       * sit before the toys in the document and after them on a phone.
       */}
      <p className="hero-inside">
        <strong>In here:</strong> {HOME.hero.inside}
      </p>
      {/**
       * ⚠️ THE BUTTONS COME BEFORE THE TOYS IN THE DOCUMENT NOW, and the whole layout follows from
       * that one line. They used to be last, which was right while the hero was a single column
       * — and it is why they sat under two toys, below the fold, on a 1440px screen with half
       * of it empty. Beside the toy they have to come first, because Tab follows the document:
       * words and buttons down the left, then the instrument on the right, then the visualiser
       * under both. landing.css gives every width an order in which nothing that takes focus is
       * ever moved past anything else that does: a short phone gets its toy before its
       * paragraph and a tall one the paragraph first, and in both it is the paragraph that is
       * moved, which nothing can tab to.
       */}
      <div className="no-print home-cta">
        {/* ⚠️ NOT IN A WINDOW, WHERE THERE IS NO WORK BELOW IT TO SEE. In canvas mode this hero
            is a pane of its own and the showcase is on no pane at all (asked of the page in that
            mode, 24 Dec 2026: nothing has the id below), so the handler gave up and the button
            did nothing. The write-ups are the windows beside it there. */}
        {!windowed && (
          <button
            className="btn"
            onClick={() => {
              const showcase = document.getElementById('projects-showcase')
              if (!showcase) return
              /* ⚠️ ASKED FOR BY NAME, SO THE SITE'S BLANKET RULE CANNOT REACH IT. index.css sets
                 `scroll-behavior: auto` for anybody who asked for less motion, and a behaviour
                 passed here outranks any stylesheet: the page went on gliding with the switch
                 on. */
              showcase.scrollIntoView({
                behavior: motionReduced() ? 'auto' : 'smooth',
                block: 'start',
              })
              /* ⚠️ AND THE KEYBOARD GOES WHERE THE SCREEN WENT. Scrolling moves what is looked at
                 and nothing else: the next Tab went to the button beside this one and threw the
                 page back to the top, and a screen reader was told nothing at all. The heading
                 takes focus without taking a place in the tab order, and without a second scroll
                 of its own to cut the first one short. */
              showcase.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
            }}
          >
            See my work
          </button>
        )}
        <button
          className="btn btn-ghost"
          onClick={() => window.print()}
          title="Print or save this page as a PDF résumé"
        >
          Résumé (PDF)
        </button>
        <a className="btn btn-ghost" href="#contact">
          Get in touch
        </a>
        <span className="home-socials">
          <a
            className="icon-link"
            href={site.socials.github}
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub"
          >
            <IconGitHub />
          </a>
          <a
            className="icon-link"
            href={site.socials.linkedin}
            target="_blank"
            rel="noreferrer"
            aria-label="LinkedIn"
          >
            <IconLinkedIn />
          </a>
        </span>
      </div>
      <HeroPlay />
      {/**
       * ⚠️ THE VISUALISER BELONGS TO THE HERO, not to the grid below. Down there it competed
       * with this for the same job — both were "here is a tool, have a go" — and the hero won, so
       * it read as a lesser repeat of the thing four inches above it. It is not a separate demo:
       * it is the other half of this one. Press a key, the strings ring, the line plays, and this
       * is what the visualiser does with it. Which is also why it needed no play button of its own.
       */}
      {HERO_SLOT.map((t) => (
        <div key={t.id} className="hero-seen">
          <div className="demo-art">
            <DemoArt t={t} />
          </div>
          <div className="hero-seen-words">
            <p className="muted hero-seen-line">{t.line}</p>
            <DemoFoot t={t} />
          </div>
        </div>
      ))}
    </section>
  )
}

/**
 * About me, as a set of questions you open.
 *
 * ⚠️ TWO PARAGRAPHS OF PROSE WAS THE WRONG SHAPE for the one section a stranger reads about a
 * person. It says everything at once to somebody who wanted one thing, and it cannot grow — a
 * third paragraph makes it a wall, and the fourth means nobody reads any of them. Questions let
 * the reader take only what they came for, and the section stays the same size however much is
 * behind it.
 *
 * ⚠️ THE FIRST ONE IS OPEN. A row of closed questions is a row of buttons, and a section that
 * shows nothing until you press something is a section most people walk past. Something is always
 * being answered.
 */
function AboutMe() {
  const [open, setOpen] = useState(0)
  const thread = HOME.about.threads[open]
  /* ⚠️ `useId`, not a written-in name: this page is one of the places a profile block can draw,
     so a hand-picked id is one that can appear twice on a page and point a tab at the wrong
     answer. React mints a fresh one per mount, which is the whole problem solved. */
  const tabsId = useId()
  const panelId = `${tabsId}-panel`
  return (
    <div className="card about-me">
      <h2 className="section-title" style={{ marginBottom: '0.2rem' }}>
        {HOME.about.heading}
      </h2>
      <p className="muted about-lede">{HOME.about.lede}</p>
      <div className="about-qs" role="tablist" aria-label="About me">
        {HOME.about.threads.map((t, i) => (
          <button
            key={t.q}
            role="tab"
            id={`${tabsId}-${i}`}
            aria-selected={i === open}
            aria-controls={panelId}
            /* one tab stop for the strip, and the arrow keys it promises — see ui/tabStrip.ts */
            tabIndex={i === open ? 0 : -1}
            onKeyDown={(e) => moveTab(e, i, HOME.about.threads.length, setOpen)}
            /* ⚠️ Ghost when closed, solid when open — the OTHER way round it was unreadable.
               `.btn` is a solid accent button in this codebase, so three questions were three
               loud green chips and the open one was marked by a border colour nobody could pick
               out. The open one should be the one that looks pressed. */
            className={'btn about-q' + (i === open ? ' is-on' : ' btn-ghost')}
            onClick={() => setOpen(i)}
          >
            {t.q}
          </button>
        ))}
      </div>
      {/* ⚠️ Keyed on the question, so React replaces the answer rather than editing the old one
          in place — which is what lets it fade in and makes the switch legible instead of the text
          silently becoming different text. */}
      {/* ⚠️ ONE PANEL FOR ALL THE QUESTIONS, so its id is fixed and the label follows the open
          tab. `key` replaces the element on every switch, which is what makes the answer fade in
          rather than silently become different text — an id that moved with it would have to be
          chased by every `aria-controls` for no gain. */}
      <div
        className="about-a"
        key={thread.q}
        id={panelId}
        role="tabpanel"
        aria-labelledby={`${tabsId}-${open}`}
      >
        {thread.a.map((para, i) => (
          <p key={i} className="muted">
            {para}
          </p>
        ))}
        {thread.go && (
          <a
            className="btn btn-ghost about-go"
            href={thread.go.href}
            {...(thread.go.external ? { target: '_blank', rel: 'noreferrer' } : {})}
          >
            {thread.go.label} →
          </a>
        )}
      </div>
    </div>
  )
}

/**
 * The chips say what they were actually for.
 *
 * ⚠️ A ROW OF CHIPS IS A CLAIM WITH NO EVIDENCE. "React 19" in a rounded rectangle tells a
 * reader nothing they could not guess from the page being a website, and every portfolio on earth
 * has the same row. Pressing one now says where it is used HERE — which is checkable, because
 * the repository is public and they can go and look.
 *
 * ⚠️ Buttons, not spans. They do something, so they have to be reachable by a keyboard and
 * announce themselves as pressable; a clickable <span> is the single most common way a page
 * becomes unusable without a mouse.
 */
function SkillsCard() {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <div className="card skills-card">
      <h2 className="section-title" style={{ marginBottom: '0.15rem' }}>
        Skills
      </h2>
      <p className="muted skills-lede">Press one to see what it actually did here.</p>
      <div className="skills-groups">
        {skills.map((s) => (
          <div key={s.group}>
            <div className="skills-group-name muted">{s.group}</div>
            <div className="skills-chips">
              {s.items.map((it) => (
                <button
                  key={it}
                  type="button"
                  className={'skill-chip' + (open === it ? ' is-on' : '')}
                  aria-pressed={open === it}
                  onClick={() => setOpen((cur) => (cur === it ? null : it))}
                >
                  {it}
                </button>
              ))}
            </div>
            {/* ⚠️ THE BOX IS ALWAYS HERE AND ONLY ITS CONTENTS COME AND GO. The note is the whole
                answer to pressing a chip, and a screen reader said "pressed" and nothing else. A
                live region is only listened to if it was on the page before it changed, so the
                region is mounted empty and the note arrives inside it.

                ⚠️ AND IT IS UNDER ITS OWN ROW OF CHIPS. There was one box, after all sixteen, and
                on a phone 640 tall "React 19" turned green and nothing else on the screen changed:
                its note had opened 278px further down, at the bottom bar or past it. Scrolling to
                it was tried instead, and it threw the page by as much as 341px under the finger
                (both measured in review, 25 Dec 2026). */}
            <div aria-live="polite">
              {/* ⚠️ Keyed on the chip, so React replaces the paragraph rather than editing the old
                  one in place — which is what lets it fade in, and makes the change legible instead
                  of the text silently becoming different text. */}
              {open && s.items.includes(open) && (
                <p className="muted skill-note" key={open}>
                  <strong>{open}</strong> — {SKILL_NOTES[open]}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ProjectNotes({
  id,
  inline = false,
  title: Title = 'h4',
  authed = false,
}: {
  id: string
  inline?: boolean
  /** what its name is when it stands alone: a window of canvas mode is not under anything */
  title?: 'h2' | 'h4'
  authed?: boolean
}) {
  const project = projects.find((p) => p.id === id)
  if (!project) return null
  const links = project.links.filter((l) => !(authed && l.visitors))
  const body = (
    <div className="demo-notes-body" style={{ borderLeft: `3px solid ${project.accent}` }}>
      {project.blurb.map((para, i) => (
        <p key={i} className="muted">
          {para}
        </p>
      ))}
      <ul>
        {project.highlights.map((h, i) => (
          <li key={i} className="muted">
            {h}
          </li>
        ))}
      </ul>
      <p className="demo-tags">
        {project.tags.map((t) => (
          <span key={t} className="demo-tag">
            {t}
          </span>
        ))}
      </p>
      {/**
       * ⚠️ THE INTERNAL ONES USED TO BE THROWN AWAY. This filtered to `external`, so every
       * link pointing into the site was dead data that nothing could ever render — and one of them
       * mattered: the way into Dollar-a-Day. Its sample fund exists, works signed out and says
       * plainly that it is one, and the only project write-up with no demo above it was the one
       * quietly hiding the door.
       *
       * ⚠️ AND A LINK IS LEFT TO BE ONE. Every door on this page used to take its own press, stop
       * the browser and set the hash by hand, which is what the browser was about to do. What that
       * added was that Ctrl and a press, Cmd and a press, or Shift and a press opened the room here,
       * over the page, when they had asked for a tab of its own (found in review, 25 Dec 2026).
       */}
      {links.length > 0 && (
        <p className="demo-links">
          {links.map((l) =>
            l.external ? (
              <a
                key={l.href}
                className="btn btn-ghost"
                href={l.href}
                target="_blank"
                rel="noreferrer"
              >
                {l.label} ↗
              </a>
            ) : (
              <a key={l.href} className="btn btn-ghost" href={l.href}>
                {l.label} →
              </a>
            ),
          )}
        </p>
      )}
    </div>
  )

  const name = <strong>{project.title}</strong>
  const status = (
    <span className="muted">
      {STATUS_LABEL[project.status]}
      {project.period ? ` · ${project.period}` : ''}
    </span>
  )

  /**
   * ⚠️ INLINE WHEN THERE IS NOTHING ABOVE IT TO BE "IT".
   *
   * Every one of these was a <details> labelled "What went into it", and three ended up stacked
   * at the foot of the page with no demo above any of them — three identical dropdowns in a row,
   * each about a thing the reader could not see. Signed out that was exactly what happened, while
   * the Circuit's demo was members-only: its write-up fell through to the leftovers beside
   * Dollar-a-Day, and evancook.dev's sat bare at the top for the same reason. (The Circuit's
   * demo is everybody's now, so Dollar-a-Day is the one left.)
   *
   * So a write-up with nothing above it is not folded at all — it is a titled block that says
   * what it is. Only the ones attached to something visible stay a disclosure, and those NAME the
   * thing now rather than saying "it".
   *
   * ⚠️ AND ITS NAME IS A HEADING, where the folded one's is a line of text: that one sits under a
   * demo whose own name is the heading for both. The name alone. With the rest of its line in it,
   * somebody going through the headings by ear heard "Dollar-a-Day Building", which is the name of
   * a building (found in review, 25 Dec 2026).
   */
  if (inline) {
    return (
      <article className="demo-solo">
        <div className="demo-notes-head">
          <Title>{name}</Title> {status}
        </div>
        <p className="demo-solo-tagline">{project.tagline}</p>
        {body}
      </article>
    )
  }

  return (
    <details className="demo-notes">
      <summary>What went into {project.title}</summary>
      <p className="demo-notes-head">
        {name} {status}
      </p>
      {body}
    </details>
  )
}

/**
 * What the nav calls each room.
 *
 * ⚠️ TAKEN FROM PLACES RATHER THAN WRITTEN OUT. Every demo used to carry its own `open`
 * phrase — "Open the studio", "Put a song on", "Play it properly" — which read nicely and named
 * nothing a visitor could then go and find. The nav says Paint — under Play ▾ on the desktop
 * strip, on the launcher's tile on a phone — and the link under the pad said "Open the studio";
 * connecting the two was left to the reader. Now the link IS the nav's own word, so a demo and
 * its room cannot drift apart and there is no second place to keep in step.
 */
const TAB_LABEL: Record<string, string> = Object.fromEntries(PLACES.map((p) => [p.id, p.label]))
/** …and the glyph it wears there, for a door that is not attached to an invitation */
const TAB_ICON: Record<string, string> = Object.fromEntries(PLACES.map((p) => [p.id, p.icon]))

/**
 * A door from a feature into a room — DemoFoot's link, for something that is not in tryThese.
 *
 * Same rule as there: the room's name is the nav's own word and its own glyph, looked up rather
 * than typed, so what the link says is somewhere a visitor can find again. Only the words before
 * it are free ("Make a minion in"), which is also what keeps two doors into one room apart.
 */
function RoomDoor({ door, preview = false }: { door: Door; preview?: boolean }) {
  return (
    <p className="demo-foot">
      {preview && <span className="demo-preview">preview</span>}
      <a className="demo-go" href={door.href}>
        {door.say}{' '}
        <span aria-hidden className="demo-go-ic">
          {TAB_ICON[door.room]}
        </span>
        {TAB_LABEL[door.room]} <span aria-hidden>→</span>
      </a>
    </p>
  )
}

function StepArt({ id }: { id: LoopStep['id'] }) {
  /* the creature and its layers as switches: MinionParts.tsx */
  if (id === 'minion') return <MinionParts />
  if (id === 'park') {
    return (
      <HomeParkArt label="A small hand-drawn park: a pond, two trees, some rocks and a path across the grass" />
    )
  }
  /* ⚠️ ONE PICTURE, SAID ONCE. The park's label already says who is standing in it. Each of
     the three is a picture with a name of its own as well, so a screen reader was read four
     images for one illustration — the three are hidden from it, and the label is the account. */
  return (
    <HomeParkArt label="The same park with three minions in it: two small ones and a big one, the boss">
      {(park) => (
        <>
          <span className="home-park-pet" aria-hidden="true" style={{ left: '34%', top: '76%' }}>
            <HomeMinion
              art={SAMPLE_MINION}
              size={Math.round(park * 0.13)}
              watch={false}
              label="A small green minion"
            />
          </span>
          <span className="home-park-pet" aria-hidden="true" style={{ left: '52%', top: '64%' }}>
            <HomeMinion
              art={SAMPLE_FRIEND}
              size={Math.round(park * 0.12)}
              watch={false}
              label="A small yellow minion"
            />
          </span>
          {/* ⚠️ twice the others and a bit: a boss is one of your minions, big */}
          <span className="home-park-pet" aria-hidden="true" style={{ left: '77%', top: '82%' }}>
            <HomeMinion
              art={SAMPLE_BOSS}
              size={Math.round(park * 0.27)}
              facing={-1}
              watch={false}
              label="A big purple minion: the boss"
            />
          </span>
        </>
      )}
    </HomeParkArt>
  )
}

/**
 * Start here: draw a minion, draw it a park, walk in together.
 *
 * ⚠️ AN ORDERED LIST, BECAUSE IT IS AN ORDER. The three steps are one thing done in sequence — you
 * cannot stamp a creature into a park before there is a creature — and a screen reader says "list,
 * three items, one of three", which is the same information the numbered badges give the eye.
 *
 * ⚠️ AND THE PICTURES ARE MADE THE WAY THE REAL THINGS ARE. The creature is a `Drawing` with named
 * layers, moved by the rig; the park is a `Drawing` painted by the Paint room's renderer; the
 * boss is the same creature, big, because that is what a boss is. Nothing in the row is a
 * screenshot, so nothing in it can go out of date behind the code's back.
 */
function LoopFeature() {
  const titleId = useId()
  return (
    <article className="lp-feature lp-loop" aria-labelledby={titleId}>
      <p className="lp-eyebrow">{LOOP.eyebrow}</p>
      <h3 className="lp-title" id={titleId}>
        {LOOP.title}
      </h3>
      <p className="muted lp-lead">{LOOP.lead}</p>
      <ol className="lp-steps">
        {LOOP.steps.map((step, i) => (
          <li key={step.id} className="lp-step">
            <div className="lp-step-art">
              <StepArt id={step.id} />
            </div>
            {/* the words in one box, so between a phone and three columns a step can be a row:
                its picture on one side and everything said about it on the other */}
            <div className="lp-step-words">
              <h4 className="lp-step-title">
                <span className="lp-step-n" aria-hidden>
                  {i + 1}
                </span>
                {step.title}
              </h4>
              <p className="muted lp-step-line">{step.line}</p>
              {step.note && <p className="lp-note">{step.note}</p>}
              {step.tryIt && <p className="muted lp-try">{step.tryIt}</p>}
              {/* a step whose picture can be played with says, as every demo does, that it is a
                  taste of the room and not the room */}
              <RoomDoor door={step.door} preview={!!step.tryIt} />
            </div>
          </li>
        ))}
      </ol>
    </article>
  )
}

/** The Lab: what is in the room, in a visitor's words, and the one honest catch. */
function LabFeature() {
  const titleId = useId()
  return (
    <article className="lp-feature lp-labf" aria-labelledby={titleId}>
      <HomeBubbles
        label={LAB.sky}
        emptyLabel={LAB.skyEmpty}
        tryIt={LAB.tryIt}
        tryStill={LAB.tryStill}
      />
      <div className="lp-lab-body">
        <p className="lp-eyebrow">{LAB.eyebrow}</p>
        <h3 className="lp-title" id={titleId}>
          {LAB.title}
        </h3>
        <p className="lp-lead">{LAB.lead}</p>
        <p className="muted lp-lab-line">{LAB.line}</p>
        <p className="lp-note">{LAB.note}</p>
        <RoomDoor door={LAB.door} preview />
      </div>
    </article>
  )
}

/**
 * What a demo says about itself, in words that are true for this visitor.
 *
 * The snake's line says it is playing itself. For somebody who asked for less motion it holds
 * still until it is pressed (HomeSnake), so they are told that and not the other. The profile's
 * says four looks are cycling, and for them the picture is one look (TileArt, ProfileArt). And two
 * rooms that are a sandbox to a visitor are the real thing to a member, who is told so.
 */
function DemoLine({ t, authed }: { t: Invite; authed: boolean }) {
  const still = useMotionReduced()
  return (
    <p className="muted demo-line">
      {(authed && t.lineMember) || (still && t.lineStill) || t.line}
    </p>
  )
}

function DemoArt({ t }: { t: Invite }) {
  return t.live === 'scribble' ? (
    <HomeScribble />
  ) : t.live === 'snake' ? (
    <HomeSnake />
  ) : t.live === 'keys' ? (
    <HomeSequencer />
  ) : t.live === 'viz' ? (
    <HomeViz />
  ) : t.live ? (
    <TileArt kind={t.live} />
  ) : null
}

/**
 * The door out of a demo, and the admission that it is one.
 *
 * ⚠️ THE TASTE MUST NOT BE MISTAKEN FOR THE MEAL. These work, which is the risk: somebody
 * plays the snake board for a minute, decides they have seen Snake, and never opens the room with
 * the scores and the other people in it. So every one says `preview` out loud, in the same place,
 * every time — the repetition is the feature, because a label you only notice sometimes is a
 * label nobody relies on.
 *
 * ⚠️ AND THE DOOR IS NAMED AFTER THE ROOM. "Open 🎨 Paint" is the nav's own word for it and the
 * icon from the invitation, so pressing it lands somewhere they can find again by that name —
 * under Play ▾ on the desktop strip, on the launcher's tile on a phone — without this page.
 */
function DemoFoot({ t }: { t: Invite }) {
  return (
    <p className="demo-foot">
      <span className="demo-preview">preview</span>
      <a className="demo-go" href={t.href ?? `#${t.id}`}>
        Open{' '}
        <span aria-hidden className="demo-go-ic">
          {t.icon}
        </span>
        {TAB_LABEL[t.id] ?? t.title} <span aria-hidden>→</span>
      </a>
    </p>
  )
}

/**
 * Everything on this site, running.
 *
 * ⚠️ THEY ARE NOT TILES. Each was a bordered card with a rectangle of art inside it, which is
 * why they read as blocks rather than demos — a box around a live thing says "here is a picture
 * of a feature". The one demo on this page that never had the problem is the hero's keys: a band
 * with a caption under it and no box at all. So these are bands too.
 *
 * ⚠️ AND THEY ARE IN RUNS. Eight in one flat grid was a list — every demo the same weight,
 * each following the last for no reason a reader could see. Two groups with a line each gives the
 * section an argument: what you can do alone, then what needs somebody else. That is the site's
 * thesis rather than a sorting convenience.
 *
 * ⚠️ WIDTH COMES FROM THE DEMO, NOT ITS POSITION. It used to be a 2,1,1,2 cycle keyed on the
 * index, so what sat beside what was an accident of ordering — a big drawing pad next to a small
 * ring of circles, two different kinds of thing at two different sizes. That is most of what
 * "slapped together" was pointing at. Two columns now: the ones you can touch and the one showing
 * a whole page take a row to themselves, and the ambient ones pair off against each other at
 * equal width, which is the only pairing that ever looks deliberate.
 */
function Built({ authed }: { authed: boolean }) {
  const items = TRY_THESE.filter((t) => (!t.members || authed) && !t.slot)
  const shown = new Set(items.map((t) => t.project).filter(Boolean))
  const leftovers = projects.filter((p) => p.id !== 'platform' && !shown.has(p.id))
  return (
    <>
      {/**
       * ⚠️ TWO FEATURES, THEN THE RUNS. The runs below are flat on purpose and stay that way; what
       * the section lacked was a top. These are the two things nobody expects a personal site to
       * have, and until now the front door did not mention either — see showcase.ts.
       */}
      <LoopFeature />
      <LabFeature />

      {GROUPS.map((g) => {
        const run = items.filter((t) => t.group === g.id)
        if (!run.length) return null
        return (
          <div key={g.id} className="demo-run">
            <h3 className="demo-run-title">{g.title}</h3>
            <p className="muted demo-run-lead">{g.lead}</p>
            <div className="demos-grid">
              {run.map((t) => (
                <div key={t.id} className="demo">
                  {/**
                   * ⚠️ A DEMO IS A DIV, NOT A LINK. An <a> wrapping a drawing surface is
                   * broken twice over: every stroke ends in a navigation, and a control nested
                   * inside a link is not reachable on its own by a keyboard or screen reader.
                   */}
                  <div className="demo-art">
                    <DemoArt t={t} />
                  </div>
                  {/* ⚠️ A HEADING, because that is how a page is skimmed without looking at it. The
                      three steps above were headings and these were bold text, so the list a screen
                      reader makes of the page said "On your own", "With other people" and nothing of
                      what is under them: no pad, no Snake, no workout board (found in review,
                      25 Dec 2026). */}
                  <h4 className="demo-title">
                    <span aria-hidden className="demo-ic">
                      {t.icon}
                    </span>
                    <strong>{t.title}</strong>
                  </h4>
                  <DemoLine t={t} authed={authed} />
                  <DemoFoot t={t} />
                  {t.project && <ProjectNotes id={t.project} authed={authed} />}
                </div>
              ))}
            </div>
          </div>
        )
      })}

      {/**
       * ⚠️ A PROJECT WITH NO DEMO STILL NEEDS SOMEWHERE TO LIVE, and it is not a dropdown.
       * Dollar-a-Day is real money in real accounts, so there is nothing of it to play with on
       * this page. Its write-up sits here, titled, rather than hidden behind a label saying "it".
       *
       * ⚠️ AND THE REASON GIVEN WAS WRONG. It said "you would need an account", which was only
       * ever true of the Circuit — and not even of that: signed out, the Circuit wires a
       * localStorage sandbox seeded from publicSeed and renders with `demo={!authed}`, so a visitor
       * gets a board to mess with that never leaves their browser. The one project genuinely left
       * is Dollar-a-Day, and the reason is not accounts, it is that faking money is dishonest.
       */}
      {leftovers.length > 0 && (
        <div className="demo-run">
          <h3 className="demo-run-title">Also here</h3>
          <p className="muted demo-run-lead">Written up rather than shown live.</p>
          <div className="demo-solos">
            {leftovers.map((o) => (
              <ProjectNotes key={o.id} id={o.id} inline authed={authed} />
            ))}
          </div>
        </div>
      )}
    </>
  )
}

/**
 * The section "See my work" goes to: its heading at once, and what is under it a moment later.
 *
 * ⚠️ THE HEADING IS NOT PART OF WHAT WAITS. The button in the hero finds this section by its id
 * and gives the heading the keyboard, and it can be pressed as soon as it can be seen.
 */
function Demos({ authed }: { authed: boolean }) {
  const titleId = useId()
  return (
    <section
      className="demos"
      id="projects-showcase"
      aria-labelledby={titleId}
      style={{ scrollMarginTop: 'var(--lp-top)' }}
    >
      {/* focusable from a script and never from Tab: "See my work" lands here */}
      <h2 className="section-title" id={titleId} tabIndex={-1} style={{ marginBottom: '0.2rem' }}>
        What I have built
      </h2>
      {/* ⚠️ SAYS THESE ARE PREVIEWS, because that is the one thing a visitor can get wrong
          here. They work, which is the risk — somebody plays the snake board for a minute, decides
          they have seen Snake, and never opens the room with the scores and the other people in it.
          (This used to be evancook.dev's tagline, which said what the hero and About both already
          say: one app, everything live.) */}
      <p className="muted demos-lede">{DEMOS_LEAD}</p>
      <Later meanwhile={<div className="home-wait" />}>
        <Built authed={authed} />
      </Later>
    </section>
  )
}

/**
 * The end of the page.
 *
 * ⚠️ CENTRED, WHICH NOTHING ELSE HERE IS. Every band above is left-aligned and full
 * width, so a centred one reads as a different kind of thing without needing a rule or a box to
 * say so. That is the whole job: tell somebody they have reached the end, and give them the one
 * thing worth doing at the moment they have finished reading.
 */
function Ending() {
  const titleId = useId()
  return (
    <section className="home-end" aria-labelledby={titleId}>
      <h2 className="home-end-h" id={titleId}>
        {HOME.close.heading}
      </h2>
      <p className="muted home-end-line">{HOME.close.line}</p>
      <a className="btn home-end-go" href={HOME.close.action.href}>
        {HOME.close.action.label}
      </a>
    </section>
  )
}

export function EvanCook({ authed = false }: { authed?: boolean } = {}) {
  return (
    <div className="home-page">
      <Hero />
      {/* ⚠️ 3fr/2fr rather than the old equal halves. Two identical columns of prose is the same
          symmetry problem as the tiles, and these two are not equally interesting. */}
      {/* ⚠️ PROOF BEFORE CONTEXT. The hero ends on "everything here is live — press something",
          and what followed was an About card: the page made an offer and then changed the
          subject. The demos answer the sentence directly above them now, and who I am is what you
          read once you have already pressed something. */}
      <Demos authed={authed} />
      <Later>
        <section className="home-split" aria-label="About me and skills">
          <AboutMe />
          <SkillsCard />
        </section>
        <Ending />
      </Later>
    </div>
  )
}

// Home as a set of canvas windows (used by the banner's optional canvas mode). Reuses this
// file's section components, so it lives here despite the fast-refresh lint preference.
export type HomePane = { id: string; title: string; node: ReactNode }
// eslint-disable-next-line react-refresh/only-export-components
export function homePanes(): HomePane[] {
  return [
    { id: 'home:hero', title: '👋 Intro', node: <Hero windowed /> },
    { id: 'home:about', title: 'About', node: <AboutMe /> },
    { id: 'home:skills', title: 'Skills', node: <SkillsCard /> },
    /* ⚠️ The write-ups, not the cards — the cards are gone. A project's pane is its notes now,
       which is the same content the demo carries folded up.

       ⚠️ AND OPEN, BY ProjectNotes' OWN RULE: inline when there is nothing above it to be "it".
       Folded, each of these four windows was an empty box with one closed line in it, "What
       went into …", about a thing the window did not show (seen in the pane, 24 Dec 2026). */
    ...projects.map((p) => ({
      id: `home:proj:${p.id}`,
      title: p.title,
      /* a window of its own, so its name stands beside About me and Skills and not under them */
      node: <ProjectNotes id={p.id} inline title="h2" />,
    })),
  ]
}
