#!/bin/zsh
cd "$(dirname "$0")/public" || exit 1
PORT=8788
LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "127.0.0.1")
echo "=================================================="
echo "✅ 出差发票助手 Web App 本地预览已启动"
echo "💻 Mac 打开：http://127.0.0.1:${PORT}"
echo "📱 手机同一Wi-Fi打开：http://${LAN_IP}:${PORT}"
echo "=================================================="
(sleep 1 && open "http://127.0.0.1:${PORT}") &
exec /usr/bin/python3 -m http.server "${PORT}" --bind 0.0.0.0
