# `/profile` is a real address

1 Jan 2027. Asked for after `/resume` (`docs/2027-01-01-resume-path.md`), which left `/profile` out.
Typing `evancook.dev/profile` got the 404 page, and `/profile?u=somebody` lost the name with it.
There is no SQL.

## What was done

**`public/profile.html`** is the same kind of file as `resume.html`: GitHub Pages serves it at
`/profile`, and it sends the browser on to the room in the app.

| The address typed | Signed in                   | Signed out                                                          |
| ----------------- | --------------------------- | ------------------------------------------------------------------- |
| `/profile`        | your own page               | "Profiles are for members — sign in to see who's who."              |
| `/profile?u=name` | that member's page          | their page if they publish it; if not, "This page is not published" |
| `/profile?demo=1` | the demo page               | the demo page                                                       |
| `/profile/`       | the 404 page, as `/resume/` | the same                                                            |

**A plain `#profile` is your own page when you are signed in.** It said "No one to show — open a
profile from a member's name" to somebody who had asked for their own, so the new file alone would
have been a way to a dead end. Profile is told who is reading, and uses it only when the address
names nobody, somebody is signed in, and it is not the demo. The address stays `#profile`, so a
new handle needs nothing rewritten.

Your handle is read after the page has opened. Until the answer comes the page says "Loading
profile…", and if the read failed it says so, with Retry, as the menu does. Retry says "Retrying…" and cannot be
pressed again until that read answers. `useMe` tells the two
apart from an account with no handle, which is one that has not finished joining. That one is still
told "No one to show", because there is nothing to wait for.

Three things beside it were the same question and are fixed with it:

- **"Your profile" in What's here did nothing on somebody else's page.** It asked for the profile
  room, which was already open. What's here and the two menus all put your name in the address now.
- **On the canvas, the Profile window lost its person when another room was pressed.** `#chat` names
  nobody, so the window went to "No one to show", and with the change above it would have gone to
  your page instead. It follows only an address that is for the profile room now.
- **Your page opened in the read view when it should have opened in the editor**, in two ways.
  `edit=look` is the address that asks for the editor, and it worked only when your page was already
  open: arriving on a page turns the editor off, and this address did not turn it on again. And
  coming back to your page from somebody else's gave the read view whichever way yours opens, because
  the page remembered it had already opened yours. It is decided again on every arrival now.

## Where the file differs from `resume.html`, and why

1. **Only a script moves you on.** A refresh tag cannot carry the name, and it could go first and
   lose it. With scripts off the page says so, and has one link to the front page.
2. **Only three things are carried over: `u`, `demo` and `edit`.** They are all Profile reads, and a
   test asks it. Passing on the whole of what was typed would have been a shorter script, and the
   fixed `/#profile` at the start already keeps anybody from being sent to another site. But
   supabase-js signs a tab in from tokens it finds after the `#`, so a `/profile` link could have
   carried somebody else's sign-in behind the name. `/#access_token=…` can already be written by
   hand, so this is not a hole being closed; it is one not opened a second time. Each value is
   written out again, so a name with an `&` in it stays a name.
3. **The typed address is not handed on as where you came from.** Any script on the front page can
   read that, and here it would be `/profile?u=somebody`. A `no-referrer` tag above the script leaves
   it empty. That is all the tag does: see the page counter below.
4. **Not for search, and the card names nobody.** `noindex`, no canonical and no `og:url`. The rest of
   the card is the front page's, which is what a `#profile?u=` link shows today. The host sends the
   same file whatever follows the `?`, so it cannot show whether a name exists.

## Who hears the name

`/profile?u=somebody` is sent to GitHub, which serves the site, and to any chat app that draws a card
for a pasted link. No file here can change that. A browser does not send what follows a `#`, so
**every link the app makes is still `#profile?u=`**, and `scripts/profile-links.test.mjs` fails if one
is written as `profile?u=` without it. `/profile` is for typing.

The page counter is somebody else's script, and `index.html` loads it on the page you land on. It could
read the name from the `#` address there, as it could for every `#profile?u=` link before this. Whether
it sends that part was not checked.

A stranger trying names learns nothing new. A name nobody has, a page that is not published and a
call that failed all read the same.

## What was left

- **Signing in from that line goes to Feed**, as signing in does from anywhere but a park or scrap
  link (§98).
- **`/contact`** is the only other address worth a file. It would be one file, and one row in the
  table in `src/site/landing.meta.test.ts`.
- **`/profile/` and `/Profile`** are 404s, as `/resume/` and `/Resume` are.

## What a deploy still has to show

That the host serves `profile.html` at `/profile`, whatever follows the `?`. After the Pages deploy:

- `curl -sI https://evancook.dev/profile` and `https://evancook.dev/profile?demo=1` should be **200**.
- `https://evancook.dev/profile/` and `/does-not-exist` should still be the branded 404.
- `/profile?demo=1` in a browser should open the demo page, with `/#profile?demo=1` in the address.
- `/profile`, signed in, should open your own page.
