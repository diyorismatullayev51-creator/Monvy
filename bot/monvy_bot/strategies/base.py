"""Общий интерфейс стратегии.

Каждая стратегия получает закрытые свечи и возвращает сигнал или None.
Свеча — словарь: time (unix, сек), open, high, low, close, volume.
"""
from dataclasses import dataclass, field


@dataclass
class Signal:
    side: str              # "buy" или "sell"
    sl: float              # стоп-лосс (цена)
    tp: float              # тейк-профит (цена)
    reason: str = ""       # почему вход — видно на сайте
    extra: dict = field(default_factory=dict)


class Strategy:
    name = "base"

    def __init__(self, params: dict):
        self.params = params or {}

    def on_bar(self, symbol: str, candles: list) -> "Signal | None":
        raise NotImplementedError


# ── Вспомогательные расчёты, пригодятся стратегиям ──

def ema(values, length):
    k = 2 / (length + 1)
    out, cur = [], None
    for v in values:
        cur = v if cur is None else v * k + cur * (1 - k)
        out.append(cur)
    return out


def atr(candles, length=14):
    trs = []
    for i, c in enumerate(candles):
        prev = candles[i - 1]["close"] if i else c["close"]
        trs.append(max(c["high"] - c["low"], abs(c["high"] - prev), abs(c["low"] - prev)))
    return sum(trs[-length:]) / min(length, len(trs))
