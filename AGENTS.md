# Working on CoNotes

CoNotes is a writing app where people and their coding agents edit the same Markdown pages live. It runs on one computer (`npx conotes`) or as a team server that members' computers connect to. The code is the source of truth: read it to learn how something works.

## Map

| Path                | What                                                                       |
| ------------------- | -------------------------------------------------------------------------- |
| `packages/protocol` | zod schemas for every message and file format                              |
| `packages/core`     | pure logic: document schema, Markdown round trip, diff and merge, roles    |
| `packages/disk`     | Node-only reads and writes pinned to an already-checked real path          |
| `packages/editor`   | ProseMirror plugins and node views, browser only                           |
| `packages/web`      | the React app, theme tokens in `web/src/tokens.css`                        |
| `packages/server`   | HTTP, WebSockets, workspaces, sync, history, accounts                      |
| `packages/runtime`  | a computer's side: agents over ACP, mirrors, places, jobs                  |
| `packages/cli`      | the `conotes` command and the npm package; bundles everything              |
| `e2e`               | Playwright journeys, fixtures in `e2e/fixtures`, `pnpm look`               |
| `examples/plugins`  | the Links and Images plugins, built with only `app` (`web/src/app/api.ts`) |
| `bench`             | benchmarks: `pnpm bench`                                                   |
| `site`              | conotes.dev, static HTML and CSS, no build                                 |
| `scripts`           | the repo rule checks behind `pnpm check`                                   |

The agent catalog is `packages/runtime/src/agents/catalog.ts`. Packages depend on each other only as their `package.json` lists; `server` and `runtime` never import each other.

## Commands

| Command                      | Does                                                                        |
| ---------------------------- | --------------------------------------------------------------------------- |
| `pnpm install`               | installs; Node 24.22 or later                                               |
| `pnpm build`                 | builds the web app and the CLI; needed once before `pnpm check`             |
| `pnpm conotes`               | runs the built CLI, e.g. `pnpm conotes serve <folder>`                      |
| `pnpm check`                 | rules, format, typecheck, lint, copy detection and every unit test          |
| `pnpm test`                  | unit, property and integration tests only                                   |
| `pnpm e2e`                   | builds, then runs every browser journey; `pnpm e2e -- <journey>` runs one   |
| `pnpm look <path>`           | screenshots a page of a fixture workspace, e.g. `--width 390 --theme light` |
| `pnpm format`                | Prettier writes                                                             |
| `pnpm --filter conotes pack` | packs the npm tarball                                                       |

- Before saying a change works: `pnpm check`. Before merging: `pnpm e2e` as well.
- Before saying UI is done: `pnpm look <path>` and look at the screenshots at 390, 1024 and 1440 wide.
- Browser runs save their evidence under `.verify/<run>/`: a report, step screenshots and traces of failures.
- `pnpm e2e --update` refreshes the baseline screenshots after an intended change, for this computer's platform only. CI (`.github/workflows/checks.yml`) runs `pnpm check` and `pnpm e2e` on Linux against the `-linux` baselines; running that workflow by hand with `baselines` uploads missing ones as an artifact.
- A push to `main` that changes `site/` deploys conotes.dev.
- A pushed tag `v<version>`, equal to the version in `packages/cli/package.json`, publishes the npm package and the Docker image.
- A run that changes a file under `e2e/fixtures` fails. Tests start CoNotes on copies.
- `pnpm test` and `pnpm e2e` hold one lock per computer, `~/.cache/conotes/heavy-run.lock`, so a run from another checkout waits and says which. `pnpm e2e` runs fewer workers when the computer is overloaded, unless given `--workers`.
- Known flake: `agentUndo.test.ts` "two chats writing a page at the same moment", under heavy load. Rerun before treating it as real.
- `serve.test.ts` fails with "The web app is not built" until `pnpm build` has run.

## Rules the checks enforce

- No comments in `.ts`, `.tsx`, `.js`, `.mjs` or `.css`. The one exception is a bare `eslint-disable-next-line <rule>`.
- Code files at most 500 lines; tests, journeys and CSS at most 800.
- ESLint with zero warnings, TypeScript `strict` with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. External data is parsed with zod.
- `jscpd` fails on copied blocks.
- Markdown only in `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/` and test fixtures. Every file in `docs/` is linked from this file, every link here resolves, and this file stays under 100 lines.

## Docs

- Docs hold operational facts only: commands, paths and rules. No reasoning, history, decisions or rejected options.
- Add a doc only when an agent would otherwise lose real time rediscovering a fact the code does not show.
- The reason for a change goes in its commit message.

## Commits

- Commit each change with a message that says why. Only commit files the change touched.
- Never run `git stash`, `git reset --hard`, `git clean -f` or `git checkout -f` over uncommitted work.
