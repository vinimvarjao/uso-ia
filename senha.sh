#!/bin/sh
# Define usuário e senha da página. Rode num terminal: ssh -t root@SERVIDOR /opt/uso-ia/senha.sh
set -eu
ARQ=/opt/uso-ia/auth/htpasswd
printf 'Usuário: '; read -r usuario
case "$usuario" in ''|*:*) echo "Usuário inválido."; exit 1;; esac
stty -echo; trap 'stty echo' EXIT INT TERM
printf 'Senha (12 ou mais caracteres): '; read -r s1; echo
printf 'Repita a senha: '; read -r s2; echo
[ "$s1" = "$s2" ] || { echo "As senhas não são iguais. Nada mudou."; exit 1; }
[ ${#s1} -ge 12 ] || { echo "Senha curta. Nada mudou."; exit 1; }
hash=$(printf '%s\n' "$s1" | openssl passwd -6 -stdin)
printf '%s:%s\n' "$usuario" "$hash" > "$ARQ"
chown root:101 "$ARQ"; chmod 640 "$ARQ"
echo "Pronto. Já pode entrar na página."
