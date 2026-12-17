# 自媒体运营 · 手机版（Web/PWA + Android）

自媒体运营平台的移动端数据台。Vue 3 + Vite + TypeScript 前端，附带一个 Android WebView 外壳（`android/`）；只读复用现有只读数据接口，不直接连接任何平台。

## 功能

- 首页：发布进度、卡点、待办、接下来待发、10 个核心指标
- 发布清单、排期、评论互动、全部运营模块、选题池、稿件状态机、定时任务、通知模板、快手扫码登录、服务状态
- 日期切换（今天/昨天/任意日期/有记录日期），`?date=YYYY-MM-DD` 深链
- PWA：可添加到主屏幕，离线只缓存应用外壳，实时数据仍走网络
- **版本号显示**：首页顶部「自媒体运营」旁显示当前版本（小字）
- **自动更新**：定期检查 GitHub Release 最新版本，发现新版本弹窗通知；只有用户点击确认后才更新
  - Android APK：确认后自动下载 APK 并打开系统安装界面
  - Web/PWA：提示刷新页面加载新版本；同时提供安卓安装包下载

## 版本与发布

版本唯一来源是仓库根目录的 `version.json`：

```json
{
  "version": "1.2.0",
  "versionCode": 3
}
```

- `version` 同时注入前端 `__APP_VERSION__` 与 Android `versionName`
- `versionCode` 用于 Android 覆盖安装版本号

发布新版本：

```bash
bash scripts/release.sh 1.2.1
```

脚本会更新 `version.json` / `package.json`、提交、打 tag（`v1.2.1`）并推送。随后 GitHub Actions（`.github/workflows/release.yml`）自动：

1. 检查 tag 与 `version.json` 一致
2. 构建前端并运行类型检查
3. 恢复安卓签名密钥，构建并签名 APK
4. 创建 GitHub Release 并上传 APK 资产
5. 部署云端网页版并重启服务（如果配置了云端部署 secrets）

客户端通过同源接口 `/api/update` 读取 GitHub Releases 最新版本（服务端缓存 5 分钟），`/api/update/apk` 代理下载 APK 资产，避免手机直连 GitHub。

GitHub Actions 仓库 secrets：

| Secret | 用途 |
|---|---|
| `ACCESS_TOKEN` | 手机版/APK 访问数据服务口令 |
| `KEYSTORE_BASE64` | 安卓签名 keystore 的 base64 |
| `KEYSTORE_PASSWORD` / `KEY_ALIAS` / `KEY_PASSWORD` | 签名密钥口令 |
| `CLOUD_SSH_KEY` / `CLOUD_HOST` / `CLOUD_PORT` / `CLOUD_USER` / `CLOUD_PATH` | 云端网页部署（可选） |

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
- APK 内嵌 `dist/`，本机 `127.0.0.1:47831` 提供页面并代理 `/api`、`/files` 到云端
- 签名密钥目录 `android/signing/` 被 `.gitignore` 排除，不会提交到仓库

## 目录

```text
self-media-app/
├─ src/                     前端页面、组件、更新检查
├─ public/                  PWA manifest、service worker、图标
├─ server/index.mjs         静态站 + /api 代理 + /api/update + /api/update/apk
├─ android/                 Android WebView 壳（内置更新下载与安装）
├─ scripts/
│  ├─ build-apk.sh          构建并签名 APK
│  └─ release.sh            发版脚本
├─ version.json             版本唯一来源
└─ .github/workflows/release.yml
```
