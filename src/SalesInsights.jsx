import React,{useState} from 'react';
import './sales-insights.css';

const fmt=n=>Number(n||0).toLocaleString('ru-RU',{maximumFractionDigits:1});
const money=n=>fmt(Math.round(n||0))+' ₽';
const sum=(rows,key)=>rows.reduce((acc,r)=>acc+Number(r[key]||0),0);

export function Forecast({rows}){
 const sample=rows.filter(r=>Number(r.sample)>=5);
 const horizons=[30,60,90];
 const estimate=(days,key)=>sample.reduce((acc,r)=>acc+Number(r[key])*Number(r['w'+days])/Number(r.sample),0);
 return <section className="analytics-white insights">
  <h3>ПРОГНОЗ ПРОДАЖ OPENCRM</h3>
  <p>Прогноз от сегодняшней даты по текущим сделкам воронки. Выбранный период относится к отчёту о движении сделок.</p>
  <p>Сейчас в работе {fmt(sum(rows,'n'))} сделок на {money(sum(rows,'amount'))}. Для прогноза достаточно истории у {fmt(sum(sample,'n'))} сделок.</p>
  <div className="projection">{horizons.map(days=><div key={days}>Через {days} дней<strong>{sample.length?money(estimate(days,'amount')):'Недостаточно данных'}</strong>{sample.length>0&&<>Ожидаемое число продаж · {fmt(estimate(days,'n'))}</>}</div>)}</div>
  <details><summary>Как рассчитан прогноз по этапам</summary>
   <p>Для каждого этапа берём первое подтверждённое попадание сделки за 365 дней, закончившихся 90 дней назад. Доля выигранных за указанный срок применяется к числу и бюджету текущих сделок. При менее чем пяти наблюдениях этап исключается. Даты фильтра на прогноз не влияют.</p>
   <table><thead><tr><th>Этап</th><th>Сейчас</th><th>Бюджет</th><th>Наблюдений</th>{horizons.map(d=><th key={d}>{d} дн.</th>)}</tr></thead>
    <tbody>{rows.map(r=><tr key={r.id}><td>{r.name}</td><td>{fmt(r.n)}</td><td>{money(r.amount)}</td><td>{fmt(r.sample)}</td>{horizons.map(d=><td key={d}>{r.sample>=5?<>{fmt(100*r['w'+d]/r.sample)}%<br/><small>{fmt(r.n*r['w'+d]/r.sample)} продаж · {money(r.amount*r['w'+d]/r.sample)}</small></>:'—'}</td>)}</tr>)}</tbody></table>
  </details>
 </section>;
}

const columns=[['working','Сделок в работе'],['budget','Бюджет'],['notes','Примечания'],['tasks','Задач в работе'],['added','Новые'],['completed','Завершены'],['results','С результатом'],['late','С просрочкой'],['purchases','Победы'],['revenue','Выручка']];
export function Staff({rows}){
 const [team,setTeam]=useState(''),[query,setQuery]=useState(''),[sort,setSort]=useState('revenue'),[sign,setSign]=useState(-1);
 const visible=rows.filter(r=>(!team||(r.team||'Без отдела')===team)&&r.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>sign*(Number(a[sort]||0)-Number(b[sort]||0)));
 const cells=r=>columns.map(([k])=><td key={k}>{['budget','revenue'].includes(k)?money(r[k]):fmt(r[k])}</td>);
 return <section className="analytics-white insights">
  <div className="sales-controls"><select aria-label="Группа сотрудников" value={team} onChange={e=>setTeam(e.target.value)}><option value="">Все группы</option>{[...new Set(rows.map(r=>r.team||'Без отдела'))].map(t=><option key={t}>{t}</option>)}</select>
   <input type="search" placeholder="Найти сотрудника" value={query} onChange={e=>setQuery(e.target.value)}/></div>
  <p>В работе — открытые хотя бы часть периода по датам создания и закрытия. Ответственный и бюджет текущие. Просрочка включает задачи, завершённые после срока. Задачи без сделки входят в режим «Все воронки».</p>
  <table><thead><tr><th>Сотрудник</th>{columns.map(([k,name])=><th key={k}><button onClick={()=>{setSign(k===sort?-sign:-1);setSort(k)}}>{name} {k===sort?(sign===1?'↑':'↓'):''}</button></th>)}</tr></thead>
   <tbody>{visible.map(r=><tr key={r.id}><td>{r.name}</td>{cells(r)}</tr>)}</tbody>
   <tfoot><tr><td>Итого</td>{cells(Object.fromEntries(columns.map(([k])=>[k,sum(visible,k)])))}</tr></tfoot>
  </table>
 </section>;
}

function Group({rows,field,title,cash}){
 const [expanded,expand]=useState(false);
 const groups=new Map();
 for(const r of rows){
  const name=r[field]||'Без ответственного',id=field==='owner'?r.owner_id:field==='stage'?r.stage_id:name;
  const group=groups.get(id)||{name,id,n:0,amount:0};
  group.n+=Number(r.n);group.amount+=Number(r.amount||0);groups.set(id,group);
 }
 const list=Array.from(groups.values()).sort((a,b)=>b.n-a.n);
 const n=sum(rows,'n');
 return <section className="analytics-white insights"><h3>{title}</h3>
  {list.slice(0,expanded?list.length:6).map(g=><div className="insight-bar" key={g.id??'none'}>
    <span>{g.name}</span><progress max={n} value={g.n}/><b>{fmt(g.n)} · {fmt(g.n*100/n)}% {cash&&' · '+money(g.amount)}</b>
  </div>)}
  {list.length>6&&<button className="sales-link" onClick={()=>expand(!expanded)}>{expanded?'Свернуть':'Показать все'}</button>}
  <p>Всего {fmt(n)} {cash&&' · '+money(sum(rows,'amount'))}</p>
 </section>;
}
export function Breakdown({data}){
 if(!data)return null;
 return <><p>Созданные за период сделки и связанные задачи выбранной воронки. Контакты по всему аккаунту в пределах ваших прав.</p>
 <div className="analytics-summary-grid">
  <Group title="ЭТАПЫ НОВЫХ СДЕЛОК" rows={data.deals} field="stage" cash/>
  <Group title="СДЕЛКИ ПО МЕНЕДЖЕРАМ" rows={data.deals} field="owner" cash/>
  <Group title="КОНТАКТЫ ПО МЕНЕДЖЕРАМ" rows={data.contacts} field="owner"/>
  <Group title="ЗАДАЧИ ПО ТИПУ" rows={data.tasks} field="task_type"/>
  <Group title="ЗАДАЧИ ПО МЕНЕДЖЕРАМ" rows={data.tasks} field="owner"/>
 </div></>;
}
