import { getSupabaseClient } from '../finance/client'
import { previewMember } from '../dev/previewMember'
import {
  pvBranchArchive,
  pvBranchDrop,
  pvBranchMove,
  pvBranchSave,
  pvBranchSetPrivate,
  pvBranchesMine,
  pvFile,
  pvFiledMine,
} from '../dev/branchPreview'
import {
  treeWalks,
  type ChronicleBranch,
  type DropResult,
  type FileKind,
  type FileResult,
  type Filing,
  type PrivateResult,
} from './branches'

/**
 * The branch RPCs, typed. Same rules as cloud.ts: the account is the only copy, every write is a
 * round trip, and each call has a `previewMember` twin (src/dev/branchPreview.ts) so the room can be
 * driven in the pane without a session.
 *
 * ⚠️ A FAILED READ IS NULL, NEVER AN EMPTY TREE. supabase-js does not throw: a dropped connection
 * comes back as `{ data: null, error }`, and reading that as "no branches" would show somebody a
 * bare trunk and invite them to build a second tree over the first. The room says it could not
 * load instead (docs/2026-11-27-supabase-failure-audit.md).
 *
 * ⚠️ AND AN ANSWER IS READ FAIL-CLOSED. `ok` is true only when the server said true; a branch whose
 * privacy is missing reads as private. The room asks first on anything less than a clear yes.
 *
 * ⚠️ NOTHING HERE PUTS A BRANCH IN A URL, A LOG OR STORAGE. A branch's name is as private as the
 * branch (branchPrivacy.test.ts checks the source of every branch module for it).
 */

const str = (v: unknown): string => (v == null ? '' : String(v))
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : [])
const count = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

/** One row of chronicle_branches_mine, read so that nothing missing can make it look more open. */
export function toBranch(r: Record<string, unknown>): ChronicleBranch {
  const filed = (r.filed ?? {}) as Record<string, unknown>
  return {
    id: str(r.id),
    parent: r.parent == null ? null : str(r.parent),
    name: str(r.name),
    description: str(r.description),
    keywords: list(r.keywords),
    synonyms: list(r.synonyms),
    rootWords: list(r.rootWords),
    private: r.private !== false,
    /* filled in below from the whole list when the server did not say */
    hidden: r.hidden === false ? false : true,
    sort: count(r.sort),
    colour: typeof r.colour === 'string' && r.colour ? r.colour : null,
    archived: r.archived === true,
    filed: {
      activities: count(filed.activities),
      goals: count(filed.goals),
      routines: count(filed.routines),
      notes: count(filed.notes),
    },
  }
}

export function toBranches(data: unknown): ChronicleBranch[] | null {
  if (!Array.isArray(data)) return null
  const raw = data.filter(
    (r): r is Record<string, unknown> => !!r && typeof r === 'object' && r.id != null,
  )
  const rows = raw.map(toBranch)
  /* a row the server sent without `hidden` gets the same walk the readers use, which fails closed */
  const walks = treeWalks(rows)
  return rows.map((r, i) =>
    raw[i].hidden === undefined ? { ...r, hidden: walks.hiddenHere(r.id) } : r,
  )
}

const KINDS: readonly FileKind[] = ['activity', 'goal', 'routine', 'note']

export function toFilings(data: unknown): Filing[] | null {
  if (!Array.isArray(data)) return null
  return data
    .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
    .filter((f) => KINDS.includes(f.kind as FileKind) && f.id != null && f.branch != null)
    .map((f) => ({ kind: f.kind as FileKind, id: str(f.id), branch: str(f.branch) }))
}

export function toFileResult(data: unknown): FileResult | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  return {
    ok: d.ok === true,
    branch: d.branch == null ? null : str(d.branch),
    narrowed: d.narrowed === true,
    widens: count(d.widens),
  }
}

export function toPrivateResult(data: unknown): PrivateResult | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  return { ok: d.ok === true, private: d.private !== false, widens: count(d.widens) }
}

export function toDropResult(data: unknown): DropResult | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  return { ok: d.ok === true, widens: count(d.widens) }
}

type Why = { why: string }
const why = (error: { message?: string } | null, fallback: string): Why => ({
  why: error?.message || fallback,
})

/* ── reads ─────────────────────────────────────────────────────────────────────────────────── */

/** Your branches, flat; null when they could not be read. */
export async function myBranches(): Promise<ChronicleBranch[] | null> {
  if (previewMember) return pvBranchesMine()
  const { data, error } = await getSupabaseClient().rpc('chronicle_branches_mine')
  return error ? null : toBranches(data)
}

/** Where each of your filed things is; null when it could not be read. */
export async function myFilings(): Promise<Filing[] | null> {
  if (previewMember) return pvFiledMine()
  const { data, error } = await getSupabaseClient().rpc('chronicle_filed_mine')
  return error ? null : toFilings(data)
}

/* ── writes ────────────────────────────────────────────────────────────────────────────────── */

/**
 * What a save may change. ⚠️ UNDEFINED IS "I AM NOT TALKING ABOUT THIS" and reaches the server as
 * null, which leaves the field alone; '' clears the description or colour and [] clears a list.
 * The parent is only for a new branch: moving is `moveBranch`.
 */
export type BranchFields = {
  name?: string
  description?: string
  keywords?: string[]
  synonyms?: string[]
  rootWords?: string[]
  colour?: string
  sort?: number
}

/** Make a branch (no `id`) in `parent`, or change one. */
export async function saveBranch(
  f: BranchFields & { id?: string; parent?: string | null },
): Promise<{ id: string } | Why> {
  if (previewMember) return pvBranchSave(f)
  const { data, error } = await getSupabaseClient().rpc('chronicle_branch_save', {
    p_id: f.id ?? null,
    p_parent: f.parent ?? null,
    p_name: f.name ?? null,
    p_description: f.description ?? null,
    p_keywords: f.keywords ?? null,
    p_synonyms: f.synonyms ?? null,
    p_root_words: f.rootWords ?? null,
    p_colour: f.colour ?? null,
    p_sort: f.sort ?? null,
  })
  if (error) return why(error, 'that did not save')
  return data ? { id: str(data) } : { why: 'that did not save — nothing came back' }
}

/** Move a branch and everything in it. Answers whether it ended up private. */
export async function moveBranch(
  id: string,
  parent: string | null,
  sort?: number,
): Promise<{ private: boolean } | Why> {
  if (previewMember) return pvBranchMove(id, parent, sort)
  const { data, error } = await getSupabaseClient().rpc('chronicle_branch_move', {
    p_id: id,
    p_parent: parent,
    p_sort: sort ?? null,
  })
  if (error) return why(error, 'that did not move')
  return { private: data !== false }
}

/** Put a branch away, or bring it back. Its privacy does not change either way. */
export async function archiveBranch(id: string, archived: boolean): Promise<Why | null> {
  if (previewMember) return pvBranchArchive(id, archived)
  const { error } = await getSupabaseClient().rpc('chronicle_branch_archive', {
    p_id: id,
    p_archived: archived,
  })
  return error ? why(error, 'that did not change') : null
}

/** Drop a branch with nothing inside. ok false: things would start showing, and nothing changed. */
export async function dropBranch(id: string, confirm = false): Promise<DropResult | Why> {
  if (previewMember) return pvBranchDrop(id, confirm)
  const { data, error } = await getSupabaseClient().rpc('chronicle_branch_drop', {
    p_id: id,
    p_confirm: confirm,
  })
  if (error) return why(error, 'that did not drop')
  return toDropResult(data) ?? { why: 'that did not drop — nothing came back' }
}

/** File a thing in a branch, or take it out with null. ok false: it would start showing, and nothing changed. */
export async function fileThing(
  kind: FileKind,
  id: string,
  branch: string | null,
  confirm = false,
): Promise<FileResult | Why> {
  if (previewMember) return pvFile(kind, id, branch, confirm)
  const { data, error } = await getSupabaseClient().rpc('chronicle_file', {
    p_kind: kind,
    p_id: id,
    p_branch: branch,
    p_confirm: confirm,
  })
  if (error) return why(error, 'that did not file')
  return toFileResult(data) ?? { why: 'that did not file — nothing came back' }
}

/**
 * Make a branch private (at once) or open (asks first). ok false: things would start showing, and
 * nothing changed. ⚠️ THE SERVER FUNCTION IS PART 4B AND SHIPS LAST: until it is applied this
 * answers the server's "could not find the function", which the room shows as a refusal.
 */
export async function setBranchPrivate(
  id: string,
  priv: boolean,
  confirm = false,
): Promise<PrivateResult | Why> {
  if (previewMember) return pvBranchSetPrivate(id, priv, confirm)
  const { data, error } = await getSupabaseClient().rpc('chronicle_branch_set_private', {
    p_id: id,
    p_private: priv,
    p_confirm: confirm,
  })
  if (error) return why(error, 'that did not change')
  return toPrivateResult(data) ?? { why: 'that did not change — nothing came back' }
}

export const isWhy = (v: unknown): v is Why => !!v && typeof v === 'object' && 'why' in v
