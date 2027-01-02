'use strict';
// Исходящий WebSocket в Workers открывается через fetch. Снаружи тот же вид, который ждёт nas-demo/feed.js
class Socket {
  constructor(url, wait = 8e3) {
    this.dead = false;
    const late = setTimeout(() => { if (!this.ws) { this.dead = true; this.onerror && this.onerror(); } }, wait);
    fetch(url.replace(/^wss:/, 'https:'), { headers: { Upgrade: 'websocket' } }).then(r => {
      const ws = r.webSocket; if (!ws) throw new Error('нет WebSocket');
      ws.accept(); if (this.dead) return ws.close();
      this.ws = ws; clearTimeout(late);
      ws.addEventListener('message', m => this.onmessage && this.onmessage({ data: m.data }));
      ws.addEventListener('close', () => this.onclose && this.onclose());
      ws.addEventListener('error', () => this.onerror && this.onerror());
      this.onopen && this.onopen();
    }).catch(() => { clearTimeout(late); this.onerror && this.onerror(); });
  }
  send(x) { this.ws.send(x); }
  close() { this.dead = true; if (this.ws) try { this.ws.close(); } catch { /* уже закрыт */ } }
}
module.exports = { Socket };
