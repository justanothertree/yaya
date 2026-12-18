/**
 * The relay's Lab door (server/lib/labDoor.mjs), typed for the TESTS that import it: wire.test.ts
 * holds wire.ts's limits to `LAB`, and the relay double (src/lab/live/__fixtures__/labRelay.ts)
 * routes every frame through the door's own functions rather than a copy of them.
 *
 * ⚠️ NOTHING THAT SHIPS MAY IMPORT IT. The module measures bytes with node's `Buffer`, and the
 * client keeps its own copies of the two limits it needs (wire.ts), held to these by a test.
 * Only what the tests use is declared, each signature as the module's own comments give it.
 */
declare module '*/server/lib/labDoor.mjs' {
  export const LAB: Readonly<{
    vouchMs: number
    doorMs: number
    vouched: number
    rooms: number
    tables: number
    tabs: number
    bytes: number
    socketHz: number
    personHz: number
    roomHz: number
    globalHz: number
    friendTtl: number
    friendMax: number
  }>
  export const SAY: Readonly<Record<string, string>>
  export function isLabId(id: unknown): boolean
  export function looksLab(id: unknown): boolean
  export function helloAgain(
    table: string | null | undefined,
    want: string,
    inRoom?: boolean,
  ): null | 'same' | 'one-table'
  export function kindAllowed(type: unknown): boolean
  export function readLab(
    msg: unknown,
    vouchedUids: Iterable<string>,
  ): { d: string; to: string | null } | null
  export function rate(
    times: readonly number[],
    now: number,
    perSec: number,
  ): { ok: boolean; times: number[] }
  export function forgetSpent(windows: Map<string, number[]>, now: number): void
  export function reachesAnother(uid: string, uids: readonly string[]): boolean
  export function charge(
    windows: readonly (readonly [readonly number[], number])[],
    now: number,
  ): { ok: boolean; times: number[][] }
  export function vouchTimerCloses(state: { sentAuth?: boolean } | null | undefined): boolean
  export function helloFrames(id: string): { type: 'welcome'; id: string }[]
  export function leaveFrames(
    from: string,
    wasVouched: boolean,
  ): { type: 'lab-gone'; from: string }[]
  export function doorFor(): {
    held: (vouched: readonly string[]) => string[]
    check: (a: {
      uid: string
      vouched: () => string[]
      elsewhere: () => string[][]
      heldElsewhere?: () => string[][]
      ask: (other: string) => 'yes' | 'no' | 'unsure' | Promise<'yes' | 'no' | 'unsure'>
      gone?: () => boolean
      enter: () => void
    }) => Promise<string | null>
  }
}
