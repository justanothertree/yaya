# `/resume` is a real path

1 Jan 2027. Finding 8 of the website audit: hash routing hid the résumé from a typed address.
`https://evancook.dev/resume` was a 404 (asked with curl that day). The home page already is the
résumé — the button prints it — and `#resume` has opened Home since the rooms were merged.

## What was done

`public/resume.html` is a branded page that sends the browser to `/#home`. GitHub Pages already
serves `singer-vibe.html` at `/singer-vibe` (HTTP 200, asked the same day), so `/resume` is that
same mapping. The router is unchanged.

The hash is `#home` rather than `/`. A member opening a bare address is sent to Feed
(`landingOf` in `src/nav/places.ts`); `#home` is somebody asking for the portfolio, which is what
typing `/resume` asked for.

`/#home` is also what a crawler and a chat unfurl can follow without running the app. The page
carries the front door's title, description and picture, and names `https://evancook.dev/` as
canonical, so `/resume` does not become a second listing of the same words.

## What was left

`/profile` is not a matching redirect. Profile is members-only for a signed-out visitor, a shared
page is `#profile?u=…`, and `/profile` with no name is not a page anybody was sent.

`/contact` would be the same one-file redirect onto `#contact`, which is a public room. It was
not added: the address people type and paste for this finding is `/resume`.

`/resume/` (trailing slash) is a different request. GitHub Pages does not serve `resume.html`
there; a folder would. The typed address has no slash.

## What a deploy still has to show

The host serving `resume.html` at `/resume` cannot be seen until this is on `main`. After the
Pages deploy: `curl -sI https://evancook.dev/resume` should be **200**, the body should send the
browser to `/#home`, and a browser opened on that address should land on the front page.
`/does-not-exist` should still be the branded 404.
