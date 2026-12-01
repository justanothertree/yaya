import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import type { PartyHere } from '../../party/party'
import { myPeerId } from '../../voice/voiceSession'
import { heldSeat } from './held'
import { hashParam } from '../links'
import { followStep, leaderSees, type FollowStep } from './tour'

/*
 * TourStrip's Follow, as a hook of its own. ⚠️ MOVED OUT OF TourStrip.tsx UNCHANGED, SO A TEST CAN
 * ASK IT: a .tsx module exports components only (react-refresh), and this hook was the only path
 * from followStep's answer to a move, an offer or a stop, with nothing able to turn red if that
 * path broke (useFollow.hook.test.ts).
 */

const onVisible = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}
const tabHidden = () => document.visibilityState !== 'visible'
/** viewing a saved match: the address carries `&match=`, and a move would rebuild it without */
const inMatchNow = () => !!hashParam('match')
/** the address changing: TourStrip's route reads it too, through this one subscription */
export const onHash = (fn: () => void) => {
  window.addEventListener('hashchange', fn)
  return () => window.removeEventListener('hashchange', fn)
}

/** what pressing Follow tells, said with the press while it is true (tour.ts's leaderSees) */
const seesWords = (sees: boolean, name: string) =>
  sees ? ` ${name} can see that you're following.` : ''

/**
 * The follow row's words for a wait, an offer or a settled follow, after "👣 Following Ann." —
 * `sees`: tour.ts's leaderSees. Moved here from TourStrip.tsx so a test can ask them of the
 * step this hook produces (a .tsx module exports components only). Drawn, never announced: a wait
 * says nothing to the screen reader, and the row is where it can be read.
 */
export function rowWords(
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
      case 'solo':
        /* no Go in the row (rowGo, below, is an offer's alone): there is nothing to play
           together there, and the leader's chip keeps its own Go for anybody who wants it anyway */
        return `${name} is on ${toyName(step.toy)}, a toy you'd each play alone, so you stayed. You'll go when they open one you can play together.`
      case 'settling':
        return `${name} is moving. You'll follow when they settle.`
      case 'crossed':
        return `You and ${name} swapped places. One of you will join the other in a moment.`
      default:
    }
  /* ⚠️ NOT "wherever they go" since 30 Nov 2026: a toy you would each play alone is waited out
     (`solo`), so the promise is the toys you can play together */
  return sees
    ? `You'll go with ${name} to any toy you can play together, and ${name} can see that you're following. Pick a toy yourself to stop.`
    : `You'll go with ${name} to any toy you can play together. Pick a toy yourself to stop.`
}

/**
 * The toy the follow row's Go takes you to, or null for no Go: an offer's toy and nothing else.
 * An offer is the one step where you stayed behind a toy you could play together, so it is the one
 * a press should take you to; every wait — `solo` above all, a leader on a toy you would each play
 * alone — has nowhere together to go, and the leader's own chip keeps its Go for anybody who wants
 * it anyway (that press is their own pick, and ends the follow). Moved out of FollowRow so a test
 * can ask it: with the decision inline, a Go drawn on the solo row turned nothing red.
 */
export const rowGo = (step: FollowStep): string | null => (step.do === 'offer' ? step.toy : null)

/**
 * Following somebody: tour.ts's followStep, asked again whenever anything it reads changes, and
 * once more when a settle runs out. It moves you through GpuLab's `show` (onLead), which keeps the
 * follow; any toy you pick yourself goes through `pick`, which ends it. A move is one `where`, the
 * same as choosing the toy by hand; and since the leader sees who follows them (gate.ts's
 * labWhere), a change of whom you follow — Follow, Stop, a pick that ends it — is one `where` more,
 * said at once so their strip is not a heartbeat behind (party.ts subscribes to following.ts).
 */
export function useFollow(a: {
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
