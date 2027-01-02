"""Брокеры: MT5 (через терминал в Docker) и бумажная торговля (симуляция на данных Binance).

У обоих одинаковые методы, поэтому остальной код не знает, с кем работает.
"""
import json
import math
import time
import urllib.request

TF_MT5 = {"1m": 1, "5m": 5, "15m": 15, "30m": 30, "1h": 16385, "4h": 16388, "1d": 16408}
TF_SEC = {"1m": 60, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400}


class BrokerError(Exception):
    pass


# ─────────────────────────────────────────────────────────────
#  MetaTrader 5
#  Терминал работает в контейнере gmag11/metatrader5_vnc, внутри него — RPyC-сервер.
#  Мы шлём туда короткие выражения Python и получаем ответ в JSON: так не зависим
#  от версий numpy и mt5linux по разные стороны.
# ─────────────────────────────────────────────────────────────
class MT5Broker:
    kind = "mt5"

    def __init__(self, host="mt5", port=8001, magic=770077, deviation=20):
        self.host, self.port, self.magic, self.deviation = host, port, magic, deviation
        self.conn = None
        self._spec = {}

    # ── соединение ──
    def connect(self):
        import rpyc  # импорт здесь, чтобы бумажный режим работал без rpyc
        try:
            self.conn = rpyc.classic.connect(self.host, self.port)
            self.conn.execute("import MetaTrader5 as mt5, json, time")
        except Exception as e:
            self.conn = None
            raise BrokerError(f"Нет связи с MT5 ({self.host}:{self.port}): {e}")
        if not self.conn.eval("mt5.initialize()"):
            err = self.conn.eval("str(mt5.last_error())")
            raise BrokerError(f"MT5 не запустился: {err}. Откройте терминал и войдите в счёт.")
        if not self._j("(lambda a: a._asdict() if a else None)(mt5.account_info())"):
            raise BrokerError("В MT5 не выполнен вход в счёт. Откройте терминал и войдите в демо-счёт Exness.")

    def ensure(self):
        if self.conn is None:
            self.connect()
        try:
            self.conn.eval("1")
        except Exception:
            self.conn = None
            self.connect()

    def _j(self, expr):
        """Выполнить выражение в терминале и вернуть результат как обычные данные Python."""
        try:
            return json.loads(self.conn.eval(f"json.dumps({expr}, default=str)"))
        except Exception as e:
            self.conn = None
            raise BrokerError(f"Ошибка запроса к MT5: {e}")

    # ── данные ──
    def account(self):
        a = self._j("(lambda a: a._asdict() if a else None)(mt5.account_info())")
        if not a:
            raise BrokerError("Нет данных счёта: войдите в счёт в терминале MT5.")
        mode = {0: "demo", 1: "contest", 2: "real"}.get(a.get("trade_mode"), "?")
        return {
            "login": a.get("login"), "server": a.get("server"), "currency": a.get("currency"),
            "balance": a.get("balance"), "equity": a.get("equity"), "profit": a.get("profit"),
            "margin_free": a.get("margin_free"), "leverage": a.get("leverage"), "mode": mode,
        }

    def candles(self, symbol, tf, count=300):
        self._select(symbol)
        rows = self._j(
            f"(lambda r: [[int(x['time']), float(x['open']), float(x['high']), float(x['low']), float(x['close']), float(x['tick_volume'])] for x in r] if r is not None else None)"
            f"(mt5.copy_rates_from_pos({symbol!r}, {TF_MT5[tf]}, 0, {int(count)}))"
        )
        if not rows:
            raise BrokerError(f"Нет свечей по {symbol}. Проверьте имя символа в MT5 (на Exness часто с буквой m: XAUUSDm).")
        return [dict(time=r[0], open=r[1], high=r[2], low=r[3], close=r[4], volume=r[5]) for r in rows]

    def _select(self, symbol):
        if symbol not in self._spec:
            if not self._j(f"mt5.symbol_select({symbol!r}, True)"):
                raise BrokerError(f"Символ {symbol} не найден в MT5.")
            self._spec[symbol] = None

    def spec(self, symbol):
        self._select(symbol)
        if not self._spec.get(symbol):
            s = self._j(f"(lambda s: s._asdict() if s else None)(mt5.symbol_info({symbol!r}))")
            if not s:
                raise BrokerError(f"Нет параметров символа {symbol}.")
            self._spec[symbol] = {
                "digits": s["digits"], "point": s["point"],
                "tick_size": s["trade_tick_size"], "tick_value": s["trade_tick_value"],
                "vol_min": s["volume_min"], "vol_max": s["volume_max"], "vol_step": s["volume_step"],
                "stops_level": s["trade_stops_level"] * s["point"], "filling": s["filling_mode"],
            }
        return self._spec[symbol]

    def price(self, symbol):
        t = self._j(f"(lambda t: t._asdict() if t else None)(mt5.symbol_info_tick({symbol!r}))")
        if not t:
            raise BrokerError(f"Нет цены по {symbol}.")
        return {"bid": t["bid"], "ask": t["ask"]}

    def gold_tick(self, symbol):
        """Read a tick without starting MT5 or changing the order path."""
        if self.conn is None:
            return None
        t = self._j(
            f"(lambda t, s: [t.bid, t.ask, getattr(t, 'time_msc', 0) or t.time * 1000, s.digits]"
            f" if t and s else None)(mt5.symbol_info_tick({symbol!r}), mt5.symbol_info({symbol!r}))"
        )
        if not t:
            return None
        bid, ask, tick_at, digits = t
        if not (0 < bid <= ask and math.isfinite(ask) and 0 < tick_at <= time.time() * 1000 + 5000):
            return None
        return {"source": "mt5", "symbol": symbol, "bid": bid, "ask": ask,
                "tickAt": int(tick_at), "digits": int(digits)}

    def positions(self):
        rows = self._j("[p._asdict() for p in (mt5.positions_get() or [])]")
        return [{
            "ticket": p["ticket"], "symbol": p["symbol"], "side": "buy" if p["type"] == 0 else "sell",
            "volume": p["volume"], "open_price": p["price_open"], "price": p["price_current"],
            "sl": p["sl"], "tp": p["tp"], "profit": p["profit"] + p.get("swap", 0),
            "time": p["time"], "comment": p["comment"], "bot": p["magic"] == self.magic,
        } for p in rows]

    def history(self, days=30):
        now = int(time.time())
        deals = self._j(f"[d._asdict() for d in (mt5.history_deals_get({now - days * 86400}, {now + 86400}) or [])]")
        trades = {}
        for d in deals:
            if d["type"] not in (0, 1):          # только покупки/продажи, без пополнений
                continue
            t = trades.setdefault(d["position_id"], {"ticket": d["position_id"], "symbol": d["symbol"], "profit": 0.0, "volume": 0.0})
            t["profit"] += d["profit"] + d.get("commission", 0) + d.get("swap", 0)
            if d["entry"] == 0:                   # вход
                t.update(side="buy" if d["type"] == 0 else "sell", open_time=d["time"], open_price=d["price"],
                         volume=d["volume"], comment=d["comment"], bot=d["magic"] == self.magic)
            else:                                 # выход
                t.update(close_time=d["time"], close_price=d["price"],
                         reason={4: "стоп", 5: "тейк"}.get(d["reason"], "закрыта"))
        done = [t for t in trades.values() if "close_time" in t and "open_time" in t]
        return sorted(done, key=lambda t: t["close_time"], reverse=True)

    # ── торговля ──
    def _filling(self, symbol):
        f = self.spec(symbol)["filling"]
        return 1 if f & 2 else 0 if f & 1 else 2      # IOC, FOK или RETURN — что разрешает брокер

    def _send(self, req):
        r = self._j(f"(lambda r: r._asdict() if r else {{'retcode': -1, 'comment': str(mt5.last_error())}})(mt5.order_send({req!r}))")
        ok = r.get("retcode") == 10009
        return {"ok": ok, "ticket": r.get("order"), "price": r.get("price"),
                "message": "исполнено" if ok else f"код {r.get('retcode')}: {r.get('comment')}"}

    def open(self, symbol, side, volume, sl, tp, comment):
        p = self.price(symbol)
        d = self.spec(symbol)["digits"]
        return self._send({
            "action": 1, "symbol": symbol, "volume": float(volume), "type": 0 if side == "buy" else 1,
            "price": p["ask"] if side == "buy" else p["bid"], "sl": round(sl, d), "tp": round(tp, d),
            "deviation": self.deviation, "magic": self.magic, "comment": comment[:31],
            "type_time": 0, "type_filling": self._filling(symbol),
        })

    def close(self, pos):
        p = self.price(pos["symbol"])
        return self._send({
            "action": 1, "symbol": pos["symbol"], "volume": float(pos["volume"]), "position": int(pos["ticket"]),
            "type": 1 if pos["side"] == "buy" else 0, "price": p["bid"] if pos["side"] == "buy" else p["ask"],
            "deviation": self.deviation, "magic": self.magic, "comment": "monvy close",
            "type_time": 0, "type_filling": self._filling(pos["symbol"]),
        })

    def sync(self):
        pass


# ─────────────────────────────────────────────────────────────
#  Бумажная торговля: те же действия, но сделки только в памяти бота.
#  Цены — бесплатные свечи Binance. Работает на любом сервере, без MT5.
# ─────────────────────────────────────────────────────────────
class PaperBroker:
    kind = "paper"
    REST = "https://data-api.binance.vision/api/v3/klines"

    def __init__(self, store, balance=10000.0, data_map=None):
        self.store = store                 # Journal: здесь хранятся позиции и счёт
        self.data_map = data_map or {}     # символ бота → символ Binance
        if "paper" not in store.data:
            store.data["paper"] = {"balance": float(balance), "positions": [], "history": [], "next": 1}
            store.save()

    @property
    def s(self):
        return self.store.data["paper"]

    def connect(self):
        pass

    def ensure(self):
        pass

    def fetch(self, symbol, tf, count):
        url = f"{self.REST}?symbol={self.data_map.get(symbol, symbol)}&interval={tf}&limit={int(count)}"
        with urllib.request.urlopen(url, timeout=15) as r:
            return json.loads(r.read())

    def candles(self, symbol, tf, count=300):
        try:
            rows = self.fetch(symbol, tf, count)
        except Exception as e:
            raise BrokerError(f"Нет данных Binance по {symbol}: {e}")
        return [dict(time=int(k[0]) // 1000, open=float(k[1]), high=float(k[2]), low=float(k[3]),
                     close=float(k[4]), volume=float(k[5])) for k in rows]

    def spec(self, symbol):
        return {"digits": 2, "point": 0.01, "tick_size": 0.01, "tick_value": 0.01,
                "vol_min": 0.001, "vol_max": 1000, "vol_step": 0.001, "stops_level": 0}

    def price(self, symbol):
        c = self.candles(symbol, "1m", 1)[-1]["close"]
        return {"bid": c, "ask": c}

    def _mark(self, pos, price):
        k = 1 if pos["side"] == "buy" else -1
        return (price - pos["open_price"]) * k * pos["volume"]

    def account(self):
        profit = sum(p.get("profit", 0) for p in self.s["positions"])
        return {"login": "paper", "server": "Бумажная торговля", "currency": "USD", "balance": self.s["balance"],
                "equity": self.s["balance"] + profit, "profit": profit, "margin_free": None, "leverage": None, "mode": "paper"}

    def positions(self):
        return list(self.s["positions"])

    def history(self, days=30):
        return list(self.s["history"])

    def open(self, symbol, side, volume, sl, tp, comment):
        price = self.price(symbol)["ask"]
        t = self.s["next"]
        self.s["next"] += 1
        self.s["positions"].append({
            "ticket": t, "symbol": symbol, "side": side, "volume": volume, "open_price": price, "price": price,
            "sl": sl, "tp": tp, "profit": 0.0, "time": int(time.time()), "comment": comment, "bot": True,
        })
        self.store.save()
        return {"ok": True, "ticket": t, "price": price, "message": "исполнено (бумага)"}

    def _finish(self, pos, price, reason):
        self.s["positions"] = [p for p in self.s["positions"] if p["ticket"] != pos["ticket"]]
        pnl = self._mark(pos, price)
        self.s["balance"] += pnl
        self.s["history"].insert(0, {
            "ticket": pos["ticket"], "symbol": pos["symbol"], "side": pos["side"], "volume": pos["volume"],
            "open_time": pos["time"], "open_price": pos["open_price"], "close_time": int(time.time()),
            "close_price": price, "profit": pnl, "comment": pos["comment"], "reason": reason, "bot": True,
        })
        del self.s["history"][500:]

    def close(self, pos):
        price = self.price(pos["symbol"])["bid"]
        self._finish(pos, price, "закрыта вручную")
        self.store.save()
        return {"ok": True, "ticket": pos["ticket"], "price": price, "message": "закрыта"}

    def sync(self):
        """Проверяем по минутным свечам, не задело ли цену стоп или тейк."""
        changed = False
        for pos in list(self.s["positions"]):
            # Смотрим всё время с прошлой проверки: бот мог простоять дольше двух часов. Вдали хватает свечей крупнее
            since = max(pos["time"], pos.get("checked", 0))
            tf = next((t for t in ("1m", "5m", "15m", "1h") if (time.time() - since) / TF_SEC[t] < 990), "4h")
            count = min(1000, max(120, int((time.time() - since) / TF_SEC[tf]) + 3))
            bars = [b for b in self.candles(pos["symbol"], tf, count) if b["time"] + TF_SEC[tf] > since]
            hit = None
            for b in bars:
                if pos["side"] == "buy":
                    if b["low"] <= pos["sl"]: hit = (min(pos["sl"], b["open"]) if b["time"] > pos["time"] else pos["sl"], "стоп")
                    elif b["high"] >= pos["tp"]: hit = (pos["tp"], "тейк")
                else:
                    if b["high"] >= pos["sl"]: hit = (max(pos["sl"], b["open"]) if b["time"] > pos["time"] else pos["sl"], "стоп")
                    elif b["low"] <= pos["tp"]: hit = (pos["tp"], "тейк")
                if hit:
                    break
            if hit:
                self._finish(pos, hit[0], hit[1])
            elif bars:
                pos["price"] = bars[-1]["close"]
                pos["checked"] = bars[-1]["time"]
                pos["profit"] = self._mark(pos, pos["price"])
            changed = True
        if changed:
            self.store.save()
