import React,{useEffect,useState} from 'react';
import {pathForDeal} from './route.js';

const reasons={rotation:'По очереди',weight:'По весу',contact:'По контакту',company:'По компании'};
const days=['Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
const full=()=>['00:00','23:59'];
export function Schedule({member,name,update}){
 const week=member.schedule||days.map(full);
 const set=(i,value)=>update(week.map((old,j)=>j===i?value:old));
 return <details><summary>{name} · {member.schedule?'График работы':'Ежедневно 00:00–23:59'}</summary>
  {week.map((slot,i)=><div key={i} style={{display:'flex',alignItems:'center',gap:8}}>
   <label><input type="checkbox" checked={!!slot} onChange={e=>set(i,e.target.checked?full():null)}/> {days[i]}</label>
   {slot?slot.map((value,k)=><input key={k} aria-label={days[i]+(k?' конец':' начало')} type="time" required value={value}
    onChange={e=>set(i,slot.map((v,j)=>j===k?e.target.value:v))}/>):'Выходной'}
  </div>)}
  <button type="button" onClick={()=>update(null)}>Все дни круглосуточно</button>
 </details>
}

export default function AssignmentReport({api,rules,users,onError}){
 const [days,setDays]=useState(7),[rule,setRule]=useState(''),[person,setPerson]=useState(''),[id,setId]=useState('');
 const [data,setData]=useState(null),[page,setPage]=useState(0),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let current=true;
  setData(null);
  api('/automation-assignments?days='+days).then(value=>{if(current)setData(value)}).catch(e=>{if(current)onError(e)});
  return ()=>{current=false};
 },[days,refresh]);
 const rows=(data?.rows||[]).filter(r=>(!rule||r.rule_id===Number(rule))&&(!person||r.owner_id===Number(person))&&(!id||String(r.deal_id)===id));
 const who=id=>users.find(u=>u.id===id)?.name||'Удалённый сотрудник';
 const queue=id=>rules.find(r=>r.id===id)?.name||'#'+id;
 const owners=[...new Set(rows.map(r=>r.owner_id))];
 const filter=setter=>e=>{setter(e.target.value);setPage(0)};
 return <section className="settings-card">
  <div className="settings-card-title"><h2>Статистика распределения по менеджерам</h2>
   <button onClick={()=>{setPage(0);setRefresh(x=>x+1)}}>Обновить отчёт</button></div>
  <div className="settings-form-row">
   <select aria-label="Период распределения" value={days} onChange={filter(setDays)}>{[7,30,90].map(d=><option key={d} value={d}>{d} дней</option>)}</select>
   <select aria-label="Очередь" value={rule} onChange={filter(setRule)}><option value="">Все очереди</option>{[...new Map((data?.rows||[]).filter(r=>r.rule_id<0).map(r=>[r.rule_id,r.rule_name]))].map(([id,name])=><option key={id} value={id}>{name} · обычное распределение</option>)}{rules.filter(r=>r.actions.some(a=>a.type==='assign_weighted')).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>
   <select aria-label="Менеджер очереди" value={person} onChange={filter(setPerson)}><option value="">Все менеджеры</option>{users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select>
   <input placeholder="ID сделки" inputMode="numeric" value={id} onChange={filter(setId)}/>
  </div>
  {!data?<p>Загрузка…</p>:!rows.length?<p>За выбранный период нет назначений в журнале OpenCRM.</p>:<>
   <p>Назначений · {rows.length} · {data.zone}</p>
   {owners.map(owner=>{
    const list=rows.filter(r=>r.owner_id===owner);
    return <p key={owner??0}>{who(owner)} · <b>{list.length} ({(list.length/rows.length*100).toFixed(1)}%)</b> · {Object.entries(reasons).map(([k,label])=>label+' '+list.filter(r=>r.reason===k).length).join(' · ')}</p>
   })}
   <h3>Журнал распределения</h3>
   {rows.slice(page*25,page*25+25).map(r=><div className="settings-form-row" key={r.rule_id+'-'+r.deal_id}>
    {r.stamp} <a href={pathForDeal(r.deal_id)}>#{r.deal_id}</a> {who(r.owner_id)} · {reasons[r.reason]} · {r.rule_name||queue(r.rule_id)}
   </div>)}
   <button disabled={!page} onClick={()=>setPage(page-1)}>Назад</button> {page+1} / {Math.ceil(rows.length/25)} <button disabled={(page+1)*25>=rows.length} onClick={()=>setPage(page+1)}>Далее</button>
  </>}
 </section>
}
