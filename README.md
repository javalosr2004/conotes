# CoNotes

**You and your agent, on the same page.**

CoNotes is a writing app where you and your coding agents work on the same pages live. Pages are plain Markdown files in a folder on your computer, so you can open them in any editor and keep them in git.

```sh
npx conotes
```

It needs Node 24.22 or later, and opens CoNotes in your browser. From there you can make a workspace, open a folder of notes, or join a team server.

## What it does

- **Live writing with agents.** Your agent edits the page with you, with its own caret, and every turn can be undone. CoNotes finds the agents already on your computer: Claude Code, Codex, Gemini, Copilot, Cursor, OpenCode, Goose, Qwen Code, omp, Pi, Hermes, Kiro and about 20 more. Any other agent that speaks ACP can be added by its command.
- **Plain files.** Each page is a Markdown file. Tables, toggles, callouts, charts and inline artifacts are stored in Markdown that GitHub and other viewers read.
- **Teams.** Comments you can send to an agent, version history, members, share links, and scheduled jobs and webhooks that start turns. Each person's agents run on their own computer.

## Agent instructions

Choose **Add agent instructions** in the workspace menu to write what every agent should follow, such as your spelling or where notes go. They are saved in `CONOTES.md` at the top of the workspace. A `CONOTES.md` in a folder applies to the pages in that folder, and the one closest to a page wins. Ask an agent to remember something and it adds it there.

CoNotes 0.2.2 to 0.2.4 read `AGENTS.md` instead. Rename yours to `CONOTES.md` to keep using it.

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

One server holds the team's pages. Each person's agents still run on their own computer. Every option below starts with a one-time setup link; open it to make the owner account.

### Docker

You need a server with Docker, a domain whose DNS points at it, and ports 80 and 443 open. Compose runs the image `ghcr.io/javalosr2004/conotes` behind Caddy, which gets the HTTPS certificate. Put your domain in place of `notes.example.com`:

```sh
mkdir conotes && cd conotes
curl -LO https://conotes.dev/docker-compose.yml
echo CONOTES_DOMAIN=notes.example.com > .env
docker compose up --wait
```

Then print the setup link and open it:

```sh
docker compose logs conotes | grep setup
```

Set `CONOTES_VERSION` in `.env` to pin a release, such as `0.1.0`; it defaults to `latest`. Without Compose, `docker run -d -p 4747:4747 -v conotes-data:/data -e CONOTES_SETUP_CODE=<code> ghcr.io/javalosr2004/conotes` runs it on port 4747, and you open `/setup#<code>`.

### Tailscale

You need Tailscale on the computer, with MagicDNS and HTTPS turned on in the DNS page of the admin console, and Node 24.22 or later. Only your own tailnet can reach it.

```sh
tailscale serve --bg 4747
CONOTES_TRUSTED_PROXY=127.0.0.1 npx conotes serve --team ~/team-data
```

Open the setup link it prints, on that computer. Your team opens the address `tailscale serve` printed, `https://<machine>.<tailnet>.ts.net`.

### Render

You need a Render account on a paid plan, since the data lives on a disk. [Deploy it in one click](https://render.com/deploy?repo=https://github.com/javalosr2004/conotes) and approve the service. When it is live, open the service, choose Environment, copy `CONOTES_SETUP_CODE`, and open `https://<service>.onrender.com/setup#<code>`. Render does not pass on each visitor's address, so all visitors share one limit of 10 failed sign-in attempts a minute.

### Fly.io

You need a Fly.io account. Install flyctl with `curl -L https://fly.io/install.sh | sh` and sign in with `fly auth login`. Then, in one terminal:

```sh
mkdir conotes && cd conotes
curl -LO https://conotes.dev/fly.toml
fly launch --copy-config --no-deploy --image ghcr.io/javalosr2004/conotes
CODE=$(openssl rand -hex 16)
fly secrets set CONOTES_SETUP_CODE=$CODE
fly deploy
fly apps open "/setup#$CODE"
```

### Railway

You need a Railway account. Install the CLI with `bash <(curl -fsSL railway.com/install.sh)` and sign in with `railway login`. Then, in one terminal:

```sh
mkdir conotes && cd conotes
railway init --name conotes
railway add --image ghcr.io/javalosr2004/conotes
railway volume add --mount-path /data
CODE=$(openssl rand -hex 16)
railway variable set CONOTES_SETUP_CODE=$CODE CONOTES_CLIENT_IP_HEADER=X-Real-IP PORT=4747
railway domain --port 4747
echo $CODE
```

Open `https://<the domain it printed>/setup#<code>`.

### Join with your computer

Run `npx conotes`, choose **Join a team server** and paste the server's address. The page that opens lists every workspace you can open there, all ticked; each one you keep is copied to its own folder and stays in sync. Choose **Connect more workspaces** in a connected workspace's menu to add others later.

When you join, you choose where your agents work:

- **Only on this computer** is the default. You use your agents in the CoNotes app on your computer. The server gets pages and comments, never your chats, and can't start an agent.
- **Also from the server** lets you use them on the server's website and your phone too. Web jobs, webhooks and sharing your computer with teammates need this. Whoever controls the server could then start your agents.

Change it any time under **What it may do on this computer** in the workspace's menu. The server's owner can turn remote agents off for everyone in **Server settings…**. A company can keep agents local on its computers with the file `/Library/Application Support/CoNotes/policy.json` on macOS, `/etc/conotes/policy.json` on Linux or `%ProgramData%\CoNotes\policy.json` on Windows, holding `{"localAgentsOnly": true}`.

### Move a workspace to your server

Start on your own computer and move later. Run `npx conotes`, choose **Move to a server…** in a workspace's menu, paste the server's address and approve it on the page that opens. Pages, files, comments, history, chats and jobs are copied into a teamspace only you can open, until you invite people. Hidden and ignored files stay behind, webhook links change, and the folder stays in sync with the server from then on. What the folder kept for itself, such as old chats and jobs, is set aside in `.conotes-before-move`.

### Updates

When a new release is out, the server's owner sees **Update available** in the workspace menu. Until then it says **Check for updates…**, which looks for one right away. Updating downloads the release from npm and checks it against npm's checksum. It then backs up the data into `update-backups` in the data folder, keeping the last two, and restarts the server. Everyone sees Reconnecting for a few seconds. If the new release fails to start, the server goes back to the one before. If the new release had already changed the database, the one before can't open it: restore the copy in `update-backups`.

This works wherever the server runs the Docker image: Docker, Render, Fly.io and Railway. A release that needs a newer Node.js asks for a new image instead. Pull it where you host the server, such as with `docker compose pull && docker compose up -d`. With Tailscale, stop the server and start it again with `npx conotes@latest`.

### Backups

`conotes backup --team <data folder> <backup folder>` copies a server's data while it runs. To restore, start a server on the copy, or on a folder in `update-backups`.

## Plugins

Personal plugins extend CoNotes for you alone across all your workspaces on a server. Open **Plugins…** in the workspace menu to install a plugin folder, turn plugins on or off, or remove them. Open CoNotes with `?plugins=off` to start with plugins paused. A plugin can read and change everything you can in CoNotes, so install only ones you trust.

You can also ask an agent in a chat to make or change a plugin, such as "make me a checklist block". It shows a card with the plugin's files, and the plugin runs once you press **Install**.

Links, pictures and files work without a plugin: click or tap a link to open it, select text and press **Link** to change one, and paste, drop or insert pictures and files of up to 20 MB. They are saved in the page's folder. Plugins can do the same through `app.files.save`, `app.editor.place`, `app.editor.onFiles` and `app.editor.onLink`.

To write a plugin:

```sh
npx conotes plugin new ./my-plugin
npx conotes plugin dev ./my-plugin
```

`plugin new` creates a starter folder with `manifest.json`, `main.js` and `styles.css`. `plugin dev` installs it on the CoNotes running on this computer and reloads it in open tabs whenever a file changes. Plain HTML controls already look like CoNotes, and any CSS you write overrides them. `styles.css` is one file and reaches only your panels, settings and blocks; put anything you add elsewhere, such as a dialog, inside an element with `data-plugin="<your plugin id>"`. TypeScript types are exported from `conotes/plugin`.

## License

CoNotes is free software under the [GNU Affero General Public License v3.0](LICENSE).
