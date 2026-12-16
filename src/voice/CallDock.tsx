import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useVoiceSession } from './useVoiceSession'
import type { VoicePeer } from './voiceSession'
import { callWord, crowdedWord, peerWord, speakingNames } from './callWords'
import { CallRoster } from './CallRoster'
import { MicSettings } from './MicSettings'
import { CallChat } from './CallChat'
import { useCallMessages } from './useCallMessages'
import { onCallChatAsk, setCallChatShown } from './callChatOpen'
import { routeIsPrivate } from '../party/party'
import { together } from '../party/together'
import { shared } from '../party/shared'

/**
 * A call now outlives the screen it started on, which is what makes it usable — but a call
 * you can't see is worse than one that hangs up. This is the small floating strip that
 * follows you across every page while you're connected: who you're with, how loud they are,
 * mute, hang up, and a way back to the conversation.
 *
 * It also owns the audio elements. They used to live in the chat thread, so navigating away
 * unmounted them and the other person went silent even though the connection was fine.
 */

const VOL_KEY = 'voice.volume.v1'

function readVol(): number {
  try {
    const v = parseFloat(localStorage.getItem(VOL_KEY) ?? '1')
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1
  } catch {
    return 1
  }
}

/**
 * The element exists to keep the remote track flowing — some browsers won't deliver one
 * without a media sink attached. When Web Audio is handling playback (which is what lets
 * volume exceed 100%) this stays muted so nothing is heard twice; if Web Audio failed it
 * plays normally, capped at source level.
 */
function PeerAudio({
  peer,
  fallbackVolume,
  webAudio,
}: {
  peer: VoicePeer
  fallbackVolume: number
  webAudio: boolean
}) {
  const ref = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !peer.stream) return
    el.srcObject = peer.stream
    void el.play().catch(() => {})
    return () => {
      el.srcObject = null
    }
  }, [peer.stream])
  // Applied separately so dragging a slider never re-attaches the stream — re-attaching
  // mid-call causes an audible gap.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.muted = webAudio
    el.volume = Math.min(1, fallbackVolume)
  }, [fallbackVolume, webAudio])
  return <audio ref={ref} autoPlay playsInline />
}

/**
 * ⚠️ UP TO TWO SHARING, A 👁 EACH; FROM THREE, ONE MENU (Evan, 11 Dec 2026, OPEN-DECISIONS.md
 * §32). A button a person was a row of the dock every few people: eleven sharing made a phone's
 * dock five rows, 197 px. Folded, it is two rows at 820 and 1440 with three or five sharing, and
 * three on a phone (122 px) however many share — the same as one sharer, because a phone's second
 * row is full before anybody shares. Evan's word was "Follow…"; the opener reads "👁 Follow"
 * because the ellipsis was the 1 px that took it onto a third row at 1440 and 820. The menu holds
 * the same buttons, so following works the same either way.
 */
const OWN_FOLLOW_BUTTONS = 2

/** DEV ONLY: a #dev-call tab opened with meter=1 shows the admin's meter (src/dev/labCall.ts) */
const devMeter = () => {
  try {
    return /"meter":true/.test(sessionStorage.getItem('dev_call') ?? '')
  } catch {
    return false
  }
}

export function CallDock({ isAdmin = false }: { isAdmin?: boolean }) {
  /**
   * Which of the anchor's panels is open — one slot, never two.
   *
   * ⚠️ They all rise from the same place, directly above the dock, so two open at once is one
   * hidden behind the other. A single value makes opening one the same act as closing the rest.
   */
  const [panel, setPanel] = useState<'roster' | 'mic' | 'chat' | 'follow' | null>(null)
  /** the control on the page the chat was opened from (callChatOpen.ts), which gets the focus back
   *  when the panel's ✕ closes it; null when it was the dock's own 💬, right beside the panel */
  const [chatFrom, setChatFrom] = useState<HTMLElement | null>(null)
  const rosterOpen = panel === 'roster'
  const setRosterOpen = (on: boolean | ((was: boolean) => boolean)) =>
    setPanel((was) => ((typeof on === 'function' ? on(was === 'roster') : on) ? 'roster' : null))
  const {
    inCall,
    roomId,
    roomName,
    roomKind,
    peers,
    muted,
    leave,
    toggleMute,
    peerVolume,
    setMaster,
    usesWebAudio,
    sharing,
    shareError,
    shareMode,
    crowded,
    startShare,
    stopShare,
    setShareMode,
  } = useVoiceSession()
  const [volume, setVolume] = useState(readVol)
  /* the call's chat is followed for the whole call, so its button can say something arrived */
  const chat = useCallMessages(inCall ? roomId : null, inCall ? roomKind : null, panel === 'chat')

  useEffect(() => {
    setMaster(volume)
    try {
      localStorage.setItem(VOL_KEY, String(volume))
    } catch {
      /* private mode — it just won't persist */
    }
  }, [volume, setMaster])

  /**
   * Tell the stylesheet a call is up, and how tall this thing actually is.
   *
   * The dock is fixed and floats over whatever is beneath it. That was once called fine on a
   * document, and it was not: in a call of two a page's last 64 px (78 on a phone) sat under it
   * with no way to scroll them clear (16 Dec 2026). So all that ends or is pinned there makes
   * room by these two: the end of every page, the chat screen's composer, a match's corner and
   * its floating chat, the snake games' chat, back to top, the corner pet, and where the Lab lets
   * Tab bring a control to rest. Rather than writing the dock's height into those rules as a
   * constant, publish it: a second line of status text or a longer room name changes this box, and
   * what clears it should move with it instead of quietly ending up underneath.
   *
   * Set above the early return so both tokens still clear when the call ends.
   */
  const shareAll = useSyncExternalStore(together.subscribe, together.getState, together.getState).on
  const sharedState = useSyncExternalStore(shared.subscribe, shared.getState, shared.getState)
  /**
   * ⚠️ Derived from the store snapshot rather than memoised on its own, so it cannot go stale:
   * offers arrive, and go when withdrawn, when their sharer leaves the call, or on a sweep, and a
   * list that updated only when this component felt like it would show people who stopped
   * sharing minutes ago.
   */
  const sharers = shared.sharers()
  const folded = sharers.length > OWN_FOLLOW_BUTTONS
  // recomputed on every render rather than watched: the dock re-renders on navigation anyway,
  // and a hashchange listener here would be a second copy of the one party.ts already keeps
  const onPrivatePage = routeIsPrivate()

  const dockRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = document.documentElement
    if (!inCall) return
    el.dataset.inCall = '1'
    const node = dockRef.current
    const publish = () => {
      const h = node?.getBoundingClientRect().height ?? 0
      el.style.setProperty('--dock-h', `${Math.round(h)}px`)
    }
    publish()
    const ro = node ? new ResizeObserver(publish) : null
    /* ⚠️ THE BORDER BOX, the one `publish` reads. Watched by the default, the content box, a change
       to the dock's padding or border above or below fired nothing: 150 px more padding and the
       token stayed at 87px under a dock 237 px tall (16 Dec 2026). */
    if (node && ro) ro.observe(node, { box: 'border-box' })
    return () => {
      ro?.disconnect()
      delete el.dataset.inCall
      el.style.removeProperty('--dock-h')
    }
  }, [inCall])

  /* a panel belongs to the call it was opened in: hang up with one showing and the next call
     would otherwise start with it already open, over whatever page you happen to be on */
  useEffect(() => {
    if (!inCall) setPanel(null)
  }, [inCall])
  /* and the Follow menu to a crowd: down to two sharing, they have their own buttons again and
     the menu's opener is gone, so it closes rather than waiting to reopen on its own at three */
  useEffect(() => {
    if (!folded) setPanel((was) => (was === 'follow' ? null : was))
  }, [folded])

  /* the chat can also be opened from the page — a live Lab game's "Call chat" (callChatOpen.ts) —
     and only while there is a call to open it for; that button is a toggle, so it can close it too */
  useEffect(() => {
    if (!inCall) return
    return onCallChatAsk(
      (from) => {
        setChatFrom(from)
        setPanel('chat')
      },
      () => setPanel((was) => (was === 'chat' ? null : was)),
    )
  }, [inCall])
  /* and the button on the page says whether it is open, so it is published for it */
  useEffect(() => setCallChatShown(panel === 'chat'), [panel])
  useEffect(() => () => setCallChatShown(false), [])

  if (!inCall) return null

  /* one person's 👁, on the dock or in the Follow menu: the same switch in either place */
  const followButton = (p: (typeof sharers)[number]) => {
    const on = sharedState.followingAll.includes(p.by)
    return (
      <button
        key={p.by}
        className={'btn' + (on ? ' is-on' : '')}
        aria-pressed={on}
        aria-label={`Follow ${p.name.split(' ')[0]}`}
        onClick={() => (on ? shared.unfollowAll(p.by) : shared.followAll(p.by))}
        title={
          on
            ? `Stop following ${p.name}`
            : `Follow everything ${p.name} is showing — ${p.count} open now, and whatever they open next`
        }
      >
        {on ? '👀' : '👁'} {p.name.split(' ')[0]}
      </button>
    )
  }
  const followingAny = sharers.some((p) => sharedState.followingAll.includes(p.by))

  return (
    <div className="call-dock" role="status" aria-live="polite" ref={dockRef}>
      <span className="voice-dot" aria-hidden />
      {/* Tapping the room name takes you back to the conversation the call is in — you can
          wander off mid-call, and finding your way back shouldn't mean hunting for it. */}
      <a
        className="call-dock-who"
        href={roomId ? `#chat?room=${roomId}` : '#chat'}
        title={peers.map(peerWord).join('\n') || `Back to ${roomName}`}
      >
        <strong>{roomName}</strong>
        {/* Who's talking wins over the roster while it's happening — that's the information
            you want mid-call, and it's the Discord cue Evan's friends asked for. */}
        {speakingNames(peers).length > 0 ? (
          <span className="call-dock-talking">🗣️ {speakingNames(peers).join(', ')}</span>
        ) : (
          <span className="muted">{callWord(peers)}</span>
        )}
      </a>
      <label className="call-vol" title={`Their volume: ${Math.round(volume * 100)}%`}>
        <span aria-hidden>{volume === 0 ? '🔈' : '🔊'}</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onChange={(e) => setVolume(parseFloat(e.target.value))}
          aria-label="Call volume"
        />
      </label>
      {/**
       * One roster button, showing the headcount at a glance — the same information the
       * talking-names line already implies, but as a stable count you can click through.
       *
       * ⚠️ ITS WORDS ARE IN WHAT IT OPENS, BECAUSE A PHONE HAS NO TOOLTIP. "Who's in this call" was
       * only its title, so mobileAudit listed `👥 6` as wordless; and from seven on the call the
       * reason for a separate `⚠ 7 in call` chip was only in that chip's title, on a span a thumb
       * could not press (Evan's queue, OPEN-DECISIONS.md §32). A word on the dock costs a row: its
       * second row had 21 px left at 375 with nobody sharing and 13 at 1440 with three (measured
       * 16 Dec 2026). So the name is fixed, as the dock's switches' are; the roster's head says the
       * headcount in words; and in a big call this button IS the warning, so the ⚠ you press to
       * find out why opens the roster with the reason as its first line. One button where there
       * were two gave that row back 45 px at 1440, and no measured state gained a row.
       *
       * The reason is also the instrument for finding the real ceiling: when a call of this size
       * genuinely struggles, CALL_SOFT_LIMIT is the number to bring down.
       */}
      <button
        className={'btn' + (rosterOpen ? ' is-on' : '')}
        onClick={() => setRosterOpen((v) => !v)}
        /* it opens a panel, like 💬 and ⚙ beside it — expanded, not pressed, or it alone would
           go hollow while the dock's other two openers stayed filled */
        aria-expanded={rosterOpen}
        aria-label="Who's in this call"
        /* the count, and in a big call why it warns: with the name fixed, a screen reader hears
           this as the button's description, where the 6 would otherwise be lost */
        title={
          `${peers.length + 1} in this call` + (crowded ? `. ${crowdedWord(peers.length)}` : '')
        }
      >
        {crowded ? `⚠ ${peers.length + 1} in call` : `👥 ${peers.length + 1}`}
      </button>
      {rosterOpen && (
        <CallRoster
          onClose={() => setRosterOpen(false)}
          showMeter={isAdmin || (import.meta.env.DEV && devMeter())}
        />
      )}
      {/* Text, while you talk. ⚠️ The room name beside this is a link BACK to the conversation,
          which takes you off the page you are on — the wrong door when you are mid-game with
          somebody and only want to paste them a link. This opens the same conversation here. */}
      <button
        className={'btn call-dock-chat' + (panel === 'chat' ? ' is-on' : '')}
        onClick={() => {
          setChatFrom(null)
          setPanel((was) => (was === 'chat' ? null : 'chat'))
        }}
        aria-expanded={panel === 'chat'}
        aria-label={
          chat.unseen > 0 ? `Chat for this call, ${chat.unseen} new` : 'Chat for this call'
        }
        title="Text the call without leaving this page"
      >
        💬{chat.unseen > 0 && <span className="call-dock-new">{chat.unseen}</span>}
      </button>
      {panel === 'chat' && (
        <CallChat
          roomId={roomId}
          roomName={roomName}
          msgs={chat.msgs}
          inRoom={chat.inRoom}
          err={chat.err}
          songs={chat.songs}
          focusBox={chatFrom !== null}
          onClose={() => {
            // back to where it was opened from, before the ✕ holding the focus goes
            if (chatFrom?.isConnected) chatFrom.focus()
            setPanel(null)
          }}
        />
      )}
      {/* A refusal has to be SEEN. This lived only in the button's tooltip, so hitting share
          with too many people in the call looked like the button was broken. */}
      {shareError && (
        <span className="call-dock-shareerr" role="status" title={shareError}>
          {shareError}
        </span>
      )}
      {/* Beside mute, because sharing your screen is the same KIND of decision: what of mine
          is going out to the room. */}
      {/* Only while sharing: a mode switch with nothing to switch is just clutter. One button
          that names what you'd be GOING to, so it reads as an action rather than a status. */}
      {sharing && (
        <button
          className="btn"
          onClick={() => void setShareMode(shareMode === 'motion' ? 'detail' : 'motion')}
          title={
            shareMode === 'motion'
              ? 'Sharing smoothly for games. Switch to sharp text for showing work.'
              : 'Sharing sharp for text. Switch to smooth for games.'
          }
        >
          {shareMode === 'motion' ? '🎮' : '🔤'}
        </button>
      )}
      {/**
       * Pointer sharing.
       *
       * ⚠️ It lives HERE rather than in Appearance with the other toggles, because it is not
       * a preference — it is a live broadcast, and the control for a broadcast belongs next to
       * the indicator that you are on the air. It also starts off on every page load and goes
       * off when a call ends (together.ts), which would be baffling behaviour for something filed
       * under settings.
       *
       * Neither hidden nor disabled on a private page: its title says the page is never shared,
       * and party.ts refuses to say anything from a private route whatever the switch says. A
       * control that vanishes looks like a bug, and the fact that this page is excluded is
       * exactly the thing worth telling you. (The Lab's tour names this button in words, so what
       * this says about it has to be true.)
       */}
      {/**
       * ⚠️ ONE SWITCH FOR THREE MECHANISMS, and it belongs HERE rather than in any of them.
       *
       * Playing together, drawing together and sharing a window each have their own on-switch
       * inside their own room, so sharing three things meant visiting three rooms. The switch
       * that means "all of it" cannot live in one of the three; it lives with the call, which is
       * the only place all three are true at once, and is where you are standing when you decide.
       *
       * It shares and never follows: what other people are offering still waits for you to join
       * it, because offering costs a room nothing while adopting somebody's settings changes what
       * is on your screen.
       */}
      <button
        className={'btn' + (shareAll ? ' is-on' : '')}
        onClick={() => together.setOn(!shareAll)}
        aria-pressed={shareAll}
        /* ⚠️ ONE NAME, AND PRESSED SAYS WHETHER. These four are real switches with no words, so
           the glyph was the whole name and it changed with the state — 🤝 / 🫱, 👀 / 👁, 🖥️ / 🖵,
           🔇 / 🎙 — which is a label naming its state with aria-pressed beside it saying it again.
           A fixed name keeps the switch and leaves the glyph as a picture of it. */
        aria-label="Share everything with the call"
        title={
          onPrivatePage
            ? 'This page is never shared — you stay private here'
            : shareAll
              ? 'Sharing your pointer and everything you open — the instrument, the drawing, the visualiser'
              : 'Share your pointer and everything you open with the call, instead of switching each room on'
        }
      >
        {shareAll ? '🤝' : '🫱'}
      </button>
      {/**
       * ⚠️ ONE BUTTON PER PERSON, NOT ONE PER WINDOW, because what made this manual was never
       * the first join — it was the second and the third. They open the instrument, you join;
       * they open the visualiser, you join again. "I am watching what Josh is doing" is one
       * decision, and shared.ts remembers it so windows they open later come along too.
       *
       * Still a decision, though: nobody is followed until you say so, and touching any control
       * of theirs hands that window — and the standing answer — back to you.
       *
       * ⚠️ ON THE DOCK FOR TWO, IN A MENU FROM THREE (OWN_FOLLOW_BUTTONS). The buttons are the
       * same; from three they sit in a panel behind one opener, which says at a glance whether you
       * follow anybody — lit, and 👀 — and each row says in words whose windows and how many,
       * because the title saying it does not exist on a phone.
       */}
      {!folded && sharers.map(followButton)}
      {folded && (
        <button
          className={'btn' + (followingAny || panel === 'follow' ? ' is-on' : '')}
          onClick={() => setPanel((was) => (was === 'follow' ? null : 'follow'))}
          aria-expanded={panel === 'follow'}
          aria-label="Follow someone sharing"
          title={`${sharers.length} people are sharing — follow one of them`}
        >
          {followingAny ? '👀' : '👁'} Follow
        </button>
      )}
      {folded && panel === 'follow' && (
        <div className="call-pop" role="dialog" aria-label="Follow someone sharing">
          <div className="callroster-head">
            <strong>Follow someone sharing</strong>
            <button className="btn" onClick={() => setPanel(null)} aria-label="Close">
              ✕
            </button>
          </div>
          <ul className="callroster-list">
            {sharers.map((p) => (
              <li key={p.by} className="callroster-row call-follow-row">
                {followButton(p)}
                <span className="muted callroster-status">
                  {p.count} {p.count === 1 ? 'window' : 'windows'} open
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button
        className={'btn' + (sharing ? ' is-on' : '')}
        onClick={() => (sharing ? stopShare() : void startShare())}
        aria-pressed={sharing}
        aria-label="Share your screen"
        title={
          shareError ?? (sharing ? 'Stop sharing your screen' : 'Share your screen with the call')
        }
      >
        {sharing ? '🖥️' : '🖵'}
      </button>
      <button
        className={'btn' + (muted ? ' is-muted' : '')}
        onClick={toggleMute}
        /* ⚠️ PRESSED WHILE YOU CAN BE HEARD, as 🤝 and 🖥️ are while sharing. It was "Mute",
           pressed when muted — which the shared look drew as the one lit mic in the dock, with the
           live one hollow beside it: the opposite of what a glance at a mic should tell you. */
        aria-pressed={!muted}
        aria-label="Microphone"
        title={muted ? 'Unmute your microphone' : 'Mute your microphone'}
      >
        {muted ? '🔇' : '🎙'}
      </button>
      {/* Beside the mic it configures. ⚠️ It was only inside the conversation the call started
          in, so fixing a too-sensitive mic from any other page meant leaving that page first —
          the one trip this anchor exists to save. Same panel as the chat's ⚙, see MicSettings. */}
      <button
        className={'btn' + (panel === 'mic' ? ' is-on' : '')}
        onClick={() => setPanel((was) => (was === 'mic' ? null : 'mic'))}
        aria-expanded={panel === 'mic'}
        aria-label="Microphone settings"
        title="Microphone sensitivity, noise removal and how loud each person is"
      >
        ⚙
      </button>
      {panel === 'mic' && (
        <div className="call-pop" role="dialog" aria-label="Microphone settings">
          <div className="callroster-head">
            <strong>Your microphone</strong>
            <button className="btn" onClick={() => setPanel(null)} aria-label="Close">
              ✕
            </button>
          </div>
          <div className="call-pop-body">
            <MicSettings />
          </div>
        </div>
      )}
      {/* wrapped so the click event isn't passed as leave()'s `silent` flag — see VoiceBar */}
      <button className="btn voice-leave" onClick={() => leave()} title="Leave the call">
        Leave
      </button>
      {/* Audio lives here so it survives navigation. Only peers that actually sent a
          stream — a failed peer has none, and an <audio> with a null source is noise. */}
      {peers
        .filter((p) => p.stream)
        .map((p) => (
          <PeerAudio
            key={p.id}
            peer={p}
            fallbackVolume={volume * (peerVolume[p.id] ?? 0.5) * 2}
            webAudio={usesWebAudio()}
          />
        ))}
    </div>
  )
}
