# Contributing

Thanks for your interest! For any change:

1. Create a branch: `feat/*`, `fix/*`, or `chore/*`.
2. Run locally: `npm run dev`. Node `>=22.12`; `.nvmrc` pins 22.
3. Before you push: `npm run lint`, `npm run test`, and `npm run build`. The pre-push hook
   runs those three. `npm run typecheck` (`tsc -b`) is the only real typecheck — the root
   `tsconfig.json` has `files: []`, so plain `tsc --noEmit` checks nothing.
4. Commit messages follow Conventional Commits (e.g., `feat: add project card`).
5. Open a PR. CI runs lint, test, and build on every pull request — `npm run build` itself
   type-checks with `tsc -b`. Deploy to `main` also runs `npm run typecheck`. `db-guards`
   rebuilds a throwaway local database and asks the schema the standing questions.
   Merge when green.
