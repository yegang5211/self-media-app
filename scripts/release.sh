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

ROOT_DIR="$ROOT" NEW_VERSION="$VERSION" NEW_CODE="${2:-}" node <<'JS'
const fs = require('node:fs')
const path = require('node:path')
const root = process.env.ROOT_DIR
const version = process.env.NEW_VERSION
const codeArg = process.env.NEW_CODE || ''
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf-8'))
const writeJson = (p, d) => fs.writeFileSync(p, JSON.stringify(d, null, 2) + '\n', 'utf-8')
const vp = path.join(root, 'version.json')
const cur = readJson(vp)
const currentCode = Number(cur.versionCode || 0)
const code = codeArg ? Number(codeArg) : currentCode + 1
if (!Number.isInteger(code) || code <= currentCode) {
  console.error(`versionCode 必须大于当前值 ${currentCode}`)
  process.exit(1)
}
writeJson(vp, { version, versionCode: code })
for (const name of ['package.json', 'package-lock.json']) {
  const p = path.join(root, name)
  if (!fs.existsSync(p)) continue
  const d = readJson(p)
  d.version = version
  if (name === 'package-lock.json' && d.packages && d.packages['']) d.packages[''].version = version
  writeJson(p, d)
}
const platformVersion = path.join(root, 'platform', 'version.json')
if (fs.existsSync(platformVersion)) writeJson(platformVersion, { version })
console.log(`version=${version} versionCode=${code}`)
JS

git -C "$ROOT" add version.json package.json package-lock.json platform/version.json
git -C "$ROOT" commit -m "chore(release): v$VERSION"
git -C "$ROOT" tag "v$VERSION"
git -C "$ROOT" push origin main
git -C "$ROOT" push origin "v$VERSION"
echo "已推送 tag v$VERSION；GitHub Actions 将自动构建发布并部署云端网页版。"
