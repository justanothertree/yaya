import { describe, expect, it } from 'vitest'
/* ⚠️ Vite's ?raw and ?inline rather than node:fs, as fight.test.ts does: `src` is typed for a
   browser (tsconfig.app.json has no node types), and `npm run typecheck` refuses node:fs here. */
import html from '../../index.html?raw'
import notFound from '../../public/404.html?raw'
import profilePage from '../../public/profile.html?raw'
import resumePage from '../../public/resume.html?raw'
import ogImage from '../../public/og-image.png?inline'
import robots from '../../public/robots.txt?raw'
import manifestText from '../../public/site.webmanifest?raw'
import sitemap from '../../public/sitemap.xml?raw'
import appSource from '../App.tsx?raw'
import { site } from '../config/site'
import siteCss from '../index.css?raw'
import { SECTION_TITLES, sectionOf } from '../nav/places'
import profileSource from '../sections/Profile.tsx?raw'
import { AGAIN_AFTER, mayStartOver, START_OVER_KEY, type Mark } from '../startOver'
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

/** the page's own small scripts, in the order they run: the theme, then the way back */
const early = [
  ...html.slice(0, html.indexOf('<body')).matchAll(/<script>([\s\S]*?)<\/script>/g),
].map((m) => m[1])

describe('index.html: the theme, named before the first paint', () => {
  /* ⚠️ THE SAME RULE IN TWO FILES, SO ONE OF THEM IS ASKED WHAT THE OTHER SAYS. The stylesheet
     reaches a browser before the app does and draws the dark theme when none is named, so a
     device set to light was shown a dark empty page and then a white one (measured on the built
     page, 24 Dec 2026). The script in the head names the theme early by the app's rule. A copy
     kept in step by a comment is a copy that drifts: the app's rule is read out of App.tsx here
     and run beside the script, and the two have to agree for every visitor there is. */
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

  it('is the first of two small scripts in the head, ahead of the app', () => {
    expect(early.length).toBe(2)
    expect(early[0]).toContain("setAttribute('data-theme'")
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

describe('index.html: when the page’s own first script is gone', () => {
  /* ⚠️ THE THINGS THIS MUST NEVER DO ARE GO ROUND AND ROUND, TAKE AWAY A PAGE SOMEBODY IS USING,
     AND TAKE BACK SOMEBODY WHO IS LEAVING. So the script is run here in a tab that can be loaded again: `reload()` below makes the
     next page the way a browser does, with the same storage and a navigation that says so. */
  const SITE = 'https://evancook.dev'
  const NOW = 1_800_000_000_000

  type Tab = {
    /** what this page says its first script is, or null for a page with none */
    build: string | null
    /** the mark left in this tab, if any */
    mark?: Mark | null
    /** how the page was reached */
    by?: 'navigate' | 'reload' | 'back_forward'
    /** what the host says when it is asked about the file; unsaid, that it is gone */
    host?: 'gone' | 'there' | 'a page instead' | 'busy' | 'no answer' | 'offline'
    refuses?: boolean
    now?: number
    /** has the app drawn anything */
    up?: boolean
  }

  /** one page load, and what became of it */
  function page(t: Tab) {
    const store = new Map<string, string>()
    if (t.mark) store.set(START_OVER_KEY, JSON.stringify(t.mark))
    let up = t.up ?? false
    const root = {
      innerHTML: '',
      get firstChild() {
        return up || root.innerHTML ? {} : null
      },
    }
    const heard: Array<[string, (e: unknown) => void]> = []
    const seen: string[] = []
    const asked: Array<[string, unknown]> = []
    const later: Array<() => void> = []
    const answer = (file: string) => {
      const kind = file.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript'
      const says = (status: number, type: string) =>
        Promise.resolve(new Response(null, { status, headers: { 'content-type': type } }))
      switch (t.host ?? 'gone') {
        case 'gone':
          return says(404, 'text/html')
        case 'there':
          return says(200, kind)
        case 'a page instead':
          return says(200, 'text/html')
        case 'busy':
          return says(503, 'text/plain')
        case 'no answer':
          return new Promise<Response>(() => {})
        case 'offline':
          return Promise.reject(new TypeError('Failed to fetch'))
      }
    }
    const fakes = {
      window: {
        addEventListener: (type: string, fn: (e: unknown) => void, capture: boolean) => {
          /* an element's own error does not bubble: heard on the way down, or not at all */
          if (capture === true) heard.push([type, fn])
        },
      },
      fetch: (file: string, how: unknown) => {
        asked.push([file, how])
        return answer(file)
      },
      setTimeout: (fn: () => void) => void later.push(fn),
      document: {
        getElementById: (id: string) => (id === 'root' ? root : null),
        querySelector: () => (t.build === null ? null : { getAttribute: () => t.build }),
      },
      location: { origin: SITE, reload: () => void seen.push('reload') },
      sessionStorage: {
        getItem: (k: string) => {
          if (t.refuses) throw new Error('The operation is insecure.')
          return store.get(k) ?? null
        },
        setItem: (k: string, v: string) => {
          if (t.refuses) throw new Error('The operation is insecure.')
          seen.push('mark')
          store.set(k, v)
        },
      },
      performance: { getEntriesByType: () => [{ type: t.by ?? 'navigate' }] },
      Date: { now: () => t.now ?? NOW },
    }
    new Function(...Object.keys(fakes), early[1])(...Object.values(fakes))
    const send = (type: string, e: unknown) =>
      [...heard].filter(([t]) => t === type).forEach(([, fn]) => fn(e))
    return {
      root,
      seen,
      store,
      asked,
      /** a file fails, and whatever is asked about it is answered */
      fail: async (target: object) => {
        send('error', { target })
        await new Promise((r) => setTimeout(r, 0))
      },
      press: (type: string) => send(type, {}),
      /** the app draws itself */
      rise: () => void (up = true),
      /** the time runs out for a question nobody answered */
      wait: () => later.forEach((fn) => fn()),
    }
  }

  const script = (src: string) => ({ src: SITE + src })
  const link = (rel: string, href: string) => ({ rel, href: SITE + href })
  const OLD = '/assets/index-aaaaaaaa.js'
  const NEW = '/assets/index-bbbbbbbb.js'

  it('is small, and in place before anything it listens for', () => {
    expect(early[1]).toContain('location.reload()')
    /* it is in the way of the first paint, as the theme's is. (2,857 characters, 30 Dec 2026, a
       quarter of them the spaces it is laid out with.) */
    expect(early[1].length).toBeLessThan(3000)
    const at = html.indexOf(early[1])
    expect(at).toBeLessThan(html.indexOf('</head>'))
    expect(at).toBeLessThan(html.indexOf('<script type="module"'))
  })

  it('loads the page again, once, and writes that down first', async () => {
    const p = page({ build: OLD })
    await p.fail(script(OLD))
    expect(p.seen).toEqual(['mark', 'reload'])
    expect(JSON.parse(p.store.get(START_OVER_KEY)!)).toEqual({ build: OLD, at: NOW })
    /* one question, about that file, asked past the browser's own copy, with nothing sent */
    expect(p.asked).toEqual([[SITE + OLD, { method: 'HEAD', cache: 'no-store' }]])
    /* the rest of the page's files going missing behind it change nothing */
    await p.fail(script(OLD))
    await p.fail(link('stylesheet', '/assets/index-cccccccc.css'))
    p.wait()
    expect(p.seen).toEqual(['mark', 'reload'])
    expect(p.root.innerHTML).toBe('')
  })

  it('does it for the styles too, which can go missing on their own', async () => {
    const p = page({ build: OLD })
    await p.fail(link('stylesheet', '/assets/index-cccccccc.css'))
    expect(p.seen).toEqual(['mark', 'reload'])
    expect(p.asked[0][0]).toBe(SITE + '/assets/index-cccccccc.css')
  })

  it('goes once when both are missing, and both answers are on their way together', async () => {
    const p = page({ build: OLD })
    await Promise.all([
      p.fail(link('stylesheet', '/assets/index-cccccccc.css')),
      p.fail(script(OLD)),
    ])
    p.wait()
    expect(p.seen).toEqual(['mark', 'reload'])
    expect(p.root.innerHTML).toBe('')
  })

  it('does not take back somebody who is leaving, or who pressed Stop', async () => {
    /* ⚠️ THE FILE IS WHERE IT WAS. Firefox reports a script it was still fetching as failed when
       the page is left, and an earlier version of this reloaded for it, in place of the page they
       had asked for (found in review, 30 Dec 2026). The words are for whoever pressed Stop. */
    const p = page({ build: OLD, host: 'there' })
    await p.fail(script(OLD))
    expect(p.root.innerHTML).toContain('This page did not load.')
    p.wait()
    expect(p.seen).toEqual([])
    const plain = page({ build: OLD, host: 'there' })
    await plain.fail(link('stylesheet', '/assets/index-cccccccc.css'))
    plain.wait()
    expect(plain.seen).toEqual([])
    expect(plain.root.innerHTML).toBe('')
  })

  it('takes any answer that is not the file for a missing one', async () => {
    for (const host of ['a page instead', 'busy'] as const) {
      const p = page({ build: OLD, host })
      await p.fail(script(OLD))
      expect(p.seen, host).toEqual(['mark', 'reload'])
    }
  })

  it('says so when nobody answers, and does not wait for ever', async () => {
    const p = page({ build: OLD, host: 'no answer' })
    await p.fail(script(OLD))
    expect(p.root.innerHTML).toBe('')
    p.wait()
    expect(p.root.innerHTML).toContain('This page did not load.')
    expect(p.seen).toEqual([])
  })

  it('leaves the app alone when it came up without its styles and somebody has begun', async () => {
    /* the styles alone do not stop the app from starting while the question is out */
    for (const [hand, goes] of [
      [null, true],
      ['pointerdown', false],
      ['keydown', false],
      /* all that Firefox passes on of a press made through a screen reader */
      ['click', false],
    ] as const) {
      const p = page({ build: OLD })
      const answered = p.fail(link('stylesheet', '/assets/index-cccccccc.css'))
      p.rise()
      if (hand) p.press(hand)
      await answered
      p.wait()
      expect(p.seen, String(hand)).toEqual(goes ? ['mark', 'reload'] : [])
      expect(p.root.innerHTML, String(hand)).toBe('')
    }
  })

  it('says so, with a button, when that did not help', async () => {
    const p = page({ build: OLD, mark: { build: OLD, at: NOW - 300 }, by: 'reload' })
    await p.fail(script(OLD))
    expect(p.seen).toEqual([])
    expect(text(p.root.innerHTML)).toBe(
      'This page did not load. The site may have just been updated, or the connection dropped. ' +
        'Loading it again usually fixes it. Load it again',
    )
    expect(p.root.innerHTML).toMatch(/role="alert"/)
    expect(p.root.innerHTML).toMatch(/<button type="button"[^>]*min-height:44px[^>]*reload\(\)/)
    /* and leaves a page that is only unstyled alone: it can still be read */
    const plain = page({ build: OLD, mark: { build: OLD, at: NOW - 300 }, by: 'reload' })
    await plain.fail(link('stylesheet', '/assets/index-cccccccc.css'))
    expect(plain.seen).toEqual([])
    expect(plain.root.innerHTML).toBe('')
  })

  describe('can never go round and round', () => {
    /** keep loading a page whose first script is always missing, until it stops by itself */
    const loadUntilStill = async (over: (n: number, mark: Mark | null) => Tab) => {
      let mark: Mark | null = null
      for (let n = 1; n <= 20; n++) {
        const tab = over(n, mark)
        const p = page({ by: n === 1 ? 'navigate' : 'reload', mark, ...tab })
        await p.fail(script(tab.build ?? OLD))
        if (!p.seen.includes('reload')) return { loads: n, said: p.root.innerHTML !== '' }
        mark = JSON.parse(p.store.get(START_OVER_KEY) ?? 'null') as Mark | null
      }
      return { loads: Infinity, said: false }
    }

    it('when the script is gone for good', async () => {
      expect(await loadUntilStill(() => ({ build: OLD }))).toEqual({ loads: 2, said: true })
    })

    it('when the host hands out two builds by turns, both of them broken', async () => {
      expect(await loadUntilStill((n) => ({ build: n % 2 ? OLD : NEW }))).toEqual({
        loads: 2,
        said: true,
      })
    })

    it('with only the mark to stop it: a browser that never says "reload"', async () => {
      const deaf = { by: 'navigate' as const }
      expect(await loadUntilStill(() => ({ build: OLD, ...deaf }))).toEqual({
        loads: 2,
        said: true,
      })
      expect(await loadUntilStill((n) => ({ build: n % 2 ? OLD : NEW, ...deaf }))).toEqual({
        loads: 2,
        said: true,
      })
    })

    it('with only the browser’s word to stop it: storage that takes the mark and forgets it', async () => {
      expect(await loadUntilStill(() => ({ build: OLD, mark: null }))).toEqual({
        loads: 2,
        said: true,
      })
    })

    it('when storage refuses: it says so at once, and does not reload', async () => {
      expect(await loadUntilStill(() => ({ build: OLD, refuses: true }))).toEqual({
        loads: 1,
        said: true,
      })
    })
  })

  it('does not reload somebody who is offline, or a page whose first script it cannot name', async () => {
    for (const t of [{ build: OLD, host: 'offline' as const }, { build: null }]) {
      const p = page(t)
      await p.fail(script(OLD))
      expect(p.seen, JSON.stringify(t)).toEqual([])
      expect(p.root.innerHTML, JSON.stringify(t)).not.toBe('')
    }
  })

  it('takes no notice of anything else that fails', async () => {
    /* the visitor counter is the one that matters: an ad blocker stops it on every visit */
    const [counter] = tags('script').filter((s) => s.src?.startsWith('https://'))
    expect(counter.src).toMatch(/cloudflareinsights/)
    for (const [what, target] of [
      ['the visitor counter', { src: counter.src }],
      ['a preload', link('modulepreload', '/assets/react-dddddddd.js')],
      ['the icon', link('icon', '/icon.svg')],
      ['an error in a script, which arrives with the window as its target', {}],
      ['a picture in the page, with an address that is not text', { href: { baseVal: '/x' } }],
    ] as const) {
      const p = page({ build: OLD })
      await p.fail(target)
      expect(p.asked, what).toEqual([])
      expect(p.seen, what).toEqual([])
      expect(p.root.innerHTML, what).toBe('')
    }
  })

  it('and none at all once the app is up: there may be something open', async () => {
    const p = page({ build: OLD, up: true })
    await p.fail(script('/assets/PaintRoom-eeeeeeee.js'))
    await p.fail(link('stylesheet', '/assets/PaintRoom-eeeeeeee.css'))
    expect(p.asked).toEqual([])
    expect(p.seen).toEqual([])
    expect(p.root.innerHTML).toBe('')
  })

  it('keeps the same mark by the same rule as the app does for a missing room', async () => {
    /* ⚠️ TWO COPIES OF ONE RULE, SO THEY ARE RUN SIDE BY SIDE. One is in the page and one is in
       src/startOver.ts, and if they disagreed the two recoveries could take turns: the page
       reloads for its script, the app for its room, and neither remembers the other. */
    const ages = [-AGAIN_AFTER, 0, 1, AGAIN_AFTER - 1, AGAIN_AFTER, AGAIN_AFTER + 1, 1e12]
    const marks: Array<Mark | null> = [null]
    for (const build of [OLD, NEW]) for (const age of ages) marks.push({ build, at: NOW - age })
    const goes = { yes: 0, no: 0 }
    for (const mark of marks) {
      const p = page({ build: OLD, mark })
      await p.fail(script(OLD))
      const went = p.seen.includes('reload')
      expect(went, JSON.stringify(mark)).toBe(mayStartOver(mark, OLD, NOW))
      goes[went ? 'yes' : 'no']++
    }
    /* said outright, so the two cannot be wrong together: no mark at all, and another build's
       from more than ten minutes ago (two of the seven ages) */
    expect(goes).toEqual({ yes: 3, no: 12 })
    expect(AGAIN_AFTER).toBe(10 * 60 * 1000)
    expect(early[1]).toContain(`'${START_OVER_KEY}'`)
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
     there was no such file and a mistyped path was answered with the host's own grey page
     (asked with curl that day: 404, titled "Page not found · GitHub Pages"). Nothing here can
     say the host picks the file up: that is its documented behaviour for a file of this name at
     the top of the site, and it shows only once deployed. What is held is that the file is fit
     to be served that way. /resume and /profile are no longer among those addresses: each is a
     file of its own (TYPED, below). */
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

/**
 * The addresses somebody types that are not rooms: a file each in public/, one row each here.
 *
 * ⚠️ GITHUB PAGES SERVES resume.html AT /resume, the same mapping that already answers
 * /singer-vibe from singer-vibe.html (asked of the live site, 1 Jan 2027: both 200). Until these
 * files, /resume and /profile were 404s. Nothing here can say the host does that for these files:
 * it shows only once deployed. What is held is that each is fit to be that address.
 */
const TYPED = [
  {
    name: 'resume',
    file: resumePage,
    title: site.title,
    h1: 'The résumé is the front page.',
    link: ['Open the résumé', '/#home'],
    /* it is the front page, so it says everything the front page says */
    leavesOut: [] as string[],
  },
  {
    name: 'profile',
    file: profilePage,
    /* the title App gives the room, so the tab does not change its mind on the way through */
    title: `${SECTION_TITLES.profile} · ${site.name}`,
    h1: 'Opening a profile.',
    link: ['Go to the front page', '/'],
    /* it would say the page being shared is the front page */
    leavesOut: ['og:url'],
  },
]
const uncommented = (file: string) => file.replace(/<!--[\s\S]*?-->/g, '')

/** each page's scripts, as what is in the tag and what is in the script */
const scriptsIn = (page: string) =>
  [...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map((m) => ({
    tag: m[1].trim(),
    code: m[2],
  }))

/** where a page's own script sends somebody who came with this after the address. It is run, not
    read: what counts is where they end up, and a match on its text would pass a script that threw */
function sentTo(file: string, search: string): string[] {
  const went: string[] = []
  const stand = { search, replace: (to: string) => void went.push(to) }
  for (const { code } of scriptsIn(uncommented(file))) new Function('location', code)(stand)
  return went
}

describe.each(TYPED)('public/$name.html: an address somebody types', (typed) => {
  const page = uncommented(typed.file)
  const body = page.slice(page.indexOf('<body'))

  it('is a whole page of its own, in English, that a phone can read', () => {
    expect(/^<!doctype html>/i.test(typed.file)).toBe(true)
    expect(/<html\s+lang="en"/.test(page)).toBe(true)
    const m = tags('meta', page)
    expect(m.some((t) => t.charset?.toLowerCase() === 'utf-8')).toBe(true)
    expect(m.filter((t) => t.name === 'viewport').map((t) => t.content)).toEqual([
      'width=device-width, initial-scale=1.0',
    ])
  })

  it('says the front door’s own words, so a paste of it unfurls as the site', () => {
    expect(/<title>([^<]*)<\/title>/.exec(page)?.[1]).toBe(typed.title)
    const metas = tags('meta', page)
    const meta = (key: string) =>
      metas.filter((t) => t.name === key || t.property === key).map((t) => t.content)
    expect(meta('description')).toEqual([site.description])
    expect(meta('og:title')).toEqual([site.title])
    expect(meta('og:description')).toEqual([site.description])
    expect(meta('twitter:title')).toEqual([site.title])
    expect(meta('twitter:description')).toEqual([site.description])
    expect(meta('og:image')).toEqual([`https://${site.domain}/og-image.png`])
  })

  it('carries every share tag index.html does, and wears the clothes 404.html does', () => {
    const share = (from: string) =>
      tags('meta', from).filter((t) => /^(og|twitter):/.test(t.property ?? t.name ?? ''))
    expect(share(page).length).toBeGreaterThan(10)
    expect(share(page)).toEqual(
      share(uncommented(html)).filter((t) => !typed.leavesOut.includes(t.property)),
    )
    const css = (from: string) =>
      (/<style>([\s\S]*?)<\/style>/.exec(from)?.[1] ?? '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\s+/g, ' ')
        .trim()
    expect(css(page).length).toBeGreaterThan(100)
    expect(css(page).replaceAll('.go', '.lost')).toBe(css(notFound))
  })

  it('can be read if it never moves on: a heading, and the one link to press', () => {
    const h1 = [...body.matchAll(/<h1>([\s\S]*?)<\/h1>/g)].map((h) => text(h[1]))
    expect(h1).toEqual([typed.h1])
    expect(body.match(/<main>/g)?.length).toBe(1)
    expect(text(body)).toContain(site.name)
    const names = [...body.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((a) => text(a[1]))
    expect([...names, ...tags('a', body).map((a) => a.href)]).toEqual(typed.link)
  })

  it('asks nobody but this site for anything', () => {
    /* in-page addresses start at the top of the site, as 404.html's do, and with one slash: two
       is another host. Canonical and og:url are absolute on purpose: a scraper reads them
       detached from the page. */
    const asked = [...page.matchAll(/\b(?:href|src|action)\s*=\s*"([^"]*)"/g)].map((a) => a[1])
    expect(asked.length).toBeGreaterThan(1)
    for (const address of asked) {
      if (address === site.url) continue
      expect(address, address).toMatch(/^\/(?!\/)/)
    }
    expect(page).not.toMatch(/url\(/)
    /* and its one script is its own, in the page: a counter here would be handed the address */
    const scripts = scriptsIn(page)
    expect(scripts.map((s) => s.tag)).toEqual([''])
    /* ⚠️ AND THE SCRIPT IS READ TOO: it holds the whole typed address, name and all, and one line in
       it could hand that on. No address but our own, and nothing to send one with. */
    expect(scripts[0].code).toContain('location.replace(')
    expect(scripts[0].code).not.toMatch(
      /\/\/|\b(?:fetch|sendBeacon|XMLHttpRequest|WebSocket|EventSource|Image|import|document|navigator|window)\b/,
    )
  })
})

describe('the addresses somebody types, and where each one goes', () => {
  it('is every page in public/ but the one for mistakes', () => {
    /* so a third address cannot arrive without a row in the table above */
    const files = Object.keys(
      import.meta.glob('../../public/*.html', { query: '?raw', import: 'default', eager: true }),
    ).map((path) => path.replace(/^.*\/|\.html$/g, ''))
    expect(files.sort()).toEqual(['404', ...TYPED.map((t) => t.name)].sort())
  })

  it('/resume opens /#home, which is the résumé, and not a bare /', () => {
    /* ⚠️ A BARE / IS FEED FOR A MEMBER. landingOf sends a visit with no hash to Feed when Feed
       is offered; #home is the portfolio. Somebody who typed /resume asked for the résumé. */
    const page = uncommented(resumePage)
    const refresh = tags('meta', page).filter((t) => t['http-equiv'])
    expect(refresh.map((t) => [t['http-equiv'], t.content])).toEqual([['refresh', '0; url=/#home']])
    for (const search of ['', '?u=ada', '?fbclid=x']) {
      expect(sentTo(resumePage, search), search).toEqual(['/#home'])
    }
    /* and it is the front page's second address, not a second listing of it */
    expect(tags('link', page).filter((l) => l.rel === 'canonical')).toEqual([
      { rel: 'canonical', href: site.url },
    ])
    expect(tags('meta', page).filter((t) => t.name === 'robots')).toEqual([])
  })

  it('/profile opens the profile room, with the person who was asked for', () => {
    for (const [search, kept] of [
      ['', {}],
      ['?', {}],
      ['?u=ada', { u: 'ada' }],
      ['?demo=1', { demo: '1' }],
      ['?u=ada&edit=look', { u: 'ada', edit: 'look' }],
      /* what a chat app or a campaign puts on the end is not ours to carry */
      ['?u=ada&fbclid=x&utm_source=y', { u: 'ada' }],
      /* a name is carried whole, whatever is in it, and never becomes a second thing asked */
      ['?u=a%26edit%3Dlook', { u: 'a&edit=look' }],
      ['?u=a+b%20c', { u: 'a b c' }],
      ['?u=a%3Fb%23c%25', { u: 'a?b#c%' }],
      ['?u=%E2%9C%A8', { u: '✨' }],
    ] as const) {
      const [to, ...more] = sentTo(profilePage, search)
      expect(more, search).toEqual([])
      const hash = to.replace(/^\//, '')
      expect(sectionOf(hash), search).toBe('profile')
      /* read back the way Profile.tsx reads it */
      const read = new URLSearchParams(hash.split('?')[1] ?? '')
      expect(Object.fromEntries(read), search).toEqual(kept)
    }
  })

  it('/profile carries over each thing the page reads from its address, and nothing else', () => {
    /* ⚠️ THE NAMES ARE IN TWO FILES, so the page is asked what it reads. One it starts to read and
       this does not carry would work as #profile?… and be lost from /profile?…, with no error. */
    const names = [
      ...profileSource.matchAll(/location\.hash\.split\('\?'\)\[1\] \?\? ''\)\.get\('(\w+)'\)/g),
    ].map((m) => m[1])
    expect(names.length).toBeGreaterThan(2)
    expect(profileSource.match(/location\.hash\.split/g)?.length).toBe(names.length)
    const [to] = sentTo(
      profilePage,
      '?' + [...names, 'next', 'access_token'].map((n) => n + '=1').join('&'),
    )
    expect([...new URLSearchParams(to.split('?')[1]).keys()].sort()).toEqual([...names].sort())
  })

  it('/profile cannot send anybody off the site, or carry a sign-in, whatever is on the end', () => {
    for (const search of [
      '?u=https://elsewhere.example',
      '?u=//elsewhere.example',
      '?u=%5C%5Celsewhere.example',
      '?//elsewhere.example',
      '?@elsewhere.example',
      '?u=%0d%0a//elsewhere.example',
      '?u=javascript:alert(1)',
      '?next=https://elsewhere.example&url=//elsewhere.example',
      /* supabase-js signs a tab in from tokens in the address, so none may arrive from here */
      '?access_token=a&refresh_token=b&type=recovery',
      '?u=ada&access_token=a&refresh_token=b&expires_in=3600&token_type=bearer',
      '?u=ada%26access_token%3Da%26refresh_token%3Db',
      '?code=a',
    ]) {
      const to = sentTo(profilePage, search)
      expect(to.length, search).toBe(1)
      const url = new URL(to[0], `${site.url}profile${search}`)
      expect(url.origin + url.pathname, search).toBe(site.url)
      /* ⚠️ THE NAME ONLY EVER GOES AFTER THE #, which a browser does not send. In a ?query on the
         front page it would go to the host a second time. */
      expect(url.search, search).toBe('')
      const read = new URLSearchParams(url.hash.slice(1))
      for (const token of ['access_token', 'refresh_token', 'code', 'type', 'error'])
        expect(read.has(token), `${search} ${token}`).toBe(false)
    }
  })

  it('/profile has only the script to carry a name, and says nothing about whose it is', () => {
    const page = uncommented(profilePage)
    const named = (name: string) => tags('meta', page).filter((t) => t.name === name)
    /* a refresh cannot carry the name, and could go first: none, in a <noscript> or out of one */
    expect(tags('meta', page).filter((t) => t['http-equiv'])).toEqual([])
    /* ⚠️ WHERE THEY CAME FROM IS THIS ADDRESS, NAME AND ALL, and it is handed to the front page and
       every script on it. Named above the script, because the script leaves as soon as it runs. It
       does not hide the # address the visitor lands on, which any script there can read. */
    expect(named('referrer').map((t) => t.content)).toEqual(['no-referrer'])
    expect(page.indexOf('name="referrer"')).toBeLessThan(page.indexOf('<script'))
    /* a member's page is not for a search, and noindex beside a canonical says two things */
    expect(named('robots').map((t) => t.content)).toEqual(['noindex'])
    expect(tags('link', page).filter((l) => l.rel === 'canonical')).toEqual([])
    /* a crawler told to keep out never reads the noindex */
    expect(robots).not.toMatch(/Disallow/i)
  })

  it('App tells the profile room who is reading, wherever it draws one that follows the address', () => {
    /* no test renders App, so this is read: without it a plain /profile is "No one to show", or is
       that while your handle is read and for good when it could not be */
    const rooms = [...appSource.matchAll(/<Profile\b[^>]*\/>/g)]
      .map((m) => m[0])
      .filter((mount) => !mount.includes(' username='))
    expect(rooms.length).toBe(2)
    for (const mount of rooms) {
      expect(mount).toContain(' myName={me.username}')
      expect(mount).toContain(' myNameReading={meReading}')
      expect(mount).toContain(
        ' myNameFailed={meFailed ? { retry: retryMe, retrying: meRetrying } : undefined}',
      )
    }
  })

  it('and all three ways to your own page put your name in the address, then open the room', () => {
    const doors = [...appSource.matchAll(/\bonProfile=\{([^}]*)\}/g)].map((m) => m[1])
    expect(doors).toEqual(['goToMyPage', 'goToMyPage', 'goToMyPage ?? null'])
    /* ⚠️ AND WHAT THEY SHARE IS RUN, not only named. A bare goTo('profile') changes nothing when
       somebody else's page is the one open, and that was the bug. */
    const [, what = ''] =
      /const goToMyPage = myHandle\s*\? \(\) => \{([\s\S]*?)\n\s*\}\n\s*: undefined/.exec(
        appSource,
      ) ?? []
    const went: string[] = []
    const stand = {
      location: {
        set hash(to: string) {
          went.push(to)
        },
      },
    }
    new Function('window', 'goTo', 'myHandle', what)(stand, (r: string) => went.push(r), 'a&b')
    expect(went).toEqual(['#profile?u=a%26b', 'profile'])
    expect(appSource).toContain('const myHandle = me.username\n')
  })
})

describe('public/: the files read instead of the page', () => {
  it('lists the one address the site has', () => {
    const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])
    /* every room is a #fragment of one page — a sitemap of fragments is one page five times.
       /resume is a path, but it only sends people on to this one and names it as canonical.
       /profile asks not to be listed at all. */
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
