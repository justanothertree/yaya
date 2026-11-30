import { beforeEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { previewSocialClient, resetPreviewSocial } from '../dev/feedSocialPreview'
import { pvCircuitLogs } from '../dev/chroniclePreview'
import { PREVIEW_ME } from '../dev/previewMember'
import { afterPost, loadSocial, postComment, removeComment, sayAfter, toggleKudo } from './social'

/**
 * Kudos and comments under a Circuit log (the Supabase failure audit, circuit/social.ts:81-154).
 * Every write's answer was thrown away and every failed read became "nobody has said anything":
 *   · a comment the server refused vanished — the box had already been emptied, so the TEXT was
 *     gone, and nothing said why (the data-loss site the proposal's third answer names);
 *   · a getUser that failed left no uid, and posting returned silently, same loss;
 *   · a failed load drew every card with no kudos and no comments;
 *   · a refused kudo, un-kudo or delete was redrawn back without a word.
 * Against the double (dev/feedSocialPreview.ts, which keeps the server's rules) and a client that
 * fails, because both are things the live site does.
 */
const double = () => previewSocialClient() as unknown as SupabaseClient
const log = () => pvCircuitLogs()[0].id
const failing = (status = 0) => {
  const no = { data: null, error: { message: 'TypeError: Failed to fetch' }, status }
  const q = {
    select: () => q,
    order: () => Promise.resolve(no),
    insert: () => Promise.resolve(no),
    delete: () => q,
    eq: () => q,
    then: (res: (a: unknown) => unknown) => Promise.resolve(no).then(res),
  }
  return { from: () => q } as unknown as SupabaseClient
}

beforeEach(() => resetPreviewSocial())

describe('a comment', () => {
  it('that lands answers null', async () => {
    expect(await postComment(double(), PREVIEW_ME.id, log(), 'Nice one', 'Me')).toBeNull()
  })

  it('that the server cannot take says so, rather than nothing', async () => {
    expect(await postComment(failing(), PREVIEW_ME.id, log(), 'Nice one', 'Me')).toMatch(/\S/)
  })

  it('that the server refuses says so — somebody else’s log is refused, as RLS does', async () => {
    expect(await postComment(double(), 'someone-else', log(), 'Nice one', 'Me')).toMatch(/\S/)
  })
})

describe('the comment box after Post', () => {
  it('keeps the text when the post failed', () => {
    expect(afterPost('Nice one', 'Nice one', 'Couldn’t post that')).toBe('Nice one')
  })

  it('empties once the post has landed', () => {
    expect(afterPost('Nice one', 'Nice one', null)).toBe('')
  })
})

describe('kudos and deleting', () => {
  it('a kudo given twice is refused by the key, and says so', async () => {
    expect(await toggleKudo(double(), PREVIEW_ME.id, false, log(), '👍', 'Me')).toBeNull()
    expect(await toggleKudo(double(), PREVIEW_ME.id, false, log(), '👍', 'Me')).toMatch(/\S/)
  })

  it('a kudo or a delete that cannot reach the server says so', async () => {
    expect(await toggleKudo(failing(), PREVIEW_ME.id, false, log(), '👍', 'Me')).toMatch(/\S/)
    expect(await toggleKudo(failing(), PREVIEW_ME.id, true, log(), '👍', 'Me')).toMatch(/\S/)
    expect(await removeComment(failing(), 'pv-c-1')).toMatch(/\S/)
  })
})

describe('loading', () => {
  it('a failed load is a failure, never "no kudos and no comments"', async () => {
    expect(await loadSocial(failing(500))).toMatchObject({ ok: false })
  })

  it('a load that answers is both lists', async () => {
    const r = await loadSocial(double())
    expect(r.ok && r.data.reactions.length > 0 && r.data.comments.length > 0).toBe(true)
  })
})

describe('found in review, 29 Nov 2026', () => {
  it('a post with no uid yet asks the session again, rather than refusing for ever', async () => {
    /* the uid was read once on mount; an unknown session left it null for the life of the feed, so
       "Try again" could never succeed */
    expect(await postComment(double(), null, log(), 'Second try', 'Me')).toBeNull()
  })

  it('a post with no uid and a session that still cannot be read says so', async () => {
    const sb = Object.assign(failing(), {
      auth: {
        getSession: () => Promise.resolve({ data: { session: null }, error: { message: 'x' } }),
      },
    }) as unknown as SupabaseClient
    expect(await postComment(sb, null, log(), 'Second try', 'Me')).toMatch(/\S/)
  })

  it('after a post lands, the box keeps only what was typed after it — never the comment again', () => {
    expect(afterPost('Nice one, really', 'Nice one', null)).toBe(', really')
    expect(afterPost('Something else', 'Nice one', null)).toBe('Something else')
  })
})

describe('found in the second review, 29 Nov 2026', () => {
  it('a post that had to find out who you are is signed with YOUR name, not "Me"', async () => {
    /* the name was worked out before the uid was known, so a recovered post was stored for good as
       written by "Me"; the name is now resolved from the uid the post actually goes out as */
    const nameFor = (uid: string) => (uid === PREVIEW_ME.id ? 'Preview You' : 'Me')
    expect(await postComment(double(), null, log(), 'Signed properly', nameFor)).toBeNull()
    const r = await loadSocial(double())
    const mine = r.ok ? r.data.comments.find((c) => c.body === 'Signed properly') : undefined
    expect(mine?.author_name).toBe('Preview You')
  })
})

describe('found in the third review, 29 Nov 2026', () => {
  it('a kudos that failed keeps its message when a sibling kudos lands just after it', () => {
    /* two emojis may now be in flight at once; they share one line, and the success that finished
       last used to wipe the failure before anybody could read it */
    const failed = sayAfter(null, 'kudo:🔥', 'Couldn’t give that kudos. Try again.')
    expect(sayAfter(failed, 'kudo:👍', null)).toEqual(failed)
  })

  it('an action that lands clears its own earlier failure, and a new failure replaces any message', () => {
    const failed = sayAfter(null, 'kudo:🔥', 'Couldn’t give that kudos. Try again.')
    expect(sayAfter(failed, 'kudo:🔥', null)).toBeNull()
    expect(sayAfter(failed, 'post', 'Couldn’t post that.')).toEqual({
      text: 'Couldn’t post that.',
      from: 'post',
    })
  })
})
