"""Поддельный модуль MetaTrader5 для тестов: отвечает теми же структурами, что настоящий."""
from collections import namedtuple
import time

import numpy as np

Account = namedtuple("AccountInfo", "login trade_mode leverage balance profit equity margin_free currency server")
Symbol = namedtuple("SymbolInfo", "name digits point trade_tick_size trade_tick_value volume_min volume_max volume_step trade_stops_level filling_mode")
Tick = namedtuple("Tick", "time bid ask")
Position = namedtuple("TradePosition", "ticket time type magic volume price_open sl tp price_current swap profit symbol comment")
Deal = namedtuple("TradeDeal", "ticket order time type entry magic reason position_id volume price commission swap profit symbol comment")
Result = namedtuple("OrderSendResult", "retcode deal order volume price bid ask comment request_id retcode_external")

STATE = {"price": 2000.0, "positions": [], "deals": [], "next": 1000, "requests": [], "bars": None}


def initialize(*a, **k):
    return True


def last_error():
    return (1, "Success")


def account_info():
    pnl = sum(p.profit for p in STATE["positions"])
    return Account(12345678, 0, 200, 10000.0, pnl, 10000.0 + pnl, 9000.0, "USD", "Exness-MT5Trial")


def symbol_select(name, enable=True):
    return name in ("XAUUSDm",)


def symbol_info(name):
    # золото Exness: 1 лот = 100 унций, тик 0.001 стоит 0.1$
    return Symbol(name, 3, 0.001, 0.001, 0.1, 0.01, 200.0, 0.01, 0, 3)


def symbol_info_tick(name):
    p = STATE["price"]
    return Tick(int(time.time()), p - 0.1, p + 0.1)


def copy_rates_from_pos(symbol, tf, start, count):
    bars = STATE["bars"]
    dt = np.dtype([("time", "<i8"), ("open", "<f8"), ("high", "<f8"), ("low", "<f8"), ("close", "<f8"),
                   ("tick_volume", "<u8"), ("spread", "<i4"), ("real_volume", "<u8")])
    return np.array([tuple(b) + (10, 0) for b in bars[-count:]], dtype=dt)


def positions_get(*a, **k):
    return tuple(STATE["positions"])


def history_deals_get(date_from, date_to, *a, **k):
    return tuple(STATE["deals"])


def order_send(req):
    STATE["requests"].append(req)
    STATE["next"] += 1
    t = STATE["next"]
    price = req["price"]
    if "position" in req:   # закрытие
        pos = next(p for p in STATE["positions"] if p.ticket == req["position"])
        STATE["positions"].remove(pos)
        STATE["deals"].append(Deal(t, t, int(time.time()), req["type"], 1, req["magic"], 3, pos.ticket, pos.volume, price, -0.5, 0, 12.5, pos.symbol, ""))
    else:
        STATE["positions"].append(Position(t, int(time.time()), req["type"], req["magic"], req["volume"], price, req["sl"], req["tp"], price, 0.0, 0.0, req["symbol"], req["comment"]))
        STATE["deals"].append(Deal(t, t, int(time.time()), req["type"], 0, req["magic"], 3, t, req["volume"], price, -0.5, 0, 0.0, req["symbol"], req["comment"]))
    return Result(10009, t, t, req["volume"], price, price, price, "Request executed", 0, 0)
