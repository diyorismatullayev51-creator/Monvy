'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {newsScan}=require('../agent/news.js');
const M=require('../site/desk-math.js');

test('news freshness uses the date inside the file, not the file time',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nt-')), f=path.join(dir,'news.json'), real=global.fetch;
  t.after(()=>{global.fetch=real;fs.rmSync(dir,{recursive:true,force:true});});
  let calls=0;
  global.fetch=async()=>{calls++;return {ok:true,json:async()=>[{date:'2026-12-31T08:30:00-05:00',title:'CPI',country:'USD',impact:'High'}]};};
  const put=at=>fs.writeFileSync(f,JSON.stringify({at,items:[]}));           // mtime = сейчас, как после git clone
  put(new Date(Date.now()-10*864e5).toISOString());
  await newsScan(dir);assert.equal(calls,1);
  assert.equal(JSON.parse(fs.readFileSync(f)).items.length,1);
  assert.equal(await newsScan(dir),'свежие');assert.equal(calls,1);
  put(new Date(Date.now()+864e5).toISOString());await newsScan(dir);assert.equal(calls,2);
  fs.writeFileSync(f,'{');await newsScan(dir);assert.equal(calls,3);
  // Сбой источника: старая копия цела
  put('2026-12-21T00:00:00Z');const was=fs.readFileSync(f,'utf8');
  global.fetch=async()=>({ok:false,status:429});
  await assert.rejects(newsScan(dir));assert.equal(fs.readFileSync(f,'utf8'),was);
});

test('market map with breaks: last 24 traded candles, real period, nothing filled in',()=>{
  const h=M.hour, end=Date.UTC(2026,11,31,5), now=end+18e5, rows=[];
  // 40 часов подряд, час 22:00 UTC без торгов
  for(let i=40,p=100;i>0;i--){const t=end-i*h;if(new Date(t).getUTCHours()===22)continue;rows.push([t,p,p+2,p-1,++p]);}
  const all=[...rows,[end,1,1,1,1]];                                      // последняя свеча ещё открыта
  const r=M.heat(all,now,true), w=rows.slice(-24);
  assert.equal(M.heat(all,now),null);
  assert.equal(r.start,w[0][0]);assert.equal(r.end,end);assert.equal(r.gap,1);
  assert.ok(Math.abs(r.change-100*(w[23][4]/w[0][1]-1))<1e-9);assert.ok(r.vol>0);
  assert.deepEqual(M.heat([...all].reverse(),now,true),r);
  assert.equal(M.heat(rows.slice(-23),now,true),null);
  assert.equal(M.heat(rows.map((x,i)=>i===rows.length-3?[x[0],5,4,3,5]:x),now,true),null);
  assert.equal(M.heat(rows,now+11*M.day,true),null);
  // Рынок закрыт: период остаётся реальным, а не «до текущего часа»
  assert.equal(M.heat(rows,now+2*M.day,true).end,end);
});

test('i18n: numbers keep the same order in every language',()=>{
  const src=fs.readFileSync(require.resolve('../site/i18n.js'),'utf8');
  const D=new Function('return '+src.slice(src.indexOf('const D = [')+10,src.indexOf('\n  ];')+4))();
  for(const row of D) if(row[0].includes('#')) for(const t of row.slice(1)) assert.equal((t.match(/#/g)||[]).length<=(row[0].match(/#/g)||[]).length,true,row[0]);
});
