(()=>{
 'use strict';
 const el=id=>document.getElementById('lab-'+id);
 let saved,worker;
 const num=x=>x===null?'—':x.toFixed(2);
 const R=x=>'<span class="'+(x<0?'m':'p')+'">'+(x>0?'+':'')+num(x)+'R</span>';
 function show(report,src){
  const {result,cost,start,end,len,validation,check}=report;
  el('source').textContent=src+' · '+len.toLocaleString('ru-RU')+' свечей · $'+num(cost)+'/унция';
  el('dates').textContent='Начало '+start+'. Проверка параметров с '+validation+'. Финальный тест с '+check+' до '+end+'. Время UTC.';
  el('message').textContent='';
  el('results').innerHTML='<b>Финальный тест</b><p class="note">'+check.slice(0,10)+' — '+end.slice(0,10)+' · после расходов. Нажмите на стратегию для сравнения с базой.</p>'+
   result.map(({k,params,accept,valid,baseline,final:r,stress})=>{
    const metrics=[['Сделки',r.n],['Винрейт',r.n?(100*r.w/r.n).toFixed(1)+'%':'—'],['PF',num(r.pf)],['Просадка',num(r.dd)+'R'],['За сделку',r.n?R(r.avg):'—'],['Расходы ×2',R(stress.total)]];
    return '<details'+(k===0?' open':'')+'><summary><strong>'+R(r.total)+'</strong>'+Lab.names[k]+'</summary>'+
     '<div class="lab-stats">'+metrics.map(([s,v])=>'<div>'+s+'<b>'+v+'</b></div>').join('')+'</div>'+
     '<div class="lab-pair"><span>'+(accept?'Подобрано':'База')+'</span><b>SL '+params[0]+' ATR · TP '+params[1]+'R</b></div>'+
     '<p class="note">База на финальном тесте '+R(baseline.total)+'. Разница '+R(r.total-baseline.total)+'. Промежуточная проверка '+R(valid.total)+'.'+(r.n<30?' Меньше 30 сделок, мало данных для вывода.':'')+'</p></details>';
   }).join('');
 }
 function cancel(){worker?.terminate();worker=null}
 function preset(){
  cancel();el('cost').disabled=false;
  if(saved)show(saved[el('cost').value],'Deriv');
 }
 el('cost').onchange=preset;
 el('reset').onclick=()=>{el('file').value='';preset()};
 el('run').onclick=()=>{
  cancel();
  const file=el('file').files[0],cost=el('usd').valueAsNumber;
  if(!file||file.size>20000000||!Number.isFinite(cost)||cost<0||cost>100){
   el('message').textContent='Выберите CSV до 20 МБ и расход от 0 до 100.';return;
  }
  el('message').textContent='Считаю…';el('cost').disabled=true;
  function fail(message){cancel();el('message').textContent=message+' Предыдущий результат не изменён.';el('cost').disabled=false}
  try{
   worker=new Worker('strategy-lab.js?v=1');
   worker.onmessage=e=>{
    if(e.data.error)return fail(e.data.error);
    show(e.data.report,'CSV · '+file.name);cancel();
   };
   worker.onerror=()=>fail('Не удалось запустить расчёт.');
   worker.postMessage({file,cost});
  }catch{fail('Браузер не запустил расчёт.')}
 };
 fetch('strategy-results.json?v=1').then(r=>r.json()).then(x=>{saved=x;if(!el('cost').disabled)preset()})
 .catch(()=>{if(!el('cost').disabled)el('source').textContent='Нет сохранённого расчёта. Можно загрузить CSV.'});
})();
