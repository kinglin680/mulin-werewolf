#!/bin/bash
set -e
cd "$(dirname "$0")"

export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/versions/node/$(ls "$HOME/.nvm/versions/node" 2>/dev/null | tail -n 1)/bin:$HOME/.volta/bin:$HOME/.fnm/current/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js，请先安装 Node.js 18+（brew install node）"
  read -r -p "按回车键退出..."
  exit 1
fi

PORT="${PORT:-3000}"
node server.js &
SERVER_PID=$!
trap 'kill "$SERVER_PID" 2>/dev/null || true' EXIT
sleep 1

echo ""
echo "🌐 正在生成公网 HTTPS 扫码链接（4G/5G 手机也可直接扫码）..."
echo ""

if command -v cloudflared >/dev/null 2>&1; then
  cloudflared tunnel --url "http://localhost:${PORT}" 2>&1 | while IFS= read -r line; do
    echo "$line"
    if [[ "$line" =~ (https://[a-zA-Z0-9.-]+\.trycloudflare\.com) ]]; then
      PUB="${BASH_REMATCH[1]}"
      echo ""
      echo "✅ 公网地址已就绪：$PUB"
      open "http://localhost:${PORT}/qr.html?public=${PUB}"
    fi
  done
else
  # 使用 macOS 内置 ssh 创建免注册公网 HTTPS 隧道
  ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:localhost:"${PORT}" nokey@localhost.run 2>&1 | while IFS= read -r line; do
    echo "$line"
    if [[ "$line" =~ (https://[a-zA-Z0-9.-]+\.lhr\.life) ]]; then
      PUB="${BASH_REMATCH[1]}"
      echo ""
      echo "✅ 公网地址已就绪：$PUB"
      open "http://localhost:${PORT}/qr.html?public=${PUB}"
    fi
  done
fi
