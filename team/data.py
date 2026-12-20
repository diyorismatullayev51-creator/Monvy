"""Агент «Данные»: свечи с Twelve Data (бесплатный тариф: золото, биткоин, QQQ)."""
import numpy as np
import pandas as pd
import requests

import config


def fetch_candles(symbol: str) -> pd.DataFrame:
    if config.MOCK:
        return mock_candles(symbol, config.CANDLES)
    if not config.TWELVEDATA_API_KEY:
        raise RuntimeError("Нет TWELVEDATA_API_KEY в .env")
    r = requests.get(
        "https://api.twelvedata.com/time_series",
        params={
            "symbol": symbol,
            "interval": config.INTERVAL,
            "outputsize": config.CANDLES,
            "apikey": config.TWELVEDATA_API_KEY,
            "order": "ASC",
        },
        timeout=30,
    )
    js = r.json()
    if js.get("status") == "error" or "values" not in js:
        raise RuntimeError(f"Twelve Data ({symbol}): {js.get('message', js)}")
    df = pd.DataFrame(js["values"])
    df["time"] = pd.to_datetime(df["datetime"])
    for c in ("open", "high", "low", "close"):
        df[c] = df[c].astype(float)
    return df[["time", "open", "high", "low", "close"]].reset_index(drop=True)


def mock_candles(symbol: str, n: int, seed: int | None = None) -> pd.DataFrame:
    """Случайное блуждание — только для теста без ключей."""
    m = config.MARKETS[symbol]
    rng = np.random.default_rng(seed)
    close = np.maximum(m["base"] * 0.3, m["base"] + np.cumsum(rng.normal(m["vol"] * 0.02, m["vol"], n)))
    open_ = np.r_[close[0], close[:-1]]
    spread = np.abs(rng.normal(0, m["vol"] * 0.6, n))
    high = np.maximum(open_, close) + spread
    low = np.minimum(open_, close) - spread
    time = pd.date_range(end=pd.Timestamp.utcnow().floor("h").tz_localize(None), periods=n, freq="4h")
    return pd.DataFrame({"time": time, "open": open_, "high": high, "low": low, "close": close})
