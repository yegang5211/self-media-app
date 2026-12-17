#!/usr/bin/env bash
# 构建「运营手机版」Android 安装包：
#   内嵌当前 dist 前端 + 本机代理 /api、/files 到数据服务器
#   产物：release/运营手机版-v<versionName>-<时间戳>.apk（已对齐、已签名）
#
# 在 WSL 中运行（需要 JDK 17+ 与 Android SDK 35，与 TelePrompter 工程同一套）：
#   cd "/mnt/e/自媒体运营/技术部门/垂直类应用程序/self-media-app"
#   bash scripts/build-apk.sh
#
# 前端有改动时先在 Windows 下执行 `npm run check` 更新 dist；WSL 里若能直接跑 Vite 也会自动重建。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ANDROID_DIR="$ROOT/android"
APP_GRADLE="$ANDROID_DIR/app/build.gradle.kts"
RELEASE_DIR="$ROOT/release"
BUILD_TOOLS_VERSION="35.0.0"
PLATFORM="android-35"

say()  { printf '%s\n' "$*"; }
warn() { printf '警告：%s\n' "$*" >&2; }
die()  { printf '错误：%s\n' "$*" >&2; exit 1; }

[[ -f "$APP_GRADLE" ]] || die "找不到 Android 工程：$ANDROID_DIR"

# ---------- 1. 前端 dist ----------
if [[ "${SKIP_WEB_BUILD:-0}" != "1" ]] && command -v npm >/dev/null 2>&1 \
   && ls "$ROOT"/node_modules/@rollup/rollup-linux-* >/dev/null 2>&1; then
  say "[1/7] 构建前端 dist"
  (cd "$ROOT" && npm run check)
else
  say "[1/7] 使用现有 dist（前端有改动请先在 Windows 执行 npm run check）"
fi
[[ -f "$ROOT/dist/index.html" ]] || die "dist/index.html 不存在，先在项目根目录执行 npm run check"

ACCESS_TOKEN="${ACCESS_TOKEN:-}"
[[ -n "$ACCESS_TOKEN" ]] || die "缺少 ACCESS_TOKEN（公网 HTTPS 访问口令；可从云端 /srv/media/技术部门/self-media-mobile/.env 读取）"
ACCESS_XML="$ANDROID_DIR/app/src/main/res/values/access.xml"
cat > "$ACCESS_XML" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="access_token" translatable="false">${ACCESS_TOKEN}</string>
</resources>
EOF
TMP_ALIGNED=""
TMP_LIST=""
cleanup() {
  rm -f "$ACCESS_XML"
  [[ -n "$TMP_ALIGNED" ]] && rm -f "$TMP_ALIGNED"
  [[ -n "$TMP_LIST" ]] && rm -f "$TMP_LIST"
}
trap cleanup EXIT

# ---------- 2. 同步 dist 到 Android assets ----------
say "[2/7] 同步 dist → android/app/src/main/assets/dist"
DEST="$ANDROID_DIR/app/src/main/assets/dist"
rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$ROOT/dist/." "$DEST/"
[[ -f "$DEST/index.html" ]] || die "assets/dist/index.html 同步失败"

# ---------- 3. JDK ----------
if [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/java" ]]; then
  JAVA_BIN="$JAVA_HOME/bin/java"
else
  JAVA_BIN="$(command -v java || true)"
fi
[[ -n "$JAVA_BIN" ]] || die "找不到 java，请安装 JDK 17+ 或设置 JAVA_HOME"
JAVA_MAJOR="$("$JAVA_BIN" -version 2>&1 | awk -F'"' '/version/{print $2}' | cut -d. -f1)"
[[ "$JAVA_MAJOR" =~ ^[0-9]+$ ]] || die "无法识别 JDK 版本"
(( JAVA_MAJOR >= 17 )) || die "需要 JDK 17+，当前为 $JAVA_MAJOR"
say "[3/7] JDK $JAVA_MAJOR：$JAVA_BIN"

# ---------- 4. Android SDK ----------
if [[ -z "${ANDROID_HOME:-}" ]]; then
  for cand in "$HOME/Android/Sdk" "$HOME/.android-sdk" /opt/android-sdk; do
    [[ -f "$cand/platforms/$PLATFORM/android.jar" ]] && ANDROID_HOME="$cand" && break
  done
fi
ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_HOME
export ANDROID_SDK_ROOT="$ANDROID_HOME"
[[ -f "$ANDROID_HOME/platforms/$PLATFORM/android.jar" ]] \
  || die "Android SDK 缺少 platforms;$PLATFORM（$ANDROID_HOME）"
BT_DIR="$ANDROID_HOME/build-tools/$BUILD_TOOLS_VERSION"
if [[ ! -x "$BT_DIR/apksigner" ]]; then
  BT_DIR="$(ls -d "$ANDROID_HOME"/build-tools/*/ 2>/dev/null | sort -V | tail -1)"
  BT_DIR="${BT_DIR%/}"
fi
[[ -x "$BT_DIR/apksigner" ]] || die "Android SDK 缺少 build-tools（需要 apksigner/zipalign）"
say "[4/7] Android SDK：$ANDROID_HOME（build-tools $(basename "$BT_DIR")）"

# ---------- 5. 签名密钥 ----------
SIGN_DIR="$ANDROID_DIR/signing"
KEYSTORE="$SIGN_DIR/release.jks"
KEY_PROPS="$SIGN_DIR/keystore.properties"
mkdir -p "$SIGN_DIR"
if [[ ! -f "$KEYSTORE" || ! -f "$KEY_PROPS" ]]; then
  KEYTOOL="$(dirname "$JAVA_BIN")/keytool"
  [[ -x "$KEYTOOL" ]] || KEYTOOL="$(command -v keytool || true)"
  [[ -n "$KEYTOOL" ]] || die "找不到 keytool，无法生成签名密钥"
  STORE_PASS="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
  "$KEYTOOL" -genkeypair -keystore "$KEYSTORE" -storetype PKCS12 \
    -alias mediamobile -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$STORE_PASS" -keypass "$STORE_PASS" \
    -dname "CN=MediaMobile, O=Personal, C=CN" >/dev/null
  umask 077
  printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=mediamobile\nkeyPassword=%s\n' \
    "$KEYSTORE" "$STORE_PASS" "$STORE_PASS" > "$KEY_PROPS"
  say "已生成签名密钥：$KEYSTORE（请勿删除，否则以后无法覆盖安装升级）"
fi
STORE_PASS="$(sed -n 's/^storePassword=//p' "$KEY_PROPS")"
KEY_ALIAS="$(sed -n 's/^keyAlias=//p' "$KEY_PROPS")"
KEY_PASS="$(sed -n 's/^keyPassword=//p' "$KEY_PROPS")"
[[ -n "$STORE_PASS" && -n "$KEY_ALIAS" ]] || die "签名配置不完整：$KEY_PROPS"
say "[5/7] 签名密钥：$KEYSTORE（alias=$KEY_ALIAS）"

# ---------- 6. 构建 release ----------
chmod +x "$ANDROID_DIR/gradlew"
say "[6/7] 执行 :app:assembleRelease"
"$ANDROID_DIR/gradlew" -p "$ANDROID_DIR" --console=plain \
  --max-workers="${BUILD_MAX_WORKERS:-2}" \
  -Dorg.gradle.jvmargs="-Xmx${BUILD_JVM_XMX:-2g}" \
  :app:assembleRelease

APK_OUT_DIR="$ANDROID_DIR/app/build/outputs/apk/release"
UNSIGNED=""
for cand in "$APK_OUT_DIR/app-release-unsigned.apk" "$APK_OUT_DIR/app-release.apk"; do
  if [[ -f "$cand" ]]; then
    UNSIGNED="$cand"
    break
  fi
done
[[ -n "$UNSIGNED" ]] || die "构建结束但没找到 APK（$APK_OUT_DIR）"

# ---------- 7. 对齐 + 签名 + 校验 ----------
VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["version"])' "$ROOT/version.json")"
VERSION="${VERSION:-unknown}"
STAMP="$(date +%Y%m%d-%H%M)"
mkdir -p "$RELEASE_DIR"
OUT_APK="$RELEASE_DIR/运营手机版-v${VERSION}-${STAMP}.apk"
TMP_ALIGNED="$(mktemp -t mediamobile-aligned-XXXXXX.apk)"
TMP_LIST="$(mktemp -t mediamobile-list-XXXXXX.txt)"

say "[7/7] zipalign + apksigner + 产物校验"
"$BT_DIR/zipalign" -f -p 4 "$UNSIGNED" "$TMP_ALIGNED"
"$BT_DIR/apksigner" sign \
  --ks "$KEYSTORE" --ks-type PKCS12 --ks-pass "pass:$STORE_PASS" \
  --ks-key-alias "$KEY_ALIAS" --key-pass "pass:$KEY_PASS" \
  --min-sdk-version 26 --v4-signing-enabled false \
  --out "$OUT_APK" "$TMP_ALIGNED"
"$BT_DIR/apksigner" verify --verbose "$OUT_APK" >/dev/null \
  || die "签名校验失败：$OUT_APK"

unzip -l "$OUT_APK" > "$TMP_LIST" || die "无法读取 APK 内容：$OUT_APK"
grep -qF 'assets/dist/index.html' "$TMP_LIST" || die "APK 缺少 assets/dist/index.html"
BADGING_ALL="$("$BT_DIR/aapt2" dump badging "$OUT_APK" 2>/dev/null)" \
  || die "aapt2 无法解析 APK：$OUT_APK"
BADGING="$(printf '%s\n' "$BADGING_ALL" | sed -n '1,3p')"
SIZE_HUMAN="$(du -h "$OUT_APK" | cut -f1)"
SHA="$(sha256sum "$OUT_APK" | cut -d' ' -f1)"
say "$BADGING"
say ""
say "APK: $OUT_APK"
say "大小: $SIZE_HUMAN"
say "SHA256: $SHA"
say ""
say "安装：adb install -r \"$OUT_APK\"，或把 APK 传到手机点击安装"
