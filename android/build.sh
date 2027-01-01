#!/usr/bin/env bash
# APK do uso-ia, sem Gradle. A chave de assinatura fica fora do repositório:
#   USOIA_KEYDIR (padrão ~/.usoia-keys) com usoia-release.keystore e senha.txt
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}"
BT="$SDK/build-tools/36.1.0"
JAR="$SDK/platforms/android-34/android.jar"
KEYDIR="${USOIA_KEYDIR:-$HOME/.usoia-keys}"
[ -f "$KEYDIR/usoia-release.keystore" ] || { echo "Falta a chave em $KEYDIR (veja o README)." >&2; exit 1; }
rm -rf build && mkdir -p build/classes build/dex build/gen
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/sem-codigo.apk -I "$JAR" --manifest AndroidManifest.xml \
  --min-sdk-version 24 --target-sdk-version 34 build/res.zip --java build/gen
javac --release 11 -encoding UTF-8 -classpath "$JAR" -d build/classes src/io/github/vinimvarjao/usoia/*.java build/gen/io/github/vinimvarjao/usoia/R.java
"$BT/d8" --release --lib "$JAR" --min-api 24 --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q ../sem-codigo.apk classes.dex)
"$BT/zipalign" -f 4 build/sem-codigo.apk build/alinhado.apk
"$BT/apksigner" sign --ks "$KEYDIR/usoia-release.keystore" --ks-key-alias usoia \
  --ks-pass "file:$KEYDIR/senha.txt" --out build/uso-ia.apk build/alinhado.apk
"$BT/apksigner" verify build/uso-ia.apk
echo "pronto: $PWD/build/uso-ia.apk"
