#!/bin/sh
# Cria (ou troca) o token do MCP e o mostra. Rode num terminal: ssh -t root@SERVIDOR /opt/uso-ia/token.sh
set -eu
ARQ=/opt/uso-ia/auth/mcp_token
if [ -f "$ARQ" ]; then
  printf 'Já existe um token. Trocar derruba quem usa o atual. Trocar? [s/N] '; read -r r
  [ "$r" = s ] || { echo "Nada mudou. O token atual:"; cat "$ARQ"; exit 0; }
fi
umask 027
openssl rand -hex 32 > "$ARQ"
chown root:101 "$ARQ"; chmod 640 "$ARQ"
echo "Token do MCP:"; cat "$ARQ"
