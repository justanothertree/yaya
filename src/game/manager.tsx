import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Filter } from 'bad-words'
import './game.css'
import { moveTab } from '../ui/tabStrip'
import { GameEngine } from './engine'
import { GameRenderer } from './renderer'
import { NetClient } from './net'
import {
  fetchLeaderboard,
  submitScore,
  fetchMyScores,
  fetchMyBestAndRank,
  fetchFriendNames,
  fetchRankForScore,
  subscribeToLeaderboard,
  modeKeyFor,
  BOARD_MODES,
  BOARD_LABELS,
  type BoardMode,
  type LeaderboardPeriod,
  fetchTrophiesFor,
  fetchMyTrophies,
  getNextPlayerIdNumber,
  supabaseEnvStatus,
} from './leaderboard'
import type { LeaderboardEntry, Mode, Point, Settings, TrophyCounts } from './types'
import { ChallengeFriend } from './ChallengeFriend'
import { beatTargetOf, tellBeat } from './challenge'
import { autoPlayerName } from './playerId'
import { getSupabaseClient } from '../finance/client'
import { SpectatorView } from './SpectatorView'
import { drainFor, hungerLabel, stageFor, type HungerState } from './hunger'

/** The panel beside the board. Room is the lobby; Players is who's here and how they're doing. */
type SideTab = 'players' | 'settings' | 'room'

const GRID = 30
const BASE_SPEED = 110
const MIN_SPEED = 50
const SPEED_STEP = 4
/** no speed setting may accelerate past this; below it the game stops being reactable */
const ABSOLUTE_MIN_SPEED = 35
const MAX_DIR_BUFFER = 2

const DEFAULT_SETTINGS: Settings = {
  grid: GRID,
  // 4 by default, solo and multiplayer alike — a livelier board out of the box.
  // Keep this in step with DEFAULT_SETTINGS in server/ws-server.js, which is what a
  // multiplayer room starts from before the host changes anything.
  apples: 4,
  passThroughEdges: true,
  canvasSize: 'medium',
}

/**
 * Milliseconds per tick. Lower is faster, and it still tightens as you score — that ramp is
 * what makes a long run tense, so a speed setting moves the STARTING point rather than
 * replacing the curve. The floor scales with the choice too: a slow game that accelerated into
 * the same 50ms wall as a fast one wouldn't really be slow, it'd just take longer to get there.
 */
function speedFor(score: number, baseMs?: number) {
  const base = baseMs ?? BASE_SPEED
  const target = base - SPEED_STEP * score
  // The scaled floor alone let the fastest preset accelerate to 25ms — forty ticks a second,
  // which is not difficulty, it's a coin flip. ABSOLUTE_MIN_SPEED is the point past which
  // reaction time stops mattering, so no setting is allowed through it.
  const floor = Math.max(ABSOLUTE_MIN_SPEED, Math.round(MIN_SPEED * (base / BASE_SPEED)))
  return Math.max(floor, target)
}

function scoreFormula(apples: number) {
  // 1:1 score with apples eaten
  return apples
}

const LS_SETTINGS_KEY = 'snake.settings.v1'
const LS_PERSIST_KEY = 'snake.persist.v1'
const LS_PLAYER_NAME_KEY = 'snake.playerName'
const LS_PLAYER_NAME_SOURCE_KEY = 'snake.playerName.source' // 'auto' | 'custom'
// one-time marker for the 2 -> 4 apple default bump (see the settings initializer)
const LS_APPLES_BUMP_KEY = 'snake.apples.v2'

/**
 * Board size on screen, in px, as a straight slider.
 *
 * This was three presets with hard-coded caps, and the caps were the wrong control: the right
 * number depends on the screen, the zoom and how much of the page you want the board to take,
 * none of which this code can see. Dragging until it looks right needs no guessing.
 *
 * The MAX is deliberately larger than most screens — it is clamped to the space actually
 * available at draw time, so the far end of the slider means "as big as it can be" rather than
 * a number anyone has to get right.
 */
/** idle sync when the game loop isn't ticking (lobby, paused, dead) */
const HEARTBEAT_MS = 500
const VIEW_MIN = 280
const VIEW_MAX = 1600

export function GameManager({
  autoFocus,
  onControlChange,
  onLiveChange,
}: {
  autoFocus?: boolean
  onControlChange?: (v: boolean) => void
  /**
   * True while connected to a multiplayer room. App uses this to stop offering canvas
   * mode: switching to canvas re-mounts this component, which drops the socket and takes
   * the player out of a round that is still being played by everyone else. A round's
   * results only exist in the ws-server's memory until every participant finishes, so
   * leaving mid-round can cost the whole room its scores.
   */
  onLiveChange?: (live: boolean) => void
}) {
  const [mode, setMode] = useState<Mode>('solo')
  const [engineSeed, setEngineSeed] = useState<number>(() => Math.floor(Math.random() * 1e9))
  const [settings, setSettings] = useState<Settings>(() => {
    try {
      const raw = localStorage.getItem(LS_SETTINGS_KEY)
      if (raw) {
        const saved = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) }
        // Raising the apple default only reaches new players: a saved value always wins,
        // so everyone who has played before — which is everyone who'd notice — would keep
        // the old 2 forever. Take the new default once, keeping their other choices.
        //
        // Read-only here on purpose. Writing the marker inside this initializer looked
        // fine and silently did nothing: StrictMode invokes it twice, so the first pass
        // set the marker and the second pass saw it and skipped the bump.
        // The marker is written in an effect below; running this branch twice is harmless.
        if (!localStorage.getItem(LS_APPLES_BUMP_KEY)) saved.apples = DEFAULT_SETTINGS.apples
        return saved
      }
    } catch {
      // ignore
    }
    return DEFAULT_SETTINGS
  })
  // Record that the one-time apple bump has happened, so a later deliberate choice of 2
  // isn't overwritten on the next visit. Kept out of the initializer above — see the note.
  useEffect(() => {
    try {
      localStorage.setItem(LS_APPLES_BUMP_KEY, '1')
    } catch {
      /* quota / private mode — worst case the bump applies again next visit */
    }
  }, [])
  // Simplified flow: no tabs; sections always visible based on mode
  const [alive, setAlive] = useState(true)
  const [paused, setPaused] = useState(true)
  const [score, setScore] = useState(0)
  const [applesEaten, setApplesEaten] = useState(0)
  const startRef = useRef<number | null>(null)
  const [leaders, setLeaders] = useState<LeaderboardEntry[]>([])
  const [trophyMap, setTrophyMap] = useState<Record<number, TrophyCounts>>({})
  const [myRank, setMyRank] = useState<number | null>(null)
  const [period, setPeriod] = useState<LeaderboardPeriod>('all')
  /**
   * Which board is on screen. Race and tron are not comparable with survival — a race ends the
   * moment somebody hits the target, so its scores are bounded by the target rather than by how
   * long you stayed alive — and game_mode has been in the schema since the start precisely so
   * they would not have to share a column. Until now every read hardcoded 'survival', so any run
   * recorded under another mode was written to a board nothing displayed.
   */
  const [board, setBoard] = useState<BoardMode>('survival')
  const boardRef = useRef<BoardMode>('survival')
  useEffect(() => {
    boardRef.current = board
  }, [board])
  // 'mine' isn't a server period — it's your own full history, which the Top 15 can't show
  const [showMine, setShowMine] = useState(false)
  const [myScores, setMyScores] = useState<LeaderboardEntry[]>([])
  const [myTrophies, setMyTrophies] = useState<TrophyCounts | null>(null)
  // your standing when you're nowhere near the visible 15
  const [myStanding, setMyStanding] = useState<{ best: number; rank: number } | null>(null)
  // typed handle -> friend's name, for the "handle (Name)" reveal. Empty when signed out.
  const [friendNames, setFriendNames] = useState<Record<string, string>>({})
  const [showDebug, setShowDebug] = useState(false)
  const [debugInfo, setDebugInfo] = useState<{
    nextPlayerId?: number | null
    lastSaveCount?: number
    lastFinalizeReason?: 'normal' | 'timeout'
  }>({})
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(LS_PLAYER_NAME_KEY)
      if (stored && stored.trim()) return stored
      // Default to a stable, unique id-based name for solo users
      let cid = localStorage.getItem('snake.clientId') || ''
      if (!cid) {
        cid = Math.random().toString(36).slice(2) + Date.now().toString(36)
        try {
          localStorage.setItem('snake.clientId', cid)
        } catch {
          /* ignore */
        }
      }
      const suffix = cid.slice(-4)
      const name = `Player${suffix}`
      try {
        localStorage.setItem(LS_PLAYER_NAME_KEY, name)
        localStorage.setItem(LS_PLAYER_NAME_SOURCE_KEY, 'auto')
      } catch {
        /* ignore */
      }
      return name
    } catch {
      return 'Player'
    }
  })
  const initialNameSource: 'auto' | 'custom' = (() => {
    try {
      return (localStorage.getItem(LS_PLAYER_NAME_SOURCE_KEY) as 'auto' | 'custom') || 'auto'
    } catch {
      return 'auto'
    }
  })()
  const nameSourceRef = useRef<'auto' | 'custom'>(initialNameSource)
  // Refs to avoid effect dependency churn
  const playerNameRef = useRef<string>(playerName)
  const scoreRef = useRef<number>(score)
  const periodRef = useRef<LeaderboardPeriod>(period)
  const [room, setRoom] = useState('')
  // Opponent score removed in multiplayer; track via previews instead
  const [presence, setPresence] = useState(1)
  const prevPresenceRef = useRef<number>(1)
  const [conn, setConn] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected')
  // One effect rather than reporting at each of the ten setConn call sites — this can't
  // miss one, and a missed one would silently re-enable the canvas toggle mid-round.
  useEffect(() => {
    onLiveChange?.(conn === 'connected')
    return () => onLiveChange?.(false)
  }, [conn, onLiveChange])
  const [joining, setJoining] = useState(false)
  const [ready, setReady] = useState(false)
  // peerReady removed; using players map + own ready state
  const [countdown, setCountdown] = useState<number | null>(null)
  // Deadline-based countdown end time (epoch ms) to resist timer throttling or tab visibility quirks
  const [countdownEndAt, setCountdownEndAt] = useState<number | null>(null)
  const [myId, setMyId] = useState<string | null>(null)
  const [players, setPlayers] = useState<
    Record<string, { name?: string; ready?: boolean; spectate?: boolean }>
  >({})
  const playersRef = useRef<Record<string, { name?: string; ready?: boolean; spectate?: boolean }>>(
    {},
  )
  const prevModeRef = useRef<Mode>('solo')
  // Keep a Set of ids we've already inserted to avoid transient duplicate name entries on lobby join
  const seenPlayerIdsRef = useRef<Set<string>>(new Set())
  // Track when we joined a lobby (to decide who should bump duplicate auto names)
  const joinedAtRef = useRef<number | null>(null)
  const [previews, setPreviews] = useState<
    Record<string, { state: ReturnType<GameEngine['snapshot']>; score: number; name?: string }>
  >({})
  const [rooms, setRooms] = useState<Array<{ id: string; name?: string; count: number }>>([])
  /**
   * In-match chat. Held in memory only — the relay forwards lines and stores nothing, so there
   * is no history to fetch and nothing left behind when the round ends. Capped, because a long
   * match shouldn't grow an unbounded array behind the canvas.
   */
  const [chatLines, setChatLines] = useState<
    Array<{ id: number; who: string; text: string; mine: boolean }>
  >([])
  /**
   * Whose board you're watching, or null for your own. Spectating is a VIEW, not a mode: it
   * doesn't touch your connection, your snake or the round, so you can look at someone else's
   * game mid-round and come straight back.
   */
  const [watching, setWatching] = useState<string | null>(null)

  /** race scoreboard, straight from the relay — the only score that counts in race mode */
  const [raceScores, setRaceScores] = useState<Array<{ id: string; name?: string; score: number }>>(
    [],
  )
  const [raceWinner, setRaceWinner] = useState<{
    id: string
    name?: string
    score: number
  } | null>(null)
  /** my last confirmed score, so growth can be applied as a difference rather than a total */
  const raceMineRef = useRef(0)
  /**
   * The pace everyone in a race runs at: the LEADER's score, not your own.
   *
   * Speed rising with your personal score snowballs — the player ahead gets faster, which wins
   * them more apples, which makes them faster still, and the race is decided long before anyone
   * catches up. Pacing off the round's progress keeps the pressure building (a slow race with no
   * threat of your own tail is just a long one) while leaving everybody on equal terms.
   */
  const racePaceRef = useRef(0)
  /**
   * The hunger meter. Held in a ref AND mirrored to state: the loop reads and writes it every
   * tick, which must not cost a re-render, but the HUD has to see it change.
   */
  /** the interval the last tick actually used, so hunger drains in game time not wall time */
  const lastTickMsRef = useRef(110)
  const hungerRef = useRef(1)
  const [hunger, setHunger] = useState<HungerState>(() => stageFor(1))
  /**
   * The relay's apples, kept outside React so a rebuilt engine can be handed them again. The
   * engine is recreated whenever settings or the seed change, and the seed always arrives just
   * before the apples — without this the new engine starts bare.
   */
  const serverApplesRef = useRef<Point[]>([])
  /** tron only: my starting cell and heading, handed out by the relay so riders don't stack */
  const tronStartRef = useRef<{ x: number; y: number; dir: Point } | null>(null)
  /** set when the relay declares a winner, so the tick loop stops instead of circling forever */
  const raceOverRef = useRef(false)
  /** tron trails from the relay, keyed "x,y" — solid, and the reason you can die in tron */
  /** applesEaten, readable from socket handlers that close over a stale render */
  /** current settings, readable from callbacks that were created once and would otherwise
   *  capture whatever the settings were on first render */
  const settingsRef = useRef(settings)
  useEffect(() => {
    settingsRef.current = settings
  }, [settings])
  /**
   * How big the board is drawn ON YOUR SCREEN. Personal, not a room rule.
   *
   * `settings.canvasSize` exists but rides in the synced settings, so putting a control on it
   * would let the host resize everyone else's board — and a non-host could never change their
   * own, because the next seed would overwrite it. Display preferences belong to the person
   * looking at the screen, so this lives outside the settings entirely and persists locally.
   */
  const [viewSize, setViewSize] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('snake.viewPx.v1')
      const n = Number(raw)
      if (n >= VIEW_MIN && n <= VIEW_MAX) return n
      // migrate the old three-preset value
      const old = localStorage.getItem('snake.viewSize.v1')
      if (old === 'small') return 420
      if (old === 'large') return 900
    } catch {
      /* ignore */
    }
    return 640
  })
  /** ⚠️ READABLE FROM THE WINDOW-RESIZE LISTENER, which outlives any one render. That listener
   *  is registered by the big setup effect below, whose deps are the things that START A GAME --
   *  and it called `renderer.resize(wrap, viewSize)` with whatever viewSize was when the game
   *  began. So moving the slider and then rotating the phone put the board back to the old size.
   *  Adding viewSize to that effect's deps is NOT the fix: it resets alive, score and apples, so
   *  the slider would restart the game. */
  const viewSizeRef = useRef(viewSize)
  useEffect(() => {
    viewSizeRef.current = viewSize
    try {
      localStorage.setItem('snake.viewPx.v1', String(viewSize))
    } catch {
      /* ignore */
    }
    // resize on change so the board follows the choice immediately
    const wrap = wrapRef.current
    if (wrap && rendererRef.current) {
      setBoardPx(rendererRef.current.resize(wrap, viewSize))
      const snap = engineRef.current?.snapshot()
      if (snap) rendererRef.current.draw(snap)
    }
  }, [viewSize])
  /** what the board actually came out as, so the slider can show the truth when it's clamped */
  const [boardPx, setBoardPx] = useState(0)

  const applesEatenRef = useRef(0)
  const trailRef = useRef<Set<string>>(new Set())
  /** the relay told us we hit something; the loop stops and the snake is out */
  const tronCrashedRef = useRef(false)
  const [tronWinner, setTronWinner] = useState<{ id: string; name?: string } | null>(null)
  /** which view the panel beside the board is showing */
  const [sideTab, setSideTab] = useState<SideTab>('players')
  /**
   * Is the panel open? Only below the split, where it sits UNDER the board.
   *
   * ⚠️ Starts closed, and that is the whole point. Beside the board the panel costs nothing,
   * but stacked under it on a phone the settings were a wall of buttons the length of a second
   * screen — 2065px of page for a game that fits in one. Closed, the tab bar is a line under
   * the board that says what is in there.
   *
   * ⚠️ The desktop layout ignores this entirely (see game.css): the panel is always open at
   * container widths that can hold it, so resizing can never strand somebody with a panel they
   * cannot see a way to open.
   */
  const [sideOpen, setSideOpen] = useState(false)
  /**
   * ⚠️ MULTIPLAYER OPENS IT. In versus the LOBBY LIST lives in this panel, and narrow the panel
   * starts shut — so on a phone tapping Multiplayer looked like it did nothing at all. Solo has
   * only settings in there, which nobody needs to be shown.
   *
   * ⚠️ Keyed on the mode changing, not on `mode` being versus, so closing the panel yourself
   * afterwards sticks instead of springing back open on the next render.
   */
  useEffect(() => {
    setSideOpen(mode === 'versus')
  }, [mode])

  const chatSeqRef = useRef(0)
  const chatInputRef = useRef<HTMLInputElement | null>(null)
  const chatLogRef = useRef<HTMLDivElement | null>(null)
  const [chatDraft, setChatDraft] = useState('')
  /**
   * The HUD is faded until something happens. `chatLive` is "a message arrived or you're typing",
   * which is what brings it back to full strength — the League behaviour: out of the way while
   * you play, there the moment it matters.
   */
  const [chatLive, setChatLive] = useState(false)
  const chatFadeRef = useRef<number | undefined>(undefined)
  const wakeChat = useCallback(() => {
    setChatLive(true)
    window.clearTimeout(chatFadeRef.current)
    chatFadeRef.current = window.setTimeout(() => setChatLive(false), 6000)
  }, [])
  const pushChat = useCallback(
    (who: string, text: string, mine: boolean) => {
      setChatLines((prev) => [...prev.slice(-39), { id: ++chatSeqRef.current, who, text, mine }])
      wakeChat()
    },
    [wakeChat],
  )
  useEffect(() => () => window.clearTimeout(chatFadeRef.current), [])

  /**
   * Follow the conversation — but only when you were already at the bottom. Yanking someone
   * down mid-scroll while they read back through the round is worse than a missed line, so a
   * deliberate scroll up stops the auto-follow until they return.
   */
  /**
   * Everyone else, drawn on your board as outlines you pass through.
   *
   * No new traffic: `preview` already carries each player's whole snake, which is the same data
   * the spectator view and the tiles use. Excludes you — you're already drawn solid — and
   * excludes spectators, who have no snake worth showing.
   *
   * The renderer holds these outside React because the game loop redraws far more often than
   * React renders; pushing them through state would mean a re-render per preview per player.
   */
  useEffect(() => {
    const r = rendererRef.current
    if (!r) return
    const show = mode === 'versus' && settings.ghosts !== false
    r.setGhosts(
      show
        ? Object.entries(previews)
            .filter(([id]) => id !== myId && !players[id]?.spectate)
            .map(([, p]) => ({ snake: p.state.snake, name: p.name }))
        : [],
    )
    // Repaint immediately so a ghost moves when THEY move, not when you next tick — at a slow
    // speed that difference is the whole illusion of watching someone race you.
    const snap = engineRef.current?.snapshot()
    if (snap) r.draw(snap)
  }, [previews, myId, players, mode, settings.ghosts])

  const chatStickRef = useRef(true)
  const onChatScroll = useCallback(() => {
    const el = chatLogRef.current
    if (el) chatStickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }, [])
  useEffect(() => {
    // Measured on SCROLL, not here: by the time this effect runs the new line is already in the
    // DOM and scrollHeight has grown, so "am I at the bottom" always answers no and the log
    // would never follow.
    const el = chatLogRef.current
    if (el && chatStickRef.current) el.scrollTop = el.scrollHeight
  }, [chatLines])
  const [roomName] = useState<string>(() => {
    try {
      return localStorage.getItem('snake.room.name') || ''
    } catch {
      return ''
    }
  })
  const [multiStep, setMultiStep] = useState<'landing' | 'create' | 'join' | 'lobby'>('landing')
  /**
   * The panel exists in both modes but shows different things: solo has no room and no other
   * players, so it's settings only. `activeSideTab` resolves the stored choice against what's
   * actually available — without it, switching to Players in versus and then back to solo left
   * the panel showing a tab that renders nothing.
   */
  // Always present: settings belong to solo and to versus-before-you-join just as much as to a
  // live room. Only the room-specific tabs come and go.
  const showSide = true
  // Actually in a lobby, not merely browsing for one. Players is meaningless until you've
  // joined — leaving it as the default tab meant clicking Multiplayer opened an empty panel
  // while the lobby list sat unseen behind the Room tab.
  const inLobby = mode === 'versus' && multiStep === 'lobby'
  const sideTabs: Array<[SideTab, string]> =
    mode !== 'versus'
      ? [['settings', 'Settings']]
      : inLobby
        ? [
            ['players', 'Players'],
            ['settings', 'Settings'],
            ['room', 'Room'],
          ]
        : // browsing: the list is the point, so it leads
          [
            ['room', 'Lobbies'],
            ['settings', 'Settings'],
          ]
  const activeSideTab: SideTab = sideTabs.some(([k]) => k === sideTab) ? sideTab : sideTabs[0][0]
  /**
   * ⚠️ ONE PANEL, THREE CONTENTS, and the id goes on whichever body is mounted rather than on a
   * parent around all three. `.snake-side-body` is the flex item that scrolls inside the aside,
   * and `:not([data-open]) .snake-side-body` is what shuts the panel below 860px — a wrapper
   * would take the first job and leave the second pointing at the wrong element.
   *
   * ⚠️ AND THE LABEL FOLLOWS `activeSideTab`, NOT `sideTab`. The stored tab outlives the list it
   * was chosen from: leaving a lobby drops Players, and the line above falls back to the first
   * tab that still exists. Labelling the panel from `sideTab` would name a tab that is no longer
   * on the strip, which is the dangling reference this whole pass is about.
   */
  const sideTabsId = useId()
  const sidePanelId = `${sideTabsId}-panel`
  const activeSideAt = sideTabs.findIndex(([k]) => k === activeSideTab)
  const [spectate, setSpectate] = useState(false)
  const lastSpectateAnnounceRef = useRef<number>(0)
  const wsUrl = useMemo(() => {
    try {
      const raw = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_WS_URL
      if (raw) {
        // Auto-upgrade to wss on HTTPS pages to avoid mixed-content blocks (Safari/iOS)
        if (window.location.protocol === 'https:' && raw.startsWith('ws://')) {
          return 'wss://' + raw.slice('ws://'.length)
        }
        return raw
      }
      // Fallback: assume same-origin WS
      const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      return `${scheme}//${window.location.host}`
    } catch {
      return undefined
    }
  }, [])
  const capturedRef = useRef(false)
  const [captured, setCaptured] = useState(false)
  const [hintVisible, setHintVisible] = useState(false)
  const hintTimerRef = useRef<number | null>(null)
  const userInitiatedFocusRef = useRef(false)
  const isCoarseRef = useRef(false)
  const suppressBlurPauseRef = useRef(false)
  const statusRef = useRef<HTMLDivElement>(null)
  // If true, switching to solo should not reset the current game state
  const preserveSoloSwitchRef = useRef(false)
  // immersive/fullscreen disabled for now
  const restoredRef = useRef(false)
  const deepLinkConnectRef = useRef(false)
  const countdownLockRef = useRef<number>(0)
  // Cooldown to prevent auto-start immediately after settings tweaks
  const lastSettingsChangeRef = useRef<number>(0)
  // Derive host status directly from hostId === myId to avoid stale state on host transfer
  const [hostId, setHostId] = useState<string | null>(null)
  const hostIdRef = useRef<string | null>(null)
  const isHost = myId != null && hostId === myId

  /**
   * Push a settings change to the room as well as applying it locally.
   *
   * Missing this is why race looked broken: the toggle set `race` on the client, but the relay
   * never heard, so the room stayed classic, never generated apples — and worse, the next
   * `seed` echoed the room's settings back with `race: false`, quietly undoing the click. Two
   * symptoms, one cause. Only the host may change a room's rules; everyone else's copy comes
   * from the seed.
   */
  const applySettings = useCallback(
    (patch: Partial<Settings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch }
        lastSettingsChangeRef.current = Date.now()
        if (mode === 'versus' && conn === 'connected' && isHost) {
          try {
            netRef.current?.send({ type: 'settings', settings: next })
          } catch {
            /* noop */
          }
        }
        return next
      })
    },
    [mode, conn, isHost],
  )
  const myIdRef = useRef<string | null>(null)
  // hostId state declared earlier; removed duplicate
  const [toast, setToast] = useState<string | null>(null)
  // A score waiting for a name: set when an anonymous player (never chose a name) finishes a
  // run, so their best doesn't get filed under "Player7f3a" without ever being asked.
  const [pendingScore, setPendingScore] = useState<number | null>(null)
  const [pendingName, setPendingName] = useState('')

  /** file a score under a given name, then refresh the board */
  const saveScoreAs = useCallback(async (nm: string, sc: number) => {
    try {
      // Tag the run with the mode it was actually played in, so a race or a tron round stops
      // being filed onto the classic board alongside runs it can't be compared with.
      const outcome = await submitScore({
        username: nm,
        score: sc,
        date: new Date().toISOString(),
        gameMode: modeKeyFor(settingsRef.current),
      })
      const [top, rank] = await Promise.all([
        fetchLeaderboard(periodRef.current, 15, boardRef.current),
        fetchRankForScore(sc, periodRef.current, boardRef.current),
      ])
      setLeaders(top)
      setMyRank(rank)
      // A claimed name belongs to whoever claimed it — say so rather than showing "Score saved!"
      // over a score the server refused. Silence here is how a forged-score fix turns into
      // "the game lost my run".
      setToast(
        outcome === 'claimed'
          ? `"${nm}" belongs to a member — sign in as them to post under it.`
          : 'Score saved!',
      )
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      // "your run wasn't recorded" needs longer on screen than "saved!" does
      toastTimerRef.current = window.setTimeout(
        () => setToast(null),
        outcome === 'claimed' ? 5000 : 2000,
      ) as unknown as number
    } catch {
      /* ignore */
    }
  }, [])
  const toastTimerRef = useRef<number | null>(null)
  // Silent deep-link retry controller (avoid alert spam)
  const deepRetryTimerRef = useRef<number | null>(null)
  const deepRetryAttemptsRef = useRef(0)
  // Join error message (UI-only, non-blocking)
  const [joinError, setJoinError] = useState<string | null>(null)
  // No tabs; sections always visible by mode

  // Canvas refs and renderers
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Opponent canvas removed; using previews instead
  const rendererRef = useRef<GameRenderer | null>(null)
  const lastWrapSizeRef = useRef<{ w: number; h: number } | null>(null)
  // Opponent renderer can be wired later when server mirrors full state

  // Engine
  const engineRef = useRef<GameEngine | null>(null)
  const dirBufferRef = useRef<Point[]>([])
  const currentDirRef = useRef<Point | null>(null)
  // Token to cancel/guard death animation completion handlers across mode switches
  const deathAnimTokenRef = useRef(0)
  // Prevent repeated death animation triggers (e.g., after UI interactions)
  const deathAnimatedRef = useRef(false)
  // Session epoch: increment to invalidate any in-flight game loop or death animation from previous session
  const sessionEpochRef = useRef(0)

  // Net client (only used in versus)
  const netRef = useRef<NetClient | null>(null)

  // Professional profanity filter (view-only)
  const profanityFilter = useMemo(() => new Filter({ placeHolder: '*' }), [])

  // Round tracking (versus)
  const roundActiveRef = useRef(false)
  const roundIdRef = useRef(0)
  const roundParticipantsRef = useRef<Set<string>>(new Set())
  const roundFinishedRef = useRef<string[]>([])
  const roundNamesRef = useRef<Record<string, string>>({})
  // Server-authoritative round id from seed and pending outbound round id
  const seedRoundIdRef = useRef<string | null>(null)
  const lastResultsRoundIdRef = useRef<string | null>(null)
  const seedCountdownRef = useRef(false)
  const restartInFlightRef = useRef(false)
  const joinedRef = useRef(false)
  // Track last known scores per player during a round (for results UI)
  const roundScoresRef = useRef<Record<string, number>>({})
  // Track last time a peer was seen (any message with from) to detect silent disconnects
  const lastSeenRef = useRef<Record<string, number>>({})
  // Results UI state for the last completed round
  const [roundResults, setRoundResults] = useState<null | {
    items: Array<{ id: string; name: string; score: number; place: number; credited?: boolean }>
    total: number
    /**
     * Whether the relay actually got this round into the database.
     *
     * ⚠️ It arrived on the wire all along and went straight to a DEV-only console.info, so a
     * round that was recorded and one that was silently discarded looked identical on screen.
     * That is how every multiplayer result played under a claimed handle went missing without
     * anyone noticing. undefined means an older relay that never said.
     */
    awarded?: boolean
    awardedReason?: string
  }>(null)
  const [showResults, setShowResults] = useState(false)
  // Throttle auto-seed requests to avoid duplicates
  const lastAutoSeedTsRef = useRef(0)
  const previewsRef = useRef<HTMLDivElement>(null)
  const ROOM_WORDS = useMemo(
    () => [
      'chill',
      'flow',
      'loop',
      'vibe',
      'fun',
      'fast',
      'flex',
      'cozy',
      'boss',
      'arena',
      'apex',
      'wow',
      'yaya',
    ],
    [],
  )
  const generateRoomCode = useCallback(() => {
    return ROOM_WORDS[Math.floor(Math.random() * ROOM_WORDS.length)]
  }, [ROOM_WORDS])

  // Focus game and scroll so canvas + previews are visible
  const focusCanvasAndScrollPreviews = useCallback(() => {
    try {
      canvasRef.current?.focus()
      capturedRef.current = true
      setCaptured(true)
      onControlChange?.(true)
    } catch {
      /* noop */
    }
    try {
      const wrap = wrapRef.current
      const prev = previewsRef.current
      const statusEl =
        statusRef.current || (document.querySelector('.snake-status') as HTMLElement | null)
      if (!wrap || !prev) return
      const rectCanvas = wrap.getBoundingClientRect()
      const rectPrev = prev.getBoundingClientRect()
      const rectStatus = statusEl ? statusEl.getBoundingClientRect() : null
      const canvasTopAbs = window.pageYOffset + rectCanvas.top
      const previewsTopAbs = window.pageYOffset + rectPrev.top
      const statusTopAbs = rectStatus ? window.pageYOffset + rectStatus.top : canvasTopAbs
      // current scroll position not needed with centered targeting
      // Center the canvas vertically, so status sits above and previews fit below
      const canvasCenterDesiredTop = canvasTopAbs - (window.innerHeight / 2 - rectCanvas.height / 2)
      // Keep previews visible near the bottom edge, and status just above the top edge
      const previewsLowerBound = previewsTopAbs - (window.innerHeight - 150)
      const statusUpperBound = statusTopAbs - 8
      const target = Math.min(
        Math.max(canvasCenterDesiredTop, previewsLowerBound),
        statusUpperBound,
      )
      window.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
    } catch {
      /* ignore */
    }
  }, [onControlChange])

  // Register a player finishing the round; when all done, host awards trophies
  const tryFinalizeRound = useCallback(() => {
    if (!roundActiveRef.current) return
    const total = roundParticipantsRef.current.size
    if (total === 0) return
    const done = roundFinishedRef.current.length
    if (done < total) return
    roundActiveRef.current = false
    // Compute placements by score descending, using finish order as a tie-breaker
    const finishOrder = [...roundFinishedRef.current]
    const participants = Array.from(roundParticipantsRef.current)
    // Exclude participants who never sent any score update to avoid zero-score artifacts
    const filtered = participants.filter((pid) => roundScoresRef.current[pid] != null)
    const base = filtered.map((pid) => {
      const name = (roundNamesRef.current[pid] || 'Player').trim()
      const score = roundScoresRef.current[pid] ?? 0
      const finishIdx = finishOrder.indexOf(pid)
      return { id: pid, name, score, finishIdx: finishIdx >= 0 ? finishIdx : 9999 }
    })
    base.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return a.finishIdx - b.finishIdx
    })
    // Compute local results purely for UI; server remains canonical source
    const resultsItems: Array<{ id: string; name: string; score: number; place: number }> = []
    let prevScore: number | null = null
    let prevPlace = 0
    for (let i = 0; i < base.length; i++) {
      const r = base[i]
      const place = prevScore != null && r.score === prevScore ? prevPlace : i + 1
      resultsItems.push({ id: r.id, name: r.name, score: r.score, place })
      prevScore = r.score
      prevPlace = place
    }
    setRoundResults({ items: resultsItems, total: filtered.length })
    setShowResults(true)
  }, [])

  const registerFinish = useCallback(
    (id: string) => {
      if (!roundActiveRef.current) return
      if (!roundParticipantsRef.current.has(id)) return
      const arr = roundFinishedRef.current
      if (arr.includes(id)) return
      arr.push(id)
      tryFinalizeRound()
    },
    [tryFinalizeRound],
  )

  // Mini preview canvas component for peer snapshots
  function Preview({ state, title }: { state: ReturnType<GameEngine['snapshot']>; title: string }) {
    const cRef = useRef<HTMLCanvasElement>(null)
    useEffect(() => {
      const canvas = cRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const grid = settings.grid
      const cell = Math.max(3, Math.floor(128 / grid))
      const size = grid * cell
      canvas.width = size
      canvas.height = size
      // Theme
      const styles = getComputedStyle(document.documentElement)
      const bg = styles.getPropertyValue('--bg').trim() || '#0b0f19'
      const snake = styles.getPropertyValue('--accent').trim() || '#22c55e'
      const apple = styles.getPropertyValue('--accent-2').trim() || '#ef4444'
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, size, size)
      ctx.fillStyle = apple
      for (const a of state.apples) ctx.fillRect(a.x * cell, a.y * cell, cell, cell)
      ctx.fillStyle = snake
      for (const p of state.snake) ctx.fillRect(p.x * cell, p.y * cell, cell, cell)
    }, [state])
    return (
      <div style={{ display: 'grid', gap: 4 }}>
        <canvas
          ref={cRef}
          style={{ width: 128, height: 128, borderRadius: 8, border: '1px solid var(--border)' }}
        />
        <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
          {title}
        </div>
      </div>
    )
  }

  // Initialize engine and renderer on mount or when settings/seed changes
  useEffect(() => {
    const canvas = canvasRef.current!
    const wrap = wrapRef.current!
    const engine = new GameEngine(settings, engineSeed)
    engineRef.current = engine
    /**
     * Re-apply the relay's apples to the NEW engine.
     *
     * This is why race looked empty. The relay sends `seed` then `apples`, back to back. The
     * seed sets state, so this effect — which rebuilds the engine — doesn't run until after
     * React re-renders, by which time the apples message has already been handled and applied
     * to the engine that is about to be discarded. A race engine spawns nothing of its own, so
     * the replacement came up with a bare board and stayed that way until someone ate an apple
     * that wasn't there.
     */
    if (settings.race && serverApplesRef.current.length) {
      engine.setApples(serverApplesRef.current)
    }
    // Take the starting cell the relay handed out, for tron OR solid bodies. Every engine
    // spawns on the middle square facing right — fine when boards are private, a pile-up the
    // moment snakes can hit each other, which is what "we started in the same direction" was.
    if ((settings.tron || settings.solidBodies) && tronStartRef.current) {
      const st = tronStartRef.current
      engine.loadSnapshot({
        snake: [{ x: st.x, y: st.y }],
        dir: st.dir,
        // Whatever is already on the board. This used to be an empty array, which threw away
        // the relay's apples set four lines above: race owns its apples remotely and the
        // engine spawns none of its own, so race + crash came up bare and STAYED bare —
        // no apple to reach means no eat message, and the relay only re-broadcasts the list
        // when somebody eats one. Classic + crash lost its locally-spawned apples the same way.
        apples: engine.snapshot().apples,
        alive: true,
        ticks: 0,
      })
    }
    // Fresh engine: clear any queued turns and sync current direction
    dirBufferRef.current = []
    try {
      const snap = engine.snapshot()
      currentDirRef.current = { ...snap.dir }
    } catch {
      currentDirRef.current = null
    }
    const renderer = new GameRenderer(canvas, settings.grid)
    rendererRef.current = renderer
    /* ⚠️ THE RETURN VALUE IS THE SIZE THE BOARD CAME OUT AS, and discarding it here left the
       slider's label lying on every first load. `boardPx` is only otherwise set by the effect
       on `viewSize`, which is declared ABOVE this one -- so on mount it runs before the
       renderer exists, finds `rendererRef.current` null and sets nothing, and the label falls
       back to `viewSize`. Measured in the built bundle on a fresh origin: the board was 360px
       and the label said "640px" until the slider was touched, which is the one reading its own
       comment promises ("show the truth when it's clamped"). */
    setBoardPx(renderer.resize(wrap, viewSizeRef.current))
    renderer.draw(engine.snapshot())
    // In multiplayer, keep gameplay paused on settings changes until a countdown starts
    if (mode === 'versus') setPaused(true)
    deathAnimatedRef.current = false
    /**
     * Attempt to restore a persisted paused state.
     *
     * Solo only. This is the "you wandered off mid-game, here it is again" convenience, and it
     * loads a whole board — snake position AND apples. Letting it fire in a room overwrote the
     * starting cell the relay had just handed out and replaced the round's apples with a solo
     * game's, on the first round after any paused solo run.
     */
    let restoredOk = false
    if (!restoredRef.current && mode !== 'versus') {
      try {
        const raw = localStorage.getItem(LS_PERSIST_KEY)
        if (raw) {
          const saved = JSON.parse(raw) as {
            settings: Settings
            snapshot: ReturnType<GameEngine['snapshot']>
            applesEaten: number
            score: number
          }
          // Only restore if grid matches current settings and snapshot is alive
          if (saved.settings?.grid === settings.grid && saved.snapshot?.alive) {
            engineRef.current.loadSnapshot(saved.snapshot)
            const snap = engineRef.current.snapshot()
            rendererRef.current.draw(snap)
            setAlive(snap.alive)
            setApplesEaten(Math.max(0, saved.applesEaten || 0))
            setScore(Math.max(0, saved.score || 0))
            setPaused(true)
            restoredOk = true
          }
        }
      } catch {
        /* ignore */
      } finally {
        restoredRef.current = true
        try {
          localStorage.removeItem(LS_PERSIST_KEY)
        } catch {
          /* ignore */
        }
      }
    }
    const rect = wrap.getBoundingClientRect()
    lastWrapSizeRef.current = { w: Math.round(rect.width), h: Math.round(rect.height) }
    startRef.current = null
    if (!restoredOk) {
      setAlive(true)
      setScore(0)
      setApplesEaten(0)
    }

    const onResize = () => {
      // Avoid tiny mobile UI chrome show/hide jitter causing canvas resize
      const r = wrap.getBoundingClientRect()
      const w = Math.round(r.width)
      const h = Math.round(r.height)
      const last = lastWrapSizeRef.current
      if (!last || Math.abs(w - last.w) > 12 || Math.abs(h - last.h) > 12) {
        renderer.resize(wrap, viewSizeRef.current)
        lastWrapSizeRef.current = { w, h }
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [settings, engineSeed, mode])
  // Persist paused state when navigating away or unmounting
  useEffect(() => {
    const saveState = () => {
      // Nothing from a room is worth keeping: the round belongs to the relay, and restoring it
      // into a solo game later would drop a race snake onto a private board.
      if (mode === 'versus') return
      const snap = engineRef.current?.snapshot()
      if (!snap || !snap.alive) return
      try {
        localStorage.setItem(
          LS_PERSIST_KEY,
          JSON.stringify({ settings, snapshot: snap, applesEaten, score }),
        )
      } catch {
        /* ignore */
      }
    }
    const onVis = () => {
      if (document.visibilityState === 'hidden') saveState()
    }
    window.addEventListener('pagehide', saveState)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      saveState()
      window.removeEventListener('pagehide', saveState)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [settings, applesEaten, score, mode])

  // Persist player name when changed (user edits); announce to room if connected
  useEffect(() => {
    try {
      if (playerName && playerName.trim()) {
        localStorage.setItem(LS_PLAYER_NAME_KEY, playerName.trim())
        if (conn === 'connected') netRef.current?.send({ type: 'name', name: playerName.trim() })
        // reflect in local players map for self
        setPlayers((map) => {
          if (!myId) return map
          const cur = map[myId] || {}
          return { ...map, [myId]: { ...cur, name: playerName.trim() } }
        })
      }
    } catch {
      /* ignore */
    }
  }, [playerName, conn, myId])

  // Fullscreen controls removed for now per feedback

  // Focus canvas on mount when requested; inform parent that controls are captured
  useEffect(() => {
    if (autoFocus) {
      canvasRef.current?.focus?.()
      capturedRef.current = true
      onControlChange?.(true)
      return () => {
        capturedRef.current = false
        onControlChange?.(false)
      }
    }
    return
  }, [autoFocus, onControlChange])

  // Detect coarse pointer (mobile/tablet); no joystick overlay
  useEffect(() => {
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
        isCoarseRef.current = true
      }
    } catch {
      /* noop */
    }
  }, [])

  // Keep refs in sync with latest values
  useEffect(() => {
    playerNameRef.current = playerName
  }, [playerName])
  useEffect(() => {
    scoreRef.current = score
  }, [score])
  useEffect(() => {
    let live = true
    void fetchFriendNames().then((m) => {
      if (live) setFriendNames(m)
    })
    return () => {
      live = false
    }
  }, [])

  // your best + rank for the shown period, so being 40th still tells you something
  useEffect(() => {
    let live = true
    void fetchMyBestAndRank((playerName || '').trim(), period, board).then((r) => {
      if (live) setMyStanding(r)
    })
    return () => {
      live = false
    }
  }, [playerName, period, leaders, board])

  // load my own runs whenever that view is open (or the name changes under it)
  useEffect(() => {
    if (!showMine) return
    let live = true
    void fetchMyScores((playerName || '').trim(), 200, board).then((rows) => {
      if (live) setMyScores(rows)
    })
    void fetchMyTrophies((playerName || '').trim(), board).then((t) => {
      if (live) setMyTrophies(t)
    })
    return () => {
      live = false
    }
  }, [showMine, playerName, board])

  useEffect(() => {
    periodRef.current = period
  }, [period])
  useEffect(() => {
    playersRef.current = players
  }, [players])
  useEffect(() => {
    hostIdRef.current = hostId
  }, [hostId])
  useEffect(() => {
    myIdRef.current = myId
  }, [myId])
  useEffect(() => {
    applesEatenRef.current = applesEaten
  }, [applesEaten])

  // If still using auto-generated name and Supabase is available,
  // update default to a sequential Player{maxId+1}
  useEffect(() => {
    ;(async () => {
      try {
        if (nameSourceRef.current === 'custom') return
        const nextNum = await getNextPlayerIdNumber()
        // Only update if current name is empty or still an auto placeholder, and only when the
        // read answered: null (a failed read) keeps the name and the stored copy as they are,
        // and the next mount asks again. See playerId.ts for the Player1 it used to hand out.
        const proposed = autoPlayerName(playerNameRef.current, nameSourceRef.current, nextNum)
        if (!proposed) return
        setPlayerName(proposed)
        try {
          localStorage.setItem(LS_PLAYER_NAME_KEY, proposed)
          localStorage.setItem(LS_PLAYER_NAME_SOURCE_KEY, 'auto')
        } catch {
          /* ignore */
        }
      } catch {
        /* ignore */
      }
    })()
  }, [])

  // Game loop with session-epoch guard
  useEffect(() => {
    let timer: number | null = null
    const epoch = sessionEpochRef.current
    const loop = () => {
      if (epoch !== sessionEpochRef.current) return
      const engine = engineRef.current!
      // Apply at most one buffered direction per tick for smoother, queued turns.
      const buf = dirBufferRef.current
      if (buf.length > 0) {
        const nextDir = buf.shift()!
        try {
          engine.setDirection(nextDir)
        } catch {
          /* ignore */
        }
      }
      const { state, events } = engine.tick()
      // Track the effective direction after this tick for future buffering decisions
      try {
        currentDirRef.current = { ...state.dir }
      } catch {
        currentDirRef.current = null
      }
      rendererRef.current!.draw(state)
      let ateThisTick = 0
      let diedThisTick = false
      /**
       * Hunger drains per tick rather than on a wall-clock timer, so it stays in step with the
       * game even when the tab is throttled or the speed setting changes mid-round. Eating
       * refills it — that's the whole loop: the apple you wanted anyway is also the thing
       * keeping you alive.
       */
      if (settings.hunger && state.alive) {
        const ate = events.some((e) => e.type === 'eat')
        const next = ate
          ? 1
          : Math.max(0, hungerRef.current - drainFor(lastTickMsRef.current, settings.hungerSeconds))
        hungerRef.current = next
        const st = stageFor(next)
        setHunger((prev) =>
          prev.stage === st.stage && Math.abs(prev.level - next) < 0.02 ? prev : st,
        )
        // Empty: start shedding. Losing your tail is a real cost that still leaves you playing,
        // which is the point — starving should hurt before it kills.
        if (st.losingTail && !ate) {
          engineRef.current?.shrink(1)
          /**
           * Starving to death has to LOOK like any other death.
           *
           * shrink() sets alive = false when the last segment goes, but it emits no event — and
           * the whole round-end path hangs off a 'die' event: it is what sends `over`, registers
           * the finish and lets the relay finalize. Without it a starved player was quietly dead
           * while the room still waited on them, so rounds never restarted. That is the "rounds
           * aren't resetting, I think because of hungry" report.
           */
          const after = engineRef.current?.snapshot()
          if (after && !after.alive) {
            events.push({ type: 'die', at: after.snake[0] ?? { x: 0, y: 0 } })
          }
        }
      }
      // Every move is a claim when anything shared can be in the way — a tron trail, or another
      // player's body. The relay decides; this goes out the moment the head lands rather than
      // waiting for the eat/die events below.
      if ((settings.tron || settings.solidBodies) && state.alive && !tronCrashedRef.current) {
        const head = state.snake[0]
        if (head) {
          try {
            netRef.current?.send({ type: 'claim', x: head.x, y: head.y })
          } catch {
            /* noop */
          }
        }
      }
      for (const ev of events) {
        if (ev.type === 'eat') {
          if (settings.race) {
            // Race: touching an apple is a CLAIM, not a score. The relay decides whether it was
            // ours; the local count and the snake's length both wait for its answer, so a lost
            // photo-finish can't leave us longer or higher-scoring than we earned.
            netRef.current?.send({ type: 'eat', x: ev.at.x, y: ev.at.y })
          } else {
            ateThisTick += 1
            setApplesEaten((n) => n + 1)
          }
        } else if (ev.type === 'die') {
          diedThisTick = true
        }
      }
      if (diedThisTick) {
        // Clear any queued turns when the player dies
        dirBufferRef.current = []
        currentDirRef.current = null
        setAlive(false)
        try {
          localStorage.removeItem(LS_PERSIST_KEY)
        } catch {
          /* ignore */
        }
        // Compute final score even if the snake died in the same tick as an eat
        const finalScore = scoreFormula(applesEaten + ateThisTick)
        setScore(finalScore)
        if (mode === 'versus' && myId) {
          roundScoresRef.current[myId] = finalScore
        }
        // Versus: notify peers with final score, then mark local finish
        if (mode === 'versus' && myId) {
          try {
            netRef.current?.send({ type: 'over', reason: 'die', score: finalScore })
          } catch {
            /* noop */
          }
          registerFinish(myId)
        }
      }
      /**
       * `state` is the snapshot tick() returned, taken BEFORE hunger had its turn. Starving to
       * death happens after that, so this said "still alive" and scheduled another tick — the
       * run carried on with a dead engine, and the round sat there never ending or resetting.
       * Ask the engine what it thinks NOW, not what it thought a few lines ago.
       */
      const stillAlive = state.alive && engineRef.current?.snapshot().alive !== false
      if (stillAlive) {
        if (startRef.current == null) startRef.current = performance.now()
        const nextScore = scoreFormula(applesEaten + ateThisTick)
        setScore(nextScore)
        // Track our own score for results
        if (mode === 'versus' && myId) {
          roundScoresRef.current[myId] = nextScore
        }
        if (
          mode === 'versus' &&
          netRef.current &&
          roundActiveRef.current &&
          !restartInFlightRef.current
        ) {
          try {
            netRef.current.send({ type: 'tick', n: state.ticks, score: nextScore })
            // one body per tick, so other players' snakes advance a cell at a time exactly as
            // yours does, instead of teleporting between timer beats
            sendPreviewRef.current()
          } catch {
            /* noop */
          }
        }
        // Race paces off the leader so nobody outruns the field; everywhere else your own
        // score is the right dial.
        const pace = settings.race ? racePaceRef.current : applesEaten
        // Starving speeds you UP. It reads as a punishment because it takes control away — the
        // board stops being something you can plan around.
        const sp = Math.round(
          speedFor(pace, settings.speedMs) *
            (settings.hunger
              ? hungerRef.current <= 0.5
                ? stageFor(hungerRef.current).speedScale
                : 1
              : 1),
        )
        lastTickMsRef.current = sp
        // A decided race stops here. The snake is still alive and steerable right up to this
        // point, so the last moment of the round plays out normally rather than freezing.
        if (!raceOverRef.current && !tronCrashedRef.current) {
          timer = window.setTimeout(() => {
            if (epoch === sessionEpochRef.current) loop()
          }, sp)
        }
      } else {
        const token = ++deathAnimTokenRef.current
        const modeAtDeath = mode
        if (epoch === sessionEpochRef.current) {
          if (!deathAnimatedRef.current) {
            deathAnimatedRef.current = true
          }
          rendererRef
            .current!.animateDeath(state)
            .then(() => {
              if (
                deathAnimTokenRef.current === token &&
                mode === modeAtDeath &&
                epoch === sessionEpochRef.current
              ) {
                if (modeAtDeath === 'solo') {
                  // Auto-submit solo score to leaderboard if possible
                  const nm = (playerNameRef.current || '').trim() || 'Player'
                  const sc = scoreRef.current
                  // Came here from someone's profile to beat their best — did you?
                  const bt = beatTargetRef.current
                  if (bt && sc > bt.score) {
                    setBeatWon({ mine: sc, theirs: bt.score, who: bt.who })
                    beatTargetRef.current = null // one celebration per challenge, not per run
                  }
                  if (sc > 0) {
                    if (nameSourceRef.current === 'auto') {
                      // never picked a name — offer one before the score is filed
                      setPendingName('')
                      setPendingScore(sc)
                    } else {
                      void saveScoreAs(nm, sc)
                    }
                  }
                }
              }
            })
            .catch(() => {
              /* ignore */
            })
        }
      }
    }
    if (!paused) timer = window.setTimeout(loop, 0)
    return () => {
      if (timer) window.clearTimeout(timer)
    }
    /* `saveScoreAs` is a useCallback with an empty dep list, so naming it here cannot restart
       the loop -- which is the only reason it is safe to name. An effect that owns a timer and
       depends on something rebuilt every render tears the timer down and rebuilds it every
       render, which is the shape CLAUDE.md §7 warns about. */
  }, [settings, applesEaten, paused, mode, myId, registerFinish, isHost, playerName, saveScoreAs])

  // Redraw when theme attributes change (so paused frames still update colors)
  useEffect(() => {
    const el = document.documentElement
    const obs = new MutationObserver(() => {
      const snap = engineRef.current?.snapshot()
      if (snap) rendererRef.current?.draw(snap)
    })
    // `style` as well as `data-theme`: a custom palette is written as inline custom properties
    // on <html> and doesn't change the theme name, so watching the attribute alone left the
    // board painted in the previous palette's colours until something else forced a redraw.
    obs.observe(el, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] })
    return () => obs.disconnect()
  }, [])

  // Controls
  useEffect(() => {
    // Basic swipe: track pointer movement on the focused canvas and choose cardinal based on angle
    const canvas = canvasRef.current
    if (!canvas) return
    let tracking = false
    let ox = 0
    let oy = 0
    const onDown = (e: PointerEvent) => {
      // prevent site-level swipe/scroll gestures while interacting with the game
      e.preventDefault()
      tracking = true
      ox = e.clientX
      oy = e.clientY
      userInitiatedFocusRef.current = true
      try {
        ;(e.target as Element).setPointerCapture(e.pointerId)
      } catch {
        /* noop */
      }
    }
    const onMove = (e: PointerEvent) => {
      // prevent site-level swipe/scroll gestures while interacting with the game
      e.preventDefault()
      if (!tracking || paused) return
      const dx = e.clientX - ox
      const dy = e.clientY - oy
      const dead = 16
      if (Math.hypot(dx, dy) < dead) return
      const angle = Math.atan2(dy, dx)
      const pi = Math.PI
      const eng = engineRef.current
      if (!eng) return
      const next: Point =
        angle > -pi * 0.25 && angle <= pi * 0.25
          ? { x: 1, y: 0 }
          : angle > pi * 0.25 && angle <= pi * 0.75
            ? { x: 0, y: 1 }
            : angle > -pi * 0.75 && angle <= -pi * 0.25
              ? { x: 0, y: -1 }
              : { x: -1, y: 0 }
      const buf = dirBufferRef.current
      const baseDir = currentDirRef.current || eng.snapshot().dir
      const last = buf.length > 0 ? buf[buf.length - 1] : baseDir
      // Ignore duplicate or immediate reverse directions relative to last enqueued/current
      if (next.x === last.x && next.y === last.y) return
      if (next.x === -last.x && next.y === -last.y) return
      if (buf.length >= MAX_DIR_BUFFER) return
      buf.push(next)
      tracking = false
    }
    const onUp = (e: PointerEvent) => {
      tracking = false
      try {
        ;(e.target as Element).releasePointerCapture(e.pointerId)
      } catch {
        /* noop */
      }
    }
    const onKey = (e: KeyboardEvent) => {
      const key = e.key
      /**
       * Enter jumps to the chat box — the muscle memory from every game chat there has ever
       * been: Enter, type, Enter, back to playing. Sending is handled on the input itself.
       *
       * Guarded on the active element so pressing Enter while already typing (here, or in the
       * room name, or anywhere else on the page) doesn't get hijacked. Nothing else is needed
       * to stop typing from steering the snake: the movement keys below all bail out unless the
       * canvas holds capture, and focusing the chat box blurs it.
       */
      if (key === 'Enter') {
        const el = document.activeElement
        const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        if (!typing && chatInputRef.current) {
          e.preventDefault()
          chatInputRef.current.focus()
        }
        return
      }
      // Esc releases capture (blur canvas) so site navigation keys work again
      if (key === 'Escape') {
        if (capturedRef.current) {
          e.preventDefault()
          canvasRef.current?.blur()
          capturedRef.current = false
          onControlChange?.(false)
        }
        return
      }
      const isArrow =
        key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight'
      const isWASD =
        key === 'w' ||
        key === 'W' ||
        key === 'a' ||
        key === 'A' ||
        key === 's' ||
        key === 'S' ||
        key === 'd' ||
        key === 'D'
      const isSpace = key === ' '
      if (!(isArrow || isWASD || isSpace)) return
      // Only handle keys when game has focus/captured
      if (!capturedRef.current) return
      e.preventDefault()
      if (isSpace) {
        // No manual pause/play in versus mode
        if (mode === 'versus') return
        if (!alive) doRestart()
        else setPaused((p) => !p)
        return
      }
      if (paused) return
      const eng = engineRef.current
      if (!eng) return
      let next: Point | null = null
      if (key === 'ArrowUp' || key === 'w' || key === 'W') next = { x: 0, y: -1 }
      if (key === 'ArrowDown' || key === 's' || key === 'S') next = { x: 0, y: 1 }
      if (key === 'ArrowLeft' || key === 'a' || key === 'A') next = { x: -1, y: 0 }
      if (key === 'ArrowRight' || key === 'd' || key === 'D') next = { x: 1, y: 0 }
      if (!next) return
      const buf = dirBufferRef.current
      const baseDir = currentDirRef.current || eng.snapshot().dir
      const last = buf.length > 0 ? buf[buf.length - 1] : baseDir
      if (next.x === last.x && next.y === last.y) return
      if (next.x === -last.x && next.y === -last.y) return
      if (buf.length >= MAX_DIR_BUFFER) return
      buf.push(next)
      if (mode === 'versus' && netRef.current) {
        const k = key
        const norm: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' =
          k === 'ArrowUp' || k === 'w' || k === 'W'
            ? 'ArrowUp'
            : k === 'ArrowDown' || k === 's' || k === 'S'
              ? 'ArrowDown'
              : k === 'ArrowLeft' || k === 'a' || k === 'A'
                ? 'ArrowLeft'
                : 'ArrowRight'
        netRef.current.send({ type: 'input', key: norm })
      }
    }
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKey)
    return () => {
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKey)
    }
  }, [alive, mode, paused, onControlChange])

  // Leaderboard: fetch on period change and subscribe to realtime updates
  useEffect(() => {
    let disposed = false
    const refresh = () =>
      fetchLeaderboard(period, 15, board)
        .then((d) => {
          if (!disposed) setLeaders(d)
        })
        .catch(() => {
          if (!disposed) setLeaders([])
        })
    refresh()
    const unsub = subscribeToLeaderboard(refresh)
    let poll: number | null = null
    if (!unsub) poll = window.setInterval(refresh, 15000)
    return () => {
      disposed = true
      if (unsub) unsub()
      if (poll) window.clearInterval(poll)
    }
  }, [period, board])

  // Versus wiring
  const connectVs = useCallback(
    (roomOverride?: string, create?: boolean) => {
      if (!wsUrl) return
      // Initial assumption of host if creating; real host assignment comes via 'host' message
      // (isHost derived from hostId === myId)
      setJoining(true)
      let gotWelcome = false
      let createAttempts = 0
      const net = new NetClient(wsUrl, {
        onOpen: () => {
          setConn('connected')
          setJoining(false)
          // reset local state for new session
          setPlayers({})
          setPreviews({})
          try {
            seenPlayerIdsRef.current.clear()
          } catch {
            /* noop */
          }
          // broadcast current meta on connect
          try {
            net.send({ type: 'roommeta', name: roomName || undefined })
          } catch {
            /* noop */
          }
          try {
            if (playerName?.trim()) net.send({ type: 'name', name: playerName.trim() })
          } catch {
            /* noop */
          }
          // Announce current spectate state on connect
          try {
            if (spectate) net.send({ type: 'spectate', on: true })
          } catch {
            /* noop */
          }
        },
        onClose: () => {
          // If a round was active or gameplay was underway, salvage by switching to solo without reset
          if (mode === 'versus' && (roundActiveRef.current || (!paused && alive))) {
            preserveSoloSwitchRef.current = true
            setMode('solo')
            setToast('Lobby offline — continuing solo')
            if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
            toastTimerRef.current = window.setTimeout(
              () => setToast(null),
              2000,
            ) as unknown as number
          }
          // If hosting and the socket closed before welcome, try a few quick silent retries
          if (create && !gotWelcome && createAttempts < 3) {
            createAttempts += 1
            const delay = 400 * createAttempts
            window.setTimeout(() => {
              setConn('connecting')
              net.connect(roomOverride ?? room, { create, settings: settingsRef.current })
            }, delay)
            return
          }
          setConn('disconnected')
          setJoining(false)
          joinedRef.current = false
          setReady(false)
          setPlayers({})
          setPreviews({})
          try {
            seenPlayerIdsRef.current.clear()
          } catch {
            /* noop */
          }
        },
        onError: () => {
          // Similar salvage on error
          if (mode === 'versus' && (roundActiveRef.current || (!paused && alive))) {
            preserveSoloSwitchRef.current = true
            setMode('solo')
            setToast('Connection lost — continuing solo')
            if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
            toastTimerRef.current = window.setTimeout(
              () => setToast(null),
              2000,
            ) as unknown as number
          }
          setConn('disconnected')
          setJoining(false)
          joinedRef.current = false
        },
        onMessage: (msg) => {
          if (msg.type === 'welcome') {
            // Room-entry boundary: hard reset all room-scoped state so each lobby
            // join starts from a clean slate, avoiding stale players/previews
            // and cross-room leakage.
            roundActiveRef.current = false
            roundParticipantsRef.current = new Set()
            roundFinishedRef.current = []
            roundNamesRef.current = {}
            roundScoresRef.current = {}
            lastSeenRef.current = {}
            seedRoundIdRef.current = null
            lastResultsRoundIdRef.current = null
            seedCountdownRef.current = false
            restartInFlightRef.current = false
            joinedRef.current = false
            countdownLockRef.current = 0
            // Clear lobby-facing React state
            setPlayers({})
            setPreviews({})
            setReady(false)
            setCountdown(null)
            setCountdownEndAt(null)
            setShowResults(false)
            setRoundResults(null)
            setPresence(1)
            setHostId(null)
            // Reset identity tracking before applying the new id
            myIdRef.current = null
            setMyId(null)
            try {
              seenPlayerIdsRef.current.clear()
            } catch {
              /* noop */
            }
            joinedAtRef.current = null
            gotWelcome = true
            joinedRef.current = true
            setMyId(msg.id)
            joinedAtRef.current = Date.now()
            // Move into lobby on successful welcome (covers Join flow)
            setMultiStep('lobby')
            setJoinError(null)
            // Clear any pending deep-link retries on success
            if (deepRetryTimerRef.current) {
              window.clearTimeout(deepRetryTimerRef.current)
              deepRetryTimerRef.current = null
            }
            deepRetryAttemptsRef.current = 0
            let selfName = playerName?.trim() || 'Player'
            // Do not override an existing auto/custom name with visitor numbering.
            // Only apply visitor numbering if no name is set at all.
            if ((selfName || '').trim() === '' && msg.visitor != null) {
              selfName = `Player${msg.visitor}`
              setPlayerName(selfName)
              try {
                localStorage.setItem(LS_PLAYER_NAME_KEY, selfName)
                localStorage.setItem(LS_PLAYER_NAME_SOURCE_KEY, 'auto')
              } catch {
                /* ignore */
              }
              try {
                netRef.current?.send({ type: 'name', name: selfName })
              } catch {
                /* noop */
              }
            }
            // add self to players map with current or updated name
            // add self; guard against duplicate insert if welcome issued twice
            setPlayers((map) => {
              if (seenPlayerIdsRef.current.has(msg.id)) return map
              seenPlayerIdsRef.current.add(msg.id)
              return { ...map, [msg.id]: { name: selfName, ready: false } }
            })
            // Re-announce spectate state to ensure room sync
            try {
              if (spectate) netRef.current?.send({ type: 'spectate', on: true })
            } catch {
              /* noop */
            }
            return
          }
          if (msg.type === 'error') {
            // Room not found or other server-side error
            setJoining(false)
            // if we were trying to join, return to Join step
            setMultiStep('join')
            setJoinError(msg.message || msg.code || 'Unable to join room')
            // ensure we disconnect this temp session
            try {
              netRef.current?.disconnect()
            } catch {
              /* noop */
            }
            setConn('disconnected')
            // If deep-linking to a room, do a few silent retries in case host is still connecting
            try {
              const h = window.location.hash || ''
              if (/room=/.test(h)) {
                const target = room
                if (deepRetryTimerRef.current) {
                  window.clearTimeout(deepRetryTimerRef.current)
                  deepRetryTimerRef.current = null
                }
                if (deepRetryAttemptsRef.current < 3 && conn === 'disconnected' && target) {
                  const attempt = deepRetryAttemptsRef.current + 1
                  deepRetryAttemptsRef.current = attempt
                  const delay = 1000 * attempt
                  deepRetryTimerRef.current = window.setTimeout(() => {
                    // ensure we're still aiming for the same room and still disconnected
                    if (conn === 'disconnected' && room === target) connectVs(target)
                  }, delay) as unknown as number
                }
              }
            } catch {
              /* noop */
            }
            return
          }
          if (msg.type === 'seed') {
            // New seed format: { type:'seed', roundId, seedData:{ seed, settings } }
            setEngineSeed(msg.seedData.seed)
            setSettings(msg.seedData.settings)
            seedRoundIdRef.current = msg.roundId
            // A new round starts everyone back at zero, so the confirmed-score baseline has to
            // reset with it. Leaving it at last round's total would make the first few apples of
            // the next round look like a score that had gone DOWN, and growth would never apply.
            raceMineRef.current = 0
            racePaceRef.current = 0
            hungerRef.current = 1
            setHunger(stageFor(1))
            // Apples ride inside the seed now, so the round and its board arrive together and
            // there is no window where the engine exists but the fruit does not.
            serverApplesRef.current = Array.isArray(msg.seedData.apples) ? msg.seedData.apples : []
            tronStartRef.current = msg.seedData.starts?.[myIdRef.current ?? ''] ?? null
            raceOverRef.current = false
            tronCrashedRef.current = false
            trailRef.current = new Set()
            rendererRef.current?.setTrail(trailRef.current)
            setTronWinner(null)
            setApplesEaten(0)
            setRaceScores([])
            setRaceWinner(null)
            // New round seed: clear any buffered turns so the next round starts clean
            dirBufferRef.current = []
            currentDirRef.current = null
            try {
              const env = (import.meta as unknown as { env?: Record<string, string> }).env || {}
              if (env && (env.DEV || env.VITE_DEV)) {
                // Dev-only visibility into round/seed

                console.info('[vs] SEED RECEIVED', {
                  roundId: msg.roundId,
                  seed: msg.seedData.seed,
                  settings: msg.seedData.settings,
                })
              }
            } catch {
              /* ignore */
            }
            // Kick off round start countdown when a new seed arrives
            setCountdown(3)
            setCountdownEndAt(Date.now() + 3000)
            // Ensure gameplay is paused until countdown completes
            setPaused(true)
            seedCountdownRef.current = true
            // Clear previous round UI state
            setShowResults(false)
            setRoundResults(null)
            roundScoresRef.current = {}
            // Clear previews to avoid stale tiles at start of a new round
            setPreviews({})
            // New round seed received; clear any pending restart latch
            restartInFlightRef.current = false
          } else if (msg.type === 'restart-ack') {
            try {
              const env = (import.meta as unknown as { env?: Record<string, string> }).env || {}
              if (env && (env.DEV || env.VITE_DEV)) {
                // TEMP DEBUG: log restart acknowledgements from server

                console.log('[vs] RESTART-ACK RECEIVED', {
                  roundId: msg.roundId,
                })
              }
            } catch {
              /* ignore */
            }
          } else if (msg.type === 'presence') {
            const newCount = Math.max(1, msg.count || 1)
            const prevCount = prevPresenceRef.current || 1
            prevPresenceRef.current = newCount
            setPresence(newCount)
            // Only consider pruning silent peers if total presence actually dropped
            if (roundActiveRef.current && newCount < prevCount) {
              const nowTs = Date.now()
              const doneSet = new Set(roundFinishedRef.current)
              let touched = false
              for (const pid of Array.from(roundParticipantsRef.current)) {
                if (pid === myId) continue
                const last = lastSeenRef.current[pid] || 0
                if (nowTs - last > 5000 && !doneSet.has(pid)) {
                  roundParticipantsRef.current.delete(pid)
                  touched = true
                }
              }
              if (touched) tryFinalizeRound()
            }
          } else if (msg.type === 'ready') {
            // Mark peer ready in players map (server doesn't echo to sender)
            if (msg.from && (!myId || msg.from !== myId)) {
              const fromId = msg.from
              lastSeenRef.current[fromId] = Date.now()
              setPlayers((map) => {
                const cur = map[fromId] || {}
                // Trust explicit ready intent; do not gate on stale spectate flag
                return { ...map, [fromId]: { ...cur, ready: true } }
              })
            }
          } else if (msg.type === 'spectate') {
            if (msg.from) {
              const fromId = msg.from
              lastSeenRef.current[fromId] = Date.now()
              setPlayers((map) => {
                const cur = map[fromId] || {}
                const turningOn = !!msg.on
                // Only force ready=false when entering spectate; preserve ready when exiting
                return {
                  ...map,
                  [fromId]: { ...cur, spectate: turningOn, ready: turningOn ? false : cur.ready },
                }
              })
            }
          } else if (msg.type === 'over') {
            if (msg.from) {
              const fromId = msg.from as string
              lastSeenRef.current[fromId] = Date.now()
              // Keep previews visible to avoid flicker; they'll be cleared on next round seed
              // remove player on quit, else just clear ready
              // If the final score was provided, record it
              if (typeof msg.score === 'number') {
                const sc = Number(msg.score)
                if (Number.isFinite(sc)) roundScoresRef.current[fromId] = sc
              }
              setPlayers((map) => {
                const next = { ...map }
                if (msg.reason === 'quit') delete next[fromId]
                else if (next[fromId]) next[fromId] = { ...next[fromId], ready: false }
                return next
              })
              // Track finishing order for round placements
              registerFinish(fromId)
            }
          } else if (msg.type === 'preview') {
            // Ignore our own preview
            if (msg.from && myId && msg.from === myId) return
            const from = msg.from || 'peer'
            if (msg.from) lastSeenRef.current[msg.from] = Date.now()
            setPreviews((map) => ({
              ...map,
              [from]: { state: msg.state, score: msg.score, name: msg.name },
            }))
            // Track latest scores for round results
            if (msg.from) {
              roundScoresRef.current[msg.from] = msg.score ?? roundScoresRef.current[msg.from] ?? 0
            }
            if (msg.from) {
              const fromId = msg.from
              const msgAny = msg as unknown as { spectate?: boolean }
              setPlayers((map) => {
                const cur = map[fromId] || {}
                const next: typeof cur = {
                  ...cur,
                  name: msg.name || cur.name,
                }
                if (typeof msgAny.spectate !== 'undefined') {
                  next.spectate = !!msgAny.spectate
                  if (next.spectate) next.ready = false
                }
                return { ...map, [fromId]: next }
              })
            }
          } else if (msg.type === 'tick') {
            // Track peer scores even if a preview hasn't arrived yet
            if (msg.from && myId && msg.from !== myId) {
              lastSeenRef.current[msg.from] = Date.now()
              const sc = Number(msg.score ?? 0)
              if (Number.isFinite(sc)) {
                roundScoresRef.current[msg.from] = sc
              }
            }
          } else if (msg.type === 'name') {
            if (msg.from) {
              lastSeenRef.current[msg.from] = Date.now()
              const fromId = msg.from
              setPlayers((map) => ({
                ...map,
                [fromId]: { ...(map[fromId] || {}), name: msg.name },
              }))
              // reflect in preview tiles too (only if a preview exists already)
              setPreviews((map) => {
                if (!map[fromId]) return map
                return { ...map, [fromId]: { ...map[fromId], name: msg.name } }
              })
            }
          } else if (msg.type === 'trail') {
            // One cell at a time. The whole trail would grow with the round — the thing that
            // makes a long game get heavier the longer it lasts.
            trailRef.current.add(msg.x + ',' + msg.y)
            rendererRef.current?.setTrail(trailRef.current)
          } else if (msg.type === 'crash') {
            /**
             * The relay says the cell was taken. This is the one death the client does NOT
             * decide for itself: in tron the trails are shared, so only the owner of that state
             * can say whether you made it.
             */
            if (!tronCrashedRef.current) {
              tronCrashedRef.current = true
              setAlive(false)
              const finalScore = scoreFormula(applesEatenRef.current)
              setScore(finalScore)
              if (myIdRef.current) {
                roundScoresRef.current[myIdRef.current] = finalScore
                try {
                  netRef.current?.send({ type: 'over', reason: 'die', score: finalScore })
                } catch {
                  /* noop */
                }
                registerFinish(myIdRef.current)
              }
            }
          } else if (msg.type === 'tron') {
            if (msg.over) setTronWinner(msg.winner ?? null)
          } else if (msg.type === 'apples') {
            // The relay's list is the board. Ours isn't a copy to reconcile — it's replaced.
            if (Array.isArray(msg.apples)) {
              serverApplesRef.current = msg.apples
              engineRef.current?.setApples(msg.apples)
              const snap = engineRef.current?.snapshot()
              if (snap) rendererRef.current?.draw(snap)
            }
          } else if (msg.type === 'race') {
            const rows = msg.scores || []
            setRaceScores(rows)
            setRaceWinner(msg.winner ?? null)
            /**
             * Growth is driven by the authoritative score, not by touching an apple. The
             * DIFFERENCE is what's applied, so a dropped broadcast self-corrects: the next one
             * simply owes two. This is what keeps the snake's length and the scoreboard from
             * ever disagreeing.
             */
            const mine = rows.find((r) => r.id === myIdRef.current)?.score ?? 0
            const delta = mine - raceMineRef.current
            if (delta > 0) engineRef.current?.grow(delta)
            raceMineRef.current = mine
            /**
             * The authoritative score IS your score — it has to reach everything, not just the
             * new panel. `applesEaten` feeds the counter above the board, the score formula and
             * the speed ramp, and updating it only on a win meant the counter sat at zero all
             * round and then everyone lurched to full speed the instant somebody won, because
             * speedFor() saw the number jump from 0 to the target in one go.
             */
            racePaceRef.current = rows.reduce((hi, r) => Math.max(hi, r.score), 0)
            setApplesEaten(mine)
            if (msg.winner && !raceOverRef.current) {
              /**
               * Someone won: the round is over for everybody, including whoever is still alive
               * and circling. Without this the relay simply stopped awarding points, so play
               * continued with apples that could never be scored — moving, but pointless.
               *
               * Reported as a finish rather than a death, with the authoritative score, so the
               * round results match the race instead of a local count that raced its own way.
               */
              raceOverRef.current = true
              const finalScore = scoreFormula(mine)
              setScore(finalScore)
              if (myIdRef.current) {
                roundScoresRef.current[myIdRef.current] = finalScore
                try {
                  netRef.current?.send({ type: 'over', reason: 'quit', score: finalScore })
                } catch {
                  /* noop */
                }
                registerFinish(myIdRef.current)
              }
              setAlive(false)
            }
          } else if (msg.type === 'chat') {
            // The relay excludes the sender, so everything arriving here is someone else's.
            // Name comes off the message, not out of `players` — reading component state from
            // inside this long-lived socket handler is how you get a stale closure showing the
            // wrong person's name.
            if (msg.text) pushChat(msg.name || 'Someone', msg.text, false)
          } else if (msg.type === 'rooms') {
            setRooms(msg.items || [])
          } else if (msg.type === 'settings') {
            if (msg.settings) {
              setSettings(msg.settings)
              lastSettingsChangeRef.current = Date.now()
            }
          } else if (msg.type === 'results') {
            // Host broadcast of final round results
            try {
              const env = (import.meta as unknown as { env?: Record<string, string> }).env || {}
              if (env && (env.DEV || env.VITE_DEV)) {
                console.info('[vs] RESULTS RECEIVED', {
                  roundId: msg.roundId,
                  awarded: msg.awarded,
                  total: msg.total,
                  items: msg.items,
                })
              }
            } catch {
              /* ignore */
            }
            if (msg && Array.isArray(msg.items) && typeof msg.total === 'number') {
              // Only accept the first results payload for the current round
              if (!msg.roundId) return
              const curRoundId = seedRoundIdRef.current
              if (curRoundId && msg.roundId !== curRoundId) return
              if (lastResultsRoundIdRef.current === msg.roundId) return
              lastResultsRoundIdRef.current = msg.roundId
              try {
                const items = msg.items as Array<{
                  id: string
                  name: string
                  score: number
                  place: number
                  credited?: boolean
                }>
                setRoundResults({
                  items,
                  total: msg.total as number,
                  awarded: msg.awarded,
                  awardedReason: msg.awardedReason,
                })
                setShowResults(true)
                // Round is finished from the UI perspective
                roundActiveRef.current = false
                setDebugInfo((d) => ({ ...d, lastFinalizeReason: 'normal' as const }))
                // Ensure everyone refreshes leaderboard and trophies promptly
                ;(async () => {
                  try {
                    const top = await fetchLeaderboard(periodRef.current, 15, boardRef.current)
                    setLeaders(top)
                    const ids = top
                      .map((l) => l.id)
                      .filter((v): v is number => typeof v === 'number')
                    if (ids.length) {
                      const t = await fetchTrophiesFor(ids)
                      setTrophyMap(t)
                    }
                  } catch {
                    /* ignore */
                  }
                })()
                // Client-side persistence fallbacks removed; server RPC finalizes and awards.
              } catch {
                /* ignore */
              }
            }
          } else if (msg.type === 'host') {
            if (msg.hostId) {
              const prev = hostId
              setHostId(msg.hostId)
              // isHost derived from hostId === myId; no setIsHost needed
              if (prev !== msg.hostId) {
                if (myId && msg.hostId === myId) setToast('You are now the host')
                else setToast('Host changed')
                if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
                toastTimerRef.current = window.setTimeout(
                  () => setToast(null),
                  2000,
                ) as unknown as number
              }
            }
          }
        },
      })
      netRef.current = net
      setConn('connecting')
      net.connect(roomOverride ?? room, { create, settings: settingsRef.current })
    },
    // 'countdown' removed from deps (not referenced inside connectVs) to satisfy lint.
    // `pushChat` is listed and costs nothing: it is useCallback([wakeChat]) over a wakeChat
    // that is useCallback([]), so the identity never moves and this socket is not rebuilt.
    [
      wsUrl,
      room,
      roomName,
      playerName,
      pushChat,
      myId,
      conn,
      hostId,
      registerFinish,
      mode,
      paused,
      alive,
      tryFinalizeRound,
      spectate,
    ],
  )

  const doRestart = () => {
    setEngineSeed(Math.floor(Math.random() * 1e9))
    /**
     * A new round starts you FULL.
     *
     * Hunger was only reset when a multiplayer `seed` arrived, so every other way of starting a
     * round — the Restart button, space after dying, solo entirely — began with the meter
     * wherever the last round left it. Which is empty, because that is usually what ended it: you
     * respawned starving and died again, and the round looked like it never reset.
     */
    hungerRef.current = 1
    setHunger(stageFor(1))
    setPaused(true)
    deathAnimatedRef.current = false
    try {
      localStorage.removeItem(LS_PERSIST_KEY)
    } catch {
      /* ignore */
    }
  }

  // Helper: mark self Ready in multiplayer
  const setSelfReady = useCallback(() => {
    if (mode !== 'versus') return
    if (conn !== 'connected') return
    if (!playerName.trim()) return
    // If spectating, exit spectate and ready up in one click
    if (spectate) {
      setSpectate(false)
      setReady(true)
      setPlayers((map) => {
        if (!myId) return map
        const cur = map[myId] || {}
        return {
          ...map,
          [myId]: { ...cur, spectate: false, ready: true, name: cur.name || playerName },
        }
      })
      try {
        netRef.current?.send({ type: 'spectate', on: false })
        netRef.current?.send({ type: 'ready' })
      } catch {
        /* noop */
      }
      return
    }
    if (roundActiveRef.current && alive) {
      setToast('Round in progress — wait for next round')
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = window.setTimeout(() => setToast(null), 1500) as unknown as number
      return
    }
    setReady(true)
    setPlayers((map) => {
      if (!myId) return map
      const cur = map[myId] || {}
      return { ...map, [myId]: { ...cur, ready: true, name: cur.name || playerName } }
    })
    try {
      netRef.current?.send({ type: 'ready' })
    } catch {
      /* noop */
    }
  }, [mode, conn, playerName, myId, alive, spectate])

  // Solo scores auto-save; manual save handler removed

  // Broadcast name changes immediately when connected
  useEffect(() => {
    if (conn !== 'connected') return
    const nm = playerName.trim()
    if (!nm) return
    try {
      netRef.current?.send({ type: 'name', name: nm })
    } catch {
      /* noop */
    }
  }, [playerName, conn])

  // Ensure auto-generated player names are unique within the lobby by incrementing if needed
  useEffect(() => {
    if (!(mode === 'versus' && conn === 'connected')) return
    if (nameSourceRef.current !== 'auto') return
    // Only adjust name shortly after we join to prefer older occupants keeping their name
    if (!joinedAtRef.current || Date.now() - joinedAtRef.current > 8000) return
    const my = (playerNameRef.current || playerName || '').trim()
    if (!my) return
    const lower = my.toLowerCase()
    const peers = new Set<string>()
    for (const [pid, info] of Object.entries(players)) {
      if (pid === myId) continue
      const nm = (info.name || '').trim().toLowerCase()
      if (nm) peers.add(nm)
    }
    if (!peers.has(lower)) return
    // Bump Player number until unique
    let next = my
    const m = /^player(\d+)$/i.exec(my)
    if (m) {
      let n = Number(m[1])
      let candidate = ''
      do {
        n += 1
        candidate = `Player${n}`
      } while (peers.has(candidate.toLowerCase()))
      next = candidate
    } else {
      let n = 2
      let candidate = ''
      do {
        candidate = `${my}${n}`
        n += 1
      } while (peers.has(candidate.toLowerCase()))
      next = candidate
    }
    setPlayerName(next)
    try {
      localStorage.setItem(LS_PLAYER_NAME_KEY, next)
      localStorage.setItem(LS_PLAYER_NAME_SOURCE_KEY, 'auto')
    } catch {
      /* ignore */
    }
    try {
      netRef.current?.send({ type: 'name', name: next })
    } catch {
      /* noop */
    }
  }, [mode, conn, players, myId, playerName])

  // When switching to solo after a multiplayer session (including game over),
  // fully reset local game state and disconnect from WS to avoid re-triggering an over state.
  // Do this only on transitions from 'versus' -> 'solo' to preserve solo mid-round persistence.
  useEffect(() => {
    const prev = prevModeRef.current
    prevModeRef.current = mode
    if (!(mode === 'solo' && prev === 'versus')) return
    try {
      netRef.current?.disconnect()
    } catch {
      /* noop */
    }
    setConn('disconnected')
    setJoining(false)
    setReady(false)
    setCountdown(null)
    setCountdownEndAt(null)
    setPreviews({})
    setPlayers({})
    setPresence(1)
    if (!preserveSoloSwitchRef.current) {
      // Full reset when manually switching to solo
      deathAnimTokenRef.current += 1
      sessionEpochRef.current += 1
      setAlive(true)
      setPaused(true)
      setScore(0)
      setApplesEaten(0)
      startRef.current = null
      setEngineSeed(Math.floor(Math.random() * 1e9))
    } else {
      // Preserve current run; just clear the flag for future switches
      preserveSoloSwitchRef.current = false
    }
  }, [mode])

  /**
   * "Beat my best", arrived at from someone's profile (#snake?beat=812&by=Josh).
   *
   * Read once on mount, like the room deep-link below it. Kept in a ref as well because the
   * death handler runs inside a closure created when the run started, and reading the target
   * from state there would capture whatever it was at that moment.
   */
  const [beatTarget, setBeatTarget] = useState<{ score: number; who: string } | null>(null)
  const beatTargetRef = useRef<{ score: number; who: string } | null>(null)
  /** set when a run actually beats it, so the celebration can offer to tell them */
  const [beatWon, setBeatWon] = useState<{ mine: number; theirs: number; who: string } | null>(null)
  const [beatTold, setBeatTold] = useState(false)
  /** why the last Tell them did not go, said beside the button */
  const [beatTellErr, setBeatTellErr] = useState<string | null>(null)
  useEffect(() => {
    const t = beatTargetOf(window.location.hash || '')
    if (t) {
      setBeatTarget(t)
      beatTargetRef.current = t
    }
  }, [])

  /**
   * Tell them you beat it — a button, never automatic.
   *
   * Firing a message the instant someone beats a score would make the site something that
   * messages your friends on your behalf, which is exactly the kind of thing this site is
   * deliberately not. Reuses the paths a challenge already takes, so it can only reach people
   * you could already message.
   */
  const tellThem = useCallback(async () => {
    if (!beatWon) return
    setBeatTellErr(null)
    /* ⚠️ the tick is for a message the server took — see tellBeat */
    const why = await tellBeat(getSupabaseClient(), beatWon)
    if (why) return setBeatTellErr(why)
    setBeatTold(true)
  }, [beatWon])

  // Parse room from hash (e.g., #snake?room=abc123) on mount
  useEffect(() => {
    try {
      const h = window.location.hash || ''
      const m = h.match(/room=([A-Za-z0-9_-]+)/)
      if (m && m[1]) {
        const rid = m[1]
        setRoom(rid)
        setMode('versus')
        setMultiStep('lobby')
        deepLinkConnectRef.current = true
      }
      // Default snake page should start scrolled to top
      if (!m) {
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
    } catch {
      /* ignore */
    }
  }, [])

  // Perform deep-link connect once, after state is set
  useEffect(() => {
    if (deepLinkConnectRef.current && conn === 'disconnected' && room) {
      deepLinkConnectRef.current = false
      connectVs(room)
    }
  }, [conn, room, connectVs])

  // Countdown effect: robust to background tab throttling by using a fixed deadline
  useEffect(() => {
    if (!(mode === 'versus' && conn === 'connected')) return
    if (countdownEndAt == null) return
    const tick = () => {
      const leftMs = countdownEndAt - Date.now()
      const left = Math.ceil(leftMs / 1000)
      if (left <= 0) {
        // Start now
        setCountdown(null)
        setCountdownEndAt(null)
        if (seedCountdownRef.current) {
          // Round is starting: clear any buffered turns
          dirBufferRef.current = []
          currentDirRef.current = null
          // Spectators do not start local gameplay on new rounds
          // Only unpause if participating; spectators remain paused
          setPaused(spectate ? true : false)
          // Initialize round tracking with participants (ready players + self)
          try {
            const pset = new Set<string>()
            const names: Record<string, string> = {}
            if (myId && ready && !spectate) {
              pset.add(myId)
              names[myId] = playerName?.trim() || 'Player'
            }
            for (const [pid, info] of Object.entries(players)) {
              if (info.ready && !info.spectate) {
                pset.add(pid)
                names[pid] = (info.name || 'Player').trim()
              }
            }
            if (pset.size >= 1) {
              roundParticipantsRef.current = pset
              roundFinishedRef.current = []
              roundNamesRef.current = names
              roundActiveRef.current = true
              roundIdRef.current += 1
              // Auto-focus and bring previews into view at round start
              focusCanvasAndScrollPreviews()
              // Fallback: force finalize after 75s if some participants never signal finish
              const thisRound = roundIdRef.current
              window.setTimeout(() => {
                if (!roundActiveRef.current) return
                if (roundIdRef.current !== thisRound) return
                // Mark only *silent* participants as finished to unblock finalize.
                // Do not force-finish active players; that can show the results UI mid-round.
                const total = roundParticipantsRef.current.size
                if (total > 0 && roundFinishedRef.current.length < total) {
                  const nowTs = Date.now()
                  const done = new Set(roundFinishedRef.current)
                  let changed = false
                  for (const pid of roundParticipantsRef.current) {
                    if (done.has(pid)) continue
                    if (myId && pid === myId) continue
                    const last = lastSeenRef.current[pid] || 0
                    // Alive peers should be sending tick/preview traffic frequently.
                    if (last === 0 || nowTs - last > 12000) {
                      roundFinishedRef.current.push(pid)
                      changed = true
                    }
                  }
                  if (changed) {
                    setDebugInfo((d) => ({ ...d, lastFinalizeReason: 'timeout' }))
                    tryFinalizeRound()
                  }
                }
              }, 75000)
            } else {
              roundActiveRef.current = false
              roundParticipantsRef.current = new Set()
              roundFinishedRef.current = []
              roundNamesRef.current = {}
            }
          } catch {
            /* noop */
          }
          // Round is starting: clear ready flags now so next round requires Ready again
          setReady(false)
          setPlayers((map) => {
            const next: typeof map = {}
            for (const [pid, info] of Object.entries(map)) next[pid] = { ...info, ready: false }
            return next
          })
          // capture focus on start
          canvasRef.current?.focus()
          capturedRef.current = true
          setCaptured(true)
          onControlChange?.(true)
          // lock local countdown trigger briefly to prevent loops
          countdownLockRef.current = Date.now() + 4000
          seedCountdownRef.current = false
          // Fresh round, allow death animation when it happens
          deathAnimatedRef.current = false
          // Reset results and per-round score cache when new round actually starts
          setShowResults(false)
          setRoundResults(null)
          roundScoresRef.current = {}
        }
        return true
      } else {
        setCountdown(left)
        return false
      }
    }
    // Run an immediate tick, then poll at a modest rate to handle throttling
    if (tick()) return
    const id = window.setInterval(() => {
      if (tick()) window.clearInterval(id)
    }, 250)
    return () => window.clearInterval(id)
  }, [
    mode,
    conn,
    presence,
    ready,
    players,
    myId,
    playerName,
    countdown,
    countdownEndAt,
    onControlChange,
    focusCanvasAndScrollPreviews,
    tryFinalizeRound,
    spectate,
  ])

  /**
   * Always the freshest preview sender. The game loop calls this every tick, and the loop is a
   * long-lived closure — reaching for `send` directly would capture whichever render created
   * the loop and freeze the score and name inside it.
   */
  const sendPreviewRef = useRef<() => void>(() => {})

  // Send lightweight preview of our current state periodically while running in versus
  useEffect(() => {
    if (!(mode === 'versus' && conn === 'connected' && myId)) return
    let raf: number | null = null
    const send = () => {
      // Do not send previews while a restart is in flight
      if (restartInFlightRef.current) return
      try {
        const snap = engineRef.current?.snapshot()
        if (snap) {
          netRef.current?.send({
            type: 'preview',
            state: snap,
            score,
            name: playerName,
            spectate,
          })
        }
        // Re-announce spectate state occasionally to ensure peers see it
        if (spectate) {
          const now = Date.now()
          if (now - lastSpectateAnnounceRef.current > 1500) {
            lastSpectateAnnounceRef.current = now
            netRef.current?.send({ type: 'spectate', on: true })
          }
        }
      } catch {
        /* noop */
      }
      raf = window.setTimeout(send, HEARTBEAT_MS) as unknown as number
    }
    /**
     * The tick loop drives this now; the timer is only a HEARTBEAT for when no tick is running
     * — the lobby, a pause, after you die — so scores, names and spectator state still flow.
     *
     * It used to be the only sender, on a 250ms timer against a ~110ms tick, so a ghost jumped
     * two or three cells at a time and read as stuttering. Nothing was dropping the data; the
     * send rate simply had nothing to do with the simulation rate.
     */
    sendPreviewRef.current = send
    raf = window.setTimeout(send, HEARTBEAT_MS) as unknown as number
    return () => {
      if (raf) window.clearTimeout(raf)
    }
  }, [mode, conn, score, playerName, myId, spectate])

  // shareRoomLink removed (inlined where needed)

  // Request list of public rooms
  // refreshRooms removed (browse/list inlined in Join step)

  // Update current room metadata
  // sendRoomMeta removed (meta sent directly on connect)

  // No implicit auto-connect on switching to versus; user triggers Join or Create game

  // Disconnect from WS on unmount to avoid ghost connections inflating presence
  useEffect(() => {
    return () => {
      try {
        netRef.current?.disconnect()
      } catch {
        /* noop */
      }
      setConn('disconnected')
    }
  }, [])

  // Host: automatically request a new seed when all players are ready after a round
  useEffect(() => {
    if (!(mode === 'versus' && conn === 'connected' && isHost && joinedRef.current)) return
    if (restartInFlightRef.current) return
    // Don't spam if a countdown is already running or round is active
    if (countdown != null || seedCountdownRef.current || roundActiveRef.current) return
    const now = Date.now()
    // Debounce briefly after any settings change to avoid accidental auto-start
    if (now - lastSettingsChangeRef.current < 1500) return
    if (now - lastAutoSeedTsRef.current < 1000) return
    const entries = Object.entries(players)
    const others = entries.filter(([pid]) => pid !== myId)
    const activeOthers = others.filter(([, p]) => !p.spectate)
    // If absolutely everyone is spectating (including the host), never auto-start
    const anyActivePlayer = !spectate || entries.some(([pid, p]) => pid !== myId && !p.spectate)
    if (!anyActivePlayer) return
    const activeAllReady = activeOthers.length > 0 && activeOthers.every(([, p]) => p.ready)
    const selfReady = (ready && !spectate) || spectate
    // Auto-start rules:
    // - Never auto-start if completely alone in the room (no others at all)
    // - Never auto-start if *all* connected players are spectating
    // - If there are other active players, require all of them to be ready
    const canStart = selfReady && others.length > 0 && activeAllReady
    if (canStart) {
      lastAutoSeedTsRef.current = now
      try {
        if (import.meta.env.DEV) {
          console.log('[MP DEBUG] auto-restart about to send', {
            isHost,
            ready,
            spectate,
            countdown,
            roundActive: roundActiveRef.current,
            seedCountdown: seedCountdownRef.current,
            players: Object.fromEntries(
              Object.entries(players).map(([pid, info]) => [
                pid,
                {
                  ready: !!info.ready,
                  spectate: !!info.spectate,
                },
              ]),
            ),
            now,
            lastSettingsChange: lastSettingsChangeRef.current,
            lastAutoSeedTs: lastAutoSeedTsRef.current,
            sinceLastSettingsChange: now - lastSettingsChangeRef.current,
            sinceLastAutoSeed: now - lastAutoSeedTsRef.current,
          })
          console.log('[MP DEBUG] sending restart over socket', {
            wsReadyState: (netRef.current as unknown as { ws?: WebSocket | null })?.ws?.readyState,
            wsUrl: (netRef.current as unknown as { ws?: WebSocket | null })?.ws?.url,
          })
        }
        restartInFlightRef.current = true
        netRef.current?.send({ type: 'restart' })
      } catch {
        /* noop */
      }
    }
  }, [mode, conn, isHost, countdown, ready, players, myId, spectate])

  // Refresh trophy counts whenever leaderboard entries change
  useEffect(() => {
    const ids = leaders.map((l) => l.id).filter((v): v is number => typeof v === 'number')
    if (!ids.length) {
      setTrophyMap({})
      return
    }
    let disposed = false
    fetchTrophiesFor(ids)
      .then((m) => {
        if (!disposed) setTrophyMap(m)
      })
      .catch(() => {
        if (!disposed) setTrophyMap({})
      })
    return () => {
      disposed = true
    }
  }, [leaders])

  // Auto-refresh available lobbies when entering Join step
  useEffect(() => {
    if (!(mode === 'versus' && wsUrl && (multiStep === 'join' || multiStep === 'create'))) return
    try {
      const ws = new WebSocket(wsUrl)
      let closed = false
      const t = window.setTimeout(() => {
        if (!closed) {
          closed = true
          try {
            ws.close()
          } catch {
            /* noop */
          }
        }
      }, 2000)
      ws.onopen = () => {
        try {
          ws.send(JSON.stringify({ type: 'list' }))
        } catch {
          /* noop */
        }
      }
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data as string)
          if (msg && msg.type === 'rooms' && Array.isArray(msg.items)) {
            setRooms(msg.items)
            if (!closed) {
              closed = true
              window.clearTimeout(t)
              try {
                ws.close()
              } catch {
                /* noop */
              }
            }
          }
        } catch {
          /* noop */
        }
      }
      ws.onerror = () => {
        if (!closed) {
          closed = true
          window.clearTimeout(t)
          try {
            ws.close()
          } catch {
            /* noop */
          }
        }
      }
      ws.onclose = () => {
        if (!closed) {
          closed = true
          window.clearTimeout(t)
        }
      }
    } catch {
      /* noop */
    }
  }, [mode, wsUrl, multiStep])

  // When debug panel opens, refresh debug info and supporting data for any client
  useEffect(() => {
    if (!showDebug) return
    ;(async () => {
      try {
        const [nextNum, top] = await Promise.all([
          getNextPlayerIdNumber(),
          fetchLeaderboard(periodRef.current, 15),
        ])
        setDebugInfo((d) => ({ ...d, nextPlayerId: nextNum }))
        setLeaders(top)
        const ids = top.map((l) => l.id).filter((v): v is number => typeof v === 'number')
        if (ids.length) {
          const t = await fetchTrophiesFor(ids)
          setTrophyMap(t)
        }
      } catch {
        /* ignore */
      }
    })()
  }, [showDebug])

  return (
    // named so the page can stop it shrink-wrapping — .snake-wrap centres its grid items, and
    // a shrink-to-fit box around the board caps the board at whatever width it already had
    <div className="snake-manager">
      {/* Toast notification */}
      {pendingScore != null && (
        <div className="snake-name-prompt" role="dialog" aria-label="Name your score">
          <div className="snake-name-card">
            <div className="snake-name-score">{pendingScore}</div>
            <p className="snake-name-lead">Nice run — want your name on it?</p>
            <input
              value={pendingName}
              onChange={(e) => setPendingName(e.target.value)}
              placeholder="Your name"
              maxLength={24}
              aria-label="Name for the leaderboard"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && pendingName.trim()) {
                  const nm = pendingName.trim()
                  setPlayerName(nm)
                  nameSourceRef.current = 'custom'
                  try {
                    localStorage.setItem(LS_PLAYER_NAME_KEY, nm)
                    localStorage.setItem(LS_PLAYER_NAME_SOURCE_KEY, 'custom')
                  } catch {
                    /* ignore */
                  }
                  void saveScoreAs(nm, pendingScore)
                  setPendingScore(null)
                }
              }}
              autoFocus
            />
            <div className="snake-name-actions">
              <button
                className="btn"
                disabled={!pendingName.trim()}
                onClick={() => {
                  const nm = pendingName.trim()
                  setPlayerName(nm)
                  nameSourceRef.current = 'custom'
                  try {
                    localStorage.setItem(LS_PLAYER_NAME_KEY, nm)
                    localStorage.setItem(LS_PLAYER_NAME_SOURCE_KEY, 'custom')
                  } catch {
                    /* ignore */
                  }
                  void saveScoreAs(nm, pendingScore)
                  setPendingScore(null)
                }}
              >
                Save it
              </button>
              <button
                className="btn btn-ghost"
                onClick={() => {
                  // still saves — skipping shouldn't cost them the score
                  void saveScoreAs((playerNameRef.current || 'Player').trim(), pendingScore)
                  setPendingScore(null)
                }}
              >
                Stay anonymous
              </button>
            </div>
            <p className="snake-name-note muted">
              Make an account later and this name can be yours.
            </p>
          </div>
        </div>
      )}
      {/* Live region stays mounted; only the card inside comes and goes. Assistive tech watches
          an EXISTING region for changes — one that appears already-populated is usually missed,
          which is what would have happened here. These messages are worth hearing: "Score
          saved!", the name-belongs-to-a-member refusal, and both "continuing solo" warnings. */}
      <div
        role="status"
        aria-live="polite"
        style={{
          position: 'fixed',
          top: 12,
          right: 12,
          zIndex: 400,
          pointerEvents: 'none',
        }}
      >
        {toast && (
          <div className="card" style={{ padding: '6px 10px' }}>
            <div className="muted" style={{ fontWeight: 600 }}>
              {toast}
            </div>
          </div>
        )}
      </div>
      {/* You came here from someone's profile to beat their score. Stays up while it stands, so
          the number you're chasing is on screen rather than remembered. */}
      {beatTarget && !beatWon && (
        <div className="snake-beat-banner">
          ⚔️ Beating <strong>{beatTarget.who}</strong>&apos;s <strong>{beatTarget.score}</strong>
          <button
            className="btn snake-beat-x"
            onClick={() => {
              setBeatTarget(null)
              beatTargetRef.current = null
            }}
            title="Stop chasing this score"
            aria-label="Stop chasing this score"
          >
            ✕
          </button>
        </div>
      )}
      {beatWon && (
        <div className="snake-beat-banner is-won">
          🎉 You beat <strong>{beatWon.who}</strong>&apos;s {beatWon.theirs} with{' '}
          <strong>{beatWon.mine}</strong>
          {/* Telling them is a BUTTON. A site that messages your friends for you is a different
              kind of site than this one. */}
          {beatTold ? (
            <span className="muted"> · told them ✓</span>
          ) : (
            <button className="btn" onClick={() => void tellThem()} title={`Tell ${beatWon.who}`}>
              Tell them
            </button>
          )}
          <button
            className="btn snake-beat-x"
            onClick={() => setBeatWon(null)}
            aria-label="Dismiss"
          >
            ✕
          </button>
          {/* a message that did not go says so, on its own line, and Tell them is still there to
              press. After the ✕ so the row above it keeps its shape. */}
          {beatTellErr && !beatTold && (
            <span className="snake-beat-err" role="alert">
              {beatTellErr}
            </span>
          )}
        </div>
      )}
      {/* Settings & Mode */}
      <div className="snake-toolbar">
        <div className="snake-layout">
          {/* LEFT: Controls & Settings */}
          <div className="controls-group">
            <div className="controls-row">
              <div className="muted group-label">Mode:</div>
              {(['solo', 'versus'] as Mode[]).map((m) => (
                <button
                  key={m}
                  className="btn"
                  aria-pressed={mode === m}
                  onClick={() => {
                    setMode(m)
                    // Multiplayer means "who's playing?", so go straight to the list instead of
                    // a landing screen whose two buttons only led here anyway. Browsing is the
                    // safe default — it costs nothing and hosting is one button away — whereas
                    // landing hid the lobby list two clicks deep and made it look broken.
                    if (m === 'versus' && multiStep === 'landing') setMultiStep('join')
                  }}
                  data-active={mode === m || undefined}
                >
                  {m === 'versus' ? 'Multiplayer' : 'Solo'}
                </button>
              ))}

              {/* `snake-act`: filled as an action rather than hollow as an unchosen option —
                  see game.css. Restart below is the other one. */}
              <button
                className="btn btn--stable snake-act"
                onPointerDownCapture={() => {
                  suppressBlurPauseRef.current = true
                }}
                onClick={() => {
                  if (mode === 'versus') {
                    setSelfReady()
                    focusCanvasAndScrollPreviews()
                    return
                  }
                  if (!alive) {
                    doRestart()
                    setPaused(false)
                    focusCanvasAndScrollPreviews()
                    return
                  }
                  setPaused((p) => {
                    const next = !p
                    if (!next) {
                      focusCanvasAndScrollPreviews()
                    }
                    return next
                  })
                  setTimeout(() => {
                    suppressBlurPauseRef.current = false
                  }, 0)
                }}
                /* ⚠️ NO aria-pressed, as on its twin over the board (`.snake-fab`): the label
                   names the state — Play / Pause, Ready / Ready ✓ — so it is an action, and
                   mirroring `paused` said "Pause, pressed" mid-game and "Ready ✓, not pressed"
                   once you were ready. */
                title={paused ? 'Play' : 'Pause'}
                disabled={
                  mode === 'versus' &&
                  (!playerName.trim() || conn !== 'connected' || ready || roundActiveRef.current)
                }
              >
                {mode === 'versus' ? (ready ? 'Ready ✓' : 'Ready') : paused ? 'Play' : 'Pause'}
              </button>

              {mode === 'versus' && conn === 'connected' && (
                <button
                  className="btn btn--stable"
                  /* a switch: "Spectating" said what was true rather than what pressing does, so
                     the name stays "Spectate" and pressed says whether; the toolbar's own
                     `data-active` is what fills it while you watch */
                  aria-pressed={spectate}
                  onClick={() => {
                    const next = !spectate
                    setSpectate(next)
                    setPlayers((map) => {
                      if (!myId) return map
                      const cur = map[myId] || {}
                      return {
                        ...map,
                        [myId]: { ...cur, spectate: next, ready: next ? false : cur.ready },
                      }
                    })
                    try {
                      netRef.current?.send({ type: 'spectate', on: next })
                    } catch {
                      /* noop */
                    }
                    // Clear buffered input when entering or exiting spectate
                    dirBufferRef.current = []
                    currentDirRef.current = null
                    // If current user is host and entering spectate, hand off hosting by reconnecting
                    try {
                      if (next && isHost) {
                        // Only handoff if there's at least one other player present
                        const others = Object.entries(players).filter(
                          ([pid, p]) => pid !== myId && !p.spectate,
                        )
                        if (others.length > 0 && netRef.current) {
                          const currentRoom = room
                          // Soft reconnect to trigger server-side host reassignment
                          netRef.current.disconnect()
                          setConn('disconnected')
                          setJoining(true)
                          window.setTimeout(() => {
                            connectVs(currentRoom)
                          }, 120)
                        }
                      }
                    } catch {
                      /* noop */
                    }
                  }}
                  title={spectate ? 'Stop spectating' : 'Start spectating'}
                  data-active={spectate || undefined}
                  style={{ minWidth: 108 }}
                >
                  Spectate
                </button>
              )}

              <button
                className="btn snake-act"
                onClick={() => {
                  if (import.meta.env.DEV) {
                    console.log('[MP DEBUG] force-start click', {
                      mode,
                      conn,
                      isHost,
                    })
                  }
                  if (mode === 'versus') {
                    if (conn !== 'connected' || !isHost || !joinedRef.current) return
                    try {
                      if (import.meta.env.DEV) {
                        console.log('[MP DEBUG] manual restart about to send', {
                          isHost,
                          ready,
                          spectate,
                          countdown,
                          roundActive: roundActiveRef.current,
                          seedCountdown: seedCountdownRef.current,
                          players: Object.fromEntries(
                            Object.entries(players).map(([pid, info]) => [
                              pid,
                              {
                                ready: !!info.ready,
                                spectate: !!info.spectate,
                              },
                            ]),
                          ),
                          lastSettingsChange: lastSettingsChangeRef.current,
                          lastAutoSeedTs: lastAutoSeedTsRef.current,
                        })
                        console.log('[MP DEBUG] sending restart over socket', {
                          wsReadyState: (netRef.current as unknown as { ws?: WebSocket | null })?.ws
                            ?.readyState,
                          wsUrl: (netRef.current as unknown as { ws?: WebSocket | null })?.ws?.url,
                        })
                      }
                      // Ensure latest settings are flushed to the server just before restart
                      if (mode === 'versus' && conn === 'connected' && isHost) {
                        try {
                          netRef.current?.send({ type: 'settings', settings })
                        } catch {
                          /* noop */
                        }
                      }
                      restartInFlightRef.current = true
                      netRef.current?.send({ type: 'restart' })
                    } catch {
                      /* noop */
                    }
                    return
                  }
                  doRestart()
                }}
                disabled={mode === 'versus' && !isHost}
                title={mode === 'versus' && !isHost ? 'Host only' : undefined}
              >
                {mode === 'versus' ? 'Force start' : 'Restart'}
              </button>
            </div>
          </div>

          {/* RIGHT: Name input (always shown) + Multiplayer controls */}
          <div className="mp-group">
            <label
              className="muted"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              Name
              <input
                value={playerName}
                onChange={(e) => {
                  setPlayerName(e.target.value)
                  try {
                    localStorage.setItem(LS_PLAYER_NAME_SOURCE_KEY, 'custom')
                    nameSourceRef.current = 'custom'
                  } catch {
                    /* ignore */
                  }
                }}
                placeholder="Your name"
                style={{
                  padding: '0.5rem',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'transparent',
                  color: 'var(--text)',
                  minWidth: 160,
                  width: '100%',
                }}
              />
            </label>

            {mode === 'versus' && wsUrl && (
              <>
                {/* Multiplayer stepper */}
                {multiStep === 'landing' && (
                  <div className="controls-row">
                    <button
                      className="btn btn--wide"
                      onClick={() => {
                        setRoom('')
                        setMultiStep('create')
                      }}
                    >
                      Create lobby
                    </button>
                    <button
                      className="btn btn--wide"
                      onClick={() => {
                        setRoom('')
                        setMultiStep('join')
                      }}
                    >
                      Join lobby
                    </button>
                  </div>
                )}
                {multiStep === 'create' && (
                  <div className="controls-row" style={{ alignItems: 'center' }}>
                    <label
                      className="muted"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      Room code
                      <input
                        value={room}
                        onChange={(e) => {
                          setRoom(e.target.value)
                          if (joinError) setJoinError(null)
                        }}
                        placeholder="e.g. room-abc123"
                        style={{
                          padding: '0.5rem',
                          borderRadius: 8,
                          border: '1px solid var(--border)',
                          background: 'transparent',
                          color: 'var(--text)',
                          minWidth: 160,
                        }}
                      />
                    </label>
                    {joinError && (
                      <div className="muted" style={{ color: 'var(--danger)', fontSize: 12 }}>
                        {joinError}
                      </div>
                    )}
                    <button
                      className="btn"
                      onClick={async () => {
                        const id = room.trim() || generateRoomCode()
                        setRoom(id)
                        setMode('versus')
                        setMultiStep('lobby')
                        const url = `${location.origin}${location.pathname}#snake?room=${encodeURIComponent(id)}`
                        try {
                          await navigator.clipboard.writeText(url)
                        } catch {
                          /* noop */
                        }
                        if (conn === 'connected') {
                          netRef.current?.disconnect()
                          setConn('disconnected')
                          setPlayers({})
                          setPreviews({})
                          try {
                            seenPlayerIdsRef.current.clear()
                          } catch {
                            /* noop */
                          }
                          setTimeout(() => connectVs(id, true), 50)
                        } else if (conn === 'disconnected') connectVs(id, true)
                      }}
                      disabled={joining}
                    >
                      Host
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        setJoinError(null)
                        setMultiStep('landing')
                      }}
                    >
                      Back
                    </button>
                  </div>
                )}
                {multiStep === 'join' && (
                  <div className="controls-row" style={{ alignItems: 'center' }}>
                    <label
                      className="muted"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      Room code
                      <input
                        value={room}
                        onChange={(e) => setRoom(e.target.value)}
                        placeholder="e.g. room-abc123"
                        style={{
                          padding: '0.5rem',
                          borderRadius: 8,
                          border: '1px solid var(--border)',
                          background: 'transparent',
                          color: 'var(--text)',
                          minWidth: 160,
                        }}
                      />
                    </label>
                    <button
                      className="btn"
                      onClick={() => {
                        if (joining) return
                        const rc = room.trim()
                        if (conn === 'disconnected' && rc) {
                          connectVs(rc, false)
                        }
                      }}
                      disabled={conn !== 'disconnected' || joining || !room.trim()}
                    >
                      Join
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        try {
                          if (!wsUrl) return
                          const ws = new WebSocket(wsUrl)
                          let closed = false
                          const t = window.setTimeout(() => {
                            if (!closed) {
                              closed = true
                              try {
                                ws.close()
                              } catch {
                                /* noop */
                              }
                            }
                          }, 2000)
                          ws.onopen = () => {
                            try {
                              ws.send(JSON.stringify({ type: 'list' }))
                            } catch {
                              /* noop */
                            }
                          }
                          ws.onmessage = (ev) => {
                            try {
                              const msg = JSON.parse(ev.data as string)
                              if (msg && msg.type === 'rooms' && Array.isArray(msg.items)) {
                                setRooms(msg.items)
                                if (!closed) {
                                  closed = true
                                  window.clearTimeout(t)
                                  try {
                                    ws.close()
                                  } catch {
                                    /* noop */
                                  }
                                }
                              }
                            } catch {
                              /* noop */
                            }
                          }
                          ws.onerror = () => {
                            if (!closed) {
                              closed = true
                              window.clearTimeout(t)
                              try {
                                ws.close()
                              } catch {
                                /* noop */
                              }
                            }
                          }
                          ws.onclose = () => {
                            if (!closed) {
                              closed = true
                              window.clearTimeout(t)
                            }
                          }
                        } catch {
                          /* noop */
                        }
                      }}
                    >
                      Browse lobbies
                    </button>
                    <button
                      className="btn"
                      onClick={async () => {
                        const id = generateRoomCode()
                        setRoom(id)
                        setMode('versus')
                        setMultiStep('lobby')
                        if (conn === 'connected') {
                          netRef.current?.disconnect()
                          setConn('disconnected')
                          setJoining(true)
                          setPlayers({})
                          setPreviews({})
                          try {
                            seenPlayerIdsRef.current.clear()
                          } catch {
                            /* noop */
                          }
                          setTimeout(() => connectVs(id, true), 50)
                        } else if (conn === 'disconnected') connectVs(id, true)
                      }}
                    >
                      Host new lobby
                    </button>
                    <button className="btn" onClick={() => setMultiStep('landing')}>
                      Back
                    </button>
                  </div>
                )}
                {multiStep === 'lobby' && (
                  <div className="controls-row" style={{ alignItems: 'center' }}>
                    <div className="muted">Room: {room || '—'}</div>
                    <div className="muted">Players: {presence}</div>
                    <div className="muted">
                      {conn === 'connected'
                        ? 'Connected'
                        : conn === 'connecting'
                          ? 'Connecting…'
                          : 'Offline'}
                    </div>
                    <button
                      className="btn"
                      onClick={async () => {
                        const code = room.trim()
                        if (!code) return
                        try {
                          await navigator.clipboard.writeText(
                            `${location.origin}${location.pathname}#snake?room=${encodeURIComponent(code)}`,
                          )
                        } catch {
                          /* noop */
                        }
                      }}
                    >
                      Copy link
                    </button>
                    {/* Copy-link works for anyone; this is the version for people you already
                        know — it puts the same link in your DM with them, so they get it where
                        they'd actually see it rather than needing you to paste it somewhere. */}
                    <ChallengeFriend roomId={room.trim()} roomLabel={roomName} />
                    <button
                      className="btn"
                      onClick={() => {
                        try {
                          netRef.current?.disconnect()
                        } catch {
                          /* noop */
                        }
                        setConn('disconnected')
                        setJoining(false)
                        // isHost derives from hostId; reset hostId
                        setHostId(null)
                        setPresence(1)
                        setPlayers({})
                        setPreviews({})
                        setReady(false)
                        setCountdown(null)
                        setMultiStep('landing')
                        // the conversation belonged to that room; don't carry it into the next
                        setChatLines([])
                        setChatDraft('')
                      }}
                    >
                      Leave lobby
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── in-match chat ────────────────────────────────────────────────────
          Everyone in the room can talk, which is Evan's call and the consistent one: the room
          already shows every player's chosen name to everyone in it, so chat reveals nothing
          new. Nothing is stored anywhere — the relay forwards a line and forgets it.

          Names and messages both go through the profanity filter on the way to the screen, the
          same view-only treatment the leaderboard gets: nobody is stopped from saying anything,
          it just isn't rendered raw on a site Evan shows to employers. */}
      {mode === 'versus' &&
        multiStep !== 'landing' &&
        conn === 'connected' &&
        createPortal(
          <div className={'snake-chat' + (chatLive ? ' is-live' : '')}>
            <div
              className="snake-chat-log"
              ref={chatLogRef}
              onScroll={onChatScroll}
              aria-live="polite"
              aria-label="Match chat"
            >
              {chatLines.length === 0 ? (
                <p className="muted snake-chat-empty">
                  Press <kbd>Enter</kbd> to chat with the room.
                </p>
              ) : (
                chatLines.map((l) => (
                  <p key={l.id} className={'snake-chat-line' + (l.mine ? ' is-mine' : '')}>
                    <b>{profanityFilter.clean(l.who)}:</b> {profanityFilter.clean(l.text)}
                  </p>
                ))
              )}
            </div>
            <form
              className="snake-chat-form"
              onSubmit={(e) => {
                e.preventDefault()
                const text = chatDraft.trim()
                if (!text) return
                netRef.current?.send({ type: 'chat', text })
                // The relay excludes the sender, so our own line is added here rather than
                // waiting for an echo that never comes.
                pushChat(playerName.trim() || 'You', text, true)
                setChatDraft('')
                // Hand control back to the game: Enter, type, Enter, still playing.
                canvasRef.current?.focus()
              }}
            >
              <input
                ref={chatInputRef}
                value={chatDraft}
                onFocus={wakeChat}
                onChange={(e) => {
                  setChatDraft(e.target.value)
                  wakeChat()
                }}
                onKeyDown={(e) => {
                  // Escape gets you out without sending, and puts you back on the snake.
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    // Must not reach the window handler: that one treats Escape as "release the
                    // canvas" and blurred it again the instant this focused it, dumping focus on
                    // <body> — so Escape got you out of chat but not back into the game.
                    e.stopPropagation()
                    setChatDraft('')
                    canvasRef.current?.focus()
                  }
                }}
                maxLength={300}
                placeholder="Say something to the room…"
                aria-label="Message the room"
              />
              <button className="btn" type="submit" disabled={!chatDraft.trim()}>
                Send
              </button>
            </form>
          </div>,
          // Portalled to <body>, and it has to be: the Snake section carries the scroll-reveal
          // animation's `transform`, which makes it a containing block for `position: fixed` —
          // the HUD was being anchored to the section and sat 375px below the viewport.
          document.body,
        )}

      {/* ── the stage ──────────────────────────────────────────────────────
          The board is the thing you are here for, so it sits centre and keeps its own
          column; everything that used to stack underneath it — the lobby, the other
          players, the round results — moves into one panel beside it that swaps between
          views. Before this, a round pushed the board up the page as panels appeared and
          grew, and every new setting or mode would have added another card to that stack.
          Now there is somewhere for them to go. */}
      {/* The wrapper exists to be a QUERY CONTAINER. The stage below sizes itself against
          this element rather than the window, because in canvas mode the page is a small
          floating pane and a viewport media query would happily give a 500px pane the
          1280px-wide layout. */}
      <div className="snake-stage-wrap">
        <div className="snake-stage" data-versus={showSide || undefined}>
          <div className="snake-stage-board">
            {/* Watching someone, full size. Costs nothing extra on the wire — the preview message
              already carries their whole game state; this just draws it big. */}
            {watching && previews[watching] && (
              <SpectatorView
                state={previews[watching].state}
                grid={settings.grid}
                name={profanityFilter.clean(previews[watching].name || 'Player')}
                score={previews[watching].score}
                status={
                  players[watching]?.spectate
                    ? 'watching the round'
                    : previews[watching].state.alive
                      ? 'playing'
                      : 'crashed'
                }
                peers={Object.entries(previews).map(([id, p]) => ({
                  id,
                  name: profanityFilter.clean(p.name || 'Player'),
                }))}
                onSwitch={(dir) => {
                  const ids = Object.keys(previews)
                  if (ids.length < 2) return
                  const at = ids.indexOf(watching)
                  setWatching(ids[(at + dir + ids.length) % ids.length])
                }}
                onClose={() => setWatching(null)}
              />
            )}

            {/* Status bar (stable layout, separate from toolbar) */}
            <div ref={statusRef} className="snake-status" aria-live="polite">
              <div className="muted">
                Score: <span style={{ color: 'var(--text)' }}>{score}</span>
              </div>
              {/* The meter belongs next to the score, in the one place you already look. A bar
                  plus the word: the bar shows how long you have, the word tells you what to do
                  about it, and a bar alone would say neither to someone glancing down. */}
              {settings.hunger && (
                <div className={'snake-hunger is-' + hunger.stage} title="Eat to refill">
                  <span className="snake-hunger-bar" aria-hidden>
                    <i style={{ width: `${Math.round(hunger.level * 100)}%` }} />
                  </span>
                  <span className="snake-hunger-word">{hungerLabel(hunger.stage)}</span>
                </div>
              )}
              {paused && <div className="muted">Paused</div>}
              {mode === 'versus' && spectate && <div className="muted">Spectating</div>}
              {mode === 'versus' && countdown != null && (
                <div className="muted" aria-live="assertive">
                  Starting in… {countdown}
                </div>
              )}
            </div>
            {/* Canvases */}
            {/* Hidden, NOT unmounted, while you watch someone else. The canvas element and the
              renderer bound to it have to survive — unmounting would tear down the live game you
              are still playing, which is the exact bug that used to hang up calls when you
              navigated away from chat. */}
            <div
              ref={wrapRef}
              className="snake-grid"
              data-versus={mode === 'versus' || undefined}
              hidden={!!(watching && previews[watching])}
            >
              <div className="snake-canvas-wrap" data-captured={captured || undefined}>
                {mode === 'versus' && (
                  <button
                    className="btn snake-fab"
                    onClick={() => {
                      if (mode === 'versus') {
                        setSelfReady()
                        focusCanvasAndScrollPreviews()
                        return
                      }
                    }}
                    /* ⚠️ NO aria-pressed. It is only drawn in versus, where it says Ready and is an
                       action. It used to mirror `paused`, which says nothing about being ready, and
                       under the site's pressed rule a false one draws a `.btn` hollow — "off" — on
                       top of the board, on the one button you came here to press. */
                    title={paused ? 'Play' : 'Pause'}
                    disabled={
                      mode === 'versus' &&
                      (!playerName.trim() ||
                        conn !== 'connected' ||
                        ready ||
                        roundActiveRef.current ||
                        spectate)
                    }
                  >
                    {mode === 'versus' ? (ready ? 'Ready ✓' : 'Ready') : paused ? 'Play' : 'Pause'}
                  </button>
                )}
                {/* Fullscreen buttons temporarily removed */}
                {/**
                 * ⚠️ The board is FOCUSABLE, so it needs to say what it is. tabIndex puts it in
                 * the tab order — that is how the arrow keys reach the game at all — and a
                 * keyboard or screen-reader user therefore lands on it and, until now, was told
                 * nothing: an unlabelled stop between the toolbar and the leaderboard. The label
                 * doubles as the instructions, which is the one thing worth hearing there.
                 */}
                <canvas
                  ref={canvasRef}
                  tabIndex={0}
                  role="application"
                  aria-label="Snake board. Arrow keys or WASD to steer, space to pause."
                  className="snake-canvas"
                  onFocus={() => {
                    capturedRef.current = true
                    setCaptured(true)
                    onControlChange?.(true)
                    // show hint chip briefly only for fine pointers and only on user-initiated focus
                    if (!isCoarseRef.current && userInitiatedFocusRef.current) {
                      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current)
                      setHintVisible(true)
                      hintTimerRef.current = window.setTimeout(() => setHintVisible(false), 2000)
                    }
                    userInitiatedFocusRef.current = false
                  }}
                  onBlur={() => {
                    capturedRef.current = false
                    setCaptured(false)
                    onControlChange?.(false)
                    // Solo mode: auto-pause when canvas loses focus (unless we're mid-click suppressing blur)
                    if (mode === 'solo' && !suppressBlurPauseRef.current) setPaused(true)
                    suppressBlurPauseRef.current = false
                  }}
                  onPointerDown={() => {
                    // focus on first interaction, capture controls
                    userInitiatedFocusRef.current = true
                    canvasRef.current?.focus()
                  }}
                />
                {!isCoarseRef.current && (
                  <div
                    className="snake-hint"
                    aria-live="polite"
                    data-show={hintVisible || undefined}
                  >
                    Game controls active — Esc to release
                  </div>
                )}
                {/* Joystick removed; swipe and keys remain */}
              </div>
              {/* Opponent canvas removed for now; previews serve as spectator UI */}
            </div>
          </div>

          {/* The panel is there in solo too, holding just the settings. Moving them out of the
            toolbar and into a versus-only panel would have taken the apple count and the edge
            rule away from single player entirely. */}
          {showSide && (
            <aside className="snake-stage-side" data-open={sideOpen || undefined}>
              <div className="snake-side-head">
                <div className="snake-side-tabs" role="tablist" aria-label="Game panel">
                  {sideTabs.map(([k, label], i) => (
                    <button
                      key={k}
                      className={'snake-side-tab' + (activeSideTab === k ? ' is-on' : '')}
                      role="tab"
                      id={`${sideTabsId}-${i}`}
                      aria-selected={activeSideTab === k}
                      aria-controls={sidePanelId}
                      /* one tab stop for the strip, and the arrow keys it promises — see
                         ui/tabStrip.ts. In solo there is one tab and the helper answers null, so
                         the arrow goes back to walking the site's sections. */
                      tabIndex={activeSideTab === k ? 0 : -1}
                      onKeyDown={(e) =>
                        moveTab(e, i, sideTabs.length, (n) => {
                          /* the same two things clicking a different tab does — an arrow that
                             selected a tab behind a shut panel would say Players and show none */
                          setSideTab(sideTabs[n][0])
                          setSideOpen(true)
                        })
                      }
                      /* The tab you are already on toggles the panel shut. In solo there is only
                         ever one tab, so this is what makes the bar itself the handle — tapping
                         Settings opens settings and tapping it again puts them away. */
                      onClick={() => {
                        if (k === activeSideTab) setSideOpen((v) => !v)
                        else {
                          setSideTab(k)
                          setSideOpen(true)
                        }
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {/* The arrow is the only thing that says the bar opens. Hidden above the split,
                  where the panel is always open and there is nothing to say. */}
                <button
                  type="button"
                  className="snake-side-toggle"
                  aria-expanded={sideOpen}
                  aria-label={sideOpen ? 'Hide panel' : 'Show panel'}
                  onClick={() => setSideOpen((v) => !v)}
                >
                  {sideOpen ? '▾' : '▸'}
                </button>
              </div>

              {activeSideTab === 'players' && (
                <div
                  className="snake-side-body"
                  id={sidePanelId}
                  role="tabpanel"
                  aria-labelledby={`${sideTabsId}-${activeSideAt}`}
                >
                  {/* In race the scoreboard is the game — it's the shared truth everyone is
                    playing against, and it comes from the relay rather than from anyone's
                    local count. */}
                  {settings.tron && tronWinner && (
                    <div className="race-board">
                      <div className="muted race-board-head">
                        {tronWinner.id === myId
                          ? 'You win'
                          : `${tronWinner.name || 'Someone'} wins`}
                        <span>last one riding</span>
                      </div>
                    </div>
                  )}
                  {settings.race && raceScores.length > 0 && (
                    <div className="race-board">
                      <div className="muted race-board-head">
                        {raceWinner ? `${raceWinner.name || 'Someone'} wins` : 'Race'}
                        <span>first to {settings.raceTarget ?? 50}</span>
                      </div>
                      {raceScores.map((r) => (
                        <div
                          key={r.id}
                          className={
                            'race-row' +
                            (r.id === myId ? ' is-me' : '') +
                            (raceWinner?.id === r.id ? ' is-won' : '')
                          }
                        >
                          <span className="race-name">
                            {profanityFilter.clean(r.name || 'Player')}
                          </span>
                          <span className="race-bar" aria-hidden>
                            <i
                              style={{
                                width: `${Math.min(100, (r.score / (settings.raceTarget ?? 50)) * 100)}%`,
                              }}
                            />
                          </span>
                          <span className="race-score">{r.score}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Live previews directly under the game (kept visible to avoid layout shift) */}
                  {mode === 'versus' && multiStep === 'lobby' && (
                    <div
                      ref={previewsRef}
                      className="card"
                      style={{ marginTop: '0.75rem', padding: 10, minHeight: 190 }}
                    >
                      <div className="muted" style={{ fontWeight: 600, marginBottom: 6 }}>
                        Live previews
                      </div>
                      {Object.keys(previews).length === 0 ? (
                        <div className="muted" style={{ fontSize: 12 }}>
                          Waiting for previews… players will appear here when they start.
                        </div>
                      ) : (
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                            gap: 12,
                          }}
                        >
                          {Object.entries(previews).map(([id, p]) => (
                            // The tile is the way into the big view. It was the only spectator UI there
                            // was; now it's a picker for one.
                            <button
                              key={id}
                              className={'preview-pick' + (watching === id ? ' is-on' : '')}
                              aria-pressed={watching === id}
                              onClick={() => setWatching(watching === id ? null : id)}
                              title={
                                watching === id
                                  ? 'Stop watching'
                                  : `Watch ${p.name || 'this player'}`
                              }
                            >
                              <Preview
                                state={p.state}
                                title={`${p.name || 'Player'} — ${
                                  players[id]?.spectate
                                    ? 'Spectating'
                                    : `${p.score}${players[id]?.ready ? ' ✓' : ''}`
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {/* Round results UI */}
                  {mode === 'versus' &&
                    showResults &&
                    roundResults &&
                    roundResults.items.length > 0 && (
                      <div className="card" style={{ marginTop: 8, padding: 10 }}>
                        <div className="muted" style={{ fontWeight: 600, marginBottom: 6 }}>
                          Round results
                        </div>
                        {/* ⚠️ Say so when the round did not reach the leaderboard. The relay has
                            always sent this flag and the client has always thrown it away into a
                            DEV console line, so a discarded round looked exactly like a saved
                            one — which is precisely why nobody noticed that every result played
                            under a claimed handle was going nowhere. A placement you can see is
                            not the same as a score that was kept. */}
                        {/* ⚠️ "the round saved" and "YOUR score saved" are different answers.
                            A claimed handle whose session the relay could not verify is skipped
                            on purpose — that is what stops a stranger posting under your name —
                            and the round still saves around you, so the banner above stays
                            silent. The solo path has always said this out loud ("that name
                            belongs to a member — sign in as them to post under it"); multiplayer
                            had the identical rule and said nothing. */}
                        {roundResults.awarded !== false &&
                          myId &&
                          roundResults.items.some(
                            (it) => it.id === myId && it.credited === false,
                          ) && (
                            <div
                              role="status"
                              className="muted"
                              style={{ fontSize: 12, marginBottom: 6, color: 'var(--accent-2)' }}
                            >
                              ⚠️ Your score wasn’t added to the leaderboard —{' '}
                              <strong style={{ color: 'var(--text)' }}>
                                {profanityFilter.clean((playerName || '').trim() || 'that name')}
                              </strong>{' '}
                              belongs to a member. Sign in as them to post under it.
                            </div>
                          )}
                        {roundResults.awarded === false && (
                          <div
                            role="status"
                            className="muted"
                            style={{ fontSize: 12, marginBottom: 6, color: 'var(--accent-2)' }}
                          >
                            ⚠️ Not saved to the leaderboard — these placements are for this round
                            only.
                            {roundResults.awardedReason ? ` (${roundResults.awardedReason})` : ''}
                          </div>
                        )}
                        {(() => {
                          const items = roundResults.items
                          // Group by place ascending (1, then next occupied place, etc.)
                          const byPlace = new Map<number, typeof items>()
                          for (const it of items) {
                            if (!byPlace.has(it.place)) byPlace.set(it.place, [])
                            byPlace.get(it.place)!.push(it)
                          }
                          const placesSorted = Array.from(byPlace.keys()).sort((a, b) => a - b)
                          const g1 =
                            placesSorted.length > 0 ? byPlace.get(placesSorted[0]) || [] : []
                          const g2 =
                            placesSorted.length > 1 ? byPlace.get(placesSorted[1]) || [] : []
                          const g3 =
                            placesSorted.length > 2 ? byPlace.get(placesSorted[2]) || [] : []
                          const medals = new Map<string, string>()
                          const participantCount = items.length
                          if (participantCount >= 2) {
                            for (const it of g1) medals.set(it.id, '🥇')
                          }
                          if (participantCount >= 3) {
                            if (g1.length > 1) {
                              const aliveNonGold = items.filter((x) => x.place !== 1 && x.score > 0)
                              if (aliveNonGold.length >= 2)
                                for (const it of g2) medals.set(it.id, '🥈')
                            } else {
                              for (const it of g2) medals.set(it.id, '🥈')
                              if (participantCount >= 4 && g2.length === 1)
                                for (const it of g3) medals.set(it.id, '🥉')
                            }
                          }
                          return (
                            <ol style={{ margin: 0, paddingLeft: '1.25rem' }}>
                              {items.map((it) => (
                                <li key={it.id} className="muted">
                                  <strong style={{ color: 'var(--text)' }}>
                                    {profanityFilter.clean(it.name)}
                                  </strong>{' '}
                                  — {it.score} {medals.get(it.id) || ''}
                                </li>
                              ))}
                            </ol>
                          )
                        })()}
                        <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>
                          {isHost
                            ? 'Waiting for all players to Ready… or use Force start to begin now.'
                            : 'Waiting for the host to start the next round…'}
                        </div>
                      </div>
                    )}
                </div>
              )}

              {activeSideTab === 'settings' && (
                <div
                  className="snake-side-body"
                  id={sidePanelId}
                  role="tabpanel"
                  aria-labelledby={`${sideTabsId}-${activeSideAt}`}
                >
                  {/* The game settings used to sit in the toolbar above everything, in a row
                    with the mode switch and the play button. That was fine for two settings
                    and would not have survived speed, win conditions and per-mode rules — a
                    toolbar grows sideways until it wraps into a wall. Here they have a column
                    to grow down, next to the board they affect. */}
                  <div className="controls-group snake-side-settings">
                    {/* Race is a multiplayer rule, so it only appears where it can apply. The host
                      owns it: the relay takes settings from whoever is running the room, and two
                      players disagreeing about whether apples are shared is not a game. */}
                    {mode === 'versus' && (
                      <>
                        <div className="controls-row">
                          <div className="muted group-label">Mode</div>
                          {/* Tron was removed after playtesting — permanent light-cycle walls
                              turned out to be a different game from Snake, and the thing actually
                              wanted was solid bodies, which is its own switch below. Both modes
                              still send `tron: false` so any room left on the old setting is
                              turned off rather than stuck. */}
                          <button
                            className="btn"
                            data-active={!settings.race || undefined}
                            onClick={() => applySettings({ race: false, tron: false })}
                            title="Everyone runs the same course separately"
                          >
                            classic
                          </button>
                          <button
                            className="btn"
                            data-active={settings.race || undefined}
                            onClick={() =>
                              applySettings({
                                race: true,
                                tron: false,
                                raceTarget: settings.raceTarget ?? 25,
                              })
                            }
                            title="Apples are shared — eat one and it's gone for everyone"
                          >
                            race
                          </button>
                        </div>
                        {/* Sits with Others because it decides what those outlines MEAN:
                            scenery, or something that can end your run. */}
                        <div className="controls-row">
                          <div className="muted group-label">Bump into</div>
                          <button
                            className="btn"
                            data-active={!settings.solidBodies || undefined}
                            onClick={() => applySettings({ solidBodies: false })}
                            title="Pass straight through other snakes"
                          >
                            pass through
                          </button>
                          <button
                            className="btn"
                            data-active={settings.solidBodies || undefined}
                            onClick={() => applySettings({ solidBodies: true })}
                            title="Run into another snake and you're out"
                          >
                            crash
                          </button>
                        </div>
                        <div className="controls-row">
                          <div className="muted group-label">Others</div>
                          <button
                            className="btn"
                            data-active={settings.ghosts !== false || undefined}
                            onClick={() => applySettings({ ghosts: true })}
                            title="See everyone else on your board — you pass through them"
                          >
                            ghosts
                          </button>
                          <button
                            className="btn"
                            data-active={settings.ghosts === false || undefined}
                            onClick={() => applySettings({ ghosts: false })}
                            title="Just your own snake"
                          >
                            hidden
                          </button>
                        </div>
                        {settings.race && (
                          <div className="controls-row">
                            <div className="muted group-label">First to</div>
                            {[10, 25, 50, 100].map((n) => (
                              <button
                                key={n}
                                className="btn"
                                data-active={(settings.raceTarget ?? 25) === n || undefined}
                                onClick={() => applySettings({ raceTarget: n })}
                              >
                                {n}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                    {/* Hunger is per-player and needs nothing from the relay, so unlike race
                        and tron it works in solo exactly as it does in a room. */}
                    <div className="controls-row">
                      <div className="muted group-label">Hunger</div>
                      <button
                        className="btn"
                        data-active={!settings.hunger || undefined}
                        onClick={() => applySettings({ hunger: false })}
                        title="No hunger meter"
                      >
                        off
                      </button>
                      <button
                        className="btn"
                        data-active={settings.hunger || undefined}
                        onClick={() =>
                          applySettings({
                            hunger: true,
                            hungerSeconds: settings.hungerSeconds ?? 20,
                          })
                        }
                        title="A meter that drains over time — eat to refill it"
                      >
                        on
                      </button>
                      {settings.hunger &&
                        [3, 5, 8, 12].map((sec) => (
                          <button
                            key={sec}
                            className="btn"
                            data-active={(settings.hungerSeconds ?? 5) === sec || undefined}
                            onClick={() => applySettings({ hungerSeconds: sec })}
                            title={`${sec} seconds from full to empty`}
                          >
                            {sec}s
                          </button>
                        ))}
                    </div>
                    {/* Speed sets where the game STARTS; it still accelerates as you score.
                        Named rather than numbered, because "110ms per tick" is not something
                        anyone wants to reason about mid-game. */}
                    <div className="controls-row">
                      <div className="muted group-label">Speed</div>
                      {(
                        [
                          ['Calm', 170],
                          ['Normal', 110],
                          ['Quick', 80],
                          ['Frantic', 55],
                        ] as Array<[string, number]>
                      ).map(([label, ms]) => (
                        <button
                          key={label}
                          className="btn"
                          data-active={(settings.speedMs ?? 110) === ms || undefined}
                          onClick={() => applySettings({ speedMs: ms })}
                          disabled={mode === 'versus' && conn === 'connected' && !isHost}
                          title={
                            mode === 'versus' && conn === 'connected' && !isHost
                              ? 'Only the host sets the room’s speed'
                              : `Start at ${label.toLowerCase()} pace`
                          }
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {/* Map size. The grid is already a setting the relay validates (10–60), it
                        just had no control — so a room could only ever play on 30. */}
                    <div className="controls-row">
                      <div className="muted group-label">Map</div>
                      {(
                        [
                          ['Small', 16],
                          ['Medium', 24],
                          ['Large', 34],
                          ['Huge', 48],
                        ] as Array<[string, number]>
                      ).map(([label, g]) => (
                        <button
                          key={label}
                          className="btn"
                          data-active={(settings.grid ?? 30) === g || undefined}
                          onClick={() => applySettings({ grid: g })}
                          disabled={mode === 'versus' && conn === 'connected' && !isHost}
                          title={`${g} by ${g} squares`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {/* Map is how many squares; this is how big they're drawn for YOU. Not
                        host-locked and not synced — everyone sets their own. */}
                    <div className="controls-row">
                      <div className="muted group-label">On screen</div>
                      <input
                        className="view-size-range"
                        type="range"
                        min={VIEW_MIN}
                        max={VIEW_MAX}
                        step={20}
                        value={viewSize}
                        onChange={(e) => setViewSize(Number(e.target.value))}
                        aria-label="Board size on screen"
                        title="How big the board is drawn on your screen — just for you"
                      />
                      <span className="muted view-size-value">{boardPx || viewSize}px</span>
                    </div>
                    <div className="controls-row">
                      <div className="muted group-label">Apples</div>
                      {[1, 2, 3, 4].map((n) => (
                        <button
                          key={n}
                          className="btn apple-btn"
                          aria-pressed={settings.apples === n}
                          onClick={() => {
                            const next = { ...settings, apples: n }
                            if (
                              mode === 'versus' &&
                              conn === 'connected' &&
                              (roundActiveRef.current ||
                                countdown != null ||
                                seedCountdownRef.current)
                            ) {
                              setToast('Settings locked during countdown/round')
                              if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
                              toastTimerRef.current = window.setTimeout(
                                () => setToast(null),
                                1500,
                              ) as unknown as number
                              return
                            }
                            setSettings(next)
                            lastSettingsChangeRef.current = Date.now()
                            if (mode === 'versus' && conn === 'connected' && isHost) {
                              try {
                                netRef.current?.send({ type: 'settings', settings: next })
                              } catch {
                                /* noop */
                              }
                            }
                          }}
                          disabled={mode === 'versus' && conn === 'connected' && !isHost}
                          title={
                            mode === 'versus' && conn === 'connected' && !isHost
                              ? 'Locked in multiplayer'
                              : undefined
                          }
                          data-active={settings.apples === n || undefined}
                        >
                          {n}
                        </button>
                      ))}
                      {/* Typed, for when four isn't the number you want. Presets stay because
                          most of the time you just want "a few" and shouldn't have to type. */}
                      <input
                        className="apple-count"
                        type="number"
                        min={1}
                        value={settings.apples}
                        onChange={(e) => {
                          // Bounded by the BOARD, not by an arbitrary number. The old cap of 40
                          // was left here when the relay's was removed, so "no limit" stopped at
                          // 40 with no explanation. One cell has to stay free for the snake.
                          const cells = settings.grid * settings.grid - 1
                          const n = Math.max(
                            1,
                            Math.min(cells, Math.floor(Number(e.target.value) || 1)),
                          )
                          applySettings({ apples: n })
                        }}
                        disabled={mode === 'versus' && conn === 'connected' && !isHost}
                        aria-label="Number of apples"
                      />
                      <div className="muted group-label">Edges</div>
                      {['wrap', 'walls'].map((lab) => (
                        <button
                          key={lab}
                          className="btn"
                          aria-pressed={(settings.passThroughEdges ? 'wrap' : 'walls') === lab}
                          onClick={() => {
                            const nextVal = lab === 'wrap'
                            const next = { ...settings, passThroughEdges: nextVal }
                            if (
                              mode === 'versus' &&
                              conn === 'connected' &&
                              (roundActiveRef.current ||
                                countdown != null ||
                                seedCountdownRef.current)
                            ) {
                              setToast('Settings locked during countdown/round')
                              if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
                              toastTimerRef.current = window.setTimeout(
                                () => setToast(null),
                                1500,
                              ) as unknown as number
                              return
                            }
                            setSettings(next)
                            lastSettingsChangeRef.current = Date.now()
                            if (mode === 'versus' && conn === 'connected' && isHost) {
                              try {
                                netRef.current?.send({ type: 'settings', settings: next })
                              } catch {
                                /* noop */
                              }
                            }
                          }}
                          disabled={mode === 'versus' && conn === 'connected' && !isHost}
                          title={
                            mode === 'versus' && conn === 'connected' && !isHost
                              ? 'Locked in multiplayer'
                              : undefined
                          }
                          data-active={
                            (settings.passThroughEdges ? 'wrap' : 'walls') === lab || undefined
                          }
                        >
                          {lab}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
              {activeSideTab === 'room' && (
                <div
                  className="snake-side-body"
                  id={sidePanelId}
                  role="tabpanel"
                  aria-labelledby={`${sideTabsId}-${activeSideAt}`}
                >
                  {/* The lobby. The `multiStep !== 'landing'` guard it used to carry is gone: the
                    panel around it already only exists past the landing step, and TypeScript
                    pointed out the comparison could no longer be false. */}
                  {mode === 'versus' && (
                    <div
                      className="card"
                      style={{
                        marginTop: 8,
                        padding: 10,
                        maxHeight: 190,
                        overflowY: 'auto',
                        minHeight: 90,
                      }}
                    >
                      <div className="muted" style={{ fontWeight: 600, marginBottom: 6 }}>
                        {multiStep === 'lobby' ? (
                          <>
                            Lobby — <span style={{ color: 'var(--text)' }}>{room || '—'}</span>{' '}
                            <span className="muted" style={{ fontWeight: 400 }}>
                              (connected players: {presence})
                            </span>
                          </>
                        ) : (
                          <>Available lobbies</>
                        )}
                      </div>
                      {(multiStep === 'join' || multiStep === 'create') && (
                        <div style={{ display: 'grid', gap: 8 }}>
                          {rooms.length > 0 ? (
                            <div
                              style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fill, minmax(180px,1fr))',
                                gap: 8,
                              }}
                            >
                              {rooms.map((r) => (
                                <div key={r.id} className="card" style={{ padding: 8 }}>
                                  <div className="muted" style={{ fontWeight: 600 }}>
                                    {r.name || r.id}
                                  </div>
                                  <div className="muted" style={{ fontSize: 12 }}>
                                    ID: {r.id}
                                  </div>
                                  <div className="muted">Players: {r.count}</div>
                                  <div style={{ marginTop: 6 }}>
                                    <button
                                      className="btn"
                                      disabled={joining || conn === 'connecting'}
                                      onClick={() => {
                                        if (joining) return
                                        const rid = r.id
                                        if (room !== rid) setRoom(rid)
                                        setMultiStep('lobby')
                                        if (conn === 'connected') {
                                          netRef.current?.disconnect()
                                          setConn('disconnected')
                                          setJoining(true)
                                          setTimeout(() => connectVs(rid), 50)
                                        } else if (conn === 'disconnected') connectVs(rid)
                                      }}
                                    >
                                      Join
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="muted">No lobbies yet — click Browse to refresh.</div>
                          )}
                        </div>
                      )}
                      {multiStep === 'lobby' && (
                        <div style={{ display: 'grid', gap: 6 }}>
                          {myId && (
                            <div
                              className="muted"
                              style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}
                            >
                              <span>
                                {(players[myId]?.name || playerName || 'You').trim()}{' '}
                                {isHost ? <em>(Host)</em> : null}
                              </span>
                              <span style={{ marginLeft: 12 }}>
                                {spectate ? 'Spectator' : ready ? 'Ready ✓' : 'Not ready'}
                              </span>
                            </div>
                          )}
                          {(() => {
                            const items: Array<{ id: string; name: string; ready?: boolean }> = []
                            for (const [id, p] of Object.entries(players)) {
                              if (id === myId) continue
                              const nameRaw = (p.name || 'Player').trim()
                              items.push({ id, name: nameRaw, ready: p.ready })
                            }
                            return items.map(({ id, name, ready }) => (
                              <div
                                key={id}
                                className="muted"
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  gap: 12,
                                }}
                              >
                                <span>
                                  {name} {hostId === id ? <em>(Host)</em> : null}
                                </span>
                                <span style={{ marginLeft: 12 }}>
                                  {players[id]?.spectate
                                    ? 'Spectator'
                                    : ready
                                      ? 'Ready ✓'
                                      : 'Not ready'}
                                </span>
                              </div>
                            ))
                          })()}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </aside>
          )}
        </div>
      </div>

      {/* Leaderboard */}
      <div className="card" style={{ marginTop: 8, padding: 10 }}>
        {/**
         * ⚠️ TWO LINES, NOT ONE WRAPPING LINE. Seven buttons on one flex row wrapped into three
         * ragged rows on a phone, split mid-group, and left the `|` divider orphaned at the end of
         * a line with nothing to divide. Which board and which period are two questions, so they
         * get a line each and the divider is not needed.
         */}
        <div className="snake-board-head">
          <div className="snake-board-head-top">
            <h3 className="section-title" style={{ margin: 0 }}>
              Top 15
            </h3>
            {/* Which board. Survival, race and tron are not comparable — a race stops the moment
              somebody reaches the target, so its scores are bounded by the target rather than by
              how long anyone survived — and putting them in one column was the thing game_mode
              existed to prevent. Hunger, apple count, grid and speed stay modifiers and do NOT
              split the board: a key per combination shatters one leaderboard into dozens holding
              a single entry each, which stops being a leaderboard. */}
            {BOARD_MODES.map((m) => (
              <button
                key={m}
                className="btn"
                aria-pressed={board === m}
                data-active={board === m || undefined}
                onClick={() => setBoard(m)}
                title={`${BOARD_LABELS[m]} scores`}
              >
                {BOARD_LABELS[m]}
              </button>
            ))}
          </div>

          <div className="snake-board-periods">
            {(
              [
                { k: 'all', label: 'All time' },
                { k: 'month', label: 'This month' },
                { k: 'today', label: 'Today' },
              ] as Array<{ k: LeaderboardPeriod; label: string }>
            ).map((p) => (
              <button
                key={p.k}
                className="btn"
                aria-pressed={!showMine && period === p.k}
                data-active={(!showMine && period === p.k) || undefined}
                onClick={() => {
                  setShowMine(false)
                  setPeriod(p.k)
                }}
              >
                {p.label}
              </button>
            ))}
            <button
              className="btn"
              aria-pressed={showMine}
              data-active={showMine || undefined}
              // A fourth tab, not a toggle. It used to flip, so a second click dropped you
              // back to whichever period was underneath — the three beside it are
              // idempotent, so it read as a bug rather than a feature.
              onClick={() => setShowMine(true)}
              title="Every run you've played, not just your best"
            >
              My runs
            </button>
            {/* ⚠️ No marginLeft:auto spacer. Pushed right, Debug left a hole beside the period
              tabs on a phone and wrapped onto its own line anyway. Ghost rather than solid
              because it is the one control here nobody came for. */}
            <button
              className="btn btn-ghost"
              aria-pressed={showDebug}
              data-active={showDebug || undefined}
              onClick={() => setShowDebug((v) => !v)}
              title="Show debug info"
            >
              Debug
            </button>
          </div>
        </div>
        {myRank != null && (
          <div className="muted" style={{ marginTop: 6 }}>
            Your rank: <strong style={{ color: 'var(--text)' }}>{myRank}</strong>
          </div>
        )}
        {!showMine &&
          myStanding != null &&
          !leaders.some(
            (l) =>
              (l.username || '').trim().toLowerCase() === (playerName || '').trim().toLowerCase(),
          ) && (
            <div className="muted" style={{ marginTop: 6 }}>
              You — <strong style={{ color: 'var(--text)' }}>{myStanding.best}</strong> · #
              {myStanding.rank}
            </div>
          )}
        {showMine ? (
          myScores.length === 0 ? (
            <div className="muted" style={{ marginTop: 6 }}>
              No runs saved under “{profanityFilter.clean((playerName || '').trim() || 'Player')}”
              yet.
            </div>
          ) : (
            <div style={{ marginTop: 6 }}>
              <div className="muted" style={{ marginBottom: 4, fontSize: '0.8rem' }}>
                {myScores.length} run{myScores.length === 1 ? '' : 's'} as{' '}
                <strong style={{ color: 'var(--text)' }}>
                  {profanityFilter.clean((playerName || '').trim())}
                </strong>{' '}
                {/* the true all-time best, not the best of the page we loaded: the list is the
                    most recent runs, so an older personal best sat outside it and the summary
                    under-reported it (225 shown as 98) */}
                · best {Math.max(myStanding?.best ?? 0, ...myScores.map((m) => m.score))}
                {myTrophies && myTrophies.gold + myTrophies.silver + myTrophies.bronze > 0 && (
                  <>
                    {' · '}
                    <span title="Trophies on this board">
                      {myTrophies.gold > 0 && `🥇${myTrophies.gold} `}
                      {myTrophies.silver > 0 && `🥈${myTrophies.silver} `}
                      {myTrophies.bronze > 0 && `🥉${myTrophies.bronze}`}
                    </span>
                  </>
                )}
              </div>
              {/* Grouped by day, and the date is on the HEADING rather than on every run.
                  200 runs each carrying its own "Aug 26" was a wall of repeated dates with the
                  scores lost inside it — the repetition was most of what made it unreadable.
                  Personal best is marked so the eye has somewhere to land. */}
              <div className="snake-runs-scroll">
                {(() => {
                  const best = Math.max(myStanding?.best ?? 0, ...myScores.map((m) => m.score))
                  const byDay = new Map<string, LeaderboardEntry[]>()
                  for (const m of myScores) {
                    const key = new Date(m.date).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })
                    const list = byDay.get(key)
                    if (list) list.push(m)
                    else byDay.set(key, [m])
                  }
                  return Array.from(byDay.entries()).map(([day, runs]) => (
                    <div key={day} className="snake-run-day">
                      <div className="snake-run-day-head">
                        <span style={{ color: 'var(--text)' }}>{day}</span>
                        <span>
                          {runs.length} run{runs.length === 1 ? '' : 's'} · best{' '}
                          {Math.max(...runs.map((r) => r.score))}
                        </span>
                      </div>
                      <ol className="snake-my-runs">
                        {runs.map((m, i) => (
                          <li
                            key={typeof m.id === 'number' ? m.id : day + i}
                            className={'muted' + (m.score === best ? ' is-best' : '')}
                            title={m.score === best ? 'Your best on this board' : undefined}
                          >
                            <strong style={{ color: 'var(--text)' }}>{m.score}</strong>
                            {m.score === best && <span aria-label="personal best">⭐</span>}
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))
                })()}
              </div>
            </div>
          )
        ) : leaders.length === 0 ? (
          <div className="muted" style={{ marginTop: 6 }}>
            No scores yet{period === 'today' ? ' today' : period === 'month' ? ' this month' : ''}—
            be the first!
          </div>
        ) : (
          <div style={{ textAlign: 'center', marginTop: 6 }}>
            <ol
              style={{
                margin: 0,
                paddingLeft: '1.25rem',
                display: 'inline-block',
                textAlign: 'left',
              }}
            >
              {leaders.map((l, i) => (
                <li key={typeof l.id === 'number' ? l.id : i} className="muted">
                  <strong style={{ color: 'var(--text)' }}>
                    {profanityFilter.clean(l.username)}
                  </strong>
                  {/* who that is — shown only for you and your friends; the RPC returns nothing
                      to anyone else, so a stranger sees the handle alone */}
                  {friendNames[(l.username || '').toLowerCase()] &&
                    friendNames[(l.username || '').toLowerCase()] !== l.username && (
                      <span className="muted" style={{ fontSize: '0.82rem' }}>
                        {' '}
                        ({friendNames[(l.username || '').toLowerCase()]})
                      </span>
                    )}{' '}
                  — {l.score}
                  <span className="muted" style={{ marginLeft: 6, fontSize: 12 }}>
                    • Survival • {l.date ? new Date(l.date).toLocaleString() : ''}
                  </span>
                  {typeof l.id === 'number' && trophyMap[l.id] && (
                    <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>
                      {trophyMap[l.id].gold > 0 ? ` 🥇×${trophyMap[l.id].gold}` : ''}
                      {trophyMap[l.id].silver > 0 ? ` 🥈×${trophyMap[l.id].silver}` : ''}
                      {trophyMap[l.id].bronze > 0 ? ` 🥉×${trophyMap[l.id].bronze}` : ''}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {showDebug && (
        <div className="card" style={{ marginTop: 8, padding: 10 }}>
          <div className="muted" style={{ fontWeight: 600, marginBottom: 6 }}>
            Debug Info
          </div>
          {(() => {
            const env = supabaseEnvStatus()
            return (
              <div style={{ display: 'grid', gap: 4, fontSize: 13 }}>
                <div className="muted">
                  Supabase env: URL {env.hasUrl ? '✓' : '×'}, Key {env.hasAnon ? '✓' : '×'}
                </div>
                <div className="muted">Next Player id: {String(debugInfo.nextPlayerId ?? '—')}</div>
                <div className="muted">
                  Last save count: {String(debugInfo.lastSaveCount ?? '—')}
                </div>
                <div className="muted">Host: {isHost ? 'yes' : 'no'}</div>
                <div className="muted">
                  Round active: {roundActiveRef.current ? 'yes' : 'no'}; participants:{' '}
                  {roundParticipantsRef.current.size}; finished: {roundFinishedRef.current.length}
                </div>
                <div className="muted">
                  Last finalize: {debugInfo.lastFinalizeReason ? debugInfo.lastFinalizeReason : '—'}
                </div>
                <div style={{ marginTop: 6 }}>
                  <button
                    className="btn"
                    onClick={async () => {
                      try {
                        const top = await fetchLeaderboard(period, 15)
                        setLeaders(top)
                        const ids = top
                          .map((l) => l.id)
                          .filter((v): v is number => typeof v === 'number')
                        if (ids.length) {
                          const t = await fetchTrophiesFor(ids)
                          setTrophyMap(t)
                        }
                        const next = await getNextPlayerIdNumber()
                        setDebugInfo((d) => ({ ...d, nextPlayerId: next }))
                        setToast('Debug refreshed')
                        if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
                        toastTimerRef.current = window.setTimeout(
                          () => setToast(null),
                          1500,
                        ) as unknown as number
                      } catch {
                        setToast('Refresh failed')
                        if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
                        toastTimerRef.current = window.setTimeout(
                          () => setToast(null),
                          1500,
                        ) as unknown as number
                      }
                    }}
                  >
                    Refresh
                  </button>
                </div>
              </div>
            )
          })()}
        </div>
      )}

      {/* Multiplayer section removed here to avoid duplication (moved near toolbar/canvas) */}
    </div>
  )
}
