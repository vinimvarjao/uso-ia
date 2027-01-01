#!/usr/bin/env bash
# Testa a leitura do endereço e as contas do widget no Java do computador (sem aparelho).
set -euo pipefail
cd "$(dirname "$0")"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
javac -encoding UTF-8 -d "$d" src/io/github/vinimvarjao/usoia/{Endereco,Limite}.java teste/*.java
java -cp "$d" io.github.vinimvarjao.usoia.TesteEndereco
java -cp "$d" io.github.vinimvarjao.usoia.TesteLimite
