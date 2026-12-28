/**
 * What went wrong with nobody to hear it, while something ran.
 *
 * The front page passes a synth's mistake on as a promise that fails, on purpose (homeSynth.ts has
 * why), so a test about one has to be the thing that hears it.
 *
 * ⚠️ WHOEVER ELSE IS LISTENING IS PUT ASIDE FOR THE DURATION, AND PUT BACK. A runner that hears it
 * too counts it against the whole file. With this the only ear, what goes unheard is the test's
 * own to judge.
 */
export async function unheardIn(during: () => Promise<void>): Promise<string[]> {
  type Ear = (why: unknown) => void
  /* Node's own event, which is where these are heard. src/ carries no Node types, hence the
     narrow shape (Investments.admin.test.tsx reaches it the same way). */
  const { process } = globalThis as unknown as {
    process: {
      listeners: (event: string) => Ear[]
      removeAllListeners: (event: string) => void
      on: (event: string, ear: Ear) => void
      off: (event: string, ear: Ear) => void
    }
  }
  const unheard: string[] = []
  const hear: Ear = (why) => void unheard.push(why instanceof Error ? why.message : String(why))
  const others = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  process.on('unhandledRejection', hear)
  try {
    await during()
  } finally {
    /* it is reported a turn or two after it happens, and by now `during` may have failed */
    for (let turn = 0; turn < 3; turn++) await new Promise((done) => setTimeout(done, 0))
    process.off('unhandledRejection', hear)
    for (const other of others) process.on('unhandledRejection', other)
  }
  return unheard
}
