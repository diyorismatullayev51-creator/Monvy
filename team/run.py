"""Один запуск Monvy агента по всем рынкам.
Цепочка: Данные → Теханалитик → Бык → Медведь → Судья → Риск-менеджер → Журнал.
Запуск:  python team/run.py          (MOCK=1 — тест без ключей)
"""
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import config  # noqa: E402
import journal  # noqa: E402
from agents import run_team  # noqa: E402
from data import fetch_candles  # noqa: E402
from indicators import technical_report  # noqa: E402
from risk import risk_plan  # noqa: E402


def run_market(j: dict, symbol: str, force=False) -> dict:
    df = fetch_candles(symbol)
    df_closed = df.iloc[:-1] if not config.MOCK else df  # последняя свеча ещё формируется
    journal.update_outcomes(j, symbol, df)

    tech = technical_report(df_closed)
    if not force and journal.already_have(j, symbol, tech["time"]):
        return {"skipped": "эта свеча уже разобрана"}
    if not force and journal.has_open(j, symbol):
        return {"skipped": "есть открытый сигнал"}  # одна сделка на рынок, ИИ не тратится

    team = run_team(symbol, tech)
    plan = risk_plan(symbol, team["decision"], tech["price"], tech["atr14"])
    if plan.get("warning"):
        team["reason"] += " ⚠ " + plan.pop("warning")
    sid = journal.add_signal(j, symbol, tech, team, plan)
    return {"id": sid, "decision": team["decision"], "confidence": team["confidence"], **plan}


def main(force=False):
    j = journal.load()
    missing = [] if config.MOCK else [k for k in ("TWELVEDATA_API_KEY", "ANTHROPIC_API_KEY")
                                      if not getattr(config, k)]
    run = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "markets": {}}
    if missing:
        run["error"] = "Нет ключей в секретах GitHub: " + ", ".join(missing)
    else:
        for s in config.SYMBOLS:
            try:
                run["markets"][s] = run_market(j, s, force)
            except Exception as e:  # ошибка одного рынка не мешает остальным
                run["markets"][s] = {"error": str(e)[:300]}
    j["last_run"] = run
    journal.save(j)
    print(run)


if __name__ == "__main__":
    main(force="--force" in sys.argv)
