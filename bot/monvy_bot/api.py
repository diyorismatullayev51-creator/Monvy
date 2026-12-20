"""Небольшой HTTP API для сайта: статус бота, пауза, закрытие сделок.

Все запросы требуют ключ (заголовок X-Key) — он создаётся при установке и
показывается вам в конце install.sh. Без ключа API отвечает 401.
"""
import hmac
import json
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def _gold_tick(bot):
    """Only the configured terminal can choose the symbol. Never return a paper price."""
    if bot.broker.kind != "mt5":
        return 503, {"error": "mt5_unavailable"}
    configured = bot.cfg.get("quote_symbol")
    symbols = [configured] if configured is not None else [m.get("symbol") for m in bot.cfg.get("markets", [])]
    gold = {s for s in symbols if isinstance(s, str) and re.fullmatch(r"XAUUSD[\w.-]{0,12}", s, re.ASCII)}
    if len(gold) != 1:
        return 422, {"error": "configure_quote_symbol"}
    # The trading loop owns this connection. Skip an update if the loop is busy.
    if not bot.lock.acquire(blocking=False):
        return 503, {"error": "mt5_busy"}
    try:
        tick = bot.broker.gold_tick(next(iter(gold)))
        if tick is not None:
            return 200, tick
    except Exception:
        # Terminal errors may include private connection details.
        pass
    finally:
        bot.lock.release()
    return 503, {"error": "no_tick"}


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
            if self.path.rstrip("/") == "/api/quote":
                if self._authorized():
                    self._send(*_gold_tick(bot))
                return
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
