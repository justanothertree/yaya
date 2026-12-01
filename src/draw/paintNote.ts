/**
 * The line under Paint's paper: where a drawing you keep ends up.
 *
 * ⚠️ IT DEPENDS ON SIGNING IN, AND FLATTENING IT TO ONE SENTENCE IS THE BUG THIS FILE EXISTS FOR.
 * It said "Nothing here is uploaded." to everybody. That was written about drawings living in
 * localStorage, five days after library/cloud.ts had made the gallery a cache of the account —
 * ⬇ Keep saves to the gallery, and the library watcher sends the change on. So for a member it
 * was false, and only a visitor's drawings stay put (until they sign in, when sync sends them).
 *
 * Pure so a test can ask it, and that test also asks the store whether each sentence is still
 * true — see paintNote.test.ts.
 */
export function paintNote(signedIn: boolean): string {
  return signedIn
    ? 'What you keep follows your account.'
    : 'What you keep stays in this browser — sign in and it follows your account.'
}
