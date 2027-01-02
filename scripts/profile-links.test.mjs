import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * ⚠️ /profile IS FOR TYPING, AND A LINK THIS SITE MAKES IS #profile?u=… (1 Jan 2027).
 *
 * Both open the same page, and /profile?u=somebody is the tidier one to share, so it is the one
 * somebody will reach for. The difference is who is sent the name. A browser does not send what is
 * after a #; what is after a ? goes to the host, and to any chat app that draws a card for the
 * link. So every door in the app, and every alert that is written for it, keeps the #.
 *
 * Nothing on screen would show the change, which is why the source is asked. It is here and not
 * beside the page's own tests (src/site/landing.meta.test.ts) because it reads every file there is.
 */

const ROOTS = ['src', 'server', 'supabase/functions', 'public']
const SOURCE = /\.(tsx?|m?js|html)$/
const files = ROOTS.flatMap((root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && SOURCE.test(e.name) && !/\.test\./.test(e.name))
    .map((e) => join(e.parentPath, e.name).split(sep).join('/')),
).filter((path) => !path.includes('/node_modules/'))

/* what a comment says about an address is not a link. ⚠️ Only a comment that starts after a space or
   a bracket: './*Engine.ts' is a pattern, and reading it as one would hide the code after it. */
const withoutComments = (text) =>
  text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(?<=^|[\s{(])\/\*[\s\S]*?\*\//gm, '')
    .replace(/(?<=^|\s)\/\/.*$/gm, '')
const code = files.map((path) => [path, withoutComments(readFileSync(path, 'utf8'))])
/** the files whose own code writes this down */
const making = (pattern) => code.filter(([, text]) => pattern.test(text)).map(([path]) => path)

/* ⚠️ NOT ONLY AFTER A SLASH. A whole link here is `${location.origin}${location.pathname}…`, and that
   pathname brings its own slash (src/circuit/inviteLink.ts), so the word comes straight after a }.
   Hence: after a slash, a } or the quote that opens the text. `profile?.x` and "your profile?" are
   not links, and neither starts that way. */
const PATH_LINK = /(?<=[/}'"`])profile(?:\.html)?\/?\?/

describe('the address in a link to somebody’s page', () => {
  it('is the one that keeps the name in the browser', () => {
    /* the doors there are, so a walk that found no files cannot pass */
    expect(making(/#profile\?u=/).length).toBeGreaterThan(5)
    expect(making(PATH_LINK)).toEqual([])
  })

  it('and the other kind is known however it is put together', () => {
    for (const link of [
      "'/profile?u=' + who",
      '`/profile.html?u=${who}`',
      '`${location.origin}${location.pathname}profile?u=${who}`',
      '`${site.url}profile?u=${who}`',
      "site.url + 'profile?u=' + who",
      "new URL('profile?' + asked, site.url)",
    ])
      expect(link).toMatch(PATH_LINK)
    for (const other of [
      "'#profile?u=' + who",
      '`${location.origin}${location.pathname}#profile?u=${who}`',
      'profile?.username',
      '{ profile?: Profile }',
      "'Leave your profile?'",
    ])
      expect(other).not.toMatch(PATH_LINK)
  })
})
