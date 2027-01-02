"""Главный цикл бота Monvy.

Каждые poll_seconds секунд:
  1. обновляем счёт и позиции;
  2. для каждого рынка из config.yaml смотрим, закрылась ли новая свеча;
  3. если да — спрашиваем включённые стратегии; на сигнал проверяем риск и входим.
"""
import os
import threading
import time
import traceback

import yaml

from . import api, risk
from .brokers import BrokerError, MT5Broker, PaperBroker
from .journal import Journal
from .strategies import build as build_strategies


class Bot:
    def __init__(self, cfg, journal):
        self.cfg = cfg
        self.j = journal
        self.lock = threading.RLock()
        self.strategies = build_strategies(cfg)
        self.broker = self._make_broker()
        self.snapshot = {"account": None, "positions": [], "history": []}
        self.error = None
        self.last_loop = None
        self.started = int(time.time())

    def _make_broker(self):
        kind = self.cfg.get("broker", "mt5")
        if kind == "paper":
            p = self.cfg.get("paper") or {}
            data_map = {m["symbol"]: m.get("data", m["symbol"]) for m in self.cfg.get("markets", [])}
            return PaperBroker(self.j, p.get("balance", 10000), data_map)
        m = self.cfg.get("mt5") or {}
        return MT5Broker(m.get("host", "mt5"), int(m.get("port", 8001)), int(m.get("magic", 770077)))

    # ── один проход цикла ──
    def step(self, trade=True):
        with self.lock:
            self.broker.ensure()
            self.broker.sync()
            account = self.broker.account()
            positions = self.broker.positions()
            self._day_reset(account["equity"])

            for m in self.cfg.get("markets", []):
                symbol, tf = m["symbol"], m.get("timeframe", "15m")
                names = [n for n in m.get("strategies", []) if n in self.strategies]
                if not names:
                    continue
                bars = self.broker.candles(symbol, tf, int(m.get("bars", 300)))
                closed = bars[:-1]                       # последняя свеча ещё формируется
                key = f"{symbol}|{tf}"
                last = self.j.data["last_bar"].get(key)
                if not closed or closed[-1]["time"] == last:
                    continue
                self.j.data["last_bar"][key] = closed[-1]["time"]
                self.j.save()
                if last is None or not trade:
                    continue                             # первый запуск: не входим по старым сигналам
                for name in names:
                    sig = self.strategies[name].on_bar(symbol, closed)
                    if sig:
                        self._handle(name, symbol, tf, sig, account, positions)
                        positions = self.broker.positions()

            self.snapshot = {"account": self.broker.account(), "positions": self.broker.positions(),
                             "history": self.broker.history(int(self.cfg.get("history_days", 30)))}
            self.error = None
            self.last_loop = int(time.time())

    def _day_reset(self, equity):
        today = time.strftime("%Y-%m-%d", time.gmtime())
        if self.j.data.get("day") != today:
            self.j.data["day"], self.j.data["day_equity"] = today, equity
            self.j.save()

    def _handle(self, name, symbol, tf, sig, account, positions):
        rec = dict(strategy=name, symbol=symbol, timeframe=tf, side=sig.side, sl=sig.sl, tp=sig.tp, reason=sig.reason)
        if self.j.data.get("paused"):
            return self.j.signal(**rec, status="пропущен", note="бот на паузе")
        if self.broker.kind == "mt5" and account.get("mode") != "demo":
            return self.j.signal(**rec, status="пропущен", note="счёт не демо: бот торгует только на демо")
        why = risk.check_entry(symbol, positions, self.cfg.get("risk", {}), self.j.data.get("day_equity"), account["equity"])
        if why:
            return self.j.signal(**rec, status="пропущен", note=why)
        price = self.broker.price(symbol)
        entry = price["ask"] if sig.side == "buy" else price["bid"]
        bad_side = (sig.side == "buy" and not sig.sl < entry < sig.tp) or (sig.side == "sell" and not sig.tp < entry < sig.sl)
        if bad_side:
            return self.j.signal(**rec, status="пропущен", note=f"цена {entry} уже вне стопа/тейка")
        r = self.cfg.get("risk", {})
        lots, note = risk.lot_size(account["equity"], float(r.get("percent", 0.5)), entry, sig.sl,
                                   self.broker.spec(symbol), r.get("max_lot"))
        if not lots:
            return self.j.signal(**rec, status="пропущен", note=note)
        res = self.broker.open(symbol, sig.side, lots, sig.sl, sig.tp, f"monvy {name}")
        self.j.signal(**rec, entry=res.get("price") or entry, volume=lots,
                      status="открыт" if res["ok"] else "ошибка", note=f"{note}; {res['message']}")
        self.j.event(f"{'Вход' if res['ok'] else 'Ошибка входа'}: {symbol} {sig.side} {lots} — {res['message']}",
                     "info" if res["ok"] else "error")

    # ── команды с сайта ──
    def command(self, action):
        with self.lock:
            if action in ("pause", "resume"):
                self.j.data["paused"] = action == "pause"
                self.j.save()
                self.j.event("Бот поставлен на паузу" if action == "pause" else "Бот снова торгует")
                return {"ok": True, "paused": self.j.data["paused"]}
            if action == "close_all":
                results = [self.broker.close(p) for p in self.broker.positions() if p.get("bot")]
                self.j.event(f"Закрыты все сделки бота: {len(results)}")
                return {"ok": all(r["ok"] for r in results), "closed": len(results)}

    # ── статус для сайта ──
    def status(self):
        hist = [t for t in self.snapshot["history"] if t.get("bot")]
        wins = [t for t in hist if t["profit"] > 0]
        return {
            "bot": {"broker": self.broker.kind, "paused": self.j.data.get("paused"), "error": self.error,
                    "last_loop": self.last_loop, "started": self.started, "now": int(time.time()),
                    "strategies": list(self.strategies),
                    "markets": [{"symbol": m["symbol"], "timeframe": m.get("timeframe", "15m"), "strategies": m.get("strategies", [])}
                                for m in self.cfg.get("markets", [])],
                    "risk": self.cfg.get("risk", {})},
            "account": self.snapshot["account"],
            "positions": self.snapshot["positions"],
            "history": self.snapshot["history"][:100],
            "stats": {"trades": len(hist), "wins": len(wins),
                      "winrate": round(len(wins) / len(hist) * 100, 1) if hist else None,
                      "pnl": round(sum(t["profit"] for t in hist), 2)},
            "signals": self.j.data["signals"][:50],
            "events": self.j.data["events"][:50],
        }

    def run(self):
        poll = float(self.cfg.get("poll_seconds", 5))
        self.j.event(f"Бот запущен: брокер {self.broker.kind}, стратегии: {', '.join(self.strategies) or 'нет включённых'}")
        while True:
            try:
                self.step()
            except BrokerError as e:
                if str(e) != self.error:
                    self.j.event(str(e), "error")
                self.error = str(e)
            except Exception as e:
                traceback.print_exc()
                self.error = f"Внутренняя ошибка: {e}"
            time.sleep(poll)


def main():
    cfg_path = os.environ.get("MONVY_CONFIG", "/app/config.yaml")
    with open(cfg_path) as f:
        cfg = yaml.safe_load(f)
    data_dir = os.environ.get("MONVY_DATA", "/data")
    os.makedirs(data_dir, exist_ok=True)
    bot = Bot(cfg, Journal(os.path.join(data_dir, "journal.json")))
    key = os.environ.get("API_KEY", "")
    if len(key) < 16:
        raise SystemExit("API_KEY не задан или слишком короткий (нужно 16+ символов). Запустите install.sh.")
    api.serve(bot, int(os.environ.get("API_PORT", 8080)), key)
    bot.run()


if __name__ == "__main__":
    main()
