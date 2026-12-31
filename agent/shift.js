#!/usr/bin/env node
// Смены облачного бота на GitHub Actions (.github/workflows/agent.yml). Торговой логики здесь нет: каждая проверка — agent/cloud.sh.
//   node agent/shift.js run   — смена: проверка каждые 5 минут, 5 часов
//   node agent/shift.js next  — запустить следующую смену, если это безопасно
'use strict';
const { spawnSync } = require('child_process');
const MIN = 60e3, HOUR = 60 * MIN;
const STEP = 5 * MIN, LENGTH = 5 * HOUR;
const LAG = 15e3;              // проверка через 15 с после закрытия свечи 5m
const RETRY = MIN;             // после неудачной проверки — одна повторная через минуту
const MAX_FAILS = 12;          // час подряд без удачных проверок — смена заканчивается, следующая начнёт на новой машине
const MAX_CHAIN = 30;          // смен подряд: неделя — это 24–25
const MAX_PER_HOUR = 3;        // запусков за час; больше — значит, смены падают сразу после старта

// work — проверяем; wait — вс с 20:00 UTC, ждём понедельник; rest — выходные, смена не нужна (как и раньше: бот работает пн–пт UTC)
function mode(ms) {
  const d = new Date(ms), w = d.getUTCDay();
  return w === 6 ? 'rest' : w === 0 ? (d.getUTCHours() >= 20 ? 'wait' : 'rest') : 'work';
}
const nextTick = (now, step = STEP, lag = LAG) => (Math.floor((now - lag) / step) + 1) * step + lag;

async function shift({ check, refresh = () => {}, now = Date.now, sleep, length = LENGTH, step = STEP, lag = LAG, retry = RETRY, manual = false, any = false, log = console.log }) {
  const end = now() + length, out = { checks: 0, ok: 0, fails: 0, row: 0 };
  const one = () => { refresh(); const ok = check(); out.checks++; if (ok) { out.ok++; out.row = 0; } else { out.fails++; out.row++; } return ok; };
  while (now() < end) {
    const m = any ? 'work' : mode(now());
    if (m === 'rest') { if (manual && !out.checks) one(); log('Выходные — смена закончена'); break; }
    if (m === 'work' && !one()) {
      if (out.row >= MAX_FAILS) { log(`Подряд неудач: ${out.row} — смена закончена`); break; }
      if (out.row === 1 && now() + retry < Math.min(end, nextTick(now(), step, lag))) { log('Проверка не удалась — повтор через минуту'); await sleep(retry); one(); }
    }
    const t = nextTick(now(), step, lag);
    if (t >= end) break;
    await sleep(t - now());
  }
  return out;
}

// Запускать ли следующую смену. runs — последние запуски этого workflow из API GitHub.
function decide({ chain, now, runs, self, off, main, test }) {
  if (off) return { go: false, why: 'бот остановлен переменной MONVY_AGENT_OFF' };
  if (!main && !test) return { go: false, why: 'смены продолжаются только из ветки main' };
  if (!test && mode(now) === 'rest') return { go: false, why: 'выходные: первую смену запустит расписание в воскресенье вечером' };
  if (chain >= (test ? 2 : MAX_CHAIN)) return { go: false, why: `предел: ${chain} смен подряд, дальше начнёт расписание` };
  const other = runs.filter(r => r.id !== self && r.status !== 'completed');
  if (other.length) return { go: false, why: 'следующая смена уже в очереди' };
  const recent = runs.filter(r => r.conclusion !== 'cancelled' && now - Date.parse(r.created_at) < HOUR).length;
  if (recent >= MAX_PER_HOUR) return { go: false, why: `за час уже ${recent} запуска — похоже на сбой, ждём расписание` };
  return { go: true, why: `смена ${chain + 1}` };
}

async function next(env) {
  const base = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/agent.yml`;
  const api = async (url, body) => {
    for (let i = 1; ; i++) {
      try {
        const r = await fetch(url, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000),
          headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' } });
        if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
        return r.status === 204 ? null : JSON.parse(await r.text() || 'null');
      } catch (e) { if (i === 4) throw e; console.log(`GitHub API: ${e.message} — попытка ${i + 1}`); await new Promise(z => setTimeout(z, i * 10e3)); }
    }
  };
  const test = env.TEST === 'true', chain = Math.max(1, +env.CHAIN || 1), branch = env.GITHUB_REF_NAME;
  const runs = (await api(`${base}/runs?per_page=50&branch=${encodeURIComponent(branch)}`)).workflow_runs || [];
  const d = decide({ chain, now: Date.now(), runs, self: +env.GITHUB_RUN_ID, off: env.MONVY_AGENT_OFF === '1', main: branch === 'main', test });
  console.log((d.go ? 'Запускаю: ' : 'Не запускаю: ') + d.why);
  if (d.go) await api(`${base}/dispatches`, { ref: branch, inputs: { chain: String(chain + 1), test: String(test) } });
}

async function run(env) {
  const test = env.TEST === 'true', sleep = ms => new Promise(r => setTimeout(r, ms));
  const sh = (c, a) => spawnSync(c, a, { stdio: 'inherit' }).status === 0;
  const out = await shift({
    // Зависшая проверка снимается через 4 минуты, чтобы не держать следующую
    check: () => { console.log(`\n── ${new Date().toISOString()}`); return sh('timeout', ['-k', '10', '240', 'bash', 'agent/cloud.sh']); },
    // Смена длинная: перед каждой проверкой берём свежий main, чтобы слитые правки работали сразу. Нет связи — остаёмся на текущем коде.
    refresh: () => { if (env.GITHUB_ACTIONS && !test) sh('timeout', ['60', 'git', 'fetch', '-q', '--depth', '1', 'origin', 'main']) && sh('git', ['reset', '-q', '--hard', 'FETCH_HEAD']); },
    sleep, manual: env.GITHUB_EVENT_NAME === 'workflow_dispatch', any: test,
    ...(test ? { length: 3 * MIN, step: MIN, lag: 0, retry: 10e3 } : {}),
  });
  const line = `Проверок: ${out.checks}, удачных: ${out.ok}, неудачных: ${out.fails}`;
  console.log(line);
  if (env.GITHUB_STEP_SUMMARY) require('fs').appendFileSync(env.GITHUB_STEP_SUMMARY, line + '\n');
  if (out.row >= MAX_FAILS || (out.checks && !out.ok)) process.exitCode = 1;
}

module.exports = { mode, nextTick, shift, decide, STEP, LENGTH, LAG, MAX_FAILS, MAX_CHAIN, MAX_PER_HOUR };
if (require.main === module) (process.argv[2] === 'next' ? next : run)(process.env).catch(e => { console.error('Ошибка смены:', e.message); process.exit(1); });
