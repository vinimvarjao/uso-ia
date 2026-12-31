#!/usr/bin/env bash
# Testa a leitura do endereço no Java do computador (sem aparelho).
set -euo pipefail
cd "$(dirname "$0")"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
javac -encoding UTF-8 -d "$d" src/io/github/vinimvarjao/usoia/Endereco.java teste/TesteEndereco.java
java -cp "$d" io.github.vinimvarjao.usoia.TesteEndereco
