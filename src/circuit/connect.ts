// Wires the Circuit store to the right adapter: Supabase + realtime when a member is
// signed in (and Supabase is configured), localStorage otherwise. Re-wires on auth change.
import { circuitStore } from './store'
import { createLocalAdapter } from './localAdapter'
import { createSupabaseAdapter, clearCloudCache } from './supabaseAdapter'
import { fetchPublicCircuit, bundledPublicBoard } from './publicData'
import { hasFinanceSupabaseEnv } from '../finance/env'
import { onAuthStateChange, peekPersistedUserId } from '../finance/auth'
import type { CircuitAdapter } from './adapter'
import { previewMember } from '../dev/previewMember'

let local: ReturnType<typeof createLocalAdapter> | null = null
/**
 * ⚠️ ONE FOR EACH ACCOUNT, BECAUSE IT REMEMBERS. It holds the last board it loaded and the days and titles
 * it knows of. Two people can sign in on one page, and the second was given the first one's.
 */
let supa: { of: string; adapter: ReturnType<typeof createSupabaseAdapter> } | null = null
let current: CircuitAdapter | null = null
/** DEV only: the member preview's board — see dev/circuitPreview.ts */
let preview: CircuitAdapter | null = null

function pickAdapter() {
  if (preview) return preview
  // The persisted session is peeked synchronously — the old `await getUser()` here was a
  // network round-trip on EVERY mount, and when a stale token made it fail, a signed-in
  // member briefly got the demo sandbox (the "sign in" flash). If the session really is
  // dead, the queries fail, connectCircuit falls back, and the auth listener re-wires.
  const me = peekPersistedUserId()
  if (hasFinanceSupabaseEnv() && me) {
    if (supa?.of !== me) supa = { of: me, adapter: createSupabaseAdapter() }
    return supa.adapter
  }
  // Signed out: seed the local sandbox INSTANTLY from the bundled public board so the page
  // is never blank while the live board loads. The live data is pulled in the background
  // (see connectCircuit) — this matters most on Firefox, whose cross-site fetch is slower.
  if (!local) local = createLocalAdapter(bundledPublicBoard())
  return local
}

// Pull the live public board and, if it actually came back, refresh it into the signed-out
// sandbox. Guarded so it never clobbers the signed-in adapter if auth changed meanwhile.
async function refreshPublicInBackground() {
  const res = await fetchPublicCircuit().catch(() => null)
  if (res?.live && current === local) {
    local = createLocalAdapter(res.state, true)
    current = local
    await circuitStore.init(local)
  }
}

let wired = false
/** whether the Circuit has been opened in this page already — see `again` below */
let opened = false
export async function connectCircuit() {
  /**
   * ⚠️ `import.meta.env.DEV` SPELLED OUT HERE, not only inside `previewMember`. Vite replaces the
   * literal with `false` in a build, so this branch — and the dynamic import in it — is removed
   * before rollup decides what to keep. An imported boolean is not folded across the module
   * boundary the same way, and CLAUDE.md §2 has two notes about harness code that shipped anyway.
   */
  if (import.meta.env.DEV && previewMember && !preview) {
    const { createPreviewCircuitAdapter } = await import('../dev/circuitPreview')
    preview = createPreviewCircuitAdapter()
  }
  /**
   * ⚠️ OPENING THE CIRCUIT AGAIN, with the same board, fetches it fresh (OPEN-DECISIONS §20b). The
   * store keeps the board across visits and `init` does nothing for an adapter it already has, so
   * coming back from correcting a set in Chronicle used to show the total from before.
   */
  const tried = pickAdapter()
  const again = opened && tried === current
  current = tried
  if (again) void circuitStore.refresh()
  opened = true
  try {
    await circuitStore.init(tried)
  } catch {
    // cloud load THREW — fall back to the sandbox for now; the auth listener below re-wires the
    // moment the session settles. ⚠️ A READ THAT FAILED DOES NOT COME HERE: supabase-js resolves a
    // failure rather than throwing, and the adapter answers it with the last good board marked
    // `loadFailed`, which the room shows as "Couldn't load the board. Retry" (boardLoad.ts). The
    // sandbox would be the wrong answer to it — a member on Evan's demo board, logging into this
    // browser only. ⚠️ AND NOT WHEN SOMEBODY ELSE'S HAS TAKEN OVER SINCE: this is the answer to the one
    // that was tried.
    if (current === tried && tried !== local) {
      if (!local) local = createLocalAdapter(bundledPublicBoard())
      current = local
      await circuitStore.init(local).catch(() => undefined)
    }
  }
  if (!wired) {
    wired = true
    // when the member signs in/out, swap to Supabase / localStorage accordingly.
    // Only an EXPLICIT sign-out swaps away — the auth library also emits transient
    // null-session events mid-refresh, and reacting to those flashed the demo board
    // ("read-only, sign in") at signed-in members.
    onAuthStateChange((event, session) => {
      if (!session?.user && event !== 'SIGNED_OUT') return
      if (event === 'SIGNED_OUT') clearCloudCache() // next user/session starts clean
      const a = pickAdapter()
      if (a === current) return // no churn on token refreshes
      current = a
      void circuitStore.init(a).catch(() => undefined)
    })
  }
  // signed out → upgrade the bundled board to the live one in the background
  if (current === local) void refreshPublicInBackground()
}
