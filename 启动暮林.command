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
(sleep 1 && open "http://localhost:${PORT}/qr.html") &
exec node server.js
