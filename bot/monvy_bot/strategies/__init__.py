"""Реестр стратегий. Новая стратегия: файл в этой папке + строка в STRATEGIES."""
from .example_ema import ExampleEma

STRATEGIES = {
    ExampleEma.name: ExampleEma,
    # сюда добавим order_flow, ict, bank_manipulation
}


def build(config: dict) -> dict:
    """Создаёт включённые в config.yaml стратегии: {имя: объект}."""
    out = {}
    for name, params in (config.get("strategies") or {}).items():
        params = params or {}
        if not params.get("enabled"):
            continue
        if name not in STRATEGIES:
            raise ValueError(f"Неизвестная стратегия в config.yaml: {name}")
        out[name] = STRATEGIES[name](params)
    return out
