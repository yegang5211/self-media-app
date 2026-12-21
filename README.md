# 自媒体运营 · 手机版（Web/PWA + Android）

自媒体运营平台客户端，包含两部分：移动端数据台（Vue 3 + Vite + TypeScript，`src/`）与 Android WebView 外壳（`android/`），以及 3081 桌面 Web 平台的前端/后端源码（`platform/`）。Android 外壳直接加载腾讯云公网网页版；页面功能更新部署到云端后，在 App 内刷新即可生效，不需要重新安装 APK。只读复用现有只读数据接口，不直接连接任何平台。

## 功能

- 首页：发布进度、卡点、待办、接下来待发、10 个核心指标
- 发布清单、排期、评论互动、全部运营模块、选题池、稿件状态机、定时任务、通知模板、快手扫码登录、服务状态
- 日期切换（今天/昨天/任意日期/有记录日期），`?date=YYYY-MM-DD` 深链
- 页面右上角刷新按钮：当前页面数据每 10 分钟自动刷新一次；手机切回前台时如已超过 10 分钟会补刷新；手动点刷新会重新计时
- PWA：可添加到主屏幕，离线只缓存应用外壳，实时数据仍走网络
- **版本号显示**：首页顶部「自媒体运营」旁显示当前版本（小字）
- **自动更新**：定期检查 GitHub Release 最新版本，发现新版本弹窗通知；只有用户点击确认后才刷新页面加载最新版
  - Android App：直接加载腾讯云网页版，确认后刷新页面即生效，不需要安装 APK；只有首次安装或原生外壳改动才需要安装 APK
  - 手机版 Web/PWA：确认后刷新页面加载新版本
  - 3081 桌面 Web 平台：顶部显示版本号，发现新版本后弹窗确认，确认后刷新页面加载新版

## 版本与发布

版本唯一来源是仓库根目录的 `version.json`：

```json
{
  "version": "1.2.0",
  "versionCode": 3
}
```

- `version` 同时注入手机版前端、3081 平台前端 `__APP_VERSION__` 与 Android `versionName`
- `platform/version.json` 保持同版本（发布脚本自动同步）
- `versionCode` 用于 Android 覆盖安装版本号

发布新版本：

```bash
bash scripts/release.sh 1.2.1
```

脚本会更新 `version.json` / `platform/version.json` / `package.json`、提交、打 tag（`v1.2.1`）并推送。随后 GitHub Actions（`.github/workflows/release.yml`）自动：

1. 检查 tag 与 `version.json`、`platform/version.json` 一致
2. 构建手机版前端并运行类型检查
3. 构建 3081 平台前端（`platform/dist`）
4. 恢复安卓签名密钥，构建并签名 APK
5. 创建 GitHub Release 并上传 APK 资产
6. 同时部署手机版和 3081 平台到腾讯云，并重启 `self-media-mobile`、`smp-dashboard` 服务

客户端通过同源接口 `/api/update` 读取 GitHub Releases 最新版本（服务端缓存 5 分钟），`/api/update/apk` 代理下载 APK 资产，避免手机直连 GitHub。

GitHub Actions 仓库 secrets：

| Secret | 用途 |
|---|---|
| `ACCESS_TOKEN` | 手机版/APK 访问数据服务口令 |
| `KEYSTORE_BASE64` | 安卓签名 keystore 的 base64 |
| `KEYSTORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD` | 签名密钥口令 |
| `CLOUD_SSH_KEY` / `CLOUD_HOST` / `CLOUD_PORT` / `CLOUD_USER` / `CLOUD_PATH` | 云端手机版网页部署（可选） |
| `CLOUD_PLATFORM_PATH` | 云端 3081 平台目录，默认 `/srv/media/技术部门/self-media-platform` |

## 本地开发

```bash
npm install
npm run dev      # http://127.0.0.1:5174/，代理 /api、/files 到 API_TARGET（默认 http://127.0.0.1:3081）
npm run check    # vue-tsc + vite build
npm start        # 生产静态站 + API 代理，默认 0.0.0.0:3082
```

环境变量：

- `PORT`（默认 3082）
- `HOST`（默认 `0.0.0.0`）
- `UPSTREAM`（默认 `http://127.0.0.1:3081`）
- `ACCESS_TOKEN`（可选；设置后启用口令校验）
- `UPDATE_REPO`（默认 `yegang5211/self-media-app`）
- `UPSTREAM_TIMEOUT_MS`（默认 90000）

## 安卓构建

```bash
# 需要 WSL/Linux、JDK 17+、Android SDK 35
npm run check
ACCESS_TOKEN='<数据服务访问口令>' bash scripts/build-apk.sh
```

- 产物：`release/运营手机版-v<version>-<时间戳>.apk`
- APK 是轻量 WebView 外壳，直接加载云端网页版 `https://orca-cloud.tail98b882.ts.net`，不再内嵌 `dist/`
- 签名密钥目录 `android/signing/` 被 `.gitignore` 排除，不会提交到仓库

## 目录

```text
self-media-app/
├─ src/                     前端页面、组件、更新检查
├─ public/                  PWA manifest、service worker、图标
├─ server/index.mjs         静态站 + /api 代理 + /api/update + /api/update/apk
├─ platform/                3081 桌面平台前端 + 后端（含 /api/update 和更新弹窗）
├─ android/                 Android WebView 壳（直接加载云端网页版）
├─ scripts/
│  ├─ build-apk.sh          构建并签名 APK
│  └─ release.sh            发版脚本
├─ version.json             版本唯一来源
└─ .github/workflows/release.yml
```
