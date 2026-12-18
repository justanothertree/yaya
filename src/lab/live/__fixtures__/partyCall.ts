/**
 * A call between mounted tabs, in memory: what the live table's hook tests mock voiceSession, the
 * party, the Lab's gate and a tab's visibility with, so several renderHooks in one document can
 * each be a person on one call (useLiveTable.hook.test.ts). Tests only.
 *
 * Delivery is liveCall.ts's rule, for listeners rather than values: a party message goes to every
 * tab on the call but its sender's own account, in the order sent, `lag` ms later, as the
 * receiving tab (labRelay's `as`), and a tab of the same account never hears it — voiceSession's
 * dispatch drops a message whose `from` is its own id, and one account's two tabs share one.
 *
 * ⚠️ EACH ANSWER IS FOR THE TAB WHOSE CODE IS RUNNING (the relay double's `current`), which the
 * test's render callback and every delivery set: who I am, who is on my call, who is on my toy and
 * whether my tab is hidden are all different questions on different tabs. A snapshot is cached
 * per tab and per change, as useSyncExternalStore requires.
 */
import { useSyncExternalStore } from 'react'
import type { PartyHere } from '../../../party/party'
import type { PartyEnvelope } from '../../../voice/voiceSession'
import type { LabRelay } from './labRelay'

type Tab = {
  owner: string
  uid: string
  name: string
  inCall: boolean
  /** the toy this tab is on, or null */
  toy: string | null
  hidden: boolean
  /** accounts whose presence on a toy has not reached this tab yet */
  blind: Set<string>
  /** accounts this tab's call roster does not have yet */
  unknown: Set<string>
}

export function partyCall(relay: LabRelay, opts: { lag?: number } = {}) {
  const lag = opts.lag ?? 20
  const tabs = new Map<string, Tab>()
  const listeners = new Map<string, Set<(m: PartyEnvelope) => void>>()
  const stores = new Set<{ owner: string; fn: () => void }>()
  const hereCache = new Map<string, { key: string; here: Record<string, PartyHere[]> }>()
  let gate = true
  const drops: ((from: string, to: string, kind: string, body: unknown) => boolean)[] = []
  /** tabs whose deliveries wait, in order, until let go: a slow call to one tab */
  const held = new Map<string, (() => void)[]>()
  let version = 0
  const OPEN = Object.freeze({ allowed: true as const })
  const SHUT = Object.freeze({ allowed: false as const, why: 'stranger' as const })

  const mine = () => tabs.get(relay.current)
  /** every subscriber hears a change, as its own tab */
  const notify = () => {
    version++
    for (const s of [...stores]) relay.as(s.owner, s.fn)
  }
  const subscribe = (fn: () => void) => {
    const s = { owner: relay.current, fn }
    stores.add(s)
    return () => void stores.delete(s)
  }

  const c = {
    /** every party message sent, as the sending tab put it on the call */
    sends: [] as { owner: string; uid: string; kind: string; body: unknown }[],
    tabs,
    join(owner: string, uid: string, name: string, toy: string | null) {
      tabs.set(owner, {
        owner,
        uid,
        name,
        inCall: true,
        toy,
        hidden: false,
        blind: new Set(),
        unknown: new Set(),
      })
      notify()
    },
    set(owner: string, patch: Partial<Omit<Tab, 'owner' | 'uid'>>) {
      Object.assign(tabs.get(owner)!, patch)
      notify()
    },
    /** a tab closes: off the call and off the toy */
    leave(owner: string) {
      tabs.delete(owner)
      listeners.delete(owner)
      notify()
    },
    /** the call loses the next message from one account to another that matches */
    drop(rule: (from: string, to: string, kind: string, body: unknown) => boolean) {
      drops.push(rule)
    },
    dropped: [] as { from: string; to: string; kind: string; body: unknown }[],
    /**
     * Hold what the call delivers to one tab, and let it go in order: the relay is quicker than
     * the call, so a claim can reach a tab before the start of the round it claims
     */
    hold(owner: string, on: boolean) {
      if (on) {
        if (!held.has(owner)) held.set(owner, [])
        return
      }
      const waiting = held.get(owner) ?? []
      held.delete(owner)
      for (const go of waiting) go()
    },
    gate(open: boolean) {
      gate = open
      notify()
    },

    /* ── what the mocks answer ─────────────────────────────────────────────────────────── */

    myPeerId: (): string | null => {
      const t = mine()
      return t && t.inCall ? t.uid : null
    },
    sendParty(kind: string, body: unknown) {
      const t = mine()
      if (!t || !t.inCall) return
      const copy = JSON.parse(JSON.stringify(body)) as unknown
      c.sends.push({ owner: t.owner, uid: t.uid, kind, body: copy })
      for (const o of tabs.values()) {
        if (o.uid === t.uid || !o.inCall) continue
        const d = drops.findIndex((rule) => rule(t.uid, o.uid, kind, copy))
        if (d >= 0) {
          drops.splice(d, 1)
          c.dropped.push({ from: t.uid, to: o.uid, kind, body: copy })
          continue
        }
        const deliver = () => {
          if (!tabs.has(o.owner) || !o.inCall) return
          const m: PartyEnvelope = { from: t.uid, name: t.name, kind, body: copy }
          relay.as(o.owner, () => {
            for (const fn of [...(listeners.get(o.owner) ?? [])]) fn(m)
          })
        }
        setTimeout(() => {
          const waiting = held.get(o.owner)
          if (waiting) waiting.push(deliver)
          else deliver()
        }, lag)
      }
    },
    onParty(fn: (m: PartyEnvelope) => void) {
      const owner = relay.current
      if (!listeners.has(owner)) listeners.set(owner, new Set())
      listeners.get(owner)!.add(fn)
      return () => void listeners.get(owner)?.delete(fn)
    },
    subscribe,
    /** the call's peers as my tab's voiceSession has them: everybody else's account */
    voiceState() {
      const t = mine()
      const ids = new Set<string>()
      if (t?.inCall)
        for (const o of tabs.values())
          if (o.inCall && o.uid !== t.uid && !t.unknown.has(o.uid)) ids.add(o.uid)
      return {
        inCall: !!t?.inCall,
        roomId: t?.inCall ? 'room-1' : null,
        peers: [...ids].map((id) => ({ id })),
      }
    },
    partyState: () => ({ sharing: true }),
    /** who is on which Lab toy, as my tab's party has them: one entry an account */
    hereNow(): Record<string, PartyHere[]> {
      const t = mine()
      const lab = new Map<string, PartyHere>()
      if (t?.inCall)
        for (const o of tabs.values())
          if (o.inCall && o.toy && o.uid !== t.uid && !t.blind.has(o.uid) && !lab.has(o.uid))
            lab.set(o.uid, { id: o.uid, name: o.name, route: 'lab', sub: o.toy } as PartyHere)
      const key = `${version}`
      const was = hereCache.get(relay.current)
      if (was && was.key === key) return was.here
      const here: Record<string, PartyHere[]> = lab.size ? { lab: [...lab.values()] } : {}
      if (was && JSON.stringify(was.here) === JSON.stringify(here)) {
        was.key = key
        return was.here
      }
      hereCache.set(relay.current, { key, here })
      return here
    },
    verdict: () => (gate ? OPEN : SHUT),
    hiddenNow: () => mine()?.hidden ?? false,
  }
  return c
}

export type PartyCall = ReturnType<typeof partyCall>

/** the mocked usePartyHere and useAway, for the current tab */
export const useHereOf = (call: PartyCall) =>
  useSyncExternalStore(call.subscribe, call.hereNow, call.hereNow)
export const useHiddenOf = (call: PartyCall) =>
  useSyncExternalStore(call.subscribe, call.hiddenNow, call.hiddenNow)
