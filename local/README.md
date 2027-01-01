# uso-ia on your computer

**English** | [Português](README.pt-BR.md) | [overview](../README.md)

No server and no agentes.chat needed. Claude Code can ask, before delegating, how much is left of **Claude**, **ChatGPT (Codex)**, **Gemini** (Antigravity CLI) and **GLM Coding Plan** and when each one resets. It also has a [dashboard](#dashboard) with spend by folder and conversation for Claude Code and Codex.

Tested on Linux and, with fake programs and records, on GitHub Actions Windows. Not yet tried on Windows with real accounts. English or Portuguese: the dashboard follows your browser; MCP answers and terminal messages follow your system language (`USOIA_IDIOMA` to choose).

## Install on Windows (no WSL)

1. Get the project (`git clone https://github.com/vinimvarjao/uso-ia`, or "Code > Download ZIP" on GitHub) into a folder where it can stay.
2. Read `local\instalar.ps1`, then, inside the project folder, run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File local\instalar.ps1
   ```

   It checks Python (installs it with `winget` only if you confirm), registers the MCP server in Claude Code and runs the diagnostic, asking first. Answer `s` for yes.
3. Open the dashboard: `py -3 local\painel.py`.
4. Add to your `CLAUDE.md`: `Before delegating work to another AI, call uso_orcamento from the uso-ia MCP.`

On Linux: `claude mcp add --scope user uso-ia -- python3 /path/uso-ia/local/mcp_local.py`.

## Dashboard

```powershell
py -3 local\painel.py
```

(On Linux, `python3 local/painel.py`.) The first run asks for a user name and a password of 12 or more characters, stored only on this computer. It opens `http://127.0.0.1:8790`, refreshes every 5 minutes and stops with Ctrl+C or by closing the window. `--senha` changes the password.

Only this computer can reach that address. Only a hash of the password is stored.
Not included: agentes.chat bots, OpenBot, Gemini spend and the bots' plan limits. For Gemini only the limit is shown.

### On your phone

A phone browser needs `https`. Without opening router ports, use a private network such as [Tailscale](https://tailscale.com/kb/1242/tailscale-serve): install it on the computer and the phone with the same account, then on the computer run

```powershell
tailscale serve --bg 8790
```

Open the `https://pc-name.your-network.ts.net` address it prints on your own devices. Anyone else with access to your Tailscale network can reach the login screen, so use a strong password. To turn it off: `tailscale serve reset` (also removes other `serve` entries). Do not use `tailscale funnel`, which publishes to the internet. The computer must be on with the dashboard open. **Not tested yet.**

## Check

```powershell
py -3 local\mcp_local.py --diagnostico
```

Shows the programs found and the limits, without keys. Read the output before sending it to anyone.

## MCP tools

| Tool | Answers |
|---|---|
| `uso_orcamento` | which plan to use and with which command, how much can still be spent keeping the reserve, which to avoid |
| `uso_planos` | 5-hour and weekly windows: used, free and reset time |

A reading is reused for up to 5 minutes (less if a window resets first); after that the next request reads again, which can take a few seconds. Times are shown in your computer's time zone.

## Where the numbers come from

- **Claude:** `claude -p /usage`, a usage command (uso-ia sends no prompt), and the value Claude Code keeps in `.claude.json`. Undocumented format.
- **ChatGPT:** `codex app-server` (`account/rateLimits/read`), Codex's own program.
- **Gemini:** `agy usage --json`, only when `agy --version` returns a plain version number of 1.5.22 or newer. Uses `agy`'s own sign-in; undocumented format, not tested with a real account.
- **GLM:** `GET /api/monitor/usage/quota/limit` at Z.ai (or Zhipu), the address the official [glm-plan-usage](https://github.com/zai-org/zai-coding-plugins) plugin uses. Undocumented and may change.

## GLM

The key is looked up, in this order: the profile or script set in `config.json`; `settings.json` in the `.claude*` folders of your home folder; the `ZAI_API_KEY` variable. It is sent only over HTTPS to `api.z.ai` or `open.bigmodel.cn`, without following redirects, and uso-ia does not store it.

If the diagnostic cannot find it, copy `local\config.exemplo.json` to `local\config.json` and set `glm.perfil` (profile folder) or `glm.script` (the file that defines `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL`). `glm.comando` is what you type to open GLM. If you do not use GLM, remove the whole `glm` block.

Other Claude accounts with `CLAUDE_CONFIG_DIR` go in `pastas_claude`, like `{"~/.claude-work": "Claude Work"}`. Do not put the GLM profile there.

## Remove

`claude mcp remove --scope user uso-ia`, then delete the project folder and the `.uso-ia-local` folder in your home folder.
