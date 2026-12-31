export default `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Monvy AI</title>
<style>
:root{color-scheme:light;--bg:#f5f5f7;--card:#fff;--ink:#0d1016;--dim:#5d6675;--line:#e1e3ea;--blue:#2f5fe0;--link:#2f5fe0;--me:#dfe8ff;--warn:#8a5212;--sh:0 6px 22px rgba(30,40,80,.09)}
:root.dark{color-scheme:dark;--bg:#000;--card:#17191f;--ink:#f2f4f9;--dim:#a2acbd;--line:#2a2e38;--link:#8fadff;--me:#1c3570;--warn:#ffc98b;--sh:none}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{height:100%}
body{margin:0;font:16px/1.5 system-ui,-apple-system,sans-serif;color:var(--ink);background:var(--bg);overflow-wrap:anywhere;display:flex;flex-direction:column;overflow:hidden}
[hidden]{display:none!important}button,input{font:inherit;color:inherit;min-width:0}button{cursor:pointer;border:0;background:none}
button:focus-visible,summary:focus-visible{outline:2px solid var(--link);outline-offset:2px}button:disabled{opacity:.45}
header{flex:none;display:flex;align-items:center;justify-content:space-between;padding:10px 14px;gap:8px}header>span{width:46px;height:46px}
h1{font-size:16px;font-weight:650;margin:0;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:8px 18px}
.round{width:46px;height:46px;border-radius:50%;background:var(--card);border:1px solid var(--line);display:grid;place-items:center;padding:0}
svg{display:block}.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
main{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:0 16px;display:flex;flex-direction:column}
main>*{width:100%;max-width:680px;margin-inline:auto;flex:none}
#hero{text-align:center;margin-top:auto;padding-top:6px}#orb{width:min(46vw,24vh,210px);min-width:96px;margin:0 auto;overflow:visible}
#hi{color:var(--link);font-weight:600;margin:10px 0 2px}h2{font-size:27px;line-height:1.2;margin:0 0 16px;letter-spacing:-.4px}
.fl{animation:fl 5s ease-in-out infinite}.sp{transform-origin:100px 100px;animation:sp 9s linear infinite}.sp.b{animation-duration:13s;animation-direction:reverse}
.bl{transform-origin:100px 100px;animation:bl 5.5s infinite}.busy .sp{animation-duration:2s}
@keyframes fl{50%{transform:translateY(-7px)}}@keyframes sp{to{transform:rotate(360deg)}}@keyframes bl{0%,94%,100%{transform:scaleY(1)}97%{transform:scaleY(.08)}}
#private,#gate{margin-bottom:auto}#private{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;padding-bottom:14px}
.pill{display:flex;align-items:center;gap:9px;min-height:46px;padding:10px 17px;border-radius:24px;background:var(--card);border:1px solid var(--line);box-shadow:var(--sh);font-weight:550;font-size:15px}.pill .i{color:var(--link)}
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
footer{flex:none;padding:6px 14px 10px;width:100%;max-width:708px;margin-inline:auto}#status{color:var(--warn);font-size:14px;text-align:center}footer small{display:block;text-align:center;color:var(--dim);font-size:12px;margin-top:7px}
.talk #hero{display:none}.talk #private{flex-wrap:nowrap;justify-content:flex-start;overflow-x:auto;margin:auto auto 0;padding:4px 0 10px;order:9;scrollbar-width:none}.talk .pill{flex:none;min-height:44px;padding:8px 14px;font-size:14px;box-shadow:none}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<header><button class="round" hidden id="exit" aria-label="Выйти"><svg class="i" viewBox="0 0 24 24"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 8l-4 4 4 4M6 12h9"/></svg></button><span id="sp0"></span><h1>Monvy AI</h1><button class="round" hidden id="fresh" aria-label="Новый чат"><svg class="i" viewBox="0 0 24 24"><path d="M12 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-5M10 14l.6-3L18 3.6a1.7 1.7 0 0 1 2.4 2.4L13 13.4z"/></svg></button><span id="sp1"></span></header>
<main id="main">
<div id="hero"><svg id="orb" viewBox="0 0 200 210" aria-hidden="true"><defs><radialGradient id="g" cx="36%" cy="26%" r="80%"><stop offset="0" stop-color="#eaf0ff"/><stop offset=".3" stop-color="#94b0ff"/><stop offset=".72" stop-color="#4a74f0"/><stop offset="1" stop-color="#2444b4"/></radialGradient></defs>
<ellipse cx="100" cy="196" rx="44" ry="6" fill="#4a5fa8" opacity=".2"/><g class="fl"><g fill="none" stroke="#7d97e8" stroke-width="1.6" opacity=".6"><ellipse cx="100" cy="100" rx="94" ry="34" transform="rotate(24 100 100)"/><ellipse cx="100" cy="100" rx="94" ry="34" transform="rotate(-24 100 100)"/></g>
<circle cx="100" cy="100" r="62" fill="url(#g)"/><ellipse cx="78" cy="62" rx="15" ry="8" fill="#fff" opacity=".6" transform="rotate(-32 78 62)"/>
<g class="bl"><g transform="translate(100 104) scale(.062) translate(-966 -966)"><path fill="#0b1230" d="M177 966C400 760 700 591 966 591S1532 760 1755 966C1532 1172 1232 1340 966 1340S400 1172 177 966Z"/><path fill="#fff" d="M1264 722C1252 762 1250 806 1257 846C1262 878 1284 904 1318 915C1372 932 1430 947 1484 966L1277 1018L1187 1210C1198 1168 1200 1126 1193 1086C1187 1054 1168 1030 1136 1018C1082 1001 1020 985 966 966L1173 914Z"/></g></g>
<g class="sp"><circle cx="100" cy="24" r="4" fill="#5d84ff"/></g><g class="sp b"><circle cx="172" cy="100" r="3" fill="#8da8ff"/></g></g></svg>
<div id="hi"></div><h2 id="ttl">Войди в аналитика</h2></div>
<div id="log" aria-live="polite"></div>
<form id="lot" hidden><label>Счёт, $<input id="bal" inputmode="decimal" placeholder="1000"></label><label>Риск, %<input id="risk" inputmode="decimal" value="1"></label><label>Стоп по золоту, $<input id="stop" inputmode="decimal" placeholder="10"></label><output id="res">Впиши счёт и стоп</output><small style="color:var(--dim)">Золото, 1 лот = 100 унций. Считается на телефоне, без ИИ.</small></form>
<div id="gate"><form id="login"><input type="password" placeholder="Личный ключ" aria-label="Личный ключ" autocomplete="current-password" required id="secret"><button class="go">Войти</button></form>
<label id="keep"><input type="checkbox" checked id="remember"> Запомнить на этом устройстве</label>
<details id="new"><summary>Первый запуск: создать ключ</summary>
<p>Ключ создаётся на твоём устройстве и никуда не отправляется. Сохрани его в «Пароли», затем добавь в Cloudflare как секрет OWNER_KEY.</p>
<form id="make"><button class="pill" style="margin:auto">Создать и скопировать</button></form><input id="made" readonly hidden aria-label="Новый ключ"></details></div>
<div id="private" hidden></div>
</main>
<footer><div role="status" id="status"></div>
<form id="ask" hidden><input id="q" maxlength="600" placeholder="Спросите Monvy" aria-label="Вопрос" autocomplete="off" enterkeyhint="send" required><button class="go round" aria-label="Спросить"><svg class="i" viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></form>
<small>Gemma может ошибаться. Только чтение, сделки не открывает. Вопрос обрабатывает Cloudflare.</small></footer>
<script>
const el=id=>document.getElementById(id);
const dark=matchMedia('(prefers-color-scheme:dark)');
function paint(){document.documentElement.classList.toggle('dark',location.hash==='#dark'||location.hash!=='#light'&&dark.matches);}
paint();addEventListener('hashchange',paint);dark.addEventListener('change',paint);
const icon={chat:'M20 11.5a8 8 0 0 1-11.6 7.1L4 20l1.4-4.4A8 8 0 1 1 20 11.5z',calc:'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01',doc:'M6 3h8l4 4v14H6zM9 12h6M9 16h6',bars:'M7 4v3M7 15v5M5 7h4v8H5zM17 4v5M17 17v3M15 9h4v8h-4z'};
for(const [t,i,f] of [['Почему движется золото?','chat'],['Рассчитать размер сделки','calc',calc],['Объясни RSI просто','chat'],['Разборы','doc',()=>run('')],['Сделки бота','bars'],['Риски BTC и ETH','chat']]){
 const b=document.createElement('button'),s=document.createElementNS('http://www.w3.org/2000/svg','svg'),q=document.createElementNS('http://www.w3.org/2000/svg','path');
 b.className='pill';b.type='button';s.setAttribute('class','i');s.setAttribute('viewBox','0 0 24 24');q.setAttribute('d',icon[i]);s.append(q);b.append(s,t);b.onclick=f||(()=>run(t));el('private').append(b);
}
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
let token='',previous='',busy=false,session=0;
const store='monvy.owner.v1',good=s=>/^[a-f0-9]{64}$/.test(s);
const saved=()=>{try{return localStorage.getItem(store)||'';}catch{return '';}};
const keep=s=>{try{s?localStorage.setItem(store,s):localStorage.removeItem(store);}catch{}};
function lock(){
 session++;token='';previous='';busy=false;el('secret').value=el('q').value=el('status').textContent='';
 el('private').hidden=el('exit').hidden=true;el('ask').hidden=el('fresh').hidden=el('lot').hidden=true;el('gate').hidden=el('sp0').hidden=el('sp1').hidden=false;el('new').open=false;
 el('lot').reset();el('res').textContent='Впиши счёт, риск и стоп';el('hi').textContent='';el('ttl').textContent='Войди в аналитика';talk(false);document.body.classList.remove('busy');el('made').value='';el('made').hidden=true;el('log').replaceChildren();
}
function welcome(){
 const h=new Date().getHours();el('hi').textContent=h<5?'Доброй ночи':h<12?'Доброе утро':h<18?'Добрый день':'Добрый вечер';el('ttl').textContent='Что посмотрим?';
}
el('fresh').onclick=()=>{if(busy)return;previous='';el('log').replaceChildren();el('lot').hidden=true;el('status').textContent='';talk(false);welcome();};
el('exit').onclick=()=>{keep('');lock();};window.addEventListener('pagehide',lock);window.addEventListener('pageshow',enter);
function add(t,me=false){
 const node=document.createElement('article');node.textContent=t;if(me)node.className='me';
 const log=el('log');log.append(node);while(log.children.length>20)log.firstChild.remove();talk(true);down();return node;
}
function show(item,archive){
 const a=add(item.text.replace(/\\*\\*/g,'')),w=document.createElement('span');w.className='when';w.textContent=(archive?'Разбор · ':'')+item.data.timeTashkent;a.prepend(w);
 const d=document.createElement('details'),s=document.createElement('summary'),p=document.createElement('pre');
 s.textContent='Данные на момент ответа';p.textContent=JSON.stringify(item.data,null,2);
 d.append(s,p);a.append(d);
}
async function run(question){
 if(busy)return;
 const login=!el('gate').hidden,rev=session;
 busy=true;document.body.classList.add('busy');el('status').textContent=login?'Вхожу…':'';
 let dots;if(!login){add(question||'Разборы',true);dots=document.createElement('div');dots.className='dots';dots.setAttribute('aria-label','Сверяю данные');dots.append(...[0,1,2].map(()=>document.createElement('i')));el('log').append(dots);down();}
 try{
 const r=await fetch(question?'/chat':'/reports',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({question,previous}),signal:AbortSignal.timeout(45000)});
 if(session!==rev)return;
 if(r.status===401||r.status===403){keep('');lock();el('status').textContent='Проверь личный ключ и настройку сервиса.';return;}
 if(!r.ok)throw Error();
 const j=await r.json();if(session!==rev)return;
 dots?.remove();el('private').hidden=el('exit').hidden=el('ask').hidden=el('fresh').hidden=false;el('gate').hidden=el('sp0').hidden=el('sp1').hidden=true;if(login)keep(el('remember').checked?token:'');
 el('status').textContent='';
 if(login)welcome();
 else if(question){show(j,false);previous=question;}
 else{
 if(!j.reports.length)add('Пока нет разборов. Расписание — 09:00, 14:00, 20:00. Можно задать вопрос сейчас.');
 for(const item of j.reports.slice().reverse())show(item,true);
 }
 }catch{if(session===rev){if(login)token='';el('status').textContent='Нет ответа. Проверь соединение, источники или лимит ИИ.';}}
 finally{if(session===rev){busy=false;dots?.remove();document.body.classList.remove('busy');if(!login)down();}}
}
el('login').onsubmit=e=>{e.preventDefault();if(busy)return;const s=el('secret').value.trim();el('secret').value='';
 if(!good(s)){el('status').textContent='Это не ключ: нужны 64 символа из «Паролей», а вставлено '+s.length+'.';return;}
 token=s;run('');};
function enter(){const s=saved();if(token||busy||!good(s))return;token=s;run('');}
el('make').onsubmit=async e=>{
 e.preventDefault();
 const key=[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');
 el('made').value=key;el('made').hidden=false;
 try{await navigator.clipboard.writeText(key);el('status').textContent='Ключ скопирован. Никому его не показывай.';}
 catch{el('made').select();el('status').textContent='Скопируй ключ из поля. Никому его не показывай.';}
};
el('ask').onsubmit=e=>{e.preventDefault();const t=el('q').value.trim();if(t&&!busy){el('q').value='';run(t);}};
</script></html>`;
