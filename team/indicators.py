"""Агент «Теханалитик» (идея из crypto-claude-desk): считает индикаторы кодом — бесплатно и мгновенно."""
import pandas as pd


def rsi(s: pd.Series, n=14):
    d = s.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    down = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / down)


def atr(df, n=14):
    pc = df["close"].shift()
    tr = pd.concat([df["high"] - df["low"], (df["high"] - pc).abs(), (df["low"] - pc).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False).mean()


def technical_report(df: pd.DataFrame) -> dict:
    c = df["close"]
    ema50, ema200 = c.ewm(span=50).mean(), c.ewm(span=200).mean()
    macd = c.ewm(span=12).mean() - c.ewm(span=26).mean()
    sig = macd.ewm(span=9).mean()
    mid, sd = c.rolling(20).mean(), c.rolling(20).std()
    a = atr(df)
    last = len(df) - 1
    price = float(c.iloc[-1])
    recent = df.iloc[-50:]

    trend = "вверх" if ema50.iloc[-1] > ema200.iloc[-1] and price > ema50.iloc[-1] else \
            "вниз" if ema50.iloc[-1] < ema200.iloc[-1] and price < ema50.iloc[-1] else "боковик"
    macd_cross = "бычье пересечение" if macd.iloc[-1] > sig.iloc[-1] and macd.iloc[-2] <= sig.iloc[-2] else \
                 "медвежье пересечение" if macd.iloc[-1] < sig.iloc[-1] and macd.iloc[-2] >= sig.iloc[-2] else \
                 ("выше сигнальной" if macd.iloc[-1] > sig.iloc[-1] else "ниже сигнальной")

    return {
        "time": str(df["time"].iloc[last]),
        "price": round(price, 2),
        "trend": trend,
        "ema50": round(float(ema50.iloc[-1]), 2),
        "ema200": round(float(ema200.iloc[-1]), 2),
        "rsi14": round(float(rsi(c).iloc[-1]), 1),
        "macd": macd_cross,
        "bollinger_upper": round(float((mid + 2 * sd).iloc[-1]), 2),
        "bollinger_lower": round(float((mid - 2 * sd).iloc[-1]), 2),
        "atr14": round(float(a.iloc[-1]), 2),
        "support_50": round(float(recent["low"].min()), 2),
        "resistance_50": round(float(recent["high"].max()), 2),
        "change_10_candles_pct": round(float((c.iloc[-1] / c.iloc[-11] - 1) * 100), 2),
    }
