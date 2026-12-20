import {Forecast,Staff,Breakdown} from './SalesInsights.jsx';
import TaskReport from './TaskReport.jsx';
import SalesMovements from './SalesMovements.jsx';
import CohortReport from './CohortReport.jsx';
import {formatDateTime,accountCalendarDate} from './date-time.js';
import React, {useMemo, useState} from 'react';
import {ChevronDown, ChevronRight, Filter, Menu, RefreshCw} from 'lucide-react';
import './analytics.css';
import {useAnalyticsReport} from './useAnalyticsReport.js';
import {CallsReport, GoalsReport} from './AnalyticsReports.jsx';

const money=n=>new Intl.NumberFormat('ru-RU').format(Number(n)||0)+' ₽';
const num=n=>new Intl.NumberFormat('ru-RU').format(Number(n)||0);
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const shortDate=s=>new Date(`${s}T12:00:00`).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
const tabs=[['pipeline','Анализ продаж'],['summary','Сводный отчет'],['people','Отчет по сотрудникам'],['events','Список событий'],['calls','Звонки'],['goals','Цели'],['movement','Переходы между этапами'],['cohort','Когортная конверсия'],['tasks','Отчет по задачам']];
function eventColumns(e){
 if(e.completed_at!==undefined)return [e.event.split(' · ')[0],null,null];
 if(e.before_stage||e.after_stage)return ['Смена этапа',e.before_stage,e.after_stage];
 const m=/^(.+?): (.*?) → (.*)$/.exec(e.event||'');
 return m?m.slice(1):[e.event,null,null];
}

function Trend({rows,from,to,unit}){
  const points=useMemo(()=>{
    const totals=new Map();for(const row of rows){const key=unit==='month'?row.day.slice(0,7):unit==='week'?iso((()=>{const date=new Date(`${row.day}T12:00:00`);date.setDate(date.getDate()-(date.getDay()+6)%7);return date})()):row.day;totals.set(key,(totals.get(key)||0)+row.count)}
    const result=[],cursor=new Date(`${from}T12:00:00`),end=new Date(`${to}T12:00:00`);
    if(unit==='month')cursor.setDate(1);if(unit==='week')cursor.setDate(cursor.getDate()-(cursor.getDay()+6)%7);
    while(cursor<=end&&result.length<370){const key=iso(cursor);result.push({key,count:totals.get(unit==='month'?key.slice(0,7):key)||0});if(unit==='month')cursor.setMonth(cursor.getMonth()+1);else cursor.setDate(cursor.getDate()+(unit==='week'?7:1))}
    return result;
  },[rows,from,to,unit]);
  const max=Math.max(1,...points.map(p=>p.count)),width=850,height=220,pad=20;
  const positions=points.map((p,i)=>({x:pad+(width-pad*2)*(points.length===1?.5:i/(points.length-1)),y:height-pad-(height-pad*2)*p.count/max,...p}));
  const path=positions.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  return <div className="analytics-chart"><div className="chart-y"><span>{num(max)}</span><span>{num(Math.round(max/2))}</span><span>0</span></div><div className="chart-main"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Количество новых сделок за период" preserveAspectRatio="none"><line x1="0" x2={width} y1={height-pad} y2={height-pad} stroke="#e6e8eb"/><line x1="0" x2={width} y1={height/2} y2={height/2} stroke="#eff0f2"/><line x1="0" x2={width} y1={pad} y2={pad} stroke="#eff0f2"/>{positions.length>1&&<path d={path} fill="none" stroke="#61a9dd" strokeWidth="2.7" vectorEffect="non-scaling-stroke"/>}{positions.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r="4" fill="#fff" stroke="#61a9dd" strokeWidth="2"><title>{p.key}: {p.count}</title></circle>)}</svg><div className="chart-x"><span>{points.length?shortDate(points[0].key):''}</span><span>{points.length>2?shortDate(points[Math.floor(points.length/2)].key):''}</span><span>{points.length?shortDate(points.at(-1).key):''}</span></div></div></div>;
}

export default function Analytics({userId,users,fields,stageOptions,pipeline,pipelines,onPipeline,onDeal,onTask,onEntity,onMenu,isAdmin}){
  const now=accountCalendarDate(new Date()),initial=new Date(now);initial.setDate(initial.getDate()-(initial.getDay()+6)%7);
  const params=new URLSearchParams(location.search);
  const periodKey='opencrm.analytics.period.'+userId;
  let stored={};
  try{stored=JSON.parse(localStorage.getItem(periodKey))||{}}catch{}
  const useSaved=!params.has('from')&&!params.has('to')&&stored.day===iso(now)&&stored.from&&stored.to;
  const weekEnd=new Date(initial);
  weekEnd.setDate(weekEnd.getDate()+6);

  const dateParam=(key,fallback)=>/^\d{4}-\d{2}-\d{2}$/.test(params.get(key))?params.get(key):iso(fallback);
  const [all,setAll]=useState(params.get('all')!=='0');
  const [tab,setTab]=useState(tabs.find(([id])=>id===params.get('report'))?.[0]||'pipeline'),[from,setFrom]=useState(useSaved?stored.from:dateParam('from',initial)),[to,setTo]=useState(useSaved?stored.to:dateParam('to',weekEnd)),[unit,setUnit]=useState(['week','month'].includes(params.get('unit'))?params.get('unit'):'day'),[basis,setBasis]=useState(params.get('basis')==='amount'?'amount':'count'),[scope,setScope]=useState(['active','closed'].includes(params.get('scope'))?params.get('scope'):'all'),[revision,setRevision]=useState(0);
  function month(offset){
    const date=new Date(now.getFullYear(),now.getMonth()+offset,1);
    setFrom(iso(date));
    setTo(iso(offset?new Date(now.getFullYear(),now.getMonth(),0):now));
  }
  const validRange = !!from && !!to && from <= to;
  const [entity,setEntity]=useState(params.get('entity')||'deal'),[size,setSize]=useState(params.get('size')||'100');
  const [eventType,setType]=useState(params.get('eventType')||''),[author,setAuthor]=useState(params.get('author')||''),[eventSearch,setSearch]=useState(params.get('eventSearch')||''),[cursor,setCursor]=useState({});
  React.useEffect(()=>{
    if(location.pathname.endsWith('/analytics')&&pipeline)history.replaceState(history.state,'','?'+new URLSearchParams({report:tab,from,to,pipeline,...(tab==='people'?{all:+all}:{}),...(tab==='events'?{author,eventType,entity,size,eventSearch}:{}),...(tab==='pipeline'?{scope,basis}:{}),...(tab==='summary'?{unit}:{})}));
  },[tab,from,to,pipeline,all,author,eventType,entity,size,eventSearch,scope,basis,unit]);
  React.useEffect(()=>{
    if(from&&to&&from<=to&&Date.parse(to)-Date.parse(from)<=366*864e5)
      try{localStorage.setItem(periodKey,JSON.stringify({from,to,day:iso(now)}))}catch{}
  },[periodKey,from,to]);
  const scopeKey=JSON.stringify([pipeline,from,to,author,eventSearch,eventType,entity,size]);
  const eventPage=cursor.key===scopeKey?cursor.page:0;
  const turn=delta=>setCursor({key:scopeKey,page:eventPage+delta});
  const standardTab = ['pipeline', 'summary', 'people', 'events'].includes(tab);
  const reportPath = standardTab && pipeline && validRange
    ? '/api/analytics?' + new URLSearchParams({pipeline_id: pipeline, from, to,report:tab,all:+all,...(tab==='events'?{author,eventSearch,eventPage,eventType,entity,size}:{})})
    : null;
  const {report, error, loading} = useAnalyticsReport(reportPath, revision);
  const stages=report?.stages||[],filteredStages=stages.filter(s=>scope==='all'||(scope==='active'?s.kind==='active':s.kind!=='active'));
  const max=Math.max(1,...filteredStages.map(s=>basis==='count'?s.count:s.amount));
  const totals=Object.fromEntries(['active','won','lost'].map(kind=>[kind,stages.filter(s=>s.kind===kind).reduce((acc,s)=>({count:acc.count+s.count,amount:acc.amount+s.amount}),{count:0,amount:0})]));
  const reportTitle=tabs.find(t=>t[0]===tab)?.[1]||'Аналитика';
  return <div className={'analytics-layout'+(tab==='events'?' journal-layout':'')}><aside className="analytics-sidebar"><h2>АНАЛИТИКА</h2>{tabs.map(([key,label])=><button key={key} className={tab===key?'selected':''} onClick={()=>setTab(key)}>{label}{tab===key&&<ChevronRight size={16}/>}</button>)}</aside><div className="analytics-body"><header className="analytics-toolbar"><div className="analytics-toolbar-title"><button className="analytics-menu" title="Открыть меню" onClick={onMenu}><Menu size={20}/></button><h1>{reportTitle.toUpperCase()}</h1><span>{(['calls','goals'].includes(tab)||tab==='people'&&all)?'Все воронки':pipelines.find(p=>p.id===pipeline)?.name||'Воронка'}</span></div><div className="analytics-controls">{tab==='people'&&<label><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> Все воронки</label>}{!['calls','goals'].includes(tab)&&!(tab==='people'&&all)&&<label className="analytics-pipeline"><select value={pipeline||''} onChange={e=>onPipeline(Number(e.target.value))}>{pipelines.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><ChevronDown size={14}/></label>}{tab!=='goals'&&<label className="analytics-date"><Filter size={14}/><input type="date" aria-label="Начало периода" value={from} max={to} onChange={e=>setFrom(e.target.value)}/><span>—</span><input type="date" aria-label="Конец периода" value={to} min={from} onChange={e=>setTo(e.target.value)}/></label>}<button className="analytics-refresh" title="Обновить отчет" onClick={()=>setRevision(n=>n+1)}><RefreshCw size={16}/></button></div></header><div className="analytics-scroll">
      {tab!=='goals'&&<div className="sales-totals sales-month"><button onClick={()=>{const d=new Date(now);d.setDate(d.getDate()-(d.getDay()+6)%7);setFrom(iso(d));d.setDate(d.getDate()+6);setTo(iso(d))}}>Эта неделя</button><button onClick={()=>month(0)}>Этот месяц</button><button onClick={()=>month(-1)}>Прошлый месяц</button>
      {tab==='pipeline'&&<button onClick={()=>setTab('movement')}>Выбрать переход между этапами</button>}</div>}
      {tab==='events'&&<details className="journal-filters">
        <summary>Фильтр · {{task:'Задачи',contact:'Контакты',company:'Компании',deal:'Сделки'}[entity]}
          {author&&' · '+(users.find(u=>String(u.id)===String(author))?.name||'Сотрудник')}
          {eventType&&' · '+({transition:'Переходы',completed:'Завершение',created:'Создание'}[eventType]||'Тип события')}
          {eventSearch&&' · '+eventSearch}
        </summary><div className="sales-controls"><select aria-label="Объект" value={entity} onChange={e=>{setEntity(e.target.value);setType('')}}><option value="deal">Сделки</option><option value="task">Задачи и задачи без сделки</option><option value="contact">Контакты · все воронки</option><option value="company">Компании · все воронки</option></select>
        <select aria-label="Размер страницы" value={size} onChange={e=>setSize(e.target.value)}>{[25,50,100,200].map(n=><option key={n} value={n}>{n} строк</option>)}</select>
        <input type="search" placeholder="Событие, объект или #ID"  maxLength={150} value={eventSearch} onChange={e=>setSearch(e.target.value)}/><select hidden={entity!=='deal'&&entity!=='task'} aria-label="Тип события"  value={eventType} onChange={e=>setType(e.target.value)}><option value="">Все события</option>{entity==='task'?<><option value="created">Создание задачи</option><option value="completed">Завершение задачи</option></>:<option value="transition">Переходы между этапами</option>}</select><select aria-label="Автор события"  value={author} onChange={e=>setAuthor(e.target.value)}><option value="">Все сотрудники</option>{users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></div></details>}
      {tab==='tasks'&&validRange&&pipeline&&<TaskReport key={[pipeline,from,to].join('-')} pipeline={pipeline} from={from} to={to} revision={revision} onDeal={onDeal}/>}{tab==='movement'&&validRange&&pipeline&&<SalesMovements key={pipeline+from+to} pipeline={pipeline} stages={stageOptions} fields={fields} users={users} from={from} to={to} revision={revision} onDeal={onDeal}/>}{!validRange&&tab!=='goals'&&<div className="analytics-error" role="alert">Укажите корректный период отчёта</div>}{tab==='cohort'&&validRange&&<CohortReport key={[pipeline,from,to].join('-')} pipeline={pipeline} from={from} to={to} revision={revision}/>} {tab==='calls'&&validRange&&<CallsReport users={users} key={from+to} from={from} to={to} revision={revision} onDeal={onDeal} onEntity={onEntity}/>}{tab==='goals'&&<GoalsReport key={revision} isAdmin={isAdmin}/>}{error&&<div className="analytics-error" role="alert">{error}</div>}{loading&&<div className="analytics-loading">Загружаем отчет…</div>}{report&&<>
    {tab==='pipeline'&&<><section className="analytics-white"><h3>ПЕРЕХОДЫ ЗА ПЕРИОД</h3><p className="analytics-movement-help">Уникальные сделки по журналу переходов. Среднее время — по завершённым пребываниям на этапе. История до подключения CRM может быть неполной.</p><div className="analytics-movement"><div><b>Этап</b><b>Вошло</b><b>Продвинулись</b><b>Потеряно</b><b>Среднее, дней</b></div>{(report.movement||[]).map(stage=><div key={stage.id}><span>{stage.name}</span><span>{num(stage.entered)}</span><span>{num(stage.advanced)}</span><span>{num(stage.lost)}</span><span>{stage.average_days==null?'—':Number(stage.average_days).toLocaleString('ru-RU',{maximumFractionDigits:1})}</span></div>)}</div></section><div className="analytics-section-heading"><h2>ДВИЖЕНИЕ СДЕЛОК</h2><span>Состояние воронки сейчас · новые сделки за выбранный период</span></div><section className="pipeline-flow"><div className="pipeline-new"><small>НОВЫЕ ЗА ПЕРИОД</small><b>{num(report.new_deals.count)}</b><span>{money(report.new_deals.amount)}</span></div><div className="pipeline-stage-strip">{stages.filter(s=>s.kind==='active').map(s=><div key={s.id} className="pipeline-stage" style={{borderTopColor:s.color}}><span>{s.name}</span><b>{num(s.count)}</b><small>{money(s.amount)}</small></div>)}</div></section><div className="analytics-section-heading second"><h2>ВОРОНКА ПРОДАЖ</h2><span>Распределение сделок по текущим этапам</span></div><section className="analytics-white"><div className="analytics-tabs"><div>{[['all','Все'],['active','Активные'],['closed','Закрытые']].map(([key,label])=><button key={key} className={scope===key?'active':''} onClick={()=>setScope(key)}>{label}</button>)}</div><div>{[['count','По количеству'],['amount','По бюджету']].map(([key,label])=><button key={key} className={basis===key?'active':''} onClick={()=>setBasis(key)}>{label}</button>)}</div></div><div className="funnel-rows">{filteredStages.map(s=><div className="funnel-row" key={s.id}><span>{s.name}</span><div><i style={{width:`${Math.max((basis==='count'?s.count:s.amount)?2:0,100*(basis==='count'?s.count:s.amount)/max)}%`,background:s.color}}/></div><b>{basis==='count'?num(s.count):money(s.amount)}</b></div>)}{!filteredStages.length&&<div className="analytics-empty">Этапов пока нет</div>}</div></section><Forecast rows={report.forecast||[]}/></>}
    {tab==='summary'&&<><div className="analytics-section-heading"><h2>СДЕЛКИ</h2><span>Новые сделки за выбранный период</span></div><section className="analytics-white chart-block"><div className="chart-heading"><div><strong>{num(report.new_deals.count)}</strong><small>сделок создано · {money(report.new_deals.amount)}</small></div><div className="analytics-tabs chart-tabs">{[['day','по дням'],['week','по неделям'],['month','по месяцам']].map(([key,label])=><button key={key} className={unit===key?'active':''} onClick={()=>setUnit(key)}>{label}</button>)}</div></div><Trend rows={report.created} from={from} to={to} unit={unit}/></section><div className="analytics-summary-grid"><section className="analytics-white"><h3>СОСТОЯНИЕ СДЕЛОК СЕЙЧАС</h3><div className="status-donut" style={{background:`conic-gradient(#83c8aa 0 ${100*totals.won.count/Math.max(1,stages.reduce((n,s)=>n+s.count,0))}%,#e5a1a1 ${100*totals.won.count/Math.max(1,stages.reduce((n,s)=>n+s.count,0))}% ${100*(totals.won.count+totals.lost.count)/Math.max(1,stages.reduce((n,s)=>n+s.count,0))}%,#8bb5e5 0)`}}><div><b>{num(stages.reduce((n,s)=>n+s.count,0))}</b><span>всего</span></div></div><div className="analytics-legend"><span><i style={{background:'#8bb5e5'}}/>В работе <b>{num(totals.active.count)}</b></span><span><i style={{background:'#83c8aa'}}/>Успешно <b>{num(totals.won.count)}</b></span><span><i style={{background:'#e5a1a1'}}/>Закрыто <b>{num(totals.lost.count)}</b></span></div></section><section className="analytics-white"><h3>ОТВЕТСТВЕННЫЕ</h3>{report.people.map(person=><div className="summary-person" key={person.id}><span>{person.name}</span><div><i style={{width:`${100*person.active_deals/Math.max(1,...report.people.map(p=>p.active_deals))}%`}}/></div><b>{num(person.active_deals)}</b></div>)}{!report.people.length&&<div className="analytics-empty">Сотрудников пока нет</div>}<h3 className="sources-title">ИСТОЧНИКИ</h3>{report.sources.map(s=><div className="source-row" key={s.name}><span>{s.name}</span><b>{num(s.count)}</b></div>)}</section></div><div className="summary-bottom">Контактов добавлено за период: <strong>{num(report.new_contacts)}</strong></div><Breakdown data={report.breakdown}/></>}
    {tab==='people'&&<Staff rows={report.staff||[]}/>}
    {tab==='events'&&<><div className="analytics-section-heading"><h2>СПИСОК СОБЫТИЙ · {report.totalEvents??report.events.length}</h2><span><button disabled={!eventPage} onClick={()=>turn(-1)}>Назад</button> Страница {eventPage+1} <button disabled={!report.moreEvents} onClick={()=>turn(1)}>Далее</button></span></div><section className="analytics-white events-table"><div className="events-head"><span>ДАТА</span><span>АВТОР</span><span>ОБЪЕКТ</span><span>НАЗВАНИЕ</span><span>СОБЫТИЕ</span><span>ЗНАЧЕНИЕ ДО</span><span>ЗНАЧЕНИЕ ПОСЛЕ</span></div>
    {report.events.map(e=>{
      const [event,before,after]=eventColumns(e);
      return <div className="events-row" key={e.id}>
       <time>{formatDateTime(e.created_at)}</time><span>{e.author||'—'}</span>
       <span>{{task:'Задача',company:'Компания',contact:'Контакт'}[entity]||'Сделка'}</span>
       <button title={e.related_name||e.deal_name} disabled={!e.deal_id&&!e.entity_id} onClick={()=>entity==='task'?onTask({id:e.entity_id,completed_at:e.completed_at}):e.deal_id?onDeal(e.deal_id):onEntity(entity,e.entity_id)}>{e.deal_name}</button>
       <span title={event}>{event}</span><span title={before||''}>{before||'—'}</span><span title={after||''}>{after||'—'}</span>
      </div>
    })}{!report.events.length&&<div className="analytics-empty">Событий за период пока нет</div>}</section></>}
  </>}</div></div></div>;
}
