import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getSupabaseClient } from '../../finance/client'
import {
  previewMember,
  PREVIEW_ME,
  PREVIEW_UNREAD,
  previewOverview,
  previewOpenDm,
  PREVIEW_LOUNGE_IN,
} from '../../dev/previewMember'
import { notificationsChanged } from '../../hooks/notifySignal'
import { useRoomPresence } from '../../voice/useRoomPresence'
import { VoiceBar } from '../../voice/VoiceBar'
import { usePeople, type Person } from '../usePeople'
import { ChatList, PersonAvatar } from './ChatList'
import { MessageLog } from './MessageLog'
import { Composer } from './Composer'
import { sendToThread, useThread } from '../roomThread'
import { roomIcon, seenWord, type Overview } from '../chatRooms'
import { ProfileChallenge } from '../../lab/matches/ProfileChallenge'
import { CouldNotLoad } from '../../ui/CouldNotLoad'
import {
  LOUNGE_NAME_MAX,
  LOUNGE_NAME_PENDING,
  canSendInLounge,
  joinLounge,
  LOUNGE_ID_PENDING,
  loungeIdOf,
  loungeIdRead,
  loungeNameRead,
  loungePresenceName,
  type LoungeId,
  type LoungeName,
} from '../loungeName'
import { callIdFor, callNameFor } from '../callName'
import { loadLoungeIn, loadMyId, loadMyName, loadOverview as readOverview } from '../chatReads'
import { settled, type Read } from '../../lib/read'

/** a read as this screen holds it — only `failed` says it could not ask */
type Asked<T> = { state: 'pending' } | { state: 'failed' } | { state: 'ok'; value: T }

/**
 * Chat — a real messaging screen, not a row of room chips. The left side is your friends, each
 * one a conversation, with the group rooms and the rest of the directory under them (ChatList);
 * the right side is whichever one is open. On a phone the two take turns, on a wide screen they
 * sit side by side. One rooms model still serves every shape: each circuit has a room, The
 * Lounge is everyone with an account, and DMs come from friendships.
 *
 * Reads ride RLS directly (realtime included); sends go through send_chat_message, which
 * resolves the author's name server-side so it can't be spoofed. The list comes from
 * list_chat_overview, and opening a room calls mark_room_read to clear its badge.
 */

export function Chat({
  authed = false,
  voiceIn = {},
}: {
  authed?: boolean
  /** who is in each room's call, subscribed once in App — see useVoicePresence */
  voiceIn?: Record<string, string[]>
}) {
  // DEV member preview: render with fake rooms/messages, no Supabase session (see previewMember)
  const sb = authed && !previewMember ? getSupabaseClient() : null
  const [rooms, setRooms] = useState<Overview[]>([])
  const [room, setRoom] = useState<Overview | null>(null)
  const [err, setErr] = useState<string | null>(null)
  /** a refusal that happened in the LIST — shown there, since on a phone the thread is hidden */
  const [listErr, setListErr] = useState<string | null>(null)
  /**
   * Your account, for presence and calls, and your own name, for calls — see chatReads.ts. The
   * name used to be the literal string 'You', which meant every participant announced themselves
   * as "You" — so the call read "in call with You", two friends showed as "You, You", and the
   * presence count never rose above 1 because they all shared one identity. ⚠️ And a FAILED read
   * left it there: so the call is offered only once both have answered, and a failure says so.
   *
   * ⚠️ TWO READS, NOT ONE. They were one at first, and a failed NAME took presence down with it —
   * every friend drawn offline, nothing said in the list (found in review). Presence waits on the
   * id alone.
   */
  const [idRead, setIdRead] = useState<Asked<string | null>>(
    previewMember ? { state: 'ok', value: PREVIEW_ME.id } : { state: 'pending' },
  )
  const [nameRead, setNameRead] = useState<Asked<string>>(
    previewMember ? { state: 'ok', value: 'Preview You' } : { state: 'pending' },
  )
  const [idRetrying, setIdRetrying] = useState(false)
  const [whoRetrying, setWhoRetrying] = useState(false)
  const idAsk = useRef(0)
  const nameAsk = useRef(0)
  const me = idRead.state === 'ok' ? idRead.value : null
  const myName = nameRead.state === 'ok' ? nameRead.value : null
  /**
   * The conversation list's read. ⚠️ A FAILURE IS NOT "NO CONVERSATIONS": the list used to stay
   * empty, which looks exactly like having none, and a ?room= link opened nothing. Once a list has
   * loaded, a later refresh that fails keeps it — it is stale, not false.
   */
  const [roomsRead, setRoomsRead] = useState<'loading' | 'ok' | 'failed'>(
    previewMember ? 'ok' : 'loading',
  )
  const [roomsRetrying, setRoomsRetrying] = useState(false)
  /**
   * ⚠️ NEWEST WINS BY WHAT LANDS, NOT BY WHAT WAS SENT. Each list read takes a number when it is
   * sent, and an answer is drawn unless a NEWER one is already on screen. Numbering by request
   * alone meant a realtime bump sent after the opening read made that read stale before it
   * landed — and when the bump's own read then failed, the screen said it could not load a list
   * it had been handed (found in review).
   */
  const roomsAsk = useRef(0)
  const roomsShown = useRef(0)
  const roomsLoaded = useRef(previewMember)
  /**
   * What OTHER Lounge members see you as — deliberately separate from `myName`.
   *
   * The Lounge is the one room open to every opted-in account rather than to friends or
   * circuit-mates, which is why joining it asks for a name at all. Publishing `myName` in its
   * presence strip would hand back the real identity that name exists to keep out of it.
   *
   * ⚠️ AND IT HAS NO FALLBACK TO `myName`. It used to be `myLoungeName ?? myName`, so a failed
   * read announced the real name to the whole Lounge. Until the server has answered, the Lounge
   * hears no name and the Send there is held — see loungeName.ts.
   */
  const [lounge, setLoungeName] = useState<LoungeName>(
    previewMember ? { status: 'known', name: PREVIEW_ME.name } : LOUNGE_NAME_PENDING,
  )
  const [loungeRetrying, setLoungeRetrying] = useState(false)
  /** each ask of the Lounge name takes a number, and only the latest may land — a read sent before
   *  a Join saved a name must not arrive after it and put the old answer back */
  const loungeAsk = useRef(0)
  // The Lounge is opt-in: nobody is placed in a room with every other account by
  // default. null = not looked up yet, so the invite card doesn't flash on load.
  const [loungeIn, setLoungeIn] = useState<boolean | null>(previewMember ? PREVIEW_LOUNGE_IN : null)
  /** ⚠️ and a failed read is neither: it used to be "not in", which offered Join to a member
   *  already there and took away their Leave button */
  const [loungeInFailed, setLoungeInFailed] = useState(false)
  const [loungeInRetrying, setLoungeInRetrying] = useState(false)
  const loungeInAsk = useRef(0)
  /**
   * "N here" now means CURRENTLY VIEWING the Lounge, not "has ever opted in" -- the earlier
   * version (get_lounge_names) answered the second question while the label claimed the
   * first, which is how it ended up saying "5 here" to an empty room. Real-time presence,
   * tracked only while this thread is actually the one open.
   */
  /**
   * The id the Lounge knows you by, issued by the server — see loungeName.ts. ⚠️ NOT `me`: a
   * presence key is visible to everybody on the channel, so keying the Lounge by the account id
   * handed every member the account behind each alias. Asked for once the Lounge is open and its
   * name is known, and again whenever that name changes, because a new name is a new id.
   */
  const [loungeId, setLoungeId] = useState<LoungeId>(LOUNGE_ID_PENDING)
  const [loungeIdAsk, setLoungeIdAsk] = useState(0)
  const inLounge = !previewMember && room?.kind === 'lounge'
  const loungeShown = loungePresenceName(lounge)
  useEffect(() => {
    if (!sb || !inLounge || loungeShown === null) return
    let live = true
    void (async () => {
      let next: LoungeId
      try {
        next = loungeIdRead(await sb.rpc('my_lounge_presence_id'))
      } catch {
        next = { status: 'failed' }
      }
      if (live) setLoungeId(next)
    })()
    return () => {
      live = false
    }
  }, [sb, inLounge, loungeShown, loungeIdAsk])
  const loungeNames = useRoomPresence(
    inLounge && room ? room.id : null,
    loungeIdOf(loungeId),
    // the Lounge name the server confirmed, or no name at all — never the real one
    loungeShown,
  )
  const [loungeBusy, setLoungeBusy] = useState(false)
  /* the directory and your standing with everyone in it — presence only with a real session */
  const ppl = usePeople(authed, previewMember ? null : me)
  /** the friend whose conversation is being opened (or created) right now */
  const [opening, setOpening] = useState<string | null>(null)
  const [challenging, setChallenging] = useState(false)
  /** the list's search box, which the empty pane's Find a friend puts you in */
  const search = useRef<HTMLInputElement>(null)
  /** the list, the thread's Back, and where the press that swapped the panes wants the focus put
   *  — see the layout effect under `useThread` */
  const list = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const refocus = useRef<{ view: 'thread' } | { view: 'list'; row: string | null } | null>(null)
  // Live occupancy for every conversation you can see, so a call in progress is visible from
  // the list without opening it. ⚠️ Handed down rather than subscribed here: the bell needs
  // the same presence to notify you about a call while you're on another page, and two
  // subscribers to one `vp:<room>` topic is not two channels — realtime-js dedupes by topic,
  // so whichever one tears down first takes the other's subscription with it.

  /**
   * Ask for the conversation list again. Newest wins: a refresh sent before a Retry cannot land
   * after it. ⚠️ A ?room= link is followed by the first list that ARRIVES, not by the first one
   * asked for — a realtime bump can overtake the opening read, and the link used to be read only
   * from that one, so it would have been dropped with it; and after a failed first load it is
   * the Retry's list that opens it. Tapping a room yourself first cancels it.
   */
  const follow = useRef(true)
  const loadOverview = useCallback(async () => {
    if (previewMember) {
      setRooms(previewOverview())
      return
    }
    if (!sb) return
    const ask = ++roomsAsk.current
    const r = await settled(readOverview(sb))
    if (!landRooms(ask, r) || !follow.current) return
    follow.current = false
    const wanted = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('room')
    const hit = wanted ? (r.data.find((x) => x.id === wanted) ?? null) : null
    if (!hit) return
    setRoom(hit)
    setRooms((prev) => prev.map((x) => (x.id === hit.id ? { ...x, unread: 0 } : x)))
    void sb.rpc('mark_room_read', { p_room: hit.id }).then(() => notificationsChanged())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed])

  /** Draw a list read's answer, unless a newer one is already drawn. True when it was drawn. */
  function landRooms(ask: number, r: Read<Overview[]>): r is { ok: true; data: Overview[] } {
    if (!r.ok) {
      if (!roomsLoaded.current) setRoomsRead('failed')
      return false
    }
    if (ask < roomsShown.current) return false
    roomsShown.current = ask
    roomsLoaded.current = true
    setRoomsRead('ok')
    setRooms(r.data)
    return true
  }

  async function retryRooms() {
    setRoomsRetrying(true)
    await loadOverview()
    setRoomsRetrying(false)
  }

  async function askId() {
    if (!sb) return
    const ask = ++idAsk.current
    const r = await settled(loadMyId(sb))
    if (ask === idAsk.current)
      setIdRead(r.ok ? { state: 'ok', value: r.data } : { state: 'failed' })
  }

  async function askName() {
    if (!sb) return
    const ask = ++nameAsk.current
    const r = await settled(loadMyName(sb))
    if (ask === nameAsk.current)
      setNameRead(r.ok ? { state: 'ok', value: r.data } : { state: 'failed' })
  }

  /** the list's Retry: presence needs only the id */
  async function retryId() {
    setIdRetrying(true)
    await askId()
    setIdRetrying(false)
  }

  /** the thread's Retry: a call needs both, and asks again for whichever failed */
  async function retryWho() {
    setWhoRetrying(true)
    await Promise.all([
      idRead.state === 'failed' ? askId() : null,
      nameRead.state === 'failed' ? askName() : null,
    ])
    setWhoRetrying(false)
  }

  async function askLoungeIn() {
    if (!sb) return
    const ask = ++loungeInAsk.current
    const r = await settled(loadLoungeIn(sb))
    if (ask !== loungeInAsk.current) return
    if (r.ok) setLoungeIn(r.data)
    setLoungeInFailed(!r.ok)
  }

  async function retryLoungeIn() {
    setLoungeInRetrying(true)
    await askLoungeIn()
    setLoungeInRetrying(false)
  }

  /**
   * What to announce yourself as in the Lounge. The server falls back to the same chain as
   * `myName` when no Lounge name was chosen, so a successful answer is always the right name —
   * and a failed one is a failure, shown with Retry, never "use the real name".
   */
  const loadLoungeName = useCallback(async () => {
    if (!sb) return
    const ask = ++loungeAsk.current
    let next: LoungeName
    try {
      next = loungeNameRead(await sb.rpc('my_lounge_display_name'))
    } catch {
      next = { status: 'failed' }
    }
    if (ask === loungeAsk.current) setLoungeName(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed])

  async function retryLoungeName() {
    setLoungeRetrying(true)
    await loadLoungeName()
    setLoungeIdAsk((n) => n + 1)
    setLoungeRetrying(false)
  }

  // initial load — plus a ?room= deep link (the profile's Message button) opens that thread
  useEffect(() => {
    if (previewMember) {
      const list = previewOverview()
      setRooms(list)
      const wanted = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('room')
      if (wanted) {
        const r = list.find((x) => x.id === wanted) ?? null
        setRoom(r)
        // arriving straight into a room (from the bell, or a profile's Message button) has
        // to clear its unread the same way tapping the row does — it didn't, so the badge
        // kept counting messages you were literally looking at
        if (r) {
          PREVIEW_UNREAD[r.id] = 0
          setRooms((prev) => prev.map((x) => (x.id === r.id ? { ...x, unread: 0 } : x)))
        }
      }
      return
    }
    if (!sb) return
    /* each newest-wins on its own counter, so nothing here needs a `live` flag */
    void askId()
    void askName()
    void askLoungeIn()
    void loadLoungeName()
    void loadOverview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed])

  // keep the conversation list fresh: any message we're allowed to see bumps it. RLS applies
  // to realtime too, so this only ever fires for rooms we're actually in.
  useEffect(() => {
    // Also gated on being signed in, not just on having a client: the topic is private now, so
    // a signed-out visitor would be refused rather than silently receiving nothing. They have
    // no conversations either way, so the subscription was always pointless for them.
    if (!sb || !authed) return
    const ch = sb
      .channel('chat:overview', { config: { private: true } })
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages' },
        () => void loadOverview(),
      )
      .subscribe((status, err) => {
        if (status !== 'SUBSCRIBED' && status !== 'CLOSED')
          console.warn(
            `[realtime] chat:overview: ${status}${err ? ` — ${err.message}` : ''} (not live)`,
          )
      })
    return () => {
      void sb.removeChannel(ch)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed])

  /**
   * A ?room= link has to work when this screen is already open. It was only read on mount, so
   * tapping an unread DM in the bell did nothing if you happened to be on the chat page — the
   * hash changed under a mounted component and nobody was listening.
   */
  useEffect(() => {
    const onHash = () => {
      const wanted = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('room')
      if (!wanted) return
      setRooms((prev) => {
        const hit = prev.find((x) => x.id === wanted)
        if (hit) {
          setRoom(hit)
          if (previewMember) {
            PREVIEW_UNREAD[hit.id] = 0
            notificationsChanged()
          } else if (sb) {
            void sb.rpc('mark_room_read', { p_room: hit.id }).then(() => notificationsChanged())
          }
          return prev.map((x) => (x.id === hit.id ? { ...x, unread: 0 } : x))
        }
        return prev
      })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authed])

  /* the open room's messages, loaded and followed live — shared with the call anchor's panel
     when that is showing the same conversation, see roomThread.ts */
  const thread = useThread(room?.id ?? null, room?.kind ?? '')
  const msgs = thread.msgs

  /**
   * ⚠️ A PRESS THAT SWAPS THE PANES TAKES ITS OWN BUTTON AWAY, and the focus went with it. Back and
   * Leave unmount with the thread; where the panes take turns, the row just pressed is hidden with
   * the list. Either way the focus fell to <body>: the next Tab started from the top of the page,
   * and a screen reader lost its place.
   *
   * So the press says where the focus belongs, and the commit that redraws the panes puts it
   * there. Closing goes back to the row of the conversation just closed, or to the list itself
   * when that row is not there to take it. Opening goes to Back.
   *
   * ⚠️ BACK IS ASKED, NOT A BREAKPOINT. It is `display: none` wherever both panes show, and a
   * button that is not drawn refuses the focus — so one call is right at every width, a canvas
   * window's included, with no copy of the stylesheet's numbers here. Side by side, the row that
   * was pressed is still on screen and keeps the focus; only a press whose own button has gone
   * (the empty pane's Open the Lounge) is handed on, to that conversation's row.
   *
   * ⚠️ NEVER TO A TEXT BOX — a phone puts its keyboard up for one — and only after a press made
   * here: a ?room= link or the bell opens a thread without moving anybody's focus.
   */
  useLayoutEffect(() => {
    const want = refocus.current
    // set by the press, spent by the commit that press was for
    if (!want || (want.view === 'thread') !== !!room) return
    refocus.current = null
    const rowOf = (id: string | null) =>
      [...(list.current?.querySelectorAll<HTMLElement>('[data-room]') ?? [])].find(
        (el) => el.dataset.room === id,
      )
    /* the row is scrolled to if it has to be, the list is not: coming back to a conversation
       should show it, and a whole pane has nowhere better to be */
    const toList = (id: string | null) => {
      const row = rowOf(id)
      if (row) row.focus()
      else list.current?.focus({ preventScroll: true })
    }
    if (want.view === 'list') {
      /* ⚠️ NOT FROM SOMEBODY ALREADY IN THE LIST. Leave asks the server first, and Back and the
         whole list stay live for that round trip — so the answer can land on somebody who has
         gone back and is typing in the search box, and took the focus out from under the word.
         A press that closed the thread unmounted its own button, which leaves the focus on the
         page and not in the list; anything in the list got there on purpose. */
      const at = document.activeElement
      if (at && at !== list.current && list.current?.contains(at)) return
      toList(want.row)
      return
    }
    back.current?.focus()
    const at = document.activeElement
    if (!at || at === document.body) toList(room?.id ?? null)
  })

  function openRoom(r: Overview) {
    follow.current = false // you chose a room: a list arriving later must not take you elsewhere
    refocus.current = { view: 'thread' }
    setRoom(r)
    setErr(null)
    setListErr(null)
    setChallenging(false)
    // clear the badge locally right away, then persist it
    setRooms((prev) => prev.map((x) => (x.id === r.id ? { ...x, unread: 0 } : x)))
    if (previewMember) {
      PREVIEW_UNREAD[r.id] = 0
      notificationsChanged()
      return
    }
    // Tapping a row doesn't change the hash, so the bell has no other way to learn this
    // room is read. Announce only once the write lands, or it re-counts what we just read.
    if (sb) void sb.rpc('mark_room_read', { p_room: r.id }).then(() => notificationsChanged())
  }

  /**
   * Open the conversation with a friend — the one you already have, or a new one.
   *
   * ⚠️ A FRIEND YOU HAVE NEVER MESSAGED HAS NO ROOM, and the old conversation list could not
   * show them at all: it listed rooms, so the only way to start talking to somebody was to go
   * to another page and press Message there. open_dm is that button's own call — it returns the
   * existing room or makes one, and refuses anybody who is not an accepted friend.
   */
  async function openPerson(p: Person) {
    const have = rooms.find((r) => r.kind === 'dm' && !!p.user_id && r.peer_user_id === p.user_id)
    if (have) return openRoom(have)
    setErr(null)
    if (previewMember) {
      const made = previewOpenDm(p.username)
      if (!made) return
      const list = previewOverview()
      setRooms(list)
      const r = list.find((x) => x.id === made)
      if (r) openRoom(r)
      return
    }
    if (!sb || opening) return
    follow.current = false // you chose somebody: a list arriving later must not take you elsewhere
    setOpening(p.username)
    /* ⚠️ taken down before the ask, as Join does: the same sentence set twice is no change at
       all, so a second refused press was neither said again nor brought back into view */
    setListErr(null)
    const { data, error } = await sb.rpc('open_dm', { p_username: p.username })
    if (error || !data) {
      setOpening(null)
      setListErr(error?.message ?? `Could not open a conversation with ${p.name}.`)
      return
    }
    /* numbered like any other list read, and a failure draws nothing: the list on screen stays,
       stale rather than false. ⚠️ It used to write back the list from the moment of the tap, which
       threw away a newer one landed while open_dm was out (found in review). `rooms` here is only
       for finding the new room; the row below covers a list that does not have it. */
    const ask = ++roomsAsk.current
    const fresh = await settled(readOverview(sb))
    setOpening(null)
    const list = landRooms(ask, fresh) ? fresh.data : rooms
    /* A brand-new room has no message, and the overview may order or omit it differently from
       a room with history — so fall back to a row built from what is already known rather than
       leaving the tap with nothing to open. */
    openRoom(
      list.find((r) => r.id === data) ?? {
        id: data as string,
        kind: 'dm',
        name: p.name,
        last_body: null,
        last_author: null,
        last_at: null,
        unread: 0,
        peer_user_id: p.user_id ?? null,
      },
    )
  }

  function backToList() {
    refocus.current = { view: 'list', row: room?.id ?? null }
    setRoom(null)
    void loadOverview()
  }

  // Joining/leaving changes what chat_room_member() allows, so the room appears in
  // or vanishes from list_chat_overview on the next load — no local splicing needed.
  async function joinTheLounge() {
    if (!sb || loungeBusy) return
    /**
     * Asked ONCE, at join -- the Lounge is the one room broader than friends/circuit, so this
     * is the one place a chosen name matters. Friends/circuit-mates elsewhere already know who
     * you are; a room open to every opted-in member is different, and the name asked for here
     * is what OTHER lounge members see, not your real name.
     */
    const raw = window.prompt(
      `What name should other Lounge members see you as? Up to ${LOUNGE_NAME_MAX} characters. ` +
        'Leave blank to use your usual name.',
    )
    if (raw === null) return // cancelled -- do not opt in
    setLoungeBusy(true)
    // said in the list, where Join is: the thread pane may be showing nothing, or be hidden
    setListErr(null)
    try {
      // the name is checked and SAVED before you join, so a refusal leaves you outside the room
      // rather than inside it under your real name — see joinLounge
      const out = await joinLounge((fn, args) => sb.rpc(fn, args), raw, lounge)
      if (out.lounge !== lounge) {
        loungeAsk.current++ // a read still on its way answers about the name before this one
        setLoungeName(out.lounge)
      }
      if (out.problem) setListErr(out.problem)
      if (out.joined) {
        loungeInAsk.current++ // a read still on its way answers about before you joined
        setLoungeIn(true)
        setLoungeInFailed(false)
        await loadOverview()
        // joined on your usual name while it had not loaded: ask again rather than hold Send
        if (out.lounge.status !== 'known') void loadLoungeName()
      }
    } catch {
      setListErr('Couldn’t join the Lounge. Try again.')
    } finally {
      setLoungeBusy(false)
    }
  }

  async function leaveTheLounge() {
    if (!sb || loungeBusy) return
    setLoungeBusy(true)
    setErr(null)
    const { error } = await sb.rpc('set_lounge_opt_in', { p_on: false })
    if (error) {
      setErr(error.message)
    } else {
      loungeInAsk.current++
      setLoungeIn(false)
      setLoungeInFailed(false)
      if (room?.kind === 'lounge') {
        // to the list, not the Lounge's row: that row goes when the list below lands
        refocus.current = { view: 'list', row: null }
        setRoom(null)
      }
      await loadOverview()
    }
    setLoungeBusy(false)
  }

  if (!authed && !previewMember)
    return (
      <p className="muted" style={{ margin: 0 }}>
        Chat is for members — sign in and your crew&apos;s room is waiting.
      </p>
    )

  /* the person a DM is with, when the directory knows them — see Overview.peer_user_id */
  const peer =
    room?.kind === 'dm' && room.peer_user_id
      ? (ppl.people.find((p) => p.user_id === room.peer_user_id) ?? null)
      : null
  const peerSeen = peer?.user_id ? ppl.online[peer.user_id] : undefined
  /* the Lounge, when it is one of your rooms — what the empty pane's Open the Lounge opens */
  const loungeRoom = rooms.find((r) => r.kind === 'lounge') ?? null

  return (
    /* ⚠️ THE OUTER BOX IS A SIZE CONTAINER, and that is what decides one pane or two. The rule
       used to ask the SCREEN (max-width: 640px), and this component also lives in a canvas
       window, which is as narrow as you drag it on a screen as wide as you like — so a 430px
       window kept both panes and the conversation got what was left. Measured: 77px. */
    <div className="cz-chat-box">
      <div className="cz-chat" data-view={room ? 'thread' : 'list'}>
        {/* ── friends, rooms and the directory ──────────────────────────── */}
        <ChatList
          ppl={ppl}
          /* ⚠️ its own line in the list, beside the directory's: folded into `ppl.err` it was
             `ppl.err ?? listErr`, and an error already standing there hid this one */
          refused={listErr}
          rooms={rooms}
          openId={room?.id ?? null}
          voiceIn={voiceIn}
          onOpenRoom={openRoom}
          onOpenPerson={(p) => void openPerson(p)}
          opening={opening}
          lounge={{
            offer: loungeIn === false,
            busy: loungeBusy,
            join: () => void joinTheLounge(),
          }}
          searchRef={search}
          listRef={list}
          notice={
            <>
              {roomsRead === 'failed' && (
                <CouldNotLoad
                  what="your conversations"
                  onRetry={() => void retryRooms()}
                  retrying={roomsRetrying}
                />
              )}
              {idRead.state === 'failed' && (
                <CouldNotLoad
                  what="who’s online"
                  onRetry={() => void retryId()}
                  retrying={idRetrying}
                />
              )}
              {loungeInFailed && (
                <CouldNotLoad
                  what="whether you’re in the Lounge"
                  onRetry={() => void retryLoungeIn()}
                  retrying={loungeInRetrying}
                />
              )}
            </>
          }
        />

        {/* ── the open thread ───────────────────────────────────────────── */}
        <div className="cz-chat-thread">
          {room ? (
            <>
              <div className="cz-thread-head">
                <button
                  ref={back}
                  className="cz-thread-back"
                  onClick={backToList}
                  aria-label="Back to messages"
                >
                  ‹
                </button>
                {peer ? (
                  /* Whose conversation this is, as a person rather than a room name: their
                   avatar and presence, and the name is the way to their profile — which is
                   what their row in the directory used to be before it became this thread. */
                  <a
                    className="cz-thread-who"
                    href={'#profile?u=' + encodeURIComponent(peer.username)}
                    title={`See ${peer.name}'s profile`}
                  >
                    <PersonAvatar person={peer} seen={peerSeen} />
                    <span className="cz-person-text">
                      <span className="cz-thread-name">{peer.name}</span>
                      <span className="cz-person-handle muted">
                        @{peer.username}
                        {peerSeen && <> · {seenWord(peerSeen)}</>}
                      </span>
                    </span>
                  </a>
                ) : (
                  <>
                    <span className="cz-thread-ic" aria-hidden>
                      {roomIcon(room.kind)}
                    </span>
                    <span className="cz-thread-name">{room.name}</span>
                  </>
                )}
                {/* Beside the Call button underneath, so the two things you do WITH a person —
                  talk to them and play them — start from the conversation you have with them.
                  ⚠️ Friends only, and the server asks again: lab_match_challenge refuses
                  anybody who is not an accepted friend, so a DM left over from a friendship
                  that ended is not offered a button that could only fail. */}
                {peer?.rel === 'friend' && (
                  <button
                    className={'btn cz-thread-act' + (challenging ? ' is-on' : '')}
                    aria-expanded={challenging}
                    aria-controls="profile-challenge"
                    onClick={() => setChallenging((v) => !v)}
                  >
                    🎲 Challenge
                  </button>
                )}
                {room.kind === 'lounge' && loungeIn && (
                  <button
                    className="btn btn-ghost cz-thread-leave"
                    onClick={() => void leaveTheLounge()}
                    disabled={loungeBusy}
                    title="Stop seeing The Lounge. You can rejoin any time."
                  >
                    {loungeBusy ? 'Leaving…' : 'Leave'}
                  </button>
                )}
              </div>
              {/* Plain text, deliberately NOT links to a profile. Someone chose a name here
                specifically so the Lounge wouldn't reveal who they really are -- turning that
                name into a click-through to their real profile would undo the entire point. */}
              {room.kind === 'lounge' && loungeNames.length > 0 && (
                <div className="cz-lounge-whos-here muted">
                  {loungeNames.length} here: {loungeNames.join(', ')}
                </div>
              )}

              {challenging && peer?.rel === 'friend' && (
                <div className="cz-thread-challenge">
                  <ProfileChallenge
                    key={peer.username}
                    username={peer.username}
                    name={peer.name}
                    friendId={peer.user_id}
                  />
                </div>
              )}

              {/* Voice only makes sense with a real session — the DEV harness has no peers. A read
                that failed is said here: the account's always, and your name's only where a call
                would announce it, which the Lounge never does */}
              {!previewMember &&
                (idRead.state === 'failed' ||
                  (nameRead.state === 'failed' && room.kind !== 'lounge')) && (
                  <CouldNotLoad
                    /* the account when that is what failed — the name only where a call says it */
                    what={
                      idRead.state === 'failed' ? 'your account for calls' : 'your name for calls'
                    }
                    onRetry={() => void retryWho()}
                    retrying={whoRetrying}
                  />
                )}
              {/* ⚠️ ON THE ACCOUNT ALONE, NOT THE NAME: the bar is also the live strip of a call
                  you are in, with Leave on it, and a Lounge call never says your real name. A
                  name that has not answered holds the Call button instead — see callNameFor
                  (found in review: the whole bar used to wait on get_my_profile) */}
              {!previewMember && sb && me && (
                <VoiceBar
                  roomId={room.id}
                  roomName={room.name}
                  /* in the Lounge the id the server issued and the Lounge name, never the account
                     id or the real name — see callName.ts */
                  meId={callIdFor(
                    room.kind === 'lounge' || room.kind === 'dm' || room.kind === 'circuit'
                      ? room.kind
                      : undefined,
                    loungeId,
                    me,
                  )}
                  myName={callNameFor(
                    room.kind === 'lounge' || room.kind === 'dm' || room.kind === 'circuit'
                      ? room.kind
                      : undefined,
                    lounge,
                    myName,
                  )}
                  // presence is already loaded for the room list — it is the only count of who
                  // is in a call, since nothing server-side keeps a tally
                  occupancy={voiceIn[room.id]?.length ?? 0}
                  roomKind={
                    room.kind === 'lounge' || room.kind === 'dm' || room.kind === 'circuit'
                      ? room.kind
                      : undefined
                  }
                />
              )}

              <MessageLog msgs={msgs} named={room.kind !== 'dm'} songs={thread.songs} />

              {(err ?? thread.err) && (
                <p className="muted cz-chat-err" role="alert">
                  {err ?? thread.err}
                </p>
              )}

              {room.kind === 'lounge' &&
                (lounge.status === 'failed' || loungeId.status === 'failed') && (
                  <CouldNotLoad
                    what="your Lounge name"
                    onRetry={() => void retryLoungeName()}
                    retrying={loungeRetrying}
                  />
                )}

              <Composer
                key={room.id}
                keep={`thread:${room.id}`}
                placeholder={`Message ${room.name}`}
                onSend={(text) => sendToThread(room.id, text)}
                // in the Lounge, held until the server has said what you are called there
                canSend={room.kind !== 'lounge' || canSendInLounge(lounge)}
              />
            </>
          ) : (
            /**
             * How to start, where the conversation will be — OPEN-DECISIONS §30e, Evan, 4 Dec 2026.
             * Only ever seen on a wide screen: a phone shows the list alone until something is
             * opened (see `data-view` in index.css). It said only "Pick a friend or a room", which
             * is no help to somebody with neither.
             *
             * ⚠️ DOORS, AND THE LIST'S OWN ONES. Open the Lounge is `openRoom`, the press its row
             * in the list makes; Join is `joinTheLounge`, the invitation card's; Find a friend puts
             * you in the list's search, where an @handle is looked up and ＋ Add is offered.
             *
             * ⚠️ NOTHING HERE OPENS ITSELF. Opening a conversation marks it read and changes the
             * bell, so it happens on a press and never because this pane was empty.
             *
             * ⚠️ AND NOT WHO INVITED YOU, which §30e also suggested. Nothing on this page holds it:
             * get_invite_by_token answers with the invitee's own name and never the sender's, and
             * it is read on the invite page alone. Saying it would be a new read, so it is left out.
             */
            <div className="cz-thread-empty">
              <p className="muted">Pick a friend or a room to start reading.</p>
              <ul className="cz-start">
                {(loungeRoom || loungeIn === false) && (
                  <li>
                    {loungeRoom ? (
                      <button className="btn" onClick={() => openRoom(loungeRoom)}>
                        <span aria-hidden>{roomIcon('lounge')}</span> Open the Lounge
                      </button>
                    ) : (
                      <button
                        className="btn"
                        onClick={() => void joinTheLounge()}
                        disabled={loungeBusy}
                      >
                        <span aria-hidden>{roomIcon('lounge')}</span>{' '}
                        {loungeBusy ? 'Joining…' : 'Join the Lounge'}
                      </button>
                    )}
                    <span className="muted">One open room for everyone with an account.</span>
                  </li>
                )}
                <li>
                  <button className="btn btn-ghost" onClick={() => search.current?.focus()}>
                    <span aria-hidden>🔍</span> Find a friend
                  </button>
                  <span className="muted">Search their @handle, then press ＋ Add.</span>
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
