// Display only. Data crosses this boundary as prices, times and aggregate demo results.
window.MonvyDesk = (() => {
  'use strict';
  const M=window.DeskMath, $=id=>document.getElementById(id);
  const now=()=>Date.now(), volume=!!$('stage') && !$('page-home');
  const language=window.MonvyLang?.lang||'ru';
  const time=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Tashkent',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const clock=t=>time.format(t);
  const stampDay=t=>{const [,m,d]=M.tashDay(t).split('-');return d+'.'+m+' '+clock(t);};
  const usd=n=>(n>=.005?'+':'')+n.toFixed(2)+' $';
  const pct=n=>(n>0?'+':'')+n.toFixed(2)+'%';
  function el(tag,text,cls) {
    const node=document.createElement(tag);
    if (cls) node.className=cls;
    node.textContent=text; return node;
  }
  function set(node,text) {
    if (!node) return;
    const label=window.MonvyLang?.t(String(text))??String(text);
    if(node.textContent!==label) node.textContent=label;
  }
  const get=(k,session=false)=>{
    try {return JSON.parse((session?sessionStorage:localStorage).getItem('monvy.ui.'+k));} catch {return null;}
  };
  function save(k,value,session=false) {
    try { (session?sessionStorage:localStorage).setItem('monvy.ui.'+k,JSON.stringify(value));return true; }
    catch {return false;}
  }
  const labels={xau:'XAUUSD · Deriv',nas:'NAS100 · Deriv',btc:'BTCUSDT · Binance',eth:'ETHUSDT · Binance',mt:'Exness · Bid'};
  const sourceNames={xau:'Deriv',nas:'Deriv',btc:'Binance',eth:'Binance',mt:'Exness'};
  const prices=new Map();
  let alerts=get('alerts');
  if (!Array.isArray(alerts)) alerts=[];
  alerts=alerts.filter(a=>a && Object.hasOwn(labels,a.id) && Number.isFinite(a.level) && a.level>0 && Number.isFinite(a.since)).slice(0,30);
  let selected='',state='home',goldWatch,nasWatch,flash,previousSession='',stamp=0;
  function tick(id,p,at,gen) {
    const prev=prices.get(id);
    if (!Object.hasOwn(labels,id) || !Number.isFinite(p) || p<=0 || !Number.isFinite(at) || at<=0 ||
        at>now()+3000 || (prev && (at<prev.at || (at===prev.at && p===prev.p)))) return;
    prices.set(id,{p,at,gen});
    if (document.hidden) return;
    for (const a of alerts) {
      if (a.id!==id || a.done || !(id==='nas' ? M.cross(a,prev,{p,at,gen},now()) : M.hit(a,p,at,now()))) continue;
      a.done=at; a.price=p;
      save('alerts',alerts); drawAlerts();
      const host=$('md-dialog').open?$('md-notice'):$('md-flash');
      set(host,labels[id]+' · '+p+' · достигнут уровень '+a.level);
      clearTimeout(flash);
      flash=setTimeout(()=>{set($('md-flash'),'');set($('md-notice'),'');},12000);
    }
  }
  function drawAlerts() {
    const box=$('md-alert-list'); box.replaceChildren();
    for(const a of alerts) {
      const row=el('div','','md-row');
      row.append(el('span',labels[a.id]+' '+(a.direction==='up'?'≥':'≤')+' '+a.level+
        (a.done?' · '+M.tashDay(a.done)+' '+clock(a.done)+' · '+a.price:' · ожидает')));
      const b=el('button','Удалить');
      b.type='button'; b.onclick=()=>{alerts=alerts.filter(x=>x!==a);save('alerts',alerts);drawAlerts();watch();};
      row.append(b);box.append(row);
    }
  }
  const fields=[
    ['balance','Баланс, $'],['risk','Риск, %'],['entry','Цена входа'],['stop','Стоп'],
    ['tick','Размер тика'],['value','Тик на 1 лот, $'],['step','Шаг лота'],['min','Минимум, лот'],['max','Максимум, лот']
  ];
  function tools() {
    const d=el('dialog','','md');d.id='md-dialog';
    d.innerHTML=`<div class="md-heading"><strong>Инструменты</strong><button id="md-exit" aria-label="Закрыть">×</button></div>
      <div id="md-notice" role="status"></div>
      <details id="md-quotes"><summary>Exness · цена из MT5</summary>
        <p>Отдельный источник только для просмотра. Откройте MT5 и запустите модуль Monvy Quote на своём ПК. На iPhone нужен приватный HTTPS-адрес компьютера в Tailscale.</p>
        <form id="md-link"><label>Адрес модуля<input type="url" name="url" placeholder="http://127.0.0.1:8765" required></label>
        <button>Подключить</button> <button type="button" id="md-off">Отключить</button></form>
        <small>Без логина и ключа бота. Адрес хранится до закрытия вкладки.</small><p id="md-link-msg" role="status"></p>
      </details>
      <details id="md-bell"><summary>Оповещения о цене</summary>
        <p>Одно срабатывание при выполнении условия по свежей цене. Только в открытой активной вкладке, при наличии потока. Время Ташкента.</p>
        <p>NAS100: срабатывает, когда цена пересекает уровень. Первая цена и цена после обрыва связи не считаются.</p>
        <form id="md-rule"><label>Источник<select name="asset"></select></label>
        <output id="md-current"></output><div class="md-grid"><label>Условие<select name="side"><option value="up">Цена ≥</option><option value="down">Цена ≤</option></select></label>
        <label>Уровень<input name="level" inputmode="decimal" required></label></div><button>Добавить</button></form>
        <div id="md-alert-list"></div>
      </details>
      <details id="md-lot"><summary>Калькулятор лота и риска</summary>
        <p>Счёт в USD. Возьмите шаг, лимиты лота и стоимость тика убытка из спецификации инструмента вашего брокера. Линейный расчёт без комиссий, проскальзывания и проверки маржи.</p>
        <form id="md-calc"><div class="md-grid"></div><button>Рассчитать</button>
        <output id="md-result"></output></form>
        <small>Расчёт не меняет настройки и не отправляет ордер.</small>
      </details>`;
    d.setAttribute('aria-label','Инструменты');
    const toast=el('div','','md-toast');toast.id='md-flash';toast.setAttribute('role','status');
    document.body.append(d,toast);
    $('md-exit').onclick=()=>d.close();
    const form=$('md-calc');
    for (const [key,name] of fields) {
      const label=el('label',name),input=el('input','');
      input.name=key;input.required=true;input.inputMode='decimal';label.append(input);
      form.querySelector('.md-grid').append(label);
    }
    form.oninput=()=>set($('md-result'),'');
    const number=s=>Number(s.trim().replace(',','.'));
    form.onsubmit=e=>{
      e.preventDefault();
      const r=M.sizeLot(Object.fromEntries(fields.map(([k])=>[k,number(form.elements[k].value)])));
      set($('md-result'),!r?'Проверьте числа, стоп и параметры инструмента.':!r.lots?'Минимальный лот превышает заданный риск.':
        r.lots+' лот · риск '+r.loss.toFixed(2)+' $ из '+r.cap.toFixed(2)+' $');
    };
    const rule=$('md-rule');
    for (const [k,v] of Object.entries(labels)) rule.elements.asset.add(new Option(v,k));
    rule.onchange=update;
    rule.onsubmit=e=>{
      e.preventDefault();
      const id=rule.elements.asset.value,level=number(rule.elements.level.value);
      if (!(level>0 && Number.isFinite(level)) || alerts.length>=30) return set($('md-notice'),'Введите положительную цену. Максимум 30 записей.');
      if (id==='mt' && !origin) return set($('md-notice'),'Сначала подключите модуль Exness.');
      alerts.unshift({id,level,direction:rule.elements.side.value,since:now()});
      set($('md-notice'),save('alerts',alerts)?'Оповещение создано':'Оповещение доступно до перезагрузки страницы');
      rule.elements.level.value=''; drawAlerts();watch();
    };
    drawAlerts();
    document.querySelectorAll('[data-md-tools]').forEach(b=>b.onclick=()=>{
      const key=b.dataset.mdTools||'bell';
      for (const x of d.querySelectorAll('details')) x.open=x.id==='md-'+key;
      if (Object.hasOwn(labels,selected)) rule.elements.asset.value=selected;
      d.showModal();d.scrollTop=0;update();
    });
    d.onclose=()=>set($('md-notice'),'');
    $('md-link').elements.url.value=origin||M.endpoint(location.origin)||'http://127.0.0.1:8765';
    $('md-link').onsubmit=e=>{
      e.preventDefault();
      const url=M.endpoint(e.target.elements.url.value);
      if (!url) return set($('md-link-msg'),'Разрешены только localhost:8765, 127.0.0.1:8765 и https://компьютер.сеть.ts.net');
      link(url);
    };
    $('md-off').onclick=()=>link('');
  }
  // Optional, isolated read-only companion. Never reuse any trading credential.
  let origin=M.endpoint(get('readOnly',true)), quote=null, pending=null, next=0, issue='', delay=1500;
  function link(url) {
    pending?.abort();pending=null;origin=url;quote=null;issue='';next=0;delay=1500;
    prices.delete('mt');save('readOnly',url,true); update();
  }
  async function pull() {
    if (!origin || pending || now()<next || document.hidden) return;
    const ctl=pending=new AbortController(),timer=setTimeout(()=>ctl.abort(),4500);
    try {
      const r=await fetch(origin+'/monvy/quote',{method:'GET',cache:'no-store',credentials:'omit',
        referrerPolicy:'no-referrer',redirect:'error',signal:ctl.signal});
      if (!r.ok) throw Error();
      const q=M.quote(await r.json(),now());
      if (pending!==ctl) return;
      if (!q || (q.time<quote?.time)) throw Error();
      quote=q;issue='';delay=1500;
      if(q.fresh) tick('mt',+q.bid,q.time);
    } catch {
      if (pending===ctl) {issue='Нет связи с MT5';delay=Math.min(delay*2,30000);}
    } finally {
      clearTimeout(timer);
      if (pending===ctl) {pending=null;next=now()+delay;showQuote();}
    }
  }
  function showQuote() {
    const age=quote?Math.max(0,Math.floor((now()-quote.time)/1000)):0;
    const msg=!origin?'Exness · подключить MT5':issue||(!quote?'Exness · подключение…':age>=15?
      'Exness · устарело · '+age+' с':'Exness '+quote.symbol+' · '+age+' с\nBid '+quote.bid+'   Ask '+quote.ask+'   Спред '+quote.spread);
    set($('md-link-msg'),msg);
    for (const b of document.querySelectorAll('.md-exness')) {
      set(b,msg); b.hidden=b.dataset.scope==='chart' && selected!=='xau';
    }
  }
  // Additional alert streams only while the browser tab is visible and a rule needs them.
  let sock=null,attempt=0,after=0,started=0;
  function watch() {
    const need=id=>!document.hidden && alerts.some(a=>a.id===id&&!a.done);
    if (need('xau')&&!goldWatch) goldWatch=GoldFeed.subscribe(q=>{if(q.kind==='live')tick('xau',+q.value,q.last*1000);});
    if (!need('xau')&&goldWatch) {goldWatch();goldWatch=null;}
    if (need('nas')&&!nasWatch) nasWatch=NasFeed.subscribe(q=>{if(q.kind==='live')tick('nas',+q.value,q.last*1000,q.generation);});
    if (!need('nas')&&nasWatch) {nasWatch();nasWatch=null;}
    const extra=['btc','eth'].filter(k=>need(k) && state!=='home' && !(selected===k && (volume||state==='chart')));
    const streams=extra.map(k=>k+'usdt@ticker').join('/');
    if (sock && (sock.streams!==streams || now()-started>24000 && extra.some(k=>now()-(prices.get(k)?.at||0)>24000))) {
      const old=sock;sock=null;old.close();after=now()+1000;
    }
    if(!streams||sock||now()<after) return;
    started=now();
    try {
      const s=sock=new WebSocket('wss://data-stream.binance.vision/stream?streams='+streams);s.streams=streams;
      s.onmessage=e=>{
        if(s!==sock)return;
        try {
          const m=JSON.parse(e.data).data,id=extra.find(k=>k.toUpperCase()+'USDT'===m.s);
          if(id){tick(id,+m.c,m.E);attempt=0;}
        } catch {}
      };
      s.onclose=()=>{if(s===sock){sock=null;after=now()+Math.min(30000,1000*2**attempt++);}};
    } catch {sock=null;after=now()+10000;}
  }
  let heatAt=0,loading=false;
  const assets={xau:['XAUUSD','frxXAUUSD'],btc:['BTCUSDT'],eth:['ETHUSDT'],eur:['EURUSD','frxEURUSD'],
    gbp:['GBPUSD','frxGBPUSD'],jpy:['USDJPY','frxUSDJPY'],nas:['NAS100','OTC_NDX']};
  async function heatmap(force=false) {
    if (loading || !$('md-heat')?.open || state!=='home' || document.hidden || (!force&&now()-heatAt<300000)) return;
    loading=true;$('md-refresh').disabled=true;
    const tiles=$('md-tiles'), strength=$('md-relative');
    tiles.replaceChildren();strength.replaceChildren();
    const relative=[], batch=now(), cells={};
    for (const [id,[name,symbol]] of Object.entries(assets)) {
      const cell=cells[id]=el('div','','md-tile');
      cell.append(el('b',name),el('small',symbol?'Deriv':'Binance'),el('strong','…'));
      tiles.append(cell);
    }
    const queue=['btc','xau','eth','eur','gbp','jpy','nas'];
    async function worker() {
      while(queue.length && $('md-heat').open && state==='home' && !document.hidden) {
        const id=queue.shift(),[name,symbol]=assets[id],cell=cells[id];
        try {
          const rows=symbol?await GoldFeed.candles('1h',60,symbol):
            await fetch('https://data-api.binance.vision/api/v3/klines?symbol='+name+'&interval=1h&limit=60',
              {signal:AbortSignal.timeout(10000)}).then(r=>r.json());
          const breaks=id==='xau'||id==='nas', r=M.heat(rows,batch,breaks);
          if(!r) {set(cell.lastChild,breaks?'Нет 24 свечей':'Нет 24 ч');continue;}
          cell.dataset.side=r.change>=0?'up':'down';
          cell.style.setProperty('--power',Math.min(.34,.05+Math.abs(r.change)*.055));
          set(cell.lastChild,pct(r.change));cell.append(el('small','σ 1ч '+r.vol.toFixed(2)+'%'),
            el('small',stampDay(r.start)+' – '+stampDay(r.end)+(r.gap?' · перерывы '+r.gap+' ч':''),'md-span'));
          if(['eur','gbp','jpy'].includes(id)){
            relative.push([id.toUpperCase(),M.relative(r.change,id==='jpy')]);
            strength.replaceChildren(...relative.sort((a,b)=>b[1]-a[1]).map(([k,v])=>el('b',k+' '+pct(v),v>=0?'md-up':'md-down')));
          }
        } catch {set(cell.lastChild,'Нет связи');}
      }
    }
    await Promise.all([worker(),worker()]);
    if(!relative.length) set(strength,'Нет полных данных по валютам');
    heatAt=queue.length?0:batch;
    set($('md-cutoff'),'До '+clock(Math.floor(batch/M.hour)*M.hour)+' · Ташкент');
    loading=false;$('md-refresh').disabled=false;
  }
  function sessionClock() {
    if (!$('md-sessions')?.open || state!=='home')return;
    const key=M.tashDay(now())+clock(now());
    if(previousSession===key)return;
    previousSession=key;
    const box=$('md-hours');box.replaceChildren();
    for(const s of M.sessions(now())){
      const row=el('div','','md-row');
      row.append(el('b',s.name),el('span',s.weekend?'Выходной':clock(s.start)+' – '+clock(s.end)+(M.tashDay(s.end)!==M.tashDay(s.start)?' +1':'')+' · '+M.sessionLeft(s,now()),!s.weekend&&s.active?'md-up':''));
      box.append(row);
    }
  }
  let calendar=[],highCalendar=[];
  function news(j,items,all=items) {
    calendar=items||[];
    highCalendar=(all||[]).filter(x=>x.imp==='High');
    stamp=Date.parse(j?.at);
    newsClock();
  }
  function newsClock() {
    if(!$('md-next'))return;
    const t=now(), age=t-stamp;
    if(!(age>=-60000 && age<24*M.hour)) {
      set($('md-next'),'');
      set($('nw-next'),stamp?'Календарь устарел':'Нет свежего календаря');
      return;
    }
    const e=calendar.find(x=>x.t>t);
    set($('md-next'),e?e.cur+' · '+e.title+' · '+M.duration(e.t-t):'Дальше по фильтру событий нет');
    const hi=highCalendar.find(x=>x.t>t);
    if(!hi) {set($('nw-next'),'красных новостей нет');return;}
    const mins=Math.ceil((hi.t-t)/60000);
    const left=mins>=60?Math.floor(mins/60)+' ч '+(mins%60)+' мин':mins+' мин';
    set($('nw-next'),'🔴 '+hi.cur+' · через '+left);
  }
  let reportRows=[], capital=0, pair='',period='day',month='',cacheKey='',volumeTime;
  const names={XAUUSD:'XAUUSD · PAXG',BTCUSD:'BTCUSDT',ETHUSD:'ETHUSDT'};
  function renderReport() {
    const h=M.history(reportRows,pair,period,pair?0:capital);
    const line=$('md-line'),card=$('md-balance');
    set(card,pair?'Накопленный P&L · '+names[pair]:'Демо-баланс · старт '+capital+' $');
    set($('md-net'),h.n?(pair?usd(h.net):(capital+h.net).toFixed(2)+' $'):'Нет закрытых сделок');
    set($('md-estimate'),h.estimated?'Для '+h.estimated+' сделок без лота взят лот 0.04. Итог расчётный.':'');
    line.replaceChildren();
    if(h.n) {
      const lo=Math.min(...h.points),hi=Math.max(...h.points),span=hi-lo||1;
      const coords=h.points.map((p,i)=>[3+i*314/h.n,hi===lo?51:96-90*(p-lo)/span]);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 320 104');svg.setAttribute('role','img');
      svg.setAttribute('aria-label','Минимум '+lo.toFixed(2)+' $, максимум '+hi.toFixed(2)+' $, '+h.n+' закрытий');
      for(const [pts,color,area] of [[[[3,coords[0][1]],[317,coords[0][1]]],'#555463',false],
        [coords.concat([[317,103],[3,103]]),h.net>=0?'#49d9ab':'#f27699',true],
        [coords,h.net>=0?'#49d9ab':'#f27699',false]]) {
        const poly=document.createElementNS(svg.namespaceURI,'polyline');
        poly.setAttribute('points',pts.map(p=>p.join(',')).join(' '));
        poly.setAttribute('fill',area?color:'none');poly.setAttribute('stroke',area?'none':color);
        poly.setAttribute('stroke-width','1.9');if(area)poly.setAttribute('opacity','.12');
        svg.append(poly);
      }
      line.append(svg,el('small',h.n+' закрытий · мин. '+lo.toFixed(2)+' $ · макс. '+hi.toFixed(2)+' $'));
    }
    if(!month) month=Array.from(h.days.keys()).at(-1)?.slice(0,7)||M.tashDay(now()).slice(0,7);
    const a=new Date(month+'-01T00:00Z'),grid=$('md-days');
    set($('md-month'),a.toLocaleDateString(language,{month:'long',year:'numeric',timeZone:'UTC'}));
    grid.replaceChildren(...({en:'Mo Tu We Th Fr Sa Su',tr:'Pt Sa Ça Pe Cu Ct Pa',ru:'Пн Вт Ср Чт Пт Сб Вс'})[language].split(' ').map(t=>el('small',t)));
    for(let i=0;i<(a.getUTCDay()+6)%7;i++) grid.append(el('span',''));
    set($('md-date'),'Цвет показывает итог дня. Выберите дату для подробностей.');
    while(a.toISOString().startsWith(month)){
      const key=a.toISOString().slice(0,10), row=h.days.get(key),b=el('button',a.getUTCDate());
      b.disabled=!row;
      if(row) {
        const label=key+' · сделок '+row.n+' · '+usd(row.net);
        b.setAttribute('aria-label',label);
        b.dataset.side=Math.abs(row.net)<.005?'flat':row.net>0?'up':'down';
        b.onclick=()=>{set($('md-date'),label);for(const x of grid.querySelectorAll('button'))x.setAttribute('aria-pressed',String(x===b));};
      }
      grid.append(b);a.setUTCDate(a.getUTCDate()+1);
    }
    const rows=$('md-compare');rows.replaceChildren();
    for(const [k,v] of [...h.groups].reverse()){
      const row=el('div','','md-row');
      const label=period==='week'?'С '+k:k;
      row.append(el('span',label),el('small',v.n+' сд.'),el('b',usd(v.net),v.net>0?'md-up':v.net<0?'md-down':''));
      rows.append(row);
    }
    if(!h.n)set(rows,'Нет закрытых сделок');
  }
  function report(rows,start) {
    const key=JSON.stringify([rows,start]);if(key===cacheKey)return;
    cacheKey=key; reportRows=rows;capital=start;
    if(state==='stats') renderReport();
  }
  function bindStats(onSelect) {
    $('md-pair').onchange=e=>{
      pair=e.target.value;month='';renderReport();onSelect(pair);
    };
    $('md-period').onchange=e=>{period=e.target.value;renderReport();};
    for(const b of document.querySelectorAll('[data-md-month]'))b.onclick=()=>{
      const a=new Date((month||M.tashDay(now()).slice(0,7))+'-01T00:00Z');
      a.setUTCMonth(a.getUTCMonth()+Number(b.dataset.mdMonth));month=a.toISOString().slice(0,7);renderReport();
    };
  }
  function update() {
    if(document.hidden)return;
    if(state==='home') {sessionClock();heatmap();}
    if(state==='news') newsClock();
    watch();
    if(origin && (state==='home'||selected==='xau'||$('md-dialog').open||alerts.some(a=>a.id==='mt'&&!a.done))) pull();
    showQuote();
    const dialog=$('md-dialog');
    const freshText=id=>{
      const why=id==='nas'&&{closed:'рынок закрыт',offline:'нет связи'}[NasFeed.state.kind];
      if(why) return why;
      const q=prices.get(id),age=q?Math.max(0,Math.floor((now()-q.at)/1000)):Infinity;
      return !q?'нет тиков':age<15?'тик '+age+' с назад':'устарело · '+age+' с';
    };
    if(dialog.open){
      const id=$('md-rule').elements.asset.value,p=prices.get(id);
      set($('md-current'),(p&&now()-p.at<15000?p.p+' · ':'')+freshText(id));
    }
    if(state==='home'){
      for(const id of ['btc','eth']){
        const card=document.querySelector('#mkts [data-go="'+id+'"]');
        if(!card) continue;
        let foot=card.querySelector('.md-age');
        if(!foot){foot=el('small','','md-age');card.append(foot);}
        set(foot,'Binance · '+freshText(id));
      }
    }
    if(state==='chart'||volume) {
      const name=sourceNames[selected];
      set($('md-source'),name?name+' · '+freshText(selected):'TradingView');
      if(volume && volumeTime) {
        if(name) set($('flow-src'),name+' · '+freshText(selected));
        const [t,size]=volumeTime();
        set($('md-time'),M.timeframe(t,size,now()));
      }
    }
  }
  function route(page,id) {
    state=page;selected=page==='chart'||volume?id:'';
    if(page==='stats'&&cacheKey) renderReport();
    update();
  }
  function init({onSelect,clock:barClock}={}) {
    volumeTime=barClock;
    tools();
    if(!volume) {
      bindStats(onSelect);
      $('md-sessions').ontoggle=sessionClock;
      $('md-heat').ontoggle=()=>heatmap();
      $('md-refresh').onclick=()=>heatmap(true);
    }
    setInterval(update,1000);
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){pending?.abort();watch();}
      else {next=0;update();}
    });
    window.addEventListener('online',()=>{next=0;after=0;update();});
  }
  return {init,tick,route,news,report};
})();
