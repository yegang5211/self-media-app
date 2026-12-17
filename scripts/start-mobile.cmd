@echo off
setlocal
cd /d "%~dp0.."

if not exist "dist\index.html" (
  echo [self-media-mobile] dist 不存在，先安装依赖并构建...
  call npm install --no-audit --no-fund || exit /b 1
  call npm run build || exit /b 1
)

rem 优先用 Windows 防火墙已放行的 Node（手机才能从局域网访问）；没有则退回 PATH 里的 node
set "NODE_EXE=D:\programs\nvm\v22.16.0\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

echo [self-media-mobile] 启动：本机 http://127.0.0.1:3082/ （保持本窗口打开）
"%NODE_EXE%" server\index.mjs
