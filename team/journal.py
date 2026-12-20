"""Журнал Monvy агента в одном JSON (team.json в ветке agent-data). Сайт читает этот же файл.
Журнал сам отмечает, что сработало — тейк или стоп. Отсюда честный винрейт."""
import json
from datetime import datetime, timezone

import pandas as pd

import config


def load() -> dict:
    if config.JOURNAL.exists():
        try:
            return json.loads(config.JOURNAL.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            pass
    return {"signals": [], "next_id": 1}


def save(j: dict):
    j["signals"] = j["signals"][-config.KEEP_SIGNALS:]
    j["updated_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    j["interval"] = config.INTERVAL
    j["rr"] = config.RR
    j["markets"] = [{"symbol": s, "name": config.MARKETS[s]["name"], "unit": config.MARKETS[s]["unit"]}
                    for s in config.SYMBOLS]
    j["stats"] = {s: stats(j, s) for s in config.SYMBOLS}
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = config.JOURNAL.with_suffix(".tmp")
    tmp.write_text(json.dumps(j, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(config.JOURNAL)


def add_signal(j: dict, symbol: str, tech: dict, team: dict, plan: dict) -> int:
    sid = j["next_id"]
    j["next_id"] += 1
    j["signals"].append({
        "id": sid,
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "candle_time": tech["time"], "symbol": symbol, "interval": config.INTERVAL,
        "decision": team["decision"], "confidence": team["confidence"], "reason": team["reason"],
        "entry": plan.get("entry", tech["price"]), "stop_loss": plan.get("stop_loss"),
        "take_profit": plan.get("take_profit"), "lot": plan.get("lot"), "risk_usd": plan.get("risk_usd"),
        "status": "OPEN" if plan else "NONE", "closed_at": None,
        "tech": tech, "bull": team["bull"], "bear": team["bear"],
    })
    return sid


def already_have(j, symbol, candle_time) -> bool:
    return any(s["symbol"] == symbol and s["candle_time"] == candle_time and s["interval"] == config.INTERVAL
               for s in j["signals"])


def has_open(j, symbol) -> bool:
    return any(s["symbol"] == symbol and s["status"] == "OPEN" for s in j["signals"])


def update_outcomes(j, symbol, df: pd.DataFrame):
    """Свечи ПОСЛЕ входа. Если в одной свече задеты и стоп, и тейк — считаем стоп (честно)."""
    for s in j["signals"]:
        if s["symbol"] != symbol or s["status"] != "OPEN":
            continue
        after = df[df["time"] > pd.Timestamp(s["candle_time"])]
        for _, k in after.iterrows():
            if s["decision"] == "BUY":
                hit_sl, hit_tp = k["low"] <= s["stop_loss"], k["high"] >= s["take_profit"]
            else:
                hit_sl, hit_tp = k["high"] >= s["stop_loss"], k["low"] <= s["take_profit"]
            if hit_sl or hit_tp:
                s["status"] = "LOSS" if hit_sl else "WIN"
                s["closed_at"] = str(k["time"])
                break


def stats(j, symbol):
    rows = [s for s in j["signals"] if s["symbol"] == symbol]
    wins = sum(s["status"] == "WIN" for s in rows)
    losses = sum(s["status"] == "LOSS" for s in rows)
    closed = wins + losses
    return {
        "wins": wins, "losses": losses, "open": sum(s["status"] == "OPEN" for s in rows), "closed": closed,
        "winrate_pct": round(wins / closed * 100, 1) if closed else None,
        "profit_R": round(wins * config.RR - losses, 2),
    }
