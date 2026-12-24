import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import type { PartyHere } from '../../party/party'
import { myPeerId, voiceSession } from '../../voice/voiceSession'
import { followAuto } from './following'
import { heldSeat } from './held'
import { inviteNow } from './inviteNow'
import { hashParam } from '../links'
import {
  INVITE_PIN_MS,
  followStep,
  inviteOf,
  lapsedInvite,
  lapsedInviteOf,
  leaderSees,
  leavesNow,
  type FollowStep,
  type Invite,
} from './tour'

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

/**
 * A follow that LAPSED — ended by your own pick or by leaving the Lab, never by Stop, the bus, the
 * gate, sharing or the leader leaving — kept for its one invite (tour.ts's lapsedInviteOf): whom you
 * followed, the toy they were on when it lapsed, the toy you were invited to once there is one, and
 * since when their toy has been the one it is.
 *
 * ⚠️ IN THE MODULE, NOT THE HOOK: leaving the Lab unmounts the strip, and the invite is for coming
 * back. ⚠️ AND FORGOTTEN WHEN THE CALL ENDS, WHEREVER YOU ARE — TourStrip's `told` was kept by room
 * alone and a rejoined call inherited it (28 Nov 2026); this is told by the call itself.
 */
type Lapse = {
  leader: string
  declined: string | undefined
  invited: string | null
  seen: { sub: string | undefined; at: number }
  madeAt: number
  said: boolean
}
let lapse: Lapse | null = null
const lapseListeners = new Set<() => void>()
const setLapse = (next: Lapse | null) => {
  if (lapse === next) return
  lapse = next
  lapseListeners.forEach((l) => l())
}
/** whom a lapsed follow was of, for TourStrip to read them from the party and the call */
export const lapsedFrom = {
  get: (): string | null => lapse?.leader ?? null,
  subscribe(fn: () => void) {
    lapseListeners.add(fn)
    return () => {
      lapseListeners.delete(fn)
    }
  },
}
/** the bus boarded, or anything else that is a choice of its own: no invite comes of the lapse */
export const forgetLapse = () => setLapse(null)
voiceSession.subscribe(() => {
  if (lapse && !voiceSession.getState().inCall) setLapse(null)
})
const lapseOf = (leader: string, toy: string | undefined, at: number): Lapse => ({
  leader,
  declined: toy,
  invited: null,
  seen: { sub: toy, at },
  madeAt: 0,
  said: false,
})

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
    /* ⚠️ "went to" ONLY ABOUT A MOVE: an offer on the toy the leader was on when you pressed
       Follow says where they are (tour.ts's `already`, bug d) */
    return `${name} ${step.already ? 'is on' : 'went to'} ${toyName(step.toy)}. ${why}`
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
        /* ⚠️ NOT "You'll follow" TO SOMEBODY A SEAT OR A MATCH WILL KEEP: the offer after the settle
           says "so you stayed", and the settle was promising the opposite (review, 1 Dec 2026) */
        return step.stays === 'seat'
          ? `${name} is moving. You're in a game here, so you'll stay.`
          : step.stays === 'match'
            ? `${name} is moving. You're watching a match here, so you'll stay.`
            : `${name} is moving. You'll follow when they settle.`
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
  /** somebody on the call as the party and the roster have them: whom a lapsed follow was of */
  friend?: (id: string) => { leader: PartyHere | undefined; onRoster: boolean; name: string }
}) {
  const { inCall, onLabPage, following, onRoster, gateOpen, sharing, current, toys, people } = a
  const held = useSyncExternalStore(heldSeat.subscribe, heldSeat.get, heldSeat.get)
  const inMatch = useSyncExternalStore(onHash, inMatchNow, inMatchNow)
  const hidden = useSyncExternalStore(onVisible, tabHidden, tabHidden)
  const auto = useSyncExternalStore(followAuto.subscribe, followAuto.get, followAuto.get)
  const lapsedId = useSyncExternalStore(lapsedFrom.subscribe, lapsedFrom.get, lapsedFrom.get)
  /* the lapsed leader as the party has them now: their toy changing asks again */
  const lapsed = !following && lapsedId ? a.friend?.(lapsedId) : undefined
  const lapsedRoute = lapsed?.leader?.route
  const lapsedSub = lapsed?.leader?.sub
  const lapsedOnRoster = !!lapsed?.onRoster
  const [step, setStep] = useState<FollowStep | null>(null)
  const [invite, setInvite] = useState<Invite | null>(null)
  const [tick, setTick] = useState(0)
  /* kept between asks, never rendered: the press itself; the last press inside the toy; the toy
     already offered this move, and the offer as first made (so its reason stays on screen); the
     leader's toy when it last changed, and the last toy they actually named — and the one they
     were on at the press, until they name another (followStep's `atPress`); and the toy your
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
  const atPress = useRef<string | undefined>(undefined)
  const left = useRef<{ toy: string; at: number } | null>(null)
  /* whom the last ask was about, and whether the follow it ended was ended here — so a follow
     ended by a toy you picked yourself (GpuLab's pick, or a link) can say so */
  const was = useRef<string | null>(null)
  const endedHere = useRef(false)
  /* what the press itself said, when its first sentence is somebody else's (the bus's) */
  const opening = useRef<string | null>(null)
  /* when the invite standing now was made — or the game under it ended — so it floats from then;
     and whether you were in a seat at the last ask. (Ticking Go without asking under a standing
     offer goes at once with nothing kept here: `auto` is asked again, and followStep keeps no
     latch for it) */
  const madeAt = useRef(0)
  const wasSeated = useRef(false)
  /* a finger on the stage: playing from the moment it lands and again when it lifts — and taken
     back if the browser takes it for a scroll (pointercancel) */
  const touch = useRef<{ id: number; before: number } | null>(null)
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
   *
   * ⚠️ A FINGER THAT SCROLLS THE PAGE IS NOT PLAYING (Bring friends, 30 Nov 2026). On a phone the
   * stage fills the screen and the page is scrolled by dragging on it, so every scroll was a press
   * in the toy and held a follower for 15 s — the likeliest reason Josh was never moved. A touch
   * counts from the moment it lands, as any press does, and is taken back if the browser cancels it
   * to scroll (pointercancel, which Chrome sends when it takes a touch for a pan); a toy that keeps
   * its own gestures (touch-action: none) is never cancelled, so its drags still count. A lift
   * counts again, so a finger that rested 14 s on a piece holds the follower 15 s from the lift.
   * (Counting only at the lift was the other rule: it would pull somebody away mid-stroke. What
   * this one leaves is the ~120 ms before the browser decides — measured 117 ms in Chromium — in
   * which a settle running out still offers, with Join above the toy.)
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
      if (!inToy && !(e.type === 'keydown' && !onAControl && !!document.querySelector('.lab-toy')))
        return
      if (e.type === 'pointerdown' && (e as PointerEvent).pointerType === 'touch')
        touch.current = { id: (e as PointerEvent).pointerId, before: lastPlay.current }
      lastPlay.current = performance.now()
    }
    const lift = (e: PointerEvent) => {
      const t = touch.current
      if (!t || e.pointerId !== t.id) return
      touch.current = null
      if (e.type === 'pointercancel') lastPlay.current = t.before
      else lastPlay.current = performance.now()
    }
    window.addEventListener('pointerdown', on, true)
    window.addEventListener('keydown', on, true)
    window.addEventListener('pointerup', lift, true)
    window.addEventListener('pointercancel', lift, true)
    return () => {
      window.removeEventListener('pointerdown', on, true)
      window.removeEventListener('keydown', on, true)
      window.removeEventListener('pointerup', lift, true)
      window.removeEventListener('pointercancel', lift, true)
    }
  }, [inCall])

  useEffect(() => {
    const setSaid = latest.current.say
    const now = performance.now()
    const toyName = (t: string) => toys.get(t) ?? t
    if (!following) {
      if (!inCall) setSaid('')
      else if (was.current && !endedHere.current) {
        setSaid("You picked a toy yourself, so you've stopped following.")
        /* ⚠️ A PICK OF YOUR OWN LAPSES THE FOLLOW, and the leader's next shared toy is one invite
           (tour.ts's lapsedInviteOf) — never the toy they were on, which you just left */
        setLapse(lapseOf(was.current, lastNamed.current, now))
      }
      was.current = null
      endedHere.current = false
      setStep(null)
      seen.current = { who: null, sub: undefined, at: 0 }
      lastNamed.current = undefined
      atPress.current = undefined
      left.current = null
      lastOffer.current = null
      /* the one invite after a lapse: on the Lab, in the call, about the one it lapsed from */
      const lp = lapse
      const f = lp && latest.current.friend?.(lp.leader)
      if (!lp || !f || !inCall || !onLabPage) {
        setInvite(null)
        return
      }
      if (lp.seen.sub !== f.leader?.sub) lp.seen = { sub: f.leader?.sub, at: now }
      const r = lapsedInviteOf({
        onRoster: f.onRoster,
        gateOpen,
        sharing,
        leader: f.leader,
        myToy: current,
        openable: (t) => toys.has(t),
        hidden,
        declined: lp.declined,
        invited: lp.invited,
        since: lp.seen.at,
        now,
        people,
      })
      if (r.do === 'forget') {
        setInvite(null)
        setLapse(null)
        return
      }
      if (r.do === 'wait') {
        setInvite(null)
        if (r.at === undefined) return
        const t = window.setTimeout(() => setTick((n) => n + 1), Math.max(0, r.at - now) + 5)
        return () => window.clearTimeout(t)
      }
      if (lp.invited !== r.toy) {
        lp.invited = r.toy
        lp.madeAt = now
      }
      const inv = lapsedInvite(r.toy, {
        name: f.name,
        toyName,
        seated: held === current,
        inMatch,
        madeAt: lp.madeAt,
        now,
      })
      setInvite(inv)
      if (!lp.said) {
        lp.said = true
        setSaid(inv.said)
      }
      if (!inv.pin) return
      const t = window.setTimeout(
        () => setTick((n) => n + 1),
        Math.max(0, lp.madeAt + INVITE_PIN_MS - now) + 5,
      )
      return () => window.clearTimeout(t)
    }
    was.current = following
    /* the call is over, or the Lab is no longer the page: the call bar says the first, and a Lab
       left open in a canvas window over another page is not something to steer from out of sight.
       Leaving the Lab with the call still on lapses the follow: coming back, the leader's next
       shared toy is an invite */
    if (!inCall || !onLabPage) {
      endedHere.current = true
      if (inCall) setLapse(lapseOf(following, leaderSub ?? lastNamed.current, now))
      setInvite(null)
      latest.current.onFollow(null)
      return
    }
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
    /* where the leader was when you pressed, for as long as they name nothing else: quiet and back
       on the same toy is not a move, as above */
    if (started) atPress.current = leaderSub
    else if (leaderSub !== undefined && leaderSub !== atPress.current) atPress.current = undefined
    if (leaderSub !== undefined) lastNamed.current = leaderSub
    const seated = held === current
    const s = followStep({
      onRoster,
      gateOpen,
      sharing,
      leader: leaderRoute ? { route: leaderRoute, sub: leaderSub } : undefined,
      myToy: current,
      openable: (t) => toys.has(t),
      hidden,
      seated,
      inMatch,
      first: first.current,
      since: seen.current.at,
      now,
      people,
      lastPlay: lastPlay.current,
      offered: offered.current,
      atPress: atPress.current,
      left: left.current,
      goesFirst: (myPeerId() ?? '') < following,
      auto,
    })
    /* the press is spent on its first ask, whatever that answered, and so are its words */
    first.current = false
    const firstWords = opening.current
    opening.current = null
    const { leaderName: name, onFollow, onLead, statusRef } = latest.current
    const satBefore = wasSeated.current
    wasSeated.current = seated
    if (s.do !== 'offer') setInvite(null)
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
      const fresh = offered.current !== s.toy
      /* ⚠️ A GAME ENDING UNDER A STANDING INVITE FLOATS IT AGAIN: the seat that kept it in its place
         is gone, and the person is looking at a finished board with the stage under their thumb */
      const gameOver = !fresh && satBefore && !seated
      if (fresh || gameOver) madeAt.current = now
      const inv = inviteOf(s, { name, toyName, seated, inMatch, madeAt: madeAt.current, now })
      setInvite(inv)
      if (fresh) {
        offered.current = s.toy
        lastOffer.current = s
        /* once per invite, through the strip's one status region: what happened and where Join is */
        setSaid(
          firstWords ??
            inv?.said ??
            `${name} ${s.already ? 'is on' : 'went to'} ${toyName(s.toy)}. You stayed.`,
        )
      } else if (gameOver && inv) setSaid(`Your game is over. ${inv.label} is above the toy.`)
      if (!inv?.pin) return
      const t = window.setTimeout(
        () => setTick((n) => n + 1),
        Math.max(0, madeAt.current + INVITE_PIN_MS - now) + 5,
      )
      return () => window.clearTimeout(t)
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
    auto,
    lapsedId,
    lapsedRoute,
    lapsedSub,
    lapsedOnRoster,
  ])

  /* a follow still on when the Lab goes lapses, as leaving the page does: coming back to the Lab
     in the same call, the leader's next shared toy is one invite */
  useEffect(
    () => () => {
      const l = latest.current
      if (l.following && l.inCall)
        setLapse(lapseOf(l.following, lastNamed.current, performance.now()))
    },
    [],
  )

  /**
   * Start or stop following: the press itself goes at once (followStep's `first`). `words`, when
   * something else ended or began it — the bus — is said instead of the follow's own sentence.
   */
  const follow = (id: string | null, words?: string) => {
    first.current = id !== null
    offered.current = null
    lastOffer.current = null
    /* ⚠️ AND THE LAST FOLLOW'S MOVE GOES WITH IT (bug d, Evan 10 Dec 2026). `left` is what a
       crossing is judged by, and a press used to keep it: following Ann off Yacht, then
       pressing Follow on Amy — who had stood on Yacht all along — read as a crossing ("You and Amy
       swapped places"), held the press for up to twice the settle, and then offered "Amy went to
       Yacht. You were playing, so you stayed." A crossing is two people in one follow moving onto
       each other's toys; this follow has moved nobody yet */
    left.current = null
    opening.current = id ? (words ?? null) : null
    /* Follow, Stop and the bus are each a choice of their own: none leaves an invite behind */
    setLapse(null)
    if (!id) {
      endedHere.current = true
      a.say(words ?? "You've stopped following.")
    }
    a.onFollow(id)
  }

  /**
   * Join, above the toy (and the follow row's Go): go to the invite's toy, keeping the follow — or,
   * after a lapse, following again first (one `where` for that, one for the move).
   *
   * ⚠️ IT LEAVES ONLY WHAT ITS LABEL SAID. Read at the press, not from the label: somebody who sat
   * down at a table since "Join Ann in Chess" was drawn would otherwise lose a game under words that
   * never mentioned one. It does not move, and the line redraws with "Leave my game and join Ann".
   * ⚠️ ASKED AS THE LABEL IS DRAWN — tour.ts's leavesNow, the one question for both. Asked as two
   * questions, a seat and a match at once drew "Leave my game and join Ann" while the press demanded
   * "match", refused, and redrew the same label: a button that never worked (review, 1 Dec 2026:
   * three presses, nothing moved, nothing said). Now a press goes under exactly the label that
   * would be drawn at that moment, and any other is redrawn first.
   */
  const join = (inv: Invite) => {
    const l = latest.current
    if (leavesNow(heldSeat.get() === l.current, inMatchNow()) !== inv.leaves) {
      setTick((n) => n + 1)
      return
    }
    const now = performance.now()
    const toyName = (t: string) => l.toys.get(t) ?? t
    if (inv.lapsed) {
      const lp = lapse
      if (!lp) return
      const name = l.friend?.(lp.leader).name ?? l.leaderName
      setLapse(null)
      first.current = false
      offered.current = null
      lastOffer.current = null
      /* said by the follow starting, so one sentence and not two */
      opening.current = `Following ${name} to ${toyName(inv.toy)}.${seesWords(true, name)}`
      l.onFollow(lp.leader)
    } else
      l.say(`Following ${l.leaderName} to ${toyName(inv.toy)}.${seesWords(true, l.leaderName)}`)
    left.current = { toy: l.current, at: now }
    l.onLead(inv.toy)
  }

  /* the invite, published for the line above the toy (useAboveLine) — by one Lab at a time */
  const token = useRef({}).current
  const joinRef = useRef(join)
  joinRef.current = join
  const joinNow = useCallback((i: Invite) => joinRef.current(i), [])
  useEffect(() => {
    inviteNow.set(token, { invite, following: !!following, join: joinNow })
  }, [token, invite, following, joinNow])
  useEffect(() => () => inviteNow.release(token), [token])

  return { step, hidden, follow, invite, join, auto }
}
