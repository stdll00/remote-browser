#!/usr/bin/env bash
# A standalone preview, intentionally signed separately from any future stable app.
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:?Set ANDROID_HOME to your Android SDK}
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
version=$(node -p 'require("./package.json").version')
code=${ANDROID_VERSION_CODE:-20004}
out="$PWD/scripts/out/android"
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/classes" "$work/test"

# Test the URL policy on the host JVM, then compile only the application against Android.
javac=(java -m jdk.compiler/com.sun.tools.javac.Main)
"${javac[@]}" -d "$work/test" android/src/Gateway.java android/GatewayTest.java
java -cp "$work/test" io.github.stdll00.remotebrowser.preview.GatewayTest
"${javac[@]}" -source 8 -target 8 -Xlint:-options -bootclasspath "$tools/core-lambda-stubs.jar:$platform" \
  -d "$work/classes" android/src/*.java
"$tools/aapt2" compile --dir android/res -o "$work/res.zip"
"$tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml \
  --version-name "$version" --version-code "$code" -o "$work/app.apk" "$work/res.zip"
"$tools/d8" --lib "$platform" --min-api 26 --output "$work" "$work/classes"/io/github/stdll00/remotebrowser/preview/*.class
(cd "$work" && zip -q app.apk classes.dex)
"$tools/zipalign" -f -p 4 "$work/app.apk" "$work/aligned.apk"

# No publishing credentials in CI. Each test build has a disposable identity.
export PREVIEW_PASS
PREVIEW_PASS=$(openssl rand -hex 24)
keytool -genkeypair -keystore "$work/preview.p12" -storepass:env PREVIEW_PASS \
  -alias preview -dname "CN=Remote Browser Preview" -validity 3650 -keyalg RSA -keysize 3072
name="remote-browser-$version.apk"
"$tools/apksigner" sign --ks "$work/preview.p12" --ks-pass env:PREVIEW_PASS \
  --v4-signing-enabled false --out "$out/$name" "$work/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$out/$name"
"$tools/aapt" dump badging "$out/$name" | grep -E '^(package|sdkVersion|targetSdkVersion|launchable-activity):'
(cd "$out" && sha256sum "$name" > "$name.sha256" && sha256sum -c "$name.sha256")
