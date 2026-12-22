#!/bin/bash
# Monta o APK. Ubuntu/Debian: sudo apt install aapt zipalign apksigner dalvik-exchange android-sdk-platform-23 default-jdk
# Para atualizar o jogo: python3 preparar.py /caminho/ludo-faisca.html, aumente versionCode no AndroidManifest.xml e rode ./montar.sh
set -e
cd "$(dirname "$0")"
PLAT=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
rm -rf build && mkdir -p build/gen build/classes
aapt package -f -m -J build/gen -M AndroidManifest.xml -S res -I "$PLAT"
javac -nowarn -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$PLAT" -d build/classes $(find src build/gen -name '*.java')
dalvik-exchange --dex --min-sdk-version=21 --output=build/classes.dex build/classes
aapt package -f -0 ogg -M AndroidManifest.xml -S res -A assets -I "$PLAT" -F build/bruto.apk
(cd build && aapt add bruto.apk classes.dex >/dev/null)
zipalign -f -p 4 build/bruto.apk build/alinhado.apk
if [ ! -f assinatura/ludo.jks ]; then
  mkdir -p assinatura; head -c 18 /dev/urandom | base64 | tr -d '/+=\n' > assinatura/senha.txt
  keytool -genkeypair -keystore assinatura/ludo.jks -storepass:file assinatura/senha.txt -keypass:file assinatura/senha.txt -alias ludo -keyalg RSA -keysize 2048 -validity 12000 -dname "CN=Ludo Faisca"
fi
apksigner sign --ks assinatura/ludo.jks --ks-pass file:assinatura/senha.txt --min-sdk-version 21 --out ludo-faisca-tv.apk build/alinhado.apk
rm -f ludo-faisca-tv.apk.idsig; ls -la ludo-faisca-tv.apk
