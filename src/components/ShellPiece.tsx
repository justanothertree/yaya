import { Component, Suspense, type ReactNode } from 'react'

/**
 * A piece of the shell that is fetched rather than shipped with it — the call dock, the corner pet,
 * the music dock, a dialog — with a boundary of its own.
 *
 * ⚠️ WHY IT NEEDS ONE. The rooms are lazy inside <main>'s boundary, which shows a page-sized "that
 * page had a problem" and leaves the nav, the call and the music running. A shell piece sits
 * OUTSIDE that boundary, so the only thing above it is main.tsx's last resort — and a chunk that
 * fails to arrive (a deploy that moved it, a connection that dropped) would replace the entire
 * site with an error card to say the corner pet did not load. Here it costs only itself.
 *
 * lazyRetry has already retried by the time anything reaches this, so what lands here is a load
 * that genuinely failed. Nothing is retried again: React caches a rejected lazy for good, and
 * retryLazyPages() would remount every lazy page on screen to fix one dock — the room you are in
 * would lose its state for the sake of a corner.
 */
type Props = {
  children: ReactNode
  /** What to show if it never arrives. Nothing, unless somebody asked for it by name. */
  failed?: ReactNode
}

class Quiet extends Component<Props, { broke: boolean }> {
  state = { broke: false }
  static getDerivedStateFromError() {
    return { broke: true }
  }
  componentDidCatch(error: unknown) {
    console.error('Shell piece failed to load:', error)
  }
  render() {
    return this.state.broke ? (this.props.failed ?? null) : this.props.children
  }
}

export function ShellPiece({ children, failed }: Props) {
  return (
    <Quiet failed={failed}>
      <Suspense fallback={null}>{children}</Suspense>
    </Quiet>
  )
}

/**
 * What a dialog shows instead when it could not be fetched. A dialog is something somebody just
 * asked for, so nothing at all would read as a button that does not work — and the dialog that
 * would have closed itself is not there to do it, so this has to offer the way out.
 */
export function DidNotLoad({ onClose }: { onClose: () => void }) {
  return (
    <div className="shell-missed card" role="alert">
      <p style={{ margin: 0 }}>That didn’t load. Refreshing the page fetches it again.</p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button className="btn" onClick={() => window.location.reload()}>
          Refresh
        </button>
        <button className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
