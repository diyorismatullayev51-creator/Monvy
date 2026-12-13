"""Небольшой HTTP API для сайта: статус бота, пауза, закрытие сделок.

Все запросы требуют ключ (заголовок X-Key) — он создаётся при установке и
показывается вам в конце install.sh. Без ключа API отвечает 401.
"""
import hmac
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def serve(bot, port, key):
    class Handler(BaseHTTPRequestHandler):
        def _send(self, code, body):
            data = json.dumps(body, ensure_ascii=False, default=str).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "X-Key, Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _authorized(self):
            given = self.headers.get("X-Key", "")
            if key and hmac.compare_digest(given, key):
                return True
            self._send(401, {"error": "Неверный ключ бота"})
            return False

        def do_OPTIONS(self):
            self._send(204, {})

        def do_GET(self):
            if self.path.rstrip("/") == "/api/health":
                return self._send(200, {"ok": True})
            if self.path.rstrip("/") != "/api/status":
                return self._send(404, {"error": "нет такого адреса"})
            if self._authorized():
                self._send(200, bot.status())

        def do_POST(self):
            if not self._authorized():
                return
            action = self.path.rstrip("/").rsplit("/", 1)[-1]
            if action not in ("pause", "resume", "close_all"):
                return self._send(404, {"error": "нет такого действия"})
            self._send(200, bot.command(action))

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
