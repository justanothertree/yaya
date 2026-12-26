import { describe, expect, it } from 'vitest'
/* ⚠️ Vite's ?raw and ?inline rather than node:fs, as fight.test.ts does: `src` is typed for a
   browser (tsconfig.app.json has no node types), and `npm run typecheck` refuses node:fs here. */
import html from '../../index.html?raw'
import notFound from '../../public/404.html?raw'
import ogImage from '../../public/og-image.png?inline'
import robots from '../../public/robots.txt?raw'
import manifestText from '../../public/site.webmanifest?raw'
import sitemap from '../../public/sitemap.xml?raw'
import appSource from '../App.tsx?raw'
import { site } from '../config/site'
import siteCss from '../index.css?raw'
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

describe('index.html: the theme, named before the first paint', () => {
  /* ⚠️ THE SAME RULE IN TWO FILES, SO ONE OF THEM IS ASKED WHAT THE OTHER SAYS. The stylesheet
     reaches a browser before the app does and draws the dark theme when none is named, so a
     device set to light was shown a dark empty page and then a white one (measured on the built
     page, 24 Dec 2026). The script in the head names the theme early by the app's rule. A copy
     kept in step by a comment is a copy that drifts: the app's rule is read out of App.tsx here
     and run beside the script, and the two have to agree for every visitor there is. */
  const head = html.slice(0, html.indexOf('<body'))
  const early = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])

  /** what the app's `theme` state starts as: its own initialiser, lifted out of the source */
  const appRule = (() => {
    const found = /useState<'light' \| 'dark' \| 'alt'>\(\(\) => \{([\s\S]*?)\n {2}\}\)/.exec(
      appSource,
    )
    if (!found)
      throw new Error(
        'App.tsx no longer starts its theme the way this test reads it. index.html names the ' +
          'theme before the app starts, by a copy of that rule: change the two together.',
      )
    /* the one piece of TypeScript in it is the cast on what storage hands back */
    const body = found[1].replace(/ as 'light' \| 'dark' \| 'alt' \| null/, '')
    return new Function('localStorage', 'window', body) as (
      storage: unknown,
      win: unknown,
    ) => string
  })()

  type Visitor = {
    saved: string | null
    system: 'light' | 'dark' | 'unknown'
    own: string | null
    /** the Text size they chose, how wide their window is, and whether they left it in windows */
    size?: string | null
    wide?: number
    canvas?: string | null
  }

  /** one visitor's browser, as far as the two rules look at it */
  function browser(v: Visitor, refuses = false) {
    const page: Record<string, string> = {}
    const style: Record<string, string> = {}
    const bar: Record<string, string> = { content: '#0b0f19' }
    const kept: Record<string, string | null | undefined> = {
      theme: v.saved,
      'theme.custom.on': v.own,
      ui_scale: v.size,
      canvas_mode_v1: v.canvas,
    }
    const storage = {
      getItem(key: string) {
        if (refuses) throw new Error('The operation is insecure.')
        return kept[key] ?? null
      },
    }
    const win = {
      innerWidth: v.wide ?? 1280,
      ...(v.system === 'unknown'
        ? {}
        : {
            matchMedia: (q: string) => ({
              matches: q === `(prefers-color-scheme: ${v.system})`,
            }),
          }),
    }
    const doc = {
      documentElement: {
        setAttribute: (k: string, val: string) => void (page[k] = val),
        style: { setProperty: (k: string, val: string) => void (style[k] = val) },
      },
      querySelector: (sel: string) =>
        sel === 'meta[name="theme-color"]'
          ? { setAttribute: (k: string, val: string) => void (bar[k] = val) }
          : null,
    }
    return { page, style, bar, storage, win, doc }
  }

  const run = (b: ReturnType<typeof browser>) =>
    new Function('localStorage', 'window', 'document', early[0])(b.storage, b.win, b.doc)

  const visitors: Visitor[] = []
  for (const saved of [null, 'light', 'dark', 'alt'])
    for (const system of ['light', 'dark', 'unknown'] as const)
      for (const own of [null, '0', '1']) visitors.push({ saved, system, own })

  it('is one small script in the head, ahead of the app', () => {
    expect(early.length).toBe(1)
    /* small enough to sit in the page itself: it holds up the first paint while it runs. (1,055
       characters on 25 Dec 2026, a third of them for the size of the text.) */
    expect(early[0].length).toBeLessThan(1200)
    expect(html.indexOf(early[0])).toBeLessThan(html.indexOf('src="/src/main.tsx"'))
    /* and what it has to correct is above it, already in the page when it runs */
    expect(html.indexOf('name="theme-color"')).toBeLessThan(html.indexOf(early[0]))
  })

  it('reads the app’s own rule, which answers as the app does', () => {
    /* the rule lifted out of App.tsx, asked the three things it can be asked */
    const ask = (v: Visitor) => {
      const b = browser(v)
      return appRule(b.storage, b.win)
    }
    expect(ask({ saved: 'alt', system: 'light', own: null })).toBe('alt')
    expect(ask({ saved: null, system: 'light', own: null })).toBe('light')
    expect(ask({ saved: null, system: 'dark', own: null })).toBe('dark')
    expect(ask({ saved: null, system: 'unknown', own: null })).toBe('dark')
    /* and the two other things the script leans on are still how the app does them */
    expect(appSource).toContain("localStorage.getItem('theme.custom.on') === '1'")
    expect(appSource).toContain(
      "document.documentElement.setAttribute('data-theme', customPalette ? 'custom' : theme)",
    )
  })

  it('names the theme the app is about to name, for every visitor without a palette', () => {
    const plain = visitors.filter((v) => v.own !== '1')
    expect(plain.length).toBe(24)
    for (const v of plain) {
      const b = browser(v)
      run(b)
      expect(b.page, JSON.stringify(v)).toEqual({ 'data-theme': appRule(b.storage, b.win) })
    }
    /* said outright as well, so the sweep above cannot pass by both sides being wrong together */
    const first = browser({ saved: null, system: 'light', own: null })
    run(first)
    expect(first.page['data-theme']).toBe('light')
    const chose = browser({ saved: 'dark', system: 'light', own: null })
    run(chose)
    expect(chose.page['data-theme']).toBe('dark')
  })

  it('leaves the page alone for somebody with a palette of their own', () => {
    const own = visitors.filter((v) => v.own === '1')
    expect(own.length).toBe(12)
    for (const v of own) {
      const b = browser(v)
      run(b)
      expect(b.page, JSON.stringify(v)).toEqual({})
      expect(b.bar, JSON.stringify(v)).toEqual({ content: '#0b0f19' })
      /* its colours, that is: they may have chosen a size as well */
      const large = browser({ ...v, size: '1.3' })
      run(large)
      expect(large.style, JSON.stringify(v)).toEqual({ '--ui-scale': '1.3' })
    }
  })

  describe('and the size somebody asked for their text, for the same reason', () => {
    /* ⚠️ THE APP SETS IT AFTER IT HAS DRAWN. At 130% on a phone the heading came up at 29.6px and
       jumped to 38.5 with everything under it, on nearly every visit (in Chrome, 25 Dec 2026).
       Held the way the theme is: the app's own rule, lifted out of App.tsx and run beside this. */
    const appSize = (() => {
      const lift = (what: string, pattern: RegExp) => {
        const found = pattern.exec(appSource)
        if (!found)
          throw new Error(
            `App.tsx no longer sets ${what} the way this test reads it. index.html sets the size ` +
              'of the text before the app starts, by a copy of that rule: change the two together.',
          )
        return found[1]
      }
      const min = lift('its smallest text', /const SCALE_MIN = ([\d.]+)\n/)
      const max = lift('its largest text', /const SCALE_MAX = ([\d.]+)\n/)
      const pref = lift('where canvas mode is kept', /const CANVAS_PREF = ('[^']+')/)
      const size = lift(
        'the size of the text',
        /\[uiScale, setUiScale\] = useState<number>\(\(\) => \{([\s\S]*?)\n {2}\}\)/,
      )
      const windows = lift(
        'whether it opens in windows',
        /\[canvasOpen, setCanvasOpen\] = useState\(\s*\(\) =>([\s\S]*?),\n {2}\)/,
      )
      /* and what it does with the two: a page of windows is drawn at the normal size */
      lift(
        'the size on the page',
        /setProperty\(\s*'--ui-scale',\s*(String\(canvasOpen \|\| canvasMounted \? 1 : uiScale\)),?\s*\)/,
      )
      return new Function(
        'localStorage',
        'window',
        `const SCALE_MIN = ${min}, SCALE_MAX = ${max}, CANVAS_PREF = ${pref}
         const uiScale = (() => {${size}
         })()
         const canvasOpen = ${windows}
         return String(canvasOpen ? 1 : uiScale)`,
      ) as (storage: unknown, win: unknown) => string
    })()

    /** everybody: any size, on a phone or a desk, with their pages in windows or not */
    const people: Visitor[] = []
    for (const size of [null, '1', '0.85', '1.15', '1.3', '9', '0', '-2', '', 'nonsense'])
      for (const wide of [360, 819, 820, 1280])
        for (const canvas of [null, '0', '1'])
          people.push({ saved: null, system: 'dark', own: null, size, wide, canvas })

    it('is a rule the test can read, and one that answers differently for different people', () => {
      const ask = (v: Partial<Visitor>) => {
        const b = browser({ saved: null, system: 'dark', own: null, ...v })
        return appSize(b.storage, b.win)
      }
      expect(ask({})).toBe('1')
      expect(ask({ size: '1.3', wide: 360 })).toBe('1.3')
      expect(ask({ size: '9', wide: 360 })).toBe('1.3')
      expect(ask({ size: '1.3', wide: 1280, canvas: '1' })).toBe('1')
      expect(ask({ size: '1.3', wide: 360, canvas: '1' })).toBe('1.3')
      /* and the stylesheet does make the size of everything of it, and takes it as 1 unsaid */
      expect(siteCss).toMatch(/var\(--ui-scale, 1\)/)
    })

    it('is what the app is about to set, for every one of them', () => {
      expect(people.length).toBe(120)
      for (const v of people) {
        const b = browser(v)
        run(b)
        expect(b.style['--ui-scale'] ?? '1', JSON.stringify(v)).toBe(appSize(b.storage, b.win))
      }
      /* said outright as well, as the theme is */
      const large = browser({ saved: null, system: 'light', own: null, size: '1.3', wide: 360 })
      run(large)
      expect(large.style).toEqual({ '--ui-scale': '1.3' })
      expect(large.page).toEqual({ 'data-theme': 'light' })
    })

    it('and can go wrong without costing the page its theme', () => {
      const b = browser({ saved: 'light', system: 'dark', own: null, size: '1.3' })
      /* a page that will not be told a size, whatever the reason */
      b.doc.documentElement.style = {
        setProperty: () => {
          throw new Error('no')
        },
      }
      expect(() => run(b)).not.toThrow()
      expect(b.page).toEqual({ 'data-theme': 'light' })
      expect(b.bar).toEqual({ content: '#ffffff' })
    })
  })

  it('turns the phone’s bar light with the page, and only then', () => {
    /* the light theme's ground, from the stylesheet that paints it */
    const light = /\[data-theme='light'\]\s*\{([^}]*)\}/.exec(siteCss)?.[1] ?? ''
    const ground = /--bg:\s*([^;]+);/.exec(light)?.[1].trim()
    expect(ground).toBe('#ffffff')
    /* what the page says before the script runs, which is what is left for the two dark themes */
    expect(meta('theme-color')).toEqual(['#0b0f19'])
    let lit = 0
    for (const v of visitors.filter((x) => x.own !== '1')) {
      const b = browser(v)
      run(b)
      const isLight = b.page['data-theme'] === 'light'
      expect(b.bar.content, JSON.stringify(v)).toBe(isLight ? ground : '#0b0f19')
      if (isLight) lit++
    }
    /* a saved light theme on any device, and a light device with nothing saved */
    expect(lit).toBe(8)
  })

  it('does nothing, quietly, in a browser that refuses storage', () => {
    for (const v of visitors) {
      const b = browser(v, true)
      expect(() => run(b), JSON.stringify(v)).not.toThrow()
      expect(b.page).toEqual({})
      expect(b.style).toEqual({})
      expect(b.bar).toEqual({ content: '#0b0f19' })
    }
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
    /* ⚠️ AND THE SENTENCE ABOVE THEM PROMISES ONLY WHAT BOTH ARE. It used to end "or read how it
       is built instead:", which is not what a LinkedIn page is, nor what somebody's aunt with
       scripts off was looking for. Both links are where to find Evan, and that is what it says. */
    expect(text(nojs)).not.toMatch(/how it is built/)
    expect(text(nojs)).toMatch(/find me here/)
  })
})

describe('public/404.html: what a mistyped address gets', () => {
  /* ⚠️ THE HOST SERVES THIS, NOT THE APP, AND FOR A WRONG ADDRESS AT ANY DEPTH. Until 24 Dec 2026
     there was no such file and evancook.dev/resume was answered with the host's own grey page
     (asked with curl that day: 404, titled "Page not found · GitHub Pages"). Nothing here can
     say the host picks the file up: that is its documented behaviour for a file of this name at
     the top of the site, and it shows only once deployed. What is held is that the file is fit
     to be served that way. */
  const page = notFound.replace(/<!--[\s\S]*?-->/g, '')
  const body = page.slice(page.indexOf('<body'))

  it('is a whole page of its own, in English, that a phone can read', () => {
    expect(/^<!doctype html>/i.test(notFound)).toBe(true)
    expect(/<html\s+lang="en"/.test(page)).toBe(true)
    const m = tags('meta', page)
    expect(m.some((t) => t.charset?.toLowerCase() === 'utf-8')).toBe(true)
    expect(m.filter((t) => t.name === 'viewport').map((t) => t.content)).toEqual([
      'width=device-width, initial-scale=1.0',
    ])
  })

  it('says whose site it is and that the page is not here, on the tab and on the page', () => {
    const title = /<title>([^<]*)<\/title>/.exec(page)?.[1] ?? ''
    expect(title).toContain(site.name)
    expect(title).toMatch(/not found/i)
    const h1 = [...body.matchAll(/<h1>([\s\S]*?)<\/h1>/g)].map((h) => text(h[1]))
    expect(h1).toEqual(['That page is not here.'])
    expect(body.match(/<main>/g)?.length).toBe(1)
    expect(text(body)).toContain(site.name)
  })

  it('has one way on, to the front page, by an address that works from anywhere', () => {
    const links = tags('a', body)
    expect(links.map((a) => a.href)).toEqual(['/'])
    const names = [...body.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((a) => text(a[1]))
    expect(names).toEqual(['Go to the front page'])
    /* ⚠️ EVERYTHING IT ASKS FOR STARTS AT THE TOP OF THE SITE. The file answers for /a/b/c as
       well as /a, so `icon.svg` or `./` would be asked for beside the typo, wherever that was. */
    const asked = [...page.matchAll(/\b(?:href|src)\s*=\s*"([^"]*)"/g)].map((a) => a[1])
    expect(asked.length).toBeGreaterThan(1)
    for (const address of asked) expect(address, address).toMatch(/^\//)
    expect(page).not.toMatch(/url\(/)
  })

  it('makes that link a thumb tall: it is the one thing on the page to press', () => {
    const css = (/<style>([\s\S]*?)<\/style>/.exec(page)?.[1] ?? '').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    const link = /\.lost a \{([^}]*)\}/.exec(css)?.[1] ?? ''
    /* its box is what is pressed, and a link in a line of text has only the line's */
    expect(link).toMatch(/display:\s*inline-block/)
    const pad = Number(/padding:\s*([\d.]+)rem 0;/.exec(link)?.[1])
    const line = Number(/1rem\/([\d.]+) system-ui/.exec(css)?.[1])
    /* 16px to a rem here: nothing in this file sets the size of the root */
    expect(css).not.toMatch(/html \{[^}]*font/)
    expect((line + 2 * pad) * 16).toBeGreaterThanOrEqual(44)
  })

  it('needs no script, and asks not to be listed as a page of the site', () => {
    expect(page).not.toMatch(/<script\b/)
    expect(
      tags('meta', page)
        .filter((t) => t.name === 'robots')
        .map((t) => t.content),
    ).toEqual(['noindex'])
  })

  it('can be read in the dark and in the light: every colour it sets, on its own ground', () => {
    /* WCAG's sum, for the six-letter colours this file is written in */
    const luminance = (hex: string) => {
      const c = [0, 2, 4].map((at) => {
        const s = parseInt(hex.slice(1 + at, 3 + at), 16) / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    }
    const contrast = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }
    /* the sum's own corners, or the figures below are about nothing */
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5)
    expect(contrast('#777777', '#777777')).toBe(1)

    const css = /<style>([\s\S]*?)<\/style>/.exec(page)?.[1] ?? ''
    const light = /@media \(prefers-color-scheme: light\) \{([\s\S]*)\}\s*$/.exec(css)?.[1] ?? ''
    const dark = css.slice(0, css.indexOf('@media'))
    expect(light.length).toBeGreaterThan(20)
    for (const [name, sheet] of [
      ['dark', dark],
      ['light', light],
    ] as const) {
      const ground = /background:\s*(#[0-9a-f]{6})/i.exec(sheet)?.[1] ?? ''
      const inks = [...sheet.matchAll(/(?<![-\w])color:\s*(#[0-9a-f]{6})/gi)].map((c) => c[1])
      expect(ground, name).toMatch(/^#/)
      /* the words, the link and the name above them */
      expect(inks.length, name).toBe(3)
      for (const ink of inks) expect(contrast(ink, ground), `${name} ${ink}`).toBeGreaterThan(4.5)
    }
    /* and the two grounds are the two sides: one near black, one near white */
    expect(luminance(/background:\s*(#[0-9a-f]{6})/i.exec(dark)![1])).toBeLessThan(0.05)
    expect(luminance(/background:\s*(#[0-9a-f]{6})/i.exec(light)![1])).toBeGreaterThan(0.9)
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
