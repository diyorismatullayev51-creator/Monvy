"""Настройки Monvy агента (команда: теханалитик, бык, медведь, судья, риск-менеджер).
Ключи берутся из секретов GitHub: ANTHROPIC_API_KEY, TWELVEDATA_API_KEY."""
import os
from pathlib import Path


def _get(name, default=""):
    return os.environ.get(name) or default


# Рынки. contract = сколько $ даёт движение цены на $1 при объёме 1 лот.
# Проверь у своего брокера: у CFD бывают другие размеры контракта.
MARKETS = {
    "XAU/USD": {"name": "Золото", "contract": 100, "min_lot": 0.01, "lot_step": 0.01, "unit": "лот",
                "base": 2600, "vol": 12},
    "BTC/USD": {"name": "Биткоин", "contract": 1, "min_lot": 0.001, "lot_step": 0.001, "unit": "BTC",
                "base": 95000, "vol": 900},
    # Nasdaq-100 через фонд QQQ: он есть на бесплатном тарифе Twelve Data. Объём = число акций.
    "QQQ": {"name": "Nasdaq-100 (QQQ)", "contract": 1, "min_lot": 1, "lot_step": 1, "unit": "акций",
            "base": 520, "vol": 3},
}
SYMBOLS = [s.strip() for s in _get("SYMBOLS", ",".join(MARKETS)).split(",") if s.strip() in MARKETS]

INTERVAL = _get("INTERVAL", "4h")            # 1h, 4h, 1day
CANDLES = int(_get("CANDLES", "300"))
RUN_EVERY_MINUTES = int(_get("RUN_EVERY_MINUTES", "240"))

TWELVEDATA_API_KEY = _get("TWELVEDATA_API_KEY")
ANTHROPIC_API_KEY = _get("ANTHROPIC_API_KEY")
CLAUDE_MODEL = _get("CLAUDE_MODEL", "claude-sonnet-5-5")

# MOCK=1 — без ключей: тестовые цены и агенты на правилах (для проверки)
MOCK = _get("MOCK", "0") == "1"

DEPOSIT = float(_get("DEPOSIT", "1000"))     # депозит в $
RISK_PCT = float(_get("RISK_PCT", "1"))      # риск на сделку, %
ATR_SL_MULT = float(_get("ATR_SL_MULT", "1.5"))
RR = float(_get("RR", "2"))                  # тейк = RR * стоп

# Куда писать журнал: ветка agent-data (её читает сайт)
DATA_DIR = Path(_get("MONVY_DATA_DIR", str(Path(__file__).with_name("data"))))
JOURNAL = DATA_DIR / "team.json"
KEEP_SIGNALS = int(_get("KEEP_SIGNALS", "300"))
