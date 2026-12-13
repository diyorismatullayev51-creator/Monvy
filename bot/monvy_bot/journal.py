"""Журнал бота: состояние, сигналы и события. Хранится в файле, переживает перезапуск."""
import json
import os
import threading
import time


class Journal:
    def __init__(self, path):
        self.path = path
        self.lock = threading.RLock()
        self.data = {"paused": False, "signals": [], "events": [], "last_bar": {}, "day": None, "day_equity": None}
        if os.path.exists(path):
            with open(path) as f:
                self.data.update(json.load(f))

    def save(self):
        with self.lock:
            tmp = self.path + ".tmp"
            with open(tmp, "w") as f:
                json.dump(self.data, f, ensure_ascii=False)
            os.replace(tmp, self.path)

    def _push(self, key, item, keep):
        with self.lock:
            item["at"] = int(time.time())
            self.data[key].insert(0, item)
            del self.data[key][keep:]
            self.save()

    def signal(self, **item):
        self._push("signals", item, 200)

    def event(self, text, level="info"):
        print(time.strftime("%Y-%m-%d %H:%M:%S"), level.upper(), text, flush=True)
        self._push("events", {"text": text, "level": level}, 200)
