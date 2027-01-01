#!/usr/bin/env bash
# APK do uso-ia. A chave de assinatura fica fora do repositório:
#   USOIA_KEYDIR (padrão ~/.usoia-keys) com usoia-release.keystore e senha.txt
set -euo pipefail
cd "$(dirname "$0")"
export ANDROID_HOME="${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}"
KEYDIR="${USOIA_KEYDIR:-$HOME/.usoia-keys}"
[ -f "$KEYDIR/usoia-release.keystore" ] || { echo "Falta a chave em $KEYDIR (veja o README)." >&2; exit 1; }
./gradlew -q assembleRelease testReleaseUnitTest
cp build/outputs/apk/release/*.apk build/uso-ia.apk
echo "pronto: $PWD/build/uso-ia.apk"
