import { describe, expect, it } from 'vitest'
/* ⚠️ Vite's ?raw and ?inline rather than node:fs, as fight.test.ts does: `src` is typed for a
   browser (tsconfig.app.json has no node types), and `npm run typecheck` refuses node:fs here. */
import html from '../../index.html?raw'
import ogImage from '../../public/og-image.png?inline'
import robots from '../../public/robots.txt?raw'
import manifestText from '../../public/site.webmanifest?raw'
import sitemap from '../../public/sitemap.xml?raw'
import { site } from '../config/site'
import { HOME } from './homeContent'

/**
 * What the front door says before any script has run: index.html, and the three small files in
 * public/ that a crawler or a home-screen install reads instead of the page.
 *
 * ⚠️ NONE OF THIS IS RENDERED BY THE APP, WHICH IS WHY IT NEEDS A TEST. The title is in two files
 * and the description in five places, kept in step by a comment saying "change both together";
 * a comment cannot fail. The app would go on working perfectly with a link preview that promises
 * a room that was renamed a year ago — which is exactly what the sitemap was doing.
 *
 * Read as text and picked apart with regular expressions, on purpose: this runs in node with the
 * pure suites, and a DOM would cost more than the nine tags it is asked about.
 */

/** every attribute of every tag called `name`, in document order */
function tags(name: string, within = html): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = []
  for (const m of within.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'g'))) {
    const attrs: Record<string, string> = {}
    for (const a of m[1].matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = a[2]
    out.push(attrs)
  }
  return out
}

const metas = tags('meta')
const meta = (key: string) =>
  metas.filter((m) => m.name === key || m.property === key).map((m) => m.content)

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
const text = (fragment: string) => squash(fragment.replace(/<[^>]+>/g, ' '))

describe('index.html: what a visitor is promised before they arrive', () => {
  it('has the title the app restores on the way back to home', () => {
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1]
    expect(title).toBe(site.title)
    expect(meta('og:title')).toEqual([site.title])
    expect(meta('twitter:title')).toEqual([site.title])
  })

  it('says the same sentence to a search engine, a chat app and X', () => {
    expect(meta('description')).toEqual([site.description])
    expect(meta('og:description')).toEqual([site.description])
    expect(meta('twitter:description')).toEqual([site.description])
  })

  it('keeps the description to a length that survives being cut', () => {
    /* a result shows about 155 characters: the first sentence has to be whole inside that */
    const first = site.description.slice(0, site.description.indexOf('.') + 1)
    expect(first.length).toBeGreaterThan(60)
    expect(first.length).toBeLessThanOrEqual(155)
    expect(site.description.length).toBeLessThanOrEqual(200)
  })

  it('names one canonical address, and it is the site', () => {
    const canon = tags('link').filter((l) => l.rel === 'canonical')
    expect(canon.map((l) => l.href)).toEqual([site.url])
    expect(meta('og:url')).toEqual([site.url])
    expect(meta('og:type')).toEqual(['website'])
    expect(meta('og:site_name')).toEqual([site.name])
  })

  it('gives every scraper an absolute picture, and a large card', () => {
    const [image] = meta('og:image')
    expect(image).toBe(`https://${site.domain}/og-image.png`)
    expect(meta('twitter:image')).toEqual([image])
    expect(meta('twitter:card')).toEqual(['summary_large_image'])
    const [alt] = meta('og:image:alt')
    expect(alt.length).toBeGreaterThan(10)
    expect(meta('twitter:image:alt')).toEqual([alt])
  })

  it('declares the size the picture really is', () => {
    /* a PNG says its own size in its first chunk: width at byte 16, height at byte 20, each four
       bytes with the big end first. `?inline` hands the file over as a base64 data URL. */
    const png = atob(ogImage.slice(ogImage.indexOf(',') + 1))
    const u32 = (at: number) =>
      ((png.charCodeAt(at) << 24) |
        (png.charCodeAt(at + 1) << 16) |
        (png.charCodeAt(at + 2) << 8) |
        png.charCodeAt(at + 3)) >>>
      0
    expect(png.slice(1, 4)).toBe('PNG')
    expect(png.slice(12, 16)).toBe('IHDR')
    expect(meta('og:image:width')).toEqual([String(u32(16))])
    expect(meta('og:image:height')).toEqual([String(u32(20))])
  })

  it('has the basics a page is unusable without', () => {
    expect(/<html\s+lang="en"/.test(html)).toBe(true)
    expect(meta('viewport')).toEqual(['width=device-width, initial-scale=1.0'])
    expect(tags('meta').some((m) => m.charset?.toLowerCase() === 'utf-8')).toBe(true)
    /* `rel="robots"` is not a link type: robots.txt is found by its address, not by a tag */
    expect(tags('link').some((l) => l.rel === 'robots')).toBe(false)
  })

  it('tells a machine who this is, in words the page also says', () => {
    const raw = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1]
    const graph = (JSON.parse(raw ?? 'null') as { '@graph': Array<Record<string, unknown>> })[
      '@graph'
    ]
    const person = graph.find((n) => n['@type'] === 'Person')
    const web = graph.find((n) => n['@type'] === 'WebSite')
    expect(person?.name).toBe(site.name)
    expect(person?.url).toBe(site.url)
    expect(person?.sameAs).toEqual([site.socials.github, site.socials.linkedin])
    expect(web?.url).toBe(site.url)
    expect(web?.description).toBe(site.description)
    /* the site points at the person by id, so the two are one graph rather than two claims */
    expect((web?.author as { '@id': string })['@id']).toBe(person?.['@id'])
  })
})

describe('index.html with scripts off', () => {
  const body = html.slice(html.indexOf('<body'))
  const nojs = /<noscript>([\s\S]*?)<\/noscript>/.exec(body)?.[1] ?? ''

  it('has a front door, with the app’s own heading on it', () => {
    const h1 = [...nojs.matchAll(/<h1>([\s\S]*?)<\/h1>/g)].map((m) => text(m[1]))
    expect(h1).toEqual([HOME.hero.heading])
  })

  it('is one main landmark under a header', () => {
    expect(nojs.match(/<main>/g)?.length).toBe(1)
    expect(nojs.indexOf('<header>')).toBeGreaterThan(-1)
    expect(nojs.indexOf('<header>')).toBeLessThan(nojs.indexOf('<main>'))
  })

  it('lists what is in here in the words the hero uses', () => {
    /* the hero's sentence, minus its last full stop, has to appear whole */
    expect(text(nojs)).toContain(HOME.hero.inside.replace(/\.$/, ''))
  })

  it('says why the page is blank, and links somewhere that works without scripts', () => {
    expect(text(nojs)).toMatch(/needs JavaScript/)
    const links = tags('a', nojs).map((a) => a.href)
    expect(links).toEqual([site.socials.github, site.socials.linkedin])
    /* each link says where it goes — two links both reading "here" would not */
    const names = [...nojs.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((m) => text(m[1]))
    expect(new Set(names).size).toBe(names.length)
    for (const n of names) expect(n).toMatch(/GitHub|LinkedIn/)
  })
})

describe('public/: the files read instead of the page', () => {
  it('lists the one address the site has', () => {
    const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
    /* every room is a #fragment of one page — a sitemap of fragments is one page five times */
    expect(locs).toEqual([site.url])
  })

  it('points crawlers at that sitemap', () => {
    expect(robots).toContain(`Sitemap: ${site.url}sitemap.xml`)
  })

  it('describes the installed app the way the page is described', () => {
    const manifest = JSON.parse(manifestText) as Record<string, unknown>
    expect(manifest.description).toBe(site.description)
    expect(manifest.lang).toBe('en')
    expect(manifest.start_url).toBe('/')
  })
})
