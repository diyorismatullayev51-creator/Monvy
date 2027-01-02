"""Тесты бота без интернета и без настоящего MT5.

  python -m unittest discover -s tests -v      (из папки bot)
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from monvy_bot import api, risk                       # noqa: E402
from monvy_bot.brokers import PaperBroker, MT5Broker  # noqa: E402
from monvy_bot.journal import Journal                 # noqa: E402
from monvy_bot.main import Bot                        # noqa: E402
from monvy_bot.strategies.base import ema             # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def trend_bars(n=60, start=2000.0, t0=1_700_000_000, step=900):
    """Плавное снижение: быстрая EMA ниже медленной."""
    return [[t0 + i * step, start - i * 0.5, start - i * 0.5 + 0.3, start - i * 0.5 - 0.6, start - (i + 1) * 0.5, 100]
            for i in range(n)]


def with_jump(bars, jump=40.0, step=900):
    """Добавляет закрытую свечу с резким ростом (пересечение EMA вверх) и формирующуюся свечу."""
    t, c = bars[-1][0], bars[-1][4]
    up = [t + step, c, c + jump + 1, c - 0.2, c + jump, 500]
    forming = [t + 2 * step, c + jump, c + jump + 0.5, c + jump - 0.5, c + jump, 10]
    return bars + [up, forming]


CFG = {
    "risk": {"percent": 1, "max_positions": 3, "one_per_symbol": True, "daily_loss_percent": 3, "max_lot": 5},
    "markets": [{"symbol": "XAUUSDm", "data": "PAXGUSDT", "timeframe": "15m", "strategies": ["example_ema"]}],
    "strategies": {"example_ema": {"enabled": True, "fast": 9, "slow": 21, "atr_mult": 1.5, "rr": 2}},
}


class RiskTests(unittest.TestCase):
    spec = {"tick_size": 0.001, "tick_value": 0.1, "vol_min": 0.01, "vol_max": 200, "vol_step": 0.01, "stops_level": 0}

    def test_lot_from_risk(self):
        # 1% от 10 000 = 100$; стоп 5$ на золоте = 500$ на лот → 0.2 лота
        lots, _ = risk.lot_size(10000, 1, 2000, 1995, self.spec)
        self.assertAlmostEqual(lots, 0.2)

    def test_lot_too_small(self):
        lots, why = risk.lot_size(100, 0.1, 2000, 1900, self.spec)
        self.assertEqual(lots, 0)
        self.assertIn("минимального лота", why)

    def test_limits(self):
        pos = [{"symbol": "XAUUSDm", "bot": True}]
        self.assertIn("уже есть", risk.check_entry("XAUUSDm", pos, {}, 10000, 10000))
        self.assertIn("дневной лимит", risk.check_entry("BTCUSDm", [], {"daily_loss_percent": 3}, 10000, 9600))
        self.assertIsNone(risk.check_entry("BTCUSDm", pos, {}, 10000, 9990))


class PaperTests(unittest.TestCase):
    def test_signal_open_and_take_profit(self):
        tmp = tempfile.mkdtemp()
        cfg = dict(CFG, broker="paper", paper={"balance": 10000})
        bot = Bot(cfg, Journal(os.path.join(tmp, "j.json")))
        feed = {"bars": trend_bars()}

        def fake_fetch(symbol, tf, count):
            bars = feed["bars"]
            return [[b[0] * 1000, str(b[1]), str(b[2]), str(b[3]), str(b[4]), str(b[5])] for b in bars[-count:]]

        bot.broker.fetch = fake_fetch
        bot.step()                                   # первый проход: только запоминает свечу
        self.assertEqual(bot.status()["positions"], [])

        feed["bars"] = with_jump(feed["bars"])
        closes = [b[4] for b in feed["bars"][:-1]]
        self.assertGreater(ema(closes, 9)[-1], ema(closes, 21)[-1])
        bot.step()
        st = bot.status()
        self.assertEqual(len(st["positions"]), 1, st["signals"])
        pos = st["positions"][0]
        self.assertEqual(pos["side"], "buy")
        self.assertEqual(st["signals"][0]["status"], "открыт")

        # цена улетает выше тейка → сделка закрывается по тейку
        t = int(time.time())
        feed["bars"] = feed["bars"] + [[t, pos["tp"], pos["tp"] + 5, pos["tp"] - 1, pos["tp"] + 4, 50]]
        bot.step()
        st = bot.status()
        self.assertEqual(st["positions"], [])
        self.assertEqual(st["history"][0]["reason"], "тейк")
        self.assertGreater(st["stats"]["pnl"], 0)
        self.assertEqual(st["stats"]["winrate"], 100.0)

        # повтор того же бара не даёт второго входа
        bot.step()
        self.assertEqual(len([s for s in bot.status()["signals"] if s["status"] == "открыт"]), 1)


class SafetyTests(unittest.TestCase):
    def test_real_account_is_refused(self):
        bot = Bot(dict(CFG, broker="paper"), Journal(os.path.join(tempfile.mkdtemp(), "j.json")))
        bot.broker.kind = "mt5"
        sig = type("S", (), dict(side="buy", sl=1990, tp=2020, reason="тест"))()
        for mode in ("real", "contest", "?"):
            bot._handle("x", "XAUUSDm", "15m", sig, {"mode": mode, "equity": 1000}, [])
            self.assertIn("не демо", bot.j.data["signals"][0]["note"])
        self.assertEqual(bot.broker.positions(), [])

    def paper(self, age, bars):
        b = PaperBroker(Journal(os.path.join(tempfile.mkdtemp(), "j.json")))
        now = int(time.time())
        b.s["positions"].append(dict(ticket=1, symbol="X", side="buy", volume=1, open_price=2000, price=2000, sl=1990,
                                     tp=2100, profit=0.0, time=now - age, comment="", bot=True))
        sec = {"1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400}
        b.fetch = lambda s, tf, n: [[(now - (n - 1 - i) * sec[tf]) * 1000, *bars(now - (n - 1 - i) * sec[tf] - (now - age)), 1] for i in range(n)]
        b.sync()
        return b.history()

    def test_stop_found_after_long_downtime(self):
        # стоп задет на третьем часу, бот не работал пять часов
        h = self.paper(5 * 3600, lambda t: (2000, 2001, 1985 if 7200 < t < 7300 else 1999, 2000))
        self.assertEqual((h[0]["reason"], h[0]["close_price"]), ("стоп", 1990))

    def test_gap_closes_at_open(self):
        h = self.paper(1800, lambda t: (1970, 1971, 1969, 1970) if t > 600 else (2000, 2001, 1999, 2000))
        self.assertEqual(h[0]["close_price"], 1970)


class ApiTests(unittest.TestCase):
    def test_key_required_and_pause(self):
        tmp = tempfile.mkdtemp()
        bot = Bot(dict(CFG, broker="paper"), Journal(os.path.join(tmp, "j.json")))
        port = free_port()
        api.serve(bot, port, "k" * 20)
        base = f"http://127.0.0.1:{port}/api"

        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(base + "/status")
        self.assertEqual(e.exception.code, 401)

        req = urllib.request.Request(base + "/pause", method="POST", headers={"X-Key": "k" * 20})
        self.assertTrue(json.loads(urllib.request.urlopen(req).read())["paused"])
        req = urllib.request.Request(base + "/status", headers={"X-Key": "k" * 20})
        body = json.loads(urllib.request.urlopen(req).read())
        self.assertTrue(body["bot"]["paused"])
        self.assertEqual(body["bot"]["broker"], "paper")


class MT5Tests(unittest.TestCase):
    """Бот ↔ RPyC ↔ поддельный MetaTrader5 — тот же путь, что с настоящим терминалом."""

    @classmethod
    def setUpClass(cls):
        cls.port = free_port()
        env = dict(os.environ, PYTHONPATH=os.path.join(HERE, "fake_mt5"))
        code = ("from rpyc.utils.server import ThreadedServer; from rpyc import SlaveService; "
                f"ThreadedServer(SlaveService, hostname='127.0.0.1', port={cls.port}).start()")
        cls.server = subprocess.Popen([sys.executable, "-c", code], env=env)
        for _ in range(50):
            try:
                socket.create_connection(("127.0.0.1", cls.port), 0.2).close()
                break
            except OSError:
                time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.server.terminate()

    def test_full_cycle(self):
        import rpyc
        ctl = rpyc.classic.connect("127.0.0.1", self.port)
        ctl.execute("import MetaTrader5 as mt5")
        bars = trend_bars()
        ctl.execute(f"mt5.STATE['bars'] = {bars!r}; mt5.STATE['price'] = {bars[-1][4]}")

        tmp = tempfile.mkdtemp()
        cfg = dict(CFG, broker="mt5", mt5={"host": "127.0.0.1", "port": self.port, "magic": 770077})
        bot = Bot(cfg, Journal(os.path.join(tmp, "j.json")))
        bot.step()
        st = bot.status()
        self.assertEqual(st["account"]["login"], 12345678)
        self.assertEqual(st["account"]["mode"], "demo")

        bars = with_jump(bars)
        ctl.execute(f"mt5.STATE['bars'] = {bars!r}; mt5.STATE['price'] = {bars[-2][4]}")
        bot.step()
        st = bot.status()
        self.assertEqual(len(st["positions"]), 1, st["signals"])
        req = ctl.eval("mt5.STATE['requests'][-1]")
        self.assertEqual(req["type"], 0)                 # покупка
        self.assertEqual(req["magic"], 770077)
        self.assertEqual(req["type_filling"], 1)         # IOC разрешён символом
        self.assertLess(req["sl"], req["price"])
        self.assertGreater(req["tp"], req["price"])
        self.assertGreaterEqual(req["volume"], 0.01)

        res = bot.command("close_all")
        self.assertEqual(res["closed"], 1)
        bot.step()
        st = bot.status()
        self.assertEqual(st["positions"], [])
        self.assertEqual(st["history"][0]["profit"], 11.5)   # 12.5 прибыль − 2×0.5 комиссия
        self.assertEqual(st["stats"]["trades"], 1)


if __name__ == "__main__":
    unittest.main()
