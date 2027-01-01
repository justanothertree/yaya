import type { CSSProperties } from 'react'

/** ⚠️ The same sentence whether or not the address is anybody's: see sendPasswordReset. */
export function ResetSent({ style }: { style?: CSSProperties }) {
  return (
    <p className="muted" role="status" style={{ margin: 0, fontSize: '0.88rem', ...style }}>
      If that address has an account here, a reset link is on its way. It opens a page where you
      choose a new password. Check spam, and if nothing arrives, message Evan and he&apos;ll sort it
      out.
    </p>
  )
}
