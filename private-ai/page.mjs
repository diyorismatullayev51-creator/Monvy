export default `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Monvy DY</title>
<style>
:root{color-scheme:light;--bg:#f5f5f7;--card:#fff;--ink:#0d1016;--dim:#5d6675;--line:#e1e3ea;--blue:#2f5fe0;--link:#2f5fe0;--me:#dfe8ff;--warn:#8a5212;--sh:0 6px 22px rgba(30,40,80,.09)}
:root.dark{color-scheme:dark;--bg:#000;--card:#17191f;--ink:#f2f4f9;--dim:#a2acbd;--line:#2a2e38;--link:#8fadff;--me:#1c3570;--warn:#ffc98b;--sh:none}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{height:100%}
body{margin:0;font:16px/1.5 system-ui,-apple-system,sans-serif;color:var(--ink);background:var(--bg);overflow-wrap:anywhere;display:flex;flex-direction:column;overflow:hidden}
[hidden]{display:none!important}button,input{font:inherit;color:inherit;min-width:0}button{cursor:pointer;border:0;background:none}
button:focus-visible,summary:focus-visible{outline:2px solid var(--link);outline-offset:2px}button:disabled{opacity:.45}
header{flex:none;display:flex;align-items:center;justify-content:center;padding:10px 14px}
h1{font-size:16px;font-weight:650;margin:0;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:8px 18px}
.round{width:46px;height:46px;border-radius:50%;background:var(--card);border:1px solid var(--line);display:grid;place-items:center;padding:0}
svg{display:block}.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
main{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:0 16px;display:flex;flex-direction:column}
main>*{width:100%;max-width:680px;margin-inline:auto;flex:none}
#hero{text-align:center;margin-block:auto;padding:6px 0}#orb{width:min(66vw,42vh,290px);min-width:120px;margin:0 auto;overflow:visible}
h2{font-size:27px;line-height:1.2;margin:18px 0 16px;letter-spacing:-.4px}
.fl{animation:fl 5s ease-in-out infinite}.sh{opacity:.16;transform-origin:100px 140px;animation:sh 5s ease-in-out infinite}
.st{fill:var(--bg);animation:st 8s cubic-bezier(.6,0,.3,1) infinite}.tr{animation:tr 8s cubic-bezier(.6,0,.3,1) infinite}.bl{transform-origin:100px 66px;animation:bl 6.5s infinite}.busy .st,.busy .tr{animation-duration:2.4s}
@keyframes fl{0%,100%{transform:translateY(5px)}50%{transform:translateY(-9px)}}@keyframes sh{0%,100%{transform:scaleX(1)}50%{transform:scaleX(.72);opacity:.09}}
@keyframes st{0%,30%,100%{transform:translateX(0)}42%,72%{transform:translateX(-518px)}84%{transform:translateX(-259px)}}
@keyframes tr{0%,30%,100%{transform:translateX(4px)}42%,72%{transform:translateX(-4px)}84%{transform:translateX(0)}}
@keyframes bl{0%,95%,100%{transform:scaleY(1)}97.5%{transform:scaleY(.06)}}
#hero:has(~#gate:not([hidden])){margin-bottom:0}#gate{margin-bottom:auto}
.pill{display:flex;align-items:center;gap:9px;min-height:46px;margin:auto;padding:10px 17px;border-radius:24px;background:var(--card);border:1px solid var(--line);box-shadow:var(--sh);font-weight:550;font-size:15px}
#gate{padding-bottom:16px}#login,#ask{display:flex;gap:8px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:30px;padding:6px 6px 6px 18px;box-shadow:var(--sh)}
#login:focus-within,#ask:focus-within{border-color:var(--link)}input:not([type=checkbox]){flex:1;width:100%;border:0;outline:0;background:none;font-size:16px;padding:8px 0}
.go{background:var(--blue);color:#fff;border-radius:23px;height:46px;padding:0 18px;font-weight:600;flex:none}.go.round{border:0;padding:0}
#keep{display:flex;gap:9px;align-items:center;justify-content:center;font-size:14px;margin:14px 0}#keep input{width:20px;height:20px;margin:0}
#new{color:var(--dim);font-size:14px;text-align:center}summary{cursor:pointer;color:var(--dim);font-size:14px}#made{border:1px solid var(--line)!important;border-radius:12px;padding:10px!important;margin-top:10px;background:var(--card)!important}
#log{display:flex;flex-direction:column;gap:12px;padding:6px 0 14px}#log:empty{display:none}
article{white-space:pre-wrap;align-self:flex-start;max-width:100%}article.me{align-self:flex-end;max-width:85%;background:var(--me);padding:10px 16px;border-radius:20px 20px 6px 20px}
article .when{display:block;color:var(--dim);font-size:13px}pre{white-space:pre-wrap;font-size:12px;color:var(--dim)}article details{margin-top:6px}
.dots{display:flex;gap:5px;padding:8px 0}.dots i{width:8px;height:8px;border-radius:50%;background:var(--link);animation:dt 1.1s infinite}.dots i:nth-child(2){animation-delay:.15s}.dots i:nth-child(3){animation-delay:.3s}@keyframes dt{0%,60%,100%{opacity:.25}30%{opacity:1}}
#lot{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:14px 16px;margin-bottom:12px}#lot label{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:15px;border-bottom:1px solid var(--line)}#lot input{max-width:110px;text-align:right}#lot output{display:block;font-weight:650;font-size:17px;margin-top:10px}
footer{flex:none;padding:6px 14px 10px;width:100%;max-width:708px;margin-inline:auto}#status{color:var(--warn);font-size:14px;text-align:center}#gate small{display:block;text-align:center;color:var(--dim);font-size:12px;margin-top:7px}
.talk #hero{display:none}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<header><h1>Monvy DY</h1></header>
<main id="main">
<div id="hero"><svg id="orb" viewBox="0 0 200 150" aria-hidden="true"><ellipse class="sh" cx="100" cy="140" rx="46" ry="4" fill="currentColor"/><g class="fl"><g class="tr"><g class="bl"><g transform="translate(100 66) scale(.108) translate(-966 -966)"><path fill="currentColor" d="M177 966C400 760 700 591 966 591S1532 760 1755 966C1532 1172 1232 1340 966 1340S400 1172 177 966Z"/><path class="st" d="M1264 722C1252 762 1250 806 1257 846C1262 878 1284 904 1318 915C1372 932 1430 947 1484 966L1277 1018L1187 1210C1198 1168 1200 1126 1193 1086C1187 1054 1168 1030 1136 1018C1082 1001 1020 985 966 966L1173 914Z"/></g></g></g></g></svg>
<h2 id="ttl">Войди в аналитика</h2></div>
<div id="log" aria-live="polite"></div>
<form id="lot" hidden><label>Счёт, $<input id="bal" inputmode="decimal" placeholder="1000"></label><label>Риск, %<input id="risk" inputmode="decimal" value="1"></label><label>Стоп по золоту, $<input id="stop" inputmode="decimal" placeholder="10"></label><output id="res">Впиши счёт и стоп</output><small style="color:var(--dim)">Золото, 1 лот = 100 унций. Считается на телефоне, без ИИ.</small></form>
<div id="gate"><form id="login"><input type="password" placeholder="Личный ключ" aria-label="Личный ключ" autocomplete="current-password" required id="secret"><button class="go">Войти</button></form>
<label id="keep"><input type="checkbox" checked id="remember"> Запомнить на этом устройстве</label>
<details id="new"><summary>Первый запуск: создать ключ</summary>
<p>Ключ создаётся на твоём устройстве и никуда не отправляется. Сохрани его в «Пароли», затем добавь в Cloudflare как секрет OWNER_KEY.</p>
<form id="make"><button class="pill">Создать и скопировать</button></form><input id="made" readonly hidden aria-label="Новый ключ"></details>
<small>Gemma может ошибаться. Только чтение, сделки не открывает. Вопрос обрабатывает Cloudflare.</small></div>
</main>
<footer><div role="status" id="status"></div>
<form id="ask" hidden><input id="q" maxlength="600" placeholder="Спросите Monvy" aria-label="Вопрос" autocomplete="off" enterkeyhint="send" required><button class="go round" aria-label="Спросить"><svg class="i" viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></form></footer>
<script>
const el=id=>document.getElementById(id);
const dark=matchMedia('(prefers-color-scheme:dark)');
function paint(){document.documentElement.classList.toggle('dark',location.hash==='#dark'||location.hash!=='#light'&&dark.matches);}
paint();addEventListener('hashchange',paint);dark.addEventListener('change',paint);
function talk(on){document.body.classList.toggle('talk',on);}
function down(){el('main').scrollTop=el('main').scrollHeight;}
function calc(){el('lot').hidden=!el('lot').hidden;talk(!el('lot').hidden||!!el('log').children.length);down();}
const num=id=>Number(el(id).value.replace(',','.'));
el('lot').onsubmit=e=>e.preventDefault();
el('lot').oninput=()=>{
 const b=num('bal'),r=num('risk'),s=num('stop');
 if(!(b>0&&r>0&&r<=100&&s>0)){el('res').textContent='Впиши счёт, риск и стоп';return;}
 const money=b*r/100,lot=Math.floor(money/(s*100)*100+1e-9)/100;
 el('res').textContent=lot<.01?'Меньше 0.01 лота. При 0.01 риск '+s.toFixed(2)+' $, это '+(s/b*100).toFixed(1)+'% счёта':'Лот '+lot.toFixed(2)+' · риск '+(lot*s*100).toFixed(2)+' $';
};
let token='',previous='',answer='',busy=false,session=0;
const store='monvy.owner.v1',good=s=>/^[a-f0-9]{64}$/.test(s);
const saved=()=>{try{return localStorage.getItem(store)||'';}catch{return '';}};
const keep=s=>{try{s?localStorage.setItem(store,s):localStorage.removeItem(store);}catch{}};
// iPhone стирает память встроенного окна при закрытии приложения. Поэтому сайту отдаём не ключ, а пропуск на 60 дней (worker.mjs)
const site='https://diyorismatullayev51-creator.github.io',ticket=s=>typeof s==='string'&&/^\\d{13}\\.[a-f0-9]{64}$/.test(s);
const tell=(type,value)=>{if(parent!==window)parent.postMessage({type,value},site);};
function lock(){
 session++;token='';previous=answer='';busy=false;el('secret').value=el('q').value=el('status').textContent='';
 el('ask').hidden=el('lot').hidden=true;el('gate').hidden=false;el('new').open=false;
 el('lot').reset();el('res').textContent='Впиши счёт, риск и стоп';el('ttl').hidden=false;talk(false);document.body.classList.remove('busy');el('made').value='';el('made').hidden=true;el('log').replaceChildren();
}
function welcome(){el('ttl').hidden=true;}
// Слово «новый чат» очищает переписку
function fresh(){previous=answer='';el('log').replaceChildren();el('lot').hidden=true;el('status').textContent='';talk(false);welcome();}
// Выход: слово «выйти» в чате или «Отключить Monvy DY» в настройках сайта
function forget(){keep('');tell('monvy:pass','');lock();}
addEventListener('message',e=>{if(parent!==window&&e.source===parent&&e.data==='monvy:forget'){forget();e.source.postMessage('monvy:forgotten',e.origin);}});
addEventListener('message',e=>{if(parent!==window&&e.source===parent&&e.origin===site&&e.data?.type==='monvy:pass'&&ticket(e.data.value)&&!token&&!busy&&!el('secret').value){token=e.data.value;run('');}});
window.addEventListener('pagehide',lock);window.addEventListener('pageshow',enter);
function add(t,me=false){
 const node=document.createElement('article');node.textContent=t;if(me)node.className='me';
 const log=el('log');log.append(node);while(log.children.length>20)log.firstChild.remove();talk(true);down();return node;
}
// Короткая сводка вместо сырого JSON
function facts(d){
 const out=[],names={'XAUUSD Deriv':'Золото','NAS100 Deriv OTC_NDX':'NAS100','BTCUSDT Binance':'BTC','ETHUSDT Binance':'ETH'};
 for(const [k,name] of Object.entries(names)){const q=d.prices?.[k];out.push(name+': '+(q?q.price+(q.market?' · рынок закрыт':'')+' · '+q.at:'нет цены'));}
 out.push('Бот: '+(d.bot?d.bot.head+' · '+d.bot.time:'нет свежих данных'));
 out.push('Важные новости на 48 часов: '+(d.highImpact48h?d.highImpact48h.length||'нет':'нет данных'));
 out.push('Сигналов бота за 7 дней (до 6 последних): '+(d.journal7d?d.journal7d.length:'нет данных'));
 const own=(d.missing||[]).filter(x=>x.includes('взято с телефона')).map(x=>x.split(':')[0]),gone=(d.missing||[]).filter(x=>!x.includes('взято с телефона'));
 if(own.length)out.push('Цена с телефона: '+own.join(', '));
 if(gone.length)out.push('Не ответили: '+gone.join(', '));
 return out.join('\\n');
}
function show(item,archive){
 const a=add(item.text.replace(/\\*\\*/g,'')),w=document.createElement('span');w.className='when';w.textContent=(archive?'Разбор · ':'')+item.data.timeTashkent;a.prepend(w);
 const d=document.createElement('details'),s=document.createElement('summary'),p=document.createElement('pre');
 s.textContent='Данные на момент ответа';p.textContent=facts(item.data);
 d.append(s,p);a.append(d);
}
// Цены прямо с телефона: пригодятся, если биржа не пускает сервер
const coin=s=>fetch('https://data-api.binance.vision/api/v3/aggTrades?limit=1&symbol='+s,{signal:AbortSignal.timeout(3500)}).then(r=>r.json()).then(x=>({t:x[0].T,p:Number(x[0].p)})).catch(()=>null);
const deriv=symbol=>new Promise(done=>{
 let ws;const end=v=>{clearTimeout(timer);done(v);try{ws.close();}catch{}},timer=setTimeout(()=>end(null),3500);
 try{ws=new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');ws.onopen=()=>ws.send(JSON.stringify({ticks:symbol,subscribe:1}));ws.onerror=()=>end(null);
 ws.onmessage=e=>{try{const j=JSON.parse(e.data);if(j.error?.code==='MarketIsClosed'&&j.echo_req?.ticks)return ws.send(JSON.stringify({ticks_history:symbol,style:'ticks',end:'latest',count:1}));
 if(j.history&&j.echo_req?.ticks_history===symbol)return end({t:j.history.times.at(-1)*1000,p:j.history.prices.at(-1),closed:true});
 end(j.tick?.symbol===symbol?{t:j.tick.epoch*1000,p:j.tick.quote}:null);}catch{end(null);}};}catch{end(null);}
});
async function quotes(){const [XAUUSD,NAS100,BTCUSDT,ETHUSDT]=await Promise.all([deriv('frxXAUUSD'),deriv('OTC_NDX'),coin('BTCUSDT'),coin('ETHUSDT')]);return {XAUUSD,NAS100,BTCUSDT,ETHUSDT};}
async function run(question){
 if(busy)return;
 const login=!el('gate').hidden,rev=session;
 busy=true;document.body.classList.add('busy');el('status').textContent=login?'Вхожу…':'';
 let dots;if(!login){add(question||'Разборы',true);dots=document.createElement('div');dots.className='dots';dots.setAttribute('aria-label','Сверяю данные');dots.append(...[0,1,2].map(()=>document.createElement('i')));el('log').append(dots);down();}
 try{
 const live=question?await quotes():null;if(session!==rev)return;
 const r=await fetch(question?'/chat':'/reports',{method:'POST',headers:{Authorization:(good(token)?'Bearer ':'Pass ')+token,'Content-Type':'application/json'},body:JSON.stringify({question,previous,reply:answer.slice(0,1200),quotes:live}),signal:AbortSignal.timeout(45000)});
 if(session!==rev)return;
 if(r.status===401||r.status===403){const old=ticket(token);keep('');tell('monvy:pass','');lock();el('status').textContent=old?'Вход устарел, введи личный ключ ещё раз.':'Проверь личный ключ и настройку сервиса.';return;}
 if(!r.ok)throw Error();
 const j=await r.json();if(session!==rev)return;
 dots?.remove();el('ask').hidden=false;el('gate').hidden=true;if(login){const on=el('remember').checked;if(good(token))keep(on?token:'');tell('monvy:pass',on&&ticket(j.pass)?j.pass:'');}
 el('status').textContent='';
 if(login)welcome();
 else if(question){show(j,false);previous=question;answer=j.text;}
 else{
 if(!j.reports.length)add('Пока нет разборов. Расписание — 09:00, 14:00, 20:00. Можно задать вопрос сейчас.');
 for(const item of j.reports.slice().reverse())show(item,true);
 }
 }catch{if(session===rev){if(login){token='';setTimeout(enter,8000);}el('status').textContent='Нет ответа. Проверь соединение, источники или лимит ИИ.';}}
 finally{if(session===rev){busy=false;dots?.remove();document.body.classList.remove('busy');if(!login)down();}}
}
el('login').onsubmit=e=>{e.preventDefault();if(busy)return;const s=el('secret').value.trim();el('secret').value='';
 if(!good(s)){el('status').textContent='Это не ключ: нужны 64 символа из «Паролей», а вставлено '+s.length+'.';return;}
 token=s;run('');};
function enter(){if(token||busy||el('secret').value)return;const s=saved();if(good(s)){token=s;run('');}else tell('monvy:need');}
el('make').onsubmit=async e=>{
 e.preventDefault();
 const key=[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');
 el('made').value=key;el('made').hidden=false;
 try{await navigator.clipboard.writeText(key);el('status').textContent='Ключ скопирован. Никому его не показывай.';}
 catch{el('made').select();el('status').textContent='Скопируй ключ из поля. Никому его не показывай.';}
};
el('ask').onsubmit=e=>{e.preventDefault();const t=el('q').value.trim();if(!t||busy)return;el('q').value='';
 // Эти слова выходят, очищают чат, открывают разборы и расчёт лота без обращения к модели
 if(/^выйти$/i.test(t))forget();else if(/^новый чат$/i.test(t))fresh();else if(/^разборы?$/i.test(t))run('');else if(/^(лот|размер сделки)$/i.test(t))calc();else run(t);};
</script></html>`;
