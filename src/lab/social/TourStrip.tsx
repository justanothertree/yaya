import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { usePartyHere } from '../../party/whereEveryone'
import { currentRoute, party, type PartyHere } from '../../party/party'
import { myPeerId, voiceSession } from '../../voice/voiceSession'
import { useMediaQuery } from '../../ui/media'
import { labSocial } from './social'
import { sharingNow } from './where'
import { CallChatButton } from './CallChatButton'
import { rescueFocus } from '../../gpu/focusRescue'
import { heldSeat } from './held'
import { hashParam } from '../links'
import {
  followStep,
  leadSaid,
  leadWords,
  leaderSees,
  placeWords,
  summaryOf,
  surprise,
  tourOf,
  whyWords,
  type FollowStep,
  type LeadHeard,
  type Shadow,
} from './tour'
import { Token } from './Token'
import { useBus } from './useBus'
import { BusPanel, FOCUS_NEXT } from './BusPanel'
import { followOffWords } from './busWords'

/**
 * The tour strip: everybody on your call, as a token on the Lab's board — who is on which toy,
 * who is with you, who is talking — with Go to open a friend's toy. The decisions are tour.ts's;
 * this only reads the call and draws the answer (docs/2026-11-22-lab-tour.md).
 *
 * ⚠️ IT OWNS ITS SUBSCRIPTIONS SO THE LAB DOES NOT. Who is talking flips several times a second in
 * a lively call, and the Lab above this is a 133-button picker around a toy that may be drawing at
 * 60fps; a speaking flip re-renders this strip and nothing else.
 */

/**
 * The call as one string, so React re-renders only when somebody joins, leaves, is renamed or
 * starts or stops talking — not on every change to the call's state (meters, streams). '' is "not
 * in a call". JSON rather than a delimiter: a name is whatever the other client sent, and a tab or
 * a newline in one would otherwise split a person in two.
 */
const callNow = () => {
  const v = voiceSession.getState()
  return v.inCall ? JSON.stringify(v.peers.map((p) => [p.id, p.name, p.speaking])) : ''
}
const onHash = (fn: () => void) => {
  window.addEventListener('hashchange', fn)
  return () => window.removeEventListener('hashchange', fn)
}
const onVisible = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}
const tabHidden = () => document.visibilityState !== 'visible'
const roomNow = () => voiceSession.getState().roomId
/* the strip's own two bus buttons, pressed through the same path as the panel's */
const START = { act: 'start', label: '🚌 Start a party tour' } as const
const OFF = { act: 'off', label: 'Hop off' } as const
/** viewing a saved match: the address carries `&match=`, and a move would rebuild it without */
const inMatchNow = () => !!hashParam('match')
/**
 * Who the leader's screen reader has been told follows them (tour.ts's leadSaid), for the call it
 * was said in. ⚠️ IN THE MODULE, NOT THE STRIP: a strip that remounts — the Lab left for another
 * page and come back to — is not a follow starting, and would otherwise say it again.
 */
let told: { room: string | null; heard: LeadHeard } = { room: null, heard: new Map() }
/* ⚠️ AND FORGOTTEN WHEN THE CALL ENDS, WHEREVER YOU ARE. Kept by room alone, a call left from
   another page and joined again in the same room — a dropped connection, a rejoin — still held
   who had been told, so Bo following again at once was drawn and never said (measured on the dev
   call, 28 Nov 2026: the line in the second call, nothing in the status region). The strip is not
   mounted off the Lab to see the call end, so this is told here. */
voiceSession.subscribe(() => {
  if (!voiceSession.getState().inCall && told.heard.size) told = { room: null, heard: new Map() }
})

export function TourStrip({
  current,
  toys,
  onGo,
  following,
  onFollow,
  onLead,
  filter,
  kindOf,
  rollable,
  onShow,
}: {
  /** the toy on your screen */
  current: string
  /** every toy your Lab lists, by id: only these can be gone to */
  toys: ReadonlyMap<string, string>
  /** open a toy, the way the picker does — a choice of your own, so it ends a follow */
  onGo: (toy: string) => void
  /** whom you are following, or null */
  following: string | null
  onFollow: (id: string | null) => void
  /** open a toy WITHOUT ending the follow: the move a follow makes */
  onLead: (toy: string) => void
  /** the kind the Lab's filter brings forward, or 'all', and each toy's kind: for 🎲 */
  filter: string
  kindOf: (toy: string) => string | undefined
  /** the toys listed for everybody — never one the owner hid, even on an admin's screen */
  rollable: readonly string[]
  /** open a toy WITHOUT a follow of its own: the party tour's hop, which has already ended one */
  onShow: (toy: string) => void
}) {
  const byRoute = usePartyHere()
  const verdict = useSyncExternalStore(labSocial.subscribe, labSocial.get, labSocial.get)
  const sharing = useSyncExternalStore(party.subscribe, sharingNow, sharingNow)
  const call = useSyncExternalStore(voiceSession.subscribe, callNow, callNow)
  const room = useSyncExternalStore(voiceSession.subscribe, roomNow, roomNow)
  const route = useSyncExternalStore(onHash, currentRoute, currentRoute)
  const wide = useMediaQuery('(min-width: 700px)')
  const [open, setOpen] = useState(false)
  const headId = useId()
  const listId = useId()
  /* a Go that goes away while it holds the focus — its friend moved, or stopped sharing — hands
     the focus on within the strip, the way the Lab's toys do (focusRescue.ts) */
  const stopRescue = useRef<(() => void) | null>(null)
  const watch = useCallback((el: HTMLElement | null) => {
    stopRescue.current?.()
    stopRescue.current = el ? rescueFocus(el) : null
  }, [])

  const here = useMemo(() => {
    const by: Record<string, PartyHere> = {}
    for (const p of Object.values(byRoute).flat()) by[p.id] = p
    return by
  }, [byRoute])
  const roster = useMemo(
    () =>
      call
        ? (JSON.parse(call) as [string, string, boolean][]).map(([id, name, speaking]) => ({
            id,
            name,
            speaking,
          }))
        : [],
    [call],
  )
  const tour = useMemo(() => {
    return tourOf({
      inCall: call !== '',
      onLabPage: route === 'lab',
      sharing,
      verdict,
      me: myPeerId(),
      roster,
      here,
      myToy: current,
      openable: (t) => toys.has(t),
    })
  }, [here, roster, call, route, sharing, verdict, current, toys])

  const toyName = (t: string) => toys.get(t) ?? t
  /* names of everybody seen on this call, kept after they go: "Ann left the call" is said about
     somebody who is, by then, no longer on the roster — and a rider who left is still on the bus */
  const seenNames = useRef(new Map<string, string>())
  for (const p of roster) seenNames.current.set(p.id, p.name.slice(0, 40))
  const leaderName = (following && seenNames.current.get(following)) || 'your friend'
  /* ⚠️ ONE STATUS REGION FOR THE FOLLOW AND THE BUS, THE LATEST SENTENCE WINNING. Two regions
     would each be read out, in whichever order the screen reader takes them, and the bus ending a
     follow is one event that both of them would want to describe. */
  /* a sentence said again is written again: kept as a count beside the words, so the region's
     one line is a new node each time and "Bo is following you." twice is read twice */
  const [said, setSaid] = useState({ text: '', n: 0 })
  const say = useCallback((text: string) => setSaid((s) => ({ text, n: s.n + 1 })), [])
  const statusRef = useRef<HTMLParagraphElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const noteRef = useRef<HTMLParagraphElement>(null)
  const heldFocusRef = useRef(false)
  const why = tour?.why
  useLayoutEffect(() => {
    if (why && heldFocusRef.current && document.activeElement === document.body)
      noteRef.current?.focus({ preventScroll: true })
    heldFocusRef.current = false
  }, [why])
  const { step, hidden, follow } = useFollow({
    inCall: call !== '',
    onLabPage: route === 'lab',
    following,
    onFollow,
    onLead,
    leader: following ? here[following] : undefined,
    onRoster: !!following && roster.some((p) => p.id === following),
    gateOpen: verdict.allowed,
    sharing,
    current,
    toys,
    people: roster.length + 1,
    leaderName,
    statusRef,
    say,
  })
  const bus = useBus({
    inCall: call !== '',
    room,
    onLabPage: route === 'lab',
    gateOpen: verdict.allowed,
    sharing,
    me: myPeerId(),
    lab: byRoute.lab,
    roster,
    current,
    toys,
    rollable,
    kindOf,
    filter,
    name: (id) => seenNames.current.get(id) ?? null,
    following,
    leaderName,
    show: onShow,
    onGo,
    endFollow: (words) => follow(null, words),
    say,
  })
  const riding = !!bus.model?.riding
  const descId = useId()

  /* the leader hears a follow start, once (tour.ts's leadSaid): keyed on who follows and who is
     quiet, so a heartbeat or a pointer moving asks nothing. Asked with places only while your own
     `where` names your toy — the strip showing places, your tab visible — and with none otherwise,
     which starts every follower's clock again: their `fol` waits for your toy */
  const people = tour?.why === null && !hidden ? tour.people : null
  const followKey = people ? people.map((p) => `${p.id}:${p.followsMe}:${p.place.at}`).join() : ''
  const peopleRef = useRef(people)
  peopleRef.current = people
  const showing = people !== null
  useEffect(() => {
    if (told.room !== room) told = { room, heard: new Map() }
    const r = leadSaid(told.heard, peopleRef.current, performance.now())
    told = { room, heard: r.heard }
    if (r.text) say(r.text)
  }, [followKey, room, showing, say])

  /* what a screen reader hears: the follow starting, moving, offering and stopping — never the
     waits, which change as the leader wanders and would talk over the call.
     ⚠️ THE FIRST CHILD OF THE WRAP IN EVERY BRANCH, SO IT IS ONE ELEMENT FOR AS LONG AS THE STRIP IS
     ON SCREEN. It was inside each branch, so the gate shutting — one of the things it announces —
     unmounted it and mounted a new one already holding the sentence: no live region changed,
     which is the change a screen reader reliably reads, and the stale sentence came back in yet
     another new region when the tour did. */
  const live = (
    <p className="sr-only" role="status">
      <span key={said.n}>{said.text}</span>
    </p>
  )

  /* ⚠️ THE FOCUS SURVIVES THE STRIP TURNING INTO A SENTENCE. A stranger joining shuts the gate, and
     the strip — with the Stop or Follow that had the focus — becomes one line; the focus would fall
     to the top of the page. Whether the strip held it is read as this render begins, while the old
     controls are still there, and the sentence takes it after the change: it says why the strip
     went. */
  heldFocusRef.current = !!wrapRef.current?.contains(document.activeElement)

  if (!tour) return null
  if (tour.why !== null) {
    const words = whyWords(tour.why, tour.names)
    return (
      <div className="lab-tour-wrap" ref={wrapRef}>
        {live}
        {words && (
          <p className="lab-tour-note" tabIndex={-1} ref={noteRef}>
            {words}
          </p>
        )}
      </div>
    )
  }

  const quiet = tour.people.every((p) => p.place.at === 'quiet')
  /* 🎲: a pick like the picker's, so it ends your own follow, and anybody following you comes.
     ⚠️ NOT WHILE YOU RIDE: the bus's own 🎲 is the roll then, and two dice side by side — one
     taking the call somewhere, one taking only you — is a choice nobody should have to read */
  const dice = !riding && (
    <button
      className="btn btn-ghost lab-tour-dice"
      onClick={() => {
        const toy = surprise(rollable, current, kindOf, filter, Math.random)
        if (toy) onGo(toy)
      }}
    >
      🎲 Surprise us
    </button>
  )
  /* the party tour starts here, once this browser has listened long enough to find one already
     going — before that the button is absent, not disabled, so nobody starts a second by accident */
  const noTour = !bus.model || (bus.model.view.bus.phase === 'end' && bus.model.closed)
  const startTour = bus.canStart && noTour && (
    <button
      className="btn btn-ghost lab-tour-dice lab-bus-start"
      data-focus-next={FOCUS_NEXT}
      onClick={() => bus.act(START)}
    >
      🚌 Start a party tour
    </button>
  )
  const hopOff = riding && (
    <button
      className="btn btn-ghost lab-tour-dice"
      data-focus-next={FOCUS_NEXT}
      onClick={() => bus.act(OFF)}
    >
      Hop off
    </button>
  )
  const panel = (
    <BusPanel
      model={bus.model}
      act={bus.act}
      wide={wide}
      sayRef={bus.sayRef}
      firstFaceRef={bus.firstFaceRef}
    />
  )
  const n = tour.people.length
  const list = (
    <ul className="lab-tour-people" id={listId} hidden={!wide && !open}>
      <li className="lab-tour-one is-me">
        <Token id={tour.me} name="" place={{ at: 'with' }} speaking={false} me />
        <span className="lab-tour-who">
          <b className="lab-tour-name">You</b>
          <span className="lab-tour-at">on {toyName(current)}</span>
        </span>
      </li>
      {tour.people.map((p) => (
        <Chip
          key={p.id}
          p={p}
          toyName={toyName}
          onGo={onGo}
          followed={following === p.id}
          describedBy={descId}
          onFollow={() => {
            if (following === p.id) return follow(null)
            /* ⚠️ FOLLOW STAYS WHILE YOU RIDE, AND PRESSING IT IS GETTING OFF: a follow and a seat on
               the bus would each move you, to different places. It says so, rather than leaving
               the bus behind without a word */
            if (riding) {
              bus.hopOff()
              return follow(p.id, followOffWords(p.name))
            }
            follow(p.id)
          }}
        />
      ))}
    </ul>
  )
  /* what pressing Follow tells, said before the press: every Follow not yet pressed is described
     by it. Hidden, so it is read as each one's description and never again as a line of its own */
  const followTells = (
    <span id={descId} hidden>
      The friend you follow can see that you&apos;re following them.
    </span>
  )

  /* the leader's one line: who follows them now — and nothing at nought (tour.ts's leadWords) */
  const leadText = leadWords(tour.people)
  const lead = leadText && (
    <p className="lab-tour-lead">
      <span aria-hidden>👣 </span>
      {leadText}
    </p>
  )
  const row = following && step && (
    <FollowRow
      step={step}
      sees={leaderSees(step, hidden)}
      name={leaderName}
      toyName={toyName}
      onGo={onLead}
      onStop={() => follow(null)}
      statusRef={statusRef}
    />
  )
  if (wide)
    return (
      <div className="lab-tour-wrap" ref={wrapRef}>
        {live}
        <section className="lab-tour" aria-labelledby={headId} ref={watch}>
          <div className="lab-tour-head">
            <h3 className="fw-h lab-tour-title" id={headId}>
              👥 In the Lab with the call
            </h3>
            <span className="lab-tour-acts">
              {startTour}
              {dice}
              <CallChatButton />
            </span>
          </div>
          {quiet && (
            <p className="lab-tour-quiet">
              Nobody else is showing where they are right now. Anyone who isn&apos;t sharing can
              press 🫱 in the call bar.
            </p>
          )}
          {panel}
          {row}
          {lead}
          {list}
          {followTells}
        </section>
      </div>
    )

  /* ⚠️ A PHONE GETS ONE ROW, NOT ONE ROW PER PERSON: above the kinds and a 133-toy picker, a
     strip of twelve 44px rows would push the toy itself two screens down. The line says where
     everybody is; the list is a press away. A button with aria-expanded rather than a <details>,
     because a closed fold hides its contents where no computed style can see it (CLAUDE.md §2). */
  return (
    <div className="lab-tour-wrap" ref={wrapRef}>
      {live}
      <section className="lab-tour is-phone" aria-labelledby={headId} ref={watch}>
        <h3 className="sr-only" id={headId}>
          In the Lab with the call
        </h3>
        <div className="lab-tour-sum">
          <span className="lab-tour-stack" aria-hidden>
            {tour.people.slice(0, 4).map((p) => (
              <Token key={p.id} {...p} />
            ))}
            {n > 4 && <span className="lab-tour-more">+{n - 4}</span>}
          </span>
          <span className="lab-tour-line">
            {following ? `👣 Following ${leaderName}` : summaryOf(tour.people, toyName)}
          </span>
          {/* the two buttons are one group, so when the row is too narrow for both beside the
              line they move to a row of their own together, rather than crushing the line to a
              word (mobileAudit, measured with three 20-character names at 375) */}
          <span className="lab-tour-sum-acts">
            {bus.canStart && noTour && (
              /* the visible word is inside the name, so a voice user can say "Tour" */
              <button
                className="btn btn-ghost lab-tour-toggle lab-bus-start"
                aria-label="Tour: start a party tour"
                data-focus-next={FOCUS_NEXT}
                onClick={() => bus.act(START)}
              >
                🚌 Tour
              </button>
            )}
            <button
              className="btn btn-ghost lab-tour-toggle"
              aria-expanded={open}
              aria-controls={listId}
              aria-label={open ? 'Hide who is where' : `Show ${n} — who is where in the call`}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? 'Hide' : `Show ${n}`}
            </button>
          </span>
        </div>
        {panel}
        {row}
        {lead}
        {open && (
          <div className="lab-tour-head">
            <span className="lab-tour-acts">
              {dice}
              {hopOff}
              <CallChatButton />
            </span>
          </div>
        )}
        {list}
        {followTells}
      </section>
    </div>
  )
}

function Chip({
  p,
  toyName,
  onGo,
  followed,
  describedBy,
  onFollow,
}: {
  p: Shadow
  toyName: (toy: string) => string
  onGo: (toy: string) => void
  followed: boolean
  /** the sentence saying the one you follow can see it, for a Follow not yet pressed */
  describedBy: string
  onFollow: () => void
}) {
  const at = p.place
  return (
    <li className="lab-tour-one">
      <Token {...p} />
      <span className="lab-tour-who">
        <b className="lab-tour-name">{p.name}</b>
        {/* the place ellipses and "talking" never does: it is the half of the talking signal
            that is not colour, so it cannot be the part a narrow chip cuts off */}
        <span className="lab-tour-at">
          <span className="lab-tour-place">{placeWords(at, toyName)}</span>
          {p.speaking && <span className="lab-tour-talking"> · talking</span>}
        </span>
      </span>
      {at.at === 'toy' && (
        <button
          className="btn btn-ghost lab-tour-go"
          aria-label={`Go to ${toyName(at.toy)}, where ${p.name} is`}
          onClick={() => {
            /* ⚠️ GO REMOVES ITSELF: on their toy, they are "with you" and Go is gone. So the focus
               goes first to that toy's button in the picker — pressed now, and still there —
               rather than falling to the top of the page with the button it was on. */
            document
              .querySelector<HTMLElement>(`.lab-picker button[data-toy="${CSS.escape(at.toy)}"]`)
              ?.focus()
            onGo(at.toy)
          }}
        >
          Go
        </button>
      )}
      {/* a name that says what pressing does, rather than aria-pressed AND a name that changes:
          "Follow Ann", then "Stop following Ann" — each holds the word on the button */}
      <button
        className={`btn btn-ghost lab-tour-follow${followed ? ' is-on' : ''}`}
        aria-label={followed ? `Stop following ${p.name}` : `Follow ${p.name}`}
        aria-describedby={followed ? undefined : describedBy}
        onClick={onFollow}
      >
        {followed ? 'Following' : 'Follow'}
      </button>
    </li>
  )
}

/** what pressing Follow tells, said with the press while it is true (tour.ts's leaderSees) */
const seesWords = (sees: boolean, name: string) =>
  sees ? ` ${name} can see that you're following.` : ''

/** the follow row's words for a wait, an offer or a settled follow; `sees`: tour.ts's leaderSees */
function rowWords(
  step: FollowStep,
  sees: boolean,
  name: string,
  toyName: (t: string) => string,
): string {
  if (step.do === 'offer') {
    const why =
      step.why === 'seat'
        ? "You're in a game here, so you stayed."
        : step.why === 'match'
          ? "You're watching a match here, so you stayed."
          : step.why === 'playing'
            ? 'You were playing, so you stayed.'
            : 'You stayed.'
    return `${name} went to ${toyName(step.toy)}. ${why}`
  }
  if (step.do === 'wait')
    switch (step.why) {
      case 'quiet':
        return `Waiting for ${name}: they're not showing where they are right now.`
      case 'away':
        return `${name} is elsewhere on the site. You'll go when they're back on a toy.`
      case 'unsaid':
        return `${name} is in the Lab but isn't saying which toy.`
      case 'unopenable':
        return `${name} is on a toy that isn't in your Lab.`
      case 'settling':
        return `${name} is moving. You'll follow when they settle.`
      case 'crossed':
        return `You and ${name} swapped places. One of you will join the other in a moment.`
      default:
    }
  return sees
    ? `You'll go where ${name} goes, and ${name} can see that you're following. Pick a toy yourself to stop.`
    : `You'll go where ${name} goes. Pick a toy yourself to stop.`
}

function FollowRow({
  step,
  sees,
  name,
  toyName,
  onGo,
  onStop,
  statusRef,
}: {
  step: FollowStep
  sees: boolean
  name: string
  toyName: (t: string) => string
  onGo: (toy: string) => void
  onStop: () => void
  statusRef: RefObject<HTMLParagraphElement | null>
}) {
  return (
    <div className="lab-tour-follow-row">
      {/* focusable, so a follow move that takes away the control you were on leaves you here
          rather than on the page (useFollow), and the words you land on say why */}
      <p className="lab-tour-follow-say" ref={statusRef} tabIndex={-1}>
        <b>👣 Following {name}.</b> {rowWords(step, sees, name, toyName)}
      </p>
      <span className="lab-tour-follow-acts">
        {step.do === 'offer' && (
          <button
            className="btn btn-ghost lab-tour-go"
            aria-label={`Go to ${toyName(step.toy)} with ${name}`}
            onClick={() => onGo(step.toy)}
          >
            Go
          </button>
        )}
        <button
          className="btn btn-ghost lab-tour-go"
          aria-label={`Stop following ${name}`}
          onClick={onStop}
        >
          Stop
        </button>
      </span>
    </div>
  )
}

/**
 * Following somebody: tour.ts's followStep, asked again whenever anything it reads changes, and
 * once more when a settle runs out. It moves you through GpuLab's `show` (onLead), which keeps the
 * follow; any toy you pick yourself goes through `pick`, which ends it. A move is one `where`, the
 * same as choosing the toy by hand; and since the leader sees who follows them (gate.ts's
 * labWhere), a change of whom you follow — Follow, Stop, a pick that ends it — is one `where` more,
 * said at once so their strip is not a heartbeat behind (party.ts subscribes to following.ts).
 */
function useFollow(a: {
  inCall: boolean
  /** the Lab is the page: off it, a Lab still open in a canvas window is not touring */
  onLabPage: boolean
  following: string | null
  onFollow: (id: string | null) => void
  onLead: (toy: string) => void
  leader: PartyHere | undefined
  onRoster: boolean
  gateOpen: boolean
  sharing: boolean
  current: string
  toys: ReadonlyMap<string, string>
  people: number
  leaderName: string
  statusRef: RefObject<HTMLParagraphElement | null>
  /** the strip's one status region, shared with the party tour */
  say: (text: string) => void
}) {
  const { inCall, onLabPage, following, onRoster, gateOpen, sharing, current, toys, people } = a
  const held = useSyncExternalStore(heldSeat.subscribe, heldSeat.get, heldSeat.get)
  const inMatch = useSyncExternalStore(onHash, inMatchNow, inMatchNow)
  const hidden = useSyncExternalStore(onVisible, tabHidden, tabHidden)
  const [step, setStep] = useState<FollowStep | null>(null)
  const [tick, setTick] = useState(0)
  /* kept between asks, never rendered: the press itself; the last press inside the toy; the toy
     already offered this move, and the offer as first made (so its reason stays on screen); the
     leader's toy when it last changed, and the last toy they actually named; and the toy your
     last follow move took you away from */
  const first = useRef(false)
  const lastPlay = useRef(-Infinity)
  const offered = useRef<string | null>(null)
  const lastOffer = useRef<Extract<FollowStep, { do: 'offer' }> | null>(null)
  const seen = useRef<{ who: string | null; sub: string | undefined; at: number }>({
    who: null,
    sub: undefined,
    at: 0,
  })
  const lastNamed = useRef<string | undefined>(undefined)
  const left = useRef<{ toy: string; at: number } | null>(null)
  /* whom the last ask was about, and whether the follow it ended was ended here — so a follow
     ended by a toy you picked yourself (GpuLab's pick, or a link) can say so */
  const was = useRef<string | null>(null)
  const endedHere = useRef(false)
  /* what the press itself said, when its first sentence is somebody else's (the bus's) */
  const opening = useRef<string | null>(null)
  /* the latest callbacks and names, read by the effect without making it re-run on every render */
  const latest = useRef(a)
  latest.current = a

  const leaderRoute = a.leader?.route
  const leaderSub = a.leader?.sub

  /**
   * Pressing or typing inside the toy is playing it, and a follow offers rather than pulls you out.
   *
   * ⚠️ ON THE WINDOW, IN THE CAPTURE PHASE, AND ALWAYS — not on the document and only while
   * following. A toy that takes its keys on the window and stops them there never let them reach a
   * document listener, so its player was "not playing"; and a press made just before pressing
   * Follow is still playing. A key counts unless the focus is on a control outside the toy,
   * because the toys that listen on the window are played with the focus on the page — on the body,
   * or on the <main> the router focuses.
   */
  useEffect(() => {
    if (!inCall) return
    const on = (e: Event) => {
      const t = e.target instanceof Element ? e.target : null
      const f = document.activeElement
      const inToy = !!(t?.closest('.lab-toy') || f?.closest('.lab-toy'))
      const onAControl = !!f?.closest(
        'button, a[href], input, select, textarea, [contenteditable="true"], [role="button"]',
      )
      if (inToy || (e.type === 'keydown' && !onAControl && !!document.querySelector('.lab-toy')))
        lastPlay.current = performance.now()
    }
    window.addEventListener('pointerdown', on, true)
    window.addEventListener('keydown', on, true)
    return () => {
      window.removeEventListener('pointerdown', on, true)
      window.removeEventListener('keydown', on, true)
    }
  }, [inCall])

  useEffect(() => {
    const setSaid = latest.current.say
    if (!following) {
      if (!inCall) setSaid('')
      else if (was.current && !endedHere.current)
        setSaid("You picked a toy yourself, so you've stopped following.")
      was.current = null
      endedHere.current = false
      setStep(null)
      seen.current = { who: null, sub: undefined, at: 0 }
      lastNamed.current = undefined
      left.current = null
      lastOffer.current = null
      return
    }
    was.current = following
    /* the call is over, or the Lab is no longer the page: the call bar says the first, and a Lab
       left open in a canvas window over another page is not something to steer from out of sight */
    if (!inCall || !onLabPage) {
      endedHere.current = true
      latest.current.onFollow(null)
      return
    }
    const now = performance.now()
    const started = seen.current.who !== following
    if (started || seen.current.sub !== leaderSub)
      seen.current = { who: following, sub: leaderSub, at: now }
    /* ⚠️ A TOY DECLINED STAYS DECLINED UNTIL THE LEADER NAMES ANOTHER. A leader who hides their tab
       goes quiet and comes back on the same toy; that is not a move, and must not turn a toy you
       stayed out of into one you are taken to. */
    if (started || (leaderSub !== undefined && leaderSub !== lastNamed.current)) {
      offered.current = null
      lastOffer.current = null
    }
    if (leaderSub !== undefined) lastNamed.current = leaderSub
    const s = followStep({
      onRoster,
      gateOpen,
      sharing,
      leader: leaderRoute ? { route: leaderRoute, sub: leaderSub } : undefined,
      myToy: current,
      openable: (t) => toys.has(t),
      hidden,
      seated: held === current,
      inMatch,
      first: first.current,
      since: seen.current.at,
      now,
      people,
      lastPlay: lastPlay.current,
      offered: offered.current,
      left: left.current,
      goesFirst: (myPeerId() ?? '') < following,
    })
    /* the press is spent on its first ask, whatever that answered, and so are its words */
    first.current = false
    const firstWords = opening.current
    opening.current = null
    const { leaderName: name, onFollow, onLead, statusRef } = latest.current
    const toyName = (t: string) => toys.get(t) ?? t
    if (s.do === 'stop') {
      setStep(s)
      setSaid(
        s.why === 'left'
          ? `${name} left the call. You've stopped following.`
          : s.why === 'gate'
            ? "Toys are private in this call now. You've stopped following."
            : "You stopped sharing. You've stopped following.",
      )
      endedHere.current = true
      onFollow(null)
      return
    }
    if (s.do === 'offer') {
      /* an offer made once keeps its first words — "you're in a game here" — when it is asked
         again for a reason that has since gone */
      const shown = s.why === 'offered' && lastOffer.current?.toy === s.toy ? lastOffer.current : s
      setStep(shown)
      if (offered.current !== s.toy) {
        offered.current = s.toy
        lastOffer.current = s
        setSaid(firstWords ?? `${name} went to ${toyName(s.toy)}. You stayed.`)
      }
      return
    }
    setStep(s)
    if (s.do === 'go') {
      /* ⚠️ THE FOCUS GOES SOMEWHERE THAT STAYS. A move remounts the toy, so a focused control
         inside it vanishes and the keyboard lands on the page; the follow row is focusable and
         says what just happened. Moved BEFORE the toy changes, so the Lab's focus rescue
         (focusRescue.ts) sees the focus already outside the toy and does not pull it back in.
         Only a KEYBOARD focus, and without scrolling: a mouse or a finger that last touched the
         toy is looking at the stage, and the rescue puts its focus on the new toy there. */
      const f = document.activeElement
      if (f?.closest('.lab-toy') && f.matches(':focus-visible'))
        statusRef.current?.focus({ preventScroll: true })
      left.current = { toy: current, at: now }
      onLead(s.toy)
      setSaid(
        firstWords ?? `Following ${name} to ${toyName(s.toy)}.${seesWords(leaderSees(s), name)}`,
      )
      return
    }
    if (started)
      setSaid(firstWords ?? `Following ${name}.${seesWords(leaderSees(s, hidden), name)}`)
    if (s.at !== undefined) {
      const t = window.setTimeout(() => setTick((n) => n + 1), Math.max(0, s.at - now) + 5)
      return () => window.clearTimeout(t)
    }
  }, [
    inCall,
    onLabPage,
    following,
    onRoster,
    gateOpen,
    sharing,
    leaderRoute,
    leaderSub,
    current,
    toys,
    hidden,
    held,
    inMatch,
    people,
    tick,
  ])

  /**
   * Start or stop following: the press itself goes at once (followStep's `first`). `words`, when
   * something else ended or began it — the bus — is said instead of the follow's own sentence.
   */
  const follow = (id: string | null, words?: string) => {
    first.current = id !== null
    offered.current = null
    lastOffer.current = null
    opening.current = id ? (words ?? null) : null
    if (!id) {
      endedHere.current = true
      a.say(words ?? "You've stopped following.")
    }
    a.onFollow(id)
  }
  return { step, hidden, follow }
}
