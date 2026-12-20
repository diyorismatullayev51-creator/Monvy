"""Offline checks for the optional MT5 quote endpoint."""
import json
import threading
import unittest
import urllib.error
import urllib.request
from unittest.mock import Mock
from types import SimpleNamespace

from monvy_bot import api
from monvy_bot.brokers import MT5Broker


class QuoteTests(unittest.TestCase):
    def setUp(self):
        self.broker = MT5Broker('unused')
        # Match the fake MT5 harness. The call must never need order or account access.
        self.broker.conn = object()
        self.broker._j = Mock(return_value=[2390.123, 2390.288, 1730000000123, 3])
        self.bot = SimpleNamespace(cfg={'markets': [{'symbol': 'XAUUSDm'}, {'symbol': 'BTCUSDm'}]},
                                   broker=self.broker, lock=threading.Lock())

    def test_backend_returns_only_original_tick(self):
        status, data = api._gold_tick(self.bot)
        self.assertEqual((status, data), (200, {
            'source': 'mt5', 'symbol': 'XAUUSDm', 'bid': 2390.123, 'ask': 2390.288,
            'tickAt': 1730000000123, 'digits': 3,
        }))
        self.broker._j.assert_called_once()
        self.assertIn("mt5.symbol_info_tick('XAUUSDm')", self.broker._j.call_args.args[0])

    def test_multiple_symbols_need_explicit_choice(self):
        self.bot.cfg['markets'].append({'symbol': 'XAUUSDc'})
        self.assertEqual(api._gold_tick(self.bot)[0], 422)
        self.broker._j.assert_not_called()
        self.bot.cfg['quote_symbol'] = 'XAUUSDc'
        self.assertEqual(api._gold_tick(self.bot)[1]['symbol'], 'XAUUSDc')
        self.bot.cfg['quote_symbol'] = 'BTCUSD'
        self.assertEqual(api._gold_tick(self.bot)[0], 422)

    def test_busy_terminal_and_paper_do_not_supply_a_price(self):
        with self.bot.lock:
            self.assertEqual(api._gold_tick(self.bot)[0], 503)
        self.broker.kind = 'paper'
        self.assertEqual(api._gold_tick(self.bot)[0], 503)
        self.broker._j.assert_not_called()

    def test_stopped_broker_and_bad_ticks(self):
        for data in [None, [10, 9, 1000, 3], [0, 3, 1000, 3], [1, 2, 0, 2], [1, 2, 10**16, 3]]:
            self.broker._j.return_value = data
            self.assertEqual(api._gold_tick(self.bot)[0], 503)
        self.broker._j.side_effect = RuntimeError('private connection data')
        self.assertEqual(api._gold_tick(self.bot), (503, {'error': 'no_tick'}))
        self.assertFalse(self.bot.lock.locked())

    def test_endpoint_uses_existing_key(self):
        server = api.serve(self.bot, 0, 'local-test')
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        url = 'http://127.0.0.1:%d/api/quote' % server.server_port
        with self.assertRaises(urllib.error.HTTPError) as exc:
            urllib.request.urlopen(url, timeout=2)
        self.assertEqual(exc.exception.code, 401)
        self.broker._j.assert_not_called()
        req = urllib.request.Request(url, headers={'X-Key': 'local-test'})
        with urllib.request.urlopen(req, timeout=2) as resp:
            self.assertEqual(resp.headers['Cache-Control'], 'no-store')
            self.assertEqual(json.load(resp)['bid'], 2390.123)
