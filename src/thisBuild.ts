/**
 * Which build of the site this page is: the address of its own first script, which carries a hash
 * and so is different after every deploy that changed anything.
 *
 * ⚠️ READ OFF THE PAGE AND NOT STAMPED IN, because the page is the only thing that knows. A tab
 * left open across a deploy is running the old build whatever the server has now. `null` on the
 * dev server, where the first script is /src/main.tsx and there are no builds to tell apart.
 *
 * In a file of its own because two things ask, and one of them (lazyRetry.tsx) is on the front
 * door, which is held to touching no storage: see src/site/landing.boundary.test.ts.
 */
export function thisBuild(doc: Document = document): string | null {
  return doc.querySelector('script[type="module"][src^="/assets/"]')?.getAttribute('src') ?? null
}
