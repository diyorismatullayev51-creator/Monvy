// Реальный рынок золота закрыт: пт ≥22:00 UTC → вс <23:00 UTC. PAXG торгуется 24/7, но это не золото-спот.
function marketClosed(ms) { const d = new Date(ms), w = d.getUTCDay(), h = d.getUTCHours();
  return (w === 5 && h >= 22) || w === 6 || (w === 0 && h < 23); }
module.exports = { marketClosed };
