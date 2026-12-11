import { describe, expect, it } from 'vitest'
import { tellBeat } from './challenge'

/**
 * "Tell them", after beating somebody's best: the banner said "told them ✓" whatever the server
 * answered. A supabase-js call resolves on a refusal, and the send was awaited and thrown away
 * (found by the discarded-call lint rule, 10 Dec 2026). What is asked here is what a person is
 * told and what the server was sent, with the server standing in as a list of answers.
 */
type Answer = { data: unknown; error: unknown }
type Call = { fn: string; args: Record<string, unknown> | undefined }

function server(answers: Record<string, Answer | 'throws'>) {
  const sent: Call[] = []
  return {
    sent,
    rpc: (fn: string, args?: Record<string, unknown>) => {
      sent.push({ fn, args })
      const a = answers[fn]
      return a === 'throws' ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(a)
    },
  }
}
const ok = (data: unknown): Answer => ({ data, error: null })
const refused = (message: string): Answer => ({ data: null, error: { message } })

/* theirs and mine differ, so a sentence built from the wrong one reads wrong */
const WON = { mine: 815, theirs: 812, who: 'josh' }
const ROOM = '7f1c2a9e-0000-4000-8000-00000000d0d0'

describe('telling them you beat it', () => {
  it('opens the conversation with them and posts the line into it', async () => {
    const sb = server({ open_dm: ok(ROOM), send_chat_message: ok([{ id: 'm1' }]) })
    expect(await tellBeat(sb, WON)).toBeNull()
    expect(sb.sent).toEqual([
      { fn: 'open_dm', args: { p_username: 'josh' } },
      {
        fn: 'send_chat_message',
        args: { p_room: ROOM, p_body: '🐍 Beat your 812 — I got 815.' },
      },
    ])
  })

  it('is not told when the server refused the message', async () => {
    const sb = server({
      open_dm: ok(ROOM),
      send_chat_message: refused('your account is suspended'),
    })
    expect(await tellBeat(sb, WON)).toBe('Couldn’t send that.')
  })

  it('says the conversation would not open, and sends nothing into nowhere', async () => {
    const sb = server({ open_dm: refused('friends only'), send_chat_message: ok([]) })
    expect(await tellBeat(sb, WON)).toBe('Couldn’t open that conversation.')
    expect(sb.sent.map((c) => c.fn)).toEqual(['open_dm'])
  })

  /* not the network: supabase-js resolves a dropped connection as an error, which is the case above */
  it('is not told when either call throws instead of answering', async () => {
    expect(await tellBeat(server({ open_dm: 'throws' }), WON)).toBe('Couldn’t send that.')
    expect(await tellBeat(server({ open_dm: ok(ROOM), send_chat_message: 'throws' }), WON)).toBe(
      'Couldn’t send that.',
    )
  })
})
