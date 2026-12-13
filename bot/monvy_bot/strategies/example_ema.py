"""ПРИМЕР стратегии — только чтобы проверить, что бот работает от начала до конца.

Это не торговая система. Пересечение двух EMA: быстрая пересекла медленную снизу
вверх — покупка, сверху вниз — продажа. Стоп = ATR × atr_mult, тейк = стоп × rr.
Включайте только на демо-счёте.
"""
from .base import Strategy, Signal, ema, atr


class ExampleEma(Strategy):
    name = "example_ema"

    def on_bar(self, symbol, candles):
        fast_n = int(self.params.get("fast", 9))
        slow_n = int(self.params.get("slow", 21))
        if len(candles) < slow_n + 2:
            return None
        closes = [c["close"] for c in candles]
        fast, slow = ema(closes, fast_n), ema(closes, slow_n)
        crossed_up = fast[-2] <= slow[-2] and fast[-1] > slow[-1]
        crossed_down = fast[-2] >= slow[-2] and fast[-1] < slow[-1]
        if not (crossed_up or crossed_down):
            return None

        price = closes[-1]
        stop = atr(candles) * float(self.params.get("atr_mult", 1.5))
        rr = float(self.params.get("rr", 2))
        if crossed_up:
            return Signal("buy", price - stop, price + stop * rr, f"EMA{fast_n} пересекла EMA{slow_n} вверх")
        return Signal("sell", price + stop, price - stop * rr, f"EMA{fast_n} пересекла EMA{slow_n} вниз")
