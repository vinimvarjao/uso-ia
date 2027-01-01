# Changelog

[Versão em português abaixo](#português).

## 0.2.0 (2027-01-01)

- Android app for the server version: native sign-in and Now screen (limits and pace chart), plus a home screen widget. Android 7 or newer, in Portuguese only. The APK is attached to the release.
- Dashboard, sign-in page, MCP answers and terminal messages in English and Portuguese.
- New look for the dashboard, light and dark. In each limit, the bar now shows what is left and the mark shows the time left.
- The pace chart also appears on narrow screens.
- Daily totals follow the calendar and keep the date they were collected.
- The server answers `/data/limites.json` and `/data/app.json`, behind the login, for the app.

Not tested yet: signing in on the app's native screen with a real panel account, Windows with real accounts, Gemini with a real account.

## 0.1.0 (2026-12-31)

First tagged version.

- Dashboard and read-only MCP server for AI plan usage: limits, reset times, spend by folder and conversation, anomalies and chat context size. Spend by agent and task comes with agentes.chat.
- Server version for agentes.chat (Docker), fed by a Linux computer.
- Computer version for Windows and Linux, with no server: dashboard on `127.0.0.1` and local MCP server.
- Limits for Claude, ChatGPT (Codex), Gemini (Antigravity CLI 1.5.22+) and GLM Coding Plan (the last two only in the computer version).

Not tested: Windows with real accounts, Gemini with a real account. Interface in Portuguese only.

## Português

### 0.2.0 (01/01/2027)

- App para Android para a versão de servidor: entrada e tela Agora nativas (limites e gráfico de ritmo), mais um widget na tela inicial. Android 7 ou mais novo, só em português. O APK está anexado à release.
- Painel, tela de entrada, respostas do MCP e mensagens do terminal em português e inglês.
- Visual novo no painel, claro e escuro. Em cada limite, a barra agora mostra o que sobra e o traço, o tempo que falta.
- O gráfico de ritmo também aparece em telas estreitas.
- Os totais diários seguem o calendário e mantêm a data em que foram coletados.
- O servidor responde `/data/limites.json` e `/data/app.json`, atrás do login, para o app.

Ainda não testado: entrar pela tela nativa do app com uma conta real do painel, Windows com contas reais, Gemini com conta real.

### 0.1.0 (31/12/2026)

Primeira versão com tag.

- Painel e MCP só de leitura para o uso de planos de IA: limites, renovação, gasto por pasta e conversa, anomalias e tamanho do contexto dos chats. O gasto por agente e tarefa vem com o agentes.chat.
- Versão de servidor para o agentes.chat (Docker), alimentada por um computador Linux.
- Versão de computador para Windows e Linux, sem servidor: painel em `127.0.0.1` e MCP local.
- Limites do Claude, ChatGPT (Codex), Gemini (Antigravity CLI 1.5.22+) e GLM Coding Plan (os dois últimos só na versão de computador).

Não testado: Windows com contas reais, Gemini com conta real. Interface só em português.
