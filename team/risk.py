"""Агент «Риск-менеджер» (идея из claude-trading-skills): стоп, тейк и объём кодом, без ИИ."""
import math

import config


def _round_price(x: float) -> float:
    return round(x, 2)


def risk_plan(symbol: str, direction: str, price: float, atr: float) -> dict:
    m = config.MARKETS[symbol]
    stop_dist = atr * config.ATR_SL_MULT
    if direction == "BUY":
        sl, tp = price - stop_dist, price + stop_dist * config.RR
    elif direction == "SELL":
        sl, tp = price + stop_dist, price - stop_dist * config.RR
    else:
        return {}
    risk_usd = config.DEPOSIT * config.RISK_PCT / 100
    raw = risk_usd / (stop_dist * m["contract"])
    step = m["lot_step"]
    lot = max(m["min_lot"], math.floor(raw / step + 1e-9) * step)  # вниз, чтобы не превысить риск
    lot = round(lot, 6)
    real_risk = round(lot * stop_dist * m["contract"], 2)
    plan = {
        "entry": _round_price(price),
        "stop_loss": _round_price(sl),
        "take_profit": _round_price(tp),
        "risk_usd": real_risk,
        "lot": lot,
        "unit": m["unit"],
        "rr": config.RR,
    }
    if real_risk > risk_usd * 1.05:
        plan["warning"] = (f"Даже минимальный объём {m['min_lot']} {m['unit']} рискует ${real_risk} "
                           f"({real_risk / config.DEPOSIT * 100:.1f}% депозита) вместо {config.RISK_PCT}%")
    return plan
