export default `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui;color:#162330;background:#f5f7fb;padding:14px;overflow-wrap:anywhere}
h2{font-size:17px;margin:0}small,summary{color:#52647a}button,input{border-radius:13px;border:1px solid #ccd6de;padding:10px;background:white;color:inherit;min-width:0}
button{cursor:pointer;font-weight:600}input{flex:1;font-size:16px;width:100%}form,header,nav{display:flex;gap:6px;align-items:center;margin:10px 0}nav{flex-wrap:wrap}
header{justify-content:space-between;margin-top:0}form button{background:#2056d8;color:white;border:0}button:disabled{opacity:.5}
[hidden]{display:none!important}article{white-space:pre-wrap;background:white;padding:11px;border-radius:14px;margin:8px 0}
article.me{background:#dbe9ff;margin-left:12%}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}summary{cursor:pointer}
#keep{display:flex;gap:8px;align-items:center;font-size:13px}#keep input{flex:none;width:20px;height:20px;margin:0}
#log{overflow:auto;max-height:232px}#status{color:#915a1e}details{margin-top:6px}
@media(prefers-color-scheme:dark){body{background:#141823;color:#eef2fa}button,input,article{background:#232d3d;border-color:#384357}article.me{background:#143c73}small,summary{color:#b6c4d8}#status{color:#ffc98b}}
</style>
<header><h2>Monvy · Аналитик</h2><button hidden id="exit">Выйти</button></header>
<small>Gemma · Только чтение. Ответ может содержать ошибки.</small>
<form id="login"><input type="password" placeholder="Личный ключ" aria-label="Личный ключ" autocomplete="current-password" required id="secret"><button>Войти</button></form>
<label id="keep"><input type="checkbox" checked id="remember"> Запомнить на этом устройстве</label>
<details id="new"><summary>Первый запуск: создать ключ</summary>
<p>Ключ создаётся на твоём устройстве и никуда не отправляется. Сохрани его в «Пароли», затем добавь в Cloudflare как секрет OWNER_KEY.</p>
<form id="make"><button>Создать и скопировать</button></form><input id="made" readonly hidden aria-label="Новый ключ"></details>
<div id="private" hidden>
<nav><button id="reports">Разборы</button><button>Что по золоту?</button><button>Риски BTC и ETH</button><button>Сделки бота</button></nav>
<div id="log" aria-live="polite"></div>
<form id="ask"><input id="q" maxlength="600" placeholder="Задать вопрос" aria-label="Вопрос" autocomplete="off" required><button>Спросить</button></form>
<small>Время Ташкента. Вопрос обрабатывает Cloudflare. Не отправляй личные данные.</small></div>
<div role="status" id="status"></div>
<script>
const el=id=>document.getElementById(id);
let token='',previous='',busy=false,session=0;
const store='monvy.owner.v1',good=s=>/^[a-f0-9]{64}$/.test(s);
const saved=()=>{try{return localStorage.getItem(store)||'';}catch{return '';}};
const keep=s=>{try{s?localStorage.setItem(store,s):localStorage.removeItem(store);}catch{}};
function lock(){
 session++;token='';previous='';busy=false;el('secret').value=el('q').value=el('status').textContent='';
 el('private').hidden=el('exit').hidden=true;el('login').hidden=el('new').hidden=el('keep').hidden=false;el('new').open=false;el('made').value='';el('made').hidden=true;el('log').replaceChildren();
}
el('exit').onclick=()=>{keep('');lock();};window.addEventListener('pagehide',lock);window.addEventListener('pageshow',enter);
function add(t,me=false){
 const node=document.createElement('article');node.textContent=t;if(me)node.className='me';
 const log=el('log');log.append(node);while(log.children.length>20)log.firstChild.remove();log.scrollTop=log.scrollHeight;return node;
}
function show(item,archive){
 const a=add((archive?'Архив · ':'')+item.data.timeTashkent+'\\n'+item.text);
 const d=document.createElement('details'),s=document.createElement('summary'),p=document.createElement('pre');
 s.textContent='Данные на момент ответа';p.textContent=JSON.stringify(item.data,null,2);
 d.append(s,p);a.append(d);
}
async function run(question){
 if(busy)return;
 const login=!el('login').hidden,rev=session;
 busy=true;el('status').textContent=question?'Сверяю данные…':'Загружаю разборы…';
 if(question)add(question,true);
 try{
 const r=await fetch(question?'/chat':'/reports',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({question,previous}),signal:AbortSignal.timeout(45000)});
 if(session!==rev)return;
 if(r.status===401||r.status===403){keep('');lock();el('status').textContent='Проверь личный ключ и настройку сервиса.';return;}
 if(!r.ok)throw Error();
 const j=await r.json();if(session!==rev)return;
 el('private').hidden=el('exit').hidden=false;el('login').hidden=el('new').hidden=el('keep').hidden=true;if(login)keep(el('remember').checked?token:'');
 el('status').textContent='';
 if(question){show(j,false);previous=question;}
 else{
 if(!j.reports.length)add('Пока нет разборов. Расписание — 09:00, 14:00, 20:00. Можно задать вопрос сейчас.');
 for(const item of j.reports.slice().reverse())show(item,true);
 }
 el('log').scrollTop=el('log').scrollHeight;
 }catch{if(session===rev){if(login)token='';el('status').textContent='Нет ответа. Проверь соединение, источники или лимит ИИ.';}}
 finally{if(session===rev)busy=false;}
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
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>run(b.id==='reports'?'':b.textContent));
</script></html>`;
