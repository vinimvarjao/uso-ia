# uso-ia: make your AI plan last

**English** | [Português](README.pt-BR.md)

**Check your Claude Code and Codex usage limits, and when they reset, before a task stops halfway.** Also Gemini (Antigravity CLI) and GLM Coding Plan. A self-hosted dashboard, plus an MCP server your agents can query before they start working.

For people on entry plans (Claude Pro, ChatGPT Plus, GLM Lite) or with several agents drawing from the same limit. Free software (GPL-3.0), no uso-ia account: it runs on your computer or your server.

> English and Portuguese: the dashboard follows your browser (with a switch), MCP answers and terminal messages follow your system language (`USOIA_IDIOMA=en` or `pt` to choose; a server defaults to Portuguese). Field names in MCP answers are in Portuguese. The local MCP and collector use your computer's time zone; the server MCP uses UTC-3; the dashboard keeps PC daily totals on the date they were collected and shows everything else in your browser's time zone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/dashboard-dark-en.png">
  <img src="docs/img/dashboard-light-en.png" alt="uso-ia dashboard showing how much is left of the 5-hour and weekly limits of Claude, ChatGPT, Gemini and GLM, with a chart warning that the ChatGPT weekly limit will run out before it resets (made-up data)" width="100%">
</picture>

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/phone-dark-en.png">
  <img src="docs/img/phone-light-en.png" alt="The same dashboard at phone width: percentage left and reset time of each limit (made-up data)" width="320">
</picture>
</p>

*Screenshots of the real dashboard with made-up data.*

## Two ways to run it

| | **On your computer** | **On a server** |
|---|---|---|
| For | anyone using those command-line tools | people who self-host [agentes.chat](https://github.com/agentes-chat/agentes-chat) |
| Systems | Windows (no WSL) and Linux | Linux server with Docker, plus a Linux computer |
| Dashboard | `http://127.0.0.1:8790` | your domain, with HTTPS and a login |
| MCP | local (stdio), 2 tools | HTTP with a token, 7 tools |
| Guide | [local/README.md](local/README.md) | [below](#server-install) |

### Quick start on your computer

```bash
git clone https://github.com/vinimvarjao/uso-ia
cd uso-ia
python3 local/painel.py        # Windows: py -3 local\painel.py
```

Python 3.10 or newer and nothing else to install for the dashboard. Claude, ChatGPT and Gemini need their official command-line tool, signed in; GLM needs your plan's API key.

## Android app

For the server version: your limits in a native screen and in a home screen widget. It is in Portuguese only, Download the APK from the [latest release](https://github.com/vinimvarjao/uso-ia/releases/latest) or build it: [android/README.md](android/README.md) (in Portuguese).

<p align="center">
  <img src="docs/img/app-now.png" alt="Android app: percentage left of each limit, two plans per row (made-up data)" width="260">
  <img src="docs/img/app-chart.png" alt="Android app: chart with the pace of each weekly limit (made-up data)" width="260">
  <img src="docs/img/app-widget.png" alt="Home screen widget: percentage left in 5 hours and in the week for each plan (made-up data)" width="260">
</p>

## What each plan shows

| Plan | Limit left and reset time | Spend by folder and conversation | Read from |
|---|---|---|---|
| Claude | yes | yes (Claude Code) | `claude -p /usage` |
| ChatGPT | yes (Codex limits) | yes (Codex) | `codex app-server` |
| Gemini | yes, computer version only | no | `agy usage --json` (1.5.22+) |
| GLM Coding Plan | yes, computer version only | yes, for the GLM profile of Claude Code | Z.ai / Zhipu quota endpoint |

In the server version, agentes.chat usage is added: by agent, task, plan and model.

## What else it does

- Open a limit to see what ran in that window and in the previous one, as far as the recorded history goes.
- Flags what went past twice its usual spend (routine, agent or folder).
- Shows how much context each chat carries and what takes the most space (estimate). Antigravity context is not read.
- `uso_orcamento`: tells an orchestrating agent which plan to use, how much it may still spend while keeping a reserve (default 20%), and which to avoid. It is advice, not a hard lock.

## What has been tested, and what has not

- **Tested:** Linux (computer and server) in the author's own setup; the computer version also runs automated tests on Windows and Linux in GitHub Actions, with fake programs and records.
- **Not tested:** Windows with real accounts; Gemini (`agy`) with a real account; GLM is covered by automated tests but not confirmed here as working for your account type; phone access through Tailscale.
- **Does not exist yet:** one-command server install, server version without agentes.chat, macOS support (never tried), a published Android app.

Several sources are undocumented formats and endpoints and may stop working after an update of those tools.

## How each limit is read

- **Claude:** runs the official Claude Code CLI (`claude -p /usage`) and reads the percentage it saves in `.claude.json` (undocumented format).
- **ChatGPT:** asks the official Codex CLI (`codex app-server`).
- **Gemini:** asks the official Antigravity CLI (`agy usage --json`, undocumented format).
- **GLM:** calls an undocumented Z.ai / Zhipu quota endpoint, the one their official plugin uses, with your plan's API key.
- **agentes.chat (server version):** reads what agentes.chat already stored in its own database; uso-ia does not contact any provider for it.

uso-ia does not extract your Claude, ChatGPT or Gemini sign-in tokens. None of this means a provider has approved or endorses this use; check each provider's terms.

## Privacy

- On your computer, the dashboard listens only on `127.0.0.1` and keeps its files in `.uso-ia-local` in your home folder.
- To read limits, uso-ia runs each vendor's own tool; for GLM it sends your key, over HTTPS, only to `api.z.ai` or `open.bigmodel.cn`.
- In the server version, your computer sends **your own server**, over SSH: token counts, model, folder names, session IDs and titles, activity and reset times, percentage used, context sizes with tool and connector names, the command used for each account and your reserves. Conversation content is not sent, but **titles can contain excerpts of what you typed**.
- `www/data/` contains your chat titles. It is in `.gitignore`; do not publish it. Anyone with the MCP token can read folder names, agent names and chat titles.

## Server install

Requires a server already running agentes.chat (uso-ia reads its database, read-only).

1. Copy the project to `/opt/uso-ia` and create the folders `www/data` and `auth`.
2. Copy `config.exemplo.json` to `config.json`. Set `banco` (start of the Postgres container name), `runner` and `planos` (color order: your account names without the final "(VPS)" or "(PC)").
3. Set the login: `sh senha.sh`, as root, in a terminal.
4. Start `compose.yaml` and point an HTTPS domain to port 80 of the service (the session cookie needs HTTPS). In Coolify, create an Application from the repository with the Docker Compose build pack. The exporter is not in the image: when it changes, run `git -C /opt/uso-ia pull`.
5. Schedule the exporter in `/etc/cron.d/uso-ia`:
   ```
   */10 * * * * root /usr/bin/python3 -I /opt/uso-ia/exportar_vps.py >>/var/log/uso-ia.log 2>&1
   ```

Then, on your Linux computer (with SSH access to the server):

1. Install ccusage: `npm i --prefix ~/.local/share/uso-ia ccusage@20.1.5`.
2. Copy `config.exemplo.json` to `config.json` and fill in `servidor`, `contas_pc` and `pasta_projetos`. Extra Claude Code accounts (`CLAUDE_CONFIG_DIR`) go in `pastas_claude`, like `{"~/.claude-work": "Claude Work (PC)"}`; `~/.claude` is already included.
3. Test once: `python3 -I coletar_pc.py`.
4. To repeat it, copy `systemd/*` to `~/.config/systemd/user/`, adjust the path in `ExecStart` and run `systemctl --user enable --now uso-ia.timer uso-ia-leituras.timer`.

### Server MCP

At `https://YOUR_DOMAIN/mcp` (HTTP, stateless, read-only).

| Tool | Answers |
|---|---|
| `uso_resumo` | period totals, compared with the previous one |
| `uso_planos` | per account and window: what is left, pace, inside and outside use, biggest spends |
| `uso_orcamento` | which account and command to work with, how much to spend, which to avoid |
| `uso_anomalias` | what went past twice its usual spend |
| `uso_ranking` | biggest spends by agent or folder, task, plan, model, day or origin |
| `uso_contextos` | context size of chats and what takes the most space |
| `uso_chat` | one chat in detail |

Create the token on the server (without it `/mcp` refuses everything):

```bash
ssh -t root@SERVER /opt/uso-ia/token.sh
```

In Claude Code, with the token in `TOKEN`:

```bash
claude mcp add --transport http --scope user uso-ia https://YOUR_DOMAIN/mcp --header "Authorization: Bearer $TOKEN"
```

Run `token.sh` again to replace the token. Other clients that support MCP over HTTP with headers should work.

## FAQ

### How do I see my Claude Code usage limit and when it resets?
Run `python3 local/painel.py` (dashboard) or `python3 local/mcp_local.py --diagnostico` (terminal). Both show the 5-hour and weekly windows. Inside Claude Code, `/usage` shows Claude only.

### When does my Claude Code or Codex usage limit reset?
Each limit shows its reset time next to the percentage left, for the 5-hour and weekly windows, whenever the source returns it.

### How do I make my Claude Pro or ChatGPT Plus plan last longer?
uso-ia does not increase any limit and we have not measured savings. It shows what is left, what has been spending it and how heavy each chat's context is, so you can choose what to run, where and when.

### How do I avoid hitting the limit in the middle of a task?
Check before you start: the dashboard warns when the current pace would run out before the reset, and `uso_orcamento` lets your agent check too. It cannot guarantee a task fits.

### Can I see Claude, Codex, Gemini and GLM limits in one place?
Yes, with the computer version, for the tools you have installed and signed in. See [What each plan shows](#what-each-plan-shows) for what was not tested with real accounts.

### Can my AI agent check the remaining quota before starting a task?
Yes. Register the MCP server and tell the agent to call `uso_orcamento` before delegating.

### Does checking the limits consume my quota?
uso-ia sends no prompt: it runs the usage commands of each tool and, for GLM, a quota request. We have not measured whether a provider counts them. `agy` is only queried if `agy --version` returns a plain version number of 1.5.22 or newer, because older versions would treat the request as a prompt; this has not been tried with a real account.

### Does it work on Windows without WSL?
The computer version is built for it and passes automated tests on Windows, but has not been tried with real accounts on Windows.

### Does it count what I use on claude.ai, ChatGPT or my phone?
The percentage includes it. In the server version, "external use" is a minimum estimate: what the plan percentage rose while nothing was running that uso-ia can see.

### Do I need a server or agentes.chat?
No. The computer version needs neither.

### Is there a mobile app?
No published app. On a phone browser you need HTTPS; the [computer guide](local/README.md#on-your-phone) describes a Tailscale setup that has not been tested.

## Tests

`python3 local/teste.py` and `python3 local/teste_painel.py` for the computer version. `teste_login.py` and `teste_mcp.py` test the server login and MCP with throwaway credentials, in a `python:3.12-alpine` container with `app/` and `www/` mounted at `/srv` (`teste_mcp.py` needs data in `www/data`).

## License

[GPL-3.0](LICENSE).
