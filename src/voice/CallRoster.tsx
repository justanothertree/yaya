import { useEffect, useState } from 'react'
import { getSupabaseClient } from '../finance/client'
import { useVoiceSession } from './useVoiceSession'
import { useFriendsOnToys, useToyNames } from '../lab/social/where'
import { partyMeter } from './voiceSession'
import { loadUsernames } from './callReads'
import { crowdedWord } from './callWords'
import { CouldNotLoad } from '../ui/CouldNotLoad'

/**
 * Who's in the call — the Discord-style member list.
 *
 * A separate panel from the dock on purpose: the dock is a control strip you glance at, this is
 * something you open to look someone up. Usernames are resolved in one batched call rather than
 * per-peer, and a peer who resolves to nobody (a preview/guest session, or profile lookup failing)
 * just loses the two buttons — the row still shows, because "who's talking" matters even then.
 */

type Resolved = { username: string | null }

/**
 * The admin's meter: this call's Realtime messages as seen from here (src/party/meter.ts). It is
 * the measurement the social Lab plan asked for before cursors launch, read off a real call
 * rather than estimated. Read every two seconds while the roster is open, and only then.
 */
function MeterLine() {
  const [r, setR] = useState(() => partyMeter())
  useEffect(() => {
    const t = window.setInterval(() => setR(partyMeter()), 2000)
    return () => window.clearInterval(t)
  }, [])
  if (!r) return null
  const n = (x: number) => x.toLocaleString()
  const top = Object.entries(r.byKind)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => `${k} ${n(v)}`)
    .join(' · ')
  return (
    <p className="muted callroster-meter">
      Realtime from here: {n(r.sent)} sent, {n(r.received)} received
      {r.perMinute !== null && <> · {n(r.perMinute)} a minute</>}
      {top && (
        <>
          <br />
          {top}
        </>
      )}
      <br />
      The call&rsquo;s total is roughly everyone&rsquo;s added up.
    </p>
  )
}

export function CallRoster({
  onClose,
  showMeter = false,
}: {
  onClose: () => void
  /** the admin's Realtime meter */
  showMeter?: boolean
}) {
  const { peers, roomKind, crowded } = useVoiceSession()
  const [names, setNames] = useState<Record<string, Resolved>>({})
  /** ⚠️ a failed lookup took everybody's 👤 and 💬 away exactly as if they were all guests */
  const [namesFailed, setNamesFailed] = useState(false)
  const [namesTry, setNamesTry] = useState(0)
  /* which Lab toy each friend is on — friends only, see src/lab/social/gate.ts */
  const onToys = useFriendsOnToys()
  const toyNames = useToyNames(onToys.length > 0)
  const toyOf = (id: string) => {
    const sub = onToys.find((p) => p.id === id)?.sub
    const name = sub && toyNames?.[sub]
    return sub && name ? { sub, name } : null
  }

  useEffect(() => {
    const ids = peers.map((p) => p.id)
    /* ⚠️ not in the Lounge: a Lounge peer is in the call as the id my_lounge_presence_id() made
       up, never an account, so this could only ever answer "nobody" — and a failed lookup said it
       could not load pages the Lounge exists not to link (found in review) */
    if (!ids.length || roomKind === 'lounge') return
    let live = true
    /* a failure keeps whoever was already known, and says the rest could not be looked up */
    void loadUsernames(getSupabaseClient(), ids).then((r) => {
      if (!live) return
      setNamesFailed(!r.ok)
      if (!r.ok) return
      const next: Record<string, Resolved> = {}
      for (const [id, username] of Object.entries(r.data)) next[id] = { username }
      setNames(next)
    })
    return () => {
      live = false
    }
    // re-resolve when the ROSTER changes, not on every field of every peer (speaking/share churn)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peers.map((p) => p.id).join(','), namesTry, roomKind])

  /** Same flow as the People directory: open (or create) the DM room, then navigate to it. */
  const message = async (username: string) => {
    const { data, error } = await getSupabaseClient().rpc('open_dm', { p_username: username })
    if (!error && data) window.location.hash = '#chat?room=' + data
  }

  const statusWord = (p: (typeof peers)[number]) =>
    p.status === 'connecting'
      ? 'connecting…'
      : p.status === 'reconnecting'
        ? 'reconnecting…'
        : p.status === 'failed'
          ? 'couldn’t connect'
          : p.relayed
            ? 'relayed'
            : null

  return (
    <div className="callroster" role="dialog" aria-label="Who's in the call">
      <div className="callroster-head">
        {/* the number on the dock's button, said in words — what a tap on 👥 6 tells a phone,
            which never shows that button's tooltip */}
        <strong>{peers.length + 1} in this call</strong>
        <button className="btn" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      {/* and why the dock warns from seven: its ⚠ is this panel's button in a big call */}
      {crowded && <p className="callroster-why">⚠ {crowdedWord(peers.length)}</p>}
      <ul className="callroster-list">
        {/* you first, and not clickable to your own profile — the row is about the roster,
            not a redundant link to yourself */}
        <li className="callroster-row">
          <span className={'callroster-dot' + ' is-connected'} aria-hidden />
          <span className="callroster-name">You</span>
        </li>
        {peers.map((p) => {
          const username = names[p.id]?.username
          const status = statusWord(p)
          return (
            <li className="callroster-row" key={p.id}>
              <span
                className={
                  'callroster-dot' +
                  (p.speaking ? ' is-speaking' : p.status === 'connected' ? ' is-connected' : '')
                }
                aria-hidden
              />
              <span className="callroster-name">{p.name}</span>
              {status && <span className="muted callroster-status">{status}</span>}
              {(() => {
                const toy = toyOf(p.id)
                /* a link rather than a button: it is a place, and the address it opens is the
                   same one a copied link to that toy would be */
                return toy ? (
                  <a
                    className="btn callroster-lab"
                    href={`#lab?demo=${encodeURIComponent(toy.sub)}`}
                    aria-label={`Open ${toy.name}, where ${p.name} is`}
                  >
                    🧪 {toy.name}
                  </a>
                ) : null
              })()}
              {username && (
                <span className="callroster-actions">
                  <a
                    className="btn"
                    href={`#profile?u=${encodeURIComponent(username)}`}
                    title="View profile"
                  >
                    👤
                  </a>
                  <button className="btn" onClick={() => void message(username)} title="Message">
                    💬
                  </button>
                </span>
              )}
            </li>
          )
        })}
        {!peers.length && <li className="muted callroster-empty">Nobody else here yet.</li>}
      </ul>
      {namesFailed && peers.length > 0 && (
        <CouldNotLoad what="whose page is whose" onRetry={() => setNamesTry((n) => n + 1)} />
      )}
      {showMeter && <MeterLine />}
    </div>
  )
}
