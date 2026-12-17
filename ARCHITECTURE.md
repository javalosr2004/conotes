# CoNotes architecture

CoNotes is a writing app where people and their own agents work on the same pages live. This document is the contract the code is built against. Boundaries, file formats and invariants are the contract: change this file before changing one. Names, numbers and mechanisms are starting points: when code, a test or a measurement shows a better way, take it and update this file.

## Principles

1. **The folder is the workspace.** Pages are Markdown files in a normal folder. Agents read and change them with the tools they already have.
2. **The database only knows who can open what.** Users, sessions, members, links and paired computers. Content never goes in the database. The database is one SQLite file beside the workspaces.
3. **One authority per workspace.** One server process owns a workspace at a time. Every edit is ordered there. Everything is keyed by workspace id, and nothing is shared between workspaces in memory. This is what lets the same design run on a laptop and later across many machines.
4. **Agents run on computers their owners operate.** Credentials stay on the machine that runs the agent. The server relays, it never holds a sign-in.
5. **One path, every setup.** Local mode is the server and a runtime in one process, talking the same protocol as a remote runtime.
6. **Invariants live at the authority.** The server checks every message. The web app only reflects what the server allows.

## The pieces

```
        browsers and phones (web app)
                    │  one WebSocket per tab
                    ▼
        ┌──────────────────────────┐
        │  CoNotes server          │  conotes serve
        │  workspaces on disk      │
        │  live editing, history   │
        │  accounts, links         │
        └──────────────────────────┘
             ▲                ▲
             │ outbound WS    │ outbound WS
     ┌───────────────┐  ┌───────────────┐
     │ runtime       │  │ runtime       │  conotes connect
     │ mirror+agents │  │ mirror+agents │
     │ your laptop   │  │ teammate, box │
     └───────────────┘  └───────────────┘
```

| Piece   | Does                                                                                     | Never does                       |
| ------- | ---------------------------------------------------------------------------------------- | -------------------------------- |
| Server  | Serves the web app, owns workspaces, orders edits, saves files, checks access, relays     | Runs agents, stores credentials, watches files  |
| Runtime | Keeps a mirror of a workspace, watches its folder, runs agents with ACP, provides CoNotes tools, holds secrets | Serves users, decides access     |
| Web app | Edits pages, shows chat, comments, history and settings                                  | Enforces anything                |

### Setups

| Setup            | Server runs on               | Runtime runs on                                  |
| ---------------- | ---------------------------- | ------------------------------------------------ |
| Local, solo      | Your laptop (`npx conotes`)  | Same process, working on the real folder         |
| Team, self-host  | Any host that keeps a container running with a disk: a VPS, a home server, Railway, Render, Fly.io | Each member's laptop, optionally one beside the server for always-on agents and jobs |
| Managed (later)  | Us                           | Still the user's own runtime                     |

Phones only run the web app. They use whatever runtimes the workspace has shared.

### The local app

- **`npx conotes`** starts the local app. It first checks for Node.js 22.13 or newer and otherwise prints one line and exits 1. Inside a workspace, or any folder under one (walking up, never to the home folder or the disk root), it opens that workspace at `/w/<id>`; anywhere else it creates nothing and opens the Workspaces home. `conotes serve <folder>` opens that folder directly. When the local app already runs, a second start hands its folder to the running app and prints a link to it. Commands shown to people (`conotes open` or `npx conotes open`) match how this CoNotes was started; `/api/session` answers `{kind: "local", command}`. The browser opens unless `--no-open` is given, `CI` is set or the output is not a terminal. The home folder and the disk root can never be workspaces.
- **One process serves every local workspace**, with pages at `/w/<workspace id>/<page path>` and files at `/files/<workspace id>/<capability>/<path>`, where the capability is HMAC-SHA256(key, "files\0" + id), and a sidebar switcher. `/api/session` answers `{kind: "local"}` without the key; every other `/api/*` request needs the key in `X-CoNotes-Key`, from a loopback Host and no foreign Origin. The key is `~/.conotes/browser-key` (0600). A link carries only a single-use code in its fragment (`#open=<code>`, ten minutes), which the page trades once at `POST /api/local/key` (same Origin) for the key, kept in localStorage. The socket checks Origin and Host and takes `{type: "local.key", key}` as its first message, else closes with 4003. No cookie is set. Every start prints a new link; `conotes open` asks the running app (address in `~/.conotes/local-app`) for another. The app's CSP has `frame-ancestors 'none'`. Hidden folders (any dot segment) and system folders are never opened or made into workspaces.
- **The home** lists recent workspaces from `~/.conotes/workspaces.json` (0600, `{workspaces: [{id, name, folder, openedAt}]}`, most recent first), marking missing folders with Remove. Creating a workspace takes a name and a location (`~/CoNotes/<name>` by default, `<current folder>/<name>`, or a chosen folder), never writes over a folder that holds files, and opens on a `Welcome.md`. Each connection's mirror folder is recorded in connections.json; a new one takes only a missing or empty folder, never one chosen by an id on disk. No local workspace may be in, equal to, or contain a recorded mirror folder. Local workspace names are unique (ignoring case and surrounding spaces): creating a taken name is refused, and an opened folder whose name is taken, or a copy whose id is already listed elsewhere (it gets a new id), is renamed once in its workspace.json. The home groups workspaces under "On this computer" and one section per joined server.
- **Joining a team server** from the home starts pairing with the same code as `conotes connect`, opens the server's approve page, and lists the server as approving, joined (online or not) or failed. While the local app runs it is the person's computer for every joined server, one runtime each, reconnecting on start until the person leaves. `conotes connect` and `conotes computer` remain for headless machines. A server address may be `host:port` without a scheme: loopback and IP addresses get http, anything else https.
- **The folder browser** lists folders on the person's own computer: `{path | null (home), hidden, files}` in, a listing of up to 2000 entries (folders, files, links marked, realpaths, dot entries hidden unless asked, broken links skipped) or a failure out. Locally the app lists directly. A server never lists a computer's folders. `/places` is the local app's folder picker for a team chat (see Places).

## A workspace on disk

```
Team notes/
  Welcome.md
  Roadmap.md
  Roadmap/                 children and attachments of Roadmap.md
    Q1 plan.md
    diagram.png
  Research/                a folder with no Research.md is a page with an empty body
    Sources.md
    scripts/fetch.py       any file; shown in its page's Files list
  report.html              any .html or .svg file is an artifact
  AGENTS.md                instructions, also allowed in any folder
  .gitignore               also keeps files out of the sidebar, search and mirrors
  .conotes/
    .gitignore             written by the server: log, history, chats, scratch, trash, tmp, written.json, lock, key
    workspace.json         id, name, format version
    written.json           per page: hash and version of the .md the server last wrote
    log/<page-id>.jsonl    edits not yet in the .md file
    log/<page-id>.base     the content those edits apply to
    history/<page-id>/     snapshots and an index
    history/turns/<turn-id>.json  what each agent turn changed, read by undo
    chats/<chat-id>.jsonl  append-only chat events
    threads/<page-id>.json comments and their anchors
    jobs/<name>.md         scheduled agent work, schedule in frontmatter
    order.json             manual order of pages, per folder
    favorites.json         favorite page ids in local mode; per-person preferences in team mode
    trash/                 deleted pages and files, restorable
    scratch/<chat-id>/     throwaway work, stays on the runtime that made it
```

Rules:

- **One tree, one kind of item.**
  - A page `X.md` holds its children and files in `X/`. There is no separate parent field or folder table.
  - The sidebar shows only pages. A directory without a matching `X.md` appears as a page with an empty body. Writing in it creates `X.md`.
  - On disk, folders stay ordinary folders. Agents create them, write scripts and run them freely.
- **Pages show their files.** Opening a page lists its child pages, then a **Files** list of everything else in its folder, such as scripts, data and images. Each file opens in a viewer, and artifacts open live. Artifacts also appear in the sidebar, with their own icon.
- **Ignored files.** `.gitignore` and `.conotesignore` keep files such as `node_modules`, virtual environments and build output out of the sidebar, search and mirrors.
- **Order.**
  - Pages are ordered by hand, as in Notion.
  - The order is kept in `.conotes/order.json` as file names per folder. New pages go to the end.
  - Files the order does not know yet, such as ones an agent just created, follow alphabetically.
- **Identity.** Each page has `id: <uuid>` in frontmatter. The editor hides it. Links, tabs, comments and chats point at ids, so renames and moves never break them.
  - The id is written the first time CoNotes saves the page or something points at it, never on a plain read. Opening CoNotes on an existing folder changes no file.
  - If an agent removes the id, the server restores it on its next save of that page.
  - If two files carry the same id, such as after a copy, the file with the older path keeps it and the other gets a new id.
  - A directory page without `X.md` gets `X.md` with only frontmatter the first time something points at it, such as a grant, comment, link, tab or favorite.
- **Titles.** The file name is the title.
  - If the title has characters a file name cannot hold, or another page in the folder already has it, the file gets a safe or numbered name, such as `Notes 2.md`, and the exact title is kept in frontmatter as `title:`.
  - Renaming a title renames the file.
- **Icons** are an optional frontmatter field, `icon:`.
- **Links between pages** are relative Markdown links, so they work in any Markdown tool.
  - A link to a child page in the body shows as a page chip.
  - When a page is renamed or moved in CoNotes, the server rewrites every link to it.
  - When an agent moves a file itself, the watcher sees the same `id:` at a new path and treats it as a move, not a delete.
- **Trash.** Deleting moves pages and files to `.conotes/trash/`, from where they can be restored.
- **Attachments** are plain files in the page's folder, linked with relative paths, so the Markdown stays readable anywhere.
- **Artifacts** are `.html` and `.svg` files. They are revised in place, and their versions come from history like pages.
- **Instructions** are `AGENTS.md` files. Agents already read them, so a folder's instructions apply to everything inside it without CoNotes code.
- **Scripts run on runtimes, never on the server.** Mirrors do not sync the executable bit. A script that arrives from someone else's agent runs only when an agent runs it through its normal permission prompt.
- **Scratch.** Each chat may use `.conotes/scratch/<chat-id>/` for throwaway work. It stays on the runtime that made it.
- **`.conotes/` is not shown** in the sidebar. Only the server writes `.conotes`, except `tmp/` and `scratch/`. Mirrors receive `workspace.json`, `order.json`, `threads/` and the chats that the runtime runs, never `jobs/`, `log/`, `history/`, `trash/` or other people's chats.
- **Private and shared.** Each person has a private workspace. Teams share workspaces. The workspace switcher shows both, the way Notion separates Private from Teamspaces. Shared workspace names are unique per server, ignoring case and spaces, and may not be "Private".

## Live editing and saving

The live page is a ProseMirror document in server memory. The `.md` file is what it saves.

```
keystroke ─► client applies step locally
          ─► server: apply if based on the current version, else reject and the client rebases
          ─► append step to .conotes/log/<id>.jsonl, flushed before confirming
          ─► broadcast to everyone on the page
idle 1 s (at most 5 s while edits keep coming), agent turn ends, or page closes
          ─► if X.md no longer matches written.json, take in the change on disk first,
             waiting up to 500 ms for a change the watcher has not reported yet
          ─► write X.md through a temp file and rename
          ─► record its hash and version in written.json
          ─► clear the log up to that version
```

- **Sync** uses `prosemirror-collab`: a version number and a list of steps. No CRDT. The server confirms an edit only after it is in the log, so a crash loses nothing that was confirmed.
- **Carets** carry the version they were counted at. A tab sends its caret only when it has no unconfirmed steps; the server maps it to its current version in the page's queue and keeps every stored caret mapped as steps land; each tab maps carets past its own unconfirmed steps. A caret that lands inside a block's structure, such as between table cells, is drawn at the nearest text. A caret sent from more than 500 steps behind is shown as no caret.
- **Edits made outside the app.**
  - Only runtimes watch files. In local mode the runtime watches the real folder. A remote runtime watches its mirror. The server never watches its own disk, because nothing else writes it. The runtime's own writes into a watched folder, mirror updates and agent writes, go through the watcher's queue, so they are never reported as local changes.
  - A changed `X.md` goes to the server with the version it was based on: the version recorded when that copy of the file was last written.
  - If the content equals what that version holds, nothing happens. Otherwise the server compares the file with that version block by block and merges the difference into the live page as normal steps, so everyone sees it arrive.
  - If the same block also changed live, both versions are kept and the block is marked for the person to choose.
- **A save never replaces a write it has not seen.** A write that lands in the file while a page is saving stays on disk and arrives through the watcher's report. That includes a writer that renames a new file over the page: the save checks the file's identity again just before its own rename and gives way if it changed. A save takes a disk change in as the runtime's own only after half a second, counted from the last report, without its report arriving.
- **A file that disappears** while its page is live keeps the session and the log and is not saved while missing. If it comes back at the same path, it is the same page. After a grace period, unsaved content goes to the trash and subscribers get `page.gone`.
- **Recovery.** On start, the server replays each page's log onto its `.base` content, then takes in any change on disk the same way. The base is kept beside the log because an agent may have changed the file while the server was down.
- **Markdown.**
  - `write(read(file)) === file` for every file. Blocks that did not change keep their original source text.
  - The schema allows only documents Markdown can represent, so every document the schema allows reads back unchanged after it is written.
  - Use `prosemirror-markdown` and `markdown-it` for everything they already do, and write only what they lack.
  - Spaces and tabs at the edges of a line in paragraphs, headings and table cells are not content, so saved files never need entities for them. After a save, the merge base is the document read back from the written bytes. Saves keep the file's line ending, and a block that changes only in its embed marks keeps its source text.
- **Block ids** are assigned when a page opens and kept in memory and in the log. They are not written to Markdown.
- **Comment anchors** store the quoted text with some text before and after it. While the page is open, anchors map through every step. When a page opens, the quote is found again using the text around it, and only if that fails is the comment shown as detached. Text is flattened once in core (`docText`), and the agent's `comment` quote is parsed as Markdown and flattened the same way: an embedded block such as an image, artifact or chart counts as one U+FFFC character, so a comment can anchor on whole blocks, and block edges are trimmed from the quote.
- **History.** A snapshot is saved after 2 minutes without edits (at most 5 minutes apart while edits keep coming), when a page closes, and at the end of each agent turn. Version history lists snapshots. Restoring saves the current page as a version first.
- **Undoing a turn.** Each turn records only what it changed, per page, in `history/turns/<turn-id>.json`. The runtime sends with each change the text it last saw of the file: `before: null` when the file is new, and no `before` when it kept no copy. It keeps the text of every page, and of other files up to 1 MB each and 64 MB in all, dropping the least recently changed first; it keeps every file's hash regardless. An agent's change to a file with no copy is applied and shown, but undoing a turn or edit that includes it is refused with `too-large`, and a rejected write to it stays in the file, which the rejection says. The server records a change from the runtime's text and never reads a before text from disk after the fact, so a write to a page the server loads with the write already in is still recorded. Undo merges the reverse of that change into the current page block by block, and refuses with `later-edits` when later edits touch the same blocks or when another writer changed the page inside the same write. Undoing one chat's turn never reverts another chat's work.
- **Limits.** A tab subscribes to at most 32 pages. Kept steps per page are bounded by count and by 4 MB. Page size, file size, connections per workspace and agent sessions per runtime have hard caps. A busy workspace cannot slow down another.

### Markdown for each block

| Block            | Stored as                                                         |
| ---------------- | ----------------------------------------------------------------- |
| Toggle           | `<details>` with a `<summary>`                                    |
| Callout          | GitHub alert, such as `> [!NOTE]`                                 |
| Chart            | A ` ```chart ` fence holding `{ type, title, unit, data }` as JSON |
| SVG              | A ` ```svg ` fence holding the SVG source                         |
| Artifact         | A paragraph holding only `![title](file.html)` (inline) or a link to an `.html` or `.svg` file (card) |
| Page chip        | A relative link to a `.md` file                                   |
| Image            | `![alt](path)`                                                    |
| Table            | A GitHub-flavored Markdown table                                  |

## Events and the web app's connection

Each tab opens one WebSocket to the server and joins one workspace.

- The workspace stream carries the tree, presence, chats, comments, runtimes and history entries. It does not change when the open page changes.
- Pages are subscriptions on the same socket. The app keeps the last few open pages subscribed, so switching tabs or creating a page never reloads the app or drops chat state.
- Every message is a zod schema from `protocol` with a version field.
- **Errors** name the request and page they answer, and the app shows them to the person. `not-subscribed` means the client resubscribes and resends.
- **Tab ids.** A second socket with the same tab id from the same person replaces the older one. From another person, it is refused.
- **Files over HTTP.** `GET /files/<path>` in local mode and `GET /files/<workspace id>/<path>` in team mode serve a page's files to people who can open the page. It never serves dot folders such as `.conotes`, never follows a link out of the workspace, and sends a sandbox CSP: `sandbox allow-scripts` and `connect-src 'none'`, without same-origin access, for `.html`, and a full sandbox for everything else.
- **The app's CSP** allows scripts only from the app itself, images from the app, `data:` and `blob:`, and connections only to the app and its socket. Agent replies are rendered in an inert document: workspace images load through `/files`, and any other picture shows as a link, so a reply can never send page text anywhere. In pages, pictures from other sites never load in the app: after the person presses Load, they load in `/remote-image`, a frame with CSP `sandbox allow-scripts; default-src 'none'; img-src https: http:; style-src <hash>; script-src <hash>; base-uri 'none'; form-action 'none'` and `Referrer-Policy: no-referrer`. Sites the person always allows are remembered per workspace in the browser.

## Chats

A chat is an append-only file of events, `.conotes/chats/<id>.jsonl`:

`turn.started`, `text`, `step.started`, `step.finished`, `edit.started`, `edit.applied`, `edit.rejected`, `artifact.written`, `permission.asked`, `permission.answered`, `question.asked`, `question.answered`, `source.found`, `turn.finished`, `turn.failed`.

- **Live and saved events.** `text.delta`, `edit.writing` and `artifact.writing` are only broadcast. The saved `text` event holds the text of one finished block of the reply, written when the block ends or the turn ends.
- The server forwards each event as it happens. Nothing republishes a whole chat.
- The web app reduces events into turns with the same reducer the server uses to answer "what is in this chat", which lives in `core`.
- The reply renderer splits streamed Markdown into blocks, closes open syntax at the edge, keeps blocks that did not change, and fades in new ones. Only the last block is parsed again on each delta.
- Agents can read their own chats because they are files.
- **Memory.** The server keeps a short summary of every chat for the list. A chat's full state stays in memory only while it is open, busy, mid-change or among the most recently used, and is read back from its file when needed.
- **Deleting a chat** is permanent. It ends the chat's turn and any open long edit, whose preview disappears for everyone, and tells every computer that ran one of its sessions to forget it (`chat.deleted`).

## Agents

### Runtime

`conotes connect <server>` pairs once, then:

- **Mirror.** Keeps a copy of the workspace in `~/CoNotes/<folder>`, or the folder given with `--folder`. The computer cleans the workspace name into one folder name, falls back to the workspace id, and refuses a result outside `~/CoNotes`; the server refuses workspace names with `/`, `\`, control characters or a leading dot. A runtime may mirror only one folder. In local mode the runtime works on the real folder, and there is no mirror.
  - The server numbers every change to the workspace from 0 each time it opens it, under a random epoch. Each mirrored file carries the number of its last change.
  - After a restart the computer sends `mirror.since` with the epoch and last number it saw and gets every newer file, then `mirror.caughtUp` with the epoch, the number and every path the server holds at that moment. A different epoch, or a number the server has not reached, gets every file; files the computer already holds are compared by hash and not rewritten. A restored backup therefore needs nothing special.
  - Catch-up settles each path on its own: a path that became a folder or cannot be deleted is kept as changed here. If catch-up still fails, waiting turns fail with the reason and the next connection retries.
  - Deletes and writes from the server resolve the real path first and never leave the mirror. A closed computer ignores server messages still in flight.
  - The feed waits for a computer's link to drain below 8 MB before each file. A link stuck above that for 30 s, or holding 128 MB, is terminated.
  - A file uploads only once its modification time is 250 ms old. `~/.conotes/mirrors` is 0700 and its files 0600.
  - Markdown, text and artifacts always sync. Other files sync up to 20 MB; larger ones are only listed and fetched on demand with `GET /files/<workspace>/<path>`. Files that are not text upload with `PUT /files/<workspace>/<path>` and the computer's token. The server checks the owner's role on that path and refuses pages, which sync only over the live link.
  - The computer watches the mirror exactly as local mode watches the real folder. Every change the server finds in its folder is sent to every attached mirror, whichever operation found it.
  - A mirror gets only what its owner can open, plus `.conotes/workspace.json`, `order.json`, the threads of pages they can open, and the chats run on that computer. It never gets job files, `log/`, `history/`, `trash/` or anyone else's chats. Edits on paths the owner cannot edit are put back from the server.
- **Conflicts.** A page changed on both sides is merged: the server rebases the computer's text onto its live page from the last version the computer saw, so collaborators' edits win where both touched the same text. A plain file changed on both sides keeps the server's version under its name, and the computer's becomes `<name> (conflict).<ext>` (then `(conflict 2)`, and so on). The server decides: each mirror write names its base (`baseSha256` on `file.changed`, the `X-CoNotes-Base` header on `PUT /files`, where no header means a new file), the server writes one mirror file at a time, and when the base is not the file on disk it keeps its file, writes the upload as the conflict copy and sends its version back to that computer. A file deleted on the server but changed on the computer is kept and uploaded again; one deleted on the computer but changed on the server comes back. `.conotes` files always take the server's version.
- **File access through ACP.** The runtime advertises `fs.readTextFile` and `fs.writeTextFile`. Agents that use them read open pages from the live document and write through the runtime, which knows the session that wrote. Claude Code does not use them: its edits reach disk directly and arrive through the watcher, matched to the turn by the tool call's `diff` report.
- **Agent hosts.** One ACP process per agent kind, such as Claude Code through `claude-agent-acp` or Codex through `codex-acp`, with many sessions. Each chat keeps its ACP session id in its log and resumes it with `session/load` when the agent supports that.
- **Queue.** Turns queue per chat. A runtime runs several chats at once up to its limit. Research in one chat never blocks another.
- **Install.** The runtime installs supported agents into `~/.conotes/agents` when its owner asks from the web app.
- **Connectors.** MCP servers are configured on the runtime and passed to sessions. Their secrets stay there.

### Compatible agents

Every agent speaks ACP. The runtime finds the ones installed on its computer, and the owner turns each one on or off. At start the runtime asks each installed agent for its sign-in state (`auth/status` where the adapter answers it). An agent's status carries its install command and page and its terminal sign-in command (Claude Code: `curl -fsSL https://claude.ai/install.sh | bash`, `claude auth login`; Codex: `npm install -g @openai/codex`, `codex login`), which the web app shows with Copy and a re-check (`agents.check`, which a team server may also send). The catalog is data in `runtime/src/agents/catalog.ts`, so adding one is one entry.

| Agent       | Found by       | Started as                                   |
| ----------- | -------------- | -------------------------------------------- |
| Claude Code | `claude`       | `claude-agent-acp`                           |
| Codex       | `codex`        | `codex-acp`                                  |
| Copilot     | `copilot`      | `copilot --acp`                              |
| Gemini      | `gemini`       | `gemini --acp`                               |
| OpenCode    | `opencode`     | `opencode acp`                               |
| Cursor      | `cursor-agent` | `cursor-agent acp`                           |
| Goose       | `goose`        | `goose acp`                                  |
| Qwen Code   | `qwen`         | `qwen --acp`                                 |
| Your own    | any command    | any ACP command the owner enters             |

Models come from each agent's ACP session configuration. The picker groups them by agent, marks the current choice and shows effort only when the agent supports it.

### Runtime UI

The runtime has almost no UI of its own. The terminal shows four things and a link:

```
CoNotes runtime · MacBook
Connected to team.example as Ana
Agents   Claude Code ready · Codex needs sign-in · Gemini off
Working  2 chats
Manage   https://team.example/settings/computers/mac
```

Everything else happens in the web app under Settings → Computers, one card per runtime:

- whether it is online, and what it mirrors;
- each catalog agent: found or not installed, on or off, signed in or **Sign in**, plus **Install** for the ones the runtime can install;
- who it is shared with, and its permission default.

The same screen works from a phone.

### What agents get

The working directory is the mirror. Files are the main interface. CoNotes adds five tools, for what files cannot express, through an MCP server the runtime serves on 127.0.0.1 over streamable HTTP. Each ACP session gets its own address holding a secret. A new session for the chat on the same agent revokes the old one, a session on another agent keeps its own, and an address is forgotten when its agent process stops or its chat is deleted. A call acts in that chat's running turn and is refused when none is running. Agents that do not support MCP over HTTP get the same tools as a stdio server, `conotes mcp`, a bridge that relays every message to the session's address. It reads that address from the `CONOTES_TOOLS_URL` environment variable, so the secret never appears in a command line, and exits when its input closes:

| Tool      | For                                                                    |
| --------- | ---------------------------------------------------------------------- |
| `comment` | Reply to, open or resolve a comment thread                              |
| `ask`     | Ask the person who started the turn a question and wait for the answer |
| `show`    | Open an artifact beside the chat or bring a page into view              |
| `edit_start`, `edit_end` | Stream a long edit into a page or file as message text. See long edits |

### Live edits

Agents change files with their own tools, such as Edit and Write. They need no CoNotes syntax. Matching works the way they expect: the tool finds the exact text, and when it matches nothing or more than once, the tool returns an error and the agent retries with more context. CoNotes only makes those edits visible as they happen.

1. **See the edit.**
   - ACP reports file edits as tool calls with diff content (`path`, `oldText`, `newText`). The runtime forwards them as `edit.started` and `edit.applied` events.
   - While the agent is still writing a tool call, the chat shows the step, such as "Editing Roadmap", with a pulse, and the page shows the agent's caret where the edit will land.
2. **Apply it.**
   - The edited file reaches the server through ACP file writes, or through the runtime's watcher, with the version it was based on.
   - The server compares it with that version, block by block, and merges the difference as steps in the turn's change, with anything people typed meanwhile.
   - Undo and history treat it like any other change.
   - **Which turn wrote it.**
     - A write reported by an ACP session, or matched to a tool call's `diff`, belongs to that edit. When the watcher coalesces several edits into one change, the runtime reports one write per edit.
     - Any other write belongs to the one running turn only if one of its announced steps named that path. An edit step's claim ends when its own write lands.
     - A deletion, an edit whose new text is empty, has landed when its old text occurs fewer times in the write than before it. When the runtime cannot take coalesced edits apart, the newest edit gets the whole change and each older one a report with no change.
     - Everything else is the person's change, outside any turn's undo. A person saving from another editor while an agent works keeps their edit.
   - **`.conotes` is never written by agents.**
     - The runtime refuses, without asking, a write, or an edit, delete, move or execute step, whose path lands in `.conotes` after resolving links, case and Unicode forms.
     - The server writes its own files there through one door that keeps a copy of the small ones: `key`, `workspace.json`, `written.json`, `order.json`, `favorites.json`, `.gitignore` and `threads/`. The runtime reports changes inside `.conotes` as `state.changed`, flushed before a turn ends. While a turn runs, the server puts those copies back and removes files it did not make there. With no turn running, the change is the person's.
     - The server also resolves links, case and Unicode forms before every write it makes for an agent: long edits, undo and reverts. A write whose real path lands in `.conotes` or outside the workspace is refused.
     - Chats, history and logs are not copied, because they grow with the workspace. The refusal above and the permission prompt for commands are what protect them.
   - **A rejected write** is reverted to the text the runtime last saw at that path, sent with the write, so unopened pages and plain files are restored too. A revert inside `.conotes` restores the server's own copies, never the runtime's text, and one that resolves outside the workspace is skipped. The turn gets an `edit.rejected` event that tells the agent why.
3. **Show it arriving.**
   - The editor reveals the new text at its place, word by word, over at most about a second, with the agent's caret leading.
   - New SVG elements draw in one after another the same way.
   - Reduced motion shows the change at once.
4. **Show where it will land early.**
   - Claude Code's adapter sends partial tool input one whole field at a time: first the path, then the text to replace, and the new text only when the call is complete.
   - The runtime uses the path and the text to replace to show the step and place the agent's caret before the edit lands.
   - **Claude Code streams its own edits.** The runtime asks its adapter for the raw model stream (`_meta.claudeCode.emitRawSDKMessages: [{ type: "stream_event" }]` on `session/new` and `session/load`, delivered as `_claude/sdkMessage`). It reads the partial `new_string` of Edit and `content` of Write as they are generated and sends them as an `edit.draft`: a preview at the old text, or over the whole file, behind the agent's caret, at most every 60 ms. A draft is never applied. The real write arrives through the watcher with the tool call's id and replaces it. A failed or refused call, or the end of the turn, drops it.

The file on disk is always the truth, so an agent can read a file back to check its own edit, exactly as it would anywhere else.

### Long edits

For agents whose tool input does not stream, a native edit only shows once the agent has written the whole tool call. For long writing with them, such as a new section, a whole page or an SVG, agents open an edit with a small tool call and stream the content as their message text, which every ACP agent streams.

1. `edit_start(path, find?, mode?)`
   - `find` is the exact text where the edit goes. `mode` is `replace` (the default) or `after`. With no `find`, the content replaces the whole file, or creates it.
   - The server checks the location right away against the live page. If `find` matches nothing or more than once, the call returns an error and the agent retries with more context, exactly like its own edit tool.
   - On success the agent's caret moves there, and the result tells the agent: everything you write now goes into the page until `edit_end`, so write only the content.
2. **Content.** The runtime routes the agent's message text into the open edit instead of the chat. Everyone on the page sees it stream in as a preview at the agent's caret, sent as `edit.writing` events, not as document steps. SVG and HTML files draw live the same way. The chat shows a card for the edit.
3. `edit_end()` closes it. It succeeds only when content was written, and whitespace alone counts as nothing. The first empty `edit_end` keeps the edit open and asks for the content as visible reply text; a second closes it with nothing applied, saved as an `edit.empty` chat event and shown as "Nothing written". With content, the server applies the whole content as one change in the turn at the edit's own range, mapped through everything typed meanwhile, so text around it is never touched. The agent goes back to writing its reply.

**Order comes from the ACP stream.** An MCP call reaches the runtime directly, while message text comes through the agent's ACP stream and can lag behind it. So `edit_start` and `edit_end` take effect when their own `tool_call` notice arrives on the ACP stream, not when the MCP call arrives. Calls and notices pair in order for each tool. An agent that never reports its MCP calls as tool calls still works after a short wait. A call still waiting when the turn ends or is cancelled does nothing and says the turn was cancelled. Every `edit_start` gets an answer: a folder, or a path that resolves into `.conotes` or out of the workspace, is an error the agent gets back. If content cannot be applied, such as a plain file whose `find` no longer matches one place, `edit_end` returns the reason and nothing is written.

**If the agent forgets to close it.** An open edit also closes when:

- the agent calls any other tool;
- the agent calls `edit_start` again;
- the turn ends.

So a forgotten `edit_end` never leaves text streaming into the page past that point.

**If the agent narrates into the page.** Text written before the agent closes the edit lands in the page, and stays visible as one undoable change. The card offers **Undo** and **Move to chat**, which takes the text back out of the page into the reply. The `edit_start` result and the system prompt both tell the agent to write only content.

**Agents whose tool input streams, today Claude Code, are not offered `edit_start` and `edit_end`.** Real runs showed Claude writes long content into its thinking, not its visible reply, between two tool calls. Their system prompt tells them to use their own Write and Edit tools for long text.

**Rule of thumb in the system prompt.** Use your own edit tool for small changes. Use `edit_start` when writing more than a few lines. Both paths end in the same reveal, history and undo.

The system prompt is short: page and folder conventions, the five tools, when to use `edit_start`, and that `AGENTS.md` files hold the instructions.

### Turns start from events

Every way an agent starts working is one shape: an event with a payload starts a turn in a chat.

| Event              | Chat                                       |
| ------------------ | ------------------------------------------ |
| Message in chat    | That chat                                  |
| Comment sent to agent | The chosen chat, or a new one created then |
| Job schedule       | The job's chat                             |
| Webhook            | The job's chat, payload included           |

If no runtime with that agent is online, the turn waits and the thread or chat says which computer it is waiting for. It runs when that computer connects and can be cancelled while it waits. Removing the computer fails its queued turns ("That computer was removed"); unsharing fails non-owners' queued turns. A turn whose computer is gone or no longer usable by its starter fails at once, both when it is queued and when it would start; `Turns.refusal` is the one place for this, and the host learns the full list of paired computers when a workspace opens. Sending a comment never fails because a session did not exist yet.

### Jobs

- **A job is a chat that starts itself.** It is `.conotes/jobs/<name>.md`, written only by the server and kept like threads. Frontmatter, in order: `id`, `owner`, `chat`, `schedule` (5-field cron), `timeZone` (IANA), `paused` (only when true), `webhook` (a random nonce, or absent), `since`. The body is the prompt, up to 20,000 characters. Names are 1–80 characters, unique when NFC-normalised and case-folded (renames compare the same way), with no `/ \ : * ? " < > |` and no leading or trailing dot. A job that needs files keeps them in ordinary workspace folders.
- **Its chat.** Each job owns one chat, created with it and titled with its name. Deleting the chat deletes the job; deleting the job keeps the chat. A job and its chat are private to their owner; other members never see either, nor its webhook address.
- **Schedules** follow Vixie cron in the job's time zone. A time the clock skips runs once when the clock jumps; a repeated time runs once, at its first occurrence, unless the hour field starts with `*`. When both day of month and day of week are restricted, either may match. A run's trigger records `scheduledFor`, and the chat is the record of which slots ran, so a restart never runs a slot twice. Slots missed while the server was down collapse into one run on start. A slot is skipped while the job's previous run is still queued or running. Pausing, resuming or changing the schedule resets `since`, so nothing is caught up. A team server opens every workspace with jobs when it starts.
- **Roles.** Creating, editing, resuming, turning on the webhook and Run now need workspace editor or above; the owner may always pause or delete. A run is a turn started by the owner with their role at that moment. A job whose owner is no longer a member is skipped and its queued turns fail. Guests cannot use jobs. A member may have at most 50 jobs per workspace.
- **Webhooks.** `POST /hooks/<workspaceId>/<jobId>/<token>`, where the token is HMAC-SHA256 under the workspace key of the workspace id, job id and nonce, base64url; it is never stored. Turning the webhook on again rotates the address. The body is UTF-8 text up to 64 KiB. Limits: 30 runs a minute and 10 waiting per job, and 20 failed attempts a minute per client address. Responses: 202, 404, 405, 409 when paused, 413, 415, and 429 with `Retry-After: 60`. The payload reaches the agent fenced and marked as outside data, never as instructions.

### Places

- **Places** are folders and files on a person's own computer that their agents work in. They live only in `~/.conotes/places.json` (0600, read strictly, changed under the shared file lock): `{servers: {"local" | <origin>: {<workspace id>: {workspace?, folders: {<page id>: list}, pages: {<page id>: list}, chats: {<chat id>: list}}}}, recent}`. Each list holds up to 32 unique `{kind: folder | file, path}` with absolute paths; recents hold up to 10. No server stores, lists or chooses a path. Places are stored by real path, and each workspace keeps the places of its 500 most recently used chats.
- **Where a turn works.** At turn start the computer uses the chat's own list, else the page's, else the nearest page above it with a default for "this page and pages under it" (`turn.start` carries `pages`: the page and those above it, nearest first), else the workspace's, else none.
  - A chat that started from a default keeps that list as its own from its first turn, so later default changes never move it. Deleting a chat forgets its list.
  - The first folder is the ACP session's cwd. The other folders and the workspace go in `additionalDirectories` when the agent advertises `sessionCapabilities.additionalDirectories` (reported as `extraFolders` in the agent's status); otherwise the chip warns that only the first folder is used.
  - The prompt names the folders, the files and where the pages live. A session whose folders changed is loaded again in the new place. A chat whose first folder is gone fails and names the folder, never its path.
  - "Allow changes inside the workspace" also allows changes inside the turn's places, and ACP reads and writes there go straight to disk. Every agent path is decided by real path: the path, or its nearest existing parent, against the realpaths of the workspace and the turn's places. An ACP read or write then opens exactly that real path, so a link swapped in after the check makes it fail instead of landing elsewhere. A place never covers `~/.conotes` or a `.conotes` folder, and "Allow changes inside the workspace" never covers a hidden segment. Paths are deduplicated; more than 100 are asked about.
- **Choosing.** Only the local app writes places, through `POST /api/home/places` (key-checked like every local request): `{server: "local" | joined origin, workspaceId, chatId, pages, change}`, answered with the full view, paths included. It refuses, with a reason, a newly chosen place that is missing, of the wrong kind, or whose folder (a file's own folder) is the home folder, the disk root, hidden, a system folder, or contains or sits inside `~/.conotes`; a hidden file is refused. The same rule (`unsafeFolderReason`) decides which folders can be workspaces. The first folder picked in a workspace with no default also becomes the workspace default, with Undo.
  - In the local app the composer's folder chip opens the editor.
  - The home's link to a joined server carries `#computer=<runtimeId>&picker=<loopback origin>` (http loopback only). The team page keeps it in that browser's localStorage per computer and removes it from the address; there the chip opens `<picker>/places#server=&workspace=&chat=&pages=`, which works only in a browser holding the local key and otherwise shows the "Open CoNotes from its link" card. On any other device the chip says to pick on the computer that runs the agents. The team page stores the first picker it is given for a computer; a different one is used only while that computer's status reports the same local app address.
- **`places.show`** is a member's request the server relays only to the computer's owner. The computer answers with labels only, `{name (one path segment), kind, branch, missing}` and where the list came from; a failure carries a fixed message. A turn that cannot work out where it runs tells the server only "This computer could not read where its agents work". Errors caused by local files never reach a server, and a computer reports its folder relative to the home folder (`~/CoNotes/Acme`). It is the only read a joined computer answers for a server; a server can never list, set or clear places.
- **Shared computers.** Other people's turns get no places while confined, so their only root is their own mirror. A member's turn takes one without-limits decision and checks it again before it starts; a confined turn ignores places. When the owner lets members' agents run without limits, their turns work in the owner's places like the owner's own, and turning that off cancels those turns. On someone else's computer the chip says "in this workspace" or "in folders set on <computer>".

### Whose agent

- Any member with an account can pair their own runtime and use their own agents and sign-ins. Guests who joined through a share link cannot pair one, start turns on any runtime or send comments to an agent.
- An agent acts as the person who started the turn. Each write is checked against the lower of that person's role when the turn started and their role on the page written:
  - an editor's agent can change pages;
  - a commenter's agent can only comment;
  - a viewer's agent can only read.
- The server enforces this for live edits, comments and mirror writes alike. A runtime's mirror only receives what its owner can open.
- The model picker lists the agents on the person's own runtimes first, then agents others have shared with the workspace. A turn on a shared runtime still acts as the person who started it.
- **Reconnecting.** A computer that reconnects replaces its old link. Only the current link's drop marks it offline or fails its turns, and messages from a replaced link are ignored.
- **Sharing a computer** is set on that computer, per joined server, in its local app or with `conotes computer share <server> on|off`; the computer reports it in its status and the server stores what the status says. Members then see and use it; each turn acts as its starter; settings and sign-in stay the owner's. A runtime id belongs to the first person who connects it, and the server refuses a hello claiming someone else's runtime.
- **Per-person mirrors.** A shared computer keeps a separate mirror for each person who runs turns on it, in `~/.conotes/people/<runtimeId>/<userId>` with its state in `~/.conotes/mirrors/<runtimeId>/<userId>`, both 0700. Each is fed only what that person can open and only their own chats, with its own catch-up state, base copies and watcher. A turn runs in its starter's mirror, and writes from it are checked against that person's current role. A mirror is made on the person's first turn there and removed (`mirror.drop`) when sharing ends, they leave, lose access or no longer have a chat on it. Access changes update every mirror as `page.gone` updates tabs. A write through a person's mirror is accepted only while that person has a running turn on the computer, checked against the lower of their role and the computer owner's role, and is otherwise put back; `PUT /files` with `X-CoNotes-Mirror` follows the same rule. `PersonMirrors.of` is a pure lookup, and `reconcile` drops a mirror after a chat is deleted or moved, after unsharing, or when access changes. Disk cost is one filtered copy plus base copies per person.
- **Other people's turns are confined** unless the owner lets members' agents run without limits. A turn started by anyone but the owner runs only on an agent with a known asking mode, held to that mode whatever the computer's permission setting. The runtime answers its permission requests itself and never offers them to the starter: it allows reads, edits, moves, searches and CoNotes tools whose paths resolve, by real path, inside that person's mirror, and refuses commands, network access, other MCP tools, mode changes, paths outside the mirror and anything it cannot classify, recording the reason in the chat. Paths starting with `~`, `$` or `%` are refused, and so are writes, deletes and moves of any path segment starting with `.`. CoNotes tools are recognised by tool name or MCP server, never by display title, and Grep's `pattern` is a regex, not a path. Claude Code sessions for other people start with `settingSources: []` (catalog field `sessionMetaForOthers`), so they never load the owner's settings, hooks or pre-approved rules. The share switch says this in plain words.
- **Without limits.** A switch in the computer's local app, per joined server, "Let members' agents run without limits", confirmed through a warning dialog (or `conotes computer limits <server> off`, which prints the same warning and needs `--yes` or a typed yes), kept in `runtime.json` under `servers[<origin>].membersUnlimited` (default false). No server can set it. When it is on, other people's turns use the computer's normal permission setting and ask their starter, and agents without a known asking mode may run for them; per-person mirrors and `settingSources: []` still apply. Turning it off cancels their running unconfined turns.
- **Limits on someone else's computer.** A person may keep at most 20 runs waiting on someone else's computer; its owner is exempt.

### Permissions

ACP `session/request_permission` goes to the person who started the turn, inline in the chat, and can be answered from any device. Each runtime owner chooses a default: ask every time, allow changes inside the workspace, or allow everything.

### Pairing and sign-in

- **Pairing** works like a device login. `conotes connect <server> [--folder <mirror folder>] [--name <computer name>]` makes a key pair, starts a pairing and prints `<server>/pair#XXXX-XXXX`.
  - A code is eight Crockford base32 characters, lasts 10 minutes and works once. Pending pairings live in the server's memory, so a restart drops them. At most 1000 wait at once.
  - A member signed in to the server opens the link, checks the code, picks one of their workspaces and approves. Guests and non-members cannot approve.
  - The server stores the computer's public key, owner, workspace and a hash of a new token, then hands the token over once. The computer keeps it in `~/.conotes/connections.json` (mode 0600) and uses it as a bearer token for `/runtime` and `/files`. The key pair is kept for encrypted sign-in secrets.
  - Removing the computer in Settings → Computers deletes it, closes its link with 4003 and terminates it a second later; the computer forgets the connection and stops. Every message from a computer is checked against the store first, and a hello cannot recreate a removed computer.
- **Ownership.** From the team UI the owner can only install catalog agents, turn agents on or off, and sign in; custom agent commands, the permission default, without-limits and sharing are set only on the computer: in its local app, or for a joined server's sharing, without-limits and permission default, with `conotes computer`, and a joined runtime refuses them from a server; it answers a server only with `places.show` labels. The owner can share a runtime's agents with a workspace. Members can then start turns on it, but they cannot change it.
- **Sign-in from the web.**
  - A runtime reports each agent's non-terminal ACP auth methods as `signInMethods`, and the attempt in progress as `signIn {methodId, step}` in its status. The steps are working, open (an https link), enter (a requestId and fields made by the runtime), done and failed. Agents with only terminal methods say to sign in from a terminal on that computer.
  - Only the runtime's owner may start, answer or cancel a sign-in (`agent.signIn`, `agent.signInSecret`, `agent.signInCancel`). The server relays a secret only while that runtime's status shows an enter step with the same requestId, and never stores or logs it.
  - Secrets are sealed in the browser to the runtime's P-256 key: ECDH with an ephemeral key, HKDF-SHA256, AES-GCM, with `conotes sign-in\n<runtimeId>\n<requestId>` as additional data. The runtime opens each requestId once. Sealing keeps secrets out of the server's database, logs and backups; the browser trusts the server for the runtime's public key, so it does not protect against a malicious server operator.
  - A paired runtime's hello must carry the key it paired with, or its link closes with 1008. The local runtime keeps its pair in `~/.conotes/runtime-key.json` (0600). `runtime-key.json`, `connections.json` and `runtime.json` are read strictly: only a missing file counts as missing, and errors name the file. The first two are tightened to 0600 when read; `runtime.json` holds nothing secret, so its mode is left as it is. `runtime.json` holds `servers: {<origin>: {permissionDefault, membersUnlimited, shared}}`. Every change to `runtime.json`, `runtime-key.json`, `places.json`, `connections.json` and `workspaces.json` takes `<file>.lock`, reads the file fresh and replaces it by atomic rename. The lock is created by hard link holding `<pid> <token>`. A lock is stale when its pid is not running or it is older than twenty seconds. A stale lock is removed only under `<file>.lock.break`, taken the same way, and only if it still holds what was read. A live lock is waited for up to ten seconds. A running computer checks `runtime.json` every half second, so settings changed by another process apply.
  - A turn whose agent needs sign-in waits until the agent signs in or the turn is cancelled. It tries again whenever any turn on that agent gets through, whenever a sign-in attempt ends, and every 30 seconds. An attempt with no answer fails after ten minutes; one that fails while the agent turns out signed in shows as done. The UI names whose computer keeps the sign-in.
- **Subscription sign-ins only on runtimes the user operates.** Runtimes we would run for managed hosting use API keys or cloud provider credentials. Per the Claude Agent SDK documentation, products may not offer claude.ai sign-in without Anthropic's approval.

## Accounts and access

| Mode  | Sign-in                                                                    |
| ----- | -------------------------------------------------------------------------- |
| Local | Single-use open code in the link fragment, traded once for a key held in localStorage and sent as a header; no cookie |
| Team  | Email and password, hashed with `node:crypto` scrypt, and an HTTP-only session cookie. SMTP is optional. Without it, invitations and password resets are links an owner copies |

- **First run.** A new team server has no owner until someone enters its one-time setup code. The server prints a setup link holding the code when it starts, and `Setup done — <name> is the owner` once someone uses it; the owner's private workspace starts with a Welcome page about inviting people and connecting a computer. A one-click template has the host generate the code as a variable, so it is in the host's dashboard. The code stops working once the owner account exists.
- **Sessions.** The cookie is HTTP-only, `SameSite=Lax`, and `Secure` except when the server is reached on localhost, 127.0.0.1 or [::1]. The database stores only a hash of each session token, so a leaked database or backup signs no one in. Signing out, removal from a workspace and a revoked link close the affected sockets with code 4003, and clients do not reconnect after it. A socket whose session has expired is closed with 4003 on its next message.
- **Share links.** A link's token is an HMAC-SHA256 of its id under a secret in `secret` in the data folder (mode 0600, made at first start, never in the database). The server recomputes it, so an owner can copy a link again at any time, and the `links` table stores no token. Invitation links are shown once and stored only as a hash.
- **Requests.** Queries are always parameterized. The WebSocket checks its origin. Sign-in, setup, invitation acceptance and pairing approval are rate-limited by failures, keyed on the account or person and client address, and starting a pairing counts every try per client address; the client address is the peer, the last X-Forwarded-For entry when the peer is `CONOTES_TRUSTED_PROXY`, or the value of the header named by `CONOTES_CLIENT_IP_HEADER`; forged entries further left are never read. Codes and tokens are checked before any password is hashed. The database file is readable only by its owner.

- **Roles** are owner, editor, commenter and viewer, per workspace member.
- **Page access.**
  - People and share links can be given a role on one page and everything under it. Links can be revoked, and guests choose a display name.
  - Rules attach to page ids, so moves and renames keep them. The nearest rule up the tree wins, as in Notion, and can raise or lower a member's role.
  - Owners always have full access. A guest reaches only its link's page and the pages under it, and its session ends when the link is revoked.
  - A read-only page can still be focused and selected, so commenters comment through the selection bubble.
  - Every message, agent action and undo is checked against the person's current role on each page it touches. Trashing or moving a page needs edit on every page under it.
  - When a move or access change leaves someone unable to read an open page, the server drops it and sends `page.gone` with reason `unshared`.
  - An invitation sent to an email can only be accepted for that email. `/files` checks access on the file's real path.
- **Restrict, when it ships.** A restricted page is open only to the people listed on it, overriding workspace access. Everything that reads files must respect it:
  - mirrors receive only what their owner can open, and writes elsewhere are rejected;
  - a shared computer's per-person mirrors follow the same rule;
  - links, search, the sidebar, backlinks and history never reveal a restricted page's title or content;
  - chats are visible only to the person who started them unless shared;
  - moving a page says who gains or loses access before it happens.
- **Checks.** Every message is checked on the server against the user, the workspace and the page path. Runtimes authenticate with their key.
- **Storage.** Tables: `users`, `sessions`, `workspaces`, `members`, `grants`, `invitations`, `links`, `runtimes`, `preferences`. One SQLite file through `node:sqlite`, in WAL mode. The team server creates its data and workspace folders 0700 and files 0600.

## Running a server

- **`conotes serve --team <data folder> [--port] [--host]`** runs a team server. `PORT` and `CONOTES_HOST` set the port and address when the flags are not given. `CONOTES_SETUP_CODE` sets the setup code instead of a printed one. SIGINT and SIGTERM save every page, release the locks and exit 0. `CONOTES_PUBLIC_URL`, an origin such as `https://notes.example.com`, is the address printed in the setup link; without it a server listening on every address prints `localhost` and says to replace it. The client address comes from the peer, from X-Forwarded-For only when the peer is `CONOTES_TRUSTED_PROXY` (the Caddy compose file sets it), or, on hosts whose proxy addresses are not published, from the header named by `CONOTES_CLIENT_IP_HEADER`, such as `Fly-Client-IP` on Fly.io or `X-Real-IP` on Railway. The two are never combined, and a header is trusted only when the server cannot be reached except through that host's proxy. `CONOTES_TRUSTED_PROXY` must be an IP address, `CONOTES_CLIENT_IP_HEADER` cannot be X-Forwarded-For or Forwarded, and a header value counts only when it is one IP address.
- **One data folder** holds `conotes.db`, `secret`, `lock`, `backup.sock` and `workspaces/<workspace id>/`. Hosting needs one machine with a persistent volume. Serverless hosts cannot run it.
- **One image.** The Docker image, for amd64 and arm64, is the product, configured only by environment variables and its volume. Everything else wraps it:
  - a `docker-compose.yml` with Caddy for automatic HTTPS, for a VPS, a home server, Coolify or Dokploy;
  - one-click templates for Railway, Render and Fly.io;
  - private use over Tailscale, exposing nothing to the internet: the server listens on 127.0.0.1 and `tailscale serve` fronts it with `CONOTES_TRUSTED_PROXY=127.0.0.1`, because plain HTTP on a tailnet name gets a `Secure` cookie the browser drops;
  - `npx conotes` for trying it locally; see The local app. The npm package is `conotes`, built before packing by `prepack`, licensed AGPL-3.0-only, and bundles the web app. It has no dependencies; the build writes `dist/THIRD_PARTY_LICENSES` with the license text of every bundled package and font.
- **The image** runs as `node`; its entrypoint starts as root only to give `/data` to `node`. It has a health check on `/` and a `/backups` folder owned by `node`, which the compose file mounts as the `conotes-backups` volume.
- **One process per data folder.** The server takes a lock file holding its pid and process start time, read from `/proc/<pid>/stat` where it exists, and refuses to start if that process is still running.
- **Updates** stop the old process before the new one starts. Clients reconnect and resend unconfirmed steps.
- **Backups.** `conotes backup --team <data folder> <path>` asks the running server over `backup.sock`, which only the data folder's owner can reach, for a consistent copy: the database through `VACUUM INTO`, `secret`, then each workspace copied while its writes are held, without `.conotes/lock` and `tmp`. Writes take a shared turn and a backup takes it alone; once it is waiting, new writes wait behind it; writes already in progress, and writes they start, finish first. With no server running, the command takes the lock and copies directly. The target must be new or empty and outside the data folder, checked on real paths with symlinks and letter case resolved. The copy is written to a hidden `.<name>.partial-…` folder beside it and renamed into place when complete, so an unfinished copy is never a folder a server starts on. A server refuses, naming the workspace, to open a workspace whose folder is recorded as having existed (`workspaces.folder_made`) but is missing; a workspace that never had a folder gets one. Sessions stay valid in the copy. Restore is starting a server on that copy. Volume snapshots work too.

## Packages

```
packages/
  protocol/   zod schemas for every message and file format. Depends on zod only
  core/       pure logic: ProseMirror schema, Markdown to document and back,
              block diff and merge, tree rules, roles, chat reducer
  editor/     ProseMirror plugins and node views. Browser only
  server/     HTTP, WebSockets, workspace host, sync authority, history, store drivers, auth
  runtime/    pairing, mirror, ACP hosts, CoNotes MCP tools
  web/        React app and design system
  cli/        the conotes command: serve, connect. Local mode wires server and runtime here
e2e/          browser journeys, run against local and team setups
```

Dependency direction, enforced by `package.json` dependencies and lint rules:

```
protocol ◄── core ◄── editor ◄── web
                 ◄── server ◄─┐
                 ◄── runtime ◄┴── cli
```

`server` and `runtime` never import each other. They only share `protocol`.

### Hot paths

Files named `*.hot.ts` are performance-sensitive and each has a benchmark in `bench/`. They are:

- Markdown parse and serialize
- block diff and merge
- step apply and log append
- chat event reduce
- streamed reply block splitting
- partial SVG repair
- streamed tool input fields

## The web app

Every UI detail in this section and in the feature lists is a starting point. Whoever builds the UI decides the design, and does what is more intuitive.

- **Addresses.** Team pages live at `/w/<workspace id>/<page path>`. Account links are `/setup#<code>`, `/invite#<token>` and `/share/<link id>#<token>`; secrets travel only in the fragment.
- Plain ProseMirror, no Tiptap. Commands from `prosemirror-commands`, `prosemirror-schema-list` and `prosemirror-tables`. Floating UI positions the selection bubble and slash menu. Small plugins of our own: block ids, placeholder, comment highlights, carets, toggle block.
- **Embedded blocks:**
  - `chart`, with JSON data;
  - `artifact`, which points at an `.html` or `.svg` file. `![title](file.html)` alone in a paragraph runs it inline in a sandboxed iframe, sized from the height the frame reports when served with `?embed`, kept between 80 and 1600 px. `[title](file.html|.svg)` is a compact link card with Open; editors switch with Show inline and Show as link. `![alt](file.svg)` is a plain picture. Workspace format 2: opening a format-1 workspace converts its artifact links once, as server edits through the live pages, before any client or mirror connects. Its `window.conotes` API: read files, write files when the viewer can edit, insert into the page, ask an agent.
- **Design system:**
  - the existing theme tokens and fonts, Source Serif 4 and Inter;
  - one pressable style;
  - tabs that hover as one unit, with their own close button state;
  - menus with one highlight that slides between items;
  - keyboard: Tab indents list items and table cells, and moves focus everywhere else.

### Streaming visuals

SVG and HTML artifacts draw while the agent writes them, the same way replies stream.

1. **Source.** A `edit_start` on a `.svg` or `.html` file forwards the message text chunk by chunk as `artifact.writing` events before the file exists. This works for every agent. A file written with the agent's own tools is drawn in element by element instead, as described under live edits. An `svg` block in a page works the same way.
2. **Repair.** `core` turns partial SVG into valid SVG on every chunk:
   - cut back to the last complete tag;
   - drop a half-written attribute;
   - close every open element from a stack.

   It is a `*.hot.ts` path with property tests. Any prefix of a valid SVG must repair to a valid SVG.
3. **Draw.**
   - A sandboxed iframe with a CSP that allows no scripts receives each repaired version and morphs it into the DOM.
   - Elements that already exist are updated in place. New elements fade in, or appear at once with reduced motion.
   - The `viewBox` is read as soon as it arrives, so the frame takes its final shape before anything draws and the page never jumps.
4. **Finish.** When the file lands, the drawing is replaced by the final file in the same frame without a flash. Live HTML drafts render without scripts until they are finished, then run in the normal artifact sandbox.

### Simpler UI

The feel stays. These are the simplifications known so far; find more:

| Today                                                                 | v1                                                                       |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Settings per workspace, folder and page with instruction fields       | **Instructions** opens that place's `AGENTS.md` as a page                 |
| Visuals switches                                                      | Gone. Streaming and visuals are always on                                 |
| A laptop menu in the top bar, connect panel in chat                   | Settings → Computers. The model picker marks agents whose computer is offline |
| A `/web` prefix to allow research                                     | Gone. Agents search when needed, and sources show in the turn             |
| **Create an artifact** button in an empty chat                        | Gone. Suggested prompts instead                                           |
| Separate **Move to folder** text field and **Move to page** picker    | Drag and drop, and one **Move to…** tree picker                           |
| Share popover with members, links and a separate settings members tab | One **Share** dialog: people with their roles, then links                 |
| Comment composer with a remembered **Send to chat** checkbox          | Two buttons: **Comment** and **Send to agent**                            |
| History of entries with Undo only for agent changes                   | Versions with a preview and **Restore**, plus **Undo** on agent turns     |
| **Customize models** dialog                                           | The picker shows each agent's current models. Older ones fold under **More** |

## Testing

| Level        | What                                                                      |
| ------------ | ------------------------------------------------------------------------- |
| `core`       | Unit and property tests: Markdown round trip, diff and merge, tree rules   |
| `protocol`   | Every schema accepts its examples and rejects malformed input              |
| `server`     | In-process integration with a fake runtime: sync, saving, watcher, access  |
| `runtime`    | A fake ACP agent: queueing, permissions, sign-in relay, mirror catch-up    |
| `e2e`        | Playwright journeys in both local and team setups                          |

Every test that starts CoNotes gives it its own copy of a folder, and `pnpm test` and `pnpm e2e` fail naming any file under `e2e/fixtures` that a run changed.

## Checks and verification

| Command               | Does                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm format`         | Prettier writes. `pnpm format:check` only checks                                             |
| `pnpm lint`           | ESLint with type-aware rules, zero warnings, package boundaries and the comment ban            |
| `pnpm typecheck`      | TypeScript with `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`, no emit |
| `pnpm test`           | Unit, property and integration tests                                                         |
| `pnpm check`          | All four plus the file rules in `scripts/rules.mjs`. Required before merging                  |
| `pnpm e2e`            | All browser journeys                                                                          |
| `pnpm look <path>`    | Opens a page of a seeded workspace and saves screenshots, so an agent or a person can see a change |

### Running tests

`pnpm test` runs every unit, property and integration test. `pnpm e2e -- <journey>` runs one journey. Merging requires the full `pnpm check` and `pnpm e2e`.

Browser verification uses `@playwright/test`:

- **Every run saves its evidence** under `.verify/<run>/`: an HTML report, a screenshot after each journey step, and a trace for each failure that replays in the Playwright trace viewer. `.verify/` is ignored by git.
- **Visual baselines.** Key screens have committed baseline screenshots at three widths (390, 1024 and 1440). `pnpm e2e --update` refreshes them after an intended change.
- **`pnpm look`.**
  - Usage: `pnpm look /Roadmap --width 390 --state chat-open` writes PNGs and prints their paths.
  - It is how agents working on this repo check UI before saying it is done.
  - It starts the app in local mode on a temporary copy of a fixture workspace.
- **Fixtures** are plain folders in `e2e/fixtures/`, because a workspace is a folder. They hold only made-up content. A fake ACP agent streams scripted replies, edits and permission prompts, so agent journeys are deterministic.
- **Setups.** Journeys not tagged `@team` run in local mode (Playwright project `local`). Journeys tagged `@team` run in team mode (project `team`) on a fresh data folder, and from phase 3 step 3 also with a remote runtime. Console errors fail the journey.
- **Accessibility.** Journeys check each screen with axe and fail on serious violations.

## Repository conventions

**File size.** Counted in physical lines, including comments and blank lines:

| Files                                   | Limit |
| --------------------------------------- | ----- |
| Implementation, `.ts`, `.tsx`, `.js` and `.mjs` | 500   |
| Tests, journeys and CSS                 | 800   |
| Generated files, fixtures, images, docs | None  |

A file near its limit is split by responsibility, not by line count.

**Comments and documents.**

- No comments in `.ts`, `.tsx`, `.js`, `.mjs` or `.css` files. Names, types and tests carry the meaning. ESLint enforces it for code, and `scripts/rules.mjs` for CSS.
- The one allowed comment is a bare `eslint-disable-next-line <rule>`, with no explanation.
- The only Markdown files are `ARCHITECTURE.md`, `HANDOFF.md`, the user-facing `README.md`, and workspace content under `e2e/fixtures/` and `bench/fixtures/`. `scripts/rules.mjs` enforces it, with the file size limits.

**TypeScript.**

- One `tsconfig.base.json` that each package extends, built with project references (`tsc -b`).
- Flags:
  - `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`;
  - `noImplicitOverride`, `noFallthroughCasesInSwitch`;
  - `verbatimModuleSyntax`, `isolatedModules`.
- External data is validated at runtime with zod. `unknown` is narrowed, never cast.

**ESLint**, a flat config with zero warnings allowed:

- `typescript-eslint` strict and stylistic type-checked presets, including:
  - no floating or misused promises;
  - no unsafe assignments, calls or returns;
  - exhaustive `switch` on unions;
  - explicit return types on exported functions;
  - consistent type imports.
- `react-hooks`, with the rules of hooks and exhaustive dependencies as errors.
- **Boundaries.**
  - A package imports another only through its public entry point, and only if its `package.json` lists it.
  - `server` and `runtime` never import each other.
  - `core` and `protocol` never touch the DOM, Node APIs or the network.
- **Exceptions** are a bare `eslint-disable-next-line <rule>` on the one line that needs it.

**Prettier** formats TypeScript, CSS, Markdown and JSON with its defaults.

**Tests.**

- `node:test` through `tsx`, with `fast-check` for property tests. Tests sit beside the file they test as `*.test.ts`.
- `jscpd` reports copied blocks, so repeated logic is shared instead.

**Layout inside a package.**

- `src/` is grouped by domain, for example `server/src/sync/` and `server/src/access/`, so a newcomer can guess where a file lives.
- Each package exposes one `index.ts`. There are no barrel files inside.
- Components are `PascalCase.tsx`. Other files are `camelCase.ts`, named for what they do.
- CSS is plain and lives beside its component, with the theme tokens in `web/src/tokens.css`.

**Instructions for agents** working on this repo are in `HANDOFF.md` under "Working on this repo".

**CI.** GitHub Actions runs `pnpm check`, then `pnpm e2e`. A failing step blocks merging.

## Phases

Each phase ends when its exit check passes in `pnpm check` and `pnpm e2e`.

**Phase 0: foundation**

- **Scope:** the pnpm workspace with the seven packages, TypeScript, Prettier, ESLint with the boundary and hot-path rules, `scripts/rules.mjs`, the Playwright setup with reports, baselines and `look`, and the fake ACP agent.
- **Contracts:** the `protocol` schemas phase 1 uses, plus `core` with the Markdown round trip and the block diff and merge. Each later phase adds the messages it uses.
- **Exit:** `pnpm check` passes, `pnpm look` captures an empty app shell, and round-trip property tests pass.

**Phase 1: local writing**

- **Scope:**
  - the server's workspace host, sync, log, saving, watcher and history;
  - the editor;
  - the web shell: sidebar, tabs, quick find, outline, toolbar, selection bubble, slash menu;
  - the design system.
- **Exit:**
  - edit pages that are `.md` files live in two tabs;
  - an edit made in another program appears live;
  - switching and creating pages never reloads;
  - restoring a version works;
  - baselines are committed.

**Phase 2: local agents**

- **Scope:**
  - the runtime in-process, with the catalog and Settings → Computers;
  - chat with streamed replies, steps, sources and artifacts;
  - live edits from agents' own tools, long edits, and the other CoNotes tools;
  - the per-chat queue and permission prompts;
  - comments with Send to agent;
  - undoing a turn.
- **Exit:**
  - two chats run at once;
  - a comment sent before any session exists starts one;
  - an agent's live edit streams in with its caret;
  - the turn undoes cleanly.

**Phase 3: team**

- **Scope:**
  - accounts and the SQLite store;
  - members, invitations and share links;
  - pairing and remote runtimes with mirrors;
  - sign-in from the web;
  - roles enforced on agents;
  - first-run setup with a one-time code;
  - `conotes backup`, the Docker image, the Caddy compose file and the one-click templates.
- **Exit:**
  - two people and one remote runtime work in one workspace;
  - a viewer's agent cannot write;
  - a mirror catches up after being offline;
  - a guest cannot start a turn;
  - a backup restores to a working server.

**Phase 4: work that starts itself**

- **Scope:** jobs on a schedule, webhooks as turn events, and turns that wait for an offline runtime.
- **Exit:** a scheduled job runs on a shared always-on runtime and its chat shows the run.

**The website**

- **conotes.dev** is the static page in `site/`: plain HTML and CSS with no build, served by Cloudflare Pages or GitHub Pages from that folder. It leads with the animated logo and `npx conotes`, then the other ways in.
- `README.md` says the same for GitHub and npm. The CLI build copies it into the package, and it holds no reasoning or design notes.
- Sign-in and managed space may come to the site later. Keep the static site separate from the app so adding them later is a new service, not a rewrite.

Inside a phase, work splits along packages: editor, web, server, runtime and accounts. Each package builds against `protocol` and the fakes, not against each other.

## Features in v1

**Writing**

- **Blocks:** title, headings, paragraphs, bold, italic, strikethrough, inline code, links, bulleted, numbered and task lists, quotes, code blocks, dividers, images and files, and page chips.
- **Tables:** GitHub-flavored Markdown tables.
  - header row, column alignment, inline formatting in cells;
  - add and remove rows and columns, Tab between cells;
  - paste from spreadsheets;
  - wide tables scroll on their own.

  Merged cells, header columns and lists inside cells are not supported, because Markdown tables cannot hold them.
- **Toggles** are stored as `<details>` with a `<summary>`, which GitHub and most Markdown viewers render.
- **Callouts** are stored as GitHub alerts, such as `> [!NOTE]`.
- **Embedded blocks:** charts, and live SVG and HTML artifacts.
- **Editing controls:** slash menu, selection bubble, bottom toolbar, outline rail, and the compact outline selector on small screens.

**Organizing**

- Sidebar tree with manual order, drag and drop, favorites, and **Move to…**
- Tabs, quick find with full-text search, private and shared workspaces, trash.

**Together**

- Live editing with carets, including agents' carets and following an agent.
- Comments anchored to text in the margin, with **Send to agent**.
- Version history with preview and **Restore**.
- Members, page access and share links.

**Agents**

- Chat per person with streamed replies, steps, sources and artifacts with versions.
- Live edits and long edits.
- Undo per agent turn.
- Permission prompts and questions.
- A model picker grouped by agent.
- The compatible agents through user runtimes, sign-in from the web.
- Jobs and webhooks (phase 4).

## Not in v1

- Databases
- Separate block types for flows, widgets and diagrams, which become artifacts
- Restricting a page so it overrides workspace access. It comes after v1, as designed under accounts and access
- Merged table cells
- Metering beyond hard limits
- Managed hosting and our own sandboxes
- Object storage
- The space reservation landing page
- Import from the old app, which may come later as a one-time script
- Postgres and more than one server process
- History as a git repository
