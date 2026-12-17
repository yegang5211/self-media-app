#!/usr/bin/env bash
# 发布新版本：更新 version.json/package.json → 提交 → 打 tag → push。
# GitHub Actions 会自动构建 APK、创建 GitHub Release 并部署云端网页版。
# 用法：bash scripts/release.sh 1.2.1 [versionCode]
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
VERSION="${1:-}"
VERSION="${VERSION#v}"
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "用法：bash scripts/release.sh <版本号 如 1.2.1> [versionCode]" >&2
  exit 1
fi
if [[ -n "$(git -C "$ROOT" status --porcelain)" ]]; then
  echo "工作区有未提交改动，请先提交再发布。" >&2
  git -C "$ROOT" status --short
  exit 1
fi
if git -C "$ROOT" rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then
  echo "tag v$VERSION 已存在" >&2
  exit 1
fi

python3 - "$ROOT" "$VERSION" "${2:-}" <<'PY'
import json, pathlib, sys
root = pathlib.Path(sys.argv[1])
version = sys.argv[2]
code_arg = sys.argv[3]
vp = root / 'version.json'
data = json.loads(vp.read_text(encoding='utf-8'))
code = int(code_arg) if code_arg else int(data.get('versionCode', 0)) + 1
if code <= int(data.get('versionCode', 0)):
    raise SystemExit(f'versionCode 必须大于当前值 {data.get("versionCode")}')
data = {'version': version, 'versionCode': code}
vp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
for name in ['package.json', 'package-lock.json']:
    p = root / name
    if not p.exists():
        continue
    d = json.loads(p.read_text(encoding='utf-8'))
    d['version'] = version
    if name == 'package-lock.json' and isinstance(d.get('packages'), dict):
        if '' in d['packages']:
            d['packages']['']['version'] = version
    p.write_text(json.dumps(d, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
platform_version = root / 'platform' / 'version.json'
if platform_version.exists():
    platform_version.write_text(json.dumps({'version': version}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f'version={version} versionCode={code}')
PY

git -C "$ROOT" add version.json package.json package-lock.json platform/version.json
git -C "$ROOT" commit -m "chore(release): v$VERSION"
git -C "$ROOT" tag "v$VERSION"
git -C "$ROOT" push origin main
git -C "$ROOT" push origin "v$VERSION"
echo "已推送 tag v$VERSION；GitHub Actions 将自动构建发布并部署云端网页版。"
