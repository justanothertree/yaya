// Family "dollar-a-day" investments. Members see their own read-only portfolio (holdings at
// cost + dollars/day, plus current value and gain/loss from the daily price sweep). Admins
// also get "All accounts" (view as any member) and the trades ledger.
import { nameFor } from '../finance/symbolNames'
import { designationPlan } from '../finance/designation'
import { site } from '../config/site'

/** who the member is being told about — see `site.fundOwner` for why it is not a literal */
const fundOwner = site.fundOwner
import { correctionWarning, fullPrecision } from '../finance/correction'
import { accountNumbers, holdingWorth, type AccountNumbers } from '../finance/accountNumbers'
import { DUST_UNITS, DUST_USD } from '../finance/dust'
import { useEffect, useMemo, useRef, useState } from 'react'
import { errText } from '../ui/errText'
import { CouldNotLoad } from '../ui/CouldNotLoad'
import {
  LEDGER_UNREAD,
  answerRead,
  mayWrite,
  startRead,
  tradeStatus,
  wrote,
  type LedgerRead,
} from '../finance/ledgerRead'
import { isAuthDenial } from '../finance/auth'
import {
  fetchMyPortfolio,
  fetchAllPortfolios,
  checkIsAdmin,
  fetchMembers,
  adminCreateAccount,
  adminUpdateAccount,
  adminDeleteAccount,
  adminReassignAccount,
  adminEnableFinance,
  accountReserved,
  aheadBehind,
  portfolioTotals,
  runwayDays,
  assetColor,
  usd,
  fetchMyTrades,
  fetchMyAllocations,
  assignAllocation,
  adminSetPrice,
  fetchPositions,
  setSymbolDesignation,
  correctPosition,
  type AccountPortfolio,
  type Member,
  type Trade,
  type AllocationRow,
  type Position,
} from '../finance/portfolio'
import { DEMO_PORTFOLIO } from '../finance/demoPortfolio'
import {
  fetchMyTimeline,
  fetchFundTimeline,
  demoTimeline,
  type Timeline,
} from '../finance/timeline'
import { PortfolioChart } from './PortfolioChart'
import { TaxView } from './TaxView'

export function Investments({ demo = false }: { demo?: boolean }) {
  const [mine, setMine] = useState<AccountPortfolio[] | null>(null)
  const [all, setAll] = useState<AccountPortfolio[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  /** whether you run the fund could not be read — said, never taken for "no" */
  const [adminFailed, setAdminFailed] = useState(false)
  const [adminRetrying, setAdminRetrying] = useState(false)
  /**
   * Whether the load now on screen is still current — each load puts its own here, so a Retry
   * holds the one it started in and its answer is dropped after a sign-out or once the page has
   * gone. ⚠️ PER LOAD, NOT A "STILL MOUNTED" FLAG: StrictMode runs every cleanup once on mount in
   * dev, so a flag that was only ever cleared stayed false for the life of the page and the Retry
   * hung on "Retrying…" with its answer thrown away (found in review).
   */
  const loadIsLive = useRef<() => boolean>(() => false)

  /**
   * Whether you run the fund, and the fund's view when you do. ⚠️ ITS OWN QUESTION, so its Retry
   * asks only it: Retry once re-ran the whole page load, and a portfolio read failing on that
   * second try replaced the portfolio already on screen with an error card that has no Retry
   * (found in review). A failed check is said, never taken for "not an admin" — see checkIsAdmin.
   */
  async function askAdmin(isLive: () => boolean) {
    const adminRead = await checkIsAdmin()
    if (!isLive()) return
    setAdminFailed(!adminRead.ok)
    const admin = adminRead.ok && adminRead.data
    setIsAdmin(admin)
    if (!admin) return
    const [a, mem] = await Promise.all([fetchAllPortfolios(), fetchMembers()])
    if (!isLive()) return
    setAll(a)
    setMembers(mem)
    fetchFundTimeline().then(
      (t) => isLive() && setTlAll(t),
      () => undefined,
    )
  }

  async function retryAdmin() {
    const isLive = loadIsLive.current
    setAdminRetrying(true)
    try {
      await askAdmin(isLive)
    } catch (e: unknown) {
      /* the admin's own fund reads failing is the page's failure, as it is on a first load */
      if (isLive()) setError(errText(e))
    } finally {
      if (isLive()) setAdminRetrying(false)
    }
  }
  const [mode, setMode] = useState<'mine' | 'all' | 'trades' | 'tax'>('mine')
  const [error, setError] = useState<string | null>(null)
  /** the error is "you are not signed in", so the card offers the way back rather than just words */
  const [expired, setExpired] = useState(false)
  const [tl, setTl] = useState<Timeline | null>(null)
  const [tlAll, setTlAll] = useState<Timeline | null>(null)

  const reloadAll = async () => {
    setAll(await fetchAllPortfolios())
  }

  useEffect(() => {
    /* ⚠️ A LOAD STARTS WITH THE ADMIN QUESTION UNANSWERED. Signing out keeps this same component
       and flips `demo`, so what the signed-in load knew — a failure notice, or the fund view with
       every member's account in it — carried straight onto the signed-out sample page. */
    setAdminFailed(false)
    setAdminRetrying(false)
    setIsAdmin(false)
    setAll(null)
    setMembers([])
    setTlAll(null)
    setMode('mine')
    let alive = true
    loadIsLive.current = () => alive
    if (demo) {
      setMine(DEMO_PORTFOLIO)
      setTl(demoTimeline())
      return () => {
        alive = false
      }
    }
    void (async () => {
      try {
        const admin = askAdmin(() => alive)
        /* heard here as well as awaited below: when the portfolio read throws first, nothing
           reaches the `await`, and a fund read failing after that was an unhandled rejection */
        admin.catch(() => undefined)
        const m = await fetchMyPortfolio()
        if (!alive) return
        setMine(m)
        // the chart is a bonus — never block the page on it
        fetchMyTimeline().then(
          (t) => alive && setTl(t),
          () => undefined,
        )
        await admin
      } catch (e: unknown) {
        if (!alive) return
        /* The client is already ending a dead session behind us (see finance/client.ts); this is
           only what the page says in the beat before the UI drops to signed-out. */
        const gone = isAuthDenial(e)
        setError(
          gone ? 'Your session has ended — sign in again to see your portfolio.' : errText(e),
        )
        setExpired(gone)
      }
    })()
    return () => {
      alive = false
    }
  }, [demo])

  /**
   * ⚠️ THE ONE-ACCOUNT MEMBER VIEW IS ITS OWN LAYOUT, AND THE ROOM HAS TO KNOW.
   *
   * `.inv-solo` is what turns this section into the two-column grid at desktop widths and caps
   * its width — and it can only be decided here, because only here is it known that there is
   * exactly one account to lay out. Everything else in the room (the 33-row admin list, the
   * trades ledger, the reconcile table) wants the full page width and a single column.
   *
   * ⚠️ Nothing is derived from `solo` except the layout. The cards below read the account.
   */
  const solo = mode === 'mine' && mine?.length === 1 ? mine[0] : null

  return (
    <section className={solo ? 'grid inv-solo' : 'grid'} style={{ gap: '1rem' }}>
      <header className="card inv-span" style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', flexWrap: 'wrap' }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            Investments
          </h2>
          {/* ⚠️ gated on `!error` like the body they switch: the admin question is its own read,
              so its yes can land after the page has failed, and these led to an empty body */}
          {isAdmin && !error && (
            <span style={{ display: 'inline-flex', gap: '0.35rem', marginLeft: 'auto' }}>
              {/**
               * ⚠️ "My portfolio" for an admin who owns every account is the SAME LIST as "All
               * accounts", which is exactly how it was reported: "my portfolio isn't showing my
               * portfolio and it has its own 'set aside' which I don't understand". It never
               * meant his own investments — it means "family accounts assigned to me", and
               * while nothing has been handed over that is all of them.
               *
               * Named for what it holds. A member never sees these tabs at all (they are inside
               * the isAdmin gate), so nobody else is affected by the wording.
               */}
              <ModeBtn active={mode === 'mine'} onClick={() => setMode('mine')}>
                Accounts you hold{mine ? ` (${mine.length})` : ''}
              </ModeBtn>
              <ModeBtn active={mode === 'all'} onClick={() => setMode('all')}>
                All accounts{all ? ` (${all.length})` : ''}
              </ModeBtn>
              <ModeBtn active={mode === 'trades'} onClick={() => setMode('trades')}>
                Trades
              </ModeBtn>
              {/* Yours, not theirs. You pay the tax on every family sale, so this asks the one
                  question the rest of the page cannot: what would selling cost ME. */}
              <ModeBtn active={mode === 'tax'} onClick={() => setMode('tax')}>
                Tax
              </ModeBtn>
            </span>
          )}
        </div>
        <p className="muted" style={{ margin: 0 }}>
          {demo
            ? 'A sample of the dollar-a-day fund — each account gets $1/day, invested and split across holdings. This is example data.'
            : mode === 'tax'
              ? 'What is long-term, what is not, and what selling today would cost you. Yours alone — a member never sees this.'
              : mode === 'all'
                ? 'Every family account — expand one to see exactly what that member sees.'
                : mode === 'trades'
                  ? 'Every trade you’ve made — what’s allocated to the family fund and what’s still yours. Expand a trade to assign shares.'
                  : isAdmin
                    ? 'The family accounts assigned to you. While none have been handed over, that is every one of them — this is not your own personal investing, which lives in Admin → Reconcile.'
                    : 'Your dollar-a-day portfolio — what’s been invested for you, what it’s worth now, and how it’s allocated.'}
        </p>
      </header>

      {demo && (
        <article
          className="card inv-span"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
            flexWrap: 'wrap',
            borderColor: 'var(--accent,#7c6af7)',
          }}
        >
          <span style={{ fontSize: '1.1rem' }}>🔎</span>
          <span style={{ fontWeight: 700 }}>Demo</span>
          <span className="muted" style={{ fontSize: '0.88rem' }}>
            Sample data — sign in to track your family’s real fund.
          </span>
          <a
            className="btn"
            href="#signin"
            style={{
              marginLeft: 'auto',
              fontSize: '0.82rem',
              background: 'var(--accent,#7c6af7)',
              color: 'var(--btn-text)',
              borderColor: 'transparent',
            }}
          >
            Sign in
          </a>
        </article>
      )}

      {adminFailed && !error && (
        <article className="card inv-span">
          <CouldNotLoad
            what="part of this page"
            onRetry={() => void retryAdmin()}
            retrying={adminRetrying}
          />
        </article>
      )}

      {error && (
        <article
          className="card inv-span"
          style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}
        >
          <p style={{ margin: 0, color: 'var(--accent-2)' }}>{error}</p>
          {expired && (
            <a
              className="btn"
              href="#signin"
              style={{
                background: 'var(--accent,#7c6af7)',
                color: 'var(--btn-text)',
                borderColor: 'transparent',
              }}
            >
              Sign in
            </a>
          )}
        </article>
      )}

      {/**
       * ⚠️ AN ERROR ENDS THE LOADING, rather than sitting above it.
       *
       * `accounts === null` means "not here yet" and drives a "Loading your portfolio…" card, but
       * a failed load leaves it null forever — so the page showed the reason it could not load in
       * red and, directly underneath, claimed to still be loading. Two states that contradict
       * each other, and the spinner is the more believable one, so it reads as a page that has
       * hung rather than one that has something to tell you.
       */}
      {error ? null : mode === 'mine' ? (
        solo ? (
          /* the headline, the chart and what they own, as three cards this grid can arrange */
          <SoloAccount account={solo} timeline={tl} />
        ) : (
          <>
            {/* the roll-up banner is for multi-account views; one account says it all itself */}
            {mine && mine.length > 1 && <ScheduleSummary accounts={mine} />}
            {/**
             * ⚠️ ONE CHART, ALL THE ACCOUNTS — AND IT USED TO CLAIM OTHERWISE BY OMISSION
             * (review §2.4). `get_my_timeline` returns the caller's accounts COMBINED, and every
             * collapsed row below renders that same combined series, so a parent looking at three
             * children saw one line titled "Your fund over time" and no hint that it was all
             * three added together. The title says which it is now; splitting the series per
             * account is a bigger change and is named in OPEN-DECISIONS rather than guessed at.
             */}
            {tl && tl.events.length > 0 && (
              <PortfolioChart
                timeline={tl}
                title={
                  mine && mine.length > 1
                    ? `All ${mine.length} accounts over time`
                    : 'Your fund over time'
                }
              />
            )}
            {/* null (loading) and empty both have states of their own in here */}
            <PortfolioList accounts={mine} own timeline={tl} />
          </>
        )
      ) : mode === 'trades' ? (
        <TradesLedger accounts={all} />
      ) : mode === 'tax' ? (
        <TaxView />
      ) : (
        <>
          {all && all.length > 0 && <ScheduleSummary accounts={all} />}
          {tlAll && tlAll.events.length > 0 && (
            <PortfolioChart timeline={tlAll} title="Whole fund over time" />
          )}
          <AllAccounts accounts={all} members={members} onChanged={reloadAll} timeline={tlAll} />
        </>
      )}
    </section>
  )
}

function ModeBtn({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      className="btn"
      onClick={onClick}
      aria-pressed={active}
      style={{
        fontSize: '0.82rem',
        background: active ? 'var(--accent,#7c6af7)' : 'transparent',
        color: active ? 'var(--btn-text)' : 'inherit',
        borderColor: active ? 'transparent' : undefined,
      }}
    >
      {children}
    </button>
  )
}

export function PortfolioList({
  accounts,
  own,
  timeline,
}: {
  accounts: AccountPortfolio[] | null
  own?: boolean
  timeline?: Timeline | null
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  if (accounts === null) {
    return (
      <article className="card" aria-busy>
        Loading your portfolio…
      </article>
    )
  }
  if (accounts.length === 0) {
    return (
      <article className="card">
        <p className="muted" style={{ margin: 0 }}>
          {/* ⚠️ IT SAYS WHAT TO DO, rather than describing the vacuum (review §3.2). "Once an
              account is set up for you" is passive about a thing somebody has to actually do, and
              gives no clue who. The name is a constant rather than a literal so another family
              can change one line — see `fundOwner`. */}
          {own
            ? `No account yet — ask ${fundOwner} to set one up for you, and your holdings will show here.`
            : 'No accounts.'}
        </p>
      </article>
    )
  }
  // One card renders open; the rest are compact rows (33 full cards would scroll forever).
  if (accounts.length === 1) return <AccountCard account={accounts[0]} timeline={timeline} />
  return (
    <article className="card" style={{ display: 'grid', gap: '0.5rem' }}>
      {accounts.map((a) => {
        const open = expanded === a.id
        const ab = aheadBehind(a)
        return (
          <div key={a.id}>
            <button
              className="inv-acct"
              onClick={() => setExpanded(open ? null : a.id)}
              aria-expanded={open}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: '0.6rem',
                flexWrap: 'wrap',
                textAlign: 'left',
                padding: '0.5rem 0.7rem',
                background: 'var(--b1,rgba(127,127,127,0.06))',
                border: '1px solid var(--border, rgba(127,127,127,0.2))',
                borderRadius: 8,
                cursor: 'pointer',
                color: 'inherit',
              }}
            >
              <span style={{ opacity: 0.6, fontSize: '0.8rem' }}>{open ? '▾' : '▸'}</span>
              <span style={{ fontWeight: 700 }}>{a.name || 'Account'}</span>
              {a.dollarPerDay > 0 && (
                <span className="muted" style={{ fontSize: '0.76rem' }}>
                  {usd(a.dollarPerDay)}/day
                </span>
              )}
              {ab != null && (
                <span
                  className="cz-num"
                  style={{ fontSize: '0.76rem', color: ab >= 0 ? 'var(--gain)' : 'var(--loss)' }}
                >
                  {ab >= 0 ? '+' : '−'}
                  {usd(Math.abs(ab))}
                </span>
              )}
              <span className="cz-num" style={{ marginLeft: 'auto', fontWeight: 700 }}>
                {usd(accountReserved(a))}
              </span>
            </button>
            {open && (
              <div style={{ marginTop: '0.4rem' }}>
                <AccountCard account={a} timeline={timeline} />
              </div>
            )}
          </div>
        )
      })}
    </article>
  )
}

// Admin: manage every account — create (link to a member, set $/day + start), edit, delete, and
// expand any row to "view as" (the full member card).
function AllAccounts({
  accounts,
  members,
  onChanged,
  timeline,
}: {
  accounts: AccountPortfolio[] | null
  members: Member[]
  onChanged: () => Promise<void>
  timeline?: Timeline | null
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState('')
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkVal, setBulkVal] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkMsg, setBulkMsg] = useState<string | null>(null)

  if (accounts === null) {
    return (
      <article className="card" aria-busy>
        Loading all accounts…
      </article>
    )
  }

  const totalDaily = accounts.reduce((s, a) => s + a.dollarPerDay, 0)
  const totalReserved = accounts.reduce((s, a) => s + accountReserved(a), 0)
  const people = new Set(accounts.map((a) => a.ownerUserId).filter(Boolean)).size
  const openSlots = accounts.filter((a) => !a.ownerName && !a.ownerUsername).length
  const q = query.trim().toLowerCase()
  const filtered = q
    ? accounts.filter((a) =>
        [a.name, a.ownerName, a.ownerUsername].some((v) => (v ?? '').toLowerCase().includes(q)),
      )
    : accounts

  async function applyBulk() {
    const v = Number(bulkVal)
    if (!accounts || !Number.isFinite(v) || v < 0) return
    setBulkBusy(true)
    setBulkMsg(null)
    try {
      for (const a of accounts) await adminUpdateAccount(a.id, a.name ?? '', v, a.startDate || null)
      await onChanged()
      setBulkMsg(
        `✓ Set all ${accounts.length} account${accounts.length === 1 ? '' : 's'} to ${usd(v)}/day`,
      )
      setBulkVal('')
      setBulkOpen(false)
    } catch (e) {
      setBulkMsg(errText(e))
    } finally {
      setBulkBusy(false)
    }
  }

  return (
    <article className="card" style={{ display: 'grid', gap: '0.5rem' }}>
      {/* fund-wide config summary */}
      <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
        <Stat label="Accounts" value={String(accounts.length)} />
        <Stat label="People linked" value={`${people}${openSlots ? ` · ${openSlots} open` : ''}`} />
        <Stat label="Promised / day" value={`${usd(totalDaily)}`} />
        <Stat label="Reserved total" value={usd(totalReserved)} color="var(--gain)" />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find an account or person…"
          style={{ padding: '0.4rem 0.6rem', flex: '1 1 12rem', minWidth: 0 }}
        />
        <button
          className="btn btn-ghost"
          onClick={() => {
            setBulkOpen((b) => !b)
            setBulkMsg(null)
          }}
          style={{ fontSize: '0.8rem' }}
          aria-expanded={bulkOpen}
        >
          {bulkOpen ? '✕' : '⚙️ Set $/day for all'}
        </button>
        <button
          className="btn"
          onClick={() => {
            setCreating((c) => !c)
            setEditingId(null)
          }}
          style={{
            fontSize: '0.82rem',
            background: creating ? 'transparent' : 'var(--accent,#7c6af7)',
            color: creating ? 'inherit' : '#fff',
            borderColor: creating ? undefined : 'transparent',
          }}
        >
          {creating ? '✕ Cancel' : '➕ New account'}
        </button>
      </div>

      {bulkOpen && (
        <div
          style={{
            display: 'flex',
            gap: '0.5rem',
            alignItems: 'center',
            flexWrap: 'wrap',
            padding: '0.6rem 0.7rem',
            border: '1px solid var(--border, rgba(127,127,127,0.25))',
            borderRadius: 8,
          }}
        >
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            Promise every account
          </span>
          <span style={{ fontWeight: 700 }}>$</span>
          <input
            value={bulkVal}
            onChange={(e) => setBulkVal(e.target.value)}
            type="number"
            min="0"
            step="0.01"
            placeholder="1.00"
            autoFocus
            style={{ padding: '0.35rem 0.5rem', width: '6rem' }}
          />
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            /day — overwrites all {accounts.length}
          </span>
          <button
            className="btn"
            onClick={() => void applyBulk()}
            disabled={bulkBusy || !bulkVal || !Number.isFinite(Number(bulkVal))}
            style={{
              background: 'var(--accent,#7c6af7)',
              color: 'var(--btn-text)',
              borderColor: 'transparent',
            }}
          >
            {bulkBusy ? 'Applying…' : 'Apply to all'}
          </button>
        </div>
      )}
      {bulkMsg && (
        <p className="muted" style={{ margin: 0, fontSize: '0.8rem' }}>
          {bulkMsg}
        </p>
      )}

      {creating && (
        <AccountForm
          members={members}
          onSaved={async () => {
            setCreating(false)
            await onChanged()
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      {accounts.length === 0 && !creating && (
        <p className="muted" style={{ margin: 0 }}>
          No family accounts yet — create one above.
        </p>
      )}
      {accounts.length > 0 && filtered.length === 0 && (
        <p className="muted" style={{ margin: 0 }}>
          No account matches “{query}”.
        </p>
      )}

      {filtered.map((a) => {
        const open = expanded === a.id
        const editing = editingId === a.id
        const linked = !!(a.ownerName || a.ownerUsername)
        const owner = a.ownerName || (a.ownerUsername ? `@${a.ownerUsername}` : 'Open slot')
        return (
          <div key={a.id}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                flexWrap: 'wrap',
                padding: '0.5rem 0.7rem',
                background: 'var(--b1,rgba(127,127,127,0.06))',
                border: '1px solid var(--border, rgba(127,127,127,0.2))',
                borderRadius: 8,
              }}
            >
              <button
                className="inv-acct"
                onClick={() => setExpanded(open ? null : a.id)}
                aria-expanded={open}
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.6rem',
                  flexWrap: 'wrap',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'inherit',
                }}
              >
                <span style={{ opacity: 0.6, fontSize: '0.8rem' }}>{open ? '▾' : '▸'}</span>
                <span style={{ fontWeight: 700 }}>{a.name || 'Account'}</span>
                <span
                  className={linked ? 'muted' : undefined}
                  style={{
                    fontSize: '0.74rem',
                    ...(linked
                      ? {}
                      : {
                          color: 'var(--accent,#7c6af7)',
                          border: '1px solid rgba(124,106,247,0.4)',
                          borderRadius: 10,
                          padding: '1px 8px',
                        }),
                  }}
                >
                  {linked ? owner : '◇ open slot'}
                </span>
                {a.dollarPerDay > 0 && (
                  <span className="muted" style={{ fontSize: '0.76rem' }}>
                    · {usd(a.dollarPerDay)}/day
                  </span>
                )}
                <span className="cz-num" style={{ marginLeft: 'auto', fontWeight: 700 }}>
                  {usd(accountReserved(a))}
                </span>
              </button>
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setEditingId(editing ? null : a.id)
                  setExpanded(null)
                }}
                style={{ fontSize: '0.74rem' }}
              >
                {editing ? 'Close' : 'Edit'}
              </button>
            </div>
            {editing && (
              <AccountForm
                account={a}
                members={members}
                onSaved={async () => {
                  setEditingId(null)
                  await onChanged()
                }}
                onCancel={() => setEditingId(null)}
                onDeleted={async () => {
                  setEditingId(null)
                  await onChanged()
                }}
              />
            )}
            {open && (
              <div style={{ marginTop: '0.4rem' }}>
                <AccountCard account={a} timeline={timeline} />
              </div>
            )}
          </div>
        )
      })}
    </article>
  )
}

// Create or edit a family account. BOTH modes show the member picker — in edit mode, changing it
// hands the account over (holdings and all) via adminReassignAccount and enables finance for the
// new owner. The comment here used to say edit mode kept the owner, which was wrong and would
// send you hunting for a feature that already exists.
function AccountForm({
  account,
  members,
  onSaved,
  onCancel,
  onDeleted,
}: {
  account?: AccountPortfolio
  members: Member[]
  onSaved: () => Promise<void>
  onCancel: () => void
  onDeleted?: () => Promise<void>
}) {
  const isEdit = !!account
  const [ownerUid, setOwnerUid] = useState(account?.ownerUserId ?? members[0]?.userId ?? '')
  const [name, setName] = useState(account?.name ?? '')
  const [dpd, setDpd] = useState(account ? String(account.dollarPerDay || '') : '')
  const [start, setStart] = useState(account?.startDate ?? '')
  const [busy, setBusy] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  // non-fatal problems: the save worked, something alongside it did not
  const [warn, setWarn] = useState<string | null>(null)

  async function save(e: React.FormEvent) {
    /**
     * Turning the Investments feature on for the new owner is deliberately NON-FATAL — the account
     * itself is the point, and failing the whole save because a flag did not flip would be worse.
     *
     * But it used to be `.catch(() => {})`, which is different from non-fatal: it was SILENT. The
     * member ends up owning an account they cannot see, and the person who handed it over gets no
     * hint why. That is a bad trade when 33 accounts are about to be handed out one at a time.
     *
     * So the save still succeeds, and says what did not happen.
     */
    async function enableFinanceOrWarn(uid: string) {
      try {
        await adminEnableFinance(uid)
      } catch (e) {
        setWarn(
          `Account saved, but Investments could not be switched on for them` +
            /* a Supabase error is not an Error instance, so the reason was being dropped here
               in the one place somebody most needs it — see errText */
            ` (${errText(e, 'reason unknown')}). ` +
            `They will not see the page until it is enabled from Admin → Members.`,
        )
      }
    }

    e.preventDefault()
    setBusy(true)
    setErr(null)
    setWarn(null)
    try {
      if (isEdit) {
        await adminUpdateAccount(account.id, name, Number(dpd) || 0, start || null)
        // owner changed → hand the account (holdings and all) to the new member
        if (ownerUid && ownerUid !== (account.ownerUserId ?? '')) {
          await adminReassignAccount(account.id, ownerUid)
          await enableFinanceOrWarn(ownerUid)
        }
      } else {
        await adminCreateAccount(ownerUid, name, Number(dpd) || 0, start || null)
        await enableFinanceOrWarn(ownerUid)
      }
      await onSaved()
    } catch (e2: unknown) {
      setErr(errText(e2))
    } finally {
      setBusy(false)
    }
  }

  async function del() {
    if (!account || !onDeleted) return
    setBusy(true)
    setErr(null)
    try {
      await adminDeleteAccount(account.id)
      await onDeleted()
    } catch (e2: unknown) {
      setErr(errText(e2))
    } finally {
      setBusy(false)
    }
  }

  const field: React.CSSProperties = { padding: '0.4rem 0.6rem' }
  return (
    <form
      onSubmit={(e) => void save(e)}
      style={{
        display: 'grid',
        gap: '0.6rem',
        padding: '0.7rem',
        margin: '0.4rem 0',
        border: '1px solid var(--border, rgba(127,127,127,0.25))',
        borderRadius: 8,
      }}
    >
      <div
        style={{
          display: 'grid',
          gap: '0.6rem',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
        }}
      >
        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            Member{isEdit ? ' (change to hand this account over)' : ''}
          </span>
          <select value={ownerUid} onChange={(e) => setOwnerUid(e.target.value)} style={field}>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.displayName || (m.username ? '@' + m.username : m.userId.slice(0, 8))}
                {m.role ? ` · ${m.role}` : ''}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            Account name
          </span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. College Fund"
            style={field}
          />
        </label>
        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            $/day promised
          </span>
          <input
            value={dpd}
            onChange={(e) => setDpd(e.target.value)}
            type="number"
            min="0"
            step="0.01"
            placeholder="0"
            style={field}
          />
        </label>
        <label style={{ display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            Start date
          </span>
          <input
            value={start}
            onChange={(e) => setStart(e.target.value)}
            type="date"
            style={field}
          />
        </label>
      </div>
      {err && <p style={{ margin: 0, color: 'var(--accent-2)', fontSize: '0.82rem' }}>{err}</p>}
      {warn && (
        <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
          ⚠️ {warn}
        </p>
      )}
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          className="btn"
          type="submit"
          disabled={busy || !name.trim() || (!isEdit && !ownerUid)}
          style={{
            background: 'var(--accent,#7c6af7)',
            color: 'var(--btn-text)',
            borderColor: 'transparent',
          }}
        >
          {busy ? 'Saving…' : isEdit ? 'Save changes' : 'Create account'}
        </button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        {isEdit && onDeleted && (
          <span
            style={{
              marginLeft: 'auto',
              display: 'inline-flex',
              gap: '0.4rem',
              alignItems: 'center',
            }}
          >
            {confirmDel ? (
              <>
                <span style={{ fontSize: '0.78rem', color: 'var(--loss)' }}>
                  Delete this account?
                </span>
                <button
                  className="btn"
                  type="button"
                  onClick={() => void del()}
                  disabled={busy}
                  style={{
                    background: '#e5484d',
                    color: '#fff',
                    borderColor: 'transparent',
                    fontSize: '0.78rem',
                  }}
                >
                  Yes, delete
                </button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => setConfirmDel(false)}
                  style={{ fontSize: '0.78rem' }}
                >
                  No
                </button>
              </>
            ) : (
              <button
                className="btn btn-ghost"
                type="button"
                onClick={() => setConfirmDel(true)}
                style={{
                  color: 'var(--loss)',
                  borderColor: 'rgba(244,107,107,0.5)',
                  fontSize: '0.78rem',
                }}
              >
                🗑 Delete
              </button>
            )}
          </span>
        )}
      </div>
    </form>
  )
}

/**
 * ⚠️ THE MEMBER'S OWN SURFACE IS THREE CARDS, AND IT IS A DIFFERENT COMPONENT FROM THE NESTED ONE.
 *
 * `AccountCard` below is one card holding everything, which is correct where it sits INSIDE
 * another card — an expanded row in the multi-account list, or an admin's "view as". The surface
 * a family member actually reads is this one: the headline, then the chart, then what they own,
 * as three siblings in the room's own grid. That is what buys the two-column desktop layout —
 * nested, the chart cannot get beside the holdings because they are in the same box.
 *
 * ⚠️ IT RETURNS A FRAGMENT ON PURPOSE. The three cards are direct children of `.inv-solo`, which
 * is the grid; a wrapper `div` here would make them grandchildren and the two-column rule would
 * have nothing to lay out.
 *
 * ⚠️ AND THE NUMBERS ARE DERIVED ONCE, HERE. Two of the three cards need the same total, the same
 * price series and the same per-holding basis. Deriving them in each is two answers to one
 * question, which is the bug this fund's money math has produced four times — see
 * finance/accountNumbers.ts.
 */
export function SoloAccount({
  account,
  timeline,
}: {
  account: AccountPortfolio
  timeline?: Timeline | null
}) {
  const n = useMemo(() => accountNumbers(account, timeline), [account, timeline])
  /* the chart is a bonus and lands after the page does — see fetchMyTimeline above */
  const charted = !!timeline && timeline.events.length > 0
  /* how many accounts the fund is split between, from the data rather than a literal 33 */
  const fundSize = timeline?.accounts.length ?? 0
  return (
    <>
      <article className="card inv-span" style={{ display: 'grid', gap: '0.9rem' }}>
        <AccountHero account={account} n={n} />
      </article>
      {/**
       * ⚠️ WHAT IS THIS AND WHY IS IT MINE (review §2.2). The card answered "how much" in four
       * figures and never once said what the thing was. A child opening it saw a balance with no
       * account of where it came from, and the ① panel — which does explain — is a thing you
       * have to know to go looking for.
       *
       * The fund size comes from the timeline rather than a literal 33, so it stays true as
       * people join and stays generic for another family; the name is `site.fundOwner` for the
       * same reason.
       */}
      {/**
       * ⚠️ "SPLIT EVENLY BETWEEN 1 OF YOU" IS WHAT IT SAID FIRST, and it was true. The fund
       * size is read from the timeline rather than hard-coded, so a family of one gets 1 — a
       * sentence that is accurate, absurd, and would only ever have been seen by the one person
       * least able to tell it was a bug. Found by reading the workbench, whose fixture has a
       * single account; the live fund has 33, so nothing on this site would have shown it.
       */}
      {fundSize > 0 && (
        <p className="muted inv-model-line">
          Part of the family fund: {fundOwner} puts in {usd(account.dollarPerDay)} a day for you
          {fundSize > 1 ? `, and family buys are split evenly between ${fundSize} of you.` : '.'}
        </p>
      )}
      {timeline && timeline.events.length > 0 && (
        <PortfolioChart timeline={timeline} title="Your fund over time" />
      )}
      {/* with no chart there is no second column to balance, so the holdings take the width */}
      <article
        className={charted ? 'card' : 'card inv-span'}
        style={{ display: 'grid', gap: '0.6rem' }}
      >
        <AccountHoldings n={n} account={account} heading="What you own" />
      </article>
    </>
  )
}

/**
 * ⚠️ Exported for the DEV-only workbench at `#dev-investments`, and used for every NESTED view —
 * an expanded row in the multi-account list, and the admin's "view as any member". One card,
 * because it renders inside one.
 *
 * This is the content a family member reads, and it was the hardest thing on the site to look at:
 * it needs a real member session, and it only renders on the ONE-account path that Evan's own
 * admin view never takes. Two family-facing bugs survived in here for exactly that reason — a
 * member's cash balance appearing nowhere, and an info panel saying ahead/behind compared the
 * value. Both were minutes of work once they could be seen.
 *
 * ⚠️ THE HEADING IS NOT "WHAT YOU OWN" HERE. In the admin's view-as this is somebody else's
 * account, and second person about another person's money is the kind of small wrongness that
 * makes a reader distrust the figures beside it.
 */
export function AccountCard({
  account,
  timeline,
}: {
  account: AccountPortfolio
  timeline?: Timeline | null
}) {
  const n = useMemo(() => accountNumbers(account, timeline), [account, timeline])
  return (
    <article className="card" style={{ display: 'grid', gap: '0.9rem' }}>
      <AccountHero account={account} n={n} />
      <AccountHoldings n={n} account={account} heading="Holdings" />
    </article>
  )
}

/** The headline card: what it is worth, what went in, and whether the promise is being kept. */
function AccountHero({ account, n }: { account: AccountPortfolio; n: AccountNumbers }) {
  const [showInfo, setShowInfo] = useState(false)
  const up = (n.gain?.dollars ?? 0) >= 0
  return (
    <>
      {/* header */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0 }}>{account.name || 'Account'}</h3>
        {account.dollarPerDay > 0 && (
          <span
            style={{
              fontSize: '0.78rem',
              fontWeight: 700,
              background: 'rgba(124,106,247,0.14)',
              color: 'var(--accent,#7c6af7)',
              border: '1px solid rgba(124,106,247,0.4)',
              borderRadius: 12,
              padding: '2px 9px',
            }}
          >
            {usd(account.dollarPerDay)}/day
          </span>
        )}
        {/* ⚠️ A CLASS SO A PHONE CAN MAKE IT BIGGER. The padding here is inline, and inline
            beats a stylesheet — but a min-height is a different property, so the rule on
            `.inv-info` can raise the target without touching the look it was given. Measured at
            375 it was 20px tall, seven times over, one per account.

            ⚠️ AND A NAME, not just a tooltip. Its label was a circled i and a `title`, and a
            title is a thing that does not exist on a touch screen — the rule the games bar
            already follows. aria-expanded carries the open state, so the name stays put. */}
        <button
          className="btn btn-ghost inv-info"
          onClick={() => setShowInfo((s) => !s)}
          aria-expanded={showInfo}
          aria-label="What do these numbers mean?"
          title="What do these numbers mean?"
          style={{ marginLeft: 'auto', fontSize: '0.82rem', padding: '0.1rem 0.5rem' }}
        >
          {showInfo ? '✕' : 'ⓘ'}
        </button>
      </div>

      {/* hero: the one number that matters, with today's move beside it */}
      <div style={{ display: 'grid', gap: '0.25rem' }}>
        <span
          className="muted"
          style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}
        >
          Worth today
        </span>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.7rem', flexWrap: 'wrap' }}>
          <span className="cz-num" style={{ fontWeight: 800, fontSize: '2rem', lineHeight: 1 }}>
            {usd(n.total)}
          </span>
          {/* "today" is really "between the last two price captures", so once the feed stops it
              is labelling a days-old move as today's. Hide it rather than caption it: a wrong
              number with a footnote is still a wrong number. */}
          {!n.pricesStale && n.dayChange != null && Math.abs(n.dayChange) >= 0.005 && (
            <span
              className="cz-num"
              style={{ fontWeight: 700, color: n.dayChange >= 0 ? 'var(--gain)' : 'var(--loss)' }}
            >
              {n.dayChange >= 0 ? '▲ +' : '▼ −'}
              {usd(Math.abs(n.dayChange))} today
            </span>
          )}
        </div>
        {/* Sits under the number it qualifies, not behind the ⓘ — a stale "worth today" is
            something you need told, not something you have to go asking about. */}
        {n.pricesStale && n.pricedAsOf && (
          <span
            style={{
              fontSize: '0.76rem',
              fontWeight: 600,
              color: '#e0a33e',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
            }}
            title="The price feed hasn't refreshed. The value above is from the date shown, not right now."
          >
            <span aria-hidden>⚠</span>
            Prices haven’t updated since{' '}
            {new Date(n.pricedAsOf).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            })}
          </span>
        )}
        {/**
         * A holding the feed has quietly given up on, which `pricesStale` above cannot see.
         *
         * ⚠️ IT IS THE DOLLARS THAT DECIDE WHETHER TO SPEAK, not the count. `pricedAsOf` is the
         * NEWEST price on the account on purpose — that question is “has the feed stopped” — so
         * one abandoned symbol among eighty priced this morning never moves it. Measured 14 Nov
         * 2026: FATAQ, 30 units in all 33 accounts, priced 17 Sep, and three tenths of a cent.
         * A warning on a child’s card about that would be the checker crying wolf at its own
         * dust, so this stays quiet under the same dollar `isDust` uses and speaks above it.
         *
         * ⚠️ AND IT STAYS QUIET WHEN THE LINE ABOVE IT IS ALREADY SPEAKING — caught on screen in
         * the workbench, not by reasoning. When the whole feed has stopped, EVERY holding is
         * stale, so this said “3 holdings are counted at prices from Nov 8 or earlier — $269.34
         * of the total” under “Prices haven’t updated since Nov 8”, about the entire account.
         * Two warnings for one fault reads as two faults, and the second one carries no
         * information the first did not. This exists for the case the feed line CANNOT see.
         */}
        {!n.pricesStale && n.stalePricedWorth >= DUST_USD && n.stalePriced[0]?.priceAt && (
          <span
            style={{
              fontSize: '0.76rem',
              fontWeight: 600,
              color: '#e0a33e',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              flexWrap: 'wrap',
            }}
          >
            <span aria-hidden>⚠</span>
            {n.stalePriced.length === 1
              ? `${n.stalePriced[0].symbol} is counted at its price from`
              : `${n.stalePriced.length} holdings are counted at prices from`}{' '}
            {new Date(n.stalePriced[0].priceAt as string).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            })}{' '}
            or earlier — {usd(n.stalePricedWorth)} of the total.
          </span>
        )}
        {/**
         * ⚠️ Cash, on the card a family member actually looks at.
         *
         * "Worth today" is the SHARES only — accountValue() leaves cash out on purpose so the
         * headline never overstates what somebody has. That is the right call, but it means
         * that when Evan sells something of theirs, this number drops by the whole position and
         * nothing on this card says where the money went.
         *
         * The fund-level summary does explain it — and a family member never sees the fund-level
         * summary: it only renders for someone with more than one account, and they have one.
         * So for the exact person this page exists for, their own cash was invisible.
         *
         * Evan's rule, in his words: "i want any profits of a sale to be cash for them to be
         * reinvested" and "i want them to keep their own profits". Money that silently vanishes
         * from the only screen they read is the opposite of that.
         */}
        {n.cash > 0.005 && (
          <span style={{ fontSize: '0.84rem' }}>
            Plus <strong>{usd(n.cash)}</strong> in cash from sales —{' '}
            <span className="muted">still yours, waiting to be invested.</span>
          </span>
        )}
      </div>

      {/**
       * ⚠️ TWO TILES, NOT THREE, AND THE THIRD THING IS A SENTENCE. Money put in and the gain are
       * figures somebody reads at a glance; ahead-or-behind cannot be read at a glance, because
       * the number means nothing without the promise it is measured against. The fund summary
       * card learned this the expensive way — it grew a row of stats repeating what its own first
       * line already said and turned back into the stat wall it was built to replace.
       *
       * ⚠️ AND THE LABEL FLIPS. "All-time gain: −$41.20" is a label arguing with its own value.
       */}
      {(n.putIn != null || n.gain) && (
        <div className="inv-tiles">
          {n.putIn != null && (
            <div className="inv-tile">
              <span className="inv-tile-label">Money put in</span>
              <span className="cz-num inv-tile-val">{usd(n.putIn)}</span>
            </div>
          )}
          {n.gain && (
            <div className="inv-tile">
              <span className="inv-tile-label">{up ? 'All-time gain' : 'All-time loss'}</span>
              <span
                className="cz-num inv-tile-val"
                style={{ color: up ? 'var(--gain)' : 'var(--loss)' }}
              >
                {up ? '▲ +' : '▼ −'}
                {usd(Math.abs(n.gain.dollars))}
                {/* no percentage when the basis is zero — "up ∞%" helps nobody */}
                {n.gain.pct != null && (
                  <span className="inv-tile-pct"> {Math.abs(n.gain.pct).toFixed(1)}%</span>
                )}
              </span>
            </div>
          )}
        </div>
      )}

      {/**
       * ⚠️ "$12 BEHIND YOUR PLAN" READS LIKE THE CHILD OWES SOMEBODY TWELVE DOLLARS (review
       * §2.3). The figure is about deposits the MANAGER has or has not made — it is a promise
       * being kept or not kept, and the member is the one owed. Same number, same colour, and
       * the sentence now says who is behind. "Ahead" needs no such care, so it keeps the shorter
       * reading.
       */}
      {n.ab != null && (
        <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
          <strong style={{ color: n.ab >= 0 ? 'var(--gain)' : 'var(--loss)' }}>
            {usd(Math.abs(n.ab))} {n.ab >= 0 ? 'ahead of' : 'behind'}
          </strong>{' '}
          {n.ab >= 0 ? (
            <>the {usd(account.dollarPerDay)}/day promised for you.</>
          ) : (
            <>
              on the {usd(account.dollarPerDay)}/day promised for you — {fundOwner} catches that up.
            </>
          )}
        </p>
      )}

      {/**
       * ⚠️ IT EXPLAINS THE LABELS THAT ARE ON SCREEN, which is a thing that goes stale on its own.
       * This panel described "Since bought" for an hour after that label became "All-time gain" —
       * the same shape as the Account card still saying the library lived in this browser only.
       * Four lines, one per figure, in the order they are read.
       */}
      {showInfo && (
        <div className="muted inv-info-panel">
          <span>
            <strong>Worth today</strong> — what these holdings would sell for at the latest prices
            {n.pricedAsOf
              ? `, from ${new Date(n.pricedAsOf).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
              : ''}
            .
          </span>
          {n.putIn != null && (
            <span>
              <strong>Money put in</strong> — fresh money added for you. Re-investing the proceeds
              of a sale isn’t counted twice.
            </span>
          )}
          {n.gain && (
            <span>
              <strong>{up ? 'All-time gain' : 'All-time loss'}</strong> — those shares against what
              they cost.
            </span>
          )}
          {n.ab != null && (
            <span>
              <strong>Ahead or behind</strong> — money put in against the{' '}
              {usd(account.dollarPerDay)}/day you’re promised. Never the value going up or down.
            </span>
          )}
          {n.cash > 0.005 && (
            <span>
              <strong>Cash</strong> — counted apart from “worth today”, because it isn’t in shares
              right now. Still yours either way.
            </span>
          )}
          {n.unpriced > 0 && (
            <span>
              {n.unpriced === 1 ? 'One holding has' : `${n.unpriced} holdings have`} no price yet,
              so {n.unpriced === 1 ? 'it is' : 'they are'} left out of the figures above rather than
              counted as worth nothing.
            </span>
          )}
        </div>
      )}
    </>
  )
}

/** "What you own": one row per holding, with the crumbs folded into a line of their own. */
function AccountHoldings({
  n,
  account,
  heading,
}: {
  n: AccountNumbers
  account: AccountPortfolio
  heading: string
}) {
  /* whether the small-pieces fold is open — it was `showAll` when the list was sliced by
     COUNT, and that name stopped being true the moment it started folding by VALUE */
  const [crumbsOpen, setCrumbsOpen] = useState(false)
  const [openSym, setOpenSym] = useState<string | null>(null)
  const toggleSym = (symbol: string) => setOpenSym((cur) => (cur === symbol ? null : symbol))

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: '1.02rem' }}>{heading}</h3>
        {n.holdings.length > 0 && (
          <span className="muted" style={{ fontSize: '0.78rem' }}>
            {n.holdings.length} {n.holdings.length === 1 ? 'holding' : 'holdings'}
          </span>
        )}
      </div>

      {/**
       * ⚠️ EXPLAINED, NOT COLLAPSED — AND THIS IS A DELIBERATE DEPARTURE FROM REVIEW §3.1,
       * which asks for a dust-only account to fold into one line. `accountNumbers` already
       * considered and rejected that, in a comment written after the fact: with nothing in `big`
       * the fold is the ENTIRE list, so "What you own" becomes one grey summary row and no
       * holdings at all, and a card that answers "what do you own" with "5 small pieces" reads
       * as broken.
       *
       * The two situations are indistinguishable in the data and opposite in meaning: a
       * brand-new account is all crumbs because at 33 accounts the first buys are each under a
       * dollar a head, and a finished one is all crumbs because the rest was sold. Collapsing
       * serves the second and lies about the first. A sentence serves both, keeps the list, and
       * is the half of §3.1 that was actually missing — nothing on screen said WHY every row
       * was pennies.
       */}
      {n.holdings.length > 0 && n.big.length === 0 && (
        <p className="muted" style={{ margin: '0 0 0.4rem', fontSize: '0.8rem' }}>
          Every piece here is still under {usd(1)} — {usd(n.smallWorth)} altogether. Family buys are
          split between everyone, so each one starts small.
        </p>
      )}

      {n.holdings.length === 0 ? (
        /* ⚠️ "Nothing allocated to this account yet" is wrong the moment there is cash: they HAVE
           had something allocated, it was sold, and the money is on the card above. An empty
           state that contradicts the line two inches over it reads as a bug in both. */
        <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>
          {n.cash > 0.005
            ? 'No shares right now — the cash above is waiting to be invested.'
            : `Nothing bought for this account yet. ${fundOwner} adds ${usd(account.dollarPerDay)} a day for you, and the first shares show up after the next import.`}
        </p>
      ) : (
        /**
         * ⚠️ THE ALLOCATION BAR IS GONE, AND IT WAS A TAP TRAP RATHER THAN A CHART. It was 12px
         * tall and sliced by weight, so a holding worth a few pennies of a $1,284 account got a
         * slice under a pixel wide — unhittable, and sitting next to slices that were. Each
         * slice also opened a DIFFERENT holding, so a near miss opened the wrong one silently.
         * The coloured dot on each row carries the same colour key, and the row is 60px.
         */
        <div style={{ display: 'grid', gap: '0.4rem' }}>
          {n.shown.map((h) => {
            const val = holdingWorth(h)
            const pct = n.total > 0 ? (val / n.total) * 100 : 0
            const isOpen = openSym === h.symbol
            const spark = (n.series.get(h.symbol) ?? []).slice(-90).map((p) => p.price)
            const pl = n.pl.get(h.symbol)
            return (
              <div key={h.symbol}>
                {/**
                 * ⚠️ A REAL `<button>`. This was the only `role="button"` in the codebase — a div
                 * with the role bolted on, which had already cost a keyboard user every holding's
                 * detail until tabIndex and a key handler were added by hand. An element that
                 * behaves like a button should be one; then Enter, Space, focus and the accessible
                 * name all come for free instead of being remembered.
                 *
                 * ⚠️ 60px, NOT 44. Two lines of text — ticker over company name — do not fit a
                 * 44px row without crushing them, and this is the control a member taps most.
                 * The grid is `12px minmax(0,1fr) auto`: the dot is fixed, the name column is
                 * allowed to SHRINK (that is what `minmax(0,…)` buys over `auto`), and the
                 * figures size to their own content. The previous row used three `clamp()`
                 * widths, which pinned the value column at 67.5px on a phone, so a seven-figure
                 * holding ran into the percentage beside it.
                 */}
                <button
                  type="button"
                  className="inv-row"
                  onClick={() => toggleSym(h.symbol)}
                  aria-expanded={isOpen}
                  aria-label={`${h.symbol}${nameFor(h.symbol) ? ', ' + nameFor(h.symbol) : ''}, worth ${h.price == null ? 'unknown' : usd(val)}${pl ? `, ${pl.pct >= 0 ? 'up' : 'down'} ${Math.abs(pl.pct).toFixed(1)} percent` : ''}`}
                >
                  <span className="inv-dot" style={{ background: assetColor(h.symbol) }} />
                  <span className="inv-row-name">
                    <span className="inv-ticker">{h.symbol}</span>
                    {nameFor(h.symbol) ? (
                      <span className="inv-company muted">{nameFor(h.symbol)}</span>
                    ) : null}
                  </span>
                  <span className="inv-row-figs">
                    <span className="cz-num inv-row-val">{h.price == null ? '—' : usd(val)}</span>
                    <span
                      className="cz-num inv-row-gain"
                      style={{
                        color: pl
                          ? pl.pct >= 0
                            ? 'var(--gain)'
                            : 'var(--loss)'
                          : 'var(--muted,#888)',
                      }}
                    >
                      {pl
                        ? `${pl.pct >= 0 ? '▲ +' : '▼ −'}${usd(Math.abs(pl.dollars))} (${pl.pct >= 0 ? '+' : '−'}${Math.abs(pl.pct).toFixed(1)}%)`
                        : '—'}
                    </span>
                  </span>
                </button>
                {isOpen && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '1.2rem',
                      flexWrap: 'wrap',
                      padding: '0.6rem 0.4rem 0.7rem 1.2rem',
                      borderBottom: '1px solid var(--b1, rgba(127,127,127,0.12))',
                      background: 'var(--b1, rgba(127,127,127,0.05))',
                      borderRadius: 8,
                    }}
                  >
                    <Stat
                      label="Your share"
                      value={`${h.units.toLocaleString(undefined, { maximumFractionDigits: 4 })} units`}
                    />
                    {pl && <Stat label="Avg cost" value={`${usd(pl.avgCost)}/sh`} />}
                    {h.price != null && <Stat label="Price now" value={usd(h.price)} />}
                    {h.price != null && <Stat label="Worth" value={usd(val)} />}
                    {pl && (
                      <Stat
                        label="Gain / loss"
                        value={`${pl.dollars >= 0 ? '+' : '−'}${usd(Math.abs(pl.dollars))} · ${pl.pct >= 0 ? '▲' : '▼'}${Math.abs(pl.pct).toFixed(1)}%`}
                        color={pl.pct >= 0 ? 'var(--gain)' : 'var(--loss)'}
                      />
                    )}
                    <Stat label="Of this account" value={`${pct.toFixed(1)}%`} />
                    {spark.length >= 2 && (
                      <span style={{ marginLeft: 'auto', display: 'grid', gap: 2 }}>
                        <span
                          className="muted"
                          style={{
                            fontSize: '0.68rem',
                            textTransform: 'uppercase',
                            letterSpacing: '0.05em',
                          }}
                        >
                          Last {spark.length} days
                        </span>
                        <Sparkline points={spark} />
                      </span>
                    )}
                  </div>
                )}
              </div>
            )
          })}
          {/**
           * ⚠️ THE CRUMBS, IN ONE LINE, AND THEY STILL COUNT. The fold says how many and what
           * they come to together, so nothing disappears — it is a summary, not a filter. The
           * second line says why they exist, because "37 things worth 42 cents" reads like
           * something has gone wrong and nothing has.
           *
           * ⚠️ NOT REMEMBERED BETWEEN VISITS. Opening it is a one-off curiosity; restoring it
           * on every load would make the noisy list the default again by the back door.
           */}
          {n.folds && (
            <>
              <button
                type="button"
                className="inv-row inv-small"
                onClick={() => setCrumbsOpen((v) => !v)}
                aria-expanded={crumbsOpen}
                aria-label={`${n.small.length} small pieces, worth ${usd(n.smallWorth)} together`}
              >
                <span className="inv-dot is-many" />
                <span className="inv-row-name">
                  <span className="inv-ticker">
                    {n.small.length} small pieces {crumbsOpen ? '▾' : '▸'}
                  </span>
                  <span className="inv-company muted">Leftovers under $1 each</span>
                </span>
                <span className="inv-row-figs">
                  <span className="cz-num inv-row-val">{usd(n.smallWorth)}</span>
                </span>
              </button>
              {crumbsOpen &&
                n.small.map((h) => (
                  <button
                    type="button"
                    key={h.symbol}
                    className="inv-row is-tucked"
                    onClick={() => toggleSym(h.symbol)}
                    aria-label={`${h.symbol}, worth ${usd(holdingWorth(h))}`}
                  >
                    <span className="inv-dot" style={{ background: assetColor(h.symbol) }} />
                    <span className="inv-row-name">
                      <span className="inv-ticker">{h.symbol}</span>
                      {nameFor(h.symbol) ? (
                        <span className="inv-company muted">{nameFor(h.symbol)}</span>
                      ) : null}
                    </span>
                    <span className="inv-row-figs">
                      <span className="cz-num inv-row-val">{usd(holdingWorth(h))}</span>
                    </span>
                  </button>
                ))}
            </>
          )}
        </div>
      )}
    </>
  )
}

// Tiny inline price line for a holding's expanded detail — green when up over the window.
function Sparkline({
  points,
  width = 130,
  height = 34,
}: {
  points: number[]
  width?: number
  height?: number
}) {
  if (points.length < 2) return null
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const step = width / (points.length - 1)
  const d = points
    .map(
      (v, i) =>
        `${i ? 'L' : 'M'}${(i * step).toFixed(1)},${(height - 3 - ((v - min) / span) * (height - 6)).toFixed(1)}`,
    )
    .join('')
  const up = points[points.length - 1] >= points[0]
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width, height }} aria-hidden>
      <path d={d} fill="none" stroke={up ? 'var(--gain)' : 'var(--loss)'} strokeWidth="1.6" />
    </svg>
  )
}

function Stat({
  label,
  value,
  big,
  color,
}: {
  label: string
  value: string
  big?: boolean
  color?: string
}) {
  return (
    <div style={{ display: 'grid', gap: 2 }}>
      <span
        className="muted"
        style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}
      >
        {label}
      </span>
      <span
        className="cz-num"
        style={{ fontWeight: 800, fontSize: big ? '1.5rem' : '1.05rem', color }}
      >
        {value}
      </span>
    </div>
  )
}

// Overall "are we ahead or behind the dollar-a-day promise?" across a set of accounts.
function ScheduleSummary({ accounts }: { accounts: AccountPortfolio[] }) {
  const t = portfolioTotals(accounts)
  if (t.tracked === 0) return null
  /* Nothing has been declared as set aside yet, so there is no honest ahead/behind to show.
     The fund is commingled, so it cannot be inferred from the trades either — saying so is the
     accurate answer, and better than showing somebody's family a confident wrong number.

     ⚠️ `aheadBehind == null` belongs in this condition too: an account that simply never
     reported a contribution is the same situation as one the server marked "not ready", and
     before this it fell through to the numbers below and rendered as behind-by-everything. */
  if (!t.ready || t.aheadBehind == null)
    return (
      <article className="card" style={{ display: 'grid', gap: '0.5rem' }}>
        <strong>Still being set up</strong>
        <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
          Everyone&apos;s promised {usd(t.dailyRate / Math.max(1, t.tracked))} a day — that part is
          already tracked. What&apos;s been set aside so far is still being recorded, so there
          isn&apos;t an ahead-or-behind figure to show yet.
        </p>
      </article>
    )

  /* Computed AFTER the guard above, so these are plain numbers rather than maybe-nulls. */
  const behindBy = t.aheadBehind
  const ahead = behindBy >= 0
  const days = runwayDays(behindBy, t.dailyRate)
  const up = (t.gain ?? 0) >= 0
  const pct =
    t.gainPercent == null ? null : `${up ? '+' : '−'}${Math.abs(t.gainPercent).toFixed(1)}%`

  /**
   * A sentence first, in plain words, then the numbers.
   *
   * Most of the people reading this have never read a chart or traded anything, and Evan asked
   * for the whole site to lead with the answer rather than the evidence. So: what it is worth,
   * whether the promise is being kept, and whether it has grown — as one line anyone can read
   * without knowing what a cost basis is. The detail below is for whoever wants it.
   */
  return (
    <article className="card" style={{ display: 'grid', gap: '0.7rem' }}>
      <p style={{ margin: 0, fontSize: '1.05rem', lineHeight: 1.5 }}>
        {/* "in the fund", not "invested" — the next clause talks about money PUT IN, which is a
            different figure, and using one word for both is what made the two halves of this
            sentence look like they contradicted each other. */}
        There&apos;s <strong>{usd(t.value)}</strong> in the fund for {t.tracked}{' '}
        {t.tracked === 1 ? 'person' : 'people'} right now
        {pct && t.basis != null && (
          <>
            {' '}
            — those shares are{' '}
            <strong style={{ color: up ? 'var(--gain)' : 'var(--loss)' }}>
              {pct} {up ? 'up' : 'down'}
            </strong>{' '}
            on the {usd(t.basis)} they cost
          </>
        )}
        .
        {t.cash > 0.005 && (
          <>
            {' '}
            Another <strong>{usd(t.cash)}</strong> is sitting in cash from sales, still to be
            invested.
          </>
        )}{' '}
        {ahead
          ? `The dollar-a-day promise is being kept, and then some.`
          : /* ⚠️ Names the quantity. "That's $157 short" after a sentence whose only figure was
                $803.85 of worth invites the reader to subtract the wrong pair of numbers and get
                $136.15 — the promise is measured against money put in, never against value. */
            `The money put in so far is ${usd(Math.abs(behindBy))} short of the dollar-a-day promise.`}
      </p>

      {/**
       * ⚠️ Only what the sentence above DOESN'T already say.
       *
       * This row repeated worth, money-in and the percentage — all three already in the first
       * line — so the card said everything twice and turned back into the stat wall it was meant
       * to replace. A summary that needs a summary beneath it is not one.
       *
       * Grid rather than a wrapping flex row: at two-per-row a lone third item stranded itself
       * beside half a row of empty space and read as three unrelated blocks.
       */}
      <div className="fund-stats">
        {/* Only when the basis is actually known. A "gain" measured against a missing basis
            is just the portfolio's whole value wearing a plus sign — which is precisely what
            the signed-out demo was showing. */}
        {t.gain != null && (
          <Stat
            label={up ? 'Gain on holdings' : 'Loss on holdings'}
            value={`${up ? '+' : '−'}${usd(Math.abs(t.gain))}`}
            color={up ? 'var(--gain)' : 'var(--loss)'}
          />
        )}
        <Stat
          label={ahead ? 'Ahead of the promise' : 'Behind the promise'}
          value={`${ahead ? '+' : '−'}${usd(Math.abs(behindBy))}`}
          color={ahead ? 'var(--gain)' : 'var(--loss)'}
        />
        {days != null && (
          <Stat
            label={ahead ? 'Days ahead' : 'Days behind'}
            value={`≈ ${days}`}
            color={ahead ? 'var(--gain)' : 'var(--loss)'}
          />
        )}
      </div>

      <p className="muted" style={{ margin: 0, fontSize: '0.8rem' }}>
        Everyone’s promised {usd(t.dailyRate / Math.max(1, t.tracked))} a day. Ahead or behind
        compares what has been put in against that promise — never the value. Gain and loss compare
        the shares held against what they cost, so buying and selling the same money over and over
        can&apos;t flatter the figure.
      </p>
    </article>
  )
}

// Admin: the trades ledger — every trade with its allocation status (family fund / partial /
// still yours), expandable to see the per-account split and assign shares by hand (e.g. one
// share of one trade to one person). Unassigned units stay yours until you assign them.
function TradesLedger({ accounts }: { accounts: AccountPortfolio[] | null }) {
  const [trades, setTrades] = useState<Trade[] | null>(null)
  const [allocs, setAllocs] = useState<AllocationRow[]>([])
  const [positions, setPositions] = useState<Position[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [busySym, setBusySym] = useState<string | null>(null)
  const [fixFor, setFixFor] = useState<string | null>(null)
  const [fixVal, setFixVal] = useState('')
  /* which position is asking before it flips, and what the last flip turned out to have done */
  const [askFor, setAskFor] = useState<string | null>(null)
  const [didSay, setDidSay] = useState<{ key: string; says: string } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  // trade-list filters + lazy rendering (1,500+ rows would drown the page)
  const [fSymbol, setFSymbol] = useState('')
  const [fPlatform, setFPlatform] = useState<'all' | 'cashapp' | 'robinhood'>('all')
  const [fKind, setFKind] = useState<'all' | 'buys' | 'sells' | 'adjustments'>('all')
  const [visibleCount, setVisibleCount] = useState(50)
  /**
   * Whether what is on screen is what the server holds — see finance/ledgerRead.ts.
   *
   * ⚠️ IN A REF AS WELL AS STATE, because `write` must refuse on what is true NOW and a closure
   * holds the value from its own render. The state copy is only what the buttons are drawn from,
   * so every change sets both.
   */
  const readRef = useRef<LedgerRead>(LEDGER_UNREAD)
  const [read, setRead] = useState<LedgerRead>(LEDGER_UNREAD)

  /** Never throws: a failure is kept in `read` and shown as one, never as an empty ledger. */
  const load = async () => {
    const { next, ticket } = startRead(readRef.current)
    readRef.current = next
    setRead(next)
    let got: [Trade[], AllocationRow[], Position[]] | null = null
    let failure: string | null = null
    try {
      got = await Promise.all([fetchMyTrades(), fetchMyAllocations(), fetchPositions()])
    } catch (e: unknown) {
      failure = errText(e)
    }
    const answer = answerRead(readRef.current, ticket, failure)
    readRef.current = answer.next
    setRead(answer.next)
    if (!answer.use || !got) return
    const [t, a, p] = got
    t.sort((x, y) => y.date.localeCompare(x.date) || x.symbol.localeCompare(y.symbol))
    setTrades(t)
    setAllocs(a)
    setPositions(p)
  }
  const retry = () => void load()

  /**
   * Every write this tab makes goes through here. It refuses unless the ledger is current, counts
   * the write before sending it, and reads the ledger back afterwards WHETHER OR NOT the write
   * said it worked — a timeout can still land, and `insert_allocation` adds rows. The write's
   * own error is what rejects; the read-back's is shown by `read`.
   */
  const write = async <T,>(send: () => Promise<T>): Promise<T> => {
    if (!mayWrite(readRef.current)) throw new Error('The ledger isn’t up to date yet.')
    readRef.current = wrote(readRef.current)
    setRead(readRef.current)
    try {
      return await send()
    } finally {
      await load()
    }
  }
  const canWrite = mayWrite(read)

  const posKey = (p: Position) => `${p.symbol}|${p.platform}`

  /**
   * ⚠️ IT ASKS FIRST, AND THEN IT SAYS WHAT IT DID. Turning a symbol off deletes every allocation
   * for it across all 33 accounts — 6,006 rows for SPCE, measured — and this was a plain click in
   * a table row next to "Set", with nothing before it and nothing after it. The server has always
   * counted what it changed; the client threw the number away. See finance/designation.ts.
   */
  const toggleDesignation = (pos: Position) => {
    const key = posKey(pos)
    setBusySym(key)
    setAskFor(null)
    setErr(null)
    setDidSay(null)
    write(() => setSymbolDesignation(pos.symbol, pos.platform, !pos.isFamily))
      .then((r) => {
        setDidSay({
          key,
          says: r.allocationsRemoved
            ? `Removed ${r.allocationsRemoved.toLocaleString()} allocation${r.allocationsRemoved === 1 ? '' : 's'} for ${pos.symbol}.`
            : r.allocationsCreated
              ? `Shared ${pos.symbol} out — ${r.allocationsCreated.toLocaleString()} new allocation${r.allocationsCreated === 1 ? '' : 's'}.`
              : `${pos.symbol} is now ${r.family ? 'family' : 'personal'}. Nothing else changed.`,
        })
      })
      .catch((e: unknown) => setErr(errText(e)))
      .finally(() => setBusySym(null))
  }

  /** press the toggle: either it goes, or the row grows a question first */
  const askOrFlip = (pos: Position) => {
    const plan = designationPlan(pos, !pos.isFamily)
    if (!plan.asks) return toggleDesignation(pos)
    setDidSay(null)
    setAskFor((cur) => (cur === posKey(pos) ? null : posKey(pos)))
  }

  const saveCorrection = (pos: Position) => {
    const v = parseFloat(fixVal)
    if (!Number.isFinite(v) || v < 0) return
    setBusySym(posKey(pos))
    setErr(null)
    write(() => correctPosition(pos.symbol, pos.platform, v))
      .then(() => {
        setFixFor(null)
        setFixVal('')
      })
      .catch((e: unknown) => setErr(errText(e)))
      .finally(() => setBusySym(null))
  }
  useEffect(() => {
    void load()
  }, [])

  /**
   * ⚠️ ONLY WHEN THE FIRST LOAD FAILED — there is nothing on screen yet to keep.
   *
   * A read that fails LATER, after a write, is a banner over the list instead: returning early
   * replaced the whole tab with one red sentence — the positions, the 1,500-row trade history,
   * the filters and the scroll position, all gone because a designation click hit an expired
   * token. `err` is only ever an action's own failure now, and the reads keep theirs in `read`.
   */
  if (trades === null && read.failed) {
    return (
      <article className="card">
        <CouldNotLoad what="the trades ledger" onRetry={retry} retrying={read.waiting} />
      </article>
    )
  }
  if (trades === null) {
    return (
      <article className="card" aria-busy>
        Loading trades…
      </article>
    )
  }

  const accName = (id: string) =>
    accounts?.find((a) => a.id === id)?.name || `Account ${id.slice(0, 6)}…`
  const allocatedUnits = (tradeId: string) =>
    allocs.filter((a) => a.executedTradeId === tradeId).reduce((s, a) => s + a.unitsAllocated, 0)

  const fmtU = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 6 })
  /**
   * ⚠️ THE FAMILY OWNS UNITS, NOT SYMBOLS.
   *
   * This used to sum the WHOLE market value of every family-DESIGNATED position. Designation
   * is all-or-nothing and timeless; ownership is the allocations. SPCE is designated family
   * and 1.2% Evan's, WEN is 46.7% his, and OLOX and FHTX carry pre-fund history that was
   * correctly never allocated — so the hero number read $14,054.46 against a true $13,592.59.
   * $461.87 of Evan's own money, on the screen labelled "Family fund".
   *
   * It was also a fourth answer to a question three other places already answered:
   * accountReserved(), portfolioTotals().value and ReconcilePanel's family total. It agrees
   * with all of them now.
   *
   * ⚠️ AND UNPRICED IS NOT ZERO. `?? 0` booked an unpriced holding as worth nothing inside a
   * 1.6rem hero stat — ReconcilePanel has handled this correctly all along and says so on
   * screen. These sum only what is priced and disclose the rest.
   */
  const priced = positions.filter((p) => p.value != null)
  const portfolioValue = priced.reduce((sum, p) => sum + (p.value ?? 0), 0)
  const familyValue = priced.reduce((sum, p) => sum + (p.familyValue ?? 0), 0)
  /**
   * ⚠️ `admin_list_positions` RETURNS EVERY SYMBOL EVER TRADED, NOT EVERY HOLDING — it has no
   * `units > 0` filter, deliberately, because the trades ledger below needs the closed ones too.
   * So any count taken of it is a claim about the trade history wearing the word “holdings”.
   *
   * Measured on the live fund, 14 Nov 2026: 203 rows, 106 of them actually held. Cash App’s own
   * line read “103 holdings” about 15, and the unpriced warning read 16 when 9 of those 16 are
   * closed positions that contribute nothing to either figure above it — it overstated the one
   * thing on the screen that exists to say how much is not known.
   */
  const held = positions.filter((p) => Math.abs(p.units) > DUST_UNITS)
  const closedCount = positions.length - held.length
  const heldPricedCount = held.filter((p) => p.value != null).length
  const unpricedHeld = held.filter((p) => p.value == null)
  const familyCount = positions.filter((p) => p.isFamily).length
  /**
   * Positions the family holds units of whose SYMBOL was never marked Family.
   *
   * ⚠️ IT IS NOT A CONTRADICTION IN THE DATA, it is two write paths. Answering one trade
   * “theirs” (`admin_set_trade_allocation`) creates the allocations and stamps `reviewed_at`; it
   * never touches `finance.symbol_designations`. The row below reads `isFamily` and so says
   * 🔒 Personal about something all 33 accounts own. Measured 14 Nov 2026: AKAM, CURI, GENI,
   * MNRO and SKHY on Robinhood — 79.96 units, $813.84 at cost.
   *
   * ⚠️ IT USED TO COST MONEY QUIETLY, AND THAT HALF IS FIXED — 16 Nov 2026, migration
   * `20261116020828`. `admin_correct_position` gated the family’s share of a correction on this
   * same flag while computing the share from their actual ownership, so fixing a missed split on
   * one of these handed them none of it; it asks `finance.family_share_at` now, which is the
   * ownership itself. Reasoning in docs/2026-11-14-correction-follows-ownership.sql.
   *
   * ⚠️ AND TWO PIECES OF COPY ON THIS SCREEN SAID SO, which is the §2 shape: the cause and its
   * consequence shipped in one sitting, and the consequence was a sentence. The hero line and the
   * row’s tooltip both promised that a ✏️ correction "gives the family none of it" — true when
   * written in #339, false an hour later, and nothing on screen would ever have contradicted it.
   *
   * What remains is real and smaller, and is what the copy says now: the row reads `isFamily`, so
   * the one screen built to say who owns what calls this yours, and `admin_even_split_trades`
   * will not split future trades of an unmarked symbol — they return to the review queue instead,
   * which is arguably right and is left alone.
   */
  const undeclared = held.filter((p) => !p.isFamily && p.familyUnits > DUST_UNITS)
  const brokerLabel = (pl: string) =>
    pl === 'cashapp' ? 'Cash App' : pl === 'robinhood' ? 'Robinhood' : pl
  const byPlatform = new Map<string, Position[]>()
  for (const p of positions) byPlatform.set(p.platform, [...(byPlatform.get(p.platform) ?? []), p])

  const nBuys = trades.filter((t) => t.units > 0 && t.dollars !== 0).length
  const nSells = trades.filter((t) => t.units < 0 && t.dollars !== 0).length
  const nAdj = trades.filter((t) => t.dollars === 0).length
  const filtered = trades.filter((t) => {
    if (fSymbol && !t.symbol.toUpperCase().includes(fSymbol.toUpperCase())) return false
    if (fPlatform !== 'all' && t.platform !== fPlatform) return false
    if (fKind === 'buys' && !(t.units > 0 && t.dollars !== 0)) return false
    if (fKind === 'sells' && !(t.units < 0 && t.dollars !== 0)) return false
    if (fKind === 'adjustments' && t.dollars !== 0) return false
    return true
  })
  const visible = filtered.slice(0, visibleCount)

  return (
    <>
      {err && (
        <article
          className="card"
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
            borderColor: 'var(--accent-2)',
          }}
        >
          <span style={{ color: 'var(--accent-2)' }}>⚠️ {err}</span>
          <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setErr(null)}>
            Dismiss
          </button>
        </article>
      )}
      {/* a read after a write failed: what is below predates it, so nothing here writes */}
      {read.failed && (
        <article className="card" style={{ borderColor: 'var(--accent-2)' }}>
          <CouldNotLoad
            what="the latest trades and allocations"
            onRetry={retry}
            retrying={read.waiting}
          />
        </article>
      )}
      <article className="card" style={{ display: 'grid', gap: '0.7rem' }}>
        <div style={{ display: 'flex', gap: '1.6rem', flexWrap: 'wrap' }}>
          <Stat label="Family fund (worth)" value={usd(familyValue)} big color="var(--gain)" />
          {/* no Math.max here: a negative would mean the allocations claim more than you hold,
              which integrity check 7 exists to catch — clamping it just hid the sign. */}
          <Stat label="Still yours (worth)" value={usd(portfolioValue - familyValue)} big />
          <Stat label="Trades on record" value={String(trades.length)} />
        </div>
        {unpricedHeld.length > 0 && (
          <p className="muted" style={{ margin: 0, fontSize: '0.76rem' }}>
            ⚠️ {unpricedHeld.length} held{' '}
            {unpricedHeld.length === 1 ? 'position has' : 'positions have'} no price yet and{' '}
            {unpricedHeld.length === 1 ? 'is' : 'are'} left out of both figures above, rather than
            counted as worth nothing: {unpricedHeld.map((p) => p.symbol).join(', ')}. A symbol the
            import has only just introduced is priced by the next sweep.
          </p>
        )}
        {undeclared.length > 0 && (
          <p className="muted" style={{ margin: 0, fontSize: '0.76rem' }}>
            🟡 {undeclared.length} {undeclared.length === 1 ? 'position is' : 'positions are'} held
            by the family from per-trade answers while the symbol itself is still marked Personal:{' '}
            {undeclared.map((p) => p.symbol).join(', ')}. Their units are safe and a ✏️ correction
            now follows what they actually hold — but new trades of these come back to the review
            queue instead of splitting automatically.
          </p>
        )}
        <p className="muted" style={{ margin: 0, fontSize: '0.76rem' }}>
          This tab is your control room: mark each holding Family or Personal below, fix any wrong
          share count with ✏️, and dig into the raw trade history at the bottom if you ever need to
          audit where a number came from.
        </p>
        <SetPriceForm symbols={[...new Set(trades.map((t) => t.symbol))].sort()} />
      </article>

      {positions.length > 0 && (
        <article className="card" style={{ display: 'grid', gap: '0.45rem' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem', flexWrap: 'wrap' }}>
            <strong>Your portfolio</strong>
            <span className="cz-num" style={{ fontWeight: 800, fontSize: '1.15rem' }}>
              {usd(portfolioValue)}
            </span>
            <span className="muted" style={{ fontSize: '0.74rem' }}>
              {held.length} held · {closedCount} closed · {heldPricedCount} of the held priced ·{' '}
              {familyCount} marked family
            </span>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: '0.76rem' }}>
            Your synced portfolio, grouped by broker — the same ticker can be Family on one and
            Personal on another. <strong>Mark family</strong> on a holding splits it across the
            fund; wrong count after a split the export missed? Use ✏️ to set the true units.
          </p>
          {[...byPlatform.entries()].map(([platform, list]) => {
            /**
             * ⚠️ THE SAME `?? 0` THE HERO STAT ELEVEN LINES UP ALREADY FIXED. Its comment says
             * it: “UNPRICED IS NOT ZERO — `?? 0` booked an unpriced holding as worth nothing
             * inside a 1.6rem hero stat”. It was corrected there and left here, which is the
             * shape §2 keeps warning about — a cause and its consequence shipped apart. On
             * 14 Nov 2026 Robinhood’s subtotal silently counted seven positions as $0.
             *
             * ⚠️ AND `list.length` WAS A COUNT OF THE TRADE HISTORY. `admin_list_positions`
             * returns every symbol ever traded on this broker, so Cash App’s line read
             * “103 holdings” about 15 — 88 of them closed years ago. Both figures now describe
             * the same thing the rows underneath do.
             */
            const heldHere = list.filter((p) => Math.abs(p.units) > DUST_UNITS)
            const pricedHere = heldHere.filter((p) => p.value != null)
            const subtotal = pricedHere.reduce((s, p) => s + (p.value as number), 0)
            const unpricedHere = heldHere.length - pricedHere.length
            return (
              <div key={platform} style={{ display: 'grid', gap: '0.4rem' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: '0.5rem',
                    marginTop: '0.5rem',
                  }}
                >
                  <strong style={{ fontSize: '0.9rem' }}>{brokerLabel(platform)}</strong>
                  <span className="muted cz-num" style={{ fontSize: '0.76rem' }}>
                    {heldHere.length} held · {usd(subtotal)}
                    {unpricedHere > 0 && ` · ${unpricedHere} unpriced, left out`}
                  </span>
                </div>
                {list.map((p) => {
                  const key = posKey(p)
                  return (
                    <div
                      key={key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.6rem',
                        flexWrap: 'wrap',
                        padding: '0.35rem 0.5rem',
                        background: 'var(--b1,rgba(127,127,127,0.06))',
                        borderRadius: 8,
                      }}
                    >
                      <span style={{ fontWeight: 700, minWidth: 'clamp(2.6rem, 11vw, 3.5rem)' }}>
                        {p.symbol}
                      </span>
                      <span className="muted cz-num" style={{ fontSize: '0.76rem' }}>
                        {fmtU(p.units)} units{p.value != null ? ` · worth ${usd(p.value)}` : ''}
                      </span>
                      {p.units < 0 && (
                        <span
                          style={{ fontSize: '0.7rem', color: 'var(--loss)', fontWeight: 700 }}
                          title="More sold than bought in the data — usually a stock split the export missed"
                        >
                          oversold?
                        </span>
                      )}
                      {/**
                       * ⚠️ THE ROW SAID 🔒 PERSONAL ABOUT SOMETHING ALL 33 ACCOUNTS OWN. The
                       * toggle below reads `isFamily`, which is the SYMBOL’s designation, and
                       * answering one trade “theirs” allocates units without ever writing one. So
                       * the one screen built to say who owns what had no way to say this.
                       *
                       * ⚠️ ITS OWN LINE, like `cz-correction-warn` below. This row already
                       * carries a symbol, a unit count, ✏️ and the Family/Personal button; at 375
                       * a fifth item is what pushes a toolbar past its own card (§6). Taking the
                       * full basis costs nothing where there is room and cannot crowd anything
                       * where there is not.
                       */}
                      {!p.isFamily && p.familyUnits > DUST_UNITS && (
                        <span
                          className="cz-undeclared"
                          style={{ flexBasis: '100%' }}
                          title="The family holds units of this from per-trade answers, but the symbol was never marked Family. A ✏️ correction follows the units they actually hold; new trades of it return to the review queue rather than splitting automatically."
                        >
                          🟡 <strong>The family holds {fmtU(p.familyUnits)} units</strong> of this,
                          answered trade by trade — the symbol itself is still Personal.
                        </span>
                      )}
                      <button
                        className="btn btn-ghost"
                        onClick={() => {
                          setFixFor((cur) => (cur === key ? null : key))
                          setFixVal(fullPrecision(p.units))
                        }}
                        disabled={busySym !== null}
                        title="Wrong count after a split the export missed? Enter the true units you hold."
                        style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem' }}
                        aria-expanded={fixFor === key}
                      >
                        {fixFor === key ? '✕' : '✏️'}
                      </button>
                      {fixFor === key && (
                        <span
                          style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center' }}
                        >
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={fixVal}
                            onChange={(e) => setFixVal(e.target.value)}
                            placeholder="true units"
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && busySym === null && canWrite)
                                saveCorrection(p)
                            }}
                            style={{ padding: '0.2rem 0.4rem', width: '8rem' }}
                          />
                          <button
                            className="btn"
                            onClick={() => saveCorrection(p)}
                            disabled={
                              busySym !== null || !canWrite || !Number.isFinite(parseFloat(fixVal))
                            }
                            style={{ fontSize: '0.72rem', padding: '0.15rem 0.5rem' }}
                          >
                            Set
                          </button>
                        </span>
                      )}
                      {/**
                       * ⚠️ A WARNING RATHER THAN A REFUSAL, and this is how LCID became 253.78.
                       * The box used to prefill `String(p.units)`, which renders 253.783975 in
                       * full but is indistinguishable on screen from a figure already rounded —
                       * type over it with a number read off a broker app and the fraction is gone
                       * without a word. Every case `correctionWarning` names CAN be legitimate,
                       * and this screen is the only way to fix an export that lied, so refusing
                       * would turn a rare annoyance into an unfixable one. Saying both numbers
                       * back in full is what makes it noticeable.
                       */}
                      {fixFor === key &&
                        (() => {
                          const w = correctionWarning(p.units, fixVal)
                          return w ? (
                            <span
                              className="cz-correction-warn"
                              role="status"
                              style={{ flexBasis: '100%' }}
                            >
                              <strong>{w.says}</strong> {w.because}
                            </span>
                          ) : null
                        })()}
                      <button
                        className="btn btn-ghost"
                        onClick={() => askOrFlip(p)}
                        disabled={busySym !== null || !canWrite}
                        /* no aria-pressed: "Personal, not pressed" said nothing true */
                        aria-expanded={askFor === key}
                        style={{
                          marginLeft: 'auto',
                          fontSize: '0.74rem',
                          padding: '0.18rem 0.6rem',
                          /* the 24px floor, in pixels: 0.74rem text with this padding comes to
                             about 19px on the smallest root (13.6px), by arithmetic, not a pane */
                          minHeight: 24,
                          borderColor: p.isFamily ? 'rgba(34,204,120,0.5)' : undefined,
                        }}
                      >
                        {/**
                         * ⚠️ THE SIDE IT IS ON, AND THEN WHAT PRESSING DOES. It said only
                         * "👨‍👩‍👧 Family" or "🔒 Personal", which reads as a label, and what a
                         * press did — the side it moves the symbol to — was in a `title`, which
                         * a phone never shows. The press may delete thousands of allocations
                         * (it asks first; see designationPlan), so its face says which way it
                         * goes in the words "mark … Family or Personal" this tab already uses.
                         * The colour belongs to the side, not to the verb beside it.
                         */}
                        {busySym === key ? (
                          '…'
                        ) : (
                          <>
                            <span style={{ color: p.isFamily ? 'var(--gain)' : undefined }}>
                              {p.isFamily ? '👨‍👩‍👧 Family' : '🔒 Personal'}
                            </span>
                            {p.isFamily ? ' · Mark personal' : ' · Mark family'}
                          </>
                        )}
                      </button>
                      {/**
                       * ⚠️ THE QUESTION IS IN THE ROW, NOT IN `window.confirm`. A native confirm
                       * cannot name the six thousand rows it is about to delete, it is
                       * auto-dismissed to `false` in the Browser pane so the flow cannot be driven
                       * at all, and this codebase already answers this three times over in
                       * AccountForm. The wording is `designationPlan`, which is tested.
                       */}
                      {askFor === key &&
                        (() => {
                          const plan = designationPlan(p, !p.isFamily)
                          return (
                            <div className="inv-ask" role="group" aria-label={plan.title}>
                              <strong style={{ fontSize: '0.8rem' }}>{plan.title}</strong>
                              <span className="muted" style={{ fontSize: '0.76rem' }}>
                                {plan.says}
                              </span>
                              <span style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <button
                                  className="btn"
                                  onClick={() => toggleDesignation(p)}
                                  disabled={busySym !== null || !canWrite}
                                  style={{
                                    fontSize: '0.74rem',
                                    background: plan.destroys ? '#e5484d' : 'var(--accent,#7c6af7)',
                                    color: '#fff',
                                    borderColor: 'transparent',
                                  }}
                                >
                                  {plan.go}
                                </button>
                                <button
                                  className="btn btn-ghost"
                                  onClick={() => setAskFor(null)}
                                  style={{ fontSize: '0.74rem' }}
                                >
                                  Leave it
                                </button>
                              </span>
                            </div>
                          )
                        })()}
                      {/* and afterwards, the count the server returned — see toggleDesignation */}
                      {didSay?.key === key && (
                        <p className="inv-ask is-done" role="status">
                          ✓ {didSay.says}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </article>
      )}

      <article className="card" style={{ display: 'grid', gap: '0.4rem' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem', flexWrap: 'wrap' }}>
          <strong>Trade history</strong>
          <span className="muted cz-num" style={{ fontSize: '0.76rem' }}>
            {trades.length} on record — {nBuys} buys · {nSells} sells · {nAdj} splits/corrections
          </span>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            value={fSymbol}
            onChange={(e) => {
              setFSymbol(e.target.value)
              setVisibleCount(50)
            }}
            placeholder="Filter by symbol…"
            style={{ padding: '0.35rem 0.5rem', width: '10rem' }}
          />
          <select
            value={fPlatform}
            onChange={(e) => {
              setFPlatform(e.target.value as typeof fPlatform)
              setVisibleCount(50)
            }}
            style={{ padding: '0.35rem 0.5rem' }}
          >
            <option value="all">Both brokers</option>
            <option value="cashapp">Cash App</option>
            <option value="robinhood">Robinhood</option>
          </select>
          <select
            value={fKind}
            onChange={(e) => {
              setFKind(e.target.value as typeof fKind)
              setVisibleCount(50)
            }}
            style={{ padding: '0.35rem 0.5rem' }}
          >
            <option value="all">Buys + sells + fixes</option>
            <option value="buys">Buys only</option>
            <option value="sells">Sells only</option>
            <option value="adjustments">Splits/corrections</option>
          </select>
          {filtered.length !== trades.length && (
            <span className="muted" style={{ fontSize: '0.76rem' }}>
              {filtered.length} match
            </span>
          )}
        </div>
        {trades.length === 0 && (
          <p className="muted" style={{ margin: 0 }}>
            No trades yet — run the sync script after your next broker export.
          </p>
        )}
        {visible.map((t) => {
          const got = allocatedUnits(t.id)
          const absU = Math.abs(t.units)
          const remaining = t.units - got
          const isSell = t.units < 0
          const full = absU > 0 && Math.abs(remaining) <= absU * 1e-6
          const none = Math.abs(got) <= absU * 1e-6
          const status = tradeStatus(read.failed === null, full, none)
          const isOpen = open === t.id
          const rows = allocs.filter((a) => a.executedTradeId === t.id)
          return (
            <div key={t.id}>
              <button
                onClick={() => setOpen(isOpen ? null : t.id)}
                aria-expanded={isOpen}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.6rem',
                  flexWrap: 'wrap',
                  textAlign: 'left',
                  padding: '0.5rem 0.7rem',
                  background: 'var(--b1,rgba(127,127,127,0.06))',
                  border: '1px solid var(--border, rgba(127,127,127,0.2))',
                  borderRadius: 8,
                  cursor: 'pointer',
                  color: 'inherit',
                }}
              >
                <span style={{ opacity: 0.6, fontSize: '0.8rem' }}>{isOpen ? '▾' : '▸'}</span>
                <span style={{ fontWeight: 700, minWidth: 'clamp(2.6rem, 11vw, 3.5rem)' }}>
                  {t.symbol}
                </span>
                {t.dollars === 0 ? (
                  <span className="muted" style={{ fontSize: '0.68rem', fontWeight: 700 }}>
                    SPLIT/ADJ
                  </span>
                ) : (
                  isSell && (
                    <span style={{ fontSize: '0.68rem', color: 'var(--loss)', fontWeight: 700 }}>
                      SELL
                    </span>
                  )
                )}
                <span className="muted cz-num" style={{ fontSize: '0.78rem' }}>
                  {t.date}
                </span>
                <span className="muted cz-num" style={{ fontSize: '0.78rem' }}>
                  {fmtU(t.units)} @ {usd(t.price)}
                </span>
                <span style={{ fontSize: '0.76rem' }}>{status}</span>
                <span className="cz-num" style={{ marginLeft: 'auto', fontWeight: 700 }}>
                  {usd(t.dollars)}
                </span>
              </button>
              {isOpen && (
                <div
                  style={{
                    display: 'grid',
                    gap: '0.5rem',
                    padding: '0.6rem 0.7rem',
                    margin: '0.3rem 0 0.5rem',
                    border: '1px solid var(--border, rgba(127,127,127,0.2))',
                    borderRadius: 8,
                  }}
                >
                  {/* after a failed read the split held here predates a write, so it is not
                      said as the answer: "Nothing assigned yet" is what invited the duplicate */}
                  {read.failed ? (
                    <CouldNotLoad
                      what="this trade’s allocations"
                      onRetry={retry}
                      retrying={read.waiting}
                    />
                  ) : rows.length > 0 ? (
                    rows.map((a) => (
                      <div
                        key={a.id}
                        style={{ display: 'flex', gap: '0.6rem', fontSize: '0.84rem' }}
                      >
                        <span style={{ fontWeight: 600 }}>{accName(a.familyAccountId)}</span>
                        <span className="muted cz-num" style={{ marginLeft: 'auto' }}>
                          {fmtU(a.unitsAllocated)} units ·{' '}
                          {usd(t.units !== 0 ? (a.unitsAllocated / t.units) * t.dollars : 0)}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="muted" style={{ margin: 0, fontSize: '0.84rem' }}>
                      Nothing assigned yet — all {fmtU(t.units)} units are still yours.
                    </p>
                  )}
                  {!isSell && remaining > absU * 1e-6 && accounts && accounts.length > 0 && (
                    <AssignForm
                      accounts={accounts}
                      remaining={remaining}
                      blocked={!canWrite}
                      onAssign={(accountId, units) =>
                        write(() => assignAllocation(accountId, t.id, units))
                      }
                    />
                  )}
                </div>
              )}
            </div>
          )
        })}
        {filtered.length > visibleCount && (
          <button
            className="btn btn-ghost"
            onClick={() => setVisibleCount((n) => n + 100)}
            style={{ fontSize: '0.78rem', justifySelf: 'start' }}
          >
            ▾ Show {Math.min(100, filtered.length - visibleCount)} more (
            {filtered.length - visibleCount} remaining)
          </button>
        )}
      </article>
    </>
  )
}

// Manually cache a symbol's price — the fallback when the daily sweep has no free source
// for it. Prices show up as value / gain-loss on the portfolio cards.
function SetPriceForm({ symbols }: { symbols: string[] }) {
  const [symbol, setSymbol] = useState(symbols[0] ?? '')
  const [price, setPrice] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const parsed = parseFloat(price)
  const valid = symbol && Number.isFinite(parsed) && parsed > 0
  if (symbols.length === 0) return null

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        setBusy(true)
        setMsg(null)
        adminSetPrice(symbol, parsed)
          .then(() => {
            setPrice('')
            setMsg(`✓ ${symbol} price set — shown on the portfolio cards`)
          })
          .catch((e2: unknown) => setMsg(errText(e2)))
          .finally(() => setBusy(false))
      }}
      style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}
    >
      <span className="muted" style={{ fontSize: '0.78rem' }}>
        💲 Set a price by hand
      </span>
      <select
        value={symbol}
        onChange={(e) => setSymbol(e.target.value)}
        style={{ padding: '0.35rem 0.5rem' }}
      >
        {symbols.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <input
        type="number"
        min="0"
        step="any"
        value={price}
        onChange={(e) => setPrice(e.target.value)}
        placeholder="price ($)"
        style={{ padding: '0.35rem 0.5rem', width: '7.5rem' }}
      />
      <button
        className="btn"
        type="submit"
        disabled={busy || !valid}
        style={{ fontSize: '0.8rem' }}
      >
        {busy ? 'Saving…' : 'Save'}
      </button>
      {msg && (
        <span className="muted" style={{ fontSize: '0.76rem' }}>
          {msg}
        </span>
      )}
    </form>
  )
}

// Assign some of a trade's remaining units to one account. `blocked` while the ledger is not
// known to be current — `remaining` is worked out from it and `insert_allocation` adds rows.
function AssignForm({
  accounts,
  remaining,
  blocked,
  onAssign,
}: {
  accounts: AccountPortfolio[]
  remaining: number
  blocked: boolean
  onAssign: (accountId: string, units: number) => Promise<void>
}) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '')
  const [units, setUnits] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const parsed = parseFloat(units)
  const valid = Number.isFinite(parsed) && parsed > 0 && parsed <= remaining + 1e-9

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || !accountId || blocked || busy) return
        setBusy(true)
        setErr(null)
        onAssign(accountId, parsed)
          .then(() => setUnits(''))
          .catch((e2: unknown) => setErr(errText(e2)))
          .finally(() => setBusy(false))
      }}
      style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}
    >
      <span className="muted" style={{ fontSize: '0.78rem' }}>
        Assign to
      </span>
      <select
        value={accountId}
        onChange={(e) => setAccountId(e.target.value)}
        style={{ padding: '0.35rem 0.5rem' }}
      >
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name || 'Account'}
          </option>
        ))}
      </select>
      <input
        type="number"
        min="0"
        step="any"
        value={units}
        onChange={(e) => setUnits(e.target.value)}
        placeholder={`units (≤ ${remaining.toLocaleString(undefined, { maximumFractionDigits: 6 })})`}
        style={{ padding: '0.35rem 0.5rem', width: '11rem' }}
      />
      <button
        className="btn"
        type="submit"
        disabled={busy || !valid || !accountId || blocked}
        style={{
          fontSize: '0.8rem',
          background: 'var(--accent,#7c6af7)',
          color: 'var(--btn-text)',
          borderColor: 'transparent',
        }}
      >
        {busy ? 'Assigning…' : 'Assign'}
      </button>
      {err && <span style={{ color: 'var(--accent-2)', fontSize: '0.78rem' }}>{err}</span>}
    </form>
  )
}
