import React,{useState} from 'react';
import {formatDateTime} from './date-time.js';
import {useAnalyticsReport} from './useAnalyticsReport.js';
import './sales-review.css';

export default function SalesMovements({pipeline,from,to,revision,users,fields,stages,onDeal}){
  const [filter,setFilter]=useState({});
  const [page,setPage]=useState(0);
  const [details,setDetails]=useState(false);
  function change(values){
    setFilter(old=>({...old,...values}));
    setPage(0);
  }
  const path='/api/analytics/movements?'+new URLSearchParams({pipeline_id:pipeline,from,to,...filter,page});
  const {report:r,error,loading}=useAnalyticsReport(path,revision);
  function select(key,label,values,none){
    return <label>{label}<select value={filter[key]||''} onChange={e=>change({[key]:e.target.value})}>
      <option value="">Все</option>{none&&<option value="none">{none}</option>}
      {values.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
    </select></label>
  }
  return <section className="analytics-white sales-breakdown">
    <h3>ИЗ КАКОГО ЭТАПА В КАКОЙ</h3>
    <p>По дате перехода. Ответственный, теги и поля сделки — текущие. Одна сделка может переходить несколько раз.</p>
    <p>Отбор по дате перехода и исходной воронке. Автор указан на момент события. Ответственный, теги и поля отражают текущее состояние сделки.</p>
    <div className="sales-filters">
      {select('start','Из этапа',stages)}
      {select('end','В этап',stages)}
      {select('owner','Ответственный',users,'Без ответственного')}
      {select('actor','Автор перехода',users,'Без автора')}
      <label>Тег<input placeholder="Часть тега" maxLength={255} value={filter.tag||''} onChange={e=>change({tag:e.target.value})}/></label>
      {select('field','Поле сделки',fields.filter(f=>f.entity_type==='deal'))}
      {filter.field&&<><label>Значение содержит<input disabled={filter.empty==='1'} maxLength={255} value={filter.value||''} onChange={e=>change({value:e.target.value})}/></label>
        <label><input type="checkbox" checked={filter.empty==='1'} onChange={e=>change({empty:e.target.checked?'1':'0'})}/> Не заполнено</label></>}
      <button onClick={()=>{setFilter({});setPage(0);setDetails(false)}}>Сбросить отбор</button>
    </div>
    {loading&&<p>Загрузка…</p>}{error&&<p role="alert">{error}</p>}
    {r&&<>
      <div className="sales-totals"><strong>Уникальных сделок {r.deals}</strong><strong>Переходов {r.events}</strong>
        <button onClick={()=>setDetails(!details)}>{details?'По направлениям':'Список переходов'}</button></div>
      {!r.events?<p>За этот период переходов по отбору нет.</p>:details?<><div className="sales-scroll"><table>
        <thead><tr>{['Когда','Сделка','Было','Стало','Автор','Ответственный'].map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{r.items.map(item=><tr key={item.id}><td>{formatDateTime(item.changed_at)}</td><td><button onClick={()=>onDeal(item.deal_id)}>{item.name||'#'+item.deal_id}</button></td>
          <td>{item.start_name}</td><td>{item.end_name}</td><td>{item.author||'—'}</td><td>{item.owner||'—'}</td></tr>)}</tbody>
      </table></div>
      {r.events>50&&<div className="sales-totals"><button disabled={!page} onClick={()=>setPage(page-1)}>Назад</button>{page+1} / {Math.ceil(r.events/50)}<button disabled={(page+1)*50>=r.events} onClick={()=>setPage(page+1)}>Дальше</button></div>}</>:
      <div className="sales-scroll"><table><thead><tr><th>Из этапа</th><th>В этап</th><th>Сделок</th><th>Переходов</th></tr></thead>
        <tbody>{r.pairs.map(pair=><tr key={pair.start_id+'-'+pair.end_id}><td>{pair.start_name}</td><td>{pair.end_name}</td>
          <td><button title="Открыть переходы" onClick={()=>{change({start:pair.start_id,end:pair.end_id});setDetails(true)}}>{pair.deals}</button></td><td>{pair.events}</td></tr>)}</tbody>
      </table></div>}
    </>}
  </section>;
}
