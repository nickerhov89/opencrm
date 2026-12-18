import React,{useState} from 'react';
import {useAnalyticsReport} from './useAnalyticsReport.js';
import {formatDateTime} from './date-time.js';

const metrics={added:'Созданы',done:'Завершены',late:'Из них позже срока',result:'Из них с результатом',overdue:'Открытые с просрочкой'};
export default function TaskReport({pipeline,from,to,revision,onDeal}){
  const [group,setGroup]=useState('owner'),[detail,setDetail]=useState(null),[page,setPage]=useState(0);
  const path='/api/analytics/tasks?'+new URLSearchParams({pipeline_id:pipeline,from,to,group,page,...detail});
  const {report,error,loading}=useAnalyticsReport(path,revision);
  function choose(value){setDetail(value);setPage(0)}
  return <section className="sales-breakdown">
    <div className="sales-filters"><label>Группировать по<select value={group} onChange={e=>{setGroup(e.target.value);choose(null)}}>
      <option value="owner">Ответственному</option><option value="type">Типу задачи</option><option value="created">Дате создания</option><option value="closed">Дате завершения</option>
    </select></label>{detail&&<button onClick={()=>choose(null)}>← К сводке</button>}</div>
    <p>Создание и завершение считаются по датам этих событий. Просрочка показывает незакрытые задачи со сроком в выбранном периоде. Задачи без сделки общие для всех воронок.</p>
    {error&&<p role="alert">{error}</p>}{loading&&'Загрузка…'}
    {report?.rows&&<div className="sales-scroll"><table><thead><tr><th>Группа</th>{Object.values(metrics).map(m=><th key={m}>{m}</th>)}</tr></thead>
      <tbody>{report.rows.map(r=><tr key={r.label+r.free}><td>{r.label}{r.free?' · без сделки':''}</td>{Object.keys(metrics).map(metric=><td key={metric}>
        {Number(r[metric])?<button onClick={()=>choose({metric,label:r.label,free:r.free?'1':'0'})}>{r[metric]}</button>:'0'}</td>)}</tr>)}</tbody></table>{!report.rows.length&&<p>Нет задач за период</p>}</div>}
    {detail&&report?.items&&<><h3>{detail.label} · {metrics[detail.metric]}{detail.free==='1'?' · без сделки':''}</h3>
    <div className="sales-scroll"><table><thead><tr><th>Задача</th><th>Сделка</th><th>Ответственный</th><th>Срок</th><th>Завершена</th><th>Результат</th></tr></thead>
      <tbody>{report.items.map(t=><tr key={t.id}><td>#{t.id} {t.title}</td><td>{t.deal_id?<button onClick={()=>onDeal(t.deal_id)}>{t.deal_name}</button>:'—'}</td><td>{t.employee}</td><td>{t.due_at&&formatDateTime(t.due_at)}</td><td>{t.completed_at&&formatDateTime(t.completed_at)}</td><td>{t.completion_result}</td></tr>)}</tbody></table></div>
    <div className="sales-totals"><button disabled={!page} onClick={()=>setPage(page-1)}>Назад</button>{page+1}<button disabled={!report.more} onClick={()=>setPage(page+1)}>Далее</button></div></>}
  </section>;
}
