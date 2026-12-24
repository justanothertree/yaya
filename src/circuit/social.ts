// Feed social layer — kudos (emoji reactions) + comments on a day's log. Members only,
// so it loads/subscribes through the authed Supabase client (RLS scopes everything to
// logs you can see). Signed out, the Feed simply doesn't use this.
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseClient } from '../finance/client'
import { previewMember } from '../dev/previewMember'
import { read, sessionOf, type Read } from '../lib/read'

export type Reaction = {
  log_id: string
  user_id: string
  emoji: string
  author_name: string | null
}
export type Comment = {
  id: string
  log_id: string
  user_id: string
  author_name: string | null
  body: string
  created_at: string
}

export const KUDOS = ['👍', '🔥', '💪', '👏', '🐐'] as const

/**
 * The longest comment the box takes: `circuit_log_comments_body_check` allows 1000 characters.
 * ⚠️ THE BOX HAD NO CAP, and `post` clears it without waiting for the answer, so a comment over the
 * limit vanished — the box emptied, nothing was posted and nothing said why (found in the pane
 * once the feed had a stand-in, OPEN-DECISIONS §22c). An input's `maxLength` counts UTF-16 units,
 * never fewer than the characters `char_length` counts, so capping at the same number can only
 * ever be stricter than the server. scripts/comment-cap.test.mjs holds this against the schema.
 */
export const COMMENT_MAX = 1000

function groupByLog<T extends { log_id: string }>(rows: T[]): Record<string, T[]> {
  const m: Record<string, T[]> = {}
  for (const r of rows) (m[r.log_id] ||= []).push(r)
  return m
}

/**
 * ⚠️ EVERY ACTION ANSWERS, null when it landed and a sentence when it did not (the Supabase failure
 * audit, social.ts:124-154). They returned nothing, so a refused comment, kudos or delete was simply
 * redrawn back by the next load with no word — and a comment's box had already been emptied.
 */
/**
 * Who a kudos or comment is signed as: a name, or how to name the uid it actually goes out as.
 * ⚠️ A FUNCTION FOR THE FEED, because the name it worked out before the uid was known is "Me", and a
 * post that recovered the uid on the spot was stored for good as written by "Me" (found in review).
 */
export type AuthorName = string | ((uid: string) => string)
const nameOf = (n: AuthorName, uid: string) => (typeof n === 'function' ? n(uid) : n)

export interface FeedSocial {
  uid: string | null
  reactionsByLog: Record<string, Reaction[]>
  commentsByLog: Record<string, Comment[]>
  /** the last load failed, so what is drawn may be out of date or missing — see `retry` */
  failed: boolean
  retry: () => void
  toggleReaction: (logId: string, emoji: string, authorName: AuthorName) => Promise<string | null>
  addComment: (logId: string, body: string, authorName: AuthorName) => Promise<string | null>
  deleteComment: (id: string) => Promise<string | null>
}

export type SocialRows = { reactions: Reaction[]; comments: Comment[] }

/** Both lists, or a failure — never "nobody has said anything" for a read that did not land. */
export async function loadSocial(sb: SupabaseClient): Promise<Read<SocialRows>> {
  const [r, c] = await Promise.all([
    read<Reaction[]>(sb.from('circuit_log_reactions').select('*')),
    read<Comment[]>(
      sb.from('circuit_log_comments').select('*').order('created_at', { ascending: true }),
    ),
  ])
  if (!r.ok) return r
  if (!c.ok) return c
  return { ok: true, data: { reactions: r.data, comments: c.data } }
}

/** A write's answer as the card says it: null when it landed. */
async function said(q: PromiseLike<{ data: unknown; error: unknown }>, failed: string) {
  const r = await read(q, { none: null })
  return r.ok ? null : failed
}

/**
 * The signed-in account's id, asked now — null when the session is signed out or unreadable.
 *
 * ⚠️ ASKED AGAIN WHENEVER IT IS MISSING, not once on mount: an unknown session at mount left the
 * feed with no uid for its whole life, so the "Try again" it now says could never succeed (found
 * in review). The session is read locally, so asking again costs nothing when it is there.
 */
export async function whoNow(sb: SupabaseClient): Promise<string | null> {
  try {
    const s = sessionOf(await sb.auth.getSession())
    return s.state === 'signed-in' ? (s.user as { id: string }).id : null
  } catch {
    return null
  }
}

/**
 * ⚠️ NO uid IS NOT "NOTHING TO DO". The uid comes from the session, and a session that could not
 * be read used to make posting return silently after the box had already been emptied.
 */
export async function postComment(
  sb: SupabaseClient,
  known: string | null,
  logId: string,
  body: string,
  authorName: AuthorName,
): Promise<string | null> {
  const text = body.trim()
  if (!text) return null
  const uid = known ?? (await whoNow(sb))
  if (!uid) return 'Couldn’t tell who you are, so that wasn’t posted. Try again.'
  return said(
    sb
      .from('circuit_log_comments')
      .insert({ log_id: logId, user_id: uid, body: text, author_name: nameOf(authorName, uid) }),
    'Couldn’t post that. It’s still in the box — try again.',
  )
}

export async function toggleKudo(
  sb: SupabaseClient,
  uid: string,
  mine: boolean,
  logId: string,
  emoji: string,
  authorName: string,
): Promise<string | null> {
  return mine
    ? said(
        sb
          .from('circuit_log_reactions')
          .delete()
          .eq('log_id', logId)
          .eq('user_id', uid)
          .eq('emoji', emoji),
        'Couldn’t take that kudos back. Try again.',
      )
    : said(
        sb
          .from('circuit_log_reactions')
          .insert({ log_id: logId, user_id: uid, emoji, author_name: authorName }),
        'Couldn’t give that kudos. Try again.',
      )
}

export async function removeComment(sb: SupabaseClient, id: string): Promise<string | null> {
  return said(
    sb.from('circuit_log_comments').delete().eq('id', id),
    'Couldn’t delete that comment. Try again.',
  )
}

/**
 * The comment box once Post has answered. ⚠️ IT KEEPS THE TEXT UNTIL THE INSERT HAS LANDED — the
 * draft rule rather than an outbox, which is the proposal's third answer — and on success it
 * empties only if it still holds what was sent, so a word typed meanwhile is not thrown away.
 */
export const afterPost = (now: string, sent: string, why: string | null) =>
  why
    ? now
    : now.startsWith(sent)
      ? /* ⚠️ ONLY WHAT CAME AFTER: keeping all of `now` kept the comment that had just landed, so
           the next Post sent it again (found in review) */
        now.slice(sent.length)
      : now

/** Reactions + comments for the feed. `enabled` is false when signed out (no-op). */
export function useFeedSocial(enabled: boolean): FeedSocial {
  /**
   * DEV only: the member preview has no session, so every read here answered nothing and the pane
   * could only ever show a feed with no kudos and no comments (OPEN-DECISIONS §22c). It gets a
   * double instead — dev/feedSocialPreview.ts — and this hook runs unchanged over it.
   * ⚠️ `import.meta.env.DEV` SPELLED OUT, as in circuit/connect.ts: Vite folds the literal to
   * `false` in a build, so the dynamic import is gone before rollup decides what to keep, and a
   * production page has the real client from its first render.
   */
  const [sb, setSb] = useState<SupabaseClient | null>(() =>
    import.meta.env.DEV && previewMember ? null : getSupabaseClient(),
  )
  useEffect(() => {
    if (!(import.meta.env.DEV && previewMember)) return
    let live = true
    void import('../dev/feedSocialPreview').then((m) => {
      if (live) setSb(m.previewSocialClient() as unknown as SupabaseClient)
    })
    return () => {
      live = false
    }
  }, [])
  const [uid, setUid] = useState<string | null>(null)
  const [reactions, setReactions] = useState<Reaction[]>([])
  const [comments, setComments] = useState<Comment[]>([])
  const [failed, setFailed] = useState(false)

  /* ⚠️ A FAILED LOAD KEEPS WHAT WAS DRAWN AND SAYS SO, rather than replacing it with nothing */
  const load = useCallback(async () => {
    if (!sb) return
    const r = await loadSocial(sb)
    setFailed(!r.ok)
    if (!r.ok) return
    setReactions(r.data.reactions)
    setComments(r.data.comments)
  }, [sb])

  useEffect(() => {
    if (!enabled || !sb) return
    /* the session, read locally — a refresh that failed is `unknown`, and posting then says so */
    void whoNow(sb).then(setUid)
    void load()
    const ch = sb
      .channel('circuit-social', { config: { private: true } })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'circuit_log_reactions' },
        () => load(),
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'circuit_log_comments' }, () =>
        load(),
      )
      .subscribe((status, err) => {
        if (status !== 'SUBSCRIBED' && status !== 'CLOSED')
          console.warn(
            `[realtime] circuit-social: ${status}${err ? ` — ${err.message}` : ''} (not live)`,
          )
      })
    return () => {
      void sb.removeChannel(ch)
    }
  }, [enabled, sb, load])

  const reactionsByLog = useMemo(() => groupByLog(reactions), [reactions])
  const commentsByLog = useMemo(() => groupByLog(comments), [comments])

  const toggleReaction = useCallback(
    async (logId: string, emoji: string, authorName: AuthorName) => {
      if (!sb) return null
      const me = uid ?? (await whoNow(sb))
      if (!me) return 'Couldn’t tell who you are. Try again.'
      if (me !== uid) setUid(me)
      const mine = reactions.some(
        (r) => r.log_id === logId && r.user_id === me && r.emoji === emoji,
      )
      const why = await toggleKudo(sb, me, mine, logId, emoji, nameOf(authorName, me))
      await load()
      return why
    },
    [sb, uid, reactions, load],
  )

  const addComment = useCallback(
    async (logId: string, body: string, authorName: AuthorName) => {
      if (!sb) return null
      const me = uid ?? (await whoNow(sb))
      if (me && me !== uid) setUid(me)
      const why = await postComment(sb, me, logId, body, authorName)
      if (!why) await load()
      return why
    },
    [sb, uid, load],
  )

  const deleteComment = useCallback(
    async (id: string) => {
      if (!sb) return null
      const why = await removeComment(sb, id)
      await load()
      return why
    },
    [sb, load],
  )

  const retry = useCallback(() => void load(), [load])

  return {
    uid,
    reactionsByLog,
    commentsByLog,
    failed,
    retry,
    toggleReaction,
    addComment,
    deleteComment,
  }
}

/**
 * The card's one line about the last thing that did not land: what it says, which action said it,
 * and the latest place in line handed out when it appeared.
 */
export type Said = { text: string; from: string; seen: number }

/**
 * The line after an action answers. Every action takes a place in line (`started`) when it begins;
 * `now` is the latest place handed out when its answer arrives.
 *
 * A failure says so, replacing whatever was there. A success clears the line when it is the same
 * action's, or when it was STARTED AFTER the failure appeared — the person has acted since seeing it.
 * ⚠️ BOTH HALVES WERE FOUND IN REVIEW. Replaced by every answer, a sibling kudos that was already in
 * flight wiped a refusal the moment after it appeared (third review); cleared only by the same
 * action, a failed delete stayed for ever, because the comment was gone and its own success could
 * never come (fourth review). In flight beside it, keep it; begun after it, clear it.
 */
export const sayAfter = (
  prev: Said | null,
  from: string,
  why: string | null,
  started: number,
  now: number,
): Said | null =>
  why
    ? { text: why, from, seen: now }
    : prev && (prev.from === from || started > prev.seen)
      ? null
      : prev
