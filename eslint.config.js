import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

/**
 * A Supabase read that takes `data` and never looks at `error`, in both shapes it is written in —
 * one pair of selectors, said in each place's own words (see the two blocks that use it below).
 */
const bareRead = (message) => [
  'error',
  {
    selector:
      "VariableDeclarator[id.type='ObjectPattern'][id.properties.length=1][id.properties.0.key.name='data'] > AwaitExpression CallExpression[callee.property.name=/^(rpc|from|invoke)$/]",
    message,
  },
  {
    selector:
      "CallExpression[callee.property.name='then'] > ArrowFunctionExpression > ObjectPattern[properties.length=1][properties.0.key.name='data']",
    message,
  },
]

/**
 * A Supabase call whose answer nobody reads. supabase-js RESOLVES a refusal as
 * `{ data: null, error }`, and a dropped connection the same way, so the `error` goes wherever
 * the result goes — and in each of these the result goes nowhere:
 *
 *   await sb.rpc(…)     awaited and thrown away. A try/catch round it sees nothing at all.
 *   sb.rpc(…)           not even sent: an rpc or a table write is a builder, and the request
 *   void sb.rpc(…)      leaves in its `.then`, so with nobody awaiting it there is no request.
 *                       (`functions.invoke` is a plain promise — sent, and its failure unread.)
 *
 * ⚠️ THE FIRST VERSION OF THIS SAW ONE SPELLING OF THE FIRST LINE AND NOTHING ELSE (found in
 * PR 521's review). `await sb?.rpc(…)` puts a ChainExpression between the await and the call, so
 * the call was no longer the await's child and the rule said nothing; the other two lines have no
 * await at all; and a table write was never named. So it is built from two parts now — WHAT the
 * call is, and WHERE a statement can leave one unread — and every pair is asked.
 *
 * ⚠️ WHAT: `.rpc(` or `.invoke(`, or a write — insert, update, upsert, delete — with `.from(`
 * directly under it. It is looked for along the builder chain and never as a descendant, because
 * the statement's own call is usually a filter (`.from('t').delete().eq('id', id)` is one link
 * along from its write) and because a descendant is also an ARGUMENT:
 * `await must(sb.from('t').upsert(row))` hands the answer to `must`, which reads it. The
 * descendant form flagged every write in src/circuit/supabaseAdapter.ts, each one read.
 *
 * ⚠️ AND A CHAIN WITH `.then(…)` ALONG IT IS NOT ONE OF THESE: somebody was handed the answer.
 * That is how a call that is fire-and-forget on purpose is written here
 * (`void sb.rpc('mark_room_read', …).then(() => notificationsChanged())`), and it also sends it.
 * `.catch(…)` and `.finally(…)` are NOT that, though they look like it: neither is handed what the
 * call resolved with, and a failure resolves — so `void sb.functions.invoke(…).catch(() => {})`
 * swallows nothing, because there is never anything to catch. The first version let both through.
 *
 * Left out, because nothing in a statement's own shape can tell them apart from sound code: a
 * call inside `Promise.all([…])`, whose answer is wherever the array's is; one returned from an
 * arrow to a caller that drops it; and a `.then(() => …)` that takes no argument — which here is
 * `mark_room_read` re-counting the bell, right whether the write landed or not. A result bound to
 * a name nobody uses is no-unused-vars' already. Nor a chain longer than LINKS, nor
 * `.throwOnError()`, which nothing here uses: it makes a refusal throw, and this rule would call
 * that thrown away.
 */
const LINKS = [0, 1, 2, 3, 4]
/* `.then` at any link between the statement and the call hands the answer on */
const notThen = (k) => `:not([${'callee.object.'.repeat(k)}callee.property.name='then'])`
const supabaseCall = `:matches(${LINKS.flatMap((n) => {
  const at = 'callee.object.'.repeat(n)
  const unread = LINKS.slice(0, n).map(notThen).join('')
  return [
    `CallExpression${unread}[${at}callee.property.name=/^(rpc|invoke)$/]`,
    `CallExpression${unread}[${at}callee.property.name=/^(insert|update|upsert|delete)$/][${at}callee.object.callee.property.name='from']`,
  ]
}).join(', ')})`
const AWAITED =
  'Awaited and thrown away: a supabase-js call RESOLVES on failure, so a try/catch never sees it. Read `error`.'
const UNREAD =
  'Neither awaited nor read: an rpc or a table write is not sent until it is awaited, and an invoke that fails resolves with nobody looking. Await it and read `error`.'
/* `sb?.rpc(…)` wraps the whole chain in a ChainExpression, so each place is asked with and without */
const discarded = ['', 'ChainExpression > '].flatMap((chain) => [
  { selector: `ExpressionStatement > AwaitExpression > ${chain}${supabaseCall}`, message: AWAITED },
  { selector: `ExpressionStatement > ${chain}${supabaseCall}`, message: UNREAD },
  { selector: `UnaryExpression[operator='void'] > ${chain}${supabaseCall}`, message: UNREAD },
])

export default defineConfig([
  /**
   * ⚠️ `.claude` IS IGNORED FOR THE REASON vite.config.ts IGNORES IT, and this config had not
   * caught up. The desktop app puts a background task's checkout in `.claude/worktrees/<name>/`,
   * which is gitignored but very much still on disk — and `npm run lint` is `eslint .` from the
   * project root.
   *
   * Measured on 22 Oct with six worktrees open: `npm run lint` reported **86 problems** and
   * `npx eslint src` reported **13**. Seventy-three of them belonged to other checkouts, so the
   * figure quoted on every commit message for weeks was about seven copies of the repository
   * rather than about this one.
   *
   * That is the smaller half. The larger one is that a lint ERROR in somebody else's half-finished
   * worktree fails the gate HERE, about a file this checkout does not contain — which is exactly
   * what vitest was doing before `test.exclude` was added, and the note there says so at length.
   * Two tools, one blind spot, and only one of them had been told.
   */
  /* core.bundle.js is generated by scripts/lab-move-bundle.mjs from core.ts, which IS linted; the
     bundle's own test fails if it differs from a fresh build, so a rule fixed here could only make
     it stale. */
  globalIgnores([
    'dist',
    '.claude',
    '**/node_modules',
    'supabase/functions/lab-move/core.bundle.js',
  ]),

  /**
   * ⚠️ THE ONLY BLOCK HERE MATCHED `.ts` AND `.tsx`, SO EVERY `.js` AND `.mjs` IN THE REPOSITORY
   * WAS LINTED BY NOTHING AT ALL — and `npm run lint` passed, because a file that matches no
   * config block has no rules to break.
   *
   * Measured on 28 Oct: `npx eslint server scripts` printed **nothing** and exited 0, and it went
   * on printing nothing after `undefinedFunctionCall()` and an unused const were appended to
   * `server/ws-server.js`. That file is the relay the park's realtime runs on — production code
   * reachable by anybody with the URL — and `scripts/mobile-audit.js` is what this project's
   * entire viewport doctrine is measured with. Neither had ever been checked.
   *
   * It is the same shape as the `.claude` note above and as vitest's `exclude`: a tool quietly
   * answering about a smaller set than the one you asked it about. There the set was too big;
   * here it was too small, which is the direction nothing ever contradicts.
   *
   * ⚠️ `globals.node`, NOT `globals.browser`. The browser set has no `process`, `Buffer` or
   * `setImmediate`, so pointing the existing block at these files would have invented a dozen
   * no-undef errors in working code — which is how a lint rule gets switched off instead of fixed.
   */
  {
    files: ['server/**/*.{js,mjs}', 'scripts/**/*.mjs', '*.config.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },

  /**
   * ⚠️ A `scripts/*.js` RUNS IN THE BROWSER, not in node — it is pasted into the Browser pane
   * (or imported from the dev server) and talks to `document`, `getComputedStyle` and
   * `matchMedia`. Node globals would be wrong for it in both directions: it would lose
   * `document` and gain a `process` it must never touch.
   *
   * ⚠️ IT NAMED ONE FILE AND THAT IS THE SAME BLIND SPOT AS BEFORE, arriving the moment a second
   * browser script existed. `scripts/sound-probe.js` matched no block at all, and a file matching
   * no block has no rules to break — appending `undefinedFunctionCall()` and an unused const to
   * it left `npm run lint` printing nothing and exiting 0. That is word for word what CLAUDE.md
   * records happening to `server/ws-server.js`: "the direction nothing ever contradicts", because
   * silence is what passing looks like.
   *
   * So it matches the CONVENTION rather than a name, and the convention is already real and
   * exceptionless: every `.mjs` in `scripts/` is node — the test sweeps, the migration tools, the
   * stub relay — and every `.js` is pasted into a browser. Checked against all twelve before
   * writing it down.
   */
  {
    files: ['scripts/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
  },

  /**
   * ⚠️ `public/sw.js` IS THE THIRD KIND OF JAVASCRIPT HERE, AND IT WOULD HAVE BEEN THE THIRD FILE
   * LINTED BY NOTHING. It runs in a service worker: no `document`, no `window`, a `self` that is
   * the worker's own global, and `clients` and `registration` on it. Browser globals would let it
   * reach for a `document` that does not exist; node globals would hand it a `process`. It is a
   * classic script, not a module — browsers load a worker as one unless told otherwise, and the
   * module kind is newer than the browsers this has to reach. Served as-is from `public/`, so
   * nothing else (tsc, vite) ever reads it.
   */
  {
    files: ['public/**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.serviceworker },
    },
  },

  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },

  /**
   * #471's bug class, kept fixed. A supabase-js call RESOLVES on failure as `{ data: null, error }`,
   * so a site that takes `data` and never looks at `error` reads every failure as an answer — the
   * shape behind 75 of the 91 sites the Supabase failure audit left for this. `read()` in
   * src/lib/read.ts is the replacement (docs/2026-11-28-supabase-read-helper-proposal.md).
   *
   * ⚠️ AN ERROR, IN THE GATE, SINCE THE COUNT REACHED ZERO (1 Dec 2026). Until then it was off in
   * `npm run lint` — which allows no warnings, so the 35 known sites would have failed every push —
   * and counted by a per-file ratchet (scripts/read-sites.mjs, removed when it had nothing left to
   * count). scripts/read-rule.test.mjs asks ESLint, with this config, that a bare read is an error.
   * Tests are left out: they use these shapes on purpose.
   *
   * ⚠️ AND THE CALL NOBODY READS AT ALL (`discarded`, above), which was a rule for the edge
   * functions only until 10 Dec 2026. Here it found a banner saying "told them ✓" after a
   * `send_chat_message` the server may have refused, and a signup's best-effort claim inside a
   * try/catch that could never see a refusal.
   *
   * ⚠️ ONE LIST, BECAUSE A SECOND BLOCK WOULD REPLACE THIS ONE. Flat config does not merge a
   * rule's options: the last block matching a file sets them whole. A `no-restricted-syntax` for
   * src written further down would have switched the bare-read rule off for every file it
   * matched, and the lint would have gone on passing. scripts/read-rule.test.mjs puts both shapes
   * in one file, in each place, and asks for both errors.
   */
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        ...bareRead(
          'Takes `data` and never looks at `error`, so a failed call reads as an answer. Use read() from src/lib/read.ts.',
        ),
        ...discarded,
      ],
    },
  },

  /**
   * ⚠️ AND THE EDGE FUNCTIONS, WHERE A BARE READ IS A GATE. The rule above stopped at src/, and
   * the two functions that put things on other people's screens each asked `is_suspended` with
   * `data` alone — so a timeout read as "not suspended" (found 4 Dec 2026). For an upload the
   * database asks again in its claim, so that cost bytes rather than a breach; for the pictures
   * `seen` and `check` ops nothing else asks, and there it was the gate. Deno cannot import
   * src/lib/read.ts, so the message says what to do instead. Tests are left out here too.
   */
  /*
   * ⚠️ AND A CALL AWAITED FOR NOTHING, which the two selectors above cannot see because nothing is
   * destructured. `await supabase.rpc('chat_song_remove', …)` sat inside a try whose catch said
   * "could not let a failed song go" — and a refused call RESOLVES, so that catch could only ever
   * see a thrown network error. `picture_orphan_log` was the same, and its comment promised the
   * function log would hold what the call did not. Both read `error` now (found in review, 4 Dec).
   * That selector is `discarded` now, with the spellings it missed.
   */
  {
    files: ['supabase/functions/**/*.ts'],
    ignores: ['supabase/functions/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        ...bareRead(
          'Takes `data` and never looks at `error`, so a failed call reads as an answer. Check `error`, and refuse when the answer is a gate.',
        ),
        ...discarded,
      ],
    },
  },
])
