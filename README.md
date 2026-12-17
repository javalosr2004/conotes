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

Docker Compose runs the image `ghcr.io/javalosr2004/conotes` behind Caddy, which gets the HTTPS certificate. Only the compose file is needed:

```sh
curl -O https://raw.githubusercontent.com/javalosr2004/conotes/main/docker-compose.yml
CONOTES_DOMAIN=notes.example.com docker compose up -d
```

Set `CONOTES_VERSION` to pin a release, such as `0.1.0`; it defaults to `latest`. Without Compose, `docker run -d -p 4747:4747 -v conotes-data:/data -e CONOTES_SETUP_CODE=<code> ghcr.io/javalosr2004/conotes` runs it on port 4747, and you open `/setup#<code>`.

A new server prints a one-time setup link in its logs. Open it to make the owner account.

- **Tailscale:** run `tailscale serve --bg 4747`, then `CONOTES_TRUSTED_PROXY=127.0.0.1 npx conotes serve --team ~/team-data`. Only your own devices can reach it, over HTTPS.
- **Render:** [deploy it in one click](https://render.com/deploy?repo=https://github.com/javalosr2004/conotes). Render makes the setup code; it is `CONOTES_SETUP_CODE` under Environment, and you open `/setup#<code>` with it. Render does not pass on each visitor's address, so all visitors share one limit of 10 failed sign-in attempts a minute; someone guessing passwords can make others wait up to a minute.
- **Fly.io:** from a clone, run `fly launch --copy-config --no-deploy`, `fly secrets set CONOTES_SETUP_CODE=<code>` and `fly deploy`, then open `/setup#<code>`.
- **Railway:** deploy the repository, add a volume at `/data`, and set `CONOTES_SETUP_CODE`, `CONOTES_CLIENT_IP_HEADER=X-Real-IP` and `CONOTES_PUBLIC_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}`.
- **Backups:** `conotes backup --team <data folder> <backup folder>` copies a server's data while it runs. To restore, start a server on the copy.

## License

CoNotes is free software under the [GNU Affero General Public License v3.0](LICENSE).
