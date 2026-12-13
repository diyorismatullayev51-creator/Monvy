"""Риск-менеджмент: размер лота от риска и проверки перед входом."""
import math


def lot_size(equity, risk_percent, entry, sl, spec, max_lot=None):
    """Лот, при котором стоп = risk_percent % от средств. Возвращает (лот, пояснение)."""
    stop = abs(entry - sl)
    if stop <= 0:
        return 0, "стоп равен цене входа"
    if spec.get("stops_level") and stop < spec["stops_level"]:
        return 0, f"стоп ближе минимума брокера ({spec['stops_level']})"
    risk_money = equity * risk_percent / 100
    loss_per_lot = stop / spec["tick_size"] * spec["tick_value"]
    if loss_per_lot <= 0:
        return 0, "нет данных о стоимости тика"
    raw = risk_money / loss_per_lot
    step = spec["vol_step"]
    lots = math.floor(raw / step + 1e-9) * step
    lots = min(lots, spec["vol_max"], max_lot or float("inf"))
    lots = round(lots, 8)
    if lots < spec["vol_min"]:
        return 0, f"риск {risk_money:.2f} мал для минимального лота {spec['vol_min']}"
    return lots, f"риск {risk_money:.2f} = {risk_percent}% от {equity:.2f}"


def check_entry(symbol, positions, risk_cfg, day_start_equity, equity):
    """Можно ли открывать новую сделку. Возвращает текст причины отказа или None."""
    bot_pos = [p for p in positions if p.get("bot")]
    if len(bot_pos) >= int(risk_cfg.get("max_positions", 3)):
        return "достигнут лимит открытых сделок"
    if risk_cfg.get("one_per_symbol", True) and any(p["symbol"] == symbol for p in bot_pos):
        return f"по {symbol} уже есть сделка"
    limit = float(risk_cfg.get("daily_loss_percent", 0) or 0)
    if limit and day_start_equity and (day_start_equity - equity) / day_start_equity * 100 >= limit:
        return f"дневной лимит убытка {limit}% достигнут"
    return None
