"""Monvy агент: Бык и Медведь спорят, Судья читает всё и решает (идея из TradingAgents).
Каждый следующий агент получает отчёты предыдущих."""
import json
import re

import config

BULL_PROMPT = """Ты — агент «Бык» в команде Monvy агента по рынку {market} ({symbol}, таймфрейм {interval}).
Вот отчёт теханалитика (JSON):
{tech}

Найди самые сильные аргументы ЗА покупку прямо сейчас, опираясь только на эти цифры.
Если аргументов мало — честно скажи. Ответ: 3–5 коротких пунктов на русском."""

BEAR_PROMPT = """Ты — агент «Медведь» в команде Monvy агента по рынку {market} ({symbol}, таймфрейм {interval}).
Отчёт теханалитика (JSON):
{tech}

Аргументы «Быка»:
{bull}

Найди самые сильные аргументы ЗА продажу или против покупки, и опровергни слабые пункты Быка.
Ответ: 3–5 коротких пунктов на русском."""

JUDGE_PROMPT = """Ты — «Судья», главный трейдер Monvy агента по рынку {market} ({symbol}, {interval}).
Прочитай всё:

ТЕХАНАЛИТИК:
{tech}

БЫК:
{bull}

МЕДВЕДЬ:
{bear}

Правила: не торгуй против тренда EMA50/EMA200 без очень сильной причины; если аргументы
примерно равны или рынок в боковике — выбирай WAIT. Лучше пропустить сделку, чем войти плохо.

Ответь СТРОГО одним JSON без текста вокруг:
{{"decision": "BUY" | "SELL" | "WAIT", "confidence": 0-100, "reason": "2–3 предложения на русском"}}"""


def _claude(prompt: str, max_tokens=600) -> str:
    import anthropic
    client = anthropic.Anthropic(api_key=config.ANTHROPIC_API_KEY)
    msg = client.messages.create(
        model=config.CLAUDE_MODEL,
        max_tokens=max_tokens,
        messages=[{"role": "user", "content": prompt}],
    )
    return "".join(b.text for b in msg.content if b.type == "text").strip()


def _parse_judge(text: str) -> dict:
    m = re.search(r"\{.*\}", text, re.S)
    try:
        js = json.loads(m.group(0)) if m else {}
    except json.JSONDecodeError:
        js = {}
    decision = str(js.get("decision", "WAIT")).upper()
    if decision not in ("BUY", "SELL", "WAIT"):
        decision = "WAIT"
    try:
        conf = max(0, min(100, int(js.get("confidence", 0))))
    except (TypeError, ValueError):
        conf = 0
    return {"decision": decision, "confidence": conf, "reason": str(js.get("reason", text[:300]))}


def run_team(symbol: str, tech: dict) -> dict:
    if config.MOCK:
        return _mock_team(tech)
    if not config.ANTHROPIC_API_KEY:
        raise RuntimeError("Нет ANTHROPIC_API_KEY в .env")
    t = json.dumps(tech, ensure_ascii=False, indent=1)
    ctx = {"interval": config.INTERVAL, "symbol": symbol, "market": config.MARKETS[symbol]["name"], "tech": t}
    bull = _claude(BULL_PROMPT.format(**ctx))
    bear = _claude(BEAR_PROMPT.format(**ctx, bull=bull))
    judge = _parse_judge(_claude(JUDGE_PROMPT.format(**ctx, bull=bull, bear=bear), 300))
    return {"bull": bull, "bear": bear, **judge}


def _mock_team(tech: dict) -> dict:
    """Агенты на правилах — чтобы проверить сайт без ключа Claude."""
    up, down = tech["trend"] == "вверх", tech["trend"] == "вниз"
    rsi = tech["rsi14"]
    bull_macd = tech["macd"] in ("выше сигнальной", "бычье пересечение")
    bear_macd = tech["macd"] in ("ниже сигнальной", "медвежье пересечение")
    if up and 40 <= rsi <= 65 and bull_macd:
        d, conf = "BUY", 65
    elif down and 35 <= rsi <= 60 and bear_macd:
        d, conf = "SELL", 65
    else:
        d, conf = "WAIT", 40
    return {
        "bull": f"- Тренд: {tech['trend']}\n- RSI {rsi}\n- MACD {tech['macd']}",
        "bear": f"- Сопротивление {tech['resistance_50']}\n- Волатильность ATR {tech['atr14']}",
        "decision": d,
        "confidence": conf,
        "reason": f"[Тестовый режим] Тренд {tech['trend']}, RSI {rsi}, MACD {tech['macd']}.",
    }
