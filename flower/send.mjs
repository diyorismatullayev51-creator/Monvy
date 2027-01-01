// Бот «Для тебя»: пока скрипт запущен, по запросу @бот в любом чате
// предлагает сообщение с кнопкой «открыть». Отправленное сообщение работает и после остановки.
const TOKEN = process.env.FLOWER_BOT_TOKEN;
const API = process.env.TG_API || 'https://api.telegram.org';
const MINUTES = Number(process.env.MINUTES || 15);
const PAGE = 'https://diyorismatullayev51-creator.github.io/Monvy/flower/';
const TEXT = '<i>для тебя</i> 🌸';
if (!TOKEN) { console.error('Нет секрета FLOWER_BOT_TOKEN'); process.exit(1); }

async function call(method, body = {}) {
  let r;
  try {
    r = await (await fetch(`${API}/bot${TOKEN}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })).json();
  } catch { throw new Error(`${method}: нет связи с Telegram`); } // без адреса: в нём токен
  if (!r.ok) throw new Error(`${method}: ${r.description}`);
  return r.result;
}

const me = await call('getMe');
if (!me.supports_inline_queries) {
  console.error('Включи inline-режим: @BotFather → /setinline → выбери бота → текст «открытка»');
  process.exit(1);
}
const link = `https://t.me/${me.username}/flower`;
await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'открыть', web_app: { url: PAGE } } });
console.log(`Готово. Открой чат и набери: @${me.username} и пробел. Работаю ${MINUTES} мин.`);

const end = Date.now() + MINUTES * 60000;
let offset = 0;
while (Date.now() < end) {
  let ups = [];
  try { ups = await call('getUpdates', { offset, timeout: 20, allowed_updates: ['inline_query', 'message'] }); }
  catch (e) { console.error(e.message); await new Promise(r => setTimeout(r, 3000)); continue; }
  for (const u of ups) {
    offset = u.update_id + 1;
    try {
      if (u.inline_query) {
        await call('answerInlineQuery', {
          inline_query_id: u.inline_query.id, cache_time: 86400,
          results: [{
            type: 'article', id: 'flower', title: 'для тебя 🌸', description: 'Отправить цветок с кнопкой «открыть»',
            input_message_content: { message_text: TEXT, parse_mode: 'HTML' },
            reply_markup: { inline_keyboard: [[{ text: 'открыть', url: link }]] },
          }],
        });
        console.log('Карточка показана');
      } else if (u.message?.chat?.type === 'private') {
        await call('sendMessage', {
          chat_id: u.message.chat.id, text: TEXT, parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: 'открыть', web_app: { url: PAGE } }]] },
        });
      }
    } catch (e) { console.error(e.message); }
  }
}
