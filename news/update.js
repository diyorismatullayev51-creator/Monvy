// Календарь новостей для сайта, отдельно от агентов: берёт прошлую копию из ветки news-data,
// обновляет её по дате внутри файла (agent/news.js) и отправляет обратно. В agent-data ничего не пишет.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { newsScan } = require('../agent/news.js');
const BRANCH = 'news-data', STALE = 12 * 36e5;
const REPO = process.env.NEWS_REPO || `https://x-access-token:${process.env.GITHUB_TOKEN}@github.com/${process.env.GITHUB_REPOSITORY}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'news-')), file = path.join(dir, 'news.json');
// Вывод git не показываем: в адресе есть токен
const git = (...a) => { try { return execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }); } catch (e) { throw new Error('git ' + a[0] + ': код ' + e.status); } };
const age = () => { try { return Date.now() - Date.parse(JSON.parse(fs.readFileSync(file, 'utf8')).at); } catch (e) { return Infinity; } };

async function main() {
  git('init', '-q', '-b', BRANCH);
  // Ветки ещё нет — это первый запуск; если GitHub недоступен, упадёт отправка ниже
  try { git('fetch', '-q', '--depth', '1', REPO, BRANCH); fs.writeFileSync(file, git('show', 'FETCH_HEAD:news.json')); } catch (e) { console.log('Прошлой копии нет'); }
  let res;
  try { res = await newsScan(dir); } catch (e) {
    // Старая копия остаётся на месте. Ошибкой считаем, только если она старше 12 часов
    console.log('::warning::Календарь не обновился: ' + e.message);
    if (!(age() < STALE)) process.exitCode = 1;
    return;
  }
  console.log('Новости FF:', res);
  if (res === 'свежие') return;
  // Одна запись в ветке вместо истории из тысяч копий
  git('add', 'news.json');
  git('-c', 'user.name=Monvy news', '-c', 'user.email=news@monvy.local', 'commit', '-q', '-m', 'News ' + new Date().toISOString());
  git('push', '-q', '--force', REPO, `HEAD:refs/heads/${BRANCH}`);
  console.log('Сохранено в ' + BRANCH);
}
main().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => fs.rmSync(dir, { recursive: true, force: true }));
