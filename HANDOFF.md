# Handoff

Read this first, then `ARCHITECTURE.md`. This file explains why the design is what it is, what must be kept from the old app, and where to look for ideas. `ARCHITECTURE.md` is the contract for what to build.

## How firm this is

Better ideas are welcome. This file holds three kinds of rules:

- **Outcomes** must hold. Change one only by asking the owner. They are:
  - the feel under "The look to keep": the palette and fonts, dark, calm and "creamy smooth";
  - pages stay readable `.md` files that agents edit with their own tools;
  - the problems in "Problems in the old app" stay gone. The fix column there is a decision.
- **Decisions** in this file and in `ARCHITECTURE.md` are the current best answer, not sacred. To change one, show evidence such as a measurement, a failing test or a simpler design that keeps every outcome. Then update the decisions table with the reason and get the owner's agreement before building on it.
- **How** a behavior is implemented is up to whoever builds it. Do it better if you can.

"Patterns not to repeat" each name the problem they caused. Another approach is fine if it avoids that problem.

## The goal

Rebuild CoNotes from scratch, as an exercise in how simple and fast it can be when the boundaries are right from the start.

- **Simple and minimal.** Every feature and every screen should feel intentional. Prefer deleting to adding, the boring solution to the clever one, and a built-in to a dependency. If something feels useless, cut it.
- **Same feel.** The owner loves the old UI: the dark color scheme, the fonts, the chat history, the streaming. It is "creamy smooth". The rebuild keeps that feel. Everything else about the UI belongs to whoever builds it: layout, structure, components, flows, motion and timing. Study the old UI closely and keep what works, but where something else is more intuitive, simpler or clearer, do that instead, with no need to ask. The goal is a seamless, clean experience, not a replica.
- **Do not copy old code.** Read it for ideas and behavior, then write it fresh against the new boundaries.
- **Built for agentic development.**
  - packages with enforced boundaries, so work runs in parallel;
  - strict checks;
  - no code comments and no Markdown besides this file and `ARCHITECTURE.md`, because reasoning stored beside code goes stale;
  - saved browser evidence, so agents can verify their own UI work;
  - `*.hot.ts` files for performance-sensitive paths.

## Who it is for

v1 is for the owner and their team. Each person can run their own agents on their own computer. Local use must be instant (`npx conotes`), and a team can self-host the same program. Managed hosting comes later.

## Repos

| Repo                       | Local path                    | What                                           |
| -------------------------- | ----------------------------- | ---------------------------------------------- |
| `javalosr2004/conotes`     | `~/Projects/conotes`          | The rebuild. Work is on branch `design/architecture` |
| `javalosr2004/notr`        | `~/Projects/Notr`             | The old app, for reference only. Its worktrees (`CoNotes-refactor`, `Notr-web-always-on`, `Notr-source-picker`) also point at `notr` |

Never push the old code into `conotes`. Keep private reference screenshots, user content and secrets out of commits and fixtures. The old repo's `docs/references/claude-docs/` holds private captures; never use them in demos, fixtures or public assets.

## The look to keep

From the old `src/web/layout.css` and `components.css`. These values are the palette in `web/src/tokens.css`.

| Token     | Value     | Use                         |
| --------- | --------- | --------------------------- |
| `--paper` | `#0c0c0c` | Page background             |
| `--shell` | `#1a1a1a` | Panels, inputs, code        |
| `--ink`   | `#ececec` | Main text                   |
| `--soft`  | `#c6c6c6` | Secondary text, summaries   |
| `--muted` | `#9b9b9b` | Quiet labels, placeholders  |
| `--edge`  | `#767676` | Hovered borders             |
| `--bar`   | `#4a4a4a` | Scrollbars, rules           |
| `--line`  | `#2e2e2e` | Borders                     |
| `--hover` | `#2c2c2c` | Hover and pressed fills     |

- **Fonts:**
  - serif: `"Source Serif 4", "Iowan Old Style", Charter, Georgia, serif`;
  - sans: `Inter, system-ui, sans-serif`;
  - mono: `ui-monospace, "SF Mono", Menlo, Consolas, monospace`.
- **Accent:** the active tab has a warm top line, `#d9cbb8`.
- **Presence colors:** `#5b82a6 #5d8f72 #a8844c #8d6b94 #a6685b #4f8f96 #7f8a52 #966d7e`. Selection highlights use the same color at `33` alpha.
- **Motion.** The old timings, a starting point only. Tune or replace them wherever motion can feel smoother, calmer or more responsive, and keep reduced motion turning it off:
  - hover fills and borders change over 120 ms;
  - new streamed blocks fade in over 350 ms;
  - drafted sections arrive with a 0.45 s ease-out;
  - working dots pulse every 1.6 s;
  - reduced motion turns all of it off.
- **Logo:** two carets with text lines, a person on the left in `--ink` and an agent on the right in orange, `#f97316`. It is already in this repo:
  - `packages/web/src/brand/Logo.tsx` and `logo.css`. On first render, each text line grows out from its caret over 0.45 s with an ease-out, the second 0.4 s and the third 0.8 s after the first. The person's lines grow from the left and the agent's from the right. Reduced motion shows them at once.
  - `packages/web/public/favicon.svg` is the same logo without the animation, which a browser tab would freeze at the start. It follows the system's light or dark mode.
- **Artifact theme:** artifacts receive the same tokens as `--notr-*` CSS variables. The rebuild uses `--conotes-*`. See the old `src/web/artifacts/theme.ts`.

For anything not listed, the old CSS is a reference, not a spec. Improve on it when a simpler or clearer design exists: `prose.css` (writing column), `chat/chat.css`, `chat/artifacts/artifact.css`, `editor/toolbar.css`, `comments/comments.css`, `workspace/sidebar/sidebar.css`, `ui/menu.css`.

## Behaviors to reproduce

What each behavior achieves for the person must hold, such as streaming that never jumps or menus that work from the keyboard. How it looks and works is the builder's call. Rebuild them from the description and the new tests, not from old code. The old implementations are tangled with Tiptap, Yjs and the old bridge, and their shape should not carry over.

- **Smooth chat streaming.**
  - While a reply streams, close any open Markdown at the edge, such as an unfinished list, fence or bold.
  - Split the reply into top-level blocks. Keep every block whose text did not change, as the same DOM node, and update or replace only the last ones.
  - New blocks fade in. Nothing above the newest block ever re-renders or jumps.
- **Live SVG drawing.** Repair the partial SVG, morph it into a sandboxed frame so existing elements update in place and new ones fade in, and size the frame from the `viewBox` as soon as it arrives.
- **Charts** draw bars and lines from `{ type, title, unit, data: [{ label, value }] }`. They have compact axis labels, wrap long labels to two lines, scale for negative values, and have a **View data** list. While streaming, the last, possibly incomplete data point is left out.
- **Optimistic comments.** A new comment, reply or resolve shows at once as pending. When the server's version arrives, the pending copy disappears. On failure the item stays with **Retry** and **Dismiss**.
- **Comments in the page.** A thread opens as a card beside its text when the margin can hold it; otherwise it opens in the page flow right after the block it is about, phones included, and never covers other text. New comments are written in that card at the selection. A count in the page header steps through open threads, and margin markers show on wide screens. The side panel is Chat only.
- **Cmd/Ctrl+A** widens in steps: the block's text, then the whole table or code block when inside one, then the page.
- **Menus.**
  - Arrow keys, Home and End move between items, skipping disabled ones. Enter and Space choose. Escape closes and returns focus. Tab closes.
  - The menu flips above or below to fit and stays on screen.
  - Opening a menu from the editor keeps the text selection.
- **Following the agent.** While an agent works and the person is not typing, scroll gently to keep the agent's caret in view. Any scroll, touch, click or key stops following.

## Safe to read in the old repo

Only these files in `~/Projects/Notr`, for values and data, not structure:

- CSS files, as a reference for spacing, radii and type sizes;
- `src/web/editor/charts/chartSchema.ts`, for the chart layout math;
- `src/bridge/adapters/agents.ts`, for agent launch commands and environment variables;
- `src/browser/*.ts`, as a list of user journeys. Rewrite each as a new Playwright test from what the user does and sees.
- The old `HANDOFF.md` and `AGENTS.md`, for product behavior.

Read anything else only to answer a specific question, and never as a template.

## Patterns not to repeat

These are in the old code. Catch them in review and in design. They describe problems, not words or syntax to ban, so do not turn them into lint rules.

- **Module-level mutable state** (`session.ts` set global `let` flags at startup). Pass configuration explicitly, or provide it once through context.
- **Side effects on import** (`artifactFrame.ts` registered a global message listener when imported). Start things explicitly.
- **Effects keyed on the wrong thing** (`useEvents` reset all workspace state whenever the page changed). Key state by what owns it: workspace state by workspace, page state by page.
- **God components with long prop lists** (`App.tsx` passed about 20 props to `Chat`). Give each area its own store and hooks, and keep components small.
- **Refs to escape stale closures everywhere** (`filesRef`, `titleCbRef`, `localUserRef`). This is usually a sign that state lives in the wrong place.
- **Whole-object republishing** (chats sent in full every 80 ms). Send events and reduce them.
- **One interface implemented twice for two databases** (about 40 store methods). Keep the database small and the SQL shared.
- **Hand-written path rules for tests** (`browserFilter`). Derive them from imports and coverage.
- **Terse or vague names** (`held`, `known`, `put`, `fit`, `wait`, `report`). Name for what the thing is or does.
- **Silent auto-approval** (`acp.ts` answered `allow_once` to every request). Ask the person.
- **Global single queues** (`runQueue`). Queue per owner of the work.
- **Mixing React and imperative DOM in one file without a boundary.** Node views are plain DOM in `editor`, and React stays in `web`.

## Problems in the old app, and how the design fixes them

| Problem                                              | Cause found in the old code                                          | Fix in the design                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Creating a page refreshes the whole app              | The event stream was per document, so `useEvents` reset all state when the page changed | One workspace stream. Pages are subscriptions, and the last few stay warm |
| Research blocks other agent work                     | `bridge/sessions/queue.ts` ran one turn at a time across all chats   | A queue per chat, several chats at once per runtime                   |
| One agent process per chat                           | `openSession` spawned a process per chat, at most two alive          | One ACP process per agent kind, many sessions                         |
| "Agent not found" on a comment                       | `thread-send` returned 503 when no session existed                   | Turns start from events, and wait for an offline runtime              |
| Agents are limited                                   | Pages were not files, hence about 37 tools and a 2,000-word prompt   | Pages are files. Five CoNotes tools and a short prompt                |
| Saves on every event                                 | History recorded every change, and Yjs updates were appended         | Edit log, save after a pause, snapshots on idle and per turn          |
| Pages and folders are confusing                      | Workspace string, folder path, parent id and a folders table          | One folder tree. Every directory shows as a page                      |
| Tab and close button hover together badly            | Two separate buttons with their own hover                            | A tab hovers as one unit, and its close button has its own state       |
| Moving through menu items feels rough                | The highlight jumps with no transition                               | One highlight that slides between items                               |
| Every streamed delta re-parses the whole reply       | `ChatReply` ran Tiptap's parser on the full text each time            | An incremental block splitter, parsing only the last block            |
| Whole chats republished every 80 ms                  | `server/chat/chats.ts`                                               | Append-only chat events                                               |
| Tied to Supabase                                     | GoTrue sign-in, row-level security, a second full store              | Our own accounts, a tiny SQLite database beside the workspaces        |
| No toggle block                                      | Missing in the Tiptap setup                                          | Toggle stored as `<details>`                                          |
| Permission requests auto-approved                    | `acp.ts` answered `allow_once` to everything                         | Prompts go to the person who started the turn                         |

## Decisions and why

| Decision                                                       | Why                                                                     | Rejected                                         |
| -------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| Pages are Markdown files in a normal folder                    | Agents use their own tools, the content stays portable                  | Pages in a database                              |
| One authority per workspace, `prosemirror-collab`              | How Figma, Google Docs and Notion work. Scales by spreading workspaces across nodes | Yjs. CRDTs only pay off without a server or with long offline editing |
| Plain ProseMirror, `prosemirror-markdown`, our own serializer  | Full control of the schema and a canonical round trip                   | Tiptap, which was missing features              |
| The database only stores who can open what                     | Small, rare migrations                                                  | Supabase-only, a 40-method store implemented twice |
| SQLite only, in the server's data folder                       | The server keeps pages on its disk anyway, so Postgres adds a second store to back up and buys nothing until there are several servers | Postgres in v1 |
| Pages stay on the server's disk                                | Cheap and fast for one server per team. Agents need files anyway        | Pages in a database or object storage in v1 |
| Only runtimes watch files                                      | Nothing else writes the server's disk                                   | A watcher in the server |
| External edits merge against the version they were based on    | A mirror can lag the last save, and merging against the newest save would drop changes | Merging against the last save |
| Unchanged blocks keep their source text                        | Rewriting a whole file breaks agents' next Edit and makes noisy git diffs | One canonical form for the whole file |
| Ids are written on first save or reference, never on read       | Opening CoNotes on an existing folder changes no file                   | Ids on every Markdown file at once |
| ProseMirror schema in `core`                                   | The server and the Markdown round trip need it, not only the editor     | Schema in `editor` |
| Comment anchors are a quote with text around it                | Block ids are not saved, so a stored block id means nothing after a restart | Block id and offsets |
| Long edits stream as a preview and commit once at `edit_end`    | Streamed tokens are not edits worth logging or undoing one by one       | Every chunk as a document step |
| Guests cannot start agent turns                                | A shared runtime's mirror holds more than a guest can open              | Guests using shared agents |
| Mirrors never receive `log/`, `history/`, `trash/` or others' chats | Chats are per person, and the rest is the server's own state       | Mirroring all of `.conotes/` |
| Writes not reported by ACP need every running turn's permission | Several people's turns can run on one runtime, and a script's write has no owner | Trusting the runtime owner's role |
| No comments and no other Markdown files, enforced by ESLint and `scripts/rules.mjs` | Reasoning beside code goes stale. Names, types, tests and these two files carry it | Comments explaining why, `AGENTS.md` and `CLAUDE.md` |
| Lint only what is exact: boundaries, types, comments, module-level `let` | Word bans and syntax proxies broke tests and flagged good code | Banned names, a ban on top-level statements, hot-path syntax bans |
| Inline Markdown through `prosemirror-markdown`'s serializer      | It already handles emphasis edges, mark nesting and escaping; a hand-written one had six round-trip bugs | Our own inline serializer |
| Runtime combines the mirror and the agents                     | One program and one pairing flow replace the old bridge, relay and online mode | Separate bridge and computer relay |
| Users run their own runtimes                                   | Subscription sign-ins are allowed only on machines the user operates. The Agent SDK docs forbid offering claude.ai sign-in in our product without approval | Managed sandboxes with subscription sign-in |
| Agents edit with their own Edit and Write tools, revealed live | They match text reliably and get errors back to retry on                | Custom edit syntax in message text, heading-based targets |
| `edit_start(path, find?, mode?)` and `edit_end()` for long edits | Content streams as message text, which every ACP agent streams. The location is checked up front with error feedback. Any other tool call or the end of the turn closes a forgotten edit | Relying on partial tool input: only Claude Code sends it, and only one whole field at a time, so new text never streams |
| Every directory shows as a page                                | One kind of item in the sidebar, while agents keep real folders and scripts | Separate folders in the UI                     |
| Manual order in `.conotes/order.json`                          | Notion-like control without touching file names                         | Alphabetical only                                |
| Private workspace per person, shared team workspaces           | Covers Notion's Private and Teamspaces with the same access model        | Per-page restriction in v1                       |
| Page access by people and share links, nearest rule wins       | Share links already need it, so it is nearly free                       | None                                             |
| Restrict a page: after v1                                      | Needs filtered mirrors and a per-person view on shared runtimes          | In v1                                            |
| Mirrors sync files up to 20 MB                                 | Text is tiny, large files are fetched on demand                         | Syncing everything                               |
| Tables are GitHub-flavored Markdown tables                     | Markdown cannot store merged cells or lists inside cells                 | HTML tables in Markdown                          |
| Full test suite always, one journey on demand                  | The suite is small. Blast radius can come back when it is slow          | Blast radius with a coverage map in v1, hand-written path rules |
| Limits of 500 lines for implementation, 800 for tests, journeys and CSS | Files an agent can read whole                                  | No limit                                         |

## How the owner likes to work

- Discuss architecture together before building, and give a recommendation instead of a list of options.
- Plain language in the product and in documents.
- Agents get full tools and the whole workspace. Do not restrict them.
- Commit each change with a message that explains why. The reasoning lives in commit messages, not in comments. Branch first when on the default branch, and only commit files you touched. Do not push unless asked.
- Never run destructive git commands over uncommitted work.
- Verify against the real code or output before claiming something works.

## Working on this repo

- Read this file, then `ARCHITECTURE.md`, before changing anything.
- Run `pnpm check` before saying a change works, and `pnpm e2e` before merging.
- Run `pnpm look <path>` before saying UI is done, and look at the screenshots at 390, 1024 and 1440 wide.
- Evidence from every browser run is saved under `.verify/<run>/`.
- No comments and no new Markdown files. Put reasoning in the commit message.
- `ARCHITECTURE.md` fixes boundaries, formats and invariants. Its names, numbers and mechanisms are starting points, so question them when the code says otherwise.
- The agent catalog is `runtime/src/agents/catalog.ts`.

## Status (2026-12-17)

- Phases 0 and 1 are done: `pnpm check` and all `pnpm e2e` journeys pass against the real `conotes serve`, and the phase 1 review findings are fixed.
- Phase 2 is done: its review findings are fixed, the CoNotes tools reach agents through the runtime's MCP server, and every journey runs, including the long edit.
- Phase 3 is done: steps 1 (protocol and store), 2 (accounts), 3 (remote runtimes, including sign-in from the web) and 4 (hosting), with every exit check covered by `pnpm check` and `pnpm e2e` and three independent reviews' findings fixed. The workspaces home is done: `npx conotes` opens a home of local workspaces and joined team servers, with a folder browser and a switcher. A security review of the local app is fixed: single-use open codes instead of a cookie, no folder listing from servers, and settings that change what runs on a computer are set only on that computer. A fresh-user run of the packed build is done and its findings fixed (agent setup and sign-in steps, team welcome, third-party licenses, Node check). Places are done: agents work in per-person folders and files from `~/.conotes/places.json`, set per chat, page, page and those under it, or workspace, and chosen only on the computer itself. Phase 4 is done: jobs on a schedule, webhooks, turns that wait for an offline computer, and shared computers with per-person mirrors and confined turns. Open: Codex and other agents without a known asking mode run for other people only while the owner allows members' agents to run without limits, and then load the owner's own Codex settings; an OS sandbox per person is planned; jobs have no page context; the scheduler's browser preview uses the browser clock. The remote runtime review's findings are fixed: workspace names never become paths, removed computers are cut off, the server decides plain-file conflicts, mirrors resync under a per-open epoch, catch-up cannot hang, deletes stay inside the mirror, and links have backpressure.
- Hosting open: Render documents no client-address header, so its limits are keyed on Render's proxy address; that Fly and Railway overwrite a client-sent `Fly-Client-IP`/`X-Real-IP` and that Fly passes WebSockets need a real deploy to confirm; Railway's volume, setup code, `CONOTES_CLIENT_IP_HEADER=X-Real-IP` and `CONOTES_PUBLIC_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}` need a dashboard template; Fly and Render cannot set `CONOTES_PUBLIC_URL` from their hostname variables; deploy docs live only in `--help`.
- The accounts security review's findings are fixed and verified: one rule decides every delivery, write, comment and undo by the actor's current role on each page it touches.
- Phase 3 step 3 (remote runtimes: pairing, mirrors, roles for remote agents, Settings → Computers, sign-in from the web) is merged. Open: terminal-only sign-ins (Claude Code's `/login`) still need a terminal on that computer, though waiting turns retry and never hang; Sign in appears only after an agent first reports auth_required; env-var API-key methods are not handled; nothing yet triggers fetching a file over 20 MB; hand edits in a mirror are attributed to the runtime, not the owner; non-text uploads cannot be undone; sharing a computer is refused.
- The full `pnpm e2e` passes 10 runs in a row after fixing caret mapping, the runtime's own writes being read back by its watcher, and mirrors briefly seeing new pages as gone.

## Next step: phase 3

1. **Contract first.** Write the phase 3 `protocol` messages and the store schema, and commit them: accounts, sessions, first-run setup, members, invitations, share links, grants, pairing and remote runtime messages, and mirror sync. Packages then build against them in parallel.
2. **Accounts.** The SQLite store, sign-in, sessions, first-run setup with its one-time code, members, invitations, share links and roles, enforced on the server, with their web screens.
   - Done: `pnpm check` passes with 553 tests and `pnpm e2e` with 55 journeys, 2 of them `@team`.
   - Open after it: favorites are per workspace, not per person; guests see folder names above their page; no public-origin option for the setup link; opening a share link while signed in replaces the session with a guest one; Back does not switch workspaces.
   - Known flakes to fix: `WorkspaceHost.close()` does not wait for client messages still being handled, so an undo's history write can land after close (`ENOTEMPTY` in `agentUndo.test.ts`); "two chats writing a page at the same moment" is rarely refused with `later-edits` under heavy load; a writer that renames over a page between `replaceUnchanged`'s identity check and its rename is lost.
3. **Remote runtimes.** Pairing, `conotes connect`, mirrors that catch up after being offline, and sign-in from the web with keys encrypted in the browser. Roles apply to agents.
4. **Hosting.** `conotes backup`, the Docker image, the Caddy compose file and the one-click templates.
5. Exit as listed under phase 3 in `ARCHITECTURE.md`.
