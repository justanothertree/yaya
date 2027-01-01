# `/resume` is a real path

1 Jan 2027. Hash routing hid the résumé from a typed address.
`https://evancook.dev/resume` was a 404 (asked with curl that day). The home page already is the
résumé — the button prints it — and `#resume` has opened Home since the rooms were merged.

## What was done

`public/resume.html` is a branded page that sends the browser to `/#home`. GitHub Pages already
serves `singer-vibe.html` at `/singer-vibe` (HTTP 200, asked the same day), so `/resume` is that
same mapping. The router is unchanged.

The hash is `#home` rather than `/`. A member opening a bare address is sent to Feed
(`landingOf` in `src/nav/places.ts`); `#home` is somebody asking for the portfolio, which is what
typing `/resume` asked for.

A crawler or a chat unfurl reads this file and does not run the app, so it carries the front
door's title, description and picture, and names `https://evancook.dev/` as canonical. `/resume`
does not become a second listing of the same words, and for the same reason it is not in the
sitemap.

## What was left

`/profile` is not a matching redirect. A shared page is `#profile?u=…`, and `#profile` with no name
asks a signed-out visitor to sign in, so `/profile` is not a page anybody was sent.

`/contact` would be the same one-file redirect onto `#contact`, which is a public room. It was
not added: the address people type and paste for this finding is `/resume`.

`/resume/` (trailing slash) is a different request. GitHub Pages does not serve `resume.html`
there; a folder would. Nor does it serve `/Resume`: the host minds capitals. The typed address has
neither.

## What a deploy still has to show

The host serving `resume.html` at `/resume` cannot be seen until this is on `main`. After the
Pages deploy: `curl -sI https://evancook.dev/resume` should be **200**, the body should send the
browser to `/#home`, and a browser opened on that address should land on the front page.
`/does-not-exist` should still be the branded 404.
