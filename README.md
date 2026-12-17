# CoNotes

**You and your agent, on the same page.**

CoNotes is a writing app where you and your coding agents work on the same pages live. Pages are plain Markdown files in a folder on your computer, so you can open them in any editor and keep them in git.

```sh
npx conotes
```

It needs Node 22.13 or later, and opens CoNotes in your browser. From there you can make a workspace, open a folder of notes, or join a team server.

## What it does

- **Live writing with agents.** Your agent edits the page with you, with its own caret, and every turn can be undone. CoNotes finds the agents already on your computer: Claude Code, Codex, Gemini, Copilot, Cursor, OpenCode, Goose and Qwen Code.
- **Plain files.** Each page is a Markdown file. Tables, toggles, callouts, charts and inline artifacts are stored in Markdown that GitHub and other viewers read.
- **Teams.** Comments you can send to an agent, version history, members, share links, and scheduled jobs and webhooks that start turns. Each person's agents run on their own computer.

## Other ways in

Open a folder of Markdown you already have, just for you:

```sh
npx conotes serve ~/notes
```

Pair a computer without a browser with a team server, so your agents work in its workspaces:

```sh
npx conotes connect notes.example.com
```

`npx conotes --help` lists every command.

## Host a team server

In a clone of this repository, Docker Compose runs CoNotes behind Caddy, which gets the HTTPS certificate:

```sh
CONOTES_DOMAIN=notes.example.com docker compose up -d
```

A new server prints a one-time setup link in its logs. Open it to make the owner account.

- **Tailscale:** run `npx conotes serve --team ~/team-data` with `CONOTES_TRUSTED_PROXY=127.0.0.1`, then `tailscale serve --bg 4747` to serve it over HTTPS to your tailnet only.
- **Render, Fly.io and Railway:** this repository has `render.yaml`, `fly.toml` and `railway.json`.
- **Backups:** `conotes backup --team <data folder> <backup folder>` copies a server's data while it runs. To restore, start a server on the copy.

## License

CoNotes is free software under the [GNU Affero General Public License v3.0](LICENSE).
