// Offline research only. All timestamps are bar opens in UTC seconds.
const Lab=(()=>{
'use strict';
const names=['London Breakout','NY Opening Range','Bollinger + RSI','EMA Pullback','Supply & Demand'];
const base=[1.5,2], cache=new Map();
function clock(zone){
 const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 return t=>{
  const key=zone+Math.floor(t/86400);
  // Session windows are on weekdays. DST offsets are read at local daytime.
  if(!cache.has(key)){
   const noon=Math.floor(t/86400)*86400+43200;
   const [h,m]=fmt.format(new Date(noon*1000)).split(':').map(Number);
   cache.set(key,(h-12)*60+m);
  }
  return (t/60+cache.get(key)+1440)%1440;
 };
}
function prepare(rows){
 const london=clock('Europe/London'),ny=clock('America/New_York');
 let fast,slow,atr,up=0,down=0,day,zone,ld,us;
 const out=names.map(()=>[]);
 for(let i=0;i<rows.length;i++){
  const [t,o,h,l,c]=rows[i],p=rows[i-1]?.[4]??o;
  if(!Number.isSafeInteger(t)||t%900||t<946684800||t+900>Date.now()/1000||
     (i&&t<=rows[i-1][0])||![o,h,l,c].every(v=>Number.isFinite(v)&&v>0)||
     l>Math.min(o,c)||h<Math.max(o,c))throw Error('Проверьте время UTC и OHLC в строке '+(i+1));
  const prev=atr, tr=Math.max(h-l,Math.abs(h-p),Math.abs(l-p));
  atr=atr===undefined?tr:(atr*13+tr)/14;
  fast=(fast??c)+(c-(fast??c))*2/21; slow=(slow??c)+(c-(slow??c))*2/51;
  up=(up*13+Math.max(0,c-p))/14;down=(down*13+Math.max(0,p-c))/14;
  const d=Math.floor(t/86400);
  if(day!==d){day=d;ld={};us={};zone=null}
  const signal=(k,side)=>{if(i>=200&&atr>0&&side)out[k].push([i,side,atr])};
  function range(k,s,m,start,minutes){
   if(m>=start&&m<start+minutes){
    s.h=Math.max(s.h??h,h);s.l=Math.min(s.l??l,l);s.n=(s.n||0)+1;
   }else if(!s.done&&s.n===minutes/15&&m>=start+minutes&&m<start+minutes+120){
    const side=c>s.h?1:c<s.l?-1:0;
    if(side){signal(k,side);s.done=true}
   }
  }
  if((d+4)%7!==0&&(d+4)%7!==6){
   range(0,ld,london(t),360,120);
   range(1,us,ny(t),570,30);
  }
  if(i<20)continue;
  let avg=0,ss=0;
  for(let j=i-20;j<i;j++){const v=rows[j][4];avg+=v;ss+=v*v}
  avg/=20; const band=2*Math.sqrt(Math.max(0,ss/20-avg*avg)),rsi=100*up/(up+down||1);
  if(l<avg-band&&c>=avg-band&&rsi<35)signal(2,1);
  else if(h>avg+band&&c<=avg+band&&rsi>65)signal(2,-1);
  if(fast>slow&&p>fast&&l<=fast&&c>fast&&c>o)signal(3,1);
  else if(fast<slow&&p<fast&&h>=fast&&c<fast&&c<o)signal(3,-1);
  if(zone){
   const {hi,lo,side,at}=zone;
   if(i-at>24||(side>0?l<lo:h>hi))zone=null;
   else if(l<=hi&&h>=lo){
    if(side>0?c>hi:c<lo)signal(4,side);
    zone=null;
   }
  }
  const [,po,ph,pl,pc]=rows[i-1];
  if(Math.abs(c-o)>1.5*prev&&rows[i-1][0]+900===t&&((c>ph&&pc<po&&c>o)||(c<pl&&pc>po&&c<o)))
   zone={hi:ph,lo:pl,side:c>o?1:-1,at:i};
 }
 return out;
}
function run(rows,signals,a,b,[mult,rr],cost){
 let n=0,w=0,total=0,peak=0,dd=0,gain=0,loss=0,busy=a-1;
 for(const [i,side,vol] of signals){
  const entry=i+1;
  if(i<a||entry>=b||entry<=busy||rows[entry][0]-rows[i][0]!==900)continue;
  const price=rows[entry][1],risk=mult*vol;
  if(!(risk>0))continue;
  let pnl;
  for(let j=entry;j<Math.min(b,entry+16);j++){
   const [,o,h,l,c]=rows[j],gap=side*(o-price);
   busy=j;
   if(gap<=-risk){pnl=gap;break}
   if(gap>=risk*rr){pnl=risk*rr;break}
   if(side*((side>0?l:h)-price)<=-risk){pnl=-risk;break}
   if(side*((side>0?h:l)-price)>=risk*rr){pnl=risk*rr;break}
   pnl=side*(c-price);
  }
  const r=(pnl-cost)/risk;
  n++; if(r>0){w++;gain+=r}else loss-=r;
  total+=r;peak=Math.max(peak,total);dd=Math.max(dd,peak-total);
 }
 return {n,w,total,dd,avg:n?total/n:0,pf:loss?gain/loss:null};
}
function evaluate(rows,cost=.4){
 if(!Array.isArray(rows)||rows.length<3000||rows.length>150000||!Number.isFinite(cost)||cost<0||cost>100)throw Error('Нужно 3 000–150 000 свечей M15 и расходы от 0 до 100 USD.');
 const signals=prepare(rows),len=rows.length,a=Math.floor(len*.6),b=Math.floor(len*.8),mid=Math.floor(a/2);
 const score=r=>r.total-r.dd;
 const result=signals.map((sig,k)=>{
  const test=(u,v,params,c=cost)=>run(rows,sig,u,v,params,c);
  let choice=base,best=-Infinity;
  for(const m of [1,1.5,2])for(const rr of [1.5,2,3]){
   const params=[m,rr],left=test(200,mid,params),right=test(mid,a,params);
   if(Math.min(left.n,right.n)<20||Math.min(left.total,right.total)<=0)continue;
   const rank=Math.min(score(left),score(right));
   if(rank>best){choice=params;best=rank}
  }
  const valid=test(a,b,choice),ref=test(a,b,base);
  const accept=best>0&&valid.n>=20&&valid.total>0&&score(valid)>score(ref);
  const params=accept?choice:base;
  return {k,params,accept,valid:accept?valid:ref,baseline:test(b,len,base),final:test(b,len,params),stress:test(b,len,params,cost*2)};
 });
 const date=i=>new Date(rows[i][0]*1000).toISOString().slice(0,16).replace('T',' ');
 return {len,cost,start:date(0),validation:date(a),check:date(b),end:date(len-1),result};
}
function parse(csv){
 const rows=csv.trim().split(/\r?\n/).map(s=>s.split(/[,;\t]/).map(x=>x.trim()));
 if(/^(time|epoch|timestamp|date)$/i.test(rows[0][0]))rows.shift();
 return rows.map(r=>{
  if(r.length<5)throw Error('Не хватает столбцов OHLC');
  const t=/^\d{10}$/.test(r[0])?+r[0]:/Z$/.test(r[0])?Date.parse(r[0])/1000:NaN;
  return [t,...r.slice(1,5).map(Number)];
 });
}
return {evaluate,parse,run,names};
})();
if(typeof module!=='undefined')module.exports=Lab;
if(typeof self!=='undefined'&&typeof document==='undefined')self.onmessage=async({data})=>{
 try{
  const csv=await data.file.text();
  self.postMessage({report:Lab.evaluate(Lab.parse(csv),data.cost)});
 }catch(e){self.postMessage({error:e.message})}
};
